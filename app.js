import {uid,clone,today,day,addDays,fmt,status,approximate,blank,demo,flatten,changes,snapshot,shiftPeriod,projectTeams,visiblePeriods,prepareParticipation,ensureTeamPeriods,toggleParticipation,prepareWorkspace,syncWorkspace} from './model.js';
import {openDialog,setFieldError,fieldErrorMessage,decorateControls,syncDisclosure,handleComponentKey,captureViewState,restoreViewState,showStatus} from './ui.js';

const KEY='living-roadmap-v1', root=document.querySelector('#app');
let state, storageError='',rawSaved='';
try { rawSaved=localStorage.getItem(KEY)||'';state=JSON.parse(rawSaved||'null'); } catch { storageError='Не удалось прочитать сохраненные данные. Исходное хранилище не перезаписано.'; }
const needsMigration=!state?.projects;
let unsavedProject=state?.schemaVersion===2&&Array.isArray(state.projects)&&state.projects.length===0;
state=unsavedProject?{...state,project:blank()}:prepareWorkspace(state);
if(!storageError&&!unsavedProject)try {
  if(rawSaved&&needsMigration&&!localStorage.getItem(KEY+'-backup'))localStorage.setItem(KEY+'-backup',rawSaved);
  localStorage.setItem(KEY,JSON.stringify(state));
} catch {storageError='Не удалось сохранить проекты. Не закрывай страницу, пока не освободишь хранилище браузера.';}
const projectDraft=()=>prepareParticipation(unsavedProject?{...clone(state.project),name:'',scaleStart:'',scaleEnd:''}:clone(state.project));
let draft=projectDraft(), mode='work', selected='', filter=null, notice='', dirty=false;
let teamsOpen=true;
let mapName=null;
const collapsedRows=new Set(), openModuleTeams=new Map(), openPeriodEditors=new Set(), openRanges=new Set();
let openRowMenu='';
let panelCollapsed=false,addingTeam=false,newTeamName='',teamNameError='',focusNewTeam=false,editingTeamId='';
let prototypeToolsOpen=false, scaleView='month';
const teamTypes=[['backend','Бэкенд'],['frontend','Фронтенд'],['design','Дизайн'],['analytics','Аналитика'],['bigdata','Большие данные'],['other','Другая']];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const opts=(items,value)=>items.map(([v,n])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(n)}</option>`).join('');
const field=(label,html)=>`<label class="form-field"><span class="form-field-label">${label}</span>${html}</label>`;
const input=(key,value,type='text',extra='')=>`<input data-key="${key}" type="${type}" value="${esc(value)}" ${extra} ${type==='text'&&!extra.includes('placeholder=')?'placeholder=" "':''}>`;
const dateInput=(key,value,extra='')=>`<span class="date-field">${input(key,value,'date',extra+' data-placeholder="Выберите дату" data-empty="'+!value+'"')}<span aria-hidden="true">Выберите дату</span></span>`;
const icon=name=>`<img class="figma-icon" src="design/icons/${name}.svg" alt="">`;
const layoutIcon=icon('sidebar');
const teamDot=type=>['backend','frontend','design','analytics'].includes(type)
  ? icon(type) : `<span class="dot ${type||'other'}" aria-hidden="true"></span>`;
const teamMarker=type=>`<span class="team-marker ${esc(type||'other')}" aria-hidden="true"></span>`;
const teamChipContent=(marker,name)=>`<span class="chip-icon">${marker}</span><span class="chip-label">${esc(name)}</span>`;
function isBaseTeam(t) {return !t.custom&&t.type!=='other'&&teamTypes.some(([type])=>type===t.type)&&draft.teams.find(x=>x.type===t.type&&!x.custom)===t;}
function customTeamChips() {
  return draft.teams.filter(t=>!isBaseTeam(t)).map(t=>`<span class="custom-team-chip ${projectTeams(draft).some(x=>x.id===t.id)?'active':''}"><button type="button" class="chip" aria-pressed="${projectTeams(draft).some(x=>x.id===t.id)}" data-action="project-team" data-id="${t.id}" title="${esc(t.name)}">${teamChipContent(teamMarker(t.type),t.name)}</button><button type="button" class="edit-custom-team" data-action="edit-team" data-id="${t.id}" aria-label="Переименовать команду ${esc(t.name)}" title="Переименовать команду">${icon('edit')}</button><button type="button" class="remove-custom-team" data-action="remove-team" data-id="${t.id}" aria-label="Удалить команду ${esc(t.name)}" title="Удалить команду">${icon('close-small')}</button></span>`).join('');
}
function createCustomTeam() {
  const name=newTeamName.trim();
  if(!name){teamNameError='Введите название команды';focusNewTeam=true;render();return;}
  if(draft.teams.some(t=>t.id!==editingTeamId&&t.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'))){teamNameError='Команда с таким названием уже есть';focusNewTeam=true;render();return;}
  if(editingTeamId){const team=draft.teams.find(t=>t.id===editingTeamId);if(!team||isBaseTeam(team))return;team.name=name;}
  else {const team={id:uid(),name,type:'other',custom:true};draft.teams.push(team);for(const e of draft.epics)for(const m of e.modules)ensureTeamPeriods(draft,m);}
  addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';dirty=true;render();
}
function persist(next,explicitSave=false) {
  if(unsavedProject&&!explicitSave&&next.project?.id===state.project.id){state=next;return true;}
  try { const workspace=next.project?syncWorkspace(next):next;localStorage.setItem(KEY,JSON.stringify(workspace)); state=workspace; storageError=''; return true; }
  catch { storageError='Не удалось сохранить: хранилище браузера недоступно или заполнено. Не закрывай страницу.'; return false; }
}
function saveProjectSettings() {
  const form=document.querySelector('#editor');
  if(!form.checkValidity()){form.querySelector(':invalid')?.focus();return false;}
  if(draft.scaleEnd<draft.scaleStart) {notice='Окончание шкалы должно быть не раньше начала.';render();return false;}
  const creating=unsavedProject;
  if(!persist({...state,project:clone(draft)},true)){render();return false;}
  unsavedProject=false;
  dirty=false;
  draft=projectDraft();
  panelCollapsed=true;
  if(creating)openNewMapName();
  return true;
}
function mapReady() {
  if(mode!=='work')return false;
  if(!unsavedProject&&!dirty)return true;
  showStatus('Сначала сохрани настройки проекта.');
  return false;
}
function saveMap(project) {
  const saved=persist({...state,project});
  if(saved)draft=projectDraft();
  return saved;
}

function currentVersion() {return state.versions.find(v=>v.id===selected)||state.versions.at(-1);}
function currentProject() {return mode==='work'?state.project:currentVersion()?.project||state.project;}
function openWorkspaceProject(id,create=false) {
  if(!unsavedProject&&(dirty||(addingTeam&&newTeamName.trim()))){notice='Сначала сохрани изменения в настройках или заверши ввод команды, затем переключи проект.';render();return;}
  if(create){state={...state,project:blank(),versions:[]};unsavedProject=true;}
  else {
    const entry=state.projects.find(entry=>entry.project.id===id);
    if(!entry)return;
    if(!persist({...state,...entry})){render();return;}
    unsavedProject=false;
  }
  resetProjectView();
}
function resetProjectView() {
  dirty=false;
  draft=projectDraft();mode='work';selected='';filter=null;panelCollapsed=false;
  mapName=null;resetMapTree();
  addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';focusNewTeam=false;notice='';
  render();
  const scroller=root.querySelector('.settings-scroll');
  if(scroller)scroller.scrollTop=0;
}
function resetMapTree() {
  collapsedRows.clear();
  openModuleTeams.clear();
  openPeriodEditors.clear();
  openRanges.clear();
  openRowMenu='';
  for(const epic of state.project.epics){
    for(const module of epic.modules.slice(1))collapsedRows.add(module.id);
  }
}
function topNavigation() {
  return `<header class="top-navigation"><div class="navigation-start"><span class="brand-icon square-logo" role="img" aria-label="Живая дорожная карта"></span>${mode==='work'?`<button type="button" class="panel-layout-button" data-action="toggle-panel" aria-label="${panelCollapsed?'Развернуть':'Свернуть'} панель настроек" aria-controls="settings-panel" aria-expanded="${!panelCollapsed}">${layoutIcon}</button>`:''}<details class="project-switcher"><summary aria-label="Переключить проект"><span class="project-switcher-name">${esc(state.project.name)}</span>${icon('project-caret')}</summary><div class="project-dropdown"><div class="dropdown-caption">Проекты · ${state.projects.length}</div>${state.projects.map(entry=>`<button type="button" class="project-option ${entry.project.id===state.project.id?'selected':''}" data-action="switch-project" data-id="${entry.project.id}" aria-current="${entry.project.id===state.project.id?'true':'false'}"><span>${esc(entry.project.name)}</span><span aria-hidden="true">${entry.project.id===state.project.id?'✓':''}</span></button>`).join('')}<button type="button" class="create-project-option" data-action="create-project"><span aria-hidden="true">＋</span> Создать проект</button></div></details></div><div class="navigation-end"><button type="button" class="primary create-project-button" data-action="create-project" aria-label="Создать проект">${icon('create')} <span class="create-project-label">Создать проект</span></button><details class="account-menu"><summary aria-label="Аккаунт"><span class="account-avatar" aria-hidden="true">А</span></summary><div class="account-dropdown"><strong>Администратор</strong><span>Локальный профиль</span></div></details></div></header>`;
}
function teamName(p,id) {return p.teams.find(t=>t.id===id)?.name||'Команда';}
function editor() {
  const activeTeams=projectTeams(draft);
  const presetChips=teamTypes.filter(([type])=>type!=='other').map(([type,name])=>{
    const team=draft.teams.find(team=>team.type===type&&!team.custom);
    const selected=activeTeams.some(activeTeam=>activeTeam.id===team?.id);
    return `<button type="button" class="chip" aria-pressed="${selected}" data-action="project-team" data-type="${type}" data-id="${team?.id||''}" title="${esc(team?.name||name)}">${teamChipContent(teamMarker(type),team?.name||name)}</button>`;
  });
  return `<form id="editor" novalidate><div class="settings-scroll">
    <h2 class="settings-title" id="settings-title">Настройки проекта</h2><div id="settings-content">
    <section class="setup-section project-name-section"><h3 id="project-name-heading">Название проекта</h3><label class="form-field">${input('name',draft.name,'text','required aria-labelledby="project-name-heading" placeholder="Введите название проекта"')}</label></section>
    <section id="project-teams"><h3>Команды · ${activeTeams.length}</h3><div class="row wrap team-presets"><div class="team-presets-first-row">${presetChips.slice(0,3).join('')}</div>${presetChips.slice(3).join('')}${customTeamChips()}<button type="button" class="chip add-team-chip" data-action="add-team"><span class="chip-icon">${icon('plus-small')}</span><span class="chip-label">Добавить команду</span></button></div>${addingTeam?`<div class="new-team-form"><label class="form-field">${input('newTeamName',newTeamName,'text','id="new-team-name" aria-label="Название команды" maxlength="100" autocomplete="off" placeholder="Введите название команды"')}</label><div class="row"><button type="button" class="primary" data-action="confirm-team">${editingTeamId?'Сохранить':'Добавить'}</button><button type="button" class="quiet" data-action="cancel-team"><span class="text-button-label">Отмена</span></button></div></div>`:''}</section>
    <section class="setup-section scale-section"><h3>Временные рамки</h3><div class="two scale-fields">${field('Начало шкалы',dateInput('scaleStart',draft.scaleStart,'required'))}${field('Конец шкалы',dateInput('scaleEnd',draft.scaleEnd,`required min="${esc(draft.scaleStart)}"`))}</div></section>
    <section class="setup-section release-section"><div class="row between"><h3>Ограничение по релизу</h3><button type="button" class="quiet add-release-button" data-action="add-release" aria-label="Добавить релиз">${icon('release-add')}</button></div>${draft.releases.map(r=>`<div class="release-editor" data-release="${r.id}"><div class="release-fields">${field('Название релиза',input('name',r.name,'text','required placeholder="Введите название релиза"'))}${field('Дата',dateInput('date',r.date,'required'))}</div><button type="button" class="quiet danger" data-action="remove-release" data-id="${r.id}"><span class="figma-icon text-button-icon" aria-hidden="true"></span><span class="text-button-label">Убрать релиз</span></button></div>`).join('')}</section>
    </div><div class="delete-project-section"><button type="button" class="quiet delete-project-button" data-action="delete-project"><span class="figma-icon text-button-icon" aria-hidden="true"></span><span class="text-button-label">Удалить проект</span></button></div></div><div class="save-bar"><button class="primary" type="submit">Сохранить и открыть карту</button></div></form>`;
}
function openNewMapName(parentId='') {
  mapName={id:uid(),parentId,creating:true,value:'',focus:true,disabledTeamIds:[]};
}
function teamOptions(p,options,existing=false) {
  return projectTeams(p).map(t=>{
    const enabled=!options.disabledTeamIds.includes(t.id);
    return `<div class="map-team-option">
      <label class="check"><input type="checkbox" ${existing?'role="switch"':''} data-participation="disabledTeamIds" data-module-id="${options.id}" data-team-id="${t.id}" ${enabled?'checked':''}>${esc(t.name)}</label>
      ${existing?`<label class="check map-on-demand"><input type="checkbox" data-participation="onDemandTeamIds" data-module-id="${options.id}" data-team-id="${t.id}" ${options.onDemandTeamIds.includes(t.id)?'checked':''}>По необходимости, без точных сроков</label>`:''}</div>`;
  }).join('')||'<p class="muted">Включи команды в настройках проекта.</p>';
}
function mapFormActions(cancel,id) {
  return `<div class="row"><button class="primary" type="submit">Сохранить</button><button type="button" class="quiet" data-action="${cancel}" data-id="${id}"><span class="text-button-label">Отмена</span></button></div>`;
}
function moduleOptions(p,options) {
  return `<form class="map-module-options" id="module-options-${options.id}" data-map-teams="${options.id}">
    <h3>Команды модуля</h3>${teamOptions(p,options,true)}
    ${mapFormActions('cancel-module-teams',options.id)}
    </form>`;
}
function releaseOutsideScale(date) {
  const {scaleStart,scaleEnd}=draft;
  return date&&scaleStart&&scaleEnd&&scaleStart<=scaleEnd&&(date<scaleStart||date>scaleEnd);
}
function releaseDateError(release) {
  if(!release.date)return '';
  if(draft.releases.find(r=>r.date===release.date)?.id!==release.id)return 'Релиз с такой датой уже существует';
  return releaseOutsideScale(release.date)?'Дата релиза должна быть в пределах шкалы':'';
}
function validateReleaseDates() {
  const fields=root.querySelector('.release-section')?.querySelectorAll('input[data-key="date"]')||[];
  const {scaleStart,scaleEnd}=draft;
  const hasRange=scaleStart&&scaleEnd&&scaleStart<=scaleEnd;
  for(const [index,field] of fields.entries()){
    field.min=hasRange?scaleStart:'';
    field.max=hasRange?scaleEnd:'';
    const previousMessage=field.validity.customError?field.validationMessage:'';
    const message=releaseDateError(draft.releases[index]);
    field.setCustomValidity(message);
    if(previousMessage!==message||(message&&!field.hasAttribute('aria-invalid')))setFieldError(field,message);
  }
}
root.addEventListener('change',e=>{
  const {participation,moduleId,teamId}=e.target.dataset;
  if(!participation)return;
  const options=mapName?.id===moduleId&&mapName.creating?mapName:openModuleTeams.get(moduleId);
  if(!options)return;
  const ids=new Set(options[participation]);
  if(e.target.checked===(participation==='onDemandTeamIds'))ids.add(teamId);
  else ids.delete(teamId);
  options[participation]=[...ids];
});
function rowsFor(p,editable=false) {
  const rows=[];
  for(const epic of p.epics) {
    const modules=epic.modules.filter(m=>filter===null||(editable&&(openModuleTeams.has(m.id)||mapName?.id===m.id))||visiblePeriods(p,m).some(x=>filter.includes(x.teamId)));
    const newModule=editable&&mapName?.creating&&mapName.parentId===epic.id;
    if(!editable&&!modules.length&&(!epic.name||filter!==null))continue;
    rows.push({kind:'epic',name:epic.name,id:epic.id,expandable:modules.length>0||newModule});
    if(editable&&collapsedRows.has(epic.id))continue;
    for(const m of modules) {
      const periods=visiblePeriods(p,m).filter(x=>filter===null||filter.includes(x.teamId));
      rows.push({kind:'module',id:m.id,name:m.name,expandable:periods.length>0,
        completed:periods.filter(x=>x.progress===100).length, total:periods.length,
        note:periods.filter(x=>x.mode==='ondemand').map(x=>teamName(p,x.teamId)).join(', ')});
      if(editable&&collapsedRows.has(m.id))continue;
      for(const x of periods)rows.push({kind:'period',name:teamName(p,x.teamId),period:x,moduleId:m.id,type:p.teams.find(t=>t.id===x.teamId)?.type});
    }
    if(newModule)rows.push({kind:'module',id:mapName.id,creating:true});
    if(editable)rows.push({kind:'new-module',id:epic.id});
  }
  if(editable&&mapName?.creating&&!mapName.parentId)rows.push({kind:'epic',id:mapName.id,creating:true});
  return rows;
}
function counted(count, forms) {
  const last=count%10, teens=count%100>=11&&count%100<=14;
  return count+' '+forms[teens?2:last===1?0:last>=2&&last<=4?1:2];
}
const rowHierarchy='Эпик / Модуль / Команда';
const monthNames=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const weekdays=['вс','пн','вт','ср','чт','пт','сб'];
function mapRowButton(action,id,label,graphic,extra='') {
  return `<button type="button" class="chip map-row-button" data-action="${action}" data-id="${id}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${graphic}</button>`;
}
function mapNameForm(r,p) {
  const epic=r.kind==='epic';
  return `<form class="map-name-form" data-map-name="${r.id}" novalidate>
    ${field(epic?'Название эпика':'Название модуля',input('mapName',mapName.value,'text','required placeholder="Введите название"'))}
    ${r.creating&&!epic?`<fieldset class="map-new-module-teams"><legend>Команды проекта</legend>${teamOptions(p,mapName)}</fieldset>`:''}
    ${mapFormActions('cancel-map-name',r.id)}
  </form>`;
}
function rowMenu(r) {
  const epic=r.kind==='epic',open=openRowMenu===r.id;
  const action=(key,label)=>`<button type="button" class="quiet" data-action="${key}" data-id="${r.id}">${label}</button>`;
  return `<div class="roadmap-menu">
    ${mapRowButton('row-menu',r.id,`Действия: ${r.name||(epic?'эпик':'модуль')}`,icon(epic?'roadmap-more-inverse':'roadmap-more'),`aria-expanded="${open}"`)}
    ${open?`<div class="roadmap-menu-items">
      ${action('edit-map-name','Переименовать')}
      ${!epic?action('module-teams','Команды модуля'):''}
      ${action(epic?'remove-epic':'remove-module','Удалить')}
    </div>`:''}
  </div>`;
}
function hierarchyLabel(r,p,editable,print) {
  if(r.kind==='new-module')return `<button class="roadmap-object roadmap-add" type="button" data-action="add-module" data-id="${r.id}">${icon('roadmap-plus')}Новый модуль</button>`;
  if(r.creating)return mapNameForm(r,p);
  const epic=r.kind==='epic';
  const expanded=!collapsedRows.has(r.id);
  const title=esc(r.name||(epic?'Новый эпик':'Новый модуль'));
  const graphic=epic?'roadmap-lightning-inverse':expanded||!editable?'roadmap-caret-down':'roadmap-caret-right';
  const editing=editable&&mapName?.id===r.id;
  const teamDraft=openModuleTeams.get(r.id);
  if(print)return `<div class="module-heading"><span class="hierarchy-mark" aria-hidden="true">${epic?'▾':'◇'}</span><span class="module-name">${title}</span></div>`;
  const toggleLabel=`${expanded?'Свернуть':'Развернуть'} ${title}`;
  const toggleAttrs=`data-action="toggle-map-row" data-id="${r.id}" aria-expanded="${expanded}" aria-label="${toggleLabel}"`;
  const name=`<span>${title}</span>`;
  const moduleArrow=editable&&r.expandable?`<button type="button" class="roadmap-module-arrow" ${toggleAttrs}>${icon(graphic)}</button>`:`<span class="roadmap-module-arrow">${icon(graphic)}</span>`;
  return `<div class="roadmap-object">
    ${epic?(editable&&r.expandable?`<button type="button" class="roadmap-object-name" ${toggleAttrs}>${icon(graphic)}${name}</button>`:`<span class="roadmap-object-name">${icon(graphic)}${name}</span>`):`<div class="roadmap-object-name">${moduleArrow}${name}</div>`}
    ${!epic&&r.expandable&&(expanded||!editable)?`<span class="roadmap-module-count" aria-label="Готово ${r.completed} из ${r.total}">${r.completed}/${r.total}</span>`:''}
    ${editable&&epic?mapRowButton('add-module',r.id,'Новый модуль',icon('roadmap-plus-inverse')):''}
    ${editable?rowMenu(r):''}
  </div>
  ${editing?mapNameForm(r,p):''}
  ${editable&&teamDraft?moduleOptions(p,teamDraft):''}`;
}
function periodOptions(x) {
  return `<form class="map-period-form" data-map-period="${x.id}">
    ${field('Срок',`<select name="mode">${opts([['exact','Точные даты'],['approx','Приблизительно'],['ondemand','По необходимости']],x.mode)}</select>`)}
    <div class="two map-approx-fields">
      ${field('Длительность',`<input name="duration" type="number" min="1" max="36600" value="${esc(x.duration||1)}" required>`)}
      ${field('Единица',`<select name="unit">${opts([['days','дней'],['weeks','недель'],['months','месяцев']],x.unit||'days')}</select>`)}
    </div>
    ${field('Готовность, %',`<input name="progress" type="number" min="0" max="100" value="${esc(x.progress)}" required>`)}
    ${field('Комментарий',`<textarea name="comment" rows="2" placeholder=" ">${esc(x.comment)}</textarea>`)}
    <button class="primary" type="submit">Сохранить</button>
  </form>`;
}
function rangeLabel(x) {
  return x.mode==='ondemand'?'По необходимости':x.start&&x.end?`${x.mode==='approx'?'≈ ':''}${fmt(x.start)} — ${fmt(x.end)}`:'Выберите диапазон';
}
function chartLabel(r,p,print,editable) {
  if(!r.period)return hierarchyLabel(r,p,editable,print);
  const x=r.period,hasDates=x.mode!=='ondemand'&&x.start&&x.end;
  const duration=hasDates?`${day(x.end)-day(x.start)+1}`:'-';
  const stateClass=x.progress===100?'complete':x.progress===0?'not-started':'in-progress';
  const stateLabel=x.progress===100?'Готово':x.progress===0?'Не начато':'В процессе';
  const dot=['design','frontend','backend'].includes(r.type)?icon('roadmap-dot-'+r.type):teamMarker(r.type);
  if(print)return `<div class="label-columns"><div class="team-title">${teamMarker(r.type)}<div>${esc(r.name)}<small>${rangeLabel(x)}</small></div></div><div class="duration-cell">${duration}</div><div class="status-cell">${stateLabel} · ${x.progress}%</div></div>`;
  const range=`<span data-range-label>${rangeLabel(x)}</span>${hasDates?`<small data-duration>${counted(Number(duration),['день','дня','дней'])}</small>`:''}`;
  const rangeClass=`roadmap-range ${hasDates?'':'no-range'}`;
  return `<div class="roadmap-team">
    <span class="roadmap-team-name">${dot}<span>${esc(r.name)}</span></span>
    ${editable?`<button type="button" class="${rangeClass}" data-action="toggle-range" data-id="${x.id}" aria-expanded="${openRanges.has(x.id)}" aria-label="Диапазон дат: ${rangeLabel(x)}">${range}</button>`:`<span class="${rangeClass}">${range}</span>`}
    ${editable?`<button type="button" class="roadmap-status ${stateClass}" data-action="toggle-period-editor" data-id="${x.id}" aria-expanded="${openPeriodEditors.has(x.id)}" title="${esc(status(x.progress))}">${stateLabel}</button>`:`<span class="roadmap-status ${stateClass}">${stateLabel}</span>`}
  </div>
  ${editable&&openRanges.has(x.id)?`<div class="map-period-controls">
    ${field('Начало',dateInput('mapStart',x.start,x.end&&x.mode!=='approx'?`max="${esc(x.end)}"`:''))}
    ${field('Окончание',dateInput('mapEnd',x.end,x.start?`min="${esc(x.start)}"`:''))}
  </div>`:''}
  ${editable&&openPeriodEditors.has(x.id)?periodOptions(x):''}`;
}
function chart(p,rows,print=false) {
  const editable=!print&&mode==='work'&&!unsavedProject;
  const start=day(p.scaleStart), end=day(p.scaleEnd), total=end-start+1;
  const pct=d=>(day(d)-start)/total*100;
  const newMap=new Map(flatten(state.project).map(x=>[x.id,x]));
  const now=mode==='work'?today():currentVersion()?.today||today();
  const dayScale=!print&&scaleView==='month'&&total<=3660;
  const quarterScale=!print&&scaleView==='quarter'&&total<=3660;
  const todayDay=day(now);
  const months=[];
  let cursor=p.scaleStart.slice(0,7)+'-01';
  while(day(cursor)<=end&&months.length<1200) {
    const next=approximate(cursor,1,'months'); const last=addDays(next,1);
    const left=Math.max(start,day(cursor)), right=Math.min(end+1,day(last));
    const [y,m]=cursor.split('-').map(Number);
    const placement=`left:${(left-start)/total*100}%;width:${(right-left)/total*100}%`;
    if(dayScale) {
      const dates=Array.from({length:right-left},(_,i)=>{
        const date=new Date((left+i)*86400000), weekday=date.getUTCDay();
        const current=left+i===todayDay;
        return `<div class="day-cell ${weekday===0||weekday===6?'weekend':''}"><small>${weekdays[weekday]}</small><b class="${current?'current-day':''}" ${current?'aria-current="date"':''}>${date.getUTCDate()}</b></div>`;
      });
      months.push(`<div class="month day-month" style="${placement}"><strong>${monthNames[m-1]} ${y}</strong><div class="days">${dates.join('')}</div></div>`);
    } else if(quarterScale) {
      if(left===start||(m-1)%3===0){
        const quarterEnd=Math.min(end+1,day(approximate(cursor,3-(m-1)%3,'months'))+1);
        months.push(`<div class="quarter-band" style="left:${(left-start)/total*100}%;width:${(quarterEnd-left)/total*100}%">${Math.ceil(m/3)} квартал · ${y}</div>`);
      }
      months.push(`<div class="month quarter-month" style="${placement}"><b>${monthNames[m-1]}</b></div>`);
    } else {
      months.push(`<div class="month" style="${placement}"><small>${y} · Q${Math.ceil(m/3)}</small><b>${monthNames[m-1].slice(0,3)}</b></div>`);
    }
    cursor=last;
  }
  function bar(x,type,extra='') {
    if(x?.mode==='ondemand') return '<div class="ondemand-bar" aria-label="По необходимости, без точных сроков">По необходимости</div>';
    if(!x?.start||!x.end||day(x.end)<start||day(x.start)>end) return '';
    const left=Math.max(0,pct(x.start)), right=Math.min(100,(day(x.end)-start+1)/total*100);
    return `<div class="bar ${type||'other'} ${extra} ${!print&&x.progress===0?'unstarted':''}" style="left:${left}%;width:${dayScale?right-left:Math.max(.25,right-left)}%" data-bar="${x.id}" title="${esc(`${fmt(x.start)} → ${fmt(x.end)} · ${status(x.progress)}${x.comment?' · '+x.comment:''}`)}">${!print&&mode==='work'&&x.start>=p.scaleStart?`<button type="button" class="resize-handle start" data-edge="start" aria-label="Изменить начало срока: ${fmt(x.start)}" title="Потяни, чтобы изменить начало. Стрелки на клавиатуре: один день."></button>`:''}<span class="bar-label">${x.mode==='approx'?'≈ ':''}${fmt(x.start)} → ${fmt(x.end)} · ${status(x.progress)}</span>${!print&&x.progress===100?icon('roadmap-bar-check'):''}${!print&&mode==='work'&&x.end<=p.scaleEnd?`<button type="button" class="resize-handle end" data-edge="end" aria-label="Изменить окончание срока: ${fmt(x.end)}" title="Потяни, чтобы изменить окончание. Стрелки на клавиатуре: один день."></button>`:''}</div>`;
  }
  return `<div class="chart ${print?'print-chart':''} ${dayScale?'day-scale':quarterScale?'quarter-scale':''}" ${dayScale||quarterScale?`style="--days:${total}"`:''}><div class="chart-head"><div class="label-header ${print?'label-columns':''}">${print?`<span>${rowHierarchy}</span>`:''}${editable?`<span class="map-preview" aria-live="polite"></span><button type="button" class="quiet roadmap-add-epic" data-action="add-epic">${icon('roadmap-add-epic')}<span>Эпик</span></button>`:''}${print?'<span>Длительность</span><span>Статус</span>':''}</div><div class="timeline months">${months.join('')}</div></div><div class="chart-body">${rows.map(r=>`<div class="chart-row ${r.kind}"><div class="row-label" ${editable?(r.period?`data-period="${r.period.id}" data-module="${r.moduleId}"`:`data-${r.kind}="${r.id}"`):''}>${chartLabel(r,p,print,editable)}</div><div class="timeline">${r.period?bar(r.period,r.type,mode==='compare'?'old':''):''}${mode==='compare'&&r.period&&newMap.has(r.period.id)&&(newMap.get(r.period.id).start!==r.period.start||newMap.get(r.period.id).end!==r.period.end)?bar(newMap.get(r.period.id),r.type,'new'):''}</div></div>`).join('')}${now>=p.scaleStart&&now<=p.scaleEnd?`<div class="today-line" style="--fraction:${(pct(now)+(dayScale?50/total:0))/100}" title="Сегодня · ${fmt(now)}">${dayScale?'':`<span>Сегодня · ${fmt(now)}</span>`}</div>`:''}${p.releases.filter(r=>r.date>=p.scaleStart&&r.date<=p.scaleEnd).map((r,i)=>`<div class="release-line" style="--fraction:${pct(r.date)/100};--offset:${i*22}px"><span>${esc(r.name)} · ${fmt(r.date)}</span></div>`).join('')}</div></div>`;
}
function diffTable() {
  const v=currentVersion(); if(!v)return '';
  const list=changes(v.project,state.project);
  const range=x=>x?`${x.mode==='approx'?'≈ ':''}${fmt(x.start)}${x.end?' → '+fmt(x.end):''}`:'Нет записи';
  return `<section class="diff"><h2>Что изменилось <span class="tag">${list.length}</span></h2><p class="muted">Сравнение всей рабочей карты с «${esc(v.name)}». Добавленные строки и сроки за пределами шкалы показаны здесь.</p>${list.length?`<div class="table-scroll"><table><thead><tr><th>Изменение</th><th>Эпик / модуль</th><th>Команда</th><th>Было</th><th>Стало</th><th>Комментарий</th></tr></thead><tbody>${list.map(x=>`<tr><td>${esc(x.kind)}</td><td>${esc(x.epic)}<br><strong>${esc(x.module)}</strong></td><td>${esc(x.team)}</td><td>${range(x.old)}</td><td>${range(x.current)}</td><td>${esc(x.comment)}</td></tr>`).join('')}</tbody></table></div>`:'<p>Изменений нет.</p>'}</section>`;
}
function render() {
  root.querySelector('.date-calendar:popover-open')?.hidePopover();
  const view=captureViewState(root);
  const p=currentProject(), v=currentVersion();
  const viewOptions=[['work','Рабочая карта'],['history',`Эталоны · ${state.versions.length}`],['compare','Что изменилось']];
  const mapControls=`<div class="map-controls">
    <label class="map-mode-control"><select id="map-mode" aria-label="Вид дорожной карты">${viewOptions.map(([value,label])=>`<option value="${value}" ${mode===value?'selected':''} ${!v&&value!=='work'?'disabled':''}>${label}</option>`).join('')}</select>${icon('scale-caret')}</label>
    ${mode!=='work'?`<select id="version-select" aria-label="Эталон">${opts(state.versions.map(v=>[v.id,v.name]),v?.id)}</select>`:''}
    <div class="scale-toggle" role="group" aria-label="Масштаб дорожной карты">${[['month','Месяц'],['quarter','Квартал'],['full','Весь период']].map(([value,label])=>`<button type="button" data-action="map-scale" data-id="${value}" aria-pressed="${scaleView===value}">${label}</button>`).join('')}</div>
  </div>`;
  root.innerHTML=`${topNavigation()}
    ${storageError?`<div role="alert" class="error-banner">${esc(storageError)}</div>`:''}
    <div class="workspace ${mode!=='work'?'readonly':''} ${mode==='work'&&panelCollapsed?'panel-collapsed':''}">${mode==='work'&&!panelCollapsed?`<aside class="settings-panel" id="settings-panel" aria-labelledby="settings-title">${editor()}</aside>`:''}<main><div class="page-title"><div><div class="eyebrow">ПРОЕКТ / ДОРОЖНАЯ КАРТА</div><h1>${icon('clipboard')}${esc(p.name)}</h1><p class="muted">${mode==='work'?`${counted(p.epics.length,['эпик','эпика','эпиков'])} · ${counted(p.epics.reduce((sum,epic)=>sum+epic.modules.length,0),['модуль','модуля','модулей'])}`:`${mode==='compare'?'Сравнение с эталоном':'Эталон'} «${esc(v?.name)}» · ${fmt(v?.savedAt.slice(0,10))} · Только просмотр`}</p></div><div class="map-actions"><button class="secondary" data-action="print" ${mode==='compare'?'disabled title="Выбери рабочую карту или эталон для экспорта"':''}>${icon('export')}Экспорт в PDF</button>${mode==='work'?'<button class="secondary" data-action="snapshot">Сохранить версию</button>':''}</div></div>
    <section id="map-content" aria-label="Дорожная карта">${mapControls}<div class="filters"><button data-action="filter-all" class="chip ${filter===null?'active':''}" aria-pressed="${filter===null}">Все команды</button>${projectTeams(p).map(t=>`<button data-action="filter-team" data-id="${t.id}" class="chip ${filter?.includes(t.id)?'active':''}" aria-pressed="${!!filter?.includes(t.id)}">${teamChipContent(teamDot(t.type),t.name)}</button>`).join('')}${mode==='work'&&(today()<p.scaleStart||today()>p.scaleEnd)?'<button data-action="today" class="secondary">К сегодня</button>':''}</div>
    <div class="map-panel">${mode!=='work'?`<div class="map-caption">${mode==='history'?'Сохраненная раскладка':'Полупрозрачный: эталон · Сплошной: новый срок'}</div>`:''}<div class="map-scroll">${chart(p,rowsFor(p,mode==='work'&&!unsavedProject))}</div></div>
    ${mode==='work'&&unsavedProject?'<p class="empty">Сохрани настройки проекта, чтобы начать работу с картой.</p>':''}
    ${mode==='compare'?diffTable():''}</section><details class="prototype-tools" id="prototype-tools" ${prototypeToolsOpen?'open':''}><summary><span aria-hidden="true">⚙</span> Настройки прототипа</summary><div class="prototype-tools-body"><p>Рабочая карта заменяется после подтверждения.</p><button type="button" class="secondary" data-action="demo">Демопример</button><button type="button" class="secondary" data-action="empty">Пустая карта</button></div></details></main></div>`;
  decorateControls(root);validateReleaseDates();restoreViewState(root,view);
  if(notice){showStatus(notice);notice='';}
  if(addingTeam&&teamNameError)setFieldError(root.querySelector('#new-team-name'),teamNameError);
  if(focusNewTeam&&addingTeam){
    const field=root.querySelector('#new-team-name');
    field?.focus();
    if(field&&editingTeamId)field.setSelectionRange(field.value.length,field.value.length);
    focusNewTeam=false;
  }
  if(mapName?.focus){
    const name=root.querySelector(`[data-map-name="${mapName.id}"] input`);
    if(name){name.focus();name.select();mapName.focus=false;}
  }
}
root.addEventListener('toggle',e=>{
  if(e.target.matches('.project-switcher,.account-menu'))syncDisclosure(e.target);
  if(e.target.id==='prototype-tools')prototypeToolsOpen=e.target.open;
},true);
root.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target;
  if(form?.dataset?.mapName){submitMapName(form);return;}
  if(form?.dataset?.mapTeams){submitModuleTeams(form.dataset.mapTeams);return;}
  if(form?.dataset?.mapPeriod){submitPeriodOptions(form);return;}
  if(saveProjectSettings())render();
});
root.addEventListener('invalid',e=>{e.preventDefault();setFieldError(e.target,fieldErrorMessage(e.target));},true);
root.addEventListener('input',e=>{
  const el=e.target,key=el.dataset.key; if(!key)return;
  if(key==='newTeamName'){newTeamName=el.value;teamNameError='';setFieldError(el);return;}
  setFieldError(el);
  if(el.type==='date'&&el.hasAttribute('data-empty'))el.dataset.empty=String(!el.value);
  if(key==='scaleStart'){
    const end=root.querySelector('[data-key="scaleEnd"]');
    if(end)end.min=el.value;
  }
  if(key==='mapName'){if(mapName)mapName.value=el.value;return;}
  if(key.startsWith('map'))return;
  const rId=el.closest('[data-release]')?.dataset.release;
  const target=draft.releases.find(r=>r.id===rId)||draft;
  target[key]=el.value;dirty=true;notice='';
  if((rId&&key==='date')||key==='scaleStart'||key==='scaleEnd')validateReleaseDates();
});
root.addEventListener('change',e=>{
  if(e.target.id==='version-select'){
    selected=e.target.value;render();
    root.querySelector('#version-select')?.focus();
  }
  if(e.target.id==='map-mode'){
    mode=e.target.value;filter=null;render();
    root.querySelector('#map-mode')?.focus();
  }
});
const mapActions=new Set(['add-epic','add-module','edit-map-name','cancel-map-name','remove-epic','remove-module','toggle-map-row','module-teams','cancel-module-teams','toggle-period-editor','toggle-range','row-menu']);
async function handleMapAction(action,id) {
  if(action==='row-menu'){
    openRowMenu=openRowMenu===id?'':id;render();return;
  }
  openRowMenu='';
  const toggles={'toggle-map-row':collapsedRows,'toggle-period-editor':openPeriodEditors,'toggle-range':openRanges};
  const expanded=toggles[action];
  if(expanded){
    if(expanded.has(id))expanded.delete(id);
    else expanded.add(id);
    render();return;
  }
  if(action==='cancel-map-name'){
    if(!mapName)return;
    const {creating,parentId}=mapName;
    mapName=null;render();
    const selector=creating?(parentId?`[data-action="add-module"][data-id="${parentId}"]`:'[data-action="add-epic"]'):`[data-action="edit-map-name"][data-id="${id}"]`;
    root.querySelector(selector)?.focus();
    return;
  }
  if(action==='cancel-module-teams'||action==='module-teams'&&openModuleTeams.has(id)){
    closeModuleTeams(id);return;
  }
  if(!mapReady())return;
  const project=prepareParticipation(clone(state.project));
  const epic=project.epics.find(e=>e.id===id||e.modules.some(m=>m.id===id));
  const module=epic?.modules.find(m=>m.id===id);
  if(action==='module-teams'){
    if(!module)return;
    openModuleTeams.set(id,{
      id,disabledTeamIds:[...module.disabledTeamIds],
      onDemandTeamIds:[...(module.onDemandTeamIds||[])]
    });
    render();return;
  }
  if(action==='edit-map-name'){
    mapName={id,value:(module||epic).name,focus:true};render();return;
  }
  if(action==='add-epic'||action==='add-module'){
    const parentId=action==='add-module'?id:'';
    if(parentId)collapsedRows.delete(parentId);
    openNewMapName(parentId);render();return;
  }
  const removingEpic=action==='remove-epic';
  const item=removingEpic?epic:module;
  const hasData=item.name.trim()||(mapName?.id===id&&mapName.value.trim())||
    (removingEpic?item.modules.length:item.periods.some(p=>p.start||p.end||p.comment||p.progress)||item.disabledTeamIds.length||item.onDemandTeamIds?.length);
  const label=removingEpic?'эпик':'модуль';
  const current=state.project;
  if(hasData&&!await openDialog({title:`Удалить ${label}?`,description:`Данные ${removingEpic?'эпика и его модулей':'модуля'} будут удалены из рабочей карты. Сохраненные эталоны останутся.`,confirmLabel:`Удалить ${label}`,destructive:true}))return;
  if(current!==state.project||!mapReady())return;
  if(removingEpic)project.epics=project.epics.filter(e=>e.id!==id);
  else epic.modules=epic.modules.filter(m=>m.id!==id);
  if(saveMap(project)){
    const removed=removingEpic?[id,...epic.modules.map(m=>m.id)]:[id];
    for(const rowId of removed){collapsedRows.delete(rowId);openModuleTeams.delete(rowId);}
    if(removed.includes(mapName?.id)||removed.includes(mapName?.parentId))mapName=null;
  }
  render();
}
function submitMapName(form) {
  if(!mapReady())return;
  const field=form.querySelector('input');
  const name=field.value.trim();
  if(!name){setFieldError(field,'Введите название');field.focus();return;}
  const project=clone(state.project),id=form.dataset.mapName;
  if(!mapName||mapName.id!==id)return;
  const {creating,parentId,disabledTeamIds}=mapName;
  if(creating&&parentId){
    const epic=project.epics.find(e=>e.id===parentId);
    if(!epic)return;
    const module={id,name,periods:[],disabledTeamIds};
    ensureTeamPeriods(project,module,{emptyDates:true});
    epic.modules.push(module);
  }else if(creating)project.epics.push({id,name,modules:[]});
  else {
    const item=project.epics.find(e=>e.id===id)||project.epics.flatMap(e=>e.modules).find(m=>m.id===id);
    if(!item)return;
    item.name=name;
  }
  if(saveMap(project)){
    if(creating&&parentId)filter=null;
    mapName=null;
  }
  render();
  if(!mapName)root.querySelector(`[data-action="row-menu"][data-id="${id}"]`)?.focus();
}
function closeModuleTeams(id) {
  openModuleTeams.delete(id);
  render();
  root.querySelector(`[data-action="row-menu"][data-id="${id}"]`)?.focus();
}
function submitModuleTeams(id) {
  if(!mapReady())return;
  const options=openModuleTeams.get(id);
  if(!options)return;
  const project=prepareParticipation(clone(state.project));
  const module=project.epics.flatMap(e=>e.modules).find(m=>m.id===id);
  if(!module)return;
  const activeIds=new Set(projectTeams(project).map(t=>t.id));
  for(const key of ['disabledTeamIds','onDemandTeamIds']){
    module[key]=[...(module[key]||[]).filter(teamId=>!activeIds.has(teamId)),
      ...options[key].filter(teamId=>activeIds.has(teamId))];
  }
  ensureTeamPeriods(project,module,{emptyDates:true});
  if(saveMap(project))closeModuleTeams(id);
  else render();
}
function mapPeriod(project,id) {
  const module=project.epics.flatMap(e=>e.modules).find(m=>m.periods.some(p=>p.id===id));
  return {module,period:module?.periods.find(p=>p.id===id)};
}
function submitPeriodOptions(form) {
  if(!mapReady())return;
  const project=clone(state.project);
  const {module,period}=mapPeriod(project,form.dataset.mapPeriod);
  if(!period)return;
  const {mode,duration,unit,progress,comment}=form.elements;
  const onDemand=(module.onDemandTeamIds||[]).includes(period.teamId);
  if(!onDemand||mode.value!=='ondemand')period.mode=mode.value;
  if(onDemand&&mode.value!=='ondemand')toggleParticipation(module,'onDemandTeamIds',period.teamId);
  period.duration=Number(duration.value);
  period.unit=unit.value;
  period.progress=Number(progress.value);
  period.comment=comment.value;
  if(period.mode==='approx')period.end=period.start?approximate(period.start,period.duration,period.unit):'';
  if(saveMap(project))openPeriodEditors.delete(period.id);
  render();
  root.querySelector(`[data-action="toggle-period-editor"][data-id="${period.id}"]`)?.focus();
}
root.addEventListener('change',e=>{
  const field=e.target,key=field.dataset.key;
  if(key!=='mapStart'&&key!=='mapEnd')return;
  if(!mapReady()){render();return;}
  const project=clone(state.project);
  if(!field.validity.valid){setFieldError(field,'Начало должно быть не позже окончания');return;}
  const {module,period}=mapPeriod(project,field.closest('[data-period]').dataset.period);
  const onDemand=(module.onDemandTeamIds||[]).includes(period.teamId);
  if(onDemand)toggleParticipation(module,'onDemandTeamIds',period.teamId);
  if(onDemand||period.mode==='ondemand'){
    period.mode='exact';
    period.start='';
    period.end='';
  }
  if(key==='mapEnd'&&period.mode==='approx')period.mode='exact';
  if(key==='mapStart'){
    period.start=field.value;
    if(period.mode==='approx')period.end=period.start?approximate(period.start,period.duration,period.unit):'';
  }else period.end=field.value;
  saveMap(project);render();
});
root.addEventListener('click',e=>{
  if(!addingTeam||editingTeamId||newTeamName.trim()||e.target.closest('.new-team-form, [data-action="add-team"]'))return;
  addingTeam=false;
  newTeamName='';
  teamNameError='';
  root.querySelector('.new-team-form')?.remove();
},true);
root.addEventListener('click',async e=>{
  root.querySelectorAll?.('.project-switcher[open],.account-menu[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});
  const button=e.target.closest('[data-action]');
  if(openRowMenu&&!e.target.closest('.roadmap-menu')){
    openRowMenu='';
    if(!button){render();return;}
  }
  if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  notice='';
  if(action==='switch-project'){if(id!==state.project.id)openWorkspaceProject(id);else root.querySelector('.project-switcher')?.removeAttribute('open');return;}
  if(action==='create-project'){openWorkspaceProject('',true);return;}
  if(action==='delete-project'){
    if(unsavedProject){
      if(!await openDialog({title:'Удалить черновик?',description:'Введенные настройки нового проекта будут сброшены.',confirmLabel:'Удалить черновик',destructive:true}))return;
      const previous=state.projects.find(entry=>entry.project.id===state.activeProjectId)||state.projects[0];
      if(previous)openWorkspaceProject(previous.project.id);
      else {state={...state,project:blank(),versions:[]};resetProjectView();}
      return;
    }
    const {project}=state;
    if(!await openDialog({title:'Удалить проект?',description:`Проект «${project.name}» и все его сохраненные версии будут удалены.`,confirmLabel:'Удалить проект',destructive:true}))return;
    const projects=state.projects.filter(entry=>entry.project.id!==project.id);
    const next=projects[0]||{project:null,versions:[],activeProjectId:null};
    if(!persist({...state,...next,projects})){render();return;}
    unsavedProject=!state.project;
    if(unsavedProject)state={...state,project:blank()};
    resetProjectView();return;
  }
  if(action==='toggle-panel'){panelCollapsed=!panelCollapsed;render();root.querySelector('.panel-layout-button')?.focus();return;}
  if(action==='add-team'){editingTeamId='';newTeamName='';addingTeam=true;focusNewTeam=true;teamNameError='';render();return;}
  if(action==='edit-team'){const team=draft.teams.find(t=>t.id===id);if(!team||isBaseTeam(team))return;editingTeamId=id;newTeamName=team.name;addingTeam=true;focusNewTeam=true;teamNameError='';render();return;}
  if(action==='cancel-team'){addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';render();return;}
  if(action==='confirm-team'){createCustomTeam();return;}
  if(action==='remove-team'){
    const t=draft.teams.find(t=>t.id===id);if(!t||isBaseTeam(t))return;
    if(!await openDialog({title:'Удалить команду?',description:`Команда «${t.name}» и ее периоды будут удалены из рабочей карты после сохранения проекта. Сохраненные эталоны останутся.`,confirmLabel:'Удалить команду',destructive:true}))return;
    if(editingTeamId===id){addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';}
    draft.teams=draft.teams.filter(t=>t.id!==id);draft.disabledTeamIds=(draft.disabledTeamIds||[]).filter(x=>x!==id);
    draft.epics.forEach(e=>e.modules.forEach(m=>{m.periods=m.periods.filter(p=>p.teamId!==id);m.disabledTeamIds=(m.disabledTeamIds||[]).filter(x=>x!==id);m.onDemandTeamIds=(m.onDemandTeamIds||[]).filter(x=>x!==id);}));
    dirty=true;render();return;
  }
  if(mapActions.has(action)){await handleMapAction(action,id);return;}
  if(action==='project-team'){
    let team=draft.teams.find(t=>t.id===id);
    if(!team){team={id:uid(),type:button.dataset.type,name:teamTypes.find(t=>t[0]===button.dataset.type)[1]};draft.teams.push(team);}
    else toggleParticipation(draft,'disabledTeamIds',team.id);
    for(const e of draft.epics) for(const mod of e.modules) ensureTeamPeriods(draft,mod);
    dirty=true;render();return;
  }

  if(action==='map-scale'){scaleView=id;render();return;}
  if(action==='filter-all'){filter=null;render();return;}
  if(action==='filter-team'){filter=filter===null?[id]:filter.includes(id)?filter.filter(t=>t!==id):[...filter,id];render();return;}
  if(action==='print'){exportPDF();return;}
  if(action==='snapshot'){
    if(unsavedProject||dirty){notice='Сначала сохрани изменения в редакторе.';render();return;}
    const name=await openDialog({title:'Сохранить версию',description:'Сохраним всю карту и ее раскладку независимо от выбранного среза команд.',confirmLabel:'Сохранить версию',input:{label:'Название эталона',value:`Эталон ${state.versions.length+1}`}});if(!name)return;
    const v=snapshot(state.project,name.trim());if(persist({...state,versions:[...state.versions,v]})){selected=v.id;notice='Эталон сохранен. Рабочую карту можно менять дальше.';}render();return;
  }
  if(action==='demo'||action==='empty'){
    if(!await openDialog({title:action==='demo'?'Загрузить демопример?':'Очистить рабочую карту?',description:'Данные открытого проекта будут заменены. Его эталоны и остальные проекты сохранятся.',confirmLabel:action==='demo'?'Загрузить пример':'Очистить карту',destructive:true}))return;
    const project=action==='demo'?demo():blank();project.id=state.project.id;if(persist({...state,project})){panelCollapsed=false;addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';draft=prepareParticipation(clone(project));dirty=false;mode='work';filter=null;mapName=null;resetMapTree();}render();return;
  }
  if(action==='today'){
    const project=clone(state.project);project.scaleStart=today().slice(0,7)+'-01';project.scaleEnd=approximate(project.scaleStart,6,'months');
    if(persist({...state,project})){draft.scaleStart=project.scaleStart;draft.scaleEnd=project.scaleEnd;}render();return;
  }
  if(action==='remove-release'){
    const release=draft.releases.find(r=>r.id===id);
    if(!release)return;
    const saved=state.project.releases.some(r=>r.id===id&&r.name.trim()&&r.date);
    if((saved||(release.name.trim()&&release.date))&&!await openDialog({
      title:'Убрать релиз?',description:'Релиз будет убран из рабочей карты после сохранения. Эталоны останутся.',
      confirmLabel:'Убрать релиз',destructive:true
    }))return;
  }
  if(action==='add-release'){const r={id:uid(),name:'',date:''};draft.releases.push(r);draft.releaseId=r.id;}
  if(action==='remove-release'){draft.releases=draft.releases.filter(r=>r.id!==id);if(draft.releaseId===id)draft.releaseId=draft.releases.at(-1)?.id||'';}
  dirty=true;render();
});
function applyMapEdit(original,shift,edge) {
  const project=clone(state.project),p=project.epics.flatMap(e=>e.modules).flatMap(m=>m.periods).find(p=>p.id===original.id);
  Object.assign(p,shiftPeriod(p,shift,edge));
  if(saveMap(project)){notice=`Срок сохранен: ${fmt(p.start)} → ${fmt(p.end)}${p.mode==='approx'&&edge!=='move'?' · Приблизительная длительность теперь в днях':''}`;}
  render();
}
root.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&openRowMenu){
    const id=openRowMenu;openRowMenu='';render();
    root.querySelector(`[data-action="row-menu"][data-id="${id}"]`)?.focus();return;
  }
  if(handleComponentKey(e,root))return;
  if(e.target.id==='new-team-name'&&e.key==='Enter'){e.preventDefault();createCustomTeam();return;}
  if(e.target.id==='new-team-name'&&e.key==='Escape'){e.preventDefault();addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';render();return;}
  const handle=e.target.closest('[data-edge]');if(!handle||!['ArrowLeft','ArrowRight'].includes(e.key)||mode!=='work')return;
  e.preventDefault();if(!mapReady())return;
  const id=handle.closest('[data-bar]').dataset.bar,edge=handle.dataset.edge;
  const original=flatten(state.project).find(x=>x.id===id);applyMapEdit(original,e.key==='ArrowLeft'?-1:1,edge);
  root.querySelector(`[data-bar="${id}"] [data-edge="${edge}"]`)?.focus();
});
root.addEventListener('pointerdown',e=>{
  const bar=e.target.closest('[data-bar]');if(!bar||mode!=='work'||e.button!==0)return;
  if(!mapReady())return;
  e.preventDefault();const original=flatten(state.project).find(x=>x.id===bar.dataset.bar);if(!original)return;
  const edge=e.target.closest('[data-edge]')?.dataset.edge||'move';
  const x=e.clientX,width=bar.parentElement.getBoundingClientRect().width,total=day(state.project.scaleEnd)-day(state.project.scaleStart)+1;
  const feedback=root.querySelector('.map-preview');
  bar.setPointerCapture(e.pointerId);bar.classList.add('dragging');let shift=0;
  const move=event=>{
    shift=Math.round((event.clientX-x)/width*total);
    const preview=shiftPeriod(original,shift,edge);
    const left=Math.max(0,(day(preview.start)-day(state.project.scaleStart))/total*100);
    const right=Math.min(100,(day(preview.end)-day(state.project.scaleStart)+1)/total*100);
    bar.style.left=`${left}%`;bar.style.width=`${right-left}%`;
    const label=`${preview.mode==='approx'?'≈ ':''}${fmt(preview.start)} → ${fmt(preview.end)}`;
    bar.querySelector('.bar-label').textContent=label;bar.title=label;
    const row=bar.closest('.chart-row');
    for(const [key,value] of [['mapStart',preview.start],['mapEnd',preview.end]]){
      const field=row.querySelector(`[data-key="${key}"]`);
      if(field)field.value=value;
    }
    const range=row.querySelector('[data-range-label]');
    if(range)range.textContent=rangeLabel(preview);
    const duration=row.querySelector('[data-duration]');
    if(duration)duration.textContent=counted(day(preview.end)-day(preview.start)+1,['день','дня','дней']);
    if(feedback&&feedback.textContent!==label)feedback.textContent=label;
  };
  const cleanup=()=>{bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',stop);bar.removeEventListener('pointercancel',cancel);bar.removeEventListener('lostpointercapture',cancel);};
  const stop=()=>{cleanup();if(shift)applyMapEdit(original,shift,edge);else render();};
  const cancel=()=>{cleanup();render();};
  bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',stop);bar.addEventListener('pointercancel',cancel);bar.addEventListener('lostpointercapture',cancel);
});
function exportPDF() {
  if(mode==='compare'){notice='Для экспорта выбери рабочую карту или эталон.';render();return;}
  const p=currentProject(),rows=rowsFor(p),v=currentVersion(),label=filter===null?'Все команды':p.teams.filter(t=>filter.includes(t.id)).map(t=>t.name).join(', ')||'Команды не выбраны';
  const printRoot=document.querySelector('#print-root');
  const page=(pageRows,i,count)=>`<section class="print-page"><div class="print-title"><div><h1>${icon('clipboard')}${esc(p.name)}</h1><p>${mode==='work'?'Рабочая карта':`Эталон «${esc(v.name)}» · ${fmt(v.savedAt.slice(0,10))}`}</p><p>Срез: ${esc(label)}</p></div><span>${i+1} / ${count}</span></div>${chart(p,pageRows,true)}<div class="legend"><span>≈ Приблизительно</span><span>Пунктир: по необходимости</span><span>Не начато: 0% · В работе: 1–99% · Готово: 100%</span></div></section>`;
  // Измеряем реальные строки, включая длинные названия и предупреждения.
  printRoot.style.cssText='display:block;position:absolute;left:-20000px;top:0;visibility:hidden;width:1920px';
  printRoot.innerHTML=page(rows,0,1);
  const heights=new Map(rows.map((r,i)=>[r,printRoot.querySelectorAll('.chart-row')[i].getBoundingClientRect().height]));
  const budget=1080-84-20-4-printRoot.querySelector('.print-title').getBoundingClientRect().height-printRoot.querySelector('.chart-head').getBoundingClientRect().height-printRoot.querySelector('.legend').getBoundingClientRect().height;
  const pages=[];let chunk=[],used=0,epic=null,module=null;
  for(const r of rows){
    const height=heights.get(r);
    if(used+height>budget&&chunk.length){
      pages.push(chunk);chunk=[];used=0;
      if(r.kind!=='epic'&&epic){chunk.push(epic);used+=heights.get(epic);}
      if(r.kind==='period'&&module){chunk.push(module);used+=heights.get(module);}
    }
    if(used+height>budget){printRoot.innerHTML='';printRoot.style.cssText='';notice='Одна строка слишком велика для PDF. Сократи ее название или количество текста в предупреждениях.';render();return;}
    chunk.push(r);used+=height;if(r.kind==='epic'){epic=r;module=null;}if(r.kind==='module')module=r;
  }
  if(chunk.length||!pages.length)pages.push(chunk);
  printRoot.innerHTML=pages.map((rows,i)=>page(rows,i,pages.length)).join('');
  printRoot.style.cssText='';
  window.print();
}
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
resetMapTree();
render();

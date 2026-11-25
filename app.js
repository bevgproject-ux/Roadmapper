import {uid,clone,today,day,addDays,fmt,status,approximate,blank,demo,warnings,flatten,changes,snapshot,shiftPeriod,projectTeams,moduleTeams,visiblePeriods,prepareParticipation,ensureTeamPeriods,toggleParticipation,prepareWorkspace,syncWorkspace} from './model.js';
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
let draft=projectDraft(), mode='work', selected='', filter=null, activeModule='', notice='', dirty=false;
let panel='project', panelModule='', editorStep=1,teamsOpen=true,focusTeam='',openTeams=new Set();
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
function save({transition=false,explicitSave=false}={}) {
  const form=document.querySelector('#editor');
  if(!form.checkValidity()){form.querySelector(':invalid')?.focus();return false;}
  for(const e of draft.epics) for(const m of e.modules) for(const p of m.periods) {
    if(p.mode==='approx' && p.start) p.end=approximate(p.start,Number(p.duration),p.unit);
    if(p.mode!=='ondemand'&&(!p.start||!p.end||p.end<p.start)) { notice='Проверь даты: начало и окончание обязательны, окончание не раньше начала.'; render(); return false; }
  }
  if(draft.scaleEnd<draft.scaleStart) {notice='Окончание шкалы должно быть не раньше начала.';render();return false;}
  if(!persist({...state,project:clone(draft)},explicitSave)) {render();return false;}
  if(explicitSave)unsavedProject=false;
  dirty=false; notice=transition?'':'Изменения сохранены'; return true;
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
  draft=projectDraft();mode='work';selected='';filter=null;activeModule='';panel='project';panelModule='';editorStep=1;panelCollapsed=false;
  addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';focusNewTeam=false;focusTeam='';openTeams.clear();notice='';
  render();
  const scroller=root.querySelector('.settings-scroll');
  if(scroller)scroller.scrollTop=0;
}
function topNavigation() {
  return `<header class="top-navigation"><div class="navigation-start"><span class="brand-icon square-logo" role="img" aria-label="Живая дорожная карта"></span>${mode==='work'&&panel?`<button type="button" class="panel-layout-button" data-action="toggle-panel" aria-label="${panelCollapsed?'Развернуть':'Свернуть'} панель настроек" aria-controls="settings-panel" aria-expanded="${!panelCollapsed}">${layoutIcon}</button>`:''}<details class="project-switcher"><summary aria-label="Переключить проект"><span class="project-switcher-name">${esc(state.project.name)}</span>${icon('project-caret')}</summary><div class="project-dropdown"><div class="dropdown-caption">Проекты · ${state.projects.length}</div>${state.projects.map(entry=>`<button type="button" class="project-option ${entry.project.id===state.project.id?'selected':''}" data-action="switch-project" data-id="${entry.project.id}" aria-current="${entry.project.id===state.project.id?'true':'false'}"><span>${esc(entry.project.name)}</span><span aria-hidden="true">${entry.project.id===state.project.id?'✓':''}</span></button>`).join('')}<button type="button" class="create-project-option" data-action="create-project"><span aria-hidden="true">＋</span> Создать проект</button></div></details></div><div class="navigation-end"><button type="button" class="primary create-project-button" data-action="create-project" aria-label="Создать проект">${icon('create')} <span class="create-project-label">Создать проект</span></button><details class="account-menu"><summary aria-label="Аккаунт"><span class="account-avatar" aria-hidden="true">А</span></summary><div class="account-dropdown"><strong>Администратор</strong><span>Локальный профиль</span></div></details></div></header>`;
}
function teamName(p,id) {return p.teams.find(t=>t.id===id)?.name||'Команда';}
function periodFields(p,m) {
  const w=warnings(draft).filter(w=>w.periodId===p.id);
  return `<div class="period-editor" data-period="${p.id}"><div class="row between"><strong><span class="dot ${draft.teams.find(t=>t.id===p.teamId)?.type}"></span>${esc(teamName(draft,p.teamId))}</strong></div>
    ${field('Срок',`<select data-key="mode">${opts([['exact','Точные даты'],['approx','Приблизительно'],['ondemand','По необходимости']],p.mode)}</select>`)}
    ${p.mode==='ondemand'?'<p class="muted">Участие без дат. Полоса на шкале не отображается.</p>':`<div class="two">${field('Начало',dateInput('start',p.start,'required'))}${p.mode==='exact'?field('Окончание',dateInput('end',p.end,`required ${p.start?`min="${p.start}"`:''}`)):field('Длительность',`<div class="row">${input('duration',p.duration,'number','min="1" max="36600" required')}<select data-key="unit">${opts([['days','дней'],['weeks','недель'],['months','месяцев']],p.unit)}</select></div>`)}</div>${p.mode==='approx'?`<small>≈ ${fmt(p.start)} → ${fmt(p.end)}</small>`:''}`}
    ${field('Готовность, %',input('progress',p.progress,'number','min="0" max="100" required'))}
    ${field('Комментарий',`<textarea data-key="comment" rows="2" placeholder=" ">${esc(p.comment)}</textarea>`)}
    ${w.map(x=>`<p class="warning">${esc(x.message)}</p>`).join('')}</div>`;
}
function editor() {
  const modules=draft.epics.flatMap(e=>e.modules.map(m=>({...m,epic:e.name})));
  if(!modules.some(m=>m.id===activeModule)) activeModule=modules[0]?.id||'';
  const m=modules.find(m=>m.id===activeModule);
  const activeTeams=projectTeams(draft);
  const presetChips=teamTypes.filter(([type])=>type!=='other').map(([type,name])=>{
    const team=draft.teams.find(team=>team.type===type&&!team.custom);
    const selected=activeTeams.some(activeTeam=>activeTeam.id===team?.id);
    return `<button type="button" class="chip" aria-pressed="${selected}" data-action="project-team" data-type="${type}" data-id="${team?.id||''}" title="${esc(team?.name||name)}">${teamChipContent(teamMarker(type),team?.name||name)}</button>`;
  });
  return `<form id="editor" novalidate><div class="settings-scroll">
    <nav class="setup-steps" aria-label="Разделы настроек"><button type="button" id="settings-tab-project" aria-controls="settings-content" data-action="step" data-id="1" aria-current="${editorStep===1?'step':'false'}" class="${editorStep===1?'active':''}">${icon('project')}Проект</button><button type="button" id="settings-tab-modules" aria-controls="settings-content" data-action="step" data-id="2" aria-current="${editorStep===2?'step':'false'}" class="${editorStep===2?'active':''}">${icon('modules')}Модули</button></nav><div id="settings-content" role="tabpanel" aria-labelledby="settings-tab-${editorStep===1?'project':'modules'}">
    ${editorStep===1?`<section class="setup-section project-name-section"><h3 id="project-name-heading">Название проекта</h3><label class="form-field">${input('name',draft.name,'text','required aria-labelledby="project-name-heading" placeholder="Введите название проекта"')}</label></section>
    <section id="project-teams"><h3>Команды · ${activeTeams.length}</h3><div class="row wrap team-presets"><div class="team-presets-first-row">${presetChips.slice(0,3).join('')}</div>${presetChips.slice(3).join('')}${customTeamChips()}<button type="button" class="chip add-team-chip" data-action="add-team"><span class="chip-icon">${icon('plus-small')}</span><span class="chip-label">Добавить команду</span></button></div>${addingTeam?`<div class="new-team-form"><label class="form-field">${input('newTeamName',newTeamName,'text','id="new-team-name" aria-label="Название команды" maxlength="100" autocomplete="off" placeholder="Введите название команды"')}</label><div class="row"><button type="button" class="primary" data-action="confirm-team">${editingTeamId?'Сохранить':'Добавить'}</button><button type="button" class="quiet" data-action="cancel-team"><span class="text-button-label">Отмена</span></button></div></div>`:''}</section>
    <section class="setup-section scale-section"><h3>Временные рамки</h3><div class="two scale-fields">${field('Начало шкалы',dateInput('scaleStart',draft.scaleStart,'required'))}${field('Конец шкалы',dateInput('scaleEnd',draft.scaleEnd,`required min="${esc(draft.scaleStart)}"`))}</div></section>
    <section class="setup-section release-section"><div class="row between"><h3>Ограничение по релизу</h3><button type="button" class="quiet add-release-button" data-action="add-release" aria-label="Добавить релиз">${icon('release-add')}</button></div>${draft.releases.map(r=>`<div class="release-editor" data-release="${r.id}"><div class="release-fields">${field('Название релиза',input('name',r.name,'text','required placeholder="Введите название релиза"'))}${field('Дата',dateInput('date',r.date,'required'))}</div><button type="button" class="quiet danger" data-action="remove-release" data-id="${r.id}"><span class="figma-icon text-button-icon" aria-hidden="true"></span><span class="text-button-label">Убрать релиз</span></button></div>`).join('')}</section>`:`
    <details open><summary>Эпики и модули</summary>${draft.epics.map(e=>`<div class="epic-editor" data-epic="${e.id}">${field('Эпик',input('name',e.name,'text','required placeholder="Введите название эпика"'))}<div class="row"><button type="button" class="quiet" data-action="add-module" data-id="${e.id}"><span class="text-button-label">+ Модуль</span></button><button type="button" class="quiet danger" data-action="remove-epic" data-id="${e.id}"><span class="text-button-label">Убрать эпик</span></button></div>${e.modules.map(m=>`<button type="button" class="module-tab ${activeModule===m.id?'active':''}" data-action="select-module" data-id="${m.id}">${esc(m.name)}<span>→</span></button>`).join('')}</div>`).join('')}<button type="button" class="secondary" data-action="add-epic">+ Эпик</button></details>
    ${m?`<section data-module="${m.id}"><h3>Модуль</h3>${field('Название модуля',input('name',m.name,'text','required placeholder="Введите название модуля"'))}<label class="check"><input type="checkbox" data-key="architecture" ${m.architecture?'checked':''}>Архитектура описана в требованиях</label><p class="muted">Бэкенд может идти параллельно с дизайном. Фронтенд ждет окончания дизайна.</p><button type="button" class="chip" data-action="module-teams" data-id="${m.id}">Команды · ${moduleTeams(draft,m).length} из ${projectTeams(draft).length}</button>${m.periods.filter(x=>moduleTeams(draft,m).some(t=>t.id===x.teamId)).map(p=>periodFields(p,m)).join('')}<button type="button" class="quiet danger" data-action="remove-module" data-id="${m.id}"><span class="text-button-label">Убрать модуль</span></button></section>`:'<p class="muted">Добавь эпик и модуль, затем выбери команды.</p>'}
    `}
    </div>${editorStep===1?`<div class="delete-project-section"><button type="button" class="quiet delete-project-button" data-action="delete-project"><span class="figma-icon text-button-icon" aria-hidden="true"></span><span class="text-button-label">Удалить проект</span></button></div>`:''}</div><div class="save-bar"><button class="primary" type="submit">${editorStep===1?'Сохранить и перейти к модулям':'Сохранить изменения'}</button>${editorStep===2?'<button type="button" class="quiet" data-action="step" data-id="1"><span class="text-button-label">← Настройки проекта</span></button>':''}</div></form>`;
}
function modulePanel() {
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===panelModule);
  if(!m)return '<p>Модуль не найден</p>';
  return `<div class="module-settings"><h3>${esc(m.name)}</h3><p class="muted">Команды · ${moduleTeams(draft,m).length} из ${projectTeams(draft).length}. Настройка действует для всех периодов модуля.</p>${projectTeams(draft).map(t=>{const enabled=moduleTeams(draft,m).some(x=>x.id===t.id);return `<section><label class="check"><input type="checkbox" role="switch" data-participation="disabledTeamIds" data-module-id="${m.id}" data-team-id="${t.id}" ${enabled?'checked':''}>${esc(t.name)}</label>${enabled?`<label class="check"><input type="checkbox" data-participation="onDemandTeamIds" data-module-id="${m.id}" data-team-id="${t.id}" ${(m.onDemandTeamIds||[]).includes(t.id)?'checked':''}>По необходимости, без точных сроков</label>`:''}</section>`;}).join('')||'<p class="muted">Сначала включи команды в настройках проекта.</p>'}</div>`;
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
function saveParticipation() {
  if(unsavedProject||draft.releases.some(release=>!release.name||!release.date||releaseDateError(release)))dirty=true;
  else if(persist({...state,project:clone(draft)})){dirty=false;notice='Участие команд сохранено';}
  else dirty=true;
  render();
}
root.addEventListener('change',e=>{
  const el=e.target;if(!el.dataset.participation)return;
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===el.dataset.moduleId);
  toggleParticipation(m,el.dataset.participation,el.dataset.teamId);
  ensureTeamPeriods(draft,m);saveParticipation();
});
function rowsFor(p) {
  const rows=[];
  for(const e of p.epics) {
    const ms=e.modules.filter(m=>visiblePeriods(p,m).some(x=>filter===null||filter.includes(x.teamId))||filter===null);
    if(!ms.length) continue;
    rows.push({kind:'epic',name:e.name});
    for(const m of ms) {
      const periods=visiblePeriods(p,m).filter(x=>filter===null||filter.includes(x.teamId));
      rows.push({kind:'module',moduleId:m.id,count:moduleTeams(p,m).length,total:projectTeams(p).length,name:m.name,note:periods.filter(x=>!x.start).map(x=>teamName(p,x.teamId)).join(', ')});
      for(const x of periods) rows.push({kind:'period',name:teamName(p,x.teamId),period:x,type:p.teams.find(t=>t.id===x.teamId)?.type});
    }
  }
  return rows;
}
function counted(count, forms) {
  const last=count%10, teens=count%100>=11&&count%100<=14;
  return count+' '+forms[teens?2:last===1?0:last>=2&&last<=4?1:2];
}
const rowHierarchy='Эпик / Модуль / Команда';
const monthNames=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const weekdays=['вс','пн','вт','ср','чт','пт','сб'];
function chartLabel(r,print,w) {
  if(!r.period) return `<div class="module-heading"><span class="hierarchy-mark" aria-hidden="true">${print?(r.kind==='epic'?'▾':'◇'):icon(r.kind==='epic'?'epic':'module-caret')}</span><span class="module-name">${esc(r.name)}</span>${r.kind==='epic'&&!print?icon('stack'):''}${r.kind==='module'&&!print&&mode==='work'?`<button class="chip" data-action="module-teams" data-id="${r.moduleId}" aria-label="Команды · ${r.count} из ${r.total}" title="Команды · ${r.count} из ${r.total}">${icon('checks')}</button>`:''}</div>${r.note?`<small class="module-note">По необходимости: ${esc(r.note)}</small>`:''}`;
  const x=r.period,hasDates=x.mode!=='ondemand'&&x.start&&x.end;
  const duration=hasDates?`${x.mode==='approx'?'≈ ':''}${day(x.end)-day(x.start)+1} дн.`:'Без срока';
  const stateClass=x.progress===100?'complete':x.progress===0?'not-started':'in-progress';
  const stateLabel=x.progress===100?'Готово':x.progress===0?'Не начато':'В работе';
  return `<div class="label-columns"><div class="team-title">${teamMarker(r.type)}<div><span class="team-name">${esc(r.name)}</span><small class="team-dates">${hasDates?`${x.mode==='approx'?'≈ ':''}${fmt(x.start)} ${print?'→':icon('date-arrow')} ${fmt(x.end)}`:'По необходимости'}</small></div></div><div class="duration-cell" title="Календарная длительность, включая начало и окончание">${duration}</div><div class="status-cell ${stateClass}" aria-label="${esc(status(x.progress))}" title="${esc(status(x.progress))}"><div class="progress-detail"><span class="progress-value">${x.progress}%</span><small class="progress-caption">${stateLabel}</small></div><svg class="progress-ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="progress-track" cx="12" cy="12" r="9"/><circle class="progress-fill" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="${x.progress} 100"/></svg></div></div>${w.filter(v=>v.periodId===x.id).map(v=>`<small class="warn-text">⚠ ${esc(v.message)}</small>`).join('')}`;
}
function chart(p,rows,print=false) {
  const start=day(p.scaleStart), end=day(p.scaleEnd), total=end-start+1;
  const pct=d=>(day(d)-start)/total*100;
  const w=warnings(p), newMap=new Map(flatten(state.project).map(x=>[x.id,x]));
  const now=mode==='work'?today():currentVersion()?.today||today();
  const dayScale=!print&&scaleView==='month'&&total<=3660;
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
    } else {
      months.push(`<div class="month" style="${placement}"><small>${y} · Q${Math.ceil(m/3)}</small><b>${monthNames[m-1].slice(0,3)}</b></div>`);
    }
    cursor=last;
  }
  function bar(x,type,extra='') {
    if(x?.mode==='ondemand') return '<div class="ondemand-bar" aria-label="По необходимости, без точных сроков">По необходимости</div>';
    if(!x?.start||day(x.end)<start||day(x.start)>end) return '';
    const left=Math.max(0,pct(x.start)), right=Math.min(100,(day(x.end)-start+1)/total*100);
    return `<div class="bar ${type||'other'} ${extra} ${!print&&x.progress===0?'unstarted':''} ${w.some(v=>v.periodId===x.id)?'conflict':''}" style="left:${left}%;width:${dayScale?right-left:Math.max(.25,right-left)}%" data-bar="${x.id}" title="${esc(`${fmt(x.start)} → ${fmt(x.end)} · ${status(x.progress)}${x.comment?' · '+x.comment:''}`)}">${!print&&mode==='work'&&x.start>=p.scaleStart?`<button type="button" class="resize-handle start" data-edge="start" aria-label="Изменить начало срока: ${fmt(x.start)}" title="Потяни, чтобы изменить начало. Стрелки на клавиатуре: один день."></button>`:''}<span class="bar-label">${x.mode==='approx'?'≈ ':''}${fmt(x.start)} → ${fmt(x.end)} · ${status(x.progress)}</span>${!print&&x.progress===100?icon('bar-check'):''}${!print&&mode==='work'&&x.end<=p.scaleEnd?`<button type="button" class="resize-handle end" data-edge="end" aria-label="Изменить окончание срока: ${fmt(x.end)}" title="Потяни, чтобы изменить окончание. Стрелки на клавиатуре: один день."></button>`:''}</div>`;
  }
  return `<div class="chart ${print?'print-chart':''} ${dayScale?'day-scale':''}" ${dayScale?`style="--days:${total}"`:''}><div class="chart-head"><div class="label-header ${print?'label-columns':''}"><span>${rowHierarchy}</span>${print?'<span>Длительность</span><span>Статус</span>':''}</div><div class="timeline months">${months.join('')}</div></div><div class="chart-body">${rows.map(r=>`<div class="chart-row ${r.kind}"><div class="row-label">${chartLabel(r,print,w)}</div><div class="timeline">${r.period?bar(r.period,r.type,mode==='compare'?'old':''):''}${mode==='compare'&&r.period&&newMap.has(r.period.id)&&(newMap.get(r.period.id).start!==r.period.start||newMap.get(r.period.id).end!==r.period.end)?bar(newMap.get(r.period.id),r.type,'new'):''}</div></div>`).join('')}${now>=p.scaleStart&&now<=p.scaleEnd?`<div class="today-line" style="--fraction:${(pct(now)+(dayScale?50/total:0))/100}" title="Сегодня · ${fmt(now)}">${dayScale?'':`<span>Сегодня · ${fmt(now)}</span>`}</div>`:''}${p.releases.filter(r=>r.date>=p.scaleStart&&r.date<=p.scaleEnd).map((r,i)=>`<div class="release-line" style="--fraction:${pct(r.date)/100};--offset:${i*22}px"><span>${esc(r.name)} · ${fmt(r.date)}</span></div>`).join('')}</div></div>`;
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
  const p=currentProject(), v=currentVersion(), w=warnings(state.project);
  const toolbar=`<div class="toolbar"><nav><button id="map-tab-work" aria-controls="map-content" class="${mode==='work'?'active':''}" data-action="mode-work">Рабочая карта</button><button ${!v?'disabled':''} class="${mode==='history'?'active':''}" id="map-tab-history" aria-controls="map-content" data-action="mode-history">Эталоны · ${state.versions.length}</button><button ${!v?'disabled':''} class="${mode==='compare'?'active':''}" id="map-tab-compare" aria-controls="map-content" data-action="mode-compare">Что изменилось</button></nav>${mode!=='work'?`<select id="version-select" aria-label="Эталон">${opts(state.versions.map(v=>[v.id,v.name]),v?.id)}</select>`:''}</div>`;
  root.innerHTML=`${topNavigation()}
    ${storageError?`<div role="alert" class="error-banner">${esc(storageError)}</div>`:''}
    <div class="workspace ${mode!=='work'?'readonly':''} ${mode==='work'&&panelCollapsed?'panel-collapsed':''}">${mode==='work'&&panel&&!panelCollapsed?`<aside class="settings-panel" id="settings-panel">${panel==='module'?'<div class="panel-heading"><h2>Команды модуля</h2></div>':''}${panel==='module'?`<button type="button" class="quiet module-panel-back" data-action="project-settings"><span class="text-button-label">← Настройки проекта</span></button>${modulePanel()}`:editor()}</aside>`:''}<main><div class="page-title"><div><div class="eyebrow">ПРОЕКТ / ДОРОЖНАЯ КАРТА</div><h1>${icon('clipboard')}${esc(p.name)}</h1><p class="muted">${mode==='work'?`${counted(p.epics.length,['эпик','эпика','эпиков'])} · ${counted(p.epics.reduce((sum,epic)=>sum+epic.modules.length,0),['модуль','модуля','модулей'])}`:`${mode==='compare'?'Сравнение с эталоном':'Эталон'} «${esc(v?.name)}» · ${fmt(v?.savedAt.slice(0,10))} · Только просмотр`}</p></div><div class="map-actions"><button class="secondary" data-action="print" ${mode==='compare'?'disabled title="Выбери рабочую карту или эталон для экспорта"':''}>${icon('export')}Экспорт в PDF</button>${mode==='work'?'<button class="secondary" data-action="snapshot">Сохранить версию</button>':''}</div></div>
    ${mode!=='work'?toolbar:''}
    <section id="map-content" role="tabpanel" aria-labelledby="map-tab-${mode}"><div class="filters"><button data-action="filter-all" class="chip ${filter===null?'active':''}" aria-pressed="${filter===null}">Все команды</button>${projectTeams(p).map(t=>`<button data-action="filter-team" data-id="${t.id}" class="chip ${filter?.includes(t.id)?'active':''}" aria-pressed="${!!filter?.includes(t.id)}">${teamChipContent(teamDot(t.type),t.name)}</button>`).join('')}${mode==='work'&&(today()<p.scaleStart||today()>p.scaleEnd)?'<button data-action="today" class="secondary">К сегодня</button>':''}<label class="scale-control">${icon('scale')}<select id="scale-view" aria-label="Масштаб дорожной карты">${opts([['month','Месяц'],['full','Весь период']],scaleView)}</select>${icon('scale-caret')}</label></div>
    <div class="map-panel"><div class="map-caption"><span>${rowHierarchy}</span><span class="map-preview" aria-live="polite">${mode==='history'?'Сохраненная раскладка':mode==='compare'?'Полупрозрачный: эталон · Сплошной: новый срок':''}</span></div><div class="map-scroll">${chart(p,rowsFor(p))}</div><div class="legend"><span>● Не начато / В работе / Готово</span><span>≈ Приблизительно</span><span>⚠ Предупреждение</span><span>Пунктир: по необходимости</span></div></div>
    ${!rowsFor(p).length?'<p class="empty">Пока нет строк для этого среза. Добавь модуль или выбери команды.</p>':''}
    ${mode==='compare'?diffTable():''}${mode==='work'&&w.length?`<details class="warnings"><summary>⚠ Активные предупреждения · ${w.length}</summary>${w.map(x=>`<p><strong>${esc(x.label)}</strong><br>${esc(x.message)}</p>`).join('')}</details>`:''}</section>${mode==='work'?toolbar:''}<details class="prototype-tools" id="prototype-tools" ${prototypeToolsOpen?'open':''}><summary><span aria-hidden="true">⚙</span> Настройки прототипа</summary><div class="prototype-tools-body"><p>Рабочая карта заменяется после подтверждения.</p><button type="button" class="secondary" data-action="demo">Демопример</button><button type="button" class="secondary" data-action="empty">Пустая карта</button></div></details></main></div>`;
  decorateControls(root);validateReleaseDates();restoreViewState(root,view);
  if(notice){showStatus(notice);notice='';}
  if(addingTeam&&teamNameError)setFieldError(root.querySelector('#new-team-name'),teamNameError);
  if(focusNewTeam&&addingTeam){
    const field=root.querySelector('#new-team-name');
    field?.focus();
    if(field&&editingTeamId)field.setSelectionRange(field.value.length,field.value.length);
    focusNewTeam=false;
  }
  if(focusTeam){const field=root.querySelector(`[data-team="${focusTeam}"] [data-key=name]`);if(field){field.focus();field.select();focusTeam='';}}
}
root.addEventListener('toggle',e=>{if(e.target.matches('.project-switcher,.account-menu'))syncDisclosure(e.target);if(e.target.id==='prototype-tools')prototypeToolsOpen=e.target.open;if(e.target.id==='project-teams')teamsOpen=e.target.open;if(e.target.matches('[data-team]')){const id=e.target.dataset.team;e.target.open?openTeams.add(id):openTeams.delete(id);}},true);
root.addEventListener('submit',e=>{e.preventDefault();const transition=editorStep===1;if(save({transition,explicitSave:transition})){if(transition)editorStep=2;render();}});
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
  const pId=el.closest('[data-period]')?.dataset.period, mId=el.closest('[data-module]')?.dataset.module;
  const rId=el.closest('[data-release]')?.dataset.release,tId=el.closest('[data-team]')?.dataset.team,eId=el.closest('[data-epic]')?.dataset.epic;
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===mId);
  const target=pId?m.periods.find(p=>p.id===pId):m||draft.releases.find(r=>r.id===rId)||draft.teams.find(t=>t.id===tId)||draft.epics.find(e=>e.id===eId)||draft;
  target[key]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;dirty=true;notice='';

  if((rId&&key==='date')||key==='scaleStart'||key==='scaleEnd')validateReleaseDates();
  if(pId) {
    if(target.mode==='ondemand') {target.start='';target.end='';}
    if(target.mode==='approx')target.end=target.start&&target.duration>0?approximate(target.start,target.duration,target.unit):'';
    const endField=el.closest('[data-period]').querySelector('[data-key="end"]');
    if(endField)endField.min=target.start;
  }
  if(['mode','architecture','unit'].includes(key)) render();
});
root.addEventListener('change',e=>{if(e.target.id==='version-select'){selected=e.target.value;render();}
  if(e.target.id==='scale-view'){scaleView=e.target.value;render();root.querySelector('#scale-view').focus();}});
function addPeriod(m,teamId) {m.periods.push({id:uid(),teamId,mode:'exact',start:draft.scaleStart,end:addDays(draft.scaleStart,13),duration:2,unit:'weeks',progress:0,comment:''});}
root.addEventListener('click',e=>{
  if(!addingTeam||editingTeamId||newTeamName.trim()||e.target.closest('.new-team-form, [data-action="add-team"]'))return;
  addingTeam=false;
  newTeamName='';
  teamNameError='';
  root.querySelector('.new-team-form')?.remove();
},true);
root.addEventListener('click',async e=>{
  root.querySelectorAll?.('.project-switcher[open],.account-menu[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});
  const button=e.target.closest('[data-action]');if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===activeModule);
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
  if(action==='project-settings'){panel='project';panelCollapsed=false;editorStep=1;render();return;}
  if(action==='module-teams'){
    if(panel==='project'&&editorStep===1&&dirty){notice='Сначала нажми «Сохранить и перейти к модулям».';render();return;}
    panel='module';panelCollapsed=false;panelModule=id;render();return;
  }
  if(action==='project-team'){
    let team=draft.teams.find(t=>t.id===id);
    if(!team){team={id:uid(),type:button.dataset.type,name:teamTypes.find(t=>t[0]===button.dataset.type)[1]};draft.teams.push(team);}
    else toggleParticipation(draft,'disabledTeamIds',team.id);
    for(const e of draft.epics) for(const mod of e.modules) ensureTeamPeriods(draft,mod);
    dirty=true;render();return;
  }

  if(action==='step'){if(id==='2'&&editorStep===1){
    if(unsavedProject||dirty){notice='Сначала нажми «Сохранить и перейти к модулям».';render();return;}
    if(!save({transition:true}))return;
  }editorStep=Number(id);render();return;}
  if(action==='select-module'){activeModule=id;render();return;}
  if(action.startsWith('mode-')){mode=action.slice(5);filter=null;render();return;}
  if(action==='filter-all'){filter=null;render();return;}
  if(action==='filter-team'){filter=filter===null?[id]:filter.includes(id)?filter.filter(t=>t!==id):[...filter,id];render();return;}
  if(action==='print'){exportPDF();return;}
  if(action==='snapshot'){
    if(unsavedProject||dirty){notice='Сначала сохрани изменения в редакторе.';render();return;}
    const w=warnings(state.project);
    const name=await openDialog({title:'Сохранить версию',description:'Сохраним всю карту и ее раскладку независимо от выбранного среза команд.',confirmLabel:'Сохранить версию',input:{label:'Название эталона',value:`Эталон ${state.versions.length+1}`},warnings:w});if(!name)return;
    const v=snapshot(state.project,name.trim());if(persist({...state,versions:[...state.versions,v]})){selected=v.id;notice='Эталон сохранен. Рабочую карту можно менять дальше.';}render();return;
  }
  if(action==='demo'||action==='empty'){
    if(!await openDialog({title:action==='demo'?'Загрузить демопример?':'Очистить рабочую карту?',description:'Данные открытого проекта будут заменены. Его эталоны и остальные проекты сохранятся.',confirmLabel:action==='demo'?'Загрузить пример':'Очистить карту',destructive:true}))return;
    const project=action==='demo'?demo():blank();project.id=state.project.id;if(persist({...state,project})){panel='project';panelCollapsed=false;addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';draft=prepareParticipation(clone(project));dirty=false;mode='work';filter=null;editorStep=1;openTeams.clear();}render();return;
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
  }else if(action.startsWith('remove-')&&!await openDialog({title:'Убрать элемент?',description:'Элемент и его вложенные данные будут убраны из рабочей карты после сохранения. Эталоны останутся.',confirmLabel:'Убрать элемент',destructive:true}))return;
  if(action==='preset-team'){const team={id:uid(),name:teamTypes.find(t=>t[0]===id)[1],type:id};draft.teams.push(team);teamsOpen=true;openTeams.add(team.id);focusTeam=team.id;}
  if(action==='team-type')draft.teams.find(t=>t.id===id).type=button.dataset.type;
  if(action==='add-release'){const r={id:uid(),name:'',date:''};draft.releases.push(r);draft.releaseId=r.id;}
  if(action==='remove-release'){draft.releases=draft.releases.filter(r=>r.id!==id);if(draft.releaseId===id)draft.releaseId=draft.releases.at(-1)?.id||'';}
  if(action==='add-epic')draft.epics.push({id:uid(),name:'Новый эпик',modules:[]});
  if(action==='remove-epic')draft.epics=draft.epics.filter(e=>e.id!==id);
  if(action==='add-module'){const mod={id:uid(),name:'Новый модуль',architecture:false,periods:[]};draft.epics.find(e=>e.id===id).modules.push(mod);activeModule=mod.id;mod.disabledTeamIds=[];ensureTeamPeriods(draft,mod);}
  if(action==='remove-module')draft.epics.forEach(e=>e.modules=e.modules.filter(m=>m.id!==id));
  if(action==='add-period'&&m)addPeriod(m,id);
  if(action==='all-periods'&&m)draft.teams.filter(t=>!m.periods.some(p=>p.teamId===t.id)).forEach(t=>addPeriod(m,t.id));
  if(action==='remove-period'&&m)m.periods=m.periods.filter(p=>p.id!==id);
  dirty=true;render();
});
function applyMapEdit(original,shift,edge) {
  const project=clone(state.project),p=project.epics.flatMap(e=>e.modules).flatMap(m=>m.periods).find(p=>p.id===original.id);
  Object.assign(p,shiftPeriod(p,shift,edge));
  if(persist({...state,project})){draft=clone(project);notice=`Срок сохранен: ${fmt(p.start)} → ${fmt(p.end)}${p.mode==='approx'&&edge!=='move'?' · Приблизительная длительность теперь в днях':''}`;}
  render();
}
root.addEventListener('keydown',e=>{
  if(handleComponentKey(e,root))return;
  if(e.target.id==='new-team-name'&&e.key==='Enter'){e.preventDefault();createCustomTeam();return;}
  if(e.target.id==='new-team-name'&&e.key==='Escape'){e.preventDefault();addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';render();return;}
  const handle=e.target.closest('[data-edge]');if(!handle||!['ArrowLeft','ArrowRight'].includes(e.key)||mode!=='work')return;
  e.preventDefault();if(dirty){notice='Сначала сохрани правки редактора.';render();return;}
  const id=handle.closest('[data-bar]').dataset.bar,edge=handle.dataset.edge;
  const original=flatten(state.project).find(x=>x.id===id);applyMapEdit(original,e.key==='ArrowLeft'?-1:1,edge);
  root.querySelector(`[data-bar="${id}"] [data-edge="${edge}"]`)?.focus();
});
root.addEventListener('pointerdown',e=>{
  const bar=e.target.closest('[data-bar]');if(!bar||mode!=='work'||e.button!==0)return;
  if(dirty){notice='Сначала сохрани правки редактора, затем перетаскивай полосы.';render();return;}
  e.preventDefault();const original=flatten(state.project).find(x=>x.id===bar.dataset.bar);if(!original)return;
  const edge=e.target.closest('[data-edge]')?.dataset.edge||'move';
  const x=e.clientX,width=bar.parentElement.getBoundingClientRect().width,total=day(state.project.scaleEnd)-day(state.project.scaleStart)+1;
  bar.setPointerCapture(e.pointerId);bar.classList.add('dragging');let shift=0;
  const move=event=>{
    shift=Math.round((event.clientX-x)/width*total);
    const preview=shiftPeriod(original,shift,edge);
    const left=Math.max(0,(day(preview.start)-day(state.project.scaleStart))/total*100);
    const right=Math.min(100,(day(preview.end)-day(state.project.scaleStart)+1)/total*100);
    bar.style.left=`${left}%`;bar.style.width=`${right-left}%`;
    const label=`${preview.mode==='approx'?'≈ ':''}${fmt(preview.start)} → ${fmt(preview.end)}`;
    bar.querySelector('.bar-label').textContent=label;bar.title=label;
    root.querySelector('.map-preview').textContent=label;
  };
  const cleanup=()=>{bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',stop);bar.removeEventListener('pointercancel',cancel);};
  const stop=()=>{cleanup();if(shift)applyMapEdit(original,shift,edge);else render();};
  const cancel=()=>{cleanup();render();};
  bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',stop);bar.addEventListener('pointercancel',cancel);
});
function exportPDF() {
  if(mode==='compare'){notice='Для экспорта выбери рабочую карту или эталон.';render();return;}
  const p=currentProject(),rows=rowsFor(p),v=currentVersion(),label=filter===null?'Все команды':p.teams.filter(t=>filter.includes(t.id)).map(t=>t.name).join(', ')||'Команды не выбраны';
  const printRoot=document.querySelector('#print-root');
  const page=(pageRows,i,count)=>`<section class="print-page"><div class="print-title"><div><h1>${icon('clipboard')}${esc(p.name)}</h1><p>${mode==='work'?'Рабочая карта':`Эталон «${esc(v.name)}» · ${fmt(v.savedAt.slice(0,10))}`}</p><p>Срез: ${esc(label)}</p></div><span>${i+1} / ${count}</span></div>${chart(p,pageRows,true)}<div class="legend"><span>≈ Приблизительно</span><span>⚠ Предупреждение</span><span>Пунктир: по необходимости</span><span>Не начато: 0% · В работе: 1–99% · Готово: 100%</span></div></section>`;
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
render();

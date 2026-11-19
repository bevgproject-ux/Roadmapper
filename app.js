import {uid,clone,today,day,addDays,fmt,status,approximate,blank,demo,warnings,flatten,changes,snapshot,shiftPeriod,projectTeams,moduleTeams,visiblePeriods,prepareParticipation,ensureTeamPeriods,toggleParticipation,prepareWorkspace,syncWorkspace,selectWorkspaceProject} from './model.js';

const KEY='living-roadmap-v1', root=document.querySelector('#app');
let state, storageError='',rawSaved='';
try { rawSaved=localStorage.getItem(KEY)||'';state=JSON.parse(rawSaved||'null'); } catch { storageError='Не удалось прочитать сохраненные данные. Исходное хранилище не перезаписано.'; }
const needsMigration=!state?.projects;
state=prepareWorkspace(state);
if(!storageError)try {
  if(rawSaved&&needsMigration&&!localStorage.getItem(KEY+'-backup'))localStorage.setItem(KEY+'-backup',rawSaved);
  localStorage.setItem(KEY,JSON.stringify(state));
} catch {storageError='Не удалось сохранить проекты. Не закрывай страницу, пока не освободишь хранилище браузера.';}
let draft=prepareParticipation(clone(state.project)), mode='work', selected='', filter=null, activeModule='', notice='', dirty=false;
let panel='project', panelModule='', editorStep=1,teamsOpen=true,focusTeam='',openTeams=new Set();
let panelCollapsed=false,addingTeam=false,newTeamName='',teamNameError='',focusNewTeam=false,editingTeamId='';
let prototypeToolsOpen=false;
const teamTypes=[['design','Дизайн'],['frontend','Фронтенд'],['backend','Бэкенд'],['analytics','Аналитика'],['bigdata','Большие данные'],['other','Другая']];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const opts=(items,value)=>items.map(([v,n])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(n)}</option>`).join('');
const field=(label,html)=>`<label>${label}${html}</label>`;
const input=(key,value,type='text',extra='')=>`<input data-key="${key}" type="${type}" value="${esc(value)}" ${extra}>`;
const layoutIcon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16M5.5 9h1M5.5 12h1M5.5 15h1"/></svg>';
function isBaseTeam(t) {return !t.custom&&t.type!=='other'&&teamTypes.some(([type])=>type===t.type)&&draft.teams.find(x=>x.type===t.type&&!x.custom)===t;}
function customTeamChips() {
  return draft.teams.filter(t=>!isBaseTeam(t)).map(t=>`<span class="custom-team-chip ${projectTeams(draft).some(x=>x.id===t.id)?'active':''}"><button type="button" class="chip" aria-pressed="${projectTeams(draft).some(x=>x.id===t.id)}" data-action="project-team" data-id="${t.id}">${esc(t.name)}</button><button type="button" class="edit-custom-team" data-action="edit-team" data-id="${t.id}" aria-label="Переименовать команду ${esc(t.name)}" title="Переименовать команду"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15Z"/></svg></button><button type="button" class="remove-custom-team" data-action="remove-team" data-id="${t.id}" aria-label="Удалить команду ${esc(t.name)}" title="Удалить команду">×</button></span>`).join('');
}
function createCustomTeam() {
  const name=newTeamName.trim();
  if(!name){teamNameError='Введи название команды';focusNewTeam=true;render();return;}
  if(draft.teams.some(t=>t.id!==editingTeamId&&t.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'))){teamNameError='Команда с таким названием уже есть';focusNewTeam=true;render();return;}
  if(editingTeamId){const team=draft.teams.find(t=>t.id===editingTeamId);if(!team||isBaseTeam(team))return;team.name=name;}
  else {const team={id:uid(),name,type:'other',custom:true};draft.teams.push(team);for(const e of draft.epics)for(const m of e.modules)ensureTeamPeriods(draft,m);}
  addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';saveParticipation();
}
function persist(next) {
  try { const workspace=syncWorkspace(next);localStorage.setItem(KEY,JSON.stringify(workspace)); state=workspace; storageError=''; return true; }
  catch { storageError='Не удалось сохранить: хранилище браузера недоступно или заполнено. Не закрывай страницу.'; return false; }
}
function save() {
  if (!document.querySelector('#editor').reportValidity()) return false;
  for(const e of draft.epics) for(const m of e.modules) for(const p of m.periods) {
    if(p.mode==='approx' && p.start) p.end=approximate(p.start,Number(p.duration),p.unit);
    if(p.mode!=='ondemand'&&(!p.start||!p.end||p.end<p.start)) { notice='Проверь даты: начало и окончание обязательны, окончание не раньше начала.'; render(); return false; }
  }
  if(draft.scaleEnd<draft.scaleStart) {notice='Окончание шкалы должно быть не раньше начала.';render();return false;}
  if(!persist({...state,project:clone(draft)})) {render();return false;}
  dirty=false; notice='Изменения сохранены'; render(); return true;
}
function currentVersion() {return state.versions.find(v=>v.id===selected)||state.versions.at(-1);}
function currentProject() {return mode==='work'?state.project:currentVersion()?.project||state.project;}
function openWorkspaceProject(id,create=false) {
  if(dirty||(addingTeam&&newTeamName.trim())){notice='Сначала сохрани изменения в настройках или заверши ввод команды, затем переключи проект.';render();return;}
  const next=create?{...state,project:blank(),versions:[]}:selectWorkspaceProject(state,id);
  if(!persist(next)){render();return;}
  draft=prepareParticipation(clone(state.project));mode='work';selected='';filter=null;activeModule='';panel='project';panelModule='';editorStep=1;panelCollapsed=false;
  addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';focusNewTeam=false;focusTeam='';openTeams.clear();notice='';
  render();
}
function topNavigation() {
  return `<header class="top-navigation"><div class="navigation-start"><span class="brand-icon square-logo" aria-label="Живая дорожная карта" title="Живая дорожная карта">▥</span><details class="project-switcher"><summary aria-label="Переключить проект"><span class="project-switcher-name">${esc(state.project.name)}</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div class="project-dropdown"><div class="dropdown-caption">Проекты · ${state.projects.length}</div>${state.projects.map(entry=>`<button type="button" class="project-option ${entry.project.id===state.project.id?'selected':''}" data-action="switch-project" data-id="${entry.project.id}" aria-current="${entry.project.id===state.project.id?'true':'false'}"><span>${esc(entry.project.name)}</span><span aria-hidden="true">${entry.project.id===state.project.id?'✓':''}</span></button>`).join('')}<button type="button" class="create-project-option" data-action="create-project"><span aria-hidden="true">＋</span> Создать проект</button></div></details></div><div class="navigation-end"><button type="button" class="secondary create-project-button" data-action="create-project" aria-label="Создать проект"><span aria-hidden="true">＋</span> <span class="create-project-label">Создать проект</span></button><details class="account-menu"><summary aria-label="Аккаунт"><span class="account-avatar" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg></span><span>Аккаунт</span></summary><div class="account-dropdown"><strong>Администратор</strong><span>Локальный профиль</span></div></details></div></header>`;
}
function teamName(p,id) {return p.teams.find(t=>t.id===id)?.name||'Команда';}
function periodFields(p,m) {
  const w=warnings(draft).filter(w=>w.periodId===p.id);
  return `<div class="period-editor" data-period="${p.id}"><div class="row between"><strong><span class="dot ${draft.teams.find(t=>t.id===p.teamId)?.type}"></span>${esc(teamName(draft,p.teamId))}</strong></div>
    ${field('Срок',`<select data-key="mode">${opts([['exact','Точные даты'],['approx','Приблизительно'],['ondemand','По необходимости']],p.mode)}</select>`)}
    ${p.mode==='ondemand'?'<p class="muted">Участие без дат. Полоса на шкале не отображается.</p>':`<div class="two">${field('Начало',input('start',p.start,'date','required'))}${p.mode==='exact'?field('Окончание',input('end',p.end,'date',`required ${p.start?`min="${p.start}"`:''}`)):field('Длительность',`<div class="row">${input('duration',p.duration,'number','min="1" max="36600" required')}<select data-key="unit">${opts([['days','дней'],['weeks','недель'],['months','месяцев']],p.unit)}</select></div>`)}</div>${p.mode==='approx'?`<small>≈ ${fmt(p.start)} → ${fmt(p.end)}</small>`:''}`}
    ${field('Готовность, %',input('progress',p.progress,'number','min="0" max="100" required'))}
    ${field('Комментарий',`<textarea data-key="comment" rows="2">${esc(p.comment)}</textarea>`)}
    ${w.map(x=>`<p class="warning">${esc(x.message)}</p>`).join('')}</div>`;
}
function editor() {
  const modules=draft.epics.flatMap(e=>e.modules.map(m=>({...m,epic:e.name})));
  if(!modules.some(m=>m.id===activeModule)) activeModule=modules[0]?.id||'';
  const m=modules.find(m=>m.id===activeModule);
  return `<form id="editor">
    <nav class="setup-steps" aria-label="Разделы настроек"><button type="button" data-action="step" data-id="1" aria-current="${editorStep===1?'step':'false'}" class="${editorStep===1?'active':''}">Проект</button><button type="button" data-action="step" data-id="2" aria-current="${editorStep===2?'step':'false'}" class="${editorStep===2?'active':''}">Эпики и модули</button></nav>
    ${editorStep===1?`<section class="setup-section project-name-section">${field('Название проекта',input('name',draft.name,'text','required'))}</section>
    <section id="project-teams"><h3>Команды · ${projectTeams(draft).length}</h3><div class="row wrap team-presets">${teamTypes.filter(([type])=>type!=='other').map(([type,name])=>{const t=draft.teams.find(t=>t.type===type&&!t.custom);return `<button type="button" class="chip ${t&&projectTeams(draft).some(x=>x.id===t.id)?'active':''}" aria-pressed="${!!t&&projectTeams(draft).some(x=>x.id===t.id)}" data-action="project-team" data-type="${type}" data-id="${t?.id||''}">${esc(t?.name||name)}</button>`;}).join('')}${customTeamChips()}<button type="button" class="chip add-team-chip" data-action="add-team"><span aria-hidden="true">＋</span> Добавить команду</button></div>${addingTeam?`<div class="new-team-form">${field('Название команды',input('newTeamName',newTeamName,'text','id="new-team-name" maxlength="100" autocomplete="off" aria-describedby="new-team-error"'))}${teamNameError?`<small class="field-error" id="new-team-error" role="alert">${esc(teamNameError)}</small>`:''}<div class="row"><button type="button" class="primary" data-action="confirm-team">${editingTeamId?'Сохранить':'Добавить'}</button><button type="button" class="quiet" data-action="cancel-team">Отмена</button></div></div>`:''}</section>
    <section class="setup-section"><h3>Ограничение по релизу</h3>${draft.releases.map(r=>`<div class="release-editor" data-release="${r.id}"><div class="two">${field('Название релиза',input('name',r.name,'text','required'))}${field('Дата',input('date',r.date,'date','required'))}</div><label class="check"><input type="checkbox" data-key="linked" ${draft.releaseId===r.id?'checked':''}>Ограничить сроки этим релизом</label><button type="button" class="quiet danger" data-action="remove-release" data-id="${r.id}">Убрать релиз</button></div>`).join('')}<button type="button" class="secondary" data-action="add-release">+ Добавить релиз</button></section>
    <section class="setup-section"><h3>Временные рамки</h3><div class="two">${field('Начало шкалы',input('scaleStart',draft.scaleStart,'date','required'))}${field('Конец шкалы',input('scaleEnd',draft.scaleEnd,'date',`required min="${draft.scaleStart}"`))}</div></section>`:`
    <details open><summary>Эпики и модули</summary>${draft.epics.map(e=>`<div class="epic-editor" data-epic="${e.id}">${field('Эпик',input('name',e.name,'text','required'))}<div class="row"><button type="button" class="quiet" data-action="add-module" data-id="${e.id}">+ Модуль</button><button type="button" class="quiet danger" data-action="remove-epic" data-id="${e.id}">Убрать эпик</button></div>${e.modules.map(m=>`<button type="button" class="module-tab ${activeModule===m.id?'active':''}" data-action="select-module" data-id="${m.id}">${esc(m.name)}<span>→</span></button>`).join('')}</div>`).join('')}<button type="button" class="secondary" data-action="add-epic">+ Эпик</button></details>
    ${m?`<section data-module="${m.id}"><h3>Модуль</h3>${field('Название модуля',input('name',m.name,'text','required'))}<label class="check"><input type="checkbox" data-key="architecture" ${m.architecture?'checked':''}>Архитектура описана в требованиях</label><p class="muted">Бэкенд может идти параллельно с дизайном. Фронтенд ждет окончания дизайна.</p><button type="button" class="chip" data-action="module-teams" data-id="${m.id}">Команды · ${moduleTeams(draft,m).length} из ${projectTeams(draft).length}</button>${m.periods.filter(x=>moduleTeams(draft,m).some(t=>t.id===x.teamId)).map(p=>periodFields(p,m)).join('')}<button type="button" class="quiet danger" data-action="remove-module" data-id="${m.id}">Убрать модуль</button></section>`:'<p class="muted">Добавь эпик и модуль, затем выбери команды.</p>'}
    `}
    <div class="save-bar"><button class="primary" type="submit">${editorStep===1?'Сохранить и перейти к модулям':'Сохранить изменения'}</button>${editorStep===2?'<button type="button" class="quiet" data-action="step" data-id="1">← Настройки проекта</button>':''}<small>Карта обновится после сохранения</small></div></form>`;
}
function modulePanel() {
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===panelModule);
  if(!m)return '<p>Модуль не найден</p>';
  return `<div class="module-settings"><h3>${esc(m.name)}</h3><p class="muted">Команды · ${moduleTeams(draft,m).length} из ${projectTeams(draft).length}. Настройка действует для всех периодов модуля.</p>${projectTeams(draft).map(t=>{const enabled=moduleTeams(draft,m).some(x=>x.id===t.id);return `<section><label class="check"><input type="checkbox" role="switch" data-participation="disabledTeamIds" data-module-id="${m.id}" data-team-id="${t.id}" ${enabled?'checked':''}>${esc(t.name)}</label>${enabled?`<label class="check"><input type="checkbox" data-participation="onDemandTeamIds" data-module-id="${m.id}" data-team-id="${t.id}" ${(m.onDemandTeamIds||[]).includes(t.id)?'checked':''}>По необходимости, без точных сроков</label>`:''}</section>`;}).join('')||'<p class="muted">Сначала включи команды в настройках проекта.</p>'}</div>`;
}
function saveParticipation() {
  if(persist({...state,project:clone(draft)})){dirty=false;notice='Участие команд сохранено';}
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
function chartLabel(r,print,w) {
  if(!r.period) return `<div class="module-heading"><span class="hierarchy-mark" aria-hidden="true">${r.kind==='epic'?'▾':'◇'}</span><span class="module-name">${esc(r.name)}</span>${r.kind==='module'&&!print&&mode==='work'?`<button class="chip" data-action="module-teams" data-id="${r.moduleId}">Команды · ${r.count} из ${r.total}</button>`:''}</div>${r.note?`<small class="module-note">По необходимости: ${esc(r.note)}</small>`:''}`;
  const x=r.period,hasDates=x.mode!=='ondemand'&&x.start&&x.end;
  const duration=hasDates?`${x.mode==='approx'?'≈ ':''}${day(x.end)-day(x.start)+1} дн.`:'Без срока';
  const stateClass=x.progress===100?'complete':x.progress===0?'not-started':'in-progress';
  const stateLabel=x.progress===100?'Готово':x.progress===0?'Не начато':'В работе';
  return `<div class="label-columns"><div class="team-title"><span class="team-marker ${r.type||'other'}" aria-hidden="true"></span><div><span class="team-name">${esc(r.name)}</span><small class="team-dates">${hasDates?`${x.mode==='approx'?'≈ ':''}${fmt(x.start)} → ${fmt(x.end)}`:'По необходимости'}</small></div></div><div class="duration-cell" title="Календарная длительность, включая начало и окончание">${duration}</div><div class="status-cell ${stateClass}" aria-label="${esc(status(x.progress))}"><div><span class="progress-value">${x.progress}%</span><small class="progress-caption">${stateLabel}</small></div><svg class="progress-ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="progress-track" cx="12" cy="12" r="9"/><circle class="progress-fill" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="${x.progress} 100"/></svg></div></div>${w.filter(v=>v.periodId===x.id).map(v=>`<small class="warn-text">⚠ ${esc(v.message)}</small>`).join('')}`;
}
function chart(p,rows,print=false) {
  const start=day(p.scaleStart), end=day(p.scaleEnd), total=end-start+1;
  const pct=d=>(day(d)-start)/total*100;
  const w=warnings(p), newMap=new Map(flatten(state.project).map(x=>[x.id,x]));
  const now=mode==='work'?today():currentVersion()?.today||today();
  let months=[], cursor=p.scaleStart.slice(0,7)+'-01';
  while(day(cursor)<=end&&months.length<1200) {
    const next=approximate(cursor,1,'months'); const last=addDays(next,1);
    const left=Math.max(start,day(cursor)), right=Math.min(end+1,day(last));
    const [y,m]=cursor.split('-').map(Number);
    months.push(`<div class="month" style="left:${(left-start)/total*100}%;width:${(right-left)/total*100}%"><small>${y} · Q${Math.ceil(m/3)}</small><b>${['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'][m-1]}</b></div>`);
    cursor=last;
  }
  function bar(x,type,extra='') {
    if(x?.mode==='ondemand') return '<div class="ondemand-bar" aria-label="По необходимости, без точных сроков">По необходимости</div>';
    if(!x?.start||day(x.end)<start||day(x.start)>end) return '';
    const left=Math.max(0,pct(x.start)), right=Math.min(100,(day(x.end)-start+1)/total*100);
    return `<div class="bar ${type||'other'} ${extra} ${w.some(v=>v.periodId===x.id)?'conflict':''}" style="left:${left}%;width:${Math.max(.25,right-left)}%" data-bar="${x.id}" title="${esc(`${fmt(x.start)} → ${fmt(x.end)} · ${status(x.progress)}${x.comment?' · '+x.comment:''}`)}">${!print&&mode==='work'&&x.start>=p.scaleStart?`<button type="button" class="resize-handle start" data-edge="start" aria-label="Изменить начало срока: ${fmt(x.start)}" title="Потяни, чтобы изменить начало. Стрелки на клавиатуре: один день."></button>`:''}<span class="bar-label">${x.mode==='approx'?'≈ ':''}${fmt(x.start)} → ${fmt(x.end)} · ${status(x.progress)}</span>${!print&&mode==='work'&&x.end<=p.scaleEnd?`<button type="button" class="resize-handle end" data-edge="end" aria-label="Изменить окончание срока: ${fmt(x.end)}" title="Потяни, чтобы изменить окончание. Стрелки на клавиатуре: один день."></button>`:''}</div>`;
  }
  return `<div class="chart ${print?'print-chart':''}"><div class="chart-head"><div class="label-columns label-header"><span>Модуль / команда</span><span>Длительность</span><span>Статус</span></div><div class="timeline months">${months.join('')}</div></div><div class="chart-body">${rows.map(r=>`<div class="chart-row ${r.kind}"><div class="row-label">${chartLabel(r,print,w)}</div><div class="timeline">${r.period?bar(r.period,r.type,mode==='compare'?'old':''):''}${mode==='compare'&&r.period&&newMap.has(r.period.id)&&(newMap.get(r.period.id).start!==r.period.start||newMap.get(r.period.id).end!==r.period.end)?bar(newMap.get(r.period.id),r.type,'new'):''}</div></div>`).join('')}${now>=p.scaleStart&&now<=p.scaleEnd?`<div class="today-line" style="--fraction:${pct(now)/100}"><span>Сегодня · ${fmt(now)}</span></div>`:''}${p.releases.filter(r=>r.date>=p.scaleStart&&r.date<=p.scaleEnd).map((r,i)=>`<div class="release-line" style="--fraction:${pct(r.date)/100};--offset:${i*22}px"><span>${esc(r.name)} · ${fmt(r.date)}</span></div>`).join('')}</div></div>`;
}
function diffTable() {
  const v=currentVersion(); if(!v)return '';
  const list=changes(v.project,state.project);
  const range=x=>x?`${x.mode==='approx'?'≈ ':''}${fmt(x.start)}${x.end?' → '+fmt(x.end):''}`:'Нет записи';
  return `<section class="diff"><h2>Что изменилось <span class="tag">${list.length}</span></h2><p class="muted">Сравнение всей рабочей карты с «${esc(v.name)}». Добавленные строки и сроки за пределами шкалы показаны здесь.</p>${list.length?`<div class="table-scroll"><table><thead><tr><th>Изменение</th><th>Эпик / модуль</th><th>Команда</th><th>Было</th><th>Стало</th><th>Комментарий</th></tr></thead><tbody>${list.map(x=>`<tr><td>${esc(x.kind)}</td><td>${esc(x.epic)}<br><strong>${esc(x.module)}</strong></td><td>${esc(x.team)}</td><td>${range(x.old)}</td><td>${range(x.current)}</td><td>${esc(x.comment)}</td></tr>`).join('')}</tbody></table></div>`:'<p>Изменений нет.</p>'}</section>`;
}
function render() {
  const p=currentProject(), v=currentVersion(), w=warnings(state.project);
  root.innerHTML=`${topNavigation()}
    ${storageError?`<div role="alert" class="error-banner">${esc(storageError)}</div>`:''}${notice?`<div role="status" class="notice">${esc(notice)}</div>`:''}
    <div class="workspace ${mode!=='work'?'readonly':''} ${mode==='work'&&panelCollapsed?'panel-collapsed':''}">${mode==='work'&&panel&&!panelCollapsed?`<aside class="settings-panel" id="settings-panel"><div class="panel-heading row between"><h2>${panel==='module'?'Команды модуля':'Настройки проекта'}</h2><button type="button" class="panel-layout-button" data-action="toggle-panel" aria-label="Свернуть панель настроек" aria-controls="settings-panel" aria-expanded="true" title="Свернуть панель">${layoutIcon}</button></div>${panel==='module'?`<button type="button" class="quiet module-panel-back" data-action="project-settings">← Настройки проекта</button>${modulePanel()}`:editor()}</aside>`:''}${mode==='work'&&panelCollapsed?`<button type="button" class="floating-panel-button" data-action="toggle-panel" aria-label="Развернуть панель настроек" aria-controls="settings-panel" aria-expanded="false" title="Развернуть панель">${layoutIcon}</button>`:''}<main><div class="page-title"><div><div class="eyebrow">ПРОЕКТ / ДОРОЖНАЯ КАРТА</div><h1>${esc(p.name)}</h1><p class="muted">${mode==='work'?`Рабочая карта · ${p.epics.length} эпика · ${projectTeams(p).length} команд`:`${mode==='compare'?'Сравнение с эталоном':'Эталон'} «${esc(v?.name)}» · ${fmt(v?.savedAt.slice(0,10))} · Только просмотр`}</p></div><div class="map-actions">${mode==='work'?'<button class="primary" data-action="snapshot">Зафиксировать эталон</button>':''}<button class="secondary" data-action="print">Экспорт в PDF</button></div></div>
    <div class="toolbar"><nav><button class="${mode==='work'?'active':''}" data-action="mode-work">Рабочая карта</button><button ${!v?'disabled':''} class="${mode==='history'?'active':''}" data-action="mode-history">Эталоны · ${state.versions.length}</button><button ${!v?'disabled':''} class="${mode==='compare'?'active':''}" data-action="mode-compare">Что изменилось</button></nav>${mode!=='work'?`<select id="version-select" aria-label="Эталон">${opts(state.versions.map(v=>[v.id,v.name]),v?.id)}</select>`:''}</div>
    <div class="filters"><span>Команды</span><button data-action="filter-all" class="chip ${filter===null?'active':''}">Все</button>${projectTeams(p).map(t=>`<button data-action="filter-team" data-id="${t.id}" class="chip ${filter===null||filter.includes(t.id)?'active':''}"><span class="dot ${t.type}"></span>${esc(t.name)}</button>`).join('')}${mode==='work'&&(today()<p.scaleStart||today()>p.scaleEnd)?'<button data-action="today" class="secondary">К сегодня</button>':''}</div>
    <div class="map-panel"><div class="map-caption"><span>${fmt(p.scaleStart)} → ${fmt(p.scaleEnd)}</span><span>${mode==='compare'?'Полупрозрачный: эталон · Сплошной: новый срок':mode==='work'?'Тяни полосу для переноса, края для изменения дат':'Сохраненная раскладка'}</span></div><div class="map-scroll">${chart(p,rowsFor(p))}</div><div class="legend"><span>● Не начато / В работе / Готово</span><span>≈ Приблизительно</span><span>⚠ Предупреждение</span><span>Пунктир: по необходимости</span></div></div>
    ${!rowsFor(p).length?'<p class="empty">Пока нет строк для этого среза. Добавь модуль или выбери команды.</p>':''}
    ${mode==='compare'?diffTable():''}${mode==='work'&&w.length?`<details class="warnings"><summary>⚠ Активные предупреждения · ${w.length}</summary>${w.map(x=>`<p><strong>${esc(x.label)}</strong><br>${esc(x.message)}</p>`).join('')}</details>`:''}</main></div><details class="prototype-tools" id="prototype-tools" ${prototypeToolsOpen?'open':''}><summary><span aria-hidden="true">⚙</span> Настройки прототипа</summary><div class="prototype-tools-body"><p>Рабочая карта заменяется после подтверждения.</p><button type="button" class="secondary" data-action="demo">Демопример</button><button type="button" class="secondary" data-action="empty">Пустая карта</button></div></details>`;
  if(focusNewTeam&&addingTeam){root.querySelector('#new-team-name')?.focus();focusNewTeam=false;}
  if(focusTeam){const field=root.querySelector(`[data-team="${focusTeam}"] [data-key=name]`);if(field){field.focus();field.select();focusTeam='';}}
}
root.addEventListener('toggle',e=>{if(e.target.id==='prototype-tools')prototypeToolsOpen=e.target.open;if(e.target.id==='project-teams')teamsOpen=e.target.open;if(e.target.matches('[data-team]')){const id=e.target.dataset.team;e.target.open?openTeams.add(id):openTeams.delete(id);}},true);
root.addEventListener('submit',e=>{e.preventDefault();if(save()&&editorStep===1){editorStep=2;render();}});
root.addEventListener('invalid',e=>{
  const label=e.target.closest('label');if(!label)return;
  label.querySelector('.field-error')?.remove();
  const error=document.createElement('small');error.className='field-error';error.setAttribute('role','alert');
  error.textContent=e.target.validity.valueMissing?'Заполни это поле':e.target.dataset.key==='end'?'Окончание не может быть раньше начала':e.target.type==='number'?'Укажи число в допустимом диапазоне':e.target.validationMessage;
  label.append(error);
},true);
root.addEventListener('input',e=>{
  const el=e.target,key=el.dataset.key; if(!key)return;
  if(key==='newTeamName'){newTeamName=el.value;return;}
  el.closest('label')?.querySelector('.field-error')?.remove();
  const pId=el.closest('[data-period]')?.dataset.period, mId=el.closest('[data-module]')?.dataset.module;
  const rId=el.closest('[data-release]')?.dataset.release,tId=el.closest('[data-team]')?.dataset.team,eId=el.closest('[data-epic]')?.dataset.epic;
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===mId);
  const target=pId?m.periods.find(p=>p.id===pId):m||draft.releases.find(r=>r.id===rId)||draft.teams.find(t=>t.id===tId)||draft.epics.find(e=>e.id===eId)||draft;
  if(key==='linked'){draft.releaseId=el.checked?rId:'';dirty=true;render();return;}
  target[key]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;dirty=true;notice='';

  if(pId) {
    if(target.mode==='ondemand') {target.start='';target.end='';}
    if(target.mode==='approx'&&target.start&&target.duration>0) target.end=approximate(target.start,target.duration,target.unit);
    const endField=el.closest('[data-period]').querySelector('[data-key="end"]');
    if(endField&&target.start) endField.min=target.start;
  }
  if(['mode','architecture','unit'].includes(key)) render();
});
root.addEventListener('change',e=>{if(e.target.id==='version-select'){selected=e.target.value;render();}});
function addPeriod(m,teamId) {m.periods.push({id:uid(),teamId,mode:'exact',start:draft.scaleStart,end:addDays(draft.scaleStart,13),duration:2,unit:'weeks',progress:0,comment:''});}
root.addEventListener('click',e=>{
  root.querySelectorAll?.('.project-switcher[open],.account-menu[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});
  const button=e.target.closest('[data-action]');if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  const m=draft.epics.flatMap(e=>e.modules).find(m=>m.id===activeModule);
  notice='';
  if(action==='switch-project'){if(id!==state.project.id)openWorkspaceProject(id);else root.querySelector('.project-switcher')?.removeAttribute('open');return;}
  if(action==='create-project'){openWorkspaceProject('',true);return;}
  if(action==='toggle-panel'){panelCollapsed=!panelCollapsed;render();root.querySelector(panelCollapsed?'.floating-panel-button':'.panel-layout-button')?.focus();return;}
  if(action==='add-team'){editingTeamId='';newTeamName='';addingTeam=true;focusNewTeam=true;teamNameError='';render();return;}
  if(action==='edit-team'){const team=draft.teams.find(t=>t.id===id);if(!team||isBaseTeam(team))return;editingTeamId=id;newTeamName=team.name;addingTeam=true;focusNewTeam=true;teamNameError='';render();return;}
  if(action==='cancel-team'){addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';render();return;}
  if(action==='confirm-team'){createCustomTeam();return;}
  if(action==='remove-team'){
    const t=draft.teams.find(t=>t.id===id);if(!t||isBaseTeam(t))return;
    if(!confirm(`Удалить команду «${t.name}» и ее периоды из рабочей карты? Эталоны сохранятся.`))return;
    if(editingTeamId===id){addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';}
    draft.teams=draft.teams.filter(t=>t.id!==id);draft.disabledTeamIds=(draft.disabledTeamIds||[]).filter(x=>x!==id);
    draft.epics.forEach(e=>e.modules.forEach(m=>{m.periods=m.periods.filter(p=>p.teamId!==id);m.disabledTeamIds=(m.disabledTeamIds||[]).filter(x=>x!==id);m.onDemandTeamIds=(m.onDemandTeamIds||[]).filter(x=>x!==id);}));
    saveParticipation();return;
  }
  if(action==='project-settings'){panel='project';panelCollapsed=false;editorStep=1;render();return;}
  if(action==='module-teams'){panel='module';panelCollapsed=false;panelModule=id;render();return;}
  if(action==='project-team'){
    let team=draft.teams.find(t=>t.id===id);
    if(!team){team={id:uid(),type:button.dataset.type,name:teamTypes.find(t=>t[0]===button.dataset.type)[1]};draft.teams.push(team);}
    else toggleParticipation(draft,'disabledTeamIds',team.id);
    for(const e of draft.epics) for(const mod of e.modules) ensureTeamPeriods(draft,mod);
    saveParticipation();return;
  }

  if(action==='step'){if(id==='2'&&editorStep===1&&!save())return;editorStep=Number(id);render();return;}
  if(action==='select-module'){activeModule=id;render();return;}
  if(action.startsWith('mode-')){mode=action.slice(5);filter=null;render();return;}
  if(action==='filter-all'){filter=null;render();return;}
  if(action==='filter-team'){filter=filter===null?[id]:filter.includes(id)?filter.filter(t=>t!==id):[...filter,id];render();return;}
  if(action==='print'){exportPDF();return;}
  if(action==='snapshot'){
    if(dirty){notice='Сначала сохрани изменения в редакторе.';render();return;}
    const w=warnings(state.project);
    if(w.length&&!confirm('Перед фиксацией просмотри активные предупреждения:\n\n'+w.map(x=>x.label+': '+x.message).join('\n')+'\n\nПодтверждаешь, что просмотрел предупреждения?'))return;
    const name=prompt('Название эталона',`Эталон ${state.versions.length+1}`);if(!name?.trim())return;
    const v=snapshot(state.project,name.trim());if(persist({...state,versions:[...state.versions,v]})){selected=v.id;notice='Эталон сохранен. Рабочую карту можно менять дальше.';}render();return;
  }
  if(action==='demo'||action==='empty'){
    if(!confirm('Заменить рабочую карту? Ее текущие данные будут заменены. Сохраненные эталоны останутся.'))return;
    const project=action==='demo'?demo():blank();project.id=state.project.id;if(persist({...state,project})){panel='project';panelCollapsed=false;addingTeam=false;editingTeamId='';newTeamName='';teamNameError='';draft=prepareParticipation(clone(project));dirty=false;mode='work';filter=null;editorStep=1;openTeams.clear();}render();return;
  }
  if(action==='today'){
    const project=clone(state.project);project.scaleStart=today().slice(0,7)+'-01';project.scaleEnd=approximate(project.scaleStart,6,'months');
    if(persist({...state,project})){draft.scaleStart=project.scaleStart;draft.scaleEnd=project.scaleEnd;}render();return;
  }
  if(action.startsWith('remove-')&&!confirm('Убрать выбранный элемент и вложенные данные из рабочей карты? Изменение применится после сохранения.'))return;
  if(action==='preset-team'){const team={id:uid(),name:teamTypes.find(t=>t[0]===id)[1],type:id};draft.teams.push(team);teamsOpen=true;openTeams.add(team.id);focusTeam=team.id;}
  if(action==='team-type')draft.teams.find(t=>t.id===id).type=button.dataset.type;
  if(action==='add-release'){const r={id:uid(),name:'Новый релиз',date:today()};draft.releases.push(r);draft.releaseId=r.id;}
  if(action==='remove-release'){draft.releases=draft.releases.filter(r=>r.id!==id);if(draft.releaseId===id)draft.releaseId='';}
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
  if(e.key==='Escape')root.querySelectorAll?.('.project-switcher[open],.account-menu[open]').forEach(menu=>{menu.open=false;menu.querySelector('summary')?.focus();});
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
    bar.style.left=`${left}%`;bar.style.width=`${Math.max(.25,right-left)}%`;
    const label=`${preview.mode==='approx'?'≈ ':''}${fmt(preview.start)} → ${fmt(preview.end)}`;
    bar.querySelector('.bar-label').textContent=label;bar.title=label;
    root.querySelector('.map-caption span:last-child').textContent=label;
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
  const page=(pageRows,i,count)=>`<section class="print-page"><div class="print-title"><div><h1>${esc(p.name)}</h1><p>${mode==='work'?'Рабочая карта':`Эталон «${esc(v.name)}» · ${fmt(v.savedAt.slice(0,10))}`}</p><p>Срез: ${esc(label)}</p></div><span>${i+1} / ${count}</span></div>${chart(p,pageRows,true)}<div class="legend"><span>≈ Приблизительно</span><span>⚠ Предупреждение</span><span>Пунктир: по необходимости</span><span>Не начато: 0% · В работе: 1–99% · Готово: 100%</span></div></section>`;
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

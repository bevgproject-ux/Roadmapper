export const uid = () => globalThis.crypto.randomUUID();
export const clone = value => structuredClone(value);
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
export const day = value => Date.parse(value + 'T00:00:00Z') / 86400000;
export const date = n => new Date(n * 86400000).toISOString().slice(0,10);
export const addDays = (value, count) => date(day(value) + count);
export const fmt = value => value ? value.split('-').reverse().join('.') : 'Без срока';
export const status = n => n === 0 ? 'Не начато' : n === 100 ? 'Готово' : `В работе · ${n}%`;
export function approximate(start, count, unit) {
  if (unit === 'days') return addDays(start, count - 1);
  if (unit === 'weeks') return addDays(start, count * 7 - 1);
  const [y,m,d] = start.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + count, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth()+1,0)).getUTCDate();
  const end = date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),Math.min(d,last))/86400000);
  return d > last ? end : addDays(end, -1);
}
export function shiftPeriod(original, shift, edge='move') {
  const p=clone(original);
  if(edge==='start') p.start=addDays(p.start,Math.min(shift,day(p.end)-day(p.start)));
  else if(edge==='end') p.end=addDays(p.end,Math.max(shift,day(p.start)-day(p.end)));
  else {p.start=addDays(p.start,shift);p.end=p.mode==='approx'?approximate(p.start,p.duration,p.unit):addDays(p.end,shift);}
  if(edge!=='move'&&p.mode==='approx'){p.duration=day(p.end)-day(p.start)+1;p.unit='days';}
  return p;
}
export function blank() {
  const t = today();
  return { id: uid(), name: 'Новый проект', teams: [], epics: [], releases: [], releaseId: '', scaleStart: t.slice(0,7)+'-01', scaleEnd: approximate(t.slice(0,7)+'-01',6,'months') };
}
export function demo() {
  const p = blank(); p.name = 'Единая платформа безопасности';
  p.teams = ['Дизайн','Фронтенд','Бэкенд','Аналитика','Сопровождение'].map((name,i)=>({id:uid(),name,type:['design','frontend','backend','analytics','other'][i]}));
  const start = p.scaleStart;
  p.releases = [{id:uid(),name:'Первый запуск',date:addDays(start,95)}]; p.releaseId = p.releases[0].id;
  p.epics = ['Контроль доступа','Ситуационный центр'].map((name,e)=>({id:uid(),name,modules:['Рабочее место оператора','Отчеты и события'].map((name,m)=>({id:uid(),name,architecture:m===1,periods:p.teams.map((t,i)=>({id:uid(),teamId:t.id,mode:i===4?'ondemand':i===3?'approx':'exact',start:i===4?'':addDays(start,e*40+m*18+[0,15,10,0][i]),end:i===4?'':addDays(start,e*40+m*18+[20,48,40,13][i]),duration:2,unit:'weeks',progress:[100,40,25,100,0][i],comment:i===1?'Согласовать передачу макетов':''}))}))}));
  return p;
}
function demoEntry(index) {
  const project=demo();
  const names=['Единая платформа безопасности','Контроль транспортных узлов','Мониторинг инцидентов'];
  const epics=[['Контроль доступа','Ситуационный центр'],['Досмотр транспорта','Управление пропусками'],['Обработка событий','Аналитика инцидентов']];
  const modules=[['Рабочее место оператора','Отчеты и события'],['Проверка документов','Маршруты досмотра'],['Лента инцидентов','Карточка расследования']];
  project.name=names[index];
  project.epics.forEach((e,i)=>{e.name=epics[index][i];e.modules.forEach((m,j)=>{m.name=modules[index][j];if(index===2)m.periods.forEach(p=>p.progress=p.mode==='ondemand'?0:Math.max(0,p.progress-20));});});
  const version=snapshot(project,'Согласованный план');
  const period=project.epics[0].modules[0].periods[1];
  period.start=addDays(period.start,3+index*2);period.end=addDays(period.end,3+index*2);period.comment='Перенос после уточнения требований';
  return {project,versions:[version]};
}
export function syncWorkspace(state) {
  const entry={project:clone(state.project),versions:clone(state.versions)};
  const projects=(state.projects||[]).map(p=>p.project.id===entry.project.id?entry:clone(p));
  if(!projects.some(p=>p.project.id===entry.project.id))projects.push(entry);
  return {...state,schemaVersion:2,activeProjectId:entry.project.id,projects};
}
export function prepareWorkspace(saved) {
  if(saved?.project&&Array.isArray(saved.versions)&&Array.isArray(saved.projects)&&saved.projects.length)return syncWorkspace(saved);
  const first=saved?.project&&Array.isArray(saved.versions)?{project:clone(saved.project),versions:clone(saved.versions)}:demoEntry(0);
  return syncWorkspace({...first,projects:[first,demoEntry(1),demoEntry(2)]});
}
export function selectWorkspaceProject(state,id) {
  const workspace=syncWorkspace(state),entry=workspace.projects.find(p=>p.project.id===id);
  return entry?{...workspace,project:clone(entry.project),versions:clone(entry.versions),activeProjectId:id}:workspace;
}
// Отсутствие настроек означает прежнее участие; строки никогда не удаляются.
export const projectTeams = p => p.teams.filter(t => !(p.disabledTeamIds || []).includes(t.id));
export const moduleTeams = (p,m) => projectTeams(p).filter(t => !(m.disabledTeamIds || []).includes(t.id));
export function visiblePeriods(p,m) {
  const ids = new Set(moduleTeams(p,m).map(t=>t.id));
  return m.periods.filter(x=>ids.has(x.teamId)).map(x=>(m.onDemandTeamIds || []).includes(x.teamId)?{...x,mode:'ondemand',start:'',end:''}:x);
}
export function prepareParticipation(p) {
  for (const e of p.epics) for (const m of e.modules) {
    // Прежнее отсутствие строк сохраняем как явное исключение только в черновике.
    if (!m.disabledTeamIds) m.disabledTeamIds=p.teams.filter(t=>!m.periods.some(x=>x.teamId===t.id)).map(t=>t.id);
  }
  return p;
}
export function ensureTeamPeriods(p,m) {
  for (const t of projectTeams(p)) if (!m.periods.some(x=>x.teamId===t.id)) {
    m.periods.push({id:uid(),teamId:t.id,mode:'exact',start:p.scaleStart,end:addDays(p.scaleStart,13),duration:2,unit:'weeks',progress:0,comment:''});
  }
}
export function toggleParticipation(target, key, id) {
  const ids=target[key] || [];
  target[key]=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];
}
export function warnings(p) {
  const result = [], release = p.releases.find(r=>r.id===p.releaseId);
  for (const e of p.epics) for (const m of e.modules) {
    const periods = visiblePeriods(p,m);
    const designs = periods.filter(x=>p.teams.find(t=>t.id===x.teamId)?.type==='design');
    const incomplete = designs.some(x=>!x.end);
    const ends = designs.map(x=>x.end).filter(Boolean).sort();
    for (const x of periods) {
      const team = p.teams.find(t=>t.id===x.teamId);
      const push = message => result.push({periodId:x.id, message, label:`${e.name} / ${m.name} / ${team?.name || ''}`});
      if (x.start && designs.length && (team?.type==='frontend' || team?.type==='backend'&&!m.architecture)) {
        if (incomplete) push('Укажи дату окончания дизайна, чтобы проверить старт');
        if (ends.length && x.start < ends.at(-1)) push(`Старт раньше окончания дизайна ${fmt(ends.at(-1))}`);
      }
      if (release) {
        if (!x.end) push(`Срок относительно релиза «${release.name}» ${fmt(release.date)} оценить нельзя`);
        else if (x.end > release.date) push(`Окончание позже релиза «${release.name}» ${fmt(release.date)}`);
      }
    }
  }
  return result;
}
export function flatten(p) {
  return p.epics.flatMap(e=>e.modules.flatMap(m=>visiblePeriods(p,m).map(x=>({...x,epic:e.name,module:m.name,moduleId:m.id,team:p.teams.find(t=>t.id===x.teamId)?.name || 'Команда'}))));
}
export function changes(before, after) {
  const a = new Map(flatten(before).map(x=>[x.id,x])), b = new Map(flatten(after).map(x=>[x.id,x]));
  const result = [];
  const modules=p=>new Map(p.epics.flatMap(e=>e.modules.map(m=>[m.id,{...m,epic:e.name}])));
  const am=modules(before), bm=modules(after);
  for(const id of new Set([...am.keys(),...bm.keys()])) {
    const old=am.get(id), current=bm.get(id), m=current||old;
    if(!m.periods.length&&(!old||!current)) result.push({kind:!old?'Добавлен модуль':'Удален модуль',epic:m.epic,module:m.name,team:'',old:null,current:null,comment:'Модуль без периодов команд'});
  }
  for (const id of new Set([...a.keys(),...b.keys()])) {
    const old = a.get(id), current = b.get(id), row = current || old;
    let kind = !old ? 'Добавлено' : !current ? 'Удалено' : !old.start&&current.start ? 'Назначены даты' : old.start&&!current.start ? 'Сняты даты' : old.start!==current.start||old.end!==current.end ? 'Перенос' : old.epic!==current.epic||old.module!==current.module||old.team!==current.team ? 'Переименование' : old.progress!==current.progress ? 'Готовность' : old.mode!==current.mode ? 'Точность срока' : old.comment!==current.comment ? 'Комментарий' : '';
    if (kind) result.push({kind,epic:row.epic,module:row.module,team:row.team,old,current,comment:current?.comment || ''});
  }
  const ar = new Map(before.releases.map(r=>[r.id,r])), br = new Map(after.releases.map(r=>[r.id,r]));
  for (const id of new Set([...ar.keys(),...br.keys()])) {
    const old=ar.get(id), current=br.get(id);
    if (!old||!current||old.date!==current.date||old.name!==current.name) result.push({kind:!old?'Добавлен релиз':!current?'Удален релиз':'Изменен релиз',epic:'Релиз',module:(current||old).name,team:'',old:old?{start:old.date,end:old.date}:null,current:current?{start:current.date,end:current.date}:null,comment:''});
  }
  if (before.releaseId!==after.releaseId) result.push({kind:'Привязка релиза',epic:'Проект',module:after.name,team:'',old:null,current:null,comment:`${before.releases.find(r=>r.id===before.releaseId)?.name||'Без релиза'} → ${after.releases.find(r=>r.id===after.releaseId)?.name||'Без релиза'}`});
  return result;
}
export function snapshot(project,name) { return {id:uid(),name,savedAt:new Date().toISOString(),today:today(),project:clone(project)}; }

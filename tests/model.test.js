import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approximate,addDays,demo,changes,snapshot,clone,status,shiftPeriod} from '../model.js';

test('Приблизительные сроки включают последний день и учитывают короткий месяц',()=>{
  assert.equal(approximate('2027-03-01',1,'weeks'),'2027-03-07');
  assert.equal(approximate('2027-03-01',1,'months'),'2027-03-31');
  assert.equal(approximate('2027-03-15',1,'months'),'2027-04-14');
  assert.equal(approximate('2027-01-31',1,'months'),'2027-02-28');
  assert.equal(approximate('2028-01-31',1,'months'),'2028-02-29');
  assert.equal(addDays('2027-03-28',1),'2027-03-29');
});
test('Эталон независим; переименование не удаляет работу; назначение и снятие дат',()=>{
  const p=demo(),s=snapshot(p,'Первый');const id=p.epics[0].modules[0].periods[0].id;
  p.epics[0].modules[0].name='Другое название';
  assert.notEqual(s.project.epics[0].modules[0].name,p.epics[0].modules[0].name);
  assert.ok(changes(s.project,p).some(x=>x.kind==='Переименование'));
  assert.ok(!changes(s.project,p).some(x=>x.kind==='Удалено'||x.kind==='Добавлено'));
  const before=clone(p);p.epics[0].modules[0].periods[0].start='';p.epics[0].modules[0].periods[0].end='';
  assert.ok(changes(before,p).some(x=>x.kind==='Сняты даты'&&x.old.id===id));
  assert.ok(changes(p,before).some(x=>x.kind==='Назначены даты'));
  p.releases[0].date=addDays(p.releases[0].date,2);assert.ok(changes(before,p).some(x=>x.kind==='Изменен релиз'));
  p.epics[0].modules.push({id:'empty-module',name:'Пустой модуль',architecture:false,periods:[]});
  assert.ok(changes(before,p).some(x=>x.kind==='Добавлен модуль'));
});
test('Статусы',()=>{assert.equal(status(0),'Не начато');assert.equal(status(40),'В работе · 40%');assert.equal(status(100),'Готово');});
test('Изменение краев: независимые границы, минимум один день, приблизительность сохраняется',()=>{
  const p={start:'2027-03-01',end:'2027-03-07',mode:'exact'};
  assert.deepEqual(shiftPeriod(p,2,'start'),{...p,start:'2027-03-03'});
  assert.deepEqual(shiftPeriod(p,2,'end'),{...p,end:'2027-03-09'});
  assert.equal(shiftPeriod(p,20,'start').start,p.end);
  assert.equal(shiftPeriod(p,-20,'end').end,p.start);
  const approx={...p,mode:'approx',duration:1,unit:'weeks'};
  const resized=shiftPeriod(approx,3,'end');
  assert.equal(resized.mode,'approx');assert.equal(resized.unit,'days');assert.equal(resized.duration,10);
  assert.equal(approximate(resized.start,resized.duration,resized.unit),resized.end);
  assert.equal(shiftPeriod(resized,1).end,'2027-03-11');
});

test('Участие команд: исключения модуля, восстановление данных, новые модули, JSON и эталоны',async()=>{
  const {prepareParticipation,projectTeams,moduleTeams,visiblePeriods,ensureTeamPeriods,toggleParticipation}=await import('../model.js');
  const p=prepareParticipation(demo()),[a,b]=p.epics[0].modules,t=p.teams[0];
  // Несколько периодов одной команды представляют все ее строки в модуле.
  a.periods.push({...a.periods[0],id:'another-period',comment:'Сохранить'});
  const original=clone(a.periods),v=snapshot(p,'До изменений');
  assert.equal(visiblePeriods(p,a).filter(x=>x.teamId===t.id).length,2);
  toggleParticipation(a,'disabledTeamIds',t.id);
  assert.equal(visiblePeriods(p,a).filter(x=>x.teamId===t.id).length,0);
  assert.ok(visiblePeriods(p,b).some(x=>x.teamId===t.id));
  toggleParticipation(p,'disabledTeamIds',t.id);
  assert.equal(projectTeams(p).length,p.teams.length-1);
  assert.ok(!visiblePeriods(p,b).some(x=>x.teamId===t.id));
  toggleParticipation(p,'disabledTeamIds',t.id);
  assert.ok(visiblePeriods(p,b).some(x=>x.teamId===t.id));
  assert.ok(!visiblePeriods(p,a).some(x=>x.teamId===t.id));
  const loaded=JSON.parse(JSON.stringify(p));
  assert.ok(!moduleTeams(loaded,loaded.epics[0].modules[0]).some(x=>x.id===t.id));
  t.name='Новое имя';toggleParticipation(a,'disabledTeamIds',t.id);
  assert.deepEqual(a.periods,original);
  assert.equal(visiblePeriods(p,a).filter(x=>x.teamId===t.id).length,2);
  toggleParticipation(a,'onDemandTeamIds',t.id);
  const dated=visiblePeriods(p,a).filter(x=>x.mode!=='ondemand');
  const expectedRange=[dated.map(x=>x.start).sort().at(0),dated.map(x=>x.end).sort().at(-1)];
  const demandPeriods=visiblePeriods(p,a).filter(x=>x.teamId===t.id);
  assert.ok(demandPeriods.every(x=>x.mode==='ondemand'));
  assert.deepEqual(demandPeriods.map(x=>[x.start,x.end]),[expectedRange,expectedRange]);
  const onlyOnDemand={...a,disabledTeamIds:p.teams.filter(team=>team.id!==t.id).map(team=>team.id)};
  assert.ok(visiblePeriods(p,onlyOnDemand).every(x=>!x.start&&!x.end&&x.progress===0));
  toggleParticipation(a,'onDemandTeamIds',t.id);assert.deepEqual(a.periods,original);
  const m={id:'new',periods:[],disabledTeamIds:[]};ensureTeamPeriods(p,m);
  assert.equal(visiblePeriods(p,m).length,projectTeams(p).length);
  p.teams.push({id:'new-team',name:'Новая',type:'other'});ensureTeamPeriods(p,a);
  assert.ok(visiblePeriods(p,a).some(x=>x.teamId==='new-team'));
  assert.equal(v.project.teams[0].name,'Дизайн');assert.equal(v.project.epics[0].modules[0].periods.length,original.length);
});
test('Старые проекты сохраняют состав и пропущенные команды без изменения эталона',async()=>{
  const {prepareParticipation,visiblePeriods}=await import('../model.js');
  const old=demo(),m=old.epics[0].modules[0],t=old.teams[0];m.periods=m.periods.filter(x=>x.teamId!==t.id);
  const v=snapshot(old,'Старая версия'),copy=clone(v);
  const draft=prepareParticipation(clone(old));
  assert.deepEqual(visiblePeriods(draft,draft.epics[0].modules[0]).map(x=>x.id),m.periods.map(x=>x.id));
  assert.deepEqual(draft.epics[0].modules[0].periods,m.periods);
  assert.deepEqual(v,copy);
});

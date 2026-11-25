import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as model from '../model.js';

test('Редактор: переключатели, счетчики, localStorage, перезагрузка и просмотр эталона',async()=>{
  const original=model.demo(),version=model.snapshot(original,'Исходный');
  let saved=JSON.stringify({project:original,versions:[version]});
  let dialogAnswer=true;
  function mount(){
    const listeners={},root={innerHTML:'',addEventListener(type,fn){(listeners[type]??=[]).push(fn);},querySelector(){return null;}};
    const context=vm.createContext({model,ui:{openDialog:async()=>dialogAnswer,setFieldError(){},fieldErrorMessage(){return '';},decorateControls(){},syncDisclosure(){},handleComponentKey(){return false;},captureViewState(){return null;},restoreViewState(){},showStatus(){}},structuredClone,Date,Set,Map,Number,String,Math,console,
      localStorage:{getItem:()=>saved,setItem:(key,value)=>{saved=value;}},
      document:{querySelector:selector=>selector==='#editor'?{checkValidity:()=>true}:root},window:{addEventListener(){}},confirm:()=>true});
    const source=readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import \{([^}]+)\} from '.\/model.js';/,'const {$1}=model;').replace(/import \{([^}]+)\} from '.\/ui.js';/,'const {$1}=ui;');
    vm.runInContext(source,context);
    return {root,submit(){listeners.submit.forEach(fn=>fn({preventDefault(){}}));},async click(action,id='',type=''){const button={dataset:{action,id,type}};await Promise.all(listeners.click.map(fn=>fn({target:{closest:()=>button}})));},change(dataset){listeners.change.forEach(fn=>fn({target:{dataset}}));},teamName(value){listeners.input.forEach(fn=>fn({target:{dataset:{key:'newTeamName'},value}}));}};
  }
  let ui=mount();const team=original.teams[0],[a,b]=original.epics[0].modules;
  await ui.click('module-teams',a.id);assert.match(ui.root.innerHTML,/Команды модуля/);
  ui.change({participation:'disabledTeamIds',moduleId:a.id,teamId:team.id});
  let p=JSON.parse(saved).project;
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[0]).length,4);
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[1]).length,5);
  assert.match(ui.root.innerHTML,/Команды · 4 из 5/);
  await ui.click('project-settings');await ui.click('project-team',team.id);
  await ui.click('step','2');
  assert.match(ui.root.innerHTML,/aria-labelledby="settings-tab-project"/);
  await ui.click('module-teams',a.id);
  assert.doesNotMatch(ui.root.innerHTML,/Команды модуля/);
  assert.deepEqual(JSON.parse(saved).project,p);
  await ui.click('project-team',team.id);
  ui.submit();
  ui=mount();p=JSON.parse(saved).project;
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[0]).length,4);
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[1]).length,5);
  await ui.click('module-teams',a.id);ui.change({participation:'disabledTeamIds',moduleId:a.id,teamId:team.id});
  assert.deepEqual(JSON.parse(saved).project.epics[0].modules[0].periods,a.periods);
  ui.change({participation:'onDemandTeamIds',moduleId:a.id,teamId:team.id});
  assert.match(ui.root.innerHTML,/ondemand-bar/);
  assert.deepEqual(JSON.parse(saved).versions[0],version);
  await ui.click('mode-history');assert.doesNotMatch(ui.root.innerHTML,/settings-panel/);
  assert.match(ui.root.innerHTML,/Сохраненная раскладка/);
  await ui.click('mode-work');
  await ui.click('project-settings');
  assert.doesNotMatch(ui.root.innerHTML,/>Редактор<|>Сохранено<|<b>1<\/b>|class="page-title"[^]*data-action="project-settings"/);
  await ui.click('toggle-panel');assert.doesNotMatch(ui.root.innerHTML,/<aside class="settings-panel"/);assert.match(ui.root.innerHTML,/data-action="toggle-panel"[^>]*aria-expanded="false"/);
  await ui.click('toggle-panel');assert.match(ui.root.innerHTML,/<aside class="settings-panel"/);
  await ui.click('add-team');ui.teamName('Новая команда пилота');
  await ui.click('toggle-panel');await ui.click('toggle-panel');assert.match(ui.root.innerHTML,/value="Новая команда пилота"/);
  await ui.click('confirm-team');
  assert.ok(!JSON.parse(saved).project.teams.some(t=>t.name==='Новая команда пилота'));
  ui.submit();await ui.click('project-settings');
  const created=JSON.parse(saved).project.teams.find(t=>t.name==='Новая команда пилота');
  assert.ok(created?.custom);assert.equal(JSON.parse(saved).project.epics[0].modules[0].periods.filter(x=>x.teamId===created.id).length,1);
  const periodsBeforeRename=JSON.parse(saved).project.epics.flatMap(e=>e.modules.flatMap(m=>m.periods));
  await ui.click('edit-team',created.id);assert.match(ui.root.innerHTML,/value="Новая команда пилота"/);
  ui.teamName('Переименованная команда');await ui.click('cancel-team');
  assert.equal(JSON.parse(saved).project.teams.find(t=>t.id===created.id).name,'Новая команда пилота');
  await ui.click('edit-team',created.id);ui.teamName('Дизайн');await ui.click('confirm-team');
  assert.equal(JSON.parse(saved).project.teams.find(t=>t.id===created.id).name,'Новая команда пилота');
  ui.teamName('Переименованная команда');await ui.click('confirm-team');
  ui.submit();await ui.click('project-settings');
  assert.equal(JSON.parse(saved).project.teams.find(t=>t.id===created.id).name,'Переименованная команда');
  assert.deepEqual(JSON.parse(saved).project.epics.flatMap(e=>e.modules.flatMap(m=>m.periods)),periodsBeforeRename);
  dialogAnswer=null;await ui.click('remove-team',created.id);assert.ok(JSON.parse(saved).project.teams.some(t=>t.id===created.id));
  dialogAnswer=true;await ui.click('remove-team',created.id);
  assert.ok(JSON.parse(saved).project.teams.some(t=>t.id===created.id));
  ui.submit();await ui.click('project-settings');
  assert.ok(!JSON.parse(saved).project.teams.some(t=>t.id===created.id));
  assert.ok(!JSON.parse(saved).project.epics.some(e=>e.modules.some(m=>m.periods.some(x=>x.teamId===created.id))));
  await ui.click('remove-team',team.id);assert.ok(JSON.parse(saved).project.teams.some(t=>t.id===team.id));
  assert.deepEqual(JSON.parse(saved).versions[0],version);

  const initialWorkspace=JSON.parse(saved);
  await ui.click('create-project');
  assert.deepEqual(JSON.parse(saved),initialWorkspace);
  await ui.click('switch-project',original.id);
  assert.deepEqual(JSON.parse(saved),initialWorkspace);

  await ui.click('create-project');
  await ui.click('project-team','','design');
  await ui.click('step','2');
  assert.deepEqual(JSON.parse(saved),initialWorkspace);
  ui.submit();
  const createdProject=JSON.parse(saved).project;
  assert.notEqual(createdProject.id,original.id);
  assert.equal(createdProject.teams.length,1);
  assert.equal(JSON.parse(saved).projects.length,initialWorkspace.projects.length+1);
  assert.match(ui.root.innerHTML,/aria-labelledby="settings-tab-modules"/);
  assert.doesNotMatch(ui.root.innerHTML,/Изменения сохранены/);
  assert.match(ui.root.innerHTML,/>Сохранить версию</);

  await ui.click('step','1');
  dialogAnswer=null;
  await ui.click('delete-project');
  assert.equal(JSON.parse(saved).project.id,createdProject.id);
  dialogAnswer=true;
  await ui.click('delete-project');
  assert.deepEqual(JSON.parse(saved),initialWorkspace);

  for(const entry of initialWorkspace.projects){
    await ui.click('switch-project',entry.project.id);
    await ui.click('delete-project');
  }
  ui=mount();
  assert.deepEqual(JSON.parse(saved).projects,[]);
  assert.match(ui.root.innerHTML,/Проекты · 0/);
  ui.submit();
  assert.equal(JSON.parse(saved).projects.length,1);
});

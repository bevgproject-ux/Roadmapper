import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as model from '../model.js';

test('Редактор: переключатели, счетчики, localStorage, перезагрузка и просмотр эталона',()=>{
  const original=model.demo(),version=model.snapshot(original,'Исходный');
  let saved=JSON.stringify({project:original,versions:[version]});
  function mount(){
    const listeners={},root={innerHTML:'',addEventListener(type,fn){(listeners[type]??=[]).push(fn);},querySelector(){return null;}};
    const context=vm.createContext({model,structuredClone,Date,Set,Map,Number,String,Math,console,
      localStorage:{getItem:()=>saved,setItem:(key,value)=>{saved=value;}},
      document:{querySelector:()=>root},window:{addEventListener(){}},confirm:()=>true});
    const source=readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import \{([^}]+)\} from '.\/model.js';/,'const {$1}=model;');
    vm.runInContext(source,context);
    return {root,click(action,id='',type=''){const button={dataset:{action,id,type}};listeners.click.forEach(fn=>fn({target:{closest:()=>button}}));},change(dataset){listeners.change.forEach(fn=>fn({target:{dataset}}));},teamName(value){listeners.input.forEach(fn=>fn({target:{dataset:{key:'newTeamName'},value}}));}};
  }
  let ui=mount();const team=original.teams[0],[a,b]=original.epics[0].modules;
  ui.click('module-teams',a.id);assert.match(ui.root.innerHTML,/Команды модуля/);
  ui.change({participation:'disabledTeamIds',moduleId:a.id,teamId:team.id});
  let p=JSON.parse(saved).project;
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[0]).length,4);
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[1]).length,5);
  assert.match(ui.root.innerHTML,/Команды · 4 из 5/);
  ui.click('project-settings');ui.click('project-team',team.id);ui.click('project-team',team.id);
  ui=mount();p=JSON.parse(saved).project;
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[0]).length,4);
  assert.equal(model.visiblePeriods(p,p.epics[0].modules[1]).length,5);
  ui.click('module-teams',a.id);ui.change({participation:'disabledTeamIds',moduleId:a.id,teamId:team.id});
  assert.deepEqual(JSON.parse(saved).project.epics[0].modules[0].periods,a.periods);
  ui.change({participation:'onDemandTeamIds',moduleId:a.id,teamId:team.id});
  assert.match(ui.root.innerHTML,/ondemand-bar/);
  assert.deepEqual(JSON.parse(saved).versions[0],version);
  ui.click('mode-history');assert.doesNotMatch(ui.root.innerHTML,/settings-panel/);
  assert.match(ui.root.innerHTML,/Сохраненная раскладка/);
  ui.click('mode-work');
  ui.click('project-settings');
  assert.doesNotMatch(ui.root.innerHTML,/>Редактор<|>Сохранено<|<b>1<\/b>|class="page-title"[^]*data-action="project-settings"/);
  ui.click('toggle-panel');assert.doesNotMatch(ui.root.innerHTML,/<aside class="settings-panel"/);assert.match(ui.root.innerHTML,/floating-panel-button/);
  ui.click('toggle-panel');assert.match(ui.root.innerHTML,/<aside class="settings-panel"/);
  ui.click('add-team');ui.teamName('Новая команда пилота');
  ui.click('toggle-panel');ui.click('toggle-panel');assert.match(ui.root.innerHTML,/value="Новая команда пилота"/);
  ui.click('confirm-team');
  const created=JSON.parse(saved).project.teams.find(t=>t.name==='Новая команда пилота');
  assert.ok(created?.custom);assert.equal(JSON.parse(saved).project.epics[0].modules[0].periods.filter(x=>x.teamId===created.id).length,1);
  const periodsBeforeRename=JSON.parse(saved).project.epics.flatMap(e=>e.modules.flatMap(m=>m.periods));
  ui.click('edit-team',created.id);assert.match(ui.root.innerHTML,/value="Новая команда пилота"/);
  ui.teamName('Переименованная команда');ui.click('cancel-team');
  assert.equal(JSON.parse(saved).project.teams.find(t=>t.id===created.id).name,'Новая команда пилота');
  ui.click('edit-team',created.id);ui.teamName('Дизайн');ui.click('confirm-team');
  assert.match(ui.root.innerHTML,/Команда с таким названием уже есть/);
  ui.teamName('Переименованная команда');ui.click('confirm-team');
  assert.equal(JSON.parse(saved).project.teams.find(t=>t.id===created.id).name,'Переименованная команда');
  assert.deepEqual(JSON.parse(saved).project.epics.flatMap(e=>e.modules.flatMap(m=>m.periods)),periodsBeforeRename);
  ui.click('remove-team',created.id);
  assert.ok(!JSON.parse(saved).project.teams.some(t=>t.id===created.id));
  assert.ok(!JSON.parse(saved).project.epics.some(e=>e.modules.some(m=>m.periods.some(x=>x.teamId===created.id))));
  ui.click('remove-team',team.id);assert.ok(JSON.parse(saved).project.teams.some(t=>t.id===team.id));
  assert.deepEqual(JSON.parse(saved).versions[0],version);
});

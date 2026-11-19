import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareWorkspace,syncWorkspace,selectWorkspaceProject,blank,demo,snapshot,clone} from '../model.js';

test('Три демопроекта имеют независимые ID, карты и эталоны',()=>{
  const state=prepareWorkspace(null);
  assert.equal(state.projects.length,3);
  assert.equal(new Set(state.projects.map(p=>p.project.id)).size,3);
  assert.equal(new Set(state.projects.flatMap(p=>p.project.teams.map(t=>t.id))).size,15);
  assert.ok(state.projects.every(p=>p.project.epics.length&&p.versions.length===1));
  const before=clone(state.projects[1]);state.project.name='Измененный первый';
  const next=syncWorkspace(state);assert.deepEqual(next.projects[1],before);
  assert.notEqual(next.projects[0].versions[0].project.name,'Измененный первый');
});
test('Прежняя рабочая карта и все эталоны сохраняются при переходе',()=>{
  const project=demo(),legacy={project,versions:[snapshot(project,'Первая'),snapshot(project,'Вторая')]};
  const state=prepareWorkspace(legacy);
  assert.deepEqual(state.project,legacy.project);assert.deepEqual(state.versions,legacy.versions);
  assert.deepEqual(state.projects[0],legacy);assert.equal(state.projects.length,3);
  assert.deepEqual(prepareWorkspace(JSON.parse(JSON.stringify(state))),state);
});
test('Переключение, новый проект и перезагрузка сохраняют отдельные истории',()=>{
  let state=prepareWorkspace(null);const firstId=state.project.id,secondId=state.projects[1].project.id;
  state.project.name='Первый изменен';state.versions.push(snapshot(state.project,'Новая версия первого'));
  state=selectWorkspaceProject(state,secondId);assert.equal(state.versions.length,1);
  state.project.name='Второй изменен';state=syncWorkspace(state);
  state=selectWorkspaceProject(state,firstId);assert.equal(state.project.name,'Первый изменен');assert.equal(state.versions.length,2);
  state=syncWorkspace({...state,project:blank(),versions:[]});assert.equal(state.projects.length,4);assert.equal(state.versions.length,0);
  state=prepareWorkspace(JSON.parse(JSON.stringify(state)));assert.equal(state.projects.length,4);
  state=selectWorkspaceProject(state,secondId);assert.equal(state.project.name,'Второй изменен');
});

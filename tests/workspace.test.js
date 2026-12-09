import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  createProject,
  snapshot,
  updateModule,
} from '../model.js';

test('Проекты и снимки раздельно сохраняются при сериализации', () => {
  const one = createProject('Один'),
    two = createProject('Два');
  const module = updateModule(one.map, null, 'Модуль', ['analytics'], []);
  const period = module.periods[0];
  Object.assign(period, {
    start: '2026-01-20',
    end: '2026-02-21',
    owner: 'Анна',
    comment: 'Исходный',
  });
  one.map.events.push({ id: 'event', name: 'Встреча', date: '2026-02-01' });
  one.versions.push(snapshot(one.map, 'Первый', '2026-01-02T00:00:00Z'));
  period.start = '2026-02-01';
  period.comment = 'Изменен';
  one.map.name = 'Переименован';
  const browser = new Map([
    [STORAGE_KEY, JSON.stringify({ activeId: two.id, projects: [one, two] })],
  ]);
  const restored = JSON.parse(browser.get(STORAGE_KEY));
  assert.equal(
    restored.projects.find((project) => project.id === restored.activeId).map
      .name,
    'Два',
  );
  assert.equal(restored.projects[0].map.nodes[0].periods[0].comment, 'Изменен');
  assert.equal(
    restored.projects[0].versions[0].map.nodes[0].periods[0].comment,
    'Исходный',
  );
  assert.equal(restored.projects[0].versions[0].map.name, 'Один');
  assert.equal(restored.projects[0].versions[0].map.events.length, 1);
});

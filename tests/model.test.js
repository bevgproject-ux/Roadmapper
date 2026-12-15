import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bounds,
  createProject,
  displayTeams,
  duration,
  needsAttention,
  periodChange,
  preferredTeams,
  updateModule,
} from '../model.js';

test('Первый модуль получает все команды, следующий наследует состав и порядок', () => {
  const { map } = createProject('Пилот');
  assert.equal(preferredTeams(map).length, 4);
  const initial = preferredTeams(map);
  const module = updateModule(
    map,
    null,
    'Первый',
    [initial[2], initial[0]],
    ['Новая'],
  );
  assert.deepEqual(
    preferredTeams(map),
    module.periods.map((period) => period.teamId),
  );
  const next = updateModule(map, null, 'Второй', preferredTeams(map), []);
  assert.deepEqual(
    next.periods.map((period) => period.teamId),
    module.periods.map((period) => period.teamId),
  );
  assert.ok(
    next.periods.every(
      (period) => !period.owner && !period.start && period.status === 'pending',
    ),
  );
});

test('Шкала на год с текущей даты, расширение назад и вперед, PDF по полосам', () => {
  const { map } = createProject('Пилот');
  assert.deepEqual(bounds(map, '2026-02-13'), {
    start: '2026-02-13',
    end: '2027-02-12',
    days: 365,
  });
  assert.deepEqual(bounds(map, '2028-02-13', true), {
    start: '2028-02-01',
    end: '2028-02-29',
    days: 29,
  });
  map.events.push({ id: 'event', name: 'Событие', date: '2029-01-01' });
  assert.equal(bounds(map, '2026-02-13', true).start, '2029-01-01');
  const module = updateModule(map, null, 'Первый', ['design'], []);
  Object.assign(module.periods[0], { start: '2025-12-30', end: '2027-01-05' });
  assert.equal(bounds(map, '2026-02-13').start, '2025-12-30');
  assert.equal(bounds(map, '2026-02-13').end, '2029-01-01');
  assert.equal(bounds(map, '2026-02-13', true).end, '2027-01-05');
});

test('Периоды включают границы, изменение края сохраняет минимум один день', () => {
  const period = { start: '2026-12-31', end: '2026-12-31', status: 'pending' };
  assert.equal(duration(period), 1);
  assert.deepEqual(periodChange(period, 1), {
    start: '2027-01-01',
    end: '2027-01-01',
  });
  assert.deepEqual(periodChange(period, 2, 'end'), {
    start: '2026-12-31',
    end: '2027-01-02',
  });
  assert.equal(duration(periodChange(period, 20, 'start')), 1);
  assert.ok(needsAttention(period, '2026-12-31'));
  assert.ok(!needsAttention({ ...period, status: 'active' }, '2026-12-31'));
  assert.ok(needsAttention(period, '2027-01-01'));
  assert.ok(needsAttention({ ...period, status: 'active' }, '2027-01-01'));
  assert.ok(!needsAttention({ ...period, status: 'done' }, '2027-01-01'));
  assert.ok(!needsAttention(period, '2026-12-30'));
  assert.ok(!needsAttention({ ...period, end: '' }, '2027-01-01'));
});

test('Новые команды получают свободные базовые цвета до дополнительных', () => {
  const teams = ['data', 'analytics', 'development', 'design', 'a', 'b', 'c', 'd', 'e']
    .map(id => ({ id, color: 7 }));
  const colors = ids => displayTeams(teams, new Set(ids)).map(team => team.color);
  assert.deepEqual(colors(['data', 'development', 'a', 'b', 'c', 'd', 'e']),
    [3, 2, 1, 0, 0, 2, 4, 5, 6]);
  assert.deepEqual(colors(['design', 'development', 'analytics', 'data', 'b', 'c', 'd']),
    [3, 2, 1, 0, 7, 4, 5, 6, 7]);
});

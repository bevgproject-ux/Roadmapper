import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createProject,
  duplicateModule,
  editEpic,
  updateModule,
  moveModule,
  moveTeam,
  rowsOf,
  preferredTeams,
} from '../model.js';

test('Копирование независимо, порядок строк соответствует структуре карты', () => {
  const { map } = createProject('Пилот');
  const module = updateModule(map, null, 'Модуль', ['design', 'development'], []);
  module.periods[0].comment = 'Пример';
  const copy = duplicateModule(map, module.id);
  assert.notEqual(copy.periods[0].id, module.periods[0].id);
  assert.equal(copy.periods[0].comment, 'Пример');
  copy.periods[0].comment = 'Копия';
  assert.equal(module.periods[0].comment, 'Пример');
  assert.ok(editEpic(map, copy.id, 'new', 'Эпик'));
  const epic = map.nodes[1];
  assert.ok(moveModule(map, module.id, epic.id, 'inside'));
  assert.deepEqual(
    rowsOf(map)
      .filter((row) => row.kind !== 'team')
      .map((row) => row.id),
    [epic.id, copy.id, module.id],
  );
  const [a, b] = module.periods;
  assert.ok(moveTeam(map, module.id, a.id, b.id, true));
  assert.deepEqual(
    preferredTeams(map),
    copy.periods.map((period) => period.teamId),
  );
  assert.deepEqual(
    rowsOf(map)
      .filter((row) => row.module?.id === module.id)
      .map((row) => row.id),
    [module.id, b.id, a.id],
  );
  assert.ok(moveModule(map, copy.id, 'root', 'root'));
  assert.equal(map.nodes.at(-1), copy);
});

test('Отключение команды скрывает ее строку, повторное включение возвращает данные', () => {
  const { map } = createProject('Пилот');
  const module = updateModule(map, null, 'Модуль', ['design'], []);
  module.periods[0].owner = 'Анна';
  updateModule(map, module.id, 'Модуль', [], []);
  assert.equal(rowsOf(map).length, 1);
  updateModule(map, module.id, 'Модуль', ['design'], []);
  assert.equal(rowsOf(map)[1].period.owner, 'Анна');
});

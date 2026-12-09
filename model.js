export const STORAGE_KEY = 'roadmapper-spec-v1';
export const DAY = 86_400_000;
export const STATUSES = {
  pending: 'Не начато',
  active: 'В процессе',
  done: 'Готово',
};

const PRESETS = [
  ['design', 'Дизайн'],
  ['frontend', 'Фронтенд'],
  ['backend', 'Бэкенд'],
  ['analytics', 'Аналитика'],
  ['data', 'Большие данные'],
];

export const uuid = () => crypto.randomUUID();
export const day = (value) => Date.parse(value + 'T00:00:00Z') / DAY;
export const iso = (value) => new Date(value * DAY).toISOString().slice(0, 10);
export const addDays = (value, delta) => iso(day(value) + delta);
export function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
}
export const formatDate = (value) =>
  value ? value.split('-').reverse().join('.') : '';
export const duration = ({ start, end }) =>
  start && end ? day(end) - day(start) + 1 : 0;
export const needsAttention = (period, date) =>
  period.status === 'pending' &&
  period.start &&
  period.end &&
  period.start <= date &&
  date <= period.end;

export function createProject(name) {
  return {
    id: uuid(),
    map: {
      name,
      teams: PRESETS.map(([id, name], color) => ({ id, name, color })),
      nodes: [],
      events: [],
      nextModuleOrder: 1,
    },
    versions: [],
  };
}

export const modulesOf = (map) =>
  map.nodes.flatMap((node) => (node.kind === 'epic' ? node.modules : [node]));
export const findModule = (map, id) =>
  modulesOf(map).find((module) => module.id === id);
export const findPeriod = (map, moduleId, periodId) =>
  findModule(map, moduleId)?.periods.find((period) => period.id === periodId);
export const preferredTeams = (map) => {
  const latest = modulesOf(map).reduce(
    (last, item) => (!last || item.order > last.order ? item : last),
    null,
  );
  return latest
    ? latest.periods.map((period) => period.teamId)
    : map.teams.slice(0, PRESETS.length).map((team) => team.id);
};
export const createPeriod = (teamId) => ({
  id: uuid(),
  teamId,
  owner: '',
  start: '',
  end: '',
  status: 'pending',
  comment: '',
});

export function updateModule(map, id, name, teamIds, newNames) {
  const module = id
    ? findModule(map, id)
    : {
        id: uuid(),
        kind: 'module',
        order: map.nextModuleOrder++,
        periods: [],
      };
  if (!module) return;
  const selected = new Set(teamIds);
  for (const name of newNames) {
    let team = map.teams.find(
      (item) =>
        item.name.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'),
    );
    if (!team) {
      team = { id: uuid(), name, color: map.teams.length };
      map.teams.push(team);
    }
    selected.add(team.id);
  }
  module.name = name;
  const previous = [...module.periods, ...(module.inactivePeriods || [])];
  module.periods = [...selected].map(
    (teamId) =>
      previous.find((period) => period.teamId === teamId) ||
      createPeriod(teamId),
  );
  module.inactivePeriods = previous.filter(
    (period) => !selected.has(period.teamId),
  );
  if (!id) map.nodes.push(module);
  return module;
}

function moduleLocation(map, id) {
  for (const node of map.nodes) {
    if (node.id === id && node.kind === 'module')
      return { list: map.nodes, module: node };
    if (node.kind === 'epic') {
      const module = node.modules.find((item) => item.id === id);
      if (module) return { list: node.modules, module };
    }
  }
  return null;
}

export function duplicateModule(map, id) {
  const location = moduleLocation(map, id);
  if (!location) return;
  const { list, module } = location;
  const copy = structuredClone(module);
  copy.id = uuid();
  copy.order = map.nextModuleOrder++;
  copy.name += ' (копия)';
  for (const period of [...copy.periods, ...(copy.inactivePeriods || [])])
    period.id = uuid();
  list.splice(list.indexOf(module) + 1, 0, copy);
  return copy;
}

export function editEpic(map, moduleId, epicId, name) {
  const source = moduleLocation(map, moduleId);
  if (!source) return false;
  const target = map.nodes.find(
    (node) => node.kind === 'epic' && node.id === epicId,
  );
  if (target?.modules === source.list) return false;
  source.list.splice(source.list.indexOf(source.module), 1);
  if (target) target.modules.push(source.module);
  else if (name)
    map.nodes.push({
      id: uuid(),
      kind: 'epic',
      name,
      modules: [source.module],
    });
  else map.nodes.push(source.module);
  return true;
}

export function moveModule(map, sourceId, targetId, position) {
  if (sourceId === targetId) return false;
  const source = moduleLocation(map, sourceId);
  const target = moduleLocation(map, targetId);
  const epic = map.nodes.find(
    (node) => node.kind === 'epic' && node.id === targetId,
  );
  if (!source || (!target && !epic && position !== 'root')) return false;
  const list =
    position === 'root' ? map.nodes : epic ? epic.modules : target.list;
  if (
    position === 'inside' &&
    epic?.modules === source.list &&
    source.list.at(-1) === source.module
  )
    return false;
  source.list.splice(source.list.indexOf(source.module), 1);
  const index = target
    ? list.indexOf(target.module) + Number(position === 'after')
    : list.length;
  list.splice(index, 0, source.module);
  return true;
}

export function moveTeam(map, moduleId, sourceId, targetId, after) {
  const periods = findModule(map, moduleId)?.periods;
  if (!periods || sourceId === targetId) return false;
  const source = periods.find((period) => period.id === sourceId);
  const target = periods.find((period) => period.id === targetId);
  if (!source || !target) return false;
  periods.splice(periods.indexOf(source), 1);
  periods.splice(periods.indexOf(target) + Number(after), 0, source);
  return true;
}

export function periodChange(period, days, edge) {
  if (edge === 'start') {
    return {
      start: iso(Math.min(day(period.start) + days, day(period.end))),
      end: period.end,
    };
  }
  if (edge === 'end') {
    return {
      start: period.start,
      end: iso(Math.max(day(period.end) + days, day(period.start))),
    };
  }
  return { start: addDays(period.start, days), end: addDays(period.end, days) };
}

export function snapshot(map, name, savedAt = new Date().toISOString()) {
  return { id: uuid(), name, savedAt, map: structuredClone(map) };
}

export function bounds(map, reference, print = false) {
  const periods = modulesOf(map).flatMap((module) => module.periods);
  const selected = print
    ? periods.filter((period) => period.start && period.end)
    : periods;
  const dates = selected
    .flatMap((period) => [period.start, period.end])
    .filter(Boolean);
  if (!print || !dates.length)
    dates.push(...map.events.map((event) => event.date));
  if (!print)
    dates.push(
      reference.slice(0, 4) + '-01-01',
      reference.slice(0, 4) + '-12-31',
    );
  if (!dates.length) {
    const first = reference.slice(0, 7) + '-01';
    const cursor = new Date(first + 'T00:00:00Z');
    cursor.setUTCMonth(cursor.getUTCMonth() + 1, 0);
    dates.push(first, cursor.toISOString().slice(0, 10));
  }
  dates.sort();
  const start = dates[0],
    end = dates.at(-1);
  return { start, end, days: day(end) - day(start) + 1 };
}

export function rowsOf(map, collapsed = new Set()) {
  const rows = [];
  const addModule = (module, nested) => {
    rows.push({ kind: 'module', id: module.id, module, nested });
    if (collapsed.has(module.id)) return;
    for (const period of module.periods) {
      rows.push({
        kind: 'team',
        id: period.id,
        module,
        period,
        nested,
        team: map.teams.find((team) => team.id === period.teamId),
      });
    }
  };
  for (const node of map.nodes) {
    if (node.kind === 'epic') {
      rows.push({ kind: 'epic', id: node.id, epic: node });
      if (!collapsed.has(node.id))
        node.modules.forEach((module) => addModule(module, true));
    } else addModule(node, false);
  }
  return rows;
}

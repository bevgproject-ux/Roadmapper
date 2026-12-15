export const STORAGE_KEY = 'roadmapper-spec-v1';
export const DAY = 86_400_000;
export const STATUSES = {
  pending: 'Не начато',
  active: 'В процессе',
  done: 'Готово',
};

const PRESETS = [
  ['design', 'Дизайн'],
  ['development', 'Разработка'],
  ['analytics', 'Аналитика'],
  ['data', 'Большие данные'],
];

export const isPresetTeam = (id) => PRESETS.some(([presetId]) => presetId === id);

export function displayTeams(teams, activeIds) {
  const available = PRESETS.map(([id], index) => activeIds.has(id) ? null : index)
    .filter(index => index !== null);
  let extra = PRESETS.length;
  return teams.map(team => {
    const preset = PRESETS.findIndex(([id]) => id === team.id);
    if (preset >= 0) return { ...team, color: preset };
    if (!activeIds.has(team.id)) return team;
    return { ...team, color: available.shift() ?? extra++ };
  });
}

export function restorePresetTeams(map) {
  PRESETS.forEach(([id, name], color) => {
    if (!map.teams.some((team) => team.id === id)) map.teams.push({ id, name, color });
  });
}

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
export function needsAttention({ start, end, status }, date) {
  if (!start || !end || start > date) return false;
  if (end < date) return status === 'pending' || status === 'active';
  return status === 'pending';
}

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
    : map.teams.map((team) => team.id);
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

export function removeModule(map, id) {
  const location = moduleLocation(map, id);
  if (!location) return false;
  location.list.splice(location.list.indexOf(location.module), 1);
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

export function createStage(map, name, modules = []) {
  const stage = { id: uuid(), kind: 'epic', name, modules };
  map.nodes.push(stage);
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
  else if (name) createStage(map, name, [source.module]);
  else map.nodes.push(source.module);
  return true;
}

export function removeEpic(map, id, keepModules) {
  const index = map.nodes.findIndex((node) => node.kind === 'epic' && node.id === id);
  if (index < 0) return false;
  const { modules } = map.nodes[index];
  map.nodes.splice(index, 1, ...(keepModules ? modules : []));
}

export function removeTeam(map, id) {
  if (isPresetTeam(id)) return false;
  map.teams = map.teams.filter((team) => team.id !== id);
  for (const module of modulesOf(map)) {
    module.periods = module.periods.filter((period) => period.teamId !== id);
    if (module.inactivePeriods) {
      module.inactivePeriods = module.inactivePeriods.filter((period) => period.teamId !== id);
    }
  }
}

export function moveStage(map, sourceId, targetId, after) {
  const source = map.nodes.findIndex((node) => node.kind === 'epic' && node.id === sourceId);
  const target = map.nodes.find((node) => node.id === targetId);
  if (source < 0 || !target || sourceId === targetId) return false;
  const [stage] = map.nodes.splice(source, 1);
  map.nodes.splice(map.nodes.indexOf(target) + Number(after), 0, stage);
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
  const enterStage = epic && position === 'inside';
  const list = position === 'root' || (epic && !enterStage)
    ? map.nodes
    : enterStage ? epic.modules : target.list;
  if (list === source.list && !target && (enterStage || position === 'root') && source.list.at(-1) === source.module)
    return false;
  source.list.splice(source.list.indexOf(source.module), 1);
  const anchor = target?.module || (epic && !enterStage ? epic : null);
  const index = anchor
    ? list.indexOf(anchor) + Number(position === 'after')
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
  if (!print) {
    const nextYear = Number(reference.slice(0, 4)) + 1;
    const anniversary = `${nextYear}${reference.slice(4)}`;
    const end = addDays(anniversary, -1);
    dates.push(reference, end);
  }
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

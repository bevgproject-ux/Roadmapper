import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  STORAGE_KEY,
  STATUSES,
  bounds,
  createPeriod,
  createProject,
  createStage,
  day,
  displayTeams,
  duplicateModule,
  duration,
  editEpic,
  findModule,
  findPeriod,
  formatDate,
  iso,
  isPresetTeam,
  modulesOf,
  moveModule,
  moveStage,
  moveTeam,
  needsAttention,
  periodChange,
  removeEpic,
  removeModule,
  removeTeam,
  restorePresetTeams,
  rowsOf,
  snapshot,
  today,
  updateModule,
  uuid,
} from './model.js';
import {
  Dialog,
  DialogActions,
  EventDateField,
  DialogTextField,
  Icon,
  WorkspaceIcon,
  Menu,
  ModuleEditor,
  ProjectTitle,
  StatusCell,
  Tooltips,
  VersionMenu,
  openDateRange,
} from './ui.jsx';

const timelineTokens = getComputedStyle(document.documentElement);
const dayWidth =
  parseFloat(timelineTokens.getPropertyValue('--ic-roadmap-map-day-width')) ||
  30;
const quarterDayWidth =
  parseFloat(
    timelineTokens.getPropertyValue('--ic-roadmap-map-quarter-day-width'),
  ) || 6;

const ROADMAP_ROW_MIME = 'application/x-roadmap-row';

const SCALES = { month: 'Месяц', quarter: 'Квартал', full: 'Вся карта' };
const monthName = new Intl.DateTimeFormat('ru', {
  month: 'long',
  timeZone: 'UTC',
});
const shortMonth = new Intl.DateTimeFormat('ru', {
  month: 'short',
  timeZone: 'UTC',
});
const weekday = new Intl.DateTimeFormat('ru', {
  weekday: 'short',
  timeZone: 'UTC',
});
const utcDate = (value) => new Date(value + 'T00:00:00Z');
const teamColor = (team) => ({
  '--team-color': `var(--ic-roadmap-team-${(team?.color ?? 0) % 8})`,
});
const emptyWorkspace = { projects: [], activeId: '' };

function loadWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved?.projects)) {
      for (const project of saved.projects) restorePresetTeams(project.map);
    }
    return {
      workspace: Array.isArray(saved?.projects) ? saved : emptyWorkspace,
      error: '',
    };
  } catch {
    return {
      workspace: emptyWorkspace,
      error: 'Не\u00a0удалось прочитать данные браузера.',
    };
  }
}

function timeSegments(range, scale) {
  const segments = [];
  let cursor = day(range.start);
  const end = day(range.end) + 1;
  while (cursor < end) {
    const date = utcDate(iso(cursor));
    const month = date.getUTCMonth();
    const year = date.getUTCFullYear();
    const yearSegments = scale === 'full' && range.days > 900;
    const step = yearSegments ? 12 - month : 1;
    const next = new Date(date);
    next.setUTCDate(1);
    next.setUTCMonth(month + step);
    const stop = Math.min(end, day(next.toISOString().slice(0, 10)));
    segments.push({
      start: cursor - day(range.start),
      days: stop - cursor,
      year,
      quarter: Math.floor(month / 3) + 1,
      label: yearSegments ? String(year) : (scale === 'month' ? monthName : shortMonth).format(date),
      yearOnly: yearSegments,
    });
    cursor = stop;
  }
  return segments;
}

function TimelineHeader({
  preview,
  range,
  date,
  scale,
  onDay,
  eventDays,
  onEditEvent,
  width,
  visibleStart = 0,
  visibleCount = range.days,
}) {
  const start = day(range.start);
  const segments = timeSegments(range, scale);
  const showDays = scale === 'month';
  const quarters = [];
  if (scale === 'quarter') {
    for (const segment of segments) {
      const label = `${segment.quarter} квартал · ${segment.year}`;
      const last = quarters.at(-1);
      if (last?.label === label) last.days += segment.days;
      else quarters.push({...segment,label});
    }
  }
  const position = (value) => (100 * value) / range.days;
  return (
    <div
      className={`timeline-header ${showDays ? 'daily' : ''}`}
      style={{ width }}
      onClick={
        onDay && !showDays
          ? (event) => {
              const area = event.currentTarget.getBoundingClientRect();
              const index = Math.min(
                range.days - 1,
                Math.max(
                  0,
                  Math.floor(
                    ((event.clientX - area.left) / area.width) * range.days,
                  ),
                ),
              );
              onDay(iso(start + index));
            }
          : undefined
      }
    >
      {preview && <>
        {preview.edge !== 'end' && <span className="calendar-edge" aria-hidden="true"
          style={{ ...teamColor(preview.team), left: position(day(preview.start) - start) + '%' }} />}
        {preview.edge !== 'start' && <span className="calendar-edge" aria-hidden="true"
          style={{ ...teamColor(preview.team), left: position(day(preview.end) - start + 1) + '%' }} />}
      </>}
      {scale === 'quarter' && <div className="quarter-track">
        {quarters.map(quarter => <span key={quarter.start}
          style={{left: `${position(quarter.start)}%`, width: `${position(quarter.days)}%`}}>
          {quarter.label}
        </span>)}
      </div>}
      <div className="month-track">
        {segments.map((segment) => (
          <span
            key={segment.start}
            style={{
              left: `${position(segment.start)}%`,
              width: `${position(segment.days)}%`,
            }}
          >
            {scale === 'full' && !segment.yearOnly && <small>{segment.year} · Q{segment.quarter}</small>}
            {segment.label}{showDays ? ` ${segment.year}` : ''}
          </span>
        ))}
      </div>
      {showDays && (
        <div className="days-track">
          {Array.from({ length: visibleCount }, (_, index) => {
            const value = iso(start + visibleStart + index);
            const style =
              visibleCount < range.days
                ? {
                    position: 'absolute',
                    left: `${position(visibleStart + index)}%`,
                    width: `${position(1)}%`,
                  }
                : undefined;
            const point = utcDate(value);
            const className = `day-cell ${value === date ? 'is-today' : ''} ${[0, 6].includes(point.getUTCDay()) ? 'weekend' : ''}`;
            const contents = (
              <>
                <small>{weekday.format(point)}</small>
                <b className={value === date ? 'current-day' : undefined}>
                  <span className="day-number">{point.getUTCDate()}</span>
                  {onDay && <span className="day-add-icon" aria-hidden="true"><Icon name="plus" /></span>}
                </b>
              </>
            );
            return onDay ? (
              <button
                type="button"
                className={className}
                key={value}
                style={style}
                aria-label={`Добавить событие ${formatDate(value)}${eventDays.has(value) ? '. На эту дату есть события' : ''}`}
                data-tooltip="Добавить событие"
                aria-current={value === date ? 'date' : undefined}
                onClick={() => onDay(value)}
              >
                {contents}
              </button>
            ) : (
              <span
                className={className}
                key={value}
                style={style}
                aria-current={value === date ? 'date' : undefined}
              >
                {contents}
              </span>
            );
          })}
        </div>
      )}
      {eventDays.size > 0 && (
        <div className="timeline-events">
          {[...eventDays].map(([value, { offset }]) => (
            <span key={value} className="day-event-marker" style={{ left: `${offset}%` }} aria-hidden="true" />
          ))}
          <EventFlags eventDays={eventDays} width={width} onEdit={onEditEvent} />
        </div>
      )}
    </div>
  );
}

function MapIcon({name}) {
  return <img className="map-icon" src={`/design/icons/${name}.svg`} alt="" draggable={false} />;
}

const modulePlural = new Intl.PluralRules('ru');
function formatDescription(text) {
  return text.replace(/(?<![\p{L}\p{N}_-])(в|во|к|ко|с|со|у|о|об|обо|на|по|из|из-за|из-под|за|до|от|ото|для|без|при|про|под|подо|над|перед|через|вне|после|между|около|вместо|против|вокруг|и|а|но|или|не|ни) +(?=\S)/giu, '$1\u00a0');
}

function moduleCount(count) {
  const forms = { one: 'задача', few: 'задачи', many: 'задач' };
  return count + ' ' + forms[modulePlural.select(count)];
}

const dayCountLabel = new Intl.NumberFormat('ru', { style: 'unit', unit: 'day', unitDisplay: 'long' });

function TeamIndicator({ team }) {
  return <span className="tree-team-indicator"><span className="team-dot" style={teamColor(team)} /></span>;
}

function TeamOwner({ team, owner, editable, onSave }) {
  const [editing, setEditing] = useState(false);
  const closed = useRef(false);
  const trigger = useRef(null);
  const ownerLabel = owner ? `Ответственный: ${owner}` : 'Указать ответственного';

  function finish(field, cancel, restoreFocus = false) {
    if (closed.current) return;
    const value = field.value.trim();
    if (!cancel && value !== owner && !onSave({ owner: value })) return;
    closed.current = true;
    setEditing(false);
    if (restoreFocus) requestAnimationFrame(() => trigger.current?.focus());
  }

  function startEditing() {
    closed.current = false;
    setEditing(true);
  }

  return (
    <div className="team-text">
      <span className="team-name">
        <TeamIndicator team={team} />
        <b>{team.name}</b>
        {editable && !owner && !editing && (
          <button ref={trigger} type="button" className="icon-button owner-button owner-add"
            aria-label={ownerLabel} data-tooltip={ownerLabel} onClick={startEditing}>
            <MapIcon name="tree-owner-add" />
          </button>
        )}
      </span>
      {!editing && owner && (editable ? (
        <span className="owner-actions">
          <button ref={trigger} type="button" className="owner-button owner-name"
            aria-label={ownerLabel} data-tooltip={owner} onClick={startEditing}>
            <small>{owner}</small>
          </button>
          <button type="button" className="icon-button owner-remove"
            aria-label={`Удалить ответственного: ${owner}`}
            data-tooltip="Удалить ответственного"
            onClick={() => onSave({ owner: '' })} />
        </span>
      ) : <small>{owner}</small>)}
      {editing && (
        <input
          className="team-owner-input"
          aria-label={`Имя ответственного: ${team.name}`}
          placeholder="Введите ответственного"
          defaultValue={owner}
          maxLength={100}
          autoFocus
          onFocus={(event) => {
            const field = event.currentTarget;
            field.setSelectionRange(field.value.length, field.value.length);
          }}
          onBlur={(event) => finish(event.currentTarget, false)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              if (event.key === 'Enter') event.currentTarget.blur();
              else finish(event.currentTarget, true, true);
            }
          }}
        />
      )}
    </div>
  );
}

function DateFields({ period, editable, onChange, print }) {
  const label = [formatDate(period.start), formatDate(period.end)]
    .filter(Boolean)
    .join(' — ');
  const pressedOpen = useRef(false);
  const days = duration(period);
  if (print) return <span className="dates-print">{label || '—'}</span>;
  return (
    <div className="date-fields">
      {editable ? <button
        type="button"
        className={`range-trigger${label ? '' : ' range-placeholder'}`}
        aria-label="Выбрать диапазон дат"
        aria-haspopup="dialog"
        aria-expanded="false"
        onPointerDown={(event) => {
          pressedOpen.current =
            event.currentTarget.getAttribute('aria-expanded') === 'true';
        }}
        onClick={(event) => {
          const anchor = event.currentTarget;
          const dismissed =
            event.detail > 0 &&
            pressedOpen.current &&
            anchor.getAttribute('aria-expanded') === 'false';
          pressedOpen.current = false;
          if (!dismissed)
            openDateRange(anchor, period, (start, end) =>
              onChange({ start, end }),
            );
        }}
      >
        {label || 'Выберите диапазон'}
      </button> : <span>{label || '—'}</span>}
      {days > 0 && <small className="duration">{dayCountLabel.format(days)}</small>}
    </div>
  );
}

function PeriodBar({ row, range, editable, onChange, scrollRef, preview, setPreview }) {
  const { period, team } = row;
  const gesture = useRef(null);
  if (!period.start || !period.end) return null;
  const current = preview || period;
  const tooltip = [
    `${team.name}: ${formatDate(period.start)} — ${formatDate(period.end)}`,
    period.owner && `Ответственный: ${period.owner}`,
  ].filter(Boolean).join('\n');
  const offset = ((day(current.start) - day(range.start)) / range.days) * 100;
  const width = (duration(current) / range.days) * 100;
  function pointerDown(event) {
    if (!editable || event.button !== 0) return;
    const edge = event.target.closest('[data-edge]')?.dataset.edge;
    const track = event.currentTarget.parentElement.getBoundingClientRect();
    gesture.current = {
      x: event.clientX,
      scroll: scrollRef.current.scrollLeft,
      step: track.width / range.days,
      pointer: event.pointerId,
      edge,
      delta: 0,
      period,
    };
    setPreview({ ...period, team, edge });
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const scroller = scrollRef.current;
    const area = scroller.getBoundingClientRect();
    if (event.clientX > area.right - 28) scroller.scrollLeft += 20;
    if (event.clientX < area.left + 30) scroller.scrollLeft -= 20;
    const delta = Math.round(
      (event.clientX - drag.x + scroller.scrollLeft - drag.scroll) / drag.step,
    );
    if (drag.delta === delta) return;
    drag.delta = delta;
    setPreview({ ...drag.period, ...periodChange(drag.period, delta, drag.edge), team, edge: drag.edge });
  }
  function pointerEnd(event, save) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    gesture.current = null;
    setPreview(null);
    if (save && drag.delta)
      onChange(periodChange(drag.period, drag.delta, drag.edge));
  }
  return (
    <div
      className={`period-bar ${period.status === 'pending' ? 'unstarted' : ''} ${editable ? 'movable' : ''} ${preview ? 'dragging' : ''}`}
      style={{ ...teamColor(team), left: `${offset}%`, width: `${width}%` }}
      data-tooltip={preview ? undefined : tooltip}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={(event) => pointerEnd(event, true)}
      onPointerCancel={(event) => pointerEnd(event, false)}
      onLostPointerCapture={(event) => pointerEnd(event, false)}
      tabIndex={editable ? 0 : undefined}
      aria-label={`Срок команды ${team.name}`}
      onKeyDown={(event) => {
        if (!editable || !['ArrowLeft', 'ArrowRight'].includes(event.key))
          return;
        event.preventDefault();
        onChange(
          periodChange(
            period,
            event.key === 'ArrowLeft' ? -1 : 1,
            event.target.dataset.edge,
          ),
        );
      }}
    >
      {editable && (
        <button
          className="bar-edge start"
          data-edge="start"
          type="button"
          aria-label="Сдвинуть начало срока"
        />
      )}
      <span className="bar-label">
        {preview
          ? `${formatDate(current.start)} — ${formatDate(current.end)}`
          : team.name}
      </span>
      {period.status === 'done' && (
        <img
          className="bar-check"
          src="/design/icons/roadmap-bar-check.svg"
          alt=""
        />
      )}

      {editable && (
        <button
          className="bar-edge end"
          data-edge="end"
          type="button"
          aria-label="Сдвинуть конец срока"
        />
      )}
    </div>
  );
}

function EventFlags({ eventDays, width, onEdit }) {
  const groups = [];
  const labelWidth = 128;
  for (const { offset, events } of eventDays.values()) {
    const left = Math.min(offset * width / 100, Math.max(0, width - labelWidth));
    const previous = groups.at(-1);
    if (previous && left - previous.left < labelWidth + 4) {
      previous.events.push(...events);
    } else {
      groups.push({ left, events: [...events] });
    }
  }

  return (
    <div className="event-flags" onClick={(event) => event.stopPropagation()}>
      {groups.map(({ left, events }) => {
        const first = events[0];
        const description = events.map((event) => `${event.name} · ${formatDate(event.date)}`).join('\n');
        const label = (
          <>
            <Icon name="calendar" />
            <span className="event-tag-name">{first.name}</span>
            {events.length > 1 && <span className="event-tag-count">+${events.length - 1}</span>}
          </>
        );
        return (
          <div className="event-flag" key={first.id} style={{ left }}>
            {events.length > 1 && onEdit ? (
              <Menu floating className="event-tag-menu" label={label} title={description}>
                {events.map((event) => (
                  <button type="button" key={event.id} onClick={() => onEdit(event)}>
                    {event.name} · {formatDate(event.date)}
                  </button>
                ))}
              </Menu>
            ) : onEdit ? (
              <button type="button" className="event-tag" data-tooltip={description} onClick={() => onEdit(first)}>
                {label}
              </button>
            ) : (
              <span className="event-tag" data-tooltip={description}>{label}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TodayLine({ offset }) {
  return offset !== null && <span className="today-line" style={{ left: `${offset * 100}%` }} aria-hidden="true" />;
}

function Chart({
  map,
  date,
  scale,
  editable,
  onEdit,
  commit,
  goToday,
  teamId,
  onShowAllTeams,
  onEditorChange,
  print = false,
  showComments,
}) {
  const range = bounds(map, date, print);
  const emptyChart = !print && map.nodes.length === 0;
  const [collapsed, setCollapsed] = useState(new Set());
  const [drop, setDrop] = useState(null);
  const [moduleDialog, setModuleDialog] = useState(null);
  const editorId = moduleDialog?.moduleId ?? null;
  const editedModule = editorId ? findModule(map, editorId) : null;
  const triggerRef = useRef(null);

  function openModuleDialog(event, { moduleId, stageId } = {}) {
    const trigger = event.currentTarget;
    triggerRef.current = trigger.closest('.menu')?.querySelector('summary') || trigger;
    setModuleDialog({ moduleId, stageId });
    onEditorChange(true);
  }

  function closeEditor() {
    setModuleDialog(null);
    onEditorChange(false);
    const trigger = triggerRef.current;
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const target = trigger?.isConnected ? trigger : scrollRef.current?.querySelector('.bottom-row button');
      target?.focus();
    });
  }

  function saveModule(id, name, teams, selected, stageId, description) {
    const saved = commit((draft) => {
      const existing = new Map(draft.teams.map((team) => [team.id, team]));
      let nextColor = Math.max(-1, ...draft.teams.map((team) => team.color)) + 1;
      const activeIds = new Set();
      for (const team of teams) {
        const original = existing.get(team.id);
        if (team.removed) {
          if (original) removeTeam(draft, team.id);
          continue;
        }
        activeIds.add(team.id);
        if (original) {
          if (!isPresetTeam(team.id)) original.name = team.name.trim();
        } else {
          draft.teams.push({ id: team.id, name: team.name.trim(), color: nextColor++ });
        }
      }
      const updated = updateModule(draft, id, name, selected.filter((teamId) => activeIds.has(teamId)), []);
      if (!updated || (stageId && !editEpic(draft, updated.id, stageId))) return false;
      if (!id && description) updated.description = description;
      const periods = new Map([...updated.periods, ...updated.inactivePeriods].map((period) => [period.teamId, period]));
      for (const team of teams) {
        if (team.removed) continue;
        const owner = team.owner?.trim() || '';
        let period = periods.get(team.id);
        if (!period && owner) {
          period = createPeriod(team.id);
          updated.inactivePeriods.push(period);
        }
        if (period) period.owner = owner;
      }
    });
    if (!saved) return;
    closeEditor();
    if (!id) {
      onShowAllTeams();
      if (stageId && collapsed.has(stageId)) collapse(stageId);
    }
  }

  const [barPreview, setBarPreview] = useState(null);
  const drag = useRef(null);
  const dragPreview = useRef(null);
  const [draggedModule, setDraggedModule] = useState('');
  useLayoutEffect(() => () => dragPreview.current?.remove(), []);
  const scrollRef = useRef(null);
  const railRef = useRef(null);
  const [viewport, setViewport] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const actualScale = print ? (range.days <= 40 ? 'month' : 'full') : scale;
  const available = Math.max(0, viewport);
  const track = print
    ? 1230
    : actualScale === 'full'
      ? available
      : Math.max(
          available,
          range.days * (actualScale === 'month' ? dayWidth : quarterDayWidth),
        );
  const rows = rowsOf(map, print ? new Set() : collapsed);
  const matchesTeam = (period) => teamId === period.teamId;
  const matchesModule = (module) => module.id === editorId || module.periods.some(matchesTeam);
  const visibleRows = teamId ? rows.filter((row) => {
    if (row.kind === 'team') return matchesTeam(row.period);
    if (row.kind === 'module') return matchesModule(row.module);
    return row.epic.modules.some(matchesModule);
  }) : rows;
  const draggedRows = draggedModule ? visibleRows.filter((row) => row.module?.id === draggedModule) : [];
  const lastDraggedRow = draggedRows.at(-1)?.id;
  const clipped = !print && actualScale === 'month' && range.days > 730;
  const leftDay = clipped
    ? Math.min(
        range.days - 1,
        Math.max(0, Math.floor(scrollLeft / (track / range.days)) - 4),
      )
    : 0;
  const dayCount = clipped
    ? Math.min(range.days - leftDay, Math.ceil(available / dayWidth) + 10)
    : range.days;
  const dateOffset =
    date >= range.start && date <= range.end
      ? (day(date) - day(range.start) + 0.5) / range.days
      : null;

  const eventDays = new Map();
  const firstDay = day(range.start);
  const orderedEvents = (map.events || []).filter(({ date }) => date >= range.start && date <= range.end)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const event of orderedEvents) {
    if (!eventDays.has(event.date)) {
      eventDays.set(event.date, { offset: (day(event.date) - firstDay + 0.5) * 100 / range.days, events: [] });
    }
    eventDays.get(event.date).events.push(event);
  }

  useLayoutEffect(() => {
    if (print) return;
    const panel = scrollRef.current;
    const resize = () =>
      setViewport(panel.clientWidth - railRef.current.offsetWidth);
    const observer = new ResizeObserver(resize);
    observer.observe(panel);
    resize();
    return () => observer.disconnect();
  }, [print]);

  useLayoutEffect(() => {
    if (!print && available && dateOffset !== null) {
      scrollRef.current.scrollLeft =
        actualScale === 'full' ? 0 : Math.max(0, dateOffset * track - 24);
    }
    // Dates can expand the scale while preserving the editing position.
  }, [goToday, actualScale, available, print]);

  function finishDrag() {
    dragPreview.current?.remove();
    dragPreview.current = null;
    drag.current = null;
    setDraggedModule('');
    setDrop(null);
  }

  function moduleRows(id) {
    return [...scrollRef.current.querySelectorAll(`[data-module-row="${CSS.escape(id)}"]`)];
  }

  function previewRow(event, row) {
    const rail = event.currentTarget.closest('.labels-rail');
    const rect = rail.getBoundingClientRect();
    const card = document.createElement('div');
    card.className = 'visual-map row-drag-preview';
    card.setAttribute('aria-hidden', 'true');
    card.inert = true;
    card.style.width = `${rect.width}px`;
    card.style.setProperty('--columns', getComputedStyle(rail).getPropertyValue('--columns'));
    const copy = document.createElement('div');
    copy.className = `map-row chart-row row-${row.kind}`;
    copy.append(rail.cloneNode(true));
    card.append(copy);
    for (const element of card.querySelectorAll('[id]')) element.removeAttribute('id');
    document.body.append(card);
    dragPreview.current = card;
    event.dataTransfer.setDragImage(card,
      Math.max(0, Math.min(rect.width - 1, event.clientX - rect.left)),
      Math.max(0, Math.min(rect.height - 1, event.clientY - rect.top)));
    if (row.kind === 'module') setDraggedModule(row.id);
  }

  function handleDrop(event, row, position, indicator = row.id) {
    const source = drag.current;
    const valid =
      editorId === null &&
      event.dataTransfer.types.includes(ROADMAP_ROW_MIME) &&
      source &&
      source.id !== row.id &&
      (source.kind === 'team'
        ? row.kind === 'team' && source.moduleId === row.module.id
        : source.kind === 'epic' ? row.kind === 'epic' || (row.kind === 'module' && !row.nested) : row.kind !== 'team');
    if (!valid) {
      if (event.type === 'dragover' && drop) setDrop(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (event.type === 'dragover') {
      if (drop?.id !== indicator || drop.position !== position)
        setDrop({ id: indicator, position });
      return;
    }
    if (source.kind === 'team') {
      commit((map) =>
        moveTeam(map, row.module.id, source.id, row.id, position === 'after'),
      );
    } else if (source.kind === 'epic') {
      commit((map) => moveStage(map, source.id, row.id, position === 'after'));
    } else {
      const moved = commit((map) => moveModule(map, source.id, row.id, position));
      if (moved && position === 'inside' && collapsed.has(row.id)) collapse(row.id);
    }
    finishDrag();
  }

  function dropOnRow(event, row) {
    if (drag.current?.kind === 'module') {
      if (row.module) {
        const group = moduleRows(row.module.id);
        const first = group[0];
        const last = group.at(-1);
        const top = first.getBoundingClientRect().top;
        const bottom = last.getBoundingClientRect().bottom;
        const after = event.clientY >= (top + bottom) / 2;
        const target = { ...row, kind: 'module', id: row.module.id };
        handleDrop(event, target, after ? 'after' : 'before', after ? last.dataset.row : target.id);
        return;
      }
      if (row.kind === 'epic') {
        const rect = event.currentTarget.getBoundingClientRect();
        const edge = Math.min(10, rect.height / 4);
        const position = event.clientY < rect.top + edge ? 'before' :
          event.clientY > rect.bottom - edge ? 'after' : 'inside';
        const lastModule = collapsed.has(row.id) ? null :
          row.epic.modules.findLast((module) => visibleRows.some((item) => item.id === module.id));
        const last = lastModule && moduleRows(lastModule.id).at(-1);
        handleDrop(event, row, position, position === 'after' && last ? last.dataset.row : row.id);
        return;
      }
    }
    const rect = event.currentTarget.getBoundingClientRect();
    handleDrop(event, row, event.clientY >= rect.top + rect.height / 2 ? 'after' : 'before');
  }
  const collapse = (id) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  function grip(row) {
    return (
      <button
        type="button"
        className="icon-button grip"
        draggable
        aria-label="Переместить строку"
        data-tooltip="Перетащить строку"
        onDragStart={(event) => {
          if (editorId !== null) {
            event.preventDefault();
            return;
          }
          drag.current = {
            id: row.id,
            kind: row.kind,
            moduleId: row.module?.id,
          };
          event.dataTransfer.clearData();
          event.dataTransfer.setData(ROADMAP_ROW_MIME, row.id);
          event.dataTransfer.effectAllowed = 'move';
          if (row.kind !== 'epic') previewRow(event, row);
        }}
        onDragEnd={finishDrag}
        onKeyDown={(event) => {
          if (editorId !== null || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const candidates = rows.filter(
            (item) =>
              item.kind === row.kind &&
              (row.kind !== 'team' || item.module.id === row.module.id),
          );
          const after = event.key === 'ArrowDown';
          const target =
            candidates[
              candidates.findIndex((item) => item.id === row.id) +
                (after ? 1 : -1)
            ];
          if (!target) return;
          if (row.kind === 'team')
            commit((map) =>
              moveTeam(map, row.module.id, row.id, target.id, after),
            );
          else if (row.kind === 'epic')
            commit((map) => moveStage(map, row.id, target.id, after));
          else
            commit((map) =>
              moveModule(map, row.id, target.id, after ? 'after' : 'before'),
            );
        }}
      >
        <MapIcon name="tree-module-grip" />
      </button>
    );
  }

  const chart = (
    <div
      className={`chart-scroll ${print ? 'chart-print' : 'visual-map'}${editable ? ' is-editable' : ''}${emptyChart ? ' is-empty' : ''}`}
      ref={scrollRef}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDrop(null);
      }}
      onScroll={clipped ? (event) => setScrollLeft(event.currentTarget.scrollLeft) : undefined}
    >
      <div
        className={`map-grid scale-${actualScale}`}
        style={{
          '--track': `${track}px`,
          '--day-size': `${track / range.days}px`,
          '--week-offset': `${(((utcDate(range.start).getUTCDay() + 6) % 7) * track) / range.days}px`,
        }}
      >
        {!print && !emptyChart && <div className="rail-backdrop" aria-hidden="true" />}
        {(eventDays.size > 0 || emptyChart) && (
          <div className="map-event-guides" aria-hidden="true">
            {[...eventDays].map(([value, { offset }]) => (
              print ? <PrintEventLine key={value} offset={offset} /> :
                <span key={value} className="event-date-line" style={{ left: `${offset}%` }} />
            ))}
            {emptyChart && <TodayLine offset={dateOffset} />}
          </div>
        )}
        <div className="map-row chart-head">
          <div className="labels-rail columns" ref={railRef}>
            {print && <><div>Задача / команда</div><div>Срок</div><div>Дни</div><div>Статус</div></>}
          </div>
          <TimelineHeader
            preview={barPreview}
            range={range}
            date={date}
            scale={actualScale}
            width={track}
            visibleStart={leftDay}
            visibleCount={dayCount}
            eventDays={eventDays}
            onEditEvent={editable ? (event) => onEdit({ type: 'event', event }) : undefined}
            onDay={
              editable
                ? (value) => onEdit({ type: 'event', date: value })
                : undefined
            }
          />
        </div>
        {visibleRows.map((row) => {
          const { id, kind, module, period, team, epic, nested } = row;
          const isTeam = kind === 'team';
          const completed = kind === 'module' ? module.periods.filter(item => item.status === 'done').length : 0;
          const moduleDone = completed > 0 && completed === module.periods.length;
          const preview = barPreview?.id === id ? barPreview : null;
          const otherStages = kind === 'module' ? map.nodes.filter((node) =>
            node.kind === 'epic' && !node.modules.some((item) => item.id === id),
          ) : [];
          const editablePeriod = (changes) =>
            commit((map) =>
              Object.assign(findPeriod(map, module.id, id), changes),
            );
          const isDragging = Boolean(draggedModule) && draggedModule === module?.id;
          const groupEnd = isDragging && lastDraggedRow === id;
          const dnd = (event) => dropOnRow(event, row);
          return (
            <React.Fragment key={id}>
              <div
                className={`map-row chart-row row-${kind} ${nested ? 'nested' : ''} ${drop?.id === id ? 'drop-' + drop.position : ''} ${isDragging ? 'module-drag-source' : ''} ${groupEnd ? 'module-drag-end' : ''}`}
                onClick={kind === 'module' && !print ? (event) => {
                  if (!event.target.closest('button, summary, .menu-items')) collapse(id);
                } : undefined}
                data-row={id}
                data-module-row={module?.id}
                onDragOver={editable ? dnd : undefined}
                onDrop={editable ? dnd : undefined}
              >
                <div className="labels-rail columns">
                  {nested && !print && <span className="nesting-line" aria-hidden="true" />}
                  {isTeam ? (
                    <>
                      <div className="team-cell">
                        {editable && grip(row)}
                        <TeamOwner team={team} owner={period.owner} editable={editable} onSave={editablePeriod} />
                      </div>

                      <DateFields
                        period={preview || period}
                        editable={editable}
                        onChange={editablePeriod}
                        print={print}
                      />
                      {print && <div className="duration">{duration(period) || '—'}</div>}
                      {print ? (
                        <PrintStatus status={period.status} />
                      ) : (
                        <StatusCell
                          period={period}
                          editable={editable}
                          warning={needsAttention(period, date)
                            ? period.end < date ? 'Плановый срок завершился' : 'Работа по\u00a0плану еще не\u00a0начата'
                            : ''}
                          onSave={(status) =>
                            status
                              ? editablePeriod({ status })
                              : onEdit({
                                  type: 'comment',
                                  moduleId: module.id,
                                  period,
                                })
                          }
                        />
                      )}
                    </>
                  ) : (
                    <div className={moduleDone && !print ? 'section-cell module-done' : 'section-cell'}>
                      {editable && grip(row)}
                      {drop?.id === id && drop.position === 'inside' && (
                        <span className="stage-drop-hint">Внутрь раздела</span>
                      )}
                      {print ? (
                        <b>{module?.name || epic.name}</b>
                      ) : (
                        <button type="button" className="section-title module-title" aria-expanded={!collapsed.has(id)}
                          disabled={kind === 'epic' && epic.modules.some(item => item.id === editorId)}
                          onClick={() => collapse(id)}>
                          <span className="module-caret">
                            <MapIcon name={collapsed.has(id) ? 'tree-module-right' : 'tree-module-down'} />
                          </span>
                          {kind === 'epic' ? (
                            <span className="stage-copy">
                              <span>{epic.name}</span>
                              <small>{moduleCount(epic.modules.length)}</small>
                            </span>
                          ) : (
                            <span className="module-copy">
                              <span className="module-name">{module.name}</span>
                              {module.description && <small className="module-description">{formatDescription(module.description)}</small>}
                            </span>
                          )}
                        </button>
                      )}
                      {editable && kind === 'epic' && (
                        <>
                          <button className="icon-button stage-add" type="button" disabled={editorId !== null}
                            aria-label={`Добавить задачу в раздел ${epic.name}`}
                            onClick={(event) => openModuleDialog(event, { stageId: id })}>
                            <MapIcon name="roadmap-plus" />
                          </button>
                          <Menu floating className="menu-icon" label={<MapIcon name="tree-more" />} title={`Действия: ${epic.name}`}>
                            <button disabled={editorId !== null} onClick={() => onEdit({ type: 'renameEpic', epic })}>
                              Редактировать раздел
                            </button>
                            <button className="delete-action" disabled={editorId !== null} onClick={() => {
                              if (epic.modules.length) onEdit({ type: 'deleteEpic', epic });
                              else commit((draft) => removeEpic(draft, id, true));
                            }}>Удалить раздел</button>
                          </Menu>
                        </>
                      )}
                      {!print && kind === 'module' && module.periods.length > 0 && <span className="module-count"
                        aria-label={`Готово ${completed} из ${module.periods.length}`}>
                        {moduleDone ? STATUSES.done : `${completed} / ${module.periods.length}`}
                      </span>}
                      {editable && kind === 'module' && (
                        <Menu floating className="menu-icon"
                          label={<MapIcon name="tree-more" />}
                          title={`Действия: ${module.name}`}
                        >
                          <button disabled={editorId !== null} onClick={() => onEdit({ type: 'renameModule', module })}>
                            Переименовать
                          </button>
                          <button disabled={editorId !== null} onClick={(event) => openModuleDialog(event, { moduleId: id })}>
                            Редактировать команды
                          </button>
                          <button
                            disabled={editorId !== null}
                            onClick={() =>
                              commit((map) => duplicateModule(map, id))
                            }
                          >
                            Дублировать
                          </button>
                          <button disabled={editorId !== null} onClick={() => onEdit({ type: 'epic', module, stages: otherStages })}>
                            Добавить в раздел
                          </button>
                          <button className="delete-action" disabled={editorId !== null} onClick={() => onEdit({ type: 'deleteModule', module })}>
                            Удалить задачу
                          </button>
                        </Menu>
                      )}
                    </div>
                  )}
                </div>
                <div className="row-track">
                  <TodayLine offset={dateOffset} />
                  {isTeam && (
                    <PeriodBar
                      preview={preview}
                      setPreview={setBarPreview}
                      row={row}
                      range={range}
                      editable={editable}
                      onChange={editablePeriod}
                      scrollRef={scrollRef}
                    />
                  )}
                  {print && isTeam && showComments && period.comment && (
                    <aside className="print-comment">{formatDescription(period.comment)}</aside>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}
        {editable && !emptyChart && (
          <div
            className={`map-row bottom-row ${drop?.id === 'root' ? 'drop-before' : ''}`}
            onDragOver={(event) =>
              handleDrop(event, { kind: 'root', id: 'root' }, 'root')
            }
            onDrop={(event) =>
              handleDrop(event, { kind: 'root', id: 'root' }, 'root')
            }
          >
            <div className="labels-rail">
              <button className="link-button add-module" disabled={editorId !== null} onClick={(event) => openModuleDialog(event)}>
                <MapIcon name="tree-add" />
                Добавить задачу
              </button>
              <button className="link-button add-stage" disabled={editorId !== null} onClick={() => onEdit({ type: 'createEpic' })}>
                <MapIcon name="tree-add" />
                Добавить раздел
              </button>
            </div>
            <div className="row-track"><TodayLine offset={dateOffset} /></div>
          </div>
        )}
      </div>
      {moduleDialog && (
        <Dialog title={editedModule ? 'Редактировать команды' : 'Новая задача'} className="module-create-dialog" onClose={closeEditor}>
          <ModuleEditor
            module={editedModule}
            teams={map.teams}
            initial={editedModule ? editedModule.periods.map((period) => period.teamId) : map.teams.filter((team) => isPresetTeam(team.id)).map((team) => team.id)}
            onSave={(name, teams, selected, description) => saveModule(editorId, name, teams, selected, moduleDialog.stageId, description)}
            onCancel={closeEditor}
          />
        </Dialog>
      )}
    </div>
  );

  if (print) return chart;
  return (
    <div className="chart-frame">
      {chart}
      {emptyChart && editable && (
        <section className="map-empty-state" aria-labelledby="map-empty-title">
          <div className="map-empty-content">
            <div className="map-empty-illustration" aria-hidden="true">
              {map.teams.filter((team) => isPresetTeam(team.id)).map((team) => (
                <span key={team.id} data-team={team.id} style={teamColor(team)}>{team.name}</span>
              ))}
            </div>
            <h2 id="map-empty-title">С чего начнём?</h2>
            <p>Добавь первую задачу и&nbsp;задай сроки по&nbsp;командам. Или&nbsp;начни с&nbsp;крупного раздела</p>
            <div className="map-empty-actions">
              <button className="workspace-pill workspace-primary empty-map-action" type="button" onClick={(event) => openModuleDialog(event)}>
                <Icon name="plus" />
                Добавить задачу
              </button>
              <button className="workspace-pill empty-stage-action" type="button" onClick={() => onEdit({ type: 'createEpic' })}>
                <Icon name="plus" />
                Добавить раздел
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function PrintStatus({ status }) {
  return (
    <span className="status-cell" data-status={status}>
      <span className="status-label">{formatDescription(STATUSES[status])}</span>
    </span>
  );
}

function PrintEventLine({ offset }) {
  return (
    <svg className="event-date-line" aria-hidden="true" width="2" height="100%"
      style={offset == null ? undefined : { left: `${offset}%` }}>
      <line x1="1" x2="1" y1="3" y2="100%" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeDasharray="0 8" />
    </svg>
  );
}

function PrintLegend() {
  return (
    <section className="print-legend" aria-label="Легенда">
      {Object.keys(STATUSES).map(status => <PrintStatus key={status} status={status} />)}
      <span><PrintEventLine />Событие</span>
      <span><i className="today-line" />Сегодня</span>
    </section>
  );
}

function positionPrintComments(content) {
  for (const note of content.querySelectorAll('.print-comment')) {
    const track = note.parentElement;
    const bar = track.querySelector('.period-bar');
    if (!bar) {
      track.classList.remove('comment-above');
      note.style.marginLeft = '';
      continue;
    }
    const end = bar.offsetLeft + bar.offsetWidth;
    const gap = 12;
    const above = end + gap + note.offsetWidth + gap > track.clientWidth;
    track.classList.toggle('comment-above', above);
    note.style.marginLeft = above
      ? Math.max(gap, Math.min(end, track.clientWidth - gap) - note.offsetWidth) + 'px'
      : end + gap + 'px';
  }
}

function TeamFilters({ teams, selected, onSelect }) {
  return (
    <div className="team-filters" role="group" aria-label="Команды">
      {teams.length > 0 && (
        <button type="button" className="workspace-pill" aria-pressed={!selected} onClick={() => onSelect('')}>
          Все команды
        </button>
      )}
      {teams.map(({ id, name, color }) => (
        <button type="button" className="workspace-pill" key={id} data-team={id} aria-pressed={selected === id} onClick={() => onSelect(id)}>
          <span className="team-dot" style={teamColor({ color })} />
          {name}
        </button>
      ))}
    </div>
  );
}

function fitPrintSheet(sheet) {
  const content = sheet.querySelector('.print-content');
  positionPrintComments(content);
  const area = getComputedStyle(sheet);
  const height = sheet.clientHeight - parseFloat(area.paddingTop) - parseFloat(area.paddingBottom);
  content.style.transform = `scale(${Math.min(1, height / content.scrollHeight)})`;
}

function ExportForm({ map, version, teams, initialTeam, onClose }) {
  const [teamId, setTeamId] = useState(initialTeam);
  const [showComments, setShowComments] = useState(true);
  const previewRef = useRef(null);
  const sheetRef = useRef(null);

  useLayoutEffect(() => {
    const preview = previewRef.current;
    const sheet = sheetRef.current;
    function resize() {
      if (!preview.clientWidth) return;
      fitPrintSheet(sheet);
      const scale = Math.min(preview.clientWidth / sheet.offsetWidth, preview.clientHeight / sheet.offsetHeight);
      preview.style.setProperty('--preview-scale', scale);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(preview);
    resize();
    document.fonts.ready.then(resize);
    return () => observer.disconnect();
  }, [teamId, showComments]);

  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function exportPage(event) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDownloading(true);
    setError('');
    try {
      await document.fonts.ready;
      if (controller.signal.aborted) return;
      fitPrintSheet(sheetRef.current);
      const response = await fetch('/api/export-pdf', {
        method: 'POST',
        headers: { 'X-Roadmap-Export': '1' },
        body: sheetRef.current.outerHTML,
        signal: controller.signal,
      });
      if (response.status === 503) {
        setError('Для экспорта PDF нужен Google Chrome.');
        return;
      }
      if (!response.ok || response.headers.get('content-type') !== 'application/pdf') {
        throw new Error('PDF export failed');
      }
      const file = await response.blob();
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = (map.name.trim() || 'Дорожная карта').replace(/[\\/:*?"<>|]/g, '_') + '.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      onClose();
    } catch {
      if (!controller.signal.aborted) setError('Не удалось скачать PDF. Попробуй еще раз.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }

  return (
    <form onSubmit={exportPage}>
      <div className="export-settings" inert={downloading}>
        <TeamFilters teams={teams} selected={teamId} onSelect={setTeamId} />
        <label className="export-comments">
          <input type="checkbox" role="switch" className="team-switch"
            checked={showComments} onChange={event => setShowComments(event.target.checked)} />
          Показывать комментарии
        </label>
      </div>
      <div className="export-preview" ref={previewRef} aria-label="Предпросмотр PDF">
        <div className="print-sheet" ref={sheetRef} inert>
          <article className="print-content">
            <header className="print-title">
              <div>
                <span className="map-title-label">Дорожная карта</span>
                <h1>{formatDescription(map.name)}</h1>
                {version && <p>{formatDescription(version.name)} · {formatDate(version.savedAt.slice(0, 10))}</p>}
              </div>
              <PrintLegend />
            </header>
            <Chart map={map} date={today()} print teamId={teamId} showComments={showComments} />
          </article>
        </div>
      </div>
      <DialogActions onClose={onClose} busy={downloading} label="Экспортировать PDF" cancelLabel="Отменить">
        {error && <span role="alert" className="export-error">{formatDescription(error)}</span>}
      </DialogActions>
    </form>
  );
}

const DIALOG_TITLES = {
  deleteVersion: 'Удалить версию?',
  deleteProject: 'Удалить проект?',
  deleteEpic: 'Удалить раздел?',
  comment: 'Комментарий к статусу',
  createEpic: 'Создать раздел',
  renameEpic: 'Редактировать раздел',
  renameModule: 'Переименовать задачу',
  epic: 'Добавить в раздел',
  deleteModule: 'Удалить задачу?',
  version: 'Сохранить версию',
  event: 'Событие',
  export: 'Экспорт в PDF',
};

function AddToStageForm({ stages, onSubmit, onClose }) {
  const [stageId, setStageId] = useState(stages[0]?.id || 'new');
  const creating = stageId === 'new';
  return (
    <form onSubmit={onSubmit}>
      {stages.length > 0 && (
        <Menu className="stage-picker" label={creating ? 'Создать раздел' : stages.find((stage) => stage.id === stageId).name} title="Выбрать раздел">
          {stages.map((stage) => (
            <button type="button" key={stage.id} aria-current={stage.id === stageId} onClick={() => setStageId(stage.id)}>
              {stage.name}
            </button>
          ))}
          <button type="button" aria-current={creating} onClick={() => setStageId('new')}>Создать раздел</button>
        </Menu>
      )}
      <input type="hidden" name="epic" value={stageId} />
      {creating && (
        <DialogTextField label="Название раздела" name="name" required maxLength={100}
          placeholder="Введите название раздела" data-dialog-autofocus="" />
      )}
      <DialogActions onClose={onClose} label="Добавить" />
    </form>
  );
}

function Application() {
  const [initial] = useState(loadWorkspace);
  const [workspace, setWorkspace] = useState(initial.workspace);
  const [error, setError] = useState(initial.error);
  const [versionId, setVersion] = useState('');
  const [newProjectId, setNewProjectId] = useState('');
  const [scale, setScale] = useState('month');
  const [teamFilter, setTeamFilter] = useState('');
  const [goToday, setToday] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [undo, setUndo] = useState([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const project = workspace.projects.find(
    (item) => item.id === workspace.activeId,
  );
  const version = project?.versions.find((item) => item.id === versionId);
  const map = version?.map || project?.map;
  const editable = Boolean(project && !version);
  const modules = map ? modulesOf(map) : [];
  const activeTeamIds = new Set(modules.flatMap((module) => module.periods.map((period) => period.teamId)));
  const displayMap = map && { ...map, teams: displayTeams(map.teams, activeTeamIds) };
  const activeTeams = displayMap?.teams.filter((team) =>
    modules.length ? activeTeamIds.has(team.id) : isPresetTeam(team.id),
  ) || [];
  const visibleTeam = activeTeams.some(({ id }) => id === teamFilter) ? teamFilter : '';
  const availableUndo = editable && undo.at(-1)?.after === project.map ? undo.at(-1) : null;
  const close = () => setDialog(null);

  function save(next) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setWorkspace(next);
      setError('');
      return true;
    } catch {
      setError(
        'Не\u00a0удалось сохранить изменения. Проверь доступ к\u00a0хранилищу браузера.',
      );
      return false;
    }
  }

  function commit(change) {
    if (!editable) return false;
    const updated = structuredClone(project.map);
    if (change(updated) === false) return false;
    if (JSON.stringify(updated) === JSON.stringify(project.map)) return true;
    const saved = save({
      ...workspace,
      projects: workspace.projects.map((item) =>
        item.id === project.id ? { ...item, map: updated } : item,
      ),
    });
    if (saved) setUndo((history) => [
      ...(history.at(-1)?.after === project.map ? history.slice(-2) : []),
      { before: project.map, after: updated },
    ]);
    return saved;
  }

  function undoMapChange() {
    if (!availableUndo || editorOpen || dialog) return;
    const saved = save({
      ...workspace,
      projects: workspace.projects.map((item) =>
        item.id === project.id ? { ...item, map: availableUndo.before } : item,
      ),
    });
    if (saved) setUndo((history) => history.slice(0, -1));
  }

  useEffect(() => {
    function handleUndo(event) {
      if (!availableUndo || editorOpen || dialog || event.defaultPrevented ||
          event.isComposing || event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey) ||
          (event.code !== 'KeyZ' && event.key.toLowerCase() !== 'z') ||
          event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false])')) return;
      event.preventDefault();
      if (!event.repeat) undoMapChange();
    }
    document.addEventListener('keydown', handleUndo);
    return () => document.removeEventListener('keydown', handleUndo);
  });

  function select(id, projects = workspace.projects) {
    if (!save({ ...workspace, activeId: id, projects })) return false;
    setVersion('');
    setEditorOpen(false);
    setNewProjectId('');
    setScale('month');
    setTeamFilter('');
    setToday((value) => value + 1);
    return true;
  }

  function createRoadmap(name) {
    const created = createProject(name || 'Новый проект');
    if (!name) created.map.untitled = true;
    created.versions.push(snapshot(created.map, 'Версия 28.09.2026', '2026-09-28T00:00:00Z'));
    if (select(created.id, [...workspace.projects, created]) && !name) setNewProjectId(created.id);
  }

  function submitFirstProject(event) {
    event.preventDefault();
    const name = event.currentTarget.elements.projectName.value.trim();
    if (name) createRoadmap(name);
  }

  function saveComment(text) {
    return commit(map => {
      findPeriod(map, dialog.moduleId, dialog.period.id).comment = text;
    });
  }

  function submitDialog(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    for (const key of Object.keys(values)) values[key] = values[key].trim();
    let saved = false;
    switch (dialog.type) {
      case 'deleteModule':
        saved = commit((draft) => removeModule(draft, dialog.module.id));
        break;
      case 'deleteEpic':
        saved = commit((draft) => removeEpic(draft, dialog.epic.id, event.nativeEvent.submitter?.value !== 'delete'));
        break;
      case 'deleteVersion':
        saved = save({
          ...workspace,
          projects: workspace.projects.map(item => item.id === project.id
            ? { ...item, versions: item.versions.filter(entry => entry.id !== dialog.version.id) }
            : item),
        });
        if (saved) setVersion('');
        break;
      case 'deleteProject': {
        const projects = workspace.projects.filter((item) => item.id !== dialog.projectId);
        saved = select(projects[0]?.id || '', projects);
        break;
      }
      case 'comment':
        saved = saveComment(values.text);
        break;
      case 'event':
        if (!values.name) return;
        if (!values.date) {
          event.currentTarget.querySelector('.event-date-field button').click();
          return;
        }
        saved = commit((map) => {
          const index = map.events.findIndex(
            (event) => event.id === dialog.event?.id,
          );
          const event = {
            id: dialog.event?.id || uuid(),
            name: values.name,
            date: values.date,
          };
          if (index >= 0) map.events[index] = event;
          else map.events.push(event);
        });
        break;
      case 'renameModule':
        if (!values.name) return;
        saved = commit((draft) => {
          const module = findModule(draft, dialog.module.id);
          if (!module) return false;
          module.name = values.name;
          if (values.description) module.description = values.description;
          else delete module.description;
        });
        break;
      case 'createEpic':
      case 'renameEpic':
        if (!values.name) {
          const field = event.currentTarget.elements.namedItem('name');
          field.setCustomValidity('Введи название раздела.');
          field.reportValidity();
          return;
        }
        if (dialog.type === 'renameEpic') {
          if (values.name === dialog.epic.name) {
            close();
            return;
          }
          saved = commit((map) => {
            const stage = map.nodes.find((node) => node.kind === 'epic' && node.id === dialog.epic.id);
            if (!stage) return false;
            stage.name = values.name;
          });
        } else {
          saved = commit((map) => createStage(map, values.name));
        }
        break;
      case 'epic':
        if (values.epic === 'new' && !values.name) {
          const field = event.currentTarget.elements.namedItem('name');
          field.setCustomValidity('Введи название раздела.');
          field.reportValidity();
          return;
        }
        saved = commit((map) => editEpic(map, dialog.module.id, values.epic, values.name));
        break;
      case 'version':
        if (!values.name) return;
        saved = save({
          ...workspace,
          projects: workspace.projects.map((item) =>
            item.id === project.id
              ? {
                  ...item,
                  versions: [snapshot(map, values.name), ...item.versions],
                }
              : item,
          ),
        });
        break;
    }
    if (saved) close();
  }

  function localForm() {
    switch (dialog.type) {
      case 'epic':
        return <AddToStageForm stages={dialog.stages} onSubmit={submitDialog} onClose={close} />;
      case 'deleteModule':
        return (
          <form className="delete-dialog" onSubmit={submitDialog}>
            <p>Задача «{formatDescription(dialog.module.name)}» будет удалена вместе со&nbsp;сроками и&nbsp;статусами всех участвующих команд.</p>
            <DialogActions destructive onClose={close} label="Удалить задачу" />
          </form>
        );
      case 'deleteEpic':
        return (
          <form className="delete-dialog" onSubmit={submitDialog}>
            <p>Можно удалить раздел вместе со&nbsp;всеми его задачами или&nbsp;сохранить задачи на&nbsp;дорожной карте вне&nbsp;раздела. В&nbsp;этом случае сроки и&nbsp;статусы команд сохранятся.</p>
            <div className="dialog-actions stage-actions">
              <button type="button" className="dialog-cancel" onClick={close}>Отмена</button>
              <button type="submit" value="keep">Удалить только раздел</button>
              <button type="submit" className="delete-action" value="delete">Удалить раздел и задачи</button>
            </div>
          </form>
        );
      case 'deleteVersion':
        return (
          <form className="delete-dialog" onSubmit={submitDialog}>
            <p>Версия «{formatDescription(dialog.version.name)}» будет удалена без&nbsp;возможности восстановления. Рабочая карта сохранится.</p>
            <DialogActions destructive onClose={close} label="Удалить версию" />
          </form>
        );
      case 'deleteProject':
        return (
          <form className="delete-dialog" onSubmit={submitDialog}>
            <p>Проект «{formatDescription(project.map.name)}» и&nbsp;все его данные будут удалены. Восстановить проект не&nbsp;получится.</p>
            <DialogActions destructive onClose={close} label="Удалить проект" />
          </form>
        );
      case 'export':
        return <ExportForm map={displayMap} version={version} teams={activeTeams} initialTeam={visibleTeam} onClose={close} />;
    }
    return (
      <form onSubmit={submitDialog}>
        {(dialog.type === 'version' || dialog.type === 'event') && (
          <DialogTextField
            label={dialog.type === 'version' ? 'Название версии' : 'Название события'}
            placeholder={dialog.type === 'version' ? 'Введите название версии' : 'Введите название события'}
            name="name"
            data-dialog-autofocus=""
            defaultValue={dialog.event?.name}
            required
            maxLength={100}
          />
        )}
        {dialog.type === 'event' && (
          <EventDateField initial={dialog.event?.date || dialog.date || today()} />
        )}
        {dialog.type === 'comment' && (
          <DialogTextField label="Пояснение" name="text" clearable={false} data-dialog-autofocus=""
            rows={4} defaultValue={dialog.period.comment} maxLength={500} />
        )}
        {['createEpic', 'renameEpic', 'renameModule'].includes(dialog.type) && (
          <DialogTextField
            label={dialog.type === 'renameModule' ? 'Название задачи' : 'Название раздела'}
            placeholder={dialog.type === 'renameModule' ? 'Введите название задачи' : 'Введите название раздела'}
            name="name"
            required
            data-dialog-autofocus=""
            defaultValue={dialog.type === 'renameModule' ? dialog.module.name : dialog.epic?.name}
            maxLength={100}
          />
        )}
        {dialog.type === 'renameModule' && (
          <DialogTextField label="Описание" name="description" rows={3}
            defaultValue={dialog.module.description} />
        )}
        <DialogActions onClose={close} label={dialog.type === 'createEpic' ? 'Создать' : undefined}>
          {dialog.type === 'comment' && dialog.period.comment && (
            <button type="button" className="delete-action comment-delete" onClick={() => {
              if (saveComment('')) close();
            }}>Удалить комментарий</button>
          )}
          {dialog.type === 'event' && dialog.event && (
            <button type="button" className="delete-action event-delete" onClick={() => {
              if (commit(draft => {
                draft.events = draft.events.filter(item => item.id !== dialog.event.id);
              })) close();
            }}>Удалить событие</button>
          )}
        </DialogActions>
      </form>
    );
  }

  return (
    <div className="application">
      <Tooltips />
      {workspace.projects.length > 0 && <header className="topbar">
        <div className="project-nav">
          <button
            type="button"
            className="brand"
            aria-label="Открыть последний созданный проект"
            disabled={editorOpen}
            onClick={() => select(workspace.projects.at(-1).id)}
          >
            <WorkspaceIcon name="logo" size={32} />
          </button>
            <Menu
              className="project-menu"
              label={
                <>
                  <WorkspaceIcon name="project" />
                  <span>{project?.map.name || 'Проекты'}</span>
                  <WorkspaceIcon name="caret" />
                </>
              }
              title="Выбрать проект"
            >
              <div className="project-list">
                {workspace.projects.map((item) => (
                  <button
                    key={item.id}
                    aria-current={item.id === project?.id}
                    disabled={editorOpen}
                    onClick={() => select(item.id)}
                  >
                    {item.map.name}
                  </button>
                ))}
              </div>
            </Menu>
        </div>
        <div className="top-actions">
          <button className="workspace-pill workspace-primary" disabled={editorOpen} onClick={() => createRoadmap()}>
            <WorkspaceIcon name="new-project" />
            Новый проект
          </button>
          <span
            className="avatar"
            data-tooltip="Администратор"
            aria-label="Администратор"
          >
            А
          </span>
        </div>
      </header>}
      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}
      {!map ? (
        <main className="empty-workspace">
          <form className="empty-content" onSubmit={submitFirstProject}>
            <WorkspaceIcon name="logo" size={64} />
            <h1>Над&nbsp;каким проектом работаешь?</h1>
            <p id="project-intro">
              В&nbsp;Дорожке можно собрать этапы, модули и&nbsp;сроки проекта на&nbsp;одной карте.
              Для&nbsp;начала дай проекту имя.
            </p>
            <input name="projectName" aria-label="Название проекта" placeholder="Название проекта"
              aria-describedby="project-intro" required pattern=".*\S.*" maxLength={100} autoFocus />
            <button className="primary" type="submit">Создать проект</button>
          </form>
        </main>
      ) : (
        <main className="workspace">
          <header className="map-toolbar">
            <div className="map-title">
              <span className="map-title-label">Дорожная карта</span>
              <div className="title-group">
                <ProjectTitle
                  key={`${project.id}-${versionId}`}
                  name={map.untitled && !version ? '' : map.name}
                  editable={editable}
                  isNew={newProjectId === project.id}
                  onFinishNaming={() => setNewProjectId('')}
                  onSave={(name) =>
                    commit((map) => {
                      map.name = name;
                      delete map.untitled;
                    })
                  }
                />
                <VersionMenu
                  versions={project.versions}
                  current={version}
                  disabled={editorOpen}
                  onSelect={(id) => {
                    setVersion(id);
                    setEditorOpen(false);
                    setToday((value) => value + 1);
                  }}
                />
                {editable && (
                  <Menu className="project-actions menu-icon" title="Действия с проектом" label={<WorkspaceIcon name="more" />}>
                    <button onClick={() => setDialog({ type: 'version' })}>Сохранить версию</button>
                    <button className="delete-action" onClick={() => setDialog({ type: 'deleteProject', projectId: project.id })}>
                      Удалить проект
                    </button>
                  </Menu>
                )}
                {version && (
                  <Menu className="version-actions menu-icon" title="Действия с версией" label={<WorkspaceIcon name="more" />}>
                    <button className="delete-action" onClick={() => setDialog({ type: 'deleteVersion', version })}>
                      Удалить версию
                    </button>
                  </Menu>
                )}
              </div>
            </div>
            <button className="workspace-pill export-button" disabled={modules.length === 0} onClick={() => setDialog({ type: 'export' })}>
              <WorkspaceIcon name="download" />
              Экспорт в PDF
            </button>
          </header>
          <div className="dataset-toolbar">
            <TeamFilters teams={activeTeams} selected={visibleTeam} onSelect={setTeamFilter} />
            <div className="map-tools">
              <button
                type="button"
                className="workspace-pill undo-button"
                aria-label="Отменить действие"
                data-tooltip="Отменить действие"
                disabled={!availableUndo || editorOpen || Boolean(dialog)}
                onClick={undoMapChange}
              >
                <WorkspaceIcon name="undo" />
              </button>
              {editable && (
                <button className="workspace-pill event-button" onClick={() => setDialog({ type: 'event' })}>
                  <WorkspaceIcon name="calendar" />
                  Добавить событие
                </button>
              )}
              <button className="workspace-pill today-button" onClick={() => setToday((value) => value + 1)}>
                Сегодня
              </button>
              <Menu
                className="scale-menu"
                label={<><WorkspaceIcon name="scale" />{SCALES[scale]}</>}
                title={`Масштаб: ${SCALES[scale]}`}
              >
                {Object.entries(SCALES).map(([id, label]) => (
                  <button type="button" key={id} aria-current={scale === id} onClick={() => setScale(id)}>
                    {label}
                  </button>
                ))}
              </Menu>
            </div>
          </div>
          <Chart
            key={`${project.id}-${versionId}`}
            map={displayMap}
            date={today()}
            scale={scale}
            editable={editable}
            goToday={goToday}
            teamId={visibleTeam}
            onShowAllTeams={() => setTeamFilter('')}
            onEditorChange={setEditorOpen}
            onEdit={setDialog}
            commit={commit}
          />
        </main>
      )}
      {dialog && (
        <Dialog
          key={dialog.type}
          className={dialog.type === 'export' ? 'export-dialog' : ''}
          title={DIALOG_TITLES[dialog.type]}
          onClose={close}
        >
          {localForm()}
        </Dialog>
      )}
    </div>
  );
}

createRoot(document.querySelector('#app')).render(<Application />);

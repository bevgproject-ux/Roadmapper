import React, { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  STORAGE_KEY,
  STATUSES,
  bounds,
  createProject,
  createStage,
  day,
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
  Icon,
  WorkspaceIcon,
  Menu,
  ModuleEditor,
  ProjectTitle,
  StatusCell,
  VersionMenu,
  openDateRange,
} from './ui.jsx';

const timelineTokens = getComputedStyle(document.documentElement);
const dayWidth =
  parseFloat(timelineTokens.getPropertyValue('--ic-roadmap-map-day-width')) ||
  28;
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
      error: 'Не удалось прочитать данные браузера.',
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
                title="Добавить событие"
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
      {[...eventDays].map(([value, { offset }]) => (
        <span key={value} className="day-event-marker" style={{ left: `${offset}%` }} aria-hidden="true" />
      ))}
      <EventFlags eventDays={eventDays} width={width} onEdit={onEditEvent} />
    </div>
  );
}

function MapIcon({name}) {
  return <img className="map-icon" src={`/design/icons/${name}.svg`} alt="" draggable={false} />;
}

const dayCountLabel = new Intl.NumberFormat('ru', { style: 'unit', unit: 'day', unitDisplay: 'long' });

const treeTeamIcons = new Set(['design', 'development', 'analytics']);

function TeamIndicator({ team }) {
  return treeTeamIcons.has(team.id) ? (
    <img className="tree-team-indicator" src={`/design/icons/tree-${team.id}.svg`} alt="" width="32" height="16" />
  ) : (
    <span className="tree-team-indicator"><span className="team-dot" style={teamColor(team)} /></span>
  );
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

  return (
    <div className="team-text">
      {editable ? (
        <button
          ref={trigger}
          type="button"
          className="owner-button"
          aria-label={`${team.name}. ${ownerLabel}`}
          onClick={() => {
            closed.current = false;
            setEditing(true);
          }}
        >
          <span className="team-name">
            <TeamIndicator team={team} />
            <b>{team.name}</b>
          </span>
          {!editing && owner && <small title={owner}>{owner}</small>}
        </button>
      ) : (
        <>
          <span className="team-name">
            <TeamIndicator team={team} />
            <b>{team.name}</b>
          </span>
          {owner && <small>{owner}</small>}
        </>
      )}
      {editing && (
        <input
          className="team-owner-input"
          aria-label={`Имя ответственного: ${team.name}`}
          placeholder="Введите имя"
          defaultValue={owner}
          maxLength={100}
          autoFocus
          onBlur={(event) => finish(event.currentTarget, false)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              finish(event.currentTarget, event.key === 'Escape', true);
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

function PeriodBar({ row, range, editable, onChange, scrollRef }) {
  const { period, team } = row;
  const gesture = useRef(null);
  const [preview, setPreview] = useState(null);
  if (!period.start || !period.end) return null;
  const current = preview || period;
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
    setPreview(periodChange(drag.period, delta, drag.edge));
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
      title={`${team.name}: ${formatDate(current.start)} – ${formatDate(current.end)}`}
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
          ? `${formatDate(current.start)} – ${formatDate(current.end)}`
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
              <button type="button" className="event-tag" title={description} onClick={() => onEdit(first)}>
                {label}
              </button>
            ) : (
              <span className="event-tag" title={description}>{label}</span>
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
    const { left, top } = scrollRef.current.getBoundingClientRect();
    const width = railRef.current.getBoundingClientRect().width ||
      parseFloat(timelineTokens.getPropertyValue('--ic-roadmap-map-label-width'));
    setModuleDialog({
      moduleId,
      stageId,
      anchor: { '--module-dialog-left': `${left}px`, '--module-dialog-top': `${top}px`, '--module-dialog-width': `${width}px` },
    });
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

  function saveModule(id, name, teams, selected, stageId) {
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
      const owners = new Map(teams.map((team) => [team.id, team.owner?.trim() || '']));
      for (const period of updated.periods) period.owner = owners.get(period.teamId) || '';
    }, id ? 'Настройки модуля сохранены' : 'Модуль создан');
    if (!saved) return;
    closeEditor();
    if (!id) {
      onShowAllTeams();
      if (stageId && collapsed.has(stageId)) collapse(stageId);
    }
  }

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

  function previewModule(event, id) {
    const header = moduleRows(id)[0];
    const rail = header?.firstElementChild;
    if (!rail) return;
    const rect = rail.getBoundingClientRect();
    const card = document.createElement('div');
    card.className = 'visual-map module-drag-preview';
    card.setAttribute('aria-hidden', 'true');
    card.inert = true;
    card.style.width = `${rect.width}px`;
    const copy = document.createElement('div');
    copy.className = 'map-row chart-row row-module';
    copy.append(rail.cloneNode(true));
    card.append(copy);
    for (const element of card.querySelectorAll('[id]')) element.removeAttribute('id');
    document.body.append(card);
    dragPreview.current = card;
    event.dataTransfer.setDragImage(card,
      Math.max(0, Math.min(rect.width - 1, event.clientX - rect.left)),
      Math.max(0, event.clientY - rect.top));
    setDraggedModule(id);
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
      commit((map) => moveStage(map, source.id, row.id, position === 'after'), 'Этап перемещен');
    } else {
      const message = position === 'inside' ? `Модуль перенесен в этап «${row.epic.name}»` : 'Модуль перемещен';
      const moved = commit((map) => moveModule(map, source.id, row.id, position), message);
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
        title="Перетащить строку"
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
          if (row.kind === 'module') previewModule(event, row.id);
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
            commit((map) => moveStage(map, row.id, target.id, after), 'Этап перемещен');
          else
            commit((map) =>
              moveModule(map, row.id, target.id, after ? 'after' : 'before'),
            );
        }}
      >
        <MapIcon name={row.kind === 'epic' ? 'tree-stage-grip' : 'tree-module-grip'} />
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
      onScroll={
        clipped
          ? (event) => setScrollLeft(event.currentTarget.scrollLeft)
          : undefined
      }
    >
      <div
        className={`map-grid scale-${actualScale}`}
        style={{
          '--track': `${track}px`,
          '--day-size': `${track / range.days}px`,
          '--week-offset': `${(((utcDate(range.start).getUTCDay() + 6) % 7) * track) / range.days}px`,
        }}
      >
        {(eventDays.size > 0 || emptyChart) && (
          <div className="map-event-guides" aria-hidden="true">
            {[...eventDays].map(([value, { offset }]) => (
              <span key={value} className="event-date-line" style={{ left: `${offset}%` }} />
            ))}
            {emptyChart && <TodayLine offset={dateOffset} />}
          </div>
        )}
        <div className="map-row chart-head">
          <div className="labels-rail columns" ref={railRef}>
            {print && <><div>Модуль / команда</div><div>Срок</div><div>Дни</div><div>Статус</div></>}
          </div>
          <TimelineHeader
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
                data-row={id}
                data-module-row={module?.id}
                onDragOver={editable ? dnd : undefined}
                onDrop={editable ? dnd : undefined}
              >
                <div className="labels-rail columns">
                  {isTeam ? (
                    <>
                      <div className="team-cell">
                        {editable && grip(row)}
                        <TeamOwner team={team} owner={period.owner} editable={editable} onSave={editablePeriod} />
                      </div>

                      <DateFields
                        period={period}
                        editable={editable}
                        onChange={editablePeriod}
                        print={print}
                      />
                      {print && <div className="duration">{duration(period) || '—'}</div>}
                      {print ? (
                        <span>{STATUSES[period.status]}</span>
                      ) : (
                        <StatusCell
                          period={period}
                          editable={editable}
                          onEditOwner={() => scrollRef.current?.querySelector(`[data-row="${id}"] .owner-button`)?.click()}
                          warning={needsAttention(period, date)}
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
                    <div className="section-cell">
                      {editable && grip(row)}
                      {drop?.id === id && drop.position === 'inside' && (
                        <span className="stage-drop-hint">Внутрь этапа</span>
                      )}
                      {print ? (
                        <b>{module?.name || epic.name}</b>
                      ) : kind === 'epic' ? (
                        <button className="section-title" aria-expanded={!collapsed.has(id)}
                          disabled={epic.modules.some((item) => item.id === editorId)} onClick={() => collapse(id)}>
                          <span>{epic.name}</span>
                        </button>
                      ) : (
                        <div className="module-title">
                          <button className="section-title" aria-label="Строки команд" aria-expanded={!collapsed.has(id)} onClick={() => collapse(id)}>
                            <MapIcon name={collapsed.has(id) ? 'tree-module-right' : 'tree-module-down'} />
                          </button>
                          <button className="module-name-button" aria-expanded={!collapsed.has(id)} onClick={() => collapse(id)}>
                            {module.name}
                          </button>
                          {editable && (
                            <button className="icon-button module-rename" aria-label={`Переименовать модуль «${module.name}»`}
                              onClick={() => onEdit({ type: 'renameModule', module })}>
                              <MapIcon name="edit" />
                            </button>
                          )}
                        </div>
                      )}
                      {editable && kind === 'epic' && (
                        <>
                          <button className="icon-button stage-add" type="button" disabled={editorId !== null}
                            aria-label={`Добавить модуль в этап ${epic.name}`}
                            onClick={(event) => openModuleDialog(event, { stageId: id })}>
                            <MapIcon name="tree-stage-add" />
                          </button>
                          <Menu floating label={<MapIcon name="tree-stage-more" />} title={`Действия: ${epic.name}`}>
                            <button disabled={editorId !== null} onClick={() => onEdit({ type: 'renameEpic', epic })}>
                              Переименовать этап
                            </button>
                            <button disabled={editorId !== null} onClick={() => {
                              if (epic.modules.length) onEdit({ type: 'deleteEpic', epic });
                              else commit((draft) => removeEpic(draft, id, true));
                            }}>Удалить этап</button>
                          </Menu>
                        </>
                      )}
                      {!print && kind === 'module' && module.periods.length > 0 && <span className="module-count"
                        aria-label={`Готово ${module.periods.filter(period=>period.status === 'done').length} из ${module.periods.length}`}>
                        {module.periods.every(period=>period.status === 'done') ? <MapIcon name="checks"/> :
                          `${module.periods.filter(period=>period.status === 'done').length} / ${module.periods.length}`}
                      </span>}
                      {editable && kind === 'module' && (
                        <Menu floating
                          label={<MapIcon name="tree-more" />}
                          title={`Действия: ${module.name}`}
                        >
                          <button disabled={editorId !== null} onClick={(event) => openModuleDialog(event, { moduleId: id })}>
                            Редактировать модуль
                          </button>
                          <button
                            disabled={editorId !== null}
                            onClick={() =>
                              commit((map) => duplicateModule(map, id), 'Модуль продублирован')
                            }
                          >
                            Дублировать
                          </button>
                          <button disabled={editorId !== null} onClick={() => onEdit({ type: 'createEpic', module })}>
                            Создать этап
                          </button>
                          {otherStages.length > 0 && (
                            <button disabled={editorId !== null} onClick={() => onEdit({ type: 'epic', module, stages: otherStages })}>
                              Переместить в этап
                            </button>
                          )}
                          {nested && (
                            <button
                              disabled={editorId !== null}
                              onClick={() =>
                                commit((map) => editEpic(map, id, '', ''), 'Модуль перенесен в карту')
                              }
                            >
                              Вынести из этапа
                            </button>
                          )}
                        </Menu>
                      )}
                    </div>
                  )}
                </div>
                <div className="row-track">
                  <TodayLine offset={dateOffset} />
                  {isTeam && (
                    <PeriodBar
                      row={row}
                      range={range}
                      editable={editable}
                      onChange={editablePeriod}
                      scrollRef={scrollRef}
                    />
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
                Новый модуль
              </button>
            </div>
            <div className="row-track"><TodayLine offset={dateOffset} /></div>
          </div>
        )}
      </div>
      {moduleDialog && (
        <Dialog title={editedModule ? 'Редактировать модуль' : 'Новый модуль'} className="module-create-dialog" style={moduleDialog.anchor} onClose={closeEditor}>
          <ModuleEditor
            module={editedModule}
            teams={map.teams}
            initial={editedModule ? editedModule.periods.map((period) => period.teamId) : map.teams.filter((team) => isPresetTeam(team.id)).map((team) => team.id)}
            onSave={(name, teams, selected) => saveModule(editorId, name, teams, selected, moduleDialog.stageId)}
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
                <span key={team.id} data-team={team.id}>{team.name}</span>
              ))}
            </div>
            <h2 id="map-empty-title">С чего начнем?</h2>
            <p>Добавь первый модуль или крупный этап. Команды можно выбрать позже</p>
            <div className="map-empty-actions">
              <button className="workspace-pill workspace-primary empty-map-action" type="button" onClick={(event) => openModuleDialog(event)}>
                <Icon name="plus" />
                Добавить модуль
              </button>
              <button className="workspace-pill empty-stage-action" type="button" onClick={() => onEdit({ type: 'createEpic' })}>
                Добавить этап
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

const printElement = document.querySelector('#print-root');
const printRoot = createRoot(printElement);

async function exportMap(map, version, included) {
  const comments = modulesOf(map).flatMap((module) =>
    included.has(module.id)
      ? module.periods
          .filter((period) => period.comment)
          .map((period) => ({
            period,
            module,
            team: map.teams.find((team) => team.id === period.teamId),
          }))
      : [],
  );
  flushSync(() =>
    printRoot.render(
      <div className="print-sheet">
        <article className="print-content">
          <header className="print-title">
            <h1>{map.name}</h1>
            {version && (
              <p>
                {version.name} · {formatDate(version.savedAt.slice(0, 10))}
              </p>
            )}
          </header>
          <Chart map={map} date={today()} print />
          {comments.length > 0 && (
            <section className="print-callouts" aria-label="Комментарии">
              {comments.map(({ period, module, team }) => (
                <aside key={period.id} style={teamColor(team)}>
                  <b>
                    {team.name} <small>· {module.name}</small>
                  </b>
                  <span>{period.comment}</span>
                </aside>
              ))}
            </section>
          )}
        </article>
      </div>,
    ),
  );
  printElement.classList.add('measuring');
  await document.fonts.ready;
  const content = printElement.querySelector('.print-content');
  const sheet = printElement.querySelector('.print-sheet');
  const area = getComputedStyle(sheet);
  const height =
    sheet.clientHeight -
    parseFloat(area.paddingTop) -
    parseFloat(area.paddingBottom);
  content.style.transform = `scale(${Math.min(1, height / content.scrollHeight)})`;
  printElement.classList.remove('measuring');
  window.print();
}

function ExportForm({ map, version, onClose }) {
  const commentModules = modulesOf(map).filter((module) =>
    module.periods.some((period) => period.comment),
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const picked = new Set(
          new FormData(event.currentTarget).getAll('comments'),
        );
        onClose();
        exportMap(map, version, picked);
      }}
    >
      {commentModules.length ? (
        <fieldset>
          <legend>Включить пояснения</legend>
          {commentModules.map((module) => (
            <label className="check" key={module.id}>
              <input
                type="checkbox"
                name="comments"
                value={module.id}
                defaultChecked
              />
              {module.name}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="muted">В этой карте нет комментариев.</p>
      )}
      <DialogActions onClose={onClose} label="Экспортировать" />
    </form>
  );
}

const DIALOG_TITLES = {
  deleteProject: 'Удалить проект?',
  deleteEpic: 'Удалить этап?',
  comment: 'Комментарий к статусу',
  createEpic: 'Создать этап',
  renameEpic: 'Переименовать этап',
  renameModule: 'Переименовать модуль',
  epic: 'Переместить в этап',
  version: 'Сохранить версию',
  event: 'Событие',
  export: 'Экспорт PDF',
};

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
  const [undo, setUndo] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const project = workspace.projects.find(
    (item) => item.id === workspace.activeId,
  );
  const version = project?.versions.find((item) => item.id === versionId);
  const map = version?.map || project?.map;
  const editable = Boolean(project && !version);
  const modules = map ? modulesOf(map) : [];
  const activeTeamIds = new Set(modules.flatMap((module) => module.periods.map((period) => period.teamId)));
  const activeTeams = map?.teams.filter((team) =>
    modules.length ? activeTeamIds.has(team.id) : isPresetTeam(team.id),
  ) || [];
  const visibleTeam = activeTeams.some(({ id }) => id === teamFilter) ? teamFilter : '';
  const availableUndo = editable && undo?.after === project.map ? undo : null;
  const close = () => setDialog(null);

  function save(next) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setWorkspace(next);
      setError('');
      return true;
    } catch {
      setError(
        'Не удалось сохранить изменения. Проверь доступ к хранилищу браузера.',
      );
      return false;
    }
  }

  function commit(change, undoLabel) {
    if (!editable) return false;
    const updated = structuredClone(project.map);
    if (change(updated) === false) return false;
    const saved = save({
      ...workspace,
      projects: workspace.projects.map((item) =>
        item.id === project.id ? { ...item, map: updated } : item,
      ),
    });
    if (saved) setUndo(undoLabel ? { before: project.map, after: updated, label: undoLabel } : null);
    return saved;
  }

  function undoModuleChange() {
    if (!availableUndo) return;
    const saved = save({
      ...workspace,
      projects: workspace.projects.map((item) =>
        item.id === project.id ? { ...item, map: availableUndo.before } : item,
      ),
    });
    if (saved) setUndo(null);
  }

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

  function createRoadmap() {
    const created = createProject('Новый проект');
    created.map.untitled = true;
    created.versions.push(snapshot(created.map, 'Версия 28.09.2026', '2026-09-28T00:00:00Z'));
    if (select(created.id, [...workspace.projects, created])) setNewProjectId(created.id);
  }

  function submitDialog(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    for (const key of Object.keys(values)) values[key] = values[key].trim();
    let saved = false;
    switch (dialog.type) {
      case 'deleteEpic':
        saved = commit((draft) => removeEpic(draft, dialog.epic.id, event.nativeEvent.submitter?.value !== 'delete'));
        break;
      case 'deleteProject': {
        const projects = workspace.projects.filter((item) => item.id !== dialog.projectId);
        saved = select(projects[0]?.id || '', projects);
        break;
      }
      case 'comment':
        saved = commit((map) => {
          findPeriod(map, dialog.moduleId, dialog.period.id)[dialog.type] =
            values.text;
        });
        break;
      case 'event':
        if (!values.name || !values.date) return;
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
        if (values.name === dialog.module.name) {
          close();
          return;
        }
        saved = commit((draft) => {
          const module = findModule(draft, dialog.module.id);
          if (!module) return false;
          module.name = values.name;
        }, 'Модуль переименован');
        break;
      case 'createEpic':
      case 'renameEpic':
        if (!values.name) {
          const field = event.currentTarget.elements.namedItem('name');
          field.setCustomValidity('Введи название этапа.');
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
          }, 'Этап переименован');
        } else {
          saved = commit((map) => dialog.module
            ? editEpic(map, dialog.module.id, 'new', values.name)
            : createStage(map, values.name), 'Этап создан');
        }
        break;
      case 'epic':
        if (!values.epic) return;
        saved = commit((map) => editEpic(map, dialog.module.id, values.epic));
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
      case 'deleteEpic':
        return (
          <form onSubmit={submitDialog}>
            <p>Что сделать с модулями этапа «{dialog.epic.name}»?</p>
            <div className="dialog-actions stage-actions">
              <button type="button" onClick={close}>Отмена</button>
              <button type="submit" value="keep">Перенести модули в карту</button>
              <button type="submit" className="primary" value="delete">Удалить вместе с модулями</button>
            </div>
          </form>
        );
      case 'deleteProject':
        return (
          <form onSubmit={submitDialog}>
            <p>Удалить «{project.map.name}»? Данные проекта и все его версии будут удалены без возможности восстановления.</p>
            <DialogActions onClose={close} label="Удалить проект" />
          </form>
        );
      case 'export':
        return <ExportForm map={map} version={version} onClose={close} />;
    }
    return (
      <form onSubmit={submitDialog}>
        {(dialog.type === 'version' || dialog.type === 'event') && (
          <label>
            {dialog.type === 'version' ? 'Название версии' : 'Название события'}
            <input
              name="name"
              autoFocus
              defaultValue={dialog.event?.name}
              required
              maxLength={100}
            />
          </label>
        )}
        {dialog.type === 'event' && (
          <label>
            Дата
            <input
              type="date"
              name="date"
              required
              defaultValue={dialog.event?.date || dialog.date || today()}
            />
          </label>
        )}
        {dialog.type === 'comment' && (
          <label>
            Пояснение
            <textarea
              name="text"
              autoFocus
              rows={4}
              defaultValue={dialog.period.comment}
              maxLength={500}
            />
          </label>
        )}
        {['createEpic', 'renameEpic', 'renameModule'].includes(dialog.type) && (
          <label>
            {dialog.type === 'renameModule' ? 'Название модуля' : 'Название этапа'}
            <input
              name="name"
              required
              data-dialog-autofocus=""
              defaultValue={dialog.type === 'renameModule' ? dialog.module.name : dialog.epic?.name}
              maxLength={100}
              onInput={(event) => event.currentTarget.setCustomValidity('')}
            />
          </label>
        )}
        {dialog.type === 'epic' && (
          <label>
            Этап
            <select name="epic" required data-dialog-autofocus="">
              {dialog.stages.map((stage) => (
                <option value={stage.id} key={stage.id}>{stage.name}</option>
              ))}
            </select>
          </label>
        )}
        <DialogActions onClose={close} label={dialog.type === 'createEpic' ? 'Создать' : dialog.type === 'epic' ? 'Переместить' : undefined} />
      </form>
    );
  }

  return (
    <div className="application">
      <header className="topbar">
        <div className="project-nav">
          <span className="brand">
            <WorkspaceIcon name="logo" size={32} />
          </span>
          {workspace.projects.length > 0 && (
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
            </Menu>
          )}
        </div>
        <div className="top-actions">
          <button className="workspace-pill workspace-primary" disabled={editorOpen} onClick={createRoadmap}>
            <WorkspaceIcon name="new-project" />
            Новый проект
          </button>
          <span
            className="avatar"
            title="Администратор"
            aria-label="Администратор"
          >
            А
          </span>
        </div>
      </header>
      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}
      {!map ? (
        <main className="empty-workspace">
          <div className="empty-content">
            <span className="empty-icon">
              <Icon name="logo" />
            </span>
            <h1>Дорожные карты</h1>
            <p>
              Создай проект, чтобы собрать модули, команды и сроки на одной
              карте.
            </p>
            <button
              className="primary"
              onClick={createRoadmap}
            >
              <Icon name="plus" />
              Создать дорожку
            </button>
          </div>
        </main>
      ) : (
        <main className="workspace">
          <header className="map-toolbar">
            <div className="title-group">
              <ProjectTitle
                key={`${project.id}-${versionId}`}
                name={map.untitled && !version ? '' : map.name}
                editable={editable}
                isNew={newProjectId === project.id}
                onFinishNaming={() => setNewProjectId('')}
                onSaveVersion={() => setDialog({ type: 'version' })}
                onDelete={() => setDialog({ type: 'deleteProject', projectId: project.id })}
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
            </div>
            <button className="workspace-pill export-button" disabled={modules.length === 0} onClick={() => setDialog({ type: 'export' })}>
              <WorkspaceIcon name="download" />
              Экспорт в PDF
            </button>
          </header>
          <div className="dataset-toolbar">
            <div className="team-filters" role="group" aria-label="Команды">
              {activeTeams.length > 0 && (
                <button className="workspace-pill" aria-pressed={!visibleTeam} onClick={() => setTeamFilter('')}>
                  Все команды
                </button>
              )}
              {activeTeams.map(({ id, name }) => (
                <button className="workspace-pill" key={id} data-team={id} aria-pressed={visibleTeam === id} onClick={() => setTeamFilter(id)}>
                  <WorkspaceIcon name="team" size={12} />
                  {name}
                </button>
              ))}
            </div>
            <div className="map-tools">
              {availableUndo && (
                <div className="module-undo">
                  <span role="status">{availableUndo.label}</span>
                  <button className="workspace-pill" disabled={editorOpen} onClick={undoModuleChange}>Отменить последнее изменение</button>
                </div>
              )}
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
            map={map}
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

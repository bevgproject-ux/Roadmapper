import React, { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  STORAGE_KEY,
  STATUSES,
  bounds,
  createProject,
  day,
  duplicateModule,
  duration,
  editEpic,
  findPeriod,
  formatDate,
  iso,
  modulesOf,
  moveModule,
  moveTeam,
  needsAttention,
  periodChange,
  preferredTeams,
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
  Menu,
  ModuleForm,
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
                  {point.getUTCDate()}
                </b>
              </>
            );
            return onDay ? (
              <button
                type="button"
                className={className}
                key={value}
                style={style}
                aria-label={`Добавить событие ${formatDate(value)}`}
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
    </div>
  );
}

function MapIcon({name}) {
  return <img className="map-icon" src={`/design/icons/${name}.svg`} alt="" />;
}

function DateFields({ period, editable, onChange }) {
  const label = [formatDate(period.start), formatDate(period.end)]
    .filter(Boolean)
    .join(' – ');
  const pressedOpen = useRef(false);
  if (!editable) return <span className="dates-print">{label || '—'}</span>;
  return (
    <div className="date-fields">
      <button
        type="button"
        className="range-trigger"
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
      </button>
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

function EventTrack({ events, range, onEdit }) {
  if (!events.length) return null;
  const lanes = [];
  const visible = events
    .filter((event) => event.date >= range.start && event.date <= range.end)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((event) => {
      const position =
        ((day(event.date) - day(range.start) + 0.5) / range.days) * 100;
      const lane = lanes.findIndex((last) => position - last >= 20);
      const index = lane < 0 ? lanes.length : lane;
      lanes[index] = position;
      return { ...event, position, index };
    });
  if (!visible.length) return null;
  return (
    <div className="map-row event-row">
      <div className="labels-rail event-heading">События</div>
      <div className="event-track" style={{ height: 12 + lanes.length * 28 }}>
        {visible.map((event) => {
          const style = {
            left: `${event.position}%`,
            top: 6 + event.index * 28,
          };
          const className = `event-tag ${event.position > 78 ? 'align-end' : ''}`;
          const label = (
            <>
              <Icon name="calendar" />
              <span>{event.name}</span>
            </>
          );
          return onEdit ? (
            <button
              type="button"
              key={event.id}
              className={className}
              style={style}
              title={`${event.name} · ${formatDate(event.date)}`}
              onClick={() => onEdit(event)}
            >
              {label}
            </button>
          ) : (
            <span key={event.id} className={className} style={style}>
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Chart({
  map,
  date,
  scale,
  editable,
  onEdit,
  commit,
  goToday,
  print = false,
}) {
  const range = bounds(map, date, print);
  const [collapsed, setCollapsed] = useState(new Set());
  const [drop, setDrop] = useState(null);
  const drag = useRef(null);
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

  function handleDrop(event, row, position) {
    const source = drag.current;
    const valid =
      source &&
      source.id !== row.id &&
      (source.kind === 'team'
        ? row.kind === 'team' && source.moduleId === row.module.id
        : row.kind !== 'team');
    if (!valid) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (event.type === 'dragover') {
      if (drop?.id !== row.id || drop.position !== position)
        setDrop({ id: row.id, position });
      return;
    }
    if (source.kind === 'team') {
      commit((map) =>
        moveTeam(map, row.module.id, source.id, row.id, position === 'after'),
      );
    } else commit((map) => moveModule(map, source.id, row.id, position));
    drag.current = null;
    setDrop(null);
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
          drag.current = {
            id: row.id,
            kind: row.kind,
            moduleId: row.module?.id,
          };
          event.dataTransfer.setData('text/plain', row.id);
          event.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          drag.current = null;
          setDrop(null);
        }}
        onKeyDown={(event) => {
          if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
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
          else
            commit((map) =>
              moveModule(map, row.id, target.id, after ? 'after' : 'before'),
            );
        }}
      >
        <Icon name="grip" />
      </button>
    );
  }

  return (
    <div
      className={`chart-scroll ${print ? 'chart-print' : 'visual-map'}`}
      ref={scrollRef}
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
          '--timeline-viewport': `${available}px`,
          '--day-size': `${track / range.days}px`,
          '--week-offset': `${(((utcDate(range.start).getUTCDay() + 6) % 7) * track) / range.days}px`,
        }}
      >
        <div className="map-row chart-head">
          <div className="labels-rail columns" ref={railRef}>
            <div className="first-heading">
              Модуль / команда
              {editable && (
                <button
                  className="icon-button add-module"
                  onClick={() => onEdit({ type: 'module' })}
                  aria-label="Добавить модуль"
                  title="Добавить модуль"
                >
                  <MapIcon name="roadmap-plus" />
                </button>
              )}
            </div>
            <div>Срок</div>
            <div>Дни</div>
            <div>Статус</div>
          </div>
          <TimelineHeader
            range={range}
            date={date}
            scale={actualScale}
            width={track}
            visibleStart={leftDay}
            visibleCount={dayCount}
            onDay={
              editable
                ? (value) => onEdit({ type: 'event', date: value })
                : undefined
            }
          />
        </div>
        <EventTrack
          events={map.events}
          range={range}
          onEdit={
            editable ? (event) => onEdit({ type: 'event', event }) : undefined
          }
        />
        {rows.map((row) => {
          const { id, kind, module, period, team, epic, nested } = row;
          const isTeam = kind === 'team';
          const editablePeriod = (changes) =>
            commit((map) =>
              Object.assign(findPeriod(map, module.id, id), changes),
            );
          const dnd = (event) => {
            const position =
              kind === 'epic'
                ? 'inside'
                : event.clientY >=
                    event.currentTarget.getBoundingClientRect().top +
                      event.currentTarget.offsetHeight / 2
                  ? 'after'
                  : 'before';
            handleDrop(event, row, position);
          };
          return (
            <div
              key={id}
              className={`map-row chart-row row-${kind} ${nested ? 'nested' : ''} ${drop?.id === id ? 'drop-' + drop.position : ''}`}
              data-row={id}
              onDragOver={editable ? dnd : undefined}
              onDrop={editable ? dnd : undefined}
            >
              <div className="labels-rail columns">
                {isTeam ? (
                  <>
                    <div className="team-cell">
                      {editable && grip(row)}
                      <span className="team-dot" style={teamColor(team)} />
                      <div className="team-text">
                        <b>{team.name}</b>
                        {period.owner && <small>{period.owner}</small>}
                      </div>
                      {editable && (
                        <button
                          className="icon-button owner-button"
                          aria-label={`Ответственный: ${team.name}`}
                          title="Ответственный"
                          onClick={() =>
                            onEdit({
                              type: 'owner',
                              moduleId: module.id,
                              period,
                            })
                          }
                        >
                          <Icon name="edit" />
                        </button>
                      )}
                    </div>
                    <DateFields
                      period={period}
                      editable={editable}
                      onChange={editablePeriod}
                    />
                    <div className="duration">{duration(period) || '—'}</div>
                    {print ? (
                      <span>{STATUSES[period.status]}</span>
                    ) : (
                      <StatusCell
                        period={period}
                        editable={editable}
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
                    {editable && kind === 'module' && grip(row)}
                    {!print ? (
                      <button
                        className="section-title"
                        aria-expanded={!collapsed.has(id)}
                        onClick={() => collapse(id)}
                      >
                        {kind === 'epic' ? <MapIcon name="roadmap-lightning-inverse"/> :
                          <MapIcon name={collapsed.has(id) ? 'roadmap-caret-right' : 'roadmap-caret-down'}/>}
                        <span>{module?.name || epic.name}</span>
                      </button>
                    ) : (
                      <b>{module?.name || epic.name}</b>
                    )}
                    {!print && kind === 'module' && module.periods.length > 0 && <span className="module-count"
                      aria-label={`Готово ${module.periods.filter(period=>period.status === 'done').length} из ${module.periods.length}`}>
                      {module.periods.every(period=>period.status === 'done') ? <MapIcon name="checks"/> :
                        `${module.periods.filter(period=>period.status === 'done').length}/${module.periods.length}`}
                    </span>}
                    {editable && kind === 'module' && (
                      <Menu floating
                        label={<MapIcon name="roadmap-more"/>}
                        title={`Действия: ${module.name}`}
                      >
                        <button
                          onClick={() => onEdit({ type: 'module', module })}
                        >
                          Настроить модуль
                        </button>
                        <button
                          onClick={() =>
                            commit((map) => duplicateModule(map, id))
                          }
                        >
                          Дублировать
                        </button>
                        <button
                          onClick={() => onEdit({ type: 'epic', module })}
                        >
                          Переместить в эпик
                        </button>
                        {nested && (
                          <button
                            onClick={() =>
                              commit((map) => editEpic(map, id, '', ''))
                            }
                          >
                            Вынести из эпика
                          </button>
                        )}
                      </Menu>
                    )}
                  </div>
                )}
              </div>
              <div className="row-track">
                {dateOffset !== null && (
                  <span
                    className="today-line"
                    style={{ left: `${dateOffset * 100}%` }}
                  />
                )}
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
          );
        })}
        {editable && (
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
              <button
                className="link-button"
                onClick={() => onEdit({ type: 'module' })}
              >
                <Icon name="plus" />
                Добавить модуль
              </button>
            </div>
            <div className="row-track" />
          </div>
        )}
      </div>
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
  project: 'Создать проект',
  module: 'Модуль',
  owner: 'Ответственный',
  comment: 'Комментарий к статусу',
  epic: 'Переместить в эпик',
  version: 'Сохранить версию',
  event: 'Событие',
  export: 'Экспорт PDF',
};

function Application() {
  const [initial] = useState(loadWorkspace);
  const [workspace, setWorkspace] = useState(initial.workspace);
  const [error, setError] = useState(initial.error);
  const [versionId, setVersion] = useState('');
  const [scale, setScale] = useState('month');
  const [goToday, setToday] = useState(0);
  const [dialog, setDialog] = useState(null);
  const project = workspace.projects.find(
    (item) => item.id === workspace.activeId,
  );
  const version = project?.versions.find((item) => item.id === versionId);
  const map = version?.map || project?.map;
  const editable = Boolean(project && !version);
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

  function commit(change) {
    if (!editable) return false;
    const updated = structuredClone(project.map);
    if (change(updated) === false) return false;
    return save({
      ...workspace,
      projects: workspace.projects.map((item) =>
        item.id === project.id ? { ...item, map: updated } : item,
      ),
    });
  }

  function select(id, created) {
    const next = {
      ...workspace,
      activeId: id,
      projects: created ? [...workspace.projects, created] : workspace.projects,
    };
    if (!save(next)) return false;
    setVersion('');
    setScale('month');
    setToday((value) => value + 1);
    return true;
  }

  function submitDialog(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    for (const key of Object.keys(values)) values[key] = values[key].trim();
    let saved = false;
    switch (dialog.type) {
      case 'project': {
        if (!values.name) return;
        const created = createProject(values.name);
        saved = select(created.id, created);
        break;
      }
      case 'owner':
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
      case 'epic':
        if (values.epic === 'new' && !values.name) {
          const field = event.currentTarget.elements.namedItem('name');
          field.setCustomValidity('Введи название эпика.');
          field.reportValidity();
          return;
        }
        saved = commit((map) =>
          editEpic(map, dialog.module.id, values.epic, values.name),
        );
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
      case 'module':
        return (
          <ModuleForm
            map={map}
            module={dialog.module}
            onClose={close}
            initial={
              dialog.module
                ? dialog.module.periods.map((period) => period.teamId)
                : preferredTeams(map)
            }
            onSave={(name, ids, extra) => {
              if (
                commit((map) =>
                  updateModule(map, dialog.module?.id, name, ids, extra),
                )
              )
                close();
            }}
          />
        );
      case 'export':
        return <ExportForm map={map} version={version} onClose={close} />;
    }
    return (
      <form onSubmit={submitDialog}>
        {(dialog.type === 'project' ||
          dialog.type === 'version' ||
          dialog.type === 'event') && (
          <label>
            {dialog.type === 'project'
              ? 'Название проекта'
              : dialog.type === 'version'
                ? 'Название версии'
                : 'Название события'}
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
        {dialog.type === 'owner' && (
          <label>
            Имя ответственного
            <input
              name="text"
              autoFocus
              defaultValue={dialog.period.owner}
              maxLength={100}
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
        {dialog.type === 'epic' && (
          <>
            <label>
              Эпик
              <select
                name="epic"
                defaultValue="new"
                onChange={(event) => {
                  const name =
                    event.currentTarget.form.elements.namedItem('name');
                  name.disabled = event.target.value !== 'new';
                  name.setCustomValidity('');
                }}
              >
                <option value="new">Новый эпик</option>
                {map.nodes
                  .filter(
                    (node) =>
                      node.kind === 'epic' &&
                      !node.modules.some(
                        (module) => module.id === dialog.module.id,
                      ),
                  )
                  .map((node) => (
                    <option value={node.id} key={node.id}>
                      {node.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Название нового эпика
              <input
                name="name"
                maxLength={100}
                onInput={(event) => event.currentTarget.setCustomValidity('')}
              />
            </label>
          </>
        )}
        <DialogActions
          onClose={close}
          label={dialog.type === 'project' ? 'Создать' : undefined}
        />
      </form>
    );
  }

  return (
    <div className="application">
      <header className="topbar">
        <div className="project-nav">
          <span className="brand">
            <Icon name="logo" />
            <b>Roadmapper</b>
          </span>
          {workspace.projects.length > 0 && (
            <Menu
              className="project-menu"
              label={
                <>
                  {project?.map.name || 'Проекты'}
                  <Icon name="chevron" />
                </>
              }
              title="Выбрать проект"
            >
              {workspace.projects.map((item) => (
                <button
                  key={item.id}
                  aria-current={item.id === project?.id}
                  onClick={() => select(item.id)}
                >
                  {item.map.name}
                </button>
              ))}
            </Menu>
          )}
        </div>
        <div className="top-actions">
          <button
            className="primary"
            onClick={() => setDialog({ type: 'project' })}
          >
            <Icon name="plus" />
            Создать проект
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
              onClick={() => setDialog({ type: 'project' })}
            >
              <Icon name="plus" />
              Создать проект
            </button>
          </div>
        </main>
      ) : (
        <main className="workspace">
          <header className="map-toolbar">
            <div className="title-group">
              <ProjectTitle
                key={`${project.id}-${versionId}`}
                name={map.name}
                editable={editable}
                onSave={(name) =>
                  commit((map) => {
                    map.name = name;
                  })
                }
              />
              <VersionMenu
                versions={project.versions}
                current={versionId}
                onSelect={(id) => {
                  setVersion(id);
                  setToday((value) => value + 1);
                }}
              />
              {version && (
                <span
                  className="version-badge"
                  title={formatDate(version.savedAt.slice(0, 10))}
                >
                  {version.name}
                </span>
              )}
            </div>
            <div className="map-tools">
              <div className="segmented" role="group" aria-label="Масштаб">
                {Object.entries(SCALES).map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={scale === id}
                    onClick={() => setScale(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button onClick={() => setToday((value) => value + 1)}>
                Сегодня
              </button>
              {editable && (
                <>
                  <button onClick={() => setDialog({ type: 'event' })}>
                    <Icon name="calendar" />
                    Добавить событие
                  </button>
                  <button onClick={() => setDialog({ type: 'version' })}>
                    Сохранить версию
                  </button>
                </>
              )}
              <button onClick={() => setDialog({ type: 'export' })}>
                <Icon name="export" />
                Экспорт PDF
              </button>
            </div>
          </header>
          <Chart
            key={`${project.id}-${versionId}`}
            map={map}
            date={today()}
            scale={scale}
            editable={editable}
            goToday={goToday}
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

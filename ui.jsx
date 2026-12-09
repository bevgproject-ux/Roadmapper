import React, { useLayoutEffect, useRef, useState } from 'react';
import { formatDate, STATUSES, today } from './model.js';

const ICONS = {
  logo: 'M4 5h16M4 12h16M4 19h16M7 3v4m9 3v4m-5 3v4',
  plus: 'M12 5v14M5 12h14',
  chevron: 'm6 9 6 6 6-6',
  branch:
    'M7 7v10m0-2c0-6 10-2 10-8M7 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM7 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  comment: 'M4 5h16v11H9l-5 4V5Z',
  calendar: 'M4 6h16v14H4zM8 3v6m8-6v6M4 11h16',
  close: 'm6 6 12 12M18 6 6 18',
  edit: 'm4 16 11-11 4 4L8 20H4zm9-9 4 4',
};

export function Icon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'grip' || name === 'more' ? 3 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Menu({ label, children, className = '', title, floating = false }) {
  const ref = useRef(null);
  const popupRef = useRef(null);
  const stopPositioning = useRef(null);
  useLayoutEffect(() => () => stopPositioning.current?.(), []);
  return (
    <details
      ref={ref}
      className={`menu ${floating ? 'floating-menu' : ''} ${className}`}
      onToggle={floating ? event => {
        const popup = popupRef.current;
        stopPositioning.current?.();
        if (event.currentTarget.open) {
          if (!popup.matches(':popover-open')) popup.showPopover();
          stopPositioning.current = trackPopoverPosition(popup,ref.current.querySelector('summary'),true);
        } else if (popup.matches(':popover-open')) popup.hidePopover();
      } : undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          ref.current.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          ref.current.open = false;
          ref.current.querySelector('summary').focus();
        }
      }}
    >
      <summary aria-label={title} title={title}>
        {label}
      </summary>
      <div
        className="menu-items"
        ref={popupRef}
        popover={floating ? 'manual' : undefined}
        onClick={(event) => {
          if (event.target.closest('button')) ref.current.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" aria-label="Закрыть" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function DialogActions({ onClose, label = 'Сохранить' }) {
  return (
    <footer className="dialog-actions">
      <button type="button" onClick={onClose}>
        Отмена
      </button>
      <button className="primary" type="submit">
        {label}
      </button>
    </footer>
  );
}

export function ModuleForm({ map, module, initial, onSave, onClose }) {
  const [picked, setPicked] = useState(initial);
  const [extra, setExtra] = useState([]);
  const [name, setName] = useState('');
  function addTeam() {
    const value = name.trim();
    if (!value) return;
    if (
      !extra.some(
        (item) =>
          item.toLocaleLowerCase('ru') === value.toLocaleLowerCase('ru'),
      )
    ) {
      setExtra([...extra, value]);
    }
    setName('');
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const title = new FormData(event.currentTarget).get('name').trim();
        if (title)
          onSave(title, picked, name.trim() ? [...extra, name.trim()] : extra);
      }}
    >
      <label>
        Название модуля
        <input
          name="name"
          required
          maxLength={100}
          defaultValue={module?.name}
          autoFocus
        />
      </label>
      <fieldset>
        <legend>Команды</legend>
        {[
          ...picked.map((id) => map.teams.find((team) => team.id === id)),
          ...map.teams.filter((team) => !picked.includes(team.id)),
        ]
          .filter(Boolean)
          .map((team) => (
            <label className="check" key={team.id}>
              <input
                type="checkbox"
                checked={picked.includes(team.id)}
                onChange={(event) =>
                  setPicked(
                    event.target.checked
                      ? [...picked, team.id]
                      : picked.filter((id) => id !== team.id),
                  )
                }
              />
              {team.name}
            </label>
          ))}
        {extra.map((team) => (
          <label className="check" key={team}>
            <input
              type="checkbox"
              checked
              onChange={() => setExtra(extra.filter((item) => item !== team))}
            />
            {team}
          </label>
        ))}
      </fieldset>
      <label>
        Новая команда
        <span className="inline-input">
          <input
            placeholder="Название команды"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && name.trim()) {
                event.preventDefault();
                addTeam();
              }
            }}
          />
          <button type="button" onClick={addTeam} disabled={!name.trim()}>
            Добавить
          </button>
        </span>
      </label>
      <DialogActions onClose={onClose} />
    </form>
  );
}

export function StatusCell({ period, editable, warning, onSave }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="status-cell" data-status={period.status}>
      {warning && (
        <span
          className="warning"
          title="По плану работа должна идти сегодня"
          aria-label="Работа на сегодня не начата"
        >
          !
        </span>
      )}
      {editable ? (
        <select
          aria-label="Статус команды"
          value={period.status}
          onChange={(event) => onSave(event.target.value)}
        >
          {Object.entries(STATUSES).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <span className="status-label">{STATUSES[period.status]}</span>
      )}
      {(period.comment || editable) && (
        <span
          className="comment-control"
          onMouseLeave={(event) => {
            if (!event.currentTarget.contains(document.activeElement))
              setOpen(false);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setOpen(false);
          }}
        >
          <button
            className={`icon-button ${period.comment ? 'has-comment' : ''}`}
            aria-label={
              period.comment ? 'Показать комментарий' : 'Добавить комментарий'
            }
            aria-expanded={open}
            title={period.comment ? undefined : 'Добавить комментарий'}
            onMouseEnter={() => period.comment && setOpen(true)}
            onClick={() => setOpen(true)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false);
            }}
          >
            <Icon name="comment" />
          </button>
          {open && (
            <span
              className="comment-tip"
              role="dialog"
              aria-label="Комментарий к статусу"
            >
              {period.comment && <span>{period.comment}</span>}
              {editable && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onSave(null);
                  }}
                >
                  {period.comment ? 'Редактировать' : 'Добавить'}
                </button>
              )}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

export function ProjectTitle({ name, editable, onSave }) {
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <h1>
        {editable ? (
          <button
            className="title-button"
            onClick={() => setEditing(true)}
            title="Переименовать проект"
          >
            {name}
            <Icon name="edit" />
          </button>
        ) : (
          name
        )}
      </h1>
    );
  return (
    <form
      className="title-form"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get('title').trim();
        if (!value) return;
        onSave(value);
        setEditing(false);
      }}
    >
      <input
        name="title"
        aria-label="Название проекта"
        autoFocus
        defaultValue={name}
        maxLength={100}
        required
        onKeyDown={(event) => {
          if (event.key === 'Escape') setEditing(false);
        }}
      />
      <button type="submit">Сохранить</button>
    </form>
  );
}

export function VersionMenu({ versions, current, onSelect }) {
  return (
    <Menu
      className="version-menu"
      label={<Icon name="branch" />}
      title="Выбрать версию"
    >
      <button aria-current={!current} onClick={() => onSelect('')}>
        Рабочая карта
      </button>
      {versions.map((version) => (
        <button
          key={version.id}
          aria-current={current === version.id}
          onClick={() => onSelect(version.id)}
        >
          <span>{version.name}</span>
          <small>{formatDate(version.savedAt.slice(0, 10))}</small>
        </button>
      ))}
    </Menu>
  );
}

const scrollTimers = new WeakMap();
let scrollbarHideDelay;
document.addEventListener(
  'scroll',
  (event) => {
    const scroller =
      event.target === document ? document.documentElement : event.target;
    if (!(scroller instanceof Element) || !scroller.matches('.chart-scroll'))
      return;

    scrollbarHideDelay ??= Number(
      getComputedStyle(document.documentElement).getPropertyValue(
        '--ic-scrollbar-hide-delay-ms',
      ),
    );
    scroller.classList.remove('is-scrollbar-fading');
    scroller.classList.add('is-scrolling');
    clearTimeout(scrollTimers.get(scroller));
    scrollTimers.set(
      scroller,
      setTimeout(() => {
        scroller.classList.replace('is-scrolling', 'is-scrollbar-fading');
        scrollTimers.delete(scroller);
      }, scrollbarHideDelay),
    );
  },
  { capture: true, passive: true },
);

const calendarMonth = new Intl.DateTimeFormat('ru', {
  month: 'long',
  timeZone: 'UTC',
});
const calendarWeek = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const calendarDate = new Intl.DateTimeFormat('ru', {
  dateStyle: 'long',
  timeZone: 'UTC',
});
const calendarIso = (date) => date.toISOString().split('T')[0];

function monthHeading(month) {
  const name = calendarMonth.format(month);
  return (
    name[0].toLocaleUpperCase('ru') +
    name.slice(1) +
    ' ' +
    month.getUTCFullYear()
  );
}

function monthDays(month, dayButton) {
  const offset = (month.getUTCDay() + 6) % 7;
  const index = month.getUTCMonth(),
    cursor = new Date(month);
  cursor.setUTCMonth(index + 1, 0);
  return (
    '<span aria-hidden="true"></span>'.repeat(offset) +
    Array.from({ length: cursor.getUTCDate() }, (_, i) => {
      cursor.setUTCMonth(index, i + 1);
      return dayButton(calendarIso(cursor), calendarDate.format(cursor), i + 1);
    }).join('')
  );
}

function trackPopoverPosition(popup, anchor, alignEnd = false) {
  const listeners = new AbortController();
  const position = () => {
    const gap = 8,
      { left, right, top, bottom } = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = popup;
    const viewportWidth = document.documentElement.clientWidth;
    const x = alignEnd ? right - width : left;
    const y =
      bottom + gap + height <= innerHeight ? bottom + gap : top - gap - height;
    popup.style.left =
      Math.max(gap, Math.min(x, viewportWidth - width - gap)) + 'px';
    popup.style.top =
      Math.max(gap, Math.min(y, innerHeight - height - gap)) + 'px';
  };
  window.addEventListener('resize', position, { signal: listeners.signal });
  document.addEventListener('scroll', position, {
    capture: true,
    passive: true,
    signal: listeners.signal,
  });
  position();
  return () => listeners.abort();
}

function openAnchoredPopover(root, anchor, classes, label, content) {
  const current = root.querySelector(
    ':is(.date-calendar, .status-options):popover-open',
  );
  if (current?.anchorButton === anchor) {
    current.hidePopover();
    anchor.focus({ preventScroll: true });
    return;
  }
  const popup = document.createElement('section');
  popup.className = classes;
  popup.anchorButton = anchor;
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', label);
  popup.setAttribute('popover', 'auto');
  popup.innerHTML = content;
  root.append(popup);

  let stopPositioning;
  popup.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'closed') {
      stopPositioning?.();
      anchor.setAttribute('aria-expanded', 'false');
      queueMicrotask(() => popup.remove());
    }
  });
  popup.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      popup.hidePopover();
      anchor.focus({ preventScroll: true });
    }
  });
  popup.showPopover({ source: anchor });
  anchor.setAttribute('aria-expanded', 'true');
  stopPositioning = trackPopoverPosition(popup, anchor);
  return popup;
}

export function openDateRange(anchor, { start = '', end = '' }, save) {
  const current = today();
  const month = new Date(
    (start || end || current).slice(0, 7) + '-01T00:00:00Z',
  );
  let first = '';
  const week = calendarWeek.map((label) => `<span>${label}</span>`).join('');
  const panel = () =>
    `<div><div class="date-calendar-month"></div><div class="date-calendar-week">${week}</div><div class="date-calendar-days"></div></div>`;
  const popup = openAnchoredPopover(
    document.body,
    anchor,
    'date-calendar range-calendar',
    'Выбор диапазона дат',
    `
    <div class="date-calendar-header">
      <span class="range-calendar-prompt" aria-live="polite">Выберите начало</span>
      <div class="date-calendar-navigation">
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="prev" aria-label="Предыдущий месяц"></button>
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="next" aria-label="Следующий месяц"></button>
      </div>
    </div>
    <div class="range-calendar-months">${panel()}${panel()}</div>
    ${start || end ? '<div class="date-calendar-footer"><button type="button" class="quiet" data-calendar="reset"><span>Сбросить даты</span></button></div>' : ''}`,
  );
  if (!popup) return;
  const render = () => {
    const cursor = new Date(month);
    for (const panel of popup.querySelector('.range-calendar-months')
      .children) {
      panel.querySelector('.date-calendar-month').textContent =
        monthHeading(cursor);
      panel.querySelector('.date-calendar-days').innerHTML = monthDays(
        cursor,
        (date, label, number) => {
          const selected = first
            ? date === first
            : date === start || date === end;
          const inside = !first && start && end && date > start && date < end;
          return `<button type="button" data-calendar-date="${date}" aria-label="${label}" aria-pressed="${selected}" ${inside ? 'data-in-range' : ''} ${date === current ? 'aria-current="date"' : ''}><span>${number}</span></button>`;
        },
      );
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  };
  render();
  (
    popup.querySelector('[aria-pressed="true"]') ||
    popup.querySelector('[aria-current="date"]') ||
    popup.querySelector('[data-calendar-date]')
  ).focus({ preventScroll: true });
  popup.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { calendar, calendarDate: date } = button.dataset;
    if (calendar === 'reset') {
      popup.hidePopover();
      anchor.focus({ preventScroll: true });
      save('', '');
    } else if (calendar) {
      month.setUTCMonth(month.getUTCMonth() + (calendar === 'prev' ? -1 : 1));
      render();
    } else if (!first) {
      first = date;
      popup.querySelector('.range-calendar-prompt').textContent =
        'Выберите окончание';
      render();
      popup.querySelector(`[data-calendar-date="${date}"]`).focus();
    } else {
      popup.hidePopover();
      anchor.focus({ preventScroll: true });
      save(...[first, date].sort());
    }
  });
}

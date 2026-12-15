import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { formatDate, isPresetTeam, STATUSES, today, uuid } from './model.js';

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

export function WorkspaceIcon({ name, size = 16 }) {
  return <img className="workspace-icon" src={`/design/icons/workspace-${name}.svg`} alt="" width={size} height={size} />;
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
      <summary aria-label={title} data-tooltip={title}>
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

export function Dialog({ title, onClose, children, className = '' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector('[data-dialog-autofocus]')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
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

export function DialogActions({ onClose, label = 'Сохранить', destructive = false, children }) {
  return (
    <footer className="dialog-actions">
      {children}
      <button type="button" className="dialog-cancel" onClick={onClose}>
        Отмена
      </button>
      <button className={destructive ? 'delete-action' : 'primary'} type="submit">
        {label}
      </button>
    </footer>
  );
}

export function DialogTextField({
  label, id, className = '', inputRef, rows, value, defaultValue = '',
  onValueChange, error, clearable = !rows, clearLabel = 'Очистить поле', clearClass = '', ...props
}) {
  const localId = useId();
  const fieldId = id || localId;
  const fieldRef = useRef(null);
  const [draft, setDraft] = useState(defaultValue);
  const [validation, setValidation] = useState('');
  const text = value ?? draft;
  const message = error || validation;
  const Control = rows ? 'textarea' : 'input';

  function update(next) {
    fieldRef.current.setCustomValidity(
      props.required && next && !next.trim() ? props.placeholder : '',
    );
    setValidation('');
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  }

  return (
    <div className={`dialog-text-field ${className}`}>
      {label && <label htmlFor={fieldId}>{label}</label>}
      <span className={`dialog-field-control${clearable ? ' is-clearable' : ''}`}>
        <Control
          {...props}
          id={fieldId}
          rows={rows}
          ref={(element) => {
            fieldRef.current = element;
            if (inputRef) inputRef.current = element;
          }}
          value={text}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${fieldId}-error` : undefined}
          onChange={(event) => update(event.target.value)}
          onInvalid={(event) => {
            event.preventDefault();
            const field = event.currentTarget;
            setValidation(field.validity.valueMissing ? props.placeholder : field.validationMessage);
            const first = field.form.querySelector(':invalid');
            if (first === field) field.focus();
          }}
        />
        {clearable && text && (
          <button type="button" className={`icon-button dialog-field-clear ${clearClass}`}
            aria-label={clearLabel} onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              update('');
              fieldRef.current.focus();
            }}>
            <img src="/design/icons/clear-field.svg" alt="" width="16" height="16" />
          </button>
        )}
      </span>
      {message && <small id={`${fieldId}-error`} role="alert">{message}</small>}
    </div>
  );
}

export function ModuleEditor({ module, teams, initial, onSave, onCancel }) {
  const creating = !module;
  const [name, setName] = useState(module?.name || '');
  const [entries, setEntries] = useState(() => {
    const byId = new Map(teams.map((team) => [team.id, team]));
    const owners = new Map([...(module?.periods || []), ...(module?.inactivePeriods || [])].map((period) => [period.teamId, period.owner]));
    return [...initial.map((id) => byId.get(id)).filter(Boolean), ...teams.filter((team) => !initial.includes(team.id))]
      .map((team) => ({ ...team, owner: owners.get(team.id) || '' }));
  });
  const [selected, setSelected] = useState(initial);
  const titleRef = useRef(null);
  const newTeamRef = useRef(null);
  const nameBeforeEdit = useRef('');
  const [newTeamId, setNewTeamId] = useState('');
  const addTeamRef = useRef(null);
  const [error, setError] = useState(null);
  const originals = new Map(teams.map((team) => [team.id, team.name]));
  const removed = entries.filter((team) => team.removed && originals.has(team.id));
  const renamed = entries.some((team) => !team.removed && originals.has(team.id) && originals.get(team.id) !== team.name.trim());

  useLayoutEffect(() => {
    if (newTeamId) newTeamRef.current?.focus();
  }, [newTeamId]);

  function updateTeam(id, change) {
    setEntries((current) => current.map((team) => team.id === id ? { ...team, ...change } : team));
    setError(null);
  }

  function addTeam() {
    const id = uuid();
    setEntries((current) => [...current, { id, name: '' }]);
    setSelected((current) => [...current, id]);
    setNewTeamId(id);
    setError(null);
  }

  function cancelNewTeam(id) {
    setEntries((current) => current.filter((team) => team.id !== id));
    setSelected((current) => current.filter((teamId) => teamId !== id));
    setError(null);
    addTeamRef.current?.focus();
  }

  function submit(event) {
    event.preventDefault();
    const title = name.trim();
    const active = entries.filter((team) => !team.removed);
    if (!title) {
      setError({ field: 'title', message: 'Введите название задачи' });
      titleRef.current.focus();
      return;
    }
    const names = new Set();
    for (const team of active) {
      const key = team.name.trim().toLocaleLowerCase('ru');
      if (!key || names.has(key)) {
        setError({ field: team.id, message: key ? 'Команда с таким названием уже есть' : 'Введите название команды' });
        event.currentTarget.elements.namedItem(team.id)?.focus();
        return;
      }
      names.add(key);
    }
    const teamIds = active.filter((team) => selected.includes(team.id)).map((team) => team.id);
    onSave(title, entries, teamIds, event.currentTarget.elements.namedItem('description')?.value.trim());
  }

  return (
    <form
      className="module-editor"
      aria-label={module ? 'Редактировать команды' : 'Новая задача'}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      {creating && (
        <>
          <DialogTextField
            label="Название задачи"
            id="module-editor-name"
            data-dialog-autofocus=""
            inputRef={titleRef}
            placeholder="Введите название задачи"
            value={name}
            maxLength={100}
            clearLabel="Очистить название"
            clearClass="clear-name"
            error={error?.field === 'title' ? error.message : ''}
            onFocus={(event) => {
              const field = event.currentTarget;
              field.setSelectionRange(field.value.length, field.value.length);
            }}
            onValueChange={(value) => {
              setName(value);
              setError(null);
            }}
          />
          <DialogTextField label="Описание" name="description" rows={3} />
        </>
      )}
      <fieldset className="module-teams">
        <legend>Команды</legend>
        {entries.map((team) => {
          const preset = isPresetTeam(team.id);
          const isNew = !originals.has(team.id);

          return (
            <div className="module-team-setting" key={team.id}>
              <div className="module-team-main">
                {team.removed ? (
                  <>
                    <span className="removed-team">{team.name}</span>
                    <button type="button" className="link-button" onClick={() => updateTeam(team.id, { removed: false })}>
                      Вернуть
                    </button>
                  </>
                ) : preset || (creating && !isNew) ? (
                  <span className="preset-team-name">{team.name}</span>
                ) : (
                  <>
                    <input
                      className="team-name-inline"
                      ref={newTeamId === team.id ? newTeamRef : undefined}
                      name={team.id}
                      aria-label={isNew ? 'Название новой команды' : `Название команды: ${originals.get(team.id)}`}
                      placeholder="Название команды"
                      value={team.name}
                      maxLength={100}
                      aria-invalid={error?.field === team.id || undefined}
                      aria-describedby={error?.field === team.id ? `team-error-${team.id}` : undefined}
                      onChange={event => updateTeam(team.id, { name: event.target.value })}
                      onFocus={event => { nameBeforeEdit.current = event.currentTarget.value; }}
                      onKeyDown={event => {
                        if (event.nativeEvent.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        if (event.key === 'Escape') updateTeam(team.id, { name: nameBeforeEdit.current });
                        event.currentTarget.blur();
                      }}
                    />
                    <button type="button" className="icon-button team-remove"
                      aria-label={`Удалить команду: ${team.name.trim() || 'Новая команда'}`}
                      data-tooltip="Удалить команду"
                      onClick={() => isNew ? cancelNewTeam(team.id) : updateTeam(team.id, { removed: true })}
                    />
                  </>
                )}
              </div>
              {!team.removed && (
                <>
                  <DialogTextField
                    className="module-owner-field"
                    aria-label={`Ответственный: ${team.name.trim() || 'Новая команда'}`}
                    placeholder="Введите ответственного"
                    value={team.owner || ''}
                    maxLength={100}
                    onValueChange={(owner) => updateTeam(team.id, { owner })}
                  />
                  <button
                    type="button"
                    className="team-switch"
                    role="switch"
                    aria-label={team.name.trim() || 'Новая команда'}
                    aria-checked={selected.includes(team.id)}
                    onClick={() => setSelected((current) => current.includes(team.id)
                      ? current.filter((id) => id !== team.id)
                      : [...current, team.id])}
                  />
                </>
              )}
              {error?.field === team.id && (
                <small className="team-name-error" id={`team-error-${team.id}`} role="alert">{error.message}</small>
              )}
            </div>
          );
        })}
        <button ref={addTeamRef} type="button" className="add-team-button" onClick={addTeam}>
          <Icon name="plus" />
          Добавить команду
        </button>
      </fieldset>
      {renamed && <p className="module-editor-note">Новое название команды появится во всех задачах проекта после сохранения.</p>}
      {removed.length > 0 && <p className="module-editor-note">После сохранения данные удаленных команд исчезнут из всех задач рабочей карты.</p>}
      <div className="module-editor-actions">
        <button type="button" className="dialog-cancel" onClick={onCancel}>Отмена</button>
        <button type="submit" className="primary">{module ? 'Сохранить' : 'Создать задачу'}</button>
      </div>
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
          data-tooltip={warning}
          role="img"
          aria-label={warning}
        />
      )}
      {editable ? (
        <Menu floating className="status-menu" label={STATUSES[period.status]} title={`Статус команды: ${STATUSES[period.status]}`}>
          {Object.entries(STATUSES).map(([id, label]) => (
            <button type="button" key={id} aria-current={id === period.status} onClick={() => onSave(id)}>
              {label}
            </button>
          ))}
        </Menu>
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
            data-tooltip={period.comment ? undefined : 'Добавить комментарий'}
            onMouseEnter={() => period.comment && setOpen(true)}
            onClick={() => period.comment ? setOpen(true) : onSave(null)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false);
            }}
          >
            <img src="/design/icons/tree-comment.svg" alt="" width="16" height="16" />
            {period.comment && <img className="comment-dot" src="/design/icons/tree-comment-dot.svg" alt="" width="6" height="6" />}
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

export function ProjectTitle({ name, editable, isNew, onFinishNaming, onSave, onSaveVersion, onDelete }) {
  const titleRef = useRef(null);
  useLayoutEffect(() => {
    const field = titleRef.current;
    if (field && field !== document.activeElement) field.value = isNew ? '' : name;
  }, [name, isNew, editable]);
  if (!editable) return <h1>{name}</h1>;

  return (
    <>
      <h1>
        <input
          ref={titleRef}
          className="project-title-input"
          aria-label="Название проекта"
          defaultValue={isNew ? '' : name}
          placeholder="Введите название проекта"
          autoFocus={isNew}
          onPointerDown={(event) => {
            const field = event.currentTarget;
            if (event.button !== 0 || field === document.activeElement) return;
            event.preventDefault();
            field.focus();
          }}
          onFocus={(event) => {
            const field = event.currentTarget;
            field.setSelectionRange(field.value.length, field.value.length);
          }}
          maxLength={100}
          onBlur={(event) => {
            const field = event.currentTarget;
            const value = field.value.trim();
            field.value = value && value !== name && onSave(value) ? value : name;
            if (isNew) onFinishNaming();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              event.stopPropagation();
              const field = event.currentTarget;
              field.value = name;
              field.blur();
            }
          }}
        />
      </h1>
      <Menu
        className="project-actions menu-icon"
        title="Действия с проектом"
        label={<WorkspaceIcon name="more" />}
      >
        <button onClick={onSaveVersion}>Сохранить версию</button>
        <button className="delete-action" onClick={onDelete}>Удалить проект</button>
      </Menu>
    </>
  );
}

export function VersionMenu({ versions, current, disabled, onSelect }) {
  return (
    <Menu
      className={`version-menu${current ? '' : ' menu-icon'}`}
      label={
        <>
          <span className="version-icon">
            <WorkspaceIcon name="branch" />
            {current && <span className="version-dot" aria-hidden="true" />}
          </span>
          {current && <span className="version-badge">{current.name}</span>}
        </>
      }
      title={current ? `Выбрать версию. ${current.name}` : 'Выбрать версию'}
    >
      <button aria-current={!current} disabled={disabled} onClick={() => onSelect('')}>
        Рабочая карта
      </button>
      {versions.map((version) => (
        <button
          key={version.id}
          aria-current={current?.id === version.id}
          disabled={disabled}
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
    if (!(scroller instanceof Element) || !scroller.matches('.chart-scroll, .project-list'))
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
    if (popup.classList.contains('event-calendar')) {
      const room = Math.max(top, innerHeight - bottom) - 2 * gap;
      popup.style.maxHeight = Math.max(0, room) + 'px';
    }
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

export function Tooltips() {
  const ref = useRef(null);

  useEffect(() => {
    const popup = ref.current;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let anchor;
    let timer;
    let stopPositioning;

    function hide() {
      clearTimeout(timer);
      stopPositioning?.();
      stopPositioning = undefined;
      if (popup.matches(':popover-open')) popup.hidePopover();
      anchor = undefined;
    }

    let cursor;
    function follow(event) {
      cursor = event;
      if (!popup.matches(':popover-open')) return;
      const left = Math.min(event.clientX - popup.offsetWidth / 2, innerWidth - popup.offsetWidth - 8);
      popup.style.left = Math.max(8, left) + 'px';
      popup.style.top = Math.min(event.clientY + 16, innerHeight - popup.offsetHeight - 8) + 'px';
    }

    function show(target, delay, event) {
      if (!target || target === anchor) return;
      hide();
      anchor = target;
      cursor = target.matches('.period-bar') ? event : null;
      timer = setTimeout(() => {
        if (!target.isConnected || !target.dataset.tooltip) return hide();
        popup.textContent = target.dataset.tooltip;
        popup.showPopover();
        if (cursor) follow(cursor);
        else stopPositioning = trackPopoverPosition(popup, target);
      }, delay);
    }

    const findAnchor = (target) => target?.closest?.('[data-tooltip]');
    document.addEventListener('pointerover', (event) => {
      if (event.pointerType === 'mouse' && !event.buttons) show(findAnchor(event.target), 350, event);
    }, options);
    document.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const bar = event.target.closest?.('.period-bar[data-tooltip]');
      if (!bar) return;
      show(bar, 350, event);
      follow(event);
    }, options);
    document.addEventListener('pointerout', (event) => {
      if (findAnchor(event.target) === anchor && findAnchor(event.relatedTarget) !== anchor) hide();
    }, options);
    document.addEventListener('focusin', (event) => {
      if (event.target.matches(':focus-visible')) show(findAnchor(event.target), 0);
    }, options);
    document.addEventListener('focusout', (event) => {
      if (findAnchor(event.target) === anchor) hide();
    }, options);
    document.addEventListener('pointerdown', hide, options);
    document.addEventListener('dragstart', hide, options);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hide();
    }, options);

    return () => {
      listeners.abort();
      hide();
    };
  }, []);

  return <div ref={ref} className="roadmap-tooltip" popover="manual" role="tooltip" />;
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

function openEventCalendar(field, selected, select) {
  const month = new Date((selected || today()).slice(0, 7) + '-01T00:00:00Z');
  const popup = openAnchoredPopover(field.closest('dialog'), field, 'date-calendar event-calendar', 'Выбор даты', `
    <div class="date-calendar-header">
      <div class="date-calendar-month" aria-live="polite"></div>
      <div class="date-calendar-navigation">
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="prev" aria-label="Предыдущий месяц"></button>
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="next" aria-label="Следующий месяц"></button>
      </div>
    </div>
    <div class="date-calendar-week">${calendarWeek.map(label => `<span>${label}</span>`).join('')}</div>
    <div class="date-calendar-days"></div>
    <div class="date-calendar-footer">
      <button type="button" class="quiet" data-calendar="reset" ${selected ? '' : 'hidden'}><span>Сбросить дату</span></button>
      <button type="button" class="secondary" data-calendar="today"><span>Сегодня</span></button>
    </div>`);
  if (!popup) return;
  const days = popup.querySelector('.date-calendar-days');
  function render() {
    const current = today();
    popup.querySelector('.date-calendar-month').textContent = monthHeading(month);
    days.innerHTML = monthDays(month, (date, label, number) =>
      `<button type="button" data-calendar-date="${date}" aria-label="${label}" aria-pressed="${date === selected}" ${date === current ? 'aria-current="date"' : ''}><span>${number}</span></button>`);
  }
  render();
  popup.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { calendar, calendarDate } = button.dataset;
    if (calendar === 'prev' || calendar === 'next') {
      month.setUTCMonth(month.getUTCMonth() + (calendar === 'prev' ? -1 : 1));
      render();
      return;
    }
    popup.hidePopover();
    field.focus({ preventScroll: true });
    select(calendarDate || (calendar === 'today' ? today() : ''));
  });
  days.querySelector(selected ? '[aria-pressed="true"]' : '[aria-current="date"]')?.focus({ preventScroll: true });
}

export function EventDateField({ initial }) {
  const [value, setValue] = useState(initial);
  const pressedOpen = useRef(false);
  return (
    <label className="event-date-field">
      Дата
      <input type="hidden" name="date" value={value} />
      <button type="button" aria-haspopup="dialog" aria-expanded="false"
        onPointerDown={event => {
          pressedOpen.current = event.currentTarget.getAttribute('aria-expanded') === 'true';
        }}
        onClick={event => {
          event.preventDefault();
          const field = event.currentTarget;
          const dismissed = event.detail > 0 && pressedOpen.current && field.getAttribute('aria-expanded') === 'false';
          pressedOpen.current = false;
          if (!dismissed) openEventCalendar(field, value, setValue);
        }}
        onKeyDown={event => {
          if (event.key === 'F4' || (event.altKey && event.key === 'ArrowDown')) {
            event.preventDefault();
            openEventCalendar(event.currentTarget, value, setValue);
          }
        }}
      >
        {value ? formatDate(value) : <span className="muted">Выберите дату</span>}
      </button>
    </label>
  );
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

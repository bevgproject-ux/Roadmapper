// Запускай только с отдельным тестовым профилем Chrome на порту 9222.
// Проверка создает проекты и восстанавливает локальные данные в конце.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const ws = new WebSocket(
  tabs.find((t) => t.type === 'page').webSocketDebuggerUrl,
);
await new Promise((resolve) =>
  ws.addEventListener('open', resolve, { once: true }),
);
let id = 0,
  original;
const pending = new Map(),
  errors = [];
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    message.error
      ? request.reject(message.error)
      : request.resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown')
    errors.push(message.params.exceptionDetails);
  if (message.method === 'Page.javascriptDialogOpening') {
    if (message.params.type !== 'beforeunload')
      errors.push('Системный диалог: ' + message.params.type);
    send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const next = ++id;
    const timer = setTimeout(() => {
      pending.delete(next);
      reject(Error('Нет ответа: ' + method + ' ' + JSON.stringify(params)));
    }, 20000);
    pending.set(next, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: next, method, params }));
  });
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails)
    throw Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
};
const run = (statement) => evaluate('(async()=>{' + statement + '})()');
const click = (selector) =>
  run(`document.querySelector(${JSON.stringify(selector)}).click();`);
const STORAGE_KEY = 'roadmapper-spec-v1';
const setField = (selector, value) =>
  run(`
  const field = document.querySelector(${JSON.stringify(selector)});
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,${JSON.stringify(value)});
  field.dispatchEvent(new Event('input',{bubbles:true}));
  field.dispatchEvent(new Event('change',{bubbles:true}));
`);
const has = (selector) =>
  evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
const textButton = (text, selector = 'button') =>
  run(`
  const item = [...document.querySelectorAll(${JSON.stringify(selector)})]
    .find(button => button.textContent.trim() === ${JSON.stringify(text)});
  if (!item) throw new Error('Кнопка не найдена: ' + ${JSON.stringify(text)});
  item.click();
`);
async function waitFor(selector) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await has(selector)) return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Элемент не найден: ${selector}`);
}
const read = () =>
  evaluate(`JSON.parse(localStorage.getItem('${STORAGE_KEY}'))`);
const active = async () => {
  const workspace = await read();
  return workspace.projects.find(
    (project) => project.id === workspace.activeId,
  );
};
const submit = () =>
  run('document.querySelector("dialog form").requestSubmit();');
const row = (id) => `[data-row="${id}"]`;
const moduleMenu = (id) => click(row(id) + ' .menu-icon summary');
const createProject = async (name) => {
  await textButton('Новый проект', '.topbar button');
  const field = '.project-title-input';
  await waitFor(field);
  await run(`
    const title = document.querySelector('${field}');
    if (document.activeElement !== title || title.value !== '' || title.placeholder !== 'Введите название проекта')
      throw new Error('Поле нового проекта должно быть пустым и в фокусе');
    if (getComputedStyle(title).borderRadius !== '0px')
      throw new Error('У названия проекта есть скругление');
    title.blur();
    if (title.value !== '' || document.querySelector('.project-menu summary span').textContent !== 'Новый проект')
      throw new Error('Без названия должен оставаться плейсхолдер, а в меню Новый проект');
    title.focus();
    title.value = ${JSON.stringify(name)};
    title.blur();
  `);
  assert.equal((await active()).map.name, name);
};
let projectItem;
const menuSize = selector => evaluate(`(() => {
  const button = document.querySelector('${selector} .menu-items button');
  const style = getComputedStyle(button);
  return [button.offsetHeight, style.fontSize, style.lineHeight, style.padding];
})()`);
const selectProject = async (name) => {
  await click('.project-menu summary');
  projectItem = await menuSize('.project-menu');
  assert.equal(await evaluate(`[...document.querySelectorAll('.project-menu button')].every(button => {
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  })`), true);
  await textButton(name, '.project-menu button');
};
const enterInline = async (selector, value) => {
  await send('Input.insertText', { text: value });
  await run(`document.querySelector(${JSON.stringify(selector)}).blur();`);
};
const openModuleDraft = async (name) => {
  if (await has('.empty-map-action')) await click('.empty-map-action');
  else await textButton('Добавить задачу', '.bottom-row button');
  await waitFor('#module-editor-name');
  assert.equal(await evaluate(`(() => {
    const modal = document.querySelector('dialog[open]');
    const panel = getComputedStyle(modal);
    const backdrop = getComputedStyle(modal, '::backdrop');
    return panel.borderRadius === '48px' && panel.boxShadow !== 'none' &&
      backdrop.backdropFilter === 'blur(7px)' && backdrop.backgroundImage.startsWith('linear-gradient');
  })()`), true);
  assert.equal(await evaluate('document.activeElement.placeholder'), 'Введите название задачи');
  await enterInline('#module-editor-name', name);
};
const checkDot = async selector => {
  assert.equal(await evaluate(`(() => {
    const dot = document.querySelector('${selector}');
    const rect = dot.getBoundingClientRect();
    const parent = dot.parentElement.getBoundingClientRect();
    const icon = dot.previousElementSibling.getBoundingClientRect();
    return rect.width === 6 && rect.height === 6 && rect.right <= parent.right &&
      rect.top >= parent.top && rect.left >= icon.right && rect.bottom <= icon.top;
  })()`), true);
};
const comment = async (id, text) => {
  const existing = await has(row(id) + ' .comment-dot');
  await click(row(id) + ' .comment-control > button');
  if (await has(row(id) + ' .comment-tip button')) await click(row(id) + ' .comment-tip button');
  assert.equal(await has('dialog .comment-delete'), existing);
  await setField('dialog textarea', text);
  assert.equal(await has('dialog .dialog-field-clear'), false);
  await submit();
};
const dragRow = async (id, target, position = 'after', indicator) => {
  await run(`
    const source = document.querySelector(${JSON.stringify(row(id) + ' .grip')});
    const target = document.querySelector(${JSON.stringify(target)});
    const dataTransfer = new DataTransfer();
    const rect = target.getBoundingClientRect();
    const clientY = ${JSON.stringify(position)} === 'inside' ? rect.top + rect.height / 2 : rect.bottom - 1;
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer, clientY: source.getBoundingClientRect().top + 8 }));
    if (dataTransfer.types.join() !== 'application/x-roadmap-row' || source.querySelector('img').draggable)
      throw new Error('В перетаскивание попали данные для браузера');
    const sourceRow = source.closest('.chart-row');
    if (!sourceRow.classList.contains('row-epic')) {
      const preview = document.querySelector('.row-drag-preview');
      const card = preview.querySelector(sourceRow.classList.contains('row-team') ? '.labels-rail' : '.section-cell');
      if (getComputedStyle(preview).backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          getComputedStyle(preview).boxShadow !== 'none' || getComputedStyle(card).borderRadius !== '8px')
        throw new Error('Превью перетаскивания должно иметь скругление и прозрачный фон вокруг карточки');
    }
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientY, dataTransfer }));
    window.testDrag = { source, target, dataTransfer, clientY };
  `);
  if (indicator) {
    await waitFor(indicator);
    const group = await evaluate(`(() => {
      const preview = document.querySelector('.row-drag-preview');
      return [preview?.querySelectorAll('.row-module').length, preview?.querySelectorAll('.row-team').length, document.querySelectorAll('.module-drag-source').length];
    })()`);
    assert.equal(group[0], 1);
    assert.equal(group[1], 0);
    assert.ok(group[2] > 1);
  }
  await run(`
    const { source, target, dataTransfer, clientY } = window.testDrag;
    delete window.testDrag;
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientY, dataTransfer }));
    source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
  `);
  assert.equal(await has('.row-drag-preview, .module-drag-source, .drop-inside, .drop-after, .drop-before'), false);
};
async function selectRange(id, start, end) {
  await click(row(id) + ' .range-trigger');
  await waitFor('.range-calendar:popover-open');
  if (await has('.range-calendar [data-calendar=reset]')) {
    assert.deepEqual(await evaluate(`(() => {
      const label = document.querySelector('.range-calendar [data-calendar=reset] span');
      return [label.textContent, getComputedStyle(label).color, getComputedStyle(label.parentElement).borderWidth];
    })()`), ['Сбросить даты', 'rgba(7, 7, 7, 0.58)', '0px']);
  }
  for (const date of [start, end]) {
    const selector = `.range-calendar [data-calendar-date="${date}"]`;
    for (let months = 0; months < 24 && !(await has(selector)); months++) {
      const first = await evaluate(
        'document.querySelector(".range-calendar [data-calendar-date]").dataset.calendarDate',
      );
      await click(
        `.range-calendar [data-calendar="${date < first ? 'prev' : 'next'}"]`,
      );
    }
    await click(selector);
  }
}
async function pointerDrag(selector, dx) {
  const point = await evaluate(`(()=>{
    const element = document.querySelector(${JSON.stringify(selector)});
    element.scrollIntoView({block:'nearest',inline:'center'});
    const rect = element.getBoundingClientRect();
    return {x:Math.round(rect.left + rect.width/2),y:Math.round(rect.top + rect.height/2)};
  })()`);
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...point,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: point.x + dx,
    y: point.y,
    button: 'left',
    buttons: 1,
  });
  assert.deepEqual(await evaluate(`(() => {
    const style = getComputedStyle(document.querySelector('.period-bar.dragging .bar-label'));
    return [style.color, style.backgroundColor];
  })()`), ['rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)']);
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x + dx,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
}
async function pdf() {
  assert.equal(await evaluate(`(() => {
    const root = document.querySelector('.export-preview');
    const legend = root.querySelector('.print-legend');
    return root.querySelector('.map-title-label').textContent === 'Дорожная карта' &&
      legend.querySelectorAll('.status-label').length === 3 &&
      [...root.querySelectorAll('.status-label')].every(label => {
        const done = label.parentElement.dataset.status === 'done';
        return getComputedStyle(label).backgroundColor === (done ? 'rgb(229, 246, 232)' : 'rgb(241, 241, 243)');
      }) &&
      !!legend.querySelector('svg.event-date-line line') &&
      root.querySelector('.map-event-guides svg.event-date-line')?.getBoundingClientRect().height ===
        root.querySelector('.map-grid').getBoundingClientRect().height &&
      [...root.querySelectorAll('.event-date-line')].every(guide =>
        guide.querySelector('line')?.getAttribute('stroke-dasharray') === '0 8') &&
      [...root.querySelectorAll('.print-comment')].every(note => {
        const track = note.parentElement;
        const bar = track.querySelector('.period-bar')?.getBoundingClientRect();
        const bounds = track.getBoundingClientRect();
        const box = note.getBoundingClientRect();
        return box.left >= bounds.left && box.right <= bounds.right &&
          box.top >= bounds.top && box.bottom <= bounds.bottom &&
          (!bar || box.left >= bar.right || box.bottom <= bar.top);
      });
  })()`), true);

  const downloadPath = await mkdtemp(join(tmpdir(), 'roadmap-download-'));
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath });
  await submit();
  assert.equal(await has('dialog button[aria-busy=true]:disabled .download-spinner'), true);
  await submit();
  let files = [];
  for (let attempt = 0; attempt < 550; attempt++) {
    const error = await evaluate('document.querySelector(".export-error")?.textContent');
    assert.ok(!error, error);
    files = (await readdir(downloadPath)).filter(file => file.endsWith('.pdf'));
    if (files.length) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.deepEqual(files, ['Пилот.pdf']);
  assert.equal(await has('.export-dialog'), false);
  const content = await readFile(join(downloadPath, files[0]), 'latin1');
  assert.ok(content.startsWith('%PDF-'));
  assert.ok(content.includes('/Font'));
  assert.match(content, /\/MediaBox \[0 0 1440 810\]/);
  assert.equal((content.match(/\/Type \/Page\b/g) || []).length, 1);
}

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 952,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', {
    url: process.env.ROADMAP_CHECK_URL || 'http://localhost:8000',
  });
  await waitFor('.application');
  assert.equal(await evaluate(`(async () => {
    const icon = document.querySelector('link[rel=icon]');
    const image = new Image();
    image.src = icon.href;
    await image.decode();
    return icon.href.endsWith('/design/icons/workspace-logo.svg') && image.naturalWidth === 32;
  })()`), true);
  original = await evaluate(`localStorage.getItem('${STORAGE_KEY}')`);
  await run(`localStorage.removeItem('${STORAGE_KEY}');`);
  await send('Page.reload');
  await waitFor('.empty-workspace');

  const firstName = '.empty-content input';
  assert.equal(await has('.topbar'), false);
  await setField(firstName, '   ');
  assert.equal(await has('.empty-content input:invalid'), true);
  await setField(firstName, '  Пилот  ');
  await textButton('Создать проект', '.empty-content button');
  await waitFor('#map-empty-title');
  assert.equal((await active()).map.name, 'Пилот');
  assert.equal(await evaluate("document.querySelector('.project-title-input').value"), 'Пилот');
  assert.equal(await has('.project-title-input:focus'), false);
  await createProject('Аналитика');
  await click('.project-menu summary');
  await run(`
    const list = document.querySelector('.project-list');
    const shell = list.parentElement;
    if (list.scrollHeight > list.clientHeight) throw Error('Короткий список прокручивается');
    const extra = Array.from({length: 18}, (_, i) => {
      const button = list.firstElementChild.cloneNode(true);
      button.textContent = i === 0 ? 'Проект'.repeat(16) : 'Проект ' + i;
      return button;
    });
    list.append(...extra);
    const frame = getComputedStyle(shell);
    const bar = getComputedStyle(list, '::-webkit-scrollbar');
    const inset = element => getComputedStyle(element, '::-webkit-scrollbar-thumb').borderRightWidth;
    if (list.getBoundingClientRect().right !== shell.getBoundingClientRect().right ||
        inset(list) !== inset(document.querySelector('.chart-scroll')) || inset(list) !== '2px')
      throw Error('Отступ полосы прокрутки меню отличается от карты');
    if (frame.borderRadius !== '20px' || frame.overflow !== 'hidden' ||
        shell.offsetHeight !== 300 || list.scrollWidth > list.clientWidth ||
        list.scrollHeight <= list.clientHeight || bar.width !== '12px')
      throw Error(JSON.stringify([frame.borderRadius,frame.overflow,shell.offsetHeight,list.scrollWidth,list.clientWidth,list.scrollHeight,list.clientHeight,bar.width]));
    list.scrollTop = list.scrollHeight;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!list.classList.contains('is-scrolling') || shell.scrollTop ||
        list.lastElementChild.getBoundingClientRect().bottom > shell.getBoundingClientRect().bottom - 7)
      throw Error('Прокрутка списка проектов');
    await new Promise(resolve => setTimeout(resolve, 1400));
    if (list.classList.contains('is-scrolling') ||
        getComputedStyle(list).getPropertyValue('--scrollbar-thumb-visibility') !== '0%')
      throw Error('Полоса прокрутки не скрылась');
    extra.forEach(button => button.remove());
  `);
  await click('.project-menu summary');
  await selectProject('Пилот');
  await send('Page.reload');
  await waitFor('.chart-scroll');
  assert.equal(await has('.chart-row'), false);
  assert.equal(await has('.empty-map-action'), true);
  assert.equal(await evaluate("document.querySelector('#map-empty-title').textContent"), 'С чего начнём?');
  assert.equal(await evaluate(`(() => {
    const stickers = [...document.querySelectorAll('.map-empty-illustration span')];
    return stickers.length === 4 && !document.querySelector('.map-empty-content p').textContent.endsWith('.') &&
      stickers.every(item => {
        const style = getComputedStyle(item);
        const chip = document.querySelector('.team-filters [data-team="' + item.dataset.team + '"] .team-dot');
        return style.getPropertyValue('--team-color') === getComputedStyle(chip).getPropertyValue('--team-color') &&
          style.backgroundColor === getComputedStyle(chip).backgroundColor &&
          style.color === 'rgb(255, 255, 255)' && style.animationName === 'none' && item.scrollWidth <= item.clientWidth;
      });
  })()`), true);
  await click('.empty-stage-action');
  await setField('dialog [name=name]', 'Первый раздел');
  assert.equal(await has('dialog [name=description]'), false);
  await textButton('Создать', 'dialog button');
  assert.equal(await evaluate("document.querySelector('.stage-copy small').textContent"), '0 задач');
  const firstCardGap = () => evaluate(`(() => {
    const header = document.querySelector('.chart-head .labels-rail');
    const card = document.querySelector('.chart-head + .chart-row .section-cell');
    return card.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
  })()`);
  assert.equal(await firstCardGap(), 4);
  const firstStage = (await active()).map.nodes[0];
  assert.equal(firstStage.name, 'Первый раздел');
  assert.deepEqual(firstStage.modules, []);
  assert.equal(firstStage.description, undefined);
  assert.equal(await has('.export-button:disabled'), true);
  await moduleMenu(firstStage.id);
  assert.deepEqual(await menuSize('.row-epic .menu-icon'), projectItem);
  await textButton('Удалить раздел', '.menu[open] button');
  assert.equal(await has('.empty-map-action'), true);
  assert.equal(await has('.export-button:disabled'), true);
  assert.equal(await evaluate(`(() => {
    const rail = document.querySelector('.chart-head .labels-rail');
    return rail.offsetWidth === 0 && [...document.querySelectorAll('.team-filters [data-team]')].map(button => button.textContent.trim()).join(',') === 'Дизайн,Разработка,Аналитика,Большие данные';
  })()`), true);
  assert.equal(await has('.scale-month [aria-current=date]'), true);
  assert.equal((await read()).projects.length, 2);
  assert.equal((await active()).map.name, 'Пилот');
  assert.equal((await active()).versions[0].name, 'Версия 28.09.2026');
  await click('.project-actions summary');
  await textButton('Удалить проект', '.project-actions button');
  await textButton('Отмена', 'dialog button');
  assert.equal((await read()).projects.length, 2);

  await openModuleDraft('Черновик');
  assert.equal((await active()).map.nodes.length, 0);
  await click('.clear-name');
  assert.equal(await evaluate("document.querySelector('#module-editor-name').value"), '');
  assert.equal(await evaluate("document.activeElement.id"), 'module-editor-name');
  await textButton('Создать задачу', '.module-editor button');
  assert.equal(await evaluate(`(() => {
    const field = document.querySelector('#module-editor-name');
    const error = document.getElementById(field.getAttribute('aria-describedby'));
    return error.textContent === field.placeholder && getComputedStyle(field).borderColor === 'rgb(227, 37, 37)';
  })()`), true);
  await textButton('Отмена', '.module-editor button');
  assert.equal((await active()).map.nodes.length, 0);

  await openModuleDraft('Задача А');
  assert.equal(await has('dialog.module-create-dialog[open]'), true);
  assert.equal(await evaluate(`(() => {
    const modal = document.querySelector('.module-create-dialog');
    const modalStyle = getComputedStyle(modal);
    const cancel = getComputedStyle(modal.querySelector('.dialog-cancel'));
    const rect = modal.getBoundingClientRect();
    return Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1 &&
      Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 1 &&
      modalStyle.borderRadius === '48px' && cancel.borderWidth === '0px' &&
      getComputedStyle(modal.querySelector('header')).borderBottomWidth === '0px' &&
      getComputedStyle(modal.querySelector('h2')).fontSize === '20px' &&
      getComputedStyle(modal.querySelector('form')).rowGap === '24px';
  })()`), true);
  assert.equal(await evaluate('document.querySelectorAll(".team-switch[aria-checked=true]").length'), 4);
  assert.equal(await has('[aria-label="Удалить команду: Аналитика"], [aria-label="Название команды: Аналитика"]'), false);
  assert.deepEqual(await evaluate(`(() => {
    const field = document.querySelector('#module-editor-name');
    field.blur();
    const resting = getComputedStyle(field).borderColor;
    field.focus();
    return [resting, getComputedStyle(field).borderColor];
  })()`), ['rgba(0, 0, 0, 0)', 'rgb(216, 214, 220)']);
  const teamRowHeights = () => evaluate(`[...document.querySelectorAll('.module-team-setting')]
    .map(row => row.getBoundingClientRect().height)`);
  const initialRowHeights = await teamRowHeights();
  await click('.team-switch[aria-label="Аналитика"]');
  assert.deepEqual(await teamRowHeights(), initialRowHeights);
  assert.equal(new Set(initialRowHeights).size, 1);
  assert.equal(await evaluate(`(() => {
    const row = document.querySelector('.team-switch[aria-label="Аналитика"]').closest('.module-team-setting');
    const name = row.querySelector('.module-team-main').getBoundingClientRect();
    const owner = row.querySelector('.module-owner-field input');
    const toggle = row.querySelector('.team-switch').getBoundingClientRect();
    const title = document.querySelector('.module-teams legend');
    const text = row.querySelector('.preset-team-name');
    const center = rect => rect.top + rect.height / 2;
    return title.textContent === 'Команды' && getComputedStyle(title).fontSize === '16px' &&
      owner.labels.length === 0 && getComputedStyle(text).fontSize === getComputedStyle(owner).fontSize &&
      center(text.getBoundingClientRect()) === center(toggle) && center(owner.getBoundingClientRect()) === center(toggle) &&
      owner.placeholder === 'Введите ответственного' &&
      name.right <= owner.getBoundingClientRect().left && owner.getBoundingClientRect().right <= toggle.left;
  })()`), true);
  await setField('[aria-label="Ответственный: Аналитика"]', 'Ответственный за аналитику');
  await textButton('Добавить команду', '.module-teams button');
  await send('Input.insertText', {text: 'Черновик команды'});
  await send('Input.dispatchKeyEvent', {type:'keyDown', key:'Enter', code:'Enter', windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent', {type:'keyUp', key:'Enter', code:'Enter', windowsVirtualKeyCode:13});
  assert.equal(await evaluate(`(() => {
    const field = document.querySelector('.team-name-inline');
    const remove = document.querySelector('.team-remove');
    const owner = field.closest('.module-team-setting').querySelector('.module-owner-field input');
    return field.value === 'Черновик команды' && field !== document.activeElement &&
      getComputedStyle(field).borderWidth === '0px' &&
      getComputedStyle(field).backgroundColor === 'rgba(0, 0, 0, 0)' &&
      getComputedStyle(field).fontSize === getComputedStyle(owner).fontSize &&
      field.getBoundingClientRect().right <= remove.getBoundingClientRect().left &&
      remove.getBoundingClientRect().right <= owner.getBoundingClientRect().left &&
      getComputedStyle(remove, '::before').width === '16px';
  })()`), true);
  await setField('.team-name-inline', 'Дизайн');
  await textButton('Создать задачу', '.module-editor button');
  assert.equal(await has('.team-name-error'), true);
  await click('.team-remove');
  assert.equal(await has('[aria-label="Название новой команды"]'), false);
  await textButton('Добавить команду', '.module-teams button');
  await enterInline('[aria-label="Название новой команды"]', 'Команда пилота');
  assert.equal(await has('.team-switch[aria-label="Команда пилота"][aria-checked=true]'), true);
  await setField('[aria-label="Ответственный: Разработка"]', 'Ирина Волкова');
  await textButton('Создать задачу', '.module-editor button');
  assert.equal((await active()).map.teams.some((team) => team.name === 'Аналитика'), true);
  assert.equal(await firstCardGap(), 4);
  const first = (await active()).map.nodes[0];
  assert.equal(first.inactivePeriods.find(({ teamId }) => teamId === 'analytics').owner, 'Ответственный за аналитику');
  assert.equal(await has('.empty-map-action'), false);
  assert.equal(await has('.export-button:enabled'), true);
  await waitFor('.chart-scroll .row-track');
  await run(`
    const scroller = document.querySelector('.chart-scroll');
    const timeline = scroller.querySelector('.timeline-header');
    scroller.scrollLeft = scroller.scrollWidth;
    const remainder = scroller.getBoundingClientRect().right - timeline.getBoundingClientRect().right;
    if (remainder > 2) throw new Error('После конца шкалы осталось пустое место: ' + remainder);
    scroller.scrollLeft = 0;
  `);
  const frontendPeriod = first.periods.find((period) => period.teamId === 'development');
  const designPeriod = first.periods.find((period) => period.teamId === 'design');
  await textButton('Разработка', '.team-filters button');
  assert.equal(await has(row(frontendPeriod.id)), true);
  assert.equal(await has(row(designPeriod.id)), false);
  await textButton('Все команды', '.team-filters button');
  assert.equal(await has(row(designPeriod.id)), true);
  assert.equal(first.periods.length, 4);
  const design = first.periods[0],
    frontend = first.periods[1];
  assert.equal(await has(row(design.id) + ' .owner-button small'), false);
  assert.equal(await evaluate(`document.querySelector('${row(frontend.id)} .owner-button small').textContent`), 'Ирина Волкова');
  assert.equal(await has(row(design.id) + ' .range-trigger.range-placeholder'), true);
  const checkTeamColumns = () => evaluate(`(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const team = rect('.team-cell');
    const dates = rect('.date-fields');
    const status = rect('.status-cell');
    const dot = rect('.tree-team-indicator .team-dot');
    const chip = rect('.team-filters .team-dot');
    const caret = rect('.module-caret img');
    return [team.width, dates.left - team.right, status.left - dates.left,
      dot.width, dot.height, chip.width, chip.height,
      dot.left + dot.width / 2 - caret.left - caret.width / 2];
  })()`);
  const expectedColumns = [224, 4, 180, 8, 8, 8, 8, 0];
  assert.deepEqual(await checkTeamColumns(), expectedColumns);
  const alignment = await evaluate(`(() => {
    const title = document.querySelector('${row(first.id)} .module-name');
    const dot = document.querySelector('${row(design.id)} .team-name b');
    return dot.getBoundingClientRect().left - title.getBoundingClientRect().left - parseFloat(getComputedStyle(title).paddingLeft);
  })()`);
  assert.ok(Math.abs(alignment) <= 1, `Отступ команды отличается от отступа названия задачи на ${alignment}px`);
  await click(row(design.id) + ' .owner-add');
  assert.equal(await evaluate(`document.querySelector('${row(design.id)} .team-owner-input').placeholder`), 'Введите ответственного');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${row(design.id)} .team-owner-input')).borderRadius`), '0px');
  const ownerPlaceholderFits = () => evaluate(`(() => {
    const field = document.querySelector('${row(design.id)} .team-owner-input');
    const style = getComputedStyle(field, '::placeholder');
    const context = document.createElement('canvas').getContext('2d');
    context.font = style.fontSize + ' ' + style.fontFamily;
    return field.clientWidth >= context.measureText(field.placeholder).width;
  })()`);
  assert.equal(await ownerPlaceholderFits(), true);
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 780, deviceScaleFactor: 1, mobile: false });
  assert.equal(await ownerPlaceholderFits(), true);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 952, deviceScaleFactor: 1, mobile: false });
  await enterInline(row(design.id) + ' .team-owner-input', 'Очень длинное имя ответственного за работу команды');
  const ownerPoint = await evaluate(`(() => {
    const team = document.querySelector('${row(design.id)} .team-cell');
    const text = team.querySelector('.owner-name small');
    const remove = team.querySelector('.owner-remove');
    const rect = text.getBoundingClientRect();
    if (text.scrollWidth <= text.clientWidth || getComputedStyle(text).textOverflow !== 'ellipsis' ||
        remove.getBoundingClientRect().right > team.getBoundingClientRect().right ||
        getComputedStyle(remove).opacity !== '0') throw Error('Размер имени или кнопки удаления');
    return { x: rect.left + 5, y: rect.top + rect.height / 2 };
  })()`);
  await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...ownerPoint});
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${row(design.id)} .owner-remove')).opacity`), '1');
  await click(row(design.id) + ' .owner-name');
  await setField(row(design.id) + ' .team-owner-input', 'Анна');
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  assert.equal(await evaluate(`new Promise(resolve => requestAnimationFrame(() =>
    resolve(!document.activeElement.closest('.row-team'))))`), true);
  assert.equal((await active()).map.nodes[0].periods[0].owner, 'Анна');
  await click(row(design.id) + ' .owner-remove');
  assert.equal((await active()).map.nodes[0].periods[0].owner, '');
  await click(row(design.id) + ' .owner-add');
  await enterInline(row(design.id) + ' .team-owner-input', 'Анна Петрова');
  assert.equal(await evaluate(`(() => {
    const team = document.querySelector('${row(design.id)} .team-text');
    const name = team.querySelector('.team-name b').getBoundingClientRect();
    const owner = team.querySelector('.owner-name small');
    const rect = owner.getBoundingClientRect();
    return Math.abs(name.left - rect.left) < 1 && rect.top >= name.bottom &&
      getComputedStyle(owner).whiteSpace === 'nowrap';
  })()`), true);
  assert.equal(await has(row(design.id) + ' .team-row-menu'), false);
  assert.equal(await evaluate(`document.querySelector('${row(design.id)} .owner-button small').textContent`), 'Анна Петрова');
  await dragRow(design.id, row(frontend.id));
  assert.equal((await active()).map.nodes[0].periods[1].owner, 'Анна Петрова');

  const configure = async () => {
    await moduleMenu(first.id);
    await textButton('Редактировать команды', row(first.id) + ' button');
  };
  await click(row(first.id) + ' .row-track');
  assert.equal(await has(row(design.id)), false);
  assert.equal(await has('dialog[open]'), false);
  await click(row(first.id) + ' .module-name');
  assert.equal(await has(row(design.id)), true);
  const moduleGeometry = () => evaluate(`(() => {
    const card = document.querySelector('${row(first.id)} .section-cell');
    const { top, height } = card.getBoundingClientRect();
    const offsets = ['.grip', '.module-caret', '.module-name', '.module-count', '.menu-icon summary']
      .map((selector) => card.querySelector(selector).getBoundingClientRect().top - top);
    return { height, offsets };
  })()`);
  const withoutDescription = await moduleGeometry();
  await moduleMenu(first.id);
  assert.deepEqual(await menuSize('.row-module .menu-icon'), projectItem);
  await textButton('Переименовать', row(first.id) + ' .menu button');
  assert.equal(await evaluate("document.querySelector('dialog [name=name]').value"), 'Задача А');
  assert.equal(await has('dialog .module-teams'), false);
  await setField('dialog [name=name]', 'Задача А переименована');
  await setField('dialog [name=description]', 'Первая строка\nВторая строка\nТретья строка\nЧетвертая строка');
  await textButton('Сохранить', 'dialog button');
  assert.equal((await active()).map.nodes[0].name, 'Задача А переименована');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${row(first.id)} .module-description')).webkitLineClamp`), '3');
  const withDescription = await moduleGeometry();
  assert.deepEqual(withDescription.offsets, withoutDescription.offsets);
  assert.equal(await evaluate(`(() => {
    const description = document.querySelector('${row(first.id)} .module-description');
    const team = document.querySelector('${row(design.id)} .team-name b');
    return getComputedStyle(description).fontSize === getComputedStyle(team).fontSize &&
      description.getBoundingClientRect().height === ${withDescription.height - withoutDescription.height};
  })()`), true);
  await run("document.querySelector('.undo-button').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));");
  await waitFor('.roadmap-tooltip:popover-open');
  assert.equal(await evaluate(`(() => {
    const tooltip = document.querySelector('.roadmap-tooltip');
    return tooltip.textContent === 'Отменить действие' &&
      getComputedStyle(tooltip).fontFamily.includes('Moscow Sans W') &&
      getComputedStyle(tooltip).backgroundColor === 'rgb(7, 7, 7)' &&
      getComputedStyle(tooltip).color === 'rgb(255, 255, 255)' &&
      getComputedStyle(tooltip).boxShadow !== 'none';
  })()`), true);
  await run("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));");
  const before = (await active()).map;
  await configure();
  assert.equal(await has('dialog.module-create-dialog[open] .module-teams'), true);
  assert.equal(await evaluate(`document.querySelector('[aria-label="Ответственный: Дизайн"]').value`), 'Анна Петрова');
  assert.equal(await has('.topbar .workspace-primary:disabled'), true);
  assert.equal(await has('.project-menu button:enabled'), false);
  assert.equal(await has('.version-menu button:enabled'), false);
  await click('.team-switch[aria-label="Дизайн"]');
  assert.equal(await has('#module-editor-name'), false);
  assert.deepEqual((await active()).map, before);
  await textButton('Отмена', '.module-editor button');
  assert.deepEqual((await active()).map, before);
  await configure();
  assert.equal(await has('[aria-label="Название команды: Команда пилота"]'), true);
  await click('[aria-label="Удалить команду: Команда пилота"]');
  await textButton('Вернуть', '.module-editor button');
  assert.equal(await has('.team-switch[aria-label="Команда пилота"][aria-checked=true]'), true);
  await click('[aria-label="Удалить команду: Команда пилота"]');
  await textButton('Сохранить', '.module-editor button');
  assert.equal((await active()).map.teams.some((team) => team.name === 'Команда пилота'), false);
  await click('.undo-button[data-tooltip="Отменить действие"]');
  assert.deepEqual((await active()).map, before);

  await openModuleDraft('Задача Б');
  const selected = await evaluate(
    '[...document.querySelectorAll(".team-switch[aria-checked=true]")].map(item=>item.getAttribute("aria-label"))',
  );
  assert.deepEqual(selected, ['Дизайн', 'Разработка', 'Аналитика', 'Большие данные']);
  assert.equal(await has('.team-switch[aria-label="Команда пилота"][aria-checked=false]'), true);
  await textButton('Создать задачу', '.module-editor button');
  const second = (await active()).map.nodes[1];

  await moduleMenu(first.id);
  await textButton('Дублировать', '.menu[open] button');
  const copy = (await active()).map.nodes[1];
  await click(row(first.id) + ' .module-caret');
  assert.equal(await evaluate(`document.querySelector('${row(copy.id)} .section-cell').getBoundingClientRect().top -
    document.querySelector('${row(first.id)} .section-cell').getBoundingClientRect().bottom`), 4);
  await click(row(first.id) + ' .module-caret');
  assert.notEqual(copy.periods[1].id, design.id);
  await moduleMenu(copy.id);
  await textButton('Удалить задачу', '.menu[open] button');
  await textButton('Удалить задачу', 'dialog button');
  assert.equal((await active()).map.nodes.some((node) => node.id === copy.id), false);
  await click('.undo-button[data-tooltip="Отменить действие"]');
  assert.equal((await active()).map.nodes.some((node) => node.id === copy.id), true);
  await moduleMenu(copy.id);
  await textButton('Добавить в раздел', '.menu[open] button');
  assert.equal(await has('dialog select'), false);
  assert.equal(await has('dialog [name=description]'), false);
  await setField('dialog [name=name]', 'Раздел');
  await submit();
  const epic = (await active()).map.nodes.find((node) => node.kind === 'epic');
  assert.equal(await evaluate("document.querySelector('.stage-copy small').textContent"), '1 задача');
  await moduleMenu(epic.id);
  await textButton('Редактировать раздел', '.menu[open] button');
  assert.equal(await evaluate("document.querySelector('dialog [name=name]').value"), 'Раздел');
  assert.equal(await has('dialog [name=description]'), false);
  await submit();
  assert.equal(await has('.stage-copy .module-description'), false);
  assert.equal(await evaluate(`(() => {
    const stage = document.querySelector('.row-epic');
    const track = getComputedStyle(stage.querySelector('.row-track'));
    if (track.backgroundColor !== 'rgba(0, 0, 0, 0)' || track.borderTopWidth !== '0px') return -1;
    const next = stage.nextElementSibling;
    const rect = (row, selector) => row.querySelector(selector).getBoundingClientRect();
    const stageTitle = rect(stage, '.stage-copy > span');
    const moduleTitle = rect(next, '.module-name');
    const team = next.nextElementSibling;
    const rootTeam = document.querySelector('.row-team:not(.nested)');
    const card = row => getComputedStyle(row.querySelector('.section-cell'));
    const divider = getComputedStyle(document.querySelector('.chart-head .timeline-header')).borderBottomColor;
    const nested = [...document.querySelectorAll('.chart-row.nested')];
    const middle = (rect(stage, '.section-cell').left + rect(next, '.section-cell').left) / 2;
    const arrow = rect(stage, '.module-caret img');
    const grip = rect(next, '.grip img');
    if (grip.left + grip.width / 2 !== arrow.left + arrow.width / 2)
      throw Error('Центры стрелки раздела и иконки перемещения задачи не совпадают');
    for (const row of [stage, ...nested]) {
      if (row !== stage) {
        const line = rect(row, '.nesting-line');
        if (getComputedStyle(row.querySelector('.nesting-line')).backgroundColor !== divider ||
            line.width !== 1 || line.left + line.width / 2 !== middle ||
            line.height !== row.getBoundingClientRect().height)
          throw Error('Линия вложенности');
      }
      for (const cell of row.children) {
        const line = getComputedStyle(cell, '::after');
        if ((line.height === '1px' && line.backgroundColor === divider) !== (row === nested.at(-1) && cell.matches('.row-track')))
          throw Error('Нижняя граница раздела');
      }
    }
    if (stage.querySelector('.module-caret img').src !== next.querySelector('.module-caret img').src ||
        rect(next, '.module-caret').left - rect(stage, '.module-caret').left !== 24 ||
        card(stage).backgroundColor !== card(next).backgroundColor ||
        moduleTitle.left - stageTitle.left !== 24 ||
        rect(team, '.team-name b').left - rect(rootTeam, '.team-name b').left !== 24 ||
        rect(team, '.date-fields').left !== rect(rootTeam, '.date-fields').left ||
        rect(team, '.status-cell').left !== rect(rootTeam, '.status-cell').left ||
        rect(next, '.section-cell').left - rect(stage, '.section-cell').left !== 24 ||
        stageTitle.top - stage.getBoundingClientRect().top !== moduleTitle.top - next.getBoundingClientRect().top ||
        [...stage.querySelectorAll('.stage-copy small')].some(item => getComputedStyle(item).color !== getComputedStyle(next.querySelector('.module-count')).color))
      throw Error('Выравнивание или цвет текста раздела');
    for (const selector of ['.grip', '.menu-icon summary']) {
      if (rect(stage, selector).top !== stageTitle.top || rect(next, selector).top !== moduleTitle.top)
        throw Error('Выравнивание ' + selector);
    }
    return next.querySelector('.section-cell').getBoundingClientRect().top -
      stage.querySelector('.section-cell').getBoundingClientRect().bottom;
  })()`), 4);
  await click(row(epic.id) + ' .module-caret');
  assert.equal(await has(row(epic.id) + ' .module-caret img[src$="tree-module-right.svg"]'), true);
  assert.equal(await has(row(copy.id)), false);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.row-epic .row-track'), '::after').height"), '1px');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.row-epic .labels-rail'), '::after').content"), 'none');
  await click(row(epic.id) + ' .section-title');
  await moduleMenu(epic.id);
  await textButton('Редактировать раздел', '.menu[open] button');
  await setField('dialog [name=name]', 'Первый раздел');
  await textButton('Сохранить', 'dialog button');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id).name, 'Первый раздел');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id).modules[0].id, copy.id);
  await dragRow(copy.id, '.bottom-row');
  assert.equal((await active()).map.nodes.at(-1).id, copy.id);
  await moduleMenu(copy.id);
  await textButton('Добавить в раздел', '.menu[open] button');
  assert.equal(await has('dialog [name=name]'), false);
  await textButton('Добавить', 'dialog button');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id).modules[0].id, copy.id);
  await dragRow(copy.id, '.bottom-row');
  const lastTeamOfFirst = (await active()).map.nodes.find((node) => node.id === first.id).periods.at(-1).id;
  await dragRow(copy.id, row(lastTeamOfFirst), 'after', row(lastTeamOfFirst) + '.drop-after');
  assert.equal((await active()).map.nodes[1].id, copy.id);
  await dragRow(copy.id, row(epic.id), 'inside', row(epic.id) + '.drop-inside .stage-drop-hint');
  assert.equal(
    (await active()).map.nodes.find((node) => node.id === epic.id).modules[0]
      .id,
    copy.id,
  );

  await moduleMenu(epic.id);
  await textButton('Удалить раздел', '.menu[open] button');
  await textButton('Удалить только раздел', 'dialog button');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id), undefined);
  assert.equal((await active()).map.nodes.some((node) => node.id === copy.id), true);
  await moduleMenu(copy.id);
  await textButton('Добавить в раздел', '.menu[open] button');
  await setField('dialog [name=name]', 'Удаляемый раздел');
  await submit();
  const disposable = (await active()).map.nodes.find((node) => node.kind === 'epic');
  await click(row(disposable.id) + ' .stage-add');
  await enterInline('#module-editor-name', 'Задача внутри раздела');
  await textButton('Создать задачу', '.module-editor button');
  assert.equal((await active()).map.nodes.find((node) => node.id === disposable.id).modules.at(-1).name, 'Задача внутри раздела');
  await dragRow(disposable.id, row(first.id));
  assert.equal((await active()).map.nodes[1].id, disposable.id);
  await moduleMenu(disposable.id);
  await textButton('Удалить раздел', '.menu[open] button');
  await textButton('Удалить раздел и задачи', 'dialog button');
  assert.equal(await has(row(copy.id)), false);
  assert.equal(await has(row(disposable.id)), false);

  const localToday = await evaluate(
    'new Date(new Date().getTime()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)',
  );
  await selectRange(design.id, localToday, localToday);
  await waitFor(row(design.id) + ' .warning');
  assert.equal(
    await evaluate(
      `document.querySelector('${row(design.id)} .duration').textContent`,
    ),
    '1 день',
  );
  await click(row(design.id) + ' .status-menu summary');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${row(design.id)} .status-menu .menu-items')).borderRadius`), '20px');
  await textButton('В процессе', row(design.id) + ' .status-menu button');
  assert.equal(await has(row(design.id) + ' .warning'), false);
  await comment(design.id, 'Первая выноска');
  assert.equal(await has(row(design.id) + ' .comment-dot'), true);
  await checkDot('.comment-dot');
  await click(row(design.id) + ' .comment-control > button');
  assert.equal(await evaluate(`document.querySelector('${row(design.id)} .comment-tip span').textContent`), 'Первая выноска');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${row(design.id)} .comment-tip')).borderRadius`), '20px');
  const beforeCommentDelete = (await active()).map;
  await click(row(design.id) + ' .comment-tip button');
  assert.equal(await evaluate(`(() => {
    const button = document.querySelector('.comment-delete');
    return getComputedStyle(button).color === 'rgb(227, 37, 37)' &&
      button.getBoundingClientRect().left < document.querySelector('.dialog-actions .dialog-cancel').getBoundingClientRect().left;
  })()`), true);
  await textButton('Удалить комментарий', 'dialog button');
  assert.equal(await has('dialog[open]'), false);
  assert.equal(await has(row(design.id) + ' .comment-dot'), false);
  assert.equal((await active()).map.nodes[0].periods.find(item => item.id === design.id).comment, '');
  await click('.undo-button');
  assert.deepEqual((await active()).map, beforeCommentDelete);
  await comment(second.periods[0].id, 'Вторая выноска');

  await textButton('Сегодня');
  const beforePeriodMove = (await active()).map;
  const barText = await evaluate(`document.querySelector('${row(design.id)} .period-bar').dataset.tooltip`);
  assert.equal(barText.split('\n')[1], 'Ответственный: Анна Петрова');
  await pointerDrag(row(design.id) + ' .period-bar', 30);
  assert.notDeepEqual((await active()).map, beforePeriodMove);
  await click('.undo-button[aria-label="Отменить действие"]');
  assert.deepEqual((await active()).map, beforePeriodMove);
  await run("document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'z', code: 'KeyZ' }));");
  assert.equal((await active()).map.nodes.find((node) => node.id === second.id).periods[0].comment, '');
  await run("document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, metaKey: true, key: 'z', code: 'KeyZ' }));");
  assert.equal((await active()).map.nodes[0].periods.find((period) => period.id === design.id).comment, '');
  assert.equal(await has('.undo-button:disabled'), true);
  await comment(design.id, 'Первая выноска');
  await comment(second.periods[0].id, 'Вторая выноска');
  await pointerDrag(row(design.id) + ' .period-bar', 30);
  const shifted = (await active()).map.nodes[0].periods.find(
    (item) => item.id === design.id,
  );
  assert.notEqual(shifted.start, localToday);
  assert.equal(shifted.start, shifted.end);
  const lastDate = await evaluate(`(() => {
    const end = new Date('${localToday}T00:00:00Z');
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    end.setUTCDate(end.getUTCDate() - 1);
    return end.toISOString().slice(0, 10);
  })()`);
  await selectRange(design.id, shifted.start, lastDate);
  await run(`
    const edge = document.querySelector(${JSON.stringify(row(design.id) + ' [data-edge=end]')});
    edge.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  `);
  assert.ok((await active()).map.nodes[0].periods.find((item) => item.id === design.id).end > lastDate);
  await textButton('Сегодня');
  assert.ok(
    await evaluate(`(()=>{
    const rail=document.querySelector('.chart-head .labels-rail').getBoundingClientRect();
    const cell=document.querySelector('[aria-current=date]').getBoundingClientRect();
    const scroller = document.querySelector('.chart-scroll').getBoundingClientRect();
    return cell.left >= rail.right - 2 && cell.right <= scroller.right + 2;
  })()`),
  );

  const dayPoint = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('button[aria-current=date]').getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...dayPoint });
  assert.equal(await evaluate(`(() => {
    const date = document.querySelector('button[aria-current=date]');
    return date.dataset.tooltip === 'Добавить событие' &&
      getComputedStyle(date.querySelector('.day-number')).display === 'none' &&
      getComputedStyle(date.querySelector('.day-add-icon')).display === 'grid' &&
      getComputedStyle(date.querySelector('.day-add-icon')).color === 'rgb(0, 0, 0)';
  })()`), true);
  assert.equal(await evaluate(`(() => {
    const row = document.querySelector('.row-team');
    const rail = getComputedStyle(row.querySelector('.labels-rail'));
    const backdrop = document.querySelector('.rail-backdrop');
    return rail.backgroundColor === 'rgba(0, 0, 0, 0)' && rail.boxShadow === 'none' &&
      getComputedStyle(backdrop, '::before').backgroundColor === 'rgb(255, 255, 255)' &&
      getComputedStyle(backdrop, '::after').boxShadow !== 'none' &&
      getComputedStyle(row.querySelector('.row-track')).isolation === 'isolate';
  })()`), true);

  await textButton('Добавить событие');
  assert.equal(await has('.event-delete'), false);
  const dateButton = '.event-date-field button';
  assert.equal(await has('.event-date-field input:not([type=hidden])'), false);
  await run(`document.querySelector('${dateButton}').focus()`);
  await send('Input.insertText', {text: '01.01.2030'});
  assert.equal(await evaluate(`document.querySelector('${dateButton}').textContent`), localToday.split('-').reverse().join('.'));
  await click(dateButton);
  await waitFor('.event-calendar:popover-open');
  await click('.event-calendar [data-calendar=next]');
  const anotherDay = await evaluate(`document.querySelector('.event-calendar [data-calendar-date$="-15"]').dataset.calendarDate`);
  await click('.event-calendar [data-calendar-date$="-15"]');
  assert.equal(await evaluate('document.querySelector("dialog [name=date]").value'), anotherDay);
  await click(dateButton);
  assert.deepEqual(await evaluate(`(() => {
    const button = document.querySelector('.event-calendar [data-calendar=reset]');
    return [button.textContent, getComputedStyle(button).color, getComputedStyle(button).borderWidth];
  })()`), ['Сбросить дату', 'rgba(7, 7, 7, 0.58)', '0px']);
  await click('.event-calendar [data-calendar=reset]');
  assert.deepEqual(await evaluate(`(() => {
    const label = document.querySelector('.event-date-field .muted');
    return [label.textContent, getComputedStyle(label).color];
  })()`), ['Выберите дату', 'rgba(7, 7, 7, 0.58)']);
  assert.equal(await evaluate('document.querySelector("dialog [name=date]").value'), '');
  await setField('dialog [name=name]', 'Встреча');
  await submit();
  await waitFor('.event-calendar:popover-open');
  await click('.event-calendar [data-calendar=today]');
  assert.equal(await evaluate('document.querySelector("dialog [name=date]").value'), localToday);
  await setField('dialog [name=name]', 'Встреча');
  await submit();
  await click('button[aria-current=date]');
  assert.equal(
    await evaluate('document.querySelector("dialog [name=date]").value'),
    localToday,
  );
  await setField('dialog [name=name]', 'Проверка');
  await submit();
  assert.equal((await active()).map.events.length, 2);
  assert.equal(await has('.event-row'), false);
  assert.equal(await has('.timeline-events > .day-event-marker'), true);
  assert.equal(await evaluate(`(() => {
    const marker = document.querySelector('.day-event-marker').getBoundingClientRect();
    const header = document.querySelector('.timeline-header').getBoundingClientRect();
    const guides = document.querySelectorAll('.map-event-guides .event-date-line');
    const line = guides[0];
    const guide = line.getBoundingClientRect();
    return marker.width === 6 && marker.height === 6 && guides.length === 1 && guide.height > 100 &&
      Math.abs(marker.top + marker.height / 2 - header.bottom) < 1 &&
      Math.abs(marker.left + marker.width / 2 - guide.left - guide.width / 2) < 1 &&
      getComputedStyle(line).backgroundSize === '2px 8px';
  })()`), true);
  assert.equal(await has('.row-track .today-line'), true);
  // Проверяем сразу после сдвига, до обработки scroll в следующем кадре.
  assert.equal(await evaluate(`(async () => {
    const panel = document.querySelector('.visual-map');
    const rail = panel.querySelector('.chart-head .labels-rail');
    const flag = panel.querySelector('.event-tag-menu summary');
    const initial = panel.scrollLeft;
    const edge = rail.getBoundingClientRect().right;
    const start = initial + flag.getBoundingClientRect().left - edge;
    try {
      for (let i = 0; i < 24; i++) {
        panel.scrollLeft = start + [-24, 180, 12, 96][i % 4];
        const rect = flag.getBoundingClientRect();
        const y = rect.top + rect.height / 2;
        for (const x of [rect.left + 2, rect.right - 2]) {
          const hit = document.elementFromPoint(x, y);
          if (flag.contains(hit) !== (x >= edge)) return false;
        }
        await new Promise(requestAnimationFrame);
      }
      return true;
    } finally {
      panel.scrollLeft = initial;
    }
  })()`), true);
  await click('.event-tag-menu summary');
  await textButton(`Проверка · ${localToday.split('-').reverse().join('.')}`, '.event-tag-menu button');
  assert.equal(await evaluate(`document.querySelector('dialog [name=name]').value`), 'Проверка');
  assert.equal(await evaluate(`(() => {
    const del = document.querySelector('.event-delete');
    return getComputedStyle(del).color === 'rgb(227, 37, 37)' &&
      del.getBoundingClientRect().left < document.querySelector('.dialog-actions .dialog-cancel').getBoundingClientRect().left;
  })()`), true);
  await click(dateButton);
  await click('.event-calendar [data-calendar=next]');
  await click('.event-calendar [data-calendar-date$="-15"]');
  await submit();
  const eventsBeforeDelete = (await active()).map.events;
  assert.equal(eventsBeforeDelete.find(item => item.name === 'Проверка').date, anotherDay);
  await textButton('Проверка', '.event-tag');
  await click('.event-delete');
  assert.deepEqual((await active()).map.events.map(item => item.name), ['Встреча']);
  await click('.undo-button');
  assert.deepEqual((await active()).map.events, eventsBeforeDelete);
  // Сохраняем событие следующего месяца внутри печатного диапазона.
  assert.ok(anotherDay >= shifted.start && anotherDay <= lastDate);

  await click('.project-actions summary');
  await textButton('Сохранить версию');
  await setField('dialog [name=name]', 'Исходная карта');
  await submit();
  await comment(design.id, 'Новый комментарий');
  const saved = (await active()).versions[0];
  assert.equal(
    saved.map.nodes[0].periods.find((item) => item.id === design.id).comment,
    'Первая выноска',
  );
  const headerMetrics = () => evaluate(`['.title-group', '.version-icon', '.dataset-toolbar'].map(selector => {
    const { top, height } = document.querySelector(selector).getBoundingClientRect();
    return [top, height];
  })`);
  const workingHeader = await headerMetrics();
  assert.equal(await has('.version-menu + .project-actions'), true);
  await click('.version-menu summary');
  await run(`[...document.querySelectorAll('.version-menu button')].find(button => button.querySelector('span')?.textContent === 'Исходная карта').click();`);
  await checkDot('.version-dot');
  assert.equal(await has('.version-menu + .version-actions'), true);
  await run(`(() => {
    const title = document.querySelector('.title-group h1');
    title.textContent = 'Длинное название проекта '.repeat(4);
  })()`);
  assert.deepEqual(await headerMetrics(), workingHeader);
  await run(`(() => {
    const title = document.querySelector('.title-group h1');
    title.textContent = title.title;
  })()`);
  assert.deepEqual(await headerMetrics(), workingHeader);
  assert.deepEqual(await checkTeamColumns(), expectedColumns);
  assert.equal(await evaluate('document.querySelector(".version-badge").textContent'), 'Исходная карта');
  assert.equal(await has('.add-module'), false);
  await click('.scale-menu summary');
  await textButton('Вся карта', '.scale-menu button');
  await run('window.print=()=>{throw Error("Открылось окно печати")};');
  await click('.dataset-toolbar [data-team=design]');
  await textButton('Экспорт в PDF');
  await waitFor('.export-preview .print-sheet');
  assert.equal(await has('dialog [data-team=design][aria-pressed=true]'), true);
  assert.equal(await has('dialog .export-comments input:checked'), true);
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog .row-team')].every(row =>
    row.querySelector('.team-cell').textContent.includes('Дизайн'))`), true);
  await textButton('Все команды', 'dialog .team-filters button');
  assert.equal(await evaluate('document.querySelectorAll("dialog .print-comment").length'), 2);
  assert.equal(await evaluate(`(() => {
    const preview = document.querySelector('.export-preview').getBoundingClientRect();
    const sheet = document.querySelector('dialog .print-sheet').getBoundingClientRect();
    return sheet.width > 800 && Math.abs(sheet.width / sheet.height - 16 / 9) < 0.001 &&
      sheet.width <= preview.width + 1 && sheet.height <= preview.height + 1;
  })()`), true);
  await click('dialog .export-comments input');
  assert.equal(await has('dialog .print-comment'), false);
  await click('dialog [data-team=design]');
  await pdf();
  assert.equal(await has('.dataset-toolbar [data-team=design][aria-pressed=true]'), true);
  await textButton('Все команды', '.dataset-toolbar .team-filters button');
  await click('.version-menu summary');
  await textButton('Рабочая карта', '.version-menu button');
  assert.deepEqual(await headerMetrics(), workingHeader);
  await click('.scale-menu summary');
  await textButton('Квартал', '.scale-menu button');
  await textButton('Экспорт в PDF');
  await click('dialog [data-team=design]');
  await click('dialog .dialog-cancel');
  assert.equal(await has('.dataset-toolbar [data-team][aria-pressed=true]'), false);
  await textButton('Экспорт в PDF');
  assert.equal(await has('dialog .export-comments input:checked'), true);
  assert.equal(
    await evaluate(
      '[...document.querySelectorAll(".row-track .print-comment")].map(note => note.textContent).join(" ").includes("Новый комментарий")',
    ),
    true,
  );
  await pdf();
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.team-filters .team-dot, .workspace-pill .workspace-icon, .scale-menu > summary .workspace-icon')]
    .filter(icon => icon.offsetWidth).map(icon => {
      const parent = icon.parentElement.getBoundingClientRect();
      const rect = icon.getBoundingClientRect();
      return [icon.parentElement.className, rect.top + rect.height / 2 - parent.top - parent.height / 2];
    }).filter(([, offset]) => offset !== 0)`), []);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.team-filters [data-team]')).columnGap"), '6px');
  for (const { id } of first.periods) {
    await click(row(id) + ' .status-menu summary');
    await textButton('Готово', row(id) + ' .status-menu button');
  }
  assert.deepEqual(await evaluate(`(() => {
    const label = document.querySelector('${row(first.id)} .module-count');
    const status = document.querySelector('${row(design.id)} .status-menu summary');
    return [label.textContent, label.getBoundingClientRect().left - status.getBoundingClientRect().left,
      getComputedStyle(label).color === getComputedStyle(status).color &&
      getComputedStyle(label).backgroundColor === getComputedStyle(status).backgroundColor &&
      getComputedStyle(status).backgroundColor === 'rgb(229, 246, 232)'];
  })()`), ['Готово', 0, true]);
  const workingMap = (await active()).map;
  await click('.version-menu summary');
  await click('.version-menu button:nth-child(2)');
  await click('.version-actions summary');
  await textButton('Удалить версию', '.version-actions button');
  await textButton('Отмена', 'dialog button');
  assert.equal((await active()).versions[0].id, saved.id);
  await click('.version-actions summary');
  await textButton('Удалить версию', '.version-actions button');
  assert.deepEqual(await evaluate(`(() => {
    const style = getComputedStyle(document.querySelector('dialog button[type=submit]'));
    return [style.backgroundColor, style.color];
  })()`), ['rgb(227, 37, 37)', 'rgb(255, 255, 255)']);
  await submit();
  assert.equal(await has('.version-dot'), false);
  assert.equal((await active()).versions.some(v => v.id === saved.id), false);
  assert.deepEqual((await active()).map, workingMap);
  await selectProject('Аналитика');
  await click('.project-actions summary');
  await textButton('Удалить проект', '.project-actions button');
  await submit();
  assert.equal((await read()).projects.length, 1);
  assert.equal((await active()).map.name, 'Пилот');
  assert.deepEqual(errors, []);
  console.log(
    'Chrome: два проекта, перезагрузка, команды, дублирование, перенос строк и полос, события, снимок и одностраничный PDF 16:9 проверены.',
  );
} finally {
  await send('Browser.setDownloadBehavior', { behavior: 'default' }).catch(() => {});
  if (original !== undefined)
    await run(
      original === null
        ? `localStorage.removeItem('${STORAGE_KEY}');`
        : `localStorage.setItem('${STORAGE_KEY}',${JSON.stringify(original)});`,
    ).catch(() => {});
  ws.close();
}

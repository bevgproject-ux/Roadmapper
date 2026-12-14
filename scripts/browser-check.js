// Запускай только с отдельным тестовым профилем Chrome на порту 9222.
// Проверка создает проекты и восстанавливает локальные данные в конце.
import assert from 'node:assert/strict';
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
const selectProject = async (name) => {
  await click('.project-menu summary');
  await textButton(name, '.project-menu button');
};
const enterInline = async (selector, value) => {
  await send('Input.insertText', { text: value });
  await run(`document.querySelector(${JSON.stringify(selector)}).blur();`);
};
const openModuleDraft = async (name) => {
  if (await has('.empty-map-action')) await click('.empty-map-action');
  else await textButton('Добавить модуль', '.bottom-row button');
  await waitFor('#module-editor-name');
  assert.equal(await evaluate(`(() => {
    const modal = document.querySelector('dialog[open]');
    const panel = getComputedStyle(modal);
    const backdrop = getComputedStyle(modal, '::backdrop');
    return panel.borderRadius === '48px' && panel.boxShadow !== 'none' &&
      backdrop.backdropFilter === 'blur(7px)' && backdrop.backgroundImage.startsWith('linear-gradient');
  })()`), true);
  assert.equal(await evaluate('document.activeElement.placeholder'), 'Введите название модуля');
  await enterInline('#module-editor-name', name);
};
const comment = async (id, text) => {
  await click(row(id) + ' .comment-control > button');
  if (await has(row(id) + ' .comment-tip button')) await click(row(id) + ' .comment-tip button');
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
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x + dx,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
}
async function pdf() {
  const result = await send('Page.printToPDF', {
    preferCSSPageSize: true,
    printBackground: true,
  });
  const content = Buffer.from(result.data, 'base64').toString('latin1');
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
  await waitFor('.topbar');
  original = await evaluate(`localStorage.getItem('${STORAGE_KEY}')`);
  await run(`localStorage.removeItem('${STORAGE_KEY}');`);
  await send('Page.reload');
  await waitFor('.empty-workspace');

  await createProject('Пилот');
  await createProject('Аналитика');
  await selectProject('Пилот');
  await send('Page.reload');
  await waitFor('.chart-scroll');
  assert.equal(await has('.chart-row'), false);
  assert.equal(await has('.empty-map-action'), true);
  assert.equal(await evaluate("document.querySelector('#map-empty-title').textContent"), 'С чего начнём?');
  assert.equal(await evaluate("document.querySelectorAll('.map-empty-illustration [data-team]').length"), 4);
  await click('.empty-stage-action');
  await setField('dialog [name=name]', 'Первый этап');
  await textButton('Создать', 'dialog button');
  const firstStage = (await active()).map.nodes[0];
  assert.equal(firstStage.name, 'Первый этап');
  assert.deepEqual(firstStage.modules, []);
  assert.equal(await has('.export-button:disabled'), true);
  await moduleMenu(firstStage.id);
  await textButton('Удалить этап', '.menu[open] button');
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
  await textButton('Создать модуль', '.module-editor button');
  assert.equal(await evaluate(`(() => {
    const field = document.querySelector('#module-editor-name');
    const error = document.getElementById(field.getAttribute('aria-describedby'));
    return error.textContent === field.placeholder && getComputedStyle(field).borderColor === 'rgb(227, 37, 37)';
  })()`), true);
  await textButton('Отмена', '.module-editor button');
  assert.equal((await active()).map.nodes.length, 0);

  await openModuleDraft('Модуль А');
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
    return owner.labels[0].textContent === 'Ответственный (опционально)' &&
      owner.placeholder === 'Введите ответственного' &&
      name.right <= owner.getBoundingClientRect().left && owner.getBoundingClientRect().right <= toggle.left;
  })()`), true);
  await setField('[aria-label="Ответственный: Аналитика"]', 'Ответственный за аналитику');
  await textButton('Добавить команду', '.module-teams button');
  await enterInline('[aria-label="Название новой команды"]', 'Черновик команды');
  assert.equal(await has('.clear-team-name'), true);
  await click('.clear-team-name');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Название новой команды\"]').value"), '');
  await click('[aria-label="Отменить добавление команды"]');
  assert.equal(await has('[aria-label="Название новой команды"]'), false);
  await textButton('Добавить команду', '.module-teams button');
  await enterInline('[aria-label="Название новой команды"]', 'Команда пилота');
  assert.equal(await has('.team-switch[aria-label="Команда пилота"][aria-checked=true]'), true);
  await setField('[aria-label="Ответственный: Разработка"]', 'Ирина Волкова');
  await textButton('Создать модуль', '.module-editor button');
  assert.equal((await active()).map.teams.some((team) => team.name === 'Аналитика'), true);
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
  const alignment = await evaluate(`(() => {
    const title = document.querySelector('${row(first.id)} .module-name');
    const dot = document.querySelector('${row(design.id)} .team-name b');
    return dot.getBoundingClientRect().left - title.getBoundingClientRect().left - parseFloat(getComputedStyle(title).paddingLeft);
  })()`);
  assert.ok(Math.abs(alignment) <= 1, `Отступ команды отличается от отступа названия модуля на ${alignment}px`);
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
  await textButton('Переименовать', row(first.id) + ' .menu button');
  assert.equal(await evaluate("document.querySelector('dialog [name=name]').value"), 'Модуль А');
  assert.equal(await has('dialog .module-teams'), false);
  await setField('dialog [name=name]', 'Модуль А переименован');
  await setField('dialog [name=description]', 'Первая строка\nВторая строка\nТретья строка\nЧетвертая строка');
  await textButton('Сохранить', 'dialog button');
  assert.equal((await active()).map.nodes[0].name, 'Модуль А переименован');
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

  await openModuleDraft('Модуль Б');
  const selected = await evaluate(
    '[...document.querySelectorAll(".team-switch[aria-checked=true]")].map(item=>item.getAttribute("aria-label"))',
  );
  assert.deepEqual(selected, ['Дизайн', 'Разработка', 'Аналитика', 'Большие данные']);
  assert.equal(await has('.team-switch[aria-label="Команда пилота"][aria-checked=false]'), true);
  await textButton('Создать модуль', '.module-editor button');
  const second = (await active()).map.nodes[1];

  await moduleMenu(first.id);
  await textButton('Дублировать', '.menu[open] button');
  const copy = (await active()).map.nodes[1];
  assert.notEqual(copy.periods[1].id, design.id);
  await moduleMenu(copy.id);
  await textButton('Удалить модуль', '.menu[open] button');
  await textButton('Удалить модуль', 'dialog button');
  assert.equal((await active()).map.nodes.some((node) => node.id === copy.id), false);
  await click('.undo-button[data-tooltip="Отменить действие"]');
  assert.equal((await active()).map.nodes.some((node) => node.id === copy.id), true);
  await moduleMenu(copy.id);
  await textButton('Добавить в этап', '.menu[open] button');
  assert.equal(await has('dialog select'), false);
  await setField('dialog [name=name]', 'Этап');
  await submit();
  const epic = (await active()).map.nodes.find((node) => node.kind === 'epic');
  await moduleMenu(epic.id);
  await textButton('Переименовать этап', '.menu[open] button');
  assert.equal(await evaluate("document.querySelector('dialog [name=name]').value"), 'Этап');
  await setField('dialog [name=name]', 'Первый этап');
  await textButton('Сохранить', 'dialog button');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id).name, 'Первый этап');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id).modules[0].id, copy.id);
  await dragRow(copy.id, '.bottom-row');
  assert.equal((await active()).map.nodes.at(-1).id, copy.id);
  await moduleMenu(copy.id);
  await textButton('Добавить в этап', '.menu[open] button');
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
  await textButton('Удалить этап', '.menu[open] button');
  await textButton('Перенести модули в карту', 'dialog button');
  assert.equal((await active()).map.nodes.find((node) => node.id === epic.id), undefined);
  assert.equal((await active()).map.nodes.some((node) => node.id === copy.id), true);
  await moduleMenu(copy.id);
  await textButton('Добавить в этап', '.menu[open] button');
  await setField('dialog [name=name]', 'Удаляемый этап');
  await submit();
  const disposable = (await active()).map.nodes.find((node) => node.kind === 'epic');
  await click(row(disposable.id) + ' .stage-add');
  await enterInline('#module-editor-name', 'Модуль внутри этапа');
  await textButton('Создать модуль', '.module-editor button');
  assert.equal((await active()).map.nodes.find((node) => node.id === disposable.id).modules.at(-1).name, 'Модуль внутри этапа');
  await dragRow(disposable.id, row(first.id));
  assert.equal((await active()).map.nodes[1].id, disposable.id);
  await moduleMenu(disposable.id);
  await textButton('Удалить этап', '.menu[open] button');
  await textButton('Удалить вместе с модулями', 'dialog button');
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
  await click(row(design.id) + ' .comment-control > button');
  assert.equal(await evaluate(`document.querySelector('${row(design.id)} .comment-tip span').textContent`), 'Первая выноска');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${row(design.id)} .comment-tip')).borderRadius`), '20px');
  await comment(second.periods[0].id, 'Вторая выноска');

  await textButton('Сегодня');
  const beforePeriodMove = (await active()).map;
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
    return getComputedStyle(row.querySelector('.labels-rail')).backgroundColor === 'rgb(255, 255, 255)' &&
      getComputedStyle(row.querySelector('.row-track')).isolation === 'isolate';
  })()`), true);

  await textButton('Добавить событие');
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
    return guides.length === 1 && guide.height > 100 &&
      Math.abs(marker.top + marker.height / 2 - header.bottom) < 1 &&
      Math.abs(marker.left + marker.width / 2 - guide.left - guide.width / 2) < 1 &&
      getComputedStyle(line).backgroundSize === '2px 8px';
  })()`), true);
  assert.equal(await has('.row-track .today-line'), true);
  await click('.event-tag-menu summary');
  await textButton(`Проверка · ${localToday.split('-').reverse().join('.')}`, '.event-tag-menu button');
  assert.equal(await evaluate(`document.querySelector('dialog [name=name]').value`), 'Проверка');
  await textButton('Отмена', 'dialog button');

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
  await click('.version-menu summary');
  await run(`[...document.querySelectorAll('.version-menu button')].find(button => button.querySelector('span')?.textContent === 'Исходная карта').click();`);
  assert.equal(await has('.version-dot'), true);
  assert.equal(await evaluate('document.querySelector(".version-badge").textContent'), 'Исходная карта');
  assert.equal(await has('.add-module'), false);
  await click('.scale-menu summary');
  await textButton('Вся карта', '.scale-menu button');
  await run('window.print=()=>{};');
  await textButton('Экспорт в PDF');
  await click('dialog label.check:nth-of-type(1) input');
  await submit();
  await waitFor('#print-root .print-content');
  assert.equal(
    await evaluate(
      'document.querySelector(".print-callouts").textContent.includes("Первая выноска")',
    ),
    false,
  );
  assert.equal(
    await evaluate(
      'document.querySelector(".print-callouts").textContent.includes("Вторая выноска")',
    ),
    true,
  );
  await pdf();
  await click('.version-menu summary');
  await textButton('Рабочая карта', '.version-menu button');
  await click('.scale-menu summary');
  await textButton('Квартал', '.scale-menu button');
  await textButton('Экспорт в PDF');
  await submit();
  assert.equal(
    await evaluate(
      'document.querySelector(".print-callouts").textContent.includes("Новый комментарий")',
    ),
    true,
  );
  await pdf();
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
  if (original !== undefined)
    await run(
      original === null
        ? `localStorage.removeItem('${STORAGE_KEY}');`
        : `localStorage.setItem('${STORAGE_KEY}',${JSON.stringify(original)});`,
    ).catch(() => {});
  ws.close();
}

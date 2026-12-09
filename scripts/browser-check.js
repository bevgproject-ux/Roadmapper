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
const moduleMenu = (id) => click(row(id) + ' .menu summary');
const createProject = async (name) => {
  await textButton('Создать проект');
  await setField('dialog [name=name]', name);
  await submit();
};
const selectProject = async (name) => {
  await click('.project-menu summary');
  await textButton(name, '.project-menu button');
};
const addModule = async (name) => {
  await click('.add-module');
  await setField('dialog [name=name]', name);
};
const comment = async (id, text) => {
  await click(row(id) + ' .comment-control > button');
  await click(row(id) + ' .comment-tip button');
  await setField('dialog textarea', text);
  await submit();
};
const dragRow = (id, target) =>
  run(`
  const source = document.querySelector(${JSON.stringify(row(id) + ' .grip')});
  const target = document.querySelector(${JSON.stringify(target)});
  const dataTransfer = new DataTransfer();
  source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer}));
  const clientY = target.getBoundingClientRect().bottom - 1;
  for (const type of ['dragover','drop']) target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,clientY,dataTransfer}));
  source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer}));
`);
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
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 1000,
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
  assert.equal((await read()).projects.length, 2);
  assert.equal((await active()).map.name, 'Пилот');

  await addModule('Модуль А');
  assert.equal(
    await evaluate(
      'document.querySelectorAll("dialog input[type=checkbox]:checked").length',
    ),
    5,
  );
  await click('dialog fieldset label:nth-of-type(4) input');
  await setField('dialog .inline-input input', 'Новая команда');
  await textButton('Добавить', 'dialog button');
  await submit();
  const first = (await active()).map.nodes[0];
  assert.equal(first.periods.length, 5);
  const design = first.periods[0],
    frontend = first.periods[1];
  await click(row(design.id) + ' .owner-button');
  await setField('dialog [name=text]', 'Анна Петрова');
  await submit();
  await dragRow(design.id, row(frontend.id));
  assert.equal((await active()).map.nodes[0].periods[1].owner, 'Анна Петрова');

  await addModule('Модуль Б');
  const selected = await evaluate(
    '[...document.querySelectorAll("dialog label.check:has(input:checked)")].map(item=>item.textContent.trim())',
  );
  assert.equal(selected[0], 'Фронтенд');
  assert.equal(selected.at(-1), 'Новая команда');
  await submit();
  const second = (await active()).map.nodes[1];

  await moduleMenu(first.id);
  await textButton('Дублировать', '.menu[open] button');
  const copy = (await active()).map.nodes[1];
  assert.notEqual(copy.periods[1].id, design.id);
  await moduleMenu(copy.id);
  await textButton('Переместить в эпик', '.menu[open] button');
  await setField('dialog [name=name]', 'Эпик');
  await submit();
  const epic = (await active()).map.nodes.find((node) => node.kind === 'epic');
  await dragRow(copy.id, '.bottom-row');
  assert.equal((await active()).map.nodes.at(-1).id, copy.id);
  await dragRow(copy.id, row(epic.id));
  assert.equal(
    (await active()).map.nodes.find((node) => node.id === epic.id).modules[0]
      .id,
    copy.id,
  );

  const localToday = await evaluate(
    'new Date(new Date().getTime()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)',
  );
  await selectRange(design.id, localToday, localToday);
  await waitFor(row(design.id) + ' .warning');
  assert.equal(
    await evaluate(
      `document.querySelector('${row(design.id)} .duration').textContent`,
    ),
    '1',
  );
  await setField(row(design.id) + ' select', 'active');
  assert.equal(await has(row(design.id) + ' .warning'), false);
  await comment(design.id, 'Первая выноска');
  await comment(second.periods[0].id, 'Вторая выноска');

  await textButton('Сегодня');
  await pointerDrag(row(design.id) + ' .period-bar', 28);
  const shifted = (await active()).map.nodes[0].periods.find(
    (item) => item.id === design.id,
  );
  assert.notEqual(shifted.start, localToday);
  assert.equal(shifted.start, shifted.end);
  await selectRange(
    design.id,
    shifted.start,
    `${localToday.slice(0, 4)}-12-31`,
  );
  await pointerDrag(row(design.id) + ' [data-edge=end]', 28);
  assert.match(
    (await active()).map.nodes[0].periods.find((item) => item.id === design.id)
      .end,
    /^\d{4}-01-01$/,
  );
  await textButton('Сегодня');
  await waitFor('.chart-scroll.is-scrolling');
  assert.ok(
    await evaluate(`(()=>{
    const rail=document.querySelector('.chart-head .labels-rail').getBoundingClientRect();
    const cell=document.querySelector('[aria-current=date]').getBoundingClientRect();
    return cell.left >= rail.right - 2 && cell.left < rail.right+60;
  })()`),
  );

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
  await click('.version-menu .menu-items button:last-child');
  assert.equal(await has('.add-module'), false);
  await textButton('Вся карта');
  await run('window.print=()=>{};');
  await textButton('Экспорт PDF');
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
  await textButton('Квартал');
  await textButton('Экспорт PDF');
  await submit();
  assert.equal(
    await evaluate(
      'document.querySelector(".print-callouts").textContent.includes("Новый комментарий")',
    ),
    true,
  );
  await pdf();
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

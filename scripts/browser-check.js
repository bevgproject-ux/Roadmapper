// Проверка через уже запущенный тестовый Chrome с --remote-debugging-port=9222.
// Используется отдельный профиль: данные обычного браузера не затрагиваются.
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const tabs=await (await fetch('http://127.0.0.1:9222/json/list')).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(resolve=>ws.addEventListener('open',resolve,{once:true}));
let id=0;const pending=new Map(),errors=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);});
const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const check=async(expression,message)=>assert.ok(await evaluate(expression),message);
const navigate=async()=>{
  await send('Page.navigate',{url:'http://localhost:8000'});
  for(let n=0;n<50;n++){if(await evaluate('!!document.querySelector("#app [data-bar]")'))return;await new Promise(r=>setTimeout(r,100));}
  throw Error('Страница не загрузилась');
};
try {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await navigate();
  await evaluate('localStorage.removeItem("living-roadmap-v1")');
  await navigate();
  await check('document.querySelector("h1").textContent.includes("Единая")','Название проекта');
  await evaluate('document.querySelector("[data-key=name]").value="Проверка MVP";document.querySelector("[data-key=name]").dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("#editor").requestSubmit()');
  await check('document.querySelector("h1").textContent==="Проверка MVP"','Сохранение проекта');
  await evaluate('window.confirm=()=>true;window.prompt=()=>"Первая версия";document.querySelector("[data-action=snapshot]").click()');
  await check('JSON.parse(localStorage.getItem("living-roadmap-v1")).versions.length===1','Первый эталон');
  const point=await evaluate('(()=>{const r=document.querySelector("[data-bar]").getBoundingClientRect();return {x:r.left+Math.min(20,r.width/2),y:r.top+15}})()');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+50,y:point.y,button:'left',buttons:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+50,y:point.y,button:'left',clickCount:1});
  await check('JSON.parse(localStorage.getItem("living-roadmap-v1")).project.epics[0].modules[0].periods[0].start!==JSON.parse(localStorage.getItem("living-roadmap-v1")).versions[0].project.epics[0].modules[0].periods[0].start','Перетаскивание и независимость эталона');
  for(const edge of ['start','end']) {
    const before=await evaluate('JSON.parse(localStorage.getItem("living-roadmap-v1")).project.epics[0].modules[0].periods[0]');
    const handle=await evaluate(`(()=>{const r=document.querySelector('#app [data-bar] [data-edge="${edge}"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',...handle,button:'left',clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x+20,y:handle.y,button:'left',buttons:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:handle.x+20,y:handle.y,button:'left',clickCount:1});
    const after=await evaluate('JSON.parse(localStorage.getItem("living-roadmap-v1")).project.epics[0].modules[0].periods[0]');
    assert.notEqual(after[edge],before[edge],`Изменение ${edge} за край полосы`);
    const other=edge==='start'?'end':'start';assert.equal(after[other],before[other],`Другой край ${other} остается`);
  }
  await evaluate('window.confirm=()=>true;window.prompt=()=>"Вторая версия";document.querySelector("[data-action=snapshot]").click()');
  await send('Page.reload');await new Promise(r=>setTimeout(r,500));
  await check('document.querySelector("h1").textContent==="Проверка MVP"&&JSON.parse(localStorage.getItem("living-roadmap-v1")).versions.length===2','Сохранение после перезагрузки');
  await evaluate('document.querySelector("[data-action=mode-compare]").click();const s=document.querySelector("#version-select");s.value=s.options[0].value;s.dispatchEvent(new Event("change",{bubbles:true}))');
  await check('document.querySelector(".diff tbody").textContent.includes("Перенос")','Таблица сравнения с первой версией');
  await evaluate('document.querySelector("[data-action=mode-work]").click();window.print=()=>{};document.querySelector("[data-action=print]").click()');
  await check('document.querySelectorAll(".print-page").length>1','Длинная карта разбита на страницы');
  const sizes=await evaluate('Array.from(document.querySelectorAll(".print-page")).map(p=>({rows:p.querySelectorAll(".chart-row").length}))');
  await send('Emulation.setEmulatedMedia',{media:'print'});
  await new Promise(r=>setTimeout(r,100));
  await check('Array.from(document.querySelectorAll(".print-page")).every(p=>p.scrollHeight<=1080)','PDF не переполнен по высоте');
  const pdf=await send('Page.printToPDF',{printBackground:true,preferCSSPageSize:true});
  const pdfBuffer=Buffer.from(pdf.data,'base64');
  const boxes=[...pdfBuffer.toString('latin1').matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)];
  assert.ok(boxes.length>1,'PDF многостраничный');
  boxes.forEach(b=>{const [x,y,w,h]=b[1].trim().split(/\s+/).map(Number);assert.ok(Math.abs((w-x)/(h-y)-16/9)<.001,'Страница PDF 16:9');});
  await writeFile('/tmp/roadmap-demo.pdf',pdfBuffer);
  await send('Emulation.setEmulatedMedia',{media:'screen'});
  const shot=await send('Page.captureScreenshot',{format:'png'});await writeFile('/tmp/roadmap-demo.png',Buffer.from(shot.data,'base64'));
  await evaluate('document.querySelectorAll("[data-action=filter-team]")[4].click()');
  await check('document.querySelectorAll("#app .chart-row.period").length===4&&!document.querySelector("#app [data-bar]")&&document.querySelector("#app .chart-row.period").textContent.includes("По необходимости")','Срез команды без дат');
  await evaluate('document.querySelector("[data-action=filter-all]").click();window.confirm=()=>true;document.querySelector("[data-action=empty]").click()');
  await check('!document.querySelector("[data-key=releaseId]")&&!document.querySelector("[data-release]")&&!document.querySelector("[data-action=add-epic]")&&document.querySelectorAll("[data-action=preset-team]").length===5','Первый этап: заготовки команд, только кнопка релиза, нет модулей');
  await evaluate('document.querySelector("[data-action=preset-team][data-id=design]").click()');
  await check('document.activeElement.matches("[data-team] [data-key=name]")&&document.activeElement.value==="Дизайн"&&document.querySelector("#project-teams").open&&document.querySelector("[data-team]").open&&!document.querySelector("[data-key=type]")','Команда открыта, фокус на названии, типа-дропдауна нет');
  await evaluate('document.activeElement.value="Продуктовый дизайн";document.activeElement.dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("[data-action=team-type][data-type=bigdata]").click();document.querySelector("[data-action=add-release]").click()');
  await check('document.querySelector("[data-key=linked]").checked','Новый релиз сразу связан');
  await evaluate('document.querySelector("#editor").requestSubmit()');
  await check('JSON.parse(localStorage.getItem("living-roadmap-v1")).project.teams[0].type==="bigdata"&&document.querySelector("[data-action=add-epic]")&&!document.querySelector("#project-teams")','Переход на второй этап, переименование команды и выбор направления чипом');
  await evaluate('document.querySelector("[data-action=add-epic]").click();document.querySelector("[data-action=add-module]").click();document.querySelector("[data-action=all-periods]").click();document.querySelector("#editor").requestSubmit()');
  await check('document.querySelectorAll("#app .chart-row.period").length===1','Сборка проекта с нуля');
  await evaluate('const mode=document.querySelector("[data-key=mode]");mode.value="approx";mode.dispatchEvent(new Event("input",{bubbles:true}));const start=document.querySelector("[data-key=start]");start.value="2027-01-31";start.dispatchEvent(new Event("input",{bubbles:true}));const duration=document.querySelector("[data-key=duration]");duration.value="1";duration.dispatchEvent(new Event("input",{bubbles:true}));const unit=document.querySelector("[data-key=unit]");unit.value="months";unit.dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("#editor").requestSubmit()');
  await check('JSON.parse(localStorage.getItem("living-roadmap-v1")).project.epics[0].modules[0].periods[0].end==="2027-02-28"','Приблизительный месяц в редакторе');
  // Возвращаем демопример, чтобы тестовый профиль был удобен для просмотра.
  await evaluate('window.confirm=()=>true;document.querySelector("[data-action=demo]").click()');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('Проверены: два этапа, команды и фокус, релиз без списка, перенос и края полос, два эталона, перезагрузка, сравнение, срез без дат, пустой старт, приблизительный месяц, PDF 16:9. PDF: /tmp/roadmap-demo.pdf',JSON.stringify(sizes));
} finally {ws.close();}

// Запускай только с отдельным тестовым профилем Chrome на порту 9222.
// Проверка использует демоданные и восстанавливает исходное localStorage в конце.
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(resolve=>ws.addEventListener('open',resolve,{once:true}));
let id=0,original;const pending=new Map(),errors=[];
ws.addEventListener('message',event=>{
  const message=JSON.parse(event.data);
  if(message.id){const request=pending.get(message.id);if(!request)return;pending.delete(message.id);clearTimeout(request.timer);message.error?request.reject(message.error):request.resolve(message.result);}
  if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);
  if(message.method==='Page.javascriptDialogOpening'){if(message.params.type!=='beforeunload')errors.push('Системный диалог: '+message.params.type);send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{});}
});
const send=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;const timer=setTimeout(()=>{pending.delete(next);reject(Error('Нет ответа: '+method+' '+JSON.stringify(params)));},20000);pending.set(next,{resolve,reject,timer});ws.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
const run=statement=>evaluate('(async()=>{'+statement+'})()');
const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click();`);
const focus=selector=>run(`document.querySelector(${JSON.stringify(selector)}).focus();`);
const setField=(selector,value)=>run(`const field=document.querySelector(${JSON.stringify(selector)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('input',{bubbles:true}));`);
const waitFor=async expression=>{for(let n=0;n<100;n++){if(await evaluate(expression))return;await new Promise(resolve=>setTimeout(resolve,30));}throw Error('Не выполнено: '+expression+' '+JSON.stringify(await evaluate('({focus:document.activeElement?.outerHTML,notice:document.querySelector("#status-snackbar")?.textContent,invalid:Array.from(document.querySelectorAll("#editor input")).filter(x=>!x.validity.valid).map(x=>({key:x.dataset.key,value:x.value,error:x.validationMessage}))})')));};
const expectButtonIcon=async(selector,file)=>{
  const iconURL=await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector+' .text-button-icon')})).maskImage.slice(5,-2)`);
  assert.equal(new URL(iconURL).pathname,'/design/icons/'+file);
  await waitFor(`performance.getEntriesByName(${JSON.stringify(iconURL)}).some(entry=>entry.responseStatus===200)`);
};
const read=()=>evaluate('JSON.parse(localStorage.getItem("living-roadmap-v1"))');
const shot=async name=>writeFile('/tmp/'+name,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
const key=async(name,shift=false)=>{const codes={Tab:9,Escape:27,ArrowDown:40,ArrowUp:38,ArrowLeft:37,ArrowRight:39,Home:36,End:35,Enter:13,' ':32};for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:name,code:name===' '?'Space':name,windowsVirtualKeyCode:codes[name],nativeVirtualKeyCode:codes[name],modifiers:shift?8:0,...(type==='keyDown'&&name==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});};
const confirmDialog=async()=>{await click('.dialog-confirm');await waitFor('!document.querySelector("dialog[open]")');};
const forceState=async(selector,pseudoClasses)=>{const doc=await send('DOM.getDocument');const {nodeId}=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector});await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:pseudoClasses});await new Promise(resolve=>setTimeout(resolve,160));};
try {
  await send('Runtime.enable');await send('Page.enable');await send('DOM.enable');await send('CSS.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:'http://localhost:8000'});await waitFor('!!document.querySelector(".project-switcher")');
  original=await evaluate('({data:localStorage.getItem("living-roadmap-v1"),backup:localStorage.getItem("living-roadmap-v1-backup")})');
  await run('localStorage.removeItem("living-roadmap-v1");');await send('Page.reload');await new Promise(resolve=>setTimeout(resolve,350));await waitFor('document.querySelectorAll(".project-option").length===3');await evaluate('document.fonts.ready');
  assert.equal((await read()).projects.length,3);
  assert.equal(await evaluate('document.querySelector(".settings-panel")'),null);
  const todayAligned=()=>evaluate(`(()=>{
    const today=document.querySelector('[aria-current="date"]').closest('.day-cell').getBoundingClientRect();
    const header=document.querySelector('.label-header').getBoundingClientRect();
    return Math.abs(today.left-header.right-8)<2;
  })()`);
  assert.ok(await todayAligned());
  await run('document.querySelector(".map-scroll").scrollLeft=0;');
  await click('[data-action=today]');
  assert.ok(await todayAligned());
  await click('[data-action=toggle-panel]');
  assert.equal(await evaluate('document.querySelector(".settings-panel").getBoundingClientRect().width'),320);
  const scaleFieldsAreStacked=()=>evaluate(`(()=>{
    const [start,end]=Array.from(document.querySelectorAll('.scale-fields input'),field=>field.getBoundingClientRect());
    return end.y>start.y&&end.width===start.width;
  })()`);
  assert.ok(await scaleFieldsAreStacked());
  const threeSingleLineChipsInFirstRow=()=>evaluate(`(()=>{
    const chips=[...document.querySelectorAll('#project-teams .chip')];
    const top=chips[0].getBoundingClientRect().top;
    const firstRow=chips.filter(chip=>chip.getBoundingClientRect().top===top);
    return firstRow.length===3&&firstRow.every(chip=>{
      const label=chip.querySelector('.chip-label');
      return getComputedStyle(label).whiteSpace==='nowrap'&&label.scrollWidth<=label.clientWidth;
    });
  })()`);
  assert.ok(await threeSingleLineChipsInFirstRow());
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:600,deviceScaleFactor:1,mobile:false});
  const demoProjects=(await read()).projects;
  const activeDemo=(await read()).project.id;
  for(const {project} of demoProjects){
    const current=(await read()).project.id;
    await click(`[data-action=switch-project][data-id="${project.id}"]`);
    if(current!==project.id){
      assert.equal(await evaluate('document.querySelector(".settings-panel")'),null);
      await click('[data-action=toggle-panel]');
    }
    assert.ok(await evaluate('document.querySelector(".settings-scroll").scrollHeight>document.querySelector(".settings-scroll").clientHeight'));
    assert.ok(await threeSingleLineChipsInFirstRow(),project.name);
  }
  await click(`[data-action=switch-project][data-id="${activeDemo}"]`);
  await click('[data-action=toggle-panel]');
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  assert.equal(await evaluate('document.querySelector(".day-cell").getBoundingClientRect().width'),28);
  await click('[data-action=map-scale][data-id=quarter]');
  assert.equal(await evaluate('document.querySelector(".quarter-scale .quarter-band").textContent.includes("квартал")'),true);
  assert.equal(await evaluate('document.querySelector("[data-id=quarter]").getAttribute("aria-pressed")'),'true');
  const quarterWidth=await evaluate('document.querySelector(".map-panel .chart").getBoundingClientRect().width');
  await click('[data-action=map-scale][data-id=full]');
  assert.equal(await evaluate('document.querySelectorAll(".day-cell,.quarter-band").length'),0);
  assert.ok(await evaluate('document.querySelector(".map-panel .chart").getBoundingClientRect().width')<quarterWidth);
  await click('[data-action=map-scale][data-id=month]');
  assert.ok(await evaluate('document.querySelectorAll(".day-cell").length>0'));
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('#project-teams .chip .team-marker')).every(marker=>{
    const css=getComputedStyle(marker);
    return css.width==='8px'&&css.height==='8px'&&css.boxShadow==='none';
  })`));

  await waitFor('Array.from(document.images).every(img=>img.complete&&img.naturalWidth>0)');
  assert.ok(await evaluate('Array.from(document.images).every(img=>img.width===img.naturalWidth&&img.height===img.naturalHeight)'));
  assert.deepEqual(await evaluate(`(()=>{
    const rect=selector=>document.querySelector(selector).getBoundingClientRect();
    const [range,duration]=['.roadmap-range [data-range-label]','.roadmap-range [data-duration]'].map(rect);
    return {
      treeWidth:rect('.chart-head .label-header').width,
      rowHeight:rect('.chart-row.period').height,
      headerHeight:rect('.chart-head').height,
      timelineInset:rect('.chart-head .timeline').left-rect('.chart-head .label-header').right+document.querySelector('.map-scroll').scrollLeft,
      durationUnderRange:duration.top>=range.bottom,
      epicColor:getComputedStyle(document.querySelector('.epic .roadmap-object')).backgroundColor
    };
  })()`),{treeWidth:559,rowHeight:42,headerHeight:63,timelineInset:8,durationUnderRange:true,epicColor:'rgb(32, 26, 40)'});
  assert.deepEqual(await evaluate(`(()=>{
    const panel=document.querySelector('.map-panel');
    const header=panel.querySelector('.chart-head');
    const epic=panel.querySelector('.epic .roadmap-object');
    const button=document.querySelector('[data-action=add-epic]');
    const style=getComputedStyle(panel);
    return {
      border:[style.borderTopWidth,style.borderTopColor],
      radius:style.borderTopLeftRadius,
      shadow:style.boxShadow,
      headerDivider:getComputedStyle(header).borderBottomColor,
      buttonHeight:button.getBoundingClientRect().height,
      epicInset:epic.getBoundingClientRect().top-epic.closest('.chart-row').getBoundingClientRect().top,
      epicHeight:epic.getBoundingClientRect().height,
      caption:!!panel.querySelector('.map-caption')
    };
  })()`),{
    border:['1px','rgb(216, 214, 220)'],radius:'20px',
    shadow:'none',headerDivider:'rgb(173, 171, 176)',
    buttonHeight:24,epicInset:2,epicHeight:40,caption:false
  });
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.roadmap-column-headings span')].map(e=>e.textContent)`),['Эпик/модуль','Срок','Статус']);
  assert.ok(await evaluate(`(()=>{
    const bar=document.querySelector('.bar').getBoundingClientRect();
    const row=document.querySelector('.chart-row.period').getBoundingClientRect();
    const toggle=document.querySelector('.scale-toggle');
    const chip=document.querySelector('[data-action=filter-all]');
    return bar.height===24&&Math.abs(bar.top+bar.height/2-row.top-row.height/2)<1
      &&toggle.offsetHeight===chip.offsetHeight&&getComputedStyle(toggle).backgroundColor==='rgb(247, 247, 248)';
  })()`));
  const headingAlignment=await evaluate(`(()=>{
    const x=selector=>document.querySelector(selector).getBoundingClientRect().left;
    return {
      buttons:document.querySelectorAll('[data-action=add-epic]').length,
      plusOffset:x('.roadmap-add-epic img')-x('.roadmap-add img'),
      statusOffset:x('.roadmap-module-count')-x('.roadmap-team .roadmap-status')
    };
  })()`);
  assert.deepEqual(headingAlignment,{buttons:1,plusOffset:0,statusOffset:0});
  await shot('roadmap-figma-desktop.png');
  // Заполненная, наведенная и нажатая кнопка используют разные состояния.
  const primary='.create-project-button';
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${primary}')).backgroundColor`),'rgb(32, 26, 40)');
  const buttonCenter=await evaluate(`(()=>{const r=document.querySelector('${primary}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...buttonCenter});
  await waitFor(`getComputedStyle(document.querySelector('${primary}')).backgroundColor==='rgb(56, 51, 64)'`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
  // Меню: стрелки, крайние пункты, Escape и возврат фокуса.
  await focus('.project-switcher summary');await key('ArrowDown');
  assert.ok(await evaluate('document.activeElement.matches(".project-option")'));
  await key('End');assert.ok(await evaluate('document.activeElement.matches(".create-project-option")'));
  await key('Escape');assert.ok(await evaluate('!document.querySelector(".project-switcher").open&&document.activeElement.matches(".project-switcher summary")'));
  assert.deepEqual(await evaluate(`(()=>{
    const heading=document.querySelector('#settings-title');
    const style=getComputedStyle(heading);
    return [heading.textContent,style.fontSize,style.lineHeight,style.fontWeight];
  })()`),['Настройки проекта','18px','20px','700']);
  const inMap=(selector)=>evaluate(`getComputedStyle(document.querySelector('${selector}')).backgroundColor`);
  const periodSelector='.map-panel .chart-row.period';
  const moduleSelector='.map-panel .chart-row.module .roadmap-object';
  await forceState(periodSelector,['hover']);
  assert.equal(await inMap(periodSelector),await inMap(periodSelector+' > .row-label'));
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${periodSelector} .bar')).filter`),'brightness(0.92)');
  await forceState(periodSelector,[]);
  const moduleBackground=await inMap(moduleSelector);
  await forceState(moduleSelector,['hover']);
  assert.equal(await inMap(moduleSelector),moduleBackground);
  await forceState(moduleSelector,[]);
  const moduleArrow='.map-panel button.roadmap-module-arrow';
  const arrowBackground=await inMap(moduleArrow);
  await forceState(moduleArrow,['hover']);
  assert.notEqual(await inMap(moduleArrow),arrowBackground);
  await forceState(moduleArrow,[]);
  const versionsBefore=(await read()).versions.length;
  // Для сохранения эталона достаточно имени.
  const snapshot='[data-action=snapshot]';
  await focus(snapshot);await click(snapshot);await waitFor('!!document.querySelector("dialog[open]")');
  assert.equal(await evaluate('document.activeElement.id'),'dialog-name');
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#dialog-name")).backgroundColor'),'rgb(247, 247, 248)');
  assert.equal(await evaluate('document.querySelector(".dialog-acknowledgement,.dialog-warnings")'),null);
  await setField('#dialog-name','');await focus('.dialog-cancel');
  assert.ok(await evaluate('document.querySelector(".dialog-confirm").disabled&&document.querySelector("#dialog-name").getAttribute("aria-invalid")==="true"'));
  await forceState('.dialog-confirm',['hover']);assert.equal(await evaluate('getComputedStyle(document.querySelector(".dialog-confirm")).backgroundColor'),'rgba(7, 7, 7, 0.1)');await forceState('.dialog-confirm',[]);
  await setField('#dialog-name','Контрольная версия');
  await focus('.dialog-confirm');await key('Tab');assert.ok(await evaluate('document.activeElement.matches(".dialog-close")'));
  await key('Tab',true);assert.ok(await evaluate('document.activeElement.matches(".dialog-confirm")'));
  await shot('roadmap-components-dialog.png');await key('Escape');
  assert.equal((await read()).versions.length,versionsBefore);assert.ok(await evaluate('document.activeElement.matches("[data-action=snapshot]")'));
  await click(snapshot);await setField('#dialog-name','Контрольная версия');await confirmDialog();
  assert.equal((await read()).versions.length,versionsBefore+1);
  // Создание, ошибка, отмена переименования и удаления пользовательской команды.
  const addTeam='[data-action=add-team]';
  const hasTeamForm=()=>evaluate('!!document.querySelector(".new-team-form")');
  for(const target of ['.project-name-section h3','.project-name-section input','[data-action=map-scale][data-id=month]']){
    await click(addTeam);
    await click(target);
    assert.equal(await hasTeamForm(),false);
  }
  await click(addTeam);
  await setField('#new-team-name','Тестирование');
  await click('.project-name-section input');
  assert.equal(await hasTeamForm(),true);
  await focus('#new-team-name');
  await key('Enter');
  await waitFor('!!document.querySelector("[data-action=edit-team][title]")');
  assert.ok(!(await read()).project.teams.some(t=>t.name==='Тестирование'));
  assert.equal(await evaluate('document.querySelector("#settings-title").textContent'),'Настройки проекта');
  await run('document.querySelector("#editor").requestSubmit();');
  const created=(await read()).project.teams.find(t=>t.name==='Тестирование');assert.ok(created);
  await click('[data-action=toggle-panel]');
  assert.deepEqual(await evaluate(`(()=>{
    const button=document.querySelector('#editor .save-bar button');
    return [button.textContent,button.disabled];
  })()`),['Сохранить изменения',true]);
  const resetSettings='[data-action=reset-project-settings]';
  const nameBeforeReset=(await read()).project.name;
  assert.equal(await evaluate(`document.querySelector('${resetSettings}').hidden`),true);
  await setField('.project-name-section input','Несохраненные настройки');
  assert.equal(await evaluate(`document.querySelector('${resetSettings}').hidden`),false);
  await click(resetSettings);
  assert.equal(await evaluate('document.querySelector(".project-name-section input").value'),nameBeforeReset);
  assert.equal(await evaluate('document.querySelector("#editor [type=submit]").disabled'),true);
  await click(`[data-action=edit-team][data-id="${created.id}"]`);
  assert.ok(await evaluate('document.activeElement.id==="new-team-name"&&document.activeElement.selectionStart===document.activeElement.value.length'));
  assert.ok(await evaluate('Array.from(document.querySelectorAll(".edit-custom-team,.remove-custom-team")).every(el=>el.offsetWidth===el.offsetHeight)'));
  await setField('#new-team-name','Дизайн');await click('[data-action=confirm-team]');
  assert.ok(await evaluate('document.querySelector("#new-team-name").getAttribute("aria-invalid")==="true"'));
  await click('[data-action=cancel-team]');
  const remove=`[data-action=remove-team][data-id="${created.id}"]`;
  await focus(remove);await click(remove);assert.ok(await evaluate('document.activeElement.matches(".dialog-cancel")'));
  await click('.dialog-cancel');assert.ok((await read()).project.teams.some(t=>t.id===created.id));
  assert.ok(await evaluate(`document.activeElement.dataset.id===${JSON.stringify(created.id)}`));
  await click(remove);await confirmDialog();assert.ok((await read()).project.teams.some(t=>t.id===created.id));
  assert.ok(await evaluate(`!document.querySelector(${JSON.stringify(remove)})`));
  // Ошибки форм отображаются рядом с полем без системных окон.
  await setField('.project-name-section input','');
  assert.equal(await evaluate('document.querySelector("#editor .save-bar button").disabled'),false);
  await run('document.querySelector("#editor").requestSubmit();');
  assert.ok(await evaluate('document.querySelector(".project-name-section input").getAttribute("aria-invalid")==="true"'));
  await setField('.project-name-section input','Проверка компонентов');await run('document.querySelector("#editor").requestSubmit();');
  assert.ok(!(await read()).project.teams.some(t=>t.id===created.id));
  // Изменения состава применяются по кнопке. После перезагрузки сроки и статус возвращаются.
  const [existingModule]=(await read()).project.epics[0].modules;
  const [existingPeriod]=existingModule.periods;
  const moduleMenu=`[data-action=row-menu][data-id="${existingModule.id}"]`;
  const teamsButton=`[data-action=module-teams][data-id="${existingModule.id}"]`;
  const openTeams=async()=>{await click(moduleMenu);await click(teamsButton);};
  const teamSwitch=`[data-map-teams="${existingModule.id}"] [role=switch][data-team-id="${existingPeriod.teamId}"]`;
  const periodRow=`[data-period="${existingPeriod.id}"]`;
  assert.equal(await evaluate('document.querySelector(".warnings, .warn-text, .bar.conflict")'),null);
  await openTeams();await focus(teamSwitch);await key(' ');
  assert.equal(await evaluate('document.activeElement.checked'),false);
  assert.ok(await evaluate(`!!document.querySelector('${periodRow}')`));
  await click('[data-action=cancel-module-teams]');
  assert.deepEqual((await read()).project.epics[0].modules[0],existingModule);
  assert.ok(await evaluate(`document.activeElement.matches('${moduleMenu}')`));

  await openTeams();await click(teamSwitch);await click('.map-module-options [type=submit]');
  assert.equal(await evaluate(`document.querySelector('${periodRow}')`),null);
  assert.equal(await evaluate(`document.querySelector('[data-bar="${existingPeriod.id}"]')`),null);
  await run('document.documentElement.dataset.beforeTeamReload="true";');
  await send('Page.reload');
  await waitFor(`!document.documentElement.dataset.beforeTeamReload&&!!document.querySelector('${moduleMenu}')`);
  assert.equal(await evaluate('document.querySelector(".map-module-options")'),null);
  await openTeams();
  assert.equal(await evaluate(`document.querySelector('${teamSwitch}').checked`),false);
  await click(teamSwitch);await click('.map-module-options [type=submit]');
  assert.deepEqual((await read()).project.epics[0].modules[0].periods,existingModule.periods);
  assert.equal(await evaluate(`document.querySelector('${periodRow} .roadmap-status').textContent`),'Готово');
  await click('[data-action=toggle-panel]');await shot('roadmap-components-desktop.png');
  // Перенос полосы и изменение края по-прежнему обновляют данные.
  const periodBefore=await evaluate('JSON.parse(localStorage.getItem("living-roadmap-v1")).project.epics[0].modules[0].periods[0]');
  await run('document.querySelector("#app [data-bar]").scrollIntoView({block:"center",inline:"nearest"});document.querySelector(".map-scroll").scrollLeft=0;');
  const point=await evaluate('(()=>{const r=document.querySelector("#app [data-bar]").getBoundingClientRect();return {x:r.left+Math.min(20,r.width/2),y:r.top+15}})()');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  const dragDatesBefore=await evaluate(`document.querySelector('${periodRow} [data-range-label]').textContent`);
  const barTitleBefore=await evaluate('document.querySelector("#app [data-bar]").title');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+45,y:point.y,buttons:1,button:'left'});
  assert.notEqual(await evaluate(`document.querySelector('${periodRow} [data-range-label]').textContent`),dragDatesBefore);
  assert.equal(await evaluate(`document.querySelector('.bar-drag-tooltip').textContent===document.querySelector('${periodRow} [data-range-label]').textContent`),true);
  assert.equal(await evaluate('document.querySelector("#app [data-bar]").title'),barTitleBefore);
  assert.equal(await evaluate('document.querySelector(".map-preview")'),null);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+45,y:point.y,button:'left',clickCount:1});
  const periodAfter=(await read()).project.epics[0].modules[0].periods[0];assert.notEqual(periodAfter.start,periodBefore.start);
  const expectedStart=periodAfter.start.split('-').reverse().join('.');
  assert.ok(await evaluate(`document.querySelector('[data-period="${periodAfter.id}"] [data-range-label]').textContent.includes('${expectedStart}')`));
  await focus('#app [data-bar] [data-edge=end]');await key('ArrowRight');assert.notEqual((await read()).project.epics[0].modules[0].periods[0].end,periodAfter.end);
  // Сравнение и недоступный экспорт.
  const setMapMode=value=>run(`const view=document.querySelector('#map-mode');view.value='${value}';view.dispatchEvent(new Event('change',{bubbles:true}));`);
  await setMapMode('history');
  assert.match(await evaluate('document.querySelector(".map-caption").textContent'),/Сохраненная раскладка/);
  await click('[data-action=toggle-comparison]');assert.ok(await evaluate('document.querySelector("[data-action=print]").disabled'));
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-action=print]")).backgroundColor'),'rgba(7, 7, 7, 0.1)');
  assert.ok(await evaluate('!!document.querySelector(".diff tbody")'));
  await setMapMode('work');
  await forceState('[data-action=print]',['hover']);
  assert.deepEqual(await evaluate('(()=>{const style=getComputedStyle(document.querySelector("[data-action=print]"));return [style.backgroundColor,style.borderTopColor];})()'),['rgba(0, 0, 0, 0)','rgb(32, 26, 40)']);
  await forceState('[data-action=print]',[]);
  await run('window.print=()=>{};document.querySelector("[data-action=print]").click();');
  await send('Emulation.setEmulatedMedia',{media:'print'});
  const sizes=await evaluate('Array.from(document.querySelectorAll(".print-page")).map(p=>({width:p.getBoundingClientRect().width,height:p.getBoundingClientRect().height,scroll:p.scrollHeight}))');
  assert.ok(sizes.length>1&&sizes.every(p=>p.width===1920&&p.height===1080&&p.scroll<=1080),JSON.stringify(sizes));
  await writeFile('/tmp/roadmap-demo.pdf',Buffer.from((await send('Page.printToPDF',{preferCSSPageSize:true,printBackground:true})).data,'base64'));
  await send('Emulation.setEmulatedMedia',{media:'screen'});
  // Переключение проектов и перезагрузка сохраняют отдельные истории.
  const saved=await read(),first=saved.project.id,second=saved.projects[1].project.id;
  await click(`[data-action=switch-project][data-id="${second}"]`);assert.equal((await read()).versions.length,1);
  await click(`[data-action=switch-project][data-id="${first}"]`);assert.equal((await read()).versions.length,versionsBefore+1);
  await send('Page.reload');await new Promise(resolve=>setTimeout(resolve,350));await waitFor('document.querySelector("h1")?.textContent==="Проверка компонентов"');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:false});
  await focus('.map-actions [data-action=snapshot]');await click('.map-actions [data-action=snapshot]');await waitFor('!!document.querySelector("dialog[open]")');
  assert.ok(await evaluate('document.querySelector("dialog").getBoundingClientRect().width<=374'));await shot('roadmap-components-mobile.png');await key('Escape');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=390'));assert.deepEqual(errors,[]);
  // Новый проект: пустые поля, состояния компонентов и закрепленная кнопка.
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:600,deviceScaleFactor:1,mobile:false});
  const savedProjects=(await read()).projects;
  await click('.create-project-button');
  const projectName='.project-name-section input';
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${projectName}')).backgroundColor`),'rgb(255, 255, 255)');
  assert.ok(await evaluate(`document.activeElement.matches('${projectName}')`));
  assert.ok(await evaluate(`(()=>{
    const settings=document.querySelector('.prototype-tools');
    const bounds=settings.getBoundingClientRect();
    return getComputedStyle(settings).position==='fixed'&&bounds.right===innerWidth-20&&bounds.bottom===innerHeight-20;
  })()`));
  assert.ok(await evaluate('["name","scaleStart","scaleEnd"].every(key=>document.querySelector(`#editor [data-key="${key}"]`).value==="")'));
  assert.equal(await evaluate('document.querySelectorAll("#project-teams [aria-pressed=true]").length'),0);
  assert.equal(await evaluate('document.querySelector("#settings-title").textContent'),'Настройки проекта');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${projectName}')).borderTopColor`),'rgba(0, 0, 0, 0)');
  assert.ok(await scaleFieldsAreStacked());
  assert.ok(await threeSingleLineChipsInFirstRow());
  const footerY=await evaluate('document.querySelector(".save-bar").getBoundingClientRect().bottom');
  assert.equal(footerY,600);
  await run('document.querySelector(".settings-scroll").scrollTop=10000;');
  assert.ok(await evaluate('document.querySelector(".settings-scroll").scrollTop>0'));
  const scrollThumbVisible='document.querySelector(".settings-scroll").classList.contains("is-scrolling")';
  // Проверяем реакцию на scroll отдельно от доставки нативного события в тестовой вкладке.
  await run('document.querySelector(".settings-scroll").dispatchEvent(new Event("scroll"));');
  assert.ok(await evaluate(scrollThumbVisible));
  await waitFor('!'+scrollThumbVisible);
  const fadingOpacity=await evaluate(`(()=>{
    const scroller=document.querySelector('.settings-scroll');
    const fade=scroller.getAnimations().find(animation=>animation.animationName==='hide-scrollbar-thumb');
    fade.pause();
    fade.currentTime=200;
    const opacity=parseFloat(getComputedStyle(scroller).getPropertyValue('--scrollbar-thumb-visibility'));
    fade.play();
    return opacity;
  })()`);
  assert.ok(fadingOpacity>0&&fadingOpacity<100);
  assert.equal(await evaluate('document.querySelector(".save-bar").getBoundingClientRect().bottom'),footerY);
  await run('document.querySelector(".settings-scroll").scrollTop=0;');
  const backend='#project-teams [data-type=backend]';
  await focus(backend);await key(' ');
  assert.equal(await evaluate(`document.activeElement.matches('${backend}')&&document.activeElement.getAttribute('aria-pressed')`),'true');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${backend}')).backgroundColor`),'rgba(7, 7, 7, 0.05)');
  await forceState(backend,['hover']);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${backend}')).borderTopColor`),'rgb(32, 26, 40)');
  await forceState(backend,[]);
  await click('#project-teams [data-type=frontend]');
  await click('#project-teams [data-type=design]');
  assert.equal(await evaluate('document.querySelectorAll(".team-presets-first-row [aria-pressed=true]").length'),3);
  assert.ok(await threeSingleLineChipsInFirstRow());
  await run('document.querySelector("#editor").requestSubmit();');
  const fieldError=await evaluate(`(()=>{
    const field=document.querySelector('${projectName}'), label=field.closest('label');
    const heading=document.querySelector('#project-name-heading'),error=label.querySelector('.field-error');
    const box=field.getBoundingClientRect(),style=getComputedStyle(field);
    const textX=box.x+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth);
    const textStart=el=>el.getBoundingClientRect().x+parseFloat(getComputedStyle(el).paddingLeft);
    return {text:error.textContent,gap:error.getBoundingClientRect().top-box.bottom,
      aligned:heading.getBoundingClientRect().x===box.x&&textStart(error)===textX,
      font:style.fontSize,lineHeight:style.lineHeight};
  })()`);
  assert.deepEqual(fieldError,{text:'Введите название проекта',gap:4,aligned:true,font:'14px',lineHeight:'18px'});
  const removeProject='[data-action=delete-project]';
  await expectButtonIcon(removeProject,'trash.svg');
  assert.ok(await evaluate(`document.querySelector('${removeProject}').offsetWidth < document.querySelector('.delete-project-section').clientWidth`));
  const textButtonStyle=()=>evaluate(`(()=>{const style=getComputedStyle(document.querySelector('${removeProject}'));return [style.backgroundColor,style.color];})()`);
  const removeCenter=await run(`
    const button=document.querySelector('${removeProject}');
    button.scrollIntoView({block:'center'});
    const box=button.getBoundingClientRect();
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  `);
  const [background,foreground]=await textButtonStyle();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...removeCenter});
  await waitFor(`getComputedStyle(document.querySelector('${removeProject}')).color!==${JSON.stringify(foreground)}`);
  const [hoverBackground]=await textButtonStyle();
  assert.equal(hoverBackground,background);
  await waitFor(`getComputedStyle(document.querySelector('${removeProject}')).color==='rgb(245, 129, 129)'`);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${removeProject} .text-button-icon')).backgroundColor`),'rgb(245, 129, 129)');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
  await setField(projectName,'Черновик для проверки');
  await run('document.querySelector("#editor").requestSubmit();');
  assert.ok(await evaluate('document.querySelector("[data-key=scaleStart]").getAttribute("aria-invalid")==="true"'));
  assert.deepEqual((await read()).projects,savedProjects);
  await click('[data-action=delete-project]');await confirmDialog();
  assert.deepEqual((await read()).projects,savedProjects);
  await click('.create-project-button');
  await setField(projectName,'Проверка создания проекта');
  await click('[data-action=add-release]');
  await expectButtonIcon('[data-action=remove-release]','remove-release.svg');
  const releaseDate='.release-editor [data-key=date]';
  const dateFieldFills=await evaluate(`[...document.querySelectorAll('#editor input[type=date]')].map(field=>getComputedStyle(field).backgroundColor)`);
  assert.deepEqual(dateFieldFills,Array(3).fill('rgb(255, 255, 255)'));
  assert.ok(await evaluate('document.querySelector(".scale-section").nextElementSibling.matches(".release-section")'));
  await setField(releaseDate,'2026-10-31');
  assert.deepEqual(await evaluate(`(()=>{const field=document.querySelector('${releaseDate}');return [field.min,field.max,field.validity.valid];})()`),['','',true]);
  await setField('[data-key=scaleStart]','2026-11-01');
  await setField('[data-key=scaleEnd]','2027-04-30');
  assert.deepEqual(await evaluate(`(()=>{const field=document.querySelector('${releaseDate}');return [field.min,field.max,field.validationMessage];})()`),['2026-11-01','2027-04-30','Дата релиза должна быть в пределах шкалы']);
  await setField(releaseDate,'');
  assert.ok(await evaluate('Array.from(document.querySelectorAll(".release-editor input")).every(field=>field.value==="")'));
  assert.equal(await evaluate('document.querySelector(".release-editor input[type=checkbox]")'),null);
  const dateCenter=await run(`
    const field=document.querySelector('.release-editor input[type=date]');
    field.scrollIntoView({block:'center'});
    const box=field.getBoundingClientRect();
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  `);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...dateCenter});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...dateCenter});
  const calendar='#date-calendar:popover-open';
  await waitFor(`!!document.querySelector('${calendar}')`);
  const calendarLayout=await evaluate(`(()=>{
    const popup=document.querySelector('${calendar}');
    const bounds=popup.getBoundingClientRect();
    const panel=document.querySelector('.settings-panel').getBoundingClientRect();
    const day=popup.querySelector('[data-calendar-date]');
    const style=getComputedStyle(popup);
    const footer=popup.querySelector('.date-calendar-footer');
    const arrow=popup.querySelector('[data-calendar=prev]');
    const add=document.querySelector('.add-release-button');
    return {
      width:bounds.width,inside:bounds.left>=panel.left&&bounds.right<=panel.right,dayHeight:day.offsetHeight,
      padding:[style.paddingTop,style.paddingRight,style.paddingBottom,style.paddingLeft],border:style.borderTopWidth,
      headerGap:getComputedStyle(popup.querySelector('.date-calendar-header')).marginBottom,
      footerGap:getComputedStyle(footer).paddingTop,actions:[...footer.children].map(button=>button.textContent.trim()),
      arrowMatchesAdd:arrow.offsetWidth===add.offsetWidth&&arrow.offsetHeight===add.offsetHeight,
      arrowBackground:getComputedStyle(arrow).backgroundColor
    };
  })()`);
  assert.deepEqual(calendarLayout,{
    width:304,inside:true,dayHeight:28,padding:['12px','12px','12px','12px'],border:'0px',headerGap:'16px',
    footerGap:'12px',actions:['Удалить','Сегодня'],arrowMatchesAdd:true,arrowBackground:'rgba(0, 0, 0, 0)'
  });
  const today=await evaluate(`new Intl.DateTimeFormat('sv-SE').format(new Date())`);
  const currentDay=`${calendar} [aria-current=date]`;
  assert.equal(await evaluate(`document.querySelector('${currentDay}').dataset.calendarDate`),today);
  const currentDayStyle=await evaluate(`(()=>{
    const style=getComputedStyle(document.querySelector('${currentDay}'));
    return [style.backgroundColor,style.boxShadow];
  })()`);
  assert.equal(currentDayStyle[0],'rgba(0, 0, 0, 0)');
  assert.notEqual(currentDayStyle[1],'none');
  assert.equal(await evaluate(`document.querySelector('${calendar} [aria-pressed=true]')===null`),true);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${calendar} [data-calendar=reset]')).display`),'none');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".release-editor .date-field>span")).display'),'block');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...dateCenter});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...dateCenter});
  await waitFor(`!document.querySelector('${calendar}')`);
  await click(releaseDate);
  await key('Escape');
  await waitFor(`!document.querySelector('${calendar}')`);
  assert.equal(await evaluate(`document.activeElement.matches('${releaseDate}')`),true);
  await setField(releaseDate,'2026-11-25');
  await key('Enter');
  assert.equal(await evaluate(`document.querySelector('${calendar} [data-calendar=reset]').hidden`),false);
  assert.equal(await evaluate(`document.querySelector('${calendar} .date-calendar-month').textContent`),'Ноябрь 2026');
  assert.equal(await evaluate(`document.querySelector('${calendar} [aria-pressed=true]').dataset.calendarDate`),'2026-11-25');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${calendar} [aria-pressed=true]')).backgroundColor`),
    await evaluate(`getComputedStyle(document.querySelector('${calendar}')).color`));
  await shot('roadmap-components-calendar.png');
  const calendarHeight=()=>evaluate(`document.querySelector('${calendar}').offsetHeight`);
  const sixWeekHeight=await calendarHeight();
  await click(`${calendar} [data-calendar=prev]`);
  assert.equal(await calendarHeight(),sixWeekHeight);
  assert.equal(await evaluate(`document.querySelectorAll('${calendar} [data-calendar-date]:enabled').length`),0);
  await click(`${calendar} [data-calendar=next]`);
  await click(`${calendar} [data-calendar-date="2026-11-18"]`);
  assert.equal(await evaluate(`document.querySelector('${releaseDate}').value`),'2026-11-18');
  await click(releaseDate);
  await click(`${calendar} [data-calendar=reset]`);
  assert.equal(await evaluate(`document.querySelector('${releaseDate}').value`),'');
  assert.equal(await evaluate(`document.querySelector('${releaseDate}').validity.valueMissing`),true);
  await click('[data-key=scaleStart]');
  await click(`${calendar} [data-calendar=today]`);
  assert.equal(await evaluate('document.querySelector("[data-key=scaleStart]").value'),today);
  await setField('[data-key=scaleStart]','2026-11-01');
  await setField('.release-editor [data-key=name]','Контрольный релиз');
  const releaseDateError=()=>evaluate(`document.querySelector('${releaseDate}').closest('label').querySelector('.field-error')?.textContent`);
  await setField(releaseDate,'2026-10-31');
  assert.equal(await releaseDateError(),'Дата релиза должна быть в пределах шкалы');
  await run('document.querySelector("#editor").requestSubmit();');
  assert.equal(await releaseDateError(),'Дата релиза должна быть в пределах шкалы');
  assert.equal((await read()).projects.length,savedProjects.length);
  await setField(releaseDate,'2026-11-01');
  assert.equal(await releaseDateError(),undefined);
  await setField(releaseDate,'2027-04-30');
  assert.equal(await releaseDateError(),undefined);
  await setField('[data-key=scaleEnd]','2027-04-29');
  assert.equal(await releaseDateError(),'Дата релиза должна быть в пределах шкалы');
  await setField('[data-key=scaleEnd]','2027-04-30');
  assert.equal(await releaseDateError(),undefined);
  await setField('.release-editor [data-key=date]','2026-11-25');
  const releaseStyle=await evaluate(`(()=>{
    const release=document.querySelector('.release-editor');
    const button=release.querySelector('[data-action=remove-release]');
    const date=release.querySelector('input[type=date]');
    const style=getComputedStyle(button),font=getComputedStyle(date);
    return {height:button.offsetHeight,left:style.paddingLeft,right:style.paddingRight,gap:style.columnGap,
      border:getComputedStyle(release).borderBottomWidth,font:font.fontFamily,size:font.fontSize,line:font.lineHeight};
  })()`);
  assert.deepEqual(releaseStyle,{height:32,left:'6px',right:'12px',gap:'4px',border:'0px',font:'"Moscow Sans W", sans-serif',size:'14px',line:'18px'});
  await click('[data-action=add-release]');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".release-editor")).map(release=>[getComputedStyle(release).borderTopWidth,getComputedStyle(release).borderBottomWidth])'),[['0px','0px'],['1px','0px']]);
  const secondRelease='.release-editor:last-child';
  const removeSecondRelease=secondRelease+' [data-action=remove-release]';
  await setField(secondRelease+' [data-key=date]','2026-11-25');
  assert.equal(await evaluate(`document.querySelector('${secondRelease} .field-error').textContent`),'Релиз с такой датой уже существует');
  await click(removeSecondRelease);
  assert.equal(await evaluate('document.querySelector("dialog[open]")'),null);
  assert.equal(await evaluate('document.querySelectorAll(".release-editor").length'),1);
  await click('[data-action=add-release]');
  await setField(secondRelease+' [data-key=name]','Второй релиз');
  await setField(secondRelease+' [data-key=date]','2026-11-25');
  await run('document.querySelector("#editor").requestSubmit();');
  assert.equal((await read()).projects.length,savedProjects.length);
  await setField(secondRelease+' [data-key=date]','2026-11-26');
  assert.equal(await evaluate(`document.querySelector('${secondRelease} .field-error')`),null);
  await click(removeSecondRelease);
  await confirmDialog();
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".release-editor .date-field>span")).display'),'none');
  for(const type of ['design','frontend']){
    const team=`#project-teams [data-type="${type}"]`;
    if(await evaluate(`document.querySelector('${team}').getAttribute('aria-pressed')==='false'`))await click(team);
  }
  await click('[data-action=add-team]');
  await setField('#new-team-name','  дИзАйН  ');
  assert.equal(await evaluate('document.querySelector(".new-team-form .field-error")?.textContent'),'Команда с таким названием уже существует');
  await click('[data-action=cancel-team]');
  await run('document.querySelector("#editor").requestSubmit();');
  assert.equal((await read()).projects.length,savedProjects.length+1);
  const savedProject=(await read()).project;
  assert.equal(savedProject.releaseId,savedProject.releases[0].id);
  assert.match(await evaluate('document.querySelector(".release-line").textContent'),/Контрольный релиз/);
  assert.deepEqual(await evaluate(`(()=>{
    const label=document.querySelector('.day-cell.weekend small');
    const stripe=document.querySelector('.weekend-columns span');
    return [getComputedStyle(label).color,stripe.offsetHeight===stripe.closest('.chart-body').offsetHeight];
  })()`),['rgb(227, 37, 37)',true]);
  assert.deepEqual(savedProject.epics,[]);
  assert.ok(await evaluate('document.activeElement.dataset.key==="mapName"&&!document.querySelector(".settings-panel")'));
  const nameForm='.map-name-form';
  await click('[data-action=cancel-map-name]');
  assert.equal(await evaluate('document.querySelector(".map-name-form")'),null);
  await click('[data-action=add-epic]');
  await setField(nameForm+' input','   ');
  await click(nameForm+' [type=submit]');
  assert.ok(await evaluate('document.querySelector(".map-name-form input").getAttribute("aria-invalid")==="true"'));
  await setField(nameForm+' input','  Контрольный эпик  ');
  await click(nameForm+' [type=submit]');
  const [epic]=(await read()).project.epics;
  assert.equal(epic.name,'Контрольный эпик');
  const epicMenu=`[data-action=row-menu][data-id="${epic.id}"]`;
  await click(epicMenu);
  assert.equal(await evaluate(`(()=>{
    const menu=document.querySelector('.roadmap-menu-items:popover-open');
    const action=menu.lastElementChild;
    const rect=action.getBoundingClientRect();
    const map=document.querySelector('.map-panel').getBoundingClientRect();
    return rect.bottom>map.bottom&&action.contains(document.elementFromPoint(rect.left+rect.width/2,rect.bottom-2));
  })()`),true);
  await click(`[data-action=edit-map-name][data-id="${epic.id}"]`);
  await setField(nameForm+' input','Эпик пилота');
  await click(nameForm+' [type=submit]');
  assert.equal((await read()).project.epics[0].name,'Эпик пилота');

  const addModule=`[data-action=add-module][data-id="${epic.id}"]`;
  await click(addModule);
  const teamCount=savedProject.teams.filter(t=>!(savedProject.disabledTeamIds||[]).includes(t.id)).length;
  assert.ok(teamCount>=2);
  assert.equal(await evaluate('document.querySelectorAll(".map-name-form .map-module-teams input[role=switch]:checked").length'),teamCount);
  await click('.map-name-form .map-module-teams input[role=switch]');
  await click('[data-action=cancel-map-name]');
  assert.deepEqual((await read()).project.epics[0].modules,[]);
  await click(addModule);
  assert.equal(await evaluate('document.querySelectorAll(".map-name-form .map-module-teams input[role=switch]:checked").length'),teamCount);
  await click(nameForm+' [type=submit]');
  assert.deepEqual(await evaluate(`(()=>{
    const input=document.querySelector('.map-name-form [data-key=mapName]');
    const error=input.closest('label').querySelector('.field-error');
    return [getComputedStyle(input).backgroundColor,error.textContent,getComputedStyle(error).color,
      error.getBoundingClientRect().top-input.getBoundingClientRect().bottom];
  })()`),['rgb(247, 247, 248)','Введите название модуля','rgb(227, 37, 37)',4]);
  const controlStyles=selector=>evaluate(`(()=>{
    const control=document.querySelector('${selector}');
    const {backgroundColor,outlineStyle}=getComputedStyle(control);
    return [backgroundColor,outlineStyle];
  })()`);
  const switchControl=nameForm+' [role=switch]';
  const onDemand=nameForm+' [data-participation=onDemandTeamIds]';
  await focus(switchControl);
  assert.deepEqual(await controlStyles(switchControl),['rgba(7, 7, 7, 0.93)','none']);
  await focus(onDemand);
  await key(' ');
  await waitFor(`document.querySelector('${onDemand}').checked`);
  await waitFor(`getComputedStyle(document.querySelector('${onDemand}')).backgroundColor==='rgba(7, 7, 7, 0.93)'`);
  assert.deepEqual(await controlStyles(onDemand),['rgba(7, 7, 7, 0.93)','none']);
  await key(' ');
  await setField(nameForm+' input','  Контрольный модуль  ');
  await click(nameForm+' [type=submit]');
  const [module]=(await read()).project.epics[0].modules;
  assert.equal(module.name,'Контрольный модуль');
  assert.equal(module.periods.length,teamCount);
  assert.ok(module.periods.every(period=>period.start===savedProject.scaleStart&&period.end===savedProject.scaleStart));
  const epicToggle=`[data-action=toggle-map-row][data-id="${epic.id}"]`;
  await click(epicToggle);
  assert.equal(await evaluate('document.querySelectorAll(".chart-row.period").length'),0);
  assert.equal(await evaluate('document.querySelector(".roadmap-module-count").textContent'),`0/${teamCount}`);
  await click(epicToggle);
  for(const period of module.periods){
    const row=`[data-period="${period.id}"]`;
    await click(row+' [data-action=toggle-range]');
    const range='.range-calendar:popover-open';
    assert.equal(await evaluate(`document.querySelectorAll('${range} .date-calendar-days').length`),2);
    assert.equal(await evaluate(`document.querySelector('${row} input[type=date]')===null`),true);
    const dates=await evaluate(`[...document.querySelectorAll('${range} [data-calendar-date]')].slice(0,2).map(button=>button.dataset.calendarDate)`);
    await click(range+` [data-calendar-date="${dates[0]}"]`);
    assert.equal(await evaluate(`document.querySelector('${range} .range-calendar-prompt').textContent`),'Выберите окончание');
    await click(range+` [data-calendar-date="${dates[1]}"]`);
    await click(row+' [data-action=toggle-period-editor]');
    await click('.status-options:popover-open [data-status="100"]');
    assert.equal(await evaluate(`document.querySelector('${row} .roadmap-status').textContent`),'Готово');
    assert.ok(await evaluate(`!!document.querySelector('[data-bar="${period.id}"]')`));
  }
  assert.equal(await evaluate(`!!document.querySelector('.roadmap-module-count img[src$="checks.svg"]')`),true);
  const firstRange=`[data-period="${module.periods[0].id}"]`;
  const repeatClickCloses=async(selector,popup)=>{
    const point=await evaluate(`(()=>{
      const button=document.querySelector('${selector}');
      button.scrollIntoView({block:'center',inline:'nearest'});
      const bounds=button.getBoundingClientRect();
      return {x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2};
    })()`);
    for(const shouldBeOpen of [true,false]){
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
      assert.equal(await evaluate(`!!document.querySelector('${popup}:popover-open')`),shouldBeOpen);
    }
  };
  await repeatClickCloses(firstRange+' [data-action=toggle-range]','.range-calendar');
  await repeatClickCloses(firstRange+' [data-action=toggle-period-editor]','.status-options');
  await click(firstRange+' [data-action=toggle-range]');
  await click('.range-calendar:popover-open [data-calendar=reset]');
  assert.equal(await evaluate(`document.querySelector('[data-bar="${module.periods[0].id}"]')`),null);
  assert.equal(await evaluate(`document.querySelector('${firstRange} .roadmap-status').tagName`),'SPAN');
  assert.equal(await evaluate(`document.querySelector('${firstRange} .roadmap-status').textContent`),'Не начато');
  await click('[data-action=add-epic]');
  await click('[data-action=cancel-map-name]');
  assert.equal((await read()).project.epics.length,1);
  assert.equal(await evaluate('document.querySelector("dialog[open]")'),null);
  await click(epicMenu);
  await click(`[data-action=remove-epic][data-id="${epic.id}"]`);
  await confirmDialog();
  assert.equal((await read()).project.epics.length,0);
  console.log('Проверены: hover/disabled, меню и вкладки с клавиатуры, фокус модалки, ошибки полей, отмена и удаление, переключатели, перетаскивание, сравнение, PDF 16:9, проекты и перезагрузка. Страниц PDF:',sizes.length);
} finally {
  if(original){await run(`const saved=${JSON.stringify(original)};for(const [key,value] of [['living-roadmap-v1',saved.data],['living-roadmap-v1-backup',saved.backup]]){if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);}`).catch(()=>{});}
  ws.close();
}

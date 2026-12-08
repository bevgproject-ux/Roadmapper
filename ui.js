import {today} from './model.js';

// Поведение компонентов. Здесь нет данных проекта и правил дорожной карты.
let activeDialog=null,errorId=0;
let statusTimer;

const scrollTimers=new WeakMap();
let scrollbarHideDelay;
document.addEventListener('scroll',event=>{
  const scroller=event.target===document?document.documentElement:event.target;
  if(!(scroller instanceof Element))return;

  scrollbarHideDelay??=Number(getComputedStyle(document.documentElement).getPropertyValue('--ic-scrollbar-hide-delay-ms'));
  scroller.classList.remove('is-scrollbar-fading');
  scroller.classList.add('is-scrolling');
  clearTimeout(scrollTimers.get(scroller));
  scrollTimers.set(scroller,setTimeout(()=>{
    scroller.classList.replace('is-scrolling','is-scrollbar-fading');
    scrollTimers.delete(scroller);
  },scrollbarHideDelay));
},{capture:true,passive:true});

export function showStatus(message) {
  const region=document.querySelector('#status-snackbar');
  clearTimeout(statusTimer);
  const snackbar=document.createElement('span');
  snackbar.className='status-snackbar-message';
  snackbar.textContent=message;
  region.replaceChildren(snackbar);
  const duration=Number(getComputedStyle(region).getPropertyValue('--ic-snackbar-duration-ms'));
  statusTimer=setTimeout(()=>snackbar.remove(),duration);
}


export function setFieldError(control,message='') {
  if(!control)return;
  const label=control.closest('label');
  const old=label?.querySelector('.field-error');
  if(old){control.setAttribute('aria-describedby',(control.getAttribute('aria-describedby')||'').split(' ').filter(id=>id!==old.id).join(' '));old.remove();}
  control.removeAttribute('aria-invalid');
  if(!message||!label)return;
  const error=document.createElement('small');error.className='field-error';error.id=`field-error-${++errorId}`;error.setAttribute('role','alert');error.textContent=message;
  label.append(error);control.setAttribute('aria-invalid','true');
  control.setAttribute('aria-describedby',[control.getAttribute('aria-describedby'),error.id].filter(Boolean).join(' '));
}
export function fieldErrorMessage(control) {
  const validity=control.validity;
  if(validity.customError)return control.validationMessage;
  if(validity.valueMissing)return control.dataset.placeholder||control.getAttribute('placeholder')?.trim()||control.selectedOptions?.[0]?.textContent.trim()||'Заполни это поле';
  if(control.dataset.key==='end'&&validity.rangeUnderflow)return 'Окончание не может быть раньше начала';
  if(control.dataset.key==='scaleEnd'&&validity.rangeUnderflow)return 'Конец шкалы не может быть раньше начала';
  if(control.dataset.key==='progress'&&(validity.rangeUnderflow||validity.rangeOverflow))return 'Укажи готовность от 0 до 100%';
  if(validity.rangeUnderflow)return `Минимальное значение: ${control.min}`;
  if(validity.rangeOverflow)return `Максимальное значение: ${control.max}`;
  if(validity.stepMismatch)return 'Укажи целое число';
  if(validity.tooLong)return `Не больше ${control.maxLength} символов`;
  return validity.valid?'':'Проверь значение поля';
}

function addClearButton(field) {
  const wrapper=document.createElement('span');
  wrapper.className='clearable-field';
  const button=document.createElement('button');
  button.type='button';
  button.className='field-clear';
  button.setAttribute('aria-label','Очистить поле');
  const icon=document.createElement('img');
  icon.src='design/icons/clear-field.svg';
  icon.className='figma-icon';
  icon.alt='';
  button.append(icon);
  field.before(wrapper);
  wrapper.append(field,button);

  const update=()=>{button.hidden=!field.value||field.disabled||field.readOnly;};
  field.addEventListener('input',update);
  button.addEventListener('mousedown',event=>event.preventDefault());
  button.addEventListener('click',event=>{
    event.preventDefault();
    field.value='';
    field.focus();
    field.dispatchEvent(new Event('input',{bubbles:true}));
  });
  update();
}

export function openDialog({title,description='',confirmLabel='Продолжить',input=null,destructive=false}) {
  if(activeDialog)return Promise.resolve(null);
  return new Promise(resolve=>{
    const origin=document.activeElement,previousOverflow=document.body.style.overflow;
    const dialog=document.createElement('dialog');dialog.className='ic-dialog';dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','ic-dialog-title');
    dialog.innerHTML='<form class="dialog-form" novalidate><div class="dialog-heading"><h2 id="ic-dialog-title"></h2><button type="button" class="quiet icon-button dialog-close" aria-label="Закрыть окно">×</button></div><div class="dialog-content"></div><div class="dialog-actions"><button type="button" class="quiet dialog-cancel"><span class="text-button-label">Отмена</span></button><button type="submit" class="primary dialog-confirm"></button></div></form>';
    dialog.querySelector('h2').textContent=title;
    const content=dialog.querySelector('.dialog-content'),form=dialog.querySelector('form'),confirm=dialog.querySelector('.dialog-confirm');
    confirm.textContent=confirmLabel;
    if(destructive)confirm.dataset.destructive='true';
    if(description){const p=document.createElement('p');p.className='dialog-description';p.id='ic-dialog-description';p.textContent=description;content.append(p);dialog.setAttribute('aria-describedby',p.id);}
    let field;
    if(input){const label=document.createElement('label'),caption=document.createElement('span');label.className='form-field';caption.className='form-field-label';caption.textContent=input.label;label.append(caption);field=document.createElement('input');field.id='dialog-name';field.type='text';field.value=input.value||'';field.required=true;field.maxLength=100;field.autocomplete='off';field.placeholder='Введите название эталона';label.append(field);addClearButton(field);content.append(label);}
    const update=()=>{confirm.disabled=!!(field&&!field.value.trim());};
    const finish=result=>{
      if(activeDialog!==dialog)return;
      dialog.close();dialog.remove();activeDialog=null;document.body.style.overflow=previousOverflow;
      if(origin?.isConnected)origin.focus({preventScroll:true});resolve(result);
    };
    activeDialog=dialog;
    form.addEventListener('submit',event=>{event.preventDefault();if(field&&!field.value.trim()){setFieldError(field,field.placeholder);field.focus();return;}finish(field?field.value.trim():true);});
    form.addEventListener('input',event=>{if(event.target===field)setFieldError(field);update();});
    field?.addEventListener('blur',()=>{if(!field.value.trim())setFieldError(field,field.placeholder);});
    dialog.querySelector('.dialog-cancel').addEventListener('click',()=>finish(null));
    dialog.querySelector('.dialog-close').addEventListener('click',()=>finish(null));
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
    const outside=event=>{const r=dialog.getBoundingClientRect();return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;};
    let downOutside=false;dialog.addEventListener('pointerdown',event=>{downOutside=outside(event);});
    dialog.addEventListener('click',event=>{if(event.target===dialog&&downOutside&&outside(event))finish(null);});
    dialog.addEventListener('keydown',event=>{
      if(event.key!=='Tab')return;
      const nodes=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),[tabindex="0"]')].filter(node=>node.checkVisibility({visibilityProperty:true}));
      const first=nodes[0],last=nodes.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    });
    document.body.append(dialog);document.body.style.overflow='hidden';update();dialog.showModal();
    (field||dialog.querySelector('.dialog-cancel')).focus();field?.select();
  });
}

const calendarMonth=new Intl.DateTimeFormat('ru',{month:'long',timeZone:'UTC'});
const calendarWeek=['пн','вт','ср','чт','пт','сб','вс'];
const calendarDate=new Intl.DateTimeFormat('ru',{dateStyle:'long',timeZone:'UTC'});
const calendarIso=date=>date.toISOString().split('T')[0];

function monthHeading(month) {
  const name=calendarMonth.format(month);
  return name[0].toLocaleUpperCase('ru')+name.slice(1)+' '+month.getUTCFullYear();
}

function monthDays(month,dayButton) {
  const offset=(month.getUTCDay()+6)%7;
  const index=month.getUTCMonth(), cursor=new Date(month);
  cursor.setUTCMonth(index+1,0);
  return '<span aria-hidden="true"></span>'.repeat(offset)+Array.from({length:cursor.getUTCDate()},(_,i)=>{
    cursor.setUTCMonth(index,i+1);
    return dayButton(calendarIso(cursor),calendarDate.format(cursor),i+1);
  }).join('');
}

function trackPopoverPosition(popup,anchor,alignEnd=false) {
  const listeners=new AbortController();
  const position=()=>{
    const gap=8, {left,right,top,bottom}=anchor.getBoundingClientRect();
    const {offsetWidth:width,offsetHeight:height}=popup;
    const viewportWidth=document.documentElement.clientWidth;
    const x=alignEnd?right-width:left;
    const y=bottom+gap+height<=innerHeight?bottom+gap:top-gap-height;
    popup.style.left=Math.max(gap,Math.min(x,viewportWidth-width-gap))+'px';
    popup.style.top=Math.max(gap,Math.min(y,innerHeight-height-gap))+'px';
  };
  window.addEventListener('resize',position,{signal:listeners.signal});
  document.addEventListener('scroll',position,{capture:true,passive:true,signal:listeners.signal});
  position();
  return ()=>listeners.abort();
}

export function showRowMenu(menu) {
  menu.showPopover();
  return trackPopoverPosition(menu,menu.previousElementSibling,true);
}

function openAnchoredPopover(root,anchor,classes,label,content) {
  const current=root.querySelector(':is(.date-calendar, .status-options):popover-open');
  if(current?.anchorButton===anchor){current.hidePopover();anchor.focus({preventScroll:true});return;}
  const popup=document.createElement('section');
  popup.className=classes;
  popup.anchorButton=anchor;
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-label',label);
  popup.setAttribute('popover','auto');
  popup.innerHTML=content;
  root.append(popup);

  let stopPositioning;
  popup.addEventListener('beforetoggle',event=>{
    if(event.newState==='closed'){
      stopPositioning?.();
      anchor.setAttribute('aria-expanded','false');
      queueMicrotask(()=>popup.remove());
    }
  });
  popup.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      event.preventDefault();
      popup.hidePopover();
      anchor.focus({preventScroll:true});
    }
  });
  popup.showPopover({source:anchor});
  anchor.setAttribute('aria-expanded','true');
  stopPositioning=trackPopoverPosition(popup,anchor);
  return popup;
}

export function openDateRange(root,anchor,{start='',end=''},save) {
  const current=today();
  const month=new Date((start||end||current).slice(0,7)+'-01T00:00:00Z');
  let first='';
  const week=calendarWeek.map(label=>`<span>${label}</span>`).join('');
  const panel=()=>`<div><div class="date-calendar-month"></div><div class="date-calendar-week">${week}</div><div class="date-calendar-days"></div></div>`;
  const popup=openAnchoredPopover(root,anchor,'date-calendar range-calendar','Выбор диапазона дат',`
    <div class="date-calendar-header">
      <span class="range-calendar-prompt" aria-live="polite">Выберите начало</span>
      <div class="date-calendar-navigation">
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="prev" aria-label="Предыдущий месяц"></button>
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="next" aria-label="Следующий месяц"></button>
      </div>
    </div>
    <div class="range-calendar-months">${panel()}${panel()}</div>
    ${start||end?'<div class="date-calendar-footer"><button type="button" class="quiet" data-calendar="reset"><span>Сбросить даты</span></button></div>':''}`);
  if(!popup)return;
  const render=()=>{
    const cursor=new Date(month);
    for(const panel of popup.querySelector('.range-calendar-months').children){
      panel.querySelector('.date-calendar-month').textContent=monthHeading(cursor);
      panel.querySelector('.date-calendar-days').innerHTML=monthDays(cursor,(date,label,number)=>{
        const selected=first?date===first:date===start||date===end;
        const inside=!first&&start&&end&&date>start&&date<end;
        return `<button type="button" data-calendar-date="${date}" aria-label="${label}" aria-pressed="${selected}" ${inside?'data-in-range':''} ${date===current?'aria-current="date"':''}><span>${number}</span></button>`;
      });
      cursor.setUTCMonth(cursor.getUTCMonth()+1);
    }
  };
  render();
  (popup.querySelector('[aria-pressed="true"]')||popup.querySelector('[aria-current="date"]')||popup.querySelector('[data-calendar-date]')).focus({preventScroll:true});
  popup.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {calendar,calendarDate:date}=button.dataset;
    if(calendar==='reset'){
      popup.hidePopover();
      anchor.focus({preventScroll:true});
      save('','');
    }else if(calendar){
      month.setUTCMonth(month.getUTCMonth()+(calendar==='prev'?-1:1));
      render();
    }else if(!first){
      first=date;
      popup.querySelector('.range-calendar-prompt').textContent='Выберите окончание';
      render();
      popup.querySelector(`[data-calendar-date="${date}"]`).focus();
    }else{
      popup.hidePopover();
      anchor.focus({preventScroll:true});
      save(...[first,date].sort());
    }
  });
}

export function openStatusOptions(root,anchor,options,selected,save) {
  const popup=openAnchoredPopover(root,anchor,'date-calendar status-options','Выбор статуса',options.map(({value,label,disabled})=>
    `<button type="button" class="quiet" data-status="${value}" aria-pressed="${value===selected}" ${disabled?'disabled':''}>${label}</button>`).join(''));
  if(!popup)return;
  const buttons=[...popup.querySelectorAll('button:enabled')];
  const initial=popup.querySelector('[aria-pressed="true"]:enabled')||buttons[0];
  initial.focus({preventScroll:true});
  popup.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||button.disabled)return;
    popup.hidePopover();
    anchor.focus({preventScroll:true});
    save(Number(button.dataset.status));
  });
  popup.addEventListener('keydown',event=>{
    if(!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const move=event.key==='ArrowDown'?1:-1;
    buttons[(buttons.indexOf(event.target)+move+buttons.length)%buttons.length].focus();
  });
}

function decorateDateFields(root) {
  const fields=root.querySelectorAll('.date-field input[type="date"]');
  if(!fields.length)return;
  const calendar=document.createElement('section');
  calendar.id='date-calendar';
  calendar.className='date-calendar';
  calendar.setAttribute('popover','auto');
  calendar.setAttribute('role','dialog');
  calendar.setAttribute('aria-label','Выбор даты');
  calendar.innerHTML=`
    <div class="date-calendar-header">
      <div class="date-calendar-month" aria-live="polite"></div>
      <div class="date-calendar-navigation">
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="prev" aria-label="Предыдущий месяц"></button>
        <button type="button" class="quiet icon-button date-calendar-arrow" data-calendar="next" aria-label="Следующий месяц"></button>
      </div>
    </div>
    <div class="date-calendar-body">
      <div class="date-calendar-week">${calendarWeek.map(label=>`<span>${label}</span>`).join('')}</div>
      <div class="date-calendar-days"></div>
      <div class="date-calendar-footer">
        <button type="button" class="quiet" data-calendar="reset"><span>Удалить</span></button>
        <button type="button" class="secondary" data-calendar="today"><span>Сегодня</span></button>
      </div>
    </div>`;
  root.append(calendar);
  const title=calendar.querySelector('.date-calendar-month');
  const days=calendar.querySelector('.date-calendar-days');
  let field,month,pressedOpenField;

  const allowed=date=>{
    const {min,max}=field;
    return (!min||date>=min)&&(!max||date<=max);
  };
  const showMonth=date=>{month=new Date(date+'T00:00:00Z');month.setUTCDate(1);};
  const position=()=>{
    if(!calendar.matches(':popover-open'))return;
    const anchor=field.getBoundingClientRect(),gap=8;
    const panel=field.closest('.settings-panel').getBoundingClientRect();
    const viewportWidth=document.documentElement.clientWidth;
    const left=Math.max(0,panel.left)+gap;
    const right=Math.min(viewportWidth,panel.right)-gap;
    const above=anchor.top-2*gap,below=innerHeight-anchor.bottom-2*gap;
    const openBelow=below>=calendar.scrollHeight||below>=above;
    const available=Math.min(innerHeight-2*gap,openBelow?below:above);
    calendar.style.maxHeight=available+'px';
    const {offsetWidth:width,offsetHeight:height}=calendar;
    const top=openBelow?anchor.bottom+gap:anchor.top-gap-height;
    calendar.style.left=Math.max(left,Math.min(anchor.left,right-width))+'px';
    calendar.style.top=Math.max(gap,Math.min(top,innerHeight-height-gap))+'px';
  };
  const render=()=>{
    const current=today();
    title.textContent=monthHeading(month);
    days.innerHTML=monthDays(month,(date,label,number)=>
      `<button type="button" data-calendar-date="${date}" aria-label="${label}" aria-pressed="${date===field.value}" ${date===current?'aria-current="date"':''} ${allowed(date)?'':'disabled'}><span>${number}</span></button>`);
    calendar.querySelector('[data-calendar="reset"]').hidden=!field.value;
    position();
  };
  const select=date=>{
    calendar.hidePopover();
    field.focus({preventScroll:true});
    if(field.value===date)return;
    field.value=date;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const open=(event,input)=>{
    if(input.disabled||input.readOnly)return;
    event.preventDefault();
    if(calendar.matches(':popover-open')){
      calendar.hidePopover();
      if(field===input){field.focus({preventScroll:true});return;}
    }
    field=input;
    showMonth(input.value||today());
    render();
    calendar.showPopover({source:input});
    input.setAttribute('aria-expanded','true');
    viewportListeners=new AbortController();
    const {signal}=viewportListeners;
    window.addEventListener('resize',position,{signal});
    root.addEventListener('scroll',position,{capture:true,passive:true,signal});
    position();
    const preferred=input.value?'[aria-pressed="true"]:enabled':'[aria-current="date"]:enabled';
    (days.querySelector(preferred)||days.querySelector('button:enabled')||calendar.querySelector('button')).focus({preventScroll:true});
  };

  let viewportListeners;
  calendar.addEventListener('beforetoggle',event=>{
    if(event.newState==='closed'){
      viewportListeners?.abort();
      field.setAttribute('aria-expanded','false');
    }
  });
  calendar.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      event.preventDefault();
      calendar.hidePopover();
      field.focus({preventScroll:true});
    }
  });
  calendar.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.calendarDate){select(button.dataset.calendarDate);return;}
    const action=button.dataset.calendar;
    if(action==='reset'){select('');return;}
    if(action==='today'){
      const current=today();
      if(allowed(current)){select(current);return;}
      showMonth(current);
    }else{
      month.setUTCMonth(month.getUTCMonth()+(action==='prev'?-1:1));
    }
    render();
  });

  for(const input of fields){
    input.setAttribute('aria-haspopup','dialog');
    input.setAttribute('aria-controls',calendar.id);
    input.setAttribute('aria-expanded','false');
    input.addEventListener('pointerdown',()=>{
      pressedOpenField=calendar.matches(':popover-open')&&field===input?input:null;
    });
    input.addEventListener('click',event=>{
      // Браузер может закрыть окно по отпусканию указателя раньше события click.
      const alreadyDismissed=event.detail>0&&pressedOpenField===input&&!calendar.matches(':popover-open');
      pressedOpenField=null;
      if(alreadyDismissed){event.preventDefault();return;}
      open(event,input);
    });
    input.addEventListener('keydown',event=>{
      if(['Enter',' ','F4'].includes(event.key)||(event.altKey&&event.key==='ArrowDown'))open(event,input);
    });
  }
}

export function decorateControls(root) {
  root.querySelectorAll('input[type="text"],textarea').forEach(field=>{
    if(!field.closest('.clearable-field'))addClearButton(field);
  });
  decorateDateFields(root);
  root.querySelectorAll('nav').forEach(nav=>{
    const tabs=[...nav.querySelectorAll('[role="tab"],[data-action^="mode-"]')];if(!tabs.length)return;
    nav.setAttribute('role','tablist');
    nav.setAttribute('aria-label',nav.classList.contains('setup-steps')?'Настройки проекта':'Вид дорожной карты');
    for(const tab of tabs){const active=tab.classList.contains('active');tab.removeAttribute('aria-current');tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
  });
  root.querySelectorAll('[data-action="filter-all"],[data-action="filter-team"]').forEach(button=>button.setAttribute('aria-pressed',String(button.classList.contains('active'))));
  root.querySelectorAll('.project-switcher,.account-menu').forEach(syncDisclosure);
}
export function syncDisclosure(details) {
  const summary=details.querySelector('summary');summary.setAttribute('aria-expanded',String(details.open));
  const menu=details.querySelector('.project-dropdown');
  if(!menu)return;
  summary.setAttribute('aria-haspopup','menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','Проекты');
  menu.id='project-options';summary.setAttribute('aria-controls',menu.id);
  menu.querySelectorAll('button').forEach(button=>{button.setAttribute('role','menuitem');button.tabIndex=-1;});
  if(details.open&&document.activeElement===summary)(menu.querySelector('.selected')||menu.querySelector('button'))?.focus();
}
export function handleComponentKey(event,root) {
  const tab=event.target.closest('[role="tab"]');
  if(tab&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    const tabs=[...tab.closest('nav').querySelectorAll('[role="tab"]:not(:disabled)')],i=tabs.indexOf(tab);
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
    event.preventDefault();tabs.forEach(t=>t.tabIndex=-1);tabs[next].tabIndex=0;tabs[next].focus();return true;
  }
  const details=event.target.closest('.project-switcher,.account-menu');
  if(!details)return false;
  const summary=details.querySelector('summary'),buttons=[...details.querySelectorAll('[role="menuitem"]:not(:disabled)')];
  if(event.key==='Escape'&&details.open){event.preventDefault();details.open=false;summary.focus();return true;}
  if(event.target===summary&&['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();root.querySelectorAll('.project-switcher[open],.account-menu[open]').forEach(other=>{if(other!==details){other.open=false;syncDisclosure(other);}});details.open=true;syncDisclosure(details);(event.key==='ArrowUp'?buttons.at(-1):buttons[0])?.focus();return true;}
  if(!details.open||!buttons.includes(event.target))return false;
  if(event.key==='Tab'){setTimeout(()=>{details.open=false;syncDisclosure(details);},0);return false;}
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
    const i=buttons.indexOf(event.target),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(i+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length;
    event.preventDefault();buttons[next].focus();return true;
  }
  return false;
}
const settingsScroller=root=>root.querySelector('.settings-scroll')||root.querySelector('.settings-panel');

export function captureViewState(root) {
  const focus=document.activeElement,context=focus?.closest?.('[data-period],[data-release],[data-team],[data-module],[data-epic]');
  return {inside:root.contains(focus),action:focus?.dataset?.action,id:focus?.dataset?.id,type:focus?.dataset?.type,key:focus?.dataset?.key,participation:focus?.dataset?.participation,moduleId:focus?.dataset?.moduleId,teamId:focus?.dataset?.teamId,context:context?Object.entries(context.dataset)[0]:null,selection:focus?.type==='text'?[focus.selectionStart,focus.selectionEnd]:null,aside:settingsScroller(root)?.scrollTop||0,map:root.querySelector('.map-scroll')?.scrollLeft||0};
}
export function restoreViewState(root,view) {
  if(!view)return;
  let target;
  if(view.inside&&view.action)target=[...root.querySelectorAll('[data-action]')].find(el=>el.dataset.action===view.action&&(view.type?el.dataset.type===view.type:el.dataset.id===view.id));
  if(view.inside&&view.key){const scope=view.context?root.querySelector(`[data-${view.context[0]}="${view.context[1]}"]`):root;target=scope?.querySelector(`[data-key="${view.key}"]`);}
  if(view.inside&&view.participation)target=[...root.querySelectorAll('[data-participation]')].find(el=>el.dataset.participation===view.participation&&el.dataset.moduleId===view.moduleId&&el.dataset.teamId===view.teamId);
  if(target?.closest('details:not([open])'))target=target.closest('details').querySelector('summary');
  if(view.inside&&!target)target=root.querySelector('.panel-layout-button,.floating-panel-button,.project-switcher summary');
  target?.focus({preventScroll:true});
  if(target?.type==='text'&&view.selection)target.setSelectionRange(...view.selection);
  const aside=settingsScroller(root),map=root.querySelector('.map-scroll');if(aside)aside.scrollTop=view.aside;if(map)map.scrollLeft=view.map;
}

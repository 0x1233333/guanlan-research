import {TIMEFRAME_OPTIONS,timeframeLabel} from './timeframes.js';

export function mountTimeframePicker(trigger,{onSelect}){
  const menu=document.createElement('div');
  menu.id='timeframe-menu';menu.className='timeframe-menu';menu.hidden=true;
  menu.setAttribute('role','menu');menu.setAttribute('aria-label','图表周期');
  let group='',current='1h';
  for(const t of TIMEFRAME_OPTIONS){
    if(group!==t.group){group=t.group;const heading=document.createElement('div');heading.className='timeframe-group';heading.textContent=group;heading.setAttribute('role','presentation');menu.append(heading);}
    const button=document.createElement('button');button.type='button';button.dataset.timeframe=t.id;
    button.setAttribute('role','menuitemradio');button.tabIndex=-1;
    const label=document.createElement('span');label.textContent=t.label;button.append(label);
    const note=document.createElement('small');button.append(note);menu.append(button);
  }
  document.body.append(menu);
  const buttons=[...menu.querySelectorAll('button')];
  const position=()=>{const r=trigger.getBoundingClientRect(),width=Math.min(250,innerWidth-16);menu.style.width=`${width}px`;menu.style.left=`${Math.max(8,Math.min(r.left,innerWidth-width-8))}px`;menu.style.top=`${Math.min(r.bottom+5,innerHeight-90)}px`;menu.style.maxHeight=`${Math.max(70,innerHeight-r.bottom-16)}px`;};
  const close=(focus=false)=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus();};
  const open=()=>{menu.hidden=false;position();trigger.setAttribute('aria-expanded','true');const b=buttons.find(b=>b.dataset.timeframe===current)||buttons[0];b.focus({preventScroll:true});b.scrollIntoView({block:'nearest'});};
  trigger.addEventListener('click',()=>menu.hidden?open():close());
  trigger.addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();open();}});
  menu.addEventListener('click',e=>{const b=e.target.closest('button[data-timeframe]');if(!b)return;e.stopPropagation();close(true);void onSelect(b.dataset.timeframe);});
  menu.addEventListener('keydown',e=>{const i=buttons.indexOf(document.activeElement);let next;
    if(e.key==='ArrowDown')next=(i+1)%buttons.length;
    if(e.key==='ArrowUp')next=(i+buttons.length-1)%buttons.length;
    if(e.key==='Home')next=0;if(e.key==='End')next=buttons.length-1;
    if(next!==undefined){e.preventDefault();buttons[next].focus();}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}
    if(e.key==='Tab')close();
  });
  document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!trigger.contains(e.target))close();});
  window.addEventListener('resize',()=>{if(!menu.hidden)position();});
  window.addEventListener('scroll',e=>{if(!menu.hidden&&!menu.contains(e.target))position();},true);
  return {close,update(value,supported){current=value;trigger.querySelector('[data-timeframe-label]').textContent=timeframeLabel(value);trigger.setAttribute('aria-label',`图表周期 ${timeframeLabel(value)}`);
    for(const b of buttons){const available=supported.includes(b.dataset.timeframe),selected=b.dataset.timeframe===value;
      b.classList.toggle('active',selected);b.classList.toggle('unavailable',!available);b.setAttribute('aria-checked',String(selected));
      b.querySelector('small').textContent=available?'':'无此周期';b.title=available?timeframeLabel(b.dataset.timeframe):'没有对应划分的数据';
    }
  }};
}

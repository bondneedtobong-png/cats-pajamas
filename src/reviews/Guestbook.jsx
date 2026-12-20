import {useEffect,useState,useRef} from 'react';
import service from './ReviewsService.js';
import {reviewLink} from './link.js';
import './guestbook.css';

const num=n=>String(n).padStart(2,'0');
function Seal(){
  return <svg aria-hidden="true" width="52" height="52" viewBox="0 0 60 60" fill="none" stroke="currentColor" strokeWidth="1.4">
    <circle cx="30" cy="30" r="28"/><circle cx="30" cy="30" r="25" strokeDasharray="1 3"/>
    <path d="M14 32L16 14L25 22Q30 20 35 22L44 14L46 32Q46 44 30 46Q14 44 14 32Z"/>
    <path d="M20 29q3 5 7 0m6 0q4 5 7 0M27 34h6l-3 3zM30 37q-3 5-6 1m6-1q3 5 6 1M21 35L9 33m12 5L10 40m29-5l12-2m-12 5l11 2"/>
  </svg>
}

export function ReviewCard({r,en=false,full=false,onRead}){
  const ref=useRef(null);
  const [long,setLong]=useState(false);
  useEffect(()=>{
    const node=ref.current;
    const measure=()=>setLong(node.scrollHeight>node.clientHeight+2);
    const observer=new ResizeObserver(measure);
    observer.observe(node);measure();
    return ()=>observer.disconnect();
  },[r.text,full]);
  const link=reviewLink(r.url);
  return <article className={'gb-card'+(full?' gb-full':'')}>
    <header><Seal/><div><strong>{r.author||(en?'Guest':'Гость')}</strong>
      <span aria-label={r.rating+' / 5'}>{'★'.repeat(r.rating)}{'☆'.repeat(5-r.rating)}</span></div></header>
    <p ref={ref}>{r.text}</p>
    {!full&&long&&<button type="button" className="gb-more" onClick={onRead}>{en?'Read in full':'Читать целиком'} ↗</button>}
    {!full&&r.text.trim().length>0&&r.text.trim().length<42&&!r.text.includes('\n')&&<svg className="gb-nap" aria-hidden="true" viewBox="0 0 210 80" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 67h196M19 62h13m146 0h15M74 48C87 1 163 5 169 50Q171 60 158 61H70"/>
      <path d="M157 44C194 16 200 45 186 53Q178 58 163 57M82 46Q97 40 118 49C145 57 144 39 133 42Q123 45 139 49"/>
      <path d="M40 48L37 25L53 36Q60 33 67 36L81 25L78 49Q76 60 59 60Q41 60 40 48Z M46 46q4 5 8 0m10 0q4 5 8 0m-15 4h4l-2 2zM45 52l-14-1m13 4-11 3m41-6 11-1m-12 4 11 3M51 60q-8-8-12 1h12m16-1q8-8 12 1H67"/>
      <path d="M21 37h6l-6 6h6M12 23h8l-8 8h8M25 5h11L25 16h11M118 19l-1 9m8-9-2 10m10-8-4 9"/>
    </svg>}
    <footer><time>{r.date&&new Date(r.date+'T12:00:00').toLocaleDateString(en?'en-GB':'ru-RU',{day:'numeric',month:'short',year:'numeric'})}</time>
    {link?.url?<a href={link.url} target="_blank" rel="noopener noreferrer">{link.label} ↗</a>:<span>{r.id?.startsWith('rv_demo_')?(en?'Sample':'Демо'):en?'Guest':'Гость клуба'}</span>}</footer>
  </article>
}

export function Reading({r,en,onClose}){
  const ref=useRef(null);
  useEffect(()=>{const d=ref.current;d.showModal();return ()=>d.close()},[]);
  return <dialog data-theme="A" className="gb-dialog" ref={ref} onCancel={onClose} onClick={e=>{if(e.target===ref.current)onClose()}}>
    <button onClick={onClose}>{en?'Close':'Закрыть'} ×</button>
    <ReviewCard r={r} en={en} full/>
  </dialog>
}

function BoundBook({index,turn,pair,rows,move,en,card}){
  const closed=index<0;
  const cover=en?'Open guestbook':'Открыть гостевую книгу';
  const close=en?'Close book':'Закрыть книгу';
  const prev=en?'Previous page':'Назад';
  const next=en?'Next page':'Дальше';
  const faces=(k,side,passive=false)=>{
    const action=side<0?(index===0?close:prev):(index+(pair?2:1)>=rows.length?close:next);
    return <div className={'gb-leaf '+(side<0?'gb-left':'gb-right')}
      onClick={passive?undefined:e=>{
        if(e.target.closest('a,button')||window.getSelection()?.type==='Range')return;
        const box=e.currentTarget.getBoundingClientRect();
        move(!pair&&e.clientX<box.left+box.width*.34?-1:side);
      }}>
      {rows[k]?card(rows[k]):<Seal/>}
      <small>{rows[k]?num(k+1):'✦'}</small>
      {!passive&&<button className="gb-hit" aria-label={action} onClick={()=>move(side)}/>}
      {!pair&&!passive&&<button className="gb-hit gb-hit-left" aria-label={index?prev:close} onClick={()=>move(-1)}/>}
    </div>
  };
  const jacket=<div className="gb-jacket"><span/></div>;
  const binding=turn&&(turn.from<0||closed);
  const forward=turn?.direction>0;
  const source=turn?.from??index;
  const visible=closed?source:index;
  const left=turn&&forward?source:visible;
  const right=turn&&!forward?source:visible;
  return <div className={'gb-binding'+(pair?' gb-pair':'')+(closed?' gb-shut':'')+(binding?' gb-binding-turn':'')}>
    {closed&&!turn?<button className="gb-cover" aria-label={cover} onClick={()=>move(1)}>{jacket}</button>:
    <div className="gb-book" {...(turn?{inert:''}:{})}>
      {pair&&!binding&&faces(left,-1)}
      {faces(pair?right+1:visible,1)}
      {turn&&<div className={'gb-sheet'+(forward?'':' gb-rewind')+(binding?' gb-opening':'')} aria-hidden="true">
        <div className="gb-front">{binding?jacket:faces(source+(pair&&forward?1:0),forward?1:-1,true)}</div>
        <div className="gb-verso">{faces(visible+(pair&&!forward&&!binding?1:0),forward?-1:1,true)}</div>
      </div>}
    </div>}
  </div>
}

export default function Guestbook({lang,onReady}){
  const en=lang==='en';
  const [rows,setRows]=useState([]);
  const [i,set]=useState(-1);
  const [turn,animate]=useState(null);
  const [open,read]=useState(null);
  const start=useRef();
  const stage=useRef(null);
  const [wide,resize]=useState(()=>innerWidth>=900);
  useEffect(()=>{
    const mq=matchMedia('(min-width:900px)');
    const update=()=>{
      animate(null);
      resize(mq.matches);
    };
    mq.addEventListener('change',update);
    let live=true;
    service.getPublic().then(list=>{if(live)setRows(list)}).catch(()=>{});
    return ()=>{live=false;mq.removeEventListener('change',update)};
  },[]);
  const n=rows.length;
  useEffect(()=>{
    onReady?.(n>0);
    if(n&&location.hash==='#reviews')requestAnimationFrame(()=>document.getElementById('reviews')?.scrollIntoView({behavior:'instant'}));
  },[n,onReady]);
  useEffect(()=>{
    if(!turn)return;
    const id=setTimeout(()=>animate(null),920);
    return ()=>clearTimeout(id);
  },[turn]);
  useEffect(()=>{
    if(wide)set(k=>k<0?k:k-k%2);
  },[wide]);
  if(!n)return null;
  const pair=wide&&n>1;
  const step=pair?2:1;
  const move=d=>{
    if(turn||open)return;
    if(i<0&&d<0)return;
    stage.current?.focus({preventScroll:true});
    const target=i<0?0:i+step*d;
    const dest=target<0||target>=n?-1:target;
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      animate({from:i,direction:dest<0?-1:d});
    }
    set(dest);
  };

  const card=r=><ReviewCard r={r} en={en} onRead={()=>read(r)}/>;
  return <section id="reviews" className="gb" aria-label={en?'Guestbook':'Гостевая книга'} onKeyDown={e=>{
    if(open||e.target.closest('a,dialog'))return;
    if(e.key==='Escape'&&i>=0&&!turn){set(-1);return}
    if(e.key==='ArrowLeft')move(-1);
    if(e.key==='ArrowRight')move(1);
  }}>
    <div className="chapter-glow"><span className="sec-label">{en?'Chapter V · Guest reviews':'Глава V · Отзывы гостей'}</span></div>
    <h2>{en?'Guestbook':'Гостевая книга'}</h2>
    <div ref={stage} tabIndex={-1} className="gb-stage"
      onTouchStart={e=>{const t=e.touches[0];start.current=[t.clientX,t.clientY]}}
      onTouchEnd={e=>{if(!start.current)return;const t=e.changedTouches[0],dx=t.clientX-start.current[0];if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(t.clientY-start.current[1])*1.5)move(dx<0?1:-1);start.current=null}}>
      <BoundBook index={i} turn={turn} pair={pair} rows={rows} move={move} en={en} card={card}/>
    </div>
    <div className="gb-controls" aria-live="polite">
      {i<0?(en?'Click to open':'Нажмите, чтобы открыть'):<span>{num(i+1)}{pair&&i+1<n?'–'+num(i+2):''}　/　{num(n)}</span>}
    </div>
    {open&&<Reading r={open} en={en} onClose={()=>read(null)}/>}
  </section>
}

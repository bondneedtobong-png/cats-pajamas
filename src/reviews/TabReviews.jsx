import {useEffect,useState} from 'react';
import service from './ReviewsService.js';
import {reviewLink} from './link.js';
import {ReviewCard,Reading} from './Guestbook.jsx';

const blank=()=>({author:'',url:'',text:'',date:new Date(Date.now()+14400000).toISOString().slice(0,10),rating:5,active:true});
export default function TabReviews(){
  const [rows,list]=useState([]);
  const [draft,set]=useState(null);
  const [busy,lock]=useState(false);
  const [error,fail]=useState('');
  const [open,read]=useState(false);
  const [drag,hold]=useState(null);
  const [target,over]=useState(null);
  const link=reviewLink(draft?.url);
  const duplicate=link?.key&&rows.find(r=>r.id!==draft.id&&reviewLink(r.url)?.key===link.key);
  const reload=async()=>list(await service.getAllAdmin());
  useEffect(()=>{reload().catch(e=>fail(e.message))},[]);
  async function run(fn){
    if(busy)return;
    lock(true);fail('');
    try{await fn();set(null);await reload()}catch(e){fail(e.message)}finally{lock(false)}
  }
  function move(a,b){
    if(a==null||a===b||busy)return;
    const copy=rows.slice();
    copy.splice(b,0,...copy.splice(a,1));
    run(()=>service.reorder(copy.map(r=>r.id)));
  }
  const bind=k=>({value:draft[k],onChange:e=>set({...draft,[k]:e.target.value})});
  return <div className="gb-admin" data-theme="A">
    {error&&<p role="alert">{error}</p>}
    {draft?<form onSubmit={e=>{e.preventDefault();if(link&&!duplicate)run(()=>draft.id?service.update(draft.id,draft):service.create(draft))}}>
      <fieldset disabled={busy}>
        <legend>{draft.id?'Изменить отзыв':'Новый отзыв'}</legend>
        <label>Ссылка на оригинал<input type="url" placeholder="https://…" {...bind('url')}/></label>
        <span role="status">{!link?'Нужна HTTPS-ссылка на Яндекс Карты или 2ГИС':duplicate?'Эта ссылка уже добавлена · '+duplicate.author:link.label}</span>
        <label>Автор<input required maxLength={100} {...bind('author')}/></label>
        <div className="ga-line">
          <label>Дата<input type="date" required {...bind('date')}/></label>
          <label>Оценка<select value={draft.rating} onChange={e=>set({...draft,rating:+e.target.value})}>{[5,4,3,2,1].map(n=><option value={n} key={n}>{'★'.repeat(n)}</option>)}</select></label>
        </div>
        <label>Текст отзыва<textarea rows={6} required maxLength={20000} {...bind('text')}/></label>
        <label><input type="checkbox" checked={draft.active} onChange={e=>set({...draft,active:e.target.checked})}/> Показывать на сайте</label>
        <div className="ga-line"><button className="gb-save" disabled={!link||!!duplicate||!draft.author.trim()||!draft.text.trim()}>Сохранить</button>
        <button type="button" onClick={()=>{set(null);fail('')}}>Отмена</button></div>
      </fieldset>
      <div className="ga-preview">Предпросмотр<ReviewCard r={draft} onRead={()=>read(true)}/></div>
    </form>:<>
    <div className="ga-line"><button disabled={busy} className="gb-save" onClick={()=>set(blank())}>Добавить отзыв</button>
    <span>Перетащите строку или используйте стрелки</span></div>
    {rows.map((r,i)=><div key={r.id} className="ga-row" draggable={!busy} data-over={target===i}
      onDragStart={e=>{e.dataTransfer.setData('text/plain',r.id);hold(i)}}
      onDragOver={e=>{e.preventDefault();over(i)}} onDrop={e=>{e.preventDefault();move(drag,i);over(null);hold(null)}} onDragEnd={()=>{hold(null);over(null)}}>
      <div>⠿ {i+1} <button disabled={busy||!i} aria-label="Выше" onClick={()=>move(i,i-1)}>↑</button>
      <button disabled={busy||i===rows.length-1} aria-label="Ниже" onClick={()=>move(i,i+1)}>↓</button></div>
      <div className="ga-summary"><b>{r.author}</b> · {r.rating} ★ · {r.date} · {r.id.startsWith('rv_demo_')?'Демо':reviewLink(r.url)?.label}<p>{r.text}</p></div>
      <div><button disabled={busy} onClick={()=>run(()=>service.update(r.id,{active:!r.active}))}>{r.active?'Скрыть':'Показать'}</button>
      <button disabled={busy} onClick={()=>set(r)}>Изменить</button>
      <button disabled={busy} onClick={()=>{if(window.confirm('Удалить отзыв от '+r.author+'?'))run(()=>service.remove(r.id))}}>Удалить</button></div>
    </div>)}
    </>}
    {open&&draft&&<Reading r={draft} onClose={()=>read(false)}/>}
  </div>
}

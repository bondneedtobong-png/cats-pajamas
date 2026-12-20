import {apiFetch} from '../api.js';
import {useState,useEffect,useRef} from 'react';
import Team from '../sections/Team.jsx';
import TeamService from '../team/TeamService.js';
import {useFeedback} from '../ui/FeedbackProvider.jsx';
import {Upload} from './Workspace.jsx';

const slots = [['photoWorkUrl','За стойкой'],['photoUrl','Портрет и аватар'],['photoFunUrl','Вне смены']];
const fields = [['name','Имя'],['role','Должность'],['spec','Специализация'],['quote','Цитата'],['quoteSource','Автор или источник'],['bio','О себе']];
const blank = {id:'new',active:false,name:'',role:'',spec:'',quote:'',quoteSource:'',bio:'',photoUrl:'',photoWorkUrl:'',photoFunUrl:''};

export default function TeamBoard({members,setMembers,onMove,guard}){
  const [selected,select]=useState(null);
  const [changes,change]=useState({});
  const [saving,setSaving]=useState(false);
  const [uploads,setUploads]=useState(0);
  const board=useRef(null);
  const jump=selector=>{
    const target=board.current?.querySelector(selector);
    target?.scrollIntoView({block:'center'});
    target?.focus({preventScroll:true});
  };
  const {toast,confirm}=useFeedback();
  const creating=selected==='new';
  const current=creating?blank:members.find(m=>m.id===selected)||members[0];
  const draft={...current,...changes};
  const dirty=creating||Object.keys(changes).length>0;
  const pending=saving||uploads>0;
  const all=creating?[...members,draft]:members.map(m=>m.id===current.id?draft:m);
  const index=all.findIndex(m=>m.id===draft.id);
  const set=(key,value)=>change(old=>({...old,[key]:value}));
  const track=delta=>setUploads(n=>n+delta);

  useEffect(()=>{
    guard.current=async()=>pending?false:!dirty || await confirm({title:'Закрыть редактор?',message:'Правки не сохранены. Выйти без сохранения?',confirmLabel:'Выйти без сохранения',danger:true});
    return ()=>{guard.current=null};
  },[guard,dirty,pending,confirm]);
  useEffect(()=>{
    const active=board.current?.querySelector('.tm3__ava--on');
    if(active && active.parentNode.scrollWidth>active.parentNode.clientWidth)
      active.parentNode.scrollLeft=active.offsetLeft-active.parentNode.clientWidth/2+active.offsetWidth/2;
  },[current?.id]);
  useEffect(()=>{
    if(!dirty && !pending)return;
    function warn(e){e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty,pending]);

  async function choose(id){
    if(pending || id===current?.id)return;
    if(dirty && !await confirm({title:'Отменить изменения?',message:'Несохранённые правки будут потеряны.',confirmLabel:'Отменить правки',danger:true}))return;
    change({});select(id);
    if(id===blank.id)requestAnimationFrame(()=>jump(".team-fields input"));
  }
  async function save(e){
    e.preventDefault();
    if(pending || !dirty)return;
    if(!draft.name.trim())return toast.error('Введите имя бармена');
    setSaving(true);
    try{
      const {id,...data}=creating?draft:{id:draft.id,...changes};
      for(const [key] of slots){
        if(!data[key]?.startsWith('data:'))continue;
        const result=await apiFetch('/api/gallery',{method:'POST',body:{action:'team',image:data[key].split(',')[1]}});
        data[key]=result.src;
        set(key,result.src);
      }
      const saved=creating?await TeamService.create(data):await TeamService.update(id,data);
      setMembers(list=>creating?[...list,saved]:list.map(m=>m.id===id?saved:m));
      select(saved.id);change({});
      toast.success(saved.active?'Стенд обновлён':'Карточка сохранена и скрыта с сайта');
    }catch(err){toast.error(err.message)}
    finally{setSaving(false)}
  }
  async function remove(){
    if(!await confirm({title:'Удалить карточку?',message:current.name+' исчезнет со стенда. Это действие нельзя отменить.',confirmLabel:'Удалить',danger:true}))return;
    setSaving(true);
    try{
      await TeamService.remove(current.id);
      setMembers(list=>list.filter(m=>m.id!==current.id));select(null);change({});
      toast.success('Карточка удалена');
    }catch(err){toast.error(err.message)}
    finally{setSaving(false)}
  }
  async function move(direction){
    setSaving(true);select(current.id);
    try{await onMove(current.id,direction)}finally{setSaving(false)}
  }
  return <div className="team-board" ref={board}>
    <div className="team-tools">
      <strong>{current ? draft.name || 'Новая карточка' : 'Команда пока пуста'}</strong>
      {current && <span>{dirty?'Есть изменения':current.active?'На сайте':'Скрыто с сайта'}</span>}
      {current && <>
        <button className="adm-btn adm-btn--ghost" onClick={()=>jump('.team-fields input')}>Текст</button>
        <button className="adm-btn adm-btn--ghost" onClick={()=>jump('.team-slots')}>Фото</button>
      </>}
      <button className="adm-btn adm-btn--ghost" disabled={pending||creating} onClick={()=>choose('new')}>＋ Добавить участника</button>
    </div>
    {current && <>
      <Team preview={{members:all,index,choose}}/>
      <form onSubmit={save}>
        <div className="team-tools">
          <label><input disabled={pending} type="checkbox" checked={!!draft.active} onChange={e=>set('active',e.target.checked)}/> Показывать на сайте</label>
          <button type="button" disabled={pending||creating||index===0} className="adm-btn adm-btn--ghost" onClick={()=>move('up')}>← Левее</button>
          <button type="button" disabled={pending||creating||index===members.length-1} className="adm-btn adm-btn--ghost" onClick={()=>move('down')}>Правее →</button>
          <button className="adm-btn adm-btn--primary" disabled={pending||!dirty}>{uploads?'Загрузка…':saving?'Сохранение…':'Сохранить'}</button>
          {dirty && <button type="button" className="adm-btn adm-btn--ghost" disabled={pending} onClick={()=>{change({});if(creating)select(null)}}>Отменить правки</button>}
        </div>
        <fieldset tabIndex={-1} disabled={saving} className="team-slots">
          {slots.map(([key,label])=><div key={key}>
            <strong>{label}</strong>
            {draft[key] ? <img src={draft[key]} alt={label}/> : <span>Нет фото</span>}
            <Upload track={track} onFile={src=>set(key,src)}/>
            {draft[key] && <button type="button" className="adm-btn adm-btn--ghost" disabled={pending} onClick={()=>set(key,'')}>Удалить фото</button>}
          </div>)}
        </fieldset>
        <fieldset disabled={saving} className="team-fields">
          {fields.map(([key,label])=>{
            const Input=['bio','quote'].includes(key)?'textarea':'input';
            return <label key={key}>{label}<Input className="adm-form-input" required={key==='name'} value={draft[key]||''} onChange={e=>set(key,e.target.value)}/></label>
          })}
        </fieldset>
        <div className="team-tools">
          {!creating && <button type="button" disabled={pending} className="adm-btn adm-btn--ghost" onClick={remove}>Удалить карточку</button>}
          <button type="button" className="adm-btn adm-btn--ghost" onClick={()=>jump('.tm3__body')}>К стенду ↑</button>
          <button className="adm-btn adm-btn--primary" disabled={pending||!dirty}>Сохранить изменения</button>
        </div>
      </form>
    </>}
  </div>
}

import {useState,useEffect,useRef} from 'react';
import {apiFetch} from '../api.js';
import BookingService from '../booking/BookingService.js';
import {useFeedback} from '../ui/FeedbackProvider.jsx';

export const roles = {guest:'Гость',host:'Хостес',editor:'Редактор',admin:'Администратор'};
export const access = {
  admin:['reservations','guests','tables','events','team','gallery','reviews','press'],
  host:['reservations'],
  editor:['events','team','gallery'],
};
export const titles = {reservations:'Брони',guests:'Гости',tables:'Столы',events:'События',team:'Команда',gallery:'Витрина',reviews:'Отзывы',press:'Издания'};

export function Upload({onFile,wall=false,track}) {
  const [busy,setBusy]=useState(false);
  const {toast}=useFeedback();
  async function upload(e){
    const files=Array.from(e.target.files);
    e.target.value='';
    track?.(1);
    setBusy(true);
    for(const file of files){
      try{
        if(file.size>8388608)throw new Error('Файл больше 8 МБ');
        const image=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result);
          reader.onerror=()=>reject(new Error('Не удалось прочитать файл'));
          reader.readAsDataURL(file);
        });
        if(!wall){
          const preview=new Image();
          preview.src=image;
          await preview.decode();
          onFile(image);
          continue;
        }
        const data=await apiFetch('/api/gallery',{method:'POST',body:{action:'wall',image:image.split(',')[1]}});
        onFile(data.src);
      }catch(err){toast.error(file.name+' · '+err.message)}
    }
    track?.(-1);
    setBusy(false);
  }
  return <label className="studio-upload">{busy?'Загрузка…':wall?'＋ Добавить фото':'Загрузить с устройства'}
    <input type="file" disabled={busy} multiple={wall} accept="image/jpeg,image/png,image/webp" onChange={upload}/>
  </label>;
}

export function Gallery(){
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const revision=useRef(0);
  const {toast,confirm}=useFeedback();
  async function load(){
    const id=++revision.current;
    try{
      const result=await apiFetch('/api/gallery?admin=1');
      if(id===revision.current){setData(result);setError('')}
    }catch(e){if(id===revision.current)setError(e.message)}
  }
  useEffect(()=>{load()},[]);
  async function change(photo,restore){
    if(!restore && !await confirm({title:'Удалить фото с витрины?',message:photo.original?'Снимок исчезнет с главной. Вернуть его можно из раздела удалённых.':'Загруженный файл будет удалён без возможности восстановления.',confirmLabel:'Удалить',danger:true}))return;
    try{
      await apiFetch('/api/gallery',{method:'POST',body:{action:restore?'restore':'remove',name:photo.name}});
      await load();
      toast.success(restore?'Фото восстановлено':'Фото удалено с витрины');
    }catch(e){toast.error(e.message)}
  }
  const grid=(list,restore=false)=><div className="studio-grid">{list.map((p,i)=><article key={p.name}>
    <img src={p.srcSm||p.src} alt={'Фото '+(i+1)} loading="lazy"/>
    <button className="adm-btn adm-btn--ghost" onClick={()=>change(p,restore)}>{restore?'Восстановить':'Удалить'}</button>
  </article>)}</div>;
  return <section className="adm-tab">
    <Upload wall onFile={()=>{load();toast.success('Фото опубликовано')}}/>
    <p>JPEG, PNG или WebP до 8 МБ. Выбранные снимки сразу попадут на главную страницу.</p>
    {error && <p role="alert">{error} <button onClick={load}>Повторить</button></p>}
    {data && <>
      <h3>На витрине · {data.photos.length}</h3>
      {grid(data.photos)}
      {!!data.archived.length && <details><summary>Удалённые из исходной коллекции · {data.archived.length}</summary>{grid(data.archived,true)}</details>}
    </>}
  </section>
}

export function EditRecord({guest,booking,close,saved}){
  const ref=useRef(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{const d=ref.current;d.showModal();return ()=>d.close()},[]);
  async function submit(e){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const name=data.get('name').trim();
    if(!name)return setError('Введите имя');
    setBusy(true);
    try{
      if(guest)await apiFetch('/api/guests',{method:'POST',body:{action:'rename',userId:guest.id,name}});
      else {
        const {id,status,tableId,date,timeFrom,timeTo,guestsCount}=booking;
        await BookingService.updateReservation(id,{guestName:name,...(booking.guestTelegram?{}:{guestPhone:data.get('phone').trim()}),note:data.get('note').trim(),guestsCount:Number(data.get('count'))},{status,tableId,date,timeFrom,timeTo,guestsCount});
      }
      saved();close();
    }catch(err){setError(err.message);setBusy(false)}
  }
  return <dialog className="studio-edit" ref={ref} onCancel={close}>
    <form onSubmit={submit}>
      <h2>{guest?'Профиль гостя':'Редактирование брони'}</h2>
      <label>Имя<input required maxLength={80} className="adm-form-input" name="name" defaultValue={guest?.name||booking?.guestName}/></label>
      {booking&&<>
        {booking.guestTelegram?<p>Telegram · {booking.guestTelegram}</p>:<label>Телефон<input type="tel" maxLength={32} className="adm-form-input" name="phone" defaultValue={booking.guestPhone}/></label>}
        <label>Гостей<input type="number" required min="1" className="adm-form-input" name="count" defaultValue={booking.guestsCount}/></label>
        <label>Пожелания<textarea maxLength={500} className="adm-form-input" name="note" defaultValue={booking.note}/></label>
      </>}
      {error&&<p role="alert">{error}</p>}
      <div className="adm-actions"><button className="adm-btn adm-btn--primary" disabled={busy}>Сохранить</button><button type="button" className="adm-btn adm-btn--ghost" onClick={close}>Отмена</button></div>
    </form>
  </dialog>
}

import {useCallback,useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import AuthService from '../auth/AuthService.js';
import {apiFetch} from '../api.js';
import BookingService from './BookingService.js';
import {reservationInstant,buildTimeSlots,upcomingEveningDates,visitDate} from './barTime.js';
import {usePageMeta} from '../usePageMeta.js';
import {useTelegramWebApp} from '../useTelegramWebApp.js';
import Host from './Host.jsx';
import './visit.css';

const questions=[
  ['На какой вечер вас записать?', 'Выберите вечер в Самаре. После полуночи укажу точную дату.'],
  ['К которому часу вас ждать?', 'Время самарское. Если планы изменятся, позвоните нам.'],
  ['Сколько вас будет?', 'Посчитайте всех, включая себя.'],
  ['На чьё имя записать?', 'Достаточно имени, которое назовёте на входе.'],
  ['Как с вами связаться?', 'Бармен проверит места и ответит лично. Регистрация не нужна.'],
  ['Есть пожелания?', 'Можете рассказать о поводе для встречи или пропустить этот шаг.'],
  ['Всё верно?', 'После вашего подтверждения передам заявку барменам. Конкретный стол пока не назначаем.'],
  ['Заявка принята', 'Это ещё не подтверждение брони. Бармен проверит места и свяжется с вами.']
];
function day(iso){
  return new Date(iso+'T12:00:00Z').toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'long',timeZone:'Europe/Samara'});
}
const newId=()=>crypto.randomUUID().replaceAll('-','');
export default function VisitPage(){
  usePageMeta({title:'Заявка на бронь — The Cat’s Pajamas Club',description:'Выберите вечер, время и способ связи с барменом.'});
  const [user,setUser]=useState(AuthService.getCurrentUser);
  useTelegramWebApp(useCallback(()=>setUser(AuthService.getCurrentUser()),[]));
  const [step,setStep]=useState(0);
  const [editing,setEditing]=useState(false);
  const [reload,refresh]=useState(0);
  const [dates,setDates]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const sending=useRef(false);
  const [id]=useState(newId);
  const [v,set]=useState({date:'',timeFrom:'',guestsCount:2,channel:'phone',note:''});
  const change=patch=>{set(old=>({...old,...patch}));setError('')};
  const name=v.name??user?.name??'';
  const phone=v.phone??(user?.phone?'+'+user.phone:'');
  const telegram=v.telegram??(user?.telegramUsername?'@'+user.telegramUsername:'');
  const contact=(v.channel==='phone'?phone:telegram).trim();
  const arrival=v.timeFrom?day(visitDate(v.date,v.timeFrom))+' · '+v.timeFrom:'';
  const go=n=>{setError('');setStep(n)};
  const next=()=>go(editing?6:step+1);
  useEffect(()=>{
    let active=true;
    BookingService.getBookingDates().then(c=>{
      if(!active)return;
      setDates(upcomingEveningDates(30).filter((d,i)=>!(i===0&&c.blockToday||i===1&&c.blockTomorrow||c.blockedDates?.includes(d))&&futureSlots(d).length));
    }).catch(()=>{if(active)setError('Не удалось загрузить даты. Проверьте соединение.')});
    return ()=>{active=false};
  },[reload]);
  async function submit(e){
    e.preventDefault();
    if(step===3&&!name.trim())return setError('Введите имя.');
    if(step===4 && (v.channel==='phone'?!/^\+?\d{10,15}$/.test(contact.replace(/[ ()-]/g,'')):!/^@[A-Za-z][A-Za-z0-9_]{4,31}$/.test(contact)))return setError(v.channel==='phone'?'Введите телефон с кодом страны.':'Нужен Telegram в формате @username.');
    if(step!==6)return next();
    if(sending.current)return;
    sending.current=true;setBusy(true);setError('');
    try{
      await apiFetch('/api/reservations',{method:'POST',signal:AbortSignal.timeout(20000),body:{
        action:'request_visit',requestId:id,date:v.date,timeFrom:v.timeFrom,guestsCount:Number(v.guestsCount),
        guestName:name.trim(),channel:v.channel,contact,note:v.note.trim()
      }});
      go(7);
    }catch(err){
      setError(err.status?err.message:'Не удалось проверить отправку. Повторите попытку с этой страницы.');
      refresh(n=>n+1);
    }finally{setBusy(false);sending.current=false}
  }
  const slots=v.date?futureSlots(v.date):[];
  return <main className="visit" data-theme="A">
    <header><Link to="/">← В клуб</Link><span>CAT’S PAJAMAS</span><a href="tel:+79084180009">Позвонить</a></header>
    <div className="visit-stage">
      <Host done={step===7}/>
      <section className="visit-card">
        <div className="visit-kicker">Кот-хостес <span>{step===7?'Заявка № '+id.slice(-6).toUpperCase():step===6?'Проверка':(step+1)+' / 6'}</span></div>
        <div className="visit-progress"><i style={{width:Math.min(100,(step+1)*100/7)+'%'}}/></div>
        <form key={step} onSubmit={submit}>
          <h1 aria-live="polite">{step===4?name.trim()+', как с вами связаться?':questions[step][0]}</h1>
          <p>{questions[step][1]}</p>
          {step===0&&<>
            <small>Можно без регистрации. Места проверит бармен.</small>
            {!dates&&!error&&<p>Сверяюсь с календарём…</p>}
            {error&&<button type="button" onClick={()=>{setError('');refresh(n=>n+1)}}>Повторить</button>}
            {dates?.length===0&&<p>Свободных дат для заявок пока нет. Позвоните в бар.</p>}
            <div className="visit-dates">{dates?.map(d=><button type="button" key={d} aria-pressed={v.date===d} onClick={()=>{change({date:d,timeFrom:''});go(1)}}>{day(d)}</button>)}</div>
          </>}
          {step===1&&<>
            {!slots.length&&<p>На этот вечер запись завершена. Выберите другую дату.</p>}
            {[false,true].map(late=>{
              const times=slots.filter(t=>(visitDate(v.date,t)!==v.date)===late);
              return times.length>0&&<div key={String(late)}><strong>{day(visitDate(v.date,times[0]))}</strong>
                <div className="visit-times">{times.map(t=><button key={t} type="button" aria-pressed={v.timeFrom===t} onClick={()=>{change({timeFrom:t});next()}}>{t}</button>)}</div></div>
            })}
          </>}
          {step===2&&<div className="visit-number">
            <button type="button" aria-label="Уменьшить" onClick={()=>change({guestsCount:Math.max(1,+v.guestsCount-1)})}>−</button>
            <input aria-label="Гостей" type="number" inputMode="numeric" min="1" max="99" required value={v.guestsCount} onChange={e=>change({guestsCount:e.target.value})}/>
            <button type="button" aria-label="Увеличить" onClick={()=>change({guestsCount:Math.min(99,+v.guestsCount+1)})}>+</button>
          </div>}
          {step===3&&<input aria-label="Имя" placeholder="Ваше имя" autoComplete="given-name" required maxLength={80} value={name} onChange={e=>change({name:e.target.value})}/>}
          {step===4&&<>
            <div className="visit-modes">{['phone','telegram'].map(k=><button type="button" key={k} aria-pressed={v.channel===k} onClick={()=>change({channel:k})}>{k==='phone'?'Телефон':'Telegram'}</button>)}</div>
            {v.channel==='phone'?<input type="tel" aria-label="Телефон" required maxLength={32} autoComplete="tel" placeholder="+7 900 000-00-00" value={phone} onChange={e=>change({phone:e.target.value})}/>:<input aria-label="Telegram" required placeholder="@username" value={telegram} maxLength={33} onChange={e=>change({telegram:e.target.value})}/>}
          </>}
          {step===5&&<textarea aria-label="Пожелания" rows="3" maxLength={500} placeholder="Например, у нас день рождения" value={v.note} onChange={e=>change({note:e.target.value})}/>}
          {step>=6&&<dl>{[[0,'Приход',arrival],[2,'Гостей',v.guestsCount],[3,'Имя',name],[4,v.channel==='phone'?'Телефон':'Telegram',contact],[5,'Пожелания',v.note||'Нет']].map(([i,label,text])=>
            <div key={i}><dt>{label}</dt><dd>{text}</dd>{step===6&&<button type="button" disabled={busy} aria-label={'Изменить · '+label} onClick={()=>{setEditing(true);go(i)}}>Изменить</button>}</div>)}</dl>}
          {step===6&&<small>Данные будут переданы сотрудникам бара для обработки заявки. <Link to="/privacy" target="_blank">О данных</Link> · <Link to="/booking-rules" target="_blank">Правила</Link></small>}
          {error&&<p role="alert">{error}</p>}
          {step>=2&&step<=6&&<button className="visit-next" disabled={busy}>{busy?'Отправляю…':step===6?'Отправить заявку':editing?'К проверке':step===5?'Проверить заявку':'Дальше'}</button>}
          {step>0&&step<7&&<button type="button" className="visit-back" disabled={busy} onClick={()=>{if(step===6)setEditing(false);go(step-1)}}>← Назад</button>}
          {step===7&&<p>Если нужно уточнить статус заявки, свяжитесь с сотрудниками: <a href="https://t.me/cats_pajamas_club" target="_blank" rel="noopener noreferrer">@cats_pajamas_club</a> или <a href="tel:+79084180009">+7 (908) 418-00-09</a>. Бронь действует только после подтверждения сотрудником.</p>}
          {step===7&&<Link className="visit-next" to={user?'/profile':'/'}>{user?'Мои брони':'Вернуться в клуб'}</Link>}
        </form>
      </section>
    </div>
  </main>
}

function futureSlots(date){return buildTimeSlots(date).filter(time=>reservationInstant(date,time).getTime()>Date.now())}

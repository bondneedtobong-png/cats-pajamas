import { useState, useEffect, useRef } from 'react';
import AuthService from './AuthService.js';

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

// ─── Telegram step ───────────────────────────────────────────────
function TelegramLoginStep({ onSuccess }) {
  // state: 'idle' | 'waiting' | 'timeout' | 'error'
  const [state,    setState]    = useState('idle');
  const [error,    setError]    = useState('');
  const [deepLink, setDeepLink] = useState('');
  const active=useRef(true);
  const pollRef    = useRef(null);
  const timeoutRef = useRef(null);

  function stopWaiting() {
    if (pollRef.current)    clearInterval(pollRef.current);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    pollRef.current = null;
    timeoutRef.current = null;
  }
  useEffect(()=>{active.current=true;return ()=>{active.current=false;stopWaiting()}},[]);

  async function handleStart() {
    setError('');
    setState('waiting');
    try {
      const { token, deepLink: link } = await AuthService.startTelegramLogin();
      if(!active.current)return;
      setDeepLink(link);
      window.open(link, '_blank', 'noopener,noreferrer');

      pollRef.current = setInterval(async () => {
        try {
          const r = await AuthService.checkTelegramLogin(token);
          if (r.status === 'completed') {
            stopWaiting();
            onSuccess();
          } else if (r.status === 'expired' || r.status === 'not_found') {
            stopWaiting();
            setState('timeout');
          }
        } catch { /* сетевой сбой при поллинге — не прерываем, попробуем ещё раз */ }
      }, POLL_INTERVAL_MS);

      timeoutRef.current = setTimeout(() => {
        stopWaiting();
        setState('timeout');
      }, POLL_TIMEOUT_MS);
    } catch (e) {
      setState('error');
      setError(e.message);
    }
  }

  function handleRetry() {
    stopWaiting();
    setState('idle');
  }

  return (
    <div className="auth-form">
      {state === 'idle' && (
        <p className="auth-hint">
          Откройте бота, нажмите «Старт» и подтвердите вход. Подписка и номер телефона не нужны.
        </p>
      )}

      {state === 'idle' && (
        <button className="auth-btn auth-btn--tg" onClick={handleStart}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
            <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.562 8.247l-1.97 9.289c-.145.658-.537.818-1.084.508l-3-2.21-1.447 1.394c-.16.16-.295.295-.605.295l.213-3.053 5.56-5.023c.242-.213-.054-.333-.373-.12L7.88 14.03l-2.948-.924c-.64-.203-.654-.64.136-.954l11.527-4.445c.535-.194 1.002.131.967.54z"/>
          </svg>
          Войти через Telegram
        </button>
      )}

      {state === 'waiting' && (
        <div className="auth-checking">
          <div className="auth-checking__spinner" />
          <p>В боте нажмите «Подтвердить вход».</p>
          {deepLink && (
            <a href={deepLink} target="_blank" rel="noopener noreferrer" className="auth-link">
              Не открылось? Открыть бота вручную
            </a>
          )}
        </div>
      )}

      {state === 'timeout' && (
        <>
          <div className="auth-error">Не дождались подтверждения в Telegram — попробуйте снова.</div>
          <button className="auth-btn" onClick={handleRetry}>Попробовать снова</button>
        </>
      )}

      {state === 'error' && (
        <>
          <div className="auth-error">{error}</div>
          <button className="auth-btn" onClick={handleRetry}>Попробовать снова</button>
        </>
      )}


    </div>
  );
}


const methods={phone:'Телефон',email:'Почта',telegram:'Telegram'};
function ContactStep({channel,onSuccess}){
  const [value,setValue]=useState('');
  const [sent,setSent]=useState(null);
  const [code,setCode]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const phone=channel==='phone';
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    setBusy(true);setError('');
    try{
      if(sent){await AuthService.checkCode(channel,value,code);onSuccess()}
      else setSent(await AuthService.sendCode(channel,value));
    }catch(ex){setError(ex.message)}finally{setBusy(false)}
  }
  return <form className="auth-form" onSubmit={submit}>
    {!sent?<label className="auth-field"><span className="auth-label">{phone?'Номер телефона':'Электронная почта'}</span>
      <input className="auth-input" type={phone?'tel':'email'} autoComplete={phone?'tel':'email'} required value={value} onChange={e=>setValue(e.target.value)} placeholder={phone?'+7 900 000-00-00':'name@example.ru'}/>
    </label>:<>
      {sent.devCode?<p className="auth-hint">Локальный код <strong>{sent.devCode}</strong> · сообщение не отправлялось</p>:<p className="auth-hint">Код отправлен на {value}</p>}
      <label className="auth-field"><span className="auth-label">Код подтверждения</span>
        <input autoFocus className="auth-input" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,8}" maxLength={8} required value={code} onChange={e=>setCode(e.target.value.trim())}/>
      </label>
      <button type="button" className="auth-link" onClick={()=>{setSent(null);setCode('');setError('')}} disabled={busy}>Изменить контакт или запросить новый код</button>
    </>}
    {error&&<p className="auth-error" role="alert">{error}</p>}
    <button disabled={busy} className="auth-btn">{busy?'Подождите…':sent?'Подтвердить вход':'Получить код'}</button>
  </form>
}
export default function AuthFlow({onSuccess}){
  const [channel,setChannel]=useState('phone');
  return <>
    <h1 className="auth-title">Войти в клуб</h1>
    <p className="auth-sub">Если вы впервые здесь, после подтверждения создадим профиль.</p>
    <div className="login-methods">{Object.entries(methods).map(([id,title])=><button key={id} aria-pressed={channel===id} onClick={()=>setChannel(id)}>{title}</button>)}</div>
    {channel==='telegram'?<TelegramLoginStep onSuccess={onSuccess}/>:<ContactStep key={channel} channel={channel} onSuccess={onSuccess}/>}
  </>
}

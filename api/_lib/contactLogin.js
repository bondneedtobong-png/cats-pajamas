import { createClient } from '@supabase/supabase-js';
import { randomInt, randomUUID } from 'node:crypto';
import { supabase } from './supabase.js';
import { issueToken, rowToUser } from './session.js';

const challenges=new Map();
const local=()=>process.env.LOCAL_CONTACT_CODES==='1' && process.env.NODE_ENV!=='production'
  && process.env.SUPABASE_URL==='http://127.0.0.1:54321' && process.env.SUPABASE_SERVICE_ROLE_KEY==='sandbox';
function fail(message){throw Object.assign(new Error(message),{contactError:true})}
function destination(channel,value){
  if(typeof value!=='string'||value.length>254)fail('Проверьте контакт');
  if(channel==='email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))return value.trim().toLowerCase();
  const phone=value.replace(/[ ()-]/g,'').replace(/^8(?=\d{10}$)/,'7').replace(/^\+/,'');
  if(channel==='phone' && /^[1-9]\d{9,14}$/.test(phone))return '+'+phone;
  fail(channel==='email'?'Проверьте адрес почты':'Укажите телефон с кодом страны');
}
function provider(){
  if(!process.env.SUPABASE_ANON_KEY)fail('Доставка кодов не подключена');
  return createClient(process.env.SUPABASE_URL,process.env.SUPABASE_ANON_KEY,
    {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
}
export async function contactLogin({channel,value,action,code}){
  const target=destination(channel,value);
  const key=channel+':'+target;
  if(action==='send_contact_code'){
    if(local()){
      for(const [k,c] of challenges)if(c.until<Date.now())challenges.delete(k);
      const devCode=String(randomInt(100000,1000000));
      challenges.set(key,{devCode,until:Date.now()+300000,tries:5});
      return {devCode};
    }
    const {error}=await provider().signInWithOtp({[channel]:target});
    if(error)fail('Не удалось отправить код. Попробуйте позже или выберите другой способ.');
    return {sent:true};
  }
  const invalid='Код неверен или истёк. Проверьте его или запросите новый.';
  if(typeof code!=='string'||!/^\d{6,8}$/.test(code))fail(invalid);
  if(local()){
    const c=challenges.get(key);
    if(!c||c.until<Date.now()||c.tries--<=0||c.devCode!==code)fail(invalid);
    challenges.delete(key);
  }else{
    const {data,error}=await provider().verifyOtp({[channel]:target,token:code,type:channel==='phone'?'sms':'email'});
    const verified=data?.user?.[channel];
    if(error||!verified||destination(channel,verified)!==target)fail(invalid);
  }
  const lookup=()=>supabase.from('users').select('*').eq('login_contact',key).maybeSingle();
  let {data:user,error}=await lookup();
  if(error)throw error;
  if(!user){
    const created=await supabase.from('users').insert({id:'u_'+randomUUID(),role:'guest',name:'',
      login_contact:key,phone:channel==='phone'?target.slice(1):'',email:channel==='email'?target:null,
      created_at:new Date().toISOString()}).select('*').single();
    if(created.error?.code==='23505')user=(await lookup()).data;
    else user=created.data;
    if(!user)throw new Error('Registration failed');
  }
  return {token:issueToken(user.id),user:rowToUser(user)};
}

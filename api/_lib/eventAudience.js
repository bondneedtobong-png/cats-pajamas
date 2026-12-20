import fs from 'node:fs';
import path from 'node:path';
import {supabase} from './supabase.js';

// Local studio loses mock rows on restart. Keep the actual opt-outs outside public uploads.
const local=process.env.LOCAL_BOT_STATE;
export const stateDir=local||process.env.EVENT_STATE_DIR||'.bot-state/live';
export function writeState(name,data){
  fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
  const file=path.join(stateDir,name);
  fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});
  fs.renameSync(file+'.tmp',file);
}
export function readState(name){
  const p=path.join(stateDir,name);
  return fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):{};
}
export async function remember(from,enabled){
  const id=String(from.id);
  if(local){
    const all=readState('audience.json');
    all[id]={id,telegram_id:id,telegram_username:from.username||'',event_notifications:enabled??all[id]?.event_notifications??true,bot_started:true,bot_blocked:false};
    writeState('audience.json',all);
    return all[id].event_notifications;
  }
  const patch={bot_started:true,bot_blocked:false};
  if(enabled!==undefined)patch.event_notifications=enabled;
  const {data,error}=await supabase.from('users').update(patch).eq('telegram_id',id).select('event_notifications').single();
  if(error)throw Error('Cannot update event preference');
  return data.event_notifications;
}
export async function audience(){
  if(local)return Object.values(readState('audience.json'));
  const {data,error}=await supabase.from('users').select('id,telegram_id,telegram_username,bot_blocked,bot_started,event_notifications').eq('bot_started',true);
  if(error)throw Error('Cannot load audience');
  return data;
}
export function eligible(u){return !!u?.telegram_id&&u.bot_started===true&&u.event_notifications===true&&!u.bot_blocked}
export function resolveTargets(tokens,users){
  return tokens.map(token=>{
    const u=users.find(x=>String(x.telegram_id)===token);
    return {token,u,reason:!u?.bot_started?'нет запуска':u.bot_blocked?'бот заблокирован':!eligible(u)?'выключены':'получит'};
  });
}

export async function markBlocked(id){
  if(local){
    const all=readState('audience.json');
    if(all[id])all[id].bot_blocked=true;
    writeState('audience.json',all);
  }else await supabase.from('users').update({bot_blocked:true}).eq('telegram_id',id);
}

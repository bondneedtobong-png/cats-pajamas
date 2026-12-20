import {InlineKeyboard} from 'grammy';
import {createEvent,deleteEvent} from '../_lib/events.js';
import {audience,eligible,markBlocked,resolveTargets,readState,writeState} from '../_lib/eventAudience.js';
import {CHANNEL,channelPostUrl,resetSession} from './helpers.js';
import {isTelegramAdmin} from '../_lib/auth.js';
import {supabase} from '../_lib/supabase.js';
import {setTimeout as wait} from 'node:timers/promises';

const labels={post:'Канал',notify:'Личные уведомления',site:'Афиша сайта'};
const channel=CHANNEL;
const caption=d=>[d.test?'🧪 ТЕСТ · Проверка публикации':'',d.title,d.date.split('-').reverse().join('.')+' '+d.time,d.description].filter(Boolean).join('\n\n');
export function formattedCaption(d){
  const text=caption(d);
  const titleOffset=text.indexOf(d.title,d.test?text.indexOf('\n')+1:0);
  const shift=text.length-d.description.length;
  return {caption:text,caption_entities:[
    {type:'bold',offset:titleOffset,length:d.title.length},
    ...(d.entities||[]).map(e=>({...e,offset:e.offset+shift}))
  ]};
}
export async function preview(ctx,d){
  const kb=new InlineKeyboard();
  const button=(title,key)=>kb.text(title,'pub:'+d.eventId+':'+key).row();
  for(const [key,label] of Object.entries(labels))button((d[key]?'✅ ':'▫️ ')+label,key);
  let text=d.test?'🧪 ТЕСТ. Настоящий пост в канале и запись сайта удаляются через 15 секунд. Личные сообщения останутся.':'Обычная публикация. Автоудаления нет.';
  if(d.test&&d.notify){
    button('Выбрать получателей','pick');
    const selected=resolveTargets(d.ids||[],await audience());
    text+='\n'+(selected.map(x=>x.token+' · '+x.reason).join('\n')||'Укажите Telegram ID получателей.');
  }
  if(!d.test&&d.notify)text+='\nРассылка всем включившим анонсы: '+(await audience()).filter(eligible).length;
  if(d.photos.length>1)text+='\nФото: '+d.photos.length;
  if(d.post)text+='\nКанал '+channel;
  if(d.site)text+='\nАфиша сайта';
  if(Object.keys(labels).some(k=>d[k])&&(!d.test||!d.notify||d.ids?.length))button(d.test?'Запустить тест':'Опубликовать','go');
  kb.text('Отмена','evcancel');
  ctx.session.step='ev_preview';
  if(ctx.callbackQuery?.data?.startsWith('pub:'))return ctx.editMessageText(text,{reply_markup:kb});
  return ctx.reply(text,{reply_markup:kb});
}
async function send(api,to,d){
  const formatted=formattedCaption(d);
  if(d.photos.length===1)return [await api.sendPhoto(to,d.photos[0].fileId,{...formatted,disable_notification:d.test&&to===channel,reply_markup:d.site&&!d.test?new InlineKeyboard().text('🙋 Я приду','rsvp:'+d.eventId):undefined})];
  return api.sendMediaGroup(to,d.photos.map((p,i)=>({type:'photo',media:p.fileId,...(!i?formatted:{})})),{disable_notification:d.test&&to===channel});
}
const pending=new Set();
export function resumeCleanup(api){
  for(const [id,job] of Object.entries(readState('cleanup.json'))){
    if(pending.has(id))continue;
    pending.add(id);
    const timer=setTimeout(async()=>{
      const remove=async()=>{
        if(job.site)await deleteEvent(job.site);
        else for(const mid of job.messages){
          try{await api.deleteMessage(channel,mid)}
          catch(e){if(!/message to delete not found/i.test(e.description||e.message))throw e}
        }
      };
      let done=false;
      try{await remove();done=true}catch{console.warn('Event cleanup retry',id)}
      const jobs=readState('cleanup.json');
      if(done)delete jobs[id];else jobs[id]={...job,due:Date.now()+5000};
      writeState('cleanup.json',jobs);
      pending.delete(id);
      if(!done&&!job.warned){
        jobs[id].warned=true;writeState('cleanup.json',jobs);
        api.sendMessage(job.owner,'Не удалось удалить тест '+id+'. Проверьте публикацию вручную. Повтор через 5 с.').catch(()=>{});
      }
      resumeCleanup(api);
    },Math.max(0,job.due-Date.now()));
    timer.unref?.();
  }
}
function schedule(ctx,id,job){
  const jobs=readState('cleanup.json');
  jobs[id]={...job,owner:ctx.from.id,due:Date.now()+15000};
  writeState('cleanup.json',jobs);
  resumeCleanup(ctx.api);
}
export async function publish(ctx,d){
  if(!isTelegramAdmin(ctx.from.id)||ctx.chat.type!=='private')return;
  if(!d.photos?.length||!Object.keys(labels).some(k=>d[k])||(d.test&&d.notify&&!d.ids?.length))return ctx.reply('Проверьте выбор действий и получателей.');
  if(d.post&&!channel)return ctx.reply('Проверьте TELEGRAM_CHANNEL. Ожидается '+channel);
  if(d.test)writeState('cleanup.json',readState('cleanup.json'));
  const {error}=await supabase.from('app_config').insert({key:'event_publish:'+d.eventId,value:true});
  if(error)return ctx.reply(error.code==='23505'?'Это событие уже обработано.':'Ошибка записи, публикация остановлена.');
  resetSession(ctx);
  const report=[];
  let url='';
  if(d.post){
    try{
      const posts=await send(ctx.api,channel,d);
      if(d.test)schedule(ctx,d.eventId+'-post',{messages:posts.map(m=>m.message_id)});
      url=channelPostUrl(posts[0].message_id);
      if(!d.test&&d.site&&posts.length>1)await ctx.api.sendMessage(channel,d.title,{reply_markup:new InlineKeyboard().text('🙋 Я приду','rsvp:'+d.eventId)});
      report.push('Канал · '+url);
    }catch(e){report.push('Ошибка канала · '+(e.description||'проверьте пост и права бота'))}
  }
  if(d.site){
    try{
      await createEvent({...d,id:d.eventId,title:(d.test?'ТЕСТ · ':'')+d.title,imageUrls:d.photos.map(p=>p.url),channelPostUrl:d.test?'':url});
      if(d.test)schedule(ctx,d.eventId+'-site',{site:d.eventId});
      report.push('Афиша · добавлено');
    }catch{report.push('Ошибка афиши. Проверьте сайт.')}
  }
  if(d.notify){
    try{
      const users=await audience();
      const targets=d.test?resolveTargets(d.ids,users):users.filter(eligible).map(u=>({u}));
      let sent=0,failed=0,skipped=0;
      for(const {u} of targets){
        if(!eligible(u)){skipped++;continue}
        try{await send(ctx.api,String(u.telegram_id),d);sent++}catch(e){failed++;if((e.error_code||e.status)===403)await markBlocked(u.telegram_id)}
        await wait(60*d.photos.length);
      }
      report.push('Личные · отправлено '+sent+', пропущено '+skipped+', ошибок '+failed);
    }catch{report.push('Ошибка загрузки получателей')}
  }
  return ctx.editMessageText(report.join('\n'),{link_preview_options:{is_disabled:true}});
}
export function registerPublishing(composer){
  composer.callbackQuery(/^pub:([^:]+):(post|site|notify|pick|go)$/,async ctx=>{
    const d=ctx.session.draft;
    const [,id,key]=ctx.match;
    if(!isTelegramAdmin(ctx.from.id)||ctx.chat.type!=='private'||ctx.session.step!=='ev_preview'||d?.eventId!==id)
      return ctx.answerCallbackQuery({text:'Нет доступа или черновик устарел'});
    await ctx.answerCallbackQuery();
    if(key==='go')return publish(ctx,d);
    if(key==='pick'){
      if(!d.test)return;
      ctx.session.step='ev_ids';
      return ctx.editMessageText('Введите до 20 числовых Telegram ID через пробел или запятую. Свой ID гость увидит по /start. /cancel — отменить.');
    }
    d[key]=!d[key];
    return preview(ctx,d);
  });
}

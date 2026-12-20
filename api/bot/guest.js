import {remember} from '../_lib/eventAudience.js';
import {randomBytes} from 'node:crypto';
import { Composer, InlineKeyboard } from 'grammy';
import { ensureTelegramUser, isTelegramStaff, setUserPhone, completeLoginToken } from '../_lib/auth.js';
import {
  getReservations, getTablesMerged, cancelReservation, tableGuestLabel,
  requestVisit, getBookingDatesConfig,
} from '../_lib/booking.js';
import { buildTimeSlots, upcomingEveningDates, reservationInstant, visitDate } from '../../src/booking/barTime.js';
import { getGuestLevel } from '../_lib/loyalty.js';
import { rsvpToEvent } from '../_lib/eventRsvps.js';
import {
  SITE_URL, BAR_PHONE, fmtDate, escapeMd, pluralBookings,
  resetSession, isSubscribed, proceedWebLogin, subGate,
  guestMenu, persistentKeyboard,
} from './helpers.js';

export const guestComposer = new Composer();

const cancel=()=>new InlineKeyboard().text('Отмена','fbcancel');
const display=date=>date.split('-').reverse().join('.');
const slots=date=>buildTimeSlots(date).filter(t=>reservationInstant(date,t).getTime()>Date.now());
async function freeBookingStart(ctx,{edit}={}){
  if(ctx.chat.type!=='private')return;
  resetSession(ctx);
  const cfg=await getBookingDatesConfig();
  const kb=new InlineKeyboard();
  let count=0;
  for(const [i,date] of upcomingEveningDates(30).entries()){
    if((!i&&cfg.blockToday)||(i===1&&cfg.blockTomorrow)||cfg.blockedDates.includes(date)||!slots(date).length)continue;
    kb.text(display(date).slice(0,5),'day:'+date);
    if(++count%4===0)kb.row();
  }
  kb.row().text('Отмена','fbcancel');
  const text=count?'Шаг 1 из 6. На какой вечер вас записать? Время самарское.':'Пока нет доступных вечеров.';
  return edit?ctx.editMessageText(text,{reply_markup:kb}):ctx.reply(text,{reply_markup:kb});
}

guestComposer.callbackQuery(/^day:(\d{4}-\d\d-\d\d)$/,async ctx=>{
  await ctx.answerCallbackQuery();
  const date=ctx.match[1];
  if(!upcomingEveningDates(30).includes(date)||!slots(date).length)return freeBookingStart(ctx,{edit:true});
  const kb=new InlineKeyboard();
  let day=date,count=0;
  for(const time of slots(date)){
    const actual=visitDate(date,time);
    if(actual!==day){day=actual;count=0;kb.row()}
    kb.text(day===date?time:time+' +1','slot:'+date+':'+time);
    if(++count%3===0)kb.row();
  }
  kb.row().text('Другой вечер','bk').text('Отмена','fbcancel');
  return ctx.editMessageText('Шаг 2 из 6. Вечер '+display(date)+'. Во сколько? +1 означает следующий день.',{reply_markup:kb});
});

guestComposer.callbackQuery(/^slot:(\d{4}-\d\d-\d\d):(\d\d:\d\d)$/,async ctx=>{
  await ctx.answerCallbackQuery();
  const [,date,timeFrom]=ctx.match;
  if(!upcomingEveningDates(30).includes(date)||!slots(date).includes(timeFrom))return freeBookingStart(ctx,{edit:true});
  ctx.session.draft={date,timeFrom,requestId:randomBytes(16).toString('hex')};
  ctx.session.step='fb_count';
  return ctx.editMessageText('Шаг 3 из 6. Сколько будет гостей? Напишите число.',{reply_markup:cancel()});
});
guestComposer.callbackQuery(/^login:([a-f0-9]{48})$/,async ctx=>{
  if(ctx.chat?.type!=='private')return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  ctx.session.loginToken=ctx.match[1];
  await ctx.editMessageReplyMarkup().catch(()=>{});
  return proceedWebLogin(ctx);
});

const greet = async (ctx) => {
  const payload = (ctx.match || '').trim();
  if (payload.startsWith('login_')) {
    const token=payload.slice(6);
    if(!/^[a-f0-9]{48}$/.test(token))return ctx.reply('Запросите новую ссылку на сайте.');
    return ctx.reply('Вы запросили вход на сайт клуба? Подтвердите только свой запрос.', {
      reply_markup:new InlineKeyboard().text('Подтвердить вход','login:'+token)
    });
  }

  if (await proceedWebLogin(ctx)) return;
  await ensureTelegramUser(ctx.from);

  if (payload === 'bigparty') return freeBookingStart(ctx, { edit: false });

  resetSession(ctx);
  if(process.env.LOCAL_BOT_STATE&&!isTelegramStaff(ctx.from.id)){
    const enabled=ctx.session.alerts;
    return ctx.reply('Анонсы Cat’s Pajamas. Ваш Telegram ID: '+ctx.from.id,{
      reply_markup:new InlineKeyboard().text(enabled?'🔔 Анонсы включены · выключить':'🔕 Анонсы выключены · включить',enabled?'alerts:off':'alerts:on')
    });
  }
  await ctx.reply('Добро пожаловать в Cat’s Pajamas! Управляйте анонсами кнопкой 🔔. Ваш Telegram ID: '+ctx.from.id+'. Выберите действие:',{reply_markup:guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts)});
  if (isTelegramStaff(ctx.from.id)) {
    await ctx.reply('Вам доступна админ-панель: команда /admin или кнопка «🛠 Админ-панель» в меню.');
  }
  return ctx.reply('Быстрый доступ теперь всегда под рукой снизу экрана.', {
    reply_markup: persistentKeyboard(),
  });
};

guestComposer.command('start',async ctx=>{
  if(ctx.chat.type!=='private')return;
  await ensureTelegramUser(ctx.from);
  ctx.session.alerts=await remember(ctx.from);
  return greet(ctx);
});
guestComposer.callbackQuery(/^alerts:(on|off)$/,async ctx=>{
  if(ctx.chat.type!=='private')return;
  ctx.session.alerts=await remember(ctx.from,ctx.match[1]==='on');
  await ctx.answerCallbackQuery({text:ctx.session.alerts?'Анонсы включены':'Анонсы выключены'});
  const enabled=ctx.session.alerts;
  const kb=process.env.LOCAL_BOT_STATE&&!isTelegramStaff(ctx.from.id)
    ? new InlineKeyboard().text(enabled?'🔔 Анонсы включены · выключить':'🔕 Анонсы выключены · включить',enabled?'alerts:off':'alerts:on')
    : guestMenu(isTelegramStaff(ctx.from.id),enabled);
  return ctx.editMessageReplyMarkup({reply_markup:kb});
});

guestComposer.hears('🏠 Меню', async (ctx) => {
  resetSession(ctx);
  return ctx.reply('Выберите действие:', { reply_markup: guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts) });
});

guestComposer.callbackQuery('sub', async (ctx) => {
  await ctx.answerCallbackQuery();
  const subbed = await isSubscribed(ctx.api, ctx.from.id);
  if (!subbed) {
    const g = subGate();
    return ctx.editMessageText('Пока не вижу подписку 😿 Подпишитесь и нажмите ещё раз.', { reply_markup: g.kb });
  }
  if (await proceedWebLogin(ctx)) return;
  await ensureTelegramUser(ctx.from);
  await ctx.editMessageText('Готово! Доступ открыт 🎉\nВыберите действие:', {
    reply_markup: guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts),
  });
  return ctx.reply('🎷 Быстрый доступ теперь всегда под рукой снизу экрана.', {
    reply_markup: persistentKeyboard(),
  });
});

guestComposer.callbackQuery('menu', async (ctx) => {
  await ctx.answerCallbackQuery();
  return ctx.editMessageText('Выберите действие:', { reply_markup: guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts) });
});

guestComposer.callbackQuery('bk', async (ctx) => {
  await ctx.answerCallbackQuery();
  return freeBookingStart(ctx, { edit: true });
});

guestComposer.command('booking_steps', (ctx) => freeBookingStart(ctx, { edit: false }));

guestComposer.callbackQuery('fbcancel', async (ctx) => {
  await ctx.answerCallbackQuery({ text: 'Отменено' });
  resetSession(ctx);
  return ctx.editMessageText('Выберите действие:', { reply_markup: guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts) }).catch(() => {});
});

guestComposer.callbackQuery(/^fbsend(?::([a-f0-9]{32}))?$/,async ctx=>{
  const d=ctx.session.draft;
  if(!d?.requestId||ctx.match[1]!==d.requestId||ctx.session.step!=='fb_review')
    return ctx.answerCallbackQuery({text:'Эта кнопка устарела. Проверьте «Мои брони».',show_alert:true});
  await ctx.answerCallbackQuery();
  let saved;
  try{
    const user=await ensureTelegramUser(ctx.from);
    saved=await requestVisit(d,user,'telegram_bot');
  }catch(e){
    const reason=e.statusCode===400||/брони не принимаются/.test(e.message)?e.message:'Не удалось проверить сохранение. Повторите отправку этой же кнопкой.';
    return ctx.reply(reason,{reply_markup:new InlineKeyboard().text('Начать заново','bk')});
  }
  resetSession(ctx);
  return ctx.editMessageText('Заявка № '+saved.id.slice(-6).toUpperCase()+' у барменов. Дождитесь подтверждения. Стол подберёт команда.',{
    reply_markup:new InlineKeyboard().text('Мои брони','my').text('Меню','menu')
  });
});

// Мои брони
guestComposer.callbackQuery('my', async (ctx) => {
  await ctx.answerCallbackQuery();
  const user = await ensureTelegramUser(ctx.from);
  const [all, tables] = await Promise.all([getReservations({ guestId: user.id }), getTablesMerged()]);
  const active = all
    .filter(r => ['pending', 'confirmed', 'seated'].includes(r.status))
    .filter(r => r.status === 'seated' || reservationInstant(r.date, r.timeFrom).getTime() > Date.now() - 60 * 60000)
    .sort((a,b)=>reservationInstant(a.date,a.timeFrom)-reservationInstant(b.date,b.timeFrom));
  if (!active.length) {
    const kb = new InlineKeyboard().text('📅 Забронировать', 'bk').row().text('🏠 Меню', 'menu');
    return ctx.editMessageText('У вас нет активных броней.', { reply_markup: kb });
  }
  const ST = { pending: '⏳ ждёт подтверждения бармена', confirmed: '✅ подтверждена', seated: '🎷 вы за столом' };
  const kb = new InlineKeyboard();
  const lines = active.map(r => {
    const table = tables.find(t => t.id === r.tableId);
    return `• ${visitDate(r.date,r.timeFrom).split('-').reverse().join('.')} к ${r.timeFrom} — ${tableGuestLabel(table)}\n  ${ST[r.status]}`;
  });
  active
    .filter(r => r.status !== 'seated')
    .forEach(r => kb.text(`❌ Отменить ${visitDate(r.date,r.timeFrom).split('-').reverse().join('.')} ${r.timeFrom}`, `myx:${r.id}`).row());
  kb.text('🏠 Меню', 'menu');
  return ctx.editMessageText(`📋 *Ваши брони:*\n\n${lines.join('\n')}`, { reply_markup: kb, parse_mode: 'Markdown' });
});

guestComposer.callbackQuery(/^myx:(.+)$/, async (ctx) => {
  const id = ctx.match[1];
  try {
    const user = await ensureTelegramUser(ctx.from);
    await cancelReservation(id, 'Отменено гостем через Telegram', { guestId: user.id });
    await ctx.answerCallbackQuery({ text: 'Бронь отменена' });
  } catch (e) {
    return ctx.answerCallbackQuery({ text: e.message, show_alert: true });
  }
  return ctx.editMessageText('Бронь отменена.', {
    reply_markup: new InlineKeyboard().text('📋 Мои брони', 'my').text('🏠 Меню', 'menu'),
  });
});

// Номер телефона (contact)
guestComposer.on('message:contact', async (ctx) => {
  const contact = ctx.message.contact;
  if (contact.user_id !== ctx.from.id) {
    return ctx.reply('Нужен именно ваш номер — пришлите его кнопкой ниже 🙏', {
      reply_markup: { keyboard: [[{ text: '📱 Поделиться номером', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
    });
  }
  const user = await ensureTelegramUser(ctx.from);
  if (!user.phone) await setUserPhone(user.id, contact.phone_number);

  const loginToken = ctx.session.loginToken;
  ctx.session.loginToken = null;
  await ctx.reply('Спасибо! Номер сохранён 🎷', { reply_markup: { remove_keyboard: true } });

  if (!loginToken) {
    return ctx.reply('Выберите действие:', { reply_markup: guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts) });
  }
  try {
    await completeLoginToken(loginToken, ctx.from, contact.phone_number);
    return ctx.reply('✅ *Вход на сайте подтверждён!*\n\nВернитесь на вкладку сайта — вы уже вошли.', {
      reply_markup: new InlineKeyboard().url('🌐 Открыть сайт', SITE_URL), parse_mode: 'Markdown',
    });
  } catch (e) {
    return ctx.reply(`Не получилось завершить вход на сайте: ${e.message}. Попробуйте войти на сайте ещё раз.`);
  }
});

// Мой уровень
guestComposer.callbackQuery('loy', async (ctx) => {
  await ctx.answerCallbackQuery();
  const user = await ensureTelegramUser(ctx.from);
  const s = await getGuestLevel(user.id);
  const progress = s.next
    ? `До уровня ${s.next.num} «${s.next.label}» ${s.next.emoji} — ещё ${s.next.remaining} ${pluralBookings(s.next.remaining)}.`
    : 'Это максимальный уровень — выше только звёзды джаза 🎷';
  const kb = new InlineKeyboard().text('📅 Забронировать', 'bk').row().text('🏠 Меню', 'menu');
  return ctx.editMessageText(
    `${s.level.emoji} *Ваш уровень: ${s.level.num} из 9 — ${s.level.label}*\n\n`
    + `Подтверждённых броней: *${s.bookings}*\n${progress}\n\n`
    + 'Уровень растёт с каждой подтверждённой бронью — бронируйте стол и приходите 🎷',
    { reply_markup: kb, parse_mode: 'Markdown' },
  );
});

// RSVP на событие
guestComposer.callbackQuery(/^rsvp:(.+)$/, async (ctx) => {
  const eventId = ctx.match[1];
  try {
    const user = await ensureTelegramUser(ctx.from);
    const result = await rsvpToEvent(eventId, user.id, String(ctx.from.id));
    await ctx.answerCallbackQuery({ text: result ? 'Записал! Увидимся 🎷' : 'Вы уже записаны 🙌' });
  } catch (e) {
    await ctx.answerCallbackQuery({ text: e.message || 'Не получилось записаться', show_alert: true });
  }
});

// Шаги мастера текстовой заявки (fb_*)
guestComposer.on('message:text', async (ctx, next) => {
  const guestStep = ctx.session.step;
  if (!guestStep || !guestStep.startsWith('fb_')) return next();

  const gText = ctx.message.text.trim();
  if (gText === '/cancel') {
    resetSession(ctx);
    return ctx.reply('Отменено.', { reply_markup: guestMenu(isTelegramStaff(ctx.from.id),ctx.session.alerts) });
  }
  const d=ctx.session.draft;
  const ask=text=>ctx.reply(text,{reply_markup:cancel()});
  if(!d?.requestId)return freeBookingStart(ctx);
  switch(guestStep){
    case 'fb_count':
      if(!/^[1-9]\d?$/.test(gText))return ask('Введите число от 1 до 99.');
      d.guestsCount=Number(gText);
      ctx.session.step='fb_name';
      return ask('Шаг 4 из 6. На чьё имя оставить столик?');
    case 'fb_name':
      if(!gText||gText.length>80)return ask('Имя должно содержать от 1 до 80 символов.');
      d.guestName=gText;
      ctx.session.step='fb_contact';
      return ctx.reply('Шаг 5 из 6. Оставьте телефон с кодом страны или свой @username.',{
        reply_markup:ctx.from.username?new InlineKeyboard().text('Мой Telegram','mytg:'+d.requestId).row().text('Отмена','fbcancel'):cancel()
      });
    case 'fb_contact':
      return contactStep(ctx,gText);
    case 'fb_msg':
      if(gText.length>500)return ask('Сократите пожелания до 500 символов.');
      d.note=gText==='-'?'':gText;
      ctx.session.step='fb_review';
      return ctx.reply(['Проверьте заявку',display(visitDate(d.date,d.timeFrom))+' в '+d.timeFrom+' (Самара)','Гостей: '+d.guestsCount,d.guestName,d.contact,d.note].filter(Boolean).join('\n'),{
        reply_markup:new InlineKeyboard().text('Отправить барменам','fbsend:'+d.requestId).row().text('Начать заново','bk').text('Отмена','fbcancel')
      });
    default:return next();
  }
});

async function contactStep(ctx,value){
  const d=ctx.session.draft;
  const telegram=value.startsWith('@');
  if(telegram?!/^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(value):value.length>64||!/^\+?[1-9]\d{9,14}$/.test(value.replace(/[ ()-]/g,'')))
    return ctx.reply('Проверьте телефон или @username.',{reply_markup:cancel()});
  d.channel=telegram?'telegram':'phone';
  d.contact=value;
  ctx.session.step='fb_msg';
  return ctx.reply('Шаг 6 из 6. Есть пожелания? Отправьте «-», чтобы пропустить.',{reply_markup:cancel()});
}

guestComposer.callbackQuery(/^mytg:([a-f0-9]{32})$/,async ctx=>{
  await ctx.answerCallbackQuery();
  if(ctx.session.step==='fb_contact'&&ctx.session.draft?.requestId===ctx.match[1]&&ctx.from.username)
    return contactStep(ctx,'@'+ctx.from.username);
});

import {formattedCaption,preview,registerPublishing} from './eventPublish.js';
import {isTelegramAdmin} from '../_lib/auth.js';
import { Composer, InlineKeyboard } from 'grammy';
import { isTelegramStaff } from '../_lib/auth.js';
import { getEvents } from '../_lib/events.js';
import { saveEventPhoto, deleteEventPhoto, MAX_PHOTOS } from '../_lib/eventPhotos.js';
import { sendBroadcast } from '../_lib/broadcast.js';

import { barEveningDate } from '../../src/booking/barTime.js';
import {
  escapeMd, fmtEventDate, eventBroadcastText,
  resetSession, genEventId, downloadTelegramFile,
} from './helpers.js';

export const eventsAndBroadcastComposer = new Composer();

const CANCEL_KB = new InlineKeyboard().text('‹ Отмена', 'evcancel');
const BC_CANCEL_KB = new InlineKeyboard().text('‹ Отмена', 'bccancel');

const eventsMenuKb = () => new InlineKeyboard()
  .text('➕ Создать событие', 'evadd').row()
  .text('📋 Ближайшие события', 'evlist').row()
  .text('🧪 Тестовый прогон', 'evtest').row()
  .text('‹ Назад', 'adminmenu');

function eventPhotoStepText(n) {
  return n === 0
    ? 'Пришлите фото события — до 10, можно альбомом.\n\n📷 Без фото событие опубликовать нельзя: оно идёт и в канал, и в витрину на сайте.'
    : `Фото ${n}/${MAX_PHOTOS} ✅. Пришлите ещё или нажмите «Готово».`;
}

function eventPhotoStepKb(n = 0) {
  const kb = new InlineKeyboard();
  if (n > 0) kb.text('✅ Готово', 'evphotosdone').row().text('🗑 Убрать последнее', 'evphotosundo').row();
  return kb.text('‹ Отмена', 'evcancel');
}

registerPublishing(eventsAndBroadcastComposer);
// ─── События в админ-панели ────────────────────────────────────────────────
eventsAndBroadcastComposer.callbackQuery('ev', async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!isTelegramStaff(ctx.from.id)) return;
  resetSession(ctx);
  return ctx.editMessageText(
    '📢 *События*\n\nВыберите обычную публикацию или тест. Канал, личные уведомления и афиша переключаются отдельно.',
    { reply_markup: eventsMenuKb(), parse_mode: 'Markdown' },
  );
});

eventsAndBroadcastComposer.callbackQuery('evcancel', async (ctx) => {
  await ctx.answerCallbackQuery({ text: 'Отменено' });
  if (!isTelegramStaff(ctx.from.id)) return;
  resetSession(ctx);
  return ctx.editMessageText('📢 *События*\n\nВыберите действие:', { reply_markup: eventsMenuKb(), parse_mode: 'Markdown' }).catch(() => {});
});

eventsAndBroadcastComposer.callbackQuery(/^(evadd|evtest)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!isTelegramStaff(ctx.from.id)) return;
  if(!isTelegramAdmin(ctx.from.id)||ctx.chat.type!=='private')return ctx.reply('Публикация доступна администраторам в личном чате.');
  ctx.session.step = 'ev_title';
  ctx.session.draft = {test:ctx.callbackQuery.data==='evtest',post:true,site:true,notify:true,ids:[]};
  return ctx.editMessageText('Введите название события:', { reply_markup: CANCEL_KB });
});

eventsAndBroadcastComposer.callbackQuery('evlist', async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!isTelegramStaff(ctx.from.id)) return;
  const events = await getEvents({ upcomingOnly: true });
  const top = events.slice(0, 5);
  if (!top.length) {
    return ctx.editMessageText('Ближайших событий нет.', { reply_markup: new InlineKeyboard().text('‹ Назад', 'ev') });
  }
  const kb = new InlineKeyboard();
  const lines = top.map(e => `• ${escapeMd(e.title)} — ${fmtEventDate(e.date)}${e.time ? ' ' + e.time : ''}`);
  top.forEach(e => kb.text(`📢 Напомнить: ${e.title}`, `evre:${e.id}`).row());
  kb.text('‹ Назад', 'ev');
  return ctx.editMessageText(`📋 *Ближайшие события:*\n\n${lines.join('\n')}`, { reply_markup: kb, parse_mode: 'Markdown' });
});

eventsAndBroadcastComposer.callbackQuery(/^evre:(.+)$/, async (ctx) => {
  if (!isTelegramStaff(ctx.from.id)) return ctx.answerCallbackQuery({ text: 'Нет доступа', show_alert: true });
  await ctx.answerCallbackQuery({ text: 'Рассылаю...' });
  const events = await getEvents({ upcomingOnly: true });
  const found = events.find(e => e.id === ctx.match[1]);
  if (!found) return ctx.editMessageText('Событие не найдено.', { reply_markup: new InlineKeyboard().text('‹ Назад', 'ev') });
  const rsvpKb = new InlineKeyboard().text('🙋 Я приду', `rsvp:${found.id}`);
  const { total, sent, blocked } = await sendBroadcast(ctx.api, eventBroadcastText(found, true), { replyMarkup: rsvpKb });
  return ctx.editMessageText(
    `✅ Напоминание отправлено.\nПолучателей: ${total}, доставлено: ${sent}${blocked ? `, недоступно: ${blocked}` : ''}.`,
    { reply_markup: new InlineKeyboard().text('‹ К событиям', 'ev').text('🏠 Меню', 'adminmenu') },
  );
});

eventsAndBroadcastComposer.on('message:photo', async (ctx, next) => {
  if (ctx.session.step !== 'ev_photos') return next();
  if (!isTelegramStaff(ctx.from.id)) return;
  const d = ctx.session.draft;
  d.photos = d.photos || [];
  if (!d.eventId) d.eventId = genEventId();
  if (d.photos.length >= MAX_PHOTOS) {
    return ctx.reply(`Уже ${MAX_PHOTOS} фото — это максимум. Нажмите «Готово».`, { reply_markup: eventPhotoStepKb(d.photos.length) });
  }
  try {
    const sizes = ctx.message.photo;
    const largest = sizes[sizes.length - 1];
    const buffer = await downloadTelegramFile(ctx.api, largest.file_id);
    const saved = await saveEventPhoto(d.eventId, buffer);
    d.photos.push({ url: saved.url, fileId: largest.file_id });
  } catch (e) {
    console.error('[bot] event photo save failed:', e.message);
    return ctx.reply('Не смог скачать/сохранить фото, пришлите ещё раз.', { reply_markup: eventPhotoStepKb(d.photos.length) });
  }
  return ctx.reply(eventPhotoStepText(d.photos.length), { reply_markup: eventPhotoStepKb(d.photos.length) });
});

eventsAndBroadcastComposer.callbackQuery('evphotosdone', async (ctx) => {
  if (!isTelegramStaff(ctx.from.id)) return ctx.answerCallbackQuery();
  const d = ctx.session.draft;
  if (!d?.photos?.length) {
    return ctx.answerCallbackQuery({ text: 'Сначала пришлите хотя бы одно фото — без него событие не публикуется.', show_alert: true });
  }
  await ctx.answerCallbackQuery();
  if (!d?.title || !d?.date) {
    resetSession(ctx);
    return ctx.editMessageText('Черновик события утерян, начните заново.', { reply_markup: new InlineKeyboard().text('‹ Назад', 'ev') }).catch(() => {});
  }
  if(ctx.session.step!=='ev_photos')return;
  await ctx.replyWithPhoto(d.photos[0].fileId,formattedCaption(d));
  return preview(ctx,d);
});

eventsAndBroadcastComposer.callbackQuery('evphotosundo', async (ctx) => {
  if (!isTelegramStaff(ctx.from.id)) return ctx.answerCallbackQuery();
  const d = ctx.session.draft;
  if(ctx.session.step!=='ev_photos')return ctx.answerCallbackQuery();
  if (d?.photos?.length) {
    const removed = d.photos.pop();
    await deleteEventPhoto(d.eventId, removed.url).catch(() => {});
    await ctx.answerCallbackQuery({ text: 'Убрал последнее фото' });
  } else {
    await ctx.answerCallbackQuery();
  }
  const n = d?.photos?.length || 0;
  return ctx.editMessageText(eventPhotoStepText(n), { reply_markup: eventPhotoStepKb(n) })
    .catch(() => ctx.reply(eventPhotoStepText(n), { reply_markup: eventPhotoStepKb(n) }));
});

// ─── Рассылка (bc) ─────────────────────────────────────────────────────────
eventsAndBroadcastComposer.callbackQuery('bc', async (ctx) => {
  if (!isTelegramStaff(ctx.from.id)) return ctx.answerCallbackQuery({ text: 'Нет доступа', show_alert: true });
  await ctx.answerCallbackQuery();
  ctx.session.step = 'bc_text';
  ctx.session.draft = {};
  return ctx.editMessageText(
    '📨 *Рассылка*\n\nНапишите текст одним сообщением — он уйдёт в личку всем гостям, кто запускал бота. Перед отправкой покажу превью.',
    { reply_markup: BC_CANCEL_KB, parse_mode: 'Markdown' },
  );
});

eventsAndBroadcastComposer.callbackQuery('bccancel', async (ctx) => {
  await ctx.answerCallbackQuery({ text: 'Отменено' });
  if (!isTelegramStaff(ctx.from.id)) return;
  resetSession(ctx);
  return ctx.editMessageText('🛠 *Админ-панель*', { reply_markup: new InlineKeyboard().text('‹ Назад', 'adminmenu'), parse_mode: 'Markdown' }).catch(() => {});
});

eventsAndBroadcastComposer.callbackQuery('bcsend', async (ctx) => {
  if (!isTelegramStaff(ctx.from.id)) return ctx.answerCallbackQuery({ text: 'Нет доступа', show_alert: true });
  const d = ctx.session.draft;
  if (!d?.broadcastText) {
    await ctx.answerCallbackQuery();
    resetSession(ctx);
    return ctx.editMessageText('Текст рассылки утерян, начните заново.', {
      reply_markup: new InlineKeyboard().text('📨 Рассылка', 'bc').text('🏠 Меню', 'adminmenu'),
    });
  }
  await ctx.answerCallbackQuery({ text: 'Рассылаю...' });
  const textToSend = d.broadcastText;
  resetSession(ctx);
  const { total, sent, blocked } = await sendBroadcast(ctx.api, textToSend, { parseMode: null });
  return ctx.editMessageText(
    `✅ Рассылка отправлена.\nПолучателей: ${total}, доставлено: ${sent}${blocked ? `, бот заблокирован у ${blocked}` : ''}.`,
    { reply_markup: new InlineKeyboard().text('🏠 Меню', 'adminmenu') },
  );
});

// Текстовые шаги событий и рассылки
eventsAndBroadcastComposer.on('message:text', async (ctx, next) => {
  const step = ctx.session.step;
  if (!isTelegramStaff(ctx.from.id)) return next();
  if (!step || !['ev_ids','bc_text', 'ev_title', 'ev_date', 'ev_time', 'ev_desc'].includes(step)) return next();

  const text = ctx.message.text.trim();
  if (text === '/cancel') {
    resetSession(ctx);
    return ctx.reply('Отменено.', { reply_markup: new InlineKeyboard().text('‹ Админ-панель', 'adminmenu') });
  }

  if(step==='ev_ids'){
    const ids=[...new Set(text.split(/[\s,]+/).filter(Boolean))];
    if(!ids.length||ids.length>20||ids.some(x=>!/^\d{1,16}$/.test(x)))return ctx.reply('Укажите от 1 до 20 числовых ID.');
    ctx.session.draft.ids=ids;
    return preview(ctx,ctx.session.draft);
  }
  if (step === 'bc_text') {
    ctx.session.draft.broadcastText = text.slice(0, 3500);
    ctx.session.step = null;
    const kb = new InlineKeyboard()
      .text('✅ Разослать', 'bcsend').row()
      .text('✏️ Изменить текст', 'bc').row()
      .text('‹ Отмена', 'bccancel');
    return ctx.reply(`Гости получат это сообщение:\n\n${ctx.session.draft.broadcastText}\n\nОтправляем?`, { reply_markup: kb });
  }

  if (step === 'ev_title') {
    if (text.length>100)return ctx.reply("До 100 символов в названии.");
    if (!text) return ctx.reply('Название не может быть пустым. Введите название события:', { reply_markup: CANCEL_KB });
    ctx.session.draft.title = text;
    ctx.session.step = 'ev_date';
    return ctx.reply('Введите дату в формате ДД.ММ.ГГГГ (например 15.08.2027):', { reply_markup: CANCEL_KB });
  }

  if (step === 'ev_date') {
    const m = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
    if (!iso || Number.isNaN(new Date(iso).getTime()) || new Date(iso).toISOString().slice(0,10)!==iso || iso<barEveningDate()) {
      return ctx.reply('Не получилось распознать дату. Введите в формате ДД.ММ.ГГГГ, например 15.08.2027:', { reply_markup: CANCEL_KB });
    }
    ctx.session.draft.date = iso;
    ctx.session.step = 'ev_time';
    return ctx.reply('Введите время начала, например 20:00 (или «-», если без фиксированного времени):', { reply_markup: CANCEL_KB });
  }

  if (step === 'ev_time') {
    if (text !== '-' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) {
      return ctx.reply('Введите время в формате ЧЧ:ММ (например 20:00) или «-»:', { reply_markup: CANCEL_KB });
    }
    ctx.session.draft.time = text === '-' ? '' : text;
    ctx.session.step = 'ev_desc';
    return ctx.reply('Коротко опишите событие (2–3 предложения) или отправьте «-», чтобы пропустить:', { reply_markup: CANCEL_KB });
  }

  if (step === 'ev_desc') {
    if(text.length>800)return ctx.reply('Сократите описание до 800 символов.');
    const trim=ctx.message.text.length-ctx.message.text.trimStart().length;
    ctx.session.draft.entities=(ctx.message.entities||[]).filter(e=>text!=='-'&&e.offset>=trim&&e.offset+e.length<=trim+text.length&&['bold','italic','underline','strikethrough','spoiler','text_link','code','pre','blockquote'].includes(e.type)).map(e=>({...e,offset:e.offset-trim}));
    ctx.session.draft.description = text === '-' ? '' : text;
    ctx.session.draft.eventId = ctx.session.draft.eventId || genEventId();
    ctx.session.draft.photos = ctx.session.draft.photos || [];
    ctx.session.step = 'ev_photos';
    return ctx.reply(eventPhotoStepText(0), { reply_markup: eventPhotoStepKb(0) });
  }

  return next();
});

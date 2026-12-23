import { patchConfig, configConflict } from './configWrite.js';
import { supabase } from './supabase.js';
import { TABLES, activeSeats } from '../../src/booking/tablesConfig.js';
import {
  timeToMin, minToTime, reservationInstant, barEveningDate, visitDate, upcomingEveningDates,
  workingHoursForDate, NIGHT_CUTOFF_MIN, SLOT_STEP_MIN, LAST_SLOT_BEFORE_CLOSE_MIN,
} from '../../src/booking/barTime.js';
import { notifyStaff, notifyStaffPhoto, editStaffMessage, deleteStaffMessage } from './staffNotify.js';
import { notifyGuestTg } from './telegramNotify.js';
import { renderPlanPng } from './planImage.js';

export { timeToMin, minToTime };

const SRC_LABEL = { web: 'сайт', telegram_bot: 'Telegram', phone_manual: 'звонок' };

// Бронирование v2 (HANDOFF_BOOKING_V2.md): бронь «по факту» — гость выбирает
// только время прихода, стол занят до реального ухода гостей (освобождает
// бармен). Каждую гостевую заявку подтверждает бармен: pending → confirmed →
// seated → completed (баллы) / no_show; cancelled — отмена/отклонение.
// Логика общая для сайта, бота и админки — не дублировать в каналах.

// v2: ключ поднят вместе с новым планом зала — старые оверрайды позиций из
// админ-редактора (app_config['table_config']) сняты под координаты старого
// плана и к плану v2 неприменимы. Депозиты и так везде 0.
const TABLE_CONFIG_KEY = 'table_config_v2';

export const ACTIVE_STATUSES = ['pending', 'confirmed', 'seated'];
const FINAL_STATUSES = ['cancelled', 'completed', 'no_show'];
const STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['seated', 'completed', 'no_show', 'cancelled'],
  seated: ['completed', 'no_show', 'cancelled'],
};

export function isDemoPaymentEnabled() {
  return ['development', 'test'].includes(process.env.NODE_ENV)
    && process.env.ALLOW_DEMO_PAYMENTS === 'true';
}

function bookingError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function assertClockTime(time, message) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw bookingError(message);
}

function assertArrival(date, timeFrom) {
  const dateMs = typeof date === 'string' ? Date.parse(date + 'T00:00:00Z') : NaN;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(dateMs) || new Date(dateMs).toISOString().slice(0, 10) !== date) throw bookingError('Выберите корректную дату');
  assertClockTime(timeFrom, 'Выберите корректное время прихода');
  const hours = workingHoursForDate(date);
  if (!hours) throw bookingError('На эту дату заявки не принимаются');
  const minutes = timeToMin(timeFrom);
  const eveningMinutes = minutes < NIGHT_CUTOFF_MIN ? minutes + 1440 : minutes;
  if (eveningMinutes < hours.openMin || eveningMinutes > hours.closeMin - LAST_SLOT_BEFORE_CLOSE_MIN
    || (eveningMinutes - hours.openMin) % SLOT_STEP_MIN !== 0) throw bookingError('Выберите время прихода из доступных получасовых слотов');
  if (reservationInstant(date, timeFrom).getTime() < Date.now() - PAST_ARRIVAL_GRACE_MS) throw bookingError('Это время уже прошло — выберите другое');
}

function assertPartySize(guestsCount, table) {
  if (!Number.isInteger(guestsCount) || guestsCount < 1) throw bookingError('Число гостей должно быть положительным целым числом');
  if (guestsCount > activeSeats(table)) throw bookingError('Для выбранного числа гостей недостаточно мест за столом');
}

// Гостевая заявка без ответа бармена 6 часов — чистим как мусор. Это НЕ
// «авто-отмена вместо бармена» (та запрещена владельцем), а уборка заявок,
// которые уже никому не нужны. Второй случай — время прихода давно прошло
// (грейс 45 мин: гость мог прийти «на сейчас», бармен ещё успевает подтвердить).
const PENDING_CONFIRM_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const PENDING_PAST_ARRIVAL_GRACE_MS = 45 * 60 * 1000;

// Бронь «на сейчас» разрешаем задним числом до 30 минут — гость уже в пути.
const PAST_ARRIVAL_GRACE_MS = 30 * 60 * 1000;

// В форме нет time_to (бронь по факту), но колонка живёт: история и старый
// бот-флоу её читают/пишут. Для новых броней пишем условные +3 часа.
const LEGACY_TIME_TO_MIN = 180;

const STAFF_BOOKINGS_THREAD = () => process.env.TELEGRAM_STAFF_BOOKINGS_THREAD_ID;

function generateId(prefix = 'r') { return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7); }

// Пользовательский ввод внутри Markdown-сообщений: незакрытый '_' или '*' в
// имени гостя валит parse у Telegram, и уведомление молча не доходит.
function mdEscape(s) { return String(s || '').replace(/([_*[\]`])/g, '\\$1'); }

function fmtDateRu(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

// ─── row <-> reservation mapping ─────────────────────────────────────────────
function rowToRes(r) {
  return {
    id: r.id,
    tableId: r.table_id,
    guestId: r.guest_id,
    source: r.source,
    status: r.status,
    date: r.date,
    timeFrom: r.time_from,
    timeTo: r.time_to,
    guestsCount: r.guests_count,
    depositPrice: r.deposit_price,
    depositStatus: r.deposit_status,
    depositTransactionId: r.deposit_transaction_id || null,
    demoPaymentAvailable: isDemoPaymentEnabled(),
    createdByAdminId: r.created_by_admin_id || null,
    cancellationReason: r.cancellation_reason || null,
    guestName: r.guest_name || '',
    guestPhone: r.guest_phone || '',
    guestTelegram: r.guest_telegram || '',
    note: r.note || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    cancelledAt: r.cancelled_at || null,
    attendancePromptSentAt: r.attendance_prompt_sent_at || null,
    staffMessageId: r.staff_message_id || null,
    staffReminderCount: r.staff_reminder_count || 0,
    staffReminderMsgIds: Array.isArray(r.staff_reminder_msg_ids) ? r.staff_reminder_msg_ids : [],
  };
}

// Уборка сообщений-напоминаний «Заявка ждёт N минут» после того, как заявка
// ушла из pending (подтверждена/отклонена/протухла): в теме «Брони» остаётся
// только исходная карточка заявки с итогом, без накопившегося шума.
// ВАЖНО про гонку с поллером: id перечитываем из БД прямо здесь, а не берём из
// снапшота вызывающего — поллер (remindStalePendingBookings, отдельный процесс)
// мог дописать новое напоминание между чтением у вызывающего и этим моментом;
// свежее чтение гарантирует, что удалим и его. Принимает id (строку) или объект
// с .id. Best-effort: сбой удаления (сообщение старше 48ч и т.п.) не важен.
async function clearStaffReminders(idOrRow) {
  const id = typeof idOrRow === 'string' ? idOrRow : idOrRow?.id;
  if (!id) return;
  const { data } = await supabase.from('reservations')
    .select('staff_reminder_msg_ids').eq('id', id).maybeSingle();
  const ids = Array.isArray(data?.staff_reminder_msg_ids) ? data.staff_reminder_msg_ids : [];
  if (ids.length) await Promise.all(ids.map(mid => deleteStaffMessage(mid).catch(() => {})));
  await supabase.from('reservations')
    .update({ staff_reminder_msg_ids: [] }).eq('id', id).catch(() => {});
}

// ─── table config (jsonb blob in app_config) ─────────────────────────────────
async function loadTableConfig() {
  const { data, error } = await supabase
    .from('app_config').select('value').eq('key', TABLE_CONFIG_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return {};
  return data.value || {};
}

// План статичен (v2): позиции столов живут только в tablesConfig.js.
// Оверрайды из админки — депозит и число мест (seatsCount задаётся числом,
// 2026-07-04; старые пер-местные seats-оверрайды читаются для совместимости).
export async function getTablesMerged() {
  const cfg = await loadTableConfig();
  return TABLES.map(t => {
    const ov = cfg[t.id] || {};
    return {
      ...t,
      depositPrice: ov.depositPrice ?? t.depositPrice ?? 0,
      seatsCount: Number.isFinite(ov.seatsCount) && ov.seatsCount > 0 ? ov.seatsCount : null,
      seats: t.seats.map((s, i) => ({ ...s, active: ov.seats?.[i]?.active ?? s.active })),
    };
  });
}

// ─── блокировка дат бронирования (app_config: booking_dates) ─────────────────
// blockedDates — конкретные даты (ISO). blockToday/blockTomorrow — блокировка
// ОТНОСИТЕЛЬНЫХ кнопок «Сегодня»/«Завтра»: флаг живёт, пока владелец его не
// снимет, и каждый день блокирует новую «сегодняшнюю» дату (просьба владельца).
const BOOKING_DATES_KEY = 'booking_dates';

export async function getBookingDatesConfig() {
  const { data, error } = await supabase.from('app_config').select('value').eq('key', BOOKING_DATES_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  const v = data?.value || {};
  return {
    blockToday: !!v.blockToday,
    blockTomorrow: !!v.blockTomorrow,
    blockedDates: Array.isArray(v.blockedDates) ? v.blockedDates : [],
  };
}

export async function setBookingDatesConfig(patch, expected = {}) {
  return patchConfig(BOOKING_DATES_KEY, (cur, initial) => {
    const next = { ...cur };
    for (const key of ['blockToday', 'blockTomorrow']) {
      if (!(key in patch)) continue;
      const base = key in expected ? !!expected[key] : !!initial[key];
      if (!!cur[key] !== base) throw configConflict();
      next[key] = !!patch[key];
    }
    let blocked = Array.isArray(cur.blockedDates) ? cur.blockedDates : [];
    if ('blockedDates' in patch) {
      const base = expected.blockedDates ?? initial.blockedDates ?? [];
      if (JSON.stringify(blocked) !== JSON.stringify(base)) throw configConflict();
      blocked = patch.blockedDates;
    }
    for (const [operation, shouldBlock] of [['addDate', true], ['removeDate', false]]) {
      if (!patch[operation]) continue;
      const date = patch[operation];
      if ('dateBlocked' in expected && blocked.includes(date) !== expected.dateBlocked) throw configConflict();
      blocked = shouldBlock ? [...blocked, date] : blocked.filter(d => d !== date);
    }
    next.blockedDates = [...new Set(blocked)].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    return { ...next, blockToday: !!next.blockToday, blockTomorrow: !!next.blockTomorrow };
  });
}

function tomorrowEveningDate() {
  const today = barEveningDate();
  return new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
}

/** Бросает, если владелец закрыл эту дату для брони. Сервер — последний рубеж:
 *  виджет прячет закрытые даты, но проверка обязана жить и здесь. */
export async function assertDateBookable(date) {
  if (!workingHoursForDate(date)) throw bookingError('На эту дату заявки не принимаются');
  const cfg = await getBookingDatesConfig();
  if (cfg.blockedDates.includes(date)) {
    throw new Error('На эту дату брони не принимаются — выберите другой день');
  }
  if (cfg.blockToday && date === barEveningDate()) {
    throw new Error('Сегодня брони не принимаются — выберите другой день');
  }
  if (cfg.blockTomorrow && date === tomorrowEveningDate()) {
    throw new Error('На завтра брони не принимаются — выберите другой день');
  }
}

// ─── подписи столов ──────────────────────────────────────────────────────────
// Нумерация ЗОННАЯ (решение владельца): «Основной зал, стол №2», «У окна,
// стол №3», «Диван №1». Внутренние id (T1/B1) гостю и бармену не показываются.
function tableStaffLabel(table, tableId) {
  if (!table) return tableId ? `Стол ${tableId}` : 'Без выбора стола · проверьте наличие мест';
  return table.type === 'booth'
    ? `Диван №${table.num}`
    : `${table.zone}, стол №${table.num}`;
}

function seatsWord(n) {
  const d10 = n % 10, d100 = n % 100;
  if (d10 === 1 && d100 !== 11) return 'место';
  if (d10 >= 2 && d10 <= 4 && (d100 < 12 || d100 > 14)) return 'места';
  return 'мест';
}

/** Человеческое описание стола для гостя: «Основной зал, стол №2 · 4 места». */
export function tableGuestLabel(table) {
  if (!table) return 'Без выбора стола';
  const seats = activeSeats(table);
  return `${tableStaffLabel(table)} · ${seats} ${seatsWord(seats)}`;
}

/** Текст заявки в стафф-тему «Брони» — единый билдер, чтобы правки сообщения
 *  (отмена гостем, протухание, подтверждение) пересобирали тот же текст. */
export function staffBookingText(r, table) {
  const lines = [
    '🪑 *Заявка на бронь*',
    '',
    tableStaffLabel(table, r.tableId),
    `📅 ${fmtDateRu(visitDate(r.date,r.timeFrom))} · приход к ${r.timeFrom}`,
    `👥 ${r.guestsCount} ${r.guestsCount === 1 ? 'гость' : 'гостей'}`,
    `👤 ${mdEscape(r.guestName)}${r.guestPhone ? ' · ' + mdEscape(r.guestPhone) : ''}`,
  ];
  if(r.guestTelegram) lines.push('Telegram: '+mdEscape(r.guestTelegram));
  if(r.id.startsWith('w_'))lines.push('№ '+r.id.slice(-6).toUpperCase()+' · Свяжитесь с гостем лично');
  if (r.note) lines.push(`💬 ${mdEscape(r.note)}`);
  if (r.depositPrice > 0) {
    lines.push(`💰 Депозит: ${r.depositPrice} ₽${r.depositStatus === 'paid_mock' ? ' · демо, деньги не получены' : ''}`);
  }
  lines.push(`Источник: ${SRC_LABEL[r.source] || r.source}`);
  return lines.join('\n');
}

export function staffConfirmKeyboard(reservationId) {
  return { inline_keyboard: [[
    { text: '✅ Подтвердить', callback_data: `stok:${reservationId}` },
    { text: '❌ Отклонить', callback_data: `stno:${reservationId}` },
  ]] };
}

async function sendStaffBookingRequest(res, table) {
  const opts = {
    threadId: STAFF_BOOKINGS_THREAD(),
    replyMarkup: staffConfirmKeyboard(res.id),
  };
  // Заявка уходит картинкой плана с выделенным столом; если рендер или
  // отправка фото не удались — фолбэк на обычный текст, заявка важнее красоты.
  let messageId = null;
  if(res.tableId) try {
    const png = await renderPlanPng(res.tableId);
    messageId = await notifyStaffPhoto(png, staffBookingText(res, table), opts);
  } catch (e) {
    console.error('[booking] plan image failed:', e.message);
  }
  if (!messageId) messageId = await notifyStaff(staffBookingText(res, table), opts);
  if (messageId) {
    await supabase.from('reservations').update({ staff_message_id: messageId }).eq('id', res.id);
  }
}

// Правка стафф-сообщения, когда заявка умерла не от кнопки в нём самом
// (отмена гостем, авто-протухание) — снимаем кнопки, дописываем итог.
function editStaffBookingMessage(r, table, suffix) {
  if (!r.staffMessageId) return Promise.resolve();
  return editStaffMessage(r.staffMessageId, staffBookingText(r, table) + '\n\n' + suffix);
}

export async function getGuestTelegramId(guestId) {
  if (!guestId) return null;
  const { data } = await supabase.from('users').select('telegram_id').eq('id', guestId).maybeSingle();
  return data?.telegram_id || null;
}

export async function getReservationById(id) {
  const { data, error } = await supabase.from('reservations').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToRes(data) : null;
}

// ─── reservations ─────────────────────────────────────────────────────────────
export async function getReservations(filters = {}) {
  let q = supabase.from('reservations').select('*');
  if (filters.date)    q = q.eq('date', filters.date);
  if (filters.tableId) q = q.eq('table_id', filters.tableId);
  if (filters.status)  q = q.eq('status', filters.status);
  if (filters.source)  q = q.eq('source', filters.source);
  if (filters.guestId) q = q.eq('guest_id', filters.guestId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = (data || []).map(rowToRes);
  await expireStalePending(rows);
  // Expiry may refresh a row after a concurrent transfer/confirmation. Its
  // latest state must still match the caller's original list constraints.
  return rows.filter(r => (!filters.date || r.date === filters.date)
    && (!filters.tableId || r.tableId === filters.tableId)
    && (!filters.status || r.status === filters.status)
    && (!filters.source || r.source === filters.source)
    && (!filters.guestId || r.guestId === filters.guestId));
}

// Self-healing на каждом чтении (никто не смотрит в БД напрямую — только через
// getReservations): протухшие pending отменяются прямо тут, чтобы стол не
// выглядел «недоступным» вечно.
async function expireStalePending(rows) {
  const now = Date.now();
  const stale = rows.filter(r => r.status === 'pending' && (
    now - new Date(r.createdAt).getTime() > PENDING_CONFIRM_TIMEOUT_MS ||
    reservationInstant(r.date, r.timeFrom).getTime() < now - PENDING_PAST_ARRIVAL_GRACE_MS
  ));
  if (!stale.length) return;
  const cancelledAt = new Date().toISOString();
  const reason = 'Не подтверждена вовремя';
  for (const r of stale) {
    // A pending reservation may have been rescheduled since this read. Only
    // expire the same arrival/table/creation snapshot whose age we evaluated.
    const { data: changed, error } = await supabase.from('reservations').update({
      status: 'cancelled', cancelled_at: cancelledAt, cancellation_reason: reason,
    }).eq('id', r.id).eq('status', 'pending').eq('date', r.date)
      .eq('time_from', r.timeFrom).filter('table_id', r.tableId == null ? 'is':'eq', r.tableId)
      .eq('created_at', r.createdAt).select('*').maybeSingle();
    if (error) throw new Error(error.message);
    if (!changed) {
      const current = await getReservationById(r.id);
      if (current) Object.assign(r, current);
      else rows.splice(rows.indexOf(r), 1);
      continue;
    }
    Object.assign(r, rowToRes(changed));
    editStaffBookingMessage(r, null, '⌛️ Отменена автоматически — не подтверждена вовремя.').catch(() => {});
    clearStaffReminders(r).catch(() => {}); // убрать «Заявка ждёт N минут»
  }
}

// ─── walk-in занятость (table_occupancy) ─────────────────────────────────────
function rowToOcc(o) {
  return {
    id: o.id, tableId: o.table_id, source: o.source,
    reservationId: o.reservation_id || null,
    occupiedSince: o.occupied_since, freedAt: o.freed_at || null,
  };
}

export async function getOpenOccupancies() {
  const { data, error } = await supabase.from('table_occupancy').select('*').is('freed_at', null);
  if (error) throw new Error(error.message);
  return (data || []).map(rowToOcc);
}

/** Бармен отметил стол занятым (walk-in) или система — по seated-брони.
 *  Идемпотентно: уже открытая занятость → false, не ошибка. */
export async function setTableOccupied(tableId, { source = 'walk_in', reservationId = null } = {}) {
  if (source !== 'walk_in' || reservationId != null) {
    throw bookingError('Занятость по брони меняется только через статус брони');
  }
  const { error } = await supabase.from('table_occupancy').insert({
    id: generateId('occ'), table_id: tableId, source, reservation_id: reservationId,
    occupied_since: new Date().toISOString(),
  });
  if (error) {
    if (error.code === '23505') return false; // уже занят — двойной тап/гонка поллера
    throw new Error(error.message);
  }
  return true;
}

/** Бармен освобождает walk-in стол. Занятость по брони так не закрыть —
 *  для неё «Гости ушли»/«Не пришли» (completed/no_show закрывают её сами). */
export async function freeTableOccupancy(tableId) {
  const { data, error } = await supabase.from('table_occupancy')
    .select('*').eq('table_id', tableId).is('freed_at', null).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;
  if (data.source === 'reservation' || data.reservation_id != null) {
    throw new Error('Стол занят по брони — отметьте «Гости ушли» или «Не пришли»');
  }
  const { data: changed, error: closeError } = await supabase.from('table_occupancy')
    .update({ freed_at: new Date().toISOString() }).eq('id', data.id)
    .eq('source', 'walk_in').is('reservation_id', null).is('freed_at', null)
    .select('id').maybeSingle();
  if (closeError) throw new Error(closeError.message);
  return !!changed;
}

// ─── статусы столов на плане (вычисляемые) ──────────────────────────────────
// vacant   — свободен;
// reserved — есть активная заявка/бронь на этот вечер («Бронь к 20:00»);
// occupied — занят по факту: seated-бронь ИЛИ walk-in отметка бармена.
// Правило одного вечера гарантирует максимум одну активную бронь на стол+дату.
async function statusMapForDate(date) {
  const evening = date || barEveningDate();
  const [reservations, occupancies] = await Promise.all([
    getReservations({ date: evening }),
    // walk-in занятость — состояние «сейчас», к будущим датам не относится
    evening === barEveningDate() ? getOpenOccupancies() : Promise.resolve([]),
  ]);
  const map = {};
  for (const o of occupancies) {
    map[o.tableId] = { status: 'occupied', occupancy: o, reservation: null };
  }
  for (const r of reservations) {
    if (!r.tableId || !ACTIVE_STATUSES.includes(r.status)) continue;
    const cur = map[r.tableId];
    if (r.status === 'seated') {
      map[r.tableId] = { status: 'occupied', occupancy: cur?.occupancy || null, reservation: r };
    } else if (cur) {
      // стол уже занят walk-in'ом, но бронь на вечер существует — статус
      // «занят», бронь прикладываем для админки/бармена
      if (!cur.reservation) cur.reservation = r;
    } else {
      map[r.tableId] = { status: 'reserved', occupancy: null, reservation: r };
    }
  }
  return map;
}

// Публичная версия — без персональных данных гостя. time (второй аргумент)
// оставлен для совместимости вызовов, в модели v2 не используется: статус
// считается на весь вечер.
export async function getTablesWithStatus(date) {
  const evening = date || barEveningDate();
  const [tables, smap] = await Promise.all([getTablesMerged(), statusMapForDate(evening)]);
  return tables.map(tbl => {
    const s = smap[tbl.id] || { status: 'vacant', reservation: null, occupancy: null };
    const publicRes = s.reservation ? {
      timeFrom: s.reservation.timeFrom, guestsCount: s.reservation.guestsCount,
    } : null;
    return { ...tbl, activeSeatsCount: activeSeats(tbl), status: s.status, reservation: publicRes };
  });
}

export async function getTablesWithStatusAdmin(date) {
  const evening = date || barEveningDate();
  const [tables, smap] = await Promise.all([getTablesMerged(), statusMapForDate(evening)]);
  return tables.map(tbl => {
    const s = smap[tbl.id] || { status: 'vacant', reservation: null, occupancy: null };
    return {
      ...tbl, activeSeatsCount: activeSeats(tbl),
      status: s.status, reservation: s.reservation, occupancy: s.occupancy,
    };
  });
}

export async function requestVisit(input,user,source='web') {
  const {date,timeFrom,guestsCount,channel,requestId}=input;
  const name=typeof input.guestName==='string'?input.guestName.trim():'';
  const contact=typeof input.contact==='string'?input.contact.trim():'';
  const note=typeof input.note==='string'?input.note.trim():'';
  if(!name || name.length>80 || note.length>500 || contact.length>64) throw bookingError('Проверьте имя, контакт и пожелания');
  if(!Number.isInteger(guestsCount)||guestsCount<1||guestsCount>99)throw bookingError('Укажите число гостей от 1 до 99');
  if(typeof requestId!=='string'||!/^[a-f0-9]{32}$/.test(requestId))throw bookingError('Обновите страницу');
  const phone=contact.replace(/[ ()-]/g,'').replace(/^8(?=\d{10}$)/,'+7').replace(/^(?=\d)/,'+');
  if(channel==='telegram'?!/^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(contact):channel!=='phone'||!/^\+?[1-9]\d{9,14}$/.test(phone))throw bookingError('Укажите телефон с кодом страны или Telegram в формате @username');
  assertArrival(date,timeFrom);
  if(reservationInstant(date,timeFrom).getTime()<=Date.now())throw bookingError('Это время уже прошло — выберите другое');
  if(!upcomingEveningDates(30).includes(date))throw bookingError('Выберите один из ближайших 30 вечеров');
  await assertDateBookable(date);
  const id=(source==='telegram_bot'?'tg_':'w_')+requestId;
  const column=channel==='phone'?'guest_phone':'guest_telegram';
  const {data:prior,error:lookupError}=await supabase.from('reservations')
    .select('id').eq(column,channel==='phone'?phone:contact)
    .in('status',['pending','confirmed']).eq('date',date).limit(3);
  if(lookupError)throw new Error(lookupError.message);
  if(prior?.some(r=>r.id===id))return {id};
  if(prior?.length>=2)throw bookingError('Уже есть заявки на этот вечер. Чтобы изменить их, позвоните в бар.');
  const now=new Date().toISOString();
  const row={id,table_id:null,guest_id:user?.id||null,source,status:'pending',date,
    time_from:timeFrom,time_to:minToTime(timeToMin(timeFrom)+LEGACY_TIME_TO_MIN),
    guest_name:name,guest_phone:channel==='phone'?phone:'',guest_telegram:channel==='telegram'?contact:'',
    guests_count:guestsCount,note,created_at:now,updated_at:now,deposit_price:0,deposit_status:'not_required'};
  const {data,error}=await supabase.from('reservations').insert(row).select().single();
  if(error?.code==='23505') return {id};
  if(error)throw new Error(error.message);
  const reservation=rowToRes(data);
  await sendStaffBookingRequest(reservation,null).catch(e=>console.error('[booking] notify:',e.message));
  return {id};
}

export async function createReservation(p) {
  const {
    tableId, date, timeFrom, guestsCount = 2,
    guestName, guestPhone = '', note = '',
    source = 'web', guestId = null, createdByAdminId = null,
  } = p;

  if (!guestName?.trim()) throw new Error('Имя гостя обязательно');
  if (!tableId) throw new Error('Стол не выбран');
  if (!date) throw new Error('Дата обязательна');
  if (!timeFrom) throw new Error('Время прихода обязательно');

  assertArrival(date, timeFrom);
  if (Object.hasOwn(p, 'timeTo')) assertClockTime(p.timeTo, 'Выберите корректное время окончания');
  const timeTo = Object.hasOwn(p, 'timeTo') ? p.timeTo : minToTime(timeToMin(timeFrom) + LEGACY_TIME_TO_MIN);

  const table = (await getTablesMerged()).find(t => t.id === tableId);
  if (!table) throw new Error('Такого стола нет на плане');
  assertPartySize(guestsCount, table);

  // Правило одного вечера: активная бронь (pending/confirmed/seated) на дату
  // блокирует стол целиком — «по факту» значит, что конец брони неизвестен.
  const dayReservations = (await getReservations({ date }))
    .filter(r => ACTIVE_STATUSES.includes(r.status));
  if (dayReservations.some(r => r.tableId === tableId)) {
    throw new Error('Этот стол уже занят в выбранный вечер — выберите другой');
  }
  // Walk-in занятость блокирует бронь только на текущий вечер
  if (date === barEveningDate()) {
    const occ = await getOpenOccupancies();
    if (occ.some(o => o.tableId === tableId)) {
      throw new Error('Этот стол сейчас занят гостями — выберите другой');
    }
  }
  // Антиспам: не больше 2 активных заявок/броней на гостя на дату (§7.5 ТЗ)
  if (guestId) {
    const mine = dayReservations.filter(r => r.guestId === guestId && ['pending', 'confirmed'].includes(r.status));
    if (mine.length >= 2) {
      throw new Error('У вас уже есть две активные брони на этот вечер — отмените одну из них, чтобы создать новую');
    }
  }

  // Заблокированные владельцем даты (админ-панель бота / вкладка СТОЛЫ)
  await assertDateBookable(date);

  const depositPrice = table?.depositPrice ?? 0;
  const now = new Date().toISOString();
  // КАЖДУЮ заявку подтверждает бармен кнопкой → 'pending', в том числе
  // созданную персоналом вручную (решение владельца 2026-07-04: автоподтверждение
  // убрано — создание и подтверждение могут делать разные люди).
  const row = {
    id: generateId(),
    table_id: tableId,
    guest_id: guestId,
    source,
    status: 'pending',
    date,
    time_from: timeFrom,
    time_to: timeTo,
    guests_count: guestsCount,
    deposit_price: depositPrice,
    deposit_status: depositPrice > 0 ? 'pending' : 'not_required',
    created_by_admin_id: createdByAdminId,
    guest_name: guestName.trim(),
    guest_phone: guestPhone.trim(),
    note: note.trim(),
    created_at: now,
    updated_at: now,
  };
  const { data, error } = await supabase.from('reservations').insert(row).select().single();
  if (error) {
    // Гонка: два гостя прошли проверку почти одновременно — второй ловит
    // нарушение уникального индекса (table_id, date) вместо создания дубля.
    if (error.code === '23505') throw new Error('Этот стол уже занят в выбранный вечер — выберите другой');
    throw new Error(error.message);
  }
  const res = rowToRes(data);

  // Заявка с кнопками подтверждения — best-effort: сбой уведомления не
  // должен ронять создание брони (стафф-чат может быть не настроен).
  sendStaffBookingRequest(res, table).catch(e => console.error('[booking] staff notify failed:', e.message));
  if (source === 'web') {
    // Мгновенное ЛС гостю от бота (сайт свой экран показывает сам)
    const depLine = depositPrice > 0
      ? `\n💰 Депозит ${depositPrice} ₽ — способ внесения уточните у бармена. Онлайн-оплата пока недоступна.\n`
      : '\n';
    getGuestTelegramId(guestId).then(tgId => tgId && notifyGuestTg(tgId,
      `📨 *Заявка отправлена!*\n\n${tableStaffLabel(table, tableId)}\n📅 ${fmtDateRu(visitDate(date,timeFrom))} · к ${timeFrom}${depLine}\n`
      + 'Бронь подтверждает бармен — обычно это занимает несколько минут. Уведомление придёт сюда же 🎷',
    )).catch(() => {});
  }
  return res;
}

// opts.editStaffMessage=false — когда вызывающий сам редактирует стафф-сообщение
// (кнопка «Отклонить» живёт прямо в нём, бот правит его через ctx).
export async function cancelReservation(id, reason = '', opts = {}) {
  const { data: existing, error: e1 } = await supabase.from('reservations').select('*').eq('id', id).single();
  if (e1 || !existing) throw new Error('Бронь не найдена');
  if (existing.status === 'cancelled') throw new Error('Бронь уже отменена');
  if (!opts.staffOverride && (!opts.guestId || existing.guest_id !== opts.guestId)) {
    throw bookingError('Нет доступа к этой брони', 403);
  }
  const allowed = opts.staffOverride ? ACTIVE_STATUSES : ['pending', 'confirmed'];
  if (!allowed.includes(existing.status)) throw bookingError('Этот статус брони не допускает отмену');
  if (opts.fromStatus && existing.status !== opts.fromStatus) throw bookingError('Заявка уже обработана — обновите список');
  // A mock payment never becomes a financial refund/retention record.
  let q = supabase.from('reservations').update({
    status: 'cancelled', cancelled_at: new Date().toISOString(),
    cancellation_reason: reason,
  }).eq('id', id).eq('status', existing.status)
    .filter('table_id',existing.table_id==null?'is':'eq',existing.table_id).eq('date', existing.date).eq('time_from', existing.time_from);
  if (!opts.staffOverride) q = q.eq('guest_id', opts.guestId);
  const { data, error } = await q.select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw bookingError('Заявка уже обработана — обновите список');
  const res = rowToRes(data);

  // Стафф-сообщение с кнопками больше не актуально — правим его (best-effort)
  if (opts.editStaffMessage !== false) {
    editStaffBookingMessage(res, null, `🚫 ${reason || 'Отменена'}.`).catch(() => {});
  }
  clearStaffReminders(res).catch(() => {}); // убрать «Заявка ждёт N минут»
  return res;
}

// opts.fromStatus — атомарный переход «только из этого статуса»: двойной тап
// по кнопке или гонка двух барменов упирается в условие на уровне БД, второй
// вызов получает «уже обработана», а не повторное действие (двойной DM гостю,
// повторные баллы и т.п.).
export async function updateReservationStatus(id, newStatus, { fromStatus, expectedDate, expectedTimeFrom, expectedTableId } = {}) {
  const { data: existing } = await supabase.from('reservations')
    .select('status, guest_id, table_id, date, time_from').eq('id', id).maybeSingle();
  if (!existing) throw new Error('Бронь не найдена');
  // Гость мог отменить бронь, пока у бармена на экране висит старый статус —
  // guard от «Подтвердить»/«Завершить» на брони в финальном статусе.
  // Финальные: cancelled/completed/no_show.
  if (FINAL_STATUSES.includes(existing.status)) {
    throw new Error('Бронь уже в финальном статусе — обновите список');
  }
  if (fromStatus && existing.status !== fromStatus) {
    throw new Error('Заявка уже обработана — обновите список');
  }
  if (!STATUS_TRANSITIONS[existing.status]?.includes(newStatus)) {
    throw bookingError('Недопустимый переход статуса брони — обновите список');
  }

  const patch = { status: newStatus };
  if (newStatus === 'cancelled') patch.cancelled_at = new Date().toISOString();
  let query = supabase.from('reservations').update(patch).eq('id', id).eq('status', existing.status);
  query = query.eq('date', expectedDate ?? existing.date)
    .eq('time_from', expectedTimeFrom ?? existing.time_from)
    .filter('table_id',(expectedTableId ?? existing.table_id)==null?'is':'eq',expectedTableId ?? existing.table_id);
  const { data, error } = await query.select().maybeSingle();
  if (error) {
    if (error.code === '23505') throw bookingError('Этот стол сейчас занят гостями');
    throw new Error(error.message);
  }
  if (!data) throw bookingError('Заявка уже обработана — обновите список');

  // Заявка ушла из pending (подтверждена/отклонена) → убрать накопившиеся
  // напоминания «Заявка ждёт N минут»; исходная карточка остаётся с итогом.
  // clearStaffReminders сам перечитает актуальные id из БД (гонка с поллером).
  if (existing.status === 'pending') {
    clearStaffReminders(id).catch(() => {});
  }

  // The DB trigger commits status and reservation occupancy together.
  // Never open/close it in a second request: failures must roll back status.

  // Уровень гостя вычисляется из подтверждённых броней на лету (см.
  // _lib/loyalty.js) — отдельного начисления при 'completed' больше нет.
  return rowToRes(data);
}

// ─── поллер (5-минутный цикл в bot-start.js) ─────────────────────────────────

/** Автоматика прихода: в time_from подтверждённой брони стол сам переходит в
 *  seated/occupied. Опоздания не автоматим — «Не пришли» решает бармен. */
export async function autoSeatDueReservations() {
  const evening = barEveningDate();
  const confirmed = await getReservations({ status: 'confirmed' });
  const now = Date.now();
  for (const r of confirmed) {
    // только текущий вечер: старые confirmed из прошлых дней не должны
    // внезапно «сесть» и занять сегодняшний план
    if (r.date !== evening) continue;
    if (reservationInstant(r.date, r.timeFrom).getTime() > now) continue;
    try {
      await updateReservationStatus(r.id, 'seated', {
        fromStatus: 'confirmed', expectedDate: r.date, expectedTimeFrom: r.timeFrom, expectedTableId: r.tableId,
      });
    } catch (e) {
      console.error('[autoSeat]', r.id, 'failed:', e.message);
    }
  }
}

const REMIND_FIRST_MS = 15 * 60 * 1000;
const REMIND_SECOND_MS = 45 * 60 * 1000;

function staffMentions() {
  const ids = (process.env.TELEGRAM_STAFF_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  return ids.map(id => `[🔔](tg://user?id=${id})`).join('');
}

/** Напоминания персоналу о висящих заявках: 15 минут → «⏳ Ждёт 15 мин»,
 *  ещё через 30 — второе с упоминанием TELEGRAM_STAFF_IDS. Дальше не спамим. */
export async function remindStalePendingBookings() {
  const pending = await getReservations({ status: 'pending' });
  const now = Date.now();
  const tables = await getTablesMerged();
  for (const r of pending) {
    if (r.status !== 'pending') continue; // только что протух в expireStalePending
    const age = now - new Date(r.createdAt).getTime();
    let header = null;
    if (r.staffReminderCount === 0 && age >= REMIND_FIRST_MS) {
      header = '⏳ *Заявка ждёт 15 минут*';
    } else if (r.staffReminderCount === 1 && age >= REMIND_SECOND_MS) {
      header = `⏳ *Заявка ждёт уже 45 минут!* ${staffMentions()}`;
    }
    if (!header) continue;
    try {
      const table = tables.find(t => t.id === r.tableId);
      // message_id напоминания сохраняем, чтобы удалить его при подтверждении/
      // отклонении/протухании заявки (clearStaffReminders) — иначе в теме
      // «Брони» копится шум поверх исходной карточки.
      const msgId = await notifyStaff(header + '\n\n' + staffBookingText(r, table), {
        threadId: STAFF_BOOKINGS_THREAD(),
        replyMarkup: staffConfirmKeyboard(r.id),
      });
      const nextIds = msgId
        ? [...(r.staffReminderMsgIds || []), msgId]
        : (r.staffReminderMsgIds || []);
      // Запись id ТОЛЬКО пока заявка всё ещё pending (.eq status): если бармен
      // подтвердил/отклонил её, пока летело это напоминание, его clearStaffReminders
      // уже отработал по пустому столбцу — не перезатираем его снапшотом (иначе
      // напоминание осталось бы висеть навсегда, гонка поллер↔подтверждение).
      const { data: upd } = await supabase.from('reservations')
        .update({ staff_reminder_count: r.staffReminderCount + 1, staff_reminder_msg_ids: nextIds })
        .eq('id', r.id).eq('status', 'pending').select('id');
      if (!upd?.length && msgId) {
        // Заявка уже не pending — только что отправленное напоминание убираем сами.
        await deleteStaffMessage(msgId).catch(() => {});
      }
    } catch (e) {
      console.error('[remindPending]', r.id, 'failed:', e.message);
    }
  }
}

// Ставится поллером (attendancePoller.js) сразу после отправки «Гость был?» в
// группу персонала — не начисление баллов и не смена статуса, просто дедуп-метка.
// В v2 бронь-часть поллера отключена, метка осталась для событий/истории.
export async function markAttendancePromptSent(id) {
  await supabase.from('reservations').update({ attendance_prompt_sent_at: new Date().toISOString() }).eq('id', id);
}

const TRANSFER_SNAPSHOT_FIELDS = ['status', 'tableId', 'date', 'timeFrom', 'timeTo', 'guestsCount'];
function transferSnapshot(expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)
    || Object.keys(expected).length !== TRANSFER_SNAPSHOT_FIELDS.length
    || !TRANSFER_SNAPSHOT_FIELDS.every(key => Object.hasOwn(expected, key))
    || ![...ACTIVE_STATUSES, ...FINAL_STATUSES].includes(expected.status)
    || (expected.tableId!==null && (typeof expected.tableId !== 'string' || !expected.tableId.trim()))
    || typeof expected.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expected.date)
    || !Number.isFinite(Date.parse(expected.date + 'T00:00:00Z'))
    || new Date(expected.date + 'T00:00:00Z').toISOString().slice(0, 10) !== expected.date
    || !Number.isSafeInteger(expected.guestsCount) || expected.guestsCount < 1 || expected.guestsCount > 2147483647) {
    throw bookingError('Исходные данные брони отсутствуют или некорректны. Обновите страницу перед переносом');
  }
  assertClockTime(expected.timeFrom, 'Некорректное исходное время брони');
  assertClockTime(expected.timeTo, 'Некорректное исходное время окончания брони');
  return { ...expected };
}
function transferConflict() {
  return bookingError('Бронь изменилась. Закройте окно переноса и откройте его заново.', 409);
}

// HTTP callers supply the original modal snapshot. Trusted internal callers may
// omit it; their read/write race is still guarded by the complete fresh tuple.
export async function updateReservation(id, updates, expected) {
  const snapshot = expected === undefined ? null : transferSnapshot(expected);
  if (Object.hasOwn(updates, 'status')) {
    throw bookingError('Меняйте статус отдельным действием — перенос не меняет статус брони');
  }
  const existing = await getReservationById(id);
  if (!existing) throw snapshot ? transferConflict() : bookingError('Бронь не найдена');
  if (snapshot && TRANSFER_SNAPSHOT_FIELDS.some(key => snapshot[key] !== existing[key])) throw transferConflict();
  const original = snapshot || existing;
  const relocating = ['tableId', 'date', 'timeFrom', 'timeTo'].some(k => Object.hasOwn(updates, k) && updates[k] !== existing[k]);
  const target = { ...existing, ...updates };
  if (Object.hasOwn(updates, 'timeTo')) assertClockTime(target.timeTo, 'Выберите корректное время окончания');
  if (!target.tableId && (!Number.isInteger(target.guestsCount)||target.guestsCount<1||target.guestsCount>99)) throw bookingError('Проверьте число гостей');
  if (target.tableId && (relocating || Object.hasOwn(updates, 'guestsCount'))) {
    const table = (await getTablesMerged()).find(t => t.id === target.tableId);
    if (!table) throw bookingError('Такого стола нет на плане');
    assertPartySize(target.guestsCount, table);
  }
  if (relocating) {
    if(!target.tableId)throw bookingError('Выберите стол');
    if (existing.status === 'seated') throw bookingError('Перенос после посадки пока недоступен — обратитесь к администратору');
    if (!['pending', 'confirmed'].includes(existing.status)) throw bookingError('Перенос брони в финальном статусе недоступен');
    assertArrival(target.date, target.timeFrom);
    await assertDateBookable(target.date);
    const reservations = await getReservations({ date: target.date });
    if (reservations.some(r => r.id !== id && r.tableId === target.tableId && ACTIVE_STATUSES.includes(r.status))) throw bookingError('Этот стол уже занят в выбранный вечер');
    if (target.date === barEveningDate() && (await getOpenOccupancies()).some(o => o.tableId === target.tableId)) throw bookingError('Этот стол сейчас занят гостями');
  }
  const map = {
    tableId: 'table_id', date: 'date', timeFrom: 'time_from', timeTo: 'time_to',
    guestsCount: 'guests_count', guestName: 'guest_name', guestPhone: 'guest_phone',
    note: 'note',
  };
  const patch = {};
  for (const [k, v] of Object.entries(updates)) if (Object.hasOwn(map, k)) patch[map[k]] = v;
  const { data, error } = await supabase.from('reservations').update(patch)
    .eq('id', id).eq('status', original.status).filter('table_id',original.tableId==null?'is':'eq',original.tableId)
    .eq('date', original.date).eq('time_from', original.timeFrom).eq('time_to', original.timeTo)
    .eq('guests_count', original.guestsCount).select().maybeSingle();
  if (error) {
    if (error.code === '23505') throw bookingError('Этот стол уже занят в выбранный вечер');
    throw new Error(error.message);
  }
  if (!data) throw transferConflict();
  return rowToRes(data);
}

export async function payDeposit(reservationId, { guestId } = {}) {
  if (!isDemoPaymentEnabled()) throw bookingError('Онлайн-оплата пока недоступна — способ внесения депозита уточните у бармена', 403);
  const { data: existing, error: e1 } = await supabase.from('reservations').select('*').eq('id', reservationId).single();
  if (e1 || !existing) throw new Error('Бронь не найдена');
  if (!guestId || existing.guest_id !== guestId) throw bookingError('Нет доступа к этой брони', 403);
  const r = rowToRes(existing);
  if (!['pending', 'confirmed'].includes(r.status)) throw bookingError('Демо-оплата для этого статуса брони недоступна');
  if (r.depositStatus === 'paid_mock') throw bookingError('Демонстрация уже выполнена — деньги не списывались');
  if (!r.depositPrice || r.depositPrice <= 0) throw new Error('Депозит не требуется');
  const txId = 'tx_mock_' + Date.now();
  // Статус брони НЕ меняем: подтверждает только бармен кнопкой (оплата
  // депозита — не подтверждение; правило «без автоподтверждений», 2026-07-04).
  const { data, error } = await supabase.from('reservations').update({
    deposit_status: 'paid_mock', deposit_transaction_id: txId,
  }).eq('id', reservationId).eq('guest_id', guestId).eq('status', r.status)
    .eq('deposit_status', 'pending').select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw bookingError('Заявка уже обработана — обновите список');
  const res = rowToRes(data);
  // Demonstration is visibly separate from receipt of a real deposit.
  // Если заявка ещё pending, кнопки подтверждения обязаны остаться на месте.
  if (res.staffMessageId) {
    getTablesMerged().then(tables => {
      const table = tables.find(t => t.id === res.tableId);
      const markup = res.status === 'pending' ? staffConfirmKeyboard(res.id) : undefined;
      return editStaffMessage(res.staffMessageId,
        staffBookingText(res, table) + '\n\n🧪 Демо-оплата: деньги не получены, депозит не внесён.',
        { replyMarkup: markup });
    }).catch(() => {});
  }
  return res;
}

export async function setTableConfig(tableId, patch, expected) {
  const table = TABLES.find(t => t.id === tableId);
  if (!table) throw new Error('Стол не найден');
  const clean = {};
  if ('depositPrice' in patch) clean.depositPrice = Math.max(0, Number(patch.depositPrice) || 0);
  if ('seatsCount' in patch) {
    const n = parseInt(patch.seatsCount, 10);
    if (!Number.isFinite(n) || n < 1 || n > 30) throw new Error('Число мест — от 1 до 30');
    clean.seatsCount = n;
  }
  const effective = (cfg, field) => field === 'depositPrice'
    ? cfg[tableId]?.depositPrice ?? table.depositPrice ?? 0
    : activeSeats({ ...table, ...cfg[tableId], seats: table.seats.map((seat, i) => ({ ...seat, active: cfg[tableId]?.seats?.[i]?.active ?? seat.active })) });
  return patchConfig(TABLE_CONFIG_KEY, (cur, initial) => {
    for (const field of Object.keys(clean)) {
      const base = expected ? expected[field] : effective(initial, field);
      if (base === undefined || effective(cur, field) !== base) throw configConflict();
    }
    return { ...cur, [tableId]: { ...cur[tableId], ...clean } };
  });
}

export async function setTableSeatsCount(tableId, count) {
  await setTableConfig(tableId, { seatsCount: count });
  return parseInt(count, 10);
}

export async function getTableDepositPrices() {
  return (await getTablesMerged()).map(t => ({
    id: t.id, name: t.name || t.id, zone: t.zone, type: t.type, depositPrice: t.depositPrice ?? 0,
  }));
}

export async function setTableDepositPrice(tableId, price) {
  await setTableConfig(tableId, { depositPrice: price });
}

export async function setTableSeatActive(tableId, seatIndex, active) {
  await patchConfig(TABLE_CONFIG_KEY, (cfg, initial) => {
    const src = TABLES.find(t => t.id === tableId);
    const original = initial[tableId]?.seats?.[seatIndex]?.active ?? src?.seats?.[seatIndex]?.active ?? true;
    const current = cfg[tableId]?.seats?.[seatIndex]?.active ?? src?.seats?.[seatIndex]?.active ?? true;
    if (original !== current) throw configConflict();
    if (!cfg[tableId]) cfg[tableId] = {};
    if (!cfg[tableId].seats) cfg[tableId].seats = src ? src.seats.map(s => ({ active: s.active })) : [];
    while (cfg[tableId].seats.length <= seatIndex) cfg[tableId].seats.push({ active: true });
    cfg[tableId].seats[seatIndex] = { ...cfg[tableId].seats[seatIndex], active };
    return cfg;
  });
}

// ─── Текстовые заявки гостя через Telegram-бота (booking_inquiries) ───────────
export async function createBookingInquiry({
  guestId = null,
  telegramId = null,
  guestName = '',
  guestPhone = '',
  whenText = '',
  guestsCount = 1,
  message = '',
  staffMessageId = null,
} = {}) {
  const row = {
    id: generateId('inq'),
    guest_id: guestId,
    telegram_id: telegramId ? String(telegramId) : null,
    guest_name: guestName || 'Гость',
    guest_phone: guestPhone || '',
    when_text: whenText,
    guests_count: Number(guestsCount) || 1,
    message: message || '',
    status: 'new',
    staff_message_id: staffMessageId ? Number(staffMessageId) : null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase.from('booking_inquiries').insert(row).select().single();
  if (error) {
    console.error('[booking] createBookingInquiry error:', error.message);
    return null;
  }
  return data;
}

export async function updateBookingInquiryStaffMessageId(inquiryId, staffMessageId) {
  if (!inquiryId || !staffMessageId) return;
  await supabase.from('booking_inquiries')
    .update({ staff_message_id: Number(staffMessageId), updated_at: new Date().toISOString() })
    .eq('id', inquiryId)
    .catch((e) => console.error('[booking] updateBookingInquiryStaffMessageId failed:', e.message));
}


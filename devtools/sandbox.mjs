process.env.LOCAL_CONTACT_CODES='1';
// Песочница: РЕАЛЬНЫЙ Express-API проекта (server.js) поверх мини-PostgREST
// в памяти. Прод-БД не трогается. Telegram-токены не заданы — пуши тихо
// скипаются (мягкая деградация). Запуск из корня проекта:
//   node devtools/sandbox.mjs            (порт 3001; PORT=3020 — если занят)
// Затем фронт: VITE_API_BASE=http://127.0.0.1:3001 в .env.development.local,
// или curl с напечатанными ниже токенами.
process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.SUPABASE_ANON_KEY = 'sandbox';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sandbox';
process.env.SESSION_SECRET = 'sandbox-secret';
process.env.TELEGRAM_ADMIN_IDS = '1186493444,814372718';
process.env.TELEGRAM_STAFF_IDS = '555000111';
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.BOT_TOKEN;
delete process.env.TELEGRAM_STAFF_CHAT_ID;
// Порт можно переопределить: PORT=3020 node devtools/sandbox.mjs — на Windows
// 3001 иногда занят системными исключениями портов (EACCES).
process.env.PORT = process.env.PORT || '3001';

import { createDb, startPgrestMock } from './pgrest-mock.mjs';

// Сидовые пользователи. Добавляй сюда строки для новых таблиц при тестировании
// нового CRUD (например cocktails: [...], events: [...]).
const db = createDb({
  users: [
    { id: 'u_admin', name: 'Админ', phone: '79990000001', telegram_id: '1186493444', telegram_username: 'bond_admin', role: 'admin' },
    { id: 'u_host', name: 'Алиса', role: 'host' },
    { id: 'u_editor', name: 'Илья', role: 'editor' },
    { id: 'u_guest', name: 'Гость Тестовый', phone: '79990000002', telegram_id: '424242', telegram_username: 'test_guest', role: 'guest' },
    { id: 'u_maria', name: 'Мария', phone: '79990000003', telegram_id: '333222', telegram_username: 'maria_jazz', role: 'guest' },
    { id: 'u_petr',  name: 'Пётр', phone: '79990000004', role: 'guest' },
  ],
  // Прошлые брони — чтобы вкладка ГОСТИ показывала разные уровни:
  // у Гостя Тестового 4 подтверждённых (уровень 3 «Вермут»), у Марии 1 («Вино»).
  reservations: [
    { id:'visit_demo', table_id:'T2', guest_id:'u_maria', status:'pending', date:new Date(Date.now()+86400000).toISOString().slice(0,10), time_from:'20:00', time_to:'22:00', guests_count:2, guest_name:'Мария',guest_phone:'+79990000003', source:'web' },
    { id: 'r_s1', table_id: 'T2', guest_id: 'u_guest', status: 'completed', date: '2026-06-01', time_from: '19:00', time_to: '21:00', guests_count: 2, guest_name: 'Гость Тестовый', source: 'web' },
    { id: 'r_s2', table_id: 'T3', guest_id: 'u_guest', status: 'completed', date: '2026-06-08', time_from: '20:00', time_to: '22:00', guests_count: 3, guest_name: 'Гость Тестовый', source: 'telegram_bot' },
    { id: 'r_s3', table_id: 'T2', guest_id: 'u_guest', status: 'completed', date: '2026-06-15', time_from: '19:30', time_to: '21:30', guests_count: 2, guest_name: 'Гость Тестовый', source: 'web' },
    { id: 'r_s4', table_id: 'T5', guest_id: 'u_guest', status: 'confirmed', date: '2026-07-20', time_from: '19:00', time_to: '21:00', guests_count: 2, guest_name: 'Гость Тестовый', source: 'web', deposit_price: 1000, deposit_status: 'pending' },
    { id: 'r_s5', table_id: 'T6', guest_id: 'u_guest', status: 'no_show',   date: '2026-05-20', time_from: '19:00', time_to: '21:00', guests_count: 2, guest_name: 'Гость Тестовый', source: 'phone_manual' },
    { id: 'r_s6', table_id: 'T4', guest_id: 'u_maria', status: 'completed', date: '2026-06-20', time_from: '21:00', time_to: '23:00', guests_count: 2, guest_name: 'Мария', source: 'telegram_bot' },
  ],
  // Бармены — для проверки секции «Бармены» v2; тексты = боевые (team_update.sql)
  team_members: [
    { id: 'tm_s1', name: 'Шамусар', role: 'Старший бартендер', spec: 'Более 20 лет за стойкой', bio: 'Бар-менеджер Cat’s Pajamas и один из самых опытных барменов Самары — за стойкой больше двадцати лет. В профессию попал в Германии: в 2003-м пришёл в штутгартский бар помощником бармена — полгода учился, прежде чем ему доверили налить даже пиво. Дальше были отель в Измире, паб в Ташкенте, подвальный спикизи и тики-бар, свои сиропы и коктейли в бутылках. Момент озарения случился уже за стойкой: «я понял, для чего я стою за стойкой — за этой стойкой я обрёл себя».', quote: 'Пейте быстро, пока коктейль смеётся над вами!', quote_source: 'Гарри Крэддок, «The Savoy Cocktail Book»', photo_url: '/uploads/team/shamusar.jpg', sort_order: 0, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'tm_s2', name: 'Александр', role: 'Винный эксперт', spec: 'Вино, аперитивы и дижестивы', bio: 'Человек, который отвечает в баре за всё, что налито из бутылки с пробкой. Подберёт вино под настроение, а не под этикетку, объяснит, чем вермут отличается от хереса и почему дижестив — лучшая точка в конце вечера. Не знаете, с чего начать винную страницу нашей карты — просто спросите Александра.', quote: 'Вино. Одна из самых цивилизованных вещей на свете.', quote_source: 'Эрнест Хемингуэй, «Смерть после полудня»', photo_url: '/uploads/team/aleksey.jpg', photo_work_url: '/uploads/team/aleksey_work.jpg', sort_order: 1, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'tm_s3', name: 'Владислав', role: 'Бармен', spec: 'Классика и авторские рецептуры', bio: 'Хранитель классики: его Негрони и Олд Фэшн собраны по канону, без самодеятельности. Именно из уважения к классике рождаются его собственные твисты — когда знаешь правила, можно красиво их нарушать. Попросите сделать «как положено» — и поймёте, зачем эти коктейли пережили сто лет.', quote: 'Один мартини в самый раз, два слишком много, а три недостаточно.', quote_source: 'Джеймс Тёрбер', photo_url: '/uploads/team/vladislav.jpg', photo_work_url: '/uploads/team/vladislav_work.jpg', photo_fun_url: '/uploads/team/vladislav_fun.jpg', sort_order: 2, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'tm_s4', name: 'Денис', role: 'Бармен', spec: 'Тропические и фруктовые коктейли', bio: 'Отвечает за солнечную сторону карты: ананас, маракуйя, кокос и всё, что напоминает об отпуске. Верит, что тики-коктейль — это маленький отпуск минут на пятнадцать, и собирает его так, чтобы за окном перестала существовать зима. Если вечер нужно развернуть на сто восемьдесят градусов — вам к Денису.', quote: 'Ничто так не успокаивает дух, как ром и истинная вера.', quote_source: 'Джордж Байрон, «Дон Жуан»', photo_url: '/uploads/team/denis.jpg', photo_work_url: '/uploads/team/denis_work.jpg', sort_order: 3, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'tm_s5', name: 'Дмитрий', role: 'Бармен', spec: 'Авторские рецептуры', bio: 'Экспериментатор бара: пока другие полируют классику, он придумывает то, чего в книгах ещё нет. Настойки, необычные сиропы и сочетания, которые на бумаге выглядят спорно, а в бокале — убедительно. Почти каждый новый пункт в карте авторских — его рук дело.', quote: 'Всё вокруг меняется, это закон жизни.', quote_source: 'Форрест Бондурант, «Самый пьяный округ в мире»', photo_url: '/uploads/team/dmitriy.jpg', photo_work_url: '/uploads/team/dmitriy_work.jpg', photo_fun_url: '/uploads/team/dmitriy_fun.jpg', sort_order: 4, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'tm_s6', name: 'Егор', role: 'Бармен', spec: 'Джин и виски-коктейли', bio: 'Проводник по крепкой части карты: от можжевелового джина до торфяного виски. Любит рассказывать, чем Айла отличается от Спейсайда, но умеет и просто молча налить правильный дрэм. Если вы «не пьёте виски» — дайте ему один шанс вас переубедить.', quote: '«Белая Молния» входит, как нож, острым концом вперёд.', quote_source: 'Джек Бондурант, «Самый пьяный округ в мире»', photo_url: '/uploads/team/egor.jpg', photo_work_url: '/uploads/team/egor_work.jpg', photo_fun_url: '/uploads/team/egor_fun.jpg', sort_order: 5, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'tm_s7', name: 'Леля', role: 'Бармен', spec: '', bio: '', quote: '', quote_source: '', photo_url: '/uploads/team/lelya.jpg', photo_work_url: '/uploads/team/lelya_work.jpg', photo_fun_url: '/uploads/team/lelya_fun.jpg', sort_order: 6, active: true, created_at: '2026-08-27T12:00:00Z', updated_at: '2026-08-27T12:00:00Z' },
  ],
  // События для витрины «Афиши». Здесь только ГРЯДУЩИЕ и намеренно выдуманные —
  // на них проверяется вкладка «Грядущие». Прошедшие события настоящие и
  // заливаются отдельно из канала: node devtools/seed_channel_events.mjs.
  events: [
    // Грядущие — чтобы на стенде работали обе вкладки переключателя.
    { id: 'ev_next1', title: 'Квартет Дмитриева', event_date: '2026-09-05', time: '21:00', description: 'Саксофон, контрабас, рояль и барабаны.\n\nВход свободный, столики бронируются заранее.', image_url: '/uploads/team/aleksey.jpg', image_urls: ['/uploads/team/aleksey.jpg', '/uploads/team/vladislav.jpg'], channel_post_url: 'https://t.me/catspajajam/120' },
    { id: 'ev_next2', title: 'Вечер винила', event_date: '2026-09-12', time: '20:00', description: 'Слушаем редкие пластинки джаза 50-х под бокал вермута.', image_url: '/uploads/team/shamusar.jpg', image_urls: ['/uploads/team/shamusar.jpg'] },
    { id: 'ev_next3', title: 'Джем открытой сцены', event_date: '2026-09-19', time: '22:00', description: 'Приходи со своим инструментом.', image_url: '/uploads/team/denis.jpg', image_urls: ['/uploads/team/denis.jpg', '/uploads/team/egor.jpg', '/uploads/team/dmitriy.jpg'] },
  ],
  // Отзывы гостей — для правой колонки «Легенды» (виджет «Гости говорят»).
  reviews: [
    ['Лиза К.', 'Мы зашли на полчаса переждать ливень. К тому моменту, когда вспомнили про дождь, даже лужи высохли. Кажется, это лучшая характеристика вечера.'],
    ['Макс','Всё ништяк'],
    ['Арина Воронцова','В Самаре я была проездом. Весь день гуляла вдоль Волги, замёрзла и почти решила вернуться в гостиницу, но друг прислал точку на карте. «Сразу узнаешь дверь», — написал он. Конечно, дверь я прошла два раза.\n\nВнутри играла та самая пластинка, которую папа ставил по воскресеньям. Я села за стойку и спросила, что это за запись. Бармен ушёл на минуту, вернулся с обложкой и написал на салфетке названия ещё трёх альбомов. За соседним столиком спорили, где в городе самые красивые рассветы, и в итоге составили мне маршрут на утро.\n\nВ пять утра я уже шла по пустой набережной в наушниках. Из всей поездки у меня осталось ровно две фотографии и эта салфетка. Она до сих пор лежит в обложке паспорта. Спасибо за маленькую историю, которую так приятно рассказывать друзьям.'],
    ['Дима','За стойкой можно сидеть одному и совершенно не чувствовать себя одиноко.'],
    ['Катя и Саша','Было шумно у входа, пересели в угол и отлично провели вечер. Спасибо, что помогли найти место потише.',4],
    ['Лев','Кто составлял плейлист? Я бы с вами дружил.'],
    ['Вера','Тёплый свет. Тихий разговор. За окном уже снег.\nХочу ещё один такой четверг.'],
    ['Роман','Пришлось подождать минут двадцать. Зато сразу предупредили, сколько ждать.',3],
    ['Соня','Мур!'],
    ['Михаил Александрович','Случайно встретились с однокурсником спустя десять лет. Сели в девять, а вспомнили про время только когда нам предложили вызвать такси.']
  ].map(([author,text,rating=5],i)=>({id:'rv_demo_'+i,author,text,rating,review_date:'2026-11-'+(29-i),source:'manual',active:true})),
  // Упоминания в изданиях. ВНИМАНИЕ: это выдуманные заглушки для локального стенда,
  // названия изданий намеренно несуществующие — настоящие цитаты вносит
  // владелец через админку (вкладка «Издания»), придумывать их нельзя.
  press_mentions: [
    { id: 'pm_s1', excerpt: 'Заглушка для локального стенда: здесь будет реальная выдержка из статьи.', source_name: 'Тестовое издание', source_url: 'https://example.com/article-1', published_at: '2026-06-18', active: false },
    { id: 'pm_s2', excerpt: 'Вторая заглушка — проверяем, как ложится вторая цитата и ссылка под ней.', source_name: 'Стенд-медиа', source_url: 'https://example.com/article-2', published_at: '2026-04-05', active: false },
  ],
  // Пара коктейлей — чтобы карусель «Напитков» на лендинге была не пустой
  cocktails: [
    { id: 'ck_s1', name: 'Clover Club Special', category: 'signature', ingredients: 'джин, малина, лайм, белок', story: 'Фирменный твист на классику 1900-х.', taste: 'ягодный, шелковистый', price: '750 ₽', image_url: '', sort_order: 0, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
    { id: 'ck_s2', name: 'Negroni', category: 'classics', ingredients: 'джин, красный вермут, биттер', story: 'Классика из Флоренции, 1919 год.', taste: 'горько-сладкий', price: '650 ₽', image_url: '', sort_order: 1, active: true, created_at: '2026-06-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z' },
  ],
});
globalThis.__sandboxDb = db;

await startPgrestMock(db, 54321);
console.log('[sandbox] mock PostgREST on 127.0.0.1:54321');

// Относительные импорты — файл живёт в devtools/, проект на уровень выше.
await import('../server.js');

const { issueToken } = await import('../api/_lib/session.js');
console.log('[sandbox] admin token:', issueToken('u_admin'));
console.log('[sandbox] guest token:', issueToken('u_guest'));
console.log('[sandbox] пример: curl -H "Authorization: Bearer <admin token>" http://127.0.0.1:3001/api/reservations');

'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
// меняем разметку только если она правда изменилась: так не перезапускаются CSS-анимации
const setHTML = (el, html) => { if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ls = {
  get(k, d) { try { const v = localStorage.getItem('kk_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kk_' + k, JSON.stringify(v)); } catch {} },
};

const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M10.6 6.1A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.6 3.3M6.6 6.9C4 8.6 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4.4-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>',
  chev: '<svg viewBox="0 0 24 24" class="chev"><path d="m6 9 6 6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  heart: '<svg viewBox="0 0 24 24" class="heart"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z"/></svg>',
};

// ---------- палитра ----------
const PALS = ['ulya', 'night', 'mono', 'ember'];
function applyPalette(p) {
  if (!PALS.includes(p)) p = 'ulya';
  document.documentElement.dataset.pal = p;
  ls.set('pal', p);
  window.setBackdropColors?.();
  wheel?.readColors();
  demo?.readColors();
  $$('#pals button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
}

let wheel = null, demo = null;
// фирменная палитра — для всех, кто палитру сам не выбирал (прошлое значение по умолчанию «Ночь» тоже переезжает)
applyPalette(ls.get('palPicked', false) ? ls.get('pal', 'ulya') : 'ulya');

// ---------- появление: заголовки из маски, блоки из размытия ----------
document.documentElement.classList.add('js');
function revealCheck() {
  const lim = innerHeight * .94;
  $$('.mk:not(.is-in), .bu:not(.is-in)').forEach(el => {
    if (!el.offsetParent || el.getBoundingClientRect().top > lim) return;
    const sib = [...el.parentElement.children].filter(x => x.matches('.mk, .bu'));
    const delay = Math.max(0, sib.indexOf(el)) * (el.classList.contains('mk') ? 110 : 90);
    (el.classList.contains('mk') ? el.firstElementChild : el).style.transitionDelay = delay + 'ms';
    el.classList.add('is-in');
  });
}
addEventListener('scroll', revealCheck, { passive: true });
addEventListener('resize', revealCheck);

// ---------- утилиты ----------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}
function toast(text, bad = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('leaving'), 2600);
  setTimeout(() => el.remove(), 2850);
}
// плавно показать или спрятать (style.css .fx): появление — CSS-анимация при снятии hidden; исчезновение доигрывает
// .leaving и только потом ставит hidden. Тот же вызов с тем же состоянием ничего не делает — можно звать на каждой отрисовке
const FX_OUT = 140;
function vis(el, on) {
  if (!el) return;
  if (on) {
    if (el._fx) { clearTimeout(el._fx); el._fx = 0; el.classList.remove('leaving'); }
    el.hidden = false;
    return;
  }
  if (el.hidden || el._fx) return;
  el.classList.add('leaving');
  el._fx = setTimeout(() => { el._fx = 0; el.classList.remove('leaving'); el.hidden = true; }, FX_OUT);
}
// Окна: показываем элемент, на следующем кадре включаем переход; при закрытии ждём конец перехода.
const modalEl = m => (typeof m === 'string' ? $(m) : m);
// Открытая модалка забирает фокус: остальная страница становится inert, после закрытия фокус возвращается.
const modalStack = [];
function syncInert() {
  const top = modalStack[modalStack.length - 1];
  for (const el of document.body.children) {
    if (el.tagName === 'SCRIPT' || el.classList.contains('toast-wrap') || el.id === 'toasts') continue;
    el.inert = Boolean(top) && el !== top;
  }
}
function openModal(m) {
  const el = modalEl(m);
  clearTimeout(el._t);
  if (!modalStack.includes(el)) { el._ret = document.activeElement; modalStack.push(el); }
  if (!el.hasAttribute('role')) { el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); }
  el.hidden = false;
  syncInert();
  requestAnimationFrame(() => { if (!el.contains(document.activeElement)) { const c = el.querySelector('.modal-card') || el; c.tabIndex = -1; c.focus({ preventScroll: true }); } });
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('open')));
}
function closeModal(m) {
  const el = modalEl(m);
  if (!el || el.hidden) return;
  if (el._beforeClose && el._beforeClose() === false) return;
  el.classList.remove('open');
  const k = modalStack.indexOf(el);
  if (k >= 0) modalStack.splice(k, 1);
  syncInert();
  if (el._ret?.isConnected) el._ret.focus({ preventScroll: true });
  clearTimeout(el._t);
  el._t = setTimeout(() => {
    el.hidden = true;
    if (el.id === 'trailerModal') $('#trailerFrame').innerHTML = '';
    if (el.id === 'watchModal') $('#watchFrame').innerHTML = '';
    if (el.id === 'winModal') el.querySelector('.win-trailer')?.remove(); // трейлер фоном не играет в закрытом окне
  }, 300);
}
function openTrailer(key) {
  // youtube.com, а не youtube-nocookie: так плеер видит вход в YouTube и реже требует подтвердить, что вы не бот
  const k = encodeURIComponent(key);
  $('#trailerFrame').innerHTML = `<iframe src="https://www.youtube.com/embed/${k}?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  $('#trailerLink').href = `https://www.youtube.com/watch?v=${k}`;
  openModal('#trailerModal');
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-trailer]');
  if (t) { e.stopPropagation(); openTrailer(t.dataset.trailer); }
}, true);
const fmtRuntime = m => (m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`);
// Кинопоиск: страница фильма, если он там найден, иначе поиск по названию и году
const kpUrl = f => {
  const id = f.kpId || (f.source === 'kinopoisk' ? f.sourceId : '');
  return id ? `https://www.kinopoisk.ru/film/${encodeURIComponent(id)}/` : `https://www.kinopoisk.ru/index.php?kp_query=${encodeURIComponent(f.title + (f.year ? ' ' + f.year : ''))}`;
};
const kpBtn = f => {
  if (f.source === 'youtube') return ''; // ролика на Кинопоиске нет
  const id = f.kpId || (f.source === 'kinopoisk' ? f.sourceId : '');
  return `<a class="btn btn-ghost" href="${kpUrl(f)}" target="_blank" rel="noopener">${id ? 'На Кинопоиске' : 'Найти на Кинопоиске'}</a>`;
};
// Kodik: плеер открывается в окне поверх сайта
const watchBtn = f => `<button class="btn btn-ghost" data-watch="${esc(f.id)}"><svg viewBox="0 0 24 24"><path d="M3.5 5.5h17v11h-17zM8.5 20.5h7"/><path d="M11 9.5v3.5l3-1.75z" fill="currentColor"/></svg>Смотреть</button>`;
const trailerBtn = f => (f.trailer ? `<button class="btn btn-ghost" data-trailer="${esc(f.trailer)}"><svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>Трейлер</button>` : '');
const anyModalOpen = () => $$('.modal:not([hidden])').length > 0;
function messageModal(html) {
  document.body.insertAdjacentHTML('beforeend', `<div class="modal" data-fixed><div class="modal-card small-card">${html}</div></div>`);
  openModal(document.body.lastElementChild);
}
document.addEventListener('click', e => {
  const m = e.target.closest('.modal');
  if (m && (e.target === m || e.target.closest('[data-close]')) && m.id !== 'nameModal' && !m.hasAttribute('data-fixed')) closeModal(m);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  // только верхнее окно: из карточки фильма открыли трейлер — Escape закрывает трейлер, карточка остаётся
  const top = modalStack[modalStack.length - 1];
  if (top && top.id !== 'nameModal' && !top.hasAttribute('data-fixed')) closeModal(top);
});

// Индикатор в переключателях подстраивается под ширину выбранной кнопки.
function placeSeg(seg) {
  const on = seg.querySelector('button.on');
  const ind = seg.querySelector('.seg-ind, .tabs-ind');
  if (!on || !ind || !on.offsetWidth) return;
  ind.style.width = on.offsetWidth + 'px';
  ind.style.transform = `translateX(${on.offsetLeft - 4}px)`;
}
addEventListener('resize', () => $$('.seg, .tabs').forEach(placeSeg));
// переключатель в скрытом блоке не измерить: ставим индикатор, когда блок показали
if (window.ResizeObserver) {
  const segRO = new ResizeObserver(es => es.forEach(e => placeSeg(e.target)));
  $$('.seg, .tabs').forEach(s => segRO.observe(s));
}
document.fonts?.ready.then(() => $$('.seg, .tabs').forEach(placeSeg));

// Аккаунт: Discord, если настроен на сервере, иначе гость.
const account = { user: null, discord: false };
const accountReady = api('/me').then(r => Object.assign(account, r)).catch(() => {});

// ---------- что нового: CHANGELOG.md, новые пункты показываются при заходе ----------
// запись — «## ГГГГ-ММ-ДД» или «## ГГГГ-ММ-ДД.2», пункты — строки «- …»
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const newsKey = id => { const m = String(id).match(/^(\d{4}-\d{2}-\d{2})(?:\.(\d+))?/); return m ? `${m[1]}.${String(m[2] || 1).padStart(3, '0')}` : ''; };
let newsCache = null;
async function loadNews() {
  if (newsCache) return newsCache;
  const text = await (await fetch('/changelog.md', { cache: 'no-cache' })).text();
  newsCache = text.split(/^## /m).slice(1).map(part => {
    const [head, ...lines] = part.split(/\r?\n/);
    return { id: head.trim(), items: lines.filter(l => /^\s*[-*] /.test(l)).map(l => l.replace(/^\s*[-*] /, '').trim()) };
  }).filter(e => newsKey(e.id) && e.items.length);
  return newsCache;
}
function showNews(entries, title) {
  // записи одного дня — одним блоком
  const days = [];
  for (const e of entries) {
    const day = e.id.slice(0, 10);
    if (days.at(-1)?.day === day) days.at(-1).items.push(...e.items);
    else days.push({ day, items: [...e.items] });
  }
  const fmt = d => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ''}`; };
  $('#newsTitle').textContent = title;
  $('#newsBody').innerHTML = days.map(d => `<section class="news-day"><h3>${fmt(d.day)}</h3><ul>${d.items.map(i => `<li>${esc(i).replace(/«([^»]+)»/g, '<b>«$1»</b>')}</li>`).join('')}</ul></section>`).join('');
  openModal('#newsModal');
}
(async () => {
  let entries;
  try { entries = await loadNews(); } catch { return; }
  if (!entries.length) return;
  const latest = newsKey(entries[0].id);
  const seen = ls.get('newsSeen', null);
  let fresh;
  if (seen === null) {
    // заходил до появления списка — покажем последний день; совсем новым людям ничего не показываем
    const returning = ls.get('rooms', []).length > 0 || Boolean(ls.get('name', ''));
    fresh = returning ? entries.filter(e => e.id.slice(0, 10) === entries[0].id.slice(0, 10)) : [];
  } else fresh = entries.filter(e => newsKey(e.id) > seen);
  if (!fresh.length) { ls.set('newsSeen', latest); return; }
  // не перебиваем другие окна (например, ввод имени) и прокрут с серией: ждём, пока окна закроются и колесо встанет
  const show = () => {
    if (anyModalOpen() || document.body.classList.contains('cine') || document.body.dataset.stage) return setTimeout(show, 1500);
    showNews(fresh, 'Что нового');
    ls.set('newsSeen', latest);
  };
  setTimeout(show, 900);
})();
const loginUrl = () => `/auth/discord?back=${encodeURIComponent(location.pathname)}`;
async function logout() {
  await fetch('/auth/logout', { method: 'POST' }).catch(() => {});
  location.reload();
}
if (new URLSearchParams(location.search).has('login_error')) {
  const why = new URLSearchParams(location.search).get('login_error');
  history.replaceState(null, '', location.pathname);
  setTimeout(() => toast(why === 'cancel' ? 'Вход через Discord отменён' : 'Не удалось войти через Discord', why !== 'cancel'), 300);
}
function hue(s) { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 360; return h; }
// Постеры и аватарки идут через свой домен: у части людей в России image.tmdb.org и cdn.discordapp.com не открываются.
const pimg = u => (/^https:\/\//.test(u || '') ? '/img?u=' + encodeURIComponent(u) : (u || ''));
function posterStyle(f) { return f.poster ? `background-image:url('${esc(pimg(f.poster))}')` : `--c:hsl(${hue(f.title)} 35% 24%)`; }
// Картинка не загрузилась (сеть или сервер моргнули): ещё три попытки мимо кеша, с паузой побольше.
// Без этого битая картинка оставалась навсегда: setHTML не пересоздаёт разметку, пока она не изменилась
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.getAttribute('src')) return;
  const n = Number(img.dataset.retry || 0);
  if (n >= 3) { img.classList.add('img-lost'); return; } // аватарка остаётся цветным кружком, без значка битой картинки
  img.dataset.retry = String(n + 1);
  const base = img.src.replace(/[?&]r=\d+$/, '');
  setTimeout(() => { if (img.isConnected) img.src = `${base}${base.includes('?') ? '&' : '?'}r=${n + 1}`; }, 1500 * 3 ** n);
}, true);
function initial(t) { return esc((t || '?').trim()[0]?.toUpperCase() || '?'); }
function timeAgo(ts) {
  const d = new Date(ts);
  const today = new Date();
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === today.toDateString() ? `сегодня, ${hm}` : `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}, ${hm}`;
}

// ---------- маршрутизация ----------
const roomMatch = location.pathname.match(/^\/r\/([A-Za-z0-9]+)/);
if (roomMatch) initRoom(roomMatch[1]); else initHome();

// ================= Главная =================
function initHome() {
  $('#home').hidden = false;
  demo = new Wheel($('#demoWheel'), { idleSpeed: 0.03 });
  demo.setItems(['Интерстеллар', 'Субмарина', 'Джанго освобождённый', 'Нечто', 'Сумерки', 'Чёрный лебедь', 'Пираты Карибского моря', 'Зелёная книга', 'Реквием по мечте', 'Револьвер']
    .map((t, i) => ({ id: 'd' + i, title: t, weight: 1 + (i % 3) })), { snap: true });

  function renderRecent() {
    const recent = ls.get('rooms', []);
    $('#recent').hidden = !recent.length;
    $('#recentList').innerHTML = recent.slice(0, 9).map(r => `<div class="item"><a href="/r/${esc(r.id)}"><b>${esc(r.name)}</b><span>${timeAgo(r.at)}</span></a><button class="forget" data-forget="${esc(r.id)}" title="Убрать из списка">${ICON.x}</button></div>`).join('');
  }
  renderRecent();
  $('#recentList').addEventListener('click', e => {
    const b = e.target.closest('[data-forget]');
    if (!b) return;
    ls.set('rooms', ls.get('rooms', []).filter(r => r.id !== b.dataset.forget));
    renderRecent();
  });
  requestAnimationFrame(revealCheck); setTimeout(revealCheck, 80);

  accountReady.then(() => {
    const box = $('#homeAcct');
    if (account.user) box.innerHTML = `<span class="user-chip"><img src="${esc(pimg(account.user.avatar))}" alt="">${esc(account.user.name)}</span><button class="ghost sm" id="homeLogout">Выйти</button>`;
    else if (account.discord) box.innerHTML = `<a class="btn btn-discord" href="${loginUrl()}"><svg class="dc"><use href="#discord"/></svg>Войти через Discord</a>`;
    $('#homeLogout')?.addEventListener('click', logout);
  });

  $('#createForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.submitter; btn.classList.add('busy'); btn.disabled = true;
    try {
      let cid = ls.get('cid', '');
      if (!cid) { cid = Math.random().toString(36).slice(2, 12); ls.set('cid', cid); }
      const { id } = await api('/rooms', { method: 'POST', body: { name: $('#roomName').value, cid } });
      location.href = '/r/' + id;
    } catch (err) { toast(err.message, true); btn.classList.remove('busy'); btn.disabled = false; }
  });
}

// ================= Комната =================
function initRoom(roomId) {
  $('#room').hidden = false;
  const me = { name: ls.get('name', ''), cid: ls.get('cid', '') };
  if (!me.cid) { me.cid = Math.random().toString(36).slice(2, 12); ls.set('cid', me.cid); }

  let state = null;
  let spinningSid = null;
  let doneSid = null; // последний доведённый до конца прокрут
  const TICK_FRAMES = [{ transform: 'translateX(-50%)' }, { transform: 'translateX(-50%) rotate(-14deg)', offset: 0.4 }, { transform: 'translateX(-50%)' }];
  let curSpin = null; // прокрут, который сейчас крутится у нас (сообщение о нём бывает раньше состояния)
  let serverOffset = 0;
  let es = null;
  let provider = 'none';
  // серия «до победителя» по умолчанию включена: на выбывании колесо само крутит до финала
  // дуэль убрана: кто выбирал её последней, тот попадает в обычный режим
  const settings = { mode: ls.get('mode', 'normal') === 'elimination' ? 'elimination' : 'normal', duration: ls.get('dur', 12), auto: ls.get('auto', true), sound: ls.get('sound', true), showOut: ls.get('showOut', false), flyChat: ls.get('flyChat', true), lite: ls.get('lite', false), filmAccent: ls.get('filmAccent', false), music: ls.get('music', false), delay: 0 };
  let people = [];
  let countdown = null; // секунд до старта, пока идёт отсчёт
  let countdownTimer = null;

  // ---- звук щелчка ----
  function tick() {
    // перезапуск анимации через WAAPI: снять и вернуть класс значило бы читать раскладку (offsetWidth) на каждом секторе
    const p = $('#pointer');
    if (!reduceMotion) p.animate(TICK_FRAMES, { duration: 140, easing: 'ease-out', });
    if (settings.sound) Sfx.tick();
  }

  // Лёгкий режим — личная настройка: эффекты ников и рамок стоят статичным кадром, пыль вокруг колеса дешевле (style.css fx-lite).
  // Сам сайт его не включает, а один раз предлагает, если колесо заметило, что устройство не тянет (решение владельца).
  // ?fx=lite / ?fx=full в адресе — принудительно, для проверки
  const fxForce = new URLSearchParams(location.search).get('fx');
  const applyLite = () => document.documentElement.classList.toggle('fx-lite', fxForce ? fxForce === 'lite' : settings.lite);
  applyLite();
  function suggestLite() {
    if (settings.lite || fxForce || ls.get('liteHinted', false)) return;
    ls.set('liteHinted', true); // один раз на браузер: дальше — в настройках
    const el = document.createElement('div');
    el.className = 'toast lite-hint';
    el.innerHTML = '<span>Похоже, компьютеру тяжело с эффектами. Если подтормаживает, включите лёгкий режим: ники и рамки перестанут анимироваться.</span><span class="lh-btns"><button type="button" class="btn btn-primary" data-lite-yes>Включить</button><button type="button" class="btn btn-ghost" data-lite-no>Не надо</button></span>';
    const close = () => { el.style.transition = 'opacity .3s'; el.style.opacity = 0; setTimeout(() => el.remove(), 320); };
    el.addEventListener('click', e => {
      if (e.target.closest('[data-lite-yes]')) { setLite(true); toast('Лёгкий режим включён. Выключить — в настройках'); close(); }
      else if (e.target.closest('[data-lite-no]')) close();
    });
    $('#toasts').append(el);
    setTimeout(close, 15000);
  }
  let hotEls = []; // строка списка и карточка полки, подсвеченные как «под стрелкой»
  function setLite(on) { settings.lite = on; ls.set('lite', on); $('#liteOn').checked = on; applyLite(); }
  wheel = new Wheel($('#wheel'), {
    hubButton: true,
    onTick: tick,
    onSlow: suggestLite,
    onCurrent: it => {
      const slow = !wheel.anim || wheel.speed < 1.2;
      // на быстром ходу год с жанрами и «Добавил(а)» не прочитать: строки спрятаны и не пересобираются на каждом секторе
      $('#now').classList.toggle('fast', !slow);
      if (!outShown) { setCurrent(it ? it.title : ' '); if (slow) updateNow(it); }
      // строка фильма под стрелкой: подсветка переходит с прошлой на новую, без перебора всего списка
      // подсвеченные запоминаем: снимать с них дешевле, чем искать по всему документу на каждой смене сектора.
      // Если список с тех пор пересобрали, запомненные уже не в документе — тогда один раз ищем, как раньше
      if (hotEls.every(el => el.isConnected)) hotEls.forEach(el => el.classList.remove('hot', 'on'));
      else $$('.film.hot, #shelf .sh-card.on').forEach(el => el.classList.remove('hot', 'on'));
      hotEls = [];
      if (it) {
        const row = $(`.film[data-id="${CSS.escape(it.id)}"]`), card = $(`#shelf .sh-card[data-id="${CSS.escape(it.id)}"]`);
        if (row) { row.classList.add('hot'); hotEls.push(row); }
        if (card) { card.classList.add('on'); hotEls.push(card); }
      }
      // стрелка светится цветом автора фильма под ней (style.css .pointer)
      if (it?.color) $('#pointer').style.setProperty('--pg', it.color); else $('#pointer').style.removeProperty('--pg');
      // фон и акцент интерфейса перекрашиваются под фильм у стрелки, когда колесо уже медленное: на быстром ходу смена мельтешила бы.
      // Свет вокруг колеса и подсветка сектора следуют за стрелкой всегда — на скорости цвета смешиваются в переливы
      paintFilm(it, slow);
      if (slow) setAmbient(it);
    },
  });

  // ---- «под стрелкой»: год, длительность, жанры и кто добавил ----
  let nowId = null;
  function renderNowPills(f) {
    const active = activeFilms(), W = chanceWeights(active);
    const total = active.reduce((a, x) => a + (W.get(x.id) || 0), 0);
    const ch = total ? (W.get(f.id) || 0) / total : 0;
    if (!ch) { setHTML($('#nowPills'), ''); return; }
    const pct = (ch * 100).toFixed(ch < 0.1 ? 1 : 0).replace('.', ',');
    const open = !state.spin && !state.elimActive && !state.series && account.user;
    const k = odds(W, total, f.id);
    setHTML($('#nowPills'), `<span class="now-pill">Шанс ${pct}%</span>${open && k ? `<button type="button" class="now-pill bet" data-now-bet="${esc(f.id)}">${Coins.ICON}Ставка ${fmtOdds(k)}</button>` : ''}`);
  }
  $('#nowPills').addEventListener('click', e => { const b = e.target.closest('[data-now-bet]'); if (b) showDetail(state.films.find(f => f.id === b.dataset.nowBet)); });
  function updateNow(it) {
    const f = it && state ? state.films.find(x => x.id === it.id) : null;
    if (!f) { nowId = null; setHTML($('#nowBy'), ''); setHTML($('#nowPills'), ''); $('#nowMeta').textContent = ''; return; }
    $('#nowMeta').textContent = [f.year, f.runtime && fmtRuntime(f.runtime), (f.genres || []).slice(0, 2).join(', ')].filter(Boolean).join(', ');
    // без аватарки: цветное кольцо рамки выпирало за левый край текста и спорило с названием
    const pid = personOf(f), name = f.addedBy || 'Без имени', nv = (f.votes || []).length;
    renderNowPills(f);
    setHTML($('#nowBy'), `Добавил(а) <button class="person" data-person="${esc(pid)}" data-name="${esc(name)}">${esc(name)}</button>${nv ? `, ${nv} ${plural(nv, 'голос', 'голоса', 'голосов')}` : ''}`);
    // сменился фильм, а колесо медленное или стоит: строки под названием выезжают шторкой по очереди, как текстовые блоки у Notturno
    if (f.id === nowId) return;
    nowId = f.id;
    if (!reduceMotion && (!wheel.anim || wheel.speed < 1.2)) {
      [$('#nowMeta'), $('#nowBy')].forEach((el, i) => el.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 520, delay: 60 + i * 70, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards' }));
    }
  }

  // ---- полка (style.css .shelf, по мотивам ряда банок CIRO): с топ-5 до финала оставшиеся фильмы стоят маленькими
  // карточками в ряд, каждая под своим наклоном; карточка фильма под стрелкой приподнята, выпрямлена и в цвете.
  // Выбывший выпадает из ряда, остальные пружиной смыкаются (FLIP); при первом показе карточки поднимаются по одной ----
  function renderShelf(list) {
    const box = $('#shelf'), ids = list.map(f => f.id).join(',');
    if (box.dataset.ids === ids) return;
    box.dataset.ids = ids;
    $('#nowLeft').classList.toggle('has-shelf', list.length > 0);
    const keep = new Set(list.map(f => f.id)), cards = [...box.children], anim = !reduceMotion && Boolean(box.offsetParent);
    const before = new Map(cards.map(c => [c.dataset.id, c.getBoundingClientRect()]));
    const br = box.getBoundingClientRect();
    for (const c of cards) {
      if (keep.has(c.dataset.id) || c.classList.contains('drop')) continue;
      if (!anim || !list.length) { c.remove(); continue; }
      // выбывший вынимается из ряда на своём месте и падает, кувыркаясь
      const r = before.get(c.dataset.id);
      Object.assign(c.style, { position: 'absolute', left: `${r.left - br.left}px`, top: `${r.top - br.top}px` });
      c.classList.add('drop');
      c.animate([{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: '0 90px', rotate: `${hue(c.dataset.id) % 2 ? 28 : -28}deg`, opacity: 0 }],
        { duration: 700, easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' }).onfinish = () => c.remove();
    }
    const have = new Set(cards.map(c => c.dataset.id));
    list.forEach((f, i) => {
      if (have.has(f.id)) return;
      box.insertAdjacentHTML('beforeend', `<span class="sh-card" data-id="${esc(f.id)}" style="${posterStyle(f)};--rz:${(hue(f.title) % 13) - 6}deg" title="${esc(f.title)}">${f.poster ? '' : initial(f.title)}</span>`);
      if (anim) box.lastElementChild.animate([{ opacity: 0, translate: '0 24px', filter: 'blur(8px)' }, { opacity: 1, translate: '0 0', filter: 'blur(0)' }],
        { duration: 700, delay: i * 70, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' });
    });
    if (anim) for (const c of box.children) {
      const r0 = before.get(c.dataset.id);
      if (!r0 || c.classList.contains('drop')) continue;
      const dx = r0.left - c.getBoundingClientRect().left;
      if (Math.abs(dx) > 0.5) c.animate([{ translate: `${dx.toFixed(1)}px 0` }, { translate: '0 0' }], { duration: 650, easing: 'cubic-bezier(.34, 1.4, .64, 1)' });
    }
    if (wheel.curId) box.querySelector(`.sh-card[data-id="${CSS.escape(wheel.curId)}"]`)?.classList.add('on');
  }

  // ---- фон комнаты: размытый постер фильма под стрелкой, два слоя сменяют друг друга плавно ----
  let ambId = null, ambAt = 0, ambTimer = null;
  function setAmbient(it) {
    if (!it || it.id === ambId) return;
    clearTimeout(ambTimer);
    ambTimer = setTimeout(() => {
      ambId = it.id; ambAt = performance.now();
      const [a, b] = $$('#roomBg .amb');
      const next = a.classList.contains('on') ? b : a, cur = next === a ? b : a;
      next.style.backgroundImage = it.poster ? `url("${it.poster}")` : '';
      next.style.setProperty('--h', hue(it.title || ''));
      next.classList.add('on');
      cur.classList.remove('on');
    }, Math.max(60, 500 - (performance.now() - ambAt)));
  }
  // ---- цвет фильма под стрелкой красит комнату (как у CIRO): свет вокруг колеса, подсветка сектора и лампы,
  // а на медленном ходу и акцент интерфейса (style.css body.fc). Колесо, комната и постер — одного тона ----
  let paintId, paintTimer = null, paintAt = 0;
  function paintFilm(it, ui) {
    const id = it?.id ?? null;
    if (id === paintId && !ui) return;
    paintId = id;
    clearTimeout(paintTimer);
    // на быстром ходу сектора сменяются чаще, чем успевает перетечь цвет: красим не чаще раза в 90 мс
    paintTimer = setTimeout(() => {
      paintAt = performance.now();
      (it?.poster ? posterHue(it.poster) : Promise.resolve(it ? hue(it.title || '') : null)).then(h => { if (paintId === id) paintHue(h, ui); });
    }, Math.max(0, 90 - (performance.now() - paintAt)));
  }
  const BRAND_HUE = 231; // Laser Blue #465DFF
  function paintHue(h, ui) {
    // акцент палитры: свет комнаты и колесо — её синим; постер остаётся только фоном
    if (!settings.filmAccent) { document.body.classList.remove('fc'); h = h == null ? null : BRAND_HUE; }
    window.setBackdropTint?.(h);
    wheel.tint = h == null ? null : `hsl(${h} 85% 62%)`;
    if (h != null) $('#roomBg .tug').style.setProperty('--tug', `hsl(${h} 85% 52% / .6)`);
    if (!ui || !settings.filmAccent) return;
    const room = document.body; // на body: окна вне комнаты тоже в цвете фильма
    if (h == null) { room.classList.remove('fc'); return; } // серый постер: акцент темы
    room.style.setProperty('--fa', `hsl(${h} 80% 58%)`);
    room.style.setProperty('--fa-hi', `hsl(${h} 90% 76%)`);
    room.style.setProperty('--fa-glow', `hsl(${h} 85% 55% / .45)`);
    // текст на акценте: на светлом цвете (жёлтый, салатовый) тёмный, на тёмном белый — что контрастнее
    room.style.setProperty('--fa-on', hslLum(h, 0.8, 0.58) > 0.18 ? '#0A0A0F' : '#FFFFFF');
    room.classList.add('fc');
  }
  // относительная яркость цвета hsl (0–1) по WCAG
  function hslLum(h, s, l) {
    const ch = n => { const k = (n + h / 30) % 12, c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * ch(0) + 0.7152 * ch(8) + 0.0722 * ch(4);
  }
  // тон постера: средний оттенок насыщенных пикселей (вектором по кругу оттенков); серый постер — без тона, свет из темы
  const hueCache = new Map();
  function posterHue(url) {
    if (hueCache.has(url)) return Promise.resolve(hueCache.get(url));
    return new Promise(res => {
      // колесо этот постер уже загрузило и раскодировало: берём его картинку, а не грузим заново
      // (новая картинка раскодировалась целиком прямо посреди прокрута — на слабом процессоре ~0,3 с)
      const ready = wheel?.images?.get(url);
      const img = ready?.ok ? ready : new Image();
      const done = h => { hueCache.set(url, h); res(h); };
      const read = () => {
        try {
          const c = document.createElement('canvas');
          c.width = c.height = 16;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(img, 0, 0, 16, 16);
          const d = g.getImageData(0, 0, 16, 16).data;
          let x = 0, y = 0;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i] / 255, gr = d[i + 1] / 255, b = d[i + 2] / 255;
            const mx = Math.max(r, gr, b), ch = mx - Math.min(r, gr, b);
            if (ch < 0.08) continue;
            const h = (mx === r ? ((gr - b) / ch + 6) % 6 : mx === gr ? (b - r) / ch + 2 : (r - gr) / ch + 4) * Math.PI / 3;
            x += Math.cos(h) * ch * mx; y += Math.sin(h) * ch * mx;
          }
          done(Math.hypot(x, y) / 256 > 0.04 ? Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360) : null);
        } catch { done(null); } // картинка с чужого адреса без CORS: холст «грязный», тон не прочитать
      };
      if (img === ready) { read(); return; }
      img.onload = read;
      img.onerror = () => done(null);
      img.src = url;
    });
  }

  // заголовок над колесом: фильм под стрелкой, а сразу после выбывания — зачёркнутое название
  let outShown = false, outTimer = null;
  function setCurrent(text, out = false) {
    const h = $('#current'), el = $('#currentTitle'), wasOut = h.classList.contains('out');
    h.classList.toggle('out', out);
    // зачёркнутое выбывшее ↔ обычное название: CSS-переход цвета и черты (style.css #currentTitle) не должен доигрывать
    // на новом названии — иначе следующий фильм ~0,3 с виден серым и перечёркнутым. Отменяем его только здесь,
    // раз на выбывание: getAnimations() на каждой смене сектора стоил пересчёта стилей всей страницы (roll)
    if (wasOut !== out && el.textContent !== text) el.getAnimations().forEach(a => { if (a instanceof CSSTransition) a.cancel(); });
    roll(el, text, wasOut && !out ? 'drop' : 'up');
  }
  // смена значения: старое уходит вверх и гаснет с размытием, новое поднимается следом (down — счёт вниз, drop — зачёркнутое выбывшее
  // уходит вниз). Одно сменяет другое почти без нахлёста: два чётких названия друг на друге читались как баг.
  // Когда смены идут чаще, чем успевает анимация (быстрый прокрут), текст меняется сразу.
  function roll(el, text, how = 'up') {
    if (el.textContent === text) return;
    const now = performance.now(), dur = Math.min(460, (now - (el._rollAt || 0)) * 0.85);
    el._rollAt = now;
    el.parentNode.querySelectorAll('.roll-old').forEach(n => n.remove());
    // отменяем только свои анимации (roll и landFx кладут их в el._anims): getAnimations() на каждой смене сектора заставлял
    // браузер пересчитать стили всей страницы посреди кадра — на слабом процессоре это полсекунды за прокрут
    (el._anims || []).forEach(a => a.cancel());
    el._anims = [];
    if (reduceMotion || dur < 160 || !el.textContent.trim() || !el.offsetParent) { el.textContent = text; return; }
    const old = el.cloneNode(true);
    old.removeAttribute('id');
    old.classList.add('roll-old');
    old.classList.toggle('was-out', how === 'drop');
    old.setAttribute('aria-hidden', 'true');
    Object.assign(old.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px` });
    el.after(old);
    el.textContent = text;
    const s = how === 'up' ? -1 : 1; // down (счёт вниз) и drop уходят вниз
    old.animate([{ transform: 'none', opacity: 1, filter: 'blur(0)' }, { transform: `translateY(${s * 0.3}em)`, opacity: 0, filter: 'blur(6px)' }],
      { duration: dur * 0.5, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' }).onfinish = () => old.remove();
    el._anims.push(el.animate([{ transform: `translateY(${-s * 0.3}em)`, opacity: 0, filter: 'blur(6px)' }, { transform: 'none', opacity: 1, filter: 'blur(0)' }],
      { duration: dur * 0.75, delay: dur * 0.25, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' }));
  }
  function flashOut(f) {
    outShown = true;
    setCurrent(f.title, true);
    clearTimeout(outTimer);
    outTimer = setTimeout(clearOut, 1800);
  }
  function clearOut() {
    clearTimeout(outTimer);
    if (!outShown) return;
    outShown = false;
    const it = wheel.items[wheel.currentIndex()];
    setCurrent(it ? it.title : ' ');
    updateNow(it);
  }

  // короткий сигнал отсчёта, на старте выше
  function beep(go) {
    if (settings.sound) Sfx.beep(go);
  }
  // музыка прокрута подстраивает темп под скорость колеса; общий трек играет на своей громкости.
  // В серии музыка между прокрутами не выключается.
  let musicLive = false;
  function musicOn(stage) {
    musicLive = true;
    window.setBackdropActive?.(stage === 'final' ? 1.6 : 1);
    if (settings.music) Sfx.spinStart(() => wheel.speed || 0);
  }
  function musicOff() {
    if (!musicLive) return;
    musicLive = false;
    window.setBackdropActive?.(false);
    Sfx.spinStop();
  }

  // ---- драматургия выбывания: заставка «Финал», режим фокуса, сердцебиение на доползании ----
  let heartTimer = null;
  function setStage(stage) {
    if (stage) document.body.dataset.stage = stage; else delete document.body.dataset.stage;
  }
  // ---- киношный режим (style.css body.cine): на прокруте управление уходит за края, остаётся колесо.
  // Заметное движение мыши (больше 30 px) или касание возвращает его на 2 с; пока курсор над ним или открыто меню, не прячем ----
  let peekTimer = null, mx = 0, my = 0, ax = 0, ay = 0;
  function setCine(on) {
    if (on && !document.body.classList.contains('cine')) { ax = mx; ay = my; } // дрожь руки после клика по «Крутить» не считается
    document.body.classList.toggle('cine', on);
    if (!on) { clearTimeout(peekTimer); document.body.classList.remove('peek'); }
  }
  function peek() {
    if (!document.body.classList.contains('cine')) return;
    document.body.classList.add('peek');
    clearTimeout(peekTimer);
    peekTimer = setTimeout(function hide() {
      if (document.querySelector('.stage-top:hover, .tools:hover, .react-bar:hover, .films-panel:hover, .pop-menu:not([hidden])')) peekTimer = setTimeout(hide, 800);
      else document.body.classList.remove('peek');
    }, 2000);
  }
  document.addEventListener('pointermove', e => {
    mx = e.clientX; my = e.clientY;
    if (Math.hypot(mx - ax, my - ay) > 30) { ax = mx; ay = my; peek(); }
  }, { passive: true });
  document.addEventListener('pointerdown', peek, { passive: true });
  document.body.classList.add('cine'); // управление въезжает шторками, когда комната загрузилась (render снимает cine)
  // ---- заставки на весь экран: этап выбывания и финал (по мотивам сайта Notturno) ----
  // Заливка поднимается снизу рваным чернильным краем, заголовок собирается из полос со смазом,
  // на сборке разлетаются осколки, потом всё уезжает вверх и открывает колесо.
  // Край заливки — щетина разной длины, как мазок сухой кистью; каждый раз новый.
  // from — сторона, от которой растут волоски: bottom (верхний край заливки), top (нижний), left и right (вертикальный край)
  function inkEdge(from) {
    const ph = [Math.random() * 6, Math.random() * 6, Math.random() * 6];
    let d = '';
    for (let x = 0; x < 1000;) {
      const w = 2 + Math.random() * 5;
      const n = 0.5 + 0.22 * Math.sin(x / 90 + ph[0]) + 0.14 * Math.sin(x / 31 + ph[1]) + 0.08 * Math.sin(x / 11 + ph[2]);
      const h = Math.min(200, Math.max(6, 200 * n * (0.55 + Math.random() * 0.6))).toFixed(1);
      const a = x.toFixed(1), b = w.toFixed(1);
      d += from === 'bottom' ? `M${a} 200h${b}v-${h}h-${b}z` : from === 'top' ? `M${a} 0h${b}v${h}h-${b}z`
        : from === 'left' ? `M0 ${a}v${b}h${h}v-${b}z` : `M200 ${a}v${b}h-${h}v-${b}z`;
      x += w;
    }
    const box = from === 'left' || from === 'right' ? '0 0 200 1000' : '0 0 1000 200';
    return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="none"><path d="${d}"/></svg>`)}")`;
  }
  const inkMask = el => { el.style.setProperty('--edge-t', inkEdge('bottom')); el.style.setProperty('--edge-b', inkEdge('top')); };
  // заголовок из шести горизонтальных полос: каждая влетает со своей стороны; длинное слово ужимаем в ширину экрана
  function sliceTitle(box, text) {
    box.style.fontSize = '';
    box.innerHTML = Array.from({ length: 6 }, (_, i) => `<span class="tk-slice" style="--i:${i};--dx:${((i % 2 ? 1 : -1) * (6 + Math.random() * 10)).toFixed(1)}vw"${i ? ' aria-hidden="true"' : ''}>${esc(text)}</span>`).join('');
    const w = box.firstChild.offsetWidth, max = innerWidth * 0.9;
    if (w > max) box.style.fontSize = `${parseFloat(getComputedStyle(box).fontSize) * max / w}px`;
  }
  // белые осколки разлетаются от заголовка, когда он собрался; m — масштаб размера и разлёта
  function shards(box, m = 1) {
    box.innerHTML = Array.from({ length: 12 }, () => {
      const a = Math.random() * Math.PI * 2, d = (26 + Math.random() * 36) * m, s = (0.8 + Math.random() * 2.8) * m;
      const pts = Array.from({ length: 4 }, (_, k) => { const t = k * Math.PI / 2 + Math.random() * 0.9, rr = 30 + Math.random() * 20; return `${(50 + Math.cos(t) * rr).toFixed(0)}% ${(50 + Math.sin(t) * rr).toFixed(0)}%`; }).join(',');
      return `<i class="tk-shard" style="--s:${s.toFixed(2)}vw;--sx:${(Math.cos(a) * d).toFixed(1)}vmin;--sy:${(Math.sin(a) * d).toFixed(1)}vmin;--sr:${(Math.random() * 540 - 270).toFixed(0)}deg;clip-path:polygon(${pts})"></i>`;
    }).join('');
  }
  // этап выбывания: «Топ-15», «Топ-5» на весь экран, цвет заливки у топ-5 краснее.
  // 3,2 с анимации плюс разнос полос; прячем, когда доиграла последняя полоса, иначе конец обрывается
  const CHAPTER_SUB = { 'Топ-15': 'осталось пятнадцать фильмов', 'Топ-5': 'осталось пять фильмов' };
  let tkTimer = null;
  // quick — короткая (2 с) заставка: у топ-5 после неё идёт «Парад пятёрки»
  function showChapter(text, sub, tone, quick = false) {
    const el = $('#takeover');
    clearTimeout(tkTimer);
    el.classList.remove('play');
    el.classList.toggle('quick', quick);
    el.dataset.tone = tone;
    el.hidden = false;
    inkMask(el);
    sliceTitle($('#tkTitle'), text);
    $('#tkSub').textContent = sub;
    shards($('#tkShards'));
    void el.offsetWidth;
    el.classList.add('play');
    tkTimer = setTimeout(hideChapter, quick ? 2150 : 3450);
  }
  function hideChapter() {
    clearTimeout(tkTimer);
    $('#takeover').hidden = true;
    $('#takeover').classList.remove('play');
  }
  // ---- «Парад пятёрки» (style.css .parade, по мотивам ряда банок CIRO). После короткой заставки «Топ-5» пятёрка
  // вылетает из своих секторов и выстраивается дугой в воздухе, каждый постер под своим наклоном. «Камера» проходит
  // вдоль ряда: постер по очереди выезжает в центр, выпрямляется и встаёт под лампу на светящуюся подставку
  // с табличкой «название и автор», фон перетекает в его цвет, остальные гаснут. Перед стартом все ныряют обратно в колесо.
  // left — сколько мс до старта колеса (сервер даёт паузу 10,5 с), from — когда постерам вылетать ----
  let pdTimers = [];
  function showParade(spin, left, from) {
    hideParade();
    const byId = new Map(state.films.map(f => [f.id, f]));
    const five = spin.snapshot.map(x => byId.get(x.id)).filter(Boolean);
    // камера трогается, когда долетел последний постер (950 мс + 4 × 80) и ряд секунду постоял общим планом:
    // иначе первый фильм проезжал, пока ряд ещё собирался
    const end = left - 250, dive = end - 650, walk = from + 1700;
    const step = (dive - 150 - walk) / five.length;
    if (reduceMotion || five.length < 2 || step < 600) return; // зашли слишком поздно — не успеть
    const el = $('#parade');
    $('#pdRow').innerHTML = five.map((f, i) => `<span class="pd-card" data-id="${esc(f.id)}" style="--i:${i};--rz:${(hue(f.title) % 15) - 7}deg"><i class="pd-face" style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i></span>`).join('');
    const cards = $$('#pdRow .pd-card');
    // focus — индекс постера в центре; -1 — общий план без выделения
    const place = focus => cards.forEach((c, i) => {
      const d = i - (focus < 0 ? (five.length - 1) / 2 : focus);
      c.style.setProperty('--d', d.toFixed(2));
      c.style.setProperty('--a', Math.abs(d).toFixed(2));
      c.classList.toggle('on', i === focus);
    });
    const at = (t, fn) => pdTimers.push(setTimeout(fn, Math.max(0, t)));
    let focusId = null;
    const tint = f => (f.poster ? posterHue(pimg(f.poster)) : Promise.resolve(hue(f.title)))
      .then(h => { if (focusId === f.id && !el.hidden) el.style.setProperty('--pd-c', `hsl(${h ?? hue(f.title)} 70% 46%)`); }); // серый постер — тон по названию
    place(-1);
    el.classList.remove('on', 'walk');
    // парад появляется вместе с вылетом постеров: тёмная сцена проявляется под уходящей заставкой, постеры летят из колеса
    at(from, () => { el.hidden = false; el.classList.add('on'); });
    at(from, () => cards.forEach((c, i) => {
      const p = wheelPoint(c.dataset.id), r = c.getBoundingClientRect();
      if (!p || !r.width) return;
      c.animate([
        { translate: `${(p.x - r.left - r.width / 2).toFixed(0)}px ${(p.y - r.top - r.height / 2).toFixed(0)}px`, scale: Math.max(0.08, p.w * 0.1 / r.width).toFixed(3), opacity: 0 },
        { opacity: 1, offset: 0.25 },
        { translate: '0px 0px', scale: 1, opacity: 1 },
      ], { duration: 950, delay: i * 80, easing: 'cubic-bezier(.34, 1.2, .64, 1)', fill: 'backwards' });
    }));
    five.forEach((f, i) => at(walk + i * step, () => {
      el.classList.add('walk');
      place(i);
      focusId = f.id;
      tint(f);
      const pid = personOf(f), name = f.addedBy || 'Без имени';
      $('#pdPlate').innerHTML = `<b>${esc(f.title)}</b><span>${nick(pid, name)}</span>`;
    }));
    at(dive, () => {
      el.classList.remove('walk');
      $('#pdPlate').innerHTML = '';
      cards.forEach((c, i) => {
        const p = wheelPoint(c.dataset.id), r = c.getBoundingClientRect();
        if (!p || !r.width) return;
        c.animate([
          { translate: '0px 0px', scale: 1, opacity: 1 },
          { translate: `${(p.x - r.left - r.width / 2).toFixed(0)}px ${(p.y - r.top - r.height / 2).toFixed(0)}px`, scale: Math.max(0.08, p.w * 0.1 / r.width).toFixed(3), opacity: 0 },
        ], { duration: 600, delay: i * 40, easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' });
      });
      el.classList.remove('on');
    });
    at(end, hideParade);
  }
  function hideParade() {
    pdTimers.forEach(clearTimeout);
    pdTimers = [];
    $('#parade').hidden = true;
    $('#parade').classList.remove('on', 'walk');
  }
  // точка на экране: середина сектора фильма на колесе, без id — сектор под стрелкой
  function wheelPoint(id) {
    const box = $('#wheelBox');
    if (!box?.offsetParent) return null;
    const r = box.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const d = r.width / 2 * 0.9 * 0.6; // R колеса — 0,9 полуширины холста (wheel.js geom)
    if (!id) return { x: cx, y: cy - d, w: r.width };
    const total = wheel.total;
    let acc = 0;
    for (const it of wheel.items) {
      if (it.id === id) {
        const a = -Math.PI / 2 + ((acc + it.w / 2) / total + wheel.rot) * Math.PI * 2;
        return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, w: r.width };
      }
      acc += it.w;
    }
    return null;
  }
  // переводит элемент в точку колеса (или обратно, back): масштаб и сдвиг от его настоящего места
  function wheelFlight(el, p, opts, back = false) {
    // прошлый полёт с fill: forwards держал бы узел в точке колеса: setHTML переиспользует ту же разметку
    el.getAnimations().forEach(a => a.cancel());
    const r = el.getBoundingClientRect();
    if (!p || !r.width) return;
    const at = { transform: `translate(${p.x - r.left - r.width / 2}px, ${p.y - r.top - r.height / 2}px) scale(${Math.min(1, p.w * 0.12 / r.width).toFixed(3)})`, opacity: 0 };
    const frames = [at, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }];
    el.animate(back ? frames.reverse().map(f => ({ ...f, offset: f.offset && 1 - f.offset })) : frames, opts);
  }
  // удар выбывания: колесо глухо проседает (не трясётся: тряска читается как «ошибка»),
  // постер выбывшего выскакивает из-под стрелки и падает за край экрана
  function hitWheel(f) {
    const box = $('#wheelBox');
    if (reduceMotion || !box?.offsetParent) return;
    box.animate([{ scale: '1' }, { scale: '.985', offset: 0.25 }, { scale: '1' }], { duration: 420, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
    const p = f && wheelPoint();
    if (!p) return;
    // карточка с лицом и оборотом (style.css .toss), размером с крупный сектор
    const w = Math.max(64, p.w * 0.15), side = Math.random() < 0.5 ? -1 : 1, rnd = Math.random();
    const el = document.createElement('div');
    el.className = 'toss';
    el.style.cssText = `width:${w}px;left:${p.x - w / 2}px;top:${p.y - w * 0.75}px`;
    el.innerHTML = `<i class="f" style="${posterStyle(f)}"></i><i class="b"></i>`;
    document.body.append(el);
    // бросок по физике: подлёт вверх и падение с ускорением g, сопротивление воздуха гасит снос вбок.
    // Карточка кувыркается через край (rotateX) и показывает оборот, по пути выходит к зрителю (z)
    const g = 2600, vy = -620 - rnd * 120, vx = side * (150 + rnd * 90), drag = 1.4;
    const fall = innerHeight - p.y + w * 1.8;
    const T = (-vy + Math.sqrt(vy * vy + 2 * g * fall)) / g; // время до низа экрана, с
    const rx = 230 + rnd * 120, ry = side * (40 + rnd * 50), rz = side * (35 + rnd * 40); // градусы в секунду
    const frames = [];
    for (let i = 0; i <= 30; i++) {
      const t = T * i / 30, pop = 1 - (1 - Math.min(1, t / 0.16)) ** 3; // вылет из сектора: из его размера в полный
      const x = vx * (1 - Math.exp(-drag * t)) / drag, y = vy * t + g * t * t / 2, z = 160 * Math.min(1, t / 0.45);
      frames.push({ transform: `perspective(1100px) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateZ(${(rz * t).toFixed(1)}deg) rotateY(${(ry * t).toFixed(1)}deg) rotateX(${(rx * t).toFixed(1)}deg) scale(${(0.55 + 0.45 * pop).toFixed(3)})`, opacity: Math.min(1, t / 0.06) });
    }
    el.animate(frames, { duration: T * 1000 }).onfinish = () => el.remove();
    // выбывший постер гаснет на лету
    el.firstChild.animate([{ filter: 'none' }, { filter: 'grayscale(1) brightness(.7)' }], { duration: T * 1000, easing: 'ease-in' });
  }
  // осколки из точки экрана: у острия стрелки на остановке (style.css .burst)
  function burst(host, x, y, k) {
    const box = document.createElement('div');
    box.className = 'tk-shards burst';
    box.style.left = `${x}px`; box.style.top = `${y}px`;
    shards(box, k);
    host.append(box);
    setTimeout(() => box.remove(), 1400);
  }
  // заголовок собирается из шести полос, как на заставках: копии поверх оригинала, каждая обрезана своей полосой
  // и влетает с боков со смазом. Сам заголовок спрятан, пока полосы летят
  function sliceIn(el, { delay = 0, dur = 700, cls = '' } = {}) {
    if (reduceMotion || !el?.offsetParent || !el.textContent.trim()) return;
    const host = el.offsetParent, w = el.offsetWidth, base = getComputedStyle(el).filter;
    const glow = base === 'none' ? '' : ` ${base}`; // своё свечение (drop-shadow) у заголовка победителя сохраняем
    const copies = Array.from({ length: 6 }, (_, i) => {
      const c = el.cloneNode(true);
      c.removeAttribute('id');
      c.setAttribute('aria-hidden', 'true');
      if (cls) c.classList.add(cls);
      Object.assign(c.style, { position: 'absolute', margin: '0', gridArea: 'auto', pointerEvents: 'none', left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${w}px`,
        clipPath: `inset(calc(${(i * 100 / 6).toFixed(3)}% - 1px) 0 calc(${(100 - (i + 1) * 100 / 6).toFixed(3)}% - 1px) 0)` });
      host.append(c);
      const dx = (i % 2 ? 1 : -1) * (0.06 + Math.random() * 0.1) * w;
      c.animate([{ transform: `translateX(${dx.toFixed(1)}px) scaleX(1.1)`, opacity: 0, filter: `blur(7px)${glow}` }, { transform: 'none', opacity: 1, filter: `blur(0px)${glow}` }],
        { duration: dur, delay: delay + i * 30, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'both' });
      return c;
    });
    const hide = el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay + dur + 150 });
    hide.onfinish = hide.oncancel = () => copies.forEach(c => c.remove());
  }
  // старт прокрута: от центра по колесу проходит кольцо-волна, колесо подаётся к зрителю, свет вокруг вспыхивает
  function launchFx(stage) {
    const box = $('#wheelBox');
    if (reduceMotion || !box?.offsetParent) return;
    const ring = document.createElement('i');
    ring.className = 'shock';
    box.append(ring);
    ring.animate([{ transform: 'scale(.26)', opacity: 0.95 }, { transform: 'scale(1.22)', opacity: 0 }], { duration: 950, easing: 'cubic-bezier(.16, 1, .3, 1)' }).onfinish = () => ring.remove();
    box.animate([{ scale: '1' }, { scale: '1.03', offset: 0.28 }, { scale: '1' }], { duration: 1000, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    window.setBackdropPulse?.(stage === 'final' ? 1.6 : 1.2);
  }
  // с замахом (полуфинал, финал) волна идёт, когда колесо срывается вперёд, а не когда оттягивается
  function launchAt(spin, elapsed = 0) {
    const d = Math.min(Wheel.feel(spin.stage).wind, spin.duration * 250) - elapsed;
    if (d > -250) setTimeout(() => { if (curSpin?.sid === spin.sid) launchFx(spin.stage); }, Math.max(0, d));
  }
  // остановка: стрелка вспыхивает, сектор под ней приподнимается, от острия разлетаются осколки, название подаётся вперёд
  function landFx() {
    const p = $('#pointer');
    if (reduceMotion || !p?.offsetParent) return;
    p.classList.remove('tick', 'flare'); void p.offsetWidth; p.classList.add('flare');
    wheel.land();
    const r = p.getBoundingClientRect();
    burst($('#room'), r.left + r.width / 2, r.bottom, 0.45);
    window.setBackdropPulse?.(0.9);
    // название не пересобираем копиями: оно просто чуть подаётся вперёд и встаёт на место
    const ct = $('#currentTitle');
    (ct._anims ||= []).push(ct.animate([{ transform: 'scale(1.035)' }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2, .8, .2, 1)' }));
  }
  // сердцебиение доползания в полуфинале и финале: свет вокруг колеса вспыхивает цветом фильма под стрелкой
  function heartFx() {
    if (reduceMotion) return;
    window.setBackdropPulse?.(0.55);
    $('#roomBg .tug').animate([{ opacity: 1, scale: '1.08' }, { scale: '1' }], { duration: 800, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
  // ---- финал (style.css .finale): рулетка из фильмов вечера → три строки трейлера → «Финал» с выдержкой → заставка тает в колесо.
  // Идёт всю паузу перед финальным прокрутом (server.js elimPace, intro = FIN_LEN). Строки у всех в комнате одинаковые:
  // случайность берётся от id прокрута, поэтому у каждого финала свои
  const FIN_LEN = 12.5;
  const FIN_DROP = 7.05; // вспышка «Финала» — вход музыки в нарезке
  const FIN_SONG = '/sfx/finale.mp3'; // Efterklang (Epidemic Sound), нарезан под эти секунды
  const NUM1 = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  const NUM10 = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
  const numWord = n => (n < 20 ? NUM1[n] : n < 100 ? NUM10[n / 10 | 0] + (n % 10 ? ' ' + NUM1[n % 10] : '') : String(n));
  const crowd = n => ['', 'один', 'двое', 'трое', 'четверо', 'пятеро', 'шестеро', 'семеро'][n] || numWord(n); // «трое выбыли», но «десять выбыли»
  // столбцы строк: первая, вторая, третья и надпись над «Финалом»; n — фильмов в вечере, выбыло n − 2
  const FIN_LINES = [
    [
      n => `${numWord(n)} ${plural(n, 'фильм', 'фильма', 'фильмов')}`,
      n => `${numWord(n)} ${plural(n, 'кандидат', 'кандидата', 'кандидатов')}`,
      n => `${numWord(n)} ${plural(n, 'фильм', 'фильма', 'фильмов')} на кону`,
      () => 'Один вечер', () => 'Попкорн на исходе', () => 'Вечер был долгим', () => 'Ставки росли весь вечер', () => 'Зал затих', () => 'Свет приглушён',
    ],
    [
      n => `${crowd(n - 2)} ${plural(n - 2, 'выбыл', 'выбыли', 'выбыли')}`,
      n => `${crowd(n - 2)} позади`,
      n => `${crowd(n - 2)} ${plural(n - 2, 'сошёл', 'сошли', 'сошли')} с дистанции`,
      n => `${crowd(n - 2)} не ${plural(n - 2, 'дожил', 'дожили', 'дожили')} до титров`,
      n => `${numWord(n - 2)} ${plural(n - 2, 'фильм', 'фильма', 'фильмов')} в архив`,
      () => 'Остальные — в титрах', () => 'Колесо было беспощадно', () => 'Отсев окончен', () => 'Выжили не все',
    ],
    [
      () => 'Остались двое', () => 'Двое лицом к лицу', () => 'Победит один', () => 'Останется один', () => 'Решит один прокрут',
      () => 'Последняя дуэль', () => 'Ставки сделаны', () => 'Двое. Одно колесо', () => 'Что смотрим сегодня?',
    ],
    [() => 'последний прокрут', () => 'решающий прокрут', () => 'главный прокрут вечера', () => 'последнее слово за колесом', () => 'один прокрут — один фильм', () => 'момент истины'],
  ];
  // вечер из двух фильмов: никто не выбывал, строки про отсев не подходят
  const FIN_DUO = [['Два фильма', 'Один вечер', 'Решит один прокрут'], ['Двое с самого начала', 'Без разминки', 'Победит один'], ['Два фильма', 'Сразу к делу', 'Что смотрим сегодня?']];
  // случайные числа от строки: у всех в комнате одна и та же последовательность
  function seeded(seed) {
    let a = 0;
    for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 2654435761) >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  // одинаковые корни рядом звучат как повтор: «Ставки росли…» и «Ставки сделаны» вместе не ставим
  const finRoots = t => (t.toLowerCase().match(/[а-яё]{5,}/g) || []).map(w => w.slice(0, 5));
  function finLines(n, rnd) {
    const any = a => a[rnd() * a.length | 0];
    for (let k = 0; k < 200; k++) {
      const txt = n <= 2 ? [...any(FIN_DUO), any(FIN_LINES[3])(n)] : FIN_LINES.map(p => any(p)(n));
      const r = txt.flatMap(finRoots);
      if (new Set(r).size === r.length) return txt;
    }
    return n <= 2 ? [...FIN_DUO[0], 'момент истины'] : FIN_LINES.map(p => p[0](n));
  }
  let finTimers = [], finOut = false, finRaf = 0;
  // зерно плёнки на «Финале»
  function finGrain(on) {
    cancelAnimationFrame(finRaf);
    if (!on || reduceMotion) return;
    const g = $('#finale .fn-grain').getContext('2d'), img = g.createImageData(240, 135);
    const loop = () => {
      for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255 | 0; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 40; }
      g.putImageData(img, 0, 0);
      finRaf = requestAnimationFrame(loop);
    };
    loop();
  }
  function finReset() {
    const el = $('#finale');
    finTimers.forEach(clearTimeout); finTimers = [];
    finGrain(false);
    finOut = false;
    clearTimeout(el._t);
    el.getAnimations({ subtree: true }).forEach(a => a.cancel());
  }
  function showFinale(spin) {
    const el = $('#finale');
    const byId = new Map(state.films.map(f => [f.id, f]));
    const pair = spin.snapshot.map(s => byId.get(s.id)).filter(Boolean);
    const clock = () => FIN_LEN - (spin.startedAt - (Date.now() + serverOffset)) / 1000; // секунда заставки сейчас
    const skip = clock();
    // зашедший посреди паузы видит заставку с того же места; почти отыгравшую не показываем
    if (pair.length < 2 || skip > FIN_LEN - 1.8) return;
    finReset();
    const outs = state.eliminated.map(id => byId.get(id)).filter(Boolean);
    const rnd = seeded(spin.sid);
    const lines = finLines(outs.length + pair.length, rnd);
    const q = s => el.querySelector(s), qa = s => [...el.querySelectorAll(s)];

    // рулетка: до десяти последних выбывших и двое финалистов. Финалисты стоят через одного (в маленьком круге — рядом),
    // круг доворачивается так, что в конце они встают по бокам от центра
    const ring = outs.slice(-10), m = ring.length + 2;
    const ia = m >= 8 ? m - 3 : m - 2, ib = m - 1, step = m === 2 ? 70 : 360 / m;
    const slots = [];
    for (let i = 0, k = 0; i < m; i++) slots.push(i === ia ? pair[0] : i === ib ? pair[1] : ring[k++]);
    let turn = -((ia + ib) / 2) * step;
    while (turn > -240) turn -= 360;
    q('.fn-ring').innerHTML = slots.map((f, i) => `<div class="fn-p${i === ia || i === ib ? ' fin' : ''}" style="${posterStyle(f)};transform:rotateY(${(i * step).toFixed(1)}deg) translateZ(34cqw)">${f.poster ? '' : `<span>${esc(f.title)}</span>`}</div>`).join('');
    const ps = qa('.fn-p'), fins = ps.filter(p => p.classList.contains('fin')), falls = ps.filter(p => !p.classList.contains('fin'));
    for (let i = falls.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; [falls[i], falls[j]] = [falls[j], falls[i]]; }
    qa('.fn-card span').forEach((s, i) => { s.textContent = lines[i]; });
    q('#fnCap').textContent = lines[3];
    q('#fnVs').innerHTML = `<span>${esc(pair[0].title)}</span><i>×</i><span>${esc(pair[1].title)}</span>`;
    q('#fnSay').textContent = `Финал: ${pair[0].title} против ${pair[1].title}`;

    const A = (e, frames, o) => e.animate(frames, { fill: 'forwards', easing: 'cubic-bezier(.2, .8, .2, 1)', ...o });
    const set = (e, o) => A(e, [{ opacity: o }, { opacity: o }], { duration: 1 });
    const screen = q('.fn-screen'), orbit = q('.fn-orbit'), cards = qa('.fn-card'), flare = q('.fn-flare'), bars = qa('.fn-bar');
    const title = q('.fn-title'), big = q('.fn-big'), vs = q('#fnVs'), glow = q('.fn-glow'), grain = q('.fn-grain'), flash = q('.fn-flash');
    const bar = (from, to, d, easing = 'cubic-bezier(.7, 0, .3, 1)') => bars.forEach(b => A(b, [{ height: from }, { height: to }], { duration: d, easing }));
    const SW = 'cubic-bezier(.45, 0, .55, 1)';
    // анаморфный блик и блеск на буквах идут с одной скоростью: где проходит вспышка, там светлеет текст
    const sweep = (dir, d) => A(flare, [{ opacity: 0, transform: `translateX(${-dir * 100}cqw) scaleX(.6)` }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.7 }, { opacity: 0, transform: `translateX(${dir * 100}cqw) scaleX(1.2)` }], { duration: d, easing: SW });
    const sheen = (e, dir, d) => A(e, [{ backgroundPosition: dir > 0 ? '100% 0' : '0% 0' }, { backgroundPosition: dir > 0 ? '0% 0' : '100% 0' }], { duration: d, easing: SW });
    // строка проявляется из размытия и расходится по буквам, на середине её подсвечивает блик; длинная ужимается в кадр
    const line = (i, d) => {
      const c = cards[i], span = c.firstElementChild, r = document.createRange();
      c.style.fontSize = '';
      r.selectNodeContents(span);
      const w = r.getBoundingClientRect().width;
      if (w) c.style.fontSize = `${4.4 * Math.min(1, screen.clientWidth * 0.78 / w)}cqw`;
      const dir = rnd() < 0.5 ? 1 : -1;
      A(c, [
        { opacity: 0, letterSpacing: '.18em', filter: 'blur(.5cqw) drop-shadow(0 0 0 rgba(70,93,255,0))' },
        { opacity: 1, filter: 'blur(0cqw) drop-shadow(0 0 .3cqw rgba(70,93,255,.2))', offset: 0.2 },
        { filter: 'blur(0cqw) drop-shadow(0 0 1.6cqw rgba(110,130,255,.75))', offset: 0.5 },
        { opacity: 1, filter: 'blur(0cqw) drop-shadow(0 0 .5cqw rgba(70,93,255,.3))', offset: 0.8 },
        { opacity: 0, letterSpacing: '.42em', filter: 'blur(.4cqw) drop-shadow(0 0 0 rgba(70,93,255,0))' },
      ], { duration: d, easing: 'linear' });
      sheen(span, dir, d); sweep(dir, d);
    };
    const start = () => { if (settings.sound) Sfx.songPlay(FIN_SONG, clock); };
    // уход: музыка затихает без обрыва (тихий хвост звучит под стартом колеса)
    const fadeOut = () => { finOut = true; Sfx.songFade(1.1); };
    // заставка растворяется, под ней из полутени выходит колесо, уже в киношном режиме: к старту оно на месте
    const reveal = () => {
      setCine(true);
      A(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 1150, easing: 'cubic-bezier(.4, 0, .2, 1)' });
      if (!reduceMotion) $('#wheelBox')?.animate([{ scale: '.93', filter: 'brightness(.45)' }, { scale: '1', filter: 'brightness(1)' }], { duration: 1500, easing: 'cubic-bezier(.2, .7, .2, 1)' });
    };
    const plan = reduceMotion ? [
      // без движения: титр с финалистами просто проявляется и в конце растворяется
      [0, () => { A(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 400 }); start(); set(title, 1); set(glow, 0.7); bar('12.2%', '12.2%', 1); }],
      [10.9, fadeOut],
      [11.3, reveal],
    ] : [
      // 1. рулетка: круг наплывает и поворачивается, выбывшие сереют и по одному падают, финалисты разгораются
      [0, () => {
        A(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 450 });
        start();
        set(orbit, 1);
        A(q('.fn-ring'), [{ transform: 'translateZ(-30cqw) rotateX(-10deg) rotateY(0deg)' }, { transform: `translateZ(-4cqw) rotateX(-4deg) rotateY(${turn}deg)` }], { duration: 3400, easing: 'cubic-bezier(.45, 0, .2, 1)' });
        A(q('.fn-halo'), [{ opacity: 0.35 }, { opacity: 1 }], { duration: 3000 });
        falls.forEach((p, k) => A(p, [
          { filter: 'grayscale(0) brightness(1)', opacity: 1, translate: '-50% -50%' },
          { filter: 'grayscale(1) brightness(.55)', opacity: 1, translate: '-50% -50%', offset: 0.4 },
          { filter: 'grayscale(1) brightness(.3)', opacity: 0, translate: '-50% 36cqw' },
        ], { duration: 1300, delay: 550 + k * (1500 / Math.max(1, falls.length)), easing: 'cubic-bezier(.5, 0, .8, .4)' }));
        const glowA = '0 0 0 .2cqw #465DFF, 0 0 3cqw rgba(70,93,255,.55), 0 1.6cqw 3.2cqw rgba(0,0,0,.6)', glowB = '0 0 0 .3cqw #8C9BFF, 0 0 6cqw rgba(70,93,255,.9), 0 1.6cqw 3.2cqw rgba(0,0,0,.6)';
        fins.forEach(p => A(p, [{ boxShadow: glowA }, { boxShadow: glowB }], { duration: 900, delay: 2100, easing: 'ease-out' }));
      }],
      // 2. шторки и три строки; после третьей — короткая пауза в темноте
      [3, () => bar('0', '12.2%', 700)],
      [3.15, () => A(orbit, [{ opacity: 1 }, { opacity: 0 }], { duration: 450 })],
      [3.45, () => line(0, 1150)],
      [4.6, () => line(1, 1100)],
      [5.7, () => line(2, 1100)],
      // 3. «Финал»: вспышка на входе музыки, надпись сжимается из широкой и размытой и держится — медленный наезд и свечение
      [FIN_DROP, () => {
        A(flash, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-out' });
        finGrain(true); set(grain, 0.35);
        A(glow, [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0.55, offset: 0.55 }, { opacity: 0.85 }], { duration: 3500, easing: 'ease-in-out' });
      }],
      [FIN_DROP + 0.1, () => {
        A(title, [{ opacity: 0 }, { opacity: 1 }], { duration: 500 });
        A(title, [{ scale: 1 }, { scale: 1.07 }], { duration: 5200, easing: 'cubic-bezier(.2, .6, .3, 1)' });
        A(big, [{ letterSpacing: '.4em', filter: 'blur(1cqw)' }, { letterSpacing: '-.02em', filter: 'blur(0cqw)' }], { duration: 1500 });
        A(vs, [{ opacity: 0, translate: '0 1cqw' }, { opacity: 1, translate: '0 0' }], { duration: 800, delay: 600, fill: 'both' });
      }],
      // блик проходит по «Финалу», буквы вспыхивают металлом
      [8.7, () => {
        sweep(1, 1600); sheen(big, 1, 1600);
        A(big, [{ filter: 'blur(0cqw) drop-shadow(0 0 0 rgba(70,93,255,0))' }, { filter: 'blur(0cqw) drop-shadow(0 0 2.4cqw rgba(110,130,255,.6))', offset: 0.5 }, { filter: 'blur(0cqw) drop-shadow(0 0 .8cqw rgba(70,93,255,.3))' }], { duration: 1600, easing: SW });
      }],
      // уход: шторки медленно раскрываются, «Финал» поднимается и тает
      [10.9, () => {
        fadeOut();
        bar('12.2%', '0', 1300, 'cubic-bezier(.45, 0, .25, 1)');
        A(title, [{ opacity: 1, translate: '0 0', filter: 'blur(0cqw)' }, { opacity: 0, translate: '0 -2.5cqw', filter: 'blur(.8cqw)' }], { duration: 1100, easing: 'cubic-bezier(.4, 0, .2, 1)' });
        A(glow, [{ opacity: 0.85 }, { opacity: 0 }], { duration: 1200 });
        A(grain, [{ opacity: 0.35 }, { opacity: 0 }], { duration: 900 });
      }],
      [11.3, reveal],
    ];
    el.hidden = false;
    set(el, 0);
    for (const [t, fn] of plan) {
      if (t > skip) { finTimers.push(setTimeout(fn, (t - skip) * 1000)); continue; }
      const had = new Set(el.getAnimations({ subtree: true }));
      fn();
      // шаги, которые зашедший пропустил, догоняют своё место: их анимации перематываются вперёд
      for (const a of el.getAnimations({ subtree: true })) if (!had.has(a)) a.currentTime = (a.currentTime || 0) + (skip - t) * 1000;
    }
  }
  function hideFinale() {
    const el = $('#finale');
    finTimers.forEach(clearTimeout); finTimers = [];
    if (el.hidden) return;
    // прервали до ухода (новый прокрут, отмена): картинка и музыка уходят быстро. После ухода хвост музыки доигрывает сам
    if (!finOut) {
      Sfx.songFade(0.25);
      el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
    }
    clearTimeout(el._t);
    el._t = setTimeout(() => { finReset(); el.hidden = true; }, finOut ? 60 : 320);
  }
  function endDrama() {
    clearInterval(heartTimer); heartTimer = null;
    hideChapter();
    hideParade();
    hideFinale();
    setStage(null);
  }

  // ---- подключение ----
  function connect() {
    es?.close();
    es = new EventSource(`/api/rooms/${roomId}/events?name=${encodeURIComponent(me.name)}&cid=${me.cid}`);
    es.onmessage = e => handle(JSON.parse(e.data));
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) setTimeout(connect, 2000);
    };
  }

  function handle(msg) {
    if (msg.now) serverOffset = msg.now - Date.now();
    if (msg.type === 'profiles') {
      profilesMap = msg.profiles || {};
      if (state && !spinningSid && !state.spin) syncWheel(); // кто-то сменил цвет ника — меняется кромка его секторов
      render(); return;
    }
    if (msg.type === 'react') { spawnReaction(msg.kind, msg.pid, msg.name); return; }
    if (msg.type === 'throw') { throwItem(msg); return; }
    if (msg.type === 'watch') {
      if (msg.pid === myPid()) return;
      toast(`${msg.by} включил(а) «${msg.title}»`);
      openWatch(msg.filmId, msg.by);
      return;
    }
    if (msg.type === 'chat') {
      flyMessage(msg.msg);
      if (!msg.msg.guess && state) state.chat = [...(state.chat || []), msg.msg].slice(-50);
      return;
    }
    if (msg.type === 'quiz-guess') {
      flyMessage({ pid: msg.pid, name: msg.name, text: `угадал(а)! +${msg.pts}`, win: true });
      if (msg.pid === myPid()) Sfx.win?.();
      return;
    }
    if (msg.type === 'state') {
      state = msg.state;
      profilesMap = state.profiles || profilesMap;
      document.title = `${state.name} — Reelette`;
      remember();
      if (state.spin && state.spin.sid !== spinningSid && state.spin.sid !== doneSid) runSpin(state.spin);
      // прокрут кончился или отменён, а клиент это пропустил (переподключение, перезапуск сервера): сброс, как при отмене, без тоста
      else if (!state.spin && spinningSid) dropSpin();
      if (!state.spin && !spinningSid) { syncWheel(); wheel.setAngle(state.angle); }
      // серию остановили между прокрутами: музыка прокрута больше не нужна
      if (!state.spin && !state.series && !spinningSid) musicOff();
      render();
      syncMusic();
    } else if (msg.type === 'spin') {
      runSpin(msg.spin);
    } else if (msg.type === 'presence') {
      renderPeople(msg.people);
    } else if (msg.type === 'result') {
      showResult(msg);
    } else if (msg.type === 'cancel') {
      dropSpin();
      toast(msg.by ? `${msg.by} отменил(а) прокрут` : 'Прокрут отменён');
    } else if (msg.type === 'coins') {
      onCoins(msg);
    } else if (msg.type === 'bets') {
      showBets(msg.results);
    } else if (msg.type === 'music-skip') {
      toast(`«${msg.title}» нельзя проиграть на сайте, включаю следующий`, true);
    } else if (msg.type === 'deleted') {
      es.close();
      ls.set('rooms', ls.get('rooms', []).filter(r => r.id !== roomId));
      messageModal('<h2>Комнату удалили. <span class="m">Её больше нет на сервере.</span></h2><a class="btn btn-primary" href="/">На главную</a>');
    }
  }

  // прокрут прерван: заставки, отсчёт, музыка и отложенное окно победителя убираются, колесо встаёт на серверный угол
  function dropSpin() {
    stopCountdown();
    endDrama();
    musicOff();
    clearTimeout(finalTimer); clearTimeout(winSfxTimer);
    wheel.anim = null;
    wheel.mood = null;
    spinningSid = null;
    curSpin = null;
    wheel.setAngle(state.angle);
    syncWheel();
    setCine(false);
    $('#now').classList.remove('fast');
    render();
  }

  function remember() {
    const list = ls.get('rooms', []).filter(r => r.id !== roomId);
    list.unshift({ id: roomId, name: state.name, at: Date.now() });
    ls.set('rooms', list.slice(0, 12));
  }

  // Та же логика, что на сервере: неизвестная длина или год не отсекаются, без жанров при выбранных жанрах не проходит.
  function matchesFilters(f) {
    const F = state?.filters;
    if (!F?.on) return true;
    if (F.maxRuntime && f.runtime && f.runtime > F.maxRuntime) return false;
    if (F.minYear && f.year && Number(f.year) < F.minYear) return false;
    if (F.genres.length && !(f.genres || []).some(g => F.genres.includes(String(g).toLowerCase()))) return false;
    return true;
  }
  const watchedIds = () => new Set((state?.history || []).map(h => h.film.id));
  // кого создатель отключил из колеса (как на сервере): его фильмы не крутятся
  const isOff = pid => Boolean(state?.off?.includes(pid));
  function activeFilms() {
    const watched = watchedIds();
    return state ? state.films.filter(f => !state.eliminated.includes(f.id) && !watched.has(f.id) && !isOff(personOf(f)) && matchesFilters(f)) : [];
  }
  // ---- голоса: тот же расчёт веса, что на сервере ----
  const rules = () => state?.rules || { votes: 3, points: 4, cap: 4 };
  // голоса человека: базовые плюс бонус за хорошую оценку его последнего выпавшего фильма (как на сервере)
  const bonusVotesOf = pid => { const f = state?.modifiers?.[pid]?.factor || 1; return f >= 2 ? 4 : f > 1 ? 2 : f < 1 ? -2 : 0; };
  const votesMax = pid => rules().votes + bonusVotesOf(pid);
  const votePoints = f => (rules().points ?? 4) * Math.min(rules().cap, (f.votes || []).length);
  const myPid = () => (account.user ? 'd' + account.user.id : 'g' + me.cid);
  const myVotesUsed = () => state.films.reduce((n, f) => n + (f.votes || []).filter(v => v.id === myPid()).length, 0);
  const iVoted = f => (f.votes || []).some(v => v.id === myPid());
  const isRoomOwner = () => Boolean(state?.owner) && state.owner === myPid();
  // удалить фильм может создатель комнаты или тот, кто фильм добавил
  const canDelete = f => isRoomOwner() || personOf(f) === myPid();
  async function voteFilm(id) {
    try { await api(`/rooms/${roomId}/films/${id}/vote`, { method: 'POST', body: { cid: me.cid, by: me.name } }); }
    catch (e) { toast(e.message, true); }
  }
  // кто добавил фильм: id Discord-пользователя или гостя; у старых фильмов только имя
  const personOf = f => (f.addedById ? (/^\d+$/.test(f.addedById) ? 'd' + f.addedById : f.addedById) : 'n:' + (f.addedBy || ''));
  const isBy = (f, pid, name) => personOf(f) === pid || (!f.addedById && f.addedBy === name);

  // Шансы: тот же расчёт, что на сервере (chanceWeights в server.js)
  function chanceWeights(list) {
    const modOf = pid => state?.modifiers?.[pid]?.factor || 1;
    const w = new Map();
    if (state?.fair !== false) {
      const groups = new Map();
      for (const f of list) {
        const p = personOf(f);
        if (!groups.has(p)) groups.set(p, []);
        groups.get(p).push(f);
      }
      for (const [p, fs] of groups) {
        const sum = fs.reduce((a, f) => a + f.weight, 0) || 1;
        for (const f of fs) w.set(f.id, ((100 / groups.size) * (f.weight / sum) + votePoints(f)) * modOf(p));
      }
    } else {
      const sum = list.reduce((a, f) => a + f.weight, 0) || 1;
      for (const f of list) w.set(f.id, (100 * f.weight / sum + votePoints(f)) * modOf(personOf(f)));
    }
    return w;
  }
  const fmtFactor = x => '×' + String(x).replace('.', ',');
  const avgRating = h => {
    const author = personOf(h.film);
    const sc = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author).map(([, v]) => v.score);
    return sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null;
  };

  // ---- оформление профилей: цвет и эффект ника, рамка аватара (общие для всех комнат) ----
  let profilesMap = {};
  const GRADS = {
    sunset: ['linear-gradient(90deg,#FF5A6E,#FFB347)', '#FF5A6E', '#FFB347'],
    neon: ['linear-gradient(90deg,#22D3EE,#A855F7)', '#22D3EE', '#A855F7'],
    gold: ['linear-gradient(90deg,#FDE68A,#F59E0B,#FDE68A)', '#FDE68A', '#F59E0B'],
    ice: ['linear-gradient(90deg,#E0F2FE,#7DD3FC,#A5B4FC)', '#E0F2FE', '#7DD3FC'],
    rainbow: ['linear-gradient(90deg,#FF5A6E,#FFD54A,#3DDC97,#38BDF8,#C084FC)', '#FF5A6E', '#C084FC'],
  };
  const prof = pid => profilesMap[pid] || {};
  function nickVars(p) {
    const c = p.color || '';
    if (c.startsWith('grad:') && GRADS[c.slice(5)]) { const [g, a, b] = GRADS[c.slice(5)]; return { cls: 'c-grad', style: `--ng:${g};--n1:${a};--n2:${b};--ngl:${a}` }; }
    if (c) return { cls: 'c-solid', style: `--nc:${c};--n1:${c};--n2:${c};--ngl:${c}` };
    return { cls: '', style: '' };
  }
  function nick(pid, name, p = prof(pid)) {
    const v = nickVars(p);
    const fx = p.effect && p.effect !== 'none' ? ` fx-${p.effect}` : '';
    const font = p.font && p.font !== 'default' ? ` nf-${p.font}` : '';
    const text = p.effect === 'wave' ? [...String(name)].map((ch, i) => `<span style="--i:${i}">${esc(ch)}</span>`).join('') : esc(name);
    const b = p.badge && typeof BADGES !== 'undefined' ? BADGES.find(x => x.id === p.badge) : null;
    return `<span class="nick-wrap"><span class="nick ${v.cls}${fx}${font}" style="${v.style}">${text}</span>`
      + (p.icon ? `<span class="nick-ico">${esc(p.icon)}</span>` : '')
      + (b ? `<i class="nick-badge" title="${esc(b.name)}"><svg viewBox="0 0 24 24">${b.icon}</svg></i>` : '') + '</span>';
  }
  const frameCls = (pid, p = prof(pid)) => (p.frame && p.frame !== 'none' ? ` frame-${p.frame}` : '');
  const frameVars = (pid, p = prof(pid)) => nickVars(p).style;

  // на выбывании колесо показывает шанс вылететь (как на сервере)
  const elimView = () => settings.mode === 'elimination' || Boolean(state?.eliminated?.length);
  // тот же расчёт, что elimWeights на сервере
  function elimWeights(W, list) {
    const out = new Map();
    const inv = f => 1 / Math.max(1e-6, W.get(f.id) || 0);
    const sum = list.reduce((a, f) => a + inv(f), 0) || 1;
    for (const f of list) out.set(f.id, (inv(f) / sum) * 100);
    return out;
  }
  const viewWeights = list => (elimView() ? elimWeights(chanceWeights(list), list) : chanceWeights(list));
  const ratingFactor = avg => (avg < 6 ? 0.5 : avg < 8 ? 1 : avg < 10 ? 1.5 : 2);
  // цвет автора на колесе — его цвет ника из профиля (у градиента первый цвет); без своего цвета кромки нет
  const authorColor = pid => { const c = prof(pid).color || ''; return c.startsWith('grad:') ? GRADS[c.slice(5)]?.[1] || '' : c; };
  const wheelItem = (f, weight) => ({ ...f, poster: pimg(f.poster), weight, color: authorColor(personOf(f)) });
  // аватарка человека: кто сейчас в комнате, иначе из его голосов, а своя — из входа через Discord
  const avatarFor = pid => people.find(p => p.pid === pid)?.avatar
    || state.films.flatMap(f => f.votes || []).find(v => v.id === pid && v.avatar)?.avatar
    || (account.user && pid === myPid() ? account.user.avatar : '');
  function syncWheel() {
    const list = activeFilms();
    const W = viewWeights(list);
    wheel.setItems(list.map(f => wheelItem(f, W.get(f.id))));
  }
  // тон постеров считаем заранее, пока колесо стоит, в свободное время браузера: посреди прокрута выборка цвета
  // раскодировала постер заново (~0,3 с за прокрут на слабом процессоре), а так там остаётся взять готовое из hueCache
  let hueWarm = false;
  function warmHues() {
    if (hueWarm || spinningSid || state?.spin) return;
    const next = wheel.items.find(it => it.poster && !hueCache.has(it.poster) && wheel.images.get(it.poster)?.ok);
    if (!next) return;
    hueWarm = true;
    const idle = window.requestIdleCallback || (f => setTimeout(f, 200));
    idle(() => {
      // начался прокрут, пока ждали свободного времени, — досчитаем после него
      if (spinningSid || state?.spin) { hueWarm = false; return; }
      posterHue(next.poster).finally(() => { hueWarm = false; warmHues(); });
    }, { timeout: 2000 });
  }
  setInterval(warmHues, 3000);

  function runSpin(spin) {
    clearTimeout(finalTimer); clearTimeout(winSfxTimer); // окно и фанфара прошлого финала не всплывают поверх нового прокрута
    spinningSid = spin.sid;
    curSpin = spin;
    const byId = new Map(state.films.map(f => [f.id, f]));
    wheel.setItems(spin.snapshot.filter(s => byId.has(s.id)).map(s => wheelItem(byId.get(s.id), s.weight)), { snap: true });
    const elapsed = Date.now() + serverOffset - spin.startedAt;
    $$('.modal.winner').forEach(closeModal);
    stopCountdown();
    clearOut();
    endDrama();
    setStage(spin.stage);
    // музыку заставки финала грузим заранее, с полуфинала: к финалу она уже готова и стартует вместе с картинкой
    if (settings.sound && (spin.stage === 'semi' || spin.stage === 'final')) Sfx.preload(FIN_SONG);
    // глава этапа (топ-15, топ-5): сервер дал под неё паузу перед стартом, колесо трогается, когда она отыграла.
    // Зашедший посреди паузы главу не видит, если от неё остались крохи
    if (spin.chapter === 'Топ-5') {
      // топ-5: короткая заставка, под ней «Парад пятёрки»; зашедший посреди паузы видит только парад
      const title = -elapsed > 5500;
      if (title) showChapter(spin.chapter, CHAPTER_SUB[spin.chapter], 'top', true);
      showParade(spin, -elapsed, title ? 1500 : 150);
    } else if (spin.chapter && -elapsed > 3450) showChapter(spin.chapter, CHAPTER_SUB[spin.chapter] || '', spin.left > 5 ? 'mid' : 'top');
    if (elapsed < 0) {
      if (!spin.chapter) musicOff(); // перед стартом тишина и отсчёт; на главе музыка серии не прерывается
      if (spin.stage === 'final') showFinale(spin);
      startCountdown(spin);
    } else {
      musicOn(spin.stage);
      launchAt(spin, elapsed);
      setCine(true);
    }
    if (spin.stage === 'final') {
      heartTimer = setInterval(() => {
        if (!wheel.anim || !(wheel.speed > 0 && wheel.speed < 0.35)) return;
        if (settings.sound) Sfx.heart();
        heartFx();
      }, 860);
    }
    // зашедший, когда колесо уже стоит, остановку не видит: без вспышки и осколков
    const live = elapsed < spin.duration * 1000;
    wheel.spin(spin, state.angle, elapsed, () => {
      if (live) landFx();
      $('#now').classList.remove('fast'); // короткий прокрут мог встать, не дойдя до медленного хода
      doneSid = spin.sid; // сервер закрывает прокрут чуть позже: его state с этим же spin не перезапускает колесо
      spinningSid = null;
      curSpin = null;
      clearInterval(heartTimer); heartTimer = null;
      // в серии музыка играет и между прокрутами, выключается, когда серия закончилась
      if (!state.series) musicOff();
      if (!state.spin || state.spin.sid === spin.sid) {
        state.angle = Wheel.endAngle(spin);
        // если итог уже пришёл (вкладка была свёрнута), сразу показываем актуальное колесо
        if (!state.spin) syncWheel();
      }
      // после финала фокус держится до окна победителя; между прокрутами серии этап не сбрасывается — комната не мигает
      setTimeout(() => { if (!spinningSid && !(state.series && spin.stage !== 'final')) setStage(null); }, spin.stage === 'final' ? 1700 : 0);
      setAmbient(wheel.items[wheel.currentIndex()]);
      paintFilm(wheel.items[wheel.currentIndex()], true);
      // в серии управление не возвращается между прокрутами, иначе прыгало бы каждые несколько секунд
      if (!state.series || spin.stage === 'final') setCine(false);
      render();
    });
    render();
  }

  function startCountdown(spin) {
    // пауза под главу — не отсчёт: без сигналов; у заставки финала своя музыка, сигналы бы в неё врезались
    const quiet = Boolean(spin.chapter) || spin.stage === 'final';
    const step = () => {
      const left = spin.startedAt - (Date.now() + serverOffset);
      if (left <= 0) {
        stopCountdown();
        hideFinale();
        if (!quiet) beep(true);
        musicOn(spin.stage);
        launchAt(spin);
        setCine(true);
        render();
        return;
      }
      const sec = Math.ceil(left / 1000);
      if (sec !== countdown) {
        countdown = sec;
        if (!quiet) beep(false);
        render();
        const b = $('#spinBtn');
        b.classList.remove('beat'); void b.offsetWidth; b.classList.add('beat');
      }
    };
    countdownTimer = setInterval(step, 50);
    step();
  }
  function stopCountdown() {
    clearInterval(countdownTimer);
    countdownTimer = null;
    countdown = null;
  }

  // ---- результат ----
  let finalTimer = null, winSfxTimer = null;
  function showResult(msg) {
    const f = msg.film;
    if (!f) return;
    if (msg.mode !== 'elimination' && settings.music) { clearTimeout(winSfxTimer); winSfxTimer = setTimeout(() => Sfx.win(), msg.mode === 'final' ? 1700 : 0); }
    if (msg.mode === 'elimination') {
      if (settings.sound) Sfx.out();
      flashOut(f);
      // на разгоне хватает зачёркнутого названия и падающего постера, окно — когда осталось от двух до пяти.
      // В финале окна нет: проигравший падает, а победитель следом вылетает из открытого колеса
      const withModal = settings.showOut && msg.left <= 5 && msg.left > 1;
      hitWheel(withModal ? null : f);
      if (!withModal) return;
      showWin(f, 'out', msg.left);
      if (msg.left > 1) setTimeout(() => { if ($('#winDetail').dataset.id === f.id) closeModal('#winModal'); }, 2300);
    } else if (msg.mode === 'final') {
      clearTimeout(finalTimer);
      finalTimer = setTimeout(() => showWin(f, 'win'), 1700);
    } else showWin(f, 'win');
  }

  function showWin(f, kind, left) {
    const card = $('#winModal .win-card');
    card.classList.toggle('out', kind === 'out');
    // победитель — на весь экран, как страница фильма; выбывший — небольшой карточкой
    $('#winModal').classList.toggle('full', kind === 'win');
    $('#winDetail').dataset.id = f.id;
    const label = kind === 'out' ? `Выбывает${left > 1 ? `, осталось ${left}` : ''}` : 'Сегодня смотрим';
    // победа в стиле автора: его аватар с рамкой и ник с эффектом, его фон профиля — светом сверху, свечение — его цветом
    const win = kind === 'win', author = personOf(f), ap = prof(author), aname = f.addedBy || 'Без имени';
    const ac = win && authorColor(author), det = $('#winDetail');
    if (ac) det.style.setProperty('--glow', `color-mix(in srgb, ${ac} 55%, transparent)`); else det.style.removeProperty('--glow');
    // фон победителя — заливка цветом его постера (style.css .win-flood); свечение постера тоже его цветом, если у автора нет своего
    const paint = h => {
      det.style.setProperty('--wc', h == null ? '#24232E' : `hsl(${h} 68% 36%)`);
      if (!ac) { if (h == null) det.style.removeProperty('--glow'); else det.style.setProperty('--glow', `hsl(${h} 85% 58% / .5)`); }
    };
    if (win) {
      if (!f.poster) paint(hue(f.title));
      else {
        const url = pimg(f.poster);
        paint(hueCache.get(url) ?? null); // тон обычно уже посчитан: постер только что был под стрелкой
        if (!hueCache.has(url)) posterHue(url).then(h => { if (det.dataset.id === f.id) paint(h); });
      }
    }
    const bg = f.poster ? `<div class="win-bg" style="--img:url('${esc(pimg(f.poster))}')"></div>` : '';
    // фоном — трейлер без звука (у ролика с YouTube — сам ролик); победная и общая музыка играют как обычно.
    // Не грузим, если в браузере включена экономия трафика или «уменьшить движение»
    const tk = win && !reduceMotion && !navigator.connection?.saveData && (f.trailer || (f.source === 'youtube' ? f.sourceId.slice(3) : ''));
    det.innerHTML = `
      ${win ? `<div class="win-flood"><i></i>${bg}${tk ? '<div class="win-trailer"><div id="winTrailer"></div></div>' : ''}</div>` : bg}
      ${win && ap.banner && ap.banner !== 'none' ? `<div class="win-banner bn-box bn-${esc(ap.banner)}"></div>` : ''}
      <div class="win-inner">
        ${f.poster ? `<img src="${esc(pimg(f.poster))}" alt="">` : `<div class="noposter" style="${posterStyle(f)}"><span>${esc(f.title)}</span></div>`}
        <div>
          <div class="win-label">${label}</div>
          <div class="win-title">${esc(f.title)}</div>
          ${win ? `<div class="win-by">${avaHtml(author, aname, ap, avatarFor(author), 'win-ava')}<span><small>Добавил(а)</small>${nick(author, aname, ap)}</span></div>` : ''}
          ${facts(f, !win)}
          ${kind === 'win' && f.overview ? `<p>${esc(f.overview)}</p>` : ''}
          ${kind === 'win' ? `<div class="detail-actions">
            ${f.url ? `<a class="btn btn-primary" href="${esc(f.url)}" target="_blank" rel="noopener">${f.source === 'youtube' ? 'Открыть на YouTube' : 'Открыть страницу фильма'}</a>` : ''}
            ${watchBtn(f)}
            ${trailerBtn(f)}
            ${kpBtn(f)}
            ${state.films.some(x => x.id === f.id) && canDelete(f) ? `<button class="btn btn-ghost" data-remove="${esc(f.id)}">Убрать из колеса</button>` : ''}
          </div>` : ''}
        </div>
      </div>`;
    if (win) inkMask($('#winDetail .win-flood'));
    openModal('#winModal');
    // победитель вырастает из сектора под стрелкой: постер летит из колеса на своё место, текст проявляется следом (CSS),
    // название собирается из полос, как на заставках
    if (kind === 'win' && !reduceMotion) {
      wheelFlight($('#winDetail .win-inner > img, #winDetail .win-inner > .noposter'), wheelPoint(), { duration: 1000, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' });
      sliceIn($('#winDetail .win-title'), { delay: 430, dur: 820 });
    }
    // трейлер проявляется, только когда видео действительно пошло: у кого YouTube не открывается, остаётся заливка с постером.
    // Трейлер начинаем с 5-й секунды, там обычно уже нет заставки с возрастным рейтингом
    if (tk) loadYT(() => {
      const host = $('#winTrailer');
      if (!host || det.dataset.id !== f.id) return; // пока грузился плеер, окно сменилось
      const box = host.parentNode;
      new YT.Player(host, {
        videoId: tk,
        playerVars: { autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: tk, playsinline: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3, start: f.trailer ? 5 : 0 },
        events: {
          onReady: e => { e.target.mute(); e.target.playVideo(); },
          onStateChange: e => { if (e.data === YT.PlayerState.PLAYING) box.closest('.win-flood')?.classList.add('playing'); },
        },
      });
    });
    $('#winDetail [data-remove]')?.addEventListener('click', async e => {
      await removeFilm(e.currentTarget.dataset.remove);
      closeModal('#winModal');
    });
  }

  function facts(f, withBy = true) {
    const parts = [];
    if (f.year) parts.push(`<span><b>${esc(f.year)}</b></span>`);
    if (f.runtime) parts.push(`<span><b>${fmtRuntime(f.runtime)}</b></span>`);
    if (f.rating) parts.push(`<span>Рейтинг <b>${esc(f.rating)}</b></span>`);
    if (f.genres?.length) parts.push(`<span>${esc(f.genres.join(', '))}</span>`);
    if (f.addedBy && withBy) parts.push(`<span>Добавил(а) <button class="person" data-person="${esc(personOf(f))}" data-name="${esc(f.addedBy)}">${esc(f.addedBy)}</button></span>`);
    return parts.length ? `<div class="facts">${parts.join('')}</div>` : '';
  }

  // ---- итоги месяца: истории на весь экран, как Wrapped (style.css .recap, данные — server.js recap) ----
  // Каждая история — один факт: крупное число со счётом или постер, заголовок в две строки (факт и пояснение).
  // Листаются сами (полоска сверху), нажатием справа и слева или стрелками; удержание ставит на паузу
  const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
  const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
  const DAYS_IN = ['В воскресенье', 'В понедельник', 'Во вторник', 'В среду', 'В четверг', 'В пятницу', 'В субботу'];
  const monthKey = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 7); // по Москве, как на сервере
  const prevMonthKey = () => { const d = new Date(Date.now() + 3 * 3600e3); d.setUTCDate(0); return d.toISOString().slice(0, 7); };
  const fmtN = (v, d = 0) => v.toFixed(d).replace('.', ',');
  const times = n => `${n} ${plural(n, 'раз', 'раза', 'раз')}`;
  let rc = null; // { data, slides, i }

  function rcSlides(d) {
    const m = Number(d.month.slice(5)) - 1, S = [];
    const name = pid => d.names?.[pid] || 'Без имени';
    const who = pid => `<figure class="rc-who">${avaHtml(pid, name(pid), prof(pid), avatarFor(pid), 'rc-ava')}<figcaption>${nick(pid, name(pid))}</figcaption></figure>`;
    const poster = c => `<span class="rc-poster" style="${posterStyle(c)}">${c.poster ? '' : initial(c.title)}</span>`;
    const q = c => `«${esc(c.title)}»`;
    // num — число со счётом (d знаков после запятой), big — крупная надпись без счёта, art — картинка справа
    const card = (h1, h2, { num, dec = 0, unit = '', big = '', art = '' } = {}) => `<div class="rc-layout${art ? '' : ' solo'}"><div class="rc-text">`
      + (num != null ? `<b class="rc-num" data-v="${num}" data-d="${dec}">${fmtN(num, dec)}</b>` : big ? `<b class="rc-big">${big}</b>` : '')
      + (unit ? `<span class="rc-unit">${unit}</span>` : '')
      + `<h2 class="rc-h"><span><i>${h1}</i></span>${h2 ? `<span class="m"><i>${h2}</i></span>` : ''}</h2></div>`
      + (art ? `<div class="rc-art">${art}</div>` : '') + '</div>';
    // фон истории: тон постера (подставится, когда посчитается), цвет ника человека или спокойный тёмный из палитры
    const pal = ['#2B2163', '#5A1E3E', '#173F55', '#4F3415', '#1D4B33', '#3D1F5C'];
    let pi = 0;
    const calm = () => pal[pi++ % pal.length];
    const tone = pid => { const c = authorColor(pid); return c ? `color-mix(in srgb, ${c} 40%, #0B0A10)` : `hsl(${hue(name(pid))} 42% 24%)`; };
    const add = (html, bg, posterUrl = '') => S.push({ html, bg, poster: posterUrl });
    const films = n => `${n} ${plural(n, 'фильм', 'фильма', 'фильмов')}`;

    // открывающая: «Итоги октября» крупно (итоги всегда за прошедший месяц, server.js)
    add(`<div class="rc-intro"><h1 class="rc-title"><span><i>Итоги</i></span><span><i>${MONTHS[m]}</i></span></h1>
      <p class="rc-sub">${esc(state.name)}</p></div>`, '#1A1433');
    if (!d.count && !d.spins) {
      add(card(`В ${MONTHS_IN[m]} колесо отдыхало`, 'Фильмов в этом месяце не выбирали'), calm());
      return S;
    }
    const hrs = Math.round(d.minutes / 60);
    if (d.count) add(card(plural(d.count, 'фильм посмотрели', 'фильма посмотрели', 'фильмов посмотрели'), [hrs && `${hrs} ${plural(hrs, 'час', 'часа', 'часов')} кино`, d.spins && `${d.spins} ${plural(d.spins, 'прокрут', 'прокрута', 'прокрутов')} колеса`].filter(Boolean).join(', '), { num: d.count }), calm());
    if (d.films.length >= 3) add(`<div class="rc-wall-wrap"><h2 class="rc-h"><span><i>Вот что мы смотрели</i></span><span class="m"><i>${films(d.count)} в ${MONTHS_IN[m]}</i></span></h2>
      <div class="rc-wall">${d.films.slice(0, 24).map((f, i) => `<span class="rc-poster" style="${posterStyle(f)};--i:${i}">${f.poster ? '' : initial(f.title)}</span>`).join('')}</div></div>`, calm());
    if (d.king) add(card(d.king.pids.length > 1 ? 'Короли колеса' : 'Король колеса', `${d.king.pids.length > 1 ? 'У каждого фильмы' : 'Фильмы'} выпадали ${times(d.king.n)} из ${d.count}`,
      { art: `<div class="rc-pair">${d.king.pids.slice(0, 3).map(who).join('')}</div>` }), tone(d.king.pids[0]));
    if (d.best) add(card('Фильм месяца', `${q(d.best)}, оценка от ${d.best.n} ${plural(d.best.n, 'человека', 'человек', 'человек')}`, { num: d.best.avg, dec: 1, art: poster(d.best) }), calm(), d.best.poster);
    if (d.split) add(card('Самый спорный', `${esc(name(d.split.lo.pid))} поставил(а) ${d.split.lo.score}, а ${esc(name(d.split.hi.pid))} ${d.split.hi.score}`,
      { big: `${d.split.lo.score} и ${d.split.hi.score}`, art: poster(d.split) }), calm(), d.split.poster);
    if (d.worst) add(card('Провал месяца', `${q(d.worst)}, оценка от ${d.worst.n} ${plural(d.worst.n, 'человека', 'человек', 'человек')}`, { num: d.worst.avg, dec: 1, art: poster(d.worst) }), calm(), d.worst.poster);
    if (d.taste) add(card('Лучший вкус', 'У фильмов этого человека самые высокие оценки', { num: d.taste.avg, dec: 1, art: who(d.taste.pid) }), tone(d.taste.pid));
    if (d.critic) add(card('Строгий критик и добряк', 'Средняя оценка, которую они ставили',
      { art: `<div class="rc-duo">${[d.critic, d.kind].map(x => `<div>${who(x.pid)}<b class="rc-score">${fmtN(x.avg, 1)}</b></div>`).join('')}</div>` }), calm());
    if (d.rater) add(card('Главный оценщик', `Оценил(а) ${films(d.rater.n)} из ${d.count}`, { num: d.rater.n, art: who(d.rater.pid) }), tone(d.rater.pid));
    if (d.twins) add(card('Кино-близнецы', `Оценки расходятся в среднем на ${fmtN(d.twins.diff, 1)} балла`, { num: d.twins.diff, dec: 1, art: `<div class="rc-pair">${who(d.twins.a)}${who(d.twins.b)}</div>` }), calm());
    if (d.rivals) add(card('Антиподы', `Оценки расходятся в среднем на ${fmtN(d.rivals.diff, 1)} балла`, { num: d.rivals.diff, dec: 1, art: `<div class="rc-pair">${who(d.rivals.a)}${who(d.rivals.b)}</div>` }), calm());
    if (d.genre) add(card('Жанр месяца', `${films(d.genre.n)} из ${d.count}`, { big: esc(d.genre.name[0].toUpperCase() + d.genre.name.slice(1)) }), calm());
    if (d.era) {
      const gap = Number(d.era.new.year) - Number(d.era.old.year);
      add(card('Машина времени', `Между самым старым и самым новым фильмом месяца`, { num: gap, unit: plural(gap, 'год', 'года', 'лет'),
        art: `<div class="rc-years">${[d.era.old, d.era.new].map(c => `<figure>${poster(c)}<b>${esc(c.year)}</b></figure>`).join('')}</div>` }), calm(), d.era.old.poster);
    }
    if (d.longest) add(card('Марафон', `${q(d.longest)}, самый длинный фильм месяца`, { big: fmtRuntime(d.longest.runtime), art: poster(d.longest) }), calm(), d.longest.poster);
    if (d.waited) add(card('Долгожитель', `Столько ${q(d.waited)} ждал на колесе, прежде чем выпасть`, { num: d.waited.days, unit: plural(d.waited.days, 'день', 'дня', 'дней'), art: poster(d.waited) }), calm(), d.waited.poster);
    if (d.voted) add(card('Голос народа', `За ${q(d.voted)} было больше всех голосов, когда он выпал`, { num: d.voted.n, unit: plural(d.voted.n, 'голос', 'голоса', 'голосов'), art: poster(d.voted) }), calm(), d.voted.poster);
    if (d.runnerUp) add(card('Вечно второй', `${q(d.runnerUp)} дошёл до финала и проиграл`, { num: d.runnerUp.n, unit: plural(d.runnerUp.n, 'раз', 'раза', 'раз'), art: poster(d.runnerUp) }), calm(), d.runnerUp.poster);
    if (d.firstOut) add(card('Первый на вылет', `${q(d.firstOut)} вылетал из колеса первым`, { num: d.firstOut.n, unit: plural(d.firstOut.n, 'раз', 'раза', 'раз'), art: poster(d.firstOut) }), calm(), d.firstOut.poster);
    if (d.late) add(card('Ночной сеанс', `Так поздно выбрали ${q(d.late)}`, { big: d.late.time, art: poster(d.late) }), '#14183A', d.late.poster);
    if (d.weekday) add(card('Любимый день', `${DAYS_IN[d.weekday.day]} выбирали ${times(d.weekday.n)}`, { big: DAYS[d.weekday.day] }), calm());
    if (d.spinner) add(card('Рука на кнопке', 'Чаще всех жал(а) «Крутить»', { num: d.spinner.n, unit: plural(d.spinner.n, 'раз', 'раза', 'раз'), art: who(d.spinner.pid) }), tone(d.spinner.pid));
    if (d.reacts) {
      add(card('Болельщики', `Больше всех болел(а) ${esc(name(d.reacts.fan.pid))}, ${d.reacts.fan.n} ${plural(d.reacts.fan.n, 'реакция', 'реакции', 'реакций')}`,
        { num: d.reacts.total, unit: plural(d.reacts.total, 'реакция', 'реакции', 'реакций'), art: `<span class="rc-emoji">${RX[d.reacts.kind] || $('[data-rx="crow"] svg')?.outerHTML || ''}</span>` }), calm());
      if (d.reacts.crows >= 3) add(card('КАР!', 'Столько раз за месяц прилетала ворона', { num: d.reacts.crows, art: `<span class="rc-emoji">${$('[data-rx="crow"] svg')?.outerHTML || ''}</span>` }), '#101014');
    }
    if (d.chat) add(card('Болтун месяца', `${d.chat.n} из ${d.chat.total} сообщений в чате`, { num: d.chat.n, unit: plural(d.chat.n, 'сообщение', 'сообщения', 'сообщений'), art: who(d.chat.pid) }), tone(d.chat.pid));
    if (d.music) add(card('Саундтрек месяца', `«${esc(d.music.track.title)}» играл ${times(d.music.track.n)}`,
      { num: d.music.plays, unit: plural(d.music.plays, 'трек сыграл', 'трека сыграло', 'треков сыграло'),
        art: `<figure class="rc-track"><img src="${esc(pimg(`https://i.ytimg.com/vi/${d.music.track.vid}/hqdefault.jpg`))}" alt="">${d.music.dj ? `<figcaption>Чаще всех музыку ставил(а) ${esc(d.music.dj.name)}</figcaption>` : ''}</figure>` }), calm());
    if (d.youtube >= 2) add(card('Ролики вместо кино', 'Столько раз колесо выбрало видео с YouTube', { num: d.youtube }), '#4A1414');
    add(card(`До встречи в ${MONTHS_IN[(m + 1) % 12]}`, 'Колесо уже ждёт новые фильмы'), '#1A1433');
    return S;
  }
  // число набегает до значения за 1,3 с с замедлением к концу
  function countUp(el) {
    const v = Number(el.dataset.v), dec = Number(el.dataset.d), t0 = performance.now();
    if (reduceMotion) return;
    (function step(now) {
      const k = Math.min(1, (now - t0) / 1300);
      el.textContent = fmtN(v * (1 - (1 - k) ** 3), dec);
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    })(t0);
  }
  function rcShow(i) {
    const s = rc?.slides[i];
    if (!s) return;
    rc.i = i;
    const box = $('#recapModal');
    $('#rcStage').innerHTML = `<section class="rc-slide">${s.html}</section>`;
    box.style.setProperty('--rc-bg', s.bg);
    if (s.poster) posterHue(pimg(s.poster)).then(h => { if (rc?.i === i && h != null) box.style.setProperty('--rc-bg', `hsl(${h} 55% 26%)`); });
    $$('#rcBars i').forEach((b, k) => { b.className = k < i ? 'done' : k === i ? 'on' : ''; });
    const bar = $('#rcBars i.on b');
    bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; // та же история заново (открыли итоги ещё раз) — полоска с нуля
    $$('#rcStage .rc-num').forEach(countUp);
  }
  async function openRecap() {
    let data;
    try { data = await api(`/rooms/${roomId}/recap`); }
    catch (e) { toast(e.message, true); return; }
    rc = { data, slides: rcSlides(data), i: 0 };
    $('#rcBars').innerHTML = rc.slides.map(() => '<i><b></b></i>').join('');
    if ($('#recapModal').hidden) openModal('#recapModal');
    rcShow(0);
  }
  $('#recapBtn').addEventListener('click', () => openRecap());
  $('#recapChip').addEventListener('click', () => openRecap());
  $('#rcNext').addEventListener('click', () => (rc && rc.i < rc.slides.length - 1 ? rcShow(rc.i + 1) : closeModal('#recapModal')));
  $('#rcPrev').addEventListener('click', () => rc && rcShow(Math.max(0, rc.i - 1)));
  $('#rcBars').addEventListener('animationend', e => { if (rc && e.target.closest('i.on') && rc.i < rc.slides.length - 1) rcShow(rc.i + 1); });
  // удержание — пауза, как в историях
  $('#recapModal').addEventListener('pointerdown', () => $('#recapModal').classList.add('hold'));
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => $('#recapModal').addEventListener(t, () => $('#recapModal').classList.remove('hold')));
  document.addEventListener('keydown', e => {
    if ($('#recapModal').hidden || !rc) return;
    if (e.key === 'ArrowRight') $('#rcNext').click();
    else if (e.key === 'ArrowLeft') $('#rcPrev').click();
  });

  // ---- Kodik: смотрим выпавший фильм прямо на сайте ----
  // Плеер встраиваем страницей find-player: Kodik сам подписывает домен, ключ не нужен.
  // Что в базе есть (озвучки, качество, сериал ли) спрашиваем у сервера через kodikwrapper.
  let watchId = null;
  const filmById = id => state?.films.find(f => f.id === id) || state?.history.find(h => h.film.id === id)?.film;
  async function openWatch(id, by) {
    const f = filmById(id);
    if (!f) return;
    watchId = id;
    $('#watchLabel').textContent = by ? `${by} включил(а) для всех` : 'Смотрим в Kodik';
    $('#watchTitle').textContent = f.title + (f.year ? ` (${f.year})` : '');
    $('#watchFrame').innerHTML = '<div class="watch-msg">Ищем в Kodik…</div>';
    $('#watchBar').innerHTML = '';
    $('#watchAll').hidden = true;
    openModal('#watchModal');
    // ролик с YouTube смотрим плеером YouTube, Kodik тут не нужен; «Включить всем» работает так же
    if (f.source === 'youtube') {
      if (!by) $('#watchLabel').textContent = 'Смотрим на YouTube';
      $('#watchFrame').innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(f.sourceId.slice(3))}?autoplay=1&rel=0&playsinline=1" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
      $('#watchBar').innerHTML = `<a class="btn btn-ghost" href="${esc(f.url)}" target="_blank" rel="noopener">Открыть на YouTube</a>`;
      $('#watchAll').dataset.film = f.id;
      $('#watchAll').hidden = Boolean(by);
      return;
    }
    let data;
    try {
      data = await api(`/rooms/${roomId}/kodik/${id}?cid=${encodeURIComponent(me.cid)}`);
    } catch (e) {
      if (watchId === id) $('#watchFrame').innerHTML = `<div class="watch-msg">${esc(e.message)}</div>`;
      return;
    }
    if (watchId !== id) return; // пока искали, открыли другой фильм
    renderWatch(f, data, by);
  }
  function renderWatch(f, data, by) {
    const items = data.items || [];
    const found = Boolean(data.find) && !(data.api && !items.length);
    if (!data.find) {
      $('#watchFrame').innerHTML = `<div class="watch-msg">Kodik ищет фильм по номеру на Кинопоиске или IMDb, а у «${esc(f.title)}» его нет.<span>Добавьте фильм через поиск — номер подтянется сам.</span></div>`;
    } else if (!found) {
      $('#watchFrame').innerHTML = `<div class="watch-msg">В базе Kodik этого фильма нет.<span>Остаётся трейлер и свой способ посмотреть.</span></div>`;
    } else {
      $('#watchFrame').innerHTML = `<iframe src="https://kodikplayer.com/find-player?${new URLSearchParams(data.find)}" allow="autoplay *; fullscreen *; encrypted-media *" allowfullscreen></iframe>`;
    }
    const serial = items.find(i => i.serial);
    const bar = [];
    if (items.length) bar.push(`<span class="watch-tr">${items.slice(0, 6).map(i => `<i>${esc(i.translation)}${i.subs ? ' · субтитры' : ''}${i.quality ? ` · ${esc(i.quality)}` : ''}</i>`).join('')}</span>`);
    if (serial) bar.push(`<span>Сериал${serial.seasons ? `, сезонов ${serial.seasons}` : ''}${serial.episodes ? `, серий ${serial.episodes}` : ''}.</span>`);
    if (found) bar.push('<span class="m">Озвучку, качество, серию и полный экран переключает сам плеер Kodik.</span>');
    bar.push(`<a class="btn btn-ghost" href="${esc(kpUrl(f))}" target="_blank" rel="noopener">На Кинопоиске</a>`);
    $('#watchBar').innerHTML = bar.join('');
    $('#watchAll').dataset.film = f.id;
    $('#watchAll').hidden = !found || Boolean(by);
  }
  $('#watchAll').addEventListener('click', async e => {
    const id = e.currentTarget.dataset.film;
    if (!id) return;
    try {
      await api(`/rooms/${roomId}/kodik/${id}`, { method: 'POST', body: { cid: me.cid, by: me.name } });
      toast('Плеер открылся у всех в комнате');
    } catch (err) { toast(err.message, true); }
  });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-watch]');
    if (t) { e.stopPropagation(); openWatch(t.dataset.watch); }
  }, true);

  // ---- отрисовка ----
  // Смена режима (колесо, караоке, игра) — с анимированным переходом, если браузер умеет View Transitions.
  let lastMode = null;
  let vtBusy = false;
  // меняется на лету: человек включил «уменьшить движение» в системе, пока комната открыта
  const rmQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduceMotion = rmQuery.matches;
  rmQuery.addEventListener?.('change', e => { reduceMotion = e.matches; });
  function render() {
    if (!state) return;
    const mode = state.quiz ? 'quiz' : state.karaoke ? 'karaoke' : 'wheel';
    const prev = lastMode;
    lastMode = mode;
    if (prev && prev !== mode && document.startViewTransition && !reduceMotion) {
      document.documentElement.dataset.vt = prev === 'wheel' ? 'enter' : mode === 'wheel' ? 'exit' : 'swap';
      // плеер YouTube создаём уже после перехода: его загрузка посреди анимации даёт рывки
      vtBusy = true;
      const t = document.startViewTransition(() => renderNow());
      t.finished.finally(() => { delete document.documentElement.dataset.vt; vtBusy = false; syncMusic(); });
      return;
    }
    renderNow();
  }
  // новые фильмы в списке появляются с подскоком; при первой отрисовке — без анимации
  let seenFilms = null;
  // список фильмов: шапки групп и строки по ключу, создаются один раз и дальше правятся точечно
  const groupEls = new Map(), rowEls = new Map();
  const mkEl = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
  const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  const setAttr = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
  // строка-сгиб над теми, кто сегодня не участвует: их группы свёрнуты под неё, раскрываются по нажатию (выбор помнится)
  let offOpen = ls.get('offOpen', false);
  const offFold = mkEl(`<div class="r gh hv group-head off-fold" role="button" tabindex="0"><i class="hb"></i><span class="ld g-offld">${ICON.eyeOff}</span><b class="l1" title="Не участвуют сегодня">Не участвуют</b><span class="l2"><span class="i"></span></span><span class="n1"></span><span class="n2"></span><span class="ac">${ICON.chev}</span></div>`);
  function renderNow() {
    if (!state) return;
    $('#roomTitle').textContent = $('#roomTitleM').textContent = state.name;
    syncProvider();
    const spinning = Boolean(spinningSid || state.spin);
    // колесо стоит и серии нет — управление на месте (и при первом заходе въезжает шторками)
    if (!spinning && !state.series) setCine(false);
    // первая неделя месяца и в прошлом что-то выпадало: в шапке сцены плашка «Итоги октября», после просмотра тоже остаётся
    const pm = prevMonthKey();
    const chip = new Date(Date.now() + 3 * 3600e3).getUTCDate() <= 7 && state.history.some(h => monthKey(h.at) === pm);
    vis($('#recapChip'), chip);
    if (chip) $('#recapChip').textContent = `Итоги ${MONTHS[Number(pm.slice(5)) - 1]}`;
    const active = activeFilms();
    const W = chanceWeights(active);
    const total = active.reduce((s, f) => s + W.get(f.id), 0);
    $('#peekSub').textContent = active.length === state.films.length ? `${state.films.length} ${plural(state.films.length, 'фильм', 'фильма', 'фильмов')}` : `${active.length} на колесе из ${state.films.length}`;
    const amOwner = Boolean(state.owner) && state.owner === myPid();
    const out = new Set(state.eliminated);
    const watched = watchedIds();

    const used = myVotesUsed(), R = rules(), vMax = votesMax(myPid()), vWin = bonusVotesOf(myPid());
    // голоса — служебной строкой: точки (бонусные — контуром), «осталось/всего», объяснение в подсказке
    const vLeft = Math.max(0, vMax - used);
    setHTML($('#myVotes'), `<span class="dots">${Array.from({ length: vMax }, (_, i) => `<i class="${i < vLeft ? 'on' : ''}${i >= R.votes ? ' bn' : ''}"></i>`).join('')}</span><b>${vLeft}/${vMax}</b>`);
    $('#myVotes').setAttribute('aria-label', `Ваши голоса: ${vLeft} из ${vMax}`);
    renderCoins();
    $('#myVotes').dataset.tt = `Ваши голоса. Сердечко у фильма — ваш голос: около +${R.points ?? 4}% колеса этому фильму, на фильм не больше одного своего.${vLeft ? '' : ' Голос можно снять и отдать другому.'}`
      + (vWin > 0 ? ` +${vWin} ${plural(vWin, 'голос', 'голоса', 'голосов')} за ${vWin >= 4 ? 'оценку 10' : 'хорошую оценку'} вашего фильма.` : vWin < 0 ? ` На ${-vWin} ${plural(-vWin, 'голос', 'голоса', 'голосов')} меньше за низкую оценку вашего фильма.` : '');

    // бонус или штраф человека — значком под его долей, подробности в подсказке
    const modChip = pid => {
      const m = state.modifiers?.[pid];
      if (!m || m.factor === 1) return '';
      const bv = bonusVotesOf(pid);
      const tip = `${m.factor > 1 ? 'Бонус' : 'Штраф'} ${fmtFactor(m.factor)} к шансам${bv > 0 ? ` и +${bv} голоса` : bv < 0 ? `, голосов всего ${votesMax(pid)}` : ''}: «${m.title}» получил среднюю ${String(m.avg).replace('.', ',')}. Действует, пока снова не выпадет фильм этого человека.`;
      return `<button type="button" class="mod-chip ${m.factor < 1 ? 'down' : 'up'}" data-tt="${esc(tip)}" aria-label="${esc(tip)}">${fmtFactor(m.factor)}</button>`;
    };
    $('#fairOn').checked = state.fair !== false;
    $('#fairOn').disabled = spinning;
    renderRate();

    $('#filmCount').textContent = state.films.length ? String(state.films.length) : '';
    vis($('#filmEmpty'), !state.films.length);
    // группы по тем, кто добавил: сначала ваши, потом остальные по числу фильмов
    const groups = new Map();
    for (const f of state.films) {
      const p = personOf(f);
      if (!groups.has(p)) groups.set(p, { pid: p, name: f.addedBy || 'Без имени', films: [] });
      groups.get(p).films.push(f);
    }
    // в группе сначала фильмы, которые сейчас крутятся, потом выбывшие, выпавшие и отсеянные фильтрами
    const onWheel = new Set(active.map(f => f.id));
    for (const g of groups.values()) {
      g.left = g.films.filter(f => onWheel.has(f.id)).length;
      g.films = [...g.films.filter(f => onWheel.has(f.id)), ...g.films.filter(f => !onWheel.has(f.id))];
      g.share = total ? g.films.reduce((a, f) => a + (W.get(f.id) || 0), 0) / total : 0;
    }
    // неучаствующие — в конце, под сгибом; среди остальных сначала ваши, потом по числу фильмов
    const ordered = [...groups.values()].sort((a, b) => isOff(a.pid) - isOff(b.pid) || (b.pid === myPid()) - (a.pid === myPid()) || b.films.length - a.films.length);
    const offGroups = ordered.filter(g => isOff(g.pid));
    const fmtShare = s => `${(s * 100).toFixed(s < 0.1 ? 1 : 0).replace('.', ',')}%`;
    // строки списка живут между обновлениями: на голос меняются текст процента, сердечко и классы, а не весь список
    const list = $('#filmList');
    const seenGroups = new Set(), seenRows = new Set();
    let prevG = null;
    for (const g of ordered) {
      if (g === offGroups[0]) {
        const wantF = prevG ? prevG.nextElementSibling : list.firstElementChild;
        if (wantF !== offFold) list.insertBefore(offFold, wantF);
        prevG = offFold;
        const names = offGroups.map(x => x.name);
        setText(offFold.querySelector('.l2 .i'), names.length > 2 ? `${names.slice(0, 2).join(', ')} и ещё ${names.length - 2}` : names.join(', '));
        setText(offFold.querySelector('.n1'), String(offGroups.length));
        setAttr(offFold, 'aria-expanded', String(offOpen));
        offFold.classList.toggle('open', offOpen);
      }
      seenGroups.add(g.pid);
      let ge = groupEls.get(g.pid);
      if (!ge) {
        ge = mkEl(`<div class="film-group"><div class="r gh hv group-head" role="button" tabindex="0"><i class="hb"></i><span class="ld g-person" title="Профиль"></span><b class="l1"></b><span class="l2"><span class="i"></span><span class="own"></span></span><span class="n1"></span><span class="n2"></span><span class="ac">${ICON.chev}</span></div><div class="g-body"><div></div></div></div>`);
        groupEls.set(g.pid, ge);
      }
      // порядок групп поправляется, только если он изменился: лишние перестановки сбрасывают наведение и анимации
      const want = prevG ? prevG.nextElementSibling : list.firstElementChild;
      if (want !== ge) list.insertBefore(ge, want);
      prevG = ge;
      const head = ge.firstElementChild, [, ld, l1, l2, n1, n2] = head.children;
      const closed = collapsed.has(g.pid), off = isOff(g.pid);
      ge.classList.toggle('closed', closed);
      ge.classList.toggle('off', off);
      ge.classList.toggle('folded', off && !offOpen);
      setAttr(head, 'data-group', g.pid);
      setAttr(head, 'aria-expanded', String(!closed));
      setAttr(head, 'title', closed ? 'Развернуть' : 'Свернуть');
      setAttr(ld, 'data-person', g.pid); setAttr(ld, 'data-name', g.name);
      const ava = avatarFor(g.pid);
      setHTML(ld, ava ? `<img class="av${frameCls(g.pid)}" style="${frameVars(g.pid)}" src="${esc(pimg(ava))}" alt="">` : `<span class="av g-ava${frameCls(g.pid)}" style="background:hsl(${hue(g.name)} 55% 42%);${frameVars(g.pid)}">${initial(g.name)}</span>`);
      setHTML(l1, `<span class="g-name" data-person="${esc(g.pid)}" data-name="${esc(g.name)}">${nick(g.pid, g.name)}</span>`);
      const n = g.films.length, nf = `${n} ${plural(n, 'фильм', 'фильма', 'фильмов')}`;
      setText(l2.firstElementChild, (g.pid === myPid() ? 'Вы · ' : '') + (off ? `не участвует · ${nf}` : g.left < n ? `${g.left} из ${n} на колесе` : nf));
      // создатель отключает человека прямо из шапки группы: кнопка на месте второй строки по наведению
      setHTML(l2.lastElementChild, amOwner ? `<button type="button" class="g-off" data-off="${esc(g.pid)}" title="${off ? 'Вернуть в колесо' : 'Отключить из колеса: сегодня его нет'}">${off ? `${ICON.eye}<span>Вернуть в колесо</span>` : `${ICON.eyeOff}<span>Не участвует сегодня</span>`}</button>` : '');
      head.classList.toggle('ow', amOwner);
      setHTML(n1, off ? `<span class="g-offtag" title="Не участвует сегодня">${ICON.eyeOff}</span>` : g.share ? fmtShare(g.share) : '—');
      setHTML(n2, off ? '' : modChip(g.pid));
      // строки фильмов группы
      const body = ge.lastElementChild.firstElementChild;
      let prevR = null;
      for (const f of g.films) {
        seenRows.add(f.id);
        let row = rowEls.get(f.id);
        if (!row) {
          row = mkEl(`<div class="r hv film" data-id="${esc(f.id)}"><i class="ld po"></i><b class="l1"></b><span class="l2"><span class="i"></span><span class="own stp"></span></span><span class="n1"></span><span class="n2"></span><span class="ac"><button class="vt" data-vote-film>${ICON.heart}<span></span></button></span></div>`);
          // новый фильм проявляется один раз: строка живёт весь вечер, и без снятия класса анимация повторялась бы при каждой перестановке
          if (seenFilms && !seenFilms.has(f.id)) { row.classList.add('fresh'); row.addEventListener('animationend', e => { if (e.target === row) row.classList.remove('fresh'); }); }
          if (wheel.curId === f.id) row.classList.add('hot');
          rowEls.set(f.id, row);
        }
        const wantR = prevR ? prevR.nextElementSibling : body.firstElementChild;
        if (wantR !== row) body.insertBefore(row, wantR);
        prevR = row;
        const seen = watched.has(f.id), gone = out.has(f.id);
        const fOff = !seen && isOff(g.pid);
        const filtered = !seen && !gone && (fOff || !matchesFilters(f));
        const dim = seen || gone || filtered;
        const share = (W.get(f.id) || 0) / total;
        const nv = (f.votes || []).length, mine = iVoted(f);
        const own = amOwner && !dim;
        row.classList.toggle('out', dim);
        row.classList.toggle('gone', gone);
        row.classList.toggle('ow', own);
        const [po, t1, t2, p1, , acc] = row.children;
        setAttr(po, 'style', posterStyle(f));
        setHTML(po, (f.poster ? '' : initial(f.title)) + (canDelete(f) ? `<button class="film-del" data-del title="Удалить">${ICON.x}</button>` : ''));
        setText(t1, f.title);
        setText(t2.firstElementChild, seen ? 'уже смотрели' : gone ? 'выбыл' : fOff ? 'автор сегодня не участвует' : filtered ? 'не подходит под фильтры' : [f.year, f.runtime && fmtRuntime(f.runtime)].filter(Boolean).join(' · '));
        // кнопки веса не пересоздаются на смену числа: иначе быстрый второй клик и фокус клавиатуры терялись
        setHTML(t2.lastElementChild, own ? `вес <button data-w="-1" title="Меньше">${ICON.minus}</button><b></b><button data-w="1" title="Больше">${ICON.plus}</button>` : '');
        if (own) setText(t2.lastElementChild.querySelector('b'), String(f.weight));
        setText(p1, dim || !total ? '—' : fmtShare(share));
        setAttr(p1, 'title', seen ? 'Уже выпадал, на колесе его нет' : 'Шанс выиграть');
        const vt = acc.firstElementChild;
        vt.classList.toggle('me', mine);
        vt.classList.toggle('has', nv > 0);
        setText(vt.lastElementChild, nv ? String(nv) : '');
        setAttr(vt, 'title', mine ? 'Снять свой голос' : `Хочу посмотреть: около +${R.points ?? 4}% колеса этому фильму`);
      }
      // фильмы, которых в группе больше нет (удалили)
      while (prevR ? prevR.nextElementSibling : body.firstElementChild) (prevR ? prevR.nextElementSibling : body.firstElementChild).remove();
    }
    for (const [pid, ge] of groupEls) if (!seenGroups.has(pid)) { ge.remove(); groupEls.delete(pid); }
    if (!offGroups.length) offFold.remove();
    for (const [id, row] of rowEls) if (!seenRows.has(id)) { row.remove(); rowEls.delete(id); }
    queueMicrotask(() => { seenFilms = new Set(state.films.map(f => f.id)); });

    $('#histCount').textContent = state.history.length ? String(state.history.length) : '';
    setHTML($('#historyList'), state.history.length
      ? state.history.slice(0, 50).map((h, i) => {
        const a = avgRating(h);
        const canRate = personOf(h.film) !== myPid() && !h.ratings?.[myPid()] && !noRateMe();
        return `<div class="r hv hist" data-h="${i}"><i class="ld po" style="${posterStyle(h.film)}">${h.film.poster ? '' : initial(h.film.title)}</i><b class="l1">${esc(h.film.title)}</b><span class="l2"><span class="i">${timeAgo(h.at)}</span>${canRate ? '<em class="rate-me">Оценить</em>' : ''}</span><span class="n1" title="Средняя оценка">${a !== null ? a.toFixed(1).replace('.', ',') : '—'}</span><span class="n2"></span><span class="ac">${ICON.right}</span></div>`;
      }).join('')
      : '<p class="note">Пока ничего. Победители будут появляться здесь.</p>');

    const btn = $('#spinBtn');
    const counting = countdown !== null;
    const locked = Boolean(state.spinLock) && !isRoomOwner();
    btn.disabled = spinning || active.length < 2 || locked;
    btn.classList.toggle('locked', locked && !spinning);
    $('#lockWrap').hidden = !isRoomOwner();
    $('#spinLockOn').checked = Boolean(state.spinLock);
    btn.classList.toggle('busy', spinning && !counting);
    btn.classList.toggle('count', counting);
    $('#spinBtn .hub-label').innerHTML = counting ? String(countdown) : spinning ? 'Крутится'
      : locked ? '<svg class="hub-lock" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
      : settings.mode === 'elimination' && state.eliminated.length ? 'Дальше' : 'Крутить';
    // на колесе нечего крутить: вместо кнопки предлагаем добавить фильмы
    const empty = !spinning && active.length === 0;
    $('#wheelEmpty').hidden = !empty;
    $('#spinBtn').hidden = empty;
    $('#now').hidden = empty;
    if (!outShown) updateNow(wheel.items[wheel.currentIndex()]);
    if (empty) $('#wheelEmptyText').textContent = state.films.length ? 'Все фильмы уже выпали или не подходят под фильтры' : 'Колесо пустое';
    $('#hubSub').textContent = counting || spinning ? '' : locked ? 'крутит создатель' : active.length < 2 ? 'нужно 2 фильма' : '';

    vis($('#stopBtn'), counting || Boolean(state.series));
    if (counting || state.series) $('#stopBtn').textContent = counting ? 'Отменить прокрут' : 'Остановить серию';
    // выбывание: «осталось N из M». На широком экране — строкой слева под фильмом, на узком — строкой с полоской под колесом
    const elimTotal = active.length + state.eliminated.length;
    const elimOn = state.eliminated.length > 0 || (spinning && (state.spin || curSpin)?.mode === 'elimination');
    const progP = elimTotal > 1 ? (state.eliminated.length / (elimTotal - 1)).toFixed(3) : 0;
    // строка появляется, когда выбывание пошло: «осталось 50 из 50» до старта ничего не говорит.
    // Название над ней не прыгает — блок держится на оси центра колеса (style.css, «под стрелкой»)
    const showLeft = elimOn && elimTotal > 1;
    vis($('#nowLeft'), showLeft);
    $('#nowLeft').style.setProperty('--p', progP);
    if (showLeft) {
      const n = $('#nowLeftN');
      roll(n, String(active.length), Number(n.textContent) > active.length ? 'down' : 'up');
      $('#nowLeftOf').textContent = String(elimTotal);
    }
    // полка: с топ-5 до финала оставшиеся фильмы стоят карточками под «Осталось» вместо полоски
    renderShelf(showLeft && active.length >= 2 && active.length <= 5 ? active : []);
    $('#stageStatus').style.setProperty('--p', progP);
    // серию остановили между прокрутами: этап выбывания больше не держим (после финала его снимает таймер окна победителя)
    if (!spinning && !state.series && document.body.dataset.stage && document.body.dataset.stage !== 'final') setStage(null);
    let prog = false; // строка под колесом — прогресс выбывания: на широком экране он уже слева, строка прячется
    if (spinning) {
      const sp = state.spin || curSpin;
      const by = sp?.by || '';
      prog = elimOn && (sp?.stage === 'final' || (!counting && sp?.mode === 'elimination'));
      $('#stageStatus').textContent = sp?.stage === 'final' ? 'Финал'
        : counting ? (by ? `${by} запускает колесо` : 'Колесо сейчас запустится')
        : sp?.stage === 'semi' ? 'Полуфинал, осталось 3'
        : sp?.mode === 'elimination' ? `Осталось ${active.length} из ${elimTotal}`
        : by ? `Крутит ${by}` : 'Колесо крутится';
    }
    vis($('#resetBtn'), state.eliminated.length > 0 && !spinning);
    const banned = Boolean(state.noAdd?.includes(myPid())) && !isRoomOwner(); // создатель запретил этому человеку добавлять
    const addClosed = (state.addLock && !isRoomOwner()) || banned || state.elimActive;
    $('#addBtn').disabled = spinning || addClosed;
    $('#wheelAddBtn').disabled = $('#addBtn').disabled;
    $('#quickSearch').disabled = $('#addBtn').disabled;
    $('#addBtn').title = state.elimActive ? 'Идёт выбывание: добавлять фильмы можно после него' : banned ? 'Создатель комнаты запретил вам добавлять фильмы' : state.addLock && !isRoomOwner() ? 'Создатель комнаты закрыл добавление фильмов' : '';
    $('#quickSearch').placeholder = $('#addBtn').disabled && $('#addBtn').title ? $('#addBtn').title : 'Фильм или ссылка на YouTube';
    $('#addLockWrap').hidden = !isRoomOwner();
    $('#ownerCtl').hidden = !isRoomOwner();
    $('#addLockOn').checked = Boolean(state.addLock);
    $('#showOutWrap').hidden = settings.mode !== 'elimination';

    const quiz = state.quiz;
    const karaoke = Boolean(state.karaoke) && !quiz;
    const stageMode = karaoke || Boolean(quiz); // сцена на всю страницу
    $('.stage').classList.toggle('karaoke-on', stageMode);
    document.body.classList.toggle('karaoke-on', stageMode);
    $('#karaokeBox').hidden = !karaoke;
    $('#navKaraoke').hidden = !karaoke;
    $('#quizBox').hidden = !quiz;
    $('#karaokeBtn').classList.toggle('on', Boolean(state.karaoke));
    $('#quizBtn').classList.toggle('on', Boolean(quiz));
    $('#funBtn').classList.toggle('has-on', Boolean(state.karaoke || quiz));
    if (karaoke) renderKaraoke();
    if (quiz) renderQuiz(quiz);
    renderFilters(spinning);

    if (!spinning) {
      prog = elimOn && active.length >= 2 && state.eliminated.length > 0;
      $('#stageStatus').textContent = active.length < 2
        ? (state.eliminated.length && active.length === 1 ? 'Остался один фильм. Чтобы начать заново, верните выбывших.'
          : state.films.length ? 'Для прокрута нужно хотя бы два фильма' : '')
        : state.eliminated.length ? `Осталось ${active.length} из ${elimTotal}`
        : locked ? 'Крутит только создатель комнаты' : '';
    }
    $('#stageStatus').classList.toggle('prog', prog && elimTotal > 1);
  }

  // ---- общая музыка из YouTube ----
  // Сервер хранит, когда трек был на нуле (startedAt) или на какой секунде пауза (pausedAt).
  // Каждый плеер считает ожидаемую позицию сам и подтягивается, если ушёл больше чем на 2,5 с.
  let yt = null, ytReady = false, ytVid = null, ytChanging = false;
  // запуски трека (vid:startedAt), которые YouTube отказался играть: этот запуск не трогаем,
  // а новый запуск того же трека (заново, с начала, после паузы) пробуем снова
  const ytBroken = new Set(), ytRetried = new Set();
  const playKey = m => `${m.vid}:${m.startedAt}`;
  let ytReloadAt = 0;
  let ytWaitAt = 0, ytBufAt = 0; // с какого момента ждём загрузки плеера и с какого трек «грузится»
  const UNMUTE = '#ytUnmute, #kUnmute, #qUnmute'; // кнопки «Слушать» в карточке музыки, караоке и игре
  function loadYT(cb) {
    if (window.YT?.Player) return cb();
    if (!loadYT.queue) {
      loadYT.queue = [];
      window.onYouTubeIframeAPIReady = () => loadYT.queue.forEach(f => f());
      const sc = document.createElement('script');
      sc.src = 'https://www.youtube.com/iframe_api';
      // YouTube не открылся (у части людей без VPN): следующая синхронизация попробует загрузить заново
      sc.onerror = () => { sc.remove(); loadYT.queue = null; };
      document.head.append(sc);
    }
    loadYT.queue.push(cb);
  }
  function ytExpected(m) {
    const pos = m.pausedAt != null ? m.pausedAt : (Date.now() + serverOffset - m.startedAt) / 1000;
    const d = m.duration || (ytReady ? yt.getDuration() : 0);
    if (d <= 1) return pos;
    // трек не повторяется: после конца сервер включит следующий или выключит музыку
    return Math.min(pos, d - 0.3);
  }
  const ytReported = new Set();
  function reportDuration(m) {
    if (!ytReady || m.duration || ytReported.has(m.vid) || ytVid !== m.vid) return;
    const d = yt.getDuration();
    if (d > 1) { ytReported.add(m.vid); api(`/rooms/${roomId}/music/duration`, { method: 'POST', body: { vid: m.vid, duration: d } }).catch(() => {}); }
  }
  function renderQueue() {
    const q = state?.queue || [];
    const m = state?.music;
    $('#ytQCount').hidden = !q.length;
    $('#ytQCount').textContent = `в очереди ${q.length}`;
    $('#ytQueueBtn').hidden = !m;
    $('#ytRestart').hidden = $('#ytStop').hidden = !m;
    $('#ytNowBtn').textContent = m ? 'Включить сейчас' : 'Включить';
    $('#ytNowBtn').className = m ? 'btn btn-ghost' : 'btn btn-primary';
    $('#ytNext').disabled = !m;
    $('#ytQueue').innerHTML = !m ? '' : q.length
      ? `<span class="label">Дальше в очереди <span class="m">${q.length}</span></span>` + q.map((t, i) => `<div class="q-item">
          <img src="https://i.ytimg.com/vi/${esc(t.vid)}/default.jpg" alt="">
          <div><b>${esc(t.title)}</b><span>${esc(t.by)}</span></div>
          ${i ? `<button type="button" class="nav-icon" data-qup="${esc(t.qid)}" title="Играть следующим"><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>` : ''}
          <button type="button" class="nav-icon" data-qrm="${esc(t.qid)}" title="Убрать из очереди"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div>`).join('')
      : '<p class="note">Очередь пуста. Треки из очереди играют по порядку, когда закончится текущий.</p>';
  }
  function ytVolume() {
    if (!ytReady) return;
    const v = Number($('#ytVol').value);
    yt.setVolume(Math.round(v));
  }
  let ytHostCur = '#ytHost';
  function syncMusic() {
    if (vtBusy) return; // догоним после перехода
    const m = state?.music;
    const hostSel = state?.quiz ? '#qHost' : state?.karaoke ? '#kHost' : '#ytHost';
    if (yt && ytHostCur !== hostSel) { yt.destroy(); yt = null; ytReady = false; ytVid = null; $(ytHostCur).innerHTML = ''; }
    vis($('#ytCard'), Boolean(m));
    $('#ytAdd').hidden = !ytChanging;
    // плеер живёт в одной панели и не переносится по странице, иначе YouTube перезагрузит видео
    const playerHere = Boolean(m) && hostSel === '#ytHost';
    $('#ytPanel').hidden = !ytChanging && !playerHere;
    $('#ytPanel').classList.toggle('open', ytChanging);
    $('#ytPanel').classList.toggle('docked', !ytChanging && playerHere);
    placeYtPanel();
    $('#ytPlayer').hidden = !playerHere;
    renderQueue();
    $$('.our-track').forEach(b => b.classList.toggle('on', b.dataset.our === m?.vid));
    vis($('#musicBtn'), !m);
    const last = state?.lastTrack;
    vis($('#ytReplay'), !m && Boolean(last));
    if (last) $('#ytReplay').title = `Сыграть ещё раз: ${last.title}`;
    if (!m) {
      if (yt) { yt.destroy(); yt = null; ytReady = false; ytVid = null; $(ytHostCur).innerHTML = ''; }
      ytWaitAt = ytBufAt = 0;
      return;
    }
    $('#ytTitle').textContent = m.title;
    $('#ytThumb').style.backgroundImage = `url("https://i.ytimg.com/vi/${encodeURIComponent(m.vid)}/mqdefault.jpg")`;
    $('#ytBy').textContent = [m.author, m.pausedAt != null ? `на паузе (${m.by})` : `включил(а) ${m.by}`].filter(Boolean).join(', ');
    $('#ytToggle').innerHTML = m.pausedAt != null
      ? '<svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
    $('#ytToggle').title = m.pausedAt != null ? 'Играть у всех' : 'Пауза у всех';
    // плеер YouTube так и не загрузился (у части людей YouTube без VPN не открывается): показываем «Слушать»,
    // нажатие пробует загрузить ещё раз; иначе карточка пишет «играет», а звука нет и непонятно почему
    if (!ytReady) {
      ytWaitAt ||= Date.now();
      if (Date.now() - ytWaitAt > 10000) $$(UNMUTE).forEach(el => { el.hidden = false; el.title = 'Плеер YouTube у вас не загрузился. Нажмите, чтобы попробовать ещё раз; если YouTube у вас не открывается без VPN, общую музыку не слышно'; });
    } else ytWaitAt = 0;
    loadYT(() => {
      if (!yt) {
        ytVid = m.vid;
        ytHostCur = hostSel;
        $(hostSel).innerHTML = '<div></div>';
        yt = new YT.Player($(hostSel).firstChild, {
          videoId: m.vid,
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, start: Math.floor(ytExpected(m)) },
          events: {
            onReady: () => { ytReady = true; ytVolume(); syncMusic(); },
            onStateChange: e => {
              // трек доиграл: сообщаем серверу, он включит следующий из очереди или выключит музыку.
              // Номер — того видео, что доиграло у нас: отставший плеер не должен сбросить у всех уже новый трек
              if (e.data === 0 && state?.music && ytVid === state.music.vid) api(`/rooms/${roomId}/music/ended`, { method: 'POST', body: { vid: ytVid } }).catch(() => {});
              if (e.data === 1 && state?.music) reportDuration(state.music);
              if (e.data === 1 && !yt.isMuted?.()) $$(UNMUTE).forEach(el => (el.hidden = true));
            },
            onError: e => {
              const m = state?.music;
              if (!m || ytVid !== m.vid || ytBroken.has(playKey(m))) return;
              const k = playKey(m);
              // первый сбой — разок перезагружаем видео: YouTube иногда отказывает случайно, а со второй попытки играет
              if (!ytRetried.has(k)) {
                ytRetried.add(k);
                setTimeout(() => { if (ytReady && state?.music && playKey(state.music) === k) yt.loadVideoById({ videoId: m.vid, startSeconds: ytExpected(state.music) }); }, 1500);
                return;
              }
              ytBroken.add(k);
              const mine = 'Этот трек у вас не запускается: YouTube не пустил его в ваш плеер. У остальных он играет';
              // видео удалено (100), запрещено встраивать (101, 150) или номер кривой (2): сервер сам проверит и пропустит трек
              // у всех, только если он правда недоступен или не играет и у других. 5 и 153 — беда только этого браузера
              if ([2, 100, 101, 150].includes(e.data)) {
                api(`/rooms/${roomId}/music/failed`, { method: 'POST', body: { vid: m.vid, cid: me.cid } })
                  .then(r => { if (r.skipped === false && state?.music && playKey(state.music) === k) toast(mine, true); }).catch(() => {});
              } else toast(mine, true);
            },
          },
        });
        return;
      }
      if (!ytReady) return;
      if (ytBroken.has(playKey(m))) return;
      const playing = yt.getVideoData?.()?.video_id;
      // чужое видео (кликнули по подсказке YouTube) возвращаем не чаще раза в 8 секунд, чтобы не мигало
      if (ytVid !== m.vid || (playing && playing !== m.vid && Date.now() - ytReloadAt > 8000)) {
        ytVid = m.vid; ytReloadAt = Date.now();
        yt.loadVideoById({ videoId: m.vid, startSeconds: ytExpected(m) });
        return;
      }
      reportDuration(m);
      const exp = ytExpected(m), cur = yt.getCurrentTime(), st = yt.getPlayerState();
      if (m.pausedAt != null) {
        // сначала встаём на место паузы, потом ставим паузу: seekTo из состояния «играет» по правилам YouTube
        // сам запускает видео, и при обратном порядке пауза срывалась — музыка играла дальше
        if (Math.abs(cur - exp) > 1) yt.seekTo(exp, true);
        if (st !== 2) yt.pauseVideo();
        $$(UNMUTE).forEach(el => (el.hidden = true));
      } else {
        const dur = m.duration || yt.getDuration() || 0;
        if (st === 0 && (!dur || exp >= dur - 1.5)) { $$(UNMUTE).forEach(el => (el.hidden = true)); return; } // доиграл, ждём сервер
        if (Math.abs(cur - exp) > 2.5) yt.seekTo(exp, true);
        if (st !== 1 && st !== 3) yt.playVideo();
        // YouTube мог запустить трек без звука: браузер не даёт звук, пока по странице не кликнули.
        // После любого клика включаем звук сами, до клика просим нажать «Слушать»
        let muted = Boolean(yt.isMuted?.());
        if (muted && navigator.userActivation?.hasBeenActive) { yt.unMute(); muted = false; }
        // грузится дольше 8 секунд (YouTube у части людей без VPN тормозит) — тоже кнопка: состояние «грузится» звука не даёт
        ytBufAt = st === 3 ? ytBufAt || Date.now() : 0;
        const stuck = Boolean(ytBufAt) && Date.now() - ytBufAt > 8000;
        $$(UNMUTE).forEach(el => {
          el.hidden = (st === 1 || st === 3) && !muted && !stuck;
          el.title = stuck ? 'Трек у вас никак не загрузится: YouTube тормозит. Нажмите, чтобы попробовать ещё раз' : 'Браузер ждёт клика, чтобы включить звук';
        });
      }
    });
  }
  setInterval(() => { if (state?.music) syncMusic(); }, 4000);
  // «Слушать»: клик разрешает звук — снимаем беззвучный режим и запускаем; если плеера нет — синхронизация загрузит его заново
  $$(UNMUTE).forEach(el => el.addEventListener('click', () => { Sfx.unlock(); if (ytReady) { yt.unMute(); yt.playVideo(); ytVolume(); } ytBufAt = 0; setTimeout(syncMusic, 600); }));
  // любой клик по странице тоже разрешает звук: если трек играл без звука или ждал разрешения — включаем сразу, без кнопки
  document.addEventListener('click', () => {
    const mu = state?.music;
    if (!ytReady || !mu || mu.pausedAt != null || ytBroken.has(playKey(mu))) return;
    if (yt.isMuted?.()) yt.unMute();
    const st = yt.getPlayerState?.();
    if (st !== 1 && st !== 3 && st !== 0) yt.playVideo();
    ytVolume();
  }, true);

  // ---- караоке: сцена с большим плеером, очередь певцов, оценки выступлений ----
  function renderKaraoke() {
    const m = state.music;
    const q = state.queue || [];
    const perfs = state.perfs || [];
    $('#kEmpty').hidden = Boolean(m);
    $('#kLabel').textContent = m ? 'Сейчас поёт' : 'Сцена свободна';
    $('#kSinger').innerHTML = m ? nick(m.singerPid || '', m.singer || m.by) : '';
    $('#kSong').textContent = m ? m.title : '';
    $('#kToggle').disabled = $('#kNext').disabled = $('#kRestart').disabled = !m;
    const last = state.lastTrack;
    $('#kAgain').hidden = Boolean(m) || !last;
    if (last && !m) $('#kAgain').innerHTML = `<span class="ka-t">Спеть ещё раз</span><span class="ka-s">${esc(last.singer || last.by)}, ${esc(last.title)}</span>`;
    if (!m) { $('#kProg').style.width = '0'; $('#kTime').textContent = ''; } // прогресс прошлой песни не оставляем
    $('#kToggle').innerHTML = !m || m.pausedAt != null
      ? '<svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
    $('#kToggle').title = m?.pausedAt != null ? 'Продолжить у всех' : 'Пауза у всех';
    const nx = q[0];
    $('#kUpNext').innerHTML = nx ? `<span>Далее</span><b>${esc(nx.singer || nx.by)}</b>` : '';
    $('#kUpNext').title = nx ? `Далее: ${nx.singer || nx.by}, ${nx.title}` : '';
    $('#kEq').parentElement.classList.toggle('playing', Boolean(m) && m.pausedAt == null);
    renderLyrics(m);
    $('#kSingerIn').placeholder = `Кто поёт (по умолчанию ${me.name || 'вы'})`;

    const perf = m?.perfId && perfs.find(p => p.perfId === m.perfId);
    if (!perf) $('#kRate').innerHTML = '';
    else {
      const list = Object.values(perf.ratings || {});
      const avg = list.length ? list.reduce((a, r) => a + r.score, 0) / list.length : null;
      const mine = perf.ratings?.[myPid()]?.score || 0;
      const it = perf.items || {};
      const thrown = ['rose', 'tomato', 'egg', 'pie'].filter(k => it[k]).map(k => `<span class="k-items-i">${THROW[k].e} ${it[k]}</span>`).join('');
      $('#kRate').innerHTML = `<span class="label">Оценка выступления ${avg !== null ? `<b>${avg.toFixed(1).replace('.', ',')}</b>` : ''}</span>${thrown ? `<div class="k-items">${thrown}</div>` : ''}
        ${perf.singerPid && perf.singerPid === myPid() ? '<p class="note">Это ваше выступление, оценивают остальные.</p>'
          : `<div class="rate-scale">${Array.from({ length: 10 }, (_, i) => `<button class="${i + 1 === mine ? 'on' : ''} ${i + 1 < 5 ? 'low' : i + 1 < 8 ? 'mid' : 'high'}" data-kscore="${i + 1}">${i + 1}</button>`).join('')}</div>`}`;
    }

    $('#kQueue').innerHTML = `<span class="label">Дальше <span class="m">${q.length || ''}</span></span>` + (q.length
      ? q.map((t, i) => `<div class="q-item">
          <img src="https://i.ytimg.com/vi/${esc(t.vid)}/default.jpg" alt="">
          <div><b>${esc(t.singer || t.by)}</b><span>${esc(t.title)}</span></div>
          ${i ? `<button type="button" class="nav-icon" data-qup="${esc(t.qid)}" title="Следующей"><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>` : ''}
          <button type="button" class="nav-icon" data-qrm="${esc(t.qid)}" title="Убрать"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div>`).join('')
      : '<p class="note">Очередь пуста.</p>');

    // звёзды вечера: средний балл певца по оценённым выступлениям
    const by = new Map();
    for (const p of perfs) {
      const sc = Object.values(p.ratings || {}).map(r => r.score);
      if (!sc.length) continue;
      const k = p.singer;
      const e = by.get(k) || { name: k, pid: p.singerPid || '', sum: 0, n: 0, songs: 0 };
      e.sum += sc.reduce((a, b) => a + b, 0) / sc.length; e.n++; e.songs++;
      by.set(k, e);
    }
    const top = [...by.values()].map(e => ({ ...e, avg: e.sum / e.n })).sort((a, b) => b.avg - a.avg).slice(0, 5);
    renderHits();
    $('#kBoard').innerHTML = top.length ? `<span class="label">Звёзды вечера</span>` + top.map((e, i) => `<div class="k-star"><i>${i + 1}</i><b>${nick(e.pid, e.name)}</b><span>${e.songs} ${plural(e.songs, 'песня', 'песни', 'песен')}</span><em>${e.avg.toFixed(1).replace('.', ',')}</em></div>`).join('') : '';
  }
  // ---- летающие сообщения: чат и версии в «Угадай мелодию» ----
  const laneFree = Array(7).fill(0);
  function flyMessage(msg) {
    if (!settings.flyChat && !msg.guess && !msg.win) return;
    const layer = $('#reactLayer');
    if (!layer || layer.childElementCount > 60) return;
    const now = performance.now();
    let lane = 0;
    for (let i = 1; i < laneFree.length; i++) if (laneFree[i] < laneFree[lane]) lane = i;
    const el = document.createElement('div');
    el.className = 'fly-msg' + (msg.win ? ' win' : msg.guess ? ' guess' : '') + (msg.close ? ' close' : '') + (msg.pid === myPid() ? ' mine' : '');
    el.style.top = `${6 + lane * 9}%`;
    el.innerHTML = `<span class="fm-n">${nick(msg.pid || '', msg.name || '')}</span><span class="fm-t">${esc(msg.text)}</span>`;
    layer.append(el);
    const dist = layer.clientWidth + el.offsetWidth + 40;
    const dur = Math.min(14, 7 + dist / 260);
    el.style.setProperty('--dist', `${dist}px`);
    el.style.animationDuration = `${dur}s`;
    laneFree[lane] = Math.max(now, laneFree[lane]) + (el.offsetWidth + 60) / dist * dur * 1000;
    el.addEventListener('animationend', () => el.remove());
  }
  $('#chatForm').addEventListener('submit', async e => {
    e.preventDefault();
    const text = $('#chatInput').value.trim();
    if (!text) return;
    $('#chatInput').value = '';
    try { await api(`/rooms/${roomId}/chat`, { method: 'POST', body: { text, cid: me.cid, by: me.name } }); }
    catch (err) { toast(err.message, true); }
  });

  // ---- «Угадай мелодию» ----
  const qzSettings = { rounds: 10, len: 15 };
  const segPick = (sel, key) => $(sel).addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    qzSettings[key] = Number(b.dataset.v);
    $$(`${sel} button`).forEach(x => x.classList.toggle('on', x === b));
    placeSeg($(sel));
  });
  segPick('#qzRoundsSeg', 'rounds');
  segPick('#qzLenSeg', 'len');
  $('#quizBtn').addEventListener('click', () => {
    if (state?.quiz && state.quiz.state !== 'final') return toast('Игра уже идёт');
    const pool = new Set([...(state?.hits || []).map(h => h.vid), ...(state?.queue || []).map(q => q.vid)]).size;
    $('#qzPool').textContent = pool >= 3
      ? `В игре ${pool} ${plural(pool, 'трек', 'трека', 'треков')}: всё, что играло в комнате (радио и караоке), и то, что стоит в очереди.`
      : 'Нужно хотя бы 3 трека, которые играли в комнате или стоят в очереди. Включите пару песен в общей музыке.';
    $('#qzStart').disabled = pool < 3;
    openModal('#quizModal');
    requestAnimationFrame(() => { placeSeg($('#qzRoundsSeg')); placeSeg($('#qzLenSeg')); });
  });
  $('#qzStart').addEventListener('click', async () => {
    Sfx.unlock();
    try { await api(`/rooms/${roomId}/quiz/start`, { method: 'POST', body: { ...qzSettings, by: me.name } }); closeModal('#quizModal'); }
    catch (e) { toast(e.message, true); }
  });
  $('#qzSkip').addEventListener('click', () => api(`/rooms/${roomId}/quiz/skip`, { method: 'POST' }).catch(e => toast(e.message, true)));
  $('#qzStop').addEventListener('click', () => {
    if (state?.quiz?.state !== 'final' && !confirm('Закончить игру у всех?')) return;
    api(`/rooms/${roomId}/quiz/stop`, { method: 'POST' }).catch(e => toast(e.message, true));
  });
  $('#qzGuess').addEventListener('submit', async e => {
    e.preventDefault();
    const text = $('#qzInput').value.trim();
    if (!text) return;
    $('#qzInput').value = '';
    Sfx.unlock();
    try {
      const r = await api(`/rooms/${roomId}/quiz/guess`, { method: 'POST', body: { text, cid: me.cid, by: me.name } });
      if (r.correct) toast(`Верно! +${r.pts}`);
      else if (r.close) toast('Почти! Попробуйте точнее');
    } catch (err) { toast(err.message, true); }
  });
  $('#qzCover').addEventListener('click', e => {
    if (e.target.closest('[data-qagain]')) { $('#quizBtn').click(); }
    if (e.target.closest('[data-qexit]')) api(`/rooms/${roomId}/quiz/stop`, { method: 'POST' }).catch(() => {});
  });
  function renderQuiz(z) {
    const rd = z.round;
    const final = z.state === 'final', playing = z.state === 'playing', reveal = z.state === 'reveal';
    $('#qzRound').textContent = final ? 'Итоги' : `${rd?.n || 0} из ${z.rounds}`;
    $('#qzSkip').hidden = final;
    $('#qzStop').textContent = final ? 'Выйти' : 'Закончить';
    const mineGuessed = rd?.guessed?.some(g => g.pid === myPid());
    $('#qzInput').disabled = !playing || mineGuessed;
    $('#qzGuess').querySelector('button').disabled = !playing || mineGuessed;
    $('#qzInput').placeholder = mineGuessed ? 'Вы уже угадали, ждём остальных' : 'Название трека или исполнитель';
    const scores = Object.entries(z.scores || {}).sort((a, b) => b[1].pts - a[1].pts);
    $('#qzScores').innerHTML = scores.length
      ? scores.map(([pid, v], i) => `<div class="k-star"><i>${i + 1}</i><b>${nick(pid, v.name)}</b><span></span><em>${v.pts}</em></div>`).join('')
      : '<p class="note">Пока никто не угадал.</p>';
    const cover = $('#qzCover');
    cover.classList.toggle('open', reveal);
    if (final) {
      const w = z.winner && z.scores[z.winner];
      setHTML(cover, `<span class="eq big" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="qz-k">Игра окончена</span><b class="qz-title">${w ? nick(z.winner, w.name) : 'Никто не угадал'}</b>${w ? `<span class="qz-sub">победитель, ${w.pts} ${plural(w.pts, 'очко', 'очка', 'очков')}</span>` : ''}<div class="qz-actions"><button class="btn btn-primary" data-qagain>Ещё игра</button><button class="btn btn-ghost" data-qexit>Выйти</button></div>`);
    } else if (playing) {
      setHTML(cover, `<span class="eq big" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="qz-k">Что это за трек?</span><b class="qz-title">Угадай мелодию</b>${rd.hint ? `<span class="qz-hint">${esc(rd.hint)}</span>` : '<span class="qz-sub">Подсказка появится ближе к концу раунда</span>'}`);
    } // в момент ответа заглушка не меняется, а плавно уходит (класс open)
    const guessed = rd?.guessed || [];
    setHTML($('#qzStatus'), reveal && rd.reveal
      ? `<span class="qz-ans">Это было: <b>${esc(rd.reveal.title)}</b></span>${rd.reveal.note ? `<em>${esc(rd.reveal.note)}</em>` : ''}${guessed.length ? `<span>Угадали: ${guessed.map(g => `${nick(g.pid, g.name)} +${g.pts}`).join(', ')}</span>` : '<span>Никто не угадал</span>'}`
      : playing && guessed.length ? `<span>Угадали: ${guessed.map(g => `${nick(g.pid, g.name)} +${g.pts}`).join(', ')}</span>` : '');
  }
  (function quizFrame() {
    requestAnimationFrame(quizFrame);
    const z = state?.quiz;
    if (!z || z.state !== 'playing' || !z.round) { if (z) { $('#qzBar').style.width = z.state === 'reveal' ? '0' : '0'; $('#qzSecs').textContent = ''; } return; }
    const now = Date.now() + serverOffset;
    const total = z.round.endsAt - z.round.startsAt;
    const left = Math.max(0, z.round.endsAt - now);
    $('#qzBar').style.width = `${left / total * 100}%`;
    $('#qzSecs').textContent = `${Math.ceil(left / 1000)} с`;
  })();

  // ---- броски: летят по дуге в точку на сцене и шлёпаются ----
  const THROW = {
    tomato: { e: '🍅', main: '#D7261E', dark: '#8E1210', spots: '#F4C542', drips: true },
    egg: { e: '🥚', main: '#F6F1E2', dark: '#E2D9BF', yolk: '#FFB21C', drips: true },
    pie: { e: '🥧', main: '#FFF3DC', dark: '#E9D2A6', spots: '#B8742E', drips: true },
    rose: { e: '🌹', main: '#E11D48', dark: '#9F1239', petals: true },
  };
  let armed = null;
  function armThrow(item) {
    armed = armed === item ? null : item;
    $$('[data-throw]').forEach(b => b.classList.toggle('armed', b.dataset.throw === armed));
    $('#throwLayer').hidden = !armed;
    $('#armedChip').hidden = !armed;
    if (armed) $('#armedChip').innerHTML = `<span>${THROW[armed].e}</span>Кликните по сцене<i aria-hidden="true">${ICON.x}</i>`;
    $('#armedChip').setAttribute('aria-label', armed ? 'Убрать бросок из рук' : '');
    if (armed) $('#throwLayer').dataset.item = THROW[armed].e;
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && armed) armThrow(armed); });
  $('#throwRow').addEventListener('click', e => {
    const b = e.target.closest('[data-throw]');
    if (!b) return;
    Sfx.unlock();
    armThrow(b.dataset.throw);
  });
  $('#armedChip').addEventListener('click', () => { if (armed) armThrow(armed); });
  // лимит проверяем сами: при перезарядке кнопка дёргается, а не сыплются уведомления
  const throwTimes = [];
  function canThrow() {
    const now = Date.now();
    while (throwTimes.length && now - throwTimes[0] > 3000) throwTimes.shift();
    if (throwTimes.length >= 5) {
      const b = $('#armedChip');
      b.classList.remove('cooldown'); void b.offsetWidth; b.classList.add('cooldown');
      return false;
    }
    throwTimes.push(now);
    return true;
  }
  $('#throwLayer').addEventListener('click', e => {
    if (!armed || !canThrow()) return;
    const st = $('.layout > .stage').getBoundingClientRect();
    const x = (e.clientX - st.left) / st.width, y = (e.clientY - st.top) / st.height;
    // попадание в видео караоке засчитывается певцу
    const kv = $('#karaokeBox:not([hidden]) .k-video')?.getBoundingClientRect();
    const onStage = Boolean(kv && e.clientX >= kv.left && e.clientX <= kv.right && e.clientY >= kv.top && e.clientY <= kv.bottom);
    api(`/rooms/${roomId}/throw`, { method: 'POST', body: { item: armed, x, y, onStage, cid: me.cid, by: me.name } }).catch(() => {});
  });
  $('#throwLayer').addEventListener('mousemove', e => {
    const l = $('#throwLayer');
    l.style.setProperty('--cx', `${e.offsetX}px`);
    l.style.setProperty('--cy', `${e.offsetY}px`);
  });

  // детерминированный «случай» по seed с сервера: у всех одинаковые брызги
  function rng(seed) { let s = seed || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  function splatSVG(item, seed) {
    const T = THROW[item], R = rng(seed);
    let out = '';
    if (T.petals) {
      for (let i = 0; i < 14; i++) {
        const a = R() * 6.283, d = 10 + R() * 60, w = 6 + R() * 7;
        out += `<ellipse cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" rx="${w.toFixed(1)}" ry="${(w * .6).toFixed(1)}" fill="${i % 3 ? T.main : T.dark}" transform="rotate(${Math.round(R() * 180)} ${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d).toFixed(1)})" opacity=".95"/>`;
      }
      return `<svg viewBox="-90 -90 180 180">${out}</svg>`;
    }
    // основное пятно — неровный многоугольник с капельками по краю
    const pts = [];
    for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283, r = 26 + R() * 18; pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`); }
    out += `<polygon points="${pts.join(' ')}" fill="${T.main}" stroke="${T.dark}" stroke-width="2" stroke-linejoin="round"/>`;
    for (let i = 0; i < 12; i++) {
      const a = R() * 6.283, d = 40 + R() * 38, r = 2 + R() * 6;
      out += `<circle cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" r="${r.toFixed(1)}" fill="${T.main}"/>`;
    }
    if (T.yolk) out += `<circle cx="${(R() * 8 - 4).toFixed(1)}" cy="${(R() * 8 - 4).toFixed(1)}" r="13" fill="${T.yolk}"/><circle cx="-4" cy="-5" r="4" fill="#fff" opacity=".55"/>`;
    if (T.spots) for (let i = 0; i < 7; i++) out += `<ellipse cx="${(R() * 40 - 20).toFixed(1)}" cy="${(R() * 40 - 20).toFixed(1)}" rx="${(1.5 + R() * 2).toFixed(1)}" ry="${(1 + R() * 1.5).toFixed(1)}" fill="${T.spots}" opacity=".9"/>`;
    // потёки вниз
    let drips = '';
    if (T.drips) for (let i = 0; i < 3; i++) {
      const x = (R() * 50 - 25).toFixed(1), w = (4 + R() * 5).toFixed(1);
      drips += `<rect class="drip" x="${x}" y="10" width="${w}" height="${(30 + R() * 40).toFixed(1)}" rx="${(w / 2).toFixed(1)}" fill="${T.main}" style="animation-delay:${(0.4 + R() * 0.8).toFixed(2)}s"/>`;
    }
    return `<svg viewBox="-90 -90 180 180">${drips}${out}</svg>`;
  }
  function throwItem(msg) {
    const layer = $('#reactLayer');
    const T = THROW[msg.item];
    if (!layer || !T) return;
    // на экране не больше 24 клякс: старые убираем
    const old = layer.querySelectorAll('.splat');
    for (let i = 0; i < old.length - 23; i++) old[i].remove();
    const W = layer.clientWidth, H = layer.clientHeight;
    const tx = msg.x * W, ty = msg.y * H;
    // летит снизу, со стороны, зависящей от того, кто бросил
    const sx = (hue(msg.name || '') % 2 ? 0.15 : 0.85) * W, sy = H + 60;
    const p = document.createElement('div');
    p.className = 'projectile';
    p.textContent = T.e;
    layer.append(p);
    const peak = Math.min(sy, ty) - 120;
    const anim = p.animate([
      { transform: `translate(${sx}px, ${sy}px) translate(-50%, -50%) rotate(0deg) scale(.7)` },
      { transform: `translate(${(sx + tx) / 2}px, ${peak}px) translate(-50%, -50%) rotate(${msg.item === 'rose' ? 200 : 360}deg) scale(1.1)`, offset: 0.55 },
      { transform: `translate(${tx}px, ${ty}px) translate(-50%, -50%) rotate(${msg.item === 'rose' ? 320 : 620}deg) scale(1.6)` },
    ], { duration: 620, easing: 'cubic-bezier(.3,.1,.5,1)', fill: 'forwards' });
    anim.onfinish = () => {
      p.remove();
      if (settings.sound) Sfx.splat(msg.item);
      const s = document.createElement('div');
      s.className = `splat splat-${msg.item}`;
      s.style.left = `${tx}px`; s.style.top = `${ty}px`;
      s.style.setProperty('--rot', `${(msg.seed % 360)}deg`);
      s.innerHTML = splatSVG(msg.item, msg.seed + 1) + `<span class="splat-n">${nick(msg.pid || '', msg.name || '')}</span>`;
      layer.append(s);
      setTimeout(() => s.remove(), 6000);
    };
  }

  // ---- реакции: всплывают у всех над сценой ----
  const RX = { clap: '👏', fire: '🔥', laugh: '😂', love: '😍', wow: '😮', skull: '💀', party: '🎉' };
  function crowFly(pid, name) {
    const layer = $('#reactLayer');
    if (!layer || reduceMotion) return; // пролёт через весь экран — только украшение
    const W = layer.clientWidth, H = layer.clientHeight;
    const ltr = Math.random() < 0.5;
    const y0 = H * (0.12 + Math.random() * 0.3);
    const el = document.createElement('div');
    el.className = 'crow-fly' + (ltr ? '' : ' rtl');
    el.innerHTML = `<div class="crow-bird"><svg viewBox="0 0 80 48"><path class="cw-wing back" d="M34 22c-2-9-9-17-19-20 4 7 6 15 9 21z"/><path d="M8 26c7-2 14 0 19 3l10-2c7-1 13 0 18-3l9-6-5 7 11 1-12 4c-5 5-14 8-22 7l-7 7h-5l4-7c-8-1-14-4-20-11z"/><circle cx="62" cy="21" r="1.7" fill="#fff"/><path class="cw-wing" d="M30 24c3-11 12-19 24-22-4 8-9 15-15 23z"/></svg></div><span class="crow-say">КАР!</span><span class="crow-n">${nick(pid || '', name || '')}</span>`;
    layer.append(el);
    const x0 = ltr ? -120 : W + 120, x1 = ltr ? W + 120 : -120;
    el.animate([
      { transform: `translate(${x0}px, ${y0}px)` },
      { transform: `translate(${x0 + (x1 - x0) * 0.25}px, ${y0 - 40}px)` },
      { transform: `translate(${x0 + (x1 - x0) * 0.5}px, ${y0 + 10}px)` },
      { transform: `translate(${x0 + (x1 - x0) * 0.75}px, ${y0 - 30}px)` },
      { transform: `translate(${x1}px, ${y0 - 10}px)` },
    ], { duration: 3400, easing: 'linear', fill: 'forwards' }).onfinish = () => el.remove();
    if (settings.sound) setTimeout(() => Sfx.caw(), 700);
    // перо падает с середины пути
    setTimeout(() => {
      const f = document.createElement('div');
      f.className = 'crow-feather';
      f.style.left = `${W * (0.35 + Math.random() * 0.3)}px`;
      f.style.top = `${y0 + 20}px`;
      layer.append(f);
      f.addEventListener('animationend', () => f.remove());
    }, 1500);
  }
  function spawnReaction(kind, pid, name) {
    if (kind === 'crow') return crowFly(pid, name);
    const layer = $('#reactLayer');
    if (!layer || !RX[kind] || layer.childElementCount > 40) return;
    const el = document.createElement('div');
    el.className = 'rx';
    el.style.left = `${8 + Math.random() * 84}%`;
    el.style.setProperty('--dx', `${Math.round(Math.random() * 90 - 45)}px`);
    el.style.setProperty('--rot', `${Math.round(Math.random() * 36 - 18)}deg`);
    el.style.animationDuration = `${(2.4 + Math.random() * 0.9).toFixed(2)}s`;
    el.innerHTML = `<span class="rx-e">${RX[kind]}</span><span class="rx-n">${nick(pid || '', name || '')}</span>`;
    layer.append(el);
    el.addEventListener('animationend', () => el.remove());
  }
  const rxTimes = [];
  $('#reactBar').addEventListener('click', e => {
    const b = e.target.closest('[data-rx]');
    if (!b) return;
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    const now = Date.now();
    while (rxTimes.length && now - rxTimes[0] > 2500) rxTimes.shift();
    if (rxTimes.length >= 10) { b.classList.remove('cooldown'); void b.offsetWidth; b.classList.add('cooldown'); return; }
    rxTimes.push(now);
    api(`/rooms/${roomId}/react`, { method: 'POST', body: { kind: b.dataset.rx, cid: me.cid, by: me.name } }).catch(() => {});
  });

  // ---- «Наши хиты»: всё, что играло в комнате ----
  let kTab = ls.get('kTab', 'queue');
  function setKTab(tab) {
    kTab = tab; ls.set('kTab', tab);
    $$('#kTabs button').forEach(b => b.classList.toggle('on', b.dataset.ktab === tab));
    $('#kQueue').hidden = tab !== 'queue';
    $('#kHits').hidden = tab !== 'hits';
    $('#kBoard').hidden = tab !== 'stars';
    requestAnimationFrame(() => placeSeg($('#kTabs')));
  }
  $('#kTabs').addEventListener('click', e => { const b = e.target.closest('[data-ktab]'); if (b) setKTab(b.dataset.ktab); });
  setKTab(kTab);
  function renderHits() {
    const q = $('#kHitsQ').value.trim().toLowerCase();
    const perfs = state.perfs || [];
    const best = vid => {
      const sc = perfs.filter(p => p.vid === vid).map(p => Object.values(p.ratings || {}).map(r => r.score)).filter(a => a.length).map(a => a.reduce((s, v) => s + v, 0) / a.length);
      return sc.length ? Math.max(...sc) : null;
    };
    const list = (state.hits || [])
      .filter(h => !q || h.title.toLowerCase().includes(q) || (h.singers || []).join(' ').toLowerCase().includes(q))
      .sort((a, b) => b.plays - a.plays || (b.lastAt || 0) - (a.lastAt || 0));
    $('#kHitsList').innerHTML = list.length ? list.map(h => {
      const bs = best(h.vid);
      return `<div class="q-item hit">
        <img src="https://i.ytimg.com/vi/${esc(h.vid)}/default.jpg" alt="">
        <div><b title="${esc(h.title)}">${esc(h.title)}</b><span>${h.plays} ${plural(h.plays, 'раз', 'раза', 'раз')}${bs !== null ? `, лучший балл ${bs.toFixed(1).replace('.', ',')}` : ''}${h.singers?.length ? `, ${esc(h.singers.join(', '))}` : ''}</span></div>
        <button type="button" class="nav-icon" data-hadd="${esc(h.vid)}" title="В очередь, поёте вы"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
        ${isRoomOwner() ? `<button type="button" class="nav-icon" data-hrm="${esc(h.vid)}" title="Убрать из хитов"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>` : ''}
      </div>`;
    }).join('') : `<p class="note">${q ? 'Ничего не нашлось.' : 'Здесь соберутся все песни, которые играли в комнате.'}</p>`;
  }
  $('#kHitsQ').addEventListener('input', renderHits);
  $('#kHitsList').addEventListener('click', async e => {
    const add = e.target.closest('[data-hadd]'), rm = e.target.closest('[data-hrm]');
    try {
      if (add) {
        const r = await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url: add.dataset.hadd, by: me.name, cid: me.cid } });
        Sfx.unlock();
        toast(r.queued ? 'Песня в очереди' : 'Поехали!');
      }
      if (rm) await api(`/rooms/${roomId}/music/hits/remove`, { method: 'POST', body: { vid: rm.dataset.hrm, cid: me.cid } });
    } catch (err) { toast(err.message, true); }
  });

  // ---- текст песни: строки по таймингам, текущая заливается по мере пения ----
  let lyrKey = '', lyrIdx = -1, lyrLines = null, lyrSearching = false;
  function renderLyrics(m) {
    const L = m?.lyrics;
    const box = $('#kLyrics');
    const key = !m ? 'none' : !L || L.loading ? 'loading:' + m.vid : L.none ? 'nf:' + m.vid : `${m.vid}:${L.id}:${lyrSearching}`;
    // смещение меняется без перерисовки строк
    if (L?.synced && $('#kOffset')) $('#kOffset').textContent = `${L.offset > 0 ? '+' : ''}${String(L.offset || 0).replace('.', ',')} с`;
    if (key === lyrKey) return;
    lyrKey = key; lyrIdx = -2; lyrLines = null;
    if (!m) { box.innerHTML = '<p class="k-lyr-note k-lyr-idle">Здесь появится текст песни</p>'; return; }
    const head = L && !L.loading && !L.none ? `<div class="k-lyr-head">
        <span>${esc(L.artist)}${L.artist && L.track ? ', ' : ''}${esc(L.track)}${L.synced ? '' : ' <em>без таймингов</em>'}</span>
        ${L.synced ? `<span class="k-offset" title="Сдвиг текста относительно видео, общий для всей комнаты"><button type="button" class="nav-icon wide" data-loff="-5" title="Текст раньше на 5 с">−5</button><button type="button" class="nav-icon" data-loff="-0.5" title="Текст раньше на 0,5 с">−</button><b id="kOffset">${L.offset > 0 ? '+' : ''}${String(L.offset || 0).replace('.', ',')} с</b><button type="button" class="nav-icon" data-loff="0.5" title="Текст позже на 0,5 с">+</button><button type="button" class="nav-icon wide" data-loff="5" title="Текст позже на 5 с">+5</button></span>` : ''}
        <button type="button" class="link-btn" data-lfind>Не тот текст</button>
      </div>` : '';
    const search = `<form class="k-lyr-search" id="kLyrSearch"><input placeholder="Исполнитель и название" value="${esc(L?.none ? L.q : (L?.artist ? L.artist + ' ' : '') + (L?.track || ''))}"><button class="btn btn-ghost" type="submit">Найти текст</button></form><div class="k-lyr-results" id="kLyrResults"></div>`;
    if (lyrSearching || L?.none) {
      box.innerHTML = head + (L?.none && !lyrSearching ? '<p class="k-lyr-note">Текст не нашёлся автоматически. Уточните название:</p>' : '') + search;
    } else if (!L || L.loading) {
      box.innerHTML = '<p class="k-lyr-note">Ищем текст…</p>';
    } else if (L.synced?.length) {
      box.innerHTML = head + `<div class="k-lyr-view"><span class="k-intro" id="kIntro" hidden></span><div class="k-lines" id="kLines">${L.synced.map((l, i) => `<p data-i="${i}">${esc(l.text) || '<span class="k-dots">• • •</span>'}</p>`).join('')}</div></div>`;
      lyrLines = L.synced;
    } else {
      box.innerHTML = head + `<div class="k-lyr-plain">${esc(L.plain).replace(/\n/g, '<br>')}</div>`;
    }
  }
  function karaokeTime(m) {
    return ytReady && ytVid === m.vid && yt.getVideoData?.()?.video_id === m.vid ? yt.getCurrentTime() : ytExpected(m);
  }
  const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  (function karaokeFrame() {
    requestAnimationFrame(karaokeFrame);
    const m = state?.music;
    if (!state?.karaoke || !m) return;
    const t = karaokeTime(m);
    const d = m.duration || (ytReady ? yt.getDuration() : 0);
    $('#kProg').style.width = d ? `${Math.min(100, t / d * 100)}%` : '0';
    $('#kTime').textContent = d ? `${fmtT(t)} / ${fmtT(d)}` : fmtT(t);
    if (!lyrLines) return;
    const lt = t + (m.lyrics?.offset || 0);
    let i = -1;
    for (let k = 0; k < lyrLines.length && lyrLines[k].t <= lt; k++) i = k;
    const view = $('.k-lyr-view'), lines = $('#kLines');
    if (!view || !lines) return;
    const intro = $('#kIntro');
    if (intro) {
      intro.hidden = i >= 0;
      if (i < 0) intro.textContent = `Вступление, ещё ${Math.max(0, Math.ceil(lyrLines[0].t - lt))} с`;
    }
    if (i !== lyrIdx) {
      const first = lyrIdx === -2; // первый кадр: ставим на место без анимации
      lines.querySelectorAll('p.on, p.past, p.next').forEach(p => p.classList.remove('on', 'past', 'next'));
      const p = lines.children[Math.max(0, i)];
      if (i >= 0) {
        p.classList.add('on');
        for (let k = Math.max(0, i - 3); k < i; k++) lines.children[k].classList.add('past');
      }
      lines.children[i + 1]?.classList.add('next');
      if (first) lines.classList.add('instant');
      lines.style.transform = `translateY(${view.clientHeight / 2 - p.offsetTop - p.offsetHeight / 2}px)`;
      if (first) requestAnimationFrame(() => lines.classList.remove('instant'));
      lyrIdx = i;
    }
    if (i >= 0) {
      const a = lyrLines[i].t, b = lyrLines[i + 1]?.t ?? a + 4;
      lines.children[i].style.setProperty('--p', Math.max(0, Math.min(1, (lt - a) / Math.max(0.3, b - a))).toFixed(3));
    }
  })();
  $('#kLyrics').addEventListener('click', async e => {
    const off = e.target.closest('[data-loff]');
    if (off) return api(`/rooms/${roomId}/music/lyrics/offset`, { method: 'POST', body: { delta: Number(off.dataset.loff) } }).catch(err => toast(err.message, true));
    if (e.target.closest('[data-lfind]')) { lyrSearching = !lyrSearching; lyrKey = ''; renderLyrics(state.music); return; }
    const pick = e.target.closest('[data-lid]');
    if (pick) {
      try { await api(`/rooms/${roomId}/music/lyrics/set`, { method: 'POST', body: { id: Number(pick.dataset.lid) } }); lyrSearching = false; lyrKey = ''; }
      catch (err) { toast(err.message, true); }
    }
  });
  $('#kLyrics').addEventListener('submit', async e => {
    e.preventDefault();
    const q = e.target.querySelector('input').value.trim();
    const out = $('#kLyrResults');
    out.innerHTML = '<p class="k-lyr-note">Ищем…</p>';
    try {
      const { results } = await api(`/rooms/${roomId}/music/lyrics/search`, { method: 'POST', body: { q } });
      out.innerHTML = results.length ? results.map(x => `<button type="button" class="k-lyr-item" data-lid="${x.id}"><b>${esc(x.track)}</b><span>${esc(x.artist)}, ${fmtT(x.duration)}${x.synced ? '' : ', без таймингов'}</span></button>`).join('') : '<p class="k-lyr-note">Ничего не нашлось.</p>';
    } catch (err) { out.innerHTML = ''; toast(err.message, true); }
  });

  $('#kRate').addEventListener('click', async e => {
    const b = e.target.closest('[data-kscore]');
    if (!b) return;
    const perfId = state.music?.perfId;
    const score = b.classList.contains('on') ? 0 : Number(b.dataset.kscore);
    try { await api(`/rooms/${roomId}/karaoke/rate`, { method: 'POST', body: { perfId, score, cid: me.cid, by: me.name } }); }
    catch (err) { toast(err.message, true); }
  });
  $('#kQueue').addEventListener('click', e => {
    const up = e.target.closest('[data-qup]'), rm = e.target.closest('[data-qrm]');
    if (up) api(`/rooms/${roomId}/music/up`, { method: 'POST', body: { qid: up.dataset.qup } }).catch(err => toast(err.message, true));
    if (rm) api(`/rooms/${roomId}/music/remove`, { method: 'POST', body: { qid: rm.dataset.qrm } }).catch(err => toast(err.message, true));
  });
  $('#kAdd').addEventListener('submit', async e => {
    e.preventDefault();
    const url = $('#kUrl').value.trim();
    if (!url) return;
    if (!/youtu\.?be|^[\w-]{11}$/.test(url)) { openKaraokeSearch(); return; } // не ссылка — ищем на YouTube
    try {
      const r = await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url, singer: $('#kSingerIn').value.trim(), by: me.name, cid: me.cid } });
      $('#kUrl').value = ''; $('#kSingerIn').value = '';
      Sfx.unlock();
      toast(r.queued ? 'Песня в очереди' : 'Поехали!');
    } catch (err) { toast(err.message, true); }
  });
  function openKaraokeSearch() {
    const q = $('#kUrl').value.trim();
    window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent((q && !/youtu/.test(q) ? q + ' ' : '') + 'караоке')}`, '_blank', 'noopener');
  }
  $('#kFind').addEventListener('click', openKaraokeSearch);
  $('#kToggle').addEventListener('click', () => api(`/rooms/${roomId}/music/toggle`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));
  $('#kNext').addEventListener('click', () => api(`/rooms/${roomId}/music/next`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));
  const setKaraoke = on => api(`/rooms/${roomId}`, { method: 'PATCH', body: { karaoke: on } }).catch(e => toast(e.message, true));
  $('#kExit').addEventListener('click', () => setKaraoke(false));
  $('#karaokeBtn').addEventListener('click', () => { Sfx.unlock(); setKaraoke(!state?.karaoke); });
  // ---- поиск трека на YouTube: в панели музыки и для победной музыки в профиле ----
  const isYtLink = s => /youtu\.?be|^[\w-]{11}$/.test(s);
  const ytLinkVid = s => (s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/) || [])[1] || '';
  const ytFind = q => api('/ytsearch?q=' + encodeURIComponent(q)).then(r => r.results || []);
  const ytRowHtml = (t, extra = '') => `<div class="yt-res"><button type="button" class="yt-res-main" data-pick="${esc(t.vid)}"><img src="${esc(pimg(`https://i.ytimg.com/vi/${t.vid}/default.jpg`))}" alt=""><span><b>${esc(t.title)}</b><small>${esc([t.author, t.length].filter(Boolean).join(', '))}</small></span></button>${extra}</div>`;
  // выдача по мере набора: пауза 0,4 с, ответы на устаревший запрос отбрасываются
  function ytSearchInput(input, box, onList) {
    let timer = null, seq = 0;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2 || isYtLink(q)) { onList([]); return; }
      timer = setTimeout(async () => {
        const my = ++seq;
        box.innerHTML = '<p class="note">Ищу на YouTube…</p>';
        try { const list = await ytFind(q); if (my === seq) { onList(list); if (!list.length) box.innerHTML = '<p class="note">Ничего не нашлось</p>'; } }
        catch (err) { if (my === seq) box.innerHTML = `<p class="note">${esc(err.message)}</p>`; }
      }, 400);
    });
  }
  let ytFound = [];
  // клик по строке: играет — в очередь, тишина — сразу; ▶ у строки — сейчас у всех
  function renderYtResults() {
    const playing = Boolean(state?.music);
    $('#ytResults').innerHTML = ytFound.map(t => ytRowHtml(t, playing ? `<button type="button" class="nav-icon" data-now="${esc(t.vid)}" title="Включить сейчас у всех" aria-label="Включить сейчас у всех"><svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg></button>` : '')).join('');
  }
  ytSearchInput($('#ytUrl'), $('#ytResults'), list => { ytFound = list; renderYtResults(); });
  async function addTrack(url, now) {
    const r = await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url, now, by: me.name } });
    $('#ytUrl').value = '';
    ytFound = []; renderYtResults();
    Sfx.unlock();
    if (r.queued) toast('Трек добавлен в очередь');
    else { ytChanging = false; syncMusic(); }
  }
  $('#ytAdd').addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('#ytUrl').value.trim();
    if (!q) return;
    const now = e.submitter?.dataset.mode === 'now' || !state?.music;
    try {
      // название вместо ссылки: берём первый найденный трек
      let url = q;
      if (!isYtLink(q)) {
        const list = ytFound.length ? ytFound : await ytFind(q);
        if (!list.length) return toast('Ничего не нашлось', true);
        url = list[0].vid;
      }
      await addTrack(url, now);
    } catch (err) { toast(err.message, true); }
  });
  // наши треки в панели музыки: включаются у всех сразу; на вороне сервер ещё и пускает ворону по экрану
  $('#ytAdd').addEventListener('click', async e => {
    const pick = e.target.closest('[data-pick], [data-now]');
    if (pick) {
      try { await addTrack(pick.dataset.pick || pick.dataset.now, pick.dataset.now !== undefined || !state?.music); }
      catch (err) { toast(err.message, true); }
      return;
    }
    const b = e.target.closest('[data-our]');
    if (!b) return;
    if (state?.music?.vid === b.dataset.our) return toast(b.dataset.our === 'lBO0JZJLv-Y' ? 'Ворона уже летит' : 'Уже играет');
    Sfx.unlock();
    try {
      await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url: b.dataset.our, now: true, by: me.name, cid: me.cid } });
      ytChanging = false; syncMusic();
    } catch (err) { toast(err.message, true); }
  });
  $('#ytQueue').addEventListener('click', e => {
    const up = e.target.closest('[data-qup]'), rm = e.target.closest('[data-qrm]');
    if (up) api(`/rooms/${roomId}/music/up`, { method: 'POST', body: { qid: up.dataset.qup } }).catch(err => toast(err.message, true));
    if (rm) api(`/rooms/${roomId}/music/remove`, { method: 'POST', body: { qid: rm.dataset.qrm } }).catch(err => toast(err.message, true));
  });
  const restartMusic = () => { Sfx.unlock(); api(`/rooms/${roomId}/music/restart`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)); };
  ['#ytRestart', '#kRestart', '#ytReplay', '#kAgain'].forEach(sel => $(sel).addEventListener('click', restartMusic));
  $('#ytNext').addEventListener('click', () => api(`/rooms/${roomId}/music/next`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));
  $('#ytToggle').addEventListener('click', () => api(`/rooms/${roomId}/music/toggle`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));
  $('#ytStop').addEventListener('click', () => confirm('Выключить музыку у всех и очистить очередь?') && api(`/rooms/${roomId}/music/stop`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));
  // панель музыки открывается у строки «сейчас играет»: над ней, если сверху хватает места, иначе под ней
  function placeYtPanel() {
    const p = $('#ytPanel');
    if (!p.classList.contains('open')) { p.style.left = p.style.top = p.style.bottom = p.style.width = ''; return; }
    const r = $('#navMusic').getBoundingClientRect();
    const w = Math.min(380, innerWidth - 16);
    const above = r.top > 340;
    p.style.width = `${w}px`;
    p.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
    p.style.top = above ? 'auto' : `${r.bottom + 8}px`;
    p.style.bottom = above ? `${innerHeight - r.top + 8}px` : 'auto';
  }
  addEventListener('resize', placeYtPanel);
  const openMusicForm = () => { ytChanging = !ytChanging; syncMusic(); if (ytChanging) setTimeout(() => $('#ytUrl').focus(), 30); };
  $('#ytChange').addEventListener('click', openMusicForm);
  $('#ytThumb').addEventListener('click', openMusicForm);
  $('#ytExpand').addEventListener('click', e => { e.stopPropagation(); openMusicForm(); });
  $('#musicBtn').addEventListener('click', openMusicForm);
  // форма ссылки — всплывающая: закрывается кликом мимо и по Esc
  document.addEventListener('click', e => {
    if (ytChanging && !e.target.closest('#navMusic, #ytPanel')) { ytChanging = false; syncMusic(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && ytChanging) { ytChanging = false; syncMusic(); } });
  function setYtVol(v) {
    for (const el of [$('#ytVol'), $('#kVol'), $('#qVol')]) { el.value = v; el.style.setProperty('--f', v / 100); }
    ls.set('ytVol', v);
    ytVolume();
  }
  $('#ytVol').addEventListener('input', e => setYtVol(Number(e.target.value)));
  $('#kVol').addEventListener('input', e => setYtVol(Number(e.target.value)));
  setYtVol(ls.get('ytVol', 50));

  // ---- оценка последнего выбранного фильма ----
  let rateOpen = null; // hid, который человек развернул вручную
  function renderRate() {
    const h = state.history[0];
    const box = $('#rateBox');
    if (!h) { vis(box, false); return; }
    vis(box, true);
    const author = personOf(h.film);
    const isAuthor = author === myPid();
    const mine = h.ratings?.[myPid()]?.score || 0;
    // оценки для этого человека закрыты создателем
    const banned = !isAuthor && noRateMe();
    const wasCompact = box.classList.contains('compact');
    // свёрнуто всегда, пока карточку не раскрыли: шкала 1–10 открывается по нажатию, а не висит над списком
    const folded = rateOpen !== h.hid;
    box.classList.toggle('compact', folded);
    if (wasCompact !== box.classList.contains('compact') && box.firstElementChild) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    const a = avgRating(h);
    const avgT = a === null ? '' : a.toFixed(1).replace('.', ',');
    // свёрнуто — обычная строка списка в карточке: постер, название, ваша и средняя оценка, раскрыть
    if (folded) {
      setHTML(box, `<div class="card"><button class="r hv rate-line" data-rate-open title="Подробнее"><i class="ld po" style="${posterStyle(h.film)}">${h.film.poster ? '' : initial(h.film.title)}</i><b class="l1">${esc(h.film.title)}</b><span class="l2"><span class="i">${isAuthor ? 'ваш фильм' : banned ? 'оценки для вас закрыты' : mine ? `ваша ${mine}` : 'оцените от 1 до 10'}${avgT ? ` · средняя ${avgT}` : ''}</span></span><span class="n1"></span><span class="n2"></span><span class="ac">${ICON.chev}</span></button></div>`);
      return;
    }
    const list = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author);
    const who = `<button class="person" data-person="${esc(author)}" data-name="${esc(h.film.addedBy || '')}">${esc(h.film.addedBy || 'автора')}</button>`;
    const fct = a === null ? null : ratingFactor(a);
    const whoT = h.film.addedBy || 'автора';
    const effect = !h.src ? `Бонус ${whoT} уже задаёт его более новый фильм.`
      : a === null ? `Средняя оценка даст фильмам ${whoT} бонус или штраф до следующего выпадения его фильма: ниже 6 — ×0,5 и 1 голос вместо 3; 8–9,9 — ×1,5 и +2 голоса; 10 — ×2 и +4 голоса.`
      : fct === 1 ? `Средняя ${a.toFixed(1).replace('.', ',')}: шанс фильмов ${whoT} не меняется.`
      : `Средняя ${a.toFixed(1).replace('.', ',')}: фильмы ${whoT} получают ${fmtFactor(fct)}, пока снова не выпадет его фильм.`;
    // части обновляются отдельно и только при изменении: чужая оценка не пересоздаёт кнопки шкалы
    // посреди нажатия (иначе клик между нажатием и отпусканием терялся)
    if (!box.querySelector(':scope > .rate-card')) {
      box.innerHTML = '<div class="sh rate-sh"></div><div class="card rate-card"><div class="rate-slot"></div><div class="rate-slot"></div><div class="rate-slot"></div></div>';
      box.__html = null;
    }
    const [top, scale, rated] = box.lastElementChild.children;
    // служебная строка: заголовок слева, «?» в колонке действия
    setHTML(box.firstElementChild, '<span class="lb">Оцените фильм</span><span class="n"></span><span class="ac"></span>');
    box.firstElementChild.dataset.tt = effect;
    // фильм — строка с постером, средняя в колонке чисел; уже оцененный можно свернуть стрелкой в колонке действия
    setHTML(top, `<div class="r rate-film"><i class="ld po" style="${posterStyle(h.film)}">${h.film.poster ? '' : initial(h.film.title)}</i><b class="l1">${esc(h.film.title)}</b><span class="l2"><span class="i">добавил(а) ${who}</span></span><span class="n1" title="Средняя оценка">${avgT}</span><span class="n2"></span><span class="ac"><button type="button" class="rate-fold" data-rate-close title="Свернуть" aria-label="Свернуть">${ICON.chev}</button></span></div>`);
    const scaleHtml = isAuthor ? '<p class="note">Это ваш фильм, его оценивают остальные.</p>' : rateScale(h);
    // своя оценка дошла: шкала та же, меняется только подсветка — правим на месте, не пересоздавая кнопки,
    // иначе следующее нажатие посреди перерисовки теряется. Пока своя оценка в пути, подсветку не трогаем
    const cur = scale.querySelector(':scope > .rate-scale');
    if (cur && cur.dataset.hid === h.hid && scaleHtml.startsWith('<div class="rate-scale"')) {
      if (scale.__html !== scaleHtml && !ratePend) { scale.__html = scaleHtml; patchScale(cur, mine); }
    } else setHTML(scale, scaleHtml);
    setHTML(rated, list.length ? `<div class="rate-list">${list.map(([pid, v]) => `<span><button class="person" data-person="${esc(pid)}" data-name="${esc(v.name)}">${esc(v.name)}</button><b>${v.score}</b></span>`).join('')}${rateClearBtn(h)}</div>` : '');
  }
  // создатель комнаты может снять все оценки фильма, чтобы его оценили заново
  const rateClearBtn = h => (isRoomOwner() ? `<button class="link-btn rate-clear" data-rate-clear="${esc(h.hid)}">Снять оценки</button>` : '');
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-rate-clear]');
    if (!b) return;
    const h = state.history.find(x => x.hid === b.dataset.rateClear);
    if (!h || !confirm(`Снять все оценки с «${h.film.title}»? Фильм оценят заново, бонус автора посчитается по новым оценкам.`)) return;
    try {
      await api(`/rooms/${roomId}/rate/clear`, { method: 'POST', body: { hid: h.hid, cid: me.cid } });
      if (detailHid === h.hid) setTimeout(() => showHist(h.hid), 250);
    } catch (err) { toast(err.message, true); }
  });
  $('#rateBox').addEventListener('click', e => {
    if (e.target.closest('[data-rate-open]')) { rateOpen = state.history[0]?.hid; renderRate(); }
    if (e.target.closest('[data-rate-close]')) { rateOpen = null; renderRate(); }
  });
  // своя оценка меняется только первую минуту, потом шкала закрывается
  const RATE_EDIT_MS = 60000;
  let detailHid = null, rateTimer = null;
  // создатель запретил этому человеку оценивать (на создателя запрет не действует, как с добавлением)
  function noRateMe() { return Boolean(state?.noRate?.includes(myPid())) && !isRoomOwner(); }
  const rateLeft = h => { const r = h.ratings?.[myPid()]; return r ? RATE_EDIT_MS - (Date.now() + serverOffset - (r.at || 0)) : Infinity; };
  function rateScale(h) {
    const mine = h.ratings?.[myPid()]?.score || 0;
    const left = rateLeft(h);
    if (noRateMe()) return '<p class="note rate-locked">Создатель комнаты запретил вам оценивать фильмы.</p>';
    if (left <= 0) return `<p class="note rate-locked">Ваша оценка <b>${mine}</b>, изменить её уже нельзя.</p>`;
    if (left !== Infinity) {
      // когда минута кончится, перерисуем шкалу закрытой
      clearTimeout(rateTimer);
      rateTimer = setTimeout(() => { renderRate(); if (detailHid && $('#filmModal').classList.contains('open')) showHist(detailHid); }, left + 300);
    }
    return `<div class="rate-scale" data-hid="${esc(h.hid)}">${Array.from({ length: 10 }, (_, i) => `<button class="${i + 1 === mine ? 'on' : ''} ${i + 1 < 6 ? 'low' : i + 1 < 8 ? 'mid' : 'high'}" data-score="${i + 1}">${i + 1}</button>`).join('')}</div>
      ${mine ? '<p class="note rate-hint">Поменять можно в течение минуты</p>' : ''}`;
  }
  // оценка в карточке выпавшего фильма
  function histRateHtml(h) {
    const author = personOf(h.film);
    const list = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author);
    const a = avgRating(h);
    return `<div class="hist-rate">
      <div class="hr-head">Оценки${a !== null ? ` <b>${a.toFixed(1).replace('.', ',')}</b>` : ''}${list.length ? rateClearBtn(h) : ''}</div>
      ${author === myPid() ? '<p class="note">Это ваш фильм, его оценивают остальные.</p>' : rateScale(h)}
      ${list.length ? `<div class="rate-list">${list.map(([pid, v]) => `<span><button class="person" data-person="${esc(pid)}" data-name="${esc(v.name)}">${esc(v.name)}</button><b>${v.score}</b></span>`).join('')}</div>` : ''}
    </div>`;
  }
  // подсветка выбранной цифры и подпись про минуту на исправление — без пересоздания кнопок
  function patchScale(el, mine) {
    for (const x of el.querySelectorAll('[data-score]')) x.classList.toggle('on', Number(x.dataset.score) === mine);
    const hint = el.nextElementSibling?.classList.contains('rate-hint') ? el.nextElementSibling : null;
    if (mine && !hint) el.insertAdjacentHTML('afterend', '<p class="note rate-hint">Поменять можно в течение минуты</p>');
    if (!mine && hint) hint.remove();
  }
  let ratePend = 0, rateSent = null; // сколько своих оценок в пути и последняя отправленная
  document.addEventListener('click', async e => {
    const b = e.target.closest('.rate-scale [data-score]');
    if (!b) return;
    const hid = b.closest('[data-hid]').dataset.hid;
    const want = Number(b.dataset.score);
    // второй тап по той же цифре, пока первый в пути, — это «точно нажалось?», а не «снять оценку»
    if (ratePend && rateSent?.hid === hid && rateSent.score === want) return;
    const score = b.classList.contains('on') ? 0 : want; // повторный клик снимает оценку
    // подсветка сразу, не дожидаясь ответа сервера
    patchScale(b.closest('.rate-scale'), score);
    ratePend++; rateSent = { hid, score };
    try {
      await api(`/rooms/${roomId}/rate`, { method: 'POST', body: { hid, score, cid: me.cid, by: me.name } });
    } catch (err) {
      toast(err.message, true);
    } finally {
      // всё дошло (или нет): шкала и карточка встают по состоянию сервера
      // (с паузой: ответ на запрос может прийти раньше нового состояния комнаты)
      if (!--ratePend) {
        rateSent = null;
        setTimeout(() => {
          if (ratePend) return;
          const slot = $('#rateBox .rate-card > .rate-slot:nth-child(2)');
          if (slot) slot.__html = null;
          renderRate();
          if (detailHid === hid) showHist(hid);
        }, 250);
      }
    }
  });
  $('#fairOn').addEventListener('change', e => {
    state.fair = e.target.checked;
    syncWheel(); render();
    api(`/rooms/${roomId}`, { method: 'PATCH', body: { fair: state.fair } }).catch(err => toast(err.message, true));
  });

  // ---- мини-профиль: считается из данных комнаты ----
  // ---- бейджи: зарабатываются сами по данным комнаты ----
  const BADGES = [
    { id: 'critic', name: 'Кинокритик', need: 'оценить 5 фильмов', icon: '<path d="M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.4 6.8 19.2l1-5.9L3.5 9.2l5.9-.8z"/>', test: x => x.ratedGiven >= 5, prog: x => `${Math.min(5, x.ratedGiven)}/5` },
    { id: 'hitmaker', name: 'Хитмейкер', need: 'чтобы его фильмы выбрали 3 раза', icon: '<path d="M4 7h16v12H4z"/><path d="M8 3l4 4 4-4"/>', test: x => x.wins >= 3, prog: x => `${Math.min(3, x.wins)}/3` },
    { id: 'taste', name: 'Тонкий вкус', need: 'средняя оценка его фильмов от 8 (минимум 2 фильма)', icon: '<path d="M8 3h8l-1 7a3 3 0 0 1-6 0zM12 13v6M8 21h8"/>', test: x => x.avgOfHis >= 8 && x.ratedN >= 2, prog: x => (x.avgOfHis ? x.avgOfHis.toFixed(1).replace('.', ',') : '—') },
    { id: 'collector', name: 'Коллекционер', need: 'добавить 20 фильмов', icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>', test: x => x.added >= 20, prog: x => `${Math.min(20, x.added)}/20` },
    { id: 'singer', name: 'Меломан', need: 'спеть 5 песен', icon: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>', test: x => x.perfs >= 5, prog: x => `${Math.min(5, x.perfs)}/5` },
    { id: 'star', name: 'Звезда сцены', need: 'средний балл выступлений от 8 (минимум 2)', icon: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4M8.5 21h7"/>', test: x => x.perfAvg >= 8 && x.perfRated >= 2, prog: x => (x.perfAvg ? x.perfAvg.toFixed(1).replace('.', ',') : '—') },
    { id: 'quiz', name: 'Знаток', need: 'выиграть «Угадай мелодию»', icon: '<path d="M9 18V5l11-2v8"/><circle cx="6" cy="18" r="3"/><path d="M14 17l2 2 4-4"/>', test: x => x.quizWins >= 1, prog: x => `${x.quizWins}/1` },
    { id: 'soul', name: 'Душа компании', need: 'отправить 50 реакций', icon: '<path d="M12 20.5s-7.5-4.6-7.5-10.3A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z"/>', test: x => x.reacts >= 50, prog: x => `${Math.min(50, x.reacts)}/50` },
  ];

  const PROFILE_COLORS = ['', '#FF5A6E', '#FF9F45', '#FFD54A', '#3DDC97', '#38BDF8', '#7C6BFF', '#C084FC', '#F472B6', 'grad:sunset', 'grad:neon', 'grad:gold', 'grad:ice', 'grad:rainbow'];
  const PROFILE_EFFECTS = [['none', 'Без эффекта'], ['glow', 'Свечение'], ['shimmer', 'Перелив'], ['pulse', 'Пульс'], ['glitch', 'Глитч'], ['wave', 'Волна'], ['flicker', 'Неон'], ['rainbow', 'Радуга'], ['gold', 'Золото'], ['aurora', 'Аврора']]; // два последних — из магазина
  const PROFILE_FONTS = [['default', 'Обычный'], ['unbounded', 'Unbounded'], ['pixel', 'Пиксель'], ['pacifico', 'Pacifico'], ['russo', 'Russo']];
  const PROFILE_ICONS = ['', '👑', '🔥', '⭐', '🎤', '🎬', '💀', '👾', '🐸', '🌙', '⚡', '🍿', '🦄', '🎧'];
  const PROFILE_FRAMES = [['none', 'Без рамки'], ['accent', 'Акцент'], ['neon', 'Неон'], ['gold', 'Золото'], ['rainbow', 'Радуга'], ['fire', 'Огонь'], ['ice', 'Лёд'], ['toxic', 'Токсик'], ['holo', 'Голограмма'], ['plasma', 'Плазма'], ['crown', 'Корона']]; // два последних — из магазина
  const PROFILE_BANNERS = [['none', 'Без фона'], ['aurora', 'Сияние'], ['sunset', 'Закат'], ['ocean', 'Океан'], ['ember', 'Угли'], ['night', 'Ночь'], ['live', 'Живое сияние'], ['stars', 'Звёзды']];
  const PROFILE_DEFAULTS = { color: '', effect: 'none', frame: 'none', banner: 'none', font: 'default', icon: '', badge: '', status: '', winTrack: null, cover: null };
  // ---------- магазин (server.js SHOP): покупки навсегда; платная вещь без покупки в редакторе стоит с замком и ценой ----------
  const shopItem = key => state?.shop?.[key];
  const iOwn = key => (state?.owned?.[myPid()] || []).includes(key);
  const calmFx = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('fx-lite');
  // баннер профиля как в TikTok: картинка (постер, обложка игры) или трейлер игры без звука; без движения — только картинка
  const coverHtml = (c, cls = 'profile-cover') => (c?.img ? `<div class="${cls}">${c.video && !calmFx()
    ? `<video src="${esc(c.video)}" poster="${esc(pimg(c.img))}" autoplay muted loop playsinline></video>`
    : `<img src="${esc(pimg(c.img))}" alt="">`}</div>` : '');
  async function buyItem(key, pid) {
    const it = shopItem(key);
    if (!it) return false;
    if (!confirm(`Купить «${it.name}» за ${it.price} монет?`)) return false;
    try { await api(`/rooms/${roomId}/shop`, { method: 'POST', body: { item: key, cid: me.cid } }); }
    catch (err) { toast(err.message, true); return false; }
    // покупку видно сразу, не дожидаясь состояния комнаты
    state.owned = { ...state.owned, [pid]: [...(state.owned?.[pid] || []), key] };
    toast(`Куплено: ${it.name}`);
    return true;
  }
  // опция эффекта или рамки: платная и не купленная — с замком и ценой, клик покупает и сразу выбирает
  const paidOpt = (opt, kind, attr, k, on, inner, t) => {
    const key = kind + ':' + k, it = shopItem(key);
    if (!it || iOwn(key)) return opt(attr, k, on, inner, t, it ? ' paid' : '');
    return opt('data-buy', key, false, inner, `${t} · ${it.price}`, ' locked');
  };
  let profDraft = null, profEditing = false, profTab = 'nick';
  const profBase = pid => ({ ...PROFILE_DEFAULTS, ...prof(pid) });
  const profDirty = pid => profEditing && JSON.stringify({ ...PROFILE_DEFAULTS, ...profDraft }) !== JSON.stringify(profBase(pid));
  // закрыть редактор с несохранёнными изменениями — только после подтверждения
  const confirmDiscard = () => confirm('Изменения оформления не сохранены. Выйти без сохранения?');
  $('#profileModal')._beforeClose = () => !profDirty($('#profileBody').dataset.pid) || confirmDiscard();

  function openProfile(pid, name) {
    if (!state) return;
    profEditing = false;
    profTab = 'nick';
    profDraft = profBase(pid);
    renderProfile(pid, name);
    openModal('#profileModal');
  }

  // данные профиля считаются из комнаты (как раньше)
  function profileData(pid, name) {
    const online = people.find(x => x.pid === pid);
    const mine = pid === myPid();
    const avatar = online?.avatar || state.films.flatMap(f => f.votes || []).find(v => v.id === pid && v.avatar)?.avatar || (account.user && mine ? account.user.avatar : '');
    const added = state.films.filter(f => isBy(f, pid, name));
    const wins = state.history.filter(h => isBy(h.film, pid, name)).map(h => h.film);
    const voted = state.films.filter(f => (f.votes || []).some(v => v.id === pid));
    const freq = new Map();
    const seen = new Set();
    for (const f of [...added, ...wins]) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      for (const g of f.genres || []) freq.set(g, (freq.get(g) || 0) + 1);
    }
    const genres = [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a)).slice(0, 4);
    const rated = state.history.filter(h => isBy(h.film, pid, name)).map(avgRating).filter(a => a !== null);
    const avgOfHis = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
    const modNow = state.modifiers?.[pid]?.factor && state.modifiers[pid].factor !== 1 ? state.modifiers[pid] : null;
    const myPerfs = (state.perfs || []).filter(x => (x.singerPid ? x.singerPid === pid : x.singer === name));
    const perfScores = myPerfs.map(x => Object.values(x.ratings || {}).map(r => r.score)).filter(a => a.length).map(a => a.reduce((s, v) => s + v, 0) / a.length);
    const stats = {
      ratedGiven: state.history.filter(h => h.ratings?.[pid]).length, wins: wins.length, avgOfHis, ratedN: rated.length,
      added: added.length, perfs: myPerfs.length, perfRated: perfScores.length,
      perfAvg: perfScores.length ? perfScores.reduce((a, b) => a + b, 0) / perfScores.length : 0, reacts: state.reacts?.[pid] || 0, quizWins: state.quizWins?.[pid] || 0,
    };
    const earned = BADGES.filter(b => b.test(stats));
    const locked = BADGES.filter(b => !b.test(stats));
    return { mine, online, avatar, added, wins, voted, genres, avgOfHis, modNow, stats, earned, locked };
  }

  const avaHtml = (pid, name, p, avatar, cls = 'profile-ava') => (avatar
    ? `<img class="${cls}${frameCls(pid, p)}" style="${frameVars(pid, p)}" src="${esc(pimg(avatar))}" alt="">`
    : `<span class="${cls}${frameCls(pid, p)}" style="background:hsl(${hue(name)} 55% 42%);${frameVars(pid, p)}">${initial(name)}</span>`);

  // бейдж: полученный цветной; неполученный приглушённый, с прогрессом и подсказкой, как получить
  function badgeHtml(b, on, stats) {
    const prog = String(b.prog(stats));
    const m = prog.match(/^(\d+)\/(\d+)$/);
    const num = m ? Number(m[1]) : Number(prog.replace(',', '.')) || 0;
    const goal = m ? Number(m[2]) : 8;
    const pct = Math.max(0, Math.min(100, (num / goal) * 100));
    const label = m ? `${m[1]} из ${m[2]}` : num ? `средняя ${prog} из 8` : 'пока нет оценок';
    const tip = on ? `${b.name}: получен` : `Как получить: ${b.need}. Сейчас ${label}.`;
    return `<div class="bdg${on ? ' on' : ''}" data-tt="${esc(tip)}" tabindex="0"><span class="bdg-ico"><svg viewBox="0 0 24 24">${b.icon}</svg></span><span class="bdg-txt"><b>${b.name}</b>${on ? '<small>получен</small>' : `<small>${label}</small><i class="bdg-bar"><i style="width:${pct}%"></i></i>`}</span></div>`;
  }

  function renderProfile(pid, name) {
    const body = $('#profileBody');
    body.dataset.pid = pid;
    body.dataset.name = name;
    const d = profileData(pid, name);
    const card = $('#profileModal .profile-card');
    if (d.mine && profEditing) return renderProfileEditor(pid, name, d, card);
    const p = prof(pid);
    card.className = 'modal-card profile-card' + (p.banner && p.banner !== 'none' ? ` bn-${p.banner}` : '') + (p.cover?.img ? ' has-cover' : '');
    const you = d.mine;
    const row = list => `<div class="poster-row">${list.slice(0, 8).map(f => `<i title="${esc(f.title)}" style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i>`).join('')}${list.length > 8 ? `<span>+${list.length - 8}</span>` : ''}</div>`;
    const sec = (title, list) => (list.length ? `<section class="profile-sec"><h3>${title}</h3>${row(list)}</section>` : '');
    const n = d.added.length, w = d.wins.length;
    body.innerHTML = `
      ${coverHtml(p.cover)}
      <div class="profile-head">
        ${avaHtml(pid, name, p, d.avatar)}
        <div class="profile-id">
          <h2>${nick(pid, name, p)}</h2>
          ${p.status ? `<p class="profile-status">${esc(p.status)}</p>` : ''}
          <div class="profile-tags"><span>${pid.startsWith('d') ? 'Discord' : 'Гость'}</span>${d.online ? '<span class="online">в комнате</span>' : ''}${you ? '<span>это вы</span>' : ''}${d.modNow ? `<span class="${d.modNow.factor < 1 ? 'down' : 'up'}">${fmtFactor(d.modNow.factor)} до выпадения ${you ? 'вашего' : 'его'} фильма</span>` : ''}</div>
        </div>
      </div>
      ${you ? '<button type="button" class="btn btn-ghost pe-open" data-pedit><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>Изменить оформление</button>' : ''}
      ${isRoomOwner() && !you ? `<section class="profile-sec profile-own"><h3>Создатель комнаты</h3><div class="grp">
        <label class="check row"><input type="checkbox" role="switch" data-person-set="off" ${isOff(pid) ? '' : 'checked'}><span class="box"></span><span class="check-text">Участвует в колесе <button type="button" class="hint" data-hint="Если человека сегодня нет, выключите: его фильмы уйдут с колеса, но останутся в списке. Пока идёт выбывание, менять нельзя." aria-label="Подсказка: участвует в колесе">?</button></span></label>
        <label class="check row"><input type="checkbox" role="switch" data-person-set="noAdd" ${state.noAdd?.includes(pid) ? '' : 'checked'}><span class="box"></span><span class="check-text">Может добавлять фильмы</span></label>
        <label class="check row"><input type="checkbox" role="switch" data-person-set="noRate" ${state.noRate?.includes(pid) ? '' : 'checked'}><span class="box"></span><span class="check-text">Может оценивать фильмы <button type="button" class="hint" data-hint="Запрет действует на новые оценки. Уже поставленные снимает кнопка «Снять его оценки»." aria-label="Подсказка: может оценивать фильмы">?</button></span></label>
      </div>${ratedBy(pid) ? `<button type="button" class="link-btn rate-clear" data-person-unrate>Снять его оценки (${ratedBy(pid)})</button>` : ''}</section>` : ''}
      <div class="profile-stats">
        <div><b>${n}</b><span>${you ? plural(n, 'ваш фильм', 'ваших фильма', 'ваших фильмов') : plural(n, 'фильм', 'фильма', 'фильмов')} в колесе</span></div>
        <div><b>${w}</b><span>${plural(w, 'раз выбрали', 'раза выбрали', 'раз выбрали')} ${you ? 'ваш' : 'его'} фильм</span></div>
        <div><b>${d.avgOfHis !== null ? d.avgOfHis.toFixed(1).replace('.', ',') : '—'}</b><span>средняя оценка ${you ? 'ваших' : 'его'} фильмов</span></div>
      </div>
      <section class="profile-sec"><h3>Бейджи <span class="m">${d.earned.length} из ${BADGES.length}</span></h3><div class="bdgs">${d.earned.map(b => badgeHtml(b, true, d.stats)).join('')}${d.locked.map(b => badgeHtml(b, false, d.stats)).join('')}</div></section>
      ${d.genres.length ? `<section class="profile-sec"><h3>Любимые жанры</h3><div class="chips">${d.genres.map(g => `<span class="chip on-static">${esc(g)}</span>`).join('')}</div></section>` : ''}
      ${p.winTrack ? `<section class="profile-sec"><h3>Победная музыка <span class="m">играет, когда выпал ${you ? 'ваш' : 'его'} фильм</span></h3><div class="pe-win">${ytRowHtml(p.winTrack)}</div></section>` : ''}
      ${sec(`${you ? 'Хочу посмотреть' : 'Хочет посмотреть'} <span class="m">${d.voted.length} из ${votesMax(pid)} голосов</span>`, d.voted)}
      ${sec(you ? 'Выбирали ваши фильмы' : 'Выбирали его фильмы', d.wins)}
      ${sec(you ? 'Вы добавили в колесо' : 'Добавил(а) в колесо', d.added)}`;
  }

  // редактор оформления: закреплённое превью сверху, вкладки, закреплённые «Сохранить / Отмена» снизу
  function renderProfileEditor(pid, name, d, card) {
    const p = { ...PROFILE_DEFAULTS, ...profDraft };
    card.className = 'modal-card profile-card editing';
    const opt = (attr, val, on, inner, label, extra = '') => `<button type="button" class="opt${on ? ' on' : ''}${extra}" ${attr}="${esc(val)}" aria-pressed="${on}" title="${esc(label)}">${inner}${label ? `<small>${esc(label)}</small>` : ''}</button>`;
    const sample = over => nick(pid, 'Ник', { ...p, icon: '', badge: '', ...over });
    const solids = PROFILE_COLORS.filter(c => !c.startsWith('grad:'));
    const grads = PROFILE_COLORS.filter(c => c.startsWith('grad:'));
    const colorOpt = c => opt('data-pc', c, (p.color || '') === c, `<i class="opt-sw" style="background:${c ? (c.startsWith('grad:') ? GRADS[c.slice(5)][0] : c) : 'var(--s3)'}">${c ? '' : '<svg viewBox="0 0 24 24"><path d="M6 6l12 12"/></svg>'}</i>`, '', ' opt-color');
    const tabs = { nick: 'Ник', avatar: 'Аватар', profile: 'Профиль', shop: 'Магазин' };
    // картинки для баннера: постеры фильмов комнаты (на колесе и выпавших) и обложки игр; трейлеры — у игр из Steam
    const seenImg = new Set();
    const coverPics = [...state.films, ...state.history.map(h => h.film)].filter(f => f.poster && !seenImg.has(f.poster) && seenImg.add(f.poster)).slice(0, 24).map(f => ({ img: f.poster, title: f.title }))
      .concat((state.games || []).filter(g => g.cover).slice(0, 24).map(g => ({ img: g.cover, title: g.title })));
    const coverLive = (state.games || []).filter(g => g.trailer && g.cover).slice(0, 24).map(g => ({ img: g.cover, video: g.trailer, title: g.title }));
    const sameCover = c => (p.cover?.img || '') === (c?.img || '') && (p.cover?.video || '') === (c?.video || '');
    const coverOpt = c => opt('data-pcover', c ? JSON.stringify({ img: c.img, video: c.video || '' }) : '', sameCover(c),
      c ? `<span class="opt-cover"><img src="${esc(pimg(c.img))}" alt="" loading="lazy">${c.video ? '<i>▶</i>' : ''}</span>` : '<span class="opt-cover none"><svg viewBox="0 0 24 24"><path d="M6 6l12 12"/></svg></span>',
      c ? c.title : 'Без баннера', ' opt-wide');
    const buyCard = (key, about) => { const it = shopItem(key); return it ? `<div class="shop-card">${Coins.ICON}<span><b>${esc(it.name)}</b><small>${about}</small></span><button type="button" class="btn btn-primary sm" data-buy="${key}">${it.price}</button></div>` : ''; };
    const coverPane = `
        <section class="pe-group"><h4>Баннер <span class="m">картинка сверху профиля</span></h4>
          ${iOwn('cover') || iOwn('coverLive')
            ? `<div class="opt-grid covers">${coverOpt(null)}${coverPics.map(coverOpt).join('')}</div>`
            : buyCard('cover', 'постер любого фильма или обложка игры из комнаты')}
          ${iOwn('coverLive')
            ? (coverLive.length ? `<h5>Живые</h5><div class="opt-grid covers">${coverLive.map(coverOpt).join('')}</div>` : '<p class="note">Живые баннеры — трейлеры игр из Steam со страницы «Во что играем». Пока таких игр нет.</p>')
            : buyCard('coverLive', 'трейлер игры без звука вместо картинки')}</section>`;
    // магазин: всё сразу, с превью; купленное — отметкой
    const shopPreview = key => {
      const [kind, v] = key.split(':');
      if (kind === 'frame') return `<span class="opt-ava-wrap">${avaHtml(pid, name, { ...p, frame: v }, d.avatar, 'opt-ava')}</span>`;
      if (kind === 'fx') return `<span class="opt-sample">${sample({ effect: v })}</span>`;
      // в комнате без постеров вместо картинки — заглушка-градиент, а не значок битой картинки
      const pic = coverPics[0]?.img;
      return `<span class="opt-cover${pic ? '' : ' blank'}">${pic ? `<img src="${esc(pimg(pic))}" alt="">` : ''}${key === 'coverLive' ? '<i>▶</i>' : ''}</span>`;
    };
    const shopPane = `
        <section class="pe-group"><h4>Монеты <span class="m">${Coins.fmt(state.coins?.[pid] ?? 0)} на счету · капают за сеансы, оценки и ставки</span></h4>
          <div class="opt-grid wide shop-grid">${Object.entries(state.shop || {}).map(([key, it]) => iOwn(key)
            ? opt('data-ptab', key.startsWith('frame') ? 'avatar' : key.startsWith('fx') ? 'nick' : 'profile', false, shopPreview(key), `${it.name} · куплено`, ' paid')
            : opt('data-buy', key, false, shopPreview(key), `${it.name} · ${it.price}`, ' locked')).join('')}</div>
          <p class="note">Всё, что было бесплатным, бесплатным и осталось. Купленное навсегда ваше и выбирается в своём разделе.</p></section>`;
    const panes = {
      nick: `
        <section class="pe-group"><h4>Цвет</h4>
          <div class="opt-grid colors">${solids.map(colorOpt).join('')}</div>
          <h5>Градиенты</h5>
          <div class="opt-grid colors">${grads.map(colorOpt).join('')}</div></section>
        <section class="pe-group"><h4>Эффект</h4><div class="opt-grid wide">${PROFILE_EFFECTS.map(([k, t]) => paidOpt(opt, 'fx', 'data-pe', k, p.effect === k, `<span class="opt-sample">${sample({ effect: k })}</span>`, t)).join('')}</div></section>
        <section class="pe-group"><h4>Шрифт</h4><div class="opt-grid wide">${PROFILE_FONTS.map(([k, t]) => opt('data-pn', k, (p.font || 'default') === k, `<span class="opt-sample">${sample({ font: k })}</span>`, t)).join('')}</div></section>
        <section class="pe-group"><h4>Значок у ника</h4><div class="opt-grid icons">${PROFILE_ICONS.map(ic => opt('data-pi', ic, (p.icon || '') === ic, `<span class="opt-ico">${ic || '<svg viewBox="0 0 24 24"><path d="M6 6l12 12"/></svg>'}</span>`, '')).join('')}</div></section>`,
      avatar: `
        <section class="pe-group"><h4>Рамка</h4><div class="opt-grid wide">${PROFILE_FRAMES.map(([k, t]) => paidOpt(opt, 'frame', 'data-pf', k, p.frame === k, `<span class="opt-ava-wrap">${avaHtml(pid, name, { ...p, frame: k }, d.avatar, 'opt-ava')}</span>`, t)).join('')}</div></section>`,
      shop: shopPane,
      profile: `${account.user ? coverPane : ''}
        <section class="pe-group"><h4>Фон</h4><div class="opt-grid wide">${PROFILE_BANNERS.map(([k, t]) => opt('data-pb', k, p.banner === k, `<span class="opt-bn bn-box bn-${k}"></span>`, t)).join('')}</div></section>
        <section class="pe-group"><h4>Бейдж у ника <span class="m">из полученных</span></h4>
          ${d.earned.length ? `<div class="opt-grid wide">${opt('data-pbadge', '', !p.badge, '<span class="opt-ico"><svg viewBox="0 0 24 24"><path d="M6 6l12 12"/></svg></span>', 'Не показывать')}${d.earned.map(b => opt('data-pbadge', b.id, p.badge === b.id, `<span class="opt-ico badge-ico"><svg viewBox="0 0 24 24">${b.icon}</svg></span>`, b.name)).join('')}</div>` : '<p class="note">Пока нет полученных бейджей. Как их получить — в профиле, по наведению на бейдж.</p>'}</section>
        <section class="pe-group"><h4>Статус</h4><input id="peStatus" maxlength="60" placeholder="Например: сегодня пою Земфиру" value="${esc(p.status || '')}"></section>
        <section class="pe-group"><h4>Победная музыка <span class="m">играет у всех, когда выпал ваш фильм</span></h4>
          ${p.winTrack ? `<div class="pe-win">${ytRowHtml(p.winTrack)}<button type="button" class="btn btn-ghost" data-pwin-clear>Убрать</button></div>` : ''}
          <input id="peWinQ" placeholder="${p.winTrack ? 'Выбрать другой трек' : 'Название трека или ссылка на YouTube'}" autocomplete="off">
          <div class="yt-results" id="peWinResults"></div></section>`,
    };
    $('#profileBody').innerHTML = `
      <div class="pe-top">
        <div class="pe-bar"><button type="button" class="pe-back" data-pback><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>Назад</button><h2>Оформление</h2></div>
        <div class="pe-preview bn-box${p.banner && p.banner !== 'none' ? ` bn-${p.banner}` : ''}${p.cover?.img ? ' has-cover' : ''}">
          ${coverHtml(p.cover, 'pe-cover')}
          ${avaHtml(pid, name, p, d.avatar)}
          <div class="profile-id"><h3>${nick(pid, name, p)}</h3>${p.status ? `<p class="profile-status">${esc(p.status)}</p>` : '<p class="profile-status m">Без статуса</p>'}</div>
        </div>
        <div class="tabs pe-tabs" id="peTabs" role="tablist"><span class="tabs-ind"></span>${Object.entries(tabs).filter(([k]) => k !== 'shop' || account.user).map(([k, t]) => `<button type="button" role="tab" data-ptab="${k}" class="${profTab === k ? 'on' : ''}" aria-selected="${profTab === k}">${t}</button>`).join('')}</div>
      </div>
      <div class="pe-body">${panes[profTab]}</div>
      <div class="pe-foot"><button type="button" class="btn btn-ghost" data-pcancel>Отмена</button><button type="button" class="btn btn-primary" data-psave>Сохранить</button></div>`;
    requestAnimationFrame(() => placeSeg($('#peTabs')));
  }

  // переключатели создателя в чужом профиле: «Участвует в колесе», «Может добавлять фильмы», «Может оценивать фильмы»
  $('#profileBody').addEventListener('change', e => {
    const t = e.target.closest('[data-person-set]');
    if (t) setPerson($('#profileBody').dataset.pid, { [t.dataset.personSet]: !t.checked });
  });
  // сколько фильмов человек оценил: кнопка «Снять его оценки» видна, только если есть что снимать
  const ratedBy = pid => state.history.filter(h => h.ratings?.[pid]).length;
  $('#profileBody').addEventListener('click', e => {
    if (!e.target.closest('[data-person-unrate]')) return;
    const pid = $('#profileBody').dataset.pid, n = ratedBy(pid);
    if (confirm(`Снять все оценки, которые поставил(а) ${$('#profileBody').dataset.name || 'этот человек'}? Это ${n} ${plural(n, 'фильм', 'фильма', 'фильмов')}. Бонусы и штрафы авторов посчитаются без них, вернуть оценки нельзя.`)) setPerson(pid, { clearRatings: true });
  });
  // победная музыка: поиск по названию или ссылка; поле живёт, пока не перерисовали редактор
  let peFound = [], peTimer = null, peSeq = 0;
  $('#profileBody').addEventListener('input', e => {
    if (e.target.id !== 'peWinQ') return;
    clearTimeout(peTimer);
    const q = e.target.value.trim(), box = $('#peWinResults');
    const vid = ytLinkVid(q);
    // ссылка: название трека сервер возьмёт у YouTube при сохранении
    if (vid) { peFound = [{ vid, title: 'Трек по ссылке', author: 'название подтянется при сохранении' }]; box.innerHTML = ytRowHtml(peFound[0]); return; }
    if (q.length < 2) { peFound = []; box.innerHTML = ''; return; }
    peTimer = setTimeout(async () => {
      const my = ++peSeq;
      box.innerHTML = '<p class="note">Ищу на YouTube…</p>';
      try { const list = await ytFind(q); if (my === peSeq) { peFound = list; box.innerHTML = list.length ? list.map(t => ytRowHtml(t)).join('') : '<p class="note">Ничего не нашлось</p>'; } }
      catch (err) { if (my === peSeq) box.innerHTML = `<p class="note">${esc(err.message)}</p>`; }
    }, 400);
  });
  $('#profileBody').addEventListener('input', e => {
    if (e.target.id !== 'peStatus') return;
    profDraft.status = e.target.value;
    // превью статуса — без перерисовки всего редактора, чтобы не терять фокус
    const st = $('#profileBody .pe-preview .profile-status');
    if (st) { st.textContent = e.target.value || 'Без статуса'; st.classList.toggle('m', !e.target.value); }
  });
  $('#profileBody').addEventListener('click', async e => {
    const body = $('#profileBody');
    const pid = body.dataset.pid, name = body.dataset.name;
    const t = e.target.closest('button');
    if (!t) return;
    if (t.matches('[data-pedit]')) { profEditing = true; profTab = 'nick'; profDraft = profBase(pid); return renderProfile(pid, name); }
    if (t.matches('[data-pback]')) { if (profDirty(pid) && !confirmDiscard()) return; profEditing = false; profDraft = profBase(pid); return renderProfile(pid, name); }
    if (t.matches('[data-pcancel]')) { profEditing = false; profDraft = profBase(pid); return renderProfile(pid, name); }
    if (t.dataset.ptab) { profTab = t.dataset.ptab; renderProfile(pid, name); $('#profileBody .pe-body').scrollTop = 0; return; }
    if (t.dataset.buy) {
      if (!(await buyItem(t.dataset.buy, pid))) return;
      const [kind, v] = t.dataset.buy.split(':');
      if (kind === 'frame') profDraft.frame = v;
      if (kind === 'fx') profDraft.effect = v;
    } else if (t.dataset.pcover !== undefined) profDraft.cover = t.dataset.pcover ? JSON.parse(t.dataset.pcover) : null;
    else if (t.dataset.pc !== undefined) profDraft.color = t.dataset.pc;
    else if (t.dataset.pe) profDraft.effect = t.dataset.pe;
    else if (t.dataset.pf) profDraft.frame = t.dataset.pf;
    else if (t.dataset.pb) profDraft.banner = t.dataset.pb;
    else if (t.dataset.pn) profDraft.font = t.dataset.pn;
    else if (t.dataset.pi !== undefined) profDraft.icon = t.dataset.pi;
    else if (t.dataset.pbadge !== undefined) profDraft.badge = t.dataset.pbadge;
    else if (t.dataset.pick && profEditing) {
      const tr = peFound.find(x => x.vid === t.dataset.pick);
      if (!tr) return;
      profDraft.winTrack = { vid: tr.vid, title: tr.title, author: tr.author };
    } else if (t.matches('[data-pwin-clear]')) profDraft.winTrack = null;
    else if (t.matches('[data-psave]')) {
      try {
        await api('/profile', { method: 'POST', body: { ...profDraft, cid: me.cid } });
        profilesMap[pid] = { ...profDraft };
        profEditing = false;
        toast('Профиль обновлён');
        render();
      } catch (err) { return toast(err.message, true); }
    } else return;
    // выбор варианта: перерисовываем, сохраняя прокрутку списка
    const sc = $('#profileBody .pe-body')?.scrollTop || 0;
    renderProfile(pid, name);
    const pb = $('#profileBody .pe-body');
    if (pb) pb.scrollTop = sc;
  });

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-person]');
    if (!t || !t.dataset.person) return;
    e.preventDefault();
    openProfile(t.dataset.person, t.dataset.name || 'Без имени');
  });

  // ---- фильтры (общие для комнаты) ----
  function saveFilters(patch) {
    state.filters = { ...state.filters, ...patch };
    syncWheel();
    render();
    api(`/rooms/${roomId}`, { method: 'PATCH', body: { filters: state.filters } }).catch(e => toast(e.message, true));
  }
  function renderFilters(locked) {
    const F = state.filters || { on: false, maxRuntime: 0, minYear: 0, genres: [] };
    $('#filtersOn').checked = F.on;
    $('#filtersOn').disabled = locked;
    $('#filtersBody').hidden = !F.on;
    $('#filtersBody').classList.toggle('locked', locked);
    if (!F.on) return;
    $$('#fRuntime button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === F.maxRuntime));
    $$('#fYear button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === F.minYear));
    requestAnimationFrame(() => { placeSeg($('#fRuntime')); placeSeg($('#fYear')); });
    const freq = new Map();
    for (const f of state.films) for (const g of f.genres || []) freq.set(g.toLowerCase(), (freq.get(g.toLowerCase()) || 0) + 1);
    const genres = [...new Set([...F.genres, ...[...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a))])];
    $('#fGenres').innerHTML = genres.length
      ? genres.map(g => `<button class="chip${F.genres.includes(g) ? ' on' : ''}" data-g="${esc(g)}">${esc(g)}</button>`).join('')
      : '<span class="note">Жанры появятся, когда подгрузятся данные фильмов</span>';
    const fit = state.films.filter(matchesFilters).length;
    const noLen = F.maxRuntime ? state.films.filter(f => !f.runtime).length : 0;
    $('#filtersNote').textContent = `Подходит ${fit} из ${state.films.length}.` + (noLen ? ` У ${noLen} нет длительности, их фильтр по длине не отсекает.` : '');
  }
  $('#filtersOn').addEventListener('change', e => saveFilters({ on: e.target.checked }));
  $('#fRuntime').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) saveFilters({ maxRuntime: Number(b.dataset.v) }); });
  $('#fYear').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) saveFilters({ minYear: Number(b.dataset.v) }); });
  $('#fGenres').addEventListener('click', e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    const g = b.dataset.g, cur = state.filters.genres || [];
    saveFilters({ genres: cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g] });
  });

  function renderPeople(list) {
    people = list;
    const people_ = list;
    const row = p => `<button class="menu-item person-item" data-person="${esc(p.pid || '')}" data-name="${esc(p.name)}"><span class="ava${frameCls(p.pid)}" style="background:hsl(${hue(p.name)} 55% 42%);${frameVars(p.pid)}">${p.avatar ? `<img src="${esc(pimg(p.avatar))}" alt="">` : initial(p.name)}</span><span>${nick(p.pid, p.name)}${p.pid === myPid() ? ' <small>это вы</small>' : p.pid?.startsWith('d') ? ' <small>Discord</small>' : ''}</span></button>`;
    // аватарки в шапке, как раньше: клик — профиль, при наведении имя; лишние — «+N» со списком
    $('#people').innerHTML = list.slice(0, 6).map(p => `<span class="ava${frameCls(p.pid)}" style="background:hsl(${hue(p.name)} 55% 42%);${frameVars(p.pid)}" data-tip="${esc(p.name)}" data-person="${esc(p.pid || '')}" data-name="${esc(p.name)}">${p.avatar ? `<img src="${esc(pimg(p.avatar))}" alt="">` : initial(p.name)}</span>`).join('')
      + (list.length > 6 ? `<button type="button" class="ava ava-more" data-people-more title="Все в комнате">+${list.length - 6}</button>` : '');
    $('#peopleNum').textContent = String(list.length);
    $('#peopleBtn').setAttribute('aria-label', `В комнате ${list.length} ${plural(list.length, 'человек', 'человека', 'человек')}`);
    $('#peopleMenu').innerHTML = `<div class="menu-label">В комнате</div>` + list.map(row).join('');
    // меню уже открыто: пункты просто появляются, каскад только при открытии (finish — только у каскада: у ников бесконечные анимации)
    if (!$('#peopleMenu').hidden) for (const a of $('#peopleMenu').getAnimations({ subtree: true })) if (a.animationName === 'menuItem') a.finish();
  }

  // ---- действия с фильмами ----
  async function removeFilm(id) {
    try { await api(`/rooms/${roomId}/films/${id}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' }); }
    catch (e) { toast(e.message, true); }
  }

  // создатель: отключить человека из колеса, запретить ему добавлять фильмы или оценивать, снять его оценки
  async function setPerson(pid, patch) {
    try {
      await api(`/rooms/${roomId}/person`, { method: 'POST', body: { pid, ...patch, cid: me.cid } });
      const name = state.films.find(f => personOf(f) === pid)?.addedBy || people.find(p => p.pid === pid)?.name || $('#profileBody').dataset.name || 'Человек';
      if (patch.off !== undefined) toast(patch.off ? `${name} не участвует: его фильмов нет на колесе` : `${name} снова на колесе`);
      if (patch.noAdd !== undefined) toast(patch.noAdd ? `${name} больше не может добавлять фильмы` : `${name} снова может добавлять фильмы`);
      if (patch.noRate !== undefined) toast(patch.noRate ? `${name} больше не может оценивать фильмы` : `${name} снова может оценивать фильмы`);
      if (patch.clearRatings) { toast(`Сняты оценки: ${name}. Бонусы авторов пересчитаны`); renderProfile(pid, $('#profileBody').dataset.name); }
    } catch (err) {
      toast(err.message, true);
      // переключатель в профиле вернуть как было
      if (!$('#profileModal').hidden && $('#profileBody').dataset.pid === pid) renderProfile(pid, $('#profileBody').dataset.name);
    }
  }

  // свёрнутые группы запоминаются для комнаты в этом браузере
  const collapsed = new Set(ls.get('collapsed_' + roomId, []));
  function toggleGroup(head) {
    const pid = head.dataset.group;
    if (collapsed.has(pid)) collapsed.delete(pid); else collapsed.add(pid);
    ls.set('collapsed_' + roomId, [...collapsed]);
    const closed = collapsed.has(pid);
    head.parentElement.classList.toggle('closed', closed);
    head.setAttribute('aria-expanded', String(!closed));
    head.title = closed ? 'Развернуть' : 'Свернуть';
  }
  $('#filmList').addEventListener('keydown', e => {
    const head = e.target.closest('[data-group]');
    // Enter и пробел на кнопках внутри шапки (отключить, бонус) нажимают их, а не сворачивают группу
    if (head && e.target === head && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleGroup(head); }
    if (e.target.classList.contains('off-fold') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleOffFold(); }
  });
  const toggleOffFold = () => { offOpen = !offOpen; ls.set('offOpen', offOpen); render(); };
  $('#filmList').addEventListener('click', async e => {
    if (e.target.closest('.off-fold')) return toggleOffFold();
    const off = e.target.closest('[data-off]');
    if (off) return setPerson(off.dataset.off, { off: !isOff(off.dataset.off) });
    const head = e.target.closest('[data-group]');
    if (head) { if (!e.target.closest('[data-person], .mod-chip')) toggleGroup(head); return; }
    const row = e.target.closest('.film');
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.closest('[data-vote-film]')) return voteFilm(id);
    const w = e.target.closest('[data-w]');
    if (w) {
      try { await api(`/rooms/${roomId}/films/${id}`, { method: 'PATCH', body: { delta: Number(w.dataset.w), cid: me.cid } }); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (e.target.closest('[data-del]')) return removeFilm(id);
    showDetail(state.films.find(f => f.id === id));
  });

  // вкладки левой колонки: фильмы и уже выпавшие
  function setLp(tab, now = false) {
    $$('#lpTabs button').forEach(b => { b.classList.toggle('on', b.dataset.lp === tab); b.setAttribute('aria-selected', String(b.dataset.lp === tab)); });
    // «по очереди»: старая вкладка гаснет, потом на её месте проявляется новая (вместе им тесно — список прыгнул бы)
    clearTimeout(lpT);
    const panes = $$('.lp-pane'), next = panes.find(x => x.dataset.lpp === tab), cur = panes.find(x => x !== next && !x.hidden);
    const go = () => { vis(next, true); measureSb(); };
    if (cur && !now) { vis(cur, false); lpT = setTimeout(go, FX_OUT); } else { if (cur) { vis(cur, true); cur.hidden = true; } go(); }
    placeSeg($('#lpTabs'));
  }
  let lpT = 0;
  // ширина полосы прокрутки списков: строки сдвигаются на неё, чтобы колонки списка совпадали с карточками над ним
  function measureSb() {
    const l = $$('.film-list, .history-list').find(x => x.offsetWidth);
    if (l) $('#filmsPanel').style.setProperty('--sb', `${l.offsetWidth - l.clientWidth}px`);
  }
  addEventListener('resize', measureSb);
  requestAnimationFrame(measureSb);
  $('#lpTabs').addEventListener('click', e => { const b = e.target.closest('[data-lp]'); if (b) setLp(b.dataset.lp); });

  $('#historyList').addEventListener('click', e => {
    const h = e.target.closest('[data-h]');
    if (h) showHist(state.history[h.dataset.h]?.hid);
  });
  function showHist(hid) {
    const h = state.history.find(x => x.hid === hid);
    if (h) showDetail(h.film, true, h);
  }

  // ---------- монеты: кошелёк служебной строкой под голосами, ставки — в карточке фильма (анимации — coins.js) ----------
  const myCoins = () => state?.coins?.[myPid()] ?? 0;
  let coinBusy = 0; // до этого момента число в кошельке ведёт анимация, состояние комнаты его не трогает
  const odds = (W, total, id) => { const ch = total ? (W.get(id) || 0) / total : 0; return ch ? Math.min(5, Math.max(1.1, Math.round((0.9 / ch) * 10) / 10)) : 0; }; // как betOdds на сервере
  const fmtOdds = x => '×' + String(x).replace('.', ',');
  function renderCoins() {
    const row = $('#myCoins');
    if (!row.firstChild) row.innerHTML = `${Coins.ICON}<span class="coin-n"></span>`;
    const n = row.querySelector('.coin-n');
    if (!account.user) {
      n.textContent = '—'; delete n.dataset.v; $('#myBet').hidden = true;
      row.dataset.tt = 'Монеты и ставки — у тех, кто вошёл через Discord: они общие для всех комнат и не потеряются вместе с браузером.';
      return;
    }
    if (Date.now() > coinBusy) Coins.roll(n, myCoins());
    const bets = state.bets || [], mine = bets.find(b => b.pid === myPid());
    const title = id => state.films.find(f => f.id === id)?.title || 'фильм';
    const bet = $('#myBet');
    bet.hidden = !mine;
    if (mine) { bet.dataset.film = mine.filmId; setHTML(bet, `${mine.amount} на «${esc(title(mine.filmId))}»${mine.locked ? ' · в игре' : ''}`); }
    row.dataset.tt = 'Монеты капают сами: +10 за сеанс, +20 когда выпал ваш фильм, +5 за оценку фильма, +15 когда ваш фильм оценили на 8+, +15 за победу в «Угадай мелодию». Не больше 60 в день.'
      + ' Тратятся на ставки (откройте фильм на колесе) и в магазине оформления — нажмите на эту строку. Коэффициент ставки обратен шансу фильма, не больше ×5, на шансы ставка не влияет.'
      + (bets.length ? ` Ставки сейчас: ${bets.map(b => `${b.name} — ${b.amount} на «${title(b.filmId)}»`).join(', ')}.` : '');
  }
  $('#myBet').addEventListener('click', e => showDetail(state.films.find(f => f.id === e.currentTarget.dataset.film)));
  $('#myCoins').addEventListener('click', () => {
    if (!account.user) return;
    openProfile(myPid(), account.user.name);
    profEditing = true; profTab = 'shop'; profDraft = profBase(myPid());
    renderProfile(myPid(), account.user.name);
  });
  function onCoins(msg) {
    const row = $('#myCoins'), n = row.querySelector('.coin-n');
    if (!n || !account.user) return;
    const { delta, reason, bal } = msg;
    Coins.note(row, delta, reason);
    // возвраты и перенос ставки — тихо, без россыпи; заработок и выигрыш — монетки летят из колеса в кошелёк
    const quiet = delta < 0 || /^Ставка (снята|вернулась|перенесена)/.test(reason);
    if (quiet) {
      Coins.roll(n, bal); Coins.bump(row, delta);
      if (delta < 0 && settings.sound) Sfx.pay();
      return;
    }
    const count = Math.min(10, Math.max(3, Math.round(delta / 5)));
    const base = bal - delta;
    coinBusy = Date.now() + 760 + count * 70 + 300;
    const box = $('#wheelBox').getBoundingClientRect();
    const x = box.width ? box.left + box.width / 2 : innerWidth / 2, y = box.width ? box.top + box.height / 2 : innerHeight / 2;
    Coins.burst(x, y, row.querySelector('.coin-ico'), count, i => {
      Coins.roll(n, base + Math.round(delta * (i + 1) / count));
      if (i === 0) Coins.bump(row, delta);
      if (settings.sound) Sfx.coin(i);
    });
  }
  function betHtml(f, W, total) {
    const k = odds(W, total, f.id);
    if (!k) return '';
    const bets = state.bets || [], mine = bets.find(b => b.pid === myPid());
    const others = bets.filter(b => b.filmId === f.id && b.pid !== myPid());
    const open = !state.spin && !state.elimActive && !state.series;
    const what = settings.mode === 'elimination' ? 'на победу в серии' : 'на этот фильм';
    let body;
    if (!account.user) body = '<p class="m">Ставки — после входа через Discord.</p>';
    else if (mine?.filmId === f.id) {
      body = `<p>Ваша ставка <b>${mine.amount}</b> · выигрыш <b>${Math.floor(mine.amount * (mine.locked ? mine.odds : k))}</b>${mine.locked ? ' · в игре' : ''}</p>`
        + (mine.locked ? '' : '<button class="btn btn-ghost sm" data-bet-cancel>Снять ставку</button>');
    } else if (!open) body = '<p class="m">Ставки закрыты, пока крутится колесо или идёт выбывание.</p>';
    else {
      const have = myCoins() + (mine?.amount || 0);
      const sums = [10, 25, 50, 100].filter(a => a <= have);
      body = sums.length
        ? `<div class="bet-sums">${sums.map(a => `<button class="btn btn-ghost sm" data-bet="${a}">${a}<span class="m">→ ${Math.floor(a * k)}</span></button>`).join('')}</div>`
          + (mine ? `<p class="m">Ставка на «${esc(state.films.find(x => x.id === mine.filmId)?.title || '')}» перенесётся сюда.</p>` : '')
        : '<p class="m">Не хватает монет: ставка от 10.</p>';
    }
    return `<div class="bet-box">
      <div class="bet-head">${Coins.ICON}<b>Ставка ${what}</b><span>${fmtOdds(k)}</span></div>
      ${body}
      ${others.length ? `<p class="bet-others">Уже поставили: ${others.map(b => `${esc(b.name)} — ${b.amount}`).join(', ')}</p>` : ''}
    </div>`;
  }
  async function placeBet(f, amount) {
    try {
      if (amount) await api(`/rooms/${roomId}/bet`, { method: 'POST', body: { filmId: f.id, amount, cid: me.cid } });
      else await api(`/rooms/${roomId}/bet?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' });
    } catch (err) { toast(err.message, true); return; }
    setTimeout(() => showDetail(state.films.find(x => x.id === f.id), false), 250);
  }
  function showBets(results) {
    for (const r of results) {
      const t = state.films.find(f => f.id === r.filmId)?.title || state.history.find(h => h.film.id === r.filmId)?.film.title || 'фильм';
      if (r.pid === myPid()) { if (!r.payout) toast(`Ставка на «${t}» не сыграла`); }
      else if (r.payout) toast(`${r.name} выиграл(а) ${r.payout} на ставке ${fmtOdds(r.odds)}`);
    }
  }

  function showDetail(f, fromHistory = false, h = null) {
    if (!f) return;
    detailHid = h?.hid || null;
    const active = activeFilms();
    const W = chanceWeights(active);
    const total = active.reduce((s, x) => s + W.get(x.id), 0);
    const inWheel = !fromHistory && active.some(x => x.id === f.id);
    const votes = f.votes || [];
    const votersLine = votes.length ? `<div class="voters-line">Хотят посмотреть: ${votes.map(v => `<button class="person" data-person="${esc(v.id)}" data-name="${esc(v.name)}">${esc(v.name)}</button>`).join(', ')}${!fromHistory ? ` <span class="m">около +${votePoints(f)}% колеса</span>` : ''}</div>` : '';
    $('#filmDetail').innerHTML = `<div class="detail">
      ${f.poster ? `<img src="${esc(pimg(f.poster))}" alt="">` : `<div class="noposter" style="${posterStyle(f)}"><span>${esc(f.title)}</span></div>`}
      <div>
        <h2>${esc(f.title)}</h2>
        ${f.original ? `<div class="orig">${esc(f.original)}</div>` : ''}
        ${facts(f)}
        ${inWheel ? `<div class="facts"><span>Вес <b>${f.weight}</b></span><span>Голосов <b>${votes.length}</b></span><span>Шанс <b>${(W.get(f.id) / total * 100).toFixed(1)}%</b></span></div>` : ''}
        ${votersLine}
        ${inWheel ? betHtml(f, W, total) : ''}
        ${h ? histRateHtml(h) : ''}
        <p>${f.overview ? esc(f.overview) : '<span class="muted">Описания нет.</span>'}</p>
        <div class="detail-actions">
          ${f.url ? `<a class="btn btn-primary" href="${esc(f.url)}" target="_blank" rel="noopener">${f.source === 'youtube' ? 'Открыть на YouTube' : 'Страница фильма'}</a>` : ''}
          ${watchBtn(f)}
          ${trailerBtn(f)}
          ${kpBtn(f)}
          ${!fromHistory ? `<button class="btn btn-ghost${iVoted(f) ? ' on' : ''}" data-vote-detail>${ICON.heart}${iVoted(f) ? 'Снять голос' : 'Хочу посмотреть'}</button>` : ''}
          ${!fromHistory && canDelete(f) ? `<button class="btn btn-ghost" data-rm>Удалить из колеса</button>` : ''}
          ${h && isRoomOwner() ? `<button class="btn btn-ghost" data-hdel title="Фильм вернётся на колесо, его оценки удалятся">Убрать из выпавших</button>` : ''}
        </div>
      </div></div>`;
    $('#filmDetail [data-hdel]')?.addEventListener('click', async () => {
      if (!confirm(`Убрать «${f.title}» из выпавших? Фильм вернётся на колесо, его оценки удалятся.`)) return;
      try { await api(`/rooms/${roomId}/history/${h.hid}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' }); closeModal('#filmModal'); toast('Фильм вернулся на колесо'); }
      catch (err) { toast(err.message, true); }
    });
    $$('#filmDetail [data-bet]').forEach(b => b.addEventListener('click', () => placeBet(f, Number(b.dataset.bet))));
    $('#filmDetail [data-bet-cancel]')?.addEventListener('click', () => placeBet(f, 0));
    $('#filmDetail [data-rm]')?.addEventListener('click', async () => { await removeFilm(f.id); closeModal('#filmModal'); });
    $('#filmDetail [data-vote-detail]')?.addEventListener('click', async () => {
      await voteFilm(f.id);
      setTimeout(() => showDetail(state.films.find(x => x.id === f.id), false), 250);
    });
    openModal('#filmModal');
  }

  // подсказки «?» и значки с data-tt: один плавающий слой поверх страницы
  const tipEl = $('#tip');
  let tipFor = null;
  function showTip(el) {
    const text = el.dataset.tt || el.dataset.hint;
    if (!text) return hideTip();
    tipFor = el;
    tipEl.textContent = text;
    vis(tipEl, true);
    const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 8 + h < innerHeight;
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${below ? r.bottom + 8 : r.top - h - 8}px`;
  }
  function hideTip() { tipFor = null; vis(tipEl, false); }
  const tipTarget = e => e.target.closest?.('.hint[data-hint], [data-tt]');
  document.addEventListener('pointerover', e => { const t = tipTarget(e); if (t && e.pointerType === 'mouse') showTip(t); });
  document.addEventListener('pointerout', e => { const t = tipTarget(e); if (t && t === tipFor && !t.contains(e.relatedTarget)) hideTip(); });
  document.addEventListener('focusin', e => { const t = tipTarget(e); if (t) showTip(t); });
  document.addEventListener('focusout', e => { if (tipTarget(e) === tipFor) hideTip(); });
  // на телефоне подсказка открывается и закрывается тапом
  document.addEventListener('click', e => {
    const t = tipTarget(e);
    if (t) { e.preventDefault(); if (tipFor === t && !tipEl.hidden && e.pointerType !== 'mouse') hideTip(); else showTip(t); return; }
    if (!tipEl.hidden) hideTip();
  }, true);
  document.addEventListener('scroll', hideTip, true);

  // выпадающие меню в шапке: «Развлечения» и «Кто в комнате»
  function setMenu(btn, menu, open) {
    vis(menu, open);
    btn.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button')?.focus({ preventScroll: true });
  }
  // «+N» у аватарок открывает тот же список, что и счётчик на узком экране
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-people-more]')) return;
    e.stopImmediatePropagation();
    vis($('#peopleMenu'), $('#peopleMenu').hidden || $('#peopleMenu').classList.contains('leaving'));
  });
  [['#funBtn', '#funMenu'], ['#peopleBtn', '#peopleMenu']].forEach(([b, m]) => {
    $(b).addEventListener('click', e => {
      e.stopPropagation();
      $$('.pop-menu').forEach(x => { if (x !== $(m)) vis(x, false); });
      setMenu($(b), $(m), $(m).hidden || $(m).classList.contains('leaving'));
    });
    $(m).addEventListener('keydown', e => { if (e.key === 'Escape') { setMenu($(b), $(m), false); $(b).focus(); } });
  });
  document.addEventListener('click', e => {
    // клик мимо меню или по пункту меню закрывает его
    for (const [b, m] of [['#funBtn', '#funMenu'], ['#peopleBtn', '#peopleMenu']]) {
      if ($(m).hidden || $(m).classList.contains('leaving')) continue;
      if (!e.target.closest(m) || e.target.closest('#funMenu button')) setMenu($(b), $(m), false);
    }
  });
  // телефон: фильмы — шторкой снизу, в свёрнутом виде видны заголовок и музыка
  const sheetMode = () => getComputedStyle($('#peekHead')).display !== 'none';
  function setSheet(open) {
    $('#filmsPanel').classList.toggle('open', open);
    $('#peekHead').setAttribute('aria-expanded', String(open));
    vis($('#sheetScrim'), open);
  }
  $('#peekHead').addEventListener('click', () => setSheet(!$('#filmsPanel').classList.contains('open')));
  $('#sheetScrim').addEventListener('click', () => setSheet(false));
  $('#wheelAddBtn').addEventListener('click', () => {
    setLp('films', true);
    if (sheetMode()) setSheet(true);
    $('#quickSearch').scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('#quickSearch').focus({ preventScroll: true });
  });

  // ---- добавление: одиночный фильм — полем над списком, несколько — окном «Добавить списком» ----
  $('#addBtn').addEventListener('click', () => {
    openModal('#addModal');
    setTimeout(() => { if (!$('#bulkEdit').hidden) $('#bulkInput').focus({ preventScroll: true }); }, 120);
  });

  let searchSeq = 0, lastResults = [];
  async function search(q, box) {
    const seq = ++searchSeq;
    if (q.length < 2) { box.innerHTML = ''; return; }
    let results = [];
    const ytLink = /youtu\.?be/i.test(q); // ссылка на ролик: сервер вернёт его как вариант для колеса, ключ сервиса фильмов не нужен
    if (provider !== 'none' || ytLink) {
      box.innerHTML = '<p class="note">Ищу…</p>';
      try { results = (await api('/search?q=' + encodeURIComponent(q) + srcParam())).results; }
      catch (e) { if (seq === searchSeq) toast(e.message, true); }
    }
    if (seq !== searchSeq) return;
    lastResults = results;
    box.innerHTML = results.map((r, i) => `<button class="res" data-i="${i}">
        <i style="${r.poster ? `background-image:url('${esc(pimg(r.poster))}')` : ''}"></i>
        <div><b>${esc(r.title)}</b><span>${[r.year, r.original, r.rating && `★ ${r.rating}`, r.source === 'youtube' && 'ролик с YouTube'].filter(Boolean).map(esc).join(', ')}</span></div>
        <span class="plus">${ICON.plus}</span></button>`).join('')
      + (ytLink ? '' : `<button class="res res-manual" data-manual><i></i><div><b>Добавить «${esc(q)}»</b><span>Без постера и описания</span></div><span class="plus">${ICON.plus}</span></button>`);
  }

  const qr = document.createElement('div');
  qr.id = 'quickResults';
  qr.className = 'results quick-results fx';
  qr.hidden = true;
  document.body.append(qr);
  function placeQuick() {
    if (qr.hidden) return;
    const r = $('#quickSearch').getBoundingClientRect();
    qr.style.left = `${r.left}px`;
    qr.style.top = `${r.bottom + 6}px`;
    qr.style.width = `${Math.max(r.width, 300)}px`;
    qr.style.maxHeight = `${Math.max(160, innerHeight - r.bottom - 20)}px`;
  }
  function showQuick(on) {
    vis(qr, on);
    $('#quickSearch').setAttribute('aria-expanded', String(on));
    placeQuick();
  }
  let quickTimer = null;
  $('#quickSearch').addEventListener('input', e => {
    clearTimeout(quickTimer);
    const q = e.target.value.trim();
    if (q.length < 2) { showQuick(false); qr.hidden = true; qr.innerHTML = ''; return; }
    quickTimer = setTimeout(() => { showQuick(true); search(q, qr).then(placeQuick); }, 300);
  });
  $('#quickSearch').addEventListener('focus', () => { if (qr.innerHTML && $('#quickSearch').value.trim().length > 1) showQuick(true); });
  $('#quickSearch').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); qr.querySelector('.res:not(.added)')?.click(); }
    if (e.key === 'Escape') showQuick(false);
    if (e.key === 'ArrowDown') { e.preventDefault(); qr.querySelector('.res')?.focus(); }
  });
  qr.addEventListener('keydown', e => {
    const items = [...qr.querySelectorAll('.res')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? $('#quickSearch') : items[i - 1]).focus(); }
    if (e.key === 'Escape') { showQuick(false); $('#quickSearch').focus(); }
  });
  document.addEventListener('click', e => { if (!qr.hidden && !e.target.closest('#quickResults, #quickSearch')) showQuick(false); });
  addEventListener('resize', placeQuick);
  document.addEventListener('scroll', placeQuick, true);
  qr.addEventListener('click', e => addFromResults(e, $('#quickSearch')));
  async function addFromResults(e, input) {
    const b = e.target.closest('.res');
    if (!b || b.classList.contains('added')) return;
    const film = b.dataset.manual !== undefined ? { title: input.value.trim() } : lastResults[b.dataset.i];
    try {
      const r = await api(`/rooms/${roomId}/films`, { method: 'POST', body: { ...film, by: me.name, cid: me.cid } });
      b.classList.add('added');
      b.querySelector('.plus').innerHTML = ICON.check;
      toast(r.voted.length ? `«${film.title}» уже есть, ваш голос отдан ему` : r.merged.length ? `«${film.title}» уже есть в колесе` : `«${film.title}» добавлен`);
    } catch (err) { toast(err.message, true); }
  }

  // ---- добавление списком: поиск по каждой строке, затем проверка ----
  // choice: индекс найденного варианта, 'raw' (как есть) или 'skip' (не добавлять)
  let bulk = [];

  async function addFilms(films) {
    const r = await api(`/rooms/${roomId}/films`, { method: 'POST', body: { films, by: me.name, cid: me.cid } });
    toast(`Добавлено: ${r.added.length}${r.merged.length ? `, уже были: ${r.merged.length}` : ''}${r.voted.length ? `, за ${r.voted.length} из них отдан ваш голос` : ''}${r.series?.length ? `, сериалы пропущены: ${r.series.length}` : ''}`);
  }
  async function findFilm(q) {
    try { return (await api('/search?q=' + encodeURIComponent(q) + srcParam())).results.slice(0, 6); } catch { return []; }
  }
  function showBulkReview(on) {
    $('#bulkEdit').hidden = on;
    $('#bulkReview').hidden = !on;
  }

  $('#bulkBtn').addEventListener('click', async () => {
    const lines = [...new Set($('#bulkInput').value.split('\n').map(s => s.trim()).filter(Boolean))].slice(0, 60);
    if (!lines.length) return;
    const btn = $('#bulkBtn');
    if (provider === 'none') {
      try { await addFilms(lines.map(title => ({ title }))); $('#bulkInput').value = ''; closeModal('#addModal'); }
      catch (err) { toast(err.message, true); }
      return;
    }
    btn.disabled = true;
    bulk = lines.map(query => ({ query, results: [], choice: 'raw', open: false }));
    let done = 0, next = 0;
    btn.textContent = `Ищу: 0 из ${lines.length}`;
    // по четыре запроса параллельно
    await Promise.all(Array.from({ length: Math.min(4, bulk.length) }, async () => {
      while (next < bulk.length) {
        const it = bulk[next++];
        it.results = await findFilm(it.query);
        it.choice = it.results.length ? 0 : 'raw';
        it.open = !it.results.length;
        btn.textContent = `Ищу: ${++done} из ${lines.length}`;
      }
    }));
    btn.disabled = false; btn.textContent = 'Найти фильмы';
    renderBulk();
    showBulkReview(true);
  });

  function renderBulk() {
    const missing = bulk.filter(it => !it.results.length).length;
    const count = bulk.filter(it => it.choice !== 'skip').length;
    $('#bulkSummary').innerHTML = `Будет добавлено <b>${count}</b> из ${bulk.length}${missing ? `, <span class="warn">не нашлось: ${missing}</span>` : ''}`;
    $('#bulkAdd').disabled = !count;
    $('#bulkAdd').textContent = count ? `Добавить ${count} ${plural(count, 'фильм', 'фильма', 'фильмов')}` : 'Нечего добавлять';
    $('#bulkRows').innerHTML = bulk.map((it, i) => {
      const pick = typeof it.choice === 'number' ? it.results[it.choice] : null;
      const skip = it.choice === 'skip';
      const title = pick ? pick.title : it.query;
      const sub = skip ? 'Не будет добавлен'
        : pick ? [pick.year, pick.original, pick.title.toLowerCase() !== it.query.toLowerCase() && `по запросу «${it.query}»`].filter(Boolean).map(esc).join(', ')
        : it.results.length ? 'Как есть, без постера' : 'Не нашлось. Добавить как есть, поискать иначе или пропустить?';
      return `<div class="bulk-row${it.results.length ? '' : ' missing'}${skip ? ' skip' : ''}${it.open ? ' open' : ''}" data-i="${i}">
        <div class="bulk-line">
          <i style="${pick?.poster ? `background-image:url('${esc(pick.poster)}')` : ''}">${pick?.poster ? '' : initial(it.query)}</i>
          <div class="bulk-main"><b>${esc(title)}</b><span>${sub}</span></div>
          <button class="ghost sm" data-toggle>${it.open ? 'Свернуть' : 'Изменить'}</button>
        </div>
        ${it.open ? `<div class="bulk-opts">
          ${it.results.map((r, j) => `<button class="bulk-alt${it.choice === j ? ' on' : ''}" data-pick="${j}">
            <i style="${r.poster ? `background-image:url('${esc(r.poster)}')` : ''}"></i>
            <span><b>${esc(r.title)}</b>${[r.year, r.original].filter(Boolean).map(esc).join(', ')}</span></button>`).join('')}
          <div class="bulk-actions">
            <button class="btn btn-ghost${it.choice === 'raw' ? ' on' : ''}" data-raw>Добавить как есть</button>
            <button class="btn btn-ghost${skip ? ' on' : ''}" data-skip>Не добавлять</button>
          </div>
          <div class="bulk-search"><input value="${esc(it.query)}" placeholder="Другое название"><button class="btn btn-ghost" data-research>Искать</button></div>
        </div>` : ''}
      </div>`;
    }).join('');
  }

  async function researchBulk(i, row) {
    const it = bulk[i];
    const q = row.querySelector('.bulk-search input').value.trim();
    if (q.length < 2) return;
    row.querySelector('[data-research]').textContent = 'Ищу…';
    it.query = q;
    it.results = await findFilm(q);
    it.choice = it.results.length ? 0 : 'raw';
    renderBulk();
  }

  $('#bulkRows').addEventListener('click', e => {
    const row = e.target.closest('.bulk-row');
    if (!row) return;
    const it = bulk[row.dataset.i];
    const t = e.target.closest('button');
    if (!t) return;
    if (t.matches('[data-toggle]')) it.open = !it.open;
    else if (t.matches('[data-pick]')) { it.choice = Number(t.dataset.pick); it.open = false; }
    else if (t.matches('[data-raw]')) { it.choice = 'raw'; it.open = false; }
    else if (t.matches('[data-skip]')) { it.choice = 'skip'; it.open = false; }
    else if (t.matches('[data-research]')) return researchBulk(row.dataset.i, row);
    renderBulk();
  });
  $('#bulkRows').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.closest('.bulk-search input')) return;
    e.preventDefault();
    const row = e.target.closest('.bulk-row');
    researchBulk(row.dataset.i, row);
  });
  $('#bulkBack').addEventListener('click', () => showBulkReview(false));
  $('#bulkAdd').addEventListener('click', async () => {
    const films = bulk.filter(it => it.choice !== 'skip').map(it => (typeof it.choice === 'number' ? it.results[it.choice] : { title: it.query }));
    if (!films.length) return;
    $('#bulkAdd').disabled = true;
    try {
      await addFilms(films);
      bulk = [];
      $('#bulkInput').value = '';
      showBulkReview(false);
      closeModal('#addModal');
    } catch (err) { toast(err.message, true); $('#bulkAdd').disabled = false; }
  });

  // ---- управление ----
  function setMode(m) {
    settings.mode = m; ls.set('mode', m);
    $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    placeSeg($('#modeSeg'));
    if (state && !spinningSid && !state.spin) syncWheel();
    $('#autoWrap').hidden = m !== 'elimination';
    // на выбывании длительность задаёт темп серии, ползунок только для обычного режима
    $('#durField').hidden = m !== 'normal';
    $('#paceNote').hidden = m !== 'elimination';
    render();
  }
  $('#modeSeg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
  setMode(settings.mode);

  const dur = $('#duration');
  function setDur(v) {
    settings.duration = v; ls.set('dur', v);
    dur.value = v;
    $('#durVal').textContent = v ? `${v} с` : 'сразу';
    dur.style.setProperty('--f', (v - dur.min) / (dur.max - dur.min));
  }
  dur.addEventListener('input', () => setDur(Number(dur.value)));
  setDur(settings.duration);

  function setDelay(v) {
    settings.delay = v;
    $$('#delaySeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.delay) === v));
    placeSeg($('#delaySeg'));
  }
  $('#delaySeg').addEventListener('click', e => { const b = e.target.closest('[data-delay]'); if (b) setDelay(Number(b.dataset.delay)); });
  setDelay(settings.delay);

  $('#stopBtn').addEventListener('click', async () => {
    const counting = countdown !== null;
    try {
      await api(`/rooms/${roomId}/stop`, { method: 'POST', body: { by: me.name, cid: me.cid } });
      if (!counting) toast('Серия остановится после текущего прокрута');
    } catch (e) { toast(e.message, true); }
  });

  // создатель: дотянуть постеры, которых нет, и заново загрузить картинки, не открывшиеся у себя
  $('#postersBtn').addEventListener('click', async e => {
    const b = e.currentTarget;
    b.disabled = true;
    const label = b.textContent;
    b.textContent = 'Ищу постеры…';
    wheel.reloadFailed();
    $$('img.img-lost').forEach(img => {
      const base = img.src.replace(/[?&]r=\d+$/, '');
      img.classList.remove('img-lost'); img.dataset.retry = '0';
      img.src = `${base}${base.includes('?') ? '&' : '?'}r=${Date.now() % 1e5}`;
    });
    try {
      const r = await api(`/rooms/${roomId}/posters`, { method: 'POST', body: { cid: me.cid } });
      toast(!r.missing ? 'У всех фильмов постеры уже есть' : r.found ? `Нашлось постеров: ${r.found} из ${r.missing}` : `Не нашлось ни одного из ${r.missing}: таких фильмов нет в поиске`);
    } catch (err) { toast(err.message, true); }
    b.disabled = false;
    b.textContent = label;
  });
  $('#addLockOn').addEventListener('change', e => {
    api(`/rooms/${roomId}`, { method: 'PATCH', body: { addLock: e.target.checked, cid: me.cid } })
      .then(() => toast(e.target.checked ? 'Добавлять фильмы теперь можете только вы' : 'Добавлять фильмы снова могут все'))
      .catch(err => { e.target.checked = !e.target.checked; toast(err.message, true); });
  });
  $('#showOutOn').checked = settings.showOut;
  $('#filmAccentOn').checked = settings.filmAccent;
  $('#filmAccentOn').addEventListener('change', e => {
    settings.filmAccent = e.target.checked; ls.set('filmAccent', settings.filmAccent);
    paintId = undefined; paintFilm(wheel.items[wheel.currentIndex()], true); // перекрасить сразу
  });
  $('#flyChatOn').checked = settings.flyChat;
  $('#liteOn').checked = settings.lite;
  $('#liteOn').addEventListener('change', e => setLite(e.target.checked));
  $('#flyChatOn').addEventListener('change', e => { settings.flyChat = e.target.checked; ls.set('flyChat', settings.flyChat); });
  $('#showOutOn').addEventListener('change', e => { settings.showOut = e.target.checked; ls.set('showOut', settings.showOut); });
  $('#spinLockOn').addEventListener('change', e => {
    api(`/rooms/${roomId}`, { method: 'PATCH', body: { spinLock: e.target.checked, cid: me.cid } })
      .then(() => toast(e.target.checked ? 'Теперь крутить можете только вы' : 'Крутить снова могут все'))
      .catch(err => { e.target.checked = !e.target.checked; toast(err.message, true); });
  });
  $('#autoSpin').checked = settings.auto;
  $('#autoSpin').addEventListener('change', e => { settings.auto = e.target.checked; ls.set('auto', settings.auto); });
  $('#musicOn').checked = settings.music;
  $('#musicOn').addEventListener('change', e => {
    settings.music = e.target.checked; ls.set('music', settings.music);
    if (!settings.music) Sfx.spinStop();
  });

  $('#soundOn').checked = settings.sound;
  $('#soundOn').addEventListener('change', e => {
    settings.sound = e.target.checked; ls.set('sound', settings.sound);
    if (!settings.sound) Sfx.songFade(0.3); // выключили посреди заставки финала — её музыка уходит
  });

  async function spin() {
    if ($('#spinBtn').disabled || state?.karaoke || state?.quiz) return;
    Sfx.unlock(); // браузер разрешает звук только после клика
    try {
      await api(`/rooms/${roomId}/spin`, { method: 'POST', body: { mode: settings.mode, duration: settings.duration, auto: settings.auto, delay: settings.delay, by: me.name, cid: me.cid } });
    } catch (e) { toast(e.message, true); }
  }
  $('#spinBtn').addEventListener('click', spin);
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.repeat || e.target.closest('input, textarea, select, button, a, [role="button"], [tabindex]') || anyModalOpen()) return;
    e.preventDefault(); spin();
  });

  $('#resetBtn').addEventListener('click', () => api(`/rooms/${roomId}/reset`, { method: 'POST' }).catch(e => toast(e.message, true)));


  $('#gamesLink').href = '/r/' + roomId + '/games';
  $('#inviteBtn').addEventListener('click', async () => {
    const url = location.origin + '/r/' + roomId;
    try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована, отправьте её друзьям'); }
    catch { prompt('Ссылка на комнату', url); }
  });

  // ---- настройки ----
  function openSettings() {
    $('#setName').value = state?.name || '';
    $('#setNick').value = me.name;
    $('#nickField').hidden = Boolean(account.user);
    $('#accountBox').innerHTML = account.user
      ? `<img src="${esc(pimg(account.user.avatar))}" alt=""><div><b>${esc(account.user.name)}</b><span>Вход через Discord</span></div><button class="btn btn-ghost" id="logoutBtn">Выйти</button>`
      : account.discord ? `<span class="ava" style="background:hsl(${hue(me.name)} 55% 42%)">${initial(me.name)}</span><div><b>${esc(me.name)}</b><span>Гость</span></div><a class="btn btn-discord" href="${loginUrl()}"><svg class="dc"><use href="#discord"/></svg>Войти</a>` : '';
    $('#logoutBtn')?.addEventListener('click', logout);
    $('#deleteRoom').hidden = Boolean(state?.owner && state.owner !== myPid());
    $('#clearHistory').hidden = !isRoomOwner();
    $('#clearFilms').hidden = !isRoomOwner();
    $('#claimRoom').hidden = Boolean(state?.owner);
    $('#setHook').value = '';
    $('#hookState').textContent = state?.hasWebhook ? 'подключён' : '';
    $('#setHook').placeholder = state?.hasWebhook ? 'Вставьте новый, чтобы заменить' : 'https://discord.com/api/webhooks/…';
    applyPalette(document.documentElement.dataset.pal);
    openModal('#settingsModal');
  }
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#newsBtn').addEventListener('click', async () => {
    try { const all = await loadNews(); closeModal('#settingsModal'); showNews(all, 'Все изменения'); }
    catch { toast('Не получилось загрузить список изменений', true); }
  });
  $('#roomTitle').addEventListener('click', openSettings);
  $('#roomTitleM').addEventListener('click', openSettings);
  $('#pals').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { ls.set('palPicked', true); applyPalette(b.dataset.p); } });
  $('#saveSettings').addEventListener('click', async () => {
    const body = { name: $('#setName').value };
    const hook = $('#setHook').value.trim();
    if (hook) body.webhook = hook;
    try {
      await api(`/rooms/${roomId}`, { method: 'PATCH', body });
      const nick = $('#setNick').value.trim();
      if (nick && nick !== me.name) { me.name = nick; ls.set('name', nick); connect(); }
      closeModal('#settingsModal');
      toast('Сохранено');
    } catch (e) { toast(e.message, true); }
  });
  $('#clearHistory').addEventListener('click', async () => {
    if (!confirm('Очистить историю выпавших фильмов?')) return;
    await api(`/rooms/${roomId}/clear`, { method: 'POST', body: { what: 'history', cid: me.cid } }).catch(e => toast(e.message, true));
  });
  $('#deleteRoom').addEventListener('click', async () => {
    if (!confirm(`Удалить комнату «${state.name}» вместе со всеми фильмами и историей? Это нельзя отменить.`)) return;
    try {
      await api(`/rooms/${roomId}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' });
      ls.set('rooms', ls.get('rooms', []).filter(r => r.id !== roomId));
      location.href = '/';
    } catch (e) { toast(e.message, true); }
  });
  $('#claimRoom').addEventListener('click', async () => {
    try {
      await api(`/rooms/${roomId}/claim`, { method: 'POST', body: { cid: me.cid } });
      toast('Теперь вы создатель комнаты: вам доступны кнопки веса');
      closeModal('#settingsModal');
    } catch (e) { toast(e.message, true); }
  });
  $('#clearFilms').addEventListener('click', async () => {
    if (!confirm('Удалить все фильмы из колеса?')) return;
    await api(`/rooms/${roomId}/clear`, { method: 'POST', body: { what: 'films', cid: me.cid } }).catch(e => toast(e.message, true));
    closeModal('#settingsModal');
  });

  // ---- источник карточек фильмов: Кинопоиск или TMDB ----
  const srcParam = () => (state?.provider && state.provider !== 'none' ? '&src=' + encodeURIComponent(state.provider) : '');
  const providerNote = () => (provider === 'kinopoisk' ? 'По одному на строку, постеры и описания с Кинопоиска'
    : provider === 'tmdb' ? 'По одному на строку, постеры и описания из TMDB' : 'По одному на строку, без постеров: поиск на сервере не настроен');
  // источник выбирается на комнату, поэтому подпись и поиск идут за состоянием
  function syncProvider() {
    if (!state?.provider) return;
    provider = state.provider;
    $('#providerNote').textContent = providerNote();
    renderSrc();
  }
  function renderSrc() {
    const list = state?.providers || [];
    $('#srcCtl').hidden = list.length < 2;
    if (list.length < 2) return;
    $$('#srcSeg button').forEach(b => b.classList.toggle('on', b.dataset.src === state.provider));
    placeSeg($('#srcSeg'));
  }
  $('#srcSeg').addEventListener('click', async e => {
    const b = e.target.closest('[data-src]');
    if (!b || b.dataset.src === state?.provider) return;
    state.provider = b.dataset.src;
    syncProvider();
    try { await api(`/rooms/${roomId}`, { method: 'PATCH', body: { provider: b.dataset.src, cid: me.cid } }); }
    catch (err) { toast(err.message, true); }
  });

  // ---- старт ----
  api('/config').then(c => {
    provider = c.provider;
    $('#providerNote').textContent = providerNote();
  }).catch(() => {});

  Promise.all([api(`/rooms/${roomId}`), accountReady]).then(() => {
    if (account.user) { me.name = account.user.name; connect(); }
    else if (me.name) connect();
    else {
      $$('.discord-login, .discord-or').forEach(el => (el.hidden = !account.discord));
      $('.discord-login').href = loginUrl();
      openModal('#nameModal');
      setTimeout(() => $('#nameInput').focus({ preventScroll: true }), 120);
    }
  }).catch(() => {
    messageModal('<h2>Комната не найдена. <span class="m">Возможно, её удалили или ссылка неполная.</span></h2><a class="btn btn-primary" href="/">На главную</a>');
  });

  $('#nameForm').addEventListener('submit', e => {
    e.preventDefault();
    me.name = $('#nameInput').value.trim().slice(0, 32);
    if (!me.name) return;
    ls.set('name', me.name);
    closeModal('#nameModal');
    connect();
  });
}

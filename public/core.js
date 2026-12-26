'use strict';
// Общее для всех страниц: короткие помощники, запросы, окна, вход через Discord, картинки. Подключается раньше остальных.
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
// меняем разметку только если она правда изменилась: так не перезапускаются CSS-анимации
const setHTML = (el, html) => { if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ls = {
  get(k, d) { try { const v = localStorage.getItem('kk_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kk_' + k, JSON.stringify(v)); } catch {} },
};

// новогодний вид: с 15 декабря по 14 января, выключается в настройках (kk_snow). ?ny=1 и ?ny=0 в адресе — для проверки
const inSeason = (() => {
  const f = new URLSearchParams(location.search).get('ny'), d = new Date();
  return f ? f === '1' : d.getMonth() === 11 ? d.getDate() >= 15 : d.getMonth() === 0 && d.getDate() <= 14;
})();
const newYear = () => inSeason && ls.get('snow', true);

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

// ---------- утилиты ----------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).catch(() => { throw new Error('Нет связи, попробуйте ещё раз'); });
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
// правка разметки по месту: узел живёт, меняется только то, что правда изменилось
const mkEl = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
// названия: предлог или союз не остаётся висеть в конце строки — после короткого слова пробел неразрывный
const noHang = s => String(s ?? '').replace(/(\S+)\s+(?=\S)/g, (all, word) => (/^[«"(]?(\p{L}{1,2}|без|для|или|над|под|при|про)$/iu.test(word) ? word + '\u00A0' : all));
const setAttr = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
// меняется на лету: человек включил «уменьшить движение» в системе, пока страница открыта
const rmQuery = matchMedia('(prefers-reduced-motion: reduce)');
let reduceMotion = rmQuery.matches;
rmQuery.addEventListener?.('change', e => { reduceMotion = e.matches; });
// плавно показать или спрятать (tokens.css .fx): появление — CSS-анимация при снятии hidden; исчезновение доигрывает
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
// Окна (.dlg новые, .modal старые): показываем элемент, на следующем кадре включаем переход; при закрытии ждём конец перехода.
// Хозяин окна может повесить на узел _beforeClose (вернул false — не закрываем) и _afterClose (убрать плеер)
const modalEl = m => (typeof m === 'string' ? $(m) : m);
// Открытая модалка забирает фокус: остальная страница становится inert, после закрытия фокус возвращается.
const modalStack = [];
function syncInert() {
  const top = modalStack[modalStack.length - 1];
  for (const el of document.body.children) {
    if (el.tagName === 'SCRIPT' || el.id === 'toasts') continue;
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
  requestAnimationFrame(() => { if (!el.contains(document.activeElement)) { const c = el.querySelector('.dlg-card, .modal-card') || el; c.tabIndex = -1; c.focus({ preventScroll: true }); } });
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
    el._afterClose?.();
  }, 300);
}
const fmtRuntime = m => (m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ''}` : `${m} мин`);
const anyModalOpen = () => $$('.dlg:not([hidden]), .modal:not([hidden])').length > 0;
function messageModal(html) {
  document.body.insertAdjacentHTML('beforeend', `<div class="dlg" data-fixed><div class="dlg-card">${html}</div></div>`);
  openModal(document.body.lastElementChild);
}
document.addEventListener('click', e => {
  const m = e.target.closest('.dlg, .modal');
  if (m && (e.target === m || e.target.closest('[data-close]')) && m.id !== 'nameModal' && !m.hasAttribute('data-fixed')) closeModal(m);
});
// Escape закрывает ровно один слой: верхнее окно (из карточки фильма открыли трейлер — трейлер, карточка остаётся),
// а без окон — верхнее из того, что открыто на самой странице: closeTop в scene.js
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const top = modalStack[modalStack.length - 1];
  if (!top) window.closeTop?.(); else if (top.id !== 'nameModal' && !top.hasAttribute('data-fixed')) closeModal(top);
});

// Индикатор в переключателях (.pick новые, .seg и .tabs старые) подстраивается под ширину выбранной кнопки.
const SEG = '.pick, .seg, .tabs';
function placeSeg(seg) {
  const on = seg.querySelector('button.on');
  const ind = seg.querySelector('.pick-ind, .seg-ind, .tabs-ind');
  if (!on || !ind || !on.offsetWidth) return;
  ind.style.width = on.offsetWidth + 'px';
  ind.style.transform = `translateX(${on.offsetLeft - 4}px)`;
}
addEventListener('resize', () => $$(SEG).forEach(placeSeg));
// переключатель в скрытом блоке не измерить: ставим индикатор, когда блок показали
if (window.ResizeObserver) {
  const segRO = new ResizeObserver(es => es.forEach(e => placeSeg(e.target)));
  $$(SEG).forEach(s => segRO.observe(s));
}
document.fonts?.ready.then(() => $$(SEG).forEach(placeSeg));

// Аккаунт: Discord, если настроен на сервере, иначе гость.
const account = { user: null, discord: false };
const accountReady = api('/me').then(r => Object.assign(account, r)).catch(() => {});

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
// Постеры идут через свой домен: у части людей в России image.tmdb.org не открывается.
const pimg = u => (/^https:\/\//.test(u || '') ? '/img?u=' + encodeURIComponent(u) : (u || ''));
// без постера — цветная карточка того же цвета, что на кольце (titled в lantern.js)
const TILES = ['#9C3F2C', '#1F5A78', '#2C6A50', '#5A4696', '#8B3560', '#35509A', '#7A2F3A', '#1F6468'];
function posterStyle(f) {
  if (f.poster) return `background-image:url('${esc(pimg(f.poster))}')`;
  let n = 0; for (const ch of f.title || '') n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return `--c:${TILES[n % TILES.length]}`;
}
// Автор фильма: Discord-пользователь (d…), гость (g…), у старых фильмов только имя (n:…)
const personOf = f => (f.addedById ? (/^\d+$/.test(f.addedById) ? 'd' + f.addedById : f.addedById) : 'n:' + (f.addedBy || ''));
// Лицо человека из Discord: адрес постоянный, какую бы картинку он там ни поставил (/face в server.js). У гостей — буква
const noFaces = new Set(); // адреса, по которым картинки не оказалось
const avatarFor = pid => { const u = /^d\d+$/.test(pid || '') ? '/face/' + pid.slice(1) : ''; return noFaces.has(u) ? '' : u; };
// Картинка не загрузилась (сеть или сервер моргнули): ещё три попытки мимо кеша, с паузой побольше.
// Без этого битая картинка оставалась навсегда: setHTML не пересоздаёт разметку, пока она не изменилась
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.getAttribute('src')) return;
  if (img.dataset.face !== undefined) { // лица нет ни у Discord, ни у нас: буква на цветном кружке, как у гостя
    noFaces.add(img.getAttribute('src'));
    const s = document.createElement('span'), name = img.dataset.face;
    for (const a of img.attributes) if (!['src', 'alt', 'data-face'].includes(a.name)) s.setAttribute(a.name, a.value);
    s.style.background = `hsl(${hue(name)} 55% 42%)`; s.innerHTML = initial(name);
    return img.replaceWith(s);
  }
  const n = Number(img.dataset.retry || 0);
  if (n >= 3) { img.classList.add('img-lost'); return; } // без значка битой картинки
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


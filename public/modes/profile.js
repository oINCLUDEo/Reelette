'use strict';
// Профиль, редактор образа и новогодний подарок. Грузится по требованию (mode('profile') в room.js), стили — modes/profile.css и nicks.css, каркас — #profileModal в room.html.
// Карточка профиля одна: в редакторе она же служит живым видом, а панель с вариантами выезжает из-под неё и туда же уходит.
// Для постеров и выхода на месте карточки — маленькая сцена (#pfShow): постер человека в своей отделке, на нём играет выход (modes/exits.js).
// Отдельного магазина нет: вещь за монеты стоит в своём ряду с ценой, нажали — она уже на вас, покупает её та же кнопка, что и сохраняет.

const PROFILE_COLORS = ['', '#FF5A6E', '#FF9F45', '#FFD54A', '#3DDC97', '#38BDF8', '#7C6BFF', '#C084FC', '#F472B6', 'grad:sunset', 'grad:neon', 'grad:gold', 'grad:ice', 'grad:rainbow'];
const PROFILE_EFFECTS = [['none', 'Без эффекта'], ['glow', 'Свечение'], ['shimmer', 'Перелив'], ['pulse', 'Пульс'], ['glitch', 'Глитч'], ['wave', 'Волна'], ['flicker', 'Неон'], ['rainbow', 'Радуга'], ['gold', 'Золото'], ['aurora', 'Аврора'], ['frost', 'Иней']];
const PROFILE_FONTS = [['default', 'Обычный'], ['unbounded', 'Unbounded'], ['pixel', 'Пиксель'], ['pacifico', 'Pacifico'], ['russo', 'Russo']];
const PROFILE_ICONS = ['', '👑', '🔥', '⭐', '🎤', '🎬', '💀', '👾', '🐸', '🌙', '⚡', '🍿', '🦄', '🎧'];
const PROFILE_FRAMES = [['none', 'Без рамки'], ['accent', 'Лампа'], ['neon', 'Неон'], ['gold', 'Золото'], ['rainbow', 'Радуга'], ['fire', 'Огонь'], ['ice', 'Лёд'], ['toxic', 'Токсик'], ['holo', 'Голограмма'], ['plasma', 'Плазма'], ['crown', 'Корона'], ['garland', 'Гирлянда']];
const PROFILE_FINISHES = [['none', 'Без отделки'], ['gold', 'Золото'], ['foil', 'Фольга'], ['neon', 'Неон'], ['frost', 'Иней']];
const PROFILE_EXITS = [['none', 'Без выхода'], ['confetti', 'Конфетти'], ['petals', 'Лепестки'], ['sparks', 'Искры'], ['lights', 'Прожекторы'], ['glitch', 'Помехи'], ['snow', 'Снегопад']];
const PROFILE_BANNERS = [['none', 'Без баннера'], ['aurora', 'Сияние'], ['sunset', 'Закат'], ['ocean', 'Океан'], ['ember', 'Угли'], ['night', 'Ночь'], ['live', 'Живое сияние'], ['stars', 'Звёзды']];
const PROFILE_DEFAULTS = { color: '', effect: 'none', frame: 'none', finish: 'none', exit: 'none', banner: 'none', font: 'default', icon: '', badge: '', status: '', winTrack: null, cover: null };
const PF_NONE = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12"/></svg>';

// вещи: ключ — «вид:значение», цены — state.shop, купленное и подаренное — state.owned. Новогодние не продаются
const KIND = { frame: 'frame', effect: 'fx', finish: 'finish', exit: 'exit' };
const GIFTED = ['frame:garland', 'fx:frost', 'finish:frost', 'exit:snow'];
const iOwn = key => (state?.owned?.[myPid()] || []).includes(key);
// сколько монет не хватает до вещи: 0 — своя или бесплатная, Infinity — придёт только подарком
const costOf = key => (iOwn(key) ? 0 : GIFTED.includes(key) ? Infinity : state?.shop?.[key]?.price || 0);
// что из надетого ещё не своё
const owed = p => [...Object.entries(KIND).map(([field, kind]) => `${kind}:${p[field]}`), p.cover && (p.cover.video ? 'coverLive' : iOwn('coverLive') ? '' : 'cover')].filter(key => key && costOf(key));
const calmFx = () => reduceMotion || document.documentElement.classList.contains('fx-lite');

let pfWho = { pid: '', name: '' };
// редактор открыт: черновик, вкладка, открыт ли сразу из меню
let pe = null;
const profBase = pid => ({ ...PROFILE_DEFAULTS, ...prof(pid) });
const profDirty = () => Boolean(pe) && JSON.stringify(pe.draft) !== JSON.stringify(profBase(pfWho.pid));
// примеренное, но не купленное — не потеря: из-за него уйти не мешаем
function profLoss() {
  if (!profDirty()) return false;
  const base = profBase(pfWho.pid), d = { ...pe.draft };
  for (const [field, kind] of Object.entries(KIND)) if (costOf(`${kind}:${d[field]}`)) d[field] = base[field];
  if (owed({ ...PROFILE_DEFAULTS, cover: d.cover }).length) Object.assign(d, { cover: base.cover, banner: base.banner });
  return JSON.stringify(d) !== JSON.stringify(base);
}
const pfModal = $('#profileModal'), pfBody = $('#profileBody'), pfShow = $('#pfShow');

// ---------- открыть и закрыть: лицо вылетает из того, на которое нажали, и возвращается туда же ----------
let pfFrom = null;
const faceIn = el => (el?.matches('.ava') ? el : el?.querySelector('.ava'));
const pfFace = () => $('#pfFace').firstElementChild;
function flyFace(from, to) {
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  if (!a.width || !b.width || Motion.calm()) return;
  const c = to.cloneNode(true);
  c.ariaHidden = 'true';
  Object.assign(c.style, { position: 'fixed', left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', margin: 0, zIndex: 51, pointerEvents: 'none' });
  document.body.append(c);
  from.style.visibility = to.style.visibility = 'hidden';
  Motion.to(c, { x: 0, y: 0, s: 1 }, { from: { x: a.left + a.width / 2 - b.left - b.width / 2, y: a.top + a.height / 2 - b.top - b.height / 2, s: a.width / b.width }, response: .42 })
    .then(() => { c.remove(); to.style.visibility = ''; });
}
function openProfile(pid, name) {
  if (!state) return;
  const src = document.activeElement?.closest('[data-person]'), closed = pfModal.hidden;
  if (closed) pfFrom = faceIn(src);
  showEdit(null);
  $('#pfRest').__html = null; // веер билетов снова собран
  renderProfile(pid, name);
  $('.pf-scroll').scrollTop = 0;
  openModal(pfModal);
  fitName();
  if (closed && pfFrom) flyFace(pfFrom, pfFace());
}
// из меню «Ещё»: сразу редактор
function openLook() {
  openProfile(myPid(), account.user.name);
  showEdit('finish', true);
}
pfModal._beforeClose = () => {
  if (profLoss()) { nudgeSave(); return false; }
  if (pe && !pe.direct) { showEdit(null); return false; } // сначала закрывается панель, потом карточка
  if (pfFrom) pfFrom.style.visibility = '';
  // меню, из которого открыли, уже закрыто — лицо уходит к своему месту в шапке
  const back = pfFrom?.offsetParent ? pfFrom : faceIn($(`#people [data-person="${CSS.escape(pfWho.pid)}"]`));
  if (back) flyFace(pfFace(), back);
};
pfModal._afterClose = () => { pfFace().style.visibility = ''; showEdit(null); setHTML($('#pfCover'), ''); }; // видео баннера не играет за закрытым окном
// телефон: карточку и панель смахивают вниз (panels.js)
swipeDown($('.pf-view'), () => !pe, () => closeModal(pfModal));
swipeDown($('.pf-edit'), () => Boolean(pe), () => closeModal(pfModal));
// выйти с несохранённым нельзя молча: полоса «Отменить / Сохранить» напоминает о себе
const nudgeSave = () => $('#peSave').animate([{ translate: '0 0' }, { translate: '-8px 0' }, { translate: '8px 0' }, { translate: '-4px 0' }, { translate: '0 0' }], { duration: Motion.calm() ? 0 : 320 });

// ---------- данные профиля считаются из комнаты ----------
function profileData(pid, name) {
  const online = people.find(x => x.pid === pid), mine = pid === myPid();
  const avatar = online?.avatar || avatarFor(pid);
  const added = state.films.filter(f => isBy(f, pid, name));
  const wins = state.history.filter(h => isBy(h.film, pid, name)).map(h => ({ film: h.film, avg: avgRating(h) }));
  const voted = state.films.filter(f => (f.votes || []).some(v => v.id === pid));
  const freq = new Map();
  for (const f of new Map([...added, ...wins.map(w => w.film)].map(f => [f.id, f])).values()) for (const g of f.genres || []) freq.set(g, (freq.get(g) || 0) + 1);
  const genres = [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a)).slice(0, 4);
  const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const rated = wins.map(w => w.avg).filter(a => a !== null), avgOfHis = mean(rated);
  const mod = state.modifiers?.[pid];
  const perfs = (state.perfs || []).filter(x => (x.singerPid ? x.singerPid === pid : x.singer === name));
  const perfScores = perfs.map(x => mean(Object.values(x.ratings || {}).map(r => r.score))).filter(a => a !== null);
  const stats = {
    ratedGiven: ratedBy(pid), wins: wins.length, avgOfHis, ratedN: rated.length, added: added.length,
    perfs: perfs.length, perfRated: perfScores.length, perfAvg: mean(perfScores) || 0, reacts: state.reacts?.[pid] || 0, quizWins: state.quizWins?.[pid] || 0,
  };
  return { mine, online, avatar: avatar.replace(/size=64$/, 'size=256'), added, wins, voted, genres, avgOfHis, mod: mod?.factor && mod.factor !== 1 ? mod : null, stats, earned: BADGES.filter(b => b.test(stats)) };
}
// сколько фильмов человек оценил
const ratedBy = pid => state.history.filter(h => h.ratings?.[pid]).length;

// билеты: вечера, где человек был. was сервер пишет с декабря 2026, в старых записях бывшими считаем автора и всех, кто оценил
const ticketsOf = pid => state.history.filter(h => personOf(h.film) === pid || h.was?.includes(pid) || h.ratings?.[pid]);

// ---------- карточка ----------
function renderProfile(pid, name) {
  pfWho = { pid, name };
  Object.assign(pfBody.dataset, { pid, name }); // читает setPerson в room.js
  renderRest(renderLook());
}
// то, что меняет редактор: баннер, лицо, ник, статус, постер на маленькой сцене. Узлы живут, меняется только изменившееся
function renderLook() {
  const { pid, name } = pfWho, d = profileData(pid, name), p = { ...profBase(pid), ...pe?.draft };
  const cover = $('#pfCover'), bn = !p.cover?.img && p.banner !== 'none' ? p.banner : '';
  setHTML(cover, coverHtml(p.cover));
  cover.className = bn && `bn-${bn}`;
  pfBody.classList.toggle('has-cover', Boolean(p.cover?.img || bn));
  setHTML($('#pfFace'), avaHtml(pid, name, p, d.avatar, 'pf-ava'));
  setHTML($('#pfName'), nick(pid, name, p));
  setText($('#pfStatus'), p.status);
  fitName();
  $('[data-pedit]').hidden = !d.mine;
  renderShow(p);
  return d;
}
// картинка (постер, обложка игры) или трейлер игры без звука; без движения — только картинка
const coverHtml = c => (!c?.img ? '' : c.video && !calmFx()
  ? `<video src="${esc(c.video)}" poster="${esc(pimg(c.img))}" autoplay muted loop playsinline></video>` : `<img src="${esc(pimg(c.img))}" alt="">`);
// ник крупно, пока помещается: шрифты из редактора сильно разной ширины
function fitName() {
  const h = $('#pfName'), n = h.querySelector('.nick');
  h.classList.remove('long');
  for (const s of ['', '36px', '28px']) { h.style.fontSize = s; if (!n || n.scrollWidth <= n.clientWidth + 1) return; }
  h.classList.add('long'); // не влез и мелким — в две строки
}
document.fonts?.addEventListener('loadingdone', () => { if (!pfModal.hidden) fitName(); });

const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
function renderRest(d) {
  const { pid } = pfWho, n = d.added.length, p = prof(pid), tk = ticketsOf(pid), t = tk.length;
  const num = (v, label) => `<div><b>${v}</b><span>${label}</span></div>`;
  const nums = [t && num(t, plural(t, 'билет', 'билета', 'билетов')), n && num(n, plural(n, 'фильм', 'фильма', 'фильмов')),
    d.avgOfHis !== null && num(d.avgOfHis.toFixed(1).replace('.', ','), 'средняя оценка')].filter(Boolean).join('');
  const now = [d.online && !d.mine && 'Сейчас в комнате', d.mod && `Шанс ${fmtFactor(d.mod.factor)} до следующего выпадения`].filter(Boolean);
  const sec = (title, note, html) => `<section><h3>${title}${note ? ` <span>${note}</span>` : ''}</h3>${html}</section>`;
  const row = list => `<div class="pf-films">${list.map(f => `<i role="img" data-tt="${esc(f.title)}" aria-label="${esc(f.title)}" style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i>`).join('')}</div>`;
  const badges = d.mine ? [...d.earned, ...BADGES.filter(b => !b.old && !d.earned.includes(b))] : d.earned; // чужие неполученные — шум
  setHTML($('#pfRest'), `
    ${now.length ? `<p class="m">${now.join('<br>')}</p>` : ''}
    ${nums ? `<div class="pf-nums">${nums}</div>` : `<p class="m">Пока ни одного киновечера</p>`}
    ${t ? `<button type="button" class="pf-fan" style="--n:${Math.min(7, t)}" data-fan aria-expanded="false" aria-label="${t} ${plural(t, 'билет', 'билета', 'билетов')}">${tk.map((h, i) => ticketHtml(h, pid, i, t)).join('')}</button>` : ''}
    ${d.genres.length ? sec('Жанры', '', `<p class="pf-genres">${esc(d.genres.join(', '))}</p>`) : ''}
    ${p.winTrack ? sec('Победная музыка', '', trackHtml(p.winTrack)) : ''}
    ${badges.length ? sec('Бейджи', `${d.earned.length} из ${BADGES.filter(b => !b.old || d.earned.includes(b)).length}`, `<div class="pf-badges">${badges.map(b => badgeHtml(b, d.earned.includes(b), d.stats)).join('')}</div>`) : ''}
    ${d.voted.length ? sec(d.mine ? 'Хочу посмотреть' : 'Хочет посмотреть', `${d.voted.length} из ${votesMax(pid)}`, row(d.voted)) : ''}
    ${isRoomOwner() && !d.mine ? ownerHtml(pid) : ''}`);
}
// корешок билета: постер, перфорация, крупное число. Свой выпавший фильм — золотой, на нём средняя от остальных; десятка — звездой
function ticketHtml(h, pid, i, n) {
  const f = h.film, own = personOf(f) === pid, day = new Date(h.at), avg = own ? avgRating(h) : null, score = own ? (avg === null ? '' : fmtAvg(avg)) : String(h.ratings?.[pid]?.score || '');
  const tip = `${f.title}, ${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`;
  return `<span class="tk${own ? ' own' : ''}" data-tt="${esc(tip)}" style="--k:${(Math.min(7, n) - 1) / 2 - Math.min(6, i)};z-index:${n - i}"><span class="tk-in"><i style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i><b>${day.getDate()}<small>${MON[day.getMonth()]}</small></b>${score ? `<em${score === '10' ? ' class="ten"' : ''}>${score}</em>` : ''}</span></span>`;
}
// веер расходится по местам и собирается обратно; то, что ниже, едет вслед
function spreadFan(b) {
  const on = !b.classList.contains('open'), all = [...b.children], below = [...$$('#pfRest > *')].filter(x => b.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
  Motion.flip(below, () => Motion.flip(all, () => { b.classList.toggle('open', on); setAttr(b, 'aria-expanded', String(on)); }, { response: 0.5, bounce: 0.1, stagger: on ? Math.min(14, 260 / all.length) : 0 }), { response: 0.45 });
}
const trackHtml = t => `<div class="pf-track"><img src="${esc(pimg(`https://i.ytimg.com/vi/${t.vid}/default.jpg`))}" alt=""><span><b>${esc(t.title)}</b><small>${esc(t.author)}</small></span></div>`;
// полученный бейдж светлый, неполученный тёмный с кольцом прогресса; как получить — в подсказке
function badgeHtml(b, on, stats) {
  const prog = String(b.prog(stats)), m = prog.match(/^(\d+)\/(\d+)$/);
  const part = m ? m[1] / m[2] : (Number(prog.replace(',', '.')) || 0) / 8, label = m ? `${m[1]} из ${m[2]}` : part ? `${prog} из 8` : '';
  const tip = on ? b.name : `Нужно ${b.need}${label ? `. Сейчас ${label}` : ''}`;
  return `<div class="${on ? 'on' : ''}" data-tt="${esc(tip)}" tabindex="0"><i style="--p:${Math.min(1, part)}"><svg viewBox="0 0 24 24">${b.icon}</svg></i><b>${b.name}</b>${on ? '' : `<small>${label || 'пока нет'}</small>`}</div>`;
}
// создатель комнаты управляет человеком: тихой группой в самом низу
function ownerHtml(pid) {
  const sw = (key, on, text, tip = '') => `<label class="sw"${tip ? ` data-tt="${tip}"` : ''}><span>${text}</span><input type="checkbox" role="switch" data-person-set="${key}"${on ? ' checked' : ''}></label>`;
  const n = ratedBy(pid);
  return `<section class="pf-own"><h3>Управление</h3>
    ${sw('off', !isOff(pid), 'Участвует в колесе', 'Без участия фильмы человека уходят с колеса, но остаются в списке')}
    ${sw('noAdd', !state.noAdd?.includes(pid), 'Добавляет фильмы')}
    ${sw('noRate', !state.noRate?.includes(pid), 'Оценивает фильмы', 'Запрет действует на новые оценки')}
    ${n ? `<button type="button" class="bt" data-person-unrate data-tt="Бонусы и штрафы авторов посчитаются заново">Снять ${n} ${plural(n, 'оценку', 'оценки', 'оценок')}</button>` : ''}</section>`;
}
// необратимое — вторым нажатием на ту же кнопку: первое меняет подпись, через 4 с всё возвращается
function sure(btn, ask) {
  if (btn.dataset.was) { delete btn.dataset.was; return true; }
  const main = btn.classList.contains('bt-main');
  btn.dataset.was = btn.textContent;
  btn.textContent = ask;
  btn.classList.add('bt-main');
  setTimeout(() => { if (btn.dataset.was) { btn.textContent = btn.dataset.was; delete btn.dataset.was; btn.classList.toggle('bt-main', main); } }, 4000);
  return false;
}
pfBody.addEventListener('change', e => {
  const t = e.target.closest('[data-person-set]');
  if (t) setPerson(pfWho.pid, { [t.dataset.personSet]: !t.checked });
});

// ---------- маленькая сцена: постер человека и его выход ----------
const showOn = () => Boolean(pe) && (pe.tab === 'finish' || pe.tab === 'exit');
// его фильм с постером; нет такого — любой из комнаты
function hisFilm() {
  const { pid, name } = pfWho, all = [...activeFilms(), ...state.films, ...state.history.map(h => h.film)], his = all.filter(f => isBy(f, pid, name));
  return his.find(f => f.poster) || his[0] || all.find(f => f.poster) || { title: 'Ваш фильм', addedBy: name };
}
function renderShow(p) {
  const on = showOn(), was = !pfShow.hidden, view = $('.pf-view');
  if (on) {
    const f = hisFilm();
    let po = pfShow.querySelector('.po-big');
    if (po?.dataset.id !== (f.id || '-')) {
      po?.remove(); po = posterEl(f, { left: 0, top: 0, width: 0, height: 0 });
      po.dataset.id = f.id || '-'; for (const k of ['left', 'top', 'width', 'height']) po.style[k] = ''; // место — profile.css
      pfShow.prepend(po);
    }
    po.className = `po-big${finCls(p)}`; po.style.setProperty('--fc', nickColor(p) || 'var(--lamp)');
    vis($('#pfPlay'), p.exit !== 'none');
  }
  if (on === was) return;
  const a = view.getBoundingClientRect();
  pfBody.classList.toggle('on-show', on); pfShow.hidden = !on;
  if (!on) return window.stopExit?.();
  if (pfModal.hidden) return;
  edge(view, a, view.getBoundingClientRect())(view, 28);
  Motion.to(pfShow.querySelector('.po-big'), { y: 0, s: 1, o: 1 }, { from: { y: 64, s: 0.86, o: 0 }, response: 0.55, bounce: 0.1 });
}
function playShow() {
  const po = pfShow.querySelector('.po-big'), { exit, color } = pe.draft, box = pfShow.getBoundingClientRect();
  if (exit === 'none') return window.stopExit?.();
  mode('exits', () => { if (showOn()) playExit(exit, { left: box.left + po.offsetLeft, top: box.top + po.offsetTop, width: po.offsetWidth, height: po.offsetHeight }, color, { el: po, host: pfShow }); });
}
$('#pfPlay').addEventListener('click', playShow);
// образцы выхода: настоящий кадр вокруг маленького постера
function drawStills() {
  const draw = (sel, img) => mode('exits', () => { for (const x of $$('#pePane ' + sel)) if (!x.querySelector('canvas')) exitStill(x.dataset.kind, x, x.firstElementChild.getBoundingClientRect(), x.dataset.c, img); });
  draw('.ex-still[data-kind]:not([data-kind="glitch"])');
  const img = new Image(); // помехи рвут саму картинку: им она нужна
  img.onload = () => draw('[data-kind="glitch"]', img); img.onerror = () => draw('[data-kind="glitch"]'); img.src = pimg(hisFilm().poster) || 'data:,';
}

// ---------- редактор ----------
const peWide = () => matchMedia('(min-width: 1100px)').matches;
// tab — открыть на вкладке, null — закрыть. На широком экране карточка уступает место панели, на узком панель поднимается снизу
function showEdit(tab, direct = false) {
  const pan = $('.pf-edit'), card = $('.pf-view'), was = Boolean(pe);
  if (!tab && !was) { pan.hidden = true; return; }
  const shown = !pfModal.hidden, wide = peWide();
  pe = tab ? { draft: profBase(pfWho.pid), tab, direct } : null;
  const move = () => { pfBody.classList.toggle('editing', Boolean(tab)); if (tab) pan.hidden = false; };
  if (!shown || direct) { move(); pan.hidden = !tab; for (const el of [pan, card]) Motion.to(el, { x: 0, y: 0, o: 1 }, { response: .01 }); }
  else {
    const off = wide ? { x: -pan.offsetWidth * .6 || -340, y: 0, o: 0 } : { x: 0, y: pfBody.offsetHeight - 200, o: 1 };
    Motion.flip(wide ? [card] : [$('#pfFace'), $('#pfName').firstElementChild], move, { response: .45 });
    Motion.to(pan, tab ? { x: 0, y: 0, o: 1 } : off, { ...(tab && { from: off }), response: .45 }).then(() => { if (!pe) pan.hidden = true; });
  }
  setAttr(pfBody, 'data-rich', String(Boolean(tab && account.user)));
  if (tab) { $('.pf-scroll').scrollTop = 0; renderPane(); }
  if (shown) { renderLook(); vis($('#peSave'), false); } else renderShow();
}

// вариант: data-set — поле профиля, data-v — значение; что выбрано, отмечает syncOpts. Не своё — с ценой или пометкой «подарок»;
// гостю его не показываем (монет у него нет), новогоднее вне сезона — никому
function optHtml(field, v, inner, label = '', cls = '') {
  const cost = KIND[field] ? costOf(`${KIND[field]}:${v}`) : 0;
  if (cost && (!account.user || (cost === Infinity && !state.giftDay))) return '';
  const tag = cost === Infinity ? '<span>подарок</span>' : cost ? `<span>${Coins.ICON}${cost}</span>` : '';
  return `<button type="button" class="pe-opt ${cls}" data-set="${field}" data-v="${esc(v)}"${label ? '' : ` aria-label="${esc(v || 'Без этого')}"`}>${inner}${label ? `<small>${esc(label)}${tag}</small>` : ''}</button>`;
}
const peGroup = (title, html) => `<section>${title ? `<h3>${title}</h3>` : ''}${html}</section>`;
function renderPane() {
  const { pid, name } = pfWho, d = profileData(pid, name), p = pe.draft, f = hisFilm();
  const plain = { ...p, icon: '', badge: '' };
  const sample = over => `<span class="opt-nick" data-over="${esc(JSON.stringify(over))}">${nick(pid, name, { ...plain, ...over })}</span>`, face = frame => avaHtml(pid, name, { ...p, frame }, d.avatar, 'opt-ava');
  const po = (cls = '') => `<i class="opt-po${cls}" style="--fc:${nickColor(p) || 'var(--lamp)'};${posterStyle(f)}"></i>`;
  const grid = (cls, html) => `<div class="pe-opts ${cls}">${html}</div>`, list = (all, field, view) => all.map(([k, t]) => optHtml(field, k, view(k), t)).join('');
  const panes = {
    nick: () => peGroup('Статус', `<input id="peStatus" class="fld" maxlength="60" placeholder="Сегодня хочу комедию" aria-label="Статус" value="${esc(p.status)}">`)
      + peGroup('Цвет', grid('dots', PROFILE_COLORS.map(c => optHtml('color', c, c ? `<i style="background:${c.startsWith('grad:') ? GRADS[c.slice(5)][0] : c}"></i>` : PF_NONE)).join('')))
      + peGroup('Эффект', grid('', list(PROFILE_EFFECTS, 'effect', k => sample({ effect: k }))))
      + peGroup('Шрифт', grid('', list(PROFILE_FONTS, 'font', k => sample({ font: k, effect: 'none' }))))
      + peGroup('Значок', grid('dots', PROFILE_ICONS.map(c => optHtml('icon', c, c || PF_NONE)).join('')))
      + (d.earned.length ? peGroup('Бейдж', grid('', optHtml('badge', '', PF_NONE, 'Без бейджа') + d.earned.map(b => optHtml('badge', b.id, `<svg viewBox="0 0 24 24">${b.icon}</svg>`, b.name)).join(''))) : ''),
    avatar: () => peGroup('', grid('faces', list(PROFILE_FRAMES, 'frame', face))),
    finish: () => peGroup('', grid('faces posters', list(PROFILE_FINISHES, 'finish', k => po(finCls({ finish: k }))))),
    exit: () => peGroup('', grid('faces exits', list(PROFILE_EXITS, 'exit', k => `<i class="ex-still"${k === 'none' ? '' : ` data-kind="${k}" data-c="${esc(p.color)}"`}>${po()}</i>`)))
      + peGroup('Победная музыка', `${p.winTrack ? `<div class="pe-win">${trackHtml(p.winTrack)}<button type="button" class="bt" data-pwin-clear>Убрать</button></div>` : ''}
        <input id="peWinQ" class="fld" placeholder="${p.winTrack ? 'Другой трек' : 'Трек или ссылка на YouTube'}" aria-label="Победная музыка" autocomplete="off"><div id="peWinResults"></div>`),
    banner: () => peGroup('', grid('wide', PROFILE_BANNERS.map(([k, t]) => optHtml('banner', k, k === 'none' ? `<i>${PF_NONE}</i>` : `<i class="bn-${k}"></i>`, t)).join(''))) + coverGroups(grid),
  };
  setHTML($('#pePane'), panes[pe.tab]() + (account.discord && !account.user ? `<a class="bt pe-login" href="${loginUrl()}">Войти через Discord, чтобы копить монеты</a>` : ''));
  $('#peTabs [data-ptab="finish"]').hidden = !account.user; // бесплатной отделки нет
  $$('#peTabs button').forEach(b => { const on = b.dataset.ptab === pe.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  placeSeg($('#peTabs'));
  syncOpts();
  if (pe.tab === 'exit') drawStills();
}
// картинки для баннера: постеры фильмов комнаты и обложки игр; живые — трейлеры игр из Steam
function coverPics() {
  const seen = new Set(), films = [...state.films, ...state.history.map(h => h.film)].filter(f => f.poster && !seen.has(f.poster) && seen.add(f.poster));
  return [...films.map(f => ({ img: f.poster, video: '', title: f.title })).slice(0, 24), ...(state.games || []).filter(g => g.cover).slice(0, 24).map(g => ({ img: g.cover, video: '', title: g.title }))];
}
const coverClips = () => (state.games || []).filter(g => g.trailer && g.cover).slice(0, 24).map(g => ({ img: g.cover, video: g.trailer, title: g.title }));
const coverVal = c => JSON.stringify({ img: c.img, video: c.video });
// картинки из комнаты: цена одна на весь ряд, стоит у заголовка
function coverGroups(grid) {
  if (!account.user) return '';
  const one = c => optHtml('cover', coverVal(c), `<i><img src="${esc(pimg(c.img))}" alt="" loading="lazy">${c.video ? '<svg viewBox="0 0 24 24"><path d="M8 6v12l10-6z" fill="currentColor"/></svg>' : ''}</i>`, c.title);
  const group = (title, cost, list) => (list.length ? peGroup(`${title}${cost ? ` <span>${Coins.ICON}${cost}</span>` : ''}`, grid('wide', list.map(one).join(''))) : '');
  return group('Кадры', iOwn('coverLive') ? 0 : costOf('cover'), coverPics()) + group('Трейлеры игр', costOf('coverLive'), coverClips());
}

// отметки выбранного, образцы ника, баланс и кнопка внизу: узлы вариантов не пересоздаются, картинки и эффекты не мигают
function syncOpts() {
  const p = pe.draft, bal = myCoins(), sum = owed(p).reduce((s, key) => s + costOf(key), 0);
  for (const s of $$('#pePane .opt-nick')) setHTML(s, nick(pfWho.pid, pfWho.name, { ...p, icon: '', badge: '', ...JSON.parse(s.dataset.over) }));
  for (const b of $$('#pePane [data-set]')) {
    const { set, v } = b.dataset;
    b.setAttribute('aria-pressed', set === 'cover' ? Boolean(p.cover) && v === coverVal(p.cover) : set === 'banner' ? !p.cover && v === p.banner : v === p[set]);
  }
  if (!$('#peBal').firstChild) $('#peBal').innerHTML = `${Coins.ICON}<b></b>`;
  if (!pe.paying) Coins.roll($('#peBal b'), bal);
  const btn = $('[data-psave]');
  delete btn.dataset.was;
  btn.textContent = !sum ? 'Сохранить' : sum === Infinity ? 'Придёт в подарке' : sum > bal ? `Не хватает ${sum - bal}` : `Купить за ${sum}`;
  btn.disabled = sum > bal;
  vis($('#peSave'), profDirty());
}
async function saveLook(pid, draft) {
  await api('/profile', { method: 'POST', body: { ...draft, cid: me.cid } });
  profilesMap[pid] = draft;
  render(); renderPeople(people);
}
// покупка: монеты уходят из баланса в саму вещь на живом виде, она остаётся надетой и сохраняется
async function buyLook(btn) {
  const keys = owed(pe.draft), sum = keys.reduce((s, key) => s + costOf(key), 0), bal = myCoins(), { pid } = pfWho;
  if (!sure(btn, `Отдать ${sum}`)) return;
  btn.disabled = true; pe.paying = true;
  try {
    for (const key of keys) {
      await api(`/rooms/${roomId}/shop`, { method: 'POST', body: { item: key, cid: me.cid } });
      if (!iOwn(key)) state.owned = { ...state.owned, [pid]: [...(state.owned?.[pid] || []), key] }; // видно сразу, не дожидаясь состояния комнаты
    }
    state.coins = { ...state.coins, [pid]: bal - sum };
    await saveLook(pid, { ...pe.draft });
  } catch (err) { toast(err.message, true); if (pe) { pe.paying = false; syncOpts(); } return; }
  if (!pe || pfModal.hidden) return;
  pe.paying = false;
  const at = $('#peBal .coin-ico').getBoundingClientRect(), kind = keys.at(-1).split(':')[0], to = showOn() ? pfShow.querySelector('.po-big') : $(kind === 'frame' ? '#pfFace' : kind === 'fx' ? '#pfName' : '#pfCover');
  renderPane(); renderLook();
  Coins.burst(at.left + at.width / 2, at.top + at.height / 2, to, 7, i => {
    if (i) return;
    if (!Motion.calm()) to.animate([{ scale: 1 }, { scale: 1.05 }, { scale: 1 }], { duration: 360, easing: 'ease-out' });
    if (kind === 'exit' && pe) playShow();
  });
}

// победная музыка: поиск по названию или ссылка
let peFound = [], peTimer = null, peSeq = 0;
pfBody.addEventListener('input', e => {
  if (e.target.id === 'peStatus') { pe.draft.status = e.target.value; renderLook(); vis($('#peSave'), profDirty()); return; }
  if (e.target.id !== 'peWinQ') return;
  clearTimeout(peTimer);
  const q = e.target.value.trim(), box = $('#peWinResults'), vid = ytLinkVid(q), my = ++peSeq;
  // ссылка: название трека сервер возьмёт у YouTube при сохранении
  if (vid) { peFound = [{ vid, title: 'Трек по ссылке', author: '' }]; box.innerHTML = ytRowHtml(peFound[0]); return; }
  if (q.length < 2) { peFound = []; box.innerHTML = ''; return; }
  peTimer = setTimeout(async () => {
    let html;
    try { const list = await ytFind(q); if (my !== peSeq) return; peFound = list; html = list.map(t => ytRowHtml(t)).join('') || '<p class="m">Ничего не нашлось</p>'; }
    catch (err) { html = `<p class="m">${esc(err.message)}</p>`; }
    if (my === peSeq && box.isConnected) box.innerHTML = html;
  }, 400);
});
pfBody.addEventListener('click', async e => {
  const { pid, name } = pfWho, t = e.target.closest('button');
  if (!t) return;
  const D = t.dataset;
  if ('fan' in D) return spreadFan(t);
  if ('personUnrate' in D) { if (sure(t, 'Снять насовсем')) setPerson(pid, { clearRatings: true }); return; }
  if ('pedit' in D) return showEdit('nick');
  if (!pe) return;
  if ('pback' in D) return closeModal(pfModal);
  if ('pcancel' in D) { pe.draft = profBase(pid); $('#pePane').__html = null; renderPane(); renderLook(); window.stopExit?.(); return; }
  if (D.ptab) {
    pe.tab = D.ptab;
    renderPane(); renderLook();
    $('#pePane').scrollTop = 0;
    return;
  }
  if (D.set) Object.assign(pe.draft, D.set === 'cover' ? { cover: JSON.parse(D.v) } : D.set === 'banner' ? { banner: D.v, cover: null } : { [D.set]: D.v });
  else if (D.pick) {
    const tr = peFound.find(x => x.vid === D.pick);
    if (!tr) return;
    pe.draft.winTrack = { vid: tr.vid, title: tr.title, author: tr.author };
    renderPane();
  } else if ('pwinClear' in D) { pe.draft.winTrack = null; renderPane(); }
  else if ('psave' in D) {
    if (owed(pe.draft).length) return buyLook(t);
    t.disabled = true;
    try { await saveLook(pid, { ...pe.draft }); }
    catch (err) { return toast(err.message, true); }
    finally { t.disabled = false; }
    showEdit(null);
    renderProfile(pid, name);
    return;
  } else return;
  syncOpts(); renderLook();
  if (D.set === 'exit') playShow(); // нажали — и сразу видно, как это будет
});

// ---------- подарок под Новый год: коробка из угла (#giftBtn) вылетает в середину, крышка отлетает, из света поднимается подарок ----------
// монеты высыпаются к своему лицу, вещь можно надеть сразу. Что внутри, решает сервер (GIFTS)
async function openGift() {
  const btn = $('#giftBtn'), icon = btn.querySelector('svg'), pid = myPid(), calm = Motion.calm();
  if (btn.hidden || $('#giftModal')) return;
  const from = icon.getBoundingClientRect(), without = sel => { const s = icon.cloneNode(true); s.querySelectorAll(sel).forEach(x => x.remove()); return s.outerHTML; };
  // подарок поднимается между задней стенкой и передней
  const m = mkEl(`<div class="dlg nick-live" id="giftModal" aria-label="Подарок"><div class="gf"><div class="gf-box">${without('.g-box, .g-lid')}<i class="gf-light"></i><div class="gf-thing"></div>${without('.g-in')}</div><div class="gf-say" aria-live="polite"></div></div></div>`);
  const box = m.querySelector('.gf-box'), thing = m.querySelector('.gf-thing'), say = m.querySelector('.gf-say'), over = () => !m.classList.contains('open');
  document.body.append(m);
  m._afterClose = () => { window.stopExit?.(); m.remove(); icon.style.visibility = ''; };
  openModal(m); icon.style.visibility = 'hidden';
  const flight = Motion.to(box, { x: 0, y: 0, s: 1 }, { from: shift(from, box.getBoundingClientRect()), response: 0.6, bounce: 0.12 });
  let g;
  try { [g] = await Promise.all([api(`/rooms/${roomId}/gift`, { method: 'POST', body: { cid: me.cid } }), flight]); }
  catch (err) { toast(err.message, true); return closeModal(m); }
  if (over()) return g.coins && onCoins({ delta: g.coins, reason: 'Подарок', bal: g.bal }); // закрыли раньше: монеты всё равно прилетят
  if (!calm) await box.animate([0, -5, 5, -7, 7, -4, 0].map(a => ({ rotate: `${a}deg` })), { duration: 460, easing: 'ease-in-out' }).finished;
  // крышка отлетает, из коробки бьёт свет и искры
  box.querySelector('.g-lid').animate([{ transform: 'none', opacity: 1, easing: 'cubic-bezier(.2, .7, .4, 1)' }, { transform: 'translate(20px, -62px) rotate(24deg)', opacity: 1, offset: 0.42, easing: 'cubic-bezier(.5, 0, .8, .5)' }, { transform: 'translate(78px, 34px) rotate(96deg)', opacity: 0 }], { duration: calm ? 1 : 900, fill: 'forwards' });
  m.classList.add('lit');
  if (!calm) for (let i = 0; i < 44; i++) {
    const s = mkEl('<i class="gf-spark"></i>'), x = (Math.random() - 0.5) * 100, X = x * 2.6 + (Math.random() - 0.5) * 120, Y = -120 - Math.random() * 300, k = 0.4 + Math.random();
    thing.before(s);
    s.animate([{ transform: `translate(${x}px, 20px) scale(${k})`, opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: `translate(${X}px, ${Y}px) scale(${k})`, opacity: 1, offset: 0.6, easing: 'ease-in' }, { transform: `translate(${X * 1.1}px, ${Y + 90}px) scale(0)`, opacity: 0 }], { duration: 1100 + Math.random() * 1100, delay: Math.random() * 500, easing: 'cubic-bezier(.1, .7, .3, 1)', fill: 'both' }).onfinish = () => s.remove();
  }
  const [kind, v] = (g.item || '').split(':'), field = Object.keys(KIND).find(k => KIND[k] === kind), p = { ...profBase(pid), ...(field && { [field]: v }) }, name = account.user.name;
  pfWho = { pid, name }; // чей фильм показать (hisFilm)
  thing.innerHTML = g.coins ? `<b class="gf-num">${Coins.ICON}${g.coins}</b>` : kind === 'frame' ? avaHtml(pid, name, p, account.user.avatar.replace(/size=64$/, 'size=256'), 'gf-ava') : kind === 'fx' ? `<b class="gf-nick">${nick(pid, name, { ...p, icon: '', badge: '' })}</b>`
    : `<i class="gf-po${kind === 'finish' ? finCls(p) : ''}" style="${posterStyle(hisFilm())}"></i>`;
  const rise = Motion.to(thing, { y: 0, s: 1, o: 1 }, { from: { y: 150, s: 0.25, o: 0 }, response: 0.75, bounce: 0.14 });
  if (g.coins) {
    if (settings.sound) Sfx.pay();
    await rise; await new Promise(ok => setTimeout(ok, 450));
    const at = thing.getBoundingClientRect();
    onCoins({ delta: g.coins, reason: 'Подарок', bal: g.bal }, { x: at.left + at.width / 2, y: at.top + at.height / 2 });
    Motion.to(thing, { s: 0.6, o: 0 }, { response: 0.4 });
    return void setTimeout(() => closeModal(m), calm ? 900 : 1300);
  }
  if (settings.sound) Sfx.win();
  say.innerHTML = `<h2>${esc(noHang(g.name))}</h2><div><button type="button" class="bt bt-main" data-wear>Надеть</button><button type="button" class="bt" data-close>Потом</button></div>`;
  Motion.to(say, { y: 0, o: 1 }, { from: { y: 16, o: 0 }, delay: 350 });
  say.querySelector('[data-wear]').addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    try { await saveLook(pid, p); } catch (err) { return toast(err.message, true); }
    // вещь улетает туда, где её теперь видно: отделка — на кольцо, остальное — к своему лицу
    const w = kind === 'finish' && wheelPoint(), face = ($(`#people [data-person="${CSS.escape(pid)}"]`) || $('#funBtn')).getBoundingClientRect(), it = thing.firstElementChild, a = it.getBoundingClientRect();
    window.stopExit?.(); m.classList.add('worn');
    await Motion.to(it, shift(w ? { left: w.x - 40, top: w.y - 60, width: 80, height: 120 } : face, a), { response: 0.55 });
    thing.remove(); closeModal(m);
  });
  rise.then(() => { if (kind === 'exit' && !over()) mode('exits', () => { const po = thing.firstElementChild; playExit(v, po.getBoundingClientRect(), p.color, { el: po, host: m }); }); });
}

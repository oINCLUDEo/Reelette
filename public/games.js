'use strict';
// «Во что сыграть»: список игр комнаты (/r/<id>/games) под тех, кто играет сегодня. Состав общий для всех, считает его сервер
// (server.js gameParty); игры сами встают в группы по ответам «Хочу» и «Мимо» и по числу мест, руками ничего не раскладывают.
// Состояние приходит целиком по SSE, как в комнате; выбирает тоже сервер (gameStep), здесь только показ.
// $, api, esc, окна — core.js; пружины — motion.js; кольцо — lantern.js, без WebGL2 — wheel.js; plural — wheel.js.
const FORMATS = { coop: 'Кооп', online: 'По сети', free: 'Бесплатные' };
const SORTS = {
  wants: ['По «Хочу»', g => yes(g).length],
  reviews: ['По отзывам', g => g.reviews?.pct ?? -1],
  live: ['По онлайну', g => g.live ?? -1],
};
// группы сверху вниз: главное и пояснение
const GROUPS = {
  all: () => ['Все за', 'Можно начинать'],
  some: () => (party().length === 1 && here(me.pid) ? ['Вы хотите', 'Дело за остальными'] : ['Кто-то уже хочет', 'Осталось уговорить остальных']),
  new: () => ['Ещё не решили', here(me.pid) ? 'Ждут вашего ответа' : 'Пока никто не ответил'],
  no: () => ['Не для этого состава', 'Вернутся, когда соберётесь иначе'],
  off: () => ['Убранные', 'Больше не предлагаем'],
};
const TOGETHER = ['', '', 'вдвоём', 'втроём', 'вчетвером', 'впятером', 'вшестером', 'всемером', 'ввосьмером'];
const together = n => TOGETHER[n] ?? 'компанией';
const TONIGHT = 12 * 3600e3; // сколько держится «Сегодня играем» (server.js TONIGHT_MS)
const REST = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
const roomId = location.pathname.split('/')[2], html = document.documentElement, body = document.body;
const me = { name: ls.get('name', '') || 'Гость', cid: ls.get('cid', ''), pid: '', avatar: '' };
if (!me.cid) { me.cid = Math.random().toString(36).slice(2, 12); ls.set('cid', me.cid); }
const ident = () => ({ cid: me.cid, by: me.name });
const phone = () => innerWidth < 768;
const calm = () => reduceMotion || html.classList.contains('fx-lite'); // трейлеры сами не играют
const view = { fmt: new Set(), sort: ls.get('gSort', 'wants') };
if (!SORTS[view.sort]) view.sort = 'wants';
let state = null, serverOffset = 0;
const byId = id => state.games.find(g => g.id === id);
const party = () => state.party.in, here = pid => party().includes(pid);
const yes = g => g.wants.filter(p => here(p.id));
const seats = g => g.maxPlayers || g.players || 0; // 0 — неизвестно, подходит любому составу
const upTo = n => `до ${n} ${plural(n, 'игрока', 'игроков', 'игроков')}`;
const mine = g => (g.wants.some(p => p.id === me.pid) ? 'want' : g.skips.some(p => p.id === me.pid) ? 'skip' : '');
const todo = () => state.games.filter(g => !g.off && !mine(g));
const tonight = () => { const h = state.gameHistory[0]; return h && Date.now() + serverOffset - h.at < TONIGHT && byId(h.gid) ? h : null; };
const fmtDay = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' }), day = at => fmtDay.format(at);
const refetch = () => api(`/rooms/${roomId}`).then(s => { state = s; render(); }, () => {});
$('#back').href = '/r/' + roomId;
setText($('#roomName'), ls.get('rooms', []).find(r => r.id === roomId)?.name || ''); // пришли из комнаты: название стоит сразу

// ---------- мелочи ----------
// какой сдвиг и масштаб ставят прямоугольник b на место a
const shift = (a, b) => ({ x: a.left + a.width / 2 - b.left - b.width / 2, y: a.top + a.height / 2 - b.top - b.height / 2, sx: a.width / b.width, sy: a.height / b.height });
const onScreen = r => r.width && r.bottom > 0 && r.top < innerHeight;
const seenRect = el => { const r = el?.isConnected && el.getBoundingClientRect(); return r && onScreen(r) ? r : null; };
const square = r => r && { left: r.left + r.width / 2 - 14, top: r.top + r.height / 2 - 14, width: 28, height: 28 }; // лицо из кнопки: без искажений
const face = p => (avatarFor(p.id || p.pid) ? `<img class="face" src="${esc(avatarFor(p.id || p.pid))}" data-face="${esc(p.name)}" alt="${esc(p.name)}" title="${esc(p.name)}">`
  : `<i class="face" role="img" aria-label="${esc(p.name)}" style="background:hsl(${hue(p.name || '')} 55% 42%);font-style:normal" title="${esc(p.name)}">${initial(p.name)}</i>`);
// желающие: своё лицо всегда последнее, кто не поместился — под «+N»
function crowd(people, max) {
  const list = [...people].sort((a, b) => (a.id === me.pid) - (b.id === me.pid)), more = list.length > max ? list.length - max + 1 : 0, names = esc(list.slice(0, more).map(p => p.name).join(', '));
  return { more: more ? `<b role="img" aria-label="Ещё ${names}" title="${names}">+${more}</b>` : '', show: list.slice(more) };
}
// ошибка — возле того, что нажали
function oops(el, text) {
  $('.oops')?.remove();
  const n = mkEl('<p class="oops" role="alert"></p>'), r = el.getBoundingClientRect();
  n.textContent = text; body.append(n);
  const w = n.offsetWidth, h = n.offsetHeight, low = r.bottom + 8 + h > innerHeight - 8;
  Object.assign(n.style, { left: `${Math.min(innerWidth - w - 16, Math.max(16, r.left + r.width / 2 - w / 2))}px`, top: `${low ? r.top - h - 8 : r.bottom + 8}px` });
  setTimeout(() => n.remove(), 3600);
}
const act = (el, path, opts) => api(`/rooms/${roomId}/games${path}`, opts).catch(e => { oops(el, e instanceof TypeError ? 'Нет связи, попробуйте ещё раз' : e.message); throw e; });
// под окном и на сцене страница не прокручивается
function lock(on) {
  if (on) html.style.setProperty('--sb', `${innerWidth - html.clientWidth}px`);
  html.classList.toggle('lock', on);
}

// ---------- обложка ----------
// Steam держит вертикальную обложку в двух размерах, у PCGamingWiki один. Нет вертикальной — широкая шапка, обрезанная по центру
const early = new Map(); // appid → обложка из выдачи: сервер найдёт её сам, но секундой позже
const single = new Set(); // у этих двойного размера не оказалось
const picOf = g => g.poster || early.get(g.appid) || g.cover || '';
const steamPic = appid => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`;
const bigOf = u => (/\/library_600x900\.jpg$/.test(u) && !single.has(u) ? u.replace(/\.jpg$/, '_2x.jpg') : '');
const srcset = u => (bigOf(u) ? `${pimg(u)} 300w, ${pimg(bigOf(u))} 600w` : '');
function fillCov(el, g, sizes = '(max-width: 767px) 50vw, 292px') {
  const u = picOf(g), key = `${g.title}|${u}`, img = el.querySelector('img');
  if (el._key === key) return;
  el._key = key;
  el.style.setProperty('--c', posterStyle({ title: g.title }).slice(4)); // тот же цвет, что у карточки на кольце
  el.style.setProperty('--n', Math.max(...g.title.split(/\s+/).map(w => w.length))); // самое длинное слово влезает целиком
  if (img && u) { img.srcset = srcset(u); img.src = pimg(u); return; } // прежняя картинка стоит, пока не придёт новая
  el.innerHTML = `<b>${esc(g.title)}</b>${u ? `<img alt="" loading="lazy" decoding="async" sizes="${sizes}"${bigOf(u) ? ` srcset="${esc(srcset(u))}"` : ''} src="${esc(pimg(u))}">` : ''}`;
}
document.addEventListener('load', e => {
  if (!e.target.matches?.('.cov img')) return;
  e.target.classList.add('ok');
  const g = stage?.ready && byId(e.target.closest('.card')?.dataset.id); // пришла, когда игра уже на кольце
  if (g) { ringPic(g); ring.wake?.(); }
}, true);
document.addEventListener('error', e => {
  const img = e.target;
  if (!img.matches?.('.cov img')) return;
  img.classList.remove('ok');
  if (img.dataset.spare) { img.replaceWith(mkEl(`<img src="${esc(img.dataset.spare)}" alt="">`)); return; } // в выдаче: вертикальной нет
  if (img.srcset) { single.add(decodeURIComponent(img.src.split('?u=')[1] || '')); img.removeAttribute('srcset'); }
}, true);

// ---------- карточки ----------
// Карточка одна на всю страницу: в группе она большая, в свёрнутой строке — маленькая обложка, сверху — «Сегодня играем».
// Вид задаёт место, поэтому из места в место переезжает она сама
const cards = new Map();
function cardOf(g) {
  let c = cards.get(g.id);
  if (!c) {
    c = mkEl(`<article class="card" data-id="${g.id}"><button class="tile" data-open="${g.id}"><span class="cov" aria-hidden="true"></span><span class="ttl"></span></button><div class="foot"><button class="bt want">${ICON.check}<span></span></button><span class="why"></span><span class="faces"></span></div></article>`);
    for (const k of ['tile', 'cov', 'ttl', 'foot', 'want', 'why', 'faces']) c[k] = c.querySelector('.' + k);
    cards.set(g.id, c);
  }
  return c;
}
// почему не для этого состава
function why(g) {
  const max = seats(g), no = g.skips.filter(p => here(p.id));
  if (max && party().length > max) return upTo(max);
  if (no.some(p => p.id === me.pid)) return 'вы мимо';
  return no.length > 2 ? `${no.length} мимо` : no.length ? `${no.map(p => p.name).join(' и ')} мимо` : '';
}
function drawCard(c, g) {
  fillCov(c.cov, g);
  c.cov.dataset.trailer = g.trailer || '';
  setText(c.ttl, noHang(g.title)); setAttr(c.tile, 'aria-label', g.title);
  const on = mine(g) === 'want', off = c.box === 'off';
  c.want.hidden = c.box === 'now';
  setText(c.want.lastChild, off ? 'Вернуть' : 'Хочу');
  c.want.classList.toggle('on', on && !off);
  if (off) c.want.removeAttribute('aria-pressed'); else setAttr(c.want, 'aria-pressed', String(on));
  setAttr(c.want, 'aria-label', `${off ? 'Вернуть' : 'Хочу'}: ${g.title}`);
  setText(c.why, c.box === 'no' ? why(g) : '');
  drawFaces(c, c.box === 'now' ? tonight()?.pids || [] : c.box === 'no' || off ? [] : yes(g));
}
// лица желающих из состава: своё приезжает из угла страницы, где вы и есть; ушло — возвращается туда же
function drawFaces(c, people) {
  const { more, show } = crowd(people, c.box === 'now' ? 9 : phone() && c.shape === 'full' ? 3 : 5);
  const key = more + show.map(p => p.id).join();
  if (c.key === key) return;
  const was = new Map([...c.faces.children].map(el => [el.dataset.pid, el])), quiet = c.key === undefined || !seenRect(c), added = [];
  c.key = key;
  const put = () => c.faces.replaceChildren(...(more ? [mkEl(more)] : []), ...show.map(p => {
    if (was.has(p.id)) return was.get(p.id);
    const el = mkEl(face(p)); el.dataset.pid = p.id; added.push(el); return el;
  }));
  if (quiet) return put();
  const mine = was.get(me.pid), home = seenRect($('#me .face')) || square(seenRect(c.want));
  if (mine && !show.some(p => p.id === me.pid)) {
    const r = mine.getBoundingClientRect(), ghost = mine.cloneNode(true);
    ghost.classList.add('ghost'); Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, transform: '' });
    body.append(ghost);
    Motion.to(ghost, home ? { ...shift(home, r), o: 0.6 } : { s: 0.3, o: 0 }, { response: 0.5 }).then(() => ghost.remove());
  }
  Motion.flip([...was.values()], put, { response: 0.35 });
  for (const el of added) {
    const own = el.dataset.pid === me.pid && home;
    if (own) { c.classList.add('up'); setTimeout(() => c.classList.remove('up'), 800); }
    Motion.to(el, REST, own ? { from: shift(home, el.getBoundingClientRect()), response: 0.55, bounce: 0.12 } : { from: { s: 0.3, o: 0 }, response: 0.35, bounce: 0.2 });
  }
}

// ---------- состав: лица всех, кто связан со списком ----------
const crew = $('#crew'), folk = new Map();
let everyone = false; // раскрыли «+N»
function drawCrew() {
  const P = state.party, list = [...P.people].sort((a, b) => here(b.id) - here(a.id) || (b.id === me.pid) - (a.id === me.pid));
  crew.hidden = list.length < 2 || !state.games.length;
  if (crew.hidden) return;
  const max = everyone || phone() ? Infinity : Math.max(Math.floor((crew.clientWidth - 24) / 76), P.in.length + 1), more = list.length > max ? list.length - max + 1 : 0;
  const next = list.slice(0, list.length - more).map(p => {
    let b = folk.get(p.id);
    if (!b) folk.set(p.id, b = mkEl(`<button class="who" data-who="${esc(p.id)}"><span class="pic"></span><span class="nm"></span></button>`));
    const on = here(p.id), nm = p.id === me.pid ? 'Вы' : p.name;
    setHTML(b.firstChild, face(p)); setText(b.lastChild, nm);
    b.classList.toggle('on', on); setAttr(b, 'aria-pressed', String(on)); setAttr(b, 'aria-label', `${nm}: ${on ? 'играет' : 'не играет'} сегодня`);
    return b;
  });
  if (more) next.push(folk.get('+') || mkEl('<button class="who" data-all><span class="pic"><i class="face"></i></span><span class="nm">Ещё</span></button>'));
  if (more) { folk.set('+', next.at(-1)); setText(next.at(-1).querySelector('i'), `+${more}`); }
  const was = [...crew.children];
  if (next.length === was.length && next.every((b, i) => b === was[i])) return;
  const f = document.activeElement;
  Motion.flip(was, () => crew.replaceChildren(...next), { response: 0.45, bounce: 0.12 });
  if (next.includes(f)) f.focus({ preventScroll: true });
  if (was.length) for (const b of next) if (!was.includes(b)) Motion.to(b, REST, { from: { s: 0.6, o: 0 }, response: 0.4, bounce: 0.15 });
}
addEventListener('resize', () => { if (state && !stage) drawCrew(); }); // сколько лиц влезает
// вопрос страницы говорит, сколько вас: прежнее слово уходит вверх, новое встаёт снизу
function drawCount(move) {
  const el = $('#count'), word = together(party().length);
  if (el.textContent === word) return;
  if (move && el.textContent) {
    const old = mkEl('<span class="old" aria-hidden="true"></span>');
    old.textContent = el.textContent; old.style.left = `${el.offsetLeft}px`; old.style.top = `${el.offsetTop}px`;
    el.after(old);
    Motion.to(old, { y: -22, o: 0 }, { response: 0.3 }).then(() => old.remove());
  }
  el.textContent = word;
  if (move) Motion.to(el, REST, { from: { y: 26, o: 0 }, response: 0.42, bounce: 0.15 });
}
function toggleWho(b, pid) {
  const on = !here(pid);
  state.party.in = on ? [...party(), pid] : party().filter(p => p !== pid); // сразу у себя, ответ сервера только подтвердит
  render();
  act(b, '/party', { method: 'POST', body: { pid, in: on, ...ident() } }).catch(refetch);
}

// ---------- группы ----------
const folds = new Set(['no', 'off']); // свёрнутые: одна строка с маленькими обложками
const boxes = { now: $('#tonight') };
for (const k in GROUPS) {
  const words = '<b></b><span></span>', box = boxes[k] = mkEl(`<section class="grp" data-g="${k}" hidden><h2 class="grp-h ui">${folds.has(k) ? `<button data-fold="${k}">${words}${ICON.chev}</button>` : words}</h2><div class="list"></div></section>`);
  $('#groups').append(box);
}
const fits = g => [...view.fmt].every(k => g[k]);
const lastPlayed = g => state.gameHistory.find(h => h.gid === g.id)?.at || 0;
// то же правило, что на сервере (gameFits): он по нему решает, из чего выбирать
function boxOf(g) {
  if (g.id === tonight()?.gid) return 'now';
  if (g.off) return 'off';
  if (why(g)) return 'no';
  const n = yes(g).length;
  return !n ? 'new' : n > 1 && n === party().length ? 'all' : 'some';
}
// внутри группы: чего хотят больше, потом во что давно не играли, потом свежее
function sorted(list) {
  const val = SORTS[view.sort][1];
  return list.map(g => ({ g, v: val(g), at: lastPlayed(g) })).sort((a, b) => b.v - a.v || a.at - b.at || b.g.addedAt - a.g.addedAt).map(x => x.g);
}
let adding = null, came = null, laid = '';
// Свой ответ сначала виден на карточке, и только потом она уезжает в свою группу: можно ответить на соседние или передумать.
// Пока открыта колода, список под ней тоже стоит — и разъезжается, когда её закрыли
let hold = false, holdT = 0;
function later() { hold = true; clearTimeout(holdT); holdT = setTimeout(() => { hold = false; render(); }, 700); }

function layGroups(move) {
  for (const id of cards.keys()) if (!byId(id)) cards.delete(id);
  if (hold) { for (const [id, c] of cards) drawCard(c, byId(id)); return; }
  const plan = Object.fromEntries(Object.keys(boxes).map(k => [k, []])), few = phone() ? 5 : 10;
  for (const g of sorted(state.games)) {
    if (adding && !cards.has(g.id)) continue; // свою новую игру принесёт полёт из выдачи (land)
    const k = boxOf(g);
    if (k === 'now' || fits(g)) plan[k].push(g);
  }
  for (const k in GROUPS) {
    const [title, sub] = GROUPS[k](), h = boxes[k].firstChild;
    setText(h.querySelector('b'), title); setText(h.querySelector('span'), sub);
    if (h.firstChild.dataset?.fold) setAttr(h.firstChild, 'aria-expanded', String(!folds.has(k)));
  }
  const sig = JSON.stringify([plan, few, [...folds]], (k, v) => (v?.id ? v.id : v)), still = sig === laid;
  laid = sig;
  const shown = [...cards.values()].filter(c => c.isConnected && !c.hidden), next = [], moved = [], morph = [];
  for (const k in plan) plan[k].forEach((g, i) => {
    const c = cardOf(g), shape = k === 'now' ? 'now' : folds.has(k) ? 'mini' : plan[k].length > 1 ? 'full' : 'lead'; // одна в группе — крупно, во всю строку
    if (c.box && c.box !== k) moved.push(c);
    if (c.shape && c.shape !== shape) morph.push(c);
    c.box = k; c.shape = shape; c.spare = shape === 'mini' && i >= few; // не поместились в строку
    next.push(c); drawCard(c, g);
  });
  if (still) return;
  const near = el => { const r = el.getBoundingClientRect(); return r.width && r.bottom > -innerHeight / 2 && r.top < innerHeight * 1.5; }; // дальние никто не увидит
  const heads = $$('#groups .grp-h, #past').filter(el => el.offsetWidth);
  // шапка ушла за край: на месте держим первую карточку, которую видно, а не верх страницы
  const rock = $('.acts').getBoundingClientRect().bottom < 0 && shown.find(c => !moved.includes(c) && next.includes(c) && c.getBoundingClientRect().top > 0), rockY = rock && rock.getBoundingClientRect().top;
  const put = () => {
    const f = document.activeElement;
    for (const k in plan) {
      const box = boxes[k], list = box.lastElementChild, own = plan[k].map(g => cards.get(g.id)), keep = new Set(own);
      box.hidden = !own.length;
      box.classList.toggle('mini', folds.has(k)); box.classList.toggle('lead', own[0]?.shape === 'lead');
      list.dataset.more = folds.has(k) && own.length > few ? `+${own.length - few}` : '';
      // узлы, которые остались на своих местах, не вынимаем: у них фокус
      for (const c of [...list.children]) if (!keep.has(c)) c.remove();
      let at = list.firstChild;
      for (const c of own) { c.hidden = c.spare; if (c === at) at = at.nextSibling; else list.insertBefore(c, at); }
    }
    if (f !== document.activeElement && f.isConnected) f.focus({ preventScroll: true });
    if (rock) scrollBy(0, rock.getBoundingClientRect().top - rockY);
  };
  if (!move || !shown.length) return put();
  const was = shown.filter(c => next.includes(c) && near(c)), grown = was.filter(c => morph.includes(c)), opt = { response: 0.55, bounce: 0.1 };
  for (const c of moved) { c.classList.add('up'); setTimeout(() => c.classList.remove('up'), 700); } // летит над соседями
  // размер сменился — едет сама обложка, надписи проявляются на новом месте; иначе карточка целиком
  Motion.flip([...was.filter(c => !grown.includes(c)), ...heads], () => Motion.flip(grown.map(c => c.cov), () => { grown.forEach(c => Motion.to(c, REST, { from: REST })); put(); }, opt), opt);
  for (const c of grown) { c.classList.add('new'); setTimeout(() => c.classList.remove('new'), 700); }
  for (const c of next) if (!was.includes(c) && c.dataset.id !== came && !c.hidden && near(c)) Motion.to(c, REST, { from: { s: 0.92, o: 0 }, delay: 80, response: 0.4 });
  for (const h of $$('#groups .grp-h')) if (h.offsetWidth && !heads.includes(h)) Motion.to(h, REST, { from: { y: 12, o: 0 }, delay: 80, response: 0.45 });
}

const viewMenu = $('#viewMenu'), viewBtn = $('#viewBtn');
viewMenu.innerHTML = [...Object.entries(SORTS).map(([k, [t]]) => `<button class="mi" data-sort="${k}">${t}${ICON.check}</button>`), ...Object.entries(FORMATS).map(([k, t]) => `<button class="mi" data-fmt="${k}">${t}${ICON.check}</button>`)].join('');
const mark = (b, on) => { b.classList.toggle('on', on); setAttr(b, 'aria-pressed', String(on)); };
function drawView() {
  for (const b of viewMenu.children) mark(b, b.dataset.sort ? view.sort === b.dataset.sort : view.fmt.has(b.dataset.fmt));
  const by = SORTS[view.sort][0], fmt = Object.keys(FORMATS).filter(k => view.fmt.has(k)).map(k => FORMATS[k]);
  setText(viewBtn.lastElementChild, fmt.length ? [...fmt, by].join(', ').replace(/, \S/g, s => s.toLowerCase()) : by);
  setAttr(viewBtn, 'aria-label', `Порядок и формат: ${viewBtn.lastElementChild.textContent}`);
  viewBtn.classList.toggle('set', fmt.length > 0);
}
const setView = change => { change(); hold = false; render(); };

function render(move = true) {
  const n = adding && !cards.size ? 0 : state.games.length, was = body.classList.contains('zero'), first = !body.classList.contains('on'), left = todo().length;
  const can = state.games.filter(g => !g.off && !why(g)).length > 1 || state.gameSeries;
  move = move && !first && !stage && !openId;
  setText($('#roomName'), state.name);
  setAttr($('#back'), 'aria-label', `${state.name}, назад к колесу`);
  document.title = `Во что сыграть, ${state.name}`;
  drawCount(move);
  // первая игра: заголовок и поле уезжают из середины экрана на свои места
  const head = () => {
    body.classList.toggle('zero', !n); $('#add').hidden = false; $('#groups').hidden = !n;
    $('#pickBtn').hidden = !can; $('#sortBtn').hidden = !n || !left;
    body.classList.toggle('has-pick', Boolean(can || (n && left)));
  };
  if (was && n) Motion.flip([$('h1'), $('#add')], head, { response: 0.55 }); else head();
  setText($('#sortBtn'), `Разобрать ${left} ${plural(left, 'игру', 'игры', 'игр')}`);
  q.placeholder = n ? 'Добавить игру' : 'Добавьте первую игру';
  body.classList.add('on');
  drawCrew();
  drawView();
  layGroups(move);
  const none = n > 0 && view.fmt.size > 0 && !$$('.grp .card').length;
  setHTML($('#none'), none ? '<p>Таких игр в списке нет</p><button class="bt" data-reset>Показать все</button>' : '');
  $('#none').hidden = !none;
  drawPast();
  if (openId) drawGame();
  syncStage();
}

// память вместо статусов: во что, когда и кем играли
function drawPast() {
  const now = tonight(), H = state.gameHistory.filter(h => h !== now), past = $('#past');
  past.hidden = !H.length || !state.games.length;
  setHTML(past, `<h2 class="grp-h">Наши вечера</h2><ol>${H.map(h => `<li><button data-open="${h.gid}"${byId(h.gid) ? '' : ' disabled'}><span class="cov"></span><span><b>${esc(h.title)}</b><small>${day(h.at)}</small></span><span class="faces">${(p => p.more + p.show.map(face).join(''))(crowd(h.pids || [], 4))}</span></button></li>`).join('')}</ol>`);
  past.querySelectorAll('.cov').forEach((el, i) => fillCov(el, byId(H[i].gid) || { title: H[i].title }, '56px'));
}

// ---------- трейлер по наведению ----------
let hoverT = 0;
const mainEl = $('main');
mainEl.addEventListener('pointerover', e => {
  const c = e.target.closest('.card .cov');
  if (!c?.dataset.trailer || c.offsetWidth < 100 || e.pointerType !== 'mouse' || calm() || c.querySelector('video')) return;
  clearTimeout(hoverT);
  hoverT = setTimeout(() => { // мышь проехала мимо — трейлер не качаем
    if (!c.matches(':hover') || c.querySelector('video')) return;
    const v = Object.assign(document.createElement('video'), { src: c.dataset.trailer, muted: true, loop: true, playsInline: true, autoplay: true });
    v.addEventListener('playing', () => v.classList.add('on'), { once: true });
    c.append(v);
  }, 180);
});
mainEl.addEventListener('pointerout', e => {
  const c = e.target.closest('.card .cov');
  if (c && !c.contains(e.relatedTarget)) { clearTimeout(hoverT); c.querySelector('video')?.remove(); }
});


// ---------- меню вида: растёт из своей кнопки, как меню комнаты ----------
function setMenu(open) {
  if (open === viewMenu.classList.contains('open')) return;
  clearTimeout(viewMenu._t);
  viewMenu.hidden = false;
  const a = viewMenu.getBoundingClientRect(), r = viewBtn.getBoundingClientRect();
  viewMenu.style.setProperty('--closed', `inset(${r.top - a.top}px ${a.right - r.right}px ${a.bottom - r.bottom}px ${r.left - a.left}px round 20px)`);
  void viewMenu.offsetWidth; // вырез по кнопке должен стать началом перехода
  viewMenu.classList.toggle('open', open);
  viewBtn.setAttribute('aria-expanded', String(open));
  for (const c of viewMenu.children) c.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration: open ? 200 : 120, delay: open ? 70 : 0, fill: open ? 'backwards' : 'none' });
  if (open) viewMenu.querySelector('button').focus({ preventScroll: true }); else viewMenu._t = setTimeout(() => { viewMenu.hidden = true; }, 300);
}

// ---------- добавить ----------
const add = $('#add'), q = $('#q'), results = $('#results');
let found = [], findT = 0, findSeq = 0;
const plain = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const have = x => state?.games.find(g => (x.appid && g.appid === x.appid) || plain(g.title) === plain(x.title));
function showFound(on) {
  if (on === add.classList.contains('wide')) return;
  add.classList.toggle('wide', on);
  setAttr(q, 'aria-expanded', String(on));
  clearTimeout(results._t);
  if (on) results.hidden = false; else results._t = setTimeout(() => { results.hidden = true; }, 200);
}
async function find(text) {
  const seq = ++findSeq;
  if (!results.firstElementChild || results.querySelector('p')) results.innerHTML = '<p>Ищем…</p>'; // прежняя выдача стоит, пока идёт новая
  showFound(true);
  // Steam и PCGamingWiki (игры не из Steam) вместе: один не ответил — показываем другой
  const [st, pw] = await Promise.allSettled([api('/steam?q=' + encodeURIComponent(text)), api('/pcgw?q=' + encodeURIComponent(text))]);
  if (seq !== findSeq) return;
  const steam = st.value?.results || [], names = new Set(steam.map(x => plain(x.title))), other = (pw.value?.results || []).filter(x => !names.has(plain(x.title)));
  found = [...steam, ...other, { title: text, own: true }];
  const row = (x, i) => {
    const dup = have(x), src = x.appid ? steamPic(x.appid) : x.cover;
    const pic = x.own ? ICON.plus : src ? `<img src="${esc(pimg(src))}"${x.appid && x.cover ? ` data-spare="${esc(pimg(x.cover))}"` : ''} alt="">` : '';
    return `<button class="res" role="option" data-i="${i}"><i class="cov">${pic}</i><span><b>${x.own ? `Добавить «${esc(text)}»` : esc(x.title)}</b><span>${x.own ? 'Без обложки' : esc(x.price || '')}</span></span>${dup ? '<em>уже есть</em>' : ''}</button>`;
  };
  const at = steam.length;
  results.innerHTML = (st.status === 'rejected' ? '<p>Steam не отвечает. <button class="bt" data-again>Ещё раз</button></p>' : '')
    + steam.map(row).join('') + (other.length ? `<h3>Не из Steam</h3>${other.map((x, i) => row(x, at + i)).join('')}` : '') + row(found.at(-1), found.length - 1);
  results.scrollTop = 0;
}
q.addEventListener('input', () => {
  clearTimeout(findT);
  const text = q.value.trim();
  if (text.length < 2) { findSeq++; showFound(false); results.innerHTML = ''; return; }
  findT = setTimeout(() => find(text), 300);
});
q.addEventListener('focus', () => { if (results.innerHTML && q.value.trim().length > 1) showFound(true); });
add.addEventListener('keydown', e => {
  if (e.key === 'Escape') { q.focus(); showFound(false); return; }
  if (e.key === 'Enter' && e.target === q) { e.preventDefault(); if (add.classList.contains('wide')) results.querySelector('.res:not(:has(em))')?.click(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const list = [q, ...results.querySelectorAll('.res')], i = list.indexOf(document.activeElement);
  list[Math.min(list.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
});
results.addEventListener('click', e => {
  if (e.target.closest('[data-again]')) return find(q.value.trim());
  const row = e.target.closest('.res'), x = row && found[row.dataset.i], dup = x && have(x);
  if (!x || adding) return;
  if (dup) { showFound(false); openGame(dup.id); return; }
  addGame(x, row);
});
async function addGame(x, row) {
  const pic = row.querySelector('.cov'), img = pic.querySelector('img'), note = row.querySelector('span span');
  adding = x;
  add.classList.add('adding'); row.classList.add('busy'); row.classList.remove('bad');
  setText(note, 'Добавляем…');
  try {
    const { id } = await api(`/rooms/${roomId}/games`, { method: 'POST', body: { ...(x.appid ? { appid: x.appid } : x.pcgw ? { pcgw: x.pcgw } : { title: x.title }), ...ident() } });
    if (x.appid && img?.naturalWidth && !img.src.includes('capsule') && !img.src.includes('header')) early.set(x.appid, steamPic(x.appid));
    for (let i = 0; i < 120 && !byId(id); i++) await new Promise(ok => setTimeout(ok, 25)); // новое состояние идёт отдельно, по SSE
    adding = null;
    if (byId(id)) land(id, pic);
  } catch (e) {
    row.classList.add('bad');
    setText(note, e instanceof TypeError ? 'Нет связи, попробуйте ещё раз' : e.message);
  }
  adding = null; row.classList.remove('busy'); add.classList.remove('adding');
}
// обложка летит из выдачи на первое место, соседи раздвигаются
function land(id, pic) {
  const from = pic.getBoundingClientRect(), g = byId(id);
  if (!fits(g)) view.fmt.clear();
  pic.style.visibility = 'hidden';
  q.value = ''; findSeq++; showFound(false);
  if (phone()) q.blur(); else q.focus({ preventScroll: true });
  came = id; hold = false; render(); came = null;
  const c = cards.get(id);
  if (!seenRect(c.cov)) c.scrollIntoView({ block: 'center' });
  c.classList.add('up', 'new');
  setTimeout(() => c.classList.remove('up', 'new'), 900);
  Motion.to(c.cov, REST, { from: shift(from, c.cov.getBoundingClientRect()), response: 0.6, bounce: 0.1 });
}

// ---------- подробности: обложка сходит с карточки и возвращается на неё ----------
const modal = $('#gameModal'), sheet = modal.firstElementChild, gCov = $('#gCov'), fmtLive = new Intl.NumberFormat('ru', { notation: 'compact', maximumFractionDigits: 1 });
const LIFT = { response: 0.5, bounce: 0.08 };
let openId = null, lift = null; // lift: { base — место обложки в окне, tall — на сколько лист уходит вниз, out — уже возвращается }
const low = s => (/^[А-ЯЁA-Z][а-яё]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const factsOf = list => list.filter(Boolean).map((t, i) => (i ? low(t) : t[0].toUpperCase() + t.slice(1))).join(', ');
const liked = g => g.reviews && `${g.reviews.pct}\u00a0% хвалят`;
function playedText(g) {
  const H = state.gameHistory.filter(h => h.gid === g.id), h = H[0];
  if (!h) return '';
  const when = `${h === tonight() ? 'сегодня' : day(h.at)}${h.pids?.length > 1 ? ' ' + together(h.pids.length) : ''}`;
  return H.length > 1 ? `Играли ${H.length} ${plural(H.length, 'раз', 'раза', 'раз')}, последний ${when}` : `Играли ${when}`;
}
function drawGame() {
  const g = byId(openId);
  if (!g) { closeModal(modal); return; } // удалили
  if (lift?.out) return;
  fillCov(gCov, g, '480px');
  setText($('#gTitle'), noHang(g.title)); $('#gTitle').classList.toggle('long', g.title.length > 28);
  setText($('#gFacts'), factsOf([...g.genres, g.coop ? 'кооп' : g.online ? 'по сети' : g.multi ? 'мультиплеер' : '', seats(g) && upTo(seats(g)), g.free ? 'бесплатно' : g.price?.replace(' ', '\u00a0')]));
  setText($('#gStats'), factsOf([liked(g), g.appid && g.live != null && (g.live ? `сейчас играют ${fmtLive.format(g.live)}` : 'сейчас никто не играет')]));
  setText($('#gPlayed'), playedText(g));
  // трейлер расскажет лучше описания; не играет сам — тогда словами
  setHTML($('#gMid'), g.trailer && !calm() ? `<video src="${esc(g.trailer)}" poster="${esc(pimg(g.cover))}" autoplay muted loop playsinline></video>` : g.desc ? `<p>${esc(g.desc)}</p>` : '');
  for (const b of $('#gMark').querySelectorAll('button')) mark(b, mine(g) === b.dataset.mark);
  $('#gMark').classList.toggle('none', !mine(g)); placeSeg($('#gMark'));
  // хотят и те, кого сегодня нет: они тусклые
  const { more, show } = crowd([...g.wants].sort((a, b) => here(a.id) - here(b.id)), phone() ? 8 : 12);
  setHTML($('#gPeople'), more + show.map(p => (here(p.id) ? face(p) : `<span class="dim">${face(p)}</span>`)).join(''));
  setText($('#gNo'), g.skips.length ? `Мимо: ${g.skips.map(p => (p.id === me.pid ? 'вы' : p.name)).join(', ')}` : '');
  $('.g-want').hidden = !g.wants.length && !g.skips.length;
  const now = tonight()?.gid === g.id;
  setText($('#gPlay'), now ? 'Не играем в это' : 'Играем в это');
  setText($('#gOff'), g.off ? 'Вернуть в список' : 'Больше не предлагать');
  const link = $('#gLink');
  link.hidden = !g.url; if (g.url) { link.href = g.url; setText(link, g.appid ? 'Steam' : 'PCGamingWiki'); }
  setText($('#gBy'), `Добавлено: ${g.addedBy}`);
  $('#gDel').hidden = state.owner !== me.pid && g.addedById !== me.pid;
}
function openGame(id) {
  if (!byId(id) || (openId === id && !lift?.out)) return;
  const back = openId === id, c = cards.get(id);
  if (openId && !back) dropGame();
  openId = id;
  if (!back) {
    lift = { tall: 0 };
    // та же картинка, что на карточке: она уже раскодирована; крупную попросим, когда обложка долетит
    gCov._key = c?.cov._key; gCov.style.cssText = c?.cov.style.cssText || '';
    gCov.replaceChildren(...[...c?.cov.children || []].filter(n => n.tagName !== 'VIDEO').map(n => n.cloneNode(true)));
    const L = lift; setTimeout(() => { const img = lift === L && gCov.querySelector('img'); if (img) { img.loading = 'eager'; img.sizes = '480px'; } }, 550);
  }
  lift.out = false;
  drawGame();
  modal.scrollTop = 0;
  openModal(modal);
  lock(true);
  if (back) { Motion.to(gCov, REST, LIFT); if (lift.tall) Motion.to(sheet, REST, LIFT); return; }
  c?.cov.querySelector('video')?.remove();
  const from = seenRect(c?.cov);
  lift.base = gCov.getBoundingClientRect();
  if (phone()) { // лист снизу и обложка едут одной пружиной, поэтому обложка летит по прямой
    lift.tall = sheet.offsetHeight;
    Motion.to(sheet, REST, { from: { y: lift.tall }, ...LIFT });
  }
  if (from) { const d = shift(from, lift.base); Motion.to(gCov, REST, { from: { ...d, y: d.y - lift.tall }, ...LIFT }); c.cov.style.visibility = 'hidden'; } else if (!lift.tall) Motion.to(gCov, REST, { from: { s: 0.96, o: 0 }, ...LIFT });
}
// окно убрано: обложка снова в сетке
function dropGame() {
  const c = cards.get(openId);
  if (c) c.cov.style.visibility = '';
  openId = lift = null;
  modal.hidden = true;
  $('#gMid').__html = $('#gMid').innerHTML = '';
  cool();
}
let pulled = 0; // на сколько лист стянут пальцем
modal._beforeClose = () => {
  const L = lift, c = cards.get(openId), to = byId(openId) && seenRect(c?.cov);
  lock(false);
  L.out = true;
  sheet.style.translate = '';
  if (L.tall) Motion.to(sheet, { y: L.tall }, { ...(pulled ? { from: { y: pulled } } : {}), ...LIFT });
  pulled = 0;
  const d = to && shift(to, L.base), go = to ? Motion.to(gCov, { ...d, y: d.y - L.tall }, { response: 0.45 }) : L.tall ? Motion.to(gCov, REST, LIFT) : Motion.to(gCov, { s: 0.96, o: 0 }, { response: 0.25 });
  queueMicrotask(() => clearTimeout(modal._t)); // core.js спрячет окно через 300 мс, а обложка летит дольше
  go.then(() => { if (lift === L && L.out) dropGame(); });
};
// лист тянут вниз
let y0 = null, t0 = 0;
sheet.addEventListener('touchstart', e => { y0 = phone() && !modal.scrollTop ? e.touches[0].clientY : null; t0 = e.timeStamp; pulled = 0; }, { passive: true });
sheet.addEventListener('touchmove', e => { if (y0 !== null) { pulled = Math.max(0, e.touches[0].clientY - y0); sheet.style.translate = `0 ${pulled}px`; } }, { passive: true });
for (const t of ['touchend', 'touchcancel']) sheet.addEventListener(t, e => {
  if (y0 === null) return;
  y0 = null;
  if (pulled > 110 || (pulled > 24 && pulled / (e.timeStamp - t0) > 0.5)) return closeModal(modal);
  sheet.style.translate = '';
  if (pulled) Motion.to(sheet, REST, { from: { y: pulled }, response: 0.35 });
  pulled = 0;
});
// удаление переспрашивает сама кнопка и через 4 секунды остывает
const del = $('#gDel');
let coolT = 0;
function cool() { clearTimeout(coolT); del.classList.remove('really'); setText(del, 'Удалить'); }

// мой ответ: «Хочу», «Мимо» или пусто. Сразу у себя, ответ сервера только подтвердит
function answer(el, g, v) {
  g.wants = g.wants.filter(p => p.id !== me.pid); g.skips = g.skips.filter(p => p.id !== me.pid);
  if (v) g[v + 's'].push({ id: me.pid, name: me.name, avatar: me.avatar });
  act(el, `/${g.id}/mark`, { method: 'POST', body: { mark: v, ...ident() } }).catch(refetch);
}
function setOff(el, g, off) {
  g.off = off;
  act(el, `/${g.id}`, { method: 'PATCH', body: { off, ...ident() } }).catch(refetch);
}
// «Играем в это»: окно закрывается, и обложка садится наверх страницы
function playIt(el, g) {
  const on = tonight()?.gid !== g.id, H = state.gameHistory;
  state.gameHistory = on ? [{ gid: g.id, title: g.title, by: me.name, at: Date.now() + serverOffset, pids: state.party.people.filter(p => here(p.id)) }, ...H] : H.filter(h => h !== tonight());
  act(el, `/${g.id}/play`, { method: 'POST', body: { on, ...ident() } }).catch(refetch);
  render();
  if (on) scrollTo(0, 0);
  closeModal(modal);
}
document.addEventListener('click', e => {
  $('.oops')?.remove();
  if (!e.target.closest('.add')) showFound(false);
  const b = e.target.closest('button, a'), d = b?.dataset;
  if (viewMenu.classList.contains('open') && !e.target.closest('#viewMenu')) setMenu(false); else if (b === viewBtn) setMenu(true);
  if (!b || !state) return;
  const g = byId(openId || b.closest('.card')?.dataset.id);
  if (d.sort) { ls.set('gSort', d.sort); setMenu(false); setView(() => { view.sort = d.sort; }); }
  else if (d.fmt) setView(() => { if (!view.fmt.delete(d.fmt)) view.fmt.add(d.fmt); });
  else if ('reset' in d) setView(() => view.fmt.clear());
  else if (d.fold) setView(() => { if (!folds.delete(d.fold)) folds.add(d.fold); });
  else if (d.who) toggleWho(b, d.who);
  else if ('all' in d) { everyone = true; drawCrew(); }
  else if (d.open) openGame(d.open);
  else if (b.matches('.want') && g) {
    if (g.off) { setOff(b, g, false); render(); } else { answer(b, g, mine(g) === 'want' ? '' : 'want'); later(); render(); }
  } else if (d.mark && g) { answer(b, g, mine(g) === d.mark ? '' : d.mark); render(); }
  else if (b.id === 'gPlay') playIt(b, g);
  else if (b.id === 'gOff') { setOff(b, g, !g.off); render(); closeModal(modal); }
  else if (b === del) {
    if (!del.classList.contains('really')) { del.classList.add('really'); setText(del, 'Точно удалить?'); coolT = setTimeout(cool, 4000); return; }
    cool();
    act(del, `/${openId}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' }).catch(() => {});
  } else if (b.id === 'sortBtn') openDeck();
  else if (d.d) turn(d.d);
  else if (b.id === 'pickBtn') pick(b);
  else if (b.id === 'stageX' || 'back' in d) closeStage();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || anyModalOpen()) return;
  if (viewMenu.classList.contains('open')) { setMenu(false); viewBtn.focus(); } else if (stage) closeStage();
});

// ---------- «Разобрать»: колода игр без моего ответа ----------
// Верхнюю карту тянут или отвечают кнопкой и стрелками; «Хочу» улетает к вашему лицу, «Мимо» падает в другую сторону
const deck = $('#deck'), pile = $('#dPile'), KEYS = { ArrowLeft: 'skip', ArrowRight: 'want', ArrowUp: 'later', Backspace: 'back' };
let D = null; // { ids — порядок на всю колоду, i — верхняя, log — что ответили, at — карты на экране }
const deckFacts = g => factsOf([g.genres[0] || (g.coop ? 'кооп' : ''), seats(g) && upTo(seats(g)), liked(g)]);
function openDeck() {
  // сначала то, что уже хотят другие: там ваш ответ нужнее
  const box = { some: 0, all: 0, new: 1, no: 2 }, ids = sorted(todo()).sort((a, b) => (box[boxOf(a)] ?? 1) - (box[boxOf(b)] ?? 1)).map(g => g.id);
  if (!ids.length) return;
  clearTimeout(holdT); hold = true;
  D = { ids, i: 0, log: [], at: new Map() };
  deck.classList.remove('end'); $('#dEnd')?.remove();
  pile.replaceChildren();
  setHTML($('#dMe'), face(me));
  openModal(deck); lock(true);
  // верхние карты приходят со своих мест на странице
  const from = ids.slice(0, 3).map(id => seenRect(cards.get(id)?.cov));
  drawDeck();
  [...D.at.values()].forEach((c, k) => {
    const goal = depth(k), to = pile.getBoundingClientRect();
    Motion.to(c, goal, { from: from[k] ? shift(from[k], to) : { ...goal, y: 60, o: 0 }, response: 0.6, bounce: 0.1, delay: k * 50 });
  });
}
const depth = k => ({ x: 0, y: k * pile.offsetHeight * -0.056, sx: 1 - k * 0.06, sy: 1 - k * 0.06, o: 1 }); // задние выглядывают сверху
function deckCard(id) {
  const c = mkEl('<div class="d-card"><span class="cov"></span><em></em></div>'), g = byId(id);
  c.dataset.id = id;
  fillCov(c.firstChild, g, '480px');
  return c;
}
// три верхние карты лежат стопкой, остальные ещё в колоде
function drawDeck() {
  while (D.i < D.ids.length && !byId(D.ids[D.i])) D.ids.splice(D.i, 1); // пока отвечали, игру удалили
  const ids = D.ids.slice(D.i, D.i + 3).filter(byId);
  for (const [id, c] of D.at) if (!ids.includes(id)) { D.at.delete(id); if (!c.gone) c.remove(); }
  ids.forEach((id, k) => {
    let c = D.at.get(id);
    const fresh = !c;
    if (fresh) { D.at.set(id, c = deckCard(id)); pile.prepend(c); }
    c.style.zIndex = 3 - k; c.style.setProperty('--k', k); c.inert = k > 0;
    Motion.to(c, depth(k), fresh ? { from: { ...depth(k + 1), o: 0 }, response: 0.45 } : { response: 0.45, bounce: 0.12 });
  });
  D.at = new Map(ids.map(id => [id, D.at.get(id)]));
  const g = byId(ids[0]);
  setText($('#dCount'), g ? `${D.i + 1} из ${D.ids.length}` : '');
  $('[data-d="back"]').disabled = !D.log.length;
  if (!g) { playDeck(null); return endDeck(); }
  const h = $('#dTitle');
  setText(h, noHang(g.title)); h.classList.toggle('long', g.title.length > 28);
  setText($('#dFacts'), deckFacts(g));
  if (!reduceMotion) $('#dText').animate([{ opacity: 0 }, { opacity: 1 }], 220);
  playDeck(g);
}
// трейлер верхней карты идёт за ней на весь зал; листают быстро — не качаем
function playDeck(g) {
  clearTimeout(D.play);
  for (const v of $('#dScreen').children) { v.classList.remove('on'); setTimeout(() => v.remove(), 500); }
  if (g?.trailer && !calm()) D.play = setTimeout(() => {
    const v = Object.assign(document.createElement('video'), { src: g.trailer, muted: true, loop: true, playsInline: true, autoplay: true });
    v.addEventListener('playing', () => v.classList.add('on'), { once: true });
    $('#dScreen').append(v);
  }, 500);
}
const say = (c, v, k) => { setText(c.lastChild, v === 'want' ? 'Хочу' : v === 'skip' ? 'Мимо' : 'Позже'); c.style.setProperty('--say', k); };
function turn(v) {
  if (!D || deck.classList.contains('end') && v !== 'back') return;
  if (v === 'back') return turnBack();
  const id = D.ids[D.i], g = byId(id), c = D.at.get(id);
  if (!c) return;
  const w = pile.offsetWidth, x = grab?.x || 0, y = grab?.y || 0, tilt = grab ? x / 22 : 0, face = $('#dMe').getBoundingClientRect();
  c.gone = true; c.style.translate = c.style.rotate = ''; c.style.zIndex = 9; c.classList.remove('held');
  say(c, v, 1);
  const goal = v === 'want' ? { ...shift({ left: face.left, top: face.top, width: face.width, height: face.height * 1.5 }, pile.getBoundingClientRect()), o: 0.2 }
    : v === 'skip' ? { x: -innerWidth / 2 - w, y: 160, s: 0.9 } : { y: -innerHeight, s: 0.9 };
  const lead = grab || reduceMotion ? 0 : 160; // с кнопки ответ сначала проступает на карте, потом она уходит
  if (!reduceMotion) c.animate([{ rotate: `${tilt}deg` }, { rotate: v === 'skip' ? '-22deg' : '0deg' }], { duration: 520, delay: lead, fill: 'both', easing: 'cubic-bezier(.3, 0, .4, 1)' });
  Motion.to(c, goal, { from: { x, y }, delay: lead, response: v === 'want' ? 0.55 : 0.75 }).then(() => c.remove());
  if (v === 'want' && !reduceMotion) $('#dMe').animate([{ scale: 1 }, { scale: 1.22 }, { scale: 1 }], { duration: 420, delay: lead + 330, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  D.log.push({ id, v, was: mine(g) });
  if (v !== 'later') answer(c, g, v);
  D.i++;
  setTimeout(() => D && drawDeck(), lead);
}
// вернуть прошлую: она прилетает оттуда, куда ушла
function turnBack() {
  const last = D.log.pop(), g = last && byId(last.id);
  if (!last) return;
  if (deck.classList.contains('end')) { deck.classList.remove('end'); $('#dEnd').remove(); }
  D.i--;
  if (g && last.v !== 'later') answer($('[data-d="back"]'), g, last.was);
  drawDeck();
  const c = D.at.get(last.id), w = pile.offsetWidth;
  if (c) Motion.to(c, depth(0), { from: last.v === 'want' ? { ...shift($('#dMe').getBoundingClientRect(), pile.getBoundingClientRect()), o: 0 } : last.v === 'skip' ? { x: -innerWidth / 2 - w, y: 120 } : { y: -innerHeight }, response: 0.55, bounce: 0.1 });
}
// с кем совпали больше всего: сколько игр хотите вы оба
function twin() {
  const n = new Map();
  for (const g of state.games) if (!g.off && mine(g) === 'want') for (const p of g.wants) if (p.id !== me.pid) n.set(p.id, (n.get(p.id) || 0) + 1);
  const [id, k] = [...n].sort((a, b) => b[1] - a[1])[0] || [];
  return id && { p: state.party.people.find(x => x.id === id), k };
}
function endDeck() {
  const t = twin();
  deck.classList.add('end');
  const el = mkEl(`<div id="dEnd">${t?.p ? `<span class="pair">${face(me)}${face(t.p)}</span>` : ''}<h2>${t?.p ? `Вы и ${esc(t.p.name)}` : 'Всё разобрано'}</h2><p>${t?.p ? `Больше всего совпадений: ${t.k} ${plural(t.k, 'игра', 'игры', 'игр')}` : 'Совпадения появятся, когда ответят остальные'}</p><button class="bt bt-main" data-close>К списку</button></div>`);
  pile.after(el);
  const [a, b] = el.querySelectorAll('.pair .face');
  if (a) { // двое сходятся с двух сторон
    Motion.to(a, REST, { from: { x: -140, o: 0 }, delay: 120, response: 0.6, bounce: 0.22 });
    Motion.to(b, REST, { from: { x: 140, o: 0 }, delay: 120, response: 0.6, bounce: 0.22 });
  }
  for (const [i, x] of [...el.children].filter(x => !x.matches('.pair')).entries()) Motion.to(x, REST, { from: { y: 16, o: 0 }, delay: 260 + i * 70, response: 0.45 });
  el.querySelector('button').focus({ preventScroll: true, focusVisible: false });
}
deck._beforeClose = () => {
  clearTimeout(D?.play); D = null; lock(false);
  // колода ушла — карточки расходятся по своим группам
  holdT = setTimeout(() => { hold = false; render(); }, 220);
};
deck._afterClose = () => { pile.replaceChildren(); $('#dScreen').replaceChildren(); };
let grab = null;
pile.addEventListener('pointerdown', e => {
  const c = e.target.closest('.d-card');
  if (!c || e.button || !D || c.gone || c.dataset.id !== D.ids[D.i]) return;
  grab = { c, x: 0, y: 0, x0: e.clientX, y0: e.clientY, vx: 0, t: e.timeStamp };
  c.setPointerCapture(e.pointerId); c.classList.add('held');
});
pile.addEventListener('pointermove', e => {
  if (!grab) return;
  const x = e.clientX - grab.x0, y = (e.clientY - grab.y0) * 0.5, dt = Math.max(1, e.timeStamp - grab.t);
  Object.assign(grab, { vx: 0.6 * grab.vx + 0.4 * (x - grab.x) / dt, x, y, t: e.timeStamp });
  grab.c.style.translate = `${x}px ${y}px`; grab.c.style.rotate = `${x / 22}deg`;
  say(grab.c, x < 0 ? 'skip' : 'want', Math.min(1, Math.abs(x) / 110).toFixed(2));
});
for (const t of ['pointerup', 'pointercancel']) pile.addEventListener(t, e => {
  if (!grab) return;
  const { c, x, y, vx } = grab;
  if (t === 'pointerup' && D && (Math.abs(x) > 110 || (Math.abs(vx) > 0.5 && x * vx > 0 && Math.abs(x) > 30))) turn(x < 0 ? 'skip' : 'want');
  else {
    c.style.translate = c.style.rotate = ''; c.classList.remove('held'); c.style.setProperty('--say', 0);
    if (x || y) { Motion.to(c, depth(0), { from: { x, y }, response: 0.4, bounce: 0.2 }); if (!reduceMotion) c.animate([{ rotate: `${x / 22}deg` }, { rotate: '0deg' }], { duration: 260, easing: 'ease-out' }); }
  }
  grab = null;
});
document.addEventListener('keydown', e => {
  if (!D || !KEYS[e.key] || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  if (!e.repeat) turn(KEYS[e.key]);
});

// ---------- «Выбрать за нас»: игры, которые подходят составу, вылетают по одной, в последнюю играем сегодня ----------
let ring = null;  // кольцо: Lantern или плоское Wheel; создаётся, когда понадобилось
let stage = null; // сцена открыта: { end — победившая, win — её обложка впереди }
let away = false; // серия идёт, а человек вернулся к списку
let lastSid = null, from = null; // from — где была кнопка: оттуда летит искра
const waiting = [];
// шанс выжить, как у фильма с голосами (server.js gameWeight): +25 % за каждое «Хочу» тех, кто играет, до rules.cap; место на кольце ему обратно (elimWeights)
const gWeight = g => 1 + 0.25 * Math.min(state.rules?.cap || 4, g.wants.filter(p => state.gameSeries.party.includes(p.id)).length);
// на кольце та же картинка, что на карточке (на плотном экране это двойной размер): готовую отдаём сразу, второй раз не качаем
function ringPic(g) {
  const img = cards.get(g.id)?.cov.querySelector('img'), u = img?.currentSrc || pimg(picOf(g));
  if (img?.classList.contains('ok') && !ring.images.get(u)?.ok) { img.ok = true; ring.images.set(u, img); }
  return u;
}
const ringItem = (g, weight) => ({ id: g.id, title: g.title, poster: ringPic(g), weight, color: '' });
const alive = () => state.gameSeries.ids.filter(id => !state.gameSeries.out.includes(id)).map(byId).filter(Boolean);
const elapsed = sp => Date.now() + serverOffset - sp.startedAt;
const settled = () => new Promise(ok => { if (ring?.anim) waiting.push(ok); else ok(); });

function makeRing() {
  if (ring) return;
  const flat = !Lantern.ok();
  html.classList.toggle('flat', flat);
  ring = new (flat ? Wheel : Lantern)($('#wheel'), { onCurrent: showCurrent });
}
$('#pickBtn').addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') makeRing(); }); // мышь подъехала — собираем сцену заранее; палец не ждёт
// кольцо стоит там же, где в комнате (scene.js placeScene)
function placeStage() {
  if (!stage?.ready) return;
  const W = innerWidth, H = innerHeight, slim = W < 768;
  ring.layout?.({ cx: W / 2, width: slim ? W * 1.9 : Math.min(W * 0.92, H * 1.75), bottom: H - (slim ? 24 + 56 + 16 + 32 + 8 + 62 + 16 : 24 + 64 + 24 + 32 + 8 + Math.min(64, Math.max(44, W * 0.023)) * 1.1 + 24), frontHeight: Math.max(180, Math.min(460, H * 0.36)), top: slim ? 100 : Math.max(84, H * 0.1) });
  if (stage.win) placeWin();
}
addEventListener('resize', placeStage);

// кнопка сжимается в искру сразу, не дожидаясь сервера; отказал — разжимается обратно
async function pick(b) {
  if (state.gameSeries) { away = false; syncStage(); return; }
  const r = b.getBoundingClientRect();
  from = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  b.disabled = true; b.classList.add('press');
  const pull = reduceMotion ? null : b.animate([{ transform: 'none' }, { transform: `scale(${22 / r.width}, ${22 / r.height})` }], { duration: 230, easing: 'cubic-bezier(.5, 0, .75, .4)', fill: 'forwards' });
  try { await act(b, '/spin', { method: 'POST', body: ident() }); await new Promise(ok => setTimeout(ok, 600)); pull?.cancel(); } catch { from = null; pull?.reverse(); }
  b.disabled = false; b.classList.remove('press');
}

function syncStage() {
  const S = state.gameSeries, btn = $('#pickBtn');
  if (!S) away = false;
  setText(btn, away ? `Осталось ${alive().length} из ${S.ids.length}` : 'Выбрать за нас');
  btn.classList.toggle('live', away);
  if (!S) { if (stage && !stage.end) closeStage(); return; }
  if (!stage && !away) openStage();
  if (!stage?.ready) return;
  if (stage.end) again();
  setHTML($('#left'), `Осталось <b>${alive().length}</b> из ${S.ids.length}`);
  if (state.gameSpin) { if (state.gameSpin.sid !== lastSid) play(state.gameSpin); return; }
  if (ring.anim) return;
  const list = alive(), sum = list.reduce((a, g) => a + 1 / gWeight(g), 0);
  ring.setItems(list.map(g => ringItem(g, 100 / gWeight(g) / sum)));
  const { ids, out } = state.gameSeries, k = ids.indexOf(out.at(-1)); // вылетела — к метке подъезжает следующая по кругу
  ring.front?.(k < 0 ? null : [...ids.slice(k), ...ids.slice(0, k)].find(id => !out.includes(id)));
  ring.setAngle(state.gameAngle);
}
// начали новый выбор, пока здесь смотрели на победившую: она гаснет, и кольцо собирается заново в той же сцене, как в комнате
function again() {
  const w = stage.win;
  stage = { end: null, win: null, ready: true }; // отложенное для прошлой сцены (finish) до новой не доберётся
  $('#stage').classList.remove('won', 'end'); html.classList.remove('won'); $('#winRow').innerHTML = '';
  setHTML($('#curMeta'), ''); name('\u00a0');
  if (w) Motion.to(w, { s: 0.94, o: 0 }, { response: 0.35 }).then(() => w.remove());
  ring.hide?.(null); ring.light?.('spin');
}
// первый прокрут у всех начинается чуть позже и кончается вовремя: за это время обложки сходят в кольцо
const leadOf = sp => (sp.left === sp.total ? Math.min(1400, sp.duration * 450) : 0);

function openStage() {
  const sp = state.gameSpin, fresh = sp && sp.left === sp.total && elapsed(sp) < 700, S = stage = { end: null, win: null, ready: false };
  lastSid = null;
  if (openId) { closeModal(modal); dropGame(); }
  if (D) closeModal(deck);
  if (hold) { clearTimeout(holdT); hold = false; layGroups(false); }
  setMenu(false); showFound(false); document.activeElement?.blur();
  lock(true);
  $('#stage').hidden = false; $('#stage').classList.remove('won', 'end'); html.classList.remove('won'); $('#winRow').innerHTML = '';
  $('#page').inert = true;
  setFast(true);
  // что видно на экране, полетит; остальное гаснет. Гаснуть начинаем до сборки сцены: первая сборка занимает видеокарту на десятые доли секунды
  const fly = fresh && !reduceMotion && Lantern.ok() ? alive().map(g => cards.get(g.id)).filter(c => c && seenRect(c.cov)) : [];
  fly.forEach(c => { takeOff(c); c.style.setProperty('--dim', 0); });
  html.classList.add('staged');
  requestAnimationFrame(() => requestAnimationFrame(() => { if (stage === S && state.gameSeries) setStage(S, fly, fresh); }));
}
function setStage(S, fly, fresh) {
  const sp = state.gameSpin, start = from;
  from = null;
  makeRing();
  // сборка затянулась или вкладка спала: кольцо вот-вот тронется, лететь уже некуда
  if (fresh && elapsed(sp) > leadOf(sp) - 500) { fresh = false; fly.forEach(putBack); fly = []; }
  S.ready = true;
  placeStage();
  if (sp) play(sp); else { ring.setItems(alive().map(g => ringItem(g, 1 / gWeight(g))), { snap: true }); ring.setAngle(state.gameAngle); setFast(false); }
  setHTML($('#left'), `Осталось <b>${alive().length}</b> из ${state.gameSeries.ids.length}`);
  if (!ring.rect) { html.classList.add('lit'); return; }
  // лампа тлеет, кольцо стоит пустым; потом она разгорается, и обложки сходят в её свет
  ring.hide(fly.map(c => c.dataset.id));
  ring.seen = null; // забыть прежний угол: иначе кольцо доворачивалось бы, пока обложки летят на его места
  ring.light('ember'); ring.pose(null); ring.settle();
  // чья обложка ещё не пришла, сразу стоит карточкой с названием, как на странице
  for (const it of ring.items) if (!ring.images.get(it.poster)?.ok) ring.look(it).born = -1e4;
  if (fresh) for (const it of ring.items) if (!fly.some(c => c.dataset.id === it.id)) ring.look(it).sink.snap(1); // кого на экране не было, вырастают из подноса
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (stage !== S) return;
    html.classList.add('lit');
    ring.light('spin');
    if (start && !reduceMotion) ring.spark(start.x, start.y);
    const wait = new Set(fly);
    fly.map(c => ({ c, r: ring.rect(c.dataset.id), at: c.cov.getBoundingClientRect() })).forEach(({ c, r, at }, i) => {
      if (!r) return;
      c.style.zIndex = Math.round(r.top + r.height); // ближние к зрителю — поверх дальних
      c.style.setProperty('--dim', 0.18);
      Motion.to(c.cov, shift(r, at), { response: 0.5, delay: Math.min(240, i * 22) }).then(() => {
        wait.delete(c);
        if (stage !== S) return;
        ring.hide([...wait].map(x => x.dataset.id));
        requestAnimationFrame(() => requestAnimationFrame(() => putBack(c)));
      });
    });
  }));
}
// карточка снимается с сетки и летит. Чья обложка ещё не пришла, летит названием на цвете, хотя бы картинка и догнала её по дороге: на кольце она стоит так же
function takeOff(c) { c.classList.add('fly', 'up'); c.classList.toggle('bare', !c.cov.querySelector('img.ok')); }
// села на кольцо: гаснет поверх нарисованной и, невидимая, встаёт обратно в сетку
function putBack(c) {
  c.classList.remove('fly');
  setTimeout(() => {
    if (c.classList.contains('fly')) return;
    c.firstChild.getAnimations().forEach(a => a.finish()); // за краем экрана браузер держит затухание на паузе: обложка мелькнула бы на своём месте в сетке
    c.classList.remove('up', 'bare'); c.style.zIndex = ''; Motion.to(c.cov, REST, { from: REST });
  }, 240);
}

function play(sp) {
  lastSid = sp.sid;
  const lead = leadOf(sp), t = elapsed(sp), live = t < sp.duration * 1000;
  ring.setItems(sp.snapshot.filter(s => byId(s.id)).map(s => ringItem(byId(s.id), s.weight)), { snap: true });
  ring.spin({ ...sp, duration: sp.duration - lead / 1000 }, state.gameAngle, t - lead, () => {
    state.gameAngle = Wheel.endAngle(sp); // итог сервера придёт чуть позже: до него кольцо не должно отпрыгнуть
    if (live) ring.land();
    setFast(false);
    showCurrent(ring.items[ring.currentIndex()]);
    waiting.splice(0).forEach(ok => ok());
  });
  if (ring.anim) setFast(true);
}
const setFast = on => $('#now').classList.toggle('fast', on);
function name(text, out = false) {
  const h = $('#cur');
  h.classList.toggle('out', out); h.classList.toggle('long', text.length > (phone() ? 40 : 34));
  if (h.textContent === text) return;
  h.textContent = text;
  if (!reduceMotion) h.animate([{ opacity: 0.3 }, { opacity: 1 }], 160);
}
// на быстром ходу название просто меняется вслед за меткой, меньше трёх в секунду — уже с проявлением
function showCurrent(it) {
  if (!stage || stage.end || !it) return;
  const run = ring.anim;
  if (run && (performance.now() < run.start + run.dur * 0.2 || ring.speed * ring.items.length >= 3)) { setFast(true); if (!stage.out && performance.now() - (ring.saidAt || 0) > 55) { ring.saidAt = performance.now(); setText($('#cur'), it.title); } return; } // название идёт вслед за меткой
  setFast(false);
  if (!stage.out) name(it.title);
}

const setRect = (el, r) => Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
// обложка страницей вместо нарисованной: сразу та же картинка, что на кольце, поверх неё проявляется крупная
function bigPic(g, r) {
  const el = mkEl('<div class="cov big"></div>'), u = picOf(g), was = ring.images.get(ringPic(g));
  fillCov(el, was?.ok ? { title: g.title } : g, '480px');
  if (was?.ok) {
    el.append(Object.assign(new Image(), { decoding: 'sync', className: 'ok', src: was.currentSrc }));
    if (bigOf(u)) el.append(mkEl(`<img alt="" src="${esc(pimg(bigOf(u)))}">`));
  }
  setRect(el, r);
  return el;
}
// где игра на экране; на плоском колесе — его середина
function ringRect(id) {
  const r = ring.rect?.(id);
  if (r) return Math.abs(r.width * 1.5 / r.height - 1) < 0.08 ? r : ring.rect(id, true);
  const b = $('#wheel').getBoundingClientRect(), w = b.width * 0.16;
  return { left: b.left + b.width / 2 - w / 2, top: b.top + b.height * 0.24 - w * 0.75, width: w, height: w * 1.5 };
}
// вылетела: обложка встаёт к метке, темнеет и уходит в пол (как выбывший фильм в комнате)
async function hit(g, sid) {
  await settled();
  if (!stage?.ready || lastSid !== sid || !ring.items.some(i => i.id === g.id)) return;
  stage.out = true; setFast(false); name(g.title, true);
  setTimeout(() => { if (stage) { stage.out = false; showCurrent(ring.items[ring.currentIndex()]); } }, 1050);
  if (!ring.rect || reduceMotion) return;
  const at = ringRect(g.id), r = ring.rect(g.id, true), floor = mkEl('<div class="floor"></div>'), el = bigPic(g, r);
  floor.style.height = `${r.top + r.height}px`; floor.append(el); body.append(floor);
  ring.hide(g.id);
  Motion.to(el, REST, { from: shift(at, r), response: 0.5 });
  setTimeout(() => {
    el.classList.add('dim');
    Motion.to(el, { y: r.height * 1.2 }, { response: 0.8 }).then(() => { floor.remove(); if (ring.hidden?.has(g.id)) ring.hide(null); });
  }, 360);
}
async function finish(g) {
  if (!stage?.ready) { away = false; toast(`Играем в «${g.title}»`); return; }
  const S = stage;
  S.end = g;
  $('#stage').classList.add('end');
  await settled();
  // под меткой стоит вылетевшая: она уходит, и кольцо подводит победившую
  setTimeout(() => {
    if (stage !== S) return;
    if (ring.rect) ring.turnTo(g.id); else ring.setItems([ringItem(g, 1)]);
  }, 500);
  setTimeout(() => { if (stage === S) openWin(g); }, ring.rect ? 1500 : 1100);
}
function winSpot() {
  const slim = phone(), top = slim ? 24 : 40, floor = $('.under').getBoundingClientRect().top - (slim ? 20 : 32);
  const h = Math.min(floor - top, innerHeight * 0.64, (innerWidth - 48) * 1.5), w = h / 1.5;
  return { left: (innerWidth - w) / 2, top: floor - h, width: w, height: h };
}
function placeWin() {
  const r = winSpot();
  setRect(stage.win, r);
  ring.light?.('winner', { x: r.left + r.width / 2, bottom: r.top + r.height, width: r.width });
  return r;
}
// победившая выходит вперёд; когда сцену закроют, она сядет наверх страницы, в «Сегодня играем»
function openWin(g) {
  const h = $('#cur'), size = () => parseFloat(getComputedStyle(h).fontSize), move = { response: 0.62, bounce: 0.1 };
  setFast(false); name(g.title);
  const at = ringRect(g.id), t0 = h.getBoundingClientRect(), s0 = size();
  $('#stage').classList.add('won'); html.classList.add('won');
  const { more, show } = crowd(tonight()?.pids || [], 7);
  setHTML($('#curMeta'), `<b class="st">Сегодня играем</b>${show.length > 1 ? `<span class="faces">${more}${show.map(face).join('')}</span>` : ''}`);
  $('#winRow').innerHTML = `<button class="bt bt-main" data-back>К списку</button>${g.url ? `<a class="bt" href="${esc(g.url)}" target="_blank" rel="noopener">${g.appid ? 'Steam' : 'PCGamingWiki'}</a>` : ''}`;
  stage.win = bigPic(g, at); body.append(stage.win);
  const to = placeWin(), t1 = h.getBoundingClientRect();
  ring.hide?.(g.id);
  Motion.to(stage.win, REST, { from: shift(at, to), ...move });
  Motion.to(h, REST, { from: { ...shift(t0, t1), s: s0 / size() }, ...move });
  Motion.to($('#curMeta'), REST, { from: { s: 0.8, o: 0 }, delay: 300, response: 0.4, bounce: 0.15 });
  Motion.to($('#winRow'), REST, { from: { y: 12, o: 0 }, delay: 420 });
  $('#winRow [data-back]').focus({ preventScroll: true, focusVisible: false });
}
// обратно к списку: что стоит на кольце или вышло вперёд, возвращается на свои места в сетке
function closeStage() {
  const S = stage, g = S.end && byId(S.end.id), back = [];
  if (state.gameSeries) away = true;
  if (S.ready && ring.rect && !S.end && !reduceMotion) for (const it of ring.items) { const r = !it.dying && ring.rect(it.id); if (r) back.push([it.id, r]); }
  stage = null; hold = false;
  render(false);
  $$('.floor').forEach(el => el.remove());
  const c = g && cards.get(g.id);
  const spot = c?.cov.getBoundingClientRect();
  if (c && !(spot.top >= 0 && spot.bottom < innerHeight - (phone() ? 88 : 0))) c.scrollIntoView({ block: 'center' });
  html.classList.remove('staged', 'lit', 'won');
  lock(false);
  $('#page').inert = false;
  $('#stage').hidden = true;
  setHTML($('#curMeta'), ''); name('\u00a0');
  if (S.win) {
    const w = S.win, at = c?.cov.getBoundingClientRect();
    if (at) {
      c.cov.style.visibility = 'hidden';
      Motion.to(w, shift(at, { left: w.offsetLeft, top: w.offsetTop, width: w.offsetWidth, height: w.offsetHeight }), { response: 0.55 }).then(() => { c.cov.style.visibility = ''; requestAnimationFrame(() => w.remove()); });
    } else w.remove();
  }
  for (const [id, r] of back) {
    const k = cards.get(id), at = k && seenRect(k.cov);
    if (!at) continue;
    k.style.setProperty('--dim', 0.18); takeOff(k); void k.offsetWidth;
    k.style.setProperty('--dim', 0); // светлеет по дороге
    Motion.to(k.cov, REST, { from: shift(r, at), response: 0.55 }).then(() => putBack(k));
  }
  if (ring) ring.anim = null;
  if (back.length) ring.hide(back.map(([id]) => id)); // кольцо гаснет уже без тех, кто улетел
  setTimeout(() => { if (!stage && ring) { ring.hide?.(null); ring.setItems([], { snap: true }); } }, 450); // в спрятанной сцене рисовать нечего
  (c?.querySelector('.tile') || $('#pickBtn')).focus({ preventScroll: true, focusVisible: false });
}

// ---------- подключение ----------
function fail(text, final) {
  body.classList.toggle('zero', Boolean(final));
  if (final) setText($('h1'), text);
  setHTML($('#none'), final ? '<a class="bt" href="/">На главную</a>' : `<p>${esc(text)}</p>`);
  $('#none').hidden = false;
  body.classList.add('on');
}
function connect() {
  const es = new EventSource(`/api/rooms/${roomId}/events?name=${encodeURIComponent(me.name)}&cid=${me.cid}`);
  const line = on => setHTML($('#me'), `${on ? '' : '<span class="off">Нет связи</span>'}${face(me)}`);
  line(true);
  es.onopen = () => line(true);
  es.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.now) serverOffset = msg.now - Date.now();
    if (msg.type === 'state') { const first = !state; state = msg.state; render(!first); }
    if (msg.type === 'presence' && state) { state.party = msg.party; render(); }
    if (msg.type === 'gameOut' && msg.game && stage) hit(msg.game, lastSid);
    if (msg.type === 'gameResult' && msg.game) finish(msg.game);
    if (msg.type === 'deleted') { es.close(); messageModal('<h2>Комнату удалили</h2><a class="bt bt-main" href="/">На главную</a>'); }
  };
  es.onerror = async () => {
    line(false);
    if (!state) { // комнаты нет или нет связи
      const gone = await api(`/rooms/${roomId}`).then(() => '', e => (e instanceof TypeError ? '' : e.message));
      if (gone) { es.close(); line(true); return fail(gone, true); }
      fail('Нет связи с сервером. Пробуем снова');
    }
    if (es.readyState === EventSource.CLOSED) setTimeout(connect, 2000);
  };
}
accountReady.then(() => {
  const u = account.user;
  if (u) Object.assign(me, { name: u.name, pid: 'd' + u.id, avatar: u.avatar || '' }); else me.pid = 'g' + me.cid;
  connect();
});
Season($('#snow'), () => ring).on(newYear());

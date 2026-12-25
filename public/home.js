'use strict';
// Главная: создать комнату, вернуться в свою, войти через Discord. Кольцо (lantern.js) одно на всю страницу, прокрутка ведёт камеру, фильмы и свет
const root = document.documentElement, form = $('#createForm'), field = $('#roomName'), recent = $('#recent'), chip = $('#chip');
const heroSec = $('#hero'), act = $('#act'), more = $('#more'), endSec = $('#end');
const flat = !Lantern.ok(), still = flat || reduceMotion || Lantern.kind() === 'cpu', slim = () => innerWidth < 768;
const beside = () => innerHeight < 480 && innerWidth > innerHeight; // телефон боком: слова слева, кольцо справа (home.css)
root.classList.toggle('still', still);
const wheel = new (flat ? Wheel : Lantern)($('#ring'), {});
if (!still) Season($('#snow'), wheel, { seat: () => form.querySelector('button') }).on(newYear());
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const face = (name, img) => (img ? `<img class="ava" src="${esc(pimg(img))}" alt="">` : `<span class="ava" style="background:hsl(${hue(name)} 55% 42%)">${initial(name)}</span>`);
const who = f => `${face(f.by, f.ava)}${esc(f.by)}`;

// ---------- афиши (home-posters.js): грузятся, только когда понадобились, — у кого есть своя комната, тому на кольце они не нужны.
// Ждут шрифт не дольше полутора секунд и рисуются по одной, чтобы не занимать страницу ----------
const pause = ms => new Promise(ok => setTimeout(ok, ms)), fonts = $('#fonts'), glide = { duration: 320, easing: 'cubic-bezier(.23, 1, .32, 1)' };
const typed = Promise.race([pause(1500), new Promise(ok => { if (fonts.media === 'all') ok(); else fonts.addEventListener('load', ok); }).then(() => document.fonts.load('800 40px "Wix Madefor Display"', 'Аа№7'))]);
let queue;
const studio = () => queue ||= new Promise(ok => document.head.append(Object.assign(document.createElement('script'), { src: '/home-posters.js', onload: ok }))).then(() => typed);
const drawn = {};
const poster = title => drawn[title] ||= queue = studio().then(() => pause(0)).then(() => new Promise(ok => {
  const cv = document.createElement('canvas'); AFFICHE.find(a => a.title === title).draw(cv, devicePixelRatio > 1.25 ? 640 : 480);
  cv.toBlob(b => ok(URL.createObjectURL(b)), 'image/jpeg', 0.92);
}));
let art; // кольцо того, у кого ещё нет своих фильмов
const invent = async () => art ||= await studio().then(() => Promise.all(AFFICHE.map(async (a, i) => ({ title: a.title, by: ['Глеб', 'Аня', 'Тоха', 'Лена', 'Марк'][i % 5], poster: await poster(a.title) }))));

// ---------- фильмы на кольце: часть стоит сразу, остальные приносят друзья по ходу прокрутки ----------
// место на кольце — это номер, а не фильм: у другой комнаты на том же месте постер просто сменяется другим
let films = [], late = [], step, winner;
function stand(n) { // принесли n: последний поднимается под меткой
  wheel.setItems(films.flatMap((f, id) => { const k = late.indexOf(id); return k < n ? { ...f, id, weight: 1 } : []; }));
  step = n; wheel.turnTo?.(n ? late[n - 1] : 0);
}
function fill(list) {
  const add = still ? 0 : Math.round(list.length / 5), yes = list.findIndex(f => f.title === 'Дело о двух тенях');
  films = list; late = Array.from({ length: add }, (_, i) => Math.floor((i + 0.6) * list.length / add)); step = 0;
  winner = yes < 0 ? Math.floor(list.length * 0.63) : yes;
  setText($('#oneTitle'), noHang(list[winner].title)); setHTML($('#oneBy'), who(list[winner])); stand(0); scene();
  if (!still) return root.classList.add('set');
  // без движения кольцо появляется уже собранным, а планы показывают постеры обычными картинками
  const pic = f => (f.poster ? `<img src="${esc(f.poster)}" alt="">` : '');
  setHTML($('#picsAll'), list.slice(1, 6).map(pic).join('')); setHTML($('#picsOne'), pic(list[winner]));
  if (flat) wheel.setAngle(-0.5 / list.length);
  setTimeout(() => { wheel.settle?.(); root.classList.add('set'); }, 700);
}

// ---------- прокрутка: опоры камеры, фильмы и свет между ними ----------
let keys, wasLow = false, aim = null, x = 0, raf = 0, told, dock = 0, lit;
function measure() {
  const W = innerWidth, H = innerHeight, S = slim(), R = beside(), cx = W * (R ? 0.73 : 0.5), wide = S ? W * 1.9 : Math.min(W * 0.94, H * 1.75);
  // над текстом (телефон и последний экран) или под ним (первый экран на компьютере)
  const over = (sec, tall) => { const kid = [...sec.children].find(e => e.offsetHeight), bottom = H - sec.offsetHeight + kid.offsetTop - sec.offsetTop - 28; return { cx, width: wide, bottom, top: S ? 72 : H * 0.09, frontHeight: S ? (bottom - 150) / 0.6 : tall }; };
  const end = [...heroSec.children].findLast(e => e.offsetHeight), low = end.offsetTop + end.offsetHeight;
  const first = R ? { cx, width: W * 0.54, bottom: H - 24, top: 64, frontHeight: H * 0.42 } : S ? over(heroSec) : { cx, width: Math.min(W * 0.92, H * 1.45), bottom: H - 28, top: Math.max(low + 56, H * 0.445), frontHeight: Math.min(H * 0.66, (H - low - 140) / 0.6) };
  if (flat) { const d = R ? Math.min(W * 0.5, H - 84) : S ? Math.min(W - 32, first.bottom - 72) : Math.min(W * 0.8, 1000), top = R ? 68 : S ? 72 : first.top; $('#ring').style.cssText = `width:${d}px;height:${d}px;left:${cx - d / 2}px;top:${top}px;clip-path:inset(0 0 ${Math.max(0, top + d - H)}px)`; }
  else if (still) wheel.layout(first);
  if (still) return;
  const tall = clamp(H * 0.36, 180, 460), plan = { cx, width: wide, bottom: $('#capFilms').offsetTop - 28, top: S ? 72 : H * 0.09, frontHeight: S ? H * 0.4 : tall };
  keys = R ? [first, first, first] : [first, plan, over(endSec, tall)];
  scene();
}
// Lantern подбирает камеру под место, но посередине пути между опорами передний постер выходил меньше соседей: смешиваем две готовые позы
function camera(A, B, k) {
  const n = wheel.alive, mix = (a, b) => Object.fromEntries(Object.keys(a).map(q => [q, a[q] + (b[q] - a[q]) * k])), pose = p => { wheel.layout(p); return { ...wheel.fit(n) }; };
  const cam = mix(pose(A), pose(B)); wheel.layout(mix(A, B)); wheel.home0 = cam; wheel.fitN = n;
}
function scene() {
  if (root.classList.contains('leave')) return;
  // форма одна на два места: набранное название не теряется
  const y = scrollY, H = innerHeight, slot = (y > act.offsetTop + act.offsetHeight / 2 ? endSec : heroSec).querySelector('.slot');
  if (form.parentNode !== slot) slot.append(form);
  if (still || !keys) return;
  // первый экран → планы камера едет; победитель уходит вверх вместе со страницей, последнее кольцо приходит вместе со своим экраном
  const [first, plan, last] = keys, gone = more.offsetTop - H, low = y > gone + H * 0.88, by = low ? endSec.offsetTop - y : Math.min(0, gone - y);
  const to = low ? last : plan, at = { ...to, bottom: to.bottom + by, top: to.top + by };
  camera(low ? at : first, at, clamp(y / act.offsetTop, 0, 1));
  if (low !== wasLow) { wasLow = low; wheel.pose(null); for (const s of [...Object.values(wheel.c), wheel.high]) s.snap(); } // в темноте, пока победителя уже не видно
  if (by) wheel.c.bottom.snap(at.bottom);
  heroSec.style.opacity = slim() ? 1 - smooth(0, 0.2, y / H) : ''; // на телефоне слова уходят вверх сквозь кольцо
  if (!films.length) return;
  const u = (y - act.offsetTop) / H, q = clamp((u - 1.25) / 1.35, 0, 1); // сколько экранов прошло с начала планов; какая часть прокрута
  const n = Math.round(clamp((u + 0.1) / 1.1, 0, 1) * late.length); if (n !== step) stand(n);
  clearTimeout(dock);
  if (u > 1.25 && u < 3.6) {
    const N = films.length, from = -(late.at(-1) + 0.5) / N, to = -(winner + 0.5) / N, free = aim == null;
    aim = from + (3 + (to - from) % 1) * (q < 0.3 ? q * q / 0.3 : 1 - (1 - q) ** 2 / 0.7); // разгон и торможение — параболы, на стыке скорость общая
    if (free) x = wheel.seen + Math.round(aim - wheel.seen);
    dock = setTimeout(() => { aim = null; if (q < 1) wheel.hold(null); else wheel.turnTo(winner); }, 200); // остановились — кольцо встаёт на ближайший фильм
  } else if (aim != null || (u >= 3.6 && wheel.pick !== winner)) { aim = null; wheel.turnTo(u > 3 ? winner : late.at(-1)); } // и если сюда попали прыжком, минуя прокрут
  wheel.z = smooth(0.55, 1, q); // наезд на последних фильмах
  const mode = y > endSec.offsetTop - H * 0.6 ? 'rest' : low ? 'dim' : q >= 1 ? 'winner' : q > 0.82 ? 'focus' : u > 1.15 ? 'spin' : 'rest';
  if (mode !== lit) wheel.light(lit = mode);
  for (const [id, from, to] of [['capFilms', -0.12, 1.12], ['capSpin', 1.18, 2.45], ['capOne', 2.6, 9]]) document.getElementById(id).classList.toggle('on', u > from && u < to);
  told = step > 0 && u > 0 && u < 1.12;
  raf ||= requestAnimationFrame(loop);
}
function loop() { // кольцо догоняет прокрутку, лицо держится за свой постер; всё встало — кадров нет
  raf = 0;
  if (aim != null) wheel.hold(x += (aim - x) * 0.22);
  const id = late[step - 1], here = told && wheel.curId === id; vis(chip, here);
  if (here) { const r = wheel.rect(id); setHTML(chip, who(films[id])); chip.style.transform = `translate(${r.left + r.width / 2}px, ${r.top - 48}px) translateX(-50%)`; }
  if (aim != null || wheel.raf) raf = requestAnimationFrame(loop);
}

// ---------- недавние комнаты ----------
const rooms = () => ls.get('rooms', []).filter(r => !lost.has(r.id)).slice(0, 9), lost = new Set(); // комнаты нет на сервере: не показываем, из браузера не стираем
const seen = {};
const look = id => seen[id] ||= api('/rooms/' + id).then(s => {
  const gone = new Set([...s.eliminated, ...s.history.map(h => h.film.id)]), votes = s.films.flatMap(f => f.votes || []);
  const people = new Map(s.films.map(f => [f.addedBy || 'Гость', votes.find(v => v.name === f.addedBy)?.avatar]));
  return { people: [...people], films: s.films.filter(f => !gone.has(f.id)).slice(0, 24).map(f => ({ title: f.title, poster: pimg(f.poster), by: f.addedBy || 'Гость', ava: people.get(f.addedBy) })) };
}, e => ({ films: [], people: [], none: /не найдена/.test(e.message) }));
const own = async id => { const { films: list } = await look(id); return list.length > 4 ? list : invent(); }; // в пустой комнате показывать нечего: афиши
// ряд комнат сменился: оставшиеся съезжаются на новые места
function shift(change) {
  const all = () => $$('.rooms > *').map(e => [e, e.getBoundingClientRect()]), was = Object.fromEntries(all().map(([e, r]) => [e.dataset.key, r])); change();
  if (!reduceMotion) for (const [e, b] of all()) { const a = was[e.dataset.key]; if (a?.width && b.width) e.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, {}], glide); }
  measure();
}
async function renderRecent() {
  const [r, ...rest] = rooms(), few = slim() || beside() ? 1 : 3, more = rest.length > few + 1;
  const cross = o => `<button class="x" data-forget="${esc(o.id)}" aria-label="Убрать из списка: ${esc(o.name)}">${ICON.x}</button>`;
  root.classList.toggle('back', Boolean(r)); if (!r) root.classList.remove('making');
  shift(() => {
    recent.innerHTML = r ? `<h1${r.name.length > 20 ? ' class="long"' : ''}>${esc(noHang(r.name))}</h1><p class="meta"><span class="when">${timeAgo(r.at)}</span></p>
    <div class="enter"><a class="bt bt-main" href="/r/${esc(r.id)}" aria-label="Открыть комнату ${esc(r.name)}">Открыть</a>${cross(r)}</div>
    <div class="rooms">${rest.map((o, i) => `<div class="room" data-key="${esc(o.id)}"${more && i >= few ? ' hidden' : ''}><a href="/r/${esc(o.id)}"><b>${esc(o.name)}</b><span>${timeAgo(o.at).split(',')[0]}</span></a>${cross(o)}</div>`).join('')}
    ${more ? `<button class="bt" id="allRooms" data-key="all">Ещё ${rest.length - few}</button>` : ''}<button class="bt" id="newRoom" data-key="new">Новая комната</button></div>` : '';
  });
  if (!r) return fill(await invent());
  const { people, none } = await look(r.id);
  if (none) { lost.add(r.id); return renderRecent(); }
  const list = await own(r.id); if (rooms()[0]?.id !== r.id) return; // пока грузили, комнату убрали из списка
  if (people.length) recent.querySelector('.meta').insertAdjacentHTML('afterbegin', `<span class="faces">${people.slice(0, 5).map(p => face(...p)).join('')}${people.length > 5 ? `<span class="ava">+${people.length - 5}</span>` : ''}</span>`);
  fill(list);
}
recent.addEventListener('click', e => {
  const a = e.target.closest('a, button'); if (!a) return;
  if (a.href) { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); leave(a.href, dusk(a)); } } else if (a.id === 'newRoom') making(a);
  else if (a.id === 'allRooms') { const rest = $$('.room[hidden]'); shift(() => { a.hidden = true; for (const r of rest) { r.hidden = false; r.classList.add('fx'); } }); rest[0].firstChild.focus({ preventScroll: true }); }
  else {
    const pill = a.closest('.room'); ls.set('rooms', ls.get('rooms', []).filter(r => r.id !== a.dataset.forget));
    if (pill) { shift(() => pill.remove()); show(rooms()[0].id); } else renderRecent();
  }
});
// навели на другую комнату — на кольце её фильмы, увели — снова прежние. Сначала грузим постеры, потом меняем все сразу
let peek = 0;
function show(id) {
  if (still) return;
  clearTimeout(peek); peek = setTimeout(async () => {
    const my = peek, list = await own(id); if (list === films) return;
    await Promise.race([pause(2000), Promise.allSettled(list.map(f => f.poster && (wheel.loadImage(f.poster), wheel.images.get(f.poster).decode())))]);
    if (my === peek && scrollY < innerHeight / 2) fill(list);
  }, 160);
}
for (const ev of ['pointerover', 'focusin', 'pointerout', 'focusout']) recent.addEventListener(ev, e => {
  const r = e.target.closest('.room'); if (r && e.pointerType !== 'touch') show(/over|in$/.test(ev) ? r.dataset.key : rooms()[0].id);
});

// ---------- новая комната ----------
const err = form.querySelector('.err');
function making(b) { // поле вырастает из кнопки
  const f = b.getBoundingClientRect(); root.classList.add('making'); measure(); field.focus({ preventScroll: true }); show(rooms()[0].id);
  const row = field.parentNode, t = row.getBoundingClientRect(), sx = (t.width - f.width) / 2, sy = (t.height - f.height) / 2;
  row.animate(reduceMotion ? [{ opacity: 0 }, {}] : [{ transform: `translate(${f.left - t.left - sx}px, ${f.top - t.top - sy}px)`, clipPath: `inset(${sy}px ${sx}px round 28px)`, opacity: 0.4 }, { transform: 'none', clipPath: 'inset(0 round 28px)', opacity: 1 }], glide);
  for (const e of row.children) e.animate([{ opacity: 0 }, { opacity: 0 }, {}], glide);
}
function unmake() { if (!field.value && root.classList.contains('making') && !form.classList.contains('sent')) { root.classList.remove('making'); err.textContent = ''; measure(); } }
form.addEventListener('focusout', e => { if (!form.contains(e.relatedTarget)) unmake(); });
field.addEventListener('keydown', e => { if (e.key === 'Escape') { field.value = ''; unmake(); $('#newRoom')?.focus(); } });
field.addEventListener('input', () => { err.textContent = ''; });
form.addEventListener('submit', async e => {
  e.preventDefault(); if (form.classList.contains('sent')) return;
  form.classList.add('sent'); err.textContent = '';
  const t = dusk(form.querySelector('button'));
  try {
    let cid = ls.get('cid', '');
    if (!cid) { cid = Math.random().toString(36).slice(2, 12); ls.set('cid', cid); }
    const { id } = await api('/rooms', { method: 'POST', body: { name: field.value, cid } });
    leave('/r/' + id, t, true);
  } catch (er) { // свет возвращается, набранное остаётся
    form.classList.remove('sent'); err.textContent = er instanceof TypeError ? 'Нет связи с сервером. Попробуйте ещё раз.' : er.message;
    wheel.light?.('rest'); measure();
  }
});

// ---------- уходим в комнату: искра из кнопки зажигает лампу, зал гаснет, кольцо встаёт как в комнате ----------
function dusk(el) {
  const r = el.getBoundingClientRect(); wheel.spark?.(r.left + r.width / 2, r.top + r.height / 2); wheel.light?.('spin');
  return performance.now();
}
function leave(url, t, empty) {
  root.classList.add('leave');
  const W = innerWidth, H = innerHeight, S = slim(), low = H < 560;
  wheel.layout?.({ cx: W / 2, width: S ? W * 1.9 : Math.min(W * 0.92, H * 1.75), bottom: H - (S ? 270 : low ? 175 : 168 + clamp(W * 0.023, 44, 64) * 1.1), frontHeight: clamp(H * 0.36, low ? 120 : 180, 460), top: S ? 132 : Math.max(84, H * 0.1) }); // как placeScene в scene.js
  if (empty) wheel.setItems([]); // в новой комнате колесо пустое
  setTimeout(() => { location.href = url; }, still ? 0 : Math.max(400, 560 - performance.now() + t));
}
addEventListener('pageshow', e => { if (e.persisted) location.reload(); }); // «назад» вернул страницу погашенной

// ---------- музыка и игры: детали интерфейса, живые только на этой странице ----------
$('#demoPlay').addEventListener('click', e => setAttr(e.currentTarget, 'aria-label', $('.player').classList.toggle('off') ? 'Играть' : 'Пауза'));
$('#demoGames').innerHTML = [['Глубина 7000', 5], ['Кактус и компания', 3], ['Медленный ниндзя', 2]].map(([t, n]) => `<div><i class="cover" data-art="${t}"></i><b>${t}</b><button class="want" aria-pressed="false" data-n="${n}">${ICON.heart}<span>Хочу ${n}</span></button></div>`).join('');
$('#demoGames').addEventListener('click', e => {
  const b = e.target.closest('.want'); if (!b) return;
  const on = b.getAttribute('aria-pressed') === 'false'; setAttr(b, 'aria-pressed', String(on)); setText(b.lastChild, `Хочу ${+b.dataset.n + on}`);
});
new IntersectionObserver(async ([e], io) => {
  if (!e.isIntersecting) return; io.disconnect();
  for (const c of $$('[data-art]')) c.style.backgroundImage = `url(${await poster(c.dataset.art)})`;
}, { rootMargin: '100%' }).observe(more);

accountReady.then(() => {
  const u = account.user;
  if (u) $('#homeAcct').innerHTML = `${face(u.name, u.avatar)}<span>${esc(u.name)}</span><button class="bt" id="homeLogout">Выйти</button>`;
  else if (account.discord) $('#homeAcct').innerHTML = `<a class="bt" href="${loginUrl()}">Войти через Discord</a>`;
  $('#homeLogout')?.addEventListener('click', logout);
});
renderRecent();
addEventListener('scroll', scene, { passive: true });
addEventListener('resize', measure);
document.fonts?.ready.then(measure);

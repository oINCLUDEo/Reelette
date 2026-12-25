'use strict';
// Итоги месяца: истории на весь экран. Грузится по требованию (mode('recap') в room.js), стили — modes/recap.css, каркас — #recapModal в room.html, данные — server.js recap.
// Внизу всё время стоит полка: постеры фильмов месяца. Каждая история — один факт, и свет падает на фильмы, о которых он. Главный фильм истории
// выходит с полки и туда же возвращается: это один и тот же постер. Листаются сами, нажатием справа и слева, свайпом и стрелками; удержание — пауза.
const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const DAYS_IN = ['В воскресенье', 'В понедельник', 'Во вторник', 'В среду', 'В четверг', 'В пятницу', 'В субботу'];
const fmtN = (v, d = 0) => v.toFixed(d).replace('.', ',');
const counted = (n, ...forms) => `${n} ${plural(n, ...forms)}`;
let rc = null; // { slides, i }

function rcSlides(d) {
  const m = Number(d.month.slice(5)) - 1, S = [];
  const name = pid => d.names?.[pid] || 'Без имени';
  const who = pid => `<figure class="rc-who">${avaHtml(pid, name(pid), prof(pid), avatarFor(pid).replace(/size=64$/, 'size=256'), 'rc-ava')}<figcaption>${nick(pid, name(pid))}</figcaption></figure>`;
  const poster = c => `<span class="rc-poster" data-film="${esc(c.id || '')}" data-title="${esc(c.title)}" style="${posterStyle(c)}">${c.poster ? '' : initial(c.title)}</span>`;
  const q = c => `«${esc(c.title)}»`, films = n => counted(n, 'фильм', 'фильма', 'фильмов'), people = n => counted(n, 'человека', 'человек', 'человек');
  // заголовок, число со счётом (dec — знаков после запятой) или крупное слово big, единица, пояснение, art — картинка слева.
  // lit — какие фильмы полки горят: список id, true — все
  const add = (h, sub, { num, dec = 0, unit = '', big = '', art = '', lit = [], cls = '' } = {}) => S.push({ lit, cls, html: `${art ? `<div class="rc-art">${art}</div>` : ''}<div class="rc-text"><h2>${h}</h2>`
    + (num != null ? `<p class="rc-num${/^1/.test(fmtN(num, dec)) ? ' one' : ''}"><b data-v="${num}" data-d="${dec}">${fmtN(num, dec)}</b>${unit ? ` <span>${unit}</span>` : ''}</p>` : big ? `<p class="rc-big">${big}</p>` : '')
    + (sub ? `<p class="rc-sub">${sub}</p>` : '') + '</div>' });
  const by = pids => d.films.filter(f => pids.includes(f.pid)).map(f => f.id);
  const full = new Map(state.history.map(h => [h.film.id, h]));
  const film = (h, sub, c, o = {}) => add(h, sub, { ...o, art: poster(c), lit: [c.id] });

  add(`Итоги ${MONTHS[m]}`, esc(state.name), { lit: true, cls: 'intro' });
  if (!d.count && !d.spins) { add(`В ${MONTHS_IN[m]} колесо отдыхало`, 'Фильмов в этом месяце не выбирали'); return S; }
  const hrs = Math.round(d.minutes / 60);
  if (d.count) add('Посмотрели', [hrs && `${counted(hrs, 'час', 'часа', 'часов')} кино`, d.spins && `${counted(d.spins, 'прокрут', 'прокрута', 'прокрутов')} колеса`].filter(Boolean).join(', '),
    { num: d.count, unit: plural(d.count, 'фильм', 'фильма', 'фильмов'), lit: true });
  if (d.films.length >= 3) add('Вот что мы смотрели', '', { lit: true, cls: 'wall' });
  if (d.king) add(d.king.pids.length > 1 ? 'Короли колеса' : 'Король колеса', `из ${d.count} ${d.king.pids.length > 1 ? 'у каждого' : 'выбранных'}`,
    { num: d.king.n, unit: plural(d.king.n, 'фильм', 'фильма', 'фильмов'), art: d.king.pids.slice(0, 3).map(who).join(''), lit: by(d.king.pids) });
  if (d.best) film('Фильм месяца', `${q(d.best)}, оценка от ${people(d.best.n)}`, d.best, { num: d.best.avg, dec: 1 });
  if (d.split) film('Самый спорный', `${esc(name(d.split.lo.pid))} и ${esc(name(d.split.hi.pid))}, ${q(d.split)}`, d.split, { big: `${d.split.lo.score} и ${d.split.hi.score}` });
  if (d.worst) film('Провал месяца', `${q(d.worst)}, оценка от ${people(d.worst.n)}`, d.worst, { num: d.worst.avg, dec: 1 });
  if (d.taste) add('Лучший вкус', 'Самые высокие оценки у этих фильмов', { num: d.taste.avg, dec: 1, art: who(d.taste.pid), lit: by([d.taste.pid]) });
  if (d.critic) add('Критик и добряк', 'Средняя оценка, которую они ставят', { cls: 'duo', art: [d.critic, d.kind].map(x => `<div>${who(x.pid)}<p class="rc-num"><b data-v="${x.avg}" data-d="1">${fmtN(x.avg, 1)}</b></p></div>`).join('') });
  if (d.rater) add('Главный оценщик', `Оценки у ${d.rater.n} из ${films(d.count)}`.replace(/фильма$|фильм$/, 'фильмов'),
    { num: d.rater.n, unit: plural(d.rater.n, 'оценка', 'оценки', 'оценок'), art: who(d.rater.pid), lit: d.films.filter(f => full.get(f.id)?.ratings?.[d.rater.pid]).map(f => f.id) });
  if (d.twins) add('Киноблизнецы', 'Средняя разница оценок', { num: d.twins.diff, dec: 1, unit: 'балла', art: who(d.twins.a) + who(d.twins.b) });
  if (d.rivals) add('Антиподы', 'Средняя разница оценок', { num: d.rivals.diff, dec: 1, unit: 'балла', art: who(d.rivals.a) + who(d.rivals.b) });
  if (d.genre) add('Жанр месяца', `${films(d.genre.n)} из ${d.count}`, { big: esc(d.genre.name[0].toUpperCase() + d.genre.name.slice(1)), lit: d.films.filter(f => full.get(f.id)?.film.genres?.includes(d.genre.name)).map(f => f.id) });
  if (d.era) {
    const gap = Number(d.era.new.year) - Number(d.era.old.year);
    add('Машина времени', `От ${esc(d.era.old.year)} до ${esc(d.era.new.year)}`, { num: gap, unit: plural(gap, 'год', 'года', 'лет'), art: poster(d.era.old) + poster(d.era.new), lit: [d.era.old.id, d.era.new.id], cls: 'two' });
  }
  if (d.longest) film('Марафон', `${q(d.longest)}, самый длинный`, d.longest, { big: fmtRuntime(d.longest.runtime) });
  if (d.waited) film('Долгожитель', `${q(d.waited)} дождался своей очереди`, d.waited, { num: d.waited.days, unit: plural(d.waited.days, 'день', 'дня', 'дней') });
  if (d.voted) film('Голос народа', `за ${q(d.voted)}`, d.voted, { num: d.voted.n, unit: plural(d.voted.n, 'голос', 'голоса', 'голосов') });
  if (d.runnerUp) film('Вечно второй', `${q(d.runnerUp)} проигрывает в финале`, d.runnerUp, { num: d.runnerUp.n, unit: plural(d.runnerUp.n, 'раз', 'раза', 'раз') });
  if (d.firstOut) film('Первый на вылет', `${q(d.firstOut)} вылетает раньше всех`, d.firstOut, { num: d.firstOut.n, unit: plural(d.firstOut.n, 'раз', 'раза', 'раз') });
  if (d.late) film('Ночной сеанс', `Так поздно выбрали ${q(d.late)}`, d.late, { big: d.late.time });
  if (d.weekday) add('Любимый день', `${DAYS_IN[d.weekday.day]} выбирали ${counted(d.weekday.n, 'раз', 'раза', 'раз')}`, { big: DAYS[d.weekday.day], lit: d.films.filter(f => new Date(f.at + 3 * 3600e3).getUTCDay() === d.weekday.day).map(f => f.id) });
  if (d.spinner) add('Рука на кнопке', 'Чаще всех крутит колесо', { num: d.spinner.n, unit: plural(d.spinner.n, 'раз', 'раза', 'раз'), art: who(d.spinner.pid) });
  const crow = $('[data-rx="crow"] svg')?.outerHTML || '', rx = n => plural(n, 'реакция', 'реакции', 'реакций');
  if (d.reacts) {
    add('Болельщики', `Громче всех ${esc(name(d.reacts.fan.pid))}, ${d.reacts.fan.n} ${rx(d.reacts.fan.n)}`, { num: d.reacts.total, unit: rx(d.reacts.total), art: `<span class="rc-emoji">${RX[d.reacts.kind] || crow}</span>` });
    if (d.reacts.crows >= 3) add('КАР!', 'прилетала ворона', { num: d.reacts.crows, unit: plural(d.reacts.crows, 'раз', 'раза', 'раз'), art: `<span class="rc-emoji">${crow}</span>` });
  }
  if (d.chat) add('Болтун месяца', `из ${d.chat.total} в чате`, { num: d.chat.n, unit: plural(d.chat.n, 'сообщение', 'сообщения', 'сообщений'), art: who(d.chat.pid) });
  if (d.music) add('Саундтрек месяца', `«${esc(d.music.track.title)}»${d.music.dj ? `. Музыку чаще всех ставит ${esc(d.music.dj.name)}` : ''}`,
    { num: d.music.track.n, unit: plural(d.music.track.n, 'раз', 'раза', 'раз'), art: `<img class="rc-track" src="${esc(pimg(`https://i.ytimg.com/vi/${d.music.track.vid}/hqdefault.jpg`))}" alt="">` });
  if (d.youtube >= 2) add('Ролики вместо кино', 'колесо выбрало видео с YouTube', { num: d.youtube, unit: plural(d.youtube, 'раз', 'раза', 'раз'), lit: d.films.filter(f => f.source === 'youtube').map(f => f.id) });
  add(`До встречи в ${MONTHS_IN[(m + 1) % 12]}`, 'Колесо уже ждёт новые фильмы', { lit: true, cls: 'intro' });
  return S;
}

// число набегает до значения с замедлением к концу
function countUp(el) {
  const v = Number(el.dataset.v), dec = Number(el.dataset.d), t0 = performance.now();
  if (reduceMotion) return;
  (function step(now) {
    const k = Math.min(1, (now - t0) / 900);
    el.textContent = fmtN(v * (1 - (1 - k) ** 3), dec);
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  })(t0);
}
// ширина постера, при которой все фильмы месяца стоят на экране сеткой: перебор числа столбцов
function wallWidth(n) {
  const phone = innerWidth < 768, g = phone ? 8 : 16, W = Math.min(1600, innerWidth - (phone ? 32 : 96)), H = innerHeight - (phone ? 200 : 232);
  const at = c => { const r = Math.ceil(n / c); return Math.min((W - (c - 1) * g) / c, (H - (r - 1) * g) / r * 2 / 3); };
  return Math.floor(Math.min(innerHeight * .26, Math.max(...Array.from({ length: n }, (_, i) => at(i + 1)))));
}
// летает и гаснет постер, а место на полке остаётся
const onShelf = el => [...$('#rcShelf').children].find(x => (el.dataset.film ? x.dataset.film === el.dataset.film : x.dataset.title === el.dataset.title))?.firstElementChild;

function rcShow(i) {
  const s = rc?.slides[i];
  if (!s) return;
  rc.i = i;
  const stage = $('#rcStage'), shelf = $('#rcShelf'), old = stage.querySelector('section:not(.leaving)');
  // прошлая история гаснет, её постеры возвращаются на полку
  if (old) {
    for (const p of old.querySelectorAll('.rc-poster')) { const x = onShelf(p); if (x) Motion.share(p, x, { response: .5 }); }
    old.classList.add('leaving');
    setTimeout(() => old.remove(), 200);
  }
  const wall = s.cls === 'wall';
  if (wall) shelf.style.setProperty('--pw', wallWidth(shelf.children.length) + 'px');
  if (wall !== shelf.classList.contains('wall')) Motion.flip(shelf.children, () => shelf.classList.toggle('wall', wall), { response: .6, stagger: 12 });
  const lit = new Set(s.lit === true ? [...shelf.children].map(x => x.dataset.film) : s.lit);
  for (const x of shelf.children) x.classList.toggle('lit', lit.has(x.dataset.film));

  const now = mkEl(`<section class="${s.cls}${/rc-art/.test(s.html) ? '' : ' solo'}">${s.html}</section>`);
  stage.append(now);
  for (const p of now.querySelectorAll('.rc-poster')) {
    const x = onShelf(p), bg = p.style.backgroundImage;
    if (x) Motion.share(x, p, { response: .55, bounce: .1 }); else Motion.to(p, { o: 1, s: 1 }, { from: { o: 0, s: .94 }, response: .5 });
    if (bg) posterHue(bg.slice(5, -2)).then(h => { if (h != null) p.style.setProperty('--h', h); }); // пол берёт цвет постера
  }
  now.querySelectorAll('[data-v]').forEach(countUp);

  $$('#rcBars i').forEach((b, k) => { b.className = k < i ? 'done' : ''; });
  const bar = $('#rcBars').children[i];
  void bar.offsetWidth; // та же история заново — полоска с нуля
  bar.className = 'on';
}
async function openRecap() {
  let data;
  try { data = await api(`/rooms/${roomId}/recap`); }
  catch (e) { toast(e.message, true); return; }
  rc = { slides: rcSlides(data), i: 0 };
  $('#rcStage').innerHTML = '';
  $('#rcShelf').className = '';
  $('#rcShelf').innerHTML = data.films.map((f, i) => `<span data-film="${esc(f.id)}" data-title="${esc(f.title)}" style="--i:${i}"><b><i style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i></b></span>`).join('');
  $('#rcBars').innerHTML = rc.slides.map(() => '<i><b></b></i>').join('');
  openModal('#recapModal');
  rcShow(0);
}
const rcGo = d => {
  if (!rc) return;
  if (rc.i + d >= rc.slides.length) closeModal('#recapModal'); else rcShow(Math.max(0, rc.i + d));
};
$('#recapModal')._afterClose = () => { rc = null; $('#rcStage').innerHTML = $('#rcBars').innerHTML = ''; };
$('#rcBars').addEventListener('animationend', () => { if (rc && rc.i < rc.slides.length - 1) rcGo(1); });
// нажатие листает, удержание — пауза, свайп вбок листает, вниз закрывает
{
  const box = $('#recapModal');
  let from = null;
  box.addEventListener('pointerdown', e => { from = { x: e.clientX, y: e.clientY, t: performance.now() }; box.classList.add('hold'); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) box.addEventListener(t, () => box.classList.remove('hold'));
  box.addEventListener('click', e => {
    const b = e.target.closest('.rc-nav');
    if (!b) return;
    const dx = from && e.detail ? e.clientX - from.x : 0, dy = from && e.detail ? e.clientY - from.y : 0, long = from && e.detail && performance.now() - from.t > 350;
    from = null;
    if (dy > 90 && dy > Math.abs(dx)) closeModal(box);
    else if (Math.abs(dx) > 40) rcGo(dx < 0 ? 1 : -1);
    else if (!long) rcGo(b.id === 'rcNext' ? 1 : -1);
  });
  document.addEventListener('keydown', e => {
    if (box.hidden || !rc) return;
    if (e.key === 'ArrowRight') rcGo(1);
    else if (e.key === 'ArrowLeft') rcGo(-1);
  });
}

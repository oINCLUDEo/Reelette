'use strict';
// Фильмы: панель справа (список по людям, «Выпадало», поле добавления), карточка фильма, ставка, добавление списком, трейлер.
// Стили — films.css, разметка — область «ФИЛЬМЫ» и окна #filmModal, #addModal, #trailerModal в room.html. Подключается после scene.js.
// Постер фильма в панели — один узел .pic: он лежит в стопке у имени, в строке или в карточке и переезжает между ними (relayout).

// ---- трейлер ----
$('#trailerModal')._afterClose = () => { $('#trailerFrame').innerHTML = ''; };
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

// ---- кнопки фильма (карточка, победитель, Kodik) ----
// Кинопоиск: страница фильма, если он там найден, иначе поиск по названию и году
const kpUrl = f => {
  const id = f.kpId || (f.source === 'kinopoisk' ? f.sourceId : '');
  return id ? `https://www.kinopoisk.ru/film/${encodeURIComponent(id)}/` : `https://www.kinopoisk.ru/index.php?kp_query=${encodeURIComponent(f.title + (f.year ? ' ' + f.year : ''))}`;
};
const kpBtn = f => (f.source === 'youtube' ? '' : `<a class="bt" href="${kpUrl(f)}" target="_blank" rel="noopener">Кинопоиск</a>`); // ролика на Кинопоиске нет
// Kodik: плеер открывается в окне поверх сайта
const watchBtn = f => `<button class="bt" data-watch="${esc(f.id)}">Смотреть</button>`;
const trailerBtn = f => (f.trailer ? `<button class="bt" data-trailer="${esc(f.trailer)}">Трейлер</button>` : '');
// своя страница фильма, если это не Кинопоиск: ролик на YouTube или TMDB
const pageBtn = f => (f.url && !/kinopoisk\.ru/.test(f.url) ? `<a class="bt" href="${esc(f.url)}" target="_blank" rel="noopener">${f.source === 'youtube' ? 'YouTube' : f.source === 'tmdb' ? 'TMDB' : 'Страница фильма'}</a>` : '');

const fmtShare = x => `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace('.', ',')}\u00A0%`;
const whoBtn = (pid, name, avatar = avatarFor(pid)) => `<button class="who" data-person="${esc(pid)}" data-name="${esc(name)}">${avaHtml(pid, name, prof(pid), avatar, 'ava')}${esc(name)}</button>`;

// ---- движение ----
// сдвиг и масштаб, которые ставят место b на место a (точка отсчёта — середина, как в motion.js)
const between = (a, b) => ({ x: a.left + a.width / 2 - b.left - b.width / 2, y: a.top + a.height / 2 - b.top - b.height / 2, sx: a.width / b.width, sy: a.height / b.height });
const SLIDE = { response: 0.42 };
const sliding = new Set(); // что сейчас едет: перед замером новых мест это надо остановить
const speed = el => (sliding.has(el) ? Motion.speed(el) : 0);
// to — конец пути, если он за краем списка: после движения сдвиг просто снимается
function slide(el, from, to, vel) {
  sliding.add(el);
  if (el.matches('.pic, .g-body')) el.style.zIndex = 3; // постеры летят над шапкой человека
  Motion.to(el, { x: 0, y: 0, sx: 1, sy: 1, ...to }, { from, vel, ...SLIDE }).then(() => { if (!el.getAnimations().length) rest(el); });
}
function rest(el) { sliding.delete(el); el.style.transform = el.style.zIndex = ''; }
// Перестройка списка: change() сразу ставит новую раскладку, строки и постеры доезжают со старых мест, новые проявляются,
// от ушедших на миг остаётся тень. Прерванное движение продолжается с того же места. look() — подвинуть прокрутку до замера.
// Раскрыли или свернули человека: его строки едут вместе с шапкой, а видно их ровно до следующей шапки (curtain)
function relayout(list, change, look) {
  const all = () => list.querySelectorAll('.r, .pic, .fc, .g-body'), first = new Map(), home = new Map(); // home: в чём лежал постер
  if (!reduceMotion) for (const e of all()) { const r = e.getBoundingClientRect(); if (r.width) { first.set(e, r); if (e.matches('.pic')) home.set(e, e.parentElement); } }
  change();
  for (const e of sliding) { e.getAnimations().forEach(a => a.cancel()); rest(e); }
  look?.();
  if (reduceMotion) return;
  const shade = list.previousElementSibling; // .shade: под списком, строки её закрывают
  const L = list.getBoundingClientRect(), seen = r => r.bottom > L.top && r.top < L.bottom, page = d => Math.max(-L.height, Math.min(L.height, d));
  const last = new Map([...all()].map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width)); // сначала все замеры, потом всё движение
  const shift = new Map(), way = new Map(), run = []; // shift: насколько строка или шапка в начале выше или ниже своего нового места; way: откуда и куда едет её верх
  let n = 0, lead = 0; // сколько строк уже проявилось: следующие чуть позже; откуда едет строка выше: новая едет вместе с ней
  for (const [e, b] of last) {
    const a = first.get(e), row = e.parentElement.closest('.r, .g-body');
    if (e.matches('.g-body')) {
      const head = e.previousElementSibling;
      if (a || !shift.has(head)) continue;
      const dy = shift.get(head), h = b.bottom - last.get(head).bottom;
      shift.set(e, dy);
      e._ghost?.remove();
      run.push(() => { slide(e, { x: 0, y: dy }, {}, { y: speed(head) }); curtain(e, e, h, 0, gap(head)); soft(head.querySelector('.own'), 60); });
    } else if (e.matches('.r')) {
      if (!a && shift.has(row)) shift.set(e, shift.get(row)); // едет вместе с раскрытым списком
      else if (!a) { if (seen(b)) { const k = n++, y = lead; run.push(() => { appear(e, k); if (y) slide(e, { x: 0, y }); }); } } else {
        const d = a.top - b.top, was = seen(a);
        shift.set(e, d);
        // дальше страницы не едем: уходящие трогаются со своего места, приходящие встают на своё
        const y = lead = was ? d : page(d), to = was ? d - page(d) : 0;
        way.set(e, [b.top + y, b.top + to]);
        if (Math.abs(d) > 0.5 && (was || seen(b))) run.push(() => slide(e, { x: 0, y }, { y: to }));
      }
    } else if (e.matches('.fc')) { if (!a) run.push(() => appear(e, 1)); } else if (home.has(e) && home.get(e) !== e.parentElement) { // между стопкой у имени и строкой постер не летает: стопка гаснет или проявляется на месте
      if (e.parentElement.matches('.stack')) run.push(() => soft(e, 60));
    } else if (a && (seen(a) || seen(b))) {
      const d = between(a, b);
      d.y -= shift.get(row) || 0;
      if (Math.abs(d.x) > 0.5 || Math.abs(d.y) > 0.5 || Math.abs(d.sx - 1) > 0.01) run.push(() => slide(e, d));
    }
  }
  // просвет от шапки человека до следующей шапки, в начале и в конце
  const gap = head => {
    const next = head.parentElement.nextElementSibling, a = way.get(head), b = way.get(next?.matches('.r') ? next : next?.firstElementChild);
    return b && [0, 1].map(i => b[i] - a[i] - last.get(head).height);
  };
  const ghost = (e, box) => {
    const c = e.cloneNode(!e.matches('.g-body')), r = first.get(e);
    Object.assign(c.style, { position: 'absolute', left: `${r.left - box.left}px`, top: `${r.top - box.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: 0, transform: 'none' });
    c.classList.toggle('off', Boolean(e.closest('.off'))); // неучаствующий остаётся серым и в тени
    const po = e.matches('.r') && !e.matches('.group-head') && c.firstElementChild, pic = po && !po.firstElementChild && picEls.get(e.dataset.id);
    if (pic) po.append(pic.cloneNode(true)); // постер уже ушёл в стопку, а строка уезжает с ним
    return c;
  };
  for (const [e, r] of first) {
    if (last.has(e) || e.matches('.pic') || !seen(r)) continue;
    const body = e.closest('.g-body'), head = body?.previousElementSibling, up = e.parentElement?.closest('.r');
    if (e === body && last.has(head)) { // свернули: строки уезжают вслед за шапкой, следующая их закрывает
      const c = ghost(e, L), dy = shift.get(head), h = r.bottom - first.get(head).bottom;
      c.append(...[...e.children].filter(x => first.has(x) && seen(first.get(x))).map(x => ghost(x, r)));
      shade.append(e._ghost = c);
      run.push(() => { Motion.to(c, { y: -dy }, { vel: { y: speed(head) }, ...SLIDE }).then(() => c.remove()); curtain(c, e, h, h, gap(head)); });
    } else if (e !== body && !(body && !last.has(body) && last.has(head)) && !(up && first.has(up) && !last.has(up))) {
      const c = ghost(e, L);
      shade.append(c);
      c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }).onfinish = () => c.remove();
    }
  }
  run.forEach(f => f());
}
// Край, до которого видны строки человека (h — вся их высота), идёт той же пружиной, что и следующая шапка (way — её просвет),
// а под последним человеком — от was до конца. key помнит скорость: передумали на полпути — край пойдёт обратно без рывка
function curtain(el, key, h, was, way) {
  const now = performance.now(), v = key._v ||= Motion.num(0, SLIDE), [from, to] = way || [v.moving(now) ? v.at(now) : was, h - was];
  v.to(to, { from }, now);
  const T = SLIDE.response * 1500, frames = Array.from({ length: 39 }, (_, i) => ({ clipPath: `inset(-80px -20px ${(h - v.at(now + i / 38 * T)).toFixed(1)}px)` }));
  el.animate(frames, { duration: T, fill: 'backwards' }).onfinish = () => { if (!el.getAnimations().length) rest(el); };
}
const soft = (e, delay = 0) => e?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay, fill: 'backwards' });
function appear(e, i) {
  e.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 260, delay: Math.min(i, 10) * 18, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' });
}
// раскрытое видно целиком, а не влезает — с начала; закреплённая шапка человека занимает верх списка
function reveal(list, el) {
  if (!el?.offsetWidth) return;
  const L = list.getBoundingClientRect(), r = el.getBoundingClientRect(), top = L.top + (el.closest('.g-body') ? 68 : 0), bottom = L.bottom - 8;
  if (r.top < top || r.height > bottom - top) list.scrollTop += r.top - top;
  else if (r.bottom > bottom) list.scrollTop += r.bottom - bottom;
}

// ---- карточка: одни и те же части в раскрытой строке, в «Выпадало» и у постера, снятого с кольца ----
// кнопки не пересоздаются на каждое обновление: иначе быстрый второй клик и фокус клавиатуры терялись
const CARD = `<div class="fc fc-top"><p class="fc-orig"></p><p class="fc-facts"></p><div class="fc-by"></div><p class="fc-fans"></p><p class="fc-num"></p></div>
  <div class="fc fc-bot"><button class="fc-over" data-over aria-expanded="false"></button><div class="fc-rate"></div>
    <div class="fc-acts"><span class="fc-go"></span><button class="bt" data-vote-film>${ICON.heart}<b></b></button></div>
    <div class="fc-acts fc-links"></div>
    <div class="fc-bet">${Coins.ICON}<span></span>${[10, 25, 50, 100].map(n => `<button data-bet="${n}">${n}</button>`).join('')}</div><p class="fc-bets"></p>
    <div class="fc-own"><button data-rm>Убрать</button><button data-hdel>Вернуть на колесо</button><span class="fc-more"></span><span class="fc-w">Шанс <button data-w="-1" aria-label="Меньше">${ICON.minus}</button><b></b><button data-w="1" aria-label="Больше">${ICON.plus}</button></span></div></div>`;
function fillCard(root, f, h, v) {
  const q = s => root.querySelector(s), show = (el, on) => { el.hidden = !on; };
  const on = !h && v.W.has(f.id), pid = personOf(f), votes = f.votes || [], mine = iVoted(f), ring = root.id === 'filmDetail';
  setText(q('.fc-orig'), f.original && f.original !== f.title ? f.original : '');
  setText(q('.fc-facts'), [f.year, f.runtime && fmtRuntime(f.runtime), f.rating && `рейтинг ${String(f.rating).replace('.', ',')}`, ...(f.genres || [])].filter(Boolean).join(', '));
  setHTML(q('.fc-by'), ring || h ? whoBtn(pid, f.addedBy || 'Без имени') : ''); // в списке автор — в шапке над строкой
  setHTML(q('.fc-fans'), votes.length ? `${votes.length > 1 ? 'Голоса' : 'Голос'}: ${votes.map(x => `<button data-person="${esc(x.id)}" data-name="${esc(x.name)}">${esc(x.name)}</button>`).join(', ')}` : '');
  const a = h && avgRating(h);
  setHTML(q('.fc-num'), h ? `${a === null ? '' : `<b>${fmtAvg(a)}</b>`}<span>${timeAgo(h.at)}</span>` : on && v.total ? `<b>${fmtShare(v.W.get(f.id) / v.total)}</b><span>шанс</span>` : `<span>${filmState(f)}</span>`);
  setText(q('.fc-over'), f.overview || '');
  // своя оценка в пути — шкалу не трогаем (ratePend, scene.js)
  if (h && !ratePend) setHTML(q('.fc-rate'), histRateHtml(h));
  // в панели тесно: трейлер — рядом со «Смотреть», ссылки — тихо в нижней строке
  const links = kpBtn(f) + pageBtn(f);
  setHTML(q('.fc-go'), watchBtn(f) + (ring ? '' : trailerBtn(f)));
  setHTML(q('.fc-links'), ring ? trailerBtn(f) + links : '');
  setHTML(q('.fc-more'), ring ? '' : links);
  show(q('.fc-more'), !ring && links);
  const vt = q('.fc-acts > [data-vote-film]');
  show(vt, !h);
  setAttr(vt, 'aria-pressed', String(mine));
  setAttr(vt, 'aria-label', mine ? 'Снять свой голос' : 'Отдать голос этому фильму');
  setText(vt.lastElementChild, votes.length ? String(votes.length) : '');
  fillBet(q('.fc-bet'), q('.fc-bets'), on && account.user ? f : null, v);
  show(q('[data-rm]'), !h && canDelete(f));
  show(q('[data-hdel]'), h && v.owner);
  show(q('.fc-w'), on && v.owner);
  setText(q('.fc-w b'), `×${f.weight}`);
}
// ставка одной строкой: коэффициент и четыре суммы; гостю её нет
function fillBet(box, note, f, { W, total }) {
  const k = f && odds(W, total, f.id);
  box.hidden = note.hidden = !k;
  if (!k) return;
  const bets = state.bets || [], mine = bets.find(b => b.pid === myPid()), here = mine?.filmId === f.id, others = bets.filter(b => b.filmId === f.id && b.pid !== myPid());
  const open = !state.spin && !state.elimActive && !state.series && !mine?.locked, have = myCoins() + (mine?.amount || 0);
  setText(box.querySelector('span'), here ? `Выигрыш ${Math.floor(mine.amount * (mine.locked ? mine.odds : k))}`
    : !open ? 'Ставки закрыты' : `${settings.mode === 'elimination' ? 'На победу' : 'Ставка'} ${fmtOdds(k)}`);
  for (const b of box.querySelectorAll('[data-bet]')) {
    const n = Number(b.dataset.bet), on = here && mine.amount === n;
    b.classList.toggle('on', on);
    b.disabled = !open || n > have;
    setAttr(b, 'aria-pressed', String(on));
    setAttr(b, 'aria-label', on ? `Снять ставку ${n}` : `Поставить ${n}, выигрыш ${Math.floor(n * k)}`);
  }
  setText(note, [others.length && `Поставили ${others.map(b => `${b.name} ${b.amount}`).join(', ')}`,
    mine && !here && open && `Ставка с «${state.films.find(x => x.id === mine.filmId)?.title || ''}» перейдёт сюда`, open && have < 10 && 'Не хватает монет'].filter(Boolean).join('. '));
}
// нажатия внутри карточки; true — нажали на что-то своё, сворачивать карточку не надо
function cardClick(e, f, h) {
  const q = s => e.target.closest(s);
  let b;
  if (q('[data-vote-film]')) giveVote(f);
  else if (b = q('[data-w]')) api(`/rooms/${roomId}/films/${f.id}`, { method: 'PATCH', body: { delta: Number(b.dataset.w), cid: me.cid } }).catch(err => toast(err.message, true));
  else if (b = q('[data-bet]')) placeBet(f, b.classList.contains('on') ? 0 : Number(b.dataset.bet));
  else if (b = q('[data-over]')) setAttr(b, 'aria-expanded', String(b.classList.toggle('all')));
  else if (q('[data-rm]')) removeFilm(f.id);
  else if (b = q('[data-hdel]')) backToWheel(h, b);
  else return Boolean(q('button:not(.l1), a'));
  return true;
}
// оценки пропадут насовсем, поэтому вторым нажатием на ту же кнопку
async function backToWheel(h, b) {
  if (!b.classList.contains('sure')) {
    b.classList.add('sure'); setText(b, 'Оценки удалятся. Вернуть?');
    setTimeout(() => { b.classList.remove('sure'); setText(b, 'Вернуть на колесо'); }, 4000);
    return;
  }
  try { await api(`/rooms/${roomId}/history/${h.hid}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' }); toast('Фильм вернулся на колесо'); }
  catch (err) { toast(err.message, true); }
}

// ---- свои голоса: сердечки в панели. Отданное улетает к фильму, снятое возвращается ----
const votesLeft = () => Math.max(0, votesMax(myPid()) - myVotesUsed());
function renderVotes() {
  const max = votesMax(myPid()), left = votesLeft(), base = rules().votes, bonus = bonusVotesOf(myPid()), box = $('#myVotes');
  setHTML(box.lastElementChild, Array.from({ length: max }, (_, i) => `<i class="${i < left ? 'on' : ''}${i >= base ? ' bn' : ''}">${ICON.heart}</i>`).join(''));
  setAttr(box, 'aria-label', `Ваши голоса: осталось ${left} из ${max}`);
  box.dataset.tt = `Голос добавляет фильму около ${rules().points ?? 4}% колеса. На один фильм можно отдать один свой голос.`
    + (bonus > 0 ? ` Сердечки с плюсом даны за ${bonus >= 4 ? 'оценку 10' : 'хорошую оценку'} вашего фильма.` : bonus < 0 ? ` Сейчас их на ${-bonus} меньше: ваш фильм оценили низко.` : '');
}
const panelShown = () => $('#filmsPanel').classList.contains('open') && !ringCard;
function giveVote(f) {
  if (iVoted(f) || votesLeft() || !panelShown()) return voteFilm(f.id);
  // отдавать нечего: счётчик качнётся и скажет об этом сам
  const box = $('#myVotes'), t = box.firstElementChild;
  setText(t, 'Все голоса отданы');
  clearTimeout(giveVote.t);
  giveVote.t = setTimeout(() => setText(t, 'Ваши голоса'), 2400);
  if (!reduceMotion) box.animate([0, -6, 5, -3, 0].map(x => ({ translate: `${x}px 0` })), { duration: 320, easing: 'ease-out' });
}
let myVoted = null; // за кого мой голос был в прошлый раз
function flyVotes() {
  const now = new Set(state.films.filter(iVoted).map(f => f.id)), was = myVoted;
  myVoted = now;
  const plus = [...now].filter(id => !was?.has(id)), minus = [...(was || [])].filter(id => !now.has(id));
  if (!was || !(plus.length + minus.length) || reduceMotion || !panelShown() || !$('#filmList').offsetWidth) return;
  const hearts = [...$('#myVotes').lastElementChild.children], L = $('#filmList').getBoundingClientRect();
  let left = votesLeft();
  const heartOf = id => [...(rowEls.get(id)?.querySelectorAll('[data-vote-film] .heart') || [])].find(x => { const r = x.getBoundingClientRect(); return r.width && r.top > L.top && r.bottom < L.bottom; });
  for (const id of plus) flyHeart(hearts[left++]?.firstElementChild, heartOf(id));
  for (const id of minus) flyHeart(heartOf(id), hearts[--left]?.firstElementChild);
}
function flyHeart(a, b) {
  if (!a || !b) return;
  const to = b.getBoundingClientRect(), el = mkEl(`<i class="fly-heart">${ICON.heart}</i>`);
  const put = b.closest('[data-vote-film], i');
  put.classList.add('landing');
  flyFrom(el, a.getBoundingClientRect(), to, { response: 0.5, bounce: 0.12 }).then(() => {
    el.remove();
    put.classList.remove('landing');
    b.animate([{ scale: '1.3' }, { scale: '1' }], { duration: 260, easing: 'ease-out' });
  });
}
// предмет летит поверх страницы: встаёт на место b, а начинает с места a
function flyFrom(el, a, b, opt, goal = {}) {
  Object.assign(el.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
  document.body.append(el);
  return Motion.to(el, { x: 0, y: 0, sx: 1, sy: 1, ...goal }, { from: between(a, b), ...opt });
}

// ---- список фильмов по людям ----
// шапки групп, строки и постеры по ключу: создаются один раз и дальше правятся точечно
const groupEls = new Map(), rowEls = new Map(), picEls = new Map();
let openId = null; // раскрытый фильм
let litPid = null; // чьи фильмы горят на кольце
let filmSig = null; // состав, порядок и раскрытость списка: изменилось — строки едут, иначе правятся на месте
// Свой список раскрыт, чужие свёрнуты стопкой, дальше — как оставил человек. Ключ collapsed_ прежний, в нём свёрнутые
const collapsed = new Set(ls.get('collapsed_' + roomId, [])), opened = new Set(ls.get('opened_' + roomId, []));
const isClosed = pid => collapsed.has(pid) || (pid !== myPid() && !opened.has(pid));
function setClosed(pid, closed) {
  (closed ? collapsed : opened).add(pid); (closed ? opened : collapsed).delete(pid);
  ls.set('collapsed_' + roomId, [...collapsed]); ls.set('opened_' + roomId, [...opened]);
}
// те, кто сегодня не участвует, лежат под одной строкой внизу; раскрыта ли она — помнится
let offOpen = ls.get('offOpen', false);
const offFold = mkEl('<div class="r off-fold" role="button" tabindex="0"><b class="l1">Не участвуют</b><span class="stack"></span></div>');
// строка фильма под меткой: её шанс горит. Зовёт showCurrent (scene.js) на каждой смене фильма, поэтому без перебора списка
let hotRow = null;
function markHot(id) {
  hotRow?.classList.remove('hot');
  hotRow = rowEls.get(id) || null;
  hotRow?.classList.add('hot');
}
const rowEl = (cls, act) => mkEl(`<div class="r ${cls}"><span class="po"><i class="pic"></i></span><button class="l1" aria-expanded="false"></button><span class="l2"><span class="i"></span></span><span class="n1"></span><span class="ac">${act}</span></div>`);
function paintPic(pic, f) {
  const s = posterStyle(f);
  if (pic._s !== s) { pic._s = s; pic.style.cssText = s; } // сам атрибут style меняет движение, сравнивать с ним нельзя
  setText(pic, f.poster ? '' : (f.title || '?').trim()[0]?.toUpperCase() || '?');
}
// почему фильма нет на колесе
function filmState(f) {
  return watchedIds().has(f.id) ? 'уже смотрели' : state.eliminated.includes(f.id) ? 'выбыл' : isOff(personOf(f)) ? 'автор не участвует' : matchesFilters(f) ? '' : 'не подходит под фильтры';
}
// бонус или штраф человека за оценку его фильма, подробности в подсказке
function modChip(pid) {
  const m = state.modifiers?.[pid];
  if (!m || m.factor === 1) return '';
  const bv = bonusVotesOf(pid);
  const tip = `«${m.title}» получил среднюю ${String(m.avg).replace('.', ',')}: шансы этих фильмов ${fmtFactor(m.factor)}${bv ? `, голосов ${bv > 0 ? 'больше' : 'меньше'} на ${Math.abs(bv)}` : ''}. Действует, пока снова не выпадет фильм этого человека.`;
  return `<button type="button" class="mod-chip${m.factor < 1 ? ' down' : ''}" data-tt="${esc(tip)}" aria-label="${esc(tip)}">${fmtFactor(m.factor)}</button>`;
}
function filmGroups({ active, W, total }) {
  const on = new Set(active.map(f => f.id)), by = new Map();
  for (const f of state.films) {
    const p = personOf(f);
    if (!by.has(p)) by.set(p, { pid: p, name: f.addedBy || 'Без имени', films: [] });
    by.get(p).films.push(f);
  }
  for (const g of by.values()) {
    // сначала то, что крутится, внутри — свежее первым
    g.films.sort((a, b) => on.has(b.id) - on.has(a.id) || (b.addedAt || 0) - (a.addedAt || 0));
    g.left = g.films.filter(f => on.has(f.id)).length;
    g.share = total ? g.films.reduce((s, f) => s + (W.get(f.id) || 0), 0) / total : 0;
    g.off = isOff(g.pid);
    g.closed = isClosed(g.pid);
  }
  // свои первыми, неучаствующие в конце
  return [...by.values()].sort((a, b) => a.off - b.off || (b.pid === myPid()) - (a.pid === myPid()) || b.films.length - a.films.length);
}
function renderFilms(v) {
  const list = $('#filmList');
  // мой новый фильм встаёт первым, постер к нему прилетит из выдачи (landAdded)
  const added = filmSig !== null && adding && state.films.find(f => !rowEls.has(f.id) && personOf(f) === myPid() && sameFilm(f, adding.film));
  if (added && isClosed(myPid())) setClosed(myPid(), false);
  const groups = filmGroups(v);
  if (openId && !state.films.some(f => f.id === openId)) openId = null;
  setText($('#filmCount'), v.active.length ? String(v.active.length) : ''); // то же число, что на кнопке: сколько в игре
  vis($('#filmEmpty'), !state.films.length);
  const sig = [offOpen, openId, ...groups.map(g => [g.pid, g.off, g.closed, ...g.films.map(f => f.id)].join())].join('|');
  const fresh = sig !== filmSig, draw = () => drawFilms(v, groups);
  let spot; // куда сядет новый фильм: меряем до того, как строки поехали
  // раскрытая карточка меняет высоту от новых данных — соседи и тогда должны доехать, а не прыгнуть
  if (list.offsetWidth && filmSig !== null && (fresh || openId)) {
    relayout(list, draw, () => {
      if (added) list.scrollTop = 0;
      if (fresh && lookAt === offFold) { reveal(list, list.lastElementChild); reveal(list, offFold); } else if (fresh && lookAt) reveal(list, rowEls.get(lookAt) || groupEls.get(lookAt));
      if (fresh) lookAt = null;
      spot = added && picEls.get(added.id).getBoundingClientRect();
    });
  } else draw();
  filmSig = sig;
  if (added) landAdded(added, spot || picEls.get(added.id).getBoundingClientRect());
  if (litPid) {
    const ids = v.active.filter(f => personOf(f) === litPid).map(f => f.id);
    if (ids.length) wheel.spotlight?.(ids); else light(null); // отключили или всё выпало
  }
  flyVotes();
  drawRing(v);
}
let lookAt = null; // фильм, человек или строка «Не участвуют», которых после перестройки надо показать
function drawFilms(v, groups) {
  const { W, total, owner } = v, list = $('#filmList'), offs = groups.filter(g => g.off);
  const seen = new Set(), rows = new Set();
  let prev = null;
  // порядок правится, только если он изменился: лишние перестановки сбрасывают наведение и анимации
  const place = el => { const want = prev ? prev.nextElementSibling : list.firstElementChild; if (want !== el) list.insertBefore(el, want); prev = el; };
  for (const g of groups) {
    if (g === offs[0]) {
      place(offFold);
      setHTML(offFold.lastElementChild, offs.slice(0, 5).map(x => avaHtml(x.pid, x.name, prof(x.pid), avatarFor(x.pid), 'ava')).join('') + (offs.length > 5 ? `<span class="ava">+${offs.length - 5}</span>` : ''));
      setAttr(offFold, 'aria-expanded', String(offOpen));
    }
    seen.add(g.pid);
    let ge = groupEls.get(g.pid);
    if (!ge) {
      ge = mkEl('<div class="film-group"><div class="r gh group-head" role="button" tabindex="0"><button class="ld" tabindex="-1"></button><b class="l1"></b><span class="l2"><span class="i"></span></span><span class="stack"></span><span class="own"></span><span class="n1"></span><span class="n2"></span></div><div class="g-body"></div></div>');
      groupEls.set(g.pid, ge);
    }
    place(ge);
    const [head, body] = ge.children, [ld, l1, l2, stack, own, n1, n2] = head.children;
    ge.classList.toggle('closed', g.closed);
    ge.classList.toggle('off', g.off);
    ge.classList.toggle('folded', g.off && !offOpen);
    setAttr(head, 'data-group', g.pid);
    setAttr(head, 'aria-expanded', String(!g.closed));
    setAttr(ld, 'data-person', g.pid); setAttr(ld, 'data-name', g.name); setAttr(ld, 'aria-label', `Профиль: ${g.name}`);
    setHTML(ld, avaHtml(g.pid, g.name, prof(g.pid), avatarFor(g.pid), 'ava'));
    setHTML(l1, nick(g.pid, g.name));
    const n = g.films.length;
    setText(l2.firstElementChild, g.off || g.left === n ? `${n} ${plural(n, 'фильм', 'фильма', 'фильмов')}` : `${g.left} из ${n} в игре`);
    // создатель отключает человека на сегодня: кнопка встаёт там, откуда разъехалась стопка
    setHTML(own, owner && (g.off || (!g.closed && g.pid !== myPid())) ? `<button type="button" class="bt" data-off="${esc(g.pid)}">${g.off ? 'Вернуть' : 'Отключить'}</button>` : '');
    setText(n1, g.share ? fmtShare(g.share) : '');
    setHTML(n2, g.off ? '' : modChip(g.pid));
    let prevR = null;
    g.films.forEach((f, i) => {
      rows.add(f.id);
      let row = rowEls.get(f.id);
      if (!row) {
        row = rowEl('film', `<button class="vt" data-vote-film><b></b>${ICON.heart}</button>`);
        row.dataset.id = f.id;
        rowEls.set(f.id, row);
        picEls.set(f.id, row.querySelector('.pic'));
        if (wheel.curId === f.id) markHot(f.id);
      }
      const want = prevR ? prevR.nextElementSibling : body.firstElementChild;
      if (want !== row) body.insertBefore(row, want);
      prevR = row;
      const [po, t1, t2, p1, acc] = row.children, pic = picEls.get(f.id), why = W.has(f.id) ? '' : filmState(f);
      paintPic(pic, f);
      // свёрнутая группа держит первые постеры стопкой у имени
      const home = g.closed && i < 5 ? stack : po, at = home === po ? po.firstElementChild : stack.children[i];
      if (at !== pic) home.insertBefore(pic, at || null);
      row.classList.toggle('out', !W.has(f.id));
      setText(t1, noHang(f.title));
      setText(t2.firstElementChild, why || [f.year, f.runtime && fmtRuntime(f.runtime)].filter(Boolean).join(', '));
      setText(p1, why || !total ? '' : fmtShare(W.get(f.id) / total));
      const vt = acc.firstElementChild, mine = iVoted(f), nv = (f.votes || []).length;
      vt.classList.toggle('me', mine);
      setText(vt.firstElementChild, nv ? String(nv) : '');
      setAttr(vt, 'aria-label', `${mine ? 'Снять голос с фильма' : 'Отдать голос фильму'} «${f.title}»`);
      drawCard(row, f, null, openId === f.id, v);
    });
    while (stack.children.length > (g.closed ? Math.min(5, n) : 0)) stack.lastElementChild.remove(); // постер удалённого фильма
    while (prevR ? prevR.nextElementSibling : body.firstElementChild) (prevR ? prevR.nextElementSibling : body.firstElementChild).remove();
  }
  for (const [pid, ge] of groupEls) if (!seen.has(pid)) { ge.remove(); groupEls.delete(pid); }
  if (!offs.length) offFold.remove();
  for (const [id, row] of rowEls) if (!rows.has(id)) { row.remove(); rowEls.delete(id); picEls.delete(id); }
}
// строка ↔ карточка на том же месте
function drawCard(row, f, h, open, v) {
  row.classList.toggle('open', open);
  setAttr(row.children[1], 'aria-expanded', String(open));
  const has = row.querySelector('.fc');
  if (open && !has) row.insertAdjacentHTML('beforeend', CARD);
  if (open) fillCard(row, f, h, v); else if (has) row.querySelectorAll('.fc').forEach(x => x.remove());
}
const redrawFilms = () => renderFilms(roomView());

function toggleGroup(pid) {
  const closed = !isClosed(pid);
  setClosed(pid, closed);
  if (closed && openId && personOf(state.films.find(f => f.id === openId) || {}) === pid) openId = null;
  lookAt = pid;
  redrawFilms();
  light(closed ? (litPid === pid ? null : litPid) : pid);
}
// на кольце горят фильмы раскрытого человека; ближайший из них подъезжает к метке, чтобы впереди не стоял погашенный
function light(pid) {
  if (pid === litPid) return;
  litPid = pid;
  const ids = pid && new Set(activeFilms().filter(f => personOf(f) === pid).map(f => f.id));
  if (!ids?.size) { litPid = null; wheel.spotlight?.(null); return; }
  wheel.spotlight?.([...ids]);
  if (ids.has(wheel.curId) || !wheel.turnTo) return;
  const N = wheel.items.length, at = wheel.currentIndex();
  for (let k = 1; k < N; k++) { const it = [wheel.items[(at + k) % N], wheel.items[(at - k + N) % N]].find(x => ids.has(x.id)); if (it) return wheel.turnTo(it.id); }
}
// раскрыть фильм в панели (null — свернуть)
function openRow(id) {
  if (openId === id) return;
  openId = id;
  const f = state.films.find(x => x.id === id), pid = f && personOf(f);
  if (f) {
    if (isClosed(pid)) setClosed(pid, false);
    if (isOff(pid) && !offOpen) { offOpen = true; ls.set('offOpen', true); }
    lookAt = id;
    if (litPid && litPid !== pid) light(null);
    if (!state.spin) wheel.turnTo?.(id);
  }
  redrawFilms();
}
const toggleOffFold = () => { offOpen = !offOpen; ls.set('offOpen', offOpen); lookAt = offFold; redrawFilms(); };
$('#filmList').addEventListener('keydown', e => {
  // Enter и пробел на кнопках внутри шапки (отключить, бонус) нажимают их, а не сворачивают группу
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches('.group-head, .off-fold')) return;
  e.preventDefault();
  if (e.target === offFold) toggleOffFold(); else toggleGroup(e.target.dataset.group);
});
$('#filmList').addEventListener('click', e => {
  if (e.target.closest('.off-fold')) return toggleOffFold();
  const off = e.target.closest('[data-off]');
  if (off) return setPerson(off.dataset.off, { off: !isOff(off.dataset.off) });
  const head = e.target.closest('[data-group]');
  if (head) { if (!e.target.closest('button')) toggleGroup(head.dataset.group); return; }
  const f = state.films.find(x => x.id === e.target.closest('.film')?.dataset.id);
  if (!f || cardClick(e, f)) return;
  if (openId !== f.id) openRow(f.id); else if (!e.target.closest('.fc-bot')) openRow(null);
});

// ---- «Выпадало» ----
const histEls = new Map();
let openHid = null, histSig = null, histT = 0;
function renderHistory() {
  const list = $('#historyList'), hs = state.history.slice(0, 50), v = roomView();
  if (openHid && !hs.some(h => h.hid === openHid)) openHid = null;
  detailHid = openHid; // после своей оценки scene.js зовёт showHist(detailHid)
  setText($('#histCount'), state.history.length ? String(state.history.length) : '');
  const sig = openHid + hs.map(h => h.hid).join(), fresh = sig !== histSig;
  const draw = () => {
    if (!hs.length) { for (const r of histEls.values()) r.remove(); histEls.clear(); setHTML(list, '<p class="note">Пока ничего не выпадало</p>'); return; }
    if (!histEls.size) setHTML(list, '');
    list.__html = null;
    let prev = null;
    for (const h of hs) {
      let row = histEls.get(h.hid);
      if (!row) { row = rowEl('hist', '<button class="bt" data-rate-now>Оценить</button>'); row.dataset.hid = h.hid; histEls.set(h.hid, row); }
      const want = prev ? prev.nextElementSibling : list.firstElementChild;
      if (want !== row) list.insertBefore(row, want);
      prev = row;
      const [po, t1, t2, n1, ac] = row.children, a = avgRating(h);
      paintPic(po.firstElementChild, h.film);
      setText(t1, noHang(h.film.title));
      setText(t2.firstElementChild, timeAgo(h.at));
      setText(n1, a === null ? '' : fmtAvg(a));
      ac.hidden = personOf(h.film) === myPid() || Boolean(h.ratings?.[myPid()]) || noRateMe();
      drawCard(row, h.film, h, openHid === h.hid, v);
    }
    for (const [hid, row] of histEls) if (!hs.some(h => h.hid === hid)) { row.remove(); histEls.delete(hid); }
  };
  if (list.offsetWidth && histSig !== null && (fresh || openHid)) relayout(list, draw, () => { if (fresh && openHid) reveal(list, histEls.get(openHid)); }); else draw();
  histSig = sig;
  // минута на исправление своей оценки кончилась — шкала закрывается
  const h = openHid && hs.find(x => x.hid === openHid), left = h ? rateLeft(h) : 0;
  clearTimeout(histT);
  if (left > 0 && left !== Infinity) histT = setTimeout(renderHistory, left + 300);
}
function openHist(hid) { openHid = hid; renderHistory(); }
$('#historyList').addEventListener('click', e => {
  const h = state.history.find(x => x.hid === e.target.closest('.hist')?.dataset.hid);
  if (!h || (!e.target.closest('[data-rate-now]') && cardClick(e, h.film, h))) return;
  if (openHid !== h.hid) openHist(h.hid); else if (!e.target.closest('.fc-bot')) openHist(null);
});
function showHist(hid) {
  if (openHid === hid && panelShown()) return renderHistory();
  openFilms(); setLp('history'); openHist(hid);
}

// ---- что сейчас нельзя: замки создателя, запреты, идущий прокрут ----
function renderLocks({ spinning, owner }) {
  const banned = Boolean(state.noAdd?.includes(myPid())) && !owner; // создатель запретил этому человеку добавлять
  const why = spinning ? 'Добавить можно после прокрута' : state.elimActive ? 'Добавить можно после выбывания'
    : banned ? 'Создатель закрыл вам добавление' : state.addLock && !owner ? 'Фильмы добавляет создатель' : '';
  $('#addBtn').disabled = $('#quickSearch').disabled = Boolean(why);
  $('#quickSearch').placeholder = why || 'Фильм или ссылка на YouTube'; // причина — в самом поле, поэтому «+» её и открывает
  $('#addOpenBtn').disabled = $('#wheelAddBtn').disabled = spinning;
  if (why) showQuick(false);
  $('#lockWrap').hidden = $('#addLockWrap').hidden = $('#ownerCtl').hidden = !owner;
  $('#spinLockOn').checked = Boolean(state.spinLock);
  $('#addLockOn').checked = Boolean(state.addLock);
  $('#fairOn').checked = state.fair !== false;
  $('#fairOn').disabled = spinning;
  if (spinning) { light(null); if (ringCard) closeModal('#filmModal'); }
}

// ---- карточка у кольца: тот же постер сходит с кольца и встаёт рядом с текстом, закрыли — возвращается ----
let ringCard = null; // { id, pic, img, at, base, out } — pic: постер с отделкой, img: картинка в нём, at: когда открыли, base: место постера в карточке, out: уже возвращается
const ringRect = id => {
  if (wheel.rect) return wheel.rect(id);
  const p = wheelPoint(id); // плоское колесо
  return p && { left: p.x - p.w * 0.06, top: p.y - p.w * 0.09, width: p.w * 0.12, height: p.w * 0.18 };
};
function showDetail(f, fromHistory = false, h = null) {
  if (!f) return;
  if (h) return showHist(h.hid);
  if (ringCard?.id === f.id && !ringCard.out) return drawRing(roomView());
  if (openId === f.id && panelShown()) return redrawFilms();
  // попросили из панели (своя ставка) — раскрываем в ней
  if (panelShown() && $('#filmsPanel').contains(document.activeElement)) { setLp('films'); return openRow(f.id); }
  liftPoster(f);
}
async function liftPoster(f) {
  const box = $('#filmDetail'), back = ringCard?.id === f.id;
  if (!back) {
    wheel.hide?.(null);
    const p = prof(personOf(f));
    box.innerHTML = `<div class="fd-pic${f.poster ? ' with-img' : ''}${finCls(p)}" style="${finVars(p)}${f.poster ? '' : posterStyle(f)}">${f.poster ? `<img src="${esc(pimg(f.poster))}" alt="">` : esc(f.title)}</div><h2>${esc(noHang(f.title))}</h2>${CARD}`;
    box.scrollTop = 0;
    ringCard = { id: f.id, pic: box.firstElementChild, img: box.querySelector('.fd-pic img') };
  }
  const R = ringCard;
  R.out = false; R.at = performance.now();
  fillCard(box, f, null, roomView());
  document.body.classList.add('film-on');
  document.body.classList.remove('panel-on'); // пока открыта карточка, сцена стоит посередине
  wheel.turnTo?.(f.id);
  placeScene();
  wheel.light?.('dim');
  openModal('#filmModal');
  if (back) { wheel.hide?.(f.id); Motion.to(R.pic, { x: 0, y: 0, sx: 1, sy: 1, o: 1 }, { response: 0.5, bounce: 0.12 }); return; }
  R.pic.style.visibility = 'hidden';
  if (f.poster) await Promise.race([R.img.decode().catch(() => {}), new Promise(ok => setTimeout(ok, 400))]);
  if (ringCard !== R || R.out) return;
  const from = ringRect(f.id);
  R.base = R.pic.getBoundingClientRect();
  R.pic.style.visibility = '';
  wheel.hide?.(f.id);
  Motion.to(R.pic, { x: 0, y: 0, sx: 1, sy: 1, o: 1 }, { from: from ? between(from, R.base) : { o: 0, s: 0.96 }, response: 0.5, bounce: 0.12 });
  // на плотных экранах маленькой картинки не хватает
  const big = f.poster && devicePixelRatio * R.base.width > 370 && pimg(f.poster).replace('kp_small', 'kp').replace(/w342(?=%2F|\/)/, 'w780');
  if (big) { const im = new Image(); im.src = big; im.decode().then(() => { R.img.src = big; }, () => {}); }
}
function drawRing(v) {
  if (!ringCard || ringCard.out) return;
  const f = state.films.find(x => x.id === ringCard.id);
  if (f) fillCard($('#filmDetail'), f, null, v); else closeModal('#filmModal'); // удалили
}
$('#filmModal')._beforeClose = () => {
  const R = ringCard, el = $('#filmModal');
  document.body.classList.remove('film-on');
  document.body.classList.toggle('panel-on', $('#filmsPanel').classList.contains('open'));
  const spinning = Boolean(state.spin || spinningSid);
  if (!spinning) wheel.light?.('rest');
  placeScene();
  if (!R) return;
  R.out = true;
  // постер возвращается на место, которое кольцо займёт, когда успокоится. Фильма там уже нет — просто гаснет
  const there = !spinning && state.films.some(f => f.id === R.id) && (wheel.rect && wheel.curId === R.id ? wheel.rect(R.id, true) : ringRect(R.id));
  if (!R.pic.getAnimations().length && !R.pic.style.transform) R.base = R.pic.getBoundingClientRect();
  const go = there && R.base?.width && !reduceMotion ? Motion.to(R.pic, between(there, R.base), { response: 0.5 }) : Motion.to(R.pic, { o: 0 }, { response: 0.2 });
  // core.js спрячет окно через 300 мс, а постер летит дольше: прячем сами, когда он сел. Страница под ним уже живая
  queueMicrotask(() => clearTimeout(el._t));
  go.then(async () => {
    for (let i = 0; there && wheel.rect && i < 40 && R.out; i++) { const r = wheel.rect(R.id); if (!r || Math.abs(r.width - there.width) + Math.abs(r.left - there.left) < 1) break; await new Promise(requestAnimationFrame); }
    if (ringCard !== R || !R.out) return; // передумали и открыли снова
    wheel.hide?.(null);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (ringCard === R && R.out) { ringCard = null; el.hidden = true; $('#filmDetail').innerHTML = ''; } }));
  });
};
// Касание, которое подняло карточку, кончается нажатием уже по ней самой: первые полсекунды своим считается только то,
// что на ней и началось. На window — раньше всех остальных; у нажатий с клавиатуры detail равен нулю
let downOnCard = false;
addEventListener('pointerdown', e => { downOnCard = $('#filmModal').contains(e.target); }, true);
addEventListener('click', e => { if (e.detail && !downOnCard && performance.now() - ringCard?.at < 500 && $('#filmModal').contains(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);
$('#filmDetail').addEventListener('click', e => {
  const f = state.films.find(x => x.id === ringCard?.id);
  if (!f || cardClick(e, f) || !e.target.closest('.fd-pic')) return;
  if (ringCard.out) liftPoster(f); else closeModal('#filmModal');
});

// ---- панель: вырастает из кнопки «Фильмы» и уходит в неё, на телефоне — лист снизу ----
const DOCK = { response: 0.45, bounce: 0.15 }; // та же пружина, что --move у самой панели (films.css)
let sheetT = 0, dockBase = null;
function setSheet(open) {
  const p = $('#filmsPanel'), slim = innerWidth < 768, was = p.hidden;
  if (open === p.classList.contains('open')) return;
  clearTimeout(sheetT);
  p.hidden = false;
  vis($('#sheetScrim'), open);
  // «Фильмы 34» на кнопке и заголовок панели — один предмет, плюс на кнопке и плюс в поле — тоже
  const pairs = slim ? [] : [[$('#filmsLabel'), $('#lpTabs button')], [$('#addOpenBtn svg'), $('.find svg')]];
  const a = $('.br').getBoundingClientRect(), b = p.getBoundingClientRect();
  if (was || pairs.every(([, to]) => !to.style.transform && !to.getAnimations().length)) dockBase = pairs.map(([, to]) => to.getBoundingClientRect());
  if (was) p.style.transition = 'none'; // к начальному месту панель не едет, она в нём стоит
  if (!slim) p.style.setProperty('--from', `inset(${a.top - b.top}px ${b.right - a.right}px ${b.bottom - a.bottom}px ${a.left - b.left}px round 28px)`);
  if (was) { p.offsetWidth; p.style.transition = ''; } // начальное место зафиксировано, дальше — переход
  if (!reduceMotion) pairs.forEach(([from, to], i) => {
    const d = between(from.getBoundingClientRect(), dockBase[i]);
    d.sy = d.sx; // у вкладки поле нажатия выше, чем у надписи на кнопке
    Motion.to(to, open ? { x: 0, y: 0, sx: 1, sy: 1 } : d, { ...(was ? { from: d } : {}), ...DOCK });
  });
  p.classList.toggle('open', open);
  $('#filmsBtn').setAttribute('aria-expanded', String(open));
  $('.br').inert = open; // кнопка лежит под панелью
  document.body.classList.toggle('panel-on', open);
  placeScene();
  if (open) { p.focus({ preventScroll: true }); return; }
  showQuick(false);
  light(null);
  // фокус возвращается на кнопку, только если закрыли с клавиатуры: после мыши пробел крутит колесо, а не открывает панель снова
  const ev = window.event, at = document.activeElement;
  if (ev?.type === 'keydown' || (ev?.type === 'click' && !ev.detail)) $('#filmsBtn').focus({ preventScroll: true }); else if (p.contains(at)) at.blur();
  sheetT = setTimeout(() => { p.hidden = true; pairs.forEach(([, to]) => { to.getAnimations().forEach(x => x.cancel()); to.style.transform = ''; }); }, reduceMotion ? 0 : 480);
}
// add — сразу к полю добавления
function openFilms(add = false) {
  setSheet(true);
  if (add) { setLp('films'); $('#quickSearch').focus({ preventScroll: true }); }
}
$('#filmsBtn').addEventListener('click', () => openFilms());
$('#addOpenBtn').addEventListener('click', () => openFilms(true));
$('#filmsClose').addEventListener('click', () => setSheet(false));
$('#sheetScrim').addEventListener('click', () => setSheet(false));
// шаг назад по Esc (closeTop в scene.js): выдача — раскрытый фильм — панель
function panelBack() {
  if (!qr.hidden) showQuick(false);
  else if (openId && !$('#filmList').closest('[hidden]')) openRow(null);
  else if (openHid && !$('#historyList').closest('[hidden]')) openHist(null);
  else setSheet(false);
}

// вкладки панели: фильмы и уже выпавшие. Новая приходит со своей стороны
function setLp(tab) {
  const next = $(`.lp-pane[data-lpp="${tab}"]`);
  if (!next.hidden) return;
  $$('#lpTabs button').forEach(b => { const on = b.dataset.lp === tab; b.classList.toggle('on', on); setAttr(b, 'aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  $$('.lp-pane').forEach(x => { x.hidden = x !== next; });
  showQuick(false);
  if (reduceMotion) next.animate([{ opacity: 0 }, { opacity: 1 }], 120);
  else next.animate([{ opacity: 0, translate: `${tab === 'history' ? 24 : -24}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 280, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}
$('#lpTabs').addEventListener('click', e => { const b = e.target.closest('[data-lp]'); if (b) setLp(b.dataset.lp); });
$('#lpTabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  setLp(e.key === 'ArrowRight' ? 'history' : 'films');
  $('#lpTabs .on').focus();
});

// лист на телефоне уходит вниз за пальцем: за шапку — всегда, за список — когда он прокручен до верха
{
  const p = $('#filmsPanel');
  let y = 0, x = 0, t = 0, d = 0, can = false, on = false;
  p.addEventListener('touchstart', e => {
    const box = e.target.closest('.film-list, .history-list, #quickResults');
    can = innerWidth < 768 && e.touches.length === 1 && !(box?.scrollTop > 0); on = false; d = 0;
    ({ clientX: x, clientY: y } = e.touches[0]);
  }, { passive: true });
  p.addEventListener('touchmove', e => {
    if (!can) return;
    const dy = e.touches[0].clientY - y;
    if (!on) {
      if (Math.abs(e.touches[0].clientX - x) > 10 || dy < -6) { can = false; return; }
      if (dy < 6) return;
      on = true; y += dy; t = e.timeStamp; p.style.transition = 'none';
      return;
    }
    if (e.cancelable) e.preventDefault();
    d = Math.max(0, dy);
    p.style.translate = `0 ${d}px`;
  }, { passive: false });
  const end = e => {
    if (!on) return;
    on = can = false;
    p.style.transition = '';
    p.offsetWidth;
    p.style.translate = '';
    if (d > 140 || d / Math.max(1, e.timeStamp - t) > 0.5) setSheet(false);
  };
  p.addEventListener('touchend', end);
  p.addEventListener('touchcancel', end);
}

// ---- добавление: одиночный фильм — полем над списком, несколько — окном «Списком» ----
$('#addBtn').addEventListener('click', () => {
  openModal('#addModal');
  setTimeout(() => { if (!$('#bulkEdit').hidden) $('#bulkInput').focus({ preventScroll: true }); }, 120);
});

const normTitle = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
// один и тот же фильм — та же проверка, что на сервере
const sameFilm = (f, r) => Boolean(r.sourceId && f.sourceId === r.sourceId) || (normTitle(f.title) === normTitle(r.title) && (f.year || '') === (r.year || ''));

let searchSeq = 0, lastResults = [];
async function search(q, box) {
  const seq = ++searchSeq;
  let results = [];
  const ytLink = /youtu\.?be/i.test(q); // ссылка на ролик: сервер вернёт его как вариант для колеса, ключ сервиса фильмов не нужен
  if (provider !== 'none' || ytLink) {
    if (!box.firstElementChild) box.innerHTML = '<p class="note">Ищу…</p>'; // прежняя выдача остаётся, пока идёт новая
    try { results = (await api('/search?q=' + encodeURIComponent(q) + srcParam())).results; }
    catch (e) { if (seq === searchSeq) { box.innerHTML = `<p class="note">${esc(e.message)}</p>`; if (ytLink) return; } }
  }
  if (seq !== searchSeq) return;
  lastResults = results;
  const watched = watchedIds();
  const mark = r => { const f = state.films.find(x => sameFilm(x, r)); return f ? `<em>${watched.has(f.id) ? 'уже смотрели' : `уже есть${ICON.heart}`}</em>` : ''; }; // дубль станет голосом
  box.innerHTML = results.map((r, i) => `<button class="res" data-i="${i}"><i class="pic" style="${posterStyle(r)}">${r.poster ? '' : initial(r.title)}</i><span class="res-t"><b>${esc(r.title)}</b><span>${[r.year, r.original !== r.title && r.original, r.rating && `рейтинг ${r.rating}`, r.source === 'youtube' && 'ролик с YouTube'].filter(Boolean).map(esc).join(', ')}</span></span>${mark(r)}</button>`).join('')
    + (ytLink ? '' : `<button class="res" data-manual><i class="pic">${ICON.plus}</i><span class="res-t"><b>Добавить «${esc(q)}»</b><span>${results.length ? 'Без постера и описания' : provider === 'none' ? 'Без постера и описания' : 'Не нашлось, добавится без постера'}</span></span>${mark({ title: q })}</button>`);
}

// выдача растёт из самого поля
const qr = $('#quickResults'), qs = $('#quickSearch');
function showQuick(on) {
  if (on === qs.closest('.find').classList.contains('wide')) return;
  qs.closest('.find').classList.toggle('wide', on);
  setAttr(qs, 'aria-expanded', String(on));
  clearTimeout(showQuick.t);
  if (on) qr.hidden = false; else showQuick.t = setTimeout(() => { qr.hidden = true; }, 200);
  placeQuick();
}
// не ниже панели и не под клавиатурой телефона
function placeQuick() {
  if (qr.hidden) return;
  const view = window.visualViewport, low = Math.min($('#filmsPanel').getBoundingClientRect().bottom - 12, view ? view.offsetTop + view.height - 12 : innerHeight);
  qr.style.maxHeight = `${Math.max(140, low - qs.getBoundingClientRect().bottom)}px`;
}
window.visualViewport?.addEventListener('resize', placeQuick);
let quickTimer = null;
qs.addEventListener('input', () => {
  clearTimeout(quickTimer);
  const q = qs.value.trim();
  if (q.length < 2) { searchSeq++; showQuick(false); qr.innerHTML = ''; return; }
  quickTimer = setTimeout(() => { showQuick(true); search(q, qr).then(placeQuick); }, 300);
});
qs.addEventListener('focus', () => { if (qr.innerHTML && qs.value.trim().length > 1) showQuick(true); });
qs.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); if (!qr.hidden) qr.querySelector('.res')?.click(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); qr.querySelector('.res')?.focus(); }
});
qr.addEventListener('keydown', e => {
  const items = [...qr.querySelectorAll('.res')], i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? qs : items[i - 1]).focus(); }
});
document.addEventListener('click', e => { if (!qr.hidden && !e.target.closest('.find')) showQuick(false); });
addEventListener('resize', placeQuick);

let adding = null; // что добавляем и откуда полетит постер: { film, rect }
qr.addEventListener('click', async e => {
  const b = e.target.closest('.res');
  if (!b || adding) return;
  const film = b.dataset.manual !== undefined ? { title: qs.value.trim() } : lastResults[b.dataset.i];
  const done = () => { qs.value = ''; qr.innerHTML = ''; showQuick(false); if (innerWidth < 768) qs.blur(); else qs.focus({ preventScroll: true }); };
  // уже есть: показываем его карточку и отдаём ему голос, как это сделал бы сервер
  const dup = state.films.find(x => sameFilm(x, film));
  if (dup) { done(); openRow(dup.id); if (!iVoted(dup) && !watchedIds().has(dup.id)) setTimeout(giveVote, 420, dup); return; } // сердечко — когда список встанет
  adding = { film, rect: b.querySelector('.pic').getBoundingClientRect() };
  try {
    const r = await api(`/rooms/${roomId}/films`, { method: 'POST', body: { ...film, by: me.name, cid: me.cid } });
    done();
    if (!r.added.length) toast(`«${film.title}» уже есть`);
    setTimeout(() => { adding = null; }, 1500); // постер полетит, когда придёт новое состояние комнаты (renderFilms)
  } catch (err) { adding = null; toast(err.message, true); }
});
let landing = null; // новый фильм, которого на кольце ещё нет: его постер в полёте
// выбранный постер летит из выдачи в первую строку списка, а оттуда садится на кольцо
function landAdded(f, row) {
  const { rect } = adding, pic = picEls.get(f.id);
  adding = null;
  const live = activeFilms().some(x => x.id === f.id);
  if (reduceMotion || !row.width || !f.poster) { if (live) wheel.turnTo?.(f.id); return; }
  if (live && wheel.rect) { wheel.hide(f.id); landing = f.id; }
  if (live) wheel.turnTo?.(f.id);
  const ring = live && innerWidth >= 768 && wheel.rect?.(f.id, true), end = ring || row;
  const el = mkEl(`<img class="fly-pic" src="${esc(pimg(f.poster))}" alt="">`);
  pic.style.visibility = 'hidden';
  flyFrom(el, rect, end, { response: 0.4 }, between(row, end));
  setTimeout(async () => {
    pic.style.visibility = '';
    if (ring) {
      await Motion.to(el, { x: 0, y: 0, sx: 1, sy: 1 }, { response: 0.6 });
      for (let i = 0; i < 90 && !wheel.images.get(pimg(f.poster))?.ok; i++) await new Promise(requestAnimationFrame); // постер кольца ещё грузится
    }
    if (landing === f.id) { landing = null; if (!ringCard && !state.spin) wheel.hide?.(null); }
    requestAnimationFrame(() => requestAnimationFrame(() => el.remove()));
  }, 380);
}

// ---- добавление списком: поиск по каждой строке, затем проверка ----
// choice: индекс найденного варианта, 'raw' (как есть) или 'skip' (не добавлять)
let bulk = [];

function showBulkReview(on) {
  $('#bulkEdit').hidden = on;
  $('#bulkReview').hidden = !on;
}

$('#bulkBtn').addEventListener('click', async () => {
  const lines = [...new Set($('#bulkInput').value.split('\n').map(s => s.trim()).filter(Boolean))].slice(0, 60);
  if (!lines.length) return $('#bulkInput').focus();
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
  $('#bulkSummary').textContent = missing ? `Не нашлось: ${missing}` : `Нашлись все ${bulk.length}`;
  $('#bulkAdd').disabled = !count;
  $('#bulkAdd').textContent = count ? `Добавить ${count} ${plural(count, 'фильм', 'фильма', 'фильмов')}` : 'Нечего добавлять';
  const top = $('#bulkRows').scrollTop;
  $('#bulkRows').innerHTML = bulk.map((it, i) => {
    const pick = typeof it.choice === 'number' ? it.results[it.choice] : null;
    const skip = it.choice === 'skip', title = pick ? pick.title : it.query;
    const sub = skip ? 'Не добавится'
      : pick ? [pick.year, pick.original, normTitle(pick.title) !== normTitle(it.query) && `по запросу «${it.query}»`].filter(Boolean).map(esc).join(', ')
      : it.results.length ? 'Как есть, без постера' : 'Не нашлось, добавится без постера';
    return `<div class="bulk-row${skip ? ' skip' : ''}" data-i="${i}">
      <div class="bulk-line"><i class="pic" style="${posterStyle(pick || { title })}">${pick?.poster ? '' : initial(title)}</i><span class="res-t"><b>${esc(title)}</b><span>${sub}</span></span><button class="bt" data-toggle aria-expanded="${it.open}">${it.open ? 'Готово' : 'Изменить'}</button></div>
      ${it.open ? `<div class="bulk-opts">
        ${it.results.map((r, j) => `<button class="bulk-alt${it.choice === j ? ' on' : ''}" data-pick="${j}"><i class="pic" style="${posterStyle(r)}">${r.poster ? '' : initial(r.title)}</i><span class="res-t"><b>${esc(r.title)}</b><span>${[r.year, r.original].filter(Boolean).map(esc).join(', ')}</span></span></button>`).join('')}
        <div class="bulk-more"><input class="fld" value="${esc(it.query)}" aria-label="Другое название" placeholder="Другое название"><button class="bt" data-research>Искать</button></div>
        <div class="bulk-more"><button class="bt${it.choice === 'raw' ? ' on' : ''}" data-raw>Как есть</button><button class="bt${skip ? ' on' : ''}" data-skip>Не добавлять</button></div>
      </div>` : ''}
    </div>`;
  }).join('');
  $('#bulkRows').scrollTop = top;
}

async function researchBulk(i, row) {
  const it = bulk[i];
  const q = row.querySelector('.bulk-more input').value.trim();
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
  if (e.key !== 'Enter' || !e.target.closest('.bulk-more input')) return;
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

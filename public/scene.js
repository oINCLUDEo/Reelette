'use strict';
// Сцена комнаты: кольцо, название под меткой, «Крутить» с вариантами, капсула сверху, прокрут, победитель, выбывание, оценка
// и всё, что летит поверх. Стили — room.css, разметка — область «СЦЕНА» в room.html. Логика и данные — room.js:
// он зовёт renderScene(v) на каждое обновление (v — roomView()) и остальные функции по событиям.

// ---------- форма плашки: раскладка новая сразу, а видимый край доезжает пружиной (только clip-path) ----------
const EDGE = { response: 0.42, bounce: 0 };
// край едет от from к to; прервали — продолжает с того же места и с той же скоростью. Вернёт функцию, включающую движение на узле:
// их два — сама плашка и подложка прежнего размера под ней (её видно, пока плашка сжимается)
function edge(el, from, to) {
  const E = el._edge ||= {}, now = performance.now(), T = Motion.calm() ? 1 : 700, N = 40;
  for (const k of ['left', 'top', 'right', 'bottom']) {
    const n = E[k] ||= Motion.num(from[k], EDGE);
    n.to(to[k], n.moving(now) ? {} : { from: from[k], vel: 0 }, now);
  }
  return (node, rad) => {
    const R = node.getBoundingClientRect(), at = (k, i) => E[k].at(now + T * i / N), px = x => `${x.toFixed(2)}px`;
    return node.animate(Array.from({ length: N + 1 }, (_, i) => ({ clipPath: `inset(${px(at('top', i) - R.top)} ${px(R.right - at('right', i))} ${px(R.bottom - at('bottom', i))} ${px(at('left', i) - R.left)} round ${rad}px)` })), { duration: T });
  };
}
// change() меняет содержимое плашки. keep — строки остались на месте: проявляются только новые
function reshape(el, change, keep = false) {
  const a = el.hidden ? null : el.getBoundingClientRect(), gone = new Set([...el.children].filter(c => c.hidden)), was = el._was ||= [];
  const ghost = deep => {
    const n = el.cloneNode(deep); n.removeAttribute('id'); n.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    n.inert = true; was.push(n);
    Object.assign(n.style, { inset: 'auto', left: 0, top: 0, translate: 'none', transform: 'none', width: `${a.width}px`, height: `${a.height}px`, margin: 0 });
    return n;
  };
  const put = n => { const p = n.getBoundingClientRect(); n.style.left = `${a.left - p.left}px`; n.style.top = `${a.top - p.top}px`; };
  while (was.length) was.pop().remove();
  const plate = a && ghost(false), old = a && !keep && ghost(true);
  change();
  const b = el.hidden ? null : el.getBoundingClientRect(), done = () => { plate.remove(); old && old.remove(); };
  if (!a) { if (b) Motion.to(el, { y: 0, o: 1 }, { from: { y: -12, o: 0 }, response: 0.35 }); return; }
  if (!b) { el.after(old); put(old); old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).onfinish = done; return; }
  el.before(plate); put(plate);
  const run = edge(el, a, b);
  run(el, 24); run(plate, 24).onfinish = done;
  if (old) { // прежние слова гаснут поверх новой плашки
    old.style.background = 'none'; el.after(old); put(old);
    old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
  }
  for (const c of el.children) if (!c.hidden && (!keep || gone.has(c))) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 80, fill: 'backwards' });
}

// ---------- метка щёлкнула на границе: звук и толчок плоской метки ----------
const TICK_FRAMES = [{ transform: 'translateX(-50%)' }, { transform: 'translateX(-50%) rotate(-14deg)', offset: 0.4 }, { transform: 'translateX(-50%)' }];
function tick() {
  // WAAPI, а не класс: снять и вернуть класс значило бы читать раскладку на каждом секторе
  if (!wheel.rect && !reduceMotion) $('#pointer').animate(TICK_FRAMES, { duration: 140, easing: 'ease-out' });
  if (settings.sound) Sfx.tick();
}

// ---------- место кольца: середина места, свободного от того, что открыто справа (фильмы, настройки) и слева (плеер, настройки из меню комнаты);
// название и капсула едут туда же: --side — на сколько справа занято больше, чем слева, --free — сколько осталось ----------
let sideNow = 0, freeNow = innerWidth;
function placeScene() {
  const W = innerWidth, H = innerHeight, slim = W < 768, B = document.body, low = H < 560, has = c => B.classList.contains(c);
  const drama = B.matches('.drama:not(.drama-out)'); // идёт заставка: она опустила кольцо и вернёт его сама, название спрятано (modes/show.js)
  // панель фильмов на прокруте не видна и места не занимает
  const dlg = W >= 1200 && modalStack.find(m => m.matches('.side')), toLeft = Boolean(dlg) && dlg.classList.contains('left');
  const right = W < 1200 ? 0 : dlg && !toLeft || has('panel-on') && (win || !has('cine')) ? 416 : 0, left = W < 1200 ? 0 : toLeft ? 416 : plOpen ? 376 : 0;
  const side = right - left, room = freeNow = W - right - left;
  B.style.setProperty('--free', `${room}px`);
  if (side !== sideNow) {
    // та же пружина, что у камеры в lantern.js (0,6 с): слово под постером не отстаёт от постера
    const dx = (side - sideNow) / 2; sideNow = side;
    B.style.setProperty('--side', `${side}px`);
    if (!drama) for (const s of ['.under', '#capsule', ...(wheel.rect ? [] : ['#wheelBox'])]) Motion.to($(s), { x: 0 }, { from: { x: dx }, response: 0.6 });
  }
  const line = Math.min(64, Math.max(44, W * 0.023)) * 1.1; // строка названия (--t44)
  // снизу вверх: поле, «Крутить», отступ, строка об авторе, название, просвет до метки
  const under = slim ? 88 + 56 + 16 + 32 + 62 + 16 : low ? 24 + 56 + 12 + 32 + 31 + 20 : 24 + 64 + 24 + 32 + line + 24;
  wheel.layout?.({ cx: (W - side) / 2, width: slim ? W * 1.9 : Math.min(room * 0.92, H * 1.75),
    ...(!drama && { bottom: H - under, frontHeight: Math.max(low ? 120 : 180, Math.min(460, H * 0.36)), top: slim ? 132 : Math.max(84, H * 0.1) }) });
  $('#current').classList.toggle('long', isLong($('#currentTitle').textContent));
  if (win?.el) { const x = win.el.offsetLeft + win.el.offsetWidth / 2, r = placeWin(), dx = x - r.left - r.width / 2; if (Math.abs(dx) > 1) Motion.to(win.el, { x: 0 }, { from: { x: dx }, response: 0.6 }); }
}
// название не влезет в строку крупным: шрифт поменьше (room.css .long). На широком экране буква — примерно 23px
const isLong = text => text.length > (innerWidth < 768 ? 40 : Math.min(34, freeNow / 23));
addEventListener('resize', () => { if (wheel) placeScene(); });
// нажали постер на кольце: передний открывает карточку, любой другой подъезжает к метке
function pickFilm(it, front) {
  if (win) return;
  if (front) showDetail(state.films.find(f => f.id === it.id)); else wheel.turnTo(it.id);
}

// ---------- название под меткой ----------
// На прокруте название идёт вслед за меткой: быстро — просто меняется, на последних фильмах и под рукой перекатывается в сторону хода
let fast = false, liveAt = 0;
function setFast(on) {
  if (on === fast) return;
  fast = on;
  $('#now').classList.toggle('fast', on);
}
function showCurrent(it) {
  const run = wheel.anim, was = fast;
  // меньше трёх фильмов в секунду — название успевают прочитать
  if (run) setFast(!run.nudge && !(wheel.speed * wheel.items.length < 3 && performance.now() - run.start > run.dur * 0.2)); else setFast(false);
  if (run && performance.now() - run.start > run.wait) outShown = false; // тронулось: название прошлого выбывшего уступает место
  if (fast) {
    // чаще 18 раз в секунду буквы сливаются, а странице это лишняя работа
    if (!it || outShown || win || performance.now() - liveAt < 55) return;
    liveAt = performance.now();
    $('#current').classList.remove('out', 'long'); $$('.roll-old').forEach(n => n.remove());
    setText($('#currentTitle'), noHang(it.title));
    return;
  }
  $('#shelf .on')?.classList.remove('on');
  if (it) $(`#shelf [data-id="${CSS.escape(it.id)}"]`)?.classList.add('on');
  markHot(it?.id);
  if (outShown || win) return;
  if (!winHold && !activeFilms().length) it = null; // последние постеры ещё тают, но крутить уже нечего
  setCurrent(it ? it.title : emptyText(), { still: was });
  updateNow(it);
}
// под меткой пусто: почему
function emptyText() {
  if (!state || activeFilms().length) return ' ';
  if (!state.films.length) return 'Колесо пустое';
  if (state.eliminated.length) return 'Все выбыли';
  if (state.films.every(f => isOff(personOf(f)))) return 'Сегодня никто не участвует';
  return filtersCut() ? 'Ничего не подошло под фильтры' : 'Все фильмы уже выпали';
}
const filtersCut = () => { const seen = watchedIds(); return Boolean(state.filters?.on) && state.films.some(f => !seen.has(f.id) && !isOff(personOf(f)) && !matchesFilters(f)); };

// лицо и имя автора: нажатие открывает профиль
const byHtml = (f, label) => { const pid = personOf(f), name = f.addedBy || 'Без имени'; return `<button class="by" data-person="${esc(pid)}" data-name="${esc(name)}">${avaHtml(pid, name, prof(pid), avatarFor(pid), 'ava')}<span>${label || esc(name)}</span></button>`; };
const metaHtml = (f, parts, label) => byHtml(f, label) + parts.filter(Boolean).map(x => `, ${esc(x)}`).join('');
function updateNow(it) {
  if (win) return;
  const f = it && state ? state.films.find(x => x.id === it.id) : null, vote = $('#nowVote'), meta = $('#nowMeta');
  vote.hidden = !f;
  if (!f) { setHTML(meta, ''); return; }
  const active = activeFilms(), W = chanceWeights(active), total = active.reduce((a, x) => a + (W.get(x.id) || 0), 0);
  const ch = total ? (W.get(f.id) || 0) / total : 0, mine = iVoted(f), nv = String((f.votes || []).length || '');
  const html = metaHtml(f, [f.year, f.runtime && fmtRuntime(f.runtime), ch && active.length > 1 && `${(ch * 100).toFixed(ch < 0.1 ? 1 : 0).replace('.', ',')} %`]);
  if (meta.__html !== html && meta.dataset.id !== f.id && !reduceMotion) meta.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  setHTML(meta, html);
  const n = vote.lastElementChild;
  // голос дошёл: сердце бьётся один раз
  if (vote.dataset.id === f.id && n.textContent !== nv && !reduceMotion) vote.firstElementChild.animate([{ scale: '1' }, { scale: '1.3', offset: 0.35 }, { scale: '1' }], { duration: 360, easing: 'ease-out' });
  meta.dataset.id = vote.dataset.id = f.id;
  setText(n, nv);
  setAttr(vote, 'aria-pressed', String(mine));
  setAttr(vote, 'aria-label', mine ? 'Снять свой голос' : 'Отдать голос этому фильму');
}
$('#nowVote').addEventListener('click', () => { if (wheel.curId) voteFilm(wheel.curId); });

let outShown = false, outTimer = null;
// out — зачёркнутое название выбывшего; still — сменить без движения
function setCurrent(text, { out = false, still = false } = {}) {
  text = noHang(text);
  const h = $('#current'), el = $('#currentTitle'), was = h.classList.contains('out');
  if (el.textContent === text && was === out) return;
  const dress = () => { h.classList.toggle('out', out); h.classList.toggle('long', isLong(text)); };
  if (el.textContent === text) return dress();
  // выбывшее уходит вниз, вслед за своим постером; обычная смена — в сторону хода кольца
  const d = Math.sign(wheel.vel || 1) || 1;
  roll(el, text, was && !out ? [0, 0.5] : [d * 1.2, 0], still, dress);
}
// одно значение сменяет другое: старое уходит на (x, y) em, новое приходит с другой стороны. Смены чаще анимации — текст меняется сразу
function roll(el, text, [x, y], still = false, change) {
  if (el.textContent === text) return;
  const now = performance.now(), dur = Math.min(420, (now - (el._rollAt || 0)) * 0.85);
  el._rollAt = now;
  el.parentNode.querySelectorAll('.roll-old').forEach(n => n.remove());
  // отменяем только свои анимации: getAnimations() на каждой смене заставлял браузер пересчитать стили всей страницы
  (el._anims || []).forEach(a => a.cancel());
  el._anims = [];
  if (still || reduceMotion || dur < 150 || !el.textContent.trim() || !el.offsetParent) { el.textContent = text; change?.(); return; }
  const old = el.cloneNode(true), cs = getComputedStyle(el), to = k => `translate(${x * k}em, ${y * k}em)`;
  old.removeAttribute('id'); old.classList.add('roll-old'); old.setAttribute('aria-hidden', 'true');
  // от середины: новое слово другой ширины, и левый край строки сейчас сдвинется
  Object.assign(old.style, { left: `calc(50% - ${el.offsetWidth / 2}px)`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, fontSize: cs.fontSize, color: cs.color, textDecoration: cs.textDecoration });
  el.after(old);
  el.textContent = text; change?.();
  old.animate([{ transform: 'none', opacity: 1 }, { transform: to(1), opacity: 0 }], { duration: dur * 0.45, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' }).onfinish = () => old.remove();
  el._anims.push(el.animate([{ transform: to(-1), opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: dur * 0.65, delay: dur * 0.35, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' }));
}
const onLeft = (a, b) => { const x = g => (wheel.rect ? wheel.rect(g.id) : wheelSpot(g.id))?.left ?? 0; return x(a) < x(b); };
function flashOut(f, more = []) {
  outShown = true;
  setFast(false);
  setCurrent(more.length > 1 ? `${f.title} и ещё ${more.length}` : more.length ? (onLeft(more[0], f) ? [more[0], f] : [f, more[0]]).map(x => x.title).join(' и ') : f.title, { out: true });
  clearTimeout(outTimer);
  outTimer = setTimeout(clearOut, 1800);
}
function clearOut() {
  clearTimeout(outTimer);
  if (!outShown) return;
  outShown = false;
  if (!curSpin || curSpin.startedAt > Date.now() + serverOffset) showCurrent(wheel.items[wheel.currentIndex()]);
}

// ---------- прокрут: свет уходит в лампу, интерфейс гаснет (room.css body.cine), мышь возвращает его на 2 с ----------
function setStage(stage) { // этап выбывания: mid, top, semi, final или null
  if (stage) document.body.dataset.stage = stage; else delete document.body.dataset.stage;
}
let peekTimer = null, mx = 0, my = 0, ax = 0, ay = 0, cineAt = -1e9, stood = false; // stood — кольцо уже на экране
function setCine(on) {
  const c = document.body.classList, was = c.contains('cine');
  if (!on && !stood) { Promise.resolve(wheel.ready).then(() => { if (!stood) { stood = true; render(); } }); return; } // вошли в комнату: кнопки не раньше кольца
  if (!on && (win || winHold || winT)) return; // колесо встало, ждём или показываем победителя: свет вернётся вместе с его уходом
  if (on && curSpin) {
    setFast(true); setOpts(false); rateOpen = null;
    if (phone()) clearStage(); // на телефоне лист и плеер закрывают весь прокрут
    // зашли посреди прокрута: сразу тёмный зал, без показа, как он гаснет
    if (wheel.mode === 'rest' && Date.now() + serverOffset - curSpin.startedAt > 700) { wheel.light('spin'); wheel.settle(); }
  }
  if (on === was) return;
  if (on) { ax = mx; ay = my; cineAt = performance.now(); } // дрожь руки после клика по «Крутить» не считается
  else wheel?.light?.('rest'); // гаснет сцена сама, на прокруте, а разжечь её просим мы
  c.toggle('cine', on);
  if (!on) { clearTimeout(peekTimer); c.remove('peek'); goAnims.forEach(a => a.cancel()); goAnims = []; }
  if (!on && cineAt < 0) Motion.to($('#now'), { o: 1 }, { from: { o: 0 }, response: 0.5 }); // вошли в комнату: название проявляется вместе с кнопками
  syncUi();
  if (!on && sheetBack) { sheetBack = false; setSheet(true); document.activeElement?.blur(); }
  if (wheel) placeScene();
}
// чего не видно, туда не попасть и клавишей Tab: «Крутить» на прокруте, углы и панель фильмов — пока их не вернула мышь.
// Кто пишет в чат, у того угол остаётся на экране (room.css), поэтому и живым
function syncUi() {
  const c = document.body.classList, cine = c.contains('cine');
  $('#spinRow').inert = cine;
  for (const el of $$('.ui')) el.inert = cine && !c.contains('peek') && !el.matches(':has(:focus-visible)') || el.matches('.br') && $('#filmsPanel').classList.contains('open');
}
document.addEventListener('focusout', () => { if (document.body.classList.contains('cine')) setTimeout(syncUi); });
// лист фильмов и плеер уступают место сцене. На широком экране панель вернётся, когда загорится свет (setCine)
let sheetBack = false;
function clearStage() {
  if (plOpen) setPlayer(false);
  if ($('#filmsPanel').classList.contains('open')) { sheetBack = !phone(); setSheet(false); }
  if (document.activeElement?.closest('.ui')) document.activeElement.blur(); // фокус вернулся на кнопку в углу, а угол сейчас погаснет
  syncUi();
}
function peek() {
  if (!state || !document.body.classList.contains('cine')) return; // комната ещё не пришла: показывать нечего
  document.body.classList.add('peek'); syncUi();
  clearTimeout(peekTimer);
  peekTimer = setTimeout(function hide() {
    if (document.querySelector('.ui:hover, .pop:not([hidden])')) peekTimer = setTimeout(hide, 800);
    else { document.body.classList.remove('peek'); syncUi(); }
  }, 2000);
}
document.addEventListener('pointermove', e => {
  mx = e.clientX; my = e.clientY;
  if (Math.hypot(mx - ax, my - ay) > 30) { ax = mx; ay = my; peek(); }
}, { passive: true });
document.addEventListener('pointerdown', peek, { passive: true });
syncUi(); // комната открывается тёмной (body.cine в room.html), интерфейс проявляется вместе с кольцом: cine снимает render

// старт: кнопка сжимается в искру, искра уходит в лампу. В серии кнопки на экране уже нет — нет и искры
let goAnims = []; // держат кнопку сжатой до конца прокрута (setCine)
function launchFx() {
  wheel.light?.('spin');
  if (reduceMotion || performance.now() - cineAt > 400) return;
  const b = $('#spinBtn'), o = $('#spinOptBtn'), r = b.getBoundingClientRect(), dot = 22;
  // обе половины стягиваются в точку посередине «Крутить»: строка гаснет только после этого (room.css body.cine .spin-row)
  const pull = (n, x) => goAnims.push(n.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${x}px) scale(${dot / n.offsetWidth}, ${dot / n.offsetHeight})`, opacity: 1, offset: 0.8 }, { transform: `translateX(${x}px) scale(.05)`, opacity: 0 }], { duration: 150, easing: 'cubic-bezier(.5, 0, .75, .4)', fill: 'forwards' }));
  pull(b, 0); if (!o.hidden) pull(o, r.left + r.width / 2 - o.offsetLeft - o.parentNode.getBoundingClientRect().left - o.offsetWidth / 2);
  goAnims.push(b.lastElementChild.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 70, fill: 'forwards' }));
  if (wheel.spark) setTimeout(() => wheel.spark(r.left + r.width / 2, r.top + r.height / 2), 120);
}
let landedAt = -1e9;
// остановка: название подаётся вперёд вместе с лампой
function landFx() {
  if (reduceMotion) return;
  wheel.land();
  const ct = $('#currentTitle');
  (ct._anims ||= []).push(ct.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.045)', offset: 0.25 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.2, .8, .2, 1)' }));
}
// колесо встало или прокрут отменён
function spinSettled() {
  landedAt = performance.now();
  if (winHold) wheel.light?.('focus'); // кадры отстали, прокрут оборвал room.js: до выхода победителя зал остаётся тёмным
  setFast(false);
  showCurrent(wheel.items[wheel.currentIndex()]);
  // итог сервер присылает чуть позже остановки; не пришёл — свет возвращается сам
  if (curSpin && !winHold && (curSpin.mode !== 'elimination' || curSpin.stage === 'final')) { clearTimeout(winT); winT = setTimeout(() => { winT = 0; if (!winHold) { setCine(false); render(); } }, 2500); }
}

// ---------- место фильма на экране ----------
// середина фильма на колесе, без id — под меткой; w подобрана так, что постер — 12% колеса (нужна и modes/show.js)
function wheelPoint(id) {
  if (wheel.rect) {
    const p = wheel.rect(id || wheel.curId);
    return p && { x: p.left + p.width / 2, y: p.top + p.height / 2, w: p.width / 0.12 };
  }
  const box = $('#wheelBox');
  if (!box.offsetParent) return null;
  const r = box.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const d = r.width / 2 * 0.9 * 0.6; // R колеса — 0,9 полуширины холста (wheel.js geom)
  if (!id) return { x: cx, y: cy - d, w: r.width };
  let acc = 0;
  for (const it of wheel.items) {
    if (it.id === id) {
      const a = -Math.PI / 2 + ((acc + it.w / 2) / wheel.total + wheel.rot) * Math.PI * 2;
      return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, w: r.width };
    }
    acc += it.w;
  }
  return null;
}
// прямоугольник постера, с которого он снимается с кольца
function posterAt(id) {
  if (wheel.rect) {
    const r = wheel.rect(id);
    return r && Math.abs(r.width * 1.5 / r.height - 1) < 0.08 ? r : wheel.rect(id, true); // не под меткой — стоит боком, берём место под меткой
  }
  const p = wheelPoint(id) || wheelPoint() || { x: innerWidth / 2, y: innerHeight / 2, w: 600 }, w = p.w * 0.16;
  return { left: p.x - w / 2, top: p.y - w * 0.75, width: w, height: w * 1.5 };
}
// постер страницей вместо нарисованного на холсте: та же картинка, поверх неё проявляется крупная
function posterEl(f, r) {
  const p = prof(personOf(f)), el = mkEl(`<div class="po-big${finCls(p)}" style="${finVars(p)}${posterStyle(f)}"></div>`);
  if (f.poster) {
    const im = new Image(), u = pimg(f.poster); im.alt = ''; el.append(im);
    im.onload = () => im.classList.add('on'); im.onerror = () => im.remove();
    im.src = u.replace('kp_small', 'kp').replace(/w342(?=%2F|\/)/, 'w780');
  } else if (wheel.titled) { const c = document.createElement('canvas'); c.width = 480; c.height = 720; wheel.titled(c.getContext('2d'), f.title, 480, 720); el.append(c); c.className = 'on'; }
  else el.innerHTML = `<b>${esc(f.title)}</b>`;
  setRect(el, r);
  return el;
}
const setRect = (el, r) => Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
// какой сдвиг и масштаб ставят прямоугольник b на место a
const shift = (a, b) => ({ x: a.left + a.width / 2 - b.left - b.width / 2, y: a.top + a.height / 2 - b.top - b.height / 2, s: a.width / b.width });

// ---------- выбыл: чем фильм уходит, выбирает сервер (spin.way), поэтому у всех на экране одно и то же. Сами материалы — modes/fx.js ----------
const fxOn = () => !reduceMotion && Boolean(window.Fx?.ok());
const seedOf = t => { let n = 7; for (const ch of String(t)) n = (n * 31 + ch.charCodeAt(0)) >>> 0; return (n % 9973) / 9973; };
const filmOf = id => state.films.find(f => f.id === id);
// картинка 2:3 для фильма, который стоит не у метки или его на колесе нет; big — уже загруженная крупная
function coverOf(f, big) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), small = f.poster && wheel.images.get(pimg(f.poster)), im = big || (small?.ok ? small : null), w = c.width = big ? 480 : 240, h = c.height = w * 1.5;
  if (im) { const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = Math.max(w / iw, h / ih); g.drawImage(im, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k); }
  else if (wheel.titled) wheel.titled(g, f.title, w, h); else { g.fillStyle = '#35509A'; g.fillRect(0, 0, w, h); }
  return c;
}
const lampSpot = () => { if (wheel.lampAt) return wheel.lampAt(); const b = $('#wheelBox').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
const hideOn = (id, on = true) => { if (!wheel.hide) return; const h = new Set(wheel.hidden || []); if (on) h.add(id); else h.delete(id); wheel.hide(h.size ? [...h] : null); };
// фильм уходит прямо с колеса: у метки — ровно таким, каким его видно, в глубине кольца (ring) — картинкой по его четырём углам
function vanish(f, way, { ring = false, ...opt } = {}) {
  let spot;
  if (wheel.rect) {
    if (ring) spot = { q: wheel.corners(f.id), src: coverOf(f), lit: 0.72, far: 2.4 };
    else { // после остановки кольцо ещё подводит постер к метке: эффект едет вместе с ним, пока фильм на колесе
      const s = wheel.shot(f.id), big = wheel.next; let r = s?.rect;
      // встал сбоку, ещё мелким (финал), или за краем экрана (телефон) — снимок был бы мутным или пустым, берём картинку
      const src = r && !wheel.pair && (r.left < 0 || r.left + r.width > innerWidth || r.width < wheel.rect(f.id, true).width * 0.85) ? coverOf(f, big?.ok && big.of === pimg(f.poster) && big.im) : s?.src;
      spot = s && { src, rect: () => (r = !wheel.anim && wheel.kept?.has(f.id) && wheel.rect(f.id) || r) };
    }
    if (!spot || !ring && !spot.src || ring && !spot.q) return null;
  } else { const k = wheel.knock(f.id); if (!k) return null; spot = { q: k.q, src: k.cv }; }
  // пока он уходил, выбывших вернули — постер снова на месте
  const job = Fx.play(way, [{ ...spot, seed: seedOf(f.id + way) }], { to: lampSpot(), done: () => { if (!state.eliminated.includes(f.id)) { hideOn(f.id, false); wheel.lost.delete(f.id); } }, ...opt });
  // с кольца постер снимаем, когда холст материалов уже точно на экране, иначе мелькнёт пустое место
  if (job && wheel.rect) { (wheel.kept ||= new Set()).add(f.id); const sid = spinningSid; requestAnimationFrame(() => requestAnimationFrame(() => { if (spinningSid === sid) hideOn(f.id); })); }
  return job;
}
// чем меньше фильмов, тем медленнее и крупнее уходит каждый
const wayPace = left => (left > 15 ? 1.45 : left > 5 ? 1.18 : left > 1 ? 1 : 1.1); // в финале за проигравшим сразу выходит победитель
let outPo = null, sinkT = 0, pinT = 0;
// more — кто вылетает вместе с ним: «Двойной вылет», «Щелчок»
function hitWheel(f, way = '', more = [], left = 9) {
  if (!f) return;
  if (reduceMotion) { wheel.setPair?.(null); wheel.pin?.(false); return; }
  const snap = way === 'dust' && more.length > 0;
  if (way && fxOn()) {
    const speed = more.length ? 1 : wayPace(left);
    clearTimeout(pinT); wheel.pin?.(true, f.id); // пока он уходит, следующий не подъезжает
    if (snap) { snd('snap'); if (!wheel.rect) wheel.setPair(Object.fromEntries([f, ...more].map(g => [g.id, 1]))); if (wheel.pulse) { wheel.pulse.v = 16; more.forEach(g => (wheel.kept ||= new Set()).add(g.id)); wheel.spotlight([f, ...more].map(g => g.id)); } }
    if (more.length === 1) snd('thunder'); else snd(way, speed);
    const pair = more.length === 1 ? vanish(more[0], way, { speed }) : null, ok = vanish(f, way, { speed });
    if (snap) { // пыль поднимается по всему кругу, слева направо
      const x = g => wheel.corners?.(g.id)?.[0] ?? 0;
      if (!wheel.rect) more.forEach(g => vanish(g, way, { speed: 0.9 })); // на плоском колесе соседи сходятся сразу, ждать нельзя
      else [...more].sort((a, b) => x(a) - x(b)).forEach((g, i) => trickT.push(setTimeout(() => { snd('dust', 1.5); vanish(g, way, { ring: true, speed: 1.1 }); }, 460 + i * 260)));
    }
    const free = snap ? 1500 + more.length * 260 : more.length ? 950 : Fx.LEN[way] * 620 / speed;
    clearTimeout(outTimer); outTimer = setTimeout(clearOut, Math.max(1800, free + 500));
    pinT = setTimeout(() => { wheel.setPair?.(null); wheel.spotlight?.(null); wheel.kept = null; if (!document.body.classList.contains('farewell') && !farewellSoon) wheel.pin?.(false); }, free);
    if (ok || pair) return;
    clearTimeout(pinT);
  }
  wheel.setPair?.(null); wheel.spotlight?.(null); wheel.pin?.(false);
  if (!wheel.rect) { knockOut(f); more.forEach(g => knockOut(g)); return; }
  showOut(f, true); more.forEach(g => hideOn(g.id));
  sinkT = setTimeout(sinkOut, 360);
}
// плоское колесо: сектор выбивает из-под метки, он подлетает, кувыркается и падает мимо колеса, а соседи сходятся на его место
// hang — обманка: сектор взлетел и завис, в ответе — функция, которая вернёт его на место
function knockOut(f, hang) {
  const k = wheel.knock(f.id);
  if (!k) return;
  const { cv } = k, d = $('#wheelBox').offsetWidth / 2, x0 = Math.sin(k.turn) * d * 0.54, y0 = (1 - Math.cos(k.turn)) * d * 0.54, T = 0.95;
  cv.className = 'wedge-out';
  Object.assign(cv.style, { left: `${k.left}px`, top: `${k.top}px`, width: `${k.width}px`, height: `${k.height}px`, transformOrigin: k.origin.replace(/ .*/, ' 40%') });
  $('#room').append(cv);
  const at = t => ({ transform: `translate(${(x0 + d * 0.85 * t).toFixed(1)}px, ${(y0 + d * (3.1 * t * t - 1.45 * t)).toFixed(1)}px) rotate(${(k.turn + 2.1 * t * t + 0.25 * t).toFixed(3)}rad) scale(${(1 + 0.1 * Math.min(1, t * 6)).toFixed(3)})`, opacity: Math.min(1, (T - t) / 0.3) });
  const fly = (a, b, ms, easing) => cv.animate(Array.from({ length: 24 }, (_, i) => at(a + (b - a) * i / 23)), { duration: ms, fill: 'forwards', easing });
  if (!hang) { fly(0, T, T * 1000).onfinish = () => cv.remove(); return; }
  fly(0, 0.3, 420, 'cubic-bezier(.2, .8, .3, 1)');
  return () => { fly(0.3, 0, 420, 'cubic-bezier(.5, 0, .3, 1)').onfinish = () => { cv.remove(); wheel.mend(); }; };
}
// без материалов (не загрузились, нет WebGL2) постер встаёт к метке и уходит в пол. quick — без показа; «показывать выбывших» держит постер две секунды (убирает closeWin из room.js). Низ обёртки — линия пола
function showOut(f, quick = false, way = '') {
  sinkOut();
  const from = posterAt(f.id), r = wheel.rect?.(f.id, true) || flatSpot(), wrap = mkEl('<div class="po-out"></div>'), el = posterEl(f, r);
  wrap.style.height = `${r.top + r.height}px`; wrap.append(el); $('#room').append(wrap);
  if (wheel.rect) wheel.hide(f.id); else wheel.knock(f.id);
  outPo = { id: f.id, f, wrap, el, h: r.height, way };
  Motion.to(el, quick ? { x: 0, y: 0, s: 1 } : { x: 0, y: -r.height * 0.05, s: 1.1 }, { from: shift(from, r), response: 0.5, bounce: quick ? 0 : 0.1 });
  clearTimeout(outTimer); outTimer = setTimeout(clearOut, quick ? 1050 : 2500); // зачёркнутое название стоит вместе с постером
}
// на плоском колесе показываем крупно посередине: из узкого сектора постера не видно
const flatSpot = () => { const b = $('#wheelBox').getBoundingClientRect(), w = b.width * 0.4; return { left: b.left + (b.width - w) / 2, top: b.top + (b.height - w * 1.5) / 2, width: w, height: w * 1.5 }; };
function sinkOut() {
  clearTimeout(sinkT);
  if (!outPo) return;
  const { id, f, wrap, el, h, way } = outPo; outPo = null;
  if (way && fxOn()) { // постоял крупно — и ушёл тем же материалом
    const r = el.getBoundingClientRect(), big = el.querySelector('.on');
    if (Fx.play(way, [{ rect: r, src: coverOf(f, big), seed: seedOf(id + way) }], { to: lampSpot() })) { snd(way); wrap.remove(); return; }
  }
  if (wheel.rect) el.classList.add('dim'); // уходит в пол, а у плоского колеса пола нет — гаснет на месте
  Motion.to(el, wheel.rect ? { x: 0, y: h * 1.2, s: 1 } : { x: 0, y: 0, s: 0.8, o: 0 }, { response: wheel.rect ? 0.8 : 0.4 }).then(() => { wrap.remove(); if (wheel.hidden?.has(id)) wheel.hide(null); });
}

// ---------- события выбывания (server.js TRICKS) ----------
// Шаги считаются от времени сервера, поэтому у всех на экране одно и то же. Зашедший посреди события видит только его конец
let trickT = [], trickFx = [];
function runSteps(steps, since) { trickT = steps.filter(([t]) => t > since - 200).map(([t, fn]) => setTimeout(fn, t - since)); }
const snd = (name, ...a) => { if (settings.sound) Sfx[name](...a); };
const holdTitle = (f, out) => { setFast(false); outShown = true; clearTimeout(outTimer); setCurrent(f.title, { out }); updateNow(f); }; // держится, пока его не сменит следующий шаг
const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const TRICK_PLAY = {
  // «Застрял»: уходит в стол, заклинивает, из щели бьют искры, рвётся вниз ещё раз — и стол его выплёвывает
  stuck({ f }) {
    let back = () => {};
    return [[150, () => { snd('out'); holdTitle(f, true); }], ...(reduceMotion ? [] : [[160, () => { back = stick(f); }]]), [1750, () => { back(); snd('saved'); holdTitle(f, false); }]];
  },
  // «Свет погас»: в темноте дважды мигает, и во второй раз одного уже нет
  dark({ f, gone }) {
    const dark = on => { if (reduceMotion) return; document.body.classList.toggle('lights-out', on); wheel.light?.(on ? 'dark' : 'focus'); snd('lamp'); if (!on) wheel.land(); };
    const blink = ms => { if (reduceMotion) return; snd('zap', 0.5); if (wheel.blink) return wheel.blink(ms); const c = document.body.classList; c.remove('lights-out'); setTimeout(() => c.add('lights-out'), ms); };
    return [[150, () => { snd('out'); holdTitle(f, true); }], [800, () => dark(true)], [1150, () => blink(70)], [1350, () => { snd('thud'); if (wheel.rect) hideOn(gone); else wheel.knock(gone); }], [1700, () => blink(80)], [2150, () => { dark(false); holdTitle(f, false); }]];
  },
  // «Перемотка»: фильм разбился, осколки повисли, и плёнку крутят назад: стекло собирается, колесо едет в обратную сторону
  rewind({ f, spin }) {
    const wait = spin.trick.wait, end = wait + spin.trick.run;
    return [[150, () => {
      snd('out'); holdTitle(f, true); if (!fxOn()) return;
      snd('glass'); const hang = 0.92;
      const j = vanish(f, 'glass', { clock: r => (r < hang ? r : r < 1.25 ? hang + (r - hang) * 0.12 : r < 2.15 ? (hang + 0.04) * (1 - ease((r - 1.25) / 0.9) ** 1.3) : null), done: () => { hideOn(f.id, false); wheel.mend(); } });
      if (j) trickFx.push(j);
    }], [1250, () => {
      snd('rewind', end - 1.25); if (!fxOn()) return;
      document.body.classList.add('tape');
      const slim = innerWidth < 768, j = Fx.play('tape', [{ rect: { left: 0, top: 0, width: innerWidth, height: innerHeight }, from: sceneShot, x: slim ? 24 : 40, y: slim ? 48 : 64, run: t => -t * 1.1 - ease(t / 2) * t * 0.5, power: t => ease(t / 0.14) * (1 - ease((t - end + 1.25 - 0.1) / 0.35)) }], { clock: r => (r > end - 1.25 + 0.5 ? null : r), done: () => document.body.classList.remove('tape') });
      if (j) trickFx.push(j);
    }], [2150, () => { snd('saved'); holdTitle(f, false); }]];
  },
  // «Двойной вылет»: метка ровно между двумя, свет мечется от одного к другому всё быстрее, между ними бьёт разряд
  double({ spin }) {
    const a = filmOf(spin.filmId), b = filmOf(spin.trick.ids[0]); if (!a || !b) return [];
    const right = spin.offset > 0.5, L = right ? a : b, Q = right ? b : a, look = k => wheel.setPair({ [L.id]: k <= 0 ? 1 : 0.16, [Q.id]: k >= 0 ? 1 : 0.16 });
    wheel.pin?.(true); look(0);
    const say = () => { setFast(false); outShown = true; clearTimeout(outTimer); setCurrent(`${L.title} или ${Q.title}`); updateNow(null); };
    return [[60, say], ...[420, 760, 1050, 1290, 1480, 1630, 1750].map((t, i) => [t, () => { look(i % 2 ? 1 : -1); snd('zap', 0.35 + i * 0.09); }]), [1860, () => look(0)], [560, () => {
      if (!fxOn()) return;
      const edge = (id, side) => { const r = wheel.rect ? wheel.rect(id) : wheelSpot(id); return r && [side > 0 ? r.left + r.width : r.left, r.top + r.height / 2, r.height]; };
      const p = edge(L.id, 1), q = edge(Q.id, -1); if (!p || !q) return; const h = Math.max(p[2], q[2]), w = Math.max(40, q[0] - p[0]);
      const j = Fx.play('arc', [{ rect: { left: (p[0] + q[0] - w) / 2, top: p[1] - h / 2, width: w, height: h }, a: p, b: q, power: t => ease(t / 1.35) * (1 - ease((t - 1.65) / 0.2)) }]); if (j) trickFx.push(j);
    }]];
  },
  // «Щелчок»: свет спадает, тишина, сердце — и щелчок пальцев, когда придёт итог (hitWheel)
  snap({ spin }) {
    const f = filmOf(spin.filmId); if (!f) return [];
    wheel.pin?.(true, f.id); if (!reduceMotion) { if (wheel.light) wheel.light('dusk'); else wheel.setPair({ [f.id]: 1 }); }
    return [[40, () => holdTitle(f, false)], [260, () => snd('heart')], [900, () => snd('heart')]];
  },
};
function playTrick(spin, done) {
  const { kind, id, wait, run, offset } = spin.trick, f = filmOf(id), since = Date.now() + serverOffset - spin.startedAt - spin.duration * 1000;
  if (run) wheel.front?.(id); // под меткой стоит он, пока колесо не поедет дальше
  const steps = since < 400 && (f || !run) ? TRICK_PLAY[kind]?.({ f, spin, gone: spin.filmId }) || [] : [];
  steps.push([wait * 1000, () => {
    trickT = []; if (!run) return done(); // вылетает тот, на ком встали: дальше — итог
    outShown = false;
    // съезжает на соседа или на пустое место — там прокрут и кончается на самом деле
    wheel.spin({ ...spin, turns: kind === 'rewind' ? 1 : 0, back: kind === 'rewind', duration: run, stage: null, nudge: true }, Wheel.endAngle({ ...spin, filmId: id, offset }), Math.max(0, Date.now() + serverOffset - spin.startedAt - (spin.duration + wait) * 1000), done);
  }]);
  runSteps(steps, since);
}
// вся сцена картинкой, для «Перемотки». Объёмное колесо отдаёт свой холст, если уже нарисовало этот кадр
let flatShot = null;
function sceneShot(frame) {
  if (wheel.rect) { if (wheel.drawnAt !== frame) wheel.draw(); return wheel.cv; }
  const k = Math.min(1, 480 / innerWidth), c = flatShot ||= document.createElement('canvas'), g = c.getContext('2d'), b = $('#wheelBox').getBoundingClientRect();
  c.width = innerWidth * k; c.height = innerHeight * k; g.fillStyle = getComputedStyle(document.body).backgroundColor; g.fillRect(0, 0, c.width, c.height); g.drawImage(wheel.cv, b.left * k, b.top * k, b.width * k, b.height * k); return c;
}
// сектор плоского колеса у метки: где он примерно на экране
const wheelSpot = id => { const p = wheelPoint(id), w = p && p.w * 0.1; return p && { left: p.x - w / 2, top: p.y - w, width: w, height: w * 2 }; };
// фильм уходит вниз и застревает на полпути; в ответе — функция, которая вернёт его на место
function stick(f) {
  if (!wheel.rect) return knockOut(f, true) || (() => {});
  showOut(f, true); clearTimeout(outTimer);
  const { wrap, el, h } = outPo, shake = deg => el.animate([0, -1, 0.8, -0.5, 0].map(k => ({ rotate: `${k * deg}deg` })), { duration: 260, easing: 'ease-out' });
  sinkT = setTimeout(() => {
    el.classList.add('dim'); Motion.to(el, { x: 0, y: h * 0.56, s: 1 }, { response: 0.6 });
    trickT.push(setTimeout(() => { // дошёл до середины и встал
      const r = wheel.rect(f.id, true), j = fxOn() && Fx.play('grind', [{ rect: r, half: r.width / 2 }], { to: { x: r.left + r.width / 2, y: r.top + r.height } });
      if (j) trickFx.push(j); snd('grind'); shake(1.6); wheel.pulse && (wheel.pulse.v = -7);
    }, 400));
    sinkT = setTimeout(() => { Motion.to(el, { x: 0, y: h * 0.5, s: 1 }, { response: 0.16, bounce: 0.5 }); shake(2.4); }, 850); // дёрнулся
  }, 340);
  return () => {
    clearTimeout(sinkT); if (outPo?.el !== el) return;
    outPo = null; el.classList.remove('dim');
    Motion.to(el, { x: 0, y: 0, s: 1 }, { response: 0.4, bounce: 0.2 }).then(() => { wrap.remove(); hideOn(f.id, false); wheel.land(); });
  };
}
// «Вернулся»: лампа тлеет, из-под стола гул, у метки сами собой слетаются искры, и из пепла встаёт фильм, который выбыл давно.
// Это тот же огонь, пущенный назад. list — всё колесо вместе с ним
function comeBack(spin, list) {
  const f = filmOf(spin.trick.id), left = spin.startedAt - Date.now() - serverOffset;
  setCine(true); setFast(false); outShown = true; clearTimeout(outTimer); setCurrent(' ', { still: true }); updateNow(null);
  wheel.light?.('ember'); snd('rise');
  let card = null, big = null; const spot = () => wheel.rect?.(f.id, true) || flatSpot();
  if (f.poster && fxOn()) { const im = new Image(); im.onload = () => { big = im; }; im.src = pimg(f.poster).replace('kp_small', 'kp').replace(/w342(?=%2F|\/)/, 'w780'); }
  runSteps([[left - 3600, () => {
    wheel.front?.(f.id); wheel.setItems(list); if (!fxOn()) return; hideOn(f.id);
    trickT.push(setTimeout(() => {
      snd('ashes'); const T = 1.3, j = Fx.play('burn', [{ rect: spot, src: coverOf(f, big), lit: wheel.rect ? 0.95 : 1, seed: seedOf(f.id) }], { clock: r => (r > T ? null : 1.28 * (1 - (r / T) ** 0.85)), done: () => { hideOn(f.id, false); wheel.land(); } });
      if (j) trickFx.push(j); else hideOn(f.id, false);
    }, 250));
  }], [left - 2050, () => {
    if (!wheel.rect && !reduceMotion) { card = posterEl(f, flatSpot()); card.classList.add('risen'); $('#room').append(card); if (!fxOn()) Motion.to(card, { s: 1, o: 1, y: 0 }, { from: { s: 0.8, o: 0, y: 60 }, response: 0.6 }); }
    wheel.light?.('focus'); wheel.land(); snd('saved'); holdTitle(f, false);
  }], [left - 700, () => { if (card) Motion.to(card, { s: 0.2, o: 0 }, { response: 0.45 }).then(() => card.remove()); trickT = []; }]], 0);
}

// ---------- последний фильм человека ----------
// Пока он на колесе, над постером едет лицо автора (room.js markLast). Вылетел — лампа, как проектор, показывает это лицо, ободок догорает, как фитиль,
// луч мигает, и лицо осыпается обратно в лампу
const faces = new Map(); // человек → холст 256×256
let farewellSoon = false;
function faceOf(pid, name) {
  if (faces.has(pid)) return faces.get(pid);
  const c = document.createElement('canvas'), g = c.getContext('2d'), url = avatarFor(pid); c.width = c.height = 256; faces.set(pid, c);
  g.fillStyle = authorColor(pid) || `hsl(${hue(name)} 45% 38%)`; g.fillRect(0, 0, 256, 256); g.fillStyle = '#fff'; g.font = '700 128px "Wix Madefor Display", Manrope, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText((name || '?').trim()[0]?.toUpperCase() || '?', 128, 138);
  const ready = () => { wheel.faces.set(pid, c); if (wheel.wake) { wheel.cells.delete('face ' + pid); wheel.wake(); } else wheel.stale = true; };
  if (url) { const im = new Image(); im.onload = () => { const k = Math.max(256 / im.naturalWidth, 256 / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k; g.drawImage(im, (256 - w) / 2, (256 - h) / 2, w, h); ready(); }; im.src = pimg(url.replace(/size=64$/, 'size=256')); }
  ready(); return c;
}
function farewell(f, { pid, name, people }, wait) {
  const face = faceOf(pid, name), more = people > 1 ? `В игре ещё ${people} ${plural(people, 'человек', 'человека', 'человек')}` : 'Остались фильмы одного человека';
  if (!reduceMotion) wheel.pin?.(true, f.id); // место не закрывается: сквозь него видно лампу
  farewellSoon = true;
  trickT.push(setTimeout(() => {
    farewellSoon = false;
    setFast(false); outShown = true; clearTimeout(outTimer); outTimer = setTimeout(clearOut, 3500);
    setCurrent(`${name || 'Человек'} вне игры`); $('#nowVote').hidden = true; setHTML($('#nowMeta'), esc(more)); $('#nowMeta').dataset.id = '';
    if (!fxOn()) return;
    const lamp = lampSpot(), top = $('#capsule').hidden ? 24 : $('#capsule').getBoundingClientRect().bottom + 12, room = lamp.y - top, r = Math.max(34, Math.min(innerHeight * 0.1, room * 0.28, innerWidth * 0.18)), y = Math.max(top + r + 14, lamp.y - r * 2.7), a = wheel.faceAt?.(f.id) || { x: lamp.x, y: lamp.y - r, r: r * 0.2 };
    wheel.noFace = f.id; wheel.light?.('ember'); snd('beam'); document.body.classList.add('farewell');
    const j = Fx.play('face', [{ rect: { left: 0, top: 0, width: innerWidth, height: innerHeight }, src: face, face: t => { const k = 1 - Math.exp(-7 * t) * (1 + 7 * t); return [a.x + (lamp.x - a.x) * k, a.y + (y - a.y) * k - Math.sin(t * 1.7) * r * 0.03, a.r + (r - a.r) * k]; } }], { to: lamp, done: () => { document.body.classList.remove('farewell'); wheel.noFace = null; wheel.pin?.(false); if (wheel.mode === 'ember') wheel.light(document.body.classList.contains('cine') ? 'focus' : 'rest'); } });
    if (j) trickFx.push(j);
  }, wait));
}
// прокрут оборвался посреди обманки: ничего не должно остаться спрятанным
function stopTrick() {
  document.body.classList.remove('lights-out');
  trickFx.splice(0).forEach(j => j.stop()); clearTimeout(pinT); farewellSoon = false; wheel.kept = null; wheel.setPair?.(null); wheel.spotlight?.(null); wheel.pin?.(false); wheel.noFace = null;
  if (!trickT.length) return;
  trickT.forEach(clearTimeout); trickT = []; outShown = false;
  $$('.wedge-out, .risen').forEach(n => n.remove());
  sinkOut(); wheel.hide?.(null); wheel.mend();
}

// ---------- победитель: тот же постер выходит вперёд, то же название едет за ним, «Крутить» становится «Смотреть» ----------
let win = null; // { f, el } — победитель на экране
let winHold = null; // id победителя, пока он ещё стоит на кольце: в комнате он уже «выпавший» (room.js syncWheel)
let winT = 0, winGain = null;
// итог пришёл. В финале под меткой проигравший: он уходит, и кольцо доворачивает победителя
function holdWin(f, final) {
  winHold = f.id;
  if (final) setTimeout(() => { if (winHold === f.id) wheel.turnTo?.(f.id); }, 500);
}
function showWin(f, kind, way) {
  if (kind === 'out') return showOut(f, false, way);
  // колесо ещё доезжает (вкладка спала) или только что встало: дать остановке прозвучать
  const wait = wheel.anim ? 200 : landedAt + 650 - performance.now();
  clearTimeout(winT);
  winT = wait > 0 ? setTimeout(() => showWin(f, kind), wait) : 0;
  if (!winT) openWin(f);
}
// ставка сыграла (room.js showBets): монеты летят сами, сумма встаёт в строку победителя
function winBet(r) { winGain = { id: r.filmId, sum: r.payout }; if (win) winMeta(); }
function winMeta() {
  const f = win.f, pid = personOf(f);
  setHTML($('#nowMeta'), metaHtml(f, [f.year, f.runtime && fmtRuntime(f.runtime), ...(f.genres || []).slice(0, phone() ? 1 : 2), f.rating && `рейтинг ${String(f.rating).replace('.', ',')}`], nick(pid, f.addedBy || 'Без имени'))
    + (winGain?.id === f.id ? `<span class="gain">${Coins.ICON}+${winGain.sum}</span>` : ''));
}
// место победителя: всё, что осталось над названием
function winSpot() {
  const slim = innerWidth < 768, W = innerWidth - sideNow, top = slim ? 24 : 40, floor = $('.under').getBoundingClientRect().top - (slim ? 20 : 32);
  const h = Math.min(floor - top, innerHeight * 0.7, (freeNow - 48) * 1.5), w = h / 1.5;
  return { left: (W - w) / 2, top: floor - h, width: w, height: h };
}
function placeWin() {
  const r = winSpot();
  setRect(win.el, r);
  wheel.light?.('winner', { x: r.left + r.width / 2, bottom: r.top + r.height, width: r.width });
  return r;
}
// победитель главный: всё, что открыто поверх сцены, закрывается. Просмотр, набранное «Списком» и несохранённый профиль остаются
function openWin(f) {
  if (document.body.classList.contains('karaoke-on')) { winHold = null; syncWheel(); return setCine(false); } // сцену заняли, пока крутилось
  const h1 = $('#current'), size = () => parseFloat(getComputedStyle(h1).fontSize), move = { response: 0.62, bounce: 0.1 };
  clearTimeout(outTimer); outShown = false; sinkOut();
  setFast(false); setCurrent(f.title, { still: true });
  if (win) win.el.remove();
  const from = posterAt(f.id), t0 = h1.getBoundingClientRect(), s0 = size();
  win = { f }; // дальше название и мету держит победитель
  if (popOpen()) setPop(popOpen(), false);
  const pf = $('#profileModal'); for (let i = 0; i < 2 && modalStack.includes(pf); i++) closeModal(pf); // сначала редактор, потом карточка
  if (!$('#bulkInput').value.trim()) closeModal('#addModal');
  if (phone()) ['#settingsModal', '#newsModal'].forEach(closeModal); // здесь это лист во весь экран, на широком сцена просто сдвинута
  clearStage();
  setCine(true);
  document.body.classList.add('win');
  const tr = trailerBtn(f), kp = kpBtn(f);
  $('#winRow').innerHTML = `<div>${tr || kp}</div><div>${watchBtn(f)}</div><div>${tr && kp}<button class="bt bt-ico" data-win-x aria-label="Закрыть">${ICON.x}</button></div>`;
  $('#winRow').hidden = false; $('#spinRow').hidden = $('#wheelAddBtn').hidden = true;
  winMeta();
  renderCapsule();
  win.el = posterEl(f, from);
  $('#room').append(win.el);
  const to = placeWin(), t1 = h1.getBoundingClientRect();
  wheel.hide?.(f.id);
  Motion.to(win.el, { x: 0, y: 0, s: 1 }, { from: shift(from, to), ...move });
  Motion.to(h1, { x: 0, y: 0, s: 1 }, { from: { ...shift(t0, t1), s: s0 / size() }, ...move });
  Motion.to($('#nowMeta'), { o: 1 }, { from: { o: 0 }, delay: 260 });
  // выход автора: сцена вокруг постера, начинается, когда он долетел
  const { exit = 'none', color } = prof(personOf(f)), { el } = win;
  if (exit !== 'none') mode('exits', () => { if (win?.el === el) playExit(exit, to, color, { el, fly: true }); });
  // «Смотреть» вырастает там, где «Крутить» сжалась в искру, остальные кнопки выходят из-за неё
  const [a, b, c] = $('#winRow').children;
  Motion.to(b, { s: 1, o: 1 }, { from: { s: 0.4, o: 0 }, delay: 240, response: 0.45, bounce: 0.15 });
  Motion.to(a, { x: 0, o: 1 }, { from: { x: 32, o: 0 }, delay: 340 });
  Motion.to(c, { x: 0, o: 1 }, { from: { x: -32, o: 0 }, delay: 340 });
  // его место на кольце закрывается в темноте
  setTimeout(() => { if (win?.f === f && !spinningSid) { winHold = null; syncWheel(); } }, 600);
}
// без id — кто бы ни был на экране; новый прокрут закрывает победителя тоже отсюда (spinningSid уже новый)
function closeWin(id) {
  if (!id || outPo?.id === id) sinkOut();
  if (id && win?.f.id !== id) return;
  clearTimeout(winT); winT = 0; winHold = null;
  if (!win) return;
  const { f, el } = win, next = Boolean(spinningSid), had = $('#winRow').contains(document.activeElement);
  win = null;
  window.stopExit?.();
  document.body.classList.remove('win');
  $('#winRow').hidden = true;
  if (!next) syncWheel();
  wheel.hide?.(null);
  setCurrent(' ', { still: true });
  if (!next || curSpin.startedAt > Date.now() + serverOffset) { // прокрут без отсчёта свет не зажигает: зал как был тёмным, так и остаётся
    setCine(false);
    showCurrent(wheel.items[wheel.currentIndex()]);
    Motion.to($('#now'), { o: 1 }, { from: { o: 0 }, delay: next ? 0 : 160, response: 0.5 });
  } else setFast(true);
  render();
  if (had) $('#spinBtn').focus({ preventScroll: true });
  if (next) { Motion.to(el, { y: 48, s: 0.94, o: 0 }, { response: 0.35 }).then(() => el.remove()); return; }
  // постер садится в капсулу «Как вам …»; оценивать не нам — уходит в «Фильмы», к выпавшим
  const po = state.history[0]?.film.id === f.id && !$('#rateBox').hidden && $('#rateBox .po'), at = (po || $('#filmsBtn')).getBoundingClientRect(), r = el.getBoundingClientRect(), cap = $('#capsule');
  if (po) { const c = cap.getBoundingClientRect(); at.y -= c.top - cap.offsetTop; at.x -= c.left - cap.offsetLeft + cap.offsetWidth / 2; } // капсула сама ещё едет на место
  if (po) po.style.visibility = 'hidden';
  const L = { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
  el.style.zIndex = 42; // над капсулой, в которую садится
  Motion.to(el, { ...shift(at, L), s: (po ? at.width : 28) / L.width, o: po ? 1 : 0 }, { response: r.width ? 0.55 : 0.1 }).then(() => { if (po) po.style.visibility = ''; el.remove(); });
}
document.addEventListener('click', e => {
  // крестик или тёмное место вокруг: сцена под победителем нажатий не ловит (room.css)
  if (win && (e.target.closest('[data-win-x]') || e.target === document.body || e.target === document.documentElement)) closeWin();
});
// Esc, когда окон нет (core.js): закрывает один слой, самый верхний
function closeTop() {
  const menu = popOpen();
  if (typeof armed !== 'undefined' && armed) return; // в руке помидор: его отпустит modes/stage.js
  if (menu) { setPop(menu, false); menu._by.focus(); }
  else if (optsOpen()) { setOpts(false); $('#spinOptBtn').focus(); }
  else if (rateOpen) { rateOpen = null; renderRate(); }
  else if (plOpen) playerBack();
  else if ($('#filmsPanel').classList.contains('open')) panelBack(); // у победителя открыта, только если её открыли уже при нём
  else if (win) closeWin();
}

// ---------- отрисовка на каждое обновление комнаты ----------
function renderScene(v) {
  const { spinning, counting, active, locked, elimOn } = v, n = active.length, out = state.eliminated.length;
  document.body.classList.toggle('empty', !state.films.length);
  if (!win) {
    // главная кнопка одна и всегда делает то, что сейчас нужно
    const act = spinning || n >= 2 ? (locked && !spinning ? 'lock' : 'spin') : out ? 'reset' : filtersCut() ? 'filters' : 'add';
    const btn = $('#spinBtn'), show = act !== 'add';
    btn.dataset.act = act;
    btn.disabled = spinning || act === 'lock';
    btn.classList.toggle('count', counting);
    setText(btn.lastElementChild, counting ? String(countdown) : { lock: 'Крутит создатель', reset: 'Вернуть выбывших', filters: 'Выключить фильтры' }[act] || (out && settings.mode === 'elimination' ? 'Дальше' : 'Крутить'));
    $('#spinRow').hidden = !show; $('#wheelAddBtn').hidden = show;
    $('#spinOptBtn').hidden = act !== 'spin' || counting;
    if (act !== 'spin' || counting) setOpts(false);
    if (!outShown && !fast && !winHold) {
      const it = n ? wheel.items[wheel.currentIndex()] : null;
      setCurrent(it ? it.title : emptyText());
      updateNow(it);
    } // победитель уже не на колесе: строка о нём не должна терять шанс, пока он стоит
    if (counting) $('#nowVote').hidden = true;
  }
  $('#resetBtn').hidden = !out || spinning;
  renderCapsule(v);
  // плоское колесо: с топ-5 до финала оставшиеся стоят карточками; на объёмной сцене их и так видно
  if (!wheel.rect) renderShelf(elimOn && n >= 2 && n <= 5 ? active : []);
}
// новая цифра отсчёта на кнопке
function beatSpin() {
  if (!reduceMotion) $('#spinBtn').lastElementChild.animate([{ scale: '1.5', opacity: 0 }, { scale: '1', opacity: 1 }], { duration: 400, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}
$('#wheelAddBtn').addEventListener('click', () => openFilms(true));
$('#spinBtn').addEventListener('click', async e => {
  const b = e.currentTarget, act = b.dataset.act;
  if (act === 'filters') return saveFilters({ on: false });
  if (act === 'reset') return resetOut();
  b.classList.add('press'); // держится нажатой, пока сервер не ответит прокрутом
  await spin();
  setTimeout(() => b.classList.remove('press'), 500);
});
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || win || $('#spinBtn').dataset.act !== 'spin' || e.target.closest('input, textarea, select, button, a, [role="button"], [tabindex]') || anyModalOpen()) return;
  e.preventDefault(); $('#spinBtn').click();
});
const resetOut = () => api(`/rooms/${roomId}/reset`, { method: 'POST' }).catch(e => toast(e.message, true));
$('#resetBtn').addEventListener('click', () => { setOpts(false); resetOut(); });

// ---------- капсула: один предмет на все случаи, меняет форму. Важнее прокрут, потом выбывание, потом оценка ----------
let capKey = '', capSoon = 0;
function renderCapsule(v = roomView()) {
  const { spinning, sp, counting, active, elimOn, elimTotal } = v, n = active.length, quiet = Boolean(win || winHold);
  const left = elimOn && n > 0 && state.eliminated.length > 0 && !(spinning && (sp?.stage === 'semi' || sp?.stage === 'final'));
  const text = quiet ? '' : left ? 'Осталось' : !spinning ? '' : sp?.stage === 'final' ? 'Финал' : sp?.stage === 'semi' ? 'Полуфинал, осталось 3' : sp?.by ? `Крутит ${sp.by}` : 'Колесо крутится';
  const stop = Boolean(text) && (counting || Boolean(state.series)), rate = quiet || text ? null : rateView();
  const fill = () => {
    if (text) {
      setText($('#stageStatus'), text);
      $('#nowLeft').hidden = !left; $('#stopBtn').hidden = !stop;
      if (left) { roll($('#nowLeftN'), String(n), [0, 0.5]); setText($('#nowLeftOf'), String(elimTotal)); }
    }
    if (rate) fillRate(rate);
  };
  const key = text ? `${text} ${stop}` : rate ? `${rate.kind} ${rate.h.hid} ${rate.text}` : '';
  if (key === capKey) return fill();
  // в самом кадре нажатия и так много работы: капсула меняет форму на пару кадров позже
  if (spinning && !counting && performance.now() - cineAt < 60) { clearTimeout(capSoon); capSoon = setTimeout(renderCapsule, 70); return; }
  capKey = key;
  reshape($('#capsule'), () => { $('#capsule').hidden = !key; $('#capSay').hidden = !text; $('#rateBox').hidden = !rate; fill(); });
}
$('#stopBtn').addEventListener('click', async () => {
  const counting = countdown !== null;
  try {
    await api(`/rooms/${roomId}/stop`, { method: 'POST', body: { by: me.name, cid: me.cid } });
    if (!counting) toast('Серия остановится после текущего прокрута');
  } catch (e) { toast(e.message, true); }
});

// ---------- оценка последнего выпавшего фильма ----------
const RATE_EDIT_MS = 60000; // свою оценку можно поправить минуту; столько же капсула с ответом стоит на экране
let rateOpen = null, rateTimer = null, capTimer = null; // rateOpen — hid, который человек раскрыл
let detailHid = null; // чью карточку из «Выпадало» показывает films.js
const fmtAvg = a => a.toFixed(1).replace(/\.0$/, '').replace('.', ',');
// создатель запретил этому человеку оценивать (на создателя запрет не действует, как с добавлением)
function noRateMe() { return Boolean(state?.noRate?.includes(myPid())) && !isRoomOwner(); }
const rateLeft = h => { const r = h.ratings?.[myPid()]; return r ? RATE_EDIT_MS - (Date.now() + serverOffset - (r.at || 0)) : Infinity; };
// ask — «Как вам …», open — раскрыта, rated — минуту после оценки (своей или чужой) видна средняя
function rateView() {
  const h = state.history[0];
  if (!h) return null;
  const mine = h.ratings?.[myPid()]?.score, can = personOf(h.film) !== myPid() && !noRateMe();
  if (rateOpen === h.hid) return { kind: 'open', h, can, text: '' };
  if (can && !mine) return { kind: 'ask', h, text: '' };
  const all = Object.values(h.ratings || {}), left = Math.max(0, ...all.map(r => r.at || 0)) + RATE_EDIT_MS - Date.now() - serverOffset, a = avgRating(h);
  if (left <= 0 || a === null) return null;
  clearTimeout(capTimer); capTimer = setTimeout(renderRate, left + 300);
  return { kind: 'rated', h, text: mine && all.length === 1 ? `Ваша оценка ${mine}` : `Средняя ${fmtAvg(a)}` };
}
const poHtml = f => `<i class="po" style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i>`;
function fillRate({ kind, h, can, text }) {
  const box = $('#rateBox'), f = h.film, author = personOf(f);
  if (kind !== 'open') { setHTML(box, `<button class="ask" data-rate-open aria-expanded="false">${poHtml(f)}<span>${kind === 'ask' ? `Как вам «<b>${esc(f.title)}</b>»?` : esc(text)}</span></button>`); return; }
  setHTML(box, `<div class="rate-card"><div class="rate-top">${poHtml(f)}<div><h2>${esc(noHang(f.title))}</h2><p>${byHtml(f)}<span class="m"></span></p></div><button class="bt bt-ico" data-rate-close aria-label="Свернуть">${ICON.x}</button></div><div class="rate-slot"></div><div class="rate-slot"></div></div>`);
  const [, scale, rated] = box.firstElementChild.children, cur = scale.querySelector('.rate-scale'), mine = h.ratings?.[myPid()]?.score || 0;
  const html = can ? rateScale(h) : '';
  // чужая оценка не пересоздаёт кнопки шкалы посреди нажатия (клик терялся): правим подсветку на месте, а пока своя в пути — и её не трогаем
  if (cur && html.startsWith('<div class="rate-scale"')) { if (!ratePend) patchScale(cur, mine); } else setHTML(scale, html);
  const list = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author && pid !== myPid()), a = avgRating(h), k = a === null ? 1 : ratingFactor(a);
  setText(box.querySelector('.rate-top p > .m'), h.src && k !== 1 ? `${fmtFactor(k)} к шансам` : ''); // чем обернулась средняя для автора
  setHTML(rated, list.length || (a !== null && isRoomOwner()) ? `<div class="rate-list">${ratersHtml(list)}${rateClearBtn(h)}</div>` : '');
}
const ratersHtml = list => list.map(([pid, v]) => `<button class="rater" data-person="${esc(pid)}" data-name="${esc(v.name)}" data-tt="${esc(v.name)}" aria-label="${esc(v.name)}: ${v.score}">${avaHtml(pid, v.name, prof(pid), v.avatar || avatarFor(pid), 'ava')}<b>${v.score}</b></button>`).join('');
const renderRate = () => { if (state) renderCapsule(); }; // panels.js, свои таймеры и нажатия
$('#rateBox').addEventListener('click', e => {
  if (e.target.closest('[data-rate-open]')) { rateOpen = state.history[0]?.hid; renderRate(); ($('#rateBox .rate-scale .on') || $('#rateBox .rate-scale button') || $('#rateBox [data-rate-close]')).focus({ preventScroll: true }); }
  if (e.target.closest('[data-rate-close]')) { rateOpen = null; renderRate(); $('#rateBox .ask')?.focus({ preventScroll: true }); }
});
document.addEventListener('pointerdown', e => {
  if (rateOpen && !e.target.closest('#capsule, .dlg, .modal')) { rateOpen = null; renderRate(); }
  if (optsOpen() && !e.target.closest('#spinRow')) setOpts(false);
});
function rateScale(h) {
  const mine = h.ratings?.[myPid()]?.score || 0, left = rateLeft(h);
  if (noRateMe()) return '<p class="m">Создатель комнаты запретил вам оценивать фильмы</p>';
  if (left <= 0) return `<p class="m">Ваша оценка ${mine}, изменить её уже нельзя</p>`;
  if (left !== Infinity) { // минута кончится — шкала закроется
    clearTimeout(rateTimer);
    rateTimer = setTimeout(() => { renderRate(); if (detailHid && $('#filmModal').classList.contains('open')) showHist(detailHid); }, left + 300);
  }
  return `<div class="rate-scale" role="group" aria-label="Оценка от 1 до 10" data-hid="${esc(h.hid)}">${Array.from({ length: 10 }, (_, i) => `<button class="${i + 1 === mine ? 'on' : ''}" aria-pressed="${i + 1 === mine}" data-score="${i + 1}">${i + 1}</button>`).join('')}</div>`;
}
// подсветка выбранной цифры без пересоздания кнопок
function patchScale(el, mine) {
  for (const x of el.querySelectorAll('[data-score]')) { const on = Number(x.dataset.score) === mine; x.classList.toggle('on', on); setAttr(x, 'aria-pressed', String(on)); }
}
// оценка в карточке выпавшего фильма (films.js)
function histRateHtml(h) {
  const author = personOf(h.film), list = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author), a = avgRating(h);
  return `<div class="hist-rate">${author === myPid() ? '' : rateScale(h)}${list.length ? `<div class="rate-list">${ratersHtml(list)}<span class="m">Средняя ${fmtAvg(a)}</span>${rateClearBtn(h)}</div>` : ''}</div>`;
}
// создатель комнаты может снять все оценки фильма, чтобы его оценили заново
const rateClearBtn = h => (isRoomOwner() ? `<button class="rate-clear" data-rate-clear="${esc(h.hid)}">Снять оценки</button>` : '');
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-rate-clear]');
  if (!b) return;
  if (!b.classList.contains('sure')) { // вторым нажатием на ту же кнопку, как «Вернуть на колесо» (films.js)
    b.classList.add('sure'); setText(b, 'Снять у всех?');
    setTimeout(() => { b.classList.remove('sure'); setText(b, 'Снять оценки'); }, 4000);
    return;
  }
  const h = state.history.find(x => x.hid === b.dataset.rateClear);
  if (!h) return;
  try {
    await api(`/rooms/${roomId}/rate/clear`, { method: 'POST', body: { hid: h.hid, cid: me.cid } });
    if (detailHid === h.hid) setTimeout(() => showHist(h.hid), 250);
  } catch (err) { toast(err.message, true); }
});
let ratePend = 0, rateSent = null; // сколько своих оценок в пути и последняя отправленная
document.addEventListener('click', async e => {
  const b = e.target.closest('.rate-scale [data-score]');
  if (!b) return;
  const hid = b.closest('[data-hid]').dataset.hid, want = Number(b.dataset.score);
  // второй тап по той же цифре, пока первый в пути, — это «точно нажалось?», а не «снять оценку»
  if (ratePend && rateSent?.hid === hid && rateSent.score === want) return;
  const score = b.classList.contains('on') ? 0 : want; // повторный клик снимает оценку
  patchScale(b.closest('.rate-scale'), score); // подсветка сразу, не дожидаясь ответа сервера
  ratePend++; rateSent = { hid, score };
  let ok = false;
  try {
    await api(`/rooms/${roomId}/rate`, { method: 'POST', body: { hid, score, cid: me.cid, by: me.name } }); ok = true;
  } catch (err) { toast(err.message, true); } finally {
    // всё дошло: шкала встаёт по состоянию сервера, капсула отвечает средней и сворачивается
    // (с паузой: ответ на запрос приходит раньше нового состояния комнаты, а выбранную цифру надо успеть увидеть)
    if (!--ratePend) {
      rateSent = null;
      setTimeout(() => {
        if (ratePend) return;
        if (ok && score && rateOpen === hid) rateOpen = null;
        renderRate();
        if (detailHid === hid) showHist(hid);
      }, 420);
    }
  }
});

// ---------- варианты прокрута: панель вырастает из «Крутить» вверх, сама кнопка остаётся её нижним краем ----------
const optsOpen = () => $('#spinOptBtn').getAttribute('aria-expanded') === 'true';
function setOpts(on) {
  if (on === optsOpen()) return;
  const el = $('#spinMenu'), go = $('#spinOptBtn').getBoundingClientRect();
  setAttr($('#spinOptBtn'), 'aria-expanded', String(on));
  $('#spinRow').classList.toggle('open', on);
  el.hidden = false; el.inert = !on;
  if (on) { $('#outShow').checked = settings.showOut; $$('#spinMenu .pick').forEach(placeSeg); }
  const R = el.getBoundingClientRect();
  el._run?.cancel();
  el._run = edge(el, on ? go : R, on ? R : go)(el, 28);
  el._run.onfinish = () => { el.hidden = !on; };
  for (const c of el.children) c.animate([{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: on ? 240 : 140, delay: on ? 80 : 0, fill: 'both' });
}
$('#spinOptBtn').addEventListener('click', () => setOpts(!optsOpen()));
$('#spinRow').addEventListener('focusout', e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpts(false); });

function setMode(m) {
  const elim = m === 'elimination', rows = () => {
    $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    // на выбывании длительность задаёт темп серии, ползунок только для обычного режима
    $('#autoWrap').hidden = $('#outWrap').hidden = !elim; $('#durField').hidden = elim;
  };
  settings.mode = m; ls.set('mode', m);
  if (optsOpen()) reshape($('#spinMenu'), rows, true); else rows();
  placeSeg($('#modeSeg'));
  if (state && !spinningSid && !state.spin) syncWheel();
  render();
}
$('#modeSeg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
function setDur(v) {
  const el = $('#duration');
  settings.duration = v; ls.set('dur', v);
  el.value = v; el.style.setProperty('--f', v / el.max);
  $('#durVal').textContent = v ? `${v} с` : 'сразу';
}
$('#duration').addEventListener('input', e => setDur(Number(e.target.value)));
function setDelay(v) {
  settings.delay = v;
  $$('#delaySeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.delay) === v));
  placeSeg($('#delaySeg'));
}
$('#delaySeg').addEventListener('click', e => { const b = e.target.closest('[data-delay]'); if (b) setDelay(Number(b.dataset.delay)); });
$('#autoSpin').checked = settings.auto;
$('#autoSpin').addEventListener('change', e => { settings.auto = e.target.checked; ls.set('auto', settings.auto); });
$('#outShow').addEventListener('change', e => {
  settings.showOut = e.target.checked; ls.set('showOut', settings.showOut);
});
setMode(settings.mode); setDur(settings.duration); setDelay(settings.delay);

// ---------- полка плоского колеса: с топ-5 до финала оставшиеся стоят карточками, под меткой — ярче ----------
function renderShelf(list) {
  const box = $('#shelf'), ids = list.map(f => f.id).join();
  if (box.dataset.ids === ids) return;
  box.dataset.ids = ids;
  Motion.flip([...box.children].filter(c => list.some(f => f.id === c.dataset.id)), () => {
    for (const c of [...box.children]) if (!list.some(f => f.id === c.dataset.id)) c.remove();
    for (const f of list) if (!box.querySelector(`[data-id="${CSS.escape(f.id)}"]`)) box.append(mkEl(`<span class="po" data-id="${esc(f.id)}" style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</span>`));
  });
  if (wheel.curId) box.querySelector(`[data-id="${CSS.escape(wheel.curId)}"]`)?.classList.add('on');
}

// ---------- сообщения и реакции: выходят из лица автора справа сверху и живут над сценой ----------
const SAY_MS = 7000;
// лицо автора; среди видимых его нет — кружок «+N», самого ряда не видно — правый верхний угол
function faceAt(pid) {
  const all = [...$('#people').children].filter(n => n.offsetWidth), face = all.find(n => n.dataset.person === pid) || all.find(n => !n.dataset.person) || all[0];
  return face ? face.getBoundingClientRect() : { left: innerWidth - 60, top: 24, width: 40, height: 40 };
}
const faceHtml = (pid, name) => avaHtml(pid, name, prof(pid), avatarFor(pid), 'ava');
function flyMessage(msg) {
  if (!settings.flyChat && !msg.guess && !msg.win) return;
  const pid = msg.pid || '', name = msg.name || '', box = $('#says'), slim = innerWidth < 768;
  const el = mkEl(`<div class="say${msg.win ? ' win' : msg.guess ? ' guess' : ''}${msg.close ? ' close' : ''}">${faceHtml(pid, name)}<span>${nick(pid, name)} ${esc(msg.text)}</span></div>`);
  // новое встаёт под лица, прежние сдвигаются вниз; лишнее уходит
  Motion.flip([...box.children], () => box.prepend(el), { response: 0.45 });
  const face = faceAt(pid), r = el.getBoundingClientRect(), leave = n => { if (n._bye) return; n._bye = true; Motion.to(n, { o: 0, s: 0.96 }, { response: 0.3 }).then(() => n.remove()); };
  // растёт из угла, где в нём стоит лицо
  Motion.to(el, { x: 0, y: 0, s: 1, o: 1 }, { from: { x: face.left + face.width / 2 - r.left - r.width / 2, y: face.top + face.height / 2 - r.top - r.height / 2, s: 0.2, o: 0 }, response: 0.5, bounce: 0.12 });
  [...box.children].filter(n => !n._bye).slice(slim ? 2 : 4).forEach(leave);
  setTimeout(leave, SAY_MS, el);
}
const RX = { clap: '👏', fire: '🔥', laugh: '😂', love: '😍', wow: '😮', skull: '💀', party: '🎉' };
function spawnReaction(kind, pid, name) {
  if (kind === 'crow') return void mode('stage', () => crowFly(pid, name));
  const layer = $('#reactLayer');
  if (!RX[kind] || layer.childElementCount > 40) return;
  const face = faceAt(pid), el = mkEl(`<div class="rx"><span>${RX[kind]}</span>${faceHtml(pid || '', name || '')}</div>`);
  // своя реакция летит из нажатой кнопки (rxFrom, panels.js), чужая — из лица
  const own = pid === myPid() && rxFrom?.kind === kind && Date.now() - rxFrom.at < 3000, x0 = own ? rxFrom.x : face.left + face.width / 2, y0 = own ? rxFrom.y : face.top + face.height / 2;
  // встаёт где-то над кольцом, выше названия и «Крутить»
  // и левее сообщений
  const x = (innerWidth - sideNow) * (0.12 + Math.random() * (innerWidth < 768 ? 0.44 : 0.58)), y = innerHeight * (0.2 + Math.random() * 0.24), tilt = Math.random() * 24 - 12;
  layer.append(el);
  const at = (px, py, s, a) => `translate(${px.toFixed(0)}px, ${py.toFixed(0)}px) scale(${s}) rotate(${a.toFixed(0)}deg)`;
  el.animate(reduceMotion ? [{ transform: at(x, y, 1, 0), opacity: 0 }, { transform: at(x, y, 1, 0), opacity: 1, offset: 0.12 }, { transform: at(x, y, 1, 0), opacity: 1, offset: 0.8 }, { transform: at(x, y, 1, 0), opacity: 0 }] : [
    { transform: at(x0, y0, 0.2, 0), opacity: 0, easing: 'cubic-bezier(.2, .7, .3, 1)' },
    { opacity: 1, offset: 0.06 },
    { transform: at(x, y, 1.15, tilt), offset: 0.3, easing: 'ease-in-out' },
    { transform: at(x, y - 8, 1, -tilt * 0.4), offset: 0.45, easing: 'ease-in-out' },
    { transform: at(x, y - 26, 1, tilt * 0.3), opacity: 1, offset: 0.82, easing: 'ease-in' },
    { transform: at(x, y - 60, 0.9, 0), opacity: 0 },
  ], { duration: 2600 }).onfinish = () => el.remove();
}

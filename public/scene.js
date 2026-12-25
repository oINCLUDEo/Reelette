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
function flashOut(f) {
  outShown = true;
  setFast(false);
  setCurrent(f.title, { out: true });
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

// ---------- выбыл: постер встаёт к метке, темнеет и уходит в пол, за ним уже стоит следующий ----------
let outPo = null, sinkT = 0;
function hitWheel(f) {
  if (!f || reduceMotion) return;
  if (!wheel.rect) return knockOut(f);
  showOut(f, true);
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
// quick — без показа; «показывать выбывших» держит постер две секунды (убирает closeWin из room.js). Низ обёртки — линия пола
function showOut(f, quick = false) {
  sinkOut();
  const from = posterAt(f.id), r = wheel.rect?.(f.id, true) || flatSpot(), wrap = mkEl('<div class="po-out"></div>'), el = posterEl(f, r);
  wrap.style.height = `${r.top + r.height}px`; wrap.append(el); $('#room').append(wrap);
  if (wheel.rect) wheel.hide(f.id); else wheel.knock(f.id);
  outPo = { id: f.id, wrap, el, h: r.height };
  Motion.to(el, quick ? { x: 0, y: 0, s: 1 } : { x: 0, y: -r.height * 0.05, s: 1.1 }, { from: shift(from, r), response: 0.5, bounce: quick ? 0 : 0.1 });
  clearTimeout(outTimer); outTimer = setTimeout(clearOut, quick ? 1050 : 2500); // зачёркнутое название стоит вместе с постером
}
// на плоском колесе показываем крупно посередине: из узкого сектора постера не видно
const flatSpot = () => { const b = $('#wheelBox').getBoundingClientRect(), w = b.width * 0.4; return { left: b.left + (b.width - w) / 2, top: b.top + (b.height - w * 1.5) / 2, width: w, height: w * 1.5 }; };
function sinkOut() {
  clearTimeout(sinkT);
  if (!outPo) return;
  const { id, wrap, el, h } = outPo; outPo = null;
  if (wheel.rect) el.classList.add('dim'); // уходит в пол, а у плоского колеса пола нет — гаснет на месте
  Motion.to(el, wheel.rect ? { x: 0, y: h * 1.2, s: 1 } : { x: 0, y: 0, s: 0.8, o: 0 }, { response: wheel.rect ? 0.8 : 0.4 }).then(() => { wrap.remove(); if (wheel.hidden?.has(id)) wheel.hide(null); });
}

// ---------- обманки выбывания (server.js TRICKS): всё как при настоящем вылете, но фильм остаётся ----------
// Шаги считаются от времени сервера, поэтому у всех на экране одно и то же. Зашедший посреди обманки видит только её конец
let trickT = [];
function runSteps(steps, since) { trickT = steps.filter(([t]) => t > since - 200).map(([t, fn]) => setTimeout(fn, t - since)); }
const snd = name => { if (settings.sound) Sfx[name](); };
const holdTitle = (f, out) => { setFast(false); outShown = true; clearTimeout(outTimer); setCurrent(f.title, { out }); updateNow(f); }; // держится, пока его не сменит следующий шаг
function playTrick(spin, done) {
  const { kind, id, wait, run, offset } = spin.trick, f = state.films.find(x => x.id === id), gone = spin.filmId, since = Date.now() + serverOffset - spin.startedAt - spin.duration * 1000;
  wheel.front?.(id); // под меткой стоит он, пока колесо не поедет дальше
  const steps = [];
  if (f && since < 400) {
    steps.push([150, () => { snd('out'); holdTitle(f, true); }]);
    if (kind === 'stuck') {
      let back = () => {};
      if (!reduceMotion) steps.push([160, () => { back = stick(f); }]);
      steps.push([1750, () => { back(); snd('saved'); holdTitle(f, false); }]);
    } else {
      const dark = on => { if (reduceMotion) return; document.body.classList.toggle('lights-out', on); wheel.light?.(on ? 'dark' : 'focus'); snd('lamp'); if (!on) wheel.land(); };
      steps.push([800, () => dark(true)], [1350, () => { snd('thud'); if (wheel.rect) wheel.hide(gone); else wheel.knock(gone); }], [2150, () => { dark(false); holdTitle(f, false); }]);
    }
  }
  steps.push([wait * 1000, () => {
    trickT = []; outShown = false;
    // съезжает на соседа или на пустое место — там прокрут и кончается на самом деле
    wheel.spin({ ...spin, turns: 0, duration: run, stage: null, nudge: true }, Wheel.endAngle({ ...spin, filmId: id, offset }), Math.max(0, Date.now() + serverOffset - spin.startedAt - (spin.duration + wait) * 1000), done);
  }]);
  runSteps(steps, since);
}
// фильм уходит вниз и застревает на полпути; в ответе — функция, которая вернёт его на место
function stick(f) {
  if (!wheel.rect) return knockOut(f, true) || (() => {});
  showOut(f, true); clearTimeout(outTimer);
  const { wrap, el, h } = outPo;
  sinkT = setTimeout(() => {
    el.classList.add('dim'); Motion.to(el, { x: 0, y: h * 0.56, s: 1 }, { response: 0.6 });
    sinkT = setTimeout(() => { Motion.to(el, { x: 0, y: h * 0.5, s: 1 }, { response: 0.16, bounce: 0.5 }); }, 850); // дёрнулся
  }, 340);
  return () => {
    clearTimeout(sinkT); if (outPo?.el !== el) return;
    outPo = null; el.classList.remove('dim');
    Motion.to(el, { x: 0, y: 0, s: 1 }, { response: 0.4, bounce: 0.2 }).then(() => { wrap.remove(); if (wheel.hidden?.has(f.id)) wheel.hide(null); wheel.land(); });
  };
}
// «Вернулся»: лампа тлеет, из-под стола гул, и у метки встаёт фильм, который выбыл давно. list — всё колесо вместе с ним
function comeBack(spin, list) {
  const f = state.films.find(x => x.id === spin.trick.id), left = spin.startedAt - Date.now() - serverOffset;
  setCine(true); setFast(false); outShown = true; clearTimeout(outTimer); setCurrent(' ', { still: true }); updateNow(null);
  wheel.light?.('ember'); snd('rise');
  let card = null;
  runSteps([[left - 3300, () => {
    wheel.front?.(f.id); wheel.setItems(list);
    if (!wheel.rect && !reduceMotion) { card = posterEl(f, flatSpot()); card.classList.add('risen'); $('#room').append(card); Motion.to(card, { s: 1, o: 1, y: 0 }, { from: { s: 0.8, o: 0, y: 60 }, response: 0.6 }); }
  }], [left - 2500, () => { wheel.light?.('focus'); wheel.land(); snd('saved'); holdTitle(f, false); }],
  [left - 700, () => { if (card) Motion.to(card, { s: 0.2, o: 0 }, { response: 0.45 }).then(() => card.remove()); trickT = []; }]], 0);
}
// прокрут оборвался посреди обманки: ничего не должно остаться спрятанным
function stopTrick() {
  document.body.classList.remove('lights-out');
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
function showWin(f, kind) {
  if (kind === 'out') return showOut(f);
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

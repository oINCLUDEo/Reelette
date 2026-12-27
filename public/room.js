'use strict';
// Комната: состояние, связь с сервером, прокрут, шансы, звук и музыка, действия. Разметку не пишет — зовёт
// scene.js (сцена: showCurrent, renderScene, setCine, setStage, launchFx, landFx, hitWheel, flashOut, showWin, closeWin, flyMessage, spawnReaction)
// и panels.js (панели: renderPanels, renderPeople, renderMusic, showDetail, onCoins, askName, checkNews).
// Файлы — обычные <script> с общей областью видимости; колесо и связь запускает start() после загрузки всех.
const roomId = location.pathname.split('/')[2];
const me = { name: ls.get('name', ''), cid: ls.get('cid', '') };
if (!me.cid) { me.cid = Math.random().toString(36).slice(2, 12); ls.set('cid', me.cid); }

let state = null;
let spinningSid = null;
let doneSid = null; // последний доведённый до конца прокрут
let curSpin = null; // прокрут, который сейчас крутится у нас (сообщение о нём бывает раньше состояния)
let serverOffset = 0;
let es = null;
let wheel = null, season = null; // создаёт start(); season — зима (season.js)
let provider = 'none';
// серия «до победителя» по умолчанию включена: на выбывании колесо само крутит до финала
// дуэль убрана: кто выбирал её последней, тот попадает в обычный режим
const settings = { mode: ['elimination', 'race'].includes(ls.get('mode', '')) ? ls.get('mode', '') : 'normal', duration: ls.get('dur', 12), auto: ls.get('auto', true), sound: ls.get('sound', true), showOut: ls.get('showOut', false), flyChat: ls.get('flyChat', true), lite: ls.get('lite', false), music: ls.get('music', false), delay: 0 };
let people = [];
let countdown = null; // секунд до старта, пока идёт отсчёт
let countdownTimer = null;
let filmOn = false; // идёт «Фильм года» (modes/premiere.js): кольцо снимается в нём, состояние комнаты его не трогает

// ---- второстепенные режимы: файл из modes/ и старые стили (modes/legacy.css) грузятся, когда понадобились ----
// mode('profile', () => openProfile(pid, name)) — загрузить и позвать; сбой — уведомление, следующий вызов пробует снова
// стили режима: 'legacy' — старые, иначе свой файл modes/<имя>.css
const MODE_CSS = { show: 'show', stage: 'legacy', recap: 'recap', watch: 'watch', profile: 'profile', premiere: 'premiere', exits: 'exits', fx: 'fx', race: 'race' };
const MODE_NEEDS = { race: 'race-sim' }; // что загрузить перед самим файлом
const MODES = {};
const loadTag = el => new Promise((ok, no) => { el.onload = ok; el.onerror = () => { el.remove(); no(new Error('Не загрузилось, попробуйте ещё раз')); }; document.head.append(el); });
const once = (key, load) => (MODES[key] ||= load().catch(e => { delete MODES[key]; throw e; }));
function mode(name, fn) {
  const css = MODE_CSS[name];
  if (css === 'legacy') needFont('Onest:wght@400;500;600;700;800&family=Carlito:ital,wght@0,400;0,700;1,400&family=Alan+Sans:wght@700');
  return Promise.all([
    once(css + '.css', () => loadTag(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `/modes/${css}.css` }))),
    once(name, async () => { for (const file of [MODE_NEEDS[name], name]) if (file) await loadTag(Object.assign(document.createElement('script'), { src: `/modes/${file}.js` })); }),
  ]).then(() => fn?.(), e => { if (fn) toast(e.message, true); }); // загрузка впрок молчит
}
// шрифты Google сверх двух основных: ссылка добавляется один раз, когда шрифт правда понадобился
function needFont(family) {
  if (needFont[family]) return;
  needFont[family] = true;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${family}&display=swap` }));
}

// Лёгкий режим — личная настройка: эффекты ников и рамок стоят статичным кадром, сцена рисуется экономнее (html.fx-lite).
// ?fx=lite / ?fx=full в адресе — принудительно, для проверки
const fxForce = new URLSearchParams(location.search).get('fx');
function applyLite() {
  const c = document.documentElement.classList, on = fxForce ? fxForce === 'lite' : settings.lite;
  c.toggle('fx-lite', on);
  wheel?.lite?.(on);
  season?.sync();
  c.toggle('nick-still', on || reduceMotion); // ники и рамки не двигаются нигде (nicks.css)
}
applyLite();
rmQuery.addEventListener?.('change', applyLite);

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

// короткий сигнал отсчёта, на старте выше
function beep(go) {
  if (settings.sound) Sfx.beep(go);
}
// музыка прокрута подстраивает темп под скорость колеса; общий трек играет на своей громкости.
// В серии музыка между прокрутами не выключается.
let musicLive = false;
function musicOn() {
  musicLive = true;
  if (settings.music && state?.music?.auto !== 'start') Sfx.spinStart(() => (curSpin?.race ? window.RaceShow?.speed : wheel.speed) || 0);
}
function musicOff() {
  if (!musicLive) return;
  musicLive = false;
  Sfx.spinStop();
}

// сердцебиение на доползании финала
let heartTimer = null;
// заставки выбывания (modes/show.js) прерваны или отыграли; файл мог и не загружаться
function endDrama() {
  clearInterval(heartTimer); heartTimer = null;
  window.hideShow?.();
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
    if (state && !spinningSid && !state.spin) syncWheel(); // кто-то сменил цвет ника или отделку постеров
    render(); if (people.length) renderPeople(people); return;
  }
  if (msg.type === 'react') { spawnReaction(msg.kind, msg.pid, msg.name); return; }
  if (msg.type === 'throw') { mode('stage', () => throwItem(msg)); return; }
  if (msg.type === 'watch') {
    if (msg.pid === myPid()) return;
    toast(`${msg.by} включил(а) «${msg.title}»`);
    mode('watch', () => openWatch(msg.filmId, msg.by, msg.link));
    return;
  }
  if (msg.type === 'chat') {
    flyMessage(msg.msg);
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
    if (!state.spin && !spinningSid && !filmOn) { syncWheel(); wheel.setAngle(state.angle); }
    if (state.premiere || filmOn) mode('premiere', () => syncPremiere());
    // серию остановили между прокрутами: музыка прокрута больше не нужна
    if (!state.spin && !state.series && !spinningSid) musicOff();
    render();
    syncMusic();
    warmRace();
  } else if (msg.type === 'race') {
    if (state) state.race = msg.race;
    if (!document.hidden) mode('race', () => RaceShow.prep(msg.race)); // кто-то собирается запустить гонку: считаем заезд заранее, чтобы старт был без ожидания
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
    messageModal('<h2>Комнату удалили. <span class="m">Её больше нет на сервере.</span></h2><a class="bt bt-main" href="/">На главную</a>');
  }
}

// прокрут прерван: заставки, отсчёт, музыка и отложенное окно победителя убираются, колесо встаёт на серверный угол
function dropSpin() {
  clearTimeout(raceTimer); clearTimeout(raceTurn); window.RaceShow?.stop();
  stopTrick();
  stopCountdown();
  endDrama();
  musicOff();
  if (!winHold) { clearTimeout(finalTimer); clearTimeout(winSfxTimer); } // итог уже пришёл, а кадры отстали (вкладка спала): победителя всё равно показываем
  wheel.anim = null;
  wheel.mood = null;
  spinningSid = null;
  curSpin = null;
  wheel.setAngle(state.angle);
  syncWheel();
  setCine(false);
  spinSettled();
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
const NICK_FONTS = { unbounded: 'Unbounded:wght@700', pixel: 'Press+Start+2P', pacifico: 'Pacifico', russo: 'Russo+One' };
function nick(pid, name, p = prof(pid)) {
  if (NICK_FONTS[p.font]) needFont(NICK_FONTS[p.font]);
  const v = nickVars(p);
  const fx = p.effect && p.effect !== 'none' ? ` fx-${p.effect}` : '';
  const font = p.font && p.font !== 'default' ? ` nf-${p.font}` : '';
  const text = p.effect === 'wave' ? [...String(name)].map((ch, i) => `<span style="--i:${i}">${esc(ch)}</span>`).join('') : esc(name);
  const b = p.badge ? BADGES.find(x => x.id === p.badge) : null;
  return `<span class="nick-wrap"><span class="nick ${v.cls}${fx}${font}" style="${v.style}">${text}</span>`
    + (p.icon ? `<span class="nick-ico">${esc(p.icon)}</span>` : '')
    + (b ? `<i class="nick-badge" title="${esc(b.name)}"><svg viewBox="0 0 24 24">${b.icon}</svg></i>` : '') + '</span>';
}
const frameCls = (pid, p = prof(pid)) => (p.frame && p.frame !== 'none' ? ` frame-${p.frame}` : '');
const frameVars = (pid, p = prof(pid)) => nickVars(p).style;
// отделка постеров человека (nicks.css): класс и цвет неона для постера страницей, на кольце рисует lantern.js
const finCls = p => (p.finish && p.finish !== 'none' ? ` fin-${p.finish}` : '');
const finVars = p => { const c = nickColor(p); return c ? `--fc:${c};` : ''; };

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
const nickColor = p => { const c = p.color || ''; return c.startsWith('grad:') ? GRADS[c.slice(5)]?.[1] || '' : c; };
const authorColor = pid => nickColor(prof(pid));
const wheelItem = (f, weight) => ({ ...f, poster: pimg(f.poster), weight, color: authorColor(personOf(f)), finish: prof(personOf(f)).finish });
function syncWheel() {
  if (filmOn) return;
  const on = activeFilms(), list = winHold ? state.films.filter(f => f.id === winHold || on.includes(f)) : on; // победитель стоит на кольце, пока сцена его не заберёт (scene.js)
  const W = viewWeights(list);
  wheel.front?.(winHold || state.front); // на стоянке под меткой у всех один фильм
  wheel.setItems(markLast(list.map(f => wheelItem(f, W.get(f.id)))));
}
// лицо над постером: на выбывании у человека остался последний фильм, а было их больше
function markLast(items) {
  if (!state.eliminated.length || items.length < 3) return items;
  const byId = new Map(state.films.map(f => [f.id, f])), who = id => { const f = byId.get(id); return f ? personOf(f) : ''; }, left = new Map();
  for (const i of items) left.set(who(i.id), (left.get(who(i.id)) || 0) + 1);
  const lost = new Set(state.eliminated.map(who));
  if (left.size > 1) for (const i of items) { const pid = who(i.id); if (left.get(pid) === 1 && lost.has(pid)) { i.face = pid; faceOf(pid, byId.get(i.id).addedBy || ''); } }
  return items;
}

// ---- гонка: заезд идёт поверх сцены (modes/race.js), кольцо под ним встаёт на победителя за миг до конца — оттуда он и выйдет ----
let raceTimer = null, raceTurn = null, raceAsk = null;
// выбран режим «Гонка»: сервер готовит трассу под нынешнее число фильмов, страница считает её заранее
function warmRace() {
  if (settings.mode !== 'race' || !state || state.spin) return;
  const n = activeFilms().length; clearTimeout(raceAsk);
  if (state.race?.n === n) mode('race', () => RaceShow.prep(state.race));
  else if (n >= 2) raceAsk = setTimeout(() => api(`/rooms/${roomId}/race`, { method: 'POST', body: { cid: me.cid } }).catch(() => {}), 900);
}
function runRace(spin) {
  clearTimeout(finalTimer); clearTimeout(winSfxTimer); clearTimeout(raceTimer); clearTimeout(raceTurn);
  spinningSid = spin.sid; curSpin = spin; stopTrick();
  const byId = new Map(state.films.map(f => [f.id, f])), lead = spin.race.lead * 1000, elapsed = Date.now() + serverOffset - spin.startedAt, end = Wheel.endAngle(spin), mine = f => curSpin?.sid === spin.sid && f();
  wheel.setItems(spin.snapshot.filter(s => byId.has(s.id)).map(s => wheelItem(byId.get(s.id), s.weight)), { snap: true });
  wheel.hide?.(null);
  if ((prof(personOf(byId.get(spin.filmId) || {})).exit || 'none') !== 'none') mode('exits');
  closeWin(); stopCountdown(); clearOut(); endDrama(); setStage(null);
  const open = wait => setTimeout(() => mine(() => { mode('race', () => mine(() => RaceShow.show(spin, spin.race.ids.map(id => byId.get(id) || { id, title: 'Без названия' })))); }), wait);
  if (elapsed < -lead) { musicOff(); mode('race', () => RaceShow.prep(spin.race)); startCountdown({ ...spin, startedAt: spin.startedAt - lead, open }); }
  else { musicOn(); setCine(true); if (elapsed < 0) launchAt(spin, elapsed + lead); open(elapsed < 0 ? 450 : 0); }
  raceTurn = setTimeout(() => mine(() => { if (document.body.classList.contains('race-on')) wheel.setAngle(end); }), Math.max(0, spin.duration * 1000 - elapsed - 1500));
  raceTimer = setTimeout(() => mine(() => {
    wheel.setAngle(end); wheel.light?.('focus'); spinSettled();
    doneSid = spin.sid; spinningSid = null; curSpin = null; musicOff();
    if (!state.spin || state.spin.sid === spin.sid) { state.angle = end; if (!state.spin) syncWheel(); }
    window.RaceShow?.stop(); setCine(false); render();
  }), Math.max(0, spin.duration * 1000 - elapsed));
  render();
}
function runSpin(spin) {
  if (spin.race) return runRace(spin);
  clearTimeout(finalTimer); clearTimeout(winSfxTimer); // окно и фанфара прошлого финала не всплывают поверх нового прокрута
  spinningSid = spin.sid;
  curSpin = spin;
  const byId = new Map(state.films.map(f => [f.id, f]));
  stopTrick();
  const elapsed = Date.now() + serverOffset - spin.startedAt, trick = spin.trick;
  const list = markLast(spin.snapshot.filter(s => byId.has(s.id)).map(s => wheelItem(byId.get(s.id), s.weight)));
  const back = trick?.kind === 'back' && elapsed < -3500 && byId.has(trick.id); // обманка «Вернулся»: этот фильм встанет на колесо у всех на глазах
  wheel.setItems(back ? list.filter(i => i.id !== trick.id) : list, { snap: true });
  wheel.hide?.(null); // выбывшие с кольца уже сняты, прятать некого
  // у кого-то на кольце есть выход: файл грузится сейчас, чтобы у победителя не ждать
  if (spin.snapshot.some(s => byId.has(s.id) && (prof(personOf(byId.get(s.id))).exit || 'none') !== 'none')) mode('exits');
  closeWin();
  stopCountdown();
  clearOut();
  endDrama();
  setStage(spin.stage);
  // глава этапа («Топ-15», «Топ-5» с парадом) и финал: сервер дал под них паузу перед стартом. Файл заставок обычно уже загружен
  // (render), но прокрут его не ждёт: не успел — колесо идёт без заставки, опоздавшую showDrama пропустит сама
  if (spin.chapter || spin.stage === 'semi' || spin.stage === 'final') mode('show', () => { if (curSpin?.sid === spin.sid) showDrama(spin); });
  if (elapsed < 0) {
    if (!spin.chapter && !back) musicOff(); // перед стартом тишина и отсчёт; на главе музыка серии не прерывается
    startCountdown(spin);
    if (back) comeBack(spin, list);
  } else {
    musicOn();
    launchAt(spin, elapsed);
    setCine(true);
  }
  if (spin.stage === 'final') {
    heartTimer = setInterval(() => {
      if (!wheel.anim || !(wheel.speed > 0 && wheel.speed < 0.35)) return;
      if (settings.sound) Sfx.heart();
    }, 860);
  }
  // зашедший, когда колесо уже стоит, остановку не видит: без вспышки и осколков
  const live = elapsed < spin.duration * 1000;
  const settle = () => {
    spinSettled(); // короткий прокрут мог встать, не дойдя до медленного хода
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
    // в серии управление не возвращается между прокрутами, иначе прыгало бы каждые несколько секунд
    if (!state.series || spin.stage === 'final') setCine(false);
    render();
  };
  const show = trick && trick.kind !== 'back'; // встанет, но это ещё не конец (scene.js playTrick). run — остановка ложная, колесо поедет дальше
  wheel.spin(show && trick.run ? { ...spin, filmId: trick.id, offset: trick.offset } : spin, state.angle, elapsed, () => {
    if (live) landFx();
    if (show) playTrick(spin, () => { if (trick.run) landFx(); settle(); }); else settle();
  });
  render();
}

// с замахом (полуфинал, финал) вспышка старта идёт, когда колесо срывается вперёд, а не когда оттягивается
function launchAt(spin, elapsed = 0) {
  const d = Math.min(Wheel.feel(spin.stage).wind, spin.duration * 250) - elapsed;
  if (d > -250) setTimeout(() => { if (curSpin?.sid === spin.sid) launchFx(); }, Math.max(0, d));
}
function startCountdown(spin) {
  // пауза под главу — не отсчёт: без сигналов; у заставки финала своя музыка, сигналы бы в неё врезались
  const quiet = Boolean(spin.chapter) || spin.stage === 'final' || spin.trick?.kind === 'back';
  const step = () => {
    const left = spin.startedAt - (Date.now() + serverOffset);
    if (left <= 0) {
      stopCountdown();
      window.hideFinale?.();
      if (!quiet) beep(true);
      musicOn();
      launchAt(spin);
      setCine(true);
      spin.open?.(450); // гонка: искра долетела до лампы — и открывается трасса
      render();
      return;
    }
    const sec = Math.ceil(left / 1000);
    if (sec !== countdown) {
      countdown = sec;
      if (!quiet) beep(false);
      render();
      beatSpin();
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
  if (msg.mode !== 'elimination') holdWin(f, msg.mode === 'final');
  // в гонке фанфара уже прозвучала на финише
  if (msg.mode !== 'elimination' && msg.mode !== 'race' && settings.music) { clearTimeout(winSfxTimer); winSfxTimer = setTimeout(() => Sfx.win(), msg.mode === 'final' ? 1700 : 0); }
  if (msg.mode === 'elimination') {
    const more = (msg.more || []).map(filmOf).filter(Boolean);
    if (settings.sound) Sfx.out();
    flashOut(f, more);
    // на разгоне хватает зачёркнутого названия и падающего постера, окно — когда осталось от двух до пяти.
    // В финале окна нет: проигравший падает, а победитель следом вылетает из открытого колеса
    const withModal = settings.showOut && msg.left <= 5 && msg.left > 1 && !more.length;
    if (msg.last && msg.left > 1) farewell(f, msg.last, withModal ? 3100 : 1000);
    if (wheel.hidden?.has(f.id) || wheel.lost.has(f.id)) { setTimeout(() => hideOn(f.id, false), 1000); return; } // пропал в темноте (обманка): падать уже нечему
    hitWheel(withModal ? null : f, msg.way, more, msg.left);
    if (!withModal) return;
    showWin(f, 'out', msg.way);
    if (msg.left > 1) setTimeout(() => closeWin(f.id), 2300);
  } else if (msg.mode === 'final') {
    clearTimeout(finalTimer);
    finalTimer = setTimeout(() => showWin(f, 'win'), 1700);
  } else showWin(f, 'win');
}

const monthKey = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 7); // по Москве, как на сервере
const prevMonthKey = () => { const d = new Date(Date.now() + 3 * 3600e3); d.setUTCDate(0); return d.toISOString().slice(0, 7); };

// ---- отрисовка ----
// всё, что нужно экрану, считается один раз на обновление и отдаётся видам
function roomView() {
  const spinning = Boolean(spinningSid || state.spin), sp = state.spin || curSpin;
  const active = activeFilms(), W = chanceWeights(active), owner = isRoomOwner();
  const elimTotal = active.length + state.eliminated.length;
  return {
    spinning, sp, counting: countdown !== null,
    active, W, total: active.reduce((s, f) => s + W.get(f.id), 0),
    owner, locked: Boolean(state.spinLock) && !owner, // крутить может только создатель
    // выбывание идёт: «осталось 50 из 50» до старта ничего не говорит
    elimTotal, elimOn: elimTotal > 1 && (state.eliminated.length > 0 || (spinning && sp?.mode === 'elimination')),
  };
}
function render() {
  if (!state) return;
  const v = roomView();
  // колесо стоит и серии нет — управление на месте
  if (!v.spinning && !state.series && !filmOn) setCine(false);
  // серию остановили между прокрутами: этап выбывания больше не держим (после финала его снимает таймер окна победителя)
  if (!v.spinning && !state.series && document.body.dataset.stage && document.body.dataset.stage !== 'final') setStage(null);
  if (elimView()) { mode('show'); if (!reduceMotion && !MODES.fx) mode('fx', () => Fx.warm(() => !wheel.anim)); } // заставки и вылеты нужны по секундам — грузим заранее
  renderScene(v);
  renderPanels(v);
  const quiz = Boolean(state.quiz), karaoke = Boolean(state.karaoke) && !quiz;
  document.body.classList.toggle('karaoke-on', quiz || karaoke); // сцена караоке или игры на всю страницу
  if (quiz || karaoke) { closeWin(); mode('stage', () => renderStageMode()); } else $('#oldStage').hidden = true;
}

// ---- общая музыка из YouTube ----
// Сервер хранит, когда трек был на нуле (startedAt) или на какой секунде пауза (pausedAt).
// Каждый плеер считает ожидаемую позицию сам и подтягивается, если ушёл больше чем на 2,5 с.
let yt = null, ytReady = false, ytVid = null;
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
  const pos = m.pausedAt != null ? m.pausedAt : Math.max(0, (Date.now() + serverOffset - m.startedAt) / 1000);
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

function ytVolume() {
  if (!ytReady) return;
  const v = Number($('#ytVol').value);
  yt.setVolume(Math.round(filmOn ? v * 0.25 : v)); // «Фильм года» идёт под свой звук, музыка комнаты — тихим фоном
}
let ytHostCur = '#ytHost', ytAuto = false; // ytAuto — играет музыка старта
function dropYt() {
  if (!yt) return;
  yt.destroy(); yt = null; ytReady = false; ytVid = null;
  $(ytHostCur).innerHTML = '';
}
function syncMusic() {
  const m = state?.music;
  const hostSel = state?.quiz ? '#qHost' : state?.karaoke ? '#kHost' : '#ytHost';
  if (ytHostCur !== hostSel) dropYt();
  renderMusic(m, hostSel === '#ytHost');
  if (!m) {
    ytWaitAt = ytBufAt = 0;
    if (!ytAuto || !ytReady) return dropYt();
    // музыка старта смолкает за секунду, а не обрывается
    ytAuto = false;
    const p = yt, v = p.getVolume();
    for (let i = 1; i <= 10; i++) setTimeout(() => { if (yt !== p || state?.music) return; if (i < 10) p.setVolume(v * (1 - i / 10)); else dropYt(); }, i * 100);
    return;
  }
  ytAuto = m.auto === 'start';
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
setTimeout(() => { if (state?.startTrack && !yt) loadYT(() => {}); }, 5000);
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

const setKaraoke = on => api(`/rooms/${roomId}`, { method: 'PATCH', body: { karaoke: on } }).catch(e => toast(e.message, true));

const restartMusic = () => { Sfx.unlock(); api(`/rooms/${roomId}/music/restart`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)); };

function setYtVol(v) {
  for (const el of [$('#ytVol'), $('#kVol'), $('#qVol')]) { el.value = v; el.style.setProperty('--f', v / 100); }
  ls.set('ytVol', v);
  ytVolume();
}

// ---- бейджи: зарабатываются сами по данным комнаты (ник показывает выбранный, профиль — все). old — за выключенные караоке и мелодию: видны, только если уже получены ----
const BADGES = [
  { id: 'critic', name: 'Кинокритик', need: 'оценить 5 фильмов', icon: '<path d="M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.4 6.8 19.2l1-5.9L3.5 9.2l5.9-.8z"/>', test: x => x.ratedGiven >= 5, prog: x => `${Math.min(5, x.ratedGiven)}/5` },
  { id: 'hitmaker', name: 'Хитмейкер', need: 'чтобы его фильмы выбрали 3 раза', icon: '<path d="M4 7h16v12H4z"/><path d="M8 3l4 4 4-4"/>', test: x => x.wins >= 3, prog: x => `${Math.min(3, x.wins)}/3` },
  { id: 'taste', name: 'Тонкий вкус', need: 'средняя оценка его фильмов от 8 (минимум 2 фильма)', icon: '<path d="M8 3h8l-1 7a3 3 0 0 1-6 0zM12 13v6M8 21h8"/>', test: x => x.avgOfHis >= 8 && x.ratedN >= 2, prog: x => (x.avgOfHis ? x.avgOfHis.toFixed(1).replace('.', ',') : '—') },
  { id: 'collector', name: 'Коллекционер', need: 'добавить 20 фильмов', icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>', test: x => x.added >= 20, prog: x => `${Math.min(20, x.added)}/20` },
  { id: 'singer', old: true, name: 'Меломан', need: 'спеть 5 песен', icon: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>', test: x => x.perfs >= 5, prog: x => `${Math.min(5, x.perfs)}/5` },
  { id: 'star', old: true, name: 'Звезда сцены', need: 'средний балл выступлений от 8 (минимум 2)', icon: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4M8.5 21h7"/>', test: x => x.perfAvg >= 8 && x.perfRated >= 2, prog: x => (x.perfAvg ? x.perfAvg.toFixed(1).replace('.', ',') : '—') },
  { id: 'quiz', old: true, name: 'Знаток', need: 'выиграть «Угадай мелодию»', icon: '<path d="M9 18V5l11-2v8"/><circle cx="6" cy="18" r="3"/><path d="M14 17l2 2 4-4"/>', test: x => x.quizWins >= 1, prog: x => `${x.quizWins}/1` },
  { id: 'soul', name: 'Душа компании', need: 'отправить 50 реакций', icon: '<path d="M12 20.5s-7.5-4.6-7.5-10.3A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z"/>', test: x => x.reacts >= 50, prog: x => `${Math.min(50, x.reacts)}/50` },
];

// лицо человека: картинка или буква на цветном кружке, с рамкой из профиля
const avaHtml = (pid, name, p, avatar, cls = 'profile-ava') => (avatar
  ? `<img class="${cls}${frameCls(pid, p)}" style="${frameVars(pid, p)}" src="${esc(avatar)}" data-face="${esc(name)}" alt="">`
  : `<span class="${cls}${frameCls(pid, p)}" style="background:hsl(${hue(name)} 55% 42%);${frameVars(pid, p)}">${initial(name)}</span>`);

// ---- фильтры (общие для комнаты) ----
function saveFilters(patch) {
  state.filters = { ...state.filters, ...patch };
  syncWheel();
  render();
  api(`/rooms/${roomId}`, { method: 'PATCH', body: { filters: state.filters } }).catch(e => toast(e.message, true));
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

// ---- монеты и ставки (вид — panels.js, анимации — coins.js) ----
const myCoins = () => state?.coins?.[myPid()] ?? 0;
let coinBusy = 0; // до этого момента число в кошельке ведёт анимация, состояние комнаты его не трогает
const odds = (W, total, id) => { const ch = total ? (W.get(id) || 0) / total : 0; return ch ? Math.min(5, Math.max(1.1, Math.round((0.9 / ch) * 10) / 10)) : 0; }; // как betOdds на сервере
const fmtOdds = x => '×' + String(x).replace('.', ',');

async function placeBet(f, amount) {
  try {
    if (amount) await api(`/rooms/${roomId}/bet`, { method: 'POST', body: { filmId: f.id, amount, cid: me.cid } });
    else await api(`/rooms/${roomId}/bet?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' });
  } catch (err) { toast(err.message, true); }
}
function showBets(results) {
  for (const r of results) {
    const t = state.films.find(f => f.id === r.filmId)?.title || state.history.find(h => h.film.id === r.filmId)?.film.title || 'фильм';
    if (r.pid === myPid()) { if (r.payout) winBet(r); else toast(`Ставка на «${t}» не сыграла`); }
    else if (r.payout) toast(`${r.name} выиграл(а) ${r.payout} на ставке ${fmtOdds(r.odds)}`);
  }
}

async function addFilms(films) {
  const r = await api(`/rooms/${roomId}/films`, { method: 'POST', body: { films, by: me.name, cid: me.cid } });
  toast(`Добавлено: ${r.added.length}${r.merged.length ? `, уже были: ${r.merged.length}` : ''}${r.voted.length ? `, за ${r.voted.length} из них отдан ваш голос` : ''}${r.series?.length ? `, сериалы пропущены: ${r.series.length}` : ''}`);
}
async function findFilm(q) {
  try { return (await api('/search?q=' + encodeURIComponent(q) + srcParam())).results.slice(0, 6); } catch { return []; }
}

async function spin() {
  if ($('#spinBtn').disabled || state?.karaoke || state?.quiz) return;
  Sfx.unlock(); // браузер разрешает звук только после клика
  if (settings.mode === 'race' && state.race?.n !== activeFilms().length) toast('Готовим трассу, пара секунд');
  try {
    await api(`/rooms/${roomId}/spin`, { method: 'POST', body: { mode: settings.mode, duration: settings.duration, auto: settings.auto, delay: settings.delay, by: me.name, cid: me.cid } });
  } catch (e) { toast(e.message, true); }
}

const srcParam = () => (state?.provider && state.provider !== 'none' ? '&src=' + encodeURIComponent(state.provider) : '');

// ---- старт: когда загрузились все файлы страницы ----
function start() {
  // объёмная сцена на весь экран, если браузер тянет WebGL2, иначе плоское колесо на квадратном холсте (room.css html.flat)
  const flat = typeof Lantern === 'undefined' || !Lantern.ok();
  document.documentElement.classList.toggle('flat', flat);
  if (flat) setTimeout(suggestGpu, 3000);
  wheel = new (flat ? Wheel : Lantern)($('#wheel'), { onTick: tick, onSlow: suggestLite, onCurrent: showCurrent, onPick: pickFilm });
  // снег ложится на «Крутить», пока она на экране
  season = Season($('#snow'), wheel, { seat: () => (document.body.classList.contains('cine') || $('#spinRow').hidden ? null : $('#spinBtn')) });
  season.on(newYear());
  placeScene();
  api('/config').then(c => { provider = c.provider; syncProvider(); checkNews(c.news); }).catch(() => {});
  Promise.all([api(`/rooms/${roomId}`), accountReady]).then(() => {
    if (account.user) me.name = account.user.name;
    if (me.name) connect(); else askName();
  }).catch(() => {
    messageModal('<h2>Комната не найдена. <span class="m">Возможно, её удалили или ссылка неполная.</span></h2><a class="bt bt-main" href="/">На главную</a>');
  });
}
addEventListener('DOMContentLoaded', start);

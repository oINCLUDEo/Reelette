// Reelette — сервер без зависимостей: статика, JSON API, SSE для синхронизации комнат.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { Worker } = require('node:worker_threads');
const { cast: castRace } = require('./public/modes/race-sim.js');

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const CHANGELOG = path.join(__dirname, 'CHANGELOG.md');
// номер последней записи «Что нового»: по нему страница решает, качать ли сам список
let newsId = '';
try { newsId = (fs.readFileSync(CHANGELOG, 'utf8').match(/^## (\d{4}-\d{2}-\d{2}\S*)/m) || [])[1] || ''; } catch {}
const KP_KEY = process.env.KINOPOISK_API_KEY || '';
const TMDB_KEY = process.env.TMDB_API_KEY || '';
const PROVIDER = (process.env.MOVIE_PROVIDER || (KP_KEY ? 'kinopoisk' : TMDB_KEY ? 'tmdb' : 'none')).toLowerCase();
// какие источники вообще доступны: между ними можно переключаться в настройках комнаты
const PROVIDERS = [KP_KEY && 'kinopoisk', TMDB_KEY && 'tmdb'].filter(Boolean);

// Docker env_file не снимает кавычки и пробелы, чистим сами
const envClean = k => (process.env[k] || '').trim().replace(/^["']|["']$/g, '').trim();
// ---------- оформление профилей: общее для всех комнат, data/profiles.json ----------
const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');
let profiles = {};
try { profiles = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf8')); } catch { profiles = {}; }
// «Ворона» из «Наших треков»: старый ролик удалили с YouTube, у кого он стоял победной музыкой — переезжает на новый
const CROW_VID = 'lBO0JZJLv-Y';
for (const p of Object.values(profiles)) if (p?.winTrack?.vid === 'RnMVb0lJ8LI') p.winTrack.vid = CROW_VID;
let profilesTimer = null;
function saveProfiles() {
  clearTimeout(profilesTimer);
  profilesTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(PROFILES_FILE + '.tmp', JSON.stringify(profiles));
      fs.renameSync(PROFILES_FILE + '.tmp', PROFILES_FILE);
    } catch (e) { console.error(`Не удалось сохранить ${PROFILES_FILE}: ${e.message}`); }
  }, 300);
}
const PROFILE_GRADS = ['sunset', 'neon', 'gold', 'ice', 'rainbow'];
const PROFILE_EFFECTS = ['none', 'glow', 'shimmer', 'pulse', 'glitch', 'wave', 'flicker', 'rainbow', 'gold', 'aurora', 'frost']; // gold, aurora — за монеты, frost дарят
const PROFILE_FRAMES = ['none', 'accent', 'neon', 'gold', 'rainbow', 'fire', 'ice', 'toxic', 'holo', 'plasma', 'crown', 'garland']; // plasma, crown — за монеты, garland дарят
const PROFILE_FINISHES = ['none', 'gold', 'foil', 'neon', 'frost']; // отделка постеров человека на кольце
const PROFILE_EXITS = ['none', 'confetti', 'petals', 'sparks', 'lights', 'glitch', 'snow']; // что происходит на сцене, когда выпал его фильм
const PROFILE_BANNERS = ['none', 'aurora', 'sunset', 'ocean', 'ember', 'night', 'live', 'stars'];
const PROFILE_FONTS = ['default', 'unbounded', 'pixel', 'pacifico', 'russo'];
const PROFILE_ICONS = ['', '👑', '🔥', '⭐', '🎤', '🎬', '💀', '👾', '🐸', '🌙', '⚡', '🍿', '🦄', '🎧'];
const PROFILE_BADGES = ['', 'critic', 'hitmaker', 'taste', 'collector', 'singer', 'star', 'soul', 'quiz'];
// баннер профиля: картинка только с хостов, которые отдаёт наш /img (постеры, обложки игр), видео — только трейлеры Steam
function cleanCover(c) {
  const img = String(c?.img || ''), video = String(c?.video || '');
  let host = '';
  try { host = new URL(img).hostname; } catch { return null; }
  if (!img.startsWith('https://') || !IMG_HOSTS.has(host)) return null;
  return { img: img.slice(0, 500), video: /^https:\/\/video\.[a-z]+\.steamstatic\.com\/[^\s"'<>]+\.(mp4|webm)(\?[^\s"'<>]*)?$/.test(video) ? video.slice(0, 500) : '' };
}
function cleanProfile(b) {
  const c = String(b.color || '');
  return {
    color: /^#[0-9a-f]{6}$/i.test(c) || (c.startsWith('grad:') && PROFILE_GRADS.includes(c.slice(5))) ? c : '',
    effect: PROFILE_EFFECTS.includes(b.effect) ? b.effect : 'none',
    frame: PROFILE_FRAMES.includes(b.frame) ? b.frame : 'none',
    finish: PROFILE_FINISHES.includes(b.finish) ? b.finish : 'none',
    exit: PROFILE_EXITS.includes(b.exit) ? b.exit : 'none',
    banner: PROFILE_BANNERS.includes(b.banner) ? b.banner : 'none',
    font: PROFILE_FONTS.includes(b.font) ? b.font : 'default',
    icon: PROFILE_ICONS.includes(b.icon) ? b.icon : '',
    badge: PROFILE_BADGES.includes(b.badge) ? b.badge : '',
    status: typeof b.status === 'string' ? b.status.trim().slice(0, 60) : '',
    cover: cleanCover(b.cover),
  };
}
const REACTIONS = ['clap', 'fire', 'laugh', 'love', 'wow', 'skull', 'party', 'crow'];

// ---------- лица: аватарки Discord, /face/<id> ----------
// В адресе аватарки её хеш. Человек сменил картинку — старый адрес отвечает 404, а он уже разошёлся по голосам и оценкам.
// Поэтому адрес у лица свой и постоянный, а картинка лежит у нас: data/faces/<id>.webp. Обновляется при входе,
// а с DISCORD_BOT_TOKEN ещё и сама раз в 6 часов, даже если человек давно не заходил.
const FACES_DIR = path.join(DATA_DIR, 'faces');
const BOT_TOKEN = envClean('DISCORD_BOT_TOKEN');
const faces = new Map(); // id → { urls: известные адреса, свежий первым; got, at, job }. Только те, кто у нас бывал: чужие id диск не займут
const faceFile = uid => path.join(FACES_DIR, uid + '.webp');
function knowFace(uid, url, fresh) {
  const f = faces.get(uid) || { urls: [], got: '', at: 0, job: null };
  faces.set(uid, f);
  if (url && fresh) f.urls = [url, ...f.urls.filter(x => x !== url)];
  else if (url && !f.urls.includes(url)) f.urls.push(url);
}
function loadFace(uid) {
  const f = faces.get(uid);
  return f.job ||= (async () => {
    f.at = Date.now();
    const now = BOT_TOKEN && await getJson(`https://discord.com/api/v10/users/${uid}`, { Authorization: 'Bot ' + BOT_TOKEN })
      .then(auth.avatarUrl, e => console.warn('Аватарка через бота:', e.message));
    for (const url of now ? [now] : f.urls) {
      if (url === f.got) return;
      const up = await fetch(url.replace('.png?size=64', '.webp?size=256'), { signal: AbortSignal.timeout(8000) }).catch(() => null);
      if (!up?.ok) continue;
      const body = Buffer.from(await up.arrayBuffer());
      fs.mkdirSync(FACES_DIR, { recursive: true });
      fs.writeFileSync(faceFile(uid) + '.tmp', body);
      fs.renameSync(faceFile(uid) + '.tmp', faceFile(uid));
      f.got = url;
      return;
    }
  })().catch(e => console.error(`Аватарка ${uid}: ${e.message}`)).finally(() => { f.job = null; });
}
async function sendFace(res, uid) {
  const f = faces.get(uid), read = () => { try { return fs.readFileSync(faceFile(uid)); } catch { return null; } };
  if (!f) return imgFail(res, 404, 'no face');
  let body = read();
  if (body ? BOT_TOKEN && Date.now() - f.at > 6 * 3600e3 : Date.now() - f.at > 10 * 60e3) loadFace(uid);
  if (!body) { await f.job; body = read(); } // своя картинка уже есть — отдаём сразу, новая подъедет к следующему разу
  if (!body) return imgFail(res, 404, 'no face');
  // стандартную аватарку Discord отдаёт только в PNG
  res.writeHead(200, { 'Content-Type': body[0] === 0x89 ? 'image/png' : 'image/webp', 'Content-Length': body.length, 'Cache-Control': 'public, max-age=600, stale-while-revalidate=86400' });
  res.end(body);
}

const auth = require('./auth')({
  dataDir: DATA_DIR,
  clientId: envClean('DISCORD_CLIENT_ID'),
  clientSecret: envClean('DISCORD_CLIENT_SECRET'),
  publicUrl: envClean('PUBLIC_URL'),
  onUser: (u, login) => { knowFace(u.id, u.avatar, true); if (login) Promise.resolve(faces.get(u.id).job).then(() => loadFace(u.id)); },
});

const MAX_FILMS = 200;
const MAX_HISTORY = 50;

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// караоке и «Угадай мелодию» выключены, код и стили целы. Включить: здесь true и снять hidden с #karaokeBtn и #quizBtn (room.html)
const PARTY = false;

// ---------- хранилище ----------
let rooms = {};
try { rooms = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { rooms = {}; }
for (const r of Object.values(rooms)) {
  r.spin = null; r.plan = null; r.quiz = null; r.gameSpin = null; r.gameSeries = null; r.premiere = null;
  delete r.duel; // дуэль убрана из сайта
  if (!PARTY) r.karaoke = false;
  if (r.music?.quiz || r.music?.auto === 'start') r.music = null;
  for (const h of r.history || []) { h.hid ||= crypto.randomBytes(4).toString('hex'); h.ratings ||= {}; }
  // статусов у игр больше нет: пройденные и заброшенные убраны из предложений, остальные — обычные
  for (const g of r.games || []) {
    if (g.status === 'done' || g.status === 'dropped') g.off = true;
    delete g.status;
    g.wants ||= []; g.skips ||= [];
  }
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DATA_FILE + '.tmp';
      const out = {};
      for (const [id, r] of Object.entries(rooms)) out[id] = { ...r, spin: null, plan: null, quiz: null, gameSpin: null, gameSeries: null, premiere: null };
      fs.writeFileSync(tmp, JSON.stringify(out));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) {
      // не роняем сервер: комнаты живут в памяти, пишем в лог причину
      console.error(`Не удалось сохранить ${DATA_FILE}: ${e.message}`);
    }
  }, 300);
}

// ---------- резервные копии: при запуске и раз в сутки все JSON из DATA_DIR (комнаты, профили, входы) копируются в backups/ГГГГ-ММ-ДД,
// хранятся последние 14 дней. Копия дня не перезаписывается: перезапуск после сбоя не затрёт хорошую копию испорченной.
// Спасают от ошибки в коде или неудачной правки руками; от гибели диска — нет, копии лежат на том же диске ----
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const BACKUP_KEEP = 14;
function backup() {
  try {
    const dir = path.join(BACKUP_DIR, new Date().toISOString().slice(0, 10));
    if (fs.existsSync(dir) || !fs.existsSync(DATA_DIR)) return;
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(DATA_DIR)) if (f.endsWith('.json')) fs.copyFileSync(path.join(DATA_DIR, f), path.join(dir, f));
    const days = fs.readdirSync(BACKUP_DIR).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    for (const d of days.slice(0, -BACKUP_KEEP)) fs.rmSync(path.join(BACKUP_DIR, d), { recursive: true, force: true });
  } catch (e) { console.error(`Не удалось сделать резервную копию: ${e.message}`); }
}
backup();
setInterval(backup, 3600 * 1000).unref(); // проверка раз в час: новая копия появляется, как только сменилась дата

// ---------- итоги месяца: то, чего нет в истории, копится по месяцам в r.stats['ГГГГ-ММ'] (в состояние комнаты не уходит) ----------
// shortcut: границы месяца и часы сеансов — по Москве (UTC+3), компания там; если появятся люди из других поясов — брать пояс из настроек комнаты
const MSK = 3 * 3600e3;
const monthOf = t => new Date(t + MSK).toISOString().slice(0, 7);
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
// статистика нескольких месяцев вместе: числа складываются, вложенное — по ключам, названия берутся последние
const addStats = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = typeof v === 'number' ? (a[k] || 0) + v : v && typeof v === 'object' ? addStats(a[k] || {}, v) : v; return a; };
function monthStats(r) {
  r.stats ||= {};
  const m = monthOf(Date.now());
  if (!r.stats[m]) {
    r.stats[m] = { spins: 0, series: 0, names: {}, spinners: {}, reacts: {}, chat: {}, tracks: {}, djs: {}, outs: {} };
    for (const k of Object.keys(r.stats).sort().slice(0, -24)) delete r.stats[k]; // два года хватит
  }
  return r.stats[m];
}

const id = (n = 8) => crypto.randomBytes(16).toString('base64url').replace(/[-_]/g, '').slice(0, n);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

// Таймеры и флаг серии живут только в памяти, в файл не пишутся.
const runtimes = new Map();
function runtime(r) {
  if (!runtimes.has(r.id)) runtimes.set(r.id, { finish: null, next: null, series: false });
  return runtimes.get(r.id);
}

function publicState(r) {
  return {
    id: r.id, name: r.name, createdAt: r.createdAt, owner: ownerKey(r),
    films: r.films, history: r.history, eliminated: r.eliminated,
    angle: r.angle, front: frontOf(r), hasWebhook: Boolean(r.webhook), spin: r.spin, series: runtime(r).series,
    race: runtime(r).race ? { seed: runtime(r).race.seed, n: runtime(r).race.n } : null, // готовый заезд: страницы считают его заранее
    premiere: r.premiere || null, filmYear: filmYear(r),
    filters: r.filters || cleanFilters({}),
    rules: { votes: VOTES_PER_PERSON, points: VOTE_POINTS, cap: VOTE_CAP },
    fair: r.fair !== false, modifiers: r.mods || {}, startTrack: startTrack(r) || null,
    provider: PROVIDERS.includes(r.provider) ? r.provider : (PROVIDERS.includes(PROVIDER) ? PROVIDER : 'none'), providers: PROVIDERS,
    // во время раунда «Угадай мелодию» название трека не отдаём
    music: r.music?.quiz && r.quiz?.state === 'playing' ? { ...r.music, title: 'Угадай мелодию', author: '' } : r.music || null,
    quiz: publicQuiz(r), quizWins: r.quizWins || {}, chat: r.chat || [], queue: r.queue || [], lastTrack: r.music ? null : r.lastTrack || null,
    spinLock: Boolean(r.spinLock), addLock: Boolean(r.addLock),
    // кого создатель отключил из колеса (его фильмы не крутятся), кому запретил добавлять фильмы и оценивать
    off: r.off || [], noAdd: r.noAdd || [], noRate: r.noRate || [],
    // идёт выбывание: есть выбывшие или серия — новые фильмы сломали бы колесо посреди серии
    elimActive: r.eliminated.length > 0 || runtime(r).series,
    karaoke: Boolean(r.karaoke), perfs: (r.perfs || []).slice(0, 40),
    hits: r.hits || [], reacts: r.reacts || {}, profiles,
    coins: coinBalances(), owned: ownedMap(), shop: SHOP, giftDay: giftSeason() ? giftDays() : null, bets: Object.entries(r.bets || {}).map(([pid, bt]) => ({ pid, ...bt })),
    games: r.games || [], party: gameParty(r), gameSpin: r.gameSpin || null, gameAngle: r.gameAngle || 0, gameHistory: r.gameHistory || [],
    // победителя серии не отдаём: только кто в ней и кто уже вылетел
    gameSeries: r.gameSeries ? { ids: r.gameSeries.ids, out: r.gameSeries.out, party: r.gameSeries.party } : null,
  };
}

// ---------- голоса ----------
// У каждого 3 голоса, на фильм не больше одного своего. Голос даёт +25% к шансу, засчитывается до 4 голосов (максимум ×2).
const VOTES_PER_PERSON = 3;
// голоса от оценки последнего выпавшего фильма: 8–9,9 → +2, 10 → +4, ниже 6 → −2 (остаётся 1)
// держатся вместе с бонусом или штрафом к шансам — пока снова не выпадет фильм этого человека
const bonusVotes = factor => (factor >= 2 ? 4 : factor > 1 ? 2 : factor < 1 ? -2 : 0);
const votesFor = (r, pid) => VOTES_PER_PERSON + bonusVotes(r.mods?.[pid]?.factor || 1);
// Голосов у человека не больше, чем положено сейчас. Бонус за оценку сгорел (выпал его фильм),
// стал штрафом или оценки сняли — лишние голоса снимаются, сначала самые свежие
// (у старых голосов времени нет: среди них снимаем с фильмов, добавленных позже).
function trimVotes(r) {
  const byPid = new Map();
  r.films.forEach((f, i) => (f.votes || []).forEach(v => {
    if (!byPid.has(v.id)) byPid.set(v.id, []);
    byPid.get(v.id).push({ f, v, i });
  }));
  for (const [pid, list] of byPid) {
    const extra = list.length - votesFor(r, pid);
    if (extra <= 0) continue;
    list.sort((a, b) => (a.v.at || 0) - (b.v.at || 0) || a.i - b.i);
    for (const { f, v } of list.slice(-extra)) f.votes = f.votes.filter(x => x !== v);
  }
}
const VOTE_BONUS = 0.25;
// Голос добавляет фильму фиксированные 4 пункта к колесу (колесо = 100 пунктов + голоса),
// поэтому весит одинаково, сколько бы фильмов ни было у автора.
const VOTE_POINTS = 4;
const RATE_EDIT_MS = 60000; // сколько можно менять свою оценку
const votePoints = f => VOTE_POINTS * Math.min(VOTE_CAP, (f.votes || []).length);
const VOTE_CAP = 4;
const voteMul = f => 1 + VOTE_BONUS * Math.min(VOTE_CAP, (f.votes || []).length);
const effWeight = f => f.weight * voteMul(f);
// Автор фильма: Discord-пользователь (d…), гость (g…), у старых фильмов только имя (n:…)
const personOf = f => (f.addedById ? (/^\d+$/.test(f.addedById) ? 'd' + f.addedById : f.addedById) : 'n:' + (f.addedBy || ''));

// ---------- оценка после просмотра: разовый бонус или штраф автору на следующий выбор ----------
// Средняя оценка остальных (без автора): <6 → ×0.5, 6–7.9 → ×1, 8–9.9 → ×1.5, 10 → ×2.
// Действует, пока снова не выпадет фильм этого автора.
function ratingFactor(avg) {
  if (avg < 6) return 0.5;
  if (avg < 8) return 1;
  if (avg < 10) return 1.5;
  return 2;
}
// Бонус или штраф автору считается по оценкам его последнего выпавшего фильма (без оценки самого автора)
// и действует, пока снова не выпадет его фильм — тогда сгорает, а новый фильм оценивают заново.
function modFromEntry(h) {
  const author = personOf(h.film);
  const scores = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author).map(([, v]) => v.score);
  if (!scores.length) return null;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  return { pid: author, name: h.film.addedBy || '', title: h.film.title, avg: Math.round(avg * 10) / 10, count: scores.length, factor: ratingFactor(avg) };
}
// множители могли поменяться: действующие бонусы пересчитываются по текущим правилам
for (const r of Object.values(rooms)) {
  if (!r.mods) continue;
  r.mods = {};
  for (const h of r.history || []) {
    if (!h.src) continue;
    const mm = modFromEntry(h);
    if (mm && mm.factor !== 1) r.mods[personOf(h.film)] = mm;
  }
}
// старые комнаты: бонусы по последнему выпавшему фильму каждого автора
for (const r of Object.values(rooms)) {
  if (!r.mods) {
    r.mods = {};
    const seen = new Set();
    for (const h of r.history || []) {
      const a = personOf(h.film);
      if (seen.has(a)) continue;
      seen.add(a);
      h.src = true; // последний выпавший фильм автора задаёт его бонус
      const m = modFromEntry(h);
      if (m && m.factor !== 1) r.mods[a] = m;
    }
  }
}
// голоса, оставшиеся сверх лимита до исправления, снимаются при запуске
for (const r of Object.values(rooms)) trimVotes(r);
// лица всех, кто оставил след в комнатах: чей вход истёк, того узнаём по фильмам, голосам и оценкам
for (const r of Object.values(rooms)) {
  const know = (pid, url) => { const uid = /^d?(\d+)$/.exec(pid || '')?.[1]; if (uid) knowFace(uid, url); };
  for (const f of [...r.films || [], ...(r.history || []).map(h => h.film)]) { know(f.addedById); (f.votes || []).forEach(v => know(v.id, v.avatar)); }
  for (const h of r.history || []) for (const [pid, v] of Object.entries(h.ratings || {})) know(pid, v.avatar);
  for (const g of r.games || []) { know(g.addedById); [...g.wants, ...g.skips].forEach(p => know(p.id, p.avatar)); }
}

// Шансы на колесе. Основа — 100 пунктов: с «равными шансами» поровну между авторами,
// внутри доли автора между его фильмами по весу. Каждый голос добавляет фильму VOTE_POINTS пунктов.
// Бонус или штраф за оценку умножает всё, что приходится на фильмы автора.
function chanceWeights(r, list) {
  const modOf = pid => r.mods?.[pid]?.factor || 1;
  const w = new Map();
  if (r.fair !== false) {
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
// Кто действует: Discord-пользователь или гость с id браузера
const personKey = (me, b) => (me ? 'd' + me.id : str(b.cid, 32) ? 'g' + str(b.cid, 32) : '');
// Создатель комнаты. В старых комнатах хранился голый id Discord, приводим к тому же виду.
const ownerKey = r => (r.owner ? (/^\d+$/.test(r.owner) ? 'd' + r.owner : r.owner) : '');
const isOwner = (r, me, b) => Boolean(ownerKey(r)) && ownerKey(r) === personKey(me, b);

// ---------- фильтры ----------
const RUNTIMES = [0, 105, 120, 150];
const YEARS = [0, 2000, 2010, 2020];
function cleanFilters(b) {
  return {
    on: Boolean(b?.on),
    maxRuntime: RUNTIMES.includes(Number(b?.maxRuntime)) ? Number(b.maxRuntime) : 0,
    minYear: YEARS.includes(Number(b?.minYear)) ? Number(b.minYear) : 0,
    genres: Array.isArray(b?.genres) ? [...new Set(b.genres.map(g => str(g, 30).toLowerCase()).filter(Boolean))].slice(0, 12) : [],
  };
}
// Неизвестная длина или год фильтр не режет; при выборе жанров фильм без жанров не проходит.
function matchesFilters(r, f) {
  const F = r.filters;
  if (!F?.on) return true;
  if (F.maxRuntime && f.runtime && f.runtime > F.maxRuntime) return false;
  if (F.minYear && f.year && Number(f.year) < F.minYear) return false;
  if (F.genres.length && !(f.genres || []).some(g => F.genres.includes(g.toLowerCase()))) return false;
  return true;
}

// ---------- SSE ----------
const clients = new Map(); // roomId -> Set<{res, name, cid}>

function send(res, msg) { res.write(`data: ${JSON.stringify(msg)}\n\n`); }
function broadcast(roomId, msg) {
  for (const c of clients.get(roomId) || []) send(c.res, msg);
}
function presence(roomId) {
  const seen = new Map();
  for (const c of clients.get(roomId) || []) if (!seen.has(c.cid)) seen.set(c.cid, { name: c.name, avatar: c.avatar, pid: c.pid });
  if (rooms[roomId]) broadcast(roomId, { type: 'presence', people: [...seen.values()], party: gameParty(rooms[roomId]) });
}
// ---------- монеты: общие для всех комнат, data/wallets.json. Только у вошедших через Discord (pid «d…»):
// у гостя профиль живёт в браузере, монеты легко потерять и накрутить. Капают сами за участие, с потолком за день;
// тратятся на ставки. Ставка на шансы не влияет: коэффициент честный (обратный шансу) минус 10 % — так монеты не копятся бесконечно ----------
const WALLETS_FILE = path.join(DATA_DIR, 'wallets.json');
let wallets = {};
try { wallets = JSON.parse(fs.readFileSync(WALLETS_FILE, 'utf8')); } catch { wallets = {}; }
let walletsTimer = null;
function saveWallets() {
  clearTimeout(walletsTimer);
  walletsTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(WALLETS_FILE + '.tmp', JSON.stringify(wallets));
      fs.renameSync(WALLETS_FILE + '.tmp', WALLETS_FILE);
    } catch (e) { console.error(`Не удалось сохранить ${WALLETS_FILE}: ${e.message}`); }
  }, 300);
}
// BET_ODDS_MAX: при 30 фильмах честный коэффициент аутсайдера ×25 — 10 монет превращались в 250, это четыре дневных потолка
const COIN_START = 50, COIN_DAY_CAP = 60, BET_MIN = 5, BET_MAX = 200, BET_EDGE = 0.9, BET_ODDS_MAX = 5;
const COIN = { seance: 10, myWin: 20, rated: 5, goodFilm: 15, quiz: 15, gameWin: 10 };
const coinPid = pid => /^d\d+$/.test(pid || '');
const mskDay = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
function wallet(pid) {
  if (!coinPid(pid)) return null;
  if (!wallets[pid]) { wallets[pid] = { bal: COIN_START, day: '', today: 0 }; saveWallets(); }
  return wallets[pid];
}
// личное событие: анимация начисления или списания у самого человека, во всех его вкладках и комнатах
function coinEvent(pid, delta, reason) {
  const w = wallets[pid];
  for (const set of clients.values()) for (const c of set) if (c.pid === pid) send(c.res, { type: 'coins', delta, reason, bal: w?.bal || 0 });
}
// заработок: не больше COIN_DAY_CAP за московские сутки; выигрыш ставки и возвраты — мимо потолка (move)
function earn(pid, amount, reason) {
  const w = wallet(pid);
  if (!w) return 0;
  const day = mskDay();
  if (w.day !== day) { w.day = day; w.today = 0; }
  const got = Math.max(0, Math.min(amount, COIN_DAY_CAP - w.today));
  if (!got) return 0;
  w.today += got; w.bal += got;
  saveWallets(); coinEvent(pid, got, reason);
  return got;
}
function move(pid, delta, reason) {
  const w = wallet(pid);
  if (!w || !delta) return;
  w.bal = Math.max(0, w.bal + delta);
  saveWallets(); coinEvent(pid, delta, reason);
}
const coinBalances = () => Object.fromEntries(Object.entries(wallets).map(([pid, w]) => [pid, w.bal]));
// коэффициент: шанс фильма в обычном режиме (chanceWeights) → 0,9 / шанс, от ×1,1 до ×5
const betOdds = (W, filmId) => {
  const total = [...W.values()].reduce((a, x) => a + x, 0);
  const ch = total ? (W.get(filmId) || 0) / total : 0;
  return ch ? Math.min(BET_ODDS_MAX, Math.max(1.1, Math.round((BET_EDGE / ch) * 10) / 10)) : 0;
};
// ставки фиксируются на старте прокрута (на выбывании — первого в серии): ставка на фильм не с колеса возвращается
function lockBets(r, list, W) {
  for (const [pid, bt] of Object.entries(r.bets || {})) {
    if (bt.locked) continue;
    const odds = list.some(f => f.id === bt.filmId) ? betOdds(W, bt.filmId) : 0;
    if (!odds) { delete r.bets[pid]; move(pid, bt.amount, 'Ставка вернулась: фильма нет на колесе'); continue; }
    bt.locked = true; bt.odds = odds;
  }
}
// серию сбросили или отсчёт отменили — ставки снова открыты, коэффициент посчитается на следующем старте
function unlockBets(r) { for (const bt of Object.values(r.bets || {})) { bt.locked = false; bt.odds = 0; } }
function settleBets(r, winnerId) {
  const results = [];
  for (const [pid, bt] of Object.entries(r.bets || {})) {
    if (!bt.locked) continue;
    const win = bt.filmId === winnerId;
    const payout = win ? Math.floor(bt.amount * bt.odds) : 0;
    if (win) move(pid, payout, `Ставка сыграла ×${String(bt.odds).replace('.', ',')}`);
    results.push({ pid, name: bt.name, filmId: bt.filmId, amount: bt.amount, odds: bt.odds, payout });
    delete r.bets[pid];
  }
  if (results.length) broadcast(r.id, { type: 'bets', results });
}

// ---------- магазин: покупки навсегда, wallets[pid].owned. Всё, что было бесплатным, бесплатным и осталось ----------
const SHOP = {
  cover: { price: 100, name: 'Баннер' },             // картинка сверху профиля: постер фильма или обложка игры
  coverLive: { price: 250, name: 'Живой баннер' },   // трейлер игры без звука на месте баннера
  'frame:plasma': { price: 80, name: 'Рамка «Плазма»' },
  'frame:crown': { price: 80, name: 'Рамка «Корона»' },
  'fx:gold': { price: 60, name: 'Эффект ника «Золото»' },
  'fx:aurora': { price: 60, name: 'Эффект ника «Аврора»' },
  'finish:gold': { price: 100, name: 'Отделка «Золото»' },
  'finish:foil': { price: 160, name: 'Отделка «Фольга»' },
  'finish:neon': { price: 120, name: 'Отделка «Неон»' },
  'exit:sparks': { price: 80, name: 'Выход «Искры»' },
  'exit:lights': { price: 120, name: 'Выход «Прожекторы»' },
  'exit:glitch': { price: 100, name: 'Выход «Помехи»' },
};
// подарки под Новый год: раз в московские сутки, порядок у всех один — вещи (их не купить) и монеты мимо дневного потолка
const GIFT_ITEMS = { 'frame:garland': 'Рамка «Гирлянда»', 'exit:snow': 'Выход «Снегопад»', 'finish:frost': 'Отделка «Иней»', 'fx:frost': 'Эффект ника «Иней»' };
const GIFTS = ['frame:garland', 20, 30, 'exit:snow', 40, 25, 'finish:frost', 30, 'fx:frost', 50], GIFT_MORE = 20;
const giftSeason = () => process.env.SEASON === '1' || (d => d >= '12-15' || d <= '01-14')(mskDay().slice(5));
const giftDays = () => Object.fromEntries(Object.entries(wallets).filter(([, w]) => w.gift).map(([pid, w]) => [pid, w.gift.day]));
const owns = (pid, item) => Boolean(wallets[pid]?.owned?.includes(item));
const ownedMap = () => Object.fromEntries(Object.entries(wallets).filter(([, w]) => w.owned?.length).map(([pid, w]) => [pid, w.owned]));
// вещи, которых у человека нет, и баннер без покупки не сохраняются: остаётся бесплатный вариант
function paidOnly(pid, p) {
  for (const [kind, field] of [['frame', 'frame'], ['fx', 'effect'], ['finish', 'finish'], ['exit', 'exit']]) {
    const key = `${kind}:${p[field]}`;
    if ((SHOP[key] || GIFT_ITEMS[key]) && !owns(pid, key)) p[field] = 'none';
  }
  if (p.cover?.video && !owns(pid, 'coverLive')) p.cover = null;
  if (p.cover && !owns(pid, 'cover') && !owns(pid, 'coverLive')) p.cover = null;
  return p;
}

// перед каждой рассылкой лишние голоса снимаются: лимит меняется в нескольких местах (оценка, сброс оценок, выпадение)
function pushState(r) { trimVotes(r); save(); broadcast(r.id, { type: 'state', state: publicState(r) }); }

setInterval(() => {
  for (const set of clients.values()) for (const c of set) c.res.write(': ping\n\n');
}, 25000);

// ---------- колесо ----------
// уже выпадавшие фильмы на колесо не попадают; создатель может убрать фильм из истории, и он вернётся
const watchedIds = r => new Set(r.history.map(h => h.film.id));
// фильмы людей, которых создатель отключил (сегодня их нет), тоже не крутятся
function activeFilms(r) {
  const watched = watchedIds(r);
  const off = new Set(r.off || []);
  return r.films.filter(f => !r.eliminated.includes(f.id) && !watched.has(f.id) && f.weight > 0 && !off.has(personOf(f)) && matchesFilters(r, f));
}
// Шанс вылететь на выбывании: по каждому фильму на всём колесе, обратно его шансу выиграть.
// Фавориты (голоса, вес, бонус) получают узкие секторы, фильмы с маленьким шансом вылетают первыми.
function elimWeights(r, list, W) {
  const out = new Map();
  const inv = f => 1 / Math.max(1e-6, W.get(f.id) || 0);
  const sum = list.reduce((a, f) => a + inv(f), 0) || 1;
  for (const f of list) out.set(f.id, (inv(f) / sum) * 100);
  return out;
}
function pickWeighted(list, weights) {
  const wOf = f => (weights ? weights.get(f.id) || 0 : effWeight(f));
  const total = list.reduce((s, f) => s + wOf(f), 0);
  let x = crypto.randomInt(0, 1e9) / 1e9 * total;
  for (const f of list) { x -= wOf(f); if (x < 0) return f; }
  return list[list.length - 1];
}

// Темп выбывания: пока фильмов много, колесо крутится быстро, с каждым порогом дольше, финал самый долгий.
// n — сколько фильмов на колесе перед прокрутом; pause — пауза серии после прокрута; intro — заставка «Финал» перед ним
// (рулетка из фильмов вечера, строки, «Финал» с выдержкой и переход в колесо — modes/show.js showFinale, FIN_LEN).
function elimPace(n) {
  if (n <= 2) return { stage: 'final', duration: 20, turns: 15, pause: 0, intro: 12.5 };
  if (n === 3) return { stage: 'semi', duration: 14, turns: 11, pause: 3 };
  if (n <= 5) return { stage: 'top', duration: 10, turns: 8, pause: 3 };
  if (n <= 10) return { stage: 'mid', duration: 6.5, turns: 5, pause: 2 };
  if (n <= 20) return { stage: 'fast', duration: 4, turns: 3, pause: 1.4 };
  return { stage: 'fast', duration: 2.8, turns: 2, pause: 1.1 };
}

// Главы выбывания: на первом прокруте топ-15 и топ-5 (внутри серии) перед стартом пауза под заставку
// на весь экран (клиент — showChapter), колесо трогается, когда она отыграла.
// У топ-5 после заставки ещё «Парад пятёрки» (клиент — showParade): пятёрку представляют по одному
const CHAPTERS = { 15: 'Топ-15', 5: 'Топ-5' };
const CHAPTER_INTRO = { 'Топ-15': 3.6, 'Топ-5': 10.5 }; // с; у топ-5 под паузой «Парад пятёрки»: по 1,2 с на фильм

// Чем уходит выбывший (клиент — modes/fx.js): у всех на экране одно и то же, два раза подряд не повторяется. WAY=burn|glass|… в окружении — всегда он, для проверки
const WAYS = ['burn', 'glass', 'dust', 'volt', 'pull'];
function nextWay(rt) {
  const free = WAYS.filter(w => w !== rt.way);
  return WAYS.includes(process.env.WAY) ? process.env.WAY : free[crypto.randomInt(0, free.length)];
}

// События выбывания, пока на колесе от 30 до 3 фильмов (клиент — scene.js playTrick, comeBack):
//   stuck  — фильм уходит в стол, застревает и выныривает, а колесо съезжает на соседа; run — сколько секунд едет;
//   dark   — встали на одном, гаснет свет, он цел, а колесо доезжает до пустого места: пропал другой;
//   rewind — фильм разбился, но плёнку отматывают назад вместе с колесом, и оно встаёт на другом;
//   double — метка встала ровно между двумя, вылетают оба;
//   snap   — «Щелчок»: вместе с фильмом под меткой в пыль уходят ещё двое–четверо по всему кругу;
//   back   — давно выбывший фильм снова в игре.
// Это показ, шансы те же: победитель выбран на старте серии. Поэтому и вернуться он иногда должен сам (dies — на скольких фильмах
// понарошку выбывает), иначе вернувшийся никогда бы не побеждал. TRICK=stuck|dark|… в окружении — событие на каждом шаге, для проверки
const TRICKS = { stuck: { wait: 2.7, run: 1.5 }, dark: { wait: 3.2, run: 1.7 }, rewind: { wait: 2.5, run: 2.6 }, double: { wait: 2.1, run: 0 }, snap: { wait: 1.3, run: 0 } }; // wait — пауза после остановки, с
const LINGER = { double: 0.8, snap: 1.8 }; // дольше обычного доигрывают после вылета, с
const BACK_INTRO = 4.6, LAST_SHOW = 3.7; // LAST_SHOW — прощание с человеком, у которого вылетел последний фильм (клиент — scene.js farewell)
// влезает ли событие, когда на колесе k фильмов из n. Главы («Топ-15», «Топ-5») нельзя ни сыграть дважды, ни перескочить, полуфинал — тоже
function fitsTrick(kind, k, n) {
  if (kind === 'back') return k <= n - 3 && k < 30 && !CHAPTERS[k + 1]; // выбывших к этому времени — хотя бы трое
  if (kind === 'double') return k >= 5 && !CHAPTERS[k - 1];
  if (kind === 'snap') return k >= 12 && !CHAPTERS[k - 1] && !CHAPTERS[k - 2];
  return true;
}
function planTricks(n) { // n — сколько фильмов на старте; в ответе число фильмов на колесе → событие
  const at = {}, taken = [], x = crypto.randomInt(0, 100);
  const all = Array.from({ length: Math.max(0, Math.min(n, 30) - 2) }, (_, i) => i + 3);
  if (process.env.TRICK) { for (const k of all) if (fitsTrick(process.env.TRICK, k, n)) at[k] = process.env.TRICK; return { at }; }
  // чем длиннее серия, тем больше событий; иногда их нет вовсе, чтобы не ждали
  const many = n < 6 ? Number(x < 35) : x < 10 ? 0 : Math.max(1, (n < 10 ? 1 : n < 20 ? 2 : 3) + (x < 40 ? -1 : x > 80 ? 1 : 0));
  const plan = { at };
  for (const kind of shuffle(Object.keys(TRICKS).concat('back')).slice(0, many)) {
    const free = all.filter(k => fitsTrick(kind, k, n) && taken.every(t => Math.abs(t - k) > 2)); if (!free.length) continue;
    const k = free[Math.floor(free.length * (crypto.randomInt(0, 1000) / 1000) ** 1.6)]; // ближе к концу — чаще: там за фильмы уже болеют
    at[k] = kind; taken.push(k);
    if (kind === 'back' && crypto.randomInt(0, 3) === 0) { plan.back = k; plan.dies = Math.min(n, k + 3 + crypto.randomInt(0, 6)); }
  }
  return plan;
}
// кто вылетит вместе с фильмом под меткой. Победителя не трогаем, и ни у кого не забираем последний фильм: с человеком прощаются отдельно (lastOf)
function company(r, kind, list, landed) {
  const n = list.length, left = new Map(); for (const f of list) left.set(personOf(f), (left.get(personOf(f)) || 0) + 1);
  const take = f => f.id !== r.plan.winner && left.get(personOf(f)) > 1 && Boolean(left.set(personOf(f), left.get(personOf(f)) - 1));
  if (!take(landed)) return [];
  const i = list.indexOf(landed);
  if (kind === 'double') { const f = shuffle([list[(i + 1) % n], list[(i + n - 1) % n]]).find(take); return f ? [f.id] : []; }
  const most = Math.min(4, n > 15 ? n - 16 : 4), out = []; // не проскакиваем «Топ-15»
  for (const f of shuffle(list)) if (f !== landed && out.length < most && take(f)) out.push(f.id);
  return out.length > 1 ? out : [];
}
// у автора это последний фильм на колесе (а начинал он хотя бы с двумя): после вылета он вне игры
function lastOf(r, list, film) {
  const pid = personOf(film), mine = list.filter(f => personOf(f) === pid).length, was = r.eliminated.filter(id => { const f = r.films.find(x => x.id === id); return f && personOf(f) === pid; }).length;
  return list.length > 2 && mine === 1 && was > 0 ? { pid, name: film.addedBy || '', people: new Set(list.map(personOf)).size - 1 } : null;
}
// «Вернулся»: кого поднять из выбывших перед этим прокрутом. Последние двое не годятся: о них ещё помнят
function comeBack(r, n) {
  const p = r.plan; if (!p) return null;
  const away = r.eliminated.includes(p.winner), old = r.eliminated.slice(0, -2);
  if ((p.at[n] !== 'back' || p.rest) && !(away && n <= p.back && (!p.rest || n < 4))) return null; // фильмы удалили, и счёт проскочил нужное число: победителя возвращаем всё равно
  delete p.at[n];
  const id = away ? p.winner : old[crypto.randomInt(0, old.length || 1)]; if (!id) return null;
  r.eliminated = r.eliminated.filter(x => x !== id);
  return id;
}

// ---------- гонка: третий режим ----------
// Победитель — тот же pickWeighted, что в обычном прокруте. Заезд заранее прогнан вслепую (race-pick.js), и фильм-победитель
// садится на шар, который придёт первым, остальные — как легла колода. Страницам уходит seed: заезд каждая считает сама, у всех он один
const RACE_LEAD = 5, RACE_TAIL = 8.5; // секунды: облёт трассы перед стартом; после победителя добегают остальные
let racer = null, raceN = 0, raceIdle = null; const raceWait = new Map(), raceHurry = new Int32Array(new SharedArrayBuffer(4));
function pickRace(n, ms) {
  if (!racer) {
    racer = new Worker(path.join(__dirname, 'race-pick.js'), { workerData: raceHurry }); racer.unref();
    racer.on('message', ({ id, race }) => { raceWait.get(id)?.(race); raceWait.delete(id); if (!raceWait.size) Atomics.store(raceHurry, 0, 0); });
    racer.on('error', e => { console.error('Гонка:', e.message); racer = null; for (const f of raceWait.values()) f(null); raceWait.clear(); });
  }
  clearTimeout(raceIdle); raceIdle = setTimeout(() => { if (!raceWait.size) { racer?.terminate(); racer = null; } }, 10 * 60e3); raceIdle.unref();
  return new Promise(ok => { const id = ++raceN; raceWait.set(id, ok); racer.postMessage({ id, n, seed: crypto.randomInt(0, 2 ** 32), ms }); });
}
// заезд для комнаты впрок: просит страница, где выбран режим «Гонка». Состав поменялся — готовим под новое число
function warmRace(r, ms = 9000) {
  const rt = runtime(r), n = activeFilms(r).length; if (n < 2 || rt.race?.n === n) return Promise.resolve(rt.race);
  if (rt.racing?.n === n) return rt.racing.job;
  const job = pickRace(n, ms).then(race => { if (rt.racing?.job === job) rt.racing = null; if (!race || !rooms[r.id] || activeFilms(r).length !== n) return race; rt.race = race; broadcast(r.id, { type: 'race', race: { seed: race.seed, n } }); return race; });
  rt.racing = { n, job }; return job;
}
function startRace(r, race, by, delay) {
  const list = activeFilms(r); if (list.length < 2) return 'Нужно хотя бы два фильма в колесе'; if (race?.n !== list.length) return 'Состав только что изменился, нажмите ещё раз';
  const W = chanceWeights(r, list), rt = runtime(r), landed = pickWeighted(list, W); lockBets(r, list, W); rt.race = null; rt.series = false;
  delay = RACE_LEAD + Math.min(15, Math.max(0, Math.round(num(delay, 0)))); const duration = race.time + RACE_TAIL;
  r.spin = {
    sid: id(6), mode: 'race', duration, auto: false, by: str(by, 32), startedAt: Date.now() + delay * 1000, delay,
    snapshot: list.map(f => ({ id: f.id, weight: Math.round(W.get(f.id) * 1000) / 1000 })), filmId: landed.id, offset: 0.5, turns: 0, stage: null, left: list.length, chapter: '', trick: null,
    race: { seed: race.seed, n: race.n, time: race.time, winner: race.winner, lead: RACE_LEAD, ids: castRace(race, landed.id, list.map(f => f.id), crypto.randomInt(0, 2 ** 32)) },
  };
  if (!r.eliminated.length) playStart(r, by);
  monthStats(r).spins++;
  broadcast(r.id, { type: 'spin', spin: r.spin, now: Date.now() });
  pushState(r);
  const sid = r.spin.sid; rt.finish = setTimeout(() => finishSpin(r, sid), (delay + duration) * 1000 + 150);
  return null;
}

function startSpin(r, { mode, duration, auto, by, delay }) {
  let list = activeFilms(r);
  if (list.length < 2) return 'Нужно хотя бы два фильма в колесе';
  mode = mode === 'elimination' ? 'elimination' : 'normal';
  const back = mode === 'elimination' ? comeBack(r, list.length) : null;
  if (back) list = activeFilms(r);
  const pace = mode === 'elimination' ? elimPace(list.length) : null;
  duration = pace ? pace.duration : Math.min(60, Math.max(0, num(duration, 12))); // 0 — сразу результат, без вращения
  const chapter = (mode === 'elimination' && !back && r.eliminated.length && CHAPTERS[list.length]) || '';
  delay = Math.max(back ? BACK_INTRO : 0, pace?.intro || 0, CHAPTER_INTRO[chapter] || 0, Math.min(15, Math.max(0, Math.round(num(delay, 0)))));
  const rt = runtime(r);
  // обычный режим: сектор = шанс победить; выбывание: сектор = шанс вылететь, стрелка выбивает именно по нему
  let W = chanceWeights(r, list);
  if (mode === 'normal' || !r.eliminated.length) lockBets(r, list, W);
  let landed, trick = back ? { kind: 'back', id: back } : null;
  if (mode === 'normal') {
    landed = pickWeighted(list, W);
  } else {
    // победитель серии — заранее и по тем же шансам, что в обычном режиме, поэтому равные шансы сохраняются;
    // колесо показывает шанс вылететь, и выбиваются остальные именно по нему
    if (!r.plan || !(list.some(f => f.id === r.plan.winner) || r.plan.back && r.eliminated.includes(r.plan.winner))) r.plan = { winner: pickWeighted(list, W).id, ...planTricks(list.length) };
    const E = elimWeights(r, list, W), n = list.length;
    landed = (r.plan.dies === n && list.find(f => f.id === r.plan.winner)) || pickWeighted(list.filter(f => f.id !== r.plan.winner), E);
    W = E;
    const kind = !back && !r.plan.rest && TRICKS[r.plan.at[n]] ? r.plan.at[n] : null, i = list.indexOf(landed);
    if (kind === 'double' || kind === 'snap') {
      delete r.plan.at[n];
      const ids = company(r, kind, list, landed);
      if (ids.length) trick = { kind, ...TRICKS[kind], ids }; else if (fitsTrick(kind, n - 1, n + 2) && n > 5) r.plan.at[n - 1] ||= kind; // не с кем — попробуем на следующем
    } else if (kind) {
      delete r.plan.at[n];
      // ложная остановка — за фильм-два до настоящей, в темноте за два-четыре. Колесо едет в сторону меньших номеров
      const step = kind === 'dark' ? 2 + crypto.randomInt(0, 3) : 1 + crypto.randomInt(0, kind === 'rewind' ? n - 1 : 2);
      trick = { kind, ...TRICKS[kind], id: list[(i + Math.min(step, n - 1)) % n].id, offset: 0.3 + crypto.randomInt(0, 400) / 1000 };
    }
  }

  if (r.plan) r.plan.rest = Boolean(trick); // после события — обычный прокрут, даже если «Щелчок» сразу довёл счёт до следующего
  const way = !pace ? null : trick?.kind === 'snap' ? 'dust' : trick?.kind === 'double' ? 'volt' : nextWay(rt); if (way) rt.way = way;

  // в финале стрелка встаёт у самой границы сектора: колесо еле доползает или чуть не проскакивает.
  // Исход это не меняет, фильм уже выбран выше.
  const edge = 0.04 + (crypto.randomInt(0, 1000) / 1000) * 0.08;
  r.spin = {
    sid: id(6), mode, duration, auto: Boolean(auto) && mode === 'elimination', by: str(by, 32),
    startedAt: Date.now() + delay * 1000, delay,
    snapshot: list.map(f => ({ id: f.id, weight: Math.round(W.get(f.id) * 1000) / 1000 })),
    filmId: landed.id,
    offset: trick?.kind === 'double' ? (list[(list.indexOf(landed) + 1) % list.length].id === trick.ids[0] ? 0.999 : 0.001) // ровно между двумя
      : pace?.stage === 'final' ? (crypto.randomInt(0, 2) ? edge : 1 - edge) : 0.12 + (crypto.randomInt(0, 1000) / 1000) * 0.76,
    turns: pace ? pace.turns : duration ? Math.max(2, Math.round(duration * 0.9)) : 0,
    stage: pace?.stage || null, left: list.length, chapter, trick,
    ...(pace && { way, last: trick?.ids ? null : lastOf(r, list, landed) }),
  };
  if (duration > 2 && (mode === 'normal' || !r.eliminated.length)) playStart(r, by);
  rt.series = r.spin.auto;
  monthStats(r).spins++;
  broadcast(r.id, { type: 'spin', spin: r.spin, now: Date.now() });
  pushState(r);

  const sid = r.spin.sid;
  rt.finish = setTimeout(() => finishSpin(r, sid), (delay + duration + (trick?.wait || 0) + (trick?.run || 0)) * 1000 + 150);
  return null;
}

function finishSpin(r, sid) {
  if (!r.spin || r.spin.sid !== sid) return;
  const s = r.spin;
  const rt = runtime(r);
  rt.finish = null;
  r.angle = endAngle(s);
  r.front = s.filmId;
  r.spin = null;
  const film = r.films.find(f => f.id === s.filmId);

  if (s.mode !== 'elimination') {
    rt.series = false;
    recordWin(r, film, s.mode);
    broadcast(r.id, { type: 'result', mode: s.mode, film });
    settleBets(r, film?.id);
    endStart(r);
    playWinTrack(r, film);
  } else {
    const more = s.trick?.ids || [], first = !r.eliminated.length;
    r.eliminated.push(s.filmId, ...more);
    // для итогов: кто вылетает первым и кто проигрывает финал
    const st = monthStats(r);
    if (first) st.series++;
    for (const f of [film, ...more.map(id => r.films.find(x => x.id === id))]) if (f) {
      const out = (st.outs[f.id] ||= { title: f.title, poster: f.poster || '', n: 0, first: 0, final: 0 });
      out.n++;
      if (first) out.first++;
      if (s.left === 2) out.final++;
    }
    const left = activeFilms(r);
    broadcast(r.id, { type: 'result', mode: 'elimination', film, left: left.length, way: s.way, last: s.last, more });
    if (left.length === 1) {
      recordWin(r, left[0], 'elimination');
      settleBets(r, left[0].id);
      r.plan = null;
      rt.series = false;
      broadcast(r.id, { type: 'result', mode: 'final', film: left[0] });
      endStart(r);
      playWinTrack(r, left[0], 1700);
    } else if (!rt.series) endStart(r);
    else {
      rt.next = setTimeout(() => {
        rt.next = null;
        if (rooms[r.id] && !r.spin && rt.series) startSpin(r, { mode: 'elimination', auto: true, by: s.by });
      }, (elimPace(s.left).pause + (LINGER[s.trick?.kind] || 0) + (s.last ? LAST_SHOW : 0)) * 1000);
    }
  }
  pushState(r);
}

// фильм под меткой на стоянке, один на всех: тот, на котором встали, а если он выбыл, выпал или удалён — следующий за ним по кругу.
// Угол для этого не годится: от чужого голоса доли меняются, и на тот же угол приходится уже другой фильм
function frontOf(r) {
  const at = r.films.findIndex(f => f.id === r.front); if (at < 0) return null;
  const on = new Set(activeFilms(r).map(f => f.id));
  for (let i = 0; i < r.films.length; i++) { const f = r.films[(at + i) % r.films.length]; if (on.has(f.id)) return f.id; }
  return null;
}

// перемешивание для «Угадай мелодию»
function shuffle(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Угол хранится как доля оборота, считается так же, как на клиенте.
function endAngle(s) {
  const total = s.snapshot.reduce((a, f) => a + f.weight, 0);
  let acc = 0;
  for (const f of s.snapshot) {
    if (f.id === s.filmId) { acc += f.weight * s.offset; break; }
    acc += f.weight;
  }
  return ((1 - acc / total) % 1 + 1) % 1;
}

function recordWin(r, film, mode) {
  if (!film) return;
  // фильм автора снова выпал: его прошлый бонус или штраф сгорает, новый фильм теперь задаёт бонус
  const author = personOf(film);
  r.mods ||= {};
  delete r.mods[author];
  for (const h of r.history) if (personOf(h.film) === author) h.src = false;
  r.history.unshift({ hid: crypto.randomBytes(4).toString('hex'), at: Date.now(), mode, film: { ...film }, ratings: {}, src: true, was: [...new Set([...(clients.get(r.id) || [])].map(c => c.pid))].slice(0, 40) }); // was — кто был на связи: билеты в профиле
  // фильм выбран: голоса за него возвращаются людям (в истории остаётся, кто его хотел)
  const live = r.films.find(x => x.id === film.id);
  if (live) live.votes = [];
  // старше MAX_HISTORY — в r.past: страницам не рассылается, нужна только итогам
  r.past = [...r.history.slice(MAX_HISTORY).map(h => ({ ...h, film: { ...h.film, overview: '' } })), ...(r.past || [])].slice(0, 1000);
  r.history = r.history.slice(0, MAX_HISTORY);
  // монеты: автору выпавшего фильма и всем вошедшим через Discord, кто был в комнате
  earn(author, COIN.myWin, 'Выпал ваш фильм');
  for (const pid of new Set([...(clients.get(r.id) || [])].map(c => c.pid))) earn(pid, COIN.seance, 'Вы были на сеансе');
  if (r.webhook) postWebhook(r, film).catch(e => console.warn('webhook:', e.message));
}

// ---------- итоги месяца: факты для историй (modes/recap.js openRecap). Факт попадает в итоги, только если для него хватает данных.
// Из истории — фильмы, оценки, авторы, жанры, время выбора; из r.stats — прокруты, вылеты, реакции, чат, музыка.
// period — месяц '2026-11' или год '2026': к году добавляется то, что нужно «Фильму года» (yearFacts) ----------
function recap(r, period) {
  const st = Object.entries(r.stats || {}).filter(([m]) => m.startsWith(period)).reduce((a, [, s]) => addStats(a, s), {});
  const wins = [...r.history, ...(r.past || [])].filter(h => monthOf(h.at).startsWith(period)).sort((x, y) => x.at - y.at);
  const names = { ...(st.names || {}) };
  const card = f => ({ id: f.id, title: f.title, year: f.year || '', poster: f.poster || '', runtime: f.runtime || 0, pid: personOf(f), source: f.source || '' });
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  const top = (o, min = 1) => { const e = Object.entries(o || {}).sort((x, y) => y[1] - x[1])[0]; return e && e[1] >= min ? e : null; };
  const out = { count: wins.length, minutes: wins.reduce((s, h) => s + (h.film.runtime || 0), 0), spins: st.spins || 0, series: st.series || 0 };
  out.films = wins.map(h => ({ ...card(h.film), at: h.at }));
  for (const h of wins) names[personOf(h.film)] ||= h.film.addedBy || 'Без имени';

  // оценки фильма — от остальных, без автора (как в бонусах за оценку)
  const rated = wins.map(h => {
    const author = personOf(h.film);
    const rs = Object.entries(h.ratings || {}).filter(([pid]) => pid !== author);
    return { h, rs, avg: rs.length ? avg(rs.map(([, v]) => v.score)) : null };
  });
  const given = {};
  for (const h of wins) for (const [pid, v] of Object.entries(h.ratings || {})) { (given[pid] ||= []).push(v.score); names[pid] ||= v.name; }

  // фильм месяца, провал и самый спорный: у фильма хотя бы две оценки
  const ok = rated.filter(x => x.rs.length >= 2);
  if (ok.length) {
    const best = ok.reduce((x, y) => (y.avg > x.avg ? y : x));
    out.best = { ...card(best.h.film), avg: best.avg, n: best.rs.length };
    const worst = ok.reduce((x, y) => (y.avg < x.avg ? y : x));
    if (ok.length >= 3 && worst !== best) out.worst = { ...card(worst.h.film), avg: worst.avg, n: worst.rs.length };
    const spread = x => Math.max(...x.rs.map(([, v]) => v.score)) - Math.min(...x.rs.map(([, v]) => v.score));
    const split = ok.reduce((x, y) => (spread(y) > spread(x) ? y : x));
    if (spread(split) >= 4) {
      const s = [...split.rs].sort((x, y) => x[1].score - y[1].score);
      out.split = { ...card(split.h.film), lo: { pid: s[0][0], score: s[0][1].score }, hi: { pid: s.at(-1)[0], score: s.at(-1)[1].score } };
    }
  }
  // король колеса: чьи фильмы выпадали чаще (если поровну — все)
  const byAuthor = {};
  for (const h of wins) bump(byAuthor, personOf(h.film));
  const kingN = Math.max(0, ...Object.values(byAuthor));
  if (kingN >= 2) out.king = { pids: Object.keys(byAuthor).filter(p => byAuthor[p] === kingN), n: kingN };
  // лучший вкус: у чьих фильмов выше средняя оценка остальных (сравниваем хотя бы двоих)
  const taste = {};
  for (const x of rated) if (x.avg != null) (taste[personOf(x.h.film)] ||= []).push(x.avg);
  const tastes = Object.entries(taste).map(([pid, a]) => ({ pid, avg: avg(a), n: a.length })).sort((x, y) => y.avg - x.avg);
  if (tastes.length >= 2) out.taste = tastes[0];
  // строгий критик и добряк: средняя поставленная оценка, хотя бы три оценки у каждого
  const raters = Object.entries(given).filter(([, a]) => a.length >= 3).map(([pid, a]) => ({ pid, avg: avg(a), n: a.length })).sort((x, y) => x.avg - y.avg);
  if (raters.length >= 2 && raters.at(-1).avg - raters[0].avg >= 0.5) { out.critic = raters[0]; out.kind = raters.at(-1); }
  const rater = Object.entries(given).sort((x, y) => y[1].length - x[1].length)[0];
  if (rater && rater[1].length >= 3) out.rater = { pid: rater[0], n: rater[1].length };
  // кино-близнецы и антиподы: средняя разница оценок у пар, которые оценили вместе хотя бы три фильма
  const pids = Object.keys(given), pairs = [];
  for (let i = 0; i < pids.length; i++) for (let j = i + 1; j < pids.length; j++) {
    const d = [], ids = []; // ids — что оценили вместе: в «Фильме года» эти постеры горят
    for (const h of wins) { const x = h.ratings?.[pids[i]], y = h.ratings?.[pids[j]]; if (x && y) { d.push(Math.abs(x.score - y.score)); ids.push(h.film.id); } }
    if (d.length >= 3) pairs.push({ a: pids[i], b: pids[j], diff: avg(d), n: d.length, ids });
  }
  if (pairs.length >= 2) {
    pairs.sort((x, y) => x.diff - y.diff);
    out.twins = pairs[0];
    if (pairs.at(-1).diff - pairs[0].diff >= 1) out.rivals = pairs.at(-1);
  }
  // жанр месяца
  const genres = {};
  for (const h of wins) for (const g of h.film.genres || []) bump(genres, g);
  const genre = top(genres, 2);
  if (genre) out.genre = { name: genre[0], n: genre[1] };
  // машина времени: самый старый и самый новый, если между ними хотя бы пять лет
  const dated = wins.filter(h => Number(h.film.year) > 1800).sort((x, y) => Number(x.film.year) - Number(y.film.year));
  if (dated.length >= 2 && Number(dated.at(-1).film.year) - Number(dated[0].film.year) >= 5) out.era = { old: card(dated[0].film), new: card(dated.at(-1).film) };
  // марафон: самый длинный, от двух часов
  const long = wins.filter(h => h.film.runtime >= 120).sort((x, y) => y.film.runtime - x.film.runtime)[0];
  if (long) out.longest = card(long.film);
  // долгожитель: дольше всех ждал на колесе, прежде чем выпасть (от недели)
  const waited = wins.filter(h => h.film.addedAt).map(h => ({ h, days: (h.at - h.film.addedAt) / 864e5 })).sort((x, y) => y.days - x.days)[0];
  if (waited && waited.days >= 7) out.waited = { ...card(waited.h.film), days: Math.floor(waited.days) };
  // голос народа: у кого больше всех голосов, когда он выпал
  const voted = wins.map(h => ({ h, n: (h.film.votes || []).length })).sort((x, y) => y.n - x.n)[0];
  if (voted && voted.n >= 3) out.voted = { ...card(voted.h.film), n: voted.n };
  // ночной сеанс: самый поздний выбор, если он был после 23:00 (по Москве)
  const late = wins.map(h => { const d = new Date(h.at + MSK), min = d.getUTCHours() * 60 + d.getUTCMinutes(); return { h, min, key: (min + 6 * 60) % 1440 }; })
    .sort((x, y) => y.key - x.key)[0];
  if (late && (late.min >= 23 * 60 || late.min < 6 * 60)) out.late = { ...card(late.h.film), time: `${String(Math.floor(late.min / 60)).padStart(2, '0')}:${String(late.min % 60).padStart(2, '0')}` };
  // любимый день недели
  const days = {};
  for (const h of wins) bump(days, new Date(h.at + MSK).getUTCDay());
  const day = top(days, 2);
  if (day && wins.length >= 4) out.weekday = { day: Number(day[0]), n: day[1] }; // 0 — воскресенье
  out.youtube = wins.filter(h => h.film.source === 'youtube').length;

  // кто чаще жмёт «Крутить»
  const spinner = top(st.spinners, 3);
  if (spinner) out.spinner = { pid: spinner[0], n: spinner[1] };
  // вылеты: кто чаще всех первым и кто проигрывал финал
  const outs = Object.values(st.outs || {});
  out.outs = outs.reduce((s, o) => s + o.n, 0);
  const firstOut = outs.filter(o => o.first >= 2).sort((x, y) => y.first - x.first)[0];
  if (firstOut) out.firstOut = { title: firstOut.title, poster: firstOut.poster, n: firstOut.first };
  const runnerUp = outs.filter(o => o.final >= 1).sort((x, y) => y.final - x.final)[0];
  if (runnerUp) out.runnerUp = { title: runnerUp.title, poster: runnerUp.poster, n: runnerUp.final };
  // реакции: сколько всего, любимая, главный болельщик и сколько раз каркали
  const kinds = {}, per = {};
  let rxTotal = 0;
  for (const [pid, k] of Object.entries(st.reacts || {})) for (const [kind, n] of Object.entries(k)) { bump(kinds, kind, n); bump(per, pid, n); rxTotal += n; }
  if (rxTotal >= 10) { const fan = top(per); out.reacts = { total: rxTotal, kind: top(kinds)[0], crows: kinds.crow || 0, fan: { pid: fan[0], n: fan[1] } }; }
  // чат: сколько сообщений и кто писал больше всех
  const talker = top(st.chat, 5);
  if (talker) out.chat = { total: Object.values(st.chat).reduce((s, n) => s + n, 0), pid: talker[0], n: talker[1] };
  // музыка: трек месяца и кто чаще ставил
  const tracks = Object.entries(st.tracks || {}).sort((x, y) => y[1].n - x[1].n);
  const plays = tracks.reduce((s, [, t]) => s + t.n, 0);
  if (plays >= 3) {
    const dj = top(st.djs, 3);
    out.music = { plays, track: { vid: tracks[0][0], title: tracks[0][1].title, author: tracks[0][1].author, n: tracks[0][1].n }, dj: dj ? { name: dj[0], n: dj[1] } : null };
  }
  out.names = names;
  return period.length === 4 ? Object.assign(out, yearFacts(r, { st, wins, rated, given, byAuthor, out, card, avg, year: period })) : out;
}

// ---------- «Фильм года» (modes/premiere.js): главные роли, номинанты, музыка и сцена после титров ----------
function yearFacts(r, { st, wins, rated, given, byAuthor, out, card, avg, year }) {
  const { names } = out, djs = {}, rx = {};
  for (const [name, n] of Object.entries(st.djs || {})) { const pid = Object.keys(names).find(p => names[p] === name); if (pid) bump(djs, pid, n); } // музыку помним по имени
  for (const [pid, k] of Object.entries(st.reacts || {})) for (const n of Object.values(k)) bump(rx, pid, n);
  // сколько вечеров человек был с нами и сколько минут кино видел: h.was (recordWin), а в старых записях — автор и все, кто оценил
  const been = {}, mins = {};
  for (const h of wins) for (const pid of new Set([personOf(h.film), ...Object.keys(h.ratings || {}), ...(h.was || [])])) if (names[pid]) { bump(been, pid); bump(mins, pid, h.film.runtime || 0); }
  // у человека одна роль, двух одинаковых нет. Первые три — только тому, кто в них правда первый; остальные говорят просто число,
  // поэтому, если первый занят другой ролью, достаются следующему
  const only = x => (x ? { [x.pid]: x.avg } : {});
  const roles = [['villain', only(out.critic), 0], ['kind', only(out.kind), 0], ['director', only(out.taste), 0],
    ['king', byAuthor, 2], ['hand', st.spinners || {}, 3], ['composer', djs, 3], ['voice', rx, 10], ['teller', st.chat || {}, 5]]
    .map(([role, by, min]) => ({ role, top: Object.entries(by).filter(([pid, n]) => been[pid] && n >= min).sort((x, y) => y[1] - x[1]) }));
  const cast = new Map();
  const give = (x, [pid, n] = []) => { if (pid && !x.used && !cast.has(pid)) { x.used = true; cast.set(pid, { role: x.role, n }); } };
  for (const x of roles) give(x, x.top[0]);
  for (const x of roles) give(x, x.top.find(([pid]) => !cast.has(pid)));
  // номинанты: лучшие средние, хотя бы по две оценки; таких нет — по одной
  const by = min => rated.filter(x => x.rs.length >= min).sort((x, y) => y.avg - x.avg || y.rs.length - x.rs.length || y.h.at - x.h.at), two = by(2), noms = (two.length > 1 ? two : by(1)).slice(0, 5);
  // кино-возраст, как Listening Age у Spotify: сколько лет было бы человеку, если бы его фильмы выходили, когда ему 18.
  // По медиане лет фильмов, которые он принёс за год (выпавшие и ещё стоящие на колесе), хотя бы трёх
  const brought = new Map(), yearsOf = {};
  for (const f of [...wins.map(h => h.film), ...r.films.filter(f => monthOf(f.addedAt || 0).startsWith(year))]) if (f.source !== 'youtube' && Number(f.year) > 1800) brought.set(f.id, f);
  for (const f of brought.values()) (yearsOf[personOf(f)] ||= []).push(Number(f.year));
  const ages = Object.entries(yearsOf).filter(([pid, a]) => been[pid] && a.length >= 3).map(([pid, a]) => {
    a.sort((x, y) => x - y);
    return { pid, age: Math.max(18, Math.round(Number(year) - (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 + 18)) };
  });
  // «Угадайте» — викторина, как в Wrapped Party: кто насмотрел больше всех, кто оценил фильм наперекор остальным, чей фильм провалился.
  // Правильный ответ один: у первого места нет соседа рядом, такую же оценку этому фильму больше никто не ставил.
  // Номинантов и самый спорный не трогаем: вопрос выдал бы церемонию или повторил драму
  const quiz = [], [m1, m2] = Object.entries(mins).sort((x, y) => y[1] - x[1]);
  if (m2 && m1[1] >= 120 && m1[1] - m2[1] >= 60) quiz.push({ kind: 'most', who: m1[0], hours: Math.round(m1[1] / 60) });
  let odd = null;
  for (const x of rated) if (x.h.film.id !== out.split?.id && !noms.includes(x)) for (const [pid, v] of x.rs) {
    const rest = x.rs.filter(([p]) => p !== pid).map(([, w]) => w.score);
    if (rest.length < 2 || !names[pid] || rest.includes(v.score)) continue;
    const gap = Math.abs(v.score - avg(rest));
    if (gap >= 3 && gap > (odd?.gap || 0)) odd = { gap, x, pid, score: v.score, avg: avg(rest) };
  }
  if (odd) quiz.push({ kind: 'score', ...card(odd.x.h.film), who: odd.pid, score: odd.score, avg: odd.avg });
  const flop = rated.filter(x => x.rs.length >= 2 && x.avg <= 6 && x !== odd?.x && x.h.film.id !== out.split?.id && !noms.includes(x)).sort((x, y) => x.avg - y.avg)[0]; // чей провал
  if (flop) quiz.push({ kind: 'whose', ...card(flop.h.film), who: personOf(flop.h.film), avg: flop.avg });
  // после титров: кто чаще проигрывал финал и всё ещё на колесе, иначе кто дольше всех ждёт (от двух недель)
  const seen = watchedIds(r), live = r.films.filter(f => !seen.has(f.id)), lost = f => st.outs?.[f.id]?.final || 0;
  const second = [...live].sort((x, y) => lost(y) - lost(x))[0], old = live.filter(f => f.addedAt < Date.now() - 14 * 864e5).sort((x, y) => x.addedAt - y.addedAt)[0];
  return {
    cast: Object.entries(been).sort((x, y) => y[1] - x[1]).map(([pid]) => ({ pid, ...(cast.get(pid) || { role: '', n: byAuthor[pid] || 0 }) })),
    nominees: noms.map(x => ({ ...card(x.h.film), avg: x.avg })),
    ages, quiz,
    tracks: Object.values(st.tracks || {}).sort((x, y) => y.n - x.n).slice(0, 5).map(t => ({ title: t.title, author: t.author })),
    next: second && lost(second) > 1 ? { ...card(second), lost: lost(second) } : old ? { ...card(old), since: old.addedAt } : null,
  };
}
// год, фильм о котором можно смотреть: с 20 декабря и весь январь (в январе — о прошлом), если выбрали хотя бы три фильма.
// SEASON=1 в окружении — в любой день, для проверки
// FILM_OPEN = false прячет «Фильм года» от всех: кнопки нет, показ не запустить. SEASON=1 — посмотреть у себя и спрятанным
const FILM_OPEN = true;
function filmYear(r) {
  if (!FILM_OPEN && process.env.SEASON !== '1') return '';
  const [y, m, d] = new Date(Date.now() + MSK).toISOString().slice(0, 10).split('-').map(Number), year = String(m === 1 ? y - 1 : y);
  return (m === 1 || (m === 12 && d >= 20) || process.env.SEASON === '1') && r.history.filter(h => monthOf(h.at).startsWith(year)).length >= 3 ? year : '';
}
// общий показ: в памяти, все сцены клиенты считают от at. data — итоги на момент старта: оценка посреди показа не сдвинет сцены у опоздавших
function startPremiere(r, { by, pid, len }) {
  const rt = runtime(r), year = filmYear(r);
  rt.film = { year, ...recap(r, year) };
  const p = r.premiere = { year, at: Date.now() + 1500, by, pid, len: Math.min(240, Math.max(30, num(len, 90))) };
  rt.filmEnd = setTimeout(() => { if (r.premiere === p) stopPremiere(r); }, 1500 + p.len * 1000);
  pushState(r);
}
function stopPremiere(r) {
  const rt = runtime(r);
  clearTimeout(rt.filmEnd); rt.film = null; r.premiere = null;
  pushState(r);
}

async function postWebhook(r, film) {
  const embed = {
    title: `${film.title}${film.year ? ` (${film.year})` : ''}`,
    description: (film.overview || '').slice(0, 600) || undefined,
    url: film.url || undefined,
    color: 0xf59e0b,
    footer: { text: `Reelette · ${r.name}` },
  };
  if (film.poster) embed.thumbnail = { url: film.poster };
  embed.fields = [
    film.rating && { name: 'Рейтинг', value: String(film.rating), inline: true },
    film.runtime && { name: 'Длительность', value: fmtRuntime(film.runtime), inline: true },
  ].filter(Boolean);
  await fetch(r.webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Reelette', content: 'Сегодня смотрим', embeds: [embed] }),
  });
}

// ---------- поиск фильмов ----------
// Сериалы в комнатах запрещены: поиск их не показывает
const KP_SERIES = ['TV_SERIES', 'MINI_SERIES', 'TV_SHOW'];
const isSeries = f => /^tv\//.test(String(f?.sourceId || '')); // у TMDB тип записан в sourceId, у Кинопоиска его в добавлении нет
async function searchMovies(q, src) {
  const use = PROVIDERS.includes(src) ? src : PROVIDER;
  if (use === 'kinopoisk' && KP_KEY) {
    const u = `https://kinopoiskapiunofficial.tech/api/v2.1/films/search-by-keyword?keyword=${encodeURIComponent(q)}&page=1`;
    const j = await getJson(u, { 'X-API-KEY': KP_KEY });
    return (j.films || []).filter(f => !KP_SERIES.includes(f.type)).slice(0, 12).map(f => ({
      source: 'kinopoisk', sourceId: String(f.filmId),
      title: f.nameRu || f.nameEn || 'Без названия',
      original: f.nameRu && f.nameEn ? f.nameEn : '',
      year: /^\d{4}/.test(f.year || '') ? f.year.slice(0, 4) : '',
      poster: f.posterUrlPreview || f.posterUrl || '',
      rating: f.rating && f.rating !== 'null' && !String(f.rating).includes('%') ? f.rating : '',
      overview: '', genres: (f.genres || []).map(g => g.genre).slice(0, 3),
      url: `https://www.kinopoisk.ru/film/${f.filmId}/`,
    }));
  }
  if (use === 'tmdb' && TMDB_KEY) {
    const bearer = TMDB_KEY.length > 40;
    const u = `https://api.themoviedb.org/3/search/multi?language=ru-RU&include_adult=false&query=${encodeURIComponent(q)}${bearer ? '' : `&api_key=${TMDB_KEY}`}`;
    const j = await getJson(u, bearer ? { Authorization: `Bearer ${TMDB_KEY}` } : {});
    return (j.results || []).filter(f => f.media_type === 'movie').slice(0, 12).map(f => {
      const title = f.title || f.name || 'Без названия';
      const orig = f.original_title || f.original_name || '';
      return {
        source: 'tmdb', sourceId: `${f.media_type}/${f.id}`,
        title, original: orig !== title ? orig : '',
        year: (f.release_date || f.first_air_date || '').slice(0, 4),
        poster: f.poster_path ? `https://image.tmdb.org/t/p/w342${f.poster_path}` : '',
        rating: f.vote_average ? f.vote_average.toFixed(1) : '',
        overview: f.overview || '', genres: [],
        url: `https://www.themoviedb.org/${f.media_type}/${f.id}`,
      };
    });
  }
  return [];
}

const fmtRuntime = m => (m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`);
// Трек по ссылке: проверяем через oEmbed, что видео существует и его можно встраивать.
async function fetchTrack(url) {
  if (/youtube\.com\/jam|music\.youtube\.com\/.*jam/i.test(String(url || ''))) return { error: 'Джемы YouTube Music открываются только в приложении. Добавляйте треки сюда по ссылкам, очередь общая для всех' };
  const vid = ytKey(url);
  if (!vid) return { error: /list=/.test(String(url || '')) ? 'Это ссылка на плейлист без трека. Откройте нужный трек и скопируйте его ссылку' : 'Не похоже на ссылку на YouTube' };
  let meta = {};
  // oEmbed с адреса сервера иногда разово отвечает отказом, а со второго раза пускает: решаем по второму ответу
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const o = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + vid)}`, { signal: AbortSignal.timeout(6000) });
      if ([400, 401, 403, 404].includes(o.status)) {
        if (!attempt) { await new Promise(ok => setTimeout(ok, 800)); continue; }
        return { error: o.status === 401 || o.status === 403 ? 'Автор запретил встраивать это видео, возьмите другое' : 'Видео не найдено или оно приватное' };
      }
      if (o.ok) meta = await o.json();
    } catch { /* YouTube не ответил: включаем без названия */ }
    break;
  }
  return { vid, title: str(meta.title || '', 160) || 'Трек с YouTube', author: str(meta.author_name || '', 80) };
}
// Ролик с YouTube как вариант на колесе: название и канал — из той же проверки oEmbed, что у музыки.
// Обложка — самая чёткая из тех, что есть: maxresdefault бывает не у всех роликов, hqdefault — у всех
async function youtubeFilm(q) {
  const t = await fetchTrack(q);
  if (t.error) return t;
  let poster = `https://i.ytimg.com/vi/${t.vid}/hqdefault.jpg`;
  try {
    const hd = `https://i.ytimg.com/vi/${t.vid}/maxresdefault.jpg`;
    if ((await fetch(hd, { method: 'HEAD', signal: AbortSignal.timeout(4000) })).ok) poster = hd;
  } catch { /* остаётся hqdefault */ }
  return {
    source: 'youtube', sourceId: `yt/${t.vid}`,
    title: t.title === 'Трек с YouTube' ? 'Ролик с YouTube' : t.title, original: '', year: '',
    poster, rating: '', genres: ['ролик'],
    overview: t.author ? `Ролик на YouTube, канал «${t.author}».` : 'Ролик на YouTube.',
    url: `https://www.youtube.com/watch?v=${t.vid}`,
  };
}
const isYoutubeLink = q => /youtu\.?be/i.test(q);

// Поиск трека на YouTube без ключа API: страница поиска несёт результаты в ytInitialData (так же делает пакет yt-search).
// Агент Googlebot — чтобы YouTube отдал обычную страницу без согласия на cookies и «обновите браузер».
// sp=EgIQAQ== — только видео (без каналов и плейлистов). Ответы на 10 минут кешируем: люди набирают одно и то же
const ytCache = new Map();
async function ytSearch(q) {
  const key = q.toLowerCase();
  const hit = ytCache.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.list;
  const u = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D&hl=ru&gl=RU`;
  const html = await (await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Accept-Language': 'ru' }, signal: AbortSignal.timeout(8000) })).text();
  // объект после «ytInitialData» вырезаем по скобкам (с учётом строк): запись присваивания у YouTube бывает разной
  const objAt = from => {
    const start = html.indexOf('{', from);
    for (let i = start, depth = 0, inStr = false; start >= 0 && i < html.length; i++) {
      const ch = html[i];
      if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; }
      else if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) return html.slice(start, i + 1);
    }
    return '';
  };
  let data = null;
  for (let at = html.indexOf('ytInitialData'); at >= 0 && !data; at = html.indexOf('ytInitialData', at + 1)) {
    try { const o = JSON.parse(objAt(at)); if (o?.contents) data = o; } catch { /* не тот объект, ищем дальше */ }
  }
  if (!data) throw new Error('YouTube не отдал результаты');
  const text = t => t?.simpleText || (t?.runs || []).map(x => x.text).join('') || '';
  const list = [];
  // ищем все videoRenderer, где бы они ни лежали: обёртки вокруг них YouTube меняет чаще, чем сами карточки
  (function walk(o) {
    if (!o || typeof o !== 'object' || list.length >= 10) return;
    const v = o.videoRenderer;
    if (v?.videoId && v.lengthText) { // без длительности — прямой эфир, его не берём
      list.push({ vid: v.videoId, title: text(v.title).slice(0, 160), author: text(v.ownerText || v.longBylineText || v.shortBylineText).slice(0, 80), length: text(v.lengthText) });
      return;
    }
    for (const k in o) walk(o[k]);
  })(data);
  ytCache.set(key, { at: Date.now(), list });
  if (ytCache.size > 300) ytCache.delete(ytCache.keys().next().value);
  return list;
}

// Победная музыка автора: если он выбрал её в профиле, она включается у всех, когда выпал его фильм.
// В финале выбывания — вместе со страницей победителя (она открывается через 1,7 с)
function playWinTrack(r, film, delay = 0) {
  const t = film && profiles[personOf(film)]?.winTrack;
  if (!t?.vid) return;
  setTimeout(() => {
    if (!rooms[r.id] || r.karaoke || r.quiz) return;
    playTrack(r, { vid: t.vid, title: t.title, author: t.author || '', by: film.addedBy || 'победитель', win: true, auto: 'win' });
    pushState(r);
  }, delay);
}
// Музыка старта: включается у всех, когда колесо трогается (на выбывании — один раз на серию), и смолкает, когда фильм выбран.
// Свой трек комнаты — r.startTrack, null — выключено. Если в комнате уже играет музыка, её не перебиваем
const START_TRACK = { vid: 'dhhTNEJbEQ4', title: 'Голосование битый час', author: 'noidedmf' };
const startTrack = r => (r.startTrack === undefined ? START_TRACK : r.startTrack);
function playStart(r, by) {
  const t = startTrack(r);
  if (!t || (r.music && !r.music.auto)) return;
  playTrack(r, { ...t, by: str(by, 32) || 'Reelette', auto: 'start' });
  r.music.startedAt += 1500; // плееру нужно время загрузиться: вступление не должно пропасть
}
function endStart(r) { if (r.music?.auto === 'start') { r.music = null; clearTimeout(runtime(r).musicT); } }
function playTrack(r, track) {
  r.music = {
    vid: track.vid, title: track.title, author: track.author, by: track.by,
    singer: track.singer || '', singerPid: track.singerPid || '',
    startedAt: Date.now(), pausedAt: null, duration: track.duration || 0, auto: track.auto || '', // auto — включил не человек: win, start
  };
  if (track.auto === 'start') return scheduleMusic(r); // в итоги и в «Наши хиты» не идёт: играет каждый вечер
  // в караоке каждая спетая песня — выступление, его можно оценить
  if (r.karaoke && track.singer) {
    r.perfs ||= [];
    const perf = { perfId: id(6), vid: track.vid, title: track.title, singer: track.singer, singerPid: track.singerPid || '', at: Date.now(), ratings: {} };
    r.perfs.unshift(perf);
    r.perfs = r.perfs.slice(0, 60);
    r.music.perfId = perf.perfId;
  }
  // для итогов: трек месяца и кто чаще ставил музыку (победная музыка — не чей-то выбор)
  const st = monthStats(r);
  (st.tracks[track.vid] ||= { title: track.title, author: track.author || '', n: 0 }).n++;
  if (track.by && !track.win) bump(st.djs, track.by);
  // «Наши хиты»: что играло в комнате, сколько раз и кто пел
  r.hits ||= [];
  let hit = r.hits.find(x => x.vid === track.vid);
  if (!hit) { hit = { vid: track.vid, title: track.title, author: track.author || '', plays: 0, singers: [] }; r.hits.unshift(hit); }
  hit.plays++;
  hit.lastAt = Date.now();
  const singer = track.singer || track.by;
  if (singer && !hit.singers.includes(singer)) hit.singers = [...hit.singers, singer].slice(-6);
  r.hits = r.hits.slice(0, 200);
  if (r.karaoke) loadLyrics(r);
  scheduleMusic(r);
}

// ---------- «Угадай мелодию» ----------
const QUIZ_ROUNDS = [5, 10, 15];
const QUIZ_LENS = [10, 15, 20];
const qnorm = x => String(x || '').toLowerCase().replace(/ё/g, 'е')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\b(feat|ft)\b.*$/, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) {
  a = a.slice(0, 80); b = b.slice(0, 80);
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}
const similar = (a, b) => (a && b ? 1 - lev(a, b) / Math.max(a.length, b.length) : 0);
// кириллицу переводим в латиницу, чтобы «данза кудуро» засчитывалось за «Danza Kuduro»
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
const translit = x => [...x].map(ch => TR[ch] ?? ch).join('');
const similarAny = (a, b) => Math.max(similar(a, b), similar(translit(a), translit(b)));
// Ответ: название песни и исполнитель. «Исполнитель - Песня» в названии видео разбиваем на части.
function quizAnswers(t) {
  const { q, artist } = songQuery(t.title, t.author);
  const parts = q.split(/\s+[-–—]\s+/);
  const song = parts.length > 1 ? parts.slice(1).join(' ') : q;
  return { song: qnorm(song), artist: qnorm(parts.length > 1 ? parts[0] : artist), full: qnorm(q) };
}
// Насколько версия похожа на ответ: 1 — точно, от 0,78 считаем верной (опечатки прощаем).
function quizScore(guess, ans) {
  const g = qnorm(guess);
  if (g.length < 2) return 0;
  let best = 0;
  for (const c of [ans.song, ans.full, ans.artist && ans.song ? `${ans.artist} ${ans.song}` : '']) {
    if (!c) continue;
    best = Math.max(best, similarAny(g, c));
    if (c.length >= 4 && g.length >= Math.max(3, c.length * 0.6) && c.includes(g)) best = Math.max(best, 0.9);
  }
  if (ans.artist && ans.artist.length >= 3) best = Math.max(best, similarAny(g, ans.artist) >= 0.85 ? 0.85 : 0);
  return best;
}
const quizHint = ans => ans.song.split(' ').filter(Boolean).map(w => w[0].toUpperCase() + '•'.repeat(Math.max(0, Math.min(w.length - 1, 8)))).join(' ');
function publicQuiz(r) {
  const z = r.quiz;
  if (!z) return null;
  const rd = z.round;
  return {
    qid: z.qid, by: z.by, rounds: z.order.length, len: z.len, state: z.state, scores: z.scores, winner: z.winner || '',
    round: rd ? {
      n: rd.n, startsAt: rd.startsAt, endsAt: rd.endsAt, guessed: rd.guessed, reveal: rd.reveal,
      hint: z.state !== 'playing' || Date.now() >= rd.hintAt ? quizHint(rd.answer) : '',
    } : null,
  };
}
function quizClear(r) {
  const rt = runtime(r);
  clearTimeout(rt.quizT); clearTimeout(rt.quizHintT);
}
function startQuiz(r, b, who) {
  const pool = new Map();
  for (const h of r.hits || []) pool.set(h.vid, { vid: h.vid, title: h.title, author: h.author || '' });
  for (const q of r.queue || []) pool.set(q.vid, { vid: q.vid, title: q.title, author: q.author || '' });
  if (pool.size < 3) return 'Нужно хотя бы 3 трека, которые играли в комнате или стоят в очереди';
  const rounds = Math.min(QUIZ_ROUNDS.includes(Number(b.rounds)) ? Number(b.rounds) : 10, pool.size);
  r.quiz = {
    qid: id(6), by: who, len: QUIZ_LENS.includes(Number(b.len)) ? Number(b.len) : 15,
    order: shuffle([...pool.values()]).slice(0, rounds), idx: -1, scores: {}, state: 'between', round: null,
  };
  clearTimeout(runtime(r).musicT);
  quizNext(r);
  return null;
}
function quizNext(r) {
  const z = r.quiz;
  if (!z) return;
  quizClear(r);
  z.idx++;
  if (z.idx >= z.order.length) return quizFinish(r);
  const t = z.order[z.idx];
  const now = Date.now();
  const offset = 25 + crypto.randomInt(0, 40); // фрагмент из середины, а не вступление
  r.music = { vid: t.vid, title: t.title, author: t.author, by: 'Угадай мелодию', startedAt: now - offset * 1000, pausedAt: null, duration: 0, quiz: true };
  z.state = 'playing';
  z.round = {
    n: z.idx + 1, startsAt: now, endsAt: now + (z.len + 2) * 1000, hintAt: now + Math.round(z.len * 0.65 * 1000) + 1000,
    guessed: [], tries: {}, answer: quizAnswers(t), reveal: null,
  };
  const rt = runtime(r), qid = z.qid, n = z.round.n;
  rt.quizT = setTimeout(() => quizReveal(r, qid, n), (z.len + 2) * 1000);
  rt.quizHintT = setTimeout(() => { if (r.quiz?.qid === qid && r.quiz.state === 'playing') pushState(r); }, z.round.hintAt - now + 50);
  pushState(r);
}
function quizReveal(r, qid, n, note) {
  const z = r.quiz;
  if (!z || z.qid !== qid || z.state !== 'playing' || z.round.n !== n) return;
  quizClear(r);
  const t = z.order[z.idx];
  z.state = 'reveal';
  z.round.reveal = { vid: t.vid, title: t.title, author: t.author, note: note || '' };
  pushState(r);
  runtime(r).quizT = setTimeout(() => { if (r.quiz?.qid === qid) quizNext(r); }, 7000);
}
function quizFinish(r) {
  const z = r.quiz;
  quizClear(r);
  if (r.music?.quiz) r.music = null;
  z.state = 'final';
  const top = Object.entries(z.scores).sort((a, b) => b[1].pts - a[1].pts)[0];
  if (top && top[1].pts > 0) {
    z.winner = top[0];
    r.quizWins ||= {};
    r.quizWins[top[0]] = (r.quizWins[top[0]] || 0) + 1;
    earn(top[0], COIN.quiz, 'Победа в «Угадай мелодию»');
  }
  pushState(r);
}

// ---------- тексты песен для караоке: LRCLIB (открытая база текстов с таймингами) ----------
const LRC_UA = { 'User-Agent': 'Reelette karaoke (https://github.com/oINCLUDEo/Reelette)' };
// Название с YouTube чистим от «(Karaoke Version)», «[Official Video]» и т. п., канал «… - Topic» — это исполнитель.
function songQuery(title, author) {
  const noise = /(karaoke|караоке|lyrics?|текст|official|video|клип|audio|минус|instrumental|version|remaster|hd|4k|mv)/i;
  let t = String(title || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(([^)]*)\)/g, (all, inner) => (noise.test(inner) ? ' ' : all))
    .replace(/\b(karaoke|караоке|lyrics|official (music )?video|минус|instrumental)\b/gi, ' ')
    .replace(/[|•]+/g, ' ').replace(/\s+/g, ' ').trim();
  let artist = String(author || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  if (/sing king|karaoke|караоке|zzang|stingray|singstar/i.test(author || '')) {
    // у караоке-каналов в начале названия часто стоит имя канала: «Sing King - Song»
    const ch = String(author || '').trim();
    if (ch && t.toLowerCase().startsWith(ch.toLowerCase())) t = t.slice(ch.length).replace(/^\s*[-–—:|]\s*/, '');
    artist = '';
  }
  return { q: t, artist };
}
function parseLrc(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const times = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!times.length) continue;
    const words = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const tm of times) out.push({ t: Math.round((Number(tm[1]) * 60 + Number(tm[2])) * 100) / 100, text: words.slice(0, 200) });
  }
  return out.sort((a, b) => a.t - b.t).slice(0, 600);
}
const toLyrics = x => ({
  id: x.id, track: str(x.trackName || '', 120), artist: str(x.artistName || '', 120), duration: Number(x.duration) || 0,
  synced: x.syncedLyrics ? parseLrc(x.syncedLyrics) : null,
  plain: x.syncedLyrics ? '' : str(x.plainLyrics || '', 8000),
  offset: 0,
});
const lrcSearch = q => getJson(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, LRC_UA).then(a => (Array.isArray(a) ? a : []));
async function loadLyrics(r) {
  const mu = r.music;
  if (!mu || mu.lyrics) return;
  mu.lyrics = { loading: true };
  const { q, artist } = songQuery(mu.title, mu.author);
  let list = [];
  try {
    list = await lrcSearch(artist ? `${artist} ${q}` : q);
    if (!list.length && artist) list = await lrcSearch(q);
  } catch (e) { console.warn('Текст песни:', e.message); }
  if (r.music !== mu) return;
  const pick = bestLyrics(list, { q, artist, duration: mu.duration || 0 });
  mu.lyrics = pick ? { ...toLyrics(pick), auto: true, withDuration: Boolean(mu.duration) } : { none: true, q: artist ? `${artist} ${q}` : q };
  pushState(r);
}
// Выбираем лучший вариант: совпадение исполнителя и названия, тайминги, близкая длительность;
// live, ремиксы и каверы штрафуются, если их не было в запросе.
function bestLyrics(list, { q, artist, duration }) {
  const n = x => String(x || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const query = n(q), art = n(artist);
  const extra = /\b(live|remix|cover|acoustic|version|instrumental|karaoke|sped up|slowed)\b/i;
  let best = null, bestScore = -Infinity;
  for (const x of list) {
    if (!x.syncedLyrics && !x.plainLyrics) continue;
    const track = n(x.trackName), who = n(x.artistName);
    let sc = x.syncedLyrics ? 3 : 0;
    if (art && (who.includes(art) || art.includes(who))) sc += 3;
    if (track && (query.includes(track) || track.includes(query))) sc += 3;
    if (query.split(' ').some(w => w.length > 2 && who.includes(w))) sc += 1;
    if (extra.test(x.trackName || '') && !extra.test(q)) sc -= 3;
    if (duration && x.duration) sc += Math.abs(x.duration - duration) < 4 ? 3 : Math.abs(x.duration - duration) < 12 ? 1 : -2;
    if (sc > bestScore) { bestScore = sc; best = x; }
  }
  return best;
}
// Трек закончился или его пропустили: следующий из очереди, а если очередь пуста — текущий по кругу.
function advanceMusic(r) {
  if (!rooms[r.id] || !r.music || r.music.quiz) return;
  r.queue ||= [];
  if (r.queue.length) playTrack(r, r.queue.shift());
  else {
    const mu = r.music;
    if (mu.auto !== 'start') r.lastTrack = { vid: mu.vid, title: mu.title, author: mu.author, by: mu.by, singer: mu.singer, singerPid: mu.singerPid, duration: mu.duration || 0 };
    r.music = null;
    clearTimeout(runtime(r).musicT);
  }
  pushState(r);
}
function scheduleMusic(r) {
  const rt = runtime(r);
  clearTimeout(rt.musicT);
  const mu = r.music;
  if (!mu || mu.pausedAt != null || !mu.duration) return;
  const left = mu.duration * 1000 - (Date.now() - mu.startedAt);
  rt.musicT = setTimeout(() => advanceMusic(r), Math.max(0, left) + 400);
}

function ytKey(u) {
  const s = String(u || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : '';
}

// Длительность, жанры и трейлер. Поиск их не отдаёт, поэтому догружаем в фоне после добавления.
async function fetchDetails(f) {
  if (f.source === 'tmdb' && TMDB_KEY) {
    const [type, tid] = f.sourceId.split('/');
    if (!/^(movie|tv)$/.test(type) || !/^\d+$/.test(tid)) return;
    const bearer = TMDB_KEY.length > 40;
    const u = `https://api.themoviedb.org/3/${type}/${tid}?language=ru-RU&append_to_response=videos,external_ids&include_video_language=ru,en,null${bearer ? '' : `&api_key=${TMDB_KEY}`}`;
    const j = await getJson(u, bearer ? { Authorization: `Bearer ${TMDB_KEY}` } : {});
    f.runtime = Number(j.runtime || j.episode_run_time?.[0] || 0) || 0;
    if (!f.poster && j.poster_path) f.poster = `https://image.tmdb.org/t/p/w342${j.poster_path}`; // поиск отдал фильм без постера
    if (j.genres?.length) f.genres = j.genres.map(g => str(g.name, 30).toLowerCase()).slice(0, 3);
    if (!f.overview && j.overview) f.overview = str(j.overview, 2000);
    const vids = (j.videos?.results || []).filter(v => v.site === 'YouTube');
    const pick = ['Trailer', 'Teaser'].flatMap(t => [vids.find(v => v.type === t && v.iso_639_1 === 'ru'), vids.find(v => v.type === t)]).find(Boolean) || vids[0];
    f.trailer = pick ? str(pick.key, 20) : '';
    if (/^tt\d+$/.test(j.external_ids?.imdb_id || '')) f.imdbId = j.external_ids.imdb_id;
  } else if (f.source === 'kinopoisk' && KP_KEY) {
    const base = `https://kinopoiskapiunofficial.tech/api/v2.2/films/${encodeURIComponent(f.sourceId)}`;
    const j = await getJson(base, { 'X-API-KEY': KP_KEY });
    f.runtime = Number(j.filmLength) || 0;
    if (!f.overview) f.overview = str(j.description || j.shortDescription || '', 2000);
    if (j.ratingKinopoisk) f.rating = String(j.ratingKinopoisk);
    if (j.posterUrlPreview) f.poster = j.posterUrlPreview;
    if (j.genres?.length) f.genres = j.genres.map(g => str(g.genre, 30).toLowerCase()).slice(0, 3);
    try {
      const v = await getJson(base + '/videos', { 'X-API-KEY': KP_KEY });
      f.trailer = (v.items || []).map(x => ytKey(x.url)).find(Boolean) || '';
    } catch { f.trailer = ''; }
    f.kpId = String(f.sourceId);
    if (/^tt\d+$/.test(j.imdbId || '')) f.imdbId = String(j.imdbId);
  } else return;
  f.detailsAt = Date.now();
  f.idsAt = Date.now(); // отметка, что номер IMDb уже пробовали достать
}

// Постер, которого нет. У фильма из поиска заново запрашиваем карточку. Добавленный вручную ищем по названию
// и берём только точное совпадение названия (и года, если он известен), чтобы не прилепить чужой постер.
async function fillPoster(f) {
  if (f.poster) return false;
  if (f.source && f.sourceId) {
    enrichFailed.delete(f.id);
    await fetchDetails(f);
    return Boolean(f.poster);
  }
  const year = Number(f.year) || 0;
  for (const src of PROVIDERS) {
    const found = await searchMovies(f.title, src);
    const hit = found.find(x => x.poster && [x.title, x.original].some(t => t && norm(t) === norm(f.title))
      && (!year || !Number(x.year) || Math.abs(Number(x.year) - year) <= 1));
    if (!hit) continue;
    // это тот же фильм: заодно запоминаем, откуда он, — потом догрузятся длительность и жанры
    Object.assign(f, { poster: hit.poster, source: hit.source, sourceId: hit.sourceId, url: f.url || hit.url, year: f.year || hit.year, rating: f.rating || hit.rating, overview: f.overview || hit.overview });
    if (!f.genres?.length && hit.genres?.length) f.genres = hit.genres;
    return true;
  }
  return false;
}

// фильмы, добавленные до появления плеера, разок перезапрашиваем ради номера IMDb
const needsDetails = f => !f.detailsAt || !f.idsAt;

// ---------- Kodik: плеер для выпавшего фильма ----------
// Что есть в базе Kodik, спрашиваем через kodikwrapper (нужен свой токен, KODIK_TOKEN).
// Сам плеер встраивается страницей find-player: она подписывает домен сама, поэтому
// работает и без токена — ей нужен только id фильма на Кинопоиске или IMDb.
const KODIK_TOKEN = envClean('KODIK_TOKEN');
const KODIK_API_URL = envClean('KODIK_API_URL');
const KODIK_TTL = 6 * 3600_000;

let kodikLib; // false, если пакет не установлен
let kodikClient = null;
let kodikClientAt = 0;
let kodikToken = '';
function kodikModule() {
  if (kodikLib === undefined) {
    try { kodikLib = require('kodikwrapper'); }
    catch { kodikLib = false; console.warn('kodikwrapper не установлен (npm i): плеер будет искать фильм сам, без списка озвучек'); }
  }
  return kodikLib;
}
// Клиент живёт 12 часов: публичный токен Kodik иногда меняется
async function kodikApi() {
  const lib = kodikModule();
  if (!lib) return null;
  if (kodikClient && Date.now() - kodikClientAt < 12 * 3600_000) return kodikClient;
  kodikToken = KODIK_TOKEN || await lib.getPublicToken();
  kodikClient = lib.Client.fromToken(kodikToken, KODIK_API_URL ? { kodikApiUrl: KODIK_API_URL } : undefined);
  kodikClientAt = Date.now();
  return kodikClient;
}

const qRank = s => (/2160|4k/i.test(s) ? 4 : /1080/.test(s) ? 3 : /720/.test(s) ? 2 : 1);
// Одна озвучка — одна строка: из нескольких качеств оставляем лучшее
function kodikItems(list) {
  const by = new Map();
  for (const mat of list) {
    if (!mat.link) continue;
    const item = {
      translation: str(mat.translation?.title, 60) || 'Озвучка',
      subs: mat.translation?.type === 'subtitles',
      quality: str(mat.quality, 40),
      camrip: Boolean(mat.camrip),
      serial: /serial|multi-part/.test(String(mat.type || '')),
      seasons: Math.max(0, num(mat.last_season, 0)),
      episodes: Math.max(0, num(mat.last_episode, 0) || num(mat.episodes_count, 0)),
    };
    const key = String(mat.translation?.id || mat.id);
    const cur = by.get(key);
    if (!cur || qRank(item.quality) > qRank(cur.quality)) by.set(key, item);
  }
  return [...by.values()]
    .sort((a, b) => a.camrip - b.camrip || a.subs - b.subs || qRank(b.quality) - qRank(a.quality))
    .slice(0, 12);
}

// Отдаём плееру все номера, какие знаем: Kodik ищет по любому из них.
// Без своего токена у Kodik открыто только аниме и только по IMDb и Shikimori,
// по номеру Кинопоиска публичный доступ не находит ничего.
const kodikIds = f => {
  const kp = f.kpId || (f.source === 'kinopoisk' ? f.sourceId : '');
  const ids = {};
  if (/^tt\d+$/.test(String(f.imdbId || ''))) ids.imdbID = String(f.imdbId);
  if (/^\d+$/.test(String(kp))) ids.kinopoiskID = String(kp);
  return Object.keys(ids).length ? ids : null;
};

// Номеров нет совсем (фильм добавлен руками или сервис не отдал их) — ищем по названию
// и забираем номер IMDb из карточки: по нему Kodik находит, по номеру Кинопоиска — нет.
async function resolveImdb(f) {
  const year = Number(f.year) || 0;
  const imdbOf = probe => (/^tt\d+$/.test(probe.imdbId || '') ? probe.imdbId : '');
  // сначала по своей же карточке: детали могли дойти до того, как мы научились брать номер
  if (f.source && f.sourceId) {
    try {
      const probe = { source: f.source, sourceId: f.sourceId };
      await fetchDetails(probe);
      if (imdbOf(probe)) return probe.imdbId;
    } catch (e) { console.warn(`Kodik: номер для «${f.title}» из карточки: ${e.message}`); }
  }
  // «Человек-бензопила. Фильм: История Резе» в одном сервисе может лежать под коротким
  // названием, поэтому пробуем и оригинал, и название до первой точки или двоеточия
  const queries = [...new Set([f.title, f.original, String(f.title || '').split(/[.:]/)[0]])]
    .map(q => String(q || '').trim())
    .filter(q => q.length > 2);
  for (const src of ['tmdb', 'kinopoisk'].filter(x => PROVIDERS.includes(x))) {
    for (const q of queries) {
      try {
        const found = await searchMovies(q, src);
        const hit = found.find(x => !year || !Number(x.year) || Math.abs(Number(x.year) - year) <= 1);
        if (!hit) continue;
        const probe = { source: hit.source, sourceId: hit.sourceId };
        await fetchDetails(probe);
        if (imdbOf(probe)) return probe.imdbId;
      } catch (e) { console.warn(`Kodik: номер для «${q}» через ${src}: ${e.message}`); }
    }
  }
  return '';
}

async function kodikLookup(f) {
  const out = { find: kodikIds(f), items: [], api: false };
  // по номеру Кинопоиска Kodik не находит ничего, поэтому номер IMDb достаём всегда
  if (!out.find?.imdbID) {
    const imdb = await resolveImdb(f);
    if (imdb) { f.imdbId = imdb; save(); out.find = { ...out.find, imdbID: imdb }; }
  }
  let client = null;
  // не достучались до Kodik за токеном — не беда: плеер найдёт фильм сам
  try { client = await kodikApi(); } catch (e) { console.warn(`Kodik: токен не получен (${e.message})`); }
  if (!client) return out;
  // по id точнее всего, по названию — если id нет или в базе фильм лежит под другим id
  const tries = [];
  if (out.find?.kinopoiskID) tries.push({ kinopoisk_id: Number(out.find.kinopoiskID) });
  if (out.find?.imdbID) tries.push({ imdb_id: out.find.imdbID });
  tries.push({ title: f.title, ...(/^\d{4}$/.test(f.year || '') ? { year: Number(f.year) } : {}) });
  for (const q of tries) {
    let found;
    try {
      found = await client.search({ ...q, limit: 40, with_seasons: true });
    } catch (e) {
      // чаще всего «неверный токен»: у публичного токена поиска нет. Тогда узнаём, найдёт ли фильм сам плеер
      console.warn(`Kodik: поиск не ответил (${e.message})`);
      if (out.find) out.found = await kodikFound(out.find);
      return out;
    }
    out.api = true;
    out.items = kodikItems(found.results || []);
    if (!out.items.length) continue;
    // нашли фильм по названию: забираем у Kodik его номера для плеера
    const m = (found.results || []).find(x => x.imdb_id || x.shikimori_id || x.kinopoisk_id);
    if (m) {
      out.find = { ...out.find };
      if (/^tt\d+$/.test(String(m.imdb_id || ''))) out.find.imdbID = String(m.imdb_id);
      if (/^\d+$/.test(String(m.shikimori_id || ''))) out.find.shikimoriID = String(m.shikimori_id);
      if (/^\d+$/.test(String(m.kinopoisk_id || ''))) out.find.kinopoiskID = String(m.kinopoisk_id);
      if (!Object.keys(out.find).length) out.find = null;
    }
    return out;
  }
  return out;
}

// Найдёт ли плеер фильм: тот же запрос шлёт страница find-player. Не ответил — undefined, плеер встраиваем как есть
async function kodikFound(find) {
  try {
    const j = await getJson(`https://v1.kod-api.com/get-player?${new URLSearchParams({ token: kodikToken, ...find })}`);
    return typeof j.found === 'boolean' ? j.found : undefined;
  } catch (e) { console.warn(`Kodik: проверка плеера не ответила (${e.message})`); }
}

const kodikCache = new Map(); // id фильма → что нашли, на 6 часов
async function kodikFor(f) {
  const hit = kodikCache.get(f.id);
  if (hit && Date.now() - hit.at < KODIK_TTL) return hit.data;
  const data = await kodikLookup(f);
  if (kodikCache.size > 400) kodikCache.clear();
  // нечего показывать — храним недолго: номер может подтянуться через минуту
  kodikCache.set(f.id, { at: data.find ? Date.now() : Date.now() - KODIK_TTL + 300_000, data });
  return data;
}

const enrichQueue = [];
const enrichQueued = new Set();
const enrichFailed = new Set(); // не повторяем до перезапуска, чтобы не долбить API
let enrichActive = 0;
function queueEnrich(r) {
  for (const f of r.films) {
    if (!f.source || !f.sourceId || !needsDetails(f) || enrichQueued.has(f.id) || enrichFailed.has(f.id)) continue;
    if ((f.source === 'tmdb' && !TMDB_KEY) || (f.source === 'kinopoisk' && !KP_KEY) || f.source === 'youtube') continue; // у ролика всё есть сразу
    enrichQueued.add(f.id);
    enrichQueue.push([r, f]);
  }
  pumpEnrich();
}
function pumpEnrich() {
  while (enrichActive < 3 && enrichQueue.length) {
    const [r, f] = enrichQueue.shift();
    enrichActive++;
    fetchDetails(f)
      .catch(e => { enrichFailed.add(f.id); console.warn(`Детали «${f.title}»: ${e.message}`); })
      .finally(() => {
        enrichActive--;
        enrichQueued.delete(f.id);
        if (rooms[r.id] && r.films.includes(f)) schedulePush(r);
        pumpEnrich();
      });
  }
}
const pushTimers = new Map();
function schedulePush(r) {
  if (pushTimers.has(r.id)) return;
  pushTimers.set(r.id, setTimeout(() => { pushTimers.delete(r.id); if (rooms[r.id]) pushState(r); }, 500));
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ---------- RUTUBE: ролики по названию фильма для окна «Смотреть» ----------
// Поиск RUTUBE нечёткий: на «Ла-Ла Ленд» приходят «Лада Голд» и «Алдан», а самого фильма там может не быть вовсе.
// Оставляем только то, что может быть фильмом: название начинается с фильма или оригинала (можно после «фильм», «х/ф»),
// и дальше идёт знак, год или «фильм», «сезон», а не другое слово («Брат» — не «Брат или брак» и не «Братья Ньютон»);
// либо содержит его так же, целыми словами (от 4 букв) и вместе с годом. Другой год в названии — ремейк или не то. По длине — от 3/4 фильма, у сериала
// от 15 минут (серия), без длительности от 40. Игры, музыку и аудиокниги с тем же названием отбрасываем, перезаливки
// с тем же названием и длиной показываем раз. Первыми — похожие по длине, потом из раздела фильмов и сериалов.
// Платные, закрытые и эфиры не встроить
const rutubeCache = new Map(); // запрос → ответ RUTUBE, на час
// превью из API — полный кадр до 0,5 МБ с pic.rtbcdn.ru, который открывается не у всех; тот же файл с pic.rutubelist.ru
// с размером в адресе приходит уменьшенным, около 5 КБ (подобрано опытом, в API этого нет)
const rutubeThumb = u => { try { const x = new URL(u); return /^pic\.(rtbcdn|rutubelist)\.ru$/.test(x.hostname) ? `https://pic.rutubelist.ru${x.pathname}?width=300&height=169` : ''; } catch { return ''; } };
async function rutubeFind(f) {
  const q = f.title + (f.year ? ' ' + f.year : '');
  let hit = rutubeCache.get(q);
  if (!hit || Date.now() - hit.at > 3600_000) {
    hit = { at: Date.now(), results: (await getJson(`https://rutube.ru/api/search/video/?query=${encodeURIComponent(q)}`)).results || [] };
    if (rutubeCache.size > 400) rutubeCache.clear();
    rutubeCache.set(q, hit);
  }
  const low = t => String(t || '').toLowerCase().replace(/[ёэ]/g, 'е'); // «Шрэк» и «Шрек» — одно
  const words = [f.title, f.original].map(t => low(t).match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.join('').length > 1);
  const sep = '[^\\p{L}\\p{N}]+'; // между словами любые знаки: «Ла-Ла Ленд» = «ЛА-ЛА ЛЕНД», «1+1» = «1 1»
  const tail = '(?=$|\\s*[^\\p{L}\\s]|\\s+(?:фильм|мультфильм|сериал|сезон|сери|s\\d|hd|4k|смотреть|онлайн|полн))'; // после названия — не другое слово
  const head = words.map(w => new RegExp(`^(?:(?:х(?:${sep})?ф|фильм|кинофильм|мультфильм|сериал)${sep})?[^\\p{L}\\p{N}]*${w.join(sep)}${tail}`, 'u'));
  const inside = words.filter(w => w.join('').length > 3).map(w => new RegExp(`(?<![\\p{L}\\p{N}])${w.join(sep)}${tail}`, 'u'));
  const year = Number(f.year) || 0, len = num(f.runtime, 0) * 60;
  const min = isSeries(f) ? 900 : len ? len * 0.75 : 2400, near = d => len > 0 && Math.abs(d / len - 1) < 0.2;
  const fits = v => {
    const t = low(v.title), years = (t.match(/\b(19|20)\d{2}\b/g) || []).map(Number);
    if (year && years.length && !years.some(y => Math.abs(y - year) <= 1)) return false;
    return head.some(r => r.test(t)) || (years.length > 0 && inside.some(r => r.test(t)));
  };
  const cat = (v, re) => re.test(String(v.category?.name || '')), film = v => cat(v, /фильм|сериал|аниме/i), seen = new Set();
  return hit.results
    .filter(v => /^[0-9a-f]{32}$/.test(v.id) && !(v.is_hidden || v.is_deleted || v.is_locked || v.is_paid || v.is_livestream || v.is_audio) && !cat(v, /игр|музык|аудиокниг/i) && num(v.duration, 0) >= min && fits(v))
    .filter(v => { const k = norm(String(v.title)) + Math.round(num(v.duration, 0) / 60); return !seen.has(k) && seen.add(k); })
    .sort((a, b) => near(num(b.duration, 0)) - near(num(a.duration, 0)) || film(b) - film(a))
    .slice(0, 6)
    .map(v => ({ id: v.id, title: str(v.title, 160), duration: num(v.duration, 0), author: str(v.author?.name, 60), thumb: rutubeThumb(v.thumbnail_url) }));
}

// ---------- HTTP ----------
// ---------- постеры через свой домен ----------
// image.tmdb.org у части людей в России не открывается, а сервер до него достаёт.
// Поэтому картинку забирает сервер и отдаёт со своего адреса; заодно TMDB не видит гостей.
// Аватарки Discord — тоже через сервер, но отдельно: /face выше.
const IMG_HOSTS = new Set([
  'image.tmdb.org', 'st.kp.yandex.net', 'avatars.mds.yandex.net', 'kinopoiskapiunofficial.tech',
  'images.metahub.space', 'm.media-amazon.com', 'cdn.discordapp.com', 'i.ytimg.com',
  // обложки игр Steam (страница «Во что играем»)
  'shared.akamai.steamstatic.com', 'cdn.akamai.steamstatic.com', 'shared.cloudflare.steamstatic.com',
  'cdn.cloudflare.steamstatic.com', 'shared.fastly.steamstatic.com', 'cdn.fastly.steamstatic.com',
  'thumbnails.pcgamingwiki.com', 'images.pcgamingwiki.com',
]);
const IMG_MAX = 8 * 1024 * 1024;
// ошибку не кешируем нигде: следующая попытка должна снова сходить за картинкой
const imgFail = (res, code, msg) => { res.writeHead(code, { 'Cache-Control': 'no-store' }); res.end(msg); };
async function proxyImage(res, raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return imgFail(res, 400, 'bad url'); }
  if (u.protocol !== 'https:' || !IMG_HOSTS.has(u.hostname)) return imgFail(res, 403, 'host not allowed');
  // источник иногда отвечает ошибкой или не успевает: пробуем второй раз, прежде чем сдаться
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const up = await fetch(u, { headers: { Accept: 'image/*,*/*', 'User-Agent': 'Reelette' }, signal: AbortSignal.timeout(attempt ? 12000 : 8000) });
      const type = up.headers.get('content-type') || '';
      if (!up.ok || !type.startsWith('image/')) {
        if (!attempt && (up.status >= 500 || up.status === 429)) continue;
        return imgFail(res, 502, 'not an image');
      }
      if (Number(up.headers.get('content-length') || 0) > IMG_MAX) return imgFail(res, 413, 'too big');
      const body = Buffer.from(await up.arrayBuffer());
      if (body.length > IMG_MAX) return imgFail(res, 413, 'too big');
      // постеры не меняются: пусть лежат в кеше браузера неделю
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'public, max-age=604800, immutable' });
      return res.end(body);
    } catch {
      if (!attempt) continue;
      return imgFail(res, 504, 'upstream timeout');
    }
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.md': 'text/markdown; charset=utf-8' };

const wantsGzip = res => /\bgzip\b/.test(res.req.headers['accept-encoding'] || '');
function json(res, code, body) {
  const text = JSON.stringify(body), head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
  if (text.length < 1400 || !wantsGzip(res)) { res.writeHead(code, head); return res.end(text); } // мелочь и так помещается в один пакет
  zlib.gzip(text, (err, buf) => { res.writeHead(code, err ? head : { ...head, 'Content-Encoding': 'gzip' }); res.end(err ? text : buf); });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 200_000) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { reject(new Error('bad json')); } });
  });
}
// Файл отдаётся с меткой (размер и время правки): у кого он уже есть, тот получает 304 без тела.
// Текст и шрифты сжимаются один раз и лежат в памяти, пока метка та же. Поток событий комнаты (SSE) сюда не попадает и не сжимается
const packed = new Map(); // путь → { tag, body }
function sendFile(res, p) {
  const st = fs.statSync(p, { throwIfNoEntry: false });
  if (!st?.isFile()) return false;
  const ext = path.extname(p), tag = `${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}`;
  const zip = /^\.(html|js|css|svg|md|ttf|webmanifest)$/.test(ext) && wantsGzip(res);
  const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding', ETag: `"${tag}${zip ? '-gz' : ''}"` };
  // includes, а не равенство: прокси может дописать к метке свой хвост
  if ((res.req.headers['if-none-match'] || '').includes(tag)) { res.writeHead(304, head); res.end(); return true; }
  if (!zip) { res.writeHead(200, head); fs.createReadStream(p).pipe(res); return true; }
  if (packed.get(p)?.tag !== tag) packed.set(p, { tag, body: zlib.gzipSync(fs.readFileSync(p), { level: 9 }) });
  res.writeHead(200, { ...head, 'Content-Encoding': 'gzip' });
  res.end(packed.get(p).body);
  return true;
}
function serveStatic(res, file) {
  const p = path.join(PUBLIC_DIR, file);
  return p.startsWith(PUBLIC_DIR + path.sep) && sendFile(res, p);
}

function makeFilm(b, addedBy, addedById) {
  return {
    id: id(8),
    title: str(b.title, 160) || 'Без названия',
    original: str(b.original, 160), year: str(String(b.year || ''), 4),
    poster: /^https:\/\//.test(b.poster || '') ? str(b.poster, 500) : '',
    overview: str(b.overview, 2000), rating: str(String(b.rating || ''), 6),
    genres: Array.isArray(b.genres) ? b.genres.slice(0, 3).map(g => str(g, 30).toLowerCase()) : [],
    runtime: Math.max(0, Math.round(num(b.runtime, 0))),
    trailer: /^[\w-]{11}$/.test(b.trailer || '') ? b.trailer : '',
    url: /^https:\/\//.test(b.url || '') ? str(b.url, 500) : '',
    source: str(b.source, 20), sourceId: str(b.sourceId, 40),
    weight: 1,
    addedBy, addedById: addedById || '', addedAt: Date.now(), votes: [],
  };
}
const norm = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

// ---------- игры: список комнаты «Во что играем» (public/games.html), данные из магазина Steam, ключ не нужен ----------
const MAX_GAMES = 300;
const STEAM = 'https://store.steampowered.com/api';
async function steamJSON(u) {
  const r = await fetch(u, { headers: { 'User-Agent': 'Reelette' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Steam ' + r.status);
  return r.json();
}
async function steamSearch(q) {
  const d = await steamJSON(`${STEAM}/storesearch/?term=${encodeURIComponent(q)}&l=russian&cc=RU`);
  return (d.items || []).filter(x => x.type === 'app').slice(0, 8).map(x => ({
    appid: x.id, title: x.name, cover: x.tiny_image || '',
    price: x.price ? (x.price.final ? Math.round(x.price.final / 100) + ' ₽' : 'Бесплатно') : 'Бесплатно',
  }));
}
// Игры не из Steam (StarCraft, игры Battle.net, EA и т. д.): PCGamingWiki, ключ не нужен, но без User-Agent он отвечает 403.
// Поиск даёт страницы с описанием и файлом обложки (вертикальная, как 600×900 у Steam)
const PCGW = 'https://www.pcgamingwiki.com/w/api.php?format=json&action=query';
const pcgwJSON = u => steamJSON(u); // тот же fetch с User-Agent и таймаутом
async function pcgwSearch(q) {
  const d = await pcgwJSON(`${PCGW}&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=8&gsrnamespace=0&redirects=1&prop=pageprops`);
  const pages = Object.values(d.query?.pages || {}).sort((a, b) => a.index - b.index);
  // обложка в pageprops — ссылка Special:Redirect/file/<имя>; настоящий адрес миниатюры — вторым запросом, сразу на все файлы
  const fileOf = p => decodeURIComponent((p.pageprops?.image || '').match(/Special:Redirect\/file\/([^&]+)/)?.[1] || '').replace(/_/g, ' ');
  const files = [...new Set(pages.map(fileOf).filter(Boolean))];
  const thumbs = new Map();
  if (files.length) {
    const f = await pcgwJSON(`${PCGW}&prop=imageinfo&iiprop=url&iiurlwidth=600&titles=${encodeURIComponent(files.map(x => 'File:' + x).join('|'))}`);
    for (const p of Object.values(f.query?.pages || {})) {
      const u = p.imageinfo?.[0]?.thumburl || '';
      if (/^https:\/\/(thumbnails|images)\.pcgamingwiki\.com\//.test(u)) thumbs.set(p.title.replace(/^File:/, '').replace(/_/g, ' '), u);
    }
  }
  return pages.map(p => ({
    pcgw: p.title, title: p.title, cover: thumbs.get(fileOf(p)) || '',
    desc: str(p.pageprops?.description || '', 600),
  }));
}
// категории Steam: 1 для нескольких игроков, 9 кооператив, 36 PvP по сети, 38 кооператив по сети,
// 39 кооператив на одном экране, 48 кооператив по локальной сети, 49 PvP
const COOP_CATS = [9, 38, 39, 48], ONLINE_CATS = [36, 38];
async function steamGame(appid) {
  const d = (await steamJSON(`${STEAM}/appdetails?appids=${appid}&l=russian&cc=RU`))[appid];
  if (!d?.success || !d.data) return null;
  const x = d.data, cats = (x.categories || []).map(c => c.id);
  return {
    appid, title: str(x.name, 160) || 'Без названия',
    cover: /^https:\/\//.test(x.header_image || '') ? str(x.header_image, 500) : '',
    url: `https://store.steampowered.com/app/${appid}/`,
    desc: str(x.short_description, 600),
    genres: (x.genres || []).slice(0, 3).map(g => str(g.description, 30)),
    free: Boolean(x.is_free), price: x.is_free ? '' : str(x.price_overview?.final_formatted || '', 20),
    coop: cats.some(c => COOP_CATS.includes(c)), online: cats.some(c => ONLINE_CATS.includes(c)),
    multi: cats.some(c => [1, 49, ...COOP_CATS, ...ONLINE_CATS].includes(c)),
  };
}
// Живые данные игры из Steam, без ключа: вертикальная обложка 600×900 (есть не у всех — проверяем),
// короткий трейлер и отзывы (apphoverpublic: процент по всем языкам), онлайн прямо сейчас.
// Онлайн обновляется раз в 30 минут, остальное — раз в сутки (gameRefresh ниже).
const LIVE_MS = 30 * 60e3, META_MS = 24 * 3600e3;
async function steamMeta(g) {
  const poster = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.appid}/library_600x900.jpg`;
  const ok = await fetch(poster, { method: 'HEAD', signal: AbortSignal.timeout(8000) }).then(r => r.ok).catch(() => null);
  if (ok !== null) g.poster = ok ? poster : '';
  const h = await steamJSON(`https://store.steampowered.com/apphoverpublic/${g.appid}?json=1`).catch(() => null);
  if (h) {
    const rs = h.ReviewSummary;
    g.reviews = rs?.cReviews ? { pct: Math.round(rs.cRecommendationsPositive / rs.cReviews * 100), total: rs.cReviews } : null;
    // в hover — webm; mp4 лежит рядом и играет и в Safari
    const t = String(h.strMicroTrailerURL || '');
    g.trailer = /^https:\/\/video\.[a-z]+\.steamstatic\.com\//.test(t) ? t.replace(/\.webm(\?|$)/, '.mp4$1') : '';
  }
  g.metaAt = Date.now();
}
async function steamLive(g) {
  const d = await steamJSON(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${g.appid}`).catch(() => null);
  if (d?.response?.result === 1) g.live = d.response.player_count;
  g.liveAt = Date.now();
}
// Сколько человек могут играть вместе: Steam этого не говорит, а у PCGamingWiki есть таблица сетевой игры (по сети, потом
// по локальной, потом за одним экраном). Страницу игры из Steam ищем по названию и сверяем номер: короткий путь api/appid.php
// закрыт проверкой на робота, обычный API открыт. 0 — неизвестно, такая игра подходит любому составу
const PLAYERS_MS = 30 * 24 * 3600e3;
async function pcgwPlayers(g) {
  const wiki = g.url?.match(/pcgamingwiki\.com\/wiki\/(.+)/)?.[1];
  if (!g.appid && !wiki) return 0;
  const title = (wiki ? decodeURIComponent(wiki).replace(/_/g, ' ') : g.title.replace(/[®™©]/g, '').replace(/’/g, "'")).replace(/\|/g, ' ').trim();
  const field = (t, k) => (t.match(new RegExp(`^\\|\\s*${k}\\s*=(.*)$`, 'mi'))?.[1] || '').replace(/<!--.*?-->|<ref[^>]*\/>|<ref.*?<\/ref>/g, '').match(/\d+/g) || [];
  const find = async q => Object.values((await pcgwJSON(`${PCGW}&prop=revisions&rvprop=content&rvslots=main&redirects=1${q}`)).query?.pages || {})
    .map(p => p.revisions?.[0]?.slots?.main?.['*'] || '')
    .find(t => t && (wiki || [...field(t, 'steam appid'), ...field(t, 'steam appid side')].includes(String(g.appid))));
  const t = await find(`&titles=${encodeURIComponent(title)}`) || (!wiki && await find(`&generator=search&gsrnamespace=0&gsrlimit=5&gsrsearch=${encodeURIComponent(title)}`)) || '';
  for (const k of ['online', 'lan', 'local']) { const n = Math.max(0, ...field(t, `${k} play players`).map(Number)); if (n) return n; }
  return 0;
}
async function enrichGame(g, now = Date.now()) {
  let changed = false;
  if (g.appid && (!g.metaAt || now - g.metaAt > META_MS)) { await steamMeta(g); changed = true; }
  if (g.appid && (!g.liveAt || now - g.liveAt > LIVE_MS)) { await steamLive(g); changed = true; }
  if (!g.playersAt || now - g.playersAt > PLAYERS_MS) {
    try { g.maxPlayers = await pcgwPlayers(g); g.playersAt = now; } catch { g.playersAt = now - PLAYERS_MS + 3600e3; } // вики не ответила — спросим через час
    changed = true;
  }
  return changed;
}
// по комнатам по очереди и по одной игре за раз: магазин Steam не любит пачки запросов
let gameRefreshing = false;
async function gameRefresh() {
  if (gameRefreshing) return;
  gameRefreshing = true;
  try {
    for (const r of Object.values(rooms)) {
      let changed = false;
      for (const g of r.games || []) if (await enrichGame(g)) changed = true;
      if (changed && rooms[r.id]) pushState(r);
    }
  } finally { gameRefreshing = false; }
}
setTimeout(gameRefresh, 10e3);
setInterval(gameRefresh, 5 * 60e3);
// Состав: кто играет сегодня. Все, кто на сайте в этой комнате, плюс кого включили руками, минус кого выключили; ручное живёт 8 часов.
// people — все, кто связан со списком игр, самые частые первыми
const PARTY_MS = 8 * 3600e3, GONE_MS = 8000, TONIGHT_MS = 12 * 3600e3;
function gameParty(r) {
  const by = new Map(), now = Date.now();
  const add = (p, n) => {
    if (!p.id) return;
    const x = by.get(p.id) || { id: p.id, name: '', avatar: '', n: 0 };
    x.name = p.name || x.name; x.avatar = p.avatar || x.avatar; x.n += n;
    by.set(p.id, x);
  };
  for (const g of r.games || []) { add({ id: g.addedById, name: g.addedBy }, 1); g.wants.forEach(p => add(p, 1)); g.skips.forEach(p => add(p, 1)); }
  for (const h of r.gameHistory || []) (h.pids || []).forEach(p => add(p, 3));
  const online = new Set();
  for (const c of clients.get(r.id) || []) { online.add(c.pid); add({ id: c.pid, name: c.name, avatar: c.avatar }, 0); } // имя и лицо сейчас — самые свежие
  for (const [pid, at] of runtime(r).gone || []) if (now - at < GONE_MS) online.add(pid);
  const { on = [], off = [] } = now - (r.party?.at || 0) < PARTY_MS ? r.party : {};
  const people = [...by.values()].sort((a, b) => b.n - a.n).map(({ id, name, avatar }) => ({ id, name, avatar }));
  return { people, in: people.map(p => p.id).filter(pid => (online.has(pid) || on.includes(pid)) && !off.includes(pid)) };
}
// подходит ли игра составу; то же правило раскладывает её по группам на странице (games.js fitOf)
const gameWants = (g, party) => g.wants.filter(p => party.includes(p.id)).length;
const gameFits = (g, party) => !g.off && !g.skips.some(p => party.includes(p.id)) && !(g.maxPlayers || g.players ? party.length > (g.maxPlayers || g.players) : false);
// из чего выбирать: что хочет состав, самое желанное первым; таких меньше двух — добираем из неотвеченных.
// Во что сегодня уже играли, второй раз не предлагаем, пока есть из чего выбрать
function gamePool(r, party) {
  const today = new Set((r.gameHistory || []).filter(h => Date.now() - h.at < TONIGHT_MS).map(h => h.gid));
  const all = (r.games || []).filter(g => gameFits(g, party)), fresh = all.filter(g => !today.has(g.id));
  const list = (fresh.length > 1 ? fresh : all).map(g => ({ g, n: gameWants(g, party), x: crypto.randomInt(1e9) })).sort((a, b) => b.n - a.n || a.x - b.x);
  const liked = list.filter(x => x.n);
  return (liked.length > 1 ? liked : list).slice(0, 12).map(x => x.g);
}
// вечер в память: во что играли и кто
function playGame(r, g, by, pids) {
  const { people } = gameParty(r);
  r.gameHistory = [{ gid: g.id, title: g.title, by, at: Date.now(), pids: people.filter(p => pids.includes(p.id)) }, ...(r.gameHistory || [])].slice(0, 60);
}
const gameWeight = (g, party) => 1 + VOTE_BONUS * Math.min(VOTE_CAP, gameWants(g, party));
// Серия выбывания для игр — как у фильмов (startSpin/finishSpin): победитель выбран заранее по «Хочу»,
// сектор на колесе — шанс вылететь, вылетают остальные. Без заставок и глав: страница игр их не показывает.
function gameStep(r) {
  const S = r.gameSeries;
  if (!S || !rooms[r.id]) return;
  const left = S.ids.map(gid => r.games.find(g => g.id === gid)).filter(g => g && !S.out.includes(g.id));
  if (left.length < 2) return gameWin(r, left[0]);
  const W = new Map(left.map(g => [g.id, gameWeight(g, S.party)]));
  // победителя удалили посреди серии — выбираем заново из оставшихся
  if (!left.some(g => g.id === S.winner)) S.winner = pickWeighted(left, W).id;
  const E = elimWeights(r, left, W);
  const out = pickWeighted(left.filter(g => g.id !== S.winner), E);
  const pace = elimPace(left.length);
  const edge = 0.04 + (crypto.randomInt(0, 1000) / 1000) * 0.08;
  r.gameSpin = {
    sid: id(6), by: S.by, startedAt: Date.now(), duration: pace.duration, turns: pace.turns, stage: pace.stage,
    snapshot: left.map(g => ({ id: g.id, weight: Math.round(E.get(g.id) * 1000) / 1000 })),
    filmId: out.id, // имя поля — как у прокрута фильмов: по нему wheel.js считает конечный угол
    offset: pace.stage === 'final' ? (crypto.randomInt(0, 2) ? edge : 1 - edge) : 0.12 + (crypto.randomInt(0, 1000) / 1000) * 0.76,
    left: left.length, total: S.ids.length,
  };
  pushState(r);
  const sid = r.gameSpin.sid;
  setTimeout(() => {
    if (r.gameSpin?.sid !== sid) return;
    r.gameAngle = endAngle(r.gameSpin);
    r.gameSpin = null;
    S.out.push(out.id);
    broadcast(r.id, { type: 'gameOut', game: out, left: left.length - 1 });
    if (left.length - 1 < 2) return gameWin(r, left.find(g => g.id !== out.id));
    pushState(r);
    setTimeout(() => gameStep(r), pace.pause * 1000 || 1000);
  }, pace.duration * 1000 + 150);
}
function gameWin(r, g) {
  const { by = '', party = [] } = r.gameSeries || {};
  r.gameSeries = null;
  if (g) {
    earn(g.addedById, COIN.gameWin, 'Победила ваша игра');
    playGame(r, g, by, party);
    broadcast(r.id, { type: 'gameResult', game: g, by });
  }
  pushState(r);
}

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // без "api"
  const m = req.method;

  const me = auth.user(req);
  if (parts[0] === 'me') return json(res, 200, { user: me, discord: auth.enabled });

  if (parts[0] === 'config') return json(res, 200, { provider: PROVIDERS.includes(PROVIDER) ? PROVIDER : 'none', providers: PROVIDERS, news: newsId });

  if (parts[0] === 'profile' && m === 'POST') {
    const b = await readBody(req);
    const pid = personKey(me, b);
    if (!pid) return json(res, 400, { error: 'Не понятно, чей профиль' });
    // победная музыка: новый трек проверяем, как музыку в комнате (есть ли видео, можно ли встраивать)
    let winTrack = null;
    const wv = String(b.winTrack?.vid || '');
    if (/^[\w-]{11}$/.test(wv)) {
      const old = profiles[pid]?.winTrack;
      if (old?.vid === wv) winTrack = old;
      else {
        const t = await fetchTrack(wv);
        if (t.error) return json(res, 400, { error: `Победная музыка: ${t.error}` });
        winTrack = { vid: t.vid, title: t.title, author: t.author };
      }
    }
    profiles[pid] = { ...paidOnly(pid, cleanProfile(b)), winTrack, at: Date.now() };
    saveProfiles();
    for (const set of clients.values()) for (const c of set) send(c.res, { type: 'profiles', profiles });
    return json(res, 200, { ok: true });
  }

  // поиск трека на YouTube для плеера и победной музыки
  if (parts[0] === 'ytsearch' && m === 'GET') {
    const q = str(url.searchParams.get('q'), 100);
    if (q.length < 2) return json(res, 200, { results: [] });
    try { return json(res, 200, { results: await ytSearch(q) }); }
    catch (e) { return json(res, 502, { error: `Поиск YouTube не ответил (${e.message}). Вставьте ссылку на трек` }); }
  }

  if (parts[0] === 'search' && m === 'GET') {
    const q = str(url.searchParams.get('q'), 100);
    if (q.length < 2) return json(res, 200, { results: [] });
    // ссылка на YouTube — это не поиск, а ролик на колесо
    if (isYoutubeLink(q)) {
      const v = await youtubeFilm(q);
      return v.error ? json(res, 400, { error: v.error }) : json(res, 200, { results: [v] });
    }
    try { return json(res, 200, { results: await searchMovies(q, str(url.searchParams.get('src'), 20)) }); }
    catch (e) { return json(res, 502, { error: `Сервис фильмов не ответил (${e.message})` }); }
  }

  if (parts[0] === 'steam' && m === 'GET') {
    const q = str(url.searchParams.get('q'), 100);
    if (q.length < 2) return json(res, 200, { results: [] });
    try { return json(res, 200, { results: await steamSearch(q) }); }
    catch (e) { return json(res, 502, { error: `Steam не ответил (${e.message}). Добавьте игру вручную` }); }
  }

  if (parts[0] === 'pcgw' && m === 'GET') {
    const q = str(url.searchParams.get('q'), 100);
    if (q.length < 2) return json(res, 200, { results: [] });
    try { return json(res, 200, { results: await pcgwSearch(q) }); }
    catch (e) { return json(res, 502, { error: `PCGamingWiki не ответил (${e.message})` }); }
  }

  if (parts[0] !== 'rooms') return json(res, 404, { error: 'Нет такого метода' });

  if (parts.length === 1 && m === 'POST') {
    const b = await readBody(req);
    const r = { id: id(8), name: str(b.name, 60) || 'Киновечер', owner: personKey(me, b), createdAt: Date.now(), films: [], history: [], eliminated: [], angle: 0, webhook: '', spin: null, plan: null };
    rooms[r.id] = r; save();
    return json(res, 201, { id: r.id });
  }

  const r = Object.hasOwn(rooms, parts[1] ?? '') && rooms[parts[1]]; // не __proto__ и прочее чужое
  if (!r) return json(res, 404, { error: 'Комната не найдена' });
  const sub = parts[2];

  if (!sub && m === 'GET') { queueEnrich(r); return json(res, 200, publicState(r)); }

  if (sub === 'events' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const c = me
      ? { res, name: me.name, avatar: me.avatar, cid: 'd' + me.id, pid: 'd' + me.id }
      : { res, name: str(url.searchParams.get('name'), 32) || 'Гость', avatar: '', cid: str(url.searchParams.get('cid'), 32) || id(6) };
    if (!c.pid) c.pid = 'g' + c.cid;
    if (!clients.has(r.id)) clients.set(r.id, new Set());
    clients.get(r.id).add(c);
    wallet(c.pid);
    queueEnrich(r);
    send(res, { type: 'state', state: publicState(r), now: Date.now() });
    presence(r.id);
    req.on('close', () => {
      clients.get(r.id)?.delete(c);
      // перешёл из комнаты к играм или обновил страницу: из состава игр выходит, только если не вернулся
      (runtime(r).gone ||= new Map()).set(c.pid, Date.now());
      presence(r.id);
      setTimeout(() => { if (rooms[r.id] === r) presence(r.id); }, GONE_MS + 100);
    });
    return;
  }

  const b = m === 'GET' || m === 'DELETE' ? { cid: url.searchParams.get('cid') || '' } : await readBody(req);
  const who = me?.name || str(b.by, 32) || 'Гость';
  b.by = who;

  if (!sub && m === 'PATCH') {
    if (b.addLock !== undefined) {
      if (!isOwner(r, me, b)) return json(res, 403, { error: 'Закрыть добавление может только создатель комнаты' });
      r.addLock = Boolean(b.addLock);
    }
    if (b.spinLock !== undefined) {
      if (!isOwner(r, me, b)) return json(res, 403, { error: 'Закрыть прокруты может только создатель комнаты' });
      r.spinLock = Boolean(b.spinLock);
    }
    if (b.karaoke !== undefined) {
      if (!PARTY) return json(res, 403, { error: 'Караоке пока выключено' });
      if (r.spin) return json(res, 409, { error: 'Дождитесь конца прокрута' });
      r.karaoke = Boolean(b.karaoke);
      if (r.karaoke && r.music) loadLyrics(r);
    }
    if (b.fair !== undefined) {
      if (r.spin) return json(res, 409, { error: 'Это можно менять, когда колесо стоит' });
      r.fair = Boolean(b.fair);
      r.plan = null;
    }
    if (b.filters !== undefined) {
      if (r.spin) return json(res, 409, { error: 'Фильтры можно менять, когда колесо стоит' });
      r.filters = cleanFilters(b.filters);
      // набор фильмов изменился, серия на выбывание начинается заново
      r.eliminated = []; r.plan = null; unlockBets(r);
      const rt = runtime(r);
      rt.series = false; clearTimeout(rt.next); rt.next = null;
    }
    if (b.provider !== undefined) {
      const src = str(b.provider, 20);
      if (!PROVIDERS.includes(src)) return json(res, 400, { error: 'Такого источника на сервере нет' });
      r.provider = src;
    }
    if (b.name !== undefined) r.name = str(b.name, 60) || r.name;
    // музыка старта: true — своя или обычная, false — выключить, ссылка — другой трек
    if (b.startTrack !== undefined) {
      if (typeof b.startTrack === 'string') {
        const t = await fetchTrack(b.startTrack);
        if (t.error) return json(res, 400, { error: t.error });
        r.startTrack = t;
      } else if (b.startTrack) delete r.startTrack; else { r.startTrack = null; endStart(r); }
    }
    if (b.webhook !== undefined) {
      const w = str(b.webhook, 300);
      if (w && !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(w)) return json(res, 400, { error: 'Это не похоже на вебхук Discord' });
      r.webhook = w;
    }
    pushState(r); return json(res, 200, { ok: true });
  }

  if (!sub && m === 'DELETE') {
    if (ownerKey(r) && !isOwner(r, me, b)) return json(res, 403, { error: 'Удалить комнату может только тот, кто её создал' });
    const rt = runtime(r);
    clearTimeout(rt.finish); clearTimeout(rt.next); clearTimeout(rt.musicT); clearTimeout(rt.filmEnd);
    runtimes.delete(r.id);
    delete rooms[r.id];
    save();
    broadcast(r.id, { type: 'deleted' });
    for (const c of clients.get(r.id) || []) c.res.end();
    clients.delete(r.id);
    return json(res, 200, { ok: true });
  }

  // Отменяет отсчёт перед прокрутом или останавливает серию после текущего прокрута.
  if (sub === 'stop' && m === 'POST') {
    if (r.spinLock && !isOwner(r, me, b)) return json(res, 403, { error: 'Крутить сейчас может только создатель комнаты' });
    const rt = runtime(r);
    rt.series = false;
    clearTimeout(rt.next); rt.next = null;
    if (r.spin && Date.now() < r.spin.startedAt) {
      clearTimeout(rt.finish); rt.finish = null;
      r.spin = null;
      if (!r.eliminated.length) unlockBets(r);
      broadcast(r.id, { type: 'cancel', by: who });
    }
    if (!r.spin) endStart(r);
    pushState(r); return json(res, 200, { ok: true });
  }

  if (sub === 'claim' && m === 'POST') {
    if (ownerKey(r)) return json(res, 409, { error: 'У комнаты уже есть создатель' });
    const pid = personKey(me, b);
    if (!pid) return json(res, 400, { error: 'Не понятно, кто вы' });
    r.owner = pid;
    pushState(r); return json(res, 200, { ok: true });
  }

  // ---- общая музыка из YouTube: у всех один трек и одна позиция, общая очередь ----
  // startedAt — момент, когда трек был на нуле; pausedAt — позиция в секундах, если на паузе.
  // чат комнаты: сообщения пролетают по сцене, последние 50 хранятся
  if (sub === 'chat' && m === 'POST') {
    const text = str(b.text, 200).replace(/\s+/g, ' ');
    if (!text) return json(res, 400, { error: 'Пустое сообщение' });
    const pid = personKey(me, b) || 'anon';
    const rt = runtime(r);
    rt.chatRx ||= new Map();
    const now = Date.now();
    const recent = (rt.chatRx.get(pid) || []).filter(t => now - t < 5000);
    if (recent.length >= 5) return json(res, 429, { error: 'Не так быстро' });
    recent.push(now); rt.chatRx.set(pid, recent);
    const msg = { id: id(6), pid, name: who, avatar: me?.avatar || '', text, at: now };
    const st = monthStats(r);
    bump(st.chat, pid); st.names[pid] = who;
    r.chat ||= [];
    r.chat.push(msg);
    r.chat = r.chat.slice(-50);
    save();
    broadcast(r.id, { type: 'chat', msg });
    return json(res, 200, { ok: true });
  }

  // «Угадай мелодию»
  if (sub === 'quiz' && m === 'POST') {
    const action = parts[3];
    if (action === 'start') {
      if (!PARTY) return json(res, 403, { error: 'Игра пока выключена' });
      if (r.spin) return json(res, 409, { error: 'Дождитесь конца прокрута' });
      if (r.quiz && r.quiz.state !== 'final') return json(res, 409, { error: 'Игра уже идёт' });
      const err = startQuiz(r, b, who);
      return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
    }
    const z = r.quiz;
    if (!z) return json(res, 409, { error: 'Игра не идёт' });
    if (action === 'stop') {
      quizClear(r);
      r.quiz = null;
      if (r.music?.quiz) r.music = null;
      pushState(r); return json(res, 200, { ok: true });
    }
    if (action === 'skip') {
      if (z.state === 'playing') quizReveal(r, z.qid, z.round.n);
      else if (z.state === 'reveal') quizNext(r);
      return json(res, 200, { ok: true });
    }
    if (action === 'guess') {
      if (z.state !== 'playing') return json(res, 200, { ok: true, late: true });
      const rd = z.round;
      const pid = personKey(me, b) || 'anon';
      if (rd.guessed.some(g => g.pid === pid)) return json(res, 200, { ok: true, already: true });
      rd.tries[pid] = (rd.tries[pid] || 0) + 1;
      if (rd.tries[pid] > 25) return json(res, 429, { error: 'Слишком много попыток' });
      const text = str(b.text, 80);
      const score = quizScore(text, rd.answer);
      if (score >= 0.78) {
        const pts = [3, 2][rd.guessed.length] || 1;
        rd.guessed.push({ pid, name: who, pts });
        z.scores[pid] ||= { name: who, pts: 0 };
        z.scores[pid].pts += pts;
        z.scores[pid].name = who;
        broadcast(r.id, { type: 'quiz-guess', ok: true, pid, name: who, pts });
        // угадали все, кто в комнате, — раунд заканчиваем раньше
        const present = new Set([...(clients.get(r.id) || [])].map(c => c.pid));
        if (present.size && [...present].every(p => rd.guessed.some(g => g.pid === p))) {
          const qid = z.qid, n = rd.n;
          setTimeout(() => quizReveal(r, qid, n), 900);
        }
        pushState(r);
        return json(res, 200, { ok: true, correct: true, pts });
      }
      // неверная версия пролетает по сцене как сообщение
      broadcast(r.id, { type: 'chat', msg: { id: id(6), pid, name: who, text, at: Date.now(), guess: true, close: score >= 0.55 } });
      return json(res, 200, { ok: true, correct: false, close: score >= 0.55 });
    }
  }

  // броски: помидор, яйцо, торт, роза — летят в точку на сцене у всех.
  // В караоке попадание в видео засчитывается певцу текущего выступления.
  if (sub === 'throw' && m === 'POST') {
    const item = str(b.item, 10);
    if (!['tomato', 'egg', 'pie', 'rose'].includes(item)) return json(res, 400, { error: 'Этим не бросить' });
    const x = Math.min(1, Math.max(0, num(b.x, 0.5))), y = Math.min(1, Math.max(0, num(b.y, 0.5)));
    const pid = personKey(me, b) || 'anon';
    const rt = runtime(r);
    rt.throwRx ||= new Map();
    const now = Date.now();
    const recent = (rt.throwRx.get(pid) || []).filter(t => now - t < 3000);
    if (recent.length >= 5) return json(res, 429, { error: 'Перезаряжаемся' });
    recent.push(now); rt.throwRx.set(pid, recent);
    let scored = false;
    if (b.onStage && r.karaoke && r.music?.perfId) {
      const perf = (r.perfs || []).find(p => p.perfId === r.music.perfId);
      if (perf && !(perf.singerPid && perf.singerPid === pid)) {
        perf.items ||= {};
        perf.items[item] = (perf.items[item] || 0) + 1;
        scored = true;
      }
    }
    broadcast(r.id, { type: 'throw', item, x, y, pid, name: who, seed: crypto.randomInt(0, 1e6) });
    if (scored) pushState(r);
    return json(res, 200, { ok: true });
  }

  // реакции: летят у всех, не хранятся; у каждого лимит, считаем для бейджа
  // Kodik: что есть в базе для этого фильма (озвучки, качество, сериал ли)
  if (sub === 'kodik' && m === 'GET') {
    const f = r.films.find(x => x.id === parts[3]) || r.history.find(h => h.film.id === parts[3])?.film;
    if (!f) return json(res, 404, { error: 'Фильм не найден' });
    try { return json(res, 200, await kodikFor(f)); }
    catch (e) { return json(res, 502, { error: `Kodik не ответил (${e.message})` }); }
  }

  // RUTUBE: что нашлось по названию, человек выбирает ролик в окне
  if (sub === 'rutube' && m === 'GET') {
    const f = r.films.find(x => x.id === parts[3]) || r.history.find(h => h.film.id === parts[3])?.film;
    if (!f) return json(res, 404, { error: 'Фильм не найден' });
    try { return json(res, 200, { list: await rutubeFind(f) }); }
    catch (e) { return json(res, 502, { error: `RUTUBE не ответил (${e.message})` }); }
  }

  // «Включить всем»: у всех в комнате открывается плеер с этим фильмом; link — ролик RUTUBE или VK, который нашёл включивший
  if (sub === 'kodik' && m === 'POST') {
    const f = r.films.find(x => x.id === parts[3]) || r.history.find(h => h.film.id === parts[3])?.film;
    if (!f) return json(res, 404, { error: 'Фильм не найден' });
    const link = str(b.link, 300);
    if (link && !/^https:\/\/(rutube\.ru|vkvideo\.ru)\/[\w\-./?=&%]+$/.test(link)) return json(res, 400, { error: 'Эту ссылку не открыть' });
    broadcast(r.id, { type: 'watch', filmId: f.id, title: f.title, by: who, pid: personKey(me, b), link: link || undefined });
    return json(res, 200, { ok: true });
  }

  if (sub === 'react' && m === 'POST') {
    const kind = str(b.kind, 12);
    if (!REACTIONS.includes(kind)) return json(res, 400, { error: 'Нет такой реакции' });
    const pid = personKey(me, b) || 'anon';
    const rt = runtime(r);
    rt.rx ||= new Map();
    const now = Date.now();
    const recent = (rt.rx.get(pid) || []).filter(t => now - t < 2500);
    if (recent.length >= 10) return json(res, 429, { error: 'Слишком часто' });
    recent.push(now);
    rt.rx.set(pid, recent);
    r.reacts ||= {};
    r.reacts[pid] = (r.reacts[pid] || 0) + 1;
    const st = monthStats(r);
    bump(st.reacts[pid] ||= {}, kind); st.names[pid] = who;
    save();
    broadcast(r.id, { type: 'react', kind, name: who, pid });
    return json(res, 200, { ok: true });
  }

  // оценка выступления в караоке, себя оценить нельзя
  if (sub === 'karaoke' && parts[3] === 'rate' && m === 'POST') {
    const perf = (r.perfs || []).find(p => p.perfId === str(b.perfId, 12));
    if (!perf) return json(res, 404, { error: 'Выступление не найдено' });
    const pid = personKey(me, b);
    if (!pid) return json(res, 400, { error: 'Не понятно, кто оценивает' });
    if (perf.singerPid && perf.singerPid === pid) return json(res, 400, { error: 'Себя оценивают остальные' });
    const score = Math.round(num(b.score, 0));
    if (score >= 1 && score <= 10) perf.ratings[pid] = { score, name: who };
    else delete perf.ratings[pid];
    pushState(r); return json(res, 200, { ok: true });
  }

  if (sub === 'music' && m === 'POST') {
    const action = parts[3];
    r.queue ||= [];
    if (r.quiz && r.music?.quiz && ['next', 'restart', 'toggle'].includes(action)) return json(res, 409, { error: 'Идёт «Угадай мелодию»' });
    if (!action) {
      if (b.now && r.quiz && r.music?.quiz) return json(res, 409, { error: 'Идёт «Угадай мелодию»' });
      const t = await fetchTrack(b.url);
      if (t.error) return json(res, 400, { error: t.error });
      if (t.vid === CROW_VID) broadcast(r.id, { type: 'react', kind: 'crow', name: who, pid: personKey(me, b) });
      // кто поёт (для караоке): по умолчанию тот, кто добавил
      const singer = str(b.singer, 32);
      const track = { ...t, by: who, singer: singer || who, singerPid: !singer || singer === who ? personKey(me, b) : '' };
      if (!r.music || r.music.auto === 'start' || b.now) playTrack(r, track); // музыка старта уступает любому треку
      else {
        if (r.queue.length >= 50) return json(res, 400, { error: 'В очереди уже 50 треков' });
        r.queue.push({ ...track, qid: id(6) });
      }
      pushState(r); return json(res, 200, { ok: true, queued: Boolean(r.music && r.music.vid !== track.vid) && !b.now });
    }
    if (action === 'remove') { r.queue = r.queue.filter(q => q.qid !== str(b.qid, 12)); pushState(r); return json(res, 200, { ok: true }); }
    if (action === 'up') {
      const i = r.queue.findIndex(q => q.qid === str(b.qid, 12));
      if (i > 0) r.queue.unshift(...r.queue.splice(i, 1));
      pushState(r); return json(res, 200, { ok: true });
    }
    // ручной поиск текста, если подобрался не тот
    if (action === 'lyrics' && parts[4] === 'search') {
      const q = str(b.q, 120);
      if (q.length < 2) return json(res, 200, { results: [] });
      try {
        const list = await lrcSearch(q);
        return json(res, 200, { results: list.slice(0, 8).map(x => ({ id: x.id, track: x.trackName, artist: x.artistName, duration: Math.round(x.duration || 0), synced: Boolean(x.syncedLyrics) })) });
      } catch (e) { return json(res, 502, { error: 'База текстов не ответила' }); }
    }
    if (action === 'hits' && parts[4] === 'remove') {
      if (!isOwner(r, me, b)) return json(res, 403, { error: 'Убирать из хитов может создатель комнаты' });
      r.hits = (r.hits || []).filter(h => h.vid !== str(b.vid, 11));
      pushState(r); return json(res, 200, { ok: true });
    }
    // перезапуск: текущий трек с начала, а если музыка уже остановилась — последний трек ещё раз
    if (action === 'restart') {
      if (r.music) {
        r.music.startedAt = Date.now();
        if (r.music.pausedAt != null) r.music.pausedAt = 0;
        r.music.by = who;
        scheduleMusic(r);
      } else if (r.lastTrack) {
        playTrack(r, { ...r.lastTrack, by: who });
      } else return json(res, 409, { error: 'Нечего перезапускать' });
      pushState(r); return json(res, 200, { ok: true });
    }
    if (!r.music) return json(res, 409, { error: 'Музыка не играет' });
    if (action === 'lyrics' && parts[4] === 'set') {
      try {
        const x = await getJson(`https://lrclib.net/api/get/${Number(b.id) || 0}`, LRC_UA);
        r.music.lyrics = toLyrics(x);
      } catch (e) { return json(res, 502, { error: 'Не удалось загрузить текст' }); }
      pushState(r); return json(res, 200, { ok: true });
    }
    if (action === 'lyrics' && parts[4] === 'offset') {
      if (r.music.lyrics?.synced) r.music.lyrics.offset = Math.max(-60, Math.min(60, Math.round(((r.music.lyrics.offset || 0) + num(b.delta, 0)) * 10) / 10));
      pushState(r); return json(res, 200, { ok: true });
    }
    if (action === 'next') { advanceMusic(r); return json(res, 200, { ok: true }); }
    if (r.music.quiz && r.quiz) {
      if (action === 'failed' && r.music.vid === str(b.vid, 11) && r.quiz.state === 'playing') quizReveal(r, r.quiz.qid, r.quiz.round.n, 'Этот трек не играет на сайте, раунд пропущен');
      if (['ended', 'failed', 'duration'].includes(action)) return json(res, 200, { ok: true });
      if (['next', 'restart', 'toggle'].includes(action)) return json(res, 409, { error: 'Идёт «Угадай мелодию»' });
    }
    if (action === 'ended' || action === 'failed') {
      const vid = str(b.vid, 11);
      const same = () => r.music?.vid === vid && r.music.pausedAt == null;
      if (action === 'ended') {
        if (same() && Date.now() - r.music.startedAt > 5000) advanceMusic(r);
        return json(res, 200, { ok: true });
      }
      if (!same()) return json(res, 200, { ok: true, skipped: false });
      // Плеер не смог у этого человека. Трек сбиваем у всех, только если не играет и у других (двое и больше
      // или он здесь один) либо YouTube подтвердил, что видео недоступно. Иначе это беда его сети или страны
      const rt = runtime(r), key = `${r.music.vid}:${r.music.startedAt}`;
      if (rt.failKey !== key) { rt.failKey = key; rt.fails = new Set(); }
      rt.fails.add(personKey(me, b) || 'anon');
      const here = new Set([...(clients.get(r.id) || [])].map(c => c.cid)).size;
      const broken = rt.fails.size >= Math.min(2, Math.max(1, here)) || Boolean((await fetchTrack(vid)).error);
      if (!broken || !same()) return json(res, 200, { ok: true, skipped: false });
      broadcast(r.id, { type: 'music-skip', title: r.music.title });
      advanceMusic(r);
      return json(res, 200, { ok: true, skipped: true });
    }
    if (action === 'duration') {
      // длительность знает только плеер: первый, кто загрузил трек, сообщает её серверу
      const d = num(b.duration, 0);
      if (r.music.vid === str(b.vid, 11) && !r.music.duration && d > 1 && d < 6 * 3600) {
        r.music.duration = d;
        scheduleMusic(r);
        if (r.karaoke && r.music.lyrics?.auto && !r.music.lyrics.withDuration) { r.music.lyrics = null; loadLyrics(r); }
        save();
      }
      return json(res, 200, { ok: true });
    }
    if (action === 'toggle') {
      if (r.music.pausedAt != null) { r.music.startedAt = Date.now() - r.music.pausedAt * 1000; r.music.pausedAt = null; }
      else r.music.pausedAt = Math.max(0, (Date.now() - r.music.startedAt) / 1000);
      r.music.by = who;
      scheduleMusic(r);
      pushState(r); return json(res, 200, { ok: true });
    }
    if (action === 'stop') {
      r.music = null; r.queue = [];
      clearTimeout(runtime(r).musicT);
      pushState(r); return json(res, 200, { ok: true });
    }
  }

  // создатель убирает фильм из выпавших: он возвращается на колесо
  if (sub === 'history' && parts[3] && m === 'DELETE') {
    if (!isOwner(r, me, b)) return json(res, 403, { error: 'Убирать фильмы из истории может только создатель комнаты' });
    const h = r.history.find(x => x.hid === parts[3]);
    if (!h) return json(res, 404, { error: 'Этого фильма нет в истории' });
    r.history = r.history.filter(x => x !== h);
    if (h.src) {
      // бонус автора теперь задаёт его предыдущий выпавший фильм
      const a = personOf(h.film);
      r.mods ||= {};
      delete r.mods[a];
      const prev = r.history.find(x => personOf(x.film) === a);
      if (prev) {
        prev.src = true;
        const mm = modFromEntry(prev);
        if (mm && mm.factor !== 1) r.mods[a] = mm;
      }
    }
    pushState(r); return json(res, 200, { ok: true });
  }

  // создатель снимает все оценки фильма: его оценивают заново, бонус автора считается по новым оценкам
  if (sub === 'rate' && parts[3] === 'clear' && m === 'POST') {
    if (!isOwner(r, me, b)) return json(res, 403, { error: 'Снять оценки может только создатель комнаты' });
    const h = r.history.find(x => x.hid === str(b.hid, 16));
    if (!h) return json(res, 404, { error: 'Этого фильма нет в истории' });
    h.ratings = {};
    if (h.src) { r.mods ||= {}; delete r.mods[personOf(h.film)]; }
    pushState(r); return json(res, 200, { ok: true });
  }

  // оценка фильма после просмотра: свою оценку можно поменять в течение минуты
  if (sub === 'rate' && m === 'POST') {
    const h = r.history.find(x => x.hid === str(b.hid, 16));
    if (!h) return json(res, 404, { error: 'Этого фильма нет в истории' });
    const pid = personKey(me, b);
    if (!pid) return json(res, 400, { error: 'Не понятно, кто оценивает' });
    if (pid === personOf(h.film)) return json(res, 400, { error: 'Свой фильм оценивают остальные' });
    if ((r.noRate || []).includes(pid) && !isOwner(r, me, b)) return json(res, 403, { error: 'Создатель комнаты запретил вам оценивать фильмы' });
    const score = Math.round(num(b.score, 0));
    h.ratings ||= {};
    const old = h.ratings[pid];
    if (old && Date.now() - (old.at || 0) > RATE_EDIT_MS) return json(res, 403, { error: 'Оценку можно менять только в первую минуту' });
    if (score >= 1 && score <= 10) h.ratings[pid] = { score, name: who, avatar: me?.avatar || '', at: old?.at || Date.now() };
    else delete h.ratings[pid];
    // монеты: за первую оценку фильма; автору — один раз, когда хотя бы двое остальных дали в среднем 8+
    if (!old && h.ratings[pid] && !(h.coinRaters ||= []).includes(pid)) { h.coinRaters.push(pid); earn(pid, COIN.rated, 'Вы оценили фильм'); }
    const others = Object.entries(h.ratings).filter(([p]) => p !== personOf(h.film)).map(([, v]) => v.score);
    if (!h.coinGood && others.length >= 2 && others.reduce((a, x) => a + x, 0) / others.length >= 8) {
      h.coinGood = true; earn(personOf(h.film), COIN.goodFilm, 'Ваш фильм оценили на 8+');
    }
    // оценка последнего выпавшего фильма автора обновляет его бонус
    if (h.src) {
      const a = personOf(h.film);
      const mm = modFromEntry(h);
      r.mods ||= {};
      if (mm && mm.factor !== 1) r.mods[a] = mm; else delete r.mods[a];
    }
    pushState(r); return json(res, 200, { ok: true });
  }

  // создатель управляет человеком: отключить из колеса (сегодня его нет), запретить добавлять фильмы или оценивать, снять его оценки
  if (sub === 'person' && m === 'POST') {
    if (!isOwner(r, me, b)) return json(res, 403, { error: 'Это может только создатель комнаты' });
    const pid = str(b.pid, 64);
    if (!pid) return json(res, 400, { error: 'Не понятно, о ком речь' });
    const setIn = (key, on) => { r[key] = (r[key] || []).filter(x => x !== pid); if (on) r[key].push(pid); };
    if (b.off !== undefined) {
      // набор фильмов на колесе меняется: как с добавлением, посреди прокрута и выбывания нельзя
      if (r.spin) return json(res, 409, { error: 'Дождитесь конца прокрута' });
      if (r.eliminated.length || runtime(r).series) return json(res, 409, { error: 'Идёт выбывание: включать и отключать людей можно после него или после «Вернуть выбывших»' });
      setIn('off', Boolean(b.off));
      r.plan = null;
    }
    if (b.noAdd !== undefined) setIn('noAdd', Boolean(b.noAdd));
    if (b.noRate !== undefined) setIn('noRate', Boolean(b.noRate));
    // снять все оценки человека (например, троллит): бонусы авторов, где он оценивал, считаются заново
    if (b.clearRatings) {
      r.mods ||= {};
      for (const h of r.history) {
        if (!h.ratings?.[pid]) continue;
        delete h.ratings[pid];
        if (!h.src) continue;
        const a = personOf(h.film), mm = modFromEntry(h);
        if (mm && mm.factor !== 1) r.mods[a] = mm; else delete r.mods[a];
      }
    }
    pushState(r); return json(res, 200, { ok: true });
  }

  if (r.spin && sub !== 'spin' && sub !== 'race') return json(res, 409, { error: 'Колесо крутится, подождите' });

  // создатель просит дотянуть постеры, которых нет: в фоне поиск находит не всё
  if (sub === 'posters' && m === 'POST') {
    if (!isOwner(r, me, b)) return json(res, 403, { error: 'Это может только создатель комнаты' });
    const liveIds = new Set(r.films.map(f => f.id));
    const list = [...r.films, ...r.history.map(h => h.film).filter(f => !liveIds.has(f.id))]
      .filter(f => !f.poster && f.source !== 'youtube').slice(0, 60);
    let found = 0;
    // по три запроса разом, чтобы не долбить сервис фильмов
    for (let i = 0; i < list.length; i += 3) {
      const got = await Promise.all(list.slice(i, i + 3).map(f => fillPoster(f).catch(() => false)));
      found += got.filter(Boolean).length;
    }
    // копии в истории берут постер у фильма в колесе
    for (const h of r.history) {
      const live = r.films.find(x => x.id === h.film.id);
      if (live?.poster && !h.film.poster) h.film.poster = live.poster;
    }
    pushState(r); return json(res, 200, { missing: list.length, found });
  }

  if (sub === 'films' && !parts[3] && m === 'POST') {
    if (r.addLock && !isOwner(r, me, b)) return json(res, 403, { error: 'Создатель комнаты закрыл добавление фильмов' });
    if ((r.noAdd || []).includes(personKey(me, b)) && !isOwner(r, me, b)) return json(res, 403, { error: 'Создатель комнаты запретил вам добавлять фильмы' });
    if (r.eliminated.length || runtime(r).series) return json(res, 409, { error: 'Идёт выбывание: добавлять фильмы можно после него или после «Вернуть выбывших»' });
    const list = Array.isArray(b.films) ? b.films : [b];
    if (list.length === 1 && isSeries(list[0])) return json(res, 400, { error: 'Сериалы в комнату добавлять нельзя' });
    const added = [], merged = [], voted = [], series = [];
    for (const raw of list.slice(0, 100)) {
      if (r.films.length >= MAX_FILMS) break;
      if (isSeries(raw)) { series.push(str(raw.title, 200)); continue; }
      const f = makeFilm(raw, who, personKey(me, b));
      const dup = r.films.find(x => (f.sourceId && x.sourceId === f.sourceId) || norm(x.title) === norm(f.title) && (x.year || '') === (f.year || ''));
      if (dup) {
        merged.push(dup.title);
        const pid = personKey(me, b);
        dup.votes ||= [];
        const used = r.films.reduce((n, x) => n + (x.votes || []).filter(v => v.id === pid).length, 0);
        if (pid && !dup.votes.some(v => v.id === pid) && used < votesFor(r, pid)) {
          dup.votes.push({ id: pid, name: who, avatar: me?.avatar || '', at: Date.now() });
          voted.push(dup.title);
        }
        continue;
      }
      r.films.push(f); added.push(f.title);
    }
    queueEnrich(r);
    pushState(r); return json(res, 200, { added, merged, voted, series });
  }

  // покупка вещи: монеты списываются, вещь остаётся навсегда
  if (sub === 'shop' && m === 'POST') {
    const pid = personKey(me, b);
    if (!coinPid(pid)) return json(res, 403, { error: 'Покупки — для тех, кто вошёл через Discord' });
    const key = str(b.item, 40), item = Object.hasOwn(SHOP, key) && SHOP[key];
    if (!item) return json(res, 404, { error: 'Такой вещи нет' });
    const w = wallet(pid);
    if ((w.owned ||= []).includes(key)) return json(res, 409, { error: 'Уже куплено' });
    if (w.bal < item.price) return json(res, 400, { error: `Не хватает монет: нужно ${item.price}` });
    w.owned.push(key);
    move(pid, -item.price, `Покупка: ${item.name}`);
    pushState(r); return json(res, 200, { ok: true });
  }

  // подарок под Новый год. Монеты кладём молча: их высыпает из коробки сама страница (modes/profile.js)
  if (sub === 'gift' && m === 'POST') {
    const pid = personKey(me, b);
    if (!coinPid(pid)) return json(res, 403, { error: 'Подарки — для тех, кто вошёл через Discord' });
    if (!giftSeason()) return json(res, 403, { error: 'Подарки бывают под Новый год' });
    const w = wallet(pid), day = mskDay();
    if (w.gift?.day === day) return json(res, 409, { error: 'Сегодня подарок уже открыт' });
    const n = (w.gift?.n || 0) + 1;
    let g = GIFTS[n - 1] ?? GIFT_MORE;
    if (typeof g === 'string' && owns(pid, g)) g = GIFT_MORE;
    w.gift = { day, n };
    if (typeof g === 'string') (w.owned ||= []).push(g); else w.bal += g;
    saveWallets(); pushState(r);
    return json(res, 200, typeof g === 'string' ? { n, item: g, name: GIFT_ITEMS[g] } : { n, coins: g, bal: w.bal });
  }

  // ставка на следующий прокрут (на выбывании — на победителя серии): деньги списываются сразу, снять можно до старта
  if (sub === 'bet' && (m === 'POST' || m === 'DELETE')) {
    const pid = personKey(me, b);
    if (!coinPid(pid)) return json(res, 403, { error: 'Монеты есть только у тех, кто вошёл через Discord' });
    r.bets ||= {};
    const cur = r.bets[pid];
    if (cur?.locked) return json(res, 409, { error: 'Ставка уже в игре: колесо крутится' });
    if (m === 'DELETE') {
      if (cur) { delete r.bets[pid]; move(pid, cur.amount, 'Ставка снята'); }
      pushState(r); return json(res, 200, { ok: true });
    }
    if (r.spin || r.eliminated.length || runtime(r).series) return json(res, 409, { error: 'Ставки принимаются, пока колесо стоит и выбывание не началось' });
    const f = activeFilms(r).find(x => x.id === str(b.filmId, 16));
    if (!f) return json(res, 404, { error: 'Этого фильма нет на колесе' });
    const w = wallet(pid);
    const amount = Math.round(num(b.amount, 0));
    const have = w.bal + (cur?.amount || 0); // старая ставка вернётся, её сумма доступна
    if (amount < BET_MIN || amount > BET_MAX) return json(res, 400, { error: `Ставка — от ${BET_MIN} до ${BET_MAX} монет` });
    if (amount > have) return json(res, 400, { error: 'Не хватает монет' });
    if (cur) move(pid, cur.amount, 'Ставка перенесена');
    r.bets[pid] = { filmId: f.id, amount, name: who, avatar: me?.avatar || '', locked: false, odds: 0, at: Date.now() };
    move(pid, -amount, `Ставка на «${f.title}»`);
    pushState(r); return json(res, 200, { ok: true });
  }

  if (sub === 'films' && parts[3]) {
    const f = r.films.find(x => x.id === parts[3]);
    if (!f) return json(res, 404, { error: 'Фильм не найден' });
    if (parts[4] === 'vote' && m === 'POST') {
      const pid = personKey(me, b);
      if (!pid) return json(res, 400, { error: 'Не понятно, кто голосует' });
      f.votes ||= [];
      const i = f.votes.findIndex(v => v.id === pid);
      if (i >= 0) f.votes.splice(i, 1);
      else {
        const used = r.films.reduce((n, x) => n + (x.votes || []).filter(v => v.id === pid).length, 0);
        const max = votesFor(r, pid);
        if (used >= max) return json(res, 400, { error: `Все голоса (${max}) уже отданы. Снимите голос с другого фильма.` });
        f.votes.push({ id: pid, name: who, avatar: me?.avatar || '', at: Date.now() });
      }
      pushState(r); return json(res, 200, { ok: true });
    }
    if (m === 'PATCH') {
      if (!isOwner(r, me, b)) return json(res, 403, { error: 'Менять вес может только создатель комнаты' });
      if (b.delta !== undefined) f.weight += Math.round(num(b.delta, 0));
      if (b.weight !== undefined) f.weight = Math.round(num(b.weight, f.weight));
      f.weight = Math.min(1000, Math.max(1, f.weight));
      pushState(r); return json(res, 200, { ok: true });
    }
    if (m === 'DELETE') {
      if (!isOwner(r, me, b) && personOf(f) !== personKey(me, b)) return json(res, 403, { error: 'Удалять чужие фильмы может только создатель комнаты' });
      if (r.front === f.id) r.front = r.films[(r.films.indexOf(f) + 1) % r.films.length].id;
      r.films = r.films.filter(x => x !== f);
      r.eliminated = r.eliminated.filter(x => x !== f.id);
      if (r.plan?.winner === f.id) r.plan = null;
      pushState(r); return json(res, 200, { ok: true });
    }
  }

  // ---- «Во что играем»: общий список игр комнаты ----
  if (sub === 'games' && !parts[3] && m === 'POST') {
    r.games ||= [];
    if (r.games.length >= MAX_GAMES) return json(res, 400, { error: `В списке уже ${MAX_GAMES} игр` });
    const appid = Math.round(num(b.appid, 0));
    let g;
    if (appid > 0) {
      const dup = r.games.find(x => x.appid === appid);
      if (dup) return json(res, 409, { error: `«${dup.title}» уже в списке` });
      try { g = await steamGame(appid); } catch (e) { return json(res, 502, { error: `Steam не ответил (${e.message})` }); }
      if (!g) return json(res, 404, { error: 'Steam не нашёл эту игру' });
    } else if (str(b.pcgw, 200)) {
      const page = str(b.pcgw, 200);
      let found;
      try { found = (await pcgwSearch(page)).find(x => x.pcgw === page); } catch (e) { return json(res, 502, { error: `PCGamingWiki не ответил (${e.message})` }); }
      if (!found) return json(res, 404, { error: 'Не нашли эту игру' });
      if (r.games.some(x => norm(x.title) === norm(found.title))) return json(res, 409, { error: `«${found.title}» уже в списке` });
      g = { appid: 0, title: str(found.title, 160), cover: found.cover, poster: found.cover, url: `https://www.pcgamingwiki.com/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}`, desc: found.desc, genres: [], free: false, price: '', coop: false, online: false, multi: false };
    } else {
      const title = str(b.title, 160);
      if (!title) return json(res, 400, { error: 'Напишите название игры' });
      if (r.games.some(x => norm(x.title) === norm(title))) return json(res, 409, { error: `«${title}» уже в списке` });
      g = { appid: 0, title, cover: '', url: '', desc: '', genres: [], free: false, price: '', coop: false, online: false, multi: false };
    }
    const pid = personKey(me, b);
    const game = { id: id(8), ...g, addedBy: who, addedById: pid, addedAt: Date.now(), wants: [], skips: [] };
    if (pid) game.wants.push({ id: pid, name: who, avatar: me?.avatar || '' });
    r.games.unshift(game);
    pushState(r);
    // обложка, трейлер, отзывы и онлайн догружаются после ответа: добавление не ждёт ещё трёх запросов в Steam
    enrichGame(game).then(ch => { if (ch && rooms[r.id]) pushState(r); });
    return json(res, 200, { ok: true, id: game.id });
  }

  // колесо игр — только выбывание: игры, которые подходят составу, вылетают по одной, в последнюю играем сегодня
  if (sub === 'games' && parts[3] === 'spin' && m === 'POST') {
    if (r.gameSeries) return json(res, 409, { error: 'Колесо уже крутится' });
    const party = gameParty(r).in, list = gamePool(r, party);
    if (list.length < 2) return json(res, 400, { error: 'Выбирать не из чего: этому составу подходит меньше двух игр' });
    r.gameSeries = { by: who, ids: list.map(g => g.id), out: [], winner: '', party };
    gameStep(r);
    return json(res, 200, { ok: true });
  }

  // кто сегодня играет: включить или выключить человека, для всех
  if (sub === 'games' && parts[3] === 'party' && m === 'POST') {
    const { people } = gameParty(r), who1 = str(b.pid, 40);
    if (!people.some(p => p.id === who1)) return json(res, 404, { error: 'Такого человека здесь нет' });
    const old = Date.now() - (r.party?.at || 0) < PARTY_MS ? r.party : { on: [], off: [] };
    const on = old.on.filter(p => p !== who1), off = old.off.filter(p => p !== who1);
    r.party = { on, off, at: Date.now() };
    if (gameParty(r).in.includes(who1) !== Boolean(b.in)) (b.in ? on : off).push(who1); // помним только то, что расходится с «кто на сайте»
    pushState(r); return json(res, 200, { ok: true });
  }

  if (sub === 'games' && parts[3]) {
    const g = (r.games || []).find(x => x.id === parts[3]);
    if (!g) return json(res, 404, { error: 'Игра не найдена' });
    const pid = personKey(me, b);
    // мой ответ: want — «Хочу», skip — «Мимо», пусто — ещё не решил
    if (parts[4] === 'mark' && m === 'POST') {
      if (!pid) return json(res, 400, { error: 'Не понятно, кто вы' });
      if (!['', 'want', 'skip'].includes(b.mark)) return json(res, 400, { error: 'Нет такого ответа' });
      for (const k of ['wants', 'skips']) g[k] = g[k].filter(p => p.id !== pid);
      if (b.mark) g[b.mark + 's'].push({ id: pid, name: who, avatar: me?.avatar || '' });
      pushState(r); return json(res, 200, { ok: true });
    }
    // «Играем в это»: вечер записывается один раз, повторное нажатие снимает сегодняшнюю запись
    if (parts[4] === 'play' && m === 'POST') {
      const tonight = h => h.gid === g.id && Date.now() - h.at < TONIGHT_MS;
      if (!b.on) r.gameHistory = (r.gameHistory || []).filter(h => !tonight(h));
      else if (!(r.gameHistory || []).some(tonight)) playGame(r, g, who, gameParty(r).in);
      pushState(r); return json(res, 200, { ok: true });
    }
    if (m === 'PATCH') {
      if (b.off !== undefined) g.off = Boolean(b.off); // «Больше не предлагать», для всех
      pushState(r); return json(res, 200, { ok: true });
    }
    if (m === 'DELETE') {
      if (!isOwner(r, me, b) && g.addedById !== pid) return json(res, 403, { error: 'Удалить чужую игру может только создатель комнаты' });
      r.games = r.games.filter(x => x !== g);
      pushState(r); return json(res, 200, { ok: true });
    }
  }

  if (sub === 'race' && m === 'POST') { warmRace(r); return json(res, 200, { ok: true }); }

  if (sub === 'spin' && m === 'POST') {
    if (r.spinLock && !isOwner(r, me, b)) return json(res, 403, { error: 'Крутить сейчас может только создатель комнаты' });
    if (r.spin) return json(res, 409, { error: 'Колесо уже крутится' });
    if (r.premiere) return json(res, 409, { error: 'Идёт показ, колесо подождёт' });
    let err;
    if (b.mode === 'race') {
      const job = warmRace(r, 1500); if (raceWait.size) Atomics.store(raceHurry, 0, 1); // обычно уже готов; нет — берём лучшее из того, что успели
      const race = await job;
      if (r.spin || r.premiere) return json(res, 409, { error: 'Колесо уже крутится' });
      err = race ? startRace(r, race, b.by, b.delay) : activeFilms(r).length < 2 ? 'Нужно хотя бы два фильма в колесе' : 'Не удалось подготовить трассу, попробуйте ещё раз';
    } else err = startSpin(r, b);
    if (!err) {
      // для итогов: кто жмёт «Крутить» (серия считается одним нажатием)
      const st = monthStats(r), pid = personKey(me, b) || 'anon';
      bump(st.spinners, pid); st.names[pid] = who;
    }
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
  }

  // «Фильм года»: показ идёт у всех сразу. Остановить может тот, кто начал, и создатель комнаты
  if (sub === 'premiere' && m === 'POST') {
    if (b.action === 'start') {
      if (!filmYear(r)) return json(res, 409, { error: 'Фильм года ещё не готов' });
      if (r.premiere) return json(res, 409, { error: 'Показ уже идёт' });
      if (runtime(r).series) return json(res, 409, { error: 'Дождитесь победителя' });
      startPremiere(r, { by: who, pid: personKey(me, b), len: b.len });
      return json(res, 200, { ok: true });
    }
    if (b.action !== 'stop') return json(res, 400, { error: 'Нет такого действия' });
    if (!r.premiere) return json(res, 200, { ok: true });
    if (r.premiere.pid !== personKey(me, b) && !isOwner(r, me, b)) return json(res, 403, { error: 'Остановить показ может тот, кто его начал' });
    stopPremiere(r); return json(res, 200, { ok: true });
  }

  // итоги месяца (modes/recap.js openRecap) — всегда за прошедший месяц: текущий ещё не закончился. ?year=2026 — для «Фильма года»
  if (sub === 'recap' && m === 'GET') {
    if (url.searchParams.has('year')) {
      const year = str(url.searchParams.get('year'), 4);
      if (r.premiere?.year === year) return json(res, 200, runtime(r).film);
      if (!year || year !== filmYear(r)) return json(res, 404, { error: 'Фильм года ещё не готов' });
      return json(res, 200, { year, ...recap(r, year) });
    }
    const d = new Date(Date.now() + MSK);
    d.setUTCDate(0); // последний день прошлого месяца
    const month = d.toISOString().slice(0, 7);
    return json(res, 200, { month, ...recap(r, month) });
  }

  if (sub === 'reset' && m === 'POST') {
    r.eliminated = []; r.plan = null; unlockBets(r);
    const rt = runtime(r);
    rt.series = false; clearTimeout(rt.next); rt.next = null;
    if (!r.spin) endStart(r);
    pushState(r); return json(res, 200, { ok: true });
  }

  if (sub === 'clear' && m === 'POST') {
    if (!isOwner(r, me, b)) return json(res, 403, { error: 'Это может только создатель комнаты' });
    if (b.what === 'history') { r.history = []; r.past = []; r.mods = {}; }
    else { r.films = []; r.eliminated = []; r.plan = null; unlockBets(r); }
    pushState(r); return json(res, 200, { ok: true });
  }

  return json(res, 404, { error: 'Нет такого метода' });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'); // внутри try: на битом адресе вроде «//» бросает, и без ответа падал бы весь процесс
    if (url.pathname.startsWith('/auth/') && await auth.handle(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname === '/img') return await proxyImage(res, url.searchParams.get('u'));
    if (url.pathname.startsWith('/face/')) return await sendFace(res, url.pathname.slice(6));
    if (url.pathname === '/') return serveStatic(res, 'home.html');
    if (/^\/r\/[A-Za-z0-9]+\/?$/.test(url.pathname)) return serveStatic(res, 'room.html');
    if (/^\/r\/[A-Za-z0-9]+\/games\/?$/.test(url.pathname)) return serveStatic(res, 'games.html');
    // список изменений: сайт показывает новые пункты тем, кто заходил раньше
    if (url.pathname === '/changelog.md' ? !sendFile(res, CHANGELOG) : !serveStatic(res, decodeURIComponent(url.pathname))) { res.writeHead(404); res.end('Not found'); }
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 400, { error: e.message });
  }
}).listen(PORT, () => {
  for (const r of Object.values(rooms)) scheduleMusic(r);
  console.log(`Reelette: http://localhost:${PORT}  (поиск фильмов: ${PROVIDER}, вход через Discord: ${auth.enabled ? 'да' : 'нет'})`);
});

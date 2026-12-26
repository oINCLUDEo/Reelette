'use strict';
// Панели комнаты: углы, меню, плеер, люди, реакции и чат, монеты, настройки, новости, первый вход, подсказки.
// Стили — panels.css, разметка — области «Панели» и окна #nameModal #settingsModal #newsModal в room.html. Логика и данные — room.js:
// он зовёт renderPanels(v) на каждое обновление (v — roomView()), renderMusic, renderPeople, onCoins, askName, checkNews. Фильмы — films.js.
const phone = () => innerWidth < 768;

// ---- поверхность растёт из своей кнопки и уходит в неё ----
// вырез (clip-path) по кнопке b в координатах поверхности el; дальше ведут CSS-переходы, поэтому повторное нажатие разворачивает с того же места
function seedFrom(el, b) {
  const a = el.getBoundingClientRect(), r = b.getBoundingClientRect();
  el.style.setProperty('--closed', `inset(${r.top - a.top}px ${a.right - r.right}px ${a.bottom - r.bottom}px ${r.left - a.left}px round 20px)`);
}
// меню: кнопка с data-pop="id" открывает .pop с этим id; открыто всегда одно. В .pop-list выбор пункта закрывает меню, кроме [data-stay]
const popOpen = () => $('.pop.open');
let popAt = 0;
function setPop(menu, open, by = menu._by || $(`[data-pop="${menu.id}"]`)) {
  if (open === menu.classList.contains('open')) return;
  if (open && plOpen) setPlayer(false);
  menu._by = by;
  clearTimeout(menu._t);
  menu.hidden = false;
  seedFrom(menu, by);
  menu._grow?.(open);
  void menu.offsetWidth; // вырез по кнопке должен стать началом перехода
  menu.classList.toggle('open', open);
  menu.closest('.tr')?.classList.toggle('busy', open); menu.parentNode.classList.toggle('grown', open);
  $$(`[data-pop="${menu.id}"]`).forEach(b => b.setAttribute('aria-expanded', String(open)));
  for (const c of menu.children) {
    c._fade?.cancel();
    c._fade = c.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], { duration: open ? 200 : 120, delay: open ? 70 : 0, fill: open ? 'backwards' : 'both' });
  }
  if (open) { popAt = performance.now(); (menu.querySelector('[data-focus]') || menu.querySelector('button, a'))?.focus({ preventScroll: true }); }
  else menu._t = setTimeout(() => { menu.hidden = true; for (const c of menu.children) c._fade?.cancel(); }, 300);
}
// кнопка ушла под поверхность: повторное нажатие на то же место посреди роста — это «закрыть», а не первый пункт меню
document.addEventListener('click', e => {
  const cur = popOpen();
  if (cur?.contains(e.target) && performance.now() - popAt < 300 && e.detail) { e.preventDefault(); e.stopPropagation(); setPop(cur, false); }
}, true);
document.addEventListener('click', e => {
  const cur = popOpen(), b = e.target.closest('[data-pop]'), want = b && $('#' + b.dataset.pop), path = e.composedPath();
  if (cur && (want || !path.includes(cur) || e.target.closest('.pop-list :is(button, a):not([data-stay])'))) setPop(cur, false);
  if (want && want !== cur) setPop(want, true, b);
  if (plOpen && !path.includes(pl)) setPlayer(false);
});
// телефон: открытое тянут вниз, пока список внутри стоит в начале. Едет сдвигом translate, поэтому не спорит с transform самой поверхности
function swipeDown(el, isOpen, close) {
  let y0 = null, dy = 0, t0 = 0;
  el.addEventListener('touchstart', e => {
    const list = e.target.closest('[data-scroll]');
    y0 = phone() && isOpen() && !(list?.scrollTop > 0) && !e.target.matches('input[type="range"]') ? e.touches[0].clientY : null;
    dy = 0; t0 = e.timeStamp;
  }, { passive: true });
  el.addEventListener('touchmove', e => { if (y0 !== null) { dy = Math.max(0, e.touches[0].clientY - y0); el.style.translate = `0 ${dy}px`; } }, { passive: true });
  const end = e => {
    if (y0 === null) return;
    y0 = null;
    el.style.translate = '';
    if (dy > 4 && !reduceMotion) el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    if (dy > 110 || (dy > 24 && dy / (e.timeStamp - t0) > 0.5)) close();
  };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}
swipeDown($('#talkMenu'), () => true, () => setPop($('#talkMenu'), false));
for (const id of ['#settingsModal', '#newsModal']) swipeDown($(id + ' .dlg-card'), () => true, () => closeModal(id));
// клавиатура телефона закрывает низ страницы, а не сжимает её: лист и плеер поднимаются над ней
visualViewport?.addEventListener('resize', () => {
  document.documentElement.style.setProperty('--kb', `${phone() ? Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop)) : 0}px`);
  fitPlayer();
});
// окно закрыли мышью — фокус вернулся на кнопку меню, но пробел остаётся за «Крутить»
document.addEventListener('focusin', e => { if (e.target.matches('.corner [data-pop]:not(:focus-visible)')) e.target.blur(); });
// опасное срабатывает со второго нажатия: кнопка переспрашивает сама и через 4 секунды остывает
function askTwice(b, ask, run) {
  const html = b.innerHTML;
  let at = 0, timer = 0;
  const cool = () => { clearTimeout(timer); at = 0; b.classList.remove('really'); b.innerHTML = html; };
  b.addEventListener('click', () => {
    if (at) { if (performance.now() - at > 400) { cool(); run(); } return; } // двойное нажатие — не согласие
    at = performance.now();
    b.classList.add('really'); b.textContent = ask;
    timer = setTimeout(cool, 4000);
  });
}

// ---- тема: ключ в браузере kk_pal, сами цвета — tokens.css [data-pal] ----
function applyPalette(p) {
  document.documentElement.dataset.pal = p;
  ls.set('pal', p);
  wheel.readColors();
  markPalette();
}
const markPalette = () => $$('#pals button').forEach(b => { const on = b.dataset.p === document.documentElement.dataset.pal; b.classList.toggle('on', on); setAttr(b, 'aria-pressed', String(on)); });
$('#pals').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { ls.set('palPicked', true); applyPalette(b.dataset.p); } });

// ---------- что нового: CHANGELOG.md, новые пункты показываются при заходе ----------
// запись — «## ГГГГ-ММ-ДД» или «## ГГГГ-ММ-ДД.2», пункты — строки «- …»
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const newsKey = id => { const m = String(id).match(/^(\d{4}-\d{2}-\d{2})(?:\.(\d+))?/); return m ? `${m[1]}.${String(m[2] || 1).padStart(3, '0')}` : ''; };
let newsCache = null;
async function loadNews() {
  if (newsCache) return newsCache;
  const text = await (await fetch('/changelog.md', { cache: 'no-cache' })).text();
  newsCache = text.split(/^## /m).slice(1).map(part => {
    const [head, ...lines] = part.split(/\r?\n/);
    return { id: head.trim(), items: lines.filter(l => /^\s*[-*] /.test(l)).map(l => l.replace(/^\s*[-*] /, '').trim()) };
  }).filter(e => newsKey(e.id) && e.items.length);
  return newsCache;
}
// последний день на виду и крупно, прежние — под «Раньше», строками с датой
function showNews(entries) {
  const days = []; // записи одного дня — одним блоком
  for (const e of entries) {
    const day = e.id.slice(0, 10);
    if (days.at(-1)?.day === day) days.at(-1).items.push(...e.items);
    else days.push({ day, items: [...e.items] });
  }
  const fmt = d => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ''}`; };
  const fold = (name, html) => `<details><summary>${name}${ICON.chev}</summary>${html}</details>`, list = d => `<ul>${d.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const [last, ...rest] = days;
  $('#newsBody').innerHTML = `<p class="m">${fmt(last.day)}</p>${list(last)}${rest.length ? fold('Раньше', rest.map(d => fold(fmt(d.day), list(d))).join('')) : ''}`;
  openSide('#newsModal', $('#funBtn'));
}
const returning = ls.get('rooms', []).length > 0 || Boolean(ls.get('name', '')); // заходил сюда раньше: считаем до входа в комнату
// latest — номер последней записи с сервера; сам список качаем, только если есть что показать
async function checkNews(latest) {
  const last = newsKey(latest), seen = ls.get('newsSeen', null);
  if (!last || last === seen) return;
  // совсем новым людям ничего не показываем
  if (seen === null ? !returning : last < seen) { ls.set('newsSeen', last); return; }
  let entries;
  try { entries = await loadNews(); } catch { return; }
  // заходил до появления списка — покажем последний день
  const fresh = entries.filter(e => (seen === null ? e.id.slice(0, 10) === latest.slice(0, 10) : newsKey(e.id) > seen));
  if (!fresh.length) return;
  // не перебиваем другие окна (например, ввод имени) и прокрут с серией: ждём, пока окна закроются и колесо встанет
  const show = () => {
    if (anyModalOpen() || document.body.classList.contains('cine') || document.body.dataset.stage) return setTimeout(show, 1500);
    showNews(fresh);
    ls.set('newsSeen', last);
  };
  setTimeout(show, 900);
}
$('#newsBtn').addEventListener('click', async () => {
  try { showNews(await loadNews()); }
  catch { toast('Не получилось загрузить список изменений', true); }
});

// ---- лёгкий режим: сам сайт его не включает, а один раз предлагает, если колесо заметило, что устройство не тянет (решение владельца) ----
function suggestLite() {
  if (settings.lite || fxForce || ls.get('liteHinted', false) || $('.lite-hint')) return;
  ls.set('liteHinted', true); // один раз на браузер: дальше — в настройках
  const el = mkEl('<div class="toast lite-hint">Колесо подтормаживает?<button class="bt bt-main">Лёгкий режим</button></div>');
  const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 200); };
  el.lastElementChild.addEventListener('click', () => { setLite(true); close(); });
  $('#toasts').append(el);
  setTimeout(close, 15000);
}
function setLite(on) { settings.lite = on; ls.set('lite', on); $('#liteOn').checked = on; applyLite(); }

// браузер рисует без видеокарты: один раз говорим, как включить. Сам сайт включить не может, и ссылки на настройки браузер не открывает,
// поэтому кнопка кладёт адрес настроек в буфер обмена
const gpuPage = () => { const u = navigator.userAgent; return /Firefox\//.test(u) ? 'about:preferences#general' : `${/YaBrowser\//.test(u) ? 'browser' : /Edg\//.test(u) ? 'edge' : /OPR\//.test(u) ? 'opera' : 'chrome'}://settings/system`; };
function suggestGpu() {
  if (phone() || ls.get('gpuHinted', false)) return;
  ls.set('gpuHinted', true);
  const el = mkEl('<div class="toast lite-hint">Браузер работает без видеокарты, колесо упрощено<button class="bt bt-main">Как включить</button></div>');
  const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 200); };
  el.lastElementChild.addEventListener('click', () => { close(); gpuHelp(); });
  $('#toasts').append(el);
  setTimeout(close, 20000);
}

function gpuHelp() {
  messageModal(`<h2>Включите видеокарту в браузере</h2><p>Скопируйте адрес, вставьте его в адресную строку, включите «Использовать аппаратное ускорение» и перезапустите браузер.</p><div class="gpu-row"><button class="bt bt-main" data-copy-gpu>Скопировать адрес</button><button class="bt" data-close>Закрыть</button></div>`);
  const m = document.body.lastElementChild, b = m.querySelector('[data-copy-gpu]');
  m.removeAttribute('data-fixed'); // это окно можно просто закрыть
  b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(gpuPage()); setText(b, 'Скопировано'); } catch { prompt('Адрес настроек', gpuPage()); } });
}

// ---- отрисовка на каждое обновление комнаты ----
function renderPanels(v) {
  if (document.activeElement !== $('#startUrl')) renderStart();
  renderHead(v);
  renderVotes();
  renderCoins();
  renderGift();
  renderRate();
  if (!(wheel.speed > 0.5)) renderFilms(v); // посреди быстрого хода список не трогаем: после остановки придёт ещё одно обновление
  renderHistory();
  renderLocks(v);
  renderFilters(v.spinning);
  syncProvider();
}
function renderHead(v) {
  setText($('#roomTitle'), state.name);
  setText($('#filmsNum'), v.active.length ? String(v.active.length) : '');
  setAttr($('#filmsBtn'), 'title', v.active.length === state.films.length ? '' : `На колесе ${v.active.length} из ${state.films.length}`);
  // первая неделя месяца и в прошлом что-то выпадало: плашка «Итоги октября», после просмотра тоже остаётся
  const pm = prevMonthKey(), chip = new Date(Date.now() + 3 * 3600e3).getUTCDate() <= 7 && state.history.some(h => monthKey(h.at) === pm);
  const label = `Итоги ${MONTHS[Number(pm.slice(5)) - 1]}`;
  // с 20 декабря и весь январь плашка зовёт на «Фильм года» (modes/premiere.js), итоги месяца остаются в «Ещё»
  const film = state.filmYear && (state.premiere && !filmOn ? 'Идёт показ' : `Фильм ${state.filmYear}`);
  vis($('#recapChip'), chip || Boolean(film));
  setText($('#recapChip'), film || label);
  $('#filmBtn').hidden = !film; $('#filmBtn').classList.toggle('new', ls.get('filmSeen', '') !== state.filmYear); // точка, пока не смотрели
  setText($('#filmBtn'), film);
  setText($('#recapBtn'), chip ? label : 'Итоги месяца');
  $('#recapBtn').classList.toggle('new', chip);
  $('#karaokeBtn').classList.toggle('on', Boolean(state.karaoke));
  $('#quizBtn').classList.toggle('on', Boolean(state.quiz));
}

// ---- плеер (#navMusic): один предмет, свёрнутый в полосу или открытый. Звук ведёт syncMusic (room.js) ----
const pl = $('#navMusic');
let plOpen = false, plFind = false; // plFind — ищем трек: обложка уходит в строку, место отдано выдаче
let ytFound = [];
const thumb = (vid, size = 'mqdefault') => pimg(`https://i.ytimg.com/vi/${encodeURIComponent(vid)}/${size}.jpg`);
// название без повтора исполнителя и хвостов «(Official Video)»; полное — в подсказке
const byName = a => String(a || '').replace(/\s*-\s*Topic$|VEVO$/i, '').trim();
const bare = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function trackName(t) {
  const s = String(t.title || ''), m = s.match(/^(.+?)\s+[-–—|]\s+(.+)$/), own = m && bare(m[1]) && bare(byName(t.author)).includes(bare(m[1]));
  return (own ? m[2] : s).replace(/\s*[([][^()[\]]*(?:\b(?:official|video|audio|lyrics?|visuali[sz]er|hd|4k|mv)\b|клип|премьера)[^()[\]]*[)\]]/gi, '').trim() || t.title;
}
const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

// размеры: поверхность, обложка, ширина полосы — и вырез. Вырез едет CSS-переходом
function fitPlayer() {
  const has = pl.classList.contains('has'), slim = phone(), W = innerWidth, H = innerHeight, low = H < 480, kb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb')) || 0;
  // уже 1200 сцена не отъезжает: открытый плеер встаёт над названием и «Крутить» (232 — их высота с названием в две строки)
  const up = !slim && W < 1200 && H >= 720 ? 232 : 0;
  // тесно — от полосы остаются обложка и пауза, от «Включить музыку» — нота: рядом сердечко, а у победителя «Кинопоиск»
  const replay = !$('#ytReplay').hidden, mini = low || (slim ? !has && replay && W < 376 : W < 1024);
  pl.classList.toggle('mini', mini);
  const w = slim && !low ? W - 32 : 352, h = plOpen && kb ? H - kb - 28 : low ? H - 36 : slim ? H - 88 : Math.min(788, up ? H - 328 : H - 112);
  // обложка либо во всю ширину, либо меньше настолько, чтобы кнопки в углах стояли рядом с ней, а не наполовину на ней.
  // Мало высоты — обложка уступает: под кнопками плеера остаётся хотя бы строка списка (в совсем низком окне — только поле)
  let a = Math.min(w - 24, h - (slim ? 422 : 460));
  if (a < w - 24) a = Math.max(Math.min(160, h - (low ? 254 : 318)), Math.min(a, w - 136));
  const mw = !has ? $('#musicBtn').offsetWidth + (replay ? 50 : 0)
    : mini ? 72 + ($('#ytUnmute').offsetWidth || 32) : slim ? Math.max(120, w - $('.corner.br').offsetWidth - 8) : Math.min(296, W / 2 - 258);
  for (const [k, v] of Object.entries({ '--w': `${w}px`, '--h': `${h}px`, '--a': `${a}px`, '--k': (40 / a).toFixed(4), '--mw': `${mw}px`, '--up': `${plOpen ? -up : 0}px` })) pl.style.setProperty(k, v);
  const top = !plOpen ? h - 56 : has ? 0 : Math.max(0, h - 80 - $('#ytList').offsetHeight);
  pl.style.clipPath = `inset(${top}px ${plOpen ? 0 : w - mw}px 0px 0px round 28px)`;
}
// выдача выросла, шрифт загрузился, у «Фильмов» сменилось число — пересчитать; на каждое обновление музыки раскладку не трогаем
const plRO = new ResizeObserver(fitPlayer);
for (const el of [$('#ytList'), $('#musicBtn'), $('#ytUnmute'), $('.corner.br')]) plRO.observe(el);
addEventListener('resize', fitPlayer);
// открыть, свернуть, перейти к поиску
function setPlayer(open, find = false) {
  const list = $('#ytList'), y0 = list.getBoundingClientRect().top, had = plOpen;
  if (open && !had) { if (popOpen()) setPop(popOpen(), false); if (panelShown()) setSheet(false); } // открыто всегда одно
  if (open !== plOpen) list.scrollTop = 0;
  plOpen = open; plFind = open && find && pl.classList.contains('has');
  pl.classList.toggle('open', open);
  pl.classList.toggle('pl-find', plFind);
  if (!open) { $('#ytUrl').value = ''; showFound([]); }
  fitPlayer();
  if (wheel) placeScene(); // сцена уступает плееру место, как панели фильмов
  if (had !== open && people.length) renderPeople(people);
  if (had && open) { const dy = y0 - list.getBoundingClientRect().top; if (Math.abs(dy) > 1) Motion.to(list, { y: 0 }, { from: { y: dy }, response: 0.45, bounce: 0.1 }); }
  if (open) { bigArt(); tickMusic(); }
}
// шаг назад: поиск — плеер — полоса
function playerBack() {
  if ($('#ytUrl').value) { $('#ytUrl').value = ''; showFound([]); return; }
  if (plFind) { setPlayer(true); $('#ytClose').focus({ preventScroll: true }); return; }
  setPlayer(false);
  $(state?.music ? '#ytOpen' : '#musicBtn').focus({ preventScroll: true });
}
$('#ytOpen').addEventListener('click', () => { setPlayer(true); $('#ytClose').focus({ preventScroll: true }); });
$('#musicBtn').addEventListener('click', () => { setPlayer(true); $('#ytUrl').focus({ preventScroll: true }); });
$('#ytClose').addEventListener('click', playerBack);
$('#ytUrl').addEventListener('focus', () => { if (state?.music && !plFind) setPlayer(true, true); });
swipeDown(pl, () => plOpen, () => { document.activeElement?.blur(); setPlayer(false); });

// обложка: новая проявляется поверх старой; большая картинка грузится, только когда плеер открыт
function setArt(vid, size) {
  const box = $('#ytArt'), key = `${vid}/${size}`;
  if (box.dataset.art === key || (box.dataset.art === `${vid}/maxresdefault` && size === 'mqdefault')) return;
  box.dataset.art = key;
  const img = new Image();
  img.alt = '';
  img.onload = () => {
    if (box.dataset.art !== key || img.naturalWidth < 200) return; // уже другой трек или серая заглушка вместо картинки
    box.lastElementChild.before(img);
    img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 }).finished.then(() => { while (img.previousElementSibling) img.previousElementSibling.remove(); }, () => {});
  };
  img.src = thumb(vid, size);
}
const bigArt = () => { if (state?.music) setArt(state.music.vid, 'maxresdefault'); };

// m — что играет (или пусто), here — звук идёт отсюда, а не из караоке или игры
function renderMusic(m, here) {
  const has = Boolean(m);
  $('#ytPanel').hidden = !(has && here);
  const last = state?.lastTrack;
  if ($('#ytReplay').hidden !== (has || !last)) { $('#ytReplay').hidden = has || !last; fitPlayer(); }
  if (last) $('#ytReplay').dataset.tt = `Повторить «${trackName(last)}»`;
  if (has !== pl.classList.contains('has')) {
    pl.classList.toggle('has', has);
    setPlayer(plOpen, plOpen && document.activeElement === $('#ytUrl'));
  }
  renderQueue();
  $$('.our-track').forEach(b => b.classList.toggle('on', b.dataset.our === m?.vid));
  if (!m) return;
  const paused = m.pausedAt != null, name = trackName(m), who = people.find(p => p.name === m.by);
  setArt(m.vid, 'mqdefault');
  if (plOpen) bigArt();
  setText($('#ytTitle'), name);
  setAttr($('#ytTitle'), 'data-tt', m.title);
  setText($('#ytBy'), byName(m.author) || (paused ? 'на паузе' : m.by));
  setHTML($('#ytWho'), `${avaHtml(who?.pid || '', m.by, prof(who?.pid), avatarFor(who?.pid), 'ava')}${esc(m.by)}`);
  setAttr($('#ytOpen'), 'aria-label', `Открыть плеер: ${name}`);
  setHTML($('#ytToggle'), paused
    ? '<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7Z" fill="currentColor" stroke="none"/></svg>'
    : '<svg viewBox="0 0 24 24"><rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor" stroke="none"/></svg>');
  setAttr($('#ytToggle'), 'aria-label', paused ? 'Играть у всех' : 'Пауза у всех');
  tickMusic();
}
// полоса времени: перемотки у всех нет, поэтому это не ползунок, а показ. Раз в секунду, а не каждый кадр: сцена в покое ничего не рисует
function tickMusic() {
  const m = state?.music;
  if (!m || document.hidden) return;
  const pos = Math.max(0, ytExpected(m)), d = m.duration || (ytReady && ytVid === m.vid ? yt.getDuration() : 0) || 0;
  $('#ytLine').style.transform = $('#ytBar').style.transform = `scaleX(${d > 1 ? Math.min(1, pos / d).toFixed(4) : 0})`;
  if (plOpen) { setText($('#ytPos'), clock(pos)); setText($('#ytDur'), d > 1 ? clock(d) : ''); }
}
setInterval(tickMusic, 1000);

// очередь: строка живёт, пока трек в очереди; добавленная раздвигает соседей, убранная смыкает
const icoUp = '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>', icoPlay = '<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7Z" fill="currentColor" stroke="none"/></svg>';
function renderQueue() {
  const q = state?.music ? state.queue || [] : [], box = $('#ytQueue'), old = new Map([...box.children].map(el => [el.dataset.q, el]));
  setText($('#ytQCount'), q.length > 1 ? `Дальше ${q.length}` : 'Дальше');
  if (q.map(t => t.qid).join() === [...old.keys()].join()) return;
  const gone = [...old].filter(([id]) => !q.some(t => t.qid === id)).map(([, el]) => el), focus = document.activeElement, fresh = [];
  const change = () => {
    gone.forEach(el => el.remove());
    for (const t of q) {
      let el = old.get(t.qid);
      if (!el) fresh.push(el = mkEl(`<div class="trk" data-q="${esc(t.qid)}"><img src="${esc(thumb(t.vid))}" alt=""><div><b>${esc(trackName(t))}</b><small>${esc([byName(t.author), t.by].filter(Boolean).join(', '))}</small></div><button data-qup aria-label="Играть следующим" data-tt="Следующим">${icoUp}</button><button data-qrm aria-label="Убрать из очереди">${ICON.x}</button></div>`));
      box.append(el);
    }
  };
  if (!plOpen) return change();
  Motion.flip([...[...old.values()].filter(el => !gone.includes(el)), $('#ytOurs')], change);
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  fresh.forEach(el => Motion.to(el, { s: 1, o: 1 }, { from: { s: 0.96, o: 0 } }));
}
$('#ytQueue').addEventListener('click', e => {
  const up = e.target.closest('[data-qup]'), rm = e.target.closest('[data-qrm]'), qid = e.target.closest('.trk')?.dataset.q;
  if (up || rm) api(`/rooms/${roomId}/music/${up ? 'up' : 'remove'}`, { method: 'POST', body: { qid } }).catch(err => toast(err.message, true));
});

// ---- поиск трека на YouTube: в плеере и для победной музыки в профиле ----
// голый номер ролика отличаем от слова из 11 букв: в номере есть цифра, знак или заглавная посреди
const isYtLink = s => /youtu\.?be/.test(s) || (/^[\w-]{11}$/.test(s) && /[\d_-]|[a-z][A-Z]/.test(s));
const ytLinkVid = s => (s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/) || [])[1] || '';
const ytFind = q => api('/ytsearch?q=' + encodeURIComponent(q)).then(r => r.results || []);
const ytRowHtml = (t, extra = '') => `<div class="yt-res"><button type="button" class="yt-res-main" data-pick="${esc(t.vid)}"><img src="${esc(pimg(`https://i.ytimg.com/vi/${t.vid}/default.jpg`))}" alt=""><span><b>${esc(t.title)}</b><small>${esc([t.author, t.length].filter(Boolean).join(', '))}</small></span></button>${extra}</div>`;
// выдача: строка — в очередь (в тишине — сразу), треугольник — сейчас у всех
function showFound(list, note = '') {
  ytFound = list;
  $('#ytResults').innerHTML = note ? `<p class="note" role="status">${esc(note)}</p>`
    : list.map(t => ytRowHtml({ ...t, title: trackName(t) }, state?.music ? `<button type="button" data-now="${esc(t.vid)}" aria-label="Включить сейчас у всех" data-tt="Сейчас у всех">${icoPlay}</button>` : '')).join('');
}
let ytTimer = 0, ytSeq = 0;
$('#ytUrl').addEventListener('input', () => {
  const q = $('#ytUrl').value.trim(), my = ++ytSeq;
  clearTimeout(ytTimer);
  if (q.length < 2) return showFound([]);
  if (isYtLink(q)) { const vid = ytLinkVid(q); return showFound(vid ? [{ vid, title: 'Трек по ссылке' }] : []); }
  ytTimer = setTimeout(async () => {
    if (!ytFound.length) showFound([], 'Ищу на YouTube…');
    let list = [], note = 'Ничего не нашлось';
    try { list = await ytFind(q); } catch (err) { note = err.message; }
    if (my === ytSeq) showFound(list, list.length ? '' : note);
  }, 400);
});
async function addTrack(url, now, extra = {}) {
  Sfx.unlock();
  const silent = !state?.music;
  try {
    await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url, now: now || silent, by: me.name, ...extra } });
    $('#ytUrl').value = ''; showFound([]);
    $('#ytUrl').blur();
    setPlayer(!silent); // включали в тишине — дело сделано, плеер сворачивается; иначе видно, как трек встал в очередь
  } catch (err) { toast(err.message, true); }
}
$('#ytAdd').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('#ytUrl').value.trim();
  if (!q) return;
  if (isYtLink(q)) return addTrack(q);
  try {
    const list = ytFound.length ? ytFound : await ytFind(q); // Enter раньше выдачи: берём первый найденный
    if (list.length) addTrack(list[0].vid); else showFound([], 'Ничего не нашлось');
  } catch (err) { toast(err.message, true); }
});
$('#ytResults').addEventListener('click', e => { const b = e.target.closest('[data-pick], [data-now]'); if (b) addTrack(b.dataset.pick || b.dataset.now, 'now' in b.dataset); });
// наши треки включаются у всех сразу; на вороне сервер ещё и пускает ворону по экрану
$('#ytOurs').addEventListener('click', e => {
  const b = e.target.closest('[data-our]');
  if (b && state?.music?.vid !== b.dataset.our) addTrack(b.dataset.our, true, { cid: me.cid });
});
const musicDo = what => api(`/rooms/${roomId}/music/${what}`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true));
$('#ytNext').addEventListener('click', () => musicDo('next'));
$('#ytToggle').addEventListener('click', () => musicDo('toggle'));
askTwice($('#ytStop'), 'Выключить у всех?', () => { setPlayer(false); musicDo('stop'); });
['#ytRestart', '#kRestart', '#ytReplay', '#kAgain'].forEach(sel => $(sel).addEventListener('click', restartMusic));
['#ytVol', '#kVol', '#qVol'].forEach(sel => $(sel).addEventListener('input', e => setYtVol(Number(e.target.value))));
setYtVol(ls.get('ytVol', 50));

// ---- реакции, броски, чат: отправка (показывает scene.js). Отправка панель не закрывает ----
$('#chatForm').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#chatInput').value.trim();
  if (!text) return;
  $('#chatInput').value = '';
  $('#chatInput').focus({ preventScroll: true });
  try { await api(`/rooms/${roomId}/chat`, { method: 'POST', body: { text, cid: me.cid, by: me.name } }); }
  catch (err) { toast(err.message, true); }
});
// откуда вылетает своя реакция: место нажатой кнопки. Полёт рисует spawnReaction (scene.js), когда реакция вернётся с сервера
let rxFrom = null;
const rxTimes = [];
$('#reactBar').addEventListener('click', e => {
  const b = e.target.closest('[data-rx]');
  if (!b) return;
  const now = Date.now();
  while (rxTimes.length && now - rxTimes[0] > 2500) rxTimes.shift();
  if (rxTimes.length >= 10) { b.classList.remove('cooldown'); void b.offsetWidth; b.classList.add('cooldown'); return; }
  rxTimes.push(now);
  const r = b.getBoundingClientRect();
  rxFrom = { kind: b.dataset.rx, x: r.left + r.width / 2, y: r.top + r.height / 2, at: now };
  if (!reduceMotion) b.firstElementChild.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-60%) scale(1.3)', opacity: 0, offset: 0.4, easing: 'step-end' }, { transform: 'scale(.4)', opacity: 0, offset: 0.41 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  api(`/rooms/${roomId}/react`, { method: 'POST', body: { kind: b.dataset.rx, cid: me.cid, by: me.name } }).catch(() => {});
});
// бросок берут в руку и целятся по сцене, поэтому панель уходит
$('#throwRow').addEventListener('click', e => {
  const b = e.target.closest('[data-throw]');
  if (b) { Sfx.unlock(); setPop($('#talkMenu'), false); mode('stage', () => armThrow(b.dataset.throw)); }
});

// ---- второстепенные режимы открываются отсюда, сами они в modes/ ----
// окно sel из пункта меню: пункт к его закрытию уже спрятан, фокус вернётся на кнопку меню
const fromMenu = (e, name, sel, open) => { const by = e.target.closest('.pop')?._by; return mode(name, async () => { await open(); if (by) $(sel)._ret = by; }); };
$('#karaokeBtn').addEventListener('click', () => { Sfx.unlock(); setKaraoke(!state?.karaoke); });
$('#quizBtn').addEventListener('click', e => fromMenu(e, 'stage', '#quizModal', () => openQuiz()));
$('#recapBtn').addEventListener('click', e => fromMenu(e, 'recap', '#recapModal', () => openRecap()));
$('#filmBtn').addEventListener('click', e => fromMenu(e, 'premiere', '#premiereModal', () => openPremiere()));
$('#recapChip').addEventListener('click', () => (state.filmYear ? mode('premiere', () => openPremiere()) : mode('recap', () => openRecap())));
document.addEventListener('click', e => {
  const t = e.target.closest('[data-watch]');
  if (t) { e.stopPropagation(); mode('watch', () => openWatch(t.dataset.watch)); }
}, true);
document.addEventListener('click', e => {
  const t = e.target.closest('[data-person]');
  if (!t || !t.dataset.person || t.closest('#peopleBtn')) return; // лица в ряду — одна кнопка, она открывает список
  e.preventDefault();
  fromMenu(e, 'profile', '#profileModal', () => openProfile(t.dataset.person, t.dataset.name || 'Без имени'));
});

// ---- люди: ряд лиц в углу (своё — всегда последнее, оно не двигается) и список, в который эти же лица разъезжаются ----
const personFace = p => avaHtml(p.pid, p.name, prof(p.pid), avatarFor(p.pid), 'ava');
function renderPeople(list) {
  people = list;
  // один человек с двух устройств — одно лицо
  const all = [...new Map(list.map(p => [p.pid, p])).values()], mine = all.find(p => p.pid === myPid()), rest = all.filter(p => p !== mine);
  // чем уже окно, тем меньше чужих лиц: ряд не должен упираться в капсулу по центру. Вместо «+1» — само лицо, место то же
  const max = freeNow < 1060 ? 0 : freeNow < ($('#recapChip').hidden ? 1440 : 1600) ? 2 : 4, shown = rest.slice(0, rest.length === max + 1 ? max + 1 : max), more = rest.length - shown.length;
  renderFaces([...shown.reverse(), ...(mine ? [mine] : [])], more);
  setAttr($('#peopleBtn'), 'aria-label', `В комнате ${all.length} ${plural(all.length, 'человек', 'человека', 'человек')}`);
  setHTML($('#peopleList'), [...(mine ? [mine] : []), ...rest].map(p => `<button class="mi" data-person="${esc(p.pid || '')}" data-name="${esc(p.name)}">${personFace(p)}<span>${nick(p.pid, p.name)}</span>${p === mine ? '<small>вы</small>' : ''}</button>`).join(''));
}
function renderFaces(list, more) {
  const box = $('#people'), old = new Map([...box.children].map(el => [el.dataset.person || '', el])), still = !old.size || !$('#people').offsetWidth;
  const next = list.map(p => {
    const html = personFace(p), was = old.get(p.pid);
    if (was?.__face === html) return was;
    const el = mkEl(html);
    Object.assign(el, { __face: html, __swap: Boolean(was) });
    el.dataset.person = p.pid; el.dataset.name = p.name;
    return el;
  });
  if (more) { const n = old.get('') || mkEl('<b id="peopleNum"></b>'); setText(n, `+${more}`); next.unshift(n); }
  document.documentElement.style.setProperty('--faces', next.length); // от этого зависит место под название на телефоне
  if (next.length === box.children.length && next.every((el, i) => el === box.children[i])) return;
  const right = box.getBoundingClientRect().right, gone = [...old.values()].filter(el => !next.includes(el)).map(el => [el, right - el.getBoundingClientRect().right]);
  const stay = [...old.values()].filter(el => next.includes(el));
  Motion.flip(still ? [] : [...stay, $('#gamesLink'), $('#recapChip')], () => box.replaceChildren(...next));
  if (still) return;
  for (const el of next) if (!stay.includes(el) && !el.__swap) Motion.to(el, { x: 0, s: 1, o: 1 }, { from: { x: -20, s: 0.4, o: 0 }, response: 0.42, bounce: 0.12 });
  for (const [el, r] of gone) {
    if (next.some(x => x.dataset.person === el.dataset.person)) continue; // тот же человек, сменился облик
    Object.assign(el.style, { position: 'absolute', right: `${r}px`, top: 0 });
    box.prepend(el);
    Motion.to(el, { s: 0.4, o: 0 }, { response: 0.3 }).then(() => el.remove());
  }
}
addEventListener('resize', () => { if (people.length) renderPeople(people); });
new ResizeObserver(([e]) => document.body.style.setProperty('--tr', `${e.target.offsetWidth}px`)).observe($('.corner.tr')); // сколько занял угол: капсула до него не доходит (room.css .ask b)
// открыли список — лица из ряда разъезжаются по строкам, закрыли — съезжаются
$('#peopleMenu')._grow = open => {
  for (const f of $$('#people [data-person]')) {
    const t = $(`#peopleList [data-person="${CSS.escape(f.dataset.person)}"] .ava`);
    if (t) Motion.share(open ? f : t, open ? t : f, { response: open ? 0.45 : 0.36, bounce: open ? 0.12 : 0 });
  }
};
// «Пригласить» отвечает на месте
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-invite]');
  if (!b) return;
  const url = `${location.origin}/r/${roomId}`;
  try { await navigator.clipboard.writeText(url); } catch { prompt('Ссылка на комнату', url); return; }
  clearTimeout(b._t);
  b.classList.add('done');
  setText(b, 'Ссылка скопирована');
  b._t = setTimeout(() => { b.classList.remove('done'); setText(b, 'Пригласить'); }, 2400);
});

// ---- монеты: баланс в «Ещё», начисление прилетает к своему лицу ----
function renderCoins() {
  const row = $('#myCoins'), bet = $('#myBet'), user = Boolean(account.user); // гостю монеты не показываем: их нет
  row.hidden = !user;
  if (!user) { bet.hidden = true; return; }
  if (!row.firstChild) row.innerHTML = `${Coins.ICON}Мой образ<span class="coin-n"></span>`;
  if (Date.now() > coinBusy) Coins.roll(row.querySelector('.coin-n'), myCoins());
  const bets = state.bets || [], mine = bets.find(b => b.pid === myPid());
  const title = id => state.films.find(f => f.id === id)?.title || 'фильм';
  bet.hidden = !mine;
  if (mine) { bet.dataset.film = mine.filmId; setHTML(bet, `${mine.amount} на «${esc(title(mine.filmId))}»${mine.locked ? ', в игре' : ''}`); }
  row.dataset.tt = bets.length ? `Ставки: ${bets.map(b => `${b.name} ${b.amount} на «${title(b.filmId)}»`).join(', ')}` : '';
}
$('#myBet').addEventListener('click', e => showDetail(state.films.find(f => f.id === e.currentTarget.dataset.film)));
$('#myCoins').addEventListener('click', e => fromMenu(e, 'profile', '#profileModal', () => openLook()));
let coinTimer = 0, coinRun = 0;
// from — откуда летят, если не от фильма под меткой
function onCoins({ delta, reason, bal }, from) {
  if (!account.user) return;
  const row = $('#myCoins .coin-n'), face = $(`#people [data-person="${CSS.escape(myPid())}"]`) || $('#funBtn'), at = face.getBoundingClientRect();
  $('#coinPill')?.remove(); // подряд пришедшее сменяет прошлое
  const pill = mkEl(`<div id="coinPill" role="status">${Coins.ICON}<span class="coin-n"></span>${reason ? `<small>${esc(reason)}</small>` : ''}</div>`), n = pill.children[1];
  document.body.append(pill);
  // плашка висит под своим лицом и растёт из него
  const right = Math.max(8, Math.min(innerWidth - pill.offsetWidth - 8, innerWidth - at.right - 8));
  Object.assign(pill.style, { right: `${right}px`, top: `${at.bottom + 14}px`, transformOrigin: `${pill.offsetWidth - (at.left + at.width / 2 > 0 ? innerWidth - right - at.left - at.width / 2 : 0)}px -30px` });
  Motion.to(pill, { s: 1, o: 1 }, { from: { s: 0.2, o: 0 }, response: 0.42, bounce: 0.12 });
  clearTimeout(coinTimer);
  coinTimer = setTimeout(() => Motion.to(pill, { s: 0.2, o: 0 }, { response: 0.32 }).then(() => pill.remove()), 4200);
  const my = ++coinRun, base = bal - delta, show = x => { if (my === coinRun) { Coins.roll(n, x); Coins.roll(row, x); } }; // новое начисление ведёт число дальше само
  show(base);
  // возвраты и перенос ставки — тихо, без россыпи; заработок и выигрыш — монетки летят от фильма под меткой
  if (delta < 0 || /^Ставка (снята|вернулась|перенесена)/.test(reason)) {
    coinBusy = Date.now() + 700;
    setTimeout(() => { show(bal); Coins.bump(pill); }, 260);
    if (delta < 0 && settings.sound) Sfx.pay();
    return;
  }
  const count = Math.min(10, Math.max(3, Math.round(delta / 5))), p = from || wheelPoint() || { x: innerWidth / 2, y: innerHeight / 2 };
  coinBusy = Date.now() + 760 + count * 70 + 300;
  let got = 0; // считаем долетевшие: страница подвисла — монетки приходят не по порядку
  Coins.burst(p.x, p.y, face, count, i => {
    show(++got === count ? bal : base + Math.round(delta * got / count));
    if (i === 0) Coins.bump(pill);
    if (!reduceMotion) face.animate([{ scale: '1' }, { scale: '1.12' }, { scale: '1' }], { duration: 200 });
    if (settings.sound) Sfx.coin(i);
  });
}

// ---- подарок под Новый год: коробка в углу, пока сегодня не открыта. giftDay сервер присылает только в сезон, день — по Москве ----
const giftDue = () => Boolean(account.user && state.giftDay && state.giftDay[myPid()] !== new Date(Date.now() + serverOffset + 3 * 3600e3).toISOString().slice(0, 10));
const renderGift = () => { const on = giftDue(); vis($('#giftBtn'), on); if (on) mode('profile'); }; // файл заранее: коробка вылетает сразу
$('#giftBtn').addEventListener('click', () => { Sfx.unlock(); mode('profile', () => openGift()); });
setInterval(() => { // напоминает о себе, но редко
  if (reduceMotion || document.hidden || $('#giftBtn').hidden || document.body.classList.contains('cine')) return;
  $('#giftBtn svg').animate([0, -9, 8, -6, 4, 0].map(a => ({ rotate: `${a}deg` })), { duration: 640, easing: 'ease-in-out' });
}, 8000);

// ---- подсказки: у элементов с data-tt, один плавающий слой поверх страницы ----
const tipEl = $('#tip');
let tipFor = null;
function showTip(el) {
  const text = el.dataset.tt;
  if (!text || el.matches('.really')) return hideTip(); // кнопка уже сама спрашивает
  tipFor = el;
  tipEl.textContent = text;
  vis(tipEl, true);
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  const menu = el.closest('.pop')?.getBoundingClientRect(), below = r.bottom + 8 + h < innerHeight;
  // у меню подсказка стоит сбоку: под строкой она закрыла бы следующую
  const aside = menu && menu.left - w - 8 >= 8;
  tipEl.style.left = `${aside ? menu.left - w - 8 : Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tipEl.style.top = `${aside ? r.top + (r.height - h) / 2 : below ? r.bottom + 8 : r.top - h - 8}px`;
}
function hideTip() { tipFor = null; clearTimeout(tipTimer); vis(tipEl, false); }
let tipTimer = 0;
const tipTarget = e => e.target.closest?.('[data-tt]');
const popFresh = () => performance.now() - popAt < 300; // меню выросло под мышью и само поставило фокус: человек ещё ни на что не показал
// под мышью — с задержкой: подсказка нужна тому, кто остановился, а не тому, кто едет мимо
document.addEventListener('pointerover', e => { const t = tipTarget(e); if (t && t !== tipFor && e.pointerType === 'mouse' && !popFresh()) { clearTimeout(tipTimer); tipTimer = setTimeout(() => { if (t.isConnected) showTip(t); }, 500); } });
document.addEventListener('pointerout', e => { const t = tipTarget(e); if (t && !t.contains(e.relatedTarget)) hideTip(); });
document.addEventListener('focusin', e => { const t = tipTarget(e); if (t?.matches(':focus-visible') && e.target.type !== 'text' && !popFresh()) showTip(t); }); // только с клавиатуры
document.addEventListener('focusout', e => { if (tipTarget(e) === tipFor) hideTip(); });
// на телефоне подсказка открывается и закрывается тапом; у кнопок тап — это уже действие
document.addEventListener('click', e => {
  const t = tipTarget(e);
  if (!t || e.pointerType === 'mouse' || t.matches('button, a')) { hideTip(); return; }
  if (tipFor === t && !tipEl.hidden) hideTip(); else showTip(t);
}, true);
document.addEventListener('scroll', hideTip, true);

// ---- фильтры (общие для комнаты) ----
function renderFilters(locked) {
  const F = state.filters || { on: false, maxRuntime: 0, minYear: 0, genres: [] }, body = $('#filtersBody');
  $('#filtersOn').checked = F.on;
  $('#filtersOn').disabled = locked;
  body.classList.toggle('on', F.on);
  body.classList.toggle('locked', locked);
  if (!F.on) return;
  $$('#fRuntime button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === F.maxRuntime));
  $$('#fYear button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === F.minYear));
  requestAnimationFrame(() => { placeSeg($('#fRuntime')); placeSeg($('#fYear')); });
  const freq = new Map();
  for (const f of state.films) for (const g of f.genres || []) freq.set(g.toLowerCase(), (freq.get(g.toLowerCase()) || 0) + 1);
  const genres = [...new Set([...freq.keys(), ...F.genres])].sort((a, b) => (freq.get(b) || 0) - (freq.get(a) || 0)); // выбранный не прыгает вперёд
  setHTML($('#fGenres'), genres.map(g => `<button class="chip${F.genres.includes(g) ? ' on' : ''}" data-g="${esc(g)}" aria-pressed="${F.genres.includes(g)}">${esc(g)}</button>`).join(''));
  const fit = state.films.filter(matchesFilters).length, noLen = F.maxRuntime ? state.films.filter(f => !f.runtime).length : 0;
  setText($('#filtersNote'), `Подходит ${fit} из ${state.films.length}` + (noLen ? `, у ${noLen} длительность неизвестна` : ''));
}
$('#filtersOn').addEventListener('change', e => saveFilters({ on: e.target.checked }));
$('#fRuntime').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) saveFilters({ maxRuntime: Number(b.dataset.v) }); });
$('#fYear').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) saveFilters({ minYear: Number(b.dataset.v) }); });
$('#fGenres').addEventListener('click', e => {
  const g = e.target.closest('[data-g]')?.dataset.g, cur = state.filters.genres || [];
  if (g) saveFilters({ genres: cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g] });
});

// ---- настройки: всё применяется сразу ----
// окно сбоку: растёт из меню или кнопки, где его позвали (на телефоне — листом снизу), уходит в кнопку
function openSide(sel, by) {
  const el = $(sel), card = el.querySelector('.dlg-card'), menu = by.closest('.pop'), btn = menu?._by || by;
  el.classList.toggle('left', Boolean(btn.closest('.tl')));
  openModal(el);
  el.querySelector('.side-body').scrollTop = 0;
  el._ret = btn; // меню закроется, фокус вернётся на его кнопку
  seedFrom(card, menu?.classList.contains('open') ? menu : btn);
  el._btn = btn;
  placeScene(); // сцена уступает окну место, как панели фильмов
}
for (const sel of ['#settingsModal', '#newsModal']) $(sel)._beforeClose = () => { const el = $(sel); queueMicrotask(placeScene); if (el.contains(document.activeElement)) document.activeElement.blur(); seedFrom(el.querySelector('.dlg-card'), el._btn); };
function openSettings(by) {
  const u = account.user;
  setHTML($('#meFace'), avaHtml(myPid(), u?.name || me.name, prof(myPid()), avatarFor(myPid()), 'ava'));
  Object.assign($('#meFace').dataset, { person: myPid(), name: me.name });
  $('#nickField').hidden = Boolean(u);
  $('#meName').hidden = !u;
  if (u) setHTML($('#meName'), nick(myPid(), u.name));
  $('#setNick').value = me.name;
  $('#loginBtn').hidden = Boolean(u) || !account.discord;
  $('#loginBtn').href = loginUrl();
  $('#logoutBtn').hidden = !u;
  $('#setName').value = state?.name || '';
  $('#setHook').value = '';
  $('#hookBody').classList.remove('on');
  $('#hookBtn').setAttribute('aria-expanded', 'false');
  renderHook();
  $('#deleteRoom').hidden = Boolean(state?.owner && state.owner !== myPid());
  $('#clearHistory').hidden = $('#clearFilms').hidden = !isRoomOwner();
  $('#claimRoom').hidden = Boolean(state?.owner);
  markPalette();
  openSide('#settingsModal', by);
}
function renderHook() {
  setText($('#hookState'), state?.hasWebhook ? 'подключён' : '');
  $('#setHook').placeholder = state?.hasWebhook ? 'Новая ссылка вместо прежней' : 'https://discord.com/api/webhooks/…';
}
$$('[data-settings]').forEach(b => b.addEventListener('click', () => openSettings(b)));
$('#logoutBtn').addEventListener('click', logout);
$('#hookBtn').addEventListener('click', e => {
  const on = $('#hookBody').classList.toggle('on');
  e.currentTarget.setAttribute('aria-expanded', String(on));
  if (on) $('#setHook').focus({ preventScroll: true });
});
const patchRoom = body => api(`/rooms/${roomId}`, { method: 'PATCH', body });
const saved = el => { el.classList.remove('saved'); void el.offsetWidth; el.classList.add('saved'); };
$$('#settingsModal input:not([type="checkbox"])').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') i.blur(); }));
$('#setName').addEventListener('change', async e => {
  const el = e.target, name = el.value.trim();
  if (!name || name === state.name) { el.value = state.name; return; }
  try { await patchRoom({ name }); saved(el); } catch (err) { el.value = state.name; toast(err.message, true); }
});
$('#setNick').addEventListener('change', e => {
  const name = e.target.value.trim();
  if (!name || name === me.name) { e.target.value = me.name; return; }
  me.name = name; ls.set('name', name);
  connect(); // сервер узнаёт имя при подключении
  setHTML($('#meFace'), avaHtml(myPid(), name, prof(myPid()), '', 'ava'));
  saved(e.target);
});
// музыка на старте прокрута: выключатель, под ним поле для ссылки на другой трек
function renderStart() {
  const t = state?.startTrack;
  $('#startOn').checked = Boolean(t); $('#startBody').classList.toggle('on', Boolean(t));
  $('#startUrl').placeholder = t ? t.title : '';
}
async function setStart(startTrack) {
  try { await patchRoom({ startTrack }); } catch (err) { toast(err.message, true); }
  $('#startUrl').value = '';
}
$('#startOn').addEventListener('change', e => setStart(e.target.checked));
$('#startUrl').addEventListener('change', async e => { const el = e.target, url = el.value.trim(); if (url) { await setStart(url); saved(el); } });
$('#setHook').addEventListener('change', async e => {
  const webhook = e.target.value.trim();
  if (!webhook) return;
  try { await patchRoom({ webhook }); state.hasWebhook = true; e.target.value = ''; renderHook(); saved($('#hookState')); }
  catch (err) { toast(err.message, true); }
});
// личные выключатели
const bindOn = (sel, key, after) => { $(sel).checked = settings[key]; $(sel).addEventListener('change', e => { settings[key] = e.target.checked; ls.set(key, e.target.checked); after?.(e.target.checked); }); };
bindOn('#soundOn', 'sound', on => { if (!on) Sfx.songFade(0.3); }); // выключили посреди заставки финала — её музыка уходит
bindOn('#musicOn', 'music', on => { if (!on) Sfx.spinStop(); });
bindOn('#flyChatOn', 'flyChat');
bindOn('#liteOn', 'lite', setLite);
// снег и гирлянда: выключатель есть только в сезон
$('#snowWrap').hidden = !inSeason;
$('#snowOn').checked = newYear();
$('#snowOn').addEventListener('change', e => { ls.set('snow', e.target.checked); season.on(newYear()); });
// выключатели комнаты
$('#fairOn').addEventListener('change', e => {
  state.fair = e.target.checked;
  syncWheel(); render();
  patchRoom({ fair: state.fair }).catch(err => toast(err.message, true));
});
for (const [sel, key] of [['#addLockOn', 'addLock'], ['#spinLockOn', 'spinLock']]) $(sel).addEventListener('change', e => {
  patchRoom({ [key]: e.target.checked, cid: me.cid }).catch(err => { e.target.checked = !e.target.checked; toast(err.message, true); });
});
// создатель: дотянуть постеры, которых нет, и заново загрузить картинки, не открывшиеся у себя
$('#postersBtn').addEventListener('click', async e => {
  const b = e.currentTarget, label = b.textContent;
  b.disabled = true;
  b.textContent = 'Ищу постеры…';
  wheel.reloadFailed();
  $$('img.img-lost').forEach(img => {
    const base = img.src.replace(/[?&]r=\d+$/, '');
    img.classList.remove('img-lost'); img.dataset.retry = '0';
    img.src = `${base}${base.includes('?') ? '&' : '?'}r=${Date.now() % 1e5}`;
  });
  let text = label;
  try {
    const r = await api(`/rooms/${roomId}/posters`, { method: 'POST', body: { cid: me.cid } });
    text = !r.missing ? 'Все постеры на месте' : `Нашлось ${r.found} из ${r.missing}`;
  } catch (err) { toast(err.message, true); }
  b.disabled = false;
  b.textContent = text;
  setTimeout(() => { b.textContent = label; }, 4000);
});
$('#claimRoom').addEventListener('click', async () => {
  try { await api(`/rooms/${roomId}/claim`, { method: 'POST', body: { cid: me.cid } }); $('#claimRoom').hidden = true; toast('Теперь вы создатель комнаты'); }
  catch (e) { toast(e.message, true); }
});
const clearRoom = what => api(`/rooms/${roomId}/clear`, { method: 'POST', body: { what, cid: me.cid } }).catch(e => toast(e.message, true));
askTwice($('#clearHistory'), 'Очистить у всех?', () => clearRoom('history'));
askTwice($('#clearFilms'), 'Удалить у всех?', () => clearRoom('films'));
askTwice($('#deleteRoom'), 'Удалить навсегда, с фильмами и историей?', async () => {
  try {
    await api(`/rooms/${roomId}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' });
    ls.set('rooms', ls.get('rooms', []).filter(r => r.id !== roomId));
    location.href = '/';
  } catch (e) { toast(e.message, true); }
});

// ---- источник карточек фильмов: Кинопоиск или TMDB ----
const providerNote = () => (provider === 'kinopoisk' ? 'По одному на строку, постеры и описания с Кинопоиска'
  : provider === 'tmdb' ? 'По одному на строку, постеры и описания из TMDB' : 'По одному на строку, без постеров: поиск на сервере не настроен');
// источник выбирается на комнату, поэтому подпись и поиск идут за состоянием
function syncProvider() {
  if (!state?.provider) return;
  provider = state.provider;
  $('#providerNote').textContent = providerNote();
  $('#srcCtl').hidden = (state.providers || []).length < 2;
  $$('#srcSeg button').forEach(b => b.classList.toggle('on', b.dataset.src === state.provider));
  placeSeg($('#srcSeg'));
}
$('#srcSeg').addEventListener('click', async e => {
  const b = e.target.closest('[data-src]');
  if (!b || b.dataset.src === state?.provider) return;
  state.provider = b.dataset.src;
  syncProvider();
  try { await patchRoom({ provider: b.dataset.src, cid: me.cid }); }
  catch (err) { toast(err.message, true); }
});

// ---- первый вход: имя гостя или Discord ----
$('#gamesLink').href = '/r/' + roomId + '/games';
const drawNameFace = () => setHTML($('#nameFace'), avaHtml('', $('#nameInput').value.trim() || '?', {}, '', 'ava'));
function askName() {
  $('.discord-login').hidden = !account.discord;
  $('.discord-login').href = loginUrl();
  drawNameFace();
  openModal('#nameModal');
  setTimeout(() => $('#nameInput').focus({ preventScroll: true }), 120);
}
$('#nameInput').addEventListener('input', drawNameFace);
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  me.name = $('#nameInput').value.trim().slice(0, 32);
  if (!me.name) return;
  ls.set('name', me.name);
  closeModal('#nameModal');
  connect();
});

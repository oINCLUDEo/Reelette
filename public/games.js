'use strict';
// «Во что играем» — общий список игр комнаты (/r/<id>/games). Данные и синхронизация — как у колеса: /api/rooms/<id> и SSE.
const $ = s => document.querySelector(s);
// меняем разметку, только если она правда изменилась: комната шлёт состояние на любое событие (музыка, чат)
const setHTML = (el, html) => { if (el.__html !== html) { el.innerHTML = html; el.__html = html; } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ls = {
  get(k, d) { try { const v = localStorage.getItem('kk_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kk_' + k, JSON.stringify(v)); } catch {} },
};
const pimg = u => (/^https:\/\//.test(u || '') ? '/img?u=' + encodeURIComponent(u) : '');
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}
function toast(text, bad = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 220); }, 3200);
}

const STATUS = { want: 'Хотим', playing: 'Играем', done: 'Прошли', dropped: 'Забросили' };
const FORMATS = { coop: 'Кооп', online: 'По сети', free: 'Бесплатные' };
const roomId = location.pathname.split('/')[2];
const me = { name: ls.get('name', '') || 'Гость', cid: ls.get('cid', ''), pid: '' };
if (!me.cid) { me.cid = Math.random().toString(36).slice(2, 12); ls.set('cid', me.cid); }
const ident = () => ({ cid: me.cid, by: me.name });
let state = null;
let view = { status: 'all', fmt: new Set(), sort: ls.get('gSort', 'wants') };
if (!['wants', 'reviews', 'live'].includes(view.sort)) view.sort = 'wants';
let openId = null;

$('#backLink').href = '/r/' + roomId;
// без движения: системная настройка или лёгкий режим комнаты (app.js) — трейлеры тогда не играют
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || ls.get('lite', false);

// короткий трейлер Steam при наведении мышью на обложку; грузится только по наведению
const grid = $('#grid');
grid.addEventListener('pointerover', e => {
  const c = e.target.closest('.gc-cover[data-trailer]');
  if (!c || e.pointerType !== 'mouse' || calm() || c.querySelector('video')) return;
  const v = document.createElement('video');
  Object.assign(v, { src: c.dataset.trailer, muted: true, loop: true, playsInline: true, autoplay: true });
  v.addEventListener('playing', () => v.classList.add('on'), { once: true });
  c.append(v);
});
grid.addEventListener('pointerout', e => {
  const c = e.target.closest('.gc-cover');
  if (c && !c.contains(e.relatedTarget)) c.querySelector('video')?.remove();
});

// plural — из wheel.js (подключён раньше)
const avatar = p => (p.avatar
  ? `<img src="${esc(pimg(p.avatar))}" alt="" title="${esc(p.name)}">`
  : `<i title="${esc(p.name)}">${esc((p.name || '?').slice(0, 1).toUpperCase())}</i>`);
const faces = list => (list.length ? `<span class="faces">${list.slice(0, 4).map(avatar).join('')}${list.length > 4 ? `<i>+${list.length - 4}</i>` : ''}</span>` : '');
const has = (list, pid) => list.some(v => v.id === pid);
const tags = g => [
  g.coop && 'Кооп', g.online && !g.coop && 'По сети', !g.coop && !g.online && g.multi && 'Мультиплеер',
  g.players && `до ${g.players} ${plural(g.players, 'игрока', 'игроков', 'игроков')}`,
  g.free ? 'Бесплатно' : g.price,
].filter(Boolean);
const fits = g => (view.status === 'all' || g.status === view.status)
  && (!view.fmt.has('coop') || g.coop) && (!view.fmt.has('online') || g.online) && (!view.fmt.has('free') || g.free);

function render() {
  const games = state.games || [];
  $('#roomName').textContent = state.name;
  document.title = `Во что играем · ${state.name}`;
  const playing = games.filter(g => g.status === 'playing').length;
  $('#stats').textContent = games.length
    ? `${games.length} ${plural(games.length, 'игра', 'игры', 'игр')}${playing ? ` · ${playing} в процессе` : ''}`
    : '';

  const counts = { all: games.length };
  for (const k in STATUS) counts[k] = games.filter(g => g.status === k).length;
  setHTML($('#statusSeg'), ['all', ...Object.keys(STATUS)].map(k =>
    `<button role="tab" data-st="${k}" aria-selected="${view.status === k}">${k === 'all' ? 'Все' : STATUS[k]}<b>${counts[k]}</b></button>`).join(''));
  setHTML($('#formatChips'), Object.entries(FORMATS).map(([k, t]) =>
    `<button data-fmt="${k}" aria-pressed="${view.fmt.has(k)}">${t}</button>`).join(''));

  setHTML($('#sortSeg'), Object.entries(SORT_LABELS).map(([k, t]) => `<button data-sort="${k}" aria-pressed="${view.sort === k}">${t}</button>`).join(''));
  // по умолчанию сверху то, чего хочет больше людей; при равенстве — свежее
  const list = games.filter(fits).sort(SORTS[view.sort]);
  setHTML($('#grid'), list.map(card).join(''));
  const empty = $('#empty');
  empty.hidden = list.length > 0;
  empty.textContent = games.length ? 'Под эти фильтры ничего не подходит.' : 'Список пуст. Найдите первую игру в поиске выше.';
  if (openId) renderSheet();
  syncSpin();
}

const nf = new Intl.NumberFormat('ru', { notation: 'compact', maximumFractionDigits: 1 });
const rvClass = p => (p >= 80 ? 'good' : p >= 50 ? 'mid' : 'bad');
// строка живых данных Steam: отзывы и онлайн (server.js steamMeta, steamLive)
const stats = (g, long) => [
  g.reviews && `<span class="rv ${rvClass(g.reviews.pct)}">${g.reviews.pct}%</span>${long ? ` положительных из ${g.reviews.total.toLocaleString('ru')}` : ' отзывов'}`,
  g.live != null && g.appid && `<span class="live${g.live ? '' : ' off'}"></span>${g.live ? nf.format(g.live) : 'никто не'} ${long ? 'играют сейчас' : 'онлайн'}`,
].filter(Boolean).join('<i class="dot"></i>');
const SORTS = {
  wants: (a, b) => b.wants.length - a.wants.length || b.addedAt - a.addedAt,
  reviews: (a, b) => (b.reviews?.pct ?? -1) - (a.reviews?.pct ?? -1) || b.addedAt - a.addedAt,
  live: (a, b) => (b.live ?? -1) - (a.live ?? -1) || b.addedAt - a.addedAt,
};
const SORT_LABELS = { wants: 'По «Хочу»', reviews: 'По отзывам', live: 'По онлайну' };
// вертикальная обложка 600×900 есть не у всех игр: без неё — широкая шапка, обрезанная по центру
const posterOf = g => g.poster || g.cover;

function card(g) {
  const want = has(g.wants, me.pid), st = stats(g);
  return `<article class="gc" data-id="${g.id}">
    <button class="gc-cover" data-open="${g.id}" ${g.trailer ? `data-trailer="${esc(g.trailer)}"` : ''} aria-label="Подробнее: ${esc(g.title)}">
      ${posterOf(g) ? `<img src="${esc(pimg(posterOf(g)))}" alt="" loading="lazy">` : `<span class="gc-ph">${esc(g.title.slice(0, 1))}</span>`}
      <span class="gc-st st-${g.status}">${STATUS[g.status]}</span>
    </button>
    <div class="gc-body">
      <h3><button data-open="${g.id}">${esc(g.title)}</button></h3>
      <p class="gc-meta">${tags(g).map(esc).join(' · ') || '&nbsp;'}</p>
      ${st ? `<p class="gc-stats">${st}</p>` : ''}
      <div class="gc-foot">
        <button class="gp-tog${want ? ' on' : ''}" data-want="1" data-id="${g.id}" aria-pressed="${want}">Хочу${g.wants.length ? `<b>${g.wants.length}</b>` : ''}</button>
        ${faces(g.wants)}
      </div>
    </div>
  </article>`;
}

function renderSheet() {
  const g = (state.games || []).find(x => x.id === openId);
  if (!g) { $('#sheet').close(); return; }
  const canDel = state.owner === me.pid || g.addedById === me.pid;
  const people = (list, none) => (list.length ? `<span class="sh-people">${list.map(p => `<span>${avatar(p)}${esc(p.name)}</span>`).join('')}</span>` : `<span class="sh-none">${none}</span>`);
  setHTML($('#sheetBody'), `
    <button class="sh-x" id="shClose" aria-label="Закрыть"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    ${g.trailer && !calm() ? `<video class="sh-cover" src="${esc(g.trailer)}" poster="${esc(pimg(g.cover))}" autoplay muted loop playsinline></video>`
      : g.cover ? `<img class="sh-cover" src="${esc(pimg(g.cover))}" alt="">` : ''}
    <h2 id="shTitle">${esc(g.title)}</h2>
    <p class="sh-meta">${[...tags(g), ...g.genres].map(esc).join(' · ')}</p>
    ${stats(g, true) ? `<p class="sh-stats">${stats(g, true)}</p>` : ''}
    ${g.desc ? `<p class="sh-desc">${esc(g.desc)}</p>` : ''}
    <div class="sh-block"><span class="sh-label">Статус</span>
      <div class="gp-seg sm">${Object.entries(STATUS).map(([k, t]) => `<button data-set-st="${k}" aria-pressed="${g.status === k}">${t}</button>`).join('')}</div></div>
    <div class="sh-block"><span class="sh-label">Сколько игроков</span>
      <div class="sh-step"><button data-pl="-1" aria-label="Меньше">−</button><b>${g.players ? `до ${g.players}` : 'не указано'}</b><button data-pl="1" aria-label="Больше">+</button></div></div>
    <div class="sh-block"><span class="sh-label">Хотят играть</span>${people(g.wants, 'пока никто')}</div>
    <p class="sh-by">Добавил(а) ${esc(g.addedBy)}</p>
    <div class="sh-actions">
      ${g.url ? `<a class="gp-btn" href="${esc(g.url)}" target="_blank" rel="noopener">Открыть в Steam</a>` : ''}
      ${canDel ? '<button class="gp-btn ghosty" id="shDel">Удалить</button>' : ''}
    </div>`);
}

// ---------- действия ----------
async function act(fn) { try { await fn(); } catch (e) { toast(e.message, true); } }
document.addEventListener('click', e => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.st) { view.status = t.dataset.st; render(); return; }
  if (t.dataset.sort) { view.sort = t.dataset.sort; ls.set('gSort', view.sort); render(); return; }
  if (t.dataset.fmt) { view.fmt.has(t.dataset.fmt) ? view.fmt.delete(t.dataset.fmt) : view.fmt.add(t.dataset.fmt); render(); return; }
  if (t.dataset.open) { openId = t.dataset.open; renderSheet(); $('#sheet').showModal(); return; }
  if (t.dataset.want) return act(() => api(`/rooms/${roomId}/games/${t.dataset.id}/want`, { method: 'POST', body: ident() }));
  if (t.id === 'shClose') { $('#sheet').close(); return; }
  if (t.dataset.setSt) return act(() => api(`/rooms/${roomId}/games/${openId}`, { method: 'PATCH', body: { status: t.dataset.setSt, ...ident() } }));
  if (t.dataset.pl) {
    const g = state.games.find(x => x.id === openId);
    // от «не указано» плюс сразу ставит 2: меньше для совместной игры не бывает
    const next = g.players ? g.players + Number(t.dataset.pl) : (t.dataset.pl > 0 ? 2 : 0);
    return act(() => api(`/rooms/${roomId}/games/${openId}`, { method: 'PATCH', body: { players: next < 2 ? 0 : next, ...ident() } }));
  }
  if (t.id === 'shDel') {
    const g = state.games.find(x => x.id === openId);
    if (!confirm(`Удалить «${g.title}» из списка?`)) return;
    return act(async () => { await api(`/rooms/${roomId}/games/${openId}?cid=${encodeURIComponent(me.cid)}`, { method: 'DELETE' }); $('#sheet').close(); toast('Игра удалена'); });
  }
  if (t.dataset.pcgw) return addGame({ pcgw: t.dataset.pcgw });
  if (t.dataset.add !== undefined) addGame(t.dataset.add ? { appid: Number(t.dataset.add) } : { title: $('#q').value.trim() });
});
$('#sheet').addEventListener('close', () => { openId = null; });
// клик по затемнению вокруг шторки закрывает её
$('#sheet').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ---------- поиск и добавление ----------
const q = $('#q'), results = $('#results');
let qTimer = null, qSeq = 0;
function showResults(html) {
  results.innerHTML = html;
  results.hidden = !html;
  q.setAttribute('aria-expanded', String(!results.hidden));
}
q.addEventListener('input', () => {
  clearTimeout(qTimer);
  const text = q.value.trim();
  if (text.length < 2) { showResults(''); return; }
  qTimer = setTimeout(async () => {
    const seq = ++qSeq;
    showResults('<p class="gr-note">Ищем…</p>');
    // Steam и PCGamingWiki (игры не из Steam) — параллельно; один не ответил — показываем другой
    const [st, pw] = await Promise.allSettled([api('/steam?q=' + encodeURIComponent(text)), api('/pcgw?q=' + encodeURIComponent(text))]);
    if (seq !== qSeq) return;
    const steam = st.value?.results || [];
    const nrm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const inSteam = new Set(steam.map(x => nrm(x.title)));
    const other = (pw.value?.results || []).filter(x => !inSteam.has(nrm(x.title)));
    const inList = new Set((state?.games || []).map(g => g.appid).filter(Boolean));
    const titles = new Set((state?.games || []).map(g => nrm(g.title)));
    const row = (attr, x, has, sub) => `<button role="option" class="gr" ${attr} ${has ? 'disabled' : ''}>
          ${x.cover ? `<img src="${esc(pimg(x.cover))}" alt="">` : '<span></span>'}
          <span class="gr-t">${esc(x.title)}<small>${has ? 'Уже в списке' : esc(sub)}</small></span></button>`;
    showResults(
      (st.status === 'rejected' ? `<p class="gr-note">${esc(st.reason.message)}</p>` : '')
      + steam.map(x => row(`data-add="${x.appid}"`, x, inList.has(x.appid), x.price)).join('')
      + (other.length ? '<p class="gr-group">Не из Steam</p>' : '')
      + other.map(x => row(`data-pcgw="${esc(x.pcgw)}"`, x, titles.has(nrm(x.title)), 'PCGamingWiki')).join('')
      + `<button role="option" class="gr gr-manual" data-add="">Добавить «${esc(text)}» просто по названию</button>`);
  }, 300);
});
q.addEventListener('keydown', e => {
  if (e.key === 'Escape') { q.value = ''; showResults(''); }
  if (e.key === 'Enter') { e.preventDefault(); results.querySelector('.gr:not(:disabled)')?.click(); }
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('.gp-add')) showResults(''); });

async function addGame(body) {
  showResults('<p class="gr-note">Добавляем…</p>');
  try {
    await api(`/rooms/${roomId}/games`, { method: 'POST', body: { ...body, ...ident() } });
    q.value = ''; showResults('');
    view.status = 'all'; render();
  } catch (e) { showResults(''); toast(e.message, true); }
}

// ---------- колесо игр — только выбывание (server.js gameStep): сектор — шанс вылететь, последняя оставшаяся идёт в «Играем».
// Результат выбирает сервер, здесь только анимация, как в комнате (app.js runSpin) ----------
let serverOffset = 0, runningSid = null, doneSid = null;
const wheel = new Wheel($('#wheel'), {
  hubButton: true,
  onCurrent: it => { if (runningSid) setHTML($('#spinNow'), `<span>Под стрелкой</span><b>${esc(it?.title || '')}</b>`); },
});
// шанс выжить как у фильма с голосами (server.js gameWeight): +25 % за каждое «Хочу», засчитывается до rules.cap;
// сектор на колесе обратен ему (server.js elimWeights): чем больше «Хочу», тем уже сектор
const gWeight = g => 1 + 0.25 * Math.min(state.rules?.cap || 4, g.wants.length);
const elimW = list => { const sum = list.reduce((a, g) => a + 1 / gWeight(g), 0) || 1; return g => (1 / gWeight(g) / sum) * 100; };
const wheelItem = (g, weight) => ({ id: g.id, title: g.title, poster: pimg(posterOf(g)), weight, color: '' });
const byId = id => (state.games || []).find(g => g.id === id);
// на колесе: участники идущей серии без вылетевших, иначе все «Хотим»
const wheelList = () => {
  const S = state.gameSeries;
  return S ? S.ids.filter(id => !S.out.includes(id)).map(byId).filter(Boolean) : (state.games || []).filter(g => g.status === 'want');
};

function syncSpin() {
  const sp = state.gameSpin;
  if (sp && sp.sid !== runningSid && sp.sid !== doneSid) {
    runningSid = sp.sid;
    wheel.setItems(sp.snapshot.filter(s => byId(s.id)).map(s => wheelItem(byId(s.id), s.weight)), { snap: true });
    const elapsed = Date.now() + serverOffset - sp.startedAt;
    const live = elapsed < sp.duration * 1000;
    wheel.spin(sp, state.gameAngle, elapsed, () => {
      if (live) wheel.land();
      // итог с сервера приходит чуть позже: до него колесо не должно отпрыгнуть на старый угол
      state.gameAngle = Wheel.endAngle(sp);
      doneSid = sp.sid; runningSid = null;
      updateHub();
    });
  }
  if (!runningSid) {
    const list = wheelList(), w = elimW(list);
    wheel.setItems(list.map(g => wheelItem(g, w(g))));
    wheel.setAngle(state.gameAngle);
  }
  updateHub();
  renderHistory();
}
function updateHub() {
  const S = state.gameSeries, n = wheelList().length;
  $('#spinBtn').disabled = Boolean(S || runningSid) || n < 2;
  $('#hubSub').textContent = S ? `осталось ${n}` : n < 2 ? 'нужно 2 игры' : `${n} ${plural(n, 'игра', 'игры', 'игр')}`;
  setHTML($('#spinLeft'), S ? `Осталось <b>${n}</b> из ${S.ids.length}` : '');
}
$('#spinBtn').addEventListener('click', () => {
  $('#spinBtn').disabled = true;
  api(`/rooms/${roomId}/games/spin`, { method: 'POST', body: ident() }).catch(e => { toast(e.message, true); updateHub(); });
});
const gameLink = g => `<button data-open="${g.id}">${esc(g.title)}</button>`;
function showOut(g) { setHTML($('#spinNow'), `<span>Вылетела</span><b class="out">${esc(g.title)}</b>`); }
function showWin(g, by) {
  setHTML($('#spinNow'), `<span>Победила${by ? ` · крутил(а) ${esc(by)}` : ''}</span><b>${gameLink(g)}</b>`);
}
// история: что выпадало и когда; «×3» — сколько раз игра уже побеждала
function renderHistory() {
  const H = state.gameHistory || [];
  const times = H.reduce((m, h) => m.set(h.gid, (m.get(h.gid) || 0) + 1), new Map());
  const date = at => new Date(at).toLocaleDateString('ru', { day: 'numeric', month: 'short' });
  setHTML($('#spinHist'), H.length ? `<span class="sh-label">Выпадало</span><ol>${H.slice(0, 6).map(h => {
    const g = byId(h.gid);
    return `<li>${g ? gameLink(g) : `<span>${esc(h.title)}</span>`}${times.get(h.gid) > 1 ? `<i>×${times.get(h.gid)}</i>` : ''}<small>${date(h.at)}${h.by ? ` · ${esc(h.by)}` : ''}</small></li>`;
  }).join('')}</ol>` : '');
}

// ---------- загрузка и синхронизация ----------
(async () => {
  try {
    const { user } = await api('/me');
    if (user) { me.name = user.name; me.pid = 'd' + user.id; }
  } catch {}
  me.pid ||= 'g' + me.cid;
  const es = new EventSource(`/api/rooms/${roomId}/events?name=${encodeURIComponent(me.name)}&cid=${me.cid}`);
  es.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.now) serverOffset = msg.now - Date.now();
    if (msg.type === 'state') { state = msg.state; render(); }
    if (msg.type === 'gameResult' && msg.game) showWin(msg.game, msg.by);
    if (msg.type === 'gameOut' && msg.game) showOut(msg.game);
    if (msg.type === 'deleted') { es.close(); toast('Комнату удалили', true); }
  };
  es.onerror = () => { if (!state) api(`/rooms/${roomId}`).then(s => { state = s; render(); }).catch(e => { es.close(); $('#empty').hidden = false; $('#empty').textContent = e.message; }); };
})();

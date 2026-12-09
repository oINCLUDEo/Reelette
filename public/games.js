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
let view = { status: 'all', fmt: new Set() };
let openId = null;

$('#backLink').href = '/r/' + roomId;

const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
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

  // сверху то, чего хочет больше людей, при равенстве — свежее
  const list = games.filter(fits).sort((a, b) => b.wants.length - a.wants.length || b.addedAt - a.addedAt);
  setHTML($('#grid'), list.map(card).join(''));
  const empty = $('#empty');
  empty.hidden = list.length > 0;
  empty.textContent = games.length ? 'Под эти фильтры ничего не подходит.' : 'Список пуст. Найдите первую игру в поиске выше.';
  if (openId) renderSheet();
}

function card(g) {
  const want = has(g.wants, me.pid), own = has(g.owns, me.pid);
  return `<article class="gc" data-id="${g.id}">
    <button class="gc-cover" data-open="${g.id}" aria-label="Подробнее: ${esc(g.title)}">
      ${g.cover ? `<img src="${esc(pimg(g.cover))}" alt="" loading="lazy">` : `<span class="gc-ph">${esc(g.title.slice(0, 1))}</span>`}
      <span class="gc-st st-${g.status}">${STATUS[g.status]}</span>
    </button>
    <div class="gc-body">
      <h3><button data-open="${g.id}">${esc(g.title)}</button></h3>
      <p class="gc-meta">${tags(g).map(esc).join(' · ') || '&nbsp;'}</p>
      <div class="gc-foot">
        <button class="gp-tog${want ? ' on' : ''}" data-mark="want" data-id="${g.id}" aria-pressed="${want}">Хочу${g.wants.length ? `<b>${g.wants.length}</b>` : ''}</button>
        <button class="gp-tog ghosty${own ? ' on' : ''}" data-mark="own" data-id="${g.id}" aria-pressed="${own}">${own ? 'Есть у меня' : 'Есть?'}</button>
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
    ${g.cover ? `<img class="sh-cover" src="${esc(pimg(g.cover))}" alt="">` : ''}
    <h2 id="shTitle">${esc(g.title)}</h2>
    <p class="sh-meta">${[...tags(g), ...g.genres].map(esc).join(' · ')}</p>
    ${g.desc ? `<p class="sh-desc">${esc(g.desc)}</p>` : ''}
    <div class="sh-block"><span class="sh-label">Статус</span>
      <div class="gp-seg sm">${Object.entries(STATUS).map(([k, t]) => `<button data-set-st="${k}" aria-pressed="${g.status === k}">${t}</button>`).join('')}</div></div>
    <div class="sh-block"><span class="sh-label">Сколько игроков</span>
      <div class="sh-step"><button data-pl="-1" aria-label="Меньше">−</button><b>${g.players ? `до ${g.players}` : 'не указано'}</b><button data-pl="1" aria-label="Больше">+</button></div></div>
    <div class="sh-block"><span class="sh-label">Хотят играть</span>${people(g.wants, 'пока никто')}</div>
    <div class="sh-block"><span class="sh-label">Есть у</span>${people(g.owns, 'никто не отметил')}</div>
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
  if (t.dataset.fmt) { view.fmt.has(t.dataset.fmt) ? view.fmt.delete(t.dataset.fmt) : view.fmt.add(t.dataset.fmt); render(); return; }
  if (t.dataset.open) { openId = t.dataset.open; renderSheet(); $('#sheet').showModal(); return; }
  if (t.dataset.mark) return act(() => api(`/rooms/${roomId}/games/${t.dataset.id}/${t.dataset.mark}`, { method: 'POST', body: ident() }));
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
    showResults('<p class="gr-note">Ищем в Steam…</p>');
    let list = [], err = '';
    try { list = (await api('/steam?q=' + encodeURIComponent(text))).results; } catch (e) { err = e.message; }
    if (seq !== qSeq) return;
    const inList = new Set((state?.games || []).map(g => g.appid));
    showResults(
      (err ? `<p class="gr-note">${esc(err)}</p>` : '')
      + list.map(x => `<button role="option" class="gr" data-add="${x.appid}" ${inList.has(x.appid) ? 'disabled' : ''}>
          ${x.cover ? `<img src="${esc(pimg(x.cover))}" alt="">` : '<span></span>'}
          <span class="gr-t">${esc(x.title)}<small>${inList.has(x.appid) ? 'Уже в списке' : esc(x.price)}</small></span></button>`).join('')
      + `<button role="option" class="gr gr-manual" data-add="">Добавить «${esc(text)}» без Steam</button>`);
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
    if (msg.type === 'state') { state = msg.state; render(); }
    if (msg.type === 'deleted') { es.close(); toast('Комнату удалили', true); }
  };
  es.onerror = () => { if (!state) api(`/rooms/${roomId}`).then(s => { state = s; render(); }).catch(e => { es.close(); $('#empty').hidden = false; $('#empty').textContent = e.message; }); };
})();

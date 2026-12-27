'use strict';
// Смотрим выпавший фильм прямо на сайте. Грузится по требованию (mode('watch') в room.js), стили — modes/watch.css, каркас — #watchModal в room.html.
// Сначала Kodik: плеер встраиваем страницей find-player, Kodik сам подписывает домен, ключ не нужен; что в базе есть
// (озвучки, качество, сериал ли), спрашиваем у сервера через kodikwrapper. Без своего токена в Kodik только аниме,
// поэтому для остального — выбор источника: RUTUBE (ролики по названию находит сервер) или VK Видео (человек вставляет ссылку).
let watchId = null, watchFilm = null, watchKodik = null;
$('#watchModal')._afterClose = () => { watchId = null; $('#watchFrame').innerHTML = ''; }; // закрытый плеер не играет, даже если ответ пришёл позже
const filmById = id => state?.films.find(f => f.id === id) || state?.history.find(h => h.film.id === id)?.film;
const SOURCES = { rutube: 'RUTUBE', vk: 'VK Видео' };
// Из ссылки берём только номер ролика и собираем адреса сами: в окно попадает лишь rutube.ru или vkvideo.ru
function watchLink(s) {
  s = String(s || '').trim();
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m)\./, '');
  if (host === 'rutube.ru') {
    const id = u.pathname.match(/^\/(?:video\/(?:private\/)?|play\/embed\/|shorts\/)([0-9a-f]{32})/i)?.[1]?.toLowerCase();
    const p = u.searchParams.get('p'), key = p ? `?p=${encodeURIComponent(p)}` : ''; // закрытый ролик открывается только с ключом
    return id ? { src: 'rutube', url: `https://rutube.ru/video/${p ? 'private/' : ''}${id}/${key}`, embed: `https://rutube.ru/play/embed/${id}${key}` } : null;
  }
  if (!/^(vk\.com|vk\.ru|vkvideo\.ru)$/.test(host)) return null;
  // video-123_456 бывает в пути, в ?z= и в подборках; ссылка из кода встраивания — oid и id отдельно
  const m = (u.pathname + u.search).match(/(?:video|clip)(-?\d+)_(\d+)/);
  const oid = m ? m[1] : u.searchParams.get('oid'), id = m ? m[2] : u.searchParams.get('id'), hash = u.searchParams.get('hash');
  if (!/^-?\d+$/.test(oid) || !/^\d+$/.test(id)) return null;
  return { src: 'vk', url: `https://vkvideo.ru/video${oid}_${id}`, embed: `https://vkvideo.ru/video_ext.php?${new URLSearchParams({ oid, id, hd: 2, autoplay: 1, ...(hash && { hash }) })}` };
}
async function openWatch(id, by, link) {
  const f = filmById(id);
  if (!f) return;
  watchId = id; watchFilm = f; watchKodik = null;
  $('#watchLabel').textContent = by ? `Включает ${by}` : f.year || '';
  $('#watchTitle').textContent = f.title;
  $('#watchBar').innerHTML = '';
  $('#watchAll').hidden = true;
  delete $('#watchAll').dataset.link;
  openModal('#watchModal');
  // включили всем ролик с RUTUBE или VK: сразу он, Kodik не спрашиваем
  const L = link && watchLink(link);
  if (L) return playLink(L, by);
  // ролик с YouTube смотрим плеером YouTube, Kodik тут не нужен; «Включить всем» работает так же
  if (f.source === 'youtube') {
    $('#watchFrame').innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(f.sourceId.slice(3))}?autoplay=1&rel=0&playsinline=1" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    $('#watchBar').innerHTML = `<a href="${esc(f.url)}" target="_blank" rel="noopener">Открыть на YouTube</a>`;
    $('#watchAll').dataset.film = f.id;
    $('#watchAll').hidden = Boolean(by);
    return;
  }
  $('#watchFrame').innerHTML = '<div class="watch-msg">Ищем фильм</div>';
  let data;
  try {
    data = await api(`/rooms/${roomId}/kodik/${id}?cid=${encodeURIComponent(me.cid)}`);
  } catch {
    if (watchId === id) pickSource('Kodik не ответил');
    return;
  }
  if (watchId !== id) return; // пока искали, открыли другой фильм
  // без номера Кинопоиска или IMDb Kodik фильм не найдёт; пустой поиск или found: false значит, что фильма там нет
  if (data.find && data.found !== false && !(data.api && !data.items?.length)) { watchKodik = data; renderKodik(by); } else pickSource('В Kodik его нет');
}
function renderKodik(by) {
  const f = watchFilm, items = watchKodik.items || [];
  $('#watchFrame').innerHTML = `<iframe src="https://kodikplayer.com/find-player?${new URLSearchParams(watchKodik.find)}" allow="autoplay *; fullscreen *; encrypted-media *" allowfullscreen></iframe>`;
  // озвучку и серию переключает сам плеер, здесь — что в нём есть
  const serial = items.find(i => i.serial), bar = [];
  if (items.length) bar.push(`<span>В плеере: ${items.slice(0, 6).map(i => esc([i.translation, i.subs && 'субтитры', i.quality].filter(Boolean).join(' '))).join(', ')}</span>`);
  if (serial) bar.push(`<span>${[serial.seasons && `${serial.seasons} ${plural(serial.seasons, 'сезон', 'сезона', 'сезонов')}`, serial.episodes && `${serial.episodes} ${plural(serial.episodes, 'серия', 'серии', 'серий')}`].filter(Boolean).join(', ') || 'Сериал'}</span>`);
  bar.push(`<a href="${esc(kpUrl(f))}" target="_blank" rel="noopener">Кинопоиск</a>`, '<button type="button" data-pick>Другой источник</button>');
  $('#watchBar').innerHTML = bar.join('');
  $('#watchAll').dataset.film = f.id;
  delete $('#watchAll').dataset.link;
  $('#watchAll').hidden = Boolean(by);
}
// где смотреть: Kodik, если фильм там есть, RUTUBE, VK Видео и Кинопоиск
function pickSource(note) {
  const f = watchFilm;
  $('#watchFrame').innerHTML = `<div class="watch-card fx"><h3>Где смотреть${note ? `<span>${esc(note)}</span>` : ''}</h3>${watchKodik ? '<button type="button" class="mi" data-src="kodik">Kodik</button>' : ''}${Object.entries(SOURCES).map(([k, n]) => `<button type="button" class="mi" data-src="${k}">${n}</button>`).join('')}<a class="mi" href="${esc(kpUrl(f))}" target="_blank" rel="noopener">Кинопоиск</a></div>`;
  $('#watchBar').innerHTML = '';
  $('#watchAll').hidden = true;
}
// На RUTUBE ролики по названию находит сервер, человек выбирает кликом. В VK поиск только со входом в аккаунт:
// там человек находит ролик сам и вставляет ссылку; на RUTUBE так тоже можно, если нужного в списке нет
function askLink(src) {
  const f = watchFilm, name = SOURCES[src], rt = src === 'rutube', q = encodeURIComponent(f.title + (f.year ? ' ' + f.year : ''));
  const find = rt ? `https://rutube.ru/search/?query=${q}` : `https://vkvideo.ru/?q=${q}`;
  const film = `«${esc(f.title)}»${f.year ? ` (${esc(f.year)})` : ''}`;
  $('#watchFrame').innerHTML = `<div class="watch-card watch-ask${rt ? ' watch-rt' : ''} fx">
    <div class="watch-top"><button type="button" class="bt bt-ico" data-src="" aria-label="Назад"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button><h3>${name}</h3></div>
    ${rt ? `<div class="watch-found" aria-live="polite"><p class="m">Ищем ${film}</p></div><p class="watch-or">Или найдите сами и вставьте ссылку</p>` : ''}
    <p class="watch-step"${rt ? ' hidden' : ''}>1. Найдите ${film}</p>
    <a class="bt" href="${esc(find)}" target="_blank" rel="noopener">Найти на ${name}</a>
    <p class="watch-step"${rt ? ' hidden' : ''}>2. Вставьте ссылку на видео</p>
    <form class="with-go"><input class="fld" placeholder="Ссылка на видео" aria-label="Ссылка на видео ${name}" autocomplete="off" enterkeyhint="go"><button class="bt bt-main bt-ico" aria-label="Смотреть"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>
  </div>`;
  if (rt) rutubeList($('#watchFrame .watch-found'));
}
async function rutubeList(box) {
  let list = null;
  try { ({ list } = await api(`/rooms/${roomId}/rutube/${watchFilm.id}`)); } catch {}
  if (!box.isConnected) return; // пока искали, ушли назад или закрыли окно
  // пустой список не значит, что фильма нет: лицензионные фильмы RUTUBE не отдаёт серверу из-за рубежа. Тогда шаги как у VK
  if (!list?.length) {
    const card = box.parentElement;
    card.querySelectorAll('.watch-found, .watch-or').forEach(el => el.remove());
    card.querySelectorAll('.watch-step').forEach(p => { p.hidden = false; });
    return;
  }
  box.innerHTML = list.map(v => `<button type="button" class="watch-vid" data-rt="${esc(v.id)}"><img src="${esc(v.thumb)}" alt="" loading="lazy"><span><b>${esc(v.title)}</b><span>${[v.duration && clock(v.duration), esc(v.author)].filter(Boolean).join(', ')}</span></span></button>`).join('');
}
function playLink(L, by) {
  $('#watchFrame').innerHTML = `<iframe src="${esc(L.embed)}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture; screen-wake-lock; clipboard-write" allowfullscreen></iframe>`;
  $('#watchBar').innerHTML = `<a href="${esc(L.url)}" target="_blank" rel="noopener">Открыть на ${SOURCES[L.src]}</a><button type="button" data-pick>Другой источник</button>`;
  if (!by) $('#watchLabel').textContent = watchFilm.year || '';
  $('#watchAll').dataset.film = watchFilm.id;
  $('#watchAll').dataset.link = L.embed; // в ссылке плеера и ключ закрытого ролика, разбирается так же
  $('#watchAll').hidden = Boolean(by);
}
$('#watchFrame').addEventListener('click', e => {
  const v = e.target.closest('[data-rt]'), L = v && watchLink(`https://rutube.ru/video/${v.dataset.rt}/`);
  if (L) return playLink(L);
  const b = e.target.closest('[data-src]');
  if (!b) return;
  if (b.dataset.src === 'kodik') renderKodik();
  else if (b.dataset.src) askLink(b.dataset.src);
  else pickSource();
});
$('#watchFrame').addEventListener('submit', e => {
  e.preventDefault();
  const inp = e.target.querySelector('input'), L = watchLink(inp.value);
  if (L) return playLink(L);
  toast('Нужна ссылка на видео с RUTUBE или VK', true);
  inp.focus();
});
$('#watchBar').addEventListener('click', e => { if (e.target.closest('[data-pick]')) pickSource(); });
$('#watchAll').addEventListener('click', async e => {
  const { film, link } = e.currentTarget.dataset;
  if (!film) return;
  try {
    await api(`/rooms/${roomId}/kodik/${film}`, { method: 'POST', body: { cid: me.cid, by: me.name, link } });
    toast('Плеер открылся у всех в комнате');
  } catch (err) { toast(err.message, true); }
});

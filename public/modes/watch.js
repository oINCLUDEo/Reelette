'use strict';
// Kodik: смотрим выпавший фильм прямо на сайте. Грузится по требованию (mode('watch') в room.js), стили — modes/watch.css, каркас — #watchModal в room.html.
// Плеер встраиваем страницей find-player: Kodik сам подписывает домен, ключ не нужен.
// Что в базе есть (озвучки, качество, сериал ли) спрашиваем у сервера через kodikwrapper.
let watchId = null;
$('#watchModal')._afterClose = () => { watchId = null; $('#watchFrame').innerHTML = ''; }; // закрытый плеер не играет, даже если ответ пришёл позже
const filmById = id => state?.films.find(f => f.id === id) || state?.history.find(h => h.film.id === id)?.film;
async function openWatch(id, by) {
  const f = filmById(id);
  if (!f) return;
  watchId = id;
  $('#watchLabel').textContent = by ? `Включает ${by}` : f.year || '';
  $('#watchTitle').textContent = f.title;
  $('#watchFrame').innerHTML = '<div class="watch-msg">Ищем фильм</div>';
  $('#watchBar').innerHTML = '';
  $('#watchAll').hidden = true;
  openModal('#watchModal');
  // ролик с YouTube смотрим плеером YouTube, Kodik тут не нужен; «Включить всем» работает так же
  if (f.source === 'youtube') {
    $('#watchFrame').innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(f.sourceId.slice(3))}?autoplay=1&rel=0&playsinline=1" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    $('#watchBar').innerHTML = `<a href="${esc(f.url)}" target="_blank" rel="noopener">Открыть на YouTube</a>`;
    $('#watchAll').dataset.film = f.id;
    $('#watchAll').hidden = Boolean(by);
    return;
  }
  let data;
  try {
    data = await api(`/rooms/${roomId}/kodik/${id}?cid=${encodeURIComponent(me.cid)}`);
  } catch (e) {
    if (watchId === id) $('#watchFrame').innerHTML = `<div class="watch-msg">${esc(e.message)}</div>`;
    return;
  }
  if (watchId !== id) return; // пока искали, открыли другой фильм
  renderWatch(f, data, by);
}
function renderWatch(f, data, by) {
  const items = data.items || [];
  const found = Boolean(data.find) && !(data.api && !items.length);
  if (!data.find) {
    $('#watchFrame').innerHTML = `<div class="watch-msg">Плеер не знает, какой это фильм<span>Нужен номер Кинопоиска или IMDb. Добавьте «${esc(f.title)}» через поиск, номер подтянется сам.</span></div>`;
  } else if (!found) {
    $('#watchFrame').innerHTML = `<div class="watch-msg">В Kodik этого фильма нет${kpBtn(f)}</div>`;
  } else {
    $('#watchFrame').innerHTML = `<iframe src="https://kodikplayer.com/find-player?${new URLSearchParams(data.find)}" allow="autoplay *; fullscreen *; encrypted-media *" allowfullscreen></iframe>`;
  }
  // озвучку и серию переключает сам плеер, здесь — что в нём есть
  const serial = items.find(i => i.serial), bar = [];
  if (items.length) bar.push(`<span>В плеере: ${items.slice(0, 6).map(i => esc([i.translation, i.subs && 'субтитры', i.quality].filter(Boolean).join(' '))).join(', ')}</span>`);
  if (serial) bar.push(`<span>${[serial.seasons && `${serial.seasons} ${plural(serial.seasons, 'сезон', 'сезона', 'сезонов')}`, serial.episodes && `${serial.episodes} ${plural(serial.episodes, 'серия', 'серии', 'серий')}`].filter(Boolean).join(', ') || 'Сериал'}</span>`);
  if (found) bar.push(`<a href="${esc(kpUrl(f))}" target="_blank" rel="noopener">Кинопоиск</a>`);
  $('#watchBar').innerHTML = bar.join('');
  $('#watchAll').dataset.film = f.id;
  $('#watchAll').hidden = !found || Boolean(by);
}
$('#watchAll').addEventListener('click', async e => {
  const id = e.currentTarget.dataset.film;
  if (!id) return;
  try {
    await api(`/rooms/${roomId}/kodik/${id}`, { method: 'POST', body: { cid: me.cid, by: me.name } });
    toast('Плеер открылся у всех в комнате');
  } catch (err) { toast(err.message, true); }
});

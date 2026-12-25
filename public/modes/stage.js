'use strict';
// Сцены поверх комнаты: караоке, «Угадай мелодию», а ещё броски и ворона. Грузится по требованию (mode('stage') в room.js),
// стили — modes/legacy.css, разметка — #oldStage и #oldFx в room.html. Плеер и его громкость ведёт room.js.
function renderStageMode() {
  const quiz = state.quiz, karaoke = Boolean(state.karaoke) && !quiz;
  $('#oldStage').hidden = !quiz && !karaoke;
  $('#karaokeBox').hidden = $('#navKaraoke').hidden = !karaoke;
  $('#quizBox').hidden = !quiz;
  if (karaoke) { renderKaraoke(); if (!kFrame) karaokeFrame(); }
  if (quiz) { renderQuiz(quiz); if (!qzFrame) quizFrame(); }
}

// ---- караоке: сцена с большим плеером, очередь певцов, оценки выступлений ----
function renderKaraoke() {
  const m = state.music;
  const q = state.queue || [];
  const perfs = state.perfs || [];
  $('#kEmpty').hidden = Boolean(m);
  $('#kLabel').textContent = m ? 'Сейчас поёт' : 'Сцена свободна';
  $('#kSinger').innerHTML = m ? nick(m.singerPid || '', m.singer || m.by) : '';
  $('#kSong').textContent = m ? m.title : '';
  $('#kToggle').disabled = $('#kNext').disabled = $('#kRestart').disabled = !m;
  const last = state.lastTrack;
  $('#kAgain').hidden = Boolean(m) || !last;
  if (last && !m) $('#kAgain').innerHTML = `<span class="ka-t">Спеть ещё раз</span><span class="ka-s">${esc(last.singer || last.by)}, ${esc(last.title)}</span>`;
  if (!m) { $('#kProg').style.width = '0'; $('#kTime').textContent = ''; } // прогресс прошлой песни не оставляем
  $('#kToggle').innerHTML = !m || m.pausedAt != null
    ? '<svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
  $('#kToggle').title = m?.pausedAt != null ? 'Продолжить у всех' : 'Пауза у всех';
  const nx = q[0];
  $('#kUpNext').innerHTML = nx ? `<span>Далее</span><b>${esc(nx.singer || nx.by)}</b>` : '';
  $('#kUpNext').title = nx ? `Далее: ${nx.singer || nx.by}, ${nx.title}` : '';
  $('#kEq').parentElement.classList.toggle('playing', Boolean(m) && m.pausedAt == null);
  renderLyrics(m);
  $('#kSingerIn').placeholder = `Кто поёт (по умолчанию ${me.name || 'вы'})`;

  const perf = m?.perfId && perfs.find(p => p.perfId === m.perfId);
  if (!perf) $('#kRate').innerHTML = '';
  else {
    const list = Object.values(perf.ratings || {});
    const avg = list.length ? list.reduce((a, r) => a + r.score, 0) / list.length : null;
    const mine = perf.ratings?.[myPid()]?.score || 0;
    const it = perf.items || {};
    const thrown = ['rose', 'tomato', 'egg', 'pie'].filter(k => it[k]).map(k => `<span class="k-items-i">${THROW[k].e} ${it[k]}</span>`).join('');
    $('#kRate').innerHTML = `<span class="label">Оценка выступления ${avg !== null ? `<b>${avg.toFixed(1).replace('.', ',')}</b>` : ''}</span>${thrown ? `<div class="k-items">${thrown}</div>` : ''}
      ${perf.singerPid && perf.singerPid === myPid() ? '<p class="note">Это ваше выступление, оценивают остальные.</p>'
        : `<div class="rate-scale">${Array.from({ length: 10 }, (_, i) => `<button class="${i + 1 === mine ? 'on' : ''} ${i + 1 < 5 ? 'low' : i + 1 < 8 ? 'mid' : 'high'}" data-kscore="${i + 1}">${i + 1}</button>`).join('')}</div>`}`;
  }

  $('#kQueue').innerHTML = `<span class="label">Дальше <span class="m">${q.length || ''}</span></span>` + (q.length
    ? q.map((t, i) => `<div class="q-item">
        <img src="https://i.ytimg.com/vi/${esc(t.vid)}/default.jpg" alt="">
        <div><b>${esc(t.singer || t.by)}</b><span>${esc(t.title)}</span></div>
        ${i ? `<button type="button" class="nav-icon" data-qup="${esc(t.qid)}" title="Следующей"><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>` : ''}
        <button type="button" class="nav-icon" data-qrm="${esc(t.qid)}" title="Убрать"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>`).join('')
    : '<p class="note">Очередь пуста.</p>');

  // звёзды вечера: средний балл певца по оценённым выступлениям
  const by = new Map();
  for (const p of perfs) {
    const sc = Object.values(p.ratings || {}).map(r => r.score);
    if (!sc.length) continue;
    const k = p.singer;
    const e = by.get(k) || { name: k, pid: p.singerPid || '', sum: 0, n: 0, songs: 0 };
    e.sum += sc.reduce((a, b) => a + b, 0) / sc.length; e.n++; e.songs++;
    by.set(k, e);
  }
  const top = [...by.values()].map(e => ({ ...e, avg: e.sum / e.n })).sort((a, b) => b.avg - a.avg).slice(0, 5);
  renderHits();
  $('#kBoard').innerHTML = top.length ? `<span class="label">Звёзды вечера</span>` + top.map((e, i) => `<div class="k-star"><i>${i + 1}</i><b>${nick(e.pid, e.name)}</b><span>${e.songs} ${plural(e.songs, 'песня', 'песни', 'песен')}</span><em>${e.avg.toFixed(1).replace('.', ',')}</em></div>`).join('') : '';
}

// ---- «Угадай мелодию» ----
const qzSettings = { rounds: 10, len: 15 };
const segPick = (sel, key) => $(sel).addEventListener('click', e => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  qzSettings[key] = Number(b.dataset.v);
  $$(`${sel} button`).forEach(x => x.classList.toggle('on', x === b));
  placeSeg($(sel));
});
segPick('#qzRoundsSeg', 'rounds');
segPick('#qzLenSeg', 'len');
function openQuiz() {
  if (state?.quiz && state.quiz.state !== 'final') return toast('Игра уже идёт');
  const pool = new Set([...(state?.hits || []).map(h => h.vid), ...(state?.queue || []).map(q => q.vid)]).size;
  $('#qzPool').textContent = pool >= 3
    ? `В игре ${pool} ${plural(pool, 'трек', 'трека', 'треков')}: всё, что играло в комнате (радио и караоке), и то, что стоит в очереди.`
    : 'Нужно хотя бы 3 трека, которые играли в комнате или стоят в очереди. Включите пару песен в общей музыке.';
  $('#qzStart').disabled = pool < 3;
  openModal('#quizModal');
  requestAnimationFrame(() => { placeSeg($('#qzRoundsSeg')); placeSeg($('#qzLenSeg')); });
}
$('#qzStart').addEventListener('click', async () => {
  Sfx.unlock();
  try { await api(`/rooms/${roomId}/quiz/start`, { method: 'POST', body: { ...qzSettings, by: me.name } }); closeModal('#quizModal'); }
  catch (e) { toast(e.message, true); }
});
$('#qzSkip').addEventListener('click', () => api(`/rooms/${roomId}/quiz/skip`, { method: 'POST' }).catch(e => toast(e.message, true)));
$('#qzStop').addEventListener('click', () => {
  if (state?.quiz?.state !== 'final' && !confirm('Закончить игру у всех?')) return;
  api(`/rooms/${roomId}/quiz/stop`, { method: 'POST' }).catch(e => toast(e.message, true));
});
$('#qzGuess').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#qzInput').value.trim();
  if (!text) return;
  $('#qzInput').value = '';
  Sfx.unlock();
  try {
    const r = await api(`/rooms/${roomId}/quiz/guess`, { method: 'POST', body: { text, cid: me.cid, by: me.name } });
    if (r.correct) toast(`Верно! +${r.pts}`);
    else if (r.close) toast('Почти! Попробуйте точнее');
  } catch (err) { toast(err.message, true); }
});
$('#qzCover').addEventListener('click', e => {
  if (e.target.closest('[data-qagain]')) openQuiz();
  if (e.target.closest('[data-qexit]')) api(`/rooms/${roomId}/quiz/stop`, { method: 'POST' }).catch(() => {});
});
function renderQuiz(z) {
  const rd = z.round;
  const final = z.state === 'final', playing = z.state === 'playing', reveal = z.state === 'reveal';
  $('#qzRound').textContent = final ? 'Итоги' : `${rd?.n || 0} из ${z.rounds}`;
  $('#qzSkip').hidden = final;
  $('#qzStop').textContent = final ? 'Выйти' : 'Закончить';
  const mineGuessed = rd?.guessed?.some(g => g.pid === myPid());
  $('#qzInput').disabled = !playing || mineGuessed;
  $('#qzGuess').querySelector('button').disabled = !playing || mineGuessed;
  $('#qzInput').placeholder = mineGuessed ? 'Вы уже угадали, ждём остальных' : 'Название трека или исполнитель';
  const scores = Object.entries(z.scores || {}).sort((a, b) => b[1].pts - a[1].pts);
  $('#qzScores').innerHTML = scores.length
    ? scores.map(([pid, v], i) => `<div class="k-star"><i>${i + 1}</i><b>${nick(pid, v.name)}</b><span></span><em>${v.pts}</em></div>`).join('')
    : '<p class="note">Пока никто не угадал.</p>';
  const cover = $('#qzCover');
  cover.classList.toggle('open', reveal);
  if (final) {
    const w = z.winner && z.scores[z.winner];
    setHTML(cover, `<span class="eq big" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="qz-k">Игра окончена</span><b class="qz-title">${w ? nick(z.winner, w.name) : 'Никто не угадал'}</b>${w ? `<span class="qz-sub">победитель, ${w.pts} ${plural(w.pts, 'очко', 'очка', 'очков')}</span>` : ''}<div class="qz-actions"><button class="btn btn-primary" data-qagain>Ещё игра</button><button class="btn btn-ghost" data-qexit>Выйти</button></div>`);
  } else if (playing) {
    setHTML(cover, `<span class="eq big" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="qz-k">Что это за трек?</span><b class="qz-title">Угадай мелодию</b>${rd.hint ? `<span class="qz-hint">${esc(rd.hint)}</span>` : '<span class="qz-sub">Подсказка появится ближе к концу раунда</span>'}`);
  } // в момент ответа заглушка не меняется, а плавно уходит (класс open)
  const guessed = rd?.guessed || [];
  setHTML($('#qzStatus'), reveal && rd.reveal
    ? `<span class="qz-ans">Это было: <b>${esc(rd.reveal.title)}</b></span>${rd.reveal.note ? `<em>${esc(rd.reveal.note)}</em>` : ''}${guessed.length ? `<span>Угадали: ${guessed.map(g => `${nick(g.pid, g.name)} +${g.pts}`).join(', ')}</span>` : '<span>Никто не угадал</span>'}`
    : playing && guessed.length ? `<span>Угадали: ${guessed.map(g => `${nick(g.pid, g.name)} +${g.pts}`).join(', ')}</span>` : '');
}
let qzFrame = 0; // цикл кадров живёт, только пока идёт игра
function quizFrame() {
  const z = state?.quiz;
  qzFrame = z ? requestAnimationFrame(quizFrame) : 0;
  if (!z || z.state !== 'playing' || !z.round) { if (z) { $('#qzBar').style.width = z.state === 'reveal' ? '0' : '0'; $('#qzSecs').textContent = ''; } return; }
  const now = Date.now() + serverOffset;
  const total = z.round.endsAt - z.round.startsAt;
  const left = Math.max(0, z.round.endsAt - now);
  $('#qzBar').style.width = `${left / total * 100}%`;
  $('#qzSecs').textContent = `${Math.ceil(left / 1000)} с`;
}

// ---- броски: летят по дуге в точку на сцене и шлёпаются ----
const THROW = {
  tomato: { e: '🍅', main: '#D7261E', dark: '#8E1210', spots: '#F4C542', drips: true },
  egg: { e: '🥚', main: '#F6F1E2', dark: '#E2D9BF', yolk: '#FFB21C', drips: true },
  pie: { e: '🥧', main: '#FFF3DC', dark: '#E9D2A6', spots: '#B8742E', drips: true },
  rose: { e: '🌹', main: '#E11D48', dark: '#9F1239', petals: true },
};
let armed = null;
function armThrow(item) {
  armed = armed === item ? null : item;
  $$('[data-throw]').forEach(b => b.classList.toggle('armed', b.dataset.throw === armed));
  $('#throwLayer').hidden = !armed;
  $('#armedChip').hidden = !armed;
  if (armed) $('#armedChip').innerHTML = `<span>${THROW[armed].e}</span>Кликните по сцене<i aria-hidden="true">${ICON.x}</i>`;
  $('#armedChip').setAttribute('aria-label', armed ? 'Убрать бросок из рук' : '');
  if (armed) $('#throwLayer').dataset.item = THROW[armed].e;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && armed) armThrow(armed); });
$('#armedChip').addEventListener('click', () => { if (armed) armThrow(armed); });
// лимит проверяем сами: при перезарядке кнопка дёргается, а не сыплются уведомления
const throwTimes = [];
function canThrow() {
  const now = Date.now();
  while (throwTimes.length && now - throwTimes[0] > 3000) throwTimes.shift();
  if (throwTimes.length >= 5) {
    const b = $('#armedChip');
    b.classList.remove('cooldown'); void b.offsetWidth; b.classList.add('cooldown');
    return false;
  }
  throwTimes.push(now);
  return true;
}
$('#throwLayer').addEventListener('click', e => {
  if (!armed || !canThrow()) return;
  const st = $('#oldFx').getBoundingClientRect();
  const x = (e.clientX - st.left) / st.width, y = (e.clientY - st.top) / st.height;
  // попадание в видео караоке засчитывается певцу
  const kv = $('#karaokeBox:not([hidden]) .k-video')?.getBoundingClientRect();
  const onStage = Boolean(kv && e.clientX >= kv.left && e.clientX <= kv.right && e.clientY >= kv.top && e.clientY <= kv.bottom);
  api(`/rooms/${roomId}/throw`, { method: 'POST', body: { item: armed, x, y, onStage, cid: me.cid, by: me.name } }).catch(() => {});
});
$('#throwLayer').addEventListener('mousemove', e => {
  const l = $('#throwLayer');
  l.style.setProperty('--cx', `${e.offsetX}px`);
  l.style.setProperty('--cy', `${e.offsetY}px`);
});

// детерминированный «случай» по seed с сервера: у всех одинаковые брызги
function rng(seed) { let s = seed || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function splatSVG(item, seed) {
  const T = THROW[item], R = rng(seed);
  let out = '';
  if (T.petals) {
    for (let i = 0; i < 14; i++) {
      const a = R() * 6.283, d = 10 + R() * 60, w = 6 + R() * 7;
      out += `<ellipse cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" rx="${w.toFixed(1)}" ry="${(w * .6).toFixed(1)}" fill="${i % 3 ? T.main : T.dark}" transform="rotate(${Math.round(R() * 180)} ${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d).toFixed(1)})" opacity=".95"/>`;
    }
    return `<svg viewBox="-90 -90 180 180">${out}</svg>`;
  }
  // основное пятно — неровный многоугольник с капельками по краю
  const pts = [];
  for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283, r = 26 + R() * 18; pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`); }
  out += `<polygon points="${pts.join(' ')}" fill="${T.main}" stroke="${T.dark}" stroke-width="2" stroke-linejoin="round"/>`;
  for (let i = 0; i < 12; i++) {
    const a = R() * 6.283, d = 40 + R() * 38, r = 2 + R() * 6;
    out += `<circle cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" r="${r.toFixed(1)}" fill="${T.main}"/>`;
  }
  if (T.yolk) out += `<circle cx="${(R() * 8 - 4).toFixed(1)}" cy="${(R() * 8 - 4).toFixed(1)}" r="13" fill="${T.yolk}"/><circle cx="-4" cy="-5" r="4" fill="#fff" opacity=".55"/>`;
  if (T.spots) for (let i = 0; i < 7; i++) out += `<ellipse cx="${(R() * 40 - 20).toFixed(1)}" cy="${(R() * 40 - 20).toFixed(1)}" rx="${(1.5 + R() * 2).toFixed(1)}" ry="${(1 + R() * 1.5).toFixed(1)}" fill="${T.spots}" opacity=".9"/>`;
  // потёки вниз
  let drips = '';
  if (T.drips) for (let i = 0; i < 3; i++) {
    const x = (R() * 50 - 25).toFixed(1), w = (4 + R() * 5).toFixed(1);
    drips += `<rect class="drip" x="${x}" y="10" width="${w}" height="${(30 + R() * 40).toFixed(1)}" rx="${(w / 2).toFixed(1)}" fill="${T.main}" style="animation-delay:${(0.4 + R() * 0.8).toFixed(2)}s"/>`;
  }
  return `<svg viewBox="-90 -90 180 180">${drips}${out}</svg>`;
}
function throwItem(msg) {
  const layer = $('#oldFx');
  const T = THROW[msg.item];
  if (!layer || !T) return;
  // на экране не больше 24 клякс: старые убираем
  const old = layer.querySelectorAll('.splat');
  for (let i = 0; i < old.length - 23; i++) old[i].remove();
  const W = layer.clientWidth, H = layer.clientHeight;
  const tx = msg.x * W, ty = msg.y * H;
  // летит снизу, со стороны, зависящей от того, кто бросил
  const sx = (hue(msg.name || '') % 2 ? 0.15 : 0.85) * W, sy = H + 60;
  const p = document.createElement('div');
  p.className = 'projectile';
  p.textContent = T.e;
  layer.append(p);
  const peak = Math.min(sy, ty) - 120;
  const anim = p.animate([
    { transform: `translate(${sx}px, ${sy}px) translate(-50%, -50%) rotate(0deg) scale(.7)` },
    { transform: `translate(${(sx + tx) / 2}px, ${peak}px) translate(-50%, -50%) rotate(${msg.item === 'rose' ? 200 : 360}deg) scale(1.1)`, offset: 0.55 },
    { transform: `translate(${tx}px, ${ty}px) translate(-50%, -50%) rotate(${msg.item === 'rose' ? 320 : 620}deg) scale(1.6)` },
  ], { duration: 620, easing: 'cubic-bezier(.3,.1,.5,1)', fill: 'forwards' });
  anim.onfinish = () => {
    p.remove();
    if (settings.sound) Sfx.splat(msg.item);
    const s = document.createElement('div');
    s.className = `splat splat-${msg.item}`;
    s.style.left = `${tx}px`; s.style.top = `${ty}px`;
    s.style.setProperty('--rot', `${(msg.seed % 360)}deg`);
    s.innerHTML = splatSVG(msg.item, msg.seed + 1) + `<span class="splat-n">${nick(msg.pid || '', msg.name || '')}</span>`;
    layer.append(s);
    setTimeout(() => s.remove(), 6000);
  };
}

// ---- ворона: реакция и «наш трек» ----
function crowFly(pid, name) {
  const layer = $('#oldFx');
  if (!layer || reduceMotion) return; // пролёт через весь экран — только украшение
  const W = layer.clientWidth, H = layer.clientHeight;
  const ltr = Math.random() < 0.5;
  const y0 = H * (0.12 + Math.random() * 0.3);
  const el = document.createElement('div');
  el.className = 'crow-fly' + (ltr ? '' : ' rtl');
  el.innerHTML = `<div class="crow-bird"><svg viewBox="0 0 80 48"><path class="cw-wing back" d="M34 22c-2-9-9-17-19-20 4 7 6 15 9 21z"/><path d="M8 26c7-2 14 0 19 3l10-2c7-1 13 0 18-3l9-6-5 7 11 1-12 4c-5 5-14 8-22 7l-7 7h-5l4-7c-8-1-14-4-20-11z"/><circle cx="62" cy="21" r="1.7" fill="#fff"/><path class="cw-wing" d="M30 24c3-11 12-19 24-22-4 8-9 15-15 23z"/></svg></div><span class="crow-say">КАР!</span><span class="crow-n">${nick(pid || '', name || '')}</span>`;
  layer.append(el);
  const x0 = ltr ? -120 : W + 120, x1 = ltr ? W + 120 : -120;
  el.animate([
    { transform: `translate(${x0}px, ${y0}px)` },
    { transform: `translate(${x0 + (x1 - x0) * 0.25}px, ${y0 - 40}px)` },
    { transform: `translate(${x0 + (x1 - x0) * 0.5}px, ${y0 + 10}px)` },
    { transform: `translate(${x0 + (x1 - x0) * 0.75}px, ${y0 - 30}px)` },
    { transform: `translate(${x1}px, ${y0 - 10}px)` },
  ], { duration: 3400, easing: 'linear', fill: 'forwards' }).onfinish = () => el.remove();
  if (settings.sound) setTimeout(() => Sfx.caw(), 700);
  // перо падает с середины пути
  setTimeout(() => {
    const f = document.createElement('div');
    f.className = 'crow-feather';
    f.style.left = `${W * (0.35 + Math.random() * 0.3)}px`;
    f.style.top = `${y0 + 20}px`;
    layer.append(f);
    f.addEventListener('animationend', () => f.remove());
  }, 1500);
}

// ---- «Наши хиты»: всё, что играло в комнате ----
let kTab = ls.get('kTab', 'queue');
function setKTab(tab) {
  kTab = tab; ls.set('kTab', tab);
  $$('#kTabs button').forEach(b => b.classList.toggle('on', b.dataset.ktab === tab));
  $('#kQueue').hidden = tab !== 'queue';
  $('#kHits').hidden = tab !== 'hits';
  $('#kBoard').hidden = tab !== 'stars';
  requestAnimationFrame(() => placeSeg($('#kTabs')));
}
$('#kTabs').addEventListener('click', e => { const b = e.target.closest('[data-ktab]'); if (b) setKTab(b.dataset.ktab); });
setKTab(kTab);
function renderHits() {
  const q = $('#kHitsQ').value.trim().toLowerCase();
  const perfs = state.perfs || [];
  const best = vid => {
    const sc = perfs.filter(p => p.vid === vid).map(p => Object.values(p.ratings || {}).map(r => r.score)).filter(a => a.length).map(a => a.reduce((s, v) => s + v, 0) / a.length);
    return sc.length ? Math.max(...sc) : null;
  };
  const list = (state.hits || [])
    .filter(h => !q || h.title.toLowerCase().includes(q) || (h.singers || []).join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.plays - a.plays || (b.lastAt || 0) - (a.lastAt || 0));
  $('#kHitsList').innerHTML = list.length ? list.map(h => {
    const bs = best(h.vid);
    return `<div class="q-item hit">
      <img src="https://i.ytimg.com/vi/${esc(h.vid)}/default.jpg" alt="">
      <div><b title="${esc(h.title)}">${esc(h.title)}</b><span>${h.plays} ${plural(h.plays, 'раз', 'раза', 'раз')}${bs !== null ? `, лучший балл ${bs.toFixed(1).replace('.', ',')}` : ''}${h.singers?.length ? `, ${esc(h.singers.join(', '))}` : ''}</span></div>
      <button type="button" class="nav-icon" data-hadd="${esc(h.vid)}" title="В очередь, поёте вы"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
      ${isRoomOwner() ? `<button type="button" class="nav-icon" data-hrm="${esc(h.vid)}" title="Убрать из хитов"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>` : ''}
    </div>`;
  }).join('') : `<p class="note">${q ? 'Ничего не нашлось.' : 'Здесь соберутся все песни, которые играли в комнате.'}</p>`;
}
$('#kHitsQ').addEventListener('input', renderHits);
$('#kHitsList').addEventListener('click', async e => {
  const add = e.target.closest('[data-hadd]'), rm = e.target.closest('[data-hrm]');
  try {
    if (add) {
      const r = await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url: add.dataset.hadd, by: me.name, cid: me.cid } });
      Sfx.unlock();
      toast(r.queued ? 'Песня в очереди' : 'Поехали!');
    }
    if (rm) await api(`/rooms/${roomId}/music/hits/remove`, { method: 'POST', body: { vid: rm.dataset.hrm, cid: me.cid } });
  } catch (err) { toast(err.message, true); }
});

// ---- текст песни: строки по таймингам, текущая заливается по мере пения ----
let lyrKey = '', lyrIdx = -1, lyrLines = null, lyrSearching = false;
function renderLyrics(m) {
  const L = m?.lyrics;
  const box = $('#kLyrics');
  const key = !m ? 'none' : !L || L.loading ? 'loading:' + m.vid : L.none ? 'nf:' + m.vid : `${m.vid}:${L.id}:${lyrSearching}`;
  // смещение меняется без перерисовки строк
  if (L?.synced && $('#kOffset')) $('#kOffset').textContent = `${L.offset > 0 ? '+' : ''}${String(L.offset || 0).replace('.', ',')} с`;
  if (key === lyrKey) return;
  lyrKey = key; lyrIdx = -2; lyrLines = null;
  if (!m) { box.innerHTML = '<p class="k-lyr-note k-lyr-idle">Здесь появится текст песни</p>'; return; }
  const head = L && !L.loading && !L.none ? `<div class="k-lyr-head">
      <span>${esc(L.artist)}${L.artist && L.track ? ', ' : ''}${esc(L.track)}${L.synced ? '' : ' <em>без таймингов</em>'}</span>
      ${L.synced ? `<span class="k-offset" title="Сдвиг текста относительно видео, общий для всей комнаты"><button type="button" class="nav-icon wide" data-loff="-5" title="Текст раньше на 5 с">−5</button><button type="button" class="nav-icon" data-loff="-0.5" title="Текст раньше на 0,5 с">−</button><b id="kOffset">${L.offset > 0 ? '+' : ''}${String(L.offset || 0).replace('.', ',')} с</b><button type="button" class="nav-icon" data-loff="0.5" title="Текст позже на 0,5 с">+</button><button type="button" class="nav-icon wide" data-loff="5" title="Текст позже на 5 с">+5</button></span>` : ''}
      <button type="button" class="link-btn" data-lfind>Не тот текст</button>
    </div>` : '';
  const search = `<form class="k-lyr-search" id="kLyrSearch"><input placeholder="Исполнитель и название" value="${esc(L?.none ? L.q : (L?.artist ? L.artist + ' ' : '') + (L?.track || ''))}"><button class="btn btn-ghost" type="submit">Найти текст</button></form><div class="k-lyr-results" id="kLyrResults"></div>`;
  if (lyrSearching || L?.none) {
    box.innerHTML = head + (L?.none && !lyrSearching ? '<p class="k-lyr-note">Текст не нашёлся автоматически. Уточните название:</p>' : '') + search;
  } else if (!L || L.loading) {
    box.innerHTML = '<p class="k-lyr-note">Ищем текст…</p>';
  } else if (L.synced?.length) {
    box.innerHTML = head + `<div class="k-lyr-view"><span class="k-intro" id="kIntro" hidden></span><div class="k-lines" id="kLines">${L.synced.map((l, i) => `<p data-i="${i}">${esc(l.text) || '<span class="k-dots">• • •</span>'}</p>`).join('')}</div></div>`;
    lyrLines = L.synced;
  } else {
    box.innerHTML = head + `<div class="k-lyr-plain">${esc(L.plain).replace(/\n/g, '<br>')}</div>`;
  }
}
function karaokeTime(m) {
  return ytReady && ytVid === m.vid && yt.getVideoData?.()?.video_id === m.vid ? yt.getCurrentTime() : ytExpected(m);
}
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let kFrame = 0; // цикл кадров живёт, только пока открыто караоке
function karaokeFrame() {
  const m = state?.music;
  kFrame = state?.karaoke ? requestAnimationFrame(karaokeFrame) : 0;
  if (!state?.karaoke || !m) return;
  const t = karaokeTime(m);
  const d = m.duration || (ytReady ? yt.getDuration() : 0);
  $('#kProg').style.width = d ? `${Math.min(100, t / d * 100)}%` : '0';
  $('#kTime').textContent = d ? `${fmtT(t)} / ${fmtT(d)}` : fmtT(t);
  if (!lyrLines) return;
  const lt = t + (m.lyrics?.offset || 0);
  let i = -1;
  for (let k = 0; k < lyrLines.length && lyrLines[k].t <= lt; k++) i = k;
  const view = $('.k-lyr-view'), lines = $('#kLines');
  if (!view || !lines) return;
  const intro = $('#kIntro');
  if (intro) {
    intro.hidden = i >= 0;
    if (i < 0) intro.textContent = `Вступление, ещё ${Math.max(0, Math.ceil(lyrLines[0].t - lt))} с`;
  }
  if (i !== lyrIdx) {
    const first = lyrIdx === -2; // первый кадр: ставим на место без анимации
    lines.querySelectorAll('p.on, p.past, p.next').forEach(p => p.classList.remove('on', 'past', 'next'));
    const p = lines.children[Math.max(0, i)];
    if (i >= 0) {
      p.classList.add('on');
      for (let k = Math.max(0, i - 3); k < i; k++) lines.children[k].classList.add('past');
    }
    lines.children[i + 1]?.classList.add('next');
    if (first) lines.classList.add('instant');
    lines.style.transform = `translateY(${view.clientHeight / 2 - p.offsetTop - p.offsetHeight / 2}px)`;
    if (first) requestAnimationFrame(() => lines.classList.remove('instant'));
    lyrIdx = i;
  }
  if (i >= 0) {
    const a = lyrLines[i].t, b = lyrLines[i + 1]?.t ?? a + 4;
    lines.children[i].style.setProperty('--p', Math.max(0, Math.min(1, (lt - a) / Math.max(0.3, b - a))).toFixed(3));
  }
}
$('#kLyrics').addEventListener('click', async e => {
  const off = e.target.closest('[data-loff]');
  if (off) return api(`/rooms/${roomId}/music/lyrics/offset`, { method: 'POST', body: { delta: Number(off.dataset.loff) } }).catch(err => toast(err.message, true));
  if (e.target.closest('[data-lfind]')) { lyrSearching = !lyrSearching; lyrKey = ''; renderLyrics(state.music); return; }
  const pick = e.target.closest('[data-lid]');
  if (pick) {
    try { await api(`/rooms/${roomId}/music/lyrics/set`, { method: 'POST', body: { id: Number(pick.dataset.lid) } }); lyrSearching = false; lyrKey = ''; }
    catch (err) { toast(err.message, true); }
  }
});
$('#kLyrics').addEventListener('submit', async e => {
  e.preventDefault();
  const q = e.target.querySelector('input').value.trim();
  const out = $('#kLyrResults');
  out.innerHTML = '<p class="k-lyr-note">Ищем…</p>';
  try {
    const { results } = await api(`/rooms/${roomId}/music/lyrics/search`, { method: 'POST', body: { q } });
    out.innerHTML = results.length ? results.map(x => `<button type="button" class="k-lyr-item" data-lid="${x.id}"><b>${esc(x.track)}</b><span>${esc(x.artist)}, ${fmtT(x.duration)}${x.synced ? '' : ', без таймингов'}</span></button>`).join('') : '<p class="k-lyr-note">Ничего не нашлось.</p>';
  } catch (err) { out.innerHTML = ''; toast(err.message, true); }
});

$('#kRate').addEventListener('click', async e => {
  const b = e.target.closest('[data-kscore]');
  if (!b) return;
  const perfId = state.music?.perfId;
  const score = b.classList.contains('on') ? 0 : Number(b.dataset.kscore);
  try { await api(`/rooms/${roomId}/karaoke/rate`, { method: 'POST', body: { perfId, score, cid: me.cid, by: me.name } }); }
  catch (err) { toast(err.message, true); }
});
$('#kQueue').addEventListener('click', e => {
  const up = e.target.closest('[data-qup]'), rm = e.target.closest('[data-qrm]');
  if (up) api(`/rooms/${roomId}/music/up`, { method: 'POST', body: { qid: up.dataset.qup } }).catch(err => toast(err.message, true));
  if (rm) api(`/rooms/${roomId}/music/remove`, { method: 'POST', body: { qid: rm.dataset.qrm } }).catch(err => toast(err.message, true));
});
$('#kAdd').addEventListener('submit', async e => {
  e.preventDefault();
  const url = $('#kUrl').value.trim();
  if (!url) return;
  if (!/youtu\.?be|^[\w-]{11}$/.test(url)) { openKaraokeSearch(); return; } // не ссылка — ищем на YouTube
  try {
    const r = await api(`/rooms/${roomId}/music`, { method: 'POST', body: { url, singer: $('#kSingerIn').value.trim(), by: me.name, cid: me.cid } });
    $('#kUrl').value = ''; $('#kSingerIn').value = '';
    Sfx.unlock();
    toast(r.queued ? 'Песня в очереди' : 'Поехали!');
  } catch (err) { toast(err.message, true); }
});
function openKaraokeSearch() {
  const q = $('#kUrl').value.trim();
  window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent((q && !/youtu/.test(q) ? q + ' ' : '') + 'караоке')}`, '_blank', 'noopener');
}
$('#kFind').addEventListener('click', openKaraokeSearch);
$('#kToggle').addEventListener('click', () => api(`/rooms/${roomId}/music/toggle`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));
$('#kNext').addEventListener('click', () => api(`/rooms/${roomId}/music/next`, { method: 'POST', body: { by: me.name } }).catch(e => toast(e.message, true)));

$('#kExit').addEventListener('click', () => setKaraoke(false));

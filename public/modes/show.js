'use strict';
// Заставки выбывания — та же сцена: зал темнеет, кольцо опускается, над ним слово («Топ-15», «Топ-5», «Полуфинал»), ряд пятёрки
// или двое финалистов. Постеры те же: сходят с кольца и возвращаются на него (wheel.rect, wheel.hide). Стили — modes/show.css.
// room.js зовёт showDrama(spin) на старте прокрута, hideFinale() в момент старта колеса и hideShow() при любом сбросе.
(() => { // свои имена не выносим в общую область видимости
  const CHAPTERS = { 'Топ-15': 3.6, 'Топ-5': 10.5 }; // сколько секунд сервер держит колесо перед стартом (server.js CHAPTER_INTRO)
  const FIN_LEN = 12.5; // то же перед финалом (server.js elimPace, intro)
  const FIN_HIT = 8.28; // удар в музыке: здесь загорается «Финал»
  const FIN_SONG = '/sfx/finale.mp3'; // Efterklang (Epidemic Sound), нарезан под секунды финала
  function showDrama(spin) {
    // музыку финала грузим заранее, с полуфинала: к финалу она уже готова и стартует вместе с картинкой
    if (settings.sound && (spin.stage === 'semi' || spin.stage === 'final')) Sfx.preload(FIN_SONG);
    if (spin.chapter === 'Топ-5') showParade(spin);
    else if (spin.chapter) showChapter(spin);
    else if (spin.stage === 'semi') showSemi(spin);
    else if (spin.stage === 'final') showFinale(spin);
  }

  // ---- общий ход заставок ----
  const calm = () => reduceMotion || !wheel.rect; // «уменьшить движение» или плоское колесо: без полётов, всё проявляется на тёмном фоне
  let show = null; // что идёт: { el, timers, calm, low, marked, tick, song }
  let late = 0;    // на сколько мс опоздал шаг, который сейчас выполняется
  // steps — [[секунда, что сделать], …]; колесо стартует на секунде intro, заставка кончается на len. Секунды считаются от старта,
  // который назначил сервер, поэтому у всех на экране одно и то же. Зашедший посреди паузы догоняет: прошедшие шаги
  // выполняются сразу, их анимации перематываются
  function play(el, spin, intro, len, steps) {
    hideShow();
    const skip = intro - (spin.startedAt - Date.now() - serverOffset) / 1000;
    if (skip > len - 1.5) return;
    el.getAnimations({ subtree: true }).forEach(a => a.cancel());
    show = { el, calm: calm(), timers: [], marked: wheel.marked, tick: wheel.onTick };
    const open = () => {
      setCine(true);
      el.classList.toggle('calm', show.calm);
      el.hidden = false;
      if (show.calm) A(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
    };
    for (const [t, fn] of [[0, open], ...steps, [len, hideShow]]) {
      if (t > skip) { show.timers.push(setTimeout(fn, (t - skip) * 1000)); continue; }
      late = (skip - t) * 1000; fn(); late = 0;
    }
  }
  function hideShow() {
    if (!show) return;
    const { el, timers, marked, tick, song } = show;
    show = null;
    timers.forEach(clearTimeout);
    document.body.classList.remove('drama', 'drama-out');
    wheel.onTick = tick;
    wheel.hide?.(null);
    wheel.spotlight?.(marked);
    wheel.light?.('spin'); // дальше либо старт колеса, либо отмена — тогда свет зажжёт setCine(false)
    placeScene();
    if (song) Sfx.songFade(0.25); // прервали до ухода музыки; после ухода её хвост доигрывает сам
    el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).onfinish = () => { el.hidden = true; };
  }
  function hideFinale() { if (show?.el.id === 'finale') hideShow(); }

  const A = (e, frames, o) => { const a = e.animate(frames, { fill: 'both', easing: 'cubic-bezier(.2, .8, .2, 1)', ...o }); a.currentTime = late; return a; };
  // кольцо опускается, над ним место для слова и постеров; false — возвращается домой, и с ним название и капсула
  function lower(on) {
    document.body.classList.add('drama');
    document.body.classList.toggle('drama-out', !on);
    if (show.calm) { if (!on) A(show.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 500 }); return; }
    show.low = on;
    const H = innerHeight;
    if (on) wheel.layout({ bottom: H * 0.96, top: H * 0.57, frontHeight: H * 0.22 }); else placeScene();
  }
  addEventListener('resize', () => { if (show?.low) lower(true); }); // после placeScene: заставку повёрнутый телефон не прерывает
  // слово зажигается от середины к краям, а гаснет от краёв к середине — как весь зал
  const letters = (box, text) => { box.style.setProperty('--n', text.length); box.innerHTML = `<span>${[...text].map(c => `<i>${esc(c)}</i>`).join('')}</span>`; };
  function glow(box, on, spread = 350, duration = on ? 600 : 350) {
    const all = box.firstChild.children, mid = (all.length - 1) / 2 || 1;
    [...all].forEach((c, i) => {
      const far = Math.abs(i - mid) / mid;
      A(c, [{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration, delay: (on ? far : 1 - far) * spread, easing: 'ease-out' });
    });
  }
  // постеры на кольце загораются один за другим, начиная с того, что под меткой
  function ignite(from, step) {
    const ids = wheel.items.filter(i => !i.dying).map(i => i.id), k = Math.max(0, ids.indexOf(wheel.curId)), ring = [...ids.slice(k), ...ids.slice(0, k)];
    return [[0, () => wheel.spotlight?.([])], ...ring.map((_, i) => [from + i * step, () => wheel.spotlight?.(ring.slice(0, i + 1))])];
  }
  // постер как на кольце. Слои сверху вниз: крупная картинка (маленькая — 360 точек в ширину, в финале её может не хватить), маленькая
  // и, пока постер не догрузился или его нет, карточка с названием, которую рисует сама сцена
  function face(f) {
    const url = pimg(f.poster), layers = f.poster ? [url] : [];
    if (f.poster && Math.min(innerWidth * 0.23, innerHeight * 0.36) * devicePixelRatio > 370) layers.unshift(url.replace('kp_small', 'kp').replace(/w342(?=%2F|\/)/, 'w780'));
    if (wheel.titled && !wheel.images.get(url)?.ok) {
      const c = Object.assign(document.createElement('canvas'), { width: 320, height: 480 });
      wheel.titled(c.getContext('2d'), f.title, 320, 480);
      layers.push(c.toDataURL());
    }
    return layers.length ? `background-image:${layers.map(u => `url('${esc(u)}')`).join()}` : posterStyle(f);
  }
  const filmHtml = f => `<figure class="sw-film" data-id="${esc(f.id)}"><i class="sw-po" style="${face(f)}">${f.poster || wheel.titled ? '' : initial(f.title)}</i><figcaption><b>${esc(noHang(f.title))}</b><span>${nick(personOf(f), f.addedBy || 'Без имени')}</span></figcaption></figure>`;
  // постер сходит с кольца на своё место или возвращается (back): сдвиг и масштаб от того, где он стоит на самом деле
  function fly(card, back, delay = 0) {
    const po = card.firstChild, id = card.dataset.id;
    if (show.calm) return void A(card, [{ opacity: back ? 1 : 0 }, { opacity: back ? 0 : 1 }], { duration: 500, delay });
    const r = wheel.rect(id), w = po.offsetWidth, h = po.offsetHeight, b = card.getBoundingClientRect();
    if (!r) return;
    const ring = { transform: `translate(${r.left + r.width / 2 - b.left - w / 2}px, ${r.top + r.height / 2 - b.top - h / 2}px) scale(${r.width / w}, ${r.height / h})` }, home = { transform: 'none' };
    A(po, back ? [home, ring] : [ring, home], { duration: back ? 700 : 900, delay, easing: back ? 'cubic-bezier(.5, 0, .2, 1)' : 'cubic-bezier(.3, 0, .1, 1)' });
  }

  // ---- «Топ-15»: свет обходит оставшиеся постеры, над кольцом загорается слово ----
  function showChapter(spin) {
    const el = $('#takeover'), word = $('#tkTitle'), len = CHAPTERS[spin.chapter];
    letters(word, spin.chapter);
    play(el, spin, len, len, [
      [0, () => { wheel.light?.('spin'); lower(true); }],
      ...ignite(0.3, 0.08),
      [0.45, () => glow(word, true)],
      [len - 1, () => glow(word, false, 250)],
      [len - 0.75, () => lower(false)],
    ]);
  }
  // ---- «Полуфинал»: сервер паузы не даёт, слово горит над разгоном. Фон закрыл бы колесо, поэтому без сцены хватает надписи в капсуле ----
  function showSemi(spin) {
    if (calm()) return;
    const word = $('#tkTitle');
    letters(word, 'Полуфинал');
    play($('#takeover'), spin, 0, 2.6, [
      [0, () => lower(true)],
      [0.15, () => glow(word, true)],
      [1.8, () => glow(word, false, 250)],
      [2, () => lower(false)],
    ]);
  }

  // ---- «Топ-5» и парад пятёрки: слово, потом пятеро сходят с кольца в ряд, свет проходит по каждому, и все возвращаются ----
  function showParade(spin) {
    const byId = new Map(state.films.map(f => [f.id, f])), len = CHAPTERS[spin.chapter], word = $('#pdTitle'), row = $('#pdRow');
    // порядок в ряду — как постеры стоят на кольце слева направо, никто никого не перелетает. Угол общий, поэтому и ряд у всех один
    const T = spin.snapshot.reduce((s, x) => s + x.weight, 0); let a = 0;
    const five = spin.snapshot.map(s => { const t = ((a + s.weight / 2) / T + state.angle) * Math.PI * 2; a += s.weight; return { f: byId.get(s.id), x: Math.sin(t), z: Math.cos(t) }; })
      .filter(s => s.f).sort((p, q) => p.x - q.x);
    letters(word, spin.chapter);
    row.innerHTML = five.map(s => filmHtml(s.f)).join('');
    const cards = [...row.children], ids = five.map(s => s.f.id), walk = 3.1, back = 9.2, step = (back - 0.5 - walk) / five.length;
    cards.forEach((c, i) => { c.style.zIndex = Math.round(five[i].z * 9) + 10; }); // дальние пролетают за ближними
    play($('#parade'), spin, len, len, [
      [0, () => { wheel.light?.('spin'); lower(true); row.className = 'sw-row'; }],
      ...ignite(0.3, 0.12),
      [0.4, () => glow(word, true)],
      [1.6, () => glow(word, false, 200)],
      ...cards.map((c, i) => [1.95 + i * 0.07, () => { c.classList.add('out'); fly(c); wheel.hide?.(ids.slice(0, i + 1)); }]),
      [2.4, () => wheel.light?.('ember')],
      ...cards.map((c, i) => [walk + i * step, () => { cards.forEach(x => x.classList.toggle('on', x === c)); c.classList.add('seen'); wheel.land?.(); }]),
      [back - 0.5, () => { cards.forEach(c => c.classList.remove('on')); row.classList.add('all'); }],
      [back, () => { row.classList.add('bye'); wheel.light?.('spin'); cards.forEach((c, i) => fly(c, true, i * 30)); }],
      [back + 0.72, () => { wheel.hide?.(null); A(row, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: 60 }); lower(false); }],
    ]);
  }

  // ---- финал: весь вечер снова на кольце и гаснет фильм за фильмом → двое выходят по сторонам, между ними три строки →
  // загорается один, другой, лампа и «Финал» → выдержка, свет колеблется между ними → оба возвращаются на кольцо.
  // Строки у всех в комнате одинаковые: случайность берётся от id прокрута, поэтому у каждого финала свои
  const NUM1 = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  const NUM10 = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
  const numWord = n => (n < 20 ? NUM1[n] : n < 100 ? NUM10[n / 10 | 0] + (n % 10 ? ' ' + NUM1[n % 10] : '') : String(n));
  const crowd = n => ['', 'один', 'двое', 'трое', 'четверо', 'пятеро', 'шестеро', 'семеро'][n] || numWord(n); // «трое выбыли», но «десять выбыли»
  // столбцы строк: первая, вторая, третья; n — фильмов в вечере, выбыло n − 2
  const FIN_LINES = [
    [
      n => `${numWord(n)} ${plural(n, 'фильм', 'фильма', 'фильмов')}`,
      n => `${numWord(n)} ${plural(n, 'кандидат', 'кандидата', 'кандидатов')}`,
      n => `${numWord(n)} ${plural(n, 'фильм', 'фильма', 'фильмов')} на кону`,
      () => 'Один вечер', () => 'Попкорн на исходе', () => 'Вечер был долгим', () => 'Ставки росли весь вечер', () => 'Зал затих', () => 'Свет приглушён',
    ],
    [
      n => `${crowd(n - 2)} ${plural(n - 2, 'выбыл', 'выбыли', 'выбыли')}`,
      n => `${crowd(n - 2)} позади`,
      n => `${crowd(n - 2)} ${plural(n - 2, 'сошёл', 'сошли', 'сошли')} с дистанции`,
      n => `${crowd(n - 2)} не ${plural(n - 2, 'дожил', 'дожили', 'дожили')} до титров`,
      n => `${numWord(n - 2)} ${plural(n - 2, 'фильм', 'фильма', 'фильмов')} в архив`,
      () => 'Остальные в титрах', () => 'Колесо было беспощадно', () => 'Отсев окончен', () => 'Выжили не все',
    ],
    [
      () => 'Остались двое', () => 'Двое лицом к лицу', () => 'Победит один', () => 'Останется один', () => 'Решит один прокрут',
      () => 'Последняя дуэль', () => 'Ставки сделаны', () => 'Двое. Одно колесо', () => 'Что смотрим сегодня?',
    ],
  ];
  // вечер из двух фильмов: никто не выбывал, строки про отсев не подходят
  const FIN_DUO = [['Два фильма', 'Один вечер', 'Решит один прокрут'], ['Двое с самого начала', 'Без разминки', 'Победит один'], ['Два фильма', 'Сразу к делу', 'Что смотрим сегодня?']];
  // случайные числа от строки: у всех в комнате одна и та же последовательность
  function seeded(seed) {
    let a = 0;
    for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 2654435761) >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  // одинаковые корни рядом звучат как повтор: «Ставки росли…» и «Ставки сделаны» вместе не ставим
  const finRoots = t => (t.toLowerCase().match(/[а-яё]{5,}/g) || []).map(w => w.slice(0, 5));
  function finLines(n, rnd) {
    const any = a => a[rnd() * a.length | 0];
    for (let k = 0; k < 200; k++) {
      const txt = n <= 2 ? any(FIN_DUO) : FIN_LINES.map(p => any(p)(n));
      const r = txt.flatMap(finRoots);
      if (new Set(r).size === r.length) return txt;
    }
    return n <= 2 ? FIN_DUO[0] : FIN_LINES.map(p => p[0](n));
  }
  function showFinale(spin) {
    const byId = new Map(state.films.map(f => [f.id, f])), snap = spin.snapshot.filter(s => byId.has(s.id));
    if (snap.length < 2) return;
    const outs = state.films.filter(f => state.eliminated.includes(f.id)), n = outs.length + 2;
    // выбывшие встают на кольцо так, чтобы финалистов было видно: по обе стороны от метки, а когда фильмов мало и бока смотрят
    // в сторону — один под меткой, другой напротив. Угол менять нельзя, поэтому считаем места
    const at = ((-state.angle % 1) + 1) % 1 * n - 0.5, spot = (n > 8 ? [at - 1, at + 1] : [at, at + n / 2]).map(x => (Math.round(x) % n + n) % n), first = Math.min(...spot), last = Math.max(...spot);
    const w = snap.reduce((s, x) => s + x.weight, 0) / 2, two = snap.map(s => wheelItem(byId.get(s.id), s.weight)), evening = outs.map(f => wheelItem(f, w));
    evening.splice(first, 0, two[0]); evening.splice(last, 0, two[1]);
    const far = i => { const x = Math.abs(i - at) % n; return Math.min(x, n - x); };
    const dark = evening.map((it, i) => [it.id, far(i)]).filter(([id]) => !two.some(x => x.id === id)).sort((p, q) => q[1] - p[1]).map(p => p[0]); // темнота подходит с дальней стороны
    const pair = (first === spot[0] ? two : [two[1], two[0]]).map(i => byId.get(i.id)), ids = pair.map(f => f.id);

    const text = finLines(n, seeded(spin.sid)).map(t => t[0].toUpperCase() + t.slice(1)), duel = $('#fnDuel');
    duel.className = 'sw-duel';
    duel.innerHTML = filmHtml(pair[0]) + '<div class="sw-mid"><p></p><p></p><p></p><div class="sw-word"></div></div>' + filmHtml(pair[1]);
    const [one, mid, other] = duel.children, [l1, l2, l3, word] = mid.children, both = [one, other];
    [l1, l2, l3].forEach((p, i) => letters(p, text[i]));
    letters(word, 'Финал');
    $('#fnSay').textContent = '';
    const lit = (...on) => both.forEach(c => { if (on.includes(c)) c.classList.add('seen'); c.classList.toggle('on', on.includes(c)); });
    const line = (p, t) => [[t, () => glow(p, true, 250)], [t + 0.75, () => glow(p, false, 150)]];
    play($('#finale'), spin, FIN_LEN, FIN_LEN, [
      [0, () => {
        if (settings.sound) { show.song = true; Sfx.songPlay(FIN_SONG, () => FIN_LEN - (spin.startedAt - Date.now() - serverOffset) / 1000); }
        wheel.light?.('spin'); lower(true);
        if (show.calm) return;
        wheel.onTick = () => {}; // кольцо собирается под музыку, щелчки в неё врезались бы
      }],
      // место выбывшим даём понемногу: доля на кольце растёт ровно, и финалисты отъезжают плавно, а не перескакивают.
      // Зашедшему позже выбывшие уже не нужны
      ...(outs.length ? Array.from({ length: 12 }, (_, k) => [k * 0.07, () => {
        const f = (1 - Math.cos((k + 1) / 12 * Math.PI)) / 2 * outs.length / n, part = 2 * f / (1 - f) / outs.length;
        if (!show.calm && late < 1500) wheel.setItems(evening.map(it => (two.includes(it) ? it : { ...it, weight: w * part })));
      }]) : []),
      ...dark.map((_, i) => [1 + i / dark.length * 1.2, () => { if (!show.calm) wheel.spotlight([...dark.slice(i + 1), ...ids]); }]),
      [calm() ? 0.5 : 2.96, () => { both.forEach(c => { c.classList.add('out'); fly(c); }); wheel.hide?.(ids); wheel.light?.('ember'); }],
      [3.9, () => { if (!show.calm) wheel.setItems(two); }], // выбывшие уходят в пол уже в темноте
      [calm() ? 0.5 : 3.7, () => duel.classList.add('face')],
      ...line(l1, 3.45), ...line(l2, 4.6), ...line(l3, 5.7),
      [7.05, () => { lit(one); wheel.land?.(); }],
      [7.65, () => { lit(one, other); wheel.land?.(); }],
      [FIN_HIT, () => { wheel.light?.('spin'); wheel.land?.(); glow(word, true, 120, 250); $('#fnSay').textContent = `Финал: ${pair[0].title} против ${pair[1].title}`; }],
      [9.55, () => lit(one)],
      [10.15, () => lit(other)],
      [10.7, () => lit(one, other)],
      [10.9, () => { show.song = false; Sfx.songFade(1.1); glow(word, false, 200); if (!show.calm) duel.classList.remove('face'); }], // музыка затихает без обрыва, хвост звучит под стартом
      [11.04, () => { duel.classList.add('bye'); fly(one, true); fly(other, true); }],
      [11.76, () => { wheel.hide?.(null); A(duel, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: 60 }); lower(false); }],
    ]);
  }

  Object.assign(window, { showDrama, hideShow, hideFinale });
})();

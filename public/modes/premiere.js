'use strict';
// «Фильм года»: короткий фильм о компании, который идёт у всех в комнате одновременно. Снят на сцене комнаты: главный актёр — кольцо (lantern.js).
// Грузится по требованию (mode('premiere') в room.js), стили — modes/premiere.css, каркас — #premiere и #premiereModal в room.html,
// данные — server.js yearFacts, показ — state.premiere { year, at, len, by, pid }, звук — Sfx.film в audio.js.
//   openPremiere()  афиша с одной кнопкой (плашка справа сверху и пункт в «Ещё»)
//   syncPremiere()  пришло состояние комнаты: показ начался, идёт или остановлен
// Сцена — { len, html, go(el) }. go на входе расставляет анимации (A, show, glow, fade) и события (cue) по секундам сцены и может вернуть
// функцию кадра. Всё считается от серверного at, поэтому зашедший посреди и проснувшаяся вкладка попадают в то же место: анимации
// перематываются, прошедшие события выполняются сразу, угол кольца — функция времени.
(() => {
  const MONTH = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const counted = (n, ...forms) => `${n} ${plural(n, ...forms)}`, one = v => v.toFixed(1).replace('.', ','), q = f => `«${noHang(f.title)}»`;
  let film = null; // показ на экране: { at, year, scenes, len, calm, i — номер сцены }
  let gone = 0;    // at показа, который закрыли у себя
  let S = null;    // сцена, которая расставляется или идёт: { el, x — секунда сцены, cues, frame, all — её анимации }

  // ---------- инструменты сцены ----------
  const A = (el, frames, at, dur, easing = 'cubic-bezier(.2, .8, .2, 1)', fill = 'both') => { const a = el.animate(frames, { duration: dur * 1000, delay: at * 1000, fill, easing }); a.currentTime = S.x * 1000; S.all.push(a); return a; };
  const show = (el, at, dur = 0.7, from = 'translateY(.4em)') => A(el, [{ opacity: 0, transform: film.calm ? 'none' : from }, { opacity: 1, transform: 'none' }], at, dur);
  const fade = (el, at, dur = 0.35) => A(el, [{ opacity: 1 }, { opacity: 0 }], at, dur, 'ease-in', 'forwards'); // только forwards: иначе перебила бы появление
  const cue = (at, fn) => S.cues.push({ at, fn });
  const push = (el, len) => film.calm || A(el, [{ scale: 1 }, { scale: 1.045 }], 0, len, 'linear'); // камера всё время чуть подъезжает
  // слова загораются от середины к краям, как «Финал» в заставках
  const letters = s => noHang(s).split(' ').map(w => `<span>${[...w].map(c => `<i>${esc(c)}</i>`).join('')}</span>`).join(' ');
  function glow(el, at, spread = 0.4, dur = 0.6) {
    const all = [...el.querySelectorAll('i')], mid = (all.length - 1) / 2 || 1;
    all.forEach((c, i) => A(c, [{ opacity: 0 }, { opacity: 1 }], at + Math.abs(i - mid) / mid * spread, dur, 'ease-out'));
  }
  // звук — только вовремя: догоняющему прошедшие не играем. Без клика по странице браузер звук не даст, а накопленное потом выпалил бы разом
  let late = 0;
  const snd = (name, ...args) => { if (settings.sound && late < 0.35 && navigator.userActivation?.hasBeenActive !== false) Sfx.film[name](...args); };
  const chord = (i, sec) => { if (!state.music || state.music.pausedAt != null) snd('chord', i, sec); }; // в комнате играет трек — аккорды с ним спорили бы
  // крупнее, чем влезает, — меньше кегль
  function fit(el, h = Infinity, box = el) {
    let fs = parseFloat(getComputedStyle(el).fontSize);
    for (let i = 0; i < 26 && (box.scrollWidth > box.clientWidth + 1 || el.offsetHeight > h); i++) el.style.fontSize = `${fs *= 0.93}px`;
  }

  // ---------- кадр и кольцо ----------
  let W = 0, H = 0, bar = 0, slim = false;
  function measure() {
    W = innerWidth; H = innerHeight; slim = W < H;
    bar = Math.round(slim ? H * 0.13 : clamp((H - W / 2.2) / 2, H * 0.08, H * 0.14));
    const s = $('#premiere').style; s.setProperty('--bar', `${bar}px`); s.setProperty('--u', `${(slim ? W / 50 : Math.min(W, (H - 2 * bar) * 1.9) / 100).toFixed(2)}px`);
  }
  const PLACE = { // где стоит кольцо (layout в lantern.js); низ кадра — H - bar
    low: () => ({ cx: W / 2, width: slim ? W * 1.9 : Math.min(W * 0.94, H * 1.8), bottom: H - bar - 14, frontHeight: (H - 2 * bar) * 0.3, top: bar + (H - 2 * bar) * 0.56 }),
    stage: () => ({ cx: W / 2, width: slim ? W * 1.7 : Math.min(W * 0.86, H * 1.6), bottom: H - bar - 20, frontHeight: (H - 2 * bar) * (slim ? 0.5 : 0.68), top: bar + (H - 2 * bar) * 0.44 }),
    table: () => ({ cx: W / 2, width: slim ? W * 1.7 : Math.min(W * 0.86, H * 1.7), bottom: H - bar - 20, frontHeight: (H - 2 * bar) * 0.38, top: bar + (H - 2 * bar) * 0.42 }),
    side: () => (slim ? { cx: W / 2, width: W * 1.7, bottom: H - bar - 14, frontHeight: H * 0.2, top: H * 0.58 } : { cx: W * 0.73, width: W * 0.5, bottom: H - bar - 70, frontHeight: (H - 2 * bar) * 0.46, top: bar + (H - 2 * bar) * 0.3 }),
    solo: () => ({ cx: W / 2, width: slim ? W * 1.7 : Math.min(W * 0.8, H * 1.5), bottom: H - bar - 24, frontHeight: (H - 2 * bar) * (slim ? 0.5 : 0.66), top: bar + (H - 2 * bar) * 0.4 }),
  };
  // без кольца (плоское колесо, «уменьшить движение») его место занимает ряд постеров внизу кадра
  const ring = {
    items(list) {
      if (film.calm) {
        const box = $('#prShelf'), n = list.length, has = new Set();
        box.style.setProperty('--n', n < 2 ? 15 : n < 7 ? 8.5 : n < 15 ? 5.6 : n < 29 ? 5 : 3.6); // ширина постера: все стоят на экране
        for (const x of [...box.children]) if (list.some(f => f.id === x.dataset.id)) has.add(x.dataset.id); else x.remove();
        for (const f of list) if (!has.has(f.id)) box.append(mkEl(`<i data-id="${esc(f.id)}" style="${posterStyle(f)}">${f.poster ? '' : initial(f.title)}</i>`));
      } else wheel.setItems(list.map(f => wheelItem({ ...f, addedById: f.pid }, 1)));
    },
    lit(ids) { if (film.calm) for (const x of $('#prShelf').children) x.classList.toggle('dim', Boolean(ids) && !ids.includes(x.dataset.id)); else wheel.spotlight(ids); },
    light(mode, spot) { if (film.calm) $('#prShelf').classList.toggle('gone', mode === 'winner'); else wheel.light(mode, spot); },
    place(name) { $('#prShelf').dataset.at = name; if (!film.calm) wheel.layout(PLACE[name]()); },
    hide(id) { if (!film.calm) wheel.hide(id); },
    land() { if (!film.calm) wheel.land(); },
    rect(id) { return film.calm || late > 0.5 ? null : wheel.rect(id); },
  };
  // постер страницей: крупная картинка поверх маленькой, без постера — та же карточка с названием, что на кольце
  const large = f => pimg(f.poster).replace('kp_small', 'kp').replace(/w342(?=%2F|\/)/, 'w780');
  function pic(f) {
    if (f.poster) return `background-image:url('${esc(large(f))}'),url('${esc(pimg(f.poster))}')`;
    const c = Object.assign(document.createElement('canvas'), { width: 480, height: 720 });
    Lantern.prototype.titled(c.getContext('2d'), f.title, 480, 720);
    return `background-image:url(${c.toDataURL()})`;
  }

  // ---------- сценарий: из данных года ----------
  const ROLES = {
    king: ['Любимчик судьбы', n => counted(n, 'фильм выпал', 'фильма выпали', 'фильмов выпало')],
    hand: ['Рука судьбы', n => counted(n, 'прокрут', 'прокрута', 'прокрутов')],
    villain: ['Злодей', n => `ставит в среднем ${one(n)}`],
    kind: ['Добрая душа', n => `ставит в среднем ${one(n)}`],
    director: ['Режиссёр', n => `оценка фильмов ${one(n)}`],
    composer: ['Композитор', n => counted(n, 'трек', 'трека', 'треков')],
    voice: ['Голос из зала', n => counted(n, 'реакция', 'реакции', 'реакций')],
    teller: ['Рассказчик', n => counted(n, 'сообщение', 'сообщения', 'сообщений')],
    '': ['В роли себя', n => (n ? ROLES.king[1](n) : '')],
  };
  function script(d) {
    const list = [], films = d.films, n = films.length, add = (len, say, html, go) => list.push({ len, say, html, go });
    const name = pid => d.names[pid] || 'Без имени', spot = (i, k = n) => -(i + 0.5) / k, idx = f => films.findIndex(x => x.id === f.id);
    const ava = (pid, cls = 'pr-ava') => avaHtml(pid, name(pid), prof(pid), avatarFor(pid), cls);
    let a = 0; // угол, на котором кольцо осталось после прошлой сцены
    // путь кольца к углу b в сторону прокрута (turns — лишних оборотов); вернёт угол по доле пути
    const travel = (b, turns = 0) => { const from = a, way = ((b - a) % 1 + 1) % 1 + turns; a = from + way; return k => from + way * k; };

    // ---- ракорд 3-2-1 ----
    add(3.5, '', '<canvas class="pr-leader"></canvas>', el => {
      cue(0, () => { ring.place('table'); ring.items([]); ring.lit(null); ring.hide(null); ring.light('ember'); });
      [0, 1, 2].forEach(k => cue(k, () => snd('leader')));
      cue(2.96, () => snd('leader', true));
      return leader(el.firstChild);
    });

    // ---- лампа зажигается, фильмы года по одному встают на стол ----
    {
      const months = [], when = [], per = clamp(n * 0.24, 2.6, 7) / n;
      films.forEach((f, i) => { const m = monthKey(f.at); if (months.at(-1)?.m !== m) months.push({ m, from: i, n: 0 }); months.at(-1).n++; });
      let t = 3;
      for (const m of months) { m.at = t; const len = Math.max(0.6, m.n * per); for (let i = 0; i < m.n; i++) when.push(t + (i + 0.3) / m.n * len); t += len; }
      const len = t + 1.9, turn = travel(0.36);
      add(len, `Reelette представляет. ${MONTH[Number(months[0].m.slice(5)) - 1]}`, `<div class="pr-top"><h2>${letters('Reelette')} <span class="m">${letters('представляет')}</span></h2></div><div class="pr-top"><b class="pr-month"><span></span></b></div>`, el => {
        const [first, second] = el.children, word = second.querySelector('span');
        cue(0, () => { ring.place('table'); ring.items([]); ring.lit(null); ring.hide(null); ring.light('ember'); });
        cue(0.5, () => { snd('lamp'); ring.light('spin'); ring.land(); });
        cue(0.6, () => chord(0, 3));
        glow(first, 0.8); fade(first, 2.5);
        months.forEach(m => cue(m.at, () => roll(word, MONTH[Number(m.m.slice(5)) - 1], [0, 0.6], late > 0.3)));
        when.forEach((x, i) => cue(x, () => { ring.items(films.slice(0, i + 1)); snd('note', i); }));
        fade(second, len - 0.4);
        // новый фильм встаёт ближе всех к зрителю: угол идёт за их числом, потом кольцо проворачивается целиком
        return x => { let k = 0; while (k < n && when[k] < x) k++; const part = k && k < n ? smooth(when[k - 1], when[k], x) : 0; return mix(0.5 / Math.max(1, k), 0.5 / Math.min(n, k + 1), part) - 0.5 / n + turn(smooth(t - 0.6, len + 0.4, x)); };
      });
    }

    // ---- название ----
    {
      const turn = travel(a + 0.12);
      add(4.8, `${state.name}, ${d.year}`, `<div class="pr-top"><h1 class="pr-title">${letters(state.name)}<span class="m">${letters(d.year)}</span></h1></div>`, el => {
        const h = el.firstChild.firstChild, year = h.lastElementChild;
        fit(h, (H - 2 * bar) * 0.47);
        cue(0, () => { ring.place('low'); ring.items(films); ring.lit(null); ring.hide(null); ring.light('ember'); });
        cue(0.5, () => { snd('hit'); ring.land(); });
        [...h.children].filter(c => c !== year).forEach(c => glow(c, 0.45, 0.12, 0.3));
        glow(year, 1.5, 0.3); push(h, 4.8); fade(h, 4.4);
        return x => turn(x / 4.8);
      });
    }

    // ---- в главных ролях ----
    {
      const solo = d.cast.length > 7 ? d.cast.slice(0, 6) : d.cast, rest = d.cast.slice(solo.length);
      const still = a, first = 1.7;
      add(first, 'В главных ролях', `<div class="pr-top"><h2>${letters('В главных ролях')}</h2></div>`, el => {
        cue(0, () => { ring.place('low'); ring.items(films); ring.lit([]); ring.hide(null); ring.light('spin'); });
        glow(el.firstChild, 0.15, 0.3); fade(el.firstChild, first - 0.3, 0.3);
        return () => still;
      });
      solo.forEach((p, i) => {
        // кольцо подводит ближайший фильм этого человека, остальные его фильмы горят вместе с ним
        const own = films.map((f, k) => [f, k]).filter(([f]) => f.pid === p.pid), way = k => ((spot(k) - a) % 1 + 1) % 1;
        const next = own.map(([, k]) => k).sort((x, y) => (way(x) < 0.03 ? 1 : way(x)) - (way(y) < 0.03 ? 1 : way(y)))[0], turn = next === undefined ? travel(a + 0.2) : travel(spot(next));
        const [role, fact] = ROLES[p.role], len = 2.9;
        add(len, `${name(p.pid)}: ${role}`, `<div class="pr-cast${i % 2 ? ' flip' : ''}">${ava(p.pid)}<div><b>${nick(p.pid, name(p.pid))}</b><h2 class="m">${role}</h2><p>${fact(p.n)}</p></div></div>`, el => {
          const box = el.firstChild, [face, text] = box.children, side = i % 2 ? -1 : 1;
          const size = () => fit(text.firstChild, Infinity, text.querySelector('.nick'));
          size(); document.fonts.ready.then(size);
          cue(0, () => { ring.place('low'); ring.items(films); ring.lit(own.map(([f]) => f.id)); ring.hide(null); ring.light('spin'); });
          cue(0.05, () => chord(i + 1));
          show(face, 0.1, 0.9, `translateX(${side * 3}em) scale(.9)`);
          show(text.children[0], 0.25, 0.7, `translateX(${side * 0.5}em)`); show(text.children[1], 0.7); show(text.children[2], 1.05);
          push(box, len); fade(box, len - 0.3, 0.3);
          return x => turn(smooth(0, 1.2, x));
        });
      });
      if (rest.length) {
        const turn = travel(a + 0.3);
        add(3.4, `А также ${rest.map(p => name(p.pid)).join(', ')}`, `<div class="pr-also"><h2 class="m">А также</h2><div>${rest.slice(0, 8).map(p => `<figure>${ava(p.pid, 'pr-ava small')}<figcaption>${nick(p.pid, name(p.pid))}</figcaption></figure>`).join('')}</div></div>`, el => {
          const [h, row] = el.firstChild.children;
          cue(0, () => { ring.place('low'); ring.items(films); ring.lit(films.filter(f => rest.some(p => p.pid === f.pid)).map(f => f.id)); ring.hide(null); ring.light('spin'); });
          cue(0.05, () => chord(3));
          show(h, 0.1); [...row.children].forEach((x, k) => show(x, 0.3 + k * 0.12)); push(el.firstChild, 3.4); fade(el.firstChild, 3.1, 0.3);
          return x => turn(smooth(0, 1.6, x));
        });
      }
    }

    // ---- кино-возраст, как Listening Age у Spotify: у всех вопрос, зал гадает вслух, потом числа по одному от младшего к старшему ----
    const ages = d.cast.map(p => (d.ages || []).find(x => x.pid === p.pid)).filter(Boolean).slice(0, 6);
    if (ages.length > 1) {
      const order = [...ages].sort((x, y) => x.age - y.age), from = 2.6, each = 0.95, peak = from + order.length * each + 0.3, len = peak + 2.4, turn = travel(a + 0.16);
      const oldest = order.at(-1).age > order.at(-2).age ? order.at(-1) : null; // поровну — старшего не выделяем
      add(len, `Кино-возраст. ${order.map(x => `${name(x.pid)}: ${x.age}`).join(', ')}`,
        `<div class="pr-group"><h2>${letters('Кино-возраст')}</h2><p class="pr-sub">по годам ваших фильмов</p><div class="pr-faces">${ages.map(x => `<figure>${ava(x.pid, 'pr-ava small')}<figcaption>${nick(x.pid, name(x.pid))}</figcaption><b class="pr-age">?</b></figure>`).join('')}</div></div>`, el => {
          const box = el.firstChild, [h, sub, row] = box.children, figs = [...row.children], nums = figs.map(f => f.lastChild);
          const at = x => from + order.indexOf(x) * each;
          cue(0, () => { ring.place('low'); ring.items(films); ring.lit([]); ring.hide(null); ring.light('spin'); });
          cue(0.05, () => chord(2));
          glow(h, 0.15, 0.3); show(sub, 0.7); figs.forEach((f, i) => show(f, 1 + i * 0.1));
          order.forEach((x, k) => cue(at(x), () => { ring.lit(films.filter(f => f.pid === x.pid).map(f => f.id)); snd('note', k * 2); }));
          if (oldest) {
            const f = figs[ages.indexOf(oldest)];
            cue(peak, () => { ring.lit(films.filter(g => g.pid === oldest.pid).map(g => g.id)); snd('hit'); });
            figs.forEach(g => (g === f ? film.calm || A(g, [{ transform: 'none' }, { transform: 'scale(1.16)' }], peak, 0.6, 'cubic-bezier(.34, 1.56, .64, 1)', 'forwards') : A(g, [{ opacity: 1 }, { opacity: 0.3 }], peak, 0.4, 'ease-out', 'forwards')));
          }
          push(box, len); fade(box, len - 0.35, 0.3);
          // число набегает от 18 до возраста; ширина — под итоговое, чтобы имя над ним не дёргалось
          nums.forEach((b, i) => { setText(b, String(ages[i].age)); b.style.minWidth = `${b.offsetWidth}px`; setText(b, '?'); });
          return x => { ages.forEach((p, i) => { const k = clamp((x - at(p)) / 0.55, 0, 1); setText(nums[i], x < at(p) ? '?' : String(Math.round(18 + (p.age - 18) * (film.calm ? 1 : 1 - (1 - k) ** 3)))); }); return turn(smooth(0, len, x)); };
        });
    }

    // ---- числа года: кольцо крутится, постеры сливаются в ленту, а встаёт оно на фильме следующей сцены ----
    {
      const hours = Math.round(d.minutes / 60), rows = [[n, 'фильм', 'фильма', 'фильмов'], [hours, 'час', 'часа', 'часов'], [d.spins, 'прокрут', 'прокрута', 'прокрутов']].filter(r => r[0] > 0);
      const each = 2.2, len = rows.length * each + 0.9, turn = travel(spot(d.split ? idx(d.split) : d.nominees.length ? idx(d.nominees[0]) : 0), Math.round(len * 0.9)), go = x => Wheel.ease(clamp(x / len, 0, 1), 2.6, 0.25);
      add(len, rows.map(r => counted(...r)).join(', '), rows.map(([v, ...forms]) => `<div class="pr-top"><p class="pr-num"><b>${v}</b><span>${plural(v, ...forms)}</span></p></div>`).join(''), el => {
        const all = [...el.children], nums = all.map(x => x.querySelector('b')), words = all.map(x => x.querySelector('span'));
        // цифры набегают, слово склоняется за ними, а строка не дёргается: ширина под самое длинное число и самую длинную форму слова
        nums.forEach(b => { b.style.minWidth = `${b.offsetWidth}px`; });
        words.forEach((w, i) => { w.style.minWidth = `${Math.max(...rows[i].slice(1).map(s => { setText(w, s); return w.offsetWidth; }))}px`; setText(w, plural(rows[i][0], ...rows[i].slice(1))); });
        cue(0, () => { ring.place('low'); ring.items(films); ring.lit(null); ring.hide(null); ring.light('spin'); if (settings.sound && navigator.userActivation?.hasBeenActive !== false && !film.calm) Sfx.spinStart(() => Math.abs(wheel.vel || 0)); });
        cue(len - 0.5, () => Sfx.spinStop());
        all.forEach((x, i) => { show(x, i * each + 0.15, 0.4); fade(x, i === all.length - 1 ? len - 0.3 : (i + 1) * each - 0.12, 0.24); });
        return x => { nums.forEach((b, i) => { const v = Math.round(rows[i][0] * (film.calm ? 1 : 1 - (1 - clamp((x - i * each - 0.15) / 1.1, 0, 1)) ** 3)); setText(b, String(v)); setText(words[i], plural(v, ...rows[i].slice(1))); }); return turn(go(x)); };
      });
    }

    // ---- драма: постер самого спорного фильма рвётся пополам ----
    if (d.split) {
      const f = d.split, len = 7.4, still = a;
      const tear = Array.from({ length: 15 }, (_, i) => [50 + ((i * 37) % 11 - 5) * 0.9 + (i % 2 ? 1.6 : -1.6), i / 14 * 100]), cut = (dx, left) => `polygon(${left ? '0 0' : '100% 0'}, ${tear.map(([x, y], i) => `${(x + dx * (1 + (i * 5 % 3) * 0.5)).toFixed(1)}% ${y.toFixed(1)}%`).join(', ')}, ${left ? '0 100%' : '100% 100%'})`;
      const half = left => `<div class="pr-half"><i style="clip-path:${cut(left ? 1.3 : -1.3, left)}"></i><i style="clip-path:${cut(0, left)};${pic(f)}"></i></div>`;
      const who = x => `<div class="pr-judge"><b>${x.score}</b>${ava(x.pid, 'pr-ava small')}<span>${nick(x.pid, name(x.pid))}</span></div>`;
      add(len, `Самый спорный фильм, ${f.title}. ${name(f.lo.pid)}: ${f.lo.score}, ${name(f.hi.pid)}: ${f.hi.score}`,
        `<div class="pr-tear"><b style="${pic(f)}"></b>${half(true)}${half(false)}</div>${who(f.lo)}${who(f.hi)}<h2 class="pr-foot"><span class="m">Самый спорный</span> ${esc(noHang(f.title))}</h2>`, el => {
          const [box, lo, hi, foot] = el.children, [whole, l, r] = box.children;
          fit(foot, slim ? H * 0.14 : (H - 2 * bar) * 0.13);
          cue(0, () => { ring.place('low'); ring.items(films); ring.lit([f.id]); ring.hide(null); ring.light('spin'); });
          cue(0.55, () => {
            const from = ring.rect(f.id), to = box.getBoundingClientRect(); ring.hide(f.id); ring.light('winner', { x: to.left + to.width / 2, bottom: to.bottom, width: to.width }); chord(1, 2);
            A(box, from ? [{ opacity: 1, transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width})` }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], 0.55, 0.9, 'cubic-bezier(.3, 0, .1, 1)');
            fade(box, len - 0.35);
          });
          show(foot, 1);
          const rip = 2.5, gap = slim ? 30 : 44; // на сколько расходятся половины, % ширины постера
          cue(rip, () => snd('rip'));
          A(whole, [{ opacity: 1 }, { opacity: 0 }], rip, 0.01, 'linear');
          [[l, -1], [r, 1]].forEach(([x, s]) => {
            A(x, [{ opacity: 0 }, { opacity: 1 }], rip, 0.01, 'linear');
            if (film.calm) A(x, [{ transform: 'none' }, { transform: `translateX(${s * gap}%)` }], rip, 0.01);
            else A(x, [{ transform: 'none', easing: 'cubic-bezier(.5, 0, .8, .5)' }, { transform: `rotate(${s * 7}deg)`, offset: 0.3, easing: 'cubic-bezier(.1, .8, .2, 1)' }, { transform: `translateX(${s * gap}%) rotate(${s * 4}deg)` }], rip, 1.2, 'linear');
          });
          show(lo, rip + 0.75, 0.6, 'translateX(-1.5em)'); show(hi, rip + 1.15, 0.6, 'translateX(1.5em)');
          cue(rip + 0.75, () => snd('hit')); [lo, hi, foot].forEach(x => fade(x, len - 0.35));
          return () => still;
        });
    }

    // ---- кино-близнецы и антиподы: у кого оценки ближе всех и дальше всех. Близнецы съезжаются, антиподы разъезжаются ----
    for (const [p, title, near] of [[d.twins, 'Кино-близнецы', true], [d.rivals, 'Антиподы', false]]) {
      if (!p || !d.names[p.a] || !d.names[p.b]) continue;
      const len = 4.8, turn = travel(a + 0.08), same = p.diff < 0.05;
      const tell = same ? `оценки совпали все ${counted(p.n, 'раз', 'раза', 'раз')}` : `оценки расходятся в среднем на ${one(p.diff)} балла`;
      add(len, `${title}: ${name(p.a)} и ${name(p.b)}, ${tell}`, `<div class="pr-group pr-pair${near ? ' near' : ''}"><h2>${letters(title)}</h2><div class="pr-faces">${[p.a, p.b].map(pid => `<figure>${ava(pid)}<figcaption>${nick(pid, name(pid))}</figcaption></figure>`).join('')}</div><p class="pr-sub">${esc(tell)}</p></div>`, el => {
        const box = el.firstChild, [h, row, sub] = box.children;
        cue(0, () => { ring.place('low'); ring.items(films); ring.lit(p.ids || []); ring.hide(null); ring.light('spin'); });
        cue(0.05, () => chord(near ? 1 : 3));
        glow(h, 0.1, 0.3);
        [...row.children].forEach((f, i) => { const s = (i ? 1 : -1) * (near ? 1 : -1); show(f, 0.35, 1.2, `translateX(${s * 4}em)`); });
        show(sub, 1.5); push(box, len); fade(box, len - 0.35, 0.3);
        return x => turn(smooth(0, len, x));
      });
    }

    // ---- «Угадайте»: викторина, как в Wrapped Party. Отвечают вслух, через пять секунд загорается правильный ----
    const quiz = d.cast.length > 2 ? (d.quiz || []).filter(x => d.cast.some(p => p.pid === x.who)) : [];
    if (quiz.length) {
      const still = a;
      add(1.8, 'Угадайте', `<div class="pr-top"><h2>${letters('Угадайте')}</h2></div>`, el => {
        cue(0, () => { ring.place('low'); ring.items(films); ring.lit([]); ring.hide(null); ring.light('spin'); });
        cue(0.05, () => chord(0, 2));
        glow(el.firstChild, 0.1, 0.3); fade(el.firstChild, 1.5, 0.3);
        return () => still;
      });
      const seats = d.cast.map(p => p.pid);
      quiz.forEach((x, i) => {
        const ask = x.kind === 'most' ? 'Кто насмотрел больше всех?' : x.kind === 'score' ? `Кто оценил фильм ${q(x)} на ${x.score}?` : `Чей фильм ${q(x)}?`;
        const tell = x.kind === 'most' ? counted(x.hours, 'час кино', 'часа кино', 'часов кино') : `${x.kind === 'score' ? 'остальные в среднем' : 'средняя оценка'} ${one(x.avg)}`;
        // ответ и трое первых по числу вечеров, в том же порядке, что в титрах: место ответа ничего не выдаёт
        const opts = [x.who, ...seats.filter(pid => pid !== x.who).slice(0, 3)].sort((u, v) => seats.indexOf(u) - seats.indexOf(v));
        // кольцо подвозит фильм из вопроса к зрителю: про оценку — сразу, «чей фильм» — после ответа
        const len = 8.6, open = 1.2, shut = 6.2, at = x.kind === 'most' ? -1 : idx(x), turn = travel(at < 0 ? a + 0.1 : spot(at)), go = at < 0 ? k => smooth(0, len, k) : x.kind === 'score' ? k => smooth(0, 1.4, k) : k => smooth(shut, shut + 1.4, k);
        add(len, ask, `<div class="pr-group pr-quiz"><h2>${esc(ask)}</h2><div class="pr-faces">${opts.map(pid => `<figure>${ava(pid, 'pr-ava small')}<figcaption>${nick(pid, name(pid))}</figcaption></figure>`).join('')}</div><i class="pr-clock"></i><p class="pr-sub">${esc(tell)}</p></div>`, el => {
          const box = el.firstChild, [h, row, clock, sub] = box.children, figs = [...row.children], right = figs[opts.indexOf(x.who)];
          fit(h, (H - 2 * bar) * 0.26);
          // «чей фильм» постер не подсвечивает до ответа: по цвету отделки угадали бы автора
          cue(0, () => { ring.place('low'); ring.items(films); ring.lit(x.kind === 'score' ? [x.id] : []); ring.hide(null); ring.light('spin'); });
          cue(0.05, () => chord(i + 1, 2.6));
          show(h, 0.1); figs.forEach((f, k) => show(f, 0.5 + k * 0.12)); show(clock, 0.9, 0.3);
          A(clock, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], open, shut - open, 'linear');
          fade(clock, shut, 0.2);
          [3, 2, 1].forEach(k => cue(shut - k, () => snd('leader')));
          cue(shut, () => { snd('leader', true); chord(i + 2, 2.4); ring.lit(x.kind === 'most' ? null : [x.id]); setText($('#prSay'), `${name(x.who)}, ${tell}`); });
          figs.forEach(f => (f === right ? film.calm || A(f, [{ transform: 'none' }, { transform: 'scale(1.18)' }], shut, 0.6, 'cubic-bezier(.34, 1.56, .64, 1)', 'forwards') : A(f, [{ opacity: 1 }, { opacity: 0.22 }], shut, 0.4, 'ease-out', 'forwards')));
          show(sub, shut + 0.3); push(box, len); fade(box, len - 0.35, 0.3);
          return k => turn(go(k));
        });
      });
    }

    // ---- «Фильм года»: номинанты, дробь, темнота, победитель ----
    if (d.nominees.length) {
      const best = d.nominees[0], few = films.filter(f => d.nominees.some(x => x.id === f.id)).map(f => d.nominees.find(x => x.id === f.id)), k = few.length, ids = few.map(f => f.id); // по порядку года: он не выдаёт места
      const card = 2.3, each = 1.7, walk = k > 1 ? 3 : 0, dark = card + (k > 1 ? k * each : 0) + walk, flash = dark + 0.9, len = flash + 5.6;
      const turns = k > 1 ? few.map((_, i) => travel(spot(i, k))) : [travel(spot(0, 1))], roam = travel(spot(ids.indexOf(best.id), k), 1);
      add(len, 'Фильм года', `<div class="pr-top"><h2>${letters('Фильм года')}</h2></div>${k > 1 ? few.map(f => `<div class="pr-top"><h2 class="pr-nom">${esc(noHang(f.title))}</h2></div>`).join('') : ''}<div class="pr-win"><i></i><h2>${esc(noHang(best.title))}</h2><p>${ava(best.pid, 'ava')}<span>${nick(best.pid, name(best.pid))}, средняя ${one(best.avg)}</span></p></div>`, el => {
        const all = [...el.children], head = all[0], win = all.at(-1), noms = all.slice(1, -1), [seat, title, meta] = win.children;
        noms.forEach(x => fit(x.firstChild, (H - 2 * bar) * 0.34)); fit(title, slim ? H * 0.16 : (H - 2 * bar) * 0.15);
        const to = seat.getBoundingClientRect(), po = posterEl({ ...best, addedById: best.pid }, { left: to.left, top: to.top - bar, width: to.width, height: to.height }), { exit = 'none', color } = prof(best.pid);
        el.append(po); po.style.opacity = 0;
        cue(0, () => { ring.place('stage'); ring.items(films); ring.lit([]); ring.hide(null); ring.light('spin'); });
        cue(0.2, () => { ring.items(few); chord(0, 2.4); }); // остальные уходят в пол
        glow(head, 0.3); fade(head, card - 0.3, 0.3);
        noms.forEach((x, i) => { const at = card + i * each; cue(at, () => { ring.lit([ids[i]]); chord(i + 1, 1.8); }); show(x, at + 0.1, 0.5); fade(x, at + each - 0.2, 0.2); });
        if (walk) { cue(dark - walk, () => snd('roll', walk)); for (let i = 0; i < 8; i++) cue(dark - walk + i * 0.36, () => ring.lit([ids[(i * 2 + 1) % k]])); }
        cue(dark, () => { ring.lit([]); ring.light('ember'); });
        cue(flash, () => {
          const from = ring.rect(best.id);
          snd('fanfare'); setText($('#prSay'), `Фильм года: ${best.title}`); ring.lit(null); ring.hide(best.id); ring.light('winner', { x: to.left + to.width / 2, bottom: to.bottom, width: to.width });
          A(po, from ? [{ opacity: 1, transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width})` }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], flash, 0.8, 'cubic-bezier(.2, .9, .2, 1)');
          fade(po, len - 0.4);
          if (late < 0.5) mode('exits', () => { if (po.isConnected) playExit(exit === 'none' ? 'confetti' : exit, to, color, { el: po, host: el, fly: true }); });
        });
        show(title, flash + 0.25); show(meta, flash + 0.6); [title, meta].forEach(x => fade(x, len - 0.4));
        return x => {
          if (k < 2) return turns[0](smooth(0, 2, x));
          if (x >= dark - walk) return roam(smooth(dark - walk, flash - 0.1, x));
          const u = (x - card + 0.35) / each, i = clamp(Math.floor(u), 0, k - 1); // кольцо трогается к номинанту чуть раньше, чем появляется название
          return turns[i](smooth(0, 0.9 / each, u - i));
        };
      });
    }

    // ---- титры: под меткой стоит тот фильм, чья строка сейчас посередине кадра, а потом декорацию разбирают ----
    {
      const cast = d.cast.filter(p => p.role), jokes = [];
      if (d.split) jokes.push(`При съёмках не пострадал ни один фильм, кроме ${q(d.split)}`);
      if (d.reacts?.crows >= 3) jokes.push(`Ворона каркнула ${counted(d.reacts.crows, 'раз', 'раза', 'раз')}`);
      else if (d.late) jokes.push(`Самый поздний сеанс начался в ${d.late.time}`);
      const row = (l, r) => `<p><span>${l}</span><b>${r}</b></p>`, part = (h, rows) => (rows.length ? `<h3>${h}</h3>${rows.join('')}` : '');
      const rows = n + cast.length + d.tracks.length + jokes.length * 2, len = clamp(9 + rows * 0.42, 13, 28), down = len - 5;
      add(len, 'Титры', `<div class="pr-crawl"><div class="pr-roll"><h2>${esc(noHang(state.name))} <span class="m">${d.year}</span></h2><h3>Фильмы</h3>${films.map(f => row(nick(f.pid, name(f.pid)), esc(noHang(f.title)))).join('')}${part('Съёмочная группа', cast.map(p => row(ROLES[p.role][0], nick(p.pid, name(p.pid)))))}${part('Музыка', d.tracks.map(t => row(esc(byName(t.author)), esc(noHang(trackName(t))))))}${jokes.map(t => `<h4>${esc(noHang(t))}</h4>`).join('')}<h2>Reelette</h2></div></div>`, el => {
        const box = el.firstChild.firstChild, top = el.firstChild.offsetHeight, mid = top / 2, way = box.offsetHeight + top;
        const names = [...box.querySelectorAll('h3:first-of-type ~ p')].slice(0, n), lines = names.map(p => (p.offsetTop + p.offsetHeight / 2 + top - mid) / way * len); // секунда, когда строка посередине
        cue(0, () => { ring.light('ember'); ring.place('side'); ring.items(films); ring.lit(null); ring.hide(null); if (!film.calm) wheel.settle(); ring.light('spin'); });
        A(box, [{ transform: `translateY(${top}px)` }, { transform: `translateY(${-box.offsetHeight}px)` }], 0, len, 'linear');
        for (let i = 0, x = 0.3; x < len - 2.5; x += 3.2, i++) cue(x, () => chord(i, 3.6));
        for (let i = 1; i <= n; i++) cue(Math.max(down, lines.at(-1) + 0.8) + (i - 1) / n * 3, () => ring.items(films.slice(0, n - i)));
        cue(len - 1, () => { ring.light('ember'); snd('lamp'); });
        return x => { let k = 0; while (k < n - 1 && lines[k + 1] < x) k++; const on = Math.abs(x - lines[k]) < 1 || k < n - 1 ? k + (k < n - 1 && lines[k + 1] - x < x - lines[k] ? 1 : 0) : -1; names.forEach((p, i) => p.classList.toggle('on', i === on)); return spot(Math.min(n - 1, k + (k < n - 1 ? clamp((x - lines[k]) / (lines[k + 1] - lines[k]), 0, 1) : 0))); };
      });
    }

    // ---- сцена после титров ----
    if (d.next) {
      const f = d.next, len = 7.4, day = f.since && new Date(f.since + 3 * 3600e3), back = Number(d.year) + 1;
      const say = f.lost ? `${counted(f.lost, 'раз', 'раза', 'раз')} проиграл финал` : `ждёт с ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
      add(len, `${f.title} ${say}. Он вернётся в ${back}`, `<div class="pr-top"><h2 class="pr-nom">${esc(q(f))} <span class="m">${say}</span></h2></div><div class="pr-top"><h2>${letters(`Он вернётся в ${back}`)}</h2></div>`, el => {
        const [one1, two] = el.children;
        fit(one1.firstChild, (H - 2 * bar) * (slim ? 0.24 : 0.32));
        cue(0, () => { ring.place('solo'); ring.items([]); ring.lit(null); ring.hide(null); ring.light('ember'); if (!film.calm) wheel.settle(); });
        cue(1, () => { snd('lamp'); ring.light('spin'); });
        cue(1.3, () => { ring.items([f]); chord(1, 4); });
        show(one1, 1.8); fade(one1, 4.1, 0.25); glow(two, 4.5, 0.3); fade(two, len - 0.55, 0.25);
        cue(4.45, () => { snd('hit'); ring.land(); });
        cue(len - 0.6, () => { snd('lamp'); ring.items([]); ring.light('ember'); });
        return () => 0.5;
      });
    }
    let t = 0; for (const s of list) { s.at = t; t += s.len; }
    return { scenes: list, len: t };
  }

  // ракорд: тёмный кадр, стрелка бежит по кругу, плёнка чуть дрожит и пылит
  function leader(cv) {
    const g = cv.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), w = cv.offsetWidth, h = cv.offsetHeight, css = getComputedStyle(document.documentElement), [bg, wedge, ink] = ['--s1', '--s2', '--tx'].map(v => css.getPropertyValue(v).trim());
    cv.width = w * k; cv.height = h * k;
    return x => {
      const f = Math.floor(x * 24), r = Math.min(w, h) * 0.36, cx = w / 2 + (film.calm ? 0 : Math.sin(f * 1.7)), cy = h / 2 + (film.calm ? 0 : Math.cos(f * 2.3)), turn = x % 1 * Math.PI * 2 - Math.PI / 2;
      g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = x < 3 ? bg : '#000'; g.fillRect(0, 0, w, h);
      if (x >= 3) return 0;
      const line = (...p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
      if (!film.calm) { g.fillStyle = wedge; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, w, -Math.PI / 2, turn); g.fill(); }
      g.strokeStyle = g.fillStyle = ink; g.lineWidth = 2; g.globalAlpha = 0.4;
      line(0, cy, w, cy); line(cx, 0, cx, h); if (!film.calm) line(cx, cy, cx + Math.cos(turn) * w, cy + Math.sin(turn) * w);
      g.globalAlpha = 1; g.lineWidth = 3; for (const q of [1, 0.86]) { g.beginPath(); g.arc(cx, cy, r * q, 0, 7); g.stroke(); }
      g.font = `800 ${r * 1.3}px "Wix Madefor Display", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(String(3 - Math.floor(x)), cx, cy + r * 0.46);
      if (film.calm) return 0;
      g.globalAlpha = 0.5; for (let i = 0; i < 4; i++) { const a = Math.sin(f * 91.7 + i * 53) * 1e4 % 1, b = Math.cos(f * 37.1 + i * 71) * 1e4 % 1; g.fillRect(Math.abs(a) * w, Math.abs(b) * h, 1 + i % 2, 2 + i * 2); }
      g.globalAlpha = 1; return 0;
    };
  }

  // зерно плёнки: одна плитка шума, её двигает CSS
  function grain() {
    const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), g = c.getContext('2d'), im = g.createImageData(256, 256);
    for (let i = 0; i < im.data.length; i += 4) { im.data.fill(Math.random() < 0.5 ? 0 : 255, i, i + 3); im.data[i + 3] = Math.random() * 255; }
    g.putImageData(im, 0, 0); return `url(${c.toDataURL()})`;
  }

  // ---------- показ ----------
  const now = () => (Date.now() + serverOffset - film.at) / 1000;
  const canStop = () => state.premiere && (state.premiere.pid === myPid() || isRoomOwner()), alone = () => new Set(people.map(p => p.pid)).size < 2;
  let facts = null; // итоги года, последние загруженные: по ним и афиша. На показ берём свежие, сервер отдаёт всем одни и те же
  const load = async year => (facts = await api(`/rooms/${roomId}/recap?year=${year}`));

  function syncPremiere() {
    const p = state.premiere;
    if (film && film.at !== p?.at) { const left = film.len ? film.len - now() : 0; if (left > 1) toast('Показ остановлен'); if (left > 1 || !film.len) end(); }
    if (!p || film || gone === p.at) return;
    if (modalStack.some(m => m.id === 'watchModal')) { gone = p.at; return; } // смотрит кино: не мешаем, плашка «Идёт показ» пустит в зал позже
    play(p);
  }
  async function play(p) {
    const me = film = { at: p.at, year: p.year, i: -1 };
    let d; try { d = await load(p.year); } catch (e) { if (film === me) film = null; gone = p.at; toast(e.message, true); return; }
    if (film !== me) return; // пока грузилось, остановили
    Object.assign(me, script(d), { calm: reduceMotion || !wheel.rect });
    if (now() > me.len) { film = null; return; }
    clearTimeout(finalTimer); clearTimeout(winSfxTimer); closeWin(); if (popOpen()) setPop(popOpen(), false);
    for (const m of [...modalStack]) if (m.id !== 'addModal' || !$('#bulkInput').value.trim()) closeModal(m); // набранное «Списком» не теряем
    clearStage();
    filmOn = true; document.body.classList.add('film'); setCine(true); ytVolume(); measure();
    const box = $('#premiere'); clearTimeout(box._t); $('#prGrain').style.backgroundImage ||= grain(); box.hidden = false; box.classList.toggle('calm', me.calm); void box.offsetWidth; box.classList.add('open');
    for (const f of [...d.films, d.next]) if (f?.poster && !me.calm) wheel.loadImage(pimg(f.poster)); // к своей секунде картинки уже загружены
    for (const f of [d.split, d.nominees[0]]) if (f?.poster) new Image().src = large(f);
    if (d.nominees.length) mode('exits');
    ring.light('ember'); ring.lit(null); ls.set('filmSeen', p.year);
    tick();
  }
  function tick() {
    if (!film) return;
    film.raf = requestAnimationFrame(tick);
    const t = now();
    if (t < 0) return;
    if (t >= film.len) { gone = film.at; openPremiere(true); end(); return; } // афиша сразу поверх, свет в комнате зажигается под ней
    const i = film.scenes.findIndex(s => t < s.at + s.len), x = t - film.scenes[i].at;
    // первая анимация сцены — её часы. Страница подвисла — подводим все; ушли далеко (вкладка спала, поправилось время) — расставляем сцену заново
    const off = i === film.i ? Math.abs(x - S.all[0].currentTime / 1000) : 9;
    if (off > 0.6) enter(i, x); else if (off > 0.06) for (const a of S.all) a.currentTime = x * 1000;
    S.x = x;
    while (S.cues.length && S.cues[0].at <= x) { const c = S.cues.shift(); late = x - c.at; c.fn(); late = 0; }
    if (S.jump) { S.jump = false; if (!film.calm) wheel.settle(); }
    const a = S.frame?.(x);
    if (a !== undefined && !film.calm) wheel.hold(a);
    $('#prTime').style.transform = `scaleX(${(t / film.len).toFixed(4)})`;
  }
  function enter(i, x) {
    const s = film.scenes[i], el = document.createElement('section'), jump = x > 0.6;
    if (jump) Sfx.film.stop();
    if (i !== film.i) Sfx.spinStop();
    film.i = i; $('#prStop').hidden = !canStop() || alone();
    el.innerHTML = s.html;
    window.stopExit?.();
    $('#prStage').replaceChildren(el);
    setText($('#prSay'), s.say);
    S = { el, x, cues: [], all: [], jump };
    A(el, null, 0, s.len);
    S.frame = s.go(el);
    S.cues.sort((p, q) => p.at - q.at);
  }
  // свет в зале зажигается: комната встаёт ровно как была
  function end() {
    const box = $('#premiere'), had = Boolean(film.len) && filmOn;
    cancelAnimationFrame(film.raf); const calmed = film.calm; film = S = null;
    if (!had) return;
    Sfx.film.stop(); Sfx.spinStop(); window.stopExit?.();
    box.classList.remove('open'); $('#prStage').replaceChildren(); $('#prShelf').replaceChildren();
    box._t = setTimeout(() => { box.hidden = true; }, 700);
    filmOn = false; document.body.classList.remove('film');
    if (!calmed) { wheel.hide(null); wheel.spotlight(null); wheel.hold(null); wheel.home = null; } // home: иначе прежний угол комнаты сочли бы уже стоящим
    syncWheel(); wheel.setAngle(state.angle);
    setCine(false); ytVolume(); render();
  }
  const stopAll = () => api(`/rooms/${roomId}/premiere`, { method: 'POST', body: { action: 'stop', cid: me.cid } }).catch(e => toast(e.message, true));
  // крестик и Esc закрывают показ у себя; смотрел один — показ и кончается
  function leave() {
    if (canStop() && alone()) stopAll();
    gone = film.at; end();
  }
  $('#prX').addEventListener('click', leave);
  $('#prStop').addEventListener('click', stopAll);
  addEventListener('resize', () => { if (film?.scenes && filmOn) { measure(); film.i = -1; } }); // после placeScene: сцена расставится заново с той же секунды
  document.addEventListener('keydown', e => {
    if (!filmOn || modalStack.length || popOpen()) return;
    if (e.key === 'Escape') { e.stopPropagation(); leave(); } else if (e.code === 'Space' && !e.target.closest('input, textarea, button')) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // ---------- афиша ----------
  async function openPremiere(after) { // after — показ только что кончился
    if (state.premiere && !after) { gone = 0; syncPremiere(); return; } // показ уже идёт: заходим в зал
    if (!after) try { await load(state.filmYear); } catch (e) { toast(e.message, true); return; }
    const row = $('#prRow');
    row.innerHTML = after ? '<button class="bt bt-main" data-pr="save">Сохранить афишу</button><button class="bt" data-pr="go">Ещё раз</button>' : `<button class="bt bt-main" data-pr="go">${alone() ? 'Смотреть' : 'Показать всем'}</button>`;
    openModal('#premiereModal');
    const cv = $('#prSheet'); cv.style.opacity = 0;
    await drawSheet(cv, facts);
    Motion.to(cv, { y: 0, s: 1, o: 1 }, { from: { y: 32, s: 0.94, o: 0 }, response: 0.6 });
  }
  $('#prRow').addEventListener('click', async e => {
    const b = e.target.closest('[data-pr]');
    if (!b) return;
    if (b.dataset.pr === 'save') {
      $('#prSheet').toBlob(blob => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${state.name.replace(/[\\/:*?"<>|]/g, '')} ${facts.year}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/png');
      return;
    }
    Sfx.unlock(); b.disabled = true;
    try { await api(`/rooms/${roomId}/premiere`, { method: 'POST', body: { action: 'start', len: script(facts).len, by: me.name, cid: me.cid } }); closeModal('#premiereModal'); } catch (err) { toast(err.message, true); }
    b.disabled = false;
  });
  // афиша 1080 на 1620: фильмы года поднимаются витками вокруг лампы, снизу название и главные роли. Рисуется на холсте, он же и сохраняется
  async function drawSheet(cv, d) {
    const g = cv.getContext('2d'), CW = cv.width, CH = cv.height, css = getComputedStyle(document.documentElement), [hall, lamp, tx, tx2] = ['--hall', '--lamp', '--tx', '--tx2'].map(v => css.getPropertyValue(v).trim());
    const rgba = (c, k) => `rgba(${[1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))},${k})`, films = d.films.slice(-45), n = films.length;
    cv.setAttribute('aria-label', `${state.name}, ${d.year}. В главных ролях ${d.cast.map(p => d.names[p.pid]).join(', ')}`);
    g.fillStyle = hall; g.fillRect(0, 0, CW, CH);
    const pics = await Promise.all(films.map(f => new Promise(ok => {
      const blank = () => { const c = Object.assign(document.createElement('canvas'), { width: 320, height: 480 }); Lantern.prototype.titled(c.getContext('2d'), f.title, 320, 480); ok(c); };
      if (!f.poster) return blank();
      const im = new Image(), u = pimg(f.poster), big = n < 9 ? large(f) : u;
      im.onload = () => ok(im); im.onerror = () => { if (im.src.endsWith(u)) blank(); else im.src = u; }; im.src = big; setTimeout(blank, 5000);
    })).concat(document.fonts.load('800 99px "Wix Madefor Display"', 'Аа'), document.fonts.load('600 30px Manrope', 'Аа')));

    // ---- витки ----
    const turns = n < 9 ? 1 : n < 30 ? 2 : 3, per = n / turns, w = Math.min(0.9 * Math.PI * 2 / per, 1.02), h = w * 1.5, D = 3.4, rise = h * 1.1, cx = CW / 2, cy = 610;
    const fz = Math.min(1500, (turns > 1 ? 1100 : 940) * (D - 1) / (rise * turns + h * 0.5)); // столб занимает всё от верхней строки до названия
    const at = (x, y, z) => [cx + fz * x / (D - z), cy - fz * y / (D - z)];
    const cards = films.map((f, i) => { const th = i / per * Math.PI * 2 + 0.35, y = ((i + 0.5) / n - 0.5) * rise * turns; return { im: pics[i], th, y, z: Math.cos(th) }; }).sort((p, q) => p.z - q.z);
    const light = (x, y, r, k, c = lamp) => { const G = g.createRadialGradient(x, y, 0, x, y, r); for (const [p, m] of [[0, 1], [0.25, 0.5], [0.55, 0.14], [1, 0]]) G.addColorStop(p, rgba(c, k * m)); g.fillStyle = G; g.fillRect(0, 0, CW, CH); };
    g.save(); g.translate(cx, cy); g.rotate(-0.1); g.translate(-cx, -cy);
    let lit = false; light(cx, cy, 900, 0.16);
    for (const c of cards) {
      if (!lit && c.z > 0) { lit = true; light(cx, cy, 560, 0.55); light(cx, cy, 150, 0.9, '#FFFFFF'); }
      const s = c.z > 0 ? 1 : -1, dx = Math.cos(c.th) * w / 2 * s, dz = -Math.sin(c.th) * w / 2 * s, x0 = Math.sin(c.th) - dx, z0 = c.z - dz, N = Math.ceil(Math.abs(dx) * fz / (D - c.z)) + 6, iw = c.im.naturalWidth || c.im.width, ih = c.im.naturalHeight || c.im.height, crop = Math.min(iw, ih / 1.5);
      for (let i = 0; i < N; i++) {
        const u = i / N, v = (i + 1) / N, [xa] = at(x0 + dx * 2 * u, 0, z0 + dz * 2 * u), [xb] = at(x0 + dx * 2 * v, 0, z0 + dz * 2 * v), zm = z0 + dz * (u + v), [, ya] = at(0, c.y + h / 2, zm), [, yb] = at(0, c.y - h / 2, zm);
        g.drawImage(c.im, (iw - crop) / 2 + crop * u, (ih - crop * 1.5) / 2, crop / N, crop * 1.5, Math.min(xa, xb), ya, Math.abs(xb - xa) + 0.7, yb - ya);
      }
      const P = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => at(Math.sin(c.th) + dx * a, c.y + h / 2 * b, c.z + dz * a)); // тень: дальние освещены лампой, ближние стоят к ней спиной
      g.beginPath(); P.forEach(p => g.lineTo(...p)); g.closePath(); g.fillStyle = rgba(hall, c.z > 0 ? 0.1 + 0.3 * (1 - c.z) : 0.12 + 0.3 * Math.abs(c.y) / (rise * turns / 2 || 1)); g.fill();
    }
    g.restore();
    const shade = (y0, y1, a, b) => { const G = g.createLinearGradient(0, y0, 0, y1); G.addColorStop(0, rgba(hall, a)); G.addColorStop(1, rgba(hall, b)); g.fillStyle = G; g.fillRect(0, Math.min(y0, y1), CW, Math.abs(y1 - y0)); };
    shade(0, 460, 1, 0); shade(820, 1180, 0, 1); g.fillStyle = hall; g.fillRect(0, 1179, CW, CH);

    // ---- слова ----
    const font = (px, big) => { g.font = big ? `800 ${px}px "Wix Madefor Display", sans-serif` : `600 ${px}px Manrope, sans-serif`; if ('letterSpacing' in g) g.letterSpacing = big ? `${-px * 0.045}px` : '0px'; };
    const wrap = (words, max) => { const out = []; for (const x of words) { const t = out.length ? `${out.at(-1)} ${x}` : x; if (out.length && g.measureText(t).width <= max) out[out.length - 1] = t; else out.push(x); } return out; };
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    font(32); g.fillStyle = tx2; g.fillText('Reelette представляет', cx, 96);
    let px = 300, lines; for (; ; px *= 0.95) { font(px, true); lines = wrap(noHang(state.name).split(' '), CW - 120); if (px < 60 || ((lines.length + 1) * px <= 430 + 60 * Math.min(2, lines.length) && lines.every(x => g.measureText(x).width <= CW - 120))) break; }
    font(32); const cast = wrap(['В главных ролях', ...d.cast.slice(0, 12).map((p, i, a) => d.names[p.pid] + (i < a.length - 1 ? ',' : ''))], CW - 160).slice(0, 3);
    let y = CH - 84 - (cast.length - 1) * 46;
    cast.forEach((x, i) => { g.fillStyle = tx2; g.fillText(x, cx, y + i * 46); });
    font(px, true); y -= 78; g.fillStyle = tx2; g.fillText(d.year, cx, y);
    g.fillStyle = tx; [...lines].reverse().forEach((x, i) => g.fillText(x, cx, y - (i + 1) * px * 0.98));
  }

  Object.assign(window, { openPremiere, syncPremiere });
})();

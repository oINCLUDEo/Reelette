// Колесо на canvas. Угол хранится в оборотах: rot ≡ −(позиция под стрелкой).
class Wheel {
  constructor(canvas, { onTick, onCurrent, onSlow } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.cache = document.createElement('canvas');
    this.items = [];           // {id, title, poster, w, target}
    this.wedges = new Map();   // id → готовый клин (wedge)
    this.rot = 0;
    this.anim = null;
    this.onTick = onTick || (() => {});
    this.onCurrent = onCurrent || (() => {});
    this.onSlow = onSlow; // похоже, устройство не тянет эффекты — один раз за жизнь страницы (panels.js предлагает лёгкий режим)
    this.bornAt = performance.now();
    this.small = document.documentElement.classList.contains('fx-lite'); // лёгкий режим: без размытых теней
    this.images = new Map();
    this.dirty = true;
    this.curId = null;
    this.lost = new Map();     // выбитые секторы: id → когда; на их месте просвет
    this.faces = new Map();    // человек → его лицо картинкой (scene.js faceOf): кружок над фильмом, который у него последний
    this.pair = null;          // «Двойной вылет»: id → яркость; эти двое стоят по обе стороны метки
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // без вспышек ламп
    this.readColors();
    this.textW = new Map(); // ширина подписи кеглем 100px: ширина текста растёт с кеглем линейно, мерить каждую сборку незачем
    // подписи рисуются шрифтом интерфейса: когда он догрузился, ширины меряются заново и кэш пересобирается
    // (и на каждую догрузку: шрифт приходит кусками по алфавитам, и «ł», «ż» могут догрузиться посреди вечера)
    const refont = () => { this.textW.clear(); this.wedges.clear(); this.dirty = true; };
    document.fonts?.ready.then(refont);
    document.fonts?.addEventListener?.('loadingdone', refont);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.last = performance.now();
    requestAnimationFrame(t => this.frame(t));
  }

  readColors() {
    const cs = getComputedStyle(document.documentElement);
    this.colors = {
      seg: cs.getPropertyValue('--seg').split(',').map(s => s.trim()).filter(Boolean),
      accent: cs.getPropertyValue('--acc').trim(),
      light: cs.getPropertyValue('--btn').trim(),
      bg: cs.getPropertyValue('--sheetA').trim(),
      bg2: cs.getPropertyValue('--s2').trim(),
    };
    this.skin = `${this.colors.seg}|${this.colors.bg}`;
    this.dirty = true;
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const s = Math.round(this.cv.clientWidth * dpr);
    if (!s) return;
    this.cv.width = this.cv.height = s;
    this.cache.width = this.cache.height = s;
    this.dirty = true;
  }

  // items: [{id, title, poster, weight, color}] в нужном порядке; color — цвет ника автора (кромка сектора). Пропавшие плавно сжимаются.
  setItems(list, { snap = false } = {}) {
    const prev = this.items;
    const byId = new Map(prev.map(i => [i.id, i]));
    const next = [];
    const seen = new Set();
    for (const [id, at] of this.lost) if (performance.now() - at > 1500 && list.some(f => f.id === id)) this.lost.delete(id); // выбывшего вернули
    for (const f of list) {
      const old = byId.get(f.id);
      next.push({ id: f.id, title: f.title, poster: f.poster, color: f.color, finish: f.finish, face: f.face, w: old ? old.w : (snap ? f.weight : 0), target: f.weight });
      seen.add(f.id);
      if (f.poster) this.loadImage(f.poster);
    }
    if (!snap) {
      // выбывшие остаются на своих местах, пока не сожмутся
      this.items.forEach((it, idx) => {
        if (seen.has(it.id)) return;
        const prevId = this.items[idx - 1]?.id;
        const at = prevId ? next.findIndex(n => n.id === prevId) + 1 : 0;
        next.splice(at, 0, { ...it, target: 0, dying: true });
      });
    } else next.forEach(i => (i.w = i.target));
    this.items = next;
    // кэш с постерами пересобирается, только если на колесе что-то поменялось: состояние комнаты приходит на любую мелочь
    // (музыка, чат, оценки), а пересборка с постерами — самое дорогое в кадре. Новые веса перетекают в frame(), он и пересоберёт
    const same = !snap && next.length === prev.length && next.every((n, i) => {
      const o = prev[i];
      return o.id === n.id && o.title === n.title && o.poster === n.poster && o.color === n.color && o.finish === n.finish && o.face === n.face && !o.dying === !n.dying;
    });
    if (!same) this.dirty = true;
  }

  loadImage(url, attempt = 0) {
    if (this.images.has(url) && !attempt) return;
    const img = new Image();
    img.decoding = 'async';
    // только что догруженный постер делает сборки дорогими на любом компьютере — секунду после него скорость не меряем
    img.onload = () => { img.ok = true; this.dirty = true; };
    // не загрузилось (сервер или сеть моргнули): пробуем ещё, с паузой побольше и мимо кеша браузера
    img.onerror = () => { if (attempt < 4 && this.images.get(url) === img) setTimeout(() => this.loadImage(url, attempt + 1), 2000 * 3 ** attempt); };
    img.src = attempt ? `${url}${url.includes('?') ? '&' : '?'}r=${attempt}` : url;
    this.images.set(url, img);
  }

  // по кнопке «Подтянуть недостающие постеры»: ещё раз, мимо кеша, все обложки, что так и не загрузились
  lite(on) { this.small = on; this.stale = true; }
  reloadFailed() {
    for (const [url, img] of this.images) if (!img.ok) this.loadImage(url, 1);
  }

  get total() { return this.items.reduce((s, i) => s + i.w, 0); }
  // много секторов: на клине в пару градусов подпись, кромка автора и лампы — шум, читать их всё равно нельзя.
  // Остаются постеры, название под стрелкой крупно стоит рядом с колесом
  get busy() { return this.items.filter(i => !i.dying).length > Wheel.BUSY; }

  // Повторяет расчёт сервера: конечный угол — доля оборота.
  static endAngle(spin) {
    const total = spin.snapshot.reduce((a, f) => a + f.weight, 0);
    let acc = 0;
    for (const f of spin.snapshot) {
      if (f.id === spin.filmId) { acc += f.weight * spin.offset; break; }
      acc += f.weight;
    }
    return ((1 - acc / total) % 1 + 1) % 1;
  }

  // Ближе к финалу выбывания: замах назад перед стартом (wind, мс; back — доля оборота) и более долгое доползание (k).
  // У остальных вместо замаха пауза, пока искра летит в лампу (spin), и потом разгон
  static feel(stage) {
    if (stage === 'final') return { k: 4, wind: 900, back: 0.06 };
    if (stage === 'semi') return { k: 3.8, wind: 650, back: 0.04 };
    return { k: 3.4, wind: 0, back: 0 };
  }

  spin(spin, fromAngle, elapsedMs, done) {
    const target = Wheel.endAngle(spin);
    const from = fromAngle;
    const delta = ((target - from) % 1 + 1) % 1;
    const to = spin.back ? from - spin.turns - 1 + delta : from + spin.turns + delta; // back — «Перемотка»: колесо едет назад
    const dur = Math.max(1, spin.duration * 1000); // при нулевой длительности колесо встаёт сразу
    if (elapsedMs >= dur) { this.rot = target; this.anim = null; this.mood = null; done?.(); return; }
    const { k, wind, back } = Wheel.feel(spin.stage);
    this.rot = from;
    this.mood = spin.stage || null;
    // искра из кнопки «Крутить» долетает до лампы на 420-й мс (scene.js launchFx, lantern.js spark); у быстрых прокрутов выбывания пауза короче.
    // Колесо встаёт там же и тогда же, что без паузы
    const wait = wind ? 0 : Math.min(420, dur * 0.1);
    this.anim = { from, to, dur, k, wait, wind: Math.min(wind, dur / 4), back, start: performance.now() - elapsedMs, done, nudge: spin.nudge }; // nudge — короткий доезд после обманки
  }

  setAngle(a) {
    if (this.anim) return;
    this.rot = a;
    this.restLabels();
  }
  // подписи на левой половине переворачиваются, чтобы читаться: считаем по углу, на котором колесо стоит
  restLabels() {
    if (Math.abs(((this.rot - (this.labelRot || 0)) % 1 + 1) % 1) > 1e-6) { this.labelRot = this.rot; this.dirty = true; }
  }

  // остановка: сектор под стрелкой на миг приподнимается над колесом (scene.js landFx)
  land() { this.landAt = performance.now(); }

  // путь к моменту t: торможение степенью k; up — доля времени на разгон, скорость в нём растёт ровно
  static ease(t, k = 3.4, up = 0) {
    const c = 1 / ((1 - up) ** (k - 1) * (k * up / 2 + 1 - up));
    return t < up ? c * k * (1 - up) ** (k - 1) * t * t / (2 * up) : 1 - c * (1 - t) ** k;
  }

  currentIndex() {
    const total = this.total;
    if (!total) return -1;
    const p = (((-this.rot) % 1) + 1) % 1 * total;
    let acc = 0;
    for (let i = 0; i < this.items.length; i++) {
      acc += this.items[i].w;
      if (p < acc) return i;
    }
    return this.items.length - 1;
  }

  // угол на этот кадр. Отдельно от рисования: объёмное кольцо (lantern.js) крутится по этим же формулам
  turn(now, dt) {
    const prevRot = this.rot;
    if (this.anim) {
      const a = this.anim, el = now - a.start - a.wait, run = a.dur - a.wait - a.wind; // до старта (отсчёт, искра) el < 0, колесо стоит
      if (el < a.wind) {
        const u = Math.max(0, el / a.wind);
        this.rot = a.from - a.back * (1 - (1 - u) * (1 - u)); // плавно оттягивается назад и замирает
      } else {
        const t = Math.min(1, Math.max(0, (el - a.wind) / run));
        this.rot = a.from - a.back + (a.to - a.from + a.back) * Wheel.ease(t, a.k, a.wait / run); // разгон длится столько же, сколько пауза
        if (t >= 1) { this.anim = null; this.mood = null; this.rot %= 1; this.restLabels(); a.done?.(); }
      }
    }
    this.speed = this.anim && dt > 0 ? Math.abs(this.rot - prevRot) / dt : 0;
  }

  // под стрелкой другой фильм: щелчок на ходу и название
  notice() {
    const idx = this.currentIndex();
    const id = this.items[idx]?.id ?? null;
    if (id !== this.curId) {
      const prev = this.curId;
      this.curId = id;
      if (prev !== null && this.anim) this.onTick();
      this.onCurrent(this.items[idx] || null);
    }
    return idx;
  }

  frame(now) {
    requestAnimationFrame(t => this.frame(t));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;

    // плавное изменение весов
    let tweening = false, snapped = false;
    for (const it of this.items) {
      const d = it.target - it.w;
      if (Math.abs(d) > 0.001) { it.w += d * Math.min(1, dt * (it.dying ? 7 : 6)); tweening = true; }
      else if (d) { it.w = it.target; snapped = true; }
    }
    // крошечная смена веса без перетекания: кэш пересобирается только по делу (setItems), так что её надо заметить здесь
    if (snapped && !tweening) this.dirty = true;
    // пока доли перетекают, колесо каждый кадр складывается из готовых клиньев (compose), целиком собирается один раз, в конце
    this.calibrate(now, tweening);
    if (!tweening && this.tweened) this.dirty = true;
    this.tweened = tweening;
    if (tweening) this.stale = true;
    const before = this.items.length;
    this.items = this.items.filter(i => i.target > 0 || i.w > 0.002);
    if (this.items.length !== before) this.dirty = true;

    this.turn(now, dt);

    if (this.dirty && !tweening) { this.buildCache(); this.dirty = false; this.stale = true; this.fine = now + 350; }
    // встало — клинья, которые пришлось растянуть или сжать, перерисовываются начисто, по три за кадр
    else if (this.fine && now > this.fine && !this.anim && !tweening && !this.polish()) { this.fine = 0; this.buildCache(); this.stale = true; }
    const idx = this.notice();

    // в покое кадр не меняется: перерисовываем, только когда колесо крутится, сектор приподнят после остановки
    // или что-то поменялось (угол, сектор под стрелкой, цвет, размер, секторы)
    const sig = `${this.rot}|${idx}|${this.cv.width}`;
    if (this.anim || this.stale || sig !== this.sig || (this.landAt && now - this.landAt < 1000)) {
      this.sig = sig; this.stale = false;
      this.draw(now, idx);
    }
  }

  // Сигнал «похоже, тормозит»: только подсказка. Лёгкий режим человек включает сам (решение владельца) — надёжно отличить
  // слабый ноутбук от занятого обычного компьютера замер не может, а ложно замороженные эффекты хуже лишнего вопроса
  saySlow() {
    if (this.slowSaid) return;
    this.slowSaid = true;
    this.onSlow?.();
  }

  // Калибровка в покое: заметить слабое устройство до первого голоса (для подсказки). Тормозит в покое процессор (стили и перерисовка
  // анимаций ников и рамок), поэтому меряем прямо его: небольшая постоянная задача на JS, пять прогонов по одному на кадр,
  // берём самый быстрый — медленный процессор не выполнит её быстрее своей скорости, а случайная помеха минимум не портит.
  // От комнаты, экрана и видеокарты не зависит (замер сборки колеса зависел: холст рисует видеокарта с отложенным выполнением).
  // Один раз, через 4 с после входа, когда колесо стоит; даёт только подсказку
  calibrate(now, tweening) {
    if (this.slowSaid || this.calibDone || this.anim || tweening || now - this.bornAt < 4000) return;
    (this.calibMs ||= []).push(Wheel.cpuBench());
    if (this.calibMs.length < 5) return;
    this.calibDone = true;
    this.calibMin = Math.min(...this.calibMs);
    if (this.calibMin >= Wheel.CALIB_WEAK_MS) this.saySlow();
  }
  // постоянная задача на ~1,7–2,5 мс на обычном компьютере (i3-10105F)
  static cpuBench() {
    const t = performance.now();
    let x = 0;
    for (let i = 0; i < 50000; i++) x += Math.sqrt(i) * Math.sin(i);
    const a = Array.from({ length: 750 }, (_, i) => (i * 7919) % 751);
    a.sort((p, q) => p - q);
    Wheel.sink = x + a[5]; // результат «используется», чтобы движок не выбросил вычисления
    return performance.now() - t;
  }

  geom() {
    const S = this.cv.width;
    const c = S / 2;
    const R = c * 0.9;
    return { S, c, R, hub: R * 0.2 };
  }

  // Сектор готовой картинкой: клин вершиной вниз, серединой дуги вверх. Колесо складывается из клиньев, и, когда фильм выбывает
  // или добавляется, постеры не перерисовываются: клинья поворачиваются и чуть меняют ширину. rough — какую разницу ширины терпим
  wedge(it, span, mid, rough) {
    const { S, R, hub } = this.geom(), busy = this.busy, img = it.poster && this.images.get(it.poster), ok = Boolean(img?.ok);
    const dpr = S / (this.cv.clientWidth || S);
    // подпись вдоль радиуса: на узком секторе мелкую не прочитать, там остаётся постер (название и так стоит под колесом)
    const arcH = span * R * 0.62, fs = Math.min(R * 0.072, arcH * 0.62), named = !busy && arcH >= S / 90 && fs / dpr >= 10.5 && fs >= 9;
    const flip = named && Math.cos(mid + (this.labelRot || 0) * Math.PI * 2) < -0.01;
    const key = [S, ok && it.poster, named && it.title, flip, busy ? '' : it.color, this.skin].join('|'), old = this.wedges.get(it.id);
    if (old?.key === key && Math.abs(span / old.span - 1) <= (span > 0.9 ? Math.min(rough, 0.03) : rough)) return old;
    const half = span / 2, pad = 2, W = span >= Math.PI ? 2 * R : 2 * R * Math.sin(half), H = span > Math.PI ? 2 * R : R;
    const cv = old?.cv || document.createElement('canvas'), g = cv.getContext('2d'), cx = W / 2 + pad, up = -Math.PI / 2;
    cv.width = Math.ceil(W + pad * 2); cv.height = Math.ceil(H + pad * 2); // заодно стирает
    g.translate(cx, R + pad);
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, up - half, up + half); g.closePath(); g.clip();
    const segs = this.colors.seg; let n = 0; for (const ch of String(it.id)) n += ch.charCodeAt(0);
    g.fillStyle = segs[n % segs.length] || '#222'; g.fillRect(-R, -R, 2 * R, 2 * R);
    const shade = g.createRadialGradient(0, 0, hub, 0, 0, R); // к середине темнее
    if (ok) { // постер «верхом» к ободу, растянут по клину
      const w = Math.max(2 * R * Math.sin(Math.min(span, Math.PI) / 2), R * 0.25), k = Math.max(w / img.naturalWidth, R / img.naturalHeight), iw = img.naturalWidth * k, ih = img.naturalHeight * k;
      g.drawImage(img, -iw / 2, -R - (ih - R) * 0.35, iw, ih);
      shade.addColorStop(0, 'rgba(0,0,0,.72)'); shade.addColorStop(0.5, 'rgba(0,0,0,.3)'); shade.addColorStop(1, 'rgba(0,0,0,.06)');
    } else { shade.addColorStop(0, 'rgba(0,0,0,.35)'); shade.addColorStop(1, 'rgba(255,255,255,.04)'); }
    g.fillStyle = shade; g.fillRect(-R, -R, 2 * R, 2 * R);
    // кромка по ободу цветом автора (его цвет ника из профиля): видно, чьи фильмы на колесе
    if (it.color && !busy) { g.beginPath(); g.arc(0, 0, R - S / 160, up - half, up + half); g.strokeStyle = it.color; g.lineWidth = S / 80; g.globalAlpha = 0.9; g.stroke(); g.globalAlpha = 1; }
    // просвет между секторами: у каждого своя половина
    if (span < Math.PI * 2 - 0.01) { g.strokeStyle = this.colors.bg; g.lineWidth = Math.max(1.5, S / 320); g.beginPath(); for (const a of [up - half, up + half]) { g.moveTo(0, 0); g.lineTo(Math.cos(a) * R, Math.sin(a) * R); } g.stroke(); }
    if (named) this.label(g, it.title, fs, flip, ok, dpr);
    const w = { key, span, cv, cx, cy: R + pad, chord: W };
    this.wedges.set(it.id, w); return w;
  }
  label(g, title, fs, flip, ok, dpr) {
    const { R, hub } = this.geom(), maxW = R * 0.93 - hub * 1.25 - R * 0.05;
    const textW = (text, fs) => {
      let w = this.textW.get(text);
      if (w === undefined) { const f = g.font; g.font = '700 100px Manrope, sans-serif'; w = g.measureText(text).width; g.font = f; this.textW.set(text, w); }
      return w * fs / 100;
    };
    g.rotate(flip ? Math.PI / 2 : -Math.PI / 2);
    g.font = `700 ${fs}px Manrope, sans-serif`;
    g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = fs * 0.5; g.textBaseline = 'middle';
    // на постере название целиком или никак: обрезанное «Мартовские…» только шумит. Длинное можно чуть ужать.
    // Сектору без постера подпись нужна, чтобы его различать, — там остаётся многоточие
    let text = title;
    const tw = textW(text, fs);
    if (tw > maxW) {
      const f2 = fs * maxW / tw;
      if (f2 >= fs * 0.75 && f2 / dpr >= 10.5 && f2 >= 9) g.font = `700 ${f2}px Manrope, sans-serif`;
      else if (ok) return;
      else { while (text.length > 1 && textW(text + '…', fs) > maxW) text = text.slice(0, -1); text = text.trimEnd() + '…'; }
    }
    g.textAlign = flip ? 'left' : 'right';
    g.fillText(text, flip ? -R * 0.93 : R * 0.93, 0);
  }
  // сложить колесо вокруг начала координат по нынешним долям
  compose(g, rough) {
    const T = this.total; let acc = 0;
    for (const it of this.items) {
      const span = it.w / T * Math.PI * 2, mid = -Math.PI / 2 + (acc + it.w / 2) / T * Math.PI * 2; acc += it.w;
      if (span <= 0.0005 || this.lost.has(it.id)) continue; // место выбитого пусто, соседи сходятся на него
      const s = this.wedge(it, span, mid, it.dying ? 1 : rough), k = span >= Math.PI ? 1 : 2 * this.geom().R * Math.sin(span / 2) / s.chord;
      g.save(); g.rotate(mid + Math.PI / 2); g.scale(k, 1); g.drawImage(s.cv, -s.cx, -s.cy); g.restore();
    }
  }
  buildCache() {
    const { S, c } = this.geom(), g = this.cache.getContext('2d');
    g.clearRect(0, 0, S, S);
    if (!this.total) return;
    g.save(); g.translate(c, c); this.compose(g, 0.12); g.restore();
    if (this.wedges.size > this.items.length) { const on = new Set(this.items.map(i => i.id)); for (const id of this.wedges.keys()) if (!on.has(id)) this.wedges.delete(id); }
  }
  // начисто перерисовать до трёх клиньев, чья ширина разошлась с нынешней; false — таких больше нет
  polish() {
    const T = this.total; let acc = 0, left = 3;
    for (const it of this.items) {
      const span = it.w / T * Math.PI * 2, mid = -Math.PI / 2 + (acc + it.w / 2) / T * Math.PI * 2, was = this.wedges.get(it.id); acc += it.w;
      if (was && was.span !== span) { this.wedge(it, span, mid, 0); if (!--left) return true; }
    }
    return left < 3;
  }
  // выбить сектор: отдаёт его картинку и место на экране (дальше её роняет scene.js), на колесе остаётся просвет
  knock(id) {
    const i = this.items.findIndex(x => x.id === id), it = this.items[i], T = this.total; if (!it || !T) return null;
    let acc = 0; for (let k = 0; k < i; k++) acc += this.items[k].w;
    const span = it.w / T * Math.PI * 2, mid = -Math.PI / 2 + (acc + it.w / 2) / T * Math.PI * 2, s = this.wedge(it, span, mid, 0.12);
    const box = this.cv.getBoundingClientRect(), px = box.width / this.cv.width, cv = document.createElement('canvas');
    cv.width = s.cv.width; cv.height = s.cv.height; cv.getContext('2d').drawImage(s.cv, 0, 0);
    this.lost.set(id, performance.now()); this.landAt = 0; this.dirty = true;
    const turn = mid + Math.PI / 2 + this.rot * Math.PI * 2, C = [box.left + box.width / 2, box.top + box.height / 2], cs = Math.cos(turn), sn = Math.sin(turn);
    const q = [[0, 0], [1, 0], [0, 1], [1, 1]].flatMap(([u, v]) => { const x = (u * cv.width - s.cx) * px, y = (v * cv.height - s.cy) * px; return [C[0] + x * cs - y * sn, C[1] + x * sn + y * cs]; }); // четыре угла картинки на экране
    return { cv, q, width: cv.width * px, height: cv.height * px, left: box.left + box.width / 2 - s.cx * px, top: box.top + box.height / 2 - s.cy * px, turn, origin: `${s.cx * px}px ${s.cy * px}px` };
  }

  // поверх секторов: кто из двоих под угрозой («Двойной вылет») и лица тех, у кого это последний фильм
  marks(x) {
    if (!this.pair && !this.items.some(i => i.face)) return;
    const { R, S } = this.geom(), T = this.total; let acc = 0;
    for (const it of this.items) {
      const a0 = -Math.PI / 2 + acc / T * Math.PI * 2, a1 = a0 + it.w / T * Math.PI * 2, mid = (a0 + a1) / 2, face = this.faces.get(it.face); acc += it.w;
      if (this.pair && !this.lost.has(it.id)) { x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R, a0, a1); x.closePath(); const k = this.pair[it.id]; x.fillStyle = k == null ? 'rgba(0,0,0,.72)' : k < 1 ? `rgba(0,0,0,${(1 - k) * 0.7})` : `rgba(255,255,255,${(k - 1) * 0.5})`; x.fill(); }
      if (!face || it.id === this.noFace || it.w <= 0) continue;
      const r = S * 0.03; x.save(); x.rotate(mid); x.translate(R * 0.995, 0); x.rotate(-mid - this.rot * Math.PI * 2); // стоит прямо, как ни повернись колесо
      x.beginPath(); x.arc(0, 0, r + S / 300, 0, Math.PI * 2); x.fillStyle = it.color || this.colors.light; if (!this.small) { x.shadowColor = x.fillStyle; x.shadowBlur = S / 50; } x.fill(); x.shadowBlur = 0;
      x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.clip(); x.drawImage(face, -r, -r, r * 2, r * 2); x.restore();
    }
  }
  setPair(p) { this.pair = p; this.stale = true; }
  mend() { this.lost.clear(); this.dirty = true; } // выбитый сектор вернулся на место

  draw(now, idx) {
    const { S, c, R, hub } = this.geom();
    const x = this.ctx;
    x.clearRect(0, 0, S, S);

    // обод
    x.beginPath(); x.arc(c, c, c * 0.995, 0, Math.PI * 2);
    x.fillStyle = this.colors.bg2; x.fill();

    const total = this.total;
    if (!total) {
      x.beginPath(); x.arc(c, c, R, 0, Math.PI * 2);
      x.fillStyle = this.colors.seg[0] || '#222'; x.fill();
    } else {
      x.save();
      x.translate(c, c); x.rotate(this.rot * Math.PI * 2);
      if (this.tweened) this.compose(x, 0.12); else x.drawImage(this.cache, -c, -c);
      this.marks(x);
      // подсветка сегмента под стрелкой
      if (idx >= 0 && !this.lost.has(this.items[idx].id)) {
        let acc = 0;
        const st = total;
        for (let i = 0; i < idx; i++) acc += this.items[i].w;
        const a0 = -Math.PI / 2 + (acc / st) * Math.PI * 2;
        const a1 = a0 + (this.items[idx].w / st) * Math.PI * 2;
        // приподнятый сектор: за 0,14 с выходит наружу с тенью, потом плавно садится на место
        const lt = this.landAt && !this.calm ? (now - this.landAt) / 1000 : 1;
        const lift = lt >= 1 ? 0 : lt < 0.14 ? 1 - (1 - lt / 0.14) ** 3 : (1 - (lt - 0.14) / 0.86) ** 2;
        if (lift > 0) {
          const mid = (a0 + a1) / 2, off = R * 0.04 * lift;
          x.translate(Math.cos(mid) * off, Math.sin(mid) * off);
          x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R, a0, a1); x.closePath();
          x.save(); if (!this.small) { x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = S / 22 * lift; } x.fillStyle = '#000'; x.fill(); x.restore();
          x.save(); x.clip(); x.drawImage(this.cache, -c, -c); x.restore();
        }
        x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R, a0, a1); x.closePath();
        x.fillStyle = `rgba(255,255,255,${(0.07 + lift * 0.1).toFixed(3)})`; x.fill();
        // подсветка — цветом автора фильма, если он его выбрал, иначе акцентом темы
        const hc = this.items[idx].color || this.colors.accent;
        x.beginPath(); x.arc(0, 0, R - S / 300, a0, a1);
        x.strokeStyle = hc; x.lineWidth = S / 120;
        if (!this.small) { x.shadowColor = hc; x.shadowBlur = S / 40; } x.stroke();
      }
      x.restore();
    }

    // лампочки на ободе: только на прокруте, бегут; в финале на доползании горят все и дышат
    if (this.anim) {
      const n = 36;
      const lr = (c * 0.995 + R) / 2;
      const chase = Math.floor(now / 1000 * 14);
      const crawl = this.mood === 'final' && this.speed < 0.6;
      const breath = 0.5 + 0.5 * Math.sin(now / 1000 * 7.4);
      // горящие и тусклые лампы — двумя заливками: размытие тени считается один раз на все горящие, а не на каждую
      const lit = new Path2D(), dim = new Path2D(), lr0 = S / 170;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, lx = c + Math.cos(a) * lr, ly = c + Math.sin(a) * lr;
        const p = crawl || (chase + i) % 3 === 0 ? lit : dim;
        p.moveTo(lx + lr0, ly); p.arc(lx, ly, lr0, 0, Math.PI * 2);
      }
      x.fillStyle = 'rgba(255,255,255,.16)'; x.fill(dim);
      x.fillStyle = this.colors.light;
      if (!this.small) { x.shadowColor = this.colors.accent; x.shadowBlur = S / (crawl ? 40 + breath * 60 : 50); }
      x.fill(lit);
      x.shadowBlur = 0;
    }

    // середина — лампа, как на объёмной сцене: в покое тлеет, на прокруте горит
    x.beginPath(); x.arc(c, c, hub * 1.12, 0, Math.PI * 2); x.fillStyle = this.colors.bg; x.fill();
    const hg = x.createRadialGradient(c, c, 0, c, c, hub);
    hg.addColorStop(0, this.anim ? '#FFF6E2' : this.colors.accent); hg.addColorStop(1, `color-mix(in srgb, ${this.colors.accent} ${this.anim ? 100 : 45}%, #000)`);
    x.beginPath(); x.arc(c, c, hub * 0.9, 0, Math.PI * 2);
    if (!this.small) { x.shadowColor = this.colors.accent; x.shadowBlur = S / (this.anim ? 12 : 40); }
    x.fillStyle = hg; x.fill(); x.shadowBlur = 0;
  }
}

// порог калибровки, мс (минимум из пяти прогонов cpuBench). Замер 2026-11-25 в комнате, обычный Chrome: обычный компьютер
// 1,7–1,8 мс (4K и маленькая комната — так же), он же под нагрузкой 8–12 потоков 2,7–2,8, процессор вдвое медленнее 3,9,
// втрое — 5,5, вчетверо — 6,6–8. Порог посередине (в логарифмической шкале) между загруженным обычным и втрое медленным.
// Присваиванием, а не static-полем класса: так работает и в Safari 14.0
Wheel.CALIB_WEAK_MS = 4.4;
Wheel.BUSY = 20;

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

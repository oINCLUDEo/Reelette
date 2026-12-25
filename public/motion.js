// Движение: одна пружина на всё. Траектория считается формулой, а не шагами: в любой момент известны место и скорость,
// поэтому движение можно перехватить на середине. Элементы двигает браузер (WAAPI, композитор) — занятый скриптом поток их не тормозит.
//   Motion.num(v, opt)            число на пружине: .to(цель), .at(время), .vel(время) — камера колеса, счётчики
//   Motion.to(el, {x,y,s,o}, opt) сдвиг, масштаб, прозрачность; повторный вызов подхватывает текущее место и скорость
//   Motion.flip(els, change, opt) change() меняет раскладку, элементы доезжают со старых мест на новые
//   Motion.speed(el)              скорость по вертикали: соседу, который должен ехать вровень (opt.vel)
//   Motion.share(a, b, opt)       общий элемент: b вырастает с места a, a прячется; назад, в том числе с середины, — share(b, a)
//   opt: { response — «период» в секундах, bounce — отскок 0…0.4, delay — мс }
(() => {
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => mq.matches;
  // смещение от цели через t секунд: d0 — начальное смещение, v0 — начальная скорость
  function offset(t, d0, v0, { response = 0.38, bounce = 0 }) {
    const w = 2 * Math.PI / response, z = 1 - bounce;
    if (z >= 1) return (d0 + (v0 + w * d0) * t) * Math.exp(-w * t);
    const wd = w * Math.sqrt(1 - z * z);
    return Math.exp(-z * w * t) * (d0 * Math.cos(wd * t) + (v0 + z * w * d0) / wd * Math.sin(wd * t));
  }
  const life = o => (o.response ?? 0.38) * (1.5 + 2.5 * (o.bounce ?? 0)); // после этого движения уже не видно, с

  class Num {
    constructor(v, opt = {}) { this.target = v; this.opt = opt; this.d0 = this.v0 = 0; this.t0 = -1e9; }
    sec(now) { return Math.max(0, (now - this.t0) / 1000); }
    at(now = performance.now()) { const t = this.sec(now); return t > life(this.opt) ? this.target : this.target + offset(t, this.d0, this.v0, this.opt); }
    vel(now = performance.now()) { const t = this.sec(now); return t > life(this.opt) ? 0 : (offset(t + 5e-4, this.d0, this.v0, this.opt) - offset(t, this.d0, this.v0, this.opt)) / 5e-4; }
    moving(now = performance.now()) { return this.sec(now) <= life(this.opt); }
    // новая цель: место и скорость продолжаются; from — начать с другого места
    to(target, { from, vel, ...opt } = {}, now = performance.now()) {
      const v = vel ?? this.vel(now), p = from ?? this.at(now);
      Object.assign(this, { target, opt: { ...this.opt, ...opt }, d0: p - target, v0: v, t0: now });
      if (calm()) this.t0 = -1e9;
      return this;
    }
  }

  const REST = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
  const live = new WeakMap(); // элемент → { n: числа по осям, anim }
  const css = p => ({ transform: `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) scale(${p.sx.toFixed(4)}, ${p.sy.toFixed(4)})`, opacity: Math.min(1, Math.max(0, p.o)).toFixed(3) });

  function to(el, goal = {}, { from = {}, vel = {}, delay = 0, ...opt } = {}) {
    if ('s' in goal) goal = { ...goal, sx: goal.s, sy: goal.s };
    if ('s' in from) from = { ...from, sx: from.s, sy: from.s };
    let L = live.get(el);
    if (!L) live.set(el, L = { n: Object.fromEntries(Object.entries(REST).map(([k, v]) => [k, new Num(v)])) });
    const now = performance.now(), keys = Object.keys(REST);
    for (const k of keys) L.n[k].to(goal[k] ?? (k in from ? REST[k] : L.n[k].target), { from: from[k], vel: vel[k], ...opt }, now);
    const end = Object.fromEntries(keys.map(k => [k, L.n[k].target])), atRest = keys.every(k => end[k] === REST[k]);
    L.anim?.cancel(); L.anim = null; // у отменённой анимации finished не наступит никогда, а в calm его ждут
    if (calm()) { // те же смыслы без движения: сразу на месте, короткое проявление
      Object.assign(el.style, atRest ? { transform: '', opacity: '' } : css(end));
      if (from.o !== undefined || goal.o !== undefined) L.anim = el.animate([{ opacity: from.o ?? 1 }, { opacity: end.o }], { duration: 120 });
      return L.anim?.finished.catch(() => {}) ?? Promise.resolve();
    }
    const T = life(L.n.x.opt), N = Math.ceil(T * 60);
    const frames = Array.from({ length: N + 1 }, (_, i) => css(Object.fromEntries(keys.map(k => [k, i === N ? end[k] : L.n[k].at(now + i / N * T * 1000)]))));
    Object.assign(el.style, atRest ? { transform: '', opacity: '' } : css(end)); // конечное состояние — в стиле, анимация только поверх
    if (delay) for (const k of keys) L.n[k].t0 += delay;
    const a = L.anim = el.animate(frames, { duration: T * 1000, delay, fill: 'backwards' });
    return a.finished.then(() => { if (L.anim === a) L.anim = null; }, () => {}); // перехвачено — не ошибка
  }

  // сдвиг и масштаб, которые ставят элемент с местом b на место a (точка отсчёта — середина)
  const delta = (a, b) => ({ x: a.left + a.width / 2 - b.left - b.width / 2, y: a.top + a.height / 2 - b.top - b.height / 2, sx: a.width / b.width, sy: a.height / b.height });
  // место в раскладке без нашей анимации и сдвига
  function layoutRect(el) {
    live.get(el)?.anim?.cancel();
    const t = el.style.transform; el.style.transform = 'none';
    const r = el.getBoundingClientRect(); el.style.transform = t;
    return r;
  }
  function flip(els, change, { stagger = 0, ...opt } = {}) {
    els = [...els];
    const first = els.map(el => el.getBoundingClientRect()); // видимое место, даже посреди движения
    change();
    const last = els.map(layoutRect); // сначала все замеры, потом все анимации
    return Promise.all(els.map((el, i) => {
      if (!el.isConnected || !last[i].width || !first[i].width) return null;
      const d = delta(first[i], last[i]);
      const same = Math.abs(d.x) < 0.5 && Math.abs(d.y) < 0.5 && Math.abs(d.sx - 1) < 0.005 && Math.abs(d.sy - 1) < 0.005;
      return same && !live.get(el)?.n.x.moving() ? null : to(el, { x: 0, y: 0, sx: 1, sy: 1 }, { from: d, delay: i * stagger, ...opt });
    }));
  }
  function share(a, b, opt = {}) {
    const n = live.get(a)?.n, vel = {};
    const ra = a.getBoundingClientRect(), rb = layoutRect(b);
    // прервали на середине: общий элемент разворачивается с той же скоростью (масштаб — в долях нового размера)
    if (n?.x.moving()) { const w = ra.width / n.sx.at() / rb.width, h = ra.height / n.sy.at() / rb.height; Object.assign(vel, { x: n.x.vel(), y: n.y.vel(), sx: n.sx.vel() * w, sy: n.sy.vel() * h }); }
    a.style.visibility = 'hidden'; b.style.visibility = '';
    // источника не видно (прокручен, удалён): вместо полёта — проявление на месте
    const seen = ra.width && ra.bottom > 0 && ra.top < innerHeight;
    return to(b, { x: 0, y: 0, sx: 1, sy: 1, o: 1 }, { from: seen ? delta(ra, rb) : { o: 0, s: 0.96 }, vel, ...opt });
  }
  const speed = el => live.get(el)?.n.y.vel() || 0; // с какой скоростью элемент сейчас едет по вертикали, px/с
  window.Motion = { num: (v, opt) => new Num(v, opt), to, flip, share, speed, calm };
})();

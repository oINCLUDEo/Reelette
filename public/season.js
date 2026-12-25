'use strict';
/* Зима: снег и гирлянда поверх сцены. Свой прозрачный холст с кадрами: сама сцена (lantern.js) в покое по-прежнему стоит.
     const season = Season(canvas, wheel, { seat: () => элемент, на который ложится снег });  wheel — колесо или () => колесо, если его ещё нет
     season.on(true | false), season.hush(true) — на время, когда экран занят другим (фильм года).
   Всё отвечает кольцу: крутится — снег подхватывает вокруг лампы, как в снежном шаре, и огни на борту бегут вместе с ним;
   пошёл прокрут — снег слетает с постеров (wheel.snow) и с кнопки. Включать ли вообще, решает newYear() из core.js. */
const Season = (cv, ref, { seat } = {}) => {
  let wheel = {}, turn = 0; // пока колеса нет, просто идёт снег; turn — на сколько повернулся поднос
  const find = () => { const w = (typeof ref === 'function' ? ref() : ref) || {}; if (w !== wheel) { wheel = w; w.snow?.(active); } };
  const c = cv.getContext('2d'), BULBS = ['#FF4B4B', '#FFC247', '#3DDC84', '#4DA3FF', '#FF6BC1'], N = 48;
  let W = 0, H = 0, raf = 0, last = 0, active = false, quiet = false, heap = 0, spun = false, flash = 0, flakes = [], drift = 0, bench = null; // bench — где стоит кнопка со снегом
  const rnd = (a, b) => a + Math.random() * (b - a);
  // готовые мягкие кружки: рисовать картинку дешевле, чем размытый круг на каждую снежинку
  const dot = (color, hard) => {
    const n = document.createElement('canvas'), g = n.getContext('2d'); n.width = n.height = 64;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, color); r.addColorStop(hard, color); r.addColorStop(1, color + '00');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); return n;
  };
  const soft = dot('#FFFFFF', 0.15), glow = BULBS.map(x => dot(x, 0)), core = BULBS.map(x => dot(x, 0.55));
  const flake = y => { const z = Math.random() ** 1.6; return { x: rnd(-40, W + 40), y: y ?? rnd(-H, H), z, r: 1 + z * 2.6, v: 16 + z * 44, p: rnd(0, 7), vx: 0, vy: 0, life: Infinity }; };
  function size() {
    W = cv.clientWidth; H = cv.clientHeight; if (!W || !H) return;
    cv.width = W; cv.height = H; // хлопья мягкие, двойная чёткость им не нужна
    flakes = Array.from({ length: Math.round(Math.min(110, W * H / 14000)) }, () => flake(rnd(0, H)));
  }
  const burst = (x, y, z, n) => { for (let i = 0; i < n; i++) flakes.push({ x: x + rnd(-8, 8), y, z, r: rnd(1, 2.6), v: 60, p: rnd(0, 7), vx: rnd(-110, 110), vy: rnd(-150, -10), life: rnd(0.7, 1.6) }); };
  // кольцо тронулось: снег с постеров и с кнопки разлетается
  function shake() {
    if (wheel.point && wheel.order) for (const k of wheel.order) if (k.vis > 0.5 && k.zz > -0.4) { const p = wheel.point(k.x, k.h, k.zz); burst(p.x, p.y, 0.5 + k.zz / 2, k.up > 0.5 ? 9 : 3); }
    if (bench && heap > 0.1) for (let i = 0; i < 18; i++) burst(rnd(bench.x, bench.x + bench.w), bench.y - 2, 0.9, 1);
    heap = 0; bench = null;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (cv.clientWidth !== W || cv.clientHeight !== H) size();
    c.clearRect(0, 0, W, H); find();
    const vel = (wheel.vel || 0) * (wheel.zoom || 1), run = Boolean(wheel.anim), v = wheel.v, L = wheel.l;
    if (run && !spun) shake();
    if (!run && spun) flash = 1;
    spun = run; flash = Math.max(0, flash - dt * 0.8);
    turn += vel * dt;
    drift += (vel - drift) * Math.min(1, dt * 2.5); // воздух раскручивается и стихает не сразу
    const mx = v?.cx ?? W / 2, my = v ? v.cy : H / 2, day = L ? L.day.x : 1, lamp = wheel.glare || 0;
    const back = v ? wheel.point(0, 0.25, -1).y : 0; // дальние снежинки уходят за стол
    c.globalCompositeOperation = 'source-over';
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i];
      if (f.life !== Infinity) { f.life -= dt; f.vy += 260 * dt; f.vx *= 1 - dt * 1.5; if (f.life <= 0) { flakes.splice(i, 1); continue; } }
      // ближние несёт туда же, куда едут ближние постеры, дальние — навстречу
      const turn = drift * 900 * (f.z - 0.42), lift = Math.min(1, Math.abs(drift) * 1.4);
      f.x += (Math.sin(now / 1400 + f.p) * 9 * (0.4 + f.z) + turn + f.vx) * dt;
      f.y += (f.v * (1 - lift * 0.75) + Math.sin(now / 600 + f.p) * lift * 70 + f.vy) * dt;
      if (f.life === Infinity) {
        if (f.y > H + 6) { f.y = -6; f.x = rnd(-40, W + 40); }
        if (f.x > W + 44) f.x = -40; else if (f.x < -44) f.x = W + 40;
      }
      const dx = (f.x - mx) / (W * 0.42), dy = (f.y - my) / (H * 0.42), near = Math.exp(-(dx * dx + dy * dy) * 1.6);
      let a = (0.22 + 0.6 * f.z) * Math.min(1, day * 0.8 + lamp * near * 1.1 + 0.08) * (f.life === Infinity ? 1 : Math.min(1, f.life * 2));
      if (f.z < 0.3 && back) a *= 1 - Math.min(1, Math.max(0, (f.y - back + 60) / 60));
      if (a < 0.01) continue;
      c.globalAlpha = a; c.drawImage(soft, f.x - f.r * 1.6, f.y - f.r * 1.6, f.r * 3.2, f.r * 3.2);
    }
    if (v && !quiet) garland(now, v, run, day, lamp);
    settle(dt, day);
    c.globalAlpha = 1;
  }
  // огни вдоль борта, видна передняя половина. Прикреплены к подносу, поэтому едут вместе с постерами
  function garland(now, v, run, day, lamp) {
    const on = Math.min(1, day * 0.75 + lamp * 0.8) * (wheel.l.show.x ** 2) * (1 - wheel.l.focus.x * 0.4);
    if (on < 0.02) return;
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < N; i++) {
      const a = (i / N + turn) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
      if (cs * v.D < 1.13) continue; // за бортом
      const p = wheel.point(sn * 1.068, 0, cs * 1.068), s = v.f / (v.D - cs) * 0.0052, k = i % BULBS.length;
      const tw = run ? 0.55 + 0.45 * Math.sin(now / 90 - i * 1.3) : flash > 0 ? 0.6 + 0.4 * Math.cos(flash * 19) : 0.62 + 0.38 * Math.sin(now / 900 + i * 2.4);
      c.globalAlpha = 0.30 * on * tw; c.drawImage(glow[k], p.x - s * 5, p.y - s * 5, s * 10, s * 10);
      c.globalAlpha = Math.min(1, 0.95 * on * (0.35 + 0.65 * tw)); c.drawImage(core[k], p.x - s, p.y - s, s * 2, s * 2);
    }
  }
  // сугроб на кнопке: растёт меньше чем за минуту, слетает с прокрутом
  function settle(dt, day) {
    const r = !spun && !quiet && seat?.()?.getBoundingClientRect(); if (!r?.width) return;
    heap = Math.min(1, heap + dt / 40);
    const o = cv.getBoundingClientRect(), x0 = r.left - o.left, y0 = r.top - o.top, w = r.width, R = Math.min(r.height / 2, 32), top = 11 * heap * day;
    bench = { x: x0, y: y0, w };
    if (top < 0.4) return;
    const g = c.createLinearGradient(0, y0 - top, 0, y0 + 2); g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.55, '#E3EBF8'); g.addColorStop(1, '#93A4C2');
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = g; c.beginPath();
    const base = x => { const e = Math.max(0, R - Math.min(x, w - x)); return R - Math.sqrt(Math.max(0, R * R - e * e)); }; // верх кнопки со скруглением
    const a = R * 0.45, b = w - a; c.moveTo(x0 + a, y0 + base(a) + 1);
    for (let x = a; x <= b; x += 4) { const u = (x - a) / (b - a), h = top * Math.min(1, u * 7, (1 - u) * 7) * (0.62 + 0.24 * Math.sin(x * 0.055 + 1) + 0.14 * Math.sin(x * 0.17)); c.lineTo(x0 + x, y0 + base(x) - h); }
    for (let x = b; x >= a; x -= 4) c.lineTo(x0 + x, y0 + base(x) + 1.5);
    c.fill();
  }
  const sync = () => {
    const go = active && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.classList.contains('fx-lite') && (typeof Lantern === 'undefined' || Lantern.kind() === 'gpu');
    if (go && !raf) { size(); last = performance.now(); raf = requestAnimationFrame(frame); }
    if (!go && raf) { cancelAnimationFrame(raf); raf = 0; c.clearRect(0, 0, W, H); }
  };
  document.addEventListener('visibilitychange', sync);
  return {
    on(v) { active = v; find(); wheel.snow?.(v); sync(); },
    hush(v) { quiet = v; },
    sync,
  };
};

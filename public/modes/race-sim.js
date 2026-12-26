// Гонка: трасса и физика. Один файл и для сервера (race-pick.js), и для страницы (race-work.js). Трасса — лента в пространстве: виражи, спирали, петли, обрывы. Шар либо катится по ленте
// (координаты s вдоль, u поперёк, h над ней), либо летит по-настоящему и падает туда, куда упал: на нижний виток или в пропасть.
// Один seed — один и тот же заезд везде: в шаге только + − × ÷ и корень, синус свой. Фильмы раскладывают по шарам после расчёта (cast)
(function (root) {
  'use strict';
  const PI = 3.141592653589793, TAU = PI * 2, DT = 1 / 240, G = 30, DS = 0.5, ROLL = 5 / 7;
  function sin(x) {
    x -= Math.floor(x / TAU + 0.5) * TAU; if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x; const y = x * x;
    return x * (1 + y * (-1 / 6 + y * (1 / 120 + y * (-1 / 5040 + y * (1 / 362880 - y / 39916800)))));
  }
  const cos = x => sin(x + PI / 2), clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, k) => a + (b - a) * k, ease = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }, hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
  function ln(x) { let k = 0; while (x > 1.5) { x /= 2; k++; } while (x < 0.75) { x *= 2; k--; } const y = (x - 1) / (x + 1), z = y * y; return k * 0.6931471805599453 + 2 * y * (1 + z * (1 / 3 + z * (1 / 5 + z * (1 / 7 + z * (1 / 9 + z / 11))))); }
  function exp(x) { const k = Math.floor(x / 0.6931471805599453 + 0.5), r = x - k * 0.6931471805599453; let s = 1, t = 1; for (let i = 1; i < 15; i++) { t = t * r / i; s += t; } for (let i = 0; i < k; i++) s *= 2; for (let i = 0; i > k; i--) s /= 2; return s; }
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ---------- лента: точки через полметра, у каждой направление, верх, бок, ширина, борта ----------
  class Track {
    constructor(R) { this.R = R; this.c = []; this.bowls = []; this.st = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0.12, w: 7 }; this.mods = []; }
    get n() { return this.c.length; }
    // len — длина, yaw — на сколько повернуть, pitch — к какому уклону прийти, roll — крен в середине, w — ширина, wall — борта [слева, справа], k — жёлоб, hole — ленты нет
    run(len, o = {}) {
      const s = this.st, p0 = s.pitch, w0 = s.w, n = Math.max(2, Math.round(len / DS)), wall = o.wall || [1.3, 1.3];
      for (let i = 0; i < n; i++) {
        const q = (i + 0.5) / n, win = ease(q / 0.22) * ease((1 - q) / 0.22), rate = (o.yaw || 0) * win / (0.78 * n); s.yaw += rate; s.pitch = o.path ? o.path(q, p0) : lerp(p0, o.pitch ?? p0, ease(q)); s.w = lerp(w0, o.w ?? w0, ease(q * 3));
        const roll = (o.roll || 0) * win, cy = cos(s.yaw), sy = sin(s.yaw), cp = cos(s.pitch), sp = sin(s.pitch), T = [cp * sy, -sp, cp * cy], B0 = [cy, 0, -sy], N0 = [sp * sy, cp, sp * cy], cr = cos(roll), sr = sin(roll);
        s.x += T[0] * DS + B0[0] * (o.shift || 0) / n; s.y += T[1] * DS; s.z += T[2] * DS + B0[2] * (o.shift || 0) / n;
        this.c.push({ x: s.x, y: s.y, z: s.z, yaw: s.yaw, T, B: B0.map((v, k) => v * cr + N0[k] * sr), N: N0.map((v, k) => v * cr - B0[k] * sr), w: s.w, L: wall[0], Rr: wall[1], k: (o.k || 0) * win, hole: o.hole ? 1 : 0, boost: o.boost && q < (o.boostTo || 1) ? 1 : 0, m: this.mods.length });
      }
      if (o.turn) s.pitch += o.turn;
    }
    // лента не должна проходить сквозь себя: по высоте между витками — не меньше семи
    clear(from) {
      const c = this.c; for (let i = from; i < c.length; i += 3) for (let j = 0, m = Math.min(from, i - 50); j < m; j += 3) { const a = c[i], b = c[j], dy = a.y - b.y; if (dy > 7.5 || dy < -7.5) continue; const dx = a.x - b.x, dz = a.z - b.z, m = (a.w + b.w) * 0.95 + 1; if (dx * dx + dz * dz < m * m) return false; }
      for (const b of this.bowls) for (let i = 0; i < c.length; i += 3) { if (i >= b.i0 - 44 && i <= b.i1 + 40) continue; const a = c[i], dx = a.x - b.x, dz = a.z - b.z, m = b.R + a.w + 1; if (a.y < b.y + 8 && a.y > b.y - b.deep - 6 && dx * dx + dz * dz < m * m) return false; }
      return true;
    }
  }

  // ---------- дорога: из чего складывается маршрут. d — в какую сторону поворот ----------
  const ROAD = {
    turn: (t, d, R) => { t.run(20 + R() * 5, { yaw: d * PI / 2, roll: -d * 0.5, pitch: 0.24, w: 5.4, wall: d > 0 ? [1.9, 0.5] : [0.5, 1.9] }); },
    uturn: (t, d, R) => { t.run(33 + R() * 6, { yaw: d * PI, roll: -d * 0.55, pitch: 0.26, w: 5.2, wall: d > 0 ? [R() < 0.4 ? 0.7 : 2, 0] : [0, R() < 0.4 ? 0.7 : 2] }); },
    spiral: (t, d, R) => { const k = 1.5 + Math.floor(R() * 2) * 0.5; t.run(k * 66, { yaw: d * TAU * k, roll: -d * 0.5, pitch: 0.3, w: 4.4, wall: d > 0 ? [1.6, 0.4] : [0.4, 1.6] }); },
    drop: (t, d, R) => { t.run(12, { pitch: 0.8, w: 4.8 }); t.run(10 + R() * 12, { pitch: 0.8 }); t.run(14, { pitch: 0.16, yaw: d * 0.5, roll: -d * 0.2 }); },
    waves: (t, d, R) => { t.run(40, { w: 5, path: q => 0.3 + 0.42 * sin(q * TAU * 3) * ease(q * 8) * ease((1 - q) * 8), wall: [1, 1] }); },
    snake: (t, d) => { for (const s of [1, -1, 1]) t.run(17, { yaw: s * d * 1.35, roll: -s * d * 0.35, pitch: 0.3, w: 5, k: 0.05, wall: [1.6, 1.6] }); },
    // трамплин: разогнались, взлетели, дальше ленты нет. Медленные падают вниз
    jump: (t, d, R) => { t.run(12, { pitch: 0.62, w: 5.4 }); t.run(9, { pitch: 0.62 }); t.run(8, { pitch: 0.02 }); const g = 13 + R() * 5; t.run(g, { path: q => lerp(0.05, 0.95, q), hole: true, w: 7.5 }); t.run(12, { pitch: 0.3, w: 7.5, wall: [1.6, 1.6] }); },
    loop: (t, d) => { t.run(12, { pitch: 0.42, w: 3.8 }); t.run(10, { pitch: 0.05, boost: 1 }); const p = t.st.pitch; t.run(38, { path: q => p - TAU * q, shift: d * 9.4, boost: 1, boostTo: 0.3, w: 3.6, wall: [1.2, 1.2] }); t.st.pitch = p; t.run(8, { pitch: 0.2, w: 5 }); },
    // воронка: быстрый долго кружит по краю, медленный проваливается сразу
    bowl: (t, d) => {
      t.run(14, { pitch: 0.2, w: 3 }); const s = t.st, R = 11, cy = cos(s.yaw), sy = sin(s.yaw), b = { x: s.x + cy * d * (R - 3.4) + sy * 1.2, z: s.z - sy * d * (R - 3.4) + cy * 1.2, y: s.y - 0.7, R, hole: 1.7, A: 4.2, i0: t.n, s0: t.n * DS }; b.deep = b.A * ln(R / b.hole); t.bowls.push(b);
      const to = { x: b.x - sy * 5, y: b.y - b.deep - 5, z: b.z - cy * 5 }, from = { x: s.x, y: s.y, z: s.z }, f = t.c[t.n - 1]; for (let i = 0; i < 20; i++) { const q = (i + 1) / 21; t.c.push({ ...f, x: lerp(from.x, to.x, q), y: lerp(from.y, to.y, q), z: lerp(from.z, to.z, q), hole: 1, boost: 0 }); }
      b.i1 = t.n; Object.assign(s, to, { pitch: 0.34, w: 6 }); t.run(16, { pitch: 0.26, wall: [2, 2] });
    },
    boost: (t, d, R) => { t.run(10, { pitch: 0.16, w: 5, boost: 1 }); t.run(20 + R() * 14, { pitch: 0.22, yaw: d * 0.7, roll: -d * 0.3 }); },
  };

  // ---------- площадки с препятствиями: x поперёк 0…14, y вдоль, зеркало само ----------
  const BASE = { e: 0.35, kick: 0, H: 1.5, mat: 'rail', t: 0.2 };
  class Build {
    constructor(world, kind, s0, w) { this.world = world; this.kind = kind; this.y0 = s0; this.w = w; this.r = world.r; this.R = world.R; this.flip = world.R() < 0.5; this.s = this.flip ? -1 : 1; this.segs = []; this.groups = []; this.zones = []; this.ticks = []; this.i = world.mods.length; }
    X(x) { return (this.flip ? 14 - x : x) - 7; }
    seg(x1, y1, x2, y2, o) { const q = { x1: this.X(x1), y1: this.y0 + y1, x2: this.X(x2), y2: this.y0 + y2, ...BASE, ...o }; if (q.hp) { q.full = q.hp; q.id = this.segs.length; q.m = this.i; } this.segs.push(q); return q; }
    pin(x, y, t, o) { return this.seg(x, y, x, y, { t, mat: 'pin', e: 0.5, ...o }); }
    group(x, y, a = 0, o = {}) {
      const s = this.s, g = { x: this.X(x), y: this.y0 + y, a: a * s, vx: 0, vy: 0, w: 0, segs: [], R: 0, low: 0, ...o };
      g.seg = (x1, y1, x2, y2, p) => { const q = { x1: x1 * s, y1, x2: x2 * s, y2, ...BASE, mat: 'move', ...p }; g.segs.push(q); g.R = Math.max(g.R, hyp(x1, y1) + q.t, hyp(x2, y2) + q.t); return q; };
      g.pin = (px, py, t, p) => g.seg(px, py, px, py, { t, ...p });
      g.to = (nx, ny, na, low = 0) => { nx = this.X(nx); ny += this.y0; na *= s; g.vx = (nx - g.x) / DT; g.vy = (ny - g.y) / DT; g.w = (na - g.a) / DT; g.nx = nx; g.ny = ny; g.na = na; g.low = low; };
      this.groups.push(g); return g;
    }
    tick(f) { this.ticks.push(f); }
    zone(x0, y0, x1, y1, f) { const a = this.X(x0), b = this.X(x1); this.zones.push({ x0: Math.min(a, b), x1: Math.max(a, b), y0: this.y0 + y0, y1: this.y0 + y1, f }); }
  }
  const PLATE = {
    pins: { len: 24, build(b) { const n = Math.floor(14 / (4 * b.r + 1.7)), dx = 14 / n, dy = Math.max(3, dx * 0.95); for (let j = 0; j * dy < 18; j++) for (let i = 0; i <= n; i++) { const x = i * dx + (j % 2 ? dx / 2 : 0); if (x > 0.3 && x < 13.7) b.pin(x, 3 + j * dy, 0.26); } } },
    pinball: { len: 26, build(b) { [[3.6, 4], [10.4, 4], [7, 8], [3.7, 12], [10.3, 12], [7, 16], [3.6, 20], [10.4, 20]].forEach(([x, y]) => b.pin(x + (b.R() - 0.5) * 0.6, y, 1.05, { kick: 11, mat: 'bump', H: 1.3 })); } },
    spinners: { len: 26, build(b) { const v = 2 + b.R() * 1.6; [[3.6, 5], [10.4, 7.5], [4.2, 13], [10.6, 16], [6, 21.5]].forEach(([x, y], i) => { const g = b.group(x, y, b.R() * 3), L = 2.7; g.seg(-L, 0, L, 0); g.seg(0, -L, 0, L); g.pin(0, 0, 0.5, { mat: 'hub' }); const w = (i % 2 ? 1 : -1) * v * (0.7 + b.R() * 0.6); b.tick(() => g.to(x, y, g.a * b.s + w * DT)); }); } },
    // карусель на всю ширину: одних метнёт вперёд, других назад или за борт
    mill: { len: 22, wall: 0.5, build(b) { const g = b.group(7, 11, b.R() * 6), n = 3 + Math.floor(b.R() * 2), v = 1.5 + b.R() * 1.1; g.pin(0, 0, 1.1, { mat: 'hub', H: 2 }); for (let i = 0; i < n; i++) { const c = cos(i / n * TAU), s = sin(i / n * TAU); g.seg(c, s, c * 6, s * 6, { t: 0.28 }); } b.tick(() => g.to(7, 11, g.a * b.s + v * DT)); } },
    // молоты качаются поперёк моста без бортов
    hammers: { len: 30, w: 4.6, wall: 0, build(b) { [6, 15, 24].forEach((y, k) => { const g = b.group(7, y, 0, { hammer: 5.4 }), v = 1.7 + b.R() * 0.7, f = b.R() * 6; g.pin(0, 0, 1.25, { mat: 'ball', e: 0.6 }); b.tick(t => { const a = 0.95 * sin(t * v + f + k); g.swing = a; g.to(7 + 5.4 * sin(a), y, 0, 5.4 * (1 - cos(a))); }); }); } },
    boxers: { len: 28, wall: [1.3, 0], build(b) { [5, 12, 19, 25].forEach(y => { const g = b.group(-1.6, y, 0, { arm: 1 }); g.pin(0, 0, 1, { mat: 'glove', e: 0.3, H: 2.2 }); let at = -9, rest = 0; b.tick(t => { const q = t - at, k = q < 0.07 ? q / 0.07 : q < 0.18 ? 1 : q < 0.8 ? 1 - (q - 0.18) / 0.62 : 0; g.to(-1.6 + 6.4 * k, y, 0); }); b.zone(0, y - 2, 5.2, y + 0.8, (i, t, w) => { if (t > rest) { at = t + 0.02; rest = t + 1.7 + b.R() * 2; w.log('punch', g.x, g.y, 1); } }); }); } },
    // поршни выстреливают из пола
    pistons: { len: 26, wall: 0.8, build(b) { b.pads = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) { const x = 2.6 + i * 4.4, y = 4 + j * 5.4 + (i % 2) * 1.6, p = { x: b.X(x), y: b.y0 + y, up: 0 }, T = 1.5 + b.R() * 1.2, f = b.R() * 3; b.pads.push(p); let v = 0; b.tick((t, w) => { const q = ((t + f) / T) % 1, n = q < 0.05 ? q / 0.05 : q < 0.3 ? 1 : q < 0.6 ? 1 - (q - 0.3) / 0.3 : 0; v = n - p.up; p.up = n; if (v > 0 && n >= 1) w.log('pop', p.x, p.y, 1); }); b.zone(x - 1.3, y - 1.3, x + 1.3, y + 1.3, (i2, t, w) => { if (v > 0 && w.h[i2] < 0.4) { w.vh[i2] = 10 + b.R() * 6; w.vs[i2] += 3 + b.R() * 5; w.vu[i2] += (b.R() - 0.5) * 8; } }); } } },
    // батуты подкидывают вперёд
    tramps: { len: 28, wall: 0.8, build(b) { b.pads = []; [[4, 4], [10, 6], [7, 11.5], [3.4, 17], [10.6, 18], [7, 23]].forEach(([x, y]) => { const p = { x: b.X(x), y: b.y0 + y, tramp: 1, hot: -9 }; b.pads.push(p); b.zone(x - 1.7, y - 1.7, x + 1.7, y + 1.7, (i, t, w) => { if (w.h[i] < 0.25 && w.vh[i] < 3) { w.vh[i] = 8.5 + b.R() * 5; w.vs[i] = w.vs[i] * 0.7 + 5 + b.R() * 4; w.vu[i] += (b.R() - 0.5) * 9; p.hot = t; w.log('tramp', p.x, p.y, 1); } }); }); } },
    // вентилятор сбоку сдувает к обрыву
    fan: { len: 26, wall: [1.6, 0], build(b) { b.fans = [6, 13, 20].map((y, k) => { const f = { x: b.X(0.2), y: b.y0 + y, on: 0, d: b.s }, p = 2.6 + b.R() * 1.4; b.tick(t => { const q = (t / p + k / 3) % 1; f.on = clamp(Math.min(q / 0.12, (0.55 - q) / 0.12), 0, 1); }); b.zone(0, y - 2.4, 13, y + 2.4, (i, t, w) => { w.vu[i] += b.s * 20 * f.on * (1 - (w.u[i] * b.s + 7) / 22) * DT; }); return f; }); [[4, 3], [9, 9.5], [5.5, 16.5], [10.5, 23]].forEach(p => b.pin(...p, 0.5)); } },
    // дворники метут от стены до стены
    wipers: { len: 26, build(b) { [[0, 4.5, 1], [14, 12, -1], [0, 19.5, 1]].forEach(([x, y, d]) => { const g = b.group(x, y, 0), v = 1.5 + b.R() * 0.8, f = b.R() * 6; g.seg(0, 0, d * 8.6, 0, { t: 0.3 }); g.pin(0, 0, 0.6, { mat: 'hub' }); b.tick(t => g.to(x, y, d * (0.5 + 0.6 * sin(t * v + f)))); }); } },
    // ---- завалы (all): первый прошибает их лбом, остальные летят по готовому проходу ----
    popcorn: { len: 27, all: 1, build(b) { for (let j = 0; j < 6; j++) for (let i = 0; i < 7 - j % 2; i++) if (b.R() > 0.17) b.pin(1 + i * 2 + (j % 2), 4.5 + j * 3.1, 0.92, { mat: 'bucket', H: 2.6, e: 0.15, hp: 1.6 + b.R() * 2.6 }); } },
    glass: { len: 30, all: 1, build(b) { [6, 14.5, 23].forEach((y, k) => { b.seg(0.1, y, 13.9, y, { mat: 'glass', t: 0.16, H: 3.4, e: 0.5, hp: [16, 21, 26][k] * (b.world.n < 13 ? 0.6 : 1) }); }); } },
    // порталы: вошёл в кольцо — вышел дальше или, реже, раньше
    portals: { len: 22, build(b) { b.doors = []; [[3.4, 8], [10.6, 8], [7, 15]].forEach(([x, y]) => { const d = { x: b.X(x), y: b.y0 + y, way: 1, hot: -9 }; b.doors.push(d); b.zone(x - 1.3, y - 0.4, x + 1.3, y + 0.4, (i, t, w) => { if (w.h[i] > 1.4 || w.vs[i] < 0) return; const to = b.R() < 0.72 && b.far.length ? b.far : b.prev.length ? b.prev : b.far; if (!to.length) return; const q = to[Math.floor(b.R() * to.length)]; d.hot = q.hot = t; w.log('in', d.x, d.y, i); w.warp(i, q); }); }); b.pin(7, 4.6, 0.7); b.pin(7, 10.4, 0.5); } },
  };

  // ---------- мир ----------
  class World {
    constructor({ seed, n, kinds, len }) {
      const R = this.R = rng(seed); this.seed = seed; this.n = n; this.r = clamp(3.7 / Math.sqrt(n), 0.42, 0.78); this.t = 0; this.steps = 0; this.mods = []; this.events = []; this.portals = [[], []];
      this.layout(R, kinds, len || (n < 6 ? 850 + R() * 300 : 1250 + R() * 500)); this.survey();
      const F = () => new Float64Array(n); for (const k of ['s', 'u', 'h', 'vs', 'vu', 'vh', 'X', 'Y', 'Z', 'VX', 'VY', 'VZ', 'best', 'bestAt', 'airAt', 'airS', 'airY', 'prog', 'away']) this[k] = F();
      this.mode = new Uint8Array(n); this.bowlOf = new Uint8Array(n); this.track.bowls.forEach((b, k) => { b.id = k; }); this.state = new Uint8Array(n); this.why = new Array(n).fill(''); this.order = []; this.alive = n; this.keep = Math.min(n, Math.round(clamp(n * 0.36, 3, 14))); this.front = -20; this.fv = 0; this.winner = -1; this.done = 0; this.shakes = 0; this.flights = []; this.cross = new Float32Array(n).fill(-1);
      const cols = Math.max(1, Math.floor(12.4 / (2.1 * this.r))); for (let i = 0; i < n; i++) { const row = Math.floor(i / cols), k = Math.min(cols, n - row * cols); this.u[i] = ((i % cols) - (k - 1) / 2) * 2.1 * this.r + (R() - 0.5) * 0.08; this.s[i] = this.gateS - 1 - this.r - row * 2.1 * this.r; this.order.push(i); }
      this.gate = 1.6; this.back = Math.max(0.6, this.gateS - 3 - Math.ceil(n / cols) * 2.1 * this.r);
    }
    // ---- маршрут: площадка, дорога, площадка… Если виток задевает прежний — пробуем другой ----
    layout(R, kinds, len) {
      const t = this.track = new Track(R), plates = Object.keys(PLATE).filter(k => !PLATE[k].all), heavy = Object.keys(PLATE).filter(k => PLATE[k].all), roads = Object.keys(ROAD); let bagP = [], bagR = [], bagH = [], q = 0, since = 1;
      const plate = k => { const K = PLATE[k], w = K.wall ?? 1.3, b = new Build(this, k, t.n * DS, K.w || 7), wall = typeof w === 'number' ? [w, w] : b.flip ? [w[1], w[0]] : w; b.wall = wall; t.mods.push(k); t.run(6, { pitch: 0.2, w: K.w || 7, wall }); b.y0 = t.n * DS; t.run(K.len, { pitch: 0.18 + R() * 0.06, wall }); t.run(3, { wall }); return [b, K]; };
      const road = k => { t.mods.push(k); ROAD[k](t, this.dir(t, R), R); };
      t.mods.push('start'); const rows = Math.ceil(this.n / Math.floor(12.4 / (2.1 * this.r))); t.run(6 + rows * 2.1 * this.r, { pitch: 0.12, w: 7 }); this.gateS = t.n * DS - 1; t.run(3, { pitch: 0.3 }); road('drop');
      const add = (isPlate, k) => { const c0 = t.n, st = { ...t.st }, m0 = t.mods.length, b0 = t.bowls.length; const got = isPlate ? plate(k) : road(k); if (!t.clear(c0)) { t.c.length = c0; t.st = st; t.mods.length = m0; t.bowls.length = b0; return false; } if (got) { const [b, K] = got; K.build(b); this.mods.push(b); } return true; };
      for (let step = 0; kinds ? q < kinds.length : t.n * DS < len; step++) {
        if (kinds) { const k = kinds[q++]; add(Boolean(PLATE[k]), k); continue; }
        const isPlate = step % 2 === 1; let ok = false;
        for (let a = 0; a < 14 && !ok; a++) { const hard = isPlate && since >= (this.n < 13 ? 2 : 3), bag = hard ? bagH : isPlate ? bagP : bagR; if (!bag.length) { bag.push(...(hard ? heavy : isPlate ? plates : [...roads, 'uturn', 'turn', 'bowl'])); } const i = Math.floor(R() * bag.length), k = bag[i]; ok = add(isPlate, k); if (ok) { bag.splice(i, 1); if (isPlate) since = hard ? 0 : since + 1; } }
        if (!ok) { t.mods.push('drop'); t.run(10, { pitch: 0.7, w: 5 }); t.run(16, { pitch: 0.7 }); t.run(10, { pitch: 0.25 }); } // тупик: уходим вниз
      }
      for (let a = 0; a < 5 && !add(false, 'bowl'); a++) add(false, a % 2 ? 'turn' : 'drop');
      for (let a = 0; a < 7; a++) { const c0 = t.n, st = { ...t.st }; t.mods.push('finish'); t.run(10, { pitch: 0.52, w: 5.4 }); t.run(9, { pitch: 0.52 }); t.run(12, { pitch: 0.05, w: 7 }); this.final = t.n * DS; t.run(76, { pitch: 0.03, wall: [1.3, 1.3] }); this.goal = t.n * DS; t.run(38, { pitch: -0.05, wall: [2, 2] }); if (t.clear(c0) || a === 6) break; t.c.length = c0; t.st = st; t.mods.pop(); add(false, a % 2 ? 'drop' : 'turn'); } this.L = t.n * DS;
    }
    dir(t, R) { // поворачиваем туда, где ближе к середине: трасса складывается этажами, а не уползает вдаль
      const c = t.c; if (c.length < 60) return R() < 0.5 ? 1 : -1; let x = 0, z = 0, k = 0; for (let i = 0; i < c.length; i += 10) { x += c[i].x; z += c[i].z; k++; } const s = t.st, side = (x / k - s.x) * cos(s.yaw) - (z / k - s.z) * sin(s.yaw); return R() < 0.82 ? (side > 0 ? 1 : -1) : side > 0 ? -1 : 1;
    }
    // ---- кривизна, сетка для приземлений, дальние перелёты ----
    survey() {
      const c = this.c = this.track.c, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      c.forEach((p, i) => { const near = j => (c[j] && !c[j].hole && !p.hole ? c[j].T : p.T), a = near(i - 1), b = near(i + 1), d = [(b[0] - a[0]) / (2 * DS), (b[1] - a[1]) / (2 * DS), (b[2] - a[2]) / (2 * DS)]; p.kn = dot(d, p.N); p.kb = dot(d, p.B); p.gs = -G * p.T[1]; p.gu = -G * p.B[1]; p.gn = -G * p.N[1]; });
      this.grid = new Map(); c.forEach((p, i) => { if (p.hole) return; const seen = new Set(); for (let u = -p.w; u <= p.w + 0.01; u += Math.min(2.5, p.w)) { const k = Math.floor((p.x + p.B[0] * u) / 5) * 4096 + Math.floor((p.z + p.B[2] * u) / 5); if (!seen.has(k)) { seen.add(k); if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(i); } } }); this.low = c[c.length - 1].y - 6;
      this.modOf = new Int16Array(c.length).fill(-1); this.mods.forEach((b, k) => { for (let i = Math.floor(b.y0 / DS) - 12; i < Math.floor((b.y0 + PLATE[b.kind].len) / DS) + 7; i++) if (i >= 0 && i < c.length) this.modOf[i] = k; });
      // пушки: стоят на площадках, цель — виток далеко впереди. Дуга проверена: по пути ничего не задевает
      this.guns = []; for (const b of this.mods) { const y = 2 + this.R() * 3, x = 2.2 + this.R() * 9.6, i0 = Math.floor((b.y0 + y - 4) / DS), p = c[i0], from = [p.x + p.B[0] * (x - 7) + p.N[0] * this.r, p.y + p.B[1] * (x - 7) + p.N[1] * this.r, p.z + p.B[2] * (x - 7) + p.N[2] * this.r], arcs = [];
        for (let a = 0; a < 70 && arcs.length < 5; a++) { const j = i0 + Math.floor((40 + this.R() * 110) / DS); if (j >= c.length - 60) continue; const q = c[j]; if (q.hole || q.N[1] < 0.85) continue; const dx = q.x - from[0], dy = q.y - from[1], dz = q.z - from[2], far = hyp(dx, dz); if (far > 75 || far < 9 || dy < -30) continue; const up = 8 + this.R() * 12, vy = Math.sqrt(2 * G * up), tt = vy / G + Math.sqrt(2 * Math.max(0.5, up - dy) / G), v = [dx / tt, vy, dz / tt], hit = this.fly(from, v); if (hit && Math.abs(hit - j) < 14) arcs.push({ v, to: hit }); }
        if (arcs.length) { const g = { x: b.X(x), y: b.y0 + y - 4, arcs, rest: 0, hot: -9, m: b.i }; this.guns.push(g); } }
      for (const b of this.mods) if (b.kind !== 'portals' && this.R() < 0.6) { const q = { u: 0, s: b.y0 - 3, from: b, hot: -9 }; this.portals[1].push(q); }
      const all = this.portals[1]; for (const b of this.mods) if (b.kind === 'portals') { const near = all.filter(q => q.s > b.y0 + 30 && q.s < b.y0 + 230), prev = all.filter(q => q.s < b.y0 - 20 && q.s > b.y0 - 110); b.far = near; b.prev = prev; }
      this.portals = [all, all];
    }
    // куда упадёт пущенный шар; задел что-то снизу — null
    fly(p, v) {
      let [x, y, z] = p, [a, b, c] = v; const dt = 1 / 60; for (let t = 0; t < 7; t += dt) { b -= G * dt; x += a * dt; y += b * dt; z += c * dt; if (t < 0.15) continue; for (const w of this.track.bowls) { const dx = x - w.x, dz = z - w.z; if (dx * dx + dz * dz < w.R * w.R && y < w.y + 2 && y > w.y - w.deep) return null; } const q = this.under(x, y, z, 1.1); if (q) { if (a * q.p.N[0] + b * q.p.N[1] + c * q.p.N[2] > 0) return null; return q.i; } if (y < this.low) return null; } return null;
    }
    under(x, y, z, tall) { const g = this.grid.get(Math.floor(x / 5) * 4096 + Math.floor(z / 5)); if (!g) return null; let best = null, bc = 9; for (const i of g) { const p = this.c[i], dx = x - p.x, dy = y - p.y, dz = z - p.z, a = dx * p.T[0] + dy * p.T[1] + dz * p.T[2]; if (a > DS * 0.6 || a < -DS * 0.6) continue; const q = dx * p.N[0] + dy * p.N[1] + dz * p.N[2]; if (q > tall || q < -1) continue; const u = dx * p.B[0] + dy * p.B[1] + dz * p.B[2]; if (u > p.w || u < -p.w) continue; if (Math.abs(q) < bc) { bc = Math.abs(q); best = { i, p, a, u, h: q }; } } return best; }

    map(s, u, h) { const c = this.c, f = clamp(s / DS, 0, c.length - 1.001), i = Math.floor(f), k = f - i, a = c[i], b = c[i + 1], L = (p, q) => p + (q - p) * k; return [L(a.x, b.x) + L(a.B[0], b.B[0]) * u + L(a.N[0], b.N[0]) * h, L(a.y, b.y) + L(a.B[1], b.B[1]) * u + L(a.N[1], b.N[1]) * h, L(a.z, b.z) + L(a.B[2], b.B[2]) * u + L(a.N[2], b.N[2]) * h]; }
    surf(b, d) { return b.y - b.A * ln(b.R / d); }
    at(i) { return this.mode[i] ? [this.X[i], this.Y[i], this.Z[i]] : this.map(this.s[i], this.u[i], this.h[i] + this.r); }
    get spare() { return this.alive - Math.max(this.keep, this.plan ?? this.n); }
    log(type, u, s, p) { this.events.push({ t: this.t, type, u, s, p, at: this.map(s, u, 0.6) }); }
    // с ленты в полёт
    lift(i, why) { const p = this.c[clamp(Math.floor(this.s[i] / DS), 0, this.c.length - 1)], [x, y, z] = this.at(i); this.X[i] = x; this.Y[i] = y; this.Z[i] = z; const a = this.vs[i], b = this.vu[i], c = this.vh[i]; this.VX[i] = p.T[0] * a + p.B[0] * b + p.N[0] * c; this.VY[i] = p.T[1] * a + p.B[1] * b + p.N[1] * c; this.VZ[i] = p.T[2] * a + p.B[2] * b + p.N[2] * c; this.mode[i] = 1; this.airAt[i] = this.t; this.airS[i] = this.s[i]; this.airY[i] = y; }
    land(i, q) { const a = [this.VX[i], this.VY[i], this.VZ[i]], d = v => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]; this.mode[i] = 0; this.s[i] = q.i * DS + q.a; this.u[i] = q.u; this.h[i] = Math.max(0, q.h - this.r); this.vs[i] = d(q.p.T) * 0.86; this.vu[i] = d(q.p.B) * 0.8; this.vh[i] = d(q.p.N); const gain = this.s[i] - this.airS[i], air = this.t - this.airAt[i]; if (air > 0.7) this.flights.push({ i, t0: this.airAt[i], t1: this.t, gain, s0: this.airS[i], s1: this.s[i] }); if (this.vh[i] < -8) this.events.push({ t: this.t, type: 'land', p: -this.vh[i], at: this.at(i) }); }
    warp(i, q) { this.s[i] = q.s; this.u[i] = (this.R() - 0.5) * 5; this.h[i] = 1.2; this.vs[i] = 9 + this.R() * 5; this.vu[i] = (this.R() - 0.5) * 6; this.vh[i] = 3; this.log('out', q.u, q.s, i); }
    kill(i, why) { if (this.state[i]) return; this.state[i] = 1; this.why[i] = why; this.alive--; this.events.push({ t: this.t, type: 'out-' + why, p: i, at: this.at(i) }); }
    back_(i) { this.mode[i] = 0; let k = Math.floor(Math.max(this.back, this.airS[i] - 5) / DS); while (this.c[k].hole || this.c[k].N[1] < 0.8) k--; this.s[i] = k * DS; this.u[i] = 0; this.h[i] = 2.5; this.vs[i] = 3; this.vu[i] = this.vh[i] = 0; this.events.push({ t: this.t, type: 'back', p: i, at: this.at(i) }); } // вернули на трассу

    touch(i, q, x1, y1, x2, y2, g) {
      const { u, s, vu, vs, r } = this, dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy, k = L ? clamp(((u[i] - x1) * dx + (s[i] - y1) * dy) / L, 0, 1) : 0, cx = x1 + dx * k, cy = y1 + dy * k; let nx = u[i] - cx, ny = s[i] - cy, d = nx * nx + ny * ny; const m = r + q.t; if (d >= m * m || d === 0) return;
      d = Math.sqrt(d); nx /= d; ny /= d; u[i] += nx * (m - d) * 0.7; s[i] += ny * (m - d) * 0.7; const sx = g ? g.vx - g.w * (cy - g.y) : 0, sy = g ? g.vy + g.w * (cx - g.x) : 0, rx = vu[i] - sx, ry = vs[i] - sy, vn = rx * nx + ry * ny; if (vn >= 0) return;
      let j = -(1 + (vn < -2 ? q.e : 0)) * vn; if (q.hp) { q.hp -= DT * 2.5; if (q.mat === 'bucket' && -vn >= q.hp) j *= 0.3; } // навалились — подаётся; пробил — летит дальше if (q.kick && vn < -1 && j + vn < q.kick) { j = q.kick - vn; this.vh[i] += 1.5 + this.R() * 2.5; this.events.push({ t: this.t, type: 'kick', p: 1, at: this.map(cy, cx, 0.8) }); }
      if (q.full && (vn < -0.8 || q.hp <= 0)) { q.hp += vn; const at = this.map(cy, cx, 0.9); if (q.hp <= 0) { q.gone = this.t; this.events.push({ t: this.t, type: 'crack', m: q.m, q: q.id, at, p: i, v: [vu[i], vs[i]] }); } else if (q.mat === 'glass') this.events.push({ t: this.t, type: 'dent', m: q.m, q: q.id, at, p: 1 - q.hp / q.full }); }
      if (g && j > 16) this.vh[i] += j * 0.16; // сильный удар подбрасывает
      vu[i] += nx * j; vs[i] += ny * j; if (vn < -8) this.events.push({ t: this.t, type: 'hit', p: -vn, at: this.map(cy, cx, 0.6) });
    }

    step() {
      const { s, u, h, vs, vu, vh, mode, state, order, mods, c, r, X, Y, Z, VX, VY, VZ, prog } = this, t = this.t = ++this.steps * DT, N = c.length;
      const lo = order.length ? prog[order[0]] - 40 : 0, hi = order.length ? prog[order[order.length - 1]] + 190 : 0; // дальние площадки спят
      for (const b of mods) if (b.awake = b.y0 > lo - 40 && b.y0 < hi) for (const f of b.ticks) f(t, this);
      const zones = [];
      for (let q = 0; q < order.length; q++) {
        const i = order[q];
        if (mode[i] === 3) { if (t > this.away[i]) this.back_(i); continue; }
        if (mode[i] === 2) { // воронка
          const b = this.track.bowls[this.bowlOf[i]]; let dx = X[i] - b.x, dz = Z[i] - b.z, d = Math.sqrt(dx * dx + dz * dz); if (d < b.hole) { mode[i] = 1; VY[i] = -3; VX[i] *= 0.25; VZ[i] *= 0.25; this.airAt[i] = t; this.airY[i] = Y[i]; this.airS[i] = b.s0 + 9; continue; }
          const sl = b.A / d, a = -G * ROLL * sl / (1 + sl * sl) * DT / d, sp = hyp(VX[i], VZ[i]), k = 1 - (0.27 + 0.016 * sp) * DT; VX[i] = (VX[i] + dx * a) * k; VZ[i] = (VZ[i] + dz * a) * k; X[i] += VX[i] * DT; Z[i] += VZ[i] * DT; dx = X[i] - b.x; dz = Z[i] - b.z; d = Math.sqrt(dx * dx + dz * dz); if (d > b.R - r) { const nx = dx / d, nz = dz / d, vn = VX[i] * nx + VZ[i] * nz; X[i] = b.x + nx * (b.R - r); Z[i] = b.z + nz * (b.R - r); if (vn > 0) { VX[i] -= 1.3 * vn * nx; VZ[i] -= 1.3 * vn * nz; } d = b.R - r; }
          Y[i] = this.surf(b, d) + r; this.airS[i] = b.s0 + 8 * (1 - (d - b.hole) / (b.R - b.hole)); this.airAt[i] = t; for (const j of order) { if (j <= i || mode[j] !== 2 || this.bowlOf[j] !== this.bowlOf[i]) continue; const ex = X[j] - X[i], ez = Z[j] - Z[i], e2 = ex * ex + ez * ez; if (e2 >= 4 * r * r || e2 === 0) continue; const e = Math.sqrt(e2), nx = ex / e, nz = ez / e, pen = (2 * r - e) * 0.4; X[i] -= nx * pen; Z[i] -= nz * pen; X[j] += nx * pen; Z[j] += nz * pen; const vn = (VX[j] - VX[i]) * nx + (VZ[j] - VZ[i]) * nz; if (vn < 0) { const J = -0.8 * vn; VX[i] -= nx * J; VZ[i] -= nz * J; VX[j] += nx * J; VZ[j] += nz * J; } } continue;
        }
        if (mode[i]) { // полёт
          VY[i] -= G * DT; X[i] += VX[i] * DT; Y[i] += VY[i] * DT; Z[i] += VZ[i] * DT; if (t - this.airAt[i] < 0.06) continue; const g = this.under(X[i], Y[i], Z[i], r); if (g) { const p = g.p.N, d = VX[i] * p[0] + VY[i] * p[1] + VZ[i] * p[2]; if (d < 0 && g.h > -0.7) this.land(i, g); else if (d > 0) { VX[i] -= 1.5 * d * p[0]; VY[i] -= 1.5 * d * p[1]; VZ[i] -= 1.5 * d * p[2]; } }
          if (mode[i]) for (const b of this.track.bowls) { const dx = X[i] - b.x, dz = Z[i] - b.z, d2 = dx * dx + dz * dz; if (d2 > b.R * b.R || Y[i] > b.y + 1.5 || Y[i] < b.y - b.deep - 1) continue; const d = Math.sqrt(d2); if (d > b.hole && Y[i] - r <= this.surf(b, d)) { mode[i] = 2; this.bowlOf[i] = b.id; VY[i] = 0; } }
          // упал глубже двух витков — пропал. Лишние выбывают, остальных возвращают туда, откуда упали
          if (mode[i] === 1 && (Y[i] < this.low || Y[i] < this.airY[i] - 36 || t - this.airAt[i] > 6)) { if (this.spare > 0 && !this.done) this.kill(i, 'fall'); else { mode[i] = 3; this.away[i] = t + 1.1; } } continue;
        }
        const k = clamp(Math.floor(s[i] / DS), 0, N - 1), p = c[k]; if (p.hole) { this.lift(i); continue; }
        const sd = vs[i] / Math.max(0.35, 1 - u[i] * p.kb), prof = p.k * u[i] * u[i], on = h[i] <= prof + 0.02, f = on ? ROLL : 1;
        let as = p.gs * f + sd * (p.kb * vu[i] + p.kn * vh[i]), au = p.gu * f - sd * p.kb * vs[i], an = p.gn - sd * p.kn * vs[i]; if (on && p.k) au -= 2 * p.k * u[i] * Math.max(0, -an) * ROLL;
        if (p.boost && on && vs[i] < 33) as += 70; const nx = order[q + 1], tow = nx !== undefined && !mode[nx] && s[nx] - s[i] < 9 && s[nx] - s[i] > r, sp = hyp(vs[i], vu[i]), drag = 0.0175 * sp * (tow ? 0.42 : 1) + (on ? 0.03 : 0); as -= vs[i] * drag; au -= vu[i] * (drag + (on ? 0.12 : 0));
        vs[i] += as * DT; vu[i] += au * DT; vh[i] += an * DT; s[i] += sd * DT; u[i] += vu[i] * DT; h[i] += vh[i] * DT; if (h[i] < prof) { h[i] = prof; if (vh[i] < 0) vh[i] = vh[i] < -2.2 ? -vh[i] * 0.34 : 0; }
        const w = p.w - r * 0.9; if (u[i] > w) { if (p.Rr && h[i] < p.Rr) { u[i] = w; if (vu[i] > 0) { if (vu[i] > 7) { this.events.push({ t, type: 'hit', p: vu[i], at: this.at(i) }); vh[i] += vu[i] * 0.22; } vu[i] *= -0.42; } } else if (u[i] > p.w) { this.lift(i); continue; } } else if (u[i] < -w) { if (p.L && h[i] < p.L) { u[i] = -w; if (vu[i] < 0) { if (vu[i] < -7) { this.events.push({ t, type: 'hit', p: -vu[i], at: this.at(i) }); vh[i] -= vu[i] * 0.22; } vu[i] *= -0.42; } } else if (u[i] < -p.w) { this.lift(i); continue; } }
        if (h[i] > prof + 1.7) { this.lift(i); continue; } if (s[i] < this.back) { s[i] = this.back; if (vs[i] < 0) vs[i] = 0; } if (t < this.gate && s[i] > this.gateS - r) { s[i] = this.gateS - r; if (vs[i] > 0) vs[i] = 0; } if (s[i] > this.L - 2) { s[i] = this.L - 2; vs[i] = 0; }
      }
      for (const i of order) prog[i] = mode[i] ? this.airS[i] : s[i];
      for (let q = 1; q < order.length; q++) { const i = order[q], y = prog[i]; let j = q - 1; while (j >= 0 && prog[order[j]] > y) { order[j + 1] = order[j]; j--; } order[j + 1] = i; }
      const D = 2 * r; for (let q = 0; q < order.length; q++) { const i = order[q]; if (mode[i]) continue; for (let p = q + 1; p < order.length; p++) { const j = order[p]; if (mode[j]) continue; const ds = s[j] - s[i]; if (ds > D) break; const du = u[j] - u[i], dh = h[j] - h[i], d2 = ds * ds + du * du + dh * dh; if (d2 >= D * D || d2 === 0) continue; const d = Math.sqrt(d2), a = ds / d, b = du / d, e = dh / d, pen = (D - d) * 0.35; s[i] -= a * pen; u[i] -= b * pen; h[i] = Math.max(0, h[i] - e * pen); s[j] += a * pen; u[j] += b * pen; h[j] = Math.max(0, h[j] + e * pen); const vn = (vs[j] - vs[i]) * a + (vu[j] - vu[i]) * b + (vh[j] - vh[i]) * e; if (vn >= 0) continue; const J = -(1 + (vn < -2 ? 0.55 : 0)) * vn / 2; vs[i] -= a * J; vu[i] -= b * J; vh[i] -= e * J; vs[j] += a * J; vu[j] += b * J; vh[j] += e * J; if (vn < -9) this.events.push({ t, type: 'clack', p: -vn, at: this.at(i) }); } }
      for (const i of order) {
        if (mode[i]) continue; const m = this.modOf[clamp(Math.floor(s[i] / DS), 0, N - 1)]; if (m < 0) continue; const b = mods[m];
        for (const q of b.segs) if (!q.gone && h[i] < q.H && s[i] > Math.min(q.y1, q.y2) - 2.5 && s[i] < Math.max(q.y1, q.y2) + 2.5) this.touch(i, q, q.x1, q.y1, q.x2, q.y2, null);
        for (const g of b.groups) { if (g.low > h[i] + r * 1.6) continue; const dx = u[i] - g.x, dy = s[i] - g.y, R = g.R + r; if (dx * dx + dy * dy > R * R) continue; const C = g.C ??= cos(g.a), S = g.S ??= sin(g.a); for (const q of g.segs) if (h[i] < q.H + 0.6) this.touch(i, q, g.x + q.x1 * C - q.y1 * S, g.y + q.x1 * S + q.y1 * C, g.x + q.x2 * C - q.y2 * S, g.y + q.x2 * S + q.y2 * C, g); }
        for (const z of b.zones) if (u[i] >= z.x0 && u[i] <= z.x1 && s[i] >= z.y0 && s[i] <= z.y1) zones.push(z, i);
      }
      for (let q = 0; q < zones.length; q += 2) if (!mode[zones[q + 1]]) zones[q].f(zones[q + 1], t, this);
      // пушку взводит первый, кто проехал мимо, а летят следующие: лидер сам помогает себя догнать
      const head = order.length ? prog[order[order.length - 1]] : 0; for (const g of this.guns) if (!g.on) { if (head > g.y + 3) { g.on = true; g.rest = t + 0.3; this.log('charge', g.x, g.y, 0); } } else if (t > g.rest) for (const i of order) { if (mode[i] || h[i] > 0.5) continue; const dx = u[i] - g.x, dy = s[i] - g.y; if (dx * dx + dy * dy > 2.6) continue; const a = g.arcs[Math.floor(this.R() * g.arcs.length)], k = 1 + (this.R() - 0.5) * 0.09; this.lift(i); this.VX[i] = a.v[0] * k; this.VY[i] = a.v[1]; this.VZ[i] = a.v[2] * k; g.hot = t; g.rest = t + 1.4 + this.R() * 2.2; this.log('shot', g.x, g.y, i); break; }
      for (const b of mods) if (b.awake) for (const g of b.groups) if (g.na !== undefined) { g.x = g.nx; g.y = g.ny; if (g.na !== g.a) g.C = g.S = undefined; g.a = g.na; }
      if (this.steps % 4 === 0) this.rule(t);
    }
    // трасса догорает и осыпается за последними; отстал безнадёжно — упал вместе с ней
    rule(t) {
      const { order, prog, n } = this, dt = DT * 4, first = order[order.length - 1], lead = prog[first] ?? 0, last = prog[order[0]] ?? 0, p = clamp((lead - this.gateS) / (this.goal - this.gateS), 0, 1), plan = this.plan = n * exp(ln(this.keep / n) * clamp((p - 0.12) / 0.76, 0, 1)), lost = lead - last > 170;
      const hungry = this.alive > (lost ? this.keep + 1 : Math.max(this.keep, Math.ceil(plan))), want = this.done ? 0 : hungry ? clamp((last - this.front) * 0.8 + 4, 4, 46) : clamp((last - 9 - this.front) * 1.2, 0, 46); if (t > this.gate + 3) { this.fv += (want - this.fv) * 2 * dt; this.front += this.fv * dt; }
      for (const i of order) { if (prog[i] >= this.front || this.state[i] || this.mode[i]) continue; if ((this.alive > Math.max(this.keep, Math.ceil(plan)) || this.alive > this.keep + 1 && lead - prog[i] > 170) && !this.done) this.kill(i, 'burn'); else { this.front = prog[i]; this.fv = 0; break; } }
      for (const i of order) { if (prog[i] > this.best[i] + 1 || prog[i] < this.best[i] - 12) { this.best[i] = prog[i]; this.bestAt[i] = t; } else if (t - this.bestAt[i] > 6 && !this.state[i] && !this.mode[i]) { this.vs[i] += 4 + this.R() * 8; this.vu[i] += (this.R() - 0.5) * 16; this.vh[i] += 5; this.bestAt[i] = t - 4.5; this.shakes++; const m = this.modOf[Math.floor(this.s[i] / DS)]; const k = m < 0 ? this.track.mods[this.c[Math.floor(this.s[i] / DS)].m - 1] || '?' : this.mods[m].kind; (this.jams ||= {})[k] = (this.jams[k] || 0) + 1; } if (prog[i] > this.goal && this.cross[i] < 0) this.cross[i] = t; if (prog[i] > this.goal && this.winner < 0 && !this.state[i]) { this.winner = i; this.done = t; this.log('finish', this.u[i], this.goal, i); } }
      if (order.some(i => this.state[i])) { const live = order.filter(i => !this.state[i]); order.length = 0; order.push(...live); }
    }
  }

  // ---------- отбор ----------
  const STORY = { comeback: 'камбэк', duel: 'плечо в плечо', crash: 'лидер рухнул перед финишем', flight: 'перелёт через полкарты' };
  function measure(world, max = 220) {
    const Y = []; while (!world.done && world.t < max) { for (let k = 0; k < 24; k++) world.step(); const y = new Float32Array(world.n); for (let i = 0; i < world.n; i++) y[i] = world.state[i] ? -1 : world.prog[i]; Y.push(y); }
    const win = world.winner, N = Y.length, rank = (y, i) => { let c = 1; for (let j = 0; j < y.length; j++) if (y[j] > y[i]) c++; return c; }; let lead = -1, cand = -1, since = 0, swaps = 0, reign = 0, longest = 0, crowd = 0; const leads = [];
    for (let k = 0; k < N; k++) { let b = 0; for (let i = 1; i < world.n; i++) if (Y[k][i] > Y[k][b]) b = i; if (b !== cand) { cand = b; since = k; } if (cand !== lead && k - since >= 4) { lead = cand; swaps++; reign = since; } leads.push(lead); { let near = 0; for (let i = 0; i < world.n; i++) if (i !== b && Y[k][i] > Y[k][b] - 15) near++; crowd += Math.min(near, 4) / 4; } longest = Math.max(longest, (k - reign) / 10); }
    const part = (a, b) => Y.slice(Math.floor(N * a), Math.floor(N * b)), worst = win < 0 ? 1 : Math.max(1, ...part(0.45, 0.85).map(y => rank(y, win))), at = Y[Math.floor(N * 0.86)] || Y[N - 1], late = win < 0 ? 1 : rank(at, win), fin = [...Y[N - 1]].sort((p, q) => q - p), ex = leads[Math.floor(N * 0.86)], big = world.flights.filter(f => f.gain > 45 && f.t1 < (world.done || 1e9));
    return { seed: world.seed, time: world.done, winner: win, swaps, longest, worst, late, alive: at.filter(v => v >= 0).length, gap: fin[0] - (fin[1] ?? 0), crash: ex >= 0 && ex !== win ? rank(Y[N - 1], ex) : 1, shakes: world.shakes, crowd: crowd / N, rivals: Y[N - 1].filter(v => v > world.final - 12).length - 1, flights: big.length, heroic: big.filter(f => f.i === win || leads[Math.min(N - 1, Math.floor(f.t1 * 10) + 6)] === f.i).length, len: Math.round(world.goal), mods: world.track.mods.length, n: world.n };
  }
  function grade(m, story) {
    if (m.winner < 0) return -99; const long = m.time < 70 ? (m.time - 70) / 8 : m.time > 150 ? (150 - m.time) / 10 : 0, base = Math.min(m.swaps, 24) / 6 - Math.max(0, m.longest - 11) / 3 - m.shakes * 0.15 + long + Math.min(m.flights, 8) * 0.25 - Math.max(0, m.gap - 25) / 25 + m.crowd * 5 + Math.min(m.rivals, 5) * 1.3
    return base + (story === 'comeback' ? Math.min(1, (m.worst - 1) / Math.max(2, m.n * 0.35)) * 4 + (m.late > 1 ? 1.2 : 0) : story === 'duel' ? 4 * Math.max(0, 1 - m.gap / 12) : story === 'crash' ? (m.crash > 1 ? 3 + Math.min(1, (m.crash - 1) / 3) : 0) : Math.min(4, m.heroic * 1.6));
  }
  function pick(n, seed, tries = 8, opt = {}) { const R = rng(seed), names = Object.keys(STORY), story = opt.story || names[Math.floor(R() * names.length)]; let best = null; const all = []; for (let k = 0; k < tries && !(best && opt.stop?.()); k++) { const m = measure(new World({ seed: Math.floor(R() * 4294967295), n })); m.score = grade(m, story); all.push(m); if (!best || m.score > best.score) best = m; } return { ...best, story, all }; }
  function cast(m, winner, films, seed) { const R = rng(seed), rest = films.filter(f => f !== winner); for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; } return Array.from({ length: m.n }, (_, i) => (i === m.winner ? winner : rest.pop())); }
  function record(seed, n, opt = {}) {
    const w = new World({ seed, n, kinds: opt.kinds }), gs = w.mods.flatMap(b => b.groups), pads = w.mods.flatMap(b => b.pads || []), fans = w.mods.flatMap(b => b.fans || []), cap = 60 * 240, P = new Float32Array(cap * n * 3), S = new Float32Array(cap * n), M = new Uint8Array(cap * n), Q = new Float32Array(cap * gs.length * 4), A = new Float32Array(cap * (pads.length + fans.length + 3)), m = pads.length + fans.length + 3; let f = 0, tail = 0;
    for (; f < cap && tail < 60 * 11; f++) { for (let i = 0; i < n; i++) { const p = w.at(i); P.set(p, (f * n + i) * 3); S[f * n + i] = w.prog[i]; M[f * n + i] = w.state[i] ? 9 : w.mode[i]; } gs.forEach((g, i) => Q.set([g.x, g.y, g.a, g.swing || 0], (f * gs.length + i) * 4)); pads.forEach((p, i) => { A[f * m + i] = p.tramp ? Math.max(0, 1 - (w.t - p.hot) * 5) : p.up; }); fans.forEach((p, i) => { A[f * m + pads.length + i] = p.on; }); A.set([w.front, w.alive, w.order[w.order.length - 1] ?? 0], f * m + m - 3); if (w.done) tail++; else if (w.t > 235) break; for (let k = 0; k < 4; k++) w.step(); }
    return { seed, n, frames: f, P: P.slice(0, f * n * 3), S: S.slice(0, f * n), M: M.slice(0, f * n), Q: Q.slice(0, f * gs.length * 4), A: A.slice(0, f * m), m, events: w.events.filter(e => (e.type !== 'clack' || e.p > 12) && (e.type !== 'hit' || e.p > 9) && (e.type !== 'land' || e.p > 9) && e.type !== 'pop'), flights: w.flights, winner: w.winner, time: w.done, cross: w.cross };
  }
  const api = { World, record, PLATE, ROAD, STORY, measure, grade, pick, cast, rng, DT, DS, G };
  if (typeof module !== 'undefined') module.exports = api; else root.Race = api;
})(globalThis);

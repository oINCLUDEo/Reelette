'use strict';
// Выход: что происходит на сцене у всех, когда выпал фильм человека. Грузится по требованию (mode('exits') в room.js), стили — modes/exits.css.
// Два холста: за постером и перед ним. Поэтому конфетти вылетает из-за него, лепестки его облетают, а снег ложится на верхний край.
// Всё меряется высотой постера (h): в редакторе оформления идёт та же сцена, только маленькая.
//   playExit(kind, rect, color, { el, host, fly })  rect — место постера в окне; color — цвет ника из профиля, пусто — свет темы;
//        el — сам постер: его рвут помехи и стряхивает снег; host — окошко редактора вместо всей сцены; fly — постер ещё летит на место, дать ему долететь
//   stopExit()                                      убрать сразу
//   exitStill(kind, host, rect, color, img)         один кадр: образец в редакторе
(() => {
  const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  let rnd = Math.random;
  const R = (a, b) => a + (b - a) * rnd(), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));

  // ---------- цвета ----------
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const tint = (c, to, k) => `rgb(${rgb(c).map((v, i) => Math.round(mix(v, rgb(to)[i], k)))})`;
  const alpha = (c, a) => `rgba(${rgb(c)},${a.toFixed(3)})`;
  const colorsOf = c => ((c || '').startsWith('grad:') ? GRADS[c.slice(5)]?.[0] : c || getComputedStyle(document.documentElement).getPropertyValue('--lamp')).match(/#[0-9a-f]{6}/gi) || ['#FFFFFF'];

  // повёрнутый и сплюснутый рисунок с серединой в (x, y)
  function place(c, S, x, y, a, sx = 1, sy = 1) {
    const cs = Math.cos(a) * S.d, sn = Math.sin(a) * S.d;
    c.setTransform(cs * sx, sn * sx, -sn * sy, cs * sy, x * S.d, y * S.d);
  }
  const flat = (c, S) => c.setTransform(S.d, 0, 0, S.d, 0, 0);
  const glow = (c, x, y, r, col, a) => { const g = c.createRadialGradient(x, y, 0, x, y, r); for (const [p, m] of [[0, 1], [0.2, 0.68], [0.45, 0.27], [0.7, 0.07], [1, 0]]) g.addColorStop(p, alpha(col, a * m)); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); };
  const onPoster = (c, r) => { c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, r.w * 0.045); c.clip(); };
  // пол у подножия: z от −1 (за постером) до 1 (перед ним)
  const floor = (r, z) => r.y + r.h * (1.015 + 0.045 * z);

  // ---------- сцены: dur — сколько длится, still — самый выразительный миг для образца; step двигает, draw рисует на заднем B и переднем F ----------
  const KINDS = {
    // залп из-за постера, бумажки планируют и ложатся на пол вокруг него
    confetti: S => {
      const { r } = S, h = r.h, cols = S.cols.flatMap(c => [[c, tint(c, '#000000', 0.35)], [tint(c, '#FFFFFF', 0.45), c]]).concat([['#FFFFFF', tint(S.cols[0], '#FFFFFF', 0.6)]]);
      const ps = many(240, i => { const side = i % 2 ? 1 : -1; return { t0: R(0, 0.2), z: R(-1, 1), x: r.x + r.w * (0.5 + side * R(0, 0.35)), y: r.y + h * R(0.25, 0.7), vx: side * R(0.1, 2.3) * h, vy: -R(0.9, 2.7) * h, a: R(0, TAU), va: R(-5, 5), f: R(0, TAU), vf: R(6, 13), w: R(0.012, 0.021) * h, l: R(0.02, 0.034) * h, c: cols[i % cols.length], sw: R(0, TAU) }; });
      return {
        dur: 3.8, still: 0.85, kick: 0,
        step(dt, t) {
          for (const p of ps) {
            if (t < p.t0 || p.down) continue;
            const k = Math.exp(-2 * dt);
            p.vx *= k; p.vy = p.vy * k + 2.1 * h * dt;
            p.x += (p.vx + Math.sin(t * 4 + p.sw) * 0.09 * h) * dt; p.y += p.vy * dt; p.a += p.va * dt; p.f += p.vf * dt;
            if (p.vy > 0) p.front = p.z > 0; // из-за постера вылетели все, перед ним падает половина
            if (p.vy > 0 && p.y >= floor(r, p.z)) { p.y = floor(r, p.z); p.down = true; }
          }
        },
        draw(B, F, t) {
          for (const p of ps) {
            if (t < p.t0) continue;
            const c = p.front ? F : B, q = Math.cos(p.f), s = 0.85 + p.z * 0.2;
            place(c, S, p.x, p.y, p.down ? p.a * 0.2 : p.a, s, p.down ? s * 0.32 : s * (Math.abs(q) * 0.9 + 0.1));
            c.fillStyle = p.c[q > 0 || p.down ? 0 : 1]; c.fillRect(-p.w / 2, -p.l / 2, p.w, p.l);
          }
        },
      };
    },
    // лепестки закручиваются вокруг постера и оседают кольцом у подножия
    petals: S => {
      const { r } = S, h = r.h, sprites = S.cols.flatMap(c => [tint(c, '#FFFFFF', 0.25), tint(c, '#FFFFFF', 0.6), c]).map((c, i) => {
        const k = document.createElement('canvas'), g = k.getContext('2d'), G = g.createLinearGradient(0, 60, 0, 6); k.width = k.height = 64;
        G.addColorStop(0, tint(S.cols[Math.floor(i / 3)], '#000000', 0.12)); G.addColorStop(0.75, c); g.fillStyle = G;
        g.beginPath(); g.moveTo(32, 61); g.bezierCurveTo(2, 44, 8, 12, 25, 5); g.quadraticCurveTo(30, 9, 32, 15); g.quadraticCurveTo(34, 9, 39, 5); g.bezierCurveTo(56, 12, 62, 44, 32, 61); g.fill();
        return k;
      });
      const ps = many(130, i => ({ t0: R(0, 1.1), th: R(0, TAU), w: R(2.2, 3.4), R: r.w * R(0.62, 1.15), y0: R(-0.12, 0.35), T: R(1.9, 2.7), a: R(0, TAU), va: R(-2.5, 2.5), f: R(0, TAU), vf: R(2, 5), s: R(0.045, 0.08) * h / 64, k: sprites[i % sprites.length] }));
      return {
        dur: 4.2, still: 1.55,
        step() {},
        draw(B, F, t) {
          for (const p of ps) {
            const u = clamp((t - p.t0) / p.T); if (t < p.t0) continue;
            const th = p.th + p.w * p.T * (u - u * u * 0.35), out = smooth(0, 0.3, u), dz = Math.sin(th), x = r.x + r.w / 2 + Math.cos(th) * p.R * out;
            const y = mix(r.y + h * p.y0, floor(r, dz * 1.3), u ** 1.7), down = u >= 1, q = Math.cos(p.f + p.vf * p.T * u), s = p.s * (1 + dz * 0.3) * mix(0.3, 1, out);
            const c = dz > 0 ? F : B;
            c.globalAlpha = dz > 0 ? 1 : 0.8;
            place(c, S, x, y, p.a + p.va * p.T * u, s, s * (down ? 0.4 : Math.abs(q) * 0.75 + 0.25)); c.drawImage(p.k, -32, -32);
          }
          B.globalAlpha = F.globalAlpha = 1;
        },
      };
    },
    // два фонтана у подножия; свет от них дрожит на краях постера, искры отскакивают от пола
    sparks: S => {
      const { r } = S, h = r.h, ps = [], xs = [Math.max(h * 0.04, r.x - r.w * 0.2), Math.min(S.W - h * 0.04, r.x + r.w * 1.2)], y0 = floor(r, 0.6);
      const power = t => smooth(0, 0.18, t) * (1 - smooth(1.9, 2.6, t));
      let owe = 0, sway = 0;
      return {
        dur: 3.4, still: 1.1,
        step(dt, t) {
          owe += dt * 280 * power(t); sway = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
          for (; owe > 1; owe--) { if (ps.length > 290) continue; const i = rnd() < 0.5 ? 0 : 1, a = R(-0.17, 0.17) * rnd() ** 0.5 + (i ? -0.04 : 0.04), v = R(1.5, 3.6) * h * (0.4 + 0.6 * power(t)); ps.push({ x: xs[i], y: y0, vx: Math.sin(a) * v, vy: -Math.cos(a) * v, age: 0, life: R(0.75, 1.35), c: S.cols[Math.floor(rnd() * S.cols.length)], w: R(0.002, 0.0045) * h }); }
          for (let i = ps.length; i--;) {
            const p = ps[i]; p.age += dt; if (p.age > p.life) { ps.splice(i, 1); continue; }
            const k = Math.exp(-1.1 * dt); p.vx *= k; p.vy = p.vy * k + 3 * h * dt; p.x += p.vx * dt; p.y += p.vy * dt;
            if (p.vy > 0 && p.y > y0) { p.y = y0; p.vy *= -0.3; p.vx = p.vx * 0.6 + R(-0.25, 0.25) * h; }
          }
        },
        draw(B, F, t) {
          const pw = power(t) * sway, c0 = S.cols[0], c1 = S.cols.at(-1); flat(B, S); flat(F, S);
          B.globalCompositeOperation = F.globalCompositeOperation = 'lighter';
          xs.forEach((x, i) => { glow(B, x, y0, h * 0.55, i ? c1 : c0, 0.5 * pw); glow(F, x, y0, h * 0.09, '#FFFFFF', 0.9 * pw); });
          F.save(); onPoster(F, r); xs.forEach((x, i) => glow(F, x, y0 - h * 0.25, h * 0.6, i ? c1 : c0, 0.55 * pw)); F.restore(); // отсвет на постере
          F.lineCap = 'round';
          for (const p of ps) {
            const u = p.age / p.life, hot = 1 - smooth(0, 0.45, u);
            F.strokeStyle = tint(p.c, '#FFFFFF', 0.25 + 0.75 * hot); F.globalAlpha = 1 - smooth(0.6, 1, u); F.lineWidth = Math.max(1, p.w * (1.2 - 0.6 * u));
            F.beginPath(); F.moveTo(p.x, p.y); F.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); F.stroke();
          }
          F.globalAlpha = 1; B.globalCompositeOperation = F.globalCompositeOperation = 'source-over';
        },
      };
    },
    // постер в темноте, четыре луча ищут его по сцене, находят и сходятся
    lights: S => {
      const { r, W } = S, h = r.h, cx = r.x + r.w / 2, cy = r.y + h / 2, found = 1.75, cols = many(4, i => (i % 2 && S.cols.length > 1 ? S.cols[1] : S.cols[0]));
      const bs = many(4, i => ({ x: cx + (i - 1.5) * Math.min(W * 0.3, h * 0.62), p: R(0, TAU), w: R(2.3, 3.1) * (i % 2 ? 1 : -1), q: R(0, TAU), v: R(1.7, 2.4), to: [(i % 2 ? 0.16 : -0.16) * r.w, (i < 2 ? -0.18 : 0.18) * h], c: cols[i] }));
      // конус света: по краям и к концу сходит на нет
      const cone = c => { const k = document.createElement('canvas'), g = k.getContext('2d'), im = g.createImageData(96, 256), m = rgb(tint2(c)); k.width = 96; k.height = 256; for (let y = 0; y < 256; y++) for (let x = 0; x < 96; x++) { const v = y / 255, e = (x - 47.5) / (48 * mix(0.05, 1, v)); im.data.set([...m, 255 * Math.exp(-e * e * 4) * mix(1, 0.3, v) * (1 - smooth(0.8, 1, v))], (y * 96 + x) * 4); } g.putImageData(im, 0, 0); return k; };
      for (const b of bs) b.k = cone(b.c);
      const at = (b, t) => { const k = smooth(found - 0.55, found, t); return [mix(cx + Math.sin(b.p + b.w * t) * Math.min(W * 0.44, h * 0.95), cx + b.to[0], k), mix(cy + (0.12 + Math.sin(b.q + b.v * t) * 0.26) * h, cy + b.to[1], k), h * mix(0.17, 0.5, smooth(found - 0.3, found + 0.12, t))]; };
      return {
        dur: 3.7, still: 1.28, kick: found,
        step() {},
        draw(B, F, t) {
          const on = smooth(0, 0.25, t) * (1 - smooth(2.7, 3.6, t)), hit = t > found ? Math.exp(-5 * (t - found)) : 0, dark = smooth(0, 0.3, t) * (1 - smooth(found, found + 0.35, t));
          flat(B, S); flat(F, S); B.globalCompositeOperation = 'lighter';
          for (const b of bs) {
            const [x, y, q] = at(b, t), top = r.y - h * 0.4, dx = x - b.x, dy = y - top;
            B.globalAlpha = on * (0.62 + 0.38 * hit); place(B, S, b.x, top, Math.atan2(-dx, dy), q * 1.5 / 48, Math.hypot(dx, dy) * 1.1 / 256); B.drawImage(b.k, -48, 0); B.globalAlpha = 1; flat(B, S);
            glow(B, x, y, q * 1.6, tint2(b.c), on * (0.6 + 0.3 * hit));
          }
          B.globalCompositeOperation = 'source-over';
          // лучи встретились — от постера на пол ложится свет
          if (t > found) { B.save(); B.translate(cx, floor(r, 0.6)); B.scale(1, 0.13); glow(B, 0, 0, h * 0.85, tint2(cols[0]), 0.75 * on); B.restore(); }
          F.save(); onPoster(F, r);
          F.fillStyle = `rgba(0,0,0,${0.86 * dark})`; F.fillRect(r.x, r.y, r.w, h);
          F.globalCompositeOperation = 'destination-out'; for (const b of bs) { const [x, y, q] = at(b, t); glow(F, x, y, q * 1.15, '#000000', 1); glow(F, x, y, q * 0.9, '#000000', 1); }
          F.globalCompositeOperation = 'source-over'; F.fillStyle = `rgba(255,255,255,${0.2 * hit})`; F.fillRect(r.x, r.y, r.w, h);
          F.restore();
        },
      };
    },
    // картинку рвёт на полосы, цвета разъезжаются, потом всё собирается обратно
    glitch: S => {
      const { r } = S, h = r.h, w = r.w, end = 2.1;
      const chan = S.img ? ['#FF0000', '#00FF00', '#0000FF'].map(c => { const k = document.createElement('canvas'), g = k.getContext('2d'); k.width = Math.ceil(w * S.d); k.height = Math.ceil(h * S.d); cover(g, S.img, k.width, k.height); g.globalCompositeOperation = 'multiply'; g.fillStyle = c; g.fillRect(0, 0, k.width, k.height); return k; }) : [];
      const wave = (t, a, b) => Math.sin(Math.PI * clamp((t - a) / (b - a))), force = t => Math.max(wave(t, -0.1, 0.4), 0.9 * wave(t, 0.55, 1.15), 0.55 * wave(t, 1.35, 1.75), 0.1 * (1 - smooth(1.7, end, t)));
      let cut = [], bits = [], next = 0;
      return {
        dur: end, still: 0.13, kick: end - 0.05, hides: true,
        step(dt, t) {
          if (t < next) return;
          next = t + 0.08; // новый рисунок разрыва 12 раз в секунду: рвано, но без мигания светом
          cut = []; for (let y = 0; y < 1;) { const s = Math.min(1 - y, R(0.02, 0.17)); cut.push([y, s, R(-1, 1) ** 3, R(0.3, 1)]); y += s; }
          bits = many(16, i => ({ x: R(-0.55, 1.35), y: R(-0.03, 1), w: R(0.05, 0.34), h: R(0.004, 0.022), c: S.cols[i % S.cols.length], img: i % 3 === 0, b: rnd() < 0.5 }));
        },
        draw(B, F, t) {
          const A = force(t); flat(B, S); flat(F, S);
          for (const p of bits) { // клочья по сторонам
            if (A < 0.25) break;
            const c = p.b ? B : F, x = r.x + p.x * w * (0.6 + 0.4 * A), y = r.y + p.y * h;
            if (p.img && chan[1]) c.drawImage(chan[p.b ? 0 : 2], 0, p.y * chan[1].height * 0.95, chan[1].width * p.w, Math.max(1, p.h * 2.4 * chan[1].height), x, y, w * p.w, h * p.h * 2.4); else { c.fillStyle = p.c; c.fillRect(x, y, w * p.w, h * p.h); }
          }
          F.save(); if (A < 0.13) onPoster(F, r); // собралось — углы снова скруглены
          F.fillStyle = '#000';
          for (const [y, s, dx, k] of cut) {
            const X = r.x + dx * w * 0.62 * A, Y = r.y + y * h, split = w * 0.035 * k * A;
            if (!chan.length) { F.fillStyle = tint(S.cols[0], '#000000', 0.5 + 0.4 * k); F.fillRect(X, Y, w, s * h + 0.5); continue; }
            F.fillRect(X, Y, w, s * h + 0.5); F.globalCompositeOperation = 'lighter';
            chan.forEach((im, i) => F.drawImage(im, 0, y * im.height, im.width, s * im.height, X + (i - 1) * split, Y, w, s * h + 0.5));
            F.globalCompositeOperation = 'source-over';
          }
          F.restore();
        },
      };
    },
    // снег ложится шапкой на верхний край, постер его стряхивает
    snow: S => {
      const { r, W } = S, h = r.h, w = r.w, N = 48, cap = new Float32Array(N), shake = 3.15, wide = Math.min(W / 2, h * 1.5), cx = r.x + w / 2, X = i => r.x + (i + 0.5) / N * w, top = i => cap[i] * Math.sqrt(1 - (1 - clamp((Math.min(i, N - 1 - i) + 0.4) / 5)) ** 2);
      const ps = many(300, i => { const own = i < 110; return { t0: own ? R(0, 2.3) : R(0, 2.6), own, z: own ? 0 : R(-1, 1), x: own ? r.x + w * R(-0.02, 1.02) : cx + R(-wide, wide), y: Math.max(-h * 0.05, r.y - h * 0.42), v: R(0.45, 1) * h, sw: R(0, TAU), s: R(0.003, 0.0075) * h }; });
      let lumps = null;
      return {
        dur: 4.3, still: 2.9, kick: shake, shakes: true,
        step(dt, t) {
          for (const p of ps) {
            if (t < p.t0 || p.down) continue;
            p.y += p.v * (1 + p.z * 0.35) * dt; p.x += Math.sin(t * 1.7 + p.sw) * 0.035 * h * dt;
            const i = Math.floor((p.x - r.x) / w * N);
            if (p.own && !lumps && i >= 0 && i < N && p.y >= r.y - cap[i]) { p.down = p.gone = true; for (let j = 0; j < N; j++) cap[j] += 0.0047 * h * Math.exp(-(((j - i) / 3.4) ** 2)); }
            else if (p.y >= floor(r, p.z)) { p.y = floor(r, p.z); p.down = true; }
          }
          if (t > shake && !lumps) lumps = many(190, n => { const i = n % N, u = rnd(); return { x: X(i) + R(-0.5, 0.5) / N * w, y: r.y - top(i) * R(0, 0.9), s: h * mix(0.003, 0.012, u ** 3), vx: ((i / N - 0.5) * 0.7 + R(-0.22, 0.22)) * h, vy: -R(0, 0.75) * h, z: R(0.1, 1) }; });
          for (const p of lumps || []) if (!p.down) { p.vy += 2.6 * h * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.y > floor(r, p.z)) { p.y = floor(r, p.z); p.down = true; } }
        },
        draw(B, F, t) {
          flat(B, S); flat(F, S); B.fillStyle = 'rgba(214,228,244,.75)'; F.fillStyle = '#FFFFFF';
          for (const p of ps) { if (t < p.t0 || p.gone) continue; const c = p.z > 0 || p.own ? F : B, s = p.s * (1 + p.z * 0.45); c.beginPath(); c.ellipse(p.x, p.y, s, p.down ? s * 0.45 : s, 0, 0, TAU); c.fill(); }
          if (lumps) { for (const p of lumps) { F.beginPath(); F.ellipse(p.x, p.y, p.down ? p.s * 1.25 : p.s, p.down ? p.s * 0.4 : p.s, 0, 0, TAU); F.fill(); } return; }
          const hi = Math.max(...cap); if (hi < 1) return;
          const g = F.createLinearGradient(0, r.y - hi, 0, r.y + h * 0.018); g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.55, '#F4F9FE'); g.addColorStop(1, '#BCD2E6'); F.fillStyle = g;
          // сверху — сугроб, снизу — неровная кромка, чуть свисающая на картинку
          F.beginPath(); F.moveTo(r.x - w * 0.004, r.y + h * 0.006); for (let i = 0; i < N; i++) F.lineTo(X(i), r.y - top(i)); F.lineTo(r.x + w * 1.004, r.y + h * 0.006);
          for (let i = N; i--;) F.lineTo(X(i), r.y + Math.min(h * 0.02, cap[i] * 0.3) * (0.75 + 0.45 * Math.sin(i * 0.9) + 0.3 * Math.sin(i * 0.37))); F.closePath(); F.fill();
        },
      };
    },
  };
  const tint2 = c => { const m = rgb(c); return '#' + m.map(v => Math.round(mix(v, 255, 0.35)).toString(16).padStart(2, '0')).join(''); }; // свет прожектора чуть белее ника
  function cover(g, img, W, H) { const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.max(W / iw, H / ih); g.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k); }

  function stage(host, rect, color, img, d) {
    const box = host ? host.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const S = { W: box.width, H: box.height, d, img, cols: colorsOf(color), r: { x: rect.left - box.left, y: rect.top - box.top, w: rect.width, h: rect.height } };
    S.els = ['back', 'front'].map(k => { const c = Object.assign(document.createElement('canvas'), { className: `exit-fx ${k}${host ? ' in' : ''}`, width: Math.round(S.W * d), height: Math.round(S.H * d), ariaHidden: 'true' }); (host || $('#room')).append(c); return c; });
    S.ctx = S.els.map(c => c.getContext('2d'));
    return S;
  }

  let run = null;
  function playExit(kind, rect, color, { el = null, host = null, fly = false } = {}) {
    stopExit();
    if (!KINDS[kind] || !rect.width) return;
    const S = stage(host, rect, color, null, Math.min(1.5, devicePixelRatio || 1)), small = new Image();
    small.src = el?.style.backgroundImage.match(/url\("(.+)"\)/)?.[1] || '';
    const me = run = { S, el, raf: 0 }, [B, F] = S.ctx;
    // без движения и в лёгком режиме — одна мягкая вспышка за постером
    if (reduceMotion || document.documentElement.classList.contains('fx-lite')) {
      const { r } = S; flat(B, S); glow(B, r.x + r.w / 2, r.y + r.h / 2, r.h * 1.1, tint2(S.cols[0]), 0.95); S.els[1].remove();
      S.els[0].animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: 1800, delay: fly ? 300 : 0, fill: 'both', easing: 'ease-in-out' }).finished.then(() => { if (run === me) stopExit(); }, () => {});
      return;
    }
    let k = null, t = fly ? (kind === 'glitch' ? -0.75 : -0.4) : 0, last = performance.now(), kicked = !el;
    me.raf = requestAnimationFrame(function frame(now) {
      const dt = Math.min(0.034, (now - last) / 1000); last = now; t += dt; // вкладка спала — сцена продолжится с того же места
      if (t >= k?.dur) return stopExit();
      me.raf = requestAnimationFrame(frame);
      if (t < 0) return;
      if (!k) { S.img = [...el?.querySelectorAll('canvas, img') || [], small].find(x => (x.naturalWidth ?? x.width) > 0); k = KINDS[kind](S); }
      k.step(dt, t);
      for (const c of S.ctx) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); }
      k.draw(B, F, t);
      if (k.hides && el) el.style.visibility = 'hidden';
      const left = k.dur - t; if (!k.hides && left < 0.6) S.els.forEach(c => { c.style.opacity = left / 0.6; });
      if (!kicked && t >= k.kick) { // постер отвечает: вздрагивает от залпа и света, стряхивает снег
        kicked = true;
        el.animate(k.shakes ? [{ rotate: '0deg' }, { rotate: '-1.6deg' }, { rotate: '1.3deg' }, { rotate: '-.7deg' }, { rotate: '0deg' }] : [{ scale: '1' }, { scale: '1.035', offset: 0.25 }, { scale: '1' }], { duration: k.shakes ? 460 : 420, easing: 'ease-out' });
      }
    });
  }
  function stopExit() {
    if (!run) return;
    const { S, el, raf } = run; run = null;
    cancelAnimationFrame(raf); S.els.forEach(c => c.remove());
    if (el) el.style.visibility = '';
  }
  function exitStill(kind, host, rect, color, img) {
    let s = 7; rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; // образец всегда один и тот же
    const S = stage(host, rect, color, img, 2), k = KINDS[kind](S);
    for (let t = 0; t < k.still; t += 1 / 60) k.step(1 / 60, t);
    k.draw(S.ctx[0], S.ctx[1], k.still); rnd = Math.random;
  }
  addEventListener('resize', stopExit); // постер переехал
  Object.assign(window, { playExit, stopExit, exitStill });
})();

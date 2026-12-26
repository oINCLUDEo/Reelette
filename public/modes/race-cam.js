// Гонка: оператор (считается в race-work.js вместе с заездом). Одна камера на весь заезд, как дрон: ни одной склейки.
// Будущего не знает — только реагирует, поэтому не выдаёт перелёты заранее. Лидер сменился далеко — плавно отъезжает,
// показывает кусок трассы и подлетает. Сквозь ленту не проходит: трасса заранее разложена по кубикам
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, len = a => Math.hypot(a[0], a[1], a[2]), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], turn = a => a - Math.floor(a / (Math.PI * 2) + 0.5) * Math.PI * 2;
  const quint = k => { k = clamp(k, 0, 1); return k * k * k * (k * (k * 6 - 15) + 10); }, CELL = 1.25, TYPES = ['chase', 'fly', 'finish'];
  const LOOK = { road: [14.5, 0.55], plate: [16.5, 0.68], loop: [21, 0.5], bowl: [23, 1.12], air: [18, 0.45], finish: [16, 0.44], hammers: [18, 0.6], drop: [15.5, 0.92], spiral: [18, 0.9], jump: [18, 0.6] }; // расстояние и высота

  function solid(w, slab) { // занятые кубики: лента и воронки; без slab — ещё борта и рамы молотов
    const set = new Set(), key = (x, y, z) => (Math.floor(x / CELL) + 1024) * 4194304 + (Math.floor(y / CELL) + 1024) * 2048 + Math.floor(z / CELL) + 1024, put = p => set.add(key(p[0], p[1], p[2]));
    w.c.forEach((p, i) => { if (p.hole) return; const s = i * w.DS; for (let u = -p.w; u <= p.w + 0.01; u += Math.min(1, p.w / 2)) { put(w.map(s, u, 0.1)); put(w.map(s, u, -0.7)); } if (!slab) for (const [u, h] of [[p.w, p.Rr], [-p.w, p.L]]) if (h) put(w.map(s, u, h)); });
    for (const b of w.track.bowls) for (let d = b.hole; d <= b.R + 0.4; d += 0.8) for (let a = 0; a < Math.PI * 2; a += 0.9 / d) { const x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d, y = w.surf(b, d); put([x, y, z]); put([x, y - 1, z]); if (!slab && d > b.R - 0.8) put([x, y + 1.4, z]); }
    if (!slab) for (const b of w.mods) for (const g of b.groups) if (g.hammer) for (let u = -5.6; u <= 5.6; u += 1) put(w.map(g.y, u, 7.2));
    return (x, y, z) => set.has(key(x, y, z));
  }

  function shoot(w, rec, DS) {
    w.DS = DS; const { n, frames, S, M, P } = rec, E = new Float32Array(frames * 3), A = new Float32Array(frames * 3), V = new Float32Array(frames), I = new Int16Array(frames), K = new Uint8Array(frames), Ld = new Int16Array(frames), full = solid(w), slab = solid(w, true), dt = 1 / 60;
    const pos = (i, f) => { const q = (f * n + i) * 3; return [P[q], P[q + 1], P[q + 2]]; }, road = s => { let k = clamp(Math.floor(s / DS), 0, w.c.length - 1); while (k > 0 && w.c[k].hole) k--; return w.c[k]; };
    const ray = (F, az, el, far) => { const d = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]; for (let q = 2.6; q < far + 1.5; q += 0.8) if (slab(F[0] + d[0] * q, F[1] + d[1] * q, F[2] + d[2] * q)) return q; return 99; };
    const guns = rec.events.filter(e => e.type === 'shot').map(e => ({ t: e.t, i: e.p })); let gun = 0;
    let me = -1, lead = -1, cand = -1, since = 0, leadAt = -9, type = 0, typeAt = 0, lastFly = -9, hopEnd = 0, landed = -1, lostAt = -1, order = [], launchY = 0, wasAir = false;
    let x = null, v = [0, 0, 0], G0 = null, O = [0, 0, 0], OV = [0, 0, 0], hopT = 1, hop0 = -9, hopD = 0, F = null, VF = [0, 0, 0], az = 0, vaz = 0, el = 0.6, vel = 0, D = 20, vD = 0, goalAz = 0, goalEl = 0.6, lim = 99, far_ = 0, vf = 0, arc = [0, 0, 0], head = 0, back = 0, fov = 0.84, calm = 1; const bend = [0, 0, 0], vb = [0, 0, 0];
    const spring = (p, q, goal, w) => { const a = w * w * (goal - p) - 2 * w * q; q += a * dt; return [p + q * dt, q]; };
    for (let f = 0; f < frames; f++) {
      const t = f * dt, m = i => M[f * n + i], s = i => S[f * n + i]; if (f % 6 === 0) { order = []; for (let i = 0; i < n; i++) if (m(i) !== 9) order.push(i); order.sort((a, b) => s(b) - s(a)); }
      const live = order.filter(i => m(i) !== 3 && m(i) !== 9), top = live[0] ?? order[0] ?? me; if (me < 0) me = lead = cand = top;
      // ---- лидер один на всех: по нему камера, плашка и таблица. Обогнал на миг — ещё не лидер ----
      const lost = i => m(i) === 9 || m(i) === 3; lostAt = lost(lead) ? (lostAt < 0 ? t : lostAt) : -1; if (top !== cand) { cand = top; since = t; }
      if (cand !== lead) { const far = len(sub(pos(cand, f), pos(lead, f))) > 20; if (lostAt >= 0 && t - lostAt > 0.3 || (type === 2 ? t - since > 0.2 : far ? t - since > 0.8 && t - leadAt > 2.4 : t - since > 0.4)) { lead = cand; leadAt = t; lostAt = -1; } }
      if (rec.time && t >= rec.time) lead = rec.winner; Ld[f] = lead;
      // ---- кого снимаем: лидера. Отвлекаемся только на выстрел пушки ----
      if (type !== 2 && s(lead) > w.final - 6 && !m(lead)) { type = 2; typeAt = t; }
      if (type === 1) { if (m(me) === 1) landed = -1; else if (landed < 0) landed = t; if (lost(me) && t - typeAt > 0.6 || landed >= 0 && t - landed > 0.8 || t - typeAt > 6) type = 0; }
      while (gun < guns.length && guns[gun].t < t - 0.6) gun++; const g = guns[gun]; if (g && t - g.t > 0.22) { gun++; if (type === 0 && g.i !== lead && m(g.i) === 1 && t - lastFly > 15 && t > hopEnd + 3 && s(lead) < w.final - 90 && F && len(sub(pos(g.i, f), F)) < 60) { type = 1; me = g.i; landed = -1; lastFly = typeAt = t; } } // куда бы он ни упал
      if (type !== 1) me = lead;
      // ---- точка, на которую смотрим ----
      const p = pos(me, f), c = road(s(me)), mode = m(me), kind = w.track.mods[c.m - 1]; let G = p, look = LOOK[w.modOf[clamp(Math.floor(s(me) / DS), 0, w.c.length - 1)] >= 0 ? (kind === 'hammers' ? kind : 'plate') : LOOK[kind] ? kind : 'road'];
      if (mode === 1) { if (!wasAir) launchY = p[1]; if (p[1] < launchY - 13) G = [p[0], launchY - 13, p[2]]; } wasAir = mode === 1; // в пропасть не ныряем, смотрим сверху
      if (mode === 2) { const b = w.track.bowls.reduce((q, b) => (Math.hypot(b.x - p[0], b.z - p[2]) < Math.hypot(q.x - p[0], q.z - p[2]) ? b : q)); G = [lerp(b.x, p[0], 0.3), b.y - 2, lerp(b.z, p[2], 0.3)]; look = LOOK.bowl; }
      else if (mode !== 1) { let bk = s(me), sum = [0, 0, 0], k = 0; for (const j of live) { const z = s(me) - s(j); if (z >= 0 && z < 14 && !m(j)) { bk = Math.min(bk, s(j)); const q = pos(j, f); for (let a = 0; a < 3; a++) sum[a] += q[a]; k++; } } back = lerp(back, s(me) - bk, 0.03); if (type !== 2) { calm = lerp(calm, k > 1 ? 0.35 : 0, 0.05); if (k) G = p.map((v, a) => lerp(v, sum[a] / k, calm)); } }
      // финал: камера впереди и сбоку, в кадре и бегущие, и арка. После победителя досматриваем остальных и только потом подлетаем к нему
      let stage = 0; if (type === 2) { const over = rec.time && t > rec.time, g = w.map(w.goal, 0, 1), rest = clamp(w.goal - s(me), 0, 76); if (over && t > rec.time + 4) { look = [9.5, 0.45]; stage = 2; } else { stage = 1; G = over ? w.map(w.goal + 3, 0, 1) : p.map((v, a) => lerp(v, g[a], lerp(0.42, 1, quint(1 - rest / 18)))); look = [15.5 + rest * 0.3, 0.4 + rest * 0.0016]; } }
      // курс дороги под героем, в полёте — куда летит
      const prev = pos(me, Math.max(0, f - 6)), dx = p[0] - prev[0], dz = p[2] - prev[2], sp = Math.hypot(dx, dz) * 10, cours = mode === 1 && sp > 5 && sp < 90 ? Math.atan2(dx, dz) : c.yaw; head += turn(cours - head) * (mode === 1 ? 0.05 : 0.09);
      // ---- точка скакнула (обгон, портал, возврат) — гасим скачок по инерции, без рывка скорости ----
      if (!x) { x = [...G]; F = [...G]; head = c.yaw; goalAz = az = c.yaw + Math.PI + 0.6; G0 = G; }
      const d0 = len(sub(G, G0)), jump = d0 > 2.2; if (jump) { const vg = [1, 2, 3].map(() => 0), q1 = pos(me, Math.min(frames - 1, f)), q0 = pos(me, Math.max(0, f - 1)); if (len(sub(q1, q0)) < 1.5) for (let a = 0; a < 3; a++) vg[a] = clamp((q1[a] - q0[a]) * 60, -40, 40); x = [...G]; v = vg; OV = sub(VF, v).map(q => clamp(q, -110, 110)); O = F.map((q, a) => q + VF[a] * dt - x[a]); hopD = len(O); hopT = clamp(0.75 + hopD * 0.0105, 0.8, 1.9); hop0 = t; if (hopD > 17) hopEnd = t + hopT;
        // каким путём лететь: прямо, верхом или стороной — где меньше трассы на пути
        const sd = [O[2], 0, -O[0]], sl = Math.hypot(sd[0], sd[2]) || 1, u = sd.map(q => q / sl); let best = 1e9; arc = [0, 0, 0]; if (hopD > 8) for (const up of [0, 12, 26]) for (const si of [0, 16, -16, 34, -34]) { const L = [u[0] * si, up, u[2] * si]; let hit = 0; for (let q = 1; q < 28; q++) { const k = q / 28, e = 1 - quint(k), b = Math.pow(Math.sin(Math.PI * k), 2), R = D + Math.min(hopD * 0.5, 42) * b, y = [G[0] + O[0] * e + L[0] * b + Math.cos(el) * Math.sin(az) * R, G[1] + O[1] * e + L[1] * b + Math.sin(el) * R, G[2] + O[2] * e + L[2] * b + Math.cos(el) * Math.cos(az) * R]; if (full(...y) || full(y[0], y[1] + 1.2, y[2]) || full(y[0], y[1] - 1.2, y[2])) hit++; } const cost = hit * 3 + (up + Math.abs(si)) * 0.05; if (cost < best) { best = cost; arc = L; } } }
      else for (let a = 0; a < 3; a++) { const wv = a === 1 ? 5 : 8, vd = clamp((G[a] - G0[a]) * 60, -45, 45); v[a] += (wv * wv * (G[a] - x[a]) + 2 * wv * (vd - v[a])) * dt; x[a] += v[a] * dt; } G0 = G;
      const tau = clamp((t - hop0) / hopT, 0, 1), e = 1 - quint(tau), h = tau * (1 - tau) * (1 - tau) * hopT, F1 = x.map((v, a) => v + O[a] * e + OV[a] * h); VF = F1.map((v, a) => (v - F[a]) / dt); F = F1; const swell = tau < 1 ? Math.pow(Math.sin(Math.PI * tau), 2) : 0, away = Math.min(hopD * 0.5, 42) * swell; // на перелёте отъезжаем: видно, где кто
      [far_, vf] = spring(far_, vf, away, 4.6); for (let a = 0; a < 3; a++) [bend[a], vb[a]] = spring(bend[a], vb[a], arc[a] * swell, 4.6);
      // ---- откуда смотрим: сбоку-сзади, туда, где трасса не загораживает ----
      const wantD = look[0] + (type === 2 ? 0 : Math.min(back, 14) * 0.4) + w.r * 3; if (f % 8 === 0) {
        const rear = head + Math.PI, side = type === 2 ? 2.35 : kind === 'loop' ? 0.95 : 0.68, pull = type === 2 ? 1.5 : 0.42, lazy = type === 2 ? 0.12 : 0.5; const pts = [F, x]; if (!mode) for (const q of [0.45, 0.9, 1.4]) { const k = clamp(s(me) + Math.max(8, sp) * q, 0, (w.c.length - 2) * DS); if (!w.c[Math.floor(k / DS)].hole) pts.push(w.map(k, 0, 1.2)); } let best = 1e9; for (const da of [0, 0.3, -0.3, 0.65, -0.65, 1.1, -1.1, 1.7, -1.7, 2.5, -2.5]) for (const de of [0, 0.2, 0.4, 0.65, -0.16]) { const a = goalAz + da, e2 = clamp(look[1] + de, 0.16, 1.25), miss = pts.reduce((z, y) => { const h = ray(y, a, e2, wantD); return z + (h < wantD ? 0.4 + (wantD - h) / wantD : 0); }, 0) / pts.length, off = Math.min(Math.abs(turn(a - rear - side)), Math.abs(turn(a - rear + side))), cost = miss * 6 + off * pull + Math.abs(da) * lazy + Math.abs(e2 - look[1]) * 0.55; if (cost < best) { best = cost; goalAz = a; goalEl = e2; var pick = [a, e2]; } } [goalAz, goalEl] = pick;
      }
      if (f % 3 === 0) lim = Math.min(ray(F, az, el, D + 3), ray(F, az + vaz * 0.25, el + vel * 0.25, D + 3), ray(F, az + vaz * 0.5, el + vel * 0.5, D + 3)) - 1.6;
      [az, vaz] = spring(az, vaz, az + clamp(turn(goalAz - az), -1.3, 1.3), 1.5); vaz = clamp(vaz, -1, 1); [el, vel] = spring(el, vel, goalEl, 1.8); const goalD = clamp(Math.min(wantD, away > 2 ? wantD : lim), 6.5, 60); [D, vD] = spring(D, vD, goalD, goalD < D - 0.5 ? 4.2 : 1.6);
      const R = D + far_, ce = Math.cos(el), E1 = [F[0] + bend[0] + ce * Math.sin(az) * R, F[1] + bend[1] + Math.sin(el) * R, F[2] + bend[2] + ce * Math.cos(az) * R]; fov = lerp(fov, 0.84 + clamp((sp - 14) / 26, 0, 1) * 0.1, 0.02);
      E.set(E1, f * 3); A.set([F[0] + bend[0] * 0.75, F[1] + bend[1] * 0.75 + 0.5, F[2] + bend[2] * 0.75], f * 3); V[f] = fov; I[f] = me; K[f] = type;
    }
    return { E, A, V, I, K, L: Ld, TYPES };
  }
  const api = { shoot, TYPES, solid }; if (typeof module !== 'undefined') module.exports = api; else root.RaceCam = api;
})(globalThis);

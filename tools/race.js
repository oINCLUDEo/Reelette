// Гонка: node tools/race.js — любой размер компании доезжает до финиша, победитель сидит на шаре, который пришёл первым,
// запись для страницы совпадает с расчётом сервера, камера снимает лидера без рывков
'use strict';
const R = require('../public/modes/race-sim.js'), { shoot } = require('../public/modes/race-cam.js'); let fails = 0; const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
for (const n of [2, 3, 8, 34, 130, 200]) {
  const m = R.measure(new R.World({ seed: 4000 + n, n })), rec = R.record(4000 + n, n), films = Array.from({ length: n }, (_, i) => 'f' + i), seats = R.cast(m, 'f1', films, n), cam = shoot(new R.World({ seed: 4000 + n, n }), rec, R.DS); let jerk = 0;
  for (let f = 2; f < rec.time * 60; f++) { const a = [0, 1, 2].map(j => cam.E[f * 3 + j] - 2 * cam.E[f * 3 - 3 + j] + cam.E[f * 3 - 6 + j]); jerk = Math.max(jerk, Math.hypot(...a) * 3600); }
  check(m.winner >= 0 && m.time < 235, `${n} фильмов: доехали за ${m.time.toFixed(0)} с`);
  check(seats[m.winner] === 'f1' && new Set(seats).size === n, '  победитель на победном шаре, остальные по одному');
  check(rec.winner === m.winner && rec.time === m.time, '  запись совпала с расчётом'); check(jerk < 4000, `  камера без телепортов (ускорение до ${jerk.toFixed(0)})`);
}
console.log(fails ? `НЕ СОШЛОСЬ: ${fails}` : 'ИТОГ: всё сходится'); process.exitCode = fails ? 1 : 0;

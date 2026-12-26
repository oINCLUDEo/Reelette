// Гонка: заезд и путь камеры считаются в стороне от страницы. Тот же seed даёт тот же заезд у всех
importScripts('/modes/race-sim.js', '/modes/race-cam.js');
onmessage = ({ data: { seed, n } }) => {
  const rec = Race.record(seed, n); rec.cam = RaceCam.shoot(new Race.World({ seed, n }), rec, Race.DS);
  postMessage({ seed, n, rec }, [...['P', 'S', 'M', 'Q', 'A'].map(k => rec[k].buffer), ...['E', 'A', 'V', 'I', 'K', 'L'].map(k => rec.cam[k].buffer)]);
};

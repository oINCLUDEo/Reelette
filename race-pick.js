// Гонка: выбор заезда в отдельном потоке, чтобы комнаты в это время не ждали (server.js raceFor).
// Прогоняет несколько трасс вслепую — кто из фильмов на каком шаре, ещё неизвестно — и берёт ту, где больше всего случилось
'use strict';
const { parentPort, workerData: hurry } = require('node:worker_threads'), { pick } = require('./public/modes/race-sim.js');
parentPort.on('message', ({ id, n, seed, ms }) => {
  const until = Date.now() + ms;
  const { seed: best, winner, time } = pick(n, seed, n > 60 ? 8 : 14, { stop: () => Date.now() > until || Atomics.load(hurry, 0) }); // hurry — уже нажали «Крутить»
  parentPort.postMessage({ id, race: winner < 0 ? null : { seed: best, n, winner, time } });
});

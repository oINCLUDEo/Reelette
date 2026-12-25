// Сервер перезапускается посреди парада пятёрки: у клиента всё должно сброситься. Свой сервер на порту 3199 с пустой папкой данных:
// node tools/shots/drop.js
const { chromium } = require('playwright');
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const base = 'http://localhost:3199', out = __dirname + '/out/r-', data = fs.mkdtempSync(path.join(os.tmpdir(), 'reelette-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const serve = () => spawn(process.execPath, ['server.js'], { cwd: path.resolve(__dirname, '../..'), env: { ...process.env, PORT: '3199', DATA_DIR: data }, stdio: 'ignore' });
(async () => {
  let srv = serve(); await sleep(1500);
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  const { id } = await post('/api/rooms', { name: 'Тест' });
  const titles = ['Достать ножи', 'Начало', 'Паразиты', 'Интерстеллар', 'Однажды в Голливуде', 'Бегущий по лезвию 2049'];
  await post(`/api/rooms/${id}/films`, { films: titles.map(t => ({ title: t, year: '2019' })), by: 'Аня', cid: 'c1' });
  const b = await chromium.launch({ args: ['--disable-3d-apis'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { localStorage.setItem('kk_name', '"Аня"'); localStorage.setItem('kk_cid', '"c1"'); localStorage.setItem('kk_newsSeen', '"9999"'); });
  const pg = await ctx.newPage(), logs = [];
  pg.on('pageerror', e => logs.push('pageerror ' + e.message));
  await pg.goto(`${base}/r/${id}`, { waitUntil: 'domcontentloaded' }); await sleep(1500);
  await post(`/api/rooms/${id}/spin`, { mode: 'elimination', auto: true, by: 'Аня', cid: 'c1' });
  await sleep(12000); // идёт парад
  await pg.screenshot({ path: out + '1-parade.png' });
  logs.push('парад до перезапуска: ' + await pg.$eval('#parade', e => !e.hidden));
  srv.kill(); await sleep(500); srv = serve(); await sleep(9000);
  await pg.screenshot({ path: out + '2-after.png' });
  logs.push('после: парад ' + await pg.$eval('#parade', e => !e.hidden) + ', кнопка «' + await pg.$eval('#spinBtn', e => e.textContent) + '», прокрут ' + await pg.evaluate(() => Boolean(state.spin || spinningSid)));
  // пробел на шапке группы сворачивает её, а не крутит колесо
  await pg.click('#filmsBtn'); await sleep(400); await pg.focus('.group-head'); await pg.keyboard.press('Space'); await sleep(600);
  logs.push('после пробела на группе: свёрнута ' + await pg.$eval('.film-group', e => e.classList.contains('closed')) + ', кнопка «' + await pg.$eval('#spinBtn', e => e.textContent) + '»');
  console.log(logs.join('\n'));
  await b.close(); srv.kill(); fs.rmSync(data, { recursive: true, force: true });
})();

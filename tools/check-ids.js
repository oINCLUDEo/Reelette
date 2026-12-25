// Каких id из кода нет в разметке: node tools/check-ids.js public/room.html public/core.js public/room.js public/scene.js public/films.js public/panels.js public/modes/*.js
// Отсутствующий id — это падение всего файла на загрузке ($('#x').addEventListener от null). Создаваемые кодом id считаются найденными.
const fs = require('fs'), [html, ...js] = process.argv.slice(2);
const code = js.map(f => fs.readFileSync(f, 'utf8')).join('\n'), all = fs.readFileSync(html, 'utf8') + code;
const has = new Set([...all.matchAll(/\bid="([\w-]+)"|\.id = '([\w-]+)'/g)].map(m => m[1] || m[2]));
const lost = [...new Set([...code.matchAll(/\$\('#([A-Za-z][\w-]*)/g)].map(m => m[1]))].filter(i => !has.has(i));
console.log(lost.length ? 'нет в разметке: ' + lost.join(', ') : 'все id на месте'); process.exitCode = lost.length ? 1 : 0;

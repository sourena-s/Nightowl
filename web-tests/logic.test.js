/* The reading logic (js/logic.js) against web-tests/fixtures/logic-cases.txt, the same cases Logic.java is tested with. */
'use strict';
const fs = require('fs');
const path = require('path');
global.window = global;
require('../app/src/main/assets/www/js/util.js');
require('../app/src/main/assets/www/js/logic.js');
const Lg = global.TESS.logic;

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (a === e) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
const concepts = [];
const aliasMap = {};
global.TESS.store = { aliasMap: () => aliasMap };
fs.readFileSync(path.join(__dirname, 'fixtures', 'logic-cases.txt'), 'utf8').split('\n').forEach(function (line) {
  if (!line.trim() || line[0] === '#') return;
  const f = line.split('\t');
  if (f[0] === 'alias') { const fam = { name: f[1], aliases: f[2].split('|') }; [f[1]].concat(fam.aliases).forEach((x) => { aliasMap[global.TESS.util.fold(x)] = fam; }); }
  else if (f[0] === 'concept') concepts.push({ name: f[1], words: f[2].split('|') });
  else if (f[0] === 'canon') eq(Lg.canon(f[1]).trim(), f[2], 'canon ' + f[1]);
  else if (f[0] === 'match') eq(Lg.compile(f[1].split(' || '), concepts).matched(f[2]).join(',') || '-', f[3], 'match ' + f[1] + ' in ' + f[2]);
  else if (f[0] === 'search') eq(Lg.search(f[1].split(' || '), concepts), f[2], 'search ' + f[1]);
});
console.log('logic: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

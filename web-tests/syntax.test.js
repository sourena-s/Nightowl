/* The shipped scripts must stay within ES2015 so that old Android WebViews can run them. Run: node web-tests/syntax.test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const dir = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
let bad = 0;
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
  try {
    acorn.parse(fs.readFileSync(path.join(dir, file), 'utf8'), { ecmaVersion: 2015 });
  } catch (e) {
    bad++;
    console.log('FAIL  ' + file + ': ' + e.message);
  }
}
console.log(bad ? bad + ' file(s) use syntax newer than ES2015' : 'all shipped scripts parse as ES2015');
process.exit(bad ? 1 : 0);

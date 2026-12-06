/* Reinstalling: the last email is filled in on the join screen (bringing the library back is in keep.test.js).
   Run: node web-tests/keeper.test.js */
'use strict';
const { openApp, goSearch } = require('./harness');
let passed = 0, failed = 0;
function eq(a, e, label) { if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a)); }
(async () => {
  // the last email is filled in on the join screen
  const app2 = await openApp({ cloud: { members: {}, follows: [], blocks: [], messages: [], reports: [], shares: [], session: null, lastEmail: 'me@uni.edu' } });
  const p2 = app2.page;
  await p2.click('.tab[data-root=network]');
  await p2.waitForTimeout(400);
  eq(await p2.inputValue('.view:not(.is-hidden) input[type=email]').catch(() => null), 'me@uni.edu', 'last email filled in');
  await app2.browser.close();
  console.log('keeper: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

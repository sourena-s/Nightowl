/* Reinstalling: an empty library offers the copy in Documents/Nightowl; restoring reloads; the last email is filled in.
   Run: node web-tests/keeper.test.js */
'use strict';
const { openApp, goSearch } = require('./harness');
let passed = 0, failed = 0;
function eq(a, e, label) { if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a)); }
(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.waitForTimeout(300);
  eq(await page.isVisible('.keeper .btn'), true, 'empty library offers to restore the copy');
  await page.locator('.keeper .btn', { hasText: 'Documents/Nightowl' }).click();
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'pickLibraryCopy').length), 1, 'opens the picker');
  await page.evaluate(() => { window.__reloaded = false; });
  const nav = page.waitForEvent('framenavigated', { timeout: 3000 }).then(() => true).catch(() => false);
  await page.evaluate(() => window.Android.__push({ type: 'restored' }));
  eq(await nav, true, 'restoring reloads the app on the restored library');
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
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

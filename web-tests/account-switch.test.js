/*
 * One library per account: another account signed in on this device gets its own library (its copy on the account, or
 * none); the first account's library comes back when it signs in again. Signing out saves the library first.
 * Run: node web-tests/account-switch.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));
const NET = `window.__netFn = { status: function (b, net) { var m = net.members[net.session.user];
  return [200, { email: net.session.email, member: { name: m.name, route: m.route, affiliation: null, pmids: m.pmids }, terms: { version: '2026-12-09', accepted: true } }]; } };`;

(async () => {
  const app = await openApp({ stayHome: true, cloudScript: NET, cloud: { code: '123456',
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true },
      'u-owen': { name: 'Owen Owner', route: 'author', pmids: [222], domain: 'uu.nl', messages_on: true } },
    follows: [], session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } } });
  const page = app.page;
  const titles = () => page.evaluate(() => TESS.store.all({}).map((r) => r.title).sort());
  const until = async (fn, ms) => { const end = Date.now() + (ms || 30000); while (Date.now() < end) { if (await fn()) return true; await wait(500); } return false; };
  await page.click('.tab[data-root=network]'); await wait(1500);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  await page.evaluate(() => {
    TESS.store.insert({ type: 'article', title: 'Ann paper one', doi: '10.7777/a1', year: 2024 });
    TESS.store.insert({ type: 'article', title: 'Ann paper two', doi: '10.7777/a2', year: 2023 });
  });
  ok(await until(() => page.evaluate(() => !!(window.Android.__net.backups && window.Android.__net.backups['u-ann']))), 'Ann\u2019s library saved to her account');
  ok(await page.evaluate(() => TESS.store.getMeta('library_owner', '')) === 'u-ann', 'the library here is Ann\u2019s');

  // another account signs in: its library (none yet), not Ann's
  await page.evaluate(() => { window.Android.__net.session = { email: 'o.owner@uu.nl', user: 'u-owen' }; });
  ok(await until(async () => (await titles()).length === 0), 'Owen signed in: an empty library, not Ann\u2019s');
  ok(await page.evaluate(() => TESS.store.getMeta('library_owner', '')) === 'u-owen', 'the library here is now Owen\u2019s');
  await wait(3000);
  ok(!(await page.evaluate(() => window.Android.__net.backups['u-owen'])) && JSON.stringify(await page.evaluate(() => window.Android.__net.backups['u-ann'].papers)) === '2', 'nothing of Ann\u2019s went to Owen\u2019s account');
  await page.evaluate(() => { TESS.store.insert({ type: 'article', title: 'Owen paper', doi: '10.7777/o1', year: 2022 }); });
  ok(await until(() => page.evaluate(() => !!window.Android.__net.backups['u-owen'])), 'Owen\u2019s own paper saved to his account');

  // Ann again: her library comes back, without Owen's paper
  await page.evaluate(() => { window.Android.__net.session = { email: 'a.muller@erasmusmc.nl', user: 'u-ann' }; });
  ok(await until(async () => JSON.stringify(await titles()) === JSON.stringify(['Ann paper one', 'Ann paper two'])), 'Ann signed in again: her library, only hers: ' + (await titles()).join(', '));

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('account-switch: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

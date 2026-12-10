/*
 * A new install (or a new device) signing in to an account: the network switch, library sharing and messages come from
 * the account as they were set before, not from the starting values.
 * Run: node web-tests/account-sync.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

// as the server: the membership check gives only name, route, institute and papers
const NET = `window.__netFn = {
  status: function (b, net) { var m = net.members[net.session.user];
    return [200, { email: net.session.email, member: { name: m.name, route: m.route, affiliation: m.affiliation || null, pmids: m.pmids }, terms: { version: '2026-12-09', accepted: true } }]; }
};`;

(async () => {
  const app = await openApp({ stayHome: true, cloud: { code: '123456',
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true, network_off: false, library_share: 'followers' } },
    follows: [], session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } }, cloudScript: NET });
  const page = app.page;
  ok(await page.evaluate(() => !TESS.store.getMeta('people_member', '')), 'a new install: no profile kept here');
  await page.click('.tab[data-root=network]'); await wait(1500);
  const dlg = await page.textContent('.dialog, .sheet').catch(() => '');
  ok(/network is active/.test(dlg || ''), 'the welcome says the network is active, as the account has it');
  await page.keyboard.press('Escape'); await wait(300);
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'followers', 'library sharing from the account: followers');
  ok(await page.evaluate(() => JSON.parse(TESS.store.getMeta('people_member', '{}')).network_off === false), 'the network switch from the account: on');
  ok(await page.evaluate(() => JSON.parse(TESS.store.getMeta('people_member', '{}')).messages_on === true), 'messages from the account: on');
  const text = await page.textContent('.view-network');
  ok(/Tesseract network is active/.test(text), 'the Profile shows the network switch on');
  ok(!app.errors.length, 'no errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('account-sync: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

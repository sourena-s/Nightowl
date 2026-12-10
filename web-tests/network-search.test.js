/*
 * My network's search (what is already yours): a paper you shared, found there and tapped, opens the Shared subtab.
 * Run: node web-tests/network-search.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

const ME = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: true } }]; }
};`;

(async () => {
  const app = await openApp({ stayHome: true, cloudScript: ME, cloud: {
    code: '123456', session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' },
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } },
    shares: [{ id: 1, sharer: 'u-ann', doi: '10.7777/owl', title: 'Owl sight in low light', journal: 'Brain', year: 2024, note: null, at: '2026-12-01T10:00:00Z' }]
  } });
  const page = app.page;
  await page.click('.tab[data-root=network]'); await wait(1200);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  // the Shared subtab loads your shares; then back to Profile, and search
  await page.click('.net-tabs button[data-section=shared]'); await wait(700);
  await page.click('.net-tabs button[data-section=profile]'); await wait(500);
  await page.fill('.view-network .search-input', 'owl sight'); await wait(500);
  const row = page.locator('.local-results .share-row', { hasText: 'Owl sight in low light' });
  ok(await row.count() === 1, 'the shared paper is found in My network\u2019s search');
  await row.click(); await wait(700);
  ok(await page.$eval('.net-tabs .is-on', (b) => b.getAttribute('data-section')) === 'shared', 'tapped, it opens the Shared subtab');
  ok(await page.inputValue('.view-network .search-input') === '', 'and the search is cleared');
  ok(await page.$eval('.view-network', (v) => /Owl sight in low light/.test(v.textContent)), 'the shared paper is listed there');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('network-search: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

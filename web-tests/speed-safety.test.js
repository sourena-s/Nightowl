/*
 * The speed changes keep everything safe and up to date: the backup to Download/Tesseract waits while the screen is in
 * use but is never lost (made when the app is put away, and after a quiet moment); the Personal library still draws
 * again when a Concept is made; papers copied from the Public library still come to the Personal library at once.
 * Run: node web-tests/speed-safety.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  const saves = () => page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveData').length);
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model;
    S.importRefs([1, 2, 3].map((i) => M.normalizeRef({ type: 'article', title: 'Paper ' + i + ' on sleep', doi: '10.4444/s' + i, year: 2024, journal: 'Brain', authors: ['Doe, J.'], tags: ['Sleep', 'Glia'] })));
  });
  await page.click('.tab[data-root=folders]'); await wait(400);

  // ---- the backup waits while you use the screen
  await wait(9000);   // the first copy after start (8 s), at a quiet moment
  const first = await saves();
  ok(first >= 1, 'a first copy is made at a quiet moment: ' + first);
  await page.evaluate(() => TESS.store.setPriority(1, 2));   // a change
  // keep using the screen: tap every second for 8 seconds
  for (let i = 0; i < 8; i++) { await page.mouse.move(200, 400); await page.mouse.down(); await page.mouse.up(); await wait(1000); }
  ok(await saves() === first, 'no backup while the screen is being used');
  await wait(6000);
  ok(await saves() === first + 1, 'made a few seconds after the last touch');
  // put away at once: no waiting
  await page.evaluate(() => TESS.store.setPriority(2, 3));
  await page.mouse.down(); await page.mouse.up();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await wait(300);
  ok(await saves() === first + 2, 'put away: the backup is made at once, even right after a touch');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });

  // ---- the Personal library draws again when a Concept is made elsewhere
  await page.click('.tab[data-root=library]'); await wait(300);
  await page.evaluate(() => TESS.store.setConcepts([{ name: 'Rest', words: ['Sleep'] }]));
  await page.click('.tab[data-root=folders]'); await wait(500);
  ok(/Rest/.test(await page.textContent('.view-folders .kw-page1')), 'the new Concept is on the Concepts page');

  // ---- a paper added from elsewhere is in the Personal library at once
  await page.click('.tab[data-root=library]'); await wait(300);
  await page.evaluate(() => TESS.store.importRefs([TESS.model.normalizeRef({ type: 'article', title: 'Paper four on glia', doi: '10.4444/s4', year: 2025, journal: 'Glia', authors: ['Roe, R.'], tags: ['Glia'] })]));
  await page.click('.tab[data-root=folders]'); await wait(500);
  await page.click('.view-folders .feed-boxes'); await wait(400);   // one by one
  ok(/Paper four on glia/.test(await page.textContent('.view-folders .view-body')), 'the new paper is listed');
  await page.click('.view-folders .feed-boxes'); await wait(300);

  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('speed-safety: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

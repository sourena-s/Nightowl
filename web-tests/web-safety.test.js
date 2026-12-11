/*
 * The web version's safety and browser behaviour: the library is never saved over when it could not be read, a second
 * tab does not save, Back and Esc close what is open, pasted citations are imported, keys switch tabs.
 * Run: node web-tests/web-safety.test.js   (needs Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const APP = path.join(__dirname, '..', 'docs', 'app');
let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/app\/?/, '/');
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(APP, p);
    if (!file.startsWith(APP) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/app/';
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.addInitScript(() => { window.__noTourOffer = true; });   // no first-start tour offer here
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 503, body: 'offline in the test' }));
  const errors = [];
  async function open(url) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url || base);
    await page.waitForSelector('.view-folders', { timeout: 20000 });
    await page.waitForTimeout(300);
    return page;
  }
  const count = (page) => page.evaluate(() => TESS.store.stats().count);

  const page = await open();
  ok(!(await page.$('#web-banner')), 'one tab: no warning');

  // a pasted citation (outside a text field) is imported as if shared
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'TY  - JOUR\nTI  - Owls hunting by ear\nAU  - Strix, Barbara\nPY  - 2025\nDO  - 10.1/owl\nER  - \n');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(500);
  const sheetAfterPaste = await page.$('.overlay');
  if (sheetAfterPaste) {
    const add = await page.$('.overlay .btn-primary');
    if (add) await add.click();
    await page.waitForTimeout(400);
  }
  ok(await count(page) === 1, 'a pasted citation is imported');
  await page.evaluate(() => window.Android.__save());

  // a second tab works on the saved library but does not save
  const second = await open();
  ok(await second.$('#web-banner'), 'a second tab says it does not save');
  ok(await count(second) === 1, 'it sees the saved library');
  await second.evaluate(() => { TESS.store.insert({ type: 'article', title: 'From the second tab', year: 2024 }); });
  await second.evaluate(() => window.Android.__save());
  await second.close();
  await page.reload();
  await page.waitForSelector('.view-folders');
  await page.waitForTimeout(300);
  ok(await count(page) === 1, 'the second tab saved nothing over the first');

  // storage that cannot be read: the page says so and never saves over it
  const broken = await context.newPage();
  broken.on('pageerror', (e) => errors.push(e.message));
  await broken.addInitScript(() => {
    const real = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function () { throw new Error('storage broken'); };
    window.__restoreIdb = () => { IDBObjectStore.prototype.get = real; };
  });
  await page.close();
  await broken.goto(base);
  await broken.waitForSelector('.view-folders', { timeout: 20000 });
  ok(/could not be read/.test(await broken.evaluate(() => (document.getElementById('web-banner') || {}).textContent || '')), 'unreadable storage is said');
  await broken.evaluate(() => { TESS.store.insert({ type: 'article', title: 'Not to be saved', year: 2024 }); return window.Android.__save(); });
  await broken.close();
  const again = await open();
  ok(await count(again) === 1, 'the library survived the unreadable start');

  // Back and Esc close sheets and screens; keys switch tabs
  await again.click('.view-folders .ribbon-menu');
  await again.waitForTimeout(250);
  ok(await again.$('.overlay'), 'a sheet opens');
  await again.goBack();
  await again.waitForTimeout(300);
  ok(!(await again.$('.overlay')), 'Back closes the sheet');
  ok(await again.$('.view-folders:not(.is-hidden)'), 'and stays in Tesseract');
  await again.click('.view-folders .ribbon-menu');
  await again.waitForTimeout(250);
  await again.keyboard.press('Escape');
  await again.waitForTimeout(250);
  ok(!(await again.$('.overlay')), 'Esc closes the sheet');
  await again.keyboard.press('3');
  await again.waitForTimeout(300);
  ok(/#search$/.test(again.url()), 'key 3 opens Search, and the address names the tab');
  await again.keyboard.press('1');
  await again.waitForTimeout(300);
  ok(/#private$/.test(again.url()), 'key 1 back to the Personal library');
  // opening a paper's screen and going Back
  await again.evaluate(() => window.__openDetailForTest(TESS.store.list({}).rows[0].id));
  await again.waitForTimeout(400);
  const views = () => again.evaluate(() => document.querySelectorAll('#views .view').length);
  const depth = await views();
  await again.goBack();
  await again.waitForTimeout(400);
  const after = await views();
  ok(after === depth - 1, 'Back closes the paper (' + depth + ' -> ' + after + ')');

  ok(!errors.length, 'no page errors: ' + errors.join(' | '));
  await browser.close();
  server.close();
  console.log('web-safety: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

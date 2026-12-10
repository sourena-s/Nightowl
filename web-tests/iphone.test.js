/*
 * The web version on an iPhone (Safari, and opened from the Home Screen) and that an iPad and a computer are left as they
 * were. Chromium with the iPhone's screen, touch, user agent and notch and home bar (Safari's engine itself needs
 * system libraries the test machine may lack): text fields at 16px so Safari does not zoom, sheets above the home bar,
 * the Add to Home Screen tip above the tabs and not over the top bar.
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');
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

  async function open(ctxOpts, notch, standalone) {
    const ctx = await browser.newContext(ctxOpts);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 503, body: 'offline in the test' }));
    if (standalone) await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    if (notch) { const s = await ctx.newCDPSession(page); try { await s.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } }); } catch (e) { /* older Chromium */ } }
    await page.goto(base); await page.waitForSelector('.view-folders', { timeout: 20000 }); await page.waitForTimeout(500);
    return { ctx, page, errors };
  }
  const box = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; }, sel);
  const fieldSize = (page) => page.evaluate(() => getComputedStyle(document.querySelector('.view:not(.is-hidden) input.search-input')).fontSize);
  async function sheetPadding(page) {
    await page.click('.view-folders:not(.is-hidden) .ribbon-menu'); await page.waitForTimeout(400);
    const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.sheet')).paddingBottom));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    return pad;
  }

  // ---- iPhone, in Safari
  let { ctx, page, errors } = await open({ ...devices['iPhone 15'] }, true, false);
  ok(await page.evaluate(() => document.documentElement.classList.contains('is-iphone') && !document.documentElement.classList.contains('is-standalone')), 'iPhone in Safari: is-iphone, not standalone');
  const tip = await box(page, '#web-banner.is-tip'), tabs = await box(page, '.tabbar'), top = await box(page, '.view-folders .ribbon-menu');
  ok(tip && tip.bottom <= tabs.top && tip.top > top.bottom, 'the Add to Home Screen tip sits above the tabs, clear of the top bar');
  await page.click('#web-banner .web-banner-close'); await page.waitForTimeout(200);
  ok(await fieldSize(page) === '16px', 'text fields are 16px (Safari does not zoom in)');
  ok(await sheetPadding(page) >= 34 + 14, 'a sheet keeps its last line above the home bar');
  ok(Math.round(top.top) >= 59, 'the top bar is below the notch');
  ok(Math.round(tabs.bottom - tabs.top) === 94, 'the tabs have room for the home bar');
  ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), 'nothing wider than the screen');
  ok(!errors.length, 'no errors: ' + errors.join(' | '));
  await page.reload(); await page.waitForSelector('.view-folders'); await page.waitForTimeout(400);
  ok(!(await page.$('#web-banner')), 'the tip is shown once');
  await ctx.close();

  // ---- iPhone, from the Home Screen
  ({ ctx, page, errors } = await open({ ...devices['iPhone 15'] }, true, true));
  ok(await page.evaluate(() => document.documentElement.classList.contains('is-standalone')), 'Home Screen: is-standalone');
  ok(!(await page.$('#web-banner')), 'Home Screen: no tip');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'day'));
  ok(await page.evaluate(() => getComputedStyle(document.body, '::before').backgroundColor) === 'rgb(0, 0, 0)', 'day theme: a dark strip behind the white clock');
  ok(!errors.length, 'no errors: ' + errors.join(' | '));
  await ctx.close();

  // ---- an iPad and a computer: as before
  for (const [name, opts] of [['iPad', { ...devices['iPad (gen 7)'] }], ['computer', { viewport: { width: 1440, height: 900 } }]]) {
    ({ ctx, page, errors } = await open(opts, false, false));
    ok(!(await page.evaluate(() => document.documentElement.classList.contains('is-iphone'))), name + ': no iPhone fixes');
    const b = await page.$('#web-banner'); if (b) { await page.click('#web-banner .web-banner-close'); await page.waitForTimeout(200); }
    ok(await fieldSize(page) === '15px', name + ': text fields as before');
    ok(await sheetPadding(page) === 14, name + ': sheets as before');
    if (name === 'computer') ok(await page.evaluate(() => document.body.classList.contains('is-wide')), 'computer: the wide layout');
    ok(!errors.length, name + ': no errors: ' + errors.join(' | '));
    await ctx.close();
  }

  await browser.close(); server.close();
  console.log('iphone: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();

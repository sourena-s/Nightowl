/*
 * The web version on each kind of device. Chromium with each device's screen, touch and user agent (Safari's engine
 * itself needs system libraries the test machine may lack), and an iPhone's notch and home bar.
 *  - iPhone: text fields at 16px so Safari does not zoom, sheets above the home bar, the Add to Home Screen tip once,
 *    above the tabs; from the Home Screen no tip, and a dark strip behind the clock in the day theme
 *  - iPad: the tablet layout, and the tip with the Share button at the top
 *  - Android phone: pointed once to the Android app; Chrome's own offer to add the page is not shown
 *  - Android tablet: the Add to Home screen tip, with an Add button when Chrome allows it
 *  - computer: a web page, no tip and no offer, the wide layout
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

  async function open(ctxOpts, notch, standalone, platform) {
    const ctx = await browser.newContext(ctxOpts);
    await ctx.addInitScript(() => { window.__noTourOffer = true; });   // no first-start tour offer here
    // a real iPad or tablet reports 5 touch points (Chromium's touch emulation says 1)
    if (platform) await ctx.addInitScript((p) => { Object.defineProperty(navigator, 'platform', { get: () => p }); Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }); }, platform);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 503, body: 'offline in the test' }));
    if (standalone) await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    if (notch) { const s = await ctx.newCDPSession(page); try { await s.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } }); } catch (e) { /* older Chromium */ } }
    await page.goto(base); await page.waitForSelector('.view-folders', { timeout: 20000 }); await page.waitForTimeout(500);
    return { ctx, page, errors };
  }
  const box = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; }, sel);
  const tipText = (page) => page.evaluate(() => { const e = document.querySelector('#web-banner.is-tip'); return e ? e.textContent : ''; });
  // what Chrome sends when the page could be added: Tesseract keeps it for its own Add button
  const offer = (page) => page.evaluate(() => {
    window.__asked = 0;
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__asked++; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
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
  ok(/tap Share, then Add to Home Screen/.test(await tipText(page)) && !/at the top/.test(await tipText(page)), 'iPhone: Share, then Add to Home Screen');
  await page.click('#web-banner .web-banner-close'); await page.waitForTimeout(200);
  ok(await fieldSize(page) === '16px', 'text fields are 16px (Safari does not zoom in)');
  ok(JSON.stringify(await page.evaluate(() => {
    const host = document.createElement('div'); document.body.appendChild(host);
    host.innerHTML = '<textarea class="input is-serif"></textarea><input class="input code-input"><input class="input org-chip-edit">';
    const sizes = [...host.children].map((e) => getComputedStyle(e).fontSize); host.remove(); return sizes;
  })) === JSON.stringify(['17px', '20px', '16px']), 'bigger fields keep their size (notes 17px, codes 20px); small ones become 16px');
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
  ok(await page.evaluate(() => { const st = getComputedStyle(document.body, '::before'); return st.backgroundColor === 'rgb(0, 0, 0)' && parseFloat(st.height) === 59; }), 'day theme: a dark strip, as tall as the notch, behind the white clock');
  ok(!errors.length, 'no errors: ' + errors.join(' | '));
  await ctx.close();

  // ---- someone who already saw the old iPhone tip: not again
  ({ ctx, page, errors } = await open({ ...devices['iPhone 15'] }, true, false));
  await page.evaluate(() => { localStorage.removeItem('tesseract.home_hint'); localStorage.setItem('tesseract.ios_hint', '1'); });
  await page.reload(); await page.waitForSelector('.view-folders'); await page.waitForTimeout(400);
  ok(!(await page.$('#web-banner')), 'the tip from before counts: not shown again');
  await ctx.close();

  // ---- Android phone: the Android app, not the web version on the Home screen
  ({ ctx, page, errors } = await open({ ...devices['Pixel 7'] }, false, false));
  ok(/Android app/.test(await tipText(page)), 'Android phone: pointed to the Android app');
  await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await page.locator('#web-banner button', { hasText: 'Get the Android app' }).click();
  ok(JSON.stringify(await page.evaluate(() => window.__opened)) === JSON.stringify(['https://github.com/sourena-s/Tesseract/releases/latest']), 'Get the Android app opens the release page');
  ok(await offer(page) === true && !(await page.$('.web-banner-add')), 'Android phone: Chrome\u2019s offer to add the page is not shown, and no Add button');
  ok(!(await page.evaluate(() => document.documentElement.classList.contains('is-iphone'))), 'Android phone: no iPhone fixes');
  ok(!errors.length, 'Android phone: no errors: ' + errors.join(' | '));
  await ctx.close();

  // ---- Android tablet: the tip, and Add once Chrome allows it
  ({ ctx, page, errors } = await open({ ...devices['Galaxy Tab S4'] }, false, false));
  ok(/browser\u2019s menu and tap Add to Home screen/.test(await tipText(page)), 'Android tablet: the Add to Home screen tip, for any browser');
  ok(await offer(page) === true, 'Android tablet: Chrome\u2019s own offer is held back');
  await page.waitForSelector('.web-banner-add', { timeout: 2000 }).catch(() => null);
  ok(!!(await page.$('#web-banner .web-banner-add')), 'and the tip gets an Add button');
  await page.click('#web-banner .web-banner-add'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => window.__asked) === 1 && !(await page.$('#web-banner')), 'Add asks Chrome once, then the tip goes');
  ok(!errors.length, 'Android tablet: no errors: ' + errors.join(' | '));
  await ctx.close();

  // ---- what the devices say today: iPadOS and an iPhone asking for the desktop site both say Macintosh
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  ({ ctx, page, errors } = await open({ userAgent: MAC, viewport: { width: 820, height: 1180 }, screen: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }, false, false, 'MacIntel'));
  ok(/tap Share at the top/.test(await tipText(page)) && !(await page.evaluate(() => document.documentElement.classList.contains('is-iphone'))), 'iPadOS (says Macintosh): the iPad tip, no iPhone fixes');
  ok(!(await page.evaluate(() => document.body.classList.contains('is-wide'))), 'iPadOS: the tablet layout, not the wide one');
  await ctx.close();
  ({ ctx, page, errors } = await open({ userAgent: MAC, viewport: { width: 393, height: 659 }, screen: { width: 393, height: 852 }, hasTouch: true, isMobile: true }, true, false, 'MacIntel'));
  ok(await page.evaluate(() => document.documentElement.classList.contains('is-iphone')) && /tap Share, then Add/.test(await tipText(page)), 'iPhone asking for the desktop site: still an iPhone');
  await ctx.close();
  // Chrome on a big Android tablet asks for the desktop site: Linux, a touch screen, no mouse
  ({ ctx, page, errors } = await open({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true }, false, false, 'Linux armv8l'));
  ok(/Add to Home screen/.test(await tipText(page)), 'Android tablet asking for the desktop site: the Home screen tip');
  ok(!(await page.evaluate(() => document.body.classList.contains('is-wide'))), 'and not the wide computer layout');
  const t = await box(page, '#web-banner.is-tip');
  ok(t && await page.evaluate(() => { const r = document.querySelector('#web-banner').getBoundingClientRect(); return Math.round(r.width) === 756; }), 'on a wide screen the tip is as wide as the column');
  await ctx.close();

  // ---- an iPad and a computer: layouts as before
  for (const [name, opts] of [['iPad', { ...devices['iPad (gen 7)'] }], ['computer', { viewport: { width: 1440, height: 900 } }]]) {
    ({ ctx, page, errors } = await open(opts, false, false));
    ok(!(await page.evaluate(() => document.documentElement.classList.contains('is-iphone'))), name + ': no iPhone fixes');
    if (name === 'iPad') ok(/tap Share at the top, then Add to Home Screen/.test(await tipText(page)), 'iPad: the Share button is at the top');
    if (name === 'computer') {
      ok(!(await page.$('#web-banner')), 'computer: no tip');
      ok(await offer(page) === true && !(await page.$('.web-banner-add')), 'computer: no offer to add the page');
    }
    const b = await page.$('#web-banner'); if (b) { await page.click('#web-banner .web-banner-close'); await page.waitForTimeout(200); }
    ok(await fieldSize(page) === '15px', name + ': text fields as before');
    ok(await sheetPadding(page) === 14, name + ': sheets as before');
    if (name === 'computer') ok(await page.evaluate(() => document.body.classList.contains('is-wide')), 'computer: the wide layout');
    ok(!errors.length, name + ': no errors: ' + errors.join(' | '));
    await ctx.close();
  }

  await browser.close(); server.close();
  console.log('devices: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();

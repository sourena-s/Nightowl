/*
 * The web version (docs/app, for iPhones and any browser): served over http as GitHub Pages does, with the stand-in
 * bridge (web/js/webbridge.js). The library is kept in the browser across reloads; PDFs open online; no on-phone AI.
 * Run: node web-tests/web.test.js
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'docs', 'app');
let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

(async () => {
  // the built pages must match the sources
  try { execFileSync('python3', [path.join(ROOT, 'tools', 'build_web.py'), '--check'], { stdio: 'pipe' }); passed++; }
  catch (e) { failed++; console.log('FAIL  docs/app is up to date: ' + String(e.stdout || e.message).trim()); }

  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/app\/?/, '/');
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(APP, p);
    if (!file.startsWith(APP) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/app/';

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 503, body: 'offline in the test' }));
  await page.goto(base);
  await page.waitForSelector('.view-folders', { timeout: 20000 });
  ok(await page.evaluate(() => document.documentElement.classList.contains('is-web') && window.Android.web === true), 'runs as the web version');
  eq(await page.evaluate(() => JSON.parse(window.Android.cloudState()).configured), true, 'the network is set up');

  // a paper, kept across a reload
  await page.evaluate(() => TESS.store.insert({ type: 'article', title: 'Owls hunting by ear', authors: ['Strix, Barbara'], year: 2025, journal: 'Brain', doi: '10.1/owl', tags: ['owls'], abstract: 'Barn owls hunt in darkness.' }));
  await page.evaluate(() => window.Android.__save());
  await page.reload();
  await page.waitForSelector('.view-folders', { timeout: 20000 });
  await page.waitForTimeout(300);
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view-folders .pcard-title')).map((n) => n.textContent)), ['Owls hunting by ear'], 'the library is kept in the browser');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view-folders .label-chip:not(.year-chip)')).map((n) => n.textContent)), ['owls'], 'with its tags');

  // PDFs open online; nothing is attached
  await page.locator('.pcard .pcard-title').first().click(); await page.waitForTimeout(400);
  eq(await page.locator('.pcard.is-open .pcard-pdf').textContent(), 'PDF', 'the PDF button opens the PDF online');
  ok(!(await page.$('.pcard .pcard-pdf.is-have')), 'no Open PDF (nothing is stored)');
  const popup = page.waitForEvent('popup', { timeout: 5000 }).catch(() => null);
  await page.click('.pcard.is-open .pcard-pdf');
  ok(await popup, 'a new tab opens for the PDF');

  // tools: no downloads folder; AI: no on-phone models
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(250);
  const menu = await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .action-label')).map((n) => n.textContent));
  ok(menu.indexOf('Organise keywords') >= 0, 'the Personal library menu');
  await page.locator('.sheet .action', { hasText: 'Export library and more' }).click(); await page.waitForTimeout(400);
  const tools = await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .tool-label, .view:not(.is-hidden) .action-label')).map((n) => n.textContent));
  ok(tools.indexOf('Downloads') < 0 && tools.indexOf('Back up the library') >= 0, 'no PDF folder; a plain backup: ' + tools.join(' | '));
  await page.evaluate(() => window.__tessBack()); await page.waitForTimeout(200);
  await page.evaluate(() => { const T = TESS.tagger; }); // the AI screen
  ok(await page.evaluate(() => JSON.parse(window.Android.localAiStatus()).supported === false), 'no AI on the phone');

  // following: checked when the page opens (offline here: it ends without new papers, and without errors)
  await page.evaluate(() => TESS.store.addFollow({ kind: 'journal', label: 'Brain', oa: 'filter=primary_location.source.id:S1', keywords: [] }));
  await page.evaluate(() => new Promise((res) => { window.Android.checkFeed(true); setTimeout(res, 1200); }));
  ok(await page.evaluate(() => TESS.store.follows().length === 1), 'a journal can be followed');

  // keeping the library on the web: the copy on your account (no folder in a browser), gzip in the browser
  const tools2 = await page.evaluate(() => { TESS.views.keepNow(true); return true; });
  ok(tools2, 'keeping runs in the browser');
  ok(await page.evaluate(() => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'), 'the browser can gzip the account copy');
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await fresh.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 503, body: 'offline in the test' }));
  const p2 = await fresh.newPage();
  await p2.goto(base);
  await p2.waitForSelector('.view-folders', { timeout: 20000 });
  await p2.waitForTimeout(300);
  eq(await p2.$$eval('.keeper .btn', (n) => n.map((e) => e.textContent)), ['From your Tesseract account'], 'an empty library on the web offers the copy on your account');
  await fresh.close();

  eq(errors, [], 'no page errors');
  await browser.close();
  server.close();
  console.log('web: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

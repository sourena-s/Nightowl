/* Shared Playwright set-up: opens the app's real index.html from disk (as the WebView does) with the mock bridge injected. */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const INDEX = 'file://' + path.join(ROOT, 'app', 'src', 'main', 'assets', 'www', 'index.html');

async function openApp(options) {
  options = options || {};
  const browser = options.browser || await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: options.width || 390, height: options.height || 844 },
    deviceScaleFactor: options.scale || 2, isMobile: true, hasTouch: true
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // sql.js declares initSqlJs with `var`; init scripts run in their own scope, so publish it explicitly
  await page.addInitScript({ content: fs.readFileSync(path.join(ROOT, 'node_modules', 'sql.js', 'dist', 'sql-asm.js'), 'utf8') + '\n;window.initSqlJs = initSqlJs;' });
  await page.addInitScript({ path: path.join(__dirname, 'mock-bridge.js') });
  await page.addInitScript(opts => {
    window.__owlBridgePromise = initSqlJs().then(SQL => { window.Android = createMockBridge(SQL, opts); });
  }, { night: options.night !== false, http: options.http || {}, cloud: options.cloud || null });
  if (options.cloudScript) await page.addInitScript({ content: options.cloudScript });
  await page.goto(INDEX);
  await page.waitForSelector('.view-folders', { timeout: 15000 });   // the app opens on the Private library
  if (!options.stayHome) {
    await goSearch(page, 'library');   // most tests start from Search, Papers
    await page.waitForSelector('.view-library:not(.is-hidden)', { timeout: 15000 });
  }
  return { browser, context, page, errors };
}

function fixture(name) { return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'); }

/** Simulate the native side delivering an event (a shared file, a picked PDF, ...). */
async function push(page, ev) { await page.evaluate(e => window.Android.__push(e), ev); }

/** The Search tab, set to Papers ('library') or Authors ('people'). */
async function goSearch(page, mode) {
  await page.click('.tab[data-root=search]');
  const b = await page.$('.view:not(.is-hidden) .search-mode button[data-mode=' + mode + ']:not(.is-on)');
  if (b) await b.click();
  await page.waitForSelector('.view-' + mode + ':not(.is-hidden)', { timeout: 5000 });
}

module.exports = { goSearch, openApp, fixture, push, ROOT };

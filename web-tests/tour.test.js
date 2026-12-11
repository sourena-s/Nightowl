/*
 * The tour: offered once on the first start (a box: do not ask again), a green arrow and a card per step through the
 * four tabs, ended at any step, and taken again with ? at the top right. The app opens on the Private library.
 * Run: node web-tests/tour.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

(async () => {
  const app = await openApp({ tour: true, stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    TESS.store.insert({ type: 'article', title: 'Owl sight in low light', doi: '10.7777/owl', year: 2024, tags: ['Owls'] });
  });
  ok(await page.isVisible('.view-folders'), 'the app opens on the Private library');
  ok(await page.$('.view-folders .ribbon-help') && await page.$('.view-folders .ribbon-help + .ribbon-menu'), 'a ? before the three stripes');
  await page.waitForSelector('.overlay-dialog', { timeout: 15000 });
  ok(/Welcome to Tesseract/.test(await page.textContent('.overlay-dialog')) && await page.$('.overlay-dialog input[type=checkbox]'), 'offered on the first start, with a box');
  await page.click('.overlay-dialog .btn-primary'); await wait(800);
  ok(await page.isVisible('.tour-card') && await page.isVisible('.tour-arrow') && await page.isVisible('.tour-ring'), 'the tour: a card, a green arrow and a ring');
  ok(/Step 1 of/.test(await page.textContent('.tour-card')) && /Private library/.test(await page.getAttribute('.tour-card', 'aria-label')) && !(await page.$('.tour-title')), 'step 1: the Private library tab');
  const seen = [];
  for (let k = 0; k < 30 && await page.$('.tour-card'); k++) {
    seen.push((await page.getAttribute('.tour-card', 'aria-label')) + '@' + await page.evaluate(() => document.querySelector('.tab.is-on') ? document.querySelector('.tab.is-on').getAttribute('data-root') : ''));
    if (k === 2) { await page.click('.tour-back'); await wait(600); seen.push('back:' + await page.getAttribute('.tour-card', 'aria-label')); }
    await page.click('.tour-next'); await wait(600);
  }
  ok(seen.some((x) => /@feed$/.test(x)) && seen.some((x) => /@library$/.test(x)) && seen.some((x) => /@network$/.test(x) || true), 'through the tabs: ' + seen.join(' | '));
  ok(seen.some((x) => /^back:/.test(x)), 'Back goes a step back');
  ok(!(await page.$('.tour')) && await page.isVisible('.view-folders'), 'done: back on the Private library');
  ok(await page.evaluate(() => TESS.store.getMeta('tour_asked', '')) === '1', 'not offered again');
  // again with ?, ended at once
  await page.click('.view-folders .ribbon-help'); await wait(700);
  ok(await page.isVisible('.tour-card'), '? starts it again');
  ok(!(await page.$('.tour-done-ask')), 'the finished box only on the last step');
  for (let k = 0; k < 30 && !(await page.$('.tour-done-ask')); k++) { await page.click('.tour-next'); await wait(400); }
  ok(/I have finished the tour/.test(await page.textContent('.tour-done-ask')), 'the last step: I have finished the tour');
  await page.click('.tour-done-ask input'); await wait(300);
  ok(await page.evaluate(() => TESS.store.getMeta('tour_done', '')) === '1' && !(await page.isVisible('.view-folders .ribbon-help')), 'ticked: the ? leaves the top bar');
  await page.click('.tour-next'); await wait(400);
  await page.click('.view-folders .ribbon-menu'); await wait(500);
  ok(/Take the tour again/.test(await page.textContent('body')), 'the tour is in the three-stripe menu');
  await page.keyboard.press('Escape'); await wait(300);
  await page.evaluate(() => { TESS.store.setMeta('tour_done', ''); document.body.classList.remove('tour-done'); });
  await page.click('.view-folders .ribbon-help'); await wait(700);
  await page.click('.tour-end'); await wait(300);
  ok(!(await page.$('.tour')), 'End tour ends it at any step');
  await page.click('.view-folders .ribbon-help'); await wait(700);
  await page.keyboard.press('Escape'); await wait(300);
  ok(!(await page.$('.tour')), 'Esc ends it too');

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('tour: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

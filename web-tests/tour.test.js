/*
 * The tour: offered once on the first start (a box: do not ask again). It runs on an example library of its own
 * (old scientists, keywords, Concepts, a reading logic and new papers), never on yours: a small green arrow and a card
 * per step through the four tabs, a bar showing how far along it is, and where something is typed, tapped or swiped
 * a line asking to try it, there and nowhere else. Ended at any step; taken again with ? at the top right, or, once
 * "I have finished the tour" is ticked, from the three-stripe menus. The app opens on the Personal library.
 * Run: node web-tests/tour.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp, dragFold } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

(async () => {
  const app = await openApp({ tour: true, stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    TESS.store.insert({ type: 'article', title: 'Owl sight in low light', doi: '10.7777/owl', year: 2024, tags: ['Owls'] });
  });
  const title = () => page.getAttribute('.tour-card', 'aria-label');
  const tried = () => page.evaluate(() => { const t = document.querySelector('.tour-try'); return t ? t.classList.contains('is-done') : null; });
  const next = async () => { await page.click('.tour-next'); await wait(700); };
  const mine = () => page.evaluate(() => JSON.stringify([TESS.store.stats().count, TESS.store.follows().length, TESS.store.concepts().length, TESS.store.feedItems(50).length,
    TESS.store.all().map((r) => r.title)]));
  async function swipe(sel, dx) {
    const b = await page.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 20 }; });
    await page.mouse.move(b.x, b.y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + dx * i / 10, b.y);
    await page.mouse.up(); await wait(500);
  }
  const before = await mine();

  ok(await page.isVisible('.view-folders'), 'the app opens on the Personal library');
  ok(/Personal library/.test(await page.textContent('.tab[data-root=folders]')), 'the first tab is the Personal library');
  ok(!(await page.$('.view-folders .lib-pick')), 'no My library button on the line');
  ok(!(await page.$('.view-folders .ribbon-help')), 'no ? in the top bar (the tour is in the menu)');
  await page.waitForSelector('.overlay-dialog', { timeout: 15000 });
  ok(/Welcome to Tesseract/.test(await page.textContent('.overlay-dialog')) && await page.$('.overlay-dialog input[type=checkbox]'), 'offered on the first start, with a box');
  await page.click('.overlay-dialog .btn-primary');
  await page.waitForSelector('.tour-card', { timeout: 15000 }); await wait(800);

  // ---- step 1: the examples, not your library
  ok(await page.isVisible('.tour-card') && await page.isVisible('.tour-arrow') && await page.isVisible('.tour-ring'), 'the tour: a card, a green arrow and a ring');
  ok(await title() === 'Personal library' && !(await page.$('.tour-title')) && !(await page.$('.tour-count')), 'step 1: the Personal library tab; no title and no step counter on the card');
  ok(/^Step 1 of \d+$/.test(await page.getAttribute('.tour-progress', 'aria-label')) && await page.isVisible('.tour-progress-fill'), 'a progress bar');
  const w1 = await page.$eval('.tour-progress-fill', (f) => f.getBoundingClientRect().width);
  ok(/examples/.test(await page.textContent('.tour-note')), 'says the papers are examples');
  const shownNow = await page.$$eval('.view-folders .pcard .pcard-title', (t) => t.map((x) => x.textContent));
  ok(shownNow.length >= 5 && /electrodynamics/.test(shownNow[0]) && !shownNow.some((t) => /Owl/.test(t)), 'the example papers, newest first, not yours: ' + shownNow.slice(0, 2));
  ok(await page.$eval('.view-folders .feed-boxes', (b) => b.getAttribute('aria-pressed')) === 'false', 'sorted by publication date to begin with');
  // nothing but the tour can be touched on a step that only shows
  await page.mouse.click(290, 800); await wait(300);
  ok(await page.isVisible('.view-folders') && !(await page.isVisible('.view-feed')), 'the rest of the screen waits (a tab tapped: nothing)');

  // ---- step 2: search, typed
  await next();
  ok(await title() === 'Search' && await tried() === false, 'step 2: search, with something to try');
  ok(await page.$eval('.tour-progress-fill', (f) => f.getBoundingClientRect().width) > w1, 'the bar moves on');
  await page.click('.view-folders .ribbon-search input'); await page.keyboard.type('Einstein'); await wait(900);
  ok(await tried() === true, 'typed: the line is ticked');
  ok(await title() === 'Search', 'typing letters does not move the tour');
  const found = await page.$$eval('.view-folders .pcard .pcard-title', (t) => t.length);
  ok(found === 2, 'the search finds the example papers: ' + found);

  // ---- step 3: the view switch
  await next();
  ok(await title() === 'Toggle view', 'step 3: the view');
  await page.click('.view-folders .feed-boxes'); await wait(600);
  ok(await tried() === true && await page.$('.view-folders .shelf-box'), 'tapped: in boxes, and ticked');
  await page.click('.tour-back'); await wait(700);
  ok(await title() === 'Search', 'Back goes a step back');
  await next();

  // ---- step 4: the topics, open
  await next();
  ok(await title() === 'Topics' && await page.isVisible('.view-folders .kw-pages'), 'step 4: the topics are open');
  const ringOn = await page.evaluate(() => { const a = document.querySelector('.tour-ring').getBoundingClientRect(), b = document.querySelector('.view-folders .kw-pages').getBoundingClientRect(); return Math.abs(a.top - b.top) < 12 && Math.abs(a.bottom - b.bottom) < 12; });
  ok(ringOn, 'the ring is around the topics');
  const chips = await page.$$eval('.view-folders .kw-page1 .label-chip', (c) => c.map((x) => x.textContent));
  ok(chips.join() === 'Neurodegeneration,Physics,Life sciences', 'the example Concepts: ' + chips);
  await page.locator('.view-folders .kw-page1 .label-chip', { hasText: 'Neurodegeneration' }).click(); await wait(600);
  ok(await tried() === true, 'a chip tapped: ticked');
  const neuro = await page.$$eval('.view-folders .pcard .pcard-title, .view-folders .shelf-cite', (t) => t.length);
  ok(neuro === 3, 'Neurodegeneration: its three papers (Alzheimer, Parkinson, ALS): ' + neuro);

  // ---- step 5: the timeline
  await next();
  ok(await title() === 'Timeline slider', 'step 5: the timeline');
  const tick = await page.locator('.view-folders .lib-span-tick', { hasText: '1 mo' }).boundingBox();
  await page.mouse.click(tick.x + tick.width / 2, tick.y + tick.height / 2); await wait(700);
  ok(await tried() === true, 'the timeline moved: ticked');

  // ---- step 6: the fold
  await next();
  ok(await title() === 'Screen split', 'step 6: the fold');
  await page.click('.view-folders .fold-handle .fold-btn'); await wait(600);
  ok(await page.$('.view-folders .labels-top.is-open'), 'a tap on the grip does not fold');
  await dragFold(page, '.view-folders', -1); await wait(600);
  ok(await tried() === true && !(await page.$('.view-folders .labels-top.is-open')), 'dragged up: folded, and ticked');

  // ---- step 7: a paper, tapped and swiped (the Third-person library step is gone)
  await next();
  ok(await title() === 'A paper box', 'step 7: a paper (no library chooser step)');
  ok(await page.$eval('.view-folders .feed-boxes', (b) => b.getAttribute('aria-pressed')) === 'false', 'one by one again for this step');
  await swipe('.view-folders .view-body .pcard', 160);
  ok(await page.$('.view-folders .view-body .pcard .pcard-share-chip') && await tried() === true, 'swiped right: a Share button, and ticked');
  await page.click('.view-folders .view-body .pcard .pcard-share-chip'); await wait(500);
  ok(await page.$('.sheet .pcard-panel'), 'Share: the share box');
  await page.click('.sheet .panel-share'); await wait(400);
  ok(/off during the tour/.test(await page.textContent('#toasts')), 'sharing is off during the tour');
  await page.click('.sheet .panel-done'); await wait(500);
  ok(!(await page.$('.sheet')) && !(await page.$('.view-folders .pcard.is-open')), 'Done: the box closes');
  await swipe('.view-folders .view-body .pcard', -160);
  ok(await page.$('.view-folders .pcard.is-doomed'), 'swiped left: marked to be removed');
  await page.click('.view-folders .pcard.is-doomed .pcard-head'); await wait(300);
  ok(!(await page.$('.view-folders .pcard.is-doomed')), 'tapped: kept');

  // ---- steps 8 to 11: the +, the menu, the Public library and its example papers
  await next();
  ok(await title() === 'Add papers' && await page.isVisible('.view-folders .lib-fab'), 'step 8: the + that adds papers');
  await next();
  ok(await title() === 'Menu', 'step 9: the menu');
  await next();
  ok(await title() === 'Public library' && await page.isVisible('.view-feed'), 'step 10: the Public library');
  await next();
  ok(await title() === 'A new paper', 'step 11: a new paper');
  const fresh = await page.$$eval('.view-feed .pcard .pcard-title', (t) => t.map((x) => x.textContent));
  ok(fresh.length === 7 && /quantum-mechanical/.test(fresh[0]), 'seven example new papers: ' + fresh[0]);
  await swipe('.view-feed .view-body .pcard', 160);
  ok(await page.$('.view-feed .pcard.is-copied') && await tried() === true, 'swiped right: saved (green), and ticked');
  await swipe('.view-feed .view-body .pcard:nth-of-type(2)', -160);
  ok(await page.$('.view-feed .pcard.is-low'), 'the second swiped left: out of scope');

  // ---- the Search tab: the reading logic of the examples
  await next();
  ok(await title() === 'Search' && await page.isVisible('.view-library'), 'step 12: the Search tab');
  await next();
  ok(await title() === 'Keywords' && await page.isVisible('.view-library .org-inline .org-cloud'), 'step 13: the Keywords subtab, with the examples\u2019 keywords');
  ok(/Neurodegeneration/.test(await page.textContent('.view-library .org-inline')), 'their Concepts there too');
  await next();
  ok(await title() === 'Authors', 'step 14: authors');
  const authors = await page.$$eval('.view-library .reading-row .logic-name', (n) => n.map((x) => x.textContent));
  ok(authors.join() === 'Albert Einstein,Alois Alzheimer,Galileo Galilei,Isaac Newton,Marie Curie', 'the example Reading authors: ' + authors);
  await next();
  ok(await title() === 'A Reading author' && await tried() === false, 'step 15: one of them, to try');
  await page.click('.view-library .reading-row .logic-name'); await wait(600);
  ok(await tried() === true && await page.$('.view-library .reading-row .logic-bell-on'), 'his name tapped: notifications on, ticked');
  await next();
  ok(await title() === 'Journals', 'step 16: journals');
  await next();
  ok(await title() === 'A Reading journal' && /Annalen der Physik/.test(await page.textContent('.view-library .reading-row')), 'step 17: an example journal');

  // ---- My network, and the end
  const seen = [];
  for (let k = 0; k < 10 && await page.$('.tour-card') && !(await page.$('.tour-done-ask')); k++) { await next(); seen.push(await title()); }
  ok(seen.join() === 'My network,Account,Help', 'then: ' + seen);
  ok(/I have finished the tour/.test(await page.textContent('.tour-done-ask')), 'the last step: I have finished the tour');
  await next();
  ok(!(await page.$('.tour')) && await page.isVisible('.view-folders'), 'done: back on the Personal library');
  ok(await page.evaluate(() => TESS.store.getMeta('tour_asked', '')) === '1', 'not offered again');
  // your own library is back, as it was: nothing of the examples in it, nothing of yours gone
  ok(await mine() === before, 'your library is untouched: ' + await mine());
  const back = await page.$$eval('.view-folders .pcard .pcard-title, .view-folders .shelf-cite', (t) => t.map((x) => x.textContent));
  ok(back.length === 1 && !back.some((t) => /electrodynamics/.test(t)), 'and it is what the Personal library shows: ' + back);

  // ---- again from the menu: the examples are made anew; ended at once
  async function tourFromMenu() {
    await page.click('.view-folders .ribbon-menu'); await wait(400);
    await page.locator('.sheet .action', { has: page.locator('.action-label', { hasText: /^Tour$/ }) }).click();
    await page.waitForSelector('.tour-card'); await wait(700);
  }
  await tourFromMenu();
  ok(await page.isVisible('.tour-card'), 'Tour in the menu starts it again');
  ok(!(await page.$('.tour-done-ask')), 'the finished box only on the last step');
  await page.click('.tour-end'); await wait(400);
  ok(!(await page.$('.tour')) && await mine() === before, 'End tour ends it at any step, your library back');
  await tourFromMenu();
  await page.keyboard.press('Escape'); await wait(400);
  ok(!(await page.$('.tour')), 'Esc ends it too');

  // ---- finished: the ? moves into the three-stripe menus
  await tourFromMenu();
  for (let k = 0; k < 30 && !(await page.$('.tour-done-ask')); k++) await next();
  await page.click('.tour-done-ask input'); await wait(300);
  ok(await page.evaluate(() => TESS.store.getMeta('tour_done', '')) === '1', 'ticked: kept in your own settings');
  await next();
  ok(!(await page.$('.view-folders .ribbon-help')), 'still no ? in the top bar');
  await page.click('.view-folders .ribbon-menu'); await wait(500);
  const menu = await page.textContent('#overlays');
  ok(/Take the tour again/.test(menu), 'the tour is in the three-stripe menu');
  ok(/Libraries/.test(menu), 'and so are the Libraries');

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('tour: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

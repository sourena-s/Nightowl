/*
 * Swiping a paper right, then sliding where the stars are: down sends it privately (with the stars chosen), up shares
 * it publicly (no stars); a moving arrow teaches the slide down the first few times. Holding a paper only chooses it
 * (no Send or Share there); the open paper has a pen (Edit) on the left of its PDF row; the paper's form starts with
 * the title, then Concepts (tapped: their keywords with tick boxes, in place), a line, then the other keywords.
 * Run: node web-tests/swipe-send.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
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
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } }
  } });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'Owl sight in low light', doi: '10.7777/owl', journal: 'Brain', year: 2024, authors: ['Noctua, A'], tags: ['Vision', 'Tau'], notes: 'Read the methods again.' });
    S.insert({ type: 'article', title: 'Tau seeds in cortex', doi: '10.7777/tau', journal: 'Neuron', year: 2023, authors: ['Strix, B'], tags: ['Tau'] });
    S.setConcepts([{ name: 'Disease', words: ['Tau', 'Amyloid'] }]);
    S.addTag && S.addTag('Amyloid');
  });
  // the network status loads (a member who can share and send)
  await page.click('.tab[data-root=network]'); await wait(1500);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  await page.click('.tab[data-root=library]'); await wait(300); await page.click('.tab[data-root=folders]'); await wait(800);
  await page.click('.view-folders .feed-boxes'); await wait(600);   // all papers, one under the other
  const card = (t) => page.locator('.view-folders .pcard', { hasText: t }).first();

  // a swipe with the mouse: right by `right` px, then down (dy > 0) or up
  async function swipe(t, right, dy, peek) {
    const b = await card(t).locator('.pcard-head').boundingBox();
    const x = b.x + 20, y = b.y + b.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x + right * i / 10, y);
    for (let i = 1; i <= 6; i++) await page.mouse.move(x + right, y + dy * i / 6);
    const seen = peek ? await peek() : null;
    await page.mouse.up(); await wait(500);
    return seen;
  }
  const under = (t) => () => card(t).locator('.swipe-under').evaluate((u) => ({ cls: u.className, word: u.querySelector('.swipe-word').textContent, lit: u.querySelectorAll('.swipe-star.is-on').length }));

  // ---- right only: two stars, the arrow down is moving (taught), letting go sets the stars
  const w = await page.evaluate(() => document.querySelector('.view-folders .pcard').clientWidth);
  const step = Math.max(48, w * 0.16);
  let u = await swipe('Owl sight', step * 2 + 10, 0, under('Owl sight'));
  ok(/is-teaching/.test(u.cls) && /can-slide/.test(u.cls), 'swiped right to stars: the arrow down moves, to teach the slide');
  ok(await page.evaluate(() => TESS.store.all({}).find((r) => r.doi === '10.7777/owl').priority) === 2, 'let go: the paper has two stars, as before');

  // ---- right, then down where the stars are: sent privately with those stars
  u = await swipe('Owl sight', step * 3 + 10, 60, under('Owl sight'));
  ok(/is-send/.test(u.cls) && u.word === 'Send privately' && u.lit === 3, 'slid down: Send privately, three stars lit');
  ok(await page.$('.overlay-sheet, .overlay-dialog') && /Send privately with \u2605\u2605\u2605/.test(await page.textContent('.overlay')), 'let go: who to send it to');
  ok(await page.evaluate(() => TESS.store.all({}).find((r) => r.doi === '10.7777/owl').priority) === 2, 'its own stars stay as they were');
  while (await page.$('.overlay')) { await page.keyboard.press('Escape'); await wait(200); }

  // ---- right, then up: shared publicly, no stars
  u = await swipe('Tau seeds', step * 2 + 10, -60, under('Tau seeds'));
  ok(/is-share/.test(u.cls) && u.word === 'Share publicly' && u.lit === 0, 'slid up: Share publicly, no stars lit');
  ok(/followers/.test(await page.textContent('.overlay-dialog')), 'let go: shared with your followers (Add a note?)');
  await page.locator('.overlay-dialog button', { hasText: 'Share without a note' }).click(); await wait(500);
  const shared = await page.evaluate(() => window.Android.__net.shares.filter((x) => x.doi === '10.7777/tau'));
  ok(shared.length === 1 && shared[0].stars === undefined, 'shared publicly, carrying no stars');
  ok(await page.evaluate(() => TESS.store.all({}).find((r) => r.doi === '10.7777/tau').priority || 0) === 0, 'and the paper\u2019s stars are untouched');

  // ---- the arrow stops teaching once the slide down was used
  u = await swipe('Tau seeds', step + 10, 0, under('Tau seeds'));
  ok(!/is-teaching/.test(u.cls), 'after a slide down, no more moving arrow');

  // ---- holding chooses the paper: no Send or Share buttons on it
  const head = await card('Tau seeds').locator('.pcard-head').boundingBox();
  await page.mouse.move(head.x + 30, head.y + 15); await page.mouse.down(); await wait(700); await page.mouse.up(); await wait(400);
  ok(await page.$('.view-folders.is-picking') && !(await page.$('.pick-side, .pick-big')), 'held: chosen, with no Send or Share buttons');
  await page.keyboard.press('Escape'); await wait(300);
  while (await page.$('.view-folders.is-picking')) { await page.click('.pick-bar .icon-btn'); await wait(300); }

  // ---- the open paper: a pen on the left of its PDF row, opening the form
  await card('Owl sight').locator('.pcard-title').click(); await wait(500);
  const pen = card('Owl sight').locator('.pcard-edit');
  ok(await pen.isVisible(), 'open paper: a pen is shown');
  const pb = await pen.boundingBox(), cb = await card('Owl sight').boundingBox();
  ok(pb && pb.x < cb.x + cb.width / 3, 'on the left of the row');
  const nb = await card('Owl sight').locator('.pv-note-text, .pcard-quill').first().evaluate((n) => getComputedStyle(n).fontFamily);
  await pen.click(); await wait(600);

  // ---- the form: title first, Concepts, a line, the keywords in no Concept, then Kind
  const order = await page.evaluate(() => [...document.querySelectorAll('.view:not(.is-hidden) .form > *')].map((n) => n.matches('hr') ? 'line' : (n.querySelector('.field-label') || {}).textContent || n.tagName));
  ok(order[0] === 'Title' && order[1] === 'Concepts' && order[2] === 'line' && order[3] === 'Keywords' && order[4] === 'Kind', 'form order: ' + order.slice(0, 5).join(', '));
  const kw = await page.textContent('.view:not(.is-hidden) .edit-tag-cloud:not(.edit-concepts)');
  ok(/Vision/.test(kw) && !/Tau|Amyloid/.test(kw), 'Keywords: only those in no Concept');
  await page.locator('.concept-chip', { hasText: 'Disease' }).click(); await wait(300);
  ok(await page.$('.concept-drop') && /Amyloid/.test(await page.textContent('.concept-drop')) && await page.locator('.concept-drop label', { hasText: 'Tau' }).locator('input').isChecked(), 'Concept tapped: its keywords in place, Tau ticked');
  await page.locator('.concept-drop label', { hasText: 'Amyloid' }).locator('input').check(); await wait(200);
  await page.locator('.view:not(.is-hidden) button', { hasText: 'Save changes' }).click(); await wait(500);
  const tags = await page.evaluate(() => TESS.store.all({}).find((r) => r.doi === '10.7777/owl').tags);
  ok(tags.indexOf('Amyloid') >= 0 && tags.indexOf('Tau') >= 0 && tags.indexOf('Disease') < 0, 'saved: the keywords ticked, no Concept on the paper: ' + tags.join(', '));

  // ---- the note in the paper's font
  const tf = await page.evaluate(() => getComputedStyle(document.querySelector('.pcard-title')).fontFamily);
  ok(!/serif/i.test(nb) || /sans/i.test(nb) || nb === tf, 'the note is in the paper\u2019s font: ' + nb);

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('swipe-send: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

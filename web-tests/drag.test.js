/*
 * Personal library: while choosing, a chosen paper held and dragged onto a label on top gives every chosen paper
 * that label (and, when one label was switched on, takes them off it). Run: node web-tests/drag.test.js
 */
'use strict';
const path = require('path');
const { openApp, goSearch } = require('./harness');

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const settle = (page, ms) => page.waitForTimeout(ms || 250);
const tagsOf = (page, title) => page.evaluate((t) => TESS.store.all({}).filter((r) => r.title === t)[0].tags, title);

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const add = (title, tags) => TESS.store.insert({ type: 'article', title: title, authors: ['Noctua, Athene'], year: 2024, tags: tags, keywords: [], abstract: '' });
    add('Alpha one', ['alpha']); add('Alpha two', ['alpha']); add('Beta one', ['beta']); add('Loose one', []);
  });
  await goSearch(page, 'library'); await page.click('.tab[data-root=folders]'); await settle(page);

  const label = (name) => page.locator('.view-folders .label-chip', { hasText: new RegExp('^' + name + '$') });
  const card = (title) => page.locator('.view-folders .pcard', { hasText: title }).first();
  async function center(loc) { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
  async function holdAndDrag(title, target, hold) {
    const from = await center(card(title));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.waitForTimeout(hold || 650);
    const to = await center(label(target));
    await page.mouse.move(from.x + 12, from.y + 12, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 10 });
  }

  // with "alpha" switched on, a paper dragged onto "beta" moves there
  await label('alpha').click(); await settle(page);
  await holdAndDrag('Alpha one', 'beta');
  ok(await page.isVisible('.drag-ghost'), 'a ghost follows the pointer');
  ok(await label('beta').evaluate((n) => n.classList.contains('is-drop')), 'the label under it is marked');
  await page.screenshot({ path: path.join(__dirname, 'out', 'drag.png') });
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Alpha one'), ['beta'], 'moved from alpha to beta');
  eq(await tagsOf(page, 'Alpha two'), ['alpha'], 'others untouched');
  ok((await page.textContent('#toasts')).indexOf('1 paper moved to \u201cbeta\u201d') >= 0, 'confirmed');
  ok(!(await page.isVisible('.pick-bar')), 'choosing ended');
  ok(!(await page.$('.drag-ghost')), 'ghost removed');
  await page.click('#toasts button');
  await settle(page, 300);
  eq(await tagsOf(page, 'Alpha one'), ['alpha'], 'undo puts it back');

  // with no label switched on, dragging adds the label
  await label('alpha').click(); await settle(page);
  await holdAndDrag('Loose one', 'beta');
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Loose one'), ['beta'], 'an unlabelled paper gets the label');
  await holdAndDrag('Alpha two', 'beta');
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Alpha two'), ['alpha', 'beta'], 'with no label switched on, the label is added and the others kept');

  // dropping on a label the paper already has does nothing
  await holdAndDrag('Beta one', 'beta');
  eq(await label('beta').evaluate((n) => n.classList.contains('is-drop')), false, 'no drop on a label it already has');
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Beta one'), ['beta'], 'unchanged');

  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('drag: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

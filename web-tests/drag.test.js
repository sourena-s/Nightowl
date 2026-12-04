/*
 * Private library: while choosing, a chosen paper held and dragged carries every chosen paper to another shelf.
 * Run: node web-tests/drag.test.js
 */
'use strict';
const path = require('path');
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const settle = (page, ms) => page.waitForTimeout(ms || 250);
const tagsOf = (page, title) => page.evaluate((t) => OWL.store.all({}).filter((r) => r.title === t)[0].tags, title);

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const add = (title, tags) => OWL.store.insert({ type: 'article', title: title, authors: ['Noctua, Athene'], year: 2024, tags: tags, keywords: [], abstract: '' });
    add('Alpha one', ['alpha']); add('Alpha two', ['alpha']); add('Beta one', ['beta']); add('Loose one', []); add('Loose two', []);
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await settle(page);

  const shelf = (name) => page.locator('.view-folders .shelf', { has: page.locator('.plate-name', { hasText: new RegExp('^' + name + '$') }) });
  const book = (title) => page.locator('.view-folders .book', { hasText: title }).first();
  async function center(loc) { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
  async function holdAndDrag(title, target, hold) {
    const from = await center(book(title));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.waitForTimeout(hold || 650);
    const to = await center(shelf(target).locator('.plank'));
    await page.mouse.move(from.x + 12, from.y + 12, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 10 });
    return to;
  }

  // hold to start choosing and keep holding: moving carries the paper
  await holdAndDrag('Alpha one', 'beta');
  ok(await page.isVisible('.drag-ghost'), 'a ghost follows the pointer');
  ok(await shelf('beta').evaluate((n) => n.classList.contains('is-drop')), 'the shelf under it is marked');
  eq(await shelf('alpha').evaluate((n) => n.classList.contains('is-drop')), false, 'the shelf it came from is not');
  await page.screenshot({ path: path.join(__dirname, 'out', 'drag.png') });
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Alpha one'), ['beta'], 'moved onto beta and off alpha');
  eq(await tagsOf(page, 'Alpha two'), ['alpha'], 'others untouched');
  ok((await page.textContent('#toasts')).indexOf('1 paper moved to \u201cbeta\u201d') >= 0, 'confirmed');
  ok(!(await page.isVisible('.pick-bar')), 'choosing ended');
  ok(!(await page.$('.drag-ghost')), 'ghost removed');

  // undo
  await page.click('#toasts button');
  await settle(page, 300);
  eq(await tagsOf(page, 'Alpha one'), ['alpha'], 'undo puts it back');

  // two chosen papers travel together; the second hold starts the drag
  await page.mouse.move(0, 0);
  const a1 = await center(book('Alpha one'));
  await page.mouse.move(a1.x, a1.y); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  await settle(page, 200);
  await book('Alpha two').click();
  await settle(page, 200);
  eq(await page.textContent('.pick-count'), '2 selected', 'two chosen');
  await holdAndDrag('Alpha two', 'beta', 400);
  await page.mouse.up();
  await settle(page, 300);
  eq([await tagsOf(page, 'Alpha one'), await tagsOf(page, 'Alpha two')], [['beta'], ['beta']], 'both moved');

  // dropping on the shelf they are already on does nothing
  const b1 = await center(book('Beta one'));
  await page.mouse.move(b1.x, b1.y); await page.mouse.down(); await page.waitForTimeout(650);
  const same = await center(shelf('beta').locator('.plank'));
  await page.mouse.move(b1.x + 14, b1.y + 14, { steps: 3 });
  await page.mouse.move(same.x, same.y, { steps: 6 });
  eq(await shelf('beta').evaluate((n) => n.classList.contains('is-drop')), false, 'no drop target on its own shelf');
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Beta one'), ['beta'], 'unchanged');

  // a loose paper dragged onto a shelf gets its tag
  await page.keyboard.press('Escape');
  await page.evaluate(() => { while (window.__owlBack()) { /* leave choosing */ } });
  await settle(page, 200);
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await settle(page, 300);
  await holdAndDrag('Loose one', 'beta');
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Loose one'), ['beta'], 'untagged paper shelved by dragging');

  // dropping on Untagged takes the paper off the shelf it was chosen on
  await holdAndDrag('Loose one', 'Untagged');
  await page.mouse.up();
  await settle(page, 300);
  eq(await tagsOf(page, 'Loose one'), [], 'dropped on Untagged: off its shelf');

  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('drag: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

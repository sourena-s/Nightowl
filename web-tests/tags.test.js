/*
 * Personal library: holding the labels area edits the tags (rename, merge, delete, new); the PDF button and My note in
 * a paper's corner; a PDF that is gone from the phone; Change tags while choosing. Run: node web-tests/tags.test.js
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const settle = (page, ms) => page.waitForTimeout(ms || 250);
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);
const counts = (page) => page.evaluate(() => TESS.store.tagCounts().map((t) => t.tag + ':' + t.count));
async function hold(page, box) {
  await page.mouse.move(box.x + box.width - 12, box.y + 12);
  await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  await settle(page, 300);
}

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const add = (title, tags, x) => TESS.store.insert(Object.assign({ type: 'article', title: title, authors: ['Noctua, Athene'], year: 2024, tags: tags, journal: 'Brain' }, x || {}));
    add('Alpha one', ['alpha', 'gamma'], { doi: '10.1/a', notes: 'Read again' });
    add('Alpha two', ['alpha'], { doi: '10.1/b' });
    add('Beta one', ['beta']);
    const id = add('With a PDF', ['beta'], { doi: '10.1/c' });
    window.Android.__addFile('c.pdf', 1000);
    TESS.store.setPdf(id, 'c.pdf', 'c.pdf', 1000);
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await settle(page, 400);

  // ---- the corner of a paper box
  const corner = (t) => page.locator('.pcard', { hasText: t }).locator('.pcard-corner');
  const shown = (t) => corner(t).evaluate((n) => Array.from(n.children).filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.textContent));
  eq(await shown('Alpha one'), ['My note'], 'closed: My note; Find PDF waits for the open paper');
  eq(await shown('With a PDF'), ['PDF'], 'closed: PDF when there is one');
  eq(await shown('Beta one'), [], 'closed, no note, no PDF: nothing');
  await page.locator('.pcard', { hasText: 'Alpha one' }).locator('.pcard-title').click(); await settle(page, 350);
  eq(await shown('Alpha one'), ['Find PDF', 'My note'], 'open: Find PDF, then My note');
  await page.locator('.pcard', { hasText: 'Beta one' }).locator('.pcard-title').click(); await settle(page, 350);
  eq(await shown('Beta one'), ['Attach PDF', 'Write a note'], 'open, no note and nothing to look it up by: Attach PDF, Write a note');
  await page.locator('.pcard', { hasText: 'Beta one' }).locator('.pcard-title').click(); await settle(page, 350);
  eq(await corner('With a PDF').evaluate((n) => { const card = n.closest('.pcard'), b = card.getBoundingClientRect(), t = card.querySelector('.pcard-tags').getBoundingClientRect(), p = n.querySelector('.pcard-pdf').getBoundingClientRect(); return [Math.round(b.right - p.right) <= 8, p.top >= t.bottom - 1]; }), [true, true], 'the PDF sits on the right, in a row of its own under the tags');
  eq(await corner('With a PDF').locator('.pcard-pdf').textContent(), 'PDF', 'PDF when there is one');
  eq(await page.evaluate(() => { const a = document.querySelector('.pcard-pdf').getBoundingClientRect(), b = document.querySelector('.pcard-note').getBoundingClientRect(); return [Math.round(a.height), Math.round(b.height)]; }), [20, 20], 'the PDF button has the height of My note');
  await corner('With a PDF').locator('.pcard-pdf').click(); await settle(page);
  ok((await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'openPdf').length)) === 1, 'Open PDF opens it');
  await page.evaluate(() => window.Android.deleteFile('c.pdf'));
  await corner('With a PDF').locator('.pcard-pdf').click(); await settle(page, 400);
  eq(await page.evaluate(() => TESS.store.all({}).filter((r) => r.title === 'With a PDF')[0].pdf), '', 'a PDF gone from the phone is forgotten');
  eq(await corner('With a PDF').locator('.pcard-pdf').textContent(), 'Find PDF', 'and the paper offers Find PDF again');
  await page.evaluate(() => { while (window.__tessBack()) { /* close */ } });
  await settle(page);

  // ---- choosing: no Move, Change tags instead
  const card = await page.locator('.pcard', { hasText: 'Alpha two' }).boundingBox();
  await page.mouse.move(card.x + 30, card.y + 12); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); await settle(page);
  ok(await page.isVisible('.pick-bar'), 'choosing');
  eq(await page.$$eval('.pick-move', (n) => n.length), 0, 'no Move');
  eq(await page.locator('.pcard', { hasText: 'Alpha two' }).locator('.ltag-tool').allTextContents(), ['Edit'], 'Edit after the tags');
  ok(!(await page.locator('.pcard', { hasText: 'Alpha two' }).locator('.pcard-corner').isVisible()), 'the corner buttons step aside');
  await page.click('.pick-bar .icon-btn'); await settle(page);
  ok(!(await page.locator('.ltag-tool').first().isVisible()), 'Edit only while choosing');

  // ---- tags are edited in Organise tags only: holding the labels area does nothing
  await hold(page, await page.locator('.labels-top').boundingBox());
  ok(!(await page.$('.labels-top.is-editing')) && !(await page.$('.edit-x')), 'no editing in the labels area');
  eq(await counts(page), ['alpha:2', 'beta:2', 'gamma:1'], 'tags unchanged');

  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('tags: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

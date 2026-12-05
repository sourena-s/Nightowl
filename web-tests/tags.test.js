/*
 * Private library: holding the labels area edits the tags (rename, merge, delete, new); the PDF button and My note in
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
const counts = (page) => page.evaluate(() => OWL.store.tagCounts().map((t) => t.tag + ':' + t.count));
async function hold(page, box) {
  await page.mouse.move(box.x + box.width - 12, box.y + 12);
  await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  await settle(page, 300);
}

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const add = (title, tags, x) => OWL.store.insert(Object.assign({ type: 'article', title: title, authors: ['Noctua, Athene'], year: 2024, tags: tags, journal: 'Brain' }, x || {}));
    add('Alpha one', ['alpha', 'gamma'], { doi: '10.1/a', notes: 'Read again' });
    add('Alpha two', ['alpha'], { doi: '10.1/b' });
    add('Beta one', ['beta']);
    const id = add('With a PDF', ['beta'], { doi: '10.1/c' });
    window.Android.__addFile('c.pdf', 1000);
    OWL.store.setPdf(id, 'c.pdf', 'c.pdf', 1000);
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await settle(page, 400);

  // ---- the corner of a paper box
  const corner = (t) => page.locator('.pcard', { hasText: t }).locator('.pcard-corner');
  const shown = (t) => corner(t).evaluate((n) => Array.from(n.children).filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.textContent));
  eq(await shown('Alpha one'), ['My note'], 'closed: My note; Find PDF waits for the open paper');
  eq(await shown('With a PDF'), ['Open PDF'], 'closed: Open PDF when there is one');
  eq(await shown('Beta one'), [], 'closed, no note, no PDF: nothing');
  await page.locator('.pcard', { hasText: 'Alpha one' }).locator('.pcard-title').click(); await settle(page, 350);
  eq(await shown('Alpha one'), ['My note', 'Find PDF'], 'open: My note, then Find PDF');
  await page.locator('.pcard', { hasText: 'Beta one' }).locator('.pcard-title').click(); await settle(page, 350);
  eq(await shown('Beta one'), ['Add note', 'Attach PDF'], 'open, no note and nothing to look it up by: Add note, Attach PDF');
  await page.locator('.pcard', { hasText: 'Beta one' }).locator('.pcard-title').click(); await settle(page, 350);
  eq(await page.evaluate(() => { const c = document.querySelector('.pcard-corner .pcard-pdf').getBoundingClientRect(), b = document.querySelector('.pcard-corner .pcard-pdf').closest('.pcard').getBoundingClientRect(); return [Math.round(b.right - c.right) <= 8, Math.round(b.bottom - c.bottom) <= 8]; }), [true, true], 'the corner buttons sit in the corner');
  eq(await corner('With a PDF').locator('.pcard-pdf').textContent(), 'Open PDF', 'Open PDF when there is one');
  eq(await page.evaluate(() => { const a = document.querySelector('.pcard-pdf').getBoundingClientRect(), b = document.querySelector('.pcard-note').getBoundingClientRect(); return [Math.round(a.height), Math.round(b.height)]; }), [20, 20], 'the PDF button has the height of My note');
  await corner('With a PDF').locator('.pcard-pdf').click(); await settle(page);
  ok((await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'openPdf').length)) === 1, 'Open PDF opens it');
  await page.evaluate(() => window.Android.deleteFile('c.pdf'));
  await corner('With a PDF').locator('.pcard-pdf').click(); await settle(page, 400);
  eq(await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'With a PDF')[0].pdf), '', 'a PDF gone from the phone is forgotten');
  eq(await corner('With a PDF').locator('.pcard-pdf').textContent(), 'Find PDF', 'and the paper offers Find PDF again');
  await page.evaluate(() => { while (window.__owlBack()) { /* close */ } });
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

  // ---- hold the labels to edit them
  await hold(page, await page.locator('.labels-top').boundingBox());
  ok(await page.isVisible('.labels-top.is-editing'), 'holding the labels area starts editing');
  eq(await texts(page, '.edit-name'), ['alpha', 'beta', 'gamma'], 'every tag, with a delete button');
  eq(await page.$$eval('.edit-x', (n) => n.length), 3, 'delete buttons');
  ok(await page.isVisible('.edit-new'), 'New tag');
  await page.locator('.edit-name', { hasText: /^gamma$/ }).click(); await settle(page);
  eq(await page.evaluate(() => document.querySelector('.sheet .btn-primary').textContent), 'Rename', 'renaming');
  await page.fill('.sheet input', 'Gamma rays');
  await page.click('.sheet .btn-primary'); await settle(page);
  eq(await counts(page), ['alpha:2', 'beta:2', 'Gamma rays:1'], 'renamed on its paper');
  await page.locator('.edit-name', { hasText: /^Gamma rays$/ }).click(); await settle(page);
  await page.fill('.sheet input', 'ALPHA');
  eq(await page.evaluate(() => document.querySelector('.sheet .btn-primary').textContent), 'Merge', 'typing an existing name merges');
  await page.click('.sheet .btn-primary'); await settle(page);
  eq(await counts(page), ['alpha:2', 'beta:2'], 'merged into alpha');
  eq(await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'Alpha one')[0].tags), ['alpha'], 'once on the paper');
  await page.click('.edit-new'); await settle(page);
  await page.fill('.sheet input', 'delta');
  await page.click('.sheet .btn-primary'); await settle(page);
  eq(await texts(page, '.edit-name'), ['alpha', 'beta', 'delta'], 'a new tag, with no papers yet');
  await page.locator('.edit-name', { hasText: /^beta$/ }).click(); await settle(page);
  await page.locator('.sheet .label-chip', { hasText: /^delta$/ }).click(); await settle(page);
  eq(await counts(page), ['alpha:2', 'delta:2'], 'merging by tapping the other tag');
  await page.locator('.edit-chip', { hasText: 'delta' }).locator('.edit-x').click(); await settle(page);
  await page.click('.dialog .btn-danger, .dialog .btn-primary'); await settle(page);
  eq(await counts(page), ['alpha:2'], 'deleted');
  eq(await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'Beta one')[0].tags), [], 'the paper stays, without the tag');
  await page.click('.edit-done'); await settle(page);
  ok(!(await page.isVisible('.labels-top.is-editing')), 'Done ends editing');
  eq(await texts(page, '.view-folders .labels-top .label-chip:not(.year-chip)'), ['alpha'], 'the labels as before');
  await hold(page, await page.locator('.labels-top').boundingBox());
  await page.evaluate(() => window.__owlBack());
  await settle(page);
  ok(!(await page.isVisible('.labels-top.is-editing')), 'back ends editing too');

  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('tags: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

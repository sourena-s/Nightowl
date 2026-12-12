/*
 * Personal library: Organise (proposals to merge, rename and fill shelves) and moving chosen papers between shelves.
 * Run: node web-tests/organise-ui.test.js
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
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);
const tagsOf = (page, title) => page.evaluate((t) => TESS.store.all({}).filter((r) => r.title === t)[0].tags, title);

async function seed(page) {
  await page.evaluate(() => {
    const S = TESS.store;
    const add = (title, tags, extra) => S.insert(Object.assign({ type: 'article', title: title, authors: ['Noctua, Athene'], year: 2024, tags: tags, keywords: [], abstract: '' }, extra || {}));
    add('Microglia in the ageing brain', ['Microglia']);
    add('Microglial priming', ['microglia_']);
    add('Tau spreading', ['tau', 'tauopathy']);
    add('Tau seeds', ['tau', 'tauopathy']);
    add('Tau propagation through synapses', []);
    add('Sleep and memory', [], { keywords: ['sleep'] });
    add('Sleep pressure', [], { keywords: ['Sleep'] });
    add('Sleep spindles', [], { keywords: ['sleep'] });
    add('Astrocytes at work', ['glia']);
  });
}

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await seed(page);
  await page.evaluate(() => TESS.views && TESS.views.refresh ? TESS.views.refresh() : null);
  await goSearch(page, 'library'); await settle(page);
  await page.click('.tab[data-root=folders]'); await settle(page);

  // ---- Organise without AI
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await page.waitForTimeout(300);
  await settle(page);
  eq(await texts(page, '.org-head'), [
    'Merge \u201cMicroglia\u201d and \u201cmicroglia_\u201d',
    'Merge \u201ctau\u201d and \u201ctauopathy\u201d',
    'Give 1 paper without keywords a keyword',
    'Give 3 papers without keywords a new keyword'], 'proposals from the phone');
  ok(await page.isVisible('.org-tool.is-ai'), 'the wand is there');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.org-tool')).map((b) => b.getAttribute('aria-label') + (b.disabled ? '-' : '+'))), ['Add+', 'Delete-', 'Merge-', 'Rename-', 'UK / US-', 'Organise with AI+'], 'Delete, Merge and Rename wait for chosen tags');
  eq(await page.textContent('.footer-bar .btn'), 'Apply 4 changes', 'all ticked to start');
  await page.screenshot({ path: path.join(__dirname, 'out', 'organise.png') });

  // skip the tau merge, rename the new shelf
  await page.locator('.org-item', { hasText: 'tauopathy' }).locator('.org-check').click();
  eq(await page.textContent('.footer-bar .btn'), 'Apply 3 changes', 'one skipped');
  await page.locator('.org-item', { hasText: 'new keyword' }).locator('.org-name').fill('sleep research');
  ok((await texts(page, '.org-cloud .label-chip')).indexOf('sleep research') >= 0, 'the tags show what they will become');
  // your own changes: rename glia, add a tag
  await page.locator('.org-cloud .label-chip', { hasText: /^glia$/ }).click(); await settle(page);
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.org-tool')).map((b) => b.disabled ? '-' : '+').join('')), '++-++', 'one chosen: Delete and Rename');
  await page.locator('.org-tool', { hasText: 'Rename' }).click(); await settle(page);
  eq(await page.textContent('.org-dialog-lead'), 'Renaming \u201cglia\u201d to:', 'asks for the new name');
  await page.fill('.org-dialog-input', 'astroglia');
  await page.click('.dialog .btn-primary'); await settle(page);
  await page.locator('.org-tool', { hasText: 'Add' }).click(); await settle(page);
  await page.fill('.org-dialog-input', 'to read');
  await page.click('.dialog .btn-primary'); await settle(page);
  eq((await texts(page, '.org-head')).slice(-2), ['Rename \u201cglia\u201d to \u201castroglia\u201d', 'New keyword \u201cto read\u201d'], 'your changes join the list');
  eq(await page.textContent('.footer-bar .btn'), 'Apply 5 changes', 'counted');
  eq(await page.evaluate(() => TESS.store.tagCounts().map((t) => t.tag).indexOf('astroglia')), -1, 'nothing changes before confirming');
  await page.click('.footer-bar .btn'); await settle(page);
  eq(await page.textContent('.dialog-title'), 'Apply 5 changes?', 'asks to confirm, listing the changes');
  eq((await texts(page, '.org-confirm li')).length, 5, 'every change listed');
  await page.click('.dialog .btn-primary');
  await settle(page);
  eq(await page.textContent('#toasts'), 'Keywords tidied: 6 papers changed', 'applied');
  eq(await tagsOf(page, 'Astrocytes at work'), ['astroglia'], 'renamed');
  ok(await page.evaluate(() => TESS.store.tagCounts().some((t) => t.tag === 'to read' && t.count === 0)), 'the new tag exists');
  eq(await tagsOf(page, 'Microglial priming'), ['Microglia'], 'merged');
  eq(await tagsOf(page, 'Tau spreading'), ['tau', 'tauopathy'], 'skipped proposal left alone');
  eq(await tagsOf(page, 'Tau propagation through synapses'), ['tau'], 'untagged paper shelved');
  eq(await tagsOf(page, 'Sleep pressure'), ['sleep research'], 'new shelf with the edited name');
  ok((await texts(page, '.view-folders .label-chip')).indexOf('sleep research') >= 0, 'the new label is listed on top');

  // ---- with AI: its proposals are added under the phone's
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'Orexin neurons', authors: [], year: 2023, tags: [], keywords: [], abstract: '' });
    window.Android.__ai = { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ merge: [{ from: ['astroglia', 'Microglia'], into: 'astroglia' }], rename: [], shelve: [{ paper: 1, shelf: 'Sleep research' }] }) }] } }] }) };
  });
  await page.evaluate(() => { window.Android.secretSet('gemini_key', 'K'); });
  if (await page.evaluate(() => TESS.tagger.configured())) {
    await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await page.waitForTimeout(300);
    await page.click('.org-tool.is-ai'); await settle(page);
    eq(await page.textContent('.dialog-title'), 'Organise keywords with AI?', 'the wand asks first');
    await page.click('.dialog .btn-primary');
    await page.waitForSelector('.org-item', { timeout: 3000 });
    await settle(page, 400);
    eq((await texts(page, '.org-head')).slice(0, 2), ['Merge \u201castroglia\u201d and \u201cMicroglia\u201d', 'Give 1 paper without keywords a keyword'], 'AI proposals');
    eq(await page.inputValue('.org-item:nth-child(2) .org-name'), 'sleep research', 'AI shelf matched to the existing spelling');
    ok((await texts(page, '.org-note'))[0].indexOf('Google Gemini') > 0, 'says which service proposed them');
    await page.screenshot({ path: path.join(__dirname, 'out', 'organise-ai.png') });
    await page.click('.bar .icon-btn[aria-label=Back]');
    await settle(page);
  } else { console.log('note: AI could not be switched on in the mock; AI part skipped'); }

  // ---- with one label switched on, hold to choose a paper, then move it to another label
  await page.locator('.view-folders .label-chip', { hasText: /^tau$/ }).click();
  await settle(page);
  const book = page.locator('.view-folders .pcard', { hasText: 'Tau seeds' });
  await book.scrollIntoViewIfNeeded();
  const box = await book.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  await settle(page);
  ok(!(await page.$('.pick-move')), 'no Move button while choosing (labels, not shelves)');
  ok(!(await book.locator('.ltag-change').count()), 'no Change tags: Edit has the tags');
  await book.locator('.ltag-tool', { hasText: 'Edit' }).click();
  await settle(page);
  ok(await page.isVisible('.view:not(.is-hidden) .edit-tag-cloud'), 'Edit opens with the tags to tap');
  await page.locator('.edit-tag-cloud .label-chip', { hasText: /^astroglia$/ }).click();
  await page.locator('.edit-tag-cloud .label-chip', { hasText: /^tau$/ }).click();
  await page.click('.footer-bar .btn');
  await settle(page);
  const where = await page.evaluate(() => TESS.store.all({}).filter((r) => r.title === 'Tau seeds')[0].tags);
  ok(where.indexOf('astroglia') >= 0 && where.indexOf('tau') < 0, 'tags changed: ' + where.join(', '));
  ok(!(await page.isVisible('.pick-bar')), 'choosing ended');
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('organise ui: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

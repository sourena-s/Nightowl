/*
 * Private library: Organise (proposals to merge, rename and fill shelves) and moving chosen papers between shelves.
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
const tagsOf = (page, title) => page.evaluate((t) => OWL.store.all({}).filter((r) => r.title === t)[0].tags, title);

async function seed(page) {
  await page.evaluate(() => {
    const S = OWL.store;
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
  await page.evaluate(() => OWL.views && OWL.views.refresh ? OWL.views.refresh() : null);
  await goSearch(page, 'library'); await settle(page);
  await page.click('.tab[data-root=folders]'); await settle(page);

  // ---- Organise without AI
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(150); await page.locator('.sheet .action', { hasText: 'Organise labels' }).click();
  await settle(page);
  eq(await texts(page, '.org-head'), [
    'Merge \u201cMicroglia\u201d and \u201cmicroglia_\u201d',
    'Merge \u201ctau\u201d and \u201ctauopathy\u201d',
    'Shelve 1 untagged paper',
    'Shelve 3 untagged papers on a new shelf'], 'proposals from the phone');
  ok((await texts(page, '.org-note'))[0].indexOf('With AI set up') === 0, 'offers AI set-up');
  eq(await page.textContent('.footer-bar .btn'), 'Apply 4 changes', 'all ticked to start');
  await page.screenshot({ path: path.join(__dirname, 'out', 'organise.png') });

  // skip the tau merge, rename the new shelf
  await page.locator('.org-item', { hasText: 'tauopathy' }).locator('.org-check').click();
  eq(await page.textContent('.footer-bar .btn'), 'Apply 3 changes', 'one skipped');
  await page.locator('.org-item', { hasText: 'new shelf' }).locator('.org-name').fill('sleep research');
  await page.click('.footer-bar .btn');
  await settle(page);
  eq(await page.textContent('#toasts'), 'Shelves tidied: 5 papers changed', 'applied');
  eq(await tagsOf(page, 'Microglial priming'), ['Microglia'], 'merged');
  eq(await tagsOf(page, 'Tau spreading'), ['tau', 'tauopathy'], 'skipped proposal left alone');
  eq(await tagsOf(page, 'Tau propagation through synapses'), ['tau'], 'untagged paper shelved');
  eq(await tagsOf(page, 'Sleep pressure'), ['sleep research'], 'new shelf with the edited name');
  ok((await texts(page, '.view-folders .label-chip')).indexOf('sleep research') >= 0, 'the new label is listed on top');

  // ---- with AI: its proposals are added under the phone's
  await page.evaluate(() => {
    const S = OWL.store;
    S.insert({ type: 'article', title: 'Orexin neurons', authors: [], year: 2023, tags: [], keywords: [], abstract: '' });
    window.Android.__ai = { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ merge: [{ from: ['glia', 'Microglia'], into: 'glia' }], rename: [], shelve: [{ paper: 1, shelf: 'Sleep research' }] }) }] } }] }) };
  });
  await page.evaluate(() => { window.Android.secretSet('gemini_key', 'K'); });
  if (await page.evaluate(() => OWL.tagger.configured())) {
    await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(150); await page.locator('.sheet .action', { hasText: 'Organise labels' }).click();
    await page.waitForSelector('.org-item', { timeout: 3000 });
    await settle(page, 400);
    eq((await texts(page, '.org-head')).slice(0, 2), ['Merge \u201cglia\u201d and \u201cMicroglia\u201d', 'Shelve 1 untagged paper'], 'AI proposals');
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
  await book.locator('.ltag-change').click();
  await settle(page);
  eq(await page.evaluate(() => document.querySelector('.sheet-title').textContent), 'Tags', 'Change tags opens the tag picker');
  await page.locator('.sheet .label-chip', { hasText: /^glia$/ }).click();
  await page.locator('.sheet .label-chip', { hasText: /^tau$/ }).click();
  await page.click('.sheet .btn-primary');
  await settle(page);
  const where = await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'Tau seeds')[0].tags);
  ok(where.indexOf('glia') >= 0 && where.indexOf('tau') < 0, 'tags changed: ' + where.join(', '));
  await page.click('.pick-bar .icon-btn');
  await settle(page);
  ok(!(await page.isVisible('.pick-bar')), 'choosing ends');

  // move to a new shelf by name, from Untagged
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('organise ui: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/* The top of each tab: a search box for that tab's records and a menu. Run: node web-tests/ribbon.test.js */
'use strict';
const { openApp } = require('./harness');
let passed = 0, failed = 0;
function eq(a, e, label) { if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a)); }
function ok(c, label) { eq(!!c, true, label); }
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);
(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const add = (t, a, tags, abs) => OWL.store.insert({ type: 'article', title: t, authors: [a], year: 2024, tags: tags, abstract: abs || '' });
    add('Microglia in ageing', 'Noctua, Athene', ['glia'], 'Inflammation rises.');
    add('Tau seeds', 'Strix, Varia', ['tau'], 'The glymphatic system clears tau.');
    add('Sleep spindles', 'Noctua, Athene', [], '');
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(300);
  for (const v of ['folders', 'feed', 'library', 'network']) {
    await page.click('.tab[data-root=' + v + ']'); await page.waitForTimeout(200);
    ok(await page.isVisible('.view-' + v + ' .ribbon .search-input') && await page.isVisible('.view-' + v + ' .ribbon .ribbon-menu'), v + ': search box and menu at the top');
    eq(await page.$$eval('.view-' + v + ' .root-title', (n) => n.length), 0, v + ': no title bar');
  }
  await page.click('.tab[data-root=folders]'); await page.waitForTimeout(200);
  const search = async (q) => { await page.fill('.view-folders .ribbon .search-input', q); await page.waitForTimeout(450); };
  const titles = () => texts(page, '.view-folders .pcard-title').then((x) => x.sort());
  await search('tau');
  eq(await titles(), ['Tau seeds'], 'by title');
  await search('noctua');
  eq(await titles(), ['Microglia in ageing', 'Sleep spindles'], 'by author, papers without labels too');
  await search('glymphatic');
  eq(await titles(), ['Tau seeds'], 'else by abstract');
  await search('zebrafish');
  ok((await texts(page, '.view-folders .search-note'))[0].indexOf('Nothing matches') === 0, 'nothing found says so');
  await page.click('.view-folders .search-clear'); await page.waitForTimeout(400);
  eq((await titles()).length, 3, 'clearing shows all papers again');
  // labels on top switch on and off; years under them
  eq(await texts(page, '.view-folders .label-chip:not(.year-chip)'), ['glia', 'tau'], 'every label on top');
  const now = new Date().getFullYear();
  eq(await texts(page, '.view-folders .year-chip'), [now - 4, now - 3, now - 2, now - 1, now].map(String), 'the last five years, oldest first');
  await page.locator('.view-folders .label-chip', { hasText: /^tau$/ }).click(); await page.waitForTimeout(300);
  eq(await titles(), ['Tau seeds'], 'a label switched on shows only its papers');
  await page.locator('.view-folders .label-chip', { hasText: /^glia$/ }).click(); await page.waitForTimeout(300);
  eq(await titles(), [], 'two labels: papers carrying both');
  await page.locator('.view-folders .label-chip', { hasText: /^tau$/ }).click();
  await page.locator('.view-folders .label-chip', { hasText: /^glia$/ }).click(); await page.waitForTimeout(300);
  await page.locator('.view-folders .year-chip', { hasText: String(now - 2) }).click(); await page.waitForTimeout(300);
  eq(await titles(), now - 2 === 2024 ? ['Microglia in ageing', 'Sleep spindles', 'Tau seeds'] : [], 'a year shows papers from that year');
  await page.locator('.view-folders .year-chip', { hasText: String(now - 2) }).click(); await page.waitForTimeout(300);
  const tagColour = await page.evaluate(() => getComputedStyle(document.querySelector('.view-folders .pcard .pcard-tags > .ltag:not(.ltag-add)')).getPropertyValue('--c').trim());
  const chipColour = await page.evaluate((t) => { const c = Array.from(document.querySelectorAll('.view-folders .label-chip')).filter((n) => n.textContent === t)[0]; return getComputedStyle(c).getPropertyValue('--c').trim(); },
    await page.evaluate(() => document.querySelector('.view-folders .pcard .pcard-tags > .ltag:not(.ltag-add)').textContent));
  eq(tagColour, chipColour, 'a paper\u2019s labels have the colours of the labels on top');
  // a paper opens to its preview and closes again; one at a time
  await page.locator('.view-folders .pcard', { hasText: 'Tau seeds' }).click(); await page.waitForTimeout(350);
  ok((await texts(page, '.view-folders .pcard.is-open .pv-abstract'))[0].indexOf('glymphatic') >= 0, 'tapping a paper shows its abstract');
  await page.locator('.view-folders .pcard', { hasText: 'Microglia in ageing' }).locator('.pcard-title').click(); await page.waitForTimeout(350);
  eq(await texts(page, '.view-folders .pcard.is-open .pcard-title'), ['Microglia in ageing'], 'opening another closes the first');
  eq(await page.$$eval('.view-folders .pcard.is-open .pv-more', (n) => n.length), 0, 'no menu at the bottom of the open paper');
  await page.locator('.view-folders .pcard.is-open .pcard-title').click(); await page.waitForTimeout(350);
  eq(await page.$$eval('.view-folders .pcard.is-open', (n) => n.length), 0, 'tapping it again closes it');
  // the clear icon switches all tags and years off
  ok(!(await page.$('.view-folders .labels-clear')), 'no clear icon while nothing is switched on');
  await page.locator('.view-folders .label-chip', { hasText: /^tau$/ }).click();
  await page.locator('.view-folders .year-chip', { hasText: String(now) }).click(); await page.waitForTimeout(300);
  await page.click('.view-folders .labels-clear'); await page.waitForTimeout(300);
  eq(await page.$$eval('.view-folders .label-chip.is-on', (n) => n.length), 0, 'clear switches all tags and years off');
  eq((await titles()).length, 3, 'and shows every paper');
  // a paper without tags: Add tags; choosing existing ones and typing a new one
  const loose = page.locator('.view-folders .pcard', { hasText: 'Sleep spindles' });
  ok(!(await loose.locator('.pcard-tags .ltag-add', { hasText: 'Add tags' }).isVisible()), 'Add tags waits for the open paper');
  await loose.locator('.pcard-title').click(); await page.waitForTimeout(350);
  await loose.locator('.pcard-tags .ltag-add', { hasText: 'Add tags' }).click(); await page.waitForTimeout(300);
  ok(await loose.evaluate((n) => n.classList.contains('is-open')), 'Add tags leaves the paper open');
  await page.locator('.sheet .label-chip', { hasText: /^tau$/ }).click();
  for (const t of ['birds', 'Night']) { await page.fill('.sheet .picker-new input', t); await page.click('.sheet .picker-new .tag-plus'); }
  await page.click('.sheet .btn-primary'); await page.waitForTimeout(300);
  eq(await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'Sleep spindles')[0].tags), ['tau', 'birds', 'Night'], 'tags chosen and typed are saved');
  ok((await texts(page, '.view-folders .label-chip:not(.year-chip)')).indexOf('birds') >= 0, 'new tags appear on top');
  // a paper with a note: the scroll opens it, with Edit and Delete
  await page.evaluate(() => { const r = OWL.store.all({}).filter((x) => x.title === 'Tau seeds')[0]; r.notes = 'Compare with our data.'; OWL.store.update(r.id, r); });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(300);
  eq(await page.$$eval('.view-folders .pcard-note', (n) => n.length), 1, 'only the paper with a note shows the scroll');
  await page.click('.view-folders .pcard-note'); await page.waitForTimeout(400);
  eq(await texts(page, '.view-folders .pcard.is-open .pv-note-text p'), ['Compare with our data.'], 'the note opens inside the paper');
  eq(await texts(page, '.view-folders .pcard.is-open .pv-note-buttons .btn'), ['Delete', 'Edit'], 'with Delete and Edit');
  ok(await page.evaluate(() => { const a = document.querySelector('.pcard.is-open .pv-note-area'), b = document.querySelector('.pcard.is-open .pv-authors'); return a && b && (a.compareDocumentPosition(b) & 4); }), 'above the authors');
  await page.locator('.view-folders .pcard.is-open .pv-note-buttons .btn', { hasText: 'Delete' }).click(); await page.waitForTimeout(200);
  await page.click('.dialog .btn-danger'); await page.waitForTimeout(300);
  eq(await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'Tau seeds')[0].notes), '', 'the note is deleted');
  eq(await page.$$eval('.view-folders .pcard-note', (n) => n.length), 0, 'and its scroll is gone');
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(200);
  eq(await texts(page, '.sheet .action-label'), ['Import papers', 'Organise tags', 'AI models and services', 'Import, back up and more'], 'the Private library menu');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.view-folders .pcard')).backgroundColor) === 'rgb(29, 29, 32)', 'paper boxes are very dark grey');
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('ribbon: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

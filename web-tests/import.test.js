/* Import papers (Private library menu): pasted links and DOIs, and a folder of PDFs, each found paper ticked to add.
   Also: search finds journals and authors; keyword groups for a journal and for all journals.
   Run: node web-tests/import.test.js */
'use strict';
const { openApp, push } = require('./harness');
let passed = 0, failed = 0;
function eq(a, e, label) { if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a)); }
function ok(v, label) { eq(!!v, true, label); }
const csl = (doi, title, journal) => ({ status: 200, body: JSON.stringify({ type: 'article-journal', title, author: [{ family: 'Noctua', given: 'Athene' }], 'container-title': journal, issued: { 'date-parts': [[2025, 3]] }, DOI: doi }) });
const HTTP = {
  'doi.org/10.1038/s41593-025-0001-x': csl('10.1038/s41593-025-0001-x', 'Microglia in the ageing brain', 'Nature Neuroscience'),
  'doi.org/10.1101/2025.01.02.123456': csl('10.1101/2025.01.02.123456', 'An owl preprint', 'bioRxiv'),
  'doi.org/10.7777/owl.pdf.one': csl('10.7777/owl.pdf.one', 'Owl PDF with a DOI', 'Journal of Owl Studies'),
  'api.openalex.org/works?per-page=1&search=': { status: 200, body: JSON.stringify({ results: [{ id: 'https://openalex.org/W9', display_name: 'Night hunting of barn owls', publication_year: 2024, type: 'article', authorships: [{ author: { display_name: 'Tyto Alba' } }], primary_location: { source: { display_name: 'Owl Letters' } } }] }) },
  'api.openalex.org/sources?': { status: 200, body: JSON.stringify({ results: [{ id: 'https://openalex.org/S1', display_name: 'Nature Neuroscience', host_organization_name: 'Nature Portfolio', works_count: 12000 }] }) },
  'api.openalex.org/authors?': { status: 200, body: JSON.stringify({ results: [{ id: 'https://openalex.org/A1', display_name: 'Athene Noctua', works_count: 40, last_known_institutions: [{ display_name: 'Owl University' }] }] }) }
};
const texts = (page, sel) => page.$$eval(sel, (n) => n.map((e) => e.textContent.trim()));
(async () => {
  const app = await openApp({ stayHome: true, http: HTTP });
  const page = app.page;
  const wait = (ms) => page.waitForTimeout(ms || 300);
  const calls = (n) => page.evaluate((x) => window.Android.__calls.filter((c) => c[0] === x), n);

  // ---------------------------------------------------------------- pasted links
  await page.click('.view-folders .ribbon-menu'); await wait(200);
  await page.locator('.sheet .action', { hasText: 'Import papers' }).click(); await wait();
  eq(await page.$eval('.view:not(.is-hidden) .bar-title', (e) => e.textContent), 'Import papers', 'Import papers opens');
  await page.fill('.import-area', 'See https://www.nature.com/articles/s41593-025-0001-x and\nhttps://www.biorxiv.org/content/10.1101/2025.01.02.123456v2.full, also https://example.com/blog/post');
  await page.locator('.view:not(.is-hidden) .btn', { hasText: 'Find these papers' }).click();
  await page.waitForSelector('.pick', { timeout: 5000 }); await wait();
  eq(await texts(page, '.pick-title'), ['Microglia in the ageing brain', 'An owl preprint'], 'each link looked up: Nature by its article id, bioRxiv without the version');
  eq(await page.$$eval('.pick', (n) => n.map((e) => e.getAttribute('aria-checked'))), ['true', 'true'], 'found papers start ticked');
  ok(/1 link had no DOI/.test(await page.$eval('.online-status p', (e) => e.textContent)), 'a link without a DOI is reported');
  await page.locator('.pick', { hasText: 'An owl preprint' }).click();
  await page.click('.footer-bar .btn-primary'); await wait();
  eq(await page.evaluate(() => OWL.store.all({}).map((r) => r.title)), ['Microglia in the ageing brain'], 'only the ticked paper is added');
  await page.evaluate(() => window.__owlBack()); await wait();

  // ---------------------------------------------------------------- a folder of PDFs
  await page.locator('.view:not(.is-hidden) .btn', { hasText: 'Choose a folder of PDFs' }).click();
  eq((await calls('pickPdfFolder')).length, 1, 'the folder picker opens');
  await push(page, { type: 'folderscan', done: 0, total: 3, name: 'a.pdf' });
  ok(/Reading PDF 1 of 3/.test(await page.$eval('.import-status', (e) => e.textContent)), 'progress while reading the PDFs');
  await push(page, { type: 'folderpdfs', skipped: 1, items: [
    { file: 'f1.pdf', name: 'a.pdf', size: 1000, doi: '10.7777/owl.pdf.one', title: '' },
    { file: 'f2.pdf', name: 'Night_hunting_of_barn_owls.pdf', size: 2000, doi: '', title: '' },
    { file: 'f3.pdf', name: '123.pdf', size: 3000, doi: '', title: '' }] });
  await page.waitForSelector('.pick', { timeout: 5000 }); await wait(500);
  eq(await texts(page, '.pick-title'), ['Owl PDF with a DOI', 'Night hunting of barn owls', '123'], 'each PDF: by its DOI, by its title, or not identified');
  eq(await page.$$eval('.pick', (n) => n.map((e) => e.getAttribute('aria-checked'))), ['true', 'false', 'false'], 'only papers found by DOI start ticked');
  ok(/matched by title, check it/.test(await page.locator('.pick', { hasText: 'Night hunting' }).textContent()), 'a title match says to check it');
  ok(/1 file skipped/.test(await page.$eval('.online-status p', (e) => e.textContent)), 'files over 100 MB are reported');
  await page.locator('.pick', { hasText: 'Night hunting' }).click();
  await page.click('.footer-bar .btn-primary'); await wait();
  const added = await page.evaluate(() => OWL.store.all({}).filter((r) => r.pdf).map((r) => [r.title, r.pdf]));
  eq(added.sort(), [['Night hunting of barn owls', 'f2.pdf'], ['Owl PDF with a DOI', 'f1.pdf']], 'added papers keep their PDF');
  await page.evaluate(() => window.__owlBack()); await wait();
  eq((await calls('deleteFile')).map((c) => c[1]), ['f3.pdf'], 'the copy of a PDF not added is removed');
  await page.evaluate(() => window.__owlBack()); await wait();

  // ---------------------------------------------------------------- search finds journals and authors
  await page.click('.tab[data-root=network]'); await wait();
  eq(await page.getAttribute('.view-network .search-input', 'placeholder'), 'Search authors or journals', 'one search box for authors and journals');
  await page.fill('.view-network .search-input', 'nature'); await wait(800);
  eq(await page.$$eval('.view-network .journal-badge', (n) => n.length), 1, 'journals carry the book');
  ok(await page.$$eval('.view-network .scholar-badge', (n) => n.length) >= 1, 'authors carry the scholar');
  await page.locator('.view-network .person-row', { hasText: 'Nature Neuroscience' }).click(); await wait();
  eq(await page.$eval('.sheet-title', (e) => e.textContent), 'Follow Nature Neuroscience', 'tapping a journal offers to follow it');
  for (const g of ['Alzheimer\u2019s, DNA', 'RNA, brain']) { await page.fill('.sheet .picker-new input', g); await page.click('.sheet .tag-plus'); }
  eq(await page.$$eval('.sheet .kw-group-row', (n) => n.map((e) => Array.from(e.querySelectorAll('.kw-chip')).map((c) => c.textContent))), [['Alzheimer\u2019s', 'DNA'], ['RNA', 'brain']], 'each group of words is its own criterion');
  await page.screenshot({ path: 'web-tests/out/import-groups.png' });
  await page.click('.sheet .btn-primary'); await wait();
  eq(await page.evaluate(() => OWL.store.follows().filter((f) => f.kind === 'journal').map((f) => f.keywords)), [['Alzheimer\u2019s, DNA', 'RNA, brain']], 'stored as groups');
  await page.fill('.view-network .search-input', ''); await wait(300);
  if (await page.locator('.net-tabs button', { hasText: 'Reading' }).count()) { await page.locator('.net-tabs button', { hasText: 'Reading' }).click(); await wait(); }
  ok(await page.$$eval('.all-journals', (n) => n.length) === 1, 'Reading lists All journals');
  ok(await page.locator('.person-row', { hasText: 'Nature Neuroscience' }).locator('.kw-group').count() === 2, 'the journal row shows its groups');
  await page.click('.all-journals'); await wait();
  await page.fill('.sheet .picker-new input', 'tau, glia'); await page.click('.sheet .tag-plus');
  await page.click('.sheet .btn-primary'); await wait();
  eq(await page.evaluate(() => OWL.store.journalGroups()), { groups: ['tau, glia'], on: true }, 'groups for all journals, switched on');
  ok(/On: papers with/.test(await page.$eval('.all-journals', (e) => e.textContent)), 'the All journals row shows them');
  await page.screenshot({ path: 'web-tests/out/import-reading.png' });
  await page.click('.all-journals'); await wait();
  await page.click('.sheet .kw-toggle input'); await page.click('.sheet .btn-primary'); await wait();
  eq(await page.evaluate(() => OWL.store.journalGroups().on), false, 'they can be switched off');

  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('import: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

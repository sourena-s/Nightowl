/*
 * End-to-end tests of the app's screens in a phone-sized Chromium, with the native bridge replaced by mock-bridge.js.
 * Needs Playwright (npm i -D playwright, or a global install). Run: node web-tests/ui.test.js
 * Screenshots land in web-tests/out/.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { openApp, fixture, push, goSearch } = require('./harness');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

let passed = 0, failed = 0;
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + e + '\n   actual   ' + a);
}
function ok(cond, label) { eq(!!cond, true, label); }

const CSL = JSON.stringify({
  type: 'article-journal', title: 'A looked-up paper about owls', author: [{ family: 'Strix', given: 'Aluco' }, { family: 'Bubo', given: 'B.' }],
  'container-title': 'Journal of Night Birds', issued: { 'date-parts': [[2024, 3, 1]] }, volume: '12', issue: '2', page: '1-9', DOI: '10.5555/owl.2024.1',
  abstract: '<jats:p>Owls read at night.</jats:p>'
});
const EPMC_HIT = { source: 'MED', pmid: '35000001', pmcid: 'PMC9000001', doi: '10.7777/owls.night', title: 'Owls at night: a reading study.',
  authorList: { author: [{ lastName: 'Noctua', firstName: 'Athene', fullName: 'Noctua A' }] },
  journalInfo: { journal: { title: 'Journal of Owl Studies', medlineAbbreviation: 'J Owl Stud' }, volume: '3', issue: '1', yearOfPublication: 2025 },
  pubYear: '2025', pageInfo: '1-10', abstractText: 'Owls read.', isOpenAccess: 'Y', inPMC: 'Y',
  fullTextUrlList: { fullTextUrl: [{ availabilityCode: 'OA', documentStyle: 'pdf', site: 'Europe_PMC', url: 'https://europepmc.org/articles/PMC9000001?pdf=render' }] } };
const CR_ITEMS = [
  { DOI: '10.7777/owls.night', title: ['Owls at night: a reading study'], type: 'journal-article', author: [{ given: 'Athene', family: 'Noctua' }], 'container-title': ['Journal of Owl Studies'], issued: { 'date-parts': [[2025]] },
    link: [{ URL: 'https://owlpress.example/pdf/owls.night.pdf', 'content-type': 'application/pdf', 'intended-application': 'similarity-checking' }] },
  { DOI: '10.7777/day.owls', title: ['Day-active owls'], type: 'journal-article', author: [{ given: 'B', family: 'Bubo' }], 'container-title': ['Owl Letters'], issued: { 'date-parts': [[2019]] } }];
const ATOM = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom"><entry><id>http://arxiv.org/abs/2501.00001v2</id>' +
  '<published>2025-01-02T00:00:00Z</published><title>A model of owls\n  at night</title><summary>We model owls.</summary><author><name>Strix Varia</name></author></entry></feed>';
const AUTH_ITEMS = [
  { source: 'MED', pmid: '36000002', doi: '10.7777/owls.dawn', title: 'Owls at dawn.', firstPublicationDate: '2026-02-01', pubYear: '2026',
    authorList: { author: [{ lastName: 'Noctua', firstName: 'Athene' }, { lastName: 'Otus', firstName: 'Scops' }] }, journalInfo: { journal: { title: 'Journal of Owl Studies' }, volume: '4' } },
  EPMC_HIT,
  { source: 'MED', pmid: '30000003', title: 'A different Noctua.', pubYear: '2018', authorList: { author: [{ lastName: 'Noctua', firstName: 'Bernard' }] }, journalInfo: { journal: { title: 'Other Birds' } } }];
const OA_WORK = (id, doi, title, date, extra) => Object.assign({ id: 'https://openalex.org/' + id, doi: doi ? 'https://doi.org/' + doi : null, display_name: title,
  publication_year: +date.slice(0, 4), publication_date: date, type: 'article', authorships: [{ author: { id: 'https://openalex.org/A1', display_name: 'Athene Noctua' } }],
  primary_location: { source: { display_name: 'Journal of Owl Studies' } }, biblio: {}, ids: {} }, extra || {});
const HTTP = {
  'filter=author.id:A1&search=': { status: 200, body: JSON.stringify({ meta: { count: 1 }, results: [OA_WORK('W6', '10.7777/owl.tau', 'Tau in owl brains', '2024-03-01')] }) },
  'authors?per-page=25&search=noctua': { status: 200, body: JSON.stringify({ results: [
    { id: 'https://openalex.org/A1', display_name: 'Athene Noctua', works_count: 40, last_known_institutions: [{ display_name: 'University of Owls' }], topics: [{ display_name: 'Ornithology' }] },
    { id: 'https://openalex.org/A9', display_name: 'Bernard Noctua', works_count: 12, last_known_institutions: [{ display_name: 'Moth Institute' }], topics: [{ display_name: 'Entomology' }] }] }) },
  'group_by=authorships.author.id': { status: 200, body: JSON.stringify({ group_by: [{ key: 'https://openalex.org/A1', count: 2 }, { key: 'https://openalex.org/A5', count: 7 }] }) },
  'api.biorxiv.org/details/biorxiv/10.1101/2024.06.06.000002': { status: 200, body: JSON.stringify({ collection: [{ version: '1', server: 'bioRxiv' }, { version: '3', server: 'bioRxiv' }] }) },
  'search=owls%20at%20night': { status: 200, body: JSON.stringify({ meta: { count: 3 }, results: [
    OA_WORK('W1', '10.7777/owls.night', 'Owls at night: a reading study', '2025-01-01', { ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/35000001', pmcid: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9000001' },
      open_access: { is_oa: true }, best_oa_location: { pdf_url: 'https://owlpress.example/pdf/owls.night.pdf' } }),
    OA_WORK('W2', '10.48550/arxiv.2501.00001', 'A model of owls at night', '2025-01-02', { type: 'preprint', authorships: [{ author: { display_name: 'Strix Varia' } }],
      primary_location: { source: { display_name: 'arXiv' } }, open_access: { is_oa: true }, best_oa_location: { pdf_url: 'https://arxiv.org/pdf/2501.00001' } }),
    OA_WORK('W3', '10.7777/day.owls', 'Day-active owls', '2019-05-01', { authorships: [{ author: { display_name: 'B Bubo' } }], primary_location: { source: { display_name: 'Owl Letters' } } })] }) },
  'api.openalex.org/works/doi:10.7777/owls.night?select=authorships': { status: 200, body: JSON.stringify({ authorships: [
    { author: { id: 'https://openalex.org/A1', display_name: 'Athene Noctua' }, raw_author_name: 'Noctua A' }] }) },
  'api.openalex.org/authors/A1': { status: 200, body: JSON.stringify({ id: 'https://openalex.org/A1', display_name: 'Athene Noctua', orcid: 'https://orcid.org/0000-0001-2345-6789',
    works_count: 3, last_known_institutions: [{ display_name: 'University of Owls' }], topics: [{ display_name: 'Ornithology' }] }) },
  'filter=author.id:A1': { status: 200, body: JSON.stringify({ meta: { count: 3 }, results: [
    OA_WORK('W4', '10.7777/owls.dawn', 'Owls at dawn', '2026-02-01'), OA_WORK('W1', '10.7777/owls.night', 'Owls at night: a reading study', '2025-01-01'),
    OA_WORK('W5', '10.7777/owl.calls', 'Owl calls in cities', '2021-05-01', { primary_location: { source: { display_name: 'Urban Birds' } } })] }) },
  'api.crossref.org/works/10.7777/doomed': { status: 200, body: JSON.stringify({ message: { DOI: '10.7777/doomed', 'updated-by': [{ DOI: '10.7777/doomed.retraction', type: 'retraction', updated: { 'date-parts': [[2024, 3, 1]] }, source: 'retraction-watch' }] } }) },
  'filter=updates:10.7777%2Fdoomed': { status: 200, body: JSON.stringify({ message: { items: [
    { DOI: '10.7777/doomed.erratum', 'update-to': [{ DOI: '10.7777/doomed', type: 'erratum', updated: { 'date-parts': [[2021, 1, 5]] } }] },
    { DOI: '10.7777/doomed.retraction', 'update-to': [{ DOI: '10.7777/doomed', type: 'retraction', updated: { 'date-parts': [[2024, 3, 1]] } }] }] } }) },
  'api.biorxiv.org/details/biorxiv/10.1101/2024.05.05.000001': { status: 200, body: JSON.stringify({ collection: [{ version: '1', server: 'bioRxiv' }, { version: '2', server: 'bioRxiv', published: '10.7777/owl.genomes' }] }) },
  'doi.org/10.7777/owl.genomes': { status: 200, body: JSON.stringify({ type: 'article-journal', title: 'Owl genomes in full', author: [{ family: 'Noctua', given: 'Athene' }], 'container-title': 'Journal of Owl Studies', issued: { 'date-parts': [[2025, 2]] }, DOI: '10.7777/owl.genomes', abstract: 'We sequence owl genomes.' }) },
  'api.openalex.org/works/doi:10.7777/owl.genomes': { status: 200, body: JSON.stringify({ id: 'https://openalex.org/W100', cited_by_count: 2, referenced_works: ['https://openalex.org/W7'] }) },
  'filter=cites:W100': { status: 200, body: JSON.stringify({ results: [
    { id: 'W200', doi: 'https://doi.org/10.7777/newer', display_name: 'A newer owl paper', publication_year: 2026, publication_date: '2026-06-01', type: 'article',
      authorships: [{ author: { display_name: 'Barbara Strix' } }], primary_location: { source: { display_name: 'Owl Letters' } }, biblio: {}, ids: {}, open_access: { is_oa: true }, best_oa_location: { pdf_url: 'https://owlpress.example/newer.pdf' } },
    { id: 'W300', doi: 'https://doi.org/10.7777/owls.night', display_name: 'Owls at night: a reading study', publication_year: 2025, publication_date: '2025-01-01', type: 'article',
      authorships: [{ author: { display_name: 'Athene Noctua' } }], primary_location: { source: { display_name: 'Journal of Owl Studies' } }, biblio: {}, ids: {} }] }) },
  'filter=openalex:W7': { status: 200, body: JSON.stringify({ results: [
    { id: 'W7', doi: null, display_name: 'An old owl reference', publication_year: 1990, type: 'article', authorships: [{ author: { display_name: 'Olde Owl' } }], biblio: {}, ids: {} }] }) },
  'AUTH%3A%22Noctua%20A%22': { status: 200, body: JSON.stringify({ resultList: { result: AUTH_ITEMS } }) },
  'query.author=Athene%20Noctua': { status: 200, body: JSON.stringify({ message: { items: [
    { DOI: '10.7777/owl.calls', title: ['Owl calls in cities'], type: 'journal-article', author: [{ given: 'Athene', family: 'Noctua' }], 'container-title': ['Urban Birds'], issued: { 'date-parts': [[2021, 5]] } }] } }) },
  'pageSize=20&query=owls': { status: 200, body: JSON.stringify({ resultList: { result: [EPMC_HIT] } }) },
  'query=DOI%3A': { status: 200, body: JSON.stringify({ resultList: { result: [] } }) },
  'query.bibliographic=owls': { status: 200, body: JSON.stringify({ message: { items: CR_ITEMS } }) },
  'export.arxiv.org/api/query': { status: 200, body: ATOM },
  'api.crossref.org/works/10.7777/owls.night': { status: 200, body: JSON.stringify({ message: CR_ITEMS[0] }) },
  'api.crossref.org/works/10.7777/day.owls': { status: 200, body: JSON.stringify({ message: CR_ITEMS[1] }) },
  'api.unpaywall.org/v2/10.7777%2Fday.owls': { status: 200, body: JSON.stringify({ oa_locations: [
    { host_type: 'repository', url_for_pdf: 'https://repo.example/day.pdf' }, { host_type: 'publisher', url_for_pdf: 'https://owlpress.example/day.pdf' }] }) },
  'doi.org/10.5555/owl.2024.1': { status: 200, body: CSL },
  'doi.org/10.5555/pdf.only': { status: 200, body: JSON.stringify({ type: 'article-journal', title: 'A paper known only from its PDF', author: [{ family: 'Tyto', given: 'Alba' }], 'container-title': 'Barn Owl Letters', issued: { 'date-parts': [[2022]] }, DOI: '10.5555/pdf.only' }) },
  'doi.org/10.5555/missing': { status: 404, body: 'not found' },
  'api.crossref.org/works/10.5555/missing': { status: 404, body: 'Resource not found.' },
  'esearch.fcgi': { status: 200, body: JSON.stringify({ esearchresult: { idlist: [] } }) },
  'efetch.fcgi?db=pubmed&id=26017442': { status: 200, body: fixture('pubmed.nbib').split('\n\nPMID- 39999999')[0] }
};

async function main() {
  const { browser, page, errors } = await openApp({ night: true, http: HTTP });
  const $text = sel => page.evaluate(s => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel);
  const $count = sel => page.evaluate(s => document.querySelectorAll(s).length, sel);
  const texts = sel => page.evaluate(s => Array.from(document.querySelectorAll(s)).map(e => e.textContent), sel);
  const $visibleRows = () => page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .row .row-title')).map(e => e.textContent));
  const calls = name => page.evaluate(n => window.Android.__calls.filter(c => c[0] === n), name);
  const back = () => page.evaluate(() => window.__tessBack());
  const settle = (ms) => page.waitForTimeout(ms || 260);
  const shot = async name => { await settle(420); await page.screenshot({ path: path.join(OUT, name + '.png') }); };
  const toast = () => $text('.toast-text');
  const tapText = async (sel, text) => { await page.locator(sel, { hasText: text }).first().click(); await settle(); };
  const topTitle = () => $text('.view:not(.is-hidden) .bar-title');

  // ---------------------------------------------------------------- start-up
  eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'night', 'night theme follows the phone');
  ok((await calls('setChrome')).length >= 1, 'system bars are coloured');
  eq(await $text('.view-library .empty-title'), 'Nothing to read yet', 'empty library state');
  ok(await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check('600 17px "STIX Two Text"'))), 'bundled serif loads from disk');
  await shot('01-empty-night');

  // ---------------------------------------------------------------- add sheet + paste
  await page.click('.fab'); await settle();
  eq(await $count('.sheet .action'), 6, 'add sheet has six ways in');
  await shot('02-add-sheet');
  await tapText('.action', 'Paste a citation');
  await page.fill('.sheet textarea', fixture('scholar.ris'));
  await tapText('.sheet .btn-primary', 'Add to library');
  eq(await $text('.detail .d-title'), 'Deep learning', 'pasted RIS opens the new reference');
  eq(await toast(), 'Added to your library', 'toast after single import');
  eq(await $text('.detail .d-source'), 'Nature 521(7553):436\u2013444 (2015)', 'source line');
  await back();
  eq(await $visibleRows(), ['Deep learning'], 'library shows it');
  eq(await $text('.list-count'), '1 reference', 'count');

  // ---------------------------------------------------------------- a file opened from another app: several entries -> preview
  await push(page, { type: 'text', name: 'scholar.bib', text: fixture('scholar.bib') });
  await page.waitForSelector('.pick');
  eq(await topTitle(), 'Import', 'preview opens for several references');
  eq(await $count('.pick'), 5, 'five entries listed');
  eq(await $count('.pick-state'), 1, 'one is flagged as already in the library');
  ok((await $text('.lead')).indexOf('5 references found in scholar.bib (BibTeX). One is already in your library.') === 0, 'preview summary');
  await shot('03-import-preview');
  await tapText('.bar .btn-quiet', 'Select none');
  eq(await $text('.footer-bar .btn'), 'Nothing selected', 'nothing selected disables the button');
  ok(await page.evaluate(() => document.querySelector('.footer-bar .btn').disabled), 'button disabled');
  await tapText('.bar .btn-quiet', 'Select all');
  await page.locator('.pick').nth(3).click(); await settle();     // leave out the Goodfellow book
  eq(await $text('.footer-bar .btn'), 'Add 4 references', 'button counts the selection');
  await page.click('.footer-bar .btn'); await settle();
  eq(await toast(), 'Added 3, updated 1', 'import result toast');
  eq(await $text('.list-count'), '4 references', 'library count after import');
  await shot('04-library-night');

  // ---------------------------------------------------------------- PubMed file for a paper already present: merged, opened
  await push(page, { type: 'text', name: 'pubmed-26017442.nbib', text: HTTP['efetch.fcgi?db=pubmed&id=26017442'].body });
  await page.waitForSelector('.detail');
  eq(await toast(), 'Already in your library. Missing details were filled in.', 'duplicate is merged');
  eq(await $count('.id-row'), 2, 'DOI and PubMed rows appear after the merge');
  eq(await $count('.d-keywords'), 0, "the source's own keywords are not shown");
  await shot('05-detail-night');

  // ---------------------------------------------------------------- star, note, edit, tags
  await page.click('.view:not(.is-hidden) .bar .icon-btn[aria-label="Star"]'); await settle();
  eq(await page.evaluate(() => document.querySelector('.view:not(.is-hidden) .bar .icon-btn[aria-pressed]').getAttribute('aria-pressed')), 'true', 'star toggles');
  await tapText('.d-note .btn-quiet', 'Add a note');
  await page.fill('.sheet textarea', 'Read section 3 again.\nGood figure 2.');
  await tapText('.sheet .btn-primary', 'Save note');
  eq(await $text('.d-note-text'), 'Read section 3 again.\nGood figure 2.', 'note saved and shown');
  await page.click('.view:not(.is-hidden) .bar .icon-btn[aria-label="Edit"]'); await settle();
  eq(await topTitle(), 'Edit reference', 'edit opens');
  const labels = await page.evaluate(() => Array.from(document.querySelectorAll('.form .field-label')).map(e => e.textContent));
  ok(labels.indexOf('Journal') >= 0 && labels.indexOf('Your tags') >= 0, 'form fields present');
  await shot('06-edit-night');
  const fieldInput = label => page.locator('.form .field', { has: page.locator('.field-label', { hasText: new RegExp('^' + label + '$') }) }).locator('.input');
  for (const t of ['to read', 'deep learning']) { await page.fill('.form input[aria-label="New tag"]', t); await page.click('.form .tag-plus'); }
  // entity-encoded markup survives cleaning as literal text; it must never become an element
  await fieldInput('Title').fill('Deep learning &lt;img src=x onerror=&quot;window.__xss=1&quot;&gt; &amp; more');
  eq(await back(), true, 'back with unsaved changes is intercepted');
  eq(await $text('.dialog-title'), 'Discard your changes?', 'discard confirmation');
  await tapText('.dialog .btn', 'Keep editing');
  await tapText('.footer-bar .btn', 'Save changes');
  eq(await toast(), 'Changes saved', 'saved');
  eq(await $text('.detail .d-title'), 'Deep learning <img src=x onerror="window.__xss=1"> & more', 'markup in a title is shown as text');
  eq(await page.evaluate(() => [window.__xss === undefined, document.querySelectorAll('.detail img').length]), [true, 0], 'no script or element injection from record text');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.d-tags .tag:not(.tag-add)')).map(e => e.textContent)), ['to read', 'deep learning'], 'tags shown');

  // ---------------------------------------------------------------- share, copy
  await page.click('.view:not(.is-hidden) .bar .icon-btn[aria-label="Share"]'); await settle();
  eq(await $count('.sheet .action'), 6, 'share sheet without PDF: Share, Send privately and four ways to share the citation');
  await tapText('.action', 'Copy citation');
  ok((await calls('copyText'))[0][1].indexOf('LeCun Y, Bengio Y, Hinton G. Deep learning') === 0, 'citation copied through the bridge');
  await page.click('.view:not(.is-hidden) .bar .icon-btn[aria-label="Share"]'); await settle();
  await tapText('.action', 'Share as BibTeX');
  ok(/^@article\{lecun2015deep,/.test((await calls('shareText'))[0][2]), 'BibTeX shared');

  // ---------------------------------------------------------------- attach, open, replace, remove a PDF
  await tapText('.pdf-box .btn', 'Attach a PDF');
  const token = (await calls('pickPdf'))[0][1];
  ok(/^\d+$/.test(token), 'file picker asked for this reference');
  await page.evaluate(() => window.Android.__addFile('aaa.pdf', 1234567));
  await push(page, { type: 'pdf', token: token, file: 'aaa.pdf', name: 'nature14539.pdf', size: 1234567 });
  await settle();
  eq(await toast(), 'PDF attached', 'pdf attached toast');
  ok((await $text('.pdf-open')).indexOf('Open PDF') === 0 && (await $text('.pdf-size')) === '1.2 MB', 'open button with size');
  await shot('07-detail-with-pdf');
  await page.click('.pdf-open'); await settle();
  eq((await calls('openPdf'))[0].slice(1), ['aaa.pdf', 'LeCun 2015 - Deep learning img src=x onerror= window.__xss=1 & more.pdf'], 'opens with a readable file name');
  await tapText('.pdf-actions .btn', 'Replace');
  await page.evaluate(() => window.Android.__addFile('bbb.pdf', 2000));
  await push(page, { type: 'pdf', token: token, file: 'bbb.pdf', name: 'better.pdf', size: 2000 });
  await settle();
  eq(await toast(), 'PDF replaced', 'replace toast');
  eq((await calls('deleteFile')).map(c => c[1]), ['aaa.pdf'], 'old file deleted on replace');
  await page.click('.view:not(.is-hidden) .bar .icon-btn[aria-label="Share"]'); await settle();
  eq(await $count('.sheet .action'), 7, 'share sheet offers the PDF too');
  await back();
  await back();   // to library
  eq(await page.evaluate(() => {
    const r = Array.from(document.querySelectorAll('.view-library .row')).filter(x => x.textContent.indexOf('Deep learning <img') >= 0)[0];
    return [!!r.querySelector('.badge-pdf'), !!r.querySelector('.row-flags .icon')];
  }), [true, true], 'row shows PDF badge and star');

  // ---------------------------------------------------------------- search, filters, sort, tags
  await page.fill('.view-library .search-input', 'schrodinger'); await settle(400);
  eq(await $visibleRows(), ['Die gegenw\u00e4rtige Situation in der Quantenmechanik'], 'search ignores accents');
  eq(await $text('.list-count'), '1 match', 'match count');
  await page.fill('.view-library .search-input', 'nothing-like-this'); await settle(400);
  eq(await $text('.view-library .empty-title'), 'No matches', 'no-match state');
  eq(await back(), true, 'back clears the search first');
  await settle();
  eq(await page.inputValue('.view-library .search-input'), '', 'search cleared');
  eq(await $count('.view-library .chip'), 0, 'no chips under the search box');
  await page.selectOption('.sort select', 'year_asc'); await settle();
  eq((await $visibleRows())[0], 'Die gegenw\u00e4rtige Situation in der Quantenmechanik', 'sort by year');
  await page.selectOption('.sort select', 'title'); await settle();
  eq((await $visibleRows())[0], 'Adam: A method for stochastic optimization', 'sort by title');
  await page.selectOption('.sort select', 'added'); await settle();
  await page.fill('.view-library .search-input', 'tag:"to read"'); await settle(400);
  eq((await $visibleRows()).length, 1, 'tag filter result');
  await back(); await settle();

  // ---------------------------------------------------------------- DOI lookup (found / not found)
  await page.click('.fab'); await settle();
  await tapText('.action', 'Look up a DOI or PubMed ID');
  await page.fill('.sheet input', 'hello');
  await tapText('.sheet .btn-primary', 'Look up');
  ok((await $text('.sheet .form-error')).indexOf('That is not a DOI') === 0, 'lookup rejects text without an identifier');
  await page.fill('.sheet input', 'https://doi.org/10.5555/owl.2024.1');
  await tapText('.sheet .btn-primary', 'Look up');
  await page.waitForSelector('.detail');
  eq(await $text('.detail .d-title'), 'A looked-up paper about owls', 'DOI lookup adds the record');
  eq(await $text('.detail .d-authors'), 'Aluco Strix, B. Bubo', 'authors shown given-name first');
  eq(await $text('.detail .d-abstract'), 'Owls read at night.', 'abstract markup removed');
  ok((await $text('.d-foot')).indexOf('by DOI lookup') > 0, 'source noted');
  await back();
  await page.click('.fab'); await settle();
  await tapText('.action', 'Look up a DOI or PubMed ID');
  await page.fill('.sheet input', '10.5555/missing');
  await tapText('.sheet .btn-primary', 'Look up');
  await page.waitForSelector('.dialog-title');
  eq(await $text('.dialog-title'), 'Not found', 'lookup failure dialog');
  await shot('08-lookup-not-found');
  await tapText('.dialog .btn', 'Close');

  // ---------------------------------------------------------------- shared links
  await push(page, { type: 'text', name: '', subject: 'Deep learning - PubMed', text: 'https://pubmed.ncbi.nlm.nih.gov/26017442/' });
  await page.waitForSelector('.detail');
  eq(await toast(), 'Already in your library', 'shared PubMed link resolves to the existing record');
  await back();
  await push(page, { type: 'text', name: '', subject: 'An interesting blog post', text: 'https://example.org/posts/owls-and-papers' });
  await page.waitForSelector('.dialog-title');
  eq(await $text('.dialog-title'), 'No DOI found', 'plain link offers a web page record');
  await tapText('.dialog .btn', 'Keep as web page');
  eq(await topTitle(), 'New reference', 'form opens');
  eq(await fieldInput('Link').inputValue(), 'https://example.org/posts/owls-and-papers', 'link prefilled');
  eq(await fieldInput('Title').inputValue(), 'An interesting blog post', 'title prefilled from the share subject');
  await tapText('.footer-bar .btn', 'Add to library');
  eq(await $text('.detail .d-type'), 'Web page', 'web page record created');
  await back();
  await push(page, { type: 'text', name: 'notes.txt', text: 'just some words without any identifier' });
  await page.waitForSelector('.dialog-title');
  eq(await $text('.dialog-title'), 'Nothing to import', 'unrecognised text is explained');
  await tapText('.dialog .btn', 'Close');

  // ---------------------------------------------------------------- a PDF shared from another app
  await page.evaluate(() => window.Android.__addFile('incoming1.pdf', 800000));
  await push(page, { type: 'pdf', file: 'incoming1.pdf', name: 'owl-paper.pdf', size: 800000, doi: '10.5555/owl.2024.1', title: '' });
  await page.waitForSelector('.file-card');
  eq(await $text('.section-title'), 'This PDF matches a reference you have', 'PDF with a known DOI suggests its reference');
  await shot('09-attach-pdf');
  await page.locator('.view:not(.is-hidden) .row').first().click(); await settle();
  eq(await $text('.detail .d-title'), 'A looked-up paper about owls', 'attached and opened');
  ok((await $text('.pdf-open')).indexOf('Open PDF') === 0, 'pdf is attached');
  await back();

  await page.evaluate(() => window.Android.__addFile('incoming2.pdf', 500));
  await push(page, { type: 'pdf', file: 'incoming2.pdf', name: 'scan_0042.pdf', size: 500, doi: '', title: '' });
  await page.waitForSelector('.file-card');
  eq(await $text('.section-title'), 'Attach it to a reference', 'PDF without DOI: pick a reference');
  ok((await $visibleRows()).length >= 2, 'references without a PDF are offered');
  eq(await back(), true, 'back asks before discarding');
  eq(await $text('.dialog-title'), 'Discard this PDF?', 'discard question');
  await tapText('.dialog .btn', 'Discard');
  ok((await calls('deleteFile')).some(c => c[1] === 'incoming2.pdf'), 'discarded file is deleted');
  ok(await $count('.view-library:not(.is-hidden)') === 1, 'back at the library');

  await page.evaluate(() => window.Android.__addFile('incoming3.pdf', 500));
  await push(page, { type: 'pdf', file: 'incoming3.pdf', name: 'My_thesis_draft.pdf', size: 500, doi: '', title: '' });
  await page.waitForSelector('.file-card');
  await tapText('.stack .btn', 'Make a new reference for it');
  eq(await topTitle(), 'Edit reference', 'new record opens for editing');
  eq(await fieldInput('Title').inputValue(), 'My thesis draft', 'title guessed from the file name');
  await back(); await settle();
  ok((await $text('.pdf-open')).indexOf('Open PDF') === 0, 'new record carries the PDF');
  await back();

  // a PDF that names a DOI the library does not have: look it up, confirm, attach
  await page.evaluate(() => window.Android.__addFile('incoming4.pdf', 4096));
  await push(page, { type: 'pdf', file: 'incoming4.pdf', name: 'download.pdf', size: 4096, doi: '10.5555/pdf.only', title: '', sure: true });
  await page.waitForSelector('.file-card');
  eq(await $text('.section-title'), 'This PDF names DOI 10.5555/pdf.only', 'PDF with an unknown DOI offers a lookup');
  await tapText('.stack .btn', 'Look it up and add it');
  await page.waitForSelector('.dialog-title');
  eq([await $text('.dialog-title'), await $text('.confirm-title')], ['Is this the article?', 'A paper known only from its PDF'], 'the match is shown for confirmation');
  await shot('09b-confirm-lookup');
  await tapText('.dialog .btn', 'Yes, add it');
  eq(await $text('.detail .d-title'), 'A paper known only from its PDF', 'confirmed record is added and opened');
  ok((await $text('.pdf-open')).indexOf('Open PDF') === 0, 'with the PDF attached');
  await back();

  // ---------------------------------------------------------------- delete
  const before = await $text('.list-count');
  await page.locator('.view-library .row', { hasText: 'My thesis draft' }).click(); await settle();
  await page.click('.view:not(.is-hidden) .bar .icon-btn[aria-label="More"]'); await settle();
  await tapText('.action', 'Delete reference');
  eq(await $text('.dialog-title'), 'Delete this reference?', 'delete asks first');
  await tapText('.dialog .btn-danger', 'Delete');
  eq(await toast(), 'Reference deleted', 'deleted');
  ok((await calls('deleteFile')).some(c => c[1] === 'incoming3.pdf'), 'its PDF file is deleted too');
  ok((await $text('.list-count')) !== before, 'count went down');

  // ---------------------------------------------------------------- tag suggestions (Gemini, mocked)
  const gemini = tags => ({ status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(tags) + '\n```' }] } }] }) });
  await page.locator('.view-library .row', { hasText: 'Quantenmechanik' }).click(); await settle();
  await page.click('.tag-add'); await settle();
  eq(await topTitle(), 'AI', 'without a key the button opens the AI set-up screen');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.ai-name')).map(e => e.textContent)),
    ['Gemma and Qwen', 'Google Gemini', 'Groq', 'OpenRouter (free models)', 'Mistral', 'Cerebras', 'GitHub Models', 'Another OpenAI-compatible service', 'OpenAlex'], 'several free services offered, and the OpenAlex key');
  await page.locator('.ai-head', { hasText: 'Google Gemini' }).click();
  await shot('17-ai-setup');
  await page.fill('input[aria-label="Google Gemini API key"]', 'TEST-KEY');
  await page.evaluate(r => { window.Android.__ai = r; }, gemini(['ready']));
  await tapText('.stack-inline .btn', 'Test');
  await page.waitForSelector('.dialog-title');
  eq(await $text('.dialog-title'), 'It works', 'key test reports success');
  await tapText('.dialog .btn', 'Close');
  await tapText('.footer-bar .btn', 'Save');
  eq(await toast(), 'AI is on: Google Gemini', 'set-up saved');
  eq(await page.evaluate(() => window.Android.__db.exec("SELECT COUNT(*) FROM meta WHERE v LIKE '%TEST-KEY%'")[0].values[0][0]), 0, 'the key is not stored in the database');
  ok((await calls('secretSet')).some(c => c[1] === 'gemini_key'), 'the key goes to the separate secret store');
  eq(await topTitle(), '', 'back on the reference');
  await page.evaluate(r => { window.Android.__ai = r; }, gemini(['Quantum mechanics', 'TO READ', 'measurement problem', 'thought experiment', 'entanglement', 'deep learning', 'history of physics', 'superposition', 'wave function']));
  await page.click('.tag-add');
  await page.waitForSelector('.sheet .chip');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .chip')).map(c => c.textContent + (c.classList.contains('is-on') ? '+' : '-'))),
    ['to read+', 'deep learning+', 'Quantum mechanics+', 'measurement problem+', 'thought experiment+', 'entanglement+', 'history of physics-', 'superposition-', 'wave function-'],
    'tags already in use come first, spelled as in the library, and start on; the top new ones start on too');
  eq(await $count('.toast'), 0, 'no toast covers the picker');
  eq(await page.evaluate(() => getComputedStyle(document.querySelector('.sheet .chip.is-on')).color), 'rgb(236, 236, 240)', 'selected chips use full-strength text');
  await shot('18-tag-picker');
  const sent = (await calls('aiPost')).pop();
  ok(sent[2] === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent' && sent[3] === 'TEST-KEY', 'request goes to the Gemini endpoint with the key');
  const prompt = JSON.parse(sent[4]).contents[0].parts[0].text;
  ok(prompt.indexOf('Die gegenw\u00e4rtige Situation in der Quantenmechanik') > 0 && /Tags already used in this library:\n(deep learning, to read|to read, deep learning)\n/.test(prompt), 'prompt carries the title and the existing tags');
  ok(prompt.indexOf('Read section 3 again') < 0, 'notes are never sent');
  await tapText('.sheet .chip', 'deep learning');
  await tapText('.sheet .chip', 'superposition');
  eq(await $text('.sheet .btn-primary'), 'Add 6 tags', 'button counts the switched-on tags');
  await page.click('.sheet .btn-primary'); await settle();
  eq(await toast(), '6 tags added', 'tags saved');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.d-tags .tag:not(.tag-add)')).map(e => e.textContent)),
    ['to read', 'Quantum mechanics', 'measurement problem', 'thought experiment', 'entanglement', 'superposition'], 'chosen tags are on the reference');
  // quota exhausted
  await page.evaluate(() => { window.Android.__ai = { status: 429, body: '{"error":{"message":"Quota exceeded"}}' }; });
  await page.click('.tag-add');
  await page.waitForSelector('.dialog-title');
  eq(await $text('.dialog-title'), 'No tag suggestions', 'failure is reported');
  ok((await $text('.dialog-body')).indexOf('quota') > 0, 'quota message');
  await tapText('.dialog .btn', 'Close');
  // retired model name: the app finds the current Flash model and retries
  await page.evaluate(() => {
    window.Android.__ai = url => url.indexOf('gemini-flash-latest') > 0 ? { status: 404, body: '{"error":{"message":"model not found"}}' }
      : { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: '["wave function"]' }] } }] }) };
    window.Android.__aiModels = { status: 200, body: JSON.stringify({ models: [
      { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4-flash-image', supportedGenerationMethods: ['generateContent'] }] }) };
  });
  await page.click('.tag-add');
  await page.waitForSelector('.sheet .chip');
  ok((await calls('aiPost')).pop()[2].indexOf('models/gemini-3.8-flash:generateContent') > 0, 'retried with the newest plain Flash model');
  await back(); await settle();
  await back(); await settle();
  // fallback: Gemini out of quota, Groq takes over (OpenAI format, Bearer key, model chosen from its list)
  await page.evaluate(() => {
    window.Android.__ai = url => /googleapis/.test(url) ? { status: 429, body: '{"error":{"message":"Quota exceeded"}}' }
      : { status: 200, body: JSON.stringify({ choices: [{ message: { content: '<think>hmm</think>["wave function", "entanglement"]' } }] }) };
    window.Android.__aiModels = { status: 200, body: JSON.stringify({ data: [{ id: 'whisper-large-v3' }, { id: 'llama-3.3-70b-versatile' }, { id: 'openai/gpt-oss-120b' }] }) };
  });
  await page.click('.view-library .ribbon-menu').catch(() => {});
  await back(); await settle();
  await page.click('.view-library .ribbon-menu'); await settle();
  await tapText('.tool', 'AI');
  await page.locator('.ai-head', { hasText: 'Groq' }).click();
  await page.fill('input[aria-label="Groq API key"]', 'GROQ-KEY');
  await tapText('.footer-bar .btn', 'Save');
  eq(await toast(), 'AI is on: Google Gemini, then Groq', 'two services in order');
  await back(); await settle();
  await page.locator('.view-library .row', { hasText: 'Quantenmechanik' }).click(); await settle();
  await page.click('.tag-add');
  await page.waitForSelector('.sheet .chip');
  const groq = (await calls('aiPost')).pop();
  eq([groq[2], groq[3], JSON.parse(groq[4]).model], ['https://api.groq.com/openai/v1/chat/completions', 'GROQ-KEY', 'openai/gpt-oss-120b'], 'Groq used when Gemini is out of quota, with the preferred model from its list');
  await tapText('.sheet .btn', 'Cancel');
  await back(); await settle();

  // automatic on import
  await page.evaluate(r => { window.Android.__ai = r; }, gemini(['owls', 'to read']));
  await push(page, { type: 'text', name: 'one.ris', text: 'TY  - JOUR\nTI  - Nocturnal reading in barn owls, a field study\nAU  - Tyto, Alba\nPY  - 2023\nJO  - Journal of Night Birds\nER  - \n' });
  await page.waitForSelector('.sheet .chip');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .chip')).map(c => c.textContent + (c.classList.contains('is-on') ? '+' : '-'))), ['to read+', 'owls+'], 'a new reference gets suggestions without asking');
  await page.click('.sheet .btn-primary'); await settle();
  await back(); await settle();
  // the Personal library: every label on top, the papers below, narrowed by the labels switched on
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.tab-label')).map(e => e.textContent)), ['Personal library', 'Public library', 'Search', 'My network'], 'tabs in order');
  await page.click('.tab[data-root=folders]'); await settle();
  const topLabels = () => page.evaluate(() => Array.from(document.querySelectorAll('.view-folders .label-chip:not(.year-chip)')).map(e => e.textContent));
  eq((await topLabels()).slice(0, 2), ['to read', 'deep learning'], 'labels on top, most used first, no counts');
  const cards = () => page.evaluate(() => Array.from(document.querySelectorAll('.view-folders .pcard-title')).map(e => e.textContent));
  const all = (await cards()).length;
  ok(all >= 4, 'all papers below');
  ok(await page.evaluate(() => /\(\d{4}\)/.test(document.querySelector('.view-folders .pcard-meta').textContent)), 'each paper shows author and year');
  await shot('22-private-library');
  await page.locator('.view-folders .label-chip', { hasText: /^to read$/ }).click(); await settle();
  eq((await cards()).length, 3, 'a label switched on: the three papers to read');
  await page.locator('.view-folders .label-chip', { hasText: /^Quantum mechanics$/ }).click(); await settle();
  eq(await cards(), ['Die gegenw\u00e4rtige Situation in der Quantenmechanik'], 'two labels: papers with both');
  await page.click('.view-folders .pcard-title'); await settle(400);
  ok(await page.isVisible('.view-folders .pcard.is-open .pcard-preview'), 'a paper opens to its preview');
  const pb = await page.locator('.view-folders .pcard.is-open .pcard-title').boundingBox();
  await page.mouse.move(pb.x + 20, pb.y + 8); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); await settle();
  await page.locator('.view-folders .pcard.is-picked .ltag-tool', { hasText: 'Edit' }).click(); await settle();
  ok(await page.isVisible('.view:not(.is-hidden) .form'), 'Edit (while choosing) opens the edit window');
  await back(); await settle();
  eq(await back(), true, 'back switches the labels off');
  await settle();
  eq((await cards()).length, all, 'all papers again');
  eq(await back(), false, 'the Personal library is the home screen');
  await goSearch(page, 'library'); await settle();
  eq(await $count('.view-library:not(.is-hidden)'), 1, 'paper search again');

  // ---------------------------------------------------------------- online search and PDF download
  await page.evaluate(() => TESS.store.setMeta('gemini_auto', '0'));
  await page.fill('.view-library .search-input', 'owls at night'); await settle(400);
  await tapText('.online-btn', 'Search online');
  await page.waitForSelector('.online-status p');
  eq(await $visibleRows(), ['Owls at night: a reading study', 'A model of owls at night', 'Day-active owls'], 'results from OpenAlex in its order');
  ok((await $text('.online-status p')).indexOf('3 results from OpenAlex') === 0, 'says where results come from');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .row')).map(r => (r.querySelector('.badge-free') ? 'free' : '-'))), ['free', 'free', '-'], 'free copies marked');
  await shot('19-online-results');
  await page.locator('.view:not(.is-hidden) .row').first().click(); await settle();
  await page.evaluate(() => { window.Android.__pdfUrls = ['https://europepmc.org/articles/PMC9000001?pdf=render']; });
  await tapText('.action', 'Add and download the PDF');
  eq(await $text('.dialog-title'), 'Where should PDFs go?', 'asked once where PDFs go');
  await tapText('.dialog .btn', 'Use Download/Tesseract');
  await page.waitForFunction(() => document.querySelector('.toast-text') && /PDF attached/.test(document.querySelector('.toast-text').textContent));
  eq((await calls('downloadPdf')).pop()[2], ['https://owlpress.example/pdf/owls.night.pdf', 'https://europepmc.org/articles/PMC9000001?pdf=render'], "publisher's PDF is tried before PubMed Central");
  eq(await toast(), 'PDF attached and saved to Download/Tesseract', 'download attached and saved');
  eq([await $text('.detail .d-title'), (await $text('.pdf-open')).indexOf('Open PDF')], ['Owls at night: a reading study', 0], 'reference added with its PDF');
  await back(); await settle();
  // the arXiv preprint: second time there is no folder question
  await page.evaluate(() => { window.Android.__pdfUrls = ['https://arxiv.org/pdf/2501.00001']; });
  await page.locator('.view:not(.is-hidden) .row', { hasText: 'A model of owls' }).click(); await settle();
  await tapText('.action', 'Add and download the PDF');
  await page.waitForFunction(() => document.querySelector('.toast-text') && /PDF attached/.test(document.querySelector('.toast-text').textContent));
  eq((await calls('downloadPdf')).pop()[2], ['https://arxiv.org/pdf/2501.00001'], 'arXiv PDF');
  await back(); await settle();
  await back(); await settle();
  await page.fill('.view-library .search-input', ''); await settle(300);
  // Unpaywall: with an email set, the publisher location comes before the repository one; nothing downloadable -> explained
  await page.click('.view-library .ribbon-menu'); await settle();
  await tapText('.tool', 'Downloads');
  await page.fill('.form input[type=email]', 'reader@example.org');
  await tapText('.form .btn', 'Choose another folder');
  await settle(300);
  ok((await page.evaluate(() => document.querySelector('.form-lead b').textContent)) === 'Documents/Papers', 'chosen folder shown');
  await page.fill('.form input[type=email]', 'reader@example.org');
  await tapText('.footer-bar .btn', 'Save');
  await back(); await settle();
  await page.evaluate(() => { window.Android.__pdfUrls = []; });
  await page.fill('.view-library .search-input', 'owls at night'); await settle(400);
  await tapText('.online-btn', 'Search online');
  await page.waitForSelector('.online-status p');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .row')).map(r => !!r.querySelector('.badge-have'))), [true, true, false], 'papers already added are marked');
  await page.locator('.view:not(.is-hidden) .row', { hasText: 'Day-active owls' }).click(); await settle();
  await tapText('.action', 'Add and download the PDF');
  ok(!(await page.$('.dialog-busy')), 'the PDF is fetched in the background: nothing blocks the app');
  await page.waitForFunction(() => /No PDF for/.test((document.querySelector('.toast-text') || {}).textContent || ''));
  ok((await $text('.toast-text')).indexOf('The download failed') > 0 || (await $text('.toast-text')).indexOf('No PDF for') === 0, 'no free copy is explained, in a note');
  eq((await calls('downloadPdf')).pop()[2], ['https://owlpress.example/day.pdf', 'https://repo.example/day.pdf'], 'Unpaywall publisher location before repository');
  await shot('20-no-pdf');
  ok(await page.evaluate(() => !!document.querySelector('.pdf-box .btn-primary') && document.querySelector('.pdf-box .btn-primary').textContent === 'Find PDF online'), 'reference page offers Find PDF online');
  await back(); await settle(); await back(); await settle();
  await page.fill('.view-library .search-input', ''); await settle(300);

  // bioRxiv: its bot check blocks plain downloads, so the PDF is fetched through the in-app browser
  const brx = await page.evaluate(() => TESS.store.importRefs([TESS.model.normalizeRef({ type: 'preprint', title: 'A bioRxiv owl preprint', doi: '10.1101/2024.06.06.000002', journal: 'bioRxiv', authors: ['Noctua, Athene'], year: 2024 })]).ids[0]);
  await page.evaluate(id => { window.Android.__pdfUrls = []; window.__openDetailForTest(id); }, brx);
  await settle();
  await tapText('.pdf-box .btn', 'Find PDF online');
  await page.waitForFunction(() => /PDF attached/.test((document.querySelector('.toast-text') || {}).textContent || ''));
  eq((await calls('fetchInBrowser')).pop().slice(2), ['https://www.biorxiv.org/content/10.1101/2024.06.06.000002v3.full.pdf', 'Noctua 2024 - A bioRxiv owl preprint.pdf'], 'latest bioRxiv version fetched through the in-app browser');
  ok((await $text('.pdf-open')).indexOf('Open PDF') === 0, 'bioRxiv PDF attached');
  await back(); await settle();

  // ---------------------------------------------------------------- searching by author
  ok(!(await page.$('.view-library .modes')), 'the library search has no author mode any more');
  await page.fill('.view-library .search-input', 'noctua'); await settle(200);
  ok(await page.isVisible('.view-library .online-btn'), 'Search offers papers online');
  await page.fill('.view-library .kw-input', "Alzheimer's, tau");
  await page.waitForSelector('.view-library .author-results .online-note');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view-library .author-results .person-row .person-name')).map(e => e.textContent)), ['Athene Noctua'], 'only the namesake with matching papers remains');
  eq(await $text('.view-library .author-results .online-note'), "1 person with papers mentioning Alzheimer's or tau. Read one to get their new papers, or open them to see their papers.", 'summary');
  ok((await $text('.view-library .author-results .person-row')).indexOf('2 matching papers of 40') > 0, 'how many papers match');
  eq(await page.$$eval('.view-library .author-results .result-row .read-btn', (n) => n.map((b) => b.textContent)), ['Read'], 'a yellow Read button in front of the author');
  await page.click('.view-library .author-results .read-btn'); await settle();
  eq(await page.$$eval('.sheet .kw-group', (n) => n.map((e) => e.textContent)), ['{Alzheimer\'s}', '{tau}'], 'Read starts from the keywords searched');
  await tapText('.sheet .btn', 'Cancel'); await settle();
  ok((await calls('httpGet')).some(c => c[2].indexOf(encodeURIComponent('"Alzheimer\'s" OR "tau"')) > 0), 'keywords sent as one OR search');
  await shot('28-author-search');
  await page.click('.view-library .author-results .person-row'); await settle();
  await page.waitForSelector('.view:not(.is-hidden) .pick-title');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-title')).map(e => e.textContent)), ['Tau in owl brains'], 'their papers that mention the keywords');
  ok((await $text('.person-all')) === 'Show all 40 papers', 'way to see everything');
  await tapText('.follow-btn', 'Read');
  eq(await page.$$eval('.sheet .kw-group', (n) => n.map((e) => e.textContent)), ['{Alzheimer\'s}', '{tau}'], 'reading starts from the same keywords, one group each');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .choice-title')).map(e => e.textContent)), ['As any author', 'Only as senior or corresponding author'], 'all papers or only as senior/corresponding author');
  await tapText('.sheet .btn', 'Cancel');
  await back(); await settle();
  await page.fill('.view-library .kw-input', '');
  await page.fill('.view-library .search-input', ''); await settle(300);

  // ---------------------------------------------------------------- an author's papers
  await page.fill('.view-library .search-input', 'owls at night'); await settle(400);
  await page.locator('.view-library .row', { hasText: 'Owls at night: a reading study' }).click(); await settle();
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.d-author')).map(e => e.textContent)), ['Athene Noctua'], 'author names are links');
  await page.click('.d-author');
  await page.waitForSelector('.online-status p');
  eq(await topTitle(), 'Athene Noctua', 'author page opens');
  eq(await $text('.person'), 'University of Owls \u2013 ORCID 0000-0001-2345-6789 \u2013 Ornithology', 'which person it is');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .author-actions .btn')).map(b => b.textContent)), ['Read', 'Follow'], 'profile first, with Read and Follow');
  ok(await page.evaluate(() => { const c = document.querySelector('.view:not(.is-hidden) .author-card'), p = document.querySelector('.view:not(.is-hidden) .pick'); return c && p && (c.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'papers come after the profile');
  ok(await page.evaluate(() => !!document.querySelector('.view:not(.is-hidden) .author-card .tesseract-quill')), 'placeholder portrait');
  ok(await page.evaluate(() => document.querySelector('.view:not(.is-hidden) .author-actions .btn-primary').disabled), 'Follow needs the network');
  ok((await calls('httpGet')).some(c => /works\/doi:10\.7777\/owls\.night\?select=authorships/.test(c[2])), 'identified through the paper, not by name');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-title')).map(e => e.textContent)),
    ['Owls at dawn', 'Owls at night: a reading study', 'Owl calls in cities'], "that person's papers, newest first");
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-state')).map(e => e.textContent)), ['', 'In your library', ''], 'papers already saved are marked');
  await page.locator('.view:not(.is-hidden) .pick').nth(0).click(); await settle(100);
  await page.locator('.view:not(.is-hidden) .pick').nth(2).click(); await settle(100);
  eq(await $text('.footer-bar .btn'), 'Add 2 references', 'ticked papers counted');
  await shot('21-author-page');
  await page.click('.footer-bar .btn'); await settle();
  eq(await toast(), 'Added 2 references', 'ticked papers added');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-state')).map(e => e.textContent)), ['In your library', 'In your library', 'In your library'], 'now all marked as saved');
  await back(); await settle(); await back(); await settle();
  await page.fill('.view-library .search-input', ''); await settle(300);

  // ---------------------------------------------------------------- following and the New feed
  await page.fill('.view-library .search-input', 'owls at night'); await settle(400);
  await page.locator('.view-library .row', { hasText: 'Owls at night: a reading study' }).click(); await settle();
  await page.click('.d-author');
  await page.waitForSelector('.online-status p');
  await page.evaluate(EPMC_HIT => { window.Android.__feedRows = [
    { key: 'doi:10.7777/owls.dusk', kind: 'epmc', date: '2026-11-30', raw: JSON.stringify({ source: 'MED', pmid: '37000009', doi: '10.7777/owls.dusk', title: 'Owls at dusk.', pubYear: '2026',
      authorList: { author: [{ lastName: 'Noctua', firstName: 'Athene' }] }, journalInfo: { journal: { title: 'Journal of Owl Studies' } } }) },
    { key: 'doi:10.7777/owls.night', kind: 'epmc', date: '2025-01-01', raw: JSON.stringify(EPMC_HIT) },
    { key: 'doi:10.48550/arxiv.2601.00002', kind: 'arxiv', date: '2026-11-29', raw: '<entry><id>http://arxiv.org/abs/2601.00002v1</id><published>2026-11-29T00:00:00Z</published><title>Owl vision preprint</title><summary>S</summary><author><name>Athene Noctua</name></author></entry>' }]; }, EPMC_HIT);
  await tapText('.follow-btn', 'Read');
  eq(await $text('.sheet-title'), 'Read Athene Noctua', 'asks what to read, with optional keywords');
  await page.click('.sheet .choice:nth-child(2)');
  for (const k of ['owl', 'glia']) { await page.fill('.sheet .picker-new input', k); await page.click('.sheet .picker-new .tag-plus'); }
  eq(await page.$$eval('.sheet .kw-group', (n) => n.length), 2, 'author keywords as groups, like journals');
  await tapText('.sheet .btn-primary', 'Read');
  eq(await $text('.follow-btn'), 'Reading', 'author read');
  eq(await page.evaluate(() => TESS.store.follows().map(f => [f.kind, f.label, f.keywords, f.senior])), [['author', 'Athene Noctua', ['owl', 'glia'], true]], 'stored with its keywords, senior/corresponding only');
  eq(await page.evaluate(() => window.Android.__db.exec('SELECT q_openalex FROM follows')[0].values[0][0]), 'filter=author.id:A1;senior', 'read by OpenAlex id, not by name');
  ok((await calls('scheduleFeed')).pop()[1] === true, 'daily check scheduled');
  await settle(300);
  eq(await page.evaluate(() => document.body.classList.contains('has-tabs')), false, 'tab bar hidden behind the author page');
  await back(); await settle(); await back(); await settle();
  await page.fill('.view-library .search-input', ''); await settle(300);
  eq(await page.evaluate(() => [document.querySelector('.tab-badge').hidden, document.querySelector('.tab-badge').textContent]), [false, '2'], 'New tab counts new papers not already in the library');
  await page.click('.tab[data-root=feed]'); await settle();
  const feedTitles = () => page.evaluate(() => Array.from(document.querySelectorAll('.view-feed .pcard-title')).map(e => e.textContent));
  eq(await feedTitles(), ['Owls at dusk', 'Owl vision preprint'], 'public library: new papers newest first, skipping ones already in the library');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view-feed .label-group-name')).map(e => e.textContent)), [], 'no name tags on top: each paper says who brought it');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view-feed .ribbon > .icon-btn')).map(e => e.getAttribute('aria-label'))),
    ['Filter', 'Check for new papers now', 'Switch the filters off', 'Public library menu'], 'Filter, refresh and clear beside the menu');
  await require('./harness').pullToRefresh(page); await settle(200);
  ok((await calls('checkFeed')).pop()[1] === true, 'refresh checks everything you read now');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view-feed .pcard-src')).map(e => e.textContent)), ['Athene Noctua published thisowl', 'Athene Noctua published thisowl'], 'each paper says what brought it, and the keywords it matched');
  ok(await page.evaluate(() => Array.from(document.querySelectorAll('.view-feed .pcard-meta')).every(e => /\((today|yesterday|\d+ days ago|\d+ months? ago|this month)\)$/.test(e.textContent))), 'how long ago it was published follows the journal and year');
  ok(await page.evaluate(() => Array.from(document.querySelectorAll('.view-feed .pcard-ago')).every(e => getComputedStyle(e).color === 'rgb(243, 182, 63)')), 'how long ago is always in amber');
  ok(await page.isHidden('.view-feed .labels-clear'), 'no clear button while nothing is off');
  ok(!(await page.$eval('.view-feed .labels-top', (e) => e.classList.contains('is-open'))), 'the filters are shut until Filter is pressed');
  await page.click('.view-feed .feed-filter'); await settle(150);
  eq(await texts('.view-feed .filter-title'), ['Tags', 'Journal', 'Timeline'], 'tags, journal and timeline, all open');
  eq(await texts('.view-feed .year-chip'), ['Last week', 'Last month', 'Last 3 months', 'Last 6 months', 'Last year', 'Last 2 years'], 'the timeline choices');
  await page.locator('.view-feed .year-chip', { hasText: 'Last week' }).click(); await settle(100);
  ok((await feedTitles()).length <= 2 && await page.isVisible('.view-feed .labels-clear'), 'a time filter shows the clear button');
  await page.click('.view-feed .labels-clear'); await settle(100);
  eq((await feedTitles()).length, 2, 'clear switches the filters off');
  await page.click('.view-feed .feed-filter'); await settle(150);
  await settle(400); ok(!(await page.$eval('.view-feed .labels-top', (e) => e.classList.contains('is-open'))) && (await page.$eval('.view-feed .labels-top', (e) => e.getBoundingClientRect().height)) < 3, 'Filter slides them shut again');
  await shot('23-public-library');
  await page.locator('.view-feed .pcard', { hasText: 'Owl vision' }).click(); await settle(300);
  ok(await page.evaluate(() => document.querySelector('.view-feed .pcard.is-open .pcard-title').textContent === 'Owl vision preprint'), 'tapping a paper opens its preview');
  await page.locator('.view-feed .pcard.is-open .pv-actions .btn', { hasText: 'Add to library' }).click(); await settle();
  ok((await toast()) !== 'Added to your Personal library', 'no message when a paper is added');
  ok(await page.evaluate(() => TESS.store.list({ q: 'Owl vision preprint' }).rows.length === 1), 'it is in the library');
  eq(await feedTitles(), ['Owls at dusk', 'Owl vision preprint'], 'added paper stays in the public library, where it was');
  await shot('23b-copied-to-private');
  ok(await page.evaluate(() => { const c = document.querySelector('.view-feed .pcard.is-copied'); return !!c && c.classList.contains('is-open') && /Copied to your Personal library/.test(c.textContent); }), 'open still, with a green border saying it was copied');
  await page.evaluate(() => TESS.views && 0); await page.click('.tab[data-root=folders]'); await settle(); await page.click('.tab[data-root=feed]'); await settle(300);
  ok(await page.evaluate(() => { const c = Array.from(document.querySelectorAll('.view-feed .pcard')).filter(e => /Owl vision preprint/.test(e.textContent))[0]; return !!c && c.classList.contains('is-copied'); }), 'and still marked on the next visit');
  await goSearch(page, 'library'); await settle();
  eq(await page.evaluate(() => document.querySelector('.tab-badge').hidden), true, 'leaving New marks the rest as seen');

  // ---------------------------------------------------------------- warnings: retraction and a published preprint
  await page.evaluate(() => {
    window.Android.__setHttp = true;
  });
  const notices = await page.evaluate(() => new Promise(res => {
    const ref = TESS.model.normalizeRef({ title: 'A doomed study of owls', doi: '10.7777/doomed', authors: ['Noctua, Athene'], year: 2020 });
    const id = TESS.store.importRefs([ref]).ids[0];
    TESS.notices.checkOne(id, () => res([id, TESS.store.get(id).notices]));
  }));
  eq(notices[1].map(n => n.label + ':' + n.doi), ['Retracted:10.7777/doomed.retraction', 'Corrected:10.7777/doomed.erratum'], 'retraction and correction found (record and notice search)');
  await page.fill('.view-library .search-input', 'doomed'); await settle(400);
  eq(await page.evaluate(() => document.querySelector('.view-library .badge-notice').textContent), 'Retracted', 'row shows the warning');
  await page.locator('.view-library .row').first().click(); await settle();
  ok((await $text('.notice.is-severe')).indexOf('Retracted (2024-03-01).') === 0, 'reference page shows the notice');
  await shot('24-retracted');
  await back(); await settle();
  await page.fill('.view-library .search-input', ''); await settle(300);
  const pre = await page.evaluate(() => new Promise(res => {
    const ref = TESS.model.normalizeRef({ type: 'preprint', title: 'Owl genomes, a preprint', doi: '10.1101/2024.05.05.000001', journal: 'bioRxiv', authors: ['Noctua, Athene'], year: 2024 });
    const id = TESS.store.importRefs([ref]).ids[0];
    TESS.store.setStar(id, true);
    TESS.notices.checkOne(id, () => res(id));
  }));
  await page.evaluate(id => { window.__openDetailForTest(id); }, pre);
  await settle();
  ok((await $text('.notice.is-info')).indexOf('A journal version of this preprint exists. 10.7777/owl.genomes') === 0, 'published version found via bioRxiv');
  await tapText('.notice .btn', 'Switch to the journal version');
  await page.waitForFunction(() => /journal version/.test((document.querySelector('.toast-text') || {}).textContent || ''));
  eq([await $text('.detail .d-title'), await $text('.d-type')], ['Owl genomes in full', 'Journal article'], 'switched to the journal version');
  ok((await $text('.d-note-text')).indexOf('Preprint: 10.1101/2024.05.05.000001') >= 0, 'preprint DOI kept in the note');
  ok(await page.evaluate(id => TESS.store.get(id).starred, pre), 'star kept');

  // ---------------------------------------------------------------- citations
  await tapText('.d-tools .btn', 'Cited by');
  await page.waitForSelector('.online-status p');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-title')).map(e => e.textContent)), ['A newer owl paper', 'Owls at night: a reading study'], 'citing papers, newest first');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-state')).map(e => e.textContent)), ['Free PDF available', 'In your library'], 'marks');
  await shot('25-cited-by');
  await page.locator('.view:not(.is-hidden) .pick').first().click(); await settle(100);
  await page.click('.footer-bar .btn'); await settle();
  eq(await toast(), 'Added 1 reference', 'citing paper added');
  ok(await page.evaluate(() => TESS.store.list({ q: 'newer owl paper' }).rows[0].authors[0]) === 'Strix, Barbara', 'OpenAlex author names stored family-first');
  await back(); await settle();
  await tapText('.d-tools .btn', 'References');
  await page.waitForSelector('.online-status p');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.view:not(.is-hidden) .pick-title')).map(e => e.textContent)), ['An old owl reference'], 'reference list');
  ok(await page.evaluate(() => /An old owl reference is cited/.test(TESS.store.list({}).rows.map(r => r.title).join()) === false), 'nothing added unasked');
  await back(); await settle();

  // ---------------------------------------------------------------- summary on request, saved only if asked
  await page.evaluate(() => { window.Android.__ai = { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Owl genomes were sequenced.\n\nThey are large.\n\n- Sample size: 12 owls\n- Main conclusion: Owls are large.' }] } }] }) }; });
  const pdfCallsBefore = (await calls('aiPostPdf')).length;
  await tapText('.d-tools .btn', 'Summarize');
  await settle();
  eq(await $text('.dialog-title'), 'No PDF', 'without a PDF there is no summary, the abstract is never summarised');
  eq((await calls('aiPostPdf')).length, pdfCallsBefore, 'nothing was sent');
  await tapText('.dialog .btn', 'Close');
  await back(); await settle();
  // with a PDF, the PDF itself is sent
  await page.locator('.view-library .row', { hasText: 'Owls at night: a reading study' }).click(); await settle();
  await tapText('.d-tools .btn', 'Summarize');
  await page.waitForSelector('.summary-text');
  ok(/^dl/.test((await calls('aiPostPdf')).pop()[5]), 'the PDF is sent when there is one');
  eq(await $text('.sheet-note'), 'Made from the PDF by Google Gemini. Check it against the paper.', 'says it read the PDF');
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.summary-text p')).map(p => p.textContent)), ['Owl genomes were sequenced.', 'They are large.'], 'summary shown');
  eq(await $text('.summary-list li:nth-child(1)'), 'Sample size: 12 owls', 'bullet points shown as a list');
  const asked = (await calls('aiPostPdf')).pop().join(' ');
  ['Sample size', 'Effect size range', 'Multiple comparisons correctly applied', 'Main methods', 'Closest related work and its method', 'Main conclusion'].forEach((k, i, all) => {
    ok(asked.indexOf('- ' + k + ':') >= 0, 'the request asks for the bullet: ' + k);
    if (i) ok(asked.indexOf('- ' + all[i - 1] + ':') < asked.indexOf('- ' + k + ':'), 'in order: ' + k);
  });
  const pdfId = await page.evaluate(() => TESS.store.list({}).rows.filter(r => /Owls at night: a reading study/.test(r.title))[0].id);
  ok((await page.evaluate(id => TESS.store.get(id).notes || '', pdfId)).indexOf('Summary (') < 0, 'not saved until asked');
  await shot('26-summary');
  await tapText('.sheet .btn', 'Save to note');
  ok((await $text('.d-note-text')).indexOf('Summary (Google Gemini, ') >= 0, 'saved to the note on request');
  await back(); await settle();
  await page.locator('.view-library .row', { hasText: 'Owls at night: a reading study' }).click(); await settle();
  await tapText('.d-tools .btn', 'Summarize');
  await page.waitForSelector('.summary-text');
  await tapText('.sheet .btn', 'Close');
  await back(); await settle();

  // ---------------------------------------------------------------- scanning a poster or screenshot
  await page.click('.fab'); await settle();
  eq(await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .action-label')).map(e => e.textContent)).then(x => x.slice(3, 5)), ['Scan a poster, slide or printed reference', 'Read a screenshot'], 'scan entries');
  await tapText('.action', 'Scan a poster');
  ok((await calls('takePhoto')).length === 1, 'camera asked for');
  await push(page, { type: 'ocr', ok: true, text: 'POSTER 42\nowls at night: a reading study, with notes\nA. Noctua, University of Owls\nathene@owls.example' });
  await page.waitForSelector('.sheet textarea');
  eq(await page.inputValue('.sheet textarea'), 'owls at night: a reading study, with notes', 'title guessed from the photo text');
  await shot('27-scan');
  await tapText('.sheet .btn-primary', 'Search online');
  await page.waitForSelector('.online-status p');
  eq((await $visibleRows())[0], 'Owls at night: a reading study', 'and found online');
  await back(); await settle();
  await push(page, { type: 'ocr', ok: true, text: 'Smith J. Nature 2015. https://doi.org/10.5555/owl.2024.1' });
  await page.waitForSelector('.detail');
  eq(await $text('.detail .d-title'), 'A looked-up paper about owls', 'a DOI in the image is looked up directly');
  await back(); await settle();

  // ---------------------------------------------------------------- tools: export, backup, restore, theme
  await page.click('.view-library .ribbon-menu'); await settle();
  eq(await topTitle(), 'Export and settings', 'tools open');
  ok(/^\d+ references$/.test(await $text('.summary-big')), 'summary');
  await shot('10-tools-night');
  await tapText('.tool', 'Export as BibTeX');
  const saved = (await calls('saveText'))[0];
  ok(/^tesseract-library-\d{4}-\d\d-\d\d\.bib$/.test(saved[1]) && saved[2] === 'application/x-bibtex' && (saved[3].match(/^@/mg) || []).length >= 5, 'BibTeX export handed to the system file dialog');
  ok((await toast()).indexOf('Saved tesseract-library-') === 0, 'export confirmation');
  await tapText('.tool', 'Export as RIS');
  ok(((await calls('saveText'))[1][3].match(/^TY {2}- /mg) || []).length >= 5, 'RIS export');
  await tapText('.tool', 'Back up library and PDFs');
  const backup = JSON.parse((await calls('backup'))[0][2]);
  ok(backup.app === 'tesseract' && backup.refs.length >= 5 && backup.refs.some(r => r.pdf === 'bbb.pdf' && r.starred), 'backup carries records, stars and PDF names');
  eq(await $count('.view:not(.is-hidden) .segment button'), 0, 'no appearance choice: one palette everywhere');
  eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'night', 'the dark palette whatever the phone says');
  await shot('11-tools-day');
  await tapText('.tool', 'How adding works');
  eq(await topTitle(), 'How adding works', 'help opens');
  await shot('12-help-day');
  await back(); await back();
  await shot('13-library-day');
  await page.locator('.view-library .row', { hasText: 'Deep learning <img' }).click(); await settle();
  await shot('14-detail-day');
  await back();

  // restore: a backup with one new record and one already present
  const restoreJson = JSON.stringify({ app: 'nightowl', format: 1, refs: [
    backup.refs[0],
    { type: 'article', title: 'A record that only exists in the backup', authors: ['Backup, Betty'], year: 2020, journal: 'Journal of Tests', pdf: 'old.pdf', pdfName: 'x.pdf', pdfSize: 10, starred: true, added: 1500000000000 }
  ] });
  await page.evaluate(() => window.Android.__addFile('old-1.pdf', 10));
  await push(page, { type: 'restore', ok: true, json: restoreJson, renamed: { 'old.pdf': 'old-1.pdf' }, files: ['old-1.pdf'] });
  await settle();
  eq(await toast(), 'Backup restored: added 1', 'restore merges');
  await page.fill('.view-library .search-input', 'only exists in the backup'); await settle(400);
  eq(await page.evaluate(() => { const r = document.querySelector('.view-library .row'); return [!!r.querySelector('.badge-pdf'), !!r.querySelector('.row-flags .icon')]; }), [true, true], 'restored record has its PDF and star');
  await back(); await settle();
  await push(page, { type: 'restore', ok: false, message: 'That file is not a Tesseract backup.' });
  await settle();
  eq(await toast(), 'That file is not a Tesseract backup.', 'bad backup is reported');
  await push(page, { type: 'error', message: 'The file could not be read.' });
  await settle();
  eq(await toast(), 'The file could not be read.', 'native errors surface as a message');

  // ---------------------------------------------------------------- back button at the root, a large library
  eq(await back(), true, 'back from Paper search goes to the Personal library');
  await settle();
  eq(await back(), false, 'back on the Personal library lets the app close');
  await goSearch(page, 'library'); await settle();
  let ris = '';
  for (let i = 0; i < 3000; i++) {
    ris += 'TY  - JOUR\nTI  - Synthetic study number ' + i + ' of nocturnal reading habits\nAU  - Author' + (i % 97) + ', Test\nPY  - ' + (1990 + (i % 35)) +
      '\nJO  - Journal of Bulk Imports\nVL  - ' + (i % 50) + '\nSP  - ' + i + '\nAB  - Abstract text for record ' + i + ' with some filler words to search through.\nER  - \n\n';
  }
  const t0 = Date.now();
  await push(page, { type: 'text', name: 'big.ris', text: ris });
  await page.waitForSelector('.pick');
  eq(await $text('.footer-bar .btn'), 'Add 3000 references', 'large file previewed');
  await page.click('.footer-bar .btn'); await settle(600);
  const tImport = Date.now() - t0;
  ok((await toast()).indexOf('Added 3000') === 0, 'large import done');
  eq(await $count('.view-library .row'), 60, 'only the first page of rows is rendered');
  await page.evaluate(() => { const b = document.querySelector('.view-library .view-body'); b.scrollTop = b.scrollHeight; });
  await settle(500);
  eq(await $count('.view-library .row'), 120, 'scrolling loads the next page');
  const t1 = Date.now();
  await page.fill('.view-library .search-input', 'number 2999 reading'); await settle(500);
  eq(await $visibleRows(), ['Synthetic study number 2999 of nocturnal reading habits'], 'search in a 3000-record library');
  console.log('   (3000-record import ' + tImport + ' ms, search round trip ' + (Date.now() - t1) + ' ms incl. waits)');
  await shot('15-search-day');

  eq(errors, [], 'no page errors or console errors during the whole run');
  await browser.close();

  // ---------------------------------------------------------------- narrow and small screen, day theme from the phone setting
  const small = await openApp({ night: false, width: 320, height: 568, http: HTTP });
  eq(await small.page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'night', 'dark even when the phone is set to light');
  await push(small.page, { type: 'text', name: 'mixed.ris', text: fixture('mixed.ris') });
  await small.page.waitForSelector('.pick');
  await small.page.click('.footer-bar .btn');
  await small.page.waitForTimeout(500);
  await small.page.screenshot({ path: path.join(OUT, '16-small-screen-day.png') });
  const overflow = await small.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  eq(overflow, false, 'no horizontal overflow at 320px');
  eq(small.errors, [], 'no errors on the small screen');
  await small.browser.close();

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });

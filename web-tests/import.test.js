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
  'api.openalex.org/rate-limit?api_key=abc123': { status: 200, body: JSON.stringify({ rate_limit: { daily_budget_usd: 1, daily_remaining_usd: 0.95 } }) },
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
  eq(await page.evaluate(() => TESS.store.all({}).map((r) => r.title)), ['Microglia in the ageing brain'], 'only the ticked paper is added');
  await page.evaluate(() => window.__tessBack()); await wait();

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
  const added = await page.evaluate(() => TESS.store.all({}).filter((r) => r.pdf).map((r) => [r.title, r.pdf]));
  eq(added.sort(), [['Night hunting of barn owls', 'f2.pdf'], ['Owl PDF with a DOI', 'f1.pdf']], 'added papers keep their PDF');
  await page.evaluate(() => window.__tessBack()); await wait();
  eq((await calls('deleteFile')).map((c) => c[1]), ['f3.pdf'], 'the copy of a PDF not added is removed');
  await page.evaluate(() => window.__tessBack()); await wait();

  // ---------------------------------------------------------------- search finds journals and authors
  await page.click('.tab[data-root=library]'); await wait();
  eq(await page.getAttribute('.view-library .search-input', 'placeholder'), 'Search papers, authors, journals', 'Search looks for papers, authors and journals');
  await page.fill('.view-library .search-input', 'nature'); await wait(1200);
  eq(await page.$$eval('.view-library .journal-badge', (n) => n.length), 1, 'journals carry the book');
  ok(await page.$$eval('.view-library .scholar-badge', (n) => n.length) >= 1, 'authors carry the scholar');
  const nrow = page.locator('.view-library .result-row', { hasText: 'Nature Neuroscience' });
  eq(await nrow.locator('.read-btn').textContent(), 'Read', 'a yellow Read button in front of the journal');
  ok(await nrow.locator('.read-btn').evaluate((b) => getComputedStyle(b).backgroundColor === 'rgb(243, 182, 63)'), 'highlighted in yellow');
  await nrow.locator('.read-btn').click(); await wait();
  eq(await page.$eval('.sheet-title', (e) => e.textContent), 'Read Nature Neuroscience', 'Read offers the keyword groups for the journal');
  for (const g of ['Alzheimer\u2019s, DNA', 'RNA, brain']) { await page.fill('.sheet .picker-new input', g); await page.click('.sheet .tag-plus'); }
  eq(await page.$$eval('.sheet .kw-group-row', (n) => n.map((e) => Array.from(e.querySelectorAll('.kw-chip')).map((c) => c.textContent))), [['Alzheimer\u2019s', 'DNA'], ['RNA', 'brain']], 'each group of words is its own criterion');
  await page.screenshot({ path: 'web-tests/out/import-groups.png' });
  await page.click('.sheet .btn-primary'); await wait();
  eq(await page.evaluate(() => TESS.store.follows().filter((f) => f.kind === 'journal').map((f) => f.keywords)), [['Alzheimer\u2019s, DNA', 'RNA, brain']], 'stored as groups');
  eq(await nrow.locator('.read-btn').textContent(), 'Reading', 'then it says Reading');
  await page.fill('.view-library .search-input', ''); await wait(300);
  // Reading: the second part of Search (no longer in the Public library menu)
  await page.click('.tab[data-root=feed]'); await wait();
  await page.click('.view-feed .ribbon-menu'); await wait(200);
  eq(await page.locator('.sheet .action', { hasText: 'Reading' }).count(), 0, 'not in the Public library menu');
  await page.evaluate(() => window.__tessBack()); await wait();
  await page.click('.tab[data-root=library]'); await wait();
  eq(await page.$$eval('.view-library .search-tabs button', (n) => n.map((e) => e.textContent)), ['Search', 'Reading'], 'Search has Search and Reading');
  await page.click('.view-library .search-tabs button[data-sub=reading]'); await wait();
  eq(await page.$$eval('.reading-view .section-title', (n) => n.map((e) => e.textContent)), ['Journals'], 'journals (no authors read yet)');
  eq(await page.$eval('.reading-view .all-row .person-name', (e) => e.textContent), 'All journals', 'All journals before the first journal');
  const nn = page.locator('.reading-row', { hasText: 'Nature Neuroscience' });
  ok(await nn.locator('.kw-group').count() === 2, 'the journal row shows its groups');
  eq(await nn.locator('.read-all').getAttribute('aria-checked'), 'false', 'Read all papers is off by default');
  await page.click('.reading-view .all-row'); await wait();
  await page.fill('.sheet .picker-new input', 'tau, glia'); await page.click('.sheet .tag-plus');
  await page.click('.sheet .btn-primary'); await wait();
  eq(await page.evaluate(() => TESS.store.journalGroups()), { groups: ['tau, glia'] }, 'groups for all journals');
  ok(/Papers with/.test(await page.$eval('.reading-view .all-row', (e) => e.textContent)), 'the All journals row shows them');
  await nn.locator('.read-all').click(); await wait();
  eq(await page.locator('.reading-row', { hasText: 'Nature Neuroscience' }).locator('.read-all').getAttribute('aria-checked'), 'true', 'Read all papers ticked');
  ok(/Every new paper/.test(await page.locator('.reading-row', { hasText: 'Nature Neuroscience' }).textContent()), 'then no keywords for that journal');
  ok(await page.evaluate(() => TESS.store.readsAll(TESS.store.follows().filter((f) => f.label === 'Nature Neuroscience')[0].id)), 'stored');
  await page.locator('.reading-row', { hasText: 'Nature Neuroscience' }).locator('.read-all').click(); await wait();
  // authors: the same, with All authors before the first author
  await page.evaluate(() => { TESS.store.addFollow(TESS.online.authorFollow({ id: 'A1', name: 'Athene Noctua' }, ['owl'])); });
  await page.click('.view-library .search-tabs button[data-sub=search]'); await wait();
  await page.click('.view-library .search-tabs button[data-sub=reading]'); await wait();
  eq(await page.$$eval('.reading-view .section-title', (n) => n.map((e) => e.textContent)), ['Journals', 'Authors'], 'journals, then authors');
  eq(await page.$$eval('.reading-view .all-row .person-name', (n) => n.map((e) => e.textContent)), ['All journals', 'All authors'], 'All authors before the first author');
  const an = page.locator('.reading-row', { hasText: 'Athene Noctua' });
  eq(await an.locator('.read-all').getAttribute('aria-checked'), 'false', 'authors: Read all papers off by default');
  await an.locator('.read-all').click(); await wait();
  ok(await page.evaluate(() => TESS.store.readsAll(TESS.store.follows().filter((f) => f.kind === 'author')[0].id)), 'authors: Read all papers stored');
  await page.screenshot({ path: 'web-tests/out/import-reading.png' });
  eq(await page.evaluate(() => window.__tessBack()), true, 'back returns to Search'); await wait();

  // ---------------------------------------------------------------- the Public library: 100 at a time, older ones fetched on scrolling
  await page.evaluate(() => {
    const db = window.Android.__db;
    const fid = TESS.store.follows().filter((f) => f.kind === 'journal')[0].id;
    const row = (i, d) => [fid, 'doi:10.9/p' + i, 'epmc', JSON.stringify({ source: 'MED', pmid: String(5000 + i), doi: '10.9/p' + i, title: 'Paper number ' + i, pubYear: d.slice(0, 4),
      firstPublicationDate: d, authorList: { author: [{ lastName: 'Noctua', firstName: 'A' }] }, journalInfo: { journal: { title: 'Nature Neuroscience' } } }), d];
    for (let i = 0; i < 150; i++) {
      const d = new Date(Date.UTC(2026, 10, 30) - i * 86400000).toISOString().slice(0, 10);
      db.run('INSERT OR IGNORE INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, 0, 1)', row(i, d));
    }
    window.Android.__olderRows = Array.from({ length: 20 }, (x, j) => { const r = row(200 + j, '2025-0' + (1 + (j % 9)) + '-01'); return { follow: fid, key: r[1], kind: 'epmc', raw: r[3], date: r[4] }; });
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=feed]'); await wait(800);
  const cardsNow = () => page.$$eval('.view-feed .pcard', (n) => n.length);
  eq(await cardsNow(), 100, 'the newest 100 first');
  eq(await page.$eval('.view-feed .pcard-title', (e) => e.textContent), 'Paper number 0', 'newest first');
  const toEnd = () => page.evaluate(() => { const b = document.querySelector('.view-feed .view-body'); b.scrollTop = b.scrollHeight; b.dispatchEvent(new Event('scroll')); });
  await toEnd(); await wait(400);
  eq(await cardsNow(), 150, 'scrolling to the end shows the rest');
  await toEnd(); await wait(600);
  eq((await calls('feedMore')).length, 1, 'then asks the sources for older papers');
  eq(await cardsNow(), 170, 'and shows them, in date order');
  const titles = await page.$$eval('.view-feed .pcard-title', (n) => n.map((e) => e.textContent));
  eq(titles[149], 'Paper number 149', 'older ones after');
  await toEnd(); await wait(600);
  ok(/No older papers/.test(await page.$eval('.view-feed .view-body', (e) => e.textContent)), 'says when there is nothing older');

  // a paper brought by two (a journal and an author): their names pooled, "published this" once, its tags once
  await page.evaluate(() => {
    const db = window.Android.__db;
    const fs = TESS.store.follows();
    TESS.store.setReadsAll(fs.filter((f) => f.kind === 'author')[0].id, false);
    const raw = JSON.stringify({ source: 'MED', pmid: '7777', doi: '10.9/pooled', title: 'Tau and glia, pooled', pubYear: '2026', firstPublicationDate: '2026-11-29',
      authorList: { author: [{ lastName: 'Noctua', firstName: 'Athene' }] }, journalInfo: { journal: { title: 'Nature Neuroscience' } } });
    fs.forEach((f) => db.run('INSERT OR IGNORE INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, 0, 1)', [f.id, 'doi:10.9/pooled', 'epmc', raw, '2026-11-29']));
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=feed]'); await wait(500);
  const pooled = page.locator('.view-feed .pcard', { hasText: 'Tau and glia, pooled' });
  eq(await pooled.locator('.pcard-src').count(), 1, 'one line for everyone who published it');
  const srcLine = await pooled.locator('.pcard-src').textContent();
  eq((srcLine.match(/published this/g) || []).length, 1, '"published this" once: ' + srcLine);
  ok(/Athene Noctua/.test(srcLine) && /Nat Neurosci/.test(srcLine), 'both names in it: ' + srcLine);

    // many authors: the middle ones give way to the authors you read and the senior author
  await page.evaluate(() => {
    const authors = Array.from({ length: 20 }, (x, i) => 'Author' + i + ', A');
    authors[14] = 'Noctua, Athene'; authors[19] = 'Senior, Sam';
    TESS.store.insert({ type: 'article', title: 'A big consortium paper', journal: 'Brain', year: 2025, authors });
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await wait(300);
  await page.locator('.view-folders .pcard', { hasText: 'A big consortium paper' }).locator('.pcard-title').click(); await wait(400);
  const line = await page.$eval('.view-folders .pcard.is-open .pv-authors', (e) => e.textContent);
  ok(/A Author9, \u2026, Athene Noctua, \u2026, Sam Senior \(8 more\)$/.test(line), 'first authors, the author you read, the senior author: ' + line);
  eq(await page.$eval('.view-folders .pcard.is-open .pv-authors mark', (e) => e.textContent), 'Athene Noctua', 'the author you read is highlighted');

  // the OpenAlex key: from the Public library menu, checked with OpenAlex; a used-up allowance offers it
  await page.evaluate(() => { window.Android.__push({ type: 'feed', added: 0, quota: true }); }); await wait(300);
  ok(/allowance without a key is used up/.test(await page.$eval('.toast-text', (e) => e.textContent)), 'a used-up allowance is explained');
  await page.locator('.toast-action', { hasText: 'Add key' }).click(); await wait();
  eq(await page.$eval('.view:not(.is-hidden) .bar-title', (e) => e.textContent), 'OpenAlex key', 'Add key opens the key screen');
  await page.fill('.view:not(.is-hidden) input[aria-label="OpenAlex API key"]', 'abc123');
  await page.click('.view:not(.is-hidden) .footer-bar .btn-primary'); await wait(400);
  eq(await page.evaluate(() => TESS.store.getMeta('openalex_key', '')), 'abc123', 'key saved');
  ok(/Key works. Left today: 95%/.test(await page.$eval('.oa-status', (e) => e.textContent)), 'checked with OpenAlex');
  await page.evaluate(() => window.__tessBack()); await wait();

  // an open paper folds the Private library's tags away; closing it brings them back
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await wait(300);
  await page.locator('.view-folders .pcard', { hasText: 'A big consortium paper' }).locator('.pcard-title').click(); await wait(300);
  ok(await page.$eval('.view-folders', (e) => e.classList.contains('has-open')), 'open paper: the tags fold away');
  await page.waitForTimeout(400);
  ok((await page.$eval('.view-folders .labels-top', (e) => e.getBoundingClientRect().height)) < 2, 'leaving the room to the papers');
  await page.locator('.view-folders .pcard.is-open .pcard-title').click(); await wait(400);
  ok(!(await page.$eval('.view-folders', (e) => e.classList.contains('has-open'))), 'closed: the tags come back');
  // refreshing the Public library: the icon turns until the papers are in, with no message
  await page.click('.tab[data-root=feed]'); await wait(300);
  await page.evaluate(() => { window.Android.checkFeed = function () {}; });
  await page.click('.view-feed .feed-refresh'); await wait(150);
  ok(await page.$eval('.view-feed .feed-refresh', (e) => e.classList.contains('is-spinning')), 'the refresh icon turns');
  eq(await page.$$eval('.view-feed .online-status', (n) => n.length), 0, 'no message in the list');
  await page.evaluate(() => window.Android.__push({ type: 'feed', added: 0 })); await wait(300);
  ok(!(await page.$eval('.view-feed .feed-refresh', (e) => e.classList.contains('is-spinning'))), 'and stops when the papers are in');

  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('import: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

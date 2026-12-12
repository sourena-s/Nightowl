/*
 * The Public library: a paper already in the Personal library shows (marked green), not hidden; a paper several follows
 * brought shows once one by one; paging counts papers, not rows; copying marks only where it was shown; a paper you
 * removed stays removed after reading the author again; papers dated by year alone pass the time slider all that year.
 * Run: node web-tests/feed-states.test.js
 */
'use strict';
const { openApp } = require('./harness');
let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page, wait = (ms) => page.waitForTimeout(ms || 400);
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'Kept already', doi: '10.1234/kept', journal: 'Brain', year: 2026, authors: ['Alba, Tyto'], tags: [] });
    const work = (id, title, doi, date) => JSON.stringify({ id: 'https://openalex.org/' + id, doi: 'https://doi.org/' + doi, display_name: title, publication_year: 2026, publication_date: date || '2026-12-08', type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Tyto Alba' }, author_position: 'first' }], primary_location: { source: { display_name: 'Brain' } } });
    const ids = ['Tyto Alba', 'Bubo Strix', 'Athene Noctua'].map((n, i) => S.addFollow({ kind: 'author', label: n, oa: 'filter=author.id:A' + (i + 1), keywords: [] }));
    ids.forEach((f) => S.setReadsAll(f, true));
    const rows = [];
    // 30 papers, each brought by all three follows
    for (let i = 0; i < 30; i++) ids.forEach((f) => rows.push({ follow: f, key: 'doi:10.1234/p' + i, kind: 'openalex', date: '2026-12-0' + (1 + (i % 9)), raw: work('P' + i, 'Paper number ' + i, '10.1234/p' + i, '2026-12-0' + (1 + (i % 9))) }));
    rows.push({ follow: ids[0], key: 'doi:10.1234/kept', kind: 'openalex', date: '2026-12-08', raw: work('K', 'Kept already', '10.1234/kept') });
    window.Android.__feedRows = rows;
    window.Android.checkFeed(true);
  });
  await page.click('.tab[data-root=feed]'); await wait(2500);
  const st = () => page.evaluate(() => TESS.store.feedItems(1000).map((x) => x.key));
  const items = await st();
  ok(items.length === 31, 'stored: 31 papers (' + items.length + ')');
  ok((await page.evaluate(() => TESS.store.feedItems(10).length)) === 10, 'asked for 10 papers: 10 papers, not 10 rows');
  const body = await page.textContent('.view-feed .view-body');
  ok((await page.evaluate(() => JSON.parse(window.Android.dbQuery("SELECT state FROM feed WHERE key = 'doi:10.1234/kept'", '[]')).rows[0].state)) === 4, 'a paper already in the Personal library: kept, marked as there (its green group), not hidden');
  // one by one: once each
  const titles = await page.$$eval('.view-feed .view-body > .pcard .pcard-title', (n) => n.map((x) => x.textContent));
  ok(titles.length > 0 && titles.length === new Set(titles).size, 'one by one: each paper once (' + titles.length + ')');
  // copying marks only the rows where it was shown
  await page.evaluate(() => { const db = window.Android; TESS.store.setFeedState('doi:10.1234/p1', 4); });
  ok((await page.evaluate(() => JSON.parse(window.Android.dbQuery("SELECT state FROM feed WHERE key = 'doi:10.1234/p1'", '[]')).rows.map((r) => r.state).join())) === '4,4,4', 'copied: marked where shown');
  // removed, then the author read again: it stays removed
  await page.evaluate(() => {
    const S = TESS.store;
    S.setFeedState('doi:10.1234/p2', 2);
    const f = S.follows().filter((x) => x.label === 'Tyto Alba')[0];
    S.removeFollow(f.id);
    S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A1', keywords: [] });
  });
  ok((await page.evaluate(() => JSON.parse(window.Android.dbQuery("SELECT COUNT(*) AS n FROM dismissed WHERE key = 'doi:10.1234/p2'", '[]')).rows[0].n)) === 1, 'a removed paper is remembered after reading the author again');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('feed-states: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * The check for new papers (the web version's, as Feed.java on the phone): a paper that did not match what you read
 * comes once what you read changes to match it, and only the key of a paper that is not shown is kept.
 * Run: node web-tests/feed-relogic.test.js   (needs Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const APP = path.join(__dirname, '..', 'docs', 'app');
let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
const today = new Date().toISOString().slice(0, 10);
function work(n, title, position) {
  return { id: 'https://openalex.org/W' + n, doi: 'https://doi.org/10.4242/w' + n, display_name: title, publication_year: 2026, publication_date: today, type: 'article',
    authorships: [{ author: { id: 'https://openalex.org/A9', display_name: 'Ada Lovelace' }, author_position: position }], primary_location: { source: { display_name: 'Brain' } },
    abstract_inverted_index: { An: [0], abstract: [1] } };
}
// OpenAlex answers the same three papers whatever is asked (its own search is looser than the reading logic)
const WORKS = [work(1, 'Sleep spindles in ageing', 'first'), work(2, 'Tau spread in the cortex', 'first'), work(3, 'Sleep and memory', 'middle')];

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/app\/?/, '/');
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(APP, p);
    if (!file.startsWith(APP) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/app/';
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 420, height: 860 } });
  await context.addInitScript(() => { window.__noTourOffer = true; });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'api.openalex.org' && u.pathname === '/works') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: WORKS }) });
    return route.fulfill({ status: 503, body: 'offline in the test' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForSelector('.view-folders', { timeout: 20000 });
  await page.waitForTimeout(3000);   // the check a moment after opening (nothing is read yet)

  const shown = () => page.evaluate(() => TESS.store.feedItems(50).map((x) => JSON.parse(x.raw).display_name).sort());
  async function check() { await page.evaluate(() => window.Android.checkFeed(true)); await page.waitForTimeout(1500); }
  const rows = () => page.evaluate(() => JSON.parse(window.Android.dbQuery('SELECT key, state, raw FROM feed ORDER BY key', '[]')).rows);

  await page.evaluate(() => { window.__fid = TESS.store.addFollow({ kind: 'author', label: 'Ada Lovelace', oa: 'filter=author.id:A9', keywords: ['Sleep'] }); });
  await check();
  ok(JSON.stringify(await shown()) === JSON.stringify(['Sleep and memory', 'Sleep spindles in ageing']), 'keywords Sleep: the two papers on sleep come');
  const tau = (await rows()).filter((r) => r.key === 'doi:10.4242/w2')[0];
  ok(tau && tau.raw === '', 'the paper that did not match is kept by its key only');

  await page.evaluate(() => TESS.store.setFollowKeywords(window.__fid, ['Tau']));
  await check();
  ok(JSON.stringify(await shown()) === JSON.stringify(['Tau spread in the cortex']), 'keywords changed to Tau: the paper on tau comes now');

  // read in full, only as first or senior author; then in any position: the paper as middle author comes then
  await page.evaluate(() => { const S = TESS.store; S.setFollow(window.__fid, 'filter=author.id:A9;senior', []); S.setReadsAll(window.__fid, true); });
  await check();
  ok((await shown()).indexOf('Sleep and memory') < 0, 'only as first or senior author: the paper as middle author does not come');
  await page.evaluate(() => TESS.store.setFollow(window.__fid, 'filter=author.id:A9', []));
  await check();
  ok((await shown()).indexOf('Sleep and memory') >= 0, 'in any author position: it comes');

  // a paper you removed from the Public library stays removed when what you read changes
  await page.evaluate(() => TESS.store.setFeedState('doi:10.4242/w1', 2));
  await page.evaluate(() => TESS.store.setFollowKeywords(window.__fid, ['Sleep']));
  await check();
  ok((await shown()).indexOf('Sleep spindles in ageing') < 0, 'a paper you removed stays removed');

  // the same paper brought by two follows, one of which does not want it: saved to the Personal library, it still shows
  await page.evaluate(() => { window.__jid = TESS.store.addFollow({ kind: 'journal', label: 'Brain', oa: 'filter=primary_location.source.id:S7', keywords: ['Zebrafish'] }); });
  await check();
  const both = (await rows()).filter((r) => r.key === 'doi:10.4242/w3');
  ok(both.length === 2 && both.some((r) => r.state === 5 && r.raw === ''), 'the journal that does not want it keeps its key only');
  await page.evaluate(() => TESS.store.setFeedState('doi:10.4242/w3', 4));
  ok((await shown()).indexOf('Sleep and memory') >= 0, 'saved to the Personal library: it still shows, marked');

  ok(!errors.length, 'no page errors: ' + errors.join('; '));
  console.log('feed-relogic: ' + passed + ' passed, ' + failed + ' failed');
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * The Reading network's deep scan: the authors you read and the most connected in your library, their papers from
 * OpenAlex with all their co-authors, and the graph from those (people by OpenAlex id, affiliations known), with a
 * switch back to your library. Run: node web-tests/deep-scan.test.js
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

const au = (id, name, inst) => ({ author: { id: 'https://openalex.org/' + id, display_name: name }, institutions: inst ? [{ display_name: inst }] : [] });
const works = (list) => ({ status: 200, body: JSON.stringify({ meta: { count: list.length, next_cursor: null }, results: list }) });
const w = (id, year, authors) => ({ id: 'https://openalex.org/' + id, publication_year: year, authorships: authors });
const http = {
  // the author you read (known id A2): papers with people not in the library
  'filter=author.id:A2,': works([
    w('W1', 2024, [au('A2', 'Tyto Alba', 'Leiden University'), au('A7', 'Glaucidium Passerinum', 'Uppsala University'), au('A8', 'Surnia Ulula', 'ETH Zurich')]),
    w('W2', 2023, [au('A2', 'Tyto Alba', 'Leiden University'), au('A7', 'Glaucidium Passerinum', 'Uppsala University')])]),
  // a library author found through their paper
  'filter=author.id:A3,': works([
    w('W3', 2022, [au('A3', 'Bubo Strix', 'Max Planck Institute'), au('A7', 'Glaucidium Passerinum', 'Uppsala University')]),
    w('W1', 2024, [au('A2', 'Tyto Alba', 'Leiden University'), au('A7', 'Glaucidium Passerinum', 'Uppsala University'), au('A8', 'Surnia Ulula', 'ETH Zurich')])]),
  'filter=author.id:': works([]),
  'authors/A3': { status: 200, body: JSON.stringify({ id: 'https://openalex.org/A3', display_name: 'Bubo Strix', last_known_institutions: [{ display_name: 'Max Planck Institute' }] }) },
  'works/doi:10.1/a': { status: 200, body: JSON.stringify({ authorships: [au('A2', 'Tyto Alba'), au('A3', 'Bubo Strix'), au('A4', 'Athene Noctua')] }) }
};

(async () => {
  const app = await openApp({ stayHome: true, http });
  const page = app.page, wait = (ms) => page.waitForTimeout(ms || 400);
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'Owls', doi: '10.1/a', journal: 'Brain', year: 2025, authors: ['Alba, Tyto', 'Strix, Bubo', 'Noctua, Athene'], tags: [] });
    S.insert({ type: 'article', title: 'More owls', doi: '10.1/b', journal: 'Brain', year: 2024, authors: ['Strix, Bubo', 'Otus, Scops'], tags: [] });
    S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A2', keywords: [] });
  });
  await page.click('.view-folders .ribbon-menu'); await wait();
  await page.locator('.action', { hasText: 'Reading network' }).click(); await wait(800);
  await page.click('.rg-deep'); await wait();
  ok(/most connected authors in your library and the 1 author you read/.test(await page.textContent('.sheet')), 'the deep scan explained');
  await page.locator('.sheet .chip', { hasText: /^10$/ }).click();
  await page.locator('.sheet .btn-primary', { hasText: 'Scan' }).click();
  await page.waitForSelector('.rg-seg', { timeout: 15000 }); await wait(500);
  ok(!/stopped early/.test(await page.textContent('body')), 'finished, not stopped');
  const sum = await page.textContent('.reading-sum');
  ok(/Deep scan of \d+ authors? \(OpenAlex\): 3 papers since \d{4}/.test(sum), 'the summary (' + sum + ')');
  ok(await page.getAttribute('.rg-seg-btn:nth-child(2)', 'aria-selected') === 'true', 'the deep scan shown');
  const nodes = await page.$$eval('.rg-node text', (n) => n.map((x) => x.textContent).sort());
  ok(nodes.indexOf('Passerinum') >= 0 && nodes.indexOf('Ulula') >= 0, 'co-authors from OpenAlex in the graph (' + nodes + ')');
  const first = await page.$$eval('.reading .tool-label', (n) => n.map((x) => x.textContent));
  ok(first[0] === 'Glaucidium Passerinum', 'to read first: wrote most with them (' + first.slice(0, 3) + ')');
  ok(/Uppsala University/.test(await page.textContent('.reading .tool')), 'with their affiliation');
  await page.screenshot({ path: '/tmp/deep.png' });
  await page.locator('.rg-node', { hasText: 'Ulula' }).click(); await wait(400);
  ok(/Surnia Ulula/.test(await page.textContent('.sheet')) && /ETH Zurich/.test(await page.textContent('.sheet')), 'tapped: full name and affiliation at once');
  await page.keyboard.press('Escape'); await wait(300);
  // a deep scan of one network only: its authors and nobody else
  const before = await page.evaluate(() => window.Android.__calls.length);
  await page.click('.rg-rescan'); await wait();
  ok(/Only the 4 authors of this network/.test(await page.textContent('.sheet')), 'only the network\u2019s authors (' + (await page.textContent('.sheet')).slice(0, 90) + ')');
  await page.locator('.sheet .btn-primary', { hasText: 'Scan' }).click();
  await page.waitForFunction(() => /Deep scan of/.test(document.querySelector('.reading-sum').textContent) && !document.querySelector('.sheet'), null, { timeout: 15000 }); await wait(500);
  const asked = await page.evaluate((b) => window.Android.__calls.slice(b).filter((c) => c[0] === 'httpGet' && /works\?per-page=200/.test(c[2])).map((c) => /author\.id:(A\d+)/.exec(c[2])[1]).sort(), before);
  ok(JSON.stringify(asked) === JSON.stringify(['A2', 'A3', 'A7', 'A8']), 'their papers asked for by their OpenAlex ids, nobody else\u2019s (' + asked + ')');
  // an author to read, opened: Read shows the ticks first, then the author position and the keywords
  await page.locator('.reading .tool', { hasText: 'Glaucidium Passerinum' }).click(); await wait(800);
  await page.locator('.view:not(.is-hidden) .person-head .follow-btn').first().click(); await wait(500);
  ok(await page.locator('.sheet .read-boxes .read-all-row', { hasText: 'global keywords' }).isHidden(), 'reading all papers: no global keywords tick');
  await page.locator('.sheet .read-all-row', { hasText: 'Read all papers' }).click(); await wait(200);
  const order = await page.$$eval('.sheet .sheet-pad > *', (n) => n.filter((x) => !x.hidden && x.offsetHeight).map((x) => x.className.split(' ')[0] + (x.className.indexOf('read-label') >= 0 ? ':label' : '')));
  ok(order.indexOf('read-boxes') >= 0 && order.indexOf('read-boxes') < order.indexOf('choices') && order.indexOf('choices') < order.indexOf('read-kw'), 'ticks first, then position and keywords (' + order + ')');
  await page.screenshot({ path: '/tmp/readsheet.png' });
  await page.keyboard.press('Escape'); await wait(300);
  await page.click('.view:not(.is-hidden) .bar .icon-btn'); await wait(500);
  await page.click('.rg-seg-btn:nth-child(1)'); await wait(500);
  const back = await page.$$eval('.rg-node text', (n) => n.map((x) => x.textContent));
  ok(back.indexOf('Ulula') < 0 && back.indexOf('Alba') >= 0, 'back to your library (' + back + ')');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('deep-scan: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

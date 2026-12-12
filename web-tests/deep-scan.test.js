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
  // scanned further: the deep scan's own co-authors, with new people
  'filter=author.id:A7,': works([w('W7', 2024, [au('A7', 'Glaucidium Passerinum', 'Uppsala University'), au('A9', 'Ninox Boobook', 'Monash University')])]),
  'filter=author.id:A9,': works([w('W9', 2023, [au('A9', 'Ninox Boobook', 'Monash University'), au('A10', 'Pulsatrix Perspicillata', 'USP')])]),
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
  // one network: no second button to scan it (the Deep scan button above does)
  ok(await page.locator('.rg-rescan').count() === 0, 'one network: no Deep scan this network button');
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
  // scanning further from the deep scan, as often as you like: each adds to it
  await page.click('.rg-seg-btn:nth-child(2)'); await wait(500);
  ok(/Scan further/.test(await page.textContent('.rg-deep')), 'on the deep scan: Scan further');
  await page.click('.rg-deep'); await wait();
  ok(/not scanned yet/.test(await page.textContent('.sheet')) && !/Last 5/.test(await page.textContent('.sheet')), 'its authors not scanned yet, over the same years');
  await page.locator('.sheet .btn-primary', { hasText: 'Scan' }).click(); await wait(2500);
  let names = await page.$$eval('.rg-node text', (n) => n.map((x) => x.textContent));
  ok(names.indexOf('Boobook') >= 0 && names.indexOf('Passerinum') >= 0 && /4 papers/.test(await page.textContent('.reading-sum')), 'added: the new co-author, the old ones kept (' + await page.textContent('.reading-sum') + ')');
  await page.click('.rg-deep'); await wait();
  await page.locator('.sheet .btn-primary', { hasText: 'Scan' }).click(); await wait(2500);
  names = await page.$$eval('.rg-node text', (n) => n.map((x) => x.textContent));
  ok(names.indexOf('Perspicillata') >= 0 && /5 papers/.test(await page.textContent('.reading-sum')), 'and again: further still (' + await page.textContent('.reading-sum') + ')');
  // kept on this device when you leave (not in a backup)
  const kept = await page.evaluate(() => { const o = JSON.parse(TESS.store.getMeta('reading_net_state', 'null')); return o && o.scan ? [o.mode, o.scan.teams.length, Object.keys(o.scan.people).length, JSON.stringify(o)] : null; });
  ok(kept && kept[0] === 'deep' && kept[1] === 5 && kept[2] >= 6, 'the networks kept on this device: authors and who wrote with whom (' + (kept && kept.slice(0, 3)) + ')');
  ok(kept && !/openalex\.org\/W|"refs"|"title"|"doi"|"W[0-9]+"/.test(kept[3]), 'no papers kept: no paper ids, titles or links');
  ok(await page.evaluate(() => TESS.store.all({}).length) === 2, 'and nothing added to the library');
  ok(!/reading_net_state/.test(await page.evaluate(() => TESS.store.fullBackup())), 'and not in a backup (no syncing)');
  // a larger dot for the author with most papers (up to 7)
  const rs = await page.$$eval('.rg-dot', (n) => n.map((x) => Number(x.getAttribute('r'))));
  ok(Math.max(...rs) <= 7 && Math.max(...rs) > 3.5, 'the largest dot twice the old ceiling (' + Math.max(...rs) + ')');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('deep-scan: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

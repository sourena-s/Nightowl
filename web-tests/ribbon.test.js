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
  await search('tau');
  eq(await texts(page, '.view-folders .plate-name'), ['1 paper found'], 'by title');
  eq(await texts(page, '.view-folders .book-title'), ['Tau seeds'], 'the paper');
  await search('noctua');
  eq(await texts(page, '.view-folders .book-title').then((x) => x.sort()), ['Microglia in ageing', 'Sleep spindles'], 'by author, untagged papers too');
  await search('glymphatic');
  ok((await texts(page, '.view-folders .plate-name'))[0].indexOf('in the abstract') > 0 || (await texts(page, '.view-folders .book-title'))[0] === 'Tau seeds', 'else by abstract');
  await search('zebrafish');
  ok((await texts(page, '.view-folders .search-note'))[0].indexOf('No paper') === 0, 'nothing found says so');
  await page.click('.view-folders .search-clear'); await page.waitForTimeout(400);
  eq((await texts(page, '.view-folders .plate-name')).length, 3, 'clearing brings the shelves back');
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(200);
  eq(await texts(page, '.sheet .action-label'), ['Organise shelves', 'AI models and services', 'AI chat', 'Import, back up and more'], 'the Private library menu');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.view-folders .book')).backgroundColor) === 'rgb(29, 29, 32)', 'books are very dark grey');
  const w = await page.evaluate(() => document.querySelector('.view-folders .book').getBoundingClientRect().width / window.innerWidth);
  ok(w > 0.93 && w < 0.97, 'a book is about 95% of the screen wide: ' + w.toFixed(3));
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('ribbon: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

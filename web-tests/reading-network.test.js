/*
 * The Reading network (three-stripe menu): the graph of authors you read and those to read, the authors to read, and
 * keywords you may be missing (added to papers, with Undo). Run: node web-tests/reading-network.test.js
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
    S.insert({ type: 'article', title: 'Sleep and circadian rhythm in owls', doi: '10.1/a', journal: 'Brain', year: 2025, authors: ['Alba, Tyto', 'Strix, Bubo', 'Noctua, Athene'], tags: ['Sleep'], keywords: ['Circadian rhythm', 'Melatonin'] });
    S.insert({ type: 'article', title: 'Barn owl hearing and sleep', doi: '10.1/b', journal: 'Brain', year: 2024, authors: ['Alba, T.', 'Strix, B.', 'Otus, Scops'], tags: ['Hearing'], keywords: ['Circadian rhythm'] });
    S.insert({ type: 'article', title: 'Night vision', doi: '10.1/c', journal: 'Brain', year: 2023, authors: ['Strix, Bubo', 'Bubo, Ketupa'], tags: [], keywords: ['Melatonin'] });
    S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A2', keywords: [] });
  });
  await page.click('.view-folders .ribbon-menu'); await wait();
  ok(await page.locator('.action', { hasText: 'Reading network' }).count() === 1, 'in the three-stripe menu');
  await page.locator('.action', { hasText: 'Reading network' }).click(); await wait(800);
  const text = await page.textContent('.reading');
  ok(/You read 1 author; 1 of them is in these papers/.test(text), 'the summary');
  const nodes = await page.$$eval('.rg-node', (n) => n.map((x) => x.getAttribute('class') + ':' + x.textContent));
  ok(nodes.some((n) => /is-read/.test(n) && /Alba/.test(n)) && nodes.some((n) => /is-new/.test(n) && /Strix/.test(n)), 'the graph: whom you read and whom to read (' + nodes + ')');
  const first = await page.$$eval('.reading .tool-label', (n) => n.map((x) => x.textContent));
  ok(first[0] === 'Bubo Strix', 'the first author to read: two papers with Tyto Alba (' + first.slice(0, 3) + ')');
  ok(first.indexOf('Ketupa Bubo') < 0 || first.indexOf('Ketupa Bubo') > first.indexOf('Melatonin') , 'nobody who never wrote with an author you read is suggested');
  ok(first.indexOf('Circadian rhythm') >= 0 && first.indexOf('Melatonin') >= 0, 'keywords you may be missing');
  ok(first.indexOf('Sleep') >= 0, 'a paper mentions Sleep without having it');
  await page.screenshot({ path: '/tmp/reading.png', fullPage: false });
  await page.locator('.reading .tool', { hasText: 'Circadian rhythm' }).click(); await wait();
  await page.locator('.action', { hasText: 'Add to 2 papers' }).click(); await wait(600);
  const tagged = await page.evaluate(() => TESS.store.all().filter((r) => r.tags.indexOf('Circadian rhythm') >= 0).length);
  ok(tagged === 2, 'added to both papers');
  ok(await page.locator('.reading .tool', { hasText: 'Circadian rhythm' }).count() === 0, 'no longer missing');
  await page.locator('.toast button, .toast-action').first().click(); await wait(600);
  const undone = await page.evaluate(() => TESS.store.all().filter((r) => r.tags.indexOf('Circadian rhythm') >= 0).length);
  ok(undone === 0, 'Undo takes it off again');
  ok(!app.errors || !app.errors.length, 'no errors: ' + (app.errors || []).join(' | '));
  await app.browser.close();
  console.log('reading-network: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });

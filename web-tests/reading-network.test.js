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
    // a second group that writes together, joined to the first by Strix
    for (let i = 0; i < 3; i++) S.insert({ type: 'article', title: 'Eagle flight ' + i, doi: '10.1/e' + i, journal: 'Brain', year: 2022, authors: ['Strix, Bubo', 'Aquila, Chrysa', 'Haliaeetus, Albi', 'Pandion, Hali'], tags: [], keywords: [] });
    S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A2', keywords: [] });
    S.addFollow({ kind: 'author', label: 'Bubo Strix', oa: 'filter=author.id:A3', keywords: [] });
    // an author you read who wrote with nobody here: an unconnected piece of their own
    S.insert({ type: 'article', title: 'Kiwi at dawn', doi: '10.1/k', journal: 'Brain', year: 2021, authors: ['Apteryx, Kiwi', 'Mantelli, Ana'], tags: [], keywords: [] });
    S.addFollow({ kind: 'author', label: 'Kiwi Apteryx', oa: 'filter=author.id:A9', keywords: [] });
    // an author you read who wrote alone: no network of their own
    S.insert({ type: 'article', title: 'Alone at night', doi: '10.1/z', journal: 'Brain', year: 2020, authors: ['Solitaria, Ninox'], tags: [], keywords: [] });
    S.addFollow({ kind: 'author', label: 'Ninox Solitaria', oa: 'filter=author.id:A10', keywords: [] });
  });
  await page.click('.view-folders .ribbon-menu'); await wait();
  ok(await page.locator('.action', { hasText: 'Reading network' }).count() === 1, 'in the three-stripe menu');
  await page.locator('.action', { hasText: 'Reading network' }).click(); await wait(800);
  const text = await page.textContent('.reading');
  ok(/You read 4 authors; 4 of them are in these papers/.test(text), 'the summary');
  const nodes = await page.$$eval('.rg-node', (n) => n.map((x) => x.getAttribute('class') + ':' + x.textContent));
  ok(nodes.some((n) => /is-read/.test(n) && /Alba/.test(n)) && nodes.some((n) => /is-read/.test(n) && /Strix/.test(n)) && nodes.some((n) => /is-new/.test(n) && /Aquila/.test(n)), 'the graph: whom you read and whom to read (' + nodes + ')');
  const first = await page.$$eval('.reading .tool-label', (n) => n.map((x) => x.textContent));
  ok(first[0] === 'Athene Noctua', 'the first author to read: wrote with both authors you read (' + first.slice(0, 3) + ')');
  const groups = await page.evaluate(() => { const g = TESS.reading.authors(TESS.store.all(), ['Tyto Alba', 'Bubo Strix']).graph; const c = {}; g.nodes.forEach((d) => { c[d.name] = d.cluster; }); return [g.clusters, c['Aquila, Chrysa'] === c['Pandion, Hali'], c['Aquila, Chrysa'] !== c['Alba, Tyto']]; });
  ok(groups[0] >= 2 && groups[1] && groups[2], 'the eagle writers form their own group (' + groups + ')');
  ok(first.indexOf('Circadian rhythm') >= 0 && first.indexOf('Melatonin') >= 0, 'keywords you may be missing');
  ok(first.indexOf('Sleep') >= 0, 'a paper mentions Sleep without having it');
  const steps = await page.$$eval('.rg-node', (n) => n.map((x) => (/rg-step(\d)/.exec(x.getAttribute('class')) || [])[1]));
  ok(steps.every((x) => x !== undefined), 'each author coloured by degree centrality (' + steps + ')');
  ok(await page.locator('.rg-node.is-read .rg-ring').count() === 2, 'a ring for each author you read (in this piece)');
  ok(await page.locator('.rg-swatch').count() === 5, 'the legend shows the five steps');
  const edges = await page.$$eval('.rg-link', (n) => n.map((x) => (/rg-e(\d)/.exec(x.getAttribute('class')) || [])[1] + ':' + x.textContent));
  ok(edges.length && edges.every((e) => /^\d:\d+ papers? together$/.test(e)) && edges.some((e) => e[0] === '4') && edges.some((e) => e[0] === '0'), 'links coloured by papers together (' + edges + ')');
  ok(await page.locator('.rg-eswatch').count() === 5, 'the legend shows papers together');
  const parts = await page.$$eval('.rg-part', (n) => n.map((x) => x.textContent + ':' + x.getAttribute('aria-selected')));
  ok(parts.length === 2 && parts[0] === '8 authors:true' && parts[1] === '2 authors:false', 'the networks, largest first, the largest shown (' + parts + ')');
  ok(/2 networks, largest first; 1 author linked to nobody left out/.test(await page.textContent('.rg-parts-note')), 'an author linked to nobody is no network');
  ok(/Deep scan this network \(8 authors\)/.test(await page.textContent('.rg-rescan')), 'a deep scan of the network shown');
  // no label over another
  const clash = await page.$$eval('.rg-node text', (n) => { const r = n.map((x) => x.getBoundingClientRect()); let c = 0; r.forEach((a, i) => r.forEach((b, j) => { if (j > i && Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) c++; })); return c; });
  ok(clash === 0, 'no label overlaps another (' + clash + ')');
  await page.screenshot({ path: '/tmp/reading.png', fullPage: false });
  // two fingers apart: zoomed in
  const before = await page.getAttribute('.reading-graph svg', 'viewBox');
  const sizesBefore = await page.$$eval('.rg-node', (n) => n.map((x) => Math.round(x.querySelector('.rg-dot').getBoundingClientRect().width) + '/' + Math.round(x.querySelector('text').getBoundingClientRect().height)));
  const cdp = await page.context().newCDPSession(page);
  const r = await page.$eval('.reading-graph', (e) => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  const pts = (d) => [{ x: r.x - d, y: r.y, id: 1 }, { x: r.x + d, y: r.y, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(20) });
  for (const d of [40, 60, 80]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(300);
  const after = await page.getAttribute('.reading-graph svg', 'viewBox');
  ok(Number(after.split(' ')[2]) < Number(before.split(' ')[2]) * 0.4, 'two fingers zoom in (' + before + ' -> ' + after + ')');
  const sizes = await page.$$eval('.rg-node', (n) => n.map((x) => Math.round(x.querySelector('.rg-dot').getBoundingClientRect().width) + '/' + Math.round(x.querySelector('text').getBoundingClientRect().height)));
  ok(JSON.stringify(sizes) === JSON.stringify(sizesBefore), 'zoomed: dots and labels keep their size (' + sizesBefore + ' -> ' + sizes + ')');
  ok(await page.isVisible('.rg-fit'), 'Fit shows once zoomed');
  await page.click('.rg-fit'); await wait(200);
  ok(await page.getAttribute('.reading-graph svg', 'viewBox') === before, 'Fit puts it back');
  // the other piece
  await page.click('.rg-part:nth-child(2)'); await wait(300);
  const other = await page.$$eval('.rg-node text', (n) => n.map((x) => x.textContent));
  ok(other.join() === 'Apteryx,Mantelli' || other.sort().join() === 'Apteryx,Mantelli', 'the second piece (' + other + ')');
  // a tap: full name and affiliation
  await page.locator('.rg-node', { hasText: 'Apteryx' }).click(); await wait(800);
  const card = await page.textContent('.sheet');
  ok(/Kiwi Apteryx/.test(card) && /You read them/.test(card) && /Open their page/.test(card), 'tapped: full name and more (' + card.slice(0, 120) + ')');
  await page.screenshot({ path: '/tmp/reading-card.png', fullPage: false });
  await page.keyboard.press('Escape'); await wait(300);
  await page.click('.rg-part:nth-child(1)'); await wait(300);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'day'));
  await page.screenshot({ path: '/tmp/reading-day.png', fullPage: false });
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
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

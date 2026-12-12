/*
 * Journal chips: a journal's name keeps its apostrophe; choosing it shows its papers in both libraries (in the Public
 * library also a paper brought by an author you read, not by the journal). Run: node web-tests/journal-filter.test.js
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
    S.insert({ type: 'article', title: 'Amyloid and tau', doi: '10.1/a', journal: "Alzheimer's & Dementia", year: 2025, authors: ['Soheili, S'], tags: ['Tau'] });
    S.insert({ type: 'article', title: 'Owl sight', doi: '10.1/b', journal: 'Brain', year: 2023, authors: ['Strix, B'], tags: ['Vision'] });
    // two authors you read, who also write together
    S.insert({ type: 'article', title: 'Barn owl hearing', doi: '10.1/c', journal: 'Brain', year: 2024, authors: ['Alba, Tyto', 'Strix, Bubo'], tags: ['Hearing'] });
    S.insert({ type: 'article', title: 'Tyto alone', doi: '10.1/d', journal: 'Brain', year: 2024, authors: ['Alba, Tyto'], tags: ['Hearing'] });
    S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A2', keywords: [] });
    S.addFollow({ kind: 'author', label: 'Bubo Strix', oa: 'filter=author.id:A3', keywords: [] });
    const work = (id, title, journal) => JSON.stringify({ id: 'https://openalex.org/' + id, doi: 'https://doi.org/10.1234/' + id, display_name: title, publication_year: 2026, publication_date: '2026-12-08', type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Athene Noctua' }, author_position: 'first' }], primary_location: { source: { display_name: journal } } });
    S.addFollow({ kind: 'author', label: 'Athene Noctua', oa: 'filter=author.id:A1', keywords: [] });
    // brought by the author you read, published in a journal you do not read
    window.Android.__feedRows = [{ follow: 1, key: 'doi:10.1234/w1', kind: 'openalex', date: '2026-12-08', raw: work('W1', 'Plasma p-tau217 in memory clinics', "Alzheimer's & Dementia") },
      { follow: 1, key: 'doi:10.1234/w2', kind: 'openalex', date: '2026-12-08', raw: work('W2', 'Owls and memory', 'Brain') }];
    // one paper brought by each of the three authors you read: by the follow's own id
    S.follows().forEach((f, i) => { window.Android.__feedRows.push({ follow: f.id, key: 'doi:10.1234/x' + i, kind: 'openalex', date: '2026-12-07', raw: work('X' + i, 'Paper of ' + f.label, 'Brain') }); });
    // Tyto Alba's paper brought by Athene Noctua too (both wrote it): with Alba and Strix chosen, no Noctua box
    const fs = S.follows(), alba = fs.findIndex((f) => /Alba/.test(f.label)), noctua = fs.find((f) => /Noctua/.test(f.label));
    window.Android.__feedRows.push({ follow: noctua.id, key: 'doi:10.1234/x' + alba, kind: 'openalex', date: '2026-12-07', raw: work('X' + alba, 'Paper of Tyto Alba', 'Brain') });
    window.Android.checkFeed(true);
  });
  await page.click('.tab[data-root=library]'); await wait(); await page.click('.tab[data-root=folders]'); await wait(800);
  const pageTo = (v, i) => page.evaluate(([v, i]) => { const p = document.querySelector(v + ' .kw-pages, ' + v + ' .feed-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = p.children[i].offsetLeft - p.children[0].offsetLeft; p.dispatchEvent(new Event('scroll')); }, [v, i]);
  await pageTo('.view-folders', 2); await wait(800);
  const pChips = await page.$$eval('.view-folders .kw-page3 .label-chip', (n) => n.map((x) => x.textContent));
  ok(pChips.indexOf("Alzheimer's Dement") >= 0, 'Personal library: the apostrophe kept (' + pChips + ')');
  await page.locator('.view-folders .kw-page3 .label-chip', { hasText: 'Alzheimer' }).evaluate((c) => c.click()); await wait(800);
  const pBody = await page.textContent('.view-folders .view-body');
  ok(/Soheili/.test(pBody) && !/Strix/.test(pBody) && !/Uncategorized/.test(pBody), 'chosen: its paper, in a box named by the journal: ' + pBody.slice(0, 80));
  // authors: choosing one, the boxes are that author alone, not the others you read who wrote these papers with them
  await page.locator('.view-folders .kw-page3 .label-chip', { hasText: 'Alzheimer' }).evaluate((c) => c.click()); await wait(500);
  await pageTo('.view-folders', 3); await wait(800);
  await page.locator('.view-folders .kw-page4 .label-chip', { hasText: 'Alba' }).first().evaluate((c) => c.click()); await wait(800);
  const boxes = await page.$$eval('.view-folders .view-body .shelf-box .shelf-name', (n) => n.map((x) => x.textContent));
  ok(boxes.length === 1 && /Alba/.test(boxes[0]), 'an author chosen: one box, theirs (' + boxes + ')');
  await page.click('.tab[data-root=feed]'); await wait(1500);
  await page.click('.tab[data-root=folders]'); await wait(400); await page.click('.tab[data-root=feed]'); await wait(800);   // seen once: out of the New box
  await pageTo('.view-feed', 2); await wait(800);
  const fChips = await page.$$eval('.view-feed .feed-pages > :nth-child(3) .label-chip', (n) => n.map((x) => x.textContent));
  ok(fChips.indexOf("Alzheimer's Dement") >= 0 && fChips.indexOf('Brain') >= 0, 'Public library: the journals the papers appeared in (' + fChips + ')');
  await page.locator('.view-feed .feed-pages > :nth-child(3) .label-chip', { hasText: 'Alzheimer' }).evaluate((c) => c.click()); await wait(800);
  const fBody = await page.textContent('.view-feed .view-body');
  ok(/Plasma p-tau217/.test(fBody) && !/Owls and memory/.test(fBody) && !/No papers/.test(fBody), 'chosen: its paper, though an author brought it');
  // boxes on, two authors chosen: only their two boxes (no box for the third author you read)
  await page.locator('.view-feed .feed-pages > :nth-child(3) .label-chip', { hasText: 'Alzheimer' }).evaluate((c) => c.click()); await wait(500);
  await page.click('.view-feed .feed-boxes'); await wait(600);
  await pageTo('.view-feed', 3); await wait(800);
  const aChips = await page.$$eval('.view-feed .feed-pages > :nth-child(4) .label-chip', (n) => n.map((x) => x.textContent));
  for (const who of ['Alba', 'Strix']) { await page.locator('.view-feed .feed-pages > :nth-child(4) .label-chip', { hasText: who }).first().evaluate((c) => c.click()); await wait(600); }
  const fBoxes = await page.$$eval('.view-feed .view-body .shelf-box .shelf-name', (n) => n.map((x) => x.textContent));
  ok(fBoxes.length === 2 && fBoxes.some((b) => /Alba/.test(b)) && fBoxes.some((b) => /Strix/.test(b)), 'Public library, two authors chosen: their two boxes only (' + fBoxes + ' of ' + aChips + ')');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('journal-filter: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * Several chips chosen on one page (keywords, Concepts): with boxes on, the boxes are the chips chosen, a paper with
 * two of them in both, and no Uncategorized; in both libraries. Run: node web-tests/chip-boxes.test.js
 */
'use strict';
const { openApp, dragFold } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page, wait = (ms) => page.waitForTimeout(ms || 400);
  await page.evaluate(() => {
    const S = TESS.store;
    S.setConcepts([{ name: 'Dementia', words: ['Tau', 'Amyloid'] }, { name: 'Eyes', words: ['Vision'] }, { name: 'Sleep', words: ['Melatonin'] }]);
    S.insert({ type: 'article', title: 'Tau alone', doi: '10.1/a', journal: 'Brain', year: 2025, authors: ['Alba, T'], tags: ['Tau'] });
    S.insert({ type: 'article', title: 'Vision alone', doi: '10.1/b', journal: 'Brain', year: 2024, authors: ['Strix, B'], tags: ['Vision'] });
    S.insert({ type: 'article', title: 'Tau and vision', doi: '10.1/c', journal: 'Brain', year: 2023, authors: ['Noctua, A'], tags: ['Tau', 'Vision'] });
    S.insert({ type: 'article', title: 'Amyloid and sleep', doi: '10.1/d', journal: 'Brain', year: 2022, authors: ['Otus, S'], tags: ['Amyloid', 'Melatonin'] });
    S.addFollow({ kind: 'author', label: 'Athene Noctua', oa: 'filter=author.id:A1', keywords: ['Tau', 'Vision', 'Amyloid', 'Melatonin'] });
    const work = (id, title) => JSON.stringify({ id: 'https://openalex.org/' + id, doi: 'https://doi.org/10.1234/' + id, display_name: title, publication_year: 2026, publication_date: '2026-12-08', type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Athene Noctua' }, author_position: 'first' }], primary_location: { source: { display_name: 'Brain' } } });
    const f = S.follows()[0].id;
    window.Android.__feedRows = [['W1', 'Tau in the cortex'], ['W2', 'Vision in owls'], ['W3', 'Tau and vision together'], ['W4', 'Amyloid and melatonin']]
      .map(([id, t]) => ({ follow: f, key: 'doi:10.1234/' + id, kind: 'openalex', date: '2026-12-08', raw: work(id, t) }));
    window.Android.checkFeed(true);
  });
  const pageTo = (v, i) => page.evaluate(([v, i]) => { const p = document.querySelector(v + ' .kw-pages, ' + v + ' .feed-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = p.children[i].offsetLeft - p.children[0].offsetLeft; p.dispatchEvent(new Event('scroll')); }, [v, i]);
  const names = (v) => page.$$eval(v + ' .view-body .shelf-box .shelf-name', (n) => n.map((x) => x.textContent));
  const counts = (v) => page.$$eval(v + ' .view-body .shelf-box .shelf-count', (n) => n.map((x) => x.textContent));
  // Personal library, boxes on
  await page.click('.tab[data-root=library]'); await wait(); await page.click('.tab[data-root=folders]'); await wait(800);
  if (!(await page.$('.view-folders .view-body .shelf-box'))) { await page.click('.view-folders .feed-boxes, .view-folders [aria-label*="boxes"]'); await wait(600); }
  await pageTo('.view-folders', 1); await wait(700);
  for (const k of ['Tau', 'Vision']) { await page.locator('.view-folders .kw-page2 .label-chip', { hasText: new RegExp('^' + k) }).first().evaluate((c) => c.click()); await wait(500); }
  let b = await names('.view-folders');
  ok(JSON.stringify(b) === '["Tau","Vision"]' && JSON.stringify(await counts('.view-folders')) === '["2","2"]', 'Personal, keywords Tau and Vision: their two boxes, the paper with both in each (' + b + ')');
  for (const k of ['Tau', 'Vision']) { await page.locator('.view-folders .kw-page2 .label-chip', { hasText: new RegExp('^' + k) }).first().evaluate((c) => c.click()); await wait(400); }
  await pageTo('.view-folders', 0); await wait(700);
  for (const k of ['Dementia', 'Eyes']) { await page.locator('.view-folders .kw-page1 .label-chip', { hasText: new RegExp('^' + k) }).first().evaluate((c) => c.click()); await wait(500); }
  b = await names('.view-folders');
  ok(JSON.stringify(b) === '["Dementia","Eyes"]', 'Personal, Concepts Dementia and Eyes: their two boxes, no Uncategorized (' + b + ')');
  // Public library, boxes on
  await page.click('.tab[data-root=feed]'); await wait(1500);
  // seen once (leaving marks this update's new papers seen): no longer grouped in the New box
  await page.click('.tab[data-root=folders]'); await wait(400); await page.click('.tab[data-root=feed]'); await wait(800);
  if (!(await page.$('.view-feed .view-body .shelf-box'))) { await page.click('.view-feed .feed-boxes'); await wait(600); }
  await pageTo('.view-feed', 1); await wait(700);
  for (const k of ['Tau', 'Vision']) { await page.locator('.view-feed .feed-pages > :nth-child(2) .label-chip', { hasText: new RegExp('^' + k) }).first().evaluate((c) => c.click()); await wait(500); }
  b = await names('.view-feed');
  ok(JSON.stringify(b.slice().sort()) === '["Tau","Vision"]' && !b.includes('Uncategorized'), 'Public, keywords Tau and Vision: their two boxes (' + b + ')');
  for (const k of ['Tau', 'Vision']) { await page.locator('.view-feed .feed-pages > :nth-child(2) .label-chip', { hasText: new RegExp('^' + k) }).first().evaluate((c) => c.click()); await wait(400); }
  await pageTo('.view-feed', 0); await wait(700);
  for (const k of ['Dementia', 'Eyes']) { await page.locator('.view-feed .feed-pages > :nth-child(1) .label-chip', { hasText: new RegExp('^' + k) }).first().evaluate((c) => c.click()); await wait(500); }
  b = await names('.view-feed');
  ok(JSON.stringify(b) === '["Dementia","Eyes"]', 'Public, Concepts Dementia and Eyes: their two boxes, no Uncategorized (' + b + ')');
  // the separator is a topic slider: tapping Journals there shows the journals, chips and boxes
  ok(await page.evaluate(() => { const f = document.querySelector('.view-feed .fold-handle'); return f.classList.contains('is-open') || (getComputedStyle(f.querySelector('.lib-span')).display === 'none' && f.querySelectorAll('.fold-btn').length === 1); }), 'folded: no topic names, one arrow');
  if (!(await page.$('.view-feed .fold-handle.is-open'))) { await dragFold(page, '.view-feed', 1); await wait(600); }
  const tk = await page.locator('.view-feed .fold-handle .lib-span-tick', { hasText: 'Journals' }).boundingBox();
  await page.mouse.click(tk.x + tk.width / 2, tk.y + tk.height / 2); await wait(900);
  ok(await page.textContent('.view-feed .fold-handle .lib-span-knob') === 'Journals' && (await names('.view-feed')).join() === 'Brain', 'the topic slider: Journals, and the boxes by journal');
  // topics are chosen with the slider, not swiped: a finger swipe on the chips leaves the page as it is; a tap on a
  // topic shows its page at once, its chips coming in from a little above, the chips not drawn again (no flash)
  const cdp = await page.context().newCDPSession(page);
  async function flick(v, dx) {
    const b = await page.locator(v + ' .kw-pages').boundingBox(), x = b.x + b.width / 2, y = b.y + Math.min(20, b.height / 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 5, y }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const at = (v) => page.textContent(v + ' .fold-handle .lib-span-knob');
  async function tapTopic(v, name) {
    const t = await page.locator(v + ' .fold-handle .lib-span-tick', { hasText: name }).boundingBox();
    await page.mouse.click(t.x + t.width / 2, t.y + t.height / 2);
  }
  for (const v of ['.view-folders', '.view-feed']) {
    await page.click(v === '.view-feed' ? '.tab[data-root=feed]' : '.tab[data-root=folders]'); await wait(900);
    if (!(await page.$(v + ' .fold-handle.is-open'))) { await dragFold(page, v, 1); await wait(600); }
    ok(await page.$$eval(v + ' .fold-handle .fold-btn', (n) => n.length) === 1, v + ': one arrow, under the slider');
    await tapTopic(v, 'Concepts'); await wait(600);
    const before = await at(v);
    await flick(v, -120); await wait(600);
    ok(await at(v) === before, v + ': a swipe on the chips: no page change (' + await at(v) + ')');
    const chip = await page.$(v + ' .kw-pages .label-chip');
    await tapTopic(v, 'Keywords'); await wait(40);
    ok(await page.$(v + ' .kw-page.is-entering'), v + ': the new chips come in (an animation)');
    await wait(700);
    ok(await at(v) === 'Keywords' && await chip.evaluate((c) => c.isConnected), v + ': tapped Keywords: its page, the chips not drawn again');
  }
  // your own reading logic (Search logic): each author with the quill, each journal with the open book
  await page.evaluate(() => { TESS.store.addFollow({ kind: 'journal', label: 'Brain', oa: 'filter=primary_location.source.id:S1', keywords: [] }); });
  await page.click('.tab[data-root=library]'); await wait(500);
  await page.click('.search-tabs [data-sub=authors]'); await wait(600);   // tab 3 opens on Keywords
  ok(await page.$$eval('.view:not(.is-hidden) .logic-name', (n) => n.length > 0 && n.every((x) => x.querySelector('.logic-kind svg'))), 'Reading authors: the quill before each');
  await page.click('.search-tabs [data-sub=journals]'); await wait(600);
  ok(await page.$$eval('.view:not(.is-hidden) .logic-name', (n) => n.length > 0 && n.every((x) => x.querySelector('.logic-kind svg'))), 'Reading journals: the book before each');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('chip-boxes: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * Several chips chosen on one page (keywords, Concepts): with boxes on, the boxes are the chips chosen, a paper with
 * two of them in both, and no Uncategorized; in both libraries. Run: node web-tests/chip-boxes.test.js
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
  const pageTo = (v, i) => page.evaluate(([v, i]) => { const p = document.querySelector(v + ' .kw-pages, ' + v + ' .feed-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = p.children[i].offsetLeft; p.dispatchEvent(new Event('scroll')); }, [v, i]);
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
  ok(await page.evaluate(() => { const f = document.querySelector('.view-feed .fold-handle'); return f.classList.contains('is-open') || (getComputedStyle(f.querySelector('.lib-span')).display === 'none' && getComputedStyle(f.querySelector('.fold-btn.is-left')).display === 'none'); }), 'folded: no topic names, one arrow');
  if (!(await page.$('.view-feed .fold-handle.is-open'))) { await page.click('.view-feed .fold-handle .fold-btn:not(.is-left)'); await wait(600); }
  const tk = await page.locator('.view-feed .fold-handle .lib-span-tick', { hasText: 'Journals' }).boundingBox();
  await page.mouse.click(tk.x + tk.width / 2, tk.y + tk.height / 2); await wait(900);
  ok(await page.textContent('.view-feed .fold-handle .lib-span-knob') === 'Journals' && (await names('.view-feed')).join() === 'Brain', 'the topic slider: Journals, and the boxes by journal');
  // a swipe between topic pages: smooth (the strip's height changes only as pages are crossed, not every frame), and
  // when it settles the chips are the same ones (not drawn again: no flash), the boxes following the page
  for (const v of ['.view-feed', '.view-folders']) {
    if (v === '.view-folders') { await page.click('.tab[data-root=folders]'); await wait(800); }
    const r = await page.evaluate((v) => new Promise((done) => {
      const pg = document.querySelector(v + ' .kw-pages'), chip = pg.querySelector('.label-chip'), hs = new Set();
      const t0 = performance.now();
      (function frame() { hs.add(pg.style.height); if (performance.now() - t0 < 1200) requestAnimationFrame(frame); else done({ heights: hs.size, same: chip.isConnected, at: Math.round(pg.scrollLeft / pg.clientWidth) }); })();
      pg.scrollTo({ left: pg.children[1].offsetLeft - pg.children[0].offsetLeft, behavior: 'smooth' });
    }), v);
    ok(r.heights <= 3 && r.same && r.at === 1, v + ': swiped smoothly to Keywords, the chips kept (' + JSON.stringify(r) + ')');
    ok(await page.textContent(v + ' .fold-handle .lib-span-knob') === 'Keywords', v + ': the topic slider follows');
  }
  // a short finger swipe (30px) on the topic chips turns the page, and quick swipes one after another all count
  // (the papers below are drawn a few boxes at a time, so they never hold the next swipe up)
  const cdp = await page.context().newCDPSession(page);
  async function flick(v, dx) {
    const b = await page.locator(v + ' .kw-pages').boundingBox(), x = b.x + b.width / 2, y = b.y + Math.min(20, b.height / 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 5; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 5, y }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const at = (v) => page.textContent(v + ' .fold-handle .lib-span-knob');
  for (const v of ['.view-folders', '.view-feed']) {
    await page.click(v === '.view-feed' ? '.tab[data-root=feed]' : '.tab[data-root=folders]'); await wait(900);
    if (!(await page.$(v + ' .fold-handle.is-open'))) { await page.click(v + ' .fold-handle .fold-btn:not(.is-left)'); await wait(600); }
    await page.evaluate((v) => { const p = document.querySelector(v + ' .kw-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = 0; p.style.scrollBehavior = ''; }, v); await wait(800);
    await flick(v, -30); await wait(700);
    ok(await at(v) === 'Keywords', v + ': a 30px swipe turns to Keywords (' + await at(v) + ')');
    await flick(v, -30); await wait(250); await flick(v, -30); await wait(900);
    ok(await at(v) === 'Authors', v + ': two quick swipes, two pages: Authors (' + await at(v) + ')');
    await flick(v, 30); await wait(900);
    ok(await at(v) === 'Journals', v + ': and back: Journals');
    await flick(v, 260); await wait(900);
    ok(await at(v) === 'Keywords', v + ': a long swipe: still one page (' + await at(v) + ')');
    await flick(v, 12); await wait(700);
    ok(await at(v) === 'Keywords', v + ': a tiny one: none');
  }
  // the slide between topic pages is quick: about 110ms (the browser's own smooth scroll takes about three times that)
  const took = await page.evaluate(() => new Promise((done) => {
    const p = document.querySelector('.view-feed .kw-pages'), at = Math.round(p.scrollLeft / p.clientWidth), i = at >= 2 ? at - 1 : at + 1;
    const to = p.children[i].offsetLeft - p.children[0].offsetLeft, t0 = performance.now();
    p.slideTo(i);
    (function f() { if (Math.abs(p.scrollLeft - to) < 1) done(Math.round(performance.now() - t0)); else if (performance.now() - t0 > 2000) done(-1); else requestAnimationFrame(f); })();
  }));
  ok(took > 0 && took < 200, 'the slide to the next topics takes ' + took + 'ms');
  // your own reading logic (Search logic): each author with the quill, each journal with the open book
  await page.evaluate(() => { TESS.store.addFollow({ kind: 'journal', label: 'Brain', oa: 'filter=primary_location.source.id:S1', keywords: [] }); });
  await page.click('.tab[data-root=library]'); await wait(800);
  ok(await page.$$eval('.view:not(.is-hidden) .logic-name', (n) => n.length > 0 && n.every((x) => x.querySelector('.logic-kind svg'))), 'Reading authors: the quill before each');
  await page.click('.search-tabs [data-sub=journals]'); await wait(600);
  ok(await page.$$eval('.view:not(.is-hidden) .logic-name', (n) => n.length > 0 && n.every((x) => x.querySelector('.logic-kind svg'))), 'Reading journals: the book before each');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('chip-boxes: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * The chip windows at the top of the Personal library: up and down only (no sideways give), the cross held in place
 * while the chips scroll, chips side by side so close that two switched on just touch, the same size on and off, and
 * the label no bolder when on. Run: node web-tests/chip-windows.test.js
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
    for (let i = 0; i < 30; i++) S.insert({ type: 'article', title: 'Paper ' + i, doi: '10.1/' + i, journal: 'Brain', year: 2025, authors: ['Alba, Tyto'], tags: ['Sleep ' + (i % 13)] });
    S.setConcepts(Array.from({ length: 24 }, (_, i) => ({ name: 'Concept number ' + i, words: ['Sleep ' + (i % 13)] })));
  });
  await page.click('.tab[data-root=library]'); await wait(); await page.click('.tab[data-root=folders]'); await wait(900);
  const sel = '.view-folders .kw-page1 .label-chip:not(.label-clear)';
  const box = () => page.$$eval(sel, (n) => n.slice(0, 2).map((x) => { const r = x.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: getComputedStyle(x).fontWeight }; }));
  const off = await box();
  await page.locator(sel).nth(0).click(); await wait(); await page.locator(sel).nth(1).click(); await wait();
  const on = await box();
  ok(Math.abs(on[0].r - on[1].l) < 0.6, 'two chips switched on just touch (' + on[0].r + ', ' + on[1].l + ')');
  ok(JSON.stringify(off.map((x) => [x.l, x.r, x.t, x.b])) === JSON.stringify(on.map((x) => [x.l, x.r, x.t, x.b])), 'a chip keeps its size and place when switched on');
  ok(on[0].w === off[0].w, 'the label no bolder when on (' + off[0].w + ' -> ' + on[0].w + ')');
  const page1 = '.view-folders .kw-page1';
  ok(await page.$eval(page1, (p) => getComputedStyle(p).touchAction) === 'pan-y', 'the window moves up and down only');
  const side = await page.$eval(page1, (p) => { p.scrollLeft = 20; p.dispatchEvent(new Event('scroll')); return p.scrollLeft; });
  ok(side === 0, 'never sideways (' + side + ')');
  const cross = await page.$eval(page1, async (p) => { const h = p.querySelector('.kw-head'), a = h.getBoundingClientRect().top; p.scrollTop = 40; await new Promise((r) => setTimeout(r, 100)); return [p.scrollTop, a, h.getBoundingClientRect().top]; });
  ok(cross[0] > 0 && Math.abs(cross[1] - cross[2]) < 0.6, 'the cross stays put while the chips scroll (' + cross + ')');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('chip-windows: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

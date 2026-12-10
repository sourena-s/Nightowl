/*
 * The topic pages of both libraries (Concepts, Keywords, Journals, Authors): the page dots sit above the chips, and the
 * strip of pages is as high as the page shown (going between two pages' heights while swiped), so a page with few
 * chips leaves no empty band above the papers.
 * Run: node web-tests/library-pages.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    const kws = ['Microglia', 'Tau', 'Owls', 'Vision', 'Alzheimer disease', 'Neuroimaging', 'MRI', 'Genetics', 'GWAS', 'Inflammation', 'Sleep', 'Glymphatic system', 'Astrocytes', 'Synapses', 'Amyloid', 'PET', 'Cortex', 'Hippocampus', 'Ageing', 'Retina'];
    for (let i = 0; i < 20; i++) S.insert({ type: 'article', title: 'Paper ' + i, doi: '10.7777/q' + i, journal: 'Brain', year: 2024, authors: ['Noctua, A'], tags: [kws[i], kws[(i + 7) % 20]] });
    S.setConcepts([{ name: 'Glia', words: ['Microglia'] }]);
  });
  await page.click('.tab[data-root=library]'); await wait(300); await page.click('.tab[data-root=folders]'); await wait(900);

  // ---- Private library: the dots come before the chips
  const order = await page.evaluate(() => {
    const inner = document.querySelector('.view-folders .labels-inner');
    const kids = [...inner.children];
    return { pager: kids.findIndex((k) => k.classList.contains('lib-pager')), chips: kids.findIndex((k) => k.querySelector('.kw-pages')) };
  });
  ok(order.pager >= 0 && order.pager < order.chips, 'Private library: the page dots are above the chips');
  const box = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }, sel);
  ok((await box('.view-folders .lib-pager')).bottom <= (await box('.view-folders .kw-page .label-chip')).top + 1, 'and drawn above them (on the row of the topic\u2019s name)');

  // ---- the strip as high as the page shown
  const sizes = () => page.evaluate(() => { const p = document.querySelector('.view-folders .kw-pages'); return { strip: p.offsetHeight, pages: [...p.children].map((k) => k.offsetHeight) }; });
  let s = await sizes();
  ok(s.pages[1] > s.pages[0] + 40, 'Keywords holds more chips than Concepts: ' + JSON.stringify(s.pages));
  ok(Math.abs(s.strip - s.pages[0]) <= 1, 'on Concepts the strip is as high as Concepts, not as the tallest page: ' + s.strip);
  await page.evaluate(() => { const p = document.querySelector('.view-folders .kw-pages'); p.style.scrollSnapType = 'none'; p.scrollLeft = (p.children[1].offsetLeft - p.children[0].offsetLeft) / 2; });
  await wait(150);
  s = await sizes();
  ok(s.strip > s.pages[0] + 5 && s.strip < s.pages[1] - 5, 'half-way to Keywords, between the two heights: ' + s.strip);
  await page.evaluate(() => { const p = document.querySelector('.view-folders .kw-pages'); p.style.scrollSnapType = ''; p.scrollLeft = p.children[1].offsetLeft - p.children[0].offsetLeft; });
  await wait(700);
  s = await sizes();
  ok(Math.abs(s.strip - s.pages[1]) <= 1, 'on Keywords, as high as Keywords: ' + s.strip);
  ok(/Ageing/.test(await page.textContent('.view-folders .kw-page2')), 'its chips are there');

  // ---- a new Concept makes the Concepts page taller: the strip follows when it is shown
  await page.evaluate(() => { const p = document.querySelector('.view-folders .kw-pages'); p.scrollLeft = 0; });
  await wait(600);
  const before = (await sizes()).strip;
  await page.evaluate(() => { TESS.store.setConcepts(TESS.store.concepts().concat([{ name: 'Imaging', words: ['MRI', 'PET'] }, { name: 'Disease', words: ['Tau', 'Amyloid'] }, { name: 'Clearance', words: ['Sleep'] }, { name: 'Ageing brain', words: ['Ageing'] }, { name: 'Eyes', words: ['Retina', 'Vision'] }])); TESS.views.refresh && TESS.views.refresh(); });
  await page.click('.tab[data-root=feed]'); await wait(400); await page.click('.tab[data-root=folders]'); await wait(800);
  s = await sizes();
  ok(Math.abs(s.strip - s.pages[0]) <= 1 && s.pages[0] >= before, 'Concepts drawn again: the strip still fits it (' + before + ' -> ' + s.strip + ')');

  // ---- Public library: the dots above its chips too
  await page.evaluate(() => { TESS.store.addFollow(TESS.online.authorFollow({ id: 'A1', name: 'Athene Noctua' }, [])); });
  await page.click('.tab[data-root=feed]'); await wait(900);
  const feed = await page.evaluate(() => {
    const cloud = document.querySelector('.view-feed .lib-pager');
    if (!cloud) return null;
    const kids = [...cloud.parentNode.children];
    return { pager: kids.indexOf(cloud), chips: kids.findIndex((k) => k.querySelector && k.querySelector('.kw-pages')) };
  });
  ok(feed && feed.pager >= 0 && feed.pager < feed.chips, 'Public library: the page dots are above the chips');

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('library-pages: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

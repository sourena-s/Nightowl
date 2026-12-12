/*
 * The keyword groups of the reading logic: (all) for keywords and (all) for Concepts add each one as a group of its
 * own (any one lets a paper through: a union), and take them away again. Run: node web-tests/logic-all.test.js
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'A', authors: ['Noctua, A'], year: 2024, tags: ['Sleep', 'Microglia'] });
    S.setConcepts([{ name: 'Glia', words: ['Microglia', 'Astrocytes'] }, { name: 'Rest', words: ['Sleep'] }]);
  });
  // the groups for all journals: the same editor as for one author or journal
  await page.evaluate(() => TESS.views.editJournalGroups());
  await page.waitForSelector('.sheet .kw-editor', { timeout: 5000 });
  const allBtns = page.locator('.sheet .kw-all');
  ok(await allBtns.count() === 2 && await allBtns.nth(0).textContent() === 'All', 'an All for keywords and one for Concepts');
  const groups = () => page.$$eval('.sheet .kw-group-row', (n) => n.map((x) => x.textContent.replace(/[{}]/g, '').trim()));
  await allBtns.nth(0).click(); await page.waitForTimeout(150);
  let g = await groups();
  ok(g.length === 2 && g.some((x) => /Sleep/.test(x)) && g.some((x) => /Microglia/.test(x)), 'keywords (all): each its own group: ' + g);
  ok(await page.$$eval('.sheet .kw-or', (n) => n.length) === 1, 'joined as a union');
  await allBtns.nth(1).click(); await page.waitForTimeout(150);
  g = await groups();
  ok(g.length === 4 && g.some((x) => /Glia/.test(x)) && g.some((x) => /Rest/.test(x)), 'Concepts (all) added too: ' + g);
  ok(await allBtns.nth(1).textContent() === 'None', 'on: the word becomes None');
  await allBtns.nth(0).click(); await page.waitForTimeout(150);
  g = await groups();
  ok(g.length === 2 && !g.some((x) => /^Sleep$/.test(x)), 'keywords (all) again: those groups go, the Concepts stay: ' + g);
  await page.locator('.sheet .btn-primary', { hasText: 'Save' }).click(); await page.waitForTimeout(300);
  const saved = await page.evaluate(() => TESS.store.journalGroups().groups);
  ok(JSON.stringify(saved) === JSON.stringify(['@Glia', '@Rest']), 'saved as Concept groups: ' + JSON.stringify(saved));
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('logic-all: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

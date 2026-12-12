/*
 * Aliases: merging keywords asks which is the main one and keeps the others as its aliases; papers, chips and logic
 * show the main name; an alias is looked for in titles and abstracts (one in capitals as a whole word). In Organise a
 * keyword shows +n for its aliases, opened in a row to add or forget one.
 * Run: node web-tests/aliases.test.js   (needs Playwright)
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model;
    S.importRefs([
      M.normalizeRef({ type: 'article', title: 'Plaques one', doi: '10.4444/p1', tags: ['Alzheimer\u2019s disease', 'Tau'] }),
      M.normalizeRef({ type: 'article', title: 'Plaques two', doi: '10.4444/p2', tags: ['Alzheimer\u2019s disease'] }),
      M.normalizeRef({ type: 'article', title: 'Plaques three', doi: '10.4444/p3', tags: ['AD'] }),
      M.normalizeRef({ type: 'article', title: 'Plaques four', doi: '10.4444/p4', tags: ['Alzheimer'] })]);
    S.setConcepts([{ name: 'Dementia', words: ['AD'] }]);
  });
  await page.click('.tab[data-root=library]'); await wait(300);
  await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await wait(400);
  const kw = (t) => page.locator('.view-library .org-cloud > .label-chip', { hasText: new RegExp('^' + t + '$') });
  // three chosen, then Merge: which is the main keyword?
  await kw('AD').dispatchEvent('contextmenu'); await wait(150);
  await kw('Alzheimer').click(); await wait(150);
  await kw('Alzheimer\u2019s disease').click(); await wait(150);
  await page.click('.org-sel-tool.is-merge'); await wait(250);
  const opts = await page.$$eval('.overlay-dialog .org-main-row', (n) => n.map((r) => r.textContent));
  ok(opts.length === 3 && /Alzheimer\u2019s disease/.test(opts[0]) && /2 papers/.test(opts[0]), 'asked which is the main keyword, the most used first: ' + opts.join(' | '));
  ok(/aliases/.test(await page.textContent('.overlay-dialog')), 'and told the others become aliases');
  await page.click('.overlay-dialog .btn-primary'); await wait(250);
  await page.click('.view-library .org-inline-apply button'); await wait(300);
  await page.click('.overlay-dialog .dialog-buttons .btn-primary'); await wait(700);
  let st = await page.evaluate(() => ({ tags: TESS.store.tagCounts().map((t) => t.tag + ':' + t.count), al: TESS.store.aliasesOf('Alzheimer\u2019s disease'), cs: TESS.store.concepts()[0].words }));
  ok(st.tags.join('|') === 'Alzheimer\u2019s disease:4|Tau:1', 'every paper carries the main name: ' + st.tags.join(', '));
  ok(st.al.sort().join('|') === 'AD|Alzheimer', 'the others kept as its aliases: ' + st.al);
  ok(st.cs.join('|') === 'Alzheimer\u2019s disease', 'the Concept has the main name: ' + st.cs);
  // +2 beside it; tapped: the aliases in a row, to forget one or add one
  ok(/^\+2$/.test((await page.textContent('.view-library .org-alias-count')) || ''), '+2 beside the keyword');
  await page.click('.view-library .org-alias-count'); await wait(200);
  ok(/AD/.test(await page.textContent('.org-alias-row')) && /Alzheimer/.test(await page.textContent('.org-alias-row')), 'its aliases in a row under it');
  await page.locator('.org-alias-row .org-alias', { hasText: 'Alzheimer' }).locator('.org-alias-x').click(); await wait(200);
  ok(await page.evaluate(() => TESS.store.aliasesOf('Alzheimer\u2019s disease').join('|')) === 'AD', 'one forgotten');
  await page.click('.org-alias-row .org-alias-add'); await wait(150);
  await page.fill('.org-alias-row .org-chip-edit', 'Senile dementia'); await page.keyboard.press('Enter'); await wait(250);
  ok(await page.evaluate(() => TESS.store.aliasesOf('Alzheimer\u2019s disease').join('|')) === 'AD|Senile dementia', 'one added');
  // the reading logic finds a paper by an alias, and says the main name
  const words = await page.evaluate(() => {
    const L = TESS.logic, C = TESS.store.concepts();
    const r = L.compile(['Alzheimer\u2019s disease', '@Dementia, Tau'], C);
    return [r.words('Cortical changes in AD patients'), r.matches('Ad hoc samples'), r.words('Tau in senile dementia brains')];
  });
  ok(words[0].join('|') === 'Alzheimer\u2019s disease', 'an alias in a title: the main name shown: ' + words[0]);
  ok(words[1] === false, 'an alias in capitals: not inside other words or in other capitals');
  ok(words[2].indexOf('@Dementia') >= 0 && words[2].indexOf('Tau') >= 0, 'a Concept has its keywords\u2019 aliases: ' + words[2]);
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('aliases: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

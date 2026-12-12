/*
 * The keywords file: Export (Search logic, Keywords) saves keywords, aliases and Concepts as plain lines; a file
 * brought back (picked, or shared to Tesseract) opens the Keywords subtab with its changes as chips to tick: new
 * keywords, aliases and Concepts on; removals off until ticked.
 * Run: node web-tests/keywords-file.test.js   (needs Playwright)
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
      M.normalizeRef({ type: 'article', title: 'Plaques two', doi: '10.4444/p2', tags: ['Alzheimer', 'Sleep'] })]);
    S.addAliases('Alzheimer\u2019s disease', ['Alzheimer']);
    S.setConcepts([{ name: 'Dementia', words: ['Alzheimer\u2019s disease'] }]);
  });
  await page.click('.tab[data-root=library]'); await wait(300);
  await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await wait(400);
  await page.click('.view-library .org-tool.is-export'); await wait(300);
  await page.locator('.sheet .action', { hasText: 'Keywords only' }).click(); await wait(300);
  const saved = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveText').pop());
  ok(saved && /^tesseract-keywords-\d{4}-\d\d-\d\d\.txt$/.test(saved[1]) && saved[2] === 'text/plain', 'Export saves a text file: ' + (saved && saved[1]));
  const text = saved ? saved[3] : '';
  ok(/^# Tesseract keywords file/.test(text), 'a note line first');
  ok(text.indexOf('+Alzheimer\u2019s disease (Alzheimer)\n') >= 0 && text.indexOf('+Tau\n') >= 0 && text.indexOf('@Dementia {Alzheimer\u2019s disease}') >= 0, 'keywords, aliases and Concepts as lines');

  // an AI's edit: an alias added, a new keyword, a Concept changed and a new one; Sleep left out; no note line
  const edited = '+Alzheimer\u2019s disease (Alzheimer, AD)\n+Tau (Tau protein, Sleep)\n+Synuclein\n@Dementia {Alzheimer\u2019s disease, Synuclein}\n@Proteins {Tau, Synuclein}\n';
  await page.click('.tab[data-root=folders]'); await wait(300);
  await page.evaluate((t) => window.Android.__push({ type: 'text', name: 'tesseract-keywords.txt', subject: '', text: t }), edited);
  await wait(900);
  ok(await page.isVisible('.view-library .org-form'), 'brought in: the Keywords subtab opens');
  const chips = await page.$$eval('.view-library .org-ai-chips .org-change', (n) => n.map((w) => (w.querySelector('input').checked ? '[x] ' : '[ ] ') + w.textContent));
  const has = (re) => chips.some((c) => re.test(c));
  ok(has(/^\[x\] Alzheimer\u2019s disease \+AD/), 'an alias added, ticked: ' + chips.join(' | '));
  ok(has(/^\[x\] Tau \+Tau protein/), 'an alias for another keyword');
  ok(has(/^\[x\] Synuclein/), 'a new keyword');
  ok(has(/^\[x\] Proteins/) && has(/^\[x\] Dementia/), 'a new Concept and a changed one');
  ok(await page.$$eval('.view-library .org-ai-chips .org-change', (n) => n.some((w) => /Sleep \+ Tau \u2192 Tau/.test(w.textContent) && w.querySelector('.org-chip svg'))), 'a keyword of yours made an alias: a merge chip, with its icon, as from the AI');
  ok(await page.$$eval('.view-library .org-group-head b', (n) => n.some((b) => b.textContent === 'Merge keywords')), 'in the Merge keywords group');
  await page.click('.view-library .org-inline-apply button'); await wait(300);
  await page.click('.overlay-dialog .dialog-buttons .btn-primary'); await wait(800);
  const st = await page.evaluate(() => ({ al: TESS.store.aliasesOf('Alzheimer\u2019s disease'), tau: TESS.store.aliasesOf('Tau'), tags: TESS.store.tagCounts().map((t) => t.tag), cs: TESS.store.concepts().map((c) => c.name + ':' + c.words.join('+')).sort() }));
  ok(st.al.join('|') === 'Alzheimer|AD' && st.tau.sort().join('|') === 'Sleep|Tau protein', 'aliases applied: ' + st.al + ' / ' + st.tau);
  ok(st.tags.indexOf('Synuclein') >= 0 && st.tags.indexOf('Sleep') < 0, 'the new keyword added; Sleep merged into Tau: ' + st.tags);
  ok(st.cs.join('|') === 'Dementia:Alzheimer\u2019s disease+Synuclein|Proteins:Tau+Synuclein', 'Concepts applied: ' + st.cs);
  // with the papers: DOI, title, abstract and keywords; brought back with each paper's keywords
  await page.click('.tab[data-root=library]'); await wait(300);
  await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await wait(400);
  await page.click('.view-library .org-tool.is-export'); await wait(300);
  await page.locator('.sheet .action', { hasText: 'With the papers' }).click(); await wait(300);
  const full = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveText').pop()[3]);
  ok(full.indexOf('!10.4444/p1 \u00f7 Plaques one \u00f7  \u00f7 {Alzheimer\u2019s disease, Tau}') >= 0, 'a paper as a ! line');
  const answer = full.split('\n').filter((l) => l.charAt(0) !== '!').join('\n') + '\n!10.4444/p1 \u00f7 {Alzheimer\u2019s disease, AD, Synuclein}\n!10.4444/p2 \u00f7 {Tau, @Proteins}\n';
  await page.click('.tab[data-root=folders]'); await wait(300);
  await page.evaluate((t) => window.Android.__push({ type: 'text', name: 'answer.txt', subject: '', text: t }), answer);
  await wait(900);
  const chips2 = await page.$$eval('.view-library .org-ai-chips .org-change', (n) => n.map((w) => (w.querySelector('input').checked ? '[x] ' : '[ ] ') + w.textContent));
  ok(chips2.some((c) => /^\[x\] Synuclein \u00b7 1 paper: .Plaques one/.test(c)), 'a keyword for a paper, ticked: ' + chips2.join(' | '));
  ok(chips2.some((c) => /^\[ \] Tau \u00b7 1 paper: .Plaques one/.test(c)), 'a keyword the file leaves off a paper: offered, not ticked');
  ok(!chips2.some((c) => /^\[.\] AD \u00b7/.test(c)), 'an alias given to a paper counts as its main keyword');
  // in red: start from the file alone; asked first, then every removal ticked; tapped again, they are unticked
  ok(/Remove everything not in the file/.test(await page.textContent('.view-library .org-replace')), 'a red button to start from the file alone');
  await page.click('.view-library .org-replace'); await wait(200);
  ok(/Start from the file/.test(await page.textContent('.overlay-dialog')), 'asked first');
  await page.locator('.overlay-dialog .dialog-buttons button', { hasText: 'Use only the file' }).click(); await wait(200);
  const offTicked = await page.$$eval('.view-library .org-ai-chips .org-change', (n) => n.filter((w) => /Not in|not among/i.test(w.textContent) || /^Tau \u00b7 1 paper/.test(w.textContent)).map((w) => w.querySelector('input').checked));
  ok(await page.locator('.view-library .org-ai-chips .org-change', { hasText: /^Tau \u00b7 1 paper/ }).locator('input').isChecked(), 'every removal ticked');
  ok(/Keep what is not in the file/.test(await page.textContent('.view-library .org-replace')), 'and the button says how to go back');
  await page.click('.view-library .org-replace'); await wait(200);
  ok(!(await page.locator('.view-library .org-ai-chips .org-change', { hasText: /^Tau \u00b7 1 paper/ }).locator('input').isChecked()), 'tapped again: unticked');
  // the app's own suggestion (the two keywords are on the same papers: merge them) is not wanted here
  const own = page.locator('.view-library .org-ai-chips .org-change', { hasText: /\+ Tau \u2192/ });
  if (await own.count()) await own.first().locator('input').uncheck();
  await page.click('.view-library .org-inline-apply button'); await wait(300);
  await page.click('.overlay-dialog .dialog-buttons .btn-primary'); await wait(800);
  const p = await page.evaluate(() => TESS.store.all({}).map((r) => r.title + ':' + r.tags.join('+')).sort());
  ok(p[0] === 'Plaques one:Alzheimer\u2019s disease+Tau+Synuclein', 'paper one got Synuclein (Tau kept, its removal not ticked): ' + p[0]);
  ok(p[1] === 'Plaques two:Alzheimer\u2019s disease+Tau', 'paper two unchanged: Tau meets @Proteins, and the removal of the other is not ticked: ' + p[1]);
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('keywords-file: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

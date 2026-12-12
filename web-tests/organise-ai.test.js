/*
 * Organise with AI: the work is split into steps with a progress bar, a log and a time estimate; proposals from
 * several steps for one shelf are combined. Run: node web-tests/organise-ai.test.js
 */
'use strict';
const { openApp, goSearch } = require('./harness');

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    const add = (title, tags) => S.insert({ type: 'article', title: title, authors: ['Noctua, Athene'], year: 2024, tags: tags, keywords: [], abstract: '' });
    add('Ageing mice', ['ageing']); add('Aging flies', ['aging']);
    for (let i = 1; i <= 45; i++) add('Unrelated paper ' + i, []);
    window.__requests = [];
    window.Android.__ai = (url, body) => {
      const kind = body.indexOf('MERGE: shelf a') >= 0 ? 'shelves' : body.indexOf('Papers on shelves') >= 0 ? 'moves' : 'papers';
      window.__requests.push(kind);
      // plain lines, as a small model writes them
      const text = kind === 'shelves' ? '**MERGE**: ageing | aging -> ageing'
        : kind === 'moves' ? 'Here you go:\n1: model organisms'
        : '1: odd topic\n2. odd topic';
      return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) };
    };
    window.Android.secretSet('gemini_key', 'K');
  });
  ok(await page.evaluate(() => TESS.tagger.configured()), 'AI is configured');
  await goSearch(page, 'library'); await page.waitForTimeout(200);
  await page.click('.tab[data-root=folders]'); await page.waitForTimeout(200);
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await page.waitForTimeout(300);
  await page.click('.org-tool.is-ai'); await page.waitForTimeout(250); await page.click('.sheet .btn-primary');
  await page.waitForSelector('.org-log li', { timeout: 5000 });
  await page.waitForFunction(() => !document.querySelector('.org-progress'), null, { timeout: 8000 });
  eq(await page.evaluate(() => window.__requests), ['shelves', 'papers', 'papers', 'papers', 'papers', 'papers', 'moves'], 'shelf names, then 45 untagged papers in batches of 10, then the shelved papers');
  eq((await texts(page, '.org-log li')).map((t) => t.replace(/\(\d+ s\)/, '(n s)')), [
    'Step 1: 1 proposal added (n s)', 'Step 2: 1 proposal added (n s)', 'Step 3: 1 proposal added (n s)', 'Step 4: 1 proposal added (n s)', 'Step 5: 1 proposal added (n s)', 'Step 6: 1 proposal added (n s)', 'Step 7: 1 proposal added (n s)'], 'a log line per step');
  const heads = await texts(page, '.org-head');
  ok(heads.indexOf('Move 1 paper to a new keyword') >= 0, 'a move to a new shelf is proposed');
  ok(heads.indexOf('Give 10 papers without keywords a new keyword') >= 0, 'proposals for one shelf from five steps are combined: ' + heads.join(' | '));
  ok(heads.some((h) => h.indexOf('Merge') === 0), 'merge from the shelf-names step');
  ok((await page.textContent('.org-note')).indexOf('Finished.') === 0, 'says it finished');
  ok((await page.textContent('.org-note')).indexOf('Total time') > 0, 'shows total time');
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('organise ai: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

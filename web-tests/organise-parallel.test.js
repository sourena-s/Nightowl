/*
 * Organise with AI, several services: every ready one is asked at once, each with its own progress bar; one combines
 * their answers, in order of priority (Gemini first), the next taking over when one fails.
 * Run: node web-tests/organise-parallel.test.js
 */
'use strict';
const { openApp, goSearch } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'Ageing mice', authors: ['Noctua, Athene'], year: 2024, tags: ['ageing'], keywords: [], abstract: '' });
    S.insert({ type: 'article', title: 'Aging flies', authors: ['Noctua, Athene'], year: 2024, tags: ['aging'], keywords: [], abstract: '' });
    window.__asked = [];
    window.Android.__ai = (url, body) => {
      const who = /generativelanguage/.test(url) ? 'gemini' : /mistral/.test(url) ? 'mistral' : 'other';
      const combining = body.indexOf('draft answers') >= 0;
      window.__asked.push(who + (combining ? ':combine' : ':ask'));
      // Gemini cannot combine: Mistral, next in line, does
      if (who === 'gemini' && combining) return { status: 503, body: '{"error":{"message":"busy"}}' };
      const text = '**MERGE**: ageing | aging -> ageing';
      if (who === 'gemini') return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) };
      return { status: 200, body: JSON.stringify({ choices: [{ message: { content: text } }] }) };
    };
    window.Android.secretSet('gemini_key', 'K');
    window.Android.secretSet('ai_key_mistral', 'M');
  });
  ok(await page.evaluate(() => TESS.tagger.chain().map((p) => p.id).join(',')) === 'gemini,mistral', 'two services ready');
  await goSearch(page, 'library'); await page.waitForTimeout(200);
  await page.click('.tab[data-root=folders]'); await page.waitForTimeout(200);
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await page.waitForTimeout(300);
  await page.click('.org-tool.is-ai'); await page.waitForTimeout(300);
  const sheet = await page.textContent('.sheet');
  ok(/Combined by Google Gemini, else Mistral/.test(sheet) && !(await page.$('.sheet .ai-choose-row')), 'all asked, no ticks; the combining order shown');
  await page.click('.sheet .btn-primary');
  await page.waitForSelector('.org-lane', { timeout: 5000 });
  const lanes = await page.$$eval('.org-lane .org-lane-name', (n) => n.map((x) => x.textContent));
  ok(lanes.join('|') === 'Google Gemini|Mistral|Combining the answers', 'a progress bar for each service, and one for combining: ' + lanes);
  await page.waitForFunction(() => !document.querySelector('.org-progress'), null, { timeout: 8000 });
  const asked = await page.evaluate(() => window.__asked);
  ok(asked.indexOf('gemini:ask') >= 0 && asked.indexOf('mistral:ask') >= 0, 'both asked: ' + asked);
  ok(asked.indexOf('gemini:combine') >= 0 && asked.indexOf('mistral:combine') > asked.indexOf('gemini:combine'), 'Gemini first to combine; failing, Mistral combines');
  const logLines = await page.$$eval('.org-log li', (n) => n.map((x) => x.textContent));
  ok(logLines.length > 0 && logLines.every((t) => !/failed/.test(t)), 'every step answered, combined: ' + logLines.join(' / '));
  ok(await page.$$eval('.org-ai-chips .org-chip', (x) => x.filter((c) => c.offsetParent).length) > 0, 'the AI\u2019s keyword proposals show as chips on the screen');
  // applying: the changes as chips, grouped by what they do; a chip or a whole group switched off counts down
  await page.evaluate(() => [...document.querySelectorAll('.view:not(.is-hidden) .btn-primary.btn-block')].pop().click()); await page.waitForTimeout(400);
  const chips = await page.$$eval('.org-cchip', (x) => x.map((c) => c.classList.contains('is-on')));
  const groupNames = await page.$$eval('.org-confirm .org-group-head b', (x) => x.map((e) => e.textContent));
  ok(chips.length > 0 && chips.every(Boolean) && groupNames.indexOf('Merge keywords') >= 0, 'the confirmation: chips, all on, in groups: ' + groupNames.join(', '));
  const applying = async () => Number(/Apply (\d+)/.exec(await page.textContent('.org-confirm-title'))[1]);
  await page.locator('.org-cchip').first().click(); await page.waitForTimeout(200);
  ok(await applying() === chips.length - 1, 'a chip switched off: one fewer to apply');
  await page.locator('.org-confirm .org-group-all').first().click(); await page.waitForTimeout(200);
  ok(await page.$eval('.org-confirm .org-group-all', (b) => b.textContent) === 'None' && await applying() === chips.length, 'All: the group back on');
  await page.locator('.org-confirm .org-group-all').first().click(); await page.waitForTimeout(200);
  ok(await page.$$eval('.org-group:first-child .org-cchip.is-on', (x) => x.length) === 0, 'None: the whole group off');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('organise-parallel: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * AI, Test: every service with a key is asked at once which model it is (context size, quota, version); each one's
 * answer shows in its own row as it comes. Run: node web-tests/ai-test.test.js
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    window.__asked = [];
    window.Android.__ai = (url, body) => {
      const gem = /generativelanguage/.test(url);
      window.__asked.push((gem ? 'gemini' : 'mistral') + ':' + /Which model are you/.test(body));
      if (gem) return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'I am Gemini.' }] } }] }) };
      return { status: 429, body: '{"message":"quota"}' };
    };
    window.Android.secretSet('gemini_key', 'K');
    window.Android.secretSet('ai_key_mistral', 'M');
  });
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(150);
  await page.locator('.sheet .action', { hasText: 'AI services' }).click(); await page.waitForTimeout(500);
  await page.locator('.view:not(.is-hidden) button', { hasText: /^Test$/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.ai-test-row').length === 2 && !document.querySelector('.ai-test-row.is-busy'), null, { timeout: 8000 });
  const asked = await page.evaluate(() => window.__asked);
  ok(asked.indexOf('gemini:true') >= 0 && asked.indexOf('mistral:true') >= 0, 'both asked which model they are: ' + asked);
  const rows = await page.$$eval('.ai-test-row', (n) => n.map((r) => r.textContent));
  ok(/Google Gemini.*Answered in .* sI am Gemini\./.test(rows[0]), 'Gemini\u2019s answer in its row: ' + rows[0]);
  ok(/Mistral.*Failed in/.test(rows[1]) && await page.$('.ai-test-row.is-failed'), 'Mistral\u2019s failure in its own row: ' + rows[1]);
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('ai-test: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

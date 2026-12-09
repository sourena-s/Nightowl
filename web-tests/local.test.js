/*
 * AI settings: Gemma on the phone (download, choose, order) next to the online services. Uses the fake model in
 * mock-bridge.js. Run: node web-tests/local.test.js
 */
'use strict';
const path = require('path');
const { openApp, goSearch } = require('./harness');

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const settle = (page, ms) => page.waitForTimeout(ms || 250);
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);
const text = (page, sel) => page.evaluate((s) => { const n = document.querySelector(s); return n ? n.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);

(async () => {
  const app = await openApp();
  const page = app.page;
  await page.click('.view-library .icon-btn[aria-label="Library tools"]');
  await settle(page);
  await page.locator('.view:not(.is-hidden) button', { hasText: /^AI/ }).first().click();
  await settle(page);
  eq(await texts(page, '.view:not(.is-hidden) .form-section'), ['On this phone', 'Online services', 'Papers and authors', 'What is sent'], 'phone first, then the online services');
  eq(await text(page, '.local-card .ai-state'), 'Not set up', 'nothing downloaded yet');
  eq(await texts(page, '.local-name'), ['Gemma 3 270Mabout 300 MB', 'Gemma 3 1Babout 550 MB', 'Gemma 3n E2Babout 3 GB', 'Qwen 3 1.7Babout 980 MB'], 'Gemma and Qwen sizes');
  eq(await texts(page, '.local-family'), ['Gemma (needs a Hugging Face token)', 'Qwen (no sign-in needed)'], 'grouped by family');
  ok((await texts(page, '.view:not(.is-hidden) .ai-name')).indexOf('Groq') > 0, 'online services still listed');
  await page.screenshot({ path: path.join(__dirname, 'out', 'local-ai.png'), fullPage: false });

  // Qwen downloads without a token
  await page.locator('.local-model', { hasText: 'Qwen 3 1.7B' }).locator('.btn', { hasText: 'Download' }).click();
  await page.waitForTimeout(500);
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiDownload').map((c) => c[1])), ['qwen3-1.7b'], 'Qwen downloads without a token');
  eq(await text(page, '.local-card .ai-state'), 'Ready: Qwen 3 1.7B', 'and is put to use');
  await page.locator('.local-model', { hasText: 'Qwen 3 1.7B' }).locator('.btn', { hasText: 'In use' }).click();
  await page.waitForTimeout(150);
  // without a token, the download explains what is needed
  await page.locator('.local-model', { hasText: 'Gemma 3 1B' }).locator('.btn', { hasText: 'Download' }).click();
  await settle(page, 200);
  ok((await text(page, '#toasts')).indexOf('Hugging Face token') >= 0, 'Gemma asks for the token first');
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiDownload').length), 1, 'no Gemma download without a token');

  await page.fill('.local-card input[type=password]', 'hf_test123');
  await page.locator('.local-card .btn', { hasText: 'Download about 550 MB' }).click();
  await settle(page, 120);
  ok(await page.isVisible('.local-bar'), 'progress shown');
  ok((await text(page, '.local-pct')).indexOf('of') > 0, 'how much is done');
  await page.waitForTimeout(500);
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiDownload').pop()), ['localAiDownload', 'gemma3-1b', 'hf_test123'], 'downloads with the token');
  eq(await text(page, '.local-card .ai-state'), 'Ready: Gemma 3 1B', 'the first downloaded model is put to use');
  eq(await page.locator('.local-model', { hasText: 'Gemma 3 1B' }).locator('.btn').allTextContents(), ['In use', 'Delete'], 'in use, can be deleted');
  await page.screenshot({ path: path.join(__dirname, 'out', 'local-ai-ready.png') });

  // the AI chain: phone first by default, then online services
  eq(await page.evaluate(() => TESS.tagger.chain().map((p) => p.id)), ['local'], 'chain: the phone model');
  await page.evaluate(() => { window.Android.__local.answer = 'microglia, ageing, tau'; });
  const res = await page.evaluate(() => new Promise((resolve) => TESS.tagger.generate({ prompt: 'Tags for: Microglia in ageing' }, (err, t, info) => resolve([err, t, info && info.name]))));
  eq(res, [null, 'microglia, ageing, tau', 'Gemma 3 1B on this phone'], 'tags come from the phone model');
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiRun').pop().slice(0, 2)), ['localAiRun', 'gemma3-1b'], 'ran on the chosen model');

  await page.locator('.segment button', { hasText: 'Only if online fails' }).click();
  await page.fill('.ai-card:nth-of-type(1) input', '').catch(() => {});
  eq(await page.evaluate(() => TESS.store.getMeta('local_order', '')), 'last', 'order can be switched');

  await page.locator('.local-model', { hasText: 'Gemma 3 1B' }).locator('.btn', { hasText: 'Delete' }).click();
  await settle(page, 150);
  await page.click('.dialog .btn-danger');
  await settle(page);
  eq(await text(page, '.local-card .ai-state'), 'Not set up', 'deleting the model in use turns it off');
  ok((await text(page, '.local-card .local-note')).indexOf('Download/Tesseract') > 0, 'says where models are kept');
  // after a reinstall: find the models in Download/Tesseract
  await page.evaluate(() => { window.Android.__local.canFind = true; window.Android.__local.inFolder = ['gemma3-270m']; });
  await page.evaluate(() => window.Android.__push({ type: 'localai', kind: 'status' }));
  await settle(page);
  await page.click('.local-find .btn');
  await settle(page, 300);
  eq(await text(page, '.local-card .ai-state'), 'Ready: Gemma 3 270M', 'a model from before the reinstall is found and used');
  ok(!(await page.$('.local-find')), 'the find button goes away');
  // any GGUF model from a link
  await page.fill('.local-add input', 'https://example.com/x.gguf');
  await page.click('.local-add .btn');
  ok((await text(page, '#toasts')).indexOf('huggingface.co') >= 0, 'only Hugging Face GGUF links');
  await page.fill('.local-add input', 'https://huggingface.co/someone/Some-4B-GGUF/blob/main/Some-4B.Q4_K_M.gguf');
  await page.click('.local-add .btn');
  await settle(page, 300);
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiAdd').map((c) => c[1])), ['https://huggingface.co/someone/Some-4B-GGUF/blob/main/Some-4B.Q4_K_M.gguf'], 'link passed on');
  ok((await texts(page, '.local-family')).indexOf('Added by you') >= 0, 'listed under Added by you');
  ok((await texts(page, '.local-name')).some((t) => t.indexOf('Some-4B.Q4_K_M') === 0), 'the added model is listed');
  await page.screenshot({ path: path.join(__dirname, 'out', 'local-ai-gguf.png'), fullPage: true });
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('local AI: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

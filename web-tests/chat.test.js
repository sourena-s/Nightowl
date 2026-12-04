/* AI chat in My network, and the AI models button. Run: node web-tests/chat.test.js */
'use strict';
const path = require('path');
const { openApp } = require('./harness');
let passed = 0, failed = 0;
function eq(a, e, label) { if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a)); }
function ok(c, label) { eq(!!c, true, label); }
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);
(async () => {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  // the AI models button on the Private library
  await page.click('.view-folders .ribbon-menu');
  await page.waitForTimeout(150);
  await page.locator('.sheet .action', { hasText: 'AI models and services' }).click();
  await page.waitForTimeout(300);
  ok(await page.isVisible('.local-card'), 'AI models open from the Private library menu');
  // a model on the phone
  await page.evaluate(() => { window.Android.__local.have['gemma3-1b'] = true; OWL.store.setMeta('local_model', 'gemma3-1b'); window.Android.__local.answer = 'Tau is a protein.'; window.Android.__local.runDelay = 700; });
  await page.click('.bar .icon-btn[aria-label=Back]').catch(() => page.evaluate(() => window.__owlBack()));
  await page.waitForTimeout(200);
  await page.click('.tab[data-root=network]');
  await page.waitForTimeout(300);
  ok(await page.isVisible('.ai-chat-entry'), 'AI chat in My network');
  await page.click('.ai-chat-entry');
  await page.waitForTimeout(300);
  ok((await texts(page, '.ai-chat-who'))[0].indexOf('Gemma 3 1B on this phone') >= 0, 'says which model answers');
  await page.fill('.composer .msg-input', 'What is tau?');
  await page.click('.composer .msg-send');
  await page.waitForTimeout(100);
  ok((await texts(page, '.msg.is-thinking'))[0].indexOf('Thinking') === 0, 'shows it is thinking');
  await page.waitForSelector('.msg:not(.is-mine):not(.is-thinking)', { timeout: 3000 });
  eq(await texts(page, '.ai-chat .msg-body'), ['What is tau?', 'Tau is a protein.'], 'question and answer');
  const sent = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiRun').pop());
  ok(sent[1] === 'gemma3-1b' && sent[2].indexOf('User: What is tau?') > 0 && /Assistant:$/.test(sent[2]), 'the conversation goes to the phone model');
  await page.screenshot({ path: path.join(__dirname, 'out', 'ai-chat.png') });
  // the second question carries the first exchange
  await page.fill('.composer .msg-input', 'And in Alzheimer\'s?');
  await page.click('.composer .msg-send');
  await page.waitForTimeout(1200);
  const second = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'localAiRun').pop()[2]);
  ok(second.indexOf('Assistant: Tau is a protein.') > 0, 'earlier turns are included');
  eq(await page.evaluate(() => JSON.parse(OWL.store.getMeta('ai_chat', '[]')).length), 4, 'the chat is kept');
  eq(app.errors, [], 'no page errors');
  await app.browser.close();
  console.log('chat: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

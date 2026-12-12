/*
 * The pen's form asks every AI set up which of your keywords and Concepts (by name) fit the paper, with a bar while
 * they answer, and switches their picks on. Messages that only confirm are hidden for now, tooltips too; messages
 * that say why something did not work still show. The grip tapped twice says how it works.
 * Run: node web-tests/quiet-ai.test.js   (needs Playwright)
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

async function editAi() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model;
    S.importRefs([
      M.normalizeRef({ type: 'article', title: 'Owl sight in low light', doi: '10.4444/owl', abstract: 'Rods in the owl retina.', tags: ['Vision'] }),
      M.normalizeRef({ type: 'article', title: 'Other', doi: '10.4444/o', tags: ['Retina', 'Sleep', 'Glia'] })]);
    S.setConcepts([{ name: 'Night', words: ['Sleep'] }, { name: 'Seeing', words: ['Vision', 'Retina'] }]);
    window.__asked = [];
    window.__release = null;
    window.Android.__ai = (url, body) => {
      window.__asked.push(body);
      return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"keywords": ["Retina", "Made up"], "concepts": ["Night"]}' }] } }] }) };
    };
    window.Android.secretSet('gemini_key', 'K');
  });
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(800);
  await page.fill('.view-folders .search input', 'Owl sight').catch(() => {}); await page.waitForTimeout(600);
  await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).first().locator('.pcard-edit').click();
  await page.waitForSelector('.edit-ai:not([hidden])', { timeout: 4000 });
  ok(await page.isVisible('.edit-ai-bar'), 'a bar in the form while the AI answers');
  await page.waitForSelector('.edit-ai.is-done', { timeout: 8000 });
  const asked = await page.evaluate(() => window.__asked.join('\n'));
  ok(/Keywords: .*Retina/.test(asked) && /Concepts: Night; Seeing/.test(asked), 'asked with the keywords and the Concept names');
  ok(!/Concepts: [^\n]*Sleep/.test(asked), 'a Concept by its name only, not its keywords');
  const on = await page.$$eval('.edit-tag-cloud > .label-chip.is-on', (n) => n.map((c) => c.textContent));
  ok(on.indexOf('Retina') >= 0, 'the AI\u2019s keyword switched on: ' + on.join(', '));
  ok(on.indexOf('Night') >= 0 && on.indexOf('Sleep') < 0, 'its Concept switched on by its name as a keyword (not a guessed keyword of it): ' + on.join(', '));
  ok(on.indexOf('Made up') < 0, 'nothing off the lists');
  ok(await page.$$eval('.edit-tag-cloud .label-chip.is-ai', (n) => n.length) >= 2 && await page.$('.edit-concepts .concept-chip.is-ai'), 'the AI\u2019s picks are marked');
  ok(/AI chose 2/.test(await page.textContent('.edit-ai-line')), 'what it chose: ' + await page.textContent('.edit-ai-line'));
  await page.click('.footer-bar .btn'); await page.waitForTimeout(400);
  const tags = await page.evaluate(() => TESS.store.all({}).find((x) => x.doi === '10.4444/owl').tags);
  ok(['Vision', 'Retina', 'Night'].every((t) => tags.indexOf(t) >= 0), 'saved: ' + tags.join(', '));
  ok(await page.evaluate(() => TESS.store.concepts().find((c) => c.name === 'Night').words.join(',')) === 'Sleep,Night', 'the name joined its Concept');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
}

async function quiet() {
  const app = await openApp({ stayHome: true, allMessages: false });
  const page = app.page;
  const shown = async (text) => {
    await page.evaluate((t) => TESS.dom.toast(t), text); await page.waitForTimeout(50);
    return page.evaluate(() => document.getElementById('toasts').textContent);
  };
  ok((await shown('Note saved')) === '', 'a message that only confirms is hidden');
  ok(/could not be read/.test(await shown('That file could not be read.')), 'a message that says what went wrong shows');
  await page.evaluate(() => TESS.dom.toast('Paper removed', 'Undo', () => {})); await page.waitForTimeout(50);
  ok(/Undo/.test(await page.evaluate(() => document.getElementById('toasts').textContent)), 'a message with a button shows');
  ok(await page.evaluate(() => !document.querySelector('[title]')), 'no tooltips');
  ok(await page.evaluate(() => { const e = TESS.dom.h('button', { title: 'Edit' }); return !e.title && e.getAttribute('aria-label') === 'Edit'; }), 'a tooltip\u2019s words kept for screen readers');
  // the grip, open, tapped twice: a line above it says how it works
  await page.evaluate(() => TESS.store.importRefs([TESS.model.normalizeRef({ type: 'article', title: 'A', doi: '10.4444/a', tags: ['Sleep'] })]));
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(600);
  const grip = page.locator('.view-folders .fold-btn:visible').first();
  if ((await grip.getAttribute('aria-expanded')) !== 'true') { await grip.click(); await page.waitForTimeout(300); }
  await grip.click(); await page.waitForTimeout(150);
  ok(!(await page.$('.view-folders .fold-hint')), 'one tap: no hint');
  await grip.click(); await page.waitForTimeout(150);
  ok(/Drag up/.test((await page.textContent('.view-folders .fold-hint')) || ''), 'two taps: the hint above the grip');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
}

(async () => {
  await editAi();
  await quiet();
  console.log('quiet-ai: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

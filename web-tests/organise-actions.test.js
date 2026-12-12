/*
 * Organise with AI, answers as JSON actions: keywords and Concepts by number, every action applied (keywords merged,
 * renamed, removed, taken off a paper; Concepts merged, a keyword moved between them, a Concept removed), and an
 * answer that cannot be read asked for once more. Run: node web-tests/organise-actions.test.js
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
    S.insert({ type: 'article', title: 'Ageing mice', authors: ['Noctua, A'], year: 2024, tags: ['ageing', 'Aging', 'mri', 'misc'] });
    S.insert({ type: 'article', title: 'Aging flies', authors: ['Noctua, A'], year: 2024, tags: ['Aging', 'Sleep'] });
    S.insert({ type: 'article', title: 'Owl sight', authors: ['Alba, T'], year: 2025, tags: ['Sleep', 'Vision'] });
    S.setConcepts([{ name: 'Brain ageing', words: ['Ageing', 'Atrophy'] }, { name: 'Ageing brain', words: ['Ageing', 'Dementia'] }, { name: 'Odds', words: ['Misc'] }]);
    window.__asked = [];
    let shelvesTries = 0;
    const K = (text, name) => { const m = new RegExp('(K\\d+) ' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\(').exec(text); return m ? m[1] : name; };
    window.Android.__ai = (url, body) => {
      const text = JSON.parse(body).contents[0].parts[0].text;
      let actions = [];
      if (/Assess the Concepts/.test(text)) {
        window.__asked.push('concepts');
        actions = [{ op: 'merge_concepts', from: ['C1', 'C2'], into: 'Brain ageing' }, { op: 'delete_concept', concept: 'C3' },
          { op: 'merge_keywords', from: ['K1', 'K2'], into: 'x' }];   // not allowed in this step: dropped
      } else if (/Look at all the keywords/.test(text)) {
        window.__asked.push('shelves');
        if (!shelvesTries++) return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Sorry, here are some thoughts about your keywords.' }] } }] }) };
        actions = [{ op: 'merge_keywords', from: [K(text, 'ageing'), K(text, 'Aging')], into: 'Ageing' }, { op: 'rename_keyword', keyword: K(text, 'mri'), to: 'MRI' },
          { op: 'delete_keyword', keyword: K(text, 'misc') }];
      } else if (/Papers with keywords/.test(text)) {
        window.__asked.push('moves');
        const p = /P(\d+) Owl sight/.exec(text);
        if (p) actions = [{ op: 'remove_keyword', paper: 'P' + p[1], keyword: K(text, 'Sleep') }];
      }
      return { status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ actions: actions }) }] } }] }) };
    };
    window.Android.secretSet('gemini_key', 'K');
  });
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await page.waitForTimeout(300);
  await page.click('.org-tool.is-ai'); await page.waitForTimeout(300); await page.click('.sheet .btn-primary');
  await page.waitForFunction(() => !document.querySelector('.org-progress'), null, { timeout: 15000 });
  const asked = await page.evaluate(() => window.__asked);
  ok(asked.filter((x) => x === 'shelves').length === 2, 'an answer that could not be read: asked once more (' + asked + ')');
  ok(/could not be read; asking/.test(await page.textContent('.org-log, .view:not(.is-hidden)')), 'and the log says so');
  const chipTexts = await page.$$eval('.org-ai-chips .org-chip', (n) => n.map((c) => c.textContent + (c.querySelector('.icon') ? '+icon' : '')));
  ok(chipTexts.some((t) => /ageing \+ Aging \u2192 Ageing/i.test(t)) && chipTexts.some((t) => /mri \u2192 MRI/i.test(t)) && chipTexts.some((t) => /^misc/i.test(t)), 'keyword chips from the numbered answer: ' + chipTexts.join(' | '));
  ok(chipTexts.every((t) => /\+icon$/.test(t)), 'each with its tool icon');
  ok(chipTexts.some((t) => /^Sleep \u00b7 1 paper/.test(t)), 'a keyword taken off a paper');
  ok(chipTexts.some((t) => /Brain ageing \+ Ageing brain \u2192 Brain ageing/.test(t)) && chipTexts.some((t) => /^Odds/.test(t)), 'Concepts merged and removed');
  ok(!(await page.$$eval('.org-chip.is-on', (n) => n.some((c) => getComputedStyle(c).backgroundColor === getComputedStyle(c).borderTopColor))), 'no chip filled solid');
  // a tick box on the left of each change; the chip tapped opens what it does (the papers by full title, a Concept's keywords)
  ok(await page.$$eval('.org-ai-chips .org-change', (n) => n.every((w) => w.firstElementChild.matches('input.org-change-tick') && w.firstElementChild.checked)), 'a ticked box on the left of each change');
  const untag = page.locator('.org-ai-chips .org-change', { hasText: /^Sleep \u00b7 1 paper/ }).first();
  await untag.locator('.org-chip').click(); await page.waitForTimeout(200);
  ok(/Taken off these papers\s*Owl sight/.test(await untag.locator('.org-change-detail').textContent()), 'tapped: the paper by its title: ' + await untag.locator('.org-change-detail').textContent());
  ok(await untag.locator('.org-change-tick').isChecked(), 'opening it does not untick it');
  const merged = page.locator('.org-ai-chips .org-change', { hasText: /Brain ageing \+ Ageing brain/ }).first();
  await merged.locator('.org-chip').click(); await page.waitForTimeout(200);
  ok(/Atrophy/.test(await merged.locator('.org-change-detail').textContent()), 'a Concept merge: the keywords of each');
  await untag.locator('.org-chip').click(); await page.waitForTimeout(200);
  ok(!(await untag.locator('.org-change-detail').count()), 'tapped again: closed');
  const n0 = await page.textContent('.view:not(.is-hidden) .btn-primary.btn-block:visible');
  await untag.locator('.org-change-tick').uncheck(); await page.waitForTimeout(200);
  const n1 = await page.textContent('.view:not(.is-hidden) .btn-primary.btn-block:visible');
  ok(parseInt(n1.replace(/\D+/g, ''), 10) === parseInt(n0.replace(/\D+/g, ''), 10) - 1, 'the box unticked: one change fewer: ' + n0 + ' / ' + n1);
  await untag.locator('.org-change-tick').check(); await page.waitForTimeout(200);
  await page.evaluate(() => [...document.querySelectorAll('.view:not(.is-hidden) .btn-primary.btn-block')].pop().click()); await page.waitForTimeout(400);
  const groups = await page.$$eval('.org-confirm .org-group-head b', (n) => n.map((x) => x.textContent));
  ok(['Merge keywords', 'Rename keywords', 'Remove keywords', 'Remove keywords from papers', 'Merge Concepts', 'Remove Concepts'].every((g) => groups.indexOf(g) >= 0), 'grouped: ' + groups.join(', '));
  await page.click('.overlay-dialog .dialog-buttons .btn-primary'); await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ refs: TESS.store.all({}).map((r) => r.title + ':' + r.tags.join(',')).sort(), concepts: TESS.store.concepts() }));
  ok(after.refs.indexOf('Ageing mice:Ageing,MRI') >= 0, 'merged, renamed and removed: ' + after.refs.join(' | '));
  ok(after.refs.indexOf('Owl sight:Vision') >= 0, 'Sleep taken off Owl sight only');
  ok(after.refs.some((r) => /^Aging flies:.*Sleep/.test(r)), 'and kept on the other paper');
  ok(after.concepts.length === 1 && after.concepts[0].name === 'Brain ageing' && ['Ageing', 'Atrophy', 'Dementia'].every((w) => after.concepts[0].words.indexOf(w) >= 0), 'Concepts merged with all their keywords; Odds removed: ' + JSON.stringify(after.concepts));
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('organise-actions: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

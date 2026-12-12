/*
 * Fixes from the December review: scrolling the Public library keeps an open paper open; a paper box opens from the
 * keyboard; the authors and journals you read are read once per drawing, not once per author or paper; a link with
 * ?open=public opens the Public library; text fields on an iPhone are 16px (Safari does not zoom into them).
 * Run: node web-tests/review-fixes.test.js   (needs Playwright)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

async function phone() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model, A = window.Android;
    const authors = ['Noctua, Athene', 'Alba, Tyto'];
    for (let a = 0; a < 120; a++) authors.push('Consortium' + a + ', Member');
    S.importRefs([M.normalizeRef({ type: 'article', title: 'A paper with a large consortium', doi: '10.5555/big', year: 2025, date: '2025-05-01', journal: 'Brain', authors: authors, tags: ['Tau'] }),
      M.normalizeRef({ type: 'article', title: 'A small paper', doi: '10.5555/small', year: 2024, journal: 'Neuron', authors: ['Alba, Tyto'], tags: ['Tau'] })]);
    const fids = [];
    for (let i = 0; i < 6; i++) fids.push(S.addFollow({ kind: i % 3 ? 'author' : 'journal', label: (i % 3 ? 'Reader ' : 'Journal ') + i, oa: i % 3 ? 'filter=author.id:A' + i : 'filter=primary_location.source.id:S' + i, keywords: [] }));
    fids.forEach((id) => S.setReadsAll(id, true));
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.UTC(2026, 11, 9) - i * 3 * 3600 * 1000).toISOString().slice(0, 10);
      const raw = JSON.stringify({ id: 'https://openalex.org/W' + i, doi: 'https://doi.org/10.6666/f' + i, display_name: 'Feed paper ' + i, publication_year: 2026, publication_date: d, type: 'article',
        authorships: [{ author: { id: 'A1', display_name: 'Reader 1' }, author_position: 'first' }], primary_location: { source: { display_name: ['Nature', 'Brain', 'Neuron'][i % 3] } }, abstract: 'Sleep. '.repeat(40) });
      A.dbExec('INSERT INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, 1)', JSON.stringify([fids[i % 6], 'doi:10.6666/f' + i, 'openalex', raw, d, Date.now() - i]));
    }
    window.__follows = 0;
    const q = A.dbQuery;
    A.dbQuery = function (sql) { if (/FROM follows f ORDER BY f\.label/.test(sql)) window.__follows++; return q.apply(A, arguments); };
  });

  // ---- the Public library: scrolling on adds papers below and leaves an open paper as it is
  await page.click('.tab[data-root=feed]');
  await page.waitForSelector('.view-feed .pcard');
  const scroll = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const body = document.querySelector('.view-feed .view-body');
    const first = body.querySelectorAll('.pcard'), n0 = first.length, card = first[4];
    card.querySelector('.pcard-title').click();
    await wait(400);
    body.scrollTop = body.scrollHeight;
    await wait(500);
    return { n0, n1: body.querySelectorAll('.pcard').length, sameNode: document.body.contains(card), open: card.classList.contains('is-open') };
  });
  ok(scroll.n1 > scroll.n0, 'scrolling to the end adds the next papers (' + scroll.n0 + ' -> ' + scroll.n1 + ')');
  ok(scroll.sameNode && scroll.open, 'the paper opened before stays in the page and open');

  // ---- a Journals chip: the journals you read are read once, not once per paper
  const chip = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const fold = document.querySelector('.view-feed .fold-btn');
    if (fold.getAttribute('aria-expanded') !== 'true') fold.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    await wait(300);
    const c = document.querySelector('.view-feed .kw-page3 .label-chip');
    if (!c) return null;
    window.__follows = 0;
    c.click();
    await wait(300);
    return window.__follows;
  });
  ok(chip !== null && chip <= 4, 'a Journals chip reads what you read a few times at most (' + chip + ' times, 120 papers)');

  // ---- the Personal library: a paper with 122 authors opens without one query per author; Enter opens a box
  await page.click('.tab[data-root=folders]');
  await page.waitForTimeout(400);
  await page.evaluate(() => { const b = document.querySelector('.view-folders .feed-boxes'); if (b.getAttribute('aria-pressed') === 'true') b.click(); });
  await page.waitForSelector('.view-folders .pcard');
  const big = await page.evaluate(async () => {
    const c = Array.from(document.querySelectorAll('.view-folders .pcard')).filter((x) => /large consortium/.test(x.textContent))[0];
    window.__follows = 0;
    c.querySelector('.pcard-title').click();
    await new Promise((r) => setTimeout(r, 400));
    return { open: c.classList.contains('is-open'), follows: window.__follows };
  });
  ok(big.open && big.follows <= 2, 'opening a paper with 122 authors reads what you read at most twice (' + big.follows + ')');
  const key = await page.evaluate(async () => {
    const c = Array.from(document.querySelectorAll('.view-folders .pcard')).filter((x) => /A small paper/.test(x.textContent))[0];
    c.focus();
    return document.activeElement === c;
  });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  ok(key && await page.evaluate(() => Array.from(document.querySelectorAll('.view-folders .pcard')).filter((x) => /A small paper/.test(x.textContent))[0].classList.contains('is-open')), 'Enter on a focused paper box opens it');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  ok(!(await page.evaluate(() => Array.from(document.querySelectorAll('.view-folders .pcard')).filter((x) => /A small paper/.test(x.textContent))[0].classList.contains('is-open'))), 'Space closes it again');
  // ---- navigation of 12 December: + on the Personal library, Add papers, settings with Lookups and the theme, help
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.click('.tab[data-root=folders]'); await page.waitForTimeout(400);
  ok(await page.isVisible('.view-folders .lib-fab'), 'a + on the Personal library');
  await page.click('.view-folders .lib-fab'); await page.waitForTimeout(400);
  const addItems = await page.$$eval('.sheet .action-label', (n) => n.map((x) => x.textContent));
  ok(/Add papers/.test(await page.textContent('.sheet')) && addItems[0] === 'Import a file' && addItems[1] === 'Links, a folder of PDFs, or a backup', 'the + opens Add papers, every way in one place: ' + addItems);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok(!(await page.$('.ribbon-help')), 'no ? in the top bars');
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(300);
  await page.locator('.sheet .action', { hasText: /^Export and settings/ }).click(); await page.waitForTimeout(500);
  const set = await page.textContent('.view:not(.is-hidden)');
  ok(/Lookups/.test(set) && /OpenAlex key/.test(set), 'the OpenAlex key is in the settings, under Lookups');
  const themes = await page.$$eval('.theme-seg button', (n) => n.map((x) => x.textContent + (x.classList.contains('is-on') ? '*' : '')));
  ok(themes.length === 3 && themes.filter((t) => /\*$/.test(t)).length === 1, 'three theme choices, one chosen: ' + themes);
  await page.locator('.theme-seg button', { hasText: 'Day' }).click(); await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'day', 'Day turns the day theme on');
  await page.locator('.theme-seg button', { hasText: 'Night' }).click(); await page.waitForTimeout(300);
  // ---- Search logic: three subtabs, Keywords and Concepts drawn in place
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  for (let k = 0; k < 3; k++) { await page.evaluate(() => TESS.views.back()); await page.waitForTimeout(200); }
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(400);
  const subs = await page.$$eval('.search-tabs button', (n) => n.map((x) => x.textContent));
  ok(subs.join('|') === 'Keywords|Authors|Journals', 'Search logic has three subtabs: ' + subs);
  await page.evaluate(() => { const b = document.querySelector('.search-tabs [data-sub=concepts]'); if (!b.classList.contains('is-on')) b.click(); }); await page.waitForTimeout(500);
  ok(await page.isVisible('.view-library .org-inline .org-cloud'), 'Keywords and Concepts open in the subtab');
  ok(await page.evaluate(() => { const b = document.querySelector('.view-library .org-inline-apply'); const n = document.querySelectorAll('.view-library .org-list .org-chip.is-on').length; return n ? !b.hidden : b.hidden; }), 'Apply only when there is something to apply (no Nothing chosen)');
  ok(!(await page.isVisible('.view-library .reading-lead')), 'without the reading lead');
  ok(!(await page.$('.view-library .org-tool.is-add')) && await page.isVisible('.view-library .org-ai-models'), 'no Add in the tools; Setup AI models under them');
  // a new keyword, typed in place at the end of the keywords
  await page.click('.view-library .org-new-kw'); await page.waitForTimeout(200);
  ok(await page.isVisible('.view-library .org-cloud .org-chip-edit') && !(await page.$('.overlay-dialog')), 'New keyword: a box in place, no dialog');
  ok(await page.isVisible('.view-library .org-kw-new .org-kw-ok') && await page.isVisible('.view-library .org-kw-new .org-kw-no'), 'a green tick and a red cross beside it');
  await page.fill('.view-library .org-cloud .org-chip-edit', 'Never mind'); await page.click('.view-library .org-kw-new .org-kw-no'); await page.waitForTimeout(200);
  ok(!/Never mind/.test(await page.textContent('.view-library .org-list')) && await page.isVisible('.view-library .org-new-kw'), 'the cross leaves it: the chip back, nothing added');
  await page.click('.view-library .org-new-kw'); await page.waitForTimeout(200);
  await page.fill('.view-library .org-cloud .org-chip-edit', 'Owl vision'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok(await page.isVisible('.view-library .org-inline-apply button'), 'now there is something to apply');
  ok(/Owl vision/.test(await page.textContent('.view-library .org-list')), 'it is a change to apply: ' + await page.textContent('.view-library .org-list'));
  // a new Concept, in place: a name (not a keyword yet: it becomes one) and keywords ticked
  await page.click('.view-library .org-new-concept'); await page.waitForTimeout(200);
  ok(await page.isVisible('.view-library .org-new-concept-box input') && !(await page.$('.sheet')), 'New Concept: its name typed in place, as New keyword');
  await page.fill('.view-library .org-new-concept-box input', 'Big papers'); await page.click('.view-library .org-new-concept-box .org-kw-ok'); await page.waitForTimeout(200);
  ok(await page.isVisible('.view-library .org-concept-drop .concept-drop-row'), 'ticked: the keywords to give it, in a list in place');
  await page.locator('.org-concept-drop .concept-drop-row input').first().check();
  await page.locator('.org-concept-drop .btn-primary').click(); await page.waitForTimeout(400);
  const cs = await page.evaluate(() => ({ c: TESS.store.concepts().map((c) => c.name + ':' + c.words.length), k: TESS.store.tagCounts().map((t) => t.tag) }));
  ok(cs.c.indexOf('Big papers:1') >= 0 && cs.k.indexOf('Big papers') >= 0, 'made, and its name added as a keyword: ' + JSON.stringify(cs));
  ok(await page.$eval('.view-library .concept-chip', (c) => getComputedStyle(c).borderTopStyle) === 'dashed' && /^\d/.test(await page.$eval('.view-library .concept-chip', (c) => c.textContent)), 'Concept chips: dashed, their count first');
  await page.click('.view-library .org-new-concept'); await page.waitForTimeout(200);
  await page.fill('.view-library .org-new-concept-box input', 'big Papers'); await page.click('.view-library .org-new-concept-box .org-kw-ok'); await page.waitForTimeout(300);
  ok(await page.isVisible('.view-library .org-new-concept-box input') && !(await page.$('.org-concept-drop')), 'the same name again: the box stays to change it');
  await page.click('.view-library .org-new-concept-box .org-kw-no'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => TESS.store.concepts().filter((c) => /big papers/i.test(c.name)).length) === 1, 'the same name again: not made twice');
  await page.screenshot({ path: '/tmp/kw-tab.png' });
  // an existing Concept, tapped: the same list in place, its keywords first and ticked, a box at the bottom
  await page.locator('.view-library .concept-chip').first().click(); await page.waitForTimeout(300);
  ok(await page.isVisible('.view-library .org-concept-drop') && !(await page.$('.sheet')), 'a Concept tapped: its list in place, no sheet');
  ok(await page.evaluate(() => !document.activeElement || document.activeElement.tagName !== 'INPUT'), 'no box takes the focus');
  const firstRow = await page.$eval('.org-concept-drop .concept-drop-row', (r) => r.querySelector('input').checked);
  ok(firstRow, 'its own keywords first, ticked');
  await page.fill('.org-concept-drop .concept-drop-add input', 'Owl pellets'); await page.click('.org-concept-drop .concept-drop-add .org-kw-ok'); await page.waitForTimeout(150);
  await page.locator('.org-concept-drop .btn-primary').click(); await page.waitForTimeout(300);
  ok(await page.evaluate(() => TESS.store.concepts().some((c) => c.words.indexOf('Owl pellets') >= 0)), 'a keyword typed at the bottom, saved with it');
  // chosen keywords: Delete, Merge and Rename beside the search box, in colour; gone when nothing is chosen
  await page.locator('.view-library .org-cloud .label-chip:not(.label-add)').first().click(); await page.waitForTimeout(200);
  ok(await page.isVisible('.view-library .ribbon .org-sel-tools .org-sel-tool.is-delete') && await page.isVisible('.view-library .ribbon .org-sel-tool.is-rename'), 'a keyword chosen: the tools beside the search box');
  ok(!(await page.$('.view-library .org-bar-tools .org-tool[aria-label=Delete]')), 'and not in the toolbox');
  await page.locator('.view-library .org-cloud .label-chip.is-on').first().click(); await page.waitForTimeout(200);
  ok(!(await page.isVisible('.view-library .org-sel-tools')), 'nothing chosen: the tools go');
  // a new keyword: a green tick beside the box saves it
  await page.click('.view-library .org-new-kw'); await page.waitForTimeout(200);
  ok(await page.isVisible('.view-library .org-kw-new .org-kw-ok'), 'New keyword: a box with a green tick');
  await page.fill('.view-library .org-kw-new input', 'Barn owls'); await page.click('.view-library .org-kw-ok'); await page.waitForTimeout(300);
  ok(/Barn owls/.test(await page.textContent('.view-library .org-list')), 'the tick saves it as a change');
  // a Concept in a logic line: its keywords open below it, in place; switched and added there
  await page.evaluate(() => {
    const S = TESS.store;
    S.addTag('Microglia');
    S.setConcepts(S.concepts().concat([{ name: 'Rest', words: ['Tau', 'Big papers'] }]));
    const id = S.addFollow(TESS.online.authorFollow({ id: 'A77', name: 'Strix Varia' }, []));
    S.setFollowKeywords(id, ['@Rest, Owl vision']);
  });
  await page.click('.search-tabs [data-sub=authors]'); await page.waitForTimeout(500);
  const row = page.locator('.view-library .logic-row', { hasText: 'Strix Varia' });
  await row.locator('.kw-concept').first().click(); await page.waitForTimeout(300);
  ok(await page.isVisible('.view-library .concept-panel') && !(await page.$('.sheet')) && !(await page.$('.view:not(.is-hidden) .bar-back')), 'Concept tapped: its keywords below the line, no sheet, no new screen');
  await page.locator('.concept-panel .label-chip', { hasText: 'Big papers' }).click();
  await page.locator('.concept-add-kw').click(); await page.waitForTimeout(200);
  const other = page.locator('.concept-drop-row').filter({ hasNotText: 'Big papers' }).first();
  const otherName = (await other.locator('.ltag').textContent()).trim();
  await other.locator('input').check();
  await page.waitForTimeout(1800);
  const rest = await page.evaluate(() => TESS.store.concepts().filter((c) => c.name === 'Rest')[0].words);
  ok(rest.indexOf('Big papers') < 0 && rest.indexOf('Tau') >= 0 && rest.indexOf(otherName) >= 0 && rest.length === 2, 'one taken out, one ticked in: ' + rest);
  await row.locator('.kw-concept').first().click(); await page.waitForTimeout(200);
  ok(!(await page.$('.concept-panel')), 'tapped again: it closes');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join('; '));
  await app.browser.close();
}

const APP = path.join(__dirname, '..', 'docs', 'app');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

async function web() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/app\/?/, '/');
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(APP, p);
    if (!file.startsWith(APP) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/app/';
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

  const desk = await browser.newContext({ viewport: { width: 900, height: 800 } });
  await desk.addInitScript(() => { window.__noTourOffer = true; });
  await desk.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 503, body: 'offline in the test' }));
  const page = await desk.newPage();
  await page.goto(base + '?open=public');
  await page.waitForSelector('.view-folders', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(500);
  ok(await page.evaluate(() => (document.querySelector('.tab.is-on') || {}).getAttribute('data-root')) === 'feed', '?open=public opens on the Public library');
  ok(!/open=/.test(page.url()), 'and the address no longer asks for it (a reload opens the Personal library)');
  await page.goto(base + '#public');
  await page.waitForSelector('.view-folders', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(500);
  ok(await page.evaluate(() => (document.querySelector('.tab.is-on') || {}).getAttribute('data-root')) === 'folders', 'an address with only #public still opens on the Personal library');

  const iphone = await browser.newContext(devices['iPhone 13']);
  await iphone.addInitScript(() => { window.__noTourOffer = true; });
  await iphone.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 503, body: 'offline in the test' }));
  const ip = await iphone.newPage();
  await ip.goto(base);
  await ip.waitForSelector('.view-folders', { timeout: 20000 });
  const small = await ip.evaluate(() => {
    const specs = ['input.input', 'input.search-input', 'textarea.input', 'textarea.input.panel-note', 'textarea.input.is-serif.pv-note-input', 'textarea.input.import-area',
      'input.input.org-chip-edit', 'textarea.input.ai-prompt', 'textarea.input.ai-guide', 'textarea.input.dev-invite-box', 'textarea.msg-input', 'select.input'];
    return specs.filter((spec) => {
      const p = spec.split('.'), el = document.createElement(p[0]);
      p.slice(1).forEach((c) => el.classList.add(c));
      document.body.appendChild(el);
      const size = parseFloat(getComputedStyle(el).fontSize);
      el.remove();
      return size < 16;
    });
  });
  ok(!small.length, 'on an iPhone every text field is at least 16px (under: ' + small.join(', ') + ')');
  await browser.close();
  server.close();
}

async function notices() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  // ---- the Public library: corrections and withdrawals last, in a box of their own; a withdrawal in red
  await page.evaluate(() => {
    const S = TESS.store, A = window.Android;
    const fid = S.addFollow({ kind: 'journal', label: 'Nature', oa: 'filter=primary_location.source.id:S1' }); S.setReadsAll(fid, true); const f = { id: fid };
    const add = (n, title, type) => A.dbExec('INSERT INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, 0)', JSON.stringify([f.id, 'doi:10.7777/n' + n, 'openalex',
      JSON.stringify({ id: 'https://openalex.org/WN' + n, doi: 'https://doi.org/10.7777/n' + n, display_name: title, type: type, publication_year: 2026, publication_date: '2026-12-11',
        authorships: [{ author: { id: 'A1', display_name: 'Reader 1' }, author_position: 'first' }], primary_location: { source: { display_name: 'Nature' } }, abstract: 'Sleep' }), '2026-12-11', Date.now() + n]));
    add(1, 'Author Correction: Sleep spindles in owls', 'erratum');
    add(2, 'Retraction Note: Sleep and the barn owl', 'retraction');
    add(3, 'Sleep spindles in barn owls', 'article'); add(4, 'Tau seeds in owls', 'article');
  });
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=feed]'); await page.waitForTimeout(900);
  for (let k = 0; k < 12 && !(await page.$('.view-feed .notice-part')); k++) { await page.evaluate(() => { const b = document.querySelector('.view-feed .view-body'); b.scrollTop = b.scrollHeight; b.dispatchEvent(new Event('scroll')); }); await page.waitForTimeout(400); }
  const boxes = await page.$$eval('.view-feed .view-body .shelf-box .shelf-name', (n) => n.map((x) => x.textContent));
  const topTitles = await page.$$eval('.view-feed .view-body > .pcard .pcard-title', (n) => n.slice(0, 40).map((x) => x.textContent));
  ok(!topTitles.some((t) => /Correction|Retraction/.test(t)), 'no notice among the papers');
  ok(boxes[boxes.length - 1] === 'Corrections and notices', 'notices in their own box, last: ' + boxes);
  ok(await page.$eval('.view-feed .notice-part .shelf-cite.is-withdrawn', (e) => getComputedStyle(e).color) !== await page.$eval('.view-feed .notice-part .shelf-cite:not(.is-withdrawn)', (e) => getComputedStyle(e).color), 'the withdrawal in red');
  // ---- a paper swiped right (saved, green): its pen edits the copy in the Personal library; Share without a box
  await page.evaluate(() => { const b = document.querySelector('.view-feed .view-body'); b.scrollTop = 0; });
  const head = page.locator('.view-feed .view-body > .pcard', { hasText: 'Sleep spindles in barn owls' }).locator('.pcard-head');
  const bb = await head.boundingBox();
  await page.mouse.move(bb.x + 20, bb.y + 20); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(bb.x + 20 + 16 * i, bb.y + 20);
  await page.mouse.up(); await page.waitForTimeout(500);
  const saved = page.locator('.view-feed .pcard.is-copied', { hasText: 'Sleep spindles in barn owls' });
  ok(await saved.locator('.pcard-copied .panel-edit').count() === 1, 'saved: the pen on its green line');
  ok(await saved.locator('.copied-share').evaluate((b) => getComputedStyle(b).borderTopWidth === '0px'), 'and Share without a box round it');
  await saved.locator('.pcard-copied .panel-edit').click(); await page.waitForTimeout(500);
  ok(await page.isVisible('.view:not(.is-hidden) .bar-title') && /Edit/i.test(await page.textContent('.view:not(.is-hidden) .bar-title')), 'the pen opens the paper\u2019s form (its copy in your library)');
  await page.evaluate(() => TESS.views.back()); await page.waitForTimeout(400);
  // ---- boxes view: this update's new papers together first, in a yellow box
  await page.click('.view-feed .feed-boxes'); await page.waitForTimeout(600);
  const firstBox = await page.$eval('.view-feed .view-body .shelf-box .shelf-name', (n) => n.textContent).catch(() => '');
  ok(firstBox === 'New', 'boxes: the new papers first, in a box of their own: ' + firstBox);
  await page.click('.view-feed .feed-boxes'); await page.waitForTimeout(300);
  ok(!app.errors.length, 'no page errors: ' + app.errors.join('; '));
  await app.browser.close();
}

async function conceptChanges() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model;
    S.importRefs([M.normalizeRef({ type: 'article', title: 'A', doi: '10.1/a', tags: ['Sleep', 'Memory', 'Tau', 'Glia'] })]);
    S.setConcepts([{ name: 'Tumour', words: ['Tau'] }, { name: 'Rest', words: ['Sleep'] }, { name: 'Memory group', words: ['Memory'] }]);
    const id = S.addFollow({ kind: 'journal', label: 'Brain', oa: 'filter=primary_location.source.id:S9' });
    S.setFollowKeywords(id, ['@Tumor, Glia', '@Rest', '@Memory group, @Rest']);   // Tumor: the other spelling
  });
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(600);
  const chip = (name) => page.locator('.view-library .concept-chip', { hasText: name });
  // a Concept tapped: its list right under it, the chips after it below the list
  await chip('Tumour').click(); await page.waitForTimeout(200);
  ok(await page.$eval('.view-library .org-concept-drop', (d) => d.parentNode.classList.contains('concept-cloud') && d.previousElementSibling.textContent.indexOf('Tumour') >= 0), 'a Concept tapped: its list right under its chip');
  ok(await page.evaluate(() => { const d = document.querySelector('.org-concept-drop'), r = [...document.querySelectorAll('.concept-chip')].find((c) => /Rest/.test(c.textContent)); return r.getBoundingClientRect().top >= d.getBoundingClientRect().bottom - 1; }), 'the chips after it move below the list');
  await page.locator('.org-concept-drop .btn-quiet', { hasText: 'Cancel' }).click(); await page.waitForTimeout(150);
  async function nameIt(v) { await page.fill('.overlay-dialog input', v); await page.click('.overlay-dialog .btn-primary'); await page.waitForTimeout(250); }
  // rename Tumour to Growth (held to choose it, then Rename beside the search box)
  await chip('Tumour').dispatchEvent('contextmenu'); await page.waitForTimeout(150);
  await page.click('.org-sel-tool.is-rename'); await nameIt('Growth');
  // merge Rest and Memory group into a new name
  await chip('Rest').dispatchEvent('contextmenu'); await page.waitForTimeout(150);
  await chip('Memory group').click(); await page.waitForTimeout(150);
  ok(await page.$eval('.org-sel-tool.is-merge', (b) => !b.disabled) && await page.$eval('.org-sel-tool.is-rename', (b) => b.disabled), 'two Concepts chosen: Merge, not Rename');
  await page.click('.org-sel-tool.is-merge'); await nameIt('Rest and memory');
  await page.click('.view-library .org-inline-apply button'); await page.waitForTimeout(300);
  await page.click('.overlay-dialog .dialog-buttons .btn-primary'); await page.waitForTimeout(700);
  let st = await page.evaluate(() => ({ cs: TESS.store.concepts().map((c) => c.name + ':' + c.words.join('+')).sort(), kw: TESS.store.follows()[0].keywords, tags: TESS.store.tagCounts().map((t) => t.tag) }));
  ok(st.cs.join('|') === 'Growth:Tau|Rest and memory:Sleep+Memory', 'renamed, and merged with both their keywords: ' + st.cs);
  ok(st.kw[0] === '@Growth, Glia', 'the logic follows the rename, whatever its spelling there (Tumor): ' + st.kw[0]);
  ok(st.kw.length === 2 && st.kw[1] === '@Rest and memory', 'and the merge: a group holding both holds it once, and the same group twice is kept once: ' + st.kw.slice(1));
  ok(st.tags.indexOf('Growth') >= 0 && st.tags.indexOf('Rest and memory') >= 0, 'the new names are keywords too');
  // delete a Concept the logic still uses: done, and said
  await chip('Growth').dispatchEvent('contextmenu'); await page.waitForTimeout(150);
  await page.click('.org-sel-tool.is-delete'); await page.waitForTimeout(150);
  await page.click('.view-library .org-inline-apply button'); await page.waitForTimeout(300);
  await page.click('.overlay-dialog .dialog-buttons .btn-primary'); await page.waitForTimeout(400);
  const toast = await page.textContent('.toast').catch(() => '');
  st = await page.evaluate(() => TESS.store.concepts().map((c) => c.name));
  ok(st.indexOf('Growth') < 0 && /matches nothing now/.test(toast), 'deleted; the search logic that used it is pointed out: ' + toast);
  ok(!app.errors.length, 'no page errors: ' + app.errors.join('; '));
  await app.browser.close();
}

async function networkInPublic() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model, A = window.Android;
    S.importRefs([['Alba, Tyto', 'Strix, Bubo'], ['Strix, Bubo', 'Noctua, Athene'], ['Alba, Tyto', 'Noctua, Athene'], ['Alba, Tyto', 'Strix, Bubo', 'Noctua, Athene']]
      .map((a, i) => M.normalizeRef({ type: 'article', title: 'Owls ' + i, doi: '10.2/o' + i, year: 2024, authors: a, tags: ['Owls'] })));
    S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A2', keywords: [] });
    const fid = S.addFollow({ kind: 'journal', label: 'Nature', oa: 'filter=primary_location.source.id:S1' }); S.setReadsAll(fid, true);
    const add = (n, title, who) => A.dbExec('INSERT INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, 1)', JSON.stringify([fid, 'doi:10.3/p' + n, 'openalex',
      JSON.stringify({ id: 'https://openalex.org/WP' + n, doi: 'https://doi.org/10.3/p' + n, display_name: title, type: 'article', publication_year: 2026, publication_date: '2026-12-10',
        authorships: who.map((x, i) => ({ author: { id: 'AX' + n + i, display_name: x }, author_position: i ? 'last' : 'first' })), primary_location: { source: { display_name: 'Nature' } } }), '2026-12-10', Date.now() - n]));
    add(1, 'Strix writes about owls', ['Bubo Strix', 'Someone Else']);
    add(2, 'A paper by nobody here', ['Someone Else']);
  });
  // the reading network: this network for the Public library
  await page.click('.view-folders .ribbon-menu'); await page.waitForTimeout(300);
  await page.locator('.action', { hasText: 'Reading network' }).click(); await page.waitForTimeout(900);
  await page.click('.rg-use'); await page.waitForTimeout(300);
  ok(/Public library/.test(await page.textContent('.rg-use')) && await page.evaluate(() => !!TESS.store.getMeta('public_network', '')), 'Use this network in the Public library: chosen, kept on this device');
  await page.evaluate(() => TESS.views.back()); await page.waitForTimeout(300);
  await page.click('.tab[data-root=feed]'); await page.waitForTimeout(900);
  ok(await page.isVisible('.view-feed .feed-net-btn'), 'the Public library: a network button beside the search');
  await page.click('.view-feed .feed-net-btn'); await page.waitForTimeout(600);
  ok(await page.isVisible('.view-feed .feed-net-graph') && !(await page.$$eval('.view-feed .labels-top .label-chip', (n) => n.filter((x) => x.offsetParent).length)), 'tapped: the network in place of the chips');
  ok(await page.evaluate(() => { const f = document.querySelector('.view-feed .fold-handle'); const s = f && f.querySelectorAll('.lib-span'); return s && s.length === 2 && getComputedStyle(s[0]).display === 'none' && getComputedStyle(s[1]).display !== 'none'; }), 'the topic slider gone, the timeline kept');
  const red = await page.$$eval('.view-feed .feed-net-node.has-papers text', (n) => n.map((x) => x.textContent));
  ok(red.join() === 'Strix', 'the authors with papers here in red: ' + red);
  await page.locator('.view-feed .feed-net-node.has-papers').first().click(); await page.waitForTimeout(500);
  const titles = await page.$$eval('.view-feed .view-body > .pcard .pcard-title', (n) => n.map((x) => x.textContent));
  ok(titles.join() === 'Strix writes about owls', 'a node tapped: only their papers below (' + titles + ')');
  await page.locator('.view-feed .feed-net-node.has-papers').first().click(); await page.waitForTimeout(500);
  ok((await page.$$eval('.view-feed .view-body > .pcard', (n) => n.length)) === 2, 'tapped again: all papers back');
  await page.click('.view-feed .feed-net-btn'); await page.waitForTimeout(400);
  ok(!(await page.isVisible('.view-feed .feed-net-graph')), 'the button again: the chips back');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join('; '));
  await app.browser.close();
}

// the pen's form: keywords and Concepts as in the Search logic's Keywords subtab, the paper's first; a chip tapped does
// not move the screen
async function editChips() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model;
    const l = [];
    for (let i = 0; i < 80; i++) l.push(M.normalizeRef({ type: 'article', title: 'Filler ' + i, doi: '10.4444/f' + i, tags: ['Aaa ' + i] }));
    l.push(M.normalizeRef({ type: 'article', title: 'Owl sight', doi: '10.4444/owl', tags: ['Vision', 'Zzz'] }));
    S.importRefs(l);
    S.setConcepts([{ name: 'Alpha', words: ['Aaa 1', 'Aaa 2'] }, { name: 'Seeing', words: ['Vision', 'Retina'] }]);
  });
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(800);
  await page.fill('.view-folders .search input', 'Owl sight').catch(() => {});
  await page.waitForTimeout(600);
  await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).first().locator('.pcard-edit').click();
  await page.waitForTimeout(600);
  const kws = await page.$$eval('.edit-tag-cloud > .label-chip:not(.label-add):not(.kw-offer)', (n) => n.map((c) => c.textContent + (c.classList.contains('is-on') ? '*' : '')));
  ok(kws[0] === 'Vision*' && kws[1] === 'Zzz*', 'the paper\'s keywords first, chosen: ' + kws.slice(0, 3).join(', '));
  ok(await page.isVisible('.edit-tag-cloud .label-add'), 'New keyword at the end, as in the Keywords subtab');
  const cs = await page.$$eval('.edit-concepts .concept-chip .concept-name', (n) => n.map((c) => c.textContent));
  ok(cs[0] === 'Seeing', 'the paper\'s Concept first: ' + cs.join(', '));
  // scrolled down, a keyword tapped: the screen stays
  const chip = page.locator('.edit-tag-cloud .label-chip', { hasText: /^Aaa 70$/ });
  await chip.scrollIntoViewIfNeeded();
  const top = async () => Math.round((await chip.boundingBox()).y);
  const y0 = await top();
  await chip.click(); await page.waitForTimeout(300);
  ok(Math.abs((await top()) - y0) < 2, 'a tapped chip stays where it was: ' + y0 + ' ' + (await top()));
  // a Concept tapped: its keywords under it, ticked where the paper has them
  await page.locator('.edit-concepts .concept-chip', { hasText: 'Seeing' }).click(); await page.waitForTimeout(300);
  const rows = await page.$$eval('.edit-concepts .concept-drop-row', (n) => n.map((r) => r.textContent.trim() + (r.querySelector('input').checked ? '*' : '')));
  ok(/^Vision\d*\*$/.test(rows[0]) && /Retina/.test(rows[1]) && !/\*/.test(rows[1]), 'its keywords, the paper\'s ticked first: ' + rows.join(', '));
  await page.locator('.edit-concepts .concept-drop-row', { hasText: 'Retina' }).locator('input').check(); await page.waitForTimeout(200);
  await page.fill('.edit-concepts .concept-drop-add input', 'Optic nerve'); await page.click('.edit-concepts .concept-drop-add .org-kw-ok'); await page.waitForTimeout(200);
  await page.click('.footer-bar .btn'); await page.waitForTimeout(500);
  const r = await page.evaluate(() => TESS.store.all({}).find((x) => x.doi === '10.4444/owl'));
  ok(['Vision', 'Zzz', 'Aaa 70', 'Retina', 'Optic nerve'].every((t) => r.tags.indexOf(t) >= 0), 'saved: ' + r.tags.join(', '));
  ok(await page.evaluate(() => TESS.store.concepts().find((c) => c.name === 'Seeing').words.indexOf('Optic nerve') >= 0), 'the typed keyword joined the Concept');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
}

// two chosen papers, a preprint and one that is not: Join makes them one paper
async function joinChosen() {
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'preprint', title: 'Tau spreads in mice (preprint)', doi: '10.1101/2024.01.01.111', journal: 'bioRxiv', year: 2024, authors: ['Strix, B'], tags: ['Tau'], notes: 'Early version.' });
    S.insert({ type: 'article', title: 'Tau spread in the mouse brain', doi: '10.4444/tau', journal: 'Neuron', year: 2025, authors: ['Strix, B'], tags: ['Spread'] });
    S.insert({ type: 'article', title: 'Owl sight in low light', doi: '10.4444/owl', journal: 'Brain', year: 2024, authors: ['Noctua, A'], tags: ['Vision'] });
  });
  await page.click('.tab[data-root=library]'); await page.waitForTimeout(300); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(800);
  if (!(await page.isVisible('.view-folders .pcard'))) { await page.click('.view-folders .feed-boxes'); await page.waitForTimeout(600); }
  const card = (t) => page.locator('.view-folders .pcard', { hasText: t }).first();
  async function hold(t) {
    await card(t).scrollIntoViewIfNeeded();
    const b = await card(t).locator('.pcard-head').boundingBox();
    await page.mouse.move(b.x + 30, b.y + 15); await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up(); await page.waitForTimeout(400);
  }
  await hold('Tau spread in the mouse');
  ok(!(await page.isVisible('.pick-bar .pick-join')), 'one chosen: no Join');
  await card('Owl sight').locator('.pcard-head').click(); await page.waitForTimeout(300);
  ok(!(await page.isVisible('.pick-bar .pick-join')), 'two papers, neither a preprint: no Join');
  await card('Owl sight').locator('.pcard-head').click(); await page.waitForTimeout(300);
  await card('Tau spreads in mice').locator('.pcard-head').click(); await page.waitForTimeout(300);
  ok(await page.isVisible('.pick-bar .pick-join'), 'a preprint and a paper chosen: Join');
  await page.click('.pick-bar .pick-join'); await page.waitForTimeout(300);
  await page.locator('.overlay-dialog button', { hasText: /^Join$/ }).click(); await page.waitForTimeout(500);
  const refs = await page.evaluate(() => TESS.store.all({}).filter((r) => /Tau/.test(r.title)));
  ok(refs.length === 1, 'one paper left: ' + refs.map((r) => r.title).join(' | '));
  const r = refs[0] || {};
  ok(r.doi === '10.4444/tau' && r.journal === 'Neuron', 'the journal version kept: ' + r.doi + ' ' + r.journal);
  ok(['Tau', 'Spread'].every((t) => (r.tags || []).indexOf(t) >= 0) && /Early version/.test(r.notes || ''), 'keywords and note of both: ' + (r.tags || []).join(', '));
  ok(!(await page.$('.view-folders.is-picking')), 'choosing ended');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
}

(async () => {
  await joinChosen();
  await editChips();
  await phone();
  await networkInPublic();
  await notices();
  await conceptChanges();
  await web();
  console.log('review-fixes: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

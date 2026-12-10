/*
 * A new install (or a new device) signing in to an account: the network switch, library sharing and messages come from
 * the account as they were set before, not from the starting values.
 * Run: node web-tests/account-sync.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

// as the server: the membership check gives only name, route, institute and papers
const NET = `window.__netFn = {
  status: function (b, net) { var m = net.members[net.session.user];
    return [200, { email: net.session.email, member: { name: m.name, route: m.route, affiliation: m.affiliation || null, pmids: m.pmids }, terms: { version: '2026-12-09', accepted: true } }]; }
};`;

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
// a journal's page with no DOI in its link: the DOI is in its citation tags (and a cited paper's DOI in its text)
const PAGE = '<html><head><title>A paper</title><meta name="citation_title" content="Sleep and the brain">' +
  '<meta name="citation_doi" content="10.5555/page.42"></head><body>See https://doi.org/10.9999/cited.1</body></html>';
const CSL = JSON.stringify({ type: 'article-journal', title: 'Sleep and the brain', DOI: '10.5555/page.42', 'container-title': 'Brain Journal',
  author: [{ family: 'Owner', given: 'Owen' }], issued: { 'date-parts': [[2026, 5, 1]] } });

(async () => {
  const app = await openApp({ http: { 'journal.example.org/articles/42': { status: 200, body: PAGE }, '10.5555/page.42': { status: 200, body: CSL } }, stayHome: true, cloud: { code: '123456',
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true, network_off: false, library_share: 'followers', photo: PHOTO },
      'u-owen': { name: 'Owen Owner', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true },
      'u-dee': { name: 'Dee Dormant', route: 'author', pmids: [], domain: 'uu.nl', network_off: true } },
    follows: [], session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } }, cloudScript: NET });
  const page = app.page;
  ok(await page.evaluate(() => !TESS.store.getMeta('people_member', '')), 'a new install: no profile kept here');
  await page.click('.tab[data-root=network]'); await wait(1500);
  const dlg = await page.textContent('.dialog, .sheet').catch(() => '');
  ok(/network is active/.test(dlg || ''), 'the welcome says the network is active, as the account has it');
  await page.keyboard.press('Escape'); await wait(300);
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'followers', 'library sharing from the account: followers');
  ok(await page.evaluate(() => JSON.parse(TESS.store.getMeta('people_member', '{}')).network_off === false), 'the network switch from the account: on');
  ok(await page.evaluate(() => JSON.parse(TESS.store.getMeta('people_member', '{}')).messages_on === true), 'messages from the account: on');
  const text = await page.textContent('.view-network');
  ok(/Tesseract network is active/.test(text), 'the Profile shows the network switch on');
  ok(await page.$('.view-network .net-toggle.is-on .switch-track .switch-knob'), 'on: a small switch, on');

  // photos are off for now: your tesseract where a photo would be, in colour while the network is on
  ok(!(await page.$('.view-network .profile-photo img')), 'no photo shown, though the account has one');
  ok(!(await page.$('.view-network .profile-photo-edit')), 'and none to choose');
  ok(await page.$('.view-network .profile-photo canvas.net-cube'), 'your tesseract in its place');
  const tint = () => page.$eval('.view-network .profile-photo canvas.net-cube', (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let r = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; b += d[i + 2]; }
    return b > r * 1.3 ? 'colour' : 'grey'; });
  ok(await tint() === 'colour', 'in colour: the network is on');
  await page.click('.view-network .net-toggle'); await wait(1800);
  ok(await page.$('.view-network .net-toggle:not(.is-on)') && /deactivated/.test(await page.textContent('.view-network .net-toggle')), 'switched off');
  ok(await tint() === 'grey', 'the tesseract turned grey');
  await page.click('.view-network .net-toggle'); await wait(1800);
  ok(await tint() === 'colour', 'switched on again: in colour');

  // the authors you read: a small tesseract before those with an active Tesseract account; Notify me on a line below
  await page.evaluate(() => { const S = TESS.store;
    ['Owen Owner', 'Dee Dormant', 'Zed Nobody'].forEach((n) => S.addFollow({ kind: 'author', label: n, oa: '', keywords: [] }));
    S.setFollowOption(S.findFollow('author', 'Owen Owner'), 'notify', true); });
  await page.click('.tab[data-root=library]'); await wait(400);
  await page.click('.view-library .search-tabs button[data-sub=authors]'); await wait(1500);
  const row = (n) => page.locator('.view-library .logic-row', { hasText: n });
  ok(await row('Owen Owner').locator('.logic-name .logic-net').count() === 1, 'Owen Owner (active on Tesseract): the tesseract before the name');
  ok(await row('Dee Dormant').locator('.logic-net').count() === 0, 'Dee Dormant (network off): none');
  ok(await row('Zed Nobody').locator('.logic-net').count() === 0, 'not on Tesseract: none');
  ok((await row('Owen Owner').locator('.logic-notify').textContent()) === '\ud83d\udd14 Notify me', 'Notify me with the bell, without brackets');
  ok(await row('Owen Owner').locator('.logic-notify').evaluate((x) => !x.closest('.logic-name') && x.getBoundingClientRect().top >= x.parentNode.querySelector('.logic-name').getBoundingClientRect().bottom - 1), 'on a line below the name');

  // the search boxes: a word or two
  const holders = await page.$$eval('.search-input', (xs) => xs.map((x) => x.placeholder).filter(Boolean));
  ok(holders.length >= 3 && holders.every((t) => t.split(/\s+/).length <= 3), 'search boxes of three words at most: ' + holders.join(' | '));

  // a web page shared from another app: the paper's DOI from its citation tags (not the DOI it cites), then the paper
  await page.click('.tab[data-root=folders]'); await wait(300);
  await page.evaluate(() => window.Android.__push({ type: 'text', name: '', subject: 'Sleep and the brain', text: 'https://journal.example.org/articles/42' }));
  await wait(1800);
  const dois = await page.evaluate(() => TESS.store.all().map((r) => r.doi));
  ok(dois.indexOf('10.5555/page.42') >= 0, 'shared link: the paper added by the DOI on its page');
  ok(dois.indexOf('10.9999/cited.1') < 0, 'not the DOI it cites');
  ok(!/No DOI/.test(await page.textContent('body')), 'no No DOI window');

  // the Private library's chips: all off at first and every paper shown; a tap shows only that chip's papers (and those
  // of the chips switched on with it); a page's name switches all of its chips on, then all off again
  await page.evaluate(() => { const M = TESS.model; TESS.store.importRefs([
    M.normalizeRef({ type: 'article', title: 'A paper on memory only', doi: '10.4444/m1', year: 2026, journal: 'Neuron', authors: ['Muller, A.'], tags: ['Memory'] }),
    M.normalizeRef({ type: 'article', title: 'A paper on spindles only', doi: '10.4444/m2', year: 2022, journal: 'Sleep', authors: ['Muller, A.'], tags: ['Spindles'] }),
    M.normalizeRef({ type: 'article', title: 'A paper by Berg in Sleep', doi: '10.4444/b1', year: 2021, journal: 'Sleep', authors: ['Berg, K.'], tags: ['Spindles', 'Memory'] })]); });
  // the shared paper's page is open: back to the libraries
  for (let i = 0; i < 3 && !(await page.isVisible('.tab[data-root=folders]')); i++) { await page.locator('button[aria-label=Back]:visible').first().click().catch(() => {}); await wait(400); }
  await page.click('.tab[data-root=network]'); await wait(300); await page.click('.tab[data-root=folders]'); await wait(600);
  if (await page.$('.view-folders .feed-boxes[data-icon=groups]')) { await page.click('.view-folders .feed-boxes'); await wait(500); }   // one by one
  const shown = async () => (await page.textContent('.view-folders .view-body')) || '';
  const chip = (pg, n) => page.locator('.view-folders .kw-page' + pg + ' .label-chip', { hasText: n }).first();
  const isOn = (pg, n) => chip(pg, n).evaluate((c) => c.classList.contains('is-on'));
  const tap = async (pg, n) => { await chip(pg, n).evaluate((c) => c.click()); await wait(400); };
  const toPage = async (pg) => { await page.evaluate((i) => { const p = document.querySelector('.view-folders .kw-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = p.children[i].offsetLeft - p.children[0].offsetLeft; p.dispatchEvent(new Event('scroll')); }, pg - 1); await wait(700); };
  const all3 = async () => { const t = await shown(); return /memory only/.test(t) && /spindles only/.test(t) && /by Berg/.test(t); };
  ok(!(await isOn(2, 'Memory')) && !(await isOn(2, 'Spindles')), 'Private library: every chip off at first');
  ok(await all3(), 'and every paper shown');
  ok(await page.$eval('.view-folders .lib-span-tick.is-on', (b) => b.textContent) === 'All', 'the timeline at All');
  await tap(2, 'Memory');
  ok(await isOn(2, 'Memory'), 'a chip tapped: on');
  ok(/memory only/.test(await shown()) && /by Berg/.test(await shown()) && !/spindles only/.test(await shown()), 'only its papers');
  await tap(2, 'Memory');
  ok(!(await isOn(2, 'Memory')) && await all3(), 'tapped again: off, every paper back');
  // the small square at the right of a page's name: a cross while its chips are on; tapped, they go off (empty
  // square); tapped again, the same chips back; not after a chip tapped; hidden when nothing is on or to bring back
  const sq = (pg) => page.$eval('.view-folders .kw-page' + pg + ' .kw-head .filter-box', (b) => b.hidden || b.classList.contains('is-idle') ? 'hidden' : b.classList.contains('is-on') ? 'cross' : 'empty');
  const head = async (pg) => { await page.locator('.view-folders .kw-page' + pg + ' .kw-head .filter-box').evaluate((b) => b.click()); await wait(400); };
  ok(await sq(2) === 'hidden', 'no chip on: no square');
  await tap(2, 'Memory');
  ok(await sq(2) === 'cross' && await sq(3) === 'hidden', 'a chip on: a cross in its page\u2019s square, none on the others');
  await head(2);
  ok(!(await isOn(2, 'Memory')) && await all3(), 'the square tapped: all its chips off, every paper');
  ok(await sq(2) === 'empty', 'the square empty');
  await head(2);
  ok(await isOn(2, 'Memory') && !(await isOn(2, 'Spindles')) && !/spindles only/.test(await shown()), 'tapped again: Memory back on, as before');
  ok(await sq(2) === 'cross', 'the cross back');
  await head(2);
  await tap(2, 'Spindles');
  ok(await sq(2) === 'cross', 'a chip tapped after: the cross again');
  await tap(2, 'Spindles');
  ok(await sq(2) === 'hidden' && await all3(), 'no chip on and nothing to bring back: no square');
  ok(!(await page.isVisible('.view-folders .labels-clear')), 'no X beside the search');

  ok(await page.$eval('.view-folders .star-pick:not(.lib-pick)', (b) => b.querySelector('.star-all').textContent) === 'All', 'the stars button says All');

  // one page filters at a time; swiped to another, its chips all show off; a chip tapped there drops the other filter
  await toPage(3);
  await tap(3, 'Sleep');
  const only = async (re, not) => { const t = await shown(); return re.every((r) => r.test(t)) && not.every((r) => !r.test(t)); };
  ok(await only([/spindles only/, /by Berg/], [/memory only/]), 'journal Sleep on: only its papers');
  await toPage(2);
  const dashed = () => page.$$eval('.view-folders .label-chip', (n) => n.filter((c) => getComputedStyle(c).borderTopStyle === 'dashed').length);
  ok(!(await isOn(2, 'Spindles')) && !(await isOn(2, 'Memory')) && await sq(2) === 'hidden', 'swiped to Keywords: every chip off, no square');
  ok(await dashed() === 0, 'no dashed chip anywhere');
  ok(await only([/spindles only/, /by Berg/], [/memory only/]), 'the papers as they were');
  await tap(2, 'Memory');
  ok(await isOn(2, 'Memory') && !(await isOn(2, 'Spindles')), 'Memory tapped: on alone');
  ok(await only([/memory only/, /by Berg/], [/spindles only/]), 'Sleep dropped: only Memory\u2019s papers');
  await toPage(3);
  ok(!(await isOn(3, 'Sleep')) && await sq(3) === 'hidden', 'swiped back to Journals: Sleep off');
  // the timeline narrows the page that filters, without changing its chips
  await toPage(2);
  await page.locator('.view-folders .lib-span-tick', { hasText: '2 y' }).evaluate((b) => b.click()); await wait(500);
  ok(await only([/memory only/], [/spindles only/, /by Berg/]), 'last 2 years: only the 2026 Memory paper');
  ok(await isOn(2, 'Memory') && await dashed() === 0, 'Memory still on, solid');
  await page.locator('.view-folders .lib-span-tick', { hasText: 'All' }).evaluate((b) => b.click()); await wait(500);
  await head(2);
  ok(await all3(), 'the square: every paper');

  ok(!app.errors.length, 'no errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('account-sync: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

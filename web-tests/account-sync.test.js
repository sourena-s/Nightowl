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
  ok(await page.$('.view-network .net-toggle.is-on canvas.net-cube'), 'on: the turning tesseract instead of a tick');

  // removing your photo: the tesseract again, without a frame
  ok(await page.$('.view-network .profile-photo.is-mine .avatar img'), 'your photo shows');
  await page.click('.view-network .profile-photo.is-mine'); await wait(300);
  await page.locator('.sheet .action', { hasText: 'Remove photo' }).click(); await wait(700);
  ok(!(await page.$('.view-network .profile-photo.is-mine .avatar img')), 'photo removed: no photo');
  ok(await page.$('.view-network .profile-photo.is-mine .tesseract-face'), 'the tesseract again');
  ok(await page.$eval('.view-network .profile-photo.is-mine', (x) => x.classList.contains('is-placeholder') && getComputedStyle(x).boxShadow === 'none'), 'without a frame');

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

  // the Private library's chips work as the Public library's: all on at first, a tap hides that chip's papers, and
  // a page's name switches all of its chips off, then all on again
  await page.evaluate(() => { const M = TESS.model; TESS.store.importRefs([
    M.normalizeRef({ type: 'article', title: 'A paper on memory only', doi: '10.4444/m1', year: 2023, journal: 'Neuron', authors: ['Muller, A.'], tags: ['Memory'] }),
    M.normalizeRef({ type: 'article', title: 'A paper on spindles only', doi: '10.4444/m2', year: 2022, journal: 'Sleep', authors: ['Muller, A.'], tags: ['Spindles'] })]); });
  // the shared paper's page is open: back to the libraries
  for (let i = 0; i < 3 && !(await page.isVisible('.tab[data-root=folders]')); i++) { await page.locator('button[aria-label=Back]:visible').first().click().catch(() => {}); await wait(400); }
  await page.click('.tab[data-root=folders]'); await wait(600);
  if (await page.$('.view-folders .feed-boxes[data-icon=groups]')) { await page.click('.view-folders .feed-boxes'); await wait(500); }   // one by one
  const kwChip = (n) => page.locator('.view-folders .kw-page2 .label-chip', { hasText: n });
  const shown = async () => (await page.textContent('.view-folders .view-body')) || '';
  ok(await kwChip('Memory').evaluate((c) => c.classList.contains('is-on')) && await kwChip('Spindles').evaluate((c) => c.classList.contains('is-on')), 'Private library: every chip on at first');
  await kwChip('Memory').evaluate((c) => c.click()); await wait(400);
  ok(!/memory only/.test(await shown()) && /spindles only/.test(await shown()), 'a chip tapped: its papers hidden, the rest stay');
  ok(!(await kwChip('Memory').evaluate((c) => c.classList.contains('is-on'))), 'and the chip is off');
  await page.locator('.view-folders .kw-page2 .kw-head').evaluate((b) => b.click()); await wait(400);
  ok(!/memory only|spindles only/.test(await shown()), 'Keywords tapped: all its chips off');
  await page.locator('.view-folders .kw-page2 .kw-head').evaluate((b) => b.click()); await wait(400);
  ok(/memory only/.test(await shown()) && /spindles only/.test(await shown()), 'tapped again: all on');

  // the other pages' chips follow once their page is shown: a journal switched off switches off a keyword whose
  // papers are all in it (Spindles: both in Sleep), not one with a paper still shown (Memory: Neuron); switched on
  // again, it comes back on
  await page.evaluate(() => { const M = TESS.model; TESS.store.importRefs([
    M.normalizeRef({ type: 'article', title: 'A paper by Berg in Sleep', doi: '10.4444/b1', year: 2021, journal: 'Sleep', authors: ['Berg, K.'], tags: ['Spindles', 'Memory'] })]); });
  await page.click('.tab[data-root=network]'); await wait(300); await page.click('.tab[data-root=folders]'); await wait(600);
  const chip = (pg, n) => page.locator('.view-folders .kw-page' + pg + ' .label-chip', { hasText: n }).first();
  const isOn = (pg, n) => chip(pg, n).evaluate((c) => c.classList.contains('is-on'));
  const toPage = async (pg) => { await page.evaluate((i) => { const p = document.querySelector('.view-folders .kw-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = p.children[i].offsetLeft - p.children[0].offsetLeft; p.dispatchEvent(new Event('scroll')); }, pg - 1); await wait(700); };
  await toPage(3);
  await chip(3, 'Sleep').evaluate((c) => c.click()); await wait(400);
  ok(/memory only/.test(await shown()) && !/by Berg|spindles only/.test(await shown()), 'journal Sleep off: its papers hidden');
  ok(await isOn(2, 'Spindles'), 'Keywords not shown yet: left as they were (worked out on the swipe)');
  await toPage(2);
  ok(!(await isOn(2, 'Spindles')), 'swiped to Keywords: Spindles (every paper in Sleep) follows, off');
  ok(await isOn(2, 'Memory'), 'Memory (a paper in Neuron still shown) stays on');
  await toPage(3);
  await chip(3, 'Sleep').evaluate((c) => c.click()); await wait(400);
  await toPage(2);
  ok(await isOn(2, 'Spindles'), 'Sleep on again: Spindles follows, on');
  ok(/by Berg/.test(await shown()) && /spindles only/.test(await shown()) && /memory only/.test(await shown()), 'and every paper is back');

  ok(!app.errors.length, 'no errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('account-sync: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

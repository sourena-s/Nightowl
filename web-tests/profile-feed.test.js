/*
 * December 10: My network opens on your Profile (bio, research keywords, institute from a paper, Deactivate explained in
 * a dialog); the Public library fetches older papers only with Load more, says when you are caught up, moves papers
 * copied to the Personal library into a green group at the bottom; full titles; Share with another app; text selectable;
 * the boxes button on both libraries; the tesseract on the My network tab.
 * Run: node web-tests/profile-feed.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp, pullToRefresh } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

const ME = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: true } }]; },
  affiliation_from_paper: function (b, net) {
    if (String(b.paper) !== '111') return [404, { error: 'not_author', message: 'Your name (Ann Muller) is not among this paper\\u2019s authors.' }];
    net.members[net.session.user].affiliation = 'Department of Neurology, Erasmus MC, Rotterdam';
    return [200, { affiliation: 'Department of Neurology, Erasmus MC, Rotterdam' }];
  }
};`;
const LONG = 'A very long title about microglia, sleep and the glymphatic system that would once have been cut off after two lines with three dots at the end of it';

function oa(id, title, date, extra) {
  return JSON.stringify(Object.assign({ id: 'https://openalex.org/' + id, doi: 'https://doi.org/10.1234/' + id, display_name: title, publication_year: Number(date.slice(0, 4)), publication_date: date,
    type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Ann Muller' }, author_position: 'first' }], primary_location: { source: { display_name: 'eLife' } } }, extra || {}));
}

(async () => {
  const app = await openApp({ stayHome: true, cloud: { code: '123456', members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } },
    session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } }, cloudScript: ME });
  const page = app.page;

  // ---- the tab icon, and My network opening on Profile
  ok(await page.$$eval('.tab[data-root=network] svg circle', (n) => n.length) === 3, 'My network: three joined nodes');
  await page.click('.tab[data-root=network]'); await wait(1200);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  ok(await page.$eval('.net-tabs .is-on', (b) => b.getAttribute('data-section')) === 'profile', 'My network opens on Profile');

  // ---- the network switch: a short label, no description and no window
  ok(/^Tesseract network is (active|deactivated)$/.test(await page.textContent('.view-network .net-toggle .net-label')), 'the network switch says whether it is active');
  ok(await page.$eval('.view-network .net-toggle', (b) => b.firstElementChild.classList.contains('net-label') && b.lastElementChild.classList.contains('switch-track')), 'the switch comes after its label');
  ok(await page.$eval('.view-network .net-toggle', (b) => b.querySelector('.net-label').getBoundingClientRect().right <= b.querySelector('.switch-track').getBoundingClientRect().left), 'and is drawn after it');
  ok(!/publication record/.test(await page.textContent('.view-network .profile')), 'no description on the page');
  ok(await page.$eval('.view-network .net-toggle + .net-what', (b) => b.textContent) === '(What\u2019s this?)', "(What's this?) under the switch");
  ok(await page.$eval('.view-network .profile-top', (t) => { const a = t.querySelector('.profile-photo').getBoundingClientRect(), b = t.querySelector('.net-side').getBoundingClientRect(); return b.left >= a.right; }), 'the switch is on the right of the tesseract');
  ok(!(await page.$('.view-network .profile-security')), 'Account security is not on the profile (it is in the menu)');
  await page.click('.view-network .ribbon-menu'); await wait(300);
  const netMenu = await page.$$eval('.sheet .action-label', (n) => n.map((x) => x.textContent));
  ok(netMenu.indexOf('Account') >= 0 && netMenu.indexOf('Network server') < 0 && netMenu.indexOf('AI models and services') < 0 && netMenu.indexOf('Send your reading list') < 0 && netMenu.indexOf('Sign out') < 0, 'the network menu: Account; no server, no AI models, reading list or Sign out: ' + netMenu.join(', '));
  await page.keyboard.press('Escape'); await wait(300);
  // one menu, the same on every tab
  const menuOf = async (tab) => { await page.click('.tab[data-root=' + tab + ']'); await wait(400); await page.click('.view-' + tab + ' .ribbon-menu'); await wait(300);
    const l = await page.$$eval('.sheet .action-label', (n) => n.map((x) => x.textContent)); await page.keyboard.press('Escape'); await wait(300); return l.join('|'); };
  const mFolders = await menuOf('folders'), mFeed = await menuOf('feed'), mSearch = await menuOf('library'), mNet = await menuOf('network');
  ok(mFolders === mFeed && mFeed === mSearch && mSearch === mNet, 'the same menu on all four tabs: ' + mFolders);
  ok(/^Add papers\|Libraries\|AI services\|Export and settings\|.*Account\|.*Terms and privacy$/.test(mFolders), 'library, then AI and settings, then the network, then help: ' + mFolders);
  await page.click('.view-network .ribbon-menu'); await wait(300);
  ok(await page.$$eval('.sheet hr.action-sep', (n) => n.length) >= 3, 'lines between the groups');
  await page.keyboard.press('Escape'); await wait(300);
  await page.click('.tab[data-root=library]'); await wait(300);
  await page.click('.view-library .ribbon-menu'); await wait(300);
  ok(!/Library tools/.test(await page.textContent('.sheet')), 'the Search menu: no Library tools');
  await page.keyboard.press('Escape'); await wait(300);
  await page.click('.tab[data-root=network]'); await wait(400);
  await page.click('.view-network .net-what'); await wait(300);
  ok(/publication record/.test(await page.textContent('.overlay-dialog')), 'it opens a window explaining the network');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- bio
  await page.locator('button.profile-add', { hasText: 'Bio' }).click(); await wait(300);
  ok(!(await page.$('.overlay-dialog')) && await page.$('.profile .inline-edit textarea'), 'the bio is typed in place, no window');
  await page.fill('.profile .inline-edit textarea', 'Microglia and sleep, in mice and people.');
  await page.locator('.profile .inline-edit button', { hasText: 'Save' }).click(); await wait(700);
  ok(/Microglia and sleep, in mice and people\./.test(await page.textContent('.profile-bio')), 'the bio is under the name');
  ok(await page.$eval('.profile-bio .edit-tag', (b) => !!b.querySelector('svg') && !b.textContent.trim()), 'beside it a small edit icon');
  await page.click('.profile-bio .edit-tag'); await wait(300);
  ok(await page.$eval('.profile .inline-edit textarea', (x) => x.value) === 'Microglia and sleep, in mice and people.', 'edit: the bio in a box in place');
  await page.locator('.profile .inline-edit button', { hasText: 'Cancel' }).click(); await wait(300);
  ok(!(await page.$('.profile .inline-edit')) && await page.$('.profile-bio'), 'Cancel: the bio as it was');

  // ---- the name: a pencil; one space, one hyphen and one letter's case at most
  ok(await page.$('.profile-name .edit-tag'), 'a pencil by the name');
  ok(!/endorsed by/.test(await page.textContent('.view-network .profile')), 'no word on who endorsed whom');
  await page.click('.profile-name .edit-tag'); await wait(400);
  await page.fill('.profile .inline-edit input', 'Anna Muller');
  await page.locator('.profile .inline-edit button', { hasText: 'Save' }).click(); await wait(400);
  ok(await page.$('.profile .inline-edit') && /one hyphen/.test(await page.textContent('#toasts')), 'a letter added: refused');
  await page.fill('.profile .inline-edit input', 'Ann Mul-ler');
  await page.locator('.profile .inline-edit button', { hasText: 'Save' }).click(); await wait(600);
  ok(/Ann Mul-ler/.test(await page.textContent('.profile-name')) && await page.evaluate(() => window.Android.__net.members['u-ann'].name) === 'Ann Mul-ler', 'a hyphen added: saved');
  await page.click('.profile-name .edit-tag'); await wait(400);
  await page.fill('.profile .inline-edit input', 'Ann Muller');
  await page.locator('.profile .inline-edit button', { hasText: 'Save' }).click(); await wait(600);
  ok(/^Ann Muller/.test(await page.textContent('.profile-name')), 'back to the name from the papers');

  // ---- no research keywords on the profile
  ok(!(await page.$('.profile-keywords')) && !/Research keywords/.test(await page.textContent('.view-network .profile')), 'no research keywords on the profile');

  // ---- institute from a paper
  await page.locator('button', { hasText: 'Add your institute' }).click(); await wait(300);
  ok(/PMID 111/.test(await page.textContent('.sheet')), 'your papers are offered');
  await page.locator('.sheet .action', { hasText: 'PMID 111' }).click(); await wait(900);
  ok(/Erasmus MC/.test(await page.textContent('.profile-inst')), 'the institute from the paper is under the name');
  await page.screenshot({ path: '/tmp/profile.png' });

  // ---- Public library
  await page.evaluate(([LONG, a, b, c, r]) => {
    window.Android.__feedRows = [
      { key: 'doi:10.1234/W1', kind: 'openalex', date: '2026-12-01', raw: a },
      { key: 'doi:10.1234/W2', kind: 'openalex', date: '2026-11-20', raw: b },
      { key: 'doi:10.1234/W3', kind: 'openalex', date: '2026-11-10', raw: c },
      { key: 'doi:10.7554/elife.83769.sa2', kind: 'openalex', date: '2026-11-11', raw: r }];
    window.Android.__olderRows = [];
    var S = TESS.store;
    var id = S.addFollow({ kind: 'author', label: 'Ann Muller', oa: 'filter=author.id:A1', keywords: [] });
    S.setReadsAll(id, true);
  }, [LONG, oa('W1', LONG, '2026-12-01'), oa('W2', 'Second paper', '2026-11-20'), oa('W3', 'Third paper', '2026-11-10'),
    oa('W9', 'Author response: Tau spreads', '2026-11-11', { doi: 'https://doi.org/10.7554/eLife.83769.sa2' })]);
  await page.click('.tab[data-root=feed]'); await wait(600);
  ok(!(await page.$('.view-feed .feed-refresh')), 'no refresh button');
  await page.evaluate(() => { window.Android.__feedDelay = 900; });   // a search online takes a moment
  await pullToRefresh(page); await wait(60);
  ok(await page.$eval('.pull-refresh', (x) => x.offsetHeight) > 30, 'pulled down at the top: a space opens above the papers');
  ok(/^Searching/.test(await page.textContent('.pull-refresh')), 'saying it searches');
  const gap = await page.evaluate(() => { const c = document.querySelector('.pull-cube').getBoundingClientRect(); const f = document.querySelector('.view-feed .view-body').firstElementChild.getBoundingClientRect(); return Math.round(f.top - c.bottom); });
  ok(gap >= 3 && gap <= 12, 'the tesseract close above the first papers, not touching them: ' + gap + ' px');
  ok(await page.$('.pull-refresh canvas.pull-cube'), 'with the turning tesseract');
  await page.screenshot({ path: '/tmp/pull.png', clip: { x: 0, y: 0, width: 420, height: 320 } });
  await wait(1500);
  ok(await page.$eval('.pull-refresh', (x) => x.offsetHeight) === 0, 'closed again when the papers are in');
  await page.evaluate(() => { window.Android.__feedDelay = 0; });
  const titles = await page.$$eval('.view-feed .pcard-title', (n) => n.map((x) => x.textContent));
  ok(titles.indexOf(LONG) >= 0 && titles.length === 3, 'the papers came; the author response did not: ' + titles.length);
  const t = await page.$('.view-feed .pcard-title');
  const lines = await t.evaluate((x) => Math.round(x.getBoundingClientRect().height / parseFloat(getComputedStyle(x).lineHeight)));
  ok(lines >= 3, 'the whole title, on as many lines as it needs: ' + lines);
  ok(await t.evaluate((x) => getComputedStyle(x.closest('.pcard')).userSelect === 'text'), 'the text can be selected');
  // no older papers fetched by scrolling; Load more does
  const calls = () => page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'feedMore').length);
  await page.evaluate(() => { const b = document.querySelector('.view-feed .view-body'); b.scrollTop = b.scrollHeight; b.dispatchEvent(new Event('scroll')); });
  await wait(300);
  ok(await calls() === 0, 'scrolling to the end fetches nothing');
  ok(await page.$('.feed-load-more'), 'a Load more button');
  await page.click('.feed-load-more'); await wait(500);
  ok(await calls() === 1, 'Load more fetches older papers');
  ok(/You\u2019re all caught up/.test(await page.textContent('.view-feed')), 'nothing older: all caught up');
  // copied to the Personal library: it stays this visit; after a refresh, a green group at the bottom
  await page.evaluate(() => { const card = document.querySelector('.view-feed .pcard'); card.classList.remove('is-open'); });
  const second = page.locator('.view-feed .pcard', { hasText: 'Second paper' });
  for (let k = 0; k < 2; k++) {   // once: saved; twice: its panel
    const box = await second.boundingBox();
    await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(box.x + 30 + i * 20, box.y + 20); await wait(16); }
    await page.mouse.up(); await wait(600);
  }
  // swiped right: saved to the Personal library (and, again, its panel)
  ok(await second.evaluate((x) => x.classList.contains('is-copied')), 'swiped: copied, still in place');
  ok(!(await page.$('.moved-part')), 'no moved group during this visit');
  await pullToRefresh(page); await wait(1200);
  ok(/Moved to Personal library/.test(await page.textContent('.moved-part') || ''), 'after a refresh: the green Moved to Personal library group');
  ok(await page.$eval('.moved-part', (x) => getComputedStyle(x).borderTopColor) === 'rgb(63, 174, 106)', 'after a green line');
  ok(!(await page.$$eval('.view-feed .view-body > .pcard', (n) => n.map((x) => x.textContent))).some((t) => /Second paper/.test(t)), 'no longer among the papers above');
  await page.screenshot({ path: '/tmp/public.png' });

  // ---- a filter page's name tapped on the Keywords page: drawn again on that page at once, never Concepts for a moment
  await page.evaluate(() => { const f = document.querySelector('.view-feed .filter-fold, .view-feed .fold-toggle'); if (f && !document.querySelector('.view-feed .feed-pages')) f.click(); });
  await page.waitForSelector('.view-feed .feed-pages', { state: 'attached', timeout: 3000 }).catch(() => {});
  const jump = await page.evaluate(() => new Promise((res) => {
    const pages = document.querySelector('.view-feed .feed-pages');
    if (!pages) { res('no filters'); return; }
    // the first page after Concepts with chips to switch (Keywords, Journals or Authors)
    const at = Array.prototype.findIndex.call(pages.children, (pg, i) => i > 0 && pg.querySelector('.label-chip'));
    if (at < 0) { res('no page with chips after Concepts'); return; }
    pages.scrollLeft = pages.children[at].offsetLeft - pages.children[0].offsetLeft;
    setTimeout(() => {
      pages.children[at].querySelector('.label-chip').click();
      const now = document.querySelector('.view-feed .feed-pages');
      const want = now.children[at].offsetLeft - now.children[0].offsetLeft;
      res(now === pages ? 'not drawn again' : Math.abs(now.scrollLeft - want) <= 2 ? 'kept' : 'at ' + now.scrollLeft + ', page ' + at + ' is at ' + want);
      now.children[at].querySelector('.filter-head .filter-box').click();   // off again
    }, 300);
  }));
  ok(jump === 'kept', 'tapping a chip after Concepts: the page stays, no jump (' + jump + ')');

  // ---- chips start off, every paper shown; a tap shows only that chip's papers; the other pages follow when swiped
  // to: the Concept Sleep (only in the long title) on, the author on Authors has one paper shown of three: on, dashed
  await page.evaluate(() => TESS.store.setConcepts([{ name: 'Sleep', words: ['sleep'] }]));
  await page.click('.tab[data-root=folders]'); await wait(300); await page.click('.tab[data-root=feed]'); await wait(800);
  await page.evaluate(() => { const f = document.querySelector('.view-feed .filter-fold, .view-feed .fold-toggle'); if (f && !document.querySelector('.view-feed .feed-pages')) f.click(); });
  await wait(300);
  const fchip = (pg, n) => page.locator('.view-feed .feed-pages > :nth-child(' + pg + ') .label-chip', { hasText: n }).first();
  const fOn = (pg, n) => fchip(pg, n).evaluate((c) => c.classList.contains('is-on'));
  const fPage = async (pg) => { await page.evaluate((i) => { const p = document.querySelector('.view-feed .feed-pages'); p.style.scrollBehavior = 'auto'; p.scrollLeft = p.children[i].offsetLeft - p.children[0].offsetLeft; p.dispatchEvent(new Event('scroll')); }, pg - 1); await wait(700); };
  const fSq = (pg) => page.$eval('.view-feed .feed-pages > :nth-child(' + pg + ') .filter-head .filter-box', (b) => b.hidden || b.classList.contains('is-idle') ? 'hidden' : b.classList.contains('is-on') ? 'cross' : 'empty');
  const fHead = async (pg) => { await page.locator('.view-feed .feed-pages > :nth-child(' + pg + ') .filter-head .filter-box').evaluate((b) => b.click()); await wait(400); };
  const dashed = () => page.$$eval('.view-feed .label-chip', (n) => n.filter((c) => getComputedStyle(c).borderTopStyle === 'dashed').length);
  const cards = () => page.$$eval('.view-feed .view-body > .pcard', (n) => n.length);
  const every = await cards();
  await fPage(1);
  ok(!(await fOn(1, 'Sleep')) && await fSq(1) !== 'cross', 'Public library: the Concept Sleep off at first, no cross');
  ok(!(await page.isVisible('.view-feed .labels-clear')), 'no X beside the search');
  await fchip(1, 'Sleep').evaluate((c) => c.click()); await wait(400);
  ok(await fOn(1, 'Sleep') && await cards() === 1 && /microglia/.test(await page.textContent('.view-feed .view-body')), 'Sleep tapped: on, only its paper');
  ok(await fSq(1) === 'cross', 'a cross in the square of Concepts');
  await fPage(4);
  ok(!(await fOn(4, 'Muller')) && await dashed() === 0 && await fSq(4) === 'cross', 'swiped to Authors: Ann Muller off, nothing dashed, the cross as on every page');
  ok(await cards() === 1, 'the papers as they were');
  await fchip(4, 'Muller').evaluate((c) => c.click()); await wait(400);
  ok(await fOn(4, 'Muller') && await cards() === every, 'tapped: on, the Concept filter dropped: every paper of hers');
  await fPage(1);
  ok(!(await fOn(1, 'Sleep')) && await fSq(1) === 'cross', 'swiped to Concepts: Sleep off, the cross as on every page');
  await fPage(4);
  await fHead(4);
  ok(!(await fOn(4, 'Muller')) && await cards() === every && await fSq(4) === 'empty', 'the square tapped: off, every paper, the square empty');
  await fHead(4);
  ok(await fOn(4, 'Muller') && await fSq(4) === 'cross', 'tapped again: Ann Muller on again, the cross back');
  // the timeline narrows what the chips chose, the chips as they are
  const tick = async (t) => { await page.locator('.view-feed .lib-span-tick', { hasText: t }).first().evaluate((b) => b.click()); await wait(500); };
  await tick('1 week');
  ok(await fOn(4, 'Muller') && await dashed() === 0, 'last week: Ann Muller still on, solid');
  await tick('All');
  await fHead(4);
  ok(await cards() === every && !(await fOn(4, 'Muller')), 'cleared: every paper');

  // ---- the boxes button: a new icon, also in the Personal library
  ok(await page.$('.view-feed .feed-boxes'), 'the boxes button in the Public library');
  await page.click('.tab[data-root=folders]'); await wait(600);
  ok(await page.$('.view-folders .feed-boxes'), 'and in the Personal library');
  await page.click('.view-folders .feed-boxes'); await wait(500);
  ok(await page.$$eval('.view-folders .view-body > .pcard', (n) => n.length) >= 1 && !(await page.$('.view-folders .shelf-box')), 'one by one');
  const btnLook = () => page.$eval('.view-folders .feed-boxes', (b) => [b.getAttribute('data-icon'), b.classList.contains('is-on'), getComputedStyle(b).color]);
  const flatLook = await btnLook();
  ok(flatLook[0] === 'chrono' && !flatLook[1], 'one by one: the stopwatch with the arrow down, no yellow');
  await page.click('.view-folders .feed-boxes'); await wait(500);
  ok(await page.$('.view-folders .shelf-box'), 'and back in boxes');
  const boxLook = await btnLook();
  ok(boxLook[0] === 'groups' && !boxLook[1] && boxLook[2] === flatLook[2], 'in boxes: the boxes icon, in the same colour');

  await page.click('.tab[data-root=feed]'); await page.waitForTimeout(600);
  // Share with another app (last: it saves the paper)
  await page.click('.view-feed .pcard'); await wait(400);
  ok(!(await page.$('.view-feed .pcard.is-open .pv-more')) && !/In your library|Add to library/.test(await page.textContent('.view-feed .pcard.is-open')), 'no buttons under the opened abstract');
  await page.click('.view-feed .pcard'); await wait(300);
  { const b = await page.locator('.view-feed .pcard').first().locator('.pcard-head').boundingBox();
    await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + 20 + 16 * i, b.y + 20); await page.mouse.up(); await wait(500); }
  await page.click('.view-feed .pcard .copied-share'); await wait(400);
  await page.click('.sheet .panel-other'); await wait(300);
  await page.click('.sheet .panel-done'); await wait(300);
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('profile-feed: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

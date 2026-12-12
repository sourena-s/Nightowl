/*
 * December 10: notes on Public library papers as soon as they are in your Personal library (Write a note, then a
 * bright yellow quill); the quill alone on Personal library papers; sharing your Personal library (off, followers,
 * everyone; never notes); another member's shared library added from their profile and opened, read only, from the My
 * library menu (your own first); the yellow rounded squares around your photo and the members in your lists.
 * Run: node web-tests/shared-library.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');
const zlib = require('zlib');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

// Owen's library as the server gives it: two papers, keywords, a star; no notes
const OWEN = '11111111-2222-3333-4444-555555555555';
const lib = { app: 'tesseract', format: 2, exported: 1, follows: [], meta: { concepts: '[{"name":"Rest","words":["Sleep"]}]' }, refs: [
  { type: 'article', title: 'Owen paper on sleep spindles', authors: ['Owen, O.'], year: 2025, date: '2025-03-01', journal: 'Sleep', doi: '10.7777/o1', tags: ['Sleep'], priority: 3, added: 5 },
  { type: 'article', title: 'Owen paper on glial scars', authors: ['Owen, O.', 'Other, A.'], year: 2024, date: '2024-06-01', journal: 'Glia', doi: '10.7777/o2', tags: ['Glia'], added: 6 }] };
const DATA = zlib.gzipSync(JSON.stringify(lib)).toString('base64');
const NET = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: true } }]; },
  open_library: function (b, net) {
    if (b.member !== '${OWEN}') return [403, { error: 'closed', message: 'This library is not shared with you' }];
    return [200, { name: 'Owen Owner', updated: '2026-12-10T09:00:00Z', papers: 2, encoding: 'gzip+base64', data: '${DATA}' }];
  }
};`;

function oa(id, title, date) {
  return JSON.stringify({ id: 'https://openalex.org/' + id, doi: 'https://doi.org/10.1234/' + id, display_name: title, publication_year: Number(date.slice(0, 4)), publication_date: date,
    type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Ann Muller' }, author_position: 'first' }], primary_location: { source: { display_name: 'eLife' } } });
}

(async () => {
  const app = await openApp({ stayHome: true, cloud: { code: '123456',
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true },
      [OWEN]: { name: 'Owen Owner', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true, library_open: true },
      'u-cat': { name: 'Cat Closed', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true, library_open: false },
      'u-fan': { name: 'Fan Follower', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true, library_open: true } },
    follows: [[OWEN, 'u-ann', '2026-12-01T00:00:00Z'], ['u-ann', OWEN, '2026-12-01T00:00:00Z'], ['u-ann', 'u-cat', '2026-12-01T00:00:00Z'], ['u-fan', 'u-ann', '2026-12-01T00:00:00Z']],
    session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } }, cloudScript: NET });
  const page = app.page;
  await page.evaluate(() => { const S = TESS.store, M = TESS.model;
    S.importRefs([M.normalizeRef({ type: 'article', title: 'My own paper on memory', doi: '10.4444/m1', year: 2023, journal: 'Neuron', authors: ['Muller, A.'], tags: ['Memory'] }),
      M.normalizeRef({ type: 'article', title: 'My own paper on spindles', doi: '10.4444/m2', year: 2022, journal: 'Sleep', authors: ['Muller, A.'], tags: ['Spindles'] })]); });

  // ---- a Public library paper, swiped into the Personal library: a note at once
  await page.evaluate(([a]) => {
    window.Android.__feedRows = [{ key: 'doi:10.1234/W1', kind: 'openalex', date: '2026-12-01', raw: a }];
    const id = TESS.store.addFollow({ kind: 'author', label: 'Ann Muller', oa: 'filter=author.id:A1', keywords: [] });
    TESS.store.setReadsAll(id, true);
  }, [oa('W1', 'A public paper about the glymphatic system', '2026-12-01')]);
  await page.click('.tab[data-root=feed]'); await wait(500);
  await require('./harness').pullToRefresh(page); await wait(1200);
  const card = page.locator('.view-feed .pcard', { hasText: 'glymphatic' });
  async function swipeIt() {
    const box = await card.boundingBox();
    await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(box.x + 30 + i * 20, box.y + 20); await wait(16); }
    await page.mouse.up(); await wait(600);
  }
  await swipeIt();
  ok(await card.evaluate((x) => x.classList.contains('is-copied')) && !(await card.locator('.pcard-panel').count()), 'swiped right once: in the Personal library, green, no panel');
  await swipeIt();
  // swiped right again: its panel
  ok(await card.evaluate((x) => x.classList.contains('is-copied')) && await card.locator('.pcard-panel').count() === 1, 'swiped right again: in the Personal library, its panel');
  ok(!(await card.locator('.feed-note-corner, .pcard-note-add').count()), 'no Write a note on the paper: the note is in its panel');
  await card.locator('.panel-note').fill('Read before the lab meeting'); await wait(900);
  await card.locator('.panel-done').click(); await wait(400);
  ok(await card.locator('.pcard-panel').count() === 0, 'the tick: the panel closes');
  // no quill: the saved note shows in the open paper, under its title box
  ok(!(await card.locator('.pcard-quill').count()) && !(await card.locator('.feed-note-corner').count()), 'saved: no quill, no Write a note');
  await card.locator('.pcard-title').click(); await wait(400);
  ok(/Read before the lab meeting/.test(await card.locator('.pv-note-area').textContent()), 'opened: the note shows, first');
  await card.locator('.pcard-title').click(); await wait(300);
  ok(await page.evaluate(() => TESS.store.list({ q: 'glymphatic' }).rows.length === 1 && TESS.store.get(TESS.store.list({ q: 'glymphatic' }).rows[0].id).notes === 'Read before the lab meeting'), 'kept with the paper in the Personal library');

  // ---- the Personal library: no quill; the note shows when the paper opens
  await page.click('.tab[data-root=folders]'); await wait(500);
  await page.click('.view-folders .feed-boxes'); await wait(400);   // one by one
  const pc = page.locator('.view-folders .pcard', { hasText: 'glymphatic' });
  ok(!(await pc.locator('.pcard-quill').count()), 'no quill on the closed paper');
  ok(!/My note/.test(await pc.textContent()), 'no "My note" label');
  await pc.locator('.pcard-head').click(); await wait(400);
  ok(/Read before the lab meeting/.test(await pc.locator('.pv-note-area').textContent()), 'opened: the note, under the title box');
  await page.click('.view-folders .feed-boxes'); await wait(300);

  // ---- photos: mine in a bright yellow rounded square; members in my lists likewise (and the app learns I am a member)
  await page.click('.tab[data-root=network]'); await wait(1000);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  ok(await page.$eval('.profile-photo', (x) => getComputedStyle(x).boxShadow === 'none'), 'no photo: no frame around the tesseract');
  ok(await page.$('.profile-photo canvas.net-cube'), 'your tesseract where a photo would be');
  // the grey placeholder (others without a network): the cubes a lighter grey than the back edges and the joining lines
  ok(await page.evaluate(() => { const x = TESS.dom.avatar('', 84).querySelector('.tesseract-face'); document.body.appendChild(x);
    const c = (k) => getComputedStyle(x.querySelector(k)).fill, n = (k) => x.querySelector(k).getAttribute('d').split('M').length - 1;
    const r = c('.t-outer') === 'rgb(138, 139, 147)' && c('.t-inner') === 'rgb(138, 139, 147)' && c('.t-back') === 'rgb(95, 96, 103)' && c('.t-links') === 'rgb(95, 96, 103)'
      && n('.t-outer') > 9 && n('.t-back') > 3 && n('.t-inner') > 12 && n('.t-links') === 8 && getComputedStyle(x.querySelector('.t-outer')).stroke === 'none';
    x.remove(); return r; }),
    'grey: both cubes a lighter grey than the outer cube\u2019s 3 edges behind the inner one and the 8 joining lines');
  await page.evaluate(() => { const m = JSON.parse(TESS.store.getMeta('people_member', '{}')); m.photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='; TESS.store.setMeta('people_member', JSON.stringify(m)); });
  await page.screenshot({ path: '/tmp/profile-photo.png', clip: { x: 0, y: 0, width: 400, height: 420 } });
  await page.locator('.view-network .net-tabs button', { hasText: /People/ }).first().click().catch(() => {}); await wait(800);
  const av = await page.$('.person-row.is-member .avatar');
  ok(av && await av.evaluate((x) => x.classList.contains('is-placeholder') && getComputedStyle(x).boxShadow === 'none'), 'members without a photo: no frame either');
  ok(av && await av.evaluate((x) => !!x.querySelector('svg.tesseract-glow')), 'and the tesseract in blue and violet');
  await page.screenshot({ path: '/tmp/followers.png' });
  ok(!(await page.$('.library-badge')), 'no library badge to add libraries from profiles');
  // the profile: no library sharing switch (it is in the Personal library's menu); the network switch, small, under the name
  await page.locator('.view-network .net-tabs button', { hasText: 'Profile' }).click(); await wait(500);
  ok(!(await page.$('.view-network .switch')), 'profile: no Share my personal library switch');
  ok(await page.$$eval('.view-network .profile-switches .switch-row .switch-what', (n) => n.length) === 3, 'a ? after each of the three switches');
  const net = () => page.locator('.view-network .net-toggle');
  const netLabel = () => page.locator('.view-network .net-toggle .net-label').textContent();
  ok(await page.$eval('.view-network .net-toggle', (x) => !!x.closest('.profile-switches') && x.closest('.switch-row') === x.closest('.profile-switches').lastElementChild), 'the network switch is the last of the three');
  ok(await page.$$eval('.view-network .profile-switches .switch-track', (n) => new Set(n.map((x) => Math.round(x.getBoundingClientRect().left))).size) === 1, 'the three switches lined up');
  ok(await net().getAttribute('aria-checked') === 'true' && await netLabel() === 'Tesseract network is active', 'network on: Tesseract network is active');
  ok(await page.$('.view-network .net-toggle .switch-track'), 'on: a small switch');
  await page.evaluate(() => new Promise((res) => TESS.people.setLibraryShare('everyone', res))); await wait(300);
  await net().click(); await wait(700);
  ok(await net().getAttribute('aria-checked') === 'false' && await netLabel() === 'Tesseract network is deactivated', 'network deactivated, and it says so');
  ok(await page.$('.view-network .net-toggle:not(.is-on) .switch-track'), 'off: the switch off');
  ok(!(await page.$('.overlay-dialog')), 'no window opens when switching the network');
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'off', 'library sharing stopped with it');
  await page.click('.tab[data-root=folders]'); await wait(400);
  await page.click('.tab[data-root=network]'); await wait(800);
  ok(await net().getAttribute('aria-checked') === 'false', 'left and came back: kept');
  // switched on: the tesseract turns in 4D (in the icon's blue and violet), then rests as it began
  const look = () => page.$eval('.view-network .profile-photo canvas.net-cube', (c) => c.toDataURL());
  await net().click(); await wait(350);
  const mid = await look();
  await wait(1200);
  const rest = await look();
  ok(mid !== rest, 'switched on: the tesseract turns');
  ok(await page.$eval('.view-network .profile-photo canvas.net-cube', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let blue = 0, violet = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 100) continue; if (d[i + 1] > d[i]) blue++; else if (d[i] > d[i + 1] && d[i + 2] > 150) violet++; }
    return blue > 5 && violet > 5; }), 'in blue and violet');
  ok(await net().getAttribute('aria-checked') === 'true' && await netLabel() === 'Tesseract network is active', 'network on again');
  // its 8 cubes light one after another through the turn and on, 12 a second, until the inner cube, which stays lit
  await wait(1200);
  const innerLit = () => page.evaluate(() => TESS.dom.tesseractSpinner(84, { parts: true, rest: true, cls: '.net-cube', mix: 1, lit: TESS.dom.tesseractSpinner(1).inner }).node.toDataURL());
  const stopped = await look();
  ok(stopped === await innerLit(), 'it stops with the inner cube lit');
  await wait(300);
  ok(await look() === stopped, 'and stays so');
  await page.click('.tab[data-root=folders]'); await wait(400);
  await page.click('.tab[data-root=network]'); await wait(800);
  ok(await look() === stopped, 'left and came back: the inner cube still lit');
  await page.click('.tab[data-root=folders]'); await wait(500);

  // ---- sharing your library: a switch on your profile, under the reading logic's; private at first
  await page.click('.tab[data-root=network]'); await wait(1000);
  await page.click('.view-network [role=tab][data-section=profile]'); await wait(1000);
  const libT = page.locator('.view-network .library-toggle');
  ok(await libT.count() === 1 && /Personal library is private/.test(await libT.textContent()) && await page.evaluate(() => { const l = document.querySelector('.view-network .logic-toggle:not(.library-toggle)'); return !!l && l.closest('.switch-row').nextElementSibling.contains(document.querySelector('.view-network .library-toggle')); }), 'Personal library private, right under the reading logic switch');
  await libT.click(); await wait(300);
  ok(/Never your notes or PDFs/.test(await page.textContent('.sheet')), 'switched on: to whom; never notes or PDFs');
  ok(!/notes\b.*(on|off)/i.test(await page.$$eval('.sheet [role=radio]', (n) => n.map((x) => x.textContent).join(' '))), 'no choice about notes');
  await page.locator('.sheet [role=radio]', { hasText: 'Your followers' }).click(); await wait(800);
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'followers' && /is open to your followers/.test(await page.locator('.view-network .library-toggle').textContent()), 'shared with followers');

  // ---- My library: in the three-stripe menu (no button on the line); your own first, then only the libraries you added with +
  await page.click('.tab[data-root=folders]'); await wait(500);
  ok(!(await page.$('.view-folders .lib-pick')), 'no My library button on the line');
  async function openLibs(scope) {
    await page.click(scope + ' .ribbon-menu'); await wait(300);
    await page.locator('.sheet .action', { has: page.locator('.action-label', { hasText: /^Libraries$/ }) }).click(); await wait(500);
  }
  await openLibs('.view-folders:not(.is-hidden)');
  ok(await page.$('.dropdown'), 'My library in the menu: the libraries drop down');
  let items = await page.$$eval('.dropdown .dropdown-item .action-label', (n) => n.map((x) => x.textContent));
  ok(items[0] === 'My library' && items[1] === 'View libraries of people you follow' && items.length === 2, 'My library first; no one else until added (sharing yours is on your profile): ' + items);
  const ddBox = await page.$eval('.dropdown', (d) => { const r = d.getBoundingClientRect(); const b = document.querySelector('.view-folders:not(.is-hidden) .ribbon-menu').getBoundingClientRect(); return r.top >= b.bottom - 1 && Math.abs(r.right - b.right) < 14; });
  ok(ddBox, 'right under the three stripes');
  await page.locator('.dropdown-item', { hasText: 'View libraries of people you follow' }).click(); await wait(800);
  const ticks = await page.$$eval('.library-picks .check-row', (n) => n.map((x) => x.textContent + ':' + x.getAttribute('aria-checked')));
  ok(JSON.stringify(ticks) === JSON.stringify(['Owen Owner\u2019s library:false']), 'the people I follow with an open library, unticked (not Cat, closed; not Fan, who only follows me): ' + ticks);
  await page.click('.library-picks .check-row'); await wait(100);
  await page.locator('.sheet button', { hasText: 'Save' }).click(); await wait(400);
  await openLibs('.view-folders:not(.is-hidden)');
  items = await page.$$eval('.dropdown .dropdown-item .action-label', (n) => n.map((x) => x.textContent));
  ok(items[0] === 'My library' && items[1] === 'Owen Owner\u2019s library' && items[2] === 'View libraries of people you follow', 'added: in the menu: ' + items);
  await page.screenshot({ path: '/tmp/libraries-menu.png' });
  const savesBefore = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveData').length);
  await page.locator('.dropdown-item', { hasText: 'Owen Owner' }).click(); await wait(2500);
  ok(await page.$('.view-folders.is-visit'), 'his library opens');
  ok(/Owen\u2019s library/.test(await page.getAttribute('.is-visit .ribbon-search input', 'placeholder')), 'the search box says whose library it is');
  await page.click('.is-visit .feed-boxes'); await wait(400);   // one by one
  const theirs = await page.$$eval('.is-visit .view-body .pcard-title', (n) => n.map((x) => x.textContent));
  ok(theirs.length === 2 && theirs.every((t) => /^Owen paper/.test(t)), 'his papers, not yours: ' + theirs);
  ok(!/[\u2605\u2606]/.test(await page.textContent('.is-visit .view-body')), 'no stars');
  // sorted by my keywords: Spindles (mine, in his title), not Sleep (his keyword, not mine)
  const theirTags = await page.$$eval('.is-visit .view-body .pcard', (n) => n.map((x) => x.querySelector('.pcard-title').textContent + ':' + Array.from(x.querySelectorAll('.pcard-tags > .ltag')).map((t) => t.textContent).join(',')));
  ok(theirTags.indexOf('Owen paper on sleep spindles:Spindles') >= 0 && theirTags.indexOf('Owen paper on glial scars:') >= 0, 'his papers under my keywords: ' + theirTags);
  // swiped right: in my library, as from the Public library
  const sp = page.locator('.is-visit .pcard', { hasText: 'glial scars' });
  const sb = await sp.boundingBox();
  await page.mouse.move(sb.x + 30, sb.y + 20); await page.mouse.down();
  for (let i = 1; i <= 14; i++) { await page.mouse.move(sb.x + 30 + i * 11, sb.y + 20); await wait(16); }
  await page.mouse.up(); await wait(500);
  ok(await sp.evaluate((x) => x.classList.contains('is-copied')), 'swiped right: green, in my Personal library');
  const got = await page.evaluate(() => { const S = TESS.store; const r = S.list({ q: 'glial scars' }).rows[0]; return r ? S.get(r.id) : null; });
  ok(got && !('notes' in got && got.notes), 'my copy, without his note');
  // a swipe to the left does nothing here
  const lb = await page.locator('.is-visit .pcard', { hasText: 'sleep spindles' }).boundingBox();
  await page.mouse.move(lb.x + 200, lb.y + 20); await page.mouse.down();
  for (let i = 1; i <= 14; i++) { await page.mouse.move(lb.x + 200 - i * 14, lb.y + 20); await wait(16); }
  await page.mouse.up(); await wait(400);
  ok(!(await page.$('.overlay-dialog')) && await page.locator('.is-visit .pcard', { hasText: 'sleep spindles' }).count() === 1, 'left: nothing (no delete)');
  await page.screenshot({ path: '/tmp/visit.png' });
  await page.waitForTimeout(4000);
  ok(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveData').length) === savesBefore, 'no backup of your library while his is open');
  // back: the same menu
  await openLibs('.is-visit');
  await page.locator('.dropdown-item', { hasText: 'My library' }).click(); await wait(600);
  ok(!(await page.$('.view-folders.is-visit')), 'back to my library');
  await page.click('.view-folders .feed-boxes'); await wait(400);   // one by one
  const mine = await page.$$eval('.view-folders .view-body .pcard-title', (n) => n.map((x) => x.textContent));
  ok(mine.some((t) => /My own paper/.test(t)) && !mine.some((t) => /sleep spindles/.test(t)), 'my own papers again (with the one I swiped in)');
  ok(await page.evaluate(() => TESS.store.stats().count) === 4 && await page.evaluate(() => TESS.store.all({}).filter((r) => /^Owen paper/.test(r.title)).map((r) => r.title).join('|')) === 'Owen paper on glial scars', 'of his, only the paper I swiped in my library');

  // ---- a conversation's menu: send my reading logic and keywords; Keywords and concepts ticked at the bottom
  await page.evaluate(() => TESS.store.setConcepts([{ name: 'Rest', words: ['Spindles', 'Memory'] }]));
  await page.click('.tab[data-root=library]'); await wait(400);
  await page.click('.view-library .ribbon-menu'); await wait(300);
  ok(!/reading logic/i.test(await page.textContent('.sheet')), 'not in the Search menu any more');
  await page.keyboard.press('Escape'); await wait(200);
  await page.evaluate(() => TESS.people.openThread({ id: '11111111-2222-3333-4444-555555555555', name: 'Owen Owner', messages_on: true })); await wait(800);
  await page.click('.view:not(.is-hidden) .icon-btn[aria-label="More"], .frame .icon-btn[aria-label="More"]'); await wait(300);
  await page.locator('.sheet .action', { hasText: 'Send my reading logic' }).click(); await wait(600);
  const last = await page.$$eval('.rl .rl-sec', (n) => n.length ? n[n.length - 1].textContent : '');
  ok(/^Keywords and concepts/.test(last), 'the last tick, at the bottom: Keywords and concepts (' + last + ')');
  ok(await page.$eval('.rl-extra', (x) => x.getAttribute('aria-checked')) === 'true', 'ticked');
  await page.locator('.frame .btn-primary:visible, .view .btn-primary.btn-block:visible').first().click(); await wait(900);   // straight to Owen: no one to choose
  const sent = await page.evaluate(() => { const m = window.Android.__net.messages.filter((x) => x.list).pop(); return m && m.list; });
  const lib = sent && (sent.journals || []).filter((j) => j.kind === 'library')[0];
  ok(lib && lib.keywords.indexOf('Spindles') >= 0 && lib.concepts.some((c) => c.name === 'Rest'), 'sent with my keywords and Concepts');
  // and received: the tick at the bottom, and taken
  await page.evaluate((list) => { const net = window.Android.__net; net.messages.push({ id: 999, sender: '11111111-2222-3333-4444-555555555555', recipient: net.session.user, body: 'Sent you their reading list', list: { people: [], journals: [{ kind: 'library', label: 'Keywords and concepts', keywords: ['Glymphatics', 'Spindles'], concepts: [{ name: 'Fluid', words: ['Glymphatics'] }] }] }, at: new Date().toISOString(), read: false }); });
  await page.evaluate(() => TESS.people.openThread({ id: '11111111-2222-3333-4444-555555555555', name: 'Owen Owner', messages_on: true })); await wait(900);
  // in the conversation: a tree that opens and closes
  const tree = page.locator('.msg-reading').last().locator('.logic-tree');
  ok(await tree.count() === 1 && await tree.locator('details.logic-tree-branch').count() >= 1, 'in the conversation: the reading logic as a tree');
  ok(!(await tree.locator('details').first().evaluate((d) => d.open)), 'closed at first');
  await tree.locator('details.logic-tree-branch > summary').first().click(); await wait(200);
  ok(await tree.locator('details').first().evaluate((d) => d.open), 'tapped: it opens');
  ok(/Fluid/.test(await tree.textContent()) && /Glymphatics/.test(await tree.textContent()), 'with their Concepts and keywords in it');
  ok(await page.evaluate(() => { const t = TESS.people.logicTree({ people: [{ kind: 'author', label: 'Tyto Alba', keywords: ['Tau'] }, { kind: 'all-authors', keywords: ['Owls'] }], journals: [{ kind: 'journal', label: 'Brain', keywords: [] }] });
    const names = [...t.querySelectorAll('.logic-tree-leaf > summary .logic-tree-name')]; return names.length === 3 && names.every((n) => n.querySelector('.icon')); }), 'a sent logic: each author and journal with its quill or book');
  await page.locator('button', { hasText: 'See and import' }).last().click(); await wait(500);
  ok(/Keywords and concepts/.test(await page.$eval('.rl-extra', (x) => x.textContent)), 'received: Keywords and concepts at the bottom');
  await page.locator('.btn-primary.btn-block', { hasText: /Read this one|Read these/ }).last().click(); await wait(500);
  ok(await page.evaluate(() => TESS.store.tagCounts().some((t) => t.tag === 'Glymphatics') && TESS.store.concepts().some((c) => c.name === 'Fluid')), 'their keyword and Concept are mine now');

  // ---- your reading logic, open to all from your profile; others see it on theirs and save it
  for (let k = 0; k < 6 && !(await page.isVisible('.tab[data-root=network]')); k++) { await page.evaluate(() => TESS.views.back()); await wait(300); }
  await page.click('.tab[data-root=network]'); await wait(900);
  await page.evaluate(() => { const v = document.querySelector('.view-network .logic-toggle'); if (!v) TESS.people.openMember(JSON.parse(TESS.store.getMeta('people_member', '{}'))); }); await wait(900);
  const lt = page.locator('.logic-toggle:not(.library-toggle)').last();
  ok(/private/.test(await lt.textContent()), 'your profile: reading logic private at first');
  await lt.click(); await wait(400);
  ok(/Your followers/.test(await page.textContent('.sheet')) && /Everyone on Tesseract/.test(await page.textContent('.sheet')), 'switched on: followers or everyone');
  await page.locator('.sheet .action', { hasText: 'Your followers' }).click(); await wait(900);
  ok(await page.evaluate(() => { const net = window.Android.__net; return net.members[net.session.user].logic_share; }) === 'followers' && /is open to your followers/.test(await page.locator('.logic-toggle:not(.library-toggle)').last().textContent()), 'followers only: saved, and it says so');
  await page.locator('.logic-toggle:not(.library-toggle)').last().click(); await wait(700);
  await page.locator('.logic-toggle:not(.library-toggle)').last().click(); await wait(400);
  await page.locator('.sheet .action', { hasText: 'Everyone on Tesseract' }).click(); await wait(900);
  const meNet = await page.evaluate(() => { const net = window.Android.__net; return net.members[net.session.user]; });
  ok(meNet.logic_open === true && meNet.logic && meNet.logic.journals.some((j) => j.kind === 'library'), 'switched on: open, with my keywords sent along');
  ok(/is open to everyone/.test(await page.locator('.logic-toggle:not(.library-toggle)').last().textContent()), 'and it says so');
  await page.evaluate((id) => { const m = window.Android.__net.members[id]; m.logic_open = true; m.logic = { people: [{ kind: 'author', label: 'Wren Writer', oa: 'filter=author.id:A99', keywords: ['Sleep'] }], journals: [{ kind: 'journal', label: 'Owl Letters', oa: 'filter=primary_location.source.id:S99', keywords: [] }] }; }, OWEN);
  await page.evaluate((id) => TESS.people.openMember({ id: id, name: 'Owen Owner' }), OWEN); await wait(1200);
  ok(/1 author, 1 journal/.test(await page.textContent('.profile-logic').catch(() => '')), 'his profile shows his open reading logic');
  await page.locator('.profile-logic button', { hasText: 'See and save' }).click(); await wait(600);
  await page.locator('.btn-primary.btn-block', { hasText: /Read this one|Read these/ }).last().click(); await wait(600);
  ok(await page.evaluate(() => TESS.store.follows().some((f) => f.label === 'Wren Writer') && TESS.store.follows().some((f) => f.label === 'Owl Letters')), 'saved: his author and journal are mine to read');

  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('shared-library: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

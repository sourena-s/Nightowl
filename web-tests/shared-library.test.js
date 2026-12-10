/*
 * December 10: notes on Public library papers as soon as they are in your Private library (Write a note, then a
 * bright yellow quill); the quill alone on Private library papers; sharing your Private library (off, followers,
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

  // ---- a Public library paper, swiped into the Private library: a note at once
  await page.evaluate(([a]) => {
    window.Android.__feedRows = [{ key: 'doi:10.1234/W1', kind: 'openalex', date: '2026-12-01', raw: a }];
    const id = TESS.store.addFollow({ kind: 'author', label: 'Ann Muller', oa: 'filter=author.id:A1', keywords: [] });
    TESS.store.setReadsAll(id, true);
  }, [oa('W1', 'A public paper about the glymphatic system', '2026-12-01')]);
  await page.click('.tab[data-root=feed]'); await wait(500);
  await require('./harness').pullToRefresh(page); await wait(1200);
  const card = page.locator('.view-feed .pcard', { hasText: 'glymphatic' });
  const box = await card.boundingBox();
  await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(box.x + 30 + i * 20, box.y + 20); await wait(16); }
  await page.mouse.up(); await wait(600);
  ok(await card.evaluate((x) => x.classList.contains('is-copied')), 'swiped right: in the Private library');
  ok(await card.locator('.feed-note-corner .pcard-note-add').isVisible(), 'Write a note on the green paper');
  ok(/Write a note/.test(await card.locator('.feed-note-corner').textContent()), 'with the same words as in the Private library');
  await card.locator('.feed-note-corner .pcard-note-add').click(); await wait(300);
  ok(!/My note/.test(await page.textContent('.sheet')), 'no "My note" label');
  await page.fill('.sheet textarea', 'Read before the lab meeting');
  await page.locator('.sheet button', { hasText: 'Save note' }).click(); await wait(400);
  ok(await card.locator('.feed-note-corner .pcard-quill').isVisible(), 'then the quill, in the corner');
  ok(await card.locator('.feed-note-corner .pcard-quill').evaluate((x) => getComputedStyle(x).color) === 'rgb(255, 214, 10)', 'bright yellow');
  await card.locator('.pcard-quill').click(); await wait(300);
  ok(/Read before the lab meeting/.test(await page.textContent('.sheet')), 'tapped: the note to read (and edit)');
  await page.keyboard.press('Escape'); await wait(200);
  ok(await page.evaluate(() => TESS.store.list({ q: 'glymphatic' }).rows.length === 1 && TESS.store.get(TESS.store.list({ q: 'glymphatic' }).rows[0].id).notes === 'Read before the lab meeting'), 'kept with the paper in the Private library');

  // ---- the Private library: the quill alone, in the corner, whether the paper is open or not
  await page.click('.tab[data-root=folders]'); await wait(500);
  await page.click('.view-folders .feed-boxes'); await wait(400);   // one by one
  const pc = page.locator('.view-folders .pcard', { hasText: 'glymphatic' });
  ok(await pc.locator('.pcard-quill').isVisible(), 'the quill on the closed paper');
  ok(!/My note/.test(await pc.textContent()), 'no "My note" label');
  await pc.locator('.pcard-head').click(); await wait(400);
  ok(await pc.locator('.pcard-head .pcard-quill').isVisible(), 'and on the open one, in the title box (not the abstract)');
  await page.click('.view-folders .feed-boxes'); await wait(300);

  // ---- photos: mine in a bright yellow rounded square; members in my lists likewise (and the app learns I am a member)
  await page.click('.tab[data-root=network]'); await wait(1000);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  ok(await page.$eval('.profile-photo.is-mine', (x) => getComputedStyle(x).boxShadow === 'none'), 'no photo: no frame around the tesseract');
  ok(await page.$eval('.profile-photo.is-mine .tesseract-face', (x) => { const c = (k) => getComputedStyle(x.querySelector(k)).fill, n = (k) => x.querySelector(k).getAttribute('d').split('M').length - 1;
    return c('.t-outer') === 'rgb(255, 214, 10)' && c('.t-inner') === 'rgb(255, 214, 10)' && c('.t-back') === 'rgb(255, 255, 255)' && c('.t-links') === 'rgb(255, 255, 255)'
      && n('.t-outer') > 9 && n('.t-back') > 3 && n('.t-inner') > 12 && n('.t-links') === 8 && getComputedStyle(x.querySelector('.t-outer')).stroke === 'none'; }),
    'both cubes bright yellow; the outer cube\u2019s 3 edges behind the inner one and the 8 joining lines white');
  await page.evaluate(() => { const m = JSON.parse(TESS.store.getMeta('people_member', '{}')); m.photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='; TESS.store.setMeta('people_member', JSON.stringify(m)); });
  await page.screenshot({ path: '/tmp/profile-photo.png', clip: { x: 0, y: 0, width: 400, height: 420 } });
  await page.locator('.view-network .net-tabs button', { hasText: /Follow/ }).first().click().catch(() => {}); await wait(800);
  const av = await page.$('.person-row.is-member .avatar');
  ok(av && await av.evaluate((x) => x.classList.contains('is-placeholder') && getComputedStyle(x).boxShadow === 'none'), 'members without a photo: no frame either');
  await page.screenshot({ path: '/tmp/followers.png' });
  ok(!(await page.$('.library-badge')), 'no library badge to add libraries from profiles');
  // the profile: Share my private library, off at first, with no explanation window
  await page.locator('.view-network .net-tabs button', { hasText: 'Profile' }).click(); await wait(500);
  const libSwitch = page.locator('.view-network .setting', { hasText: 'Share my private library' });
  ok(await libSwitch.locator('.switch').getAttribute('aria-checked') === 'false', 'profile: Share my private library, off at first');
  ok(!(await page.$('.view-network .setting-what')), "no What's this? on the switches");
  await libSwitch.locator('.switch').click(); await wait(600);
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'followers', 'switched on: shared with followers');
  await page.locator('.share-with-choice', { hasText: 'Everyone' }).click(); await wait(600);
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'everyone', 'or with everyone');
  ok(!(await page.$('.overlay-dialog')), 'no window opens when switching sharing');
  await page.screenshot({ path: '/tmp/profile-share.png' });
  ok(!(await page.evaluate(() => (document.getElementById('toasts') || {}).textContent || '')), 'no message pops up when switching');
  // kept: leave the tab and come back
  await page.click('.tab[data-root=folders]'); await wait(400);
  await page.click('.tab[data-root=network]'); await wait(800);
  const sw2 = () => page.locator('.view-network .setting', { hasText: 'Share my private library' }).locator('.switch');
  ok(await sw2().getAttribute('aria-checked') === 'true' && await page.locator('.share-with-choice.is-on').textContent() === 'Everyone on Tesseract', 'left and came back: still shared with everyone');
  // deactivating the network stops sharing (and the switch cannot be turned on meanwhile); the switch is on while the
  // network is active, and its label says which
  const net = () => page.locator('.view-network .setting', { hasText: 'Tesseract network is' }).locator('.switch');
  const netLabel = () => page.locator('.view-network .setting', { hasText: 'Tesseract network is' }).locator('.setting-title').textContent();
  ok(await net().getAttribute('aria-checked') === 'true' && await netLabel() === 'Tesseract network is active', 'network on: Tesseract network is active');
  await net().click(); await wait(700);
  ok(await net().getAttribute('aria-checked') === 'false' && await netLabel() === 'Tesseract network is deactivated', 'network deactivated, and it says so');
  ok(!(await page.$('.overlay-dialog')), 'no window opens when switching the network');
  ok(await sw2().getAttribute('aria-checked') === 'false' && await sw2().isDisabled(), 'library sharing off with it, and cannot be switched on');
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'off', 'and saved off');
  await page.click('.tab[data-root=folders]'); await wait(400);
  await page.click('.tab[data-root=network]'); await wait(800);
  ok(await net().getAttribute('aria-checked') === 'false' && await sw2().getAttribute('aria-checked') === 'false', 'left and came back: both kept');
  await net().click(); await wait(700);
  ok(await net().getAttribute('aria-checked') === 'true' && await netLabel() === 'Tesseract network is active' && !(await sw2().isDisabled()), 'network on again: sharing can be switched on again');
  // a server that does not know the setting yet: the switch goes back, and says why
  await page.evaluate(() => { window.Android.__net.oldProfile = true; });
  await sw2().click(); await wait(700);
  ok(/Not saved/.test(await page.textContent('.overlay-dialog').catch(() => '')) && await sw2().getAttribute('aria-checked') === 'false', 'not saved by the server: back off, and it says so');
  await page.keyboard.press('Escape'); await wait(200);
  await page.evaluate(() => { window.Android.__net.oldProfile = false; });
  await page.click('.tab[data-root=folders]'); await wait(500);

  // ---- sharing your library: in the menu, off at first
  await page.click('.view-folders:not(.is-hidden) .ribbon-menu'); await wait(300);
  ok(/Off: only you/.test(await page.textContent('.sheet')), 'Share your library: off at first');
  await page.locator('.sheet .action', { hasText: 'Share your library' }).click(); await wait(300);
  ok(/Never your notes, stars or PDFs/.test(await page.textContent('.sheet')), 'never notes, stars or PDFs');
  ok(!/notes\b.*(on|off)/i.test(await page.$$eval('.sheet [role=radio]', (n) => n.map((x) => x.textContent).join(' '))), 'no choice about notes');
  await page.locator('.sheet [role=radio]', { hasText: 'Your followers' }).click(); await wait(500);
  ok(await page.evaluate(() => TESS.people.libraryShare()) === 'followers', 'shared with followers');

  // ---- the My library menu: held on a phone; your own first, then only the libraries you added with +
  await page.click('.tab[data-root=folders]'); await wait(500);
  ok(await page.textContent('.view-folders .lib-pick') === 'My library', 'the button on the line: My library');
  const pick = await page.$eval('.view-folders .lib-pick', (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  async function tap(hold) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pick.x, y: pick.y }] });
    await wait(hold);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(300);
  }
  await tap(80);
  ok(!(await page.$('.dropdown')), 'a short tap does not open the menu');
  ok(!/Hold to switch library/.test(await page.evaluate(() => (document.getElementById('toasts') || {}).textContent || '')), 'and no hint pops up');
  await tap(700);
  ok(await page.$('.dropdown'), 'held: the menu drops down');
  let items = await page.$$eval('.dropdown .dropdown-item .action-label', (n) => n.map((x) => x.textContent));
  ok(items[0] === 'My library' && items[1] === 'Add libraries of people you follow' && items.length === 2, 'My library first; no one else until added: ' + items);
  const ddBox = await page.$eval('.dropdown', (d) => { const r = d.getBoundingClientRect(); const b = document.querySelector('.view-folders .lib-pick').getBoundingClientRect(); return r.top >= b.bottom && Math.abs(r.right - b.right) < 2; });
  ok(ddBox, 'right under the button');
  await page.locator('.dropdown-item', { hasText: 'Add libraries of people you follow' }).click(); await wait(800);
  const ticks = await page.$$eval('.library-picks .check-row', (n) => n.map((x) => x.textContent + ':' + x.getAttribute('aria-checked')));
  ok(JSON.stringify(ticks) === JSON.stringify(['Owen Owner\u2019s library:false']), 'the people I follow with an open library, unticked (not Cat, closed; not Fan, who only follows me): ' + ticks);
  await page.click('.library-picks .check-row'); await wait(100);
  await page.locator('.sheet button', { hasText: 'Save' }).click(); await wait(400);
  await tap(700);
  items = await page.$$eval('.dropdown .dropdown-item .action-label', (n) => n.map((x) => x.textContent));
  ok(items[0] === 'My library' && items[1] === 'Owen Owner\u2019s library' && items[2] === 'Add libraries of people you follow', 'added: in the menu: ' + items);
  await page.screenshot({ path: '/tmp/libraries-menu.png' });
  const savesBefore = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveData').length);
  await page.locator('.dropdown-item', { hasText: 'Owen Owner' }).click(); await wait(2500);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  ok(await page.$('.view-folders.is-visit'), 'his library opens');
  ok(/Owen\u2019s library/.test(await page.textContent('.is-visit .lib-pick')), 'the button says whose library it is');
  await page.click('.is-visit .feed-boxes'); await wait(400);   // one by one
  const theirs = await page.$$eval('.is-visit .view-body .pcard-title', (n) => n.map((x) => x.textContent));
  ok(theirs.length === 2 && theirs.every((t) => /^Owen paper/.test(t)), 'his papers, not yours: ' + theirs);
  ok(await page.$$eval('.is-visit .view-body .pcard .pcard-stars', (n) => n.length) === 0, 'his stars are not shown (not shared)');
  ok(!(await page.isVisible('.is-visit .star-pick:not(.lib-pick)')), 'and no star filter');
  // sorted by my keywords: Spindles (mine, in his title), not Sleep (his keyword, not mine)
  const theirTags = await page.$$eval('.is-visit .view-body .pcard', (n) => n.map((x) => x.querySelector('.pcard-title').textContent + ':' + Array.from(x.querySelectorAll('.pcard-tags > .ltag')).map((t) => t.textContent).join(',')));
  ok(theirTags.indexOf('Owen paper on sleep spindles:Spindles') >= 0 && theirTags.indexOf('Owen paper on glial scars:') >= 0, 'his papers under my keywords: ' + theirTags);
  // swiped right: in my library, with two stars, as from the Public library
  const sp = page.locator('.is-visit .pcard', { hasText: 'glial scars' });
  const sb = await sp.boundingBox();
  await page.mouse.move(sb.x + 30, sb.y + 20); await page.mouse.down();
  for (let i = 1; i <= 14; i++) { await page.mouse.move(sb.x + 30 + i * 11, sb.y + 20); await wait(16); }
  await page.mouse.up(); await wait(500);
  ok(await sp.evaluate((x) => x.classList.contains('is-copied')), 'swiped right: green, in my Private library');
  const got = await page.evaluate(() => { const S = TESS.store; const r = S.list({ q: 'glial scars' }).rows[0]; return r ? S.get(r.id) : null; });
  ok(got && got.priority >= 1 && !('notes' in got && got.notes), 'my copy, with the stars of the swipe: ' + (got && got.priority));
  // a swipe to the left does nothing here
  const lb = await page.locator('.is-visit .pcard', { hasText: 'sleep spindles' }).boundingBox();
  await page.mouse.move(lb.x + 200, lb.y + 20); await page.mouse.down();
  for (let i = 1; i <= 14; i++) { await page.mouse.move(lb.x + 200 - i * 14, lb.y + 20); await wait(16); }
  await page.mouse.up(); await wait(400);
  ok(!(await page.$('.overlay-dialog')) && await page.locator('.is-visit .pcard', { hasText: 'sleep spindles' }).count() === 1, 'left: nothing (no delete)');
  await page.screenshot({ path: '/tmp/visit.png' });
  await page.waitForTimeout(4000);
  ok(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'saveData').length) === savesBefore, 'no backup of your library while his is open');
  // back: with a mouse a click opens the menu at once
  await page.click('.is-visit .lib-pick'); await wait(300);
  await page.locator('.dropdown-item', { hasText: 'My library' }).click(); await wait(600);
  ok(!(await page.$('.view-folders.is-visit')), 'back to my library');
  await page.click('.view-folders .feed-boxes'); await wait(400);   // one by one
  const mine = await page.$$eval('.view-folders .view-body .pcard-title', (n) => n.map((x) => x.textContent));
  ok(mine.some((t) => /My own paper/.test(t)) && !mine.some((t) => /sleep spindles/.test(t)), 'my own papers again (with the one I swiped in)');
  ok(await page.evaluate(() => TESS.store.stats().count) === 4 && await page.evaluate(() => TESS.store.all({}).filter((r) => /^Owen paper/.test(r.title)).map((r) => r.title).join('|')) === 'Owen paper on glial scars', 'of his, only the paper I swiped in my library');

  // ---- Search: send my reading logic and keywords; Keywords and concepts ticked at the bottom
  await page.evaluate(() => TESS.store.setConcepts([{ name: 'Rest', words: ['Spindles', 'Memory'] }]));
  await page.click('.tab[data-root=library]'); await wait(400);
  await page.click('.view-library .ribbon-menu'); await wait(300);
  ok(await page.locator('.sheet .action', { hasText: 'Send my reading logic and keywords to a follower' }).count() === 1, 'the Search menu: Send my reading logic and keywords to a follower');
  await page.locator('.sheet .action', { hasText: 'Send my reading logic and keywords to a follower' }).click(); await wait(600);
  const last = await page.$$eval('.rl .rl-sec', (n) => n.length ? n[n.length - 1].textContent : '');
  ok(/^Keywords and concepts/.test(last), 'the last tick, at the bottom: Keywords and concepts (' + last + ')');
  ok(await page.$eval('.rl-extra', (x) => x.getAttribute('aria-checked')) === 'true', 'ticked');
  await page.click('.frame .btn-primary, .view .btn-primary.btn-block'); await wait(400);
  await page.fill('.sheet input.search-input', 'Owen'); await wait(800);
  await page.locator('.sheet .person-row', { hasText: 'Owen Owner' }).click(); await wait(700);
  const sent = await page.evaluate(() => { const m = window.Android.__net.messages.filter((x) => x.list).pop(); return m && m.list; });
  const lib = sent && (sent.journals || []).filter((j) => j.kind === 'library')[0];
  ok(lib && lib.keywords.indexOf('Spindles') >= 0 && lib.concepts.some((c) => c.name === 'Rest'), 'sent with my keywords and Concepts');
  // and received: the tick at the bottom, and taken
  await page.evaluate((list) => { const net = window.Android.__net; net.messages.push({ id: 999, sender: '11111111-2222-3333-4444-555555555555', recipient: net.session.user, body: 'Sent you their reading list', list: { people: [], journals: [{ kind: 'library', label: 'Keywords and concepts', keywords: ['Glymphatics', 'Spindles'], concepts: [{ name: 'Fluid', words: ['Glymphatics'] }] }] }, at: new Date().toISOString(), read: false }); });
  await page.evaluate(() => TESS.people.openThread({ id: '11111111-2222-3333-4444-555555555555', name: 'Owen Owner', messages_on: true })); await wait(900);
  await page.locator('button', { hasText: 'See and import' }).last().click(); await wait(500);
  ok(/Keywords and concepts/.test(await page.$eval('.rl-extra', (x) => x.textContent)), 'received: Keywords and concepts at the bottom');
  await page.locator('.btn-primary.btn-block', { hasText: /Read this one|Read these/ }).last().click(); await wait(500);
  ok(await page.evaluate(() => TESS.store.tagCounts().some((t) => t.tag === 'Glymphatics') && TESS.store.concepts().some((c) => c.name === 'Fluid')), 'their keyword and Concept are mine now');

  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('shared-library: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

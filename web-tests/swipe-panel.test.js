/*
 * Swiping papers. Right, Personal library: a Share button on the paper, which opens the share box (the note, Send privately, Share publicly; Send privately
 * searches the people you follow, several at once). Public library: saved, then the panel or the Share button. Left
 * (Personal library): faint, a line saying it will be removed, removed when you leave the library; swiped right, kept.
 * Holding chooses papers to delete together (no Edit, no drag). The open paper's pen opens the form.
 * Run: node web-tests/swipe-panel.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));
const ME = `window.__netFn = { status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: true } }]; } };`;

(async () => {
  const app = await openApp({ stayHome: true, cloudScript: ME, cloud: { code: '123456', session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' },
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true },
      'u-bob': { name: 'Bob Barnowl', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true },
      'u-cat': { name: 'Cat Catbird', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true },
      'u-dee': { name: 'Dee Dipper', route: 'author', pmids: [], domain: 'uu.nl', messages_on: true } },
    follows: [['u-ann', 'u-bob', '2026-12-01T00:00:00Z'], ['u-ann', 'u-cat', '2026-12-01T00:00:00Z']] } });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store;
    S.insert({ type: 'article', title: 'Owl sight in low light', doi: '10.7777/owl', journal: 'Brain', year: 2024, authors: ['Noctua, A'], tags: ['Vision'], abstract: 'About owls.' });
    S.insert({ type: 'article', title: 'Tau seeds in cortex', doi: '10.7777/tau', journal: 'Neuron', year: 2023, authors: ['Strix, B'], tags: ['Tau'] });
    S.insert({ type: 'article', title: 'Sleep and clearance', doi: '10.7777/sleep', journal: 'Science', year: 2022, authors: ['Alba, T'], tags: ['Sleep'] });
    S.addFollow(TESS.online.authorFollow({ id: 'A1', name: 'Athene Noctua' }, []));
  });
  await page.click('.tab[data-root=network]'); await wait(1500);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  await page.click('.tab[data-root=library]'); await wait(300); await page.click('.tab[data-root=folders]'); await wait(800);
  await page.click('.view-folders .feed-boxes'); await wait(600);
  const view = '.view-folders';
  const card = (t, v) => page.locator((v || view) + ' .pcard', { hasText: t }).first();
  const ref = (doi) => page.evaluate((d) => TESS.store.all({}).find((r) => r.doi === d) || null, doi);
  async function swipe(t, dx, v) {
    const b = await card(t, v).locator('.pcard-head').boundingBox();
    const x = b.x + (dx > 0 ? 20 : b.width - 20), y = b.y + 20;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x + dx * i / 10, y);
    await page.mouse.up(); await wait(450);
  }

  // ---- right (Personal library): the share box at once, with the paper's note; the abstract stays closed
  await page.evaluate(() => { const S = TESS.store; const r = S.all({}).find((x) => x.doi === '10.7777/owl'); r.notes = 'Read with the lab.'; S.update(r.id, r); });
  // the pen to edit: always on the paper, not only while choosing
  ok(await card('Owl sight').locator('.pcard-edit').isVisible(), 'the pen is always on the paper');
  await swipe('Owl sight', 160);
  ok(!(await page.$('.sheet')) && await card('Owl sight').locator('.pcard-tags .pcard-share-chip').isVisible(), 'swiped right: a Share chip with the keywords (no box yet)');
  const chipH = await card('Owl sight').locator('.pcard-share-chip').evaluate((c) => [c.offsetHeight, c.parentNode.querySelector('.ltag') ? c.parentNode.querySelector('.ltag').offsetHeight : 18]);
  ok(chipH[0] === chipH[1], 'the size of a keyword chip (' + chipH + ')');
  await page.mouse.click(5, 300); await wait(300);
  ok(await card('Owl sight').locator('.pcard-share-chip').count() === 0, 'a touch anywhere else: the chip goes');
  await swipe('Owl sight', 160);
  await card('Owl sight').locator('.pcard-share-chip').click(); await wait(400);
  ok(await page.$('.sheet .pcard-panel') && await card('Owl sight').locator('.pcard-panel').count() === 0, 'Share tapped: the share box opens (no panel on the paper)');
  ok(!(await card('Owl sight').evaluate((c) => c.classList.contains('is-open'))), 'the abstract stays closed');
  ok(await page.inputValue('.sheet .panel-note') === 'Read with the lab.', 'with my note on the paper');
  ok(/Send privately/.test(await page.textContent('.sheet')) && /Share publicly/.test(await page.textContent('.sheet')), 'with Send privately and Share publicly');
  ok(!/[\u2605\u2606]/.test(await page.textContent('.sheet')), 'no stars');
  await page.fill('.sheet .panel-note', 'Compare with the barn owl.'); await wait(900);
  ok((await ref('10.7777/owl')).notes === 'Compare with the barn owl.', 'the note is kept as it is typed');
  await page.click('.sheet .panel-share'); await wait(400);
  ok(/followers/.test(await page.textContent('.overlay-dialog')), 'Share publicly asks about a note');
  while (await page.$('.overlay')) { await page.keyboard.press('Escape'); await wait(200); }
  // ---- Send to third-party app: the phone's share, with the paper and how to join
  await swipe('Owl sight', 160); await card('Owl sight').locator('.pcard-share-chip').click(); await wait(400);
  await page.click('.sheet .panel-other'); await wait(300);
  const shared = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'shareText').pop());
  ok(shared && /^Ann shared this publication with you from their personal Tesseract library:\n\nhttps:\/\/doi\.org\/\S+\n\nNoctua A\. Owl sight in low light\./.test(shared[2]) &&
    /\n\n---\n\nTesseract is an open-source scientific literature organiser designed to help you collect, organise, and keep track of research publications\.\n\nConfigure it to automatically scan/.test(shared[2]) &&
    /\n\n- Android app: https:\/\/github\.com\/sourena-s\/Tesseract\/releases\/latest\n\n- Web app \(for iPhone and desktop\): https:\/\/sourena-s\.github\.io\/Tesseract\/app\/$/.test(shared[2]), 'it shares the paper: my first name, its DOI link, its reference, what Tesseract is, where to get it (' + (shared && shared[2]) + ')');
  await page.click('.sheet .panel-done'); await wait(300);
  ok(!(await page.$('.sheet')), 'Done: the box closes');

  // ---- Send privately: search the people I follow (a list drops down as I type), several at once, my note along
  await swipe('Owl sight', 160); await card('Owl sight').locator('.pcard-share-chip').click(); await wait(400);
  await page.click('.sheet .panel-send'); await wait(700);
  ok(await page.$$eval('.sheet', (n) => n.length) === 1 && /Send privately/.test(await page.textContent('.sheet .sheet-title')), 'the share box gives way to Send privately (one box)');
  ok(await page.inputValue('.sheet .send-note') === 'Compare with the barn owl.', 'my note, to change');
  ok(!(await page.$('.send-favs .send-chip')), 'nobody sent to yet: no favourites');
  await page.fill('.sheet .send-search', 'ba'); await wait(300);
  let hits = await page.$$eval('.send-drop .send-hit .person-name', (n) => n.map((x) => x.textContent));
  ok(hits.join() === 'Bob Barnowl', 'typing: the people I follow by that name drop down (' + hits + ')');
  await page.fill('.sheet .send-search', 'dee'); await wait(300);
  ok(/Nobody you follow/.test(await page.textContent('.send-drop')), 'only people I follow');
  await page.fill('.sheet .send-search', 'b'); await wait(300);
  await page.click('.send-drop .send-hit'); await wait(200);
  await page.fill('.sheet .send-search', 'cat'); await wait(300);
  await page.click('.send-drop .send-hit'); await wait(200);
  ok((await page.$$eval('.send-chosen .send-chip', (n) => n.map((x) => x.textContent))).join() === 'Bob Barnowl,Cat Catbird', 'two chosen, as chips');
  ok(/Send to 2 people/.test(await page.textContent('.sheet .btn-primary')), 'Send to 2 people');
  await page.fill('.sheet .send-note', 'For you both.');
  await page.click('.sheet .btn-primary'); await wait(1000);
  const sends = await page.evaluate(() => window.Android.__net.sends.map((x) => x.recipient + ':' + x.doi + ':' + x.note));
  ok(sends.indexOf('u-bob:10.7777/owl:For you both.') >= 0 && sends.indexOf('u-cat:10.7777/owl:For you both.') >= 0, 'sent to both, with the note: ' + sends.join(' | '));
  // the next time: those I send to most, above the search
  await swipe('Sleep and clearance', 160);
  await card('Sleep and clearance').locator('.pcard-share-chip').click(); await wait(400);
  await page.click('.sheet .panel-send'); await wait(700);
  const favs = await page.$$eval('.send-favs .send-chip', (n) => n.map((x) => x.textContent));
  ok(favs.indexOf('Bob Barnowl') >= 0 && favs.indexOf('Cat Catbird') >= 0, 'the people I send to, above the search: ' + favs);
  await page.locator('.send-favs .send-chip', { hasText: 'Cat Catbird' }).click(); await wait(200);
  ok((await page.$$eval('.send-chosen .send-chip', (n) => n.map((x) => x.textContent))).join() === 'Cat Catbird', 'chosen from the favourites');
  await page.click('.sheet .btn-primary'); await wait(900);
  ok(await page.evaluate(() => window.Android.__net.sends.some((x) => x.recipient === 'u-cat' && x.doi === '10.7777/sleep')), 'sent');

  // ---- left: marked, red, not swipeable; a tap keeps it; removed when leaving
  await swipe('Tau seeds', -160);
  ok(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed')) && /This paper will be deleted\. Tap to override\./.test(await card('Tau seeds').textContent()), 'swiped left: red, with the line (Tap to override)');
  await swipe('Tau seeds', 160);
  ok(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed')) && await card('Tau seeds').locator('.pcard-panel').count() === 0, 'red: a swipe does nothing');
  await card('Tau seeds').locator('.pcard-head').click(); await wait(300);
  ok(!(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed') || c.classList.contains('is-open'))), 'tapped: kept (neutral), not opened');
  await swipe('Tau seeds', -160);
  ok(!(await page.$('.overlay-dialog')) && await ref('10.7777/tau'), 'no question asked, still in the library for now');
  await card('Tau seeds').locator('.pcard-head').click(); await wait(300);
  ok(!(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed'))) && await card('Tau seeds').locator('.pcard-panel').count() === 0, 'tapped again: kept (no panel)');
  await swipe('Tau seeds', -160);
  await page.click('.tab[data-root=feed]'); await wait(800);
  ok(!(await ref('10.7777/tau')), 'left the library: removed');
  ok(await ref('10.7777/owl') && await ref('10.7777/sleep'), 'the others stay');

  // ---- Public library: a swipe saves it; a note typed saves it with the note; Share takes the note along
  await page.evaluate(() => {
    const oa = JSON.stringify({ id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1234/w1', display_name: 'Microglia drive tau spreading', publication_year: 2026, publication_date: '2026-12-08', type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Athene Noctua' }, author_position: 'first' }], primary_location: { source: { display_name: 'eLife' } } });
    window.Android.__feedRows = [{ follow: 1, key: 'doi:10.1234/w1', kind: 'openalex', date: '2026-12-08', raw: oa }];
    window.Android.checkFeed(true);
  });
  await wait(1500);
  const fv = '.view-feed';
  await swipe('Microglia drive', 160, fv);
  let mine = await ref('10.1234/w1');
  ok(mine && !mine.priority, 'Public library, swiped right: saved (no stars)');
  ok(await card('Microglia drive', fv).evaluate((c) => c.classList.contains('is-copied')) && await card('Microglia drive', fv).locator('.pcard-panel').count() === 0, 'green, no panel yet');
  ok(/Copied to your Personal library/.test(await card('Microglia drive', fv).textContent()) && !/Swipe right again/.test(await card('Microglia drive', fv).textContent()), 'the green line, without the swipe hint');
  const shareBtn = card('Microglia drive', fv).locator('.copied-share');
  ok(await shareBtn.isVisible() && /255, 214, 10/.test(await shareBtn.evaluate((b) => getComputedStyle(b).borderTopColor)), 'a Share button with a bright yellow border');
  await shareBtn.click(); await wait(400);
  ok(await page.$('.sheet .pcard-panel .panel-send') && await page.$('.sheet .pcard-panel .panel-share') && await page.$('.sheet .pcard-panel .panel-note'), 'tapped: the share panel (note, Send privately, Share publicly) in a box of its own');
  ok(await card('Microglia drive', fv).locator('.pcard-panel').count() === 0 && !(await card('Microglia drive', fv).evaluate((c) => c.classList.contains('is-open'))), 'the paper itself does not open');
  await page.locator('.sheet .panel-done').click(); await wait(300);
  ok(!(await page.$('.sheet')), 'Done closes the box');
  await swipe('Microglia drive', 160, fv);
  ok(await card('Microglia drive', fv).locator('.pcard-panel').count() === 1, 'swiped right again: the panel');
  ok(!/priority/i.test(await card('Microglia drive', fv).textContent()) && !(await card('Microglia drive', fv).locator('.panel-star').count()), 'no stars, no priority');
  ok(await card('Microglia drive', fv).locator('.panel-edit').isVisible(), 'the Public library panel has the pen too');
  ok(await card('Microglia drive', fv).evaluate((c) => /255, 214, 10/.test(getComputedStyle(c).borderTopColor)), 'the panel open (sharing): a bright yellow outline');
  await card('Microglia drive', fv).locator('.panel-note').fill('For the journal club.'); await wait(900);
  ok((await ref('10.1234/w1')).notes === 'For the journal club.', 'the note is kept as it is typed');
  // the first public share from here: said first that it is kept a week
  await card('Microglia drive', fv).locator('.panel-share').click(); await wait(400);
  ok(/cannot be removed from there for a week/.test(await page.textContent('.overlay-dialog')), 'first public share: the week is said first');
  await page.locator('.overlay-dialog button', { hasText: /^Share$/ }).click(); await wait(600);
  const sh = await page.evaluate(() => window.Android.__net.shares.filter((x) => x.doi === '10.1234/w1'));
  ok(sh.length === 1 && sh[0].note === 'For the journal club.' && sh[0].stars === undefined, 'shared publicly with the note, no stars');
  await card('Microglia drive', fv).locator('.panel-share').click(); await wait(500);
  ok(!(await page.$('.overlay-dialog')), 'the next time, no question');
  // its pen: the form of the paper's record in your Personal library
  await card('Microglia drive', fv).locator('.panel-edit').click(); await wait(500);
  ok(/Edit reference/.test(await page.textContent('.view:not(.is-hidden)')) && await page.evaluate(() => { const r = TESS.store.all({}).find((x) => x.doi === '10.1234/w1'); return [...document.querySelectorAll('.view:not(.is-hidden) textarea')].some((t) => t.value === r.notes); }), 'the pen: the form of your own record (with its note)');
  await page.locator('.view:not(.is-hidden) .bar .icon-btn').first().click(); await wait(600);
  ok(await card('Microglia drive', fv).locator('.pcard-panel').count() === 1, 'back: the panel open again');
  await card('Microglia drive', fv).locator('.panel-done').click(); await wait(300);
  // held a week: swiped left in the Personal library, it is not marked
  await page.click('.tab[data-root=folders]'); await wait(700);
  await swipe('Microglia drive', -160);
  ok(!(await card('Microglia drive').evaluate((c) => c.classList.contains('is-doomed'))) && /stays in your library until/.test(await page.textContent('#toasts')), 'shared this week: it cannot be removed');
  await page.click('.tab[data-root=feed]'); await wait(500);
  ok(await ref('10.1234/w1'), 'still there after leaving');

  // ---- holding chooses (no Edit tool); the open paper's pen opens the form
  await page.click('.tab[data-root=folders]'); await wait(700);
  const hb = await card('Sleep and clearance').locator('.pcard-head').boundingBox();
  await page.mouse.move(hb.x + 30, hb.y + 15); await page.mouse.down(); await wait(700); await page.mouse.up(); await wait(400);
  ok(await page.$('.view-folders.is-picking') && /Delete/.test(await page.textContent('.pick-bar')), 'held: chosen, the bar deletes the chosen papers');
  ok(await card('Sleep and clearance').locator('.pcard-edit').isVisible(), 'and a pen on the held paper');
  await page.click('.pick-bar .icon-btn'); await wait(300);
  // the open paper: the pen (always there), no quill; its note shows by itself; a swipe on the abstract works
  await card('Owl sight').locator('.pcard-title').click(); await wait(500);
  ok(await card('Owl sight').locator('.pcard-edit').isVisible() && !(await card('Owl sight').locator('.pcard-quill, .pcard-note-add').count()), 'open paper: the pen, no quill, no Write a note');
  ok(/Compare with the barn owl/.test(await card('Owl sight').locator('.pv-note-area').textContent()), 'its note shows under the title box');
  const ab = await card('Owl sight').locator('.pv-abstract, .pcard-preview p').last().boundingBox();
  await page.mouse.move(ab.x + 20, ab.y + 5); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(ab.x + 20 + 16 * i, ab.y + 5);
  await page.mouse.up(); await wait(450);
  if (!(await card('Owl sight').locator('.pcard-share-chip').count())) { await page.mouse.move(ab.x + 20, ab.y + 5); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(ab.x + 20 + 16 * i, ab.y + 5); await page.mouse.up(); await wait(450); }
  await card('Owl sight').locator('.pcard-share-chip').click(); await wait(400);
  ok(await page.$('.sheet .pcard-panel'), 'swiped on the open abstract: the Share button, and the share box');
  ok(!(await card('Owl sight').evaluate((c) => c.classList.contains('is-open'))), 'and the abstract closes');
  await page.click('.sheet .panel-done'); await wait(300);
  await card('Sleep and clearance').scrollIntoViewIfNeeded(); await wait(200);
  const hb2 = await card('Sleep and clearance').locator('.pcard-head').boundingBox();
  await page.mouse.move(hb2.x + 30, hb2.y + 15); await page.mouse.down(); await wait(700); await page.mouse.up(); await wait(400);
  ok(await page.$('.view-folders.is-picking'), 'held again: choosing');
  await card('Sleep and clearance').locator('.pcard-edit').click({ timeout: 3000 }); await wait(500);
  ok(/Edit reference/.test(await page.textContent('.view:not(.is-hidden)')), 'the pen opens the form');

  // ---- Public library, a saved paper swiped left: out of your Personal library too when you leave, unless swiped right
  await page.locator('.view:not(.is-hidden) .bar .icon-btn').first().click(); await wait(500);
  await page.evaluate(() => {
    const oa = JSON.stringify({ id: 'https://openalex.org/W2', doi: 'https://doi.org/10.1234/w2', display_name: 'Astrocytes clear tau at night', publication_year: 2026, publication_date: '2026-12-09', type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Athene Noctua' }, author_position: 'first' }], primary_location: { source: { display_name: 'eLife' } } });
    window.Android.__feedRows = [{ follow: 1, key: 'doi:10.1234/w2', kind: 'openalex', date: '2026-12-09', raw: oa }];
    window.Android.checkFeed(true);
  });
  await page.click('.tab[data-root=feed]'); await wait(1500);
  await swipe('Astrocytes clear', 160, fv);
  ok(await ref('10.1234/w2'), 'saved by a swipe');
  await swipe('Astrocytes clear', -160, fv);
  ok(!(await page.$('.overlay-dialog')) && await ref('10.1234/w2') && /It also leaves your Personal library/.test(await card('Astrocytes clear', fv).textContent()), 'swiped left: marked to leave the Personal library too, nothing asked');
  await card('Astrocytes clear', fv).locator('.pcard-head').click(); await wait(400);
  ok(await card('Astrocytes clear', fv).evaluate((c) => !c.classList.contains('is-copied') && !c.classList.contains('is-low')) && !/also leaves/.test(await card('Astrocytes clear', fv).textContent()) && await ref('10.1234/w2'), 'tapped: overridden, neutral, and its saved copy stays');
  await swipe('Astrocytes clear', 160, fv);
  ok(await card('Astrocytes clear', fv).evaluate((c) => c.classList.contains('is-copied')), 'swiped right: green again');
  await swipe('Astrocytes clear', -160, fv);
  const ac = () => card('Astrocytes clear', fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-low')) && /This paper is out of scope\. Tap to override\./.test(await ac().textContent()), 'red: Tap to override');
  await swipe('Astrocytes clear', -160, fv);
  await swipe('Astrocytes clear', 160, fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-low')), 'red: no swipe does anything');
  await ac().locator('.pcard-head').click(); await wait(400);
  ok(await ac().evaluate((c) => !c.classList.contains('is-copied') && !c.classList.contains('is-low')) && await ref('10.1234/w2'), 'red, tapped: neutral in the Public library (its saved copy not removed)');
  await swipe('Astrocytes clear', 160, fv);
  await swipe('Astrocytes clear', -160, fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-low') && !c.classList.contains('is-copied')) && await ref('10.1234/w2'), 'green, swiped left: red at once (not neutral), removed on leaving');
  await page.click('.tab[data-root=folders]'); await wait(600); await page.click('.tab[data-root=feed]'); await wait(800);
  ok(!(await ref('10.1234/w2')), 'left the Public library: out of the Personal library');

  // ---- saved from the Public library, then deleted from the Personal library: low priority in the Public library
  await page.evaluate(() => {
    const oa = JSON.stringify({ id: 'https://openalex.org/W3', doi: 'https://doi.org/10.1234/w3', display_name: 'Glymphatic flow in owls', publication_year: 2026, publication_date: '2026-12-10', type: 'article', authorships: [{ author: { id: 'A1', display_name: 'Athene Noctua' }, author_position: 'first' }], primary_location: { source: { display_name: 'eLife' } } });
    window.Android.__feedRows = [{ follow: 1, key: 'doi:10.1234/w3', kind: 'openalex', date: '2026-12-10', raw: oa }];
    window.Android.checkFeed(true);
  });
  await page.click('.tab[data-root=folders]'); await wait(400); await page.click('.tab[data-root=feed]'); await wait(1500);
  await swipe('Glymphatic flow', 160, fv);
  ok(await ref('10.1234/w3'), 'saved by a swipe');
  await page.click('.tab[data-root=folders]'); await wait(700);
  const gb = await card('Glymphatic flow').locator('.pcard-head').boundingBox();
  await page.mouse.move(gb.x + 30, gb.y + 15); await page.mouse.down(); await wait(700); await page.mouse.up(); await wait(400);
  await page.click('.pick-bar .pick-delete'); await wait(300);
  await page.locator('.overlay-dialog .dialog-buttons button', { hasText: 'Delete' }).click(); await wait(500);
  ok(!(await ref('10.1234/w3')), 'deleted from the Personal library');
  await page.click('.tab[data-root=feed]'); await wait(1200);
  ok(/Out of scope\s*2/.test(await page.textContent('.view-feed .low-part')), 'and low priority in the Public library (with the one swiped left): ' + await page.textContent('.view-feed .low-part'));

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('swipe-panel: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

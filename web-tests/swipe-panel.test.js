/*
 * Swiping papers. Right (both libraries): a panel under the title with the note, Send privately, Share
 * publicly and the note, kept as it is typed; swiped right again (or another paper tapped or swiped) it closes. Left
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
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } } } });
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

  // ---- right: the panel, the abstract stays closed
  await swipe('Owl sight', 160);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 1, 'swiped right: the panel opens');
  ok(!(await card('Owl sight').evaluate((c) => c.classList.contains('is-open'))), 'the abstract stays closed');
  ok(/Send privately/.test(await card('Owl sight').textContent()) && /Share publicly/.test(await card('Owl sight').textContent()), 'with Send privately and Share publicly');
  ok(!(await card('Owl sight').locator('.panel-star, .pcard-stars, .stars').count()) && !/[\u2605\u2606]/.test(await card('Owl sight').textContent()), 'no stars anywhere');
  await card('Owl sight').locator('.panel-note').fill('Compare with the barn owl.'); await wait(900);
  ok((await ref('10.7777/owl')).notes === 'Compare with the barn owl.', 'the note is kept as it is typed');
  ok(!(await page.$eval('.view-folders', (v) => v.classList.contains('has-filter-open'))), 'writing the note: the chips on top fold away');
  ok(!(await card('Owl sight').locator('.pv-note-save, .pv-note-delete').count()), 'no save or delete buttons: kept as typed');
  ok(await card('Owl sight').evaluate((c) => { const n = c.querySelector('.panel-note').getBoundingClientRect(), b = c.querySelector('.panel-send').getBoundingClientRect(); return b.top > n.bottom; }), 'Send and Share under the note');
  ok(await card('Owl sight').locator('.panel-edit').isVisible(), 'a pen in the panel');
  await card('Owl sight').locator('.panel-share').click(); await wait(400);
  ok(/followers/.test(await page.textContent('.overlay-dialog')), 'Share publicly from the Personal library asks about a note');
  while (await page.$('.overlay')) { await page.keyboard.press('Escape'); await wait(200); }

  // ---- Send to third-party app: the phone's share, with the paper and how to join
  if (!(await card('Owl sight').locator('.pcard-panel').count())) await swipe('Owl sight', 160);
  ok(await card('Owl sight').locator('.panel-other').isVisible(), 'a third button, Send to third-party app');
  await card('Owl sight').locator('.panel-other').click(); await wait(300);
  const shared = await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'shareText').pop());
  ok(shared && /Owl sight in low light/.test(shared[2]) && /Join it/.test(shared[2]), 'it shares the paper with how to join');
  // ---- tapped while open: only closes (no abstract), the note kept
  await card('Owl sight').locator('.panel-note').fill('Compare with the barn owl. Again.');
  await card('Owl sight').locator('.pcard-title').click(); await wait(400);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 0 && !(await card('Owl sight').evaluate((c) => c.classList.contains('is-open'))), 'tapped: the panel closes, no abstract');
  ok((await ref('10.7777/owl')).notes === 'Compare with the barn owl. Again.', 'tapped: the note is saved');
  await card('Owl sight').locator('.pcard-title').click(); await wait(400);
  ok(await card('Owl sight').evaluate((c) => c.classList.contains('is-open')), 'tapped again: it opens as usual');
  await card('Owl sight').locator('.pcard-title').click(); await wait(400);
  // ---- open: no swiping (left or right); the tick closes it; no "Saved" while writing
  await swipe('Owl sight', 160);
  await swipe('Owl sight', -160);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 1 && !(await card('Owl sight').evaluate((c) => c.classList.contains('is-doomed'))), 'open: a swipe to the left does nothing');
  await swipe('Owl sight', 160);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 1, 'open: a swipe to the right does nothing');
  await card('Owl sight').locator('.panel-note').fill('Compare with the barn owl.'); await wait(900);
  ok(!/Saved/.test(await card('Owl sight').textContent()), 'no Saved while writing');
  await card('Owl sight').locator('.panel-note-x').click(); await wait(300);
  ok((await ref('10.7777/owl')).notes === '' && await card('Owl sight').locator('.panel-note').inputValue() === '' && !(await card('Owl sight').locator('.panel-note-x').isVisible()), 'the cross over the box: the note removed');
  await card('Owl sight').locator('.panel-note').fill('Compare with the barn owl.'); await wait(900);
  ok(await card('Owl sight').evaluate((c) => { const a = c.querySelector('.panel-other').getBoundingClientRect(), b = c.querySelector('.panel-done').getBoundingClientRect(); return Math.abs(a.top - b.top) < 2 && b.left > a.left; }), 'the tick beside Send to third-party app');
  await card('Owl sight').locator('.panel-done').click(); await wait(300);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 0 && (await ref('10.7777/owl')).notes === 'Compare with the barn owl.', 'the tick: closed, the note kept');
  // a tap outside the papers closes it too
  await swipe('Owl sight', 160);
  await page.mouse.click(5, 5); await wait(300);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 0, 'a tap elsewhere on the screen: closed');
  // ---- the pen, and back: the panel open again, at the same scroll
  await page.evaluate(() => { const v = document.querySelector('.view-folders .view-body'); v.style.maxHeight = '420px'; });
  await swipe('Sleep and clearance', 160);
  await page.evaluate(() => { const v = document.querySelector('.view-folders .view-body'); v.scrollTop = v.scrollHeight; });
  const top0 = await page.evaluate(() => document.querySelector('.view-folders .view-body').scrollTop);
  ok(top0 > 0, 'the list is scrolled (' + top0 + ')');
  await card('Sleep and clearance').locator('.panel-edit').click(); await wait(500);
  ok(/Edit reference/.test(await page.textContent('.view:not(.is-hidden)')), 'the panel\u2019s pen opens the form');
  await page.locator('.view:not(.is-hidden) .bar .icon-btn').first().click(); await wait(600);
  ok(await card('Sleep and clearance').locator('.pcard-panel').count() === 1, 'back from the form: the panel is open again');
  ok(!(await card('Sleep and clearance').evaluate((c) => c.classList.contains('is-open'))), 'and its abstract closed');
  ok(await page.evaluate(() => document.querySelector('.view-folders .view-body').scrollTop) === top0, 'at the same scroll');
  await card('Sleep and clearance').locator('.panel-done').click(); await wait(300);

  // ---- another paper tapped: the panel closes (and nothing opens); swiped right again: closes
  await swipe('Owl sight', 160);
  await card('Tau seeds').locator('.pcard-title').click(); await wait(400);
  ok(await page.locator(view + ' .pcard-panel').count() === 0, 'another paper tapped: the panel closes');
  ok(!(await card('Tau seeds').evaluate((c) => c.classList.contains('is-open'))), 'and that paper does not open');

  // ---- left: marked, faint, kept by swiping right; removed when leaving
  await swipe('Tau seeds', -160);
  ok(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed')) && /This paper will be deleted\. Swipe again to override\./.test(await card('Tau seeds').textContent()), 'swiped left: faint, with the line');
  await swipe('Tau seeds', -160);
  ok(!(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed'))) && await card('Tau seeds').locator('.pcard-panel').count() === 0, 'swiped left again: kept (neutral)');
  await swipe('Tau seeds', -160);
  ok(!(await page.$('.overlay-dialog')) && await ref('10.7777/tau'), 'no question asked, still in the library for now');
  await swipe('Tau seeds', 160);
  ok(!(await card('Tau seeds').evaluate((c) => c.classList.contains('is-doomed'))) && await card('Tau seeds').locator('.pcard-panel').count() === 0, 'swiped right: kept (no panel)');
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
  // the open paper: no pen, no quill; its note shows by itself; a swipe on the abstract works
  await card('Owl sight').locator('.pcard-title').click(); await wait(500);
  ok(!(await card('Owl sight').locator('.pcard-edit').isVisible()) && !(await card('Owl sight').locator('.pcard-quill, .pcard-note-add').count()), 'open paper: no pen, no quill, no Write a note');
  ok(/Compare with the barn owl/.test(await card('Owl sight').locator('.pv-note-area').textContent()), 'its note shows under the title box');
  const ab = await card('Owl sight').locator('.pv-abstract, .pcard-preview p').last().boundingBox();
  await page.mouse.move(ab.x + 20, ab.y + 5); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(ab.x + 20 + 16 * i, ab.y + 5);
  await page.mouse.up(); await wait(450);
  ok(await card('Owl sight').locator('.pcard-panel').count() === 1, 'swiped on the open abstract: the panel');
  ok(!(await card('Owl sight').evaluate((c) => c.classList.contains('is-open'))), 'and the abstract closes');
  await card('Owl sight').locator('.pcard-title').click(); await wait(300);   // closed again
  await card('Sleep and clearance').scrollIntoViewIfNeeded(); await wait(200);
  const hb2 = await card('Sleep and clearance').locator('.pcard-head').boundingBox();
  await page.mouse.move(hb2.x + 30, hb2.y + 15); await page.mouse.down(); await wait(700); await page.mouse.up(); await wait(400);
  ok(await page.$('.view-folders.is-picking'), 'held again: choosing');
  await card('Sleep and clearance').locator('.pcard-edit').click({ timeout: 3000 }); await wait(500);
  ok(/Edit reference/.test(await page.textContent('.view:not(.is-hidden)')), 'the pen opens the form');

  // ---- Public library, swiped left: also out of your Personal library, without a question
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
  ok(!(await page.$('.overlay-dialog')) && !(await ref('10.1234/w2')), 'swiped left: out of the Personal library, nothing asked');
  const ac = () => card('Astrocytes clear', fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-low')) && /Swipe right to override\./.test(await ac().textContent()), 'red: swipe right to override');
  await swipe('Astrocytes clear', -160, fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-low')) && !(await ref('10.1234/w2')), 'red: a swipe to the left does nothing');
  await swipe('Astrocytes clear', 160, fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-copied') && !c.classList.contains('is-low')) && await ref('10.1234/w2'), 'red, swiped right: green, saved (not neutral)');
  await swipe('Astrocytes clear', -160, fv);
  ok(await ac().evaluate((c) => c.classList.contains('is-low') && !c.classList.contains('is-copied')) && !(await ref('10.1234/w2')), 'green, swiped left: red at once (not neutral)');

  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('swipe-panel: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

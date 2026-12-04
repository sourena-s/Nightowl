/*
 * Authors tab: joining the network, verification, reading, profiles, messages, sharing, blocking, sample data.
 * Uses the fake network in mock-bridge.js. Run: node web-tests/people.test.js (screenshots in web-tests/out/people-*.png)
 */
'use strict';
const path = require('path');
const { openApp, goSearch } = require('./harness');
const OUT = path.join(__dirname, 'out');

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}
function ok(c, label) { eq(!!c, true, label); }
const settle = (page, ms) => page.waitForTimeout(ms || 250);
const text = (page, sel) => page.evaluate((s) => { const n = document.querySelector(s); return n ? n.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const texts = (page, sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()), sel);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, 'people-' + name + '.png') });
const calls = (page, name) => page.evaluate((n) => window.Android.__calls.filter((c) => c[0] === 'cloudCall' && c[2].indexOf(n) >= 0), name);
const back = (page) => page.evaluate(() => window.__owlBack());
const visible = (sel) => '.view:not(.is-hidden) ' + sel;

const MEMBERS = {
  'u-ann': { name: 'Ann M\u00fcller', affiliation: 'Department of Neurology, Erasmus MC', route: 'author', pmids: [111, 222], domain: 'erasmusmc.nl',
    messages_on: true, orcid: '0000-0002-1825-0097', scholar: 'AbCdEf123456' },
  'u-cat': { name: 'Cat Annan', affiliation: 'Glia Lab, Leiden', route: 'endorsed', pmids: [333], endorsed_by: 'Dee Dorsal', domain: 'leiden.example', messages_on: false },
};

const FN_FOUND = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, domain: 'erasmusmc.nl', free_mail: false, member: null, endorsement: null }]; },
  check_author: function (b, net) {
    net.members[net.session.user] = { name: 'Bob de Vries', affiliation: 'Erasmus MC', route: 'author', pmids: [444], domain: 'erasmusmc.nl', messages_on: false };
    return [200, { found: true, member: { name: 'Bob de Vries', route: 'author', affiliation: 'Erasmus MC', pmids: [444] } }];
  }
};`;
const FN_COAUTHOR = `window.__pending = false;
window.__netFn = {
  status: function (b, net) {
    return [200, { email: net.session.email, domain: 'erasmusmc.nl', free_mail: false, member: null,
      endorsement: window.__pending ? { status: 'pending', pmid: 111, title: 'Microglia and ageing', endorser: 'Ann M\\u00fcller', endorser_email: 'a***@erasmusmc.nl' } : null }];
  },
  check_author: function () { return [200, { found: false, domain: 'erasmusmc.nl', free_mail: false }]; },
  find_endorsers: function (b) {
    if (b.query !== 'Muller') return [200, { by: 'name', endorsers: [] }];
    return [200, { by: 'name', endorsers: [
      { name: 'Ann M\\u00fcller', email: 'a.muller@erasmusmc.nl', domain: 'erasmusmc.nl', affiliation: 'Erasmus MC',
        paper: { pmid: 111, title: 'Microglia and ageing', journal: 'Brain Research', year: 2024 } },
      { name: 'Ann M\\u00fcller', email: 'a.muller@erasmusmc.nl', domain: 'erasmusmc.nl', affiliation: 'Erasmus MC',
        paper: { pmid: 222, title: 'Older work', journal: 'Brain Research', year: 2019 } }] }];
  },
  send_address_code: function (b) { window.__code = b; return [200, { sent: true, email: b.local + '@erasmusmc.nl' }]; },
  request_endorsement: function (b) { window.__request = b; window.__pending = true; return [200, { sent: true, endorser: 'Ann M\\u00fcller' }]; }
};`;
const FN_GMAIL = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, domain: 'gmail.com', free_mail: true, member: null, endorsement: null }]; },
  check_author: function () { return [200, { found: false, domain: 'gmail.com', free_mail: true }]; }
};`;

async function openAuthors(page) {
  await page.click('.tab[data-root=network]');
  await settle(page);
}

/** A real JPEG made in the page, as the native picker would deliver it. */
async function makePhoto(page) {
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600; c.height = 400;
    const x = c.getContext('2d');
    x.fillStyle = '#2b5'; x.fillRect(0, 0, 600, 400);
    x.fillStyle = '#fc3'; x.beginPath(); x.arc(300, 200, 120, 0, 7); x.fill();
    window.Android.__photo = c.toDataURL('image/jpeg', 0.9);
  });
}

(async () => {
  // ------------------------------------------------------------------ not set up: author search still works
  let app = await openApp();
  let page = app.page;
  eq(await texts(page, '.tab-label'), ['Private library', 'Public library', 'Search', 'My network'], 'four tabs: one Search, and My network');
  ok(!(await page.$('.view-library .modes')), 'no search modes in the library any more');
  await openAuthors(page);
  eq(await text(page, '.view-network .empty-title'), 'The network is not set up', 'without a project the network part says so');
  ok(await page.isVisible('.view-network .owl-quill'), 'owl with a quill shown');
  ok(!(await page.$('.view-network .empty .btn')), 'no sample data any more');
  eq(await texts(page, '.view-network .section-title'), ['Reading'], 'the authors you read are still listed');
  // Search: one box, Papers and Authors under it; the text is carried across
  await goSearch(page, 'library');
  await page.fill('.view-library .search-input', 'noctua');
  await settle(page, 300);
  await page.click('.view-library .search-mode button[data-mode=people]');
  await settle(page, 300);
  eq(await page.inputValue('.people-search input'), 'noctua', 'the text moves to Authors');
  ok(await page.isVisible('.view-people .kw-row'), 'topic field appears while searching');
  ok(!(await page.isVisible('.people-hint')), 'hint hidden while searching');
  await page.click('.view-people .search-mode button[data-mode=library]');
  await settle(page, 300);
  eq(await page.inputValue('.view-library .search-input'), 'noctua', 'and back to Papers');
  await page.click('.tab[data-root=folders]'); await settle(page);
  await page.click('.tab[data-root=search]'); await settle(page);
  ok(await page.isVisible('.view-library'), 'the Search tab remembers Papers');
  await page.click('.view-library .search-mode button[data-mode=people]'); await settle(page, 300);
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'cloudCall').length), 0, 'no network calls when not set up');
  await back(page);
  await settle(page);
  eq(await page.inputValue('.people-search input'), '', 'back clears the search');
  await app.browser.close();

  // ------------------------------------------------------------------ joining as a corresponding author
  app = await openApp({ cloud: { code: '123456', members: JSON.parse(JSON.stringify(MEMBERS)) }, cloudScript: FN_FOUND });
  page = app.page;
  await openAuthors(page);
  eq(await text(page, '.join-title'), 'Join the Nightowl network', 'signed out: join screen');
  await page.fill('.join input[type=email]', 'Bob@ErasmusMC.nl');
  await page.click('.join .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.codeSentTo), 'bob@erasmusmc.nl', 'code sent to the lower-cased address');
  await page.fill('.code-input', '000000');
  await page.click('.join-code .btn-primary');
  await settle(page);
  ok((await text(page, '#toasts')).indexOf('not right') >= 0, 'wrong code refused');
  await page.fill('.code-input', '123 456');
  await page.click('.join-code .btn-primary');
  await page.waitForSelector('.dialog-title');
  eq(await text(page, '.dialog-title'), 'Welcome, Bob de Vries', 'verified from PubMed and welcomed');
  ok((await text(page, '.dialog-body')).indexOf('Messages are off until you turn them on') >= 0, 'told that messages start off');
  await page.click('.dialog .btn');
  await settle(page, 400);
  ok(await page.isVisible('.msg-off'), 'home says messages are off');

  // ------------------------------------------------------------------ search, profile, read
  await goSearch(page, 'people');
  await page.fill('.people-search input', 'mul');
  await page.waitForSelector('.author-results .person-row.has-avatar');
  eq(await texts(page, '.author-results .person-row.has-avatar .person-name'), ['Ann M\u00fcller'], 'network search folds accents');
  ok((await texts(page, '.author-results .section-title')).indexOf('On Nightowl') >= 0, 'network results labelled');
  ok((await texts(page, '.author-results .section-title')).indexOf('Published authors') >= 0, 'published authors searched too');
  await page.click('.author-results .person-row.has-avatar');
  await settle(page);
  eq(await text(page, '.profile-name'), 'Ann M\u00fcller', 'profile opens');
  eq(await texts(page, '.profile-sub'), ['Department of Neurology, Erasmus MC', 'Verified address at erasmusmc.nl'], 'profile shows the verified domain, not papers');
  ok(!(await page.$('.profile-papers')), 'no "papers that verified them"');
  eq(await texts(page, '.profile-link-label'), ['ORCID', 'Google Scholar'], 'ORCID and Scholar links');
  eq(await text(page, '.profile-link-value'), '0000-0002-1825-0097', 'ORCID shown');
  await page.click('.profile-link:nth-child(2)');
  eq((await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'openUrl').pop()))[1], 'https://scholar.google.com/citations?user=AbCdEf123456', 'Scholar link opens');
  ok(await page.isVisible('.profile .owl-quill'), 'no photo: the owl placeholder');
  eq(await texts(page, '.profile-actions .btn'), ['Follow', 'Read', 'Message'], 'follow, read and message buttons');
  await shot(page, 'profile');

  // Read: private, papers only
  await page.click('.profile-actions .btn:nth-child(2)');
  await settle(page, 200);
  eq(await text(page, '.sheet-title'), 'Read Ann M\u00fcller', 'read sheet');
  eq(await texts(page, '.sheet .choice-title'), ['All their new papers', 'Only as senior or corresponding author'], 'paper choices');
  ok(!(await page.$('.sheet .switch')), 'no shares switch: shares come with following');
  ok((await text(page, '.sheet')).indexOf('Reading is private: they are not told.') >= 0, 'says reading is private');
  await shot(page, 'read-sheet');
  await page.click('.sheet .btn-quiet');
  await settle(page, 200);
  eq(await page.evaluate(() => window.Android.__net.follows.length), 0, 'reading tells the network nothing');

  // Follow: public
  await page.click('.profile-actions .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.follows.map((f) => [f[0], f[1]])), [['u-me', 'u-ann']], 'following stored on the network');
  eq(await text(page, '.profile-rel'), 'Following', 'shows following');

  // Ann reads back: badge and the new reader
  await page.evaluate(() => { window.Android.__net.follows.push(['u-ann', 'u-me', '2026-12-03T10:05:00Z', true]); window.Android.__net.now = '2026-12-03T10:06:00Z'; });
  await page.evaluate(() => window.OWL.people.poll());
  await settle(page);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=network]'); return [b.hidden, b.textContent]; }), [false, '1'], 'badge counts the new follower');
  await back(page);
  await settle(page);
  await page.fill('.people-search input', '');
  await openAuthors(page);
  await settle(page, 300);
  eq(await text(page, '.people-home .section-title'), 'New follower', 'new follower listed');
  eq(await text(page, '.new-follower .person-sub:last-child'), 'Followed you back', 'says they followed back');
  eq((await texts(page, '.net-tabs button')).map((t) => t.replace(/\d+$/, '')), ['Messages', 'Following', 'Followers', 'Reading'], 'My network: messages, following, followers, reading');
  await page.click('.net-tabs button[data-section=following]');
  await settle(page, 300);
  ok((await texts(page, '.net-pane .person-name')).indexOf('Ann M\u00fcller') >= 0, 'the people I follow are listed');
  await page.click('.net-tabs button[data-section=followers]');
  await settle(page, 300);
  ok((await texts(page, '.net-pane .person-name')).indexOf('Ann M\u00fcller') >= 0, 'my followers are listed');
  await page.click('.net-tabs button[data-section=reading]');
  await settle(page, 200);
  ok((await texts(page, '.net-pane .person-name, .net-pane .note-line')).length >= 1, 'the authors I read (or how to start)');
  await shot(page, 'my-network');
  await page.click('.net-tabs button[data-section=messages]');
  await settle(page, 300);

  // ------------------------------------------------------------------ messages are off until switched on
  await page.click('.new-follower .person-row');
  await settle(page);
  ok(await page.isDisabled('.profile-actions .btn:nth-child(3)'), 'message disabled while my messages are off');
  ok((await text(page, visible('.profile .note-line:not(.profile-explain)'))).indexOf('Your messages are off') === 0, 'says why');
  await page.click(visible('.profile .inline-link'));
  await settle(page);
  eq(await text(page, visible('.bar-title')), 'Your profile', 'own profile opens');
  eq(await page.getAttribute(visible('.profile .switch'), 'aria-checked'), 'false', 'messages switch starts off');
  ok((await text(page, visible('.setting-sub'))).indexOf('Off:') === 0, 'switch explains off');
  await page.click(visible('.profile .switch'));
  await settle(page);
  eq(await page.getAttribute(visible('.profile .switch'), 'aria-checked'), 'true', 'messages switched on');
  eq(await page.evaluate(() => window.Android.__net.members['u-me'].messages_on), true, 'saved on the server');

  // ORCID and photo
  await page.click(visible('.profile-link.is-empty'));
  await settle(page, 150);
  await page.fill('.dialog input', '12345');
  await page.click('.dialog .btn-primary');
  await settle(page);
  ok((await text(page, '#toasts')).indexOf('An ORCID looks like') >= 0, 'bad ORCID explained');
  await page.click(visible('.profile-link.is-empty'));
  await settle(page, 150);
  await page.fill('.dialog input', 'https://orcid.org/0000-0001-2345-678x');
  await page.click('.dialog .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.members['u-me'].orcid), '0000-0001-2345-678X', 'ORCID taken from a link');
  await makePhoto(page);
  await page.click(visible('.profile-photo'));
  await settle(page, 150);
  await page.click('.sheet .action:nth-child(1)');
  await page.waitForSelector('.crop-stage');
  eq(await text(page, visible('.bar-title')), 'Crop photo', 'crop screen');
  await page.waitForFunction(() => !document.querySelector('.view:not(.is-hidden) .footer-bar .btn-primary').disabled);
  await page.fill('.crop-zoom', '2');
  await page.dispatchEvent('.crop-zoom', 'input');
  const box = await page.$eval('.crop-stage', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
  await page.mouse.move(box.x + box.w / 2, box.y + box.w / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.w / 2 + 40, box.y + box.w / 2 + 10, { steps: 5 });
  await page.mouse.up();
  await shot(page, 'crop');
  await page.click(visible('.footer-bar .btn-primary'));
  await settle(page, 400);
  const photo = await page.evaluate(() => window.Android.__net.members['u-me'].photo);
  ok(/^data:image\/jpeg;base64,/.test(photo || '') && photo.length < 60000, 'cropped JPEG saved, under the size limit');
  eq(await page.evaluate((p) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.width, i.height]); i.src = p; }), photo), [512, 512], 'photo is 512 x 512');
  ok(await page.isVisible(visible('.profile .avatar img')), 'photo shown on the profile');
  await shot(page, 'own-profile');
  await back(page);
  await settle(page);
  ok(!(await page.isDisabled(visible('.profile-actions .btn:nth-child(3)'))), 'message enabled once both are on');

  // ------------------------------------------------------------------ a thread
  await page.click(visible('.profile-actions .btn:nth-child(3)'));
  await settle(page);
  ok(await page.isVisible('.msgs-empty'), 'empty thread hint');
  await page.fill('.msg-input', 'x'.repeat(450));
  eq(await text(page, '.msg-count'), '50 left', 'counter near the limit');
  await page.fill('.msg-input', '  Have you seen PMID 333?  ');
  await page.click('.msg-send');
  await settle(page);
  eq(await texts(page, '.msg.is-mine .msg-body'), ['Have you seen PMID 333?'], 'sent message shown');
  await page.evaluate(() => window.Android.__net.messages.push({ id: 900, sender: 'u-ann', recipient: 'u-me', body: 'Yes! <b>great</b> paper', at: new Date().toISOString(), read: false }));
  await page.waitForTimeout(10600);
  eq(await texts(page, '.msg:not(.is-mine) .msg-body'), ['Yes! <b>great</b> paper'], 'reply appears, as text');
  ok((await calls(page, 'mark_read')).length >= 1, 'reply marked read');
  await shot(page, 'thread');
  await page.click('.msg:not(.is-mine)');
  await settle(page, 150);
  await page.click('.sheet .action:nth-child(2)');
  await settle(page, 150);
  await page.fill('.report-input', 'spam');
  await page.click('.dialog .btn-danger');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.reports), [{ target: 'u-ann', message_id: 900, reason: 'spam' }], 'message reported with reason');

  // ------------------------------------------------------------------ sharing and the timeline
  const refId = await page.evaluate(() => OWL.store.importRefs([OWL.model.normalizeRef({ type: 'article', title: 'Owls at night: a reading study', doi: '10.7777/owls.night', journal: 'Journal of Owl Studies', year: 2025, authors: ['Noctua, Athene'] })]).ids[0]);
  await page.evaluate((id) => window.__openDetailForTest(id), refId);
  await settle(page);
  await page.click(visible('.bar .icon-btn[aria-label=Share]'));
  await settle(page, 150);
  eq((await texts(page, '.sheet .action-label'))[0], 'Share with your followers', 'share with followers offered first');
  eq((await texts(page, '.sheet .action-label')).slice(0, 2), ['Share with your followers', 'Send to one person'], 'share and send offered');
  await page.click('.sheet .action:nth-child(1)');
  await settle(page, 200);
  ok((await text(page, '.sheet-title')).indexOf('Share with your followers') === 0, 'a sheet asks for an optional note');
  await page.fill('.sheet .note-input', 'The methods are worth a look');
  await page.click('.sheet .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.shares.map((x) => [x.sharer, x.doi, x.title, x.note])), [['u-me', '10.7777/owls.night', 'Owls at night: a reading study', 'The methods are worth a look']], 'shared with a short note');
  ok((await text(page, '#toasts')).indexOf('Shared with your followers') >= 0, 'confirmed');
  await page.evaluate(() => window.Android.__net.shares.push({ id: 7, sharer: 'u-ann', doi: '10.5555/shared.1', title: 'A paper Ann shared', journal: 'Brain', year: 2026, note: 'Look at figure 2', at: new Date().toISOString() }));
  await page.evaluate(() => window.OWL.people.poll());
  await settle(page, 400);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=feed]'); return [b.hidden, b.textContent]; }), [false, '1'], 'New tab counts the shared paper');
  await page.evaluate(() => { while (window.__owlBack()) { /* close everything */ } });
  await page.click('.tab[data-root=feed]');
  await settle(page, 400);
  eq(await page.getAttribute('.view-feed .book', 'title'), 'A paper Ann shared', 'public library: the shared paper');
  eq(await text(page, '.view-feed .plate-name'), 'From authors you follow and read', 'on the pooled shelf (no topics yet)');
  ok(await page.$('.view-feed .book.is-fresh'), 'marked as new');
  await shot(page, 'timeline');
  eq(await page.evaluate(() => document.querySelector('.tab-badge[data-for=feed]').hidden), true, 'seen once shown');
  // a server without the newer functions still shows what was shared
  await page.evaluate(() => { window.Android.__net.oldServer = true; });
  await goSearch(page, 'library'); await page.click('.tab[data-root=feed]');
  await settle(page, 600);
  eq(await page.$$eval('.view-feed .book', (n) => n.length), 1, 'works with a server that lacks papers sent to you');
  eq(app.errors, [], 'no errors with the older server');
  await page.evaluate(() => { window.Android.__net.oldServer = false; });
  // a paper opens with who shared it and their note
  await page.click('.view-feed .book');
  await settle(page, 200);
  eq(await text(page, '.sheet .paper-title'), 'A paper Ann shared', 'paper sheet shows the title');
  eq(await text(page, '.sheet .sender-line'), 'Shared by', 'says it was shared');
  eq(await text(page, '.sheet .sender-name'), 'Ann M\u00fcller', 'who shared it');
  eq(await texts(page, '.sheet .sender-sub').then((x) => x.slice(0, 2)), ['Department of Neurology, Erasmus MC', 'Verified address at erasmusmc.nl'], 'with their institution');
  eq(await text(page, '.sheet .sender-note'), 'Look at figure 2', 'and their note');
  await shot(page, 'paper-sheet');
  await page.click('.sheet .sender-card');
  await settle(page, 250);
  eq(await text(page, visible('.profile-name')) || await text(page, visible('.bar-title')), 'Ann M\u00fcller', 'the sender opens their profile');
  await back(page);
  await settle(page, 200);
  // remove from the Public library
  await page.click('.view-feed .book');
  await settle(page, 200);
  eq((await texts(page, '.sheet .action-label')).slice(-1)[0], 'Remove from Public library', 'removal offered');
  await page.click('.sheet .action.is-danger');
  await settle(page, 300);
  eq(await page.$$eval('.view-feed .book', (n) => n.length), 0, 'removed from the shelf');
  eq(await page.evaluate(() => JSON.parse(OWL.store.getMeta('public_hidden', '[]'))), ['s7'], 'and kept removed');
  // another paper, then add it
  await page.evaluate(() => window.Android.__net.shares.push({ id: 8, sharer: 'u-ann', doi: '10.5555/shared.2', title: 'A second paper Ann shared', journal: 'Brain', year: 2026, at: new Date().toISOString() }));
  await page.evaluate(() => window.__owlRenderFeed && window.__owlRenderFeed());
  await goSearch(page, 'library'); await page.click('.tab[data-root=feed]');
  await settle(page, 500);
  await page.click('.view-feed .book');
  await settle(page, 200);
  ok(!(await page.$('.sheet .sender-note')), 'no note, none shown');
  await page.click('.sheet .action:nth-child(2)');
  await settle(page);
  eq(await text(page, visible('.d-title')), 'A second paper Ann shared', 'shared paper added to the library');
  await back(page);
  await settle(page);

  // sending a paper privately to Ann (she takes messages)
  await page.evaluate((id) => window.__openDetailForTest(id), refId);
  await settle(page);
  await page.click(visible('.bar .icon-btn[aria-label=Share]'));
  await settle(page, 150);
  await page.click('.sheet .action:nth-child(2)');
  await settle(page, 300);
  ok((await texts(page, '.sheet .person-name')).indexOf('Ann M\u00fcller') >= 0, 'people you messaged are listed');
  await page.fill('.sheet .search-input', 'cat');
  await settle(page, 700);
  ok((await texts(page, '.sheet .person-rel')).indexOf('Messages off') >= 0, 'someone with messages off is marked');
  await page.fill('.sheet .search-input', '');
  await page.fill('.sheet .search-input', 'ann');
  await settle(page, 700);
  await page.locator('.sheet .person-row', { hasText: 'Ann' }).first().click();
  await settle(page, 250);
  await page.fill('.sheet .note-input', 'For your grant');
  await page.click('.sheet .btn-primary');
  await settle(page, 300);
  eq(await page.evaluate(() => window.Android.__net.sends.map((x) => [x.sender, x.recipient, x.doi, x.note])), [['u-me', 'u-ann', '10.7777/owls.night', 'For your grant']], 'sent privately with a note');
  await page.evaluate(() => { while (window.__owlBack()) { /* close everything */ } });
  // a paper sent to me shows on its own shelf with the sender
  await page.evaluate(() => window.Android.__net.sends.push({ id: 31, sender: 'u-ann', recipient: 'u-me', doi: '10.5555/sent.1', title: 'A paper sent to me', journal: 'Brain', year: 2026, note: 'Thought of you', at: new Date().toISOString() }));
  await goSearch(page, 'library'); await page.click('.tab[data-root=feed]');
  await settle(page, 600);
  ok((await texts(page, '.view-feed .plate-name'))[0].indexOf('Sent to you') === 0, 'a Sent to you shelf comes first');
  await page.locator('.view-feed .book', { hasText: 'A paper sent to me' }).click();
  await settle(page, 200);
  eq(await text(page, '.sheet .sender-line'), 'Sent to you by', 'says it was sent privately');
  eq(await text(page, '.sheet .sender-note'), 'Thought of you', 'with the note');
  await page.click('.sheet .action.is-danger');
  await settle(page, 400);
  eq(await page.evaluate(() => window.Android.__net.sends.filter((x) => x.recipient === 'u-me').length), 0, 'removing deletes my copy on the server');
  await page.evaluate(() => { while (window.__owlBack()) { /* close everything */ } });

  // unfollowing
  await goSearch(page, 'people');
  await page.fill('.people-search input', 'ann');
  await page.waitForSelector('.author-results .person-row.has-avatar');
  await page.click('.author-results .person-row.has-avatar');
  await settle(page);
  eq(await text(page, visible('.profile-actions .btn:nth-child(1)')), 'Following', 'following button');
  await page.click(visible('.profile-actions .btn:nth-child(1)'));
  await settle(page, 150);
  eq(await texts(page, '.sheet .action-label'), ['Unfollow'], 'unfollow offered');
  await page.click('.sheet .action');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.follows.filter((f) => f[0] === 'u-me' && f[1] === 'u-ann').length), 0, 'unfollowed');
  eq(await text(page, visible('.profile-actions .btn:nth-child(1)')), 'Follow back', 'she still follows me: follow back');
  ok(!(await page.isDisabled(visible('.profile-actions .btn:nth-child(3)'))), 'messaging needs no follow, only both switches on');

  // ------------------------------------------------------------------ block
  await page.click(visible('.bar .icon-btn[aria-label=More]'));
  await settle(page, 150);
  eq(await texts(page, '.sheet .action-label'), ['Remove follower', 'Block', 'Report'], 'member menu');
  await page.click('.sheet .action:nth-child(2)');
  await settle(page, 150);
  await page.click('.dialog .btn-danger');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.blocks), [['u-me', 'u-ann']], 'block stored');
  eq(app.errors, [], 'no page errors (corresponding author run)');
  await app.browser.close();

  // ------------------------------------------------------------------ joining as a coauthor
  app = await openApp({ cloud: { code: '123456', members: JSON.parse(JSON.stringify(MEMBERS)), session: { email: 'bob@erasmusmc.nl', user: 'u-bob' } }, cloudScript: FN_COAUTHOR });
  page = app.page;
  await openAuthors(page);
  await page.waitForSelector('.join-title');
  eq(await text(page, '.join-title'), 'Not found as a corresponding author', 'not found on PubMed');
  await page.click('.join .btn-primary');
  await settle(page);
  await page.fill('.endorse input[type=search]', 'Muller');
  await page.click('.endorse .btn-outline');
  await settle(page, 300);
  const choices = await page.$$('.choice');
  eq(choices.length, 2, 'one choice per evidence paper');
  await choices[0].click();
  eq(await text(page, '.input-suffix'), '@erasmusmc.nl', 'domain frozen to the endorser\u2019s');
  ok((await text(page, '.endorse-details')).indexOf('a.muller@erasmusmc.nl') >= 0, 'endorser\u2019s address shown in full');
  ok((await text(page, '.endorse-details')).indexOf('Microglia and ageing') >= 0, 'evidence paper named');
  await page.fill('.endorse-details input[autocomplete=name]', 'Bob de Vries');
  await page.fill('.input-local', 'bob');
  await page.click('.endorse-details .btn-outline');
  await settle(page, 300);
  eq(await page.evaluate(() => window.__code), { action: 'send_address_code', endorser_email: 'a.muller@erasmusmc.nl', pmid: 111, name: 'Bob de Vries', local: 'bob' }, 'code asked for the chosen paper');
  await page.fill('.endorse-code input', '123456');
  eq(await text(page, '.footer-bar .btn-primary'), 'Ask Ann M\u00fcller to endorse me', 'names who will be asked');
  await page.click('.footer-bar .btn-primary');
  await settle(page, 400);
  eq(await page.evaluate(() => window.__request), { action: 'request_endorsement', code: '123456' }, 'request sent with the code');
  eq(await text(page, '.join-title'), 'Waiting for Ann M\u00fcller', 'pending screen');
  eq(app.errors, [], 'no page errors (coauthor run)');
  await app.browser.close();

  app = await openApp({ cloud: { code: '1', members: MEMBERS, session: { email: 'bob@gmail.com', user: 'u-bob' } }, cloudScript: FN_GMAIL });
  page = app.page;
  await openAuthors(page);
  await page.waitForSelector('.join-title');
  ok((await text(page, '.join')).indexOf('endorse my registration') >= 0, 'free mail: can ask a corresponding author for endorsement');
  await app.browser.close();

  console.log('people: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

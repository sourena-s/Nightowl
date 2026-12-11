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
const back = (page) => page.evaluate(() => window.__tessBack());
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
  },
  my_papers: function () {
    return [200, { domain: 'erasmusmc.nl', papers: [{ pmid: 444, title: 'Microglial priming in human cortex', journal: 'Nature Neuroscience', year: 2025,
      authors: [{ name: 'Ann Noctua', affiliation: 'Erasmus MC' }, { name: 'Tyto Alba', affiliation: 'Erasmus MC' }, { name: 'Eva Smit', affiliation: null }] }], invites_left: 3 }];
  },
  invite_coauthors: function (b) { window.__invite = b; return [200, { sent: b.invites.length, emails: b.invites.map(function (x) { return x.local + '@erasmusmc.nl'; }) }]; }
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
  eq(await texts(page, '.tab-label'), ['Personal library', 'Public library', 'Search', 'My network'], 'four tabs: one Search, and My network');
  ok(!(await page.$('.view-library .modes')), 'no search modes in the library any more');
  await openAuthors(page);
  eq(await text(page, '.view-network .empty-title'), 'The network is not set up', 'without a project the network part says so');
  ok(await page.isVisible('.view-network .tesseract-quill'), 'tesseract with a quill shown');
  ok(!(await page.$('.view-network .empty .btn')), 'no sample data any more');
  eq(await texts(page, '.view-network .section-title'), [], 'what you read is in the Public library menu now');
  // author search sits at the top of My network
  ok(await page.isVisible('.view-network .people-search input'), 'a search box at the top of My network');
  eq(await page.getAttribute('.view-network .people-search input', 'placeholder'), 'Search your network, reading and shares', 'it searches what is already yours');
  await page.fill('.people-search input', 'noctua');
  await settle(page, 300);
  ok(!(await page.$('.view-network .kw-row')), 'no online author search here any more');
  ok((await text(page, '.view-network .local-results')).indexOf('use Search') >= 0, 'nothing of yours matches: points to Search');
  ok(!(await page.isVisible('.people-main')), 'the rest of My network is hidden while searching');
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'cloudCall').length), 0, 'no network calls when not set up');
  await back(page);
  await settle(page);
  eq(await page.inputValue('.people-search input'), '', 'back clears the search');
  await app.browser.close();

  // ------------------------------------------------------------------ every address gets an emailed code, typed in the same box
  app = await openApp({ cloud: { code: '123456', members: JSON.parse(JSON.stringify(MEMBERS)) }, cloudScript: FN_FOUND });
  page = app.page;
  await openAuthors(page);
  await page.fill('.join input[type=email]', 'Sourena.Soheili@gmail.com');
  await page.click('.join .btn-primary');
  await settle(page, 500);
  eq(await page.evaluate(() => window.Android.__net.codeSentTo || null), 'sourena.soheili@gmail.com', 'the code is emailed');
  eq(await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'cloudCall' && String(c[2]).indexOf('pilot') >= 0).length), 0, 'no tester shortcut');
  eq(await page.getAttribute('.join .input', 'placeholder'), 'Enter code sent to sourena.soheili@gmail.com', 'the same box now takes the code');
  eq(await page.$$eval('.join .input', (n) => n.length), 1, 'one box');
  ok((await text(page, '.join')).indexOf('invite up to seven researchers') >= 0, 'says corresponding authors can invite seven');
  await app.browser.close();

  // ------------------------------------------------------------------ joining as a corresponding author
  app = await openApp({ cloud: { code: '123456', members: JSON.parse(JSON.stringify(MEMBERS)) }, cloudScript: FN_FOUND });
  page = app.page;
  await openAuthors(page);
  eq(await text(page, '.join-title'), 'Join the Tesseract network', 'signed out: join screen');
  await page.fill('.join input[type=email]', 'Bob@ErasmusMC.nl');
  await page.click('.join .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.codeSentTo), 'bob@erasmusmc.nl', 'code sent to the lower-cased address');
  await page.fill('.code-input', '000000');
  await page.click('.join .btn-primary');
  await settle(page);
  ok((await text(page, '#toasts')).indexOf('not right') >= 0, 'wrong code refused');
  await page.fill('.code-input', '123 456');
  await page.click('.join .btn-primary');
  await page.waitForSelector('.dialog-title');
  eq(await text(page, '.dialog-title'), 'Welcome, Bob de Vries', 'verified from PubMed and welcomed');
  ok((await text(page, '.dialog-body')).indexOf('Messages are off until you turn them on') >= 0, 'told that messages start off');
  await page.click('.dialog .btn');
  await settle(page, 400);
  ok(await page.isVisible('.msg-off'), 'home says messages are off');

  // ------------------------------------------------------------------ search, profile, read
  await goSearch(page, 'library');
  await page.fill('.view-library .search-input', 'mul');
  await page.waitForSelector('.view-library .author-results .result-row .person-row.has-avatar');
  eq(await texts(page, '.view-library .author-results .result-row .person-row.has-avatar .person-name'), ['Ann M\u00fcller'], 'network search (in Search) folds accents');
  ok((await texts(page, '.view-library .author-results .section-title')).indexOf('On Tesseract') >= 0, 'network results labelled');
  eq(await texts(page, '.view-library .author-results .result-row .result-actions .btn'), ['Read', 'Follow'], 'a member on Tesseract: Read and Follow');
  await shot(page, 'search-member');
  await page.click('.view-library .author-results .result-row .follow-net');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.follows.map((f) => [f[0], f[1]])), [['u-me', 'u-ann']], 'Follow from the search result');
  eq(await text(page, '.view-library .author-results .follow-net'), 'Following', 'then it says Following');
  await page.click('.view-library .author-results .follow-net');
  await settle(page, 150);
  await page.click('.sheet .action');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.follows.length), 0, 'and unfollow again');
  await page.click('.view-library .author-results .result-row .person-row.has-avatar');
  await settle(page);
  eq(await text(page, '.profile-name'), 'Ann M\u00fcller', 'profile opens');
  eq(await texts(page, '.profile-sub'), ['Department of Neurology, Erasmus MC', 'Verified address at erasmusmc.nl'], 'profile shows the verified domain, not papers');
  ok(!(await page.$('.profile-papers')), 'no "papers that verified them"');
  eq(await texts(page, '.profile-link-label'), ['ORCID', 'Google Scholar'], 'ORCID and Scholar links');
  eq(await text(page, '.profile-link-value'), '0000-0002-1825-0097', 'ORCID shown');
  await page.click('.profile-link:nth-child(2)');
  eq((await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'openUrl').pop()))[1], 'https://scholar.google.com/citations?user=AbCdEf123456', 'Scholar link opens');
  ok(await page.isVisible('.profile .tesseract-quill'), 'no photo: the tesseract placeholder');
  eq(await texts(page, '.profile-actions .btn'), ['Follow', 'Read', 'Message'], 'follow, read and message buttons');
  await shot(page, 'profile');

  // Read: private, papers only
  await page.click('.profile-actions .btn:nth-child(2)');
  await settle(page, 200);
  eq(await text(page, '.sheet-title'), 'Read Ann M\u00fcller', 'read sheet');
  eq(await texts(page, '.sheet .choice-title'), ['As any author', 'Only as senior or corresponding author'], 'paper choices');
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
  await page.evaluate(() => window.TESS.people.poll());
  await settle(page);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=network]'); return [b.hidden, b.textContent]; }), [false, '1'], 'badge counts the new follower');
  await back(page);
  await settle(page);
  await page.evaluate(() => { const n = window.Android.__net; n.shares.push({ id: 901, sharer: 'u-me', doi: '10.7777/s1', title: 'Shared one', journal: 'Brain', year: 2025, at: '2026-12-01T10:00:00Z' }, { id: 902, sharer: 'u-me', doi: '10.7777/s2', title: 'Shared two', journal: 'Cell', year: 2024, at: '2026-12-02T10:00:00Z' }); });
  await page.evaluate(() => { const i = document.querySelector('.view-library .search-input'); i.value = ''; i.dispatchEvent(new Event('input')); });
  await openAuthors(page);
  await settle(page, 300);
  eq(await text(page, '.people-home .section-title'), 'New follower', 'new follower listed');
  eq(await text(page, '.new-follower .person-sub:last-child'), 'Followed you back', 'says they followed back');
  eq((await texts(page, '.net-tabs button')).map((t) => t.replace(/\d+$/, '')), ['Messages', 'Following', 'Followers', 'Shared'], 'My network: messages, following, followers, shared');
  await page.click('.net-tabs button[data-section=following]');
  await settle(page, 300);
  ok((await texts(page, '.net-pane .person-name')).indexOf('Ann M\u00fcller') >= 0, 'the people I follow are listed');
  await page.click('.net-tabs button[data-section=followers]');
  await settle(page, 300);
  ok((await texts(page, '.net-pane .person-name')).indexOf('Ann M\u00fcller') >= 0, 'my followers are listed');
  await shot(page, 'my-network');
  // ---- your own account first: name, email, ORCID (or its placeholder), how you were verified
  ok(await page.isVisible('.people-home > .me-card'), 'my own account comes first');
  eq(await page.evaluate(() => document.querySelector('.people-home').firstElementChild.className), 'me-card', 'before everything else');
  ok((await text(page, '.me-card .me-mail')).indexOf('@') > 0, 'shows my email address');
  ok(await page.isVisible('.me-card .avatar'), 'with my photo or its placeholder');
  ok((await page.locator('.me-card .me-orcid').count()) === 1, 'ORCID, or a place to add it');
  ok((await text(page, '.me-card')).indexOf('PubMed') < 0, 'no count of PubMed papers');
  // ---- Shared: what I shared; choose some and stop sharing them
  await page.click('.net-tabs button[data-section=shared]'); await settle(page, 300);
  const mine = await texts(page, '.net-pane .pcard-title');
  ok(mine.indexOf('Shared one') >= 0 && mine.indexOf('Shared two') >= 0, 'Shared lists the papers I shared, as boxes like in the Public library');
  eq(await page.locator('.net-pane .pcard', { hasText: 'Shared one' }).locator('.pcard-src').textContent(), 'You shared this', 'says I shared it');
  ok(!(await page.isVisible('.shared-foot')), 'nothing chosen, no Stop sharing');
  // the note: add, then change
  await page.locator('.net-pane .pcard', { hasText: 'Shared one' }).locator('.share-note-btn').click(); await settle(page, 300);
  await page.fill('.sheet .note-area', 'Look at figure 4');
  await page.click('.sheet .btn-primary'); await settle(page, 400);
  eq(await page.evaluate(() => window.Android.__net.shares.filter((x) => x.id === 901)[0].note), 'Look at figure 4', 'the note is saved on the server');
  eq(await page.locator('.net-pane .pcard', { hasText: 'Shared one' }).locator('.share-note-btn').textContent(), 'Change note', 'then it can be changed');
  // a tap opens it, as followers see it
  await page.locator('.net-pane .pcard', { hasText: 'Shared one' }).locator('.pcard-title').click(); await settle(page, 400);
  eq(await page.locator('.net-pane .pcard', { hasText: 'Shared one' }).locator('.sender-note').textContent(), 'Look at figure 4', 'open: the note, as followers see it');
  // hold to choose
  const sb = await page.locator('.net-pane .pcard', { hasText: 'Shared one' }).locator('.pcard-title').boundingBox();
  await page.mouse.move(sb.x + 20, sb.y + 6); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); await settle(page, 200);
  ok(await page.locator('.net-pane .pcard.is-picked', { hasText: 'Shared one' }).count() === 1, 'holding a paper chooses it');
  eq(await text(page, '.shared-foot .btn'), 'Stop sharing 1 paper', 'choosing one offers Stop sharing');
  await page.locator('.net-pane .pcard', { hasText: 'Shared two' }).locator('.pcard-title').click(); await settle(page, 200);
  eq(await text(page, '.shared-foot .btn'), 'Stop sharing 2 papers', 'while choosing, a tap chooses');
  await page.locator('.net-pane .pcard', { hasText: 'Shared two' }).locator('.pcard-title').click(); await settle(page, 200);
  await shot(page, 'my-network-shared');
  await page.click('.shared-foot .btn'); await settle(page, 200);
  await page.click('.dialog .btn-danger'); await settle(page, 400);
  eq(await page.evaluate(() => window.Android.__net.shares.filter((x) => x.sharer === 'u-me').map((x) => x.title).indexOf('Shared one')), -1, 'it leaves the share history on the server');
  ok((await texts(page, '.net-pane .pcard-title')).indexOf('Shared one') < 0, 'and the list');
  ok((await texts(page, '.net-pane .pcard-title')).indexOf('Shared two') >= 0, 'the others stay');
  // My network's search box: people, reading and shares only
  await page.fill('.people-search input', 'cell');
  await settle(page, 400);
  ok((await texts(page, '.local-results .share-title')).indexOf('Shared two') >= 0, 'my search finds papers I shared');
  await page.fill('.people-search input', 'ann');
  await settle(page, 400);
  ok((await texts(page, '.local-results .person-name')).indexOf('Ann M\u00fcller') >= 0, 'and people in my network');
  await page.fill('.people-search input', '');
  await settle(page, 300);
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
  const refId = await page.evaluate(() => TESS.store.importRefs([TESS.model.normalizeRef({ type: 'article', title: 'Owls at night: a reading study', doi: '10.7777/owls.night', journal: 'Journal of Owl Studies', year: 2025, authors: ['Noctua, Athene'] })]).ids[0]);
  await page.evaluate((id) => window.__openDetailForTest(id), refId);
  await settle(page);
  await page.click(visible('.bar .icon-btn[aria-label=Share]'));
  await settle(page, 150);
  eq((await texts(page, '.sheet .action-label'))[0], 'Share publicly', 'Share (publicly) offered first');
  eq((await texts(page, '.sheet .action-label')).slice(0, 2), ['Share publicly', 'Send privately'], 'Share and Send privately offered');
  await page.click('.sheet .action:nth-child(1)');
  await settle(page, 200);
  eq(await text(page, '.dialog-title'), 'Add a note?', 'asks whether to add a note');
  await page.click('.dialog .btn-primary');
  await settle(page, 300);
  ok(await page.isVisible('.sheet .note-head .icon'), 'the note editor, with the quill as on a paper\u2019s own note');
  await page.fill('.sheet .note-area', 'The methods are worth a look');
  await page.click('.sheet .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.shares.filter((x) => x.id < 900).map((x) => [x.sharer, x.doi, x.title, x.note])), [['u-me', '10.7777/owls.night', 'Owls at night: a reading study', 'The methods are worth a look']], 'shared with a short note');
  ok((await text(page, '#toasts')).indexOf('Shared with your followers') >= 0, 'confirmed');
  await page.evaluate(() => window.Android.__net.shares.push({ id: 7, sharer: 'u-ann', doi: '10.5555/shared.1', title: 'A paper Ann shared', journal: 'Brain', year: 2026, note: 'Look at figure 2', at: new Date().toISOString() }));
  await page.evaluate(() => window.TESS.people.poll());
  await settle(page, 400);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=feed]'); return [b.hidden, b.textContent]; }), [false, '1'], 'New tab counts the shared paper');
  await page.evaluate(() => { while (window.__tessBack()) { /* close everything */ } });
  await page.click('.tab[data-root=feed]');
  await settle(page, 400);
  eq(await text(page, '.view-feed .pcard-title'), 'A paper Ann shared', 'public library: the shared paper');
  eq(await texts(page, '.view-feed .label-group-name'), [], 'no name tags on top');
  eq(await text(page, '.view-feed .pcard-src'), 'Ann M\u00fcller shared this with a note', 'says who shared it, with a note');
  await shot(page, 'timeline');
  eq(await page.evaluate(() => document.querySelector('.tab-badge[data-for=feed]').hidden), true, 'seen once shown');
  // a server without the newer functions still shows what was shared
  await page.evaluate(() => { window.Android.__net.oldServer = true; });
  await goSearch(page, 'library'); await page.click('.tab[data-root=feed]');
  await settle(page, 600);
  eq(await page.$$eval('.view-feed .pcard', (n) => n.length), 1, 'works with a server that lacks papers sent to you');
  eq(app.errors, [], 'no errors with the older server');
  await page.evaluate(() => { window.Android.__net.oldServer = false; });
  // a paper opens with who shared it and their note
  await page.click('.view-feed .feed-note');
  await settle(page, 400);
  ok(await page.$('.view-feed .pcard.is-open'), 'the note link opens the paper');
  eq(await text(page, '.view-feed .pv-from'), 'Shared by Ann M\u00fcller, Department of Neurology, Erasmus MC', 'who shared it, with their institution');
  eq(await text(page, '.view-feed .sender-note'), 'Look at figure 2', 'and their note');
  await shot(page, 'paper-sheet');
  await page.click('.view-feed .pv-person');
  await settle(page, 250);
  eq(await text(page, visible('.profile-name')) || await text(page, visible('.bar-title')), 'Ann M\u00fcller', 'the sender opens their profile');
  await back(page);
  await settle(page, 200);
  // remove from the Public library
  if (!(await page.$('.view-feed .pcard.is-open'))) { await page.click('.view-feed .pcard'); await settle(page, 300); }
  await page.click('.view-feed .pcard.is-open .pv-more');
  await settle(page, 200);
  eq((await texts(page, '.sheet .action-label')).slice(-1)[0], 'Remove from Public library', 'removal offered');
  await page.click('.sheet .action.is-danger');
  await settle(page, 300);
  eq(await page.$$eval('.view-feed .pcard', (n) => n.length), 0, 'removed from the list');
  eq(await page.evaluate(() => JSON.parse(TESS.store.getMeta('public_hidden', '[]'))), ['s7'], 'and kept removed');
  // another paper, then add it
  await page.evaluate(() => window.Android.__net.shares.push({ id: 8, sharer: 'u-ann', doi: '10.5555/shared.2', title: 'A second paper Ann shared', journal: 'Brain', year: 2026, at: new Date().toISOString() }));
  await page.evaluate(() => window.__tessRenderFeed && window.__tessRenderFeed());
  await goSearch(page, 'library'); await page.click('.tab[data-root=feed]');
  await settle(page, 500);
  eq(await text(page, '.view-feed .pcard-src'), 'Ann M\u00fcller shared this', 'no note, none mentioned');
  await page.click('.view-feed .pcard');
  await settle(page, 300);
  ok(!(await page.$('.view-feed .sender-note')), 'no note, none shown');
  await page.locator('.view-feed .pcard.is-open .pv-actions .btn', { hasText: 'Add to library' }).click();
  await settle(page);
  ok(await page.evaluate(() => TESS.store.list({ q: 'A second paper Ann shared' }).rows.length === 1), 'shared paper added to the library');
  await page.click('.view-feed .pcard');
  await settle(page, 300);
  eq(await text(page, '.view-feed .pcard.is-open .pv-actions .btn'), 'In your library', 'and marked as in your library');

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
  await page.click('.dialog .btn-primary');
  await settle(page, 300);
  await page.fill('.sheet .note-area', 'For your grant');
  await page.click('.sheet .btn-primary');
  await settle(page, 300);
  eq(await page.evaluate(() => window.Android.__net.sends.map((x) => [x.sender, x.recipient, x.doi, x.note])), [['u-me', 'u-ann', '10.7777/owls.night', 'For your grant']], 'sent privately with a note');
  await page.evaluate(() => { while (window.__tessBack()) { /* close everything */ } });
  // a paper sent to me shows on its own shelf with the sender
  await page.evaluate(() => window.Android.__net.sends.push({ id: 31, sender: 'u-ann', recipient: 'u-me', doi: '10.5555/sent.1', title: 'A paper sent to me', journal: 'Brain', year: 2026, note: 'Thought of you', at: new Date().toISOString() }));
  await goSearch(page, 'library'); await page.click('.tab[data-root=feed]');
  await settle(page, 600);
  const sentCard = page.locator('.view-feed .pcard', { hasText: 'A paper sent to me' });
  eq(await sentCard.locator('.pcard-src').textContent(), 'Ann M\u00fcller sent this with a note', 'says it was sent');
  await sentCard.click();
  await settle(page, 300);
  ok((await text(page, '.view-feed .pcard.is-open .pv-from')).indexOf('Sent to you by Ann') === 0, 'says it was sent privately');
  eq(await text(page, '.view-feed .pcard.is-open .sender-note'), 'Thought of you', 'with the note');
  await page.click('.view-feed .pcard.is-open .pv-more');
  await settle(page, 200);
  await page.click('.sheet .action.is-danger');
  await settle(page, 400);
  eq(await page.evaluate(() => window.Android.__net.sends.filter((x) => x.recipient === 'u-me').length), 0, 'removing deletes my copy on the server');
  await page.evaluate(() => { while (window.__tessBack()) { /* close everything */ } });

  // choose several papers in the Personal library and send them to Ann; they show in our message thread
  await page.evaluate(() => {
    TESS.store.insert({ type: 'article', title: 'Owl hearing', doi: '10.7777/hear', journal: 'Brain', year: 2024, authors: ['Strix, B'], tags: ['owls'] });
    TESS.store.insert({ type: 'article', title: 'Owl sight', doi: '10.7777/sight', journal: 'Brain', year: 2023, authors: ['Strix, B'], tags: ['owls'] });
    TESS.store.insert({ type: 'article', title: 'No identifiers here', journal: 'Brain', year: 2023, authors: ['Strix, B'], tags: ['owls'] });
  });
  await goSearch(page, 'library'); await page.click('.tab[data-root=folders]');
  await settle(page, 400);
  const hb = await page.locator('.view-folders .pcard', { hasText: 'Owl hearing' }).boundingBox();
  await page.mouse.move(hb.x + 30, hb.y + 12); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  await settle(page);
  await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).click();
  await page.locator('.view-folders .pcard', { hasText: 'No identifiers here' }).click();
  await settle(page);
  eq(await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).locator('.pick-big').allTextContents(), ['Send privately', 'Share publicly'], 'a chosen paper offers Send privately and Share, on the right');
  ok(!(await page.locator('.view-folders .pcard', { hasText: 'Owls at night' }).locator('.pick-big').first().isVisible()), 'only on chosen papers');
  await page.locator('.view-folders .pcard', { hasText: 'Owl sight' }).locator('.pick-big', { hasText: 'Send privately' }).click();
  await settle(page, 700);
  await page.locator('.sheet .person-row', { hasText: 'Ann' }).first().click();
  await settle(page, 250);
  eq(await text(page, '.dialog-title'), 'Add a note?', 'sending privately asks for a note too');
  await page.click('.dialog .btn-primary');
  await settle(page, 300);
  await page.fill('.sheet .note-area', 'Both for the review');
  await page.click('.sheet .btn-primary');
  await settle(page, 600);
  eq(await page.evaluate(() => window.Android.__net.sends.filter((x) => x.recipient === 'u-ann').map((x) => x.title + ': ' + x.note).sort()),
    ['Owl hearing: Both for the review', 'Owl sight: Both for the review', 'Owls at night: a reading study: For your grant'], 'both sent with the note; the one without an identifier stays');
  ok((await text(page, '#toasts')).indexOf('2 papers sent to Ann') >= 0, 'confirmed');
  ok(!(await page.isVisible('.pick-bar')), 'choosing ends');
  // Ann sends one back; it shows in the thread with Add to library
  await page.evaluate(() => window.Android.__net.sends.push({ id: 77, sender: 'u-ann', recipient: 'u-me', doi: '10.5555/back', title: 'A paper for you', journal: 'Neuron', year: 2026, note: 'Read this', at: new Date(Date.now() + 1000).toISOString() }));
  await page.evaluate(() => TESS.people.openMember({ id: 'u-ann', name: 'Ann M\u00fcller' }));
  await settle(page, 600);
  await page.locator('.view:not(.is-hidden) .btn', { hasText: 'Message' }).first().click();
  await settle(page, 900);
  eq(await texts(page, '.view:not(.is-hidden) .msg-card .pcard-title'), ['Owls at night: a reading study', 'Owl hearing', 'Owl sight', 'A paper for you'], 'papers sent both ways show in the thread, as Public library boxes');
  eq(await page.locator('.view:not(.is-hidden) .msg-card', { hasText: 'A paper for you' }).locator('.pcard-src').textContent(), 'Ann M\u00fcller sent this with a note', 'who sent it, with a note');
  eq(await page.locator('.view:not(.is-hidden) .msg-card', { hasText: 'Owl sight' }).locator('.pcard-src').textContent(), 'You sent this with a note', 'mine too');
  await page.locator('.view:not(.is-hidden) .msg-card', { hasText: 'A paper for you' }).locator('.feed-note').click();
  await settle(page, 400);
  eq(await page.locator('.view:not(.is-hidden) .msg-card', { hasText: 'A paper for you' }).locator('.sender-note').textContent(), 'Read this', 'the note opens with the paper');
  await page.locator('.view:not(.is-hidden) .msg-card', { hasText: 'A paper for you' }).locator('.btn', { hasText: 'Add to library' }).click();
  await settle(page, 300);
  ok(await page.evaluate(() => TESS.store.list({ q: 'A paper for you' }).rows.length === 1), 'added to the Personal library from the thread');
  eq(await page.evaluate(() => TESS.store.get(TESS.store.list({ q: 'A paper for you' }).rows[0].id).notes), 'From Ann M\u00fcller: Read this', 'their note is kept as the paper\u2019s note');
  eq(await page.locator('.view:not(.is-hidden) .msg-card', { hasText: 'A paper for you' }).locator('.pv-actions .btn').first().textContent(), 'In your library', 'then marked as in your library');
  await page.evaluate(() => { while (window.__tessBack()) { /* close everything */ } });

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
  eq(await text(page, '.footer-bar .btn-primary'), 'Ask Ann M\u00fcller to confirm me', 'names who will be asked');
  await shot(page, 'confirm-coauthor');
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
  ok((await text(page, '.join')).indexOf('Ask the corresponding author of my paper') >= 0, 'free mail: can ask a corresponding author for endorsement');
  await app.browser.close();

  // ------------------------------------------------------------------ a corresponding author invites co-authors
  app = await openApp({ cloud: { code: '1', members: JSON.parse(JSON.stringify(MEMBERS)), session: { email: 'bob@erasmusmc.nl', user: 'u-bob' } }, cloudScript: FN_FOUND });
  page = app.page;
  await openAuthors(page);
  await page.waitForSelector('.dialog-title');
  await page.click('.dialog .btn'); await settle(page);
  await page.click('.view-network .ribbon-menu'); await settle(page);
  ok((await texts(page, '.sheet .action-label')).indexOf('Invite researchers') >= 0, 'corresponding authors can invite researchers');
  await page.locator('.sheet .action', { hasText: 'Invite researchers' }).click();
  await page.waitForSelector('.invite-row');
  eq(await text(page, '.invite-paper .pcard-title'), 'Microglial priming in human cortex', 'their paper as a box');
  eq(await texts(page, '.invite-papers .invite-name'), ['Ann Noctua', 'Tyto Alba', 'Eva Smit'], 'its co-authors');
  eq(await text(page, '.invite-left'), 'You can invite 3 more researchers from your institution.', 'how many invites are left');
  ok(await page.isDisabled('.footer-bar .btn-primary'), 'nothing to send yet');
  await page.locator('.invite-row', { hasText: 'Ann Noctua' }).locator('.invite-pick').click();
  await page.locator('.invite-row', { hasText: 'Tyto Alba' }).locator('.invite-pick').click();
  eq(await texts(page, '.invite-row:not([hidden]) .invite-mail:not([hidden]) .input-suffix'), ['@erasmusmc.nl', '@erasmusmc.nl'], 'the domain is fixed to the inviter\u2019s');
  await page.locator('.invite-row', { hasText: 'Ann Noctua' }).locator('.input-local').fill('a.noctua');
  await page.locator('.invite-row', { hasText: 'Tyto Alba' }).locator('.input-local').fill('t.alba');
  // someone at the institution who is not on the paper
  await page.fill('.invite-others .picker-new input', 'Jan Jansen');
  await page.click('.invite-others .tag-plus');
  await page.locator('.invite-others .invite-row', { hasText: 'Jan Jansen' }).locator('.input-local').fill('j.jansen');
  eq(await text(page, '.invite-left'), 'You can invite 0 more researchers from your institution.', 'counts down');
  await page.locator('.invite-row', { hasText: 'Eva Smit' }).locator('.invite-pick').click();
  ok((await text(page, '#toasts')).indexOf('3 researchers in all') >= 0, 'no more than are left');
  await shot(page, 'invite');
  eq(await text(page, '.footer-bar .btn-primary'), 'Send 3 invites', 'counts the invites');
  await page.click('.footer-bar .btn-primary'); await settle(page, 300);
  eq(await page.evaluate(() => window.__invite), { action: 'invite_coauthors', invites: [{ name: 'Ann Noctua', local: 'a.noctua' }, { name: 'Tyto Alba', local: 't.alba' }, { name: 'Jan Jansen', local: 'j.jansen', colleague: true }], pmid: 444 }, 'co-authors for the paper, and a colleague');
  ok((await text(page, '#toasts')).indexOf('3 invites sent') >= 0, 'confirmed');
  // ------------------------------------------------------------------ reading lists: send yours, import someone else's
  await page.evaluate(() => {
    const S = TESS.store;
    S.addFollow(TESS.online.authorFollow({ id: 'A1', name: 'Athene Noctua' }, []));
    S.addFollow(TESS.online.journalFollow({ id: 'S1', name: 'Nature Neuroscience' }, ['Alzheimer\u2019s, DNA', 'RNA, brain']));
    S.addFollow(TESS.online.journalFollow({ id: 'S2', name: 'Glia' }, []));
    const n = window.Android.__net;
    n.members['u-bob'].messages_on = true;
    const m = JSON.parse(S.getMeta('people_member', '{}')); m.messages_on = true; S.setMeta('people_member', JSON.stringify(m));
  });
  await page.click('.view-network .ribbon-menu'); await settle(page);
  await page.locator('.sheet .action', { hasText: 'Send your reading list' }).click(); await settle(page, 400);
  eq(await texts(page, '.rl-title'), ['People', 'Journals'], 'people first, then journals');
  eq(await texts(page, '.rl-row .person-name'), ['Athene Noctua', 'Glia', 'Nature Neuroscience'], 'everything you read');
  eq(await page.$$eval('.rl-row', (n) => n.map((e) => e.getAttribute('aria-checked'))), ['true', 'true', 'true'], 'all ticked to start');
  eq(await page.locator('.rl-row', { hasText: 'Nature Neuroscience' }).locator('.kw-group').count(), 2, 'journals show their keyword groups');
  await shot(page, 'reading-send');
  await page.locator('.rl-head', { hasText: 'Journals' }).click();
  eq(await page.$$eval('.rl-row', (n) => n.map((e) => e.getAttribute('aria-checked'))), ['true', 'false', 'false'], 'a section box unticks the whole section');
  await page.locator('.rl-row', { hasText: 'Nature Neuroscience' }).click();
  eq(await page.getAttribute('.rl-head:has-text("Journals")', 'aria-checked'), 'mixed', 'partly ticked');
  eq(await text(page, '.footer-bar .btn-primary'), 'Choose who gets these 2', 'counts what goes');
  await page.click('.footer-bar .btn-primary'); await settle(page, 400);
  await page.locator('.sheet .search-input').fill('Ann'); await settle(page, 500);
  await page.locator('.sheet .person-row', { hasText: 'Ann M\u00fcller' }).click(); await settle(page, 400);
  const sent = await page.evaluate(() => window.Android.__net.messages.filter((x) => x.list).pop());
  eq([sent.recipient, sent.list.people.map((x) => x.label), sent.list.journals.map((x) => [x.label, x.keywords])],
    ['u-ann', ['Athene Noctua'], [['Nature Neuroscience', ['Alzheimer\u2019s, DNA', 'RNA, brain']]]], 'sent as a message with what was ticked');
  ok((await text(page, '#toasts')).indexOf('Reading list sent to Ann') >= 0, 'confirmed');
  // Ann sends hers back
  await page.evaluate(() => {
    const n = window.Android.__net;
    n.messages.push({ id: 9001, sender: 'u-ann', recipient: 'u-bob', body: 'Sent you their reading list: 2 people, 2 journals', at: new Date().toISOString(), read: false,
      list: { people: [{ kind: 'author', label: 'Athene Noctua', oa: 'filter=author.id:A1', keywords: [] }, { kind: 'author', label: 'Strix Varia', oa: 'filter=author.id:A7', keywords: ['owl'] }],
        journals: [{ kind: 'journal', label: 'Glia', oa: 'filter=primary_location.source.id:S2', keywords: [] }, { kind: 'journal', label: 'Acta Neuropathologica', oa: 'filter=primary_location.source.id:S9', keywords: ['tau, glia'] }] } });
  });
  await page.evaluate(() => TESS.people.openThread({ id: 'u-ann', name: 'Ann M\u00fcller', messages_on: true })); await settle(page, 700);
  ok((await texts(page, '.msg-reading-head')).indexOf('Ann M\u00fcller\u2019s reading list') >= 0, 'the list shows in the thread');
  await shot(page, 'reading-thread');
  await page.locator('.msg-reading .btn', { hasText: 'See and import' }).click(); await settle(page, 400);
  eq(await texts(page, '.rl-row .person-name'), ['Athene Noctua', 'Strix Varia', 'Glia', 'Acta Neuropathologica'], 'the same list to tick');
  eq(await page.$$eval('.rl-row', (n) => n.map((e) => e.getAttribute('aria-checked'))), ['false', 'true', 'false', 'true'], 'what you already read is not ticked');
  ok((await text(page, '.rl-row.is-have')).indexOf('Already reading') >= 0, 'and says so');
  await shot(page, 'reading-import');
  await page.click('.footer-bar .btn-primary'); await settle(page, 400);
  eq(await page.evaluate(() => TESS.store.follows().map((f) => [f.label, f.keywords])).then((l) => l.filter((x) => ['Strix Varia', 'Acta Neuropathologica'].indexOf(x[0]) >= 0)),
    [['Acta Neuropathologica', ['tau, glia']], ['Strix Varia', ['owl']]], 'imported, journals with their keyword groups');
  eq(app.errors, [], 'no page errors (invites, reading lists)');
  await app.browser.close();

  console.log('people: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

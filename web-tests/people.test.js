/*
 * Authors tab: joining the network, verification, reading, profiles, messages, sharing, blocking, sample data.
 * Uses the fake network in mock-bridge.js. Run: node web-tests/people.test.js (screenshots in web-tests/out/people-*.png)
 */
'use strict';
const path = require('path');
const { openApp } = require('./harness');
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
  paper: function (b) {
    if (b.ref !== '111') return [400, { error: 'not_found', message: 'No PubMed paper with that PMID or DOI' }];
    return [200, { paper: { pmid: 111, title: 'Microglia and ageing', journal: 'Brain Research', year: 2024 },
      authors: [{ index: 0, name: 'Bob de Vries' }, { index: 1, name: 'Ann M\\u00fcller' }, { index: 2, name: 'Brain Consortium', collective: true }],
      contacts: [{ index: 1, name: 'Ann M\\u00fcller', email: 'a***@erasmusmc.nl' }] }];
  },
  request_endorsement: function (b) { window.__request = b; window.__pending = true; return [200, { sent: true, endorser: 'Ann M\\u00fcller' }]; }
};`;
const FN_GMAIL = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, domain: 'gmail.com', free_mail: true, member: null, endorsement: null }]; },
  check_author: function () { return [200, { found: false, domain: 'gmail.com', free_mail: true }]; }
};`;

async function openAuthors(page) {
  await page.click('.tab[data-root=people]');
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
  eq((await texts(page, '.tab-label')).length, 4, 'four tabs');
  ok(!(await page.$('.view-library .modes')), 'no search modes in the library any more');
  await openAuthors(page);
  eq(await text(page, '.view-people .empty-title'), 'The network is not set up', 'without a project the network part says so');
  ok(await page.isVisible('.view-people .owl-quill'), 'owl with a quill shown');
  ok(await page.isVisible('.people-search input'), 'author search at the top of the Authors tab');
  await page.fill('.people-search input', 'noctua');
  await settle(page, 300);
  ok(await page.isVisible('.view-people .kw-row'), 'topic field appears while searching');
  ok(!(await page.isVisible('.people-main')), 'network part hidden while searching');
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
  eq(await texts(page, '.profile-actions .btn'), ['Read', 'Message'], 'read and message buttons');
  await shot(page, 'profile');

  await page.click('.profile-actions .btn-primary');
  await settle(page, 200);
  eq(await text(page, '.sheet-title'), 'Read Ann M\u00fcller', 'read sheet');
  eq(await texts(page, '.sheet .choice-title'), ['All their new papers', 'Only as senior or corresponding author', 'None of their papers'], 'paper choices');
  eq(await page.getAttribute('.sheet .switch', 'aria-checked'), 'true', 'their shares on by default');
  await shot(page, 'read-sheet');
  await page.click('.sheet .choice:nth-child(3)');
  ok(await page.isHidden('.sheet .read-kw'), 'no keywords without papers');
  await page.click('.sheet .switch');
  ok(await page.isDisabled('.sheet .btn-primary'), 'reading nothing is not possible');
  await page.click('.sheet .switch');
  await page.click('.sheet .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.follows.map((f) => [f[0], f[1], f[3]])), [['u-me', 'u-ann', true]], 'reading stored with their shares');
  eq(await text(page, '.profile-rel'), 'Reading', 'shows reading');
  eq(await page.evaluate(() => OWL.store.follows().length), 0, 'no paper feed when papers are off');

  // Ann reads back: badge and the new reader
  await page.evaluate(() => { window.Android.__net.follows.push(['u-ann', 'u-me', '2026-12-03T10:05:00Z', true]); window.Android.__net.now = '2026-12-03T10:06:00Z'; });
  await page.evaluate(() => window.OWL.people.poll());
  await settle(page);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=people]'); return [b.hidden, b.textContent]; }), [false, '1'], 'badge counts the new reader');
  await back(page);
  await settle(page);
  await page.fill('.people-search input', '');
  await settle(page, 300);
  eq(await text(page, '.people-home .section-title'), 'New reader', 'new reader listed');
  eq(await text(page, '.new-follower .person-sub:last-child'), 'Reads you back', 'says they read back');

  // ------------------------------------------------------------------ messages are off until switched on
  await page.click('.new-follower .person-row');
  await settle(page);
  ok(await page.isDisabled('.profile-actions .btn:nth-child(2)'), 'message disabled while my messages are off');
  ok((await text(page, visible('.profile .note-line'))).indexOf('Your messages are off') === 0, 'says why');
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
  eq(await page.evaluate((p) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.width, i.height]); i.src = p; }), photo), [256, 256], 'photo is 256 x 256');
  ok(await page.isVisible(visible('.profile .avatar img')), 'photo shown on the profile');
  await shot(page, 'own-profile');
  await back(page);
  await settle(page);
  ok(!(await page.isDisabled(visible('.profile-actions .btn:nth-child(2)'))), 'message enabled once both are on');

  // ------------------------------------------------------------------ a thread
  await page.click(visible('.profile-actions .btn:nth-child(2)'));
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
  eq((await texts(page, '.sheet .action-label'))[0], 'Share with your readers', 'share with readers offered first');
  await page.click('.sheet .action:nth-child(1)');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.shares.map((x) => [x.sharer, x.doi, x.title])), [['u-me', '10.7777/owls.night', 'Owls at night: a reading study']], 'shared with one tap, no text');
  ok((await text(page, '#toasts')).indexOf('Shared with your readers') >= 0, 'confirmed');
  await page.evaluate(() => window.Android.__net.shares.push({ id: 7, sharer: 'u-ann', doi: '10.5555/shared.1', title: 'A paper Ann shared', journal: 'Brain', year: 2026, at: new Date().toISOString() }));
  await page.evaluate(() => window.OWL.people.poll());
  await settle(page, 400);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=feed]'); return [b.hidden, b.textContent]; }), [false, '1'], 'New tab counts the shared paper');
  await page.evaluate(() => { while (window.__owlBack()) { /* close everything */ } });
  await page.click('.tab[data-root=feed]');
  await settle(page, 400);
  eq(await text(page, '.shared .section-title'), 'Shared by authors you read', 'timeline in the New tab');
  eq(await text(page, '.share-title'), 'A paper Ann shared', 'shared paper listed');
  ok((await text(page, '.share-by')).indexOf('Shared by Ann M\u00fcller') === 0, 'names who shared it');
  await shot(page, 'timeline');
  eq(await page.evaluate(() => document.querySelector('.tab-badge[data-for=feed]').hidden), true, 'seen once shown');
  await page.click('.share-row');
  await settle(page, 150);
  await page.click('.sheet .action:nth-child(2)');
  await settle(page);
  eq(await text(page, visible('.d-title')), 'A paper Ann shared', 'shared paper added to the library');
  await back(page);
  await settle(page);

  // switching her shares off
  await openAuthors(page);
  await page.fill('.people-search input', 'ann');
  await page.waitForSelector('.author-results .person-row.has-avatar');
  await page.click('.author-results .person-row.has-avatar');
  await settle(page);
  await page.click(visible('.profile-actions .btn:nth-child(1)'));
  await settle(page, 150);
  eq(await text(page, '.sheet-title'), 'Reading Ann M\u00fcller', 'sheet for someone already read');
  ok(await page.isVisible('.sheet .read-stop'), 'with Stop reading');
  eq(await page.getAttribute('.sheet .choice:nth-child(3)', 'aria-checked'), 'true', 'papers off, as chosen before');
  await page.click('.sheet .choice:nth-child(2)');
  await page.click('.sheet .switch');
  await page.click('.sheet .btn-primary');
  await settle(page);
  eq((await calls(page, 'set_reading_shares')).pop()[3], { who: 'u-ann', wanted: false }, 'shares switched off for her');

  // ------------------------------------------------------------------ block
  await page.click(visible('.bar .icon-btn[aria-label=More]'));
  await settle(page, 150);
  eq(await texts(page, '.sheet .action-label'), ['Remove reader', 'Block', 'Report'], 'member menu');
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
  await page.fill('.join-form input', '111');
  await page.click('.join-form .btn-primary');
  await settle(page);
  const choices = await page.$$('.choice');
  await choices[0].click();
  await choices[2].click();
  eq(await text(page, '.footer-bar .btn-primary'), 'Ask Ann M\u00fcller to confirm', 'names who will be asked');
  await page.click('.footer-bar .btn-primary');
  await settle(page, 400);
  eq(await page.evaluate(() => window.__request), { action: 'request_endorsement', pmid: 111, me: 0, contact: 1 }, 'request sent with the choices');
  eq(await text(page, '.join-title'), 'Waiting for Ann M\u00fcller', 'pending screen');
  eq(app.errors, [], 'no page errors (coauthor run)');
  await app.browser.close();

  app = await openApp({ cloud: { code: '1', members: MEMBERS, session: { email: 'bob@gmail.com', user: 'u-bob' } }, cloudScript: FN_GMAIL });
  page = app.page;
  await openAuthors(page);
  await page.waitForSelector('.join-title');
  ok((await text(page, '.join')).indexOf('institutional email address') >= 0, 'free mail: asked for an institutional address');
  await app.browser.close();

  // ------------------------------------------------------------------ sample data, no server at all
  app = await openApp();
  page = app.page;
  await openAuthors(page);
  await page.click('.view-people .empty .btn');
  await settle(page, 600);
  ok(await page.isVisible('.demo-banner'), 'sample data: banner shown');
  eq(await texts(page, '.conv-name'), ['Tomas Brenner', 'Ada Whitlock', 'Mira Okafor'], 'sample conversations, newest first');
  ok(await page.isVisible('.msg-off'), 'sample: your messages start off');
  eq(await texts(page, '.net-line .btn'), ['Reading 5', '6 readers'], 'sample reading list and readers');
  await shot(page, 'demo-home');
  await page.click('.conv-row.is-unread');
  await settle(page, 500);
  eq(await text(page, '.composer-off span'), 'Your messages are off.', 'thread: messages off');
  await page.click('.composer-off .btn');
  await settle(page, 400);
  ok(await page.isVisible('.msg-input'), 'turned on from the thread');
  await page.fill('.msg-input', 'Yes, 0.8 and then subclustered.');
  await page.click('.msg-send');
  await page.waitForTimeout(11500);
  eq((await texts(page, '.msg:not(.is-mine) .msg-body')).length, 3, 'sample author replies');
  await shot(page, 'demo-thread');
  await back(page);
  await settle(page);
  await page.click('.tab[data-root=feed]');
  await settle(page, 500);
  eq((await texts(page, '.share-title')).length, 3, 'sample timeline: shares from authors whose shares you read');
  await shot(page, 'demo-timeline');
  await openAuthors(page);
  await page.fill('.people-search input', 'kenji');
  await page.waitForSelector('.author-results .person-row.has-avatar');
  await page.click('.author-results .person-row.has-avatar');
  await settle(page);
  await page.click(visible('.profile-actions .btn-primary'));
  await settle(page, 150);
  await page.click('.sheet .btn-primary');
  await page.waitForTimeout(5800);
  await back(page);
  await settle(page);
  await page.fill('.people-search input', '');
  await page.fill('.people-search input', 'kenji');
  await page.waitForSelector('.author-results .person-rel');
  eq(await text(page, '.author-results .person-rel'), 'You read each other', 'a sample author reads you back');
  await page.fill('.people-search input', '');
  await settle(page, 300);
  await page.click('.demo-banner .btn');
  await settle(page);
  eq(await text(page, '.view-people .empty-title'), 'The network is not set up', 'leaving the sample data');
  eq(app.errors, [], 'no page errors (sample data)');
  await app.browser.close();

  console.log('people: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

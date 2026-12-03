/*
 * People tab: joining the network, verification, following, messages, blocking. Uses the fake network in mock-bridge.js.
 * Run: node web-tests/people.test.js   (screenshots in web-tests/out/people-*.png)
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

const MEMBERS = {
  'u-ann': { name: 'Ann M\u00fcller', affiliation: 'Department of Neurology, Erasmus MC', route: 'author', pmids: [111, 222] },
  'u-cat': { name: 'Cat Annan', affiliation: 'Glia Lab, Leiden', route: 'endorsed', pmids: [333], endorsed_by: 'Dee Dorsal' },
};

// Server-function replies, scripted per test (functions cannot be passed as plain options).
const FN_FOUND = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, domain: 'erasmusmc.nl', free_mail: false, member: null, endorsement: null }]; },
  check_author: function (b, net) {
    net.members[net.session.user] = { name: 'Bob de Vries', affiliation: 'Erasmus MC', route: 'author', pmids: [444] };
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

async function openPeople(page) {
  await page.click('.tab[data-root=people]');
  await settle(page);
}

(async () => {
  // ------------------------------------------------------------------ not set up
  let app = await openApp();
  let page = app.page;
  eq(await texts(page, '.tab-label'), ['Library', 'Folders', 'New', 'Authors'], 'four tabs');
  await openPeople(page);
  eq(await text(page, '.view-people .empty-title'), 'The network is not set up', 'without a project the tab says so');
  await app.browser.close();

  // ------------------------------------------------------------------ joining as a corresponding author
  app = await openApp({ cloud: { code: '123456', members: MEMBERS }, cloudScript: FN_FOUND });
  page = app.page;
  await openPeople(page);
  eq(await text(page, '.join-title'), 'Join the Nightowl network', 'signed out: join screen');
  await shot(page, 'join');
  await page.click('.join .btn-primary');
  await settle(page, 150);
  ok((await text(page, '#toasts')).indexOf('Enter your email') >= 0, 'needs an email address');
  await page.fill('.join input[type=email]', 'Bob@ErasmusMC.nl');
  await page.click('.join .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.codeSentTo), 'bob@erasmusmc.nl', 'code sent to the lower-cased address');
  ok(await page.isVisible('.code-input'), 'code field appears');
  await page.fill('.code-input', '000000');
  await page.click('.join-code .btn-primary');
  await settle(page);
  ok((await text(page, '#toasts')).indexOf('not right') >= 0, 'wrong code refused');
  await page.fill('.code-input', '123 456');
  await page.click('.join-code .btn-primary');
  await page.waitForSelector('.dialog-title');
  eq(await text(page, '.dialog-title'), 'Welcome, Bob de Vries', 'verified from PubMed and welcomed');
  await page.click('.dialog .btn');
  await settle(page);
  ok((await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'cloudSchedule').pop()))[1] === true, 'background checks scheduled');
  ok(await page.isVisible('.people-search input'), 'member home with search');
  eq(await text(page, '.people-home .note-line'), 'No messages yet. You can message authors who read you back.', 'no conversations yet');

  // ------------------------------------------------------------------ search, profile, follow
  await page.fill('.people-search input', 'mul');
  await settle(page, 600);
  eq(await texts(page, '.people-results .person-name'), ['Ann M\u00fcller'], 'search folds accents');
  eq((await calls(page, 'search_members')).pop()[3], { q: 'mul' }, 'search sends folded words');
  await page.click('.people-results .person-row');
  await settle(page);
  eq(await text(page, '.profile-name'), 'Ann M\u00fcller', 'profile opens');
  eq(await texts(page, '.profile-sub'), ['Department of Neurology, Erasmus MC', 'Corresponding author on 2 PubMed papers'], 'profile shows how they were verified');
  eq(await texts(page, '.profile-actions .btn'), ['Read', 'Message'], 'read and message buttons');
  ok(await page.isDisabled('.profile-actions .btn:nth-child(2)'), 'cannot message before following each other');
  await shot(page, 'profile');
  await page.click('.profile-actions .btn-primary');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.follows.map((f) => f.slice(0, 2))), [['u-me', 'u-ann']], 'follow stored');
  eq(await text(page, '.profile-rel'), 'Reading', 'shows reading');
  ok(await page.isDisabled('.profile-actions .btn:nth-child(2)'), 'still no messages: one-way');

  // Ann follows back: the inbox poll shows a badge and the new follower
  await page.evaluate(() => { window.Android.__net.follows.push(['u-ann', 'u-me', '2026-12-03T10:05:00Z']); window.Android.__net.now = '2026-12-03T10:06:00Z'; });
  await page.evaluate(() => window.OWL.people.poll());
  await settle(page);
  eq(await page.evaluate(() => { const b = document.querySelector('.tab-badge[data-for=people]'); return [b.hidden, b.textContent]; }), [false, '1'], 'badge counts the new follower');
  await page.click('.bar .icon-btn[aria-label=Back]');
  await settle(page);
  eq(await text(page, '.people-home .section-title'), 'New reader', 'new reader listed');
  eq(await text(page, '.new-follower .person-sub:last-child'), 'Reads you back', 'says they read back');
  eq(await page.evaluate(() => document.querySelector('.tab-badge[data-for=people]').hidden), true, 'badge cleared once seen');
  eq((await page.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'cloudSeen').pop()))[1], '2026-12-03T10:06:00Z', 'notifications told what was seen');

  // ------------------------------------------------------------------ messages
  await page.click('.new-follower .person-row');
  await settle(page);
  ok(!(await page.isDisabled('.profile-actions .btn:nth-child(2)')), 'message enabled once mutual');
  await page.click('.profile-actions .btn:nth-child(2)');
  await settle(page);
  ok(await page.isVisible('.msgs-empty'), 'empty thread hint');
  ok(await page.isDisabled('.msg-send'), 'send disabled while empty');
  await page.fill('.msg-input', 'x'.repeat(450));
  eq(await text(page, '.msg-count'), '50 left', 'counter near the limit');
  eq(await page.getAttribute('.msg-input', 'maxlength'), '500', 'input capped at 500 characters');
  await page.fill('.msg-input', '  Have you seen PMID 333?  ');
  await page.click('.msg-send');
  await settle(page);
  eq(await texts(page, '.msg.is-mine .msg-body'), ['Have you seen PMID 333?'], 'sent message shown');
  eq(await page.inputValue('.msg-input'), '', 'composer cleared');
  // a reply arrives and is marked read when the thread reloads
  await page.evaluate(() => window.Android.__net.messages.push({ id: 900, sender: 'u-ann', recipient: 'u-me', body: 'Yes! <b>great</b> paper', at: new Date().toISOString(), read: false }));
  await page.evaluate(() => { window.Android.__push({ type: 'noop' }); });
  await page.waitForTimeout(10600);
  eq(await texts(page, '.msg:not(.is-mine) .msg-body'), ['Yes! <b>great</b> paper'], 'reply appears, as text');
  ok((await calls(page, 'mark_read')).length >= 1, 'reply marked read');
  await shot(page, 'thread');
  await page.click('.msg:not(.is-mine)');
  await settle(page, 150);
  eq(await texts(page, '.sheet .action-label'), ['Copy', 'Report message'], 'their message: copy or report');
  await page.click('.sheet .action:nth-child(2)');
  await settle(page, 150);
  await page.fill('.report-input', 'spam');
  await page.click('.dialog .btn-danger');
  await settle(page);
  eq(await page.evaluate(() => window.Android.__net.reports), [{ target: 'u-ann', message_id: 900, reason: 'spam' }], 'message reported with reason');

  // conversation list on the tab
  await page.click('.tab[data-root=people]').catch(() => {});
  await page.evaluate(() => { while (document.querySelectorAll('.view:not(.is-hidden)').length && !document.querySelector('.view-people:not(.is-hidden)') && window.__owlBack()) { /* close */ } });
  await settle(page);
  await openPeople(page);
  eq(await text(page, '.conv-name'), 'Ann M\u00fcller', 'conversation listed');
  eq(await text(page, '.conv-last'), 'Yes! <b>great</b> paper', 'latest message previewed');
  eq(await texts(page, '.net-line .btn'), ['Reading 1', '1 reader'], 'network counts');
  await shot(page, 'home');

  // ------------------------------------------------------------------ "On Nightowl" beside an author
  const onNet = await page.evaluate(() => new Promise((resolve) => {
    const host = document.createElement('div');
    window.OWL.people.annotateAuthor(host, 'Ann Muller', [{ pmid: '111' }, { pmid: '999' }]);
    window.OWL.people.annotateAuthor(host, 'Zed Other', [{ pmid: '111' }]);
    setTimeout(() => resolve(Array.from(host.querySelectorAll('.on-network')).map((n) => n.textContent)), 300);
  }));
  eq(onNet, ['On Nightowl: Ann M\u00fcllerYou read each other'], 'member linked from an author page only when the surname matches');

  // ------------------------------------------------------------------ block
  await page.click('.conv-row');
  await settle(page);
  await page.click('.bar .icon-btn[aria-label=Profile]');
  await settle(page);
  await page.click('.bar .icon-btn[aria-label=More]');
  await settle(page, 150);
  eq(await texts(page, '.sheet .action-label'), ['Remove reader', 'Block', 'Report'], 'member menu');
  await page.click('.sheet .action:nth-child(2)');
  await settle(page, 150);
  await page.click('.dialog .btn-danger');
  await settle(page);
  eq(await page.evaluate(() => [window.Android.__net.blocks, window.Android.__net.follows.length]), [[['u-me', 'u-ann']], 0], 'block stored and follows ended');
  eq(await page.evaluate(() => document.querySelectorAll('.view:not(.is-hidden)').length), 1, 'back on the People tab');
  ok(await page.isVisible('.view-people'), 'the People tab is showing');
  await page.fill('.people-search input', 'ann');
  await settle(page, 600);
  eq(await texts(page, '.people-results .person-name'), ['Cat Annan'], 'blocked member no longer found');

  // ------------------------------------------------------------------ account: sign out
  await page.click('.view-people .bar .icon-btn[aria-label=Account]');
  await settle(page, 150);
  eq(await texts(page, '.sheet .action-label'), ['Your profile', 'Blocked people', 'Sign out', 'Delete my account', 'Network server'], 'account menu');
  await page.click('.sheet .action:nth-child(3)');
  await settle(page);
  eq(await text(page, '.join-title'), 'Join the Nightowl network', 'signed out');
  eq(app.errors, [], 'no page errors (corresponding author run)');
  await app.browser.close();

  // ------------------------------------------------------------------ joining as a coauthor
  app = await openApp({ cloud: { code: '123456', members: MEMBERS, session: { email: 'bob@erasmusmc.nl', user: 'u-bob' } }, cloudScript: FN_COAUTHOR });
  page = app.page;
  await openPeople(page);
  await page.waitForSelector('.join-title');
  eq(await text(page, '.join-title'), 'Not found as a corresponding author', 'not found on PubMed');
  ok(await page.isVisible('.join-form'), 'coauthor form offered');
  await shot(page, 'not-found');
  await page.fill('.join-form input', '999');
  await page.click('.join-form .btn-primary');
  await settle(page);
  ok((await text(page, '#toasts')).indexOf('No PubMed paper') >= 0, 'unknown paper explained');
  await page.fill('.join-form input', '111');
  await page.click('.join-form .btn-primary');
  await settle(page);
  eq(await text(page, '.paper-pick-title'), 'Microglia and ageing', 'paper shown');
  eq(await texts(page, '.choices:first-of-type .choice-title'), ['Bob de Vries', 'Ann M\u00fcller'], 'collective author names are left out');
  ok(await page.isDisabled('.footer-bar .btn-primary'), 'send disabled until both chosen');
  const choices = await page.$$('.choice');
  await choices[0].click();
  await choices[2].click();
  eq(await text(page, '.footer-bar .btn-primary'), 'Ask Ann M\u00fcller to confirm', 'names who will be asked');
  await shot(page, 'choose');
  await page.click('.footer-bar .btn-primary');
  await settle(page, 400);
  eq(await page.evaluate(() => window.__request), { action: 'request_endorsement', pmid: 111, me: 0, contact: 1 }, 'request sent with the choices');
  eq(await text(page, '.join-title'), 'Waiting for Ann M\u00fcller', 'pending screen');
  await shot(page, 'pending');
  eq(app.errors, [], 'no page errors (coauthor run)');
  await app.browser.close();

  // ------------------------------------------------------------------ free mail cannot be endorsed
  app = await openApp({ cloud: { code: '1', members: MEMBERS, session: { email: 'bob@gmail.com', user: 'u-bob' } }, cloudScript: FN_GMAIL });
  page = app.page;
  await openPeople(page);
  await page.waitForSelector('.join-title');
  ok((await text(page, '.join')).indexOf('institutional email address') >= 0, 'free mail: asked for an institutional address');
  ok(!(await page.$('.join-form')), 'no coauthor form for free mail');
  await app.browser.close();

  // ------------------------------------------------------------------ sample data, no server at all
  app = await openApp();
  page = app.page;
  await openPeople(page);
  await page.click('.view-people .empty .btn');
  await settle(page, 600);
  ok(await page.isVisible('.demo-banner'), 'sample data: banner shown');
  eq(await texts(page, '.conv-name'), ['Tomas Brenner', 'Ada Whitlock', 'Mira Okafor'], 'sample conversations, newest first');
  eq(await text(page, '.conv-row.is-unread .conv-unread'), '2', 'unread messages counted');
  eq(await text(page, '.people-home .section-title'), 'New reader', 'a new reader in the sample');
  eq(await texts(page, '.net-line .btn'), ['Reading 5', '6 readers'], 'sample reading list and readers');
  await shot(page, 'demo-home');
  await page.click('.net-line .btn:nth-child(2)');
  await settle(page);
  eq((await texts(page, '.view:not(.is-hidden) .person-name')).length, 6, 'readers list');
  await shot(page, 'demo-readers');
  await page.click('.bar .icon-btn[aria-label=Back]');
  await settle(page);
  await page.click('.conv-row.is-unread');
  await settle(page, 500);
  eq(await texts(page, '.msg:not(.is-mine) .msg-body'), ['Quick question about your clustering resolution.', 'Did you use 0.8 for the astrocyte subsets?'], 'sample thread');
  await page.fill('.msg-input', 'Yes, 0.8 and then subclustered.');
  await page.click('.msg-send');
  await page.waitForTimeout(11500);
  eq((await texts(page, '.msg:not(.is-mine) .msg-body')).length, 3, 'sample author replies');
  await shot(page, 'demo-thread');
  await page.click('.bar .icon-btn[aria-label=Back]');
  await settle(page);
  await page.fill('.people-search input', 'kenji');
  await settle(page, 600);
  await page.click('.people-results .person-row');
  await settle(page);
  await page.click('.profile-actions .btn-primary');
  await page.waitForTimeout(5600);
  await page.evaluate(() => { window.__owlBack(); });
  await settle(page);
  await page.fill('.people-search input', 'kenji');
  await settle(page, 600);
  eq(await text(page, '.people-results .person-rel'), 'You read each other', 'a sample author reads you back');
  await shot(page, 'demo-search');
  await page.click('.demo-banner .btn');
  await settle(page);
  eq(await text(page, '.view-people .empty-title'), 'The network is not set up', 'leaving the sample data');
  eq(app.errors, [], 'no page errors (sample data)');
  await app.browser.close();

  console.log('people: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

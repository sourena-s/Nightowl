/*
 * The developer's invites: the screen in My network's menu (any address, as many as needed), and an activation link
 * (#invite=address) opening the join flow at the code step with the address filled in.
 * Run: node web-tests/developer-invite.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

const DEV = `window.__netFn = {
  status: function (b, net) { return [200, { email: net.session.email, developer: true, member: net.members[net.session.user], endorsement: null }]; },
  developer_invite: function (b, net) {
    net.sentInvites = (net.sentInvites || []).concat(b.invites);
    return [200, { sent: b.invites.filter(function (x) { return /@/.test(x.email); }).length,
      results: b.invites.map(function (x) { return /@/.test(x.email) ? { email: x.email, ok: true } : { email: x.email, ok: false, reason: 'not an email address' }; }) }];
  }
};`;

(async () => {
  // the developer, signed in and a member
  let app = await openApp({ cloud: { code: '123456', members: { 'u-dev': { name: 'Sourena Soheili', route: 'author', pmids: [], domain: 'gmail.com', messages_on: true } },
    session: { email: 'sourena.soheili@gmail.com', user: 'u-dev' } }, cloudScript: DEV });
  let page = app.page;
  await page.click('.tab[data-root=network]'); await wait(800);
  // the welcome dialog of a first visit
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  await page.click('.view-network .ribbon-menu'); await wait(300);
  const items = await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .action-label')).map((n) => n.textContent));
  ok(items.indexOf('Send invites (developer)') >= 0, 'the developer has Send invites: ' + items.join(' | '));
  await page.locator('.sheet .action', { hasText: 'Send invites (developer)' }).click(); await wait(400);
  const addresses = Array.from({ length: 9 }, (_, i) => 'person' + i + '@gmail.com').join('\n') + '\nBen Lee <ben.lee@harvard.edu>, nonsense';
  await page.fill('.dev-invite-box', addresses); await wait(100);
  ok(/Send 10 invites/.test(await page.textContent('.frame-footer .btn-primary, .view .btn-primary.btn-block')), 'ten valid addresses counted');
  await page.locator('button', { hasText: /^Send 10 invites$/ }).click(); await wait(500);
  const sent = await page.evaluate(() => window.Android && window.Android.__net ? window.Android.__net.sentInvites : null);
  ok(!sent || sent.length === 10, 'ten sent in one call (no limit of seven)');
  ok(/10 invites sent/.test(await page.textContent('.dev-invite-results')), 'the result says how many were sent');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();

  // someone else: no developer screen
  app = await openApp({ cloud: { code: '123456', members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } },
    session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } } });
  page = app.page;
  await page.click('.tab[data-root=network]'); await wait(800);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  await page.click('.view-network .ribbon-menu'); await wait(300);
  ok(!(await page.evaluate(() => Array.from(document.querySelectorAll('.sheet .action-label')).some((n) => /developer/.test(n.textContent)))), 'not shown to others');
  await app.browser.close();

  // the activation link: the join flow at the code step, the address filled in
  app = await openApp({ cloud: { code: '123456', members: {} }, cloudScript: 'history.replaceState(null, "", location.pathname + "#invite=ana.k%40gmail.com");' });
  page = app.page;
  await page.click('.tab[data-root=network]'); await wait(800);
  ok(/Activate your account/.test(await page.textContent('.view-network')), 'the link opens Activate your account');
  ok(await page.inputValue('.view-network .join .input') === 'ana.k@gmail.com', 'with the invited address filled in');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();

  // the start screen for someone not on the network yet
  app = await openApp({ cloud: { code: '123456', members: {} } });
  page = app.page;
  await page.click('.tab[data-root=network]'); await wait(800);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  const intro = await page.textContent('.view-network .join');
  ok(/new publications on the authors, journals and topics you follow/.test(intro), 'without an account: authors, journals and topics');
  ok(await page.$eval('.join-stress', (x) => x.textContent === 'There is no public posting.' && getComputedStyle(x).fontWeight >= 700 && /underline/.test(getComputedStyle(x).textDecorationLine)), 'no public posting: bold and underlined');
  ok(/corresponding author of a published paper sign up directly/.test(intro) && /corresponding author of one of those papers, at their institute, confirms them/.test(intro), 'who can join');
  await page.screenshot({ path: '/tmp/join-start.png' });
  await page.fill('.view-network .join input.input', 'ann@erasmusmc.nl').catch(() => {});
  await page.locator('button', { hasText: 'Sign up with institutional email' }).click().catch(() => {}); await wait(300);
  const emailNext = page.locator('.view-network .join .btn-primary');
  if (await page.$('.view-network .join input[type=email]')) { await page.fill('.view-network .join input[type=email]', 'ann@erasmusmc.nl'); await emailNext.first().click(); await wait(500); }
  const roles = await page.textContent('.view-network .join').catch(() => '');
  ok(/same domain as yours/.test(roles), 'the co-author choice says the corresponding author shares your email domain');
  await app.browser.close();

  // signing up: the code is sent only after the terms are ticked
  app = await openApp({ cloud: { code: '123456', members: {} }, cloudScript: 'history.replaceState(null, "", location.pathname + "#invite=ana.k%40gmail.com");' });
  page = app.page;
  await page.click('.tab[data-root=network]'); await wait(800);
  ok(await page.isDisabled('.view-network .join .btn-primary'), 'no code before the terms are accepted');
  ok(/16 or older and I accept the Terms of Use and the Privacy Notice/.test(await page.textContent('.terms-tick')), 'the tick says what is accepted');
  await page.click('.terms-tick'); await wait(100);
  ok(!(await page.isDisabled('.view-network .join .btn-primary')), 'ticked: the code can be sent');
  await page.screenshot({ path: '/tmp/terms-signup.png' });
  await app.browser.close();

  // a member who has not accepted this version is asked once, and it is recorded
  const ASK = `window.__netFn = {
    status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: !!net.accepted } }]; },
    accept_terms: function (b, net) { net.accepted = b.version; return [200, { accepted: true, version: b.version }]; }
  };`;
  app = await openApp({ cloud: { code: '123456', members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } },
    session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } }, cloudScript: ASK });
  page = app.page;
  await page.click('.tab[data-root=network]'); await wait(1200);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  ok(/Terms of Use and Privacy Notice/.test(await page.textContent('.view-network .join-title').catch(() => '')), 'the member is asked to accept');
  await page.click('.terms-tick'); await wait(100);
  await page.locator('button', { hasText: 'Accept and continue' }).click(); await wait(600);
  ok(await page.evaluate(() => TESS.store.getMeta('terms_accepted', '')) === '2026-12-09', 'accepted and kept');
  ok(!app.errors.length, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();

  console.log('developer-invite: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

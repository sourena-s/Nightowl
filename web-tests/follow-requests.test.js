/*
 * Following asks first: Ann taps Follow on Bob's page; it says Requested, and their conversation shows her request
 * pending. Bob sees it in Messages (and the badge) and answers with a green tick or a red cross; then Ann follows him,
 * and both conversations say so. No new-follower notice above the subtabs. Run: node web-tests/follow-requests.test.js
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

const ME = `window.__netFn = { status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: true } }]; } };`;
(async () => {
  const app = await openApp({ stayHome: true, cloudScript: ME, cloud: { code: '123456', session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' },
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], messages_on: true }, 'u-bob': { name: 'Bob Barnowl', route: 'author', pmids: [], messages_on: true } },
    follows: [] } });
  const page = app.page, wait = (ms) => page.waitForTimeout(ms || 400);
  const net = (f, arg) => page.evaluate(f, arg);
  await page.click('.tab[data-root=network]'); await wait(1500); await page.keyboard.press('Escape'); await wait(300);
  // Ann asks to follow Bob
  await page.evaluate(() => TESS.people.openMember({ id: 'u-bob', name: 'Bob Barnowl' })); await wait(900);
  await page.locator('.view:not(.is-hidden) .btn', { hasText: /^Follow$/ }).first().click(); await wait(700);
  ok(await page.locator('.view:not(.is-hidden) .btn', { hasText: /^Requested$/ }).count() === 1, 'Follow: it says Requested');
  ok(!(await net(() => window.Android.__net.follows.some((f) => f[0] === 'u-ann' && f[1] === 'u-bob'))), 'not following yet');
  await page.evaluate(() => TESS.people.openThread({ id: 'u-bob', name: 'Bob Barnowl', messages_on: true })); await wait(1000);
  ok(/You asked to follow Bob Barnowl\.\s*Pending/.test(await page.textContent('.msg-follow')), 'Ann conversation: her request, pending');
  // Bob: the request in Messages, with the badge
  await net(() => { const n = window.Android.__net; n.session = { email: 'bob@uu.nl', user: 'u-bob' }; });
  await page.evaluate(() => { TESS.store.setMeta('people_member', JSON.stringify({ id: 'u-bob', name: 'Bob Barnowl', messages_on: true })); });
  for (let k = 0; k < 4; k++) { await page.evaluate(() => TESS.views.back()); await wait(200); }
  await page.click('.tab[data-root=folders]'); await wait(300); await page.click('.tab[data-root=network]'); await wait(1500);
  ok(!(await page.$('.new-follower')) && !/New follower/.test(await page.textContent('.view-network')), 'no new-follower notice above the subtabs');
  await page.locator('.view-network [role=tab]', { hasText: /Messages/ }).first().click(); await wait(1000);
  const row = page.locator('.conv-row', { hasText: 'Ann Muller' });
  ok(await row.count() === 1 && /Asks to follow you/.test(await row.textContent()), 'Bob Messages: Ann asks to follow him');
  ok(/1/.test(await page.textContent('.tab[data-root=network]')), 'and the badge counts it');
  await row.click(); await wait(1000);
  ok(await page.$('.msg-follow .follow-yes') && await page.$('.msg-follow .follow-no'), 'in the conversation: a green tick and a red cross');
  await page.click('.msg-follow .follow-yes'); await wait(1000);
  ok(await net(() => window.Android.__net.follows.some((f) => f[0] === 'u-ann' && f[1] === 'u-bob')), 'accepted: Ann follows Bob');
  ok(/You accepted/.test(await page.textContent('.msgs')) && /Ann Muller follows you now/.test(await page.textContent('.msgs')), 'Bob conversation says so');
  // Ann again: accepted
  await net(() => { window.Android.__net.session = { email: 'a.muller@erasmusmc.nl', user: 'u-ann' }; });
  await page.evaluate(() => TESS.store.setMeta('people_member', JSON.stringify({ id: 'u-ann', name: 'Ann Muller', messages_on: true })));
  await page.evaluate(() => TESS.views.back()); await wait(300);
  await page.evaluate(() => TESS.people.openThread({ id: 'u-bob', name: 'Bob Barnowl', messages_on: true })); await wait(1200);
  ok(/Bob Barnowl accepted\. You follow them now\./.test(await page.textContent('.msgs')) && /Accepted/.test(await page.textContent('.msgs')), 'Ann conversation: accepted, she follows him');
  // Ann's Messages: Bob's answer, as a row with a badge until she opens it
  await page.evaluate(() => TESS.views.back()); await wait(300);
  await page.click('.tab[data-root=folders]'); await wait(300); await page.click('.tab[data-root=network]'); await wait(1500);
  await page.locator('.view-network [role=tab]', { hasText: /Messages/ }).first().click(); await wait(1000);
  const aRow = page.locator('.conv-row', { hasText: 'Bob Barnowl' });
  ok(await aRow.count() === 1 && /Accepted your follow request/.test(await aRow.textContent()), 'Ann Messages: Bob accepted (seen already in the conversation)');
  await aRow.click(); await wait(1000);
  await page.evaluate(() => TESS.views.back()); await wait(300);
  await page.locator('.view-network [role=tab]', { hasText: /Messages/ }).first().click(); await wait(1000);
  ok(await page.locator('.conv-row', { hasText: 'Bob Barnowl' }).locator('.conv-unread').count() === 0, 'opened: no longer new');
  // both unfollow, then Ann asks again: a new request, pending, and Bob gets it again
  await page.evaluate(() => { const n = window.Android.__net; n.follows = n.follows.filter((f) => !(f[0] === 'u-bob' && f[1] === 'u-ann')); });
  await page.evaluate(() => new Promise((r) => TESS.cloud.unfollow('u-bob', r)));
  ok(!(await page.evaluate(() => window.Android.__net.requests.some((q) => q.requester === 'u-ann' && q.answered))), 'unfollowed: the old answer is gone');
  await page.evaluate(() => TESS.people.openMember({ id: 'u-bob', name: 'Bob Barnowl' })); await wait(900);
  await page.locator('.view:not(.is-hidden) .btn', { hasText: /^Follow( back)?$/ }).first().click(); await wait(700);
  ok(await page.evaluate(() => window.Android.__net.requests.some((q) => q.requester === 'u-ann' && q.target === 'u-bob' && !q.answered)), 'following again: a new request, pending');
  await page.evaluate(() => TESS.views.back()); await wait(300);
  await page.evaluate(() => { window.Android.__net.session = { email: 'bob@uu.nl', user: 'u-bob' }; TESS.store.setMeta('people_member', JSON.stringify({ id: 'u-bob', name: 'Bob Barnowl', messages_on: true })); });
  await page.click('.tab[data-root=folders]'); await wait(300); await page.click('.tab[data-root=network]'); await wait(1500);
  await page.locator('.view-network [role=tab]', { hasText: /Messages/ }).first().click(); await wait(1000);
  ok(/Asks to follow you/.test(await page.locator('.conv-row', { hasText: 'Ann Muller' }).textContent()), 'Bob gets the new request in Messages');
  // Bob accepts in the conversation; Ann has not opened hers: the answer is a new row in her Messages
  await page.locator('.conv-row', { hasText: 'Ann Muller' }).click(); await wait(1000);
  await page.click('.msg-follow .follow-yes'); await wait(800);
  await page.evaluate(() => TESS.views.back()); await wait(300);
  await page.evaluate(() => { window.Android.__net.session = { email: 'a.muller@erasmusmc.nl', user: 'u-ann' }; TESS.store.setMeta('people_member', JSON.stringify({ id: 'u-ann', name: 'Ann Muller', messages_on: true })); });
  await page.click('.tab[data-root=folders]'); await wait(300); await page.click('.tab[data-root=network]'); await wait(1500);
  await page.locator('.view-network [role=tab]', { hasText: /Messages/ }).first().click(); await wait(1000);
  const nRow = page.locator('.conv-row', { hasText: 'Bob Barnowl' });
  ok(/Accepted your follow request/.test(await nRow.textContent()) && await nRow.locator('.conv-unread').count() === 1, 'the answer lands in Ann Messages, marked new');
  ok(/1/.test(await page.textContent('.tab[data-root=network]')), 'and the tab badge counts it');
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('follow-requests: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

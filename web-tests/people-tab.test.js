/*
 * People: those you follow and those who follow you in one subtab. First both ways, then you only, then them only,
 * each with a sign (arrows) saying which way. Run: node web-tests/people-tab.test.js
 */
'use strict';
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }

const ME = `window.__netFn = { status: function (b, net) { return [200, { email: net.session.email, member: net.members[net.session.user], terms: { version: '2026-12-09', accepted: true } }]; } };`;
(async () => {
  const app = await openApp({ stayHome: true, cloudScript: ME, cloud: { code: '123456', session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' },
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], messages_on: true }, 'u-bob': { name: 'Bob Barnowl', route: 'author', pmids: [] },
      'u-cat': { name: 'Cat Strix', route: 'author', pmids: [] }, 'u-dan': { name: 'Dan Tyto', route: 'author', pmids: [] }, 'u-eve': { name: 'Eve Alba', route: 'author', pmids: [] } },
    follows: [['u-dan', 'u-ann'], ['u-ann', 'u-cat'], ['u-ann', 'u-bob'], ['u-bob', 'u-ann'], ['u-ann', 'u-eve'], ['u-eve', 'u-ann']] } });
  const page = app.page, wait = (ms) => page.waitForTimeout(ms || 400);
  await page.click('.tab[data-root=network]'); await wait(1500); await page.keyboard.press('Escape'); await wait(300);
  const tabs = await page.$$eval('.view-network [role=tab]', (n) => n.map((x) => x.textContent.replace(/\d+$/, '')));
  ok(tabs.indexOf('People') >= 0 && tabs.indexOf('Followers') < 0 && tabs.indexOf('Following') < 0, 'one People subtab (' + tabs + ')');
  await page.click('.view-network [role=tab][data-section=people]'); await wait(800);
  const rows = await page.$$eval('.people-list .person-row', (n) => n.map((r) => r.querySelector('.person-name').textContent + ':' + (r.querySelector('.rel-sign') || { className: '' }).className.replace(/.*is-/, '')));
  ok(JSON.stringify(rows) === JSON.stringify(['Bob Barnowl:mutual', 'Eve Alba:mutual', 'Cat Strix:ifollow', 'Dan Tyto:followsme']), 'both ways, then you, then them, each with its sign: ' + rows);
  await page.screenshot({ path: '/tmp/people-tab.png' });
  ok(app.errors.length === 0, 'no page errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('people-tab: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/*
 * A member's addresses, on their Profile: a personal address added with a code, then signing in with it and the same
 * password; the institutional address changed, as when joining: by a corresponding author's address on their papers,
 * or confirmed by a corresponding author at the new institution (never by an invite).
 * Run: node web-tests/account-emails.test.js   (Playwright; CHROME=/path/to/chrome to use an installed browser)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('./harness');

let passed = 0, failed = 0;
function ok(c, label) { if (c) passed++; else { failed++; console.log('FAIL  ' + label); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 250));

const NET = `window.__netFn = {
  status: function (b, net) { var m = net.members[net.session.user];
    return [200, { email: net.session.email, member: m ? { name: m.name, route: m.route, pmids: m.pmids } : null, terms: { version: '2026-12-09', accepted: true } }]; },
  paper_contacts: function () { return [200, { paper: { pmid: 111, title: 'Microglia and sleep', journal: 'Glia', year: 2024 },
    authors: ['Ann Muller', 'Bob Boss'], contacts: [{ name: 'Bob Boss', email: 'b.boss@umcg.nl' }] }]; }
};`;

(async () => {
  const app = await openApp({ stayHome: true, cloud: { code: '123456',
    members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } },
    users: { 'a.muller@erasmusmc.nl': 'u-ann' }, passwords: { 'a.muller@erasmusmc.nl': 'pw-secret-1' }, corresponding: ['ann.muller@radboudumc.nl'],
    follows: [], session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } }, cloudScript: NET });
  const page = app.page;
  await page.click('.tab[data-root=network]'); await wait(1500);
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }
  const emails = () => page.textContent('.view-network .profile-emails');
  // the addresses are in Account security's dialog: opened, read, closed
  // Account security: in the menu (three stripes)
  const openSec = async () => { await page.click('.view-network .ribbon-menu'); await wait(300); await page.locator('.sheet .action', { has: page.locator('.action-label', { hasText: /^Account$/ }) }).click(); await wait(400); };
  const sec = async () => { if (!(await page.$('.overlay-dialog .security-body'))) { await openSec(); } return page.textContent('.overlay-dialog .security-body'); };
  ok(!/Institutional email/.test(await emails()), 'the Profile itself shows no address');
  ok(/Institutional email\s*a\.muller@erasmusmc\.nl/.test(await sec()), 'Account security: the institutional email');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- a personal address: a code, then it is on the account
  // Account security: not on the Profile; in the menu, the personal email, the password and the account in a dialog
  ok(!(await page.$('.profile-emails .profile-add')) && !(await page.$('.profile-security')), 'nothing of it on the Profile');
  await openSec();
  const dlg = '.overlay-dialog .security-body';
  ok(/Account security/.test(await page.textContent('.overlay-dialog .dialog-title')), 'tapped: a dialog titled Account security');
  ok(/Set a password|Change password/.test(await page.textContent(dlg)) && /Personal email/.test(await page.textContent(dlg)), 'in it: the password and the personal email');
  ok(/Sign out/.test(await page.textContent(dlg)) && /Delete my account/.test(await page.textContent(dlg)), 'and Sign out and Delete my account');
  ok(!/Set a password|Change password/.test(await emails()), 'not on the Profile itself');
  await page.locator(dlg + ' .profile-add', { hasText: 'Personal email' }).click(); await wait(300);
  await page.fill(dlg + ' .inline-edit input[type=email]', 'Ann.Home@gmail.com');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Send a code' }).click(); await wait(400);
  ok(/We emailed a code to\s*ann\.home@gmail\.com/.test(await page.textContent(dlg + ' .inline-edit')), 'a code is sent to it, in the dialog');
  await page.fill(dlg + ' .inline-edit input[aria-label=Code]', '000000');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Confirm' }).click(); await wait(400);
  ok(/not right/.test(await page.textContent('#toasts').catch(() => '')), 'a wrong code: it says so');
  await page.fill(dlg + ' .inline-edit input[aria-label=Code]', '123456');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Confirm' }).click(); await wait(700);
  ok(/Personal email\s*ann\.home@gmail\.com/.test(await page.textContent(dlg)), 'the personal email shows in Account security');
  // a password begun and the dialog closed: the change is dropped, and opening it again shows the plain rows
  await page.locator(dlg + ' .profile-add', { hasText: /Set a password|Change password/ }).click(); await wait(300);
  ok(await page.$(dlg + ' .inline-edit input[type=password]'), 'the password is typed in the dialog');
  await page.locator('.overlay-dialog .dialog-buttons button', { hasText: 'Close' }).click(); await wait(400);
  ok(!(await page.$('.overlay-dialog')) && !(await page.$('.view-network .inline-edit')), 'Close: the dialog and the unsaved change are gone');
  await openSec();
  ok(!(await page.$(dlg + ' .inline-edit')) && /Personal email\s*ann\.home@gmail\.com/.test(await page.textContent(dlg)), 'opened again: the rows, the personal email kept');
  await page.keyboard.press('Escape'); await wait(300);
  ok(!(await page.$('.overlay-dialog')), 'Esc closes it too');

  // ---- a new institutional address that is a corresponding author's on their papers: changed at once
  await sec();
  await page.locator(dlg + ' .profile-field', { hasText: 'Institutional email' }).locator('.edit-tag').click(); await wait(300);
  await page.fill(dlg + ' .inline-edit input[type=email]', 'ann@gmail.com');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Send a code' }).click(); await wait(400);
  ok(/institutional address, not a personal one/.test(await page.textContent('#toasts').catch(() => '')), 'a personal address is refused as institutional');
  await page.fill(dlg + ' .inline-edit input[type=email]', 'ann.muller@radboudumc.nl');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Send a code' }).click(); await wait(400);
  await page.fill(dlg + ' .inline-edit input[aria-label=Code]', '123456');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Confirm' }).click(); await wait(700);
  ok(/now ann\.muller@radboudumc\.nl/.test(await page.textContent('.overlay-dialog:last-child').catch(() => '')), 'by her papers: the address is changed at once');
  await page.keyboard.press('Escape'); await wait(300);
  ok(/Institutional email\s*ann\.muller@radboudumc\.nl/.test(await sec()), 'and Account security shows it');

  // ---- a new institutional address on no paper of hers: a corresponding author there confirms her (no invite)
  await sec();
  await page.locator(dlg + ' .profile-field', { hasText: 'Institutional email' }).locator('.edit-tag').click(); await wait(300);
  await page.fill(dlg + ' .inline-edit input[type=email]', 'a.muller@umcg.nl');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Send a code' }).click(); await wait(400);
  await page.fill(dlg + ' .inline-edit input[aria-label=Code]', '123456');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Confirm' }).click(); await wait(700);
  const sheet = await page.textContent(dlg + ' .inline-edit');
  ok(/confirmed as yours, but no paper of yours/.test(sheet), 'no paper of hers gives it: a corresponding author is asked');
  ok(!/invite/i.test(sheet), 'no invite offered');
  await page.fill(dlg + ' .inline-edit input[aria-label="Your paper: PubMed link, PMID or DOI"]', '111');
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Find the paper' }).click(); await wait(500);
  await page.locator(dlg + ' .inline-edit .choice', { hasText: 'Ann Muller' }).click(); await wait(200);
  await page.locator(dlg + ' .inline-edit button', { hasText: 'Yes, that is right' }).click(); await wait(700);
  ok(/emailed Bob Boss/.test(await page.textContent('.overlay-dialog:last-child').catch(() => '')), 'the corresponding author is emailed');
  await page.keyboard.press('Escape'); await wait(400);
  ok(/Waiting for Bob Boss to confirm a\.muller@umcg\.nl/.test(await sec()), 'Account security says it waits for them');
  ok(/Institutional email\s*ann\.muller@radboudumc\.nl/.test(await sec()), 'the address stays until they confirm');
  while (await page.$('.overlay-dialog')) { await page.keyboard.press('Escape'); await wait(200); }

  // ---- signing in with the personal address and the account's password
  await page.evaluate(() => {
    const net = window.Android.__net; net.passwords = { 'ann.muller@radboudumc.nl': 'pw-secret-1' }; net.users['ann.muller@radboudumc.nl'] = 'u-ann';
    net.aliases = { 'ann.home@gmail.com': 'ann.muller@radboudumc.nl' }; net.session = null;
    TESS.store.setMeta('people_member', '');
  });
  const signIn = (addr, pw) => page.evaluate(([a, p]) => new Promise((res) => TESS.cloud.signInPassword(a, p, (err) => res(err ? err.kind || 'error' : 'ok'))), [addr, pw]);
  ok(await signIn('ann.home@gmail.com', 'wrong') !== 'ok', 'personal address, wrong password: not signed in');
  ok(await signIn('ann.home@gmail.com', 'pw-secret-1') === 'ok', 'personal address and the password: signed in');
  ok(await page.evaluate(() => window.Android.__net.session && window.Android.__net.session.user) === 'u-ann', 'to her own account');

  ok(!app.errors.length, 'no errors: ' + app.errors.join(' | '));
  await app.browser.close();
  console.log('account-emails: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

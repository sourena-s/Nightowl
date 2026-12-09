/*
 * Tests the corresponding author's approve/decline page (docs/endorse.html) with a fake server function.
 * Run: node web-tests/endorse.test.js
 */
'use strict';
const path = require('path');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { chromium = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright').chromium; }

const PAGE = 'file://' + path.join(__dirname, '..', 'docs', 'endorse.html');
const REF = 'htvrvnigotovgyjgigzf';   // the page only talks to the Tesseract network's own project
const TOKEN = 'A'.repeat(43);
let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  let state = 'pending';
  const posts = [];
  await page.route('https://' + REF + '.supabase.co/functions/v1/endorse**', async (route) => {
    const req = route.request();
    const view = () => ({ status: state, name: 'Bob de Vries', email: 'bob@erasmusmc.nl', endorser: 'Ann M\u00fcller', paper: { pmid: 111, title: '<b>Microglia</b> & ageing' } });
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData());
      posts.push(body);
      state = body.decision === 'approve' ? 'approved' : 'declined';
    } else {
      eq(new URL(req.url()).searchParams.get('t'), TOKEN, 'GET sends the token');
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(view()) });
  });

  await page.goto(PAGE + '?p=' + REF + '&t=' + TOKEN);
  await page.waitForSelector('#ask:not([hidden])');
  eq(await page.textContent('h1'), 'Do you endorse Bob de Vries?', 'question names the requester');
  eq(await page.textContent('#title'), '<b>Microglia</b> & ageing', 'title shown as text, not HTML');
  eq(await page.getAttribute('#pubmed', 'href'), 'https://pubmed.ncbi.nlm.nih.gov/111/', 'PubMed link');
  eq(await page.textContent('#endorser'), 'Ann M\u00fcller', 'names the corresponding author');
  await page.screenshot({ path: path.join(__dirname, 'out', 'endorse-ask.png') });
  await page.click('#approve');
  await page.waitForSelector('#done:not([hidden])');
  eq(posts, [{ t: TOKEN, decision: 'approve' }], 'approve posts the decision');
  eq(await page.textContent('#doneTitle'), 'Approved', 'approved message');
  await page.screenshot({ path: path.join(__dirname, 'out', 'endorse-done.png') });

  // opening the link again shows the outcome, not the buttons
  await page.goto(PAGE + '?p=' + REF + '&t=' + TOKEN);
  await page.waitForSelector('#done:not([hidden])');
  eq(await page.textContent('#doneTitle'), 'Approved', 'answered request shows its outcome');

  await page.goto(PAGE + '?p=evil.example.com/x&t=' + TOKEN);
  await page.waitForSelector('#done:not([hidden])');
  eq(await page.textContent('#doneTitle'), 'This link is not valid', 'refuses a link to another server');

  state = 'pending';
  await page.goto(PAGE + '?p=' + REF + '&t=' + TOKEN);
  await page.waitForSelector('#ask:not([hidden])');
  await page.click('#decline');
  await page.waitForSelector('#done:not([hidden])');
  eq(await page.textContent('#doneTitle'), 'Declined', 'decline');

  await browser.close();
  console.log('endorse page: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();

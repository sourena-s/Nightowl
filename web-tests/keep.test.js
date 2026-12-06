/* Keeping the library: the file in Download/Nightowl (with the PDFs in pdf/), the copy on your account (gzip), and the
   API keys kept on your account. Each is brought back into a fresh install.
   Run: node web-tests/keep.test.js */
'use strict';
const { openApp } = require('./harness');
let passed = 0, failed = 0;
function eq(a, e, label) { if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a)); }
function ok(v, label) { eq(!!v, true, label); }
const MEMBER = { 'u-bob': { name: 'Bob de Vries', affiliation: 'Erasmus MC', route: 'author', pmids: [444], domain: 'erasmusmc.nl', messages_on: true } };

async function fill(page) {
  await page.evaluate(() => {
    const S = OWL.store;
    const id = S.insert({ type: 'article', title: 'Tau seeds in sorted nuclei', journal: 'Brain', year: 2024, authors: ['Strix, B'], tags: ['tau', 'FANS'], notes: 'Compare with our data.', doi: '10.1/tau' });
    S.setPdf(id, 'aaa.pdf', 'tau.pdf', 5000);
    S.insert({ type: 'article', title: 'Owl sleep', journal: 'Sleep', year: 2023, authors: ['Noctua, A'], tags: ['owls'] });
    const j = S.addFollow(OWL.online.journalFollow({ id: 'S1', name: 'Nature Neuroscience' }, ['alzheimer, dna']));
    S.addFollow(OWL.online.authorFollow({ id: 'A1', name: 'Athene Noctua' }, []));
    S.setReadsAll(S.follows().filter((f) => f.kind === 'author')[0].id, true);
    S.setJournalGroups(['tau, glia']);
    return j;
  });
}

(async () => {
  // ---------------------------------------------------------------- the file in Download/Nightowl
  let app = await openApp({ stayHome: true });
  let page = app.page;
  await fill(page);
  await page.evaluate(() => OWL.views.keepNow(true)); await page.waitForTimeout(200);
  const saved = await page.evaluate(() => ({ file: window.Android.__dataFile, pdfs: window.Android.__dataPdfs }));
  const data = JSON.parse(saved.file);
  eq(data.refs.map((r) => r.title).sort(), ['Owl sleep', 'Tau seeds in sorted nuclei'], 'the papers are in the file');
  eq(data.refs.filter((r) => r.title === 'Tau seeds in sorted nuclei')[0].notes, 'Compare with our data.', 'with their notes');
  eq(data.follows.map((f) => [f.kind, f.label, f.keywords, !!f.readAll]), [['author', 'Athene Noctua', [], true], ['journal', 'Nature Neuroscience', ['alzheimer, dna'], false]], 'what you read, with keywords and Read all papers');
  eq(data.meta.journal_groups, 'tau, glia', 'the keywords for all journals');
  eq(saved.pdfs.length, 1, 'the PDF goes to pdf/');
  ok(!/public_hidden|people_seen/.test(saved.file), 'no removed public papers or device state');
  await app.browser.close();

  // a fresh install: the empty library offers it back
  app = await openApp({ stayHome: true });
  page = app.page;
  await page.evaluate((s) => { window.Android.__dataFile = s.file; window.Android.__dataPdfs = s.pdfs; window.Android.__dataGranted = false; }, saved);
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(300);
  eq(await page.$$eval('.keeper .btn', (n) => n.map((e) => e.textContent)), ['From Download/Nightowl', 'From your Nightowl account', 'From an older copy in Documents/Nightowl'], 'ways to bring it back');
  await page.screenshot({ path: 'web-tests/out/keep-empty.png' });
  await page.locator('.keeper .btn', { hasText: 'From Download/Nightowl' }).click(); await page.waitForTimeout(200);
  await page.click('.dialog .btn-primary'); await page.waitForTimeout(600);
  eq(await page.evaluate(() => OWL.store.all({}).map((r) => r.title).sort()), ['Owl sleep', 'Tau seeds in sorted nuclei'], 'papers back');
  eq(await page.evaluate(() => OWL.store.all({}).filter((r) => r.title === 'Tau seeds in sorted nuclei')[0].tags), ['tau', 'FANS'], 'tags back');
  eq(await page.evaluate(() => OWL.store.follows().map((f) => [f.label, f.keywords, OWL.store.readsAll(f.id)])), [['Athene Noctua', [], true], ['Nature Neuroscience', ['alzheimer, dna'], false]], 'what you read back');
  eq(await page.evaluate(() => OWL.store.journalGroups().groups), ['tau, glia'], 'settings back');
  ok(await page.evaluate(() => !!OWL.store.all({}).filter((r) => r.title === 'Tau seeds in sorted nuclei')[0].pdf), 'the PDF back from pdf/');
  eq(app.errors, [], 'no page errors (folder)');
  await app.browser.close();

  // ---------------------------------------------------------------- the copy on your account, and the keys
  const net = { code: '1', members: JSON.parse(JSON.stringify(MEMBER)), session: { email: 'bob@erasmusmc.nl', user: 'u-bob' } };
  app = await openApp({ stayHome: true, cloud: net });
  page = app.page;
  await fill(page);
  await page.evaluate(() => {
    OWL.store.setMeta('people_member', JSON.stringify({ id: 'u-bob', name: 'Bob de Vries', route: 'author', messages_on: true }));
    window.Android.secretSet('gemini_key', 'AIza-secret');
    OWL.store.setMeta('openalex_key', 'oa-key');
  });
  await page.evaluate(() => OWL.views.keepNow(true)); await page.waitForTimeout(600);
  const kept = await page.evaluate(() => ({ backup: window.Android.__net.backup, keys: window.Android.__net.keys }));
  ok(kept.backup && kept.backup.encoding === 'gzip+base64' && kept.backup.papers === 2, 'the account copy is saved, gzip-compressed');
  ok(kept.backup.data.length < JSON.stringify(data).length, 'smaller than the JSON');
  eq(kept.keys, { gemini_key: 'AIza-secret', openalex_key: 'oa-key' }, 'the keys go to the server (which encrypts them)');
  await app.browser.close();

  app = await openApp({ stayHome: true, cloud: Object.assign({}, net, { backup: kept.backup, keys: kept.keys }) });
  page = app.page;
  await page.evaluate(() => OWL.store.setMeta('people_member', JSON.stringify({ id: 'u-bob', name: 'Bob de Vries', route: 'author', messages_on: true })));
  await page.click('.tab[data-root=library]'); await page.click('.tab[data-root=folders]'); await page.waitForTimeout(300);
  await page.locator('.keeper .btn', { hasText: 'From your Nightowl account' }).click(); await page.waitForTimeout(800);
  eq(await page.evaluate(() => OWL.store.all({}).map((r) => r.title).sort()), ['Owl sleep', 'Tau seeds in sorted nuclei'], 'papers back from the account');
  eq(await page.evaluate(() => OWL.store.follows().length), 2, 'what you read back from the account');
  eq(await page.evaluate(() => [JSON.parse(window.Android.secretGet('gemini_key')).value, OWL.store.getMeta('openalex_key', '')]), ['AIza-secret', 'oa-key'], 'keys back without typing them');
  eq(app.errors, [], 'no page errors (account)');
  await app.browser.close();

  console.log('keep: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

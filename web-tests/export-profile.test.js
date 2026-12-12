/* Export for other reference managers (Zotero CSL-JSON, EndNote .enw, RIS, BibTeX), and a Tesseract profile: what you
   read and its logic, Concepts, keywords, notes and papers, without PDFs, in a .zip; Import brings it back.
   Run: node web-tests/export-profile.test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { openApp } = require('./harness');
let passed = 0, failed = 0;
function ok(v, label) { if (v) { passed++; return; } failed++; console.log('FAIL  ' + label); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 300));

(async () => {
  // ---------------------------------------------------------------- the web version's .zip, read back by its own reader
  const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'webbridge.js'), 'utf8');
  const part = src.slice(src.indexOf('  /** The library.json inside an Android backup'), src.indexOf('  // ---------------------------------------------------------------- the bridge'));
  const ctx = { root: globalThis, TextEncoder, TextDecoder, Blob, Response, DataView, Uint8Array, Uint32Array, ArrayBuffer, Promise };
  vm.createContext(ctx);
  vm.runInContext(part + '\nthis.zipOne = zipOne; this.jsonFromZip = jsonFromZip;', ctx);
  const text = JSON.stringify({ app: 'tesseract', kind: 'profile', refs: [{ title: 'x'.repeat(5000) }] });
  const blob = await ctx.zipOne('library.json', text);
  const buf = await blob.arrayBuffer();
  ok(buf.byteLength < text.length / 5, 'the web profile .zip is packed: ' + buf.byteLength + ' bytes for ' + text.length);
  ok(await ctx.jsonFromZip(buf) === text, 'and reads back the same');

  // ---------------------------------------------------------------- a note over several lines keeps them, in every format
  ['util', 'model', 'parsers', 'exporters'].forEach((f) => require(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js', f + '.js')));
  const { model: M, exporters: X, parsers: P } = globalThis.TESS;
  const r = M.normalizeRef({ type: 'article', title: 'Sleep ~ a \\ b', authors: ['Muller, Ann'], journal: 'Neuron', year: 2024, doi: '10.1234/abc.5',
    notes: 'First line\nTY  - looks like a tag\n%A looks like EndNote\n@article{x,\nLast: 50% & {braces} \\ ~ ^' });
  [['RIS', X.libraryToRis], ['EndNote', X.libraryToEndnote], ['BibTeX', X.libraryToBibtex], ['CSL-JSON', X.libraryToCsl]].forEach(([n, fn]) => {
    const got = P.parseAny(fn([r])).refs || [];
    const x = got.length === 1 ? M.normalizeRef(got[0]) : {};
    ok(x.notes === r.notes && x.title === r.title, n + ': the note comes back line by line, and the title as it was');
  });

  // ---------------------------------------------------------------- the app
  const app = await openApp({ stayHome: true });
  const page = app.page;
  await page.evaluate(() => {
    const S = TESS.store, M = TESS.model;
    S.importRefs([M.normalizeRef({ type: 'article', title: 'Sleep spindles and memory', doi: '10.4444/s1', year: 2024, journal: 'Neuron', authors: ['Muller, Ann'], tags: ['Sleep', 'Memory'], notes: 'Read again' })]);
    S.setConcepts([{ name: 'Sleep', words: ['sleep', 'spindles'] }]);
    S.addFollow({ kind: 'journal', label: 'Neuron', oa: 'filter=x', keywords: ['sleep AND memory'] });
  });
  const calls = (n) => page.evaluate((x) => window.Android.__calls.filter((c) => c[0] === x), n);
  await page.click('.tab[data-root=network]'); await wait(200); await page.click('.tab[data-root=folders]'); await wait(500);
  await page.click('.view-folders .ribbon-menu'); await wait(300);
  await page.locator('.sheet .action', { hasText: 'Export and settings' }).click(); await wait(400);
  const tools = await page.$$eval('.tools .tool-label', (n) => n.map((e) => e.textContent));
  ok(['For Zotero', 'For EndNote', 'As RIS', 'As BibTeX', 'Back up'].every((t) => tools.indexOf(t) >= 0), 'the export choices: ' + tools.join(' | '));
  await page.locator('.tool', { hasText: 'For Zotero' }).click(); await wait(200);
  await page.locator('.tool', { hasText: 'For EndNote' }).click(); await wait(200);
  const saved = await calls('saveText');
  const z = saved.find((c) => /\.json$/.test(c[1])), e = saved.find((c) => /\.enw$/.test(c[1]));
  ok(z && JSON.parse(z[3])[0].DOI === '10.4444/s1' && JSON.parse(z[3])[0].type === 'article-journal', 'Zotero: CSL-JSON with the paper');
  ok(e && /^%0 Journal Article/m.test(e[3]) && /^%R 10\.4444\/s1/m.test(e[3]) && /^%Z Read again/m.test(e[3]), 'EndNote: a tagged .enw with the paper and its note');

  ok(await page.$eval('.backup-pdfs input', (x) => !x.checked), 'Back up: With PDFs unticked at first');
  await page.locator('.tool', { hasText: 'Back up' }).click(); await wait(300);
  const prof = (await calls('saveProfile'))[0];
  ok(prof && /^tesseract-profile-\d{4}-\d{2}-\d{2}\.zip$/.test(prof[1]), 'the profile: a .zip');
  const data = JSON.parse(prof[2]);
  ok(data.kind === 'profile' && data.refs.length === 1 && data.refs[0].notes === 'Read again', 'with the papers and their notes');
  ok(data.refs.every((r) => !('pdf' in r) && !('pdfName' in r)), 'without PDFs');
  ok(data.follows.some((f) => f.label === 'Neuron' && /sleep/i.test(JSON.stringify(f.keywords))), 'with what you read and its logic: ' + JSON.stringify(data.follows));
  ok(/Sleep/.test(data.meta.concepts || ''), 'with the Concepts');
  ok(/Tesseract profile saved/.test(await page.textContent('body')), 'saved, it says so');
  await app.browser.close();

  // ---------------------------------------------------------------- brought back on a new install: Import, Import Tesseract profile
  const app2 = await openApp({ stayHome: true });
  const p2 = app2.page;
  await p2.click('.view-folders .ribbon-menu'); await wait(300);
  await p2.locator('.sheet .action', { hasText: /^Add papers/ }).first().click(); await wait(400);
  await p2.locator('.sheet .action', { hasText: /^Links, a folder of PDFs, or a backup/ }).first().click(); await wait(400);
  ok(await p2.$eval('.view:not(.is-hidden) .bar-title', (x) => x.textContent) === 'Import', 'Add papers, then Links, a folder of PDFs, or a backup: Import');
  await p2.locator('.import-profile').click(); await wait(200);
  ok((await p2.evaluate(() => window.Android.__calls.filter((c) => c[0] === 'pickRestore').length)) === 1, 'Import Tesseract profile picks a file');
  await p2.evaluate((json) => window.Android.__push({ type: 'restore', ok: true, json: json, renamed: {}, files: [] }), prof[2]);
  await wait(800);
  const back = await p2.evaluate(() => ({ refs: TESS.store.all({}).map((r) => [r.title, r.notes]), follows: TESS.store.follows().map((f) => f.label), concepts: TESS.store.concepts().map((c) => c.name) }));
  ok(back.refs.length === 1 && back.refs[0][1] === 'Read again', 'the papers back, with notes');
  ok(back.follows.indexOf('Neuron') >= 0, 'what you read back');
  ok(back.concepts.indexOf('Sleep') >= 0, 'the Concepts back');
  ok(!app2.errors.length, 'no errors: ' + app2.errors.join(' | '));
  await app2.browser.close();
  console.log('export-profile: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

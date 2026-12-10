/*
 * Speed: a large library (3000 papers, 60 keywords, 40 authors read, 900 papers in the Public library) on a phone-speed
 * CPU (4x slower), timing what people do: switching tabs, the filter pages, opening a paper, the view buttons, the
 * reading switches. Each action is timed from the tap until the next frame is drawn.
 * Run: node web-tests/perf/speed.js [label]   (PROFILE=1 for the busiest functions of each action)
 */
'use strict';
const { chromium } = require('playwright');
if (process.env.CHROME) { const launch = chromium.launch.bind(chromium); chromium.launch = (o) => launch(Object.assign({ executablePath: process.env.CHROME }, o || {})); }
const { openApp } = require('../harness');
const fs = require('fs');

const N_PAPERS = 3000, N_FEED = 900, N_READS = 40;

async function main() {
  const app = await openApp({ stayHome: true, cloud: { code: '123456', members: { 'u-ann': { name: 'Ann Muller', route: 'author', pmids: [111], domain: 'erasmusmc.nl', messages_on: true } },
    session: { email: 'a.muller@erasmusmc.nl', user: 'u-ann' } } });
  const page = app.page;
  const cdp = await page.context().newCDPSession(page);
  // fill the library
  await page.evaluate(([NP, NF, NR]) => {
    const S = TESS.store, M = TESS.model;
    const words = 'microglia tau sleep glia astrocyte synapse memory hippocampus cortex dopamine amyloid neuron mouse human fmri eeg genetics rna-seq aging stroke'.split(' ');
    const kws = []; for (let i = 0; i < 60; i++) kws.push(words[i % words.length] + (i >= words.length ? ' ' + Math.floor(i / words.length) : ''));
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const refs = [];
    for (let i = 0; i < NP; i++) {
      const tags = []; const n = 1 + Math.floor(rnd() * 4); for (let k = 0; k < n; k++) tags.push(kws[Math.floor(rnd() * kws.length)]);
      refs.push(M.normalizeRef({ type: 'article', title: 'Paper ' + i + ' on ' + tags.join(' and ') + ' in a long descriptive title that runs on', doi: '10.5555/p' + i,
        year: 2000 + (i % 27), date: (2000 + (i % 27)) + '-0' + (1 + i % 9) + '-1' + (i % 9), journal: ['Nature', 'Brain', 'eLife', 'Neuron', 'Cell'][i % 5],
        authors: ['Author' + (i % 300) + ', A.', 'Second' + (i % 97) + ', B.', 'Last' + (i % 53) + ', C.'], abstract: 'Abstract of paper ' + i + ' about ' + tags.join(', ') + '. '.repeat(1) + 'Lorem ipsum dolor sit amet. '.repeat(20), tags: tags }));
    }
    S.importRefs(refs);
    S.setConcepts([{ name: 'Sleep', words: ['sleep', 'eeg'] }, { name: 'Glia', words: ['microglia', 'astrocyte', 'glia'] }]);
    const fids = [];
    for (let i = 0; i < NR; i++) {
      const id = S.addFollow({ kind: i % 4 === 0 ? 'journal' : 'author', label: (i % 4 === 0 ? 'Journal ' : 'Reader') + i, oa: i % 4 === 0 ? 'filter=primary_location.source.id:S' + i : 'filter=author.id:A' + i, keywords: i % 3 ? ['sleep, glia', 'memory'] : [] });
      if (i % 4) S.setReadsAll(id, i % 2 === 0);
      fids.push(id);
    }
    S.setAuthorGroups(['sleep', 'microglia']);
    const rows = [];
    for (let i = 0; i < NF; i++) {
      const d = new Date(Date.UTC(2026, 11, 9) - i * 3 * 3600 * 1000).toISOString().slice(0, 10);
      rows.push({ follow: fids[i % NR], key: 'doi:10.6666/f' + i, kind: 'openalex', date: d, raw: JSON.stringify({ id: 'https://openalex.org/W' + i, doi: 'https://doi.org/10.6666/f' + i,
        display_name: 'Feed paper ' + i + ' on sleep and microglia in the hippocampus', publication_year: 2026, publication_date: d, type: 'article',
        authorships: [{ author: { id: 'A' + (i % NR), display_name: 'Reader ' + (i % NR) }, author_position: 'first' }, { author: { id: 'B' + i, display_name: 'Other ' + i }, author_position: 'last' }],
        primary_location: { source: { display_name: ['Nature', 'eLife', 'Neuron'][i % 3] } }, abstract: 'Sleep and microglia. '.repeat(30) }) });
    }
    window.Android.__feedRows = rows;
  }, [N_PAPERS, N_FEED, N_READS]);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // count the database calls each action makes (on the phone each one crosses from the page to Java and back)
  await page.evaluate(() => {
    const A = window.Android; window.__db = [];
    ['dbQuery', 'dbExec', 'dbBatch'].forEach((k) => { const f = A[k]; A[k] = function (sql, args) { const t = performance.now(); const r = f.apply(A, arguments); window.__db.push([k, String(sql).slice(0, 90) + (k !== 'dbQuery' ? ' ' + String(args).slice(0, 60) : ''), Math.round(performance.now() - t), String(r).length]); return r; }; });
  });

  const results = [];
  async function profileOf(fn) {
    if (!process.env.PROFILE) { await fn(); return null; }
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
    await fn();
    const { profile } = await cdp.send('Profiler.stop');
    const self = {}, byId = {}; profile.nodes.forEach((n) => { byId[n.id] = n; });
    const dt = profile.timeDeltas; const counts = {};
    profile.samples.forEach((id, i) => { counts[id] = (counts[id] || 0) + (dt[i] || 0); });
    Object.keys(counts).forEach((id) => { const n = byId[id], cf = n.callFrame; const k = (cf.functionName || '(anon)') + ' ' + (cf.url || '').replace(/^.*\//, '') + ':' + (cf.lineNumber + 1); self[k] = (self[k] || 0) + counts[id] / 1000; });
    return Object.entries(self).filter(([k]) => !/^\(idle\)|^\(program\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + ' ' + v.toFixed(0) + 'ms');
  }
  // tap, then wait until the next frame after the work: the time a person waits
  async function time(label, sel, opts) {
    opts = opts || {};
    await page.waitForTimeout(300);
    let ms = 0;
    const prof = await profileOf(async () => {
      ms = await page.evaluate(async ([sel, settle]) => {
        const el = typeof sel === 'string' ? document.querySelector(sel) : null;
        if (!el) return -1;
        const t0 = performance.now();
        el.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (settle) await new Promise((r) => setTimeout(r, settle));
        return performance.now() - t0;
      }, [sel, opts.settle || 0]);
    });
    const db = await page.evaluate(() => { const d = window.__db; window.__db = []; return d; });
    const gen = await page.evaluate(() => TESS.store.generation());
    results.push({ label, ms: Math.round(ms), prof, db, gen });
    return ms;
  }
  async function step(label, fn) {
    await page.waitForTimeout(300);
    let ms = 0;
    const prof = await profileOf(async () => { const t0 = Date.now(); await fn(); ms = Date.now() - t0; });
    results.push({ label, ms, prof, gen: await page.evaluate(() => TESS.store.generation()) });
  }

  await time('Private library (first draw)', '.tab[data-root=folders]');
  await time('Search tab', '.tab[data-root=library]');
  await time('Private library again', '.tab[data-root=folders]');
  await time('Private: one by one', '.view-folders .feed-boxes');
  await time('Private: back to boxes', '.view-folders .feed-boxes');
  await time('Private: open a box', '.view-folders .shelf-head');
  await step('Private: next filter page (swipe)', async () => { await page.evaluate(() => { const p = document.querySelector('.view-folders .kw-pages'); p.scrollLeft = p.clientWidth; }); await page.waitForTimeout(700); });
  await time('Private: tap a keyword chip', '.view-folders .kw-page2 .label-chip');
  await time('Private: open a paper', '.view-folders .shelf-box.is-open .pcard .pcard-head');
  await time('Public library (first draw)', '.tab[data-root=feed]');
  await step('Public: check for new papers (900)', async () => { await page.click('.view-feed .feed-refresh'); await page.waitForSelector('.view-feed .pcard', { timeout: 60000 }); await page.waitForTimeout(200);
    // later checks find nothing new (the stand-in database would otherwise insert every paper again, on this thread;
    // on the phone the check runs in Java, in the background, at most every six hours)
    await page.evaluate(() => { window.Android.__feedRows = []; }); });
  await time('Public: boxes', '.view-feed .feed-boxes');
  await time('Public: one by one', '.view-feed .feed-boxes');
  await time('Public: open a paper', '.view-feed .pcard .pcard-head');
  await time('My network', '.tab[data-root=network]', { settle: 50 });
  await time('Public library again', '.tab[data-root=feed]');
  await time('Private library again 2', '.tab[data-root=folders]');
  // the reading list and its switches (Search, Reading)
  await time('Search tab 2', '.tab[data-root=library]');
  await time('Search: Reading subtab', '.view-library .search-tabs button:not(.is-on)', { settle: 50 });
  await time('Reading: notify switch', '.view-library .logic-name, .view-library .read-name', {});
  await time('Reading: author position switch', '.view-library .logic-switch');

  await app.browser.close();
  const label = process.argv[2] || 'run';
  fs.writeFileSync('/tmp/speed-' + label + '.json', JSON.stringify(results, null, 1));
  results.forEach((r) => {
    const db = r.db || [];
    console.log((r.ms + 'ms').padStart(8) + '  ' + r.label + (r.gen ? ' {' + r.gen + '}' : '') + (db.length ? '   [' + db.length + ' db calls, ' + Math.round(db.reduce((t, x) => t + x[3], 0) / 1024) + ' KB]' : ''));
    if (r.prof) r.prof.forEach((p) => console.log('            ' + p));
    if (process.env.DB) { const by = {}; db.forEach((x) => { const k = x[0] + ' ' + x[1]; by[k] = by[k] || [0, 0, 0]; by[k][0]++; by[k][1] += x[2]; by[k][2] += x[3]; });
      Object.entries(by).sort((a, b) => b[1][2] - a[1][2]).slice(0, 6).forEach(([k, v]) => console.log('            ' + v[0] + 'x ' + Math.round(v[2] / 1024) + 'KB ' + v[1] + 'ms  ' + k)); }
  });
}
main().catch((e) => { console.error(e); process.exit(1); });

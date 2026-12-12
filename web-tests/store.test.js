/* Node tests for the library database layer, run against real SQLite (sql.js). Run: node web-tests/store.test.js */
'use strict';
var fs = require('fs');
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'model.js', 'parsers.js', 'exporters.js', 'store.js'].forEach(function (f) { require(path.join(JS, f)); });
var TESS = global.TESS, M = TESS.model, P = TESS.parsers, S = TESS.store;
var createMockBridge = require('./mock-bridge.js').createMockBridge;
var initSqlJs = require('sql.js');

var passed = 0, failed = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + e + '\n   actual   ' + a);
}
function ok(c, label) { eq(!!c, true, label); }
function fx(name) { return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'); }
function titles(res) { return res.rows.map(function (r) { return r.title; }); }

initSqlJs().then(function (SQL) {
  var bridge = createMockBridge(SQL);
  S.init(bridge);
  S.init(bridge);   // idempotent
  eq(S.stats(), { count: 0, withPdf: 0, pdfBytes: 0, starred: 0 }, 'empty stats');
  eq(S.list({}).total, 0, 'empty list');

  // ---- import: PubMed first, then the same paper from Scholar (must merge, not duplicate)
  var pubmed = P.parseAny(fx('pubmed.nbib'), '').refs;
  var res = S.importRefs(pubmed);
  eq([res.added.length, res.merged.length, res.unchanged.length], [2, 0, 0], 'import pubmed');
  var lecunId = res.ids[0];
  res = S.importRefs(P.parseAny(fx('scholar.bib'), '').refs);
  eq([res.added.length, res.merged.length, res.unchanged.length], [4, 1, 0], 'scholar.bib: one duplicate merged (publisher filled in)');
  eq(res.ids[0], lecunId, 'duplicate maps to existing id');
  var lecun = S.get(lecunId);
  eq([lecun.doi, lecun.pmid, lecun.publisher, lecun.citekey, lecun.volume], ['10.1038/nature14539', '26017442', 'Nature Publishing Group UK London', 'lecun2015deep', '521'], 'merged record');
  eq(lecun.authors, ['LeCun, Yann', 'Bengio, Yoshua', 'Hinton, Geoffrey'], 'authors preserved through storage');
  eq(lecun.keywords.length, 5, 'keywords preserved through storage');
  res = S.importRefs(P.parseAny(fx('scholar.ris'), '').refs);
  eq([res.added.length, res.merged.length, res.unchanged.length], [0, 0, 1], 'scholar.ris: nothing new');
  res = S.importRefs(P.parseAny(fx('scholar.enw'), '').refs);
  eq([res.added.length, res.merged.length, res.unchanged.length], [0, 0, 1], 'scholar.enw: nothing new');
  eq(S.stats().count, 6, 'count after imports');

  // the book "Deep learning" (Goodfellow 2016) must not be merged into the article "Deep learning" (LeCun 2015)
  var deep = S.list({ q: 'title:"deep learning"', sort: 'year_asc' });
  eq(deep.rows.map(function (r) { return [r.type, r.year]; }), [['article', 2015], ['book', 2016]], 'same title, different work kept apart');

  // duplicates inside one file
  var twice = P.parseAny(fx('crossref.json'), '').refs.concat(P.parseAny(fx('crossref.json'), '').refs);
  var fresh = [M.normalizeRef({ title: 'A brand new paper about owls at night', authors: ['Owl, Barn'], year: 2024 }),
    M.normalizeRef({ title: 'A brand-new paper about owls, at night.', authors: ['Owl, B.'], year: 2024, doi: '10.9999/owl.1' })];
  res = S.importRefs(fresh);
  eq([res.added.length, res.ids[0] === res.ids[1]], [1, true], 'two spellings of one new paper in the same import collapse');
  eq(S.get(res.ids[0]).doi, '10.9999/owl.1', 'in-file duplicate contributed its DOI');
  res = S.importRefs(twice);
  eq([res.added.length, res.merged.length, res.unchanged.length], [0, 0, 1], 'crossref copy of an existing paper adds nothing');
  eq(S.checkDuplicates([fresh[0], M.normalizeRef({ title: 'Never seen before in this library' })]).map(function (x) { return x !== null; }), [true, false], 'checkDuplicates');

  S.importRefs(P.parseAny(fx('mixed.ris'), '').refs);
  S.importRefs(P.parseAny(fx('tricky.bib'), '').refs);
  var total = S.stats().count;
  eq(total, 18, 'total after all fixtures');

  // ---- search
  eq(titles(S.list({ q: 'lecun' })), ['Deep learning'], 'search author');
  eq(titles(S.list({ q: 'LECUN hinton' })), ['Deep learning'], 'search is AND, case-insensitive');
  eq(titles(S.list({ q: 'schrodinger' })), ['Die gegenw\u00e4rtige Situation in der Quantenmechanik'], 'search ignores accents');
  eq(titles(S.list({ q: 'Schr\u00f6dinger gegenwartige' })), ['Die gegenw\u00e4rtige Situation in der Quantenmechanik'], 'accented query matches too');
  eq(S.list({ q: 'neural networks' }).total, 1, 'search MeSH keyword');
  eq(S.list({ q: '10.1038/nature14539' }).total, 1, 'search DOI');
  eq(S.list({ q: '26017442' }).total, 1, 'search PMID');
  eq(S.list({ q: '"lecun yann"' }).total, 1, 'phrase');
  eq(S.list({ q: '"yann lecun"' }).total, 0, 'phrase is literal');
  eq(S.list({ q: 'nature -lecun -watson' }).rows.every(function (r) { return r.authors.join(' ').indexOf('LeCun') < 0; }), true, 'exclusion');
  ok(S.list({ q: 'nature -lecun' }).total >= 2, 'exclusion keeps others');
  eq(S.list({ q: 'year:1953' }).total, 1, 'year filter');
  eq(S.list({ q: 'year:2015-2016' }).total, 3, 'year range');
  eq(S.list({ q: '100%' }).total, 0, 'percent sign is literal');
  eq(S.list({ q: '50% more' }).total, 1, 'literal percent matches the title that has it');
  eq(titles(S.list({ q: '_' })), ['The entry after a broken one is still read'], 'underscore is literal (only the cite key after_broken has one)');
  eq(S.list({ q: "o'neil" }).total, 1, 'apostrophe is safe');
  eq(S.list({ q: 'zzzzqqq' }).total, 0, 'no match');
  // title hits rank before abstract/keyword hits under the default ordering
  S.importRefs([M.normalizeRef({ title: 'Unrelated title', abstract: 'This abstract mentions residual learning in passing.', year: 2001 })]);
  eq(titles(S.list({ q: 'residual learning' }))[0], 'Deep residual learning for image recognition', 'title match ranks first');

  // ---- sorting, paging, filters
  var byYear = S.list({ sort: 'year_asc', limit: 500 }).rows.map(function (r) { return r.year; });
  var nonNull = byYear.filter(function (y) { return y !== null; });
  eq(nonNull, nonNull.slice().sort(function (a, b) { return a - b; }), 'year ascending');
  var byTitle = S.list({ sort: 'title', limit: 500 }).rows.map(function (r) { return TESS.util.fold(r.title); });
  eq(byTitle, byTitle.slice().sort(), 'title ordering');
  var p1 = S.list({ sort: 'title', limit: 5, offset: 0 }), p2 = S.list({ sort: 'title', limit: 5, offset: 5 });
  eq([p1.rows.length, p2.rows.length, p1.total], [5, 5, total + 1], 'paging');
  ok(p1.rows[4].id !== p2.rows[0].id, 'pages do not overlap');
  eq(S.list({ sort: 'author', limit: 3 }).rows.length, 3, 'author ordering runs');
  eq(S.list({ sort: 'no-such-sort' }).rows.length > 0, true, 'unknown sort falls back');

  // ---- star, pdf, edit, delete
  S.setStar(lecunId, true);
  eq(S.list({ filter: 'starred' }).rows.map(function (r) { return r.id; }), [lecunId], 'starred filter');
  eq(S.setPdf(lecunId, 'abc.pdf', 'LeCun 2015.pdf', 123456), '', 'attach pdf');
  eq(S.setPdf(lecunId, 'def.pdf', 'LeCun 2015.pdf', 222), 'abc.pdf', 'replace pdf returns old file');
  eq([S.list({ filter: 'pdf' }).total, S.list({ filter: 'nopdf' }).total], [1, total], 'pdf filters');
  eq(S.stats(), { count: total + 1, withPdf: 1, pdfBytes: 222, starred: 1 }, 'stats');
  eq(S.unreferencedFiles([{ name: 'def.pdf' }, { name: 'stray.pdf' }]).map(function (f) { return f.name; }), ['stray.pdf'], 'orphan files');
  var edited = S.get(lecunId);
  edited.title = 'Deep learning (edited)';
  edited.tags = ['to read', 'methods'];
  S.update(lecunId, M.normalizeRef(edited));
  var back = S.get(lecunId);
  eq([back.title, back.tags, back.starred, back.pdf, back.pdfSize], ['Deep learning (edited)', ['To read', 'Methods'], true, 'def.pdf', 222], 'edit keeps star and pdf');
  eq(S.list({ q: 'to read' }).total, 1, 'tags searchable');
  eq(S.list({ q: 'tag:"to read"' }).total, 1, 'tag filter');
  eq(S.list({ q: 'tag:"TO READ" tag:methods' }).total, 1, 'tag filter ignores case, combines');
  eq(S.list({ q: 'tag:read' }).total, 0, 'tag filter is exact, not a substring');
  eq(S.list({ q: '-tag:methods' }).total, total, 'tag exclusion');
  eq(S.tagCounts(), [{ tag: 'Methods', count: 1 }, { tag: 'To read', count: 1 }], 'tag counts');
  ok(back.modified >= back.added, 'modified stamp');
  // ---- editing tags: new, rename, merge, delete
  eq(S.addTag('Glia'), true, 'a new tag with no papers');
  eq(S.addTag('glia'), false, 'not twice');
  eq(S.tagCounts().map(function (t) { return t.tag + ':' + t.count; }), ['Methods:1', 'To read:1', 'Glia:0'], 'new tag listed last');
  eq(S.retag(['to read'], 'Reading'), 1, 'rename');
  eq(S.get(lecunId).tags, ['Reading', 'Methods'], 'renamed in place');
  eq(S.retag(['methods'], 'reading'), 1, 'merge into an existing tag');
  eq(S.get(lecunId).tags, ['Reading'], 'merged, once');
  eq(S.retag(['Glia'], 'Microglia'), 0, 'renaming an empty tag');
  eq(S.tagCounts().map(function (t) { return t.tag; }), ['Reading', 'Microglia'], 'the empty tag renamed');
  eq(S.retag(['Reading', 'Microglia'], ''), 1, 'delete');
  eq([S.get(lecunId).tags, S.tagCounts()], [[], []], 'gone from the paper and the list');
  edited = S.get(lecunId); edited.tags = ['to read', 'methods']; S.update(lecunId, M.normalizeRef(edited));

  // ---- settings
  eq(S.getMeta('sort', 'added'), 'added', 'meta default');
  S.setMeta('sort', 'title'); S.setMeta('sort', 'author');
  eq(S.getMeta('sort', 'added'), 'author', 'meta round trip');

  // ---- backup and restore into an empty library
  var backup = S.buildBackup();
  var count = S.stats().count;
  eq(S.remove(lecunId), 'def.pdf', 'delete returns pdf file');
  eq(S.get(lecunId), null, 'deleted');
  eq(S.remove(999999), '', 'delete missing is harmless');

  var bridge2 = createMockBridge(SQL);
  S.init(bridge2);
  var r1 = S.restoreBackup(backup, { 'def.pdf': 'def-1.pdf' }, ['def-1.pdf']);
  eq([r1.added.length, S.stats().count], [count, count], 'restore into empty library');
  var restored = S.list({ q: 'lecun' }).rows[0];
  var full = S.get(restored.id);
  eq([full.pdf, full.starred, full.tags, full.title], ['def-1.pdf', true, ['To read', 'Methods'], 'Deep learning (edited)'], 'restore keeps pdf (renamed), star, tags');
  ok(full.added === JSON.parse(backup).refs.filter(function (x) { return x.pdf; })[0].added, 'restore keeps original added date');
  var r2 = S.restoreBackup(backup, {}, ['def-1.pdf']);
  eq([r2.added.length, S.stats().count], [0, count], 'restoring twice adds nothing');
  var threw = false;
  try { S.restoreBackup('{"hello": 1}', {}, []); } catch (e) { threw = /not a Tesseract backup/.test(e.message); }
  ok(threw, 'foreign json rejected');

  // a failing statement rolls the whole batch back
  var before = S.stats().count;
  var out = JSON.parse(bridge2.dbBatch(JSON.stringify([
    { sql: "INSERT INTO refs (title) VALUES ('will be rolled back')", args: [] },
    { sql: 'INSERT INTO no_such_table (x) VALUES (1)', args: [] }
  ])));
  ok(out.error && S.stats().count === before, 'batch is atomic');

  // a paper deleted on purpose does not come back from a copy saved before (the account, another device)
  var copy = S.fullBackup();
  var gid = S.insert(M.normalizeRef({ type: 'article', title: 'A paper that will be deleted soon', doi: '10.9999/gone', year: 2020 }));
  var withIt = S.fullBackup();
  S.remove(gid);
  S.restoreFull(withIt, []);
  ok(!S.list({ q: 'deleted soon' }).total, 'a deleted paper stays deleted after restoring an older copy');
  ok(/10\.9999\/gone/.test(JSON.parse(S.fullBackup()).meta.deleted_keys), 'the deletion travels with the backup');
  var later = JSON.parse(withIt);
  later.refs.forEach(function (r) { if (r.doi === '10.9999/gone') r.added = Date.now() + 60000; });
  S.restoreFull(JSON.stringify(later), []);
  ok(S.list({ q: 'deleted soon' }).total === 1, 'added again after the deletion (on another device): it comes in');
  S.remove(S.list({ q: 'deleted soon' }).rows[0].id);
  S.importRefs([M.normalizeRef({ type: 'article', title: 'A paper that will be deleted soon', doi: '10.9999/gone', year: 2020 })]);
  ok(S.list({ q: 'deleted soon' }).total === 1 && !/10\.9999\/gone/.test(S.getMeta('deleted_keys', '')), 'importing it yourself forgets the deletion');
  ok(copy.length > 0, 'backup made');

  // keywords and Concepts start with a capital (acronyms in mixed case kept); what was kept before is changed once
  S.addTag('sleep spindles');
  ok(S.tagCounts().some(function (t) { return t.tag === 'Sleep spindles'; }), 'a new keyword starts with a capital');
  var fk = S.addFollow({ kind: 'author', label: 'A. Noctua', oa: 'filter=author.id:A1', keywords: ['tau, glia', 'mRNA', '@memory'] });
  eq(S.follows().filter(function (f) { return f.id === fk; })[0].keywords, ['Tau, Glia', 'mRNA', '@Memory'], 'the keywords of what you read too');
  eq(S.setConcepts([{ name: 'memory', words: ['hippocampus', 'fMRI'] }])[0], { name: 'Memory', words: ['Hippocampus', 'fMRI'] }, 'and Concepts');
  var someId = S.list({}).rows[0].id;
  bridge2.dbExec("UPDATE refs SET tags = ? WHERE id = ?", JSON.stringify(['old keyword\nmRNA', someId]));
  S.setMeta('keyword_capitals', '');
  S.init(bridge2);
  eq(S.get(someId).tags, ['Old keyword', 'mRNA'], 'keywords kept before are given their capital once');

  // ---- speed: settings in memory, quiet writes, kept answers that still follow every change
  S.setMeta('sort', 'year');
  eq(S.getMeta('sort', ''), 'year', 'a setting written is read back (from memory)');
  eq(JSON.parse(bridge2.dbQuery("SELECT v FROM meta WHERE k = 'sort'", '[]')).rows[0].v, 'year', 'and is in the database');
  var at = S.lastChange(), g0 = S.generation();
  S.setMeta('sort', 'year');
  ok(S.lastChange() === at && S.generation() === g0, 'the same value again changes nothing');
  bridge2.dbExec("INSERT OR REPLACE INTO meta (k, v) VALUES ('sort', 'title')", '[]');
  S.init(bridge2);
  eq(S.getMeta('sort', ''), 'title', 'init reads the settings afresh');
  var g1 = S.generation(), ix1 = S.tagIndex({});
  ok(S.tagIndex({}) === ix1, 'the keyword index is kept while nothing changes');
  S.setNotices(someId, [], true);
  ok(S.generation() === g1 && S.tagIndex({}) === ix1, 'a notice check that found nothing new keeps it');
  S.setNotices(someId, [{ type: 'retraction', severe: true }]);
  ok(S.generation() !== g1, 'a new notice counts as a change');
  var ix2 = S.tagIndex({});
  S.importRefs([M.normalizeRef({ type: 'article', title: 'A brand new paper about sleep spindles', doi: '10.9999/new1', year: 2026, tags: ['Spindles'] })]);
  var ix3 = S.tagIndex({});
  ok(ix3 !== ix2 && ix3.list.some(function (p) { return p.tags.indexOf('Spindles') >= 0; }), 'a new paper is in the index at once');
  var g2 = S.generation();
  S.setMeta('label_colours', '{"x":1}');
  ok(S.generation() !== g2 && S.tagIndex({}) === ix3, 'a shown setting redraws the screens without working out the papers again');
  var n0 = S.tagCounts().length;
  S.addTag('Unused keyword');
  ok(S.tagCounts().length === n0 + 1, 'a keyword without papers is counted at once');
  ok(S.withPdfs().every(function (r) { return !!r.pdf; }) && S.withPdfs().length === S.all({}).filter(function (r) { return r.pdf; }).length, 'the papers with a PDF, without reading them all');

  // ---- a search that matches more than 2000 papers finds them all (the Personal library's chips and papers), and
  // reads only their ids
  var many = [];
  for (var mi = 0; mi < 2100; mi++) many.push(M.normalizeRef({ type: 'article', title: 'Zebrafish cohort study number ' + mi, doi: '10.7070/z' + mi, year: 2024, tags: ['Zebrafish'] }));
  S.importRefs(many);
  var asked = [], dbQuery0 = bridge2.dbQuery;
  bridge2.dbQuery = function (sql, args) { asked.push(sql); return dbQuery0.call(bridge2, sql, args); };
  var wide = S.tagIndex({ q: 'zebrafish cohort' });
  bridge2.dbQuery = dbQuery0;
  eq(wide.list.length, 2100, 'a search matching 2100 papers shows all 2100');
  ok(asked.some(function (q) { return /^SELECT id FROM refs WHERE/.test(q); }) && !asked.some(function (q) { return /abstract|title, authors/.test(q) && /LIKE/.test(q); }),
    'and asks the database for ids only');
  eq(S.labelled({ q: 'zebrafish cohort', limit: 5 }).total, 2100, 'labelled counts them all too');
  eq(S.tagIndex({ q: 'no such words anywhere' }).list.length, 0, 'a search that finds nothing is empty');
  eq(S.tagIndex({ q: '-zebrafish' }).list.length, S.stats().count - 2100, 'an excluding word keeps the others');

  // ---- incremental backups: the same text as a full one, made again only for the papers that changed
  var b1 = JSON.parse(S.fullBackup());
  eq(JSON.stringify(b1.refs), JSON.stringify(S.all({})), 'the backup holds every paper, as all() reads them');
  S.fullBackup();
  eq(S.backupStats().made, 0, 'nothing changed: no paper is made again');
  var oneId = S.all({})[3].id, one = S.get(oneId);
  one.notes = 'Changed for the backup'; S.update(oneId, one);
  var b2 = JSON.parse(S.fullBackup());
  eq(S.backupStats().made, 1, 'one paper changed: only it is made again');
  eq(b2.refs.filter(function (r) { return r.id === oneId; })[0].notes, 'Changed for the backup', 'with its change');
  S.retag(['Zebrafish'], 'Danio');
  var b3 = JSON.parse(S.fullBackup());
  ok(S.backupStats().made >= 2100 && !b3.refs.some(function (r) { return (r.tags || []).indexOf('Zebrafish') >= 0; }), 'a keyword renamed everywhere (no modified time): those papers made again');
  S.remove(oneId);
  eq(JSON.parse(S.fullBackup()).refs.length, S.stats().count, 'a deleted paper leaves the backup');

  // ---- a preprint and its journal version: one paper (two DOIs), the journal version's details first
  var VT = 'Neurons accumulate disease-specific somatic genomic changes across tau pathologic states in Alzheimer\u2019s disease';
  var preId = S.insert({ type: 'preprint', title: VT.replace('\u2019', "'"), doi: '10.1101/2024.01.01.573910', journal: 'bioRxiv', year: 2024, authors: ['Miller, Michael B.', 'Huang, August Y.'], tags: ['Somatic mutation'], notes: 'Preprint note', abstract: 'The abstract' });
  var jId = S.insert({ type: 'article', title: VT, doi: '10.1038/s41467-025-00000-0', journal: 'Nature Communications', year: 2025, authors: ['Miller, Michael B.', 'Huang, August Y.'], tags: ['Alzheimer'] });
  eq(S.joinVersionPairs(), 1, 'a preprint and its journal version in the library: joined');
  var vj = S.get(jId);
  eq(!S.get(preId) && vj.doi === '10.1038/s41467-025-00000-0' && vj.preprint === '10.1101/2024.01.01.573910', true, 'into the journal version, the preprint\u2019s DOI kept as its preprint');
  eq(vj.tags.indexOf('Somatic mutation') >= 0 && vj.notes === 'Preprint note' && vj.abstract === 'The abstract', true, 'keywords, note and abstract of both');
  eq(S.checkDuplicates([M.normalizeRef({ type: 'preprint', title: VT, doi: '10.1101/2024.01.01.573910', journal: 'bioRxiv', year: 2024, authors: ['Miller, Michael B.'] })])[0], jId, 'the preprint arriving again: the same paper');
  var p2 = S.insert({ type: 'preprint', title: 'Another long preprint title about owls', doi: '10.1101/2023.05.05.000001', journal: 'bioRxiv', year: 2023, authors: ['Alba, Tyto'] });
  var r2 = S.importRefs([M.normalizeRef({ type: 'article', title: 'Another long preprint title about owls', doi: '10.1016/j.cell.2024.01.001', journal: 'Cell', year: 2024, authors: ['Alba, Tyto'] })]);
  var j2 = S.get(r2.ids[0]);
  eq(r2.ids[0] === p2 && j2.doi === '10.1016/j.cell.2024.01.001' && j2.preprint === '10.1101/2023.05.05.000001' && j2.journal === 'Cell', true, 'its journal version arriving: joined into it, the journal\u2019s details first');
  S.insert({ type: 'article', title: 'Two journal papers with one long title', doi: '10.1234/x1', year: 2020, authors: ['Smith, A.'] });
  eq(S.checkDuplicates([M.normalizeRef({ type: 'article', title: 'Two journal papers with one long title', doi: '10.1234/x2', year: 2020, authors: ['Smith, A.'] })])[0], null, 'two journal papers, two DOIs: still two');
  eq(S.checkDuplicates([M.normalizeRef({ type: 'preprint', title: VT, doi: '10.1101/2000.01.01.000002', journal: 'bioRxiv', year: 2024, authors: ['Someone, Else'] })])[0], null, 'a preprint by another first author: not joined');

  // ---- aliases: merged keywords are kept as aliases of the main one; papers, Concepts and logic carry the main name
  var a1 = S.insert({ type: 'article', title: 'Alias paper one', doi: '10.7777/al1', tags: ['AD', 'Tau'] });
  var a2 = S.insert({ type: 'article', title: 'Alias paper two', doi: '10.7777/al2', tags: ['Alzheimer'] });
  S.setConcepts(S.concepts().concat([{ name: 'Dementia', words: ['AD', 'Lewy'] }]));
  S.setJournalGroups(['AD, Tau']);
  eq(S.addAliases('Alzheimer\u2019s disease', ['AD', 'Alzheimer']), ['AD', 'Alzheimer'], 'aliases kept with the main keyword');
  eq([S.get(a1).tags, S.get(a2).tags], [['Alzheimer\u2019s disease', 'Tau'], ['Alzheimer\u2019s disease']], 'the papers carry the main name');
  eq(S.concepts().filter(function (c) { return c.name === 'Dementia'; })[0].words, ['Alzheimer\u2019s disease', 'Lewy'], 'a Concept has the main name (its aliases with it)');
  eq(S.journalGroups().groups, ['Alzheimer\u2019s disease, Tau'], 'the logic too');
  eq([S.mainOf('ad'), S.mainOf('Tau')], ['Alzheimer\u2019s disease', 'Tau'], 'an alias\u2019s main name');
  var a3 = S.importRefs([M.normalizeRef({ type: 'article', title: 'Alias paper three', doi: '10.7777/al3', tags: ['Alzheimer'] })]).ids[0];
  eq(S.get(a3).tags, ['Alzheimer\u2019s disease'], 'a paper coming with an alias gets the main name');
  S.insert({ type: 'article', title: 'Alias paper four', doi: '10.7777/al4', tags: ['Senile dementia'] });
  S.addAliases('Senile dementia', []);
  eq(S.addAliases('Alzheimer\u2019s disease', ['Senile dementia']).length, 3, 'one more alias');
  S.retag(['Alzheimer\u2019s disease'], 'Alzheimer disease (AD)');
  eq(S.aliasesOf('Alzheimer disease (AD)'), ['AD', 'Alzheimer', 'Senile dementia'], 'renamed: the aliases go with it');
  S.removeAlias('Alzheimer disease (AD)', 'Senile dementia');
  eq(S.aliasesOf('Alzheimer disease (AD)'), ['AD', 'Alzheimer'], 'an alias forgotten');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(1); });

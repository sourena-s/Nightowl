/* Keywords and Concepts as data: renames and merges reach Concepts and keyword groups, deletions stay deleted after a
   sync, capitals, AI keyword parsing. Run: node web-tests/keywords.test.js */
'use strict';
global.window = global;
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'model.js', 'logic.js', 'parsers.js', 'exporters.js', 'store.js', 'tagger.js', 'organise.js'].forEach(function (f) { require(path.join(JS, f)); });
var TESS = global.TESS, S = TESS.store, U = TESS.util, T = TESS.tagger, G = TESS.organise;
var createMockBridge = require('./mock-bridge.js').createMockBridge;
var initSqlJs = require('sql.js');
var passed = 0, failed = 0;
function eq(a, e, label) { var x = JSON.stringify(a), y = JSON.stringify(e); if (x === y) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + y + '\n   actual   ' + x); }

initSqlJs().then(function (SQL) {
  S.init(createMockBridge(SQL));
  var a = S.insert({ type: 'article', title: 'Plaques', authors: ['Alba, T'], tags: ['Alzheimers', 'Tau', 'Misc'], doi: '10.1/a' });
  S.setConcepts([{ name: 'Dementia', words: ['Alzheimers', 'Tau'] }]);
  S.setJournalGroups(['Alzheimers, Sleep']);
  var f = S.addFollow({ kind: 'author', label: 'Tyto Alba', oa: 'filter=author.id:A1', keywords: ['Alzheimers', 'Tau, Glia'] });
  var copy = S.fullBackup();   // as another device still has it

  S.retag(['Alzheimers'], "Alzheimer's disease");
  eq(S.concepts()[0].words, ["Alzheimer's disease", 'Tau'], 'a rename reaches the Concept');
  eq(S.journalGroups().groups, ["Alzheimer's disease, Sleep"], 'and the keyword groups for all journals');
  eq(S.follows().filter(function (x) { return x.id === f; })[0].keywords, ["Alzheimer's disease", 'Tau, Glia'], 'and an author\u2019s keywords');
  S.retag(['Tau'], '');
  eq(S.concepts()[0].words, ["Alzheimer's disease"], 'a deleted keyword leaves the Concept');
  eq(S.follows().filter(function (x) { return x.id === f; })[0].keywords, ["Alzheimer's disease", 'Tau, Glia'], 'but not the words looked for in abstracts');
  S.retag(['Misc'], '');

  S.restoreFull(copy, []);
  eq(S.get(a).tags.slice().sort(), ["Alzheimer's disease"], 'a copy from before: the renamed and deleted keywords do not come back');
  eq(S.concepts()[0].words, ["Alzheimer's disease"], 'nor into the Concept');

  // the other device renamed a keyword: done here too
  var b = S.insert({ type: 'article', title: 'Sleep', authors: ['Strix, B'], tags: ['Sleep loss'], doi: '10.1/b' });
  var theirs = JSON.parse(S.fullBackup());
  theirs.meta.keyword_changes = JSON.stringify({ 'sleep loss': { to: 'Sleep deprivation', at: Date.now() + 1000 } });
  S.restoreFull(JSON.stringify(theirs), []);
  eq(S.get(b).tags, ['Sleep deprivation'], 'a rename on the other device is done here');
  S.addTag('Misc');
  eq(Object.keys(JSON.parse(S.getMeta('keyword_changes', '{}'))).indexOf('misc'), -1, 'a keyword added again is wanted again');

  // Concepts: names that read the same are one
  S.setConcepts([{ name: 'Tumour', words: ['Glioma'] }, { name: 'Tumor', words: ['Melanoma', 'glioma'] }]);
  eq(S.concepts(), [{ name: 'Tumour', words: ['Glioma', 'Melanoma'] }], 'Tumour and Tumor: one Concept with both keywords');

  eq(['miRNA', 'lncRNA', 'scRNA-seq', 'p53', 'p-tau', 'mRNA', 'tau', 'tau, sleep', '@memory'].map(U.capital),
    ['miRNA', 'lncRNA', 'scRNA-seq', 'p53', 'p-tau', 'mRNA', 'Tau', 'Tau, Sleep', '@Memory'], 'capitals: acronyms and p53 kept');
  eq(T.parseTags('["3D imaging","16S rRNA","5-HT"]', []), ['3D imaging', '16S rRNA', '5-HT'], 'AI keywords keep their digits');
  eq(T.parseTags('Tau; Sleep; Microglia', []), ['Tau', 'Sleep', 'Microglia'], 'and are split on semicolons');
  eq(T.parseTags('1) tau 2) sleep', []), ['Tau', 'Sleep'], 'and numbered on one line');
  eq(G.isStatus('Important'), true, 'status keywords known');
  console.log('keywords: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
});

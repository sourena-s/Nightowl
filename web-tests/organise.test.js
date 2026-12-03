/* Node tests for tidying shelves (organise.js). Run: node web-tests/organise.test.js */
'use strict';
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'organise.js'].forEach(function (f) { require(path.join(JS, f)); });
var O = global.OWL.organise;
var passed = 0, failed = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + e + '\n   actual   ' + a);
}
function strip(list) { return list.map(function (s) { var o = {}; Object.keys(s).forEach(function (k) { if (k !== 'id') o[k] = s[k]; }); return o; }); }

eq(O.key('Neurons'), 'neuron', 'plural folded');
eq(O.key('single-cell_RNA'), 'single cell rna', 'separators');
eq(O.key('Analysis'), 'analysis', 'words ending in -sis kept');
eq(O.key('Studies'), 'study', '-ies');
eq(O.cleanName('deep__learning '), 'deep learning', 'tidied');
eq(O.cleanName('fine'), '', 'nothing to tidy');

var refs = [
  { id: 1, title: 'Microglia in the ageing brain', tags: ['Microglia'] },
  { id: 2, title: 'More microglia', tags: ['microglia', 'to read'] },
  { id: 3, title: 'Glial cells', tags: ['MICROGLIA_'] },
  { id: 4, title: 'Tau spreading', tags: ['tau', 'tauopathy'] },
  { id: 5, title: 'Tau again', tags: ['tau', 'tauopathy'] },
  { id: 6, title: 'Synaptic loss', tags: ['deep__learning'] },
  { id: 7, title: 'Tau propagation through synapses', abstract: 'We show tau moves between neurons.', tags: [] },
  { id: 8, title: 'A study of microglial activation', abstract: 'Microglia respond to injury.', tags: [] },
  { id: 9, title: 'Sleep and memory A', keywords: ['Sleep', 'Memory'], tags: [] },
  { id: 10, title: 'Sleep B', keywords: ['sleep'], tags: [] },
  { id: 11, title: 'C', keywords: ['SLEEP', 'hippocampus'], tags: [] },
  { id: 12, title: 'Nothing in common', tags: [] }
];
var p = strip(O.propose(refs));
eq(p[0], { kind: 'merge', from: ['Microglia', 'MICROGLIA_'], into: 'Microglia', papers: 3, why: 'The same topic spelled 2 ways' }, 'spellings merged into the most used (case alone is already one shelf)');
eq(p[1], { kind: 'merge', from: ['tau', 'tauopathy'], into: 'tau', papers: 2, why: 'These shelves hold nearly the same papers' }, 'overlapping shelves');
eq(p[2], { kind: 'rename', from: 'deep__learning', to: 'deep learning', papers: 1, why: 'A tidier name' }, 'untidy name');
eq(p.filter(function (s) { return s.kind === 'shelve'; }).map(function (s) { return [s.shelf, s.ids, s.fresh]; }),
  [['tau', [7], false], ['Microglia', [8], false], ['sleep', [9, 10, 11], true]], 'untagged papers shelved; a keyword three share becomes a new shelf; status tags never used');

// applying
eq(O.apply({ id: 2, tags: ['microglia', 'to read'] }, { kind: 'merge', from: ['Microglia', 'microglia'], into: 'Microglia' }), ['to read', 'Microglia'], 'merge');
eq(O.apply({ id: 1, tags: ['Microglia'] }, { kind: 'merge', from: ['Microglia', 'microglia'], into: 'Microglia' }), null, 'already right');
eq(O.apply({ id: 6, tags: ['deep__learning', 'x'] }, { kind: 'rename', from: 'deep__learning', to: 'deep learning' }), ['x', 'deep learning'], 'rename');
eq(O.apply({ id: 9, tags: [] }, { kind: 'shelve', shelf: 'sleep', ids: [9] }), ['sleep'], 'shelve');
eq(O.apply({ id: 1, tags: [] }, { kind: 'shelve', shelf: 'sleep', ids: [9] }), null, 'not this paper');
eq(O.move(['a', 'b'], 'a', 'c'), ['b', 'c'], 'move between shelves');
eq(O.move([], null, 'c'), ['c'], 'move an untagged paper');
eq(O.move(['a', 'c'], 'a', 'C'), ['c'], 'already on the target');

// AI
var pr = O.prompt(refs);
eq(pr.papers, [7, 8, 9, 10, 11, 12], 'untagged papers numbered');
eq(pr.text.indexOf('Microglia (2)') > 0 && pr.text.indexOf('6. Nothing in common') > 0, true, 'prompt lists shelves and papers');
eq(O.prompt(refs, 900).text.length <= 900, true, 'fits the budget');
var ai = O.parse('```json\n{"merge":[{"from":["tau","Tauopathy","nope"],"into":"tau"}],"rename":[{"from":"deep__learning","to":"synapses"}],"shelve":[{"paper":6,"shelf":"Misc"},{"paper":1,"shelf":"TAU"},{"paper":99,"shelf":"x"}]}\n```', pr);
eq(strip(ai).map(function (s) { return [s.kind, s.from || s.shelf, s.into || s.to || s.ids, !!s.fresh]; }),
  [['merge', ['tau', 'tauopathy'], 'tau', false], ['rename', 'deep__learning', 'synapses', false], ['shelve', 'Misc', [12], true], ['shelve', 'tau', [7], false]], 'AI answer checked against the library');
eq(O.parse('no json here', pr), null, 'not an answer');
var kept = O.fresh(O.propose(refs), ai);
eq(kept.map(function (s) { return s.kind + ':' + (s.shelf || s.from); }), ['shelve:Misc'], 'AI proposals the phone already made are dropped');

console.log('organise: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

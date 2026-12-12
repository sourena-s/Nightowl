/* Node tests for tidying shelves (organise.js). Run: node web-tests/organise.test.js */
'use strict';
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'organise.js'].forEach(function (f) { require(path.join(JS, f)); });
var O = global.TESS.organise;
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
eq(p[1], { kind: 'merge', from: ['tau', 'tauopathy'], into: 'tau', papers: 2, why: 'These keywords are on nearly the same papers' }, 'overlapping shelves');
eq(p[2], { kind: 'rename', from: 'deep__learning', to: 'deep learning', papers: 1, why: 'A tidier name' }, 'untidy name');
eq(p.filter(function (s) { return s.kind === 'shelve'; }).map(function (s) { return [s.shelf, s.ids, s.fresh]; }),
  [['tau', [7], false], ['Microglia', [8], false], ['Sleep', [9, 10, 11], true]], 'untagged papers shelved; a keyword three share becomes a new shelf; status tags never used');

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
eq(/K\d+ Microglia \(2\)/.test(pr.text) && /P\d+ Nothing in common/.test(pr.text), true, 'prompt lists numbered keywords (with counts) and papers');
eq(O.prompt(refs, 2000).text.length <= 2000, true, 'fits the budget (the guidance included)');
var ai = O.parse('```json\n{"merge":[{"from":["tau","Tauopathy","nope"],"into":"tau"}],"rename":[{"from":"deep__learning","to":"synapses"}],"shelve":[{"paper":6,"shelf":"Misc"},{"paper":1,"shelf":"TAU"},{"paper":99,"shelf":"x"}]}\n```', pr);
eq(strip(ai).map(function (s) { return [s.kind, s.from || s.shelf, s.into || s.to || s.ids, !!s.fresh]; }),
  [['merge', ['tau', 'tauopathy'], 'tau', false], ['rename', 'deep__learning', 'synapses', false], ['shelve', 'Misc', [12], true], ['shelve', 'tau', [7], false]], 'AI answer checked against the library');
eq(O.parse('no json here', pr), null, 'not an answer');
var kept = O.fresh(O.propose(refs), ai);
eq(kept.map(function (s) { return s.kind + ':' + (s.shelf || s.from); }), ['shelve:Misc'], 'AI proposals the phone already made are dropped');

// plain lines, as a small model on the phone writes them
var sp = O.prompt(refs, 3500, { only: 'shelves' });
eq(/"op": "merge_keywords"/.test(sp.text) && /\{"actions": \[/.test(sp.text) && !/add_keywords/.test(sp.text) && /hyphens/.test(sp.text) && /British English/.test(sp.text), true, 'asks for JSON actions (only this step\'s), with spelling, punctuation, hyphens and capitals');
var got = O.parse('Sure! Here are my suggestions:\n- **MERGE**: tau | tauopathy -> tau\nRename: deep__learning \u2192 deep learning\nThanks', sp);
eq(strip(got).map(function (x) { return [x.kind, x.from, x.into || x.to]; }), [['merge', ['tau', 'tauopathy'], 'tau'], ['rename', 'deep__learning', 'deep learning']], 'lines with chatter and markdown are read');
eq(O.parse('NONE', sp), [], 'NONE means nothing to do');
eq(strip(O.parse('DELETE: misc\nMERGE: tau | tauopathy -> tau', sp)).map(function (x) { return x.kind; }).indexOf('merge') >= 0, true, 'DELETE lines are read with the others');
var withAbs = O.prompt([{ id: 1, title: 'Owls at night', abstract: 'Barn owls hunt by sound in complete darkness, using asymmetric ears.', tags: [] }, { id: 2, title: 'x', tags: ['birds'] }], 6000, { loose: [{ id: 1, title: 'Owls at night', abstract: 'Barn owls hunt by sound in complete darkness, using asymmetric ears.', tags: [] }] });
eq(withAbs.text.indexOf('Abstract: Barn owls hunt by sound') > 0, true, 'the AI reads the start of each abstract');
eq(O.parse('I cannot help with that.', sp), null, 'prose is not an answer');
var lp = O.prompt(refs, 6000, { loose: refs.filter(function (r) { return !r.tags.length; }) });
eq(strip(O.parse('1: tau\n2. Microglia\nPaper 3 -> "sleep" (new)\n6) none', lp)).map(function (x) { return [x.shelf, x.ids, x.fresh]; }),
  [['tau', [7], false], ['Microglia', [8], false], ['sleep', [9], true]], 'numbered lines shelve papers; existing spellings kept');
// moving shelved papers
var tagged = [{ id: 1, title: 'Microglia in the ageing brain', tags: ['Microglia'] }, { id: 4, title: 'Tau spreading', tags: ['tau', 'tauopathy'] }];
var mp = O.prompt(refs, 6000, { tagged: tagged });
eq(/P1 Microglia in the ageing brain \[K\d+ Microglia\]/.test(mp.text) && /remove_keyword/.test(mp.text), true, 'papers with keywords listed with theirs, numbered; removing one allowed');
var mv = O.parse('1: neuroinflammation\n2: tau', mp);
eq(strip(mv).map(function (x) { return [x.kind, x.shelf, x.ids, x.fresh]; }), [['shelve', 'neuroinflammation', [1], true]], 'a new keyword for a paper with keywords; one it already has is skipped');
eq(O.apply({ id: 1, tags: ['Microglia', 'to read'] }, mv[0]), ['Microglia', 'to read', 'neuroinflammation'], 'added, its keywords kept');
var many = O.parse('1: neuroinflammation; microglia activation; mouse model\n2: tau, PET imaging, cohort study', mp);
eq(strip(many).map(function (x) { return x.shelf + ':' + x.ids.join(','); }), ['neuroinflammation:1', 'microglia activation:1', 'mouse model:1', 'PET imaging:4', 'cohort study:4'], 'several keywords per paper, by semicolons or commas');
eq(/reaches 10 in all/.test(mp.text) && /at least 5/.test(mp.text), true, 'ten keywords per paper, at least five new');
eq(O.apply({ id: 4, tags: ['tau', 'tauopathy'] }, { kind: 'move', shelf: 'x', ids: [4], from: { 4: null } }), ['tau', 'tauopathy', 'x'], 'with several shelves the new one is added');
eq(O.steps(refs, O.propose(refs), 20).map(function (x) { return x.label.split(' ').slice(0, 2).join(' '); }),
  ['Checking 6', 'Reading papers', 'Checking papers'], 'steps: shelf names, untagged papers, shelved papers');

// the Personal library's ten keywords: greedy maximum coverage, the fewest papers left with none of them
function ix(list) { return list.map(function (ks, i) { var k = {}; ks.forEach(function (x) { k[x] = 1; }); return { id: i + 1, keys: k }; }); }
var cov = O.cover(ix([['tau', 'pet'], ['tau'], ['tau', 'sleep'], ['sleep'], ['sleep', 'mri'], ['mri'], ['epilepsy']]), {}, {}, 10);
eq(cov.map(function (c) { return c.key + ':' + c.gain; }), ['tau:3', 'sleep:2', 'mri:1', 'epilepsy:1'], 'the keyword covering most first, then what is left');
eq(O.cover(ix([['a', 'b'], ['a'], ['a', 'c']]), {}, { c: 1 }, 10).map(function (c) { return c.key; }), ['b', 'a'], 'a keyword on every paper comes last, for the papers nothing else covers; chosen ones are skipped');
eq(O.cover(ix([['a'], ['b'], ['c']]), {}, {}, 2).length, 2, 'at most n');
// Concepts: the AI revises, renames and adds them; unchanged ones are left alone
var cRefs = [{ id: 1, tags: ['aging', 'dementia'] }, { id: 2, tags: ['ageing', 'alzheimer'] }, { id: 3, tags: ['mri'] }];
var cNow = [{ name: 'brain aging', words: ['aging', 'dementia'] }, { name: 'sleep', words: ['sleep'] }];
var cStep = O.steps(cRefs, [], 10, 0, cNow)[0];
eq(cStep.prompt.only, 'concepts', 'a step for the Concepts first');
eq(/brain aging: aging; dementia/.test(cStep.prompt.text), true, 'the Concepts are in the request');
var cOut = strip(O.parse('RENAME CONCEPT: brain aging -> brain ageing\nCONCEPT: brain aging -> aging; ageing; dementia\nCONCEPT: sleep -> sleep\nCONCEPT: @imaging -> mri, magnetic resonance imaging', cStep.prompt));
eq(cOut.map(function (p) { return p.kind + ':' + (p.to || p.name); }), ['concept-rename:brain ageing', 'concept:brain aging', 'concept:imaging'], 'renamed, revised and new; sleep unchanged');
eq(cOut[1].add, ['ageing'], 'what the revision adds');
eq(cOut[2].was, '', 'a new Concept');
eq(O.parse('MERGE: a | b -> a', cStep.prompt), [], 'keyword merges are not read in the Concept step');
// the guidance: the default goes into every request; a revised one replaces it; full text: one step per paper with a PDF
var gDef = O.prompt(refs, 6000, { only: 'shelves' }).text, gMine = O.prompt(refs, 6000, { only: 'shelves', guide: 'Use American spelling.' }).text;
eq(gDef.indexOf(O.DEFAULT_GUIDE) > 0 && /Microglia/.test(gDef), true, 'the default guidance, capitals included, is sent');
eq(gMine.indexOf('Use American spelling.') > 0 && gMine.indexOf(O.DEFAULT_GUIDE) < 0, true, 'a revised guidance replaces it');
var ftRefs = [{ id: 1, title: 'Owls at night', tags: ['owls'], pdf: 'a.pdf' }, { id: 2, title: 'No PDF', tags: [] }];
var ft = O.steps(ftRefs, [], 10, 0, null, { fullText: true }).filter(function (x) { return x.pdf; });
eq(ft.length, 1, 'one full-text step per paper with a PDF');
eq(/it has: owls/.test(ft[0].prompt.text) && /10 new keywords/.test(ft[0].prompt.text), true, 'asks for 10 new keywords beside the ones it has');
var ftAns = O.parse('1: owls; nocturnal hunting; barn owl', ft[0].prompt);
eq(ftAns.map(function (x) { return x.shelf || x.tag || x.into; }).indexOf('owls') < 0 && ftAns.length === 2, true, 'keywords it already has are not proposed again');

// ---- answers as JSON actions, keywords and papers by number
var sp2 = O.prompt(refs, 24000, { only: 'shelves' });
var kMicro = Object.keys(sp2.keywords).filter(function (k) { return sp2.keywords[k] === 'Microglia'; })[0];
var kTau = Object.keys(sp2.keywords).filter(function (k) { return /^tau$/i.test(sp2.keywords[k]); })[0];
var act = strip(O.parse('{"actions": [{"op": "merge_keywords", "from": ["' + kTau + '", "Tauopathy"], "into": "Tau"}, {"op": "rename_keyword", "keyword": "' + kMicro + '", "to": "Microglial cells"}, {"op": "add_keywords", "paper": "P1", "keywords": ["x"]}]}', sp2));
eq(act.map(function (x) { return x.kind; }).join(','), 'merge,rename', 'JSON actions read, K numbers turned into names; an action this step does not allow is dropped');
eq(act[1].from, 'Microglia', 'the K number names the keyword');
var mp2 = O.prompt(refs, 14000, { tagged: tagged });
var un = strip(O.parse('```json\n{"actions": [{"op": "remove_keyword", "paper": "P1", "keyword": "Microglia"}, {"op": "add_keywords", "paper": "P1", "keywords": ["Neuroinflammation"]}]}\n```', mp2));
eq(un.map(function (x) { return x.kind; }).sort().join(','), 'shelve,untag', 'papers with keywords: a keyword added and one taken off');
var unOne = un.filter(function (x) { return x.kind === 'untag'; })[0];
eq(O.apply({ id: unOne.ids[0], tags: ['Microglia', 'Ageing'] }, unOne), ['Ageing'], 'taken off: the paper keeps its other keywords');
var cNow2 = [{ name: 'Brain ageing', words: ['ageing', 'dementia'] }, { name: 'Ageing brain', words: ['ageing', 'atrophy'] }, { name: 'Misc', words: ['x'] }];
var cp = O.prompt(cRefs, 16000, { only: 'concepts', concepts: cNow2 });
var cAct = strip(O.parse('{"actions": [{"op": "merge_concepts", "from": ["C1", "C2"], "into": "Brain ageing"}, {"op": "delete_concept", "concept": "C3"}, {"op": "move_keyword", "keyword": "dementia", "from_concept": "C1", "to_concept": "Dementia"}]}', cp));
eq(cAct.map(function (x) { return x.kind; }).join(','), 'concept-merge,concept-delete', 'Concepts merged and deleted (a move out of a merged Concept is left out)');
eq(cAct[0].words, ['ageing', 'dementia', 'atrophy'], 'a merged Concept keeps all the keywords');
var mv2 = strip(O.parse('{"actions": [{"op": "move_keyword", "keyword": "atrophy", "from_concept": "C2", "to_concept": "C1"}]}', cp));
eq(mv2.map(function (x) { return [x.kind, x.word, x.from, x.to]; }), [['concept-move', 'atrophy', 'Ageing brain', 'Brain ageing']], 'a keyword moved between Concepts');
// ---- the keywords file: + keywords (aliases in parentheses), @ Concepts {main keywords}, # notes ignored
var txt = O.vocabText(['Alzheimer\u2019s disease', 'Tau', 'Sleep, rest'], [{ name: 'Alzheimer\u2019s disease', aliases: ['AD', 'Alzheimer'] }], [{ name: 'Dementia', words: ['Alzheimer\u2019s disease', 'Lewy bodies'] }]);
var tl = txt.split('\n');
eq(tl[0].charAt(0) === '#' && /If you are an AI updating this file/.test(tl[0]), true, 'one note line first, with how to read it and what an update must keep');
eq(tl.slice(2, 5), ['+Alzheimer\u2019s disease (AD, Alzheimer)', '+Tau', '+Sleep rest'], 'keywords, aliases in parentheses (no commas in names)');
eq(tl[6], '@Dementia {Alzheimer\u2019s disease, Lewy bodies}', 'a Concept and its keywords in curly brackets');
eq(O.isVocab(txt), true, 'read as a keywords file');
eq(O.isVocab('+Tau\n@Dementia {Tau}'), true, 'without the note line too (notes are only notes)');
eq(O.isVocab('@article{smith2020,\n  title = {Tau},\n}'), false, 'BibTeX is not one');
eq(O.isVocab('@article{smith2020, title={Tau}}'), false, 'nor BibTeX on one line');
var back = O.parseVocab('# a note\n+ Alzheimer\u2019s disease ( AD ,Alzheimer )\n#another\n+Tau\n+Glia (\n@ Dementia {Alzheimer\u2019s disease,Tau\nnonsense line\n+Tau (T)');
eq(back.keywords, [{ name: 'Alzheimer\u2019s disease', aliases: ['AD', 'Alzheimer'] }, { name: 'Tau', aliases: [] }, { name: 'Glia', aliases: [] }], 'read back, forgiving of spaces and a missing bracket; a keyword twice: the first');
eq(back.concepts, [{ name: 'Dementia', words: ['Alzheimer\u2019s disease', 'Tau'] }], 'a Concept read back');
eq(back.skipped, ['nonsense line'], 'a line not understood is set aside');
var withP = O.vocabText(['Tau'], [], [], [{ id: 7, doi: '10.1/a', title: 'Tau \u00f7 spread', abstract: 'Line one\nline {two}', tags: ['Tau'] }, { id: 8, pmid: '123', title: 'No DOI', abstract: '', tags: [] }]);
eq(withP.split('\n').filter(function (l) { return l.charAt(0) === '!'; }), ['!10.1/a \u00f7 Tau spread \u00f7 Line one line two \u00f7 {Tau}', '!pmid:123 \u00f7 No DOI \u00f7  \u00f7 {}'], 'papers as ! lines: identifier, title, abstract, keywords');
eq(/A line starting with ! is a paper/.test(withP.split('\n')[0]), true, 'the note line says how to read them and what to give back');
var pb = O.parseVocab('+Tau\n!10.1/a \u00f7 Tau spread \u00f7 text \u00f7 {Tau, @Dementia}\n!pmid:123 \u00f7 {Glia}\n!10.1/b \u00f7 no keywords given');
eq(pb.papers, [{ id: '10.1/a', words: ['Tau', '@Dementia'] }, { id: 'pmid:123', words: ['Glia'] }, { id: '10.1/b', words: null }], 'papers read back: identifier and keywords (Concepts with @); none given: left alone');
eq(O.isVocab('!10.1/a \u00f7 {Tau}'), false, 'paper lines alone are not enough');
console.log('organise: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

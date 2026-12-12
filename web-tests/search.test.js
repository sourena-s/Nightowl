/* The library search: no cap on what it finds, -year keeps papers without a year, author: with dots, no fallback that
   drops filters; the cover keeps papers of a keyword every paper has. Run: node web-tests/search.test.js */
'use strict';
global.window = global;
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'model.js', 'logic.js', 'parsers.js', 'exporters.js', 'store.js', 'organise.js', 'lookup.js', 'online.js'].forEach(function (f) { require(path.join(JS, f)); });
var TESS = global.TESS, S = TESS.store, O = TESS.online, G = TESS.organise;
var createMockBridge = require('./mock-bridge.js').createMockBridge;
var initSqlJs = require('sql.js');
var passed = 0, failed = 0;
function eq(a, e, label) { var x = JSON.stringify(a), y = JSON.stringify(e); if (x === y) { passed++; return; } failed++; console.log('FAIL  ' + label + '\n   expected ' + y + '\n   actual   ' + x); }

initSqlJs().then(function (SQL) {
  S.init(createMockBridge(SQL));
  var stmts = [];
  S.importRefs(Array.from({ length: 2100 }, function (_, i) { return { type: 'article', title: 'Brain study ' + i, authors: ['Doe, J'], year: 2015 }; }));
  eq(S.tagIndex({ q: 'brain' }).list.length, 2100, 'a search finding 2100 papers shows them all');
  var y = S.insert({ type: 'article', title: 'Glia in the Brain', authors: ['Smith, J. K.'], year: 2019, abstract: 'deep learning of microglia' });
  var n = S.insert({ type: 'article', title: 'Undated note', authors: ['Roe, A'] });
  eq(S.list({ q: '-year:2015' }).rows.map(function (r) { return r.title; }).sort(), ['Glia in the Brain', 'Undated note'], '-year:2015 keeps the paper without a year');
  eq(S.list({ q: 'author:"smith j."' }).total, 1, 'author: with a dot finds the author');
  eq(S.find('learning -glia').total, 0, 'a minus filter holds (no fallback to the abstracts)');
  eq(S.find('deep learning year:2010').total, 0, 'a year filter holds');
  eq(S.find('microglia').total, 1, 'the abstract is searched');
  eq(S.findIds('glia')[0], y, 'title hits first');
  eq(G.cover([{ id: 1, keys: { common: 1 } }, { id: 2, keys: { common: 1, rare: 1 } }, { id: 3, keys: { common: 1 } }], {}, {}, 10).map(function (c) { return c.key; }),
    ['rare', 'common'], 'a keyword on every paper still gets its box, after the others');
  // the same author, written differently
  var t = function (a, b) { return O.sameAuthor(O.authorKey(a), b); };
  eq([t('Wang, Li-Na', 'Lei Wang'), t('Wang, Li-Na', 'Li-Na Wang'), t('Garc\u00eda-L\u00f3pez, M.', 'Mar\u00eda Garc\u00eda L\u00f3pez'), t('de Vries, H.', 'H. De Vries'),
    t('M\u00fcller, K.', 'Klaus Mueller'), t("O'Brien, P.", 'Patrick OBrien'), t('Smith, Jon', 'Jonathan Smith'), t('Smith, J', 'Anna Smith')],
    [false, true, true, true, true, true, true, false], 'authors: full first names, double family names, particles, umlauts, apostrophes');
  // two people with the same name: two follows
  var a1 = S.addFollow({ kind: 'author', label: 'Li Wang', oa: 'filter=author.id:A1', keywords: [] });
  eq(S.findFollow('author', 'Li Wang', 'filter=author.id:A2'), null, 'a namesake is not the author you read');
  eq(S.findFollow('author', 'Li Wang', 'filter=author.id:A1;senior'), a1, 'the same author, found by id');
  var a2 = S.addFollow({ kind: 'author', label: 'Li Wang', oa: 'filter=author.id:A2', keywords: [] });
  eq(a2 !== a1 && S.follows().length === 2, true, 'reading the namesake adds a second follow');
  console.log('search: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
});

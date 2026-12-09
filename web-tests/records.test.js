/* Full records (js/records.js): merging papers by DOI, preprints, JATS abstracts and ORCIDs by author name. */
'use strict';
global.window = global;
['util', 'model', 'lookup', 'records'].forEach(function (m) { require('../app/src/main/assets/www/js/' + m + '.js'); });
const R = global.TESS.records;

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}

const list = R.mergeByDoi([
  { title: 'Owls at night', doi: '10.1234/ABC', authors: ['Noctua, Athene'], abstract: '', _pdf: [] },
  { title: 'Owls at night', doi: 'https://doi.org/10.1234/abc', authors: [], abstract: 'They fly.', _pdf: ['x.pdf'] },
  { title: 'Another', doi: '', pmid: '12', _pdf: [] },
  { title: 'Another, again', doi: '', pmid: '12', _pdf: [] }
]);
eq(list.length, 2, 'the same DOI (any case, as a link) and the same PubMed ID once');
eq([list[0].abstract, list[0]._pdf, list[0].authors], ['They fly.', ['x.pdf'], ['Noctua, Athene']], 'gaps filled from the other, nothing overwritten');
eq(R.isPreprint({ doi: '10.1101/2020.03.22.002386' }), true, 'bioRxiv by its DOI');
eq(R.isPreprint({ journal: 'medRxiv' }), true, 'medRxiv by its name');
eq(R.isPreprint({ doi: '10.1038/s41586-020-2286-9', journal: 'Nature' }), false, 'a journal paper');
eq(R.versionKey({ title: 'A SARS-CoV-2 protein interaction map reveals targets', authors: ['Gordon, David E.'] }),
  R.versionKey({ title: 'A SARS-CoV-2 protein-interaction map reveals targets.', authors: ['David E Gordon'] }), 'preprint and journal version: one key');
eq(R.jatsText('<jats:title>Abstract</jats:title><jats:p>First &amp; <jats:italic>only</jats:italic>.</jats:p><jats:p>Second.</jats:p>'), 'First & only.\n\nSecond.', 'JATS abstract as paragraphs');
const rec = { orcids: [{ name: 'David Ezra Gordon', orcid: '0000-0001-7954-0306' }, { name: 'Gwen Jang', orcid: '0000-0001-7806-9874' }] };
eq([R.orcidOf(rec, 'Gordon, David E.'), R.orcidOf(rec, 'Gordon, Zoe'), R.orcidOf(rec, 'Jang, G.')], ['0000-0001-7954-0306', '', '0000-0001-7806-9874'], 'ORCIDs by surname and initial');
console.log('records: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

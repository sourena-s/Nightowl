/* Node tests for the importers / exporters. Run: node web-tests/parsers.test.js */
'use strict';
var fs = require('fs');
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'model.js', 'parsers.js', 'exporters.js'].forEach(function (f) { require(path.join(JS, f)); });
var TESS = global.TESS, U = TESS.util, M = TESS.model, P = TESS.parsers, X = TESS.exporters;

var passed = 0, failed = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + e + '\n   actual   ' + a);
}
function ok(cond, label) { eq(!!cond, true, label); }
function fx(name) { return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'); }

// ------------------------------------------------------------------ util
eq(U.fold('  Schr\u00f6dinger\u2019s  RNA\u2010seq \u00c5ngstr\u00f6m Stra\u00dfe '), "schrodinger's rna-seq angstrom strasse", 'fold');
eq(U.titleKey('Deep learning.'), U.titleKey('Deep  Learning'), 'titleKey ignores case/punctuation');
eq(U.cleanDoi('https://doi.org/10.1038/nature14539.'), '10.1038/nature14539', 'cleanDoi url');
eq(U.cleanDoi('doi:10.1002/(SICI)1097-4571(199205)43:4<284::AID-ASI3>3.0.CO;2-0'), '10.1002/(SICI)1097-4571(199205)43:4', 'cleanDoi stops at angle bracket');
eq(U.cleanDoi('(see 10.1016/j.cell.2020.01.001).'), '10.1016/j.cell.2020.01.001', 'cleanDoi trailing paren');
eq(U.cleanDoi('10.1016/S0092-8674(00)81683-9'), '10.1016/S0092-8674(00)81683-9', 'cleanDoi balanced parens kept');
eq(U.cleanDoi('https://www.scopus.com/x?doi=10.1038%2f171737a0&partnerID=40'), '10.1038/171737a0&partnerID=40', 'cleanDoi on a raw query string is greedy (callers pre-trim)');
eq(U.cleanDoi('not a doi'), '', 'cleanDoi none');
eq(U.cleanPages('436-44'), '436-444', 'pages expand');
eq(U.cleanPages('1234\u20131240'), '1234-1240', 'pages en dash');
eq(U.cleanPages('e1234'), 'e1234', 'pages article number');
eq(U.cleanPages('99--105'), '99-105', 'pages bibtex dash');
eq(U.cleanDate('2015 May 28'), '2015-05-28', 'date pubmed');
eq(U.cleanDate('2021/08//'), '2021-08', 'date ris');
eq(U.cleanDate('2015///'), '2015', 'date ris year only');
eq(U.cleanDate('May 28, 2015'), '2015-05-28', 'date us');
eq(U.cleanDate('28 May 2015'), '2015-05-28', 'date eu');
eq(U.cleanDate('2015 Spring'), '2015', 'date season');
eq(U.cleanDate('2020-03'), '2020-03', 'date iso month');
eq(U.extractYear('c2015.'), 2015, 'year');
eq(U.extractYear('120152'), null, 'year not inside longer number');
eq(U.stripTags('<jats:title>Abstract</jats:title><jats:p>Text with <i>x</i> &amp; y, p < 0.05 and n > 3.</jats:p>'), 'Text with x & y, p < 0.05 and n > 3.\n', 'stripTags');

// ------------------------------------------------------------------ names
eq(M.normalizeName('LeCun, Yann'), 'LeCun, Yann', 'name plain');
eq(M.normalizeName('LeCun Y'), 'LeCun, Y', 'name vancouver');
eq(M.normalizeName('van der Berg AM'), 'van der Berg, AM', 'name vancouver particle');
eq(M.normalizeName("O'Neil PJ 3rd"), "O'Neil, PJ 3rd", 'name vancouver suffix');
eq(M.normalizeName('World Health Organization'), 'World Health Organization', 'name corporate');
eq(M.normalizeName('Yann LeCun'), 'Yann LeCun', 'plain name kept outside BibTeX');
eq(M.normalizeName('Yann LeCun', true), 'LeCun, Yann', 'bibtex First Last');
eq(M.normalizeName('Ludwig van Beethoven', true), 'van Beethoven, Ludwig', 'bibtex von');
eq(M.normalizeName('King, Jr, Martin Luther', true), 'King, Martin Luther Jr', 'bibtex jr');
eq(M.shortName('LeCun, Yann'), 'LeCun Y', 'short');
eq(M.shortName('Smith, John A.'), 'Smith JA', 'short initials');
eq(M.shortName('Dupont, Jean-Pierre'), 'Dupont JP', 'short hyphen');
eq(M.shortName('Watson, J.D.'), 'Watson JD', 'short dotted');
eq(M.shortName("O'Neil, Patrick J 3rd"), "O'Neil PJ", 'short suffix');
eq(M.shortName('World Health Organization'), 'World Health Organization', 'short corporate');
eq(['nature', 'Nature communications', 'The New England journal of medicine', 'eLife', 'npj Genomic medicine', 'PloS one', 'Proceedings of the National Academy of Sciences of the United States of America', 'bioRxiv : the preprint server for biology'].map(M.journalCase),
  ['Nature', 'Nature Communications', 'The New England Journal of Medicine', 'eLife', 'npj Genomic Medicine', 'PloS One', 'Proceedings of the National Academy of Sciences of the United States of America', 'bioRxiv : the preprint server for biology'], 'journal capitals');
eq(M.authorsLine(['A, B', 'C, D', 'E, F', 'G, H']), 'A B, C D, E F, et al.', 'authorsLine');

// ------------------------------------------------------------------ Google Scholar exports
var r, res;
res = P.parseAny(fx('scholar.bib'), 'scholar.bib');
eq(res.format, 'bibtex', 'scholar.bib format');
eq(res.refs.length, 5, 'scholar.bib count');
r = res.refs[0];
eq([r.type, r.title, r.journal, r.year, r.volume, r.issue, r.pages], ['article', 'Deep learning', 'Nature', 2015, '521', '7553', '436-444'], 'scholar.bib lecun');
eq(r.authors, ['LeCun, Yann', 'Bengio, Yoshua', 'Hinton, Geoffrey'], 'scholar.bib authors');
eq(r.citekey, 'lecun2015deep', 'scholar.bib key');
r = res.refs[1];
eq([r.type, r.journal, r.url, r.year], ['preprint', 'arXiv preprint arXiv:1412.6980', 'https://arxiv.org/abs/1412.6980', 2014], 'scholar.bib arxiv');
eq(r.authors, ['Kingma, Diederik P', 'Ba, Jimmy'], 'scholar.bib arxiv authors');
r = res.refs[2];
eq([r.type, r.journal, r.pages], ['conference', 'Proceedings of the IEEE conference on computer vision and pattern recognition', '770-778'], 'scholar.bib inproceedings');
r = res.refs[3];
eq([r.type, r.publisher, r.journal], ['book', 'MIT press', ''], 'scholar.bib book');
r = res.refs[4];
eq([r.title, r.authors[0]], ['Die gegenw\u00e4rtige Situation in der Quantenmechanik', 'Schr\u00f6dinger, Erwin'], 'scholar.bib accents');

res = P.parseAny(fx('scholar.ris'), 'scholar.ris');
eq(res.format, 'ris', 'scholar.ris format');
eq(res.refs.length, 1, 'scholar.ris count');
r = res.refs[0];
eq([r.type, r.title, r.journal, r.year, r.volume, r.issue, r.pages, r.issn, r.publisher], ['article', 'Deep learning', 'Nature', 2015, '521', '7553', '436-444', '1476-4687', 'Nature Publishing Group UK London'], 'scholar.ris fields');
eq(r.authors, ['LeCun, Yann', 'Bengio, Yoshua', 'Hinton, Geoffrey'], 'scholar.ris authors');

res = P.parseAny(fx('scholar.enw'), 'scholar.enw');
eq(res.format, 'endnote', 'scholar.enw format');
eq(res.refs.length, 1, 'scholar.enw count');
r = res.refs[0];
eq([r.type, r.title, r.journal, r.year, r.volume, r.issue, r.pages, r.issn], ['article', 'Deep learning', 'Nature', 2015, '521', '7553', '436-444', '1476-4687'], 'scholar.enw fields');
eq(r.authors, ['LeCun, Yann', 'Bengio, Yoshua', 'Hinton, Geoffrey'], 'scholar.enw authors');

// ------------------------------------------------------------------ PubMed
res = P.parseAny(fx('pubmed.nbib'), 'pubmed-26017442.nbib');
eq(res.format, 'medline', 'nbib format');
eq(res.refs.length, 2, 'nbib count');
r = res.refs[0];
eq([r.type, r.title, r.journal, r.journalAbbr, r.year, r.date, r.volume, r.issue, r.pages, r.doi, r.pmid, r.issn, r.language],
  ['article', 'Deep learning', 'Nature', '', 2015, '2015-05-28', '521', '7553', '436-444', '10.1038/nature14539', '26017442', '1476-4687', 'eng'], 'nbib lecun');
eq(r.authors, ['LeCun, Yann', 'Bengio, Yoshua', 'Hinton, Geoffrey'], 'nbib authors (full names preferred)');
eq(r.keywords, ['Algorithms', 'Artificial Intelligence', 'Computers', 'Language', 'Neural Networks, Computer'], 'nbib mesh');
ok(/^PLACEHOLDER ABSTRACT: this text .* joined back into one paragraph by the importer\.$/.test(r.abstract), 'nbib abstract joined');
r = res.refs[1];
eq(r.title, 'Does a made-up test record with a very long title that wraps onto a second line still import as one title?', 'nbib wrapped title');
eq([r.journal, r.journalAbbr, r.pages, r.doi, r.pmid, r.pmcid, r.year], ['Nature Communications', 'Nat Commun', 'e1234', '10.1234/example.2025.001', '39999999', 'PMC9999999', 2025], 'nbib second');
eq(r.authors, ['van der Berg, Anna-Maria', "O'Neil, Patrick J 3rd", 'M\u00fcller, J\u00fcrgen', 'Example Imaging Consortium'], 'nbib authors second');
eq(r.keywords, ['test keyword one', 'Test Keyword Two'], 'nbib author keywords');
ok(r.abstract.indexOf('p < 0.05 and n > 3') > 0, 'nbib abstract keeps comparisons');

// ------------------------------------------------------------------ RIS from reference managers / Scopus
res = P.parseAny(fx('mixed.ris'), 'export.ris');
eq(res.format, 'ris', 'mixed.ris format');
eq(res.refs.length, 5, 'mixed.ris count');
r = res.refs[0];
eq([r.title, r.journal, r.journalAbbr, r.year, r.date, r.doi, r.pages, r.url, r.language], ['Highly accurate protein structure prediction with AlphaFold', 'Nature', '', 2021, '2021-08', '10.1038/s41586-021-03819-2', '583-589', 'https://www.nature.com/articles/s41586-021-03819-2', 'en'], 'ris zotero');
eq(r.abstract, 'Placeholder abstract for testing. It continues on a wrapped line that has no tag of its own.', 'ris continuation');
eq(r.keywords, ['Machine learning', 'Protein structure predictions', 'Structural biology'], 'ris keywords');
r = res.refs[1];
eq([r.authors, r.year, r.pages, r.notes], [['Watson, J.D.', 'Crick, F.H.C.'], 1953, '737-738', 'My own note about this paper'], 'ris scopus');
eq(r.doi, '', 'ris scopus: no DOI field, URL-encoded DOI in query is not guessed');
r = res.refs[2];
eq([r.type, r.journal, r.editors, r.isbn, r.place, r.publisher, r.pages], ['chapter', 'Handbook of Imaginary Methods', ['Editor, Bob', 'Editor, Carol'], '978-3-16-148410-0', 'Amsterdam', 'Test Press', '101-120'], 'ris chapter');
r = res.refs[3];
eq([r.type, r.publisher, r.url], ['thesis', 'University of Examples', 'https://example.org/thesis.pdf'], 'ris thesis');
r = res.refs[4];
eq([r.pmid, r.pmcid, r.doi, r.pages, r.year, r.date, r.journal], ['29999999', 'PMC5555555', '10.5555/jtm.2018.0001', '12-19', 2018, '2018-03-15', 'J Test Med'], 'ris pubmed-ish');

// ------------------------------------------------------------------ awkward BibTeX
res = P.parseAny(fx('tricky.bib'), 'library.bib');
eq(res.format, 'bibtex', 'tricky.bib format');
eq(res.refs.map(function (x) { return x.citekey; }), ['Smith2020', 'Mueller1999', 'arxiv2101', 'doe2018', 'chapter1', 'after_broken'], 'tricky.bib entries incl. recovery after an unclosed entry');
r = res.refs[0];
eq(r.authors, ['Smith, John A.', 'de la Cruz, Maria', 'van Beethoven, Ludwig', 'World Health Organization'], 'tricky authors');
eq(r.title, 'The DNA of Escherichia coli: \u03b1-helices, CO2 & 50% more', 'tricky title latex');
eq([r.journal, r.year, r.date, r.pages, r.doi, r.url], ['Nature Communications', 2020, '2020-06', '1234', '10.1038/s41467-020-00001-x', 'https://example.org/~smith/paper_v2.pdf'], 'tricky macros');
eq(r.keywords, ['genomics', 'bacteria', 'test'], 'tricky keywords');
eq(r.notes, 'A note with a nested brace group inside', 'tricky nested braces');
r = res.refs[1];
eq(r.authors, ['M\u00fcller, J\u00fcrgen', 'Garc\u00eda-L\u00f3pez, Jos\u00e9', '\u00d8stergaard, S\u00f8ren', '\u010capek, Karel', 'Erd\u0151s, P\u00e1l'], 'tricky accents');
eq(r.title, 'Na\u00efve approaches \u2014 a r\u00e9sum\u00e9 of the Stra\u00dfe problem', 'tricky title accents');
eq([r.journal, r.pages, r.issue], ['Proceedings of the National Academy of Sciences', '100-110', '7'], 'tricky paren entry + macro');
r = res.refs[2];
eq([r.type, r.url, r.journal, r.authors], ['preprint', 'https://arxiv.org/abs/2101.00001', 'arXiv', ['Zhang, Wei', 'Li, Na']], 'tricky arxiv eprint');
r = res.refs[3];
eq([r.type, r.publisher, r.place], ['thesis', 'University of Examples', 'Utrecht'], 'tricky thesis');
r = res.refs[4];
eq([r.type, r.journal, r.editors], ['chapter', 'A Book of Chapters', ['Editor, Bob', 'Editor, Carol']], 'tricky chapter');
eq(res.refs[5].title, 'The entry after a broken one is still read', 'tricky recovery');

// ------------------------------------------------------------------ CSL-JSON and Crossref
res = P.parseAny(fx('csl.json'), 'export.json');
eq(res.format, 'csljson', 'csl format');
eq(res.refs.length, 2, 'csl count');
r = res.refs[0];
eq(r.authors, ['Jumper, John', 'Evans, Richard', 'van der Waals, Johannes', 'Example Consortium'], 'csl authors');
eq([r.type, r.year, r.date, r.pages, r.doi, r.pmid, r.citekey, r.url], ['article', 2021, '2021-08-26', '583-589', '10.1038/s41586-021-03819-2', '34265844', 'jumper2021', 'https://www.nature.com/articles/s41586-021-03819-2'], 'csl fields');
eq(r.abstract, 'Placeholder abstract with markup and H2O.', 'csl abstract markup removed');
r = res.refs[1];
eq([r.type, r.title, r.year, r.doi], ['preprint', 'A preprint from the Crossref API', 2023, '10.1101/2023.01.01.522000'], 'csl posted-content');
res = P.parseAny(fx('crossref.json'), '');
eq(res.format, 'csljson', 'crossref format');
r = res.refs[0];
eq([r.type, r.title, r.journal, r.year, r.volume, r.issue, r.pages, r.doi, r.url, r.issn], ['article', 'Deep learning', 'Nature', 2015, '521', '7553', '436-444', '10.1038/nature14539', '', '0028-0836'], 'crossref message');

// ------------------------------------------------------------------ EndNote multi-record
res = P.parseAny(fx('multi.enw'), 'refs.enw');
eq(res.format, 'endnote', 'multi.enw format');
eq(res.refs.length, 4, 'multi.enw count');
r = res.refs[0];
eq([r.type, r.title, r.journal, r.editors, r.isbn, r.place], ['chapter', 'A chapter about testing', 'Handbook of Imaginary Methods', ['Editor, Bob'], '9783161484100', 'Amsterdam'], 'enw chapter');
r = res.refs[1];
eq([r.doi, r.pmid, r.pmcid, r.url, r.abstract, r.year, r.language], ['10.5555/jtr.2022.0042', '31111111', 'PMC7654321', 'https://pubmed.ncbi.nlm.nih.gov/31111111/', 'An abstract that is wrapped over two lines.', 2022, 'eng'], 'enw article');
eq(r.keywords, ['first keyword', 'second keyword', 'third keyword', 'fourth keyword'], 'enw keywords');
r = res.refs[2];
eq([r.type, r.publisher], ['thesis', 'University of Examples'], 'enw thesis');
r = res.refs[3];
eq([r.type, r.journal, r.pages], ['conference', 'Proceedings of the IEEE conference on computer vision and pattern recognition', '770-778'], 'enw conference');

// ------------------------------------------------------------------ detection edge cases
eq(P.detectFormat('Hello, this is just a note about a paper.', ''), '', 'detect nothing');
eq(P.detectFormat('\ufeffTY  - JOUR\nER  - \n', ''), 'ris', 'detect ris with BOM');
eq(P.detectFormat('@article{x,\n title={A}}', ''), 'bibtex', 'detect bibtex');
eq(P.detectFormat('contact me@example.org {now}, ok', ''), '', 'email is not bibtex');
eq(P.detectFormat('%T A title\n%A Someone, A\n%D 2001\n', ''), 'endnote', 'detect enw without %0');
eq(P.parseAny('%T A title\n%A Someone, A\n%D 2001\n\n%T Second\n%A Other, B\n%D 2002\n', '').refs.length, 2, 'enw records without %0');
eq(P.parseAny('TI  - Only tags\nFAU - Someone, A\nDP  - 2001\nJT  - J Test\n', '').format, 'medline', 'medline without PMID');
eq(P.parseAny('', 'x.bib').refs.length, 0, 'empty input');
eq(P.parseAny('{"foo": 1}', 'x.json').refs.length, 0, 'unrelated json');

// ------------------------------------------------------------------ identifiers in shared text
function ids(s) { var o = P.findIdentifiers(s); return [o.dois, o.pmids]; }
eq(ids('https://pubmed.ncbi.nlm.nih.gov/26017442/'), [[], ['26017442']], 'id pubmed url');
eq(ids('https://www.ncbi.nlm.nih.gov/pubmed/26017442?dopt=Abstract'), [[], ['26017442']], 'id old pubmed url');
eq(ids('https://europepmc.org/article/MED/26017442'), [[], ['26017442']], 'id europepmc');
eq(ids('https://doi.org/10.1038/nature14539'), [['10.1038/nature14539'], []], 'id doi url');
eq(ids('https://www.nature.com/articles/s41586-021-03819-2'), [['10.1038/s41586-021-03819-2'], []], 'id nature');
eq(ids('https://www.biorxiv.org/content/10.1101/2023.01.01.522000v2.full'), [['10.1101/2023.01.01.522000'], []], 'id biorxiv');
eq(ids('https://www.biorxiv.org/content/10.1101/2023.01.01.522000v1.full.pdf+html'), [['10.1101/2023.01.01.522000'], []], 'id biorxiv pdf');
eq(ids('https://arxiv.org/abs/1412.6980v9'), [['10.48550/arXiv.1412.6980'], []], 'id arxiv');
eq(ids('https://arxiv.org/pdf/2101.00001'), [['10.48550/arXiv.2101.00001'], []], 'id arxiv pdf');
eq(ids('https://onlinelibrary.wiley.com/doi/full/10.1002/anie.202100001'), [['10.1002/anie.202100001'], []], 'id wiley');
eq(ids('https://onlinelibrary.wiley.com/doi/epdf/10.1002/anie.202100001?saml_referrer'), [['10.1002/anie.202100001'], []], 'id wiley epdf');
eq(ids('https://www.frontiersin.org/articles/10.3389/fnins.2021.123456/full'), [['10.3389/fnins.2021.123456'], []], 'id frontiers');
eq(ids('https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0250001'), [['10.1371/journal.pone.0250001'], []], 'id plos');
eq(ids('https://www.science.org/doi/10.1126/science.abc1234'), [['10.1126/science.abc1234'], []], 'id science');
eq(ids('https://link.springer.com/article/10.1007/s00018-021-03800-5#Sec1'), [['10.1007/s00018-021-03800-5'], []], 'id springer');
eq(ids('https://www.scopus.com/inward/record.uri?eid=2-s2.0-0&doi=10.1038%2f171737a0&partnerID=40'), [['10.1038/171737a0'], []], 'id doi in a query parameter');
eq(ids('LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015 May 28;521(7553):436-44. doi: 10.1038/nature14539. PMID: 26017442.'), [['10.1038/nature14539'], ['26017442']], 'id pasted citation');
eq(ids('26017442'), [[], ['26017442']], 'id bare pmid');
eq(ids('10.1038/nature14539'), [['10.1038/nature14539'], []], 'id bare doi');
eq(ids('Deep learning | Nature https://www.nature.com/articles/nature14539'), [['10.1038/nature14539'], []], 'id title + url');
eq(ids('just some words'), [[], []], 'id none');
eq(ids('https://elifesciences.org/articles/12345'), [['10.7554/eLife.12345'], []], 'id elife');

// ------------------------------------------------------------------ merge, keys, citation
var a = M.normalizeRef({ title: 'Deep learning', authors: ['LeCun, Yann'], year: 2015, journal: 'nature', keywords: ['a'] });
var b = P.parseAny(fx('pubmed.nbib'), '').refs[0];
var merged = M.mergeRefs(a, b);
eq([merged.ref.doi, merged.ref.pmid, merged.ref.journal, merged.ref.authors.length, merged.ref.keywords.length], ['10.1038/nature14539', '26017442', 'Nature', 1, 6], 'merge fills gaps, keeps existing');
ok(merged.changed.indexOf('doi') >= 0 && merged.changed.indexOf('title') < 0, 'merge reports changes');
eq(M.makeCiteKey(b), 'lecun2015deep', 'citekey');
eq(M.formatCitation(b), 'LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521(7553):436-444. doi:10.1038/nature14539 PMID: 26017442', 'citation');
eq(M.pdfDisplayName(b), 'LeCun 2015 - Deep learning.pdf', 'pdf name');
eq(M.sourceLine(b), 'Nature 521(7553):436-444', 'source line');
ok(M.searchText(b).indexOf('lecun yann') >= 0 && M.searchText(b).indexOf('neural networks, computer') >= 0, 'search text');

// ------------------------------------------------------------------ export round trips
var all = P.parseAny(fx('tricky.bib'), '').refs.concat(P.parseAny(fx('mixed.ris'), '').refs, P.parseAny(fx('pubmed.nbib'), '').refs, P.parseAny(fx('multi.enw'), '').refs);
var CMP = ['type', 'title', 'authors', 'editors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'pmid', 'pmcid', 'abstract', 'keywords'];
function pick(x) { var o = {}; CMP.forEach(function (k) { o[k] = x[k]; }); return o; }
var bibBack = P.parseAny(X.libraryToBibtex(all), 'x.bib').refs;
eq(bibBack.length, all.length, 'bibtex round trip count');
var risBack = P.parseAny(X.libraryToRis(all), 'x.ris').refs;
eq(risBack.length, all.length, 'ris round trip count');
all.forEach(function (orig, i) {
  var want = pick(orig), gotB = pick(bibBack[i] || {}), gotR = pick(risBack[i] || {});
  // formats cannot express every type: compare on what they can carry
  if (['web', 'dataset', 'software', 'patent', 'misc', 'report'].indexOf(orig.type) >= 0) { delete want.type; delete gotB.type; delete gotR.type; }
  var wantB = JSON.parse(JSON.stringify(want)), wantR = JSON.parse(JSON.stringify(want));
  if (orig.type === 'book' || orig.type === 'thesis') { wantR.pages = ''; }
  if (orig.type === 'thesis' || orig.type === 'book' || orig.type === 'report') { wantB.journal = ''; gotB.journal = ''; }
  eq(gotB, wantB, 'bibtex round trip #' + i + ' ' + orig.title.slice(0, 30));
  eq(gotR, wantR, 'ris round trip #' + i + ' ' + orig.title.slice(0, 30));
});
var keys = X.libraryToBibtex([b, b, b]).match(/@article\{([^,]+),/g);
eq(keys, ['@article{lecun2015deep,', '@article{lecun2015deepa,', '@article{lecun2015deepb,'], 'unique keys in one export');
ok(X.toBibtex(M.normalizeRef({ title: '50% of A_B & {C}', authors: ['World Health Organization'] })).indexOf('title = {50\\% of A\\_B \\& \\{C\\}}') > 0, 'bibtex escaping');
ok(X.toBibtex(M.normalizeRef({ title: 'T', authors: ['World Health Organization'] })).indexOf('author = {{World Health Organization}}') > 0, 'bibtex corporate author braced');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

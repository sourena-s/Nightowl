/* Tesseract - writers for BibTeX, RIS, EndNote (.enw) and CSL-JSON. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, M = TESS.model;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /** A note's lines, each tidied, empty ones dropped (RIS and EndNote cannot carry an empty line inside a field). */
  function noteLines(s) {
    return String(s || '').split(/\r\n?|\n/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }

  // ---------------------------------------------------------------- BibTeX

  var BIB_TYPE = { article: 'article', preprint: 'article', book: 'book', chapter: 'incollection', conference: 'inproceedings',
    thesis: 'phdthesis', report: 'techreport', web: 'misc', dataset: 'misc', software: 'misc', patent: 'misc', misc: 'misc' };
  var BIB_ESC = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#', '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };

  function bibEscape(s) {
    return String(s).replace(/\s+/g, ' ').replace(/[\\&%$#_{}~^]/g, function (c) { return BIB_ESC[c]; });
  }

  function bibName(name) {
    var p = M.nameParts(name);
    if (p.literal) return name.indexOf(' ') >= 0 ? '{' + bibEscape(name) + '}' : bibEscape(name);
    return bibEscape(name);
  }

  function uniqueKey(base, used) {
    base = base.replace(/[^A-Za-z0-9_:.+\/-]/g, '') || 'ref';
    if (!used) return base;
    var key = base, n = 0;
    while (has(used, key.toLowerCase())) {
      n++;
      key = base + (n <= 26 ? String.fromCharCode(96 + n) : '-' + n);
    }
    used[key.toLowerCase()] = true;
    return key;
  }

  /** One BibTeX entry. Pass the same `used` object for every record of an export to keep keys unique. */
  function toBibtex(r, used) {
    var type = BIB_TYPE[r.type] || 'misc';
    if (r.type === 'preprint' && !r.journal) type = 'misc';
    var key = uniqueKey(r.citekey || M.makeCiteKey(r), used);
    var lines = [];
    function add(name, value, raw) {
      if (value === null || value === undefined || value === '') return;
      lines.push('  ' + name + ' = {' + (raw ? String(value).replace(/[{}]/g, '') : bibEscape(value)) + '}');
    }
    add('title', r.title);
    if (r.authors && r.authors.length) lines.push('  author = {' + r.authors.map(bibName).join(' and ') + '}');
    if (r.editors && r.editors.length) lines.push('  editor = {' + r.editors.map(bibName).join(' and ') + '}');
    if (type === 'incollection' || type === 'inproceedings') add('booktitle', r.journal);
    else if (type === 'article') add('journal', r.journal);
    else if (type === 'misc' && r.journal) add('howpublished', r.journal);
    add('year', r.year || '');
    var mo = /^\d{4}-(\d{2})/.exec(r.date || '');
    if (mo) add('month', String(parseInt(mo[1], 10)));
    add('volume', r.volume);
    add('number', r.issue);
    if (r.pages) add('pages', /^\d+-\d+$/.test(r.pages) ? r.pages.replace('-', '--') : r.pages);
    if (type === 'phdthesis') add('school', r.publisher);
    else if (type === 'techreport') add('institution', r.publisher);
    else add('publisher', r.publisher);
    add('address', r.place);
    add('doi', r.doi, true);
    add('pmid', r.pmid, true);
    add('pmcid', r.pmcid, true);
    add('isbn', r.isbn, true);
    add('issn', r.issn, true);
    add('url', r.url || (!r.doi && r.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/' : ''), true);
    add('language', r.language);
    if (r.keywords && r.keywords.length) add('keywords', r.keywords.join('; '));
    add('abstract', r.abstract);
    // a note keeps its lines: the rest indented, so no line is taken for the start of another format
    var nl = noteLines(r.notes).map(bibEscape);
    if (nl.length) lines.push('  note = {' + nl.join('\n    ') + '}');
    return '@' + type + '{' + key + ',\n' + lines.join(',\n') + '\n}\n';
  }

  function libraryToBibtex(refs) {
    var used = {};
    return refs.map(function (r) { return toBibtex(r, used); }).join('\n');
  }

  // ---------------------------------------------------------------- RIS

  var RIS_TYPE = { article: 'JOUR', preprint: 'JOUR', book: 'BOOK', chapter: 'CHAP', conference: 'CONF', thesis: 'THES', report: 'RPRT',
    web: 'ELEC', dataset: 'DATA', software: 'COMP', patent: 'PAT', misc: 'GEN' };

  function toRis(r) {
    var out = [];
    function add(tag, value) {
      if (value === null || value === undefined || value === '') return;
      out.push(tag + '  - ' + String(value).replace(/\s+/g, ' ').trim());
    }
    add('TY', RIS_TYPE[r.type] || 'GEN');
    add('TI', r.title);
    (r.authors || []).forEach(function (a) { add('AU', a); });
    (r.editors || []).forEach(function (a) { add('A2', a); });
    add('PY', r.year || '');
    var d = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(r.date || '');
    if (d) add('DA', d[1] + '/' + d[2] + '/' + (d[3] || '') + '/');
    if (r.journal) {
      add('T2', r.journal);
      if (r.type === 'article' || r.type === 'preprint') add('JO', r.journal);
    }
    add('J2', r.journalAbbr);
    add('VL', r.volume);
    add('IS', r.issue);
    if (r.pages) {
      var pg = /^([^-]+)-(.+)$/.exec(r.pages);
      if (pg) { add('SP', pg[1]); add('EP', pg[2]); }
      else add('SP', r.pages);
    }
    add('PB', r.publisher);
    add('CY', r.place);
    add('SN', r.isbn || r.issn);
    add('DO', r.doi);
    if (r.pmid) { add('AN', r.pmid); add('DB', 'PubMed'); }
    add('C2', r.pmcid);
    add('UR', r.url || (r.doi ? 'https://doi.org/' + r.doi : (r.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/' : '')));
    add('LA', r.language);
    (r.keywords || []).forEach(function (k) { add('KW', k); });
    add('AB', r.abstract);
    // a note over several lines: the first after N1, the rest on their own lines, indented (not read as a tag)
    var nl = noteLines(r.notes);
    if (nl.length) out.push('N1  - ' + nl[0]), nl.slice(1).forEach(function (l) { out.push('      ' + l); });
    add('ID', r.citekey);
    out.push('ER  - ');
    return out.join('\n') + '\n';
  }

  function libraryToRis(refs) {
    return refs.map(toRis).join('\n');
  }

  // ---------------------------------------------------------------- EndNote (tagged .enw)

  var ENW_TYPE = { article: 'Journal Article', preprint: 'Manuscript', book: 'Book', chapter: 'Book Section', conference: 'Conference Paper',
    thesis: 'Thesis', report: 'Report', web: 'Web Page', dataset: 'Dataset', software: 'Computer Program', patent: 'Patent', misc: 'Generic' };

  function toEndnote(r) {
    var out = [];
    function add(tag, value) {
      if (value === null || value === undefined || value === '') return;
      out.push('%' + tag + ' ' + String(value).replace(/\s+/g, ' ').trim());
    }
    add('0', ENW_TYPE[r.type] || 'Generic');
    add('T', r.title);
    (r.authors || []).forEach(function (a) { add('A', a); });
    (r.editors || []).forEach(function (a) { add('E', a); });
    if (r.type === 'chapter' || r.type === 'conference') add('B', r.journal); else if (r.type !== 'book') add('J', r.journal);
    add('D', r.year || '');
    if (/^\d{4}-\d{2}/.test(r.date || '')) add('8', r.date);
    add('V', r.volume);
    add('N', r.issue);
    add('P', r.pages);
    add('I', r.publisher);
    add('C', r.place);
    add('@', r.isbn || r.issn);
    add('R', r.doi);
    if (r.pmid) add('M', r.pmid);
    add('U', r.url || (r.doi ? 'https://doi.org/' + r.doi : (r.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/' : '')));
    add('G', r.language);
    (r.keywords || []).forEach(function (k) { add('K', k); });
    add('X', r.abstract);
    // a note over several lines: the first after %Z, the rest on their own lines, indented (not read as a tag)
    var nl = noteLines(r.notes);
    if (nl.length) out.push('%Z ' + nl[0]), nl.slice(1).forEach(function (l) { out.push('   ' + l); });
    add('F', r.citekey);
    return out.join('\n') + '\n';
  }

  function libraryToEndnote(refs) {
    return refs.map(toEndnote).join('\n');
  }

  // ---------------------------------------------------------------- CSL-JSON (Zotero, and citation tools)

  var CSL_TYPE = { article: 'article-journal', preprint: 'article', book: 'book', chapter: 'chapter', conference: 'paper-conference',
    thesis: 'thesis', report: 'report', web: 'webpage', dataset: 'dataset', software: 'software', patent: 'patent', misc: 'document' };

  function cslName(name) {
    var p = M.nameParts(name);
    return p.literal ? { literal: name } : { family: p.family, given: p.given };
  }

  function toCsl(r, used) {
    var it = { id: uniqueKey(r.citekey || M.makeCiteKey(r), used), type: CSL_TYPE[r.type] || 'document' };
    function add(k, v) { if (v !== null && v !== undefined && v !== '') it[k] = v; }
    add('title', r.title);
    if (r.authors && r.authors.length) it.author = r.authors.map(cslName);
    if (r.editors && r.editors.length) it.editor = r.editors.map(cslName);
    add('container-title', r.journal);
    add('container-title-short', r.journalAbbr);
    var d = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(r.date || r.year || '');
    if (d) it.issued = { 'date-parts': [[d[1], d[2], d[3]].filter(Boolean).map(Number)] };
    add('volume', r.volume);
    add('issue', r.issue);
    add('page', r.pages);
    add('publisher', r.publisher);
    add('publisher-place', r.place);
    add('DOI', r.doi);
    add('PMID', r.pmid);
    add('PMCID', r.pmcid);
    add('ISBN', r.isbn);
    add('ISSN', r.issn);
    add('URL', r.url);
    add('language', r.language);
    if (r.keywords && r.keywords.length) add('keyword', r.keywords.join(', '));
    add('abstract', r.abstract);
    add('note', r.notes);
    return it;
  }

  function libraryToCsl(refs) {
    var used = {};
    return JSON.stringify(refs.map(function (r) { return toCsl(r, used); }), null, 1);
  }

  TESS.exporters = { toBibtex: toBibtex, toRis: toRis, libraryToBibtex: libraryToBibtex, libraryToRis: libraryToRis,
    toEndnote: toEndnote, libraryToEndnote: libraryToEndnote, toCsl: toCsl, libraryToCsl: libraryToCsl };
})(typeof window !== 'undefined' ? window : global);

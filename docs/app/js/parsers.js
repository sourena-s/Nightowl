/* Tesseract - importers for BibTeX, RIS, EndNote tagged (.enw), PubMed/MEDLINE (.nbib) and CSL-JSON. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, M = TESS.model;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // =====================================================================
  // LaTeX markup -> plain Unicode text (BibTeX values)
  // =====================================================================

  var ACCENTS = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304', '.': '\u0307',
    u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };

  var SYMBOLS = {
    ss: '\u00df', ae: '\u00e6', AE: '\u00c6', oe: '\u0153', OE: '\u0152', o: '\u00f8', O: '\u00d8', aa: '\u00e5', AA: '\u00c5',
    l: '\u0142', L: '\u0141', i: '\u0131', j: '\u0237', dh: '\u00f0', DH: '\u00d0', th: '\u00fe', TH: '\u00de', dj: '\u0111', DJ: '\u0110',
    textendash: '\u2013', textemdash: '\u2014', ldots: '\u2026', dots: '\u2026', textellipsis: '\u2026',
    textquoteright: '\u2019', textquoteleft: '\u2018', textquotedblleft: '\u201c', textquotedblright: '\u201d',
    textregistered: '\u00ae', texttrademark: '\u2122', copyright: '\u00a9', textcopyright: '\u00a9',
    pm: '\u00b1', times: '\u00d7', textdegree: '\u00b0', degree: '\u00b0', textmu: '\u00b5', textbackslash: '\\',
    textasciitilde: '~', textasciicircum: '^', slash: '/', S: '\u00a7', P: '\u00b6', pounds: '\u00a3', euro: '\u20ac', texteuro: '\u20ac',
    leq: '\u2264', geq: '\u2265', le: '\u2264', ge: '\u2265', neq: '\u2260', approx: '\u2248', sim: '\u223c', infty: '\u221e',
    rightarrow: '\u2192', to: '\u2192', leftarrow: '\u2190', cdot: '\u00b7', textbullet: '\u2022', prime: '\u2032', circ: '\u00b0',
    alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3', delta: '\u03b4', epsilon: '\u03b5', varepsilon: '\u03b5', zeta: '\u03b6', eta: '\u03b7',
    theta: '\u03b8', vartheta: '\u03d1', iota: '\u03b9', kappa: '\u03ba', lambda: '\u03bb', mu: '\u03bc', nu: '\u03bd', xi: '\u03be',
    pi: '\u03c0', rho: '\u03c1', sigma: '\u03c3', tau: '\u03c4', upsilon: '\u03c5', phi: '\u03c6', varphi: '\u03c6', chi: '\u03c7',
    psi: '\u03c8', omega: '\u03c9', Gamma: '\u0393', Delta: '\u0394', Theta: '\u0398', Lambda: '\u039b', Xi: '\u039e', Pi: '\u03a0',
    Sigma: '\u03a3', Upsilon: '\u03a5', Phi: '\u03a6', Psi: '\u03a8', Omega: '\u03a9'
  };

  var PROTECT = { '{': '\ue000', '}': '\ue001', '$': '\ue002', '&': '\ue003', '%': '\ue004', '#': '\ue005', '_': '\ue006' };
  var UNPROTECT = { '\ue000': '{', '\ue001': '}', '\ue002': '$', '\ue003': '&', '\ue004': '%', '\ue005': '#', '\ue006': '_', '\ue007': '~', '\ue008': '^', '\ue009': '\\' };

  var WRAPPERS = /\\(?:textit|emph|textbf|textsc|texttt|textrm|textsf|textup|textsl|textmd|textnormal|mathrm|mathit|mathbf|mathsf|mathtt|mathcal|mathbb|mbox|hbox|text|textsubscript|textsuperscript|ensuremath|url|uppercase|lowercase|underline|bibinfo|protect)\s*\{([^{}]*)\}/g;

  function accentRepl(m, acc, base) {
    var out = base + ACCENTS[acc];
    return out.normalize ? out.normalize('NFC') : out;
  }

  function tex(s) {
    if (s === null || s === undefined) return '';
    s = String(s);
    if (!/[\\{}$~]|--|``|''/.test(s)) return s.replace(/\s+/g, ' ').trim();
    s = s.replace(/\\([{}$&%#_])/g, function (m, c) { return PROTECT[c]; });
    s = s.replace(/\\~\{\}/g, '\ue007').replace(/\\\^\{\}/g, '\ue008');
    // as Tesseract (and most tools) write them
    s = s.replace(/\\textbackslash(?:\{\}|\s?)/g, '\ue009').replace(/\\textasciitilde(?:\{\}|\s?)/g, '\ue007').replace(/\\textasciicircum(?:\{\}|\s?)/g, '\ue008');
    s = s.replace(/\\\\/g, ' ');
    s = s.replace(/\\(["'`^~=.])\s*\{\s*\\?([a-zA-Z])\s*\}/g, accentRepl);
    s = s.replace(/\\([uvHckrdb])\s*\{\s*\\?([a-zA-Z])\s*\}/g, accentRepl);
    s = s.replace(/\\(["'`^~=.])\s*\\?([a-zA-Z])/g, accentRepl);
    s = s.replace(/\\([uvHckrdb])\s+\\?([a-zA-Z])(?![a-zA-Z])/g, accentRepl);
    var prev;
    do {
      prev = s;
      s = s.replace(/\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, '$1').replace(WRAPPERS, '$1');
    } while (s !== prev);
    s = s.replace(/\\([a-zA-Z]+)\*?[ \t]*(?:\{\})?/g, function (m, name) { return has(SYMBOLS, name) ? SYMBOLS[name] : ''; });
    s = s.replace(/\\[,;:]/g, ' ').replace(/\\[!@\/-]/g, '').replace(/\\ /g, ' ');
    s = s.replace(/\$([^$]*)\$/g, function (m, inner) {
      return inner.replace(/[_^]\s*\{([^{}]*)\}/g, '$1').replace(/[_^]/g, '');
    });
    s = s.replace(/~/g, ' ').replace(/---/g, '\u2014').replace(/--/g, '\u2013').replace(/``/g, '\u201c').replace(/''/g, '\u201d');
    s = s.replace(/[{}]/g, '');
    s = s.replace(/[\ue000-\ue009]/g, function (c) { return UNPROTECT[c]; });
    return s.replace(/\s+/g, ' ').trim();
  }

  /** For values that are not prose (URLs, DOIs): only undo escaping, never touch ~ or dashes. */
  function texRaw(s) {
    if (!s) return '';
    return String(s).replace(/\\url\s*\{([^{}]*)\}/g, '$1').replace(/\\([_%&#~$])/g, '$1').replace(/\{\}/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  }

  // =====================================================================
  // BibTeX
  // =====================================================================

  var BIB_TYPES = {
    article: 'article', periodical: 'article', book: 'book', booklet: 'book', mvbook: 'book', collection: 'book', proceedings: 'book', reference: 'book',
    inbook: 'chapter', incollection: 'chapter', bookinbook: 'chapter', inreference: 'chapter', suppbook: 'chapter',
    inproceedings: 'conference', conference: 'conference',
    phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis',
    techreport: 'report', report: 'report', manual: 'report',
    online: 'web', electronic: 'web', www: 'web', webpage: 'web',
    dataset: 'dataset', software: 'software', patent: 'patent',
    unpublished: 'preprint', misc: 'misc'
  };

  var MONTH_MACROS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

  function splitAnd(s) {
    s = s.replace(/\s+/g, ' ').trim();
    var parts = [], depth = 0, start = 0, n = s.length;
    for (var i = 0; i < n; i++) {
      var c = s.charAt(i);
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === ' ' && depth <= 0 && s.substr(i, 5).toLowerCase() === ' and ') {
        parts.push(s.slice(start, i));
        start = i + 5;
        i += 4;
      }
    }
    parts.push(s.slice(start));
    return parts;
  }

  function wholeBraced(p) {
    if (p.charAt(0) !== '{' || p.charAt(p.length - 1) !== '}') return false;
    var depth = 0;
    for (var i = 0; i < p.length; i++) {
      var c = p.charAt(i);
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0 && i < p.length - 1) return false; }
    }
    return depth === 0;
  }

  function bibNames(value) {
    if (!value) return [];
    var out = [];
    splitAnd(value).forEach(function (p) {
      p = p.trim();
      if (!p) return;
      var name = wholeBraced(p) ? tex(p) : M.normalizeName(tex(p), true);
      if (name && !/^others$/i.test(name)) out.push(name);
    });
    return out;
  }

  function bibMonth(m) {
    m = tex(m).toLowerCase().replace(/\./g, '').trim();
    if (!m) return '';
    if (/^\d{1,2}$/.test(m)) return U.pad2(parseInt(m, 10));
    var first = m.split(/[^a-z0-9]+/)[0];
    if (has(MONTH_MACROS, first.slice(0, 3)) && U.MONTHS[first]) return U.pad2(U.MONTHS[first]);
    if (/^\d{1,2}$/.test(first)) return U.pad2(parseInt(first, 10));
    return '';
  }

  function bibEntryToRef(type, key, f) {
    var ref = { source: 'bibtex', citekey: key };
    ref.type = has(BIB_TYPES, type) ? BIB_TYPES[type] : 'misc';
    ref.title = tex(f.title);
    if (f.subtitle) ref.title += (ref.title ? ': ' : '') + tex(f.subtitle);
    ref.authors = bibNames(f.author);
    ref.editors = bibNames(f.editor);
    if (ref.type === 'chapter' || ref.type === 'conference') {
      ref.journal = tex(f.booktitle || f.maintitle || f.journal || f.journaltitle || f.series || '');
    } else if (ref.type === 'book') {
      ref.journal = '';
      if (!ref.title && f.booktitle) ref.title = tex(f.booktitle);
    } else {
      ref.journal = tex(f.journal || f.journaltitle || f.booktitle || '');
    }
    ref.journalAbbr = tex(f.shortjournal || f['journal-iso'] || f.journalabbreviation || f.jabbrv || '');
    ref.year = tex(f.year || '');
    var month = bibMonth(f.month);
    ref.date = tex(f.date || '') || (U.extractYear(f.year) && month ? U.extractYear(f.year) + '-' + month : '');
    if (!ref.year) ref.year = ref.date;
    ref.volume = tex(f.volume);
    ref.issue = tex(f.number || f.issue);
    ref.pages = tex(f.pages || f.eid || f.articleno || '');
    ref.publisher = tex(f.publisher || f.school || f.institution || f.organization || '');
    ref.place = tex(f.address || f.location);
    ref.doi = texRaw(f.doi);
    ref.pmid = texRaw(f.pmid);
    ref.pmcid = texRaw(f.pmcid || f.pmc);
    ref.isbn = texRaw(f.isbn);
    ref.issn = texRaw(f.issn);
    ref.url = texRaw(f.url);
    if (!ref.url && f.howpublished && /\\url|https?:\/\//.test(f.howpublished)) {
      var hu = /https?:\/\/[^\s{}]+/.exec(texRaw(f.howpublished));
      if (hu) ref.url = hu[0];
    }
    var eprintType = (f.archiveprefix || f.eprinttype || '').toLowerCase();
    if (f.eprint) {
      var ep = texRaw(f.eprint);
      if (eprintType.indexOf('arxiv') >= 0 || /^(?:arxiv:)?\d{4}\.\d{4,5}(?:v\d+)?$/i.test(ep)) {
        ep = ep.replace(/^arxiv:/i, '');
        if (!ref.url) ref.url = 'https://arxiv.org/abs/' + ep;
        if (!ref.journal) ref.journal = 'arXiv';
        if (ref.type === 'misc') ref.type = 'preprint';
      } else if (eprintType.indexOf('pubmed') >= 0 || eprintType === 'pmid') {
        if (!ref.pmid) ref.pmid = ep;
      }
    }
    ref.abstract = tex(f.abstract);
    var kw = tex(f.keywords || f.keyword || '');
    ref.keywords = kw ? kw.split(kw.indexOf(';') >= 0 ? /;/ : /,/) : [];
    ref.language = tex(f.language || f.langid);
    // a note keeps its lines and paragraphs
    ref.notes = String(f.note || f.annote || f.annotation || '').split(/\r\n?|\n/).map(function (l) { return l.trim() ? tex(l) : ''; })
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return ref;
  }

  function parseBibtex(text) {
    text = String(text).replace(/^\ufeff/, '');
    var n = text.length, pos = 0, out = [], macros = {};
    var k;
    for (k in MONTH_MACROS) if (has(MONTH_MACROS, k)) macros[k] = MONTH_MACROS[k];

    function isWs(c) { return c === ' ' || c === '\n' || c === '\t' || c === '\r'; }
    function skipWs() { while (pos < n && isWs(text.charAt(pos))) pos++; }
    function readName() {
      var start = pos;
      while (pos < n) {
        var c = text.charAt(pos);
        if (isWs(c) || c === '{' || c === '}' || c === '(' || c === ')' || c === ',' || c === '=' || c === '#' || c === '"') break;
        pos++;
      }
      return text.slice(start, pos);
    }
    function readKey(close) {
      var start = pos;
      while (pos < n) {
        var c = text.charAt(pos);
        if (isWs(c) || c === ',' || c === close || c === '=') break;
        pos++;
      }
      return text.slice(start, pos);
    }
    function readBraced() {
      var depth = 0, start = pos + 1;
      while (pos < n) {
        var c = text.charAt(pos);
        if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) { var v = text.slice(start, pos); pos++; return v; }
        }
        pos++;
      }
      throw new Error('unbalanced braces');
    }
    function readQuoted() {
      var depth = 0;
      pos++;
      var start = pos;
      while (pos < n) {
        var c = text.charAt(pos);
        if (c === '{') depth++;
        else if (c === '}') depth--;
        else if (c === '"' && depth <= 0) { var v = text.slice(start, pos); pos++; return v; }
        pos++;
      }
      throw new Error('unterminated string');
    }
    function readValue() {
      var parts = [];
      for (;;) {
        skipWs();
        var c = text.charAt(pos);
        if (c === '{') parts.push(readBraced());
        else if (c === '"') parts.push(readQuoted());
        else {
          var name = readName();
          if (!name) throw new Error('missing value');
          if (/^\d+$/.test(name)) parts.push(name);
          else parts.push(has(macros, name.toLowerCase()) ? macros[name.toLowerCase()] : name);
        }
        skipWs();
        if (text.charAt(pos) === '#') { pos++; continue; }
        break;
      }
      return parts.join('');
    }

    while (pos < n) {
      var at = text.indexOf('@', pos);
      if (at < 0) break;
      pos = at + 1;
      skipWs();
      var type = readName().toLowerCase();
      skipWs();
      var open = text.charAt(pos);
      if (!type || !/^[a-z]+$/.test(type) || (open !== '{' && open !== '(')) { pos = at + 1; continue; }
      var close = open === '{' ? '}' : ')';
      var fields = {}, key = '';
      try {
        if (type === 'comment') {
          if (open === '{') readBraced();
          else { var cp = text.indexOf(')', pos); pos = cp < 0 ? n : cp + 1; }
          continue;
        }
        pos++;
        if (type === 'preamble') {
          readValue(); skipWs();
          if (text.charAt(pos) === close) pos++;
          continue;
        }
        if (type === 'string') {
          skipWs();
          var mname = readName().toLowerCase();
          skipWs();
          if (text.charAt(pos) !== '=') throw new Error('bad @string');
          pos++;
          macros[mname] = readValue();
          skipWs();
          if (text.charAt(pos) === close) pos++;
          continue;
        }
        skipWs();
        var save = pos;
        key = readKey(close);
        skipWs();
        if (text.charAt(pos) === '=') { pos = save; key = ''; }
        for (;;) {
          skipWs();
          if (pos >= n) throw new Error('unexpected end');
          var c = text.charAt(pos);
          if (c === ',') { pos++; continue; }
          if (c === close) { pos++; break; }
          var fname = readName().toLowerCase();
          skipWs();
          if (!fname || text.charAt(pos) !== '=') throw new Error('bad field');
          pos++;
          var val = readValue();
          if (!has(fields, fname)) fields[fname] = val;
        }
        out.push(bibEntryToRef(type, key, fields));
      } catch (e) {
        // Keep what was readable, then resume at the next entry that starts a line.
        if (fields.title || fields.author) out.push(bibEntryToRef(type, key, fields));
        var next = text.indexOf('\n@', at + 1);
        if (next < 0) break;
        pos = next + 1;
      }
    }
    return out;
  }

  // =====================================================================
  // RIS
  // =====================================================================

  var RIS_TYPES = {
    JOUR: 'article', JFULL: 'article', EJOUR: 'article', MGZN: 'article', NEWS: 'article', ABST: 'article', INPR: 'article', ANCIENT: 'misc',
    BOOK: 'book', EBOOK: 'book', EDBOOK: 'book', CLSWK: 'book', DICT: 'book', ENCYC: 'book',
    CHAP: 'chapter', ECHAP: 'chapter',
    CONF: 'conference', CPAPER: 'conference',
    THES: 'thesis', RPRT: 'report', GOVDOC: 'report', STAND: 'report',
    ELEC: 'web', WEB: 'web', BLOG: 'web', ICOMM: 'web',
    DATA: 'dataset', AGGR: 'dataset', COMP: 'software', PAT: 'patent',
    UNPB: 'preprint', MANSCPT: 'preprint', GEN: 'misc'
  };

  var RIS_NOTE_NOISE = /^(?:doi|export date|cited by|times cited|accession number|references|funding|correspondence address|cited references count|art\.? ?no|source|coden|chemicals\/cas|tradenames|manufacturers|language of original document|document type|publication stage|open access|access type|cited reference count|nlm|pmid|pmcid)\b/i;

  function parseRis(text) {
    var lines = String(text).replace(/^\ufeff/, '').split(/\r\n?|\n/);
    var recs = [], cur = null, lastTag = '';
    var re = /^([A-Z][A-Z0-9])\s{1,3}-\s?(.*)$/;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = re.exec(line);
      if (m) {
        var tag = m[1], val = m[2].trim();
        if (tag === 'TY') {
          if (cur) recs.push(cur);
          cur = { TY: [val] };
          lastTag = 'TY';
          continue;
        }
        if (tag === 'ER') {
          if (cur) recs.push(cur);
          cur = null;
          lastTag = '';
          continue;
        }
        if (!cur) cur = {};
        if (!has(cur, tag)) cur[tag] = [];
        cur[tag].push(val);
        lastTag = tag;
      } else if (cur && lastTag && lastTag !== 'TY' && line.trim()) {
        var arr = cur[lastTag];
        if (lastTag === 'KW') arr.push(line.trim());
        else arr[arr.length - 1] += (lastTag === 'N1' ? '\n' : ' ') + line.trim();   // a note keeps its lines
      }
    }
    if (cur) recs.push(cur);
    return recs.map(risToRef);
  }

  function risToRef(f) {
    function one() {
      for (var i = 0; i < arguments.length; i++) {
        var v = f[arguments[i]];
        if (v) for (var j = 0; j < v.length; j++) if (v[j]) return v[j];
      }
      return '';
    }
    function all() {
      var out = [];
      for (var i = 0; i < arguments.length; i++) {
        var v = f[arguments[i]];
        if (v) for (var j = 0; j < v.length; j++) if (v[j]) out.push(v[j]);
      }
      return out;
    }
    var ty = one('TY').toUpperCase();
    var ref = { source: 'ris' };
    ref.type = has(RIS_TYPES, ty) ? RIS_TYPES[ty] : 'misc';
    ref.title = one('TI', 'T1', 'CT');
    if (ref.type === 'chapter' || ref.type === 'conference') {
      ref.journal = one('T2', 'BT', 'JF', 'JO', 'T3');
    } else if (ref.type === 'book') {
      if (!ref.title) ref.title = one('BT', 'T2');
      ref.journal = '';
    } else {
      ref.journal = one('JF', 'T2', 'JO', 'J2', 'JA', 'J1');
      if (!ref.title) ref.title = one('BT');
    }
    if (!ref.title) ref.title = one('ST');
    var abbr = one('JA', 'J2', 'J1');
    var jo = one('JO');
    if (!abbr && jo && ref.journal && jo.length < ref.journal.length) abbr = jo;
    ref.journalAbbr = abbr;
    ref.authors = all('AU', 'A1');
    ref.editors = all('A2', 'ED');
    if (!ref.authors.length && ref.type !== 'chapter' && ref.type !== 'conference' && ref.type !== 'book') {
      ref.authors = ref.editors;
      ref.editors = [];
    }
    ref.year = one('PY', 'Y1', 'DA', 'Y2');
    var dates = all('DA', 'Y1', 'PY');
    ref.date = '';
    for (var d = 0; d < dates.length; d++) {
      var cd = U.cleanDate(dates[d]);
      if (cd.length > ref.date.length) ref.date = cd;
    }
    ref.volume = one('VL');
    ref.issue = one('IS');
    var sp = one('SP'), ep = one('EP');
    if (ref.type === 'book' || ref.type === 'thesis' || ref.type === 'report') ref.pages = '';
    else if (sp && ep && sp !== ep && !/[-\u2013]/.test(sp)) ref.pages = sp + '-' + ep;
    else ref.pages = sp || ep;
    ref.doi = U.cleanDoi(one('DO', 'DI'));
    if (!ref.doi) {
      var cands = all('M3', 'L3', 'N1', 'UR', 'AN', 'ID');
      for (var c = 0; c < cands.length && !ref.doi; c++) {
        if (/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:?\s*)?10\.\d{4,9}\//i.test(cands[c].trim()) || /doi\.org\/10\./i.test(cands[c]) || /\bdoi:?\s*10\./i.test(cands[c])) {
          ref.doi = U.cleanDoi(cands[c].replace(/^.*?(?=10\.\d{4,9}\/)/, ''));
        }
      }
    }
    var urls = [];
    all('UR', 'L2').forEach(function (u) {
      u.split(/[\s;]+/).forEach(function (x) { if (/^(?:https?:\/\/|www\.)/i.test(x)) urls.push(x); });
    });
    ref.url = '';
    for (var u = 0; u < urls.length; u++) {
      if (!/doi\.org\//i.test(urls[u])) { ref.url = urls[u]; break; }
    }
    if (!ref.url && urls.length) ref.url = urls[0];
    ref.abstract = one('AB', 'N2');
    var kw = [];
    all('KW').forEach(function (k) { k.split(/;/).forEach(function (x) { kw.push(x); }); });
    ref.keywords = kw;
    ref.publisher = one('PB');
    ref.place = one('CY', 'PP');
    var sn = one('SN');
    var digits = sn.replace(/[^0-9Xx]/g, '');
    if ((ref.type === 'book' || ref.type === 'chapter') && (digits.length === 10 || digits.length === 13)) ref.isbn = sn;
    else ref.issn = sn;
    ref.language = one('LA');
    ref.notes = all('N1').filter(function (x) { return !RIS_NOTE_NOISE.test(x.trim()); }).join('\n');
    var context = (one('DB') + ' ' + one('DP') + ' ' + urls.join(' ') + ' ' + all('N1').join(' '));
    var an = one('AN').trim();
    if (/^\d{4,9}$/.test(an) && /pubmed|medline|nlm|ncbi/i.test(context)) ref.pmid = an;
    var pm = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)|ncbi\.nlm\.nih\.gov\/pubmed\/(\d+)|\bPMID:?\s*(\d{4,9})\b/i.exec(context);
    if (!ref.pmid && pm) ref.pmid = pm[1] || pm[2] || pm[3];
    var pmc = /\bPMC\d{4,9}\b/i.exec(one('C2') + ' ' + context);
    if (pmc) ref.pmcid = pmc[0].toUpperCase();
    ref.citekey = one('ID').replace(/\s+/g, '');
    if (U.cleanDoi(ref.citekey) || /^\d+$/.test(ref.citekey)) ref.citekey = '';
    return ref;
  }

  // =====================================================================
  // EndNote tagged ("Refer" / .enw)
  // =====================================================================

  var ENW_TYPES = {
    'journal article': 'article', 'electronic article': 'article', 'magazine article': 'article', 'newspaper article': 'article',
    'book': 'book', 'edited book': 'book', 'electronic book': 'book',
    'book section': 'chapter', 'electronic book section': 'chapter',
    'conference paper': 'conference', 'conference proceedings': 'conference',
    'thesis': 'thesis', 'report': 'report', 'government document': 'report', 'standard': 'report',
    'web page': 'web', 'blog': 'web', 'online multimedia': 'web',
    'dataset': 'dataset', 'computer program': 'software', 'patent': 'patent',
    'unpublished work': 'preprint', 'manuscript': 'preprint', 'generic': 'misc'
  };
  var ENW_SINGLE = { '0': 1, T: 1, J: 1, D: 1, V: 1, P: 1, B: 1 };

  function parseEndnote(text) {
    var lines = String(text).replace(/^\ufeff/, '').split(/\r\n?|\n/);
    var recs = [], cur = null, last = '';
    var re = /^%([^\s%])(?:[ \t]+(.*))?$/;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = re.exec(line);
      if (m) {
        var tag = m[1], val = (m[2] || '').trim();
        if (cur && (tag === '0' || (has(ENW_SINGLE, tag) && has(cur, tag)))) {
          recs.push(cur);
          cur = null;
        }
        if (!cur) cur = {};
        if (!has(cur, tag)) cur[tag] = [];
        cur[tag].push(val);
        last = tag;
      } else if (cur && last && line.trim()) {
        if (last === 'K') cur.K.push(line.trim());
        else cur[last][cur[last].length - 1] += (last === 'Z' ? '\n' : ' ') + line.trim();   // a note keeps its lines
      }
    }
    if (cur) recs.push(cur);
    return recs.map(enwToRef);
  }

  function enwToRef(f) {
    function one(tag) {
      var v = f[tag];
      if (v) for (var j = 0; j < v.length; j++) if (v[j]) return v[j];
      return '';
    }
    function all(tag) { return (f[tag] || []).filter(function (x) { return x; }); }
    var ref = { source: 'endnote' };
    var t0 = one('0').toLowerCase();
    ref.type = has(ENW_TYPES, t0) ? ENW_TYPES[t0] : (t0 ? 'misc' : 'article');
    ref.title = one('T');
    ref.authors = all('A');
    ref.editors = all('E');
    var j = one('J'), b = one('B');
    if (ref.type === 'chapter' || ref.type === 'conference') ref.journal = b || j;
    else if (ref.type === 'book') ref.journal = '';
    else ref.journal = j || b;
    ref.year = one('D');
    ref.date = one('8') || one('D');
    ref.volume = one('V');
    ref.issue = one('N');
    ref.pages = (ref.type === 'book' || ref.type === 'thesis') ? '' : one('P');
    ref.doi = U.cleanDoi(one('R'));
    var urls = [];
    all('U').forEach(function (u) { u.split(/[\s;]+/).forEach(function (x) { if (/^(?:https?:\/\/|www\.)/i.test(x)) urls.push(x); }); });
    ref.url = '';
    for (var u = 0; u < urls.length; u++) {
      if (!/doi\.org\//i.test(urls[u])) { ref.url = urls[u]; break; }
    }
    if (!ref.url && urls.length) ref.url = urls[0];
    if (!ref.doi) {
      for (u = 0; u < urls.length && !ref.doi; u++) if (/doi\.org\/10\./i.test(urls[u])) ref.doi = U.cleanDoi(urls[u]);
    }
    ref.abstract = one('X');
    var kw = [];
    all('K').forEach(function (k) { k.split(/;/).forEach(function (x) { kw.push(x); }); });
    ref.keywords = kw;
    ref.publisher = one('I');
    ref.place = one('C');
    var sn = one('@');
    var digits = sn.replace(/[^0-9Xx]/g, '');
    if ((ref.type === 'book' || ref.type === 'chapter') && (digits.length === 10 || digits.length === 13)) ref.isbn = sn;
    else ref.issn = sn;
    ref.language = one('G');
    ref.notes = all('Z').join('\n');
    var context = one('W') + ' ' + one('~') + ' ' + urls.join(' ') + ' ' + ref.notes;
    var acc = one('M').trim();
    if (/^\d{4,9}$/.test(acc) && /pubmed|medline|nlm|ncbi/i.test(context)) ref.pmid = acc;
    var pm = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)|ncbi\.nlm\.nih\.gov\/pubmed\/(\d+)|\bPMID:?\s*(\d{4,9})\b/i.exec(context);
    if (!ref.pmid && pm) ref.pmid = pm[1] || pm[2] || pm[3];
    var pmc = /\bPMC\d{4,9}\b/i.exec(one('2') + ' ' + context);
    if (pmc) ref.pmcid = pmc[0].toUpperCase();
    ref.citekey = one('F').replace(/\s+/g, '');
    return ref;
  }

  // =====================================================================
  // PubMed / MEDLINE tagged (.nbib, "PubMed" format)
  // =====================================================================

  function parseMedline(text) {
    var lines = String(text).replace(/^\ufeff/, '').split(/\r\n?|\n/);
    var recs = [], cur = null, last = '';
    var re = /^([A-Z]{2,4})( {0,2})- ?(.*)$/;
    function flush() {
      if (cur) recs.push(cur);
      cur = null;
      last = '';
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) { flush(); continue; }
      var m = re.exec(line);
      if (m && m[1].length + m[2].length === 4) {
        var tag = m[1], val = m[3].trim();
        if (tag === 'PMID' && cur && has(cur, 'PMID')) flush();
        if (!cur) cur = {};
        if (!has(cur, tag)) cur[tag] = [];
        cur[tag].push(val);
        last = tag;
      } else if (cur && last) {
        cur[last][cur[last].length - 1] += ' ' + line.trim();
      }
    }
    flush();
    return recs.map(medlineToRef);
  }

  function medlineToRef(f) {
    function one(tag) {
      var v = f[tag];
      if (v) for (var j = 0; j < v.length; j++) if (v[j]) return v[j];
      return '';
    }
    function all(tag) { return (f[tag] || []).filter(function (x) { return x; }); }
    function dropDot(s) { return /[^.]\.$/.test(s) && !/\b(?:[A-Z]\.){2,}$/.test(s) ? s.slice(0, -1) : s; }

    var ref = { source: 'pubmed' };
    var pts = all('PT').join('; ');
    var ti = dropDot(one('TI')), bti = dropDot(one('BTI'));
    if (bti && ti) { ref.type = 'chapter'; ref.title = ti; ref.journal = bti; }
    else if (bti) { ref.type = 'book'; ref.title = bti; ref.journal = ''; }
    else {
      ref.type = /\bpreprint\b/i.test(pts) ? 'preprint' : 'article';
      ref.title = ti;
      ref.journal = one('JT');
      ref.journalAbbr = one('TA');
      if (!ref.journal) { ref.journal = ref.journalAbbr; ref.journalAbbr = ''; }
    }
    var authors = all('FAU');
    if (!authors.length) authors = all('AU');
    all('CN').forEach(function (cn) { authors.push(dropDot(cn)); });
    ref.authors = authors;
    var eds = all('FED');
    if (!eds.length) eds = all('ED');
    ref.editors = eds;
    var dp = one('DP');
    ref.year = dp || one('DEP') || one('EDAT');
    ref.date = U.cleanDate(dp);
    if (!ref.date) {
      var dep = /^(\d{4})(\d{2})(\d{2})$/.exec(one('DEP'));
      if (dep) ref.date = dep[1] + '-' + dep[2] + '-' + dep[3];
    }
    ref.volume = one('VI');
    ref.issue = one('IP');
    ref.pages = one('PG').split(';')[0];
    var ids = all('LID').concat(all('AID'));
    for (var i = 0; i < ids.length; i++) {
      if (/\[doi\]/i.test(ids[i])) { ref.doi = U.cleanDoi(ids[i].replace(/\s*\[doi\].*$/i, '')); break; }
    }
    if (!ref.doi) {
      var so = /\bdoi:\s*(10\.\S+)/i.exec(one('SO'));
      if (so) ref.doi = U.cleanDoi(so[1]);
    }
    ref.pmid = one('PMID');
    ref.pmcid = one('PMC');
    ref.abstract = one('AB');
    var kw = all('OT');
    all('MH').forEach(function (mh) {
      var main = mh.split('/')[0].replace(/\*/g, '').trim();
      if (main) kw.push(main);
    });
    ref.keywords = kw;
    ref.language = one('LA');
    ref.publisher = one('PB');
    if (ref.type !== 'article' && ref.type !== 'preprint') ref.place = one('PL');
    var issn = /\b\d{4}-\d{3}[\dXx]\b/.exec(all('IS').join(' '));
    ref.issn = issn ? issn[0] : '';
    ref.isbn = one('ISBN');
    return ref;
  }

  // =====================================================================
  // CSL-JSON (Zotero export, doi.org content negotiation) and Crossref API JSON
  // =====================================================================

  var CSL_TYPES = {
    'article-journal': 'article', 'journal-article': 'article', 'article-magazine': 'article', 'article-newspaper': 'article', 'review': 'article', 'review-book': 'article',
    'article': 'preprint', 'posted-content': 'preprint', 'manuscript': 'preprint',
    'book': 'book', 'monograph': 'book', 'edited-book': 'book', 'reference-book': 'book', 'collection': 'book',
    'chapter': 'chapter', 'book-chapter': 'chapter', 'book-section': 'chapter', 'book-part': 'chapter', 'entry': 'chapter', 'entry-encyclopedia': 'chapter', 'entry-dictionary': 'chapter', 'reference-entry': 'chapter',
    'paper-conference': 'conference', 'proceedings-article': 'conference',
    'thesis': 'thesis', 'dissertation': 'thesis',
    'report': 'report', 'report-component': 'report', 'standard': 'report',
    'webpage': 'web', 'post': 'web', 'post-weblog': 'web',
    'dataset': 'dataset', 'software': 'software', 'patent': 'patent'
  };

  function first(v) {
    if (Array.isArray(v)) return v.length ? first(v[0]) : '';
    if (v === null || v === undefined) return '';
    return String(v);
  }

  function cslNames(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (a) {
      if (!a) return;
      if (typeof a === 'string') { out.push(a); return; }
      var fam = [a['non-dropping-particle'], a.family].filter(function (x) { return x; }).join(' ');
      var giv = [a.given, a['dropping-particle']].filter(function (x) { return x; }).join(' ');
      if (fam && giv) out.push(fam + ', ' + giv + (a.suffix ? ' ' + a.suffix : ''));
      else if (fam) out.push(fam);
      else if (a.literal || a.name) out.push(String(a.literal || a.name));
      else if (giv) out.push(giv);
    });
    return out;
  }

  function cslDate(d) {
    if (!d) return '';
    if (typeof d === 'string' || typeof d === 'number') return String(d);
    var dp = d['date-parts'];
    if (Array.isArray(dp) && Array.isArray(dp[0]) && dp[0].length && dp[0][0]) {
      var p = dp[0];
      var s = String(p[0]);
      if (p[1]) { s += '-' + U.pad2(parseInt(p[1], 10)); if (p[2]) s += '-' + U.pad2(parseInt(p[2], 10)); }
      return s;
    }
    return String(d.raw || d.literal || '');
  }

  function cslToRef(it) {
    var ref = { source: 'csl' };
    var t = String(it.type || '').toLowerCase();
    ref.type = has(CSL_TYPES, t) ? CSL_TYPES[t] : (t ? 'misc' : 'article');
    ref.title = first(it.title);
    var sub = first(it.subtitle);
    if (sub && ref.title && U.fold(ref.title).indexOf(U.fold(sub)) < 0) ref.title += ': ' + sub;
    ref.authors = cslNames(it.author);
    ref.editors = cslNames(it.editor);
    ref.journal = first(it['container-title']);
    ref.journalAbbr = first(it['container-title-short']) || first(it['short-container-title']) || first(it.journalAbbreviation);
    var date = cslDate(it.issued) || cslDate(it['published-print']) || cslDate(it['published-online']) || cslDate(it.published) || cslDate(it.created);
    ref.date = date;
    ref.year = date;
    ref.volume = first(it.volume);
    ref.issue = first(it.issue) || first(it['journal-issue'] && it['journal-issue'].issue);
    ref.pages = first(it.page) || first(it['article-number']) || first(it.number && ref.type === 'article' ? it.number : '');
    ref.doi = first(it.DOI || it.doi);
    ref.pmid = first(it.PMID);
    ref.pmcid = first(it.PMCID);
    ref.isbn = first(it.ISBN);
    ref.issn = first(it.ISSN);
    ref.url = first(it.URL || it.url);
    ref.abstract = first(it.abstract);
    var kw = it.keyword || it.keywords || it.subject;
    if (typeof kw === 'string') kw = kw.split(kw.indexOf(';') >= 0 ? /;/ : /,/);
    ref.keywords = Array.isArray(kw) ? kw.map(String) : [];
    ref.publisher = first(it.publisher);
    ref.place = first(it['publisher-place']);
    ref.language = first(it.language);
    ref.notes = first(it.note);
    var id = it.id;
    if (typeof id === 'string' && !/^https?:|\//.test(id) && id.length < 60) ref.citekey = id;
    if (ref.type === 'thesis' && !ref.journal) ref.publisher = ref.publisher || first(it.institution && it.institution[0] && it.institution[0].name);
    return ref;
  }

  function cslItems(data) {
    if (!data) return null;
    if (Array.isArray(data)) return data;
    if (typeof data !== 'object') return null;
    if (data.message && typeof data.message === 'object') {
      if (Array.isArray(data.message.items)) return data.message.items;
      return [data.message];
    }
    if (Array.isArray(data.items)) return data.items;
    if (Array.isArray(data.references)) return data.references;
    if (data.title || data.DOI || data.author) return [data];
    return null;
  }

  function parseCsl(text) {
    var data = typeof text === 'string' ? JSON.parse(text.replace(/^\ufeff/, '')) : text;
    var items = cslItems(data);
    if (!items) return [];
    return items.filter(function (x) { return x && typeof x === 'object'; }).map(cslToRef);
  }

  // =====================================================================
  // Detection and the single entry point
  // =====================================================================

  var FORMAT_LABEL = { bibtex: 'BibTeX', ris: 'RIS', endnote: 'EndNote', medline: 'PubMed / MEDLINE', csljson: 'CSL-JSON' };

  function count(re, s) {
    var m = s.match(re);
    return m ? m.length : 0;
  }

  function detectFormat(text, name) {
    var t = String(text || '').replace(/^\ufeff/, '');
    var head = t.slice(0, 300000);
    var lead = head.replace(/^\s+/, '').charAt(0);
    if (lead === '[' || lead === '{') {
      try {
        if (cslItems(JSON.parse(t))) return 'csljson';
      } catch (e) { /* not JSON */ }
    }
    if (/^TY\s{1,3}-\s?\S/m.test(head)) return 'ris';
    if (/^PMID ?- ?\d/m.test(head)) return 'medline';
    if (/^%0[ \t]+\S/m.test(head)) return 'endnote';
    if (/@\s*[A-Za-z]+\s*[{(]\s*[^\s,{}()=@]*\s*,/.test(head)) return 'bibtex';
    if (count(/^%[A-Z0-9@] \S/mg, head) >= 2 && /^%[TAJ] \S/m.test(head)) return 'endnote';
    if (count(/^(?:FAU|LID|AID|JT {2}|DP {2}|TA {2}|MH {2}) ?- /mg, head) >= 2) return 'medline';
    if (count(/^(?:T1|TI|AU|A1|PY|Y1|JO|JF|SP|VL) {2}- /mg, head) >= 3) return 'ris';
    var ext = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    if (ext) {
      var e = ext[1].toLowerCase();
      if (e === 'bib' || e === 'bibtex') return 'bibtex';
      if (e === 'ris') return 'ris';
      if (e === 'enw') return 'endnote';
      if (e === 'nbib') return 'medline';
    }
    return '';
  }

  /** Parse any supported export. Returns { format, label, refs } with cleaned records; refs is empty if nothing was recognised. */
  function parseAny(text, name) {
    var format = detectFormat(text, name);
    var raw = [];
    if (format) {
      try {
        if (format === 'bibtex') raw = parseBibtex(text);
        else if (format === 'ris') raw = parseRis(text);
        else if (format === 'endnote') raw = parseEndnote(text);
        else if (format === 'medline') raw = parseMedline(text);
        else if (format === 'csljson') raw = parseCsl(text);
      } catch (e) {
        raw = [];
      }
    }
    var refs = [];
    for (var i = 0; i < raw.length; i++) {
      var r = M.normalizeRef(raw[i]);
      if (!M.isEmptyRef(r)) refs.push(r);
    }
    return { format: format, label: FORMAT_LABEL[format] || '', refs: refs };
  }

  // =====================================================================
  // Identifiers in free text or shared links (for online lookup)
  // =====================================================================

  function pushUnique(list, v) {
    var key = v.toLowerCase();
    for (var i = 0; i < list.length; i++) if (list[i].toLowerCase() === key) return;
    list.push(v);
  }

  function tidyUrlDoi(doi) {
    doi = doi.replace(/[?#].*$/, '');
    doi = doi.replace(/\/(?:full(?:\/html)?|abstract|pdf|epdf|pdfdirect|meta|fulltext|figures|references|html|summary|suppl_file.*)$/i, '');
    doi = doi.replace(/\.(?:pdf|full|abstract|short|long)$/i, '');
    if (/^10\.1101\//.test(doi)) doi = doi.replace(/v\d+(?:\.full|\.abstract|\.supplementary-material)?(?:\.pdf)?(?:\+html)?$/i, '');
    return U.cleanDoi(doi);
  }

  /** Find DOIs and PubMed IDs in a shared link, a pasted citation, or a bare identifier. */
  function findIdentifiers(text) {
    var out = { dois: [], pmids: [], urls: [] };
    var s = String(text || '');
    if (!s.trim()) return out;
    var m, re;
    re = /https?:\/\/[^\s<>"']+/g;
    while ((m = re.exec(s))) out.urls.push(m[0].replace(/[.,;)\]]+$/, ''));
    re = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/(?:m\/)?pubmed\/|europepmc\.org\/(?:abstract|article)\/MED\/)(\d{1,9})\b/gi;
    while ((m = re.exec(s))) pushUnique(out.pmids, m[1]);
    re = /\bPMID\s*:?\s*(\d{1,9})\b/gi;
    while ((m = re.exec(s))) pushUnique(out.pmids, m[1]);
    out.urls.forEach(function (url) {
      var decoded = url;
      try { decoded = decodeURIComponent(url); } catch (e) { /* keep */ }
      var a = /arxiv\.org\/(?:abs|pdf|html)\/((?:\d{4}\.\d{4,5})|(?:[a-z-]+(?:\.[A-Z]{2})?\/\d{7}))/i.exec(decoded);
      if (a) { pushUnique(out.dois, '10.48550/arXiv.' + a[1]); return; }
      var q = /[?&](?:doi|id|DOI)=(10\.\d{4,9}\/[^&#\s"<>]+)/.exec(decoded);
      if (q) { var qd = tidyUrlDoi(q[1]); if (qd) pushUnique(out.dois, qd); return; }
      var d = /10\.\d{4,9}\/[^\s"<>]+/.exec(decoded);
      if (d) { var td = tidyUrlDoi(d[0]); if (td) pushUnique(out.dois, td); return; }
      var nat = /nature\.com\/articles\/([a-z0-9][a-z0-9._-]+)/i.exec(decoded);
      if (nat) { pushUnique(out.dois, '10.1038/' + nat[1].replace(/\.pdf$/i, '')); return; }
      var el = /elifesciences\.org\/(?:articles|reviewed-preprints)\/(\d+)/i.exec(decoded);
      if (el) pushUnique(out.dois, '10.7554/eLife.' + el[1]);
    });
    var bare = s.replace(/https?:\/\/[^\s<>"']+/g, ' ');
    re = /\b10\.\d{4,9}\/[^\s"<>]+/g;
    while ((m = re.exec(bare))) { var cd = U.cleanDoi(m[0]); if (cd) pushUnique(out.dois, cd); }
    m = /\barxiv:\s*(\d{4}\.\d{4,5})(?:v\d+)?\b/i.exec(bare);
    if (m) pushUnique(out.dois, '10.48550/arXiv.' + m[1]);
    if (!out.dois.length && !out.pmids.length && /^\s*\d{5,9}\s*$/.test(s)) out.pmids.push(s.trim());
    return out;
  }

  TESS.parsers = {
    tex: tex, parseBibtex: parseBibtex, parseRis: parseRis, parseEndnote: parseEndnote, parseMedline: parseMedline,
    parseCsl: parseCsl, cslToRef: cslToRef, detectFormat: detectFormat, parseAny: parseAny,
    findIdentifiers: findIdentifiers, FORMAT_LABEL: FORMAT_LABEL
  };
})(typeof window !== 'undefined' ? window : global);

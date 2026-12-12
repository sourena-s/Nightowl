/* Tesseract - the reference record: cleaning, names, merging, keys, plain-text citation. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util;

  var TYPES = [
    { id: 'article', label: 'Journal article' },
    { id: 'preprint', label: 'Preprint' },
    { id: 'book', label: 'Book' },
    { id: 'chapter', label: 'Book chapter' },
    { id: 'conference', label: 'Conference paper' },
    { id: 'thesis', label: 'Thesis' },
    { id: 'report', label: 'Report' },
    { id: 'web', label: 'Web page' },
    { id: 'dataset', label: 'Dataset' },
    { id: 'software', label: 'Software' },
    { id: 'patent', label: 'Patent' },
    { id: 'misc', label: 'Other' }
  ];
  var TYPE_LABEL = {};
  TYPES.forEach(function (t) { TYPE_LABEL[t.id] = t.label; });

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------------------------------------------------------------- names

  var CORPORATE_RE = /\b(?:universit|institut|organi[sz]ation|associat|societ|group|consorti|committee|team\b|cent(?:er|re)\b|department|agency|council|network|project|collaborat|foundation|compan|incorporated|ministry|commission|academy|college|hospital|laborator|initiative|program|task force|working|panel\b|bureau|authorit|federation|alliance|union\b|nations|government|national|international|world|european|american|royal|investigators|registry|members\b|study\b|trial\b)/i;
  var SUFFIX_RE = /^(?:jr|sr|ii|iii|iv|2nd|3rd)\.?$/i;
  var INITIALS_RE = /^(?:[A-Z]\.?-?){1,4}$/;

  function looksCorporate(s) {
    return CORPORATE_RE.test(s) || /\d/.test(s) || s.split(' ').length > 5;
  }

  function startsLower(w) {
    var c = w.charAt(0);
    return c !== c.toUpperCase() && c === c.toLowerCase();
  }

  /**
   * Bring one author name to "Family, Given" where that is safe; otherwise keep it as written.
   * invertPlain: the source uses BibTeX rules, where "Given von Family" without a comma is well defined.
   */
  function normalizeName(raw, invertPlain) {
    var s = U.cleanLine(raw).replace(/\s*,\s*/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '');
    if (!s) return '';
    var parts, words, last;
    if (s.indexOf(', ') >= 0) {
      parts = s.split(', ').filter(function (p) { return p; });
      if (parts.length === 1) return parts[0];
      if (parts.length === 2) {
        if (SUFFIX_RE.test(parts[1])) return parts[0] + ' ' + parts[1];
        return parts[0] + ', ' + parts[1];
      }
      if (SUFFIX_RE.test(parts[1])) return parts[0] + ', ' + parts.slice(2).join(' ') + ' ' + parts[1];
      last = parts[parts.length - 1];
      if (SUFFIX_RE.test(last)) return parts[0] + ', ' + parts.slice(1, -1).join(' ') + ' ' + last;
      return parts[0] + ', ' + parts.slice(1).join(' ');
    }
    words = s.split(' ');
    if (words.length === 1) return s;
    last = words[words.length - 1];
    if (looksCorporate(SUFFIX_RE.test(last) ? words.slice(0, -1).join(' ') : s)) return s;
    if (!invertPlain) {
      // PubMed / Vancouver style: "LeCun Y", "Smith JA", "King ML Jr"
      if (words.length >= 3 && SUFFIX_RE.test(last) && INITIALS_RE.test(words[words.length - 2]) && /[a-z]/.test(words[0])) {
        return words.slice(0, -2).join(' ') + ', ' + words[words.length - 2] + ' ' + last;
      }
      if (INITIALS_RE.test(last) && /[a-z]/.test(words[0]) && !SUFFIX_RE.test(last)) {
        return words.slice(0, -1).join(' ') + ', ' + last;
      }
      return s;
    }
    // BibTeX "Given von Family": the family name starts at the first lower-case word, else it is the last word.
    var firstLower = -1, i;
    for (i = 0; i < words.length - 1; i++) {
      if (startsLower(words[i])) { firstLower = i; break; }
    }
    if (firstLower === 0) return s;
    if (firstLower < 0) firstLower = words.length - 1;
    if (firstLower > 0 && SUFFIX_RE.test(last) && firstLower === words.length - 1 && words.length >= 3) {
      return words[words.length - 2] + ', ' + words.slice(0, -2).join(' ') + ' ' + last;
    }
    return words.slice(firstLower).join(' ') + ', ' + words.slice(0, firstLower).join(' ');
  }

  function nameParts(name) {
    var i = name.indexOf(', ');
    if (i < 0) return { family: name, given: '', literal: true };
    return { family: name.slice(0, i), given: name.slice(i + 2), literal: false };
  }

  function initialsOf(given) {
    given = given.replace(/\s+(?:jr|sr|ii|iii|iv|2nd|3rd)\.?$/i, '').trim();
    if (!given) return '';
    if (/^[A-Z]{1,4}$/.test(given)) return given;
    var out = '';
    given.split(/[\s.]+/).forEach(function (w) {
      w.split('-').forEach(function (p) {
        if (p) out += p.charAt(0).toUpperCase();
      });
    });
    return out;
  }

  /** "LeCun, Yann" -> "LeCun Y" (names without a comma are returned untouched). */
  function shortName(name) {
    var p = nameParts(name);
    if (p.literal) return p.family;
    var ini = initialsOf(p.given);
    return ini ? p.family + ' ' + ini : p.family;
  }

  function authorsLine(authors, max) {
    if (!authors || !authors.length) return '';
    max = max || 3;
    var shown = authors.slice(0, authors.length > max ? max : authors.length).map(shortName).join(', ');
    return authors.length > max ? shown + ', et al.' : shown;
  }

  function cleanNames(list, invertPlain) {
    if (!list) return [];
    if (typeof list === 'string') list = list.split(/\n|;/);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var nm = normalizeName(list[i], invertPlain);
      if (nm && !/^(?:others|et al\.?|and others)$/i.test(nm)) out.push(nm);
    }
    return U.uniq(out);
  }

  // ---------------------------------------------------------------- record cleaning

  var SMALL_WORDS = { of: 1, the: 1, and: 1, 'in': 1, on: 1, 'for': 1, to: 1, a: 1, an: 1, de: 1, la: 1, le: 1, des: 1, du: 1, der: 1, die: 1, das: 1, und: 1, et: 1, en: 1, y: 1, e: 1, di: 1, del: 1, von: 1, van: 1, 'f\u00fcr': 1, zur: 1, 'with': 1, at: 1, by: 1, from: 1 };

  var KEEP_LOWER = { npj: 1 };

  /**
   * Journal names arrive in sentence case from several sources ("nature", "Nature communications",
   * "The New England journal of medicine"). Capitalise plain lower-case words; never touch words
   * that already carry capitals (eLife, mBio, bioRxiv) or the small joining words.
   */
  function journalCase(s) {
    s = U.cleanLine(U.stripTags(s));
    if (!s || /rxiv/i.test(s)) return s;
    return s.split(' ').map(function (w, i) {
      if (w !== w.toLowerCase() || has(KEEP_LOWER, w)) return w;
      if (i > 0 && has(SMALL_WORDS, w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  /** A journal's name without a preprint server's host: "bioRxiv (Cold Spring Harbor Laboratory)" -> "bioRxiv". */
  function cleanJournal(s) {
    var t = String(s || '');
    if (!/cold spring harbor/i.test(t) || !/(bio|med)rxiv/i.test(t)) return t;
    return t.replace(/\s*[(\[]\s*cold spring harbor laborator(y|ies)\s*[)\]]/ig, '')
      .replace(/^\s*cold spring harbor laborator(y|ies)\s*[-:,]?\s*/i, '').replace(/\s*[-:,]?\s*cold spring harbor laborator(y|ies)\s*$/i, '').trim();
  }

  function cleanContainer(s, type) {
    s = cleanJournal(s);
    if (type === 'article' || type === 'preprint') return journalCase(s);
    return U.cleanLine(U.stripTags(s));
  }

  // the store tells the model each keyword's main name (aliases): TESS.store.mainOf, read when a paper is cleaned
  function mainTags(list) {
    var main = TESS.store && TESS.store.mainOf, out = [], seen = {};
    list.forEach(function (t) {
      var m = t;
      if (main) { try { m = main(t) || t; } catch (e) { m = t; } }
      var k = String(m).toLowerCase();
      if (!seen[k]) { seen[k] = 1; out.push(m); }
    });
    return out;
  }

  function cleanList(list, splitter) {
    if (!list) return [];
    if (typeof list === 'string') list = list.split(splitter || /\n|;/);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var v = U.cleanLine(list[i]).replace(/^[,;.\s]+|[,;\s]+$/g, '');
      if (v) out.push(v);
    }
    return U.uniq(out);
  }

  function validType(t) { return has(TYPE_LABEL, t) ? t : ''; }

  function cleanUrl(s) {
    s = U.cleanLine(s).split(' ')[0] || '';
    if (/^www\./i.test(s)) s = 'https://' + s;
    return /^https?:\/\/[^\s]+\.[^\s]+/i.test(s) ? s : '';
  }

  var ARXIV_RE = /arxiv[:\s]+((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)/i;

  /** Turn whatever a parser or a form produced into a clean, complete record. */
  function normalizeRef(raw) {
    raw = raw || {};
    var r = {};
    r.type = validType(raw.type) || 'article';
    r.title = U.cleanLine(U.stripTags(raw.title)).replace(/^["\u201c]([^"\u201c\u201d]+)["\u201d]$/, '$1');
    r.authors = cleanNames(raw.authors);
    r.editors = cleanNames(raw.editors);
    r.date = U.cleanDate(raw.date);
    var y = raw.year;
    r.year = (typeof y === 'number' && y > 0 && y < 3000) ? Math.floor(y) : (U.extractYear(y) || U.extractYear(r.date) || null);
    r.journal = cleanContainer(raw.journal, r.type);
    r.journalAbbr = U.cleanLine(raw.journalAbbr);
    if (U.fold(r.journalAbbr) === U.fold(r.journal)) r.journalAbbr = '';
    r.volume = U.cleanLine(raw.volume);
    r.issue = U.cleanLine(raw.issue);
    r.pages = U.cleanPages(raw.pages);
    r.publisher = U.cleanLine(raw.publisher);
    r.place = U.cleanLine(raw.place);
    r.doi = U.cleanDoi(raw.doi);
    var pm = /(\d{1,9})/.exec(U.cleanLine(raw.pmid));
    r.pmid = pm ? pm[1] : '';
    var pmc = /PMC\s*(\d+)/i.exec(U.cleanLine(raw.pmcid));
    r.pmcid = pmc ? 'PMC' + pmc[1] : '';
    r.isbn = U.cleanLine(raw.isbn);
    r.issn = U.cleanLine(raw.issn);
    r.url = cleanUrl(raw.url);
    r.preprint = U.cleanDoi(raw.preprint) || cleanUrl(raw.preprint);
    r.abstract = U.clean(U.stripTags(raw.abstract)).replace(/^abstract[:.\s]+/i, '');
    r.keywords = cleanList(raw.keywords);
    // a keyword by its main name (an alias, such as AD, becomes Alzheimer's disease), once
    r.tags = mainTags(cleanList(raw.tags, /\n|;|,/));
    r.language = U.cleanLine(raw.language);
    r.notes = U.clean(raw.notes);
    r.citekey = U.cleanLine(raw.citekey).replace(/\s+/g, '');
    r.source = U.cleanLine(raw.source);

    if (!r.doi && r.url) {
      var fromUrl = /doi\.org\/(10\.\S+)$/i.exec(r.url);
      if (fromUrl) r.doi = U.cleanDoi(fromUrl[1]);
    }
    if (r.doi && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(r.url)) r.url = '';
    var arx = ARXIV_RE.exec(r.journal + ' ' + r.notes);
    if (arx && !r.url) r.url = 'https://arxiv.org/abs/' + arx[1];
    if (r.type === 'article' && /(?:^|\s)(?:arxiv|biorxiv|medrxiv|chemrxiv|research square|preprints\.org|ssrn)(?:\s|$|:)/i.test(r.journal + ' ' + r.publisher)) {
      r.type = 'preprint';
    }
    return r;
  }

  function isEmptyRef(r) {
    return !r.title && !r.authors.length && !r.doi && !r.pmid && !r.url;
  }

  var SCALARS = ['title', 'date', 'journal', 'journalAbbr', 'volume', 'issue', 'pages', 'publisher', 'place', 'doi', 'pmid', 'pmcid', 'isbn', 'issn', 'url', 'preprint', 'abstract', 'language', 'citekey'];

  /** Fill gaps in an existing record from a second copy of the same reference. Never overwrites. */
  function mergeRefs(existing, incoming) {
    var out = {}, changed = [], k;
    for (k in existing) if (has(existing, k)) out[k] = existing[k];
    SCALARS.forEach(function (f) {
      if (!out[f] && incoming[f]) { out[f] = incoming[f]; changed.push(f); }
    });
    if (!out.year && incoming.year) { out.year = incoming.year; changed.push('year'); }
    if ((!out.authors || !out.authors.length) && incoming.authors && incoming.authors.length) { out.authors = incoming.authors.slice(); changed.push('authors'); }
    if ((!out.editors || !out.editors.length) && incoming.editors && incoming.editors.length) { out.editors = incoming.editors.slice(); changed.push('editors'); }
    var kw = U.uniq((out.keywords || []).concat(incoming.keywords || []));
    if (kw.length !== (out.keywords || []).length) { out.keywords = kw; changed.push('keywords'); }
    var tg = U.uniq((out.tags || []).concat(incoming.tags || []));
    if (tg.length !== (out.tags || []).length) { out.tags = tg; changed.push('tags'); }
    if (incoming.notes && U.fold(out.notes || '').indexOf(U.fold(incoming.notes)) < 0) {
      out.notes = out.notes ? out.notes + '\n' + incoming.notes : incoming.notes;
      changed.push('notes');
    }
    if ((out.type === 'misc' || !out.type) && incoming.type && incoming.type !== 'misc') { out.type = incoming.type; changed.push('type'); }
    return { ref: out, changed: changed };
  }

  // ---------------------------------------------------------------- derived keys

  function searchText(r) {
    var parts = [
      r.title,
      (r.authors || []).join(' ').replace(/,/g, ''),
      (r.editors || []).join(' ').replace(/,/g, ''),
      r.journal, r.journalAbbr, r.year || '',
      (r.keywords || []).join(' ; '), (r.tags || []).join(' ; '),
      r.doi, r.pmid, r.pmcid, r.publisher, r.citekey, r.isbn,
      TYPE_LABEL[r.type] || '',
      r.notes, r.abstract
    ];
    return U.fold(parts.filter(function (p) { return p !== '' && p !== null && p !== undefined; }).join(' \u2022 '));
  }

  function sortAuthor(r) {
    var first = (r.authors && r.authors[0]) || (r.editors && r.editors[0]) || '';
    return U.fold(first.replace(/,/g, ''));
  }

  var KEY_STOP = { a: 1, an: 1, the: 1, on: 1, of: 1, 'in': 1, 'for': 1, and: 1, to: 1, 'with': 1, from: 1, by: 1, at: 1, is: 1, are: 1, de: 1, la: 1, le: 1, der: 1, die: 1, das: 1, el: 1, un: 1, une: 1 };

  function makeCiteKey(r) {
    var fam = '';
    if (r.authors && r.authors.length) {
      fam = U.fold(nameParts(r.authors[0]).family).replace(/[^a-z0-9]/g, '');
      if (nameParts(r.authors[0]).literal) fam = U.fold(r.authors[0]).split(' ')[0].replace(/[^a-z0-9]/g, '');
    }
    var word = '';
    var words = U.fold(r.title).split(/[^a-z0-9]+/);
    for (var i = 0; i < words.length; i++) {
      if (words[i] && !has(KEY_STOP, words[i])) { word = words[i]; break; }
    }
    var key = fam + (r.year || '') + word;
    return key || 'ref';
  }

  // ---------------------------------------------------------------- display helpers

  function endSentence(s) {
    if (!s) return '';
    return /[.?!]$/.test(s) ? s : s + '.';
  }

  /** One-line source description: "Nature 521(7553):436-444". */
  function sourceLine(r) {
    var s = r.journalAbbr && r.journal && r.journal.length > 38 ? r.journalAbbr : (r.journal || r.journalAbbr || '');
    if (r.type === 'book' || r.type === 'thesis' || r.type === 'report') s = s || r.publisher || '';
    var loc = '';
    if (r.volume) loc += r.volume;
    if (r.issue) loc += '(' + r.issue + ')';
    if (r.pages) loc += (loc ? ':' : '') + r.pages;
    if (loc) s += (s ? ' ' : '') + loc;
    return s;
  }

  /** Compact plain-text citation in the NLM / Vancouver manner. */
  function formatCitation(r) {
    var out = [];
    var au = r.authors || [];
    if (au.length) {
      out.push(endSentence(au.slice(0, 6).map(shortName).join(', ') + (au.length > 6 ? ', et al' : '')));
    } else if (r.editors && r.editors.length) {
      out.push(r.editors.slice(0, 6).map(shortName).join(', ') + (r.editors.length > 6 ? ', et al' : '') + ', editor' + (r.editors.length > 1 ? 's.' : '.'));
    }
    if (r.title) out.push(endSentence(r.title));
    var tail = '';
    if (r.type === 'book' || r.type === 'thesis' || r.type === 'report') {
      var pub = [r.place, r.publisher].filter(function (x) { return x; }).join(': ');
      tail = [pub, r.year || ''].filter(function (x) { return x; }).join('; ');
      if (tail) out.push(endSentence(tail));
    } else if (r.type === 'chapter' || r.type === 'conference') {
      var inPart = '';
      if (r.journal) {
        inPart = 'In: ';
        if (r.authors && r.authors.length && r.editors && r.editors.length) {
          inPart += r.editors.slice(0, 3).map(shortName).join(', ') + (r.editors.length > 3 ? ', et al' : '') + ', editor' + (r.editors.length > 1 ? 's. ' : '. ');
        }
        inPart += endSentence(r.journal);
        out.push(inPart);
      }
      var pub2 = [r.place, r.publisher].filter(function (x) { return x; }).join(': ');
      tail = [pub2, r.year || ''].filter(function (x) { return x; }).join('; ');
      if (r.pages) tail += (tail ? '. ' : '') + 'p. ' + r.pages;
      if (tail) out.push(endSentence(tail));
    } else {
      var j = r.journalAbbr || r.journal || '';
      if (j) out.push(endSentence(j));
      var loc = r.year ? String(r.year) : '';
      if (r.volume || r.issue || r.pages) {
        loc += ';' + (r.volume || '') + (r.issue ? '(' + r.issue + ')' : '') + (r.pages ? ':' + r.pages : '');
      }
      if (loc) out.push(endSentence(loc));
    }
    if (r.doi) out.push('doi:' + r.doi);
    else if (r.url) out.push(r.url);
    if (r.pmid) out.push('PMID: ' + r.pmid);
    return out.join(' ');
  }

  function bestUrl(r) {
    if (r.doi) return 'https://doi.org/' + encodeURI(r.doi).replace(/#/g, '%23').replace(/\?/g, '%3F');
    if (r.url) return r.url;
    if (r.pmid) return 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/';
    if (r.pmcid) return 'https://pmc.ncbi.nlm.nih.gov/articles/' + r.pmcid + '/';
    return '';
  }

  /** File name offered to PDF viewers and share targets: "LeCun 2015 - Deep learning.pdf". */
  function pdfDisplayName(r) {
    var fam = r.authors && r.authors.length ? nameParts(r.authors[0]).family : '';
    var base = [fam, r.year || ''].filter(function (x) { return x; }).join(' ');
    var title = (r.title || '').slice(0, 70);
    var name = [base, title].filter(function (x) { return x; }).join(' - ') || 'article';
    name = name.replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '');
    return (name || 'article') + '.pdf';
  }

  TESS.model = {
    cleanJournal: cleanJournal,
    TYPES: TYPES, TYPE_LABEL: TYPE_LABEL,
    normalizeName: normalizeName, nameParts: nameParts, shortName: shortName, authorsLine: authorsLine, cleanNames: cleanNames,
    normalizeRef: normalizeRef, isEmptyRef: isEmptyRef, mergeRefs: mergeRefs,
    searchText: searchText, sortAuthor: sortAuthor, makeCiteKey: makeCiteKey,
    sourceLine: sourceLine, formatCitation: formatCitation, bestUrl: bestUrl, pdfDisplayName: pdfDisplayName,
    journalCase: journalCase, looksCorporate: looksCorporate
  };
})(typeof window !== 'undefined' ? window : global);

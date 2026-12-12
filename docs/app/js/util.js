/* Tesseract - small shared helpers. Plain ES2015, no dependencies. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};

  var FOLD_MAP = {
    '\u00df': 'ss', '\u00e6': 'ae', '\u00c6': 'ae', '\u0153': 'oe', '\u0152': 'oe',
    '\u00f8': 'o', '\u00d8': 'o', '\u0111': 'd', '\u0110': 'd', '\u00f0': 'd', '\u00d0': 'd',
    '\u0142': 'l', '\u0141': 'l', '\u00fe': 'th', '\u00de': 'th', '\u0131': 'i',
    '\u0127': 'h', '\u0126': 'h', '\u0167': 't', '\u0166': 't'
  };
  var FOLD_RE = /[\u00df\u00e6\u00c6\u0153\u0152\u00f8\u00d8\u0111\u0110\u00f0\u00d0\u0142\u0141\u00fe\u00de\u0131\u0127\u0126\u0167\u0166]/g;

  /** Lower-case, strip accents, unify dashes and quotes, collapse whitespace. Used for search and sorting. */
  // short texts (keywords, names, journals) are folded thousands of times while drawing: each is worked out once
  // and remembered (up to 40000, then the memory starts afresh); long texts (titles, abstracts) are not kept
  var foldMemo = Object.create(null), foldCount = 0;
  function fold(s) {
    if (s === null || s === undefined) return '';
    s = String(s);
    if (s.length > 160) return foldNow(s);
    var got = foldMemo[s];
    if (got !== undefined) return got;
    if (foldCount >= 40000) { foldMemo = Object.create(null); foldCount = 0; }
    foldCount++;
    return (foldMemo[s] = foldNow(s));
  }
  function foldNow(s) {
    if (s.normalize) {
      try { s = s.normalize('NFKD'); } catch (e) { /* keep as is */ }
    }
    s = s.replace(/[\u0300-\u036f]/g, '');
    s = s.replace(FOLD_RE, function (c) { return FOLD_MAP[c]; });
    s = s.replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, '-');
    s = s.replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"');
    return s.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /** Letters and digits only: a key for spotting the same title written slightly differently. */
  function titleKey(s) {
    return fold(s).replace(/[\s\u00a0-\u00bf\u2000-\u206f\u2e00-\u2e7f\u3000-\u303f!-\/:-@\[-`{-~]/g, '');
  }

  function clean(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  }

  /** Single-line version of clean(). */
  function cleanLine(s) {
    return clean(s).replace(/\s+/g, ' ');
  }

  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', deg: '\u00b0', plusmn: '\u00b1', times: '\u00d7', micro: '\u00b5', alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3', delta: '\u03b4', kappa: '\u03ba', lambda: '\u03bb', mu: '\u03bc', le: '\u2264', ge: '\u2265' };

  function decodeEntities(s) {
    if (!s || s.indexOf('&') < 0) return s || '';
    return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, function (m, code) {
      if (code.charAt(0) === '#') {
        var n = (code.charAt(1) === 'x' || code.charAt(1) === 'X') ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        if (!(n > 0) || n > 0x10ffff) return m;
        try { return String.fromCodePoint(n); } catch (e) { return m; }
      }
      return Object.prototype.hasOwnProperty.call(ENTITIES, code) ? ENTITIES[code] : m;
    });
  }

  /** Remove HTML / JATS markup (publisher abstracts often carry it) and decode entities. */
  function stripTags(s) {
    if (!s) return '';
    s = String(s);
    if (s.indexOf('<') >= 0) {
      s = s.replace(/<\s*(?:jats:)?title[^>]*>([\s\S]*?)<\s*\/\s*(?:jats:)?title\s*>/gi, function (m, t) {
        var label = t.replace(/<[^>]*>/g, '').trim();
        if (!label || /^abstract$/i.test(label)) return '';
        return label + (/[:.]$/.test(label) ? ' ' : ': ');
      });
      s = s.replace(/<\s*br\s*\/?\s*>/gi, '\n').replace(/<\s*\/\s*(?:jats:)?(?:p|sec|div|li)\s*>/gi, '\n');
      // Only things shaped like real tags (name, then nothing or attr="value" pairs), so "a < b and c > d" survives.
      s = s.replace(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))*\s*\/?>/g, '');
    }
    return decodeEntities(s);
  }

  var DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>|^`\\]+)/;

  function trimDoiTail(d) {
    d = d.replace(/[.,;:'"\u2019\u201d]+$/, '');
    // an unbalanced closing bracket at the end belongs to the surrounding text, not the DOI
    var pairs = { ')': '(', ']': '[', '}': '{' };
    var changed = true;
    while (changed && d.length) {
      changed = false;
      var last = d.charAt(d.length - 1);
      if (pairs[last]) {
        var open = d.split(pairs[last]).length - 1;
        var close = d.split(last).length - 1;
        if (close > open) { d = d.slice(0, -1).replace(/[.,;:]+$/, ''); changed = true; }
      }
    }
    return d;
  }

  /** Normalise anything DOI-like ("doi:10.x/y", "https://doi.org/10.x/y", "10.x/y.") to the bare DOI, or ''. */
  function cleanDoi(s) {
    s = cleanLine(s);
    if (!s) return '';
    try { if (/%[0-9a-fA-F]{2}/.test(s)) s = decodeURIComponent(s); } catch (e) { /* leave encoded */ }
    var m = DOI_RE.exec(s);
    if (!m) return '';
    return trimDoiTail(m[1]);
  }

  function extractYear(s) {
    var m = /(?:^|[^0-9])(1[5-9]\d\d|20\d\d)(?![0-9])/.exec(' ' + (s === null || s === undefined ? '' : String(s)));
    return m ? parseInt(m[1], 10) : null;
  }

  function uniq(list) {
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var k = fold(list[i]);
      if (!k || seen[k]) continue;
      seen[k] = true;
      out.push(list[i]);
    }
    return out;
  }

  /** Expand abbreviated page ranges ("436-44" -> "436-444") and unify the dash. */
  function cleanPages(s) {
    s = cleanLine(s).replace(/\s*[\u2010-\u2015\u2212]+\s*/g, '-').replace(/\s*-{1,3}\s*/g, '-');
    var m = /^(\d+)-(\d+)$/.exec(s);
    if (m && m[2].length < m[1].length) {
      var full = m[1].slice(0, m[1].length - m[2].length) + m[2];
      if (parseInt(full, 10) >= parseInt(m[1], 10)) s = m[1] + '-' + full;
    }
    return s;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
    january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };

  /** Best-effort ISO date (YYYY, YYYY-MM or YYYY-MM-DD) from the many spellings exports use. */
  function cleanDate(s) {
    s = cleanLine(s);
    if (!s) return '';
    var m = /^(\d{4})[-\/.](\d{1,2})(?:[-\/.](\d{1,2}))?/.exec(s);
    if (m) {
      var mo = parseInt(m[2], 10), d = m[3] ? parseInt(m[3], 10) : 0;
      if (mo >= 1 && mo <= 12) return m[1] + '-' + pad2(mo) + (d >= 1 && d <= 31 ? '-' + pad2(d) : '');
      return m[1];
    }
    m = /^(\d{4})\s+([A-Za-z]{3,9})\.?(?:[\s-]+(\d{1,2})(?!\d))?/.exec(s);
    if (m && MONTHS[m[2].toLowerCase()]) {
      return m[1] + '-' + pad2(MONTHS[m[2].toLowerCase()]) + (m[3] ? '-' + pad2(parseInt(m[3], 10)) : '');
    }
    m = /^(?:(\d{1,2})\s+)?([A-Za-z]{3,9})\.?,?\s+(?:(\d{1,2}),?\s+)?(\d{4})\b/.exec(s);
    if (m && MONTHS[m[2].toLowerCase()]) {
      var day = m[1] || m[3];
      return m[4] + '-' + pad2(MONTHS[m[2].toLowerCase()]) + (day ? '-' + pad2(parseInt(day, 10)) : '');
    }
    var y = extractYear(s);
    return y ? String(y) : '';
  }

  function formatBytes(n) {
    if (!(n > 0)) return '0 KB';
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  }

  function formatDay(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getDate() + ' ' + names[d.getMonth()] + ' ' + d.getFullYear();
  }

  function isoDay(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /**
   * A keyword or Concept starting with a capital letter: "microglia" -> "Microglia", "tau, sleep" -> "Tau, Sleep",
   * "@memory" -> "@Memory". A word with a capital after its first letter keeps its own (mRNA, miRNA, lncRNA, fMRI,
   * iPSC, scRNA-seq), and so do a lower-case letter before a digit (p53, n-3) and p-tau; x-ray is X-ray.
   */
  function capital(text) {
    return String(text === null || text === undefined ? '' : text).replace(/(^|,\s*|@)([a-z\u00e0-\u00f6\u00f8-\u00fe])([^\s,]*)/g, function (all, before, c, rest) {
      var word = /^[^\s-]*/.exec(rest)[0];
      if (/[A-Z]/.test(word) || /^-?[0-9]/.test(rest) || (c === 'p' && rest.charAt(0) === '-')) return all;
      return before + c.toUpperCase() + rest;
    });
  }

  TESS.util = {
    capital: capital, fold: fold, titleKey: titleKey, clean: clean, cleanLine: cleanLine, stripTags: stripTags, decodeEntities: decodeEntities,
    cleanDoi: cleanDoi, extractYear: extractYear, uniq: uniq, cleanPages: cleanPages, cleanDate: cleanDate,
    formatBytes: formatBytes, formatDay: formatDay, isoDay: isoDay, MONTHS: MONTHS, pad2: pad2
  };
})(typeof window !== 'undefined' ? window : global);

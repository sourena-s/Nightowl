/*
 * Tesseract - the reading logic: which new papers of a journal or an author come to the Public library.
 *
 * A logic is a list of groups; a paper comes through when any one group matches its title or abstract (OR). A group
 * is parts separated by commas, all of which must appear (AND). A part is a keyword, or "@name" for a Concept: a named
 * set of keywords, any one of which will do. So {a, @C} with C = {c1, c2} is a AND (c1 OR c2), the same papers as every
 * combination {a, c1} OR {a, c2}, without listing them.
 *
 * Keywords match whole words at their start (tau is not taurine), British and American spellings alike (ageing and
 * aging, tumour and tumor, haemorrhage and hemorrhage, organise and organize), with or without hyphens and accents.
 * Keep in step with Logic.java, which does the same on the phone; web-tests/fixtures/logic-cases.txt tests both.
 */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};

  // British ae / oe, only in the stems that have them (not "does", "ape" or "aerobic")
  var AE_OE = [['aem', 'em'], ['aesth', 'esth'], ['paed', 'ped'], ['aetiol', 'etiol'], ['gynaec', 'gynec'], ['faec', 'fec'], ['caes', 'ces'],
    ['palaeo', 'paleo'], ['archaeo', 'archeo'], ['oedem', 'edem'], ['oestr', 'estr'], ['oesoph', 'esoph'], ['foet', 'fet'], ['coeli', 'celi'],
    ['rrhoe', 'rrhe'], ['amoeb', 'ameb'], ['pnoe', 'pne'], ['manoeuv', 'maneuv'], ['homoeo', 'homeo']];

  /** One word in its American spelling, plurals in -ies and -ses as their singular (the same rules in Logic.java). */
  function canonWord(w) {
    w = w.replace(/^ageing/, 'aging').replace(/^grey/, 'gray').replace(/^programme/, 'program').replace(/^aluminium/, 'aluminum')
      .replace(/^mould/, 'mold').replace(/^sulph/, 'sulf');
    for (var i = 0; i < AE_OE.length; i++) if (w.indexOf(AE_OE[i][0]) >= 0) w = w.split(AE_OE[i][0]).join(AE_OE[i][1]);
    w = w.replace(/^([a-z]{2,})our([a-z]*)$/, '$1or$2');
    w = w.replace(/^([a-z]{3,}[aeiouy])ses$/, '$1sis');
    w = w.replace(/^([a-z]{3,}[^aeiou])ies$/, '$1y');
    w = w.replace(/ys(e|es|ed|ing|er|ers)$/, 'yz$1');
    w = w.replace(/^([a-z]{2,})is(e|es|ed|ing|ings|ation|ations|ational|ationally|able|ability|er|ers)$/, '$1iz$2');
    w = w.replace(/([aeiou])ll(ed|ing|er|ers)$/, '$1l$2');
    w = w.replace(/([a-z])(t|b)re(s|d)?$/, '$1$2er$3').replace(/vre(s|d)?$/, 'ver$1');
    w = w.replace(/ogue(s)?$/, 'og$1');
    w = w.replace(/^(de|of)fence(s)?$/, '$1fense$2').replace(/^licence(s|d)?$/, 'license$1');
    return w;
  }

  // Greek letters by name, so "A\u03b2" is "abeta" and "\u03b1-synuclein" is "alpha synuclein" (not dropped)
  var GREEK = { '\u03b1': 'alpha', '\u03b2': 'beta', '\u03b3': 'gamma', '\u03b4': 'delta', '\u03b5': 'epsilon', '\u03b6': 'zeta', '\u03b7': 'eta',
    '\u03b8': 'theta', '\u03b9': 'iota', '\u03ba': 'kappa', '\u03bb': 'lambda', '\u03bc': 'mu', '\u03bd': 'nu', '\u03be': 'xi', '\u03bf': 'omicron',
    '\u03c0': 'pi', '\u03c1': 'rho', '\u03c2': 'sigma', '\u03c3': 'sigma', '\u03c4': 'tau', '\u03c5': 'upsilon', '\u03c6': 'phi', '\u03c7': 'chi',
    '\u03c8': 'psi', '\u03c9': 'omega', '\u03d0': 'beta', '\u03d1': 'theta', '\u03d5': 'phi', '\u03f5': 'epsilon' };

  /** Lower case, no accents, no possessive 's, words separated by single spaces, each in its American spelling. */
  function canonWords(s) {
    var t = String(s || '').normalize ? String(s || '').normalize('NFKD') : String(s || '');
    t = t.replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/'s\b/g, '').replace(/'/g, '');
    t = t.replace(/[\u03b1-\u03c9\u03d0\u03d1\u03d5\u03f5]/g, function (c) { return GREEK[c] || ' '; });
    t = t.replace(/[^a-z0-9]+/g, ' ').trim();
    return t ? t.split(' ').map(canonWord) : [];
  }

  /** The text to look in: " word word " (padded, so every word has a space before and after). */
  // the same text always gives the same canonical words: a title and abstract are worked out once, not at every visit
  // of the Public library (up to 4000 kept, then the memory starts afresh)
  var canonMemo = Object.create(null), canonCount = 0;
  function canon(s) {
    s = String(s === null || s === undefined ? '' : s);
    var got = canonMemo[s];
    if (got !== undefined) return got;
    if (canonCount >= 4000) { canonMemo = Object.create(null); canonCount = 0; }
    canonCount++;
    return (canonMemo[s] = ' ' + canonWords(s).join(' ') + ' ');
  }

  var SHORT_ENDINGS = ['s', 'es', 'al', 'l', 'ic'];

  /** True when the keyword (canonical words joined by spaces) is in the text (from canon): at a word's start, ending
   *  there or carrying on (a keyword of five letters or more), or with a short ending (glia: glial, tau: taus). */
  function hasPhrase(text, kw) {
    if (!kw) return false;
    var lastWord = kw.slice(kw.lastIndexOf(' ') + 1), long = lastWord.length >= 5;
    // a longer keyword ending in e also stands for its other forms: organize, organizing, organization (mouse: mouse, mice no)
    if (long && lastWord.charAt(lastWord.length - 1) === 'e') { kw = kw.slice(0, -1); lastWord = lastWord.slice(0, -1); }
    var from = 0, needle = ' ' + kw;
    for (;;) {
      var i = text.indexOf(needle, from);
      if (i < 0) return false;
      var end = i + needle.length;
      if (text.charAt(end) === ' ') return true;
      var stop = text.indexOf(' ', end);
      var rest = text.slice(end, stop < 0 ? text.length : stop);
      if (long || SHORT_ENDINGS.indexOf(rest) >= 0) return true;
      from = i + 1;
    }
  }

  /** concepts: [{ name, words: [...] }] -> a lookup by folded name. */
  function conceptMap(concepts) {
    var map = {};
    (concepts || []).forEach(function (c) {
      if (!c || !c.name) return;
      var k = canonWords(c.name).join(' '), list = map[k] || (map[k] = []);
      (c.words || []).forEach(function (w) { if (String(w).trim() && list.indexOf(w) < 0) list.push(w); });
    });
    return map;
  }

  // a keyword's aliases (the store's: AD and Alzheimer for Alzheimer's disease) are looked for with it
  var aliasTable = null;
  function family(w) {
    var k = String(w).trim();
    var f = aliasTable && aliasTable[TESS.util && TESS.util.fold ? TESS.util.fold(k) : k.toLowerCase()];
    if (!f) return [w];
    // an alias in capitals (AD) is looked for as a whole word with its capitals, marked \u0002
    return [f.name].concat(f.aliases).map(function (x) { return x !== f.name && isAcronym(x) ? '\u0002' + String(x).trim() : x; });
  }
  /** A short name in capitals (AD, MCI, APOE4): looked for as a whole word, with these capitals. */
  function isAcronym(w) { return /^[A-Z][A-Z0-9]{1,5}$/.test(String(w).trim()); }
  /** A part's keywords: the keyword itself, or a Concept's keywords (a Concept inside a Concept counts once, one level). */
  function wordsOf(p, map) {
    var out = [];
    wordsOnly(p, map).forEach(function (w) { family(w).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); }); });
    return out;
  }
  function wordsOnly(p, map) {
    if (p.charAt(0) !== '@') return [p];
    var out = [];
    (map[canonWords(p.slice(1)).join(' ')] || []).forEach(function (w) {
      w = String(w).trim();
      if (w.charAt(0) === '@') (map[canonWords(w.slice(1)).join(' ')] || []).forEach(function (x) { x = String(x).trim(); if (x && x.charAt(0) !== '@' && out.indexOf(x) < 0) out.push(x); });
      else if (w && out.indexOf(w) < 0) out.push(w);
    });
    return out;
  }

  /**
   * A keyword's forms to look for, in canonical words: a plural keyword also finds the singular (neurons: neuron), and in
   * a phrase each word but the last may also carry an s (alzheimer disease: alzheimers disease).
   */
  function keyForms(w) {
    if (String(w).charAt(0) === '\u0002') return ['\u0001' + String(w).slice(1)];
    var words = canonWords(w);
    if (!words.length) return [];
    var last = words[words.length - 1];
    if (last.length >= 5 && /s$/.test(last) && !/(ss|us|is|os|ys)$/.test(last)) words[words.length - 1] = last.slice(0, -1);
    var out = [words.join(' ')];
    for (var i = 0; i < words.length - 1 && i < 3; i++) {
      if (words[i].length < 4 || /s$/.test(words[i])) continue;
      out.slice().forEach(function (f) { var ws = f.split(' '); ws[i] = ws[i] + 's'; out.push(ws.join(' ')); });
    }
    return out;
  }

  /** "a, @C" -> [[alternatives of a], [alternatives of C]], each alternative a keyword in canonical words. */
  function partsOf(line, map) {
    var out = [];
    String(line || '').split(',').forEach(function (p) {
      p = p.trim();
      if (!p) return;
      var alts = [];
      wordsOf(p, map).forEach(function (w) { keyForms(w).forEach(function (c) { if (c && alts.indexOf(c) < 0) alts.push(c); }); });
      out.push(alts);
    });
    return out;
  }

  /**
   * groups: the lines ("a, b" or "@Concept, c"); concepts as above. Returns { groups, matched(text) -> [indexes of the
   * groups that match], matches(text) -> bool, words(text) -> the keywords that matched, for showing them }.
   */
  /** An alternative found in the text: canonical words, or (\u0001) a short name in capitals as a whole word. */
  function found(raw, t, a) {
    if (a.charAt(0) !== '\u0001') return hasPhrase(t, a);
    var word = a.slice(1);
    // canonical text has no capitals any more: the whole word, in small letters
    if (!/[A-Z]/.test(raw)) return t.indexOf(' ' + word.toLowerCase() + ' ') >= 0;
    return new RegExp('(^|[^A-Za-z0-9])' + word + '([^A-Za-z0-9]|$)').test(raw);
  }
  function compile(groups, concepts) {
    aliasTable = TESS.store && TESS.store.aliasMap ? (function () { try { return TESS.store.aliasMap(); } catch (e) { return null; } })() : null;
    var map = conceptMap(concepts);
    var lines = (groups || []).map(function (g) { return String(g).trim(); }).filter(Boolean);
    var compiled = lines.map(function (g) { return partsOf(g, map); });
    function matched(text) {
      var t = canon(text);   // canon of a canonical text is the same text (worked out once, then remembered)
      var raw = String(text || ''), out = [];
      compiled.forEach(function (parts, gi) {
        if (!parts.length) return;
        var ok = parts.every(function (alts) { return alts.some(function (a) { return found(raw, t, a); }); });
        if (ok) out.push(gi);
      });
      return out;
    }
    return {
      groups: lines,
      empty: !compiled.some(function (p) { return p.length; }),
      matched: matched,
      matches: function (text) { return matched(text).length > 0; },
      /** What made the paper come through, as the logic says it: a keyword as typed, or a Concept as @name (not its keywords). */
      words: function (text) {
        var t = canon(text), raw = String(text || ''), out = [];
        matched(text).forEach(function (gi) {
          String(lines[gi]).split(',').forEach(function (p) {
            p = p.trim();
            if (!p) return;
            var hit = wordsOf(p, map).some(function (w) { return keyForms(w).some(function (f) { return found(raw, t, f); }); });
            if (hit && out.indexOf(p) < 0) out.push(p);
          });
        });
        return out;
      }
    };
  }

  // ---- for OpenAlex: the same logic as a search, with the British and American spelling of each word

  var BRIT_WORDS = { color: 'colour', behavior: 'behaviour', tumor: 'tumour', favor: 'favour', flavor: 'flavour', honor: 'honour', humor: 'humour',
    labor: 'labour', neighbor: 'neighbour', odor: 'odour', rumor: 'rumour', vapor: 'vapour', vigor: 'vigour', harbor: 'harbour', armor: 'armour',
    rigor: 'rigour', endeavor: 'endeavour', aging: 'ageing', gray: 'grey', program: 'programme', aluminum: 'aluminium', mold: 'mould',
    center: 'centre', liter: 'litre', meter: 'metre', fiber: 'fibre', caliber: 'calibre', theater: 'theatre', analog: 'analogue', catalog: 'catalogue',
    dialog: 'dialogue', defense: 'defence', offense: 'offence', license: 'licence', edema: 'oedema', diarrhea: 'diarrhoea' };
  var BRIT_START = [['hem', 'haem'], ['anem', 'anaem'], ['esoph', 'oesoph'], ['estr', 'oestr'], ['fet', 'foet'], ['pediat', 'paediat'],
    ['orthoped', 'orthopaed'], ['leukem', 'leukaem'], ['ischem', 'ischaem'], ['anesth', 'anaesth'], ['gynec', 'gynaec'], ['celiac', 'coeliac'], ['sulf', 'sulph']];

  /** The British spelling of an American word (from canonWord), where it differs. */
  function britWord(w) {
    var m = /^(.*?)(s|ed|ing)?$/.exec(w), stem = m[1], end = m[2] || '';
    if (BRIT_WORDS[w]) return BRIT_WORDS[w];
    if (BRIT_WORDS[stem]) return BRIT_WORDS[stem] + end;
    if (/^(hemi|hemp|hemlock|hemming|fetch|fetish|feta|fetter|fetid)/.test(w)) return w;
    for (var i = 0; i < BRIT_START.length; i++) if (w.indexOf(BRIT_START[i][0]) === 0) return BRIT_START[i][1] + w.slice(BRIT_START[i][0].length);
    var r = w.replace(/^([a-z]{2,})iz(e|es|ed|ing|ings|ation|ations|ational|ationally|able|ability|er|ers)$/, '$1is$2').replace(/yz(e|es|ed|ing|er|ers)$/, 'ys$1')
      .replace(/([aeiou])l(ed|ing|er|ers)$/, function (all, v, e) { return /(model|label|signal|travel|cancel|fuel|counsel|channel|tunnel|level)$/.test(w.slice(0, w.length - e.length)) ? v + 'll' + e : all; });
    return r;
  }

  function quoted(w) { return '"' + String(w).replace(/"/g, '') + '"'; }

  /** A keyword as typed, in each spelling: ["brain ageing", "brain aging"]. */
  function spellings(kw) {
    kw = String(kw).replace(/^\u0002/, '');
    var words = canonWords(kw), out = [];
    var typed = String(kw).trim().toLowerCase().replace(/"/g, '');
    [typed, words.join(' '), words.map(britWord).join(' ')].forEach(function (v) { if (v && out.indexOf(v) < 0) out.push(v); });
    return out;
  }

  /** The groups as an OpenAlex search: ("a" AND ("c1" OR "c2")) OR (...). Longer than OpenAlex takes: '' (all papers come, checked here). */
  function search(groups, concepts) {
    aliasTable = TESS.store && TESS.store.aliasMap ? (function () { try { return TESS.store.aliasMap(); } catch (e) { return null; } })() : aliasTable;
    var map = conceptMap(concepts);
    var q = (groups || []).map(function (g) {
      var parts = [];
      String(g).split(',').forEach(function (p) {
        p = p.trim();
        if (!p) return;
        var words = wordsOf(p, map);
        var alts = [];
        words.forEach(function (w) { spellings(w).forEach(function (v) { if (alts.indexOf(v) < 0) alts.push(v); }); });
        if (alts.length) parts.push(alts.length === 1 ? quoted(alts[0]) : '(' + alts.map(quoted).join(' OR ') + ')');
      });
      return parts.length === 1 ? parts[0] : parts.length ? '(' + parts.join(' AND ') + ')' : '';
    }).filter(Boolean).join(' OR ');
    return q.length > 3000 ? '' : q;
  }

  /** An OpenAlex abstract (an index of word positions) back to its text, in order. */
  function abstractText(inv) {
    if (!inv) return '';
    var words = [];
    Object.keys(inv).forEach(function (w) { (inv[w] || []).forEach(function (i) { words[i] = w; }); });
    return words.join(' ').replace(/\s+/g, ' ').trim();
  }

  // ---- switching a keyword between British and American spelling (for showing and renaming, not for matching)

  var ISE_KEEP = ['exercise', 'advise', 'otherwise', 'likewise', 'clockwise', 'promise', 'precise', 'concise', 'surprise', 'compromise', 'enterprise',
    'expertise', 'franchise', 'merchandise', 'premise', 'revise', 'supervise', 'televise', 'devise', 'disguise', 'raise', 'praise', 'noise', 'poise',
    'rise', 'arise', 'wise', 'paradise', 'demise', 'despise', 'chastise', 'circumcise', 'excise', 'incise', 'improvise', 'apprise', 'comprise',
    'treatise', 'reprise', 'tortoise', 'porpoise', 'turquoise', 'anise', 'valise', 'cerise', 'chemise', 'mise', 'premise', 'cruise', 'bruise'];
  var IZE_KEEP = ['size', 'prize', 'seize', 'capsize', 'baize', 'maize', 'assize', 'downsize', 'oversize', 'resize'];
  function stemOf(w, mid) {
    var m = new RegExp('^(.*)' + mid + '(e|es|ed|ing|er|ers)$').exec(w);
    return m ? m[1] + mid + 'e' : '';
  }
  function oneWord(w, to) {
    var low = w.toLowerCase(), out;
    if (!/^[a-z]+$/.test(low)) return w;
    if (to === 'us') {
      if (ISE_KEEP.indexOf(stemOf(low, 'is')) >= 0) return w;
      var c = canonWord(low);
      out = c !== low && britWord(c) === low ? c : low;
    } else {
      if (IZE_KEEP.indexOf(stemOf(low, 'iz')) >= 0 || canonWord(low) !== low) return w;
      out = britWord(low);
      if (canonWord(out) !== low) return w;   // only a known pair
    }
    if (out === low) return w;
    if (w === w.toUpperCase() && w.length > 1) return out.toUpperCase();
    if (w.charAt(0) !== low.charAt(0)) return out.charAt(0).toUpperCase() + out.slice(1);
    return out;
  }
  /** A keyword in British ('uk') or American ('us') spelling: "Brain ageing" -> "Brain aging". Other words stay. */
  function spellAs(text, to) {
    return String(text || '').replace(/[A-Za-z]+/g, function (w) { return oneWord(w, to); });
  }

  // Not papers: the peer reviews, author responses, decision letters and assessments some journals publish with their own
  // DOIs (eLife's are 10.7554/eLife.83769.sa1 and so on); their "abstract" is the whole review. type and doi as OpenAlex.
  var REVIEW_TITLE = /^\s*(author response|authors?'? response|response to (the )?reviewers?|reviewer #?\s*\d|review #?\s*\d|referee report|peer review( report)?|review report|decision letter|editor'?s? evaluation|elife('?s)? assessment|joint public review|public review|recommendations for the authors|consolidated (peer )?reviews?)\b/i;
  function reviewPiece(title, type, doi) {
    if (/^(peer-review|paratext)$/.test(String(type || ''))) return true;
    if (/^10\.7554\/elife\.\d+(\.\d+)?\.sa\d+$/i.test(String(doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''))) return true;
    return REVIEW_TITLE.test(String(title || ''));
  }

  // Notices, not papers: a withdrawal or retraction, a correction (author or publisher), an erratum or corrigendum, an
  // addendum, an expression of concern, a publisher's note. type: OpenAlex's own (erratum, retraction), when known.
  // 'withdrawal', 'notice' or ''.
  var WITHDRAW_TITLE = /^\s*(notice of |editorial notice of )?(retraction|withdrawal)\b|^\s*retracted( article| paper)?\s*[:.\-]|^\s*withdrawn\b|^\s*retraction note\b/i;
  var NOTICE_TITLE = /^\s*((author|authors'?|publisher'?s?|editorial)\s+)?(correction|erratum|errata|corrigendum|corrigenda|addendum)\b|^\s*correction to\b|^\s*(editorial\s+)?expression of concern\b|^\s*publisher'?s note\b|^\s*notice of (duplicate|concern)\b/i;
  function noticeKind(title, type) {
    var t = String(type || '');
    if (t === 'retraction' || WITHDRAW_TITLE.test(String(title || ''))) return 'withdrawal';
    if (t === 'erratum' || NOTICE_TITLE.test(String(title || ''))) return 'notice';
    return '';
  }

  TESS.logic = { keyForms: keyForms, reviewPiece: reviewPiece, noticeKind: noticeKind, spellAs: spellAs, canon: canon, canonWords: canonWords, canonWord: canonWord, compile: compile, search: search, spellings: spellings, britWord: britWord, abstractText: abstractText, hasPhrase: hasPhrase };
})(typeof window !== 'undefined' ? window : this);

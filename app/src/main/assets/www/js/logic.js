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

  /** One word in its American spelling (the same rules in Logic.java). */
  function canonWord(w) {
    w = w.replace(/^ageing/, 'aging').replace(/^grey/, 'gray').replace(/^programme/, 'program').replace(/^aluminium/, 'aluminum')
      .replace(/^mould/, 'mold').replace(/^sulph/, 'sulf');
    w = w.replace(/ae/g, 'e').replace(/oe/g, 'e');
    w = w.replace(/^([a-z]{2,})our(s|ed|ing|ite|ites|able|less|ful)?$/, '$1or$2');
    w = w.replace(/ys(e|es|ed|ing|er|ers)$/, 'yz$1');
    w = w.replace(/^([a-z]{2,})is(e|es|ed|ing|ation|ations|er|ers)$/, '$1iz$2');
    w = w.replace(/([aeiou])ll(ed|ing|er|ers)$/, '$1l$2');
    w = w.replace(/([^aeiou])tre(s|d)?$/, '$1ter$2');
    w = w.replace(/ogue(s)?$/, 'og$1');
    w = w.replace(/^(de|of)fence(s)?$/, '$1fense$2').replace(/^licence(s|d)?$/, 'license$1');
    return w;
  }

  /** Lower case, no accents, no possessive 's, words separated by single spaces, each in its American spelling. */
  function canonWords(s) {
    var t = String(s || '').normalize ? String(s || '').normalize('NFKD') : String(s || '');
    t = t.replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/'s\b/g, '').replace(/'/g, '');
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
    var lastWord = kw.slice(kw.lastIndexOf(' ') + 1);
    // a longer keyword ending in e also stands for its other forms: organize, organizing, organization
    if (lastWord.length >= 5 && lastWord.charAt(lastWord.length - 1) === 'e') { kw = kw.slice(0, -1); lastWord = lastWord.slice(0, -1); }
    var from = 0, needle = ' ' + kw;
    for (;;) {
      var i = text.indexOf(needle, from);
      if (i < 0) return false;
      var end = i + needle.length;
      if (text.charAt(end) === ' ') return true;
      var stop = text.indexOf(' ', end);
      var rest = text.slice(end, stop < 0 ? text.length : stop);
      if (lastWord.length >= 5 || SHORT_ENDINGS.indexOf(rest) >= 0) return true;
      from = i + 1;
    }
  }

  /** concepts: [{ name, words: [...] }] -> a lookup by folded name. */
  function conceptMap(concepts) {
    var map = {};
    (concepts || []).forEach(function (c) {
      if (c && c.name) map[canonWords(c.name).join(' ')] = (c.words || []).filter(function (w) { return String(w).trim(); });
    });
    return map;
  }

  /** "a, @C" -> [[alternatives of a], [alternatives of C]], each alternative a keyword in canonical words. */
  function partsOf(line, map) {
    var out = [];
    String(line || '').split(',').forEach(function (p) {
      p = p.trim();
      if (!p) return;
      var words = p.charAt(0) === '@' ? (map[canonWords(p.slice(1)).join(' ')] || []) : [p];
      var alts = [];
      words.forEach(function (w) { var c = canonWords(w).join(' '); if (c && alts.indexOf(c) < 0) alts.push(c); });
      out.push(alts);
    });
    return out;
  }

  /**
   * groups: the lines ("a, b" or "@Concept, c"); concepts as above. Returns { groups, matched(text) -> [indexes of the
   * groups that match], matches(text) -> bool, words(text) -> the keywords that matched, for showing them }.
   */
  function compile(groups, concepts) {
    var map = conceptMap(concepts);
    var lines = (groups || []).map(function (g) { return String(g).trim(); }).filter(Boolean);
    var compiled = lines.map(function (g) { return partsOf(g, map); });
    function matched(text) {
      var t = typeof text === 'string' && text.charAt(0) === ' ' && text.charAt(text.length - 1) === ' ' ? text : canon(text);
      var out = [];
      compiled.forEach(function (parts, gi) {
        if (!parts.length) return;
        var ok = parts.every(function (alts) { return alts.some(function (a) { return hasPhrase(t, a); }); });
        if (ok) out.push(gi);
      });
      return out;
    }
    return {
      groups: lines,
      empty: !compiled.some(function (p) { return p.length; }),
      matched: matched,
      matches: function (text) { return matched(text).length > 0; },
      /** The keywords (as typed, or a Concept's own) that made the paper come through. */
      words: function (text) {
        var t = typeof text === 'string' && text.charAt(0) === ' ' && text.charAt(text.length - 1) === ' ' ? text : canon(text), out = [];
        matched(t).forEach(function (gi) {
          String(lines[gi]).split(',').forEach(function (p) {
            p = p.trim();
            if (!p) return;
            var list = p.charAt(0) === '@' ? (map[canonWords(p.slice(1)).join(' ')] || []) : [p];
            list.forEach(function (w) { if (hasPhrase(t, canonWords(w).join(' ')) && out.indexOf(w) < 0) out.push(w); });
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
    for (var i = 0; i < BRIT_START.length; i++) if (w.indexOf(BRIT_START[i][0]) === 0) return BRIT_START[i][1] + w.slice(BRIT_START[i][0].length);
    var r = w.replace(/^([a-z]{2,})iz(e|es|ed|ing|ation|ations|er|ers)$/, '$1is$2').replace(/yz(e|es|ed|ing|er|ers)$/, 'ys$1')
      .replace(/([aeiou])l(ed|ing|er|ers)$/, function (all, v, e) { return /(model|label|signal|travel|cancel|fuel|counsel|channel|tunnel|level)$/.test(w.slice(0, w.length - e.length)) ? v + 'll' + e : all; });
    return r;
  }

  function quoted(w) { return '"' + String(w).replace(/"/g, '') + '"'; }

  /** A keyword as typed, in each spelling: ["brain ageing", "brain aging"]. */
  function spellings(kw) {
    var words = canonWords(kw), out = [];
    var typed = String(kw).trim().toLowerCase().replace(/"/g, '');
    [typed, words.join(' '), words.map(britWord).join(' ')].forEach(function (v) { if (v && out.indexOf(v) < 0) out.push(v); });
    return out;
  }

  /** The groups as an OpenAlex search: ("a" AND ("c1" OR "c2")) OR (...). Longer than OpenAlex takes: '' (all papers come, checked here). */
  function search(groups, concepts) {
    var map = conceptMap(concepts);
    var q = (groups || []).map(function (g) {
      var parts = [];
      String(g).split(',').forEach(function (p) {
        p = p.trim();
        if (!p) return;
        var words = p.charAt(0) === '@' ? (map[canonWords(p.slice(1)).join(' ')] || []) : [p];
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

  TESS.logic = { reviewPiece: reviewPiece, spellAs: spellAs, canon: canon, canonWords: canonWords, canonWord: canonWord, compile: compile, search: search, spellings: spellings, britWord: britWord, abstractText: abstractText, hasPhrase: hasPhrase };
})(typeof window !== 'undefined' ? window : this);

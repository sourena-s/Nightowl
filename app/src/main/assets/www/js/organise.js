/*
 * Tidying the Private library's shelves (tags). Finds shelves to merge (the same topic spelled two ways, or two shelves
 * holding nearly the same papers), names to clean up, and shelves for papers without keywords (an existing shelf named in the
 * paper, or a new one from keywords several papers share). An AI service can add its own proposals. Nothing changes
 * until the person accepts a proposal; apply() then works out one paper's new tags.
 */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util;
  var PER_PAPER = 10, NEW_PER_PAPER = 5;
  /**
   * How the keywords should be, shown to the researcher before the AI is asked (they can revise it): it goes into every
   * request, in front of the fixed answer format Tesseract reads back.
   */
  var DEFAULT_GUIDE = 'Write every keyword and Concept as 1 to 3 words, starting with a capital letter (acronyms as written: MRI, mRNA), in British English ' +
    'spelling (tumour, ageing, haemorrhage), with no stray punctuation and hyphens only where English needs them.\n' +
    'Fix the capitals of keywords that break this: Microglia, not microglia; MRI, not mri; Alzheimer\'s disease, not alzheimers disease.\n' +
    'Merge keywords that mean the same: synonyms, other spellings, abbreviations, singular and plural.\n' +
    'Delete keywords that say nothing about a topic, such as misc, temp, test, new or untitled.\n' +
    'Give each paper keywords that cover the disease or condition studied (its type and, where it matters, its subtype), the methods ' +
    '(study design, techniques, analyses, models or organisms) and the main topic.';
  function guideOf(opt) { var g = String((opt && opt.guide) || '').trim(); return g || DEFAULT_GUIDE; }   // keywords the AI gives each paper, and how many of them at least are new

  // tags that say what to do with a paper rather than what it is about
  var STATUS = { 'to read': 1, 'read': 1, 'todo': 1, 'to do': 1, 'favourite': 1, 'favorite': 1, 'favourites': 1, 'favorites': 1, 'important': 1, 'starred': 1, 'later': 1 };

  function fold(s) { return U.fold(s).replace(/[_\-\u2010-\u2015/]+/g, ' ').replace(/\s+/g, ' ').trim(); }

  /** One spelling for a topic: folded, separators as spaces, a plural last word made singular. */
  function key(tag) {
    var words = fold(tag).split(' ');
    var w = words[words.length - 1];
    if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + 'y';
    else if (w.length > 3 && /s$/.test(w) && !/(ss|is|us|ics|sis)$/.test(w)) w = w.slice(0, -1);
    words[words.length - 1] = w;
    return words.join(' ');
  }

  /** A tidier version of a name, or '' when it is fine: underscores, doubled spaces, stray punctuation at the ends. */
  function cleanName(tag) {
    var t = String(tag).replace(/_+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.,;:#*\-]+|[\s.,;:#*\-]+$/g, '');
    return t && t !== tag ? t : '';
  }

  function words(s) { return ' ' + fold(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ') + ' '; }

  /** Does the text (already ' word word ') name this shelf? Whole words, singular or plural. */
  function mentions(text, tag) {
    var k = words(tag).trim();
    if (k.length < 3 || STATUS[k]) return false;
    var forms = [k, key(tag)];
    forms.push(forms[1] + 's');
    if (/y$/.test(forms[1])) forms.push(forms[1].slice(0, -1) + 'ies');
    for (var i = 0; i < forms.length; i++) if (forms[i].length >= 3 && text.indexOf(' ' + forms[i] + ' ') >= 0) return true;
    return false;
  }

  /** The shelves in use: [{ tag, key, ids: {id: true}, count }], most used first. */
  function shelves(refs) {
    var by = {}, out = [];
    refs.forEach(function (r) {
      (r.tags || []).forEach(function (t) {
        var f = U.fold(t);
        if (!f) return;
        if (!by[f]) { by[f] = { tag: t, ids: {}, count: 0 }; out.push(by[f]); }
        if (!by[f].ids[r.id]) { by[f].ids[r.id] = true; by[f].count++; }
      });
    });
    out.sort(function (a, b) { return b.count - a.count || (U.fold(a.tag) < U.fold(b.tag) ? -1 : 1); });
    return out;
  }

  function overlap(a, b) {
    var both = 0;
    Object.keys(a.ids).forEach(function (id) { if (b.ids[id]) both++; });
    return both / (a.count + b.count - both);
  }

  function union(a, b) {
    var n = a.count;
    Object.keys(b.ids).forEach(function (id) { if (!a.ids[id]) n++; });
    return n;
  }

  var seq = 0;
  function make(s) { s.id = 'p' + (++seq); return s; }

  /**
   * Proposals worked out on the phone, without AI. refs: [{ id, title, abstract, keywords, tags }].
   * Each proposal: { id, kind: 'merge' | 'rename' | 'shelve', ... , why }.
   */
  function propose(refs) {
    var list = shelves(refs), out = [], gone = {};
    // the same topic spelled differently: "Neuron", "neurons", "neuron_s"
    var groups = {}, order = [];
    list.forEach(function (s) {
      var k = key(s.tag);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(s);
    });
    order.forEach(function (k) {
      var g = groups[k];
      if (g.length < 2) return;
      var into = cleanName(g[0].tag) || g[0].tag;
      var n = {};
      g.forEach(function (s) { gone[U.fold(s.tag)] = true; Object.keys(s.ids).forEach(function (id) { n[id] = 1; }); });
      out.push(make({ kind: 'merge', from: g.map(function (s) { return s.tag; }), into: into, papers: Object.keys(n).length,
        why: 'The same topic spelled ' + g.length + ' ways' }));
    });
    // two shelves holding nearly the same papers
    var live = list.filter(function (s) { return !gone[U.fold(s.tag)] && s.count >= 2 && !STATUS[fold(s.tag)]; });
    for (var i = 0; i < live.length; i++) {
      for (var j = i + 1; j < live.length; j++) {
        var a = live[i], b = live[j];
        if (gone[U.fold(a.tag)] || gone[U.fold(b.tag)]) continue;
        if (overlap(a, b) < 0.8) continue;
        gone[U.fold(b.tag)] = true;
        out.push(make({ kind: 'merge', from: [a.tag, b.tag], into: a.tag, papers: union(a, b),
          why: 'These keywords are on nearly the same papers' }));
      }
    }
    // untidy names
    list.forEach(function (s) {
      if (gone[U.fold(s.tag)]) return;
      var c = cleanName(s.tag);
      if (c) out.push(make({ kind: 'rename', from: s.tag, to: c, papers: s.count, why: 'A tidier name' }));
    });
    // papers without keywords: onto a shelf the paper names, most specific first
    var topical = list.filter(function (s) { return !STATUS[fold(s.tag)]; })
      .sort(function (a, b) { return fold(b.tag).length - fold(a.tag).length || b.count - a.count; });
    var loose = refs.filter(function (r) { return !(r.tags || []).some(function (t) { return !!U.fold(t); }); });
    var onto = {}, ontoOrder = [], left = [];
    loose.forEach(function (r) {
      var text = words([r.title, r.abstract, (r.keywords || []).join(' . ')].join(' . '));
      var hit = null;
      for (var k = 0; k < topical.length && !hit; k++) if (mentions(text, topical[k].tag)) hit = topical[k].tag;
      if (!hit) { left.push(r); return; }
      if (!onto[hit]) { onto[hit] = []; ontoOrder.push(hit); }
      onto[hit].push(r);
    });
    ontoOrder.forEach(function (t) { out.push(shelveProposal(t, onto[t], false, 'Papers without keywords that mention \u201c' + t + '\u201d')); });
    // the rest: a new shelf for a keyword at least three of them share
    var kw = {}, kwOrder = [];
    left.forEach(function (r) {
      var seen = {};
      (r.keywords || []).forEach(function (w) {
        var k = key(w);
        if (!k || k.length < 3 || seen[k] || STATUS[k]) return;
        seen[k] = true;
        if (!kw[k]) { kw[k] = { name: U.capital(String(w).trim().toLowerCase()), refs: [] }; kwOrder.push(k); }
        kw[k].refs.push(r);
      });
    });
    var placed = {};
    kwOrder.sort(function (a, b) { return kw[b].refs.length - kw[a].refs.length; }).forEach(function (k) {
      var rs = kw[k].refs.filter(function (r) { return !placed[r.id]; });
      if (rs.length < 3) return;
      rs.forEach(function (r) { placed[r.id] = true; });
      out.push(shelveProposal(kw[k].name, rs, true, 'A keyword that ' + rs.length + ' papers without keywords share'));
    });
    return out;
  }

  function shelveProposal(shelf, refs, fresh, why) {
    return make({ kind: 'shelve', shelf: shelf, fresh: !!fresh, ids: refs.map(function (r) { return r.id; }),
      titles: refs.map(function (r) { return r.title || 'Untitled'; }), papers: refs.length, why: why });
  }

  // ---------------------------------------------------------------- AI proposals

  function topical(r) { return (r.tags || []).filter(function (t) { return U.fold(t) && !STATUS[fold(t)]; }); }

  /**
   * The request for an AI service. It asks for plain lines (small models on the phone manage those far better than
   * JSON; JSON is still understood). opt.only: 'shelves' (merge, rename), or opt.loose (papers without keywords to shelve), or
   * opt.tagged (shelved papers that may belong on another shelf). Fits in max characters.
   */
  function prompt(refs, max, opt) {
    max = max || 5500;
    opt = opt || {};
    var list = shelves(refs);
    var mode = opt.only === 'shelves' ? 'shelves' : opt.only === 'concepts' ? 'concepts' : opt.tagged ? 'moves' : 'papers';
    var papers = mode === 'shelves' || mode === 'concepts' ? [] : (opt.tagged || opt.loose || refs.filter(function (r) { return !topical(r).length; }));
    var head = 'You help a researcher tidy the keywords of their library of scientific papers.\n\nHow the researcher wants their keywords:\n' + guideOf(opt) + '\n\n';
    var each = 'Give each paper ' + PER_PAPER + ' keywords in all: reuse keywords from the list below where they fit, and make at least ' + NEW_PER_PAPER +
      ' of them new ones that are not in the list yet, as described above.\n';
    var cs = opt.concepts || [];
    if (mode === 'concepts') {
      head += 'A Concept is a name standing for a group of related keywords (in their reading logic it matches a paper with any one of them). ' +
        'Different Concepts may share keywords. Assess the Concepts below, as a hierarchy over the keywords, and complement or revise them: ' +
        'add the other spellings (British and American), wordings, abbreviations, singular and plural forms and closely related keywords, ' +
        'from the keyword list below where it has them; take out keywords that do not belong; improve a Concept\'s name where it is unclear; ' +
        'and propose new Concepts for groups of related keywords that have none. Write one line per change and nothing else:\n' +
        'CONCEPT: name -> keyword; keyword; keyword   (a new Concept, or an existing one with its whole revised list of keywords)\n' +
        'RENAME CONCEPT: name -> better name\n' +
        'Write NONE if nothing needs changing.\n';
      head += '\nConcepts now:\n' + (cs.length ? cs.map(function (c) { return c.name + ': ' + c.words.join('; '); }).join('\n') : '(none yet)') + '\n';
    } else if (mode === 'shelves') {
      head += 'Look at the keywords below. Write one line per change and nothing else:\n' +
        'MERGE: keyword a | keyword b -> name   (keywords that mean the same: synonyms, spellings, abbreviations, singular and plural)\n' +
        'RENAME: keyword -> better name   (unclear names, and to fix capitals, spelling, punctuation or hyphens, as described above)\n' +
        'DELETE: keyword   (keywords that say nothing about a topic, such as misc, temp, test, new or untitled)\n' +
        'Write NONE if nothing needs changing.\n';
    } else if (mode === 'papers') {
      head += 'For each numbered paper below, write one line: the number, a colon, and its keywords separated by semicolons. ' + each +
        'Example:\n1: sleep; insomnia; actigraphy; cohort study; ageing; melatonin; circadian rhythm; questionnaire; older adults; sleep quality\n';
    } else {
      head += 'Each numbered paper below shows its keywords in brackets. For each paper, write one line: the number, a colon, and the keywords it ' +
        'should also have, separated by semicolons, so that it reaches ' + PER_PAPER + ' in all with at least ' + NEW_PER_PAPER + ' new ones. ' + each +
        'Example:\n4: insomnia; actigraphy; cohort study; ageing; melatonin\n';
    }
    head += '\nKeywords in the library (how many papers have each):\n';
    var text = head;
    for (var i = 0; i < list.length; i++) {
      var line = list[i].tag + ' (' + list[i].count + ')\n';
      if (text.length + line.length > max * 0.45) break;
      text += line;
    }
    if (!list.length) text += '(none yet)\n';
    var ids = [];
    if (papers.length) {
      text += mode === 'moves' ? '\nPapers on shelves:\n' : '\nPapers without keywords:\n';
      for (var j = 0; j < papers.length; j++) {
        // the title, then the start of the abstract, so the AI judges the topic from what the paper is about
        var abs = String(papers[j].abstract || '').replace(/\s+/g, ' ').trim();
        if (abs.length > 300) abs = abs.slice(0, 300).replace(/\s+\S*$/, '') + '\u2026';
        var t = (j + 1) + '. ' + String(papers[j].title || 'Untitled').slice(0, 160) + (mode === 'moves' ? ' [' + topical(papers[j]).join(', ') + ']' : '') + '\n' +
          (abs ? '   Abstract: ' + abs + '\n' : '');
        if (text.length + t.length > max) break;
        text += t;
        ids.push(papers[j].id);
      }
    }
    return { text: text, papers: ids, refs: refs, concepts: cs, only: mode === 'shelves' || mode === 'concepts' ? mode : mode === 'moves' ? 'moves' : (opt.loose ? 'papers' : '') };
  }

  /**
   * The AI work as steps, each a small request so progress can be shown and a slow on-phone model is not overloaded:
   * shelf names (merge, rename); the papers without keywords the phone could not place; then the shelved papers, to suggest
   * a better or a new shelf (at most maxMoves of them). Each step: { label, prompt } where prompt is for parse().
   */
  function steps(refs, local, size, maxMoves, concepts, more) {
    more = more || {};
    var g = { guide: more.guide || '' };
    size = size || 10;
    maxMoves = maxMoves === undefined ? 200 : maxMoves;
    var out = [], placed = {};
    (local || []).forEach(function (s) { if (s.kind === 'shelve') s.ids.forEach(function (id) { placed[id] = 1; }); });
    var loose = refs.filter(function (r) { return !placed[r.id] && !topical(r).length; });
    var n = shelves(refs).length;
    // the Concepts (when given): revised, renamed and new ones
    if (concepts && (concepts.length || n >= 3)) out.push({ label: concepts.length ? 'Checking ' + concepts.length + (concepts.length === 1 ? ' Concept' : ' Concepts') + ': spellings, wordings, related keywords and names' : 'Looking for Concepts among the keywords',
      prompt: prompt(refs, 5000, { only: 'concepts', concepts: concepts, guide: g.guide }) });
    if (n >= 2) out.push({ label: 'Checking ' + n + ' keyword names for synonyms and unclear names', prompt: prompt(refs, 3500, { only: 'shelves', guide: g.guide }) });
    for (var i = 0; i < loose.length; i += size) {
      var part = loose.slice(i, i + size);
      out.push({ label: 'Reading papers without keywords ' + (i + 1) + ' to ' + Math.min(i + size, loose.length) + ' of ' + loose.length + ' (titles and abstracts)', prompt: prompt(refs, 9000, { loose: part, guide: g.guide }) });
    }
    if (n >= 1 && maxMoves > 0) {
      var shelved = refs.filter(function (r) { return topical(r).length; }).slice(0, maxMoves);
      for (var k = 0; k < shelved.length; k += size) {
        out.push({ label: 'Checking papers with keywords ' + (k + 1) + ' to ' + Math.min(k + size, shelved.length) + ' of ' + shelved.length + ' for a better keyword',
          prompt: prompt(refs, 9000, { tagged: shelved.slice(k, k + size), guide: g.guide }) });
      }
    }
    // asked for: each paper with a PDF read in full, for 10 new keywords of its own
    if (more.fullText) {
      var withPdf = refs.filter(function (r) { return r.pdf; });
      withPdf.forEach(function (r, i) {
        out.push({ label: 'Reading the full text of paper ' + (i + 1) + ' of ' + withPdf.length + ' for ' + PER_PAPER + ' new keywords', pdf: r.pdf,
          prompt: fullTextPrompt(refs, r, g.guide) });
      });
    }
    return out;
  }

  /**
   * One paper read in full: 10 new keywords it does not have yet. The caller adds the paper's text (or attaches the PDF);
   * the answer is read like the papers-without-keywords step.
   */
  function fullTextPrompt(refs, r, guide) {
    var have = topical(r);
    var text = 'You help a researcher tidy the keywords of their library of scientific papers.\n\nHow the researcher wants their keywords:\n' +
      guideOf({ guide: guide }) + '\n\n' +
      'Read the whole paper below, not only its abstract, and give it ' + PER_PAPER + ' new keywords that it does not have yet' +
      (have.length ? ' (it has: ' + have.join(', ') + ')' : '') + ', as described above. Reuse keywords from the library list where they fit. ' +
      'Write one line and nothing else: the number 1, a colon, and the keywords separated by semicolons.\n' +
      'Example:\n1: sleep spindles; polysomnography; cohort study; ageing; memory consolidation; thalamus; EEG; older adults; sleep quality; actigraphy\n';
    var list = shelves(refs).slice(0, 150);
    text += '\nKeywords in the library:\n' + (list.length ? list.map(function (x) { return x.tag; }).join('; ') : '(none yet)') + '\n';
    text += '\n1. ' + String(r.title || 'Untitled').slice(0, 200) + '\n';
    return { text: text, papers: [r.id], refs: refs, concepts: [], only: 'moves' };   // read as for papers with keywords: what it has is skipped
  }

  function jsonIn(text) {
    var s = String(text || '').replace(/```(?:json)?/g, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  function clean(s) {
    return String(s || '').replace(/[*`"\u201c\u201d\u2018\u2019]/g, '').replace(/\s*\((?:new|existing)[^)]*\)\s*$/i, '')
      .replace(/^(?:shelf|new shelf|existing shelf)\s*:\s*/i, '').replace(/[.;,]+$/, '').replace(/\s+/g, ' ').trim();
  }

  /** The plain-line answer as { merge, rename, shelve }, or null when no line could be read. */
  function linesIn(text) {
    var o = { merge: [], rename: [], shelve: [], 'delete': [], concepts: [], renameConcepts: [] }, any = false;
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var l = line.replace(/\*\*?|`/g, '').replace(/^[\s>\-\u2022]+/, '').trim();
      if (!l) return;
      if (/^none\b/i.test(l)) { any = true; return; }
      var m = /^rename\s+concept\s*:?\s*(.+?)\s*(?:->|\u2192|=>|\bto\b)\s*(.+)$/i.exec(l);
      if (m) { o.renameConcepts.push({ from: clean(m[1]), to: clean(m[2]) }); any = true; return; }
      m = /^(?:new\s+)?concept\s*:?\s*(.+?)\s*(?:->|\u2192|=>)\s*(.+)$/i.exec(l);
      if (m) { o.concepts.push({ name: clean(m[1]), words: m[2].split(/\s*[;,]\s*/).map(clean).filter(Boolean) }); any = true; return; }
      m = /^merge\s*:?\s*(.+?)\s*(?:->|\u2192|=>|\binto\b)\s*(.+)$/i.exec(l);
      if (m) { o.merge.push({ from: m[1].split(/\s*(?:\||,|;|\band\b|\+)\s*/i).map(clean).filter(Boolean), into: clean(m[2]) }); any = true; return; }
      m = /^rename\s*:?\s*(.+?)\s*(?:->|\u2192|=>|\bto\b)\s*(.+)$/i.exec(l);
      if (m) { o.rename.push({ from: clean(m[1]), to: clean(m[2]) }); any = true; return; }
      m = /^delete\s*:?\s*(.+)$/i.exec(l);
      if (m) { o['delete'].push(clean(m[1])); any = true; return; }
      m = /^(?:paper\s*)?(?:no\.?\s*)?#?(\d{1,3})\s*(?:[:.)\]=\u2013\->]|\u2192)+\s*(.+)$/i.exec(l);
      if (m) {
        // several keywords for one paper: separated by semicolons (or by commas, when there are several)
        var parts = m[2].split(/\s*;\s*/);
        if (parts.length === 1 && m[2].split(',').length >= 3) parts = m[2].split(/\s*,\s*/);
        parts.forEach(function (x) { var c = clean(x); if (c) o.shelve.push({ paper: Number(m[1]), shelf: c }); });
        any = true;
      }
    });
    return any ? o : null;
  }

  function shortName(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s && s.length <= 40 && s.split(' ').length <= 6 ? s : '';
  }

  /** The AI's answer (lines or JSON) as proposals, checked against the library; p is what prompt() returned. */
  function parse(answer, p) {
    var o = jsonIn(answer);
    if (!o || typeof o !== 'object' || !(o.merge || o.rename || o.shelve || o['delete'] || o.concepts)) o = linesIn(answer);
    if (!o) return null;
    if (p.only === 'concepts') return conceptProposals(o, p.concepts || []);
    var list = shelves(p.refs), by = {}, out = [];
    list.forEach(function (s) { by[U.fold(s.tag)] = s; });
    function real(t) { var s = by[U.fold(t)]; return s ? s.tag : ''; }
    var used = {};
    var onlyPapers = p.only === 'papers' || p.only === 'moves';
    (onlyPapers || !Array.isArray(o.merge) ? [] : o.merge).forEach(function (m) {
      if (!m || !Array.isArray(m.from)) return;
      var from = [], n = {};
      m.from.forEach(function (t) { var r = real(t); if (r && !used[U.fold(r)]) { used[U.fold(r)] = true; from.push(r); Object.keys(by[U.fold(r)].ids).forEach(function (id) { n[id] = 1; }); } });
      var into = shortName(m.into) || from[0];
      if (!from.length || (from.length < 2 && U.fold(into) === U.fold(from[0]))) return;
      out.push(make({ kind: 'merge', from: from, into: real(into) || into, papers: Object.keys(n).length, why: 'Suggested by AI', ai: true }));
    });
    (onlyPapers || !Array.isArray(o.rename) ? [] : o.rename).forEach(function (m) {
      var r = m && real(m.from), to = m && shortName(m.to);
      if (!r || !to || used[U.fold(r)] || (U.fold(r) === U.fold(to) && r === to)) return;
      used[U.fold(r)] = true;
      out.push(make({ kind: 'rename', from: r, to: to, papers: by[U.fold(r)].count, why: 'Suggested by AI', ai: true }));
    });
    (onlyPapers || !Array.isArray(o['delete']) ? [] : o['delete']).forEach(function (t) {
      var r = real(typeof t === 'string' ? t : (t && (t.shelf || t.tag)) || '');
      if (!r || used[U.fold(r)]) return;
      used[U.fold(r)] = true;
      out.push(make({ kind: 'delete', tag: r, papers: by[U.fold(r)].count, why: 'Suggested by AI', ai: true }));
    });
    var refsById = {}, groups = {}, order = [];
    p.refs.forEach(function (r) { refsById[r.id] = r; });
    (p.only === 'shelves' || !Array.isArray(o.shelve) ? [] : o.shelve).forEach(function (m) {
      var id = m && p.papers[(m.paper | 0) - 1], name = m && shortName(m.shelf);
      if (!id || !name || /^(none|skip|ok|fine|same|keep|no change)$/i.test(name)) return;
      var shelf = real(name) || name, k = U.fold(shelf), ref = refsById[id];
      if (p.only === 'moves' && topical(ref).some(function (t) { return U.fold(t) === k; })) return;   // already there
      if (!groups[k]) { groups[k] = { shelf: shelf, refs: [], seen: {} }; order.push(k); }
      if (!groups[k].seen[id]) { groups[k].seen[id] = 1; groups[k].refs.push(ref); }
    });
    order.forEach(function (k) {
      var g = groups[k], pr;
      // a keyword for papers (with or without keywords): added, their other keywords kept
      pr = shelveProposal(g.shelf, g.refs, !by[k], 'Suggested by AI');
      pr.ai = true;
      out.push(pr);
    });
    return out;
  }

  /** The AI's Concepts as proposals: a new Concept, a revised list of keywords for one, or a better name. */
  function conceptProposals(o, now) {
    var out = [], by = {};
    now.forEach(function (c) { by[U.fold(c.name)] = c; });
    var renamed = {};
    (Array.isArray(o.renameConcepts) ? o.renameConcepts : []).forEach(function (m) {
      var c = m && by[U.fold(m.from)], to = m && shortName(String(m.to || '').replace(/^@/, ''));
      if (!c || !to || U.fold(to) === U.fold(c.name) || by[U.fold(to)] || renamed[U.fold(c.name)]) return;
      renamed[U.fold(c.name)] = to;
      out.push(make({ kind: 'concept-rename', from: c.name, to: to, papers: 0, why: 'Suggested by AI', ai: true }));
    });
    var done = {};
    (Array.isArray(o.concepts) ? o.concepts : []).forEach(function (m) {
      var name = m && shortName(String(m.name || '').replace(/^@/, ''));
      if (!name || !Array.isArray(m.words)) return;
      // a Concept named by its old or its new name
      var c = by[U.fold(name)];
      if (!c) Object.keys(renamed).forEach(function (k) { if (U.fold(renamed[k]) === U.fold(name)) c = by[k]; });
      var k = U.fold(c ? c.name : name);
      if (done[k]) return;
      var seen = {}, words = [];
      m.words.forEach(function (w) { w = shortName(w); if (w && !seen[U.fold(w)]) { seen[U.fold(w)] = 1; words.push(w); } });
      if (!words.length) return;
      words = words.slice(0, 40);
      var had = c ? c.words : [], hadK = {};
      had.forEach(function (w) { hadK[U.fold(w)] = 1; });
      var add = words.filter(function (w) { return !hadK[U.fold(w)]; });
      var drop = had.filter(function (w) { return !seen[U.fold(w)]; });
      if (c && !add.length && !drop.length) return;
      done[k] = 1;
      out.push(make({ kind: 'concept', was: c ? c.name : '', name: c ? c.name : name, words: words, add: add, drop: drop, papers: 0,
        titles: add.map(function (w) { return '+ ' + w; }).concat(drop.map(function (w) { return '\u2212 ' + w; })), why: 'Suggested by AI', ai: true }));
    });
    return out;
  }

  /** Papers to move to a shelf: each leaves its one shelf (with several, the new shelf is added and the rest kept). */
  function moveProposal(shelf, refs, fresh, why) {
    var from = {};
    refs.forEach(function (r) { var t = topical(r); from[r.id] = t.length === 1 ? t[0] : null; });
    return make({ kind: 'move', shelf: shelf, fresh: !!fresh, ids: refs.map(function (r) { return r.id; }), from: from,
      titles: refs.map(function (r) { return (r.title || 'Untitled') + (from[r.id] ? ' (from \u201c' + from[r.id] + '\u201d)' : ''); }), papers: refs.length, why: why });
  }

  /** AI proposals not already made by the phone: the same shelves merged or renamed, or papers already placed. */
  function fresh(local, ai) {
    var seen = {}, placed = {};
    local.forEach(function (s) {
      if (s.kind === 'shelve') s.ids.forEach(function (id) { placed[id] = 1; });
      else seen[s.kind === 'merge' ? s.from.map(U.fold).sort().join('|') : U.fold(s.from)] = 1;
    });
    return ai.map(function (s) {
      if (s.kind === 'delete' || s.kind === 'concept' || s.kind === 'concept-rename') return s;
      if (s.kind === 'merge' && (seen[s.from.map(U.fold).sort().join('|')])) return null;
      if (s.kind === 'rename' && seen[U.fold(s.from)]) return null;
      if (s.kind === 'move') return s;
      if (s.kind === 'shelve') {
        var keep = [], titles = [];
        s.ids.forEach(function (id, i) { if (!placed[id]) { keep.push(id); titles.push(s.titles[i]); } });
        if (!keep.length) return null;
        s.ids = keep; s.titles = titles; s.papers = keep.length;
      }
      return s;
    }).filter(Boolean);
  }

  // ---------------------------------------------------------------- applying

  /** A paper's tags after one accepted proposal, or null when it does not touch the paper. */
  function apply(ref, s) {
    var tags = (ref.tags || []).slice();
    var has = function (t) { return tags.some(function (x) { return U.fold(x) === U.fold(t); }); };
    if (s.kind === 'shelve') {
      if (s.ids.indexOf(ref.id) < 0 || !s.shelf || has(s.shelf)) return null;
      tags.push(s.shelf);
      return tags;
    }
    if (s.kind === 'move') {
      if (s.ids.indexOf(ref.id) < 0 || !s.shelf || has(s.shelf)) return null;
      var from = s.from && s.from[ref.id];
      return move(tags, from && has(from) ? from : null, s.shelf);
    }
    var from = s.kind === 'merge' ? s.from : [s.from];
    var into = s.kind === 'merge' ? s.into : s.to;
    if (!into) return null;
    var f = {};
    from.forEach(function (t) { f[U.fold(t)] = 1; });
    if (!tags.some(function (t) { return f[U.fold(t)]; })) return null;
    var out = tags.filter(function (t) { return !f[U.fold(t)] || t === into; });
    if (!out.some(function (t) { return U.fold(t) === U.fold(into); })) out.push(into);
    else out = out.map(function (t) { return U.fold(t) === U.fold(into) ? into : t; });
    return out.join('\n') === tags.join('\n') ? null : out;
  }

  /** A paper's tags after moving it from one shelf (null when it had none) to another. */
  function move(tags, from, to) {
    var out = (tags || []).filter(function (t) { return from === null || from === undefined || U.fold(t) !== U.fold(from); });
    if (!out.some(function (t) { return U.fold(t) === U.fold(to); })) out.push(to);
    return out;
  }

  /**
   * The keywords that together cover the most papers (greedy maximum coverage, so the fewest papers are left with
   * none of them): at most n, each { key, name, ids, gain }. index: [{ id, keys }] where keys is a set of folded
   * keywords (Concepts count as keywords, as '@name'); skip: keys not to offer (those already chosen).
   */
  function cover(index, names, skip, n) {
    skip = skip || {};
    var sets = {};
    index.forEach(function (p) { Object.keys(p.keys).forEach(function (k) { if (!skip[k]) (sets[k] = sets[k] || []).push(p.id); }); });
    var left = {}, picks = [];
    index.forEach(function (p) { left[p.id] = 1; });
    var keys = Object.keys(sets);
    while (picks.length < n && keys.length) {
      var best = null, bestGain = 0;
      keys.forEach(function (k) {
        var g = 0;
        sets[k].forEach(function (id) { if (left[id]) g++; });
        // a keyword on every paper says nothing here; ties go to the larger keyword
        if (sets[k].length === index.length && index.length > 1) g = 0;
        if (g > bestGain || (g === bestGain && g > 0 && best && sets[k].length > sets[best].length)) { best = k; bestGain = g; }
      });
      if (!best) break;
      picks.push({ key: best, name: names[best] || best, ids: sets[best], gain: bestGain });
      sets[best].forEach(function (id) { delete left[id]; });
      keys = keys.filter(function (k) { return k !== best; });
    }
    return picks;
  }

  TESS.organise = { DEFAULT_GUIDE: DEFAULT_GUIDE, fullTextPrompt: fullTextPrompt, cover: cover, linesIn: linesIn, propose: propose, prompt: prompt, steps: steps, parse: parse, fresh: fresh, apply: apply, move: move, key: key, cleanName: cleanName };
})(typeof window !== 'undefined' ? window : global);

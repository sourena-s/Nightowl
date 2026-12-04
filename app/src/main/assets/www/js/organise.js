/*
 * Tidying the Private library's shelves (tags). Finds shelves to merge (the same topic spelled two ways, or two shelves
 * holding nearly the same papers), names to clean up, and shelves for untagged papers (an existing shelf named in the
 * paper, or a new one from keywords several papers share). An AI service can add its own proposals. Nothing changes
 * until the person accepts a proposal; apply() then works out one paper's new tags.
 */
(function (root) {
  'use strict';
  var OWL = root.OWL = root.OWL || {};
  var U = OWL.util;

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
          why: 'These shelves hold nearly the same papers' }));
      }
    }
    // untidy names
    list.forEach(function (s) {
      if (gone[U.fold(s.tag)]) return;
      var c = cleanName(s.tag);
      if (c) out.push(make({ kind: 'rename', from: s.tag, to: c, papers: s.count, why: 'A tidier name' }));
    });
    // untagged papers: onto a shelf the paper names, most specific first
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
    ontoOrder.forEach(function (t) { out.push(shelveProposal(t, onto[t], false, 'Untagged papers that mention \u201c' + t + '\u201d')); });
    // the rest: a new shelf for a keyword at least three of them share
    var kw = {}, kwOrder = [];
    left.forEach(function (r) {
      var seen = {};
      (r.keywords || []).forEach(function (w) {
        var k = key(w);
        if (!k || k.length < 3 || seen[k] || STATUS[k]) return;
        seen[k] = true;
        if (!kw[k]) { kw[k] = { name: String(w).trim().toLowerCase(), refs: [] }; kwOrder.push(k); }
        kw[k].refs.push(r);
      });
    });
    var placed = {};
    kwOrder.sort(function (a, b) { return kw[b].refs.length - kw[a].refs.length; }).forEach(function (k) {
      var rs = kw[k].refs.filter(function (r) { return !placed[r.id]; });
      if (rs.length < 3) return;
      rs.forEach(function (r) { placed[r.id] = true; });
      out.push(shelveProposal(kw[k].name, rs, true, 'A keyword ' + rs.length + ' untagged papers share'));
    });
    return out;
  }

  function shelveProposal(shelf, refs, fresh, why) {
    return make({ kind: 'shelve', shelf: shelf, fresh: !!fresh, ids: refs.map(function (r) { return r.id; }),
      titles: refs.map(function (r) { return r.title || 'Untitled'; }), papers: refs.length, why: why });
  }

  // ---------------------------------------------------------------- AI proposals

  /** The request for an AI service: shelf names with counts, and numbered titles of untagged papers. Fits in max characters. */
  function prompt(refs, max, opt) {
    max = max || 5500;
    opt = opt || {};
    var list = shelves(refs);
    var loose = opt.only === 'shelves' ? [] : (opt.loose || refs.filter(function (r) { return !(r.tags || []).some(function (t) { return !!U.fold(t); }); }));
    var head = 'You help a researcher tidy the shelves (tags) of their reference library.\n' +
      'Return only JSON like {"merge":[{"from":["shelf a","shelf b"],"into":"name"}],"rename":[{"from":"shelf","to":"better name"}],"shelve":[{"paper":1,"shelf":"name"}]}.\n' +
      'merge: only shelves that mean the same topic (synonyms, spellings, abbreviations). rename: only names that are unclear or inconsistent with the others. ' +
      (opt.only === 'shelves' ? 'Only merge and rename are wanted now; leave shelve empty. ' : opt.loose ? 'Only shelve is wanted now; leave merge and rename empty. ' : 'shelve: for each numbered paper, the best existing shelf, or else a new short topic name (1 to 3 words, lowercase). Leave lists empty when nothing is needed. ') +
      '\n\nShelves:\n';
    var text = head, used = 0;
    for (var i = 0; i < list.length; i++) {
      var line = list[i].tag + ' (' + list[i].count + ')\n';
      if (text.length + line.length > max * 0.45) break;
      text += line;
    }
    if (!list.length) text += '(none yet)\n';
    var papers = [];
    if (loose.length) {
      text += '\nUntagged papers:\n';
      for (var j = 0; j < loose.length; j++) {
        var t = (j + 1) + '. ' + String(loose[j].title || 'Untitled').slice(0, 160) + '\n';
        if (text.length + t.length > max) break;
        text += t;
        papers.push(loose[j].id);
        used++;
      }
    }
    return { text: text, papers: papers, refs: refs, only: opt.only || (opt.loose ? 'papers' : '') };
  }

  /**
   * The AI work as steps, each a small request so progress can be shown and a slow on-phone model is not overloaded:
   * one for shelf names (merge, rename), then the untagged papers the phone could not place, size at a time.
   * Each step: { label, detail, prompt } where prompt is for parse().
   */
  function steps(refs, local, size) {
    size = size || 20;
    var out = [], placed = {};
    (local || []).forEach(function (s) { if (s.kind === 'shelve') s.ids.forEach(function (id) { placed[id] = 1; }); });
    var loose = refs.filter(function (r) { return !placed[r.id] && !(r.tags || []).some(function (t) { return !!U.fold(t); }); });
    var n = shelves(refs).length;
    if (n >= 2) out.push({ label: 'Checking ' + n + ' shelf names for synonyms and unclear names', prompt: prompt(refs, 3500, { only: 'shelves' }) });
    for (var i = 0; i < loose.length; i += size) {
      var part = loose.slice(i, i + size);
      var last = Math.min(i + size, loose.length);
      out.push({ label: 'Reading untagged papers ' + (i + 1) + ' to ' + last + ' of ' + loose.length, prompt: prompt(refs, 6000, { loose: part }) });
    }
    return out;
  }

  function jsonIn(text) {
    var s = String(text || '').replace(/```(?:json)?/g, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  function shortName(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s && s.length <= 40 ? s : '';
  }

  /** The AI's answer as proposals, checked against the library; p is what prompt() returned. */
  function parse(answer, p) {
    var o = jsonIn(answer);
    if (!o || typeof o !== 'object') return null;
    var list = shelves(p.refs), by = {}, out = [];
    list.forEach(function (s) { by[U.fold(s.tag)] = s; });
    function real(t) { var s = by[U.fold(t)]; return s ? s.tag : ''; }
    var used = {};
    (p.only === 'papers' || !Array.isArray(o.merge) ? [] : o.merge).forEach(function (m) {
      if (!m || !Array.isArray(m.from)) return;
      var from = [], n = {};
      m.from.forEach(function (t) { var r = real(t); if (r && !used[U.fold(r)]) { used[U.fold(r)] = true; from.push(r); Object.keys(by[U.fold(r)].ids).forEach(function (id) { n[id] = 1; }); } });
      var into = shortName(m.into) || from[0];
      if (from.length < 2 && !(from.length === 1 && U.fold(into) !== U.fold(from[0]))) return;
      out.push(make({ kind: 'merge', from: from, into: real(into) || into, papers: Object.keys(n).length, why: 'Suggested by AI', ai: true }));
    });
    (p.only === 'papers' || !Array.isArray(o.rename) ? [] : o.rename).forEach(function (m) {
      var r = m && real(m.from), to = m && shortName(m.to);
      if (!r || !to || used[U.fold(r)] || U.fold(r) === U.fold(to) && r === to) return;
      used[U.fold(r)] = true;
      out.push(make({ kind: 'rename', from: r, to: to, papers: by[U.fold(r)].count, why: 'Suggested by AI', ai: true }));
    });
    var refsById = {}, groups = {}, order = [];
    p.refs.forEach(function (r) { refsById[r.id] = r; });
    (p.only === 'shelves' || !Array.isArray(o.shelve) ? [] : o.shelve).forEach(function (m) {
      var id = m && p.papers[(m.paper | 0) - 1], name = m && shortName(m.shelf);
      if (!id || !name) return;
      var shelf = real(name) || name, k = U.fold(shelf);
      if (!groups[k]) { groups[k] = { shelf: shelf, refs: [], seen: {} }; order.push(k); }
      if (!groups[k].seen[id]) { groups[k].seen[id] = 1; groups[k].refs.push(refsById[id]); }
    });
    order.forEach(function (k) {
      var g = groups[k];
      out.push(shelveProposal(g.shelf, g.refs, !by[k], 'Suggested by AI'));
      out[out.length - 1].ai = true;
    });
    return out;
  }

  /** AI proposals not already made by the phone: the same shelves merged or renamed, or papers already placed. */
  function fresh(local, ai) {
    var seen = {}, placed = {};
    local.forEach(function (s) {
      if (s.kind === 'shelve') s.ids.forEach(function (id) { placed[id] = 1; });
      else seen[s.kind === 'merge' ? s.from.map(U.fold).sort().join('|') : U.fold(s.from)] = 1;
    });
    return ai.map(function (s) {
      if (s.kind === 'merge' && (seen[s.from.map(U.fold).sort().join('|')])) return null;
      if (s.kind === 'rename' && seen[U.fold(s.from)]) return null;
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

  OWL.organise = { propose: propose, prompt: prompt, steps: steps, parse: parse, fresh: fresh, apply: apply, move: move, key: key, cleanName: cleanName };
})(typeof window !== 'undefined' ? window : global);

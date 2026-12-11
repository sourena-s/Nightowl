/*
 * Your reading network, worked out from the papers in a library (no server):
 * - authors: who writes with the authors you read, and so whom you might read too; a small graph of both, pruned to
 *   the strongest links so it stays readable on a phone;
 * - keywords: words the papers carry (their own keywords, or phrases in their titles) that are not among your keywords,
 *   and papers that mention one of your keywords but do not have it.
 * Pure: takes plain records, returns plain objects. The screen is in views.js (openReadingNetwork).
 */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, M = TESS.model;

  var BIG_TEAM = 30;        // papers with more authors are counted, but make no links (consortia would link everyone)
  var GRAPH_READ = 24;      // at most this many authors you read in the graph
  var GRAPH_SUGGEST = 16;   // and this many you do not read yet
  var LINKS_EACH = 4;       // each author keeps their strongest links only

  var STOP = ('a an and are as at be between by can do does for from has have how in into is it its of on or our than ' +
    'that the their these this those to using use via vs was we were what when which while who why with without ' +
    'study studies analysis new novel based role effect effects evidence across among during after before under over ' +
    'reveals reveal identifies identify associated association towards toward approach model models data review').split(' ');
  var STOP_SET = {};
  STOP.forEach(function (w) { STOP_SET[w] = true; });

  /** One key per person: the family name and the first initial ("Smith, John" and "Smith, J. A." meet). */
  function personKey(name) {
    var p = M.nameParts(String(name || ''));
    var fam = U.fold(p.family).replace(/[^a-z0-9]+/g, ' ').trim();
    if (!fam) return '';
    var given = U.fold(p.given).replace(/[^a-z]+/g, '');
    return fam + '|' + (given ? given.charAt(0) : '');
  }

  /** A name you read (as OpenAlex writes it: "John A. Smith") as the library writes names ("Smith, John A."). */
  function libraryName(label) {
    var s = String(label || '');
    if (s.indexOf(',') >= 0) return s;
    var c = M.cleanNames([s], true);
    return c.length ? c[0] : s;
  }

  /** Text for matching words: lower case, no accents, words between single spaces, a space at each end. */
  function words(s) { return ' ' + U.fold(s).replace(/[^a-z0-9]+/g, ' ').trim() + ' '; }

  function sortBy(list, fn) {
    return list.sort(function (a, b) { var d = fn(b) - fn(a); return d || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
  }

  /**
   * refs: [{ id, authors, tags, keywords, title, abstract, year }]; read: names of the authors you read.
   * Returns { papers, authors, read: [person], suggest: [person], graph: { nodes, links } }.
   * A person: { key, name, papers, ids, read, score, with: [names of authors you read they wrote with] }.
   */
  function authors(refs, read) {
    var people = {}, readKeys = {};
    (read || []).forEach(function (label) {
      var k = personKey(libraryName(label));
      if (k) readKeys[k] = label;
    });
    function person(name) {
      var k = personKey(name);
      if (!k) return null;
      var p = people[k];
      if (!p) p = people[k] = { key: k, name: name, papers: 0, ids: [], read: !!readKeys[k], score: 0, withMap: {}, links: {} };
      if (name.length > p.name.length) p.name = name;   // the fullest form of the name
      return p;
    }
    var pairs = {};
    refs.forEach(function (r) {
      var seen = {}, list = [];
      (r.authors || []).forEach(function (a) {
        var p = person(a);
        if (p && !seen[p.key]) { seen[p.key] = true; list.push(p); }
      });
      list.forEach(function (p) { p.papers++; if (p.ids.length < 50) p.ids.push(r.id); });
      if (list.length < 2 || list.length > BIG_TEAM) return;
      var readHere = list.filter(function (p) { return p.read; });
      var share = 1 / (list.length - 1);
      list.forEach(function (p) {
        if (p.read) return;
        readHere.forEach(function (q) {
          p.score += share;
          p.withMap[q.key] = (p.withMap[q.key] || 0) + 1;
        });
      });
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          var a = list[i].key < list[j].key ? list[i] : list[j], b = a === list[i] ? list[j] : list[i];
          var id = a.key + '\n' + b.key;
          pairs[id] = (pairs[id] || 0) + 1;
        }
      }
    });
    var all = Object.keys(people).map(function (k) { return people[k]; });
    all.forEach(function (p) {
      p.with = sortBy(Object.keys(p.withMap).map(function (k) { return { name: people[k].name, n: p.withMap[k] }; }), function (x) { return x.n; })
        .map(function (x) { return x.name; });
    });
    var readList = sortBy(all.filter(function (p) { return p.read; }), function (p) { return p.papers; });
    // whom to read: those who write with the authors you read most (shared papers, shared fairly in big teams); a
    // single paper with one of them counts less than several
    var suggest = all.filter(function (p) { return !p.read && p.score > 0; });
    suggest.forEach(function (p) { p.rank = p.score + 0.25 * p.with.length + 0.1 * Math.min(p.papers, 10); });
    sortBy(suggest, function (p) { return p.rank; });
    var fallback = false;
    if (!suggest.length) {
      // nobody you read is in this library: the authors it has most papers by
      fallback = true;
      suggest = sortBy(all.filter(function (p) { return !p.read && p.papers >= 2; }), function (p) { return p.papers; });
    }
    var graph = buildGraph(readList.slice(0, GRAPH_READ), suggest.slice(0, GRAPH_SUGGEST), pairs, people);
    var out = function (p) { return { key: p.key, name: p.name, papers: p.papers, ids: p.ids, read: p.read, score: Math.round(p.score * 100) / 100, with: p.with }; };
    return { papers: refs.length, authors: all.length, read: readList.map(out), suggest: suggest.slice(0, 60).map(out),
      readNames: Object.keys(readKeys).length, fallback: fallback, graph: graph };
  }

  /** The graph: those chosen, linked by papers written together; each keeps its strongest links; nobody left alone unless read. */
  function buildGraph(readList, suggest, pairs, people) {
    var inGraph = {};
    readList.concat(suggest).forEach(function (p) { inGraph[p.key] = true; });
    var links = [];
    Object.keys(pairs).forEach(function (id) {
      var ab = id.split('\n');
      if (inGraph[ab[0]] && inGraph[ab[1]]) links.push({ a: ab[0], b: ab[1], n: pairs[id] });
    });
    links.sort(function (x, y) { return y.n - x.n; });
    var count = {}, kept = [];
    links.forEach(function (l) {
      // kept when it is among the strongest of either end
      if ((count[l.a] || 0) < LINKS_EACH || (count[l.b] || 0) < LINKS_EACH) {
        kept.push(l);
        count[l.a] = (count[l.a] || 0) + 1;
        count[l.b] = (count[l.b] || 0) + 1;
      }
    });
    var nodes = readList.concat(suggest).filter(function (p) { return p.read || count[p.key]; }).map(function (p) {
      return { key: p.key, name: p.name, papers: p.papers, ids: p.ids.slice(0, 3), read: p.read, links: count[p.key] || 0 };
    });
    layout(nodes, kept);
    return { nodes: nodes, links: kept };
  }

  /**
   * Places the nodes in a 0..1 square: linked ones pull together, all push apart, a light pull to the middle. The same
   * graph always comes out the same (no randomness).
   */
  function layout(nodes, links) {
    var n = nodes.length, at = {};
    nodes.forEach(function (d, i) {
      var t = (i / Math.max(1, n)) * Math.PI * 2, r = 0.35 + 0.1 * ((i * 7) % 5) / 5;
      d.x = 0.5 + r * Math.cos(t); d.y = 0.5 + r * Math.sin(t);
      at[d.key] = d;
    });
    if (n < 2) { nodes.forEach(function (d) { d.x = 0.5; d.y = 0.5; }); return; }
    var want = 0.9 / Math.sqrt(n);
    for (var step = 0; step < 300; step++) {
      var heat = 0.1 * (1 - step / 300) + 0.005;
      nodes.forEach(function (d) { d.fx = (0.5 - d.x) * 0.02; d.fy = (0.5 - d.y) * 0.02; });
      for (var i = 0; i < n; i++) {
        for (var j = i + 1; j < n; j++) {
          var a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 1e-6;
          var f = want * want / d2 * 0.05;
          a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
        }
      }
      links.forEach(function (l) {
        var a = at[l.a], b = at[l.b], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
        var f = (d - want) / d * 0.1 * Math.min(3, 1 + Math.log(l.n));
        a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
      });
      nodes.forEach(function (d) {
        var m = Math.sqrt(d.fx * d.fx + d.fy * d.fy);
        if (m > heat) { d.fx *= heat / m; d.fy *= heat / m; }
        d.x += d.fx; d.y += d.fy;
      });
    }
    // fit to the square, with a margin
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    nodes.forEach(function (d) { x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x); y0 = Math.min(y0, d.y); y1 = Math.max(y1, d.y); });
    var sx = x1 - x0 || 1, sy = y1 - y0 || 1;
    nodes.forEach(function (d) {
      d.x = Math.round((0.08 + 0.84 * (d.x - x0) / sx) * 1000) / 1000;
      d.y = Math.round((0.08 + 0.84 * (d.y - y0) / sy) * 1000) / 1000;
      delete d.fx; delete d.fy;
    });
  }

  /**
   * refs as above; mine: your keywords. Returns
   * { missing: [{ name, papers, ids, from: 'keywords'|'titles' }], gaps: [{ name, ids }] }:
   * missing are words the papers carry that are not among yours (in at least two papers); gaps are your keywords that
   * papers mention in their title, abstract or own keywords without having them.
   */
  function keywords(refs, mine) {
    var have = {};
    (mine || []).forEach(function (k) { var w = words(k).trim(); if (w) have[w] = true; });
    var own = {}, phrases = {};
    function bump(map, key, name, id) {
      var e = map[key];
      if (!e) e = map[key] = { name: name, ids: [], seen: {} };
      if (e.seen[id]) return;
      e.seen[id] = true;
      e.ids.push(id);
    }
    refs.forEach(function (r) {
      (r.keywords || []).forEach(function (k) {
        var name = U.capital(String(k).replace(/\s+/g, ' ').trim());
        var w = words(name).trim();
        if (!w || w.length < 3 || w.length > 60 || have[w] || /^\d+$/.test(w)) return;
        bump(own, w, name, r.id);
      });
      // two-word phrases in the title, for papers that come without keywords
      var t = words(r.title).trim().split(' ');
      for (var i = 0; i + 1 < t.length; i++) {
        var a = t[i], b = t[i + 1];
        if (STOP_SET[a] || STOP_SET[b] || a.length < 3 || b.length < 3 || /^\d+$/.test(a) || /^\d+$/.test(b)) continue;
        var p = a + ' ' + b;
        if (have[p]) continue;
        bump(phrases, p, U.capital(p), r.id);
      }
    });
    function listOf(map, from, least) {
      return Object.keys(map).map(function (k) { return { name: map[k].name, papers: map[k].ids.length, ids: map[k].ids.slice(0, 200), from: from }; })
        .filter(function (e) { return e.papers >= least; })
        .sort(function (a, b) { return b.papers - a.papers || (a.name < b.name ? -1 : 1); });
    }
    var missing = listOf(own, 'keywords', 2).slice(0, 30);
    if (missing.length < 10) {
      var known = {};
      missing.forEach(function (m) { known[words(m.name).trim()] = true; });
      missing = missing.concat(listOf(phrases, 'titles', 3).filter(function (m) { return !known[words(m.name).trim()]; }).slice(0, 30 - missing.length));
    }
    // your keywords that papers mention but lack
    var text = refs.map(function (r) { return words([r.title, r.abstract, (r.keywords || []).join(' ; ')].join(' ; ')); });
    var tagged = refs.map(function (r) {
      var o = {};
      (r.tags || []).forEach(function (t) { o[words(t).trim()] = true; });
      return o;
    });
    var gaps = [];
    Object.keys(have).forEach(function (w) {
      if (w.length < 3) return;
      var name = null, ids = [];
      for (var i = 0; i < refs.length; i++) {
        if (tagged[i][w]) continue;
        if (text[i].indexOf(' ' + w + ' ') >= 0) ids.push(refs[i].id);
      }
      if (!ids.length) return;
      (mine || []).some(function (k) { if (words(k).trim() === w) { name = k; return true; } return false; });
      gaps.push({ name: name || U.capital(w), ids: ids });
    });
    gaps.sort(function (a, b) { return b.ids.length - a.ids.length || (a.name < b.name ? -1 : 1); });
    return { missing: missing, gaps: gaps.slice(0, 40) };
  }

  TESS.reading = { authors: authors, keywords: keywords, personKey: personKey, libraryName: libraryName };
})(typeof window !== 'undefined' ? window : global);

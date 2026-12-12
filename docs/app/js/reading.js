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
  // drawing units: a label is LABEL high, a letter about CHAR wide; dots RMIN..RMIN+RADD across; GAP between boxes
  // dots: 2 to 3.5 units across the library's range (a quarter of the old 14 at most, so large networks stay legible)
  var LABEL = 11, CHAR = 6.2, RMIN = 2, RADD = 1.5, GAP = 4, RING = 2.2;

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
   * refs: [{ id, authors, authorIds, tags, keywords, title, abstract, year }]; read: names of the authors you read.
   * opts (the deep scan): { readIds: OpenAlex ids of the authors you read, anchors: ids of the authors scanned,
   * inst: { id: institution }, graphRead, graphSuggest }. With authorIds a person is their OpenAlex id, not their name.
   * Returns { papers, authors, read: [person], anchors: [person], suggest: [person], graph }.
   * A person: { key, name, oaId, inst, papers, ids, read, anchor, score, with: [names of the anchors they wrote with] }.
   * Anchors are the authors you read, and in a deep scan also those scanned: suggestions are who writes with them.
   */
  function authors(refs, read, opts) {
    opts = opts || {};
    var people = {}, readKeys = {}, anchorKeys = {};
    (read || []).forEach(function (label) {
      var k = personKey(libraryName(label));
      if (k) readKeys[k] = label;
    });
    (opts.readIds || []).forEach(function (id) { if (id) readKeys['oa:' + id] = id; });
    (opts.anchors || []).forEach(function (id) { if (id) anchorKeys['oa:' + id] = true; });
    var inst = opts.inst || {};
    function person(name, oaId) {
      var k = oaId ? 'oa:' + oaId : personKey(name);
      if (!k) return null;
      var p = people[k];
      if (!p) {
        p = people[k] = { key: k, name: name, oaId: oaId || '', inst: (oaId && inst[oaId]) || '', papers: 0, ids: [], read: !!readKeys[k], score: 0, withMap: {}, co: new Set() };
        p.anchor = p.read || !!anchorKeys[k];
      }
      if (name.length > p.name.length) p.name = name;   // the fullest form of the name
      return p;
    }
    var teams = [];
    refs.forEach(function (r) {
      var seen = {}, list = [];
      (r.authors || []).forEach(function (a, i) {
        var p = person(a, r.authorIds && r.authorIds[i]);
        if (p && !seen[p.key]) { seen[p.key] = true; list.push(p); }
      });
      list.forEach(function (p) { p.papers++; if (p.ids.length < 50) p.ids.push(r.id); });
      if (list.length < 2 || list.length > BIG_TEAM) return;
      teams.push(list);
      var readHere = list.filter(function (p) { return p.anchor; });
      var share = 1 / (list.length - 1);
      list.forEach(function (p) {
        if (p.read) return;
        readHere.forEach(function (q) {
          if (q === p) return;
          p.score += share;
          p.withMap[q.key] = (p.withMap[q.key] || 0) + 1;
        });
      });
      for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) { list[i].co.add(list[j]); list[j].co.add(list[i]); }
    });
    var all = Object.keys(people).map(function (k) { return people[k]; });
    all.forEach(function (p) { p.degree = p.co.size; p.co = null; });
    all.forEach(function (p) {
      p.with = sortBy(Object.keys(p.withMap).map(function (k) { return { name: people[k].name, n: p.withMap[k] }; }), function (x) { return x.n; })
        .map(function (x) { return x.name; });
    });
    var readList = sortBy(all.filter(function (p) { return p.read; }), function (p) { return p.papers; });
    var anchorList = sortBy(all.filter(function (p) { return p.anchor; }), function (p) { return (p.read ? 1e6 : 0) + p.papers; });
    // whom to read: those who write with the authors you read most (shared papers, shared fairly in big teams); a
    // single paper with one of them counts less than several
    var suggest = all.filter(function (p) { return !p.read && p.score > 0; });
    if (opts.anchors) suggest = suggest.filter(function (p) { return !p.anchor; });   // scanned authors are in the graph already
    suggest.forEach(function (p) { p.rank = p.score + 0.25 * p.with.length + 0.1 * Math.min(p.papers, 10); });
    sortBy(suggest, function (p) { return p.rank; });
    var fallback = false;
    if (!suggest.length) {
      // nobody you read is in this library: the authors it has most papers by
      fallback = true;
      suggest = sortBy(all.filter(function (p) { return !p.read && p.papers >= 2; }), function (p) { return p.papers; });
    }
    var gRead = anchorList.slice(0, opts.graphRead || GRAPH_READ), gSuggest = suggest.slice(0, opts.graphSuggest || GRAPH_SUGGEST);
    // papers written together, counted only between those in the graph (the same order as all pairs would give)
    var inG = new Set(gRead.concat(gSuggest)), pairs = {};
    teams.forEach(function (list) {
      var here = list.filter(function (p) { return inG.has(p); });
      for (var i = 0; i < here.length; i++) {
        for (var j = i + 1; j < here.length; j++) {
          var a = here[i].key < here[j].key ? here[i] : here[j], b = a === here[i] ? here[j] : here[i];
          var id = a.key + '\n' + b.key;
          pairs[id] = (pairs[id] || 0) + 1;
        }
      }
    });
    var graph = buildGraph(gRead, gSuggest, pairs, people);
    var out = function (p) {
      return { key: p.key, name: p.name, oaId: p.oaId, inst: p.inst, papers: p.papers, ids: p.ids, read: p.read, anchor: p.anchor,
        score: Math.round(p.score * 100) / 100, with: p.with, degree: p.degree };
    };
    // the most connected authors (most people written with, then most papers): where a deep scan starts
    var top = all.slice().sort(function (a, b) { return b.degree - a.degree || b.papers - a.papers || (a.name < b.name ? -1 : 1); }).slice(0, 100);
    return { papers: refs.length, authors: all.length, read: readList.map(out), anchors: anchorList.map(out), suggest: suggest.slice(0, 60).map(out), top: top.map(out),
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
    var count = {}, kept = [], up = {};
    function find(k) { if (up[k] === undefined) up[k] = k; while (up[k] !== k) { up[k] = up[up[k]]; k = up[k]; } return k; }
    function keep(l) { l.kept = true; kept.push(l); count[l.a] = (count[l.a] || 0) + 1; count[l.b] = (count[l.b] || 0) + 1; }
    // first the strongest links that hold together whatever is connected (pruning never splits the graph), then
    // each author's strongest links
    links.forEach(function (l) { var a = find(l.a), b = find(l.b); if (a !== b) { up[a] = b; keep(l); } });
    links.forEach(function (l) {
      if (!l.kept && ((count[l.a] || 0) < LINKS_EACH || (count[l.b] || 0) < LINKS_EACH)) keep(l);
    });
    kept.forEach(function (l) { delete l.kept; });
    links.forEach(function (l) { delete l.kept; });
    kept.sort(function (x, y) { return y.n - x.n; });
    var nodes = readList.concat(suggest).filter(function (p) { return p.anchor || count[p.key]; }).map(function (p) {
      return { key: p.key, name: p.name, oaId: p.oaId, inst: p.inst, papers: p.papers, ids: p.ids.slice(0, 3), read: p.read, anchor: p.anchor,
        links: count[p.key] || 0, degree: p.degree };
    });
    centrality(nodes, people);
    var groups = clusters(nodes, links);
    var top = nodes.reduce(function (m, d) { return Math.max(m, d.papers); }, 1);
    nodes.forEach(function (d) {
      d.r = Math.round((RMIN + RADD * Math.sqrt(d.papers / top)) * 10) / 10;
      d.label = M.nameParts(d.name).family;
      d.lw = Math.round(d.label.length * CHAR + 2);
    });
    var parts = pieces(nodes, kept);
    var most = kept.reduce(function (m, l) { return Math.max(m, l.n); }, 0);
    return { nodes: nodes, links: kept, clusters: groups, parts: parts, most: most };
  }

  /**
   * The graph's unconnected pieces, largest first (then by papers); authors linked to nobody drawn make one last piece,
   * 'alone'. Each piece is laid out on its own, nothing overlapping: { nodes, links, alone, box: { x0, y0, x1, y1 } }.
   */
  function pieces(nodes, links) {
    var up = {};
    function find(k) { while (up[k] !== k) { up[k] = up[up[k]]; k = up[k]; } return k; }
    nodes.forEach(function (d) { up[d.key] = d.key; });
    links.forEach(function (l) { var a = find(l.a), b = find(l.b); if (a !== b) up[a] = b; });
    var by = {}, alone = [];
    nodes.forEach(function (d) {
      if (!d.links) { alone.push(d); return; }
      var k = find(d.key);
      (by[k] = by[k] || []).push(d);
    });
    var weight = function (list) { return list.reduce(function (m, d) { return m + d.papers; }, 0); };
    var lists = Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, b) { return b.length - a.length || weight(b) - weight(a) || (a[0].name < b[0].name ? -1 : 1); });
    if (alone.length) lists.push(alone);
    return lists.map(function (list) {
      var keys = {};
      list.forEach(function (d) { keys[d.key] = true; });
      var own = links.filter(function (l) { return keys[l.a]; });
      layout(list, own);
      var side = 60 * Math.sqrt(list.length);
      list.forEach(function (d) { d.x *= side; d.y *= side; });
      ringClusters(list);
      spread(list);
      var box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      list.forEach(function (d) {
        var b = boxOf(d);
        box.x0 = Math.min(box.x0, b.x0); box.y0 = Math.min(box.y0, b.y0); box.x1 = Math.max(box.x1, b.x1); box.y1 = Math.max(box.y1, b.y1);
      });
      ['x0', 'y0', 'x1', 'y1'].forEach(function (k) { box[k] = Math.round(box[k]); });
      return { nodes: list, links: own, alone: list === alone, box: box };
    });
  }

  /**
   * Several groups (clusters) in one network: each group's authors on a circle of its own, round where the group stood
   * in the layout, in the order they stood round it (so the links between them cross little); the circles then moved
   * apart until none overlaps another, each as a whole. One group, or a piece of authors linked to nobody: as laid out.
   */
  function ringClusters(nodes) {
    var by = {}, groups = [];
    nodes.forEach(function (d) {
      if (!d.links) return;
      if (!by[d.cluster]) { by[d.cluster] = { list: [] }; groups.push(by[d.cluster]); }
      by[d.cluster].list.push(d);
    });
    if (groups.length < 2) return;
    groups.forEach(function (g) {
      var cx = 0, cy = 0;
      g.list.forEach(function (d) { cx += d.x; cy += d.y; });
      cx /= g.list.length; cy /= g.list.length;
      // the circle's length: room for each author's dot and label side by side
      var around = g.list.reduce(function (t, d) { return t + Math.max(2 * (d.r + (d.read ? RING : 0)), d.lw) + 2 * GAP; }, 0);
      g.r = g.list.length < 2 ? 0 : Math.max(18, around / (2 * Math.PI));
      g.x = cx; g.y = cy;
      // in the order they stood round the group's middle (ties by name: always the same for the same graph)
      g.list.sort(function (a, b) { return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx) || (a.key < b.key ? -1 : 1); });
      g.at = g.list.length ? Math.atan2(g.list[0].y - cy, g.list[0].x - cx) : 0;
    });
    // the circles apart (as wholes), the largest staying most in place
    var pad = 2 * GAP + LABEL;
    for (var round = 0; round < 300; round++) {
      var moved = false;
      for (var i = 0; i < groups.length; i++) {
        for (var j = i + 1; j < groups.length; j++) {
          var a = groups[i], b = groups[j], dx = b.x - a.x, dy = b.y - a.y, dist = Math.sqrt(dx * dx + dy * dy);
          var need = a.r + b.r + pad + Math.max(a.r, b.r) * 0.15;
          if (dist >= need) continue;
          moved = true;
          if (dist < 0.01) { dx = 1; dy = (i + j) % 2 ? 1 : -1; dist = Math.sqrt(2); }
          var push = (need - dist) / 2, wa = b.list.length / (a.list.length + b.list.length), wb = 1 - wa;
          a.x -= dx / dist * push * 2 * wa; a.y -= dy / dist * push * 2 * wa;
          b.x += dx / dist * push * 2 * wb; b.y += dy / dist * push * 2 * wb;
        }
      }
      if (!moved) break;
    }
    groups.forEach(function (g) {
      var n = g.list.length;
      g.list.forEach(function (d, k) {
        var t = g.at + k * 2 * Math.PI / n;
        d.x = g.x + g.r * Math.cos(t); d.y = g.y + g.r * Math.sin(t);
      });
    });
  }

  /** What a node takes: its dot, and its label under it. */
  function boxOf(d) {
    var r = d.r + (d.read ? RING : 0), half = Math.max(r, d.lw / 2);
    return { x0: d.x - half, x1: d.x + half, y0: d.y - r, y1: d.y + r + 2 + LABEL };
  }

  /** Moves the nodes apart until no dot or label overlaps another (always the same way for the same graph). */
  function spread(nodes) {
    for (var round = 0; round < 400; round++) {
      var moved = false;
      for (var i = 0; i < nodes.length; i++) {
        for (var j = i + 1; j < nodes.length; j++) {
          var a = nodes[i], b = nodes[j], p = boxOf(a), q = boxOf(b);
          var ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) + GAP, oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) + GAP;
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          // apart along the shorter way out; the same place: the later one goes right
          if (ox < oy) { var sx = (a.x < b.x || (a.x === b.x && i < j)) ? -1 : 1; a.x += sx * ox / 2; b.x -= sx * ox / 2; }
          else { var sy = (a.y < b.y || (a.y === b.y && i < j)) ? -1 : 1; a.y += sy * oy / 2; b.y -= sy * oy / 2; }
        }
      }
      if (!moved) break;
    }
    nodes.forEach(function (d) { d.x = Math.round(d.x * 10) / 10; d.y = Math.round(d.y * 10) / 10; });
  }

  /**
   * Degree centrality: how many people each author wrote with in the whole library (papers of up to BIG_TEAM authors),
   * as a share of everyone else (centrality, 0..1), and a step 0..4 for colour, relative to the most connected author
   * in the graph.
   */
  function centrality(nodes, people) {
    var everyone = Math.max(1, Object.keys(people).length - 1);
    var most = nodes.reduce(function (m, d) { return Math.max(m, d.degree); }, 1);
    nodes.forEach(function (d) {
      d.centrality = Math.round(d.degree / everyone * 1000) / 1000;
      d.step = Math.min(4, Math.floor(d.degree / most * 5));
    });
  }

  /**
   * Groups of authors who write together much more than with the rest (modularity, Louvain's local moves, weighted by
   * the papers written together; all links between them count, not only those drawn). Sets d.cluster; returns the
   * number of groups. The same graph always gives the same groups.
   */
  function clusters(nodes, links) {
    var idx = {}, n = nodes.length;
    nodes.forEach(function (d, i) { idx[d.key] = i; d.cluster = i; });
    var adj = nodes.map(function () { return {}; }), k = nodes.map(function () { return 0; }), m2 = 0;
    links.forEach(function (l) {
      var a = idx[l.a], b = idx[l.b];
      if (a === undefined || b === undefined) return;
      adj[a][b] = (adj[a][b] || 0) + l.n; adj[b][a] = (adj[b][a] || 0) + l.n;
      k[a] += l.n; k[b] += l.n; m2 += 2 * l.n;
    });
    if (!m2) return n;
    var tot = k.slice(), cl = nodes.map(function (d, i) { return i; });
    for (var round = 0, moved = true; moved && round < 50; round++) {
      moved = false;
      for (var i = 0; i < n; i++) {
        var own = cl[i], w = {};
        Object.keys(adj[i]).forEach(function (j) { w[cl[j]] = (w[cl[j]] || 0) + adj[i][j]; });
        tot[own] -= k[i];
        var best = own, gain = (w[own] || 0) - tot[own] * k[i] / m2;
        Object.keys(w).forEach(function (c) {
          c = Number(c);
          var g = w[c] - tot[c] * k[i] / m2;
          if (g > gain + 1e-12) { gain = g; best = c; }
        });
        tot[best] += k[i];
        if (best !== own) { cl[i] = best; moved = true; }
      }
    }
    // numbered 0, 1, ... by size
    var size = {};
    cl.forEach(function (c) { size[c] = (size[c] || 0) + 1; });
    var order = Object.keys(size).map(Number).sort(function (a, b) { return size[b] - size[a] || a - b; }), num = {};
    order.forEach(function (c, i) { num[c] = i; });
    nodes.forEach(function (d, i) { d.cluster = num[cl[i]]; });
    return order.length;
  }

  /**
   * Places the nodes in a 0..1 square: linked ones pull together (strongly within a group, weakly between groups),
   * each group pulls its members to its middle, groups push each other apart, and a light pull to the middle of the
   * square. The same graph always comes out the same (no randomness).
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
      var mid = {};
      nodes.forEach(function (d) {
        var c = mid[d.cluster] || (mid[d.cluster] = { x: 0, y: 0, n: 0 });
        c.x += d.x; c.y += d.y; c.n++;
      });
      nodes.forEach(function (d) {
        var c = mid[d.cluster], pull = c.n > 1 ? 0.06 : 0;
        d.fx = (0.5 - d.x) * 0.02 + (c.x / c.n - d.x) * pull;
        d.fy = (0.5 - d.y) * 0.02 + (c.y / c.n - d.y) * pull;
      });
      for (var i = 0; i < n; i++) {
        for (var j = i + 1; j < n; j++) {
          var a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 1e-6;
          var f = want * want / d2 * (a.cluster === b.cluster ? 0.035 : 0.06);
          a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
        }
      }
      links.forEach(function (l) {
        var a = at[l.a], b = at[l.b], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
        var same = a.cluster === b.cluster;
        var f = (d - want * (same ? 0.6 : 1.3)) / d * (same ? 0.16 : 0.04) * Math.min(3, 1 + Math.log(l.n));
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
    var have = {}, L = TESS.logic, alike = {};
    (mine || []).forEach(function (k) { var w = words(k).trim(); if (w) have[w] = true; });
    // a keyword you have in another spelling or number (Neuron and Neurons, Tumour and Tumor) is not missing
    function same(name) { return L ? (L.keyForms(name)[0] || '') : words(name).trim(); }
    (mine || []).forEach(function (k) { var c = same(k); if (c) alike[c] = true; });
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
        if (!w || w.length < 3 || w.length > 60 || have[w] || /^\d+$/.test(w) || alike[same(name)]) return;
        bump(own, w, name, r.id);
      });
      // two-word phrases in the title, for papers that come without keywords
      var t = words(r.title).trim().split(' ');
      for (var i = 0; i + 1 < t.length; i++) {
        var a = t[i], b = t[i + 1];
        if (STOP_SET[a] || STOP_SET[b] || a.length < 3 || b.length < 3 || /^\d+$/.test(a) || /^\d+$/.test(b)) continue;
        var p = a + ' ' + b;
        if (have[p] || alike[same(p)]) continue;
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
    // your keywords that papers mention but lack: each paper's word runs looked up once (not every keyword against
    // every paper)
    var nameOf = Object.create(null), most = 1, hits = Object.create(null), first = Object.create(null);
    (mine || []).forEach(function (k) { var w = words(k).trim(); if (w && !(w in nameOf)) nameOf[w] = k; });
    Object.keys(have).forEach(function (w) { if (w.length >= 3) { hits[w] = []; var sp = w.split(' '); first[sp[0]] = true; most = Math.max(most, sp.length); } });
    refs.forEach(function (r) {
      var tagged = Object.create(null);
      (r.tags || []).forEach(function (t) { tagged[words(t).trim()] = true; });
      var ws = words([r.title, r.abstract, (r.keywords || []).join(' ; ')].join(' ; ')).trim().split(' '), got = Object.create(null);
      for (var i = 0; i < ws.length; i++) {
        if (!first[ws[i]]) continue;
        var p = '';
        for (var n = 0; n < most && i + n < ws.length; n++) {
          p = n ? p + ' ' + ws[i + n] : ws[i];
          if (hits[p] && !got[p] && !tagged[p]) { got[p] = true; hits[p].push(r.id); }
        }
      }
    });
    var gaps = [];
    Object.keys(hits).forEach(function (w) {
      if (hits[w].length) gaps.push({ name: nameOf[w] || U.capital(w), ids: hits[w] });
    });
    gaps.sort(function (a, b) { return b.ids.length - a.ids.length || (a.name < b.name ? -1 : 1); });
    return { missing: missing, gaps: gaps.slice(0, 40) };
  }

  TESS.reading = { authors: authors, keywords: keywords, personKey: personKey, libraryName: libraryName, boxOf: boxOf, GAP: GAP, RING: RING, LABEL: LABEL };
})(typeof window !== 'undefined' ? window : global);

  // =====================================================================
  // Library tools, help
  // =====================================================================

  function exportLibrary(kind) {
    var refs = S.all({});
    if (!refs.length) { D.toast('Your library is empty.'); return; }
    var day = U.isoDay(Date.now());
    if (kind === 'bib') bridge.saveText('tesseract-library-' + day + '.bib', 'application/x-bibtex', X.libraryToBibtex(refs));
    else if (kind === 'enw') bridge.saveText('tesseract-library-' + day + '.enw', 'application/x-endnote-refer', X.libraryToEndnote(refs));
    else if (kind === 'csl') bridge.saveText('tesseract-library-' + day + '.json', 'application/vnd.citationstyles.csl+json', X.libraryToCsl(refs));
    else bridge.saveText('tesseract-library-' + day + '.ris', 'application/x-research-info-systems', X.libraryToRis(refs));
  }

  // =====================================================================
  // Reading network (three-stripe menu): whom to read and which keywords you may be missing
  // =====================================================================

  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(name, attrs) {
    var el = doc.createElementNS(SVGNS, name);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }

  /**
   * The authors you read and those they write with (from the papers in this library), drawn as a graph pruned to the
   * strongest links; who else to read; keywords the papers carry that you do not have, and papers that mention one of
   * your keywords without having it.
   */
  // the last deep scan (while the app is open): { refs, anchors, readIds, inst, from, at, scanned, missed }
  var deepScan = null;
  // the reading network as you left it, kept on this phone or computer only (in the library's own settings, never in a
  // backup or the account copy): the deep scan's papers, which graph was shown and which of its networks
  var NET_STATE = 'reading_net_state';
  // the network chosen for the Public library: its authors (name, place, size, colour, read) and links, as drawn here;
  // kept on this device only (as the state above)
  var PUBLIC_NET = 'public_network';
  function netOf(part, g) {
    return { at: Date.now(), most: g.most || 1,
      nodes: part.nodes.map(function (d) { return { key: d.key, name: d.name, label: d.label, x: d.x, y: d.y, r: d.r, step: d.step, read: !!d.read }; }),
      links: part.links.map(function (l) { return { a: l.a, b: l.b, n: l.n }; }), box: part.box };
  }
  function publicNet() { try { var o = JSON.parse(S.getMeta(PUBLIC_NET, '') || 'null'); return o && Array.isArray(o.nodes) && o.nodes.length ? o : null; } catch (e) { return null; } }
  function isDefault(part) {
    var n = publicNet();
    if (!n || !part || n.nodes.length !== part.nodes.length) return false;
    var keys = {};
    n.nodes.forEach(function (d) { keys[d.key] = 1; });
    return part.nodes.every(function (d) { return keys[d.key]; });
  }
  // A deep scan keeps no papers: only the authors (name, institution) and who wrote with whom, as anonymous groups of
  // authors (one per paper, with an opaque tag so a later scan does not count the same group twice). Nothing of it goes
  // into a library. Kept on the device as { people: { OpenAlex id: name }, teams: [[ids], ...], tags: [...], ... }.
  function packScan(sc) {
    var people = {};
    var teams = sc.refs.map(function (r) { r.authorIds.forEach(function (id, i) { if (id && !people[id]) people[id] = r.authors[i]; }); return r.authorIds; });
    return { people: people, teams: teams, tags: sc.refs.map(function (r) { return r.id; }), anchors: sc.anchors, readIds: sc.readIds, inst: sc.inst,
      from: sc.from, at: sc.at, scanned: sc.scanned, missed: sc.missed, rounds: sc.rounds };
  }
  function unpackScan(p) {
    if (!p || !Array.isArray(p.teams)) return null;
    var people = p.people || {};
    return { refs: p.teams.map(function (ids, i) { return { id: (p.tags && p.tags[i]) || 't' + i, authorIds: ids, authors: ids.map(function (id) { return people[id] || ''; }) }; }),
      anchors: p.anchors || [], readIds: p.readIds || [], inst: p.inst || {}, from: p.from, at: p.at, scanned: p.scanned, missed: p.missed, rounds: p.rounds };
  }
  /** An opaque tag for a paper (not its id): enough to tell two groups apart, nothing to find the paper by. */
  function teamTag(id) { var x = 5381; id = String(id); for (var i = 0; i < id.length; i++) x = ((x << 5) + x + id.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
  function loadNetState() {
    try { var o = JSON.parse(S.getMeta(NET_STATE, '') || 'null'); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
  }

  function openReadingNetwork() {
    var R = TESS.reading;
    var kept = loadNetState();
    if (!deepScan && kept && kept.scan) deepScan = unpackScan(kept.scan);
    var mode = deepScan && kept && kept.mode === 'deep' ? 'deep' : deepScan && !kept ? 'deep' : 'library';
    function saveNetState() {
      try { S.setMeta(NET_STATE, JSON.stringify({ scan: deepScan ? packScan(deepScan) : null, mode: mode, part: partAt })); } catch (e) { /* too large to keep: the next visit starts afresh */ }
    }
    var body = h('div.reading');
    var view = frame('Reading network', null, body);
    push(view);
    function mine() {
      var ks = S.tagCounts().map(function (t) { return t.tag; });
      return ks;
    }
    function own() { return !(visit && S === visit.store); }
    function render() {
      D.clear(body);
      var refs = S.readingRefs ? S.readingRefs() : S.all().map(function (r) {
        return { id: r.id, authors: r.authors || [], tags: r.tags || [], keywords: r.keywords || [], title: r.title || '', abstract: r.abstract || '' };
      });
      if (!refs.length) { body.appendChild(h('p.sheet-note.reading-empty', 'Add papers to your library to see your reading network.')); return; }
      var reading = S.follows().filter(function (f) { return f.kind === 'author'; }).map(function (f) { return f.label; });
      var lib = R.authors(refs, reading), K = R.keywords(refs, mine().filter(function (k) { return !G.isStatus || !G.isStatus(k); }));
      lastLib = lib;
      var deep = mode === 'deep' && deepScan;
      var A = deep ? R.authors(deepScan.refs, [], { readIds: deepScan.readIds, anchors: deepScan.anchors, inst: deepScan.inst, graphRead: 30, graphSuggest: 24 }) : lib;
      where = deep ? ' since ' + deepScan.from : ' in your library';
      if (deep) body.appendChild(h('p.sheet-note.reading-sum', 'Deep scan of ' + plural(deepScan.scanned, 'author') + ' (OpenAlex): ' +
        plural(A.papers, 'paper') + ' since ' + deepScan.from + ', ' + plural(A.authors, 'author') + '.' + (deepScan.missed ? ' ' + plural(deepScan.missed, 'author') + ' not found.' : '')));
      else body.appendChild(h('p.sheet-note.reading-sum', plural(A.papers, 'paper') + ', ' + plural(A.authors, 'author') + '. ' +
        (reading.length ? 'You read ' + plural(reading.length, 'author') + '; ' + A.read.length + ' of them ' + (A.read.length === 1 ? 'is' : 'are') + ' in these papers.' : 'You read no authors yet.')));

      body.appendChild(h('h2.section-title', 'Graph'));
      body.appendChild(h('div.rg-mode',
        deepScan ? h('div.rg-seg', { role: 'tablist' },
          h('button.rg-seg-btn', { type: 'button', role: 'tab', 'aria-selected': deep ? 'false' : 'true', onclick: guard(function () { if (mode !== 'library') { mode = 'library'; partAt = 0; saveNetState(); render(); } }) }, 'Your library'),
          h('button.rg-seg-btn', { type: 'button', role: 'tab', 'aria-selected': deep ? 'true' : 'false', onclick: guard(function () { if (mode !== 'deep') { mode = 'deep'; partAt = 0; saveNetState(); render(); } }) }, 'Deep scan')) : null,
        // on the deep scan's graph: scan further from it (its most connected authors not scanned yet), adding to it, as
        // many times as you like; on your library's: a deep scan from your library
        h('button.btn.btn-quiet.rg-deep', { type: 'button', onclick: guard(function () { if (deep) askDeepScan(lib, null, A); else askDeepScan(lib); }) }, icon('search', 16),
          deep ? 'Scan further' : deepScan ? 'New deep scan' : 'Deep scan')));
      lastShown = deep ? A : null;
      body.appendChild(drawGraph(A.graph));
      var most = A.graph.nodes.reduce(function (m, d) { return Math.max(m, d.degree); }, 0);
      var together = A.graph.most;
      body.appendChild(h('div.reading-legend',
        h('span.reading-legend-row', h('span', 'Co-authors'), h('span', '1'), h('span.reading-ramp', [0, 1, 2, 3, 4].map(function (i) { return h('span.rg-swatch.rg-step' + i); })),
          most ? h('span', String(most)) : null),
        together ? h('span.reading-legend-row', h('span', 'Papers together'), h('span', '1'), h('span.reading-ramp', (together > 1 ? [0, 1, 2, 3, 4] : [2]).map(function (i) { return h('span.rg-eswatch.rg-e' + i); })),
          together > 1 ? String(together) : '') : null,
        h('span.reading-legend-row', h('span.reading-key'), 'You read', h('span.reading-key.is-new'), A.fallback ? 'Most papers' : 'To read'),
        A.graph.clusters > 1 && A.graph.clusters < A.graph.nodes.length ? h('span.reading-legend-note', plural(A.graph.clusters, 'group') + ' who write together, each round a circle of its own (modularity)') : null,
        h('span.help-note.reading-legend-note', 'Tap an author for their full name and affiliation')));

      body.appendChild(h('h2.section-title', A.fallback ? 'Authors with the most papers here' : 'Authors to read'));
      if (A.fallback) body.appendChild(h('p.sheet-note', reading.length ? 'None of the authors you read is in this library yet.' : 'Read an author to see who writes with them.'));
      if (!A.suggest.length) body.appendChild(h('p.sheet-note', 'No suggestions yet.'));
      A.suggest.slice(0, 25).forEach(function (p) {
        var hint = (p.with.length ? 'With ' + p.with.slice(0, 3).map(displayName).join(', ') + (p.with.length > 3 ? ' and ' + (p.with.length - 3) + ' more' : '') + ' \u2013 ' : '') +
          plural(p.papers, 'paper') + where + (p.inst ? ' \u2013 ' + p.inst : '');
        body.appendChild(row('person', displayName(p.name), hint, function () { openAuthorFrom(p); }));
      });
      if (A.read.length) {
        body.appendChild(h('h2.section-title', 'Authors you read'));
        A.read.forEach(function (p) { body.appendChild(row('person', displayName(p.name), plural(p.papers, 'paper') + where, function () { openAuthorFrom(p); })); });
      }

      body.appendChild(h('h2.section-title', 'Keywords you may be missing'));
      if (!K.missing.length) body.appendChild(h('p.sheet-note', 'None found: your keywords cover the papers\u2019 own.'));
      else body.appendChild(h('p.sheet-note', 'Words in your papers\u2019 keywords or titles that are not among your keywords.'));
      K.missing.forEach(function (m) {
        body.appendChild(row('tag', m.name, plural(m.papers, 'paper') + (m.from === 'titles' ? ', in titles' : ''), function () { offerKeyword(m.name, m.ids, true); }));
      });

      body.appendChild(h('h2.section-title', 'Papers missing your keywords'));
      if (!K.gaps.length) body.appendChild(h('p.help-note.sheet-note', 'Every paper that mentions one of your keywords has it.'));
      else body.appendChild(h('p.help-note.sheet-note', 'They mention the keyword in the title, abstract or keywords, but do not have it.'));
      K.gaps.forEach(function (g) {
        body.appendChild(row('tag', g.name, plural(g.ids.length, 'paper') + ' without it', function () { offerKeyword(g.name, g.ids, false); }));
      });
    }
    function row(ic, label, hint, action) {
      return h('button.tool', { type: 'button', onclick: guard(action) },
        icon(ic), h('span.tool-text', h('span.tool-label', label), hint ? h('span.tool-hint', hint) : null));
    }
    var where = ' in your library', lastLib = null, lastShown = null;
    // the author is found online through one of their papers here, so namesakes are left out (a deep scan knows them)
    function openAuthorFrom(p) {
      if (p.oaId) { openPerson({ id: p.oaId, name: displayName(p.name), orcid: '', institution: p.inst || '', works: 0, topics: [] }, null); return; }
      openAuthor(p.name, p.ids.length ? S.get(p.ids[0]) : null);
    }
    /**
     * Deep scan: the most connected authors in your library and the authors you read, their papers of the last years
     * from OpenAlex with all their co-authors, and the graph from those instead of your library alone.
     */
    /**
     * deepA: the deep scan's graph shown (Scan further: its most connected authors not scanned yet). On the deep scan's
     * graph, a scan (further, or of one network) adds to it, over the same years, as many times as you like.
     */
    function askDeepScan(lib, subset, deepA) {
      var st = { n: 20, years: 10 };
      var further = !!(deepScan && mode === 'deep');
      var anchored = {};
      if (further) (deepScan.anchors || []).forEach(function (id) { anchored[id] = 1; });
      // scanned already: not again
      if (further && subset) subset = subset.filter(function (d) { return !(d.oaId && anchored[d.oaId]); });
      var pool = deepA ? deepA.top.filter(function (p) { return p.oaId && !anchored[p.oaId]; }) : null;
      if ((subset && !subset.length) || (pool && !pool.length)) { D.toast('Every author here has been scanned already'); return; }
      function choices(key, list, label) {
        var row = h('div.chip-wrap.flush');
        function sync() { Array.prototype.forEach.call(row.children, function (c) { c.classList.toggle('is-on', Number(c.getAttribute('data-v')) === st[key]); }); }
        list.forEach(function (v) { row.appendChild(h('button.chip', { type: 'button', 'data-v': String(v), onclick: function () { st[key] = v; sync(); } }, label(v))); });
        sync();
        return row;
      }
      var reads = S.follows().filter(function (f) { return f.kind === 'author' && /author\.id:(A\d+)/.test(f.oa); });
      // a network chosen above the graph: only its authors (at most 50, those with most papers first)
      if (subset) subset = subset.slice().sort(function (a, b) { return (b.read ? 1 : 0) - (a.read ? 1 : 0) || b.papers - a.papers; }).slice(0, 50);
      var entry = D.sheet({ title: subset ? 'Deep scan this network' : pool ? 'Scan further' : 'Deep scan' }, h('div.sheet-pad',
        pool ? h('p.sheet-note.flush', 'The most connected authors of this deep scan not scanned yet (' + plural(pool.length, 'author') + ' left): all their papers since ' + deepScan.from +
          ' and everyone they wrote them with, added to the graph. Scan further again afterwards as often as you like.')
        : subset ? h('p.sheet-note.flush', 'Only the ' + plural(subset.length, 'author') + ' of this network' + (further ? ' not scanned yet' : '') + ': ' +
          subset.slice(0, 6).map(function (d) { return displayName(d.name); }).join(', ') + (subset.length > 6 ? ' and ' + (subset.length - 6) + ' more' : '') +
          '. All their papers of the last years and everyone they wrote them with, from OpenAlex.')
        : h('p.sheet-note.flush', 'The most connected authors in your library' + (reads.length ? ' and the ' + plural(reads.length, 'author') + ' you read' : '') +
          ': all their papers of the last years and everyone they wrote them with, from OpenAlex. The graph is then drawn from those papers.'),
        subset ? null : h('p.read-label.sheet-note.flush', 'Authors'), subset ? null : choices('n', [10, 20, 30, 50], function (v) { return String(v); }),
        // adding to a deep scan: its years
        further ? h('p.sheet-note.flush', 'Added to the deep scan (papers since ' + deepScan.from + ').') : h('p.read-label.sheet-note.flush', 'Years'),
        further ? null : choices('years', [5, 10, 20], function (v) { return 'Last ' + v; }),
        h('p.help-note.sheet-note.flush', 'With many authors this takes a few minutes. A free OpenAlex key (Export and settings) raises the daily allowance.'),
        h('div.sheet-buttons',
          h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
          h('button.btn.btn-primary', { type: 'button', onclick: guard(function () { entry.close(); runDeepScan(lib, reads, st.n, st.years, subset, further ? deepScan : null, pool); }) }, 'Scan'))));
    }
    /** base: the deep scan this one adds to (its years; its papers and authors kept); pool: Scan further's authors. */
    function runDeepScan(lib, reads, n, years, subset, base, pool) {
      var from = base ? base.from : new Date().getFullYear() - years + 1;
      var idOf = function (f) { return /author\.id:(A\d+)/.exec(f.oa)[1]; };
      var todo = [];
      if (pool) {
        // further: the deep scan's most connected authors not scanned yet (their OpenAlex ids known)
        todo = pool.slice(0, n).map(function (p) { return { name: p.name, id: p.oaId }; });
      } else if (subset) {
        // a network's authors: by their OpenAlex id when known (a deep scan, or an author you read), else through a paper
        var readById = {};
        reads.forEach(function (f) { readById[R.personKey(R.libraryName(f.label))] = idOf(f); });
        subset.forEach(function (d) {
          var id = d.oaId || (d.read && readById[d.key]) || '';
          todo.push({ name: d.name, id: id, ref: !id && d.ids && d.ids.length ? S.get(d.ids[0]) : null });
        });
      } else {
        // who: the authors you read (their OpenAlex ids are known), then the most connected in your library
        todo = reads.map(function (f) { return { name: f.label, id: idOf(f), read: true }; });
        var readKeys = {};
        lib.read.forEach(function (p) { readKeys[p.key] = true; });
        lib.top.filter(function (p) { return !readKeys[p.key] && p.degree > 0; }).slice(0, n).forEach(function (p) {
          todo.push({ name: p.name, ref: p.ids.length ? S.get(p.ids[0]) : null });
        });
      }
      var works = {}, inst = {}, anchors = [], missed = 0, stopped = false, finished = false;
      var line = h('p.rg-scan-line', 'Starting\u2026'), fill = h('span.rg-scan-fill'), counter = h('p.rg-scan-count', '');
      var entry = D.sheet({ title: 'Deep scan', onClose: function () { if (!finished) stopped = true; } }, h('div.sheet-pad',
        line, h('div.rg-scan-bar', fill), counter,
        h('div.sheet-buttons', h('button.btn.btn-quiet', { type: 'button', onclick: function () { stopped = true; entry.close(); } }, 'Stop'))));
      function papers() { return Object.keys(works).length; }
      // three authors at a time (OpenAlex answers them side by side; one after another took minutes)
      var nextAt = 0, running = 0, over = 0;
      function launch() {
        while (running < 3 && nextAt < todo.length && !stopped) run(nextAt++);
        if ((stopped || over >= todo.length) && running === 0) finish();
      }
      function run(i) {
        var t = todo[i];
        running++;
        line.textContent = (over + running) + ' of ' + todo.length + ': ' + displayName(t.name);
        function one() { running--; over++; fill.style.width = Math.round(over / todo.length * 100) + '%'; launch(); }
        function scan(id) {
          O.coauthorWorks(id, from, guard(function (res) {
            if (res.works.length) anchors.push(id); else missed++;
            res.works.forEach(function (w) {
              if (!works[w.id]) works[w.id] = w;
              w.authors.forEach(function (a) { if (a.inst && !inst[a.id]) inst[a.id] = a.inst; });
            });
            counter.textContent = plural(papers(), 'paper') + ' so far';
            one();
          }));
        }
        if (t.id) { scan(t.id); return; }
        O.resolveAuthor(t.ref, t.name, guard(function (res) {
          if (res && res.author && res.author.id) scan(res.author.id);
          else { missed++; one(); }
        }));
      }
      function step() { launch(); }
      function finish() {
        if (finished) return;
        finished = true;
        entry.close();
        var refs = Object.keys(works).map(function (k) {
          var w = works[k];
          return { id: teamTag(w.id), authors: w.authors.map(function (a) { return R.libraryName(a.name); }), authorIds: w.authors.map(function (a) { return a.id; }) };
        });
        if (!refs.length) {
          D.dialog({ title: 'Deep scan found nothing', body: missed ? 'OpenAlex could not be reached, or did not know these authors.' : 'Nothing was scanned.', cancel: 'Close' });
          return;
        }
        var added = refs.length;
        if (base) {
          // added to the deep scan before: its papers, scanned authors and institutions kept, the new ones joined
          var have = {};
          base.refs.forEach(function (r) { have[r.id] = 1; });
          added = refs.filter(function (r) { return !have[r.id]; }).length;
          refs = base.refs.concat(refs.filter(function (r) { return !have[r.id]; }));
          anchors = (base.anchors || []).concat(anchors.filter(function (id) { return (base.anchors || []).indexOf(id) < 0; }));
          Object.keys(base.inst || {}).forEach(function (k) { if (!inst[k]) inst[k] = base.inst[k]; });
          missed += base.missed || 0;
        }
        deepScan = { refs: refs, anchors: anchors, readIds: reads.map(function (f) { return /author\.id:(A\d+)/.exec(f.oa)[1]; }), inst: inst, from: from, at: Date.now(),
          scanned: anchors.length, missed: missed, rounds: (base && base.rounds || 1) + (base ? 1 : 0) };
        mode = 'deep'; partAt = 0;
        saveNetState();
        render();
        D.toast(base ? 'Scanned further: ' + plural(added, 'new paper') + ', ' + plural(refs.length, 'paper') + ' in all' + (stopped ? ' (stopped early)' : '')
          : 'Deep scan: ' + plural(refs.length, 'paper') + (stopped ? ' (stopped early)' : ''));
      }
      step(0);
    }
    /** 0..4: the colour step of a link with n papers together, when the most any two wrote together is most. */
    function linkStep(n, most) { return most <= 1 ? 2 : Math.round((n - 1) / (most - 1) * 4); }
    // the piece of the graph shown (kept while the screen is open), and what was found online about each author
    var partAt = (kept && kept.mode === mode && Number(kept.part)) || 0, found = {};   // the network you left on
    /** The graph, one unconnected piece at a time (chosen above it, largest first); two fingers zoom and pan it. */
    function drawGraph(g) {
      var wrap = h('div.reading-graph-wrap');
      // the networks: pieces of linked authors (authors linked to nobody are left out)
      var nets = g.parts.filter(function (p) { return !p.alone; });
      var lone = g.parts.filter(function (p) { return p.alone; }).reduce(function (m, p) { return m + p.nodes.length; }, 0);
      if (!nets.length) { wrap.appendChild(h('p.sheet-note', 'No authors here wrote together yet.')); return wrap; }
      if (partAt >= nets.length) partAt = 0;
      var chips = [];
      if (nets.length > 1 || lone) {
        wrap.appendChild(h('p.rg-parts-note', (nets.length > 1 ? plural(nets.length, 'network') + ', largest first' : '1 network') +
          (lone ? '; ' + plural(lone, 'author') + ' linked to nobody left out' : '')));
      }
      if (nets.length > 1) {
        wrap.appendChild(h('div.rg-parts', { role: 'tablist' }, nets.map(function (p, i) {
          var c = h('button.rg-part', { type: 'button', role: 'tab', onclick: guard(function () { partAt = i; saveNetState(); show(); }) }, plural(p.nodes.length, 'author'));
          chips.push(c);
          return c;
        })));
      }
      var rescan = h('button.btn.btn-quiet.rg-rescan', { type: 'button', onclick: guard(function () { askDeepScan(lastLib, nets[partAt].nodes); }) });
      var box = h('div.reading-graph');
      var fitBtn = h('button.rg-fit', { type: 'button', hidden: true }, 'Fit');
      wrap.appendChild(h('div.reading-graph-frame', box, fitBtn, h('span.help-note.rg-hint', 'Two fingers: zoom and move')));
      // one network: the Deep scan button above already scans it
      if (nets.length > 1) wrap.appendChild(rescan);
      // this network as the Public library's (its graph button there shows it in place of the chips)
      var useBtn = h('button.btn.btn-quiet.rg-use', { type: 'button', onclick: guard(function () {
        var part = nets[partAt];
        if (isDefault(part)) { S.setMeta(PUBLIC_NET, ''); paintUse(); D.toast('No network in the Public library'); return; }
        S.setMeta(PUBLIC_NET, JSON.stringify(netOf(part, g)));
        paintUse();
        D.toast('This network is in the Public library: its graph button, beside the search');
      }) });
      function paintUse() {
        if (!useBtn) return;
        var on = isDefault(nets[partAt]);
        D.clear(useBtn);
        useBtn.appendChild(icon(on ? 'check' : 'network', 16));
        useBtn.appendChild(doc.createTextNode(on ? 'The Public library\u2019s network (tap to remove)' : 'Use this network in the Public library'));
        useBtn.classList.toggle('is-on', on);
      }
      wrap.appendChild(useBtn);
      var svg = null, vb = null, fit = null, lastGesture = 0, sel = null;
      function r1(v) { return Math.round(v * 10) / 10; }
      var nodeEls = [], linkEls = [];
      function setVB(v) {
        vb = v;
        svg.setAttribute('viewBox', [v.x, v.y, v.w, v.w].map(r1).join(' '));
        // zoomed in or out, dots, labels and lines keep their size on the screen
        var z = v.w / fit.w;
        nodeEls.forEach(function (n) { n.el.setAttribute('transform', 'translate(' + n.d.x + ' ' + n.d.y + ') scale(' + z.toFixed(4) + ')'); });
        linkEls.forEach(function (l) { l.el.setAttribute('stroke-width', (l.w * z).toFixed(2)); });
        fitBtn.hidden = Math.abs(v.w - fit.w) < 0.5 && Math.abs(v.x - fit.x) < 0.5 && Math.abs(v.y - fit.y) < 0.5;
      }
      fitBtn.addEventListener('click', guard(function () { setVB({ x: fit.x, y: fit.y, w: fit.w }); }));
      function show() {
        chips.forEach(function (c, i) { c.setAttribute('aria-selected', i === partAt ? 'true' : 'false'); });
        var part = nets[partAt], at = {};
        D.clear(box);
        sel = null; nodeEls = []; linkEls = [];
        rescan.textContent = 'Deep scan this network (' + plural(part.nodes.length, 'author') + ')';
        if (typeof paintUse === 'function') paintUse();
        var pad = 10, bw = part.box.x1 - part.box.x0, bh = part.box.y1 - part.box.y0, side = Math.max(bw + 2 * pad, bh + 2 * pad, 340);   // at least a phone's width: labels stay small
        fit = { x: part.box.x0 + bw / 2 - side / 2, y: part.box.y0 + bh / 2 - side / 2, w: side };
        svg = svgEl('svg', { role: 'img', 'aria-label': 'Reading network graph', preserveAspectRatio: 'xMidYMid meet' });
        part.nodes.forEach(function (d) { at[d.key] = d; });
        // a link's colour: how many papers the two wrote together (5 steps of one orange, as in the legend)
        part.links.forEach(function (l) {
          var a = at[l.a], b = at[l.b];
          var w = r1(1.2 + 1.2 * (l.n - 1) / Math.max(1, g.most - 1));
          svg.appendChild(svgEl('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, 'class': 'rg-link rg-e' + linkStep(l.n, g.most), 'stroke-width': w }));
          linkEls.push({ el: svg.lastChild, w: w });
          var tip = svgEl('title');
          tip.textContent = plural(l.n, 'paper') + ' together';
          svg.lastChild.appendChild(tip);
        });
        part.nodes.forEach(function (d) {
          // colour: degree centrality (5 steps of one blue); a ring: an author you read; the surname under it
          var gr = svgEl('g', { 'class': 'rg-node rg-step' + d.step + (d.read ? ' is-read' : ' is-new'), tabindex: '0' });
          var rr = d.read ? d.r + R.RING : d.r;
          if (d.read) gr.appendChild(svgEl('circle', { 'class': 'rg-ring', cx: 0, cy: 0, r: r1(d.r + R.RING - 0.8) }));
          gr.appendChild(svgEl('circle', { 'class': 'rg-dot', cx: 0, cy: 0, r: d.r }));
          var t = svgEl('text', { x: 0, y: r1(rr + 1 + R.LABEL * 0.82), 'text-anchor': 'middle' });
          t.textContent = d.label;
          gr.appendChild(t);
          var tip = svgEl('title');
          tip.textContent = displayName(d.name);
          gr.appendChild(tip);
          gr.addEventListener('click', guard(function () {
            if (Date.now() - lastGesture < 400) return;   // the end of a pinch is not a tap
            if (sel) sel.classList.remove('is-on');
            sel = gr; gr.classList.add('is-on');
            authorCard(d, function () { if (sel === gr) { gr.classList.remove('is-on'); sel = null; } });
          }));
          svg.appendChild(gr);
          nodeEls.push({ el: gr, d: d });
        });
        setVB({ x: fit.x, y: fit.y, w: fit.w });
        box.appendChild(svg);
      }
      // two fingers: zoom around the point between them and move with them; one finger scrolls the page as usual
      var start = null;
      function mid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }
      function dist(t) { return Math.max(1, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)); }
      function zoomTo(w, from, m0, m1, rect) {
        w = Math.min(fit.w * 1.6, Math.max(fit.w / 10, w));
        var px = from.x + (m0.x - rect.left) / rect.width * from.w, py = from.y + (m0.y - rect.top) / rect.height * from.w;
        setVB({ x: px - (m1.x - rect.left) / rect.width * w, y: py - (m1.y - rect.top) / rect.height * w, w: w });
      }
      box.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 2 || !svg) return;
        e.preventDefault();
        start = { d: dist(e.touches), m: mid(e.touches), vb: { x: vb.x, y: vb.y, w: vb.w }, rect: svg.getBoundingClientRect() };
        lastGesture = Date.now();
      }, { passive: false });
      box.addEventListener('touchmove', function (e) {
        if (!start || e.touches.length !== 2) return;
        e.preventDefault();
        zoomTo(start.vb.w * start.d / dist(e.touches), start.vb, start.m, mid(e.touches), start.rect);
        lastGesture = Date.now();
      }, { passive: false });
      function stop(e) { if (start && e.touches.length < 2) { start = null; lastGesture = Date.now(); } }
      box.addEventListener('touchend', stop);
      box.addEventListener('touchcancel', stop);
      // with a mouse: the wheel zooms, dragging moves
      box.addEventListener('wheel', function (e) {
        if (!svg) return;
        e.preventDefault();
        var rect = svg.getBoundingClientRect(), m = { x: e.clientX, y: e.clientY };
        zoomTo(vb.w * Math.exp(e.deltaY * 0.0015), vb, m, m, rect);
      }, { passive: false });
      var drag = null;
      box.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' || !svg) return;
        drag = { x: e.clientX, y: e.clientY, vb: { x: vb.x, y: vb.y, w: vb.w }, rect: svg.getBoundingClientRect(), moved: false };
      });
      box.addEventListener('pointermove', function (e) {
        if (!drag) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        drag.moved = true;
        setVB({ x: drag.vb.x - dx / drag.rect.width * drag.vb.w, y: drag.vb.y - dy / drag.rect.height * drag.vb.w, w: drag.vb.w });
      });
      function endDrag() { if (drag && drag.moved) lastGesture = Date.now(); drag = null; }
      box.addEventListener('pointerup', endDrag);
      box.addEventListener('pointerleave', endDrag);
      show();
      return wrap;
    }
    /** A tapped author: full name, affiliation (from OpenAlex, through one of their papers here) and a way to their page. */
    function authorCard(d, onClose) {
      var aff = h('p.rg-card-aff', 'Finding the affiliation\u2026');
      aff.classList.add('is-unknown');
      var open = h('button.btn.btn-primary', { type: 'button' }, 'Open their page');
      var entry = D.sheet({ title: displayName(d.name), onClose: onClose }, h('div.sheet-pad.rg-card',
        aff,
        h('p.rg-card-sub', [d.read ? 'You read them' : 'You do not read them yet', plural(d.papers, 'paper') + where, plural(d.degree, 'co-author')].join(' \u2013 ')),
        h('div.sheet-buttons', h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Close'), open)));
      var ref = !d.oaId && d.ids && d.ids.length ? S.get(d.ids[0]) : null;
      function done(res) {
        found[d.key] = res;
        var a = res.author;
        if (a) aff.textContent = a.institution || 'No affiliation on record';
        else if (res.candidates && res.candidates.length) aff.textContent = 'Several people have this name: ' + res.candidates.slice(0, 2).map(function (c) { return c.institution || '?'; }).join('; ');
        else aff.textContent = res.error ? 'No affiliation found (' + res.error.replace(/\.$/, '') + ')' : 'No affiliation found';
        aff.classList.toggle('is-unknown', !a || !a.institution);
      }
      open.addEventListener('click', guard(function () {
        entry.close();
        if (d.oaId) { openAuthorFrom(d); return; }
        var res = found[d.key];
        if (res && res.author) openPerson(res.author, ref); else openAuthor(d.name, ref);
      }));
      if (d.oaId) { aff.textContent = d.inst || 'No affiliation on record'; aff.classList.toggle('is-unknown', !d.inst); }
      else if (found[d.key]) done(found[d.key]);
      else O.resolveAuthor(ref, d.name, guard(function (res) { done(res || {}); }));
    }
    function offerKeyword(name, ids, isNew) {
      if (!own()) { D.toast('Go back to your own library first'); return; }
      var items = [{ icon: 'tag', label: 'Add to ' + plural(ids.length, 'paper'), hint: example(ids[0]), action: guard(function () { tagPapers(name, ids); }) }];
      if (isNew) items.push({ icon: 'plus', label: 'Add to my keywords only', hint: 'On no paper yet', action: guard(function () {
        D.toast(S.addTag(name) ? '\u201c' + name + '\u201d added to your keywords' : 'Already one of your keywords');
        render();
      }) });
      D.actionSheet(name, items);
    }
    function example(id) { var r = S.get(id); return r && r.title ? 'Such as \u201c' + (r.title.length > 70 ? r.title.slice(0, 68) + '\u2026' : r.title) + '\u201d' : ''; }
    function tagPapers(name, ids) {
      var before = {}, changed = 0;
      ids.forEach(function (id) {
        var ref = S.get(id);
        if (!ref) return;
        var old = (ref.tags || []).slice();
        if (old.some(function (t) { return U.fold(t) === U.fold(name); })) return;
        before[id] = old;
        ref.tags = old.concat([U.capital(name)]);
        S.update(id, ref);
        changed++;
      });
      function after() { refreshLibrary(false); if (roots.folders && roots.folders.render) roots.folders.render(); render(); }
      after();
      if (!changed) { D.toast('Nothing to change'); return; }
      D.toast('\u201c' + U.capital(name) + '\u201d added to ' + plural(changed, 'paper'), 'Undo', guard(function () {
        Object.keys(before).forEach(function (id) { var r = S.get(Number(id)); if (r) { r.tags = before[id]; S.update(Number(id), r); } });
        after();
      }));
    }
    var seenGen = null;
    view.onShow = function () { if (seenGen !== S.generation()) { seenGen = S.generation(); render(); } };
    seenGen = S.generation();
    render();
  }

  function openTools() {
    var body = h('div.tools');
    var view = frame('Export and settings', null, body);
    function tool(ic, label, hint, action, danger) {
      return h('button.tool', { type: 'button', onclick: guard(action), 'class': danger ? 'is-danger' : '' },
        icon(ic), h('span.tool-text', h('span.tool-label', label), hint ? h('span.tool-hint', hint) : null));
    }
    function render() {
      D.clear(body);
      var st = S.stats();
      var info = JSON.parse(bridge.info());
      var theme = S.getMeta('theme', 'night');
      body.appendChild(h('div.summary',
        h('p.summary-big', plural(st.count, 'reference')),
        h('p.summary-sub', st.withPdf ? plural(st.withPdf, 'PDF') + ' attached, ' + U.formatBytes(st.pdfBytes) + ' on this phone' : 'No PDFs attached yet')));
      // the records for other reference managers; the whole profile (logic, Concepts, keywords) for Tesseract itself
      body.appendChild(h('h2.form-section', 'Export'));
      body.appendChild(tool('export', 'For Zotero', '.json', function () { exportLibrary('csl'); }));
      body.appendChild(tool('export', 'For EndNote', '.enw', function () { exportLibrary('enw'); }));
      body.appendChild(tool('export', 'As RIS', 'Mendeley, Paperpile (.ris)', function () { exportLibrary('ris'); }));
      body.appendChild(tool('export', 'As BibTeX', 'LaTeX, Overleaf (.bib)', function () { exportLibrary('bib'); }));
      // one backup: the whole profile (papers, notes, keywords, reading logic) as a small .zip, or with PDFs ticked, the
      // library and its PDFs
      var withPdfs = h('input', { type: 'checkbox', 'aria-label': 'With PDFs' });
      withPdfs.checked = false;
      body.appendChild(tool('shelf', 'Back up', 'One .zip: papers, notes, keywords, logic', function () {
        if (withPdfs.checked) { bridge.backup('tesseract-backup-' + U.isoDay(Date.now()) + '.zip', S.buildBackup()); return; }
        if (!bridge.saveProfile) { D.toast('Update the app to back up'); return; }
        bridge.saveProfile('tesseract-profile-' + U.isoDay(Date.now()) + '.zip', S.profileExport());
      }));
      // a browser keeps no PDFs, so there is nothing to tick there
      if (!WEB) body.appendChild(h('label.ai-fulltext.backup-pdfs', withPdfs, h('span', h('span.ai-fulltext-title', 'With PDFs'))));
      if (hasDataFolder()) {
        var df = dataFolder();
        body.appendChild(h('h2.form-section', 'Saving'));
        body.appendChild(tool('folder', df.granted ? 'Save folder' : 'Save a copy in a folder',
          df.granted ? folderName() + '; tap to change' : 'Keeps the library if the app is deleted',
          function () { chooseSaveFolder(); }));
      } else if (!WEB) body.appendChild(tool('import', 'Save folder', folderInfo().label, openDownloadSettings));
      var at = Number(S.getMeta('account_backup_at', '0'));
      body.appendChild(tool('restore', 'Account copy', accountReady() ? (at ? 'Saved ' + new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '; tap to restore' : 'Tap to restore') : 'Sign in to keep one',
        restoreFromAccount));
      var stray = [];
      try {
        var cutoff = Date.now() - 24 * 3600 * 1000;
        stray = S.unreferencedFiles(JSON.parse(bridge.listFiles()).files || []).filter(function (f) { return f.modified < cutoff; });
      } catch (e) { stray = []; }
      if (stray.length) {
        var bytes = stray.reduce(function (a, f) { return a + (f.size || 0); }, 0);
        body.appendChild(tool('trash', 'Clear ' + plural(stray.length, 'unattached PDF'), U.formatBytes(bytes) + ' left over from cancelled imports', function () {
          stray.forEach(function (f) { bridge.deleteFile(f.name); });
          render();
          D.toast('Cleared');
        }));
      }
      // OpenAlex: not AI, but the key the Public library, citations and author search run on
      body.appendChild(h('h2.form-section', 'Lookups'));
      body.appendChild(tool('search', 'OpenAlex key', S.getMeta('openalex_key', '') ? 'Ready' : 'Not set up: a few lookups a day', function () { openOpenAlexKey(render); }));
      body.appendChild(h('h2.form-section', 'Appearance'));
      var themeSeg = h('div.segment.segment-inline.theme-seg', { role: 'group', 'aria-label': 'Theme' });
      [['night', 'Night'], ['day', 'Day'], ['system', 'As the ' + (WEB ? 'computer' : 'phone')]].forEach(function (t) {
        var on = theme === t[0] || (t[0] === 'night' && ['day', 'system'].indexOf(theme) < 0);
        themeSeg.appendChild(h('button', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false',
          onclick: guard(function () { S.setMeta('theme', t[0]); applyTheme(); render(); }) }, t[1]));
      });
      body.appendChild(themeSeg);
      body.appendChild(h('h2.section-title', 'Help'));
      body.appendChild(tool('help', 'How adding works', 'Scholar, PubMed, journals, PDFs', openHelp));
      body.appendChild(h('p.about', 'Tesseract ' + (info.version || '') + '. The library stays on this ' + (WEB ? 'browser' : 'phone') +
        (accountReady() ? ', with a copy on your Tesseract account' : '') + '. Lookups go to the services named in each step (doi.org, Crossref, PubMed, OpenAlex and others), and AI requests to the services you set up. Text is set in STIX Two (SIL Open Font License).'));
    }
    view.onShow = guard(render);
    push(view);
  }

  function openHelp() {
    function sec(title) {
      var out = [h('h2', title)];
      for (var i = 1; i < arguments.length; i++) out.push(arguments[i]);
      return out;
    }
    function p() {
      var el = h('p');
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        el.appendChild(Array.isArray(a) ? h(a[0], a[1]) : doc.createTextNode(a));
      }
      return el;
    }
    var body = h('div.help',
      sec('From Google Scholar',
        p('Under a result, tap ', ['b', 'Cite'], ', then ', ['b', 'RefMan'], ' or ', ['b', 'EndNote'], '. Open the downloaded file and choose Tesseract.'),
        p(['b', 'BibTeX'], ' opens as a page of text instead: select it all, tap Share, and choose Tesseract. Or copy it and use Paste a citation.')),
      sec('From PubMed',
        p('On an article page, use your browser\u2019s ', ['b', 'Share'], ' and choose Tesseract. It reads the PubMed ID from the link and fetches the full record, abstract included.'),
        p('Or tap ', ['b', 'Cite'], ', download the ', ['code', '.nbib'], ' file and open it with Tesseract. A saved search exported in PubMed format works the same way.')),
      sec('From a journal page or preprint',
        p('Share the page to Tesseract. When the link carries a DOI or an arXiv number, the details are fetched for you. Otherwise you can keep it as a web page.')),
      sec('PDFs',
        p('Share or open a PDF with Tesseract. If the file names its DOI, Tesseract offers to look it up; you can also attach it to a reference you already have.'),
        p('On a reference page, ', ['b', 'Attach PDF'], ' picks a file from your phone. PDFs open in the PDF app you already use.')),
      sec('From another reference manager',
        p('Export a ', ['code', '.bib'], ', ', ['code', '.ris'], ' or ', ['code', '.enw'], ' file from Zotero, EndNote, Mendeley or Scopus and open it here. You choose which entries to add; ones you already have are completed, never doubled.')),
      sec('New papers',
        p('In ', ['b', 'Search'], ', under ', ['b', 'Search logic'], ', you ', ['b', 'Read'], ' authors and journals, privately: nobody is told. You can ask for all their new papers, or only those with your keywords or Concepts, and for an author, only as first, last or corresponding author.'),
        p('Tesseract checks twice a day and puts new papers in the ', ['b', 'Public library'], ' tab. Swipe a paper right to keep it in your library, left to remove it.')),
      sec('Network',
        p('Joining the Tesseract network is optional and off by default (the ', ['b', 'My network'], ' tab). There you ', ['b', 'follow'], ' people: they are told, and the papers they share come to your Public library. Any two people who have both switched messages on can exchange private messages of up to 500 characters.')),
      sec('Warnings',
        p('Tesseract checks Crossref (which includes the Retraction Watch database) for retractions, corrections and expressions of concern, and whether a preprint has come out in a journal. A label appears on the reference.')),
      sec('Personal library',
        p('Your keywords are the chips at the top, papers below, newest first. Tap a keyword to see its papers and the other keywords they carry, and narrow down step by step. Drag the grip up to give the papers the whole screen.')),
      sec('Keywords',
        p('Give a reference your own keywords when you edit it, or tap ', ['b', 'Suggest keywords'], ' on its page. ', ['b', 'Keywords and Concepts'], ' (in Search logic) lists them all with how often each is used.'),
        p('Suggestions come from the online AI you choose (Claude, Gemini and others), with your own API key: see AI services. Keywords you already use are offered first, so the library stays consistently labelled.')),
      sec('Searching',
        p('Every word must match somewhere in the reference: title, authors, journal, year, abstract, the publisher\u2019s keywords, your keywords or your note. Accents and capitals do not matter.'),
        p('After a search, ', ['b', 'Search online'], ' below the results looks the words up in OpenAlex (which covers PubMed, Crossref, arXiv and more), with Europe PMC as a fallback. Tap a result to add it, with or without its PDF.'),
        p(['code', '"single cell"'], ' finds the exact phrase. ', ['code', '-review'], ' leaves a word out. ', ['code', 'year:2019-2023'], ' limits the years. ', ['code', 'title:atlas'], ' looks in titles only. ', ['code', 'keyword:methods'], ' shows one of your keywords.')));
    push(frame('How adding works', null, body));
  }



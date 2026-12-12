  // =====================================================================
  // Library
  // =====================================================================

  var lib = { q: '', filter: '', sort: 'added', loaded: 0, total: 0, pageSize: 60, busy: false };

  function buildLibrary() {
    var searchTimer = null;
    lib.sort = S.getMeta('sort', 'added');
    lib.input = h('input.search-input', {
      type: 'search', placeholder: 'Search online', 'aria-label': 'Search papers, people, authors and journals online',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search',
      oninput: function () {
        // typing always shows what was found, whichever subtab was open
        if (lib.view && lib.view.showSub && lib.view.isReading) lib.view.showSub('search');
        root.clearTimeout(searchTimer);
        searchTimer = root.setTimeout(guard(function () {
          lib.q = lib.input.value;
          lib.clear.hidden = !lib.q;
          findSoon();
        }), 140);
      },
      onkeydown: function (e) { if (e.key === 'Enter') { lib.q = lib.input.value; lib.clear.hidden = !lib.q; guard(findSoon)(0); } }
    });
    lib.clear = D.iconButton('close', 'Clear search', guard(function () { setQuery(''); lib.input.focus(); }), 'search-clear');
    lib.clear.hidden = true;
    lib.select = h('select', { 'aria-label': 'Sort order', onchange: guard(function () {
      lib.sort = lib.select.value;
      S.setMeta('sort', lib.sort);
      refreshLibrary(true);
    }) });
    S.SORT_LABELS.forEach(function (s) { lib.select.appendChild(h('option', { value: s[0] }, s[1])); });
    lib.select.value = lib.sort;
    lib.count = h('span.list-count');
    lib.list = h('div.list', { role: 'list' });
    lib.end = h('div.list-end');
    // everything here is online: people on the network, journals and published authors (with Read), then papers.
    // Your own papers are searched in the Personal library.
    lib.found = h('div.author-results.online-found');
    lib.papers = h('div.online-papers');
    lib.online = h('div.search-online', { hidden: true }, lib.found, lib.papers);
    lib.hint = h('div.empty.search-hint', icon('search', 40), h('p.empty-text', 'Search online for papers, people on the network, authors and journals. To search your own papers, use the Personal library.'));
    lib.body = h('div.view-body', lib.online, lib.hint);
    lib.meta = h('div.list-meta', lib.count, h('label.sort', lib.select));
    // the reading logic: the authors and the journals you read, each with its keywords, on subtabs of their own
    var readHost = h('div', { role: 'list' });
    var readLead = h('p.note-line.reading-lead');
    var orgHost = h('div.org-inline', { hidden: true });
    var readView = h('div.reading-view', readLead, readHost);
    var readBody = h('div.view-body.reading-body', { hidden: true }, readView, orgHost);
    var sub = 'search';
    var seg = h('div.segment.search-tabs', { role: 'tablist' });
    function drawSeg() {
      D.clear(seg);
      // the search box above is for searching; the subtabs are the Search logic: the keywords and Concepts it is written
      // with, the authors and the journals you read (tapped again: back to the search)
      [['concepts', 'Keywords'], ['authors', 'Authors'], ['journals', 'Journals']].forEach(function (t) {
        seg.appendChild(h('button', { type: 'button', role: 'tab', 'data-sub': t[0], 'class': sub === t[0] ? 'is-on' : '', 'aria-selected': sub === t[0] ? 'true' : 'false',
          onclick: guard(function () { showSub(sub === t[0] ? 'search' : t[0]); }) }, t[1]));
      });
    }
    var bar = h('div.bar.ribbon', h('div.search.ribbon-search', icon('search', 20), lib.input, lib.clear), helpButton(),
      D.iconButton('menu', 'Menu', guard(function () {
        openMainMenu();
      }), 'ribbon-menu'));
    var fab = h('button.fab', { type: 'button', 'aria-label': 'Add references', onclick: guard(openAddSheet) }, icon('plus', 28));
    function showSub(name) {
      if (name === 'reading') name = 'authors';
      if (name !== 'concepts') Array.prototype.forEach.call(doc.querySelectorAll('.org-sel-tools'), function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      sub = name;
      drawSeg();
      var reading = sub !== 'search';
      lib.meta.hidden = reading; lib.body.hidden = reading; fab.hidden = reading;
      readBody.hidden = !reading;
      lib.view.isReading = reading;
      if (reading) lib.view.refresh();
    }
    var el = h('section.view.view-library',
      h('header.lib-head', bar, seg),
      lib.body, readBody, fab);
    drawSeg();
    lib.view = {
      el: el, body: lib.body,
      showSub: showSub,
      onEnter: function () { showSub('concepts'); },   // every switch to this tab: its first subtab
      refresh: function () {
        D.clear(readHost);
        // Keywords and Concepts: made, merged and renamed here (by hand or with AI), drawn afresh on each visit
        var concepts = sub === 'concepts';
        readView.hidden = concepts; orgHost.hidden = !concepts;
        if (concepts) { openOrganise(orgHost); return; }
        D.clear(orgHost);
        Array.prototype.forEach.call(doc.querySelectorAll('.org-sel-tools'), function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
        readLead.textContent = sub === 'journals'
          ? 'The journals whose new papers come to your Public library, and the keywords they must have. Find more with the search above.'
          : 'The authors whose new papers come to your Public library (nobody is told), and the keywords they must have. Find more with the search above.';
        TESS.people.readingPane(readHost, sub === 'journals' ? 'journal' : 'author', demo ? S : null);
      },
      onBack: function () {
        if (sub !== 'search') { showSub('search'); return true; }
        if (lib.q) { setQuery(''); return true; }
        return false;
      },
      // every paper the list shows (all matches of the search), for Select all
      allIds: function () {
        return S.list({ q: libQuery(), filter: lib.filter, sort: lib.sort, limit: Math.max(lib.total, 1), offset: 0 }).rows.map(function (r) { return r.id; });
      }
    };
    return lib.view;
  }

  function libQuery() {
    return lib.q;
  }

  /** Search online as you type (after a pause): people, journals and authors with Read, then the papers found. */
  function findSoon(ms) {
    root.clearTimeout(lib.findTimer);
    var q = onlineQuery();
    lib.online.hidden = !q;
    lib.hint.hidden = !!q;
    if (!q) { lib.findSeq = (lib.findSeq || 0) + 1; D.clear(lib.found); D.clear(lib.papers); lib.lastFind = ''; return; }
    if (q === lib.lastFind) return;
    lib.findTimer = root.setTimeout(guard(function () {
      if (onlineQuery() !== q) return;
      lib.lastFind = q;
      if (TESS.people && TESS.people.findOnline) TESS.people.findOnline(q, [], lib.found);
      onlinePapers(q, lib.papers);
    }), ms === undefined ? 600 : ms);
  }




  function setQuery(q) {
    lib.q = q;
    lib.input.value = q;
    lib.clear.hidden = !q;
    findSoon(0);
  }

  /** The Search tab, searching online for q. */
  function searchOnline(q) {
    showRoot('library');
    if (lib.view.showSub) lib.view.showSub('search');
    setQuery(q);
  }

  function appendRows(rows) {
    rows.forEach(function (r) {
      if (lib.list.firstChild) lib.list.appendChild(h('div.list-divider'));
      lib.list.appendChild(choosable(rowNode(r, null), r.id, lib.view, function () { openDetail(r.id); }));
    });
  }

  /** Re-read the list. toTop: start again from the first page (new search); otherwise keep what is loaded and the scroll position. */
  function refreshLibrary(toTop) {
    var keep = toTop ? 0 : lib.body.scrollTop;
    var want = toTop ? lib.pageSize : Math.max(lib.pageSize, lib.loaded);
    var res = S.list({ q: libQuery(), filter: lib.filter, sort: lib.sort, limit: want, offset: 0 });
    D.clear(lib.list);
    lib.total = res.total;
    lib.loaded = res.rows.length;
    appendRows(res.rows);
    var searching = !!(lib.q.trim() || lib.filter);
    lib.count.textContent = searching ? plural(res.total, 'match', 'matches') : plural(res.total, 'reference');
    lib.meta.style.display = (res.total || searching) ? '' : 'none';
    D.clear(lib.end);
    if (!res.total) {
      lib.end.appendChild(searching ? emptySearch() : emptyLibrary());
    } else {
      if (lib.loaded >= lib.total && lib.total > 12) lib.end.appendChild(h('p', 'End of list'));
    }
    lib.body.scrollTop = keep;
  }


  function emptyLibrary() {
    return h('div.empty',
      D.mark(96),
      h('h2.empty-title', 'Nothing to read yet'),
      h('p.empty-text', 'Share a citation, an article page or a PDF to Tesseract from your browser, or add one here.'),
      h('button.btn.btn-primary', { type: 'button', onclick: guard(openAddSheet) }, 'Add references'),
      h('div', h('button.btn.btn-quiet', { type: 'button', onclick: guard(openHelp) }, 'How adding works')));
  }

  /** Plain words typed in the search box can also be searched for online. */
  function onlineQuery() {
    var q = lib.q.trim();
    if (q.length < 3 || /\b(?:year|tag|title):/.test(q)) return '';
    return q.replace(/(^|\s)-\S+/g, ' ').replace(/"/g, '').replace(/\s+/g, ' ').trim();
  }

  function emptySearch() {
    return h('div.empty',
      h('h2.empty-title', 'No matches'),
      h('p.empty-text', 'Nothing in your library matches \u201c' + lib.q.trim() + '\u201d.'),
      h('div', h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { setQuery(''); }) }, 'Show everything')));
  }

  // =====================================================================
  // Online search
  // =====================================================================

  /** Papers found online for q, into host: a Follow for the search, then each paper (tap to add). */
  function onlinePapers(q, host) {
    var seq = lib.findSeq = (lib.findSeq || 0) + 1;
    D.clear(host);
    var list = h('div', { role: 'list' });
    var status = h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Searching papers\u2026'));
    host.appendChild(h('div.online-papers-head', h('h2.section-title', 'Papers'), followButton(function (kw) { return O.searchFollow(q, kw); }, tagSuggestions())));
    host.appendChild(status);
    host.appendChild(list);
    O.search(q, guard(function (res) {
      if (seq !== lib.findSeq) return;
      D.clear(status);
      if (!res.results.length) {
        status.appendChild(h('p', res.failed >= 2 ? 'The search services could not be reached. Check the internet connection.' : 'No papers were found online for \u201c' + q + '\u201d.'));
        return;
      }
      status.appendChild(h('p', plural(res.results.length, 'paper') + ' from ' + res.source + '. Tap one to add it.' +
        (res.failed ? ' OpenAlex did not answer; a free OpenAlex key (Export and settings) fixes that.' : '')));
      res.results.forEach(function (r, i) {
        if (i) list.appendChild(h('div.list-divider'));
        var node = rowNode({ id: 0, title: r.title, authors: r.authors, editors: r.editors, year: r.year, journal: r.journal, journalAbbr: r.journalAbbr,
          volume: r.volume, issue: r.issue, pages: r.pages, publisher: r.publisher, type: r.type, starred: false, pdf: '' }, guard(function () { chooseOnline(r); }));
        var flags = node.querySelector('.row-flags');
        if (r._inLibrary !== null) flags.appendChild(h('span.badge-have', 'Have'));
        else if (r._free) flags.appendChild(h('span.badge-free', 'Free'));
        list.appendChild(node);
      });
    }));
  }

  function chooseOnline(r) {
    if (r._inLibrary !== null) { openDetail(r._inLibrary); return; }
    var url = M.bestUrl(r);
    function add(withPdf) {
      var res = S.importRefs([r]);
      r._inLibrary = res.ids[0];
      refreshLibrary(false);
      openDetail(res.ids[0]);
      D.toast('Added to your library');
      if (withPdf) getPdf(res.ids[0], r._pdf);
      else autoSuggest(res.ids[0]);
    }
    D.actionSheet(r.title, [
      { icon: 'file', label: 'Add and download the PDF', hint: 'Publisher\u2019s free copy first, then PubMed Central, then preprints', action: guard(function () { add(true); }) },
      { icon: 'plus', label: 'Add without PDF', action: guard(function () { add(false); }) },
      url ? { icon: 'open', label: 'Open the article page', action: guard(function () { bridge.openUrl(url); }) } : null,
      { icon: 'share', label: 'Share', hint: 'Privately, publicly or to another app', action: guard(function () {
        // a note or a public share keeps the paper in your library first
        var x = { ref: r };
        openShareSheet(null, x, { add: function () { var res = S.importRefs([r]); x.have = res && res.ids ? res.ids[0] : null; refreshLibrary(false); } });
      }) }
    ]);
  }

  /** Keywords for a follow: only papers mentioning any of them come through. suggestions are offered as chips. */
  /**
   * A keyword group: its words joined by "and" (all must appear); a Concept (@name) stays that Concept, as a dashed chip
   * with its count, standing for any one of its keywords. paren: in brackets (when it is joined to other groups by "or"
   * and has more than one word). concepts: whose Concepts, else yours.
   */
  function groupNode(g, paren, concepts, expand) {
    var words = String(g).split(',').map(function (w) { return w.trim(); }).filter(Boolean);
    var wrap = paren === undefined ? words.length > 1 : paren && words.length > 1;
    var box = h('span.kw-group', wrap ? h('span.kw-brace', '(') : null);
    words.forEach(function (w, i) {
      if (i) box.appendChild(h('span.kw-and', 'and'));
      if (w.charAt(0) === '@') {
        var tag = conceptTag(w.slice(1), 'span.kw-chip.kw-concept', concepts);
        if (expand && !tag.classList.contains('is-missing')) expandable(tag, w.slice(1));
        box.appendChild(tag);
      }
      else box.appendChild(h('span.kw-chip', { style: '--c:' + labelColour(w) }, w));
    });
    if (wrap) box.appendChild(h('span.kw-brace', ')'));
    return box;
  }
  /** Keyword groups joined by "or": brackets only around a group of several words, and only when there are several groups. */
  function groupsLine(groups, concepts, expand) {
    var box = h('span.kw-groups-inline');
    groups.forEach(function (g, i) { if (i) box.appendChild(h('span.kw-or', 'or')); box.appendChild(groupNode(g, groups.length > 1, concepts, expand)); });
    return box;
  }

  // ---- a Concept chip in a logic line, tapped: its keywords open in the rows below (the rest moves down), each to switch
  // in or out of the Concept, and a + chip that opens your other keywords with ticks, in place. Saved a moment after the
  // last change (each change of a Concept starts afresh the authors and journals that use it), and when it closes.
  var openConcept = null;   // { chip, panel, flush }
  function closeConceptPanel() {
    if (!openConcept) return;
    var o = openConcept; openConcept = null;
    o.flush();
    if (o.panel.parentNode) o.panel.parentNode.removeChild(o.panel);
    o.chip.classList.remove('is-expanded'); o.chip.setAttribute('aria-expanded', 'false');
  }
  function expandable(chip, name) {
    chip.setAttribute('role', 'button');
    chip.setAttribute('tabindex', '0');
    chip.setAttribute('aria-expanded', 'false');
    function toggle(e) {
      e.stopPropagation(); e.preventDefault();   // the row it sits in does not open
      var same = openConcept && openConcept.chip === chip;
      closeConceptPanel();
      if (!same) conceptPanel(chip, name);
    }
    chip.addEventListener('click', guard(toggle));
    chip.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') guard(toggle)(e); });
  }
  function conceptPanel(chip, name) {
    var c = S.concepts().filter(function (x) { return TESS.logic.canonWords(x.name).join(' ') === TESS.logic.canonWords(name).join(' '); })[0];
    if (!c) return;
    var words = c.words.slice(), shown = c.words.slice(), timer = null, dirty = false;
    function has(w) { return words.some(function (x) { return U.fold(x) === U.fold(w); }); }
    function save() {
      timer = null;
      if (!dirty) return;
      dirty = false;
      var list = S.concepts().map(function (x) { return U.fold(x.name) === U.fold(c.name) ? { name: x.name, words: words.slice() } : x; });
      S.setConcepts(list);
      // every chip of this Concept shows its new count
      Array.prototype.forEach.call(doc.querySelectorAll('.is-concept'), function (el) {
        var n = el.querySelector('.concept-n');
        if (n && el.lastChild && U.fold(el.lastChild.textContent || '') === U.fold(c.name)) n.textContent = String(words.length);
      });
    }
    function changed() { dirty = true; if (timer) root.clearTimeout(timer); timer = root.setTimeout(guard(save), 1500); }
    function set(w, on) {
      if (on && !has(w)) words.push(w);
      if (!on) {
        if (words.length === 1 && has(w)) { D.toast('A Concept keeps at least one keyword'); return false; }
        words = words.filter(function (x) { return U.fold(x) !== U.fold(w); });
      }
      if (!shown.some(function (x) { return U.fold(x) === U.fold(w); })) shown.push(w);
      changed();
      return true;
    }
    var chips = h('div.label-cloud.org-cloud.concept-words');
    var drop = null;
    function draw() {
      D.clear(chips);
      shown.forEach(function (w) {
        var on = has(w);
        var k = h('button.label-chip', { type: 'button', 'class': on ? 'is-on' : 'is-out', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(w),
          title: on ? 'In ' + c.name + ': tap to take it out' : 'Not in ' + c.name + ': tap to put it back',
          onclick: guard(function () { if (set(w, !has(w))) draw(); }) }, w);
        chips.appendChild(k);
      });
      chips.appendChild(h('button.label-chip.label-add.concept-add-kw', { type: 'button', 'aria-expanded': drop ? 'true' : 'false', onclick: guard(toggleDrop) }, icon('plus', 14), 'Add keyword'));
    }
    // your other keywords, ticked or not, in place under the chips
    function toggleDrop() {
      if (drop) { drop.parentNode.removeChild(drop); drop = null; draw(); return; }
      var rows = h('div.concept-drop-list', { role: 'group', 'aria-label': 'Keywords to add to ' + c.name });
      S.tagCounts().forEach(function (t) {
        var w = t.tag;
        if (shown.some(function (x) { return U.fold(x) === U.fold(w); }) && has(w)) return;
        var box = h('input', { type: 'checkbox' });
        box.checked = has(w);
        box.addEventListener('change', guard(function () { if (!set(w, box.checked)) box.checked = has(w); draw(); }));
        rows.appendChild(h('label.concept-drop-row', box, h('span.ltag', { style: '--c:' + labelColour(w) }, w), h('span.concept-drop-n', String(t.count))));
      });
      if (!rows.children.length) rows.appendChild(h('p.note-line.flush', 'Every keyword you have is in this Concept.'));
      drop = h('div.concept-drop', rows);
      panel.appendChild(drop);
      draw();
      keepAboveKeyboard(drop);
    }
    var panel = h('div.concept-panel', { role: 'region', 'aria-label': c.name + ': its keywords' },
      h('p.concept-panel-head', 'Keywords in ', h('b', c.name), ': tap to take one out or put it back'), chips);
    draw();
    // under the line it sits in: the row's button (a logic row), else the group's row or line
    var anchor = chip.closest('button.person-row') || chip.closest('.kw-group-row') || chip.closest('.kw-line') || chip.parentNode;
    anchor.parentNode.insertBefore(panel, anchor.nextSibling);
    chip.classList.add('is-expanded'); chip.setAttribute('aria-expanded', 'true');
    openConcept = { chip: chip, panel: panel, flush: function () { if (timer) { root.clearTimeout(timer); } save(); } };
  }

  /**
   * Keyword groups for a journal: each group is words separated by commas that must all appear in the title or
   * abstract; a paper comes through when it matches any one group. opts: { title, groups, confirm, note, onSave(groups, on),
   * toggle: { label, on } } (toggle: the switch of the groups for all journals).
   */
  /** Keyword groups to edit: the groups shown as {a \u2229 b} \u222a {c}, each removable, and a box with + to add one. */
  function groupEditor(initial, emptyText, onChange) {
    var groups = (initial || []).slice();
    var list = h('div.kw-groups');
    var input = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
      placeholder: 'e.g. Tau, Microglia', 'aria-label': 'Keywords that must all appear' });
    function draw() {
      D.clear(list);
      if (!groups.length) list.appendChild(h('p.note-line', emptyText || 'No keywords: every new paper comes through.'));
      groups.forEach(function (g, i) {
        if (i) list.appendChild(h('p.kw-or', 'or'));
        list.appendChild(h('div.kw-group-row', groupNode(g, groups.length > 1),
          D.iconButton('close', 'Remove ' + g, guard(function () { groups.splice(i, 1); draw(); }), 'kw-remove')));
      });
      if (onChange) onChange(groups.length);
      paintAll();
    }
    // (all): every keyword, or every Concept, as a group of its own, so any one of them lets a paper through (union,
    // not intersection); tapped again, those groups go
    var allKw = S.tagCounts().map(function (t) { return t.tag; });
    var allCs = S.concepts().map(function (c) { return '@' + c.name; });
    function has(w) { return groups.some(function (g) { return U.fold(g) === U.fold(w); }); }
    function allOn(list) { return list.length > 0 && list.every(has); }
    function toggleAll(list) {
      if (allOn(list)) groups = groups.filter(function (g) { return !list.some(function (w) { return U.fold(w) === U.fold(g); }); });
      else list.forEach(function (w) { if (!has(w)) groups.push(w); });
      draw();
    }
    // a plain yellow word: All (adds each as a group of its own), then None (takes them away)
    var kwAllBtn = allKw.length ? h('button.kw-all', { type: 'button', onclick: function () { toggleAll(allKw); } }) : null;
    var csAllBtn = allCs.length ? h('button.kw-all', { type: 'button', onclick: function () { toggleAll(allCs); } }) : null;
    function paintAll() {
      [[kwAllBtn, allKw], [csAllBtn, allCs]].forEach(function (x) {
        if (!x[0]) return;
        var on = allOn(x[1]);
        x[0].classList.toggle('is-on', on);
        x[0].textContent = on ? 'None' : 'All';
        x[0].setAttribute('aria-label', on ? 'None of them' : 'All of them, any one');
      });
    }
    function add(text) {
      // a Concept is written by its name (no @ needed): kept as @name, which the reading logic expands to its keywords
      var cs0 = S.concepts();
      var g = String(text).split(',').map(function (w) { return w.replace(/\s+/g, ' ').trim(); }).filter(function (w) { return w.length > 1; }).map(function (w) {
        var bare = w.charAt(0) === '@' ? w.slice(1) : w;
        var c = cs0.filter(function (x) { return U.fold(x.name) === U.fold(bare); })[0];
        return c ? '@' + c.name : w;
      }).join(', ');
      if (g && !groups.some(function (x) { return U.fold(x) === U.fold(g); })) { groups.push(g); draw(); }
    }
    function addTyped() { add(input.value); input.value = ''; input.focus(); }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guard(addTyped)(); } });
    // your Concepts, to put into the group being typed: @name stands for any one of its keywords
    var cs = S.concepts();
    var kwRow = kwAllBtn ? h('div.chip-wrap.flush.concept-offer', h('span.concept-offer-label', 'Keywords:'), kwAllBtn) : null;
    var conceptRow = cs.length ? h('div.chip-wrap.flush.concept-offer', h('span.concept-offer-label', 'Concepts:'), csAllBtn, cs.map(function (c) {
      return h('button.chip.kw-concept-chip', { type: 'button', title: c.words.join(', '), onclick: function () {
        var t = input.value.trim();
        input.value = (t && !/,\s*$/.test(t) ? t + ', ' : t) + c.name;
        input.focus();
      } }, h('span.concept-n', String((c.words || []).length)), c.name);
    })) : null;
    draw();
    return {
      node: h('div.kw-editor', list, h('div.picker-new', input, h('button.btn.btn-outline.tag-plus', { type: 'button', 'aria-label': 'Add this group', onclick: guard(addTyped) }, icon('plus', 20))), kwRow, conceptRow),
      add: add,
      /** The groups, with anything typed but not yet added. */
      value: function () { if (input.value.trim()) { add(input.value); input.value = ''; } return groups.slice(); }
    };
  }

  /**
   * Keyword groups for a journal or an author: each group is words separated by commas that must all appear in the
   * title or abstract; a paper comes through when it matches any one group. opts: { title, groups, confirm, note,
   * onSave(groups, on), toggle: { label, on } } (toggle: the switch of the groups for all journals).
   */
  function groupSheet(opts) {
    var on = opts.toggle ? !!opts.toggle.on : true;
    // with no keywords: a journal or author brings nothing (only the keywords for all of them, if any); global groups:
    // only what each journal or author has of its own
    var ed = groupEditor(opts.groups, opts.emptyText || 'No keywords yet: only the keywords for all of them apply.');
    var toggle = null;
    if (opts.toggle) {
      toggle = h('label.kw-toggle', h('input', { type: 'checkbox', checked: on ? 'checked' : null, onchange: function (e) { on = e.target.checked; } }), h('span', opts.toggle.label));
    }
    var entry = D.sheet({ title: opts.title }, h('div.sheet-pad',
      h('p.help-note.sheet-note.flush', opts.note || 'A paper comes through if it has every word of any one line. A Concept stands for any of its keywords.'),
      ed.node,
      toggle,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () { var g = ed.value(); entry.close(); opts.onSave(g, on); }) }, opts.confirm || 'Save'))));
    return entry;
  }

  /** Redraws the reading settings if they are open. */
  function refreshReading() {
    var t = top();
    if (t && t.isReading && t.refresh) t.refresh();
  }

  /** The keyword groups for all authors at once (Reading > All authors). */
  function editAuthorGroups() {
    var ag = S.authorGroups();
    groupSheet({ title: 'All authors', groups: ag.groups, confirm: 'Save', emptyText: 'None yet: each author brings only papers with their own keywords.',
      note: 'The global keywords for authors: they apply to every author you read with Include global keywords ticked, on top of each author\u2019s personal keywords (not to authors read in full). Commas join keywords that must all appear; a paper comes through when it matches any one group. A Concept\u2019s name stands for any one of its keywords.',
      onSave: function (groups) {
        S.setAuthorGroups(groups);
        if (roots.feed) { roots.feed.render(); }
        feedNow('after you changed the keywords for all authors');
        refreshReading();
        D.toast(groups.length ? 'All authors: ' + plural(groups.length, 'keyword group') : 'All authors: no shared keywords');
      } });
  }

  /** The keyword groups for all journals at once (Reading > All journals). */
  function editJournalGroups() {
    var jg = S.journalGroups();
    groupSheet({ title: 'All journals', groups: jg.groups, confirm: 'Save', emptyText: 'None yet: each journal brings only papers with its own keywords.',
      note: 'The global keywords for journals: they apply to every journal you read with Include global keywords ticked, on top of each journal\u2019s own. Commas join keywords that must all appear; a paper comes through when it matches any one group. A Concept\u2019s name stands for any one of its keywords.',
      onSave: function (groups) {
        S.setJournalGroups(groups);
        if (roots.feed) { roots.feed.render(); }
        feedNow('after you changed the keywords for all journals');
        refreshReading();
        D.toast(groups.length ? 'All journals: ' + plural(groups.length, 'keyword group') : 'All journals: no shared keywords');
      } });
  }

  function keywordSheet(title, current, suggestions, confirmLabel, onSave, note) {
    var entry;
    var input = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'e.g. glia, single-cell, epilepsy', 'aria-label': 'Keywords' });
    input.value = (current || []).join(', ');
    var chips = h('div.chip-wrap.flush');
    (suggestions || []).slice(0, 12).forEach(function (t) {
      chips.appendChild(h('button.chip', { type: 'button', onclick: function () {
        var have = input.value.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
        if (have.map(U.fold).indexOf(U.fold(t)) < 0) have.push(t);
        input.value = have.join(', ');
      } }, '+ ' + t));
    });
    entry = D.sheet({ title: title }, h('div.sheet-pad',
      h('p.help-note.sheet-note.flush', note || 'Only papers whose title or abstract mentions at least one of these words will come through. Leave empty to get everything.'),
      input,
      suggestions && suggestions.length ? h('div', h('p.sheet-note.flush.chips-label', 'Your keywords:'), chips) : null,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          entry.close();
          onSave(input.value.split(/[,;\n]/).map(function (x) { return x.trim(); }).filter(function (x) { return x; }));
        }) }, confirmLabel))));
    return entry;
  }

  /**
   * What to read of an author: their new papers at any position or only as first, last or corresponding author, then
   * either all of them (Read all papers, ticked at first) or those with keywords: their own groups and the global ones
   * (as soon as a group is added, Read all papers goes away). For authors on the network, also the papers they share.
   * opts: { title, papers: 'all'|'senior'|'off', allowOff, shares, keywords, suggest, reading, confirm, readAll, global,
   *         onSave({ papers, shares, keywords, readAll, global }), onStop }
   */
  /** The phone's (or browser's) permission for notifications, asked when one is first wanted. */
  function askNotifyNow() {
    if (demo) return;
    try {
      if (WEB && root.Notification && root.Notification.permission === 'default') root.Notification.requestPermission();
      else if (!WEB && bridge.askNotify) bridge.askNotify();
    } catch (e) { /* not offered */ }
  }
  /** What an author or journal with no keywords of its own brings, as things stand. */
  function noneHint(f) {
    if (f.kind === 'author' && S.readsAll(f.id)) return 'None: reading all papers';
    var global = f.kind === 'journal' ? S.journalGroups().groups : S.authorGroups().groups;
    if (S.followOptions(f.id).global && global.length) return 'None: only the keywords for all ' + f.kind + 's';
    return 'None: nothing comes until you add keywords' + (f.kind === 'author' ? ' or read all papers' : '');
  }
  function readSheet(opts) {
    var entry, st = { papers: opts.papers || 'all', shares: opts.shares };
    var choices = [['all', 'Any author position'], ['senior', 'First, last or corresponding author']];
    // a new read starts with the global keywords for all authors (when there are some), notification off and any author
    // position; with no keywords at all it reads every paper (otherwise nothing would come)
    var readAll = opts.readAll === undefined ? !(opts.keywords && opts.keywords.length) && !S.authorGroups().groups.length : !!opts.readAll;
    var useGlobal = opts.global === undefined ? true : !!opts.global;
    var notify = !!opts.notify;   // a notification for each new paper: off unless asked for
    var groupsNow = (opts.keywords || []).length;
    if (opts.allowOff) choices.push(['off', 'None of their papers']);
    var radios = h('div.choices.read-papers', { role: 'radiogroup', 'aria-label': 'Their papers' });
    var allBox = h('button.read-all.read-all-row', { type: 'button', role: 'checkbox', onclick: function () { readAll = !readAll; sync(); } },
      h('span.pick-box', h('span.check', icon('check', 14))), h('span', 'Read all papers'));
    var globalBox = h('button.read-all.read-all-row', { type: 'button', role: 'checkbox', onclick: function () { useGlobal = !useGlobal; sync(); } },
      h('span.pick-box', h('span.check', icon('check', 14))), h('span', 'Also the keywords for all authors' + (S.authorGroups().groups.length ? '' : ' (none yet)')));
    // said at once when nothing would come: no keywords of its own, none for all authors, and not every paper
    var warn = h('p.read-warn', { hidden: true }, 'Nothing will come: add keywords, or tick Read all papers.');
    // only papers with these keyword groups: {a \u2229 b} \u222a {c}, as for journals; a group added means no Read all papers
    var ed = groupEditor(opts.keywords, 'No personal keywords yet.', function (n) {
      if (n && !groupsNow) readAll = false;
      groupsNow = n;
      if (typeof sync === 'function' && radios.firstChild) sync();
    });
    var chips = h('div.chip-wrap.flush');
    (opts.suggest || []).slice(0, 10).forEach(function (t) {
      chips.appendChild(h('button.chip', { type: 'button', onclick: function () { ed.add(t); } }, '+ ' + t));
    });
    var kwInner = h('div', h('p.sheet-note.flush.read-label', 'Only papers with these personal keywords'), ed.node, opts.suggest && opts.suggest.length ? chips : null);
    var kwBox = h('div.read-kw', kwInner);
    var notifyBox = h('button.read-all.read-all-row.read-notify', { type: 'button', role: 'checkbox', onclick: function () { notify = !notify; sync(); } },
      h('span.pick-box', h('span.check', icon('check', 14))), h('span', 'Notify me of each new paper'));
    // the ticks first (all papers, the global keywords, notifications), then the author position and the keywords
    var boxes = h('div.read-boxes', allBox, globalBox, notifyBox);
    var sw = null;
    var save = h('button.btn.btn-primary', { type: 'button' }, opts.confirm || 'Read');
    function sync() {
      var all = radios.querySelectorAll('.choice');
      for (var i = 0; i < all.length; i++) {
        var on = all[i].getAttribute('data-v') === st.papers;
        all[i].classList[on ? 'add' : 'remove']('is-on');
        all[i].setAttribute('aria-checked', on ? 'true' : 'false');
      }
      kwBox.hidden = st.papers === 'off';
      // Read all papers, ticked, hides the keywords (kept, not used); unticked, they decide
      allBox.hidden = st.papers === 'off';
      kwInner.hidden = readAll;
      warn.hidden = !(st.papers !== 'off' && !readAll && !groupsNow && !(useGlobal && S.authorGroups().groups.length));
      globalBox.hidden = readAll || st.papers === 'off';
      if (allBox.hidden && globalBox.hidden && notifyBox.hidden) boxes.hidden = true; else boxes.hidden = false;
      allBox.classList[readAll ? 'add' : 'remove']('is-on');
      allBox.setAttribute('aria-checked', readAll ? 'true' : 'false');
      globalBox.classList[useGlobal ? 'add' : 'remove']('is-on');
      globalBox.setAttribute('aria-checked', useGlobal ? 'true' : 'false');
      notifyBox.classList[notify ? 'add' : 'remove']('is-on');
      notifyBox.setAttribute('aria-checked', notify ? 'true' : 'false');
      notifyBox.hidden = st.papers === 'off';
      if (sw) { sw.classList[st.shares ? 'add' : 'remove']('is-on'); sw.setAttribute('aria-checked', st.shares ? 'true' : 'false'); }
      save.disabled = st.papers === 'off' && st.shares === false;
    }
    choices.forEach(function (c) {
      radios.appendChild(h('button.choice', { type: 'button', role: 'radio', 'data-v': c[0], onclick: function () { st.papers = c[0]; sync(); } },
        h('span.choice-dot'), h('span.choice-main', h('span.choice-title', c[1]))));
    });
    var sharesRow = null;
    if (opts.shares !== undefined) {
      sw = h('button.switch', { type: 'button', role: 'switch', 'aria-label': 'What they share', onclick: function () { st.shares = !st.shares; sync(); } }, h('span.switch-knob'));
      sharesRow = h('div.setting.flush', h('span.setting-text', h('span.setting-title', 'What they share'),
        h('span.setting-sub', 'Papers they share appear in your Public library.')), sw);
    }
    save.addEventListener('click', guard(function () {
      var kw = readAll ? [] : ed.value();
      entry.close();
      opts.onSave({ papers: st.papers, shares: st.shares, keywords: kw, readAll: readAll, global: useGlobal, notify: notify,
        nothing: st.papers !== 'off' && !readAll && !kw.length && !(useGlobal && S.authorGroups().groups.length) });
    }));
    entry = D.sheet({ title: opts.title }, h('div.sheet-pad',
      sharesRow,
      opts.private ? h('p.sheet-note.flush', 'Reading is private: they are not told.') : null,
      boxes, warn,
      h('p.sheet-note.flush.read-label', 'Their new papers'),
      radios, kwBox,
      h('div.sheet-buttons',
        opts.reading && opts.onStop ? h('button.btn.btn-quiet.read-stop', { type: 'button', onclick: guard(function () { entry.close(); opts.onStop(); }) }, 'Stop reading') : null,
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        save)));
    sync();
    return entry;
  }

  /** A Follow / Following toggle for an author or a search. make(keywords) returns the follow; suggest are chips for keywords. */
  function followButton(make, suggest, initial) {
    var f = make([]);
    var btn = h('button.btn.btn-quiet.follow-btn', { type: 'button' });
    function sync() {
      var on = S.findFollow(f.kind, f.label, f.oa) !== null;
      btn.textContent = f.kind === 'author' ? (on ? 'Reading' : 'Read') : (on ? 'Following' : 'Follow');
      btn.classList[on ? 'add' : 'remove']('is-on');
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    btn.addEventListener('click', guard(function () {
      var id = S.findFollow(f.kind, f.label, f.oa);
      var who = f.kind === 'author' ? f.label : '\u201c' + f.label + '\u201d';
      if (f.kind === 'author') {
        var cur = id === null ? null : S.follows().filter(function (x) { return x.id === id; })[0];
        readSheet({ title: (cur ? 'Reading ' : 'Read ') + who, papers: cur && cur.senior ? 'senior' : 'all', private: true,
          keywords: cur ? cur.keywords : (initial || []), suggest: suggest, reading: !!cur, confirm: cur ? 'Save' : 'Read',
          readAll: cur ? S.readsAll(cur.id) : undefined, global: cur ? S.followOptions(cur.id).global : true, notify: cur ? S.followOptions(cur.id).notify : false,
          onSave: function (choice) {
            var next = make(choice.keywords, choice.papers === 'senior');
            var fid = id;
            if (cur) S.setFollow(id, next.oa, choice.keywords); else fid = S.addFollow(next);
            if (!cur || S.readsAll(fid) !== choice.readAll) S.setReadsAll(fid, choice.readAll);
            if (S.followOptions(fid).global !== choice.global) S.setFollowOption(fid, 'global', choice.global);
            if (S.followOptions(fid).notify !== choice.notify) { S.setFollowOption(fid, 'notify', choice.notify); if (choice.notify) askNotifyNow(); }
            scheduleFeed(true);
            feedNow(cur ? 'after you changed what you read of ' + displayName(f.label) : 'from ' + displayName(f.label) + ', whom you started reading');
            D.toast(choice.nothing ? 'Reading ' + displayName(f.label) + ': nothing will come until you add keywords or tick Read all papers'
              : (choice.papers === 'senior' ? 'Their papers as first, last or corresponding author' : 'New papers by ' + displayName(f.label)) + ' will come to your Public library');
            sync(); syncTabs();
          },
          onStop: function () {
            S.removeFollow(id);
            if (!S.follows().length) scheduleFeed(false);
            D.toast('No longer reading ' + who);
            sync(); syncTabs();
          } });
        return;
      }
      if (id !== null) {
        D.actionSheet((f.kind === 'author' ? 'Reading ' : 'Following ') + who, [
          { icon: 'tag', label: 'Change keywords', action: guard(function () {
            var cur = S.follows().filter(function (x) { return x.id === id; })[0];
            keywordSheet('Keywords for ' + who, cur ? cur.keywords : [], suggest || [], 'Save', function (kw) {
              S.setFollowKeywords(id, kw);
              feedNow('after you changed an author\u2019s keywords');
              D.toast(kw.length ? 'Only papers mentioning ' + kw.join(' or ') : 'All new papers will come through');
            });
          }) },
          { icon: 'close', label: f.kind === 'author' ? 'Stop reading' : 'Stop following', danger: true, action: guard(function () {
            S.removeFollow(id);
            if (!S.follows().length) scheduleFeed(false);
            D.toast((f.kind === 'author' ? 'No longer reading ' : 'No longer following ') + who);
            sync(); syncTabs();
          }) }
        ]);
        return;
      }
      var verb = f.kind === 'author' ? 'Read' : 'Follow';
      keywordSheet(verb + ' ' + who, initial || [], suggest || [], verb, function (kw) {
        S.addFollow(make(kw));
        scheduleFeed(true);
        checkFeed(false);
        D.toast(f.kind === 'author' ? 'New papers by ' + f.label + ' will come to your Public library' : 'New papers will come to your Public library');
        sync(); syncTabs();
      });
    }));
    sync();
    btn.sync = sync;
    return btn;
  }

  /** The yellow Read button for a published author in Search: Reading once on; tags as for any author you read. */
  function readButton(author, kw) {
    var b = followButton(function (k, senior) { return O.authorFollow(author, k, senior); }, [], kw);
    b.classList.remove('btn-quiet', 'follow-btn');
    b.classList.add('btn-small', 'read-btn');
    return { node: b, sync: b.sync };
  }

  /**
   * A list of papers found online, each with a box to tick for adding.
   * load(cb) delivers { results, failed, note }; papers already in the library are marked and open on tap.
   */
  function openPickList(title, actions, waiting, load, describe, opts) {
    opts = opts || {};
    var status = h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', waiting));
    var list = h('div', { role: 'list' });
    var add = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Tick papers to add');
    var toggle = h('button.btn.btn-quiet', { type: 'button', hidden: true });
    var view = frame(title, [actions, toggle], [status, list], add);
    push(view);
    var rows = [];
    function haveIt(x) { return x.have !== null && x.have !== undefined; }
    function sync() {
      var n = rows.filter(function (x) { return x.on; }).length;
      rows.forEach(function (x) {
        x.node.classList[x.on ? 'add' : 'remove']('is-on');
        x.node.setAttribute('aria-checked', x.on ? 'true' : 'false');
      });
      add.textContent = n ? 'Add ' + plural(n, 'reference') : 'Tick papers to add';
      add.disabled = !n;
      var open = rows.filter(function (x) { return !haveIt(x); });
      toggle.hidden = !open.length;
      toggle.textContent = open.length && open.every(function (x) { return x.on; }) ? 'Select none' : 'Select all';
    }
    toggle.addEventListener('click', function () {
      var open = rows.filter(function (x) { return !haveIt(x); });
      var all = open.every(function (x) { return x.on; });
      open.forEach(function (x) { x.on = !all; });
      sync();
    });
    add.addEventListener('click', guard(function () {
      var picked = rows.filter(function (x) { return x.on; });
      if (!picked.length) return;
      var res = S.importRefs(picked.map(function (x) { return x.ref; }));
      picked.forEach(function (x, i) { if (opts.onAdd) opts.onAdd(x.ref, res.ids[i]); });
      refreshLibrary(false);
      if (roots.folders && roots.folders.render) roots.folders.render();
      picked.forEach(function (x, i) { x.have = res.ids[i]; x.on = false; x.node.classList.add('is-have'); x.state.textContent = 'In your library'; });
      res.added.forEach(function (rid) { N.checkOne(rid, function () {}); });
      sync();
      D.toast(res.added.length ? 'Added ' + plural(res.added.length, 'reference') : 'Already in your library');
    }));
    if (opts.onClose) view.onClose = function () { opts.onClose(rows); };
    load(guard(function (res) {
      if (top() !== view) return;
      D.clear(status);
      if (!res.results.length) {
        status.appendChild(h('p', res.note || (res.failed >= 3 ? 'The search services could not be reached. Check the internet connection.' : 'Nothing was found.')));
        return;
      }
      status.appendChild(h('p', describe(res)));
      res.results.forEach(function (r) {
        var x = { ref: r, on: false, have: r._inLibrary };
        if (opts.preselect && !haveIt(x) && !r._unsure) x.on = true;
        var names = r.authors.length ? r.authors : r.editors;
        x.state = h('span.pick-state', haveIt(x) ? 'In your library' : (r._free ? 'Free PDF available' : ''));
        x.node = h('button.pick', { type: 'button', role: 'checkbox', 'class': haveIt(x) ? 'is-have' : '', onclick: guard(function () {
          if (haveIt(x)) { openDetail(x.have); return; }
          x.on = !x.on;
          sync();
        }) },
          h('span.pick-box', h('span.check', icon('check', 16))),
          h('span.pick-main',
            h('span.pick-title', r.title),
            h('span.pick-sub', M.authorsLine(names, 3)),
            sourceNode(r, 'span.pick-sub.pick-source', true),
            r._from ? h('span.pick-sub.pick-from', r._from) : null,
            x.state));
        rows.push(x);
        list.appendChild(x.node);
      });
      sync();
    }));
    return view;
  }


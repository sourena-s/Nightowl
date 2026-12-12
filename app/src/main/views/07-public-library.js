  // =====================================================================
  // The Public library tab
  // =====================================================================

  function buildFeed() {
    var body = h('div.view-body.paper-list', { role: 'list' });
    var feedQuery = '';
    // beside the menu: Filter (shows or hides the filters), check for new papers, and switch every filter off
    var filterOpen = false;
    var fold = foldHandle(function () { filterOpen = !filterOpen; drawLabels(lastItems); }, ['Concepts', 'Keywords', 'Journals', 'Authors'], guard(function (i) {
      // the topic slider: that page's chips, and the boxes by it
      if (i === feedPage) return;
      var pg = feedPagesNow;
      if (pg && pg.isConnected && pg.clientWidth && pg.slideTo) { pg.slideTo(i); return; }
      feedPage = i;   // the filters folded away: the papers alone
      draw(lastItems, lastWaiting, true, true);
    }));
    // pulled down at the top of the papers: a yellow circle turns in the space opened above them while every author,
    // journal and keyword you read is searched online (as the menu's Check for new papers now)
    function refreshAll() {
      if (refreshing || demo) return;
      copiedNow = {};   // a refresh, like the next visit, moves the papers copied to the Personal library down
      refreshing = true; render(); feedNow('when you asked');
    }
    var PULL_AT = 64, PULL_MAX = 96, PULL_REST = 50;
    var pullLabel = h('span.pull-label');
    var cube = tesseractSpinner(44, { parts: true });   // as your profile's: the app icon's colours, shaded by part
    var pullStrip = h('div.pull-refresh', { 'aria-live': 'polite' }, cube.node, pullLabel);
    var pullBusy = false;
    function paintPull(px, state) {
      pullBusy = state === 'busy';
      pullStrip.style.height = Math.round(px) + 'px';
      pullStrip.classList.toggle('is-ready', state === 'ready');
      pullStrip.classList.toggle('is-settling', state !== 'drag' && state !== 'ready');
      pullLabel.textContent = state === 'busy' ? 'Searching\u2026' : px > 8 ? 'Search for new papers' : '';
      // pulling turns the tesseract with the finger, a quarter turn over the whole pull: the same cube in a cube at its
      // start and its end; while searching it turns on by itself
      if (state === 'busy') cube.spin(); else { cube.stop(); cube.draw(Math.min(1, px / PULL_MAX) * Math.PI / 2); }
    }
    // beside refresh: the papers one by one, or in boxes by the filter page shown
    var boxView = S.getMeta('public_boxes', '') === '1', pageTimer = null;
    var boxBtn = D.iconButton('groups', 'Show the papers in boxes', guard(function () {
      boxView = !boxView; S.setMeta('public_boxes', boxView ? '1' : ''); draw(lastItems, lastWaiting); body.scrollTop = 0;
    }), 'feed-boxes');
    // beside it: the network chosen in the reading network (if any), shown in place of the chips and the topic slider
    var netOn = S.getMeta('public_net_on', '') === '1', netPick = null;
    var netBtn = D.iconButton('network', 'Show the network', guard(function () {
      netOn = !netOn; netPick = null; S.setMeta('public_net_on', netOn ? '1' : '');
      if (netOn) filterOpen = true;
      draw(lastItems, lastWaiting); body.scrollTop = 0;
    }), 'feed-net-btn');
    var top = ribbon('Search papers', function (q) { feedQuery = q; render(); }, function () { openMainMenu(); }, 'Menu',
      [netBtn, boxBtn]);
    var cloud = h('div.label-cloud', { role: 'group', 'aria-label': 'Authors you read and follow' });
    var timeRow = h('div.label-cloud.year-row', { role: 'group', 'aria-label': 'How recent' });
    // the filters slide open under the search, pushing the papers down, and slide shut again
    var feedSpan = spanSlider(SPAN_ALL, function (i) { if (SPANS[i][0] === within) return; within = SPANS[i][0]; draw(lastItems, lastWaiting); body.scrollTop = 0; });
    // the chips on top, then how recent, just above the papers
    var labelsBox = h('div.labels-top.filter-panel', h('div.labels-inner', cloud, timeRow));
    fold.below(feedSpan.node);
    var el = h('section.view.view-feed.view-folders-like', top.node, labelsBox, fold.node, pullStrip, body);
    var picked = [];       // chips switched on (every chip starts off, and nothing is filtered)
    var feedPage = -1;     // the filter page shown: 0 Concepts, 1 Keywords, 2 Journals, 3 Authors (-1: not chosen yet)
    var within = 0;        // days, 0 = any time
    var following = [];    // names of the people you follow on the network (loaded when shown)
    var lastItems = [], lastWaiting = false;
    var refreshing = false;
    var view = { el: el, body: body };
    // pulling down when the papers are already at their top (touch), or scrolling up further there (wheel, trackpad)
    (function () {
      var y0 = null, x0 = 0, pulled = 0, pulling = false, wheel = 0, wheelTimer = null;
      body.addEventListener('touchstart', function (e) {
        y0 = refreshing || body.scrollTop > 0 || e.touches.length !== 1 ? null : e.touches[0].clientY;
        x0 = y0 === null ? 0 : e.touches[0].clientX; pulled = 0; pulling = false;
      }, { passive: true });
      body.addEventListener('touchmove', function (e) {
        if (y0 === null) return;
        var dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
        if (!pulling) {
          if (dy < 8 || Math.abs(dx) > dy || body.scrollTop > 0) { if (Math.abs(dx) > 8 || dy < -4) y0 = null; return; }
          pulling = true;
        }
        if (e.cancelable) e.preventDefault();   // the page itself does not move or bounce
        pulled = Math.min(PULL_MAX, Math.max(0, (dy - 8) * 0.55));
        paintPull(pulled, pulled >= PULL_AT ? 'ready' : 'drag');
      }, { passive: false });
      function release() {
        if (y0 === null) return;
        y0 = null;
        if (!pulling) return;
        pulling = false;
        if (pulled >= PULL_AT) refreshAll(); else paintPull(0, 'back');
      }
      body.addEventListener('touchend', release);
      body.addEventListener('touchcancel', release);
      body.addEventListener('wheel', function (e) {
        if (refreshing || body.scrollTop > 0 || e.deltaY >= 0) { wheel = 0; return; }
        wheel += -e.deltaY;
        paintPull(Math.min(PULL_MAX, wheel * 0.3), wheel * 0.3 >= PULL_AT ? 'ready' : 'drag');
        root.clearTimeout(wheelTimer);
        wheelTimer = root.setTimeout(function () { var go = wheel * 0.3 >= PULL_AT; wheel = 0; if (go) refreshAll(); else if (!refreshing) paintPull(0, 'back'); }, 220);
      }, { passive: true });
    })();
    var renderSeq = 0;
    var PAGE = 40;            // papers drawn at first (more as you scroll): a quick first screen
    var shown = PAGE;          // papers drawn; scrolling to the end draws the next 100
    var loadingMore = false;   // older papers being fetched
    var noMore = false;        // the sources had nothing older last time
    // near the end of the list: the next papers already here are added below; older papers are fetched only with Load more
    body.addEventListener('scroll', function () {
      if (body.scrollTop + body.clientHeight < body.scrollHeight - 600) return;
      if (lastShownAll === false) showMore();
    });
    function loadOlder() {
      if (loadingMore || noMore || feedQuery || !bridge.feedMore || demo) return;
      loadingMore = true;
      draw(lastItems, lastWaiting, true);
      bridge.feedMore();
    }
    var lastShownAll = true;


    /** Follow one journal: optional keywords (any one in the title or abstract), then its new papers come here. */
    function followSource(j) {
      var have = S.follows().filter(function (f) { return f.oa === O.journalFollow(j, []).oa; })[0];
      if (have) { manageFollow(have); return; }
      var hasGlobal = S.journalGroups().groups.length > 0;
      groupSheet({ title: 'Read ' + j.name, groups: [], confirm: 'Read',
        note: 'A paper comes through if it has every word of any one line. A Concept stands for any of its keywords. A journal is never read in full.',
        toggle: { label: 'Also the global keywords for all journals' + (hasGlobal ? '' : ' (none yet)'), on: true }, onSave: function (kw, useGlobal) {
        var fid = S.addFollow(O.journalFollow(j, kw));
        if (!useGlobal) S.setFollowOption(fid, 'global', false);
        scheduleFeed(true);
        refreshing = true; render(); syncTabs();
        feedNow('from ' + j.name + ', which you started reading');
        D.toast(!kw.length && !(useGlobal && hasGlobal) ? 'Reading ' + j.name + ': add keywords, or nothing comes' : 'Reading ' + j.name);
        refreshReading();
      } });
    }

    /** Find a journal, then optional keywords (any one in the title or abstract), then its new papers come here. */
    function followJournal() {
      var input = h('input.input', { type: 'search', placeholder: 'Journal name, e.g. Nature Neuroscience', 'aria-label': 'Journal name', enterkeyhint: 'search' });
      var list = h('div.actions.journal-list', { role: 'list' });
      var entry, timer = null, seq = 0;
      function find() {
        var q = input.value.trim(), mine = ++seq;
        D.clear(list);
        if (q.length < 3) { list.appendChild(h('p.note-line', 'Type at least three letters of the journal\u2019s name.')); return; }
        list.appendChild(h('p.note-line', 'Searching\u2026'));
        O.findJournals(q, guard(function (err, found) {
          if (mine !== seq) return;
          D.clear(list);
          if (err) { list.appendChild(h('p.note-line', 'Could not search: ' + err.message)); return; }
          if (!found.length) { list.appendChild(h('p.note-line', 'No journal by that name.')); return; }
          var have = {};
          S.follows().forEach(function (f) { have[f.oa] = 1; });
          found.forEach(function (j) {
            var follow = O.journalFollow(j, []), already = have[follow.oa];
            list.appendChild(h('button.action', { type: 'button', role: 'listitem', onclick: guard(function () {
              if (already) { D.toast('You already follow ' + j.name); return; }
              entry.close();
              followSource(j);
            }) }, icon('file'), h('span.action-text', h('span.action-label', j.name),
              h('span.action-hint', already ? 'Following' : [j.publisher, j.works ? j.works.toLocaleString('en') + ' papers' : ''].filter(Boolean).join(', ')))));
          });
        }));
      }
      input.addEventListener('input', function () { if (timer) root.clearTimeout(timer); timer = root.setTimeout(guard(find), 450); });
      entry = D.sheet({ title: 'Follow a journal' }, h('div.sheet-pad', input, list));
      root.setTimeout(function () { input.focus(); }, 60);
    }

    /**
     * The journal list: choose a field (and, if you like, a subfield); its journals come by impact, each with a tick.
     * The ticked ones are read with the global keywords for all journals (their own keywords can be added later).
     */
    function journalList() {
      var fieldSel = h('select.input.jl-select', { 'aria-label': 'Field' }, h('option', { value: '' }, 'Loading fields\u2026'));
      var subSel = h('select.input.jl-select', { 'aria-label': 'Subfield', disabled: 'disabled' }, h('option', { value: '' }, 'All of the field'));
      var list = h('div.jl-list', { role: 'list' });
      var note = h('p.help-note.note-line.jl-note', 'Choose a field. Its journals come by impact (two-year mean citations per paper, from OpenAlex).');
      var addBtn = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: 'disabled', onclick: guard(addTicked) }, 'Tick journals to read');
      var picked = {}, found = [], seq = 0;
      var have = {};
      S.follows().forEach(function (f) { if (f.kind === 'journal') have[f.oa] = 1; });
      function paintAdd() {
        var n = Object.keys(picked).length;
        addBtn.disabled = !n;
        addBtn.textContent = n ? 'Read ' + plural(n, 'journal') : 'Tick journals to read';
      }
      function load() {
        var mine = ++seq, field = fieldSel.value, sub = subSel.value;
        D.clear(list); picked = {}; paintAdd();
        if (!field) return;
        note.textContent = 'Finding the journals of ' + (sub ? subSel.options[subSel.selectedIndex].text : fieldSel.options[fieldSel.selectedIndex].text) + '\u2026';
        O.fieldJournals({ field: field, subfield: sub }, guard(function (err, js) {
          if (mine !== seq) return;
          if (err) { note.textContent = 'Could not get the journals: ' + err.message; return; }
          found = js;
          note.textContent = js.length ? plural(js.length, 'journal') + ', highest impact first. Impact: two-year mean citations per paper; h: h-index.' : 'No journals found for this field.';
          js.forEach(function (j) {
            var already = have[O.journalFollow(j, []).oa];
            var row = h('button.choice.is-multi.jl-row', { type: 'button', role: 'checkbox', 'aria-checked': already ? 'true' : 'false', 'class': already ? 'is-on is-have' : '',
              disabled: already ? 'disabled' : null,
              onclick: guard(function () {
                if (picked[j.id]) delete picked[j.id]; else picked[j.id] = j;
                row.classList.toggle('is-on', !!picked[j.id]);
                row.setAttribute('aria-checked', picked[j.id] ? 'true' : 'false');
                paintAdd();
              }) },
              h('span.choice-dot.is-box'),
              h('span.choice-main', h('span.choice-title', j.name),
                h('span.choice-sub', [already ? 'Reading' : '', 'Impact ' + j.impact.toFixed(1), 'h ' + j.h, j.publisher].filter(Boolean).join(' \u00b7 '))));
            list.appendChild(row);
          });
        }));
      }
      function addTicked() {
        var js = Object.keys(picked).map(function (k) { return picked[k]; });
        if (!js.length) return;
        js.forEach(function (j) { S.addFollow(O.journalFollow(j, [])); });
        scheduleFeed(true);
        entry.close();
        refreshing = true; render(); syncTabs();
        feedNow('from ' + plural(js.length, 'journal') + ' you started reading');
        D.toast(S.journalGroups().groups.length ? 'Reading ' + plural(js.length, 'journal') + ' with your keywords for all journals'
          : 'Reading ' + plural(js.length, 'journal') + ': add keywords for all journals, or nothing comes');
        refreshReading();
      }
      fieldSel.addEventListener('change', guard(function () {
        D.clear(subSel); subSel.appendChild(h('option', { value: '' }, 'All of the field'));
        subSel.disabled = true;
        load();
        var f = fieldSel.value;
        if (!f) return;
        O.researchFields(f, guard(function (err, subs) {
          if (err || fieldSel.value !== f) return;
          subs.forEach(function (x) { subSel.appendChild(h('option', { value: x.id }, x.name)); });
          subSel.disabled = !subs.length;
        }));
      }));
      subSel.addEventListener('change', guard(load));
      O.researchFields('', guard(function (err, fields) {
        D.clear(fieldSel);
        if (err) { fieldSel.appendChild(h('option', { value: '' }, 'Could not load the fields')); note.textContent = err.message; return; }
        fieldSel.appendChild(h('option', { value: '' }, 'Choose a field'));
        fields.forEach(function (x) { fieldSel.appendChild(h('option', { value: x.id }, x.name)); });
      }));
      var entry = D.sheet({ title: 'Journal list' }, h('div.sheet-pad.jl-pad', h('div.jl-pick', fieldSel, subSel), note, list, h('div.jl-foot', addBtn)));
    }


    function hiddenKeys() { try { var k = JSON.parse(S.getMeta('public_hidden', '[]')); return Array.isArray(k) ? k : []; } catch (e) { return []; } }
    function hide(key) {
      var k = hiddenKeys();
      if (k.indexOf(key) < 0) k.push(key);
      S.setMeta('public_hidden', JSON.stringify(k.slice(-1000)));
    }

    /** Papers from authors and searches you read, not yet in your library. */
    // papers already read from the feed, by key: parsing each one's record again on every visit is what made the tab slow
    var parsed = {};
    function readItems() {
      var refs = [];
      // only as many as are shown, and the next page
      S.feedItems(shown + PAGE).forEach(function (it) {
        var c = parsed[it.key];
        if (!c || c.raw !== it.raw) { c = parsed[it.key] = { raw: it.raw, ref: O.feedRef(it) }; }
        var r = c.ref;
        if (r && r.title) { r._item = it; refs.push(r); }
      });
      var dups = S.checkDuplicates(refs);
      // looked up once per visit, not once per paper
      var jg = S.journalGroups().groups, ag = S.authorGroups().groups, cs = S.concepts();
      var byLabel = {};
      // each follow's logic, compiled once per visit (as the check uses it: its own keywords and the global ones, if ticked)
      S.follows().forEach(function (f) {
        var op = S.followOptions(f.id), all = f.kind === 'author' && op.all;
        var lines = (op.own ? f.keywords : []).concat(op.global ? (f.kind === 'journal' ? jg : f.kind === 'author' ? ag : []) : []);
        byLabel[f.label] = { f: f, all: all, rule: TESS.logic.compile(lines, cs) };
      });
      return pairVersions(refs.filter(function (r, i) {
        // a review or an author response fetched before this check existed: dropped, as if never come
        if (!r._item.copied && TESS.logic.reviewPiece(r.title, r.type, r.doi)) { S.setFeedState(r._item.key, 2); return false; }
        if (dups[i] === null || r._item.copied) return true;   // copied to the Personal library from here: it stays, marked
        // already in your Personal library: shown, marked as there (green), not hidden
        S.setFeedState(r._item.key, 4); r._item.copied = true;
        return true;
      }).map(function (r) {
        var said = null;
        return { ref: r, at: r._item.date || '', fresh: r._item.fresh, copied: !!r._item.copied, text: U.fold([r.title, r.abstract, r.journal].join(' ')), feed: true,
          sources: (r._item.via || []).map(function (l) {
            var e = byLabel[l], f = e ? e.f : null;
            var kind = f ? f.kind : 'author';
            // the keyword groups of its query that this paper matched
            var matched = [];
            if (f && (kind === 'journal' || kind === 'author') && !e.all) {
              if (said === null) said = TESS.logic.canon([r.title, r.abstract].join(' '));
              matched = e.rule.words(said);
            }
            return { key: 'r:' + U.fold(l), name: kind === 'author' ? displayName(l) : kind === 'journal' ? shortJournal(l) : l, role: kind === 'author' ? 'published' : kind === 'journal' ? 'journal' : 'search', matched: matched };
          }) };
      }));
    }

    /**
     * A preprint and its journal version (same title and first author), both in the Public library: one box, the
     * journal version's, with the preprint beside it (its PDF too); what brought either in is shown. Adding,
     * removing or marking it low priority counts for both.
     */
    function pairVersions(items) {
      var R = TESS.records;
      if (!R) return items;
      function join(a, b) {
        a.pairKeys = (a.pairKeys || []).concat(b.ref._item ? [b.ref._item.key] : [], b.pairKeys || []);
        a.fresh = a.fresh || b.fresh;
        a.copied = a.copied || b.copied;
        if (b.at > a.at) a.at = b.at;
        var seen = {};
        a.sources = a.sources.concat(b.sources).filter(function (src) { if (seen[src.key]) return false; seen[src.key] = 1; return true; });
        if (!a.ref.abstract && b.ref.abstract) a.ref.abstract = b.ref.abstract;
      }
      // the same paper by its DOI (OpenAlex can answer a preprint's DOI with the journal version): once
      var byDoi = {};
      items = items.filter(function (x) {
        var k = R.keyOf(x.ref);
        if (!k) return true;
        if (byDoi[k]) { join(byDoi[k], x); return false; }
        byDoi[k] = x;
        return true;
      });
      var byKey = {};
      items.forEach(function (x, i) { var k = R.versionKey(x.ref); if (k) (byKey[k] = byKey[k] || []).push(i); });
      var drop = {};
      Object.keys(byKey).forEach(function (k) {
        var at = byKey[k];
        if (at.length < 2) return;
        var pub = at.filter(function (i) { return !R.isPreprint(items[i].ref); })[0];
        var pre = at.filter(function (i) { return R.isPreprint(items[i].ref); })[0];
        if (pub === undefined || pre === undefined) return;
        var a = items[pub], b = items[pre];
        a.ref._pair = b.ref;
        join(a, b);
        drop[pre] = 1;
      });
      return items.filter(function (x, i) { return !drop[i]; });
    }

    /** The same paper (by DOI, else by title) once: the first kept, with every source, new if any copy is. */
    function sameOnce(list) {
      var at = {}, out = [];
      list.forEach(function (x) {
        var r = x.ref || {}, k = r.doi ? 'doi:' + U.fold(U.cleanDoi(r.doi)) : r.title ? 't:' + U.titleKey(r.title) : '';
        var first = k ? at[k] : null;
        if (!first) { if (k) at[k] = x; out.push(x); return; }
        (x.sources || []).forEach(function (src) { if (!(first.sources || []).some(function (o) { return o.key === src.key; })) (first.sources = first.sources || []).push(src); });
        if (x.fresh) first.fresh = true;
      });
      return out;
    }

    function render() {
      var seq = ++renderSeq;
      var items = readItems();
      if (!demo && TESS.people && TESS.people.canShare() && TESS.people.followingNames && !following.loaded) {
        following.loaded = true;
        TESS.people.followingNames(guard(function (names) { following = names || []; following.loaded = true; followedNames = following.slice(); draw(lastItems, lastWaiting); }));
      }
      if (!demo && TESS.people && TESS.people.canShare()) {
        draw(items, true);   // what we have now; shares follow
        TESS.people.timeline(guard(function (list) {
          if (seq !== renderSeq || !list || !list.length) return;
          var gone = hiddenKeys();
          list = list.filter(function (sh) { return gone.indexOf(sh.key) < 0; });
          var refs = list.map(TESS.people.shareRef);
          var have = S.checkDuplicates(refs);
          list.forEach(function (sh, i) {
            // shared papers are dated by when they were published, papers sent to you by when they were sent
            items.push({ ref: refs[i], at: sh.private ? sh.at : (sh.published || (sh.year ? String(sh.year) : '')), fresh: sh.fresh, text: U.fold([sh.title, sh.journal].join(' ')),
              by: sh.by.name, sent: !!sh.private, share: sh, have: have[i], copied: have[i] !== null,
              sources: [{ key: 'f:' + U.fold(sh.by.name), name: sh.by.name, role: sh.private ? 'sent' : 'shared' }] });
          });
          draw(items, false);
          syncTabs();
        }));
      } else {
        draw(items, false);
      }
    }

    /** The search box: title, authors, journal or who sent it; when nothing matches, the abstracts. */
    function filtered(items) {
      var q = U.fold(feedQuery);
      if (!q) return items;
      var words = q.split(/\s+/).filter(function (w) { return w; });
      function has(text) { return words.every(function (w) { return text.indexOf(w) >= 0; }); }
      var hit = items.filter(function (x) {
        var r = x.ref || {};
        return has(U.fold([r.title, (r.authors || []).join(' '), r.journal, x.by].join(' ')));
      });
      if (hit.length) return hit;
      hit = items.filter(function (x) { return x.ref && x.ref.abstract && has(U.fold(x.ref.abstract)); });
      hit.inAbstract = true;
      return hit;
    }



    /** The labels on top, in groups: who shared papers with you (people you follow, and anyone who sent you one), whose papers you read, and your searches. */
    function drawLabels(items) {
      D.clear(cloud);
      var net = publicNet();
      netBtn.hidden = !net;
      if (!net) { netOn = false; netPick = null; }
      netBtn.classList.toggle('is-on', netOn);
      netBtn.setAttribute('aria-pressed', netOn ? 'true' : 'false');
      el.classList.toggle('is-net', netOn);
      if (netOn) { cloud.appendChild(netGraph(net, items)); paintPanel(); return; }
      var seen = {}, groups = { shared: [], published: [], journal: [], search: [] };
      function add(src) {
        if (seen[src.key]) return;
        seen[src.key] = 1;
        groups[src.role === 'sent' ? 'shared' : src.role].push(src);
      }
      S.follows().forEach(function (f) {
        if (f.kind === 'journal') { var jk = journalKey(f.label); if (jk) add({ key: jk, name: shortJournal(M.cleanJournal(f.label)), role: 'journal' }); return; }
        add({ key: 'r:' + U.fold(f.label), name: f.kind === 'author' ? displayName(f.label) : f.label, role: f.kind === 'author' ? 'published' : 'search' });
      });
      following.forEach(function (n) { add({ key: 'f:' + U.fold(n), name: n, role: 'shared' }); });
      // the journals the papers appeared in, as chips too (a paper from an author you read, in a journal you do not)
      items.forEach(function (x) {
        (x.sources || []).forEach(function (src) { if (src.role !== 'journal') add(src); });
        var jk = journalKey(x.ref && x.ref.journal);
        if (jk) add({ key: jk, name: shortJournal(M.cleanJournal(x.ref.journal)), role: 'journal' });
      });
      // the filters: the papers' keyword tags, which journal, and how recent; Filter shows or hides them
      function redraw() { draw(lastItems, lastWaiting); body.scrollTop = 0; }
      // tapping a page's name (Keywords, Journals...) switches the chips off (nothing filtered by them); again, the same
      // chips come back, unless a chip was tapped in between
      function section(title, chips, list, i) {
        // at the right of its name, a small square: a cross while chips of this page are on; tapped, they go off (the
        // square empty); tapped again, the same chips come back, unless a chip was tapped in between
        var box = filterBox(guard(function () {
          if (picked.length) { headMemo = { keys: picked, at: activeAt }; picked = []; activeAt = -1; }
          else if (headMemo) { picked = headMemo.keys; activeAt = headMemo.at; headMemo = null; }
          redraw();
        }));
        // one state for every topic: a cross while chips are on (on any topic), the round arrow while they can come back
        box.paint(picked.length ? 'on' : headMemo ? 'off' : '', title);
        var head = h('div.filter-head.is-toggle.kw-head', { 'class': picked.length ? 'has-on' : '' }, box);
        return h('div.filter-sec.is-open', head, h('div.label-cloud.filter-body', chips));
      }
      // every chip starts off (outlined) and nothing is filtered; tapping one switches it on: only its papers, and
      // those of the others switched on with it
      function chipsOf(list, i) {
        return list.map(function (src) {
          var on = isOn(src.key, i);
          return h('button.label-chip', { type: 'button', 'class': (on ? 'is-on' : '') + (i === 0 ? ' is-concept' : ''), 'aria-pressed': on ? 'true' : 'false', 'data-key': src.key, style: '--c:' + labelColour(src.name),
            onclick: guard(function () {
              // on or off; on a page other than the one that filters, that filter goes and this chip alone is on
              if (activeAt !== i) { picked = []; activeAt = i; on = false; }
              picked = picked.filter(function (k) { return k !== src.key; });
              if (!on) picked.push(src.key);
              if (!picked.length) activeAt = -1;
              headMemo = null;
              redraw();
            }) }, src.name);
        });
      }
      // the keyword tags the papers carry (what each journal's keywords matched)
      var tagSeen = {}, tags = [];
      items.forEach(function (x) {
        tagsOf(x).forEach(function (t) {
          var k = 't:' + U.fold(t);
          if (!tagSeen[k]) { tagSeen[k] = 1; tags.push({ key: k, name: t }); }
        });
      });
      tags.sort(function (a, b) { return a.name.localeCompare(b.name); });
      var conSeen = {};
      conceptsOf(items).forEach(function (c) { conSeen[c.key] = 1; });
      picked = picked.filter(function (k) { return seen[k] || tagSeen[k] || conSeen[k]; });
      if (!picked.length) activeAt = -1;
      // how recent on top (made once, so it can be dragged while the rest is drawn again), then keywords and journals
      var at = spanAt(within);
      feedSpan.paint(at);
      // four pages side by side, swiped between: Concepts, Keywords, Journals, then the authors you read or follow
      // (and the people who share with you). The page shown is kept as they are drawn again.
      var cons = conceptsOf(items);
      var authors = groups.published.concat(groups.shared);
      var PAGE_NAMES = ['Concepts', 'Keywords', 'Journals', 'Authors'];
      var lists = [cons, tags, groups.journal, authors];
      var empty = ['No Concepts yet. Hold a keyword to make one.', 'No keywords on these papers.', 'No journal here.', 'You do not read or follow any author yet. Find them with the search in Search logic.'];
      var secs = lists.map(function (list, i) {
        return section(PAGE_NAMES[i], list.length ? chipsOf(list, i) : [h('p.kw-hint', empty[i])], list, i);
      });
      var pages = h('div.kw-pages.feed-pages', secs.map(function (sec, i) { return holdHead(h('div.kw-page' + (i ? '.kw-page' + (i + 1) : '.kw-page1'), sec)); }));
      if (feedPage < 0) feedPage = 0;
      fold.label(PAGE_NAMES[feedPage]);
      var pager = h('div.lib-pager', { 'aria-hidden': 'true' }, secs.map(function (x, i) { return h('span', { 'class': i === feedPage ? 'is-on' : '' }); }));
      pages.addEventListener('scroll', function () {
        var i = Math.round(pages.scrollLeft / (pages.clientWidth || 1));
        if (i === feedPage || i < 0 || i >= secs.length) return;
        feedPage = i;
        fold.label(PAGE_NAMES[i]);
        Array.prototype.forEach.call(pager.children, function (d, j) { d.classList.toggle('is-on', j === i); });
      }, { passive: true });
      // once the strip has stopped (drawing mid-swipe would stop it): the papers below follow the page; the chips
      // stay as they are (they do not change with the page), so nothing flashes
      fitPages(pages);
      var bodyFor = feedPage;
      pages.onSettle(guard(function () {
        if (feedPage === bodyFor) return;
        bodyFor = feedPage;
        if (picked.length || within || (boxView && !feedQuery)) draw(lastItems, lastWaiting, true, true);
      }));
      feedPagesNow = pages;
      // the page dots above the chips, so the swipe is seen before the chips
      cloud.appendChild(pager);
      cloud.appendChild(h('div.feed-filters', h('div.filter-secs', pages)));
      // drawn again on the page shown, at once and without animating there (else a tap shows Concepts for a moment,
      // then a fast swipe back); again a moment later if it was not laid out yet (the tab hidden)
      var startAt = feedPage;
      function toPage() { pages.style.scrollBehavior = 'auto'; pages.scrollLeft = pages.children[startAt].offsetLeft - pages.children[0].offsetLeft; pages.style.scrollBehavior = ''; }
      if (startAt) { toPage(); if (!pages.clientWidth) root.setTimeout(toPage, 0); }
      paintPanel();
    }
    /** The filters' frame as things stand: open or folded, the buttons beside the search, the pull circle. */
    function paintPanel() {
      fold.paint(filterOpen, (netOn ? !!netPick : picked.length) || within);
      viewIcon(boxBtn, boxView);
      boxBtn.setAttribute('aria-pressed', boxView ? 'true' : 'false');
      boxBtn.setAttribute('aria-label', boxView ? 'Show the papers one by one' : 'Show the papers in boxes by ' + PAGE_TITLES[feedPage < 0 ? 0 : feedPage].toLowerCase());
      // searching online: the yellow circle turns above the papers until they are in
      if (refreshing) paintPull(PULL_REST, 'busy');
      else if (pullBusy) paintPull(0, 'back');
      D.clear(timeRow);
      labelsBox.hidden = false;
      labelsBox.classList[filterOpen ? 'add' : 'remove']('is-open');
      el.classList.toggle('has-filter-open', filterOpen);
      labelsBox.setAttribute('aria-hidden', filterOpen ? 'false' : 'true');
      if ('inert' in labelsBox) labelsBox.inert = !filterOpen;
    }

    /** The Concepts a paper has: any of a Concept's keywords among its keyword tags, or in its title, abstract or journal. */
    function conceptKeys(x) {
      if (x._ck) return x._ck;
      var cs = S.concepts();
      if (!cs.length) return (x._ck = []);
      var tags = tagsOf(x).map(U.fold), L = TESS.logic;
      // in the text: whole words, British and American alike, as the reading logic matches (Tau is not Taurine)
      var said = null;
      var out = cs.filter(function (c) {
        return c.words.some(function (w) {
          if (!w) return false;
          if (tags.indexOf(U.fold(w)) >= 0) return true;
          if (said === null) said = L.canon(x.text || '');
          return L.keyForms(w).some(function (f) { return L.hasPhrase(said, f); });
        });
      }).map(function (c) { return 'c:' + U.fold(c.name); });
      return (x._ck = out);
    }
    /** The Concepts these papers have, in the order they were made. */
    function conceptsOf(items) {
      var has = {};
      items.forEach(function (x) { conceptKeys(x).forEach(function (k) { has[k] = 1; }); });
      return S.concepts().filter(function (c) { return has['c:' + U.fold(c.name)]; }).map(function (c) { return { key: 'c:' + U.fold(c.name), name: c.name }; });
    }

    /** The keyword tags on a paper: the words its journals' keyword groups matched. */
    function tagsOf(x) {
      var out = [];
      (x.sources || []).forEach(function (src) {
        (src.matched || []).forEach(function (g) {
          String(g).split(',').forEach(function (w) {
            w = w.trim();
            if (!w || w.charAt(0) === '@') return;   // a Concept the logic matched: among the Concepts, not the keywords
            w = U.capital(w);
            if (out.map(U.fold).indexOf(U.fold(w)) < 0) out.push(w);
          });
        });
      });
      return out;
    }

    var PAGE_TITLES = ['Concepts', 'Keywords', 'Journals', 'Authors'];
    var openBoxes = {};   // the boxes opened during this visit (all start folded)
    /** What a paper is filed under on a filter page: [{ key, name }]. */
    function filedUnder(x, page) {
      if (page === 0) { var cs = {}; S.concepts().forEach(function (c) { cs['c:' + U.fold(c.name)] = c.name; }); return conceptKeys(x).map(function (k) { return { key: k, name: cs[k] || k.slice(2) }; }); }
      if (page === 1) return tagsOf(x).map(function (t) { return { key: 't:' + U.fold(t), name: t }; });
      // journals: where the paper itself appeared (not the journal you read that brought it, which may be none)
      if (page === 2) { var jn = x.ref && M.cleanJournal(x.ref.journal || ''); return jn ? [{ key: 'j:' + U.fold(jn), name: shortJournal(jn) }] : []; }
      var roles = ['published', 'shared', 'sent'];
      return (x.sources || []).filter(function (src) { return roles.indexOf(src.role) >= 0; }).map(function (src) { return { key: src.key, name: src.name }; });
    }
    /** The papers in coloured boxes, one per Concept, keyword, journal or author (by the page shown), then Uncategorized. */
    // a paper's publication date as text that sorts (2025-03-14, or the year alone), '' when unknown (sorts last)
    function pubKey(r) {
      r = r || {};
      var d = String(r.date || r.published || '');
      if (/^\d{4}(-\d\d){0,2}/.test(d)) return d.slice(0, 10);
      return r.year ? String(r.year) : '';
    }
    function drawBoxes(list) {
      var page = feedPage < 0 ? 0 : feedPage, groups = {}, order = [], none = [];
      // the new papers of this update (the number on the tab): together in a yellow box first, until the next visit,
      // when they are sorted into the other boxes as any paper
      var news = list.filter(function (x) { return x.fresh; });
      if (news.length) list = list.filter(function (x) { return !x.fresh; });
      // chips chosen on this page: only their boxes (a paper by two chosen authors stands in both)
      var only = picked.length && activeAt === page ? picked : null;
      list.forEach(function (x) {
        var under = filedUnder(x, page);
        if (only) {
          if (page === 2) {   // a journal chosen may be the one you read that brought the paper
            var names = {}, read = readNames().journals;
            Object.keys(read).forEach(function (k) { names[journalKey(read[k])] = shortJournal(M.cleanJournal(read[k])); });
            under.forEach(function (u) { names[u.key] = u.name; });
            under = journalKeys(x).map(function (k) { return { key: k, name: names[k] || k.slice(2) }; });
          }
          under = under.filter(function (u) { return only.indexOf(u.key) >= 0; });
        }
        if (!under.length) { none.push(x); return; }
        under.forEach(function (u) {
          if (!groups[u.key]) { groups[u.key] = { key: u.key, name: u.name, items: [] }; order.push(u.key); }
          groups[u.key].items.push(x);
        });
      });
      // Concepts in the order they were made; the rest by how many papers
      var gs = order.map(function (k) { return groups[k]; });
      if (page === 0) { var at = {}; S.concepts().forEach(function (c, i) { at['c:' + U.fold(c.name)] = i; }); gs.sort(function (a, b) { return at[a.key] - at[b.key]; }); }
      else gs.sort(function (a, b) { return b.items.length - a.items.length || a.name.localeCompare(b.name); });
      if (!gs.length && !none.length && !news.length) return;
      var host = h('div.boxes-host');
      body.appendChild(host);
      var makers = gs.map(function (g) { return function () { return feedBox(g.name, page + '|' + g.key, g.items, false); }; });
      if (news.length) makers.unshift(function () { return feedBox('New', '\u0000new', news, false, '#F3B63F'); });
      if (none.length) makers.push(function () { return feedBox('Uncategorized', page + '|\u0000none', none, true); });
      paced('feed', host, makers);
    }
    function feedBox(name, key, items, uncategorised, colour) {
      items = items.slice().sort(function (a, b) { return pubKey(b.ref).localeCompare(pubKey(a.ref)); });
      var open = !!openBoxes[key], CITES = 8, allCites = false, page = feedPage < 0 ? 0 : feedPage;
      var list = h('div.shelf-papers'), cites = h('div.shelf-cites', { role: 'list' });
      var head = h('button.shelf-head', { type: 'button', onclick: guard(function () { open = !open; openBoxes[key] = open; paint(); }) },
        h('span.shelf-name', name), h('span.shelf-count', String(items.length)), h('span.shelf-arrow', icon('down', 16)));
      var box = h('section.shelf-box.feed-box', { style: '--c:' + (colour || (uncategorised ? '#8a8b93' : labelColour(name))), 'class': uncategorised ? 'is-uncategorised' : '' }, head, cites, list);
      function cite(x) {
        var r = x.ref || {}, a = r.authors || [];
        var who = a.length ? M.nameParts(a[0]).family : (r.title || 'Untitled');
        return who + (a.length > 1 ? ' et al.' : '') + (r.year ? ' (' + r.year + ')' : '');
      }
      function paint() {
        box.classList.toggle('is-open', open);
        head.setAttribute('aria-expanded', open ? 'true' : 'false');
        head.setAttribute('aria-label', (open ? 'Fold ' : 'Open ') + name + ', ' + plural(items.length, 'paper'));
        list.hidden = !open; cites.hidden = open;
        if (open && !list.firstChild) items.forEach(function (x) { list.appendChild(feedCard(x)); });
        if (!open && !cites.firstChild) {
          // folded: each paper as a row, first author et al. (year); tapped, the box opens on that paper
          D.clear(cites);
          items.slice(0, allCites ? items.length : CITES).forEach(function (x, i) {
            // a new paper (the ones the banner counts) stands out in bright yellow
            cites.appendChild(h('button.shelf-cite', { type: 'button', role: 'listitem', 'class': (x.fresh ? 'is-fresh' : '') + (noticeOf(x) === 'withdrawal' ? ' is-withdrawn' : ''), title: (x.fresh ? 'New: ' : '') + ((x.ref && x.ref.title) || ''), onclick: guard(function () {
              open = true; openBoxes[key] = true; paint();
              var card = list.children[i];
              if (card) { if (!card.classList.contains('is-open')) toggleFeedPreview(card, x, boxCtx); root.setTimeout(function () { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60); }
            }) }, cite(x), (page !== 2 || uncategorised) && x.ref && x.ref.journal ? h('i.shelf-cite-journal', ' ' + shortJournal(x.ref.journal)) : null));
          });
          if (!allCites && items.length > CITES) cites.appendChild(h('button.shelf-cite.is-more', { type: 'button', onclick: guard(function () { allCites = true; D.clear(cites); paint(); }) },
            'and ' + plural(items.length - CITES, 'more paper')));
        }
      }
      paint();
      return box;
    }

    // low priority (swiped left): kept on this phone only. Marked during this visit, a paper stays where it is, in red;
    // at the next visit it goes down, under the orange line, with the others (folded away unless opened)
    function lowMap() { try { var o = JSON.parse(S.getMeta('public_low', '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
    var low = lowMap(), lowNow = {}, lowOpen = false, copiedNow = {};
    function keyOf(x) { return x.feed && x.ref._item ? x.ref._item.key : x.share ? 's:' + x.share.key : 'd:' + (x.ref.doi || x.ref.title); }
    // low: swiped left here, or removed from your Personal library
    function isLow(x) { return !!low[keyOf(x)] || (!!x.ref && wasRemoved(x.ref) && S.checkDuplicates([x.ref])[0] == null); }
    function setLow(x, on, card) {
      var k = keyOf(x);
      if (on) { low[k] = Date.now(); lowNow[k] = 1; } else { delete low[k]; delete lowNow[k]; keepSaved(x, card); if (x.ref) forgetRemoved(x.ref); }
      var keys = Object.keys(low);
      if (keys.length > 5000) keys.sort(function (a, b) { return low[a] - low[b]; }).slice(0, keys.length - 5000).forEach(function (o) { delete low[o]; });
      S.setMeta('public_low', JSON.stringify(low));
      // taken back in the low-priority part: it goes up among the others at once
      if (!on && card && card.closest('.low-part')) { draw(lastItems, lastWaiting, true); return; }
      if (card) {
        markLow(card, on);
        // overridden: neutral in the Public library (a saved copy stays in your Personal library, not removed)
      } else draw(lastItems, lastWaiting, true);
      // out of scope, but already kept in the Personal library: ask whether to take it out of there too
      if (on) {
        var have = S.checkDuplicates([x.ref])[0];
        if (have !== null && have !== undefined) offerRemoval(x, have, card);
      }
    }
    // a saved (green) paper swiped left: marked to leave your Personal library too, removed when you leave the Public
    // library (as papers swiped left there); swiped right, it stays
    function offerRemoval(x, id, card) {
      var r = S.get(id);
      if (!r || heldUntil(r)) return;   // shared publicly this week: it stays
      doomed[id] = 1;
      if (card) {
        // red, not green: the green line goes until it is swiped right again
        card.classList.remove('is-copied');
        var cp = card.querySelector('.pcard-copied');
        if (cp) cp.parentNode.removeChild(cp);
        var hd = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-doomline');
        if (hd && !line) hd.appendChild(h('span.pcard-doomline', 'It also leaves your Personal library.'));
      }
    }
    function keepSaved(x, card) {
      var have = S.checkDuplicates([x.ref])[0];
      if (have !== null && have !== undefined) delete doomed[have];
      var line = card && card.querySelector('.pcard-doomline');
      if (line) line.parentNode.removeChild(line);
    }
    var boxCtx = { scroller: body, onChange: function () { render(); }, remove: function (x) { removeItem(x); },
      swipe: true, saveWords: true, isLow: isLow, setLow: setLow, panel: true, saveBySwipe: true,
      add: function (x, card) {
        addFromPublic(x);
        copiedNow[keyOf(x)] = 1;
        markCopied(card, true);
      } };
    function feedCard(x) {
      var card = paperBox(x, boxCtx);
      if (noticeOf(x) === 'withdrawal') card.classList.add('is-withdrawn');   // a withdrawal: all in red
      return card;
    }
    /** A notice rather than a paper (a correction, a withdrawal ...): 'withdrawal', 'notice' or ''. */
    function noticeOf(x) {
      var r = x.ref || {};
      if (r._notice === undefined) r._notice = TESS.logic.noticeKind(r.title, r._oaType);
      return r._notice;
    }

    /** How many new papers came, and what brought them (a change you made, or the regular check). */
    function updates() { try { var l = JSON.parse(S.getMeta('feed_updates', '[]')); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    function newBanner(n) {
      var why = updates().filter(function (u) { return u.added > 0; }).slice(-4).reverse();
      return h('div.new-banner', { role: 'status' },
        h('span.new-banner-count', plural(n, 'new paper') + ' on top'),
        why.length ? h('span.new-banner-why', why.map(function (u) { return '+' + u.added + ' ' + u.reason; }).join(' \u00b7 ')) : null);
    }

    function removeItem(x) {
      if (x.feed) { S.setFeedState(x.ref._item.key, 2); (x.pairKeys || []).forEach(function (k) { S.setFeedState(k, 2); }); render(); D.toast('Removed from your Public library'); return; }
      var share = x.share;
      if (share && share.private) {
        TESS.people.dropReceived(share.id, guard(function (err) { if (err) { D.toast(err.message || 'Could not remove it'); return; } hide(share.key); render(); D.toast('Removed'); }));
        return;
      }
      hide(share.key);
      render();
      D.toast('Removed from your Public library');
    }

    /** A paper's chips on a filter page: 0 Concepts, 1 Keywords, 2 Journals, 3 Authors (and those who share with you). */
    var AUTHOR_ROLES = ['published', 'shared', 'sent'];
    function chipsOn(x, page) {
      if (page === 0) return conceptKeys(x);
      if (page === 1) return tagsOf(x).map(function (t) { return 't:' + U.fold(t); });
      if (page === 2) return journalKeys(x);
      return (x.sources || []).filter(function (src) { return AUTHOR_ROLES.indexOf(src.role) >= 0; })
        .map(function (src) { return src.key; });
    }
    // a paper's journals: where it appeared, and the journal you read that brought it (one key for a journal either way)
    function journalKey(name) { var j = M.cleanJournal(name || ''); return j ? 'j:' + U.fold(j) : ''; }
    function journalKeys(x) {
      var out = [], own = journalKey(x.ref && x.ref.journal), readBy = readNames().journals;
      if (own) out.push(own);
      (x.sources || []).forEach(function (src) { if (src.role === 'journal' && readBy[src.key]) { var k = journalKey(readBy[src.key]); if (k && out.indexOf(k) < 0) out.push(k); } });
      return out;
    }
    // ---- the network in the Public library: its authors with papers here (in the time chosen) in red; one tapped, only
    // their papers below (tapped again, all of them)
    function authorKeys(x) {
      if (!x._ak) x._ak = ((x.ref && x.ref.authors) || []).map(function (a) { return TESS.reading.personKey(TESS.reading.libraryName(a)); });
      return x._ak;
    }
    function nodeKey(d) { return TESS.reading.personKey(TESS.reading.libraryName(d.name)); }
    function byAuthor(x, key) { return authorKeys(x).indexOf(key) >= 0; }
    function netGraph(net, items) {
      var since = within ? Date.now() - within * 86400000 : 0;
      var have = {};
      items.forEach(function (x) { if (!since || endOf(x.at) >= since) authorKeys(x).forEach(function (k) { have[k] = (have[k] || 0) + 1; }); });
      var b = net.box || { x0: 0, y0: 0, x1: 300, y1: 300 }, pad = 14;
      // at least a phone's width of graph units, as in the reading network: a small network keeps small labels
      var w = Math.max(b.x1 - b.x0 + 2 * pad, 340), hgt = Math.max(b.y1 - b.y0 + 2 * pad, 160);
      var x0 = (b.x0 + b.x1) / 2 - w / 2, y0 = (b.y0 + b.y1) / 2 - hgt / 2;
      var svg = svgEl('svg', { 'class': 'feed-net-graph', viewBox: [x0, y0, w, hgt].join(' '), preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Your network' });
      var at = {};
      net.nodes.forEach(function (d) { at[d.key] = d; });
      net.links.forEach(function (l) {
        var a = at[l.a], c = at[l.b];
        if (a && c) svg.appendChild(svgEl('line', { x1: a.x, y1: a.y, x2: c.x, y2: c.y, 'class': 'rg-link rg-e' + Math.max(0, Math.min(4, Math.round((l.n - 1) / Math.max(1, net.most - 1) * 4))), 'stroke-width': 1.2 }));
      });
      net.nodes.forEach(function (d) {
        var k = nodeKey(d), n = have[k] || 0, on = netPick === k;
        var gr = svgEl('g', { 'class': 'rg-node feed-net-node rg-step' + (d.step || 0) + (n ? ' has-papers' : '') + (on ? ' is-on' : ''), transform: 'translate(' + d.x + ' ' + d.y + ')', tabindex: '0', role: 'button',
          'aria-label': displayName(d.name) + (n ? ', ' + plural(n, 'paper') + ' here' : '') });
        if (d.read) gr.appendChild(svgEl('circle', { 'class': 'rg-ring', cx: 0, cy: 0, r: d.r + 1.4 }));
        gr.appendChild(svgEl('circle', { 'class': 'rg-dot', cx: 0, cy: 0, r: d.r }));
        var t = svgEl('text', { x: 0, y: d.r + 10, 'text-anchor': 'middle' });
        t.textContent = d.label || displayName(d.name);
        gr.appendChild(t);
        function pick() { netPick = on ? null : k; draw(lastItems, lastWaiting); body.scrollTop = 0; }
        gr.addEventListener('click', guard(pick));
        gr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); guard(pick)(); } });
        svg.appendChild(gr);
      });
      var picked0 = net.nodes.filter(function (d) { return nodeKey(d) === netPick; })[0];
      return h('div.feed-net', svg,
        h('p.feed-net-note', picked0 ? displayName(picked0.name) + '\u2019s papers below. Tap again for all.' : 'Authors in red have papers here. Tap one for their papers.'));
    }
    var activeAt = -1;     // the page whose chips filter (-1: none); all the chips switched on are on it
    /** A paper stays if it has one of the chips switched on (or none is). */
    function passes(x) {
      if (!picked.length) return true;
      var has = chipsOn(x, activeAt);
      return picked.some(function (k) { return has.indexOf(k) >= 0; });
    }
    // one page filters at a time: the chips of every other page show off. headMemo: the chips switched off by a page's
    // square, to bring back ({ keys, at })
    var headMemo = null;
    function isOn(k, i) { return activeAt === i && picked.indexOf(k) >= 0; }

    var feedPagesNow = null;   // the strip of topic pages drawn last
    /** bodyOnly: the papers alone, the chips above kept (the topic page changed, nothing else). */
    function draw(items, waiting, keepScroll, bodyOnly) {
      lastItems = items; lastWaiting = waiting;
      var scroll = body.scrollTop;
      if (!keepScroll) shown = Math.max(PAGE, shown);
      D.clear(body);
      flat = null;
      if (!bodyOnly || !feedPagesNow || !feedPagesNow.isConnected) drawLabels(items);
      if (!items.length) {
        if (!waiting && !refreshing) {
          body.appendChild(h('div.empty.bookcase-empty',
            h('h2.empty-title', 'Nothing here yet'),
            h('p.empty-text', 'Read authors and journals in Search logic (privately) and their new papers arrive here. Follow people on the Tesseract network and the papers they share arrive too.'),
            roots.network ? h('button.btn.btn-primary.empty-import', { type: 'button', onclick: guard(function () { showRoot('network'); }) }, 'Find authors to read') : null));
        }
        return;
      }
      var list = items.slice();
      if (feedQuery) list = filtered(list);
      // a paper stays if it has one of the chips switched on (the network shown: the author tapped in it, if any)
      if (netOn) { if (netPick) list = list.filter(function (x) { return byAuthor(x, netPick); }); }
      else if (picked.length) list = list.filter(passes);
      if (within) {
        var since = Date.now() - within * 86400000;
        list = list.filter(function (x) { return endOf(x.at) >= since; });
      }
      // new papers of this update first (whatever their date), then the rest by date; low priority at the bottom
      list.sort(function (a, b) { return (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || whenOf(b.at) - whenOf(a.at); });
      if (!list.length) {
        body.appendChild(h('p.case-status.search-note', feedQuery ? 'Nothing here matches \u201c' + feedQuery + '\u201d' + (waiting ? ' yet' : '') + '.' : 'No papers for these choices and times.'));
        return;
      }
      // notices (corrections, withdrawals, expressions of concern ...): after everything else, in a box of their own
      var notices = list.filter(function (x) { return noticeOf(x); });
      if (notices.length) list = list.filter(function (x) { return !noticeOf(x); });
      // low priority: swiped left (before this visit), or removed from your Personal library
      function lowDown(x) { var k = keyOf(x); return lowNow[k] ? false : !!low[k] || isLow(x); }
      var lowPart = list.filter(lowDown);
      list = list.filter(function (x) { return !lowDown(x); });
      // copied to the Personal library: it stays where it is during this visit (or until a refresh), then goes to the
      // green group at the bottom, above the out-of-scope ones
      var done = list.filter(function (x) { return x.copied && !copiedNow[keyOf(x)]; });
      if (done.length) list = list.filter(function (x) { return !(x.copied && !copiedNow[keyOf(x)]); });
      var fresh = list.filter(function (x) { return x.fresh; }).length;
      if (fresh && !feedQuery) body.appendChild(newBanner(fresh));
      if (boxView && !feedQuery) {
        // folded filters, boxes on: the papers in coloured boxes by the filter page shown, as in the Personal library
        lastShownAll = true;
        drawBoxes(list);
      } else {
        // one by one, newest first: a paper once, however many brought it (in the boxes it may stand under each chip)
        list = sameOnce(list);
        flat = { list: list, fresh: fresh, done: done, lowPart: lowPart, notices: notices };
        lastShownAll = list.length <= shown;
        addCards(0, shown);
      }
      if (lastShownAll) drawTail(done, lowPart, notices);
      body.scrollTop = scroll;
    }
    // the papers drawn one by one by the last draw, in order, and what comes after the last of them: kept, so that
    // scrolling on adds the next papers below without drawing the ones above again (null: boxes, or nothing drawn)
    var flat = null;
    function addCards(from, to) {
      flat.list.slice(from, to).forEach(function (x, k) {
        if (flat.fresh && from + k === flat.fresh && !feedQuery) body.appendChild(h('div.fresh-end', { 'aria-hidden': 'true' }));
        body.appendChild(feedCard(x));
      });
    }
    /** Under the last paper: older ones being fetched (or Load more, or caught up), then the papers moved to the Personal library and those out of scope. */
    function drawTail(done, lowPart, notices) {
      if (loadingMore) body.appendChild(h('div.online-status.case-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Finding older papers\u2026')));
      else if (noMore && !feedQuery) body.appendChild(h('p.case-status.search-note.caught-up', icon('check', 14), 'You\u2019re all caught up'));
      else if (!feedQuery && bridge.feedMore && !demo) body.appendChild(h('button.btn.btn-quiet.btn-block.feed-load-more', { type: 'button', onclick: guard(loadOlder) }, 'Load more'));
      if (done.length) {
        // copied to the Personal library before this visit: after a green line, a green box, folded to author et al. rows
        body.appendChild(h('div.moved-part', feedBox('Moved to Personal library', '\u0000moved', done.slice(0, 300), false, '#3fae6a')));
      }
      if (notices && notices.length) {
        // corrections, withdrawals and other notices, not papers: last, in a purple box folded to author et al. rows
        body.appendChild(h('div.notice-part', feedBox('Corrections and notices', '\u0000notices', sameOnce(notices).slice(0, 300), false, '#9b7cf0')));
      }
      if (lowPart.length) {
        // out of scope: after the orange line, a grey box, folded to first author et al. (year) rows, opened to the papers
        body.appendChild(h('div.low-part', feedBox('Out of scope', '\u0000low', lowPart.slice(0, 300), true)));
      }
    }
    /**
     * Scrolled near the end: the next papers are added under the ones already drawn. Those stay as they are (an open
     * paper stays open, its panel and a note being typed stay), and each paper is drawn once.
     */
    function showMore() {
      if (!flat) { shown += PAGE; draw(lastItems, lastWaiting, true); return; }
      var from = shown;
      shown += PAGE;
      addCards(from, shown);
      lastShownAll = flat.list.length <= shown;
      if (lastShownAll) drawTail(flat.done, flat.lowPart, flat.notices);
    }


    function manageFollow(f) {
      var who = f.kind === 'author' ? displayName(f.label) : f.kind === 'journal' ? f.label : '\u201c' + f.label + '\u201d';
      var oaId = f.kind === 'author' ? f.oa.replace(/^filter=author\.id:/, '').replace(/;.*$/, '') : '';
      D.actionSheet(who, [
        oaId ? { icon: 'person', label: 'Open their page', hint: 'Their papers and profile', action: guard(function () { openPerson({ id: oaId, name: f.label, topics: [] }); }) } : null,
        { icon: 'tag', label: 'Change keywords', hint: f.keywords.length ? f.keywords.map(function (g) { return g.split(',').map(function (w) { return w.trim(); }).join(' and '); }).join('; or ') : f.kind === 'journal' || f.kind === 'author' ? noneHint(f) : 'None: all new papers come through', action: guard(function () {
          function saved(kw) {
            S.setFollowKeywords(f.id, kw);
            refreshing = true; render();
            feedNow('after you changed keywords');
            refreshReading();
          }
          if (f.kind === 'journal' || f.kind === 'author') groupSheet({ title: 'Keywords for ' + who, groups: f.keywords, onSave: saved, emptyText: noneHint(f) });
          else keywordSheet('Keywords for ' + who, f.keywords, tagSuggestions(), 'Save', saved);
        }) },
        { icon: 'close', label: 'Stop reading', danger: true, action: guard(function () {
            D.dialog({ title: 'Stop reading?', body: who + ' will no longer bring new papers.',
              confirm: 'Stop reading', onConfirm: guard(function () {
                S.removeFollow(f.id);
                if (!S.follows().length) scheduleFeed(false);
                render(); syncTabs();
                refreshReading();
              }) });
        }) }
      ]);
    }

    view.manageFollow = manageFollow;
    view.followJournal = followJournal;
    view.journalList = journalList;
    view.followSource = followSource;
    view.render = render;
    // a visit shows what is stored; the sources are asked again only after six hours (or a change to what you read),
    // which the check itself decides follow by follow; the refresh button asks all of them now
    // drawn again only when something changed: the library, the stored papers, or what this visit marked (a return to
    // the tab with nothing new keeps the page as it was, instead of a full redraw)
    var shownSig = null, markedThisVisit = false;
    function feedSig() { return (S.generation ? S.generation() : '') + '|' + S.feedSig() + '|' + (TESS.people && TESS.people.canShare() ? Math.floor(Date.now() / 120000) : 0); }
    view.onShow = guard(function () {
      var sig = feedSig();
      if (sig !== shownSig || markedThisVisit) { shownSig = sig; markedThisVisit = false; render(); }
      if (S.follows().length) checkFeed(false);
    });
    view.foldFilters = function () { if (filterOpen) { filterOpen = false; drawLabels(lastItems); } };
    view.onHide = function () {
      removeDoomed();   // saved papers swiped left leave your Personal library now
      S.setFeedState(null, 1, 0);
      S.setMeta('feed_updates', '[]');
      if (Object.keys(lowNow).length || Object.keys(copiedNow).length) markedThisVisit = true;
      lowNow = {}; lowOpen = false; copiedNow = {};   // what was marked low, or copied, goes down at the next visit
      syncTabs();
    };
    view.refresh = function (done) { refreshing = !done ? refreshing : false; render(); };
    // S is another library now (the tour's examples, or yours again): nothing chosen, nothing marked, drawn from it
    view.reload = function () {
      picked = []; activeAt = -1; headMemo = null; feedPage = -1; within = 0; feedSpan.paint(SPAN_ALL);
      filterOpen = false; boxView = S.getMeta('public_boxes', '') === '1';
      low = lowMap(); lowNow = {}; lowOpen = false; copiedNow = {}; openBoxes = {};
      shown = PAGE; noMore = false; loadingMore = false; refreshing = false;
      feedQuery = ''; top.set('');
      following = []; following.loaded = !!demo;
      render(); body.scrollTop = 0;
    };
    view.render = render;
    view.doneRefreshing = function (ev) {
      var was = refreshing;
      if (ev && ev.added > 0) {
        var log = updates();
        log.push({ added: ev.added, reason: S.getMeta('feed_reason', '') || 'from the regular check', at: Date.now() });
        S.setMeta('feed_updates', JSON.stringify(log.slice(-12)));
      }
      S.setMeta('feed_reason', '');
      refreshing = false; noMore = false;
      // a quiet check that found nothing new changes nothing on screen
      if (was || !ev || ev.added || ev.error) render();
    };
    view.doneMore = function (ev) {
      loadingMore = false;
      if (!ev.added && !ev.quota) noMore = true;
      shown += PAGE;
      render();
    };
    return view;
  }


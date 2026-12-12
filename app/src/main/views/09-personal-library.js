  // =====================================================================
  // Personal library: all labels on top (tap to switch on or off), the papers below, narrowed to the labels switched on
  // =====================================================================

  // publication-date windows of the slider: days, tick, and how it reads in a sentence (0: any time)
  /** The time slider of both libraries: all on the left, ever more recent to the right, its ticks under it. onSet(i) */
  /**
   * The topic pages (Concepts, Keywords, Journals, Authors) as high as the page shown, so a page with few chips leaves
   * no empty band above the papers. While they are swiped, the height goes between those of the two pages in view, so
   * the papers under them follow the finger. A page whose chips change (drawn again) is measured again.
   */
  /**
   * Boxes drawn a few at a time into host (the first ones at once, the rest between frames), so a swipe right after
   * stays smooth. A later call for the same key, or cancelPaced(key), stops one still drawing.
   */
  var pacedSeq = {};
  function paced(key, host, makers) {
    var seq = pacedSeq[key] = (pacedSeq[key] || 0) + 1, i = 0;
    function some(n) {
      var stop = Math.min(makers.length, i + n);
      for (; i < stop; i++) { var node = makers[i](); if (node) host.appendChild(node); }
    }
    some(3);
    (function next() {
      if (i >= makers.length) return;
      (root.requestAnimationFrame || root.setTimeout)(function () {
        if (pacedSeq[key] !== seq || !host.isConnected) return;
        some(2); next();
      });
    })();
  }
  function cancelPaced(key) { pacedSeq[key] = (pacedSeq[key] || 0) + 1; }

  /**
   * The strip of topic pages, one shown at a time: chosen with the topic slider or its names (not swiped). As high as
   * the page shown. pages.slideTo(i): that page at once, its chips coming in from a little above (a short fade);
   * pages.onSettle(cb): cb once the page has changed (the papers below follow then).
   */
  function fitPages(pages) {
    var settled = [];
    function shown() {
      var kids = pages.children, x0 = kids[0].offsetLeft, at = pages.scrollLeft, i = 0;
      while (i < kids.length - 1 && kids[i + 1].offsetLeft - x0 <= at + 1) i++;
      return i;
    }
    function fit() {
      var kids = pages.children;
      if (!kids.length || !pages.clientWidth) return;   // not laid out (the tab hidden): measured when it is
      // as high as an open chip window always is, whichever topic and however few chips (app.css): the split stays put
      if (pages.style.height) pages.style.height = '';
    }
    pages.onSettle = function (cb) { settled.push(cb); };
    pages.slideTo = function (i) {
      var kids = pages.children;
      if (!kids.length) return;
      i = Math.max(0, Math.min(kids.length - 1, i));
      var to = kids[i].offsetLeft - kids[0].offsetLeft;
      if (Math.abs(pages.scrollLeft - to) < 1) return;
      pages.scrollLeft = to;
      // the new chips come in: from a little above, fading in (once, each time the page changes)
      var page = kids[i];
      page.classList.remove('is-entering');
      void page.offsetWidth;   // so the animation starts again
      page.classList.add('is-entering');
      root.setTimeout(function () { page.classList.remove('is-entering'); }, 260);
    };
    // the page changed (the scroll event names it to the library first): the height, then the papers below
    var lastShown = 0, due = false;
    pages.addEventListener('scroll', function () {
      fit();
      if (!pages.children.length || shown() === lastShown || due) return;
      due = true;
      (root.requestAnimationFrame || root.setTimeout)(function () {
        due = false;
        lastShown = shown();
        settled.forEach(function (cb) { cb(); });
      });
    }, { passive: true });
    if (root.ResizeObserver) {
      var watch = new root.ResizeObserver(function () { if (!pages.isConnected) { watch.disconnect(); return; } fit(); });   // drawn anew: let go of the old pages
      // the pages only (their chips, or the phone turned): the strip itself changes height here, which is not watched
      Array.prototype.forEach.call(pages.children, function (k) { watch.observe(k); });
    }
    root.setTimeout(fit, 0);
    return fit;
  }

  /**
   * Where the chips meet the papers: a faint line with an arrow in its middle that opens the chips (pointing down) or
   * folds them away (pointing up). Lit when filters are on while folded.
   */
  /**
   * At the right of a filter page's name: paint('on') a cross (its chips are on; a tap switches them off), paint('off')
   * a round arrow (a tap brings them back), paint('') hidden.
   */
  function filterBox(onTap) {
    var b = h('button.filter-box', { type: 'button', role: 'checkbox', onclick: onTap });
    // the cross shows from the start (dim while none of the page's chips is on); the restore arrow once they were switched off
    b.paint = function (state, title) {
      b.hidden = false;
      D.clear(b);
      b.appendChild(icon(state === 'off' ? 'restore' : 'close', 16));
      b.classList.toggle('is-on', state === 'on');
      b.classList.toggle('is-idle', !state);
      b.setAttribute('aria-checked', state === 'on' ? 'true' : 'false');
      b.setAttribute('aria-label', title + (state === 'on' ? ': switch its chips off' : state === 'off' ? ': switch the same chips on again' : ': no chips on'));
    };
    return b;
  }
  /**
   * The line between the filters and the papers. With topics (names, onPick(i)): a slider like the time slider, its
   * stops the topics (Concepts, Keywords, Journals, Authors); sliding or tapping it picks the topic, and the wide arrow
   * under it folds the filters away or opens them. label(name) moves the knob to that topic.
   */
  function foldHandle(onTap, names, onPick) {
    var label = h('span.fold-label');
    // the grip: a tap or a drag down opens the chips; only a drag up folds them away (a tap on the open grip only
    // nudges it: no accidental jumps). From the keyboard, Enter or Space still toggles it.
    var grip = h('span.fold-grip', { 'aria-hidden': 'true' }, h('span.fold-grip-bar'), h('span.fold-grip-bar'));
    var btn = h('button.fold-btn', { type: 'button' }, names ? null : label, grip, icon('down', 14));
    var drag = null, isOpen = false;
    btn.addEventListener('click', guard(function (e) {
      if (e.detail === 0) { onTap(); return; }   // the keyboard
      if (drag && drag.done) return;
      if (!isOpen) { onTap(); return; }   // folded, a tap opens the chips; open, only a drag folds them
      btn.classList.remove('is-nudge'); void btn.offsetWidth; btn.classList.add('is-nudge');
      // tapped twice: a short line above the grip says how it works
      var now = Date.now();
      if (lastNudge && now - lastNudge < 4000) showHint();
      lastNudge = now;
    }));
    var lastNudge = 0, hintTimer = null;
    function showHint() {
      var old = node.querySelector('.fold-hint');
      if (old) old.parentNode.removeChild(old);
      var hint = h('span.fold-hint', { role: 'status' }, 'Drag up to fold the filters away');
      node.insertBefore(hint, btn);
      if (hintTimer) root.clearTimeout(hintTimer);
      hintTimer = root.setTimeout(function () { if (hint.parentNode) hint.parentNode.removeChild(hint); lastNudge = 0; }, 3000);
    }
    btn.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      drag = { y: e.clientY, id: e.pointerId, done: false };
      try { btn.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
    });
    btn.addEventListener('pointermove', function (e) {
      if (!drag || drag.done || e.pointerId !== drag.id) return;
      var dy = e.clientY - drag.y;
      // follows the finger a little, the way it may go
      var pull = isOpen ? Math.max(-22, Math.min(0, dy)) : Math.min(22, Math.max(0, dy));
      grip.style.transform = pull ? 'translateY(' + pull + 'px)' : '';
      btn.classList.toggle('is-pulling', !!pull);
      if ((isOpen && dy < -24) || (!isOpen && dy > 24)) { drag.done = true; grip.style.transform = ''; btn.classList.remove('is-pulling'); guard(onTap)(); }
    });
    function end() { grip.style.transform = ''; btn.classList.remove('is-pulling'); if (drag && !drag.done) drag = null; else root.setTimeout(function () { drag = null; }, 0); }
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    // with topics: the slider, and under it one wide grip (the whole width) that folds the topics away or opens them
    var btns = [btn];
    var slider = names ? stepSlider(names.map(function (n) { return [n, n]; }), 0, function (i) { slider.paint(i); onPick(i); }, 'Topic') : null;
    var node = names ? h('div.fold-handle.has-topics', slider.node, btn) : h('div.fold-handle', h('span.fold-line'), btn, h('span.fold-line'));
    return { node: node, label: function (t) {
      if (slider) { var i = names.indexOf(t); if (i >= 0) slider.paint(i); return; }
      label.textContent = t || ''; label.hidden = !t;
    }, below: function (el) { node.insertBefore(el, btn); },   // the time slider, under the topic slider
    paint: function (open, active) {
      isOpen = !!open;
      node.classList.toggle('is-open', open);
      node.classList.toggle('has-filter', !!active && !open);
      btns.forEach(function (b) {
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
        b.setAttribute('aria-label', open ? 'Drag up to fold the filters away' : 'Show the filters');
      });
    } };
  }

  function spanSlider(at, onSet) {
    return timeMark(stepSlider(SPANS.map(function (x) { return [x[1], x[0] ? 'Published in the ' + x[2] : 'Published any time', x[2]]; }), at, onSet, 'Published within'));
  }
  function timeMark(sl) { sl.node.classList.add('time-span'); return sl; }
  /**
   * A slider of steps: items [[word, its label, its value text]]. The ticks sit on a faint line (broken where their
   * words are); the knob, a pill, slides over them and takes in the word it is on. onSet(i) when slid or tapped.
   */
  function stepSlider(items, at, onSet, ariaLabel) {
    var last = Math.max(1, items.length - 1);
    var input = h('input.lib-span-input', { type: 'range', min: '0', max: String(items.length - 1), step: '1', 'aria-label': ariaLabel });
    input.value = String(at);
    var PAD = 10;   // the knob's padding either side of its word (px)
    function place(i) {
      var f = i / last;
      return 'left:calc(' + (f * 100) + '% + ' + (f * 2 * PAD - PAD) + 'px);transform:translateX(-' + (f * 100) + '%)';
    }
    var knobWord = h('span.lib-span-knob-word');
    var knob = h('span.lib-span-knob', { 'aria-hidden': 'true' }, knobWord);
    var node = h('div.lib-span', h('div.lib-span-line', { 'aria-hidden': 'true' }), h('div.lib-span-ticks', items.map(function (x, i) {
      var f = i / last * 100;
      return h('button.lib-span-tick', { type: 'button', style: 'left:' + f + '%;transform:translateX(-' + f + '%)',
        'aria-label': x[1] || x[0], onclick: function () { input.value = String(i); onSet(i); } }, x[0]);
    }), knob), input);
    input.addEventListener('input', function () { onSet(Number(input.value)); });
    function paint(i) {
      input.value = String(i);
      input.setAttribute('aria-valuetext', items[i][2] || items[i][0]);
      knobWord.textContent = items[i][0];
      knob.setAttribute('style', place(i));
      Array.prototype.forEach.call(node.querySelectorAll('.lib-span-tick'), function (b, j) { b.classList.toggle('is-on', j === i); });
    }
    paint(at);
    return { node: node, paint: paint };
  }

  // left to right: the last week, then ever further back, then all (on the right)
  var SPANS = [[7, '1 week', 'last week'], [31, '1 mo', 'last month'], [92, '3 mo', 'last 3 months'], [183, '6 mo', 'last 6 months'],
    [366, '1 y', 'last year'], [731, '2 y', 'last 2 years'], [0, 'All', 'any time']];
  var SPAN_ALL = SPANS.length - 1;
  /** The place on the slider of a span in days (0: all). */
  function spanAt(days) { for (var i = 0; i < SPANS.length; i++) if (SPANS[i][0] === days) return i; return SPAN_ALL; }

  function buildFolders() {
    var BOX = 8;            // papers shown in a shelf box before "Show all"
    var PAGE = 60;          // papers per page in a flat list (search results)
    // the chips switched on (folded keys), all on one page, the one that filters: a paper stays if it has one of them.
    // Every chip starts off and nothing is filtered
    var path = [];
    var hist = [[]], hi = 0;  // the choices made, for the phone's back button
    // the timeline starts at all, every visit: every paper shows
    var span = SPAN_ALL;
    // as in the Public library: the arrow between the chips and the papers opens and folds the filters; X takes them off
    var filterOpen = S.getMeta('library_filter_open', '1') !== '0';
    var fold = foldHandle(function () {
      filterOpen = !filterOpen; S.setMeta('library_filter_open', filterOpen ? '1' : '0'); paintFilter();
    }, ['Concepts', 'Keywords', 'Journals', 'Authors'], guard(function (i) {
      // the topic slider: that page's chips slide in (the swipe's own way), and the shelves follow
      if (i === libPage) return;
      var to = kwPages.children[i].offsetLeft - kwPages.children[0].offsetLeft;
      if (kwPages.clientWidth) { kwPages.slideTo(i); return; }   // the scroll does the rest
      libPage = i; paintPager(); kwPages.scrollLeft = to; render(true);   // the filters folded away: the papers alone
    }));
    // whose library this is (yours, or someone's shared with you) is chosen in the three-stripe menu: My library.
    // Someone else's: the search box names them
    var mineHere = !(visit && S === visit.store);
    var shown = 0, flatIds = [];
    var folderQuery = '';
    // as in the Public library, beside the search: the papers in boxes (the start), or one by one, newest first
    var boxView = S.getMeta('private_flat', '') !== '1';
    var boxBtn = D.iconButton('groups', 'Show the papers one by one', guard(function () {
      boxView = !boxView; S.setMeta('private_flat', boxView ? '' : '1'); paintBoxBtn(); render(); body.scrollTop = 0;
    }), 'feed-boxes');
    function paintBoxBtn() {
      viewIcon(boxBtn, boxView);
      boxBtn.setAttribute('aria-pressed', boxView ? 'true' : 'false');
      boxBtn.setAttribute('aria-label', boxView ? 'Show the papers one by one' : 'Show the papers in boxes');
    }
    paintBoxBtn();
    var top = ribbon(mineHere ? 'Search library' : 'Search ' + firstName(visit.name) + '\u2019s library', function (q) { folderQuery = q; render(); body.scrollTop = 0; }, function () {
      openMainMenu();
    }, 'Menu', [boxBtn]);
    // four pages side by side, swiped between: Concepts, Keywords, Journals, then the
    // authors you read or follow. Each page's name switches all its chips off or on. The time strip sits under them.
    var cloudC = h('div.label-cloud', { role: 'group', 'aria-label': 'Concepts' });
    var cloudK = h('div.label-cloud', { role: 'group', 'aria-label': 'Keywords' });
    var cloudJ = h('div.label-cloud', { role: 'group', 'aria-label': 'Journals' });
    var cloudA = h('div.label-cloud', { role: 'group', 'aria-label': 'Authors you read or follow' });
    var PAGES = [['c:', 'Concepts', [cloudC]], ['', 'Keywords', [cloudK]], ['j:', 'Journals', [cloudJ]], ['a:', 'Authors', [cloudA]]];
    function onPage(k, prefix) { return prefix ? k.indexOf(prefix) === 0 : !/^[cja]:/.test(k); }
    // a keyword's key: its folded name, set apart when it happens to start like a Concept, journal or author key (A:B testing)
    function kwKey(t) { var k = U.fold(t); return /^[cja]:/.test(k) ? '\u0001' + k : k; }
    // each page: its name, and at its right a small square: a cross while chips of the page are on (tapped: they go
    // off, the square empty); tapped again, the same chips come back, unless a chip was tapped in between
    var heads = PAGES.map(function (pg) {
      var box = filterBox(guard(function () {
        if (path.length) { headMemo = path.slice(); go([]); }
        else if (headMemo) { var back = headMemo; headMemo = null; go(back); }
      }));
      var head = h('div.filter-head.is-toggle.kw-head', box);
      head.box = box;
      return head;
    });
    var kwPages = h('div.kw-pages', PAGES.map(function (pg, i) {
      return holdHead(h('div.kw-page' + (i ? '.kw-page' + (i + 1) : '.kw-page1'), h('div.filter-sec.is-open', heads[i], h('div.filter-body', pg[2]))));
    }));
    fitPages(kwPages);
    var libPage = 0, pageTimer = null;   // the page shown, which also decides the shelves: Concepts to begin with
    var pager = h('div.lib-pager', { 'aria-hidden': 'true' }, PAGES.map(function () { return h('span'); }));
    function paintPager() {
      Array.prototype.forEach.call(pager.children, function (d, i) { d.classList.toggle('is-on', i === libPage); });
      fold.label(PAGES[libPage][1]);
    }
    kwPages.addEventListener('scroll', function () {
      var w = kwPages.clientWidth || 1, i = Math.round(kwPages.scrollLeft / w);
      if (i !== libPage && i >= 0 && i < PAGES.length) { libPage = i; paintPager(); }
    }, { passive: true });
    // once the strip has stopped: the shelves follow the page (the chips above stay as they are, so nothing flashes)
    var shelvesFor = 0;
    kwPages.onSettle(guard(function () { if (libPage !== shelvesFor) render(true); }));
    var pagedOnce = false;
    // how recent on top, then the page dots and the chips
    var slider = spanSlider(span, function (i) { setSpan(i); });
    var labelsBox = h('div.labels-top.filter-panel.lib-top',
      h('div.labels-inner', pager, h('div.feed-filters', h('div.filter-secs', kwPages))));
    fold.below(slider.node);
    var body = h('div.view-body.paper-list', { role: 'list' });
    // + adds papers here, where they land (hidden while choosing papers and in someone else's library)
    var addFab = h('button.fab.lib-fab', { type: 'button', 'aria-label': 'Add papers', onclick: guard(function () {
      if (demo) { D.toast('Adding papers is off during the tour'); return; }   // shown in the tour, not used there
      openAddSheet();
    }) }, icon('plus', 28));
    var el = h('section.view.view-folders', top.node, labelsBox, fold.node, body, addFab);
    // held papers are chosen to be deleted together (not dragged onto a label); leaving, papers swiped left are removed
    var view = { el: el, body: body, canMove: false, onHide: guard(removeDoomed) };
    // a note being written: the chips fold away (for now; the setting stays)
    view.foldFilters = function () { if (filterOpen) { filterOpen = false; paintFilter(); } };
    // for the tour: what is chosen now, and the screen arranged for a step. reload: S is another library (the tour's
    // examples, or yours again), so everything starts as that library's settings say; clear: nothing chosen or searched
    view.peek = function () { return { path: path.join('|'), page: libPage, span: span, open: filterOpen, boxes: boxView, q: folderQuery }; };
    view.arrange = function (o) {
      o = o || {};
      if (o.reload) {
        filterOpen = S.getMeta('library_filter_open', '1') !== '0';
        boxView = S.getMeta('private_flat', '') !== '1';
        openShelves = {}; ixMemo = null; ixKey = ''; pagedOnce = false;
        o.clear = true; o.page = 0;
      }
      if (o.clear) { path = []; hist = [[]]; hi = 0; headMemo = null; span = SPAN_ALL; slider.paint(span); folderQuery = ''; top.set(''); }
      if (typeof o.open === 'boolean') filterOpen = o.open;
      if (typeof o.boxes === 'boolean') boxView = o.boxes;
      paintBoxBtn();
      render(); body.scrollTop = 0;
      if (typeof o.page === 'number' && kwPages.children[o.page]) { libPage = o.page; kwPages.scrollLeft = kwPages.children[o.page].offsetLeft; paintPager(); render(); }
    };
    // swiping the shelves sideways goes to the next (or previous) topic page, and the shelves follow
    function paintFilter() {
      var on = path.length > 0 || SPANS[span][0] > 0;
      fold.paint(filterOpen, on);
      labelsBox.classList.toggle('is-open', filterOpen);
      el.classList.toggle('has-filter-open', filterOpen);
      labelsBox.setAttribute('aria-hidden', filterOpen ? 'false' : 'true');
      if ('inert' in labelsBox) labelsBox.inert = !filterOpen;
    }
    var observer = null;

    function setSpan(i) {
      slider.paint(i);
      if (i === span) return;
      span = i;
      render(); body.scrollTop = 0;
    }
    function since() {
      var days = SPANS[span][0];
      if (!days) return '';
      var d = new Date(Date.now() - days * 86400000);
      return d.toISOString().slice(0, 10);
    }

    /** Choose these keywords: kept in the history, so the back button steps through it. */
    function go(next) {
      hist = hist.slice(0, hi + 1);
      hist.push(next.slice());
      hi = hist.length - 1;
      path = next.slice();
      render(); body.scrollTop = 0;
    }
    function step(d) {
      if (hi + d < 0 || hi + d >= hist.length) return;
      hi += d; path = hist[hi].slice();
      render(); body.scrollTop = 0;
    }
    function pageOf(k) { for (var i = 0; i < PAGES.length; i++) if (onPage(k, PAGES[i][0])) return i; return -1; }
    /** The page whose chips filter (-1: none). */
    function activePage() { return path.length ? pageOf(path[0]) : -1; }
    /** A paper stays if it has one of the chips switched on (or none is). */
    function keeps(p) { return !path.length || path.some(function (k) { return p.keys[k]; }); }
    // one page filters at a time: the chips of every other page show off. headMemo: the chips switched off by a page's
    // square, to bring back
    var headMemo = null;
    function isOn(k, i) { return activePage() === i && path.indexOf(k) >= 0; }
    /** A chip tapped: on or off; on a page other than the one that filters, that filter goes and this chip alone is on. */
    function toggleKey(key) {
      headMemo = null;
      if (activePage() !== pageOf(key)) { go([key]); return; }
      go(path.indexOf(key) >= 0 ? path.filter(function (k) { return k !== key; }) : path.concat([key]));
    }
    /** Only the papers with this keyword (a keyword tapped on a paper's page). */
    view.showTag = function (t) {
      headMemo = null;
      go([kwKey(t)]);
    };

    /** What holding a keyword offers: put it in a Concept, or take it out of one. */
    function chipMenu(name, key) {
      var cs = S.concepts();
      var items = cs.map(function (c, i) {
        var has = c.words.some(function (w) { return kwKey(w) === key; });
        return { icon: 'shelf', label: (has ? 'In Concept ' : 'Add to Concept ') + c.name, hint: has ? 'Tap to take it out' : c.words.slice(0, 4).join(', '),
          action: guard(function () {
            var list = S.concepts();
            var w = list[i].words.filter(function (x) { return kwKey(x) !== key; });
            if (!has) w.push(name);
            if (!w.length) { D.toast('A Concept needs at least one keyword'); return; }
            list[i] = { name: list[i].name, words: w };
            S.setConcepts(list);
            D.toast(has ? name + ' taken out of ' + c.name : name + ' added to ' + c.name);
          }) };
      });
      if (!cs.length) items.push({ icon: 'plus', label: 'New Concept', hint: 'No Concepts yet', action: guard(function () { editConcept(null, null, name); }) });
      D.actionSheet(name, items);
    }

    // holding a keyword opens its menu (Concepts); a tap chooses it. No dragging.
    var CHIP_HOLD_MS = 450;
    function chip(name, key, isOn, kind) {
      var c = h('button.label-chip', { type: 'button', 'class': (isOn ? 'is-on' : '') + (kind === 'concept' ? ' is-concept' : ''), 'aria-pressed': isOn ? 'true' : 'false',
        'data-key': key, style: '--c:' + labelColour(name) }, name);
      cloudOf[key] = 1;
      if (kind) { c.addEventListener('click', guard(function () { toggleKey(key); })); return c; }
      var timer = null, from = null, held = false;
      function stop() { if (timer) { root.clearTimeout(timer); timer = null; } }
      c.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        held = false; from = [e.clientX, e.clientY];
        stop();
        timer = root.setTimeout(guard(function () {
          timer = null; held = true;
          if (root.navigator && root.navigator.vibrate) { try { root.navigator.vibrate(18); } catch (er) { /* none */ } }
          chipMenu(name, key);
        }), CHIP_HOLD_MS);
      });
      c.addEventListener('pointermove', function (e) { if (from && (Math.abs(e.clientX - from[0]) > 8 || Math.abs(e.clientY - from[1]) > 8)) stop(); });
      c.addEventListener('pointerup', stop);
      c.addEventListener('pointercancel', stop);
      c.addEventListener('pointerleave', stop);
      c.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      c.addEventListener('click', guard(function () {
        if (held) { held = false; return; }   // the click that ends a hold
        toggleKey(key);
      }));
      return c;
    }

    // what each paper carries: its keywords (folded), and as c:, j: and a: its Concepts (any of their keywords), its
    // journal, and the authors you read or follow who wrote it
    function readAuthors() {
      var seen = {}, out = [];
      S.follows().filter(function (f) { return f.kind === 'author'; }).map(function (f) { return f.label; }).concat(followedNames).forEach(function (n) {
        var k = 'a:' + U.fold(displayName(n));
        if (!seen[k]) { seen[k] = 1; out.push({ key: k, name: displayName(n), id: O.authorKey(n) }); }
      });
      return out;
    }
    // the index is the same until the library, the search, the time, the Concepts or whom you read change: kept, so a
    // tap on a chip or the view button does not work it out again for every paper
    var ixMemo = null, ixKey = '';
    function indexOf(list) {
      var cs = S.concepts();
      var who = readAuthors();
      var sig = list.length + '|' + JSON.stringify(cs) + '|' + who.map(function (a) { return a.key; }).join(',');
      if (ixMemo && ixMemo.list === list && ixKey === sig) return ixMemo.ix;
      var ix = buildIndex(list, cs, who);
      ixMemo = { list: list, ix: ix }; ixKey = sig;
      return ix;
    }
    function buildIndex(list, concepts, who) {
      var names = {};
      var cs = concepts.map(function (c) { return { key: 'c:' + U.fold(c.name), name: c.name, words: c.words.map(kwKey) }; });
      cs.forEach(function (c) { names[c.key] = c.name; });
      who.forEach(function (a) { names[a.key] = a.name; });
      // which of the people you read an author name is: worked out once per name (the same names recur across papers)
      var families = {};
      who.forEach(function (a) { families[a.id.family] = 1; });
      var whoOf = {};
      function readersIn(n) {
        if (whoOf[n] !== undefined) return whoOf[n];
        var flipped = n.indexOf(',') > 0 ? n.split(',')[1].trim() + ' ' + n.split(',')[0].trim() : n;
        var k1 = O.authorKey(n), k2 = flipped === n ? k1 : O.authorKey(flipped), hit = [];
        // no one you read has either family name (or the whole name, for a literal one): no need to compare each
        if (families[k1.family] || families[k2.family] || families[k1.full] || families[k2.full]) {
          who.forEach(function (a) { if (O.sameKey(a.id, k1) || O.sameKey(a.id, k2)) hit.push(a.key); });
        }
        return (whoOf[n] = hit);
      }
      var journalOf = {};
      var out = list.map(function (p) {
        var keys = {};
        p.tags.forEach(function (t) { var k = kwKey(t); keys[k] = 1; if (!names[k]) names[k] = t; });
        cs.forEach(function (c) { if (c.words.some(function (w) { return keys[w]; })) keys[c.key] = 1; });
        if (p.journal) {
          var j = journalOf[p.journal] || (journalOf[p.journal] = M.cleanJournal(p.journal));
          var jk = 'j:' + U.fold(j); keys[jk] = 1; if (!names[jk]) names[jk] = shortJournal(j);
        }
        if (who.length) (p.authors || []).forEach(function (n) { readersIn(n).forEach(function (k) { keys[k] = 1; }); });
        return { id: p.id, keys: keys, date: p.date };
      });
      return { list: out, names: names, concepts: cs, authors: who };
    }

    /** The filters, page by page; a chip that is on is solid, one switched off outlined. Concepts: the same chips, dashed. */
    // the chips stay as they are when the papers' index is the same and every chip switched on has one: only their
    // on and off change (rebuilding thousands of chips took a third of a second on a big library)
    var labelsFor = null, cloudOf = {};
    function drawLabels(ix, inside) {
      var names = ix.names;
      // one state for every topic: a cross while chips are on (on any topic), the round arrow while they can come back
      var headState = path.length ? 'on' : headMemo ? 'off' : '';
      PAGES.forEach(function (pg, i) { heads[i].classList.toggle('has-on', !!path.length); heads[i].box.paint(headState, pg[1]); });
      if (labelsFor === ix && path.every(function (k) { return cloudOf[k]; })) {
        [cloudC, cloudK, cloudJ, cloudA].forEach(function (cl, i) {
          Array.prototype.forEach.call(cl.children, function (c) {
            var k = c.getAttribute('data-key');
            if (!k) return;
            var on = isOn(k, i);
            if (c.classList.contains('is-on') !== on) { c.classList.toggle('is-on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false'); }
          });
        });
        paintPager(); paintFilter();
        return;
      }
      labelsFor = ix; cloudOf = {};
      [cloudC, cloudK, cloudJ, cloudA].forEach(D.clear);
      // every chip of the papers in view stays, chosen or not (as in the Public library), in a steady order:
      // how many of these papers carry it (and those chosen, even at none)
      var counts = {};
      ix.list.forEach(function (p) { Object.keys(p.keys).forEach(function (k) { counts[k] = (counts[k] || 0) + 1; }); });
      path.forEach(function (k) { if (!counts[k]) counts[k] = 0; });
      function byCount(a, b) { return counts[b] - counts[a] || String(names[a]).localeCompare(String(names[b])); }
      // Concepts, in the order they were made
      ix.concepts.forEach(function (c) { cloudC.appendChild(chip(c.name, c.key, isOn(c.key, 0), 'concept')); });
      if (!ix.concepts.length) cloudC.appendChild(h('p.kw-hint', 'No Concepts yet. Hold a keyword to make one.'));
      // Keywords: those these papers have, most papers first
      Object.keys(counts).filter(function (k) { return onPage(k, ''); }).sort(byCount)
        .forEach(function (k) { cloudK.appendChild(chip(names[k] || k, k, isOn(k, 1), null)); });
      if (!cloudK.firstChild) cloudK.appendChild(h('p.kw-hint', 'No keywords here.'));
      // Journals, then the authors you read or follow: those these papers have, most papers first
      Object.keys(counts).filter(function (k) { return k.indexOf('j:') === 0; }).sort(byCount)
        .forEach(function (k) { cloudJ.appendChild(chip(names[k] || k.slice(2), k, isOn(k, 2), 'plain')); });
      if (!cloudJ.firstChild) cloudJ.appendChild(h('p.kw-hint', 'No journal on these papers.'));
      Object.keys(counts).filter(function (k) { return k.indexOf('a:') === 0; }).sort(byCount)
        .forEach(function (k) { cloudA.appendChild(chip(names[k] || k.slice(2), k, isOn(k, 3), 'plain')); });
      if (!cloudA.firstChild) cloudA.appendChild(h('p.kw-hint', ix.authors.length ? 'None of the authors you read or follow wrote these papers.' : 'You do not read or follow any author yet. Find them with the search in Search logic.'));
      // opened where it was left (Keywords the first time)
      if (!pagedOnce && S.stats().count) {
        pagedOnce = true;
        // no Concepts yet: Keywords first (Concepts would put every paper in Uncategorized)
        var toKeywords = libPage === 0 && !path.length && !S.concepts().length;
        if (toKeywords) { libPage = 1; fold.label(PAGES[1][1]); }
        root.setTimeout(guard(function () {
          kwPages.scrollLeft = kwPages.children[libPage].offsetLeft - kwPages.children[0].offsetLeft;
          if (toKeywords) render(true);
        }), 0);
      }
      paintPager();
      paintFilter();
      labelsBox.hidden = !S.stats().count;
      fold.node.hidden = labelsBox.hidden;
    }

    /** A shelf: a large coloured box around its papers, the first few shown, then all on request. Loose papers: no box. */
    /** "Noctua et al. (2025)": the first author's family name, et al. when there are more, and the year. */
    function shortCite(r) {
      var a = (r.authors && r.authors.length ? r.authors : r.editors || []);
      var who = a.length ? M.nameParts(a[0]).family : (r.title || 'Untitled');
      return who + (a.length > 1 ? ' et al.' : '') + (r.year ? ' (' + r.year + ')' : '');
    }
    var openShelves = {};   // the shelves opened during this visit (all start folded)
    function shelfBox(name, key, ids, loose, uncategorised) {
      var list = h('div.shelf-papers');
      var count = 0;
      var first = loose ? PAGE : BOX;
      function more(n) {
        var rows = S.rowsFor(ids.slice(count, count + n));
        rows.forEach(function (r) {
          list.insertBefore(privateCard(r, loose ? null : name), tail);
        });
        count += rows.length;
        tail.style.display = count >= ids.length ? 'none' : '';
        tail.textContent = loose ? 'Show more' : 'Show all';
      }
      // Show all: 60 now, then 60 more each time the end comes into view (a box of hundreds is not drawn at once)
      var allObs = null;
      var tail = h('button.btn.btn-quiet.btn-small.shelf-all', { type: 'button', onclick: guard(function () {
        if (loose || !root.IntersectionObserver) { more(loose ? PAGE : ids.length - count); return; }
        more(60);
        if (!allObs && count < ids.length) {
          allObs = new root.IntersectionObserver(function (es) {
            if (!es.some(function (e) { return e.isIntersecting; })) return;
            if (count >= ids.length || !tail.isConnected) { allObs.disconnect(); return; }
            guard(function () { more(60); })();
          }, { rootMargin: '600px 0px' });
          allObs.observe(tail);
        }
      }) });
      list.appendChild(tail);
      if (loose) { more(first); return h('div.shelf-loose', list); }
      // a shelf starts folded: its name, how many papers, and an arrow; tapped, it opens (and its papers are drawn)
      var open = !!openShelves[key];
      var head = h('button.shelf-head', { type: 'button', 'aria-expanded': open ? 'true' : 'false',
        onclick: guard(function () { open = !open; openShelves[key] = open; paint(); }) },
        h('span.shelf-name', name), h('span.shelf-count', String(ids.length)), h('span.shelf-arrow', icon('down', 16)));
      if (!uncategorised && onPage(key, '')) head.__shelf = { dropTag: name };   // papers dropped on a keyword shelf get that keyword
      // folded, each paper as a row under the name: first author et al. (year); tap one to open it
      var CITES = 8, allCites = false;   // folded: the first rows, and the rest on request (the box stays folded)
      var cites = h('div.shelf-cites', { role: 'list' });
      function drawCites() {
        D.clear(cites);
        S.rowsFor(ids.slice(0, allCites ? ids.length : CITES)).forEach(function (r) {
          // the journal too, unless the boxes are the journals (then only in Uncategorized)
          var jn = (PAGES[libPage][0] !== 'j:' || uncategorised) && r.journal ? shortJournal(M.cleanJournal(r.journal)) : '';   // in journal boxes the box names it, but not in Uncategorized
          cites.appendChild(h('button.shelf-cite', { type: 'button', role: 'listitem', title: r.title || '', onclick: guard(function () { openDetail(r.id); }) },
            shortCite(r), jn ? h('i.shelf-cite-journal', ' ' + jn) : null));
        });
        if (!allCites && ids.length > CITES) cites.appendChild(h('button.shelf-cite.is-more', { type: 'button', onclick: guard(function () { allCites = true; drawCites(); }) },
          'and ' + plural(ids.length - CITES, 'more paper')));
      }
      var box = h('section.shelf-box', { style: '--c:' + (uncategorised ? '#8a8b93' : labelColour(name)), 'class': uncategorised ? 'is-uncategorised' : '' }, head, cites, list);
      function paint() {
        box.classList.toggle('is-open', open);
        head.setAttribute('aria-expanded', open ? 'true' : 'false');
        head.setAttribute('aria-label', (open ? 'Fold ' : 'Open ') + name + ', ' + plural(ids.length, 'paper'));
        list.hidden = !open;
        cites.hidden = open;
        if (open && !count) more(first);
        if (!open && !cites.firstChild) drawCites();
      }
      paint();
      return box;
    }

    // another member's library, open: swiped right, a paper comes to your own library (as
    // from the Public library); left does nothing
    var visiting = !!(visit && S === visit.store);
    var visitCtx = {
      swipe: true, saveWords: true, noLeft: true, rightHint: 'Keep going to add to your library',
      off: function () { return picking(view); },
      isLow: function () { return false; },
      add: function (r, card) {
        var id = copyToMine(r.id);
        if (id === null) return;
        markCopied(card);
      }
    };
    // a Personal library paper: tap to open, hold to choose several (to delete them); swiped right, its panel (note,
    // send, share); swiped left, marked to be removed when you leave the library
    var swipeCtx = visiting ? visitCtx : {
      swipe: true, panel: true, leftWord: 'Remove from library',
      off: function () { return picking(view); },
      isLow: function () { return false; },
      isDoomed: function (r) { return !!doomed[r.id]; },
      undoom: function (r, card) { delete doomed[r.id]; markDoomed(card, false); },
      left: function (r, card) {
        var until = heldUntil(r);
        if (until) { D.toast(heldText(until)); return; }
        doomed[r.id] = true; markDoomed(card, true);
      }
    };
    /** Where this paper's preprint is: its stored link, or the preprint found when it was looked up. */
    function preprintUrl(r) {
      var p = r.preprint;
      if (!p && TESS.records) { var rk = TESS.records.known(r); p = rk && rk.preprint ? rk.preprint.doi || rk.preprint.url : ''; }
      if (!p) return '';
      return /^10\./.test(p) ? 'https://doi.org/' + p : p;
    }
    function privateCard(r, shelf) {
      var card = paperCard(r);
      // a journal paper with a preprint: the purple mark opens it (a preprint itself shows its server as its journal)
      var pre = TESS.records && TESS.records.isPreprint(r) ? '' : preprintUrl(r);
      var meta = card.querySelector('.pcard-meta');
      if (pre && meta) meta.appendChild(h('button.badge-preprint.is-link', { type: 'button', 'aria-label': 'Open the preprint version',
        onclick: guard(function (e) { e.stopPropagation(); bridge.openUrl(pre); }) }, 'Preprint version'));
      swipeable(card, r, swipeCtx);
      if (!visiting && doomed[r.id]) markDoomed(card, true);
      root.requestAnimationFrame(function () { placeCorner(card); });
      // their paper that is in your library already: green, as a Public library paper you have
      if (visiting) { var mineId = mineOf(r.id); if (mineId !== null) markCopied(card); }
      return choosable(card, r.id, view, function () { togglePreview(card, r.id); }, shelf);
    }

    function flatPage() {
      var rows = S.rowsFor(flatIds.slice(shown, shown + PAGE));
      rows.forEach(function (r) { body.insertBefore(privateCard(r, null), more); });
      shown += rows.length;
      more.hidden = shown >= flatIds.length;
    }
    var more = h('button.btn.btn-quiet.btn-block.pcard-more', { type: 'button', onclick: guard(function () { flatPage(); }) }, 'Show more');

    var drawnFor = null;   // the library's generation when the shelves were last drawn
    var lastIndex = null;  // the last search of the library, kept for a change of topic page
    /** shelvesOnly: the papers below alone, the chips kept (only the topic page changed). */
    function render(shelvesOnly) {
      try { renderNow(shelvesOnly === true); } finally { drawnFor = S.generation ? S.generation() : null; shelvesFor = libPage; }
    }
    function renderNow(shelvesOnly) {
      if (observer) { observer.disconnect(); observer = null; }
      D.clear(body);
      shown = 0;
      if (!S.stats().count) {
        labelsBox.hidden = true;
        fold.node.hidden = true;
        body.appendChild(h('div.empty.bookcase-empty', h('h2.empty-title', 'Your library is empty'),
          h('p.empty-text', 'Add papers with Import (links, DOIs, PDFs or a file), or find them with the search in Search logic. Their keywords appear here; tap one to see only its papers.'),
          h('button.btn.btn-primary.empty-import', { type: 'button', onclick: guard(openImportPapers) }, 'Import papers'),
          h('div.keeper',
            h('p.empty-text', 'Reinstalled Tesseract? Bring back your papers, keywords, notes and what you read.'),
            hasDataFolder() ? h('button.btn.btn-outline', { type: 'button', onclick: guard(restoreFromFolder) }, 'From ' + folderName()) : null,
            h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { bridge.pickRestore(); }) }, 'From a file'),
            h('button.btn.btn-outline', { type: 'button', onclick: guard(restoreFromAccount) }, 'From your Tesseract account'))));
        return;
      }
      // every paper the search finds, at any time: the chips stand for these; the timeline chooses among them. Only
      // the topic page changed (nothing in the library): the last search again, not asked anew
      var gen = S.generation ? S.generation() : null, res, ix;
      if (shelvesOnly && lastIndex && lastIndex.q === folderQuery && lastIndex.gen === gen && gen !== null) { res = lastIndex.res; ix = lastIndex.ix; }
      else { res = S.tagIndex({ q: folderQuery, since: '' }); ix = indexOf(res.list); lastIndex = { q: folderQuery, gen: gen, res: res, ix: ix }; }
      // keywords chosen stay while they exist in the library, even when this search or time has none of them
      var exist = {};
      S.tagCounts().forEach(function (t) { var k = kwKey(t.tag); exist[k] = 1; if (!ix.names[k]) ix.names[k] = t.tag; });
      ix.concepts.forEach(function (c) { exist[c.key] = 1; });
      path = path.filter(function (k) { return exist[k] || /^[ja]:/.test(k); });
      var from = since();
      var inTime = ix.list.filter(function (p) { return !from || (p.date && p.date >= from); });
      // a paper stays if it has one of the chips switched on
      var inside = inTime.filter(keeps);
      if (!shelvesOnly) drawLabels(ix, inside);
      if (!inside.length) {
        body.appendChild(h('p.case-status.search-note', folderQuery ? 'Nothing matches \u201c' + folderQuery + '\u201d' + (path.length || SPANS[span][0] ? ' here.' : ', not even in the abstracts.')
          : SPANS[span][0] && !path.length ? 'No paper published in the ' + SPANS[span][2] + '.' : 'No paper with the chips switched on' + (SPANS[span][0] ? ' in this time.' : '.')));
        return;
      }
      if (res.inAbstract) body.appendChild(h('p.case-status.search-note', 'Found in the abstracts'));
      // searching: one list, as found; one by one: newest published first
      if (folderQuery || !boxView) {
        flatIds = inside.map(function (p) { return p.id; });
        if (!folderQuery) {
          var at = {}, when = {};
          inside.forEach(function (p, i) { at[p.id] = i; when[p.id] = String(p.date || ''); });
          flatIds.sort(function (a, b) { return when[b].localeCompare(when[a]) || at[a] - at[b]; });
        }
        body.appendChild(more);
        flatPage();
        if (root.IntersectionObserver) {
          observer = new root.IntersectionObserver(function (entries) { entries.forEach(function (e) { if (e.isIntersecting && !more.hidden) flatPage(); }); }, { root: body, rootMargin: '600px 0px' });
          observer.observe(more);
        }
        return;
      }
      // the shelves, by the page shown (Concepts, Keywords, Journals or Authors), then Uncategorized
      var order = {};
      inside.forEach(function (p, i) { order[p.id] = i; });
      // in each box: by publication date, newest first (unknown dates last), so the rows shown folded are the most recent
      var dateOf = {};
      inside.forEach(function (p) { dateOf[p.id] = String(p.date || ''); });
      function byAdded(ids) { return ids.slice().sort(function (a, b) { return dateOf[b].localeCompare(dateOf[a]) || order[a] - order[b]; }); }
      var skip = {};
      var prefix = PAGES[libPage][0];
      // the chips chosen are left out of the boxes (the boxes show what else these papers have); a journal is not: a
      // paper has one, so its papers would all be Uncategorized
      path.forEach(function (k) { if (prefix !== 'j:' || !onPage(k, 'j:')) skip[k] = 1; });
      // chips chosen on the page shown (Concepts, keywords, journals or authors): the boxes are those chosen (a paper
      // with two of them is in both), not the other chips these papers have
      var chosenOnPage = path.filter(function (k) { return onPage(k, prefix); });
      var picks;
      if (prefix === '' && !chosenOnPage.length) {
        // keywords: the ones that together cover most of these papers
        var kwOnly = inside.map(function (p) { var k = {}; Object.keys(p.keys).forEach(function (x) { if (onPage(x, '')) k[x] = 1; }); return { id: p.id, keys: k }; });
        picks = G.cover(kwOnly, ix.names, skip, 10);
      } else {
        var sets = {};
        inside.forEach(function (p) { Object.keys(p.keys).forEach(function (k) {
          if (!onPage(k, prefix)) return;
          if (chosenOnPage.length ? chosenOnPage.indexOf(k) >= 0 : !skip[k]) (sets[k] = sets[k] || []).push(p.id);
        }); });
        // chosen: in the order they were chosen; else Concepts in their own order, the rest by how many papers
        var keys = chosenOnPage.length ? chosenOnPage.filter(function (k) { return sets[k]; }) : prefix === 'c:' ? ix.concepts.map(function (c) { return c.key; }).filter(function (k) { return sets[k]; })
          : Object.keys(sets).sort(function (a, b) { return sets[b].length - sets[a].length || String(ix.names[a]).localeCompare(String(ix.names[b])); });
        picks = keys.map(function (k) { return { key: k, name: ix.names[k] || k.slice(2), ids: sets[k] }; });
      }
      var covered = {}, host = h('div.boxes-host'), makers = [];
      body.appendChild(host);
      picks.forEach(function (pk) {
        pk.ids.forEach(function (id) { covered[id] = 1; });
        makers.push(function () { return shelfBox(pk.name, pk.key, byAdded(pk.ids.filter(function (id) { return order[id] !== undefined; })), false); });
      });
      var loose = byAdded(inside.filter(function (p) { return !covered[p.id]; }).map(function (p) { return p.id; }));
      // nothing else to sort them by: the box is named by the chip chosen on this page, not Uncategorized
      var chosenHere = path.filter(function (k) { return onPage(k, prefix); });
      if (loose.length && !picks.length && chosenHere.length === 1) makers.push(function () { return shelfBox(ix.names[chosenHere[0]] || chosenHere[0].slice(2), chosenHere[0], loose, false); });
      else if (loose.length) makers.push(function () { return shelfBox('Uncategorized', prefix + '\u0000none', loose, false, true); });
      paced('folders', host, makers);
    }

    // a preprint and its journal version, both here: one paper, the journal version with the preprint's link
    var joinedAt = -1;
    view.onShow = guard(function () {
      var n = S.stats().count;
      if (n !== joinedAt && TESS.records) {
        var joined = S.joinVersions(TESS.records.isPreprint, TESS.records.versionKey);
        joinedAt = S.stats().count;
        if (joined) { refreshLibrary(false); D.toast(joined === 1 ? 'A preprint was joined to its journal version' : joined + ' preprints were joined to their journal versions'); }
      }
      // nothing changed since the shelves were drawn (only another tab was visited): they stay as they are
      if (drawnFor !== null && S.generation && drawnFor === S.generation()) return;
      render();
    });
    view.render = render;
    view.onReselect = function () { body.scrollTop = 0; };
    view.onBack = function () {
      if (hi > 0) { step(-1); return true; }
      if (path.length) { go([]); return true; }
      return false;
    };
    return view;
  }


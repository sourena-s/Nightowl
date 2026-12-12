/* Tesseract - screens and flows. */
(function (root) {
  'use strict';
  var TESS = root.TESS;
  var U = TESS.util, M = TESS.model, P = TESS.parsers, X = TESS.exporters, S = TESS.store, L = TESS.lookup, T = TESS.tagger, O = TESS.online, N = TESS.notices, D = TESS.dom, G = TESS.organise;
  var h = D.h, icon = D.icon;
  // your own library. S is this, except while another member's shared library is open: then S is theirs (read only),
  // so the Personal library's screens draw it exactly as they would draw yours (see startVisit)
  var OWN = S;
  // the tour's own example library, in memory (see startDemo): while the tour runs S is that store, so every screen
  // draws the examples and nothing of yours is touched; your library is not kept and the phone's events wait meanwhile
  var demo = null;             // { store, doomed, asked }
  var doc = root.document;
  var bridge = null;

  // =====================================================================
  // Navigation: a stack of full-screen views. The library is always at the bottom.
  // =====================================================================

  var stack = [];
  var roots = {}, rootName = 'folders', tabbar = null;

  function top() { return stack[stack.length - 1]; }

  /** The top-level places. Only shown while no other screen is open. */
  function syncTabs() {
    if (!tabbar) return;
    if (TESS.people && TESS.people.syncFound) TESS.people.syncFound();
    var show = stack.length === 1;
    doc.body.classList[show ? 'add' : 'remove']('has-tabs');
    var btns = tabbar.querySelectorAll('.tab');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-root') === rootName;
      btns[i].classList[on ? 'add' : 'remove']('is-on');
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    var counts = { feed: OWN.feedUnseen() + (TESS.people ? TESS.people.sharedUnseen() : 0), network: TESS.people ? TESS.people.badge() : 0 };
    var badges = tabbar.querySelectorAll('.tab-badge');
    for (var j = 0; j < badges.length; j++) {
      var n = counts[badges[j].getAttribute('data-for')] || 0;
      badges[j].textContent = n > 99 ? '99+' : String(n);
      badges[j].hidden = !n;
    }
  }

  // ---- a wide desktop (a computer's browser, not a phone or tablet): the Public library stays on the left, the rest opens on the right
  var wide = false;
  function wideScreen() {
    if (!WEB || !root.matchMedia) return false;
    var nav = root.navigator || {};
    var tablet = nav.maxTouchPoints > 1 && /iPad|Macintosh|Android|Tablet|Mobile/i.test(nav.userAgent || '');
    return !tablet && root.matchMedia('(min-width: 1180px) and (hover: hover) and (pointer: fine)').matches;
  }
  function syncWide() {
    var w = wideScreen();
    if (w === wide || !roots.feed) return;
    wide = w;
    doc.body.classList.toggle('is-wide', wide);
    var f = roots.feed;
    if (wide) {
      if (stack[0] === f) showRoot('folders');   // the right side shows the Personal library
      if (!f.el.parentNode) doc.getElementById('views').insertBefore(f.el, doc.getElementById('views').firstChild);
      f.el.classList.add('is-pinned');
      f.el.classList.remove('is-hidden');
      if (f.onShow) f.onShow();
    } else {
      f.el.classList.remove('is-pinned');
      if (stack[0] !== f) { f.el.classList.add('is-hidden'); if (f.onHide) f.onHide(); }
    }
  }

  function showRoot(name) {
    if (wide && name === 'feed') { if (roots.feed.onReselect) roots.feed.onReselect(); return; }   // always in view on the left
    endPick();
    while (stack.length > 1) pop();
    var next = roots[name];
    if (!next) return;
    var cur = stack[0];
    if (cur !== next) {
      if (cur.onHide) cur.onHide();
      cur.scroll = cur.body ? cur.body.scrollTop : 0;
      if (!(wide && cur === roots.feed)) cur.el.classList.add('is-hidden');
      if (!next.el.parentNode) doc.getElementById('views').appendChild(next.el);
      next.el.classList.remove('is-hidden');
      stack[0] = next;
      rootName = name;
      if (next.onEnter) next.onEnter();   // Search and My network open on their first subtab
      if (next.onShow) next.onShow();
      if (next.body) next.body.scrollTop = next.scroll || 0;
      historyTab(name);
    } else if (next.onReselect) {
      next.onReselect();
    }
    syncTabs();
  }

  function buildTabbar() {
    function tab(name, ic, label) {
      return h('button.tab', { type: 'button', role: 'tab', 'data-root': name, onclick: guard(function () { showRoot(name); }) },
        h('span.tab-icon', icon(ic, 22), name === 'feed' || name === 'network' ? h('span.tab-badge', { hidden: true, 'data-for': name }) : null), h('span.tab-label', label));
    }
    tabbar = h('nav.tabbar', { role: 'tablist' }, tab('folders', 'shelf', 'Personal library'), tab('feed', 'hall', 'Public library'),
      tab('library', 'searchlogic', 'Search logic'), roots.network ? tab('network', 'network', 'My network') : null);
    doc.getElementById('app').appendChild(tabbar);
  }

  function push(view) {
    if (tourOn) { D.toast('Not during the tour'); return; }   // the tour stays on the four tabs
    endPick();
    var cur = top();
    if (cur) {
      cur.scroll = cur.body ? cur.body.scrollTop : 0;
      if (!(wide && cur === roots.feed)) cur.el.classList.add('is-hidden');
    }
    stack.push(view);
    doc.getElementById('views').appendChild(view.el);
    if (view.onShow) view.onShow();
    syncTabs();
    historyStep();
  }

  function pop() {
    if (stack.length <= 1) return false;
    historyOwe();
    var gone = stack.pop();
    if (gone.el.parentNode) gone.el.parentNode.removeChild(gone.el);
    if (gone.onClose) gone.onClose();
    var cur = top();
    cur.el.classList.remove('is-hidden');
    if (cur.onShow) cur.onShow();
    if (cur.body) cur.body.scrollTop = cur.scroll || 0;
    syncTabs();
    return true;
  }

  /** Android back button. Returns false when there is nothing left to close (the app then exits). */
  function back() {
    if (tourOn) { tourOn.end(); return true; }   // back ends the tour
    if (D.closeTopOverlay()) return true;
    if (pick) { endPick(); return true; }
    var cur = top();
    if (cur && cur.onBack && cur.onBack()) return true;
    if (stack.length === 1 && rootName !== 'folders') { showRoot('folders'); return true; }
    return pop();
  }

  function frame(title, actions, bodyContent, footer) {
    var body = h('div.view-body', bodyContent);
    var el = h('section.view',
      h('header.bar', D.iconButton('back', 'Back', back), h('h1.bar-title', title), actions),
      body, footer ? h('div.footer-bar', footer) : null);
    return { el: el, body: body };
  }

  /**
   * The top of each tab: a search box for that tab's records and, on the right, the menu (three stripes).
   * onSearch(text) runs a moment after typing stops. Returns { node, input, set(text) }.
   */
  function ribbon(placeholder, onSearch, onMenu, menuLabel, extras) {
    var input = h('input.search-input', { type: 'search', placeholder: placeholder, 'aria-label': placeholder, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search' });
    var timer = null;
    var clear = D.iconButton('close', 'Clear search', guard(function () { input.value = ''; clear.hidden = true; onSearch(''); input.focus(); }), 'search-clear');
    clear.hidden = true;
    input.addEventListener('input', function () {
      clear.hidden = !input.value;
      root.clearTimeout(timer);
      timer = root.setTimeout(guard(function () { onSearch(input.value.trim()); }), 220);
    });
    var node = h('header.bar.ribbon', h('div.search.ribbon-search', icon('search', 20), input, clear),
      extras || null, helpButton(),
      onMenu ? D.iconButton('menu', menuLabel || 'Menu', guard(onMenu), 'ribbon-menu') : null);
    return { node: node, input: input, set: function (t) { input.value = t; clear.hidden = !t; } };
  }

  function guard(fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { reportError(e); }
    };
  }

  function reportError(e) {
    var msg = (e && e.message) ? e.message : String(e);
    D.toast('Something went wrong: ' + msg);
    if (root.console) root.console.error(e);
  }


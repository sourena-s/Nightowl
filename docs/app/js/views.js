/* Made by tools/build_views.py from app/src/main/views/*.js: edit those files, not this one. */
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

  // =====================================================================
  // Shared pieces
  // =====================================================================

  function displayName(name) {
    var p = M.nameParts(name);
    if (p.literal) return p.family;
    var suffix = /\s+((?:jr|sr|ii|iii|iv|2nd|3rd)\.?)$/i.exec(p.given);
    var given = suffix ? p.given.slice(0, suffix.index) : p.given;
    return given + ' ' + p.family + (suffix ? ' ' + suffix[1] : '');
  }

  /** A chip window (a topic page): its chips scroll up and down only, never sideways; the cross stays put. */
  function holdHead(page) {
    // only the chips scroll, inside the window (app.css), so the cross stays where it is; never sideways
    root.setTimeout(function () {
      var inner = page.querySelector('.filter-body') || page;
      inner.addEventListener('scroll', function () { if (inner.scrollLeft) inner.scrollLeft = 0; }, { passive: true });
    }, 0);
    return page;
  }

  function prettyPages(p) { return String(p || '').replace(/^(\w+)-(\w+)$/, '$1\u2013$2'); }

  /** The source line with the typography journals use: title in italics, volume in bold. */
  function sourceNode(r, cls, withYear) {
    var el = h(cls);
    var container = (r.journalAbbr && r.journal && r.journal.length > 44) ? r.journalAbbr : (r.journal || r.journalAbbr || '');
    var loc = '';
    if (r.issue) loc += '(' + r.issue + ')';
    if (r.pages) loc += (r.volume || r.issue ? ':' : '') + prettyPages(r.pages);
    if (r.type === 'book' || r.type === 'thesis' || r.type === 'report') {
      var pub = [r.publisher, r.place].filter(function (x) { return x; }).join(', ');
      el.appendChild(doc.createTextNode(pub || container));
    } else {
      if (r.type === 'chapter' && container) el.appendChild(doc.createTextNode('In '));
      if (container) el.appendChild(h('em', container));
      if (r.volume) { el.appendChild(doc.createTextNode(container ? ' ' : '')); el.appendChild(h('strong', r.volume)); }
      if (loc) el.appendChild(doc.createTextNode((container && !r.volume ? ' ' : '') + loc));
      if (!container && !r.volume && !loc && r.publisher) el.appendChild(doc.createTextNode(r.publisher));
    }
    if (withYear && r.year) el.appendChild(doc.createTextNode((el.firstChild ? ' ' : '') + '(' + r.year + ')'));
    return el;
  }

  function rowNode(r, onclick) {
    var names = r.authors.length ? r.authors : r.editors;
    return h('button.row', { type: 'button', role: 'listitem', onclick: onclick },
      h('span.row-year', r.year ? String(r.year) : 'n.d.'),
      h('span.row-main',
        h('span.row-title', r.title || 'Untitled'),
        names.length ? h('span.row-authors', M.authorsLine(names, 3)) : null,
        sourceNode(r, 'span.row-source', false)),
      h('span.row-flags', noticeBadge(r), r.pdf ? h('span.badge-pdf', 'PDF') : null));
  }

  function noticeBadge(r) {
    var n = N.headline(r.notices);
    if (!n || n.type === 'published') return null;
    return h('span.badge-notice', { 'class': n.severe ? 'is-severe' : '' }, n.label);
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /** Ask every source for new papers now; reason says, in the Public library, what brought them. */
  var tesseractSpinner = D.tesseractSpinner;

  function feedNow(reason) {
    if (demo) return;
    S.setMeta('feed_reason', reason || '');
    // only what changed is asked for: a changed author or journal starts afresh (not checked yet), the others wait for
    // their own time (one request instead of one per author and journal you read)
    checkFeed(false);
  }
  // the phone's check for new papers, and its schedule: yours, so never asked for while the tour shows its examples
  function checkFeed(now) { if (!demo) bridge.checkFeed(now); }
  function scheduleFeed(on) { if (!demo) bridge.scheduleFeed(on); }

  // ---------------------------------------------------------------- the tour
  // Steps through the four tabs on an example library of its own (old scientists, with keywords, Concepts and a
  // reading logic), never on yours: a green arrow points at each part and a card says what it does. Where something
  // is swiped, switched or typed, the tour asks you to try it there: only that part can be touched, the rest waits.
  // A bar on the card shows how far along it is. Ended at any step (End, Esc, back); taken again with ? at the top
  // right (once finished: from the three-stripe menus). Offered once, on the first start, with a box to not ask again.
  //
  // A step: tab; sel, what the arrow points at (n: the first n of them, as one); title (read out, not shown); text
  // (the owner's words: not to be changed); note, said under it; tryIt, what to try there, and watch(), whose answer
  // changes once it was tried; far: the card at the bottom, away from a part that grows when tried; prep(), the screen
  // made ready for the step.
  function tourLib(o) { if (roots.folders && roots.folders.arrange) roots.folders.arrange(o); }
  function tourSub(name) { if (roots.library && roots.library.showSub) roots.library.showSub(name); }
  function tourCount(sel) { return String(doc.querySelectorAll(sel).length); }
  var TOUR = [
    { tab: 'folders', sel: '.tab[data-root=folders]', title: 'Personal library',
      text: 'Tab 1: the papers you have saved, with their abstracts and the keywords, notes and PDFs you have added to each.',
      note: 'The papers, keywords and authors in this tour are examples. Your own library is not changed, and it comes back when the tour ends.',
      prep: function () { tourLib({ clear: true, open: true, boxes: false }); } },
    { tab: 'folders', sel: '.view-folders .ribbon-search', title: 'Search',
      text: 'Search your saved papers by title, author, journal, keyword or note.',
      tryIt: 'Try it: type Einstein.',
      watch: function () { return roots.folders.peek().q; },
      prep: function () { tourLib({ clear: true, boxes: false }); } },
    { tab: 'folders', sel: '.view-folders .feed-boxes', title: 'Toggle view',
      text: 'Show papers in expanded or compact view, categorized by keyword/topic, or by publication date.',
      note: 'The tour starts sorted by publication date.',
      tryIt: 'Try it: tap this button to change the view, and tap it again to change it back.',
      watch: function () { return String(roots.folders.peek().boxes); },
      prep: function () { tourLib({ clear: true }); } },
    { tab: 'folders', sel: '.view-folders .kw-pages', title: 'Topics',
      text: 'Create keywords to sort and find papers faster. "Concepts" are meta-keywords that group several keywords; for example, the Concept "Neurodegeneration" can include Alzheimer\u2019s, Parkinson\u2019s and ALS. Tap a keyword to toggle. Use the topic slider below the chips to filter by other topics, including journals and authors.',
      tryIt: 'Try it: tap Neurodegeneration, then swipe sideways here to see the keywords.',
      watch: function () { var p = roots.folders.peek(); return p.path + '/' + p.page; },
      prep: function () { tourLib({ clear: true, open: true, page: 0 }); } },
    { tab: 'folders', sel: '.view-folders .time-span', title: 'Timeline slider',
      text: 'Filters papers by how recently they were published.',
      tryIt: 'Try it: slide to 1 mo, then back to All.',
      watch: function () { return String(roots.folders.peek().span); },
      prep: function () { tourLib({ clear: true, open: true }); } },
    { tab: 'folders', sel: '.view-folders .fold-handle', title: 'Screen split',
      text: 'Slide or tap to change the topic. Drag the grip up to let the papers fill the whole screen, and down to bring the topics back.',
      tryIt: 'Try it now.',
      watch: function () { return String(roots.folders.peek().open); },
      prep: function () { tourLib({ clear: true, open: true }); } },
    { tab: 'folders', sel: '.view-folders .view-body .pcard', title: 'A paper box', far: true,
      text: 'Tap to read a paper\u2019s abstract, and find/read the PDF if it could be found. Swipe right for its Share button: the share box has your note, Send privately, Share publicly and Other apps, and who can open your whole Personal library. The pen edits the paper. Swipe left to remove it from your library: it turns red, and a tap keeps it. Hold to choose several papers and remove them together.',
      tryIt: 'Try it on this paper: tap it to open it, and again to close it. Swipe it right and tap Share, then close the share box. Swipe it left, then tap it to keep it.',
      watch: function () { return tourCount('.view-folders .pcard.is-open') + tourCount('.view-folders .pcard .pcard-share-chip') + tourCount('.sheet .pcard-panel') + tourCount('.view-folders .pcard.is-doomed'); },
      prep: function () { tourLib({ clear: true, open: false, boxes: false }); } },
    { tab: 'folders', sel: '.view-folders .lib-fab', title: 'Add papers',
      text: 'The + adds papers: a file (BibTeX, RIS, EndNote, PubMed or a PDF), links or DOIs, a folder of PDFs, a backup, a pasted citation, or a DOI or PubMed ID to look up.',
      prep: function () { tourLib({ clear: true, open: true, boxes: false }); } },
    { tab: 'folders', sel: '.view-folders .ribbon-menu', title: 'Menu',
      text: 'The same menu on every tab: Add papers, Libraries (yours and those shared with you), AI services, Export and settings (backups, the OpenAlex key, the theme), the reading network, your account and this tour.',
      prep: function () { tourLib({ clear: true, open: true, boxes: false }); } },
    { tab: 'feed', sel: '.tab[data-root=feed]', title: 'Public library',
      text: 'Tab 2: new papers appear here based on the keywords, authors and journals you read in your own search logic, checked twice a day. If you have joined the Tesseract network (off by default), papers shared by people you follow come here too. Each paper says what brought it: an author wrote it, a journal published it, and the keywords or Concepts it matched. At the bottom: papers you moved to your Personal library, then corrections and notices (a withdrawal in red), then papers out of scope.',
      prep: function () { if (roots.feed.reload) roots.feed.reload(); } },
    { tab: 'feed', sel: '.view-feed .view-body .pcard', n: 2, title: 'A new paper', far: true,
      text: 'Swipe right to save the paper to your personal library (it turns green), then tap Share to share it. Swipe left to remove a paper that is out of scope (it turns red; a tap keeps it).',
      tryIt: 'Try it: swipe the first paper right, and the second one left.',
      watch: function () { return tourCount('.view-feed .pcard.is-copied') + tourCount('.view-feed .pcard.is-low') + tourCount('.view-feed .pcard.has-panel'); } },
    { tab: 'library', sel: '.tab[data-root=library]', title: 'Search',
      text: 'Tab 3: the search box finds papers, people on the network, authors and journals online (OpenAlex, which covers PubMed, Crossref, arXiv and more, with Europe PMC as a fallback). Below it, three subtabs set up your search logic: Keywords, Authors and Journals.',
      prep: function () { tourSub('search'); } },
    { tab: 'library', sel: '.view-library .search-tabs [data-sub=concepts]', title: 'Keywords',
      text: 'Your keywords and Concepts. Hold one to choose it (then tap others): Delete, Merge and Rename appear beside the search box. UK / US respells chosen keywords, and Organise asks AI for proposals. The + chips add a new keyword or a new Concept in place. A Concept (dashed, with its number of keywords) groups several keywords under one name: tap it to see and change them. Changes wait below, grouped, until you Apply them.',
      prep: function () { tourSub('concepts'); } },
    { tab: 'library', sel: '.view-library .search-tabs [data-sub=authors]', title: 'Authors',
      text: 'Add authors whose papers you want to keep track of. We call them "Reading" authors, to distinguish from "Following" authors (more on that below). You can either opt to receive all the new papers from an author who you "Read", or only those with certain keywords or concepts. These papers go to your Public library (tab 2). You can also turn on notifications for some authors (a bell after the name).\n\nNote: "Reading" authors are different to "Following" authors: You can "Read" any researcher with a scholarly publication. This action remains private and they will not be notified; in fact most reading authors do not even have a Tesseract account! In contrast, you can only "Follow" a scholar who has installed this app and activated their Tesseract network (deactivated by default). "Following" someone will notify them, and the goal is to connect, receive publicly shared papers in each other\u2019s feed, and to send/receive messages and papers privately.',
      prep: function () { tourSub('authors'); } },
    { tab: 'library', sel: '.view-library .reading-row', title: 'A Reading author', demoOnly: true,
      text: 'Example: Albert Einstein is a "Reading" author here. Only his new papers with the keywords Relativity or Quantum theory come to your Public library.',
      tryIt: 'Try it: tap his name to turn notifications on, and tap it again to turn them off.',
      watch: function () { var r = doc.querySelector('.view-library .reading-row'); return r ? r.textContent + r.querySelectorAll('.is-on').length : ''; },
      prep: function () { tourSub('authors'); } },
    { tab: 'library', sel: '.view-library .search-tabs [data-sub=journals]', title: 'Journals',
      text: 'Add important journals or preprint servers whose papers you want to follow and make the app automatically search for certain keywords or Concepts of interest to find new publications for you. These results will also go to your Public library.',
      prep: function () { tourSub('journals'); } },
    { tab: 'library', sel: '.view-library .reading-row', title: 'A Reading journal', demoOnly: true,
      text: 'Example: from the journal Annalen der Physik, only the papers that match the Concept Physics come to your Public library. Tap a Concept in a line like this to see its keywords right below it, take one out or add others.',
      prep: function () { tourSub('journals'); } },
    { tab: 'network', sel: '.view-network .net-toggle, .tab[data-root=network]', title: 'My network',
      text: 'Joining the Tesseract network is fully optional and off by default; this switch turns it on/off. You can follow other researchers, send/receive papers and short private messages, or share papers with your "Followers". Above it, two more switches share your reading logic and your Personal library with your followers or with everyone. The ? after each switch says what it does.' },
    { tab: 'network', sel: '.view-network .ribbon-menu', title: 'Account', text: 'Account settings and security.' },
    { tab: 'folders', sel: '.view-folders .ribbon-menu', title: 'Help', text: 'Take this tour again at any time from the menu.',
      prep: function () { tourLib({ clear: true, open: true, boxes: false }); } }
  ];

  // ---- the tour's example library: in memory, made anew for each tour, gone when it ends
  /** Papers of old scientists, dated in the last days, months and years (so the timeline has something to choose
   *  among), with keywords and Concepts; the authors and journals read, with their keywords; and new papers in the
   *  Public library, each brought in by one of those. mb: the store's own database, for the feed's rows. */
  function seedDemo(store, mb) {
    var now = Date.now();
    function ago(days) { return new Date(now - days * 86400000).toISOString().slice(0, 10); }
    function names(list) { return list.map(function (n) { return M.normalizeName(n, true); }); }
    function paper(days, authors, title, journal, tags, abstract) {
      var d = ago(days);
      return M.normalizeRef({ type: 'article', title: title, authors: names(authors), journal: journal, date: d, year: Number(d.slice(0, 4)), tags: tags, abstract: abstract });
    }
    var AZ = 'Alzheimer\u2019s', PK = 'Parkinson\u2019s';
    store.setMeta('private_flat', '1');           // one by one, by publication date
    store.setMeta('library_filter_open', '1');    // the topics open
    store.importRefs([
      paper(2, ['Albert Einstein'], 'On the electrodynamics of moving bodies', 'Annalen der Physik', ['Relativity', 'Electromagnetism'],
        'An example for the tour. Special relativity: the laws of physics are the same for all observers in uniform motion, and the speed of light is the same for all of them.'),
      paper(5, ['Isaac Newton'], 'A new theory about light and colours', 'Philosophical Transactions', ['Optics'],
        'An example for the tour. Experiments with a prism show that white light is a mixture of rays of different colours, each bent by a different amount.'),
      paper(20, ['Alois Alzheimer'], 'On a peculiar disease of the cerebral cortex', 'Allgemeine Zeitschrift f\u00fcr Psychiatrie', [AZ],
        'An example for the tour. The case of a woman with memory loss and disorientation, and the plaques and tangles found in her brain: the first description of Alzheimer\u2019s disease.'),
      paper(45, ['Galileo Galilei'], 'The starry messenger', '', ['Astronomy'],
        'An example for the tour. Observations with a new telescope: mountains on the Moon, many stars never seen before, and four moons going around Jupiter.'),
      paper(70, ['James Parkinson'], 'An essay on the shaking palsy', '', [PK],
        'An example for the tour. Six cases of a slowly progressing illness with tremor at rest, a bent posture and a hurried gait: the first description of Parkinson\u2019s disease.'),
      paper(120, ['Jean-Martin Charcot', 'Alix Joffroy'], 'Two cases of progressive muscular atrophy with lesions of the grey matter and of the anterolateral tracts of the spinal cord', 'Archives de Physiologie Normale et Pathologique', ['ALS'],
        'An example for the tour. Muscle wasting and spasticity traced to the loss of motor neurons in the spinal cord: the first description of amyotrophic lateral sclerosis (ALS).'),
      paper(150, ['Marie Curie'], 'Rays emitted by compounds of uranium and of thorium', 'Comptes Rendus', ['Radioactivity'],
        'An example for the tour. Thorium gives off rays as uranium does, and two uranium minerals are more active than uranium itself: a sign of an unknown element. Radioactivity is a property of the atom.'),
      paper(240, ['Charles Darwin', 'Alfred Russel Wallace'], 'On the tendency of species to form varieties', 'Journal of the Proceedings of the Linnean Society', ['Evolution'],
        'An example for the tour. Varieties and species arise by natural selection: evolution by the survival of those best fitted to their surroundings.'),
      paper(330, ['Gregor Mendel'], 'Experiments on plant hybridization', 'Verhandlungen des naturforschenden Vereines in Br\u00fcnn', ['Genetics'],
        'An example for the tour. Crosses of pea plants show that traits are inherited as separate units, in fixed ratios: the beginning of genetics.'),
      paper(500, ['Albert Einstein'], 'The foundation of the general theory of relativity', 'Annalen der Physik', ['Relativity', 'Gravitation'],
        'An example for the tour. General relativity: gravitation is the curvature of space and time by matter and energy.'),
      paper(900, ['James Clerk Maxwell'], 'A dynamical theory of the electromagnetic field', 'Philosophical Transactions', ['Electromagnetism', 'Optics'],
        'An example for the tour. Electricity and magnetism in one set of equations, with light as an electromagnetic wave.'),
      paper(1100, ['Isaac Newton'], 'Mathematical principles of natural philosophy', '', ['Gravitation'],
        'An example for the tour. The three laws of motion and the law of universal gravitation, which together explain the orbits of the planets.')
    ]);
    store.setConcepts([
      { name: 'Neurodegeneration', words: [AZ, PK, 'ALS'] },
      { name: 'Physics', words: ['Relativity', 'Gravitation', 'Optics', 'Electromagnetism', 'Quantum theory', 'Radioactivity'] },
      { name: 'Life sciences', words: ['Evolution', 'Genetics'] }
    ]);
    // the reading logic: authors (privately read) and journals, each with its keywords
    function read(kind, label, keywords, all) {
      var id = store.addFollow({ kind: kind, label: label, oa: '', keywords: keywords });
      if (all) store.setReadsAll(id, true);
      return id;
    }
    var einstein = read('author', 'Albert Einstein', ['Relativity', 'Quantum theory']);
    var alzheimer = read('author', 'Alois Alzheimer', ['@Neurodegeneration']);
    var galileo = read('author', 'Galileo Galilei', ['Astronomy']);
    var newton = read('author', 'Isaac Newton', [], true);
    var curie = read('author', 'Marie Curie', ['Radioactivity']);
    var annalen = read('journal', 'Annalen der Physik', ['@Physics']);
    var transactions = read('journal', 'Philosophical Transactions', ['Optics', 'Gravitation']);
    // new papers in the Public library, as the check for new papers stores them
    var n = 0;
    function fresh(days, via, authors, title, journal, abstract) {
      var d = ago(days);
      var raw = JSON.stringify({ display_name: title, type: 'article', publication_date: d, publication_year: Number(d.slice(0, 4)),
        authorships: authors.map(function (a) { return { author: { display_name: a } }; }), primary_location: { source: { display_name: journal } }, abstract: abstract });
      n++;
      via.forEach(function (id) {
        mb.dbExec('INSERT INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, 0)', JSON.stringify([id, 'tour:' + n, 'openalex', raw, d, now - n]));
      });
    }
    fresh(1, [einstein], ['Albert Einstein', 'Boris Podolsky', 'Nathan Rosen'], 'Can quantum-mechanical description of physical reality be considered complete?', 'Physical Review',
      'An example for the tour. A thought experiment with two particles far apart, to ask whether quantum theory says all there is to say about them.');
    fresh(2, [galileo], ['Galileo Galilei'], 'Dialogue concerning the two chief world systems', '',
      'An example for the tour. Three friends talk for four days about astronomy: does the Earth go around the Sun, or the Sun around the Earth?');
    fresh(3, [curie], ['Pierre Curie', 'Marie Curie'], 'On a new radioactive substance contained in pitchblende', 'Comptes Rendus',
      'An example for the tour. A substance far more active than uranium is separated from pitchblende; its radioactivity points to a new element, named polonium.');
    fresh(5, [newton, transactions], ['Isaac Newton'], 'An account of a new catadioptrical telescope', 'Philosophical Transactions',
      'An example for the tour. A telescope that gathers light with a mirror instead of a lens, so its images have no coloured edges: optics put to use.');
    fresh(8, [annalen], ['Max Planck'], 'On the law of the energy distribution in the normal spectrum', 'Annalen der Physik',
      'An example for the tour. The light of a hot body is explained by energy that comes in small packets: the beginning of quantum theory.');
    fresh(12, [einstein, annalen], ['Albert Einstein'], 'Does the inertia of a body depend upon its energy content?', 'Annalen der Physik',
      'An example for the tour. From special relativity: the mass of a body is a measure of the energy it holds.');
    fresh(20, [alzheimer], ['Alois Alzheimer'], 'On certain peculiar diseases of old age', 'Zeitschrift f\u00fcr die gesamte Neurologie und Psychiatrie',
      'An example for the tour. More cases of dementia with plaques in the brain, and how they differ: Alzheimer\u2019s disease described further.');
  }

  /** Every screen drawn again from S (the example library, or yours again). */
  function redrawForStore() {
    labelMap = null;
    if (labelSave) { root.clearTimeout(labelSave); labelSave = null; }
    followedNames = [];
    if (roots.folders && roots.folders.arrange) roots.folders.arrange({ reload: true });
    if (roots.feed && roots.feed.reload) roots.feed.reload();
    if (roots.library && roots.library.isReading && roots.library.refresh) roots.library.refresh();
    refreshLibrary(true);
    syncTabs();
  }
  /** The example library made and shown: done(true), or done(false) when it could not be made (the tour then only shows). */
  function startDemo(done) {
    withSql(guard(function (err, SQL) {
      if (err || demo) { done(!!demo); return; }
      var store;
      try {
        var mb = memoryBridge(new SQL.Database());
        store = TESS.makeStore();
        store.init(mb);
        seedDemo(store, mb);
      } catch (e) { done(false); return; }
      // papers of yours swiped left wait as they are; S is the examples until the tour ends
      demo = { store: store, doomed: doomed, asked: TESS.cloud && TESS.cloud.lastId ? TESS.cloud.lastId() : 0 };
      doomed = {};
      S = store;
      doc.body.classList.add('is-demo');
      redrawForStore();
      done(true);
    }));
  }
  /** Your own library again, as it was; what the phone reported meanwhile is handled now. */
  function endDemo() {
    if (!demo) return;
    doomed = demo.doomed;
    demo = null;
    S = OWN;
    doc.body.classList.remove('is-demo');
    redrawForStore();
    var waiting = visitEvents.splice(0);
    if (waiting.length) handleEvents(waiting);
  }

  var tourOn = null;
  // what would open over the tour on its own (a welcome) waits until the tour has ended
  var afterTourList = [];
  function afterTour(fn) { if (tourOn) afterTourList.push(fn); else fn(); }
  // the tour is in the three-stripe menu on every tab (no ? in the top bars: it took room from the search box)
  function helpButton() { return null; }
  // the tour finished (the box on its last step): the menu offers it again
  function tourDone() { return OWN.getMeta('tour_done', '') === '1'; }
  /** The tour as a menu item (people.js puts it in the account menu too). */
  function tourItem() { return { icon: 'help', label: 'Tour', hint: tourDone() ? 'Take the tour again' : 'The four tabs, with an example library', action: guard(startTour) }; }
  function paintTourDone() { doc.body.classList.toggle('tour-done', tourDone()); }
  /**
   * The menu, the same on every tab: your library (import, organise, libraries), AI and settings, the network (profile,
   * invites, account), then help. While someone else's library is open: the way back first, and nothing that would change it.
   */
  function openMainMenu() {
    var P = TESS.people, sep = { sep: true }, visiting = visit && S === visit.store;
    var items = [];
    if (visiting) items.push({ icon: 'back', label: 'Back to my library', hint: 'Leave ' + visit.name + '\u2019s library', action: guard(function () { endVisit(); }) }, sep);
    if (!visiting) items.push(
      { icon: 'import', label: 'Add papers', hint: 'A file, links or DOIs, PDFs, a backup', action: guard(openAddSheet) });
    // Libraries: yours, and those of people you follow that are open to you
    items.push({ icon: 'person', label: 'Libraries', hint: 'Yours and those shared with you', action: guard(function () { openLibraries(); }) }, sep);
    if (!visiting) items.push(
      { icon: 'sparkle', label: 'AI services', hint: T.configured() ? T.picked().map(function (p) { return p.name; }).join(', ') : 'Not set up', action: guard(openTagSetup) },
      { icon: 'more', label: 'Export and settings', hint: 'Back up, save folder, OpenAlex key, theme', action: guard(openTools) }, sep);
    items.push({ icon: 'network', label: 'Reading network', hint: 'Authors to read, keywords you miss', action: guard(openReadingNetwork) }, sep);
    if (P && P.menuItems) items = items.concat(P.menuItems(), [sep]);
    items.push(tourItem());
    if (P && P.termsItem) items.push(P.termsItem());
    D.actionSheet('Menu', items);
  }
  /** Offered once on the first start (not during another question): take the tour? A box: do not ask again. */
  function offerTour(tries) {
    if (root.__noTourOffer || OWN.getMeta('tour_asked', '') === '1' || tourOn) return;
    tries = tries || 0;
    if (D.overlayCount() || stack.length > 1) { if (tries < 20) root.setTimeout(guard(function () { offerTour(tries + 1); }), 3000); return; }
    var box = h('input', { type: 'checkbox', checked: 'checked' });
    box.checked = true;
    D.dialog({ title: 'Welcome to Tesseract',
      body: [h('p', 'This is a short tour. You can take it again at any time from the menu (the three stripes at the top right).'),
        h('label.tour-ask', box, h('span', 'Do not ask again'))],
      confirm: 'Take the tour', cancel: 'Not now',
      onConfirm: guard(function () { OWN.setMeta('tour_asked', '1'); startTour(); }),
      onClose: guard(function () { if (box.checked) OWN.setMeta('tour_asked', '1'); }) });
  }
  function startTour() {
    if (tourOn || visit) { if (visit && !tourOn) D.toast('Go back to your own library first'); return; }
    while (D.overlayCount()) { if (!D.closeTopOverlay(true)) break; }
    while (stack.length > 1) pop();
    if (panelCard) closePanel(panelCard);
    endPick();
    if (rootName !== 'folders') showRoot('folders');   // while S is still your library: what leaving a tab does is done for yours
    var stopped = false;
    tourOn = { end: function () { stopped = true; tourOn = null; } };   // until the examples are ready
    startDemo(function (made) {
      if (stopped) { endDemo(); afterTourList.splice(0).forEach(function (fn) { guard(fn)(); }); return; }
      tourOn = null;
      runTour(made);
    });
  }
  function runTour(live) {
    var steps = TOUR.filter(function (st) { return roots[st.tab] && (live || !st.demoOnly); });
    var i = 0;
    var was = null, tried = false, tryLine = null, lastAt = '';
    // around the part the arrow points at: four panes that take every touch, and a fifth over the part itself unless
    // the step asks to try it. The ring's shadow dims what is behind them.
    var panes = [0, 1, 2, 3, 4].map(function () { return h('div.tour-pane'); });
    var ring = h('div.tour-ring'), arrow = h('div.tour-arrow', { 'aria-hidden': 'true' });
    var fill = h('span.tour-progress-fill');
    var bar = h('div.tour-progress', { role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': String(steps.length) }, fill);
    var content = h('div.tour-content');
    var card = h('div.tour-card', { role: 'dialog', 'aria-live': 'polite' }, bar, content);
    arrow.innerHTML = '<svg viewBox="0 0 28 18" width="28" height="18"><path d="M14 3 L25 15 H3 Z" fill="#39e27a" stroke="#39e27a" stroke-width="4" stroke-linejoin="round"/></svg>';
    var layer = h('div.tour', panes, ring, arrow, card);
    doc.body.appendChild(layer);
    doc.body.classList.add('has-tour');
    function seen(n) { var r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !n.closest('.is-hidden'); }
    function parts(st) { return Array.prototype.filter.call(doc.querySelectorAll(st.sel), seen).slice(0, st.n || 1); }
    /** The part's place on the screen (several parts: the box around them), or null when it is not there. */
    function placeOf(st) {
      var els = parts(st);
      if (!els.length) return null;
      var a = els[0].getBoundingClientRect(), r = { left: a.left, top: a.top, right: a.right, bottom: a.bottom };
      els.slice(1).forEach(function (el) {
        var b = el.getBoundingClientRect();
        r.left = Math.min(r.left, b.left); r.top = Math.min(r.top, b.top); r.right = Math.max(r.right, b.right); r.bottom = Math.max(r.bottom, b.bottom);
      });
      return r;
    }
    function tidy() {
      while (D.overlayCount()) { if (!D.closeTopOverlay(true)) break; }
      if (panelCard) closePanel(panelCard);
      endPick();
      if (doc.activeElement && doc.activeElement.blur && /^(INPUT|TEXTAREA)$/.test(doc.activeElement.tagName)) doc.activeElement.blur();
    }
    function end() {
      if (!tourOn) return;
      tourOn = null;
      root.clearInterval(timer);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      doc.body.classList.remove('has-tour');
      doc.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('scroll', onScroll, true);
      root.removeEventListener('resize', place);
      tidy();
      if (rootName !== 'folders') showRoot('folders');   // while S is still the examples: leaving a tab marks theirs, not yours
      endDemo();
      afterTourList.splice(0).forEach(function (fn) { guard(fn)(); });
    }
    function go(d) { i += d; if (i < 0) i = 0; if (i >= steps.length) { end(); return; } show(); }
    function show() {
      var st = steps[i];
      tidy();
      if (rootName !== st.tab) showRoot(st.tab);
      if (st.prep) st.prep();
      was = null; tried = false;
      drawCard();
      root.setTimeout(guard(function () {
        if (!tourOn || steps[i] !== st) return;
        var el = parts(st)[0];
        if (el) {
          var r0 = el.getBoundingClientRect();
          if (r0.top < 60 || r0.bottom > root.innerHeight - 80) { try { el.scrollIntoView({ block: 'center' }); } catch (e) { el.scrollIntoView(); } }
        }
        place();
        if (live && st.watch) was = st.watch();
      }), 260);
    }
    /** The card's words for this step: the bar, the text, what to try, and on the last step the box. */
    function drawCard() {
      var st = steps[i], n = steps.length;
      bar.setAttribute('aria-valuenow', String(i + 1));
      bar.setAttribute('aria-label', 'Step ' + (i + 1) + ' of ' + n);
      fill.style.width = ((i + 1) / n * 100).toFixed(2) + '%';
      D.clear(content);
      card.setAttribute('aria-label', st.title);
      var words = h('div.tour-body', st.text.split('\n\n').map(function (t) { return h('p.tour-text', t); }));
      if (live && st.note) words.appendChild(h('p.tour-note', st.note));
      content.appendChild(words);
      tryLine = null;
      if (live && st.tryIt) {
        tryLine = h('p.tour-try', h('span.tour-try-mark', icon('check', 12)), h('span', st.tryIt));
        content.appendChild(tryLine);
      }
      if (i === n - 1) {
        var doneBox = h('input', { type: 'checkbox' });
        doneBox.checked = tourDone();
        doneBox.addEventListener('change', guard(function () { OWN.setMeta('tour_done', doneBox.checked ? '1' : ''); paintTourDone(); place(); }));
        content.appendChild(h('label.tour-ask.tour-done-ask', doneBox, h('span', 'I have finished the tour', h('small', 'The ? then moves into the three-stripe menu.'))));
      }
      content.appendChild(h('div.tour-buttons',
        h('button.btn.btn-quiet.tour-end', { type: 'button', onclick: guard(end) }, 'End tour'),
        i > 0 ? h('button.btn.btn-outline.tour-back', { type: 'button', onclick: guard(function () { go(-1); }) }, 'Back') : null,
        h('button.btn.btn-primary.tour-next', { type: 'button', onclick: guard(function () { go(1); }) }, i === n - 1 ? 'Done' : 'Next')));
      place();
    }
    function put(node, x, y, w, hgt) {
      node.style.left = Math.round(x) + 'px'; node.style.top = Math.round(y) + 'px';
      node.style.width = Math.max(0, Math.round(w)) + 'px'; node.style.height = Math.max(0, Math.round(hgt)) + 'px';
    }
    /** The ring, the arrow, the panes and the card, where the part is now. */
    function place() {
      if (!tourOn) return;
      var st = steps[i], r = placeOf(st);
      var W = root.innerWidth, H = root.innerHeight, pad = 5;
      ring.hidden = arrow.hidden = !r;
      layer.classList.toggle('is-plain', !r);
      lastAt = r ? [r.left, r.top, r.right, r.bottom, W, H].map(Math.round).join(',') : 'none,' + W + ',' + H;
      if (!r) {
        put(panes[0], 0, 0, W, H);
        [1, 2, 3, 4].forEach(function (k) { put(panes[k], 0, 0, 0, 0); });
        card.style.top = Math.max(12, (H - card.offsetHeight) / 2) + 'px';
        return;
      }
      var x0 = Math.max(4, r.left - pad), y0 = Math.max(4, r.top - pad), x1 = Math.min(W - 4, r.right + pad), y1 = Math.min(H - 4, r.bottom + pad);
      put(ring, x0, y0, x1 - x0, y1 - y0);
      put(panes[0], 0, 0, W, y0); put(panes[1], 0, y1, W, H - y1); put(panes[2], 0, y0, x0, y1 - y0); put(panes[3], x1, y0, W - x1, y1 - y0);
      if (live && st.tryIt) put(panes[4], 0, 0, 0, 0); else put(panes[4], x0, y0, x1 - x0, y1 - y0);
      // the card on the side with more room; the arrow between it and the part, pointing at it
      var cx = Math.min(W - 24, Math.max(24, (x0 + x1) / 2));
      var below = (y0 + y1) / 2 < H / 2;
      arrow.style.left = (cx - 14) + 'px';
      arrow.classList.toggle('is-down', !below);
      var ch = card.offsetHeight;
      if (below) {
        var at = Math.min(y1 + 4, H - ch - 40);
        arrow.style.top = at + 'px';
        card.style.top = (st.far ? Math.max(at + 24, H - ch - 12) : Math.min(at + 24, H - ch - 12)) + 'px';
      } else {
        var ab = Math.max(y0 - 24, ch + 36);
        arrow.style.top = ab + 'px';
        card.style.top = Math.max(12, ab - ch - 4) + 'px';
      }
    }
    // a few times a second: was it tried (the line on the card says so), and has the part moved or grown
    var timer = root.setInterval(guard(function () {
      if (!tourOn) return;
      var st = steps[i];
      if (tryLine && !tried && was !== null && st.watch && st.watch() !== was) { tried = true; tryLine.classList.add('is-done'); }
      var r = placeOf(st), W = root.innerWidth, H = root.innerHeight;
      var at = r ? [r.left, r.top, r.right, r.bottom, W, H].map(Math.round).join(',') : 'none,' + W + ',' + H;
      if (at !== lastAt) place();
    }), 250);
    var scrollWait = 0;
    function onScroll() {
      if (scrollWait) return;
      scrollWait = root.requestAnimationFrame(function () { scrollWait = 0; place(); });
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); return; }
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '')) return;   // typing, as a step asks
      if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1); }
    }
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('scroll', onScroll, true);
    root.addEventListener('resize', place);
    tourOn = { end: end };
    show();
  }

  // ---------------------------------------------------------------- choosing several papers
  // Hold a paper (in Paper search or on a shelf) to start choosing; then each tap adds or removes a paper, and the bar
  // on top deletes the chosen ones together. Back, the close button, or leaving the view stops choosing.

  var pick = null;   // { view, ids: { id: true }, n, label }
  var HOLD_MS = 480;

  function picking(view) { return !!pick && pick.view === view; }

  var DRAG_HOLD_MS = 260;
  var drag = null;

  /**
   * Makes a paper's node choosable: hold to start choosing (with it), tap while choosing to add or remove it.
   * While choosing, hold a chosen book (or keep holding after it was chosen) and drag to carry every chosen paper to another shelf.
   */
  /** Text selected on the page (to copy): a tap that ends a selection does not open or close a paper. */
  function textChosen() { var sel = root.getSelection && root.getSelection(); return !!(sel && String(sel).trim()); }
  function selecting(node, view) { return node.classList.contains('is-open') && !picking(view); }
  function choosable(node, id, view, open, shelf) {
    var timer = null, dragTimer = null, from = null, held = false, armed = false, moved = false;
    node.setAttribute('data-ref', String(id));
    if (picking(view) && pick.ids[id]) node.classList.add('is-picked');
    function cancel() { if (timer) { root.clearTimeout(timer); timer = null; } }
    function cancelArm() { if (dragTimer) { root.clearTimeout(dragTimer); dragTimer = null; } }
    function buzz() { if (root.navigator && root.navigator.vibrate) { try { root.navigator.vibrate(18); } catch (err) { /* no vibration */ } } }
    node.addEventListener('pointerdown', function (e) {
      held = false; armed = false; moved = false;
      if (e.inPreview) { from = null; cancel(); cancelArm(); return; }   // in the open paper's text: not a hold
      from = [e.clientX, e.clientY];
      cancel(); cancelArm();
      // an open paper: holding selects its text to copy (the phone's own selection), it does not choose the paper
      if (selecting(node, view)) return;
      if (picking(view)) {
        if (view.canMove && pick.ids[id]) dragTimer = root.setTimeout(guard(function () { dragTimer = null; armed = true; buzz(); }), DRAG_HOLD_MS);
        return;
      }
      timer = root.setTimeout(guard(function () {
        timer = null;
        held = true;
        buzz();
        startPick(view, id, shelf);
        if (view.canMove) armed = true;   // still holding: moving now carries the paper
      }), HOLD_MS);
    });
    node.addEventListener('pointermove', function (e) {
      var far = from && (Math.abs(e.clientX - from[0]) > 8 || Math.abs(e.clientY - from[1]) > 8);
      if (!far) return;
      if (armed && !drag && picking(view)) { moved = true; beginDrag(view, node, e); return; }
      cancel(); cancelArm();
    });
    // a held, armed book must not scroll the shelf under the finger
    node.addEventListener('touchmove', function (e) { if ((armed || drag) && e.cancelable) e.preventDefault(); }, { passive: false });
    function release() { cancel(); cancelArm(); armed = false; }
    node.addEventListener('pointerup', release);
    node.addEventListener('pointercancel', function () { release(); });
    node.addEventListener('pointerleave', function () { cancel(); cancelArm(); });
    // a computer has no long press: a right-click starts choosing, or chooses one more
    node.addEventListener('contextmenu', guard(function (e) {
      if (selecting(node, view)) return;
      e.preventDefault();
      if (held) return;   // a touch screen's long press also sends this
      cancel(); cancelArm();
      if (picking(view)) togglePick(id, shelf); else startPick(view, id, shelf);
    }));
    node.addEventListener('click', guard(function () {
      if (held) { held = false; return; }   // the click that ends the hold
      if (textChosen()) return;             // text was selected to copy: the paper stays as it is
      if (node.swipedAt && Date.now() - node.swipedAt < 500) return;   // the click that ends a swipe
      if (moved) { moved = false; return; } // the click that ends a drag
      if (picking(view)) { togglePick(id, shelf); return; }
      open();
    }));
    return node;
  }

  /** The shelf under a point and whether the chosen papers may be dropped on it. */
  function shelfAt(view, x, y) {
    var el = root.document.elementFromPoint(x, y);
    var node = el && el.closest ? el.closest('.shelf, .shelf-head') : null;
    if (!node || !view.el.contains(node) || !node.__shelf) return null;
    return node;
  }

  function dropTagOf(node) {
    var sh = node && node.__shelf;
    return sh && sh.dropTag !== undefined ? sh.dropTag : null;
  }

  function beginDrag(view, node, e) {
    var title = node.getAttribute('title') || '';
    var ghost = h('div.drag-ghost', h('span.drag-ghost-title', pick.n > 1 ? pick.n + ' papers' : title || '1 paper'));
    root.document.body.appendChild(ghost);
    view.el.classList.add('is-dragging');
    drag = { view: view, ghost: ghost, over: null, x: e.clientX, y: e.clientY, pid: e.pointerId, node: node, scroller: null };
    try { node.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    function mark(x, y) {
      var n = shelfAt(view, x, y);
      var tag = dropTagOf(n);
      var from = pick.from, ok = false;
      if (n && tag !== null) {
        // dropping onto the shelf every chosen paper already stands on does nothing
        ok = Object.keys(pick.ids).some(function (id) {
          if (tag === '') return !!from[id];
          var r = S.get(Number(id));
          return !!r && !(r.tags || []).some(function (t) { return U.fold(t) === U.fold(tag); });   // only where it changes something
        });
      }
      if (drag.over && drag.over !== n) drag.over.classList.remove('is-drop');
      drag.over = ok ? n : null;
      if (ok) n.classList.add('is-drop');
      ghost.classList.toggle('is-over', ok);
    }
    function place() { ghost.style.transform = 'translate(' + Math.round(drag.x + 10) + 'px,' + Math.round(drag.y - 28) + 'px)'; }
    function onMove(ev) { drag.x = ev.clientX; drag.y = ev.clientY; place(); mark(drag.x, drag.y); }
    function finish(ev, drop) {
      root.document.removeEventListener('pointermove', onMove, true);
      root.document.removeEventListener('pointerup', onUp, true);
      root.document.removeEventListener('pointercancel', onCancel, true);
      root.clearInterval(drag.scroller);
      var d = drag, target = d.over;
      drag = null;
      view.el.classList.remove('is-dragging');
      if (target) target.classList.remove('is-drop');
      if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
      try { node.releasePointerCapture(d.pid); } catch (err) { /* already released */ }
      if (drop && target) dropPicked(view, dropTagOf(target));
    }
    function onUp(ev) { finish(ev, true); }
    function onCancel(ev) { finish(ev, false); }
    root.document.addEventListener('pointermove', onMove, true);
    root.document.addEventListener('pointerup', onUp, true);
    root.document.addEventListener('pointercancel', onCancel, true);
    // the bookcase scrolls up and down while a paper is carried near its top or bottom
    drag.scroller = root.setInterval(function () {
      var r = view.body.getBoundingClientRect(), edge = 70, step = 0;
      if (drag.y < r.top + edge) step = -Math.ceil((r.top + edge - drag.y) / 5);
      else if (drag.y > r.bottom - edge) step = Math.ceil((drag.y - (r.bottom - edge)) / 5);
      if (step) { view.body.scrollTop += step; mark(drag.x, drag.y); }
    }, 16);
    place();
    mark(drag.x, drag.y);
  }

  /** Puts the chosen papers on a shelf (a tag), taking them off the shelf each was chosen on; '' only takes them off. Can be undone. */
  function dropPicked(view, tag) {
    var ids = Object.keys(pick.ids).map(Number), from = pick.from, before = {}, changed = 0;
    ids.forEach(function (id) {
      var ref = S.get(id);
      if (!ref) return;
      var old = (ref.tags || []).slice();
      var tags = tag === '' ? old.filter(function (t) { return !from[id] || U.fold(t) !== U.fold(from[id]); }) : G.move(old, from[id], tag);
      if (tags.join('\n') === old.join('\n')) return;
      before[id] = old;
      ref.tags = tags;
      S.update(id, ref);
      changed++;
    });
    endPick();
    refreshLibrary(false);
    if (roots.folders && roots.folders.render) roots.folders.render();
    var what = tag === '' ? 'taken off their shelf' : 'moved to \u201c' + tag + '\u201d';
    if (!changed) { D.toast('Nothing to move'); return; }
    D.toast(plural(changed, 'paper') + ' ' + what, 'Undo', guard(function () {
      Object.keys(before).forEach(function (id) { var r = S.get(Number(id)); if (r) { r.tags = before[id]; S.update(Number(id), r); } });
      refreshLibrary(false);
      if (roots.folders && roots.folders.render) roots.folders.render();
    }));
  }

  function startPick(view, id, from) {
    if (pick) endPick();
    var label = h('span.pick-count');
    pick = { view: view, ids: {}, from: {}, n: 0, label: label };
    var all = view.allIds ? h('button.btn.btn-quiet.pick-all', { type: 'button', onclick: guard(function () {
      view.allIds().forEach(function (x) { setPicked(x, true); });
      showCount();
    }) }, 'Select all') : null;
    pick.bar = h('div.pick-bar', { role: 'toolbar', 'aria-label': 'Chosen papers' },
      D.iconButton('close', 'Stop choosing', guard(endPick)),
      label, all,
      // two chosen, a preprint and a paper that is not: joined as one
      pick.join = h('button.btn.btn-quiet.pick-join', { type: 'button', hidden: true, onclick: guard(joinPicked) }, icon('merge', 20), h('span', 'Join')),
      h('button.btn.btn-quiet.pick-delete', { type: 'button', onclick: guard(deletePicked) }, icon('trash', 20), h('span', 'Delete')));
    view.el.appendChild(pick.bar);
    view.el.classList.add('is-picking');
    if (view.canMove && S.getMeta('drag_hint', '') !== '1') { S.setMeta('drag_hint', '1'); D.toast('Drag a chosen paper onto a label, or tap Edit to change its keywords.'); }
    pick.from[id] = from;
    setPicked(id, true);
    showCount();
  }

  function setPicked(id, on) {
    if (!pick || !!pick.ids[id] === on) return;
    if (on) { pick.ids[id] = true; pick.n++; } else { delete pick.ids[id]; pick.n--; }
    var nodes = pick.view.el.querySelectorAll('[data-ref="' + id + '"]');   // a paper can stand on several shelves
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.toggle('is-picked', on);
  }

  function togglePick(id, from) {
    if (!pick.ids[id]) pick.from[id] = from;
    setPicked(id, !pick.ids[id]);
    if (!pick.n) { endPick(); return; }
    showCount();
  }

  function showCount() {
    pick.label.textContent = pick.n + ' selected';
    if (pick.join) pick.join.hidden = !joinPair();
  }
  /** The two chosen papers when one is a preprint and the other is not (the preprint second), else null. */
  function joinPair() {
    if (!pick || pick.n !== 2 || demo) return null;
    var refs = Object.keys(pick.ids).map(function (id) { return S.get(Number(id)); });
    if (!refs[0] || !refs[1]) return null;
    var a = S.isPreprint(refs[0]), b = S.isPreprint(refs[1]);
    if (a === b) return null;
    return a ? [refs[1], refs[0]] : refs;
  }
  function joinPicked() {
    var pair = joinPair();
    if (!pair) return;
    D.dialog({ title: 'Join these two?', confirm: 'Join', cancel: 'Cancel',
      body: 'The preprint joins the journal version: one paper, with the keywords, notes and PDF of both.',
      onConfirm: guard(function () {
        var kept = S.joinTwo(pair[0].id, pair[1].id);
        endPick();
        refreshLibrary(false);
        if (roots.folders && roots.folders.render) roots.folders.render();
        D.toast(kept !== null ? 'Joined as one paper' : 'These two could not be joined');
      }) });
  }

  function endPick() {
    if (!pick) return;
    var p = pick;
    pick = null;
    if (p.bar.parentNode) p.bar.parentNode.removeChild(p.bar);
    p.view.el.classList.remove('is-picking');
    var nodes = p.view.el.querySelectorAll('.is-picked');
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.remove('is-picked');
  }

  /** Share (publicly, to your followers) and Send privately (to one person, in your messages), each with a short note if you like. */
  // where people get Tesseract: the Android app (the newest release) and the web version
  var GET_ANDROID = 'https://github.com/sourena-s/Tesseract/releases/latest';
  var GET_WEB = 'https://sourena-s.github.io/Tesseract/app/';
  /** A paper as a message for any app (WhatsApp, email...): who shares it, the paper and its link, and how to join. */
  /**
   * The text sent with a paper to another app: who shared it (your first name), the paper's full reference and link,
   * what Tesseract is, and where to get it.
   */
  function shareMessage(r) {
    var name = TESS.people && TESS.people.myName ? TESS.people.myName() : '';
    var first = String(name || '').trim().split(/\s+/)[0] || '';
    var url = M.bestUrl(r), cite = M.formatCitation ? M.formatCitation(r) : (r.title || 'Untitled');
    return [(first || 'Someone') + ' shared this publication with you from their personal Tesseract library:', '',
      url || null, url ? '' : null,
      cite, '',
      '---', '',
      'Tesseract is an open-source scientific literature organiser designed to help you collect, organise, and keep track of research publications.', '',
      'Configure it to automatically scan the literature regularly and find publications highly relevant to your research. You can also share publications with your team more easily.', '',
      '- Android app: ' + GET_ANDROID, '',
      '- Web app (for iPhone and desktop): ' + GET_WEB].filter(function (x) { return x !== null; }).join('\n');
  }
  // ---------------------------------------------------------------- shared publicly: kept a week
  // A paper you share publicly stays in your Personal library for a week after (your followers may ask about it): it
  // cannot be removed until then. Kept on this phone as { paper key: when shared }.
  var SHARE_HOLD_MS = 7 * 86400000;
  function shareKey(r) { return r && r.doi ? 'doi:' + String(r.doi).toLowerCase() : r && r.pmid ? 'pmid:' + r.pmid : ''; }
  function publicShares() { try { var o = JSON.parse(S.getMeta('public_shares', '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function noteShared(r) {
    var k = shareKey(r);
    if (!k) return;
    var o = publicShares(), now = Date.now();
    Object.keys(o).forEach(function (x) { if (now - o[x] > SHARE_HOLD_MS) delete o[x]; });   // past their week: forgotten
    o[k] = now;
    S.setMeta('public_shares', JSON.stringify(o));
  }
  // ---- a paper removed from your Personal library goes to low priority in the Public library (when it comes there)
  // Kept on this phone as { doi:..., pmid:..., t:title: when }.
  function refKeys(r) {
    var out = [];
    if (r && r.doi) out.push('doi:' + String(U.cleanDoi(r.doi) || r.doi).toLowerCase());
    if (r && r.pmid) out.push('pmid:' + r.pmid);
    if (r && r.title && String(r.title).length >= 12) out.push('t:' + U.titleKey(r.title));
    return out;
  }
  var removedMemo = null;
  function removedLow() {
    var raw = S.getMeta('public_low_refs', '{}');
    if (removedMemo && removedMemo.raw === raw) return removedMemo.o;
    var o;
    try { o = JSON.parse(raw); if (!o || typeof o !== 'object') o = {}; } catch (e) { o = {}; }
    removedMemo = { raw: raw, o: o };
    return o;
  }
  /** Papers about to leave the Personal library: marked low priority for the Public library. */
  function lowerInPublic(refs) {
    var o = JSON.parse(JSON.stringify(removedLow())), now = Date.now();
    refs.forEach(function (r) { refKeys(r).forEach(function (k) { o[k] = now; }); });
    var keys = Object.keys(o);
    if (keys.length > 6000) keys.sort(function (a, b) { return o[a] - o[b]; }).slice(0, keys.length - 6000).forEach(function (k) { delete o[k]; });
    S.setMeta('public_low_refs', JSON.stringify(o));
  }
  function wasRemoved(r) { var o = removedLow(); return refKeys(r).some(function (k) { return !!o[k]; }); }
  function forgetRemoved(r) {
    var o = JSON.parse(JSON.stringify(removedLow())), ch = false;
    refKeys(r).forEach(function (k) { if (o[k]) { delete o[k]; ch = true; } });
    if (ch) S.setMeta('public_low_refs', JSON.stringify(o));
  }
  /** Until when a paper is held (shared publicly in the last week): a Date, or null when it can be removed. */
  function heldUntil(r) {
    var at = publicShares()[shareKey(r)];
    return at && Date.now() - at < SHARE_HOLD_MS ? new Date(at + SHARE_HOLD_MS) : null;
  }
  function heldText(until) { return 'You shared it publicly: it stays in your library until ' + until.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + '.'; }
  /** Share publicly, and remember it (the paper is then kept a week). */
  function sharePublicly(refs, note) { TESS.people.askShare(refs, note, function (r) { noteShared(r); }); }

  /** Sharing and sending go through the (optional) network: when not a member yet, say so and offer the way there. */
  function needNetwork(publicly) {
    if (demo) { D.toast('Sending and sharing are off during the tour'); return true; }
    if (TESS.people && TESS.people.canShare()) return false;
    D.dialog({ title: publicly ? 'Share needs the network' : 'Sending needs the network',
      body: 'Sharing and sending papers go through the Tesseract network, which is optional. Join it in My network with your email address; then these work.',
      confirm: 'Open My network', cancel: 'Not now', onConfirm: guard(function () { endPick(); showRoot('network'); }) });
    return true;
  }

  function deletePicked() {
    if (!pick || !pick.n) return;
    var ids = Object.keys(pick.ids).map(Number);
    // papers shared publicly in the last week stay
    var held = ids.filter(function (id) { return heldUntil(S.get(id)); });
    if (held.length) {
      ids = ids.filter(function (id) { return held.indexOf(id) < 0; });
      D.toast(held.length === 1 && !ids.length ? heldText(heldUntil(S.get(held[0]))) : plural(held.length, 'paper') + ' you shared publicly this week ' + (held.length === 1 ? 'stays' : 'stay') + ' in your library.');
      if (!ids.length) return;
    }
    var pdfs = ids.filter(function (id) { var r = S.get(id); return r && r.pdf; }).length;
    var what = ids.length === 1 ? 'this reference' : 'these ' + ids.length + ' references';
    D.dialog({
      title: 'Delete ' + plural(ids.length, 'reference') + '?', danger: true, confirm: 'Delete',
      body: 'Tesseract removes ' + what + (pdfs ? ' and ' + (pdfs === 1 ? 'its PDF' : plural(pdfs, 'PDF')) : '') + ' from this phone. This cannot be undone.',
      onConfirm: guard(function () {
        lowerInPublic(ids.map(function (id) { return S.get(id); }).filter(Boolean));
        ids.forEach(function (id) {
          var file = S.remove(id);
          if (file) bridge.deleteFile(file);
        });
        endPick();
        refreshLibrary(false);
        if (roots.folders && roots.folders.render) roots.folders.render();
        syncTabs();
        D.toast(plural(ids.length, 'reference') + ' deleted');
      })
    });
  }


  /**
   * A box being typed in (or a list opened in place) stays in sight above the phone's keyboard: scrolled to the middle
   * of what is left of the screen once the keyboard is up (the page shrinks for it: adjustResize), and at once.
   */
  function keepAboveKeyboard(el) {
    function show() { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } }
    root.setTimeout(show, 60);
    root.setTimeout(show, 380);   // after the keyboard has come up
    if (root.visualViewport) {
      var once = function () { root.visualViewport.removeEventListener('resize', once); root.setTimeout(show, 60); };
      root.visualViewport.addEventListener('resize', once);
      root.setTimeout(function () { root.visualViewport.removeEventListener('resize', once); }, 1500);
    }
  }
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

  // =====================================================================
  // Import papers: links or DOIs pasted as text, or a folder of PDFs; each found paper is ticked to add
  // =====================================================================

  /** DOIs and PubMed IDs in pasted text: DOIs and doi.org links, publisher pages that carry the DOI, PubMed, arXiv, Nature. */
  function idsFromText(text) {
    var dois = [], pmids = [], misses = [];
    String(text || '').split(/[\s<>"]+/).forEach(function (t) {
      t = t.replace(/^[(\[{'`]+|[)\]}'`.,;:]+$/g, '');
      if (!t) return;
      var m;
      if ((m = /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i.exec(t)) || (m = /^arxiv:\s*(\d{4}\.\d{4,5})/i.exec(t))) { dois.push('10.48550/arxiv.' + m[1]); return; }
      if ((m = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d{4,9})/i.exec(t)) || (m = /^pmid:?(\d{4,9})$/i.exec(t))) { pmids.push(m[1]); return; }
      var d = U.cleanDoi(t);
      if (d) {
        // bioRxiv and medRxiv links carry the version and the page after the DOI
        if (/^10\.1101\//.test(d)) d = d.replace(/v\d+(?:[./].*)?$/i, '').replace(/\.(?:full|abstract|pdf).*$/i, '');
        dois.push(d.replace(/\.(?:pdf|full|abstract)$/i, ''));
        return;
      }
      if ((m = /nature\.com\/articles\/([a-z0-9][a-z0-9.-]+)/i.exec(t))) { dois.push('10.1038/' + m[1].replace(/\.pdf$/i, '')); return; }
      if (/^https?:\/\//i.test(t)) misses.push(t);
    });
    return { dois: U.uniq(dois.map(function (x) { return x.toLowerCase(); })), pmids: U.uniq(pmids), misses: U.uniq(misses) };
  }

  var importScreen = null;   // the open Import papers screen, for the folder events

  function openImportPapers() {
    var area = h('textarea.input.import-area', { rows: '7', 'aria-label': 'Links or DOIs', placeholder: 'Paste links to papers (any publisher, PubMed, bioRxiv, arXiv) or DOIs, one or many' });
    var status = h('p.import-status');
    var find = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
      var ids = idsFromText(area.value);
      var n = ids.dois.length + ids.pmids.length;
      if (!n) { D.toast(ids.misses.length ? 'No DOI could be read from those links. Paste the DOI itself, or the PubMed link.' : 'Paste at least one link or DOI'); return; }
      openPickList('Papers found', null, 'Looking up ' + plural(n, 'paper') + '\u2026', function (cb) {
        L.resolve(ids, null, function (results) {
          var refs = results.filter(function (x) { return x.ref; }).map(function (x) { return x.ref; });
          var dup = S.checkDuplicates(refs);
          refs.forEach(function (r, i) { r._inLibrary = dup[i]; });
          var failed = results.filter(function (x) { return !x.ref; }).length;
          cb({ results: refs, failed: failed, misses: ids.misses.length, note: 'None of these could be found: check the internet connection and the links.' });
        });
      }, function (res) {
        var parts = [plural(res.results.length, 'paper') + ' found. Untick any you do not want, then add.'];
        if (res.failed) parts.push(plural(res.failed, 'DOI') + ' could not be looked up.');
        if (res.misses) parts.push(plural(res.misses, 'link') + ' had no DOI in it: paste the DOI instead.');
        return parts.join(' ');
      }, { preselect: true });
    }) }, icon('search', 18), 'Find these papers');
    var folder = h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(function () {
      if (!bridge.pickPdfFolder) { D.toast('This version cannot read folders.'); return; }
      status.textContent = '';
      bridge.pickPdfFolder();
    }) }, icon('file', 18), WEB ? 'Choose PDFs or a folder of them' : 'Choose a folder of PDFs');
    var form = h('div.form',
      h('p.form-lead', 'Paste links or DOIs, then tick which to add.'),
      h('label.field', area), find,
      h('h2.form-section', 'From a folder'),
      h('p.form-lead', WEB ? 'Each PDF is looked up (up to 100 MB each); tick which to add.' : 'Each PDF is looked up (up to 100 MB each, subfolders too); tick which to add.'),
      folder, status,
      h('h2.form-section', 'From a file'),
      h('p.form-lead', 'A backup or profile (.zip or .json). Adds what is missing; nothing is overwritten.'),
      h('button.btn.btn-outline.btn-block.import-profile', { type: 'button', onclick: guard(function () { bridge.pickRestore(); }) }, icon('shelf', 18), 'Choose a file'),
      bridge.pickPdfsBack ? [h('h2.form-section', 'PDFs for your papers'),
        h('p.form-lead', 'Papers without a PDF get the file of the same name.'),
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(function () { pickPdfsBack(missingPdfs(null)); }) }, icon('file', 18), 'Choose a folder')] : null);
    var v = frame('Import', null, form);
    v.status = status;
    importScreen = v;
    v.onClose = function () { if (importScreen === v) importScreen = null; };
    push(v);
    root.setTimeout(function () { area.focus(); }, 80);
  }

  function folderProgress(ev) {
    var text = 'Reading PDF ' + (ev.done + 1) + ' of ' + ev.total + (ev.name ? ': ' + ev.name : '');
    if (importScreen && importScreen.status) importScreen.status.textContent = text;
    else if (!ev.done) D.toast('Reading the PDFs in the folder\u2026');
  }

  /** Which paper a PDF from a folder is: by its DOI, else by the title it carries or its file name (OpenAlex). */
  function identify(item, cb) {
    var doi = U.cleanDoi(item.doi || '');
    if (doi) { L.lookupDoi(doi, function (err, ref) { if (!err && ref) cb(M.normalizeRef(ref), true); else byTitle(); }); return; }
    byTitle();
    function byTitle() {
      var q = (item.title && item.title.length > 12 ? item.title : String(item.name || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ')).trim();
      if (q.length < 12 || /^\d+$/.test(q)) { cb(null, false); return; }
      L.get('https://api.openalex.org/works?per-page=1&search=' + encodeURIComponent(q.slice(0, 200)), 'application/json', function (ev) {
        try {
          var w = ev.status === 200 ? JSON.parse(ev.body).results[0] : null;
          if (!w) { cb(null, false); return; }
          var r = O.oaToRef(w);
          cb(r, false);
        } catch (e) { cb(null, false); }
      });
    }
  }

  function folderPdfs(ev) {
    var items = ev.items || [];
    if (importScreen && importScreen.status) importScreen.status.textContent = '';
    if (!items.length) { D.toast(ev.skipped ? 'No PDFs under 100 MB in that folder.' : 'No PDFs in that folder.'); return; }
    var kept = {};
    openPickList('PDFs in the folder', null, 'Finding ' + plural(items.length, 'paper') + '\u2026', function (cb) {
      var out = [], i = 0;
      (function next() {
        if (i >= items.length) {
          var dup = S.checkDuplicates(out);
          out.forEach(function (r, k) { r._inLibrary = dup[k]; });
          cb({ results: out, note: 'None of these PDFs could be identified.' });
          return;
        }
        var it = items[i++];
        identify(it, guard(function (ref, sure) {
          var r = ref || M.normalizeRef({ type: 'article', title: String(it.name || 'Untitled').replace(/\.pdf$/i, '') });
          r._file = it.file || '';
          r._fileName = it.name || '';
          r._size = it.size || 0;
          r._unsure = !sure;
          r._from = it.name + (ref ? (sure ? '' : ' \u2013 matched by title, check it') : ' \u2013 not identified');
          out.push(r);
          next();
        }));
      })();
    }, function (res) {
      return plural(res.results.length, 'PDF') + ' read' + (ev.skipped ? ' (' + plural(ev.skipped, 'file') + ' skipped: over 100 MB or unreadable)' : '') +
        '. Papers matched by title are not ticked: check them first.';
    }, {
      preselect: true,
      onAdd: function (ref, id) {
        if (!ref._file || !id) return;
        var cur = S.get(id);
        if (cur && !cur.pdf) { S.setPdf(id, ref._file, ref._fileName, ref._size); kept[ref._file] = 1; }
      },
      onClose: function (rows) {
        rows.forEach(function (x) { if (x.ref._file && !kept[x.ref._file]) bridge.deleteFile(x.ref._file); });
      }
    });
  }

  function tagSuggestions(ref) {
    var mine = ref && ref.tags ? ref.tags.slice() : [];
    S.tagCounts().forEach(function (t) { if (mine.map(U.fold).indexOf(U.fold(t.tag)) < 0) mine.push(t.tag); });
    return mine.slice(0, 12);
  }

  /**
   * One author's papers, newest first. The person is identified through the paper the name was tapped on, so
   * other people with the same name are left out; without that, people with the name are offered to choose from.
   */
  function openAuthor(name, ref) {
    var b = D.busy('Finding ' + displayName(name) + '\u2026');
    O.resolveAuthor(ref || null, name, guard(function (res) {
      b.close();
      if (res.error) { D.dialog({ title: 'Author not found', body: res.error, cancel: 'Close' }); return; }
      if (res.author) { openPerson(res.author, ref); return; }
      if (!res.candidates.length) { D.dialog({ title: 'Author not found', body: 'OpenAlex knows nobody called ' + displayName(name) + '.', cancel: 'Close' }); return; }
      D.actionSheet('Which ' + displayName(name) + '?', res.candidates.map(function (a) {
        return { icon: 'person', label: a.name, hint: [a.institution, a.works ? plural(a.works, 'paper') : '', a.topics.slice(0, 2).join(', ')].filter(function (x) { return x; }).join(' \u2013 '),
          action: guard(function () { openPerson(a, ref); }) };
      }));
    }));
  }

  /** keywords: show only the papers mentioning any of them (with a way to see everything). */
  function openPerson(author, ref, keywords) {
    keywords = keywords || [];
    var card = null;
    var view = openPickList(author.name, null,
      'Finding papers by ' + author.name + '\u2026',
      function (cb) {
        O.authorWorks(author.id, function (res) {
          cb(res);
          if (card && res && res.results) card.works(res.results);
        }, keywords);
      },
      function (res) {
        return plural(res.results.length, 'paper') + (keywords.length ? ' mentioning ' + keywords.join(' or ') : '') + ', newest first. ' + (res.note || '');
      });
    // profile first: portrait, who they are, Read and Follow; then their papers
    var readBtn = followButton(function (kw, senior) { return O.authorFollow(author, kw, senior); }, tagSuggestions(ref), keywords);
    readBtn.classList.remove('btn-quiet');
    readBtn.classList.add('btn-outline');
    var about = [author.institution, author.orcid ? 'ORCID ' + author.orcid : '', author.topics.join(', ')].filter(function (x) { return x; });
    card = TESS.people ? TESS.people.authorCard(author, readBtn, about.join(' \u2013 ')) : null;
    var head = h('div.person-head',
      card ? card.node : [about.length ? h('p.person', about.join(' \u2013 ')) : null, readBtn],
      keywords.length ? h('button.btn.btn-quiet.person-all', { type: 'button', onclick: guard(function () { pop(); openPerson(author, ref, []); }) },
        'Show all ' + (author.works ? author.works + ' ' : '') + 'papers') : null,
      h('h2.section-title.papers-title', 'Papers'));
    view.body.insertBefore(head, view.body.firstChild);
  }


  /** What a paper cites, or what cites it. */
  function openCitations(ref, which) {
    openPickList(which === 'citations' ? 'Cited by' : 'References', null,
      which === 'citations' ? 'Finding papers that cite this one\u2026' : 'Finding the papers it cites\u2026',
      function (cb) { O.citations(ref, which, cb); },
      function (res) {
        var have = res.results.filter(function (r) { return r._inLibrary !== null; }).length;
        return plural(res.results.length, 'paper') + (which === 'citations' ? ' cite this one, newest first' : ' in its reference list') +
          (have ? ', ' + have + ' already in your library' : '') + '. ' + (res.note || '');
      });
  }

  // =====================================================================
  // Downloading PDFs
  // =====================================================================

  var downloads = {}, dlSeq = 0;

  function folderInfo() {
    try { return JSON.parse(bridge.folderInfo()); } catch (e) { return { label: 'Download/Tesseract/pdf', custom: false }; }
  }

  /** The first time, say where downloads go and let the user pick another folder. */
  function ensureFolder(then) {
    if (S.getMeta('folder_asked', '') === '1') {
      if (folderInfo().needsPermission) bridge.requestStorage();
      then();
      return;
    }
    var info = folderInfo();
    D.dialog({
      title: 'Where should PDFs go?',
      body: 'Downloaded PDFs are attached to their reference and a copy is saved in ' + info.label + '. You can change this any time in Export and settings.',
      confirm: 'Use ' + info.label, cancel: 'Choose a folder',
      onConfirm: guard(function () {
        S.setMeta('folder_asked', '1');
        if (folderInfo().needsPermission) bridge.requestStorage();
        then();
      }),
      onCancel: guard(function () {
        S.setMeta('folder_asked', '1');
        pendingAfterFolder = then;
        bridge.pickFolder();
      })
    });
  }
  var pendingAfterFolder = null;

  /** Opens the paper's PDF; when the file is gone, forgets it and looks for the PDF again. */
  function openOrRefind(id) {
    var r = S.get(id);
    if (!r) return;
    var res = JSON.parse(bridge.openPdf(r.pdf, M.pdfDisplayName(r)));
    if (!res.error) return;
    S.setPdf(id, '', '', 0);
    refreshPrivate();
    if (r.doi || r.pmid || r.pmcid || r.url) { D.toast('The PDF was not on this phone any more. Looking for it again\u2026'); getPdf(id, []); }
    else D.toast('The PDF was not on this phone any more. Attach it again from the paper\u2019s menu.');
  }

  // PDFs being fetched in the background, by paper id: { text }. Their PDF buttons say so; the app stays usable.
  var pdfJobs = {};
  function pdfStatus(id, text) {
    if (text) pdfJobs[id] = { text: text, pct: -1 }; else delete pdfJobs[id];
    swapPdfButton(id);
  }
  /** How far a download has come: fills the PDF button in place. */
  function pdfProgress(ev) {
    var d = downloads[ev.token];
    if (!d || !pdfJobs[d.id]) return;
    var pct = ev.total > 0 ? Math.max(1, Math.min(100, Math.round(100 * ev.done / ev.total))) : -1;
    pdfJobs[d.id].pct = pct;
    var nodes = doc.querySelectorAll('.pcard[data-ref="' + d.id + '"] .pcard-pdf.is-busy');
    for (var i = 0; i < nodes.length; i++) {
      if (pct < 0) continue;
      nodes[i].classList.add('has-pct');
      nodes[i].style.setProperty('--p', pct + '%');
      var t = nodes[i].querySelector('.pdf-bar-text');
      if (t) t.textContent = 'PDF ' + pct + '%';
    }
  }
  /** Redraws a paper's PDF button in place, so an open paper stays open. */
  function swapPdfButton(id) {
    var r = S.get(id);
    var nodes = doc.querySelectorAll('.pcard[data-ref="' + id + '"] .pcard-pdf');
    for (var i = 0; i < nodes.length && r; i++) nodes[i].parentNode.replaceChild(pdfTag(r), nodes[i]);
  }
  /** Stands in for the old blocking progress window: the same set/close, shown on the paper's PDF button instead. */
  function backgroundBusy(id) {
    pdfStatus(id, 'Finding PDF\u2026');
    return { set: function (t) { pdfStatus(id, /browser/.test(t) ? 'Checking\u2026' : 'Downloading\u2026'); }, close: function () { pdfStatus(id, null); } };
  }

  var WEB = false;   // running as a web page (iPhone, any browser): no PDFs are kept; they open online

  /** On the web: the free copy opens in a new tab. The tab is opened at once (browsers block it later), then sent on. */
  function openPdfOnline(ref, hints) {
    var tab = root.open('', '_blank');
    if (tab) { try { tab.document.title = 'Finding the PDF\u2026'; tab.document.body.innerHTML = '<p style="font:16px system-ui;padding:24px;color:#888">Finding a free copy\u2026</p>'; } catch (e) { /* cross-origin */ } }
    ref._pdf = hints || [];
    O.findPdf(ref, guard(function (urls) {
      var url = urls[0] || M.bestUrl(ref);
      if (!url) { if (tab) tab.close(); D.toast('No free copy was found, and there is no article page to open.'); return; }
      if (tab) {
        if (!urls.length) D.toast('No free PDF was found; opening the article page.');
        tab.location.href = url;
      } else {
        // no tab was allowed: a tap opens it (a tap may open a page where a delayed opening is blocked)
        D.toast(urls.length ? 'A free copy was found.' : 'No free PDF was found; the article page is ready.', 'Open', function () { root.open(url, '_blank', 'noopener'); });
      }
    }));
  }

  function getPdf(id, hints) {
    var ref = S.get(id);
    if (!ref) return;
    if (WEB) { openPdfOnline(ref, hints); return; }
    if (pdfJobs[id]) return;
    ensureFolder(guard(function () {
      ref._pdf = hints || [];
      var b = backgroundBusy(id);   // the PDF button shows how far it has come
      O.findPdf(ref, guard(function (urls) {
        if (!urls.length) {
          b.close();
          noPdf(ref, 'No free copy of this article was found.');
          return;
        }
        b.set('Downloading the PDF\u2026');
        var token = 'd' + (++dlSeq);
        downloads[token] = { id: id, busy: b, timer: root.setTimeout(function () {
          if (!downloads[token]) return;
          delete downloads[token];
          b.close();
          noPdf(ref, 'The download took too long.');
        }, 240000) };
        bridge.downloadPdf(token, JSON.stringify(urls), M.pdfDisplayName(ref));
      }));
    }));
  }

  /** The PDF could not be fetched: a note at the bottom (the app stays usable), with the article page one tap away. */
  function noPdf(ref, why) {
    var url = M.bestUrl(ref);
    var t = String(ref.title || 'this paper');
    if (t.length > 50) t = t.slice(0, 48) + '\u2026';
    if (url) D.toast('No PDF for \u201c' + t + '\u201d. ' + why, 'Article page', guard(function () { bridge.openUrl(url); }));
    else D.toast('No PDF for \u201c' + t + '\u201d. ' + why);
  }

  function downloaded(ev) {
    var job = downloads[ev.token];
    if (!job) { if (ev.ok) bridge.deleteFile(ev.file); return; }
    if (!ev.ok && ev.checkUrl && !job.viaBrowser) {
      // the site wants a browser check (bioRxiv, medRxiv): fetch it through the in-app browser
      job.viaBrowser = true;
      job.busy.set('The site asks for a browser check\u2026');
      root.clearTimeout(job.timer);
      job.timer = root.setTimeout(function () {
        if (!downloads[ev.token]) return;
        delete downloads[ev.token];
        job.busy.close();
      }, 300000);
      var r0 = S.get(job.id);
      bridge.fetchInBrowser(ev.token, ev.checkUrl, r0 ? M.pdfDisplayName(r0) : 'article.pdf');
      return;
    }
    delete downloads[ev.token];
    root.clearTimeout(job.timer);
    job.busy.close();
    var ref = S.get(job.id);
    if (!ev.ok || !ref) {
      if (ev.ok) bridge.deleteFile(ev.file);
      if (ref) noPdf(ref, ev.message || 'The download failed.');
      return;
    }
    var old = S.setPdf(job.id, ev.file, M.pdfDisplayName(ref), ev.size || 0);
    if (old) bridge.deleteFile(old);
    refreshLibrary(false);
    swapPdfButton(job.id);
    var cur = top();
    if (cur && cur.refId === job.id && cur.onShow) cur.onShow();
    var msg = ev.savedTo ? 'PDF attached and saved to ' + ev.savedTo : 'PDF attached. ' + (ev.saveProblem || '');
    if (T.configured() && !(T.settings().auto)) D.toast(msg, 'Summarize', guard(function () { openSummary(job.id); }));
    else D.toast(msg);
    autoSuggest(job.id);
  }

  /**
   * The OpenAlex key: OpenAlex answers without one only a few times a day; a free key (openalex.org, Settings, API)
   * gives ten times more. Saving checks the key with OpenAlex and shows what is left of the day.
   */
  function openOpenAlexKey(onDone) {
    var input = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Paste your key here', 'aria-label': 'OpenAlex API key' });
    input.value = S.getMeta('openalex_key', '');
    var status = h('p.form-lead.oa-status');
    function check(key) {
      D.clear(status);
      status.appendChild(h('span', 'Checking with OpenAlex\u2026'));
      L.get('https://api.openalex.org/rate-limit?api_key=' + encodeURIComponent(key), 'application/json', guard(function (ev) {
        D.clear(status);
        var r = null;
        try { r = ev.status === 200 ? JSON.parse(ev.body).rate_limit : null; } catch (e) { r = null; }
        if (!r) { status.appendChild(h('span.is-warn', ev.status === 401 || ev.status === 403 ? 'OpenAlex does not know this key. Check that it is copied whole, and that the activation email was opened.' : 'OpenAlex could not be reached to check the key.')); return; }
        var left = Number(r.daily_remaining_usd), all = Number(r.daily_budget_usd);
        status.appendChild(h('span', 'Key works. Left today: ' + (isNaN(left) ? '?' : Math.round(left * 100) + '%') + (isNaN(all) || isNaN(left) || !all ? '' : ' of the daily allowance') + '.'));
      }));
    }
    var view = frame('OpenAlex key', null, h('div.form',
      h('p.form-lead', 'New papers from the authors and journals you read, citation lists and author searches come from OpenAlex. Without a key it answers only a few times a day; with a free key, ten times more.'),
      h('ol.oa-steps',
        h('li', 'Open openalex.org and make a free account (about 30 seconds).'),
        h('li', 'In Settings, API, copy your key.'),
        h('li', 'Paste it below and save.')),
      h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(function () { bridge.openUrl('https://openalex.org/settings/api'); }) }, icon('open', 18), 'Get a free key at openalex.org'),
      h('label.field', h('span.field-label', 'Your OpenAlex key'), input),
      status),
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        var k = input.value.trim();
        S.setMeta('openalex_key', k);
        if (onDone) onDone();
        if (!k) { pop(); return; }
        check(k);
        feedNow('after you added an OpenAlex key');
      }) }, 'Save'));
    if (input.value) check(input.value);
    push(view);
  }

  /** OpenAlex said the day's allowance is used up: say so, and offer the key. */
  var quotaToldAt = 0;
  function quotaReached() {
    if (Date.now() - quotaToldAt < 60000) return;
    quotaToldAt = Date.now();
    var hasKey = !!S.getMeta('openalex_key', '');
    D.toast(hasKey ? 'OpenAlex\u2019s daily allowance for your key is used up; it renews at midnight UTC.'
      : 'OpenAlex\u2019s daily allowance without a key is used up. A free key gives ten times more.', hasKey ? null : 'Add key', hasKey ? null : guard(openOpenAlexKey));
  }

  function openDownloadSettings() {
    var info = folderInfo();
    var email = h('input.input', { type: 'email', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'you@example.org', 'aria-label': 'Email for Unpaywall' });
    email.value = S.getMeta('unpaywall_email', '');
    var view = frame('Downloads', null, h('div.form',
      h('h2.form-section', 'Save folder'),
      h('p.form-lead', 'Downloaded PDFs are attached to their reference and a copy is saved in ', h('b', info.label), '.'),
      h('div.stack-inline',
        h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { S.setMeta('folder_asked', '1'); bridge.pickFolder(); }) }, 'Choose another folder'),
        info.custom ? h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.resetFolder(); pop(); openDownloadSettings(); D.toast('Saving to Download/Tesseract'); }) }, 'Use Download/Tesseract') : null),
      h('h2.form-section', 'Finding free copies'),
      h('p.form-lead', 'Tesseract tries the publisher\u2019s own free PDF first, then PubMed Central, then preprint servers. Unpaywall is the best guide to publishers\u2019 free copies; it asks for an email address with each lookup.'),
      h('label.field', h('span.field-label', 'Your email, for Unpaywall (optional)'), email,
        h('span.help-note.field-hint', 'Sent only to Unpaywall, with the DOI being looked up.')),
      h('p.form-lead', 'The OpenAlex key (for citation lists and new papers) is under AI models and services.')),
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        var v = email.value.trim();
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { D.toast('That email address does not look right.'); return; }
        S.setMeta('unpaywall_email', v);
        pop();
        D.toast('Saved');
      }) }, 'Save'));
    view.refreshFolder = true;
    push(view);
  }

  // =====================================================================
  // Adding: sheet, paste, lookup
  // =====================================================================

  function openAddSheet() {
    D.actionSheet('Add papers', [
      { icon: 'import', label: 'Import a file', hint: 'BibTeX, RIS, EndNote, PubMed .nbib, or a PDF', action: guard(function () { bridge.pickImport(); }) },
      { icon: 'file', label: 'Links, a folder of PDFs, or a backup', hint: 'Many at once; tick which to add', action: guard(openImportPapers) },
      { icon: 'paste', label: 'Paste a citation', hint: 'Exported text, or any citation that has a DOI', action: guard(openPaste) },
      { icon: 'hash', label: 'Look up a DOI or PubMed ID', hint: 'Fetches the details online', action: guard(openLookupPrompt) },
      WEB ? null : { icon: 'camera', label: 'Scan a poster, slide or printed reference', hint: 'Reads the text on the phone, then finds the paper', action: guard(function () { bridge.takePhoto(); }) },
      WEB ? null : { icon: 'image', label: 'Read a screenshot', hint: 'Pick an image that shows a reference', action: guard(function () { bridge.pickImage(); }) },
      { icon: 'pencil', label: 'Enter by hand', action: guard(function () { openEdit(null, null); }) }
    ]);
  }

  function openPaste() {
    var area = h('textarea.input', { rows: '7', placeholder: '@article{\u2026}  or  TY  - JOUR \u2026  or a citation with a DOI', 'aria-label': 'Citation text', autocapitalize: 'off', spellcheck: 'false' });
    var entry = D.sheet({ title: 'Paste a citation' }, h('div.sheet-pad',
      area,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          var text = area.value;
          if (!text.trim()) { area.focus(); return; }
          entry.close();
          receiveText([{ name: 'Pasted text', text: text }]);
        }) }, 'Add to library'))));
    root.setTimeout(function () { area.focus(); }, 250);
  }

  function openLookupPrompt() {
    var input = h('input.input', { type: 'text', placeholder: '10.1038/nature14539  or  26017442', 'aria-label': 'DOI, PubMed ID or article link', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
    var error = h('p.form-error', { hidden: true });
    function go() {
      var ids = P.findIdentifiers(input.value);
      if (!ids.dois.length && !ids.pmids.length) {
        error.textContent = 'That is not a DOI, a PubMed ID or an article link Tesseract can read.';
        error.hidden = false;
        return;
      }
      entry.close();
      lookupFlow(ids, input.value);
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); guard(go)(); } });
    var entry = D.sheet({ title: 'Look up a DOI or PubMed ID' }, h('div.sheet-pad',
      input, error,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(go) }, 'Look up'))));
    root.setTimeout(function () { input.focus(); }, 250);
  }

  /** Text arrived (shared, opened, picked or pasted): [{ name, text }] */
  function receiveText(items) {
    // a keywords file (keywords, aliases, Concepts): to the Keywords subtab, its changes to tick
    var vocab = items.filter(function (it) { return G.isVocab(it.text); });
    if (vocab.length) { importVocab(vocab.map(function (it) { return it.text; }).join('\n')); items = items.filter(function (it) { return vocab.indexOf(it) < 0; }); if (!items.length) return; }
    var refs = [], labels = [], names = [], rest = [];
    items.forEach(function (it) {
      var res = P.parseAny(it.text, it.name);
      if (res.refs.length) {
        refs = refs.concat(res.refs);
        if (labels.indexOf(res.label) < 0) labels.push(res.label);
        if (it.name) names.push(it.name);
      } else {
        rest.push(it);
      }
    });
    if (refs.length) {
      importFlow(refs, { label: labels.join(', '), name: names.length === 1 ? names[0] : '' });
      return;
    }
    if (!rest.length) return;
    var joined = rest.map(function (it) { return it.text; }).join('\n');
    var ids = P.findIdentifiers(joined);
    if (ids.dois.length || ids.pmids.length) { lookupFlow(ids, joined); return; }
    if (ids.urls.length) {
      // a web page (a journal, publisher, PubMed Central or preprint page): the DOI it names for itself, then the paper
      var url = ids.urls[0];
      var b = D.busy('Finding the paper on this page\u2026');
      L.idsFromPage(url, guard(function (found) {
        b.close();
        if (found.dois.length || found.pmids.length) { lookupFlow({ dois: found.dois.slice(0, 1), pmids: found.dois.length ? [] : found.pmids.slice(0, 1), urls: [url] }, joined); return; }
        // no DOI on the page: its title (or the words shared with the link) looked up as written
        var title = found.title || (rest[0] && rest[0].subject) || '';
        if (!title) { var before = joined.split(url)[0].trim(); title = before.length > 3 && before.length < 300 ? before : ''; }
        phraseFlow(title, function () { offerWebLink(url, rest[0]); });
      }));
      return;
    }
    // no DOI or PubMed ID: the text itself looked up as written, in titles, then in titles and abstracts
    phraseFlow(joined, function () {
      D.dialog({
        title: 'Nothing to import',
        body: 'This is not a BibTeX, RIS, EndNote or PubMed export, it has no DOI or PubMed ID, and no paper has these words in its title or abstract.',
        confirm: 'Enter by hand', cancel: 'Close',
        onConfirm: guard(function () { openEdit(null, { notes: joined.trim().slice(0, 600) }); })
      });
    });
  }

  /** The words looked up as written (a title, or a line from a paper): the papers found to tick; none: otherwise(). */
  function phraseFlow(text, otherwise) {
    var q = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
    if (q.length < 12) { otherwise(); return; }
    var b = D.busy('Looking for \u201c' + (q.length > 60 ? q.slice(0, 57) + '\u2026' : q) + '\u201d\u2026');
    L.searchPhrase(q, guard(function (refs) {
      b.close();
      if (!refs.length) { otherwise(); return; }
      var dup = S.checkDuplicates(refs);
      refs.forEach(function (r, k) { r._inLibrary = dup[k]; });
      openPickList('Papers found', null, '', function (cb) { cb({ results: refs }); },
        function (res) { return res.results[0]._from + ': ' + plural(res.results.length, 'paper'); }, { preselect: refs.length === 1 });
    }));
  }

  function offerWebLink(url, item) {
    var title = (item && item.subject) || '';
    if (!title) {
      var before = String(item && item.text || '').split(url)[0].trim();
      title = before.length > 3 && before.length < 300 ? before : '';
    }
    D.dialog({
      title: 'No DOI found',
      body: 'Tesseract could not find a DOI or PubMed ID in ' + url.replace(/^https?:\/\//, '').slice(0, 80) + ' or on its page. You can keep it as a web page and fill in the details.',
      confirm: 'Keep as web page', cancel: 'Cancel',
      onConfirm: guard(function () { openEdit(null, { type: 'web', title: title, url: url, source: 'link' }); })
    });
  }

  function lookupFlow(ids, originalText) {
    var total = ids.dois.length + ids.pmids.length;
    var b = D.busy('Looking up the reference\u2026');
    L.resolve(ids, function (done, n) {
      if (n > 1) b.set('Looking up ' + Math.min(done + 1, n) + ' of ' + n + '\u2026');
    }, guard(function (results) {
      b.close();
      var good = results.filter(function (r) { return r.ref && !M.isEmptyRef(r.ref); });
      var bad = results.filter(function (r) { return r.error; });
      if (good.length) {
        importFlow(good.map(function (r) { return r.ref; }), { label: 'online lookup', name: '' });
        if (bad.length) D.toast(plural(bad.length, 'identifier') + ' could not be found.');
        return;
      }
      var first = bad[0];
      D.dialog({
        title: first && first.error.kind === 'network' ? 'No connection' : 'Not found',
        body: first ? first.error.message : 'Nothing was found.',
        confirm: 'Enter by hand', cancel: 'Close',
        onConfirm: guard(function () {
          openEdit(null, { doi: ids.dois[0] || '', pmid: ids.pmids[0] || '', url: (P.findIdentifiers(originalText || '').urls[0]) || '' });
        })
      });
    }));
    return total;
  }

  /** One reference goes straight in; several get a preview first. */
  function importFlow(refs, meta) {
    if (refs.length > 1) { openImportPreview(refs, meta); return; }
    var res = S.importRefs(refs);
    refreshLibrary(false);
    openDetail(res.ids[0]);
    if (res.added.length) D.toast('Added to your library');
    else if (res.merged.length) D.toast('Already in your library. Missing details were filled in.');
    else D.toast('Already in your library');
    if (res.added.length) { autoSuggest(res.added[0]); N.checkOne(res.added[0], noticeChanged); }
  }

  function noticeChanged(id) {
    refreshLibrary(false);
    var cur = top();
    if (cur && cur.refId === id && cur.onShow) cur.onShow();
  }

  function openImportPreview(refs, meta) {
    var dups = S.checkDuplicates(refs);
    var on = refs.map(function () { return true; });
    var dupCount = dups.filter(function (d) { return d !== null; }).length;
    var button = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(confirm) });
    var toggle = h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () {
      var all = on.every(function (x) { return x; });
      on = on.map(function () { return !all; });
      sync();
    }) });
    var list = h('div');
    var nodes = refs.map(function (r, i) {
      var names = r.authors.length ? r.authors : r.editors;
      var node = h('button.pick', { type: 'button', role: 'checkbox', onclick: function () { on[i] = !on[i]; sync(); } },
        h('span.pick-box', h('span.check', icon('check', 16))),
        h('span.pick-main',
          h('span.pick-title', r.title || 'Untitled'),
          h('span.pick-sub', (M.authorsLine(names, 2) + (r.year ? ' (' + r.year + ')' : '')).trim() || M.sourceLine(r)),
          dups[i] !== null ? h('span.pick-state', 'Already in your library: missing details will be filled in') : null));
      list.appendChild(node);
      return node;
    });
    function sync() {
      var n = 0;
      nodes.forEach(function (node, i) {
        if (on[i]) { node.classList.add('is-on'); n++; } else node.classList.remove('is-on');
        node.setAttribute('aria-checked', on[i] ? 'true' : 'false');
      });
      button.textContent = n ? 'Add ' + plural(n, 'reference') : 'Nothing selected';
      button.disabled = !n;
      toggle.textContent = on.every(function (x) { return x; }) ? 'Select none' : 'Select all';
    }
    function confirm() {
      var chosen = refs.filter(function (r, i) { return on[i]; });
      var res = S.importRefs(chosen);
      pop();
      refreshLibrary(true);
      var parts = [];
      if (res.added.length) parts.push('Added ' + res.added.length);
      if (res.merged.length) parts.push('updated ' + res.merged.length);
      if (res.unchanged.length) parts.push(res.unchanged.length + ' already complete');
      var msg = parts.join(', ');
      D.toast(msg.charAt(0).toUpperCase() + msg.slice(1));
    }
    var from = meta.name ? ' in ' + meta.name : '';
    var lead = h('p.lead', h('b', plural(refs.length, 'reference')), ' found' + from + (meta.label ? ' (' + meta.label + ').' : '.'),
      dupCount ? ' ' + (dupCount === 1 ? 'One is' : dupCount + ' are') + ' already in your library.' : '');
    var view = frame('Import', toggle, [lead, list], button);
    sync();
    push(view);
  }

  // =====================================================================
  // PDFs arriving
  // =====================================================================

  var pdfQueue = [], pdfBusy = false;

  function receivePdf(ev) {
    if (ev.token) { attachPdf(Number(ev.token), ev, true); return; }
    pdfQueue.push(ev);
    nextPdf();
  }

  function nextPdf() {
    if (pdfBusy || !pdfQueue.length) return;
    pdfBusy = true;
    openAttach(pdfQueue.shift());
  }

  function attachPdf(id, ev, quiet) {
    var ref = S.get(id);
    if (!ref) { bridge.deleteFile(ev.file); D.toast('That reference no longer exists.'); return false; }
    var old = S.setPdf(id, ev.file, ev.name || '', ev.size || 0);
    if (old) bridge.deleteFile(old);
    refreshLibrary(false);
    var cur = top();
    if (cur && cur.refId === id && cur.onShow) cur.onShow();
    if (!quiet) openDetail(id);
    D.toast(old ? 'PDF replaced' : 'PDF attached');
    return true;
  }

  function openAttach(ev) {
    var settled = false;
    var guess = (ev.title && ev.title.length > 8) ? ev.title : String(ev.name || 'PDF').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
    var doi = U.cleanDoi(ev.doi || '');
    var matchId = doi ? S.checkDuplicates([M.normalizeRef({ doi: doi })])[0] : null;
    var results = h('div');
    var searchTimer = null;

    function finish(id) {
      settled = true;
      pop();
      attachPdf(id, ev, false);
    }
    function choose(r) {
      if (!r.pdf) { finish(r.id); return; }
      D.dialog({ title: 'Replace the PDF?', body: 'This reference already has a PDF. The old file will be deleted.', confirm: 'Replace', onConfirm: guard(function () { finish(r.id); }) });
    }
    function show(q) {
      D.clear(results);
      var res = S.list(q ? { q: q, limit: 25 } : { filter: 'nopdf', limit: 6 });
      if (!res.rows.length) {
        results.appendChild(h('p.note-line', q ? 'No reference matches that.' : 'Every reference already has a PDF. Search above to replace one.'));
        return;
      }
      // the matched paper is shown above, in green: not again here
      var rows = res.rows.filter(function (r) { return matchId === null || r.id !== matchId; });
      if (!rows.length) { results.appendChild(h('p.note-line', q ? 'No other reference matches that.' : 'Search for the reference to attach it to.')); return; }
      rows.forEach(function (r, i) {
        if (i) results.appendChild(h('div.list-divider'));
        results.appendChild(rowNode(r, guard(function () { choose(r); })));
      });
    }
    function lookUp() {
      var b = D.busy('Looking up ' + doi + '\u2026');
      L.lookupDoi(doi, guard(function (err, ref) {
        b.close();
        if (err) { D.dialog({ title: err.kind === 'network' ? 'No connection' : 'Not found', body: err.message, cancel: 'Close' }); return; }
        // A DOI printed in a PDF can belong to a cited paper, so the match is shown before anything is added.
        var found = M.normalizeRef(ref);
        var names = found.authors.length ? found.authors : found.editors;
        D.dialog({
          title: 'Is this the article?',
          body: h('div', h('p.confirm-title', found.title || 'Untitled'),
            h('p', (M.authorsLine(names, 3) + (found.year ? ' (' + found.year + ')' : '')).trim()),
            h('p', M.sourceLine(found))),
          confirm: 'Yes, add it', cancel: 'No',
          onConfirm: guard(function () {
            var res = S.importRefs([found]);
            finish(res.ids[0]);
            if (res.added.length) autoSuggest(res.added[0]);
          })
        });
      }));
    }
    function createNew() {
      var id = S.insert(M.normalizeRef({ title: guess, doi: doi, type: 'article', source: 'pdf' }), {});
      settled = true;
      pop();
      attachPdf(id, ev, false);
      openEdit(id, null);
    }
    function discard() {
      settled = true;
      bridge.deleteFile(ev.file);
      pop();
    }

    var suggestion = null;
    if (matchId !== null) {
      var m = S.get(matchId);
      var matchRow = rowNode(S.list({ q: m.doi, limit: 1 }).rows[0] || m, guard(function () { choose(m); }));
      matchRow.classList.add('is-match');
      suggestion = [h('h2.section-title', 'This PDF matches a reference you have'),
        h('div.attach-match', matchRow), h('p.attach-tap', 'Tap it to attach the PDF')];
    } else if (doi) {
      suggestion = [h('h2.section-title', 'This PDF names DOI ' + doi),
        h('div.stack', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(lookUp) }, 'Look it up and add it'))];
    }
    var input = h('input.search-input', { type: 'search', placeholder: 'Search your library', 'aria-label': 'Search your library', autocomplete: 'off',
      oninput: function () {
        root.clearTimeout(searchTimer);
        searchTimer = root.setTimeout(guard(function () { show(input.value.trim()); }), 160);
      } });
    var view = frame('Attach PDF', null, [
      h('div.file-card', icon('file', 26), h('div', h('div.file-name', ev.name || 'PDF file'), h('div.file-sub', U.formatBytes(ev.size || 0)))),
      suggestion,
      // finding another reference by hand: further down, set apart from the match
      h('div.attach-manual', { 'class': suggestion ? 'is-apart' : '' },
        h('h2.section-title', suggestion ? 'Or attach it to another reference' : 'Attach it to a reference'),
        h('div.search', icon('search', 20), input),
        results,
        h('div.stack',
          h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(createNew) }, 'Make a new reference for it'),
          h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: guard(discard) }, 'Discard this PDF')))
    ]);
    view.onBack = function () {
      if (settled) return false;
      D.dialog({ title: 'Discard this PDF?', body: 'It has not been attached to a reference yet.', confirm: 'Discard', cancel: 'Keep choosing', danger: true, onConfirm: guard(discard) });
      return true;
    };
    view.onClose = function () {
      if (!settled) bridge.deleteFile(ev.file);
      pdfBusy = false;
      root.setTimeout(guard(nextPdf), 0);
    };
    if (matchId === null) show(''); else results.appendChild(h('p.note-line', 'Search to choose another reference.'));
    push(view);
  }

  // =====================================================================
  // Reference page
  // =====================================================================

  var SOURCE_TEXT = { pubmed: 'from PubMed', bibtex: 'from a BibTeX file', ris: 'from an RIS file', endnote: 'from an EndNote file', csl: 'from a CSL-JSON file', doi: 'by DOI lookup', pdf: 'from a PDF', link: 'from a shared link', manual: 'by hand' };

  function openDetail(id) {
    var body = h('div.detail');
    var actions = [
      D.iconButton('edit', 'Edit', guard(function () { openEdit(id, null); })),
      D.iconButton('share', 'Share', guard(function () { var r = S.get(id); if (r) openShare(r); })),
      D.iconButton('more', 'More', guard(function () { var r = S.get(id); if (r) openMore(r); }))];
    var view = frame('', actions, body);
    view.refId = id;
    view.onShow = guard(render);

    function render() {
      var r = S.get(id);
      if (!r) { if (top() === view) pop(); return; }
      D.clear(body);
      body.appendChild(h('p.d-type', M.TYPE_LABEL[r.type] || 'Reference'));
      body.appendChild(h('h1.d-title.selectable', { 'class': retractedRef(r) ? 'is-retracted' : '' }, r.title || 'Untitled'));
      var names = r.authors.length ? r.authors : r.editors;
      if (names.length) body.appendChild(authorsNode(names, !r.authors.length));
      var src = sourceNode(r, 'p.d-source.selectable', true);
      if (src.firstChild) body.appendChild(src);
      if (r.type === 'chapter' && r.authors.length && r.editors.length) {
        body.appendChild(h('p.d-source', 'Edited by ' + r.editors.slice(0, 4).map(displayName).join(', ') + (r.editors.length > 4 ? ' and others' : '')));
      }
      var notes = noticesNode(r);
      if (notes) body.insertBefore(notes, body.firstChild);
      body.appendChild(pdfNode(r));
      body.appendChild(h('div.d-tools',
        h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { openSummary(id); }) }, icon('sparkle', 18), 'Summarize'),
        (r.doi || r.pmid) ? h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { openCitations(S.get(id), 'references'); }) }, 'References') : null,
        (r.doi || r.pmid) ? h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { openCitations(S.get(id), 'citations'); }) }, 'Cited by') : null));
      var ids = idsNode(r);
      if (ids) body.appendChild(ids);
      if (r.abstract) {
        body.appendChild(h('div.d-abstract.selectable', r.abstract.split(/\n+/).map(function (p) { return h('p', p); })));
      }
      body.appendChild(h('div.d-tags', r.tags.map(function (t) {
        return h('button.tag', { type: 'button', onclick: guard(function () { showRoot('folders'); if (roots.folders.showTag) roots.folders.showTag(t); }) }, t);
      }), h('button.tag.tag-add', { type: 'button', onclick: guard(function () { suggestTags(id, false); }) }, icon('plus', 16), 'Suggest keywords')));
      body.appendChild(noteNode(r));
      var foot = 'Added ' + U.formatDay(r.added);
      if (SOURCE_TEXT[r.source]) foot += ' ' + SOURCE_TEXT[r.source];
      body.appendChild(h('p.d-foot', foot));
    }

    function noticesNode(r) {
      if (!r.notices || !r.notices.length) return null;
      var box = h('div.d-notices');
      r.notices.forEach(function (n) {
        if (n.type === 'published') {
          box.appendChild(h('div.notice.is-info',
            h('p', h('b', 'A journal version of this preprint exists. '), n.doi),
            h('div', h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { switchToPublished(id, n.doi); }) }, 'Switch to the journal version'),
              h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.openUrl(M.bestUrl({ doi: n.doi })); }) }, 'Open it'))));
          return;
        }
        box.appendChild(h('div.notice', { 'class': n.severe ? 'is-severe' : '' },
          h('p', h('b', n.label + (n.date ? ' (' + n.date + ')' : '') + '. '), n.severe ? 'Check the notice before relying on this paper.' : 'The paper has a published update.'),
          n.doi ? h('div', h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.openUrl(M.bestUrl({ doi: n.doi })); }) }, 'Read the notice')) : null));
      });
      return box;
    }

    function authorsNode(names, editors) {
      var p = h('p.d-authors.selectable');
      var LIMIT = 12;
      function fill(all) {
        D.clear(p);
        var shown = all ? names : names.slice(0, LIMIT);
        shown.forEach(function (n, i) {
          if (i) p.appendChild(doc.createTextNode(', '));
          p.appendChild(h('button.d-author', { type: 'button', onclick: guard(function () { openAuthor(n, S.get(id)); }) }, displayName(n)));
        });
        if (editors) p.appendChild(doc.createTextNode(names.length > 1 ? ' (editors)' : ' (editor)'));
        if (!all && names.length > LIMIT) {
          p.appendChild(doc.createTextNode(' '));
          p.appendChild(h('button.d-more', { type: 'button', onclick: function () { fill(true); } }, 'and ' + (names.length - LIMIT) + ' more'));
        }
      }
      fill(false);
      return p;
    }

    function pdfNode(r) {
      if (WEB) {
        return (r.doi || r.pmid || r.pmcid || r.url) ? h('div.pdf-box', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () { getPdf(id, []); }) }, icon('open', 20), 'Open the PDF online')) : null;
      }
      if (!r.pdf) {
        return h('div.pdf-box',
          (r.doi || r.pmid || r.pmcid || r.url) ? h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () { getPdf(id, []); }) }, icon('import', 20), 'Find PDF online') : null,
          h('button.btn.btn-outline.btn-block.pdf-attach', { type: 'button', onclick: guard(function () { bridge.pickPdf(String(id)); }) }, icon('file', 20), 'Attach a PDF from this phone'));
      }
      return h('div.pdf-box',
        h('button.btn.btn-primary.btn-block.pdf-open', { type: 'button', onclick: guard(function () { openOrRefind(id); }) }, icon('file', 20), 'Open PDF', h('span.pdf-size', U.formatBytes(r.pdfSize))),
        h('div.pdf-actions',
          h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.sharePdf(r.pdf, M.pdfDisplayName(r)); }) }, 'Share'),
          h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.pickPdf(String(id)); }) }, 'Replace'),
          h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () {
            D.dialog({ title: 'Remove the PDF?', body: 'The file is deleted from Tesseract. The reference stays.', confirm: 'Remove', danger: true, onConfirm: guard(function () {
              var old = S.setPdf(id, '', '', 0);
              if (old) bridge.deleteFile(old);
              render();
              refreshLibrary(false);
              D.toast('PDF removed');
            }) });
          }) }, 'Remove')));
    }

    function idsNode(r) {
      var rows = [];
      function add(key, value, url) {
        rows.push(h('button.id-row', { type: 'button', onclick: guard(function () { bridge.openUrl(url); }) },
          h('span.id-key', key), h('span.id-val', value), icon('open', 18)));
      }
      if (r.doi) add('DOI', r.doi, M.bestUrl({ doi: r.doi }));
      if (r.pmid) add('PubMed', r.pmid, 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/');
      if (r.pmcid) add('PMC', r.pmcid, 'https://pmc.ncbi.nlm.nih.gov/articles/' + r.pmcid + '/');
      if (r.url) add('Link', r.url.replace(/^https?:\/\/(www\.)?/, ''), r.url);
      return rows.length ? h('div.ids', rows) : null;
    }

    function noteNode(r) {
      function edit() {
        var area = h('textarea.input.is-serif', { rows: '6', 'aria-label': 'Your note' });
        area.value = r.notes;
        var entry = D.sheet({ title: 'Your note' }, h('div.sheet-pad', area,
          h('div.sheet-buttons',
            h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
            h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
              patchRef(id, function (fresh) { fresh.notes = U.clean(area.value); });
              entry.close();
              render();
              D.toast('Note saved');
            }) }, 'Save note'))));
        root.setTimeout(function () { area.focus(); }, 250);
      }
      if (!r.notes) return h('div.d-note', h('button.btn.btn-quiet', { type: 'button', onclick: guard(edit) }, 'Add a note'));
      return h('div.d-note.has-note', h('p.d-note-text.selectable', r.notes), h('button.btn.btn-quiet', { type: 'button', onclick: guard(edit) }, 'Edit note'));
    }

    push(view);
  }

  function openShare(r) { openShareSheet(null, r, {}); }

  function openMore(r) {
    var url = M.bestUrl(r);
    D.actionSheet('', [
      url ? { icon: 'open', label: 'Open the article page', hint: url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48), action: guard(function () { bridge.openUrl(url); }) } : null,
      { icon: 'trash', label: 'Delete reference', danger: true, action: guard(function () {
        var until = heldUntil(r);
        if (until) { D.toast(heldText(until)); return; }
        D.dialog({
          title: 'Delete this reference?', danger: true, confirm: 'Delete',
          body: r.pdf ? 'The reference and its PDF are removed from Tesseract. This cannot be undone.' : 'The reference is removed from Tesseract. This cannot be undone.',
          onConfirm: guard(function () {
            lowerInPublic([r]);
            var file = S.remove(r.id);
            if (file) bridge.deleteFile(file);
            pop();
            refreshLibrary(false);
            D.toast('Reference deleted');
          })
        });
      }) }
    ]);
  }

  // =====================================================================
  // Editing
  // =====================================================================

  var CONTAINER_LABEL = { article: 'Journal', preprint: 'Preprint server or journal', chapter: 'Book title', conference: 'Conference or proceedings', web: 'Website', misc: 'Published in' };
  var PUBLISHER_LABEL = { thesis: 'University', report: 'Institution' };

  function openEdit(id, preset, after) {
    var existing = id !== null ? S.get(id) : null;
    if (id !== null && !existing) { D.toast('That reference no longer exists.'); return; }
    var r = existing || M.normalizeRef(preset || {});
    if (!existing && preset && preset.type) r.type = preset.type;
    var dirty = false, inputs = {};
    function touch() { dirty = true; }

    function text(key, label, opts) {
      opts = opts || {};
      var input = opts.rows
        ? h('textarea.input', { rows: String(opts.rows), 'class': opts.serif ? 'is-serif' : '', oninput: touch, autocapitalize: opts.caps || 'sentences', spellcheck: opts.spell ? 'true' : 'false' })
        : h('input.input', { type: 'text', inputmode: opts.mode || 'text', oninput: touch, autocapitalize: opts.caps || 'sentences', autocomplete: 'off', spellcheck: 'false' });
      var v = r[key];
      input.value = Array.isArray(v) ? v.join(opts.join || '\n') : (v === null || v === undefined ? '' : String(v));
      inputs[key] = input;
      var labelEl = h('span.field-label', label);
      input.labelEl = labelEl;
      return h('label.field', labelEl, input, opts.hint ? h('span.field-hint', opts.hint) : null);
    }

    // the keywords and Concepts as in the Search logic's Keywords subtab: the Concepts as chips (a Concept tapped opens
    // its keywords in a list under it, each ticked if the paper has it), then the keywords as chips (tap to give the
    // paper one or take it off) and New keyword at the end. The ones the paper has come first (in the order of when the
    // form opened, so a chip tapped stays where it is). The paper gets only keywords: a Concept is for finding.
    var tagCloud = h('div.label-cloud.org-cloud.edit-tag-cloud');
    var aiBox = h('div.edit-ai', { hidden: true, 'aria-live': 'polite' });
    var aiPicked = {};          // folded names the AI chose: their chips are marked
    var aiConceptWords = {};    // a Concept the AI chose, with no keyword of its name: its name as a keyword (joins it on save)
    var conceptCloud = h('div.label-cloud.concept-cloud.edit-concepts');
    var conceptList = S.concepts().filter(function (c) { return c && c.name && (c.words || []).length; });
    var openConcept = null;   // the Concept whose list is open, by name
    function same(a, b) { return U.fold(a) === U.fold(b); }
    function hasTag(t) { return tagList.some(function (x) { return same(x, t); }); }
    var tagList = (r.tags || []).slice();
    var firstTags = tagList.slice();   // the paper's keywords when the form opened: first in the chips
    inputs.tags = { value: tagList.join('\n') };   // read by collect()
    function setTags(list) { tagList = list; inputs.tags.value = list.join('\n'); touch(); drawTagCloud(); }
    function toggleTag(t) { setTags(hasTag(t) ? tagList.filter(function (x) { return !same(x, t); }) : tagList.concat([t])); }
    function tagCounts() { var count = {}; S.tagCounts().forEach(function (t) { count[U.fold(t.tag)] = t.count; }); return count; }
    // the paper's Concepts (one or more of its keywords in them) first
    var firstConcepts = conceptList.filter(function (c) { return c.words.some(function (w) { return firstTags.some(function (x) { return same(x, w); }); }); })
      .concat(conceptList.filter(function (c) { return !c.words.some(function (w) { return firstTags.some(function (x) { return same(x, w); }); }); }));
    // a chip tapped: the screen stays where it is
    function stayPut(fn) {
      var sc = form && form.closest('.sheet-body, .view-body, .sheet'), top = sc ? sc.scrollTop : 0;
      fn();
      if (sc) { sc.scrollTop = top; if (root.requestAnimationFrame) root.requestAnimationFrame(function () { sc.scrollTop = top; }); }
    }
    function noFocus(el) { el.addEventListener('mousedown', function (e) { e.preventDefault(); }); return el; }
    function drawConcepts() {
      D.clear(conceptCloud);
      var count = tagCounts();
      firstConcepts.forEach(function (c) {
        var on = c.words.filter(hasTag).length, open = openConcept !== null && same(openConcept, c.name);
        var chip = noFocus(h('button.label-chip.concept-chip', { type: 'button', 'class': (on ? 'is-on' : '') + (aiPicked['@' + U.fold(c.name)] ? ' is-ai' : ''), 'aria-pressed': on ? 'true' : 'false', 'aria-expanded': open ? 'true' : 'false',
          style: '--c:' + labelColour(c.name), onclick: function () { stayPut(function () { openConcept = open ? null : c.name; drawConcepts(); }); } },
          h('span.concept-count', String(on || c.words.length)), h('span.concept-name', c.name)));
        conceptCloud.appendChild(chip);
        if (!open) return;
        // under the chip, a full-width row: its keywords, the paper's first (ticked), then the rest by how many papers
        var rows = h('div.concept-drop-list', { role: 'group', 'aria-label': 'Keywords of ' + c.name });
        function n(w) { return count[U.fold(w)] || 0; }
        c.words.slice().sort(function (a, b) { return (hasTag(b) ? 1 : 0) - (hasTag(a) ? 1 : 0) || n(b) - n(a) || (U.fold(a) < U.fold(b) ? -1 : 1); }).forEach(function (w) {
          var box = h('input', { type: 'checkbox' });
          box.checked = hasTag(w);
          box.addEventListener('change', function () { stayPut(function () { setTags(box.checked ? tagList.concat([w]) : tagList.filter(function (x) { return !same(x, w); })); }); });
          rows.appendChild(h('label.concept-drop-row', box, h('span.concept-drop-word', w), n(w) ? h('span.concept-drop-n', String(n(w))) : null));
        });
        // a keyword not in this Concept yet: typed at the bottom; it goes into the Concept and onto the paper
        var input = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
          placeholder: 'Another keyword', 'aria-label': 'Another keyword for ' + c.name });
        var ok = h('button.org-kw-ok', { type: 'button', 'aria-label': 'Add this keyword' }, icon('check', 12));
        var no = h('button.org-kw-no', { type: 'button', 'aria-label': 'Clear' }, icon('close', 12));
        [ok, no].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
        function addTyped() {
          var v = input.value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
          if (!v) { input.focus(); return; }
          if (!c.words.some(function (w) { return same(w, v); })) {
            c.words = c.words.concat([v]);
            S.setConcepts(S.concepts().map(function (x) { return same(x.name, c.name) ? { name: x.name, words: c.words.slice() } : x; }));
          }
          if (!hasTag(v)) setTags(tagList.concat([v])); else drawTagCloud();
          var again = conceptCloud.querySelector('.concept-drop-add input');
          if (again) again.focus();
        }
        ok.addEventListener('click', guard(addTyped));
        no.addEventListener('click', function () { input.value = ''; input.blur(); });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guard(addTyped)(); } else if (e.key === 'Escape') { input.value = ''; input.blur(); } });
        input.addEventListener('focus', function () { keepAboveKeyboard(input); });
        conceptCloud.appendChild(h('div.org-concept-drop.is-in-row', { style: '--c:' + labelColour(c.name) },
          h('p.concept-panel-head', 'Keywords of ', h('b', c.name)), rows, h('span.org-kw-new.concept-drop-add', input, ok, no),
          h('div.org-drop-buttons', h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { stayPut(function () { openConcept = null; drawConcepts(); }); } }, 'Done'))));
      });
    }
    function drawTagCloud() {
      drawConcepts();
      D.clear(tagCloud);
      var all = S.tagCounts().map(function (t) { return t.tag; });
      tagList.forEach(function (t) { if (!all.some(function (x) { return same(x, t); })) all.push(t); });
      // the paper's keywords (when the form opened) first, then the others as before
      function first(t) { return firstTags.some(function (x) { return same(x, t); }); }
      all = all.filter(first).concat(all.filter(function (t) { return !first(t); }));
      all.forEach(function (t) {
        var on = hasTag(t);
        tagCloud.appendChild(noFocus(h('button.label-chip', { type: 'button', 'class': (on ? 'is-on' : '') + (aiPicked[U.fold(t)] ? ' is-ai' : ''), 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(t),
          onclick: function () { stayPut(function () { toggleTag(t); }); } }, t)));
      });
      // a new keyword: typed in place, at the end of the keywords (the tick or Enter gives it to the paper)
      tagCloud.appendChild(inlineAdd('New keyword', 'New keyword', function (v) {
        var twin = all.filter(function (x) { return same(x, v); })[0];
        if (twin) { if (!hasTag(twin)) setTags(tagList.concat([twin])); return; }
        firstTags.push(v);
        setTags(tagList.concat([v]));
      }, 'org-new-kw'));
      // the paper's own keywords (from where it came from) are not shown as such: they are offered as tags to add
      var offer = U.uniq((r.keywords || []).map(function (k) { return String(k).replace(/\s+/g, ' ').trim(); }).filter(function (k) {
        return k.length > 1 && k.length <= 40 && !all.some(function (x) { return same(x, k); });
      })).slice(0, 12);
      if (offer.length) {
        tagCloud.appendChild(h('p.note-line.kw-offer-label', 'From the paper\u2019s keywords:'));
        offer.forEach(function (k) {
          tagCloud.appendChild(h('button.label-chip.kw-offer', { type: 'button', style: '--c:' + labelColour(k), onclick: function () { firstTags.push(k); setTags(tagList.concat([k])); } }, '+ ' + k));
        });
      }
    }

    var typeSelect = h('select.input', { onchange: function () { touch(); relabel(); } });
    M.TYPES.forEach(function (t) { typeSelect.appendChild(h('option', { value: t.id }, t.label)); });
    typeSelect.value = r.type;
    var error = h('p.form-error', { hidden: true });

    var form = h('div.form',
      text('title', 'Title', { rows: 3, serif: true }),
      h('div.field', h('span.field-label', 'Keywords'), aiBox, tagCloud),
      conceptList.length ? h('div.field', h('span.field-label', 'Concepts'), conceptCloud) : null,
      h('label.field', h('span.field-label', 'Kind'), typeSelect),
      text('authors', 'Authors', { rows: 3, caps: 'words', hint: 'One per line, family name first: Curie, Marie' }),
      h('div.field-row', text('year', 'Year', { mode: 'numeric' }), text('volume', 'Volume'), text('issue', 'Issue')),
      text('journal', 'Journal'),
      h('div.field-row', text('pages', 'Pages'), text('journalAbbr', 'Journal abbreviation')),
      h('h2.form-section', 'Identifiers'),
      text('doi', 'DOI', { caps: 'none' }),
      h('div.field-row', text('pmid', 'PubMed ID', { mode: 'numeric' }), text('pmcid', 'PMC ID', { caps: 'characters' })),
      text('url', 'Link', { caps: 'none' }),
      h('h2.form-section', 'Publication'),
      h('div.field-row', text('publisher', 'Publisher'), text('place', 'Place')),
      text('editors', 'Editors', { rows: 2, caps: 'words', hint: 'One per line, family name first' }),
      h('div.field-row', text('isbn', 'ISBN', { caps: 'none' }), text('issn', 'ISSN', { caps: 'none' })),
      h('h2.form-section', 'Content'),
      text('abstract', 'Abstract', { rows: 6, serif: true, spell: true }),
      text('notes', 'Your note', { rows: 3, serif: true, spell: true }),
      error);

    drawTagCloud();
    dirty = false;

    function relabel() {
      var t = typeSelect.value;
      inputs.journal.labelEl.textContent = CONTAINER_LABEL[t] || 'Series or collection';
      inputs.publisher.labelEl.textContent = PUBLISHER_LABEL[t] || 'Publisher';
    }
    relabel();

    function collect() {
      var raw = { type: typeSelect.value, source: r.source || 'manual', citekey: r.citekey, language: r.language, date: r.date };
      Object.keys(inputs).forEach(function (k) { raw[k] = inputs[k].value; });
      raw.keywords = r.keywords || [];
      raw.tags = inputs.tags.value.split('\n');
      if (raw.tagPending && raw.tagPending.trim()) raw.tags.push(raw.tagPending.trim());   // typed, + not pressed
      delete raw.tagPending;
      raw.authors = inputs.authors.value.split(/\n|;/);
      raw.editors = inputs.editors.value.split(/\n|;/);
      if (existing && String(existing.year || '') === raw.year.trim()) raw.date = existing.date; else raw.date = '';
      var ref = M.normalizeRef(raw);
      ref.type = typeSelect.value;
      return ref;
    }

    function save() {
      var ref = collect();
      if (M.isEmptyRef(ref)) {
        error.textContent = 'Give the reference a title, a DOI or a link.';
        error.hidden = false;
        view.body.scrollTop = view.body.scrollHeight;
        return;
      }
      var savedId = id;
      // a Concept the AI chose by name: its name, kept on the paper, joins the Concept's keywords
      var joinWords = Object.keys(aiConceptWords).filter(function (k) { return (ref.tags || []).some(function (t) { return U.fold(t) === k; }); });
      if (joinWords.length) {
        S.setConcepts(S.concepts().map(function (c) {
          var w = aiConceptWords[U.fold(c.name)];
          if (!w || joinWords.indexOf(U.fold(c.name)) < 0 || (c.words || []).some(function (x) { return U.fold(x) === U.fold(w); })) return c;
          return { name: c.name, words: (c.words || []).concat([w]) };
        }));
      }
      if (existing) S.update(id, ref);
      else savedId = S.insert(ref, {});
      dirty = false;
      pop();
      refreshLibrary(false);
      if (!existing) openDetail(savedId);
      D.toast(existing ? 'Changes saved' : 'Added to your library');
    }

    var view = frame(existing ? 'Edit reference' : 'New reference', null, form,
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(save) }, existing ? 'Save changes' : 'Add to library'));
    if (after) view.onClose = after;   // saved or left: back where it was opened from
    view.onBack = function () {
      if (!dirty) return false;
      D.dialog({ title: 'Discard your changes?', confirm: 'Discard', cancel: 'Keep editing', danger: true, body: 'What you typed will be lost.',
        onConfirm: function () { dirty = false; pop(); } });
      return true;
    };
    push(view);
    askAi();

    // every AI service set up is asked at once which of your keywords and Concepts (by name) fit this paper; the
    // ones they choose are switched on as they come back, and marked
    function askAi() {
      if (!existing || demo || !T.configured() || !T.matchLabels || !r.title) return;
      var kw = S.tagCounts().map(function (t) { return t.tag; }).slice(0, 400);
      var cn = conceptList.map(function (c) { return c.name; });
      if (!kw.length && !cn.length) return;
      var ready = T.chain(), state = {};
      var bar = h('span.edit-ai-fill'), line = h('span.edit-ai-line');
      aiBox.appendChild(h('div.edit-ai-bar', { role: 'progressbar', 'aria-label': 'AI choosing keywords' }, bar));
      aiBox.appendChild(line);
      aiBox.hidden = false;
      function show() {
        var done = ready.filter(function (p) { return /answered|failed/.test(state[p.id] || ''); }).length;
        var combining = Object.keys(state).some(function (k) { return state[k] === 'combining'; });
        var part = ready.length ? (done / ready.length) * (ready.length > 1 ? 0.85 : 1) : 0;
        if (combining) part = 0.92;
        bar.style.width = Math.max(6, Math.round(part * 100)) + '%';
        line.textContent = combining ? 'Combining the answers\u2026' : 'Asking ' + ready.map(function (p) { return p.name; }).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' (' + done + ' of ' + ready.length + ')';
      }
      show();
      T.matchLabels(r, kw, cn, guard(function (ev) { state[ev.id] = ev.combining && ev.state === 'failed' ? 'answered' : ev.state; if (form.isConnected) show(); }), guard(function (err, got) {
        if (!form.isConnected) return;
        if (err) { line.textContent = 'No AI answer: ' + err.message; bar.style.width = '0'; aiBox.classList.add('is-failed'); return; }
        var add = [];
        got.keywords.forEach(function (k) { aiPicked[U.fold(k)] = true; if (!hasTag(k)) add.push(k); });
        got.concepts.forEach(function (name) {
          var c = conceptList.filter(function (x) { return same(x.name, name); })[0];
          if (!c) return;
          aiPicked['@' + U.fold(c.name)] = true;
          if (c.words.some(hasTag) || add.some(function (a) { return c.words.some(function (w) { return same(w, a); }); })) return;   // already in it
          var own = c.words.filter(function (w) { return same(w, c.name); })[0];
          if (own) { add.push(own); return; }
          // no keyword of its name: the name itself, which joins the Concept when saved
          aiConceptWords[U.fold(c.name)] = c.name;
          add.push(c.name);
        });
        add.forEach(function (k) { aiPicked[U.fold(k)] = true; });
        bar.style.width = '100%';
        var n = got.keywords.length + got.concepts.length;
        line.textContent = n ? 'AI chose ' + n + ' (marked)' : 'AI found nothing more to add';
        aiBox.classList.add('is-done');
        if (add.length) stayPut(function () { setTags(tagList.concat(add.filter(function (k, i) { return add.indexOf(k) === i && !hasTag(k); }))); });
        else drawTagCloud();
      }));
    }
  }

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


  // =====================================================================
  // Tag suggestions (optional, Gemini with the owner's key)
  // =====================================================================

  var tagJobs = {};

  /** Change a few fields of a stored reference without disturbing the rest. */
  function patchRef(id, change) {
    var fresh = S.get(id);
    if (!fresh) return false;
    var type = fresh.type;
    change(fresh);
    var clean = M.normalizeRef(fresh);
    clean.type = type;
    S.update(id, clean);
    return true;
  }

  function autoSuggest(id) {
    if (demo) return;   // the tour's examples are not sent to an AI service
    if (T.configured() && T.settings().auto) suggestTags(id, true);
  }

  // ---- before an AI job you start: which services are asked, the model of each, and the reviser
  var modelLists = {};   // a service's own model list, fetched once per session
  function modelOptions(p, sel) {
    var cur = p.model || '', seen = {}, opts = [];
    function add(id, name) { if (!id || seen[id]) return; seen[id] = true; opts.push({ id: id, name: name || id }); }
    if (p.id === 'claude') T.CLAUDE_MODELS.forEach(function (m) { add(m.id, m.name); });
    add(cur, cur);
    (modelLists[p.id] || []).forEach(function (m) { add(m, m); });
    D.clear(sel);
    if (!opts.length) sel.appendChild(h('option', { value: '' }, 'Chosen automatically'));
    opts.forEach(function (o) { var op = h('option', { value: o.id }, o.name); if (o.id === cur) op.selected = true; sel.appendChild(op); });
  }
  /** Opens the choice; go() once confirmed, with the choice saved (and used again by jobs that start on their own). */
  /** everyone: every ready service is asked (organising keywords): no ticks, the combining order shown instead. */
  function chooseAi(title, confirm, note, go, extra, everyone) {
    if (!T.configured()) { openTagSetup(); return; }
    var ready = T.chain(), on = {}, entry = null;
    T.picked().forEach(function (p) { on[p.id] = true; });
    var box = h('div.ai-choose');
    function ids() { return ready.filter(function (p) { return on[p.id]; }).map(function (p) { return p.id; }); }
    function draw() {
      D.clear(box);
      if (note) box.appendChild(h('p.dialog-body', note));
      if (extra) box.appendChild(extra);
      if (everyone) {
        box.appendChild(h('div.field', h('span.field-label', ready.length > 1 ? 'Asked together' : 'Asked'),
          h('p.note-line.flush', ready.map(function (p) { return p.name; }).join(', ') + '.' +
            (ready.length > 1 ? ' Combined by ' + ready.map(function (p) { return p.name; }).join(', else ') + '.' : ''))));
      }
      if (!everyone) ready.forEach(function (p) {
        var tick = h('input', { type: 'checkbox', 'aria-label': 'Ask ' + p.name });
        tick.checked = !!on[p.id];
        tick.addEventListener('change', function () {
          if (tick.checked) on[p.id] = true;
          else if (ids().length > 1) delete on[p.id];
          else { tick.checked = true; D.toast('Keep at least one'); }
          draw();
        });
        var sel = h('select.input.ai-model-select', { 'aria-label': p.name + ' model' });
        modelOptions(p, sel);
        sel.addEventListener('change', function () { T.save({ provider: p.id, model: sel.value }); p.model = sel.value; });
        if (!modelLists[p.id]) {
          modelLists[p.id] = [];
          T.listModels(p, guard(function (list) { modelLists[p.id] = list || []; modelOptions(T.provider(p.id), sel); }));
        }
        box.appendChild(h('div.ai-choose-row' + (on[p.id] ? '.is-on' : ''), h('label.ai-choose-name', tick, h('span', p.name)), sel));
      });
      var chosen = ids();
      if (chosen.length > 1 && !everyone) {
        T.setPicked(chosen.length === ready.length ? [] : chosen);
        var rev = T.reviser(), seg = h('div.segment.segment-inline.ai-reviser');
        T.picked().forEach(function (p) {
          seg.appendChild(h('button', { type: 'button', 'class': rev && rev.id === p.id ? 'is-on' : '', 'aria-pressed': rev && rev.id === p.id ? 'true' : 'false',
            onclick: function () { T.setReviser(p.id); draw(); } }, p.name));
        });
        box.appendChild(h('div.field', h('span.field-label', 'Asked together; this one writes the final answer'), seg));
      }
      box.appendChild(h('div.dialog-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          var c = ids();
          if (!everyone) T.setPicked(c.length === ready.length ? [] : c);
          entry.close();
          go();
        }) }, confirm)));
    }
    draw();
    entry = D.sheet({ title: title }, box);
  }
  /** Who is asked, for the messages: "Claude", "Gemini and Claude". */
  function aiNames() {
    var pk = T.picked();
    return pk.map(function (p) { return p.name; }).join(', ').replace(/, ([^,]*)$/, ' and $1');
  }

  function suggestTags(id, auto) {
    var ref = S.get(id);
    if (!ref) return;
    if (!T.configured()) { openTagSetup(); return; }
    if (tagJobs[id]) return;
    if (!auto) { chooseAi('Keywords from AI', 'Ask', null, function () { runSuggest(id, false); }); return; }
    runSuggest(id, true);
  }
  function runSuggest(id, auto) {
    var ref = S.get(id);
    if (!ref || tagJobs[id]) return;
    tagJobs[id] = true;
    if (!auto) D.toast('Asking ' + aiNames() + ' for keywords\u2026');
    T.suggest(ref, guard(function (err, tags, vocabulary) {
      delete tagJobs[id];
      if (err) {
        if (auto) D.toast(err.message);
        else D.dialog({ title: 'No keyword suggestions', body: err.message, cancel: 'Close' });
        return;
      }
      var cur = top();
      if (cur && cur.refId === id && !D.hasOverlay()) { openTagPicker(id, tags, vocabulary); return; }
      D.toast('Keyword suggestions are ready', 'Review', guard(function () {
        if (!S.get(id)) return;
        var now = top();
        if (!now || now.refId !== id) openDetail(id);
        openTagPicker(id, tags, vocabulary);
      }));
    }));
  }

  function openTagPicker(id, tags, vocabulary) {
    var ref = S.get(id);
    if (!ref) return;
    var known = {}, have = {};
    vocabulary.forEach(function (t) { known[U.fold(t)] = true; });
    ref.tags.forEach(function (t) { have[U.fold(t)] = true; });
    var fresh = tags.filter(function (t) { return !have[U.fold(t)]; });
    // Tags already used elsewhere in the library come first and start switched on.
    // While the library has few tags, the model's top new ones start on as well.
    var items = [];
    fresh.forEach(function (t) { if (known[U.fold(t)]) items.push({ tag: t, on: true, known: true }); });
    // all on, as many as the request asks for (10); the rest offered switched off
    var spare = Math.max(0, T.PER_PAPER - items.length);
    fresh.forEach(function (t) {
      if (known[U.fold(t)]) return;
      items.push({ tag: t, on: spare > 0, known: false });
      if (spare > 0) spare--;
    });
    var entry;
    var wrap = h('div.chip-wrap');
    var keep = h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
      var chosen = items.filter(function (it) { return it.on; }).map(function (it) { return it.tag; });
      entry.close();
      if (!chosen.length) return;
      patchRef(id, function (r) { r.tags = r.tags.concat(chosen); });
      refreshLibrary(false);
      var cur = top();
      if (cur && cur.refId === id && cur.onShow) cur.onShow();
      D.toast(chosen.length === 1 ? 'Keyword added' : chosen.length + ' keywords added');
    }) });
    function sync() {
      var n = 0;
      items.forEach(function (it) {
        it.node.classList[it.on ? 'add' : 'remove']('is-on');
        it.node.setAttribute('aria-checked', it.on ? 'true' : 'false');
        if (it.on) n++;
      });
      keep.textContent = n ? 'Add ' + plural(n, 'keyword') : 'Add none';
    }
    items.forEach(function (it) {
      var held = false, timer = null;
      it.node = h('button.label-chip.sugg-chip', { type: 'button', role: 'checkbox', style: '--c:' + labelColour(it.tag), onclick: function (e) {
        if (held) { e.preventDefault(); held = false; return; }
        it.on = !it.on; sync();
      } }, it.tag);
      // hold (or double-click): change the keyword in place
      function edit() {
        var box = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Keyword' });
        box.value = it.tag;
        box.style.width = Math.max(8, it.tag.length + 2) + 'ch';
        it.node.parentNode.replaceChild(box, it.node);
        box.focus(); box.select();
        var done = false;
        function finish(ok) {
          if (done) return; done = true;
          var v = box.value.replace(/\s+/g, ' ').trim();
          if (ok && v) { it.tag = v; it.on = true; it.node.textContent = v; it.node.style.setProperty('--c', labelColour(v)); }
          if (box.parentNode) box.parentNode.replaceChild(it.node, box);
          sync();
        }
        box.addEventListener('input', function () { box.style.width = Math.max(8, box.value.length + 2) + 'ch'; });
        box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
        box.addEventListener('blur', function () { finish(true); });
      }
      it.node.addEventListener('pointerdown', function () { held = false; timer = root.setTimeout(function () { held = true; edit(); }, 520); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { it.node.addEventListener(n, function () { root.clearTimeout(timer); }); });
      it.node.addEventListener('contextmenu', function (e) { e.preventDefault(); if (!held) { root.clearTimeout(timer); edit(); } });
      it.node.addEventListener('dblclick', function (e) { e.preventDefault(); edit(); });
      wrap.appendChild(it.node);
    });
    var note = !items.length ? 'The AI only proposed keywords this reference already has.'
      : 'Tap a keyword to switch it on or off; hold it to change it.' + (items[0].known ? ' Keywords you already use come first.' : '');
    entry = D.sheet({ title: 'Suggested keywords' }, [
      h('p.sheet-note', note), wrap,
      h('div.sheet-pad', h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, items.length ? 'Cancel' : 'Close'),
        items.length ? keep : null))
    ]);
    sync();
  }

  /** Free AI services, tried top to bottom: when one fails or runs out of quota, the next one with a key takes over. */
  function openTagSetup() {
    var auto = T.settings().auto;
    var form = h('div.form');
    var seg = h('div.segment.segment-inline');
    function drawSeg() {
      D.clear(seg);
      [[true, 'Suggest keywords'], [false, 'Do nothing']].forEach(function (o) {
        seg.appendChild(h('button', { type: 'button', 'class': auto === o[0] ? 'is-on' : '', 'aria-pressed': auto === o[0] ? 'true' : 'false',
          onclick: function () { auto = o[0]; drawSeg(); } }, o[1]));
      });
    }
    var fields = {};
    function card(def) {
      var p = T.provider(def.id);
      var key = h('input.input', { type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'API key', 'aria-label': def.name + ' API key' });
      key.value = p.key;
      var model = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Chosen automatically', 'aria-label': def.name + ' model' });
      model.value = S.getMeta(def.id === 'gemini' ? 'gemini_model' : 'ai_model_' + def.id, '');
      var base = def.id === 'custom' ? h('input.input', { type: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://\u2026/v1/', 'aria-label': 'Service address' }) : null;
      if (base) base.value = S.getMeta('ai_base_custom', '');
      fields[def.id] = { key: key, model: model, base: base };
      key.addEventListener('change', function () { T.save({ provider: def.id, key: key.value }); drawPick(); });
      var open = !!p.key;
      var inner = h('div.ai-fields', { hidden: !open },
        base ? h('label.field', h('span.field-label', 'Address (ending in /v1/ or similar)'), base) : null,
        h('label.field', h('span.field-label', 'API key'), key),
        h('label.field', h('span.field-label', 'Model'), model,
          h('button.btn.btn-quiet.model-pick', { type: 'button', onclick: guard(function () { pickModel(def.id); }) }, 'Choose from the list')),
        def.keyUrl ? h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.openUrl(def.keyUrl); }) }, icon('open', 16), 'Get a free key') : null);
      var head = h('button.ai-head', { type: 'button', onclick: function () { inner.hidden = !inner.hidden; } },
        h('span.ai-name', def.name), h('span.ai-state', p.key ? (def.pdf ? 'Ready; reads PDFs' : 'Ready') : 'Not set up'));
      return h('div.ai-card', head, inner);
    }
    // ---- which services are asked, and which one revises their answers into the final one
    var pickBox = h('div.ai-pick');
    function drawPick() {
      D.clear(pickBox);
      var ready = T.chain();
      if (!ready.length) { pickBox.appendChild(h('p.help-note.local-note', 'Add a key for at least one service above; then choose here which ones are asked.')); return; }
      var on = T.picked().map(function (p) { return p.id; }), rev = T.reviser();
      pickBox.appendChild(h('p.help-note.local-note', 'Every service ticked here gets the same request at the same time. With more than one, the reviser then compares their answers and writes the final one.'));
      var chips = h('div.label-cloud.ai-pick-chips');
      ready.forEach(function (p) {
        var isOn = on.indexOf(p.id) >= 0;
        chips.appendChild(h('button.label-chip', { type: 'button', 'class': isOn ? 'is-on' : '', 'aria-pressed': isOn ? 'true' : 'false', style: '--c:' + labelColour(p.name),
          onclick: function () {
            var next = isOn ? on.filter(function (x) { return x !== p.id; }) : on.concat([p.id]);
            if (!next.length) { D.toast('Keep at least one'); return; }
            T.setPicked(next.length === ready.length ? [] : next);
            drawPick();
          } }, p.name));
      });
      pickBox.appendChild(chips);
      if (on.length > 1) {
        var seg3 = h('div.segment.segment-inline.ai-reviser');
        T.picked().forEach(function (p) {
          seg3.appendChild(h('button', { type: 'button', 'class': rev && rev.id === p.id ? 'is-on' : '', 'aria-pressed': rev && rev.id === p.id ? 'true' : 'false',
            onclick: function () { T.setReviser(p.id); drawPick(); } }, p.name));
        });
        pickBox.appendChild(h('div.field', h('span.field-label', 'Reviser (writes the final answer)'), seg3));
      }
    }
    // ---- the request for keywords, editable (the paper and your keyword list are always added after it)
    var promptBox = h('textarea.input.ai-prompt', { rows: 12, spellcheck: 'false', 'aria-label': 'The request for keywords' });
    promptBox.value = T.keywordPrompt();
    var promptField = h('div.field',
      h('span.field-label', 'The request for keywords'), promptBox,
      h('span.local-pct', 'The paper (title, journal, year, keywords, abstract) and the keywords you already use are added after it.'),
      h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { promptBox.value = T.KEYWORD_PROMPT; } }, 'Back to the original'));

    function persist() {
      T.setKeywordPrompt(promptBox.value);
      T.PROVIDERS.forEach(function (def) {
        var f = fields[def.id];
        T.save({ provider: def.id, key: f.key.value, model: f.model.value, base: f.base ? f.base.value : undefined });
      });
      T.save({ auto: auto });
    }
    function pickModel(id) {
      persist();
      var p = T.provider(id);
      if (!p.key) { D.toast('Enter the key first.'); return; }
      var b = D.busy('Asking ' + p.name + ' for its models\u2026');
      T.listModels(p, guard(function (models) {
        b.close();
        if (!models.length) { D.dialog({ title: 'No models listed', body: p.name + ' did not list any models for this key. Check the key.', cancel: 'Close' }); return; }
        var best = T.choose(p, models);
        D.actionSheet('Models at ' + p.name, models.slice(0, 60).map(function (m) {
          return { label: m, hint: m === best ? 'Suggested' : '', action: function () { fields[id].model.value = m; } };
        }));
      }));
    }
    // Test: every service with a key asked at once who it is; each answer shows as it comes
    var testBox = h('div.ai-test');
    function test() {
      persist();
      var ready = T.chain();
      if (!ready.length) { D.toast('Add at least one key first.'); return; }
      D.clear(testBox);
      ready.forEach(function (p) {
        var t0 = Date.now(), state = h('span.ai-test-state', 'Asking\u2026'), said = h('p.ai-test-answer.selectable');
        var row = h('div.ai-test-row.is-busy', h('div.ai-test-head', h('b', p.name), p.model ? h('span.ai-test-model', p.model) : null, state), said);
        testBox.appendChild(row);
        var tick = root.setInterval(function () { if (!row.isConnected) { root.clearInterval(tick); return; } state.textContent = 'Asking\u2026 ' + Math.round((Date.now() - t0) / 1000) + ' s'; }, 1000);
        T.ask(p, 'Which model are you, what is your context size, quota, and version? Answer in a few short lines.', guard(function (err, text) {
          root.clearInterval(tick);
          row.classList.remove('is-busy');
          row.classList.toggle('is-failed', !!err);
          state.textContent = (err ? 'Failed' : 'Answered') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s';
          said.textContent = err ? err.message : String(text || '').trim().slice(0, 1200);
        }));
      });
    }
    form.appendChild(h('p.form-lead', 'AI proposes keywords for your references, tidies your keywords and writes summaries on request, through online services with a free allowance and your own key. Ask one, or several at once: a reviser then merges their answers. When a service fails or runs out for the day, the others carry on.'));
    form.appendChild(h('h2.form-section', 'Services'));
    T.PROVIDERS.forEach(function (def) { form.appendChild(card(def)); });
    form.appendChild(h('h2.form-section', 'Ask'));
    form.appendChild(pickBox);
    form.appendChild(h('h2.form-section', 'Request'));
    form.appendChild(promptField);
    drawSeg();
    drawPick();
    form.appendChild(h('div.field', h('span.field-label', 'When a reference is added'), seg));
    form.appendChild(h('h2.form-section', 'What is sent'));
    form.appendChild(h('p.form-lead', 'For the one reference: title, journal, year, keywords and abstract, plus your list of keywords; for a summary, Gemini gets the PDF itself and the others the text of its first pages (summaries never use the abstract). Never your notes, and nothing else from the library. Keys are never in exports or backups.'));
    form.appendChild(h('div.stack-inline', h('button.btn.btn-outline', { type: 'button', onclick: guard(test) }, 'Test')));
    form.appendChild(testBox);
    // your keys kept on your Tesseract account (encrypted), so a reinstall does not ask for them again
    var keep = h('input', { type: 'checkbox', 'aria-label': 'Keep keys on my account' });
    keep.checked = keysKeptOn();
    keep.addEventListener('change', guard(function () { setKeysKept(keep.checked); }));
    form.appendChild(h('label.ai-fulltext.keep-keys', keep, h('span', h('span.ai-fulltext-title', 'Keep keys on my account'),
      h('span.ai-fulltext-sub', 'Encrypted; a reinstall does not ask again'))));
    var view = frame('AI services', null, form,
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        persist();
        pop();
        var pk = T.picked();
        D.toast(!T.configured() ? 'AI is off' : pk.length > 1 ? 'AI is on: ' + pk.map(function (p) { return p.name; }).join(', ') + ', revised by ' + T.reviser().name : 'AI is on: ' + pk[0].name);
      }) }, 'Save'));
    push(view);
  }

  // =====================================================================
  // Summaries (Gemini): shown on request, saved only if asked
  // =====================================================================

  /** Paragraphs, and lines starting with "- " as a list. */
  function summaryNodes(text) {
    var out = [], list = null;
    text.split(/\n+/).forEach(function (line) {
      var m = /^\s*-\s+(.*)$/.exec(line);
      if (m) {
        if (!list) { list = h('ul.summary-list'); out.push(list); }
        var k = /^([^:]{3,60}):\s*(.*)$/.exec(m[1]);
        list.appendChild(k ? h('li', h('b', k[1] + ': '), k[2]) : h('li', m[1]));
      } else { list = null; if (line.trim()) out.push(h('p', line)); }
    });
    return out;
  }

  function openSummary(id) {
    var ref = S.get(id);
    if (!ref) return;
    if (!T.configured()) { openTagSetup(); return; }
    if (!ref.pdf) { D.dialog({ title: 'No PDF', body: 'Summaries are made from the PDF, not the abstract. Attach the PDF to this reference first.', cancel: 'Close' }); return; }
    chooseAi('Summary from AI', 'Summarise', null, function () { runSummary(id); });
  }
  function runSummary(id) {
    var ref = S.get(id);
    if (!ref) return;
    var b = D.busy(aiNames() + ' ' + (T.picked().length > 1 ? 'are' : 'is') + ' reading the PDF\u2026');
    T.summarize(ref, guard(function (err, text, info) {
      b.close();
      if (err) { D.dialog({ title: 'No summary', body: err.message, cancel: 'Close' }); return; }
      var entry;
      entry = D.sheet({ title: 'Summary' }, [
        h('div.summary-text.selectable', summaryNodes(text)),
        h('p.sheet-note', ({ pdf: 'Made from the PDF', pages: 'Made from the PDF\u2019s first pages'}[info.from] || 'Made') + ' by ' + info.name + '. Check it against the paper.'),
        h('div.sheet-pad', h('div.sheet-buttons',
          h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Close'),
          h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
            patchRef(id, function (r) {
              var block = 'Summary (' + info.name + ', ' + U.isoDay(Date.now()) + '):\n' + text;
              r.notes = r.notes ? r.notes + '\n\n' + block : block;
            });
            entry.close();
            var cur = top();
            if (cur && cur.refId === id && cur.onShow) cur.onShow();
            D.toast('Summary saved to the note');
          }) }, 'Save to note')))
      ]);
    }));
  }

  /** Replace a preprint's details with its journal version's, keeping tags, note, star and PDF. */
  function switchToPublished(id, doi) {
    var b = D.busy('Fetching the journal version\u2026');
    L.lookupDoi(doi, guard(function (err, found) {
      b.close();
      if (err) { D.dialog({ title: 'Not found', body: err.message, cancel: 'Close' }); return; }
      var old = S.get(id);
      if (!old) return;
      var fresh = M.normalizeRef(found);
      fresh.tags = old.tags;
      fresh.notes = (old.notes ? old.notes + '\n' : '') + 'Preprint: ' + (old.doi || old.url);
      fresh.citekey = old.citekey;
      S.update(id, fresh);
      N.checkOne(id, function () { var cur = top(); if (cur && cur.refId === id && cur.onShow) cur.onShow(); });
      refreshLibrary(false);
      var cur = top();
      if (cur && cur.refId === id && cur.onShow) cur.onShow();
      D.toast('Now showing the journal version');
    }));
  }

  // =====================================================================
  // Scanning (text read on the phone, then looked up)
  // =====================================================================

  /** Guess the most title-like lines: long, mostly words, not affiliations or journal furniture. */
  function titleGuess(text) {
    var lines = String(text).split(/\n+/).map(function (l) { return U.cleanLine(l); }).filter(function (l) {
      if (l.length < 12 || l.length > 220) return false;
      if (/@|https?:|www\.|universit|department|institute|hospital|received|accepted|copyright|\u00a9|abstract|keywords|corresponding/i.test(l)) return false;
      var letters = (l.match(/[A-Za-z\u00c0-\u024f]/g) || []).length;
      return letters / l.length > 0.6;
    });
    lines.sort(function (a, b) { return b.length - a.length; });
    return lines.slice(0, 2).join(' ').slice(0, 260);
  }

  function handleOcr(ev) {
    if (!ev.ok) { D.toast(ev.message || 'No text could be read from that image.'); return; }
    var ids = P.findIdentifiers(ev.text);
    if (ids.dois.length || ids.pmids.length) { lookupFlow(ids, ev.text); return; }
    var area = h('textarea.input.is-serif', { rows: '4', 'aria-label': 'Text to search for' });
    area.value = titleGuess(ev.text);
    var entry = D.sheet({ title: 'Find this paper' }, h('div.sheet-pad',
      h('p.sheet-note.flush', 'No DOI was found in the image. This looks like the title; shorten it to the words you are sure of.'),
      area,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          var q = U.cleanLine(area.value);
          if (q.length < 3) { area.focus(); return; }
          entry.close();
          searchOnline(q);
        }) }, 'Search online'))));
  }

  // =====================================================================
  // A paper someone brought in (Public library, a message thread): a box that opens to a preview with Add to library
  // =====================================================================

  // a date as milliseconds; sorting asks for each paper's date many times, so each date text is read once
  var whenMemo = Object.create(null);
  function whenOf(at) {
    var k = String(at === null || at === undefined ? '' : at);
    var got = whenMemo[k];
    if (got !== undefined) return got;
    var t = Date.parse(/^\d{4}$/.test(at || '') ? at + '-07-01' : /^\d{4}-\d{2}$/.test(at || '') ? at + '-15' : at);
    return (whenMemo[k] = isNaN(t) ? 0 : t);
  }
  /** For the time slider: when a date's period ends (a year: its last day, a month: its last day; a full date: that day),
   *  so a paper dated only 2026 counts as recent all year. 0 when there is no date. */
  function endOf(at) {
    var s = String(at === null || at === undefined ? '' : at);
    var t = /^\d{4}$/.test(s) ? Date.parse(s + '-12-31') : /^\d{4}-\d{2}$/.test(s) ? Date.parse(s + '-01') + 31 * 86400000 - 1 : Date.parse(s);
    return isNaN(t) ? 0 : t;
  }

  var ROLE = { shared: 'shared this', sent: 'sent this', published: 'published this', journal: 'published this', search: 'matched this' };

  // Standard abbreviations of words in journal titles (ISO 4 style, as in PubMed): Nature Neuroscience -> Nat Neurosci.
  var JOURNAL_WORDS = {
    academy: 'Acad', acta: 'Acta', advances: 'Adv', aging: 'Aging', alzheimers: 'Alzheimers', american: 'Am', analytical: 'Anal', anatomy: 'Anat',
    annals: 'Ann', annual: 'Annu', applied: 'Appl', archives: 'Arch', association: 'Assoc', behavior: 'Behav', behavioral: 'Behav', behavioural: 'Behav',
    biochemistry: 'Biochem', biochemical: 'Biochem', bioinformatics: 'Bioinformatics', biological: 'Biol', biology: 'Biol', biomedical: 'Biomed',
    biomedicine: 'Biomed', biophysics: 'Biophys', biophysical: 'Biophys', biotechnology: 'Biotechnol', brain: 'Brain', british: 'Br', bulletin: 'Bull',
    cancer: 'Cancer', cardiology: 'Cardiol', cell: 'Cell', cellular: 'Cell', cerebral: 'Cereb', chemical: 'Chem', chemistry: 'Chem', clinical: 'Clin',
    cognitive: 'Cogn', communications: 'Commun', comparative: 'Comp', computational: 'Comput', current: 'Curr', dementia: 'Dement', development: 'Dev',
    developmental: 'Dev', disease: 'Dis', diseases: 'Dis', disorders: 'Disord', ecology: 'Ecol', endocrinology: 'Endocrinol', engineering: 'Eng',
    environmental: 'Environ', epidemiology: 'Epidemiol', european: 'Eur', evolution: 'Evol', evolutionary: 'Evol', experimental: 'Exp', frontiers: 'Front',
    general: 'Gen', genetics: 'Genet', genomics: 'Genomics', geriatric: 'Geriatr', health: 'Health', human: 'Hum', immunology: 'Immunol', international: 'Int',
    investigation: 'Invest', journal: 'J', letters: 'Lett', medical: 'Med', medicine: 'Med', metabolism: 'Metab', methods: 'Methods', microbiology: 'Microbiol',
    molecular: 'Mol', national: 'Natl', nature: 'Nat', neural: 'Neural', neurobiology: 'Neurobiol', neurochemistry: 'Neurochem', neurodegeneration: 'Neurodegener',
    neurological: 'Neurol', neurology: 'Neurol', neuropathologica: 'Neuropathol', neuropathology: 'Neuropathol', neurophysiology: 'Neurophysiol',
    neuropsychopharmacology: 'Neuropsychopharmacol', neuroscience: 'Neurosci', neurosciences: 'Neurosci', neurosurgery: 'Neurosurg', nucleic: 'Nucleic',
    oncology: 'Oncol', opinion: 'Opin', pathology: 'Pathol', pharmacology: 'Pharmacol', physical: 'Phys', physics: 'Phys', physiology: 'Physiol',
    proceedings: 'Proc', psychiatric: 'Psychiatr', psychiatry: 'Psychiatry', psychological: 'Psychol', psychology: 'Psychol', public: 'Public',
    quarterly: 'Q', research: 'Res', review: 'Rev', reviews: 'Rev', royal: 'R', science: 'Sci', sciences: 'Sci', scientific: 'Sci', society: 'Soc',
    surgery: 'Surg', systems: 'Syst', technology: 'Technol', therapy: 'Ther', translational: 'Transl', united: 'U', states: 'S'
  };
  var JOURNAL_SKIP = { of: 1, the: 1, and: 1, '&': 1, in: 1, for: 1, on: 1 };

  /** A journal's name for a tag: as it is when short, else abbreviated word by word (Acta Neuropathologica -> Acta Neuropathol). */
  // journals whose short name is not made from their words
  var JOURNAL_KNOWN = { 'proceedings of the national academy of sciences of the united states of america': 'Proc Natl Acad Sci USA',
    'proceedings of the national academy of sciences': 'Proc Natl Acad Sci USA', 'pnas': 'PNAS' };
  function shortJournal(name) {
    name = String(name || '').replace(/\s*[:(].*$/, '').trim();
    var known = JOURNAL_KNOWN[U.fold(name)];
    if (known) return known;
    if (name.length <= 16) return name;
    var words = name.split(/\s+/);
    if (words.length === 1) return name;
    return words.filter(function (w) { return !JOURNAL_SKIP[w.toLowerCase()]; }).map(function (w) {
      var k = U.fold(w).replace(/[^a-z]/g, ''), short = JOURNAL_WORDS[k];
      // a word kept whole keeps its apostrophe (Alzheimer's, not Alzheimers)
      if (short && /['\u2019]/.test(w) && short.toLowerCase() === k) return w.replace(/[.,]$/, '');
      return short || w.replace(/[.,]$/, '');
    }).join(' ');
  }

  /** The keyword groups (words joined by commas, all must appear) that a folded title and abstract match. */
  /**
   * Who brought a paper in, pooled: the authors you read ("wrote this") and the journal ("published this", or "wrote this
   * in" after the authors), then the keyword tags it matched once; searches likewise ("matched this"); each share or send on its own line.
   */
  /**
   * A Concept as a chip, wherever it appears (logic strings, matched keywords): a dashed border, and the number of
   * keywords it holds in front of its name. concepts: whose Concepts (someone else's shared logic), else yours.
   */
  function conceptTag(name, spec, concepts, noCount) {
    var ck = TESS.logic.canonWords(name).join(' ');
    var c = (concepts || S.concepts()).filter(function (x) { return x && x.name && TESS.logic.canonWords(x.name).join(' ') === ck; })[0];
    var n = c ? (c.words || []).length : 0;
    return h(spec || 'span.kw-chip', { 'class': 'is-concept' + (c ? '' : ' is-missing'), style: '--c:' + labelColour(name),
      title: c ? (c.words || []).join(', ') : 'No such Concept' }, noCount ? null : h('span.concept-n', String(n)), c ? c.name : name);
  }

  function sourceLines(x, noteFor, openNote) {
    var lines = [];
    function pool(role, list) {
      if (!list.length) return;
      // what brought it in, as the logic says it: a Concept used in the logic stays that Concept (@name), a keyword stays
      // the keyword
      var words = [];
      list.forEach(function (src) {
        (src.matched || []).forEach(function (g) {
          String(g).split(',').forEach(function (w) {
            w = w.trim();
            if (!w) return;
            if (words.map(U.fold).indexOf(U.fold(w)) < 0) words.push(w);
          });
        });
      });
      words.sort(function (a, b) { return a.replace(/^@/, '').length - b.replace(/^@/, '').length; });
      function tags(l) { return l.map(function (src) { return h('span.ltag', { style: '--c:' + labelColour(src.name) }, src.name); }); }
      // names joined as in a sentence: A, B and C
      function joined(l) {
        var out = [];
        tags(l).forEach(function (t, i) { if (i) out.push(h('span.src-sep', i === l.length - 1 ? 'and' : ',')); out.push(t); });
        return out;
      }
      // the authors you read, by name only ("A, B and C"); a journal alone: "Journal published this"; both: the authors,
      // then the journal
      var who;
      if (role === 'published') {
        var au = list.filter(function (s) { return s.role === 'published'; }), jo = list.filter(function (s) { return s.role === 'journal'; });
        who = au.length && jo.length ? [joined(au), h('span.src-sep', 'in'), tags(jo)]
          : au.length ? joined(au) : [tags(jo), h('span', 'published this')];
      } else who = [tags(list), h('span', ROLE[role])];
      lines.push(h('span.pcard-src',
        h('span.src-who', who),
        words.length ? h('span.src-matched', words.map(function (w) { return w.charAt(0) === '@' ? conceptTag(w.slice(1), 'span.ltag', null, true) : h('span.ltag', { style: '--c:' + labelColour(w) }, w); })) : null));
    }
    var srcs = x.sources || [];
    pool('published', srcs.filter(function (s) { return s.role === 'published' || s.role === 'journal'; }));
    pool('search', srcs.filter(function (s) { return s.role === 'search'; }));
    srcs.filter(function (s) { return s.role === 'shared' || s.role === 'sent'; }).forEach(function (src) {
      var withNote = noteFor(src);
      lines.push(h('span.pcard-src', h('span.ltag', { style: '--c:' + labelColour(src.name) }, src.name), ' ' + ROLE[src.role] + (withNote ? ' ' : ''),
        withNote ? quiet(h('button.feed-note', { type: 'button', 'aria-label': 'Open their note', onclick: openNote }, 'with a note', icon('quill', 14))) : null));
    });
    return lines;
  }

  /** A paper in the Public library as a box: like the Personal library's, tagged with who brought it in, and how long ago. */
  function paperBox(x, ctx) {
    var r = x.ref;
    var first = r.authors && r.authors.length ? String(r.authors[0]).split(',')[0] : '';
    var who = first ? first + (r.authors.length > 1 ? ' et al.' : '') : '';
    var meta = [who, r.year ? '(' + r.year + ')' : ''].filter(function (v) { return v; }).join(' ');
    var role = x.sources && x.sources[0] ? x.sources[0].role : '';
    var pubAt = r.published || (x.share && x.share.published) || (role === 'published' || role === 'journal' || role === 'search' ? x.at : '');
    var pubDays = pubAt ? (Date.now() - whenOf(pubAt)) / 86400000 : Infinity;
    var ago = pubDays < 365 && /^\d{4}-\d/.test(String(pubAt)) ? agoText(pubAt) : '';
    var noteShown = false;
    function openNote() {
      if (!card.classList.contains('is-open')) toggleFeedPreview(card, x, ctx);
      var n = card.querySelector('.sender-note');
      if (n) root.setTimeout(function () { n.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 260);
    }
    var card = h('div.pcard', { role: 'listitem', tabindex: '0', 'aria-label': (r.title || 'Untitled') + (meta ? ', ' + meta : '') },
      h('div.pcard-head',
        h('span.pcard-title', r.title || 'Untitled'),
        meta || r.journal || ago ? h('span.pcard-meta', meta, r.journal ? h('i', (meta ? ' ' : '') + r.journal) : null,
          ago ? h('span.pcard-ago', ((meta || r.journal) ? ' ' : '') + '(' + ago + ')') : null) : null,
        h('span.pcard-tags', sourceLines(x, function (src) {
          var withNote = !noteShown && x.share && x.share.note && (src.role === 'shared' || src.role === 'sent');
          if (withNote) noteShown = true;
          return withNote;
        }, openNote))),
      h('div.pcard-fold', h('div.pcard-fold-inner')));
    if (ctx.panel && !card.swipeOf) card.swipeOf = { x: x, ctx: ctx };   // its Share button opens the panel's box
    if (x.copied) markCopied(card, true);
    if (ctx.isLow && ctx.isLow(x)) markLow(card, true);
    var rk = TESS.records && TESS.records.known(r);
    if (retractedRef(r) || (rk && rk.retracted)) markRetracted(card, true);
    // a journal paper with a preprint beside it: the purple mark (a preprint itself shows its server as its journal)
    if (r._pair && !(TESS.records && TESS.records.isPreprint(r))) {
      var mline = card.querySelector('.pcard-meta');
      if (mline) mline.appendChild(h('span.badge-preprint', 'Preprint version'));
    }
    card.addEventListener('click', guard(function (e) {
      if (card.swipedAt && Date.now() - card.swipedAt < 400) { e.preventDefault(); return; }
      if (textChosen()) return;   // held to select text: the paper stays as it is
      toggleFeedPreview(card, x, ctx);
    }));
    if (ctx.swipe) swipeable(card, x, ctx);
    return card;
  }

  /** A low-priority paper: a faint grey outline, fainter text, and a line saying so. */
  function markLow(card, on) {
    card.classList.toggle('is-low', on);
    var head = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-lowline');
    if (on && !line && head) head.appendChild(h('span.pcard-lowline', 'This paper is out of scope. Tap to override.'));
    if (!on && line) line.parentNode.removeChild(line);
  }

  /**
   * Swiping a paper (finger or mouse).
   * With ctx.panel (the Personal and Public libraries): to the right, the paper's panel opens under its title (its note,
   * kept as it is typed, Send privately, Share publicly); while it is open, nothing swipes (its tick, or a tap
   * elsewhere, closes it). To the left: in the Public library out of scope (or that taken back), in the Personal library
   * marked to be removed (faint, removed when you leave the library; swiped right, it is kept).
   * With ctx.saveBySwipe too (the Public library): the first swipe to the right saves it to your Personal library (green);
   * the next opens its panel.
   * Without ctx.panel (another member's library): to the right, letting go adds it to your library.
   */
  function swipeable(card, x, ctx) {
    var head = card.querySelector('.pcard-head');
    // an open paper moves as a whole: its head, its panel and its opened part (abstract, buttons)
    function moving() {
      var list = [head], pn = card.querySelector('.pcard-panel'), f = card.classList.contains('is-open') ? card.querySelector('.pcard-fold') : null;
      if (pn) list.push(pn);
      if (f) list.push(f);
      return list;
    }
    function slide(v) { moving().forEach(function (n) { n.style.transform = v; }); }
    var under = h('div.swipe-under', { 'aria-hidden': 'true' },
      h('span.swipe-add', h('span.swipe-word')), h('span.swipe-low', h('span.swipe-low-word')));
    card.insertBefore(under, card.firstChild);
    card.classList.add('is-swipeable');
    card.swipeOf = { x: x, ctx: ctx };   // to open its panel again (after the pen's form)
    var st = null;
    function step() { return Math.max(48, card.clientWidth * 0.16); }
    function show(dx) {
      var low = ctx.isLow(x), doomed = ctx.isDoomed ? ctx.isDoomed(x) : false;
      slide('translateX(' + dx + 'px)');
      var right = dx > 0;
      under.classList.toggle('to-right', right);
      under.classList.toggle('to-left', !right);
      var word = under.querySelector('.swipe-word');
      var bySave = ctx.saveBySwipe && !low && !card.querySelector('.pcard-panel') && !card.classList.contains('is-copied');
      if (right && (ctx.panel || low || doomed) && !bySave) {
        var armed = dx >= step();
        st.level = armed ? 1 : 0;
        word.textContent = low || doomed ? (armed ? (doomed ? 'Keep it' : ctx.saveBySwipe ? 'Save to your Personal library' : 'Back in scope') : '') :
          card.querySelector('.pcard-panel') ? (armed ? 'Close' : '') : (armed ? 'Share' : 'Keep going');
        under.classList.toggle('is-armed', armed);
        card.classList.toggle('arm-ok', armed);
        card.classList.remove('arm-low');
      } else if (right) {
        var n = dx >= step() ? 1 : 0;
        if (st.level !== n && n && bridge && bridge.vibrate) { try { bridge.vibrate(12); } catch (e) { /* no vibration */ } }
        st.level = n;
        word.textContent = n ? (ctx.saveWords ? 'Save to your Personal library' : 'Add to your library') : ctx.rightHint || 'Keep going to add';
        under.classList.toggle('is-armed', n > 0);
        // the outline says, as it goes, what letting go now does: green, it is added
        card.classList.toggle('arm-ok', n > 0);
        card.classList.remove('arm-low');
      } else if (card.querySelector('.pcard-panel')) {
        // the panel open: a swipe to the left only closes it
        var armedC = -dx >= step();
        st.level = armedC ? -1 : 0;
        under.querySelector('.swipe-low-word').textContent = armedC ? 'Close' : '';
        under.classList.toggle('is-armed', armedC);
        card.classList.toggle('arm-ok', armedC);
        card.classList.remove('arm-low');
      } else {
        var armedL = -dx >= step();
        st.level = armedL ? -1 : 0;
        under.querySelector('.swipe-low-word').textContent = doomed ? 'Keep it' : low ? 'Back in scope' : ctx.leftWord || 'Out of scope';
        under.classList.toggle('is-armed', armedL);
        // bright red: letting go marks it low priority, or to be removed (green: no longer low priority, or kept)
        card.classList.toggle('arm-low', armedL && !low && !doomed);
        card.classList.toggle('arm-ok', armedL && (low || doomed));
      }
    }
    function end(commit) {
      if (!st) return;
      var s0 = st;
      st = null;
      var moved = moving();
      moved.forEach(function (n) { n.classList.add('is-returning'); n.style.transform = ''; });
      card.classList.remove('arm-ok', 'arm-low');
      root.setTimeout(function () { moved.forEach(function (n) { n.classList.remove('is-returning'); }); card.classList.remove('is-swiping'); under.className = 'swipe-under'; }, 220);
      if (!commit || !s0.on) return;
      card.swipedAt = Date.now();
      var low = ctx.isLow(x), doomed = ctx.isDoomed ? ctx.isDoomed(x) : false;
      // the panel open: a swipe to the left only closes it (nothing marked, nothing removed)
      if (s0.dx < 0 && card.querySelector('.pcard-panel')) { if (s0.level === -1) closePanel(card); return; }
      // marked to be removed: a swipe either way only takes that back (no panel)
      if (doomed && s0.level !== 0) { ctx.undoom(x, card); return; }
      if (s0.dx > 0 && low && s0.dx >= step()) {
        // Public library: straight to green, saved to your Personal library (never back to neutral)
        if (ctx.saveBySwipe && !card.classList.contains('is-copied')) ctx.add(x, card);
        ctx.setLow(x, false, card);
        return;
      }
      if (s0.dx < 0 && s0.level === -1) {
        if (card.classList.contains('is-open')) card.classList.remove('is-open');   // swiped away: the open paper closes
        closePanel(card);
        if (ctx.left) ctx.left(x, card); else ctx.setLow(x, !low, card);
        return;
      }
      if (s0.dx > 0 && s0.level > 0 && card.classList.contains('is-open')) card.classList.remove('is-open');   // the abstract closes
      // Public library: the first swipe saves it (green, in your Personal library), the next opens its panel
      if (s0.dx > 0 && ctx.saveBySwipe && !card.querySelector('.pcard-panel') && !card.classList.contains('is-copied') && s0.level > 0) { ctx.add(x, card); return; }
      // swiped right again (Public library), or once (Personal library): the share box, with your note on the paper
      if (s0.dx > 0 && ctx.panel && s0.level > 0) { if (ctx.saveBySwipe) togglePanel(card, x, ctx); else toggleShareButton(card, x, ctx); return; }
      if (s0.dx > 0 && !ctx.panel && s0.level > 0) ctx.add(x, card);
    }
    // a red paper (out of scope, or to be removed) does not swipe: a tap keeps it (before anything else hears the tap)
    function isRed() { return card.classList.contains('is-low') || card.classList.contains('is-doomed'); }
    var redDown = null;   // where the finger last went down on the paper (a tap moves less than 10px)
    card.addEventListener('pointerdown', function (e) { redDown = { x: e.clientX, y: e.clientY }; }, true);
    card.addEventListener('click', guard(function (e) {
      if (!isRed() || e.target.closest('.pcard-panel, .swipe-under')) return;
      // the click that ends a swipe (the one that just made it red, or a drag on it now) is not a tap
      var dragged = redDown && (Math.abs(e.clientX - redDown.x) > 10 || Math.abs(e.clientY - redDown.y) > 10);
      if (dragged) { e.stopPropagation(); e.preventDefault(); return; }
      e.stopPropagation(); e.preventDefault();
      var doomed = ctx.isDoomed ? ctx.isDoomed(x) : false;
      if (doomed && ctx.undoom) { ctx.undoom(x, card); return; }
      if (ctx.setLow) ctx.setLow(x, false, card);
    }), true);
    // a swipe starts on the paper's head or, when it is open, anywhere on it (not on its buttons, links or fields)
    card.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.target.closest('.swipe-under')) return;
      if (isRed()) return;   // red: no swiping
      if (!e.target.closest('.pcard-head') && !e.target.closest('.pcard-panel') && !(card.classList.contains('is-open') && e.target.closest('.pcard-fold'))) return;
      if (e.target.closest('button, a, input, textarea, select') || ctx.off && ctx.off()) return;
      if (panelCard) return;   // a panel open: no swiping (its tick, or a tap elsewhere, closes it)
      st = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, dx: 0, level: 0 };
    });
    card.addEventListener('pointermove', function (e) {
      if (!st || e.pointerId !== st.id) return;
      var dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.on) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }   // a scroll
        if (Math.abs(dx) < 12 || Math.abs(dx) < 1.4 * Math.abs(dy)) return;
        st.on = true;
        if (panelCard && panelCard !== card) closePanel(panelCard);   // swiping another paper closes the open panel
        under.style.setProperty('--swipe-h', moving().reduce(function (t, n) { return t + n.offsetHeight; }, 0) + 'px');
        // an open paper is tall: the words come where the finger is, not in the middle
        var tall = card.classList.contains('is-open') || !!card.querySelector('.pcard-panel');
        under.classList.toggle('at-finger', tall);
        if (tall) under.style.setProperty('--swipe-y', Math.max(0, st.y - card.getBoundingClientRect().top) + 'px');
        card.classList.add('is-swiping');
        try { card.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
      }
      if (ctx.noLeft && dx < 0 && !card.querySelector('.pcard-panel')) dx = 0;
      if (ctx.saveBySwipe && dx < 0 && ctx.isLow(x)) dx = 0;   // out of scope already: only a swipe to the right
      st.dx = dx;
      if (e.cancelable) e.preventDefault();
      show(dx);
    });
    card.addEventListener('pointerup', guard(function (e) { if (st && e.pointerId === st.id) end(true); }));
    card.addEventListener('pointercancel', function () { end(false); });
  }

  // ---------------------------------------------------------------- a paper's panel (swiped right)
  // Under the title: the paper's note, kept as it is typed, then Send privately, Share publicly, Send to third-party
  // app and the tick. One panel open at a time;
  // tapping or swiping another paper closes it. The abstract does not open with it.
  var panelCard = null;

  function closePanel(card) {
    if (!card) return;
    var pn = card.querySelector('.pcard-panel');
    if (pn) { if (pn.flush) pn.flush(); pn.parentNode.removeChild(pn); }
    var pen = card.querySelector('.panel-edit');
    if (pen) pen.parentNode.removeChild(pen);
    card.classList.remove('has-panel', 'has-pub-panel');
    if (panelCard === card) panelCard = null;
    // a saved Public library paper keeps its own pen on its green line
    if (card.classList.contains('is-copied') && card.querySelector('.pcard-copied')) markCopied(card, true);
  }
  // another paper tapped: closed when the tap ends (closing it as the finger comes down would move the papers under it,
  // and a hold there would not start); another paper swiped: closed as the swipe starts (swipeable)
  // A tap on a paper (outside the panel's own pen, note and buttons) only closes the panel, its note kept: no
  // abstract opens, no PDF is looked for.
  var downAt = null;
  root.document.addEventListener('pointerdown', function (e) { downAt = { x: e.clientX, y: e.clientY }; }, true);
  root.document.addEventListener('click', function (e) {
    if (!panelCard) return;
    // a drag (a swipe, which does nothing while the panel is open), not a tap: the panel stays, nothing opens
    if (downAt && Math.abs(e.clientX - downAt.x) + Math.abs(e.clientY - downAt.y) > 16 && e.target.closest && e.target.closest('.pcard') && !e.target.closest('.pcard-panel')) {
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (!root.document.body.contains(panelCard)) { panelCard = null; return; }
    var c = e.target.closest ? e.target.closest('.pcard') : null;
    if (c === panelCard && e.target.closest('.pcard-panel, .panel-edit')) return;
    if (c && c.swipedAt && Date.now() - c.swipedAt < 400) return;   // the click that ends a swipe (the paper ignores it)
    if (e.target.closest && e.target.closest('.overlay, .sheet, #toasts')) return;   // a dialog over it (from its buttons)
    closePanel(panelCard);
    if (c) { e.stopPropagation(); e.preventDefault(); }   // a paper tapped: nothing opens
  }, true);

  function panelKey(x) { return x.ref ? shareKey(x.ref) || 't:' + (x.ref.title || '') : 'id:' + x.id; }
  function togglePanel(card, x, ctx) {
    if (card.querySelector('.pcard-panel')) { closePanel(card); return; }
    if (panelCard) closePanel(panelCard);
    // the panel open: the abstract never is
    if (card.classList.contains('is-open')) { card.classList.remove('is-open'); card.setAttribute('aria-expanded', 'false'); placeCorner(card); }
    var built = buildPanel(card, x, ctx, function () { closePanel(card); });
    var panel = built.panel, pen = built.pen, pub = built.pub;
    var head = card.querySelector('.pcard-head');
    card.insertBefore(panel, head.nextSibling);
    // the pen: right after the paper's last keyword, as tall as the keywords
    // (a Public library paper: after "Copied to your Personal library")
    var chips = head.querySelectorAll('.pcard-tags > .ltag:not(.ltag-add)'), last = chips.length ? chips[chips.length - 1] : null;
    var copied = head.querySelector('.pcard-copied');
    if (pub && copied) {
      // the panel's pen (it opens the panel again after the form) in place of the green line's own
      var own = copied.querySelector('.panel-edit');
      if (own) copied.replaceChild(pen, own); else copied.appendChild(pen);
    }
    else if (last) last.parentNode.insertBefore(pen, last.nextSibling);
    else (head.querySelector('.pcard-meta') || head.querySelector('.pcard-title')).appendChild(pen);
    card.classList.add('has-panel');
    card.classList.toggle('has-pub-panel', pub);
    panelCard = card;
  }

  /** The panel's parts: its note, Send privately, Share publicly, Other apps and Done (onDone). */
  function buildPanel(card, x, ctx, onDone, boxed) {
    var pub = !!x.ref;                   // a Public library paper carries its reference
    var ref = pub ? x.ref : x;
    function mineId() {
      if (!pub) return x.id;
      if (x.have === undefined) x.have = S.checkDuplicates([ref])[0];
      return x.have === null || x.have === undefined ? null : x.have;
    }
    // the note: kept as it is typed (a Public library paper is saved to your Personal library with it)
    var id0 = mineId(), mine0 = id0 === null ? null : S.get(id0);
    var note = h('textarea.input.panel-note', { rows: '3', 'aria-label': 'Your note', placeholder: pub && id0 === null ? 'Write a note (saves the paper with it)' : 'Your note on this paper (optional)' });
    note.value = mine0 && mine0.notes ? mine0.notes : '';
    var timer = null, lastSaved = note.value;
    function saveNote() {
      timer = null;
      var text = note.value;
      if (text === lastSaved) return;
      var id = mineId();
      if (id === null) {
        if (!text.trim()) return;
        ctx.add(x, card);
        id = mineId();
      }
      if (id === null) return;
      patchRef(id, function (fresh) { fresh.notes = text; });
      lastSaved = text;
      if (!pub) x.hasNote = !!text.trim();
      refreshLibrary(false);
      // the open paper shows the note as it now is
      var area = card.querySelector('.pv-note-area');
      if (!pub && area && card.classList.contains('is-open')) { D.clear(area); area.className = 'pv-note-area'; if (text.trim()) noteInline(card, id, 'show'); }
    }
    // the cross over the box's right corner: the note removed
    var noteX = h('button.panel-note-x', { type: 'button', 'aria-label': 'Remove the note', title: 'Remove the note', onclick: guard(function () {
      note.value = '';
      if (timer) root.clearTimeout(timer);
      saveNote();
      noteX.hidden = true;
    }) }, icon('close', 14));
    noteX.hidden = !note.value.trim();
    note.addEventListener('input', function () { noteX.hidden = !note.value.trim(); });
    note.addEventListener('input', function () { if (timer) root.clearTimeout(timer); timer = root.setTimeout(guard(saveNote), 500); });
    note.addEventListener('blur', function () { if (timer) { root.clearTimeout(timer); guard(saveNote)(); } });
    function currentNote() { return note.value.replace(/\s+/g, ' ').trim(); }
    // writing: the chips on top fold away, and the paper moves up so the box stays above the keyboard
    function keepInView() { try { note.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { note.scrollIntoView(); } }
    note.addEventListener('focus', function () {
      var v = card.closest('.view'), r0 = v ? Object.keys(roots).map(function (k) { return roots[k]; }).filter(function (rv) { return rv && rv.el === v; })[0] : null;
      if (r0 && r0.foldFilters) r0.foldFilters();
      root.setTimeout(keepInView, 350);   // after the keyboard has come up
      if (root.visualViewport) { var once = function () { root.visualViewport.removeEventListener('resize', once); root.setTimeout(keepInView, 60); }; root.visualViewport.addEventListener('resize', once); }
    });
    // the pen: the paper's form (in the Public library, its copy in your Personal library, saved by the swipe)
    var pen = h('button.panel-edit', { type: 'button', 'aria-label': 'Edit this paper', title: 'Edit', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // on the paper's head: the paper itself does not open
      var id = mineId();
      if (id === null) { ctx.add(x, card); id = mineId(); }
      if (id === null) return;
      // back from the form: the same paper's panel open again, at the same scroll
      var v = card.closest('.view'), sc = card.closest('.view-body'), top0 = sc ? sc.scrollTop : 0, key = panelKey(x);
      closePanel(card);
      openEdit(id, null, function () {
        root.setTimeout(guard(function () {
          var again = v ? Array.prototype.filter.call(v.querySelectorAll('.pcard'), function (c) { return c.swipeOf && panelKey(c.swipeOf.x) === key; })[0] : null;
          if (again && !again.querySelector('.pcard-panel')) togglePanel(again, again.swipeOf.x, again.swipeOf.ctx);
          var sc2 = v ? v.querySelector('.view-body') : null;
          if (sc2) sc2.scrollTop = top0;
        }), 0);
      });
    }) }, icon('pencil', 15));
    var panel = quiet(h('div.pcard-panel',
      h('div.panel-top', noteX),
      note,
      h('div.panel-buttons',
        h('button.btn.btn-outline.panel-send', { type: 'button', onclick: guard(function () {
          if (needNetwork(false)) return;
          // your note goes along, to change in the next step; from the box, the box closes first
          var n0 = currentNote();
          if (boxed) onDone();
          TESS.people.askSend([ref], n0);
        }) }, icon('envelope', 16), 'Send privately'),
        h('button.btn.btn-outline.panel-share', { type: 'button', onclick: guard(function () {
          if (needNetwork(true)) return;
          if (!pub) { sharePublicly([ref]); return; }
          // from the Public library: it is (or stays) in your Personal library, kept a week; said once, the first time
          function go() {
            if (mineId() === null) ctx.add(x, card);
            sharePublicly([ref], currentNote());
          }
          if (S.getMeta('public_share_told', '') === '1') { go(); return; }
          D.dialog({
            title: 'Share publicly?',
            body: 'A paper you share publicly is also kept in your Personal library, and it cannot be removed from there for a week. Share it?',
            confirm: 'Share', cancel: 'Not now',
            onConfirm: guard(function () { S.setMeta('public_share_told', '1'); go(); })
          });
        }) }, icon('dish', 16), 'Share publicly'),
        h('button.btn.btn-outline.panel-other', { type: 'button', onclick: guard(function () {
          if (demo) { D.toast('Sending and sharing are off during the tour'); return; }
          bridge.shareText(ref.title || 'A paper', shareMessage(ref));
          if (WEB && !root.navigator.share) D.toast('Copied: paste it into any app');
        }) }, icon('share', 16), 'Other apps'),
        // done: the note kept, the panel closed
        h('button.btn.btn-outline.panel-done', { type: 'button', 'aria-label': 'Done', title: 'Done', onclick: guard(function () { onDone(); }) }, icon('check', 18)))));
    panel.flush = function () { if (timer) { root.clearTimeout(timer); guard(saveNote)(); } };
    return { panel: panel, pen: pen, pub: pub };
  }

  /**
   * A Personal library paper swiped right: a Share chip on it, at the end of its keywords; tapped, the share box.
   * Swiped right again, or a touch anywhere else, and the chip goes.
   */
  function toggleShareButton(card, x, ctx) {
    var old = card.querySelector('.pcard-share-chip');
    if (old) { old.dismiss(); return; }
    var tags = card.querySelector('.pcard-tags');
    if (!tags) return;
    // a chip like the keywords, on their last row when there is room (else the next row)
    var btn = h('button.pcard-share-chip', { type: 'button', 'aria-label': 'Share this paper', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // the paper itself does not open
      btn.dismiss();
      shareBox(card, x, ctx);
    }) }, icon('share', 11), 'Share');
    tags.insertBefore(btn, tags.querySelector('.pick-tools'));
    // any touch anywhere else: back to the paper as it was (the touch then does what it would anyway)
    function away(e) { if (!btn.contains(e.target)) btn.dismiss(); }
    btn.dismiss = function () {
      root.document.removeEventListener('pointerdown', away, true);
      if (btn.parentNode) btn.parentNode.removeChild(btn);
    };
    root.setTimeout(function () { if (btn.parentNode) root.document.addEventListener('pointerdown', away, true); }, 0);
  }

  /** The Share button of a paper box: the one share sheet. */
  function shareBox(card, x, ctx) { return openShareSheet(card, x, ctx); }

  /**
   * The one share sheet, wherever a paper is shared from (a paper box, a paper's page, a search result): who sees it
   * (one person, your followers, any app) with your note, then who can open your whole Personal library. x: a Personal library record, or { ref } for any other paper (ctx.add keeps it).
   */
  function openShareSheet(card, x, ctx) {
    if (panelCard) closePanel(panelCard);
    var entry = null, r = x.ref || x;
    var built = buildPanel(card || h('div.pcard'), x, ctx || {}, function () { if (entry) entry.close(); }, true);
    built.panel.classList.add('is-boxed');
    var lib = libraryShareChoices();
    entry = D.sheet({ title: 'Share', onClose: function () { built.panel.flush(); } },
      h('div.sheet-pad.share-sheet',
        h('p.sheet-note.flush.share-box-title', r.title || ''),
        built.panel,
        lib ? [h('h2.form-section.share-sec', 'Your whole Personal library'), lib] : null));
    return entry;
  }

  /** Who can open your Personal library (read only, never notes or PDFs): private, your followers, or everyone. */
  function libraryShareChoices() {
    var P = TESS.people;
    if (!P || !P.libraryShare || demo || !(P.canShare && P.canShare())) return null;
    var box = h('div.actions.share-lib', { role: 'radiogroup', 'aria-label': 'Who can open your Personal library' });
    var CH = [['off', 'Private', 'Only you'], ['followers', 'Your followers', 'They can add it to their Libraries'], ['everyone', 'Everyone on Tesseract', 'Any member can open it']];
    function paint(now) {
      D.clear(box);
      CH.forEach(function (c) {
        var on = now === c[0];
        box.appendChild(h('button.action', { type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', onclick: guard(function () {
          if (on) return;
          if (c[0] !== 'off' && P.networkOn && !P.networkOn()) { D.toast('Switch your network on first'); return; }
          paint(c[0]);
          P.setLibraryShare(c[0], function () { paint(P.libraryShare()); });
        }) }, h('span.action-icon', h('span.radio-dot')), h('span.action-text', h('span.action-label', c[1]), h('span.action-hint', c[2]))));
      });
    }
    paint(P.libraryShare());
    return box;
  }

  // ---------------------------------------------------------------- papers to be removed (Personal library, swiped left)
  // Faint, with a line saying so; removed when you leave the library (another tab, or the app put away); swiped right,
  // kept.
  var doomed = {};
  function markDoomed(card, on) {
    card.classList.toggle('is-doomed', on);
    var hd = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-doomline');
    if (on && !line && hd) hd.appendChild(h('span.pcard-doomline', 'This paper will be deleted. Tap to override.'));
    if (!on && line) line.parentNode.removeChild(line);
  }
  function removeDoomed() {
    var ids = Object.keys(doomed).map(Number);
    if (!ids.length) return;
    doomed = {};
    var n = 0;
    ids.forEach(function (id) {
      if (!S.get(id) || heldUntil(S.get(id))) return;
      lowerInPublic([S.get(id)]);
      var file = S.remove(id);
      if (file) bridge.deleteFile(file);
      n++;
    });
    if (!n) return;
    refreshLibrary(false);
    syncTabs();
    D.toast(n === 1 ? 'Paper removed from your library' : n + ' papers removed from your library');
  }
  root.document.addEventListener('visibilitychange', function () { if (root.document.visibilityState === 'hidden') guard(removeDoomed)(); });

  /** A paper copied to the Personal library: a green border, and a line saying so (shareHint: and how to share it). */
  function markCopied(card, shareHint) {
    card.classList.add('is-copied');
    var head = card.querySelector('.pcard-head'), old = card.querySelector('.pcard-copied');
    var pen = old ? old.querySelector('.panel-edit') : null;   // the panel open: its pen stays on the line
    if (old) old.parentNode.removeChild(old);
    // saved: the pen edits its copy in your Personal library (keywords, note and the rest), as there
    if (!pen && card.swipeOf) pen = h('button.panel-edit', { type: 'button', 'aria-label': 'Edit this paper', title: 'Edit', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // the paper itself does not open
      var x = card.swipeOf.x, id = x.have;
      if (id === undefined || id === null) id = S.checkDuplicates([x.ref])[0];
      if (id === null || id === undefined) return;
      openEdit(id, null, function () { refreshLibrary(false); });
    }) }, icon('pencil', 15));
    var shareBtn = shareHint && card.swipeOf ? h('button.copied-share', { type: 'button', 'aria-label': 'Share this paper', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // the paper itself does not open
      shareBox(card, card.swipeOf.x, card.swipeOf.ctx);
    }) }, icon('share', 13), 'Share') : null;
    if (head) head.appendChild(h('span.pcard-copied', icon('check', 12), 'Copied to your Personal library', pen, shareBtn));
  }

  /** Adds a Public library paper to the Personal library. Returns its id. */
  function addFromPublic(x) {
    var r = x.ref, share = x.share;
    var have = x.have;
    if (have === undefined) have = S.checkDuplicates([r])[0];
    var id = have;
    if (have === null || have === undefined) {
      var res = S.importRefs([r]);
      id = res.ids[0];
      // the note that came with it is kept as the paper's own note
      if (share && share.note && id) patchRef(id, function (fresh) { fresh.notes = U.clean((fresh.notes ? fresh.notes + '\n\n' : '') + (share.by ? 'From ' + share.by.name + ': ' : '') + share.note); });
      autoSuggest(id);
    }
    if (x.feed && r._item) { S.setFeedState(r._item.key, 4); r._item.copied = true; }
    if (x.feed) (x.pairKeys || []).forEach(function (k) { S.setFeedState(k, 2); });
    x.have = id;
    x.copied = true;
    refreshLibrary(false);
    if (roots.folders && roots.folders.render) roots.folders.render();
    return id;
  }

  function toggleFeedPreview(card, x, ctx) {
    var body = ctx.scroller;
    var wrap = card.querySelector('.pcard-fold');
    var open = !card.classList.contains('is-open');
    keepInPlace(card, body, function () {
      if (open) {
        snapClose(body.querySelectorAll('.pcard.is-open'), card);
        if (!wrap.firstChild.firstChild) wrap.firstChild.appendChild(feedPreview(x, ctx));
      }
      card.classList.toggle('is-open', open);
    });
  }

  /** The open paper: authors, where it appeared, the abstract, who sent it and their note, Add to library, and a menu. */
  var followedNames = [];   // people you follow on the network, as last loaded by the Public library

  /**
   * The authors and journals you read: asked for once per author or per paper while one screen is drawn, so read once
   * and kept until either library changes (they are added and removed only here, which counts as a change).
   * { authors: [author keys, with the people you follow on the network], journals: { 'r:' + folded label: label } }
   */
  var readMemo = null;
  function readNames() {
    var at = S.generation() + '|' + OWN.generation();
    if (readMemo && readMemo.at === at && readMemo.store === S && readMemo.net === followedNames) return readMemo;
    var fs = S.follows(), journals = {};
    fs.forEach(function (f) { if (f.kind === 'journal') journals['r:' + U.fold(f.label)] = f.label; });
    var authors = fs.filter(function (f) { return f.kind === 'author'; }).map(function (f) { return f.label; }).concat(followedNames)
      .map(function (n) { return O.authorKey(n); });
    return (readMemo = { at: at, store: S, net: followedNames, authors: authors, journals: journals });
  }

  /** True for an author you read (privately) or follow on the network. */
  function knownAuthor(name) {
    var keys = readNames().authors;
    var p = String(name).split(','), flipped = p.length > 1 ? p[1].trim() + ' ' + p[0].trim() : name;   // "Noctua, Athene" as "Athene Noctua"
    return keys.some(function (k) { return O.sameAuthor(k, name) || O.sameAuthor(k, flipped); });
  }

  /**
   * The author line of an open paper. With many authors, the middle ones give way: the first ones, every author you
   * read or follow (highlighted when mark is set), and the last (senior) author always show; a gap reads "\u2026".
   */
  var MAX_AUTHORS = 12;
  function authorLine(authors, mark, rec) {
    var list = authors || [];
    var line = h('p.pv-authors.selectable');
    var known = list.map(function (a) { return knownAuthor(a); });
    var keep = list.map(function (a, i) { return list.length <= MAX_AUTHORS || i === list.length - 1 || known[i]; });
    // fill up with the first authors, as many as fit
    var room = MAX_AUTHORS - keep.filter(Boolean).length;
    for (var i = 0; i < list.length && room > 0; i++) if (!keep[i]) { keep[i] = true; room--; }
    var gap = false, first = true, hidden = 0;
    list.forEach(function (a, i) {
      if (!keep[i]) { gap = true; hidden++; return; }
      var p = String(a).split(','), name = p.length > 1 ? (p[1].trim() + ' ' + p[0].trim()) : a;
      if (!first) line.appendChild(doc.createTextNode(gap ? ', \u2026, ' : ', '));
      else if (gap) line.appendChild(doc.createTextNode('\u2026, '));
      gap = false; first = false;
      line.appendChild(mark && known[i] ? h('mark.pv-known', name) : doc.createTextNode(name));
      var orcid = rec && TESS.records ? TESS.records.orcidOf(rec, a) : '';
      if (orcid) line.appendChild(h('button.orcid-mark', { type: 'button', title: 'ORCID ' + orcid, 'aria-label': 'ORCID of ' + name,
        onclick: guard(function (e) { e.stopPropagation(); bridge.openUrl('https://orcid.org/' + orcid); }) }, 'iD'));
    });
    if (hidden) line.appendChild(h('span.pv-more', ' and ' + plural(hidden, 'other')));
    return line;
  }

  function abstractNode(text) {
    var ab = h('div.pv-abstract.selectable');
    String(text).split(/\n\s*\n/).forEach(function (para) { if (para.trim()) ab.appendChild(h('p', para.trim())); });
    return ab;
  }

  /** A retracted paper: its title bright red, and a line saying so. */
  function markRetracted(card, on) {
    if (!card) return;
    card.classList.toggle('is-retracted', !!on);
    var head = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-retracted');
    if (on && !line && head) head.insertBefore(h('span.pcard-retracted', 'Retracted: check the notice before relying on this paper'), head.children[1] || null);
    if (!on && line) line.parentNode.removeChild(line);
  }
  function retractedRef(r) {
    if (r.retracted) return true;
    var n = N.headline(r.notices);
    return !!(n && n.severe && /retract|withdraw|removal/.test(n.type));
  }

  /**
   * An open paper's full record (records.full: OpenAlex, Crossref, PubMed, Semantic Scholar): the abstract when it
   * came without one, the authors' ORCIDs, a retraction or correction, and its other version (preprint or journal)
   * with both PDFs and the publisher's page. got(rec) is told what was found.
   */
  function fillRecord(box, r, got) {
    var R = TESS.records;
    if (!R || !R.keyOf(r)) return;
    var none = box.querySelector('.pv-none');
    if (none && !R.known(r)) none.textContent = 'Looking for the abstract\u2026';
    function apply(rec) {
      if (!rec) { if (none) none.textContent = 'No abstract came with this paper.'; return; }
      var card = box.closest('.pcard');
      none = box.querySelector('.pv-none');
      if (none) {
        if (!r.abstract && rec.abstract) {
          r.abstract = rec.abstract;
          var ab = abstractNode(rec.abstract);
          if (rec.abstractFrom) ab.appendChild(h('p.pv-from-src', 'Abstract from ' + rec.abstractFrom));
          none.parentNode.replaceChild(ab, none);
        } else if (rec.summary) {
          none.parentNode.replaceChild(h('div.pv-abstract.selectable', h('p', rec.summary), h('p.pv-from-src', 'No abstract is public; this one-line summary is from Semantic Scholar.')), none);
        } else none.textContent = 'No abstract came with this paper, and none was found online.';
      }
      var al = box.querySelector('.pv-authors');
      if (al && rec.orcids && rec.orcids.length) al.parentNode.replaceChild(authorLine(r.authors, true, rec), al);
      if (rec.retracted) { r.retracted = true; markRetracted(card, true); }
      var shown = box.querySelector('.pv-notices');
      if (!shown) {
        var notes = (rec.notices || []).filter(function (n) { return n.type !== 'published'; });
        if (notes.length || rec.retracted) {
          var nb = h('div.pv-notices');
          if (rec.retracted && !notes.some(function (n) { return n.severe; })) nb.appendChild(h('p.notice.is-severe', h('b', 'Retracted. '), 'Check the notice before relying on this paper.'));
          notes.forEach(function (n) {
            nb.appendChild(h('p.notice', { 'class': n.severe ? 'is-severe' : '' }, h('b', n.label + (n.date ? ' (' + n.date + ')' : '') + '. '),
              n.severe ? 'Check the notice before relying on this paper. ' : 'The paper has a published update. ',
              n.doi ? h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: guard(function (e) { e.stopPropagation(); bridge.openUrl(M.bestUrl({ doi: n.doi })); }) }, 'Read the notice') : null));
          });
          var at = box.querySelector('.pv-abstract, .pv-none');
          box.insertBefore(nb, at || null);
        }
      }
      if (!box.querySelector('.pv-versions')) {
        var v = versionsNode(r, rec);
        if (v) box.insertBefore(v, box.querySelector('.pv-actions'));
      }
      if (got) got(rec);
    }
    var have = R.known(r);
    if (have) apply(have); else R.full(r, guard(apply));
  }

  /** A preprint and its journal version, as one: a badge, both PDFs and the publisher's page. */
  function versionsNode(r, rec) {
    var R = TESS.records, pre = R.isPreprint(r);
    var other = pre ? rec && rec.published : rec && rec.preprint;
    var pair = r._pair;   // the other version, when both came into the Public library
    if (!other && !pair) return null;
    var thisPdf = (r._pdf && r._pdf[0]) || (rec && rec.pdf) || '';
    var o = other || {};
    if (pair) o = { doi: pair.doi || o.doi, journal: pair.journal || o.journal, pdf: (pair._pdf && pair._pdf[0]) || o.pdf, url: M.bestUrl(pair) || o.url };
    var journal = pre ? o : { doi: r.doi, journal: r.journal, pdf: thisPdf, url: M.bestUrl(r) };
    var preprint = pre ? { doi: r.doi, journal: r.journal, pdf: thisPdf, url: M.bestUrl(r) } : o;
    function go(url) { return guard(function (e) { e.stopPropagation(); bridge.openUrl(url); }); }
    return h('div.pv-versions',
      h('p.pv-versions-line', pre ? null : h('span.badge-preprint', 'Preprint version'), pre
        ? 'This preprint has been published' + (journal.journal ? ' in ' : '') : ' Also out as a preprint' + (preprint.journal ? ' on ' : ''),
        h('i', pre ? (journal.journal || '') : (M.cleanJournal ? M.cleanJournal(preprint.journal || '') : preprint.journal || '')), '.'),
      h('div.pv-versions-buttons',
        journal.pdf ? h('button.btn.btn-outline.btn-small', { type: 'button', onclick: go(journal.pdf) }, icon('file', 12), 'Journal PDF') : null,
        preprint.pdf ? h('button.btn.btn-outline.btn-small', { type: 'button', onclick: go(preprint.pdf) }, icon('file', 12), 'Preprint PDF') : null,
        journal.url ? h('button.btn.btn-outline.btn-small', { type: 'button', onclick: go(journal.url) }, icon('open', 12), 'Publisher page') : null,
        preprint.url && !preprint.pdf ? h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: go(preprint.url) }, 'Preprint page') : null));
  }

  function feedPreview(x, ctx) {
    var r = x.ref, share = x.share;
    var box = h('div.pcard-preview');
    if ((r.authors || []).length) box.appendChild(authorLine(r.authors, true));
    var line = [M.sourceLine(r), r.year, r.doi ? 'doi:' + r.doi : ''].filter(function (v) { return v; }).join(', ');
    if (line) box.appendChild(h('p.pv-source.selectable', line));
    if (share && share.by) {
      box.appendChild(h('p.pv-from', (share.private ? 'Sent to you by ' : 'Shared by ') , h('button.pv-person', { type: 'button', onclick: guard(function () { TESS.people.openMember(share.by); }) }, share.by.name),
        share.by.affiliation ? ', ' + share.by.affiliation : ''));
    }
    if (share && share.note) box.appendChild(h('blockquote.sender-note.selectable', share.note));
    // your own note, when the paper is in your Personal library with one: first, under the title's box
    var mineHave = x.have !== undefined ? x.have : S.checkDuplicates([r])[0];
    var mineRef = mineHave === null || mineHave === undefined ? null : S.get(mineHave);
    if (mineRef && mineRef.notes) box.insertBefore(h('div.pv-note-area.is-showing', h('div.pv-note-text.selectable', String(mineRef.notes).split(/\n/).map(function (l) { return h('p', l || '\u00a0'); }))), box.firstChild);
    if (r.abstract) {
      var absNode = abstractNode(r.abstract);
      // tapping the abstract closes the paper again
      absNode.addEventListener('click', guard(function () {
        var card = box.closest('.pcard'), sel = root.getSelection && root.getSelection();
        if (!card || (sel && String(sel).trim()) || (card.swipedAt && Date.now() - card.swipedAt < 400)) return;
        toggleFeedPreview(card, x, ctx);
      }));
      box.appendChild(absNode);
    }
    else box.appendChild(h('p.pv-none', 'No abstract came with this paper.'));
    var have = x.have;
    if (have === undefined) { var d = S.checkDuplicates([r]); have = d[0]; }
    function added() {
      addFromPublic(x);
      // it stays where it is, open, with a green border saying it was copied
      var card = box.closest('.pcard');
      if (card) markCopied(card, true);
      box.parentNode.replaceChild(feedPreview(x, ctx), box);
    }
    // no buttons under the abstract: saving is a swipe, sharing is the Share button and the swipe's panel, and the
    // page and the sender are on the paper (where swiping is off, a plain Add stays)
    var main = null;
    if ((have === null || have === undefined) && !ctx.swipe) {
      main = h('button.btn.btn-primary.btn-small', { type: 'button', onclick: guard(function () { added(); }) }, icon('plus', 12), 'Add to library');
    }
    box.appendChild(h('div.pv-actions', main));
    box.addEventListener('click', function (e) { e.stopPropagation(); });
    root.setTimeout(function () { fillRecord(box, r); }, 0);
    return box;
  }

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

  // =====================================================================
  // Dates and label colours
  // =====================================================================

  /**
   * How long ago a paper was published, from its date (YYYY, YYYY-MM or YYYY-MM-DD): "today", "7 days ago", then
   * whole months ("2 months ago"), then whole years past 12 months. A bare year stays the year.
   */
  function agoText(date) {
    var m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(String(date || ''));
    if (!m) return '';
    if (!m[2]) return m[1];
    var days = Math.floor((Date.now() - Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 15)) / 86400000);
    if (!m[3] && days < 31) return 'this month';
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 31) return days + ' days ago';
    var months = Math.round(days / 30.44);
    if (months < 12) return months <= 1 ? '1 month ago' : months + ' months ago';
    var years = Math.max(1, Math.round(days / 365.25));
    return years === 1 ? '1 year ago' : years + ' years ago';
  }




  // ---- label colours: each label keeps the colour it was first given, the next unused one in turn
  var LABEL_COLOURS = ['#3fb2a8', '#e0a63e', '#d56a86', '#9d83e6', '#56a3de', '#76b86f', '#e3804f', '#b8c64e', '#c96cc4', '#8fa1b6', '#e06b6b', '#5cc2d6'];
  var labelMap = null, labelSave = null;

  var labelUsed = null;
  function labelColour(tag) {
    var k = U.fold(tag);
    if (!labelMap) { try { labelMap = JSON.parse(S.getMeta('label_colours', '{}')) || {}; } catch (e) { labelMap = {}; } labelUsed = null; }
    if (labelMap[k] === undefined) {
      // how often each colour is used: counted once, then kept up to date (not counted again for every new keyword)
      if (!labelUsed) { labelUsed = {}; Object.keys(labelMap).forEach(function (x) { labelUsed[labelMap[x]] = (labelUsed[labelMap[x]] || 0) + 1; }); }
      var used = labelUsed;
      var best = 0;
      for (var i = 1; i < LABEL_COLOURS.length; i++) if ((used[i] || 0) < (used[best] || 0)) best = i;
      labelMap[k] = best;
      used[best] = (used[best] || 0) + 1;
      if (!labelSave) labelSave = root.setTimeout(function () { labelSave = null; S.setMeta('label_colours', JSON.stringify(labelMap)); }, 0);
    }
    return LABEL_COLOURS[labelMap[k] % LABEL_COLOURS.length];
  }

  // a paper box with the keyboard's focus (reached with Tab): Enter or Space opens or closes it, as a tap does
  doc.addEventListener('keydown', function (e) {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains('pcard')) return;
    e.preventDefault();
    (t.querySelector('.pcard-head') || t).click();
  });

  /** Buttons inside a paper box: their taps and holds are theirs, not the box's (no opening, no choosing). */
  function quiet(node) {
    node.addEventListener('click', function (e) { e.stopPropagation(); });
    node.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    return node;
  }

  function refreshPrivate() { refreshLibrary(false); if (roots.folders && roots.folders.render) roots.folders.render(); }

  // ---------------------------------------------------------------------------------------------------------------
  // The Personal libraries of people you follow who open them to you, chosen from the My library menu. Opened, one is
  // loaded from the server into a store of its own, in memory, read only; the Personal library's own
  // screens draw it, on a page over yours. While it is open S is that store; your library's backups and the phone's
  // events wait until you are back.
  // ---------------------------------------------------------------------------------------------------------------
  var visit = null;            // { id, name, store, view }
  var visitEvents = [];
  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || 'Their'; }

  /** sql.js: in the web version it is already there; on the phone its plain JavaScript build is loaded the first time. */
  var sqlReady = null;
  function withSql(cb) {
    function start() {
      if (!sqlReady) sqlReady = root.initSqlJs(WEB ? { locateFile: function (f) { return 'vendor/' + f; } } : {});
      sqlReady.then(function (SQL) { cb(null, SQL); }, function () { sqlReady = null; cb(new Error('The library could not be opened on this device')); });
    }
    if (root.initSqlJs) { start(); return; }
    var tag = doc.createElement('script');
    tag.src = 'vendor/sql-asm.js';
    tag.onload = guard(function () { start(); });
    tag.onerror = function () { cb(new Error('The library could not be opened on this device')); };
    doc.head.appendChild(tag);
  }
  /** The database calls a store makes, answered by a sql.js database in memory (as the phone's own bridge does). */
  function memoryBridge(db) {
    function run(sql, args) {
      db.run(sql, args || []);
      var k = String(sql).trim().slice(0, 7).toUpperCase();
      if (k.indexOf('INSERT') === 0 || k.indexOf('REPLACE') === 0) return { changes: 1, lastId: db.exec('SELECT last_insert_rowid()')[0].values[0][0] };
      if (k.indexOf('UPDATE') === 0 || k.indexOf('DELETE') === 0) return { changes: db.getRowsModified(), lastId: 0 };
      return { changes: 0, lastId: 0 };
    }
    function rows(sql, args) {
      var st = db.prepare(sql), out = [];
      st.bind(args || []);
      while (st.step()) out.push(st.getAsObject());
      st.free();
      return out;
    }
    function fail(e) { return JSON.stringify({ error: String(e && e.message || e) }); }
    return {
      dbQuery: function (sql, a) { try { return JSON.stringify({ rows: rows(sql, JSON.parse(a || '[]')) }); } catch (e) { return fail(e); } },
      dbExec: function (sql, a) { try { return JSON.stringify(run(sql, JSON.parse(a || '[]'))); } catch (e) { return fail(e); } },
      dbBatch: function (json) {
        var stmts = JSON.parse(json);
        db.run('BEGIN');
        try { var results = stmts.map(function (x) { return run(x.sql, x.args); }); db.run('COMMIT'); return JSON.stringify({ results: results }); }
        catch (e) { db.run('ROLLBACK'); return fail(e); }
      }
    };
  }
  /** Another member's store, read only: what would change it says so instead (the background's own tidying is let be). */
  function readOnly(store, name) {
    var ro = {};
    Object.keys(store).forEach(function (k) { ro[k] = store[k]; });
    function say() { D.toast(firstName(name) + '\u2019s library can only be read here'); }
    ['remove', 'setStar', 'setPriority', 'setPdf', 'addTag', 'retag', 'importRefs', 'setConcepts', 'insert', 'addFollow', 'removeFollow',
      'setFollowKeywords', 'setFollow', 'setReadsAll', 'setFollowOption', 'setJournalGroups', 'setAuthorGroups', 'restoreFull', 'restoreBackup']
      .forEach(function (k) { ro[k] = function () { say(); return k === 'importRefs' ? { ids: [] } : undefined; }; });
    ['update', 'setNotices', 'setFeedState', 'forgetMissingPdfs'].forEach(function (k) { ro[k] = function () { return k === 'update' ? false : undefined; }; });
    // the authors and journals you read, your keyword groups and Concepts: yours, so their papers are sorted as yours are
    ['follows', 'readsAll', 'followOptions', 'journalGroups', 'authorGroups', 'concepts', 'feedUnseen'].forEach(function (k) { ro[k] = OWN[k]; });
    return ro;
  }
  /** The paper in your own library that is this paper of theirs (same DOI, PMID or title and year), or null. */
  function mineOf(theirId) {
    var r = visit && visit.store.get(theirId);
    if (!r) return null;
    var have = OWN.checkDuplicates([r])[0];
    return have === undefined ? null : have;
  }
  /** Their paper, into your own library (unless already there): its record and your keywords for it. */
  function copyToMine(theirId) {
    var r = visit && visit.store.get(theirId);
    if (!r) return null;
    var id = mineOf(theirId);
    if (id === null) {
      var copy = {};
      Object.keys(r).forEach(function (k) { if (['id', 'notes', 'pdf', 'pdfName', 'pdfSize', 'added', 'modified', 'priority', 'starred', 'hasNote'].indexOf(k) < 0) copy[k] = r[k]; });
      id = OWN.importRefs([M.normalizeRef(copy)]).ids[0];
    }
    return id === undefined ? null : id;
  }
  /**
   * Their papers, sorted by your own keywords: a paper has each of your keywords that is one of its own or that its
   * title or abstract says (their keywords are left out); the Concepts and colours are yours too.
   */
  function underMyKeywords(json) {
    var lib = JSON.parse(json);
    var mine = OWN.tagCounts().map(function (t) { return t.tag; });
    var Lg = TESS.logic, said = mine.map(function (k) { return { k: k, f: U.fold(k), c: Lg.canon(k) }; }).filter(function (x) { return x.c.trim(); });
    (lib.refs || []).forEach(function (r) {
      delete r.priority; delete r.starred; delete r.notes;   // their old priorities and notes stay theirs (the server leaves them out too)
      var own = {};
      (r.tags || []).forEach(function (t) { own[U.fold(t)] = 1; });
      var text = Lg.canon((r.title || '') + ' . ' + (r.abstract || ''));
      r.tags = said.filter(function (x) { return own[x.f] || text.indexOf(x.c) >= 0; }).map(function (x) { return x.k; });
    });
    lib.meta = lib.meta || {};
    ['concepts', 'label_colours'].forEach(function (k) { var v = OWN.getMeta(k, ''); if (v) lib.meta[k] = v; else delete lib.meta[k]; });
    return JSON.stringify(lib);
  }

  /** Loads a shared library from the server: (err, read-only store, answer). */
  function loadShared(entry, cb) {
    TESS.cloud.fn('open_library', { member: entry.id }, guard(function (err, res) {
      if (err) { cb(err); return; }
      unpack(res, guard(function (text) {
        if (!text) { cb(new Error('The library could not be read')); return; }
        withSql(guard(function (err2, SQL) {
          if (err2) { cb(err2); return; }
          var store = TESS.makeStore();
          store.init(memoryBridge(new SQL.Database()));
          store.restoreFull(underMyKeywords(text), []);
          cb(null, readOnly(store, res.name || entry.name), res);
        }));
      }));
    }));
  }
  function openOtherLibrary(entry) {
    if (!entry) return;
    if (visit && visit.id === entry.id) { if (top() !== visit.view) showRoot('folders'); return; }
    D.toast('Opening ' + firstName(entry.name) + '\u2019s library\u2026');
    loadShared(entry, function (err, store, res) {
      if (err) { D.dialog({ title: 'Could not open it', body: err.message, cancel: 'Close' }); return; }
      if (res && res.name) entry.name = res.name;
      if (visit) endVisit(true);
      if (rootName !== 'folders') showRoot('folders');
      startVisit(entry, store);
    });
  }
  function startVisit(entry, store) {
    visit = { id: entry.id, name: entry.name, store: store, view: null };
    S = store;
    doc.body.classList.add('is-visiting');
    var v = buildFolders();   // the Personal library's own screens, drawn from their papers
    v.el.classList.add('is-visit');
    v.onClose = function () { endVisit(); };
    visit.view = v;
    push(v);
  }
  /** Back to your own library: S is yours again, and what waited is done. keepView: the page is left to the caller. */
  function endVisit(keepView) {
    if (!visit) return;
    var v = visit.view;
    S = OWN;
    visit = null;
    doc.body.classList.remove('is-visiting');
    if (!keepView && v && v.el.parentNode && top() === v) { v.onClose = null; pop(); }
    else if (keepView && v && top() === v) { v.onClose = null; pop(); }
    var waiting = visitEvents.splice(0);
    if (waiting.length) handleEvents(waiting);
    refreshPrivate();
    syncTabs();
  }

  // the libraries you added to the My library menu (meta library_picks: [{ id, name }]), chosen with its +
  function libraryPicks() {
    try { var l = JSON.parse(OWN.getMeta('library_picks', '[]')); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function setLibraryPicks(l) { OWN.setMeta('library_picks', JSON.stringify(l)); }

  /**
   * My library (in the Personal library's three-stripe menu): a menu dropping down from that button: your own
   * first, then the libraries you added; + adds more (or takes them away), from the people you follow who open theirs.
   */
  function openLibraries(anchor) {
    if (!anchor) { var here = top() && top().el.querySelector('.ribbon-menu'); anchor = here || doc.body; }
    var entry;
    function row(label, sub, on, open) {
      return h('button.dropdown-item', { type: 'button', role: 'menuitemradio', 'aria-checked': on ? 'true' : 'false', onclick: guard(function () { entry.close(); if (!on) open(); }) },
        h('span.dropdown-check', on ? icon('check', 16) : null),
        h('span.action-text', h('span.action-label', label), sub ? h('span.action-hint', sub) : null));
    }
    var items = [row('My library', null, !visit, function () { endVisit(); })];
    var picks = libraryPicks();
    picks.forEach(function (x) {
      items.push(row(x.name + '\u2019s library', 'Read only, without their notes', !!(visit && visit.id === x.id), function () { openOtherLibrary(x); }));
    });
    // still showing one that was taken off the menu: listed, so you can see whose it is
    if (visit && !picks.some(function (x) { return x.id === visit.id; })) items.push(row(visit.name + '\u2019s library', 'Read only, without their notes', true, function () {}));
    items.push(h('button.dropdown-item.dropdown-add', { type: 'button', role: 'menuitem', onclick: guard(function () { entry.close(); pickLibraries(); }) },
      h('span.dropdown-check', icon('plus', 16)), h('span.action-text', h('span.action-label', 'View libraries of people you follow'))));
    // who sees yours: its switch on your profile (My network), under the reading logic's
    entry = D.dropdown(anchor, items);
  }

  /** The libraries in the My library menu: a tick for each person you follow whose library is open to you. */
  function pickLibraries() {
    var chosen = {}, names = {};
    libraryPicks().forEach(function (x) { chosen[x.id] = true; names[x.id] = x.name; });
    var list = h('div.library-picks', { role: 'group', 'aria-label': 'Libraries' }, h('p.sheet-note.flush', 'Looking for the libraries of people you follow\u2026'));
    var entry = D.sheet({ title: 'Add libraries' }, h('div.sheet-pad', list,
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        var keep = [];
        libraryPicks().forEach(function (x) { if (chosen[x.id]) { keep.push({ id: x.id, name: names[x.id] || x.name }); delete chosen[x.id]; } });
        Object.keys(chosen).forEach(function (id) { if (chosen[id]) keep.push({ id: id, name: names[id] }); });
        setLibraryPicks(keep);
        if (visit && !keep.some(function (x) { return x.id === visit.id; })) endVisit();
        entry.close();
        D.toast(keep.length ? plural(keep.length, 'library') + ' in the My library menu' : 'Only your own library in the menu');
      }) }, 'Save')));
    if (!TESS.people || !TESS.people.openLibraries) return;
    TESS.people.openLibraries(guard(function (err, others) {
      D.clear(list);
      if (err) { list.appendChild(h('p.sheet-note.flush', 'The network could not be reached: ' + err.message)); return; }
      var seen = {};
      function tick(x, sub) {
        seen[x.id] = true; names[x.id] = x.name;
        var b = h('button.logic-tick.check-row', { type: 'button', role: 'checkbox', 'aria-checked': chosen[x.id] ? 'true' : 'false', onclick: function () {
          chosen[x.id] = !chosen[x.id]; b.setAttribute('aria-checked', chosen[x.id] ? 'true' : 'false'); b.classList.toggle('is-on', !!chosen[x.id]);
        } }, h('span.check', icon('check', 11)), h('span.check-text', h('span.check-label', x.name + '\u2019s library'), sub ? h('span.check-sub', sub) : null));
        if (chosen[x.id]) b.classList.add('is-on');
        list.appendChild(b);
      }
      others.forEach(function (x) { tick(x); });
      // added before, no longer open to you (or no longer followed): shown, to take away
      libraryPicks().forEach(function (x) { if (!seen[x.id]) tick(x, 'Not open to you at the moment'); });
      if (!list.firstChild) list.appendChild(h('p.sheet-note.flush', TESS.people.canShare && TESS.people.canShare()
        ? 'No one you follow opens their library to you yet. When they do, they are listed here.'
        : 'Join the Tesseract network (My network) to add the libraries of people you follow.'));
    }));
  }

  /**
   * The view switch beside the search, in both libraries: its icon shows the view (the boxes, compact by author and
   * date; or the papers one by one, newest first: a stopwatch with an arrow pointing down), not a colour.
   */
  function viewIcon(btn, boxes) {
    var want = boxes ? 'groups' : 'chrono';
    if (btn.getAttribute('data-icon') === want) return;
    btn.setAttribute('data-icon', want);
    D.clear(btn);
    btn.appendChild(icon(want));
  }

  /** The note editor: a paper's own note, and the note sent along with a paper. opts: title, value, sub, max, save, onSave(text). */
  function noteSheet(opts) {
    var area = h('textarea.input.is-serif.note-area', { rows: '6', 'aria-label': opts.title || 'Your note', maxlength: opts.max ? String(opts.max) : null });
    area.value = opts.value || '';
    var count = h('span.note-count', { 'aria-live': 'polite' });
    function sync() { count.textContent = opts.max && area.value.length ? area.value.length + ' / ' + opts.max : ''; }
    area.addEventListener('input', sync);
    sync();
    var entry = D.sheet({ title: opts.title || 'Your note' }, h('div.sheet-pad',
      opts.sub ? h('p.note-head', icon('quill', 18), h('span', opts.sub)) : null,
      area, count,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () { entry.close(); opts.onSave(U.clean(area.value)); }) }, opts.save || 'Save note'))));
    root.setTimeout(function () { area.focus(); }, 250);
    return entry;
  }



  /**
   * A paper's preview, shown inside its box when tapped: all authors, where it appeared, the abstract and keywords, and
   * buttons for the PDF and the full page. Taps inside it do not close the box.
   */
  function cardPreview(id) {
    var r = S.get(id);
    var box = h('div.pcard-preview');
    if (!r) return box;
    box.appendChild(h('div.pv-note-area'));   // your note, shown or written here (My note / Add note)
    if ((r.authors || []).length) box.appendChild(authorLine(r.authors, true));
    var src = M.sourceLine(r);
    var line = [src, r.year, r.doi ? 'doi:' + r.doi : ''].filter(function (x) { return x; }).join(', ');
    if (line) box.appendChild(h('p.pv-source.selectable', line));
    if (r.abstract) box.appendChild(abstractNode(r.abstract));
    else box.appendChild(h('p.pv-none', 'No abstract saved for this paper.'));
    // the full record: an abstract it lacks is saved with it; ORCIDs, notices and the other version are shown
    root.setTimeout(function () {
      fillRecord(box, { doi: r.doi, pmid: r.pmid, type: r.type, journal: r.journal, authors: r.authors, abstract: r.abstract, notices: r.notices }, function (rec) {
        if (!r.abstract && rec.abstract) patchRef(id, function (fresh) { if (!fresh.abstract) fresh.abstract = rec.abstract; });
      });
    }, 0);
    // taps inside the preview (reading, selecting text, the buttons) leave the box open
    box.addEventListener('click', function (e) { e.stopPropagation(); });
    // holding to select text is not holding the paper (marked, not stopped: a swipe still starts here)
    box.addEventListener('pointerdown', function (e) { e.inPreview = true; });
    return box;
  }

  /** The \u22ef menu in a paper's preview: a note, the AI summary, editing the record, deleting it. */
  /** Opens or closes a paper box's preview, smoothly, keeping the box in view while it opens. It stays open while scrolling, until another paper is opened. */
  /**
   * Opening a paper keeps it where it is on the screen: the box only grows downward. Another open box is closed at once
   * (no animation), and the scroll is corrected by however far that moved this one.
   */
  function keepInPlace(card, scroller, change) {
    var before = card.getBoundingClientRect().top;
    change();
    var after = card.getBoundingClientRect().top;
    if (scroller && after !== before) scroller.scrollTop += after - before;
  }
  function snapClose(others, except) {
    for (var i = 0; i < others.length; i++) {
      var o = others[i];
      if (o === except) continue;
      o.classList.add('is-snap');
      o.classList.remove('is-open');
      o.setAttribute('aria-expanded', 'false');
      void o.offsetHeight;
      o.classList.remove('is-snap');
    }
  }

  function togglePreview(card, id) {
    var wrap = card.querySelector('.pcard-fold');
    if (!wrap) return;
    var open = !card.classList.contains('is-open');
    var scroller = card.closest ? card.closest('.view-body') : null;
    keepInPlace(card, scroller, function () {
      // one open paper at a time: opening another closes the one before (wherever it has been scrolled to)
      if (open) { var list = card.parentNode; while (list && list.parentNode && !/view-body/.test(list.className || '')) list = list.parentNode; snapClose(list ? list.querySelectorAll('.pcard.is-open') : [], card); }
      if (open && !wrap.firstChild.firstChild) wrap.firstChild.appendChild(cardPreview(id));
      card.classList.toggle('is-open', open);
      card.setAttribute('aria-expanded', open ? 'true' : 'false');
      // a saved note shows by itself, under the title's box
      var area = card.querySelector('.pv-note-area');
      if (open && area && !area.firstChild) { var nr = S.get(id); if (nr && nr.notes) noteInline(card, id, 'show'); }
      placeCorner(card);
    });
  }

  /**
   * The PDF button on the journal and year's row when it fits there beside them (a closed paper), else at the end of the
   * keywords' row (on the next row when it does not fit there either). An open paper keeps it with the keywords.
   */
  function placeCorner(card) {
    var corner = card.querySelector('.pcard-corner'), meta = card.querySelector('.pcard-meta'), tags = card.querySelector('.pcard-tags');
    if (!corner || !meta || !tags || !card.isConnected) return;
    if (corner.parentNode !== tags) tags.appendChild(corner);
    meta.classList.remove('has-corner');
    if (card.classList.contains('is-open') || corner.classList.contains('is-quiet') || !corner.offsetWidth) return;
    var range = root.document.createRange();
    range.selectNodeContents(meta);
    var used = range.getBoundingClientRect().width, room = meta.clientWidth;
    if (used + corner.offsetWidth + 12 <= room) { meta.appendChild(corner); meta.classList.add('has-corner'); }
  }

  /** The note inside an open paper, under its header: shown as faint yellow text, or written in a box right there. */
  function noteInline(from, id, mode) {
    var card = from.closest ? from.closest('.pcard') : null;
    if (!card) return;
    if (!card.classList.contains('is-open')) togglePreview(card, id);
    var area = card.querySelector('.pv-note-area');
    if (!area) return;
    var r = S.get(id);
    if (!r) return;
    if (mode === 'show' && area.classList.contains('is-showing')) { D.clear(area); area.className = 'pv-note-area'; return; }   // a second tap hides it
    D.clear(area);
    area.className = 'pv-note-area';
    function saveNote(text) {
      patchRef(id, function (fresh) { fresh.notes = text; });
      refreshLibrary(false);
      if (roots.folders && roots.folders.render) roots.folders.render();
      // the list was drawn again: open the paper once more, with the note showing
      var again = roots.folders && roots.folders.el ? roots.folders.el.querySelector('.pcard[data-ref="' + id + '"]') : null;
      if (again) { if (text) noteInline(again, id, 'show'); else togglePreview(again, id); }
    }
    if (mode === 'edit') {
      area.classList.add('is-editing');
      var box = h('textarea.input.is-serif.pv-note-input', { rows: '4', 'aria-label': 'Your note', placeholder: 'Your note on this paper' });
      box.value = r.notes || '';
      area.appendChild(box);
      // under the box: delete and save, as icons
      area.appendChild(h('div.pv-note-icons',
        D.iconButton('trash', r.notes ? 'Delete note' : 'Discard note', guard(function () {
          if (!r.notes) { D.clear(area); area.className = 'pv-note-area'; return; }
          D.dialog({ title: 'Delete this note?', body: 'The note is removed; the paper stays.', confirm: 'Delete', danger: true, onConfirm: guard(function () { saveNote(''); D.toast('Note deleted'); }) });
        }), 'pv-note-delete'),
        D.iconButton('check', 'Save note', guard(function () { saveNote(U.clean(box.value)); D.toast(box.value.trim() ? 'Note saved' : 'Note removed'); }), 'pv-note-save')));
      root.setTimeout(function () { box.focus(); }, 60);
      return;
    }
    if (!r.notes) return;
    area.classList.add('is-showing');
    var text = h('div.pv-note-text.selectable', { title: 'Hold to edit' }, String(r.notes).split(/\n/).map(function (l) { return h('p', l || '\u00a0'); }));
    // holding the note turns it into a box to edit, in place
    var holdTimer = null, at = null;
    function stop() { if (holdTimer) { root.clearTimeout(holdTimer); holdTimer = null; } }
    text.addEventListener('pointerdown', function (e) {
      at = [e.clientX, e.clientY]; stop();
      holdTimer = root.setTimeout(guard(function () {
        holdTimer = null;
        if (root.navigator && root.navigator.vibrate) { try { root.navigator.vibrate(18); } catch (err) { /* no vibration */ } }
        noteInline(card, id, 'edit');
      }), HOLD_MS);
    });
    text.addEventListener('pointermove', function (e) { if (at && (Math.abs(e.clientX - at[0]) > 8 || Math.abs(e.clientY - at[1]) > 8)) stop(); });
    text.addEventListener('pointerup', stop);
    text.addEventListener('pointercancel', stop);
    text.addEventListener('pointerleave', stop);
    text.addEventListener('contextmenu', function (e) { e.preventDefault(); if (holdTimer) { stop(); noteInline(card, id, 'edit'); } else if (!e.pointerType || e.pointerType === 'mouse') noteInline(card, id, 'edit'); });
    text.addEventListener('dblclick', guard(function (e) { e.preventDefault(); stop(); noteInline(card, id, 'edit'); }));
    area.appendChild(text);
  }

  /** The PDF button in a paper box's corner: Open PDF, Find PDF, or Attach PDF when there is nothing to look it up by. */
  function pdfTag(r) {
    if (WEB) return r.doi || r.pmid || r.pmcid || r.url ? quiet(h('button.ltag.pcard-pdf.when-open', { type: 'button', onclick: guard(function () { getPdf(r.id, []); }) }, icon('open', 12), 'PDF')) : null;
    if (pdfJobs[r.id]) {
      // a progress bar: it fills as the PDF comes in (and runs to and fro while the copy is being looked for)
      var job = pdfJobs[r.id], pc = job.pct;
      return quiet(h('button.ltag.pcard-pdf.is-busy', { type: 'button', 'class': pc >= 0 ? 'has-pct' : '', style: '--p:' + (pc >= 0 ? pc : 0) + '%',
        'aria-label': job.text + (pc >= 0 ? ' ' + pc + '%' : ''), onclick: function (e) { e.stopPropagation(); } },
        h('span.pdf-bar', { 'aria-hidden': 'true' }), h('span.pdf-bar-text', pc >= 0 ? 'PDF ' + pc + '%' : job.text)));
    }
    if (r.pdf) return quiet(h('button.ltag.pcard-pdf.is-have', { type: 'button', onclick: guard(function () { openOrRefind(r.id); }) }, icon('file', 12), 'PDF'));
    if (r.doi || r.pmid || r.pmcid || r.url) return quiet(h('button.ltag.pcard-pdf.when-open', { type: 'button', onclick: guard(function () { getPdf(r.id, []); }) }, icon('import', 12), 'Find PDF'));
    return quiet(h('button.ltag.pcard-pdf.when-open', { type: 'button', onclick: guard(function () { bridge.pickPdf(String(r.id)); }) }, icon('file', 12), 'Attach PDF'));
  }

  /** A paper as a grey box: title (two lines at most), first author, year and journal as in a citation, its labels. */
  function paperCard(r, open) {
    var card = paperCardNode(r, open);
    if (retractedRef(r)) markRetracted(card, true);
    return card;
  }
  function paperCardNode(r, open) {
    var first = r.authors && r.authors.length ? String(r.authors[0]).split(',')[0] : '';
    var who = first ? first + (r.authors.length > 1 ? ' et al.' : '') : '';
    // as in a citation: Keller et al. (2025) Brain
    var meta = [who, r.year ? '(' + r.year + ')' : ''].filter(function (x) { return x; }).join(' ');
    return h('div.pcard', { role: 'listitem', tabindex: '0', 'aria-label': (r.title || 'Untitled') + (meta ? ', ' + meta : '') },
      h('div.pcard-head',
        h('span.pcard-title', r.title || 'Untitled'),
        meta || r.journal ? h('span.pcard-meta', meta, r.journal ? h('i', (meta ? ' ' : '') + r.journal) : null) : null,
        h('span.pcard-tags',
          (r.tags || []).map(function (t) { return h('span.ltag', { style: '--c:' + labelColour(t) }, t); }),
        // a pen, to edit it (always there)
        h('span.pick-tools',
          quiet(h('button.pcard-edit', { type: 'button', 'aria-label': 'Edit this paper', title: 'Edit', onclick: guard(function () { endPick(); openEdit(r.id); }) }, icon('pencil', 16)))),
        // the PDF: on the journal and year's row when it fits there (placeCorner),
        // else at the end of the keywords' row, else on the next row. A saved note shows by itself when the paper opens.
        h('span.pcard-corner', { 'class': r.pdf || pdfJobs[r.id] ? '' : 'is-quiet' },
          pdfTag(r)))),
      h('div.pcard-fold', h('div.pcard-fold-inner')));
  }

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

  // =====================================================================
  // Organise: proposals to merge, rename and fill shelves, each accepted or skipped by the person
  // =====================================================================

  /** Two names the same, whatever the case, spacing or British and American spelling (Ageing, aging). */
  function sameName(a, b) { return TESS.logic.canonWords(a).join(' ') === TESS.logic.canonWords(b).join(' '); }
  /**
   * A Concept's name is also a keyword: an existing keyword of that name (in any spelling) gives its own spelling;
   * else the name is added as a new keyword first. Returns the name to use, or '' when another Concept has it
   * (except, skip). Concepts may share keywords: only their names must differ.
   */
  function conceptName(raw, skip) {
    var n = U.capital(String(raw || '').replace(/\s+/g, ' ').replace(/[,@]/g, ' ').trim());
    if (!n) return '';
    if (S.concepts().some(function (x) { return !(skip && sameName(x.name, skip)) && sameName(x.name, n); })) { D.toast('There is a Concept with that name'); return ''; }
    var kw = S.tagCounts().filter(function (t) { return sameName(t.tag, n); })[0];
    if (kw) return kw.tag;
    S.addTag(n);
    return n;
  }

  /**
   * A + chip that becomes a box in place when tapped (the same everywhere: New keyword, New Concept, a keyword for a
   * Concept): a small green tick saves (as Enter), a red cross leaves it (as Esc). onSave(text) returns true when it
   * was kept (the chip comes back either way, unless the caller draws the place afresh).
   */
  function inlineAdd(label, placeholder, onSave, cls) {
    var chip = h('button.label-chip.label-add' + (cls ? '.' + cls : ''), { type: 'button' }, icon('plus', 14), label);
    chip.addEventListener('click', guard(function () {
      var box = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
        placeholder: placeholder, 'aria-label': placeholder });
      box.style.width = Math.max(12, placeholder.length + 2) + 'ch';
      var ok = h('button.org-kw-ok', { type: 'button', 'aria-label': 'Save', title: 'Save' }, icon('check', 12));
      var no = h('button.org-kw-no', { type: 'button', 'aria-label': 'Cancel', title: 'Cancel' }, icon('close', 12));
      var line = h('span.org-kw-new' + (cls ? '.' + cls + '-box' : ''), box, ok, no);
      // the buttons do not take the focus from the box (so a tap on them is not a blur first)
      [ok, no].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
      var done = false;
      function back() { if (line.parentNode) line.parentNode.replaceChild(chip, line); }
      function finish(keep) {
        if (done) return;
        var v = box.value.replace(/\s+/g, ' ').trim();
        if (keep && !v) { box.focus(); return; }
        done = true;
        // onSave returning false: not kept (a name taken, say): the box stays, to change it
        if (keep && onSave(v) === false) { done = false; box.focus(); return; }
        back();
      }
      ok.addEventListener('click', guard(function () { finish(true); }));
      no.addEventListener('click', guard(function () { finish(false); }));
      box.addEventListener('input', function () { box.style.width = Math.max(12, placeholder.length + 2, box.value.length + 2) + 'ch'; });
      box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
      chip.parentNode.replaceChild(line, chip);
      box.focus();
      keepAboveKeyboard(box);
    }));
    return chip;
  }

  /** A Concept to make or change: its name, then its keywords as chips (tap to take one in or out), and more typed in. */
  function editConcept(c, done, firstWord) {
    var words = c ? c.words.slice() : firstWord ? [firstWord] : [];
    var name = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'e.g. aging pathology', 'aria-label': 'Concept name' });
    name.value = c ? c.name : '';
    var chips = h('div.label-cloud.org-cloud.concept-pick');
    function has(w) { return words.some(function (x) { return U.fold(x) === U.fold(w); }); }
    function draw() {
      D.clear(chips);
      var pool = words.slice();
      S.tagCounts().forEach(function (t) { if (!pool.some(function (x) { return U.fold(x) === U.fold(t.tag); })) pool.push(t.tag); });
      pool.forEach(function (w) {
        var on = has(w);
        chips.appendChild(h('button.label-chip', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(w),
          onclick: function () { if (has(w)) words = words.filter(function (x) { return U.fold(x) !== U.fold(w); }); else words.push(w); draw(); } }, w));
      });
      // a keyword not among yours yet: typed in place, as in the Keywords subtab (ticked in at once)
      chips.appendChild(inlineAdd('New keyword', 'New keyword', function (v) {
        v = v.replace(/,/g, ' ').trim();
        var twin = pool.filter(function (x) { return sameName(x, v); })[0];
        if (twin) { if (!has(twin)) words.push(twin); } else words.unshift(v);
        draw();
      }));
    }
    draw();
    var entry = D.sheet({ title: c ? 'Concept' : 'New Concept', noFocus: !!c }, h('div.sheet-pad',
      h('label.field', h('span.field-label', 'Name'), name),
      h('p.help-note.sheet-note.flush', 'Its keywords: tap to take one in or out. A paper with any one of them matches the Concept.'),
      chips,
      h('div.sheet-buttons',
        c ? h('button.btn.btn-quiet.read-stop', { type: 'button', onclick: guard(function () {
          entry.close();
          S.setConcepts(S.concepts().filter(function (x) { return U.fold(x.name) !== U.fold(c.name); }));
          D.toast('Concept deleted. Logic that used @' + c.name + ' no longer matches it.');
          if (done) done();
        }) }, 'Delete') : null,
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          if (!name.value.trim()) { name.focus(); return; }
          if (!words.length) { D.toast('Choose at least one keyword'); return; }
          var n = conceptName(name.value, c ? c.name : null);
          if (!n) return;
          var list = S.concepts().filter(function (x) { return !c || U.fold(x.name) !== U.fold(c.name); });
          list.push({ name: n, words: words });
          S.setConcepts(list);
          // logic using the old name follows the new one
          if (c && U.fold(c.name) !== U.fold(n)) renameConceptInLogic(c.name, n);
          entry.close();
          D.toast(c ? 'Concept saved' : 'Concept ' + n + ' made: use @' + n + ' in your reading logic');
          if (done) done();
        }) }, 'Save'))));
    // a new Concept starts on its name; an existing one opens as it is (no box takes the focus)
    if (!c) root.setTimeout(function () { name.focus(); }, 80);
  }

  /** Whether a part of a keyword group ("@Name") is the Concept named name, in any case or spelling. */
  function isConceptPart(p, name) { p = String(p).trim(); return p.charAt(0) === '@' && sameName(p.slice(1), name); }
  /**
   * The reading logic follows a Concept renamed (or merged into another): every @from, in any spelling, becomes @to; a
   * group that then holds the same Concept twice keeps it once. Only what changed is saved (saving starts the
   * journals or authors afresh).
   */
  function renameConceptInLogic(from, to) {
    function fixGroup(g) {
      var parts = String(g).split(',').map(function (p) { return p.trim(); }).filter(Boolean), out = [];
      parts.forEach(function (p) {
        var q = isConceptPart(p, from) ? '@' + to : p;
        if (!out.some(function (x) { return U.fold(x) === U.fold(q) || (q.charAt(0) === '@' && isConceptPart(x, q.slice(1))); })) out.push(q);
      });
      return out.join(', ');
    }
    function uses(groups) { return groups.some(function (g) { return String(g).split(',').some(function (p) { return isConceptPart(p, from); }); }); }
    var jg = S.journalGroups().groups, ag = S.authorGroups().groups;
    if (uses(jg)) S.setJournalGroups(jg.map(fixGroup));
    if (uses(ag)) S.setAuthorGroups(ag.map(fixGroup));
    S.follows().forEach(function (f) { if (uses(f.keywords)) S.setFollowKeywords(f.id, f.keywords.map(fixGroup)); });
  }
  /** How many keyword groups in the reading logic use the Concept named name. */
  function conceptUses(name) {
    var n = 0;
    function count(groups) { groups.forEach(function (g) { if (String(g).split(',').some(function (p) { return isConceptPart(p, name); })) n++; }); }
    count(S.journalGroups().groups); count(S.authorGroups().groups);
    S.follows().forEach(function (f) { count(f.keywords); });
    return n;
  }

  /** Keywords and Concepts: in host (the Search logic subtab), else as a screen of its own. */
  // ---- the keywords file (Export / Import in the Keywords subtab)
  var pendingVocab = null;
  function vocabNow(withPapers) {
    var kws = S.tagCounts().map(function (t) { return t.tag; });
    return G.vocabText(kws, S.aliasList(), S.concepts(), withPapers ? S.all({}) : null);
  }
  function exportVocab() {
    var day = new Date().toISOString().slice(0, 10), n = S.all({}).length;
    function save(withPapers) { bridge.saveText('tesseract-keywords-' + day + '.txt', 'text/plain', vocabNow(withPapers)); }
    D.actionSheet('Export keywords', [
      { icon: 'file', label: 'With the papers', hint: plural(n, 'paper') + ': DOI, title, abstract and keywords, for an AI to give each paper its keywords', action: guard(function () { save(true); }) },
      { icon: 'hash', label: 'Keywords only', hint: 'Keywords, aliases and Concepts', action: guard(function () { save(false); }) }
    ]);
  }
  /** A keywords file shared or picked: to the Keywords subtab, where its changes wait to be ticked. */
  function importVocab(text) {
    var parsed = G.parseVocab(text);
    if (!parsed.keywords.length && !parsed.concepts.length) { D.toast('No keywords could be read from that file'); return; }
    if (!S.all({}).length) { D.toast('Add some papers first.'); return; }
    pendingVocab = parsed;
    showRoot('library');   // its first subtab, Keywords, draws the changes
    // already on that tab: drawn again here
    if (pendingVocab && roots.library) { if (roots.library.showSub) roots.library.showSub('concepts'); else if (roots.library.refresh) roots.library.refresh(); }
  }
  /** What a keywords file changes, as proposals (the same chips as the AI's). */
  function vocabChanges(v) {
    var out = [], have = S.tagCounts(), byName = {};
    function key(n) { return U.fold(G.vocabText ? String(n).replace(/[,(){}\n]/g, ' ').replace(/\s+/g, ' ').trim() : n); }
    have.forEach(function (t) { byName[key(t.tag)] = t.tag; });
    function existing(n) { return byName[key(n)] || null; }
    var fileK = {};
    v.keywords.forEach(function (k) {
      fileK[key(k.name)] = 1;
      var real = existing(k.name) || S.mainOf(k.name);
      var isNew = !existing(k.name) && U.fold(S.mainOf(k.name)) === U.fold(k.name);
      if (isNew) out.push({ kind: 'new', tag: k.name, why: 'From the keywords file', papers: 0 });
      var name = isNew ? k.name : real;
      var now = S.aliasesOf(name);
      var addA = k.aliases.filter(function (a) { return !now.some(function (x) { return key(x) === key(a); }) && key(a) !== key(name); });
      var dropA = now.filter(function (x) { return !k.aliases.some(function (a) { return key(a) === key(x); }); });
      addA.forEach(function (a) { fileK[key(a)] = 1; });
      k.aliases.forEach(function (a) { fileK[key(a)] = 1; });
      // an alias that is a keyword of yours: a merge into this one (as the AI would suggest it; the merge keeps it as an alias)
      var mergeA = addA.filter(function (a) { return existing(a) && key(existing(a)) !== key(name); }).map(existing);
      addA = addA.filter(function (a) { return !(existing(a) && key(existing(a)) !== key(name)); });
      if (mergeA.length) {
        var n = 0;
        have.forEach(function (t) { if ([name].concat(mergeA).some(function (m) { return key(m) === key(t.tag); })) n += t.count; });
        out.push({ kind: 'merge', from: mergeA.concat(isNew ? [] : [name]), into: name, papers: n, why: 'From the keywords file' });
      }
      if (addA.length || dropA.length) out.push({ kind: 'alias', tag: name, add: addA, drop: dropA, why: 'From the keywords file', papers: 0 });
    });
    // the papers: the keywords each should carry (! lines), by main name (the file's aliases, then yours)
    var fileMain = {};
    v.keywords.forEach(function (k) { fileMain[key(k.name)] = k.name; k.aliases.forEach(function (a) { fileMain[key(a)] = k.name; }); });
    function mainName(w) { var m = fileMain[key(w)] || S.mainOf(w); return existing(m) || m; }
    var cs = S.concepts(), byId = {}, refsAll = S.all({});
    refsAll.forEach(function (r) {
      if (r.doi) byId[U.fold(U.cleanDoi(r.doi) || r.doi)] = r;
      if (r.pmid) byId['pmid:' + r.pmid] = r;
      byId['id:' + r.id] = r;
    });
    var give = {}, takeOff = {}, order = [];
    (v.papers || []).forEach(function (pp) {
      if (!pp.words) return;
      var id = String(pp.id).trim(), r = byId[U.fold(U.cleanDoi(id) || id)] || byId[id.toLowerCase()];
      if (!r) return;
      var want = [];
      pp.words.forEach(function (w) {
        if (w.charAt(0) === '@') {
          // a Concept: the paper has one of its keywords already, or gets the Concept's name as a keyword (which joins it)
          var cn = w.slice(1), fc = v.concepts.filter(function (c) { return key(c.name) === key(cn); })[0] || cs.filter(function (c) { return key(c.name) === key(cn); })[0];
          var words = fc ? fc.words.map(mainName) : [];
          if (want.concat(r.tags || []).some(function (t) { return words.some(function (x) { return key(x) === key(t); }); })) return;
          var name = fc ? fc.name : cn;
          if (fc && !fc.words.some(function (x) { return key(x) === key(name); })) fc.words = fc.words.concat([name]);
          if (!fc) v.concepts.push({ name: name, words: [name] });
          w = name;
        } else w = mainName(w);
        if (!want.some(function (x) { return key(x) === key(w); })) want.push(w);
      });
      want.forEach(function (w) {
        if ((r.tags || []).some(function (t) { return key(t) === key(w); })) return;
        if (!give[key(w)]) { give[key(w)] = { name: w, refs: [] }; order.push(key(w)); }
        give[key(w)].refs.push(r);
      });
      (r.tags || []).forEach(function (t) {
        if (want.some(function (x) { return key(x) === key(t); })) return;
        if (!takeOff[key(t)]) takeOff[key(t)] = { name: t, refs: [] };
        takeOff[key(t)].refs.push(r);
      });
    });
    var paperOut = [];
    order.forEach(function (k) {
      var g = give[k];
      if (!existing(g.name) && !fileK[k]) { out.push({ kind: 'new', tag: g.name, why: 'For papers in the keywords file', papers: 0 }); fileK[k] = 1; }
      paperOut.push({ kind: 'shelve', shelf: g.name, ids: g.refs.map(function (r) { return r.id; }), titles: g.refs.map(function (r) { return r.title || 'Untitled'; }), papers: g.refs.length, why: 'From the keywords file' });
    });
    Object.keys(takeOff).forEach(function (k) {
      var g = takeOff[k];
      paperOut.push({ kind: 'untag', tag: g.name, ids: g.refs.map(function (r) { return r.id; }), titles: g.refs.map(function (r) { return r.title || 'Untitled'; }), papers: g.refs.length, why: 'Not among the paper\u2019s keywords in the file', off: true });
    });
    // Concepts: new ones and changed ones; their keywords by main name (one not on a + line is made a keyword)
    var fileC = {};
    v.concepts.forEach(function (c) {
      fileC[key(c.name)] = 1;
      var words = [];
      c.words.forEach(function (w) {
        var m = existing(w) || S.mainOf(w);
        if (!existing(w) && U.fold(m) === U.fold(w) && !fileK[key(w)]) { out.push({ kind: 'new', tag: w, why: 'In a Concept of the keywords file', papers: 0 }); fileK[key(w)] = 1; }
        if (!words.some(function (x) { return key(x) === key(m); })) words.push(m);
      });
      var was = cs.filter(function (x) { return key(x.name) === key(c.name); })[0];
      var addW = words.filter(function (w) { return !was || !was.words.some(function (x) { return key(x) === key(w); }); });
      var dropW = was ? was.words.filter(function (x) { return !words.some(function (w) { return key(w) === key(x); }); }) : [];
      if (!was || addW.length || dropW.length) out.push({ kind: 'concept', was: was ? was.name : '', name: was ? was.name : c.name, words: words, add: addW, drop: dropW, why: 'From the keywords file', papers: 0 });
    });
    out = out.concat(paperOut);
    // what the file leaves out: offered as removals, off until ticked
    have.forEach(function (t) { if (!fileK[key(t.tag)]) out.push({ kind: 'delete', tag: t.tag, papers: t.count, why: 'Not in the keywords file', off: true }); });
    cs.forEach(function (c) { if (!fileC[key(c.name)]) out.push({ kind: 'concept-delete', name: c.name, papers: 0, why: 'Not in the keywords file', off: true }); });
    return out;
  }
  function openOrganise(host) {
    var refs = S.all({});
    if (!refs.length) {
      if (!host) { D.toast('Add some papers first.'); return; }
      D.clear(host);
      host.appendChild(h('div.empty', icon('shelf', 40), h('p.empty-text', 'Your keywords come from your papers. Add some papers first, then make Concepts from their keywords here.')));
      return;
    }
    var items = [];   // { p, on, input }
    var list = h('div.org-list');
    var aiRow = h('div.org-ai');
    var cloud = h('div.label-cloud.org-cloud');
    // Concepts: a name for several related keywords (aging pathology: Alzheimer, dementia, brain ageing), usable in the
    // reading logic as one element (@aging pathology); saved at once, not with Apply
    var conceptBox = h('div.org-concepts');
    function drawConcepts() {
      D.clear(conceptBox);
      conceptDrop = null;   // drawn afresh: an open Concept list goes with the rest
      var cs = S.concepts();
      var row = h('div.label-cloud.concept-cloud');
      cs.forEach(function (c) {
        var on = choosing && isSelC(c.name);
        var chip = h('button.label-chip.concept-chip', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(c.name) },
          h('span.concept-count', String(c.words.length)), h('span.concept-name', c.name));
        // tap: its keywords in a list below (or, while choosing, chosen or not); hold: start choosing with it
        holdOrTap(chip, function () { if (!choosing) { choosing = true; selC = [c.name]; redrawChoice(); } }, function () {
          if (choosing) { toggleSelC(c.name); redrawChoice(); return; }
          if (conceptDrop && conceptDrop.forName && U.fold(conceptDrop.forName) === U.fold(c.name)) { closeConceptDrop(); return; }
          openConceptDrop(c.name, c, chip);
        });
        row.appendChild(chip);
      });
      // New Concept: as New keyword, its name typed in place; ticked, the keywords to give it open below in a list
      var addC = inlineAdd('New Concept', 'Concept name', function (v) {
        var n = U.capital(v.replace(/[,@]/g, ' ').replace(/\s+/g, ' ').trim());
        if (S.concepts().some(function (x) { return sameName(x.name, n); })) { D.toast('There is a Concept with that name'); return false; }
        openConceptDrop(n, null);
      }, 'org-new-concept');
      row.appendChild(addC);
      conceptBox.appendChild(row);
    }
    /** A chip tapped or held: the screen stays where it is (the chips drawn again do not move it to the tools). */
    function stayPut(fn) {
      var scrollers = [], el = form || conceptBox;
      for (var x = el && el.parentNode; x && x.nodeType === 1; x = x.parentNode) if (x.scrollTop > 0) scrollers.push([x, x.scrollTop]);
      var se = doc.scrollingElement, top = se ? se.scrollTop : 0;
      fn();
      function back() { scrollers.forEach(function (s) { if (s[0].scrollTop !== s[1]) s[0].scrollTop = s[1]; }); if (se && se.scrollTop !== top) se.scrollTop = top; }
      back();
      if (root.requestAnimationFrame) root.requestAnimationFrame(back);
    }
    /** A chip that does one thing when held (a moment, or a right click) and another when tapped. */
    function holdOrTap(chip, onHold, onTap) {
      var timer = null, held = false;
      chip.addEventListener('pointerdown', function () {
        held = false;
        timer = root.setTimeout(guard(function () {
          timer = null; held = true;
          if (root.navigator && root.navigator.vibrate) { try { root.navigator.vibrate(18); } catch (err) { /* none */ } }
          stayPut(onHold);
        }), HOLD_MS);
      });
      function stop() { if (timer) { root.clearTimeout(timer); timer = null; } }
      chip.addEventListener('pointerup', stop);
      chip.addEventListener('pointerleave', stop);
      chip.addEventListener('pointercancel', stop);
      chip.addEventListener('contextmenu', guard(function (e) { e.preventDefault(); if (held) return; stop(); held = true; stayPut(onHold); held = false; }));
      // no focus left on a chip that is drawn again (the browser would scroll to where the focus goes)
      chip.addEventListener('mousedown', function (e) { e.preventDefault(); });
      chip.addEventListener('click', guard(function () { if (held) { held = false; return; } stayPut(onTap); }));
    }
    /**
     * A Concept's keywords as a list in place, under the Concepts: its keywords first (ticked), then your others; plain
     * rows, close together; at the bottom a box for a keyword not in the list yet (the green tick adds it, ticked).
     * c: the Concept being changed (Save, Delete), or null for a new one named n (Make it).
     */
    var conceptDrop = null;
    function closeConceptDrop() { if (conceptDrop && conceptDrop.parentNode) conceptDrop.parentNode.removeChild(conceptDrop); conceptDrop = null; }
    function openConceptDrop(n, c, anchorChip) {
      closeConceptDrop();
      var picked = c ? c.words.slice() : [];
      function has(w) { return picked.some(function (x) { return U.fold(x) === U.fold(w); }); }
      var rows = h('div.concept-drop-list', { role: 'group', 'aria-label': 'Keywords for ' + n });
      var save = h('button.btn.btn-primary.btn-small', { type: 'button' });
      function label() { save.textContent = (c ? 'Save' : 'Make it') + (picked.length ? ' (' + picked.length + ')' : ''); }
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function row(w, on) {
        var box = h('input', { type: 'checkbox' });
        box.checked = on;
        box.addEventListener('change', function () {
          if (box.checked) { if (!has(w)) picked.push(w); } else picked = picked.filter(function (x) { return U.fold(x) !== U.fold(w); });
          label();
        });
        return h('label.concept-drop-row', box, h('span.concept-drop-word', w), counts[U.fold(w)] ? h('span.concept-drop-n', String(counts[U.fold(w)])) : null);
      }
      // its keywords first, ticked; then the rest of yours
      picked.forEach(function (w) { rows.appendChild(row(w, true)); });
      S.tagCounts().forEach(function (t) { if (!has(t.tag)) rows.appendChild(row(t.tag, false)); });
      // a keyword not in the list: typed at the bottom, in place
      var input = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
        placeholder: 'Another keyword', 'aria-label': 'Another keyword for ' + n });
      var ok = h('button.org-kw-ok', { type: 'button', 'aria-label': 'Add this keyword', title: 'Add' }, icon('check', 12));
      var no = h('button.org-kw-no', { type: 'button', 'aria-label': 'Clear', title: 'Clear' }, icon('close', 12));
      [ok, no].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
      function addTyped() {
        var v = input.value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
        if (!v) { input.focus(); return; }
        var known = Array.prototype.map.call(rows.querySelectorAll('.concept-drop-word'), function (x) { return x.textContent; });
        var twin = known.filter(function (x) { return sameName(x, v); })[0];
        if (twin) {   // in the list already: ticked
          if (!has(twin)) picked.push(twin);
          Array.prototype.forEach.call(rows.querySelectorAll('.concept-drop-row'), function (r) { if (r.querySelector('.concept-drop-word').textContent === twin) r.querySelector('input').checked = true; });
        } else { picked.push(v); rows.appendChild(row(v, true)); }
        input.value = ''; label(); input.focus();
      }
      ok.addEventListener('click', guard(addTyped));
      no.addEventListener('click', function () { input.value = ''; input.blur(); });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guard(addTyped)(); } else if (e.key === 'Escape') { input.value = ''; input.blur(); } });
      input.addEventListener('focus', function () { keepAboveKeyboard(input); });
      save.addEventListener('click', guard(function () {
        if (!picked.length) { D.toast('Tick at least one keyword'); return; }
        var list = S.concepts();
        if (c) list = list.map(function (x) { return U.fold(x.name) === U.fold(c.name) ? { name: x.name, words: picked.slice() } : x; });
        else {
          var name = conceptName(n);   // the name is a keyword too (added when new)
          if (!name) return;
          list.push({ name: name, words: picked.slice() });
          n = name;
        }
        S.setConcepts(list);
        closeConceptDrop();
        drawConcepts();
        drawCloud();
        D.toast(c ? 'Concept ' + n + ' saved' : 'Concept ' + n + ' made: use it in your reading logic');
      }));
      label();
      conceptDrop = h('div.org-concept-drop', h('p.concept-panel-head', 'Keywords for ', h('b', n)), rows,
        h('span.org-kw-new.concept-drop-add', input, ok, no),
        h('div.org-drop-buttons',
          c ? h('button.btn.btn-quiet.btn-small.org-drop-delete', { type: 'button', onclick: guard(function () {
            closeConceptDrop();
            manual({ kind: 'concept-delete', name: c.name });   // a change to apply, as the others
          }) }, 'Delete') : null,
          h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: closeConceptDrop }, 'Cancel'), save));
      conceptDrop.forName = c ? c.name : null;
      // right under the chip tapped: a full-width row in the chips, so the chips after it move down while it is open
      var at = anchorChip && anchorChip.parentNode ? anchorChip : null;
      if (at) { conceptDrop.classList.add('is-in-row'); at.parentNode.insertBefore(conceptDrop, at.nextSibling); }
      else conceptBox.appendChild(conceptDrop);
      keepAboveKeyboard(conceptDrop);
    }
    drawConcepts();
    var bar = h('div.org-bar-tools');
    // after a keywords file: start from the file alone (every keyword, Concept and alias not in it removed)
    var fromFile = h('div.org-from-file', { hidden: 'hidden' });
    function drawFromFile() {
      var offs = items.filter(function (it) { return it.p.off; });
      D.clear(fromFile);
      fromFile.hidden = !offs.length;
      if (!offs.length) return;
      var all = offs.every(function (it) { return it.on; });
      fromFile.appendChild(h('button.btn.btn-small.org-replace' + (all ? '.is-on' : ''), { type: 'button', 'aria-pressed': all ? 'true' : 'false', onclick: guard(function () {
        if (all) { offs.forEach(function (it) { it.on = false; it.refresh(); }); count(); return; }
        D.dialog({ title: 'Start from the file?', danger: true, confirm: 'Use only the file',
          body: 'Every keyword, alias and Concept that is not in the file is removed, and each paper keeps only the keywords the file gives it. ' +
            'The changes are ticked here; nothing happens until you apply them.',
          onConfirm: guard(function () { offs.forEach(function (it) { it.on = true; it.refresh(); }); count(); }) });
      }) }, all ? 'Keep what is not in the file' : 'Remove everything not in the file'));
    }
    var tickAll = h('button.btn.btn-quiet.btn-small.org-tick-all', { type: 'button', onclick: guard(function () {
      var all = items.length && items.every(function (it) { return it.on; });
      items.forEach(function (it) { it.on = !all; it.check.checked = !all; if (it.chip) it.refresh(); else it.card.classList.toggle('is-off', all); });
      count();
    }) }, 'Untick all');
    var apply = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(confirmRun) });
    // the tools first (Add, Delete, Merge, Rename, UK / US, the wand), then the AI models (in the subtab; a screen of its
    // own has them in its top bar), then the keywords, the Concepts and the changes to apply
    var form = h('div.form.org-form',
      bar,
      host ? h('button.btn.btn-quiet.btn-small.org-ai-models', { type: 'button', onclick: guard(openTagSetup) }, icon('sparkle', 16), 'Setup AI models') : null,
      h('h2.form-section', 'Your keywords'), cloud, aiRow,
      h('h2.form-section', 'Concepts'), conceptBox,
      h('h2.form-section.org-changes-head', 'Changes', tickAll), fromFile, list);
    function count() {
      drawFromFile();
      var n = items.filter(function (it) { return it.on; }).length;
      apply.textContent = 'Apply ' + plural(n, 'change');
      apply.disabled = !n;
      apply.hidden = !n;   // nothing to apply: no button (in the subtab, its bar goes too)
      if (apply.parentNode && apply.parentNode.classList.contains('org-inline-apply')) apply.parentNode.hidden = !n;
      tickAll.hidden = !items.length;
      tickAll.textContent = items.length && items.every(function (it) { return it.on; }) ? 'Untick all' : 'Tick all';
      drawChanges();
      drawCloud();
    }
    // the tags as they will be once the ticked changes are applied
    function preview() {
      var names = S.tagCounts().map(function (t) { return t.tag; });
      items.forEach(function (it) {
        if (!it.on) return;
        var c = chosenOf(it), drop = {};
        if (c.kind === 'merge') { c.from.forEach(function (t) { drop[U.fold(t)] = 1; }); names = names.filter(function (t) { return !drop[U.fold(t)]; }); names.push(c.into); }
        else if (c.kind === 'rename') names = names.map(function (t) { return U.fold(t) === U.fold(c.from) ? c.to : t; });
        else if (c.kind === 'delete') names = names.filter(function (t) { return U.fold(t) !== U.fold(c.tag); });
        else if (c.kind === 'new' || c.kind === 'shelve' || c.kind === 'move') names.push(c.kind === 'new' ? c.tag : c.shelf);
      });
      var seen = {};
      return names.filter(function (t) { var k = U.fold(t); if (!k || seen[k]) return false; seen[k] = 1; return true; });
    }
    // hold a keyword or a Concept to start choosing; then Delete (one or more), Merge (two or more of one kind), Rename
    // (one), beside the search box while anything is chosen
    var choosing = false, sel = [], selC = [];
    function isSel(t) { return sel.some(function (x) { return U.fold(x) === U.fold(t); }); }
    function isSelC(n) { return selC.some(function (x) { return U.fold(x) === U.fold(n); }); }
    function toggleSelC(n) { if (isSelC(n)) selC = selC.filter(function (x) { return U.fold(x) !== U.fold(n); }); else selC.push(n); }
    function endChoice() { choosing = false; sel = []; selC = []; }
    function redrawChoice() { drawConcepts(); drawCloud(); }
    // a keyword's aliases: other names looked for with it (AD for Alzheimer's disease); papers and chips show it only
    var openAlias = null;
    function aliasRow(t) {
      var row = h('div.org-alias-row', { style: '--c:' + labelColour(t) },
        h('p.concept-panel-head', 'Aliases of ', h('b', t)));
      var list = h('div.org-alias-list');
      S.aliasesOf(t).forEach(function (a) {
        list.appendChild(h('span.org-alias', a, h('button.org-alias-x', { type: 'button', 'aria-label': 'Forget the alias ' + a, onclick: guard(function () { S.removeAlias(t, a); drawCloud(); }) }, icon('close', 11))));
      });
      list.appendChild(inlineAdd('Add alias', 'Alias', function (v) {
        if (sameName(v, t)) return false;
        var has = preview().filter(function (x) { return U.fold(x) === U.fold(v); })[0];
        // a keyword of yours made an alias: its papers get this keyword (as a merge)
        S.addAliases(t, [has || v]);
        refreshLibrary(false);
        drawCloud();
        drawConcepts();
      }, 'org-alias-add'));
      row.appendChild(list);
      row.appendChild(h('div.org-drop-buttons', h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { openAlias = null; drawCloud(); } }, 'Done')));
      return row;
    }
    function drawCloud() {
      D.clear(cloud);
      var now = preview();
      sel = sel.filter(function (t) { return now.some(function (x) { return U.fold(x) === U.fold(t); }); });
      selC = selC.filter(function (n) { return S.concepts().some(function (c) { return U.fold(c.name) === U.fold(n); }); });
      if (choosing && !sel.length && !selC.length) { choosing = false; drawConcepts(); }
      cloud.classList.toggle('is-choosing', choosing);
      now.forEach(function (t) {
        var on = choosing && isSel(t);
        var chip = h('button.label-chip', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(t) }, t);
        holdOrTap(chip, function () { if (!choosing) { choosing = true; sel = [t]; drawCloud(); } }, function () {
          choosing = true;
          if (isSel(t)) sel = sel.filter(function (x) { return U.fold(x) !== U.fold(t); }); else sel.push(t);
          drawCloud();
          if (!sel.length && selC.length) drawConcepts();
        });
        cloud.appendChild(chip);
        // its aliases: +2 beside it; tapped, they open in a row under it
        var al = S.aliasesOf(t);
        if (al.length) cloud.appendChild(h('button.org-alias-count', { type: 'button', 'aria-label': 'Aliases of ' + t, 'aria-expanded': sameName(openAlias || '', t) ? 'true' : 'false',
          style: '--c:' + labelColour(t), onclick: guard(function () { openAlias = sameName(openAlias || '', t) ? null : t; drawCloud(); }) }, '+' + al.length));
        if (openAlias && U.fold(openAlias) === U.fold(t)) cloud.appendChild(aliasRow(t));
      });
      // a new keyword: typed in place, at the end of the keywords (the tick or Enter keeps it, the cross or Esc leaves it)
      var addK = inlineAdd('New keyword', 'New keyword', function (v) {
        var twin = preview().filter(function (x) { return sameName(x, v); })[0];
        if (twin) { D.toast(U.fold(twin) === U.fold(v) ? 'There is a keyword with that name' : 'There is a keyword with that name: ' + twin); return false; }
        manual({ kind: 'new', tag: v });
      }, 'org-new-kw');
      cloud.appendChild(addK);
      drawBar();
      drawChoiceTools();
    }
    // Delete, Merge and Rename, in colour beside the search box, only while one or more keywords or Concepts are chosen
    var choiceTools = h('span.org-sel-tools', { hidden: 'hidden' });
    (function () {
      Array.prototype.forEach.call(doc.querySelectorAll('.org-sel-tools'), function (old) { if (old !== choiceTools && old.parentNode) old.parentNode.removeChild(old); });
      var v = host && host.closest('.view');
      var menu = v && v.querySelector('.ribbon .ribbon-menu');
      if (menu) menu.parentNode.insertBefore(choiceTools, menu);
    })();
    function drawChoiceTools() {
      D.clear(choiceTools);
      var any = choosing && (sel.length || selC.length);
      choiceTools.hidden = !any || !choiceTools.isConnected;
      if (!any) return;
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function tool(label, ic, enabled, fn, cls) {
        return h('button.org-sel-tool', { type: 'button', 'class': cls + (enabled ? '' : ' is-frozen'), disabled: enabled ? null : 'disabled', 'aria-label': label, title: label, onclick: guard(fn) }, icon(ic, 20));
      }
      var kws = sel.slice(), cns = selC.slice();
      choiceTools.appendChild(tool('Delete', 'trash', true, function () {
        endChoice();
        kws.forEach(function (t) { manual({ kind: 'delete', tag: t }); });
        cns.forEach(function (n) { manual({ kind: 'concept-delete', name: n }); });
        redrawChoice();
      }, 'is-delete'));
      choiceTools.appendChild(tool('Merge', 'merge', (kws.length >= 2 && !cns.length) || (cns.length >= 2 && !kws.length), function () {
        if (kws.length) {
          var group = kws.sort(function (a, b) { return (counts[U.fold(b)] || 0) - (counts[U.fold(a)] || 0); });
          mainDialog(group, function (v) { endChoice(); manual({ kind: 'merge', from: group, into: v }); redrawChoice(); });
        } else {
          nameDialog('Merge Concepts', 'Merging ' + quoteList(cns) + ' into one Concept named:', cns[0], 'Merge', function (v) { endChoice(); manual({ kind: 'concept-merge', from: cns, into: v }); redrawChoice(); });
        }
      }, 'is-merge'));
      if (kws.length === 1 && !cns.length) choiceTools.appendChild(tool('Aliases', 'hash', true, function () {
        var t = kws[0];
        endChoice(); openAlias = t; redrawChoice(); drawCloud();
      }, 'is-alias'));
      choiceTools.appendChild(tool('Rename', 'edit', kws.length + cns.length === 1, function () {
        if (kws.length) {
          var from = kws[0];
          nameDialog('Rename keyword', 'Renaming \u201c' + from + '\u201d to:', from, 'Rename', function (v) {
            if (v === from) return;
            var into = preview().filter(function (x) { return U.fold(x) === U.fold(v) && U.fold(x) !== U.fold(from); })[0];
            endChoice();
            if (into) manual({ kind: 'merge', from: [from], into: into }); else manual({ kind: 'rename', from: from, to: v });
            redrawChoice();
          });
        } else {
          var cf = cns[0];
          nameDialog('Rename Concept', 'Renaming the Concept \u201c' + cf + '\u201d to:', cf, 'Rename', function (v) {
            if (v === cf) return;
            if (S.concepts().some(function (x) { return sameName(x.name, v) && U.fold(x.name) !== U.fold(cf); })) { D.toast('There is a Concept with that name'); return; }
            endChoice(); manual({ kind: 'concept-rename', from: cf, to: v }); redrawChoice();
          });
        }
      }, 'is-rename'));
    }
    // one small window for a new tag, a merge and a rename: a line saying what happens, a name, and the button
    function nameDialog(title, lead, start, confirmLabel, done) {
      var input = h('input.input.org-dialog-input', { type: 'text', 'aria-label': title, autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'Keyword name' });
      input.value = start || '';
      var entry = D.dialog({ title: title, confirm: confirmLabel,
        body: h('div', lead ? h('p.org-dialog-lead', lead) : null, input),
        onConfirm: guard(function () {
          var v = input.value.replace(/\s+/g, ' ').trim();
          if (v) done(v);
        }) });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var b = entry && entry.el ? entry.el.querySelector('.dialog .btn-primary') : null; if (b) b.click(); else { var x = document.querySelector('.dialog .btn-primary'); if (x) x.click(); } } });
      root.setTimeout(function () { input.focus(); input.select(); }, 60);
    }
    /** Merging keywords: which one is the main keyword; the others become its aliases (nothing is forgotten). */
    function mainDialog(group, done) {
      var pick = group[0], box = h('div.org-main-pick', { role: 'radiogroup', 'aria-label': 'Main keyword' });
      group.forEach(function (t, i) {
        var r = h('input', { type: 'radio', name: 'org-main', value: t });
        r.checked = i === 0;
        r.addEventListener('change', function () { if (r.checked) pick = t; });
        var n = 0;
        S.tagCounts().forEach(function (x) { if (U.fold(x.tag) === U.fold(t)) n = x.count; });
        box.appendChild(h('label.org-main-row', r, h('span', t), n ? h('span.org-main-n', plural(n, 'paper')) : null));
      });
      D.dialog({ title: 'Merge keywords', confirm: 'Merge',
        body: h('div', h('p.org-dialog-lead', 'Which is the main keyword? The others become its aliases: papers and chips show the main one, and the aliases are still looked for in titles and abstracts.'), box),
        onConfirm: guard(function () { done(pick); }) });
    }
    function quoteList(list) { return list.map(function (t) { return '\u201c' + t + '\u201d'; }).join(', ').replace(/, ([^,]*)$/, ' and $1'); }
    function drawBar() {
      D.clear(bar);
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function tool(label, ic, enabled, fn, cls) {
        return h('button.org-tool', { type: 'button', 'class': (cls || '') + (enabled ? '' : ' is-frozen'), disabled: enabled ? null : 'disabled', 'aria-label': label, onclick: guard(fn) },
          icon(ic, 21), h('span.org-tool-label', label));
      }
      // British or American spelling for the chosen keywords: each becomes a rename (or a merge, if the other spelling exists)
      bar.appendChild(tool('UK / US', 'globe', choosing && sel.length >= 1, function () {
        var list = sel.slice();
        function to(way) {
          endChoice();
          var n = 0;
          list.forEach(function (from) {
            var v = TESS.logic.spellAs(from, way);
            if (v === from) return;
            n++;
            var into = preview().filter(function (x) { return U.fold(x) === U.fold(v) && U.fold(x) !== U.fold(from); })[0];
            if (into) manual({ kind: 'merge', from: [from], into: into }); else manual({ kind: 'rename', from: from, to: v });
          });
          if (!n) { drawCloud(); D.toast('Already spelled that way'); }
        }
        D.actionSheet(plural(list.length, 'keyword'), [
          { icon: 'edit', label: 'British spelling', hint: 'ageing, tumour, organise, haemorrhage', action: guard(function () { to('uk'); }) },
          { icon: 'edit', label: 'American spelling', hint: 'aging, tumor, organize, hemorrhage', action: guard(function () { to('us'); }) }
        ]);
      }));
      // the keywords file: keywords, aliases and Concepts as plain lines, to read or change elsewhere (an AI) and bring back
      bar.appendChild(tool('Export', 'share', true, exportVocab, 'is-export'));
      bar.appendChild(tool('Import', 'import', true, function () { bridge.pickImport(); }, 'is-import'));
      var wand = tool('Organise', 'wand', true, askAi, 'is-ai');   // the wand, labelled as the other tools
      wand.setAttribute('aria-label', 'Organise with AI');
      bar.appendChild(wand);
    }
    function manual(p) { p.why = 'Your change'; p.papers = p.papers || 0; p.manual = true; add(p); }
    function quote(t) { return '\u201c' + t + '\u201d'; }
    // the AI's proposals: coloured chips, all on; tap one to switch it off (or on again), hold it to change the name in place
    // (aiChips is made with the screen, above)
    // a change's icon, as on the tools you use by hand: Add, Delete, Merge, Rename, and an arrow for a move
    var KIND_ICON = { merge: 'merge', rename: 'edit', 'delete': 'trash', 'new': 'plus', shelve: 'plus', move: 'next', untag: 'close',
      concept: 'hash', 'concept-rename': 'edit', 'concept-merge': 'merge', 'concept-delete': 'trash', 'concept-move': 'next', alias: 'hash' };
    function kindIcon(p) { return icon(KIND_ICON[p.kind] || 'plus', 13); }
    // a change to papers names them: the first title (shortened), and how many more
    function onPapers(p) {
      var t = (p.titles || []).filter(Boolean);
      if (!t.length) return '';
      var first = t[0].length > 70 ? t[0].slice(0, 68).replace(/\s+\S*$/, '') + '\u2026' : t[0];
      return ': \u201c' + first + '\u201d' + (t.length > 1 ? ' and ' + (t.length - 1) + ' more' : '');
    }
    function chipText(p, name) {
      if (p.kind === 'merge' || p.kind === 'concept-merge') return p.from.join(' + ') + ' \u2192 ' + name;
      if (p.kind === 'rename') return p.from + ' \u2192 ' + name;
      if (p.kind === 'delete') return p.tag;
      if (p.kind === 'alias') return p.tag + (p.add.length ? ' +' + p.add.join(', +') : '') + (p.drop.length ? ' \u2212' + p.drop.join(', \u2212') : '');
      if (p.kind === 'untag') return p.tag + ' \u00b7 ' + plural(p.papers, 'paper') + onPapers(p);
      if (p.kind === 'concept-delete') return p.name;
      if (p.kind === 'concept-move') return p.word + ': ' + p.from + ' \u2192 ' + p.to;
      if (p.kind === 'concept-rename') return p.from + ' \u2192 ' + name;
      if (p.kind === 'concept') return (p.was && U.fold(p.was) !== U.fold(name) ? p.was + ' \u2192 ' : '') + name +
        (p.add && p.add.length ? ' +' + p.add.length : '') + (p.drop && p.drop.length ? ' \u2212' + p.drop.length : '');
      if (p.kind === 'shelve' || p.kind === 'move') return name + (p.papers ? ' \u00b7 ' + plural(p.papers, 'paper') : '') + onPapers(p);
      return name + (p.papers ? ' \u00b7 ' + p.papers : '');
    }
    // what a change does, in rows under its chip: the papers by full title, the keywords a Concept gets or loses ...
    function changeDetail(p, name) {
      var out = [];
      function rows(head, list, cls) {
        if (!list || !list.length) return;
        out.push(h('p.org-detail-head', head));
        out.push(h('ul.org-detail-rows' + (cls ? '.' + cls : ''), list.map(function (x) { return h('li', x); })));
      }
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function withCount(t) { var n = counts[U.fold(t)] || 0; return t + (n ? ' (' + plural(n, 'paper') + ')' : ''); }
      function titlesWith(tag) {
        return refs.filter(function (r) { return (r.tags || []).some(function (t) { return U.fold(t) === U.fold(tag); }); }).map(function (r) { return r.title || 'Untitled'; });
      }
      function conceptWords(n) { var c = S.concepts().filter(function (x) { return U.fold(x.name) === U.fold(n); })[0]; return c ? c.words || [] : []; }
      var k = p.kind;
      if (k === 'merge') {
        rows('Joined into ' + name, p.from.map(withCount));
        rows('Kept as aliases of ' + name, p.from.filter(function (t) { return U.fold(t) !== U.fold(name); }));
        rows('Papers', U.uniq([].concat.apply([], p.from.map(titlesWith))));
      }
      else if (k === 'rename') { out.push(h('p.org-detail-head', p.from + ' becomes ' + name)); rows('Papers', titlesWith(p.from)); }
      else if (k === 'delete') rows('Taken off these papers', titlesWith(p.tag));
      else if (k === 'alias') {
        rows('Aliases added to ' + p.tag, p.add, 'is-add');
        rows('Aliases forgotten', p.drop, 'is-drop');
        var joined = p.add.filter(function (a) { return titlesWith(a).length; });
        if (joined.length) rows('Keywords of yours that become aliases (their papers get ' + p.tag + ')', joined.map(withCount));
      }
      else if (k === 'untag') rows('Taken off these papers', p.titles);
      else if (k === 'shelve' || k === 'move' || k === 'new') rows((k === 'move' ? 'Moved to ' : 'Given to ') + name, p.titles || (p.ids || []).map(function (id) { var r = S.get(id); return r ? r.title : ''; }).filter(Boolean));
      else if (k === 'concept') {
        rows('Keywords added', p.add, 'is-add');
        rows('Keywords taken out', p.drop, 'is-drop');
        rows('Its keywords then', p.words);
      } else if (k === 'concept-merge') { p.from.forEach(function (n) { rows(n, conceptWords(n)); }); rows('Its keywords then', p.words); }
      else if (k === 'concept-rename') { out.push(h('p.org-detail-head', p.from + ' becomes ' + name)); rows('Its keywords', conceptWords(p.from)); }
      else if (k === 'concept-delete') rows('Its keywords (they stay as keywords)', conceptWords(p.name));
      else if (k === 'concept-move') out.push(h('p.org-detail-head', p.word + ' leaves ' + p.from + ' and joins ' + p.to));
      if (p.why) out.push(h('p.org-detail-why', p.why));
      if (!fixedName(p)) out.push(h('p.org-detail-why', 'Hold the chip to change the name.'));
      return out;
    }
    // changes with no new name to edit: a keyword or Concept removed, a keyword moved
    function fixedName(p) { return p.kind === 'alias' || p.kind === 'delete' || p.kind === 'untag' || p.kind === 'concept-delete' || p.kind === 'concept-move'; }
    function addChip(p) {
      var it = { p: p, on: true, chip: true };
      var target = p.kind === 'merge' || p.kind === 'concept-merge' ? p.into : p.kind === 'rename' || p.kind === 'concept-rename' ? p.to
        : p.kind === 'concept' ? p.name : p.kind === 'new' ? p.tag : p.shelf || '';
      it.input = h('input', { type: 'hidden' });
      it.input.value = target;
      var label = h('span.org-chip-text');
      var chip = h('button.label-chip.org-chip.is-on', { type: 'button', 'aria-pressed': 'true' }, kindIcon(p), label);
      function paint() {
        label.textContent = chipText(p, it.input.value);
        chip.style.setProperty('--c', labelColour(it.input.value || p.tag || p.name || p.word || ''));
        chip.classList.toggle('is-on', it.on);
        chip.classList.toggle('is-delete', p.kind === 'delete' || p.kind === 'untag' || p.kind === 'concept-delete');
        chip.setAttribute('aria-pressed', it.on ? 'true' : 'false');
      }
      it.refresh = paint;
      // hold (or double-click with a mouse): the chip becomes a text box with the name; Enter or leaving it keeps the change
      function edit() {
        if (fixedName(p)) return;
        var box = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Keyword name' });
        box.value = it.input.value;
        box.style.width = Math.max(8, box.value.length + 2) + 'ch';
        chip.parentNode.replaceChild(box, chip);
        box.focus(); box.select();
        keepAboveKeyboard(box);
        var done = false;
        function finish(keep) {
          if (done) return; done = true;
          var v = box.value.replace(/\s+/g, ' ').trim();
          if (keep && v) { it.input.value = v; it.on = true; }
          if (box.parentNode) box.parentNode.replaceChild(chip, box);
          paint(); count();
        }
        box.addEventListener('input', function () { box.style.width = Math.max(8, box.value.length + 2) + 'ch'; });
        box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
        box.addEventListener('blur', function () { finish(true); });
      }
      var timer = null, held = false;
      chip.addEventListener('pointerdown', function () { held = false; timer = root.setTimeout(function () { held = true; edit(); }, 520); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { chip.addEventListener(n, function () { root.clearTimeout(timer); }); });
      chip.addEventListener('contextmenu', function (e) { e.preventDefault(); if (!held) { root.clearTimeout(timer); edit(); } });
      chip.addEventListener('dblclick', function (e) { e.preventDefault(); edit(); });
      // the tick box on the left switches the change on or off; a tap on the chip opens what it does, in rows
      var tick = h('input.org-change-tick', { type: 'checkbox', 'aria-label': 'Apply this change' });
      tick.checked = it.on;
      tick.addEventListener('change', function () { it.on = tick.checked; paint(); count(); });
      var detail = null;
      chip.setAttribute('aria-expanded', 'false');
      chip.addEventListener('click', function (e) {
        if (held) { e.preventDefault(); held = false; return; }
        if (detail) { detail.parentNode.removeChild(detail); detail = null; wrap.classList.remove('is-open'); chip.setAttribute('aria-expanded', 'false'); return; }
        detail = h('div.org-change-detail', changeDetail(p, it.input.value));
        wrap.appendChild(detail);
        wrap.classList.add('is-open');
        chip.setAttribute('aria-expanded', 'true');
      });
      var wrap = h('span.org-change', tick, chip);
      var basePaint = paint;
      paint = function () { basePaint(); tick.checked = it.on; wrap.classList.toggle('is-off', !it.on); };
      it.refresh = paint;
      paint();
      it.card = wrap;
      it.check = tick;
      items.push(it);
      count();
      return it;
    }
    // what each change does, for its group in the list (and in the confirmation)
    function groupOf(p) {
      var k = p.kind;
      if (k === 'merge') return 'Merge keywords';
      if (k === 'rename') return 'Rename keywords';
      if (k === 'delete') return 'Remove keywords';
      if (k === 'alias') return 'Aliases';
      if (k === 'new') return 'Create keywords';
      if (k === 'shelve') return 'Add keywords to papers';
      if (k === 'move') return 'Move papers to keywords';
      if (k === 'concept-rename') return 'Rename Concepts';
      if (k === 'concept') return p.was ? 'Revise Concepts' : 'Create Concepts';
      if (k === 'untag') return 'Remove keywords from papers';
      if (k === 'concept-merge') return 'Merge Concepts';
      if (k === 'concept-delete') return 'Remove Concepts';
      if (k === 'concept-move') return 'Move keywords between Concepts';
      return 'Other changes';
    }
    var GROUP_ORDER = ['Aliases', 'Merge keywords', 'Rename keywords', 'Remove keywords', 'Create keywords', 'Add keywords to papers', 'Remove keywords from papers', 'Move papers to keywords',
      'Create Concepts', 'Revise Concepts', 'Rename Concepts', 'Merge Concepts', 'Move keywords between Concepts', 'Remove Concepts', 'Other changes'];
    // the changes, yours and the AI's, as chips in groups (as in the confirmation): tap a chip to switch it off or on,
    // hold it to change the name; each group switched all on or all off at once
    function drawChanges() {
      if (list.querySelector('.org-chip-edit')) return;   // a name being typed: drawn again when it is done
      D.clear(list);
      if (!items.length) { emptyNote(); return; }
      var groups = [], byName = {};
      items.forEach(function (it) {
        var g = groupOf(it.p);
        if (!byName[g]) { byName[g] = { name: g, list: [] }; groups.push(byName[g]); }
        byName[g].list.push(it);
      });
      groups.sort(function (a, b) { return GROUP_ORDER.indexOf(a.name) - GROUP_ORDER.indexOf(b.name); });
      groups.forEach(function (g) {
        var on = g.list.filter(function (it) { return it.on; }).length;
        var toggle = h('button.inline-link.org-group-all', { type: 'button', onclick: guard(function () {
          var all = g.list.every(function (it) { return it.on; });
          g.list.forEach(function (it) { it.on = !all; if (it.refresh) it.refresh(); });
          count();
        }) }, on === g.list.length ? 'None' : 'All');
        list.appendChild(h('section.org-group',
          h('div.org-group-head', h('b', g.name), h('span.org-group-count', on + ' of ' + g.list.length), toggle),
          h('div.label-cloud.org-group-chips.org-ai-chips', g.list.map(function (it) { return it.card; }))));
      });
    }
    function add(p) {
      return addChip(p);
    }
    var local = G.propose(refs);
    local.forEach(add);
    function emptyNote() {
      if (!items.length && !list.querySelector('.org-empty')) list.appendChild(h('p.org-empty', 'No changes yet. Your keywords look tidy: no spellings to merge and nothing for the papers without keywords.'));
    }
    // AI proposals, when a service is set up: small steps, with progress, a running log and a time estimate
    if (T.configured()) {
      emptyNote();
    } else {
      emptyNote();
    }
    // the wand in the tools: asks first, then AI proposes deletes, merges, renames and new tags as tick boxes
    var aiStarted = false;
    function askAi() {
      if (!T.configured()) {
        D.dialog({ title: 'Organise keywords with AI?', body: 'AI is not set up yet. Add a key for a free online service; then it proposes deletes, merges, renames and new keywords for you to choose.',
          confirm: 'Set up AI', onConfirm: guard(openTagSetup) });
        return;
      }
      if (aiStarted) { D.toast('AI is already working on it'); return; }
      if (!G.steps(refs, local, 10, undefined, S.concepts()).length) { D.toast('Nothing for the AI to look at yet'); return; }
      // the instructions the AI gets, to read and revise (kept for next time); and whether to read every full text
      var guide = h('textarea.input.ai-guide', { rows: '9', 'aria-label': 'Instructions for the AI', spellcheck: 'true' });
      guide.value = S.getMeta('ai_organise_guide', '') || G.DEFAULT_GUIDE;
      // your edits kept on this phone as you type; Reset to default puts the default back and forgets them
      function keepGuide() { var g = guide.value.trim(); S.setMeta('ai_organise_guide', !g || g === G.DEFAULT_GUIDE ? '' : g); }
      guide.addEventListener('input', keepGuide);
      var reset = h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { guide.value = G.DEFAULT_GUIDE; keepGuide(); } }, 'Reset to default');
      var pdfs = refs.filter(function (r) { return r.pdf; }).length;
      var full = h('input', { type: 'checkbox', 'aria-label': 'Read every full text' });
      full.checked = S.getMeta('ai_organise_fulltext', '') === '1';
      if (!pdfs) full.disabled = true;
      var extra = h('div.ai-guide-box',
        h('div.ai-guide-head', h('span.field-label', 'Instructions for the AI'), reset),
        guide,
        h('p.help-note.note-line.flush', 'Tesseract adds your keywords, Concepts and papers after this, and the answer format it reads back.'),
        h('label.ai-fulltext', full, h('span', h('span.ai-fulltext-title', 'Read every full text: 10 new keywords per paper'),
          h('span.ai-fulltext-sub', pdfs ? 'One more request for ' + (pdfs === 1 ? 'the paper' : 'each of the ' + pdfs + ' papers') + ' with a PDF (slower; the whole PDF with Gemini, its first pages with the other services).' : 'None of your papers has a PDF yet.'))));
      chooseAi('Organise keywords with AI?', 'Organise',
        'The AI reads your keywords, your Concepts and the papers\u2019 titles and abstracts; it revises and adds Concepts (other spellings, wordings and closely related keywords, and better names), and proposes merges, renames (capitals, spelling, punctuation, hyphens), deletes, and ' +
          '10 keywords for each paper, at least 5 of them new. Each comes as a coloured chip, switched on: tap one to switch it off, hold it to change the name. Nothing changes until you apply.',
        function () {
          if (aiStarted) return;
          var g = guide.value.trim();
          S.setMeta('ai_organise_guide', !g || g === G.DEFAULT_GUIDE ? '' : g);
          S.setMeta('ai_organise_fulltext', full.checked ? '1' : '');
          var plan = G.steps(refs, local, 10, undefined, S.concepts(), { guide: g, fullText: full.checked && pdfs > 0 });
          aiStarted = true; runAi(plan, T.chain().map(function (p) { return p.name; }).join(', ').replace(/, ([^,]*)$/, ' and $1'));
        }, extra, true);
    }
    function clock(ms) {
      var t = Math.max(0, Math.round(ms / 1000));
      return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2);
    }
    function runAi(plan, who) {
      var started = Date.now(), done = 0, found = 0, stopping = false, timer = null, finished = false;
      var shelfCards = {};   // AI shelve proposals by shelf, so batches add to one card
      var bar = h('span', { style: 'width:0%' });
      var barBox = h('div.local-bar.org-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(plan.length), 'aria-valuenow': '0' }, bar);
      var status = h('p.org-status');
      var timing = h('p.org-timing');
      var log = h('ul.org-log');
      var stop = h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: guard(function () {
        stopping = true; stop.disabled = true; stop.textContent = 'Stopping after this step\u2026';
      }) }, 'Stop');
      // a bar for each AI service, all asked at once (their steps done), and one for combining their answers
      var lanes = {};
      function lane(id, name) {
        if (lanes[id]) return lanes[id];
        var fill = h('span', { style: 'width:0%' }), state = h('span.org-lane-state', 'Waiting');
        var row = h('div.org-lane', h('div.org-lane-head', h('span.org-lane-name', name), state),
          h('div.local-bar.org-lane-bar', { role: 'progressbar', 'aria-label': name, 'aria-valuemin': '0', 'aria-valuemax': String(plan.length), 'aria-valuenow': '0' }, fill));
        lanes[id] = { row: row, fill: fill, state: state, done: 0 };
        laneBox.appendChild(row);
        return lanes[id];
      }
      var laneBox = h('div.org-lanes');
      T.chain().forEach(function (p) { lane(p.id, p.name); });
      var mix = lane('_combine', 'Combining the answers');
      function onProgress(ev) {
        if (ev.state === 'combining' || ev.state === 'combined' || ev.combining) {
          mix.state.textContent = ev.state === 'combining' ? ev.name + '\u2026' : ev.state === 'combined' ? 'By ' + ev.name : ev.name + ' failed; next';
          mix.row.classList.toggle('is-busy', ev.state === 'combining');
          if (ev.state === 'combined') { mix.done++; mix.fill.style.width = Math.round(mix.done / plan.length * 100) + '%'; }
          return;
        }
        var l = lane(ev.id, ev.name);
        l.row.classList.toggle('is-busy', ev.state === 'asking');
        l.row.classList.toggle('is-failed', ev.state === 'failed');
        if (ev.state === 'asking') l.state.textContent = 'Working on step ' + (current + 1) + '\u2026';
        else {
          l.done++;
          l.fill.style.width = Math.round(l.done / plan.length * 100) + '%';
          l.fill.parentNode.setAttribute('aria-valuenow', String(l.done));
          l.state.textContent = ev.state === 'failed' ? 'Failed: ' + String(ev.message || '').slice(0, 60) : l.done + ' of ' + plan.length;
        }
      }
      var current = 0;
      aiRow.appendChild(h('div.org-progress',
        h('p.org-wait', h('span.spinner.spinner-small', { 'aria-hidden': 'true' }), 'Asking ' + who + ' at once for more proposals'),
        barBox, laneBox, status, timing, log, stop));
      function tick() {
        if (!aiRow.isConnected) { clearInterval(timer); return; }
        var el = Date.now() - started;
        var share = done ? (done / plan.length) : 0;
        var pct = Math.round(share * 100);
        bar.style.width = pct + '%';
        barBox.setAttribute('aria-valuenow', String(done));
        if (finished) return;
        timing.textContent = done
          ? 'Elapsed ' + clock(el) + ' \u00b7 about ' + clock(el / done * (plan.length - done)) + ' left (' + done + ' of ' + plan.length + ' steps done)'
          : 'Elapsed ' + clock(el) + ' \u00b7 estimate after the first step.';
      }
      timer = setInterval(tick, 1000);
      function note(text) { log.appendChild(h('li', text)); }
      function finish(msg) {
        finished = true;
        clearInterval(timer);
        bar.style.width = '100%';
        D.clear(aiRow);
        aiRow.appendChild(h('ul.org-log', Array.prototype.map.call(log.children, function (li) { return h('li', li.textContent); })));
        aiRow.appendChild(h('p.org-note', msg + ' Total time ' + clock(Date.now() - started) + '. The coloured chips come from ' + who + ', which ' + (/ and /.test(who) ? 'were' : 'was') + ' sent your keywords and the papers\u2019 titles and the start of their abstracts.'));
        emptyNote();
      }
      function addAi(p) {
        if (p.kind === 'shelve' || p.kind === 'move') {
          var k = p.kind + ':' + U.fold(p.shelf), ex = shelfCards[k];
          if (ex) {
            ex.p.ids = ex.p.ids.concat(p.ids); ex.p.titles = ex.p.titles.concat(p.titles); ex.p.papers = ex.p.ids.length;
            if (p.from) { ex.p.from = ex.p.from || {}; Object.keys(p.from).forEach(function (id) { ex.p.from[id] = p.from[id]; }); }
            ex.refresh();
            return;
          }
          shelfCards[k] = add(p);
        } else add(p);
      }
      function next(i) {
        if (!aiRow.isConnected) { clearInterval(timer); return; }
        if (i >= plan.length || stopping) { finish(stopping && i < plan.length ? 'Stopped after ' + done + ' of ' + plan.length + ' steps.' : (found ? 'Finished.' : 'Finished; the AI had nothing more to propose.')); return; }
        var st = plan[i], t0 = Date.now();
        current = i;
        status.textContent = 'Step ' + (i + 1) + ' of ' + plan.length + ': ' + st.label + '\u2026';
        var job = { prompt: st.prompt.text, json: !!st.prompt.json };
        if (st.pdf) {
          var pages = '';
          try { pages = JSON.parse(bridge.pdfText(st.pdf)).text || ''; } catch (e) { pages = ''; }
          job = { prompt: st.prompt.text + (pages ? '\nThe paper\'s text:\n' + pages.slice(0, 30000) : ''), pdfFile: st.pdf, pdfPrompt: st.prompt.text + '\nThe paper is the attached PDF.' };
        }
        job.everyone = true;
        job.onProgress = guard(function (ev) { if (aiRow.isConnected) onProgress(ev); });
        // an answer that cannot be read is asked for once more, saying so (from the first service ready, then the next)
        var retried = false;
        function ask(j) { T.generate(j, answered); }
        var answered = guard(function (err, text, info) {
          if (!aiRow.isConnected) { clearInterval(timer); return; }
          if (!err && !retried && st.prompt.json && !G.parse(text, st.prompt)) {
            retried = true;
            note('Step ' + (i + 1) + ': the answer could not be read; asking ' + (info && info.name ? info.name.split(',')[0] : 'again') + ' once more');
            ask({ prompt: st.prompt.text + '\n\nYour last answer could not be read. Answer again with only the JSON object described above: {"actions": [...]}.', json: true, single: true,
              onProgress: job.onProgress });
            return;
          }
          var secs = Math.round((Date.now() - t0) / 1000);
          done++;
          if (err) {
            note('Step ' + (i + 1) + ' failed after ' + secs + ' s: ' + err.message);
            finish('Stopped: ' + err.message);
            return;
          }
          var more = G.parse(text, st.prompt);
          if (!more) {
            var said = String(text || '').replace(/\s+/g, ' ').trim();
            note('Step ' + (i + 1) + ': ' + info.name + ' answered in a form Tesseract could not read (' + secs + ' s)' +
              (said ? ': \u201c' + said.slice(0, 140) + (said.length > 140 ? '\u2026' : '') + '\u201d' : ': an empty answer') +
              '. A larger model gives better results.');
          }
          else {
            more = G.fresh(local, more);
            var drop = list.querySelector('.org-empty');
            if (drop) drop.parentNode.removeChild(drop);
            more.forEach(addAi);
            found += more.length;
            note('Step ' + (i + 1) + ': ' + (more.length ? plural(more.length, 'proposal') + ' added' : 'nothing to add') + ' (' + secs + ' s)');
          }
          tick();
          next(i + 1);
        });
        ask(job);
      }
      setTimeout(function () { tick(); next(0); }, 0);   // after the screen is on show
    }
    function chosenOf(it) {
      var p = it.p, v = it.input.value.replace(/\s+/g, ' ').trim();
      var c = {};
      Object.keys(p).forEach(function (k) { c[k] = p[k]; });
      if (p.kind === 'merge' || p.kind === 'concept-merge') c.into = v || p.into;
      else if (p.kind === 'rename' || p.kind === 'concept-rename') c.to = v || p.to;
      else if (p.kind === 'concept') c.name = v || p.name;
      else if (p.kind === 'new') c.tag = v || p.tag;
      else if (!fixedName(p) && p.kind !== 'concept-merge') c.shelf = v || p.shelf;
      return c;
    }
    function confirmRun() {
      var chosen = items.filter(function (it) { return it.on; });
      if (!chosen.length) return;
      var lines = chosen.map(function (it) {
        if (it.chip && it.p.kind === 'shelve') return (it.input.value || it.p.shelf) + (it.p.papers ? ' \u00b7 ' + plural(it.p.papers, 'paper') : '');
        if (it.chip) return chipText(it.p, it.input.value);
        var v = it.input.value.trim(), hd = it.card.querySelector('.org-head').textContent;
        // short: the keywords and an arrow
        if (it.p.kind === 'merge' && it.p.from) return it.p.from.join(' + ') + ' \u2192 ' + (v || it.p.into);
        if (it.p.kind === 'rename' && it.p.from) return it.p.from + ' \u2192 ' + (v || it.p.to);
        if (it.p.kind === 'delete' && it.p.tag) return it.p.tag;
        if (it.p.kind === 'new' && v) return v;
        if (it.p.kind === 'concept-rename' && it.p.from) return it.p.from + ' \u2192 ' + (v || it.p.to);
        if (it.p.kind === 'concept') return v || it.p.name;
        if (it.p.kind === 'concept-rename') return hd + ' to \u201c' + v + '\u201d';
        if (it.p.kind === 'concept') return hd + (v && v !== it.p.name ? ', named \u201c' + v + '\u201d' : it.p.was ? '' : ', named \u201c' + it.p.name + '\u201d');
        return hd + (it.p.kind === 'delete' || it.p.manual ? '' : ': ' + v);
      });
      // the changes as chips to switch on and off, grouped by what they do and to what (keywords or Concepts); each
      // group can be switched all on or all off. Switched here, a change is switched in the list behind too
      function setOn(it, on) {
        it.on = on;
        if (it.chip) { if (it.refresh) it.refresh(); }
        else { it.check.checked = on; it.card.classList.toggle('is-off', !on); }
      }
      var applyBtn = null, title = h('span'), groups = [], byName = {};
      chosen.forEach(function (it, i) {
        var g = groupOf(it.p);
        if (!byName[g]) { byName[g] = { name: g, list: [] }; groups.push(byName[g]); }
        byName[g].list.push({ it: it, text: lines[i] });
      });
      groups.sort(function (a, b) { return GROUP_ORDER.indexOf(a.name) - GROUP_ORDER.indexOf(b.name); });
      function recount() {
        var n = chosen.filter(function (it) { return it.on; }).length;
        title.textContent = 'Apply ' + plural(n, 'change') + '?';
        if (applyBtn) { applyBtn.disabled = !n; applyBtn.textContent = n ? 'Apply ' + n : 'Apply'; }
        groups.forEach(function (g) {
          var on = g.list.filter(function (x) { return x.it.on; }).length;
          g.count.textContent = on + ' of ' + g.list.length;
          g.toggle.textContent = on === g.list.length ? 'None' : 'All';
          g.list.forEach(function (x) { x.chip.classList.toggle('is-on', x.it.on); x.chip.setAttribute('aria-pressed', x.it.on ? 'true' : 'false'); });
        });
        count();
      }
      var box = h('div.org-confirm');
      groups.forEach(function (g) {
        g.count = h('span.org-group-count');
        g.toggle = h('button.inline-link.org-group-all', { type: 'button', onclick: function () {
          var on = !g.list.every(function (x) { return x.it.on; });
          g.list.forEach(function (x) { setOn(x.it, on); });
          recount();
        } });
        var chips = h('div.org-group-chips', g.list.map(function (x) {
          x.chip = h('button.org-cchip', { type: 'button', onclick: function () { setOn(x.it, !x.it.on); recount(); } }, kindIcon(x.it.p), h('span', x.text));
          return x.chip;
        }));
        box.appendChild(h('section.org-group', h('div.org-group-head', h('b', g.name), g.count, g.toggle), chips));
      });
      D.dialog({ title: '', confirm: 'Apply', body: h('div.org-confirm-box', h('div.org-confirm-head', h('b.org-confirm-title', title)), box),
        onConfirm: guard(function () { if (items.some(function (it) { return it.on; })) run(); }) });
      var dlg = doc.querySelectorAll('.overlay-dialog');
      dlg = dlg[dlg.length - 1];
      applyBtn = dlg ? dlg.querySelector('.dialog-buttons .btn-primary') : null;
      recount();
    }
    function run() {
      var chosen = items.filter(function (it) { return it.on; }).map(chosenOf);
      // Concepts: renamed first, then merged, then moved or revised, deleted last, so each finds the Concept it names
      // (a change named after a Concept renamed or merged in this run follows it there)
      var RANK = { 'concept-rename': 1, 'concept-merge': 2, 'concept-move': 3, concept: 3, 'concept-delete': 4 };
      chosen = chosen.map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) {
        var ra = RANK[a.c.kind] || 0, rb = RANK[b.c.kind] || 0;
        return ra - rb || a.i - b.i;
      }).map(function (x) { return x.c; });
      conceptNotes = [];
      var before = {};
      S.all({}).forEach(function (ref) { before[ref.id] = (ref.tags || []).join('\n'); });
      chosen.forEach(function (c) {
        if (c.kind === 'merge') { c.from.forEach(function (t) { if (U.fold(t) !== U.fold(c.into)) keepColour(t, c.into); }); S.retag(c.from, c.into); S.addAliases(c.into, c.from); }
        else if (c.kind === 'rename') { keepColour(c.from, c.to); S.retag([c.from], c.to); }
        else if (c.kind === 'delete') S.retag([c.tag], '');
        else if (c.kind === 'new') S.addTag(c.tag);
        else if (c.kind === 'alias') {
          if (c.add.length) { c.add.forEach(function (a) { keepColour(a, c.tag); }); S.addAliases(c.tag, c.add); }
          c.drop.forEach(function (a) { S.removeAlias(c.tag, a); });
        }
        else if (/^concept/.test(c.kind)) applyConcept(c);
        else {
          S.all({}).forEach(function (ref) {
            var next = G.apply({ id: ref.id, tags: ref.tags }, c);
            if (next) { ref.tags = next; S.update(ref.id, ref); }
          });
        }
      });
      var changed = 0;
      S.all({}).forEach(function (ref) { if (before[ref.id] !== (ref.tags || []).join('\n')) changed++; });
      if (host) openOrganise(host); else pop();
      refreshLibrary(false);
      if (roots.folders && roots.folders.render) roots.folders.render();
      var note = conceptNotes.length ? ' ' + conceptNotes.join(' ') : '';
      D.toast((changed ? 'Keywords tidied: ' + plural(changed, 'paper') + ' changed.' : 'Keywords updated.') + note);
    }
    var conceptNotes = [];
    // Concepts: a revised or new one replaces any of the same name; a new name carries the reading logic along
    var renamedTo = {};   // folded old name -> the name it has now (renamed or merged in this run)
    function currentName(n) {
      var seen = {};
      while (renamedTo[U.fold(n)] && !seen[U.fold(n)]) { seen[U.fold(n)] = 1; n = renamedTo[U.fold(n)]; }
      return n;
    }
    function cleanName(n) { return U.capital(String(n || '').replace(/[,@]/g, ' ').replace(/\s+/g, ' ').trim()); }
    // a Concept's name is a keyword too: an existing keyword of that name (any spelling) gives its spelling, else it is added
    function asKeyword(n) {
      var kw = S.tagCounts().filter(function (t) { return sameName(t.tag, n); })[0];
      if (kw) return kw.tag;
      S.addTag(n);
      return n;
    }
    function applyConcept(c) {
      var list = S.concepts();
      function named(n) { n = currentName(n); return list.filter(function (x) { return sameName(x.name, n); })[0]; }
      if (c.kind === 'concept-delete') {
        var gone = named(c.name);
        if (!gone) return;
        S.setConcepts(list.filter(function (x) { return x !== gone; }));
        var used = conceptUses(gone.name);
        if (used) conceptNotes.push('@' + gone.name + ' was in ' + plural(used, 'keyword group') + ' of your search logic: ' + (used === 1 ? 'it matches' : 'they match') + ' nothing now.');
        return;
      }
      if (c.kind === 'concept-merge') {
        var into = cleanName(c.into);
        if (!into) return;
        var froms = c.from.map(named).filter(Boolean), target = named(into);
        if (!froms.length) return;
        // into an existing Concept (one of them, or another): it keeps its spelling; a new name: a keyword too
        into = target ? target.name : asKeyword(into);
        var words = [];
        froms.concat(target && froms.indexOf(target) < 0 ? [target] : []).forEach(function (x) {
          x.words.forEach(function (w) { if (!words.some(function (y) { return sameName(y, w); })) words.push(w); });
        });
        list = list.filter(function (x) { return x !== target && froms.indexOf(x) < 0; });
        list.push({ name: into, words: words });
        S.setConcepts(list);
        // the reading logic follows: each merged Concept's name becomes the new one
        froms.forEach(function (x) { if (!sameName(x.name, into)) { renameConceptInLogic(x.name, into); renamedTo[U.fold(x.name)] = into; } });
        return;
      }
      if (c.kind === 'concept-move') {
        var from = named(c.from), to = named(c.to);
        if (!from) return;
        from.words = from.words.filter(function (w) { return !sameName(w, c.word); });
        if (to) { if (!to.words.some(function (w) { return sameName(w, c.word); })) to.words.push(c.word); }
        else list.push({ name: asKeyword(cleanName(c.to)), words: [c.word] });
        S.setConcepts(list);
        return;
      }
      if (c.kind === 'concept-rename') {
        var old = named(c.from), newName = cleanName(c.to);
        if (!old || !newName || sameName(old.name, newName)) return;
        // a name another Concept has: not renamed (merge them instead), and said so
        if (list.some(function (x) { return x !== old && sameName(x.name, newName); })) { conceptNotes.push(old.name + ' was not renamed: there is a Concept named ' + newName + ' (merge them instead).'); return; }
        newName = asKeyword(newName);
        list = list.map(function (x) { return x === old ? { name: newName, words: x.words } : x; });
        S.setConcepts(list);
        renameConceptInLogic(old.name, newName);
        renamedTo[U.fold(old.name)] = newName;
        return;
      }
      // a Concept renamed in this same run is found, and kept, by its new name
      var now = c.was ? currentName(c.was) : '';
      var was = now && list.filter(function (x) { return sameName(x.name, now); })[0];
      var name = cleanName(c.was && sameName(c.name, c.was) ? now : c.name);
      if (!name) return;
      list = list.filter(function (x) { return x !== was && !sameName(x.name, name); });
      list.push({ name: name, words: c.words });
      S.setConcepts(list);
      if (was && !sameName(was.name, name)) renameConceptInLogic(was.name, name);
    }
    function keepColour(from, to) {
      labelColour(from);
      var a = U.fold(from), b = U.fold(to);
      if (labelMap[a] !== undefined && labelMap[b] === undefined) { labelMap[b] = labelMap[a]; S.setMeta('label_colours', JSON.stringify(labelMap)); }
    }
    // a keywords file brought in: its changes as chips to tick (additions on, removals off until you tick them)
    if (pendingVocab) { var pv = pendingVocab; pendingVocab = null; vocabChanges(pv).forEach(function (p) { var it = add(p); if (p.off && it) { it.on = false; it.refresh(); } }); drawChanges(); count(); }
    count();
    if (host) {
      D.clear(host);
      host.appendChild(form);
      host.appendChild(h('div.org-inline-apply', { hidden: apply.hidden ? 'hidden' : null }, apply));
      return;
    }
    var view = frame('Keywords and Concepts', D.iconButton('sparkle', 'AI models', guard(openTagSetup)), form, apply);
    push(view);
  }

  // =====================================================================
  // Theme
  // =====================================================================

  /** One palette everywhere: the dark one, whatever the phone's own setting. */
  /** The theme chosen in Library tools: night (the default), day, or as the phone or computer is set. */
  function applyTheme() {
    var choice = S.getMeta('theme', 'night'), night = true;
    if (choice === 'day') night = false;
    else if (choice === 'system') { try { night = !!JSON.parse(bridge.info()).night; } catch (e) { night = true; } }
    doc.documentElement.setAttribute('data-theme', night ? 'night' : 'day');
    try { bridge.setChrome(night ? '#000000' : '#F3F4F9', night); } catch (e) { /* older shell */ }
  }

  // =====================================================================
  // Events from the native side
  // =====================================================================

  function handleEvents(events) {
    // another member's library is open: what the phone reports is for your own, handled when you come back to it
    // (the tour's examples are shown: the same, but for the server's answers to what was asked during the tour, which
    // is My network's own page; what was asked before it began was asked for your library, and waits with the rest)
    if (demo) {
      events = (events || []).filter(function (ev) {
        if (ev.type !== 'cloud' || !(Number(String(ev.id || '').slice(1)) > demo.asked)) return true;
        try { TESS.cloud.onEvent(ev); } catch (e) { /* that answer is lost; the page asks again when shown */ }
        return false;
      });
    }
    if (visit || demo) { visitEvents.push.apply(visitEvents, events || []); return; }
    // the library may have changed in the app itself (an import, a restore, a PDF): look again then, not on every answer
    // what the phone changed in the library itself: what is kept for the screens is worked out again. (The check for new
    // papers, feed and feedmore, only reads the library: Feed.java writes the feed and follows tables, not refs.)
    var CHANGES = { text: 1, pdf: 1, restore: 1, dataload: 1, download: 1, pdfsback: 1, folderpdfs: 1 };
    if (S.forgetIndex && events.some(function (ev) { return CHANGES[ev.type]; })) S.forgetIndex();
    var texts = [];
    events.forEach(function (ev) {
      try {
        if (ev.type === 'text') texts.push({ name: ev.name || '', text: ev.text || '', subject: ev.subject || '' });
        else if (ev.type === 'pdf') receivePdf(ev);
        else if (ev.type === 'http') { if (!T.onHttpEvent(ev)) L.onHttpEvent(ev); }
        else if (ev.type === 'cloud') TESS.cloud.onEvent(ev);
        else if (ev.type === 'photo') { if (TESS.people) TESS.people.onPhoto(ev); }
        else if (ev.type === 'error') D.toast(ev.message || 'Something went wrong.');
        else if (ev.type === 'saved') {
          if (!ev.ok) D.toast(ev.message || 'The file could not be saved.');
          else if (ev.what === 'backup') D.toast('Backup saved' + (ev.pdfs ? ' with ' + plural(ev.pdfs, 'PDF') : ''));
          else if (ev.what === 'profile') D.toast('Tesseract profile saved');
          else D.toast('Saved ' + (ev.name || 'the file'));
        } else if (ev.type === 'restore') restore(ev);
        else if (ev.type === 'config') applyTheme();
        else if (ev.type === 'download') downloaded(ev);
        else if (ev.type === 'dlprogress') pdfProgress(ev);
        else if (ev.type === 'datafolder') dataFolderAnswer(ev);
        else if (ev.type === 'dataload') dataLoaded(ev);
        else if (ev.type === 'pdfsback') pdfsBack(ev);
        else if (ev.type === 'datasaved') { if (!ev.ok && ev.message && !keep.toldFail) { keep.toldFail = true; D.toast(ev.message); } }
        else if (ev.type === 'folderscan') folderProgress(ev);
        else if (ev.type === 'folderpdfs') folderPdfs(ev);
        else if (ev.type === 'ocr') handleOcr(ev);
        else if (ev.type === 'feedmore') { if (roots.feed && roots.feed.doneMore) roots.feed.doneMore(ev); if (ev.quota) quotaReached(); }
        else if (ev.type === 'feed') {
          if (ev.quota) quotaReached();
          if (roots.feed) roots.feed.doneRefreshing(ev);
          syncTabs();
        } else if (ev.type === 'open' && (ev.what === 'feed' || ((ev.what === 'people' || ev.what === 'network') && roots.network))) showRoot(ev.what === 'people' ? 'network' : ev.what);
        else if (ev.type === 'folder') {
          var cur = top();
          if (cur && cur.refreshFolder) { pop(); openDownloadSettings(); }
          else if (cur && cur.onShow && cur !== stack[0]) cur.onShow();
          D.toast('PDFs will be saved in ' + folderInfo().label);
          if (pendingAfterFolder) { var go = pendingAfterFolder; pendingAfterFolder = null; go(); }
        }
      } catch (e) { reportError(e); }
    });
    if (texts.length) {
      try { receiveText(texts); } catch (e) { reportError(e); }
    }
  }

  function restore(ev) {
    if (!ev.ok) { D.toast(ev.message || 'That file could not be read as a backup.'); return; }
    // a whole library file (tesseract-library.json or one under an earlier name, or the account copy saved as a file): papers,
    // what you read and settings, as from Download/Tesseract
    var whole = false;
    try { whole = Array.isArray(JSON.parse(ev.json).follows); } catch (e) { whole = false; }
    if (whole && !Object.keys(ev.renamed || {}).length) { offerPdfs(bringBack(ev.json, [], 'that file')); return; }
    var res = S.restoreBackup(ev.json, ev.renamed || {}, ev.files || null);
    refreshLibrary(true);
    var cur = top();
    if (cur && cur.onShow && cur !== stack[0]) cur.onShow();
    var parts = [];
    if (res.added.length) parts.push('added ' + res.added.length);
    if (res.merged.length) parts.push('updated ' + res.merged.length);
    D.toast(parts.length ? 'Backup restored: ' + parts.join(', ') : 'Backup restored: everything was already here');
    // a .json without its PDFs (a .zip brings them along)
    if (!ev.files || !Object.keys(ev.files).length) { try { offerPdfs(missingPdfs(JSON.parse(ev.json))); } catch (e) { /* no PDFs to offer */ } }
  }

  function init(b) {
    bridge = b;
    WEB = !!(b && b.web);
    if (WEB) doc.documentElement.classList.add('is-web');
    // PDFs live inside the app; after reinstalling, a restored library points at files that are gone
    try {
      var listed = JSON.parse(bridge.listFiles());
      var lost = listed && Array.isArray(listed.files) ? S.forgetMissingPdfs(listed.files) : 0;
      if (lost) root.setTimeout(function () { D.toast((lost === 1 ? '1 PDF was' : lost + ' PDFs were') + ' not on this phone, so those papers show Find PDF again.'); }, 1200);
    } catch (e) { /* keep the links */ }
    // a preprint and its journal version kept as two papers (from before they were joined on arrival): joined now
    try {
      var joinedN = S.joinVersionPairs ? S.joinVersionPairs() : 0;
      if (joinedN) root.setTimeout(function () { D.toast(joinedN === 1 ? 'A preprint joined its journal version' : joinedN + ' preprints joined their journal versions'); }, 1600);
    } catch (e) { /* the library as it is */ }
    roots.library = buildLibrary();
    roots.folders = buildFolders();
    roots.feed = buildFeed();
    if (TESS.people) {
      var built = TESS.people.build({
        openMenu: openMainMenu, push: push, pop: pop, frame: frame, guard: guard, keepBeforeSignOut: keepBeforeSignOut, helpButton: helpButton, tourItem: tourItem, afterTour: afterTour, top: top, syncTabs: syncTabs, openPickList: openPickList, openPerson: openPerson,
        readSheet: readSheet, openDetail: openDetail, paperBox: paperBox, noteSheet: noteSheet, labelColour: labelColour, refreshLibrary: refreshLibrary, chooseOnline: chooseOnline, sourceNode: sourceNode,
        depth: function () { return stack.length; }, rootName: function () { return rootName; }, bridge: function () { return bridge; },
        displayName: displayName, readButton: readButton, openTagSetup: openTagSetup, manageFollow: function (f) { roots.feed.manageFollow(f); }, followJournal: function () { roots.feed.followJournal(); }, journalList: function () { roots.feed.journalList(); }, followSource: function (j) { roots.feed.followSource(j); }, shortJournal: shortJournal, feedChanged: function () { if (roots.feed && roots.feed.render) roots.feed.render(); }, feedNow: feedNow, askNotify: askNotifyNow, editJournalGroups: editJournalGroups, editAuthorGroups: editAuthorGroups, groupNode: groupNode, groupsLine: groupsLine, conceptTag: conceptTag, journalFollowing: function (j) { return S.follows().some(function (f) { return f.oa === O.journalFollow(j, []).oa; }); }
      });
      roots.network = built;
    }
    buildTabbar();
    push(roots.folders);
    rootName = 'folders';
    refreshLibrary(true);
    applyTheme();
    syncTabs();
    if (S.follows().length) { scheduleFeed(true); checkFeed(false); }
    // keep the library: a few seconds after each change, and at once when the app or the page is put away
    root.setInterval(guard(function () { keepNow(false); }), 2000);
    // a backup reads and writes the whole library (most of a second on a phone with thousands of papers): it waits
    // until the screen has not been touched for a few seconds (see userBusy)
    ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (ev) {
      doc.addEventListener(ev, function () { lastInput = Date.now(); }, { capture: true, passive: true });
    });
    root.addEventListener('pagehide', guard(function () { keepNow(false, true); }));
    root.setTimeout(guard(function () { if (accountReady()) { keysOnStart(); } keepNow(true); }), 8000);   // a first copy, then on changes
    var hiddenAt = 0;
    doc.addEventListener('visibilitychange', guard(function () {
      if (doc.hidden) keepNow(false, true);
      // opened again after a while away: the Personal library first (not where it was left, unless something is open over it)
      if (doc.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 5 * 60000 && stack.length === 1 && !D.overlayCount() && !tourOn && rootName !== 'folders') showRoot('folders');
      // side by side the Public library is never left, so its new papers count as seen when the page is put away
      if (wide && roots.feed) { if (doc.hidden) { if (roots.feed.onHide) roots.feed.onHide(); } else if (roots.feed.onShow) roots.feed.onShow(); }
    }));
    syncWide();
    if (root.matchMedia) root.addEventListener('resize', guard(syncWide));
    if (WEB) initWeb();
    root.setTimeout(guard(askDataFolder), 2500);
    paintTourDone();
    root.setTimeout(guard(offerTour), 4500);
    root.setTimeout(guard(function () {
      N.sweep(function (id) {
        refreshLibrary(false);
        var cur = top();
        if (cur && cur.refId === id && cur.onShow) cur.onShow();
      });
    }), 4000);
  }

  // =====================================================================
  // Keeping the library: a file in Download/Tesseract (with the PDFs in pdf/) and a copy on your account
  // =====================================================================

  var keep = { local: 0, server: 0, serverTry: 0, busy: false, fails: 0, localDirty: 0, serverDirty: 0, keysAt: 0, localSum: null, serverSum: null };
  var QUIET = 5000;          // a change is kept once 5 seconds pass without another one
  var LONGEST = 60000;       // and, while changes keep coming, at least every minute
  var SERVER_MIN = 6000;     // the server takes one copy every 5 seconds at most
  var BACKOFF = [5000, 30000, 120000, 600000];   // after a failed upload: wait longer each time, then try again

  /** Whether the copy `which` (local or server) has changes to write now; flush: the app is being put away. */
  var SERVER_QUIET = 120000, SERVER_LONGEST = 600000;
  function ready(which, changed, now, flush) {
    var dirty = which + 'Dirty';
    if (!changed || changed <= keep[which]) { keep[dirty] = 0; return false; }
    if (!keep[dirty]) keep[dirty] = now;
    // the copy in your folder: a few seconds after a change; the copy on your account (the whole library over the
    // network): after two quiet minutes, at least every ten, and at once when the app is put away
    // (the first copy to an account goes as soon as the folder's, so a new account is never long without one)
    var slow = which === 'server' && keep.server > 0;
    var quiet = slow ? SERVER_QUIET : QUIET, longest = slow ? SERVER_LONGEST : LONGEST;
    return !!flush || now - changed >= quiet || now - keep[dirty] >= longest;
  }
  /**
   * Before this device sends its first copy, what the copy on the account holds and this device lacks is brought in
   * (papers and what you read are added, nothing is removed), so a new or emptied phone or browser never replaces a
   * fuller copy. Skipped when the account copy is the one this device saved last; tried again later when offline.
   */
  var pull = { done: false, busy: false, tried: 0 };
  function pullFirst() {
    if (pull.done || pull.busy || !accountReady() || Date.now() - pull.tried < 30000) return;
    pull.busy = true;
    pull.tried = Date.now();
    TESS.cloud.rpc('backup_info', {}, guard(function (err, info) {
      if (err) { pull.busy = false; return; }
      var at = info && info.at ? String(info.at) : '';
      if (!at || at === S.getMeta('account_backup_server_at', '')) { pull.busy = false; pull.done = true; return; }
      TESS.cloud.rpc('my_backup', {}, guard(function (e2, b) {
        if (e2) { pull.busy = false; return; }
        if (!b || !b.data) { pull.busy = false; pull.done = true; return; }
        unpack(b, guard(function (json) {
          pull.busy = false;
          if (!json) return;   // unreadable here: nothing is sent over it
          pull.done = true;
          S.setMeta('account_backup_server_at', at);
          bringBack(json, [], 'your Tesseract account', true);
        }));
      }));
    }));
  }
  // ---- one library per account: the account this device's library belongs to (meta library_owner). Another account
  // signed in: the library becomes that account's copy (or empty); the one before stays on its own account (saved
  // before signing out) and comes back when it signs in again.
  function accountUser() { var st = TESS.cloud && TESS.cloud.state ? TESS.cloud.state() : null; return st && st.signedIn && st.user ? String(st.user) : ''; }
  var switching = false;
  /** Whether this library is the signed-in account's (true: go on keeping it); false while it is being switched. */
  function ownerOk() {
    var me = accountUser();
    if (!me) return true;
    var owner = S.getMeta('library_owner', '');
    if (!owner) { S.setMeta('library_owner', me); return true; }   // the first account here: this library is its own
    if (owner === me) return true;
    if (!switching) switchLibrary(me);
    return false;
  }
  function switchLibrary(me) {
    switching = true;
    TESS.cloud.rpc('my_backup', {}, guard(function (err, b) {
      // no connection, or the session ended: tried again later (nothing is sent meanwhile)
      if (err && (err.kind === 'network' || err.kind === 'signin' || err.kind === 'limit')) { root.setTimeout(function () { switching = false; }, 30000); return; }
      function done(json) {
        S.wipeLibrary();
        S.setMeta('library_owner', me);
        keep.local = 0; keep.server = 0; keep.localSum = null; keep.serverSum = null; keep.localDirty = 0; keep.serverDirty = 0; keep.fails = 0;
        pull.done = false; pull.tried = 0;
        doomed = {};
        switching = false;
        if (json) bringBack(json, [], 'your Tesseract account', true);
        else { refreshLibrary(true); if (roots.feed && roots.feed.render) roots.feed.render(); if (roots.folders && roots.folders.render) roots.folders.render(); }
        D.toast(json ? 'This account\u2019s library' : 'This account has no library yet');
      }
      if (err || !b || !b.data) { done(null); return; }
      unpack(b, guard(function (json) { if (json) done(json); else root.setTimeout(function () { switching = false; }, 30000); }));
    }));
  }
  /**
   * Before signing out: the library saved to the account first (so another account signed in here can take its
   * place). Unsaved after a few seconds (no connection): asked whether to sign out anyway. cb() signs out.
   */
  function keepBeforeSignOut(cb) {
    if (!accountReady() || S.getMeta('library_owner', '') !== accountUser() || (S.lastChange() <= keep.server && !keep.busy)) { cb(); return; }
    var fails0 = keep.fails, started = Date.now();
    keepNow(true, true);
    (function wait() {
      if (S.lastChange() <= keep.server && !keep.busy) { cb(); return; }
      if (keep.fails > fails0 || Date.now() - started > 10000) {
        D.dialog({ title: 'Sign out anyway?', danger: true, confirm: 'Sign out', cancel: 'Stay signed in',
          body: 'Your latest changes are not on your account yet (no connection?). If another account signs in here, this phone shows that account\u2019s library, and these changes stay only in the library file on this phone.',
          onConfirm: guard(cb) });
        return;
      }
      root.setTimeout(wait, 400);
    })();
  }
  function serverWait(force) { return keep.fails ? BACKOFF[Math.min(keep.fails, BACKOFF.length) - 1] : (force ? 60000 : SERVER_MIN); }

  function hasDataFolder() { return !!(bridge && bridge.saveData); }
  function dataFolder() { try { return JSON.parse(bridge.dataFolderInfo()); } catch (e) { return {}; } }
  /** The folder the library is kept in, as the phone names it: Download/Tesseract, or a folder from before the rename. */
  function folderName() { return dataFolder().label || 'Download/Tesseract'; }
  function accountReady() { return !!(TESS.people && TESS.people.canShare && TESS.people.canShare()); }

  /** The PDFs to keep in pdf/: each paper's PDF under its readable name. */
  function keptPdfs() {
    return S.withPdfs().map(function (r) { return { file: r.pdf, name: M.pdfDisplayName(r) }; });
  }

  /** gzip and base64 where the phone can (CompressionStream), else the JSON as it is. cb({ data, encoding }) */
  function pack(json, cb) {
    if (!root.CompressionStream || !root.Blob || !root.Response) { cb({ data: json, encoding: 'json' }); return; }
    try {
      var stream = new root.Blob([json]).stream().pipeThrough(new root.CompressionStream('gzip'));
      new root.Response(stream).arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf), bin = '';
        for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        cb({ data: root.btoa(bin), encoding: 'gzip+base64' });
      }, function () { cb({ data: json, encoding: 'json' }); });
    } catch (e) { cb({ data: json, encoding: 'json' }); }
  }
  function unpack(b, cb) {
    if (b.encoding !== 'gzip+base64') { cb(b.data); return; }
    try {
      var bin = root.atob(b.data), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var stream = new root.Blob([bytes]).stream().pipeThrough(new root.DecompressionStream('gzip'));
      new root.Response(stream).text().then(cb, function () { cb(null); });
    } catch (e) { cb(null); }
  }

  /** Writes what changed, to the file in Download/Tesseract and to the copy on your account: a few seconds after a
   *  change (QUIET, or LONGEST while changes keep coming), at once with flush (the app is put away), and with force
   *  even when nothing changed. A change made while an upload is on its way is sent with the next one. */
  var lastInput = 0, busySince = 0, IDLE = 3000, BUSY_LONGEST = 300000;
  /** In use: touched in the last 3 seconds (for at most 5 minutes in a row: then a backup is made anyway). */
  function userBusy(now) {
    if (now - lastInput >= IDLE) { busySince = 0; return false; }
    if (!busySince) busySince = now;
    if (now - busySince >= BUSY_LONGEST) { busySince = now; return false; }
    return true;
  }
  function keepNow(force, flush) {
    if (visit || demo) { if (force) keep.wantForce = true; return; }   // S is the other library (or the tour's examples): your own is kept once you are back
    // asked for while the screen is in use: kept for the next quiet moment (the 2-second tick tries again), never lost;
    // the app being put away (flush) does not wait
    if (force) keep.wantForce = true;
    if (!flush && userBusy(Date.now())) return;
    if (!ownerOk()) return;   // another account's library is coming in its place: nothing is kept or sent meanwhile
    force = force || !!keep.wantForce;
    keep.wantForce = false;
    var changed = S.lastChange(), now = Date.now(), some = null, text = null, sum = null;
    function hasSome() { if (some === null) some = S.stats().count + S.follows().length > 0; return some; }
    // the whole library as text: made once per call, however many copies are written
    function full() { if (text === null) { text = S.fullBackup(); sum = hashOf(text.replace(/"exported":\d+,/, '')); } return text; }
    if (!changed && !force) return;
    if (hasDataFolder() && (force || ready('local', changed, now, flush)) && hasSome()) {
      keep.local = Math.max(changed, 1);
      keep.localDirty = 0;
      full();
      // nothing actually changed (a setting written again): the file is not written again
      if (force || sum !== keep.localSum) { keep.localSum = sum; bridge.saveData(text, JSON.stringify(keptPdfs())); }
    }
    if (accountReady() && !pull.done) pullFirst();
    if (accountReady() && pull.done && !keep.busy && (force || ready('server', changed, now, flush)) && now - keep.serverTry >= serverWait(force) && hasSome()) {
      var upTo = Math.max(changed, 1);
      full();
      if (!force && sum === keep.serverSum) { keep.server = Math.max(keep.server, upTo); keep.serverDirty = 0; }
      else sendCopy(upTo, now);
    }
    if (accountReady() && (force || now - keep.keysAt >= 30000)) { keep.keysAt = now; keysOnStart(); keepKeys(); }

    function sendCopy(upTo, now) {
      var sending = sum;
      keep.busy = true;
      keep.serverTry = now;
      pack(text, guard(function (b) {
        var args = { data: b.data, encoding: b.encoding, papers: S.stats().count };
        if (!keep.noBase) args.base = S.getMeta('account_backup_server_at', '') || null;
        TESS.cloud.rpc('save_backup', args, guard(function (err, saved) {
          keep.busy = false;
          // a server not yet updated does not know base: send without it from now on
          if (err && !keep.noBase && (err.kind === 'PGRST202' || /could not find the function/i.test(err.message || ''))) { keep.noBase = true; keep.serverTry = 0; return; }
          if (err && /conflict/i.test(err.message || '')) {
            // another device saved meanwhile: its copy comes in first (nothing is removed), then this one is sent
            pull.done = false; pull.tried = 0;
            return;
          }
          if (err) { keep.fails++; return; }
          keep.serverSum = sending;
          if (saved && saved.at) S.setMeta('account_backup_server_at', String(saved.at));
          keep.fails = 0;
          keep.server = Math.max(keep.server, upTo);
          if (S.lastChange() <= keep.server) keep.serverDirty = 0;
          S.setMeta('account_backup_at', String(Date.now()));
        }));
      }));
    }
  }

  // ---- the API keys, kept on your account encrypted (the server encrypts them; only you get them back)
  function keyNames() {
    return ['gemini_key'].concat(T.PROVIDERS.filter(function (p) { return p.id !== 'gemini'; }).map(function (p) { return 'ai_key_' + p.id; }), ['hf_token']);
  }
  function collectKeys() {
    var out = {};
    keyNames().forEach(function (n) {
      var v = '';
      try { v = JSON.parse(bridge.secretGet(n)).value || ''; } catch (e) { v = ''; }
      if (v) out[n] = v;
    });
    var oa = S.getMeta('openalex_key', '');
    if (oa) out.openalex_key = oa;
    return out;
  }
  function hashOf(text) { var h = 5381; for (var i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0; return String(h); }
  /** Whether the AI keys are kept on the account: chosen in Library tools; on for those who kept them before. */
  function keysKeptOn() {
    var v = S.getMeta('keep_keys', '');
    return v ? v === '1' : !!S.getMeta('keys_kept', '');
  }
  function setKeysKept(on) {
    S.setMeta('keep_keys', on ? '1' : '0');
    if (on) { S.setMeta('keys_kept', ''); if (accountReady()) keepKeys(); else D.toast('Sign in to the Tesseract network (My network) and your keys are kept there.'); return; }
    S.setMeta('keys_kept', '');
    // the stored copy is replaced by an empty one
    if (accountReady()) TESS.cloud.fn('save_keys', { keys: {} }, guard(function (err) { D.toast(err ? 'The keys on your account could not be removed now; try again later.' : 'Your keys are no longer kept on your account'); }));
  }
  function keepKeys() {
    if (!keysKeptOn()) return;
    var keys = collectKeys(), text = JSON.stringify(keys), hsh = hashOf(text);
    if (!Object.keys(keys).length || S.getMeta('keys_kept', '') === hsh) return;
    TESS.cloud.fn('save_keys', { keys: keys }, guard(function (err) { if (!err) S.setMeta('keys_kept', hsh); }));
  }
  /** Puts back the keys kept on your account, where this phone has none. */
  function takeKeys(quiet) {
    TESS.cloud.fn('get_keys', null, guard(function (err, r) {
      if (err || !r || !r.keys) return;
      var n = 0;
      Object.keys(r.keys).forEach(function (k) {
        var v = String(r.keys[k] || '');
        if (!v) return;
        if (k === 'openalex_key') { if (!S.getMeta('openalex_key', '')) { S.setMeta('openalex_key', v); n++; } return; }
        if (keyNames().indexOf(k) < 0) return;
        var cur = '';
        try { cur = JSON.parse(bridge.secretGet(k)).value || ''; } catch (e) { cur = ''; }
        if (!cur) { bridge.secretSet(k, v); n++; }
      });
      if (n && !quiet) D.toast(plural(n, 'key') + ' brought back from your account');
      if (n && quiet) D.toast('Your keys are back from your Tesseract account');
    }));
  }
  var keysAsked = false;
  function keysOnStart() {
    if (keysAsked || !accountReady()) return;
    keysAsked = true;
    if (!Object.keys(collectKeys()).length) takeKeys(true);
  }

  /** Brings a full backup in, then the PDFs kept in pdf/ for its papers. */
  function bringBack(json, pdfNames, from, quiet) {
    var data;
    try { data = JSON.parse(json); } catch (e) { D.toast('That backup could not be read.'); return []; }
    var present = [];
    try { present = (JSON.parse(bridge.listFiles()).files || []).map(function (f) { return f.name; }); } catch (e) { present = []; }
    var res;
    try { res = S.restoreFull(json, present); } catch (e) { D.toast('That backup could not be read.'); return []; }
    // PDFs: for papers without one here, the file of the same name in pdf/
    var have = {};
    (pdfNames || []).forEach(function (n) { have[n] = true; });
    var want = [];
    (data.refs || []).forEach(function (raw) {
      if (!raw.pdf) return;
      var ref = M.normalizeRef(raw), name = M.pdfDisplayName(ref);
      if (!have[name]) return;
      var id = S.checkDuplicates([ref])[0];
      var cur = id === null ? null : S.get(id);
      if (cur && !cur.pdf) want.push({ id: id, name: name });
    });
    if (want.length && bridge.takePdfs) bridge.takePdfs(JSON.stringify(want));
    refreshLibrary(true);
    if (roots.feed && roots.feed.render) roots.feed.render();
    if (S.follows().length) { scheduleFeed(true); checkFeed(true); }
    var parts = [];
    if (res.added.length) parts.push(plural(res.added.length, 'paper'));
    if (res.follows) parts.push(plural(res.follows, 'author or journal', 'authors and journals') + ' you read');
    if (parts.length || !quiet) D.toast(parts.length ? 'Brought back from ' + from + ': ' + parts.join(', ') + (want.length ? '; PDFs follow' : '') : 'Everything in the ' + from + ' copy was already here');
    keep.local = 0; keepNow(true);
    return missingPdfs(data);
  }

  function pdfsBack(ev) {
    var n = 0;
    (ev.items || []).forEach(function (it) { if (S.get(it.id)) { S.setPdf(it.id, it.file, it.name, it.size); n++; } });
    if (n) { refreshLibrary(false); keep.local = 0; keepNow(true); }
    // from a folder the person chose: say what came of it, also when nothing matched
    if (ev.folder) D.toast(n ? plural(n, 'PDF') + ' imported from ' + ev.folder : 'No PDF in ' + ev.folder + ' matched a paper without one' + (ev.looked ? ' (' + plural(ev.looked, 'PDF') + ' looked at)' : ''));
    else if (n) D.toast(plural(n, 'PDF') + ' brought back');
  }

  /** Papers here without a PDF, as [{ id, name }] under the name Tesseract gives their PDF; with a library file's data,
   *  only those it had a PDF for. */
  function missingPdfs(data) {
    if (!data) return S.all({}).filter(function (r) { return !r.pdf; }).map(function (r) { return { id: r.id, name: M.pdfDisplayName(r) }; });
    var out = [], seen = {};
    (data.refs || []).forEach(function (raw) {
      if (!raw || !raw.pdf) return;
      var ref = M.normalizeRef(raw), id = S.checkDuplicates([ref])[0];
      var cur = id === null ? null : S.get(id);
      if (cur && !cur.pdf && !seen[id]) { seen[id] = 1; out.push({ id: id, name: M.pdfDisplayName(ref) }); }
    });
    return out;
  }
  /** The folder picker for PDFs: any folder, opening at the pdf folder next to the last imported library file. */
  function pickPdfsBack(items) {
    if (!bridge.pickPdfsBack) return;
    if (!items.length) { D.toast('Every paper here has its PDF already.'); return; }
    bridge.pickPdfsBack(JSON.stringify(items));
  }
  /** After importing a library .json: its papers had PDFs that are not here; offer to take them from a folder. */
  function offerPdfs(items) {
    if (!items || !items.length || !bridge.pickPdfsBack) return;
    D.dialog({ title: 'Import the PDFs too?', body: plural(items.length, 'paper') + ' in that file had a PDF. Choose the folder holding them: it opens at the pdf folder next to the file, and you can pick any other.',
      cancel: 'Not now', confirm: 'Choose the PDF folder', onConfirm: guard(function () { pickPdfsBack(items); }) });
  }

  /** Where the library file and its PDFs are saved: any folder; the picker opens at Download/Tesseract. */
  function chooseSaveFolder() {
    var df = dataFolder();
    D.dialog({ title: df.granted ? 'Save somewhere else?' : 'Choose where Tesseract saves',
      body: (df.granted ? 'Now saved in ' + folderName() + '. ' : '') + 'The folder picker opens at Download/Tesseract; pick it or any other folder, tap \u201cUse this folder\u201d, then Allow. Tesseract writes tesseract-library.json and a pdf folder there. If the folder holds a library file already, what it has is brought in first.',
      cancel: 'Cancel', confirm: 'Choose a folder', onConfirm: guard(function () { bridge.pickDataFolder(); }) });
  }

  /** From Download/Tesseract (or a folder from before): allowing the folder once (the picker opens there), then the file is read. */
  var wantLoad = false;
  function restoreFromFolder() {
    if (!hasDataFolder()) return;
    if (dataFolder().granted) { bridge.loadData(); return; }
    wantLoad = true;
    D.dialog({ title: 'Allow ' + folderName(), body: 'Android asks once: the folder picker opens at Download/Tesseract; for a copy kept from before, choose the folder it is in (Download/Eagle or Download/Nightowl). Tap \u201cUse this folder\u201d, then Allow.',
      confirm: 'Continue', onConfirm: guard(function () { bridge.pickDataFolder(); }) });
  }
  function dataFolderAnswer(ev) {
    var load = wantLoad;
    wantLoad = false;
    if (!ev.granted) return;
    // a folder holding a library file: what it has comes in first (bringBack then saves the whole library there)
    if (ev.found) { bridge.loadData(); return; }
    keep.local = 0; keepNow(true);
    if (load) noLibraryFile();
  }
  /** The allowed folder holds no library file: choose the file itself, from any folder. */
  function noLibraryFile() {
    D.dialog({ title: 'No library file there', body: 'There is no library file (tesseract-library.json) in ' + folderName() + '. Choose the file yourself: any library .json or backup .zip, from any folder.',
      confirm: 'Choose a file', onConfirm: guard(function () { bridge.pickRestore(); }) });
  }
  function dataLoaded(ev) {
    if (!ev.ok && /There is no/.test(ev.message || '')) { noLibraryFile(); return; }
    if (!ev.ok) { D.toast(ev.message || 'The library file could not be read.'); return; }
    bringBack(ev.json, ev.pdfs || [], folderName());
  }

  function restoreFromAccount() {
    if (!accountReady()) { D.toast('Sign in to the Tesseract network (My network) to use the copy on your account.'); return; }
    takeKeys(false);
    TESS.cloud.rpc('my_backup', {}, guard(function (err, b) {
      if (err) { D.toast(err.message || 'The copy on your account could not be fetched.'); return; }
      if (!b || !b.data) { D.toast('There is no copy on your account yet.'); return; }
      unpack(b, guard(function (json) {
        if (!json) { D.toast('The copy on your account could not be read.'); return; }
        bringBack(json, [], 'your account');
      }));
    }));
  }

  /** Once, with something in the library: keep it in Download/Tesseract, where it outlives the app. */
  function askDataFolder() {
    if (!hasDataFolder() || WEB || dataFolder().granted || S.getMeta('datafolder_asked', '')) return;
    if (!S.stats().count && !S.follows().length) return;
    S.setMeta('datafolder_asked', '1');
    D.dialog({ title: 'Keep your library safe?', body: 'Tesseract can keep your papers, keywords, notes, what you read and its PDFs in Download/Tesseract, where they stay if the app is deleted or reinstalled. Android asks once: tap \u201cUse this folder\u201d, then Allow.',
      cancel: 'Not now', confirm: 'Choose Download/Tesseract', onConfirm: guard(function () { bridge.pickDataFolder(); }) });
  }

  // =====================================================================
  // In a browser: Back and Forward, links to a tab, keyboard, dropped and pasted citations
  // =====================================================================

  // Each open screen and sheet is one step in the browser's history, so Back (the button, a swipe, Alt+Left) closes
  // the top one instead of leaving Tesseract. Closing one inside the page takes its step back out of the history.
  var hist = { on: false, skip: 0, owed: 0, timer: null, popping: false };
  var TAB_HASH = { folders: 'private', feed: 'public', library: 'search', network: 'network' };
  function historyStep() {
    if (!hist.on || hist.popping) return;
    try { root.history.pushState({ tesseract: stack.length + D.overlayCount() }, ''); } catch (e) { /* not allowed */ }
  }
  function historyOwe() {
    if (!hist.on || hist.popping) return;
    hist.owed++;
    if (hist.timer) return;
    hist.timer = root.setTimeout(function () {
      var n = hist.owed;
      hist.owed = 0; hist.timer = null;
      if (n > 0) { hist.skip++; root.history.go(-n); }
    }, 0);
  }
  function historyTab(name) {
    if (!hist.on || !TAB_HASH[name]) return;
    try { root.history.replaceState(root.history.state, '', '#' + TAB_HASH[name]); } catch (e) { /* not allowed */ }
  }
  function initWeb() {
    if (!root.history || !root.history.pushState) return;
    hist.on = true;
    D.hooks.opened = function () { historyStep(); };
    D.hooks.closed = function (entry, fromHistory) { if (!fromHistory) historyOwe(); };
    try { root.history.replaceState({ tesseract: 0 }, ''); } catch (e) { /* not allowed */ }
    root.addEventListener('popstate', guard(function (e) {
      if (hist.skip) { hist.skip--; return; }
      var before = stack.length + D.overlayCount();
      // Forward (or a step whose screen is gone): nothing to close
      var depth = e.state && typeof e.state.tesseract === 'number' ? e.state.tesseract : 0;
      if (depth >= before) return;
      hist.popping = true;
      var handled = false;
      try {
        if (D.closeTopOverlay(true)) handled = true;
        else handled = back();
      } finally { hist.popping = false; }
      // handled without closing anything (choosing ended, or back to the Personal library): keep a step to come back to
      if (handled && stack.length + D.overlayCount() === before) historyStep();
    }));
    // the app opens on the Personal library (the #tab the address keeps is not followed at start), unless the link asks
    // for a tab with ?open= (private, public, search, network), as a tap on a new-papers notification does
    var want = /[?&]open=(private|public|search|network)\b/.exec(root.location.search || '');
    if (want) {
      var tabOf = { private: 'folders', public: 'feed', search: 'library', network: 'network' }[want[1]];
      try { root.history.replaceState(root.history.state, '', root.location.pathname + (root.location.hash || '')); } catch (e) { /* not allowed */ }
      if (roots[tabOf]) root.setTimeout(guard(function () { if (!tourOn) showRoot(tabOf); }), 0);
    }

    // keys: / searches, 1 to 4 switch tabs, n adds a paper, Esc goes back (sheets close themselves on Esc)
    doc.addEventListener('keydown', guard(function (e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === 'Escape') {
        if (D.hasOverlay()) return;
        if (typing) { t.blur(); return; }
        if (pick || stack.length > 1) { e.preventDefault(); back(); }
        return;
      }
      if (typing || D.hasOverlay()) return;
      if (e.key === '/') {
        var cur = top(), box = cur && cur.el.querySelector('input[type=search]');
        if (box) { e.preventDefault(); box.focus(); box.select(); }
      } else if (/^[1-4]$/.test(e.key) && stack.length === 1) {
        var names = ['folders', 'feed', 'library', 'network'];
        if (roots[names[Number(e.key) - 1]]) { e.preventDefault(); showRoot(names[Number(e.key) - 1]); }
      } else if (e.key === 'n') {
        e.preventDefault(); openAddSheet();
      }
    }));

    // a citation file dropped on the page, or citation text pasted outside a text field, is imported as if shared
    function readFiles(list) {
      var files = Array.prototype.slice.call(list || []);
      var pdfs = files.filter(function (f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; });
      var texts = files.filter(function (f) { return pdfs.indexOf(f) < 0 && f.size < 20 * 1048576; });
      if (pdfs.length && !texts.length) { D.toast('PDFs are not kept in the web version. Drop a citation file (.bib, .ris, .nbib, .enw) instead.'); return; }
      var got = [], left = texts.length;
      texts.forEach(function (f) {
        f.text().then(function (text) { got.push({ name: f.name, text: text, subject: '' }); }, function () { /* unreadable */ })
          .then(function () { if (--left === 0 && got.length) guard(receiveText)(got); });
      });
    }
    doc.addEventListener('dragover', function (e) {
      if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); doc.body.classList.add('is-drop'); }
    });
    doc.addEventListener('dragleave', function (e) { if (!e.relatedTarget) doc.body.classList.remove('is-drop'); });
    doc.addEventListener('drop', function (e) {
      doc.body.classList.remove('is-drop');
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      readFiles(e.dataTransfer.files);
    });
    doc.addEventListener('paste', function (e) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) || D.hasOverlay()) return;
      var cd = e.clipboardData;
      if (!cd) return;
      if (cd.files && cd.files.length) { e.preventDefault(); readFiles(cd.files); return; }
      var text = cd.getData('text/plain');
      if (!text || !text.trim()) return;
      e.preventDefault();
      guard(receiveText)([{ name: '', text: text, subject: '' }]);
    });
  }

  root.__openDetailForTest = function (id) { openDetail(id); };
  TESS.views = { init: init, back: back, handleEvents: handleEvents, applyTheme: applyTheme, reportError: reportError, keepNow: function (f, flush) { keepNow(!!f, !!flush); }, editJournalGroups: editJournalGroups };
})(window);

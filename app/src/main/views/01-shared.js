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

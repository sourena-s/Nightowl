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


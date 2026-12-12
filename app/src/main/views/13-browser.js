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

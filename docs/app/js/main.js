/* Tesseract - start-up and the event loop that receives shared files, picked PDFs and lookup results from the native side. */
(function (root) {
  'use strict';
  var TESS = root.TESS;
  var doc = root.document;

  function fatal(e) {
    var host = doc.getElementById('views');
    if (!host) return;
    while (host.firstChild) host.removeChild(host.firstChild);
    var box = doc.createElement('div');
    box.className = 'fatal';
    var b = doc.createElement('b');
    b.textContent = 'Tesseract could not start';
    box.appendChild(b);
    box.appendChild(doc.createTextNode((e && e.message) ? e.message : String(e)));
    host.appendChild(box);
  }

  function boot() {
    var bridge = root.Android;
    TESS.store.init(bridge);
    TESS.lookup.init(bridge);
    TESS.tagger.init(bridge);
    TESS.cloud.init(bridge);
    TESS.views.init(bridge);

    function poll() {
      var raw, events;
      try { raw = bridge.takeEvents(); } catch (e) { return; }
      if (!raw || raw === '[]') return;
      try { events = JSON.parse(raw); } catch (e) { return; }
      if (events && events.length) TESS.views.handleEvents(events);
    }

    // The native side calls these two.
    root.__tessPoke = poll;
    root.__tessBack = function () {
      try { return !!TESS.views.back(); } catch (e) { return false; }
    };

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) return;
      try { TESS.views.applyTheme(); } catch (e) { /* keep running */ }
      poll();
    });
    root.setInterval(poll, 1500);   // safety net in case a poke is missed
    poll();
  }

  function start() {
    try {
      if (root.Android) boot();
      else if (root.__tessBridgePromise) root.__tessBridgePromise.then(function () { try { boot(); } catch (e) { fatal(e); } }, fatal);
      else fatal(new Error('This page only works inside the Tesseract app.'));
    } catch (e) {
      fatal(e);
    }
  }

  root.addEventListener('error', function (ev) {
    try { TESS.views.reportError(ev.error || ev.message); } catch (e) { /* nothing more to do */ }
  });

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();
})(window);

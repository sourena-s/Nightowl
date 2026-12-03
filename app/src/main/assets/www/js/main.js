/* Nightowl - start-up and the event loop that receives shared files, picked PDFs and lookup results from the native side. */
(function (root) {
  'use strict';
  var OWL = root.OWL;
  var doc = root.document;

  function fatal(e) {
    var host = doc.getElementById('views');
    if (!host) return;
    while (host.firstChild) host.removeChild(host.firstChild);
    var box = doc.createElement('div');
    box.className = 'fatal';
    var b = doc.createElement('b');
    b.textContent = 'Nightowl could not start';
    box.appendChild(b);
    box.appendChild(doc.createTextNode((e && e.message) ? e.message : String(e)));
    host.appendChild(box);
  }

  function boot() {
    var bridge = root.Android;
    OWL.store.init(bridge);
    OWL.lookup.init(bridge);
    OWL.tagger.init(bridge);
    OWL.cloud.init(bridge);
    OWL.views.init(bridge);

    function poll() {
      var raw, events;
      try { raw = bridge.takeEvents(); } catch (e) { return; }
      if (!raw || raw === '[]') return;
      try { events = JSON.parse(raw); } catch (e) { return; }
      if (events && events.length) OWL.views.handleEvents(events);
    }

    // The native side calls these two.
    root.__owlPoke = poll;
    root.__owlBack = function () {
      try { return !!OWL.views.back(); } catch (e) { return false; }
    };

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) return;
      try { OWL.views.applyTheme(); } catch (e) { /* keep running */ }
      poll();
    });
    root.setInterval(poll, 1500);   // safety net in case a poke is missed
    poll();
  }

  function start() {
    try {
      if (root.Android) boot();
      else if (root.__owlBridgePromise) root.__owlBridgePromise.then(function () { try { boot(); } catch (e) { fatal(e); } }, fatal);
      else fatal(new Error('This page only works inside the Nightowl app.'));
    } catch (e) {
      fatal(e);
    }
  }

  root.addEventListener('error', function (ev) {
    try { OWL.views.reportError(ev.error || ev.message); } catch (e) { /* nothing more to do */ }
  });

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();
})(window);

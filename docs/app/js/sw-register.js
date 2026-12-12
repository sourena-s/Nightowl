/* Keeps Tesseract's pages on the phone, so it opens without a connection, and says when a new version is ready. */
(function (root) {
  'use strict';
  var sw = root.navigator.serviceWorker;
  if (!sw || root.location.protocol !== 'https:') return;
  var hadController = !!sw.controller;
  // a tap on a new-papers notification while Tesseract is open: the Public library
  sw.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.tesseract === 'open' && root.TESS && root.TESS.views) { try { root.TESS.views.handleEvents([{ type: 'open', what: d.what }]); } catch (x) { /* not ready */ } }
  });
  root.addEventListener('load', function () {
    sw.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      // look for a new version when the page comes back into view, not only when it is opened
      root.document.addEventListener('visibilitychange', function () { if (!root.document.hidden) reg.update().catch(function () { /* offline */ }); });
    }).catch(function () { /* works without it, online */ });
  });
  // a new version took over: the page still runs the old one until it reloads, so offer that (after saving)
  sw.addEventListener('controllerchange', function () {
    if (!hadController) { hadController = true; return; }
    var old = root.document.getElementById('update-banner');
    if (old) return;
    // the Home Screen tip sits in the same place: this one matters more
    var tip = root.document.querySelector('#web-banner.is-tip');
    if (tip) tip.parentNode.removeChild(tip);
    var el = root.document.createElement('div');
    el.id = 'update-banner';
    el.className = 'web-banner is-update';
    el.setAttribute('role', 'status');
    var t = root.document.createElement('span');
    t.textContent = 'A new version of Tesseract is ready.';
    var b = root.document.createElement('button');
    b.type = 'button';
    b.textContent = 'Reload';
    b.addEventListener('click', function () {
      var save = root.Android && root.Android.__save ? root.Android.__save() : null;
      Promise.resolve(save).then(function () { root.location.reload(); }, function () { root.location.reload(); });
    });
    el.appendChild(t); el.appendChild(b);
    root.document.body.appendChild(el);
  });
})(window);

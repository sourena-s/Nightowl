/*
 * Tesseract's pages, kept for offline use. The list of files and the version are written by tools/build_web.py;
 * a new version replaces the old copies. Everything else (lookups, the network, AI services) goes to the internet.
 */
'use strict';
var VERSION = '__VERSION__';
var FILES = __FILES__;
var CACHE = 'tesseract-' + VERSION;

self.addEventListener('install', function (e) {
  // straight from the server (cache: 'reload'), never an older copy the browser kept: a new version is all new
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    // older copies, under this name and the app's earlier one
    return Promise.all(keys.filter(function (k) { return (k.indexOf('tesseract-') === 0 || k.indexOf('nightowl-') === 0) && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // the app's own files: the kept copy first; anything else on this site: the network, then the kept copy
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(e.request, { ignoreSearch: true }).then(function (hit) {
      return hit || fetch(e.request).then(function (r) { return r; }, function () { return c.match('./index.html'); });
    });
  }));
});

// a tap on a new-papers notification brings Tesseract forward (or opens it) on the Public library
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ('focus' in list[i]) { list[i].postMessage({ tesseract: 'open', what: 'feed' }); return list[i].focus(); }
    return self.clients.openWindow('./?open=public');
  }));
});

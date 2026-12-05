/*
 * Nightowl's pages, kept for offline use. The list of files and the version are written by tools/build_web.py;
 * a new version replaces the old copies. Everything else (lookups, the network, AI services) goes to the internet.
 */
'use strict';
var VERSION = '__VERSION__';
var FILES = __FILES__;
var CACHE = 'nightowl-' + VERSION;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('nightowl-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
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

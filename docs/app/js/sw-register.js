/* Keeps Nightowl's pages on the phone, so it opens without a connection. */
(function (root) {
  'use strict';
  if (!root.navigator.serviceWorker || root.location.protocol !== 'https:') return;
  root.addEventListener('load', function () {
    root.navigator.serviceWorker.register('sw.js').catch(function () { /* works without it, online */ });
  });
})(window);

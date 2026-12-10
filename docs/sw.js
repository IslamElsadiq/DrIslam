/* DrIslam offline engine.
   Caches on visit (the library is ~530 MB, so nothing is downloaded up front):
   pages, article JSON and photos are kept as they are read, and served back
   when the network is unavailable. */
'use strict';

var VERSION = 'dk1';
var SHELL = 'dk-shell-' + VERSION;
var PAGES = 'dk-pages-' + VERSION;
var FILES = 'dk-files-' + VERSION;
var SCOPE = self.registration.scope;
var OFFLINE = new URL('_dk/offline.html', SCOPE).href;

var PRECACHE = [
  '', '_dk/ov.css', '_dk/ov.js', '_dk/offline.html', '_dk/review.html', '_dk/review.js',
  '_dk/clean.css', '_dk/clean.js', '_dk/fonts.css',
  '_dk/fonts/inter-latin.woff2', '_dk/fonts/inter-latin-ext.woff2',
  '_dk/fonts/inter-tight-latin.woff2', '_dk/fonts/inter-tight-latin-ext.woff2',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  '_dk/data/meta.json', '_dk/data/topics.json'
].map(function (p) { return new URL(p, SCOPE).href; });

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL).then(function (c) {
      return Promise.all(PRECACHE.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (n) {
        if (n.indexOf('dk-') === 0 && n.indexOf(VERSION) < 0) return caches.delete(n);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function cacheable(res) {
  return res && res.status === 200 && (res.type === 'basic' || res.type === 'cors' || res.type === 'default');
}

function put(cacheName, req, res) {
  if (!cacheable(res)) return res;
  var copy = res.clone();
  caches.open(cacheName).then(function (c) { c.put(req, copy); }).catch(function () {});
  return res;
}

function bucketFor(url) {
  if (/\/_dk\/data\//.test(url.pathname)) return FILES;
  if (/\.(png|jpe?g|webp|svg|gif|ico|woff2?|ttf)$/i.test(url.pathname)) return FILES;
  if (/\.json$/i.test(url.pathname)) return FILES;
  return PAGES;
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) { return put(PAGES, req, res); })
        .catch(function () {
          return caches.match(req, { ignoreSearch: true }).then(function (hit) {
            return hit || caches.match(OFFLINE);
          });
        })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        return put(bucketFor(url), req, res);
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});

self.addEventListener('message', function (e) {
  var data = e.data || {};
  if (data.type === 'clear') {
    e.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(FILES)]).then(function () {
      if (e.source && e.source.postMessage) e.source.postMessage({ type: 'cleared' });
    }));
  }
  if (data.type === 'ping' && e.source && e.source.postMessage) {
    e.source.postMessage({ type: 'pong' });
  }
});

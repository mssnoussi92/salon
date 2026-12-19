/*
 * Salon G0a probe worker (GA-1, GA-9): JSON.parse of the synthetic 5,000-item list and an
 * IndexedDB round trip, both inside a dedicated worker. ES5, no imports, served from 'self'.
 */
(function () {
  'use strict';
  function now() { return self.performance && self.performance.now ? self.performance.now() : Date.now(); }
  function errName(e) { return e ? String(e.name || 'Error') + (e.message ? ': ' + e.message : '') : 'error'; }

  function idbRoundTrip(name, cb) {
    var idb = self.indexedDB, t0 = now(), done = false, req;
    function fin(r) { if (!done) { done = true; r.ms = Math.round(now() - t0); cb(r); } }
    if (!idb) return fin({ ok: false, error: 'no IndexedDB in the worker' });
    try { req = idb.open(name, 1); } catch (e) { return fin({ ok: false, error: errName(e) }); }
    req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
    req.onerror = function () { fin({ ok: false, error: errName(req.error) }); };
    req.onblocked = function () { fin({ ok: false, error: 'blocked' }); };
    req.onsuccess = function () {
      var db = req.result, mark = { t: Date.now() }, tx, g;
      try {
        tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(mark, 'worker-marker');
        tx.oncomplete = function () {
          var tx2 = db.transaction('kv', 'readonly');
          g = tx2.objectStore('kv').get('worker-marker');
          tx2.oncomplete = function () { db.close(); fin({ ok: !!(g.result && g.result.t === mark.t) }); };
          tx2.onerror = function () { db.close(); fin({ ok: false, error: errName(tx2.error) }); };
        };
        tx.onerror = tx.onabort = function () { db.close(); fin({ ok: false, error: errName(tx.error) }); };
      } catch (e) { fin({ ok: false, error: errName(e) }); }
    };
    setTimeout(function () { fin({ ok: false, error: 'timeout' }); }, 10000);
  }

  self.onmessage = function (e) {
    var msg = e.data || {}, out = {}, t, list;
    try {
      t = now(); list = JSON.parse(msg.json); out.parseMs = Math.round(now() - t); out.count = list.length; list = null;
    } catch (err) { out.parseError = errName(err); }
    idbRoundTrip(msg.db || 'salon-probe-worker', function (r) { out.idb = r; self.postMessage(out); });
  };
}());

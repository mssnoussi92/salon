/*
 * Salon G0a device probe (Step A, CTO M-1). Hand-written ES5: no build step, no modules, no eval.
 * It runs under the strict probe CSP (no inline script or style; hls.js without a worker).
 * Safety rules (README.md): the account lives only in the S object for this page session (never
 * stored, never reported, redacted from every text); one stream at a time with a 1.5 s gap; only
 * per-category provider lists; adult categories are skipped; storage keys all start "salon-probe".
 */
(function () {
  'use strict';

  var VERSION = '2026-12-07.1';
  var KEY = 'salon-probe:';               // prefix of every localStorage key the probe writes
  var DB = 'salon-probe';                  // IndexedDB used by the page
  var WDB = 'salon-probe-worker';          // IndexedDB used by probe-worker.js
  var CHUNK = 1500;                        // beacon contract: at most 1500 base64url chars per part
  var GAP_MS = 1500;                       // pause between two streams (the account allows 1)
  var START_TIMEOUT = 25000;               // no moving picture after this: the test fails
  var MAX_LIST_BYTES = 5242880;            // skip any provider list above 5 MB
  var ADULT = /adult|xxx|porn|18\s*\+|\+\s*18|\u0644\u0644\u0643\u0628\u0627\u0631/i;
  var ALLCAT = /^\s*all\b|\ball (movies|films|series|channels)\b|\btous les\b/i;
  var LANG = /(^|[^a-z])(fr|ar|en|uk|us|french|france|arab|arabic|english)([^a-z]|$)|\u0641\u0631\u0646\u0633|\u0639\u0631\u0628/i;
  var SUB_FILM = /\u0645\u062a\u0631\u062c\u0645|Subtitled|Sub\b/i;        // OD-01: [mutarjam], Subtitled, Sub
  var SUB_SERIES = /English Sub|\u0645\u062a\u0631\u062c\u0645\u0629/i;     // OD-01: English Sub, mutarjama
  var WEBOS = { 38: 'webOS 3', 53: 'webOS 4', 68: 'webOS 5', 79: 'webOS 6', 87: 'webOS 22', 94: 'webOS 23', 108: 'webOS 24', 120: 'webOS 25' };
  var MERR = ['', 'ABORTED', 'NETWORK', 'DECODE', 'SRC_NOT_SUPPORTED'];
  var DEVNAME = { lg: 'LG TV', chiq: 'CHiQ TV', iphone: 'iPhone', laptop: 'Laptop', other: 'Other' };
  var MEDIA_EVENTS = ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'waiting', 'stalled', 'error', 'ended', 'pause', 'timeupdate'];

  // ------------------------------------------------------------------ small helpers
  function $(id) { return document.getElementById(id); }
  function now() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function since(t0) { return Math.round(now() - t0); }
  function iso() { var d = new Date(); return d.toISOString ? d.toISOString() : String(d); }
  function pad(n, w) { var s = String(n); while (s.length < (w || 2)) s = '0' + s; return s; }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function each(list, fn) { for (var i = 0; list && i < list.length; i++) fn(list[i], i); }
  function later(fn, t) { return setTimeout(fn, t || 0); }
  function raf(fn) { var r = window.requestAnimationFrame || window.webkitRequestAnimationFrame; if (r) r(fn); else later(fn, 16); }
  function hasClass(e, c) { return (' ' + e.className + ' ').indexOf(' ' + c + ' ') >= 0; }
  function addClass(e, c) { if (e && !hasClass(e, c)) e.className = trim(e.className + ' ' + c); }
  function rmClass(e, c) { if (e) e.className = trim((' ' + e.className + ' ').split(' ' + c + ' ').join(' ')); }
  function make(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function clear(e) { while (e && e.firstChild) e.removeChild(e.firstChild); }
  function say(id, msg, cls) { var e = $(id); if (e) { e.textContent = msg; e.className = 'box' + (cls ? ' ' + cls : ''); } }
  function status(msg) { var e = $('status'); if (e) e.textContent = msg; }
  function errName(e) { return e ? redact((e.name || 'Error') + (e.message ? ': ' + e.message : '')) : 'error'; }
  function lsGet(k) { try { var v = window.localStorage.getItem(KEY + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function once(fn) { var done = false; return function (a, b, c) { if (!done) { done = true; fn(a, b, c); } }; }
  function mq(q) { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return null; } }
  function mb(n) { return Math.round(n / 104857.6) / 10; }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? null : n; }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function baseName(u) { return u ? String(u).replace(/[?#].*$/, '').replace(/^.*\//, '') : u; }
  function safe(fn) { try { return fn(); } catch (e) { return false; } }
  function focusEl(e) { if (e && e.focus) { try { e.focus(); } catch (x) { /* ignore */ } } }

  // ------------------------------------------------------------------ state
  var R = {
    schema: 'salon-probe/1', probe: VERSION, dev: '', runId: '', sendNo: 0, startedAt: iso(), sentAt: null,
    page: {}, facts: {}, back: { trapPushes: 0, popstates: 0, keydowns: [] }, lifecycle: { now: [], previous: [] },
    storage: {}, worker: null, keys: [], keysPrevious: null, lists: {}, arabic: {}, provider: { calls: [], checks: [] },
    playback: [], external: [], fullscreen: [], answers: {}, errors: [], csp: []
  };
  var S = {};            // the account for this session: base, host, hostname, user, pass. Memory only.
  var cache = {};        // provider lists fetched in this session. Memory only.
  var CAND = null;       // test items found (names shown on screen only; reports carry ids)
  var CI = {};           // which candidate each test uses ("Try another item")
  var P = { v: null, hls: null, res: null, pending: null, state: 'idle', lastStop: 0, timers: [], handler: null, last: null, lastTest: null };
  var K = null;          // active key-log session
  var dirty = false, sending = false, cur = 'p-menu', navCache = null, lastMenuFocus = null, lastBackKey = -9999;
  var rowMoves = [];

  // ------------------------------------------------------------------ redaction
  function cut(s, needle, rep) { return needle ? s.split(needle).join(rep) : s; }
  function redact(v) {
    if (v == null) return v;
    var s = String(v);
    s = s.replace(/[a-z][a-z0-9+.\-]*:\/\/[^\s"'<>()]+/gi, function (u) {
      var m = /\.([a-z0-9]{2,4})$/i.exec(u.replace(/[?#].*$/, ''));
      return '<url' + (m ? ' .' + m[1].toLowerCase() : '') + '>';
    });
    if (S.pass) { s = cut(s, S.pass, '<pass>'); s = cut(s, encodeURIComponent(S.pass), '<pass>'); }
    if (S.user) { s = cut(s, S.user, '<user>'); s = cut(s, encodeURIComponent(S.user), '<user>'); }
    if (S.host) { s = cut(s, S.host, '<host>'); s = cut(s, S.hostname, '<host>'); }
    return s.replace(/[a-z0-9\-]+(\.[a-z0-9\-]+)*\.ts\.net/gi, '<tailnet-name>');
  }
  var KEEP = { schema: 1, probe: 1, dev: 1, runId: 1, startedAt: 1, sentAt: 1, protocol: 1, originKind: 1 };   // fixed values, never user text
  // Deep copy for the report: every string redacted; keys starting with "_" are never reported.
  function scrub(v, k) {
    var out, i;
    if (typeof v === 'string') return KEEP[k] ? v : redact(v);
    if (!v || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
    if (isArr(v)) { out = []; for (i = 0; i < v.length; i++) out.push(scrub(v[i])); return out; }
    out = {};
    for (i in v) if (Object.prototype.hasOwnProperty.call(v, i) && i.charAt(0) !== '_') out[i] = scrub(v[i], i);
    return out;
  }

  // ------------------------------------------------------------------ device facts
  function guessDev() {
    var ua = navigator.userAgent || '';
    if (/Web0S|webOS|NetCast/i.test(ua)) return 'lg';
    if (/iPhone|iPod/.test(ua)) return 'iphone';
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'other' : 'chiq';
    return 'laptop';
  }
  function engineOf(ua) {
    var m, e = {};
    if ((m = /(?:Chrome|CriOS|Chromium)\/(\d+)/.exec(ua))) e.chrome = +m[1];
    if ((m = /Edg(?:e|A|iOS)?\/(\d+)/.exec(ua))) e.edge = +m[1];
    if ((m = /Firefox\/(\d+)/.exec(ua))) e.firefox = +m[1];
    if ((m = /Version\/(\d+(?:\.\d+)?)/.exec(ua)) && /Safari/.test(ua)) e.safari = m[1];
    if ((m = /AppleWebKit\/(\d+)/.exec(ua))) e.webkit = +m[1];
    if (/Web0S|webOS/i.test(ua)) { e.webos = true; if (e.chrome) e.webosHint = WEBOS[e.chrome] || 'unknown for Chrome ' + e.chrome; }
    if ((m = /Android (\d+(?:\.\d+)?)/.exec(ua))) e.android = m[1];
    if (/; wv\)/.test(ua)) e.androidWebView = true;
    if ((m = /(?:iPhone|iPad|iPod).*? OS (\d+)_(\d+)/.exec(ua))) e.ios = m[1] + '.' + m[2];
    if (/Android TV|GoogleTV|BRAVIA|SMART-TV|SmartTV|\bTV\b/i.test(ua)) e.tvHint = true;
    return e;
  }
  var TYPES = [
    ['hls', 'application/vnd.apple.mpegurl'], ['hls-x', 'application/x-mpegURL'],
    ['mp4-avc-aac', 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"'], ['mp4-avc-high', 'video/mp4; codecs="avc1.640028"'],
    ['hevc-hvc1', 'video/mp4; codecs="hvc1.1.6.L93.B0"'], ['hevc-hev1', 'video/mp4; codecs="hev1.1.6.L93.B0"'],
    ['hevc-main10', 'video/mp4; codecs="hvc1.2.4.L120.B0"'], ['av1', 'video/mp4; codecs="av01.0.05M.08"'],
    ['aac', 'audio/mp4; codecs="mp4a.40.2"'], ['he-aac', 'audio/mp4; codecs="mp4a.40.5"'], ['mp3', 'audio/mpeg'],
    ['ac3', 'audio/mp4; codecs="ac-3"'], ['eac3', 'audio/mp4; codecs="ec-3"'], ['dts', 'audio/mp4; codecs="dtsc"'],
    ['ts', 'video/mp2t'], ['ts-avc-aac', 'video/mp2t; codecs="avc1.42E01E, mp4a.40.2"'],
    ['mkv', 'video/x-matroska'], ['mkv-avc-aac', 'video/x-matroska; codecs="avc1.640028, mp4a.40.2"'],
    ['webm-vp9', 'video/webm; codecs="vp9, opus"'], ['webm-vp8', 'video/webm; codecs="vp8, vorbis"'], ['avi', 'video/x-msvideo']
  ];
  function codecMatrix() {
    var v = document.createElement('video'), MS = window.MediaSource || window.WebKitMediaSource, MMS = window.ManagedMediaSource, out = {};
    each(TYPES, function (t) {
      var r = {};
      r.native = safe(function () { return v.canPlayType(t[1]); }) || '';
      if (MS && MS.isTypeSupported) r.mse = safe(function () { return MS.isTypeSupported(t[1]); });
      if (MMS && MMS.isTypeSupported) r.mms = safe(function () { return MMS.isTypeSupported(t[1]); });
      out[t[0]] = r;
    });
    return out;
  }
  function hlsInfo() {
    var H = window.Hls, o = { present: !!H };
    if (H) { o.version = H.version; o.supported = safe(function () { return H.isSupported(); }); }
    return o;
  }
  function fsApi() {
    var d = document.documentElement, v = document.createElement('video');
    return d.requestFullscreen ? 'standard' : d.webkitRequestFullscreen ? 'webkit' : v.webkitEnterFullscreen ? 'video-only' : 'none';
  }
  function collectFacts() {
    var n = navigator, w = window, scr = w.screen || {}, de = document.documentElement, f = {};
    f.ua = n.userAgent; f.platform = n.platform; f.vendor = n.vendor; f.language = n.language;
    f.languages = n.languages ? [].slice.call(n.languages, 0, 6) : null;
    f.engine = engineOf(n.userAgent || '');
    f.screen = { w: scr.width, h: scr.height, availW: scr.availWidth, availH: scr.availHeight, depth: scr.colorDepth };
    f.viewport = { w: w.innerWidth, h: w.innerHeight, docW: de.clientWidth, docH: de.clientHeight };
    f.dpr = w.devicePixelRatio; f.cores = n.hardwareConcurrency; f.memoryGB = n.deviceMemory; f.touchPoints = n.maxTouchPoints;
    f.pointerCoarse = mq('(pointer: coarse)'); f.hoverNone = mq('(hover: none)');
    f.standalone = n.standalone === true || mq('(display-mode: standalone)');
    f.mse = !!(w.MediaSource || w.WebKitMediaSource); f.managedMse = !!w.ManagedMediaSource;
    f.hlsjs = hlsInfo(); f.codecs = codecMatrix();
    f.apis = {
      localStorage: lsSet('probe-check', 1), indexedDB: !!(w.indexedDB || w.webkitIndexedDB), storageManager: !!n.storage,
      estimate: !!(n.storage && n.storage.estimate), persist: !!(n.storage && n.storage.persist), secureContext: w.isSecureContext,
      cryptoSubtle: !!(w.crypto && w.crypto.subtle), getRandomValues: !!(w.crypto && w.crypto.getRandomValues),
      randomUUID: !!(w.crypto && w.crypto.randomUUID), clipboard: !!n.clipboard, mediaSession: !!n.mediaSession,
      worker: !!w.Worker, serviceWorker: !!n.serviceWorker, fetch: !!w.fetch, promise: !!w.Promise, fullscreen: fsApi(),
      pip: !!document.pictureInPictureEnabled, perfMemory: !!(w.performance && performance.memory),
      esModules: 'noModule' in document.createElement('script'), requestIdleCallback: !!w.requestIdleCallback,
      videoFrameCallback: !!(w.HTMLVideoElement && 'requestVideoFrameCallback' in w.HTMLVideoElement.prototype)
    };
    f.js = {
      symbol: typeof w.Symbol, map: typeof w.Map, proxy: typeof w.Proxy, fromEntries: !!Object.fromEntries,
      flat: !!Array.prototype.flat, allSettled: !!(w.Promise && w.Promise.allSettled), globalThis: typeof w.globalThis,
      replaceAll: !!String.prototype.replaceAll, at: !!Array.prototype.at, structuredClone: typeof w.structuredClone,
      intlSegmenter: !!(w.Intl && w.Intl.Segmenter), intlDisplayNames: !!(w.Intl && w.Intl.DisplayNames)
    };
    try { localStorage.removeItem(KEY + 'probe-check'); } catch (e) { /* ignore */ }
    if (n.storage && n.storage.estimate) {
      try {
        n.storage.estimate().then(function (x) { f.apis.estimateResult = { quotaMB: mb(x.quota), usageMB: mb(x.usage) }; },
          function (e) { f.apis.estimateResult = errName(e); });
      } catch (e) { f.apis.estimateResult = errName(e); }
    }
    return f;
  }
  function originKind(h) {
    if (/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) return 'lan-ip';
    if (/\.ts\.net$/i.test(h)) return 'tailnet-name';
    if (/^100\./.test(h)) return 'tailnet-ip';
    if (h === 'localhost' || h === '127.0.0.1') return 'localhost';
    return 'other';
  }
  function renderFacts() {
    var f = R.facts, e = f.engine || {}, L = [], k, c;
    L.push('Browser: ' + f.ua);
    L.push('Engine: ' + (e.chrome ? 'Chrome ' + e.chrome : '') + (e.safari ? ' Safari ' + e.safari : '') + (e.firefox ? ' Firefox ' + e.firefox : '') +
      (e.webosHint ? ' (' + e.webosHint + ', guessed from the Chrome version)' : '') + (e.android ? ' Android ' + e.android : '') +
      (e.androidWebView ? ' (WebView)' : '') + (e.ios ? ' iOS ' + e.ios : ''));
    L.push('Screen: ' + f.screen.w + 'x' + f.screen.h + ', page ' + f.viewport.w + 'x' + f.viewport.h + ', pixel ratio ' + f.dpr);
    L.push('Cores: ' + f.cores + ', memory (GB): ' + f.memoryGB + ', page opened as an app: ' + f.standalone);
    L.push('hls.js: ' + (f.hlsjs.present ? f.hlsjs.version + (f.hlsjs.supported ? ', supported' : ', NOT supported here') : 'not loaded'));
    L.push('MediaSource: ' + f.mse + ', ManagedMediaSource: ' + f.managedMse);
    L.push('APIs: ' + JSON.stringify(f.apis));
    L.push('JS features: ' + JSON.stringify(f.js));
    L.push('Formats (built-in player / MediaSource):');
    for (k in f.codecs) if (f.codecs.hasOwnProperty(k)) { c = f.codecs[k]; L.push('  ' + k + ': ' + (c.native || 'no') + ' / ' + (c.mse === undefined ? '-' : c.mse)); }
    L.push('Page: ' + R.page.protocol + ' ' + R.page.originKind + ', CSP violations so far: ' + R.csp.length + ', script errors: ' + R.errors.length);
    $('facts-out').textContent = L.join('\n');
  }

  // ------------------------------------------------------------------ errors, CSP, lifecycle (GA-4, GA-6)
  function hookErrors() {
    window.onerror = function (msg, src, line, col) {
      if (R.errors.length < 30) R.errors.push({ msg: redact(msg), src: baseName(src), line: line, col: col });
    };
    document.addEventListener('securitypolicyviolation', function (e) {
      if (R.csp.length < 30) R.csp.push({ directive: e.violatedDirective || e.effectiveDirective, blocked: redact(e.blockedURI), src: baseName(e.sourceFile), line: e.lineNumber });
    }, false);
  }
  function hookLifecycle() {
    var prev = lsGet('life') || [], out = [];
    each(prev, function (x) { if (x.run !== R.runId) out.push(x); });
    R.lifecycle.previous = out.slice(-40);
    function rec(type) {
      return function (e) {
        var x = { t: Date.now(), run: R.runId, type: type, vis: document.visibilityState || document.webkitVisibilityState, video: P.state };
        if (e && e.persisted !== undefined) x.persisted = e.persisted;
        if (R.lifecycle.now.length < 80) R.lifecycle.now.push(x);
        lsSet('life', (lsGet('life') || []).concat([x]).slice(-60));
      };
    }
    each(['visibilitychange', 'webkitvisibilitychange', 'freeze', 'resume'], function (n) { document.addEventListener(n, rec(n), false); });
    each(['pagehide', 'pageshow', 'blur', 'focus', 'online', 'offline'], function (n) { window.addEventListener(n, rec(n), false); });
  }

  // ------------------------------------------------------------------ navigation (remote, touch, mouse)
  function focusables() {
    var a = document.activeElement, all, out = [], i;
    if (navCache && a && hasClass(a, 'row')) return navCache;
    all = $(cur).querySelectorAll('.f');
    for (i = 0; i < all.length; i++) if (!all[i].disabled && all[i].offsetParent !== null) out.push(all[i]);
    return (navCache = out);
  }
  function move(d) {
    var list = focusables(), i = list.indexOf(document.activeElement), j = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d)), t0 = now(), e = list[j];
    if (!e) return;
    focusEl(e);
    if (hasClass(e, 'row') && rowMoves.length < 300) raf(function () { rowMoves.push(since(t0)); });
  }
  function show(id) {
    if (K && id !== 'p-keys') keysStop();   // the key log must never run outside its panel (the account fields)
    if (cur === 'p-lists' && id !== 'p-lists') closeList();
    if (cur === 'p-play' && id !== 'p-play') stopPlayback('left the panel');
    if (cur === 'p-menu' && document.activeElement && hasClass(document.activeElement, 'f')) lastMenuFocus = document.activeElement;
    each(document.querySelectorAll('.panel'), function (p) { if (p.id === id) rmClass(p, 'hide'); else addClass(p, 'hide'); });
    cur = id; navCache = null;
    if (ON_SHOW[id]) ON_SHOW[id]();
    window.scrollTo(0, 0);
    focusEl((id === 'p-menu' && lastMenuFocus) || $(id).querySelector('.first') || focusables()[0]);
  }
  function isBack(kc, key, typing) {
    return kc === 461 || kc === 10009 || key === 'GoBack' || key === 'BrowserBack' ||
      (!typing && (kc === 8 || kc === 27 || key === 'Escape' || key === 'Backspace'));
  }
  function goBack() {
    if (cur === 'p-play' && (P.state !== 'idle' || P.pending)) { stopPlayback('back'); focusTest(P.lastTest); return true; }
    if (cur === 'p-lists' && $('list-box').firstChild) { closeList(); focusEl($('lists-ask').querySelector('.f')); return true; }
    if (cur !== 'p-menu') { show('p-menu'); return true; }
    return false;
  }
  function trapPush() {
    try {
      if (window.history && history.pushState) { history.pushState({ salonProbe: R.back.trapPushes + 1 }, '', location.href); R.back.trapPushes++; }
    } catch (e) { R.back.trapError = errName(e); }
  }
  function onKeyDown(e) {
    var kc = e.keyCode || e.which || 0, tag = e.target && e.target.tagName, typing = tag === 'INPUT' || tag === 'TEXTAREA';
    if (K) { keyLogEvent(e); return; }
    if (isBack(kc, e.key, typing)) {
      lastBackKey = now();
      if (R.back.keydowns.length < 20) R.back.keydowns.push(kc + (e.key ? '/' + e.key : ''));
      if (goBack() && kc !== 461) e.preventDefault();   // 461 is left alone so the LG browser may also send popstate
      return;
    }
    if (kc === 38 || (kc === 37 && !typing)) { e.preventDefault(); move(-1); } else if (kc === 40 || (kc === 39 && !typing)) { e.preventDefault(); move(1); } else if (kc === 13 && typing) { e.preventDefault(); move(1); }
  }
  // History trap (GA-3): one extra entry pushed after the first user input; every popstate re-arms it.
  function onPopState() {
    R.back.popstates++;
    if (K) { keyEntry({ type: 'popstate' }); trapPush(); return; }
    if (now() - lastBackKey > 600) goBack();
    trapPush();
  }
  function hookInput() {
    document.addEventListener('keydown', onKeyDown, false);
    document.addEventListener('keyup', function (e) { if (K) keyLogEvent(e); }, false);
    window.addEventListener('popstate', onPopState, false);
    window.addEventListener('hashchange', function () { if (K) keyEntry({ type: 'hashchange' }); }, false);
    function arm() { if (!R.back.trapPushes) trapPush(); }
    each(['keydown', 'click', 'touchend'], function (n) { document.addEventListener(n, arm, true); });
    document.addEventListener('click', function (e) {
      var t = e.target, fn;
      while (t && t.nodeType === 1 && !t.getAttribute('data-act')) t = t.parentNode;
      if (!t || t.nodeType !== 1) return;
      fn = ACT[t.getAttribute('data-act')];
      if (!fn) return;
      e.preventDefault();
      try { fn(t.getAttribute('data-v'), t); } catch (err) { R.errors.push({ msg: errName(err), src: 'action ' + t.getAttribute('data-act') }); status('Error: ' + errName(err)); }
      if (!QUIET[t.getAttribute('data-act')]) dirty = true;
      navCache = null; menuMarks();
    }, false);
  }
  function answer(q, v, btn) {
    var p = q.split('.'), rec = p[0] === 'pb' ? R.playback[+p[1]] : p[0] === 'ext' ? R.external[+p[1]] : null;
    if (rec) rec.answers[p[2]] = v; else R.answers[q] = v;
    each(btn.parentNode.querySelectorAll('button'), function (b) { if (b.getAttribute('data-q') === q) rmClass(b, 'chosen'); });
    addClass(btn, 'chosen');
    if (p[0] === 'pb' && rec) answered(rec);
  }
  function setDev(v) {
    R.dev = DEVNAME[v] ? v : 'other'; lsSet('dev', R.dev); showIdent();
    each($('dev-row').querySelectorAll('button'), function (b) { if (b.getAttribute('data-v') === R.dev) addClass(b, 'chosen'); else rmClass(b, 'chosen'); });
  }
  function showIdent() { $('ident').textContent = 'Device: ' + DEVNAME[R.dev] + ' \u00b7 test number ' + R.runId + ' \u00b7 probe ' + VERSION; }
  function menuMarks() {
    var a = R.answers, st = R.storage;
    function mark(id, txt) { var e = $('st-' + id); if (e) e.textContent = txt || ''; }
    mark('storage', st.idb ? (st.idb.prev || (st.ls && st.ls.prev) ? 'previous marker found' : 'first visit') : '');
    mark('keys', R.keys.length ? 'done' : '');
    mark('arabic', a['arabic.joined'] ? 'answered' : '');
    mark('lists', R.lists.render ? 'done' : R.lists.parseMs !== undefined ? 'half done' : '');
    mark('account', R.provider.account ? (R.provider.account.ok ? 'OK' : 'failed') : '');
    mark('play', R.playback.length ? R.playback.length + ' run' : '');
    mark('questions', a['https.thisDevice'] ? 'answered' : '');
    mark('send', R.sendNo ? (dirty ? 'new results not sent yet' : 'sent') : '');
  }

  // ------------------------------------------------------------------ storage marker (GA-5, m-12 b)
  function idbOpen(name, cb) {
    var idb = window.indexedDB || window.webkitIndexedDB, req;
    cb = once(cb);
    if (!idb) return cb('no IndexedDB');
    try { req = idb.open(name, 1); } catch (e) { return cb(errName(e)); }
    req.onupgradeneeded = function () { var db = req.result; if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); };
    req.onsuccess = function () { cb(null, req.result); };
    req.onerror = function () { cb(errName(req.error)); };
    req.onblocked = function () { cb('blocked'); };
  }
  function storageInit() {
    var st = R.storage, mark = { run: R.runId, at: iso() };
    st.ls = { prev: lsGet('marker') };
    st.ls.wrote = lsSet('marker', mark);
    idbOpen(DB, function (err, db) {
      var done = once(function (res) {
        st.idb = res;
        var h = lsGet('history') || [];
        h.push({ run: R.runId, at: mark.at, lsPrev: st.ls.prev ? st.ls.prev.run : null, idbPrev: res.prev ? res.prev.run : null, idbError: res.error });
        st.history = h.slice(-12); lsSet('history', st.history);
        renderStorage(); menuMarks();
      });
      if (err) return done({ ok: false, error: err });
      later(function () { done({ ok: false, error: 'timeout' }); }, 8000);
      try {
        var tx = db.transaction('kv', 'readwrite'), store = tx.objectStore('kv'), out = { ok: true }, g = store.get('marker');
        g.onsuccess = function () { out.prev = g.result || null; store.put(mark, 'marker'); };
        tx.oncomplete = function () { db.close(); done(out); };
        tx.onerror = tx.onabort = function () { done({ ok: false, error: errName(tx.error) }); };
      } catch (e) { done({ ok: false, error: errName(e) }); }
    });
  }
  function renderStorage() {
    var st = R.storage, L = [];
    function d(p) { return p ? 'KEPT (test number ' + p.run + ', saved ' + p.at + ')' : 'not found'; }
    L.push('This visit: test number ' + R.runId + '.');
    L.push('Marker from the previous visit:');
    L.push('  localStorage: ' + d(st.ls && st.ls.prev));
    L.push('  IndexedDB: ' + (st.idb ? (st.idb.ok ? d(st.idb.prev) : 'ERROR ' + st.idb.error) : 'checking\u2026'));
    if (st.history && st.history.length > 1) {
      L.push('Visits on this device (newest last):');
      each(st.history, function (h) { L.push('  ' + h.at + ': previous marker ' + (h.idbPrev ? 'kept' : 'missing') + ' in IndexedDB, ' + (h.lsPrev ? 'kept' : 'missing') + ' in localStorage'); });
    }
    say('store-out', L.join('\n'), st.idb && st.idb.prev ? 'ok' : '');
  }
  function randomBlock(n) {
    var b = new Uint8Array(n), i, j, part, c = window.crypto || window.msCrypto;
    for (i = 0; i < n; i += 65536) {
      part = b.subarray(i, Math.min(n, i + 65536));
      try { c.getRandomValues(part); } catch (e) { for (j = 0; j < part.length; j++) part[j] = (Math.random() * 256) | 0; }
    }
    return b;
  }
  // GA-5: write up to 80 x 1 MB of random bytes (not compressible), then delete them again.
  function quotaTest() {
    var q = R.storage.quota = { at: iso(), storedMB: 0 }, t0 = now(), blk;
    try { blk = randomBlock(1048576); } catch (e) { q.error = errName(e); return say('quota-out', 'Could not run: ' + q.error, 'bad'); }
    say('quota-out', 'Writing test data\u2026 0 MB');
    idbOpen(DB, function (err, db) {
      if (err) { q.error = err; return say('quota-out', 'IndexedDB failed: ' + err, 'bad'); }
      var i = 0, finish = once(function () {
        q.ms = since(t0);
        try {
          var tx = db.transaction('kv', 'readwrite'), s = tx.objectStore('kv'), j;
          for (j = 0; j <= i; j++) s['delete']('quota' + j);
          tx.oncomplete = tx.onerror = function () { db.close(); };
        } catch (e) { q.cleanupError = errName(e); }
        say('quota-out', 'Stored ' + q.storedMB + ' MB' + (q.error ? ', then: ' + q.error : ' without error') + ' in ' + Math.round(q.ms / 1000) + ' s. Test data deleted.', q.storedMB >= 60 ? 'ok' : 'warn');
        dirty = true;
      });
      function next() {
        if (i >= 80) return finish();
        var tx;
        try { tx = db.transaction('kv', 'readwrite'); blk[0] = i; tx.objectStore('kv').put(blk, 'quota' + i); } catch (e) { q.error = errName(e); return finish(); }
        tx.oncomplete = function () { i++; q.storedMB = i; say('quota-out', 'Writing test data\u2026 ' + i + ' MB'); next(); };
        tx.onerror = tx.onabort = function () { q.error = errName(tx.error) || 'aborted'; finish(); };
      }
      next();
    });
  }

  // ------------------------------------------------------------------ keys (G0-1, G0-2, GA-3)
  function keyEntry(o) {
    if (!K) return;
    o.t = since(K.t0);
    if (K.rec.entries.length < 400) K.rec.entries.push(o);
    lsSet('keys', { run: R.runId, entries: K.rec.entries.slice(-150) });   // survives Back closing the page
    var line = make('div', null, o.kc === undefined ? o.type + (o.typing ? '  (typing in a text field: not recorded)' : '') : o.type + '  key=' + o.key + '  code=' + o.code + '  keyCode=' + o.kc + '  which=' + o.which), out = $('keys-out');
    out.insertBefore(line, out.firstChild);
    while (out.childNodes.length > 14) out.removeChild(out.lastChild);
  }
  function keyLogEvent(e) {
    var kc = e.keyCode || e.which || 0, t, tag = e.target && e.target.tagName;
    // Typing in a text field: record only that it happened, never which key (it could be part of the account).
    if (tag === 'INPUT' || tag === 'TEXTAREA') return keyEntry({ type: e.type, typing: 1 });
    keyEntry({ type: e.type, key: e.key, code: e.code, kc: kc, which: e.which, rep: e.repeat ? 1 : undefined });
    if (e.type !== 'keydown') return;
    if ((kc >= 37 && kc <= 40) || kc === 13 || kc === 32 || kc === 33 || kc === 34) e.preventDefault();
    if (kc === 13 && !e.repeat) { t = now(); if (t - K.lastOk < 700) keysStop(); else K.lastOk = t; }
  }
  function keysStart() {
    if (K) return;
    clear($('keys-out')); addClass($('keys-sum'), 'hide');
    K = { t0: now(), lastOk: -9999, end: Date.now() + 120000, rec: { startedAt: iso(), entries: [] } };
    R.keys.push(K.rec);
    trapPush();
    K.tick = setInterval(function () {
      var left = K ? Math.round((K.end - Date.now()) / 1000) : 0;
      $('keys-left').textContent = 'Logging keys: ' + Math.max(0, left) + ' s left. Press OK twice quickly to stop.';
      if (left <= 0) keysStop();
    }, 1000);
    $('keys-left').textContent = 'Logging keys: 120 s left. Press OK twice quickly to stop.';
  }
  function keySummary(list) {
    var seen = {}, out = { distinct: [], backKeydown: false, popstates: 0 };
    each(list, function (e) {
      if (e.type === 'popstate') out.popstates++;
      if (e.type !== 'keydown') return;
      if (e.typing) { out.typingKeydowns = (out.typingKeydowns || 0) + 1; return; }
      var id = e.kc + ':' + (e.key || '') + ':' + (e.code || '');
      if (!seen[id]) { seen[id] = 1; out.distinct.push(id); }
      if (isBack(e.kc, e.key, false)) out.backKeydown = true;
    });
    return out;
  }
  function keysStop() {
    if (!K) return;
    clearInterval(K.tick);
    K.rec.ms = since(K.t0); K.rec.summary = keySummary(K.rec.entries);
    var s = K.rec.summary;
    K = null; dirty = true; menuMarks();
    $('keys-left').textContent = 'Stopped.';
    say('keys-sum', 'Different keys seen: ' + s.distinct.length + '\nBack seen as a key: ' + (s.backKeydown ? 'yes' : 'no') +
      '\nBack seen as page history (popstate): ' + s.popstates + ' times\nKeys: ' + s.distinct.join('  '));
  }

  // ------------------------------------------------------------------ big lists (G0-1, GA-1, GA-9, M-7 criterion 3)
  function heap() { var m = window.performance && performance.memory; return m ? { usedMB: mb(m.usedJSHeapSize), totalMB: mb(m.totalJSHeapSize), limitMB: mb(m.jsHeapSizeLimit) } : null; }
  function makeCatalogue(n) {
    var a = [], i, id, s;
    for (i = 0; i < n; i++) {
      id = 100000 + i; s = pad(i, 5);
      a.push({ num: i + 1, name: 'Film ' + s + ' | \u0641\u064a\u0644\u0645 ' + s + ' (2026)', stream_type: 'movie', stream_id: id,
        stream_icon: 'http://img.invalid/poster/' + id + '.jpg', rating: '6.5', rating_5based: 3.3, added: String(1765000000 + i),
        is_adult: '0', category_id: '77', category_ids: [77], container_extension: i % 3 ? 'mkv' : 'mp4', custom_sid: '',
        direct_source: '', tmdb: String(500000 + i), trailer: '', title: 'Film ' + s, year: '2026', release_date: '2026-01-01' });
    }
    return a;
  }
  function runParse() {
    var L = R.lists;
    say('lists-out', 'Working\u2026');
    later(function () {
      var t = now(), arr, json, parsed, view = [], i;
      L.heapBefore = heap();
      arr = makeCatalogue(5000); L.generateMs = since(t);
      t = now(); json = JSON.stringify(arr); L.stringifyMs = since(t); L.bytes = json.length; arr = null;
      t = now(); parsed = JSON.parse(json); L.parseMs = since(t); L.items = parsed.length;
      t = now(); for (i = 0; i < parsed.length; i++) view.push({ id: parsed[i].stream_id, n: parsed[i].name, e: parsed[i].container_extension }); L.mapMs = since(t);
      L.heapAfter = heap(); parsed = null; view = null;
      say('lists-out', 'Main page: 5,000 items (' + Math.round(L.bytes / 1024) + ' KB) read in ' + L.parseMs + ' ms. Now the same in a background worker\u2026');
      workerTest(json, function (w) {
        say('lists-out', 'Main page: read in ' + L.parseMs + ' ms (made in ' + L.generateMs + ' ms).\nWorker: ' +
          (w.ok ? 'read in ' + w.parseMs + ' ms; IndexedDB inside the worker: ' + (w.idb && w.idb.ok ? 'works' : 'FAILED ' + (w.idb && w.idb.error)) : 'FAILED ' + w.error) +
          (L.heapAfter ? '\nMemory: ' + L.heapBefore.usedMB + ' MB before, ' + L.heapAfter.usedMB + ' MB after (limit ' + L.heapAfter.limitMB + ' MB)' : ''), w.ok ? 'ok' : 'warn');
        menuMarks();
      });
    }, 50);
  }
  function workerTest(json, cb) {
    var res = { ok: false }, w, t0 = now(), ended = false,
      finish = once(function () { ended = true; try { if (w) w.terminate(); } catch (e) { /* ignore */ } R.worker = res; dirty = true; cb(res); });
    if (!window.Worker) { res.error = 'no Worker'; return finish(); }
    try { w = new Worker('probe-worker.js'); } catch (e) { res.error = errName(e); return finish(); }
    w.onerror = function (e) { res.error = redact((e && e.message) || 'worker error'); finish(); };
    w.onmessage = function (e) {
      var d = e.data || {};
      res.ok = !d.parseError; res.parseMs = d.parseMs; res.count = d.count; res.idb = d.idb; res.error = d.parseError; res.totalMs = since(t0); finish();
    };
    try { w.postMessage({ json: json, db: WDB }); } catch (e) { res.error = errName(e); finish(); }
    later(function () { if (!ended) { res.error = 'timeout'; finish(); } }, 30000);
  }
  function renderList() {
    var L = R.lists, box = $('list-box'), t = now(), frag = document.createDocumentFragment(), i, row, r = L.render = { at: iso() };
    clear(box); rowMoves = [];
    lsSet('inlist', { run: R.runId, at: r.at });
    for (i = 0; i < 2000; i++) {
      row = make('div', 'row f', pad(i + 1, 4) + '  Film ' + pad(i, 5) + ' | \u0641\u064a\u0644\u0645 ' + pad(i, 5) + ' (2026)');
      row.setAttribute('tabindex', '-1'); row.setAttribute('dir', 'auto');
      frag.appendChild(row);
    }
    box.appendChild(frag); r.buildMs = since(t); r.heap = heap();
    navCache = null;
    raf(function () { raf(function () {
      r.paintMs = since(t);
      say('lists-out', '2,000 rows shown in ' + r.paintMs + ' ms. Scroll with the remote, then press Back.');
      rmClass($('lists-ask'), 'hide'); navCache = null;
      focusEl(box.firstChild);
    }); });
  }
  function closeList() {
    var box = $('list-box'), r = R.lists.render, s, i, sum = 0, max = 0;
    if (!box.firstChild) return;
    clear(box); navCache = null;
    try { localStorage.removeItem(KEY + 'inlist'); } catch (e) { /* ignore */ }
    if (r) {
      s = rowMoves.slice().sort(function (a, b) { return a - b; });
      for (i = 0; i < s.length; i++) { sum += s[i]; max = Math.max(max, s[i]); }
      r.survived = true; r.moves = s.length;
      if (s.length) { r.moveAvgMs = Math.round(sum / s.length); r.moveP95Ms = s[Math.floor(s.length * 0.95)] || max; r.moveMaxMs = max; }
    }
  }

  // ------------------------------------------------------------------ Arabic (G0-12, I18N-05, I18N-06)
  function measureArabic() {
    var box = $('ar-measure'), a = make('span', null, '\u0628\u0628\u0628\u0628\u0628\u0628'),
      b = make('span', null, '\u0628\u200c\u0628\u200c\u0628\u200c\u0628\u200c\u0628\u200c\u0628'), r = R.arabic, cs;
    box.appendChild(a); box.appendChild(b);
    r.joinedPx = a.offsetWidth; r.isolatedPx = b.offsetWidth;
    r.ratio = r.isolatedPx ? Math.round(r.joinedPx / r.isolatedPx * 100) / 100 : null;
    r.shapingLikely = r.isolatedPx > 0 && r.joinedPx < r.isolatedPx * 0.85;   // heuristic, UNVERIFIED
    clear(box);
    cs = window.getComputedStyle ? getComputedStyle($('ar-rtl')) : null;
    r.dirAutoRtl = cs ? cs.direction === 'rtl' : null;
  }

  // ------------------------------------------------------------------ provider (G0-6, G0-13, EPG-01)
  function get(url, maxBytes, timeout, cb) {
    var x = new XMLHttpRequest(), t0 = now(), timer, fin = once(function (err) {
      clearTimeout(timer);
      var body = null;
      if (!err) { try { body = x.responseText; } catch (e) { err = errName(e); } }
      cb(err, safe(function () { return x.status; }) || 0, body, since(t0));
    });
    x.onreadystatechange = function () { if (x.readyState === 4) fin(x.status >= 200 && x.status < 300 ? null : x.status ? 'HTTP ' + x.status : 'network or CORS error'); };
    x.onprogress = function (e) { if (e.loaded > maxBytes) { fin('too big (over ' + Math.round(maxBytes / 1048576) + ' MB), skipped'); try { x.abort(); } catch (er) { /* ignore */ } } };
    timer = later(function () { fin('timeout'); try { x.abort(); } catch (er) { /* ignore */ } }, timeout);
    try { x.open('GET', url, true); x.send(); } catch (e) { fin(errName(e)); }
  }
  function api(action, extra, cb) {
    var url = S.base + '/player_api.php?username=' + encodeURIComponent(S.user) + '&password=' + encodeURIComponent(S.pass) + (action ? '&action=' + action : '') + (extra || ''),
      call = { action: action || 'user_info', at: iso() };
    if (R.provider.calls.length < 60) R.provider.calls.push(call);
    get(url, MAX_LIST_BYTES, 30000, function (err, st, body, t) {
      var j = null;
      call.ms = t; call.status = st; call.bytes = body ? body.length : 0;
      if (!err) { try { j = JSON.parse(body); } catch (e) { err = 'not JSON'; } }
      if (err) call.error = redact(err);
      if (isArr(j)) call.items = j.length;
      dirty = true;
      cb(err ? redact(err) : null, j, call);
    });
  }
  function normBase(s) {
    s = trim(s);
    if (!/^[a-z]+:\/\//i.test(s)) s = 'http://' + s;
    var m = /^(https?):\/\/([^\/?#\s]+)/i.exec(s);
    return m ? { base: m[1].toLowerCase() + '://' + m[2], host: m[2] } : null;
  }
  function expDate(v) { var n = num(v); return n ? new Date(n * 1000).toISOString().slice(0, 10) : v || null; }
  function accountCheck() {
    var b = normBase($('in-server').value), u = trim($('in-user').value), p = $('in-pass').value;
    if (!b || !u || !p) return say('acct-out', 'Please fill in all three fields.', 'bad');
    if (b.base !== S.base || u !== S.user || p !== S.pass) { cache = {}; CAND = null; }
    S.base = b.base; S.host = b.host; S.hostname = b.host.replace(/:\d+$/, ''); S.user = u; S.pass = p;
    say('acct-out', 'Checking\u2026');
    api('', '', function (err, j, call) {
      var u2 = j && j.user_info, a, chk = { at: iso(), ms: call.ms, playing: P.state, test: P.res ? P.res.test : null };
      if (R.provider.checks.length < 12) R.provider.checks.push(chk);
      if (err || !u2) { chk.error = err || 'no user_info'; R.provider.account = { ok: false, error: chk.error, ms: call.ms }; return say('acct-out', 'Failed: ' + chk.error, 'bad'); }
      a = { ok: String(u2.auth) === '1', ms: call.ms, status: u2.status, expDate: expDate(u2.exp_date), isTrial: u2.is_trial,
        maxConnections: num(u2.max_connections), activeCons: num(u2.active_cons), hasActiveCons: 'active_cons' in u2,
        formats: u2.allowed_output_formats, serverTimezone: j.server_info ? j.server_info.timezone : null };
      chk.activeCons = a.activeCons; chk.status = a.status;
      if (!R.provider.account || !R.provider.account.ok) R.provider.account = a;
      say('acct-out', (a.ok ? 'Account OK' : 'Login refused') + ' (' + call.ms + ' ms)\nStatus: ' + a.status + '\nExpires: ' + a.expDate +
        '\nConnections allowed: ' + a.maxConnections + ', in use now: ' + (a.hasActiveCons ? a.activeCons : 'not reported') +
        '\nFormats: ' + (a.formats ? a.formats.join(', ') : '?'), a.ok ? 'ok' : 'bad');
      menuMarks();
      if (a.ok && !R.provider.epg) epgCheck();
    });
  }
  function epgCheck() {
    R.provider.epg = { state: 'running' };
    findLive(function () {
      var s = null;
      each(CAND ? CAND.live : [], function (c) { if (!s && c.epg) s = c; });
      s = s || (CAND && CAND.live[0]);
      if (!s) { R.provider.epg = { ok: false, error: 'no live channel found' }; return; }
      api('get_short_epg', '&stream_id=' + encodeURIComponent(s.id) + '&limit=2', function (err, j, call) {
        var L = j && j.epg_listings, t = L && L[0] && L[0].title;
        R.provider.epg = { ok: !err && isArr(L), ms: call.ms, listings: L ? L.length : 0, channelHadEpgId: !!s.epg,
          titleLooksBase64: t ? /^[A-Za-z0-9+\/]+=*$/.test(t) && t.length % 4 === 0 : null, error: err || undefined };
        var o = $('acct-out');
        o.textContent += '\nNow/next guide (EPG) on one channel: ' + (R.provider.epg.ok ? R.provider.epg.listings + ' entries' : 'not available');
      });
    });
  }

  // ------------------------------------------------------------------ finding test items (small categories only)
  function loop(list, max, fn, done) {
    var i = 0;
    done = once(done);
    function step(stop) { if (stop || i >= list.length || i >= max) return done(); fn(list[i++], step); }
    step(false);
  }
  function loadCats(kind, cb) {
    var key = kind + 'Cats';
    if (cache[key]) return cb(cache[key]);
    api('get_' + kind + '_categories', '', function (err, j) {
      var list = isArr(j) ? j : [];
      R.provider.categories = R.provider.categories || {};
      R.provider.categories[kind] = err ? 'error: ' + err : list.length;
      cache[key] = list; cb(list);
    });
  }
  function loadList(kind, catId, cb) {
    var key = kind + ':' + catId;
    if (cache[key]) return cb(cache[key]);
    api(kind === 'series' ? 'get_series' : 'get_' + kind + '_streams', '&category_id=' + encodeURIComponent(catId), function (err, j) {
      cache[key] = isArr(j) ? j : []; cb(cache[key]);
    });
  }
  function okName(n) { return !ADULT.test(String(n || '')); }
  function okItem(x) { return x && String(x.is_adult) !== '1' && okName(x.name); }
  function orderCats(cats, only) {
    var a = [], b = [];
    each(cats, function (c) {
      var n = String(c.category_name || '');
      if (!okName(n) || ALLCAT.test(n) || (only && !only.test(n))) return;
      if (LANG.test(n)) a.push(c); else b.push(c);
    });
    return a.concat(b);
  }
  function findLive(done) {
    if (CAND && CAND.live.length) return done();
    CAND = CAND || { live: [], mp4: [], mkv: [], subFilm: [], subEp: [] };
    loadCats('live', function (cats) {
      loop(orderCats(cats), 3, function (cat, next) {
        loadList('live', cat.category_id, function (list) {
          each(list, function (x) { if (okItem(x) && CAND.live.length < 6) CAND.live.push({ kind: 'live', id: x.stream_id, name: x.name, epg: x.epg_channel_id }); });
          next(CAND.live.length >= 4);
        });
      }, done);
    });
  }
  function addVod(list, into) {
    each(list, function (x) {
      if (!okItem(x)) return;
      var ext = String(x.container_extension || '').toLowerCase(), c = { kind: 'movie', id: x.stream_id, name: x.name, ext: ext };
      if (into && ext && into.length < 3) into.push(c);
      if (ext === 'mp4' && CAND.mp4.length < 3) CAND.mp4.push(c);
      if (ext === 'mkv' && CAND.mkv.length < 3) CAND.mkv.push(c);
    });
  }
  function findVod(done) {
    loadCats('vod', function (cats) {
      loop(orderCats(cats, SUB_FILM), 2, function (cat, next) {
        loadList('vod', cat.category_id, function (list) { addVod(list, CAND.subFilm); next(CAND.subFilm.length >= 3); });
      }, function () {
        loop(orderCats(cats), 6, function (cat, next) {
          loadList('vod', cat.category_id, function (list) { addVod(list, null); next(CAND.mp4.length >= 2 && CAND.mkv.length >= 2); });
        }, done);
      });
    });
  }
  function firstEpisode(j) {
    var eps = j && j.episodes, best = null, k;
    if (!eps) return null;
    if (isArr(eps)) eps = { 1: isArr(eps[0]) ? eps[0] : eps };
    for (k in eps) if (eps.hasOwnProperty(k) && eps[k] && eps[k].length && (best === null || +k < +best)) best = k;
    return best === null ? null : eps[best][0];
  }
  function findSeries(done) {
    loadCats('series', function (cats) {
      loop(orderCats(cats, SUB_SERIES), 2, function (cat, next) {
        loadList('series', cat.category_id, function (list) {
          var shows = [];
          each(list, function (x) { if (okItem(x) && shows.length < 2) shows.push(x); });
          loop(shows, 2, function (sh, next2) {
            api('get_series_info', '&series_id=' + encodeURIComponent(sh.series_id), function (err, j) {
              var ep = firstEpisode(j);
              if (ep && ep.id) CAND.subEp.push({ kind: 'series', id: ep.id, name: sh.name + ' \u00b7 ' + (ep.title || 'episode ' + ep.episode_num), ext: String(ep.container_extension || 'mp4').toLowerCase() });
              next2(CAND.subEp.length >= 2);
            });
          }, function () { next(CAND.subEp.length >= 2); });
        });
      }, done);
    });
  }
  function findItems() {
    if (!S.base) return say('find-out', 'First check the account (Provider account, in the list).', 'bad');
    CAND = { live: [], mp4: [], mkv: [], subFilm: [], subEp: [] }; CI = {};
    say('find-out', 'Looking for test items. This downloads a few small category lists\u2026');
    findLive(function () { findVod(function () { findSeries(function () {
      var L = [], k, n = { live: 'Live channels', mp4: 'MP4 films', mkv: 'MKV films', subFilm: 'Subtitled films', subEp: 'Subtitled episodes' };
      R.provider.found = {};
      for (k in n) if (n.hasOwnProperty(k)) { R.provider.found[k] = CAND[k].length; L.push(n[k] + ': ' + CAND[k].length + (CAND[k][0] ? ' (first: ' + CAND[k][0].name + ')' : '')); }
      say('find-out', L.join('\n'), 'ok'); dirty = true; navCache = null;
    }); }); });
  }

  // ------------------------------------------------------------------ playback (G0-1..3, G0-10, GA-7, GA-10..12, OD-01)
  var TESTS = {
    liveNative: { cand: 'live', kind: 'live', ext: 'm3u8', engine: 'native', title: 'Live TV, HLS, built-in player' },
    liveHlsjs: { cand: 'live', kind: 'live', ext: 'm3u8', engine: 'hlsjs', title: 'Live TV, HLS with hls.js' },
    liveTs: { cand: 'live', kind: 'live', ext: 'ts', engine: 'native', title: 'Live TV, .ts, built-in player' },
    mp4: { cand: 'mp4', kind: 'movie', engine: 'native', title: 'Film, MP4' },
    mkv: { cand: 'mkv', kind: 'movie', engine: 'native', title: 'Film, MKV' },
    subFilm: { cand: 'subFilm', kind: 'movie', engine: 'native', subs: true, title: 'Subtitled film' },
    subEp: { cand: 'subEp', kind: 'series', engine: 'native', subs: true, title: 'Subtitled episode' }
  };
  var QTEXT = {
    picture: ['Do you see the picture?', [['yes', 'Yes'], ['no', 'No']]],
    sound: ['Do you hear sound?', [['yes', 'Yes'], ['no', 'No']]],
    subtitles: ['Do you see subtitles?', [['burned', 'Yes, from the start'], ['track', 'Only after choosing a track above'], ['none', 'No subtitles']]],
    kept: ['Did the picture keep playing during the check (no stop, no long freeze)?', [['yes', 'Yes'], ['no', 'No']]],
    external: ['Did the other app open and play it?', [['yes', 'Yes'], ['no', 'No']]]
  };
  function urlFor(kind, id, ext) { return S.base + '/' + kind + '/' + encodeURIComponent(S.user) + '/' + encodeURIComponent(S.pass) + '/' + id + '.' + ext; }
  function lastResult(test) { for (var i = R.playback.length - 1; i >= 0; i--) if (R.playback[i].test === test && R.playback[i].result) return R.playback[i].result; return null; }
  function liveEngine() {
    if (lastResult('liveNative') === 'pass') return { engine: 'native', ext: 'm3u8' };
    if (lastResult('liveHlsjs') === 'pass') return { engine: 'hlsjs', ext: 'm3u8' };
    if (lastResult('liveTs') === 'pass') return { engine: 'native', ext: 'ts' };
    return { engine: 'native', ext: 'm3u8' };
  }
  function pbStatus(msg, cls) { say('pb-status', msg, cls); }
  function focusTest(id) { focusEl(document.querySelector('[data-act="pb"][data-v="' + (id || 'liveNative') + '"]')); }
  function testMark(res) {
    var e = $('st-' + res.test), w = { pass: 'OK', 'no-sound': 'no sound', 'no-picture': 'no picture', fail: 'failed', skipped: 'skipped', stopped: 'stopped' };
    if (e && !(res.leg === 'a' && res.result !== 'fail')) e.textContent = (w[res.result] || res.result || '') + (res.firstFrameMs ? ', ' + (res.firstFrameMs / 1000).toFixed(1) + ' s' : '');
  }
  function newRes(test, c, ext, engine, title) {
    var res = { n: R.playback.length, test: test, kind: c.kind, itemId: c.id, ext: ext, engine: engine, at: iso(), marks: {}, answers: {} };
    R.playback.push(res); dirty = true; P.last = res; P.lastTest = test;
    rmClass($('pb-area'), 'hide'); clear($('pb-q')); clear($('pb-tracks'));
    addClass($('pb-gesture'), 'hide');
    if ((c.kind === 'movie' || c.kind === 'series') && /iPhone|iPad|iPod|Android/.test(navigator.userAgent)) rmClass($('pb-ext'), 'hide'); else addClass($('pb-ext'), 'hide');
    $('pb-ext').textContent = /Android/.test(navigator.userAgent) ? 'Open in another app' : 'Open in VLC';
    $('pb-title').textContent = title + ': ' + c.name + ' (.' + ext + ', ' + (engine === 'hlsjs' ? 'hls.js' : 'built-in player') + ')';
    navCache = null;
    return res;
  }
  function skipped(test, why) {
    R.playback.push({ n: R.playback.length, test: test, result: 'skipped', note: why, at: iso(), answers: {} });
    var e = $('st-' + test); if (e) e.textContent = 'skipped: ' + why;
    status('Skipped: ' + why);
  }
  function startTest(id) {
    if (!S.base) return status('First check the account (Provider account, in the list).');
    stopPlayback('new test');
    if (!CAND) return status('Press "Find test items" first.');
    if (id === 'zap') return zapTest();
    if (id === 'busy') return busyTest();
    var t = TESTS[id], list = CAND[t.cand], c = list[(CI[id] || 0) % (list.length || 1)], H = window.Hls;
    if (!c) return skipped(id, 'no matching item found');
    if (t.engine === 'hlsjs' && !(H && safe(function () { return H.isSupported(); }))) return skipped(id, 'hls.js is not available on this device');
    var res = newRes(id, c, t.ext || c.ext || 'mp4', t.engine, t.title);
    res.subs = !!t.subs;
    play(res, urlFor(t.kind, c.id, res.ext), function () { ask(res, t.subs ? ['picture', 'sound', 'subtitles'] : ['picture', 'sound']); });
  }
  function timer(fn, ms) { P.timers.push(later(fn, ms)); }
  // Never two streams: stop first, then wait until 1.5 s after the last stop.
  function play(res, url, onStarted) {
    if (P.state !== 'idle' || P.pending) stopPlayback('next');
    var wait = P.lastStop + GAP_MS - Date.now();
    res._url = url; res._onStarted = onStarted; P.pending = res;
    pbStatus('Starting\u2026');
    if (wait > 0) { res.waitedMs = wait; timer(function () { if (P.pending === res) begin(res); }, wait); } else begin(res);
  }
  function begin(res) {
    var v = P.v, t0 = now(), H = window.Hls, h;
    P.pending = null; P.res = res; P.state = 'starting'; res.t0 = Date.now();
    P.handler = function (e) { onMedia(e, res, t0); };
    each(MEDIA_EVENTS, function (n) { v.addEventListener(n, P.handler, false); });
    try { v.muted = false; v.volume = 1; } catch (e) { /* ignore */ }
    if (res.engine === 'hlsjs') {
      if (!H || !safe(function () { return H.isSupported(); })) return fail(res, 'hls.js is not available on this device', true);
      res.hls = { errors: [] };
      h = P.hls = new H({ enableWorker: false, maxBufferLength: 20 });
      h.on(H.Events.MANIFEST_PARSED, function (ev, d) {
        res.marks.manifest = since(t0);
        res.hls.levels = []; each(d.levels, function (l) { res.hls.levels.push(l.width + 'x' + l.height + ' ' + (l.videoCodec || '?') + '/' + (l.audioCodec || '?')); });
        tryPlay(res);
      });
      h.on(H.Events.ERROR, function (ev, d) {
        var code = d.response ? d.response.code : undefined;
        if (res.hls.errors.length < 12) res.hls.errors.push({ type: d.type, details: d.details, fatal: !!d.fatal, http: code });
        if (d.fatal) fail(res, 'hls.js ' + d.details + (code !== undefined ? ' (HTTP ' + code + ')' : ''));
      });
      h.loadSource(res._url); h.attachMedia(v);
    } else {
      v.src = res._url;
      tryPlay(res);   // still inside the click when started by the owner
    }
    timer(function () { if (P.res === res && !res.marks.progress) fail(res, 'no moving picture after ' + START_TIMEOUT / 1000 + ' s'); }, START_TIMEOUT);
  }
  function tryPlay(res) {
    var p;
    try { p = P.v.play(); } catch (e) { res.playError = errName(e); return; }
    if (p && typeof p.then === 'function') {
      p.then(function () { res.playPromise = 'ok'; }, function (e) {
        if (P.res !== res) return;
        res.playError = errName(e);
        if (e && e.name === 'NotAllowedError') { res.gestureNeeded = true; rmClass($('pb-gesture'), 'hide'); navCache = null; focusEl($('pb-gesture')); pbStatus('The browser blocked playback without a button press. Press "Press to start the picture".', 'warn'); }
      });
    }
  }
  function onMedia(e, res, t0) {
    var v = P.v, t = since(t0), me;
    if (P.res !== res) return;
    if (e.type === 'timeupdate') {
      if (!res.marks.progress && v.currentTime > 0.2) { res.marks.progress = t; started(res); }
      return;
    }
    if (!(e.type in res.marks)) res.marks[e.type] = t;
    if (e.type === 'waiting' || e.type === 'stalled') res.stalls = (res.stalls || 0) + 1;
    if (e.type === 'loadedmetadata') { res.size = v.videoWidth + 'x' + v.videoHeight; res.duration = isFinite(v.duration) ? Math.round(v.duration) : 'live'; }
    if (e.type === 'error') {
      me = v.error; res.mediaError = me ? me.code : null;
      fail(res, 'MediaError ' + (me ? me.code + ' ' + (MERR[me.code] || '') : '?') + (me && me.message ? ': ' + me.message : ''));
    }
  }
  function started(res) {
    P.state = 'playing'; res.firstFrameMs = res.marks.progress;
    pbStatus('Playing. Picture after ' + (res.firstFrameMs / 1000).toFixed(1) + ' s.', 'ok');
    timer(function () { sampleTracks(res); }, 4000);
    if (res._onStarted) res._onStarted();
  }
  function listTracks(list, text) {
    if (!list) return null;
    var out = [], i, t;
    for (i = 0; i < list.length && i < 12; i++) { t = list[i]; out.push({ kind: t.kind, lang: t.language, label: redact(t.label), on: text ? t.mode : t.enabled }); }
    return out;
  }
  function sampleTracks(res) {
    var v = P.v, q, box = $('pb-tracks');
    if (P.res !== res) return;
    res.sampled = true; res.size = v.videoWidth + 'x' + v.videoHeight;
    res.audioTracks = listTracks(v.audioTracks, false); res.textTracks = listTracks(v.textTracks, true);
    res.videoTracks = v.videoTracks ? v.videoTracks.length : null;
    if ('webkitAudioDecodedByteCount' in v) { res.audioBytes = v.webkitAudioDecodedByteCount; res.videoBytes = v.webkitVideoDecodedByteCount; }
    if (v.mozHasAudio !== undefined) res.mozHasAudio = v.mozHasAudio;
    q = v.getVideoPlaybackQuality ? safe(function () { return v.getVideoPlaybackQuality(); }) : null;
    if (q) res.frames = { total: q.totalVideoFrames, dropped: q.droppedVideoFrames };
    if (P.hls) {
      res.hls.audio = []; each(P.hls.audioTracks, function (t) { res.hls.audio.push({ lang: t.lang, name: redact(t.name) }); });
      res.hls.subs = []; each(P.hls.subtitleTracks, function (t) { res.hls.subs.push({ lang: t.lang, name: redact(t.name) }); });
    }
    clear(box);
    function btn(label, val) { var b = make('button', 'f', label); b.setAttribute('data-act', 'pb-track'); b.setAttribute('data-v', val); box.appendChild(b); }
    each(res.textTracks || [], function (t, i) { btn('Subtitles ' + (i + 1) + ' ' + (t.lang || t.label || t.kind || ''), 't:' + i); });
    if (res.textTracks && res.textTracks.length) btn('Subtitles off', 't:off');
    if (res.audioTracks && res.audioTracks.length > 1) each(res.audioTracks, function (t, i) { btn('Audio ' + (i + 1) + ' ' + (t.lang || t.label || ''), 'a:' + i); });
    if (res.hls) each(res.hls.subs, function (t, i) { btn('hls.js subtitles ' + (i + 1) + ' ' + (t.lang || t.name || ''), 'h:' + i); });
    navCache = null; dirty = true;
  }
  function chooseTrack(val) {
    var v = P.v, res = P.res, p = String(val).split(':'), i = +p[1];
    if (!res) return;
    (res.trackChoices = res.trackChoices || []).push(val);
    if (p[0] === 't') each(v.textTracks, function (t, j) { t.mode = p[1] !== 'off' && j === i ? 'showing' : 'disabled'; });
    if (p[0] === 'a') each(v.audioTracks, function (t, j) { t.enabled = j === i; });
    if (p[0] === 'h' && P.hls) { P.hls.subtitleTrack = i; P.hls.subtitleDisplay = true; }
  }
  function ask(res, fields) {
    var box = $('pb-q'), first = null;
    clear(box); res._fields = fields;
    each(fields, function (f) {
      var row = make('div', 'btns'), q = QTEXT[f];
      box.appendChild(make('p', null, q[0]));
      each(q[1], function (o) {
        var b = make('button', 'f', o[1]);
        b.setAttribute('data-act', 'ans'); b.setAttribute('data-q', 'pb.' + res.n + '.' + f); b.setAttribute('data-v', o[0]);
        row.appendChild(b); first = first || b;
      });
      box.appendChild(row);
    });
    navCache = null; focusEl(first);
  }
  function answered(res) {
    var all = true;
    each(res._fields || [], function (f) { if (!res.answers[f]) all = false; });
    if (!all || res.result) return;
    var a = res.answers;
    res.result = res.error ? 'fail' : a.picture === 'no' ? 'no-picture' : a.sound === 'no' ? 'no-sound' : 'pass';
    testMark(res); menuMarks();
    if (P.res === res && !res.sampled) sampleTracks(res);   // the owner answered within the first 4 s
    if (P.res === res) stopPlayback('answered');
    pbStatus('Saved: ' + res.result + '. Choose the next test below.', res.result === 'pass' ? 'ok' : 'warn');
    later(function () { var b = document.querySelector('[data-act="pb"][data-v="' + res.test + '"]'), n = b && b.nextElementSibling; focusEl(n && n.getAttribute('data-act') === 'pb' ? n : b); }, 50);
  }
  function fail(res, why, noRetry) {
    if (res.result) return;
    if (!noRetry && !res.retried && !res.marks.progress && res.t0 && Date.now() - res.t0 < 8000) {
      // like the app: one automatic retry after about 3 s (a slot the provider hasn't freed yet)
      res.retried = true; res.firstError = redact(why);
      stopPlayback('retry', true);
      pbStatus('First try failed (' + redact(why) + '). Trying once more\u2026', 'warn');
      res.marks = {};
      timer(function () { play(res, res._url, res._onStarted); }, 3000);
      return;
    }
    res.result = 'fail'; res.error = redact(why);
    if (P.res === res || P.pending === res) stopPlayback('failed', true);
    pbStatus('Failed: ' + res.error, 'bad');
    testMark(res); menuMarks(); focusTest(res.test);
  }
  function stopPlayback(why, keepResult) {
    var v = P.v, res = P.res || P.pending;
    each(P.timers, function (t) { clearTimeout(t); }); P.timers = [];
    if (P.handler) { each(MEDIA_EVENTS, function (n) { v.removeEventListener(n, P.handler, false); }); P.handler = null; }
    if (P.hls) { try { P.hls.destroy(); } catch (e) { /* ignore */ } P.hls = null; }
    try { v.pause(); } catch (e) { /* ignore */ }
    try { v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ }
    if (P.state !== 'idle') P.lastStop = Date.now();
    if (res && !res.result && !keepResult) { res.result = 'stopped'; res.stopReason = why; testMark(res); }
    P.state = 'idle'; P.res = null; P.pending = null;
    if (document.fullscreenElement && document.exitFullscreen) safe(function () { return document.exitFullscreen(); });
  }
  // GA-12 (m-12 c): channel A by a press, then channel B started by a timer, with no new press.
  function zapTest() {
    var le = liveEngine(), a = CAND.live[0], b = CAND.live[1], resA;
    if (!a || !b) return skipped('zap', 'needs two live channels');
    resA = newRes('zap', a, le.ext, le.engine, 'Channel A (the probe changes to B by itself in about 10 s; do not press anything)');
    resA.leg = 'a';
    play(resA, urlFor('live', a.id, le.ext), function () {
      timer(function () {
        if (P.res !== resA) return;
        resA.result = 'pass';
        stopPlayback('zap');
        var resB = newRes('zap', b, le.ext, le.engine, 'Channel B, started without a button press');
        resB.leg = 'b'; resB.autoStart = true;
        play(resB, urlFor('live', b.id, le.ext), function () {
          resB.mutedAtStart = P.v.muted; resB.pausedAtStart = P.v.paused;
          timer(function () { if (P.res === resB) { resB.mutedAfter = P.v.muted; resB.pausedAfter = P.v.paused; } }, 3000);
          ask(resB, ['picture', 'sound']);
        });
      }, 10000);
    });
  }
  // GA-11 (m-12 a): account calls while a stream plays; does the stream keep going?
  function busyTest() {
    var le = liveEngine(), a = CAND.live[0], res;
    if (!a) return skipped('busy', 'no live channel found');
    res = newRes('busy', a, le.ext, le.engine, 'Account check while playing (wait about 45 s)');
    play(res, urlFor('live', a.id, le.ext), function () {
      timer(function () {
        if (P.res !== res) return;
        var before = P.v.currentTime, stalls = res.stalls || 0, d = res.during = { at: iso() };
        pbStatus('Asking the provider for the account status while playing\u2026');
        api('', '', function (err, j, call) {
          d.userInfoMs = call.ms; d.userInfoStatus = call.status; if (err) d.userInfoError = err;
          if (j && j.user_info) { d.activeCons = num(j.user_info.active_cons); d.maxConnections = num(j.user_info.max_connections); d.status = j.user_info.status; }
          api('get_live_categories', '', function (err2, j2, call2) {
            d.listMs = call2.ms; d.listStatus = call2.status; if (err2) d.listError = err2;
            pbStatus('Done asking. Watching for 20 more seconds\u2026');
            timer(function () {
              if (P.res !== res) return;
              d.advancedSec = Math.round((P.v.currentTime - before) * 10) / 10; d.newStalls = (res.stalls || 0) - stalls;
              d.kept = d.advancedSec > 15;
              pbStatus('Connections in use reported by the provider: ' + d.activeCons + '. Picture moved ' + d.advancedSec + ' s.', d.kept ? 'ok' : 'warn');
              ask(res, ['picture', 'sound', 'kept']);
            }, 20000);
          });
        });
      }, 10000);
    });
  }
  function fullScreen() {
    var box = $('pb-box'), v = P.v, rec = { at: iso() }, fn = box.requestFullscreen || box.webkitRequestFullscreen || box.webkitRequestFullScreen, p;
    R.fullscreen.push(rec);
    try {
      if (fn) { rec.method = box.requestFullscreen ? 'standard' : 'webkit'; p = fn.call(box); if (p && p.then) p.then(null, function (e) { rec.error = errName(e); }); } else if (v.webkitEnterFullscreen) { rec.method = 'video-only'; v.webkitEnterFullscreen(); } else rec.method = 'none';
    } catch (e) { rec.error = errName(e); }
    later(function () {
      rec.isFull = !!(document.fullscreenElement || document.webkitFullscreenElement || v.webkitDisplayingFullscreen);
      rec.screen = screen.width + 'x' + screen.height; rec.viewport = window.innerWidth + 'x' + window.innerHeight;
    }, 1500);
  }
  // G0-2 / G0-3: hand the film to VLC (iPhone) or to another app (Android).
  function openExternal(v, btn) {
    var res = P.last, ios = /iPhone|iPad|iPod/.test(navigator.userAgent), target, rec, row, box = $('pb-q');
    if (!res || !res._url) return;
    if (P.state !== 'idle' || P.pending) { stopPlayback('external'); btn.textContent = 'Press again to open it'; return; }
    target = ios ? 'vlc-x-callback://x-callback-url/stream?url=' + encodeURIComponent(res._url)
      : 'intent:' + res._url.replace(/^https?:/, '') + '#Intent;scheme=http;type=video/*;end';
    rec = { n: R.external.length, test: res.test, itemId: res.itemId, method: ios ? 'vlc-x-callback' : 'android-intent', at: iso(), answers: {} };
    R.external.push(rec); dirty = true;
    clear(box); box.appendChild(make('p', null, QTEXT.external[0])); row = make('div', 'btns'); box.appendChild(row);
    each(QTEXT.external[1], function (o) { var b = make('button', 'f', o[1]); b.setAttribute('data-act', 'ans'); b.setAttribute('data-q', 'ext.' + rec.n + '.external'); b.setAttribute('data-v', o[0]); row.appendChild(b); });
    navCache = null;
    window.location.href = target;
  }

  // ------------------------------------------------------------------ questions panel (GA-13, GI-2, M-7 criterion 5)
  function renderQuestions() {
    var pg = R.page, tv = R.dev === 'lg' || R.dev === 'chiq';
    if (R.dev === 'laptop') rmClass($('laptop-only'), 'hide'); else addClass($('laptop-only'), 'hide');
    if (tv) rmClass($('tv-only'), 'hide'); else addClass($('tv-only'), 'hide');
    $('origin-info').textContent = 'This page is open over ' + (pg.protocol === 'http:' ? 'plain http (not https)' : pg.protocol) + ' at ' +
      (pg.originKind === 'lan-ip' ? 'the home-network address' : pg.originKind === 'tailnet-name' ? 'the tailnet address' : 'another address') + '.';
  }

  // ------------------------------------------------------------------ sending (beacon contract)
  function b64url(s) { return window.btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function beacon(url, tries, cb) {
    get(url, 1048576, 10000, function (err) {
      if (!err) return cb(true);
      if (tries > 1) return later(function () { beacon(url, tries - 1, cb); }, 700);
      cb(false);
    });
  }
  function renderSend() {
    var n = 0, k;
    for (k in R.answers) if (R.answers.hasOwnProperty(k)) n++;
    say('send-sum', 'Device: ' + DEVNAME[R.dev] + '\nPlayback tests: ' + R.playback.length + '\nAnswers: ' + n + '\nTimes sent: ' + R.sendNo + (dirty && R.sendNo ? ' (new results since)' : ''));
  }
  function sendReport(cb) {
    var json, b, parts, run, i = 0, failed = 0;
    if (sending) return;
    if (R.lists.render && $('list-box').firstChild) closeList();
    sending = true; R.sendNo++; R.sentAt = iso(); R.lists.rowMoves = rowMoves.length;
    json = JSON.stringify(scrub(R)); b = b64url(json); parts = Math.ceil(b.length / CHUNK); run = R.runId + '-s' + R.sendNo;
    say('send-out', 'Sending part 0 of ' + parts + '\u2026');
    function next() {
      if (i >= parts) {
        sending = false; dirty = failed > 0;
        say('send-out', failed ? failed + ' of ' + parts + ' parts failed. Press Send results again.' : 'Sent. Result code: ' + R.dev.toUpperCase() + ' ' + run + ' (' + parts + ' parts, ' + Math.round(json.length / 1024) + ' KB)', failed ? 'bad' : 'ok');
        menuMarks(); renderSend();
        if (cb) cb(!failed);
        return;
      }
      var url = 'r?dev=' + encodeURIComponent(R.dev) + '&run=' + encodeURIComponent(run) + '&seq=' + (i + 1) + '&of=' + parts + '&d=' + b.substr(i * CHUNK, CHUNK);
      beacon(url, 3, function (ok) { if (!ok) failed++; i++; say('send-out', 'Sending part ' + i + ' of ' + parts + '\u2026'); later(next, 120); });
    }
    next();
  }
  function showReport() {
    var e = $('report-out');
    e.textContent = JSON.stringify(scrub(R), null, 1);
    rmClass(e, 'hide');
  }
  function cleanUp() {
    var keys = [], i, k, idb = window.indexedDB || window.webkitIndexedDB, msgs = [], left = 2;
    stopPlayback('clean-up');
    S = {}; cache = {}; CAND = null;
    each(['in-server', 'in-user', 'in-pass'], function (id) { $(id).value = ''; });
    try { for (i = 0; i < localStorage.length; i++) { k = localStorage.key(i); if (k && k.indexOf(KEY) === 0) keys.push(k); } each(keys, function (x) { localStorage.removeItem(x); }); msgs.push('Removed ' + keys.length + ' saved values.'); } catch (e) { msgs.push('localStorage: ' + errName(e)); }
    function done(name, what) { msgs.push(name + ': ' + what); if (--left === 0) say('finish-out', msgs.join('\n') + '\nDone. You can close this page. Opening it again starts a new test.', 'ok'); }
    each([DB, WDB], function (name) {
      if (!idb) return done(name, 'no IndexedDB');
      try {
        var r = idb.deleteDatabase(name), d = once(done);
        r.onsuccess = function () { d(name, 'deleted'); }; r.onerror = function () { d(name, 'error ' + errName(r.error)); }; r.onblocked = function () { d(name, 'blocked (close other tabs of this page)'); };
      } catch (e) { done(name, errName(e)); }
    });
  }
  function finish() {
    if (!dirty && R.sendNo) return cleanUp();
    say('finish-out', 'Sending results first\u2026');
    sendReport(function (ok) { if (ok) cleanUp(); else say('finish-out', 'Sending failed, so nothing was deleted. Try again.', 'bad'); });
  }

  // ------------------------------------------------------------------ wiring
  var ACT = {
    go: show, dev: setDev, ans: function (v, t) { answer(t.getAttribute('data-q'), v, t); },
    quota: quotaTest, 'keys-start': keysStart, 'keys-stop': keysStop,
    'lists-parse': runParse, 'lists-render': renderList,
    'acct-check': accountCheck,
    // in-pass is a text field masked by CSS (.masked), not type=password, so browsers don't offer to save the test account.
    'acct-showpass': function (v, b) { var p = $('in-pass'), hide = !hasClass(p, 'masked'); if (hide) addClass(p, 'masked'); else rmClass(p, 'masked'); b.textContent = hide ? 'Show password' : 'Hide password'; },
    'play-find': findItems, pb: startTest, 'pb-track': chooseTrack, 'pb-fs': fullScreen, 'pb-ext': openExternal,
    'pb-stop': function () { stopPlayback('stop button'); pbStatus('Stopped.'); focusTest(P.lastTest); },
    'pb-next': function () { var t = P.lastTest; if (!t || !TESTS[t]) return; CI[t] = (CI[t] || 0) + 1; startTest(t); },
    'pb-gesture': function () { if (P.res) { addClass($('pb-gesture'), 'hide'); tryPlay(P.res); } },
    send: function () { sendReport(); }, 'show-report': showReport, finish: finish, clean: cleanUp
  };
  var QUIET = { go: 1, send: 1, 'show-report': 1, finish: 1, clean: 1, 'acct-showpass': 1 };   // actions that add no result
  var ON_SHOW = { 'p-facts': renderFacts, 'p-storage': renderStorage, 'p-questions': renderQuestions, 'p-send': renderSend, 'p-arabic': measureArabic };

  function init() {
    var d = new Date(), inList = lsGet('inlist'), keysPrev = lsGet('keys');
    R.runId = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '-' + randomId();
    R.page = { protocol: location.protocol, originKind: originKind(location.hostname), path: location.pathname };
    R.page.gi2HttpOnTailnet = R.page.originKind === 'tailnet-name' && location.protocol === 'http:';
    hookLifecycle(); hookInput();
    P.v = $('v');
    R.facts = collectFacts();
    if (inList && inList.run !== R.runId) R.lists.previousVisitEndedInList = inList;
    try { localStorage.removeItem(KEY + 'inlist'); } catch (e) { /* ignore */ }
    if (keysPrev && keysPrev.run !== R.runId) R.keysPrevious = keysPrev;
    setDev(lsGet('dev') || guessDev());
    storageInit();
    show('p-menu');
    focusEl(document.querySelector('#dev-row .chosen'));
    status(R.facts.hlsjs.present ? 'Ready.' : 'Ready (hls.js did not load: the hls.js test will be skipped).');
  }
  function randomId() {
    var a = 'abcdefghjkmnpqrstuvwxyz23456789', s = '', i, buf = null;
    try { buf = new Uint8Array(4); window.crypto.getRandomValues(buf); } catch (e) { buf = null; }
    for (i = 0; i < 4; i++) s += a.charAt((buf ? buf[i] : Math.floor(Math.random() * 256)) % a.length);
    return s;
  }

  hookErrors();   // first, so errors while loading hls.js are recorded
  window.addEventListener('load', function () {
    try { init(); } catch (e) { status('The test page failed to start: ' + errName(e)); R.errors.push({ msg: errName(e), src: 'init' }); }
  }, false);
}());

/*
 * Tesseract on the web (an iPhone, or any browser): the same pages as the Android app, with this file standing in for the
 * native bridge (window.Android, see app/src/main/java/.../Bridge.java). Same method names and JSON contracts.
 *
 * - The library is SQLite (sql.js) kept in the browser's IndexedDB; secrets (AI keys) in localStorage.
 * - No PDFs are stored and no AI runs on the phone: Find PDF opens the free copy in a new tab.
 * - New papers from what you follow are checked when the page opens (the Android app does it daily in the background).
 * - The Tesseract network is reached directly (Supabase answers browsers).
 */
(function (root) {
  'use strict';

  var doc = root.document;
  var DB_NAME = 'tesseract', DB_STORE = 'files', DB_KEY = 'library.sqlite';
  var LS = 'tesseract.';
  // the names this storage had before the rename: brought over once, then removed
  var OLD_DB_NAME = 'nightowl', OLD_LS = 'nightowl.';
  var VERSION = 'web';

  // ---------------------------------------------------------------- small helpers

  function ok(o) { return JSON.stringify(o); }
  function fail(e) { return JSON.stringify({ error: String((e && e.message) || e) }); }
  function lsGet(k) { try { return root.localStorage.getItem(LS + k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { if (v === null || v === undefined || v === '') root.localStorage.removeItem(LS + k); else root.localStorage.setItem(LS + k, String(v)); } catch (e) { /* private mode */ } }

  // settings and keys kept under the old prefix move to the new one (a value already under the new one wins)
  (function moveOldSettings() {
    try {
      var ls = root.localStorage, old = [], i;
      for (i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k.indexOf(OLD_LS) === 0) old.push(k); }
      old.forEach(function (k) {
        var nk = LS + k.slice(OLD_LS.length);
        if (ls.getItem(nk) === null) ls.setItem(nk, ls.getItem(k));
        ls.removeItem(k);
      });
    } catch (e) { /* private mode */ }
  })();

  /** { db, made }: made when the database did not exist. With create false, null when it does not exist (it is not made). */
  function openDb(name, create) {
    return new Promise(function (resolve, reject) {
      var req = root.indexedDB.open(name, 1), made = false;
      req.onupgradeneeded = function () {
        made = true;
        if (create) req.result.createObjectStore(DB_STORE); else req.transaction.abort();
      };
      req.onsuccess = function () { resolve({ db: req.result, made: made }); };
      req.onerror = function () { if (!create && made) resolve(null); else reject(req.error); };
    });
  }
  /** Copies every entry of one database's store into another's; true when all were written. */
  function copyAll(from, to) {
    return new Promise(function (resolve) {
      var pairs = [], r;
      try { r = from.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).openCursor(); } catch (e) { resolve(false); return; }
      r.onerror = function () { resolve(false); };
      r.onsuccess = function () {
        var c = r.result;
        if (c) { pairs.push([c.key, c.value]); c.continue(); return; }
        var tx;
        try { tx = to.transaction(DB_STORE, 'readwrite'); } catch (e) { resolve(false); return; }
        pairs.forEach(function (p) { tx.objectStore(DB_STORE).put(p[1], p[0]); });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      };
    });
  }

  // One connection. The first time the database is made, the library kept under the old name is brought over and the
  // old database removed; if that copy fails, the old database is used this time and the copy is tried again next time.
  var opened = null;
  function idb() {
    if (!root.indexedDB) return Promise.reject(new Error('no IndexedDB'));
    if (!opened) {
      opened = openDb(DB_NAME, true).then(function (n) {
        if (!n.made) return n.db;
        return openDb(OLD_DB_NAME, false).then(function (o) {
          if (!o) return n.db;
          return copyAll(o.db, n.db).then(function (copied) {
            if (copied) {
              o.db.close();
              try { root.indexedDB.deleteDatabase(OLD_DB_NAME); } catch (e) { /* stays */ }
              return n.db;
            }
            n.db.close();
            try { root.indexedDB.deleteDatabase(DB_NAME); } catch (e) { /* stays */ }
            return o.db;
          });
        }, function () { return n.db; });
      }).then(function (d) {
        d.onclose = d.onversionchange = function () { try { d.close(); } catch (e) { /* closed */ } opened = null; };
        return d;
      });
      opened.catch(function () { opened = null; });
    }
    return opened;
  }
  /** { ok, value }: ok false when the browser's storage could not be read (not the same as an empty library). */
  function idbGet(key) {
    return idb().then(function (d) {
      return new Promise(function (resolve) {
        var r;
        try { r = d.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key); } catch (e) { resolve({ ok: false, error: e }); return; }
        r.onsuccess = function () { resolve({ ok: true, value: r.result || null }); };
        r.onerror = function () { resolve({ ok: false, error: r.error }); };
      });
    }, function (e) { return { ok: false, error: e, none: !root.indexedDB }; });
  }
  function idbPut(key, value) {
    return idb().then(function (d) {
      return new Promise(function (resolve) {
        var tx = d.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      });
    }, function () { return false; });
  }

  /** Lower case, accents removed (as Feed.java), so keywords match however a title spells them. */
  function fold(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  }
  /** Picks a file with the system picker; cb(file) or nothing when cancelled. */
  function pickFile(accept, cb) {
    var input = doc.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    input.addEventListener('change', function () { var f = input.files && input.files[0]; if (input.parentNode) input.parentNode.removeChild(input); if (f) cb(f); });
    doc.body.appendChild(input);
    input.click();
  }

  var nav = root.navigator || {};
  var IOS = /iPad|iPhone|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  var STANDALONE = !!(nav.standalone || (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches));
  // an iPhone (not an iPad, which gets the tablet layout) gets the phone fixes in web.css; is-standalone: opened from
  // the Home Screen
  // an iPhone asking for the desktop site says Macintosh, like an iPad: its small screen tells them apart
  var IPHONE = /iPhone|iPod/.test(nav.userAgent || '') || (IOS && Math.min(root.screen.width, root.screen.height) < 600);
  if (IPHONE) doc.documentElement.classList.add('is-iphone');
  if (STANDALONE) doc.documentElement.classList.add('is-standalone');
  // Android: a phone (its browsers say Mobile) has the Android app; a tablet adds the web version to its Home screen.
  // Chrome on a big tablet asks for the desktop site and says Linux instead: a touch screen without a mouse gives it away
  var coarse = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);
  var ANDROID = /Android/.test(nav.userAgent || '') || (/Linux/.test(nav.userAgent || '') && nav.maxTouchPoints > 1 && coarse);
  var ANDROID_PHONE = ANDROID && /Android/.test(nav.userAgent || '') && /Mobile/.test(nav.userAgent || '');
  var APP_PAGE = 'https://github.com/sourena-s/Tesseract/releases/latest';

  // Chrome's own offer to add the page is not shown: a tablet gets Tesseract's tip (with an Add button when Chrome
  // allows it), a phone is pointed to the Android app, and a computer stays a web page
  var addAsk = null, addTip = null;
  root.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    addAsk = e;
    if (addTip) addButton(addTip);
  });
  root.addEventListener('appinstalled', function () { addAsk = null; if (addTip && addTip.parentNode) addTip.parentNode.removeChild(addTip); });
  function addButton(el) {
    if (!addAsk || el.querySelector('.web-banner-add')) return;
    var b = doc.createElement('button');
    b.type = 'button'; b.className = 'web-banner-add'; b.textContent = 'Add';
    b.addEventListener('click', function () {
      var ask = addAsk;
      addAsk = null;
      if (!ask) return;
      ask.prompt();
      Promise.resolve(ask.userChoice).then(function () { if (el.parentNode) el.parentNode.removeChild(el); }, function () { /* stays */ });
    });
    el.insertBefore(b, el.querySelector('.web-banner-close'));
  }

  /** A line across the top of the page that stays (the library cannot be saved, or another tab has it). */
  function banner(text, actionLabel, action, tip) {
    var old = doc.getElementById('web-banner');
    if (old) old.parentNode.removeChild(old);
    if (!text) return;
    var el = doc.createElement('div');
    el.id = 'web-banner';
    el.className = 'web-banner' + (tip ? ' is-tip' : '');
    el.setAttribute('role', 'alert');
    var span = doc.createElement('span');
    span.textContent = text;
    el.appendChild(span);
    if (actionLabel) {
      var b = doc.createElement('button');
      b.type = 'button'; b.textContent = actionLabel;
      b.addEventListener('click', action);
      el.appendChild(b);
    }
    var close = doc.createElement('button');
    close.type = 'button'; close.className = 'web-banner-close'; close.setAttribute('aria-label', 'Hide'); close.textContent = '\u00d7';
    close.addEventListener('click', function () { if (el.parentNode) el.parentNode.removeChild(el); });
    el.appendChild(close);
    doc.body.appendChild(el);
    return el;
  }

  function download(name, mime, data) {
    // an iPhone saves through its share sheet (Save to Files); a link with download often does nothing there
    if (IOS && nav.canShare && root.File) {
      try {
        var file = new root.File([data], name, { type: mime });
        if (nav.canShare({ files: [file] })) { nav.share({ files: [file], title: name }).catch(function () { /* cancelled */ }); return; }
      } catch (e) { /* the link below */ }
    }
    var url = URL.createObjectURL(new Blob([data], { type: mime }));
    var a = doc.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    doc.body.appendChild(a); a.click();
    root.setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 4000);
  }

  /** The library.json inside an Android backup (.zip), read with the browser's own inflater. */
  function jsonFromZip(buf) {
    var b = new Uint8Array(buf), v = new DataView(buf);
    for (var i = 0; i + 30 < b.length;) {
      if (v.getUint32(i, true) !== 0x04034b50) break;
      var method = v.getUint16(i + 8, true), size = v.getUint32(i + 18, true);
      var nameLen = v.getUint16(i + 26, true), extra = v.getUint16(i + 28, true), flags = v.getUint16(i + 6, true);
      var name = new TextDecoder().decode(b.subarray(i + 30, i + 30 + nameLen));
      var start = i + 30 + nameLen + extra;
      if (flags & 8 || !size) {
        // sizes come after the data (Java's ZipOutputStream): look up this entry in the central directory
        for (var j = b.length - 22; j >= 0; j--) {
          if (v.getUint32(j, true) !== 0x06054b50) continue;
          var cd = v.getUint32(j + 16, true), n = v.getUint16(j + 10, true);
          for (var k = 0; k < n; k++) {
            var nl = v.getUint16(cd + 28, true), el = v.getUint16(cd + 30, true), cl = v.getUint16(cd + 32, true);
            var cname = new TextDecoder().decode(b.subarray(cd + 46, cd + 46 + nl));
            if (cname === name) size = v.getUint32(cd + 20, true);
            cd += 46 + nl + el + cl;
          }
          break;
        }
      }
      if (name === 'library.json') {
        var data = b.subarray(start, start + size);
        if (method === 0) return Promise.resolve(new TextDecoder().decode(data));
        var ds = new root.DecompressionStream('deflate-raw');
        return new Response(new Blob([data]).stream().pipeThrough(ds)).text();
      }
      i = start + size + ((flags & 8) ? 16 : 0);
    }
    return Promise.reject(new Error('No library in that file.'));
  }

  /** A .zip with one file, name, its text packed with the browser's own deflate (stored as it is without one). */
  var CRC_TABLE = null;
  function crc32(b) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < b.length; i++) crc = CRC_TABLE[(crc ^ b[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function zipOne(name, text) {
    var raw = new TextEncoder().encode(text), nameB = new TextEncoder().encode(name), crc = crc32(raw);
    var packed = root.CompressionStream
      ? new Response(new Blob([raw]).stream().pipeThrough(new root.CompressionStream('deflate-raw'))).arrayBuffer().then(function (b) { return { method: 8, data: new Uint8Array(b) }; })
      : Promise.resolve({ method: 0, data: raw });
    return packed.then(function (p) {
      var local = new DataView(new ArrayBuffer(30)), central = new DataView(new ArrayBuffer(46)), end = new DataView(new ArrayBuffer(22));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(8, p.method, true);
      local.setUint32(14, crc, true); local.setUint32(18, p.data.length, true); local.setUint32(22, raw.length, true); local.setUint16(26, nameB.length, true);
      central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(10, p.method, true);
      central.setUint32(16, crc, true); central.setUint32(20, p.data.length, true); central.setUint32(24, raw.length, true); central.setUint16(28, nameB.length, true);
      var cdAt = 30 + nameB.length + p.data.length, cdSize = 46 + nameB.length;
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, cdSize, true); end.setUint32(16, cdAt, true);
      return new Blob([local.buffer, nameB, p.data, central.buffer, nameB, end.buffer], { type: 'application/zip' });
    });
  }

  // ---------------------------------------------------------------- the bridge

  function create(SQL, saved, cloudCfg, mode) {
    var db = saved ? new SQL.Database(new Uint8Array(saved)) : new SQL.Database();
    // mode.readOnly: the library is not written back (it could not be read, or another tab is the one that saves)
    var readOnly = !!(mode && mode.readOnly), saveFails = 0;
    var events = [];
    var saveTimer = null;

    function kind(sql) { return String(sql).replace(/^\s+/, '').slice(0, 7).toUpperCase(); }
    function run(sql, args) {
      db.run(sql, args || []);
      var k = kind(sql);
      if (k.indexOf('INSERT') === 0 || k.indexOf('REPLACE') === 0) return { changes: 1, lastId: db.exec('SELECT last_insert_rowid()')[0].values[0][0] };
      if (k.indexOf('UPDATE') === 0 || k.indexOf('DELETE') === 0) return { changes: db.getRowsModified(), lastId: 0 };
      return { changes: 0, lastId: 0 };
    }
    function rows(sql, args) {
      var st = db.prepare(sql), out = [];
      st.bind(args || []);
      while (st.step()) out.push(st.getAsObject());
      st.free();
      return out;
    }
    /** Writes the library to the browser's storage shortly after a change (and when the page is hidden). */
    // the whole database is written each time (tens of MB in a big library): after 4 quiet seconds, at least every 30
    // seconds while changes go on, and at once when the page is hidden or closed
    var firstUnsaved = 0;
    function saveSoon() {
      if (saveTimer) root.clearTimeout(saveTimer);
      if (!firstUnsaved) firstUnsaved = Date.now();
      saveTimer = root.setTimeout(saveNow, Date.now() - firstUnsaved > 30000 ? 0 : 4000);
    }
    function saveNow() {
      if (saveTimer) { root.clearTimeout(saveTimer); saveTimer = null; }
      firstUnsaved = 0;
      if (readOnly) return Promise.resolve(false);
      var p;
      try { p = idbPut(DB_KEY, db.export().buffer); } catch (e) { p = Promise.resolve(false); }
      return p.then(function (done) {
        if (done) { if (saveFails) banner(''); saveFails = 0; return true; }
        // say so (once), and try again a little later
        if (!saveFails++) banner('Tesseract could not save your library in this browser (storage full or blocked). Back it up from Library tools; it tries again.');
        if (saveFails < 6) saveTimer = root.setTimeout(saveNow, 5000 * saveFails);
        return false;
      });
    }
    doc.addEventListener('visibilitychange', function () { if (doc.hidden && saveTimer) saveNow(); });
    root.addEventListener('pagehide', function () { if (saveTimer) saveNow(); });

    function push(ev) {
      events.push(ev);
      if (root.__tessPoke) { try { root.__tessPoke(); } catch (e) { /* not ready */ } }
    }

    // ---- web requests
    function request(id, method, url, accept, key, body, ai) {
      var headers = {};
      if (accept) headers.Accept = accept;
      if (ai && key) {
        var host = new URL(url).hostname;
        if (/(^|\.)googleapis\.com$/i.test(host)) headers['x-goog-api-key'] = key;
        else if (/^api\.anthropic\.com$/i.test(host)) {
          // Anthropic's Messages API, called from this browser with the owner's own key (which never leaves their devices)
          headers['x-api-key'] = key;
          headers['anthropic-version'] = '2023-06-01';
          headers['anthropic-dangerous-direct-browser-access'] = 'true';
          if (body && body.indexOf('"fallbacks"') >= 0) headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
        }
        else headers.Authorization = 'Bearer ' + key;
      }
      if (method === 'POST') headers['Content-Type'] = 'application/json';
      fetch(url, { method: method, headers: headers, body: method === 'POST' ? body : undefined })
        .then(function (r) { return r.text().then(function (t) { push({ type: 'http', id: id, status: r.status, body: t }); }); })
        .catch(function (e) { push({ type: 'http', id: id, status: 0, error: 'The address could not be reached from this browser (' + (e && e.message || 'blocked') + ').' }); });
    }

    // ---- the Tesseract network (as Cloud.java)
    var CLOUD_PATHS = ['auth/v1/otp', 'rest/v1/rpc/', 'rest/v1/follows', 'rest/v1/blocks', 'functions/v1/tesseract', 'functions/v1/endorse'];
    function cloudState() {
      return { configured: !!(cloudCfg.url && cloudCfg.key), signedIn: !!lsGet('cloud_refresh'), email: lsGet('cloud_email'), user: lsGet('cloud_user'), lastEmail: lsGet('cloud_last_email') };
    }
    function storeSession(s) {
      lsSet('cloud_access', s.access_token || '');
      lsSet('cloud_refresh', s.refresh_token || '');
      lsSet('cloud_expires', Date.now() + (s.expires_in || 3600) * 1000);
      if (s.user) { lsSet('cloud_email', s.user.email || ''); lsSet('cloud_user', s.user.id || ''); lsSet('cloud_last_email', s.user.email || ''); }
    }
    function clearSession() { ['cloud_access', 'cloud_refresh', 'cloud_expires', 'cloud_email', 'cloud_user', 'cloud_since'].forEach(function (k) { lsSet(k, ''); }); }
    function http(method, url, bearer, body, prefer) {
      var h = { apikey: cloudCfg.key, Authorization: 'Bearer ' + (bearer || cloudCfg.key), Accept: 'application/json' };
      if (prefer) h.Prefer = prefer;
      if (body !== null && body !== undefined) h['Content-Type'] = 'application/json';
      return fetch(url, { method: method, headers: h, body: body === null || body === undefined ? undefined : body })
        .then(function (r) { return r.text().then(function (t) { return { status: r.status, body: t }; }); })
        .catch(function () { return { status: 0, body: '{"error":"network","message":"The Tesseract network could not be reached."}' }; });
    }
    var refreshing = null;
    function accessToken(force) {
      var refresh = lsGet('cloud_refresh');
      if (!refresh) return Promise.resolve(null);
      var access = lsGet('cloud_access');
      if (!force && access && Number(lsGet('cloud_expires')) - 60000 > Date.now()) return Promise.resolve(access);
      if (refreshing) return refreshing;
      refreshing = http('POST', cloudCfg.url + '/auth/v1/token?grant_type=refresh_token', null, JSON.stringify({ refresh_token: refresh })).then(function (r) {
        refreshing = null;
        if (r.status === 200) { try { storeSession(JSON.parse(r.body)); return lsGet('cloud_access'); } catch (e) { return null; } }
        if (r.status === 400 || r.status === 401 || r.status === 403) clearSession();
        return null;
      });
      return refreshing;
    }
    function cloudCall(method, path, body, auth) {
      if (!cloudCfg.url || !cloudCfg.key) return Promise.resolve({ status: 0, body: '{"error":"setup","message":"The Tesseract network is not set up in this version."}' });
      if (!path || path.indexOf('..') >= 0 || !CLOUD_PATHS.some(function (p) { return path.indexOf(p) === 0; })) return Promise.resolve({ status: 0, body: '{"error":"path","message":"Not allowed"}' });
      if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') method = 'POST';
      var prefer = method === 'POST' && path.indexOf('rest/v1/') === 0 && path.indexOf('rest/v1/rpc/') !== 0 ? 'resolution=ignore-duplicates,return=minimal' : null;
      function go(token) { return http(method, cloudCfg.url + '/' + path, token, body, prefer); }
      if (!auth) return go(null);
      return accessToken(false).then(function (token) {
        if (!token) return { status: 401, body: '{"error":"signin","message":"Sign in again."}' };
        return go(token).then(function (r) {
          if (r.status !== 401) return r;
          return accessToken(true).then(function (t2) { return t2 ? go(t2) : { status: 401, body: '{"error":"signin","message":"Sign in again."}' }; });
        });
      });
    }

    // ---- new papers from what you follow (as Feed.java)
    var BASELINE = 30 * 24 * 3600 * 1000, MIN_GAP = 6 * 3600 * 1000;   // a follow is asked again after six hours; refresh asks all
    var OA_FIELDS = 'id,doi,display_name,publication_year,publication_date,type,authorships,primary_location,biblio,ids,abstract_inverted_index,best_oa_location,open_access,is_retracted';
    /** The reading logic (js/logic.js, as Logic.java on the phone): plan.all brings every paper, else plan.rule decides. */
    function wanted(plan, text) { return plan.all || plan.rule.matches(text); }
    // papers found for follows set to notify: shown as a notification of the browser when the check is done
    var notes = [];
    function noteOf(plan, f, title, journal, text) {
      if (!plan.notify) return null;
      return { follow: f.label || '', title: title || '', journal: journal || '', words: plan.all ? [] : plan.rule.words(text) };
    }
    function dismissedKey(key) {
      try { return rows('SELECT 1 FROM dismissed WHERE key = ? LIMIT 1', [key]).length > 0; } catch (e) { return false; }
    }
    function inLibrary(key) {
      try {
        if (key.indexOf('doi:') === 0) return rows('SELECT 1 FROM refs WHERE doi_key = ? LIMIT 1', [key.slice(4)]).length > 0;
        if (key.indexOf('pmid:') === 0) return rows('SELECT 1 FROM refs WHERE pmid = ? LIMIT 1', [key.slice(5)]).length > 0;
      } catch (e) { /* no refs table yet */ }
      return false;
    }
    function isOld(date, now) {
      var d = String(date || '');
      d = d.length >= 10 ? d.slice(0, 10) : (d.length === 4 ? d + '-01-01' : '');
      var t = d ? Date.parse(d) : NaN;
      return isNaN(t) || now - t > BASELINE;
    }
    // first: older papers come in as already seen (shown, not counted as new); countShown: count every paper shown
    function store(follow, key, kindName, raw, date, first, now, want, countShown, note) {
      // as Feed.java: 5 not wanted by the keywords, 2 removed by you, 4 in the Personal library (shown, marked)
      var state = !want ? 5 : dismissedKey(key) ? 2 : inLibrary(key) ? 4 : (first && isOld(date, now) ? 1 : 0);
      var had = rows('SELECT 1 FROM feed WHERE follow_id = ? AND key = ?', [follow, key]).length > 0;
      if (had) return 0;
      db.run('INSERT OR IGNORE INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, ?)', [follow, key, kindName, raw, date || '', now, state]);
      if (state === 0 && note && !first && !countShown) notes.push(note);
      return countShown ? (state !== 2 && state !== 5 ? 1 : 0) : (state === 0 ? 1 : 0);
    }
    var quota = false;   // OpenAlex refused: the day's allowance is used up
    function getJson(url) { return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { if (r.status === 429 && /openalex/.test(url)) quota = true; if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
    // the first time: the newest 100; later: everything since the last check; before: 100 older than that date
    function openalex(f, plan, first, now, before) {
      var query = f.q_openalex, senior = /;senior$/.test(query);
      if (senior) query = query.replace(/;senior$/, '');
      var author = query.indexOf('filter=author.id:') === 0 ? query.slice('filter=author.id:'.length) : '';
      var filter = before ? 'to_publication_date:' + before
        : first ? '' : 'from_publication_date:' + new Date(Number(f.checked) - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      var rest = '';
      if (query.indexOf('filter=') === 0) filter = query.slice(7) + (filter ? ',' + filter : ''); else rest = '&' + query;
      var search = rest.indexOf('&search=') === 0 ? '' : plan.search;
      var key = rows("SELECT v FROM meta WHERE k = 'openalex_key'").map(function (r) { return r.v; })[0] || '';
      var url = 'https://api.openalex.org/works?per-page=100&sort=publication_date:desc&select=' + OA_FIELDS + (filter ? '&filter=' + filter : '') + rest +
        (search ? '&search=' + encodeURIComponent(search) : '') + (key ? '&api_key=' + encodeURIComponent(key) : '');
      return getJson(url).then(function (j) {
        var added = 0;
        db.run('BEGIN');
        try {
        (j.results || []).forEach(function (o) {
          // a review or an author response published with its own DOI is not a paper: it never comes
          if (root.TESS.logic.reviewPiece(o.display_name, o.type, o.doi)) return;
          var doi = String(o.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//, '').toLowerCase();
          var id = String(o.id || '').replace(/^.*\//, '');
          // the abstract in its own word order, so keywords of several words are found in it too
          var text = (o.display_name || '') + ' ' + root.TESS.logic.abstractText(o.abstract_inverted_index);
          // ";senior": only papers where they are the first or last author, or marked corresponding
          var seniorOk = !senior || (o.authorships || []).some(function (a) {
            var aid = String((a.author && a.author.id) || '').replace(/^.*\//, '');
            return aid.toLowerCase() === author.toLowerCase() && (a.author_position === 'first' || a.author_position === 'last' || a.is_corresponding);
          });
          var want = wanted(plan, text) && seniorOk;
          var src = (o.primary_location && o.primary_location.source) || {};
          added += store(f.id, doi ? 'doi:' + doi : 'oa:' + id, 'openalex', compact(o, text.slice((o.display_name || '').length).trim()), o.publication_date || '', first || !!before, now, want, !!before,
            want ? noteOf(plan, f, o.display_name, src.display_name, text) : null);
        });
        db.run('COMMIT');
        } catch (e) { try { db.run('ROLLBACK'); } catch (e2) { /* nothing open */ } throw e; }
        return added;
      });
    }
    /** The parts of an OpenAlex work the app shows (as Feed.java's compact), the abstract as plain text. */
    function compact(o, abstractText) {
      var src = (o.primary_location && o.primary_location.source) || null, ids = o.ids || {};
      var w = { id: o.id, doi: o.doi, display_name: o.display_name, publication_year: o.publication_year, publication_date: o.publication_date,
        type: o.type, biblio: o.biblio, is_retracted: o.is_retracted,
        authorships: (o.authorships || []).filter(function (a) { return a && a.author; }).map(function (a) {
          return { author: { id: a.author.id || '', display_name: a.author.display_name || '' }, author_position: a.author_position || '', is_corresponding: !!a.is_corresponding };
        }) };
      if (src) w.primary_location = { source: { id: src.id || '', display_name: src.display_name || '' } };
      if (ids.pmid || ids.pmcid) w.ids = { pmid: ids.pmid || '', pmcid: ids.pmcid || '' };
      if (o.best_oa_location && o.best_oa_location.pdf_url) w.best_oa_location = { pdf_url: o.best_oa_location.pdf_url };
      if (o.open_access) w.open_access = { is_oa: !!o.open_access.is_oa };
      if (abstractText) w.abstract = abstractText;
      return JSON.stringify(w);
    }
    function epmc(f, plan, first, now) {
      var url = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=25&sort=' + encodeURIComponent('P_PDATE_D desc') + '&query=' + encodeURIComponent(f.q_epmc);
      return getJson(url).then(function (j) {
        var added = 0;
        ((j.resultList || {}).result || []).forEach(function (o) {
          if (root.TESS.logic.reviewPiece(o.title, '', o.doi)) return;   // a review, not a paper
          var doi = String(o.doi || '').toLowerCase(), pmid = o.pmid || '';
          var key = doi ? 'doi:' + doi : pmid ? 'pmid:' + pmid : 'id:' + (o.source || '') + (o.id || '');
          var text = (o.title || '') + ' ' + (o.abstractText || ''), want = wanted(plan, text);
          added += store(f.id, key, 'epmc', JSON.stringify(o), o.firstPublicationDate || o.pubYear || '', first, now, want, false,
            want ? noteOf(plan, f, o.title, ((o.journalInfo || {}).journal || {}).title, text) : null);
        });
        return added;
      });
    }
    function arxiv(f, plan, first, now) {
      return fetch('https://export.arxiv.org/api/query?max_results=25&sortBy=submittedDate&sortOrder=descending&search_query=' + f.q_arxiv)
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (xml) {
          var added = 0;
          (xml.match(/<entry>[\s\S]*?<\/entry>/g) || []).forEach(function (entry) {
            var id = /<id>\s*https?:\/\/arxiv\.org\/abs\/([^<\s]+?)(?:v\d+)?\s*<\/id>/.exec(entry);
            if (!id) return;
            var d = /<published>\s*(\d{4}-\d{2}-\d{2})/.exec(entry);
            var text = entry.replace(/<[^>]+>/g, ' '), want = wanted(plan, text), t = /<title>([\s\S]*?)<\/title>/.exec(entry);
            added += store(f.id, 'doi:10.48550/arxiv.' + id[1].toLowerCase(), 'arxiv', entry, d ? d[1] : '', first, now, want, false,
              want ? noteOf(plan, f, t ? t[1].replace(/\s+/g, ' ').trim() : '', 'arXiv', text) : null);
          });
          return added;
        });
    }
    function metaOf(k) { try { return (rows('SELECT v FROM meta WHERE k = ?', [k])[0] || {}).v || ''; } catch (e) { return ''; } }
    /** A follow's keyword groups (folded for checking, as typed for the search), with the groups for all journals. */
    function isJournal(f) { return String(f.q_openalex || '').indexOf('filter=primary_location.source.id:') === 0; }
    function isAuthor(f) { return String(f.q_openalex || '').indexOf('filter=author.id:') === 0; }
    function listed(k, f) { return metaOf(k).indexOf(',' + f.id + ',') >= 0; }
    function concepts() { try { var c = JSON.parse(metaOf('concepts') || '[]'); return Array.isArray(c) ? c : []; } catch (e) { return []; } }
    /**
     * What a follow brings (as Feed.java's Plan): its own keyword groups and the groups for all journals or all authors,
     * each of which can be switched off (own_off, global_off); an author can be read in full (read_all), a journal never.
     */
    function planOf(f) {
      var Lg = root.TESS.logic, journal = isJournal(f), author = isAuthor(f), c = concepts();
      var plan = { all: false, skip: false, notify: !listed('notify_off', f), lines: [], search: '' };
      if (author && listed('read_all', f)) { plan.all = true; plan.rule = Lg.compile([], c); return plan; }
      var lines = [];
      if (!(journal || author) || !listed('own_off', f)) lines = lines.concat(String(f.keywords || '').split('\n'));
      if ((journal || author) && !listed('global_off', f)) lines = lines.concat(metaOf(journal ? 'journal_groups' : 'author_groups').split('\n'));
      plan.lines = lines.map(function (k) { return k.trim(); }).filter(Boolean);
      plan.rule = Lg.compile(plan.lines, c);
      // a journal or author with no keywords brings nothing; a search with none brings everything
      if (plan.rule.empty) { if (journal || author) plan.skip = true; else plan.all = true; }
      plan.search = plan.all ? '' : Lg.search(plan.lines, c);
      return plan;
    }
    /** Scrolling back: the next 100 papers before the oldest found, for every follow read through OpenAlex. */
    var moreRunning = false;
    function feedMore() {
      if (moreRunning) return;
      moreRunning = true;
      var now = Date.now(), added = 0, list = [];
      try { list = rows("SELECT f.id, f.q_openalex, f.keywords, f.checked, (SELECT MIN(pubdate) FROM feed WHERE follow_id = f.id AND pubdate <> '') AS oldest FROM follows f WHERE f.q_openalex <> ''"); } catch (e) { list = []; }
      var chain = Promise.resolve();
      list.forEach(function (f) {
        var plan = planOf(f);
        if (!f.oldest || String(f.oldest).length < 10 || plan.skip) return;
        plan.notify = false;
        chain = chain.then(function () { return openalex(f, plan, false, now, String(f.oldest).slice(0, 10)).then(function (n) { added += n; }, function () {}); });
      });
      quota = false;
      chain.then(function () { moreRunning = false; saveSoon(); push(quota ? { type: 'feedmore', added: added, quota: true } : { type: 'feedmore', added: added }); });
    }
    /** Browser notifications for papers of follows set to notify (only while the page is open, and when allowed). */
    function notifyPapers(list) {
      if (!list.length || !root.Notification || root.Notification.permission !== 'granted') return;
      // through the service worker where there is one (the only way an installed iPhone app shows them), else directly
      function show(title, opts) {
        var sw = nav.serviceWorker;
        if (sw && sw.controller) { sw.ready.then(function (reg) { return reg.showNotification(title, opts); }).catch(function () { /* refused */ }); return; }
        try { new root.Notification(title, opts); } catch (e) { /* refused */ }
      }
      var by = {};
      list.forEach(function (n) { (by[n.follow] = by[n.follow] || []).push(n); });
      Object.keys(by).forEach(function (k) {
        var l = by[k];
        if (l.length > 3) { show(l.length + ' new papers: ' + k, { body: '\u201c' + l[0].title + '\u201d and more', tag: 'follow:' + k }); return; }
        l.forEach(function (n) {
          show(k, { body: 'Paper published \u201c' + n.title + '\u201d' + (n.journal ? ' in ' + n.journal : '') + (n.words.length ? ', keywords ' + n.words.join(', ') : ''), tag: 'paper:' + n.title });
        });
      });
    }
    var feedRunning = false;
    function checkFeed(force) {
      if (feedRunning) return;
      feedRunning = true;
      var now = Date.now(), added = 0, failed = false, list = [];
      quota = false;
      try {
        list = rows('SELECT f.id, f.label, f.q_epmc, f.q_arxiv, f.checked, f.q_openalex, f.keywords, (SELECT COUNT(*) FROM feed WHERE follow_id = f.id AND state IN (0, 1)) AS showing FROM follows f');
      } catch (e) { list = []; }
      var chain = Promise.resolve();
      function meta(k) { try { return (rows('SELECT v FROM meta WHERE k = ?', [k])[0] || {}).v || ''; } catch (e) { return ''; } }
      list.forEach(function (f) {
        if (!force && now - Number(f.checked) < MIN_GAP) return;
        var first = Number(f.checked) === 0 || Number(f.showing) === 0;   // the first time, or nothing to show yet: the newest 100
        var plan = planOf(f);
        chain = chain.then(function () {
          var okAll = true, jobs = [];
          if (f.q_openalex && !plan.skip) jobs.push(openalex(f, plan, first, now).then(function (n) { added += n; }, function () { okAll = false; }));
          if (f.q_epmc && !plan.skip) jobs.push(epmc(f, plan, first, now).then(function (n) { added += n; }, function () { okAll = false; }));
          if (f.q_arxiv && !plan.skip) jobs.push(arxiv(f, plan, first, now).then(function (n) { added += n; }, function () { okAll = false; }));
          return Promise.all(jobs).then(function () {
            if (okAll || first) db.run('UPDATE follows SET checked = ? WHERE id = ?', [now, f.id]);
            if (!okAll) failed = true;
          });
        });
      });
      notes = [];
      chain.then(function () {
        feedRunning = false;
        saveSoon();
        notifyPapers(notes.splice(0));
        var ev = failed ? { type: 'feed', added: added, error: true } : { type: 'feed', added: added };
        if (quota) ev.quota = true;
        push(ev);
      });
    }

    var api = {
      web: true,
      // ---- the database
      dbQuery: function (sql, argsJson) { try { return ok({ rows: rows(sql, JSON.parse(argsJson || '[]')) }); } catch (e) { return fail(e); } },
      dbExec: function (sql, argsJson) { try { var r = run(sql, JSON.parse(argsJson || '[]')); saveSoon(); return ok(r); } catch (e) { return fail(e); } },
      dbBatch: function (json) {
        var stmts = JSON.parse(json);
        db.run('BEGIN');
        try {
          var results = stmts.map(function (s) { return run(s.sql, s.args); });
          db.run('COMMIT');
          saveSoon();
          return ok({ results: results });
        } catch (e) { db.run('ROLLBACK'); return fail(e); }
      },
      takeEvents: function () { var e = events; events = []; return JSON.stringify(e); },
      info: function () {
        var night = true;
        try { night = !root.matchMedia('(prefers-color-scheme: light)').matches; } catch (e) { /* dark */ }
        return ok({ version: VERSION, versionCode: 0, sdk: 0, night: night, debug: false, web: true, ios: IOS, standalone: STANDALONE, readOnly: readOnly });
      },
      setChrome: function (colour) { var m = doc.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', colour); },
      toast: function () { /* the page shows its own */ },

      // ---- files: no PDFs are kept on the web
      pickImport: function () {
        // an iPhone greys out files whose type it does not know (.ris, .nbib): there every file can be picked
        pickFile(IOS ? '' : '.bib,.ris,.nbib,.enw,.txt,.json,.xml,text/*', function (f) {
          f.text().then(function (t) { push({ type: 'text', name: f.name, text: t }); });
        });
      },
      pickPdf: function () { push({ type: 'error', message: 'PDFs are not kept in the web version. Find PDF opens the free copy online.' }); },
      pickRestore: function () {
        pickFile(IOS ? '' : '.zip,.json,application/zip,application/json', function (f) {
          f.arrayBuffer().then(function (buf) {
            return /\.zip$/i.test(f.name) ? jsonFromZip(buf) : new TextDecoder().decode(buf);
          }).then(function (json) { push({ type: 'restore', ok: true, json: json }); }, function (e) { push({ type: 'restore', ok: false, message: e.message }); });
        });
      },
      openPdf: function () { return fail(new Error('PDFs are not kept in the web version.')); },
      sharePdf: function () { return fail(new Error('PDFs are not kept in the web version.')); },
      deleteFile: function () { return ok({ ok: true }); },
      listFiles: function () { return ok({ files: [] }); },
      shareText: function (subject, text) {
        if (root.navigator.share) root.navigator.share({ title: subject, text: text }).catch(function () { /* cancelled */ });
        else api.copyText(text);
      },
      copyText: function (text) { try { root.navigator.clipboard.writeText(text); } catch (e) { /* not allowed */ } },
      saveText: function (name, mime, text) { download(name, mime, text); push({ type: 'saved', ok: true, name: name }); },
      backup: function (name, json) {
        download(String(name).replace(/\.zip$/, '.json'), 'application/json', json);
        push({ type: 'saved', ok: true, what: 'backup', pdfs: 0 });
      },
      saveProfile: function (name, json) {
        zipOne('library.json', json).then(function (blob) {
          download(name, 'application/zip', blob);
          push({ type: 'saved', ok: true, what: 'profile', name: name });
        }, function () { push({ type: 'saved', ok: false, what: 'profile', message: 'The profile could not be saved.' }); });
      },
      openUrl: function (url) { root.open(url, '_blank', 'noopener'); },

      // ---- lookups and AI services
      httpGet: function (id, url, accept) { request(id, 'GET', url, accept, null, null, false); },
      aiPost: function (id, url, key, body) { request(id, 'POST', url, 'application/json', key, body || '', true); },
      aiGet: function (id, url, key) { request(id, 'GET', url, 'application/json', key, null, true); },
      aiPostPdf: function () { return fail(new Error('missing')); },
      secretGet: function (name) { return ok({ value: lsGet('s_' + name) }); },
      secretSet: function (name, value) { lsSet('s_' + name, value); },
      pdfText: function () { return ok({ text: '' }); },

      // ---- PDFs: opened online instead of downloaded
      downloadPdf: function (token, urlsJson) {
        var urls = [];
        try { urls = JSON.parse(urlsJson); } catch (e) { urls = []; }
        if (urls[0]) root.open(urls[0], '_blank', 'noopener');
        push({ type: 'download', token: token, ok: false, message: 'Opened online.' });
      },
      fetchInBrowser: function (token, url) { root.open(url, '_blank', 'noopener'); push({ type: 'download', token: token, ok: false, message: 'Opened online.' }); },
      // a folder of PDFs (Import papers): which paper each is, from the DOI in its metadata or links; the files stay put
      pickPdfFolder: function () {
        var input = doc.createElement('input');
        // a folder where the browser can pick one; an iPhone cannot, so there the PDFs themselves are picked
        input.type = 'file'; input.multiple = true; if (!IOS) input.setAttribute('webkitdirectory', ''); else input.accept = 'application/pdf,.pdf';
        input.style.display = 'none';
        input.addEventListener('change', function () {
          var all = Array.prototype.slice.call(input.files || []);
          if (input.parentNode) input.parentNode.removeChild(input);
          var pdfs = all.filter(function (f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; });
          var skipped = pdfs.filter(function (f) { return f.size > 100 * 1048576; }).length;
          pdfs = pdfs.filter(function (f) { return f.size <= 100 * 1048576; }).slice(0, 300);
          var items = [], i = 0;
          (function next() {
            if (i >= pdfs.length) { push({ type: 'folderpdfs', items: items, skipped: skipped }); return; }
            var f = pdfs[i];
            push({ type: 'folderscan', done: i, total: pdfs.length, name: f.name });
            i++;
            var head = f.slice(0, 3 * 1048576), tail = f.size > 4 * 1048576 ? f.slice(f.size - 1048576) : null;
            Promise.all([head.arrayBuffer(), tail ? tail.arrayBuffer() : Promise.resolve(new ArrayBuffer(0))]).then(function (bufs) {
              var text = new TextDecoder('latin1').decode(bufs[0]) + '\n' + new TextDecoder('latin1').decode(bufs[1]);
              var m = /(?:prism:doi|pdfx:doi|crossmark:doi|\/doi\s*\(|doi\.org\/|doi:\s*)(10\.\d{4,9}\/[^\s"<>()\]]+)/i.exec(text) || /(10\.\d{4,9}\/[^\s"<>()\]]+)/.exec(text);
              var t = /<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]{12,300})<\/rdf:li>/i.exec(text) || /\/Title\s*\(([^)]{12,300})\)/.exec(text);
              items.push({ file: '', name: f.name, size: f.size, doi: m ? m[1].replace(/[.,;]+$/, '') : '', title: t ? t[1] : '' });
              next();
            }, function () { next(); });
          })();
        });
        doc.body.appendChild(input);
        input.click();
      },
      folderInfo: function () { return ok({ label: 'your browser', custom: false, needsPermission: false }); },
      pickFolder: function () {},
      resetFolder: function () {},
      requestStorage: function () { try { root.navigator.storage.persist(); } catch (e) { /* not offered */ } },

      // ---- following
      checkFeed: function (force) { checkFeed(!!force); },
      feedMore: function () { feedMore(); },
      scheduleFeed: function () { /* checked when the page opens */ },

      // ---- photos for the profile
      takePhoto: function () { api.pickPhoto(); },
      pickPhoto: function () {
        pickFile('image/*', function (f) {
          var r = new FileReader();
          r.onload = function () { push({ type: 'photo', ok: true, data: r.result }); };
          r.readAsDataURL(f);
        });
      },
      pickImage: function () { push({ type: 'error', message: 'Reading text from a photo is only in the Android app.' }); },

      // ---- the Tesseract network
      cloudState: function () { return ok(cloudState()); },
      cloudCall: function (id, method, path, body, auth) {
        cloudCall(method, path, body === '' ? null : body, auth !== false).then(function (r) { push({ type: 'cloud', id: id, status: r.status, body: r.body }); });
      },
      cloudVerify: function (id, email, code) {
        if (!cloudCfg.url) { push({ type: 'cloud', id: id, status: 0, body: '{"error":"setup"}' }); return; }
        http('POST', cloudCfg.url + '/auth/v1/verify', null, JSON.stringify({ type: 'email', email: email, token: code })).then(function (r) {
          if (r.status !== 200) { push({ type: 'cloud', id: id, status: r.status, body: r.body }); return; }
          try {
            var s = JSON.parse(r.body);
            if (!s.refresh_token) throw new Error('session');
            storeSession(s);
            lsSet('cloud_since', '');
            push({ type: 'cloud', id: id, status: 200, body: JSON.stringify(cloudState()) });
          } catch (e) { push({ type: 'cloud', id: id, status: 500, body: '{"error":"session"}' }); }
        });
      },
      cloudPasswordSignIn: function (id, email, password) {
        if (!cloudCfg.url) { push({ type: 'cloud', id: id, status: 0, body: '{"error":"setup"}' }); return; }
        http('POST', cloudCfg.url + '/auth/v1/token?grant_type=password', null, JSON.stringify({ email: email, password: password })).then(function (r) {
          if (r.status !== 200) { push({ type: 'cloud', id: id, status: r.status, body: r.body }); return; }
          try {
            var s = JSON.parse(r.body);
            if (!s.refresh_token) throw new Error('session');
            storeSession(s);
            lsSet('cloud_since', '');
            push({ type: 'cloud', id: id, status: 200, body: JSON.stringify(cloudState()) });
          } catch (e) { push({ type: 'cloud', id: id, status: 500, body: '{"error":"session"}' }); }
        });
      },
      cloudSetPassword: function (id, password) {
        accessToken(false).then(function (token) {
          if (!token) { push({ type: 'cloud', id: id, status: 401, body: '{"error":"signin","message":"Sign in again."}' }); return; }
          http('PUT', cloudCfg.url + '/auth/v1/user', token, JSON.stringify({ password: password })).then(function (r) {
            push({ type: 'cloud', id: id, status: r.status, body: r.status === 200 ? '{}' : r.body });
          });
        });
      },
      cloudSignOut: function (id) {
        var token = lsGet('cloud_access');
        (token && cloudCfg.url ? http('POST', cloudCfg.url + '/auth/v1/logout', token, '{}') : Promise.resolve()).then(function () {
          clearSession(); lsSet('cloud_last_email', '');
          push({ type: 'cloud', id: id, status: 200, body: '{}' });
        });
      },
      cloudSchedule: function () {},
      cloudSeen: function (t) { if (t) lsSet('cloud_since', t); },
      cloudConfig: function (url, key) { cloudCfg = { url: url || '', key: key || '' }; clearSession(); }
    };
    api.__save = saveNow;
    return api;
  }

  // ---------------------------------------------------------------- start: load SQLite, the saved library and the network settings

  /**
   * Only one tab saves the library: the first to open holds a lock for as long as it is open. A second tab works on
   * what was saved but does not save, so the two cannot overwrite each other. resolve(true) when this tab is the one.
   */
  function writerLock() {
    if (!nav.locks || !nav.locks.request) return Promise.resolve(true);
    return new Promise(function (resolve) {
      nav.locks.request('tesseract-library', { ifAvailable: true }, function (lock) {
        if (!lock) { resolve(false); return null; }
        resolve(true);
        return new Promise(function () { /* held until the tab closes */ });
      }).catch(function () { resolve(true); });
    });
  }

  root.__tessBridgePromise = Promise.all([
    root.initSqlJs({ locateFile: function (f) { return 'vendor/' + f; } }),
    idbGet(DB_KEY),
    fetch('cloud.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }),
    writerLock()
  ]).then(function (got) {
    var cfg = got[2] || {}, stored = got[1], writer = got[3];
    // storage that could not be read is never saved over: the library may still be there
    var unread = !stored.ok && !stored.none;
    root.Android = create(got[0], stored.ok ? stored.value : null, { url: String(cfg.url || '').replace(/\/+$/, ''), key: cfg.key || '' }, { readOnly: unread || !writer });
    if (unread) banner('Your library could not be read from this browser\u2019s storage, so nothing is saved over it now. Reload to try again.', 'Reload', function () { root.location.reload(); });
    else if (!writer) banner('Tesseract is open in another tab: changes made here are not saved. Use that tab, or close it and reload.', 'Reload', function () { root.location.reload(); });
    else if (stored.none) banner('This browser keeps no data for Tesseract (a private window?): the library is lost when the page closes.');
    else if ((IOS || ANDROID) && !STANDALONE && !lsGet('home_hint') && !lsGet('ios_hint')) {
      // once, as a short tip above the tabs (not over the top of the page); a computer gets none
      lsSet('home_hint', '1');
      // Safari may clear a site's data after a week unused; the Home Screen app keeps it (and has its own storage)
      var keep = ' Safari may clear a website\u2019s data after a week unused; the Home Screen keeps it. Sign in there to bring your library along.';
      if (IPHONE) banner('Tip: add Tesseract to your Home Screen: tap Share, then Add to Home Screen.' + keep, null, null, true);
      else if (IOS) banner('Tip: add Tesseract to your Home Screen: tap Share at the top, then Add to Home Screen.' + keep, null, null, true);
      else if (ANDROID_PHONE) banner('Tesseract is also an Android app: it keeps your PDFs on the phone and checks for new papers every day.', 'Get the Android app', function () { root.open(APP_PAGE, '_blank', 'noopener'); }, true);
      else { addTip = banner('Tip: add Tesseract to your Home screen: open the browser\u2019s menu and tap Add to Home screen.', null, null, true); addButton(addTip); }
    }
    try { if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist(); } catch (e) { /* not offered */ }
    // new papers from what you follow, a moment after opening
    root.setTimeout(function () { try { root.Android.checkFeed(false); } catch (e) { /* nothing followed */ } }, 2500);
  });
})(window);

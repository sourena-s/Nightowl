/*
 * Nightowl on the web (an iPhone, or any browser): the same pages as the Android app, with this file standing in for the
 * native bridge (window.Android, see app/src/main/java/.../Bridge.java). Same method names and JSON contracts.
 *
 * - The library is SQLite (sql.js) kept in the browser's IndexedDB; secrets (AI keys) in localStorage.
 * - No PDFs are stored and no AI runs on the phone: Find PDF opens the free copy in a new tab.
 * - New papers from what you follow are checked when the page opens (the Android app does it daily in the background).
 * - The Nightowl network is reached directly (Supabase answers browsers).
 */
(function (root) {
  'use strict';

  var doc = root.document;
  var DB_NAME = 'nightowl', DB_STORE = 'files', DB_KEY = 'library.sqlite';
  var LS = 'nightowl.';
  var VERSION = 'web';

  // ---------------------------------------------------------------- small helpers

  function ok(o) { return JSON.stringify(o); }
  function fail(e) { return JSON.stringify({ error: String((e && e.message) || e) }); }
  function lsGet(k) { try { return root.localStorage.getItem(LS + k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { if (v === null || v === undefined || v === '') root.localStorage.removeItem(LS + k); else root.localStorage.setItem(LS + k, String(v)); } catch (e) { /* private mode */ } }

  function idb() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error('no IndexedDB')); return; }
      var req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(DB_STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(key) {
    return idb().then(function (d) {
      return new Promise(function (resolve) {
        var r = d.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { resolve(null); };
      });
    }, function () { return null; });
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
  /** For keywords: also possessives and apostrophes dropped, so "Alzheimer\u2019s" and "Alzheimer's" both match "alzheimer". */
  function foldKw(s) {
    return fold(s).replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/'s\b/g, '').replace(/'/g, '');
  }
  /** The keyword groups as an OpenAlex search: ("a" AND "b") OR ("c"). */
  function searchOf(groups) {
    return groups.map(function (g) {
      var words = g.split(',').map(function (w) { return w.trim().replace(/"/g, ''); }).filter(Boolean);
      return words.length ? '(' + words.map(function (w) { return '"' + w + '"'; }).join(' AND ') + ')' : '';
    }).filter(Boolean).join(' OR ');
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

  function download(name, mime, data) {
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

  // ---------------------------------------------------------------- the bridge

  function create(SQL, saved, cloudCfg) {
    var db = saved ? new SQL.Database(new Uint8Array(saved)) : new SQL.Database();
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
    function saveSoon() {
      if (saveTimer) root.clearTimeout(saveTimer);
      saveTimer = root.setTimeout(saveNow, 700);
    }
    function saveNow() {
      if (saveTimer) { root.clearTimeout(saveTimer); saveTimer = null; }
      try { return idbPut(DB_KEY, db.export().buffer); } catch (e) { return Promise.resolve(false); }
    }
    doc.addEventListener('visibilitychange', function () { if (doc.hidden && saveTimer) saveNow(); });
    root.addEventListener('pagehide', function () { if (saveTimer) saveNow(); });

    function push(ev) {
      events.push(ev);
      if (root.__owlPoke) { try { root.__owlPoke(); } catch (e) { /* not ready */ } }
    }

    // ---- web requests
    function request(id, method, url, accept, key, body, ai) {
      var headers = {};
      if (accept) headers.Accept = accept;
      if (ai && key) {
        if (/(^|\.)googleapis\.com$/i.test(new URL(url).hostname)) headers['x-goog-api-key'] = key;
        else headers.Authorization = 'Bearer ' + key;
      }
      if (method === 'POST') headers['Content-Type'] = 'application/json';
      fetch(url, { method: method, headers: headers, body: method === 'POST' ? body : undefined })
        .then(function (r) { return r.text().then(function (t) { push({ type: 'http', id: id, status: r.status, body: t }); }); })
        .catch(function (e) { push({ type: 'http', id: id, status: 0, error: 'The address could not be reached from this browser (' + (e && e.message || 'blocked') + ').' }); });
    }

    // ---- the Nightowl network (as Cloud.java)
    var CLOUD_PATHS = ['auth/v1/otp', 'rest/v1/rpc/', 'rest/v1/follows', 'rest/v1/blocks', 'functions/v1/nightowl', 'functions/v1/pilot'];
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
        .catch(function () { return { status: 0, body: '{"error":"network","message":"The Nightowl network could not be reached."}' }; });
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
      if (!cloudCfg.url || !cloudCfg.key) return Promise.resolve({ status: 0, body: '{"error":"setup","message":"The Nightowl network is not set up in this version."}' });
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
    var BASELINE = 30 * 24 * 3600 * 1000, MIN_GAP = 20 * 3600 * 1000;
    var OA_FIELDS = 'id,doi,display_name,publication_year,publication_date,type,authorships,primary_location,biblio,ids,abstract_inverted_index,best_oa_location,open_access';
    /** Each keyword line is a group: words separated by commas must all appear; any one group is enough. */
    function matches(text, kw) {
      if (!kw.length) return true;
      var t = foldKw(text);
      return kw.some(function (k) {
        var words = k.split(',').map(function (w) { return w.trim(); }).filter(Boolean);
        return words.length && words.every(function (w) { return t.indexOf(w) >= 0; });
      });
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
    function store(follow, key, kindName, raw, date, first, now, wanted, countShown) {
      var state = (!wanted || inLibrary(key)) ? 2 : (first && isOld(date, now) ? 1 : 0);
      var had = rows('SELECT 1 FROM feed WHERE follow_id = ? AND key = ?', [follow, key]).length > 0;
      if (had) return 0;
      db.run('INSERT OR IGNORE INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, ?)', [follow, key, kindName, raw, date || '', now, state]);
      return countShown ? (state !== 2 ? 1 : 0) : (state === 0 ? 1 : 0);
    }
    var quota = false;   // OpenAlex refused: the day's allowance is used up
    function getJson(url) { return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { if (r.status === 429 && /openalex/.test(url)) quota = true; if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
    // the first time: the newest 100; later: everything since the last check; before: 100 older than that date
    function openalex(f, kw, first, now, raw, before) {
      var query = f.q_openalex, senior = /;senior$/.test(query);
      if (senior) query = query.replace(/;senior$/, '');
      var author = query.indexOf('filter=author.id:') === 0 ? query.slice('filter=author.id:'.length) : '';
      var filter = before ? 'to_publication_date:' + before
        : first ? '' : 'from_publication_date:' + new Date(Number(f.checked) - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      var rest = '';
      if (query.indexOf('filter=') === 0) filter = query.slice(7) + (filter ? ',' + filter : ''); else rest = '&' + query;
      var search = rest.indexOf('&search=') === 0 ? '' : searchOf(raw || []);
      var key = rows("SELECT v FROM meta WHERE k = 'openalex_key'").map(function (r) { return r.v; })[0] || '';
      var url = 'https://api.openalex.org/works?per-page=100&sort=publication_date:desc&select=' + OA_FIELDS + (filter ? '&filter=' + filter : '') + rest +
        (search ? '&search=' + encodeURIComponent(search) : '') + (key ? '&api_key=' + encodeURIComponent(key) : '');
      return getJson(url).then(function (j) {
        var added = 0;
        (j.results || []).forEach(function (o) {
          var doi = String(o.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//, '').toLowerCase();
          var id = String(o.id || '').replace(/^.*\//, '');
          var text = (o.display_name || '') + ' ' + Object.keys(o.abstract_inverted_index || {}).join(' ');
          var seniorOk = !senior || (o.authorships || []).some(function (a) {
            var aid = String((a.author && a.author.id) || '').replace(/^.*\//, '');
            return aid.toLowerCase() === author.toLowerCase() && (a.author_position === 'last' || a.is_corresponding);
          });
          added += store(f.id, doi ? 'doi:' + doi : 'oa:' + id, 'openalex', JSON.stringify(o), o.publication_date || '', first || !!before, now, matches(text, kw) && seniorOk, !!before);
        });
        return added;
      });
    }
    function epmc(f, kw, first, now) {
      var url = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=25&sort=' + encodeURIComponent('P_PDATE_D desc') + '&query=' + encodeURIComponent(f.q_epmc);
      return getJson(url).then(function (j) {
        var added = 0;
        ((j.resultList || {}).result || []).forEach(function (o) {
          var doi = String(o.doi || '').toLowerCase(), pmid = o.pmid || '';
          var key = doi ? 'doi:' + doi : pmid ? 'pmid:' + pmid : 'id:' + (o.source || '') + (o.id || '');
          added += store(f.id, key, 'epmc', JSON.stringify(o), o.firstPublicationDate || o.pubYear || '', first, now, matches((o.title || '') + ' ' + (o.abstractText || ''), kw));
        });
        return added;
      });
    }
    function arxiv(f, kw, first, now) {
      return fetch('https://export.arxiv.org/api/query?max_results=25&sortBy=submittedDate&sortOrder=descending&search_query=' + f.q_arxiv)
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (xml) {
          var added = 0;
          (xml.match(/<entry>[\s\S]*?<\/entry>/g) || []).forEach(function (entry) {
            var id = /<id>\s*https?:\/\/arxiv\.org\/abs\/([^<\s]+?)(?:v\d+)?\s*<\/id>/.exec(entry);
            if (!id) return;
            var d = /<published>\s*(\d{4}-\d{2}-\d{2})/.exec(entry);
            added += store(f.id, 'doi:10.48550/arxiv.' + id[1].toLowerCase(), 'arxiv', entry, d ? d[1] : '', first, now, matches(entry.replace(/<[^>]+>/g, ' '), kw));
          });
          return added;
        });
    }
    function metaOf(k) { try { return (rows('SELECT v FROM meta WHERE k = ?', [k])[0] || {}).v || ''; } catch (e) { return ''; } }
    /** A follow's keyword groups (folded for checking, as typed for the search), with the groups for all journals. */
    function isJournal(f) { return String(f.q_openalex || '').indexOf('filter=primary_location.source.id:') === 0; }
    function isAuthor(f) { return String(f.q_openalex || '').indexOf('filter=author.id:') === 0; }
    function readsAll(f) { return (isJournal(f) || isAuthor(f)) && metaOf('read_all').indexOf(',' + f.id + ',') >= 0; }
    /** Nothing to bring: a journal or author not read in full, with no keyword groups at all. */
    function nothingWanted(f) { return (isJournal(f) || isAuthor(f)) && !readsAll(f) && !groupsOf(f).kw.length; }
    function groupsOf(f) {
      if (readsAll(f)) return { kw: [], raw: [] };
      var lines = String(f.keywords || '').split('\n');
      if (isJournal(f)) lines = lines.concat(metaOf('journal_groups').split('\n'));
      if (isAuthor(f)) lines = lines.concat(metaOf('author_groups').split('\n'));
      lines = lines.map(function (k) { return k.trim(); }).filter(Boolean);
      return { kw: lines.map(function (k) { return foldKw(k).trim(); }), raw: lines.map(function (k) { return k.toLowerCase().replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'"); }) };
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
        if (!f.oldest || String(f.oldest).length < 10 || nothingWanted(f)) return;
        var g = groupsOf(f);
        chain = chain.then(function () { return openalex(f, g.kw, false, now, g.raw, String(f.oldest).slice(0, 10)).then(function (n) { added += n; }, function () {}); });
      });
      quota = false;
      chain.then(function () { moreRunning = false; saveSoon(); push(quota ? { type: 'feedmore', added: added, quota: true } : { type: 'feedmore', added: added }); });
    }
    var feedRunning = false;
    function checkFeed(force) {
      if (feedRunning) return;
      feedRunning = true;
      var now = Date.now(), added = 0, failed = false, list = [];
      quota = false;
      try {
        db.run('UPDATE feed SET state = 1 WHERE state = 3');   // shown now, as already seen
        list = rows('SELECT f.id, f.q_epmc, f.q_arxiv, f.checked, f.q_openalex, f.keywords, (SELECT COUNT(*) FROM feed WHERE follow_id = f.id AND state IN (0, 1)) AS showing FROM follows f');
      } catch (e) { list = []; }
      var chain = Promise.resolve();
      function meta(k) { try { return (rows('SELECT v FROM meta WHERE k = ?', [k])[0] || {}).v || ''; } catch (e) { return ''; } }
      list.forEach(function (f) {
        if (!force && now - Number(f.checked) < MIN_GAP) return;
        var first = Number(f.checked) === 0 || Number(f.showing) === 0;   // the first time, or nothing to show yet: the newest 100
        var g = groupsOf(f);
        var kw = g.kw;
        chain = chain.then(function () {
          var okAll = true, jobs = [];
          if (f.q_openalex && !nothingWanted(f)) jobs.push(openalex(f, kw, first, now, g.raw).then(function (n) { added += n; }, function () { okAll = false; }));
          if (f.q_epmc) jobs.push(epmc(f, kw, first, now).then(function (n) { added += n; }, function () { okAll = false; }));
          if (f.q_arxiv) jobs.push(arxiv(f, kw, first, now).then(function (n) { added += n; }, function () { okAll = false; }));
          return Promise.all(jobs).then(function () {
            if (okAll || first) db.run('UPDATE follows SET checked = ? WHERE id = ?', [now, f.id]);
            if (!okAll) failed = true;
          });
        });
      });
      chain.then(function () {
        feedRunning = false;
        saveSoon();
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
        return ok({ version: VERSION, versionCode: 0, sdk: 0, night: night, debug: false, web: true });
      },
      setChrome: function (colour) { var m = doc.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', colour); },
      toast: function () { /* the page shows its own */ },

      // ---- files: no PDFs are kept on the web
      pickImport: function () {
        pickFile('.bib,.ris,.nbib,.enw,.txt,.json,.xml,text/*', function (f) {
          f.text().then(function (t) { push({ type: 'text', name: f.name, text: t }); });
        });
      },
      pickPdf: function () { push({ type: 'error', message: 'PDFs are not kept in the web version. Find PDF opens the free copy online.' }); },
      pickRestore: function () {
        pickFile('.zip,.json,application/zip,application/json', function (f) {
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
      openUrl: function (url) { root.open(url, '_blank', 'noopener'); },
      pickLibraryCopy: undefined,   // the Android copy in Documents: not on the web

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
        input.type = 'file'; input.multiple = true; input.setAttribute('webkitdirectory', ''); input.style.display = 'none';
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

      // ---- AI on the phone: not on the web
      localAiStatus: function () { return ok({ supported: false, models: [], ramGb: 0, freeBytes: 0, folder: '', canFind: false, token: false }); },
      localAiDownload: function () {}, localAiFindFolder: function () {}, localAiAdd: function () {}, localAiCancel: function () {},
      localAiDelete: function () { return ok({ ok: true }); },
      localAiRun: function (id) { push({ type: 'localai', id: id, error: 'AI on the phone is only in the Android app.' }); },

      // ---- the Nightowl network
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

  root.__owlBridgePromise = Promise.all([
    root.initSqlJs({ locateFile: function (f) { return 'vendor/' + f; } }),
    idbGet(DB_KEY),
    fetch('cloud.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
  ]).then(function (got) {
    var cfg = got[2] || {};
    root.Android = create(got[0], got[1], { url: String(cfg.url || '').replace(/\/+$/, ''), key: cfg.key || '' });
    try { if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist(); } catch (e) { /* not offered */ }
    // new papers from what you follow, a moment after opening
    root.setTimeout(function () { try { root.Android.checkFeed(false); } catch (e) { /* nothing followed */ } }, 2500);
  });
})(window);

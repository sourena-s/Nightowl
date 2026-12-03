/*
 * Test double for the native bridge (window.Android). Same method names and JSON contracts as
 * app/src/main/java/.../Bridge.java, backed by sql.js (real SQLite compiled to JS) so the app's SQL is exercised for real.
 * Used by the Node tests and injected into the browser for UI tests. Not shipped in the APK.
 */
(function (root) {
  'use strict';

  function createMockBridge(SQL, options) {
    options = options || {};
    var db = new SQL.Database();
    var events = [];
    var files = {};      // name -> { size, modified }
    var calls = [];      // [method, args...] for assertions
    var http = options.http || {};   // url -> { status, body }
    var secrets = {};
    var folder = { label: 'Download/Nightowl', custom: false, needsPermission: false };

    function ok(o) { return JSON.stringify(o); }
    function fail(e) { return JSON.stringify({ error: String((e && e.message) || e) }); }
    function kind(sql) { return String(sql).replace(/^\s+/, '').slice(0, 7).toUpperCase(); }

    function run(sql, args) {
      db.run(sql, args || []);
      var k = kind(sql);
      if (k.indexOf('INSERT') === 0 || k.indexOf('REPLACE') === 0) {
        return { changes: 1, lastId: db.exec('SELECT last_insert_rowid()')[0].values[0][0] };
      }
      if (k.indexOf('UPDATE') === 0 || k.indexOf('DELETE') === 0) return { changes: db.getRowsModified(), lastId: 0 };
      return { changes: 0, lastId: 0 };
    }

    function push(ev) {
      events.push(ev);
      if (root.__owlPoke) { try { root.__owlPoke(); } catch (e) { /* app not ready */ } }
    }

    var api = {
      dbQuery: function (sql, argsJson) {
        try {
          var stmt = db.prepare(sql);
          stmt.bind(JSON.parse(argsJson || '[]'));
          var rows = [];
          while (stmt.step()) rows.push(stmt.getAsObject());
          stmt.free();
          return ok({ rows: rows });
        } catch (e) { return fail(e); }
      },
      dbExec: function (sql, argsJson) {
        try { return ok(run(sql, JSON.parse(argsJson || '[]'))); } catch (e) { return fail(e); }
      },
      dbBatch: function (json) {
        var stmts = JSON.parse(json);
        db.run('BEGIN');
        try {
          var results = stmts.map(function (s) { return run(s.sql, s.args); });
          db.run('COMMIT');
          return ok({ results: results });
        } catch (e) {
          db.run('ROLLBACK');
          return fail(e);
        }
      },
      takeEvents: function () { var e = events; events = []; return JSON.stringify(e); },
      info: function () {
        return ok({ version: '1.0.0-test', versionCode: 1, sdk: 34, night: !!options.night, debug: true });
      },
      setChrome: function (color, dark) { calls.push(['setChrome', color, dark]); },
      pickImport: function () { calls.push(['pickImport']); },
      pickPdf: function (token) { calls.push(['pickPdf', token]); },
      pickRestore: function () { calls.push(['pickRestore']); },
      openPdf: function (file, name) { calls.push(['openPdf', file, name]); return files[file] ? ok({ ok: true }) : fail('The PDF file is missing.'); },
      sharePdf: function (file, name) { calls.push(['sharePdf', file, name]); return ok({ ok: true }); },
      deleteFile: function (file) { calls.push(['deleteFile', file]); delete files[file]; return ok({ ok: true }); },
      listFiles: function () {
        return ok({ files: Object.keys(files).map(function (n) { return { name: n, size: files[n].size, modified: files[n].modified }; }) });
      },
      shareText: function (subject, text) { calls.push(['shareText', subject, text]); },
      copyText: function (text) { calls.push(['copyText', text]); },
      saveText: function (name, mime, text) {
        calls.push(['saveText', name, mime, text]);
        push({ type: 'saved', what: 'text', ok: true, name: name });
      },
      openUrl: function (url) { calls.push(['openUrl', url]); },
      httpGet: function (id, url, accept) {
        calls.push(['httpGet', id, url, accept]);
        var keys = Object.keys(http), hit = null;
        for (var i = 0; i < keys.length; i++) if (url.indexOf(keys[i]) >= 0) { hit = http[keys[i]]; break; }
        setTimeout(function () {
          if (hit) push({ type: 'http', id: id, status: hit.status, body: hit.body });
          else push({ type: 'http', id: id, status: 0, error: 'Unable to resolve host' });
        }, 30);
      },
      aiPost: function (id, url, key, body) {
        calls.push(['aiPost', id, url, key, body]);
        var reply = (typeof api.__ai === 'function' ? api.__ai(url, body) : api.__ai) || { status: 0, error: 'no network' };
        setTimeout(function () { push({ type: 'http', id: id, status: reply.status, body: reply.body, error: reply.error }); }, 30);
      },
      aiGet: function (id, url, key) {
        calls.push(['aiGet', id, url, key]);
        var reply = api.__aiModels || { status: 0, error: 'no network' };
        setTimeout(function () { push({ type: 'http', id: id, status: reply.status, body: reply.body, error: reply.error }); }, 30);
      },
      secretGet: function (name) { return ok({ value: secrets[name] || '' }); },
      secretSet: function (name, value) { calls.push(['secretSet', name]); secrets[name] = String(value || ''); },
      downloadPdf: function (token, urlsJson, name) {
        calls.push(['downloadPdf', token, JSON.parse(urlsJson), name]);
        var urls = JSON.parse(urlsJson), good = null;
        for (var i = 0; i < urls.length && !good; i++) if ((api.__pdfUrls || []).indexOf(urls[i]) >= 0) good = urls[i];
        setTimeout(function () {
          if (!good) {
            var check = urls.filter(function (u) { return /biorxiv\.org|medrxiv\.org/.test(u); })[0];
            push({ type: 'download', token: token, ok: false, message: 'No free copy could be downloaded.', checkUrl: check });
            return;
          }
          var file = 'dl' + token + '.pdf';
          files[file] = { size: 5000, modified: Date.now() };
          push({ type: 'download', token: token, ok: true, file: file, size: 5000, savedTo: folder.label, from: good });
        }, 40);
      },
      fetchInBrowser: function (token, url, name) {
        calls.push(['fetchInBrowser', token, url, name]);
        setTimeout(function () {
          var file = 'br' + token + '.pdf';
          files[file] = { size: 7000, modified: Date.now() };
          push({ type: 'download', token: token, ok: true, file: file, size: 7000, savedTo: folder.label, from: 'www.biorxiv.org' });
        }, 40);
      },
      folderInfo: function () { return ok(folder); },
      pickFolder: function () { calls.push(['pickFolder']); folder = { label: 'Documents/Papers', custom: true }; setTimeout(function () { push({ type: 'folder' }); }, 20); },
      resetFolder: function () { folder = { label: 'Download/Nightowl', custom: false }; },
      requestStorage: function () { calls.push(['requestStorage']); },
      aiPostPdf: function (id, url, key, prompt, file) {
        calls.push(['aiPostPdf', id, url, key, prompt, file]);
        if (!files[file]) return JSON.stringify({ error: 'missing' });
        var reply = (typeof api.__ai === 'function' ? api.__ai(url, prompt) : api.__ai) || { status: 0, error: 'no network' };
        setTimeout(function () { push({ type: 'http', id: id, status: reply.status, body: reply.body, error: reply.error }); }, 30);
        return ok({ ok: true });
      },
      checkFeed: function (force) {
        calls.push(['checkFeed', force]);
        var added = 0;
        var follows = db.exec('SELECT id FROM follows');
        (follows.length ? follows[0].values : []).forEach(function (row) {
          (api.__feedRows || []).forEach(function (it) {
            if (it.follow && it.follow !== row[0]) return;
            db.run('INSERT OR IGNORE INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, 0)', [row[0], it.key, it.kind, it.raw, it.date, Date.now()]);
            added += db.getRowsModified();
          });
          db.run('UPDATE follows SET checked = ? WHERE id = ?', [Date.now(), row[0]]);
        });
        setTimeout(function () { push({ type: 'feed', added: added }); }, 30);
      },
      scheduleFeed: function (on) { calls.push(['scheduleFeed', on]); },
      takePhoto: function () { calls.push(['takePhoto']); },
      pickImage: function () { calls.push(['pickImage']); },
      pdfText: function (file) { calls.push(['pdfText', file]); return ok({ text: api.__pdfText || '' }); },
      backup: function (name, json) {
        calls.push(['backup', name, json]);
        push({ type: 'saved', what: 'backup', ok: true, name: name, pdfs: Object.keys(files).length });
      },
      toast: function (msg) { calls.push(['toast', msg]); }
    };

    // test-only handles
    api.__push = push;
    api.__calls = calls;
    api.__files = files;
    api.__db = db;
    api.__addFile = function (name, size, modified) { files[name] = { size: size || 1000, modified: modified || Date.now() }; };
    return api;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createMockBridge: createMockBridge };
  else root.createMockBridge = createMockBridge;
})(typeof window !== 'undefined' ? window : global);

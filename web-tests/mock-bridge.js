// tests read every message, also those the app keeps hidden for now (a test can set it false first)
if (typeof window !== 'undefined' && window.TESS_ALL_MESSAGES === undefined) window.TESS_ALL_MESSAGES = true;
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
    var folder = { label: 'Download/Tesseract', custom: false, needsPermission: false };
    var local = { supported: true, have: {}, downloading: null, answer: null, models: [
      { id: 'gemma3-270m', name: 'Gemma 3 270M', size: 'about 300 MB', bytes: 304 * 1048576, ramGb: 3 },
      { id: 'gemma3-1b', name: 'Gemma 3 1B', size: 'about 550 MB', bytes: 555 * 1048576, ramGb: 4 },
      { id: 'gemma3n-e2b', name: 'Gemma 3n E2B', size: 'about 3 GB', bytes: 3136 * 1048576, ramGb: 8 },
      { id: 'qwen3-1.7b', name: 'Qwen 3 1.7B', size: 'about 980 MB', bytes: 977184032, ramGb: 4 }] };
    var net = options.cloud || null;   // the fake members' network, or null when not set up
    if (net) {
      net.members = net.members || {}; net.follows = net.follows || []; net.blocks = net.blocks || [];
      net.messages = net.messages || []; net.reports = net.reports || []; net.fn = net.fn || {}; net.shares = net.shares || [];
    }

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
      if (root.__tessPoke) { try { root.__tessPoke(); } catch (e) { /* app not ready */ } }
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
      resetFolder: function () { folder = { label: 'Download/Tesseract', custom: false }; },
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
        setTimeout(function () { push({ type: 'feed', added: added }); }, api.__feedDelay || 30);
      },
      feedMore: function () {
        calls.push(['feedMore']);
        var added = 0;
        var follows = db.exec('SELECT id FROM follows');
        (follows.length ? follows[0].values : []).forEach(function (row) {
          (api.__olderRows || []).forEach(function (it) {
            if (it.follow && it.follow !== row[0]) return;
            db.run('INSERT OR IGNORE INTO feed (follow_id, key, kind, raw, pubdate, found, state) VALUES (?, ?, ?, ?, ?, ?, 1)', [row[0], it.key, it.kind, it.raw, it.date, Date.now()]);
            added += db.getRowsModified();
          });
        });
        api.__olderRows = [];
        setTimeout(function () { push({ type: 'feedmore', added: added }); }, 30);
      },
      scheduleFeed: function (on) { calls.push(['scheduleFeed', on]); },
      takePhoto: function () { calls.push(['takePhoto']); },
      pickImage: function () { calls.push(['pickImage']); },
      pdfText: function (file) { calls.push(['pdfText', file]); return ok({ text: api.__pdfText || '' }); },
      saveProfile: function (name, json) {
        calls.push(['saveProfile', name, json]);
        push({ type: 'saved', what: 'profile', ok: true, name: name });
      },
      backup: function (name, json) {
        calls.push(['backup', name, json]);
        push({ type: 'saved', what: 'backup', ok: true, name: name, pdfs: Object.keys(files).length });
      },
      toast: function (msg) { calls.push(['toast', msg]); },

      // ---- the members' network: a small in-memory stand-in for the Supabase project and its rules
      cloudState: function () {
        if (!net) return ok({ configured: false, signedIn: false });
        return ok({ configured: true, signedIn: !!net.session, email: net.session ? net.session.email : '', user: net.session ? net.session.user : '', lastEmail: net.lastEmail || '' });
      },
      cloudCall: function (id, method, path, body, auth) {
        calls.push(['cloudCall', method, path, body ? JSON.parse(body) : null]);
        var reply = netCall(method, path, body ? JSON.parse(body) : null, auth);
        setTimeout(function () { push({ type: 'cloud', id: id, status: reply[0], body: JSON.stringify(reply[1]) }); }, 20);
      },
      cloudVerify: function (id, email, code) {
        calls.push(['cloudVerify', email, code]);
        var good = net && code === net.code;
        if (good) net.session = { email: email, user: (net.users && net.users[email]) || 'u-me' };
        setTimeout(function () { push({ type: 'cloud', id: id, status: good ? 200 : 403, body: good ? api.cloudState() : JSON.stringify({ msg: 'Token has expired or is invalid' }) }); }, 20);
      },
      // net.passwords: { address: password } for the accounts' own addresses (net.users maps an address to its account)
      cloudPasswordSignIn: function (id, email, password) {
        calls.push(['cloudPasswordSignIn', email]);
        var good = net && net.passwords && net.passwords[email] === password;
        if (good) net.session = { email: email, user: (net.users && net.users[email]) || 'u-me' };
        setTimeout(function () { push({ type: 'cloud', id: id, status: good ? 200 : 400, body: good ? api.cloudState() : JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }) }); }, 20);
      },
      cloudSignOut: function (id) { calls.push(['cloudSignOut']); if (net) net.session = null; setTimeout(function () { push({ type: 'cloud', id: id, status: 200, body: '{}' }); }, 20); },
      cloudSchedule: function (on) { calls.push(['cloudSchedule', on]); },
      cloudSeen: function (t) { calls.push(['cloudSeen', t]); },
      cloudConfig: function (url, key) { calls.push(['cloudConfig', url, key]); },
      // ---- language models on the phone: a fake download and a fake model
      localAiStatus: function () {
        return ok({ supported: local.supported, ramGb: 8, freeBytes: 20e9, folder: 'Download/Tesseract', canFind: !!local.canFind, token: !!(secrets.hf_token), downloading: local.downloading,
          models: local.models.map(function (m) { return { id: m.id, name: m.name, size: m.size, bytes: m.bytes, ramGb: m.ramGb, note: 'note', page: 'https://huggingface.co/x/' + m.id, gated: m.id.indexOf('gemma') === 0, family: m.custom ? 'Yours' : m.id.indexOf('qwen') === 0 ? 'Qwen' : 'Gemma', custom: !!m.custom,
            downloaded: !!local.have[m.id], partial: 0, downloading: local.downloading === m.id }; }) });
      },
      localAiDownload: function (id) {
        calls.push(['localAiDownload', id, secrets.hf_token || '']);
        local.downloading = id;
        var m = local.models.filter(function (x) { return x.id === id; })[0];
        setTimeout(function () { push({ type: 'localai', kind: 'progress', model: id, done: m.bytes / 2, total: m.bytes }); }, 30);
        setTimeout(function () {
          local.downloading = null;
          if (!secrets.hf_token && id.indexOf('gemma') === 0) { push({ type: 'localai', kind: 'failed', model: id, message: 'Hugging Face needs your access token for Gemma.' }); return; }
          local.have[id] = true;
          push({ type: 'localai', kind: 'done', model: id });
        }, local.delay || 300);
      },
      localAiFindFolder: function () {
        calls.push(['localAiFindFolder']);
        local.canFind = false;
        (local.inFolder || []).forEach(function (id) { local.have[id] = true; });
        setTimeout(function () { push({ type: 'localai', kind: 'found' }); }, 30);
      },
      localAiAdd: function (url) {
        calls.push(['localAiAdd', url]);
        var file = url.split('/').pop().split('?')[0];
        local.models.push({ id: 'gguf-x', name: file.replace(/\.gguf$/i, ''), size: 'about 2.5 GB', bytes: 2.5e9, ramGb: 5, custom: true });
        setTimeout(function () { push({ type: 'localai', kind: 'added', model: 'gguf-x', name: file.replace(/\.gguf$/i, '') }); }, 30);
      },
      localAiCancel: function () { calls.push(['localAiCancel']); },
      localAiDelete: function (id) { calls.push(['localAiDelete', id]); delete local.have[id]; return true; },
      localAiRun: function (reqId, model, prompt) {
        calls.push(['localAiRun', model, prompt]);
        setTimeout(function () { push({ type: 'localai', kind: 'result', id: reqId, ok: true, text: local.answer || 'ready' }); }, local.runDelay || 40);
      },
      pickPdfFolder: function () { calls.push(['pickPdfFolder']); },
      // the library kept in Download/Tesseract
      dataFolderInfo: function () { return JSON.stringify({ granted: api.__dataGranted !== false, label: 'Download/Tesseract', found: !!api.__dataFile }); },
      pickDataFolder: function () {
        calls.push(['pickDataFolder']);
        api.__dataGranted = true;
        setTimeout(function () { push({ type: 'datafolder', granted: true, found: !!api.__dataFile }); }, 30);
      },
      saveData: function (json, pdfs) { calls.push(['saveData']); api.__dataFile = json; api.__dataPdfs = JSON.parse(pdfs || '[]'); },
      loadData: function () {
        calls.push(['loadData']);
        setTimeout(function () {
          push(api.__dataFile ? { type: 'dataload', ok: true, json: api.__dataFile, pdfs: (api.__dataPdfs || []).map(function (p) { return p.name; }) }
            : { type: 'dataload', ok: false, message: 'There is no tesseract-library.json in Download/Tesseract.' });
        }, 30);
      },
      takePdfs: function (itemsJson) {
        calls.push(['takePdfs', itemsJson]);
        var items = JSON.parse(itemsJson).map(function (it, i) { var f = 'back' + i + '.pdf'; files[f] = { size: 1000, modified: Date.now() }; return { id: it.id, file: f, name: it.name, size: 1000 }; });
        setTimeout(function () { push({ type: 'pdfsback', items: items }); }, 30);
      },
      // a folder of PDFs chosen once: api.__pdfFolder lists the names it holds
      pickPdfsBack: function (itemsJson) {
        calls.push(['pickPdfsBack', itemsJson]);
        var held = api.__pdfFolder || [], lower = held.map(function (n) { return n.toLowerCase(); });
        var items = JSON.parse(itemsJson).filter(function (it) { return lower.indexOf(String(it.name).toLowerCase()) >= 0; })
          .map(function (it, i) { var f = 'folder' + i + '.pdf'; files[f] = { size: 2000, modified: Date.now() }; return { id: it.id, file: f, name: it.name, size: 2000 }; });
        setTimeout(function () { push({ type: 'pdfsback', items: items, looked: held.length, folder: 'Download/Tesseract/pdf' }); }, 30);
      },
      pickPhoto: function () {
        calls.push(['pickPhoto']);
        var data = api.__photo;
        setTimeout(function () { push(data ? { type: 'photo', ok: true, data: data } : { type: 'photo', ok: false, message: 'That picture could not be opened.' }); }, 20);
      }
    };

    function netMe() { return net && net.session ? net.session.user : null; }
    function isMember(id) { return !!(net.members[id]); }
    function blockedBetween(a, b) { return net.blocks.some(function (x) { return (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a); }); }
    function follows(a, b) { return net.follows.some(function (x) { return x[0] === a && x[1] === b; }); }
    function personRow(id) {
      var m = net.members[id], me = netMe();
      return { id: id, name: m.name, affiliation: m.affiliation || null, route: m.route, pmids: m.pmids || [], endorsed_by: m.endorsed_by || null,
        domain: m.domain || null, orcid: m.orcid || null, scholar: m.scholar || null, photo: m.photo || null, messages_on: !!m.messages_on, network_off: !!m.network_off,
        bio: m.bio || null, keywords: m.keywords || [], library_open: !!m.library_open, library_share: m.library_share || 'off',
        logic_share: id === me ? (m.logic_share || (m.logic_open ? 'everyone' : 'off')) : undefined,
        logic_open: !!m.logic_open && (id === me || m.logic_share !== 'followers' || follows(me, id)),
        logic: id === me || (m.logic_open && !m.network_off && (m.logic_share !== 'followers' || follows(me, id))) ? (m.logic || null) : null,
        i_follow: follows(me, id), follows_me: follows(id, me),
        follow_pending: (net.requests || []).some(function (q) { return q.requester === me && q.target === id && !q.answered; }),
        reading_shares: net.follows.some(function (x) { return x[0] === me && x[1] === id && x[3] !== false; }) };
    }
    function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
    var msgSeq = 100;
    function netCall(method, path, body, auth) {
      if (!net) return [0, { error: 'setup' }];
      var me = netMe();
      function backupOf(u) { if (net.backups && Object.prototype.hasOwnProperty.call(net.backups, u)) return net.backups[u]; return net.backups ? null : net.backup || null; }
      if (path === 'auth/v1/otp') { net.codeSentTo = body.email; return [200, {}]; }
      if (path === 'functions/v1/endorse') {   // the lookups before sign-up: no sign-in
        if (body.action === 'sign_in_address') {
          var main = (net.aliases || {})[String(body.email || '').toLowerCase()];
          return [200, { email: main && net.passwords && net.passwords[main] === body.password ? main : null }];
        }
        var lf = (root.__netFn && root.__netFn[body.action]) || (net.fn && net.fn[body.action]);
        var lr = typeof lf === 'function' ? lf(body, net) : lf;
        return lr || [400, { error: 'action' }];
      }
      if (auth && !me) return [401, { error: 'signin', message: 'Sign in again.' }];
      if (path === 'functions/v1/tesseract') {
        if (body.action === 'save_keys') { net.keys = body.keys; return [200, { saved: Object.keys(body.keys).length }]; }
        if (body.action === 'get_keys') return [200, { keys: net.keys || {} }];
        // a member's addresses (supabase/functions/_shared/core.mjs): codes are 123456 here; a new institutional address
        // is a corresponding author's when net.corresponding lists it
        net.emails = net.emails || {};
        var em = net.emails[me] = net.emails[me] || { personal: null, pending: {}, request: null };
        if (!root.__netFn || !root.__netFn[body.action]) {
          if (body.action === 'emails') return isMember(me) ? [200, { institutional: net.session.email, personal: em.personal, personal_pending: em.pending.personal ? em.pending.personal.email : null,
            institution_pending: em.pending.institution ? { email: em.pending.institution.email, proved: !!em.pending.institution.proved } : null,
            change_request: em.request }] : [403, { error: 'member', message: 'Join the network first' }];
          if (body.action === 'send_email_code') {
            var addr = String(body.email || '').toLowerCase();
            if (addr === net.session.email) return [400, { error: 'same', message: 'This is already your institutional address' }];
            if (body.purpose === 'institution' && /@(gmail|hotmail|outlook|yahoo)\./.test(addr)) return [400, { error: 'free_mail', message: 'Use your institutional address, not a personal one' }];
            em.pending[body.purpose] = { email: addr };
            return [200, { sent: true, email: addr }];
          }
          if (body.action === 'confirm_email_code') {
            var pend = em.pending[body.purpose];
            if (!pend) return [400, { error: 'no_code', message: 'Ask for a code first' }];
            if (body.code !== '123456') return [400, { error: 'code', message: 'That code is not right' }];
            if (body.purpose === 'personal') { em.personal = pend.email; delete em.pending.personal; net.users = net.users || {}; net.aliases = net.aliases || {}; net.aliases[pend.email] = net.session.email; return [200, { personal: pend.email }]; }
            if ((net.corresponding || []).indexOf(pend.email) >= 0) { net.session.email = pend.email; delete em.pending.institution; return [200, { changed: true, email: pend.email, papers: [] }]; }
            pend.proved = true;
            return [200, { changed: false, proved: true, email: pend.email }];
          }
          if (body.action === 'request_address_coauthor') {
            var pr = em.pending.institution;
            if (!pr || !pr.proved) return [400, { error: 'no_code', message: 'Confirm your new address with a code first' }];
            em.request = { email: pr.email, endorser: 'Bob Boss', endorser_email: body.endorser_email };
            return [200, { sent: true, endorser: 'Bob Boss' }];
          }
          if (body.action === 'remove_personal_email') { if (net.aliases) delete net.aliases[em.personal]; em.personal = null; return [200, { personal: null }]; }
        }
        var f = (root.__netFn && root.__netFn[body.action]) || (net.fn && net.fn[body.action]);
        var r = typeof f === 'function' ? f(body, net) : f;
        return r || [400, { error: 'action' }];
      }
      var mem = isMember(me);
      var q = path.split('?')[1] || '';
      function param(k) { var m = new RegExp('(?:^|&)' + k + '=eq\\.([^&]+)').exec(q); return m ? decodeURIComponent(m[1]) : null; }
      if (path.indexOf('rest/v1/follows') === 0) {
        if (method === 'POST') {
          if (!mem || body.follower !== me || blockedBetween(me, body.followee)) return [403, { message: 'new row violates row-level security policy' }];
          if (!follows(me, body.followee)) net.follows.push([me, body.followee, new Date().toISOString(), body.shares !== false]);
          return [201, null];
        }
        // with the server's follow_ended trigger: an answered request goes with the follow
        var fr = param('follower'), fe = param('followee');
        if (fr === me || fe === me) net.requests = (net.requests || []).filter(function (q) { return !(q.requester === fr && q.target === fe && q.answered); });
        net.follows = net.follows.filter(function (x) { return !(x[0] === fr && x[1] === fe && (x[0] === me || x[1] === me)); });
        return [204, null];
      }
      if (path.indexOf('rest/v1/blocks') === 0) {
        if (method === 'POST') {
          net.blocks.push([me, body.blocked]);
          net.follows = net.follows.filter(function (x) { return !((x[0] === me && x[1] === body.blocked) || (x[1] === me && x[0] === body.blocked)); });
          return [201, null];
        }
        net.blocks = net.blocks.filter(function (x) { return !(x[0] === me && x[1] === param('blocked')); });
        return [204, null];
      }
      var name = path.replace('rest/v1/rpc/', '');
      var a = body || {};
      var others = Object.keys(net.members).filter(function (id) { return id !== me && !blockedBetween(me, id); });
      function msgsWith(o) { return net.messages.filter(function (x) { return (x.sender === me && x.recipient === o) || (x.sender === o && x.recipient === me); }); }
      function senderRow(id) {
        var m = net.members[id];
        return { id: id, name: m.name, photo: m.photo || null, affiliation: m.affiliation || null, domain: m.domain || null, orcid: m.orcid || null, messages_on: !!m.messages_on };
      }
      net.sends = net.sends || [];
      function timeline() {
        return net.shares.filter(function (x) { return net.follows.some(function (f) { return f[0] === me && f[1] === x.sharer && f[3] !== false; }) && !blockedBetween(me, x.sharer); })
          .map(function (x) { return { id: x.id, doi: x.doi, pmid: x.pmid || null, title: x.title, journal: x.journal || null, year: x.year || null, published: x.published || null, note: x.note || null, at: x.at, by: senderRow(x.sharer) }; })
          .sort(function (x, y) { return x.at < y.at ? 1 : -1; });
      }
      if (!mem && name !== 'me') return [200, name === 'inbox' || name === 'my_network' || name === 'member' ? null : []];
      switch (name) {
        case 'me': return [200, mem ? personRow(me) : null];
        case 'set_profile': {
          var ch = a.changes || {}, mine = net.members[me];
          if (ch.orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(ch.orcid)) return [400, { code: 'P0001', message: 'An ORCID looks like 0000-0002-1825-0097' }];
          if (ch.library_share && ch.library_share !== 'off' && ('network_off' in ch ? ch.network_off : mine.network_off)) return [400, { code: 'P0001', message: 'Switch your network on first' }];
          ['messages_on', 'orcid', 'scholar', 'photo', 'bio', 'keywords', 'affiliation', 'library_share', 'logic'].forEach(function (k) { if (k in ch) mine[k] = k === 'messages_on' ? !!ch[k] : (ch[k] || null); });
          if ('logic_share' in ch) { mine.logic_share = ch.logic_share; mine.logic_open = ch.logic_share !== 'off'; }
          else if ('logic_open' in ch) { mine.logic_open = !!ch.logic_open; mine.logic_share = ch.logic_open ? 'everyone' : 'off'; }
          if ('network_off' in ch) { mine.network_off = !!ch.network_off; mine.messages_on = !mine.network_off; if (mine.network_off) mine.library_share = 'off'; }   // as the server: the network switch carries messages, and sharing
          net.profileChanges = (net.profileChanges || []).concat([ch]);
          var answer = personRow(me);
          if (net.oldProfile) { delete answer.library_share; delete mine.library_share; }   // a server from before sharing
          return [200, answer];
        }
        case 'my_paper_name': { var mm = net.members[me]; return [200, mm.paper_name || mm.name]; }
        case 'set_name': {
          var mn = net.members[me], orig = mn.paper_name || mn.name, nx = String(a.new_name || '');
          var ok = (function () {   // as the server's name_change_ok
            if (nx !== nx.trim() || /  /.test(nx) || nx.length < 2) return false;
            var i = 0, j = 0, sp = 1, hy = 1, cs = 1;
            while (j < nx.length) {
              var c1 = i < orig.length ? orig.charAt(i) : null, c2 = nx.charAt(j);
              if (c1 !== null && c1 === c2) { i++; j++; } else if (c1 !== null && c1.toLowerCase() === c2.toLowerCase() && cs > 0) { cs--; i++; j++; }
              else if (c2 === '-' && c1 === ' ' && hy > 0) { hy--; i++; j++; } else if (c2 === ' ' && sp > 0) { sp--; j++; } else if (c2 === '-' && hy > 0) { hy--; j++; } else return false;
            }
            return i >= orig.length;
          })();
          if (!ok) return [400, { code: 'P0001', message: 'You can add one space and one hyphen, and change one letter between capital and small' }];
          mn.paper_name = orig; mn.name = nx;
          return [200, personRow(me)];
        }
        case 'set_reading_shares':
          net.follows.forEach(function (f) { if (f[0] === me && f[1] === a.who) f[3] = a.wanted !== false; });
          return [200, true];
        case 'timeline': return [200, timeline().slice(0, a.lim || 50)];
        case 'share_paper': {
          var pp = a.paper || {};
          if (pp.note && pp.note.length > 280) return [400, { code: 'P0001', message: 'Notes are limited to 280 characters' }];
          var again = net.shares.some(function (x) { return x.sharer === me && x.doi === pp.doi; });
          if (!again) net.shares.push({ id: ++msgSeq, sharer: me, doi: pp.doi, pmid: pp.pmid, title: pp.title, journal: pp.journal, year: pp.year, published: pp.published || null, note: pp.note || null, at: new Date().toISOString() });
          else if (pp.note) net.shares.forEach(function (x) { if (x.sharer === me && x.doi === pp.doi) x.note = pp.note; });
          return [200, { shared: true, again: again }];
        }
        case 'send_paper': {
          var sp = a.paper || {};
          if (!net.members[me].messages_on) return [400, { code: 'P0001', message: 'Turn on messages in your profile first' }];
          if (!net.members[a.to_member] || !net.members[a.to_member].messages_on) return [400, { code: 'P0001', message: 'This author does not take messages' }];
          net.sends.push({ id: ++msgSeq, sender: me, recipient: a.to_member, doi: sp.doi, pmid: sp.pmid, title: sp.title, journal: sp.journal, year: sp.year, published: sp.published || null, note: sp.note || null, at: net.now || new Date().toISOString() });
          return [200, { sent: true, again: false }];
        }
        case 'thread_papers':
          if (net.oldServer) return [404, { code: 'PGRST202', message: 'Could not find the function public.thread_papers' }];
          return [200, net.sends.filter(function (x) { return (x.sender === me && x.recipient === a.other) || (x.sender === a.other && x.recipient === me); })
            .map(function (x) { return { id: x.id, doi: x.doi, pmid: x.pmid, title: x.title, journal: x.journal, year: x.year, published: x.published, note: x.note, at: x.at, mine: x.sender === me }; })
            .sort(function (p, q) { return p.at < q.at ? -1 : 1; })];
        case 'received_papers':
          if (net.oldServer) return [404, { code: 'PGRST202', message: 'Could not find the function public.received_papers' }];
          return [200, net.sends.filter(function (x) { return x.recipient === me; }).map(function (x) {
            return { id: x.id, doi: x.doi, pmid: x.pmid || null, title: x.title, journal: x.journal || null, year: x.year || null, published: x.published || null, note: x.note || null, at: x.at, by: senderRow(x.sender), private: true };
          })];
        case 'drop_received': {
          var had = net.sends.length;
          net.sends = net.sends.filter(function (x) { return !(x.recipient === me && x.id === a.send_id); });
          return [200, net.sends.length < had];
        }
        case 'my_shares': return [200, net.shares.filter(function (x) { return x.sharer === me; })];
        case 'unshare': net.shares = net.shares.filter(function (x) { return !(x.sharer === me && x.id === a.share_id); }); return [200, true];
        case 'set_share_note': { var ns = (a.note || '').trim(); if (ns.length > 280) return [400, { code: 'P0001', message: 'Notes are limited to 280 characters' }]; net.shares.forEach(function (x) { if (x.sharer === me && x.id === a.share_id) x.note = ns || null; }); return [200, true]; }
        case 'search_members': {
          var words = String(a.q || '').split(/\s+/).filter(function (w) { return w; });
          // as the server: a member whose network is off cannot be found
          return [200, others.filter(function (id) { return !net.members[id].network_off && words.every(function (w) { return fold(net.members[id].name).indexOf(w) >= 0; }); }).map(personRow)];
        }
        case 'members_for_pmids':
          return [200, others.filter(function (id) { return (net.members[id].pmids || []).some(function (p) { return a.p.indexOf(p) >= 0; }); }).map(personRow)];
        case 'member': return [200, others.indexOf(a.who) >= 0 ? personRow(a.who) : null];
        case 'my_network':
          return [200, { following: others.filter(function (id) { return follows(me, id); }).map(personRow), followers: others.filter(function (id) { return follows(id, me); }).map(personRow) }];
        case 'inbox':
          return [200, { now: net.now || '2026-12-03T10:00:00Z',
            followers: net.follows.filter(function (x) { return x[1] === me && (!a.since || x[2] > a.since); }).map(function (x) { var p = personRow(x[0]); p.at = x[2]; return p; }),
            unread: net.messages.filter(function (x) { return x.recipient === me && !x.read; }).length,
            messages: net.messages.filter(function (x) { return x.recipient === me && !x.read; }).map(function (x) { return { id: x.id, from: x.sender, name: net.members[x.sender].name, body: x.body, at: x.at }; }) }];
        // follow requests (20261211300000_follow_requests.sql)
        case 'request_follow': {
          net.requests = net.requests || [];
          var tg = a.member_id;
          if (!isMember(tg) || tg === me) return [400, { message: 'Not someone else' }];
          if (blockedBetween(me, tg) || net.members[tg].network_off) return [400, { message: 'They do not take new followers' }];
          if (follows(me, tg)) return [200, { state: 'following' }];
          net.requests = net.requests.filter(function (q) { return !(q.requester === me && q.target === tg); });
          net.requests.push({ requester: me, target: tg, at: new Date().toISOString(), answered: null, accepted: null });
          return [200, { state: 'pending' }];
        }
        case 'answer_follow': {
          net.requests = net.requests || [];
          var rq = net.requests.filter(function (q) { return q.requester === a.member_id && q.target === me && !q.answered; })[0];
          if (!rq) return [400, { message: 'No request to answer' }];
          rq.answered = new Date().toISOString(); rq.accepted = !!a.accept;
          if (a.accept && !follows(a.member_id, me)) net.follows.push([a.member_id, me, rq.answered, true]);
          return [200, { state: a.accept ? 'accepted' : 'declined' }];
        }
        case 'follow_requests': {
          return [200, (net.requests || []).filter(function (q) {
            if (q.requester !== me && q.target !== me) return false;
            var o = q.requester === me ? q.target : q.requester;
            return a.other ? a.other === o : true;
          }).map(function (q) { var o = q.requester === me ? q.target : q.requester; return { mine: q.requester === me, at: q.at, answered: q.answered, accepted: q.accepted, person: personRow(o) }; })];
        }
        case 'conversations': {
          var seen = {};
          net.messages.slice().reverse().forEach(function (x) {
            var o = x.sender === me ? x.recipient : x.recipient === me ? x.sender : null;
            if (!o || seen[o] || blockedBetween(me, o)) return;
            var p = personRow(o);
            p.last = x.body; p.last_at = x.at; p.last_mine = x.sender === me;
            p.unread = msgsWith(o).filter(function (y) { return y.recipient === me && !y.read; }).length;
            seen[o] = p;
          });
          return [200, Object.keys(seen).map(function (k) { return seen[k]; })];
        }
        case 'thread':
          return [200, msgsWith(a.other).map(function (x) { return { id: x.id, mine: x.sender === me, body: x.body, at: x.at, read: !!x.read, list: x.list || null }; })];
        case 'mark_read': {
          var n = 0;
          net.messages.forEach(function (x) { if (x.recipient === me && x.sender === a.other && !x.read) { x.read = true; n++; } });
          return [200, n];
        }
        case 'send_message': {
          var text = String(a.body || '').trim();
          if (text.length > 500) return [400, { code: 'P0001', message: 'Messages are limited to 500 characters' }];
          if (!net.members[me].messages_on) return [400, { code: 'P0001', message: 'Turn on messages in your profile first' }];
          if (!net.members[a.recipient].messages_on) return [400, { code: 'P0001', message: 'This author does not take messages' }];
          var row = { id: ++msgSeq, sender: me, recipient: a.recipient, body: text, at: new Date().toISOString(), read: false };
          net.messages.push(row);
          return [200, { id: row.id, mine: true, body: text, at: row.at, read: false }];
        }
        case 'send_reading_list': {
          var np = (a.list.people || []).length, nj = (a.list.journals || []).length;
          if (!np && !nj) return [400, { code: 'P0001', message: 'The list is empty' }];
          if (!net.members[me].messages_on) return [400, { code: 'P0001', message: 'Turn on messages in your profile first' }];
          if (!net.members[a.recipient].messages_on) return [400, { code: 'P0001', message: 'This author does not take messages' }];
          var lrow = { id: ++msgSeq, sender: me, recipient: a.recipient, body: 'Sent you their reading list: ' + np + ' people, ' + nj + ' journals', list: a.list, at: new Date().toISOString(), read: false };
          net.messages.push(lrow);
          return [200, { id: lrow.id, mine: true, body: lrow.body, at: lrow.at, read: false, list: a.list }];
        }
        // one copy per account (net.backup: the copy of the account that saved last, or the one given at the start)
        case 'save_backup': net.backup = { data: a.data, encoding: a.encoding, papers: a.papers, at: new Date().toISOString() }; net.backups = net.backups || {}; net.backups[me] = net.backup; return [200, { saved: true, at: net.backup.at }];
        case 'backup_info': { var bi = backupOf(me); return [200, bi ? { at: bi.at, papers: bi.papers, size: String(bi.data).length } : null]; }
        case 'my_backup': return [200, backupOf(me)];
        case 'report': net.reports.push(a); return [200, true];
      }
      return [404, { message: 'no rpc ' + name }];
    }


    // test-only handles
    api.__push = push;
    api.__calls = calls;
    api.__files = files;
    api.__db = db;
    api.__net = net;
    api.__push = push;
    api.__local = local;
    api.__addFile = function (name, size, modified) { files[name] = { size: size || 1000, modified: modified || Date.now() }; };
    return api;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createMockBridge: createMockBridge };
  else root.createMockBridge = createMockBridge;
})(typeof window !== 'undefined' ? window : global);

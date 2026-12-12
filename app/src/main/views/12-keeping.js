  // =====================================================================
  // Keeping the library: a file in Download/Tesseract (with the PDFs in pdf/) and a copy on your account
  // =====================================================================

  var keep = { local: 0, server: 0, serverTry: 0, busy: false, fails: 0, localDirty: 0, serverDirty: 0, keysAt: 0, localSum: null, serverSum: null };
  var QUIET = 5000;          // a change is kept once 5 seconds pass without another one
  var LONGEST = 60000;       // and, while changes keep coming, at least every minute
  var SERVER_MIN = 6000;     // the server takes one copy every 5 seconds at most
  var BACKOFF = [5000, 30000, 120000, 600000];   // after a failed upload: wait longer each time, then try again

  /** Whether the copy `which` (local or server) has changes to write now; flush: the app is being put away. */
  var SERVER_QUIET = 120000, SERVER_LONGEST = 600000;
  function ready(which, changed, now, flush) {
    var dirty = which + 'Dirty';
    if (!changed || changed <= keep[which]) { keep[dirty] = 0; return false; }
    if (!keep[dirty]) keep[dirty] = now;
    // the copy in your folder: a few seconds after a change; the copy on your account (the whole library over the
    // network): after two quiet minutes, at least every ten, and at once when the app is put away
    // (the first copy to an account goes as soon as the folder's, so a new account is never long without one)
    var slow = which === 'server' && keep.server > 0;
    var quiet = slow ? SERVER_QUIET : QUIET, longest = slow ? SERVER_LONGEST : LONGEST;
    return !!flush || now - changed >= quiet || now - keep[dirty] >= longest;
  }
  /**
   * Before this device sends its first copy, what the copy on the account holds and this device lacks is brought in
   * (papers and what you read are added, nothing is removed), so a new or emptied phone or browser never replaces a
   * fuller copy. Skipped when the account copy is the one this device saved last; tried again later when offline.
   */
  var pull = { done: false, busy: false, tried: 0 };
  function pullFirst() {
    if (pull.done || pull.busy || !accountReady() || Date.now() - pull.tried < 30000) return;
    pull.busy = true;
    pull.tried = Date.now();
    TESS.cloud.rpc('backup_info', {}, guard(function (err, info) {
      if (err) { pull.busy = false; return; }
      var at = info && info.at ? String(info.at) : '';
      if (!at || at === S.getMeta('account_backup_server_at', '')) { pull.busy = false; pull.done = true; return; }
      TESS.cloud.rpc('my_backup', {}, guard(function (e2, b) {
        if (e2) { pull.busy = false; return; }
        if (!b || !b.data) { pull.busy = false; pull.done = true; return; }
        unpack(b, guard(function (json) {
          pull.busy = false;
          if (!json) return;   // unreadable here: nothing is sent over it
          pull.done = true;
          S.setMeta('account_backup_server_at', at);
          bringBack(json, [], 'your Tesseract account', true);
        }));
      }));
    }));
  }
  // ---- one library per account: the account this device's library belongs to (meta library_owner). Another account
  // signed in: the library becomes that account's copy (or empty); the one before stays on its own account (saved
  // before signing out) and comes back when it signs in again.
  function accountUser() { var st = TESS.cloud && TESS.cloud.state ? TESS.cloud.state() : null; return st && st.signedIn && st.user ? String(st.user) : ''; }
  var switching = false;
  /** Whether this library is the signed-in account's (true: go on keeping it); false while it is being switched. */
  function ownerOk() {
    var me = accountUser();
    if (!me) return true;
    var owner = S.getMeta('library_owner', '');
    if (!owner) { S.setMeta('library_owner', me); return true; }   // the first account here: this library is its own
    if (owner === me) return true;
    if (!switching) switchLibrary(me);
    return false;
  }
  function switchLibrary(me) {
    switching = true;
    TESS.cloud.rpc('my_backup', {}, guard(function (err, b) {
      // no connection, or the session ended: tried again later (nothing is sent meanwhile)
      if (err && (err.kind === 'network' || err.kind === 'signin' || err.kind === 'limit')) { root.setTimeout(function () { switching = false; }, 30000); return; }
      function done(json) {
        S.wipeLibrary();
        S.setMeta('library_owner', me);
        keep.local = 0; keep.server = 0; keep.localSum = null; keep.serverSum = null; keep.localDirty = 0; keep.serverDirty = 0; keep.fails = 0;
        pull.done = false; pull.tried = 0;
        doomed = {};
        switching = false;
        if (json) bringBack(json, [], 'your Tesseract account', true);
        else { refreshLibrary(true); if (roots.feed && roots.feed.render) roots.feed.render(); if (roots.folders && roots.folders.render) roots.folders.render(); }
        D.toast(json ? 'This account\u2019s library' : 'This account has no library yet');
      }
      if (err || !b || !b.data) { done(null); return; }
      unpack(b, guard(function (json) { if (json) done(json); else root.setTimeout(function () { switching = false; }, 30000); }));
    }));
  }
  /**
   * Before signing out: the library saved to the account first (so another account signed in here can take its
   * place). Unsaved after a few seconds (no connection): asked whether to sign out anyway. cb() signs out.
   */
  function keepBeforeSignOut(cb) {
    if (!accountReady() || S.getMeta('library_owner', '') !== accountUser() || (S.lastChange() <= keep.server && !keep.busy)) { cb(); return; }
    var fails0 = keep.fails, started = Date.now();
    keepNow(true, true);
    (function wait() {
      if (S.lastChange() <= keep.server && !keep.busy) { cb(); return; }
      if (keep.fails > fails0 || Date.now() - started > 10000) {
        D.dialog({ title: 'Sign out anyway?', danger: true, confirm: 'Sign out', cancel: 'Stay signed in',
          body: 'Your latest changes are not on your account yet (no connection?). If another account signs in here, this phone shows that account\u2019s library, and these changes stay only in the library file on this phone.',
          onConfirm: guard(cb) });
        return;
      }
      root.setTimeout(wait, 400);
    })();
  }
  function serverWait(force) { return keep.fails ? BACKOFF[Math.min(keep.fails, BACKOFF.length) - 1] : (force ? 60000 : SERVER_MIN); }

  function hasDataFolder() { return !!(bridge && bridge.saveData); }
  function dataFolder() { try { return JSON.parse(bridge.dataFolderInfo()); } catch (e) { return {}; } }
  /** The folder the library is kept in, as the phone names it: Download/Tesseract, or a folder from before the rename. */
  function folderName() { return dataFolder().label || 'Download/Tesseract'; }
  function accountReady() { return !!(TESS.people && TESS.people.canShare && TESS.people.canShare()); }

  /** The PDFs to keep in pdf/: each paper's PDF under its readable name. */
  function keptPdfs() {
    return S.withPdfs().map(function (r) { return { file: r.pdf, name: M.pdfDisplayName(r) }; });
  }

  /** gzip and base64 where the phone can (CompressionStream), else the JSON as it is. cb({ data, encoding }) */
  function pack(json, cb) {
    if (!root.CompressionStream || !root.Blob || !root.Response) { cb({ data: json, encoding: 'json' }); return; }
    try {
      var stream = new root.Blob([json]).stream().pipeThrough(new root.CompressionStream('gzip'));
      new root.Response(stream).arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf), bin = '';
        for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        cb({ data: root.btoa(bin), encoding: 'gzip+base64' });
      }, function () { cb({ data: json, encoding: 'json' }); });
    } catch (e) { cb({ data: json, encoding: 'json' }); }
  }
  function unpack(b, cb) {
    if (b.encoding !== 'gzip+base64') { cb(b.data); return; }
    try {
      var bin = root.atob(b.data), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var stream = new root.Blob([bytes]).stream().pipeThrough(new root.DecompressionStream('gzip'));
      new root.Response(stream).text().then(cb, function () { cb(null); });
    } catch (e) { cb(null); }
  }

  /** Writes what changed, to the file in Download/Tesseract and to the copy on your account: a few seconds after a
   *  change (QUIET, or LONGEST while changes keep coming), at once with flush (the app is put away), and with force
   *  even when nothing changed. A change made while an upload is on its way is sent with the next one. */
  var lastInput = 0, busySince = 0, IDLE = 3000, BUSY_LONGEST = 300000;
  /** In use: touched in the last 3 seconds (for at most 5 minutes in a row: then a backup is made anyway). */
  function userBusy(now) {
    if (now - lastInput >= IDLE) { busySince = 0; return false; }
    if (!busySince) busySince = now;
    if (now - busySince >= BUSY_LONGEST) { busySince = now; return false; }
    return true;
  }
  function keepNow(force, flush) {
    if (visit || demo) { if (force) keep.wantForce = true; return; }   // S is the other library (or the tour's examples): your own is kept once you are back
    // asked for while the screen is in use: kept for the next quiet moment (the 2-second tick tries again), never lost;
    // the app being put away (flush) does not wait
    if (force) keep.wantForce = true;
    if (!flush && userBusy(Date.now())) return;
    if (!ownerOk()) return;   // another account's library is coming in its place: nothing is kept or sent meanwhile
    force = force || !!keep.wantForce;
    keep.wantForce = false;
    var changed = S.lastChange(), now = Date.now(), some = null, text = null, sum = null;
    function hasSome() { if (some === null) some = S.stats().count + S.follows().length > 0; return some; }
    // the whole library as text: made once per call, however many copies are written
    function full() { if (text === null) { text = S.fullBackup(); sum = hashOf(text.replace(/"exported":\d+,/, '')); } return text; }
    if (!changed && !force) return;
    if (hasDataFolder() && (force || ready('local', changed, now, flush)) && hasSome()) {
      keep.local = Math.max(changed, 1);
      keep.localDirty = 0;
      full();
      // nothing actually changed (a setting written again): the file is not written again
      if (force || sum !== keep.localSum) { keep.localSum = sum; bridge.saveData(text, JSON.stringify(keptPdfs())); }
    }
    if (accountReady() && !pull.done) pullFirst();
    if (accountReady() && pull.done && !keep.busy && (force || ready('server', changed, now, flush)) && now - keep.serverTry >= serverWait(force) && hasSome()) {
      var upTo = Math.max(changed, 1);
      full();
      if (!force && sum === keep.serverSum) { keep.server = Math.max(keep.server, upTo); keep.serverDirty = 0; }
      else sendCopy(upTo, now);
    }
    if (accountReady() && (force || now - keep.keysAt >= 30000)) { keep.keysAt = now; keysOnStart(); keepKeys(); }

    function sendCopy(upTo, now) {
      var sending = sum;
      keep.busy = true;
      keep.serverTry = now;
      pack(text, guard(function (b) {
        var args = { data: b.data, encoding: b.encoding, papers: S.stats().count };
        if (!keep.noBase) args.base = S.getMeta('account_backup_server_at', '') || null;
        TESS.cloud.rpc('save_backup', args, guard(function (err, saved) {
          keep.busy = false;
          // a server not yet updated does not know base: send without it from now on
          if (err && !keep.noBase && (err.kind === 'PGRST202' || /could not find the function/i.test(err.message || ''))) { keep.noBase = true; keep.serverTry = 0; return; }
          if (err && /conflict/i.test(err.message || '')) {
            // another device saved meanwhile: its copy comes in first (nothing is removed), then this one is sent
            pull.done = false; pull.tried = 0;
            return;
          }
          if (err) { keep.fails++; return; }
          keep.serverSum = sending;
          if (saved && saved.at) S.setMeta('account_backup_server_at', String(saved.at));
          keep.fails = 0;
          keep.server = Math.max(keep.server, upTo);
          if (S.lastChange() <= keep.server) keep.serverDirty = 0;
          S.setMeta('account_backup_at', String(Date.now()));
        }));
      }));
    }
  }

  // ---- the API keys, kept on your account encrypted (the server encrypts them; only you get them back)
  function keyNames() {
    return ['gemini_key'].concat(T.PROVIDERS.filter(function (p) { return p.id !== 'gemini'; }).map(function (p) { return 'ai_key_' + p.id; }), ['hf_token']);
  }
  function collectKeys() {
    var out = {};
    keyNames().forEach(function (n) {
      var v = '';
      try { v = JSON.parse(bridge.secretGet(n)).value || ''; } catch (e) { v = ''; }
      if (v) out[n] = v;
    });
    var oa = S.getMeta('openalex_key', '');
    if (oa) out.openalex_key = oa;
    return out;
  }
  function hashOf(text) { var h = 5381; for (var i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0; return String(h); }
  /** Whether the AI keys are kept on the account: chosen in Library tools; on for those who kept them before. */
  function keysKeptOn() {
    var v = S.getMeta('keep_keys', '');
    return v ? v === '1' : !!S.getMeta('keys_kept', '');
  }
  function setKeysKept(on) {
    S.setMeta('keep_keys', on ? '1' : '0');
    if (on) { S.setMeta('keys_kept', ''); if (accountReady()) keepKeys(); else D.toast('Sign in to the Tesseract network (My network) and your keys are kept there.'); return; }
    S.setMeta('keys_kept', '');
    // the stored copy is replaced by an empty one
    if (accountReady()) TESS.cloud.fn('save_keys', { keys: {} }, guard(function (err) { D.toast(err ? 'The keys on your account could not be removed now; try again later.' : 'Your keys are no longer kept on your account'); }));
  }
  function keepKeys() {
    if (!keysKeptOn()) return;
    var keys = collectKeys(), text = JSON.stringify(keys), hsh = hashOf(text);
    if (!Object.keys(keys).length || S.getMeta('keys_kept', '') === hsh) return;
    TESS.cloud.fn('save_keys', { keys: keys }, guard(function (err) { if (!err) S.setMeta('keys_kept', hsh); }));
  }
  /** Puts back the keys kept on your account, where this phone has none. */
  function takeKeys(quiet) {
    TESS.cloud.fn('get_keys', null, guard(function (err, r) {
      if (err || !r || !r.keys) return;
      var n = 0;
      Object.keys(r.keys).forEach(function (k) {
        var v = String(r.keys[k] || '');
        if (!v) return;
        if (k === 'openalex_key') { if (!S.getMeta('openalex_key', '')) { S.setMeta('openalex_key', v); n++; } return; }
        if (keyNames().indexOf(k) < 0) return;
        var cur = '';
        try { cur = JSON.parse(bridge.secretGet(k)).value || ''; } catch (e) { cur = ''; }
        if (!cur) { bridge.secretSet(k, v); n++; }
      });
      if (n && !quiet) D.toast(plural(n, 'key') + ' brought back from your account');
      if (n && quiet) D.toast('Your keys are back from your Tesseract account');
    }));
  }
  var keysAsked = false;
  function keysOnStart() {
    if (keysAsked || !accountReady()) return;
    keysAsked = true;
    if (!Object.keys(collectKeys()).length) takeKeys(true);
  }

  /** Brings a full backup in, then the PDFs kept in pdf/ for its papers. */
  function bringBack(json, pdfNames, from, quiet) {
    var data;
    try { data = JSON.parse(json); } catch (e) { D.toast('That backup could not be read.'); return []; }
    var present = [];
    try { present = (JSON.parse(bridge.listFiles()).files || []).map(function (f) { return f.name; }); } catch (e) { present = []; }
    var res;
    try { res = S.restoreFull(json, present); } catch (e) { D.toast('That backup could not be read.'); return []; }
    // PDFs: for papers without one here, the file of the same name in pdf/
    var have = {};
    (pdfNames || []).forEach(function (n) { have[n] = true; });
    var want = [];
    (data.refs || []).forEach(function (raw) {
      if (!raw.pdf) return;
      var ref = M.normalizeRef(raw), name = M.pdfDisplayName(ref);
      if (!have[name]) return;
      var id = S.checkDuplicates([ref])[0];
      var cur = id === null ? null : S.get(id);
      if (cur && !cur.pdf) want.push({ id: id, name: name });
    });
    if (want.length && bridge.takePdfs) bridge.takePdfs(JSON.stringify(want));
    refreshLibrary(true);
    if (roots.feed && roots.feed.render) roots.feed.render();
    if (S.follows().length) { scheduleFeed(true); checkFeed(true); }
    var parts = [];
    if (res.added.length) parts.push(plural(res.added.length, 'paper'));
    if (res.follows) parts.push(plural(res.follows, 'author or journal', 'authors and journals') + ' you read');
    if (parts.length || !quiet) D.toast(parts.length ? 'Brought back from ' + from + ': ' + parts.join(', ') + (want.length ? '; PDFs follow' : '') : 'Everything in the ' + from + ' copy was already here');
    keep.local = 0; keepNow(true);
    return missingPdfs(data);
  }

  function pdfsBack(ev) {
    var n = 0;
    (ev.items || []).forEach(function (it) { if (S.get(it.id)) { S.setPdf(it.id, it.file, it.name, it.size); n++; } });
    if (n) { refreshLibrary(false); keep.local = 0; keepNow(true); }
    // from a folder the person chose: say what came of it, also when nothing matched
    if (ev.folder) D.toast(n ? plural(n, 'PDF') + ' imported from ' + ev.folder : 'No PDF in ' + ev.folder + ' matched a paper without one' + (ev.looked ? ' (' + plural(ev.looked, 'PDF') + ' looked at)' : ''));
    else if (n) D.toast(plural(n, 'PDF') + ' brought back');
  }

  /** Papers here without a PDF, as [{ id, name }] under the name Tesseract gives their PDF; with a library file's data,
   *  only those it had a PDF for. */
  function missingPdfs(data) {
    if (!data) return S.all({}).filter(function (r) { return !r.pdf; }).map(function (r) { return { id: r.id, name: M.pdfDisplayName(r) }; });
    var out = [], seen = {};
    (data.refs || []).forEach(function (raw) {
      if (!raw || !raw.pdf) return;
      var ref = M.normalizeRef(raw), id = S.checkDuplicates([ref])[0];
      var cur = id === null ? null : S.get(id);
      if (cur && !cur.pdf && !seen[id]) { seen[id] = 1; out.push({ id: id, name: M.pdfDisplayName(ref) }); }
    });
    return out;
  }
  /** The folder picker for PDFs: any folder, opening at the pdf folder next to the last imported library file. */
  function pickPdfsBack(items) {
    if (!bridge.pickPdfsBack) return;
    if (!items.length) { D.toast('Every paper here has its PDF already.'); return; }
    bridge.pickPdfsBack(JSON.stringify(items));
  }
  /** After importing a library .json: its papers had PDFs that are not here; offer to take them from a folder. */
  function offerPdfs(items) {
    if (!items || !items.length || !bridge.pickPdfsBack) return;
    D.dialog({ title: 'Import the PDFs too?', body: plural(items.length, 'paper') + ' in that file had a PDF. Choose the folder holding them: it opens at the pdf folder next to the file, and you can pick any other.',
      cancel: 'Not now', confirm: 'Choose the PDF folder', onConfirm: guard(function () { pickPdfsBack(items); }) });
  }

  /** Where the library file and its PDFs are saved: any folder; the picker opens at Download/Tesseract. */
  function chooseSaveFolder() {
    var df = dataFolder();
    D.dialog({ title: df.granted ? 'Save somewhere else?' : 'Choose where Tesseract saves',
      body: (df.granted ? 'Now saved in ' + folderName() + '. ' : '') + 'The folder picker opens at Download/Tesseract; pick it or any other folder, tap \u201cUse this folder\u201d, then Allow. Tesseract writes tesseract-library.json and a pdf folder there. If the folder holds a library file already, what it has is brought in first.',
      cancel: 'Cancel', confirm: 'Choose a folder', onConfirm: guard(function () { bridge.pickDataFolder(); }) });
  }

  /** From Download/Tesseract (or a folder from before): allowing the folder once (the picker opens there), then the file is read. */
  var wantLoad = false;
  function restoreFromFolder() {
    if (!hasDataFolder()) return;
    if (dataFolder().granted) { bridge.loadData(); return; }
    wantLoad = true;
    D.dialog({ title: 'Allow ' + folderName(), body: 'Android asks once: the folder picker opens at Download/Tesseract; for a copy kept from before, choose the folder it is in (Download/Eagle or Download/Nightowl). Tap \u201cUse this folder\u201d, then Allow.',
      confirm: 'Continue', onConfirm: guard(function () { bridge.pickDataFolder(); }) });
  }
  function dataFolderAnswer(ev) {
    var load = wantLoad;
    wantLoad = false;
    if (!ev.granted) return;
    // a folder holding a library file: what it has comes in first (bringBack then saves the whole library there)
    if (ev.found) { bridge.loadData(); return; }
    keep.local = 0; keepNow(true);
    if (load) noLibraryFile();
  }
  /** The allowed folder holds no library file: choose the file itself, from any folder. */
  function noLibraryFile() {
    D.dialog({ title: 'No library file there', body: 'There is no library file (tesseract-library.json) in ' + folderName() + '. Choose the file yourself: any library .json or backup .zip, from any folder.',
      confirm: 'Choose a file', onConfirm: guard(function () { bridge.pickRestore(); }) });
  }
  function dataLoaded(ev) {
    if (!ev.ok && /There is no/.test(ev.message || '')) { noLibraryFile(); return; }
    if (!ev.ok) { D.toast(ev.message || 'The library file could not be read.'); return; }
    bringBack(ev.json, ev.pdfs || [], folderName());
  }

  function restoreFromAccount() {
    if (!accountReady()) { D.toast('Sign in to the Tesseract network (My network) to use the copy on your account.'); return; }
    takeKeys(false);
    TESS.cloud.rpc('my_backup', {}, guard(function (err, b) {
      if (err) { D.toast(err.message || 'The copy on your account could not be fetched.'); return; }
      if (!b || !b.data) { D.toast('There is no copy on your account yet.'); return; }
      unpack(b, guard(function (json) {
        if (!json) { D.toast('The copy on your account could not be read.'); return; }
        bringBack(json, [], 'your account');
      }));
    }));
  }

  /** Once, with something in the library: keep it in Download/Tesseract, where it outlives the app. */
  function askDataFolder() {
    if (!hasDataFolder() || WEB || dataFolder().granted || S.getMeta('datafolder_asked', '')) return;
    if (!S.stats().count && !S.follows().length) return;
    S.setMeta('datafolder_asked', '1');
    D.dialog({ title: 'Keep your library safe?', body: 'Tesseract can keep your papers, keywords, notes, what you read and its PDFs in Download/Tesseract, where they stay if the app is deleted or reinstalled. Android asks once: tap \u201cUse this folder\u201d, then Allow.',
      cancel: 'Not now', confirm: 'Choose Download/Tesseract', onConfirm: guard(function () { bridge.pickDataFolder(); }) });
  }


/*
 * Tesseract - the members' network (a Supabase project). The native side (Cloud.java) holds the session and makes the
 * calls; this file turns them into callbacks cb(err, data), where err is { kind, message } or null.
 */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var bridge = null, seq = 0, waiting = {};
  var MAX_MESSAGE = 500;

  function init(b) { bridge = b; }

  function state() {
    try {
      var s = JSON.parse(bridge.cloudState());
      return s && !s.error ? s : { configured: false, signedIn: false };
    } catch (e) {
      return { configured: false, signedIn: false };
    }
  }

  function parse(body) {
    if (!body) return null;
    try { return JSON.parse(body); } catch (e) { return null; }
  }

  function errorOf(status, data) {
    var msg = data && (data.message || data.msg || data.error_description);
    if (!status) return { kind: 'network', message: msg || 'The Tesseract network could not be reached. Check the internet connection.' };
    if (status === 401 || (data && data.error === 'signin')) return { kind: 'signin', message: 'Your session has ended. Sign in again.' };
    if (status === 429) return { kind: 'limit', message: msg || 'Too many attempts. Wait a minute and try again.' };
    return { kind: (data && (data.error || data.code)) || 'server', message: msg || 'The network answered with an error (' + status + ').' };
  }

  /** Called by the event loop with each "cloud" event. */
  function onEvent(ev) {
    var w = waiting[ev.id];
    if (!w) return false;
    delete waiting[ev.id];
    clearTimeout(w.timer);
    var data = parse(ev.body);
    if (ev.status >= 200 && ev.status < 300) w.cb(null, data);
    else w.cb(errorOf(ev.status, data), data);
    return true;
  }

  function expect(cb) {
    var id = 'c' + (++seq);
    waiting[id] = {
      cb: cb,
      timer: setTimeout(function () {
        if (!waiting[id]) return;
        delete waiting[id];
        cb({ kind: 'network', message: 'The Tesseract network did not answer in time.' });
      }, 60000)
    };
    return id;
  }

  function call(method, path, body, auth, cb) {
    bridge.cloudCall(expect(cb), method, path, body === undefined || body === null ? '' : JSON.stringify(body), auth !== false);
  }

  function rpc(name, args, cb) { call('POST', 'rest/v1/rpc/' + name, args || {}, true, cb); }

  /** The membership function on the server: status, check_author, paper, request_endorsement, delete_account. */
  function fn(action, args, cb) {
    var body = { action: action };
    for (var k in (args || {})) if (Object.prototype.hasOwnProperty.call(args, k)) body[k] = args[k];
    call('POST', 'functions/v1/tesseract', body, true, cb);
  }

  /** Before sign-up, no sign-in: author_papers { email }, paper_contacts { query }. */
  function lookup(action, args, cb) {
    var body = { action: action };
    for (var k in (args || {})) if (Object.prototype.hasOwnProperty.call(args, k)) body[k] = args[k];
    call('POST', 'functions/v1/endorse', body, false, cb);
  }

  function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email || ''); }

  function sendCode(email, cb) {
    call('POST', 'auth/v1/otp', { email: String(email).trim().toLowerCase(), create_user: true }, false, cb);
  }

  function verify(email, code, cb) {
    bridge.cloudVerify(expect(cb), String(email).trim().toLowerCase(), String(code).replace(/\s+/g, ''));
  }

  /** After the first sign-in by code: email and password. */
  function signInPassword(email, password, cb) {
    if (!bridge.cloudPasswordSignIn) { cb({ kind: 'old', message: 'Update the app to sign in with a password.' }); return; }
    email = String(email).trim().toLowerCase();
    bridge.cloudPasswordSignIn(expect(function (err, res) {
      if (!err || err.kind === 'network' || err.kind === 'limit') { cb(err, res); return; }
      // not an account's own address: perhaps a member's personal one. The server says which account it belongs to only
      // when the password is right; then the sign-in is with that account's address
      lookup('sign_in_address', { email: email, password: String(password) }, function (e2, r2) {
        if (e2 || !r2 || !r2.email || r2.email === email) { cb(err, res); return; }
        bridge.cloudPasswordSignIn(expect(cb), r2.email, String(password));
      });
    }), email, String(password));
  }
  function setPassword(password, cb) {
    if (!bridge.cloudSetPassword) { cb({ kind: 'old', message: 'Update the app to set a password.' }); return; }
    bridge.cloudSetPassword(expect(cb), String(password));
  }

  function signOut(cb) {
    bridge.cloudSignOut(expect(cb || function () {}));
  }

  function me() { return state().user || ''; }

  /** Read someone; shares: whether their shared papers come to my timeline. */
  // following asks the other first (a request they accept or decline); an older server: straight in, as before
  function follow(id, shares, cb) {
    rpc('request_follow', { member_id: id }, function (err, res) {
      if (err && /request_follow|PGRST202|Could not find the function|404/i.test(String(err.message || '') + (err.status || ''))) {
        call('POST', 'rest/v1/follows', { follower: me(), followee: id, shares: shares !== false }, true, function (e2) { cb(e2, e2 ? null : { state: 'following' }); });
        return;
      }
      cb(err, res);
    });
  }
  function unfollow(id, cb) { call('DELETE', 'rest/v1/follows?follower=eq.' + me() + '&followee=eq.' + encodeURIComponent(id), null, true, cb); }
  function removeFollower(id, cb) { call('DELETE', 'rest/v1/follows?followee=eq.' + me() + '&follower=eq.' + encodeURIComponent(id), null, true, cb); }
  function block(id, cb) { call('POST', 'rest/v1/blocks', { blocker: me(), blocked: id }, true, cb); }
  function unblock(id, cb) { call('DELETE', 'rest/v1/blocks?blocker=eq.' + me() + '&blocked=eq.' + encodeURIComponent(id), null, true, cb); }

  /** "Ann M\u00fcller" -> "ann muller": how the server stores names for search. */
  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  TESS.cloud = {
    init: init, state: state, onEvent: onEvent, lastId: function () { return seq; }, rpc: rpc, fn: fn, lookup: lookup, call: call,
    validEmail: validEmail, sendCode: sendCode, verify: verify, signInPassword: signInPassword, setPassword: setPassword, signOut: signOut,
    follow: follow, unfollow: unfollow, removeFollower: removeFollower, block: block, unblock: unblock,
    schedule: function (on) { try { bridge.cloudSchedule(!!on); } catch (e) { /* older shell */ } },
    seen: function (t) { try { bridge.cloudSeen(t || ''); } catch (e) { /* older shell */ } },
    configure: function (url, key) { bridge.cloudConfig(url || '', key || ''); },
    fold: fold, MAX_MESSAGE: MAX_MESSAGE
  };
})(window);

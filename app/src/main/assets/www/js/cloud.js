/*
 * Nightowl - the members' network (a Supabase project). The native side (Cloud.java) holds the session and makes the
 * calls; this file turns them into callbacks cb(err, data), where err is { kind, message } or null.
 */
(function (root) {
  'use strict';
  var OWL = root.OWL = root.OWL || {};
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
    if (!status) return { kind: 'network', message: msg || 'The Nightowl network could not be reached. Check the internet connection.' };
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
        cb({ kind: 'network', message: 'The Nightowl network did not answer in time.' });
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
    call('POST', 'functions/v1/nightowl', body, true, cb);
  }

  function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email || ''); }

  function sendCode(email, cb) {
    call('POST', 'auth/v1/otp', { email: String(email).trim().toLowerCase(), create_user: true }, false, cb);
  }

  // Test accounts that sign in with a fixed code and no email (also listed on the server, function pilot). Empty: the pilot
  // function is not deployed, because a fixed code in this public code would let anyone sign in as that account.
  var PILOTS = [];
  function isPilot(email) { return PILOTS.indexOf(String(email || '').trim().toLowerCase()) >= 0; }

  /** The pilot account: a fixed code, no email. The server hands back a one-time code, which signs in as usual. */
  function pilotSignIn(email, code, cb) {
    call('POST', 'functions/v1/pilot', { email: String(email).trim().toLowerCase(), code: String(code).trim() }, false, function (err, res) {
      if (err) { cb(err); return; }
      if (!res || !res.otp) { cb({ kind: 'server', message: 'Could not sign in' }); return; }
      verify(email, res.otp, cb);
    });
  }

  function verify(email, code, cb) {
    bridge.cloudVerify(expect(cb), String(email).trim().toLowerCase(), String(code).replace(/\s+/g, ''));
  }

  function signOut(cb) {
    bridge.cloudSignOut(expect(cb || function () {}));
  }

  function me() { return state().user || ''; }

  /** Read someone; shares: whether their shared papers come to my timeline. */
  function follow(id, shares, cb) { call('POST', 'rest/v1/follows', { follower: me(), followee: id, shares: shares !== false }, true, cb); }
  function unfollow(id, cb) { call('DELETE', 'rest/v1/follows?follower=eq.' + me() + '&followee=eq.' + encodeURIComponent(id), null, true, cb); }
  function removeFollower(id, cb) { call('DELETE', 'rest/v1/follows?followee=eq.' + me() + '&follower=eq.' + encodeURIComponent(id), null, true, cb); }
  function block(id, cb) { call('POST', 'rest/v1/blocks', { blocker: me(), blocked: id }, true, cb); }
  function unblock(id, cb) { call('DELETE', 'rest/v1/blocks?blocker=eq.' + me() + '&blocked=eq.' + encodeURIComponent(id), null, true, cb); }

  /** "Ann M\u00fcller" -> "ann muller": how the server stores names for search. */
  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  OWL.cloud = {
    init: init, state: state, onEvent: onEvent, rpc: rpc, fn: fn, call: call,
    validEmail: validEmail, sendCode: sendCode, verify: verify, isPilot: isPilot, pilotSignIn: pilotSignIn, PILOT_CODE: '111', signOut: signOut,
    follow: follow, unfollow: unfollow, removeFollower: removeFollower, block: block, unblock: unblock,
    schedule: function (on) { try { bridge.cloudSchedule(!!on); } catch (e) { /* older shell */ } },
    seen: function (t) { try { bridge.cloudSeen(t || ''); } catch (e) { /* older shell */ } },
    configure: function (url, key) { bridge.cloudConfig(url || '', key || ''); },
    fold: fold, MAX_MESSAGE: MAX_MESSAGE
  };
})(window);

/*
 * Tesseract - People: joining the members' network, finding and following members, and short private messages.
 * No posting: members follow each other (and are told), share papers with their followers, and exchange messages
 * with anyone who has messages switched on. Membership is verified on the server (see supabase/functions).
 */
(function (root) {
  'use strict';
  var TESS = root.TESS;
  var C = TESS.cloud, D = TESS.dom, S = TESS.store, O = TESS.online, U = TESS.util;
  var h = D.h, icon = D.icon;
  var ui = null;            // navigation helpers from views.js
  var view = null;          // the People tab
  var inbox = { unread: 0, followers: [], now: null };
  var shownFollowers = [];  // new followers listed during this visit to the tab
  var join = { email: '', sent: false };

  // ---- the Terms of Use and Privacy Notice (docs/terms.html): accepted when joining, and again when they change
  var TERMS_VERSION = '2026-12-09';
  var TERMS_URL = 'https://sourena-s.github.io/Tesseract/terms.html';
  function termsAcceptedHere() { return S.getMeta('terms_accepted', '') === TERMS_VERSION; }
  /** The tick to accept them, with a link to read them; onChange(on). */
  function termsTick(onChange) {
    var on = S.getMeta('terms_ticked', '') === TERMS_VERSION;
    var box = h('button.logic-tick.terms-tick', { type: 'button', role: 'checkbox', 'aria-checked': on ? 'true' : 'false', 'class': on ? 'is-on' : '',
      onclick: ui.guard(function () {
        on = !on;
        box.classList.toggle('is-on', on);
        box.setAttribute('aria-checked', on ? 'true' : 'false');
        S.setMeta('terms_ticked', on ? TERMS_VERSION : '');
        onChange(on);
      }) }, h('span.check', icon('check', 11)),
      h('span.tick-text', 'I am 16 or older and I accept the Terms of Use and the Privacy Notice'));
    var read = h('button.inline-link.terms-read', { type: 'button', onclick: ui.guard(function () { openUrl(TERMS_URL); }) }, 'Read the Terms of Use and Privacy Notice');
    return { node: h('div.terms-box', box, read), on: function () { return on; } };
  }
  /** Records the acceptance on the account (once signed in): done(ok) */
  function recordTerms(done) {
    C.fn('accept_terms', { version: TERMS_VERSION }, ui.guard(function (err) {
      if (err && err.kind !== 'action') { fail(err); done(false); return; }
      S.setMeta('terms_accepted', TERMS_VERSION);
      done(true);
    }));
  }
  /** Asks, in a screen of its own, for the terms to be accepted (a member, after they changed, or before joining). */
  function renderTerms(next) {
    D.clear(view.main);
    var go = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Accept and continue');
    var tick = termsTick(function (on) { go.disabled = !on; });
    go.disabled = !tick.on();
    go.addEventListener('click', ui.guard(function () {
      go.disabled = true;
      recordTerms(function (ok) { go.disabled = false; if (ok) next(); });
    }));
    view.main.appendChild(h('div.join',
      h('h2.join-title', 'Terms of Use and Privacy Notice'),
      h('p.join-text', 'To use the Tesseract network, accept the Terms of Use and the Privacy Notice (version ' + TERMS_VERSION + '). ' +
        'In short: Tesseract is free and provided as is, without warranty; you keep the rights to your content and share only what you may. ' +
        'Your library on this device works without an account.'),
      tick.node, go,
      h('div.join-again', h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(signOut) }, 'Not now: sign out')),
      h('p.join-copyright', 'Copyright \u00a9 Sourena Soheili-Nezhad')));
  }
  var termsAsked = false;
  /** A member whose accepted version is not the one in force (or not known here) is asked once per run. */
  function checkTermsSoon() {
    if (termsAsked || termsAcceptedHere()) return;
    termsAsked = true;
    C.fn('status', null, ui.guard(function (err, s) {
      if (err || !s || !s.terms) return;
      if (s.terms.accepted) { S.setMeta('terms_accepted', TERMS_VERSION); return; }
      if (S.getMeta('terms_ticked', '') === TERMS_VERSION) { recordTerms(function () { /* recorded */ }); return; }
      if (isRoot()) renderTerms(function () { render(); });
    }));
  }
  var pollTimer = null;
  var POLL_MS = 60000, THREAD_POLL_MS = 10000;

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  // ---- photos: lists carry only has_photo; the photos come once per person (photos RPC) and are kept while the app runs
  var photoCache = {}, photoOrder = [], photoWant = {}, photoTimer = null;
  function fillAvatar(box, photo, size, height) {
    var fresh = D.avatar(photo, size, height);
    D.clear(box);
    while (fresh.firstChild) box.appendChild(fresh.firstChild);
  }
  function loadPhotos() {
    photoTimer = null;
    var ids = Object.keys(photoWant).slice(0, 100);
    if (!ids.length) return;
    var want = {};
    ids.forEach(function (id) { want[id] = photoWant[id]; delete photoWant[id]; });
    C.rpc('photos', { ids: ids }, function (err, map) {
      if (err || !map) return;
      ids.forEach(function (id) {
        var data = map[id];
        if (!data) return;
        photoCache[id] = data;
        photoOrder.push(id);
        want[id].forEach(function (w) { fillAvatar(w.box, data, w.size, w.height); });
      });
      while (photoOrder.length > 300) delete photoCache[photoOrder.shift()];
      if (Object.keys(photoWant).length) photoTimer = root.setTimeout(loadPhotos, 50);
    });
  }
  /** A person's round photo (or the tesseract), from p.photo when the answer carried it, else fetched once. */
  var PHOTOS = false;   // profile photos are off in the app for now: the tesseract for everyone
  function face(p, size, height) {
    if (!PHOTOS) return D.avatar('', size, height, !!(p && p.id && !p.network_off));   // a member on the network: in colour
    if (!p) return D.avatar('', size, height);
    if (p.photo) { if (p.id) photoCache[p.id] = p.photo; return D.avatar(p.photo, size, height); }
    if (p.id && (p.photo === null || p.photo === '' || p.has_photo === false)) delete photoCache[p.id];   // removed: the tesseract again
    var box = D.avatar(p.id ? photoCache[p.id] || '' : '', size, height);
    if (p.id && p.has_photo && !photoCache[p.id]) {
      (photoWant[p.id] = photoWant[p.id] || []).push({ box: box, size: size, height: height });
      if (!photoTimer) photoTimer = root.setTimeout(loadPhotos, 30);
    }
    return box;
  }

  // follow requests: those waiting for your answer (counted in the badge), and all open or recently answered
  var requests = [];
  // the answers to your follow requests: unseen until you open that conversation ({ person id: answered at })
  function answersSeen() { try { return JSON.parse(S.getMeta('follow_answers_seen', '') || '{}'); } catch (e) { return {}; } }
  function answerUnseen(q) { return !!(q.mine && q.answered && String(answersSeen()[q.person.id] || '') < String(q.answered)); }
  function seeAnswers(id, list) {
    var seen = answersSeen(), changed = false;
    (list || requests).forEach(function (q) { if (q.mine && q.answered && q.person.id === id && String(seen[id] || '') < String(q.answered)) { seen[id] = q.answered; changed = true; } });
    if (!changed) return;
    S.setMeta('follow_answers_seen', JSON.stringify(seen));
    var n = requests.filter(function (q) { return (!q.mine && !q.answered) || answerUnseen(q); }).length;
    if (n !== (inbox.requests || 0)) { inbox.requests = n; ui.syncTabs(); }
  }

  function refreshRequests(done) {
    if (!C.state().signedIn) return;
    C.rpc('follow_requests', {}, ui.guard(function (err, list) {
      if (err || !Array.isArray(list)) return;   // an older server: no requests
      requests = list;
      // open requests to you, and answers to yours you have not seen yet
      var n = list.filter(function (q) { return (!q.mine && !q.answered) || answerUnseen(q); }).length;
      if (n !== (inbox.requests || 0)) { inbox.requests = n; ui.syncTabs(); }
      if (done) done();
    }));
  }

  function member() {
    var raw = S.getMeta('people_member', '');
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function setMember(m) { S.setMeta('people_member', m ? JSON.stringify(m) : ''); }

  function isRoot() { return ui.rootName() === 'network' && ui.depth() === 1; }

  function badge() {
    if (!member()) return 0;
    return (inbox.unread || 0) + (inbox.requests || 0);
  }

  /** Session ended on the server: back to the sign-in screen. */
  function signedOutBy(err) {
    if (!err || err.kind !== 'signin') return false;
    setMember(null);
    C.schedule(false);
    if (view) render();
    return true;
  }

  function fail(err) {
    if (signedOutBy(err)) { D.toast(err.message); return; }
    D.toast(err.message || 'Something went wrong.');
  }

  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    if (d.toDateString() === now.toDateString()) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getDate() + ' ' + months[d.getMonth()] + (d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : '');
  }

  /**
   * Whether next is orig with at most one space added, one hyphen added (or a space made a hyphen) and one letter's case
   * changed (as the server's name_change_ok).
   */
  function nameChangeOk(orig, next) {
    if (typeof orig !== 'string' || typeof next !== 'string' || next !== next.trim() || /  /.test(next) || next.length < 2) return false;
    var i = 0, j = 0, sp = 1, hy = 1, cs = 1;
    while (j < next.length) {
      var a = i < orig.length ? orig.charAt(i) : null, b = next.charAt(j);
      if (a !== null && a === b) { i++; j++; }
      else if (a !== null && a.toLowerCase() === b.toLowerCase() && cs > 0) { cs--; i++; j++; }
      else if (b === '-' && a === ' ' && hy > 0) { hy--; i++; j++; }
      else if (b === ' ' && sp > 0) { sp--; j++; }
      else if (b === '-' && hy > 0) { hy--; j++; }
      else return false;
    }
    return i >= orig.length;
  }

  function verifiedLine(p) {
    var at = p.domain ? 'Verified address at ' + p.domain : 'Verified author';
    return at;   // who endorsed whom is not shown
  }

  function relation(p) {
    if (p.i_follow && p.follows_me) return 'You follow each other';
    if (p.follows_me) return 'Follows you';
    if (p.i_follow) return 'Following';
    return '';
  }

  /** Who follows whom, as a small sign at the end of a row in People. */
  function relSign(p) {
    var k = p.i_follow && p.follows_me ? 'mutual' : p.i_follow ? 'ifollow' : 'followsme';
    return h('span.rel-sign.is-' + k, { title: relation(p), 'aria-label': relation(p) }, icon('rel-' + k, 22));
  }

  function personRow(p, extra) {
    var rel = extra ? '' : relation(p);
    return h('button.person-row.has-avatar.is-member', { type: 'button', role: 'listitem', onclick: ui.guard(function () { openMember(p); }) },
      face(p, 44),
      h('span.person-text',
        h('span.person-name', p.name),
        p.affiliation ? h('span.person-sub', p.affiliation) : null,
        rel ? h('span.person-rel', rel) : null,
        extra || null));
  }

  // =====================================================================
  // The People tab
  // =====================================================================

  /** An invite's activation link (#invite=address): the join flow at "Email me a code", with the address filled in. */
  function takeInviteLink() {
    var m = /[#&]invite=([^&]+)/.exec(String(root.location && root.location.hash || ''));
    if (!m) return false;
    var addr = '';
    try { addr = decodeURIComponent(m[1]).trim().toLowerCase(); } catch (e) { return false; }
    if (!C.validEmail(addr)) return false;
    join.email = addr; join.purpose = 'signup'; join.sent = false; join.step = 'code'; join.invited = true;
    try { root.history.replaceState(root.history.state, '', root.location.pathname + root.location.search + '#network'); } catch (e) { /* stays */ }
    return true;
  }

  function build(api) {
    ui = api;
    var invited = takeInviteLink();
    if (S.getMeta('people_demo', '') === '1') {   // left over from the sample data of earlier versions
      ['people_demo', 'people_member', 'people_seen', 'shares_seen', 'people_blocked', 'reading_on_net'].forEach(function (k) { S.setMeta(k, ''); });
    }
    // My network: joining, then followers, following, reading and messages
    var main = h('div.people-main');
    var body = h('div.view-body', buildSearch(), main);
    var el = h('section.view.view-network',
      h('header.bar.ribbon', h('div.search.people-search.ribbon-search', icon('search', 20), finder.input, finder.clear),
        ui.helpButton ? ui.helpButton() : null, D.iconButton('menu', 'Menu', ui.guard(openAccount), 'ribbon-menu')),
      body);
    view = { el: el, body: body, main: main, onShow: function () { render(); }, onReselect: function () { render(); }, onEnter: function () { section = 'profile'; },
      onHide: function () { shownFollowers = []; },
      onBack: function () { if (finder.input.value) { setSearch(''); return true; } return false; } };
    if (C.state().signedIn && member()) C.schedule(true);
    pollTimer = root.setInterval(ui.guard(poll), POLL_MS);
    root.document.addEventListener('visibilitychange', ui.guard(function () { if (!root.document.hidden) poll(); }));
    root.setTimeout(ui.guard(poll), 2500);
    if (invited) view.openOnStart = true;
    return view;
  }

  var section = 'profile';   // My network opens on your profile

  /**
   * The reading logic (privately, on this phone), in the Search tab: kind 'journal' or 'author'. First the keywords for
   * all of them (once), then each one: its name (a tap turns notifying on or off); for authors All papers and a switch for any author position or only
   * first/senior author; Include global keywords; then its own keywords. At the bottom: send it.
   */
  function readingPane(host, kind, examples) {
    // examples: the tour's own library, shown in place of yours (nothing is asked of the network or the phone for it)
    var S = examples || TESS.store;
    var journal = kind === 'journal';
    var list = S.follows().filter(function (f) { return f.kind === kind; }).sort(function (a, b) { return a.label < b.label ? -1 : 1; });
    var global = (journal ? S.journalGroups() : S.authorGroups()).groups;
    function groupsNode(groups) { return ui.groupsLine(groups, examples ? S.concepts() : null, !examples); }
    host.appendChild(h('button.person-row.all-row.logic-global', { type: 'button', role: 'listitem', onclick: ui.guard(journal ? ui.editJournalGroups : ui.editAuthorGroups) },
      h('span.person-text', h('span.person-name', h('span.logic-kind', { 'aria-hidden': 'true' }, icon(journal ? 'journal' : 'author', 18)), (journal ? 'All journals' : 'All authors') + ' \u2013 global keywords'),
        global.length ? h('span.person-sub.kw-line', groupsNode(global)) : h('span.person-sub', 'None yet: tap to add keyword groups that apply to every ' + kind))));
    if (!list.length) {
      host.appendChild(h('p.note-line', journal
        ? 'You do not read any journal yet. Search for one by name and tap Read: its new papers with your keywords come to your Public library.'
        : 'You do not read any author yet. Search for one by name and tap Read: nobody is told, and their new papers come to your Public library.'));
    }
    var rows = [];
    list.forEach(function (f) {
      var row = h('div.reading-row.logic-row', { role: 'listitem' });
      host.appendChild(row);
      rows.push([row, f]);
      drawRow(row, f);
    });
    // which authors have an active Tesseract account: asked of the server (kept a day), their rows redrawn
    if (!journal && list.length && !examples) lookUpOnNetwork(list.map(function (f) { return ui.displayName(f.label); }), ui.guard(function () {
      rows.forEach(function (rf) { if (rf[0].isConnected) drawRow(rf[0], S.follows().filter(function (x) { return x.id === rf[1].id; })[0] || rf[1]); });
    }));
    // sending what you read: in the Search tab's menu. Journals: a list of a field's journals by impact, to tick
    if (journal && ui.journalList) host.appendChild(h('div.logic-send', h('button.btn.btn-outline.btn-block', { type: 'button', onclick: ui.guard(function () { ui.journalList(); }) },
      icon('file', 18), 'Journal list: a field\u2019s journals by impact')));
    function nameOf(x) { return journal ? x.label : ui.displayName(x.label); }

    /**
     * One author or journal: its name, the ticks right below it (always the same height, so ticking never moves the
     * row), then what it reads. A tick changes only its own row; the new papers are asked for a moment after the
     * last tick, not once per tick.
     */
    /** Why nothing would come, and the ways out, as things stand (are global keywords ticked, do any exist). */
    function nothingComes() {
      var who = journal ? 'this journal\u2019s' : 'this author\u2019s';
      var why = op_.global && !global.length ? 'there are no global keywords yet' : 'no keywords are chosen';
      var ways = ['tap here to add ' + who + ' keywords'];
      if (!global.length) ways.push('add global keywords above');
      else if (!op_.global) ways.push('tick Include global keywords');
      if (!journal) ways.push('tick Read all papers');
      return 'Nothing comes: ' + why + '. ' + ways[0].charAt(0).toUpperCase() + ways[0].slice(1) +
        (ways.length > 2 ? ', ' + ways.slice(1, -1).join(', ') + ',' : '') + (ways.length > 1 ? ' or ' + ways[ways.length - 1] : '') + '.';
    }
    var op_ = {};
    function drawRow(row, f) {
      D.clear(row);
      var op = S.followOptions(f.id);
      op_ = op;
      var all = !journal && op.all;
      var own = op.own ? f.keywords : [];
      function open() { ui.manageFollow(f); }
      function change(which, on) {
        if (which === 'senior') {
          // the author's papers only as first, last or corresponding author, or all of them: asked anew
          var oa = String(f.oa || '').replace(/;senior$/, '');
          S.setFollow(f.id, on ? oa : oa + ';senior', f.keywords);
          f = S.follows().filter(function (x) { return x.id === f.id; })[0] || f;
        } else S.setFollowOption(f.id, which, !on);
        if (examples) { /* nothing to ask for */ }
        else if (which === 'notify') { if (!on && ui.askNotify) ui.askNotify(); }
        else askSoon(nameOf(f));
        drawRow(row, f);
      }
      function tick(label, on, which, disabled, title) {
        return h('button.logic-tick', { type: 'button', role: 'checkbox', 'aria-checked': on ? 'true' : 'false', 'class': (on ? 'is-on' : '') + (disabled ? ' is-off' : ''),
          disabled: disabled ? 'disabled' : null, title: title || null, 'aria-label': label + ' for ' + nameOf(f),
          onclick: ui.guard(function (e) { e.stopPropagation(); change(which, on); }) },
          h('span.check', icon('check', 11)), h('span.tick-text', label));
      }
      // notify: a tap on the name turns it on or off. Off, the name is white; on, bright yellow, with the bell and
      // Notify me on a line below it. An author with an active Tesseract account: a small tesseract before the name
      var nameText = nameOf(f);
      var onNet = !journal && onNetwork(nameText);
      row.appendChild(h('div.logic-head',
        h('button.logic-name', { type: 'button', role: 'switch', 'aria-checked': op.notify ? 'true' : 'false', 'class': op.notify ? 'is-on' : '',
          title: op.notify ? 'Notifying you of new papers: tap to stop' : 'Tap to be notified of new papers',
          'aria-label': 'Notify me of new papers from ' + nameText + (onNet ? ' (on Tesseract)' : ''),
          onclick: ui.guard(function (e) { e.stopPropagation(); change('notify', op.notify); }) },
          h('span.logic-kind', { 'aria-hidden': 'true' }, icon(journal ? 'journal' : 'author', 18)), onNet ? D.tesseractGlow(15, 'logic-net') : null,
          nameText, op.notify ? h('span.logic-bell-on', { 'aria-hidden': 'true' }, '\ud83d\udd14') : null),
        f.fresh ? h('span.person-rel.logic-fresh', plural(f.fresh, 'new paper')) : null));
      // authors: first the author position (it narrows their papers before any keyword), then all papers
      if (!journal) {
        var senior = !!f.senior;
        row.appendChild(h('div.logic-ticks.is-one',
          h('button.logic-switch', { type: 'button', role: 'switch', 'aria-checked': senior ? 'true' : 'false', 'class': senior ? 'is-on' : '',
            title: 'Only papers where they are first, last (senior) or corresponding author', 'aria-label': 'Only first or senior author for ' + nameOf(f),
            onclick: ui.guard(function (e) { e.stopPropagation(); change('senior', senior); }) },
            h('span.switch-track', h('span.switch-knob')), h('span.switch-text', 'Only as first, last or corresponding author'))));
        row.appendChild(h('div.logic-ticks.is-one', tick('Read all papers (no keyword required)', all, 'all', false, 'Every new paper, whatever its keywords')));
      }
      // then the keywords: the global ones (a union with this one's own, when it has some), and its own below
      // the tick says when there are no global keywords to include yet
      row.appendChild(h('div.logic-ticks.is-keys', tick('Include global keywords' + (global.length ? '' : ' (none yet)'), op.global && !all, 'global', all,
        global.length ? null : 'There are no global keywords yet: add them under All ' + kind + 's \u2013 global keywords, above')));
      var useGlobal = op.global && global.length, reads = null;
      if (all) reads = h('span.person-sub', 'Every new paper' + (f.senior ? ' as first, last or corresponding author' : ''));
      else if (!own.length && !useGlobal) reads = h('span.person-sub.is-warn', nothingComes());
      else if (own.length) {
        reads = h('span.person-sub.kw-line', groupsNode(own));
        // every group needs a Concept that does not exist (any more): nothing can match
        var cs = S.concepts(), known = {};
        cs.forEach(function (c) { known[TESS.logic.canonWords(c.name).join(' ')] = c.words.length > 0; });
        var dead = own.every(function (g) { return String(g).split(',').some(function (p) { p = p.trim(); return p.charAt(0) === '@' && !known[TESS.logic.canonWords(p.slice(1)).join(' ')]; }); });
        if (dead && !useGlobal) reads = h('span', reads, h('span.person-sub.is-warn', 'Nothing comes: a Concept these keywords need does not exist. Tap to change them.'));
      }
      if (reads) row.appendChild(h('button.person-row.logic-reads', { type: 'button', onclick: ui.guard(open) },
        h('span.person-text', own.length && !all ? h('span.logic-own-label', journal ? 'This journal\u2019s keywords' : 'This author\u2019s keywords') : null, reads)));
    }
  }

  /**
   * Authors you read who have an active Tesseract account, by name (deactivated members cannot be found): kept here a
   * day, { folded name: [when asked, true/false] }. Asked one name at a time, a moment apart.
   */
  var NET_DAY = 24 * 3600 * 1000;
  function netKnown() { try { return JSON.parse(S.getMeta('reading_on_net', '') || '{}') || {}; } catch (e) { return {}; } }
  function onNetwork(name) {
    if (!member() || !C.state().signedIn) return false;
    var k = netKnown()[C.fold(name)];
    return !!(k && k[1]);
  }
  var netAsking = false;
  function lookUpOnNetwork(names, changed) {
    if (netAsking || !member() || !C.state().signedIn) return;
    var known = netKnown(), now = Date.now();
    var todo = names.filter(function (n, i) { var k = known[C.fold(n)]; return names.indexOf(n) === i && C.fold(n) && !(k && now - k[0] < NET_DAY); });
    if (!todo.length) return;
    netAsking = true;
    var any = false;
    (function next() {
      var name = todo.shift();
      if (!name) { netAsking = false; if (any) changed(); return; }
      var key = C.fold(name);
      C.rpc('search_members', { q: key }, ui.guard(function (err, people) {
        if (err) { netAsking = false; if (any) changed(); return; }   // asked again next time
        // the same name, or the same first and last names (a middle name or initial on one side only)
        var w = key.split(' ');
        var on = (people || []).some(function (x) {
          var xk = C.fold(x.name), xw = xk.split(' ');
          return !x.network_off && (xk === key || (w.length > 1 && xw[0] === w[0] && xw[xw.length - 1] === w[w.length - 1]));
        });
        var k = netKnown();
        if (on !== !!(k[key] && k[key][1])) any = true;
        k[key] = [Date.now(), on];
        S.setMeta('reading_on_net', JSON.stringify(k));
        root.setTimeout(next, 120);
      }));
    })();
  }

  // the new papers after a change to what you read: once, shortly after the last tick
  var askTimer = null, askWho = '';
  function askSoon(who) {
    askWho = who;
    if (askTimer) root.clearTimeout(askTimer);
    askTimer = root.setTimeout(ui.guard(function () { askTimer = null; ui.feedNow('after you changed what you read of ' + askWho); }), 1500);
  }

  // ---------------------------------------------------------------- My network's search: only what is already yours

  var finder = { input: null, clear: null, results: null, timer: null };
  var lastNet = null, lastShares = null;   // as last loaded by My network

  function buildSearch() {
    finder.input = h('input.search-input', { type: 'search', placeholder: 'Search network', 'aria-label': 'Search in your Tesseract network',
      autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', oninput: function () { searchSoon(150); } });
    finder.clear = D.iconButton('close', 'Clear search', ui.guard(function () { setSearch(''); finder.input.focus(); }), 'search-clear');
    finder.clear.hidden = true;
    finder.results = h('div.author-results.local-results');
    return [finder.results];
  }

  function setSearch(text, focus) {
    finder.input.value = text;
    if (focus) root.setTimeout(function () { finder.input.focus(); }, 0);
    searchSoon(0);
  }

  function searchSoon(ms) {
    var text = finder.input.value.trim();
    finder.clear.hidden = !text;
    if (view && view.main) view.main.hidden = !!text;
    if (finder.timer) root.clearTimeout(finder.timer);
    if (!text) { D.clear(finder.results); return; }
    finder.timer = root.setTimeout(ui.guard(runLocal), ms);
  }

  /** People you follow and who follow you, the authors and journals you read, and the papers you shared. */
  function runLocal() {
    var q = C.fold(finder.input.value.trim());
    D.clear(finder.results);
    if (!q) return;
    var words = q.split(/\s+/);
    function has(t) { t = C.fold(t || ''); return words.every(function (w) { return t.indexOf(w) >= 0; }); }
    var any = false;
    // (named group, not section: section is the My network subtab shown, which a shared paper's row switches to Shared)
    function group(title, rows) {
      if (!rows.length) return;
      any = true;
      finder.results.appendChild(h('h2.section-title', title));
      var box = h('div', { role: 'list' });
      rows.forEach(function (r) { box.appendChild(r); });
      finder.results.appendChild(box);
    }
    var seen = {}, people = [];
    if (lastNet) lastNet.following.concat(lastNet.followers).forEach(function (p) {
      if (seen[p.id] || !has([p.name, p.affiliation].join(' '))) return;
      seen[p.id] = true; people.push(personRow(p));
    });
    group('People', people);
    var reads = S.follows().filter(function (f) { return (f.kind === 'author' || f.kind === 'journal') && has(f.label); });
    group('Reading', reads.map(function (f) {
      return h('button.person-row.has-avatar', { type: 'button', role: 'listitem', onclick: ui.guard(function () { ui.manageFollow(f); }) },
        f.kind === 'journal' ? h('span.journal-badge', { 'aria-hidden': 'true' }, icon('journal', 24)) : h('span.scholar-badge', { 'aria-hidden': 'true' }, icon('author', 24)),
        h('span.person-text', h('span.person-name', f.kind === 'author' ? ui.displayName(f.label) : f.label), h('span.person-sub', f.kind === 'journal' ? 'Journal you read' : 'Author you read')));
    }));
    group('Papers you shared', (lastShares || []).filter(function (sh) { return has([sh.title, sh.journal, sh.year, sh.note].join(' ')); }).map(function (sh) {
      return h('button.share-row', { type: 'button', role: 'listitem', onclick: ui.guard(function () { section = 'shared'; setSearch(''); render(); }) },
        h('span.share-text.flush', h('span.share-title', sh.title), h('span.share-sub', [sh.journal, sh.year].filter(function (x) { return x; }).join(', '))));
    }));
    if (!any) finder.results.appendChild(h('p.note-line', 'Nothing in your network, reading or shares matches. To find new authors, journals and papers, use Search.'));
  }

  // ---------------------------------------------------------------- finding authors and journals online (the Search tab)

  var found = { seq: 0, syncs: [] };

  /** Re-reads the Read and Follow buttons of the search results (after a follow changed somewhere). */
  function syncFound() { found.syncs.forEach(function (f) { f(); }); }

  function resultRow(main, actions) {
    return h('div.result-row', { role: 'listitem' }, main, h('span.result-actions', actions));
  }

  /** The yellow Read button; Reading once on. on() says whether it is on, tap() opens the reading choices. */
  function readToggle(on, tap) {
    var b = h('button.btn.btn-small.read-btn', { type: 'button', onclick: ui.guard(function (e) { e.stopPropagation(); tap(); }) });
    function sync() { var v = on(); b.textContent = v ? 'Reading' : 'Read'; b.classList[v ? 'add' : 'remove']('is-on'); b.setAttribute('aria-pressed', v ? 'true' : 'false'); }
    sync();
    found.syncs.push(sync);
    return b;
  }

  /**
   * Network members, journals and published authors for text (with papers about kw), into host. Journals and
   * authors get a Read button; members also Follow.
   */
  function findOnline(text, kw, host) {
    var seq = ++found.seq;
    found.syncs = [];
    D.clear(host);
    if (text.length < 2) return;
    var onNet = member() && C.state().signedIn;
    var netSec = h('div', { role: 'list' });
    var jSec = h('div', { role: 'list' });
    var pubSec = h('div', { role: 'list' });
    var status = h('div.online-status.is-small', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Finding authors and journals\u2026'));
    host.appendChild(netSec); host.appendChild(jSec); host.appendChild(status); host.appendChild(pubSec);
    var waiting = 2;
    function landed() { if (--waiting <= 0 && status.parentNode) status.parentNode.removeChild(status); }
    if (!kw.length && O.findJournals) {
      O.findJournals(text, ui.guard(function (err, list) {
        if (seq !== found.seq) return;
        landed();
        if (err || !list || !list.length) return;
        jSec.appendChild(h('h2.section-title', 'Journals'));
        list.slice(0, 4).forEach(function (j) {
          jSec.appendChild(resultRow(
            h('button.person-row.has-avatar', { type: 'button', onclick: ui.guard(function () { ui.followSource(j); }) },
              h('span.journal-badge', { 'aria-hidden': 'true' }, icon('journal', 24)),
              h('span.person-text', h('span.person-name', j.name),
                h('span.person-sub', [j.publisher, j.works ? j.works.toLocaleString('en') + ' papers' : ''].filter(Boolean).join(', ')))),
            [readToggle(function () { return ui.journalFollowing(j); }, function () { ui.followSource(j); })]));
        });
      }));
    } else landed();
    if (onNet) {
      waiting++;
      C.rpc('search_members', { q: C.fold(text) }, ui.guard(function (err, list) {
        if (seq !== found.seq) return;
        landed();
        if (err || !list || !list.length) return;
        netSec.appendChild(h('h2.section-title', 'On Tesseract'));
        list.forEach(function (p) {
          var mine = C.state().user === p.id;
          var fb = mine ? null : h('button.btn.btn-small.btn-outline.follow-net', { type: 'button' });
          function syncF() { if (!fb) return; fb.textContent = p.i_follow ? 'Following' : 'Follow'; fb.classList[p.i_follow ? 'add' : 'remove']('is-on'); fb.setAttribute('aria-pressed', p.i_follow ? 'true' : 'false'); }
          if (fb) {
            fb.addEventListener('click', ui.guard(function (e) { e.stopPropagation(); if (p.i_follow) unfollow(p, syncF); else follow(p, syncF); }));
            syncF();
          }
          var rb = mine ? null : readToggle(function () { return !!paperFollowOf(p); }, function () { readAuthor(p, syncFound); });
          netSec.appendChild(resultRow(personRow(p), [rb, fb].filter(Boolean)));
        });
      }));
    }
    O.findAuthors(text, kw, ui.guard(function (res) {
      if (seq !== found.seq) return;
      landed();
      if (!res.authors.length) {
        if (kw.length || res.note) pubSec.appendChild(h('p.note-line', res.note || ('Nobody called \u201c' + text + '\u201d has papers mentioning ' + kw.join(' or ') + '.')));
        return;
      }
      pubSec.appendChild(h('h2.section-title', 'Published authors'));
      pubSec.appendChild(h('p.note-line.flush.online-note', plural(res.authors.length, 'person', 'people') + (kw.length ? ' with papers mentioning ' + kw.join(' or ') : '') + '. Read one to get their new papers, or open them to see their papers.'));
      var shown = 0, more = null;
      function add(a) {
        var rb = ui.readButton(a, kw);
        found.syncs.push(rb.sync);
        pubSec.insertBefore(resultRow(
          h('button.person-row.has-avatar', { type: 'button', onclick: ui.guard(function () { ui.openPerson(a, null, kw); }) },
            h('span.scholar-badge', { 'aria-hidden': 'true' }, icon('author', 24)),
            h('span.person-text', h('span.person-name', a.name),
              a.institution ? h('span.person-sub', a.institution) : null,
              h('span.person-sub', [a.matching ? plural(a.matching, 'matching paper') + ' of ' + a.works : plural(a.works, 'paper'), a.topics.slice(0, 2).join(', ')].filter(function (x) { return x; }).join(' \u2013 ')))),
          [rb.node]), more);
      }
      res.authors.slice(0, 5).forEach(add);
      shown = Math.min(5, res.authors.length);
      if (res.authors.length > shown) {
        more = h('button.btn.btn-quiet.btn-block.more-authors', { type: 'button', onclick: ui.guard(function () {
          res.authors.slice(shown).forEach(add);
          more.parentNode.removeChild(more);
        }) }, 'Show ' + plural(res.authors.length - shown, 'more author'));
        pubSec.appendChild(more);
      }
    }));
  }

  function render() {
    if (!view) return;
    var st = C.state();
    D.clear(view.main);
    if (!st.configured) {
      view.main.appendChild(h('div.empty.empty-compact', D.placeholder(72), h('h2.empty-title', 'The network is not set up'),
        h('p.empty-text', 'This version of Tesseract is not connected to the authors\u2019 network yet. Your library works as before. The authors and journals you read are under Search logic, Reading authors and Reading journals.')));
      return;
    }
    if (!st.signedIn) { if (member()) setMember(null); renderJoin(); return; }
    if (join.askPassword) { renderSetPassword(); return; }
    if (member()) { renderMember(); checkTermsSoon(); }
    else renderVerify(st);
  }

  // ---------------------------------------------------------------- joining

  /** A new password, typed twice. done(password) */
  function passwordFields() {
    var a = h('input.input', { type: 'password', autocomplete: 'new-password', placeholder: 'At least 8 characters', 'aria-label': 'New password' });
    var b = h('input.input', { type: 'password', autocomplete: 'new-password', placeholder: 'The same again', 'aria-label': 'New password again' });
    return { a: a, b: b, nodes: [h('label.field', h('span.field-label', 'New password'), a), h('label.field', h('span.field-label', 'Again'), b)],
      value: function () {
        if (a.value.length < 8) { D.toast('A password needs at least 8 characters'); a.focus(); return null; }
        if (a.value !== b.value) { D.toast('The two passwords are not the same'); b.focus(); return null; }
        return a.value;
      } };
  }

  function savePassword(pw, btn, done) {
    btn.disabled = true;
    C.setPassword(pw, ui.guard(function (err, data) {
      btn.disabled = false;
      if (err) {
        var weak = data && /weak|short|characters/i.test(String(data.msg || data.message || data.error_code || ''));
        D.toast(weak ? 'Choose a longer or less common password' : err.message);
        return;
      }
      S.setMeta('has_password', '1');
      D.toast('Password saved. Next time, sign in with it.');
      done();
    }));
  }

  /** Right after the first sign-in by code (or a code for a forgotten password): a password, for every later sign-in. */
  function renderSetPassword() {
    var f = passwordFields();
    var save = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Save password');
    function next() { join.askPassword = false; render(); }
    save.addEventListener('click', ui.guard(function () { var pw = f.value(); if (pw) savePassword(pw, save, next); }));
    f.b.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save.click(); } });
    view.main.appendChild(h('div.join',
      h('h2.join-title', 'Choose a password'),
      h('p.join-text', 'From now on you sign in with ' + (C.state().email || 'your email address') + ' and this password; no more codes. If you forget it, an emailed code lets you choose a new one.'),
      f.nodes, save,
      h('div.join-again', h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(next) }, 'Not now'))));
    root.setTimeout(function () { f.a.focus(); }, 60);
  }

  /** Set or change the password from the profile. */
  // ---------------------------------------------------------------- joining: sign up, or sign in to a Tesseract account
  // Sign up: an institutional address; then a corresponding author picks their papers (found by that address), or a
  // co-author picks a paper and the corresponding author who will confirm them. Then the address is proved with an
  // emailed code, a password is chosen, and the membership is checked (or the confirmation asked for).

  /** What the person chose before proving their address, kept across a restart: { route, pmids } or { route: 'coauthor', ... }. */
  function joinPlan() { try { return JSON.parse(S.getMeta('join_plan', '') || 'null'); } catch (e) { return null; } }
  function setJoinPlan(p) { S.setMeta('join_plan', p ? JSON.stringify(p) : ''); }

  function joinIntro() {
    return [
      h('h2.join-title', 'Join the Tesseract network'),
      h('p.help-note.join-note.join-optional', 'Joining is optional. Without an account, Tesseract still organises your papers and keeps you up to date on new publications on the authors, journals and topics you follow.'),
      h('p.join-text', 'If you join, you can follow other researchers on the network, see the papers they share, and send papers privately to your network or share them publicly. ',
        h('strong.join-stress', 'There is no public posting.'))];
  }
  function joinStep(name) { join.step = name; render(); }
  function backTo(name, label) {
    return h('div.join-again', h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () { joinStep(name); }) }, label || 'Back'));
  }
  function emailBox(auto) {
    var box = h('input.input', { type: 'email', inputmode: 'email', autocomplete: auto || 'email', autocapitalize: 'none', spellcheck: 'false',
      placeholder: 'you@university.edu', 'aria-label': 'Email address' });
    box.value = join.email || '';
    return box;
  }
  /** A personal mail service's address, not an institution's (the server has the full list). */
  function freeMailAddress(addr) { return /@(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|aol|proton|protonmail|pm|gmx|web|mail|yandex|qq|163|126)\.[a-z.]+$/.test(addr || ''); }
  function onEnter(input, fn) { input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ui.guard(fn)(); } }); }

  function renderJoin() {
    var body = view.main;
    if (!join.email) { try { join.email = C.state().lastEmail || ''; } catch (e) { /* no saved address */ } }
    var s = join.step || 'start';
    if (s === 'signin') renderSignIn(body);
    else if (s === 'email') renderSignUpEmail(body);
    else if (s === 'role') renderRole(body);
    else if (s === 'author') renderAuthorPapers(body);
    else if (s === 'coauthor') renderCoauthorStart(body);
    else if (s === 'coauthor-info') renderCoauthorInfo(body);
    else if (s === 'code') renderCode(body);
    else renderStart(body);
  }

  function renderStart(body) {
    body.appendChild(h('div.join', joinIntro(),
      h('p.join-text', 'Who can join: scholars who are the corresponding author of a published paper sign up directly, verified by the email address on it. Co-authors of published papers join once a corresponding author of one of those papers, at their institute, confirms them.'),
      h('button.btn.btn-primary.btn-block.join-big', { type: 'button', onclick: ui.guard(function () { joinStep('email'); }) }, 'Sign up with institutional email'),
      h('button.btn.btn-outline.btn-block.join-big', { type: 'button', onclick: ui.guard(function () { joinStep('signin'); }) }, 'I have a Tesseract account'),
      h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () { join.purpose = 'signup'; join.sent = false; join.invited = true; joinStep('code'); }) },
        'I was invited: activate my account')));
  }

  function renderSignIn(body) {
    var email = emailBox('username');
    var pw = h('input.input', { type: 'password', autocomplete: 'current-password', placeholder: 'Password', 'aria-label': 'Password' });
    var go = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Sign in');
    function submit() {
      var addr = email.value.trim().toLowerCase();
      if (!C.validEmail(addr)) { D.toast('Enter your email address'); email.focus(); return; }
      if (!pw.value) { D.toast('Enter your password'); pw.focus(); return; }
      go.disabled = true;
      C.signInPassword(addr, pw.value, ui.guard(function (err) {
        go.disabled = false;
        if (err) { D.toast(err.kind === 'network' || err.kind === 'limit' || err.kind === 'old' ? err.message : 'The email address or the password is not right.'); return; }
        join.email = addr; join.step = '';
        S.setMeta('has_password', '1');
        setMember(null);
        S.setMeta('people_seen', '');
        render();
      }));
    }
    go.addEventListener('click', ui.guard(submit));
    onEnter(pw, submit);
    body.appendChild(h('div.join',
      h('h2.join-title', 'Sign in to Tesseract'),
      h('label.field', h('span.field-label', 'Email address'), email),
      h('label.field', h('span.field-label', 'Password'), pw),
      go,
      h('div.join-again',
        h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () {
          join.email = email.value.trim().toLowerCase() || join.email;
          join.purpose = 'reset'; join.sent = false; joinStep('code');
        }) }, 'I forgot my password'),
        h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () { joinStep(''); }) }, 'Back'))));
    root.setTimeout(function () { (email.value ? pw : email).focus(); }, 60);
  }

  function renderSignUpEmail(body) {
    var email = emailBox();
    var go = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Continue');
    function submit() {
      var addr = email.value.trim().toLowerCase();
      if (!C.validEmail(addr)) { D.toast('Enter your email address'); email.focus(); return; }
      join.email = addr;
      joinStep('role');
    }
    go.addEventListener('click', ui.guard(submit));
    onEnter(email, submit);
    body.appendChild(h('div.join',
      h('h2.join-title', 'Sign up with institutional email'),
      h('p.join-text', 'Your address at your university, hospital or institute: the one on your papers, if you are a corresponding author.'),
      h('label.field', h('span.field-label', 'Institutional email address'), email),
      go, backTo('')));
    root.setTimeout(function () { email.focus(); }, 60);
  }

  function renderRole(body) {
    body.appendChild(h('div.join',
      h('h2.join-title', 'How should we verify you?'),
      h('p.join-text', h('b', join.email)),
      h('button.choice.join-role', { type: 'button', onclick: ui.guard(function () { joinStep('author'); }) },
        h('span.choice-main', h('span.choice-title', 'I am a published corresponding author'),
          h('span.choice-sub', 'Tesseract finds the journal papers that give this address for correspondence; you choose yours.'))),
      h('button.choice.join-role', { type: 'button', onclick: ui.guard(function () { joinStep('coauthor'); }) },
        h('span.choice-main', h('span.choice-title', 'I am a co-author, to be verified by a colleague'),
          h('span.choice-sub', 'The corresponding author of a paper you published together confirms you. Their institutional email must end in the same domain as yours (for example, both @erasmusmc.nl).'))),
      backTo('email', 'Change the address')));
  }

  /** Several to tick: [{ title, sub, data }]; onChange(list of data ticked). */
  function tickList(items, label, onChange) {
    var list = h('div.choices', { role: 'group', 'aria-label': label });
    var on = [];
    items.forEach(function (it, i) {
      var node = h('button.choice.is-multi', { type: 'button', role: 'checkbox', 'aria-checked': 'false', onclick: ui.guard(function () {
        var k = on.indexOf(i);
        if (k >= 0) on.splice(k, 1); else on.push(i);
        node.classList.toggle('is-on', k < 0);
        node.setAttribute('aria-checked', k < 0 ? 'true' : 'false');
        onChange(on.map(function (j) { return items[j].data; }));
      }) }, h('span.choice-dot.is-box'), h('span.choice-main', h('span.choice-title', it.title), it.sub ? h('span.choice-sub', it.sub) : null));
      list.appendChild(node);
    });
    return list;
  }
  function paperLine(p) { return [p.journal, p.year, p.pmid ? 'PMID ' + p.pmid : ''].filter(Boolean).join(' \u00b7 '); }

  function renderAuthorPapers(body) {
    var box = h('div.join', h('h2.join-title', 'Your papers as corresponding author'));
    body.appendChild(box);
    var status = h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Looking for ' + join.email + ' on PubMed\u2026'));
    box.appendChild(status);
    box.appendChild(backTo('role'));
    var asked = join.email;
    C.lookup('author_papers', { email: join.email }, ui.guard(function (err, r) {
      if (!isRoot() || join.step !== 'author' || join.email !== asked) return;
      if (status.parentNode) status.parentNode.removeChild(status);
      var back = box.lastChild;
      if (err) { box.insertBefore(h('p.join-note', err.message), back); return; }
      if (!r.papers.length) {
        box.insertBefore(h('div',
          h('p.join-text', 'No PubMed journal paper gives ', h('b', join.email), ' as the corresponding author\u2019s address (preprints do not count).'),
          h('button.btn.btn-primary.btn-block', { type: 'button', onclick: ui.guard(function () { joinStep('coauthor'); }) }, 'I am a co-author instead'),
          h('button.btn.btn-outline.btn-block', { type: 'button', onclick: ui.guard(function () { joinStep('email'); }) }, 'Use another address')), back);
        return;
      }
      var picked = [];
      var go = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Choose at least one');
      box.insertBefore(h('p.join-text', 'Tick the papers that are yours (at least one).'), back);
      box.insertBefore(tickList(r.papers.map(function (p) { return { title: p.title, sub: p.name + ' \u2013 ' + paperLine(p), data: p }; }), 'Your papers',
        function (list) { picked = list; go.disabled = !list.length; go.textContent = list.length ? 'Continue with ' + (list.length === 1 ? 'this paper' : list.length + ' papers') : 'Choose at least one'; }), back);
      go.addEventListener('click', ui.guard(function () {
        if (!picked.length) return;
        setJoinPlan({ route: 'author', email: join.email, pmids: picked.map(function (p) { return p.pmid; }) });
        join.purpose = 'signup'; join.sent = false;
        joinStep('code');
      }));
      box.insertBefore(go, back);
    }));
  }

  /**
   * A co-author finds the paper, says which author they are, and checks the corresponding author's address found on it.
   * done(plan): { pmid, title, journal, year, name, endorser_name, endorser_email }
   */
  function coauthorPicker(done) {
    var wrap = h('div.endorse');
    var query = h('input.input', { type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: 'PubMed link, PMID or DOI', 'aria-label': 'Your paper: PubMed link, PMID or DOI' });
    var search = h('button.btn.btn-outline.btn-block', { type: 'button' }, 'Find the paper');
    var results = h('div.endorse-results');
    function run() {
      var q = query.value.trim();
      if (q.length < 2) { query.focus(); return; }
      search.disabled = true;
      D.clear(results);
      results.appendChild(h('p.note-line.flush', 'Looking it up on PubMed\u2026'));
      C.lookup('paper_contacts', { query: U.cleanDoi(q) && !/pubmed/i.test(q) ? U.cleanDoi(q) : q }, ui.guard(function (err, r) {
        search.disabled = false;
        D.clear(results);
        if (err) { results.appendChild(h('p.join-note', err.message)); return; }
        var p = r.paper;
        results.appendChild(h('div.join-paper', h('b', p.title), h('span.choice-sub', paperLine(p))));
        if (!r.contacts.length) {
          results.appendChild(h('p.join-note', 'This paper gives no institutional address for its corresponding author, so Tesseract cannot ask them. Choose another paper of yours.'));
          return;
        }
        var contact = r.contacts.length === 1 ? r.contacts[0] : null, me = null;
        var contactNames = r.contacts.map(function (c) { return c.name; });
        var others = r.authors.filter(function (a) { return contactNames.indexOf(a) < 0; });
        var confirmBox = h('div.join-confirm');
        function paintConfirm() {
          D.clear(confirmBox);
          if (!contact || !me) return;
          confirmBox.appendChild(h('p.join-text', 'Is this the corresponding author\u2019s email address?'));
          confirmBox.appendChild(h('p.join-text.join-who', h('b', contact.name), h('br'), contact.email));
          confirmBox.appendChild(h('button.btn.btn-primary.btn-block', { type: 'button', onclick: ui.guard(function () {
            done({ pmid: p.pmid, title: p.title, journal: p.journal, year: p.year, name: me, endorser_name: contact.name, endorser_email: contact.email });
          }) }, 'Yes, that is right'));
          confirmBox.appendChild(h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () {
            D.clear(confirmBox);
            confirmBox.appendChild(h('p.join-note', 'Tesseract can only reach the corresponding author at the address printed on the paper. ' +
              (r.contacts.length > 1 ? 'Choose another of its contact authors above, or another paper of yours.' : 'Choose another paper you published together.')));
          }) }, 'No'));
        }
        results.appendChild(h('h3.section-title', 'Which author are you?'));
        results.appendChild(choiceList(others.map(function (a) { return { name: a, data: a }; }), 'Which author are you?', function (it) { me = it.data; paintConfirm(); }));
        if (r.contacts.length > 1) {
          results.appendChild(h('h3.section-title', 'Who should confirm you?'));
          results.appendChild(choiceList(r.contacts.map(function (c) { return { name: c.name, sub: c.email, data: c }; }), 'Who should confirm you?', function (it) { contact = it.data; paintConfirm(); }));
        }
        results.appendChild(confirmBox);
      }));
    }
    search.addEventListener('click', ui.guard(run));
    onEnter(query, run);
    wrap.appendChild(h('p.join-text', 'Find a paper you published together with its corresponding author: paste its PubMed link, PMID or DOI.'));
    wrap.appendChild(h('label.field', h('span.field-label', 'Your paper'), query));
    wrap.appendChild(search);
    wrap.appendChild(results);
    return wrap;
  }

  function renderCoauthorStart(body) {
    if (freeMailAddress(join.email)) {
      body.appendChild(h('div.join', h('h2.join-title', 'Verified by your corresponding author'),
        h('p.join-text', h('b', join.email), ' is a personal address. Co-authors sign up with their institutional address, so that their corresponding author can recognise it.'),
        h('button.btn.btn-primary.btn-block', { type: 'button', onclick: ui.guard(function () { joinStep('email'); }) }, 'Use another address'), backTo('role')));
      return;
    }
    body.appendChild(h('div.join', h('h2.join-title', 'Verified by your corresponding author'),
      coauthorPicker(function (plan) { plan.route = 'coauthor'; plan.email = join.email; setJoinPlan(plan); joinStep('coauthor-info'); }),
      backTo('role')));
  }

  function renderCoauthorInfo(body) {
    var plan = joinPlan() || {};
    body.appendChild(h('div.join', h('h2.join-title', 'Let ' + plan.endorser_name + ' know'),
      h('p.join-text', 'Please get in touch with ', h('b', plan.endorser_name), ' (', plan.endorser_email, '), with whom you published ',
        h('i', plan.title), ', and ask them to confirm that you are a co-author and that ', h('b', join.email), ' is your address.'),
      h('p.join-text', 'Next, confirm your own address with a code. Tesseract then emails them a link to confirm you.'),
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: ui.guard(function () { join.purpose = 'signup'; join.sent = false; joinStep('code'); }) }, 'Confirm my address'),
      backTo('coauthor')));
  }

  /** The address proved with an emailed code: for signing up, or for a new password. */
  function renderCode(body) {
    var reset = join.purpose === 'reset';
    var sent = !!join.sent;
    var box = sent
      ? h('input.input.code-input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '12',
          placeholder: 'Code sent to ' + join.email, 'aria-label': 'Code sent to ' + join.email })
      : emailBox();
    var go = h('button.btn.btn-primary.btn-block', { type: 'button' }, sent ? (reset ? 'Continue' : 'Confirm') : 'Email me a code');
    // joining: the terms are accepted before the code is sent (recorded on the account once the code is confirmed)
    var terms = !sent && !reset ? termsTick(function (on) { go.disabled = !on; }) : null;
    if (terms) go.disabled = !terms.on();
    function sendTo(addr) {
      go.disabled = true;
      C.sendCode(addr, ui.guard(function (err) {
        go.disabled = false;
        if (err) { D.toast(err.message); return; }
        join.email = addr; join.sent = true;
        render();
        var c = view.main.querySelector('.join .input');
        if (c) c.focus();
      }));
    }
    function submit() {
      if (!sent) {
        if (terms && !terms.on()) { D.toast('Accept the Terms of Use and Privacy Notice first'); return; }
        var addr = box.value.trim().toLowerCase();
        if (!C.validEmail(addr)) { D.toast('Enter your email address'); box.focus(); return; }
        sendTo(addr);
        return;
      }
      var c = box.value.replace(/\s+/g, '');
      if (!/^\d{6,10}$/.test(c)) { D.toast('Enter the code from the email'); box.focus(); return; }
      go.disabled = true;
      C.verify(join.email, c, ui.guard(function (err) {
        go.disabled = false;
        if (err) { D.toast(err.kind === 'signin' || err.kind === 'server' ? 'That code is not right or has expired.' : err.message); return; }
        join.sent = false; join.step = '';
        join.askPassword = true;   // a password from now on (or a new one, after a forgotten one)
        setMember(null);   // whoever was cached before (say, from a restored backup) is checked afresh
        S.setMeta('people_seen', '');
        render();
      }));
    }
    go.addEventListener('click', ui.guard(submit));
    onEnter(box, submit);
    var plan = joinPlan();
    body.appendChild(h('div.join',
      h('h2.join-title', reset ? 'Reset your password' : join.invited ? 'Activate your account' : 'Confirm your address'),
      h('p.join-text', sent ? 'We emailed a code to ' + join.email + '. It can take a minute; check the spam folder too.'
        : reset ? 'We email you a code; with it you choose a new password.'
        : join.invited ? 'Use the address your invite was sent to. We email you a code to show it is yours, and your account is ready.'
        : 'We email you a code to show the address is yours.'),
      h('label.field', h('span.field-label', sent ? 'Code' : 'Email address'), box),
      terms ? terms.node : null,
      go,
      h('div.join-again',
        sent ? h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () { sendTo(join.email); }) }, 'Send a new code') : null,
        h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () {
          join.sent = false;
          joinStep(reset ? 'signin' : plan && plan.route === 'coauthor' ? 'coauthor-info' : plan ? 'author' : '');
        }) }, 'Back'))));
    if (!sent && reset && join.email) root.setTimeout(function () { box.focus(); }, 60);
  }

  // ---------------------------------------------------------------- verification

  function waiting(text) {
    D.clear(view.main);
    view.main.appendChild(h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', text)));
  }

  function welcome(m) {
    setMember(m);
    setJoinPlan(null);
    C.schedule(true);
    S.setMeta('people_seen', '');
    // the whole profile from the account (the check above gives only name and papers): the network switch, library
    // sharing and messages as they were set, on this device or another, before anything shows them
    profileFresh = true;
    C.rpc('me', {}, ui.guard(function (err, fresh) {
      if (!err && fresh) { setMember(fresh); m = fresh; }
      poll();   // sets the starting point for "new" followers and messages
      render();
      (ui.afterTour || function (fn) { fn(); })(function () {
        D.dialog({ title: 'Welcome, ' + m.name, cancel: 'Start',
          body: 'You are verified as ' + (m.route === 'endorsed' ? 'a coauthor.' : 'a corresponding author.') + ' Find colleagues by name and follow them. ' +
            (m.network_off === false ? 'Your Tesseract network is active.' : 'Your network is off until you switch it on in Profile: until then nobody can find you on Tesseract.') });
      });
    }));
  }

  function renderVerify(st) {
    waiting('Checking your membership\u2026');
    C.fn('status', null, ui.guard(function (err, s) {
      if (!isRoot()) return;
      if (err) { if (!signedOutBy(err)) problem(err.message); return; }
      if (s.terms && !s.terms.accepted) {
        // ticked on this device before the code was sent: recorded now; otherwise asked here
        if (S.getMeta('terms_ticked', '') === TERMS_VERSION) recordTerms(function (ok) { if (ok) renderVerify(st); });
        else renderTerms(function () { renderVerify(st); });
        return;
      }
      if (s.terms) S.setMeta('terms_accepted', TERMS_VERSION);
      if (s.member) { welcome(s.member); return; }
      if (s.endorsement && s.endorsement.status === 'pending') { setJoinPlan(null); renderPending(s); return; }
      var plan = joinPlan();
      if (plan && plan.email && plan.email !== s.email) plan = null;   // chosen for another address
      if (plan && plan.route === 'coauthor') { renderAskCoauthor(s, plan); return; }
      waiting('Looking for ' + s.email + ' on PubMed\u2026');
      C.fn('check_author', plan && plan.pmids ? { pmids: plan.pmids } : null, ui.guard(function (err2, r) {
        if (!isRoot()) return;
        if (err2 && err2.kind === 'terms') { renderTerms(function () { renderVerify(st); }); return; }
        if (err2) { if (!signedOutBy(err2)) problem(err2.message); return; }
        if (r.found) welcome(r.member);
        else renderNotFound(s);
      }));
    }));
  }

  /** The co-author's address is proved: Tesseract asks the corresponding author to confirm them. */
  function renderAskCoauthor(s, plan) {
    D.clear(view.main);
    var send = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Send the request');
    send.addEventListener('click', ui.guard(function () {
      send.disabled = true;
      C.fn('request_coauthor', { pmid: plan.pmid, endorser_email: plan.endorser_email, name: plan.name }, ui.guard(function (err, res) {
        send.disabled = false;
        if (err) { if (!signedOutBy(err)) D.toast(err.message); return; }
        setJoinPlan(null);
        D.toast('Request sent to ' + res.endorser);
        render();
      }));
    }));
    view.main.appendChild(h('div.join',
      h('h2.join-title', 'Your address is confirmed'),
      h('p.join-text', 'We are now going to email your co-author ', h('b', plan.endorser_name), ' (', plan.endorser_email, ') to confirm that you, ',
        plan.name, ', are a co-author of ', h('i', plan.title), ' and that ', h('b', s.email), ' is your address.'),
      h('p.join-text', 'They have 48 hours to confirm. You can use the network as soon as they do.'),
      send,
      h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () { setJoinPlan(null); render(); }) }, 'Choose another paper')));
  }

  function problem(text) {
    D.clear(view.main);
    view.main.appendChild(h('div.empty', h('h2.empty-title', 'Could not check your membership'), h('p.empty-text', text),
      h('button.btn.btn-outline', { type: 'button', onclick: ui.guard(render) }, 'Try again')));
  }

  /** Signed in, but not a corresponding author by PubMed: a co-author can be confirmed by theirs. */
  function renderNotFound(s) {
    var body = view.main;
    D.clear(body);
    var e = s.endorsement;
    var box = h('div.join',
      h('h2.join-title', 'Not found as a corresponding author'),
      h('p.join-text', h('b', s.email), ' is not the contact address on any PubMed journal paper (preprints do not count).'),
      e && e.status === 'declined' ? h('p.join-note', e.endorser + ' declined your last request.') : null,
      e && e.status === 'expired' ? h('p.join-note', 'Your last request to ' + e.endorser + ' expired.') : null,
      h('p.join-text', 'If you are a co-author of a paper, its corresponding author can confirm you.'),
      s.free_mail ? h('p.join-note', 'Co-authors join with their institutional address; sign out and sign up with it.') :
        coauthorPicker(function (plan) { plan.route = 'coauthor'; plan.email = s.email; setJoinPlan(plan); render(); }));
    if (s.free_mail) box.appendChild(h('button.btn.btn-outline.btn-block', { type: 'button', onclick: ui.guard(function () { signOut(); }) }, 'Sign out'));
    box.appendChild(h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(render) }, 'Check PubMed again'));
    body.appendChild(box);
  }

  function choiceList(items, label, onPick) {
    var list = h('div.choices', { role: 'radiogroup', 'aria-label': label });
    items.forEach(function (it) {
      var node = h('button.choice', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: ui.guard(function () {
        var all = list.querySelectorAll('.choice');
        for (var i = 0; i < all.length; i++) { all[i].classList.remove('is-on'); all[i].setAttribute('aria-checked', 'false'); }
        node.classList.add('is-on');
        node.setAttribute('aria-checked', 'true');
        onPick(it);
      }) }, h('span.choice-dot'), h('span.choice-main', h('span.choice-title', it.name), it.sub ? h('span.choice-sub', it.sub) : null));
      list.appendChild(node);
    });
    return list;
  }

  // ---------------------------------------------------------------- a corresponding author invites co-authors

  function openInvite() {
    var status = h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Finding your papers on PubMed\u2026'));
    var left = h('p.invite-left');
    var papersBox = h('div.invite-papers');
    var others = h('div.invite-others');
    var send = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Choose who to invite');
    var v = ui.frame('Invite researchers', null, [h('div.invite-wrap',
      h('p.join-text.invite-lead', 'Invite co-authors of your papers, or other researchers at your institution. They get an invite at their institutional address, and join already confirmed.'),
      left, status, papersBox, others)], send);
    ui.push(v);
    var domain = '', paper = null, rows = [], colleagues = [], maxLeft = 0;
    function ticked() { return rows.filter(function (x) { return x.on; }).concat(colleagues.filter(function (x) { return x.on; })); }
    function sync() {
      var on = ticked();
      var ready = on.length && on.every(function (x) { return /^[a-z0-9][a-z0-9._%+'-]{0,63}$/i.test(x.local.value.trim()); });
      send.disabled = !ready;
      send.textContent = on.length ? 'Send ' + (on.length === 1 ? 'an invite' : on.length + ' invites') : 'Choose who to invite';
      left.textContent = 'You can invite ' + (maxLeft - on.length) + ' more ' + (maxLeft - on.length === 1 ? 'researcher' : 'researchers') + ' from your institution.';
    }
    function mailField(label) {
      var local = h('input.input.input-local', { type: 'text', inputmode: 'email', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false',
        placeholder: 'their.name', 'aria-label': label + '\u2019s address before the @' });
      local.addEventListener('input', sync);
      return local;
    }
    function personRow(x, sub) {
      x.local = x.local || mailField(x.name);
      x.mail = h('div.invite-mail', { hidden: !x.on }, h('span.input-split', x.local, h('span.input-suffix', '@' + domain)));
      x.node = h('div.invite-row', { 'class': x.on ? 'is-on' : '' },
        h('button.invite-pick', { type: 'button', role: 'checkbox', 'aria-checked': x.on ? 'true' : 'false', onclick: ui.guard(function () {
          if (!x.on && ticked().length >= maxLeft) { D.toast(maxLeft ? 'You can invite ' + maxLeft + ' researchers in all' : 'You have used your invites'); return; }
          x.on = !x.on;
          x.node.classList[x.on ? 'add' : 'remove']('is-on');
          x.node.firstChild.setAttribute('aria-checked', x.on ? 'true' : 'false');
          x.mail.hidden = !x.on;
          if (x.on) x.local.focus();
          sync();
        }) }, h('span.pick-box', h('span.check', icon('check', 16))),
          h('span.invite-who', h('span.invite-name', x.name), sub ? h('span.invite-aff', sub) : null)),
        x.mail);
      return x.node;
    }
    function showPaper(p) {
      paper = p; rows = [];
      D.clear(papersBox);
      papersBox.appendChild(h('div.pcard.invite-paper', h('div.pcard-head', h('span.pcard-title', p.title),
        h('span.pcard-meta', p.year ? '(' + p.year + ') ' : '', p.journal ? h('i', p.journal) : null))));
      papersBox.appendChild(h('p.invite-ok', icon('check', 16), h('span', 'Your address ', h('b', C.state().email || ('@' + domain)), ' is on this paper as corresponding author')));
      if (!p.authors.length) papersBox.appendChild(h('p.note-line', 'This paper has no other authors.'));
      else {
        papersBox.appendChild(h('h3.section-title', 'Co-authors'));
        p.authors.forEach(function (a) {
          var x = { name: a.name, on: false };
          rows.push(x);
          papersBox.appendChild(personRow(x, a.affiliation));
        });
      }
      if (choose) papersBox.appendChild(h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () { choose(); }) }, 'Choose another paper'));
      sync();
    }
    function drawOthers() {
      D.clear(others);
      others.appendChild(h('h3.section-title', 'Someone else at your institution'));
      var list = h('div');
      colleagues.forEach(function (x) { list.appendChild(personRow(x, 'Not on this paper')); });
      others.appendChild(list);
      var name = h('input.input', { type: 'text', autocomplete: 'off', placeholder: 'Their name', 'aria-label': 'Name of someone else to invite' });
      var add = h('button.btn.btn-outline.tag-plus', { type: 'button', 'aria-label': 'Add this person' }, icon('plus', 20));
      add.addEventListener('click', ui.guard(function () {
        var n = name.value.trim().replace(/\s+/g, ' ');
        if (n.length < 2) { name.focus(); return; }
        if (ticked().length >= maxLeft) { D.toast(maxLeft ? 'You can invite ' + maxLeft + ' researchers in all' : 'You have used your invites'); return; }
        colleagues.push({ name: n, on: true, colleague: true });
        drawOthers();
        var last = colleagues[colleagues.length - 1];
        last.local.focus();
        sync();
      }));
      others.appendChild(h('div.picker-new', name, add));
      others.appendChild(h('p.help-note.note-line.invite-foot', 'Addresses end in your own institution\u2019s domain, so invites reach institutional accounts only.'));
    }
    var choose = null;
    C.fn('my_papers', null, ui.guard(function (err, r) {
      D.clear(status);
      if (err) { status.appendChild(h('p', err.message)); return; }
      domain = r.domain;
      maxLeft = typeof r.invites_left === 'number' ? r.invites_left : 7;
      sync();
      if (!maxLeft) { left.textContent = 'You have used your 7 invites.'; return; }
      drawOthers();
      if (!r.papers.length) { status.appendChild(h('p', 'No PubMed journal paper was found with your address as the corresponding author\u2019s.')); return; }
      choose = function () {
        D.clear(papersBox);
        rows = []; sync();
        papersBox.appendChild(h('h3.section-title', 'Your papers'));
        r.papers.forEach(function (p) {
          papersBox.appendChild(h('button.pcard.invite-choice', { type: 'button', onclick: ui.guard(function () { showPaper(p); }) },
            h('span.pcard-head', h('span.pcard-title', p.title),
              h('span.pcard-meta', (p.year ? '(' + p.year + ') ' : ''), p.journal ? h('i', p.journal) : null, ' \u2013 ' + p.authors.length + ' co-authors'))));
        });
      };
      if (r.papers.length === 1) showPaper(r.papers[0]); else choose();
    }));
    send.addEventListener('click', ui.guard(function () {
      var on = ticked();
      if (!on.length) return;
      var co = rows.filter(function (x) { return x.on; });
      send.disabled = true;
      var args = { invites: on.map(function (x) { return x.colleague ? { name: x.name, local: x.local.value.trim(), colleague: true } : { name: x.name, local: x.local.value.trim() }; }) };
      if (co.length && paper) args.pmid = paper.pmid;
      C.fn('invite_coauthors', args, ui.guard(function (err, res) {
        if (err) { sync(); fail(err); return; }
        ui.pop();
        D.toast(res.sent === 1 ? 'Invite sent to ' + res.emails[0] : res.sent + ' invites sent');
      }));
    }));
  }

  function renderPending(s) {
    var e = s.endorsement;
    D.clear(view.main);
    view.main.appendChild(h('div.join',
      h('h2.join-title', 'Waiting for ' + e.endorser),
      h('p.join-text', 'We emailed your co-author ' + e.endorser + ' (' + e.endorser_email + ') asking them to confirm you. ' +
        'They have 48 hours to do so. You can use the network as soon as they do.'),
      h('button.btn.btn-outline.btn-block', { type: 'button', onclick: ui.guard(render) }, 'Check again'),
      h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () { renderNotFound(s); }) }, 'Ask someone else')));
  }

  // ---------------------------------------------------------------- members' home

  function renderMember() {
    var body = view.main;
    var home = h('div.people-home');
    body.appendChild(home);
    renderHome(home);
    // keep the cached profile (and its messages switch) current
    C.rpc('me', {}, ui.guard(function (err, fresh) {
      if (err || !fresh) return;
      var was = member();
      setMember(fresh);
      if (!was || !!was.messages_on !== !!fresh.messages_on || !!was.network_off !== !!fresh.network_off || (was.library_share || 'off') !== (fresh.library_share || 'off')) renderHome(home);
    }));
  }

  /** Your own account, first in My network: photo, name, institute, email, ORCID; tap to open your profile. */
  function meCard() {
    var m = member() || {};
    var st = C.state();
    var lines = [];
    if (m.affiliation) lines.push(h('span.me-line', m.affiliation));
    if (st.email) lines.push(h('span.me-line.me-mail', st.email));
    lines.push(m.orcid
      ? h('span.me-line.me-orcid', h('span.me-orcid-mark', 'iD'), m.orcid)
      : h('span.me-line.me-orcid.is-empty', h('span.me-orcid-mark', 'iD'), 'Add your ORCID'));
    lines.push(h('span.me-line.me-facts', verifiedLine(m)));
    return h('button.me-card', { type: 'button', 'aria-label': 'Your profile', onclick: ui.guard(openOwnProfile) },
      face(m, 64),
      h('span.me-text', h('span.me-name', m.name || 'You'), lines),
      icon('next', 18));
  }

  function renderHome(home) {
    D.clear(home);
    var fresh = shownFollowers.concat((inbox.followers || []).filter(function (f) {
      return !shownFollowers.some(function (x) { return x.id === f.id; });
    }));
    shownFollowers = fresh;
    var seg = h('div.segment.net-tabs', { role: 'tablist' });
    var pane = h('div.net-pane');
    // the subtabs come first, just under the search box
    home.appendChild(seg);
    // new followers: no notice here (follow requests and their answers are in the conversations)
    if (fresh.length) {
      if (inbox.now) { S.setMeta('people_seen', inbox.now); C.seen(inbox.now); }
      inbox.followers = [];
      ui.syncTabs();
    }
    var counts = { messages: (inbox.unread || 0) + (inbox.requests || 0) };
    var net = null;
    home.appendChild(pane);
    function tabs() {
      D.clear(seg);
      if (section === 'reading') section = 'shared';
      if (section === 'following' || section === 'followers') section = 'people';
      // only unread messages are counted
      [['profile', 'Profile'], ['shared', 'Shared'], ['messages', 'Messages'], ['people', 'People']].forEach(function (t) {
        var n = t[0] === 'messages' ? counts.messages : null;
        seg.appendChild(h('button', { type: 'button', role: 'tab', 'class': section === t[0] ? 'is-on' : '', 'aria-selected': section === t[0] ? 'true' : 'false',
          'data-section': t[0], onclick: ui.guard(function () { section = t[0]; tabs(); show(); }) },
          t[1], n ? h('span.net-count', String(n)) : null));
      });
    }
    function show() {
      D.clear(pane);
      if (section === 'profile') {
        var me = member();
        if (me) openMember(me.id ? me : { id: C.state().user, name: me.name }, pane);
        else pane.appendChild(meCard());
      }
      else if (section === 'messages') messages(pane);
      else if (section === 'shared') sharedPane(pane);
      else people(pane, section);
    }
    // the papers you shared publicly: choose some and stop sharing them; followers no longer get them at their next sync
    var shares = null, chosen = {};
    function loadShares(after) {
      C.rpc('my_shares', {}, ui.guard(function (err, items) {
        if (err) { if (!signedOutBy(err) && section === 'shared') { D.clear(pane); pane.appendChild(h('p.note-line', err.message)); } return; }
        shares = items || [];
        lastShares = shares;
        var ids = shares.map(function (x) { return x.id; });
        Object.keys(chosen).forEach(function (k) { if (ids.indexOf(Number(k)) < 0 && ids.indexOf(k) < 0) delete chosen[k]; });
        tabs();
        if (section === 'shared') show();
        if (after) after();
      }));
    }
    function sharedPane(host) {
      if (!shares) { host.appendChild(h('p.note-line', 'Loading\u2026')); return; }
      if (!shares.length) { host.appendChild(h('p.note-line', 'You have not shared any papers. In your Personal library, hold a paper to choose it, then tap Share publicly.')); return; }
      var n = Object.keys(chosen).length;
      var all = n === shares.length;
      host.appendChild(n
        ? h('div.shared-bar.is-choosing',
          h('span.shared-count', plural(n, 'paper') + ' chosen'),
          h('span.shared-tools',
            h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: ui.guard(function () {
              chosen = {};
              if (!all) shares.forEach(function (x) { chosen[x.id] = true; });
              show();
            }) }, all ? 'Choose none' : 'Choose all'),
            h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: ui.guard(function () { chosen = {}; show(); }) }, 'Cancel')))
        : h('div.shared-bar', h('span.shared-count', 'What your followers see. Hold a paper to choose it.')));
      var list = h('div.paper-list.shared-list', { role: 'list', 'class': n ? 'is-choosing' : '' });
      shares.forEach(function (sh) { list.appendChild(shareBox(sh, n > 0)); });
      host.appendChild(list);
      if (n) {
        host.appendChild(h('div.shared-foot', h('button.btn.btn-danger.btn-block', { type: 'button', onclick: ui.guard(function () {
          D.dialog({ title: 'Stop sharing ' + plural(n, 'paper') + '?',
            body: [h('p', 'They leave your share history, and your followers no longer see them in their Public library from their next sync. Copies they already saved in their own Personal library stay with them.')],
            confirm: 'Stop sharing', danger: true, onConfirm: ui.guard(function () {
              var ids = Object.keys(chosen);
              (function next(i) {
                if (i >= ids.length) { chosen = {}; loadShares(); return; }
                var sh = shares.filter(function (x) { return String(x.id) === ids[i]; })[0];
                C.rpc('unshare', { share_id: sh ? sh.id : Number(ids[i]) }, ui.guard(function (e) {
                  if (e) { fail(e); chosen = {}; loadShares(); return; }
                  next(i + 1);
                }));
              })(0);
            }) });
        }) }, 'Stop sharing ' + plural(n, 'paper'))));
      }
    }
    /** A paper you shared, as your followers see it in their Public library; hold to choose, and its note to change. */
    function shareBox(sh, choosing) {
      var x = { ref: shareRef(sh), at: sh.published || (sh.year ? String(sh.year) : ''), share: { id: sh.id, note: sh.note },
        sources: [{ key: 'me', name: 'You', role: 'shared' }] };
      var card = ui.paperBox(x, { scroller: view.body });
      card.classList.add('share-box');
      if (chosen[sh.id]) card.classList.add('is-picked');
      var noteBtn = h('button.ltag.share-note-btn', { type: 'button', 'aria-label': sh.note ? 'Change the note' : 'Add a note',
        onclick: ui.guard(function (e) {
          e.stopPropagation();
          if (choosing) { toggle(); return; }
          ui.noteSheet({ title: sh.note ? 'Change your note' : 'Add a note', sub: sh.title || 'Your note', value: sh.note || '', max: NOTE_MAX, save: 'Save note',
            onSave: function (text) {
              C.rpc('set_share_note', { share_id: sh.id, note: text }, ui.guard(function (err) {
                if (err) { fail(err); return; }
                sh.note = text || null;
                show();
              }));
            } });
        }) }, icon('quill', 13), sh.note ? 'Change note' : 'Add a note');
      var head = card.querySelector('.pcard-head');
      head.appendChild(h('span.pcard-corner.share-corner', noteBtn));
      function toggle() { if (chosen[sh.id]) delete chosen[sh.id]; else chosen[sh.id] = true; show(); }
      // hold to choose; while choosing, a tap chooses
      var timer = null, held = false, at = null;
      function stop() { if (timer) { root.clearTimeout(timer); timer = null; } }
      card.addEventListener('pointerdown', function (e) {
        held = false; at = [e.clientX, e.clientY]; stop();
        timer = root.setTimeout(ui.guard(function () {
          timer = null; held = true;
          if (root.navigator && root.navigator.vibrate) { try { root.navigator.vibrate(18); } catch (err) { /* no vibration */ } }
          toggle();
        }), 480);
      });
      card.addEventListener('pointermove', function (e) { if (at && (Math.abs(e.clientX - at[0]) > 8 || Math.abs(e.clientY - at[1]) > 8)) stop(); });
      card.addEventListener('pointerup', stop);
      card.addEventListener('pointercancel', stop);
      card.addEventListener('contextmenu', function (e) { e.preventDefault(); if (!held) { stop(); ui.guard(toggle)(); } });   // a right-click, on a computer
      card.addEventListener('click', function (e) {
        if (held) { held = false; e.stopImmediatePropagation(); e.preventDefault(); return; }
        if (choosing) { e.stopImmediatePropagation(); e.preventDefault(); ui.guard(toggle)(); }
      }, true);
      return card;
    }
    // People: those you follow and those who follow you, in one list. First both ways, then you only, then them only.
    function people(host) {
      if (!net) { host.appendChild(h('p.note-line', 'Loading\u2026')); return; }
      var byId = {}, all = [];
      function add(p, key) {
        var x = byId[p.id];
        if (!x) { x = byId[p.id] = Object.assign({}, p); all.push(x); }
        x[key] = true;
      }
      net.following.forEach(function (p) { add(p, 'i_follow'); });
      net.followers.forEach(function (p) { add(p, 'follows_me'); });
      if (!all.length) {
        host.appendChild(h('p.note-line', 'Nobody here yet. Find colleagues in Search and ask to follow them: the papers they share come to your Public library.'));
        return;
      }
      function rank(p) { return p.i_follow && p.follows_me ? 0 : p.i_follow ? 1 : 2; }
      all.sort(function (a, b) { return rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || '')); });
      var box = h('div.people-list', { role: 'list' });
      all.forEach(function (p) {
        var row = personRow(p);
        row.insertBefore(relSign(p), null);
        box.appendChild(row);
      });
      host.appendChild(box);
    }
    function messages(host) {
      var self = member();
      // off: a line saying so; the network is switched on in Profile, messages here
      if (!(self && self.messages_on)) host.appendChild(h('p.note-line', self && self.network_off ? 'Your network is off: nobody can message you, and you cannot send. ' : 'Your messages are off: nobody can message you, and you cannot send. ',
        self && self.network_off
          ? h('button.inline-link', { type: 'button', onclick: ui.guard(function () { section = 'profile'; tabs(); show(); }) }, 'Switch it on in Profile.')
          : h('button.inline-link', { type: 'button', onclick: ui.guard(function () {
            saveProfile({ messages_on: true }, function () { var m = member(); if (m) { m.messages_on = true; setMember(m); } D.toast('Messages are on'); show(); });
          }) }, 'Switch them on.')));
      var convHost = h('div', { role: 'list' });
      host.appendChild(convHost);
      convHost.appendChild(h('p.note-line', 'Loading\u2026'));
      C.rpc('conversations', {}, ui.guard(function (err, list) {
        if (err) { D.clear(convHost); if (!signedOutBy(err)) convHost.appendChild(h('p.note-line', err.message)); return; }
        refreshRequests(function () { drawConvs(list || []); });
        drawConvs(list || []);
      }));
      function drawConvs(list) {
        D.clear(convHost);
        list = list.slice();
        // follow requests, either way, open or answered lately: a row for each person (with the conversation, if there
        // is one), the latest request or answer as its last line
        requests.forEach(function (q) {
          var c = list.filter(function (x) { return x.id === q.person.id; })[0], at = q.answered || q.at;
          if (!c) { c = Object.assign({}, q.person, { last: '', last_at: at, unread: 0 }); list.push(c); }
          if (String(at) >= String(c.last_at || '') || !c.last) { c.request = q; c.last_at = at; }
        });
        list.sort(function (a, b) { return String(b.last_at || '').localeCompare(String(a.last_at || '')); });
        if (!list.length) {
          convHost.appendChild(h('p.note-line', 'No messages yet. You can message any author who has messages switched on: find them in Search, open their page and tap Message.'));
          return;
        }
        list = list.filter(function (c) { var t = clearedAt(c.id); return c.request || !t || String(c.last_at) > t; });
        if (!list.length) { convHost.appendChild(h('p.note-line', 'No messages.')); return; }
        list.forEach(function (c) {
          var q = c.request, asks = q && !q.mine && !q.answered, news = q && answerUnseen(q);
          var line = !q ? (c.last_mine ? 'You: ' : '') + c.last
            : !q.answered ? (q.mine ? 'Follow request pending' : 'Asks to follow you')
            : q.mine ? (q.accepted ? 'Accepted your follow request' : 'Did not accept your follow request')
            : (q.accepted ? (q.person.i_follow ? 'Followed you back' : 'Follows you now') : 'You did not accept');
          var flag = asks || news;
          convHost.appendChild(h('button.conv-row', { type: 'button', role: 'listitem', 'class': (c.unread || flag ? 'is-unread' : '') + (q ? ' has-request' : '') + (q && q.answered && q.accepted ? ' is-accepted' : ''), onclick: ui.guard(function () { openThread(c); }) },
            face(c, 44),
            h('span.conv-text',
              h('span.conv-top', h('span.conv-name', c.name), h('span.conv-time', when(c.last_at))),
              h('span.conv-last' + (q ? '.is-request' : ''), line)),
            c.unread || flag ? h('span.conv-unread', { 'aria-label': asks ? 'A follow request' : news ? 'An answer to your follow request' : plural(c.unread, 'unread message') }, String((c.unread || 0) + (flag ? 1 : 0))) : null));
        });
      }
    }
    tabs();
    show();
    loadShares();
    C.rpc('my_network', {}, ui.guard(function (err, res) {
      if (err || !res) return;
      net = { following: res.following || [], followers: res.followers || [] };
      lastNet = net;
      if (!home.isConnected && home.parentNode === null) return;
      tabs();
      if (section === 'people') show();
    }));
  }


  /** Background check while the app is open: updates the badge. */
  var timelineAt = 0;
  // once a run, the profile is fetched from the account: a copy kept here (or brought back with a library backup) may
  // be older than the network switch and library sharing set on another device
  var profileFresh = false;
  function poll() {
    // nothing is asked while the app or page is hidden; it asks again as soon as it is shown
    if (!view || root.document.hidden || !C.state().signedIn || !member()) return;
    if (!profileFresh) {
      profileFresh = true;
      C.rpc('me', {}, ui.guard(function (err, fresh) {
        if (err || !fresh) { profileFresh = false; return; }   // tried again with the next poll
        var was = member();
        setMember(fresh);
        if (isRoot() && was && (!!was.network_off !== !!fresh.network_off || (was.library_share || 'off') !== (fresh.library_share || 'off') || !!was.messages_on !== !!fresh.messages_on)) render();
      }));
    }
    var since = S.getMeta('people_seen', '');
    C.rpc('inbox', { since: since || null }, ui.guard(function (err, res) {
      if (err) { signedOutBy(err); return; }
      if (!res) return;
      if (!since && res.now) { S.setMeta('people_seen', res.now); C.seen(res.now); res.followers = []; }
      inbox = { unread: res.unread || 0, followers: res.followers || [], now: res.now, requests: inbox.requests || 0 };
      ui.syncTabs();
      refreshRequests();
      // the shared papers' count: every five minutes, or at once when the inbox says something was shared
      if (!(res.shared || res.sent) && Date.now() - timelineAt < 300000) { if (isRoot() && (inbox.followers.length)) render(); return; }
      timelineAt = Date.now();
      C.rpc('timeline', { lim: 30 }, ui.guard(function (e2, list) {
        if (e2 || !list) return;
        var seen = S.getMeta('shares_seen', '');
        sharedUnseen = list.filter(function (x) { return x.at > seen; }).length;
        ui.syncTabs();
      }));
      if (isRoot() && (inbox.followers.length)) render();
    }));
  }

  // ---------------------------------------------------------------- a member's page

  /** Following is public: they are told, and you get the papers they share. */
  /** Following asks them first: a request in your conversation (pending), which they accept or decline. */
  function follow(p, after) {
    if (p.follow_pending) { D.toast('Your request is waiting for ' + p.name + '\u2019s answer'); return; }
    C.follow(p.id, true, ui.guard(function (err, res) {
      if (err) { fail(err); return; }
      if (res && res.state === 'pending') { p.follow_pending = true; D.toast('Follow request sent to ' + p.name); }
      else { p.i_follow = true; D.toast(p.follows_me ? 'You follow each other now' : 'Following ' + p.name); }
      refreshRequests();
      after();
    }));
  }
  function followLabel(p) { return p.i_follow ? 'Following' : p.follow_pending ? 'Requested' : (p.follows_me ? 'Follow back' : 'Follow'); }

  function unfollow(p, after) {
    D.actionSheet('Following ' + p.name, [{ icon: 'close', label: 'Unfollow', danger: true, hint: 'You will no longer get the papers they share', action: ui.guard(function () {
      C.unfollow(p.id, ui.guard(function (err) {
        if (err) { fail(err); return; }
        p.i_follow = false;
        D.toast('No longer following ' + p.name);
        after();
      }));
    }) }]);
  }

  function paperFollowOf(p) {
    var id = S.findFollow('author', p.name);
    return id === null ? null : S.follows().filter(function (x) { return x.id === id; })[0] || null;
  }

  /**
   * Reading is private and stays on this phone: their new papers (all, or only as first, last or corresponding author),
   * found through OpenAlex from a paper that verified them. They are never told.
   */
  function readAuthor(p, after) {
    var cur = paperFollowOf(p);
    ui.readSheet({
      title: (cur ? 'Reading ' : 'Read ') + p.name, papers: cur && cur.senior ? 'senior' : 'all',
      keywords: cur ? cur.keywords : [], reading: !!cur, confirm: cur ? 'Save' : 'Read', private: true,
      readAll: cur ? S.readsAll(cur.id) : undefined, global: cur ? S.followOptions(cur.id).global : true, notify: cur ? S.followOptions(cur.id).notify : false,
      onSave: function (choice) {
        var senior = choice.papers === 'senior';
        if (cur) {
          S.setFollow(cur.id, cur.oa.replace(/;senior$/, '') + (senior ? ';senior' : ''), choice.keywords);
          if (S.readsAll(cur.id) !== choice.readAll) S.setReadsAll(cur.id, choice.readAll);
          if (S.followOptions(cur.id).global !== choice.global) S.setFollowOption(cur.id, 'global', choice.global);
          if (S.followOptions(cur.id).notify !== choice.notify) { S.setFollowOption(cur.id, 'notify', choice.notify); if (choice.notify && ui.askNotify) ui.askNotify(); }
          ui.feedNow('after you changed what you read');
          after();
          return;
        }
        var pmid = (p.pmids || [])[0];
        O.resolveAuthor(pmid ? { pmid: String(pmid) } : null, p.name, ui.guard(function (res) {
          if (!res.author) { D.toast('Their papers could not be found in OpenAlex.'); return; }
          var fid = S.addFollow(O.authorFollow({ id: res.author.id, name: p.name }, choice.keywords, senior));
          if (choice.readAll) S.setReadsAll(fid, true);
          if (!choice.global) S.setFollowOption(fid, 'global', false);
          if (choice.notify) { S.setFollowOption(fid, 'notify', true); if (ui.askNotify) ui.askNotify(); }
          ui.bridge().scheduleFeed(true);
          ui.feedNow('after you changed what you read');
          ui.syncTabs();
          D.toast('Their new papers will come to your Public library');
          after();
        }));
      },
      onStop: function () {
        if (cur) S.removeFollow(cur.id);
        ui.syncTabs();
        D.toast('No longer reading ' + p.name);
        after();
      }
    });
  }

  // ---------------------------------------------------------------- sharing papers

  function canShare() { return !!(member() && C.state().signedIn); }

  var NOTE_MAX = 280;

  function paperOf(r, note) {
    return { doi: r.doi || null, pmid: r.pmid || null, title: r.title, journal: r.journal || null, year: r.year || null, published: r.date || null, note: note || null };
  }

  /** Share with your followers: the paper goes to their Public library, with a short note if you write one. */
  function sharePaper(r, note, onShared) {
    if (!r.doi && !r.pmid) { D.toast('Only papers with a DOI or PubMed ID can be shared'); return; }
    C.rpc('share_paper', { paper: paperOf(r, note) }, ui.guard(function (err, res) {
      if (err) { fail(err); return; }
      if (onShared) onShared(r);
      D.toast(res && res.again ? (note ? 'Note updated on your shared paper' : 'You have already shared this paper') : 'Shared with your followers');
    }));
  }

  /** Papers that can go over the network (they need a DOI or PubMed ID); says so when some or all cannot. */
  function shareable(rs, verb) {
    rs = (Array.isArray(rs) ? rs : [rs]).filter(Boolean);
    var ok = rs.filter(function (r) { return r.doi || r.pmid; });
    if (!ok.length) { D.toast(rs.length === 1 ? 'Only papers with a DOI or PubMed ID can be ' + verb : 'None of these papers has a DOI or PubMed ID, so they cannot be ' + verb); return null; }
    return { list: ok, skipped: rs.length - ok.length };
  }

  function many(n, one) { return n === 1 ? one : n + ' papers'; }

  /** One paper or several, one after the other; cb(done, again) when all are through. */
  function each(list, call, cb) {
    var i = 0, done = 0, again = 0;
    (function next() {
      if (i >= list.length) { cb(done, again); return; }
      var r = list[i++];
      call(r, ui.guard(function (err, res) {
        if (err) { fail(err); cb(done, again); return; }
        if (res && res.again) again++; else done++;
        next();
      }));
    })();
  }

  /**
   * Share publicly: add a note? Then the same note editor as a paper's own note. Followers who add the paper keep the note.
   * With a note given (the paper's own, from its panel), it goes with it, without asking. onShared(paper) for each
   * paper shared (or shared before).
   */
  function askShare(rs, given, onShared) {
    var p = shareable(rs, 'shared');
    if (!p) return;
    var one = p.list.length === 1;
    function share(note) {
      if (one) { sharePaper(p.list[0], note, onShared); return; }
      each(p.list, function (r, cb) { C.rpc('share_paper', { paper: paperOf(r, note) }, function (err, res) { if (!err && onShared) onShared(r); cb(err, res); }); }, function (done, again) {
        if (done || again) D.toast(done ? many(done, '1 paper') + ' shared with your followers' : 'You have already shared these papers');
      });
    }
    if (given) { share(given.slice(0, NOTE_MAX)); return; }
    D.dialog({
      title: 'Add a note?',
      body: 'Your followers see ' + (one ? '\u201c' + p.list[0].title + '\u201d' : 'these ' + p.list.length + ' papers') + ' in their Public library. A note goes with ' + (one ? 'it' : 'them') +
        ', and is kept as their note if they add ' + (one ? 'it' : 'them') + ' to their library.' +
        (p.skipped ? ' ' + many(p.skipped, '1 paper') + ' without a DOI or PubMed ID ' + (p.skipped === 1 ? 'stays' : 'stay') + ' behind.' : ''),
      cancel: 'Share without a note', onCancel: ui.guard(function () { share(''); }),
      confirm: 'Add a note', onConfirm: ui.guard(function () {
        ui.noteSheet({ title: 'Note for your followers', sub: one ? p.list[0].title : p.list.length + ' papers', max: NOTE_MAX, save: 'Share publicly', onSave: function (text) { share(text); } });
      })
    });
  }

  /** Send a paper privately to one author who has messages switched on; they find it on their Public library's Sent to you shelf. */
  function askSend(rs, given) {
    var picked = shareable(rs, 'sent');
    if (!picked) return;
    var r = picked.list;
    if (!myMessagesOn()) { D.toast('Turn on your messages in your profile first. Sending follows the message rules.'); return; }
    sendSheet(r, given || '');
  }

  // the people you send papers to most (kept on this phone: { id: { name, n, at } })
  function sendHistory() { try { var o = JSON.parse(S.getMeta('send_history', '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function noteSent(p) {
    var hist = sendHistory(), x = hist[p.id] || { name: p.name, n: 0 };
    x.name = p.name; x.n++; x.at = Date.now();
    hist[p.id] = x;
    S.setMeta('send_history', JSON.stringify(hist));
  }

  /**
   * Send privately, to one person or several: those you send to most, on top; a search among the people you follow,
   * with suggestions as you type; the chosen ones as chips; your note, to change; then Send.
   */
  function sendSheet(rs, note) {
    var chosen = [], following = null, entry = null;
    var chips = h('div.send-chosen');
    var favBox = h('div.send-favs');
    var input = h('input.input.send-search', { type: 'search', autocomplete: 'off', placeholder: 'Search the people you follow', 'aria-label': 'Search the people you follow' });
    var drop = h('div.send-drop', { role: 'listbox' });
    var area = h('textarea.input.send-note', { rows: '3', maxlength: String(NOTE_MAX), placeholder: 'A note (optional)', 'aria-label': 'Note' });
    area.value = String(note || '').slice(0, NOTE_MAX);
    var go = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: ui.guard(send) });
    function isChosen(p) { return chosen.some(function (x) { return x.id === p.id; }); }
    function toggle(p) {
      if (p.messages_on === false) { D.toast(p.name + ' does not take messages, so you cannot send them papers.'); return; }
      if (isChosen(p)) chosen = chosen.filter(function (x) { return x.id !== p.id; }); else chosen.push(p);
      paint();
    }
    function paint() {
      D.clear(chips);
      chosen.forEach(function (p) {
        chips.appendChild(h('button.send-chip.is-on', { type: 'button', 'aria-label': 'Remove ' + p.name, onclick: function () { toggle(p); } }, p.name, icon('close', 12)));
      });
      Array.prototype.forEach.call(favBox.querySelectorAll('.send-chip'), function (b) { b.classList.toggle('is-on', chosen.some(function (x) { return x.id === b.getAttribute('data-id'); })); });
      go.textContent = chosen.length ? 'Send to ' + (chosen.length === 1 ? chosen[0].name : chosen.length + ' people') : 'Choose who gets it';
      go.disabled = !chosen.length;
      suggest();
    }
    // those you send to most (up to 6), above the search
    var fav = Object.keys(sendHistory()).map(function (id) { var x = sendHistory()[id]; return { id: id, name: x.name, n: x.n, at: x.at }; })
      .sort(function (a, b) { return b.n - a.n || b.at - a.at; }).slice(0, 6);
    if (fav.length) {
      favBox.appendChild(h('div.send-fav-row', fav.map(function (p) {
        return h('button.send-chip', { type: 'button', 'data-id': p.id, onclick: function () { toggle({ id: p.id, name: p.name }); } }, p.name);
      })));
    }
    // as you type: the people you follow whose name matches
    function suggest() {
      D.clear(drop);
      var q = C.fold(input.value.trim());
      if (!q) { drop.hidden = true; return; }
      if (following === null) { drop.hidden = false; drop.appendChild(h('p.note-line.flush', 'Loading\u2026')); return; }
      var hits = following.filter(function (p) { var n = C.fold(p.name); return n.indexOf(q) === 0 || n.split(/[\s-]+/).some(function (w) { return w.indexOf(q) === 0; }); }).slice(0, 8);
      drop.hidden = false;
      if (!hits.length) { drop.appendChild(h('p.note-line.flush', 'Nobody you follow by that name.')); return; }
      hits.forEach(function (p) {
        drop.appendChild(h('button.send-hit' + (isChosen(p) ? '.is-on' : ''), { type: 'button', role: 'option', 'aria-selected': isChosen(p) ? 'true' : 'false',
          onclick: function () { toggle(p); input.value = ''; suggest(); input.focus(); } },
          face(p, 28), h('span.person-text', h('span.person-name', p.name), p.affiliation ? h('span.person-sub', p.affiliation) : null),
          isChosen(p) ? icon('check', 16) : null));
      });
    }
    input.addEventListener('input', suggest);
    C.rpc('my_network', {}, ui.guard(function (err, res) {
      following = !err && res && Array.isArray(res.following) ? res.following : [];
      suggest();
    }));
    function send() {
      if (!chosen.length) return;
      var text = area.value.replace(/\s+$/, '').slice(0, NOTE_MAX), people = chosen.slice(), sent = 0, again = 0;
      entry.close();
      (function next(k) {
        if (k >= people.length) {
          D.toast(sent ? (rs.length === 1 ? 'Sent to ' : many(rs.length, '1 paper') + ' sent to ') + (people.length === 1 ? people[0].name : people.length + ' people') : again ? 'Already sent' : 'Nothing sent');
          return;
        }
        var p = people[k];
        each(rs, function (r, cb) { C.rpc('send_paper', { to_member: p.id, paper: paperOf(r, text) }, cb); }, function (done, ag) {
          if (done) { sent += done; noteSent(p); }
          again += ag;
          next(k + 1);
        });
      })(0);
    }
    entry = D.sheet({ title: 'Send privately' }, h('div.sheet-pad.send-sheet',
      h('p.sheet-note.flush.send-what', rs.length === 1 ? rs[0].title : rs.length + ' papers'),
      favBox, h('div.send-find', input, drop), chips, area, go));
    paint();
  }

  /** Who gets something sent privately: people you have messaged, or anyone on Tesseract by name. */
  function choosePerson(title, what, onPick) {
    var input = h('input.search-input', { type: 'search', placeholder: 'Find an author on Tesseract', 'aria-label': 'Find an author on Tesseract' });
    var list = h('div.actions.send-list', { role: 'list' });
    var entry, seq = 0, timer = null;
    function row(p) {
      var off = p.messages_on === false;
      return h('button.person-row.has-avatar', { type: 'button', role: 'listitem', 'class': off ? 'is-off' : '', onclick: ui.guard(function () {
        if (off) { D.toast(p.name + ' does not take messages, so you cannot send them ' + what + '.'); return; }
        entry.close();
        onPick(p);
      }) }, face(p, 44), h('span.person-text', h('span.person-name', p.name),
        p.affiliation ? h('span.person-sub', p.affiliation) : null, off ? h('span.person-rel', 'Messages off') : null));
    }
    function show(people, empty) {
      D.clear(list);
      if (!people.length) { list.appendChild(h('p.note-line', empty)); return; }
      people.forEach(function (p) { list.appendChild(row(p)); });
    }
    function recent() {
      list.appendChild(h('p.note-line', 'Loading\u2026'));
      C.rpc('conversations', {}, ui.guard(function (err, people) {
        if (input.value.trim()) return;
        show(err || !people ? [] : people.filter(function (p) { return p.messages_on !== false; }), 'Search for the author by name. People you have messaged appear here.');
      }));
    }
    input.addEventListener('input', function () {
      root.clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 2) { if (!q) recent(); return; }
      var mine = ++seq;
      timer = root.setTimeout(ui.guard(function () {
        C.rpc('search_members', { q: C.fold(q) }, ui.guard(function (err, people) {
          if (mine !== seq) return;
          show(err || !people ? [] : people, 'Nobody on Tesseract with that name.');
        }));
      }), 300);
    });
    entry = D.sheet({ title: title }, h('div.sheet-pad', input, list));
    recent();
  }

  // ---------------------------------------------------------------- reading lists: send what you read, import someone else's

  /** What you read: the authors (and the members you follow), then the journals with their keyword groups. */
  function myReading(cb) {
    var fs = S.follows(), cs = S.concepts();
    // the Concepts a logic uses go with it, so it reads the same for them
    function conceptsIn(groups) {
      var names = [];
      (groups || []).forEach(function (g) { String(g).split(',').forEach(function (p) { p = p.trim(); if (p.charAt(0) === '@') names.push(U.fold(p.slice(1))); }); });
      return cs.filter(function (c) { return names.indexOf(U.fold(c.name)) >= 0; });
    }
    function item(f) {
      var op = S.followOptions(f.id);
      var o = { kind: f.kind, label: f.label, oa: f.oa, keywords: f.keywords, global: op.global };
      if (f.kind === 'author' && op.all) o.all = true;
      var used = conceptsIn(f.keywords);
      if (used.length) o.concepts = used;
      return o;
    }
    var people = fs.filter(function (f) { return f.kind === 'author'; }).map(item);
    var journals = fs.filter(function (f) { return f.kind === 'journal'; }).map(item);
    // the global keywords, as one row each (older versions of the app leave these out)
    var ag = S.authorGroups().groups, jg = S.journalGroups().groups;
    if (ag.length) people.unshift({ kind: 'all-authors', label: 'All authors \u2013 global keywords', keywords: ag, concepts: conceptsIn(ag) });
    if (jg.length) journals.unshift({ kind: 'all-journals', label: 'All journals \u2013 global keywords', keywords: jg, concepts: conceptsIn(jg) });
    if (!member() || !C.state().signedIn) { cb({ people: people, journals: journals }); return; }
    C.rpc('my_network', {}, ui.guard(function (err, res) {
      var have = people.map(function (x) { return U.fold(x.label); });
      ((!err && res && res.following) || []).forEach(function (p) {
        if (have.indexOf(U.fold(p.name)) < 0) people.push({ kind: 'member', id: p.id, label: p.name, sub: p.affiliation || '' });
      });
      people.sort(function (a, b) { return a.label.localeCompare(b.label); });
      cb({ people: people, journals: journals });
    }));
  }

  /**
   * A list to tick: people, then journals, each section with a box that ticks all of it. Everything starts ticked,
   * except items marked as already there. opts: { title, lead, list, have(item) -> text or '', confirm(n), onConfirm(picked) }
   */
  function readingPicker(opts) {
    var sections = [], all = [];
    var go = h('button.btn.btn-primary.btn-block', { type: 'button' });
    var extra = opts.extra ? { on: true } : null;
    function sync() {
      var n = all.filter(function (x) { return x.on; }).length + (extra && extra.on ? 1 : 0);
      if (extra) { extra.node.classList.toggle('is-on', extra.on); extra.node.setAttribute('aria-checked', extra.on ? 'true' : 'false'); }
      go.disabled = !n;
      go.textContent = opts.confirm(n);
      sections.forEach(function (sec) {
        var open = sec.items.filter(function (x) { return !x.have; });
        var on = open.length && open.every(function (x) { return x.on; });
        sec.box.setAttribute('aria-checked', on ? 'true' : open.some(function (x) { return x.on; }) ? 'mixed' : 'false');
        sec.box.classList[on ? 'add' : 'remove']('is-on');
      });
      all.forEach(function (x) { x.node.classList[x.on ? 'add' : 'remove']('is-on'); x.node.setAttribute('aria-checked', x.on ? 'true' : 'false'); });
    }
    // the Concepts a list carries (someone else's, from their message), else yours
    var it0Concepts = null;
    (function () {
      var lists = [].concat((opts.list && opts.list.people) || [], (opts.list && opts.list.journals) || []), cs = [];
      lists.forEach(function (it) { (it && it.concepts || []).forEach(function (c) { if (c && c.name) cs.push(c); }); });
      if (cs.length) it0Concepts = cs.concat(S.concepts());
    })();
    function groupsLine(kw, none) {
      if (!kw || !kw.length) return h('span.person-sub', none || 'Every new paper');
      var box = h('span.person-sub.kw-line');
      box.appendChild(ui.groupsLine(kw, it0Concepts));
      return box;
    }
    function section(title, items, badge) {
      var sec = { items: items };
      sec.box = h('button.rl-head', { type: 'button', role: 'checkbox', 'aria-checked': 'true', onclick: ui.guard(function () {
        var open = items.filter(function (x) { return !x.have; });
        var on = !open.every(function (x) { return x.on; });
        open.forEach(function (x) { x.on = on; });
        sync();
      }) }, h('span.pick-box', h('span.check', icon('check', 16))), h('span.rl-title', title), h('span.rl-count', String(items.length)));
      sections.push(sec);
      var wrap = h('div.rl-sec', sec.box);
      items.forEach(function (it) {
        var x = { item: it, have: opts.have ? opts.have(it) : '' };
        x.on = !x.have;
        x.node = h('button.rl-row', { type: 'button', role: 'checkbox', 'class': x.have ? 'is-have' : '', onclick: ui.guard(function () {
          if (x.have) return;
          x.on = !x.on; sync();
        }) }, h('span.pick-box', h('span.check', icon('check', 16))),
          h('span.rl-badge', { 'aria-hidden': 'true' }, icon(badge(it), 22)),
          h('span.person-text', h('span.person-name', it.label),
            it.kind === 'member' ? h('span.person-sub', 'On Tesseract' + (it.sub ? ', ' + it.sub : '')) : it.all ? h('span.person-sub', 'All their new papers')
              : groupsLine(it.keywords, it.global === false ? 'No keywords' : 'The global keywords'),
            x.have ? h('span.person-rel', x.have) : null));
        all.push(x);
        sec.items[sec.items.indexOf(it)] = x;
        wrap.appendChild(x.node);
      });
      return wrap;
    }
    var main = h('div.rl');
    if (opts.lead) main.appendChild(h('p.join-text.rl-lead', opts.lead));
    if (opts.list.people.length) main.appendChild(section('People', opts.list.people.slice(), function (it) { return it.kind === 'member' ? 'person' : 'scholar'; }));
    if (opts.list.journals.length) main.appendChild(section('Journals', opts.list.journals.slice(), function () { return 'tome'; }));
    // last, on a line of its own: the keywords and Concepts
    if (extra) {
      extra.node = h('button.rl-head.rl-extra', { type: 'button', role: 'checkbox', onclick: ui.guard(function () { extra.on = !extra.on; sync(); }) },
        h('span.pick-box', h('span.check', icon('check', 16))), h('span.rl-title', opts.extra.label), opts.extra.sub ? h('span.rl-count', opts.extra.sub) : null);
      main.appendChild(h('div.rl-sec', extra.node));
    }
    var v = ui.frame(opts.title, null, [main], go);
    go.addEventListener('click', ui.guard(function () {
      var picked = { people: [], journals: [], extra: !!(extra && extra.on) };
      all.forEach(function (x) { if (x.on) picked[x.item.kind === 'journal' ? 'journals' : 'people'].push(x.item); });
      opts.onConfirm(picked, v);
    }));
    sync();
    ui.push(v);
    return v;
  }

  // your keywords and Concepts, sent with a reading list as one more entry of its journals (kind 'library'), so the
  // server takes it as it is; versions of the app from before skip it
  var LIBRARY_KIND = 'library';
  function myKeywords() {
    return { kind: LIBRARY_KIND, label: 'Keywords and concepts', keywords: S.tagCounts().map(function (t) { return t.tag; }).slice(0, 500),
      concepts: S.concepts().slice(0, 100).map(function (c) { return { name: c.name, words: (c.words || []).slice(0, 60) }; }) };
  }
  /** Your reading logic as it is shared openly: what you read (with its keyword groups and Concepts) and your keywords. */
  function myLogic(cb) {
    myReading(function (list) { cb({ people: list.people, journals: list.journals.concat([myKeywords()]) }); });
  }
  /** While your logic is open: the copy on your profile brought up to date (only when it changed). */
  function publishLogic(p, done) {
    myLogic(function (logic) {
      var text = JSON.stringify(logic), sig = String(text.length) + ':' + hashText(text);
      if (S.getMeta('logic_sig', '') === sig && p.logic) { if (done) done(); return; }
      saveProfile({ logic: logic }, function (fresh) { S.setMeta('logic_sig', sig); if (fresh) p.logic = fresh.logic; if (done) done(); });
    });
  }
  function hashText(t) { var x = 5381; for (var i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return String(x); }
  /** A shared logic in a line: how many authors and journals, and keywords. */
  function logicLine(logic) {
    var ppl = (logic.people || []).filter(function (x) { return x && x.kind !== 'all-authors'; }).length;
    var jn = (logic.journals || []).filter(function (x) { return x && x.kind !== 'all-journals' && x.kind !== LIBRARY_KIND; }).length;
    var lib = (logic.journals || []).filter(function (x) { return x && x.kind === LIBRARY_KIND; })[0];
    return [plural(ppl, 'author'), plural(jn, 'journal')].concat(lib ? [keywordsLine(lib)] : []).join(', ');
  }
  /**
   * A reading logic as a tree to open and close in a conversation: Authors, Journals, then Keywords and Concepts; each
   * author or journal opens to its keyword groups (any one of them lets a paper through; in a group, all its words).
   */
  function logicTree(logic) {
    function branch(title, n, kids, open) {
      var d = h('details.logic-tree-branch', h('summary', h('span.logic-tree-name', title), n === null ? null : h('span.logic-tree-count', String(n))), kids);
      if (open) d.open = true;
      return d;
    }
    // the Concepts this logic was written with (sent along with it), for their keyword counts
    var libC = ((logic.journals || []).filter(function (x) { return x && x.kind === LIBRARY_KIND; })[0] || {}).concepts || [];
    function groupsOf(it) {
      var g = (it.keywords || []).filter(Boolean);
      return g.length ? h('p.logic-tree-groups.kw-line', ui.groupsLine(g, (it.concepts || []).concat(libC))) : h('p.logic-tree-none', 'Every paper');
    }
    function leaf(it, kind) {
      var g = (it.keywords || []).filter(Boolean);
      return h('details.logic-tree-leaf', h('summary', h('span.logic-tree-name', kind ? icon(kind, 13) : null, it.label || ''), g.length ? h('span.logic-tree-count', String(g.length)) : null), groupsOf(it));
    }
    var people = (logic.people || []).filter(function (x) { return x && x.kind !== 'all-authors'; });
    var allA = (logic.people || []).filter(function (x) { return x && x.kind === 'all-authors'; })[0];
    var journals = (logic.journals || []).filter(function (x) { return x && x.kind !== 'all-journals' && x.kind !== LIBRARY_KIND; });
    var allJ = (logic.journals || []).filter(function (x) { return x && x.kind === 'all-journals'; })[0];
    var lib = (logic.journals || []).filter(function (x) { return x && x.kind === LIBRARY_KIND; })[0];
    var root0 = h('div.logic-tree');
    if (people.length || allA) root0.appendChild(branch([icon('author', 14), 'Authors'], people.length, [allA ? h('details.logic-tree-leaf.is-global', h('summary', h('span.logic-tree-name', icon('author', 13), 'All authors')), groupsOf(allA)) : null].concat(people.map(function (x) { return leaf(x, 'author'); }))));
    if (journals.length || allJ) root0.appendChild(branch([icon('journal', 14), 'Journals'], journals.length, [allJ ? h('details.logic-tree-leaf.is-global', h('summary', h('span.logic-tree-name', icon('journal', 13), 'All journals')), groupsOf(allJ)) : null].concat(journals.map(function (x) { return leaf(x, 'journal'); }))));
    if (lib) {
      var kws = (lib.keywords || []).filter(Boolean), cs = (lib.concepts || []).filter(function (c) { return c && c.name; });
      if (cs.length) root0.appendChild(branch('Concepts', cs.length, cs.map(function (c) {
        return h('details.logic-tree-leaf', h('summary', h('span.logic-tree-name', ui.conceptTag(c.name, 'span.kw-chip.kw-concept', cs))),
          h('p.logic-tree-words', (c.words || []).join(', ')));
      })));
      if (kws.length) root0.appendChild(branch('Keywords', kws.length, [h('p.logic-tree-words', kws.join(', '))]));
    }
    if (!root0.children.length) root0.appendChild(h('p.logic-tree-none', 'Nothing in it'));
    return root0;
  }
  function keywordsLine(lib) {
    var k = (lib.keywords || []).length, c = (lib.concepts || []).length;
    return plural(k, 'keyword') + ', ' + plural(c, 'Concept');
  }

  /** Send your reading logic and keywords: from a conversation, to that person (to); else chosen. */
  function openSendReading(to) {
    if (!myMessagesOn()) { D.toast('Turn on your messages in your profile first. Reading lists are sent as a message.'); return; }
    myReading(function (list) {
      var lib = myKeywords();
      if (!list.people.length && !list.journals.length && !lib.keywords.length && !lib.concepts.length) { D.toast('You do not read anyone or any journal yet, and have no keywords.'); return; }
      readingPicker({
        title: to ? 'Send ' + to.name + ' your reading logic' : 'Send your reading logic', list: list,
        lead: 'Untick what to keep to yourself. They tick what to take.',
        extra: lib.keywords.length || lib.concepts.length ? { label: 'Keywords and concepts', sub: keywordsLine(lib) } : null,
        confirm: function (n) { return !n ? 'Tick something to send' : to ? 'Send' : 'Choose who gets ' + (n === 1 ? 'it' : 'these ' + n); },
        onConfirm: function (picked, v) {
          var send = { people: picked.people, journals: picked.journals.concat(picked.extra ? [lib] : []) };
          function sendTo(p) {
            C.rpc('send_reading_list', { recipient: p.id, list: send }, ui.guard(function (err) {
              if (err) { fail(err); return; }
              if (ui.top() === v) ui.pop();
              D.toast('Reading logic sent to ' + p.name);
            }));
          }
          if (to) sendTo(to); else choosePerson('Send your reading logic to', 'reading lists', sendTo);
        }
      });
    });
  }

  /** A reading list someone sent: tick what to read too. */
  function importReading(list, from) {
    var fs = S.follows();
    var fold = function (x) { return U.fold(x); };
    myReading(function (mine) {
      var members = mine.people.filter(function (x) { return x.kind === 'member'; }).map(function (x) { return x.id; });
      var me = C.state().user;
      var lib = (list.journals || []).filter(function (it) { return it && it.kind === LIBRARY_KIND; })[0] || null;
      readingPicker({
        title: 'Reading list from ' + from.name, list: { people: list.people || [], journals: (list.journals || []).filter(function (it) { return !(it && it.kind === LIBRARY_KIND); }) },
        extra: lib ? { label: 'Keywords and concepts', sub: keywordsLine(lib) } : null,
        lead: 'Untick anything you do not want to read. Journals come with ' + from.name + '\u2019s keyword groups.',
        have: function (it) {
          if (it.kind === 'member') return it.id === me ? 'That is you' : members.indexOf(it.id) >= 0 ? 'Already following' : '';
          if (it.kind === 'all-authors' || it.kind === 'all-journals') return '';
          return fs.some(function (f) { return f.kind === it.kind && fold(f.label) === fold(it.label); }) ? 'Already reading' : '';
        },
        confirm: function (n) { return n ? 'Read ' + (n === 1 ? 'this one' : 'these ' + n) : 'Tick what to read'; },
        onConfirm: function (picked, v) {
          var added = 0;
          // Concepts they use come along (yours are kept when the name is taken)
          var cs = S.concepts(), names = cs.map(function (c) { return U.fold(c.name); }), more = false;
          picked.people.concat(picked.journals).forEach(function (it) {
            (Array.isArray(it.concepts) ? it.concepts : []).forEach(function (c) {
              if (!c || !c.name || names.indexOf(U.fold(c.name)) >= 0) return;
              cs.push({ name: String(c.name).slice(0, 80), words: (Array.isArray(c.words) ? c.words : []).slice(0, 60).map(String) });
              names.push(U.fold(c.name)); more = true;
            });
          });
          var kwAdded = 0;
          // their keywords and Concepts, ticked: those you lack are added (yours are kept when the name is taken)
          if (lib && picked.extra) {
            var have = S.tagCounts().map(function (t) { return U.fold(t.tag); });
            (lib.keywords || []).slice(0, 500).forEach(function (k) {
              k = String(k || '').replace(/\s+/g, ' ').trim().slice(0, 80);
              if (k.length > 1 && have.indexOf(U.fold(k)) < 0) { S.addTag(k); have.push(U.fold(k)); kwAdded++; }
            });
            (lib.concepts || []).slice(0, 100).forEach(function (c) {
              if (!c || !c.name || names.indexOf(U.fold(c.name)) >= 0) return;
              cs.push({ name: String(c.name).slice(0, 80), words: (Array.isArray(c.words) ? c.words : []).slice(0, 60).map(String) });
              names.push(U.fold(c.name)); more = true; kwAdded++;
            });
          }
          if (more) S.setConcepts(cs);
          picked.people.concat(picked.journals).forEach(function (it) {
            if (it.kind === 'member') { C.follow(it.id, true, function () {}); added++; return; }
            if (it.kind === 'all-authors' || it.kind === 'all-journals') {
              var mineG = (it.kind === 'all-authors' ? S.authorGroups() : S.journalGroups()).groups;
              var joined = mineG.concat((it.keywords || []).slice(0, 30).filter(function (g) { return mineG.map(U.fold).indexOf(U.fold(g)) < 0; }));
              if (joined.length !== mineG.length) { if (it.kind === 'all-authors') S.setAuthorGroups(joined); else S.setJournalGroups(joined); added++; }
              return;
            }
            if ((it.kind !== 'author' && it.kind !== 'journal') || !/^filter=/.test(String(it.oa || ''))) return;
            var id = S.addFollow({ kind: it.kind, label: String(it.label).slice(0, 300), oa: it.oa, keywords: (it.keywords || []).slice(0, 30) });
            if (it.global === false) S.setFollowOption(id, 'global', false);
            if (it.all && it.kind === 'author') S.setFollowOption(id, 'all', true);
            added++;
          });
          ui.bridge().scheduleFeed(true);
          ui.feedNow('after you changed what you read');
          ui.pop();
          D.toast([added ? (added === 1 ? 'Reading 1 more' : 'Reading ' + added + ' more') : '', kwAdded ? plural(kwAdded, 'new keyword or Concept', 'new keywords and Concepts') : ''].filter(Boolean).join('; ') || 'Nothing new to take');
          if (isRoot()) render();
        }
      });
    });
  }

  /** After choosing the person: add a note? Then the same note editor as a paper's own note. */
  function askSendNote(rs, p, given) {
    function send(note) {
      each(rs, function (r, cb) { C.rpc('send_paper', { to_member: p.id, paper: paperOf(r, note) }, cb); }, function (done, again) {
        if (done) D.toast(rs.length === 1 ? 'Sent to ' + p.name : many(done, '1 paper') + ' sent to ' + p.name);
        else if (again) D.toast(rs.length === 1 ? 'You already sent this paper to ' + p.name : 'You already sent these papers to ' + p.name);
      });
    }
    if (given) { send(given.slice(0, NOTE_MAX)); return; }   // the paper's note goes with it
    D.dialog({
      title: 'Add a note?',
      body: 'Only ' + p.name + ' sees ' + (rs.length === 1 ? '\u201c' + rs[0].title + '\u201d' : 'these ' + rs.length + ' papers') + ', in your messages with them. A note goes with ' + (rs.length === 1 ? 'it' : 'them') + ', and is kept as their note if they add ' + (rs.length === 1 ? 'it' : 'them') + ' to their library.',
      cancel: 'Send without a note', onCancel: ui.guard(function () { send(''); }),
      confirm: 'Add a note', onConfirm: ui.guard(function () {
        ui.noteSheet({ title: 'Note for ' + p.name, sub: rs.length === 1 ? rs[0].title : rs.length + ' papers', max: NOTE_MAX, save: 'Send', onSave: function (text) { send(text); } });
      })
    });
  }

  function shareRef(sh) {
    return TESS.model.normalizeRef({ type: 'article', title: sh.title, doi: sh.doi || '', pmid: sh.pmid ? String(sh.pmid) : '', journal: sh.journal || '', year: sh.year || '', date: sh.published || '' });
  }

  var sharedUnseen = 0;

  /** Papers shared by the authors you follow, newest first; each marked fresh when not seen before. Marks them seen. */
  function timeline(cb) {
    if (!canShare()) { cb([]); return; }
    C.rpc('timeline', { lim: 100 }, ui.guard(function (err, list) {
      if (err || !Array.isArray(list)) { cb([]); return; }
      list = list.filter(function (sh) { return sh && sh.by; });
      C.rpc('received_papers', { lim: 100 }, ui.guard(function (e2, sent) {
        sent = !e2 && Array.isArray(sent) ? sent.filter(function (sh) { return sh && sh.by; }) : [];
        list.forEach(function (sh) { sh.key = 's' + sh.id; });
        sent.forEach(function (sh) { sh.key = 'p' + sh.id; sh.private = true; });
        list = list.concat(sent).sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
        var seen = S.getMeta('shares_seen', '');
        list.forEach(function (sh) { sh.fresh = sh.at > seen; });
        if (list.length) S.setMeta('shares_seen', list[0].at);
        sharedUnseen = 0;
        cb(list);
      }));
    }));
  }

  /** Papers shared by the authors you read, for the top of the New tab. choose(ref, share) handles a tap. */
  function sharedSection(choose) {
    var box = h('div.shared', { hidden: true });
    if (!canShare()) return box;
    C.rpc('timeline', { lim: 30 }, ui.guard(function (err, list) {
      if (err || !list || !list.length) return;
      var seen = S.getMeta('shares_seen', '');
      var refs = list.map(shareRef);
      var have = S.checkDuplicates(refs);
      box.hidden = false;
      box.appendChild(h('h2.section-title', 'Shared by authors you follow'));
      list.forEach(function (sh, i) {
        box.appendChild(h('button.share-row', { type: 'button', 'class': sh.at > seen ? 'is-fresh' : '', onclick: ui.guard(function () { choose(refs[i], sh, have[i]); }) },
          face(sh.by, 32),
          h('span.share-text',
            h('span.share-title', sh.title),
            h('span.share-sub', [sh.journal, sh.year].filter(function (x) { return x; }).join(', ')),
            h('span.share-by', 'Shared by ' + sh.by.name + ', ' + when(sh.at) + (have[i] !== null ? ' \u2013 in your library' : '')))));
      });
      S.setMeta('shares_seen', list[0].at);
      sharedUnseen = 0;
      ui.syncTabs();
    }));
    return box;
  }

  function myMessagesOn() { var m = member(); return !!(m && m.messages_on); }

  function openUrl(url) {
    ui.bridge().openUrl(url);
  }

  function openOwnProfile() {
    var m = member();
    if (m) openMember(m.id ? m : { id: C.state().user, name: m.name });
  }

  /** "0000-0002-1825-0097", from a bare id or an orcid.org link; '' when it is not one. */
  function cleanOrcid(v) {
    var m = /(\d{4}-\d{4}-\d{4}-\d{3}[\dXx])/.exec(String(v || ''));
    return m ? m[1].toUpperCase() : '';
  }

  /** The user id of a Google Scholar profile, from a link (\u2026citations?user=XXXX) or the id itself. */
  function cleanScholar(v) {
    v = String(v || '').trim();
    var m = /[?&]user=([A-Za-z0-9_-]{6,20})/.exec(v);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{6,20}$/.test(v) ? v : '';
  }

  function saveProfile(changes, done, failed) {
    C.rpc('set_profile', { changes: changes }, ui.guard(function (err, fresh) {
      if (err) { if (failed) failed(); fail(err); return; }
      if (fresh) setMember(fresh);
      if (done) done(fresh);
    }));
  }

  /**
   * A profile switch saved on the server: it flips at once (no message); the server's answer is what it then shows.
   * When the answer lacks the setting (a server not yet updated), it goes back and says so.
   */
  function saveSwitch(changes, key, want, p, paint, undo) {
    saveProfile(changes, function (fresh) {
      if (!fresh || !Object.prototype.hasOwnProperty.call(fresh, key)) {
        if (undo) undo();
        paint();
        D.dialog({ title: 'Not saved', cancel: 'Close', body: 'The Tesseract server does not have this setting yet, so it could not be saved. It works once the server is updated.' });
        return;
      }
      for (var k in fresh) if (Object.prototype.hasOwnProperty.call(fresh, k)) p[k] = fresh[k];
      paint();
    }, function () { if (undo) undo(); paint(); });
  }


  /** A member's profile on a page of its own; with host, drawn into it (your own, on the Profile subtab). */
  function openMember(p, host) {
    var mine = C.state().user === p.id;
    var head = h('div.profile');
    var papersBox = mine ? null : h('div.member-papers');
    var v = host ? {} : ui.frame(mine ? 'Your profile' : p.name, mine ? null : D.iconButton('more', 'More', ui.guard(function () { memberMenu(p); })), [head, papersBox]);
    if (host) { host.appendChild(head); if (papersBox) host.appendChild(papersBox); }
    if (papersBox) loadPapers(p, papersBox);
    v.refresh = function () {
      C.rpc(mine ? 'me' : 'member', mine ? {} : { who: p.id }, ui.guard(function (err, fresh) {
        if (err || !fresh) return;
        for (var k in fresh) if (Object.prototype.hasOwnProperty.call(fresh, k)) p[k] = fresh[k];
        if (mine) setMember(fresh);
        paint();
      }));
    };
    v.onShow = v.refresh;
    if (mine && p.logic_open) publishLogic(p);

    /** A link of the profile (ORCID, Google Scholar): a small open icon and its name; yours with a small Edit beside it. */
    function link(label, url, onEdit) {
      return h('span.profile-link',
        h('button.profile-link-open', { type: 'button', 'aria-label': 'Open ' + label, onclick: ui.guard(function () { openUrl(url); }) }, icon('open', 14), h('span.profile-link-label', label)),
        onEdit ? editTag(onEdit, 'Change ' + label) : null);
    }
    /** The small Edit beside something of yours. */
    function editTag(onclick, aria) {
      return h('button.edit-tag', { type: 'button', 'aria-label': aria || 'Edit', onclick: ui.guard(onclick) }, icon('edit', 14));
    }
    // typing in place: the field being changed and its box, kept across repaints
    var editing = null, editPad = null;
    function startEdit(key, pad) { editing = key; editPad = pad; paint(); }
    function endEdit() { editing = null; editPad = null; paint(); }
    function slot(key, node) { return editing === key && editPad ? editPad : node; }
    /** A box to type in, where the field was: Cancel and Save under it. opts: value, placeholder, label, type, multiline, max, note, onSave(text, saveButton). */
    function textEditor(opts) {
      var input = opts.multiline
        ? h('textarea.input.inline-input', { rows: 3, maxlength: opts.max ? String(opts.max) : null, placeholder: opts.placeholder || '', 'aria-label': opts.label })
        : h('input.input.inline-input', { type: opts.type || 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: opts.placeholder || '', 'aria-label': opts.label });
      input.value = opts.value || '';
      var left = opts.max ? h('span.note-line.flush.bio-left') : null;
      function count() { if (left) left.textContent = (opts.max - input.value.length) + ' characters left'; }
      input.addEventListener('input', count); count();
      var save = h('button.btn.btn-primary.btn-inline', { type: 'button' }, 'Save');
      function submit() { opts.onSave(input.value.trim(), save); }
      save.addEventListener('click', ui.guard(submit));
      if (!opts.multiline) onEnter(input, submit);
      root.setTimeout(function () { input.focus(); }, 50);
      return h('div.inline-edit', opts.note ? h('p.note-line.flush', opts.note) : null, input,
        h('div.inline-edit-buttons', left, h('button.btn.btn-quiet.btn-inline', { type: 'button', onclick: ui.guard(endEdit) }, 'Cancel'), save));
    }
    /** A plus and a short name: add it. */
    function addRow(label, onclick, ic) {
      return h('button.inline-link.profile-add', { type: 'button', onclick: ui.guard(onclick) }, icon(ic || 'plus', 15), h('span', label));
    }

    function editField(title, hint, current, clean, key, example) {
      startEdit(key, textEditor({ label: title, note: hint, value: current, placeholder: example, onSave: function (raw) {
        var val = raw ? clean(raw) : '';
        if (raw && !val) { D.toast(key === 'orcid' ? 'An ORCID looks like 0000-0002-1825-0097' : 'Paste the link to your Google Scholar profile'); return; }
        var ch = {};
        ch[key] = val;
        saveProfile(ch, function () { p[key] = val || null; endEdit(); v.refresh(); });
      } }));
    }

    function paint() {
      D.clear(head);
      var pic = face(p, 120, Math.round(120 * PHOTO_RATIO));   // a rounded square
      if (mine && !PHOTOS) {
        // your tesseract, where a photo would be: grey while the network is off, in the app icon's colours while on (its
        // inner cube lit); switching turns it once in 4D as the colour comes or goes
        if (!netSpin) { netSpin = D.tesseractSpinner(84, { parts: true, rest: true, cls: '.net-cube', mix: p.network_off ? 0 : 1 }); pulseNet(); }
        if (!netTurning) restSpin();
        var spot = D.avatar('', 120, Math.round(120 * PHOTO_RATIO));
        D.clear(spot); spot.appendChild(netSpin.node);
        // tapped while the network is on: its cubes light once, one after another
        head.appendChild(h('div.profile-top', h('button.profile-photo.is-placeholder.net-flash', { type: 'button', 'aria-label': 'Your tesseract',
          onclick: ui.guard(function () {
            if (p.network_off || netTurning || !netSpin) return;
            netSpin.lightCells(1, 83, restSpin);
          }) }, spot)));
      } else if (mine) head.appendChild(h('div.profile-top', h('button.profile-photo.is-mine', { type: 'button', 'class': p.photo ? '' : 'is-placeholder', 'aria-label': 'Change photo', onclick: ui.guard(photoMenu) }, pic, h('span.profile-photo-edit', icon('camera', 16))), netSide()));
      else head.appendChild(p.photo ? h('button.profile-photo', { type: 'button', 'aria-label': 'Show the photo of ' + p.name, onclick: ui.guard(function () { D.photoViewer(p.photo, p.name); }) }, pic)
        : h('div.profile-photo', pic));
      if (editing === 'name') head.appendChild(editPad);
      else head.appendChild(h('h2.profile-name', p.name, mine ? editTag(editName, 'Change your name') : null));
      // a ? after each switch: what it does
      function what(title, body) {
        return h('button.switch-what', { type: 'button', 'aria-label': 'What is this: ' + title, title: 'What is this?',
          onclick: ui.guard(function () { D.dialog({ title: title, cancel: 'Close', body: body }); }) }, '?');
      }
      function netWhat() {
        return what('Tesseract network', 'Deactivated, other users cannot find your Tesseract profile, follow you or send you messages. Like any other scientist, they can still find your name through your publication record and read your papers. The people who already follow you stay connected, and your library on this phone is not touched.');
      }
      if (p.affiliation) head.appendChild(mine ? h('button.profile-sub.profile-inst', { type: 'button', 'aria-label': 'Change your institute', onclick: ui.guard(pickInstitute) }, p.affiliation)
        : h('p.profile-sub', p.affiliation));
      else if (mine) head.appendChild(h('button.inline-link.profile-add', { type: 'button', onclick: ui.guard(pickInstitute) }, '+ Add your institute from one of your papers'));
      if (editing === 'bio') head.appendChild(editPad);
      else if (p.bio) head.appendChild(h('p.profile-bio', p.bio, mine ? editTag(editBio, 'Change your bio') : null));
      else if (mine) head.appendChild(addRow('Bio', editBio));
      head.appendChild(h('p.profile-sub', verifiedLine(p)));
      // the links in a line: a small open icon and a name each; yours with Edit, or a plus to add them
      function editOrcid() { editField('ORCID', p.orcid ? 'Leave empty to remove it.' : 'Your ORCID iD or the link to your ORCID page.', p.orcid || '', cleanOrcid, 'orcid', '0000-0002-1825-0097'); }
      function editScholar() { editField('Google Scholar', p.scholar ? 'Leave empty to remove it.' : 'Paste the link to your Google Scholar profile.', p.scholar ? 'https://scholar.google.com/citations?user=' + p.scholar : '', cleanScholar, 'scholar', 'https://scholar.google.com/citations?user=\u2026'); }
      var links = h('div.profile-links');
      if (p.orcid) links.appendChild(link('ORCID', 'https://orcid.org/' + p.orcid, mine ? editOrcid : null));
      else if (mine) links.appendChild(addRow('ORCID', editOrcid));
      if (p.scholar) links.appendChild(link('Google Scholar', 'https://scholar.google.com/citations?user=' + encodeURIComponent(p.scholar), mine ? editScholar : null));
      else if (mine) links.appendChild(addRow('Google Scholar', editScholar));
      if (links.firstChild) head.appendChild(links);
      if (editing === 'orcid' || editing === 'scholar') head.appendChild(editPad);

      if (mine) {
        // the three switches in one column, their switches lined up (each label has room for its longest wording, so
        // nothing moves when it changes), a ? after each: the reading logic, the Personal library, then the network
        head.appendChild(h('div.profile-switches',
          h('div.switch-row', logicToggle(), what('Reading logic', 'The authors and journals you read, with their keywords, and your keywords and Concepts. Shared, it shows on your profile for your followers or for everyone, and they can save what they want of it. Private, only you see it.')),
          h('div.switch-row', libraryToggle(), what('Personal library', 'Your papers, read only: never your notes or PDFs. Open to your followers or to everyone, they can open it under Libraries and add papers from it to their own.')),
          h('div.switch-row', networkToggle(), netWhat())));
        head.appendChild(emailsBox());
        return;
      }
      // their reading logic, when they share it openly: see it, and save what you want of it
      if (p.logic_open && p.logic && !p.network_off) head.appendChild(h('div.profile-logic',
        h('span.profile-logic-text', h('span.profile-field-label', 'Reading logic'), h('span.profile-logic-sub', logicLine(p.logic))),
        h('button.btn.btn-outline.btn-small', { type: 'button', onclick: ui.guard(function () { importReading(p.logic, p); }) }, 'See and save')));
      var rel = relation(p);
      if (rel) head.appendChild(h('p.profile-rel', rel));
      var followBtn = h('button.btn', { type: 'button', 'class': p.i_follow || p.follow_pending ? 'btn-outline' : 'btn-primary',
        onclick: ui.guard(function () { if (p.i_follow) unfollow(p, paint); else follow(p, paint); }) },
        followLabel(p));
      var reading = !!paperFollowOf(p);
      var readBtn = h('button.btn.btn-outline', { type: 'button', 'class': reading ? 'is-on' : '', onclick: ui.guard(function () { readAuthor(p, paint); }) }, reading ? 'Reading' : 'Read');
      var canMessage = myMessagesOn() && p.messages_on;
      var msgBtn = h('button.btn.btn-outline', { type: 'button', disabled: !canMessage, onclick: ui.guard(function () { openThread(p); }) }, 'Message');
      head.appendChild(h('div.profile-actions', followBtn, readBtn, msgBtn));
      head.appendChild(h('p.help-note.note-line.flush.profile-explain', 'Follow: they see it, and you get the papers they share. Read: private; their new papers come to your Public library.'));
      if (!myMessagesOn()) head.appendChild(h('p.note-line.flush', 'Your messages are off. ', h('button.inline-link', { type: 'button', onclick: ui.guard(function () {
        saveProfile({ messages_on: true }, function () { var m = member(); if (m) { m.messages_on = true; setMember(m); } D.toast('Messages are on'); paint(); });
      }) }, 'Switch them on.')));
      else if (!p.messages_on) head.appendChild(h('p.note-line.flush', p.name + ' does not take messages.'));
    }

    /**
     * The network switch, small, under your name, after its label: on, the network is active and the tesseract (in the app icon's
     * colours) turns once; off (as after sign-up), an empty box, and others cannot find this profile, follow it or
     * message you; connections stay. Sharing your library: its switch, under the reading logic's.
     */
    /** Share your reading logic openly: others see it on your profile and can save it for themselves. */
    function logicToggle() {
      // off, followers or everyone (a server from before followers: everyone, as logic_open)
      var now = p.logic_share || (p.logic_open ? 'everyone' : 'off'), on = now !== 'off';
      var box = h('span.switch-track', h('span.switch-knob'));
      function set(v) {
        var was = { logic_share: p.logic_share, logic_open: p.logic_open };
        p.logic_share = v; p.logic_open = v !== 'off';
        paint();
        function undo() { p.logic_share = was.logic_share; p.logic_open = was.logic_open; }
        if (v === 'off') { saveSwitch({ logic_share: 'off', logic_open: false }, 'logic_open', false, p, paint, undo); return; }
        myLogic(function (logic) {
          // followers only: asked of the server as logic_share alone (a server without it changes nothing and says so)
          if (v === 'followers') saveSwitch({ logic_share: v, logic: logic }, 'logic_share', v, p, paint, undo);
          else saveSwitch({ logic_share: v, logic_open: true, logic: logic }, 'logic_open', true, p, paint, undo);
        });
      }
      return h('button.logic-toggle', { type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'class': on ? 'is-on' : '',
        onclick: ui.guard(function () {
          if (on) { set('off'); return; }
          if (p.network_off) { D.toast('Switch your network on first'); return; }
          var entry = D.sheet({ title: 'Share your reading logic' }, h('div.sheet-pad',
            h('p.help-note.sheet-note.flush', 'The authors and journals you read with their keywords, and your keywords and Concepts.'),
            h('div.actions', { role: 'radiogroup' }, [['followers', 'Your followers', 'On your profile, for people who follow you'], ['everyone', 'Everyone on Tesseract', 'On your profile, for any member']].map(function (c) {
              return h('button.action', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: ui.guard(function () { entry.close(); set(c[0]); }) },
                h('span.action-icon', h('span.radio-dot')), h('span.action-text', h('span.action-label', c[1]), h('span.action-hint', c[2])));
            }))));
        }) }, h('span.net-label', now === 'everyone' ? 'Reading logic is open to everyone' : now === 'followers' ? 'Reading logic is open to your followers' : 'Reading logic is private'), box);
    }

    /**
     * Your Personal library, under the reading logic's switch: private (the start), or open to your followers or to every
     * member (asked when it is switched on). Read only: never your notes or PDFs.
     */
    function libraryToggle() {
      var now = p.library_share || 'off', on = now !== 'off';
      var box = h('span.switch-track', h('span.switch-knob'));
      function set(v) {
        var was = p.library_share;
        p.library_share = v;
        paint();
        saveSwitch({ library_share: v }, 'library_share', v, p, paint, function () { p.library_share = was; });
      }
      return h('button.logic-toggle.library-toggle', { type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'class': on ? 'is-on' : '',
        onclick: ui.guard(function () {
          if (on) { set('off'); return; }
          if (p.network_off) { D.toast('Switch your network on first'); return; }
          var entry = D.sheet({ title: 'Open your Personal library' }, h('div.sheet-pad',
            h('p.help-note.sheet-note.flush', 'Your papers, read only. Never your notes or PDFs.'),
            h('div.actions', { role: 'radiogroup' }, [['followers', 'Your followers', 'They can add it to their Libraries'], ['everyone', 'Everyone on Tesseract', 'Any member can open it']].map(function (c) {
              return h('button.action', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: ui.guard(function () { entry.close(); set(c[0]); }) },
                h('span.action-icon', h('span.radio-dot')), h('span.action-text', h('span.action-label', c[1]), h('span.action-hint', c[2])));
            }))));
        }) }, h('span.net-label', now === 'everyone' ? 'Personal library is open to everyone' : now === 'followers' ? 'Personal library is open to your followers' : 'Personal library is private'), box);
    }

    function networkToggle() {
      var on = !p.network_off;
      var box = h('span.switch-track', h('span.switch-knob'));
      return h('button.net-toggle', { type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'class': on ? 'is-on' : '',
        onclick: ui.guard(function () {
          // flipped at once; deactivating also stops sharing the library (the server does the same)
          var was = { network_off: p.network_off, library_share: p.library_share };
          p.network_off = on;
          if (on) p.library_share = 'off';
          paint();
          // the tesseract above turns once, its colour coming (on) or going (off); switched on, its 8 cubes then light one
          // after another, three times round, and it stops on the inner cube, which stays lit
          var still = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (netSpin && !still) {
            netTurning = true;
            netSpin.setLit(null);
            // switched on: the cubes light one after another all through the turn, on until the inner cube,
            // stopping on the inner cube; switched off: the turn alone, into grey
            if (!on) netSpin.turnAndLight(2, 1300, 0, 83, 1, function () { netTurning = false; restSpin(); });
            else netSpin.turnOnce(2, 1300, function () { netTurning = false; restSpin(); }, 0);
          } else restSpin();
          saveSwitch(on ? { network_off: true, library_share: 'off' } : { network_off: false }, 'network_off', on, p, paint, function () {
            p.network_off = was.network_off; p.library_share = was.library_share;
          });
        }) }, h('span.net-label', on ? 'Tesseract network is active' : 'Tesseract network is deactivated'), box);
    }

    /**
     * Your addresses: the institutional one (the account's; it can change, proven as when joining) and a personal one
     * to sign in with too. Kept a moment, so a repaint does not ask the server again.
     */
    var emailInfo = null, emailAt = 0;
    var netSpin = null, netTurning = false;   // your tesseract above your name, and whether it is turning
    // at rest: grey while the network is off; in colour with its inner cube lit while on
    function restSpin() {
      if (!netSpin) return;
      netSpin.setMix(p.network_off ? 0 : 1);
      netSpin.setLit(p.network_off ? null : netSpin.inner);
    }
    // every ten seconds while the network is on and the profile is in view: one quick round of the 8 cubes, as fast as
    // when it is switched on but without turning, ending on the inner cube
    var pulseT = null;
    function pulseNet() {
      if (pulseT) return;
      pulseT = root.setInterval(function () {
        if (!netSpin || !netSpin.node.isConnected) { root.clearInterval(pulseT); pulseT = null; return; }
        if (p.network_off || netTurning || root.document.hidden || !netSpin.node.offsetParent) return;
        netSpin.lightCells(1, 83, restSpin);
      }, 10000);
    }
    var secBody = null, secEntry = null;   // Account security's dialog, while it is open: its body
    // a line each: its name, the address, and a small Edit
    function fieldRow(label, value, onclick) {
      return h('div.profile-field', h('span.profile-field-label', label), value ? h('span.profile-field-value', value) : null, editTag(onclick, 'Change ' + label.toLowerCase()));
    }
    function emailsBox() {
      var box = h('div.profile-emails');
      // Account security: in the menu (three stripes), a dialog of its own
      securityOf = { open: openSecurity, head: head };
      drawSecurity(emailInfo);   // the dialog, when open, follows the profile (a change begun, saved or cancelled)
      if (!emailInfo || Date.now() - emailAt > 20000) {
        C.fn('emails', null, ui.guard(function (err, e) {
          if (err || !e || !e.institutional) return;   // a server without addresses yet: nothing shown
          emailInfo = e; emailAt = Date.now();
          drawSecurity(e);
        }));
      }
      return box;
    }
    /**
     * Account security, in a dialog of its own: your personal email (to sign in with too) and your password, each
     * changed in place there. Closed, a change begun in it and not saved is dropped.
     */
    function openSecurity() {
      if (secBody) return;
      secBody = h('div.security-body');
      secEntry = D.dialog({ title: 'Account security', cancel: 'Close', body: secBody, onClose: function () {
        secBody = null; secEntry = null;
        if (editing === 'password' || editing === 'email-personal' || editing === 'email-institution') endEdit();
      } });
      drawSecurity(emailInfo);
    }
    function drawSecurity(e) {
      if (!secBody) return;
      D.clear(secBody);
      if (e) {
        // the institutional email (and a change of it under way), then the personal one
        secBody.appendChild(slot('email-institution', fieldRow('Institutional email', e.institutional, function () { emailSheet('institution'); })));
        if (e.change_request) secBody.appendChild(h('p.note-line.flush.profile-email-note', 'Waiting for ' + e.change_request.endorser + ' to confirm ' + e.change_request.email + ' as your new address.'));
        else if (e.institution_pending && e.institution_pending.proved) {
          secBody.appendChild(h('p.note-line.flush.profile-email-note', 'New institutional email ' + e.institution_pending.email + ': ask a corresponding author to confirm you. ',
            h('button.inline-link', { type: 'button', onclick: ui.guard(function () { emailSheet('institution', e.institution_pending.email); }) }, 'Continue')));
        }
        if (e.personal) secBody.appendChild(fieldRow('Personal email', e.personal, function () {
          D.actionSheet(e.personal, [
            { icon: 'edit', label: 'Use another personal email', action: ui.guard(function () { emailSheet('personal'); }) },
            { icon: 'trash', label: 'Remove it', hint: 'You then sign in with your institutional email only', danger: true, action: ui.guard(function () {
              C.fn('remove_personal_email', null, ui.guard(function (err) { if (err) { D.toast(err.message); return; } D.toast('Personal email removed'); reloadEmails(); }));
            }) }]);
        }));
        else secBody.appendChild(slot('email-personal', addRow('Personal email', function () { emailSheet('personal'); })));
        if (e.personal && editing === 'email-personal' && editPad) secBody.appendChild(editPad);
      }
      secBody.appendChild(slot('password', S.getMeta('has_password', '') ? addRow('Change password', editPassword, 'edit') : addRow('Set a password', editPassword)));
      // the account itself: blocked people, signing out, deleting it (the dialog closes first)
      function then(fn) { return ui.guard(function () { if (secEntry) secEntry.close(); fn(); }); }
      var blocked = S.getMeta('people_blocked', '');
      secBody.appendChild(h('div.security-actions',
        blocked && JSON.parse(blocked).length ? h('button.btn.btn-outline.btn-block', { type: 'button', onclick: then(openBlocked) }, icon('close', 16), 'Blocked people') : null,
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: then(signOut) }, icon('export', 16), 'Sign out', h('span.security-hint', C.state().email || '')),
        h('button.btn.btn-outline.btn-block.security-delete', { type: 'button', onclick: then(deleteAccount) }, icon('trash', 16), 'Delete my account')));
    }
    function reloadEmails() { emailAt = 0; paint(); }
    /** Your password, typed in place. */
    function editPassword() {
      var f = passwordFields();
      var save = h('button.btn.btn-primary.btn-inline', { type: 'button' }, 'Save');
      save.addEventListener('click', ui.guard(function () { var pw = f.value(); if (pw) savePassword(pw, save, endEdit); }));
      startEdit('password', h('div.inline-edit', h('p.help-note.note-line.flush', 'You then sign in with your email address and this password.'), f.nodes,
        h('div.inline-edit-buttons', h('button.btn.btn-quiet.btn-inline', { type: 'button', onclick: ui.guard(endEdit) }, 'Cancel'), save)));
    }

    /**
     * A personal address to add, or a new institutional address: a code to the address, then (institutional) either
     * your papers give it for correspondence, or a corresponding author there confirms you. Never with an invite.
     */
    function emailSheet(purpose, proven) {
      var inst = purpose === 'institution';
      // in place of the address, with Cancel under it
      var pad = h('div');
      var entry = { close: endEdit };
      startEdit('email-' + purpose, h('div.inline-edit', pad, h('div.inline-edit-buttons', h('button.btn.btn-quiet.btn-inline', { type: 'button', onclick: ui.guard(endEdit) }, 'Cancel'))));
      var sentTo = proven || '';
      function stepAddress() {
        D.clear(pad);
        var input = h('input.input', { type: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false',
          placeholder: inst ? 'name@institution.org' : 'name@gmail.com', 'aria-label': inst ? 'New institutional email' : 'Personal email' });
        var go = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Send a code');
        function submit() {
          var addr = input.value.trim().toLowerCase();
          if (!C.validEmail(addr)) { D.toast('Type an email address'); input.focus(); return; }
          go.disabled = true;
          C.fn('send_email_code', { purpose: purpose, email: addr }, ui.guard(function (err) {
            go.disabled = false;
            if (err) { D.toast(err.message); return; }
            sentTo = addr; stepCode();
          }));
        }
        go.addEventListener('click', ui.guard(submit));
        onEnter(input, submit);
        pad.appendChild(h('p.sheet-note.flush', inst
          ? 'As when you joined: a code goes to the new address. Then either your papers give it for correspondence, or the corresponding author of a paper you published together, at the same institution, confirms you.'
          : 'You then sign in with it or your institutional email, and the same password. A code goes to it first.'));
        pad.appendChild(h('label.field', h('span.field-label', inst ? 'New institutional email' : 'Personal email'), input));
        pad.appendChild(go);
        root.setTimeout(function () { input.focus(); }, 60);
      }
      function stepCode() {
        D.clear(pad);
        var box = h('input.input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: '123456', 'aria-label': 'Code' });
        var go = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Confirm');
        function submit() {
          var c = box.value.replace(/\s+/g, '');
          if (!/^\d{6}$/.test(c)) { D.toast('Enter the code from the email'); box.focus(); return; }
          go.disabled = true;
          C.fn('confirm_email_code', { purpose: purpose, code: c }, ui.guard(function (err, r) {
            go.disabled = false;
            if (err) { D.toast(err.message); return; }
            if (!inst) { entry.close(); D.toast('Personal email added'); reloadEmails(); return; }
            if (r && r.changed) {
              entry.close();
              D.dialog({ title: 'Your address is changed', cancel: 'Close', body: 'Your institutional email is now ' + r.email + ': your papers give it for correspondence. Sign in with it from now on.' });
              reloadEmails();
              return;
            }
            stepCoauthor();
          }));
        }
        go.addEventListener('click', ui.guard(submit));
        onEnter(box, submit);
        pad.appendChild(h('p.sheet-note.flush', 'We emailed a code to ', h('b', sentTo), '. It can take a minute; check the spam folder too.'));
        pad.appendChild(h('label.field', h('span.field-label', 'Code'), box));
        pad.appendChild(go);
        pad.appendChild(h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(stepAddress) }, 'Use another address'));
        root.setTimeout(function () { box.focus(); }, 60);
      }
      function stepCoauthor() {
        D.clear(pad);
        reloadEmails();
        pad.appendChild(h('p.sheet-note.flush', h('b', sentTo), ' is confirmed as yours, but no paper of yours gives it for correspondence. ' +
          'Choose a paper you published with a corresponding author at the same institution: they confirm you, and your address changes then.'));
        pad.appendChild(coauthorPicker(function (plan) {
          C.fn('request_address_coauthor', { pmid: plan.pmid, endorser_email: plan.endorser_email, name: plan.name }, ui.guard(function (err) {
            if (err) { D.toast(err.message); return; }
            entry.close();
            D.dialog({ title: 'Request sent', cancel: 'Close', body: 'We emailed ' + plan.endorser_name + ' (' + plan.endorser_email + ') a link to confirm you. ' +
              'Your address changes to ' + sentTo + ' when they do; until then you sign in as before.' });
            reloadEmails();
          }));
        }));
      }
      if (inst && proven) stepCoauthor(); else stepAddress();
    }

    /** A short bio, 300 characters at most, shown under your name. */
    // your name as on your papers, changed a little (as the server allows): one space and one hyphen added, one letter's case
    function editName() {
      C.rpc('my_paper_name', {}, ui.guard(function (err, orig) {
        if (err || typeof orig !== 'string') {
          D.dialog({ title: 'Not yet', cancel: 'Close', body: 'The Tesseract server cannot change names yet. It works once the server is updated.' });
          return;
        }
        startEdit('name', textEditor({ label: 'Your name', value: p.name, note: 'As on your papers. You can add one space and one hyphen, and change one letter between capital and small.', onSave: function (text) {
          if (text === p.name) { endEdit(); return; }
          if (!nameChangeOk(orig, text)) { D.toast('Add one space and one hyphen at most, and change one letter\u2019s case at most'); return; }
          C.rpc('set_name', { new_name: text }, ui.guard(function (e2, fresh) {
            if (e2) { fail(e2); return; }
            if (fresh) setMember(fresh);
            p.name = text;
            endEdit();
            v.refresh();
          }));
        } }));
      }));
    }
    function editBio() {
      var MAX = 300;
      startEdit('bio', textEditor({ label: 'Your bio', multiline: true, max: MAX, value: p.bio, placeholder: 'What you work on, in a sentence or two', onSave: function (text) {
        var bio = text.replace(/\s+/g, ' ').trim().slice(0, MAX);
        saveProfile({ bio: bio }, function () { p.bio = bio || null; endEdit(); v.refresh(); });
      } }));
    }


    /**
     * Your institute, from one of your papers: those you joined with, and those in your Personal library with your family
     * name among the authors; or any PMID or DOI. The server reads PubMed and takes your affiliation on that paper.
     */
    function pickInstitute() {
      var words = String(p.name || '').trim().split(/\s+/), family = U.fold(words[words.length - 1] || '').replace(/[^a-z]/g, '');
      var papers = [], seen = {};
      function add(ref, label) {
        var key = ref.pmid ? 'p' + ref.pmid : ref.doi ? 'd' + String(ref.doi).toLowerCase() : '';
        if (!key || seen[key]) return;
        seen[key] = 1;
        papers.push({ paper: ref.pmid ? String(ref.pmid) : ref.doi, title: label || ref.title || ('PMID ' + ref.pmid), sub: [ref.journal, ref.year].filter(Boolean).join(', ') });
      }
      var M = TESS.model;
      if (family) S.list({ q: 'author:"' + words[words.length - 1].replace(/"/g, '') + '"', limit: 200 }).rows.forEach(function (row) {
        var r = S.get(row.id);
        if (r && (r.authors || []).some(function (a) { return U.fold(M.nameParts(a).family).replace(/[^a-z]/g, '') === family; })) add(r);
      });
      (p.pmids || []).forEach(function (id) { add({ pmid: id }); });
      var input = h('input.input', { type: 'text', placeholder: 'PMID or DOI of one of your papers', 'aria-label': 'PMID or DOI', autocapitalize: 'none', spellcheck: 'false' });
      var list = h('div.actions', { role: 'list' });
      var entry;
      function take(paper) {
        if (!paper) return;
        entry.close();
        D.toast('Reading the paper in PubMed\u2026');
        C.fn('affiliation_from_paper', { paper: paper }, ui.guard(function (err, res) {
          if (err) { D.dialog({ title: 'No institute found', body: err.message, cancel: 'Close' }); return; }
          p.affiliation = res.affiliation;
          var m = member(); if (m) { m.affiliation = res.affiliation; setMember(m); }
          D.toast('Your institute: ' + res.affiliation);
          v.refresh(); paint();
        }));
      }
      papers.slice(0, 30).forEach(function (x) {
        list.appendChild(h('button.action', { type: 'button', role: 'listitem', onclick: ui.guard(function () { take(x.paper); }) },
          h('span.action-text', h('span.action-label', x.title), x.sub ? h('span.action-hint', x.sub) : null)));
      });
      var items = [h('p.help-note.sheet-note.flush', 'Choose one of your papers: your institute is taken from your affiliation on it in PubMed.'), input,
        h('button.btn.btn-primary.btn-block', { type: 'button', onclick: ui.guard(function () { take(input.value.trim()); }) }, 'Use this paper'), list];
      if (p.affiliation) items.push(h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () {
        entry.close();
        saveProfile({ affiliation: '' }, function () { p.affiliation = null; v.refresh(); paint(); });
      }) }, 'Remove your institute'));
      entry = D.sheet({ title: 'Your institute' }, h('div.sheet-pad', items));
    }

    function photoMenu() {
      var items = [p.photo ? { icon: 'person', label: 'Show your photo', action: ui.guard(function () { D.photoViewer(p.photo, p.name); }) } : null,
        { icon: 'image', label: p.photo ? 'Choose a new photo' : 'Choose a photo', action: ui.guard(function () { pickPhoto(function (data) {
        saveProfile({ photo: data }, function () { v.refresh(); D.toast('Photo saved'); });
      }); }) }];
      if (p.photo) items.push({ icon: 'trash', label: 'Remove photo', danger: true, action: ui.guard(function () { saveProfile({ photo: '' }, function () { delete photoCache[p.id]; p.photo = null; p.has_photo = false; paint(); v.refresh(); }); }) });
      D.actionSheet('Profile photo', items);
    }

    paint();
    if (host) v.refresh(); else ui.push(v);
  }

  // ---------------------------------------------------------------- profile photo: pick, crop, save

  var photoWanted = null;

  function pickPhoto(done) {
    photoWanted = done;
    ui.bridge().pickPhoto();
  }

  /** The native side delivers the picked picture (upright, at most 1280 px) as a JPEG data URL. */
  function onPhoto(ev) {
    var done = photoWanted;
    photoWanted = null;
    if (!done) return;
    if (!ev.ok || !ev.data) { D.toast(ev.message || 'That picture could not be opened.'); return; }
    openCropper(ev.data, done);
  }

  var PHOTO_RATIO = 1;   // the profile photo: a square with softly rounded corners (height = width x this)
  /** Crop to a square: drag to move, pinch or slide to zoom. Saves a 512 px JPEG. */
  function openCropper(src, done) {
    var size = Math.min(root.innerWidth - 48, 320), tall = Math.round(size * PHOTO_RATIO);
    var img = h('img.crop-img', { alt: '', draggable: 'false' });
    var stage = h('div.crop-stage', { style: 'width:' + size + 'px;height:' + tall + 'px' }, img, h('div.crop-ring'));
    var zoom = h('input.crop-zoom', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': 'Zoom' });
    var save = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Use this photo');
    var v = ui.frame('Crop photo', null, h('div.crop', stage, h('div.crop-zoom-row', icon('image', 16), zoom, icon('image', 22)),
      h('p.help-note.note-line.crop-hint', 'Drag to move, pinch or slide to zoom.')), save);
    var st = { base: 1, z: 1, x: 0, y: 0, w: 0, hgt: 0 };

    function clamp() {
      var s = st.base * st.z, w = st.w * s, ht = st.hgt * s;
      st.x = Math.min(0, Math.max(size - w, st.x));
      st.y = Math.min(0, Math.max(tall - ht, st.y));
    }
    function draw() {
      clamp();
      var s = st.base * st.z;
      img.style.width = (st.w * s) + 'px';
      img.style.height = (st.hgt * s) + 'px';
      img.style.transform = 'translate(' + st.x + 'px,' + st.y + 'px)';
    }
    function setZoom(z, cx, cy) {
      z = Math.max(1, Math.min(4, z));
      var old = st.base * st.z, next = st.base * z;
      cx = cx === undefined ? size / 2 : cx;
      cy = cy === undefined ? tall / 2 : cy;
      st.x = cx - (cx - st.x) * next / old;
      st.y = cy - (cy - st.y) * next / old;
      st.z = z;
      zoom.value = String(z);
      draw();
    }
    img.addEventListener('load', function () {
      st.w = img.naturalWidth;
      st.hgt = img.naturalHeight;
      st.base = Math.max(size / st.w, tall / st.hgt);
      st.x = (size - st.w * st.base) / 2;
      st.y = (tall - st.hgt * st.base) / 2;
      save.disabled = false;
      draw();
    });
    img.src = src;
    zoom.addEventListener('input', function () { setZoom(parseFloat(zoom.value)); });

    var pointers = {}, last = null;
    function points() { return Object.keys(pointers).map(function (k) { return pointers[k]; }); }
    stage.addEventListener('pointerdown', function (e) {
      stage.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      last = null;
    });
    stage.addEventListener('pointermove', function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var pts = points(), r = stage.getBoundingClientRect();
      if (pts.length === 1) {
        if (last && last.n === 1) { st.x += pts[0].x - last.x; st.y += pts[0].y - last.y; draw(); }
        last = { n: 1, x: pts[0].x, y: pts[0].y };
      } else if (pts.length >= 2) {
        var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        var cx = (pts[0].x + pts[1].x) / 2 - r.left, cy = (pts[0].y + pts[1].y) / 2 - r.top;
        if (last && last.n === 2 && last.d) setZoom(st.z * d / last.d, cx, cy);
        last = { n: 2, d: d };
      }
      e.preventDefault();
    });
    function up(e) { delete pointers[e.pointerId]; last = null; }
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);

    save.addEventListener('click', ui.guard(function () {
      var s = st.base * st.z, out = 512, outH = Math.round(out * PHOTO_RATIO);   // sharp enough full screen; quality drops below to stay under the size limit
      var canvas = root.document.createElement('canvas');
      canvas.width = out; canvas.height = outH;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, -st.x / s, -st.y / s, size / s, tall / s, 0, 0, out, outH);
      var q = 0.86, data = canvas.toDataURL('image/jpeg', q);
      while (data.length > 58000 && q > 0.4) { q -= 0.08; data = canvas.toDataURL('image/jpeg', q); }
      ui.pop();
      done(data);
    }));
    ui.push(v);
    v.testState = st;
  }

  /** Below a member's profile: their papers, newest first (OpenAlex, found through a paper that verified them). */
  function loadPapers(p, box) {
    box.appendChild(h('h2.section-title.papers-title', 'Papers'));
    var status = h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Finding their papers\u2026'));
    box.appendChild(status);
    // OpenAlex often splits one person into several records: every paper that verified them names one of them
    var pmids = (p.pmids || []).slice(0, 8), ids = [], left = pmids.length;
    if (!left) { O.resolveAuthor(null, p.name, ui.guard(function (res) { found(res.author ? [res.author.id] : []); })); return; }
    pmids.forEach(function (pmid) {
      O.resolveAuthor({ pmid: String(pmid) }, p.name, ui.guard(function (res) {
        if (res.author && res.author.id && ids.indexOf(res.author.id) < 0) ids.push(res.author.id);
        if (!--left) found(ids);
      }));
    });
    function found(ids) {
      if (!ids.length) { D.clear(status); status.appendChild(h('p', 'Their papers could not be found in OpenAlex.')); return; }
      var res = { author: { id: ids.join('|') } };
      O.authorWorks(res.author.id, ui.guard(function (w) {
        D.clear(status);
        var refs = (w && w.results) || [];
        if (!refs.length) { status.appendChild(h('p', w && w.note ? w.note : 'No papers found.')); return; }
        status.appendChild(h('p', plural(refs.length, 'paper') + ', newest first' + (w.note ? ' (' + w.note.replace(/\.$/, '') + ')' : '') + '. Tap one to add it.'));
        refs.forEach(function (r, i) {
          if (i) box.appendChild(h('div.list-divider.flush'));
          box.appendChild(h('button.paper-row', { type: 'button', onclick: ui.guard(function () { ui.chooseOnline(r); }) },
            h('span.paper-row-title', r.title), ui.sourceNode(r, 'span.paper-row-sub', true),
            r._inLibrary !== null && r._inLibrary !== undefined ? h('span.paper-row-have', 'In your library') : null));
        });
      }));
    }
  }

  function memberMenu(p) {
    var items = [];
    if (p.follows_me) items.push({ icon: 'close', label: 'Remove follower', hint: p.name + ' will no longer follow you', action: ui.guard(function () {
      C.removeFollower(p.id, ui.guard(function (err) {
        if (err) { fail(err); return; }
        p.follows_me = false;
        D.toast('Removed');
        var cur = ui.top();
        if (cur && cur.onShow) cur.onShow();
      }));
    }) });
    items.push({ icon: 'close', label: 'Block', hint: 'Neither of you can see, follow or message the other', action: ui.guard(function () {
      D.dialog({ title: 'Block ' + p.name + '?', body: 'Following between you ends, and neither of you can find, follow or message the other. You can unblock them later from Account.',
        confirm: 'Block', danger: true, onConfirm: ui.guard(function () {
          C.block(p.id, ui.guard(function (err) {
            if (err) { fail(err); return; }
            var blocked = S.getMeta('people_blocked', '');
            var list = blocked ? JSON.parse(blocked) : [];
            if (!list.some(function (b) { return b.id === p.id; })) list.push({ id: p.id, name: p.name });
            S.setMeta('people_blocked', JSON.stringify(list));
            while (ui.depth() > 1) ui.pop();
            render();
            D.toast('Blocked ' + p.name);
          }));
        }) });
    }) });
    items.push({ icon: 'help', label: 'Report', hint: 'Tell the moderators about spam or abuse', action: ui.guard(function () { report(p, null); }) });
    D.actionSheet(p.name, items);
  }

  function report(p, message) {
    var reason = h('textarea.input.report-input', { rows: '3', maxlength: '500', placeholder: 'What is wrong? (optional)', 'aria-label': 'Reason' });
    D.dialog({ title: message ? 'Report this message?' : 'Report ' + p.name + '?',
      body: [h('p', message ? 'A copy of the message goes to the moderators with your report.' : 'The moderators will look at this account.'), reason],
      confirm: 'Report', danger: true, onConfirm: ui.guard(function () {
        C.rpc('report', { target: p.id, message_id: message ? message.id : null, reason: reason.value.trim() || null }, ui.guard(function (err) {
          if (err) { fail(err); return; }
          D.toast('Reported. Thank you.');
        }));
      }) });
  }

  // ---------------------------------------------------------------- messages

  function openThread(p) {
    var list = h('div.msgs', { role: 'log', 'aria-live': 'polite' });
    var input = h('textarea.msg-input', { rows: '1', maxlength: String(C.MAX_MESSAGE), placeholder: 'Message', 'aria-label': 'Message to ' + p.name });
    var count = h('span.msg-count', { 'aria-live': 'polite' });
    var send = D.iconButton('send', 'Send', null, 'msg-send');
    var composer = h('div.composer', input, count, send);
    var blocked = !myMessagesOn() ? 'mine' : (p.messages_on === false ? 'theirs' : '');
    var footer = composer;
    if (blocked === 'mine') {
      footer = h('div.composer-off', h('span', 'Your messages are off.'),
        h('button.btn.btn-primary.btn-small', { type: 'button', onclick: ui.guard(function () {
          saveProfile({ messages_on: true }, function () { footer.parentNode.replaceChild(composer, footer); D.toast('Messages are on'); });
        }) }, 'Turn on'));
    } else if (blocked === 'theirs') {
      footer = h('div.composer-off', h('span', p.name + ' does not take messages.'));
    }
    var v = ui.frame(p.name, [D.iconButton('person', 'Profile', ui.guard(function () { openMember(p); })),
      D.iconButton('more', 'More', ui.guard(function () {
        D.actionSheet(p.name, [blocked ? null : { icon: 'envelope', label: 'Send my reading logic', hint: 'Authors, journals, keywords, Concepts', action: ui.guard(function () { openSendReading(p); }) },
          { icon: 'close', label: 'Delete this conversation', hint: 'Only for you: ' + p.name + ' keeps their copy', danger: true, action: ui.guard(function () {
          D.dialog({ title: 'Delete this conversation?', body: 'Its messages leave your phone. ' + p.name + ' still has them. New messages will show again.', confirm: 'Delete', danger: true,
            onConfirm: ui.guard(function () {
              var last = lastMsgs.reduce(function (a, m) { return String(m.at) > a ? String(m.at) : a; }, '');
              clearThread(p.id, last || new Date().toISOString());
              ui.pop();
              D.toast('Conversation deleted');
            }) });
        }) }]);
      }))], list, footer);
    var shown = null, timer = null, sending = false;

    function syncCount() {
      var n = input.value.length;
      count.textContent = n > C.MAX_MESSAGE - 100 ? (C.MAX_MESSAGE - n) + ' left' : '';
      send.disabled = !input.value.trim() || sending;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    }
    var papers = [];
    // follow requests between you two: yours (pending until answered), or theirs, to accept (green tick) or decline (red cross)
    var threadRequests = [];
    function requestBox(q) {
      if (q.mine) return h('div.msg-follow.is-mine', h('span.msg-follow-text', 'You asked to follow ' + p.name + '.'),
        h('span.msg-follow-state', q.answered ? (q.accepted ? 'Accepted' : 'Not accepted') : 'Pending'));
      var box = h('div.msg-follow', h('span.msg-follow-text', p.name + ' asks to follow you.'));
      if (!q.answered) {
        box.appendChild(h('span.msg-follow-buttons',
          h('button.follow-yes', { type: 'button', 'aria-label': 'Accept', onclick: ui.guard(function () { answer(true); }) }, icon('check', 20)),
          h('button.follow-no', { type: 'button', 'aria-label': 'Decline', onclick: ui.guard(function () { answer(false); }) }, icon('close', 20))));
      } else box.appendChild(h('span.msg-follow-state', q.accepted ? 'You accepted' : 'You declined'));
      function answer(yes) {
        C.rpc('answer_follow', { member_id: p.id, accept: yes }, ui.guard(function (err) {
          if (err) { fail(err); return; }
          D.toast(yes ? p.name + ' follows you now' : 'Declined');
          loadRequests();
          refreshRequests();
        }));
      }
      return box;
    }
    // the answer to a request, as its own box: accepted, they follow; and if you followed them already, they followed you back
    function answerBox(q) {
      if (!q.accepted) return h('div.msg-follow.is-answer.is-mine', h('span.msg-follow-text', q.mine ? p.name + ' did not accept your request.' : 'You declined.'));
      var text = q.mine ? (p.follows_me ? p.name + ' accepted. You follow each other now.' : p.name + ' accepted. You follow them now.')
        : (p.i_follow ? p.name + ' followed you back.' : p.name + ' follows you now.');
      return h('div.msg-follow.is-answer' + (q.mine ? '.is-mine' : ''), h('span.msg-follow-text', text));
    }
    function loadRequests() {
      C.rpc('follow_requests', { other: p.id }, ui.guard(function (err, list) {
        if (err || !Array.isArray(list)) return;
        var k = JSON.stringify(list);
        if (k === JSON.stringify(threadRequests)) return;
        threadRequests = list;
        seeAnswers(p.id, list);
        // the person's state from the server, as the requests left it
        var last = list[list.length - 1];
        if (last && last.person) { p.i_follow = last.person.i_follow; p.follows_me = last.person.follows_me; p.follow_pending = last.person.follow_pending; }
        shown = null;
        paint(lastMsgs);
      }));
    }
    // a paper sent either way: the same box as in the Public library, opening to a preview with Add to library
    function paperBubble(x) {
      var box = ui.paperBox({
        ref: shareRef(x), at: x.at,
        share: { id: x.id, note: x.note || '', private: true, by: x.mine ? null : p },
        sources: [{ key: 'm', name: x.mine ? 'You' : p.name, role: 'sent' }]
      }, { scroller: v.body });
      return h('div.msg-card', { 'class': x.mine ? 'is-mine' : '' }, box,
        h('span.msg-time', new Date(x.at).toTimeString().slice(0, 5)));
    }
    var lastMsgs = [];
    function paint(msgs) {
      // messages you deleted, and everything before you deleted the conversation, stay away
      var cut = clearedAt(p.id), gone = hiddenMsgs();
      msgs = msgs.filter(function (m) { return (!cut || String(m.at) > cut) && gone.indexOf(String(m.id)) < 0; });
      lastMsgs = msgs;
      msgs = msgs.concat(papers.map(function (x) { return { paper: x, id: 'p' + x.id, at: x.at, mine: x.mine }; }))
        .sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
      var key = msgs.map(function (m) { return m.id + (m.read ? 'r' : ''); }).join(',');
      if (key === shown) return;
      shown = key;
      var atEnd = v.body.scrollHeight - v.body.scrollTop - v.body.clientHeight < 80;
      D.clear(list);
      if (!msgs.length && !threadRequests.length) list.appendChild(h('p.help-note.note-line.msgs-empty', 'Say hello. Messages are private and up to ' + C.MAX_MESSAGE + ' characters.'));
      var lastDay = '';
      // follow requests between you two, in among the messages by time
      msgs = msgs.concat(threadRequests.map(function (q) { return { at: q.at, request: q }; }),
        threadRequests.filter(function (q) { return q.answered; }).map(function (q) { return { at: q.answered, answer: q }; }))
        .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
      msgs.forEach(function (m, i) {
        var day = new Date(m.at).toDateString();
        if (day !== lastDay) { list.appendChild(h('p.msg-day', when(m.at).indexOf(':') > 0 ? 'Today' : when(m.at))); lastDay = day; }
        var last = i === msgs.length - 1;
        if (m.paper) { list.appendChild(paperBubble(m.paper)); return; }
        if (m.request) { list.appendChild(requestBox(m.request)); return; }
        if (m.answer) { list.appendChild(answerBox(m.answer)); return; }
        if (m.list) {
          list.appendChild(h('div.msg.msg-reading', { 'class': m.mine ? 'is-mine' : '' },
            h('span.msg-reading-head', icon('journal', 20), h('span', m.mine ? 'You sent your reading logic' : p.name + '\u2019s reading logic')),
            logicTree(m.list),
            m.mine ? null : h('button.btn.btn-outline.btn-small', { type: 'button', onclick: ui.guard(function () { importReading(m.list, p); }) }, 'See and import'),
            h('span.msg-time', new Date(m.at).toTimeString().slice(0, 5))));
          return;
        }
        list.appendChild(h('div.msg', { 'class': m.mine ? 'is-mine' : '', onclick: ui.guard(function () { messageMenu(p, m, function () { shown = null; paint(lastMsgs); }); }) },
          h('span.msg-body', m.body),
          h('span.msg-time', when(m.at).indexOf(':') > 0 ? when(m.at) : new Date(m.at).toTimeString().slice(0, 5),
            m.mine && last && m.read ? ' \u2013 read' : '')));
      });
      if (atEnd) v.body.scrollTop = v.body.scrollHeight;
    }
    function load(first) {
      loadRequests();
      C.rpc('thread', { other: p.id }, ui.guard(function (err, msgs) {
        if (err) { if (first) fail(err); return; }
        msgs = msgs || [];
        paint(msgs);
        C.rpc('thread_papers', { other: p.id }, ui.guard(function (e2, list2) {
          if (e2 || !Array.isArray(list2)) return;   // an older server: papers stay in the Public library only
          var k = list2.map(function (x) { return x.id; }).join(',');
          if (k === papers.map(function (x) { return x.id; }).join(',')) return;
          papers = list2;
          shown = null;
          var end = v.body.scrollHeight - v.body.scrollTop - v.body.clientHeight < 80;
          paint(lastMsgs);
          if (first || end) v.body.scrollTop = v.body.scrollHeight;
        }));
        if (msgs.some(function (m) { return !m.mine && !m.read; })) {
          C.rpc('mark_read', { other: p.id }, function () { inbox.unread = 0; ui.syncTabs(); });
        }
        if (first) v.body.scrollTop = v.body.scrollHeight;
      }));
    }
    send.addEventListener('click', ui.guard(function () {
      var text = input.value.trim();
      if (!text || sending) return;
      sending = true;
      syncCount();
      C.rpc('send_message', { recipient: p.id, body: text }, ui.guard(function (err) {
        sending = false;
        if (err) { syncCount(); fail(err); return; }
        input.value = '';
        syncCount();
        load(false);
        v.body.scrollTop = v.body.scrollHeight;
      }));
    }));
    input.addEventListener('input', syncCount);
    v.onShow = function () {
      load(true);
      if (timer) root.clearInterval(timer);
      timer = root.setInterval(ui.guard(function () { if (ui.top() === v && !root.document.hidden) load(false); }), THREAD_POLL_MS);
    };
    v.onClose = function () { if (timer) root.clearInterval(timer); };
    syncCount();
    ui.push(v);
  }

  function messageMenu(p, m, after) {
    D.actionSheet(m.mine ? 'Your message' : 'Message from ' + p.name, [
      { icon: 'copy', label: 'Copy', action: ui.guard(function () { ui.bridge().copyText(m.body); D.toast('Copied'); }) },
      { icon: 'close', label: 'Delete for me', hint: m.mine ? p.name + ' keeps it' : 'Only from your view', danger: true, action: ui.guard(function () {
        hideMsg(m.id);
        if (after) after();
        D.toast('Message deleted');
      }) },
      m.mine ? null : { icon: 'help', label: 'Report message', hint: 'Spam, abuse or anything else', action: ui.guard(function () { report(p, m); }) }
    ]);
  }

  // messages deleted for yourself only: kept on this phone (and in your library's backups), never on the server
  function jsonMeta(k, fallback) { try { var v = JSON.parse(S.getMeta(k, '')); return v && typeof v === 'object' ? v : fallback; } catch (e) { return fallback; } }
  function hiddenMsgs() { var l = jsonMeta('msgs_deleted', []); return Array.isArray(l) ? l : []; }
  function hideMsg(id) { var l = hiddenMsgs(); if (l.indexOf(String(id)) < 0) l.push(String(id)); S.setMeta('msgs_deleted', JSON.stringify(l.slice(-3000))); }
  function clearedAt(other) { var o = jsonMeta('threads_cleared', {}); return o[other] || ''; }
  function clearThread(other, at) { var o = jsonMeta('threads_cleared', {}); o[other] = at; S.setMeta('threads_cleared', JSON.stringify(o)); }

  // ---------------------------------------------------------------- account

  function signOut() {
    // the library saved to this account first: another account signed in here gets its own
    if (ui.keepBeforeSignOut) ui.keepBeforeSignOut(ui.guard(signOutNow)); else signOutNow();
  }
  function signOutNow() {
    C.signOut(ui.guard(function () {
      setMember(null);
      S.setMeta('people_seen', '');
      inbox = { unread: 0, followers: [], now: null };
      ui.syncTabs();
      render();
    }));
  }

  // the open own profile's Account security (set when your profile is drawn)
  var securityOf = null;
  function openSecurityFromMenu() {
    if (!securityOf || !root.document.body.contains(securityOf.head)) openOwnProfile();
    if (securityOf) securityOf.open();
  }
  /** The network's part of the shared menu: your profile, invites and your account (signed in). */
  function menuItems() {
    var st = C.state();
    var m = member();
    var items = [];
    if (st.signedIn && m && isDeveloper(st.email)) items.push({ icon: 'envelope', label: 'Send invites (developer)', hint: 'Any address, as many as you like', action: ui.guard(openDeveloperInvite) });
    if (st.signedIn && m && m.route === 'author') items.push({ icon: 'envelope', label: 'Invite researchers', hint: 'Up to 7 co-authors or colleagues', action: ui.guard(openInvite) });
    // (your profile is the network tab's own Profile subtab, not in the menu)
    // a member: Account security holds the addresses, the password, blocked people, signing out and deleting
    if (st.signedIn && m) items.push({ icon: 'person', label: 'Account', hint: 'Emails, password, blocked, sign out', action: ui.guard(openSecurityFromMenu) });
    else if (st.signedIn) {
      items.push({ icon: 'export', label: 'Sign out', hint: st.email, action: ui.guard(signOut) });
      items.push({ icon: 'trash', label: 'Delete my account', hint: 'Removes your membership, follows and messages', action: ui.guard(deleteAccount) });
    }
    return items;
  }
  function termsItem() { return { icon: 'file', label: 'Terms and privacy', hint: 'Version ' + TERMS_VERSION, action: ui.guard(function () { openUrl(TERMS_URL); }) }; }
  function openAccount() { if (ui.openMenu) ui.openMenu(); }

  // the developers (the server decides; this only shows the way in): as the server's DEVELOPERS setting by default
  var DEVELOPERS = ['sourena.soheili@gmail.com'];
  function isDeveloper(email) { return DEVELOPERS.indexOf(String(email || '').toLowerCase()) >= 0; }

  /** Addresses as typed or pasted: one per line or separated by commas, each "address" or "Name <address>". */
  function parseInvitees(text) {
    var out = [], seen = {};
    String(text || '').split(/[\n,;]+/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(line);
      var email = (m ? m[2] : line.split(/\s+/).filter(function (w) { return w.indexOf('@') > 0; })[0] || line).trim().toLowerCase().replace(/^mailto:/, '');
      var name = m ? m[1].replace(/["']/g, '').trim() : line.replace(email, '').replace(/[<>"']/g, '').trim();
      if (seen[email]) return;
      seen[email] = 1;
      out.push({ email: email, name: name });
    });
    return out;
  }

  /** The developer sends invites with an activation link to any addresses, up to 100 at a time. */
  function openDeveloperInvite() {
    var box = h('textarea.input.dev-invite-box', { rows: '8', autocapitalize: 'none', spellcheck: 'false',
      placeholder: 'one per line:\nana@uni.edu\nBen Lee <ben.lee@gmail.com>', 'aria-label': 'Addresses to invite' });
    var count = h('p.invite-left');
    var results = h('div.dev-invite-results');
    var send = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Send invites');
    function sync() {
      var list = parseInvitees(box.value).filter(function (x) { return C.validEmail(x.email); });
      send.disabled = !list.length;
      send.textContent = list.length ? 'Send ' + (list.length === 1 ? 'an invite' : list.length + ' invites') : 'Send invites';
      count.textContent = list.length > 100 ? 'At most 100 at a time: send the first 100, then the rest.' : '';
    }
    box.addEventListener('input', sync);
    send.addEventListener('click', ui.guard(function () {
      var parsed = parseInvitees(box.value);
      var invalid = parsed.filter(function (x) { return !C.validEmail(x.email); });
      var all = parsed.filter(function (x) { return C.validEmail(x.email); });
      var list = all.slice(0, 100);
      send.disabled = true;
      var b = D.busy('Sending ' + plural(list.length, 'invite') + '\u2026');
      C.fn('developer_invite', { invites: list }, ui.guard(function (err, res) {
        b.close();
        send.disabled = false;
        if (err) { fail(err); return; }
        D.clear(results);
        var bad = res.results.filter(function (x) { return !x.ok; }).concat(invalid.map(function (x) { return { email: x.email, ok: false, reason: 'not an email address' }; }));
        results.appendChild(h('p.join-text', plural(res.sent, 'invite') + ' sent' + (bad.length ? '; ' + bad.length + ' not sent:' : '.')));
        bad.forEach(function (x) { results.appendChild(h('p.person-sub.is-warn', x.email + ': ' + x.reason)); });
        // what was not sent (and any beyond the first 100) stays in the box, to fix or send next
        var left = bad.map(function (x) { return x.email; }).concat(all.slice(100).map(function (x) { return x.name ? x.name + ' <' + x.email + '>' : x.email; }));
        box.value = left.join('\n');
        sync();
        D.toast(plural(res.sent, 'invite') + ' sent');
      }));
    }));
    var v = ui.frame('Send invites', null, [h('div.invite-wrap',
      h('p.join-text.invite-lead', 'Anyone, at any address. Each gets an email with an activation link: it opens Tesseract with their address filled in, they confirm it with a code, and they join already confirmed. Invites work for 30 days; sending again renews one.'),
      h('label.field', h('span.field-label', 'Addresses'), box), count, results)], send);
    ui.push(v);
    root.setTimeout(function () { box.focus(); }, 60);
  }

  function openBlocked() {
    var list = JSON.parse(S.getMeta('people_blocked', '') || '[]');
    D.actionSheet('Blocked people', list.map(function (b) {
      return { icon: 'close', label: 'Unblock ' + b.name, action: ui.guard(function () {
        C.unblock(b.id, ui.guard(function (err) {
          if (err) { fail(err); return; }
          S.setMeta('people_blocked', JSON.stringify(list.filter(function (x) { return x.id !== b.id; })));
          D.toast('Unblocked ' + b.name);
        }));
      }) };
    }));
  }

  function deleteAccount() {
    D.dialog({ title: 'Delete your network account?',
      body: 'Your membership, follows and all your messages are removed from the network for good. Your library on this phone is not touched.',
      confirm: 'Delete account', danger: true, onConfirm: ui.guard(function () {
        var b = D.busy('Deleting your account\u2026');
        C.fn('delete_account', null, ui.guard(function (err) {
          b.close();
          if (err) { fail(err); return; }
          S.setMeta('people_blocked', '');
          signOut();
          D.toast('Your network account was deleted');
        }));
      }) });
  }

  // =====================================================================
  // The top of a published author's page: portrait, Read (private) and Follow (on the network)
  // =====================================================================

  /** Finds the network member behind a published author: same surname, verified by one of these papers. */
  function memberFor(authorName, refs, cb) {
    if (!member() || !C.state().signedIn) { cb(null); return; }
    var pmids = [];
    (refs || []).forEach(function (r) { if (r.pmid && /^\d+$/.test(r.pmid) && pmids.length < 200) pmids.push(Number(r.pmid)); });
    if (!pmids.length) { cb(null); return; }
    var parts = C.fold(authorName).split(' ');
    var surname = parts[parts.length - 1];
    C.rpc('members_for_pmids', { p: pmids }, ui.guard(function (err, list) {
      if (err || !list) { cb(null); return; }
      cb(list.filter(function (p) { return C.fold(p.name).split(' ').indexOf(surname) >= 0; })[0] || null);
    }));
  }

  /** Profile card for an author found online. readBtn: the Read button made by views.js. works(refs) is called with their papers. */
  function authorCard(author, readBtn, about) {
    var faceBox = h('div.author-face', D.avatar(null, 96));
    var followBtn = h('button.btn.btn-primary', { type: 'button', disabled: true }, 'Follow');
    var note = h('p.author-note');
    var st = C.state();
    if (!st.configured) note.textContent = 'Following is for authors on the Tesseract network. Reading is private and works for everyone.';
    else if (!st.signedIn || !member()) note.textContent = 'Join the network on the Authors tab to follow authors. Reading is private and works for everyone.';
    else note.textContent = 'Looking for them on Tesseract\u2026';
    var node = h('div.author-card', faceBox, h('h2.profile-name', author.name), about ? h('p.person.profile-sub', about) : null,
      h('div.profile-actions.author-actions', readBtn, followBtn), note);
    function show(p) {
      D.clear(faceBox);
      faceBox.appendChild(face(p, 96));
      followBtn.disabled = false;
      followBtn.textContent = followLabel(p);
      followBtn.className = 'btn ' + (p.i_follow ? 'btn-outline is-on' : 'btn-primary');
      followBtn.onclick = ui.guard(function () { if (p.i_follow) unfollow(p, function () { show(p); }); else follow(p, function () { show(p); }); });
      D.clear(note);
      note.appendChild(h('span', 'On Tesseract. '));
      note.appendChild(h('button.inline-link', { type: 'button', onclick: ui.guard(function () { openMember(p); }) }, 'Open their profile'));
    }
    return {
      node: node,
      works: function (refs) {
        if (!member() || !C.state().signedIn) return;
        memberFor(author.name, refs, function (p) {
          if (p) show(p);
          else note.textContent = 'Not on Tesseract yet, so they cannot be followed. Reading works for everyone.';
        });
      }
    };
  }

  /** Kept for callers that only want a link to the member (older pages). */
  function annotateAuthor(host, authorName, refs) {
    memberFor(authorName, refs, function (p) {
      if (!p || !host) return;
      host.appendChild(h('button.on-network', { type: 'button', onclick: ui.guard(function () { openMember(p); }) },
        icon('person', 18), h('span', 'On Tesseract: ', h('b', p.name)), h('span.on-network-go', relation(p) || 'View')));
    });
  }

  /** The names of the people you follow on the network. */
  function followingNames(cb) {
    C.rpc('my_network', {}, ui.guard(function (err, res) { cb(!err && res && Array.isArray(res.following) ? res.following.map(function (p) { return p.name; }) : []); }));
  }

  TESS.people = { menuItems: menuItems, termsItem: termsItem, build: build, sendReading: function (to) { openSendReading(to); }, findOnline: findOnline, syncFound: syncFound, readingPane: readingPane, openThread: function (p) { openThread(p); }, followingNames: followingNames, setSearch: setSearch, searchText: function () { return finder.input ? finder.input.value : ''; }, readingCount: function () { return S.follows().filter(function (f) { return f.kind === 'author'; }).length; }, badge: badge, render: function () { if (view) render(); }, annotateAuthor: annotateAuthor, poll: poll, onPhoto: onPhoto,
    myName: function () { var m = member(); return (m && m.name) || ''; },
    // your Personal library shared: 'off' (the start), 'followers' or 'everyone'; set(value, done)
    libraryShare: function () { var m = member(); return (m && m.library_share) || 'off'; },
    networkOn: function () { var m = member(); return !!m && !m.network_off; },
    setLibraryShare: function (value, done) { saveProfile({ library_share: value }, function () { if (done) done(); }); },
    // the people you follow whose Personal library is open to you: cb(err, [{ id, name }]) (none when not a member)
    openLibraries: function (cb) {
      if (!canShare()) { cb(null, []); return; }
      C.rpc('my_network', {}, ui.guard(function (err, res) {
        if (err) { cb(err, []); return; }
        cb(null, (res && res.following || []).filter(function (p) { return p.library_open; }).map(function (p) { return { id: p.id, name: p.name }; }));
      }));
    },
    logicTree: function (l) { return logicTree(l); }, openMember: openMember, canShare: canShare, sharePaper: sharePaper, askShare: askShare, askSend: askSend, dropReceived: function (id, cb) { C.rpc('drop_received', { send_id: id }, ui.guard(function (err) { cb(err); })); }, timeline: timeline, shareRef: shareRef, authorCard: authorCard, sharedSection: sharedSection, sharedUnseen: function () { return member() ? sharedUnseen : 0; } };
})(window);

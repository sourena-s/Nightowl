/*
 * Nightowl - People: joining the members' network, finding and following members, and short private messages.
 * No posting: members follow each other, get told when someone follows them (or follows back), and message people
 * who follow them back. Membership is verified on the server (see supabase/functions).
 */
(function (root) {
  'use strict';
  var OWL = root.OWL;
  var C = OWL.cloud, D = OWL.dom, S = OWL.store, L = OWL.lookup;
  var h = D.h, icon = D.icon;
  var ui = null;            // navigation helpers from views.js
  var view = null;          // the People tab
  var inbox = { unread: 0, followers: [], now: null };
  var shownFollowers = [];  // new followers listed during this visit to the tab
  var join = { email: '', sent: false };
  var pollTimer = null;
  var POLL_MS = 60000, THREAD_POLL_MS = 10000;

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  function member() {
    var raw = S.getMeta('people_member', '');
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function setMember(m) { S.setMeta('people_member', m ? JSON.stringify(m) : ''); }

  function isRoot() { return ui.rootName() === 'people' && ui.depth() === 1; }

  function badge() {
    if (!member()) return 0;
    return (inbox.unread || 0) + (inbox.followers ? inbox.followers.length : 0);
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

  function verifiedLine(p) {
    if (p.route === 'endorsed') return 'Coauthor, endorsed by ' + (p.endorsed_by || 'their corresponding author');
    var n = (p.pmids || []).length;
    return 'Corresponding author on ' + plural(n, 'PubMed paper');
  }

  function relation(p) {
    if (p.i_follow && p.follows_me) return 'You read each other';
    if (p.follows_me) return 'Reads you';
    if (p.i_follow) return 'Reading';
    return '';
  }

  function personRow(p, extra) {
    var rel = extra ? '' : relation(p);
    return h('button.person-row', { type: 'button', role: 'listitem', onclick: ui.guard(function () { openMember(p); }) },
      h('span.person-name', p.name),
      p.affiliation ? h('span.person-sub', p.affiliation) : null,
      rel ? h('span.person-rel', rel) : null,
      extra || null);
  }

  // =====================================================================
  // The People tab
  // =====================================================================

  function build(api) {
    ui = api;
    var body = h('div.view-body');
    var el = h('section.view.view-people',
      h('header.bar.root-bar', h('h1.bar-title.root-title', 'Authors'), D.iconButton('more', 'Account', ui.guard(openAccount))),
      body);
    view = { el: el, body: body, onShow: function () { render(); }, onReselect: function () { render(); }, onHide: function () { shownFollowers = []; } };
    if (C.state().signedIn && member()) C.schedule(true);
    pollTimer = root.setInterval(ui.guard(poll), POLL_MS);
    root.setTimeout(ui.guard(poll), 2500);
    return view;
  }

  function render() {
    if (!view) return;
    var st = C.state();
    D.clear(view.body);
    if (!st.configured) {
      view.body.appendChild(h('div.empty', D.owlEyes(56), h('h2.empty-title', 'The network is not set up'),
        h('p.empty-text', 'This version of Nightowl is not connected to the authors\u2019 network yet. Your library works as before.'),
        h('button.btn.btn-outline', { type: 'button', onclick: ui.guard(startDemo) }, 'Explore with sample data')));
      return;
    }
    if (!st.signedIn) { if (member()) setMember(null); renderJoin(); return; }
    if (member()) renderMember();
    else renderVerify(st);
  }

  // ---------------------------------------------------------------- sample data

  function startDemo() {
    OWL.demo.start();
    inbox = { unread: 0, followers: [], now: null };
    poll();
    render();
    D.toast('Sample data: everyone here is made up');
  }

  function stopDemo() {
    C.signOut(ui.guard(function () {
      inbox = { unread: 0, followers: [], now: null };
      shownFollowers = [];
      ui.syncTabs();
      render();
    }));
  }

  // ---------------------------------------------------------------- joining

  function renderJoin() {
    var body = view.body;
    var email = h('input.input', { type: 'email', inputmode: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false',
      placeholder: 'you@university.edu', 'aria-label': 'Email address' });
    email.value = join.email;
    var send = h('button.btn.btn-primary.btn-block', { type: 'button' }, join.sent ? 'Send a new code' : 'Email me a code');
    var code = h('input.input.code-input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '10',
      placeholder: 'Code from the email', 'aria-label': 'Code from the email' });
    var go = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Sign in');
    var codeBox = h('div.join-code', { hidden: !join.sent },
      h('p.join-note', 'We emailed a code to ', h('b', join.email), '. It can take a minute; check the spam folder too.'),
      h('label.field', code), go);

    send.addEventListener('click', ui.guard(function () {
      var addr = email.value.trim().toLowerCase();
      if (!C.validEmail(addr)) { D.toast('Enter your email address'); email.focus(); return; }
      send.disabled = true;
      C.sendCode(addr, ui.guard(function (err) {
        send.disabled = false;
        if (err) { D.toast(err.message); return; }
        join.email = addr;
        join.sent = true;
        render();
        var c = view.body.querySelector('.code-input');
        if (c) c.focus();
      }));
    }));
    go.addEventListener('click', ui.guard(function () {
      var c = code.value.replace(/\s+/g, '');
      if (!/^\d{6,10}$/.test(c)) { D.toast('Enter the code from the email'); code.focus(); return; }
      go.disabled = true;
      C.verify(join.email, c, ui.guard(function (err) {
        go.disabled = false;
        if (err) { D.toast(err.kind === 'signin' || err.kind === 'server' ? 'That code is not right or has expired.' : err.message); return; }
        join.sent = false;
        setMember(null);   // whoever was cached before (say, from a restored backup) is checked afresh
        S.setMeta('people_seen', '');
        render();
      }));
    }));

    body.appendChild(h('div.join',
      h('h2.join-title', 'Join the Nightowl network'),
      h('p.join-text', 'Read other researchers and send them short private messages. There is no posting: you choose whom to read, and they see who reads them.'),
      h('p.join-text', 'Authors are verified. Sign in with the email address you gave as corresponding author on a PubMed journal paper. ' +
        'Coauthors can sign in with their institutional address and ask their corresponding author to confirm them.'),
      h('label.field', h('span.field-label', 'Email address'), email),
      send,
      codeBox,
      h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(startDemo) }, 'Explore with sample data first')));
  }

  // ---------------------------------------------------------------- verification

  function waiting(text) {
    D.clear(view.body);
    view.body.appendChild(h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', text)));
  }

  function welcome(m) {
    setMember(m);
    C.schedule(true);
    S.setMeta('people_seen', '');
    poll();   // sets the starting point for "new" followers and messages
    render();
    D.dialog({ title: 'Welcome, ' + m.name, cancel: 'Start',
      body: 'You are verified as ' + (m.route === 'endorsed' ? 'a coauthor.' : 'a corresponding author.') +
        ' Find colleagues by name, read them, and message anyone who reads you back.' });
  }

  function renderVerify(st) {
    waiting('Checking your membership\u2026');
    C.fn('status', null, ui.guard(function (err, s) {
      if (!isRoot()) return;
      if (err) { if (!signedOutBy(err)) problem(err.message); return; }
      if (s.member) { welcome(s.member); return; }
      if (s.endorsement && s.endorsement.status === 'pending') { renderPending(s); return; }
      waiting('Looking for ' + s.email + ' on PubMed\u2026');
      C.fn('check_author', null, ui.guard(function (err2, r) {
        if (!isRoot()) return;
        if (err2) { if (!signedOutBy(err2)) problem(err2.message); return; }
        if (r.found) welcome(r.member);
        else renderNotFound(s);
      }));
    }));
  }

  function problem(text) {
    D.clear(view.body);
    view.body.appendChild(h('div.empty', h('h2.empty-title', 'Could not check your membership'), h('p.empty-text', text),
      h('button.btn.btn-outline', { type: 'button', onclick: ui.guard(render) }, 'Try again')));
  }

  function renderNotFound(s) {
    var body = view.body;
    D.clear(body);
    var e = s.endorsement;
    var box = h('div.join',
      h('h2.join-title', 'Not found as a corresponding author'),
      h('p.join-text', h('b', s.email), ' is not the contact address on any PubMed journal paper (preprints do not count).'),
      e && e.status === 'declined' ? h('p.join-note', e.endorser + ' declined your last request.') : null,
      e && e.status === 'expired' ? h('p.join-note', 'Your last request to ' + e.endorser + ' expired.') : null);
    if (s.free_mail) {
      box.appendChild(h('p.join-text', 'To join as a coauthor, sign in with your institutional email address. Your corresponding author can then confirm you.'));
      box.appendChild(h('button.btn.btn-outline.btn-block', { type: 'button', onclick: ui.guard(function () { signOut(); }) }, 'Use another email address'));
    } else {
      box.appendChild(coauthorForm(s));
    }
    box.appendChild(h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(render) }, 'Check PubMed again'));
    body.appendChild(box);
  }

  function coauthorForm(s) {
    var ref = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'PMID or DOI', 'aria-label': 'PMID or DOI' });
    var find = h('button.btn.btn-primary.btn-block', { type: 'button' }, 'Find the paper');
    find.addEventListener('click', ui.guard(function () {
      var v = ref.value.trim();
      if (!v) { ref.focus(); return; }
      find.disabled = true;
      C.fn('paper', { ref: v }, ui.guard(function (err, r) {
        find.disabled = false;
        if (err) { fail(err); return; }
        openPaperChoice(s, r);
      }));
    }));
    return h('div.join-form',
      h('h3.join-sub', 'Joining as a coauthor'),
      h('p.join-text', 'Give a paper you coauthored whose corresponding author has an address at ' + s.domain + '. We email them a link to confirm you.'),
      h('label.field', h('span.field-label', 'Paper'), ref), find);
  }

  function choiceList(items, label, onPick) {
    var list = h('div.choices', { role: 'radiogroup', 'aria-label': label });
    var picked = null;
    items.forEach(function (it) {
      var node = h('button.choice', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: ui.guard(function () {
        var all = list.querySelectorAll('.choice');
        for (var i = 0; i < all.length; i++) { all[i].classList.remove('is-on'); all[i].setAttribute('aria-checked', 'false'); }
        node.classList.add('is-on');
        node.setAttribute('aria-checked', 'true');
        picked = it;
        onPick(it);
      }) }, h('span.choice-dot'), h('span.choice-main', h('span.choice-title', it.name), it.sub ? h('span.choice-sub', it.sub) : null));
      list.appendChild(node);
    });
    return list;
  }

  function openPaperChoice(s, r) {
    var me = null, contact = null;
    var send = h('button.btn.btn-primary.btn-block', { type: 'button', disabled: true }, 'Ask for confirmation');
    function sync() {
      send.disabled = !(me && contact && me.index !== contact.index);
      send.textContent = contact ? 'Ask ' + contact.name + ' to confirm' : 'Ask for confirmation';
    }
    var authors = r.authors.filter(function (a) { return !a.collective; });
    var contacts = r.contacts.map(function (c) { return { index: c.index, name: c.name, sub: c.email }; });
    var body = [
      h('p.paper-pick', h('span.paper-pick-title', r.paper.title), h('span.paper-pick-sub', [r.paper.journal, r.paper.year, 'PMID ' + r.paper.pmid].filter(function (x) { return x; }).join(' \u2013 '))),
      h('h3.section-title', 'Which author are you?'),
      choiceList(authors, 'Which author are you?', function (a) { me = a; sync(); }),
      h('h3.section-title', 'Who should confirm you?')
    ];
    if (contacts.length) {
      body.push(choiceList(contacts, 'Who should confirm you?', function (c) { contact = c; sync(); }));
      body.push(h('p.note-line', 'They get an email naming you, your address and this paper, with a link to approve or decline.'));
    } else {
      body.push(h('p.note-line', 'No author of this paper has an email address at ' + s.domain + ' in PubMed. Try another paper.'));
    }
    var v = ui.frame('Confirm a coauthor', null, body, contacts.length ? send : null);
    send.addEventListener('click', ui.guard(function () {
      send.disabled = true;
      C.fn('request_endorsement', { pmid: r.paper.pmid, me: me.index, contact: contact.index }, ui.guard(function (err, res) {
        if (err) { send.disabled = false; fail(err); return; }
        ui.pop();
        D.toast('Request sent to ' + res.endorser);
        render();
      }));
    }));
    ui.push(v);
  }

  function renderPending(s) {
    var e = s.endorsement;
    D.clear(view.body);
    view.body.appendChild(h('div.join',
      h('h2.join-title', 'Waiting for ' + e.endorser),
      h('p.join-text', 'We emailed ' + e.endorser_email + ' asking them to confirm that you coauthored \u201c' + e.title + '\u201d (PMID ' + e.pmid + '). ' +
        'The link works for 14 days. You can use the network as soon as they approve.'),
      h('button.btn.btn-outline.btn-block', { type: 'button', onclick: ui.guard(render) }, 'Check again'),
      h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: ui.guard(function () {
        s.endorsement = null;
        D.clear(view.body);
        view.body.appendChild(h('div.join', coauthorForm(s)));
      }) }, 'Ask someone else')));
  }

  // ---------------------------------------------------------------- members' home

  function renderMember() {
    var body = view.body;
    var q = h('input.search-input', { type: 'search', placeholder: 'Find authors by name', 'aria-label': 'Find authors by name', autocomplete: 'off', spellcheck: 'false' });
    var results = h('div.people-results', { role: 'list' });
    var home = h('div.people-home');
    var timer = null;
    if (C.demo()) {
      body.appendChild(h('div.demo-banner', h('span', 'Sample data. Everyone here is made up and nothing leaves this phone.'),
        h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: ui.guard(stopDemo) }, 'Leave')));
    }
    q.addEventListener('input', function () {
      if (timer) root.clearTimeout(timer);
      timer = root.setTimeout(ui.guard(function () { search(q.value, results, home); }), 350);
    });
    body.appendChild(h('div.search.people-search', icon('search', 20), q));
    body.appendChild(results);
    body.appendChild(home);
    renderHome(home);
  }

  function search(text, results, home) {
    var words = C.fold(text);
    D.clear(results);
    home.hidden = !!words;
    if (!words) return;
    if (words.replace(/\s/g, '').length < 2) return;
    results.appendChild(h('div.online-status', h('div.spinner', { 'aria-hidden': 'true' }), h('span', 'Searching\u2026')));
    C.rpc('search_members', { q: words }, ui.guard(function (err, list) {
      D.clear(results);
      if (err) { fail(err); return; }
      if (!list || !list.length) { results.appendChild(h('p.note-line', 'No author is called \u201c' + text.trim() + '\u201d.')); return; }
      list.forEach(function (p) { results.appendChild(personRow(p)); });
    }));
  }

  function renderHome(home) {
    D.clear(home);
    var fresh = shownFollowers.concat((inbox.followers || []).filter(function (f) {
      return !shownFollowers.some(function (x) { return x.id === f.id; });
    }));
    shownFollowers = fresh;
    if (fresh.length) {
      home.appendChild(h('h2.section-title', fresh.length === 1 ? 'New reader' : 'New readers'));
      fresh.slice().reverse().forEach(function (p) {
        var back = p.i_follow ? null : h('button.btn.btn-outline.btn-small', { type: 'button', onclick: ui.guard(function (ev) {
          ev.stopPropagation();
          followToggle(p, function () { renderHome(home); });
        }) }, 'Read back');
        home.appendChild(h('div.new-follower', personRow(p, h('span.person-sub', p.i_follow ? 'Reads you back' : 'Started reading you')), back));
      });
      if (inbox.now) { S.setMeta('people_seen', inbox.now); C.seen(inbox.now); }
      inbox.followers = [];
      ui.syncTabs();
    }
    var convHost = h('div', { role: 'list' });
    var netLine = h('div');
    home.appendChild(h('h2.section-title', 'Messages'));
    home.appendChild(convHost);
    home.appendChild(netLine);
    convHost.appendChild(h('p.note-line', 'Loading\u2026'));
    C.rpc('conversations', {}, ui.guard(function (err, list) {
      D.clear(convHost);
      if (err) { if (!signedOutBy(err)) convHost.appendChild(h('p.note-line', err.message)); return; }
      if (!list || !list.length) {
        convHost.appendChild(h('p.note-line', 'No messages yet. You can message authors who read you back.'));
        return;
      }
      list.forEach(function (c) {
        convHost.appendChild(h('button.conv-row', { type: 'button', role: 'listitem', 'class': c.unread ? 'is-unread' : '', onclick: ui.guard(function () { openThread(c); }) },
          h('span.conv-top', h('span.conv-name', c.name), h('span.conv-time', when(c.last_at))),
          h('span.conv-last', (c.last_mine ? 'You: ' : '') + c.last),
          c.unread ? h('span.conv-unread', { 'aria-label': plural(c.unread, 'unread message') }, String(c.unread)) : null));
      });
    }));
    C.rpc('my_network', {}, ui.guard(function (err, net) {
      if (err || !net) return;
      D.clear(netLine);
      netLine.appendChild(h('div.net-line',
        h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () { openList('Reading', net.following); }) }, 'Reading ' + net.following.length),
        h('button.btn.btn-quiet', { type: 'button', onclick: ui.guard(function () { openList('Readers', net.followers); }) }, plural(net.followers.length, 'reader'))));
      if (!net.following.length && !net.followers.length && !fresh.length) {
        netLine.appendChild(h('p.note-line', 'Find colleagues by name above, or open an author\u2019s page in your library: those on the network appear there as \u201cOn Nightowl\u201d.'));
      }
    }));
  }

  function openList(title, people) {
    var list = h('div', { role: 'list' });
    if (!people.length) list.appendChild(h('p.note-line', 'Nobody yet.'));
    people.forEach(function (p) { list.appendChild(personRow(p)); });
    ui.push(ui.frame(title, null, list));
  }

  /** Background check while the app is open: updates the badge. */
  function poll() {
    if (!view || !C.state().signedIn || !member()) return;
    var since = S.getMeta('people_seen', '');
    C.rpc('inbox', { since: since || null }, ui.guard(function (err, res) {
      if (err) { signedOutBy(err); return; }
      if (!res) return;
      if (!since && res.now) { S.setMeta('people_seen', res.now); C.seen(res.now); res.followers = []; }
      inbox = { unread: res.unread || 0, followers: res.followers || [], now: res.now };
      ui.syncTabs();
      if (isRoot() && (inbox.followers.length)) render();
    }));
  }

  // ---------------------------------------------------------------- a member's page

  function followToggle(p, after) {
    if (p.i_follow) {
      C.unfollow(p.id, ui.guard(function (err) {
        if (err) { fail(err); return; }
        p.i_follow = false;
        after();
      }));
    } else {
      C.follow(p.id, ui.guard(function (err) {
        if (err) { fail(err); return; }
        p.i_follow = true;
        D.toast(p.follows_me ? 'You read each other now' : 'Reading ' + p.name);
        after();
      }));
    }
  }

  function openMember(p) {
    var self = member();
    var mine = self && C.state().user === p.id;
    var head = h('div.profile');
    var v = ui.frame(p.name, mine ? null : D.iconButton('more', 'More', ui.guard(function () { memberMenu(p); })), head);
    v.onShow = function () {
      if (mine) return;
      C.rpc('member', { who: p.id }, ui.guard(function (err, fresh) {
        if (err || !fresh) return;
        for (var k in fresh) if (Object.prototype.hasOwnProperty.call(fresh, k)) p[k] = fresh[k];
        paint();
      }));
    };
    function paint() {
      D.clear(head);
      head.appendChild(h('h2.profile-name', p.name));
      if (p.affiliation) head.appendChild(h('p.profile-sub', p.affiliation));
      head.appendChild(h('p.profile-sub', verifiedLine(p)));
      if (!mine) {
        var rel = relation(p);
        if (rel) head.appendChild(h('p.profile-rel', rel));
        var followBtn = h('button.btn', { type: 'button', 'class': p.i_follow ? 'btn-outline' : 'btn-primary', onclick: ui.guard(function () { followToggle(p, paint); }) },
          p.i_follow ? 'Stop reading' : (p.follows_me ? 'Read back' : 'Read'));
        var mutual = p.i_follow && p.follows_me;
        var msgBtn = h('button.btn.btn-outline', { type: 'button', disabled: !mutual, onclick: ui.guard(function () { openThread(p); }) }, 'Message');
        head.appendChild(h('div.profile-actions', followBtn, msgBtn));
        if (!mutual) head.appendChild(h('p.note-line.flush', 'You can send messages once you read each other.'));
      }
      if ((p.pmids || []).length) {
        head.appendChild(h('button.btn.btn-quiet.profile-papers', { type: 'button', onclick: ui.guard(function () { openPapers(p); }) },
          (p.route === 'endorsed' ? 'The paper that verified them' : 'Papers that verified them (' + p.pmids.length + ')')));
      }
    }
    paint();
    ui.push(v);
  }

  function memberMenu(p) {
    var items = [];
    if (p.follows_me) items.push({ icon: 'close', label: 'Remove reader', hint: p.name + ' will no longer read you', action: ui.guard(function () {
      C.removeFollower(p.id, ui.guard(function (err) {
        if (err) { fail(err); return; }
        p.follows_me = false;
        D.toast('Removed');
        var cur = ui.top();
        if (cur && cur.onShow) cur.onShow();
      }));
    }) });
    items.push({ icon: 'close', label: 'Block', hint: 'Neither of you can see, read or message the other', action: ui.guard(function () {
      D.dialog({ title: 'Block ' + p.name + '?', body: 'Reading between you ends, and neither of you can find, read or message the other. You can unblock them later from Account.',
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

  function openPapers(p) {
    if (C.demo()) { D.toast('Sample authors have no real papers'); return; }
    var pmids = (p.pmids || []).slice(0, 25);
    ui.openPickList(p.name, null, 'Finding ' + plural(pmids.length, 'paper') + '\u2026', function (cb) {
      var refs = [], i = 0;
      (function next() {
        if (i >= pmids.length) {
          var dups = S.checkDuplicates(refs);
          refs.forEach(function (r, j) { r._inLibrary = dups[j]; });
          cb({ results: refs, failed: refs.length ? 0 : 3 });
          return;
        }
        L.lookupPmid(String(pmids[i++]), function (err, ref) { if (!err && ref) refs.push(ref); next(); });
      })();
    }, function (res) {
      return plural(res.results.length, 'paper') + ' from PubMed. Tick the ones to add to your library.';
    });
  }

  // ---------------------------------------------------------------- messages

  function openThread(p) {
    var list = h('div.msgs', { role: 'log', 'aria-live': 'polite' });
    var input = h('textarea.msg-input', { rows: '1', maxlength: String(C.MAX_MESSAGE), placeholder: 'Message', 'aria-label': 'Message to ' + p.name });
    var count = h('span.msg-count', { 'aria-live': 'polite' });
    var send = D.iconButton('send', 'Send', null, 'msg-send');
    var v = ui.frame(p.name, D.iconButton('person', 'Profile', ui.guard(function () { openMember(p); })), list,
      h('div.composer', input, count, send));
    var shown = null, timer = null, sending = false;

    function syncCount() {
      var n = input.value.length;
      count.textContent = n > C.MAX_MESSAGE - 100 ? (C.MAX_MESSAGE - n) + ' left' : '';
      send.disabled = !input.value.trim() || sending;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    }
    function paint(msgs) {
      var key = msgs.map(function (m) { return m.id + (m.read ? 'r' : ''); }).join(',');
      if (key === shown) return;
      shown = key;
      var atEnd = v.body.scrollHeight - v.body.scrollTop - v.body.clientHeight < 80;
      D.clear(list);
      if (!msgs.length) list.appendChild(h('p.note-line.msgs-empty', 'Say hello. Messages are private and up to ' + C.MAX_MESSAGE + ' characters.'));
      var lastDay = '';
      msgs.forEach(function (m, i) {
        var day = new Date(m.at).toDateString();
        if (day !== lastDay) { list.appendChild(h('p.msg-day', when(m.at).indexOf(':') > 0 ? 'Today' : when(m.at))); lastDay = day; }
        var last = i === msgs.length - 1;
        list.appendChild(h('div.msg', { 'class': m.mine ? 'is-mine' : '', onclick: m.mine ? null : ui.guard(function () { messageMenu(p, m); }) },
          h('span.msg-body', m.body),
          h('span.msg-time', when(m.at).indexOf(':') > 0 ? when(m.at) : new Date(m.at).toTimeString().slice(0, 5),
            m.mine && last && m.read ? ' \u2013 read' : '')));
      });
      if (atEnd) v.body.scrollTop = v.body.scrollHeight;
    }
    function load(first) {
      C.rpc('thread', { other: p.id }, ui.guard(function (err, msgs) {
        if (err) { if (first) fail(err); return; }
        msgs = msgs || [];
        paint(msgs);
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

  function messageMenu(p, m) {
    D.actionSheet('Message from ' + p.name, [
      { icon: 'copy', label: 'Copy', action: ui.guard(function () { ui.bridge().copyText(m.body); D.toast('Copied'); }) },
      { icon: 'help', label: 'Report message', hint: 'Spam, abuse or anything else', action: ui.guard(function () { report(p, m); }) }
    ]);
  }

  // ---------------------------------------------------------------- account

  function signOut() {
    C.signOut(ui.guard(function () {
      setMember(null);
      S.setMeta('people_seen', '');
      inbox = { unread: 0, followers: [], now: null };
      ui.syncTabs();
      render();
    }));
  }

  function openAccount() {
    var st = C.state();
    var m = member();
    var items = [];
    if (C.demo()) {
      D.actionSheet('Sample data', [
        { icon: 'person', label: 'Your profile', hint: m ? m.name : '', action: ui.guard(function () { if (m) openMember(m); }) },
        { icon: 'close', label: 'Leave the sample data', hint: 'Back to the sign-in screen', action: ui.guard(stopDemo) }
      ]);
      return;
    }
    if (st.signedIn && m) items.push({ icon: 'person', label: 'Your profile', hint: m.name, action: ui.guard(function () { openMember(m.id ? m : { id: st.user, name: m.name, affiliation: m.affiliation, route: m.route, pmids: m.pmids }); }) });
    var blocked = S.getMeta('people_blocked', '');
    if (st.signedIn && blocked && JSON.parse(blocked).length) items.push({ icon: 'close', label: 'Blocked people', action: ui.guard(openBlocked) });
    if (st.signedIn) {
      items.push({ icon: 'export', label: 'Sign out', hint: st.email, action: ui.guard(signOut) });
      items.push({ icon: 'trash', label: 'Delete my account', hint: 'Removes your membership, reading lists and messages', action: ui.guard(deleteAccount) });
    }
    items.push({ icon: 'link', label: 'Network server', hint: 'For testing your own setup', action: ui.guard(openServer) });
    D.actionSheet(st.signedIn ? 'Account' : 'Network', items);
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
      body: 'Your membership, reading lists and all your messages are removed from the network for good. Your library on this phone is not touched.',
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

  function openServer() {
    var url = h('input.input', { type: 'url', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'https://xxxx.supabase.co', 'aria-label': 'Project URL' });
    var key = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Publishable (anon) key', 'aria-label': 'Publishable key' });
    D.dialog({ title: 'Network server',
      body: [h('p', 'Leave empty to use the network built into this version. Changing it signs you out.'),
        h('label.field', h('span.field-label', 'Project URL'), url), h('label.field', h('span.field-label', 'Publishable key'), key)],
      confirm: 'Save', onConfirm: ui.guard(function () {
        C.configure(url.value.trim(), key.value.trim());
        setMember(null);
        S.setMeta('people_seen', '');
        render();
      }) });
  }

  // =====================================================================
  // "On Nightowl" beside an author found online
  // =====================================================================

  /** Adds a link to the member whose verified papers include these and whose surname matches the author's. */
  function annotateAuthor(host, authorName, refs) {
    if (!member() || !C.state().signedIn || !host) return;
    var pmids = [];
    (refs || []).forEach(function (r) { if (r.pmid && /^\d+$/.test(r.pmid) && pmids.length < 200) pmids.push(Number(r.pmid)); });
    if (!pmids.length) return;
    var parts = C.fold(authorName).split(' ');
    var surname = parts[parts.length - 1];
    C.rpc('members_for_pmids', { p: pmids }, ui.guard(function (err, list) {
      if (err || !list) return;
      list.filter(function (p) { return C.fold(p.name).split(' ').indexOf(surname) >= 0; }).forEach(function (p) {
        host.appendChild(h('button.on-network', { type: 'button', onclick: ui.guard(function () { openMember(p); }) },
          icon('person', 18), h('span', 'On Nightowl: ', h('b', p.name)), h('span.on-network-go', relation(p) || 'View')));
      });
    }));
  }

  OWL.people = { build: build, badge: badge, render: function () { if (view) render(); }, annotateAuthor: annotateAuthor, poll: poll };
})(window);

/*
 * Nightowl - sample data for the Authors tab: a made-up network that lives only on this phone, so the screens can be
 * tried without a server. Everyone in it is fictional. Turned on from the Authors tab, off from its Account menu.
 * Answers the same calls as the real network (see cloud.js), following the same rules as supabase/migrations.
 */
(function (root) {
  'use strict';
  var OWL = root.OWL;
  var S = OWL.store;
  var net = null, msgSeq = 1000;
  var ME = 'u-me';

  function on() { return S.getMeta('people_demo', '') === '1'; }

  function ago(minutes) { return new Date(Date.now() - minutes * 60000).toISOString(); }

  function build() {
    var A = function (name, affiliation, route, domain, messages, links, endorsedBy) {
      return { name: name, affiliation: affiliation, route: route, pmids: [], endorsed_by: endorsedBy || null, domain: domain,
        messages_on: messages, orcid: links && links.orcid || null, scholar: links && links.scholar || null, photo: null };
    };
    net = {
      members: {
        // messages start switched off for you, as for anyone who joins
        'u-me': A('You (sample)', 'Your institute', 'author', 'example.org', false),
        'u-ada': A('Ada Whitlock', 'Department of Neuroscience, Northfield University', 'author', 'northfield.example', true, { orcid: '0000-0000-0000-0001', scholar: 'SampleAda01' }),
        'u-tomas': A('Tomas Brenner', 'Institute of Cell Biology, Lindenberg', 'author', 'lindenberg.example', true, { orcid: '0000-0000-0000-0002' }),
        'u-mira': A('Mira Okafor', 'Centre for Genomics, Eastport', 'endorsed', 'eastport.example', true, { scholar: 'SampleMira2' }, 'Ada Whitlock'),
        'u-lena': A('Lena Varga', 'Brain Imaging Lab, Lakeside Medical Centre', 'author', 'lakeside.example', false, { orcid: '0000-0000-0000-0004' }),
        'u-jonas': A('Jonas Elm', 'Department of Pathology, Westbridge', 'author', 'westbridge.example', true),
        'u-priya': A('Priya Natarajan', 'Single-Cell Unit, Harbour Institute', 'author', 'harbour.example', true, { orcid: '0000-0000-0000-0006', scholar: 'SamplePriya' }),
        'u-hugo': A('Hugo Marchetti', 'Neurogenetics Group, Valmont University', 'author', 'valmont.example', true),
        'u-sofia': A('Sofia Lindqvist', 'Glia Lab, Northfield University', 'endorsed', 'northfield.example', true, null, 'Ada Whitlock'),
        'u-kenji': A('Kenji Arai', 'Computational Biology, Eastport', 'author', 'eastport.example', true, { scholar: 'SampleKenji' }),
        'u-rosa': A('Rosa Delgado', 'Molecular Psychiatry, Southgate', 'author', 'southgate.example', true)
      },
      // [reader, read, since, wants their shares]
      follows: [
        [ME, 'u-ada', ago(60 * 24 * 40)], ['u-ada', ME, ago(60 * 24 * 39)],
        [ME, 'u-tomas', ago(60 * 24 * 20)], ['u-tomas', ME, ago(60 * 24 * 19)],
        ['u-mira', ME, ago(60 * 24 * 12)], [ME, 'u-mira', ago(60 * 24 * 11)],
        [ME, 'u-hugo', ago(60 * 24 * 8)], ['u-hugo', ME, ago(60 * 24 * 7)],
        [ME, 'u-lena', ago(60 * 24 * 5), false],
        ['u-jonas', ME, ago(60 * 24 * 3)],
        ['u-priya', ME, ago(6)]
      ],
      blocks: [],
      messages: [],
      reports: [],
      // made-up papers, with the reserved example DOI prefix 10.5555
      shares: [
        { id: 1, sharer: 'u-ada', doi: '10.5555/sample.0101', title: 'A sample atlas of microglial states in the ageing cortex', journal: 'Sample Journal of Neuroscience', year: 2026, at: ago(50) },
        { id: 2, sharer: 'u-tomas', doi: '10.5555/sample.0102', title: 'Sorting nuclei from frozen tissue: a sample protocol', journal: 'Sample Methods', year: 2026, at: ago(60 * 9) },
        { id: 3, sharer: 'u-hugo', doi: '10.5555/sample.0103', title: 'Made-up variants and their made-up effects on astrocytes', journal: 'Sample Genetics', year: 2025, at: ago(60 * 30) },
        { id: 4, sharer: 'u-lena', doi: '10.5555/sample.0104', title: 'Imaging owls at night, a sample study', journal: 'Sample Imaging', year: 2025, at: ago(60 * 40) }
      ]
    };
    function m(from, to, body, minutes, read) {
      net.messages.push({ id: ++msgSeq, sender: from, recipient: to, body: body, at: ago(minutes), read: read });
    }
    m('u-ada', ME, 'Saw your preprint on microglial states. Are you planning to sort nuclei for the follow-up?', 60 * 26, true);
    m(ME, 'u-ada', 'Yes, with FANS on post-mortem tissue. Happy to share the protocol.', 60 * 25, true);
    m('u-ada', ME, 'That would be great, thank you!', 60 * 24, true);
    m(ME, 'u-ada', 'Sent it by email. The sucrose cushion step is the one to watch.', 60 * 3, true);
    m('u-mira', ME, 'Thanks for reading back. Our glia paper is out in Brain Research this week.', 60 * 50, true);
    m(ME, 'u-mira', 'Congratulations! I will add it to my library.', 60 * 49, true);
    m('u-tomas', ME, 'Quick question about your clustering resolution.', 35, false);
    m('u-tomas', ME, 'Did you use 0.8 for the astrocyte subsets?', 34, false);
  }

  function data() { if (!net) build(); return net; }

  function start() {
    S.setMeta('people_demo', '1');
    build();
    var me = data().members[ME];
    S.setMeta('people_member', JSON.stringify({ id: ME, name: me.name, route: me.route, affiliation: me.affiliation, pmids: me.pmids }));
    S.setMeta('people_seen', ago(60));   // so the newest reader shows as new
    S.setMeta('shares_seen', ago(60 * 5));   // and the latest share as fresh
  }

  function stop() {
    S.setMeta('people_demo', '');
    S.setMeta('people_member', '');
    S.setMeta('people_seen', '');
    S.setMeta('people_blocked', '');
    S.setMeta('shares_seen', '');
    net = null;
  }

  function state() { return { configured: true, signedIn: true, email: 'you@example.org', user: ME, demo: true }; }

  function blockedBetween(a, b) { return data().blocks.some(function (x) { return (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a); }); }
  function reads(a, b) { return data().follows.some(function (x) { return x[0] === a && x[1] === b; }); }
  function wantsShares(id) { return data().follows.some(function (x) { return x[0] === ME && x[1] === id && x[3] !== false; }); }
  function timeline() {
    return data().shares.filter(function (x) { return wantsShares(x.sharer) && !blockedBetween(ME, x.sharer); })
      .sort(function (x, y) { return x.at < y.at ? 1 : -1; })
      .map(function (x) { var m = data().members[x.sharer]; return { id: x.id, doi: x.doi, pmid: x.pmid || null, title: x.title, journal: x.journal, year: x.year, at: x.at, by: { id: x.sharer, name: m.name, photo: m.photo } }; });
  }
  function row(id) {
    var mm = data().members[id];
    return { id: id, name: mm.name, affiliation: mm.affiliation, route: mm.route, pmids: mm.pmids, endorsed_by: mm.endorsed_by,
      domain: mm.domain, orcid: mm.orcid, scholar: mm.scholar, photo: mm.photo, messages_on: !!mm.messages_on,
      i_follow: reads(ME, id), follows_me: reads(id, ME), reading_shares: wantsShares(id) };
  }
  function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function param(q, k) { var mm = new RegExp('(?:^|&)' + k + '=eq\\.([^&]+)').exec(q); return mm ? decodeURIComponent(mm[1]) : null; }

  /** A made-up reply a few seconds after you write, so the conversation feels alive. */
  function replyLater(from) {
    var lines = ['Thanks, I will take a look.', 'Good point. Let us talk at the next meeting.', 'Sounds great!', 'I will send you the data tomorrow.'];
    root.setTimeout(function () {
      if (!net || !net.members[from]) return;
      net.messages.push({ id: ++msgSeq, sender: from, recipient: ME, body: lines[msgSeq % lines.length], at: new Date().toISOString(), read: false });
    }, 4000);
  }

  /** The same calls as the real network. Returns [status, body]. */
  function answer(method, path, body) {
    var n = data();
    var a = body || {};
    var q = path.split('?')[1] || '';
    if (path.indexOf('functions/v1/nightowl') === 0) {
      var me = row(ME);
      if (a.action === 'delete_account') { stop(); return [200, { deleted: true }]; }
      if (a.action === 'status') return [200, { email: 'you@example.org', domain: 'example.org', free_mail: false, member: me, endorsement: null }];
      if (a.action === 'check_author') return [200, { found: true, member: me }];
      return [400, { error: 'demo', message: 'Not available with sample data.' }];
    }
    if (path.indexOf('rest/v1/follows') === 0) {
      if (method === 'POST') {
        if (blockedBetween(ME, a.followee)) return [403, { message: 'You cannot read this author' }];
        if (!reads(ME, a.followee)) n.follows.push([ME, a.followee, new Date().toISOString(), a.shares !== false]);
        // in the sample, some authors read you back after a moment
        if (!reads(a.followee, ME) && /sofia|kenji/.test(a.followee)) {
          root.setTimeout(function () { if (net && !reads(a.followee, ME)) net.follows.push([a.followee, ME, new Date().toISOString()]); }, 5000);
        }
        return [201, null];
      }
      var r = param(q, 'follower'), d = param(q, 'followee');
      n.follows = n.follows.filter(function (x) { return !(x[0] === r && x[1] === d); });
      return [204, null];
    }
    if (path.indexOf('rest/v1/blocks') === 0) {
      if (method === 'POST') {
        n.blocks.push([ME, a.blocked]);
        n.follows = n.follows.filter(function (x) { return !((x[0] === ME && x[1] === a.blocked) || (x[1] === ME && x[0] === a.blocked)); });
        return [201, null];
      }
      n.blocks = n.blocks.filter(function (x) { return !(x[0] === ME && x[1] === param(q, 'blocked')); });
      return [204, null];
    }
    var name = path.replace('rest/v1/rpc/', '');
    var others = Object.keys(n.members).filter(function (id) { return id !== ME && !blockedBetween(ME, id); });
    function withOther(o) { return n.messages.filter(function (x) { return (x.sender === ME && x.recipient === o) || (x.sender === o && x.recipient === ME); }); }
    switch (name) {
      case 'me': return [200, row(ME)];
      case 'set_profile': {
        var mine = n.members[ME], ch = a.changes || {};
        if ('messages_on' in ch) mine.messages_on = !!ch.messages_on;
        if ('orcid' in ch) mine.orcid = ch.orcid || null;
        if ('scholar' in ch) mine.scholar = ch.scholar || null;
        if ('photo' in ch) mine.photo = ch.photo || null;
        return [200, row(ME)];
      }
      case 'set_reading_shares':
        n.follows.forEach(function (x) { if (x[0] === ME && x[1] === a.who) x[3] = a.wanted !== false; });
        return [200, true];
      case 'timeline': return [200, timeline().slice(0, a.lim || 50)];
      case 'share_paper': {
        var pp = a.paper || {};
        var again = n.shares.some(function (x) { return x.sharer === ME && ((pp.doi && x.doi === String(pp.doi).toLowerCase()) || (!pp.doi && x.pmid === pp.pmid)); });
        if (!again) n.shares.push({ id: ++msgSeq, sharer: ME, doi: pp.doi ? String(pp.doi).toLowerCase() : null, pmid: pp.pmid || null, title: pp.title, journal: pp.journal, year: pp.year, at: new Date().toISOString() });
        return [200, { shared: true, again: again }];
      }
      case 'my_shares':
        return [200, n.shares.filter(function (x) { return x.sharer === ME; }).sort(function (x, y) { return x.at < y.at ? 1 : -1; })];
      case 'unshare':
        n.shares = n.shares.filter(function (x) { return !(x.sharer === ME && x.id === a.share_id); });
        return [200, true];
      case 'search_members': {
        var words = String(a.q || '').split(/\s+/).filter(function (w) { return w; });
        return [200, others.filter(function (id) { return words.every(function (w) { return fold(n.members[id].name).indexOf(w) >= 0; }); }).map(row)];
      }
      case 'members_for_pmids': return [200, []];
      case 'member': return [200, others.indexOf(a.who) >= 0 ? row(a.who) : null];
      case 'my_network':
        return [200, { following: others.filter(function (id) { return reads(ME, id); }).map(row), followers: others.filter(function (id) { return reads(id, ME); }).map(row) }];
      case 'inbox':
        return [200, { now: new Date().toISOString(),
          followers: n.follows.filter(function (x) { return x[1] === ME && (!a.since || x[2] > a.since) && !blockedBetween(ME, x[0]); })
            .map(function (x) { var p = row(x[0]); p.at = x[2]; return p; }),
          unread: n.messages.filter(function (x) { return x.recipient === ME && !x.read; }).length,
          shared: timeline().filter(function (x) { return !a.since || x.at > a.since; }).length,
          messages: n.messages.filter(function (x) { return x.recipient === ME && !x.read; })
            .map(function (x) { return { id: x.id, from: x.sender, name: n.members[x.sender].name, body: x.body, at: x.at }; }) }];
      case 'conversations': {
        var seen = {}, order = [];
        n.messages.slice().sort(function (x, y) { return x.at < y.at ? 1 : -1; }).forEach(function (x) {
          var o = x.sender === ME ? x.recipient : x.sender;
          if (seen[o] || blockedBetween(ME, o)) return;
          var p = row(o);
          p.last = x.body; p.last_at = x.at; p.last_mine = x.sender === ME;
          p.unread = withOther(o).filter(function (y) { return y.recipient === ME && !y.read; }).length;
          seen[o] = p;
          order.push(p);
        });
        return [200, order];
      }
      case 'thread':
        return [200, withOther(a.other).slice().sort(function (x, y) { return x.at < y.at ? -1 : 1; })
          .map(function (x) { return { id: x.id, mine: x.sender === ME, body: x.body, at: x.at, read: !!x.read }; })];
      case 'mark_read': {
        var count = 0;
        n.messages.forEach(function (x) { if (x.recipient === ME && x.sender === a.other && !x.read) { x.read = true; count++; } });
        return [200, count];
      }
      case 'send_message': {
        var text = String(a.body || '').trim();
        if (!text) return [400, { message: 'Empty message' }];
        if (text.length > 500) return [400, { message: 'Messages are limited to 500 characters' }];
        if (blockedBetween(ME, a.recipient)) return [400, { message: 'You cannot message this author' }];
        if (!(reads(ME, a.recipient) && reads(a.recipient, ME))) return [400, { message: 'You can message someone once you read each other' }];
        if (!n.members[ME].messages_on) return [400, { message: 'Turn on messages in your profile first' }];
        if (!n.members[a.recipient].messages_on) return [400, { message: 'This author does not take messages' }];
        var msg = { id: ++msgSeq, sender: ME, recipient: a.recipient, body: text, at: new Date().toISOString(), read: false };
        n.messages.push(msg);
        // the other side "reads" it when they reply
        root.setTimeout(function () { msg.read = true; }, 3000);
        replyLater(a.recipient);
        return [200, { id: msg.id, mine: true, body: text, at: msg.at, read: false }];
      }
      case 'report': n.reports.push(a); return [200, true];
    }
    return [404, { message: 'Not available with sample data.' }];
  }

  /** Same shape as a "cloud" event, delivered a moment later like a real answer. */
  function call(method, path, body, cb) {
    var res;
    try { res = answer(method, path, body); } catch (e) { res = [500, { message: String(e && e.message || e) }]; }
    root.setTimeout(function () { cb(res[0], res[1]); }, 120);
  }

  OWL.demo = { on: on, start: start, stop: stop, state: state, call: call };
})(window);

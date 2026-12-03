// Server side of Nightowl membership. Two entry points:
//   app(req, deps)     - the "nightowl" function the app calls with the member's sign-in token
//   endorse(req, deps) - the "endorse" function the approve/decline web page calls (no sign-in)
// deps: { fetch, env, now?: () => Date }. env holds SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY,
// and optionally NCBI_API_KEY, BREVO_API_KEY, MAIL_FROM, ENDORSE_PAGE.

import {
  papersWithEmail, identityFrom, findPaper, emailDomain, sameInstitution, freeMail, fold, maskEmail, peerReviewed, cleanAffiliation,
} from './pubmed.mjs';

export const ENDORSE_DAYS = 14;
const MAX_REQUESTS_PER_DAY = 3;
const MAX_REQUESTS_PER_ENDORSER_PER_DAY = 10;

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}

function fail(code, message, status = 400) {
  return json({ error: code, message }, status);
}

function db(deps) {
  const base = deps.env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/';
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY;
  return async function rest(path, opts = {}) {
    const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
    if (opts.prefer) headers.Prefer = opts.prefer;
    const res = await deps.fetch(base + path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error('Database ' + res.status + ': ' + text.slice(0, 200));
    return text ? JSON.parse(text) : null;
  };
}

async function currentUser(req, deps) {
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return null;
  const res = await deps.fetch(deps.env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', {
    headers: { Authorization: auth, apikey: deps.env.SUPABASE_ANON_KEY || deps.env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!res.ok) return null;
  const u = await res.json();
  if (!u || !u.id || !u.email || !(u.email_confirmed_at || u.confirmed_at)) return null;
  return { id: u.id, email: String(u.email).toLowerCase() };
}

export async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function memberRow(user, fields) {
  return {
    id: user.id, name: fields.name, name_key: fold(fields.name), route: fields.route, email_domain: emailDomain(user.email),
    affiliation: fields.affiliation || null, pmids: fields.pmids, endorsed_by: fields.endorsed_by || null,
    verified_at: new Date().toISOString(),
  };
}

function paperSummary(p) {
  return { pmid: p.pmid, title: p.title, journal: p.journal, year: p.year };
}

function nowOf(deps) {
  return deps.now ? deps.now() : new Date();
}

// ------------------------------------------------------------------ the app's function

export async function app(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('method', 'Use POST', 405);
  let input;
  try {
    input = await req.json();
  } catch (e) {
    return fail('input', 'Send a JSON body');
  }
  const user = await currentUser(req, deps);
  if (!user) return fail('signin', 'Sign in again', 401);
  const rest = db(deps);
  try {
    switch (input && input.action) {
      case 'status': return json(await status(rest, user));
      case 'check_author': return await checkAuthor(rest, user, deps);
      case 'paper': return await paper(user, input, deps);
      case 'request_endorsement': return await requestEndorsement(rest, user, input, deps);
      case 'delete_account': return await deleteAccount(user, deps);
      default: return fail('action', 'Unknown action');
    }
  } catch (e) {
    return fail('server', String(e && e.message || e), 502);
  }
}

async function status(rest, user) {
  const members = await rest('members?select=*&id=eq.' + user.id);
  const ends = await rest('endorsements?select=status,pmid,title,endorser_name,endorser_email,created&order=created.desc&limit=1&user_id=eq.' + user.id);
  const e = ends && ends[0];
  return {
    email: user.email,
    domain: emailDomain(user.email),
    free_mail: freeMail(emailDomain(user.email)),
    member: members && members[0] ? { name: members[0].name, route: members[0].route, affiliation: members[0].affiliation, pmids: members[0].pmids } : null,
    endorsement: e ? { status: e.status, pmid: e.pmid, title: e.title, endorser: e.endorser_name, endorser_email: maskEmail(e.endorser_email), created: e.created } : null,
  };
}

async function checkAuthor(rest, user, deps) {
  const matches = await papersWithEmail(deps.fetch, user.email, deps.env.NCBI_API_KEY);
  if (!matches.length) return json({ found: false, domain: emailDomain(user.email), free_mail: freeMail(emailDomain(user.email)) });
  const id = identityFrom(matches);
  await rest('members?on_conflict=id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: memberRow(user, { name: id.name, route: 'author', affiliation: id.affiliation, pmids: id.pmids }),
  });
  return json({ found: true, member: { name: id.name, route: 'author', affiliation: id.affiliation, pmids: id.pmids },
    papers: matches.slice(0, 5).map((m) => paperSummary(m.paper)) });
}

/** A paper's authors, and which of them are corresponding authors at the user's institution. */
async function paper(user, input, deps) {
  const domain = emailDomain(user.email);
  if (freeMail(domain)) return fail('free_mail', 'Sign in with your institutional email address to be endorsed');
  const p = await findPaper(deps.fetch, input.ref, deps.env.NCBI_API_KEY);
  if (!p) return fail('not_found', 'No PubMed paper with that PMID or DOI');
  if (!peerReviewed(p)) return fail('not_journal', 'This record is not a peer-reviewed journal paper');
  const contacts = [];
  p.authors.forEach((a, i) => {
    for (const e of a.emails) {
      if (e !== user.email && sameInstitution(emailDomain(e), domain)) contacts.push({ index: i, name: a.name, email: maskEmail(e) });
    }
  });
  return json({
    paper: paperSummary(p),
    authors: p.authors.map((a, i) => ({ index: i, name: a.name, collective: a.collective })),
    contacts,
  });
}

async function requestEndorsement(rest, user, input, deps) {
  const domain = emailDomain(user.email);
  if (freeMail(domain)) return fail('free_mail', 'Sign in with your institutional email address to be endorsed');
  const members = await rest('members?select=id&id=eq.' + user.id);
  if (members && members.length) return fail('member', 'You are already a member');
  const p = await findPaper(deps.fetch, String(input.pmid || ''), deps.env.NCBI_API_KEY);
  if (!p || !peerReviewed(p)) return fail('not_found', 'No peer-reviewed PubMed paper with that PMID');
  const me = p.authors[input.me];
  const contact = p.authors[input.contact];
  if (!me || me.collective) return fail('author', 'Choose your name in the author list');
  if (!contact || input.me === input.contact) return fail('contact', 'Choose the corresponding author who will endorse you');
  const endorserEmail = contact.emails.find((e) => e !== user.email && sameInstitution(emailDomain(e), domain));
  if (!endorserEmail) return fail('domain', 'That author has no email address at your institution on this paper');

  const now = nowOf(deps);
  const dayAgo = new Date(now.getTime() - 86400000).toISOString();
  const mine = await rest('endorsements?select=id&created=gt.' + encodeURIComponent(dayAgo) + '&user_id=eq.' + user.id);
  if (mine.length >= MAX_REQUESTS_PER_DAY) return fail('limit', 'You can send ' + MAX_REQUESTS_PER_DAY + ' requests a day; try again tomorrow');
  const theirs = await rest('endorsements?select=id&created=gt.' + encodeURIComponent(dayAgo) + '&endorser_email=eq.' + encodeURIComponent(endorserEmail));
  if (theirs.length >= MAX_REQUESTS_PER_ENDORSER_PER_DAY) return fail('limit', 'This author has received many requests today; try again tomorrow');

  // one open request at a time: a new one replaces the old
  await rest('endorsements?status=eq.pending&user_id=eq.' + user.id, { method: 'PATCH', body: { status: 'expired', decided: now.toISOString() }, prefer: 'return=minimal' });
  const token = newToken();
  await rest('endorsements', {
    method: 'POST', prefer: 'return=minimal',
    body: {
      user_id: user.id, user_email: user.email, pmid: p.pmid, title: p.title, claimed_name: me.name,
      endorser_name: contact.name, endorser_email: endorserEmail, token_hash: await sha256(token), created: now.toISOString(),
    },
  });
  await sendEndorsementMail(deps, { token, to: endorserEmail, toName: contact.name, name: me.name, email: user.email, paper: p });
  return json({ sent: true, endorser: contact.name, endorser_email: maskEmail(endorserEmail), paper: paperSummary(p) });
}

export function endorseLink(env, token) {
  const ref = (/^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(env.SUPABASE_URL) || [])[1] || '';
  const page = env.ENDORSE_PAGE || 'https://sourena-s.github.io/Nightowl/endorse.html';
  return page + '?p=' + encodeURIComponent(ref) + '&t=' + encodeURIComponent(token);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function sendEndorsementMail(deps, m) {
  const env = deps.env;
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) throw new Error('Email sending is not set up on the server (BREVO_API_KEY, MAIL_FROM)');
  const link = endorseLink(env, m.token);
  const cite = m.paper.title + (m.paper.journal ? ', ' + m.paper.journal : '') + (m.paper.year ? ' (' + m.paper.year + ')' : '') + ', PMID ' + m.paper.pmid;
  const text = 'Dear ' + m.toName + ',\n\n' +
    m.name + ' (' + m.email + ') says they are a coauthor of\n\n  ' + cite + '\n\n' +
    'on which you are listed as corresponding author, and asks you to confirm this so they can join Nightowl, ' +
    'a network where researchers follow each other and exchange short messages.\n\n' +
    'Approve or decline here (the link works for ' + ENDORSE_DAYS + ' days):\n' + link + '\n\n' +
    'If you do not know this person, decline or ignore this email. Nothing happens unless you approve.\n';
  const html = '<p>Dear ' + esc(m.toName) + ',</p><p><b>' + esc(m.name) + '</b> (' + esc(m.email) + ') says they are a coauthor of</p>' +
    '<p style="margin-left:1em"><i>' + esc(cite) + '</i></p><p>on which you are listed as corresponding author, and asks you to confirm ' +
    'this so they can join Nightowl, a network where researchers follow each other and exchange short messages.</p>' +
    '<p><a href="' + esc(link) + '">Approve or decline the request</a> (the link works for ' + ENDORSE_DAYS + ' days).</p>' +
    '<p>If you do not know this person, decline or ignore this email. Nothing happens unless you approve.</p>';
  const res = await deps.fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Nightowl', email: env.MAIL_FROM }, to: [{ email: m.to, name: m.toName }],
      subject: m.name + ' asks you to confirm they are your coauthor', textContent: text, htmlContent: html,
    }),
  });
  if (!res.ok) throw new Error('The endorsement email could not be sent (' + res.status + ')');
}

async function deleteAccount(user, deps) {
  const res = await deps.fetch(deps.env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/admin/users/' + user.id, {
    method: 'DELETE',
    headers: { apikey: deps.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + deps.env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!res.ok) throw new Error('Could not delete the account (' + res.status + ')');
  return json({ deleted: true });
}

// ------------------------------------------------------------------ the endorsement page's function

export async function endorse(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const rest = db(deps);
  let token, decision;
  if (req.method === 'GET') {
    token = new URL(req.url).searchParams.get('t');
  } else if (req.method === 'POST') {
    try {
      const body = await req.json();
      token = body.t;
      decision = body.decision;
    } catch (e) {
      return fail('input', 'Send a JSON body');
    }
  } else {
    return fail('method', 'Use GET or POST', 405);
  }
  if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return fail('token', 'This link is not valid', 404);
  try {
    const rows = await rest('endorsements?select=*&token_hash=eq.' + (await sha256(token)));
    const e = rows && rows[0];
    if (!e) return fail('token', 'This link is not valid', 404);
    const now = nowOf(deps);
    let state = e.status;
    if (state === 'pending' && now.getTime() - new Date(e.created).getTime() > ENDORSE_DAYS * 86400000) {
      await rest('endorsements?id=eq.' + e.id, { method: 'PATCH', body: { status: 'expired', decided: now.toISOString() }, prefer: 'return=minimal' });
      state = 'expired';
    }
    const view = () => ({
      status: state, name: e.claimed_name, email: e.user_email, endorser: e.endorser_name,
      paper: { pmid: e.pmid, title: e.title },
    });
    if (req.method === 'GET') return json(view());
    if (decision !== 'approve' && decision !== 'decline') return fail('decision', 'Choose approve or decline');
    if (state !== 'pending') return fail('closed', state === 'expired' ? 'This request has expired' : 'This request was already answered', 409);
    if (decision === 'approve') {
      const existing = await rest('members?select=id,route&id=eq.' + e.user_id);
      if (!existing.length) {
        await rest('members?on_conflict=id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: memberRow({ id: e.user_id, email: e.user_email }, { name: e.claimed_name, route: 'endorsed', pmids: [e.pmid], endorsed_by: e.endorser_name }),
        });
      }
    }
    state = decision === 'approve' ? 'approved' : 'declined';
    await rest('endorsements?status=eq.pending&id=eq.' + e.id, { method: 'PATCH', body: { status: state, decided: now.toISOString() }, prefer: 'return=minimal' });
    return json(view());
  } catch (err) {
    return fail('server', String(err && err.message || err), 502);
  }
}

export { cleanAffiliation };

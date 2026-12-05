// Server side of Nightowl membership. Two entry points:
//   app(req, deps)     - the "nightowl" function the app calls with the member's sign-in token
//   endorse(req, deps) - the "endorse" function the approve/decline web page calls (no sign-in)
// deps: { fetch, env, now?: () => Date }. env holds SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY,
// and optionally NCBI_API_KEY, BREVO_API_KEY, MAIL_FROM, ENDORSE_PAGE, TEST_MEMBERS.

import {
  papersWithEmail, identityFrom, findPaper, emailDomain, freeMail, fold, peerReviewed, cleanAffiliation, paperContacts, endorsersByName,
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

// ------------------------------------------------------------------ the pilot account

export const PILOT_EMAIL = 'sourena.soheili@gmail.com';   // several: separate with commas
export const PILOT_CODE = '111';

/** The pilot account signs in with a fixed code and no email: this hands back a fresh one-time sign-in code for it. */
async function pilotCode(input, deps) {
  const email = String(input.email || '').trim().toLowerCase();
  const pilots = String(deps.env.PILOT_EMAIL || PILOT_EMAIL).toLowerCase().split(',').map((e) => e.trim()).filter(Boolean);
  const code = String(deps.env.PILOT_CODE || PILOT_CODE);
  if (!pilots.includes(email) || String(input.code || '').trim() !== code) return fail('code', 'That code is not right.', 403);
  const base = deps.env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/admin/';
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const link = () => deps.fetch(base + 'generate_link', { method: 'POST', headers, body: JSON.stringify({ type: 'magiclink', email }) });
  let res = await link();
  if (!res.ok) {
    // first time: make the account, already confirmed
    await deps.fetch(base + 'users', { method: 'POST', headers, body: JSON.stringify({ email, email_confirm: true }) });
    res = await link();
  }
  if (!res.ok) return fail('server', 'Could not sign in the pilot account', 502);
  const out = await res.json();
  const otp = out.email_otp || (out.properties && out.properties.email_otp);
  if (!otp) return fail('server', 'Could not sign in the pilot account', 502);
  return json({ otp });
}

export async function pilot(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('method', 'Use POST', 405);
  let input;
  try {
    input = await req.json();
  } catch (e) {
    return fail('input', 'Send a JSON body');
  }
  return await pilotCode(input || {}, deps);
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
      case 'find_endorsers': return await findEndorsers(user, input, deps);
      case 'send_address_code': return await sendAddressCode(rest, user, input, deps);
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
    endorsement: e ? { status: e.status, pmid: e.pmid, title: e.title, endorser: e.endorser_name, endorser_email: e.endorser_email, created: e.created } : null,
  };
}

/** Addresses in the TEST_MEMBERS setting (comma-separated) join without the PubMed check. For testing only. */
function testMember(env, email) {
  return String(env.TEST_MEMBERS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email);
}

/** "sourena.soheili@gmail.com" -> "Sourena Soheili": a plain name for an address that joins without the PubMed check. */
export function nameFromEmail(email) {
  return String(email).split('@')[0].split(/[._\-+]+/).filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') || String(email);
}

async function checkAuthor(rest, user, deps) {
  if (testMember(deps.env, user.email)) {
    const fields = { name: nameFromEmail(user.email), route: 'author', affiliation: null, pmids: [] };
    await rest('members?on_conflict=id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: memberRow(user, fields),
    });
    return json({ found: true, member: { name: fields.name, route: fields.route, affiliation: fields.affiliation, pmids: [] }, papers: [] });
  }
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

const CODE_MINUTES = 30;
const MAX_CODES_PER_DAY = 5;

function endorserView(c) {
  return {
    name: c.author.name, email: c.email, domain: emailDomain(c.email),
    affiliation: cleanAffiliation(c.author.affiliations.find((x) => x.toLowerCase().includes(c.email)) || c.author.affiliations[0] || '') || null,
    paper: paperSummary(c.paper),
  };
}

/** Contact authors who could endorse the user: by PMID or DOI (that paper's contact authors) or by name. */
async function findEndorsers(user, input, deps) {
  const q = String(input.query || '').trim();
  if (q.length < 2) return fail('query', 'Type a name, PMID or DOI');
  const isRef = /^\d{1,9}$/.test(q) || /^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\//i.test(q);
  let found;
  if (isRef) {
    const p = await findPaper(deps.fetch, q, deps.env.NCBI_API_KEY);
    if (!p) return fail('not_found', 'No PubMed paper with that PMID or DOI');
    if (!peerReviewed(p)) return fail('not_journal', 'This record is not a peer-reviewed journal paper');
    found = paperContacts(p).map((c) => ({ ...c, paper: p }));
  } else {
    if (!/\p{L}{2}/u.test(q)) return fail('query', 'Type a name, PMID or DOI');
    found = await endorsersByName(deps.fetch, q, deps.env.NCBI_API_KEY);
  }
  return json({ by: isRef ? 'paper' : 'name', endorsers: found.filter((c) => c.email !== user.email).map(endorserView) });
}

function sixDigits() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

/** Emails a code to the user's address at the chosen endorser's institution. */
async function sendAddressCode(rest, user, input, deps) {
  const local = String(input.local || '').trim().toLowerCase();
  const name = String(input.name || '').trim().replace(/\s+/g, ' ');
  const endorserEmail = String(input.endorser_email || '').trim().toLowerCase();
  if (name.length < 2 || name.length > 200) return fail('name', 'Type your name as it appears on your papers');
  if (!/^[a-z0-9][a-z0-9._%+'-]{0,63}$/.test(local)) return fail('local', 'Type the part of your address before the @');
  const members = await rest('members?select=id&id=eq.' + user.id);
  if (members && members.length) return fail('member', 'You are already a member');
  const p = await findPaper(deps.fetch, String(input.pmid || ''), deps.env.NCBI_API_KEY);
  const contact = p && peerReviewed(p) && paperContacts(p).find((c) => c.email === endorserEmail);
  if (!contact) return fail('endorser', 'That corresponding author was not found on this paper');
  const address = local + '@' + emailDomain(endorserEmail);
  if (address === endorserEmail) return fail('self', 'That is the corresponding author\'s own address; type yours');

  const now = nowOf(deps);
  const old = (await rest('address_codes?select=*&id=eq.' + user.id))[0];
  if (old && now.getTime() - new Date(old.created).getTime() < 60000) return fail('wait', 'A code was just sent; wait a minute before asking for another');
  const sameDay = old && now.getTime() - new Date(old.first_sent).getTime() < 86400000;
  if (sameDay && old.sends >= MAX_CODES_PER_DAY) return fail('limit', 'You can ask for ' + MAX_CODES_PER_DAY + ' codes a day; try again tomorrow');
  const code = sixDigits();
  await rest('address_codes?on_conflict=id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      id: user.id, email: address, code_hash: await sha256(user.id + ':' + code), claimed_name: name,
      endorser_name: contact.author.name, endorser_email: endorserEmail, pmid: p.pmid, title: p.title, attempts: 0,
      sends: sameDay ? old.sends + 1 : 1, first_sent: sameDay ? old.first_sent : now.toISOString(), created: now.toISOString(),
    },
  });
  await sendMail(deps, {
    to: address, toName: name, subject: 'Your Nightowl code: ' + code,
    text: 'Your Nightowl code is ' + code + '\n\nType it in the app to confirm that ' + address + ' is yours. It works for ' + CODE_MINUTES +
      ' minutes.\nIf you did not ask for it, ignore this email.\n',
    html: '<p>Your Nightowl code is:</p><p style="font-size:24px;letter-spacing:4px"><b>' + code + '</b></p><p>Type it in the app to confirm that ' +
      esc(address) + ' is yours. It works for ' + CODE_MINUTES + ' minutes.</p><p>If you did not ask for it, ignore this email.</p>',
  });
  return json({ sent: true, email: address });
}

/** With the right code, records the request and emails the corresponding author a link to approve or decline. */
async function requestEndorsement(rest, user, input, deps) {
  const members = await rest('members?select=id&id=eq.' + user.id);
  if (members && members.length) return fail('member', 'You are already a member');
  const now = nowOf(deps);
  const c = (await rest('address_codes?select=*&id=eq.' + user.id))[0];
  if (!c || c.code_hash === 'used') return fail('no_code', 'Ask for a code first');
  if (now.getTime() - new Date(c.created).getTime() > CODE_MINUTES * 60000) return fail('code_expired', 'This code has expired; ask for a new one');
  if (c.attempts >= 5) return fail('code_attempts', 'Too many wrong codes; ask for a new one');
  if ((await sha256(user.id + ':' + String(input.code || '').trim())) !== c.code_hash) {
    await rest('address_codes?id=eq.' + user.id, { method: 'PATCH', body: { attempts: c.attempts + 1 }, prefer: 'return=minimal' });
    return fail('code', 'That code is not right');
  }

  const dayAgo = new Date(now.getTime() - 86400000).toISOString();
  const mine = await rest('endorsements?select=id&created=gt.' + encodeURIComponent(dayAgo) + '&user_id=eq.' + user.id);
  if (mine.length >= MAX_REQUESTS_PER_DAY) return fail('limit', 'You can send ' + MAX_REQUESTS_PER_DAY + ' requests a day; try again tomorrow');
  const theirs = await rest('endorsements?select=id&created=gt.' + encodeURIComponent(dayAgo) + '&endorser_email=eq.' + encodeURIComponent(c.endorser_email));
  if (theirs.length >= MAX_REQUESTS_PER_ENDORSER_PER_DAY) return fail('limit', 'This author has received many requests today; try again tomorrow');

  // one open request at a time: a new one replaces the old
  await rest('endorsements?status=eq.pending&user_id=eq.' + user.id, { method: 'PATCH', body: { status: 'expired', decided: now.toISOString() }, prefer: 'return=minimal' });
  const token = newToken();
  await rest('endorsements', {
    method: 'POST', prefer: 'return=minimal',
    body: {
      user_id: user.id, user_email: c.email, pmid: c.pmid, title: c.title, claimed_name: c.claimed_name,
      endorser_name: c.endorser_name, endorser_email: c.endorser_email, token_hash: await sha256(token), created: now.toISOString(),
    },
  });
  await rest('address_codes?id=eq.' + user.id, { method: 'PATCH', body: { code_hash: 'used' }, prefer: 'return=minimal' });
  await sendEndorsementMail(deps, { token, to: c.endorser_email, toName: c.endorser_name, name: c.claimed_name, email: c.email,
    paper: { pmid: c.pmid, title: c.title } });
  return json({ sent: true, endorser: c.endorser_name, endorser_email: c.endorser_email, paper: { pmid: c.pmid, title: c.title } });
}

export function endorseLink(env, token) {
  const ref = (/^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(env.SUPABASE_URL) || [])[1] || '';
  const page = env.ENDORSE_PAGE || 'https://sourena-s.github.io/Nightowl/endorse.html';
  return page + '?p=' + encodeURIComponent(ref) + '&t=' + encodeURIComponent(token);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function sendMail(deps, m) {
  const env = deps.env;
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) throw new Error('Email sending is not set up on the server (BREVO_API_KEY, MAIL_FROM)');
  const res = await deps.fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Nightowl', email: env.MAIL_FROM }, to: [{ email: m.to, name: m.toName }],
      subject: m.subject, textContent: m.text, htmlContent: m.html,
    }),
  });
  if (!res.ok) throw new Error('The email could not be sent (' + res.status + ')');
}

async function sendEndorsementMail(deps, m) {
  const link = endorseLink(deps.env, m.token);
  const cite = m.paper.title + ' (PubMed ' + m.paper.pmid + ', https://pubmed.ncbi.nlm.nih.gov/' + m.paper.pmid + '/)';
  const text = 'Dear ' + m.toName + ',\n\n' +
    m.name + ' wants to create a profile on Nightowl, a network where researchers follow each other and exchange short messages, ' +
    'and asks you to endorse them.\n\n' +
    'As evidence that they work with you, they chose this paper, on which you are a corresponding author:\n\n  ' + cite + '\n\n' +
    'They gave this as their institutional email address, and proved they can receive mail there:\n\n  ' + m.email + '\n\n' +
    'Please approve only if both are true:\n' +
    '  1. You know ' + m.name + ' and work with them.\n' +
    '  2. ' + m.email + ' is their correct institutional email address.\n\n' +
    'Approve or decline here (the link works for ' + ENDORSE_DAYS + ' days):\n' + link + '\n\n' +
    'If you do not know this person, decline or ignore this email. Nothing happens unless you approve.\n';
  const html = '<p>Dear ' + esc(m.toName) + ',</p>' +
    '<p><b>' + esc(m.name) + '</b> wants to create a profile on Nightowl, a network where researchers follow each other and exchange short ' +
    'messages, and asks you to endorse them.</p>' +
    '<p>As evidence that they work with you, they chose this paper, on which you are a corresponding author:</p>' +
    '<p style="margin-left:1em"><i>' + esc(m.paper.title) + '</i><br><a href="https://pubmed.ncbi.nlm.nih.gov/' + m.paper.pmid + '/">PubMed ' + m.paper.pmid + '</a></p>' +
    '<p>They gave this as their institutional email address, and proved they can receive mail there:</p>' +
    '<p style="margin-left:1em"><b>' + esc(m.email) + '</b></p>' +
    '<p>Please approve only if both are true:</p><ol><li>You know ' + esc(m.name) + ' and work with them.</li>' +
    '<li>' + esc(m.email) + ' is their correct institutional email address.</li></ol>' +
    '<p><a href="' + esc(link) + '">Approve or decline the request</a> (the link works for ' + ENDORSE_DAYS + ' days).</p>' +
    '<p>If you do not know this person, decline or ignore this email. Nothing happens unless you approve.</p>';
  await sendMail(deps, { to: m.to, toName: m.toName, subject: m.name + ' asks you to endorse their Nightowl profile', text, html });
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

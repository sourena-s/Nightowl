// Server side of Tesseract membership. Two entry points:
//   app(req, deps)     - the "tesseract" function (also deployed as "nightowl" for older apps) the app calls with the member's sign-in token
//   endorse(req, deps) - the "endorse" function the approve/decline web page calls (no sign-in); it also answers the
//                        app's lookups before sign-up (papers by a corresponding author's email, a paper's contact authors)
// deps: { fetch, env, now?: () => Date }. env holds SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY,
// and optionally NCBI_API_KEY, BREVO_API_KEY, MAIL_FROM, ENDORSE_PAGE, TEST_MEMBERS.

import {
  papersWithEmail, identityFrom, findPaper, emailDomain, freeMail, fold, peerReviewed, cleanAffiliation, paperContacts, endorsersByName, nameMatches,
  sameInstitution,
} from './pubmed.mjs';

export const ENDORSE_DAYS = 2;   // 48 hours for the corresponding author to answer
const MAX_REQUESTS_PER_DAY = 3;
const MAX_REQUESTS_PER_ENDORSER_PER_DAY = 10;
export const INVITE_DAYS = 30;
// the Terms of Use and Privacy Notice in force (docs/terms.html): a member accepts this version before joining
export const TERMS_VERSION = '2026-12-09';
export const MAX_INVITES = 7;   // per corresponding author, in all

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

/** An unexpected failure: the details go to the function's log, the caller gets a plain message. */
function serverError(e) {
  if (!(e && e.shown)) console.error(e);
  return fail('server', e && e.shown ? e.message : 'The server could not finish this; try again in a moment.', 502);
}

/** An error whose message is meant for the person (email not sent, PubMed down), not database details. */
function shown(message) {
  const e = new Error(message);
  e.shown = true;
  return e;
}

/**
 * How the session was made, from the access token's "amr" claim (the gateway and the auth server have checked the token).
 * Membership is proved by an emailed code: a session made only with a password could belong to someone who signed up
 * with another person's address, so it may not create a membership. Tokens that cannot be read count as unknown.
 */
export function signInMethods(req) {
  const auth = req.headers.get('Authorization') || '';
  const parts = auth.replace(/^Bearer\s+/, '').split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parts[1].length / 4) * 4, '=')));
    if (!Array.isArray(claims.amr)) return null;
    return claims.amr.map((a) => String((a && a.method) || a));
  } catch (e) {
    return null;
  }
}
function provedByCode(req) {
  const m = signInMethods(req);
  return !m || m.some((x) => x === 'otp' || x === 'magiclink' || x === 'email/signup' || x === 'recovery' || x === 'invite');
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
  const joining = ['check_author', 'send_address_code', 'request_endorsement', 'request_coauthor'];
  if (input && joining.includes(input.action) && !provedByCode(req)) {
    return fail('code_signin', 'To join, sign in once with a code emailed to your address', 403);
  }
  // nobody becomes a member without having accepted the Terms of Use and Privacy Notice in force
  if (input && joining.includes(input.action) && !(await acceptedTerms(db(deps), user))) {
    return fail('terms', 'Accept the Terms of Use and Privacy Notice first', 403);
  }
  try {
    switch (input && input.action) {
      case 'status': return json(await status(rest, user, deps));
      case 'check_author': return await checkAuthor(rest, user, deps, input);
      case 'find_endorsers': return await findEndorsers(user, input, deps);
      case 'send_address_code': return await sendAddressCode(rest, user, input, deps);
      case 'request_endorsement': return await requestEndorsement(rest, user, input, deps);
      case 'request_coauthor': return await requestCoauthor(rest, user, input, deps);
      case 'my_papers': return await myPapers(rest, user, deps);
      case 'invite_coauthors': return await inviteCoauthors(rest, user, input, deps);
      case 'developer_invite': return await developerInvite(rest, user, input, deps);
      case 'accept_terms': return await acceptTerms(rest, user, input, deps, req);
      case 'affiliation_from_paper': return await affiliationFromPaper(rest, user, input, deps);
      case 'open_library': return await openLibrary(rest, user, input);
      case 'save_keys': return await saveKeys(rest, user, input, deps);
      case 'get_keys': return await getKeys(rest, user, deps);
      case 'delete_account': return await deleteAccount(user, deps);
      case 'emails': return await emails(rest, user);
      case 'send_email_code': return await sendEmailCode(rest, user, input, deps);
      case 'confirm_email_code': return await confirmEmailCode(rest, user, input, deps);
      case 'request_address_coauthor': return await requestAddressCoauthor(rest, user, input, deps);
      case 'remove_personal_email': return await removePersonalEmail(rest, user);
      default: return fail('action', 'Unknown action');
    }
  } catch (e) {
    return serverError(e);
  }
}

async function status(rest, user, deps) {
  const members = await rest('members?select=*&id=eq.' + user.id);
  const ends = await rest('endorsements?select=status,pmid,title,endorser_name,endorser_email,created&order=created.desc&limit=1&user_id=eq.' + user.id);
  const e = ends && ends[0];
  return {
    email: user.email,
    domain: emailDomain(user.email),
    free_mail: freeMail(emailDomain(user.email)),
    member: members && members[0] ? { name: members[0].name, route: members[0].route, affiliation: members[0].affiliation, pmids: members[0].pmids } : null,
    developer: developer(deps && deps.env, user.email),
    terms: { version: TERMS_VERSION, accepted: await acceptedTerms(rest, user) },
    endorsement: e ? { status: e.status, pmid: e.pmid, title: e.title, endorser: e.endorser_name, endorser_email: e.endorser_email, created: e.created } : null,
  };
}

/**
 * The developers: they invite anyone, at any address, as many as they like (the DEVELOPERS setting, comma-separated;
 * by default the app's developer).
 */
const DEVELOPERS = 'sourena.soheili@gmail.com';
export function developer(env, email) {
  return String((env && env.DEVELOPERS) || DEVELOPERS).split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
    .includes(String(email || '').toLowerCase());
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

async function checkAuthor(rest, user, deps, input = {}) {
  if (testMember(deps.env, user.email)) {
    const fields = { name: nameFromEmail(user.email), route: 'author', affiliation: null, pmids: [] };
    await rest('members?on_conflict=id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: memberRow(user, fields),
    });
    return json({ found: true, member: { name: fields.name, route: fields.route, affiliation: fields.affiliation, pmids: [] }, papers: [] });
  }
  const matches = await papersWithEmail(deps.fetch, user.email, deps.env.NCBI_API_KEY);
  if (!matches.length) {
    // invited by a corresponding author to this very address: joining proves the address, the invite vouches for the person
    const inv = await openInvite(rest, user, deps);
    if (inv) {
      const fields = { name: inv.name, route: 'endorsed', affiliation: null, pmids: inv.pmid ? [inv.pmid] : [], endorsed_by: inv.inviter_name };
      await rest('members?on_conflict=id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: memberRow(user, fields) });
      await rest('invites?id=eq.' + inv.id, { method: 'PATCH', body: { used: nowOf(deps).toISOString() }, prefer: 'return=minimal' });
      return json({ found: true, invited: true, member: { name: fields.name, route: fields.route, affiliation: null, pmids: fields.pmids, endorsed_by: inv.inviter_name }, papers: [] });
    }
    return json({ found: false, domain: emailDomain(user.email), free_mail: freeMail(emailDomain(user.email)) });
  }
  // the papers the person chose as theirs, when they are among those found
  const chosen = Array.isArray(input.pmids) ? input.pmids.map(Number) : [];
  const mine = matches.filter((m) => chosen.includes(m.paper.pmid));
  const id = identityFrom(mine.length ? mine : matches);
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
  // the person asking must be one of the paper's other authors
  if (!p.authors.some((a) => !a.collective && a !== contact.author && nameMatches(name, a.name))) {
    return fail('not_author', 'Your name is not among this paper\u2019s authors. Type it as it appears on the paper, or choose a paper you are an author of');
  }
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
    to: address, toName: name, subject: 'Your Tesseract code: ' + code,
    text: 'Your Tesseract code is ' + code + '\n\nType it in the app to confirm that ' + address + ' is yours. It works for ' + CODE_MINUTES +
      ' minutes.\nIf you did not ask for it, ignore this email.\n',
    html: '<p>Your Tesseract code is:</p><p style="font-size:24px;letter-spacing:4px"><b>' + code + '</b></p><p>Type it in the app to confirm that ' +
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
  // the attempt is counted before the code is compared, and only if nobody counted it meanwhile, so guesses sent at
  // the same moment cannot get past the limit
  const counted = await rest('address_codes?id=eq.' + user.id + '&attempts=eq.' + c.attempts,
    { method: 'PATCH', body: { attempts: c.attempts + 1 }, prefer: 'return=representation' });
  if (!counted || !counted.length) return fail('code_busy', 'Another try is under way; wait a moment and try again', 409);
  if ((await sha256(user.id + ':' + String(input.code || '').trim())) !== c.code_hash) return fail('code', 'That code is not right');
  // the code works once: taken now, so two requests with it cannot both go out
  const taken = await rest('address_codes?id=eq.' + user.id + '&code_hash=eq.' + c.code_hash,
    { method: 'PATCH', body: { code_hash: 'used', attempts: 0 }, prefer: 'return=representation' });
  if (!taken || !taken.length) return fail('no_code', 'Ask for a code first');

  const sent = await openEndorsement(rest, user, deps, c);
  if (sent instanceof Response) {
    // refused (too many requests today): the code stays usable
    await rest('address_codes?id=eq.' + user.id, { method: 'PATCH', body: { code_hash: c.code_hash, attempts: c.attempts + 1 }, prefer: 'return=minimal' });
    return sent;
  }
  return json(sent);
}

/**
 * Signed up with an institutional address (proved by the sign-in code): asks the paper's corresponding author to
 * confirm the person as a co-author. input: { pmid, endorser_email, name (as on the paper) }.
 */
async function requestCoauthor(rest, user, input, deps) {
  const members = await rest('members?select=id&id=eq.' + user.id);
  if (members && members.length) return fail('member', 'You are already a member');
  if (freeMail(emailDomain(user.email))) return fail('free_mail', 'Sign up with your institutional email address');
  const name = String(input.name || '').trim().replace(/\s+/g, ' ');
  const endorserEmail = String(input.endorser_email || '').trim().toLowerCase();
  if (name.length < 2 || name.length > 200) return fail('name', 'Choose your name among the paper\u2019s authors');
  const p = await findPaper(deps.fetch, String(input.pmid || ''), deps.env.NCBI_API_KEY);
  const contact = p && peerReviewed(p) && paperContacts(p).find((c) => c.email === endorserEmail);
  if (!contact) return fail('endorser', 'That corresponding author was not found on this paper');
  if (endorserEmail === user.email) return fail('self', 'You are this paper\u2019s corresponding author; sign up as one');
  if (!sameInstitution(emailDomain(user.email), emailDomain(endorserEmail))) {
    return fail('institution', 'Your address must be at the corresponding author\u2019s institution (' + emailDomain(endorserEmail) + ')');
  }
  if (!p.authors.some((a) => !a.collective && a !== contact.author && nameMatches(name, a.name))) {
    return fail('not_author', 'Your name is not among this paper\u2019s authors');
  }
  const sent = await openEndorsement(rest, user, deps, {
    email: user.email, pmid: p.pmid, title: p.title, claimed_name: name, endorser_name: contact.author.name, endorser_email: endorserEmail,
  });
  return sent instanceof Response ? sent : json(sent);
}

/** Records the request (replacing an open one) and emails the corresponding author; a Response when refused. */
async function openEndorsement(rest, user, deps, c) {
  const now = nowOf(deps);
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
      user_id: user.id, user_email: c.email, new_email: c.new_email || null, pmid: c.pmid, title: c.title, claimed_name: c.claimed_name,
      endorser_name: c.endorser_name, endorser_email: c.endorser_email, token_hash: await sha256(token), created: now.toISOString(),
    },
  });
  await sendEndorsementMail(deps, { token, to: c.endorser_email, toName: c.endorser_name, name: c.claimed_name, email: c.email,
    paper: { pmid: c.pmid, title: c.title } });
  return { sent: true, endorser: c.endorser_name, endorser_email: c.endorser_email, paper: { pmid: c.pmid, title: c.title }, hours: ENDORSE_DAYS * 24 };
}

export function endorseLink(env, token) {
  const ref = (/^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(env.SUPABASE_URL) || [])[1] || '';
  const page = env.ENDORSE_PAGE || 'https://sourena-s.github.io/Tesseract/endorse.html';
  return page + '?p=' + encodeURIComponent(ref) + '&t=' + encodeURIComponent(token);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function sendMail(deps, m) {
  const env = deps.env;
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) throw shown('Email sending is not set up on the server (BREVO_API_KEY, MAIL_FROM)');
  const res = await deps.fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Tesseract', email: env.MAIL_FROM }, to: [{ email: m.to, name: m.toName }],
      subject: m.subject, textContent: m.text, htmlContent: m.html,
    }),
  });
  if (!res.ok) throw shown('The email could not be sent (' + res.status + ')');
}

async function sendEndorsementMail(deps, m) {
  const link = endorseLink(deps.env, m.token);
  const cite = m.paper.title + ' (PubMed ' + m.paper.pmid + ', https://pubmed.ncbi.nlm.nih.gov/' + m.paper.pmid + '/)';
  const text = 'Dear ' + m.toName + ',\n\n' +
    m.name + ' has requested you approve their status as a co-author of the manuscript\n\n  ' + cite + '\n\n' +
    'on which you are the corresponding author. They have mentioned ' + m.email + ' as their correct institutional email ' +
    '(they confirmed they receive mail there with a code).\n\n' +
    'If you would like to endorse their co-author status, please simply follow this link (it works for ' + ENDORSE_DAYS * 24 + ' hours):\n' + link + '\n\n' +
    'Their account on Tesseract, a network where researchers follow each other\u2019s papers, is approved only when you do. ' +
    'If you do not know this person, decline on that page or ignore this email.\n';
  const html = '<p>Dear ' + esc(m.toName) + ',</p>' +
    '<p><b>' + esc(m.name) + '</b> has requested you approve their status as a co-author of the manuscript</p>' +
    '<p style="margin-left:1em"><i>' + esc(m.paper.title) + '</i><br><a href="https://pubmed.ncbi.nlm.nih.gov/' + m.paper.pmid + '/">PubMed ' + m.paper.pmid + '</a></p>' +
    '<p>on which you are the corresponding author. They have mentioned <b>' + esc(m.email) + '</b> as their correct institutional email ' +
    '(they confirmed they receive mail there with a code).</p>' +
    '<p>If you would like to endorse their co-author status, please simply <a href="' + esc(link) + '">follow this link</a> ' +
    '(it works for ' + ENDORSE_DAYS * 24 + ' hours).</p>' +
    '<p>Their account on Tesseract, a network where researchers follow each other\u2019s papers, is approved only when you do. ' +
    'If you do not know this person, decline on that page or ignore this email.</p>';
  await sendMail(deps, { to: m.to, toName: m.toName, subject: m.name + ' asks you to confirm they are a co-author', text, html });
}

// ------------------------------------------------------------------ a corresponding author invites co-authors

/** The papers on which the member's own address is the corresponding author's, with the other authors. */
async function myPapers(rest, user, deps) {
  const me = (await rest('members?select=route&id=eq.' + user.id))[0];
  if (!me || me.route !== 'author') return fail('not_corresponding', 'Only corresponding authors can invite co-authors');
  if (freeMail(emailDomain(user.email))) return fail('free_mail', 'Invites go to your own institution\u2019s addresses; sign in with your institutional address to invite');
  const matches = await papersWithEmail(deps.fetch, user.email, deps.env.NCBI_API_KEY);
  const papers = matches.filter((m) => paperContacts(m.paper).some((c) => c.email === user.email)).slice(0, 12).map((m) => ({
    ...paperSummary(m.paper),
    authors: m.paper.authors.filter((a) => !a.collective && a !== m.author).map((a) => ({
      name: a.name, affiliation: cleanAffiliation(a.affiliations[0] || '') || null,
    })),
  }));
  return json({ domain: emailDomain(user.email), papers, invites_left: Math.max(0, MAX_INVITES - (await invitesSent(rest, user)).length) });
}

async function invitesSent(rest, user) {
  return rest('invites?select=id&inviter_id=eq.' + user.id);
}

/**
 * Records invites at the inviter's own domain and emails each one: co-authors of one of their papers (named as on the
 * paper), or other researchers at their institution. Seven invites per corresponding author in all.
 */
async function inviteCoauthors(rest, user, input, deps) {
  const me = (await rest('members?select=name,route&id=eq.' + user.id))[0];
  if (!me || me.route !== 'author') return fail('not_corresponding', 'Only corresponding authors can invite');
  const domain = emailDomain(user.email);
  if (freeMail(domain)) return fail('free_mail', 'Invites go to your own institution\u2019s addresses');
  const list = Array.isArray(input.invites) ? input.invites.slice(0, MAX_INVITES) : [];
  if (!list.length) return fail('invites', 'Choose at least one person');
  let p = null;
  if (input.pmid) {
    p = await findPaper(deps.fetch, String(input.pmid), deps.env.NCBI_API_KEY);
    if (!p || !peerReviewed(p) || !paperContacts(p).some((c) => c.email === user.email)) {
      return fail('not_corresponding', 'Your address is not the corresponding author\u2019s on this paper');
    }
  }
  const sent = await invitesSent(rest, user);
  const left = MAX_INVITES - sent.length;
  if (list.length > left) return fail('limit', left > 0 ? 'You can invite ' + left + ' more' : 'You have used your ' + MAX_INVITES + ' invites');
  const out = [];
  for (const it of list) {
    const local = String(it.local || '').trim().toLowerCase();
    const name = String(it.name || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 200) return fail('name', 'Type the name of each person you invite');
    if (!/^[a-z0-9][a-z0-9._%+'-]{0,63}$/.test(local)) return fail('local', 'Type the part of ' + name + '\u2019s address before the @');
    let shown = name;
    if (!it.colleague) {
      const author = p && p.authors.find((a) => !a.collective && fold(a.name) === fold(name));
      if (!author) return fail('not_author', name + ' is not an author of this paper');
      shown = author.name;
    }
    const email = local + '@' + domain;
    if (email === user.email) return fail('self', 'That is your own address');
    out.push({ name: shown, email, coauthor: !it.colleague });
  }
  // an address someone else invited (and who has not joined yet) keeps that invite
  for (const x of out) {
    const old = (await rest('invites?select=inviter_id,used,created&email=eq.' + encodeURIComponent(x.email)))[0];
    const open = old && !old.used && nowOf(deps).getTime() - new Date(old.created).getTime() <= INVITE_DAYS * 86400000;
    if (open && old.inviter_id !== user.id) return fail('invited', x.email + ' has been invited already');
    if (old && old.used) return fail('joined', x.email + ' has joined already');
  }
  // each invite is recorded once its email has gone, so a failed email costs no invite
  const sentTo = [];
  for (const x of out) {
    try {
      await sendInviteMail(deps, { to: x.email, toName: x.name, from: me.name, domain, paper: x.coauthor ? paperSummary(p) : null });
    } catch (e) {
      console.error(e);
      if (!sentTo.length) return fail('mail', 'The invite email could not be sent; try again later', 502);
      break;
    }
    await rest('invites?on_conflict=email', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { email: x.email, name: x.name, inviter_id: user.id, inviter_name: me.name, pmid: x.coauthor ? p.pmid : null,
        title: x.coauthor ? p.title : null, created: nowOf(deps).toISOString(), used: null },
    });
    sentTo.push(x.email);
  }
  return json({ sent: sentTo.length, emails: sentTo, invites_left: left - sentTo.length, failed: out.length - sentTo.length });
}

/**
 * A developer invites people at any address: [{ email, name? }], up to 100 per call, no limit in all. Each address is
 * answered on its own (sent, or why not), so one bad address does not stop the rest.
 */
const DEV_BATCH = 100;
async function developerInvite(rest, user, input, deps) {
  if (!developer(deps.env, user.email)) return fail('not_developer', 'Only the developer can send these invites', 403);
  const me = (await rest('members?select=name&id=eq.' + user.id))[0];
  const from = (me && me.name) || nameFromEmail(user.email);
  const list = Array.isArray(input.invites) ? input.invites : [];
  if (!list.length) return fail('invites', 'Add at least one address');
  if (list.length > DEV_BATCH) return fail('limit', 'Send at most ' + DEV_BATCH + ' at a time');
  const results = [], seen = {};
  for (const it of list) {
    const email = String((it && it.email) || '').trim().toLowerCase();
    let name = String((it && it.name) || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) { results.push({ email, ok: false, reason: 'not an email address' }); continue; }
    if (seen[email]) continue;
    seen[email] = 1;
    if (email === user.email) { results.push({ email, ok: false, reason: 'your own address' }); continue; }
    const old = (await rest('invites?select=used&email=eq.' + encodeURIComponent(email)))[0];
    if (old && old.used) { results.push({ email, ok: false, reason: 'has joined already' }); continue; }
    if (name.length < 2) name = nameFromEmail(email);
    try {
      await sendInviteMail(deps, { to: email, toName: name, from, domain: emailDomain(email), paper: null, developer: true });
    } catch (e) {
      if (!e.shown) console.error(e);
      results.push({ email, ok: false, reason: 'the email could not be sent' });
      continue;
    }
    // a newer invite replaces an older one for the same address (yours or someone else's that was not used)
    await rest('invites?on_conflict=email', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { email, name, inviter_id: user.id, inviter_name: from, pmid: null, title: null, created: nowOf(deps).toISOString(), used: null },
    });
    results.push({ email, ok: true });
  }
  return json({ sent: results.filter((r) => r.ok).length, results });
}

// ------------------------------------------------------------------ shared private libraries

// what a shared library keeps of each paper: its record and keywords; never the owner's notes, stars or PDFs
const SHARED_REF_DROP = ['notes', 'priority', 'starred', 'pdf', 'pdf_name', 'pdf_size', 'pdfName', 'pdfSize', 'checked', 'id'];
// and of the owner's settings, only what draws the library as they see it
const SHARED_META = ['concepts', 'label_colours', 'spare_tags'];

async function gunzipBase64(data) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}
async function gzipBase64(text) {
  const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** A copy of the shared library with only what others may see: papers (without notes, stars or PDFs) and how they are drawn. */
export function sharedLibrary(backup) {
  const refs = (Array.isArray(backup.refs) ? backup.refs : []).map((r) => {
    const o = {};
    Object.keys(r || {}).forEach((k) => { if (!SHARED_REF_DROP.includes(k)) o[k] = r[k]; });
    return o;
  });
  const meta = {};
  SHARED_META.forEach((k) => { if (backup.meta && backup.meta[k]) meta[k] = backup.meta[k]; });
  return { app: 'tesseract', format: 2, exported: backup.exported || 0, refs, follows: [], meta };
}

/**
 * Another member's Private library, when they share it with you (with everyone, or with their followers and you follow
 * them): the copy on their account, without their notes, PDFs or settings.
 */
async function openLibrary(rest, user, input) {
  const id = String(input.member || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('input', 'Which member?');
  const me = (await rest('members?select=id&id=eq.' + user.id))[0];
  if (!me) return fail('not_member', 'Join the network first', 403);
  const owner = (await rest('members?select=id,name,library_share,network_off&id=eq.' + id))[0];
  const closed = () => fail('closed', 'This library is not shared with you', 403);
  if (!owner || owner.id === user.id || owner.network_off || !owner.library_share || owner.library_share === 'off') return closed();
  const blocked = (await rest('blocks?select=blocker&blocker=eq.' + user.id + '&blocked=eq.' + id)).length +
    (await rest('blocks?select=blocker&blocker=eq.' + id + '&blocked=eq.' + user.id)).length;
  if (blocked) return closed();
  if (owner.library_share === 'followers') {
    const f = await rest('follows?select=follower&follower=eq.' + user.id + '&followee=eq.' + id);
    if (!f.length) return closed();
  }
  const copy = (await rest('backups?select=data,encoding,updated,papers&id=eq.' + id))[0];
  if (!copy) return fail('no_copy', owner.name + '\u2019s library is not on their account yet', 404);
  let backup;
  try { backup = JSON.parse(copy.encoding === 'json' ? copy.data : await gunzipBase64(copy.data)); }
  catch (e) { return fail('unreadable', 'This library could not be read', 500); }
  const shared = sharedLibrary(backup);
  return json({ name: owner.name, updated: copy.updated, papers: shared.refs.length, encoding: 'gzip+base64', data: await gzipBase64(JSON.stringify(shared)) });
}

/** The family name, as letters only: "Soheili-Nezhad" -> "soheilinezhad". */
function familyKey(s) {
  return fold(String(s || '')).replace(/[^a-z]/g, '');
}

/**
 * Your institute on your profile, taken from one of your papers (PMID or DOI): the affiliation PubMed gives you on it.
 * You are the author with your email address, else the one with your family name (and first initial, when several share it).
 */
async function affiliationFromPaper(rest, user, input, deps) {
  const me = (await rest('members?select=name&id=eq.' + user.id))[0];
  if (!me) return fail('not_member', 'Join the network first', 403);
  const paper = await findPaper(deps.fetch, input.paper, deps.env.NCBI_API_KEY);
  if (!paper) return fail('not_found', 'That paper was not found in PubMed. Use its PMID or DOI.', 404);
  const people = paper.authors.filter((a) => !a.collective);
  const words = String(me.name || '').trim().split(/\s+/);
  const family = familyKey(words[words.length - 1]), initial = fold(words[0] || '').charAt(0);
  let author = people.find((a) => a.emails.includes(user.email));
  if (!author) {
    const same = people.filter((a) => family && (familyKey(a.last) === family || familyKey(a.name).endsWith(family)));
    author = same.length > 1 ? same.find((a) => fold(a.name).charAt(0) === initial) || same[0] : same[0];
  }
  if (!author) return fail('not_author', 'Your name (' + me.name + ') is not among this paper\u2019s authors.', 404);
  const aff = author.affiliations.find((x) => x.toLowerCase().includes(user.email)) || author.affiliations.find((x) => emailsInText(x).length) || author.affiliations[0] || '';
  const affiliation = cleanAffiliation(aff);
  if (!affiliation) return fail('no_affiliation', 'PubMed gives no institute for you on this paper; try another one.', 404);
  await rest('members?id=eq.' + user.id, { method: 'PATCH', prefer: 'return=minimal', body: { affiliation } });
  return json({ affiliation, paper: paperSummary(paper) });
}

function emailsInText(s) {
  return String(s || '').match(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi) || [];
}

/** Whether this account has accepted the Terms version in force. */
async function acceptedTerms(rest, user) {
  const rows = await rest('terms_acceptances?select=version&user_id=eq.' + user.id + '&version=eq.' + encodeURIComponent(TERMS_VERSION));
  return !!(rows && rows.length);
}

/** Records that the signed-in person accepted the Terms version in force: who, which version, when, from what. */
async function acceptTerms(rest, user, input, deps, req) {
  if (String(input.version || '') !== TERMS_VERSION) return fail('terms_version', 'These terms have changed; read them again and accept', 409);
  await rest('terms_acceptances?on_conflict=user_id,version', {
    method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
    body: { user_id: user.id, email: user.email, version: TERMS_VERSION, accepted_at: nowOf(deps).toISOString(),
      client: String((req && req.headers.get('user-agent')) || '').slice(0, 300) },
  });
  return json({ accepted: true, version: TERMS_VERSION });
}

async function openInvite(rest, user, deps) {
  const rows = await rest('invites?select=*&email=eq.' + encodeURIComponent(user.email));
  const inv = rows && rows[0];
  if (!inv || inv.used) return null;
  if (nowOf(deps).getTime() - new Date(inv.created).getTime() > INVITE_DAYS * 86400000) return null;
  return inv;
}

/** The page that opens Tesseract ready to join with this address: its activation link. */
export function activationLink(env, email) {
  return (env.APP_PAGE || 'https://sourena-s.github.io/Tesseract/app/') + '#invite=' + encodeURIComponent(email);
}

async function sendInviteMail(deps, m) {
  const link = activationLink(deps.env, m.to);
  const apk = 'https://github.com/sourena-s/Tesseract/releases/latest';
  const who = m.developer ? m.from + ', the developer of Tesseract, '
    : m.paper ? m.from + ', corresponding author of\n\n  ' + m.paper.title + ' (PubMed ' + m.paper.pmid + ')\n\n'
    : m.from + ', a corresponding author at your institution (' + m.domain + '), ';
  const text = 'Dear ' + m.toName + ',\n\n' + who +
    'invites you to join Tesseract, a reference manager where researchers follow each other\u2019s new papers and share them.\n\n' +
    'To activate your account, open this link and confirm your address (' + m.to + ') with the code Tesseract emails you:\n' + link + '\n\n' +
    m.from + ' has already confirmed you. On Android you can also install the app (' + apk + ') and sign up with this address.\n\n' +
    'The invite works for ' + INVITE_DAYS + ' days. If you were not expecting it, ignore this email.\n';
  const html = '<p>Dear ' + esc(m.toName) + ',</p>' + (m.developer
    ? '<p><b>' + esc(m.from) + '</b>, the developer of Tesseract, '
    : m.paper
    ? '<p><b>' + esc(m.from) + '</b>, corresponding author of</p>' +
      '<p style="margin-left:1em"><i>' + esc(m.paper.title) + '</i><br><a href="https://pubmed.ncbi.nlm.nih.gov/' + m.paper.pmid + '/">PubMed ' + m.paper.pmid + '</a></p><p>'
    : '<p><b>' + esc(m.from) + '</b>, a corresponding author at your institution (' + esc(m.domain) + '), ') +
    'invites you to join Tesseract, a reference manager where researchers follow each other\u2019s new papers and share them.</p>' +
    '<p><a href="' + esc(link) + '" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#F3B63F;color:#1D1604;font-weight:600;text-decoration:none">Activate your account</a></p>' +
    '<p>The link opens Tesseract with your address (<b>' + esc(m.to) + '</b>) filled in; confirm it with the code Tesseract emails you. ' +
    esc(m.from) + ' has already confirmed you. On Android you can also <a href="' + esc(apk) + '">install the app</a> and sign up with this address.</p>' +
    '<p>The invite works for ' + INVITE_DAYS + ' days. If you were not expecting it, ignore this email.</p>';
  await sendMail(deps, { to: m.to, toName: m.toName, subject: m.from + ' invites you to Tesseract', text, html });
}

// ------------------------------------------------------------------ API keys kept for their owner, encrypted

/** The AES-256-GCM key from the server setting KEYS_SECRET (32 bytes, base64), or null when it is not set. */
async function keysCipher(env) {
  const raw = String(env.KEYS_SECRET || '');
  if (!raw) return null;
  let bytes;
  try { bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)); } catch (e) { return null; }
  if (bytes.length !== 32) return null;
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function b64(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))); }
function unb64(text) { return Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); }

/** Stores the keys the app sends ({ name: value }), encrypted; the user's id is bound in as associated data. */
async function saveKeys(rest, user, input, deps) {
  const key = await keysCipher(deps.env);
  if (!key) return fail('setup', 'Keeping keys is not set up on the server (KEYS_SECRET)', 503);
  const keys = input && input.keys && typeof input.keys === 'object' ? input.keys : null;
  if (!keys) return fail('keys', 'Send the keys');
  const clean = {};
  for (const [k, v] of Object.entries(keys).slice(0, 40)) {
    if (!/^[a-z0-9_]{1,40}$/.test(k) || typeof v !== 'string' || v.length > 1000) return fail('keys', 'A key name or value is not acceptable');
    if (v) clean[k] = v;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(user.id) }, key,
    new TextEncoder().encode(JSON.stringify(clean)));
  await rest('kept_keys?on_conflict=id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: { id: user.id, iv: b64(iv), data: b64(data), updated: nowOf(deps).toISOString() },
  });
  return json({ saved: Object.keys(clean).length });
}

async function getKeys(rest, user, deps) {
  const key = await keysCipher(deps.env);
  if (!key) return fail('setup', 'Keeping keys is not set up on the server (KEYS_SECRET)', 503);
  const row = (await rest('kept_keys?select=iv,data&id=eq.' + user.id))[0];
  if (!row) return json({ keys: {} });
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.iv), additionalData: new TextEncoder().encode(user.id) }, key, unb64(row.data));
    return json({ keys: JSON.parse(new TextDecoder().decode(plain)) });
  } catch (e) {
    return fail('keys', 'The kept keys could not be read', 500);
  }
}

async function deleteAccount(user, deps) {
  const res = await deps.fetch(deps.env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/admin/users/' + user.id, {
    method: 'DELETE',
    headers: { apikey: deps.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + deps.env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!res.ok) throw shown('Could not delete the account (' + res.status + ')');
  return json({ deleted: true });
}

// ------------------------------------------------------------------ a member's addresses

/**
 * A member has their institutional address (the account's sign-in address) and may add a personal one, proven with a
 * code, to sign in with too. The institutional address can change: proven with a code at the new address, then as at
 * sign-up, either it is a corresponding author's address on their PubMed papers, or a corresponding author at that
 * institution confirms them as a co-author (never with an invite).
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PROVED_DAYS = 7;   // a proven new institutional address waits this long for its check

async function memberOf(rest, id) {
  return (await rest('members?select=id,name,pmids,route,affiliation&id=eq.' + id))[0] || null;
}

async function emails(rest, user) {
  if (!(await memberOf(rest, user.id))) return fail('member', 'Join the network first', 403);
  const personal = (await rest('member_emails?select=email&id=eq.' + user.id))[0];
  const codes = await rest('email_codes?select=purpose,email,code_hash&id=eq.' + user.id);
  const open = (await rest('endorsements?select=new_email,endorser_name,endorser_email,status&status=eq.pending&user_id=eq.' + user.id)).filter((e) => e.new_email)[0];
  const code = (purpose) => codes.find((c) => c.purpose === purpose);
  const inst = code('institution');
  return json({
    institutional: user.email, personal: personal ? personal.email : null,
    personal_pending: code('personal') ? code('personal').email : null,
    institution_pending: inst ? { email: inst.email, proved: inst.code_hash === 'proved' } : null,
    change_request: open ? { email: open.new_email, endorser: open.endorser_name, endorser_email: open.endorser_email } : null,
  });
}

/** Emails a code to a personal address to add, or to a new institutional address. input: { purpose, email } */
async function sendEmailCode(rest, user, input, deps) {
  if (!(await memberOf(rest, user.id))) return fail('member', 'Join the network first', 403);
  const purpose = input.purpose === 'institution' ? 'institution' : 'personal';
  const email = String(input.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return fail('email', 'Type an email address');
  if (email === user.email) return fail('same', 'This is already your institutional address');
  if (purpose === 'institution' && freeMail(emailDomain(email))) return fail('free_mail', 'Use your institutional address, not a personal one');
  const owner = await rest('rpc/address_owner', { method: 'POST', body: { e: email } });
  if (owner && owner !== user.id) return fail('taken', 'This address belongs to another Tesseract account');
  if (owner && purpose === 'personal') return fail('same', 'This is already your personal address');

  const now = nowOf(deps);
  const where = 'email_codes?id=eq.' + user.id + '&purpose=eq.' + purpose;
  const old = (await rest(where.replace('email_codes?', 'email_codes?select=*&')))[0];
  if (old && old.code_hash !== 'proved' && now.getTime() - new Date(old.created).getTime() < 60000) return fail('wait', 'A code was just sent; wait a minute before asking for another');
  const sameDay = old && now.getTime() - new Date(old.first_sent).getTime() < 86400000;
  if (sameDay && old.sends >= MAX_CODES_PER_DAY) return fail('limit', 'You can ask for ' + MAX_CODES_PER_DAY + ' codes a day; try again tomorrow');
  const code = sixDigits();
  await rest(where, { method: 'DELETE', prefer: 'return=minimal' });
  await rest('email_codes', {
    method: 'POST', prefer: 'return=minimal',
    body: { id: user.id, purpose, email, code_hash: await sha256(user.id + ':' + purpose + ':' + code), attempts: 0,
      sends: sameDay ? old.sends + 1 : 1, first_sent: sameDay ? old.first_sent : now.toISOString(), created: now.toISOString() },
  });
  await sendMail(deps, {
    to: email, toName: email, subject: 'Your Tesseract code: ' + code,
    text: 'Your Tesseract code is ' + code + '\n\nType it in the app to confirm that ' + email + ' is yours' +
      (purpose === 'personal' ? ' (a personal address to sign in with)' : ' (your new institutional address)') + '. It works for ' + CODE_MINUTES +
      ' minutes.\nIf you did not ask for it, ignore this email.\n',
    html: '<p>Your Tesseract code is:</p><p style="font-size:24px;letter-spacing:4px"><b>' + code + '</b></p><p>Type it in the app to confirm that ' +
      esc(email) + ' is yours' + (purpose === 'personal' ? ' (a personal address to sign in with)' : ' (your new institutional address)') +
      '. It works for ' + CODE_MINUTES + ' minutes.</p><p>If you did not ask for it, ignore this email.</p>',
  });
  return json({ sent: true, email });
}

/** The code, checked: the row when right, else a Response. Each try counts before it is compared. */
async function takeEmailCode(rest, user, purpose, code, deps) {
  const now = nowOf(deps);
  const where = 'email_codes?id=eq.' + user.id + '&purpose=eq.' + purpose;
  const c = (await rest(where.replace('email_codes?', 'email_codes?select=*&')))[0];
  if (!c || c.code_hash === 'proved') return fail('no_code', 'Ask for a code first');
  if (now.getTime() - new Date(c.created).getTime() > CODE_MINUTES * 60000) return fail('code_expired', 'This code has expired; ask for a new one');
  if (c.attempts >= 5) return fail('code_attempts', 'Too many wrong codes; ask for a new one');
  const counted = await rest(where + '&attempts=eq.' + c.attempts, { method: 'PATCH', body: { attempts: c.attempts + 1 }, prefer: 'return=representation' });
  if (!counted || !counted.length) return fail('code_busy', 'Another try is under way; wait a moment and try again', 409);
  if ((await sha256(user.id + ':' + purpose + ':' + String(code || '').trim())) !== c.code_hash) return fail('code', 'That code is not right');
  const taken = await rest(where + '&code_hash=eq.' + c.code_hash, { method: 'PATCH', body: { code_hash: 'proved', attempts: 0, created: now.toISOString() }, prefer: 'return=representation' });
  if (!taken || !taken.length) return fail('no_code', 'Ask for a code first');
  return c;
}

/**
 * The code typed. A personal address is added at once. A new institutional address is proven; when it is a
 * corresponding author's address on journal papers by this member, the account's address becomes it at once;
 * otherwise a corresponding author at that institution is asked next (request_address_coauthor).
 */
async function confirmEmailCode(rest, user, input, deps) {
  const m = await memberOf(rest, user.id);
  if (!m) return fail('member', 'Join the network first', 403);
  const purpose = input.purpose === 'institution' ? 'institution' : 'personal';
  const c = await takeEmailCode(rest, user, purpose, input.code, deps);
  if (c instanceof Response) return c;
  const owner = await rest('rpc/address_owner', { method: 'POST', body: { e: c.email } });
  if (owner && owner !== user.id) return fail('taken', 'This address belongs to another Tesseract account');
  if (purpose === 'personal') {
    await rest('member_emails?id=eq.' + user.id, { method: 'DELETE', prefer: 'return=minimal' });
    await rest('member_emails', { method: 'POST', prefer: 'return=minimal', body: { id: user.id, email: c.email, verified_at: nowOf(deps).toISOString() } });
    await rest('email_codes?id=eq.' + user.id + '&purpose=eq.personal', { method: 'DELETE', prefer: 'return=minimal' });
    return json({ personal: c.email });
  }
  const matches = await papersWithEmail(deps.fetch, c.email, deps.env.NCBI_API_KEY);
  if (matches.length) {
    const id = identityFrom(matches);
    // the papers' author must be this member (the same check of names as when joining)
    if (!(nameMatches(m.name, id.name) || nameMatches(id.name, m.name))) {
      return fail('not_you', 'The papers with this address are by ' + id.name + ', not by you');
    }
    await changeAddress(rest, deps, user.id, c.email, { pmids: id.pmids, affiliation: id.affiliation, route: 'author' });
    return json({ changed: true, email: c.email, papers: matches.slice(0, 5).map((x) => paperSummary(x.paper)) });
  }
  return json({ changed: false, proved: true, email: c.email, domain: emailDomain(c.email) });
}

/**
 * A proven new institutional address that is on no paper of yours as a corresponding author's: the corresponding author
 * of a paper you published together, at the same institution, is asked to confirm you. input: { pmid, endorser_email, name }
 */
async function requestAddressCoauthor(rest, user, input, deps) {
  const m = await memberOf(rest, user.id);
  if (!m) return fail('member', 'Join the network first', 403);
  const now = nowOf(deps);
  const c = (await rest('email_codes?select=*&id=eq.' + user.id + '&purpose=eq.institution'))[0];
  if (!c || c.code_hash !== 'proved' || now.getTime() - new Date(c.created).getTime() > PROVED_DAYS * 86400000) {
    return fail('no_code', 'Confirm your new address with a code first');
  }
  const name = String(input.name || m.name).trim().replace(/\s+/g, ' ');
  const endorserEmail = String(input.endorser_email || '').trim().toLowerCase();
  const p = await findPaper(deps.fetch, String(input.pmid || ''), deps.env.NCBI_API_KEY);
  const contact = p && peerReviewed(p) && paperContacts(p).find((x) => x.email === endorserEmail);
  if (!contact) return fail('endorser', 'That corresponding author was not found on this paper');
  if (endorserEmail === c.email) return fail('self', 'This is the corresponding author\u2019s own address');
  if (!sameInstitution(emailDomain(c.email), emailDomain(endorserEmail))) {
    return fail('institution', 'Your new address must be at the corresponding author\u2019s institution (' + emailDomain(endorserEmail) + ')');
  }
  if (!p.authors.some((a) => !a.collective && a !== contact.author && nameMatches(name, a.name))) {
    return fail('not_author', 'Your name is not among this paper\u2019s authors');
  }
  const sent = await openEndorsement(rest, user, deps, {
    email: c.email, new_email: c.email, pmid: p.pmid, title: p.title, claimed_name: name, endorser_name: contact.author.name, endorser_email: endorserEmail,
  });
  return sent instanceof Response ? sent : json(sent);
}

async function removePersonalEmail(rest, user) {
  await rest('member_emails?id=eq.' + user.id, { method: 'DELETE', prefer: 'return=minimal' });
  await rest('email_codes?id=eq.' + user.id + '&purpose=eq.personal', { method: 'DELETE', prefer: 'return=minimal' });
  return json({ personal: null });
}

/** The account's sign-in address becomes the new institutional one; its papers join the member's. */
async function changeAddress(rest, deps, id, email, fields) {
  const res = await deps.fetch(deps.env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/admin/users/' + id, {
    method: 'PUT',
    headers: { apikey: deps.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + deps.env.SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!res.ok) throw shown('Your address could not be changed (' + res.status + ')');
  const m = await memberOf(rest, id);
  const pmids = Array.from(new Set([...((m && m.pmids) || []), ...(fields.pmids || [])].map(Number))).slice(0, 100);
  const patch = { email_domain: emailDomain(email), pmids };
  if (fields.affiliation) patch.affiliation = fields.affiliation;
  if (fields.route === 'author') patch.route = 'author';
  if (fields.endorsed_by && m && m.route !== 'author') patch.endorsed_by = fields.endorsed_by;
  await rest('members?id=eq.' + id, { method: 'PATCH', prefer: 'return=minimal', body: patch });
  await rest('email_codes?id=eq.' + id + '&purpose=eq.institution', { method: 'DELETE', prefer: 'return=minimal' });
  await rest('member_emails?id=eq.' + id + '&email=eq.' + encodeURIComponent(email), { method: 'DELETE', prefer: 'return=minimal' });
}

/**
 * Signing in with a personal address: which account it is, told only to someone who has its password (checked against
 * the account's own address, and the session made for the check ended at once). input: { email, password }
 */
const SIGN_IN_TRIES_PER_HOUR = 10;
async function signInAddress(rest, input, deps) {
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  if (!EMAIL_RE.test(email) || !password) return fail('input', 'Type your email address and password');
  // passwords tried for one address: at most SIGN_IN_TRIES_PER_HOUR an hour from anywhere, so the account's password
  // cannot be guessed here from many connections; counted for every address alike, so the limit says nothing about
  // which addresses belong to an account
  const now = nowOf(deps), who = 'sign_in:' + email;
  const tries = await rest('lookup_hits?select=at&ip=eq.' + encodeURIComponent(who) + '&at=gt.' + encodeURIComponent(new Date(now.getTime() - 3600000).toISOString()));
  if (tries && tries.length >= SIGN_IN_TRIES_PER_HOUR) return fail('limit', 'Too many tries for this address; try again in an hour, or sign in with your institutional address', 429);
  await rest('lookup_hits', { method: 'POST', prefer: 'return=minimal', body: { ip: who, at: now.toISOString() } });
  const row = (await rest('member_emails?select=id&email=eq.' + encodeURIComponent(email)))[0];
  if (!row) return json({ email: null });
  const base = deps.env.SUPABASE_URL.replace(/\/$/, '');
  const service = deps.env.SUPABASE_SERVICE_ROLE_KEY;
  const ures = await deps.fetch(base + '/auth/v1/admin/users/' + row.id, { headers: { apikey: service, Authorization: 'Bearer ' + service } });
  if (!ures.ok) return json({ email: null });
  const primary = String((await ures.json()).email || '').toLowerCase();
  if (!primary) return json({ email: null });
  const anon = deps.env.SUPABASE_ANON_KEY || service;
  const tok = await deps.fetch(base + '/auth/v1/token?grant_type=password', {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: primary, password }),
  });
  if (!tok.ok) return json({ email: null });
  const session = await tok.json().catch(() => ({}));
  if (session && session.access_token) {
    await deps.fetch(base + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: anon, Authorization: 'Bearer ' + session.access_token } }).catch(() => null);
  }
  return json({ email: primary });
}

// ------------------------------------------------------------------ the endorsement page's function

export async function endorse(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const rest = db(deps);
  let token, decision;
  if (req.method === 'GET') {
    token = new URL(req.url).searchParams.get('t');
  } else if (req.method === 'POST') {
    let body;
    try {
      body = await req.json();
      token = body.t;
      decision = body.decision;
    } catch (e) {
      return fail('input', 'Send a JSON body');
    }
    if (body && typeof body.action === 'string') return lookup(body, deps, req);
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
    // the answer is recorded first, and only while the request is still open: a second click changes nothing
    const answer = decision === 'approve' ? 'approved' : 'declined';
    const won = await rest('endorsements?status=eq.pending&id=eq.' + e.id, { method: 'PATCH', body: { status: answer, decided: now.toISOString() }, prefer: 'return=representation' });
    if (!won || !won.length) return fail('closed', 'This request was already answered', 409);
    state = answer;
    if (decision === 'approve' && e.new_email) {
      // a member's new institutional address, confirmed by a corresponding author there: the account's address becomes it
      const owner = await rest('rpc/address_owner', { method: 'POST', body: { e: e.new_email } });
      if (!owner || owner === e.user_id) await changeAddress(rest, deps, e.user_id, e.new_email, { pmids: [e.pmid], endorsed_by: e.endorser_name });
    } else if (decision === 'approve') {
      const existing = await rest('members?select=id,route&id=eq.' + e.user_id);
      if (!existing.length) {
        await rest('members?on_conflict=id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
          body: memberRow({ id: e.user_id, email: e.user_email }, { name: e.claimed_name, route: 'endorsed', pmids: [e.pmid], endorsed_by: e.endorser_name }),
        });
      }
    }
    return json(view());
  } catch (err) {
    return serverError(err);
  }
}

/**
 * Before sign-up, no sign-in: what PubMed already says, to choose from. author_papers { email }: the journal papers
 * with that address as a contact author's. paper_contacts { query: PMID, DOI or PubMed link }: a paper, its authors
 * and its contact authors.
 */
const LOOKUPS_PER_HOUR = 40;
const CACHE_HOURS = 24;

/**
 * The caller's address as the platform passes it on. Cloudflare's cf-connecting-ip first: it is set at the edge and
 * cannot be chosen by the caller, while the first hop of x-forwarded-for is whatever the caller sent (so a limit keyed
 * on it alone could be dodged by sending a new one each time).
 */
function callerOf(req) {
  const h = (name) => String((req && req.headers.get(name)) || '').trim();
  return h('cf-connecting-ip') || h('x-real-ip') || h('x-forwarded-for').split(',')[0].trim() || 'unknown';
}

/** At most LOOKUPS_PER_HOUR lookups an hour from one address: a Response when over, else null. */
async function overLimit(rest, deps, who) {
  const now = nowOf(deps);
  const hourAgo = new Date(now.getTime() - 3600000).toISOString();
  const hits = await rest('lookup_hits?select=at&ip=eq.' + encodeURIComponent(who) + '&at=gt.' + encodeURIComponent(hourAgo));
  if (hits && hits.length >= LOOKUPS_PER_HOUR) return fail('limit', 'Too many lookups from this connection; try again in an hour', 429);
  await rest('lookup_hits', { method: 'POST', prefer: 'return=minimal', body: { ip: who, at: now.toISOString() } });
  // now and then, forget hits older than a day
  if (Math.random() < 0.02) await rest('lookup_hits?at=lt.' + encodeURIComponent(new Date(now.getTime() - 86400000).toISOString()), { method: 'DELETE', prefer: 'return=minimal' });
  return null;
}

/** A lookup answer kept for CACHE_HOURS, so the same question does not go to PubMed again. */
async function cached(rest, deps, key, make) {
  const now = nowOf(deps);
  try {
    const row = (await rest('lookup_cache?select=data,at&key=eq.' + encodeURIComponent(key)))[0];
    if (row && now.getTime() - new Date(row.at).getTime() < CACHE_HOURS * 3600000) return row.data;
  } catch (e) { /* no cache: ask PubMed */ }
  const data = await make();
  try {
    await rest('lookup_cache?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key, data, at: now.toISOString() } });
  } catch (e) { /* kept next time */ }
  return data;
}

async function lookup(input, deps, req) {
  const rest = db(deps);
  try {
    const refused = await overLimit(rest, deps, callerOf(req));
    if (refused) return refused;
    if (input.action === 'sign_in_address') return await signInAddress(rest, input, deps);
    if (input.action === 'author_papers') {
      const email = String(input.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail('email', 'Type your email address');
      const papers = await cached(rest, deps, 'author_papers:' + email, async () => (await papersWithEmail(deps.fetch, email, deps.env.NCBI_API_KEY))
        .filter((m) => paperContacts(m.paper).some((c) => c.email === email)).slice(0, 25)
        .map((m) => ({ ...paperSummary(m.paper), name: m.author.name })));
      return json({ email, free_mail: freeMail(emailDomain(email)), papers });
    }
    if (input.action === 'paper_contacts') {
      let q = String(input.query || '').trim();
      const pm = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d{1,9})/i.exec(q) || /^pmid:?\s*(\d{1,9})$/i.exec(q);
      if (pm) q = pm[1];
      if (!/^\d{1,9}$/.test(q) && !/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\//i.test(q)) return fail('query', 'Paste the paper\u2019s PubMed link, PMID or DOI');
      const answer = await cached(rest, deps, 'paper_contacts:' + q.toLowerCase(), async () => {
        const p = await findPaper(deps.fetch, q, deps.env.NCBI_API_KEY);
        if (!p) return { error: 'not_found' };
        if (!peerReviewed(p)) return { error: 'not_journal' };
        return { paper: paperSummary(p), authors: p.authors.filter((a) => !a.collective).map((a) => a.name),
          contacts: paperContacts(p).map((c) => ({ name: c.author.name, email: c.email })) };
      });
      if (answer.error === 'not_found') return fail('not_found', 'No PubMed paper with that PMID or DOI');
      if (answer.error === 'not_journal') return fail('not_journal', 'This record is not a peer-reviewed journal paper');
      return json(answer);
    }
    return fail('action', 'Unknown action');
  } catch (err) {
    return serverError(err);
  }
}

export { cleanAffiliation };

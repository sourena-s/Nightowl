// Tests the membership server logic with fake PubMed, Europe PMC, Supabase and Brevo services.
// Run: node supabase/tests/functions.test.mjs
import assert from 'node:assert/strict';
import { app, endorse, sha256, endorseLink, ENDORSE_DAYS, signInMethods, developer, TERMS_VERSION } from '../functions/_shared/core.mjs';
import {
  parsePubmedXml, emailsIn, cleanAffiliation, sameInstitution, freeMail, identityFrom, maskEmail, fold, paperContacts,
} from '../functions/_shared/pubmed.mjs';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
  } catch (e) {
    console.error('FAIL ' + name);
    throw e;
  }
}

// ------------------------------------------------------------------ fixtures

const author = (last, fore, affs) => `<Author ValidYN="Y"><LastName>${last}</LastName><ForeName>${fore}</ForeName>` +
  affs.map((a) => `<AffiliationInfo><Affiliation>${a}</Affiliation></AffiliationInfo>`).join('') + '</Author>';
const article = (pmid, title, year, types, authors) => `<PubmedArticle><MedlineCitation Status="MEDLINE" Owner="NLM"><PMID Version="1">${pmid}</PMID>
<Article PubModel="Print"><Journal><JournalIssue><PubDate><Year>${year}</Year></PubDate></JournalIssue><Title>Brain Research</Title></Journal>
<ArticleTitle>${title}</ArticleTitle><AuthorList CompleteYN="Y">${authors.join('')}</AuthorList>
<PublicationTypeList>${types.map((t) => `<PublicationType UI="D0">${t}</PublicationType>`).join('')}</PublicationTypeList></Article></MedlineCitation></PubmedArticle>`;

const PAPERS = {
  111: article(111, 'Microglia in M&#xfc;ller cells &amp; ageing.', 2024, ['Journal Article'], [
    author('de Vries', 'Bob', ['Department of Neurology, Erasmus MC, Rotterdam, the Netherlands.']),
    author('M&#xfc;ller', 'Ann', ['Department of Neurology, Erasmus MC, Rotterdam, the Netherlands. Electronic address: a.muller@erasmusmc.nl.']),
    '<Author><CollectiveName>Brain Consortium</CollectiveName></Author>',
  ]),
  222: article(222, 'Older work', 2019, ['Journal Article', 'Review'], [
    author('Muller', 'A', ['Erasmus MC, Rotterdam. a.muller@erasmusmc.nl']),
  ]),
  333: article(333, 'A preprint', 2025, ['Preprint'], [
    author('M&#xfc;ller', 'Ann', ['Erasmus MC. a.muller@erasmusmc.nl']),
  ]),
  444: article(444, 'Gmail paper', 2023, ['Journal Article'], [
    author('Smith', 'Sam', ['Somewhere']),
    author('Jones', 'Jo', ['Somewhere. Electronic address: jo.jones@gmail.com.']),
  ]),
};
const pubmedXml = (ids) => '<?xml version="1.0"?><PubmedArticleSet>' + ids.map((i) => PAPERS[i] || '').join('') + '</PubmedArticleSet>';

// ------------------------------------------------------------------ fake services

function services(opts = {}) {
  const tables = { members: [], blocks: [], follows: [], backups: [], endorsements: [], address_codes: [], invites: [], kept_keys: [], lookup_hits: [], lookup_cache: [],
    member_emails: [], email_codes: [],
    // the people in these tests have accepted the terms (one test takes it back)
    terms_acceptances: ['u-ann', 'u-bd', 'u-bob', 'u-dev', 'u-gm', 'u-late', 'u-new', 'u-p1', 'u-x'].map((id) => ({ user_id: id, version: TERMS_VERSION })) };
  const users = { 'tok-ann': { id: 'u-ann', email: 'A.Muller@erasmusmc.nl', email_confirmed_at: 'x' },
    'tok-bob': { id: 'u-bob', email: 'bob@erasmusmc.nl', email_confirmed_at: 'x' },
    'tok-gm': { id: 'u-gm', email: 'sam@gmail.com', email_confirmed_at: 'x' },
    'tok-new': { id: 'u-new', email: 'new@erasmusmc.nl' } };
  const mails = [];
  const calls = [];
  const deleted = [];
  const changed = [];
  const loggedOut = [];
  const passwords = { 'u-ann': 'secret-pw' };
  const pilots = [];

  function filters(q) {
    const out = [];
    for (const [k, v] of q) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      const m = /^(eq|gt|lt)\.(.*)$/.exec(v);
      out.push([k, m[1], m[2]]);
    }
    return (row) => out.every(([k, op, v]) => (op === 'eq' ? String(row[k]) === v : op === 'gt' ? String(row[k]) > v : String(row[k]) < v));
  }

  async function fetch(url, init = {}) {
    calls.push(url);
    const u = new URL(url);
    const method = init.method || 'GET';
    const res = (status, body, type = 'application/json') => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': type } });
    if (u.host === 'eutils.ncbi.nlm.nih.gov') {
      if (opts.pubmedDown) return res(503, 'down');
      if (u.pathname.endsWith('esearch.fcgi')) {
        const term = u.searchParams.get('term');
        let ids = [];
        if (term.includes('a.muller@erasmusmc.nl')) ids = ['111', '222'];
        if (term.includes('[aid]') && term.includes('10.1000/abc')) ids = ['111'];
        if (term.includes('[au]') && /m(u|\u00fc)ller/i.test(term)) ids = ['111', '222', '333'];
        return res(200, { esearchresult: { idlist: ids } });
      }
      return res(200, pubmedXml(u.searchParams.get('id').split(',')), 'text/xml');
    }
    if (u.host === 'www.ebi.ac.uk') {
      const q = u.searchParams.get('query');
      const result = q.includes('bob@erasmusmc.nl') ? [] : q.includes('late@erasmusmc.nl') ? [{
        pmid: '555', title: 'Found by Europe PMC', pubYear: '2022', pubTypeList: { pubType: ['research-article', 'Journal Article'] },
        journalInfo: { journal: { title: 'Glia' } },
        authorList: { author: [{ firstName: 'Lee', lastName: 'Late', authorAffiliationDetailsList: { authorAffiliation: [{ affiliation: 'Erasmus MC. late@erasmusmc.nl' }] } }] },
      }] : [];
      return res(200, { resultList: { result } });
    }
    if (u.pathname === '/auth/v1/user') {
      const tok = (init.headers.Authorization || '').replace('Bearer ', '');
      return users[tok] ? res(200, users[tok]) : res(401, { msg: 'bad' });
    }
    if (u.pathname === '/auth/v1/admin/generate_link') {
      assert.equal(init.headers.Authorization, 'Bearer service-key');
      const b = JSON.parse(init.body);
      if (!pilots.includes(b.email)) return res(404, { msg: 'User not found' });
      return res(200, { email_otp: '424242', action_link: 'x' });
    }
    if (u.pathname === '/auth/v1/admin/users' && method === 'POST') {
      pilots.push(JSON.parse(init.body).email);
      return res(200, {});
    }
    if (u.pathname.startsWith('/auth/v1/admin/users/')) {
      assert.equal(init.headers.Authorization, 'Bearer service-key');
      const id = u.pathname.split('/').pop();
      const acct = Object.values(users).find((x) => x.id === id);
      if (method === 'GET') return acct ? res(200, acct) : res(404, {});
      if (method === 'PUT') { const b = JSON.parse(init.body); if (acct) acct.email = b.email; changed.push([id, b.email, b.email_confirm]); return res(200, acct || {}); }
      deleted.push(id);
      return res(200, {});
    }
    if (u.pathname === '/auth/v1/token') {
      const b = JSON.parse(init.body);
      const acct = Object.values(users).find((x) => x.email.toLowerCase() === b.email);
      if (!acct || passwords[acct.id] !== b.password) return res(400, { error: 'invalid_grant' });
      return res(200, { access_token: 'session-' + acct.id, refresh_token: 'r' });
    }
    if (u.pathname === '/auth/v1/logout') { loggedOut.push(init.headers.Authorization); return new Response(null, { status: 204 }); }
    if (u.pathname === '/rest/v1/rpc/address_owner') {
      const e = JSON.parse(init.body).e.toLowerCase();
      const acct = Object.values(users).find((x) => x.email.toLowerCase() === e);
      const alias = tables.member_emails.find((x) => x.email === e);
      return res(200, JSON.stringify(acct ? acct.id : alias ? alias.id : null));
    }
    if (u.host === 'api.brevo.com') {
      if (opts.mailDown) return res(500, {});
      mails.push(JSON.parse(init.body));
      return res(201, { messageId: 'm1' });
    }
    if (u.pathname.startsWith('/rest/v1/')) {
      assert.equal(init.headers.Authorization, 'Bearer service-key');
      const table = tables[u.pathname.slice(9)];
      const match = filters(u.searchParams);
      if (method === 'GET') {
        let rows = table.filter(match);
        if (u.searchParams.get('order') === 'created.desc') rows = rows.slice().sort((a, b) => (a.created < b.created ? 1 : -1));
        if (u.searchParams.get('limit')) rows = rows.slice(0, Number(u.searchParams.get('limit')));
        return res(200, rows);
      }
      if (method === 'POST') {
        const row = JSON.parse(init.body);
        const key = u.searchParams.get('on_conflict') || 'id';
        const i = row[key] ? table.findIndex((r) => r[key] === row[key]) : -1;
        if (i >= 0) table[i] = { ...table[i], ...row };
        else table.push({ status: 'pending', id: row.id || 'e' + table.length, ...row });
        return res(201, '');
      }
      if (method === 'PATCH') {
        const patch = JSON.parse(init.body);
        const hit = table.filter(match);
        hit.forEach((r) => Object.assign(r, patch));
        if (/return=representation/.test(init.headers.Prefer || '')) return res(200, hit);
        return new Response(null, { status: 204 });
      }
      if (method === 'DELETE') {
        const keep = table.filter((r) => !match(r));
        table.length = 0; keep.forEach((r) => table.push(r));
        return new Response(null, { status: 204 });
      }
    }
    return res(404, 'unexpected ' + url);
  }
  let clock = new Date('2026-12-03T10:00:00Z');
  const env = { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key', SUPABASE_ANON_KEY: 'anon',
    BREVO_API_KEY: 'brevo', MAIL_FROM: 'tesseract@example.org' };
  return { deps: { fetch, env, now: () => clock }, tables, mails, calls, deleted, changed, loggedOut, users, setClock: (d) => { clock = d; } };
}

const call = (s, token, body) => app(new Request('https://x/functions/v1/tesseract', {
  method: 'POST', headers: token ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } : {}, body: JSON.stringify(body),
}), s.deps).then(async (r) => ({ status: r.status, body: await r.json() }));

const page = (s, init, query) => endorse(new Request('https://x/functions/v1/endorse' + (query || ''), init), s.deps)
  .then(async (r) => ({ status: r.status, body: await r.json(), cors: r.headers.get('Access-Control-Allow-Origin') }));

// ------------------------------------------------------------------ parsing helpers

await test('parse PubMed XML', () => {
  const p = parsePubmedXml(pubmedXml([111]))[0];
  assert.equal(p.pmid, 111);
  assert.equal(p.title, 'Microglia in Müller cells & ageing');
  assert.equal(p.year, 2024);
  assert.equal(p.journal, 'Brain Research');
  assert.deepEqual(p.types, ['Journal Article']);
  assert.equal(p.authors.length, 3);
  assert.equal(p.authors[1].name, 'Ann Müller');
  assert.deepEqual(p.authors[1].emails, ['a.muller@erasmusmc.nl']);
  assert.equal(p.authors[2].collective, true);
  assert.equal(p.authors[2].name, 'Brain Consortium');
});

await test('email and domain helpers', () => {
  assert.deepEqual(emailsIn('x. Electronic address: J.Smith@Uni.NL.'), ['j.smith@uni.nl']);
  assert.equal(cleanAffiliation('Dept X, Erasmus MC, Rotterdam. Electronic address: a@b.nl.'), 'Dept X, Erasmus MC, Rotterdam');
  assert.ok(sameInstitution('erasmusmc.nl', 'erasmusmc.nl'));
  assert.ok(sameInstitution('mail.erasmusmc.nl', 'erasmusmc.nl'));
  assert.ok(!sameInstitution('uva.nl', 'vu.nl'));
  assert.ok(!sameInstitution('notuva.nl', 'uva.nl'));
  assert.ok(!sameInstitution('gmail.com', 'gmail.com'), 'free mail never counts as an institution');
  assert.ok(freeMail('outlook.com') && freeMail('yahoo.co.uk') && freeMail('web.de') && !freeMail('erasmusmc.nl'));
  assert.equal(maskEmail('a.muller@erasmusmc.nl'), 'a***@erasmusmc.nl');
  assert.equal(fold('Ann  Müller'), 'ann muller');
});

await test('identity: most common name, newest affiliation', () => {
  const m = (pmid, name, year, aff) => ({ paper: { pmid, year }, author: { name, affiliations: [aff] } });
  const id = identityFrom([m(3, 'Ann Müller', 2025, 'New place. a@b.nl'), m(2, 'A Muller', 2020, 'Old'), m(1, 'Ann Müller', 2019, 'Old')]);
  assert.equal(id.name, 'Ann Müller');
  assert.equal(id.affiliation, 'New place');
  assert.deepEqual(id.pmids, [3, 2, 1]);
});

// ------------------------------------------------------------------ the app's function

await test('requires sign-in with a confirmed email', async () => {
  const s = services();
  assert.equal((await call(s, null, { action: 'status' })).status, 401);
  assert.equal((await call(s, 'tok-new', { action: 'status' })).status, 401, 'unconfirmed email');
});

await test('corresponding author is verified from PubMed', async () => {
  const s = services();
  const r = await call(s, 'tok-ann', { action: 'check_author' });
  assert.equal(r.body.found, true);
  assert.equal(r.body.member.name, 'Ann Müller');
  assert.equal(r.body.member.affiliation, 'Department of Neurology, Erasmus MC, Rotterdam, the Netherlands');
  assert.deepEqual(r.body.member.pmids, [111, 222]);
  const row = s.tables.members[0];
  assert.equal(row.id, 'u-ann');
  assert.equal(row.route, 'author');
  assert.equal(row.name_key, 'ann muller');
  assert.equal(row.email_domain, 'erasmusmc.nl');
  assert.ok(!JSON.stringify(row).includes('@'), 'no email address stored in members');
  const st = await call(s, 'tok-ann', { action: 'status' });
  assert.equal(st.body.member.route, 'author');
  assert.equal(st.body.email, 'a.muller@erasmusmc.nl');
});

await test('preprints do not verify; Europe PMC is the fallback', async () => {
  const s = services();
  s.deps.fetch = ((f) => async (url, init) => f(url, init))(s.deps.fetch);
  const r = await call(s, 'tok-bob', { action: 'check_author' });
  assert.equal(r.body.found, false);
  assert.equal(r.body.domain, 'erasmusmc.nl');
  assert.equal(s.tables.members.length, 0);
  assert.ok(s.calls.some((c) => c.includes('europepmc')), 'asked Europe PMC after PubMed found nothing');
});

await test('TEST_MEMBERS addresses join without the PubMed check', async () => {
  const s = services();
  s.deps.env.TEST_MEMBERS = ' Other@Example.org , SAM@gmail.com';
  const r = await call(s, 'tok-gm', { action: 'check_author' });
  assert.equal(r.body.found, true);
  assert.equal(r.body.member.name, 'Sam');
  assert.equal(s.tables.members[0].id, 'u-gm');
  assert.equal(s.tables.members[0].email_domain, 'gmail.com');
  assert.ok(!s.calls.some((c) => /ncbi|europepmc/.test(c)), 'no PubMed lookup for a test member');
  delete s.deps.env.TEST_MEMBERS;
  const s2 = services();
  assert.equal((await call(s2, 'tok-gm', { action: 'check_author' })).body.found, false);
});

await test('Europe PMC alone can verify when PubMed is down', async () => {
  const s = services({ pubmedDown: true });
  const users = { id: 'u-late', email: 'late@erasmusmc.nl', email_confirmed_at: 'x' };
  const inner = s.deps.fetch;
  s.deps.fetch = (url, init) => (url.endsWith('/auth/v1/user') ? Promise.resolve(new Response(JSON.stringify(users))) : inner(url, init));
  const r = await call(s, 'tok-late', { action: 'check_author' });
  assert.equal(r.body.found, true);
  assert.equal(r.body.member.name, 'Lee Late');
  assert.deepEqual(r.body.member.pmids, [555]);
});

await test('contact authors: any position, several per paper, email given to the matching name', () => {
  const p = parsePubmedXml('<PubmedArticleSet>' + article(777, 'Shared', 2024, ['Journal Article'], [
    author('Ito', 'Ken', ['Uni. Electronic address: k.ito@uni.nl; m.berg@uni.nl']),
    author('Berg', 'Mia', ['Uni']),
    author('Cole', 'Al', ['Uni. al.cole@gmail.com']),
  ]) + '</PubmedArticleSet>')[0];
  assert.deepEqual(paperContacts(p).map((c) => [c.author.name, c.email]), [['Ken Ito', 'k.ito@uni.nl'], ['Mia Berg', 'm.berg@uni.nl']],
    'Berg gets her address though it sits in Ito’s affiliation; free mail is left out');
});

await test('find endorsers by paper or by name', async () => {
  const s = services();
  const byDoi = await call(s, 'tok-bob', { action: 'find_endorsers', query: 'https://doi.org/10.1000/abc' });
  assert.equal(byDoi.body.by, 'paper');
  assert.deepEqual(byDoi.body.endorsers.map((e) => [e.name, e.email, e.domain, e.paper.pmid]), [['Ann Müller', 'a.muller@erasmusmc.nl', 'erasmusmc.nl', 111]]);
  assert.equal(byDoi.body.endorsers[0].affiliation, 'Department of Neurology, Erasmus MC, Rotterdam, the Netherlands');
  assert.equal((await call(s, 'tok-bob', { action: 'find_endorsers', query: '333' })).body.error, 'not_journal');
  assert.equal((await call(s, 'tok-bob', { action: 'find_endorsers', query: '999' })).body.error, 'not_found');
  assert.equal((await call(s, 'tok-bob', { action: 'find_endorsers', query: 'x' })).body.error, 'query');
  const byName = await call(s, 'tok-gm', { action: 'find_endorsers', query: 'Muller' });
  assert.equal(byName.body.by, 'name');
  assert.deepEqual(byName.body.endorsers.map((e) => [e.email, e.paper.pmid]), [['a.muller@erasmusmc.nl', 111], ['a.muller@erasmusmc.nl', 222]],
    'each of their recent journal papers, newest first; the preprint is left out');
  assert.equal((await call(s, 'tok-ann', { action: 'find_endorsers', query: '111' })).body.endorsers.length, 0, 'not yourself');
});

const ASK = { action: 'send_address_code', endorser_email: 'a.muller@erasmusmc.nl', pmid: 111, name: 'Bob de Vries', local: 'bob' };
const codeOf = (s) => /code: (\d{6})/.exec(s.mails[s.mails.length - 1].subject)[1];

/** Sends a code, then the endorsement request with it; returns the approve/decline token from the endorser's email. */
async function requested(s, tok = 'tok-bob', ask = ASK) {
  s.setClock(new Date(s.deps.now().getTime() + 120000));
  const r = await call(s, tok, ask);
  assert.equal(r.body.sent, true, JSON.stringify(r.body));
  const q = await call(s, tok, { action: 'request_endorsement', code: codeOf(s) });
  assert.equal(q.body.sent, true, JSON.stringify(q.body));
  return /[?&]t=([A-Za-z0-9_-]+)/.exec(s.mails[s.mails.length - 1].textContent)[1];
}

await test('address code: checks, domain fixed to the endorser, emailed to that address', async () => {
  const s = services();
  assert.equal((await call(s, 'tok-bob', { ...ASK, name: 'B' })).body.error, 'name');
  assert.equal((await call(s, 'tok-bob', { ...ASK, local: 'bob@evil.com' })).body.error, 'local');
  assert.equal((await call(s, 'tok-bob', { ...ASK, endorser_email: 'x@erasmusmc.nl' })).body.error, 'endorser');
  assert.equal((await call(s, 'tok-bob', { ...ASK, pmid: 333 })).body.error, 'endorser', 'not on a preprint');
  assert.equal((await call(s, 'tok-bob', { ...ASK, local: 'a.muller' })).body.error, 'self');
  assert.equal((await call(s, 'tok-bob', { ...ASK, name: 'Carl Stranger' })).body.error, 'not_author', 'only the paper\u2019s other authors can ask');
  assert.equal((await call(s, 'tok-bob', { ...ASK, name: 'Ann Müller' })).body.error, 'not_author', 'not as the corresponding author');
  const r = await call(s, 'tok-gm', { ...ASK, local: 'Sam.Smith' });
  assert.deepEqual(r.body, { sent: true, email: 'sam.smith@erasmusmc.nl' }, 'a free-mail user proves an address at the endorser’s domain');
  const mail = s.mails[0];
  assert.deepEqual(mail.to, [{ email: 'sam.smith@erasmusmc.nl', name: 'Bob de Vries' }]);
  const code = codeOf(s);
  assert.match(mail.textContent, new RegExp(code));
  const row = s.tables.address_codes[0];
  assert.equal(row.id, 'u-gm');
  assert.ok(!JSON.stringify(row).includes(code), 'only the hash is stored');
  assert.equal((await call(s, 'tok-gm', { ...ASK, local: 'sam' })).body.error, 'wait', 'one code a minute');
});

await test('the endorser gets a clear request naming the person, the evidence paper and the address', async () => {
  const s = services();
  assert.equal((await call(s, 'tok-bob', { action: 'request_endorsement', code: '123456' })).body.error, 'no_code');
  await call(s, 'tok-bob', ASK);
  const good = codeOf(s);
  const bad = good === '000000' ? '111111' : '000000';
  assert.equal((await call(s, 'tok-bob', { action: 'request_endorsement', code: bad })).body.error, 'code');
  assert.equal(s.tables.address_codes[0].attempts, 1);
  const r = await call(s, 'tok-bob', { action: 'request_endorsement', code: good });
  assert.deepEqual(r.body, { sent: true, endorser: 'Ann Müller', endorser_email: 'a.muller@erasmusmc.nl', paper: { pmid: 111, title: 'Microglia in Müller cells & ageing' }, hours: 48 });
  const mail = s.mails[s.mails.length - 1];
  assert.deepEqual(mail.to, [{ email: 'a.muller@erasmusmc.nl', name: 'Ann Müller' }]);
  assert.equal(mail.subject, 'Bob de Vries asks you to confirm they are a co-author');
  assert.match(mail.textContent, /Bob de Vries has requested you approve their status as a co-author of the manuscript/);
  assert.match(mail.textContent, /Microglia in Müller cells & ageing \(PubMed 111/);
  assert.match(mail.textContent, /They have mentioned bob@erasmusmc\.nl as their correct institutional email/);
  assert.match(mail.textContent, /If you would like to endorse their co-author status, please simply follow this link/);
  assert.match(mail.textContent, /https:\/\/sourena-s\.github\.io\/Tesseract\/endorse\.html\?p=abcdefghijklmnopqrst&t=/);
  const token = /[?&]t=([A-Za-z0-9_-]+)/.exec(mail.textContent)[1];
  const e = s.tables.endorsements[0];
  assert.equal(e.token_hash, await sha256(token), 'only the hash is stored');
  assert.equal(e.user_email, 'bob@erasmusmc.nl');
  assert.equal(e.claimed_name, 'Bob de Vries');
  assert.equal((await call(s, 'tok-bob', { action: 'request_endorsement', code: good })).body.error, 'no_code', 'a code works once');
  const st = await call(s, 'tok-bob', { action: 'status' });
  assert.equal(st.body.endorsement.status, 'pending');
  assert.equal(st.body.endorsement.endorser_email, 'a.muller@erasmusmc.nl');
  assert.equal(st.body.member, null);
});

await test('codes expire and lock after wrong tries', async () => {
  const s = services();
  await call(s, 'tok-bob', ASK);
  const good = codeOf(s);
  s.setClock(new Date(s.deps.now().getTime() + 31 * 60000));
  assert.equal((await call(s, 'tok-bob', { action: 'request_endorsement', code: good })).body.error, 'code_expired');
  await call(s, 'tok-bob', ASK);
  for (let i = 0; i < 5; i++) await call(s, 'tok-bob', { action: 'request_endorsement', code: 'nope' });
  assert.equal((await call(s, 'tok-bob', { action: 'request_endorsement', code: codeOf(s) })).body.error, 'code_attempts');
});

await test('new request replaces the open one; daily limit', async () => {
  const s = services();
  await requested(s);
  await requested(s);
  assert.deepEqual(s.tables.endorsements.map((e) => e.status), ['expired', 'pending']);
  await requested(s);
  s.setClock(new Date(s.deps.now().getTime() + 120000));
  await call(s, 'tok-bob', ASK);
  const r = await call(s, 'tok-bob', { action: 'request_endorsement', code: codeOf(s) });
  assert.equal(r.body.error, 'limit');
});

await test('no email sent when mail is not configured or fails', async () => {
  const s = services({ mailDown: true });
  const r = await call(s, 'tok-bob', ASK);
  assert.equal(r.status, 502);
  assert.match(r.body.message, /could not be sent/);
});

await test('members cannot ask for endorsement', async () => {
  const s = services();
  await call(s, 'tok-ann', { action: 'check_author' });
  assert.equal((await call(s, 'tok-ann', ASK)).body.error, 'member');
  assert.equal((await call(s, 'tok-ann', { action: 'request_endorsement', code: '123456' })).body.error, 'member');
});

await test('delete account', async () => {
  const s = services();
  const r = await call(s, 'tok-bob', { action: 'delete_account' });
  assert.equal(r.body.deleted, true);
  assert.deepEqual(s.deleted, ['u-bob']);
});

await test('endorser sees the request and approves', async () => {
  const s = services();
  const t = await requested(s);
  const v = await page(s, { method: 'GET' }, '?t=' + t);
  assert.equal(v.cors, '*');
  assert.deepEqual(v.body, { status: 'pending', name: 'Bob de Vries', email: 'bob@erasmusmc.nl', endorser: 'Ann Müller', paper: { pmid: 111, title: 'Microglia in Müller cells & ageing' } });
  const a = await page(s, { method: 'POST', body: JSON.stringify({ t, decision: 'approve' }) });
  assert.equal(a.body.status, 'approved');
  const m = s.tables.members[0];
  assert.equal(m.id, 'u-bob');
  assert.equal(m.route, 'endorsed');
  assert.equal(m.name, 'Bob de Vries');
  assert.equal(m.endorsed_by, 'Ann Müller');
  assert.deepEqual(m.pmids, [111]);
  const again = await page(s, { method: 'POST', body: JSON.stringify({ t, decision: 'decline' }) });
  assert.equal(again.status, 409, 'cannot answer twice');
  assert.equal((await call(s, 'tok-bob', { action: 'status' })).body.member.route, 'endorsed');
});

await test('decline creates no member; links expire; bad tokens refused', async () => {
  const s = services();
  const t = await requested(s);
  assert.equal((await page(s, { method: 'POST', body: JSON.stringify({ t, decision: 'maybe' }) })).body.error, 'decision');
  assert.equal((await page(s, { method: 'POST', body: JSON.stringify({ t, decision: 'decline' }) })).body.status, 'declined');
  assert.equal(s.tables.members.length, 0);

  const t2 = await requested(s);
  s.setClock(new Date(Date.now() + (ENDORSE_DAYS + 1) * 86400000 + 86400000 * 400));
  const late = await page(s, { method: 'POST', body: JSON.stringify({ t: t2, decision: 'approve' }) });
  assert.equal(late.status, 409);
  assert.match(late.body.message, /expired/);
  assert.equal(s.tables.members.length, 0);

  assert.equal((await page(s, { method: 'GET' }, '?t=short')).status, 404);
  assert.equal((await page(s, { method: 'GET' }, '?t=' + 'x'.repeat(43))).status, 404);
});

await test('a corresponding author invites co-authors at their own domain; signing in with that address joins', async () => {
  const s = services();
  assert.equal((await call(s, 'tok-ann', { action: 'my_papers' })).body.error, 'not_corresponding', 'members only');
  await call(s, 'tok-ann', { action: 'check_author' });
  const mp = await call(s, 'tok-ann', { action: 'my_papers' });
  assert.equal(mp.body.domain, 'erasmusmc.nl');
  assert.deepEqual(mp.body.papers.map((p) => [p.pmid, p.authors.map((a) => a.name)]), [[111, ['Bob de Vries']], [222, []]], 'papers with the other authors');
  const INV = { action: 'invite_coauthors', pmid: 111, invites: [{ name: 'Bob de Vries', local: 'b.devries' }] };
  assert.equal((await call(s, 'tok-ann', { ...INV, invites: [{ name: 'Carl Stranger', local: 'carl' }] })).body.error, 'not_author');
  assert.equal((await call(s, 'tok-ann', { ...INV, invites: [{ name: 'Bob de Vries', local: 'bob@evil.com' }] })).body.error, 'local', 'the domain cannot be changed');
  assert.equal((await call(s, 'tok-ann', { ...INV, pmid: 444 })).body.error, 'not_corresponding');
  const r = await call(s, 'tok-ann', INV);
  assert.deepEqual(r.body, { sent: 1, emails: ['b.devries@erasmusmc.nl'], invites_left: 6, failed: 0 });
  const mail = s.mails[s.mails.length - 1];
  assert.deepEqual(mail.to, [{ email: 'b.devries@erasmusmc.nl', name: 'Bob de Vries' }]);
  assert.equal(mail.subject, 'Ann Müller invites you to Tesseract');
  assert.match(mail.textContent, /^Dear Bob de Vries,\n\nThis is an invite link to join Tesseract, a reference manager to find, read and share new papers with your team\./);
  assert.match(mail.textContent, /email address as username \(b\.devries@erasmusmc\.nl\) for verification/);
  assert.match(mail.textContent, /\/app\/#invite=b\.devries%40erasmusmc\.nl/, 'the activation link opens Tesseract with the address');
  assert.equal(s.tables.invites[0].inviter_id, 'u-ann');
  // the invited address signs in (as tok-new, renamed to that address) and joins without PubMed
  const s2 = s;
  s2.deps.fetch = ((f) => async (url, init) => {
    if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u-bd', email: 'b.devries@erasmusmc.nl', email_confirmed_at: 'x' }), { status: 200 });
    return f(url, init);
  })(s2.deps.fetch);
  const j = await call(s2, 'tok-x', { action: 'check_author' });
  assert.equal(j.body.found, true);
  assert.equal(j.body.invited, true);
  const m = s2.tables.members.find((x) => x.id === 'u-bd');
  assert.equal(m.route, 'endorsed');
  assert.equal(m.endorsed_by, 'Ann Müller');
  assert.ok(s2.tables.invites[0].used, 'an invite is used once');
});

await test('corresponding authors also invite colleagues who are not co-authors; seven invites in all', async () => {
  const s = services();
  await call(s, 'tok-ann', { action: 'check_author' });
  assert.equal((await call(s, 'tok-ann', { action: 'my_papers' })).body.invites_left, 7);
  const col = (n) => ({ name: 'Colleague ' + n, local: 'col' + n, colleague: true });
  const r = await call(s, 'tok-ann', { action: 'invite_coauthors', invites: [col(1), col(2)] });
  assert.deepEqual(r.body, { sent: 2, emails: ['col1@erasmusmc.nl', 'col2@erasmusmc.nl'], invites_left: 5, failed: 0 }, 'no paper needed for colleagues');
  const mail = s.mails[s.mails.length - 1];
  assert.equal(mail.subject, 'Ann Müller invites you to Tesseract');
  assert.match(mail.textContent, /^Dear Colleague 2,\n\nThis is an invite link to join Tesseract/);
  assert.equal(s.tables.invites[1].pmid, null);
  assert.equal((await call(s, 'tok-ann', { action: 'invite_coauthors', invites: [col(3), col(4), col(5), col(6), col(7), col(8)] })).body.error, 'limit', 'not past seven');
  assert.equal((await call(s, 'tok-ann', { action: 'invite_coauthors', invites: [{ name: 'X', local: 'x', colleague: true }] })).body.error, 'name');
  const more = await call(s, 'tok-ann', { action: 'invite_coauthors', invites: [col(3), col(4), col(5), col(6), col(7)] });
  assert.equal(more.body.invites_left, 0);
  assert.equal((await call(s, 'tok-ann', { action: 'invite_coauthors', invites: [col(9)] })).body.message, 'You have used your 7 invites');
  assert.equal((await call(s, 'tok-bob', { action: 'invite_coauthors', invites: [col(9)] })).body.error, 'not_corresponding', 'members who are not corresponding authors cannot');
});

await test('API keys are kept encrypted for their owner only', async () => {
  const s = services();
  assert.equal((await call(s, 'tok-bob', { action: 'save_keys', keys: { gemini_key: 'AIza-secret' } })).body.error, 'setup', 'needs KEYS_SECRET');
  s.deps.env.KEYS_SECRET = btoa(String.fromCharCode(...new Uint8Array(32).map((x, i) => i * 7)));
  assert.equal((await call(s, 'tok-bob', { action: 'save_keys', keys: { 'bad name': 'x' } })).body.error, 'keys');
  const r = await call(s, 'tok-bob', { action: 'save_keys', keys: { gemini_key: 'AIza-secret', hf_token: 'hf_abc', empty: '' } });
  assert.deepEqual(r.body, { saved: 2 });
  const row = s.tables.kept_keys[0];
  assert.equal(row.id, 'u-bob');
  assert.ok(!JSON.stringify(row).includes('AIza-secret'), 'stored encrypted');
  assert.deepEqual((await call(s, 'tok-bob', { action: 'get_keys' })).body, { keys: { gemini_key: 'AIza-secret', hf_token: 'hf_abc' } });
  assert.deepEqual((await call(s, 'tok-ann', { action: 'get_keys' })).body, { keys: {} }, 'nobody else gets them');
  // a row moved to another user cannot be read: the owner is bound into the encryption
  s.tables.kept_keys.push({ ...row, id: 'u-ann' });
  assert.equal((await call(s, 'tok-ann', { action: 'get_keys' })).body.error, 'keys');
});

await test('before sign-up: papers by a contact address, and a paper\u2019s authors and contacts, without sign-in', async () => {
  const s = services();
  const post = (body) => page(s, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const a = await post({ action: 'author_papers', email: 'A.Muller@erasmusmc.nl' });
  assert.deepEqual(a.body.papers.map((p) => p.pmid), [111, 222]);
  assert.equal(a.body.papers[0].name, 'Ann Müller');
  assert.equal((await post({ action: 'author_papers', email: 'x' })).body.error, 'email');
  const c = await post({ action: 'paper_contacts', query: 'https://pubmed.ncbi.nlm.nih.gov/111/' });
  assert.equal(c.body.paper.pmid, 111);
  assert.deepEqual(c.body.authors, ['Bob de Vries', 'Ann Müller']);
  assert.deepEqual(c.body.contacts, [{ name: 'Ann Müller', email: 'a.muller@erasmusmc.nl' }]);
  assert.equal((await post({ action: 'paper_contacts', query: '333' })).body.error, 'not_journal');
  assert.equal((await post({ action: 'paper_contacts', query: 'muller' })).body.error, 'query');
});

await test('a corresponding author chooses their papers; a co-author asks with the address they signed up with', async () => {
  const s = services();
  const r = await call(s, 'tok-ann', { action: 'check_author', pmids: [222] });
  assert.deepEqual(r.body.member.pmids, [222]);
  const ask = { action: 'request_coauthor', pmid: 111, endorser_email: 'a.muller@erasmusmc.nl', name: 'Bob de Vries' };
  assert.equal((await call(s, 'tok-gm', ask)).body.error, 'free_mail');
  assert.equal((await call(s, 'tok-bob', { ...ask, name: 'Someone Else' })).body.error, 'not_author');
  assert.equal((await call(s, 'tok-bob', { ...ask, endorser_email: 'x@erasmusmc.nl' })).body.error, 'endorser');
  const ok = await call(s, 'tok-bob', ask);
  assert.equal(ok.body.sent, true);
  assert.equal(ok.body.hours, 48);
  assert.equal(s.tables.endorsements[0].user_email, 'bob@erasmusmc.nl');
  assert.match(s.mails[s.mails.length - 1].textContent, /it works for 48 hours/);
  assert.equal((await call(s, 'tok-ann', ask)).body.error, 'member');
});

await test('endorse link uses the project reference', () => {
  assert.equal(endorseLink({ SUPABASE_URL: 'https://qwertyuiopasdfghjklz.supabase.co', ENDORSE_PAGE: 'https://example.org/e.html' }, 'TOK'),
    'https://example.org/e.html?p=qwertyuiopasdfghjklz&t=TOK');
});


const jwt = (amr) => 'h.' + btoa(JSON.stringify({ sub: 'x', amr })).replace(/=+$/, '') + '.sig';

await test('a session made only with a password cannot create a membership', async () => {
  const s = services();
  s.deps.fetch = ((f) => async (url, init) => {
    if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u-ann', email: 'a.muller@erasmusmc.nl', email_confirmed_at: 'x' }), { status: 200 });
    return f(url, init);
  })(s.deps.fetch);
  assert.deepEqual(signInMethods(new Request('https://x', { headers: { Authorization: 'Bearer ' + jwt([{ method: 'password' }]) } })), ['password']);
  const r = await call(s, jwt([{ method: 'password', timestamp: 1 }]), { action: 'check_author' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'code_signin');
  assert.equal(s.tables.members.length, 0);
  const ok = await call(s, jwt([{ method: 'otp', timestamp: 1 }]), { action: 'check_author' });
  assert.equal(ok.body.found, true, 'an emailed code proves the address');
  assert.equal((await call(s, jwt([{ method: 'password' }]), { action: 'status' })).body.member.name, 'Ann Müller', 'members sign in with a password afterwards');
});

await test('a co-author request needs an address at the corresponding author\u2019s institution', async () => {
  const s = services();
  s.deps.fetch = ((f) => async (url, init) => {
    if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u-x', email: 'bob@other-uni.nl', email_confirmed_at: 'x' }), { status: 200 });
    return f(url, init);
  })(s.deps.fetch);
  const r = await call(s, 'tok-x', { action: 'request_coauthor', pmid: 111, endorser_email: 'a.muller@erasmusmc.nl', name: 'Bob de Vries' });
  assert.equal(r.body.error, 'institution');
  assert.equal(s.mails.length, 0);
});

await test('free mail: institutions are not free mail', () => {
  assert.equal(freeMail('gmail.com'), true);
  assert.equal(freeMail('mail.com'), true);
  assert.equal(freeMail('orange.fr'), true);
  assert.equal(freeMail('usa.gov'), false);
  assert.equal(freeMail('mail.mil'), false);
  assert.equal(freeMail('orange.com'), false);
  assert.equal(freeMail('web.ac.uk'), false);
  assert.equal(freeMail('erasmusmc.nl'), false);
});

await test('lookups before sign-up are limited per connection and kept for a day', async () => {
  const s = services();
  const ask = () => endorse(new Request('https://x/functions/v1/endorse', { method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({ action: 'paper_contacts', query: '111' }) }), s.deps).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.equal((await ask()).body.paper.pmid, 111);
  const before = s.calls.filter((c) => /ncbi/.test(c)).length;
  assert.equal((await ask()).body.paper.pmid, 111);
  assert.equal(s.calls.filter((c) => /ncbi/.test(c)).length, before, 'the second answer comes from the cache');
  for (let i = 2; i < 40; i++) await ask();
  const over = await ask();
  assert.equal(over.status, 429);
  // Cloudflare's address counts, not an x-forwarded-for the caller made up
  const s2 = services();
  const spoof = (i) => endorse(new Request('https://x/functions/v1/endorse', { method: 'POST', headers: { 'cf-connecting-ip': '5.6.7.8', 'x-forwarded-for': '10.0.0.' + i },
    body: JSON.stringify({ action: 'paper_contacts', query: '111' }) }), s2.deps).then((r) => r.status);
  let st = 0;
  for (let i = 0; i < 41; i++) st = await spoof(i);
  assert.equal(st, 429, 'a new x-forwarded-for each time does not get past the limit');
});

await test('an endorsement is answered once', async () => {
  const s = services();
  const token = await requested(s);
  const a = await page(s, { method: 'POST', body: JSON.stringify({ t: token, decision: 'decline' }) });
  assert.equal(a.body.status, 'declined');
  const b = await page(s, { method: 'POST', body: JSON.stringify({ t: token, decision: 'approve' }) });
  assert.equal(b.status, 409);
  assert.equal(s.tables.members.length, 0);
});


await test('the developer invites anyone, at any address, without a limit', async () => {
  const s = services();
  s.deps.fetch = ((f) => async (url, init) => {
    if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u-dev', email: 'sourena.soheili@gmail.com', email_confirmed_at: 'x' }), { status: 200 });
    return f(url, init);
  })(s.deps.fetch);
  assert.equal(developer({}, 'Sourena.Soheili@gmail.com'), true);
  assert.equal(developer({ DEVELOPERS: 'a@b.org' }, 'sourena.soheili@gmail.com'), false, 'the setting replaces the default');
  assert.equal((await call(s, 'tok-dev', { action: 'status' })).body.developer, true);
  const many = Array.from({ length: 12 }, (_, i) => ({ email: 'person' + i + '@gmail.com' }));
  const r = await call(s, 'tok-dev', { action: 'developer_invite', invites: many.concat([{ email: 'Prof.X@harvard.edu', name: 'Prof X' }, { email: 'not an address' }]) });
  assert.equal(r.body.sent, 13, 'more than seven, free mail and any institution');
  assert.equal(r.body.results.find((x) => x.email === 'not an address').ok, false);
  assert.equal(s.tables.invites.length, 13);
  const mail = s.mails.find((m) => m.to[0].email === 'prof.x@harvard.edu');
  assert.match(mail.textContent, /^Dear Prof X,\n\nThis is an invite link to join Tesseract/);
  assert.match(mail.textContent, /username \(prof\.x@harvard\.edu\)/);
  assert.match(mail.textContent, /#invite=prof\.x%40harvard\.edu/);
  // the invited address joins through its invite
  s.deps.fetch = ((f) => async (url, init) => {
    if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u-p1', email: 'person1@gmail.com', email_confirmed_at: 'x' }), { status: 200 });
    return f(url, init);
  })(s.deps.fetch);
  const j = await call(s, 'tok-p1', { action: 'check_author' });
  assert.equal(j.body.found, true);
  assert.equal(j.body.invited, true);
});

await test('only a developer sends developer invites', async () => {
  const s = services();
  const r = await call(s, 'tok-ann', { action: 'developer_invite', invites: [{ email: 'x@gmail.com' }] });
  assert.equal(r.status, 403);
  assert.equal(s.mails.length, 0);
});

await test('nobody joins without accepting the terms; accepting is recorded', async () => {
  const s = services();
  s.tables.terms_acceptances.length = 0;
  const before = await call(s, 'tok-ann', { action: 'check_author' });
  assert.equal(before.status, 403);
  assert.equal(before.body.error, 'terms');
  assert.equal(s.tables.members.length, 0);
  assert.equal((await call(s, 'tok-ann', { action: 'status' })).body.terms.accepted, false);
  assert.equal((await call(s, 'tok-ann', { action: 'accept_terms', version: '2020-01-01' })).status, 409, 'an old version is not accepted');
  const ok = await call(s, 'tok-ann', { action: 'accept_terms', version: TERMS_VERSION });
  assert.equal(ok.body.accepted, true);
  assert.equal(s.tables.terms_acceptances[0].user_id, 'u-ann');
  assert.ok(s.tables.terms_acceptances[0].accepted_at);
  assert.equal((await call(s, 'tok-ann', { action: 'status' })).body.terms.accepted, true);
  assert.equal((await call(s, 'tok-ann', { action: 'check_author' })).body.found, true);
});

await test('a member takes their institute from one of their papers', async () => {
  const s = services();
  s.tables.members.push({ id: 'u-ann', name: 'Ann M\u00fcller', route: 'author', affiliation: null, pmids: [111] });
  const r = await call(s, 'tok-ann', { action: 'affiliation_from_paper', paper: '111' });
  assert.equal(r.status, 200);
  assert.equal(r.body.affiliation, 'Department of Neurology, Erasmus MC, Rotterdam, the Netherlands');
  assert.equal(s.tables.members.find((m) => m.id === 'u-ann').affiliation, 'Department of Neurology, Erasmus MC, Rotterdam, the Netherlands');
  // a paper without their name on it
  const no = await call(s, 'tok-ann', { action: 'affiliation_from_paper', paper: '444' });
  assert.equal(no.status, 404);
  assert.match(no.body.message, /not among this paper/);
  // not a member yet
  const gm = await call(s, 'tok-gm', { action: 'affiliation_from_paper', paper: '111' });
  assert.equal(gm.status, 403);
});

await test('a shared Personal library: only to those it is shared with, never with notes, PDFs or settings', async () => {
  const s = services();
  s.tables.members.push({ id: 'u-ann', name: 'Ann M\u00fcller', route: 'author', library_share: 'followers', network_off: false },
    { id: '11111111-2222-3333-4444-555555555555', name: 'Owen Owner', route: 'author', library_share: 'followers', network_off: false },
    { id: 'u-bob', name: 'Bob B', route: 'author', library_share: 'off', network_off: false });
  const OWNER = '11111111-2222-3333-4444-555555555555';
  const backup = { app: 'tesseract', format: 2, exported: 5, refs: [{ id: 7, title: 'Sleep and glia', tags: ['Sleep'], priority: 2, notes: 'My private thoughts', pdf: 'x.pdf', pdf_name: 'x.pdf', pdf_size: 9, doi: '10.1/x' }],
    follows: [{ kind: 'author', label: 'Secret reading' }], meta: { concepts: '[{"name":"Rest","words":["Sleep"]}]', openalex_key: 'sk-123', deleted_keys: '{}', label_colours: '{}' } };
  const gz = Buffer.from(await new Response(new Blob([JSON.stringify(backup)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).toString('base64');
  s.tables.backups.push({ id: OWNER, data: gz, encoding: 'gzip+base64', papers: 1, updated: '2026-12-10T09:00:00Z' });
  // shared with followers: Ann does not follow Owen yet
  let r = await call(s, 'tok-ann', { action: 'open_library', member: OWNER });
  assert.equal(r.status, 403);
  s.tables.follows.push({ follower: 'u-ann', followee: OWNER });
  r = await call(s, 'tok-ann', { action: 'open_library', member: OWNER });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Owen Owner');
  const text = await new Response(new Blob([Buffer.from(r.body.data, 'base64')]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const lib = JSON.parse(text);
  assert.equal(lib.refs.length, 1);
  assert.equal(lib.refs[0].title, 'Sleep and glia');
  assert.deepEqual(lib.refs[0].tags, ['Sleep']);
  for (const k of ['notes', 'priority', 'pdf', 'pdf_name', 'pdf_size', 'id']) assert.equal(k in lib.refs[0], false, k + ' left out');
  assert.deepEqual(lib.follows, []);
  assert.deepEqual(Object.keys(lib.meta).sort(), ['concepts', 'label_colours']);
  assert.ok(!text.includes('My private thoughts') && !text.includes('sk-123') && !text.includes('Secret reading'), 'nothing private in it');
  // blocked: closed
  s.tables.blocks.push({ blocker: OWNER, blocked: 'u-ann' });
  assert.equal((await call(s, 'tok-ann', { action: 'open_library', member: OWNER })).status, 403);
  s.tables.blocks.length = 0;
  // not shared, or the network switched off: closed
  s.tables.members.find((m) => m.id === OWNER).library_share = 'off';
  assert.equal((await call(s, 'tok-ann', { action: 'open_library', member: OWNER })).status, 403);
  s.tables.members.find((m) => m.id === OWNER).library_share = 'everyone';
  s.tables.follows.length = 0;
  assert.equal((await call(s, 'tok-ann', { action: 'open_library', member: OWNER })).status, 200, 'shared with everyone: no need to follow');
  s.tables.members.find((m) => m.id === OWNER).network_off = true;
  assert.equal((await call(s, 'tok-ann', { action: 'open_library', member: OWNER })).status, 403);
  // not a member
  assert.equal((await call(s, 'tok-gm', { action: 'open_library', member: OWNER })).status, 403);
});

const codeIn = (mail) => /code is (\d{6})/.exec(mail.textContent)[1];
const annMember = (s) => s.tables.members.push({ id: 'u-ann', name: 'Ann M\u00fcller', route: 'author', pmids: [111], email_domain: 'erasmusmc.nl' });

await test('a personal address: proven with a code, then a way to sign in with the same password', async () => {
  const s = services();
  // members only
  assert.equal((await call(s, 'tok-gm', { action: 'send_email_code', purpose: 'personal', email: 'x@gmail.com' })).status, 403);
  annMember(s);
  assert.equal((await call(s, 'tok-ann', { action: 'send_email_code', purpose: 'personal', email: 'bob@erasmusmc.nl' })).body.error, 'taken');
  assert.equal((await call(s, 'tok-ann', { action: 'send_email_code', purpose: 'personal', email: 'a.muller@erasmusmc.nl' })).body.error, 'same');
  const sent = await call(s, 'tok-ann', { action: 'send_email_code', purpose: 'personal', email: 'Ann.Private@Gmail.com' });
  assert.equal(sent.status, 200);
  assert.equal(s.mails.at(-1).to[0].email, 'ann.private@gmail.com');
  assert.equal((await call(s, 'tok-ann', { action: 'confirm_email_code', purpose: 'personal', code: '000000' })).body.error, 'code');
  const ok = await call(s, 'tok-ann', { action: 'confirm_email_code', purpose: 'personal', code: codeIn(s.mails.at(-1)) });
  assert.deepEqual(ok.body, { personal: 'ann.private@gmail.com' });
  assert.equal((await call(s, 'tok-ann', { action: 'emails' })).body.personal, 'ann.private@gmail.com');
  // signing in with it: which account, only with the right password; the session made to check is ended
  const lookupCall = (b) => page(s, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '9.9.9.9' }, body: JSON.stringify(b) });
  assert.deepEqual((await lookupCall({ action: 'sign_in_address', email: 'ann.private@gmail.com', password: 'wrong' })).body, { email: null });
  assert.deepEqual((await lookupCall({ action: 'sign_in_address', email: 'nobody@gmail.com', password: 'secret-pw' })).body, { email: null });
  assert.deepEqual((await lookupCall({ action: 'sign_in_address', email: 'ann.private@gmail.com', password: 'secret-pw' })).body, { email: 'a.muller@erasmusmc.nl' });
  assert.deepEqual(s.loggedOut, ['Bearer session-u-ann']);
  // passwords for one address are limited per hour, whatever connection they come from (a new x-forwarded-for each time)
  let last = null;
  for (let i = 0; i < 12; i++) {
    last = await page(s, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '7.7.7.' + i }, body: JSON.stringify({ action: 'sign_in_address', email: 'ann.private@gmail.com', password: 'guess' + i }) });
  }
  assert.equal(last.status, 429, 'an address takes at most 10 passwords an hour');
  assert.equal((await page(s, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '7.7.7.99' }, body: JSON.stringify({ action: 'sign_in_address', email: 'other.person@gmail.com', password: 'x' }) })).status, 200, 'other addresses are not held up');
  // another member cannot take it; removing it ends it
  s.tables.members.push({ id: 'u-bob', name: 'Bob de Vries', route: 'author', pmids: [111] });
  assert.equal((await call(s, 'tok-bob', { action: 'send_email_code', purpose: 'personal', email: 'ann.private@gmail.com' })).body.error, 'taken');
  await call(s, 'tok-ann', { action: 'remove_personal_email' });
  assert.equal((await call(s, 'tok-ann', { action: 'emails' })).body.personal, null);
});

await test('a new institutional address: a code, then the papers that give it for correspondence', async () => {
  const s = services();
  s.tables.members.push({ id: 'u-bob', name: 'Ann Muller', route: 'endorsed', pmids: [], email_domain: 'erasmusmc.nl' });
  // not a personal address; not someone else's
  assert.equal((await call(s, 'tok-bob', { action: 'send_email_code', purpose: 'institution', email: 'ann@gmail.com' })).body.error, 'free_mail');
  // Bob's account is Ann's here (same name): her corresponding address moves the account to it at once
  await call(s, 'tok-bob', { action: 'send_email_code', purpose: 'institution', email: 'a.muller@erasmusmc.nl' });
  assert.equal((await call(s, 'tok-bob', { action: 'send_email_code', purpose: 'institution', email: 'a.muller@erasmusmc.nl' })).body.error, 'taken');
  delete s.users['tok-ann'];
  await call(s, 'tok-bob', { action: 'send_email_code', purpose: 'institution', email: 'a.muller@erasmusmc.nl' });
  const r = await call(s, 'tok-bob', { action: 'confirm_email_code', purpose: 'institution', code: codeIn(s.mails.at(-1)) });
  assert.equal(r.body.changed, true);
  assert.deepEqual(s.changed, [['u-bob', 'a.muller@erasmusmc.nl', true]]);
  const m = s.tables.members.find((x) => x.id === 'u-bob');
  assert.equal(m.route, 'author');
  assert.deepEqual(m.pmids.sort(), [111, 222]);
});

await test('a new institutional address by someone else\u2019s papers is refused', async () => {
  const s = services();
  delete s.users['tok-ann'];
  s.tables.members.push({ id: 'u-bob', name: 'Bob de Vries', route: 'author', pmids: [111], email_domain: 'erasmusmc.nl' });
  await call(s, 'tok-bob', { action: 'send_email_code', purpose: 'institution', email: 'a.muller@erasmusmc.nl' });
  const r = await call(s, 'tok-bob', { action: 'confirm_email_code', purpose: 'institution', code: codeIn(s.mails.at(-1)) });
  assert.equal(r.body.error, 'not_you');
  assert.deepEqual(s.changed, []);
});

await test('a new institutional address confirmed by a corresponding author there; never by an invite', async () => {
  const s = services();
  s.tables.members.push({ id: 'u-gm', name: 'Bob de Vries', route: 'endorsed', pmids: [], email_domain: 'gmail.com' });
  // without a proven address, no request
  assert.equal((await call(s, 'tok-gm', { action: 'request_address_coauthor', pmid: 111, endorser_email: 'a.muller@erasmusmc.nl' })).body.error, 'no_code');
  await call(s, 'tok-gm', { action: 'send_email_code', purpose: 'institution', email: 'b.devries@erasmusmc.nl' });
  const proved = await call(s, 'tok-gm', { action: 'confirm_email_code', purpose: 'institution', code: codeIn(s.mails.at(-1)) });
  assert.equal(proved.body.changed, false);
  assert.equal(proved.body.proved, true);
  assert.deepEqual(s.changed, []);
  assert.equal((await call(s, 'tok-gm', { action: 'emails' })).body.institution_pending.proved, true);
  // another institution's corresponding author cannot confirm it
  const req = await call(s, 'tok-gm', { action: 'request_address_coauthor', pmid: 111, endorser_email: 'a.muller@erasmusmc.nl', name: 'Bob de Vries' });
  assert.equal(req.status, 200);
  const e = s.tables.endorsements.at(-1);
  assert.equal(e.new_email, 'b.devries@erasmusmc.nl');
  assert.equal((await call(s, 'tok-gm', { action: 'emails' })).body.change_request.email, 'b.devries@erasmusmc.nl');
  // approved on the page: the account's address becomes it (no new membership)
  const token = /[?&]t=([^&\s"<]+)/.exec(s.mails.at(-1).textContent)[1];
  const ans = await page(s, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: decodeURIComponent(token), decision: 'approve' }) });
  assert.equal(ans.body.status, 'approved');
  assert.deepEqual(s.changed, [['u-gm', 'b.devries@erasmusmc.nl', true]]);
  const m = s.tables.members.filter((x) => x.id === 'u-gm');
  assert.equal(m.length, 1);
  assert.equal(m[0].email_domain, 'erasmusmc.nl');
  assert.deepEqual(m[0].pmids, [111]);
});

console.log('functions: ' + passed + ' tests passed');

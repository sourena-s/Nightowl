// PubMed and Europe PMC lookups used to verify members. Plain ES module: runs in Supabase Edge Functions (Deno)
// and in Node for the tests. Network access goes through the fetch function passed in.

export const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
export const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';

// Publication types that do not count as a peer-reviewed journal paper.
const EXCLUDED_TYPES = /^(preprint|retracted publication|published erratum|retraction of publication)$/i;

const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|web|qq|163|126|yeah|sina|yandex|zoho|hey|fastmail|tutanota|tuta|rediffmail|naver|daum|hanmail|libero|free|laposte|wanadoo|t-online|seznam|wp|o2|interia|onet|rambler|inbox|email|posteo|mailbox)\.[a-z]{2,4}(\.[a-z]{2})?$/i;
// names that are free mail only under these endings (mail.mil, usa.gov and orange.com are institutions)
const FREE_EXACT = /^(mail\.(com|ru)|usa\.(com|net)|orange\.(fr|es|pl|ro))$/i;
// government, military and academic domains are never free mail
const INSTITUTIONAL = /\.(gov|mil|edu|int)(\.[a-z]{2})?$|\.(ac|edu|gov|mil)\.[a-z]{2}$/i;

export function freeMail(domain) {
  domain = String(domain || '');
  if (INSTITUTIONAL.test(domain)) return false;
  return FREE_MAIL.test(domain) || FREE_EXACT.test(domain);
}

export function emailDomain(email) {
  const at = String(email || '').lastIndexOf('@');
  return at < 0 ? '' : email.slice(at + 1).toLowerCase().replace(/\.$/, '');
}

/** uni.nl matches uni.nl, mail.uni.nl matches uni.nl (and the other way round); different universities do not. */
export function sameInstitution(a, b) {
  a = (a || '').toLowerCase();
  b = (b || '').toLowerCase();
  if (!a || !b || freeMail(a) || freeMail(b)) return false;
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

export function fold(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

export function emailsIn(text) {
  return (String(text || '').match(EMAIL_RE) || []).map((e) => e.replace(/\.+$/, '').toLowerCase());
}

/** Affiliation text without e-mail addresses and the "Electronic address:" note PubMed adds. */
export function cleanAffiliation(text) {
  return String(text || '')
    .replace(/electronic address:?/gi, '')
    .replace(EMAIL_RE, '')
    .replace(/\s*[;,.]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;])/g, '$1')
    .replace(/[\s.,;]+$/, '')
    .trim()
    .slice(0, 400);
}

function decode(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(xml, name) {
  const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>').exec(xml);
  return m ? m[1] : '';
}

function tags(xml, name) {
  const out = [];
  const re = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'g');
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

/** Papers in an efetch (db=pubmed, retmode=xml) answer: pmid, title, journal, year, types and authors. */
export function parsePubmedXml(xml) {
  return tags(xml, 'PubmedArticle').map((art) => {
    const citation = tag(art, 'MedlineCitation');
    const article = tag(citation, 'Article');
    const year = (tag(tag(article, 'PubDate'), 'Year') || (tag(tag(article, 'PubDate'), 'MedlineDate').match(/\d{4}/) || [''])[0]);
    const authors = tags(tag(article, 'AuthorList'), 'Author').map((a) => {
      const last = decode(tag(a, 'LastName'));
      const fore = decode(tag(a, 'ForeName')) || decode(tag(a, 'Initials'));
      const collective = decode(tag(a, 'CollectiveName'));
      const affiliations = tags(a, 'Affiliation').map(decode);
      return {
        name: collective || [fore, last].filter(Boolean).join(' '),
        last,
        collective: !!collective,
        affiliations,
        emails: [...new Set(affiliations.flatMap(emailsIn))],
      };
    });
    return {
      pmid: Number(decode(tag(citation, 'PMID'))),
      title: decode(tag(article, 'ArticleTitle')).replace(/\.$/, ''),
      journal: decode(tag(tag(article, 'Journal'), 'Title')),
      year: Number(year) || null,
      types: tags(tag(article, 'PublicationTypeList'), 'PublicationType').map(decode),
      authors,
    };
  });
}

/** The same shape from a Europe PMC "core" search result that came from PubMed (source MED). */
export function epmcToPaper(r) {
  const authors = ((r.authorList && r.authorList.author) || []).map((a) => {
    const affiliations = ((a.authorAffiliationDetailsList && a.authorAffiliationDetailsList.authorAffiliation) || [])
      .map((x) => decode(x.affiliation));
    return {
      name: a.collectiveName || [a.firstName || a.initials, a.lastName].filter(Boolean).join(' '),
      last: a.lastName || '',
      collective: !!a.collectiveName,
      affiliations,
      emails: [...new Set(affiliations.flatMap(emailsIn))],
    };
  });
  return {
    pmid: Number(r.pmid) || null,
    title: decode(r.title).replace(/\.$/, ''),
    journal: (r.journalInfo && r.journalInfo.journal && r.journalInfo.journal.title) || r.journalTitle || '',
    year: Number(r.pubYear) || null,
    types: (r.pubTypeList && r.pubTypeList.pubType) || [],
    authors,
  };
}

export function peerReviewed(paper) {
  return !!paper.pmid && paper.authors.length > 0 && !paper.types.some((t) => EXCLUDED_TYPES.test(t));
}

async function getText(fetch, url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Tesseract membership check (mailto:tesseract@users.noreply.github.com)' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + new URL(url).host);
  return res.text();
}

export async function fetchPubmed(fetch, pmids, apiKey) {
  if (!pmids.length) return [];
  const url = EUTILS + 'efetch.fcgi?db=pubmed&retmode=xml&id=' + pmids.slice(0, 100).join(',') + (apiKey ? '&api_key=' + encodeURIComponent(apiKey) : '');
  return parsePubmedXml(await getText(fetch, url));
}

/** PubMed journal papers on which this exact address appears in an author's affiliation. */
export async function papersWithEmail(fetch, email, apiKey) {
  email = String(email || '').toLowerCase();
  const found = new Map();
  let pubmedFailed = false;
  try {
    const term = '"' + email + '"[ad] NOT preprint[pt]';
    const url = EUTILS + 'esearch.fcgi?db=pubmed&retmode=json&retmax=100&sort=pub_date&term=' + encodeURIComponent(term) +
      (apiKey ? '&api_key=' + encodeURIComponent(apiKey) : '');
    const ids = ((JSON.parse(await getText(fetch, url)).esearchresult || {}).idlist || []).map(Number);
    for (const p of await fetchPubmed(fetch, ids, apiKey)) found.set(p.pmid, p);
  } catch (e) {
    pubmedFailed = true;
  }
  if (!found.size) {
    // Europe PMC indexes the same PubMed affiliations; it catches addresses PubMed's search splits oddly.
    try {
      const url = EPMC + '?format=json&resultType=core&pageSize=100&query=' + encodeURIComponent('AFF:"' + email + '" AND SRC:MED');
      const data = JSON.parse(await getText(fetch, url));
      for (const r of (data.resultList && data.resultList.result) || []) {
        const p = epmcToPaper(r);
        if (p.pmid) found.set(p.pmid, p);
      }
    } catch (e) {
      if (pubmedFailed) { const err = new Error('PubMed and Europe PMC could not be reached'); err.shown = true; throw err; }
    }
  }
  const out = [];
  for (const p of found.values()) {
    if (!peerReviewed(p)) continue;
    const contact = paperContacts(p).find((c) => c.email === email);
    const author = contact ? contact.author : p.authors.find((a) => a.emails.includes(email));
    if (author) out.push({ paper: p, author });
  }
  out.sort((a, b) => (b.paper.year || 0) - (a.paper.year || 0) || b.paper.pmid - a.paper.pmid);
  return out;
}

/** The name used most often across the papers (newest first on ties), and the newest affiliation. */
export function identityFrom(matches) {
  const counts = new Map();
  for (const m of matches) {
    const k = m.author.name;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let name = matches[0].author.name;
  for (const m of matches) if (counts.get(m.author.name) > counts.get(name)) name = m.author.name;
  const aff = matches[0].author.affiliations.find((a) => emailsIn(a).length) || matches[0].author.affiliations[0] || '';
  return { name, affiliation: cleanAffiliation(aff) || null, pmids: matches.map((m) => m.paper.pmid).slice(0, 100) };
}

/** Looks a paper up by PMID or DOI. */
export async function findPaper(fetch, ref, apiKey) {
  ref = String(ref || '').trim();
  let pmid = /^\d{1,9}$/.test(ref) ? Number(ref) : null;
  if (!pmid) {
    const doi = ref.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) return null;
    const url = EUTILS + 'esearch.fcgi?db=pubmed&retmode=json&term=' + encodeURIComponent('"' + doi + '"[aid]') +
      (apiKey ? '&api_key=' + encodeURIComponent(apiKey) : '');
    const ids = (JSON.parse(await getText(fetch, url)).esearchresult || {}).idlist || [];
    if (!ids.length) return null;
    pmid = Number(ids[0]);
  }
  const papers = await fetchPubmed(fetch, [pmid], apiKey);
  return papers[0] || null;
}

/** True when every word of the query starts a word of the name ("j smith" matches "John Smith"). */
export function nameMatches(query, name) {
  const words = fold(name).split(/[\s.'-]+/).filter(Boolean);
  const want = fold(query).split(/[\s.,'-]+/).filter(Boolean);
  return want.length > 0 && want.every((q) => words.some((w) => w.startsWith(q)));
}

/** An author's contact addresses that can endorse: institutional, not free mail. */
export function institutionalEmails(author) {
  return author.collective ? [] : author.emails.filter((e) => !freeMail(emailDomain(e)));
}

function letters(s) {
  return fold(s).replace(/[^a-z]/g, '');
}

/** How well an address's local part fits an author's name: 2 surname and initial, 1 surname, 0 not at all. */
function emailFits(email, author) {
  const local = email.slice(0, email.indexOf('@')).toLowerCase();
  const last = letters(author.last || author.name.split(' ').pop());
  if (last.length < 2 || !local.replace(/[^a-z]/g, '').includes(last)) return 0;
  const first = letters(author.name).slice(0, 1);
  const parts = local.split(/[._-]+/).filter(Boolean);
  return parts.some((p) => p !== last && p.startsWith(first)) || local.replace(/[^a-z]/g, '').startsWith(first + last) ? 2 : 1;
}

/**
 * The paper's contact authors: every institutional address in the paper, given to the author whose name fits it,
 * or else to the author whose affiliation carries it. Author position does not matter; a paper can have several.
 */
export function paperContacts(paper) {
  const out = [];
  const seen = new Set();
  for (const holder of paper.authors) {
    for (const email of institutionalEmails(holder)) {
      if (seen.has(email)) continue;
      seen.add(email);
      let owner = holder;
      let best = emailFits(email, holder);
      for (const a of paper.authors) {
        if (a.collective) continue;
        const fit = emailFits(email, a);
        if (fit > best) { owner = a; best = fit; }
      }
      out.push({ author: owner, email });
    }
  }
  return out;
}

/**
 * Contact authors on recent PubMed journal papers whose name matches the query: up to three of the newest papers
 * per address, so the person can pick the one that shows they work together. At most 20 entries.
 */
export async function endorsersByName(fetch, query, apiKey) {
  const term = '"' + String(query).replace(/"/g, '') + '"[au] NOT preprint[pt]';
  const url = EUTILS + 'esearch.fcgi?db=pubmed&retmode=json&retmax=60&sort=pub_date&term=' + encodeURIComponent(term) +
    (apiKey ? '&api_key=' + encodeURIComponent(apiKey) : '');
  const ids = ((JSON.parse(await getText(fetch, url)).esearchresult || {}).idlist || []).map(Number);
  const papers = (await fetchPubmed(fetch, ids, apiKey)).filter(peerReviewed);
  papers.sort((a, b) => (b.year || 0) - (a.year || 0) || b.pmid - a.pmid);
  const perEmail = new Map();
  const out = [];
  for (const p of papers) {
    for (const c of paperContacts(p)) {
      if (!nameMatches(query, c.author.name)) continue;
      const n = perEmail.get(c.email) || 0;
      if (n >= 3) continue;
      perEmail.set(c.email, n + 1);
      out.push({ author: c.author, email: c.email, paper: p });
    }
  }
  // group each address's papers together, newest address first
  const order = [...perEmail.keys()];
  out.sort((a, b) => order.indexOf(a.email) - order.indexOf(b.email));
  return out.slice(0, 20);
}

/** j.smith@uni.nl -> j***@uni.nl */
export function maskEmail(email) {
  const at = email.indexOf('@');
  return at < 1 ? email : email[0] + '***' + email.slice(at);
}

/* Nightowl - searching for articles online (Europe PMC, Crossref, arXiv) and finding free PDFs to download. */
(function (root) {
  'use strict';
  var OWL = root.OWL = root.OWL || {};
  var U = OWL.util, M = OWL.model, P = OWL.parsers, L = OWL.lookup, S = OWL.store;

  var EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=20&query=';

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------------------------------------------------------------- Europe PMC (PubMed, PMC, preprints)

  function epmcToRef(it) {
    var j = it.journalInfo || {}, jj = j.journal || {};
    var authors = ((it.authorList && it.authorList.author) || []).map(function (a) {
      if (a.collectiveName) return a.collectiveName;
      if (a.lastName) return a.lastName + (a.firstName ? ', ' + a.firstName : (a.initials ? ', ' + a.initials : ''));
      return a.fullName || '';
    });
    var book = it.bookOrReportDetails || {};
    var preprint = it.source === 'PPR';
    var ref = M.normalizeRef({
      type: preprint ? 'preprint' : 'article',
      title: /[^.]\.$/.test(it.title || '') ? it.title.slice(0, -1) : it.title, authors: authors,
      journal: preprint ? (book.publisher || 'Preprint') : (jj.title || ''),
      journalAbbr: preprint ? '' : (jj.medlineAbbreviation || jj.isoabbreviation || ''),
      year: it.pubYear || j.yearOfPublication, date: j.printPublicationDate || it.firstPublicationDate,
      volume: j.volume, issue: j.issue, pages: it.pageInfo,
      doi: it.doi, pmid: it.pmid, pmcid: it.pmcid, abstract: it.abstractText,
      keywords: (it.keywordList && it.keywordList.keyword) || [], source: 'pubmed'
    });
    var pdf = [];
    ((it.fullTextUrlList && it.fullTextUrlList.fullTextUrl) || []).forEach(function (u) {
      if (u.documentStyle === 'pdf' && (u.availabilityCode === 'OA' || u.availabilityCode === 'F') && u.url) pdf.push(u.url);
    });
    if (it.pmcid && (it.isOpenAccess === 'Y' || it.inPMC === 'Y')) pdf.push('https://europepmc.org/articles/' + it.pmcid + '?pdf=render');
    ref._pdf = pdf;
    ref._free = it.isOpenAccess === 'Y' || pdf.length > 0;
    return ref;
  }

  function searchEpmc(q, cb) {
    L.get(EPMC + encodeURIComponent(q), 'application/json', function (ev) {
      if (ev.status !== 200) { cb(null); return; }
      try { cb(JSON.parse(ev.body).resultList.result.map(epmcToRef)); } catch (e) { cb(null); }
    });
  }

  // ---------------------------------------------------------------- Crossref (all publishers)

  var CR_SELECT = '&select=DOI,title,author,editor,container-title,short-container-title,issued,published-print,published-online,type,volume,issue,page,publisher,ISSN,ISBN,abstract,URL,link';

  function crossrefItems(url, cb) {
    L.get(url + CR_SELECT, 'application/json', function (ev) {
      if (ev.status !== 200) { cb(null); return; }
      try {
        var items = JSON.parse(ev.body).message.items || [];
        cb(items.map(function (it) {
          var ref = M.normalizeRef(P.cslToRef(it));
          ref.url = '';
          ref._pdf = (it.link || []).filter(function (l) { return l['content-type'] === 'application/pdf' && l['intended-application'] !== 'text-mining'; }).map(function (l) { return l.URL; });
          ref._free = false;
          return ref;
        }));
      } catch (e) { cb(null); }
    });
  }

  function searchCrossref(q, cb) {
    crossrefItems('https://api.crossref.org/works?rows=15&query.bibliographic=' + encodeURIComponent(q), cb);
  }

  // ---------------------------------------------------------------- arXiv

  function text(el, tag) {
    var n = el.getElementsByTagName(tag)[0];
    return n ? n.textContent : '';
  }

  function arxivEntries(xml) {
    var doc = new root.DOMParser().parseFromString(xml, 'application/xml');
    var out = [];
    var entries = doc.getElementsByTagName('entry');
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var idm = /arxiv\.org\/abs\/([^\s]+?)(v\d+)?$/.exec(text(e, 'id').trim());
      if (!idm) continue;
      var authors = [];
      var as = e.getElementsByTagName('author');
      for (var k = 0; k < as.length; k++) authors.push(M.normalizeName(text(as[k], 'name'), true));
      var journalRef = text(e, 'arxiv:journal_ref');
      var ref = M.normalizeRef({
        type: 'preprint', title: text(e, 'title'), authors: authors, year: text(e, 'published'), date: text(e, 'published'),
        journal: 'arXiv', abstract: text(e, 'summary'), doi: '10.48550/arXiv.' + idm[1],
        url: 'https://arxiv.org/abs/' + idm[1], notes: journalRef ? 'Published as: ' + journalRef : '', source: 'doi'
      });
      var published = text(e, 'arxiv:doi');
      if (published) ref.notes = (ref.notes ? ref.notes + '\n' : '') + 'Journal DOI: ' + published.trim();
      ref._pdf = ['https://arxiv.org/pdf/' + idm[1]];
      ref._free = true;
      out.push(ref);
    }
    return out;
  }

  function searchArxiv(q, cb) {
    var words = U.fold(q).split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1; }).slice(0, 12);
    if (!words.length) { cb([]); return; }
    var query = words.map(function (w) { return 'all:' + w; }).join('+AND+');
    L.get('https://export.arxiv.org/api/query?max_results=10&search_query=' + query, 'application/atom+xml', function (ev) {
      if (ev.status !== 200) { cb(null); return; }
      try { cb(arxivEntries(ev.body)); } catch (e) { cb(null); }
    });
  }

  // ---------------------------------------------------------------- combined search

  function score(ref, words) {
    var t = ' ' + U.fold(ref.title).replace(/[^a-z0-9]+/g, ' ') + ' ';
    var hit = 0;
    words.forEach(function (w) { if (t.indexOf(' ' + w + ' ') >= 0 || t.indexOf(' ' + w) >= 0) hit++; });
    return words.length ? hit / words.length : 0;
  }

  /** Joins result lists from several services, dropping repeats (their PDF hints are pooled). */
  function merge(lists) {
    var seen = {}, out = [];
        lists.forEach(function (list2, src) {
          list2.forEach(function (r, pos) {
            if (!r.title) return;
            var k1 = r.doi ? 'd' + r.doi.toLowerCase() : '', k2 = 't' + U.titleKey(r.title) + (r.year || '');
            if ((k1 && seen[k1]) || seen[k2]) {
              var prev = seen[k1] || seen[k2];
              prev._pdf = prev._pdf.concat(r._pdf);
              prev._free = prev._free || r._free;
              return;
            }
            r._rank = src * 100 + pos;
            if (k1) seen[k1] = r;
            seen[k2] = r;
            out.push(r);
          });
        });
    return out;
  }

  /** cb({ results, failed }) where failed counts services that did not answer. Results are ordered by how well the title matches. */
  function search(q, cb) {
    var lists = [null, null, null], pending = 3, failed = 0;
    function done(i) {
      return function (list) {
        if (list === null) failed++;
        lists[i] = list || [];
        if (--pending) return;
        var out = merge(lists);
        var words = U.fold(q).split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1; });
        out.forEach(function (r) { r._score = score(r, words); });
        out.sort(function (a, b) { return (b._score - a._score) || (a._rank - b._rank); });
        var dups = S.checkDuplicates(out);
        out.forEach(function (r, i) { r._inLibrary = dups[i]; });
        cb({ results: out.slice(0, 40), failed: failed });
      };
    }
    searchEpmc(q, done(0));
    searchCrossref(q, done(1));
    searchArxiv(q, done(2));
  }

  // ---------------------------------------------------------------- one author's papers

  function authorKey(name) {
    var p = M.nameParts(name);
    if (p.literal) return { family: U.fold(name), initial: '', literal: true };
    return { family: U.fold(p.family), initial: U.fold(p.given).charAt(0), literal: false };
  }

  /** Same family name and, where both have one, the same first initial. */
  function sameAuthor(key, name) {
    var other = authorKey(name);
    if (key.literal || other.literal) return U.fold(name) === key.family || (!key.literal && other.family === key.family && !key.initial);
    return other.family === key.family && (!key.initial || !other.initial || other.initial === key.initial);
  }

  function sortDate(r) {
    return r.date || (r.year ? String(r.year) : '');
  }

  /** Papers by this author, newest first. cb({ results, failed }) */
  function searchAuthor(name, cb) {
    var key = authorKey(name), p = M.nameParts(name);
    var given = p.literal ? '' : p.given;
    var initials = p.literal ? '' : M.shortName(name).slice(p.family.length).trim();
    var lists = [null, null, null], pending = 3, failed = 0;
    function done(i) {
      return function (list) {
        if (list === null) failed++;
        lists[i] = list || [];
        if (--pending) return;
        var out = merge(lists).filter(function (r) {
          return r.authors.some(function (a) { return sameAuthor(key, a); });
        });
        out.sort(function (a, b) { var x = sortDate(a), y = sortDate(b); return x < y ? 1 : x > y ? -1 : a._rank - b._rank; });
        var dups = S.checkDuplicates(out);
        out.forEach(function (r, i) { r._inLibrary = dups[i]; });
        cb({ results: out.slice(0, 100), failed: failed });
      };
    }
    var epmcName = p.literal ? name : p.family + (initials ? ' ' + initials : '');
    L.get(EPMC.replace('pageSize=20', 'pageSize=60') + encodeURIComponent('AUTH:"' + epmcName + '"') + '&sort=' + encodeURIComponent('P_PDATE_D desc'), 'application/json', function (ev) {
      if (ev.status !== 200) { done(0)(null); return; }
      try { done(0)(JSON.parse(ev.body).resultList.result.map(epmcToRef)); } catch (e) { done(0)(null); }
    });
    crossrefItems('https://api.crossref.org/works?rows=60&sort=published&order=desc&query.author=' + encodeURIComponent((given + ' ' + p.family).trim()), done(1));
    if (p.literal) { done(2)([]); return; }
    var au = U.fold(p.family).replace(/[^a-z0-9]+/g, '_') + (key.initial ? '_' + key.initial : '');
    L.get('https://export.arxiv.org/api/query?max_results=30&sortBy=submittedDate&sortOrder=descending&search_query=au:' + au, 'application/atom+xml', function (ev) {
      if (ev.status !== 200) { done(2)(null); return; }
      try { done(2)(arxivEntries(ev.body)); } catch (e) { done(2)(null); }
    });
  }

  // ---------------------------------------------------------------- finding a free PDF

  function arxivId(ref) {
    var m = /^10\.48550\/arxiv\.(.+)$/i.exec(ref.doi || '') || /arxiv\.org\/(?:abs|pdf)\/([^\s?#]+?)(?:v\d+)?(?:\.pdf)?$/i.exec(ref.url || '');
    return m ? m[1] : '';
  }

  var PMC_HOST = /(^|\.)(europepmc\.org|ebi\.ac\.uk|ncbi\.nlm\.nih\.gov)$/i;
  var PREPRINT_HOST = /(^|\.)(arxiv\.org|biorxiv\.org|medrxiv\.org|researchsquare\.com|preprints\.org|ssrn\.com|osf\.io|chemrxiv\.org)$/i;

  function host(u) {
    var m = /^https?:\/\/([^\/?#:]+)/i.exec(u || '');
    return m ? m[1] : '';
  }

  /** publisher < PubMed Central < preprint server < other repository */
  function kindOf(u) {
    var hst = host(u);
    if (PMC_HOST.test(hst)) return 1;
    if (PREPRINT_HOST.test(hst)) return 2;
    return 0;
  }

  /**
   * Addresses that may serve this article's PDF, in the order they are tried:
   * the publisher's own free copy, then PubMed Central, then preprint servers, then other repositories.
   * The downloader checks each answer really is a PDF, so a paywalled link just falls through. cb(urls)
   */
  function findPdf(ref, cb) {
    var buckets = [[], [], [], []], seen = {}, steps = [];
    function add(u, kind) {
      if (!u || !/^https?:\/\//i.test(u) || seen[u]) return;
      seen[u] = true;
      buckets[kind === undefined ? kindOf(u) : kind].push(u);
    }
    (ref._pdf || []).forEach(function (u) { add(u); });
    var ax = arxivId(ref);
    if (ax) add('https://arxiv.org/pdf/' + ax, 2);
    if (ref.pmcid) add('https://europepmc.org/articles/' + ref.pmcid + '?pdf=render', 1);

    // a preprint that has since been published: look for the journal version first
    var journalDoi = /Journal DOI: (10\.\S+)/.exec(ref.notes || '');
    var dois = [];
    if (journalDoi) dois.push(U.cleanDoi(journalDoi[1]));
    if (ref.doi && !ax && !/^10\.1101\//.test(ref.doi)) dois.push(ref.doi);

    var email = S.getMeta('unpaywall_email', '');
    function publisherSteps(doi) {
      if (email) {
        steps.push(function (next) {
          L.get('https://api.unpaywall.org/v2/' + encodeURIComponent(doi) + '?email=' + encodeURIComponent(email), 'application/json', function (ev) {
            try {
              var d = JSON.parse(ev.body);
              (d.oa_locations || []).forEach(function (l) {
                if (!l.url_for_pdf) return;
                add(l.url_for_pdf, l.host_type === 'publisher' ? 0 : (kindOf(l.url_for_pdf) || 3));
              });
            } catch (e) { /* no luck */ }
            next();
          });
        });
      }
      steps.push(function (next) {
        L.get('https://api.crossref.org/works/' + encodeURIComponent(doi).replace(/%2F/gi, '/'), 'application/json', function (ev) {
          try {
            (JSON.parse(ev.body).message.link || []).forEach(function (l) {
              if (l['content-type'] === 'application/pdf' && l['intended-application'] !== 'text-mining') add(l.URL, 0);
            });
          } catch (e) { /* no luck */ }
          next();
        });
      });
    }
    dois.forEach(publisherSteps);
    if (!ref.pmcid && (ref.doi || ref.pmid)) {
      steps.push(function (next) {
        var q = ref.doi ? 'DOI:"' + ref.doi + '"' : 'EXT_ID:' + ref.pmid + ' AND SRC:MED';
        L.get(EPMC + encodeURIComponent(q), 'application/json', function (ev) {
          try {
            var hit = JSON.parse(ev.body).resultList.result[0];
            if (hit) epmcToRef(hit)._pdf.forEach(function (u) { add(u); });
          } catch (e) { /* no luck */ }
          next();
        });
      });
    }
    if (/^10\.1101\//.test(ref.doi || '')) {
      steps.push(function (next) {
        var server = /medrxiv/i.test(ref.journal + ref.publisher) ? 'medrxiv' : 'biorxiv';
        L.get('https://api.biorxiv.org/details/' + server + '/' + ref.doi, 'application/json', function (ev) {
          try {
            var col = JSON.parse(ev.body).collection || [];
            var last = col[col.length - 1];
            if (last && last.published && last.published !== 'NA') publisherSteps(U.cleanDoi(last.published));
            if (last) add('https://www.' + (last.server || server).toLowerCase() + '.org/content/' + ref.doi + 'v' + last.version + '.full.pdf', 2);
          } catch (e) { /* no luck */ }
          next();
        });
      });
    }
    var i = 0;
    (function next() {
      if (i < steps.length) { steps[i++](next); return; }
      cb(buckets[0].concat(buckets[1], buckets[2], buckets[3]).slice(0, 10));
    })();
  }

  OWL.online = { search: search, searchAuthor: searchAuthor, sameAuthor: sameAuthor, authorKey: authorKey, findPdf: findPdf, kindOf: kindOf, epmcToRef: epmcToRef, arxivEntries: arxivEntries };
})(typeof window !== 'undefined' ? window : global);

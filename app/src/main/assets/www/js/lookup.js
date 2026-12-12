/* Tesseract - online lookup of a DOI (doi.org / Crossref) or PubMed ID (NCBI E-utilities). The native side does the HTTP. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var M = TESS.model, P = TESS.parsers;

  var bridge = null, seq = 0, waiting = {};
  var CSL = 'application/vnd.citationstyles.csl+json';
  var EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';

  function init(b) { bridge = b; }

  /** Called by the event loop when the native side reports a finished request. */
  function onHttpEvent(ev) {
    var w = waiting[ev.id];
    if (!w) return;
    delete waiting[ev.id];
    clearTimeout(w.timer);
    w.done(ev);
  }

  function httpGet(url, accept, done) {
    var id = 'h' + (++seq);
    waiting[id] = {
      done: done,
      timer: setTimeout(function () {
        if (!waiting[id]) return;
        delete waiting[id];
        done({ status: 0, error: 'timeout' });
      }, 45000)
    };
    bridge.httpGet(id, url, accept || '');
  }

  function doiPath(doi) {
    return encodeURIComponent(doi).replace(/%2F/gi, '/').replace(/%3A/gi, ':');
  }

  function failure(ev, what) {
    if (ev.status === 404) return { kind: 'notfound', message: 'No record was found for ' + what + '.' };
    if (!ev.status) return { kind: 'network', message: 'The lookup service could not be reached. Check the internet connection and try again.' };
    return { kind: 'server', message: 'The lookup service answered with an error (' + ev.status + ') for ' + what + '.' };
  }

  function firstRef(text) {
    var res;
    try { res = P.parseAny(text, ''); } catch (e) { return null; }
    return res.refs.length ? res.refs[0] : null;
  }

  /** PubMed record for a PubMed ID. cb(err, ref) */
  function lookupPmid(pmid, cb) {
    httpGet(EUTILS + 'efetch.fcgi?db=pubmed&id=' + encodeURIComponent(pmid) + '&rettype=medline&retmode=text&tool=tesseract', 'text/plain', function (ev) {
      if (ev.status !== 200) { cb(failure(ev, 'PubMed ID ' + pmid)); return; }
      var ref = firstRef(ev.body || '');
      if (!ref || !ref.title) { cb({ kind: 'notfound', message: 'No record was found for PubMed ID ' + pmid + '.' }); return; }
      if (!ref.pmid) ref.pmid = String(pmid);
      cb(null, ref);
    });
  }

  /** Best effort: find the PubMed record that carries this DOI and use it to fill gaps (abstract, PubMed ID, keywords). */
  function enrichFromPubmed(ref, cb) {
    if (!ref.doi || ref.pmid || (ref.type !== 'article' && ref.type !== 'preprint')) { cb(ref); return; }
    var term = encodeURIComponent('"' + ref.doi + '"[AID]');
    httpGet(EUTILS + 'esearch.fcgi?db=pubmed&retmode=json&retmax=2&tool=tesseract&term=' + term, 'application/json', function (ev) {
      var ids = [];
      try { ids = JSON.parse(ev.body).esearchresult.idlist || []; } catch (e) { ids = []; }
      if (ev.status !== 200 || ids.length !== 1) { cb(ref); return; }
      lookupPmid(ids[0], function (err, pm) {
        if (err || !pm) { cb(ref); return; }
        if (pm.doi && pm.doi.toLowerCase() !== ref.doi.toLowerCase()) { cb(ref); return; }
        cb(M.mergeRefs(ref, pm).ref);
      });
    });
  }

  /** The PubMed record carrying this DOI, if there is exactly one. cb(err, ref) */
  function pubmedFor(doi, cb) {
    var term = encodeURIComponent('"' + doi + '"[AID]');
    httpGet(EUTILS + 'esearch.fcgi?db=pubmed&retmode=json&retmax=2&tool=tesseract&term=' + term, 'application/json', function (ev) {
      var ids = [];
      try { ids = JSON.parse(ev.body).esearchresult.idlist || []; } catch (e) { ids = []; }
      if (ev.status !== 200 || ids.length !== 1) { cb({ kind: 'notfound' }); return; }
      lookupPmid(ids[0], function (err, pm) {
        if (!err && pm && pm.doi && pm.doi.toLowerCase() !== doi.toLowerCase()) { cb({ kind: 'notfound' }); return; }
        cb(err, pm);
      });
    });
  }

  /** Metadata for a DOI: doi.org content negotiation (Crossref, DataCite and others), then the Crossref API as a fallback. cb(err, ref) */
  function lookupDoi(doi, cb) {
    function accept(text) {
      var ref = firstRef(text);
      if (!ref || !ref.title) return false;
      if (!ref.doi) ref.doi = doi;
      ref.source = 'doi';
      enrichFromPubmed(ref, function (full) { cb(null, full); });
      return true;
    }
    httpGet('https://doi.org/' + doiPath(doi), CSL, function (ev) {
      if (ev.status === 200 && accept(ev.body || '')) return;
      if (!ev.status) { cb(failure(ev, 'DOI ' + doi)); return; }
      httpGet('https://api.crossref.org/works/' + doiPath(doi), 'application/json', function (ev2) {
        if (ev2.status === 200 && accept(ev2.body || '')) return;
        cb(failure(ev.status === 404 || ev2.status === 404 ? { status: 404 } : ev2, 'DOI ' + doi));
      });
    });
  }

  /**
   * Resolve identifiers found in shared text (see parsers.findIdentifiers), one after another.
   * progress(done, total) is optional. cb(results) with results = [{ id, ref } | { id, error }].
   */
  function resolve(ids, progress, cb) {
    var dois = ids.dois || [], pmids = ids.pmids || [], jobs = [];
    if (pmids.length === 1 && dois.length === 1) {
      // a pasted citation names both: the PubMed record is the richer one, the DOI is the fallback
      jobs.push({ kind: 'pmid', id: pmids[0], fallback: dois[0] });
    } else {
      pmids.forEach(function (p) { jobs.push({ kind: 'pmid', id: p }); });
      dois.forEach(function (d) { jobs.push({ kind: 'doi', id: d }); });
    }
    jobs = jobs.slice(0, 150);
    var results = [], i = 0;
    function next() {
      if (progress) progress(i, jobs.length);
      if (i >= jobs.length) { cb(results); return; }
      var job = jobs[i++];
      function finish(err, ref) {
        results.push(err ? { id: job.id, kind: job.kind, error: err } : { id: job.id, kind: job.kind, ref: M.normalizeRef(ref) });
        next();
      }
      if (job.kind === 'doi') { lookupDoi(job.id, finish); return; }
      lookupPmid(job.id, function (err, ref) {
        if (err && job.fallback) { lookupDoi(job.fallback, finish); return; }
        finish(err, ref);
      });
    }
    next();
  }

  /**
   * A paper's page (a journal, publisher, PubMed Central or preprint server page): the DOI, PubMed ID or arXiv number it
   * names for itself, in the citation tags publishers add for Google Scholar (citation_doi, dc.identifier, prism.doi and
   * others) or its canonical link. Never a DOI from the page's text, which may be a cited paper's.
   * done({ dois: [], pmids: [] }), empty when the page names none or cannot be read.
   */
  function idsFromPage(url, done) {
    httpGet(url, 'text/html,application/xhtml+xml', function (ev) {
      var out = { dois: [], pmids: [], title: '' };
      if (!ev.status || ev.status >= 400 || !ev.body) { done(out); return; }
      var html = String(ev.body).slice(0, 600000);
      var head = html.split(/<\/head>/i)[0];
      function attr(tag, name) {
        var m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
        return m ? (m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]) : '';
      }
      function doiIn(v) {
        var m = /10\.\d{4,9}\/[^\s"<>]+/.exec(String(v || '').replace(/&amp;/g, '&'));
        var d = m ? TESS.util.cleanDoi(m[0]) : '';
        if (d && out.dois.indexOf(d) < 0) out.dois.push(d);
      }
      var DOI_TAGS = /^(citation_doi|dc\.identifier|dcterms\.identifier|prism\.doi|bepress_citation_doi|eprints\.doi|wkhealth_doi|rft_id|doi)$/i;
      (head.match(/<meta\b[^>]*>/gi) || []).forEach(function (tag) {
        var name = attr(tag, 'name') || attr(tag, 'property'), content = attr(tag, 'content');
        if (!name || !content) return;
        if (DOI_TAGS.test(name)) doiIn(content);
        else if (/^citation_pmid$/i.test(name) && /^\d{1,9}$/.test(content.trim()) && out.pmids.indexOf(content.trim()) < 0) out.pmids.push(content.trim());
        else if (/^citation_arxiv_id$/i.test(name) && /^\d{4}\.\d{4,5}/.test(content.trim())) doiIn('10.48550/arXiv.' + content.trim().replace(/v\d+$/, ''));
        // the paper's title, for a search when the page names no DOI: citation_title first, then og:title
        if (/^(citation_title|dc\.title)$/i.test(name)) out.title = content.trim();
        else if (/^og:title$/i.test(name) && !out.title) out.ogTitle = content.trim();
      });
      if (!out.title) {
        var t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
        out.title = out.ogTitle || (t ? t[1].replace(/\s+/g, ' ').trim() : '');
      }
      out.title = unescapeHtml(out.title).slice(0, 300);
      delete out.ogTitle;
      if (!out.dois.length) (head.match(/<link\b[^>]*>/gi) || []).forEach(function (tag) {
        if (/^canonical$/i.test(attr(tag, 'rel'))) doiIn(decodeURIComponentSafe(attr(tag, 'href')));
      });
      done(out);
    });
  }
  function unescapeHtml(s) {
    return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
      .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); });
  }

  /**
   * Papers whose title, else whose title or abstract, has these words as written (the text in quotes), from OpenAlex.
   * cb([ref]) with each ref's _from saying which matched; [] when nothing (or no connection).
   */
  function searchPhrase(text, cb) {
    var q = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/["\u201c\u201d,|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 250);
    if (q.length < 12 || !TESS.online || !TESS.online.oaToRef) { cb([]); return; }
    function ask(field, label, next) {
      httpGet('https://api.openalex.org/works?per-page=10&filter=' + field + '.search:' + encodeURIComponent('"' + q + '"'), 'application/json', function (ev) {
        var list = [];
        try { list = ev.status === 200 ? (JSON.parse(ev.body).results || []) : []; } catch (e) { list = []; }
        var refs = list.map(function (w) { var r = TESS.online.oaToRef(w); r._from = label; return r; }).filter(function (r) { return r && r.title; });
        if (refs.length || !next) cb(refs); else next();
      });
    }
    ask('title', 'Title matches', function () { ask('title_and_abstract', 'Title or abstract matches', null); });
  }
  function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

  TESS.lookup = { init: init, onHttpEvent: onHttpEvent, get: httpGet, idsFromPage: idsFromPage, searchPhrase: searchPhrase, lookupDoi: lookupDoi, lookupPmid: lookupPmid, pubmedFor: pubmedFor, resolve: resolve };
})(typeof window !== 'undefined' ? window : global);

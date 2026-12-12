/* Tesseract - a paper's full record, gathered from several sources and merged by DOI: OpenAlex, Crossref (with its
   notices: retractions, corrections and journal versions of preprints), PubMed and Semantic Scholar. Used when a paper
   is opened, so shared and received papers (which travel as title, journal and DOI only) show their abstract too. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, M = TESS.model, L = TESS.lookup, S = TESS.store;

  var OA = 'https://api.openalex.org/';
  var OA_SELECT = 'id,doi,display_name,publication_year,publication_date,type,authorships,primary_location,ids,abstract_inverted_index,best_oa_location,is_retracted,referenced_works_count';
  var SS = 'https://api.semanticscholar.org/graph/v1/paper/';
  var KEEP = 14 * 24 * 3600 * 1000, MAX = 120;
  var memory = {}, waiting = {};

  /** A preprint by its DOI or server. */
  var PREPRINT_DOI = /^10\.(1101|48550|21203|31234|20944|22541|31219|26434|36227|31730|2139\/ssrn)\//i;
  var PREPRINT_NAME = /^(biorxiv|medrxiv|arxiv|research square|preprints|ssrn|chemrxiv|psyarxiv|osf preprints|socarxiv|authorea|eartharxiv|techrxiv)\b/i;
  function isPreprint(r) {
    return r.type === 'preprint' || PREPRINT_DOI.test(r.doi || '') || PREPRINT_NAME.test(String(r.journal || '').trim());
  }

  function keyOf(ref) {
    var d = U.cleanDoi(ref.doi || '');
    return d ? 'doi:' + d.toLowerCase() : ref.pmid ? 'pmid:' + ref.pmid : '';
  }
  function doiPath(doi) { return encodeURIComponent(doi).replace(/%2F/gi, '/'); }

  var disk = null;   // meta records, read once
  function stored() {
    if (disk) return disk;
    try { var o = JSON.parse(S.getMeta('records', '') || '{}'); disk = o && typeof o === 'object' ? o : {}; } catch (e) { disk = {}; }
    return disk;
  }
  function keep(k, rec) {
    var all = stored();
    all[k] = rec;
    disk = all;
    var keys = Object.keys(all);
    if (keys.length > MAX) {
      keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0); });
      keys.slice(0, keys.length - MAX).forEach(function (x) { delete all[x]; });
    }
    try { S.setMeta('records', JSON.stringify(all)); } catch (e) { /* the record is still in memory */ }
  }

  /** The record already gathered (this visit or within two weeks), or null. */
  function known(ref) {
    var k = keyOf(ref);
    if (!k) return null;
    if (memory[k]) return memory[k];
    var o = stored()[k];
    if (o && Date.now() - (o.at || 0) < KEEP) { memory[k] = o; return o; }
    return null;
  }

  function invertedAbstract(inv) {
    if (!inv) return '';
    var words = [];
    Object.keys(inv).forEach(function (w) { (inv[w] || []).forEach(function (i) { words[i] = w; }); });
    return words.filter(function (w) { return w !== undefined; }).join(' ').trim();
  }
  /** Crossref abstracts are JATS: tags off, paragraphs kept, a leading "Abstract" dropped. */
  function jatsText(s) {
    return String(s || '').replace(/<\/(jats:)?(p|sec|title)>/gi, '\n\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').replace(/^\s*abstract\s*\n*/i, '').trim();
  }
  function cleanOrcid(s) { var m = /(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i.exec(String(s || '')); return m ? m[1].toUpperCase() : ''; }
  function surname(name) {
    var n = String(name || '');
    return U.fold(n.indexOf(',') >= 0 ? n.split(',')[0] : n.trim().split(/\s+/).pop() || '');
  }

  function getJson(url, cb) {
    L.get(url, 'application/json', function (ev) {
      var o = null;
      if (ev.status === 200) { try { o = JSON.parse(ev.body); } catch (e) { o = null; } }
      cb(o, ev.status);
    });
  }

  /** The other version of a paper (the journal version of a preprint, or its preprint): where it appeared and its free PDF. */
  function version(doi, cb) {
    getJson(OA + 'works/doi:' + doiPath(doi) + '?select=doi,display_name,primary_location,best_oa_location,locations,publication_date', function (w) {
      var loc = (w && w.primary_location) || {};
      // OpenAlex may answer a preprint's DOI with the journal version, the preprint being one of its locations
      if (w && U.cleanDoi(w.doi || '').toLowerCase() !== doi.toLowerCase()) {
        var low = doi.toLowerCase();
        loc = (w.locations || []).filter(function (l) {
          return String(l.landing_page_url || '').toLowerCase().indexOf(low) >= 0 || String(l.pdf_url || '').toLowerCase().indexOf(low) >= 0;
        })[0] || (w.locations || []).filter(function (l) { return l.version === 'submittedVersion' || (l.source && l.source.type === 'repository'); })[0] || {};
      } else if (w && w.best_oa_location && w.best_oa_location.pdf_url) loc = { source: loc.source, pdf_url: w.best_oa_location.pdf_url };
      var name = (loc.source && loc.source.display_name) || '';
      if (!name && /^10\.1101\//.test(doi)) name = 'bioRxiv or medRxiv';
      cb({ doi: doi, journal: M.cleanJournal ? M.cleanJournal(name) : name, date: (w && w.publication_date) || '',
        pdf: loc.pdf_url || '', url: M.bestUrl({ doi: doi }) });
    });
  }

  /**
   * Gathers the full record of a paper with a DOI or PubMed ID. cb(rec) with rec = { abstract, sources: [names],
   * orcids: [{ name, orcid }], retracted, notices: [as notices.check], references, pdf, published: { doi, journal, pdf, url } | null,
   * preprint: { doi, journal, pdf, url } | null }, or null when it has neither identifier.
   */
  function full(ref, cb) {
    var k = keyOf(ref);
    if (!k) { cb(null); return; }
    var have = known(ref);
    if (have) { cb(have); return; }
    if (waiting[k]) { waiting[k].push(cb); return; }
    waiting[k] = [cb];
    var doi = U.cleanDoi(ref.doi || '');
    var rec = { at: Date.now(), abstract: '', sources: [], orcids: [], retracted: false, notices: [], references: 0, pdf: '', published: null, preprint: null };
    var otherDoi = { published: '', preprint: '' };
    var crossref = null, steps = [];
    function orcid(name, id) {
      id = cleanOrcid(id);
      if (!id || !name) return;
      if (!rec.orcids.some(function (o) { return o.orcid === id || surname(o.name) === surname(name); })) rec.orcids.push({ name: name, orcid: id });
    }
    function from(name) { if (rec.sources.indexOf(name) < 0) rec.sources.push(name); }

    // OpenAlex and Crossref asked at the same time (not one after the other), then read in that order (OpenAlex's
    // abstract first)
    if (doi) steps.push(function (next) {
      var got = 0, oaW = null, crM = null, both = /^10\.48550\//i.test(doi) ? 1 : 2;
      function done() {
        if (++got < both) return;
        var w = oaW;
        if (w) {
          from('OpenAlex');
          rec.abstract = invertedAbstract(w.abstract_inverted_index);
          if (rec.abstract) rec.abstractFrom = 'OpenAlex';
          rec.retracted = !!w.is_retracted;
          rec.references = w.referenced_works_count || 0;
          rec.pdf = (w.best_oa_location && w.best_oa_location.pdf_url) || '';
          (w.authorships || []).forEach(function (a) { if (a.author) orcid(a.author.display_name, a.author.orcid); });
        }
        var m = crM;
        if (m) {
          crossref = m;
          from('Crossref');
          if (!rec.abstract && m.abstract) { rec.abstract = jatsText(m.abstract); rec.abstractFrom = 'Crossref'; }
          (m.author || []).forEach(function (a) { if (a.ORCID) orcid([a.given, a.family].filter(Boolean).join(' '), a.ORCID); });
          if (!rec.references) rec.references = m['reference-count'] || (m.reference || []).length || 0;
          var rel = m.relation || {};
          (rel['is-preprint-of'] || []).forEach(function (r) { if (r['id-type'] === 'doi' && r.id && !otherDoi.published) otherDoi.published = U.cleanDoi(r.id); });
          (rel['has-preprint'] || []).forEach(function (r) { if (r['id-type'] === 'doi' && r.id && !otherDoi.preprint) otherDoi.preprint = U.cleanDoi(r.id); });
        }
        next();
      }
      getJson(OA + 'works/doi:' + doiPath(doi) + '?select=' + OA_SELECT, function (w) { oaW = w; done(); });
      if (both === 2) getJson('https://api.crossref.org/works/' + doiPath(doi), function (o) { crM = o && o.message; done(); });
    });
    // notices: retractions, corrections, the journal version of a preprint (bioRxiv, arXiv)
    // (a paper of your library checked in the last 14 days: its notices as they are, not asked again)
    var fresh = ref.checked && Date.now() - Number(ref.checked) < 14 * 86400000 && Array.isArray(ref.notices);
    if (doi && TESS.notices && fresh) steps.push(function (next) {
      rec.notices = ref.notices.slice();
      if (rec.notices.some(function (n) { return n.type === 'retraction' || n.type === 'withdrawal' || n.type === 'removal'; })) rec.retracted = true;
      rec.notices.forEach(function (n) { if (n.type === 'published' && n.doi && !otherDoi.published) otherDoi.published = n.doi; });
      next();
    });
    if (doi && TESS.notices && !fresh) steps.push(function (next) {
      TESS.notices.check({ doi: doi, journal: ref.journal, publisher: ref.publisher }, function (list) {
        rec.notices = list || [];
        if (rec.notices.some(function (n) { return n.type === 'retraction' || n.type === 'withdrawal' || n.type === 'removal'; })) rec.retracted = true;
        rec.notices.forEach(function (n) { if (n.type === 'published' && n.doi && !otherDoi.published) otherDoi.published = n.doi; });
        next();
      }, crossref);
    });
    // PubMed: the abstract, when the others have none
    steps.push(function (next) {
      if (rec.abstract) { next(); return; }
      function take(err, pm) {
        if (!err && pm && pm.abstract) { rec.abstract = pm.abstract; rec.abstractFrom = 'PubMed'; from('PubMed'); }
        next();
      }
      if (ref.pmid) { L.lookupPmid(ref.pmid, take); return; }
      if (!doi || !L.pubmedFor) { next(); return; }
      L.pubmedFor(doi, take);
    });
    // Semantic Scholar: the last resort for an abstract, and ORCID-less author lists stay as they are
    steps.push(function (next) {
      if (rec.abstract) { next(); return; }
      var id = doi ? 'DOI:' + doi : 'PMID:' + ref.pmid;
      getJson(SS + encodeURIComponent(id).replace(/%3A/i, ':').replace(/%2F/gi, '/') + '?fields=abstract,tldr,openAccessPdf,externalIds', function (p) {
        if (p) {
          if (p.abstract) { rec.abstract = String(p.abstract).trim(); rec.abstractFrom = 'Semantic Scholar'; from('Semantic Scholar'); }
          else if (p.tldr && p.tldr.text) { rec.summary = String(p.tldr.text).trim(); from('Semantic Scholar'); }
          if (!rec.pdf && p.openAccessPdf && p.openAccessPdf.url) rec.pdf = p.openAccessPdf.url;
        }
        next();
      });
    });
    // the other version: a preprint's journal version, or a journal paper's preprint
    steps.push(function (next) {
      var which = isPreprint(ref) ? 'published' : 'preprint';
      var d = otherDoi[which];
      if (!d || d.toLowerCase() === doi.toLowerCase()) { next(); return; }
      version(d, function (v) { rec[which] = v; next(); });
    });
    var i = 0;
    (function next() {
      if (i < steps.length) { steps[i++](next); return; }
      memory[k] = rec;
      if (rec.sources.length) keep(k, rec);
      var list = waiting[k] || [];
      delete waiting[k];
      list.forEach(function (f) { try { f(rec); } catch (e) { /* one listener failing leaves the others */ } });
    })();
  }

  /** A record's ORCID for an author name (matched by surname and first initial), or ''. */
  function orcidOf(rec, name) {
    if (!rec || !rec.orcids || !rec.orcids.length) return '';
    var s = surname(name), p = String(name).split(','), given = U.fold(p.length > 1 ? p[1] : String(name).split(/\s+/)[0]).charAt(0);
    var hit = rec.orcids.filter(function (o) {
      if (surname(o.name) !== s) return false;
      var og = U.fold(String(o.name).split(/\s+/)[0]).charAt(0);
      return !given || !og || og === given;
    });
    return hit.length === 1 ? hit[0].orcid : '';
  }

  /**
   * Papers from several sources, as one list: the same DOI (or the same PubMed ID) once, its fields merged, the
   * first one's order kept.
   */
  function mergeByDoi(list) {
    var out = [], at = {};
    (list || []).forEach(function (r) {
      var k = keyOf(r);
      if (k && at[k] !== undefined) {
        var a = out[at[k]];
        var m = M.mergeRefs(a, r).ref;
        m._pdf = U.uniq((a._pdf || []).concat(r._pdf || []));
        m._free = a._free || r._free;
        out[at[k]] = m;
        return;
      }
      if (k) at[k] = out.length;
      out.push(r);
    });
    return out;
  }

  /** "Same paper" key for a preprint and its journal version: the folded title and the first author's surname. */
  function versionKey(r) {
    var t = U.fold(r.title || '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (t.length < 25) return '';
    return t.slice(0, 140) + '|' + surname((r.authors || [])[0] || '');
  }

  TESS.records = { full: full, known: known, orcidOf: orcidOf, mergeByDoi: mergeByDoi, isPreprint: isPreprint, versionKey: versionKey, keyOf: keyOf, jatsText: jatsText };
})(typeof window !== 'undefined' ? window : global);

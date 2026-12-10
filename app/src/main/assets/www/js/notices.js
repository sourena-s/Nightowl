/* Tesseract - post-publication notices: retractions, corrections and expressions of concern (Crossref,
   which includes the Retraction Watch database), and journal versions of preprints. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, L = TESS.lookup, S = TESS.store;

  var LABELS = {
    retraction: 'Retracted', withdrawal: 'Withdrawn', removal: 'Removed', 'expression_of_concern': 'Expression of concern',
    correction: 'Corrected', corrigendum: 'Corrected', erratum: 'Corrected', addendum: 'Addendum', clarification: 'Clarified',
    'new_version': 'New version', 'partial_retraction': 'Partly retracted', 'reinstatement': 'Reinstated'
  };
  var SEVERE = { retraction: 1, withdrawal: 1, removal: 1, 'partial_retraction': 1, 'expression_of_concern': 1 };

  function label(type) {
    type = String(type || '').toLowerCase().replace(/[\s-]+/g, '_');
    return LABELS[type] || (type ? type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ') : 'Updated');
  }

  function dateOf(o) {
    var dp = o && (o.updated || o.issued || o.created);
    dp = dp && dp['date-parts'] && dp['date-parts'][0];
    return dp ? dp.map(function (x, i) { return i ? U.pad2(x) : String(x); }).join('-') : '';
  }

  function crossrefPath(doi) {
    return encodeURIComponent(doi).replace(/%2F/gi, '/');
  }

  /** cb(list) with entries { type, label, severe, doi, date } or { type: 'published', doi }. crossref: its record of
   *  the paper, when already fetched (records.full), so it is not asked twice. */
  function fromCrossref(m, notice, add) {
    (m['updated-by'] || []).forEach(function (u) { notice(u.type, u.DOI, dateOf(u)); });
    ((m.relation && m.relation['is-preprint-of']) || []).forEach(function (r) {
      if (r['id-type'] === 'doi' && r.id) add({ type: 'published', label: 'Published', severe: false, doi: U.cleanDoi(r.id) });
    });
  }
  function check(ref, cb, crossref) {
    var out = [], seen = {}, steps = [];
    function add(n) {
      var k = n.type + '|' + (n.doi || '').toLowerCase();
      if (seen[k]) return;
      seen[k] = true;
      out.push(n);
    }
    function notice(type, doi, date) {
      var t = String(type || '').toLowerCase().replace(/[\s-]+/g, '_');
      add({ type: t, label: label(t), severe: !!SEVERE[t], doi: doi || '', date: date || '' });
    }
    var doi = (ref.doi || '').toLowerCase();
    var arxiv = /^10\.48550\/arxiv\.(.+)$/i.exec(ref.doi || '');
    if (doi && !arxiv) {
      steps.push(function (next) {
        if (crossref) { fromCrossref(crossref, notice, add); next(); return; }
        L.get('https://api.crossref.org/works/' + crossrefPath(ref.doi), 'application/json', function (ev) {
          try { fromCrossref(JSON.parse(ev.body).message, notice, add); } catch (e) { /* nothing known */ }
          next();
        });
      });
      steps.push(function (next) {
        L.get('https://api.crossref.org/works?rows=20&select=DOI,update-to,type&filter=updates:' + encodeURIComponent(ref.doi), 'application/json', function (ev) {
          try {
            (JSON.parse(ev.body).message.items || []).forEach(function (it) {
              (it['update-to'] || []).forEach(function (u) {
                if (String(u.DOI || '').toLowerCase() === doi) notice(u.type, it.DOI, dateOf(u));
              });
            });
          } catch (e) { /* nothing known */ }
          next();
        });
      });
    }
    if (/^10\.1101\//.test(doi)) {
      steps.push(function (next) {
        var server = /medrxiv/i.test((ref.journal || '') + (ref.publisher || '')) ? 'medrxiv' : 'biorxiv';
        L.get('https://api.biorxiv.org/details/' + server + '/' + ref.doi, 'application/json', function (ev) {
          try {
            var col = JSON.parse(ev.body).collection || [];
            var last = col[col.length - 1];
            if (last && last.published && last.published !== 'NA') add({ type: 'published', label: 'Published', severe: false, doi: U.cleanDoi(last.published) });
          } catch (e) { /* nothing known */ }
          next();
        });
      });
    }
    if (arxiv) {
      steps.push(function (next) {
        L.get('https://export.arxiv.org/api/query?id_list=' + encodeURIComponent(arxiv[1]), 'application/atom+xml', function (ev) {
          var m = /<arxiv:doi[^>]*>\s*([^<\s]+)\s*</.exec(ev.body || '');
          if (m) add({ type: 'published', label: 'Published', severe: false, doi: U.cleanDoi(m[1]) });
          next();
        });
      });
    }
    var i = 0;
    (function next() {
      if (i < steps.length) { steps[i++](next); return; }
      cb(out);
    })();
  }

  /** The most important notice, for a badge. */
  function headline(list) {
    if (!list || !list.length) return null;
    var severe = list.filter(function (n) { return n.severe; });
    if (severe.length) return severe[0];
    var other = list.filter(function (n) { return n.type !== 'published'; });
    return other[0] || list[0];
  }

  // ---------------------------------------------------------------- background queue

  var running = false, onChange = null;

  function checkOne(id, done) {
    var ref = S.get(id);
    if (!ref) { done(); return; }
    check(ref, function (list) {
      var before = JSON.stringify(ref.notices || []), same = before === JSON.stringify(list || []);
      S.setNotices(id, list, same);
      if (onChange && !same) onChange(id, list);
      done();
    });
  }

  /** Looks at references not checked for two weeks, a few at a time, politely spaced. */
  function sweep(changed) {
    if (changed) onChange = changed;
    if (running) return;
    running = true;
    var ids = S.dueForCheck(Date.now() - 14 * 24 * 3600 * 1000, 25), i = 0;
    (function next() {
      if (i >= ids.length) { running = false; return; }
      checkOne(ids[i++], function () { root.setTimeout(next, 800); });
    })();
  }

  TESS.notices = { check: check, checkOne: checkOne, sweep: sweep, headline: headline, label: label };
})(typeof window !== 'undefined' ? window : global);

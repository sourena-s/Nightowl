  // =====================================================================
  // Import papers: links or DOIs pasted as text, or a folder of PDFs; each found paper is ticked to add
  // =====================================================================

  /** DOIs and PubMed IDs in pasted text: DOIs and doi.org links, publisher pages that carry the DOI, PubMed, arXiv, Nature. */
  function idsFromText(text) {
    var dois = [], pmids = [], misses = [];
    String(text || '').split(/[\s<>"]+/).forEach(function (t) {
      t = t.replace(/^[(\[{'`]+|[)\]}'`.,;:]+$/g, '');
      if (!t) return;
      var m;
      if ((m = /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i.exec(t)) || (m = /^arxiv:\s*(\d{4}\.\d{4,5})/i.exec(t))) { dois.push('10.48550/arxiv.' + m[1]); return; }
      if ((m = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d{4,9})/i.exec(t)) || (m = /^pmid:?(\d{4,9})$/i.exec(t))) { pmids.push(m[1]); return; }
      var d = U.cleanDoi(t);
      if (d) {
        // bioRxiv and medRxiv links carry the version and the page after the DOI
        if (/^10\.1101\//.test(d)) d = d.replace(/v\d+(?:[./].*)?$/i, '').replace(/\.(?:full|abstract|pdf).*$/i, '');
        dois.push(d.replace(/\.(?:pdf|full|abstract)$/i, ''));
        return;
      }
      if ((m = /nature\.com\/articles\/([a-z0-9][a-z0-9.-]+)/i.exec(t))) { dois.push('10.1038/' + m[1].replace(/\.pdf$/i, '')); return; }
      if (/^https?:\/\//i.test(t)) misses.push(t);
    });
    return { dois: U.uniq(dois.map(function (x) { return x.toLowerCase(); })), pmids: U.uniq(pmids), misses: U.uniq(misses) };
  }

  var importScreen = null;   // the open Import papers screen, for the folder events

  function openImportPapers() {
    var area = h('textarea.input.import-area', { rows: '7', 'aria-label': 'Links or DOIs', placeholder: 'Paste links to papers (any publisher, PubMed, bioRxiv, arXiv) or DOIs, one or many' });
    var status = h('p.import-status');
    var find = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
      var ids = idsFromText(area.value);
      var n = ids.dois.length + ids.pmids.length;
      if (!n) { D.toast(ids.misses.length ? 'No DOI could be read from those links. Paste the DOI itself, or the PubMed link.' : 'Paste at least one link or DOI'); return; }
      openPickList('Papers found', null, 'Looking up ' + plural(n, 'paper') + '\u2026', function (cb) {
        L.resolve(ids, null, function (results) {
          var refs = results.filter(function (x) { return x.ref; }).map(function (x) { return x.ref; });
          var dup = S.checkDuplicates(refs);
          refs.forEach(function (r, i) { r._inLibrary = dup[i]; });
          var failed = results.filter(function (x) { return !x.ref; }).length;
          cb({ results: refs, failed: failed, misses: ids.misses.length, note: 'None of these could be found: check the internet connection and the links.' });
        });
      }, function (res) {
        var parts = [plural(res.results.length, 'paper') + ' found. Untick any you do not want, then add.'];
        if (res.failed) parts.push(plural(res.failed, 'DOI') + ' could not be looked up.');
        if (res.misses) parts.push(plural(res.misses, 'link') + ' had no DOI in it: paste the DOI instead.');
        return parts.join(' ');
      }, { preselect: true });
    }) }, icon('search', 18), 'Find these papers');
    var folder = h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(function () {
      if (!bridge.pickPdfFolder) { D.toast('This version cannot read folders.'); return; }
      status.textContent = '';
      bridge.pickPdfFolder();
    }) }, icon('file', 18), WEB ? 'Choose PDFs or a folder of them' : 'Choose a folder of PDFs');
    var form = h('div.form',
      h('p.form-lead', 'Paste links or DOIs, then tick which to add.'),
      h('label.field', area), find,
      h('h2.form-section', 'From a folder'),
      h('p.form-lead', WEB ? 'Each PDF is looked up (up to 100 MB each); tick which to add.' : 'Each PDF is looked up (up to 100 MB each, subfolders too); tick which to add.'),
      folder, status,
      h('h2.form-section', 'From a file'),
      h('p.form-lead', 'A backup or profile (.zip or .json). Adds what is missing; nothing is overwritten.'),
      h('button.btn.btn-outline.btn-block.import-profile', { type: 'button', onclick: guard(function () { bridge.pickRestore(); }) }, icon('shelf', 18), 'Choose a file'),
      bridge.pickPdfsBack ? [h('h2.form-section', 'PDFs for your papers'),
        h('p.form-lead', 'Papers without a PDF get the file of the same name.'),
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(function () { pickPdfsBack(missingPdfs(null)); }) }, icon('file', 18), 'Choose a folder')] : null);
    var v = frame('Import', null, form);
    v.status = status;
    importScreen = v;
    v.onClose = function () { if (importScreen === v) importScreen = null; };
    push(v);
    root.setTimeout(function () { area.focus(); }, 80);
  }

  function folderProgress(ev) {
    var text = 'Reading PDF ' + (ev.done + 1) + ' of ' + ev.total + (ev.name ? ': ' + ev.name : '');
    if (importScreen && importScreen.status) importScreen.status.textContent = text;
    else if (!ev.done) D.toast('Reading the PDFs in the folder\u2026');
  }

  /** Which paper a PDF from a folder is: by its DOI, else by the title it carries or its file name (OpenAlex). */
  function identify(item, cb) {
    var doi = U.cleanDoi(item.doi || '');
    if (doi) { L.lookupDoi(doi, function (err, ref) { if (!err && ref) cb(M.normalizeRef(ref), true); else byTitle(); }); return; }
    byTitle();
    function byTitle() {
      var q = (item.title && item.title.length > 12 ? item.title : String(item.name || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ')).trim();
      if (q.length < 12 || /^\d+$/.test(q)) { cb(null, false); return; }
      L.get('https://api.openalex.org/works?per-page=1&search=' + encodeURIComponent(q.slice(0, 200)), 'application/json', function (ev) {
        try {
          var w = ev.status === 200 ? JSON.parse(ev.body).results[0] : null;
          if (!w) { cb(null, false); return; }
          var r = O.oaToRef(w);
          cb(r, false);
        } catch (e) { cb(null, false); }
      });
    }
  }

  function folderPdfs(ev) {
    var items = ev.items || [];
    if (importScreen && importScreen.status) importScreen.status.textContent = '';
    if (!items.length) { D.toast(ev.skipped ? 'No PDFs under 100 MB in that folder.' : 'No PDFs in that folder.'); return; }
    var kept = {};
    openPickList('PDFs in the folder', null, 'Finding ' + plural(items.length, 'paper') + '\u2026', function (cb) {
      var out = [], i = 0;
      (function next() {
        if (i >= items.length) {
          var dup = S.checkDuplicates(out);
          out.forEach(function (r, k) { r._inLibrary = dup[k]; });
          cb({ results: out, note: 'None of these PDFs could be identified.' });
          return;
        }
        var it = items[i++];
        identify(it, guard(function (ref, sure) {
          var r = ref || M.normalizeRef({ type: 'article', title: String(it.name || 'Untitled').replace(/\.pdf$/i, '') });
          r._file = it.file || '';
          r._fileName = it.name || '';
          r._size = it.size || 0;
          r._unsure = !sure;
          r._from = it.name + (ref ? (sure ? '' : ' \u2013 matched by title, check it') : ' \u2013 not identified');
          out.push(r);
          next();
        }));
      })();
    }, function (res) {
      return plural(res.results.length, 'PDF') + ' read' + (ev.skipped ? ' (' + plural(ev.skipped, 'file') + ' skipped: over 100 MB or unreadable)' : '') +
        '. Papers matched by title are not ticked: check them first.';
    }, {
      preselect: true,
      onAdd: function (ref, id) {
        if (!ref._file || !id) return;
        var cur = S.get(id);
        if (cur && !cur.pdf) { S.setPdf(id, ref._file, ref._fileName, ref._size); kept[ref._file] = 1; }
      },
      onClose: function (rows) {
        rows.forEach(function (x) { if (x.ref._file && !kept[x.ref._file]) bridge.deleteFile(x.ref._file); });
      }
    });
  }

  function tagSuggestions(ref) {
    var mine = ref && ref.tags ? ref.tags.slice() : [];
    S.tagCounts().forEach(function (t) { if (mine.map(U.fold).indexOf(U.fold(t.tag)) < 0) mine.push(t.tag); });
    return mine.slice(0, 12);
  }

  /**
   * One author's papers, newest first. The person is identified through the paper the name was tapped on, so
   * other people with the same name are left out; without that, people with the name are offered to choose from.
   */
  function openAuthor(name, ref) {
    var b = D.busy('Finding ' + displayName(name) + '\u2026');
    O.resolveAuthor(ref || null, name, guard(function (res) {
      b.close();
      if (res.error) { D.dialog({ title: 'Author not found', body: res.error, cancel: 'Close' }); return; }
      if (res.author) { openPerson(res.author, ref); return; }
      if (!res.candidates.length) { D.dialog({ title: 'Author not found', body: 'OpenAlex knows nobody called ' + displayName(name) + '.', cancel: 'Close' }); return; }
      D.actionSheet('Which ' + displayName(name) + '?', res.candidates.map(function (a) {
        return { icon: 'person', label: a.name, hint: [a.institution, a.works ? plural(a.works, 'paper') : '', a.topics.slice(0, 2).join(', ')].filter(function (x) { return x; }).join(' \u2013 '),
          action: guard(function () { openPerson(a, ref); }) };
      }));
    }));
  }

  /** keywords: show only the papers mentioning any of them (with a way to see everything). */
  function openPerson(author, ref, keywords) {
    keywords = keywords || [];
    var card = null;
    var view = openPickList(author.name, null,
      'Finding papers by ' + author.name + '\u2026',
      function (cb) {
        O.authorWorks(author.id, function (res) {
          cb(res);
          if (card && res && res.results) card.works(res.results);
        }, keywords);
      },
      function (res) {
        return plural(res.results.length, 'paper') + (keywords.length ? ' mentioning ' + keywords.join(' or ') : '') + ', newest first. ' + (res.note || '');
      });
    // profile first: portrait, who they are, Read and Follow; then their papers
    var readBtn = followButton(function (kw, senior) { return O.authorFollow(author, kw, senior); }, tagSuggestions(ref), keywords);
    readBtn.classList.remove('btn-quiet');
    readBtn.classList.add('btn-outline');
    var about = [author.institution, author.orcid ? 'ORCID ' + author.orcid : '', author.topics.join(', ')].filter(function (x) { return x; });
    card = TESS.people ? TESS.people.authorCard(author, readBtn, about.join(' \u2013 ')) : null;
    var head = h('div.person-head',
      card ? card.node : [about.length ? h('p.person', about.join(' \u2013 ')) : null, readBtn],
      keywords.length ? h('button.btn.btn-quiet.person-all', { type: 'button', onclick: guard(function () { pop(); openPerson(author, ref, []); }) },
        'Show all ' + (author.works ? author.works + ' ' : '') + 'papers') : null,
      h('h2.section-title.papers-title', 'Papers'));
    view.body.insertBefore(head, view.body.firstChild);
  }


  /** What a paper cites, or what cites it. */
  function openCitations(ref, which) {
    openPickList(which === 'citations' ? 'Cited by' : 'References', null,
      which === 'citations' ? 'Finding papers that cite this one\u2026' : 'Finding the papers it cites\u2026',
      function (cb) { O.citations(ref, which, cb); },
      function (res) {
        var have = res.results.filter(function (r) { return r._inLibrary !== null; }).length;
        return plural(res.results.length, 'paper') + (which === 'citations' ? ' cite this one, newest first' : ' in its reference list') +
          (have ? ', ' + have + ' already in your library' : '') + '. ' + (res.note || '');
      });
  }

  // =====================================================================
  // Downloading PDFs
  // =====================================================================

  var downloads = {}, dlSeq = 0;

  function folderInfo() {
    try { return JSON.parse(bridge.folderInfo()); } catch (e) { return { label: 'Download/Tesseract/pdf', custom: false }; }
  }

  /** The first time, say where downloads go and let the user pick another folder. */
  function ensureFolder(then) {
    if (S.getMeta('folder_asked', '') === '1') {
      if (folderInfo().needsPermission) bridge.requestStorage();
      then();
      return;
    }
    var info = folderInfo();
    D.dialog({
      title: 'Where should PDFs go?',
      body: 'Downloaded PDFs are attached to their reference and a copy is saved in ' + info.label + '. You can change this any time in Export and settings.',
      confirm: 'Use ' + info.label, cancel: 'Choose a folder',
      onConfirm: guard(function () {
        S.setMeta('folder_asked', '1');
        if (folderInfo().needsPermission) bridge.requestStorage();
        then();
      }),
      onCancel: guard(function () {
        S.setMeta('folder_asked', '1');
        pendingAfterFolder = then;
        bridge.pickFolder();
      })
    });
  }
  var pendingAfterFolder = null;

  /** Opens the paper's PDF; when the file is gone, forgets it and looks for the PDF again. */
  function openOrRefind(id) {
    var r = S.get(id);
    if (!r) return;
    var res = JSON.parse(bridge.openPdf(r.pdf, M.pdfDisplayName(r)));
    if (!res.error) return;
    S.setPdf(id, '', '', 0);
    refreshPrivate();
    if (r.doi || r.pmid || r.pmcid || r.url) { D.toast('The PDF was not on this phone any more. Looking for it again\u2026'); getPdf(id, []); }
    else D.toast('The PDF was not on this phone any more. Attach it again from the paper\u2019s menu.');
  }

  // PDFs being fetched in the background, by paper id: { text }. Their PDF buttons say so; the app stays usable.
  var pdfJobs = {};
  function pdfStatus(id, text) {
    if (text) pdfJobs[id] = { text: text, pct: -1 }; else delete pdfJobs[id];
    swapPdfButton(id);
  }
  /** How far a download has come: fills the PDF button in place. */
  function pdfProgress(ev) {
    var d = downloads[ev.token];
    if (!d || !pdfJobs[d.id]) return;
    var pct = ev.total > 0 ? Math.max(1, Math.min(100, Math.round(100 * ev.done / ev.total))) : -1;
    pdfJobs[d.id].pct = pct;
    var nodes = doc.querySelectorAll('.pcard[data-ref="' + d.id + '"] .pcard-pdf.is-busy');
    for (var i = 0; i < nodes.length; i++) {
      if (pct < 0) continue;
      nodes[i].classList.add('has-pct');
      nodes[i].style.setProperty('--p', pct + '%');
      var t = nodes[i].querySelector('.pdf-bar-text');
      if (t) t.textContent = 'PDF ' + pct + '%';
    }
  }
  /** Redraws a paper's PDF button in place, so an open paper stays open. */
  function swapPdfButton(id) {
    var r = S.get(id);
    var nodes = doc.querySelectorAll('.pcard[data-ref="' + id + '"] .pcard-pdf');
    for (var i = 0; i < nodes.length && r; i++) nodes[i].parentNode.replaceChild(pdfTag(r), nodes[i]);
  }
  /** Stands in for the old blocking progress window: the same set/close, shown on the paper's PDF button instead. */
  function backgroundBusy(id) {
    pdfStatus(id, 'Finding PDF\u2026');
    return { set: function (t) { pdfStatus(id, /browser/.test(t) ? 'Checking\u2026' : 'Downloading\u2026'); }, close: function () { pdfStatus(id, null); } };
  }

  var WEB = false;   // running as a web page (iPhone, any browser): no PDFs are kept; they open online

  /** On the web: the free copy opens in a new tab. The tab is opened at once (browsers block it later), then sent on. */
  function openPdfOnline(ref, hints) {
    var tab = root.open('', '_blank');
    if (tab) { try { tab.document.title = 'Finding the PDF\u2026'; tab.document.body.innerHTML = '<p style="font:16px system-ui;padding:24px;color:#888">Finding a free copy\u2026</p>'; } catch (e) { /* cross-origin */ } }
    ref._pdf = hints || [];
    O.findPdf(ref, guard(function (urls) {
      var url = urls[0] || M.bestUrl(ref);
      if (!url) { if (tab) tab.close(); D.toast('No free copy was found, and there is no article page to open.'); return; }
      if (tab) {
        if (!urls.length) D.toast('No free PDF was found; opening the article page.');
        tab.location.href = url;
      } else {
        // no tab was allowed: a tap opens it (a tap may open a page where a delayed opening is blocked)
        D.toast(urls.length ? 'A free copy was found.' : 'No free PDF was found; the article page is ready.', 'Open', function () { root.open(url, '_blank', 'noopener'); });
      }
    }));
  }

  function getPdf(id, hints) {
    var ref = S.get(id);
    if (!ref) return;
    if (WEB) { openPdfOnline(ref, hints); return; }
    if (pdfJobs[id]) return;
    ensureFolder(guard(function () {
      ref._pdf = hints || [];
      var b = backgroundBusy(id);   // the PDF button shows how far it has come
      O.findPdf(ref, guard(function (urls) {
        if (!urls.length) {
          b.close();
          noPdf(ref, 'No free copy of this article was found.');
          return;
        }
        b.set('Downloading the PDF\u2026');
        var token = 'd' + (++dlSeq);
        downloads[token] = { id: id, busy: b, timer: root.setTimeout(function () {
          if (!downloads[token]) return;
          delete downloads[token];
          b.close();
          noPdf(ref, 'The download took too long.');
        }, 240000) };
        bridge.downloadPdf(token, JSON.stringify(urls), M.pdfDisplayName(ref));
      }));
    }));
  }

  /** The PDF could not be fetched: a note at the bottom (the app stays usable), with the article page one tap away. */
  function noPdf(ref, why) {
    var url = M.bestUrl(ref);
    var t = String(ref.title || 'this paper');
    if (t.length > 50) t = t.slice(0, 48) + '\u2026';
    if (url) D.toast('No PDF for \u201c' + t + '\u201d. ' + why, 'Article page', guard(function () { bridge.openUrl(url); }));
    else D.toast('No PDF for \u201c' + t + '\u201d. ' + why);
  }

  function downloaded(ev) {
    var job = downloads[ev.token];
    if (!job) { if (ev.ok) bridge.deleteFile(ev.file); return; }
    if (!ev.ok && ev.checkUrl && !job.viaBrowser) {
      // the site wants a browser check (bioRxiv, medRxiv): fetch it through the in-app browser
      job.viaBrowser = true;
      job.busy.set('The site asks for a browser check\u2026');
      root.clearTimeout(job.timer);
      job.timer = root.setTimeout(function () {
        if (!downloads[ev.token]) return;
        delete downloads[ev.token];
        job.busy.close();
      }, 300000);
      var r0 = S.get(job.id);
      bridge.fetchInBrowser(ev.token, ev.checkUrl, r0 ? M.pdfDisplayName(r0) : 'article.pdf');
      return;
    }
    delete downloads[ev.token];
    root.clearTimeout(job.timer);
    job.busy.close();
    var ref = S.get(job.id);
    if (!ev.ok || !ref) {
      if (ev.ok) bridge.deleteFile(ev.file);
      if (ref) noPdf(ref, ev.message || 'The download failed.');
      return;
    }
    var old = S.setPdf(job.id, ev.file, M.pdfDisplayName(ref), ev.size || 0);
    if (old) bridge.deleteFile(old);
    refreshLibrary(false);
    swapPdfButton(job.id);
    var cur = top();
    if (cur && cur.refId === job.id && cur.onShow) cur.onShow();
    var msg = ev.savedTo ? 'PDF attached and saved to ' + ev.savedTo : 'PDF attached. ' + (ev.saveProblem || '');
    if (T.configured() && !(T.settings().auto)) D.toast(msg, 'Summarize', guard(function () { openSummary(job.id); }));
    else D.toast(msg);
    autoSuggest(job.id);
  }

  /**
   * The OpenAlex key: OpenAlex answers without one only a few times a day; a free key (openalex.org, Settings, API)
   * gives ten times more. Saving checks the key with OpenAlex and shows what is left of the day.
   */
  function openOpenAlexKey(onDone) {
    var input = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Paste your key here', 'aria-label': 'OpenAlex API key' });
    input.value = S.getMeta('openalex_key', '');
    var status = h('p.form-lead.oa-status');
    function check(key) {
      D.clear(status);
      status.appendChild(h('span', 'Checking with OpenAlex\u2026'));
      L.get('https://api.openalex.org/rate-limit?api_key=' + encodeURIComponent(key), 'application/json', guard(function (ev) {
        D.clear(status);
        var r = null;
        try { r = ev.status === 200 ? JSON.parse(ev.body).rate_limit : null; } catch (e) { r = null; }
        if (!r) { status.appendChild(h('span.is-warn', ev.status === 401 || ev.status === 403 ? 'OpenAlex does not know this key. Check that it is copied whole, and that the activation email was opened.' : 'OpenAlex could not be reached to check the key.')); return; }
        var left = Number(r.daily_remaining_usd), all = Number(r.daily_budget_usd);
        status.appendChild(h('span', 'Key works. Left today: ' + (isNaN(left) ? '?' : Math.round(left * 100) + '%') + (isNaN(all) || isNaN(left) || !all ? '' : ' of the daily allowance') + '.'));
      }));
    }
    var view = frame('OpenAlex key', null, h('div.form',
      h('p.form-lead', 'New papers from the authors and journals you read, citation lists and author searches come from OpenAlex. Without a key it answers only a few times a day; with a free key, ten times more.'),
      h('ol.oa-steps',
        h('li', 'Open openalex.org and make a free account (about 30 seconds).'),
        h('li', 'In Settings, API, copy your key.'),
        h('li', 'Paste it below and save.')),
      h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(function () { bridge.openUrl('https://openalex.org/settings/api'); }) }, icon('open', 18), 'Get a free key at openalex.org'),
      h('label.field', h('span.field-label', 'Your OpenAlex key'), input),
      status),
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        var k = input.value.trim();
        S.setMeta('openalex_key', k);
        if (onDone) onDone();
        if (!k) { pop(); return; }
        check(k);
        feedNow('after you added an OpenAlex key');
      }) }, 'Save'));
    if (input.value) check(input.value);
    push(view);
  }

  /** OpenAlex said the day's allowance is used up: say so, and offer the key. */
  var quotaToldAt = 0;
  function quotaReached() {
    if (Date.now() - quotaToldAt < 60000) return;
    quotaToldAt = Date.now();
    var hasKey = !!S.getMeta('openalex_key', '');
    D.toast(hasKey ? 'OpenAlex\u2019s daily allowance for your key is used up; it renews at midnight UTC.'
      : 'OpenAlex\u2019s daily allowance without a key is used up. A free key gives ten times more.', hasKey ? null : 'Add key', hasKey ? null : guard(openOpenAlexKey));
  }

  function openDownloadSettings() {
    var info = folderInfo();
    var email = h('input.input', { type: 'email', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'you@example.org', 'aria-label': 'Email for Unpaywall' });
    email.value = S.getMeta('unpaywall_email', '');
    var view = frame('Downloads', null, h('div.form',
      h('h2.form-section', 'Save folder'),
      h('p.form-lead', 'Downloaded PDFs are attached to their reference and a copy is saved in ', h('b', info.label), '.'),
      h('div.stack-inline',
        h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { S.setMeta('folder_asked', '1'); bridge.pickFolder(); }) }, 'Choose another folder'),
        info.custom ? h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.resetFolder(); pop(); openDownloadSettings(); D.toast('Saving to Download/Tesseract'); }) }, 'Use Download/Tesseract') : null),
      h('h2.form-section', 'Finding free copies'),
      h('p.form-lead', 'Tesseract tries the publisher\u2019s own free PDF first, then PubMed Central, then preprint servers. Unpaywall is the best guide to publishers\u2019 free copies; it asks for an email address with each lookup.'),
      h('label.field', h('span.field-label', 'Your email, for Unpaywall (optional)'), email,
        h('span.help-note.field-hint', 'Sent only to Unpaywall, with the DOI being looked up.')),
      h('p.form-lead', 'The OpenAlex key (for citation lists and new papers) is under AI models and services.')),
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        var v = email.value.trim();
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { D.toast('That email address does not look right.'); return; }
        S.setMeta('unpaywall_email', v);
        pop();
        D.toast('Saved');
      }) }, 'Save'));
    view.refreshFolder = true;
    push(view);
  }

  // =====================================================================
  // Adding: sheet, paste, lookup
  // =====================================================================

  function openAddSheet() {
    D.actionSheet('Add papers', [
      { icon: 'import', label: 'Import a file', hint: 'BibTeX, RIS, EndNote, PubMed .nbib, or a PDF', action: guard(function () { bridge.pickImport(); }) },
      { icon: 'file', label: 'Links, a folder of PDFs, or a backup', hint: 'Many at once; tick which to add', action: guard(openImportPapers) },
      { icon: 'paste', label: 'Paste a citation', hint: 'Exported text, or any citation that has a DOI', action: guard(openPaste) },
      { icon: 'hash', label: 'Look up a DOI or PubMed ID', hint: 'Fetches the details online', action: guard(openLookupPrompt) },
      WEB ? null : { icon: 'camera', label: 'Scan a poster, slide or printed reference', hint: 'Reads the text on the phone, then finds the paper', action: guard(function () { bridge.takePhoto(); }) },
      WEB ? null : { icon: 'image', label: 'Read a screenshot', hint: 'Pick an image that shows a reference', action: guard(function () { bridge.pickImage(); }) },
      { icon: 'pencil', label: 'Enter by hand', action: guard(function () { openEdit(null, null); }) }
    ]);
  }

  function openPaste() {
    var area = h('textarea.input', { rows: '7', placeholder: '@article{\u2026}  or  TY  - JOUR \u2026  or a citation with a DOI', 'aria-label': 'Citation text', autocapitalize: 'off', spellcheck: 'false' });
    var entry = D.sheet({ title: 'Paste a citation' }, h('div.sheet-pad',
      area,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          var text = area.value;
          if (!text.trim()) { area.focus(); return; }
          entry.close();
          receiveText([{ name: 'Pasted text', text: text }]);
        }) }, 'Add to library'))));
    root.setTimeout(function () { area.focus(); }, 250);
  }

  function openLookupPrompt() {
    var input = h('input.input', { type: 'text', placeholder: '10.1038/nature14539  or  26017442', 'aria-label': 'DOI, PubMed ID or article link', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
    var error = h('p.form-error', { hidden: true });
    function go() {
      var ids = P.findIdentifiers(input.value);
      if (!ids.dois.length && !ids.pmids.length) {
        error.textContent = 'That is not a DOI, a PubMed ID or an article link Tesseract can read.';
        error.hidden = false;
        return;
      }
      entry.close();
      lookupFlow(ids, input.value);
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); guard(go)(); } });
    var entry = D.sheet({ title: 'Look up a DOI or PubMed ID' }, h('div.sheet-pad',
      input, error,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(go) }, 'Look up'))));
    root.setTimeout(function () { input.focus(); }, 250);
  }

  /** Text arrived (shared, opened, picked or pasted): [{ name, text }] */
  function receiveText(items) {
    // a keywords file (keywords, aliases, Concepts): to the Keywords subtab, its changes to tick
    var vocab = items.filter(function (it) { return G.isVocab(it.text); });
    if (vocab.length) { importVocab(vocab.map(function (it) { return it.text; }).join('\n')); items = items.filter(function (it) { return vocab.indexOf(it) < 0; }); if (!items.length) return; }
    var refs = [], labels = [], names = [], rest = [];
    items.forEach(function (it) {
      var res = P.parseAny(it.text, it.name);
      if (res.refs.length) {
        refs = refs.concat(res.refs);
        if (labels.indexOf(res.label) < 0) labels.push(res.label);
        if (it.name) names.push(it.name);
      } else {
        rest.push(it);
      }
    });
    if (refs.length) {
      importFlow(refs, { label: labels.join(', '), name: names.length === 1 ? names[0] : '' });
      return;
    }
    if (!rest.length) return;
    var joined = rest.map(function (it) { return it.text; }).join('\n');
    var ids = P.findIdentifiers(joined);
    if (ids.dois.length || ids.pmids.length) { lookupFlow(ids, joined); return; }
    if (ids.urls.length) {
      // a web page (a journal, publisher, PubMed Central or preprint page): the DOI it names for itself, then the paper
      var url = ids.urls[0];
      var b = D.busy('Finding the paper on this page\u2026');
      L.idsFromPage(url, guard(function (found) {
        b.close();
        if (found.dois.length || found.pmids.length) { lookupFlow({ dois: found.dois.slice(0, 1), pmids: found.dois.length ? [] : found.pmids.slice(0, 1), urls: [url] }, joined); return; }
        // no DOI on the page: its title (or the words shared with the link) looked up as written
        var title = found.title || (rest[0] && rest[0].subject) || '';
        if (!title) { var before = joined.split(url)[0].trim(); title = before.length > 3 && before.length < 300 ? before : ''; }
        phraseFlow(title, function () { offerWebLink(url, rest[0]); });
      }));
      return;
    }
    // no DOI or PubMed ID: the text itself looked up as written, in titles, then in titles and abstracts
    phraseFlow(joined, function () {
      D.dialog({
        title: 'Nothing to import',
        body: 'This is not a BibTeX, RIS, EndNote or PubMed export, it has no DOI or PubMed ID, and no paper has these words in its title or abstract.',
        confirm: 'Enter by hand', cancel: 'Close',
        onConfirm: guard(function () { openEdit(null, { notes: joined.trim().slice(0, 600) }); })
      });
    });
  }

  /** The words looked up as written (a title, or a line from a paper): the papers found to tick; none: otherwise(). */
  function phraseFlow(text, otherwise) {
    var q = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
    if (q.length < 12) { otherwise(); return; }
    var b = D.busy('Looking for \u201c' + (q.length > 60 ? q.slice(0, 57) + '\u2026' : q) + '\u201d\u2026');
    L.searchPhrase(q, guard(function (refs) {
      b.close();
      if (!refs.length) { otherwise(); return; }
      var dup = S.checkDuplicates(refs);
      refs.forEach(function (r, k) { r._inLibrary = dup[k]; });
      openPickList('Papers found', null, '', function (cb) { cb({ results: refs }); },
        function (res) { return res.results[0]._from + ': ' + plural(res.results.length, 'paper'); }, { preselect: refs.length === 1 });
    }));
  }

  function offerWebLink(url, item) {
    var title = (item && item.subject) || '';
    if (!title) {
      var before = String(item && item.text || '').split(url)[0].trim();
      title = before.length > 3 && before.length < 300 ? before : '';
    }
    D.dialog({
      title: 'No DOI found',
      body: 'Tesseract could not find a DOI or PubMed ID in ' + url.replace(/^https?:\/\//, '').slice(0, 80) + ' or on its page. You can keep it as a web page and fill in the details.',
      confirm: 'Keep as web page', cancel: 'Cancel',
      onConfirm: guard(function () { openEdit(null, { type: 'web', title: title, url: url, source: 'link' }); })
    });
  }

  function lookupFlow(ids, originalText) {
    var total = ids.dois.length + ids.pmids.length;
    var b = D.busy('Looking up the reference\u2026');
    L.resolve(ids, function (done, n) {
      if (n > 1) b.set('Looking up ' + Math.min(done + 1, n) + ' of ' + n + '\u2026');
    }, guard(function (results) {
      b.close();
      var good = results.filter(function (r) { return r.ref && !M.isEmptyRef(r.ref); });
      var bad = results.filter(function (r) { return r.error; });
      if (good.length) {
        importFlow(good.map(function (r) { return r.ref; }), { label: 'online lookup', name: '' });
        if (bad.length) D.toast(plural(bad.length, 'identifier') + ' could not be found.');
        return;
      }
      var first = bad[0];
      D.dialog({
        title: first && first.error.kind === 'network' ? 'No connection' : 'Not found',
        body: first ? first.error.message : 'Nothing was found.',
        confirm: 'Enter by hand', cancel: 'Close',
        onConfirm: guard(function () {
          openEdit(null, { doi: ids.dois[0] || '', pmid: ids.pmids[0] || '', url: (P.findIdentifiers(originalText || '').urls[0]) || '' });
        })
      });
    }));
    return total;
  }

  /** One reference goes straight in; several get a preview first. */
  function importFlow(refs, meta) {
    if (refs.length > 1) { openImportPreview(refs, meta); return; }
    var res = S.importRefs(refs);
    refreshLibrary(false);
    openDetail(res.ids[0]);
    if (res.added.length) D.toast('Added to your library');
    else if (res.merged.length) D.toast('Already in your library. Missing details were filled in.');
    else D.toast('Already in your library');
    if (res.added.length) { autoSuggest(res.added[0]); N.checkOne(res.added[0], noticeChanged); }
  }

  function noticeChanged(id) {
    refreshLibrary(false);
    var cur = top();
    if (cur && cur.refId === id && cur.onShow) cur.onShow();
  }

  function openImportPreview(refs, meta) {
    var dups = S.checkDuplicates(refs);
    var on = refs.map(function () { return true; });
    var dupCount = dups.filter(function (d) { return d !== null; }).length;
    var button = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(confirm) });
    var toggle = h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () {
      var all = on.every(function (x) { return x; });
      on = on.map(function () { return !all; });
      sync();
    }) });
    var list = h('div');
    var nodes = refs.map(function (r, i) {
      var names = r.authors.length ? r.authors : r.editors;
      var node = h('button.pick', { type: 'button', role: 'checkbox', onclick: function () { on[i] = !on[i]; sync(); } },
        h('span.pick-box', h('span.check', icon('check', 16))),
        h('span.pick-main',
          h('span.pick-title', r.title || 'Untitled'),
          h('span.pick-sub', (M.authorsLine(names, 2) + (r.year ? ' (' + r.year + ')' : '')).trim() || M.sourceLine(r)),
          dups[i] !== null ? h('span.pick-state', 'Already in your library: missing details will be filled in') : null));
      list.appendChild(node);
      return node;
    });
    function sync() {
      var n = 0;
      nodes.forEach(function (node, i) {
        if (on[i]) { node.classList.add('is-on'); n++; } else node.classList.remove('is-on');
        node.setAttribute('aria-checked', on[i] ? 'true' : 'false');
      });
      button.textContent = n ? 'Add ' + plural(n, 'reference') : 'Nothing selected';
      button.disabled = !n;
      toggle.textContent = on.every(function (x) { return x; }) ? 'Select none' : 'Select all';
    }
    function confirm() {
      var chosen = refs.filter(function (r, i) { return on[i]; });
      var res = S.importRefs(chosen);
      pop();
      refreshLibrary(true);
      var parts = [];
      if (res.added.length) parts.push('Added ' + res.added.length);
      if (res.merged.length) parts.push('updated ' + res.merged.length);
      if (res.unchanged.length) parts.push(res.unchanged.length + ' already complete');
      var msg = parts.join(', ');
      D.toast(msg.charAt(0).toUpperCase() + msg.slice(1));
    }
    var from = meta.name ? ' in ' + meta.name : '';
    var lead = h('p.lead', h('b', plural(refs.length, 'reference')), ' found' + from + (meta.label ? ' (' + meta.label + ').' : '.'),
      dupCount ? ' ' + (dupCount === 1 ? 'One is' : dupCount + ' are') + ' already in your library.' : '');
    var view = frame('Import', toggle, [lead, list], button);
    sync();
    push(view);
  }

  // =====================================================================
  // PDFs arriving
  // =====================================================================

  var pdfQueue = [], pdfBusy = false;

  function receivePdf(ev) {
    if (ev.token) { attachPdf(Number(ev.token), ev, true); return; }
    pdfQueue.push(ev);
    nextPdf();
  }

  function nextPdf() {
    if (pdfBusy || !pdfQueue.length) return;
    pdfBusy = true;
    openAttach(pdfQueue.shift());
  }

  function attachPdf(id, ev, quiet) {
    var ref = S.get(id);
    if (!ref) { bridge.deleteFile(ev.file); D.toast('That reference no longer exists.'); return false; }
    var old = S.setPdf(id, ev.file, ev.name || '', ev.size || 0);
    if (old) bridge.deleteFile(old);
    refreshLibrary(false);
    var cur = top();
    if (cur && cur.refId === id && cur.onShow) cur.onShow();
    if (!quiet) openDetail(id);
    D.toast(old ? 'PDF replaced' : 'PDF attached');
    return true;
  }

  function openAttach(ev) {
    var settled = false;
    var guess = (ev.title && ev.title.length > 8) ? ev.title : String(ev.name || 'PDF').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
    var doi = U.cleanDoi(ev.doi || '');
    var matchId = doi ? S.checkDuplicates([M.normalizeRef({ doi: doi })])[0] : null;
    var results = h('div');
    var searchTimer = null;

    function finish(id) {
      settled = true;
      pop();
      attachPdf(id, ev, false);
    }
    function choose(r) {
      if (!r.pdf) { finish(r.id); return; }
      D.dialog({ title: 'Replace the PDF?', body: 'This reference already has a PDF. The old file will be deleted.', confirm: 'Replace', onConfirm: guard(function () { finish(r.id); }) });
    }
    function show(q) {
      D.clear(results);
      var res = S.list(q ? { q: q, limit: 25 } : { filter: 'nopdf', limit: 6 });
      if (!res.rows.length) {
        results.appendChild(h('p.note-line', q ? 'No reference matches that.' : 'Every reference already has a PDF. Search above to replace one.'));
        return;
      }
      // the matched paper is shown above, in green: not again here
      var rows = res.rows.filter(function (r) { return matchId === null || r.id !== matchId; });
      if (!rows.length) { results.appendChild(h('p.note-line', q ? 'No other reference matches that.' : 'Search for the reference to attach it to.')); return; }
      rows.forEach(function (r, i) {
        if (i) results.appendChild(h('div.list-divider'));
        results.appendChild(rowNode(r, guard(function () { choose(r); })));
      });
    }
    function lookUp() {
      var b = D.busy('Looking up ' + doi + '\u2026');
      L.lookupDoi(doi, guard(function (err, ref) {
        b.close();
        if (err) { D.dialog({ title: err.kind === 'network' ? 'No connection' : 'Not found', body: err.message, cancel: 'Close' }); return; }
        // A DOI printed in a PDF can belong to a cited paper, so the match is shown before anything is added.
        var found = M.normalizeRef(ref);
        var names = found.authors.length ? found.authors : found.editors;
        D.dialog({
          title: 'Is this the article?',
          body: h('div', h('p.confirm-title', found.title || 'Untitled'),
            h('p', (M.authorsLine(names, 3) + (found.year ? ' (' + found.year + ')' : '')).trim()),
            h('p', M.sourceLine(found))),
          confirm: 'Yes, add it', cancel: 'No',
          onConfirm: guard(function () {
            var res = S.importRefs([found]);
            finish(res.ids[0]);
            if (res.added.length) autoSuggest(res.added[0]);
          })
        });
      }));
    }
    function createNew() {
      var id = S.insert(M.normalizeRef({ title: guess, doi: doi, type: 'article', source: 'pdf' }), {});
      settled = true;
      pop();
      attachPdf(id, ev, false);
      openEdit(id, null);
    }
    function discard() {
      settled = true;
      bridge.deleteFile(ev.file);
      pop();
    }

    var suggestion = null;
    if (matchId !== null) {
      var m = S.get(matchId);
      var matchRow = rowNode(S.list({ q: m.doi, limit: 1 }).rows[0] || m, guard(function () { choose(m); }));
      matchRow.classList.add('is-match');
      suggestion = [h('h2.section-title', 'This PDF matches a reference you have'),
        h('div.attach-match', matchRow), h('p.attach-tap', 'Tap it to attach the PDF')];
    } else if (doi) {
      suggestion = [h('h2.section-title', 'This PDF names DOI ' + doi),
        h('div.stack', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(lookUp) }, 'Look it up and add it'))];
    }
    var input = h('input.search-input', { type: 'search', placeholder: 'Search your library', 'aria-label': 'Search your library', autocomplete: 'off',
      oninput: function () {
        root.clearTimeout(searchTimer);
        searchTimer = root.setTimeout(guard(function () { show(input.value.trim()); }), 160);
      } });
    var view = frame('Attach PDF', null, [
      h('div.file-card', icon('file', 26), h('div', h('div.file-name', ev.name || 'PDF file'), h('div.file-sub', U.formatBytes(ev.size || 0)))),
      suggestion,
      // finding another reference by hand: further down, set apart from the match
      h('div.attach-manual', { 'class': suggestion ? 'is-apart' : '' },
        h('h2.section-title', suggestion ? 'Or attach it to another reference' : 'Attach it to a reference'),
        h('div.search', icon('search', 20), input),
        results,
        h('div.stack',
          h('button.btn.btn-outline.btn-block', { type: 'button', onclick: guard(createNew) }, 'Make a new reference for it'),
          h('button.btn.btn-quiet.btn-block', { type: 'button', onclick: guard(discard) }, 'Discard this PDF')))
    ]);
    view.onBack = function () {
      if (settled) return false;
      D.dialog({ title: 'Discard this PDF?', body: 'It has not been attached to a reference yet.', confirm: 'Discard', cancel: 'Keep choosing', danger: true, onConfirm: guard(discard) });
      return true;
    };
    view.onClose = function () {
      if (!settled) bridge.deleteFile(ev.file);
      pdfBusy = false;
      root.setTimeout(guard(nextPdf), 0);
    };
    if (matchId === null) show(''); else results.appendChild(h('p.note-line', 'Search to choose another reference.'));
    push(view);
  }


  // =====================================================================
  // Reference page
  // =====================================================================

  var SOURCE_TEXT = { pubmed: 'from PubMed', bibtex: 'from a BibTeX file', ris: 'from an RIS file', endnote: 'from an EndNote file', csl: 'from a CSL-JSON file', doi: 'by DOI lookup', pdf: 'from a PDF', link: 'from a shared link', manual: 'by hand' };

  function openDetail(id) {
    var body = h('div.detail');
    var actions = [
      D.iconButton('edit', 'Edit', guard(function () { openEdit(id, null); })),
      D.iconButton('share', 'Share', guard(function () { var r = S.get(id); if (r) openShare(r); })),
      D.iconButton('more', 'More', guard(function () { var r = S.get(id); if (r) openMore(r); }))];
    var view = frame('', actions, body);
    view.refId = id;
    view.onShow = guard(render);

    function render() {
      var r = S.get(id);
      if (!r) { if (top() === view) pop(); return; }
      D.clear(body);
      body.appendChild(h('p.d-type', M.TYPE_LABEL[r.type] || 'Reference'));
      body.appendChild(h('h1.d-title.selectable', { 'class': retractedRef(r) ? 'is-retracted' : '' }, r.title || 'Untitled'));
      var names = r.authors.length ? r.authors : r.editors;
      if (names.length) body.appendChild(authorsNode(names, !r.authors.length));
      var src = sourceNode(r, 'p.d-source.selectable', true);
      if (src.firstChild) body.appendChild(src);
      if (r.type === 'chapter' && r.authors.length && r.editors.length) {
        body.appendChild(h('p.d-source', 'Edited by ' + r.editors.slice(0, 4).map(displayName).join(', ') + (r.editors.length > 4 ? ' and others' : '')));
      }
      var notes = noticesNode(r);
      if (notes) body.insertBefore(notes, body.firstChild);
      body.appendChild(pdfNode(r));
      body.appendChild(h('div.d-tools',
        h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { openSummary(id); }) }, icon('sparkle', 18), 'Summarize'),
        (r.doi || r.pmid) ? h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { openCitations(S.get(id), 'references'); }) }, 'References') : null,
        (r.doi || r.pmid) ? h('button.btn.btn-outline', { type: 'button', onclick: guard(function () { openCitations(S.get(id), 'citations'); }) }, 'Cited by') : null));
      var ids = idsNode(r);
      if (ids) body.appendChild(ids);
      if (r.abstract) {
        body.appendChild(h('div.d-abstract.selectable', r.abstract.split(/\n+/).map(function (p) { return h('p', p); })));
      }
      body.appendChild(h('div.d-tags', r.tags.map(function (t) {
        return h('button.tag', { type: 'button', onclick: guard(function () { showRoot('folders'); if (roots.folders.showTag) roots.folders.showTag(t); }) }, t);
      }), h('button.tag.tag-add', { type: 'button', onclick: guard(function () { suggestTags(id, false); }) }, icon('plus', 16), 'Suggest keywords')));
      body.appendChild(noteNode(r));
      var foot = 'Added ' + U.formatDay(r.added);
      if (SOURCE_TEXT[r.source]) foot += ' ' + SOURCE_TEXT[r.source];
      body.appendChild(h('p.d-foot', foot));
    }

    function noticesNode(r) {
      if (!r.notices || !r.notices.length) return null;
      var box = h('div.d-notices');
      r.notices.forEach(function (n) {
        if (n.type === 'published') {
          box.appendChild(h('div.notice.is-info',
            h('p', h('b', 'A journal version of this preprint exists. '), n.doi),
            h('div', h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { switchToPublished(id, n.doi); }) }, 'Switch to the journal version'),
              h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.openUrl(M.bestUrl({ doi: n.doi })); }) }, 'Open it'))));
          return;
        }
        box.appendChild(h('div.notice', { 'class': n.severe ? 'is-severe' : '' },
          h('p', h('b', n.label + (n.date ? ' (' + n.date + ')' : '') + '. '), n.severe ? 'Check the notice before relying on this paper.' : 'The paper has a published update.'),
          n.doi ? h('div', h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.openUrl(M.bestUrl({ doi: n.doi })); }) }, 'Read the notice')) : null));
      });
      return box;
    }

    function authorsNode(names, editors) {
      var p = h('p.d-authors.selectable');
      var LIMIT = 12;
      function fill(all) {
        D.clear(p);
        var shown = all ? names : names.slice(0, LIMIT);
        shown.forEach(function (n, i) {
          if (i) p.appendChild(doc.createTextNode(', '));
          p.appendChild(h('button.d-author', { type: 'button', onclick: guard(function () { openAuthor(n, S.get(id)); }) }, displayName(n)));
        });
        if (editors) p.appendChild(doc.createTextNode(names.length > 1 ? ' (editors)' : ' (editor)'));
        if (!all && names.length > LIMIT) {
          p.appendChild(doc.createTextNode(' '));
          p.appendChild(h('button.d-more', { type: 'button', onclick: function () { fill(true); } }, 'and ' + (names.length - LIMIT) + ' more'));
        }
      }
      fill(false);
      return p;
    }

    function pdfNode(r) {
      if (WEB) {
        return (r.doi || r.pmid || r.pmcid || r.url) ? h('div.pdf-box', h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () { getPdf(id, []); }) }, icon('open', 20), 'Open the PDF online')) : null;
      }
      if (!r.pdf) {
        return h('div.pdf-box',
          (r.doi || r.pmid || r.pmcid || r.url) ? h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () { getPdf(id, []); }) }, icon('import', 20), 'Find PDF online') : null,
          h('button.btn.btn-outline.btn-block.pdf-attach', { type: 'button', onclick: guard(function () { bridge.pickPdf(String(id)); }) }, icon('file', 20), 'Attach a PDF from this phone'));
      }
      return h('div.pdf-box',
        h('button.btn.btn-primary.btn-block.pdf-open', { type: 'button', onclick: guard(function () { openOrRefind(id); }) }, icon('file', 20), 'Open PDF', h('span.pdf-size', U.formatBytes(r.pdfSize))),
        h('div.pdf-actions',
          h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.sharePdf(r.pdf, M.pdfDisplayName(r)); }) }, 'Share'),
          h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.pickPdf(String(id)); }) }, 'Replace'),
          h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () {
            D.dialog({ title: 'Remove the PDF?', body: 'The file is deleted from Tesseract. The reference stays.', confirm: 'Remove', danger: true, onConfirm: guard(function () {
              var old = S.setPdf(id, '', '', 0);
              if (old) bridge.deleteFile(old);
              render();
              refreshLibrary(false);
              D.toast('PDF removed');
            }) });
          }) }, 'Remove')));
    }

    function idsNode(r) {
      var rows = [];
      function add(key, value, url) {
        rows.push(h('button.id-row', { type: 'button', onclick: guard(function () { bridge.openUrl(url); }) },
          h('span.id-key', key), h('span.id-val', value), icon('open', 18)));
      }
      if (r.doi) add('DOI', r.doi, M.bestUrl({ doi: r.doi }));
      if (r.pmid) add('PubMed', r.pmid, 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/');
      if (r.pmcid) add('PMC', r.pmcid, 'https://pmc.ncbi.nlm.nih.gov/articles/' + r.pmcid + '/');
      if (r.url) add('Link', r.url.replace(/^https?:\/\/(www\.)?/, ''), r.url);
      return rows.length ? h('div.ids', rows) : null;
    }

    function noteNode(r) {
      function edit() {
        var area = h('textarea.input.is-serif', { rows: '6', 'aria-label': 'Your note' });
        area.value = r.notes;
        var entry = D.sheet({ title: 'Your note' }, h('div.sheet-pad', area,
          h('div.sheet-buttons',
            h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
            h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
              patchRef(id, function (fresh) { fresh.notes = U.clean(area.value); });
              entry.close();
              render();
              D.toast('Note saved');
            }) }, 'Save note'))));
        root.setTimeout(function () { area.focus(); }, 250);
      }
      if (!r.notes) return h('div.d-note', h('button.btn.btn-quiet', { type: 'button', onclick: guard(edit) }, 'Add a note'));
      return h('div.d-note.has-note', h('p.d-note-text.selectable', r.notes), h('button.btn.btn-quiet', { type: 'button', onclick: guard(edit) }, 'Edit note'));
    }

    push(view);
  }

  function openShare(r) { openShareSheet(null, r, {}); }

  function openMore(r) {
    var url = M.bestUrl(r);
    D.actionSheet('', [
      url ? { icon: 'open', label: 'Open the article page', hint: url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48), action: guard(function () { bridge.openUrl(url); }) } : null,
      { icon: 'trash', label: 'Delete reference', danger: true, action: guard(function () {
        var until = heldUntil(r);
        if (until) { D.toast(heldText(until)); return; }
        D.dialog({
          title: 'Delete this reference?', danger: true, confirm: 'Delete',
          body: r.pdf ? 'The reference and its PDF are removed from Tesseract. This cannot be undone.' : 'The reference is removed from Tesseract. This cannot be undone.',
          onConfirm: guard(function () {
            lowerInPublic([r]);
            var file = S.remove(r.id);
            if (file) bridge.deleteFile(file);
            pop();
            refreshLibrary(false);
            D.toast('Reference deleted');
          })
        });
      }) }
    ]);
  }

  // =====================================================================
  // Editing
  // =====================================================================

  var CONTAINER_LABEL = { article: 'Journal', preprint: 'Preprint server or journal', chapter: 'Book title', conference: 'Conference or proceedings', web: 'Website', misc: 'Published in' };
  var PUBLISHER_LABEL = { thesis: 'University', report: 'Institution' };

  function openEdit(id, preset, after) {
    var existing = id !== null ? S.get(id) : null;
    if (id !== null && !existing) { D.toast('That reference no longer exists.'); return; }
    var r = existing || M.normalizeRef(preset || {});
    if (!existing && preset && preset.type) r.type = preset.type;
    var dirty = false, inputs = {};
    function touch() { dirty = true; }

    function text(key, label, opts) {
      opts = opts || {};
      var input = opts.rows
        ? h('textarea.input', { rows: String(opts.rows), 'class': opts.serif ? 'is-serif' : '', oninput: touch, autocapitalize: opts.caps || 'sentences', spellcheck: opts.spell ? 'true' : 'false' })
        : h('input.input', { type: 'text', inputmode: opts.mode || 'text', oninput: touch, autocapitalize: opts.caps || 'sentences', autocomplete: 'off', spellcheck: 'false' });
      var v = r[key];
      input.value = Array.isArray(v) ? v.join(opts.join || '\n') : (v === null || v === undefined ? '' : String(v));
      inputs[key] = input;
      var labelEl = h('span.field-label', label);
      input.labelEl = labelEl;
      return h('label.field', labelEl, input, opts.hint ? h('span.field-hint', opts.hint) : null);
    }

    // the keywords and Concepts as in the Search logic's Keywords subtab: the Concepts as chips (a Concept tapped opens
    // its keywords in a list under it, each ticked if the paper has it), then the keywords as chips (tap to give the
    // paper one or take it off) and New keyword at the end. The ones the paper has come first (in the order of when the
    // form opened, so a chip tapped stays where it is). The paper gets only keywords: a Concept is for finding.
    var tagCloud = h('div.label-cloud.org-cloud.edit-tag-cloud');
    var aiBox = h('div.edit-ai', { hidden: true, 'aria-live': 'polite' });
    var aiPicked = {};          // folded names the AI chose: their chips are marked
    var aiConceptWords = {};    // a Concept the AI chose, with no keyword of its name: its name as a keyword (joins it on save)
    var conceptCloud = h('div.label-cloud.concept-cloud.edit-concepts');
    var conceptList = S.concepts().filter(function (c) { return c && c.name && (c.words || []).length; });
    var openConcept = null;   // the Concept whose list is open, by name
    function same(a, b) { return U.fold(a) === U.fold(b); }
    function hasTag(t) { return tagList.some(function (x) { return same(x, t); }); }
    var tagList = (r.tags || []).slice();
    var firstTags = tagList.slice();   // the paper's keywords when the form opened: first in the chips
    inputs.tags = { value: tagList.join('\n') };   // read by collect()
    function setTags(list) { tagList = list; inputs.tags.value = list.join('\n'); touch(); drawTagCloud(); }
    function toggleTag(t) { setTags(hasTag(t) ? tagList.filter(function (x) { return !same(x, t); }) : tagList.concat([t])); }
    function tagCounts() { var count = {}; S.tagCounts().forEach(function (t) { count[U.fold(t.tag)] = t.count; }); return count; }
    // the paper's Concepts (one or more of its keywords in them) first
    var firstConcepts = conceptList.filter(function (c) { return c.words.some(function (w) { return firstTags.some(function (x) { return same(x, w); }); }); })
      .concat(conceptList.filter(function (c) { return !c.words.some(function (w) { return firstTags.some(function (x) { return same(x, w); }); }); }));
    // a chip tapped: the screen stays where it is
    function stayPut(fn) {
      var sc = form && form.closest('.sheet-body, .view-body, .sheet'), top = sc ? sc.scrollTop : 0;
      fn();
      if (sc) { sc.scrollTop = top; if (root.requestAnimationFrame) root.requestAnimationFrame(function () { sc.scrollTop = top; }); }
    }
    function noFocus(el) { el.addEventListener('mousedown', function (e) { e.preventDefault(); }); return el; }
    function drawConcepts() {
      D.clear(conceptCloud);
      var count = tagCounts();
      firstConcepts.forEach(function (c) {
        var on = c.words.filter(hasTag).length, open = openConcept !== null && same(openConcept, c.name);
        var chip = noFocus(h('button.label-chip.concept-chip', { type: 'button', 'class': (on ? 'is-on' : '') + (aiPicked['@' + U.fold(c.name)] ? ' is-ai' : ''), 'aria-pressed': on ? 'true' : 'false', 'aria-expanded': open ? 'true' : 'false',
          style: '--c:' + labelColour(c.name), onclick: function () { stayPut(function () { openConcept = open ? null : c.name; drawConcepts(); }); } },
          h('span.concept-count', String(on || c.words.length)), h('span.concept-name', c.name)));
        conceptCloud.appendChild(chip);
        if (!open) return;
        // under the chip, a full-width row: its keywords, the paper's first (ticked), then the rest by how many papers
        var rows = h('div.concept-drop-list', { role: 'group', 'aria-label': 'Keywords of ' + c.name });
        function n(w) { return count[U.fold(w)] || 0; }
        c.words.slice().sort(function (a, b) { return (hasTag(b) ? 1 : 0) - (hasTag(a) ? 1 : 0) || n(b) - n(a) || (U.fold(a) < U.fold(b) ? -1 : 1); }).forEach(function (w) {
          var box = h('input', { type: 'checkbox' });
          box.checked = hasTag(w);
          box.addEventListener('change', function () { stayPut(function () { setTags(box.checked ? tagList.concat([w]) : tagList.filter(function (x) { return !same(x, w); })); }); });
          rows.appendChild(h('label.concept-drop-row', box, h('span.concept-drop-word', w), n(w) ? h('span.concept-drop-n', String(n(w))) : null));
        });
        // a keyword not in this Concept yet: typed at the bottom; it goes into the Concept and onto the paper
        var input = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
          placeholder: 'Another keyword', 'aria-label': 'Another keyword for ' + c.name });
        var ok = h('button.org-kw-ok', { type: 'button', 'aria-label': 'Add this keyword' }, icon('check', 12));
        var no = h('button.org-kw-no', { type: 'button', 'aria-label': 'Clear' }, icon('close', 12));
        [ok, no].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
        function addTyped() {
          var v = input.value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
          if (!v) { input.focus(); return; }
          if (!c.words.some(function (w) { return same(w, v); })) {
            c.words = c.words.concat([v]);
            S.setConcepts(S.concepts().map(function (x) { return same(x.name, c.name) ? { name: x.name, words: c.words.slice() } : x; }));
          }
          if (!hasTag(v)) setTags(tagList.concat([v])); else drawTagCloud();
          var again = conceptCloud.querySelector('.concept-drop-add input');
          if (again) again.focus();
        }
        ok.addEventListener('click', guard(addTyped));
        no.addEventListener('click', function () { input.value = ''; input.blur(); });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guard(addTyped)(); } else if (e.key === 'Escape') { input.value = ''; input.blur(); } });
        input.addEventListener('focus', function () { keepAboveKeyboard(input); });
        conceptCloud.appendChild(h('div.org-concept-drop.is-in-row', { style: '--c:' + labelColour(c.name) },
          h('p.concept-panel-head', 'Keywords of ', h('b', c.name)), rows, h('span.org-kw-new.concept-drop-add', input, ok, no),
          h('div.org-drop-buttons', h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { stayPut(function () { openConcept = null; drawConcepts(); }); } }, 'Done'))));
      });
    }
    function drawTagCloud() {
      drawConcepts();
      D.clear(tagCloud);
      var all = S.tagCounts().map(function (t) { return t.tag; });
      tagList.forEach(function (t) { if (!all.some(function (x) { return same(x, t); })) all.push(t); });
      // the paper's keywords (when the form opened) first, then the others as before
      function first(t) { return firstTags.some(function (x) { return same(x, t); }); }
      all = all.filter(first).concat(all.filter(function (t) { return !first(t); }));
      all.forEach(function (t) {
        var on = hasTag(t);
        tagCloud.appendChild(noFocus(h('button.label-chip', { type: 'button', 'class': (on ? 'is-on' : '') + (aiPicked[U.fold(t)] ? ' is-ai' : ''), 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(t),
          onclick: function () { stayPut(function () { toggleTag(t); }); } }, t)));
      });
      // a new keyword: typed in place, at the end of the keywords (the tick or Enter gives it to the paper)
      tagCloud.appendChild(inlineAdd('New keyword', 'New keyword', function (v) {
        var twin = all.filter(function (x) { return same(x, v); })[0];
        if (twin) { if (!hasTag(twin)) setTags(tagList.concat([twin])); return; }
        firstTags.push(v);
        setTags(tagList.concat([v]));
      }, 'org-new-kw'));
      // the paper's own keywords (from where it came from) are not shown as such: they are offered as tags to add
      var offer = U.uniq((r.keywords || []).map(function (k) { return String(k).replace(/\s+/g, ' ').trim(); }).filter(function (k) {
        return k.length > 1 && k.length <= 40 && !all.some(function (x) { return same(x, k); });
      })).slice(0, 12);
      if (offer.length) {
        tagCloud.appendChild(h('p.note-line.kw-offer-label', 'From the paper\u2019s keywords:'));
        offer.forEach(function (k) {
          tagCloud.appendChild(h('button.label-chip.kw-offer', { type: 'button', style: '--c:' + labelColour(k), onclick: function () { firstTags.push(k); setTags(tagList.concat([k])); } }, '+ ' + k));
        });
      }
    }

    var typeSelect = h('select.input', { onchange: function () { touch(); relabel(); } });
    M.TYPES.forEach(function (t) { typeSelect.appendChild(h('option', { value: t.id }, t.label)); });
    typeSelect.value = r.type;
    var error = h('p.form-error', { hidden: true });

    var form = h('div.form',
      text('title', 'Title', { rows: 3, serif: true }),
      h('div.field', h('span.field-label', 'Keywords'), aiBox, tagCloud),
      conceptList.length ? h('div.field', h('span.field-label', 'Concepts'), conceptCloud) : null,
      h('label.field', h('span.field-label', 'Kind'), typeSelect),
      text('authors', 'Authors', { rows: 3, caps: 'words', hint: 'One per line, family name first: Curie, Marie' }),
      h('div.field-row', text('year', 'Year', { mode: 'numeric' }), text('volume', 'Volume'), text('issue', 'Issue')),
      text('journal', 'Journal'),
      h('div.field-row', text('pages', 'Pages'), text('journalAbbr', 'Journal abbreviation')),
      h('h2.form-section', 'Identifiers'),
      text('doi', 'DOI', { caps: 'none' }),
      h('div.field-row', text('pmid', 'PubMed ID', { mode: 'numeric' }), text('pmcid', 'PMC ID', { caps: 'characters' })),
      text('url', 'Link', { caps: 'none' }),
      h('h2.form-section', 'Publication'),
      h('div.field-row', text('publisher', 'Publisher'), text('place', 'Place')),
      text('editors', 'Editors', { rows: 2, caps: 'words', hint: 'One per line, family name first' }),
      h('div.field-row', text('isbn', 'ISBN', { caps: 'none' }), text('issn', 'ISSN', { caps: 'none' })),
      h('h2.form-section', 'Content'),
      text('abstract', 'Abstract', { rows: 6, serif: true, spell: true }),
      text('notes', 'Your note', { rows: 3, serif: true, spell: true }),
      error);

    drawTagCloud();
    dirty = false;

    function relabel() {
      var t = typeSelect.value;
      inputs.journal.labelEl.textContent = CONTAINER_LABEL[t] || 'Series or collection';
      inputs.publisher.labelEl.textContent = PUBLISHER_LABEL[t] || 'Publisher';
    }
    relabel();

    function collect() {
      var raw = { type: typeSelect.value, source: r.source || 'manual', citekey: r.citekey, language: r.language, date: r.date };
      Object.keys(inputs).forEach(function (k) { raw[k] = inputs[k].value; });
      raw.keywords = r.keywords || [];
      raw.tags = inputs.tags.value.split('\n');
      if (raw.tagPending && raw.tagPending.trim()) raw.tags.push(raw.tagPending.trim());   // typed, + not pressed
      delete raw.tagPending;
      raw.authors = inputs.authors.value.split(/\n|;/);
      raw.editors = inputs.editors.value.split(/\n|;/);
      if (existing && String(existing.year || '') === raw.year.trim()) raw.date = existing.date; else raw.date = '';
      var ref = M.normalizeRef(raw);
      ref.type = typeSelect.value;
      return ref;
    }

    function save() {
      var ref = collect();
      if (M.isEmptyRef(ref)) {
        error.textContent = 'Give the reference a title, a DOI or a link.';
        error.hidden = false;
        view.body.scrollTop = view.body.scrollHeight;
        return;
      }
      var savedId = id;
      // a Concept the AI chose by name: its name, kept on the paper, joins the Concept's keywords
      var joinWords = Object.keys(aiConceptWords).filter(function (k) { return (ref.tags || []).some(function (t) { return U.fold(t) === k; }); });
      if (joinWords.length) {
        S.setConcepts(S.concepts().map(function (c) {
          var w = aiConceptWords[U.fold(c.name)];
          if (!w || joinWords.indexOf(U.fold(c.name)) < 0 || (c.words || []).some(function (x) { return U.fold(x) === U.fold(w); })) return c;
          return { name: c.name, words: (c.words || []).concat([w]) };
        }));
      }
      if (existing) S.update(id, ref);
      else savedId = S.insert(ref, {});
      dirty = false;
      pop();
      refreshLibrary(false);
      if (!existing) openDetail(savedId);
      D.toast(existing ? 'Changes saved' : 'Added to your library');
    }

    var view = frame(existing ? 'Edit reference' : 'New reference', null, form,
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(save) }, existing ? 'Save changes' : 'Add to library'));
    if (after) view.onClose = after;   // saved or left: back where it was opened from
    view.onBack = function () {
      if (!dirty) return false;
      D.dialog({ title: 'Discard your changes?', confirm: 'Discard', cancel: 'Keep editing', danger: true, body: 'What you typed will be lost.',
        onConfirm: function () { dirty = false; pop(); } });
      return true;
    };
    push(view);
    askAi();

    // every AI service set up is asked at once which of your keywords and Concepts (by name) fit this paper; the
    // ones they choose are switched on as they come back, and marked
    function askAi() {
      if (!existing || demo || !T.configured() || !T.matchLabels || !r.title) return;
      var kw = S.tagCounts().map(function (t) { return t.tag; }).slice(0, 400);
      var cn = conceptList.map(function (c) { return c.name; });
      if (!kw.length && !cn.length) return;
      var ready = T.chain(), state = {};
      var bar = h('span.edit-ai-fill'), line = h('span.edit-ai-line');
      aiBox.appendChild(h('div.edit-ai-bar', { role: 'progressbar', 'aria-label': 'AI choosing keywords' }, bar));
      aiBox.appendChild(line);
      aiBox.hidden = false;
      function show() {
        var done = ready.filter(function (p) { return /answered|failed/.test(state[p.id] || ''); }).length;
        var combining = Object.keys(state).some(function (k) { return state[k] === 'combining'; });
        var part = ready.length ? (done / ready.length) * (ready.length > 1 ? 0.85 : 1) : 0;
        if (combining) part = 0.92;
        bar.style.width = Math.max(6, Math.round(part * 100)) + '%';
        line.textContent = combining ? 'Combining the answers\u2026' : 'Asking ' + ready.map(function (p) { return p.name; }).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' (' + done + ' of ' + ready.length + ')';
      }
      show();
      T.matchLabels(r, kw, cn, guard(function (ev) { state[ev.id] = ev.combining && ev.state === 'failed' ? 'answered' : ev.state; if (form.isConnected) show(); }), guard(function (err, got) {
        if (!form.isConnected) return;
        if (err) { line.textContent = 'No AI answer: ' + err.message; bar.style.width = '0'; aiBox.classList.add('is-failed'); return; }
        var add = [];
        got.keywords.forEach(function (k) { aiPicked[U.fold(k)] = true; if (!hasTag(k)) add.push(k); });
        got.concepts.forEach(function (name) {
          var c = conceptList.filter(function (x) { return same(x.name, name); })[0];
          if (!c) return;
          aiPicked['@' + U.fold(c.name)] = true;
          if (c.words.some(hasTag) || add.some(function (a) { return c.words.some(function (w) { return same(w, a); }); })) return;   // already in it
          var own = c.words.filter(function (w) { return same(w, c.name); })[0];
          if (own) { add.push(own); return; }
          // no keyword of its name: the name itself, which joins the Concept when saved
          aiConceptWords[U.fold(c.name)] = c.name;
          add.push(c.name);
        });
        add.forEach(function (k) { aiPicked[U.fold(k)] = true; });
        bar.style.width = '100%';
        var n = got.keywords.length + got.concepts.length;
        line.textContent = n ? 'AI chose ' + n + ' (marked)' : 'AI found nothing more to add';
        aiBox.classList.add('is-done');
        if (add.length) stayPut(function () { setTags(tagList.concat(add.filter(function (k, i) { return add.indexOf(k) === i && !hasTag(k); }))); });
        else drawTagCloud();
      }));
    }
  }


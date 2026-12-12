  // =====================================================================
  // Tag suggestions (optional, Gemini with the owner's key)
  // =====================================================================

  var tagJobs = {};

  /** Change a few fields of a stored reference without disturbing the rest. */
  function patchRef(id, change) {
    var fresh = S.get(id);
    if (!fresh) return false;
    var type = fresh.type;
    change(fresh);
    var clean = M.normalizeRef(fresh);
    clean.type = type;
    S.update(id, clean);
    return true;
  }

  function autoSuggest(id) {
    if (demo) return;   // the tour's examples are not sent to an AI service
    if (T.configured() && T.settings().auto) suggestTags(id, true);
  }

  // ---- before an AI job you start: which services are asked, the model of each, and the reviser
  var modelLists = {};   // a service's own model list, fetched once per session
  function modelOptions(p, sel) {
    var cur = p.model || '', seen = {}, opts = [];
    function add(id, name) { if (!id || seen[id]) return; seen[id] = true; opts.push({ id: id, name: name || id }); }
    if (p.id === 'claude') T.CLAUDE_MODELS.forEach(function (m) { add(m.id, m.name); });
    add(cur, cur);
    (modelLists[p.id] || []).forEach(function (m) { add(m, m); });
    D.clear(sel);
    if (!opts.length) sel.appendChild(h('option', { value: '' }, 'Chosen automatically'));
    opts.forEach(function (o) { var op = h('option', { value: o.id }, o.name); if (o.id === cur) op.selected = true; sel.appendChild(op); });
  }
  /** Opens the choice; go() once confirmed, with the choice saved (and used again by jobs that start on their own). */
  /** everyone: every ready service is asked (organising keywords): no ticks, the combining order shown instead. */
  function chooseAi(title, confirm, note, go, extra, everyone) {
    if (!T.configured()) { openTagSetup(); return; }
    var ready = T.chain(), on = {}, entry = null;
    T.picked().forEach(function (p) { on[p.id] = true; });
    var box = h('div.ai-choose');
    function ids() { return ready.filter(function (p) { return on[p.id]; }).map(function (p) { return p.id; }); }
    function draw() {
      D.clear(box);
      if (note) box.appendChild(h('p.dialog-body', note));
      if (extra) box.appendChild(extra);
      if (everyone) {
        box.appendChild(h('div.field', h('span.field-label', ready.length > 1 ? 'Asked together' : 'Asked'),
          h('p.note-line.flush', ready.map(function (p) { return p.name; }).join(', ') + '.' +
            (ready.length > 1 ? ' Combined by ' + ready.map(function (p) { return p.name; }).join(', else ') + '.' : ''))));
      }
      if (!everyone) ready.forEach(function (p) {
        var tick = h('input', { type: 'checkbox', 'aria-label': 'Ask ' + p.name });
        tick.checked = !!on[p.id];
        tick.addEventListener('change', function () {
          if (tick.checked) on[p.id] = true;
          else if (ids().length > 1) delete on[p.id];
          else { tick.checked = true; D.toast('Keep at least one'); }
          draw();
        });
        var sel = h('select.input.ai-model-select', { 'aria-label': p.name + ' model' });
        modelOptions(p, sel);
        sel.addEventListener('change', function () { T.save({ provider: p.id, model: sel.value }); p.model = sel.value; });
        if (!modelLists[p.id]) {
          modelLists[p.id] = [];
          T.listModels(p, guard(function (list) { modelLists[p.id] = list || []; modelOptions(T.provider(p.id), sel); }));
        }
        box.appendChild(h('div.ai-choose-row' + (on[p.id] ? '.is-on' : ''), h('label.ai-choose-name', tick, h('span', p.name)), sel));
      });
      var chosen = ids();
      if (chosen.length > 1 && !everyone) {
        T.setPicked(chosen.length === ready.length ? [] : chosen);
        var rev = T.reviser(), seg = h('div.segment.segment-inline.ai-reviser');
        T.picked().forEach(function (p) {
          seg.appendChild(h('button', { type: 'button', 'class': rev && rev.id === p.id ? 'is-on' : '', 'aria-pressed': rev && rev.id === p.id ? 'true' : 'false',
            onclick: function () { T.setReviser(p.id); draw(); } }, p.name));
        });
        box.appendChild(h('div.field', h('span.field-label', 'Asked together; this one writes the final answer'), seg));
      }
      box.appendChild(h('div.dialog-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          var c = ids();
          if (!everyone) T.setPicked(c.length === ready.length ? [] : c);
          entry.close();
          go();
        }) }, confirm)));
    }
    draw();
    entry = D.sheet({ title: title }, box);
  }
  /** Who is asked, for the messages: "Claude", "Gemini and Claude". */
  function aiNames() {
    var pk = T.picked();
    return pk.map(function (p) { return p.name; }).join(', ').replace(/, ([^,]*)$/, ' and $1');
  }

  function suggestTags(id, auto) {
    var ref = S.get(id);
    if (!ref) return;
    if (!T.configured()) { openTagSetup(); return; }
    if (tagJobs[id]) return;
    if (!auto) { chooseAi('Keywords from AI', 'Ask', null, function () { runSuggest(id, false); }); return; }
    runSuggest(id, true);
  }
  function runSuggest(id, auto) {
    var ref = S.get(id);
    if (!ref || tagJobs[id]) return;
    tagJobs[id] = true;
    if (!auto) D.toast('Asking ' + aiNames() + ' for keywords\u2026');
    T.suggest(ref, guard(function (err, tags, vocabulary) {
      delete tagJobs[id];
      if (err) {
        if (auto) D.toast(err.message);
        else D.dialog({ title: 'No keyword suggestions', body: err.message, cancel: 'Close' });
        return;
      }
      var cur = top();
      if (cur && cur.refId === id && !D.hasOverlay()) { openTagPicker(id, tags, vocabulary); return; }
      D.toast('Keyword suggestions are ready', 'Review', guard(function () {
        if (!S.get(id)) return;
        var now = top();
        if (!now || now.refId !== id) openDetail(id);
        openTagPicker(id, tags, vocabulary);
      }));
    }));
  }

  function openTagPicker(id, tags, vocabulary) {
    var ref = S.get(id);
    if (!ref) return;
    var known = {}, have = {};
    vocabulary.forEach(function (t) { known[U.fold(t)] = true; });
    ref.tags.forEach(function (t) { have[U.fold(t)] = true; });
    var fresh = tags.filter(function (t) { return !have[U.fold(t)]; });
    // Tags already used elsewhere in the library come first and start switched on.
    // While the library has few tags, the model's top new ones start on as well.
    var items = [];
    fresh.forEach(function (t) { if (known[U.fold(t)]) items.push({ tag: t, on: true, known: true }); });
    // all on, as many as the request asks for (10); the rest offered switched off
    var spare = Math.max(0, T.PER_PAPER - items.length);
    fresh.forEach(function (t) {
      if (known[U.fold(t)]) return;
      items.push({ tag: t, on: spare > 0, known: false });
      if (spare > 0) spare--;
    });
    var entry;
    var wrap = h('div.chip-wrap');
    var keep = h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
      var chosen = items.filter(function (it) { return it.on; }).map(function (it) { return it.tag; });
      entry.close();
      if (!chosen.length) return;
      patchRef(id, function (r) { r.tags = r.tags.concat(chosen); });
      refreshLibrary(false);
      var cur = top();
      if (cur && cur.refId === id && cur.onShow) cur.onShow();
      D.toast(chosen.length === 1 ? 'Keyword added' : chosen.length + ' keywords added');
    }) });
    function sync() {
      var n = 0;
      items.forEach(function (it) {
        it.node.classList[it.on ? 'add' : 'remove']('is-on');
        it.node.setAttribute('aria-checked', it.on ? 'true' : 'false');
        if (it.on) n++;
      });
      keep.textContent = n ? 'Add ' + plural(n, 'keyword') : 'Add none';
    }
    items.forEach(function (it) {
      var held = false, timer = null;
      it.node = h('button.label-chip.sugg-chip', { type: 'button', role: 'checkbox', style: '--c:' + labelColour(it.tag), onclick: function (e) {
        if (held) { e.preventDefault(); held = false; return; }
        it.on = !it.on; sync();
      } }, it.tag);
      // hold (or double-click): change the keyword in place
      function edit() {
        var box = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Keyword' });
        box.value = it.tag;
        box.style.width = Math.max(8, it.tag.length + 2) + 'ch';
        it.node.parentNode.replaceChild(box, it.node);
        box.focus(); box.select();
        var done = false;
        function finish(ok) {
          if (done) return; done = true;
          var v = box.value.replace(/\s+/g, ' ').trim();
          if (ok && v) { it.tag = v; it.on = true; it.node.textContent = v; it.node.style.setProperty('--c', labelColour(v)); }
          if (box.parentNode) box.parentNode.replaceChild(it.node, box);
          sync();
        }
        box.addEventListener('input', function () { box.style.width = Math.max(8, box.value.length + 2) + 'ch'; });
        box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
        box.addEventListener('blur', function () { finish(true); });
      }
      it.node.addEventListener('pointerdown', function () { held = false; timer = root.setTimeout(function () { held = true; edit(); }, 520); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { it.node.addEventListener(n, function () { root.clearTimeout(timer); }); });
      it.node.addEventListener('contextmenu', function (e) { e.preventDefault(); if (!held) { root.clearTimeout(timer); edit(); } });
      it.node.addEventListener('dblclick', function (e) { e.preventDefault(); edit(); });
      wrap.appendChild(it.node);
    });
    var note = !items.length ? 'The AI only proposed keywords this reference already has.'
      : 'Tap a keyword to switch it on or off; hold it to change it.' + (items[0].known ? ' Keywords you already use come first.' : '');
    entry = D.sheet({ title: 'Suggested keywords' }, [
      h('p.sheet-note', note), wrap,
      h('div.sheet-pad', h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, items.length ? 'Cancel' : 'Close'),
        items.length ? keep : null))
    ]);
    sync();
  }

  /** Free AI services, tried top to bottom: when one fails or runs out of quota, the next one with a key takes over. */
  function openTagSetup() {
    var auto = T.settings().auto;
    var form = h('div.form');
    var seg = h('div.segment.segment-inline');
    function drawSeg() {
      D.clear(seg);
      [[true, 'Suggest keywords'], [false, 'Do nothing']].forEach(function (o) {
        seg.appendChild(h('button', { type: 'button', 'class': auto === o[0] ? 'is-on' : '', 'aria-pressed': auto === o[0] ? 'true' : 'false',
          onclick: function () { auto = o[0]; drawSeg(); } }, o[1]));
      });
    }
    var fields = {};
    function card(def) {
      var p = T.provider(def.id);
      var key = h('input.input', { type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'API key', 'aria-label': def.name + ' API key' });
      key.value = p.key;
      var model = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Chosen automatically', 'aria-label': def.name + ' model' });
      model.value = S.getMeta(def.id === 'gemini' ? 'gemini_model' : 'ai_model_' + def.id, '');
      var base = def.id === 'custom' ? h('input.input', { type: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://\u2026/v1/', 'aria-label': 'Service address' }) : null;
      if (base) base.value = S.getMeta('ai_base_custom', '');
      fields[def.id] = { key: key, model: model, base: base };
      key.addEventListener('change', function () { T.save({ provider: def.id, key: key.value }); drawPick(); });
      var open = !!p.key;
      var inner = h('div.ai-fields', { hidden: !open },
        base ? h('label.field', h('span.field-label', 'Address (ending in /v1/ or similar)'), base) : null,
        h('label.field', h('span.field-label', 'API key'), key),
        h('label.field', h('span.field-label', 'Model'), model,
          h('button.btn.btn-quiet.model-pick', { type: 'button', onclick: guard(function () { pickModel(def.id); }) }, 'Choose from the list')),
        def.keyUrl ? h('button.btn.btn-quiet', { type: 'button', onclick: guard(function () { bridge.openUrl(def.keyUrl); }) }, icon('open', 16), 'Get a free key') : null);
      var head = h('button.ai-head', { type: 'button', onclick: function () { inner.hidden = !inner.hidden; } },
        h('span.ai-name', def.name), h('span.ai-state', p.key ? (def.pdf ? 'Ready; reads PDFs' : 'Ready') : 'Not set up'));
      return h('div.ai-card', head, inner);
    }
    // ---- which services are asked, and which one revises their answers into the final one
    var pickBox = h('div.ai-pick');
    function drawPick() {
      D.clear(pickBox);
      var ready = T.chain();
      if (!ready.length) { pickBox.appendChild(h('p.help-note.local-note', 'Add a key for at least one service above; then choose here which ones are asked.')); return; }
      var on = T.picked().map(function (p) { return p.id; }), rev = T.reviser();
      pickBox.appendChild(h('p.help-note.local-note', 'Every service ticked here gets the same request at the same time. With more than one, the reviser then compares their answers and writes the final one.'));
      var chips = h('div.label-cloud.ai-pick-chips');
      ready.forEach(function (p) {
        var isOn = on.indexOf(p.id) >= 0;
        chips.appendChild(h('button.label-chip', { type: 'button', 'class': isOn ? 'is-on' : '', 'aria-pressed': isOn ? 'true' : 'false', style: '--c:' + labelColour(p.name),
          onclick: function () {
            var next = isOn ? on.filter(function (x) { return x !== p.id; }) : on.concat([p.id]);
            if (!next.length) { D.toast('Keep at least one'); return; }
            T.setPicked(next.length === ready.length ? [] : next);
            drawPick();
          } }, p.name));
      });
      pickBox.appendChild(chips);
      if (on.length > 1) {
        var seg3 = h('div.segment.segment-inline.ai-reviser');
        T.picked().forEach(function (p) {
          seg3.appendChild(h('button', { type: 'button', 'class': rev && rev.id === p.id ? 'is-on' : '', 'aria-pressed': rev && rev.id === p.id ? 'true' : 'false',
            onclick: function () { T.setReviser(p.id); drawPick(); } }, p.name));
        });
        pickBox.appendChild(h('div.field', h('span.field-label', 'Reviser (writes the final answer)'), seg3));
      }
    }
    // ---- the request for keywords, editable (the paper and your keyword list are always added after it)
    var promptBox = h('textarea.input.ai-prompt', { rows: 12, spellcheck: 'false', 'aria-label': 'The request for keywords' });
    promptBox.value = T.keywordPrompt();
    var promptField = h('div.field',
      h('span.field-label', 'The request for keywords'), promptBox,
      h('span.local-pct', 'The paper (title, journal, year, keywords, abstract) and the keywords you already use are added after it.'),
      h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { promptBox.value = T.KEYWORD_PROMPT; } }, 'Back to the original'));

    function persist() {
      T.setKeywordPrompt(promptBox.value);
      T.PROVIDERS.forEach(function (def) {
        var f = fields[def.id];
        T.save({ provider: def.id, key: f.key.value, model: f.model.value, base: f.base ? f.base.value : undefined });
      });
      T.save({ auto: auto });
    }
    function pickModel(id) {
      persist();
      var p = T.provider(id);
      if (!p.key) { D.toast('Enter the key first.'); return; }
      var b = D.busy('Asking ' + p.name + ' for its models\u2026');
      T.listModels(p, guard(function (models) {
        b.close();
        if (!models.length) { D.dialog({ title: 'No models listed', body: p.name + ' did not list any models for this key. Check the key.', cancel: 'Close' }); return; }
        var best = T.choose(p, models);
        D.actionSheet('Models at ' + p.name, models.slice(0, 60).map(function (m) {
          return { label: m, hint: m === best ? 'Suggested' : '', action: function () { fields[id].model.value = m; } };
        }));
      }));
    }
    // Test: every service with a key asked at once who it is; each answer shows as it comes
    var testBox = h('div.ai-test');
    function test() {
      persist();
      var ready = T.chain();
      if (!ready.length) { D.toast('Add at least one key first.'); return; }
      D.clear(testBox);
      ready.forEach(function (p) {
        var t0 = Date.now(), state = h('span.ai-test-state', 'Asking\u2026'), said = h('p.ai-test-answer.selectable');
        var row = h('div.ai-test-row.is-busy', h('div.ai-test-head', h('b', p.name), p.model ? h('span.ai-test-model', p.model) : null, state), said);
        testBox.appendChild(row);
        var tick = root.setInterval(function () { if (!row.isConnected) { root.clearInterval(tick); return; } state.textContent = 'Asking\u2026 ' + Math.round((Date.now() - t0) / 1000) + ' s'; }, 1000);
        T.ask(p, 'Which model are you, what is your context size, quota, and version? Answer in a few short lines.', guard(function (err, text) {
          root.clearInterval(tick);
          row.classList.remove('is-busy');
          row.classList.toggle('is-failed', !!err);
          state.textContent = (err ? 'Failed' : 'Answered') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s';
          said.textContent = err ? err.message : String(text || '').trim().slice(0, 1200);
        }));
      });
    }
    form.appendChild(h('p.form-lead', 'AI proposes keywords for your references, tidies your keywords and writes summaries on request, through online services with a free allowance and your own key. Ask one, or several at once: a reviser then merges their answers. When a service fails or runs out for the day, the others carry on.'));
    form.appendChild(h('h2.form-section', 'Services'));
    T.PROVIDERS.forEach(function (def) { form.appendChild(card(def)); });
    form.appendChild(h('h2.form-section', 'Ask'));
    form.appendChild(pickBox);
    form.appendChild(h('h2.form-section', 'Request'));
    form.appendChild(promptField);
    drawSeg();
    drawPick();
    form.appendChild(h('div.field', h('span.field-label', 'When a reference is added'), seg));
    form.appendChild(h('h2.form-section', 'What is sent'));
    form.appendChild(h('p.form-lead', 'For the one reference: title, journal, year, keywords and abstract, plus your list of keywords; for a summary, Gemini gets the PDF itself and the others the text of its first pages (summaries never use the abstract). Never your notes, and nothing else from the library. Keys are never in exports or backups.'));
    form.appendChild(h('div.stack-inline', h('button.btn.btn-outline', { type: 'button', onclick: guard(test) }, 'Test')));
    form.appendChild(testBox);
    // your keys kept on your Tesseract account (encrypted), so a reinstall does not ask for them again
    var keep = h('input', { type: 'checkbox', 'aria-label': 'Keep keys on my account' });
    keep.checked = keysKeptOn();
    keep.addEventListener('change', guard(function () { setKeysKept(keep.checked); }));
    form.appendChild(h('label.ai-fulltext.keep-keys', keep, h('span', h('span.ai-fulltext-title', 'Keep keys on my account'),
      h('span.ai-fulltext-sub', 'Encrypted; a reinstall does not ask again'))));
    var view = frame('AI services', null, form,
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(function () {
        persist();
        pop();
        var pk = T.picked();
        D.toast(!T.configured() ? 'AI is off' : pk.length > 1 ? 'AI is on: ' + pk.map(function (p) { return p.name; }).join(', ') + ', revised by ' + T.reviser().name : 'AI is on: ' + pk[0].name);
      }) }, 'Save'));
    push(view);
  }

  // =====================================================================
  // Summaries (Gemini): shown on request, saved only if asked
  // =====================================================================

  /** Paragraphs, and lines starting with "- " as a list. */
  function summaryNodes(text) {
    var out = [], list = null;
    text.split(/\n+/).forEach(function (line) {
      var m = /^\s*-\s+(.*)$/.exec(line);
      if (m) {
        if (!list) { list = h('ul.summary-list'); out.push(list); }
        var k = /^([^:]{3,60}):\s*(.*)$/.exec(m[1]);
        list.appendChild(k ? h('li', h('b', k[1] + ': '), k[2]) : h('li', m[1]));
      } else { list = null; if (line.trim()) out.push(h('p', line)); }
    });
    return out;
  }

  function openSummary(id) {
    var ref = S.get(id);
    if (!ref) return;
    if (!T.configured()) { openTagSetup(); return; }
    if (!ref.pdf) { D.dialog({ title: 'No PDF', body: 'Summaries are made from the PDF, not the abstract. Attach the PDF to this reference first.', cancel: 'Close' }); return; }
    chooseAi('Summary from AI', 'Summarise', null, function () { runSummary(id); });
  }
  function runSummary(id) {
    var ref = S.get(id);
    if (!ref) return;
    var b = D.busy(aiNames() + ' ' + (T.picked().length > 1 ? 'are' : 'is') + ' reading the PDF\u2026');
    T.summarize(ref, guard(function (err, text, info) {
      b.close();
      if (err) { D.dialog({ title: 'No summary', body: err.message, cancel: 'Close' }); return; }
      var entry;
      entry = D.sheet({ title: 'Summary' }, [
        h('div.summary-text.selectable', summaryNodes(text)),
        h('p.sheet-note', ({ pdf: 'Made from the PDF', pages: 'Made from the PDF\u2019s first pages'}[info.from] || 'Made') + ' by ' + info.name + '. Check it against the paper.'),
        h('div.sheet-pad', h('div.sheet-buttons',
          h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Close'),
          h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
            patchRef(id, function (r) {
              var block = 'Summary (' + info.name + ', ' + U.isoDay(Date.now()) + '):\n' + text;
              r.notes = r.notes ? r.notes + '\n\n' + block : block;
            });
            entry.close();
            var cur = top();
            if (cur && cur.refId === id && cur.onShow) cur.onShow();
            D.toast('Summary saved to the note');
          }) }, 'Save to note')))
      ]);
    }));
  }

  /** Replace a preprint's details with its journal version's, keeping tags, note, star and PDF. */
  function switchToPublished(id, doi) {
    var b = D.busy('Fetching the journal version\u2026');
    L.lookupDoi(doi, guard(function (err, found) {
      b.close();
      if (err) { D.dialog({ title: 'Not found', body: err.message, cancel: 'Close' }); return; }
      var old = S.get(id);
      if (!old) return;
      var fresh = M.normalizeRef(found);
      fresh.tags = old.tags;
      fresh.notes = (old.notes ? old.notes + '\n' : '') + 'Preprint: ' + (old.doi || old.url);
      fresh.citekey = old.citekey;
      S.update(id, fresh);
      N.checkOne(id, function () { var cur = top(); if (cur && cur.refId === id && cur.onShow) cur.onShow(); });
      refreshLibrary(false);
      var cur = top();
      if (cur && cur.refId === id && cur.onShow) cur.onShow();
      D.toast('Now showing the journal version');
    }));
  }

  // =====================================================================
  // Scanning (text read on the phone, then looked up)
  // =====================================================================

  /** Guess the most title-like lines: long, mostly words, not affiliations or journal furniture. */
  function titleGuess(text) {
    var lines = String(text).split(/\n+/).map(function (l) { return U.cleanLine(l); }).filter(function (l) {
      if (l.length < 12 || l.length > 220) return false;
      if (/@|https?:|www\.|universit|department|institute|hospital|received|accepted|copyright|\u00a9|abstract|keywords|corresponding/i.test(l)) return false;
      var letters = (l.match(/[A-Za-z\u00c0-\u024f]/g) || []).length;
      return letters / l.length > 0.6;
    });
    lines.sort(function (a, b) { return b.length - a.length; });
    return lines.slice(0, 2).join(' ').slice(0, 260);
  }

  function handleOcr(ev) {
    if (!ev.ok) { D.toast(ev.message || 'No text could be read from that image.'); return; }
    var ids = P.findIdentifiers(ev.text);
    if (ids.dois.length || ids.pmids.length) { lookupFlow(ids, ev.text); return; }
    var area = h('textarea.input.is-serif', { rows: '4', 'aria-label': 'Text to search for' });
    area.value = titleGuess(ev.text);
    var entry = D.sheet({ title: 'Find this paper' }, h('div.sheet-pad',
      h('p.sheet-note.flush', 'No DOI was found in the image. This looks like the title; shorten it to the words you are sure of.'),
      area,
      h('div.sheet-buttons',
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          var q = U.cleanLine(area.value);
          if (q.length < 3) { area.focus(); return; }
          entry.close();
          searchOnline(q);
        }) }, 'Search online'))));
  }


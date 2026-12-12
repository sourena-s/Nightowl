  // =====================================================================
  // Organise: proposals to merge, rename and fill shelves, each accepted or skipped by the person
  // =====================================================================

  /** Two names the same, whatever the case, spacing or British and American spelling (Ageing, aging). */
  function sameName(a, b) { return TESS.logic.canonWords(a).join(' ') === TESS.logic.canonWords(b).join(' '); }
  /**
   * A Concept's name is also a keyword: an existing keyword of that name (in any spelling) gives its own spelling;
   * else the name is added as a new keyword first. Returns the name to use, or '' when another Concept has it
   * (except, skip). Concepts may share keywords: only their names must differ.
   */
  function conceptName(raw, skip) {
    var n = U.capital(String(raw || '').replace(/\s+/g, ' ').replace(/[,@]/g, ' ').trim());
    if (!n) return '';
    if (S.concepts().some(function (x) { return !(skip && sameName(x.name, skip)) && sameName(x.name, n); })) { D.toast('There is a Concept with that name'); return ''; }
    var kw = S.tagCounts().filter(function (t) { return sameName(t.tag, n); })[0];
    if (kw) return kw.tag;
    S.addTag(n);
    return n;
  }

  /**
   * A + chip that becomes a box in place when tapped (the same everywhere: New keyword, New Concept, a keyword for a
   * Concept): a small green tick saves (as Enter), a red cross leaves it (as Esc). onSave(text) returns true when it
   * was kept (the chip comes back either way, unless the caller draws the place afresh).
   */
  function inlineAdd(label, placeholder, onSave, cls) {
    var chip = h('button.label-chip.label-add' + (cls ? '.' + cls : ''), { type: 'button' }, icon('plus', 14), label);
    chip.addEventListener('click', guard(function () {
      var box = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
        placeholder: placeholder, 'aria-label': placeholder });
      box.style.width = Math.max(12, placeholder.length + 2) + 'ch';
      var ok = h('button.org-kw-ok', { type: 'button', 'aria-label': 'Save', title: 'Save' }, icon('check', 12));
      var no = h('button.org-kw-no', { type: 'button', 'aria-label': 'Cancel', title: 'Cancel' }, icon('close', 12));
      var line = h('span.org-kw-new' + (cls ? '.' + cls + '-box' : ''), box, ok, no);
      // the buttons do not take the focus from the box (so a tap on them is not a blur first)
      [ok, no].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
      var done = false;
      function back() { if (line.parentNode) line.parentNode.replaceChild(chip, line); }
      function finish(keep) {
        if (done) return;
        var v = box.value.replace(/\s+/g, ' ').trim();
        if (keep && !v) { box.focus(); return; }
        done = true;
        // onSave returning false: not kept (a name taken, say): the box stays, to change it
        if (keep && onSave(v) === false) { done = false; box.focus(); return; }
        back();
      }
      ok.addEventListener('click', guard(function () { finish(true); }));
      no.addEventListener('click', guard(function () { finish(false); }));
      box.addEventListener('input', function () { box.style.width = Math.max(12, placeholder.length + 2, box.value.length + 2) + 'ch'; });
      box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
      chip.parentNode.replaceChild(line, chip);
      box.focus();
      keepAboveKeyboard(box);
    }));
    return chip;
  }

  /** A Concept to make or change: its name, then its keywords as chips (tap to take one in or out), and more typed in. */
  function editConcept(c, done, firstWord) {
    var words = c ? c.words.slice() : firstWord ? [firstWord] : [];
    var name = h('input.input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'e.g. aging pathology', 'aria-label': 'Concept name' });
    name.value = c ? c.name : '';
    var chips = h('div.label-cloud.org-cloud.concept-pick');
    function has(w) { return words.some(function (x) { return U.fold(x) === U.fold(w); }); }
    function draw() {
      D.clear(chips);
      var pool = words.slice();
      S.tagCounts().forEach(function (t) { if (!pool.some(function (x) { return U.fold(x) === U.fold(t.tag); })) pool.push(t.tag); });
      pool.forEach(function (w) {
        var on = has(w);
        chips.appendChild(h('button.label-chip', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(w),
          onclick: function () { if (has(w)) words = words.filter(function (x) { return U.fold(x) !== U.fold(w); }); else words.push(w); draw(); } }, w));
      });
      // a keyword not among yours yet: typed in place, as in the Keywords subtab (ticked in at once)
      chips.appendChild(inlineAdd('New keyword', 'New keyword', function (v) {
        v = v.replace(/,/g, ' ').trim();
        var twin = pool.filter(function (x) { return sameName(x, v); })[0];
        if (twin) { if (!has(twin)) words.push(twin); } else words.unshift(v);
        draw();
      }));
    }
    draw();
    var entry = D.sheet({ title: c ? 'Concept' : 'New Concept', noFocus: !!c }, h('div.sheet-pad',
      h('label.field', h('span.field-label', 'Name'), name),
      h('p.help-note.sheet-note.flush', 'Its keywords: tap to take one in or out. A paper with any one of them matches the Concept.'),
      chips,
      h('div.sheet-buttons',
        c ? h('button.btn.btn-quiet.read-stop', { type: 'button', onclick: guard(function () {
          entry.close();
          S.setConcepts(S.concepts().filter(function (x) { return U.fold(x.name) !== U.fold(c.name); }));
          D.toast('Concept deleted. Logic that used @' + c.name + ' no longer matches it.');
          if (done) done();
        }) }, 'Delete') : null,
        h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); } }, 'Cancel'),
        h('button.btn.btn-primary', { type: 'button', onclick: guard(function () {
          if (!name.value.trim()) { name.focus(); return; }
          if (!words.length) { D.toast('Choose at least one keyword'); return; }
          var n = conceptName(name.value, c ? c.name : null);
          if (!n) return;
          var list = S.concepts().filter(function (x) { return !c || U.fold(x.name) !== U.fold(c.name); });
          list.push({ name: n, words: words });
          S.setConcepts(list);
          // logic using the old name follows the new one
          if (c && U.fold(c.name) !== U.fold(n)) renameConceptInLogic(c.name, n);
          entry.close();
          D.toast(c ? 'Concept saved' : 'Concept ' + n + ' made: use @' + n + ' in your reading logic');
          if (done) done();
        }) }, 'Save'))));
    // a new Concept starts on its name; an existing one opens as it is (no box takes the focus)
    if (!c) root.setTimeout(function () { name.focus(); }, 80);
  }

  /** Whether a part of a keyword group ("@Name") is the Concept named name, in any case or spelling. */
  function isConceptPart(p, name) { p = String(p).trim(); return p.charAt(0) === '@' && sameName(p.slice(1), name); }
  /**
   * The reading logic follows a Concept renamed (or merged into another): every @from, in any spelling, becomes @to; a
   * group that then holds the same Concept twice keeps it once. Only what changed is saved (saving starts the
   * journals or authors afresh).
   */
  function renameConceptInLogic(from, to) {
    function fixGroup(g) {
      var parts = String(g).split(',').map(function (p) { return p.trim(); }).filter(Boolean), out = [];
      parts.forEach(function (p) {
        var q = isConceptPart(p, from) ? '@' + to : p;
        if (!out.some(function (x) { return U.fold(x) === U.fold(q) || (q.charAt(0) === '@' && isConceptPart(x, q.slice(1))); })) out.push(q);
      });
      return out.join(', ');
    }
    function uses(groups) { return groups.some(function (g) { return String(g).split(',').some(function (p) { return isConceptPart(p, from); }); }); }
    var jg = S.journalGroups().groups, ag = S.authorGroups().groups;
    if (uses(jg)) S.setJournalGroups(jg.map(fixGroup));
    if (uses(ag)) S.setAuthorGroups(ag.map(fixGroup));
    S.follows().forEach(function (f) { if (uses(f.keywords)) S.setFollowKeywords(f.id, f.keywords.map(fixGroup)); });
  }
  /** How many keyword groups in the reading logic use the Concept named name. */
  function conceptUses(name) {
    var n = 0;
    function count(groups) { groups.forEach(function (g) { if (String(g).split(',').some(function (p) { return isConceptPart(p, name); })) n++; }); }
    count(S.journalGroups().groups); count(S.authorGroups().groups);
    S.follows().forEach(function (f) { count(f.keywords); });
    return n;
  }

  /** Keywords and Concepts: in host (the Search logic subtab), else as a screen of its own. */
  // ---- the keywords file (Export / Import in the Keywords subtab)
  var pendingVocab = null;
  function vocabNow(withPapers) {
    var kws = S.tagCounts().map(function (t) { return t.tag; });
    return G.vocabText(kws, S.aliasList(), S.concepts(), withPapers ? S.all({}) : null);
  }
  function exportVocab() {
    var day = new Date().toISOString().slice(0, 10), n = S.all({}).length;
    function save(withPapers) { bridge.saveText('tesseract-keywords-' + day + '.txt', 'text/plain', vocabNow(withPapers)); }
    D.actionSheet('Export keywords', [
      { icon: 'file', label: 'With the papers', hint: plural(n, 'paper') + ': DOI, title, abstract and keywords, for an AI to give each paper its keywords', action: guard(function () { save(true); }) },
      { icon: 'hash', label: 'Keywords only', hint: 'Keywords, aliases and Concepts', action: guard(function () { save(false); }) }
    ]);
  }
  /** A keywords file shared or picked: to the Keywords subtab, where its changes wait to be ticked. */
  function importVocab(text) {
    var parsed = G.parseVocab(text);
    if (!parsed.keywords.length && !parsed.concepts.length) { D.toast('No keywords could be read from that file'); return; }
    if (!S.all({}).length) { D.toast('Add some papers first.'); return; }
    pendingVocab = parsed;
    showRoot('library');   // its first subtab, Keywords, draws the changes
    // already on that tab: drawn again here
    if (pendingVocab && roots.library) { if (roots.library.showSub) roots.library.showSub('concepts'); else if (roots.library.refresh) roots.library.refresh(); }
  }
  /** What a keywords file changes, as proposals (the same chips as the AI's). */
  function vocabChanges(v) {
    var out = [], have = S.tagCounts(), byName = {};
    function key(n) { return U.fold(G.vocabText ? String(n).replace(/[,(){}\n]/g, ' ').replace(/\s+/g, ' ').trim() : n); }
    have.forEach(function (t) { byName[key(t.tag)] = t.tag; });
    function existing(n) { return byName[key(n)] || null; }
    var fileK = {};
    v.keywords.forEach(function (k) {
      fileK[key(k.name)] = 1;
      var real = existing(k.name) || S.mainOf(k.name);
      var isNew = !existing(k.name) && U.fold(S.mainOf(k.name)) === U.fold(k.name);
      if (isNew) out.push({ kind: 'new', tag: k.name, why: 'From the keywords file', papers: 0 });
      var name = isNew ? k.name : real;
      var now = S.aliasesOf(name);
      var addA = k.aliases.filter(function (a) { return !now.some(function (x) { return key(x) === key(a); }) && key(a) !== key(name); });
      var dropA = now.filter(function (x) { return !k.aliases.some(function (a) { return key(a) === key(x); }); });
      addA.forEach(function (a) { fileK[key(a)] = 1; });
      k.aliases.forEach(function (a) { fileK[key(a)] = 1; });
      // an alias that is a keyword of yours: a merge into this one (as the AI would suggest it; the merge keeps it as an alias)
      var mergeA = addA.filter(function (a) { return existing(a) && key(existing(a)) !== key(name); }).map(existing);
      addA = addA.filter(function (a) { return !(existing(a) && key(existing(a)) !== key(name)); });
      if (mergeA.length) {
        var n = 0;
        have.forEach(function (t) { if ([name].concat(mergeA).some(function (m) { return key(m) === key(t.tag); })) n += t.count; });
        out.push({ kind: 'merge', from: mergeA.concat(isNew ? [] : [name]), into: name, papers: n, why: 'From the keywords file' });
      }
      if (addA.length || dropA.length) out.push({ kind: 'alias', tag: name, add: addA, drop: dropA, why: 'From the keywords file', papers: 0 });
    });
    // the papers: the keywords each should carry (! lines), by main name (the file's aliases, then yours)
    var fileMain = {};
    v.keywords.forEach(function (k) { fileMain[key(k.name)] = k.name; k.aliases.forEach(function (a) { fileMain[key(a)] = k.name; }); });
    function mainName(w) { var m = fileMain[key(w)] || S.mainOf(w); return existing(m) || m; }
    var cs = S.concepts(), byId = {}, refsAll = S.all({});
    refsAll.forEach(function (r) {
      if (r.doi) byId[U.fold(U.cleanDoi(r.doi) || r.doi)] = r;
      if (r.pmid) byId['pmid:' + r.pmid] = r;
      byId['id:' + r.id] = r;
    });
    var give = {}, takeOff = {}, order = [];
    (v.papers || []).forEach(function (pp) {
      if (!pp.words) return;
      var id = String(pp.id).trim(), r = byId[U.fold(U.cleanDoi(id) || id)] || byId[id.toLowerCase()];
      if (!r) return;
      var want = [];
      pp.words.forEach(function (w) {
        if (w.charAt(0) === '@') {
          // a Concept: the paper has one of its keywords already, or gets the Concept's name as a keyword (which joins it)
          var cn = w.slice(1), fc = v.concepts.filter(function (c) { return key(c.name) === key(cn); })[0] || cs.filter(function (c) { return key(c.name) === key(cn); })[0];
          var words = fc ? fc.words.map(mainName) : [];
          if (want.concat(r.tags || []).some(function (t) { return words.some(function (x) { return key(x) === key(t); }); })) return;
          var name = fc ? fc.name : cn;
          if (fc && !fc.words.some(function (x) { return key(x) === key(name); })) fc.words = fc.words.concat([name]);
          if (!fc) v.concepts.push({ name: name, words: [name] });
          w = name;
        } else w = mainName(w);
        if (!want.some(function (x) { return key(x) === key(w); })) want.push(w);
      });
      want.forEach(function (w) {
        if ((r.tags || []).some(function (t) { return key(t) === key(w); })) return;
        if (!give[key(w)]) { give[key(w)] = { name: w, refs: [] }; order.push(key(w)); }
        give[key(w)].refs.push(r);
      });
      (r.tags || []).forEach(function (t) {
        if (want.some(function (x) { return key(x) === key(t); })) return;
        if (!takeOff[key(t)]) takeOff[key(t)] = { name: t, refs: [] };
        takeOff[key(t)].refs.push(r);
      });
    });
    var paperOut = [];
    order.forEach(function (k) {
      var g = give[k];
      if (!existing(g.name) && !fileK[k]) { out.push({ kind: 'new', tag: g.name, why: 'For papers in the keywords file', papers: 0 }); fileK[k] = 1; }
      paperOut.push({ kind: 'shelve', shelf: g.name, ids: g.refs.map(function (r) { return r.id; }), titles: g.refs.map(function (r) { return r.title || 'Untitled'; }), papers: g.refs.length, why: 'From the keywords file' });
    });
    Object.keys(takeOff).forEach(function (k) {
      var g = takeOff[k];
      paperOut.push({ kind: 'untag', tag: g.name, ids: g.refs.map(function (r) { return r.id; }), titles: g.refs.map(function (r) { return r.title || 'Untitled'; }), papers: g.refs.length, why: 'Not among the paper\u2019s keywords in the file', off: true });
    });
    // Concepts: new ones and changed ones; their keywords by main name (one not on a + line is made a keyword)
    var fileC = {};
    v.concepts.forEach(function (c) {
      fileC[key(c.name)] = 1;
      var words = [];
      c.words.forEach(function (w) {
        var m = existing(w) || S.mainOf(w);
        if (!existing(w) && U.fold(m) === U.fold(w) && !fileK[key(w)]) { out.push({ kind: 'new', tag: w, why: 'In a Concept of the keywords file', papers: 0 }); fileK[key(w)] = 1; }
        if (!words.some(function (x) { return key(x) === key(m); })) words.push(m);
      });
      var was = cs.filter(function (x) { return key(x.name) === key(c.name); })[0];
      var addW = words.filter(function (w) { return !was || !was.words.some(function (x) { return key(x) === key(w); }); });
      var dropW = was ? was.words.filter(function (x) { return !words.some(function (w) { return key(w) === key(x); }); }) : [];
      if (!was || addW.length || dropW.length) out.push({ kind: 'concept', was: was ? was.name : '', name: was ? was.name : c.name, words: words, add: addW, drop: dropW, why: 'From the keywords file', papers: 0 });
    });
    out = out.concat(paperOut);
    // what the file leaves out: offered as removals, off until ticked
    have.forEach(function (t) { if (!fileK[key(t.tag)]) out.push({ kind: 'delete', tag: t.tag, papers: t.count, why: 'Not in the keywords file', off: true }); });
    cs.forEach(function (c) { if (!fileC[key(c.name)]) out.push({ kind: 'concept-delete', name: c.name, papers: 0, why: 'Not in the keywords file', off: true }); });
    return out;
  }
  function openOrganise(host) {
    var refs = S.all({});
    if (!refs.length) {
      if (!host) { D.toast('Add some papers first.'); return; }
      D.clear(host);
      host.appendChild(h('div.empty', icon('shelf', 40), h('p.empty-text', 'Your keywords come from your papers. Add some papers first, then make Concepts from their keywords here.')));
      return;
    }
    var items = [];   // { p, on, input }
    var list = h('div.org-list');
    var aiRow = h('div.org-ai');
    var cloud = h('div.label-cloud.org-cloud');
    // Concepts: a name for several related keywords (aging pathology: Alzheimer, dementia, brain ageing), usable in the
    // reading logic as one element (@aging pathology); saved at once, not with Apply
    var conceptBox = h('div.org-concepts');
    function drawConcepts() {
      D.clear(conceptBox);
      conceptDrop = null;   // drawn afresh: an open Concept list goes with the rest
      var cs = S.concepts();
      var row = h('div.label-cloud.concept-cloud');
      cs.forEach(function (c) {
        var on = choosing && isSelC(c.name);
        var chip = h('button.label-chip.concept-chip', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(c.name) },
          h('span.concept-count', String(c.words.length)), h('span.concept-name', c.name));
        // tap: its keywords in a list below (or, while choosing, chosen or not); hold: start choosing with it
        holdOrTap(chip, function () { if (!choosing) { choosing = true; selC = [c.name]; redrawChoice(); } }, function () {
          if (choosing) { toggleSelC(c.name); redrawChoice(); return; }
          if (conceptDrop && conceptDrop.forName && U.fold(conceptDrop.forName) === U.fold(c.name)) { closeConceptDrop(); return; }
          openConceptDrop(c.name, c, chip);
        });
        row.appendChild(chip);
      });
      // New Concept: as New keyword, its name typed in place; ticked, the keywords to give it open below in a list
      var addC = inlineAdd('New Concept', 'Concept name', function (v) {
        var n = U.capital(v.replace(/[,@]/g, ' ').replace(/\s+/g, ' ').trim());
        if (S.concepts().some(function (x) { return sameName(x.name, n); })) { D.toast('There is a Concept with that name'); return false; }
        openConceptDrop(n, null);
      }, 'org-new-concept');
      row.appendChild(addC);
      conceptBox.appendChild(row);
    }
    /** A chip tapped or held: the screen stays where it is (the chips drawn again do not move it to the tools). */
    function stayPut(fn) {
      var scrollers = [], el = form || conceptBox;
      for (var x = el && el.parentNode; x && x.nodeType === 1; x = x.parentNode) if (x.scrollTop > 0) scrollers.push([x, x.scrollTop]);
      var se = doc.scrollingElement, top = se ? se.scrollTop : 0;
      fn();
      function back() { scrollers.forEach(function (s) { if (s[0].scrollTop !== s[1]) s[0].scrollTop = s[1]; }); if (se && se.scrollTop !== top) se.scrollTop = top; }
      back();
      if (root.requestAnimationFrame) root.requestAnimationFrame(back);
    }
    /** A chip that does one thing when held (a moment, or a right click) and another when tapped. */
    function holdOrTap(chip, onHold, onTap) {
      var timer = null, held = false;
      chip.addEventListener('pointerdown', function () {
        held = false;
        timer = root.setTimeout(guard(function () {
          timer = null; held = true;
          if (root.navigator && root.navigator.vibrate) { try { root.navigator.vibrate(18); } catch (err) { /* none */ } }
          stayPut(onHold);
        }), HOLD_MS);
      });
      function stop() { if (timer) { root.clearTimeout(timer); timer = null; } }
      chip.addEventListener('pointerup', stop);
      chip.addEventListener('pointerleave', stop);
      chip.addEventListener('pointercancel', stop);
      chip.addEventListener('contextmenu', guard(function (e) { e.preventDefault(); if (held) return; stop(); held = true; stayPut(onHold); held = false; }));
      // no focus left on a chip that is drawn again (the browser would scroll to where the focus goes)
      chip.addEventListener('mousedown', function (e) { e.preventDefault(); });
      chip.addEventListener('click', guard(function () { if (held) { held = false; return; } stayPut(onTap); }));
    }
    /**
     * A Concept's keywords as a list in place, under the Concepts: its keywords first (ticked), then your others; plain
     * rows, close together; at the bottom a box for a keyword not in the list yet (the green tick adds it, ticked).
     * c: the Concept being changed (Save, Delete), or null for a new one named n (Make it).
     */
    var conceptDrop = null;
    function closeConceptDrop() { if (conceptDrop && conceptDrop.parentNode) conceptDrop.parentNode.removeChild(conceptDrop); conceptDrop = null; }
    function openConceptDrop(n, c, anchorChip) {
      closeConceptDrop();
      var picked = c ? c.words.slice() : [];
      function has(w) { return picked.some(function (x) { return U.fold(x) === U.fold(w); }); }
      var rows = h('div.concept-drop-list', { role: 'group', 'aria-label': 'Keywords for ' + n });
      var save = h('button.btn.btn-primary.btn-small', { type: 'button' });
      function label() { save.textContent = (c ? 'Save' : 'Make it') + (picked.length ? ' (' + picked.length + ')' : ''); }
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function row(w, on) {
        var box = h('input', { type: 'checkbox' });
        box.checked = on;
        box.addEventListener('change', function () {
          if (box.checked) { if (!has(w)) picked.push(w); } else picked = picked.filter(function (x) { return U.fold(x) !== U.fold(w); });
          label();
        });
        return h('label.concept-drop-row', box, h('span.concept-drop-word', w), counts[U.fold(w)] ? h('span.concept-drop-n', String(counts[U.fold(w)])) : null);
      }
      // its keywords first, ticked; then the rest of yours
      picked.forEach(function (w) { rows.appendChild(row(w, true)); });
      S.tagCounts().forEach(function (t) { if (!has(t.tag)) rows.appendChild(row(t.tag, false)); });
      // a keyword not in the list: typed at the bottom, in place
      var input = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done',
        placeholder: 'Another keyword', 'aria-label': 'Another keyword for ' + n });
      var ok = h('button.org-kw-ok', { type: 'button', 'aria-label': 'Add this keyword', title: 'Add' }, icon('check', 12));
      var no = h('button.org-kw-no', { type: 'button', 'aria-label': 'Clear', title: 'Clear' }, icon('close', 12));
      [ok, no].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
      function addTyped() {
        var v = input.value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
        if (!v) { input.focus(); return; }
        var known = Array.prototype.map.call(rows.querySelectorAll('.concept-drop-word'), function (x) { return x.textContent; });
        var twin = known.filter(function (x) { return sameName(x, v); })[0];
        if (twin) {   // in the list already: ticked
          if (!has(twin)) picked.push(twin);
          Array.prototype.forEach.call(rows.querySelectorAll('.concept-drop-row'), function (r) { if (r.querySelector('.concept-drop-word').textContent === twin) r.querySelector('input').checked = true; });
        } else { picked.push(v); rows.appendChild(row(v, true)); }
        input.value = ''; label(); input.focus();
      }
      ok.addEventListener('click', guard(addTyped));
      no.addEventListener('click', function () { input.value = ''; input.blur(); });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); guard(addTyped)(); } else if (e.key === 'Escape') { input.value = ''; input.blur(); } });
      input.addEventListener('focus', function () { keepAboveKeyboard(input); });
      save.addEventListener('click', guard(function () {
        if (!picked.length) { D.toast('Tick at least one keyword'); return; }
        var list = S.concepts();
        if (c) list = list.map(function (x) { return U.fold(x.name) === U.fold(c.name) ? { name: x.name, words: picked.slice() } : x; });
        else {
          var name = conceptName(n);   // the name is a keyword too (added when new)
          if (!name) return;
          list.push({ name: name, words: picked.slice() });
          n = name;
        }
        S.setConcepts(list);
        closeConceptDrop();
        drawConcepts();
        drawCloud();
        D.toast(c ? 'Concept ' + n + ' saved' : 'Concept ' + n + ' made: use it in your reading logic');
      }));
      label();
      conceptDrop = h('div.org-concept-drop', h('p.concept-panel-head', 'Keywords for ', h('b', n)), rows,
        h('span.org-kw-new.concept-drop-add', input, ok, no),
        h('div.org-drop-buttons',
          c ? h('button.btn.btn-quiet.btn-small.org-drop-delete', { type: 'button', onclick: guard(function () {
            closeConceptDrop();
            manual({ kind: 'concept-delete', name: c.name });   // a change to apply, as the others
          }) }, 'Delete') : null,
          h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: closeConceptDrop }, 'Cancel'), save));
      conceptDrop.forName = c ? c.name : null;
      // right under the chip tapped: a full-width row in the chips, so the chips after it move down while it is open
      var at = anchorChip && anchorChip.parentNode ? anchorChip : null;
      if (at) { conceptDrop.classList.add('is-in-row'); at.parentNode.insertBefore(conceptDrop, at.nextSibling); }
      else conceptBox.appendChild(conceptDrop);
      keepAboveKeyboard(conceptDrop);
    }
    drawConcepts();
    var bar = h('div.org-bar-tools');
    // after a keywords file: start from the file alone (every keyword, Concept and alias not in it removed)
    var fromFile = h('div.org-from-file', { hidden: 'hidden' });
    function drawFromFile() {
      var offs = items.filter(function (it) { return it.p.off; });
      D.clear(fromFile);
      fromFile.hidden = !offs.length;
      if (!offs.length) return;
      var all = offs.every(function (it) { return it.on; });
      fromFile.appendChild(h('button.btn.btn-small.org-replace' + (all ? '.is-on' : ''), { type: 'button', 'aria-pressed': all ? 'true' : 'false', onclick: guard(function () {
        if (all) { offs.forEach(function (it) { it.on = false; it.refresh(); }); count(); return; }
        D.dialog({ title: 'Start from the file?', danger: true, confirm: 'Use only the file',
          body: 'Every keyword, alias and Concept that is not in the file is removed, and each paper keeps only the keywords the file gives it. ' +
            'The changes are ticked here; nothing happens until you apply them.',
          onConfirm: guard(function () { offs.forEach(function (it) { it.on = true; it.refresh(); }); count(); }) });
      }) }, all ? 'Keep what is not in the file' : 'Remove everything not in the file'));
    }
    var tickAll = h('button.btn.btn-quiet.btn-small.org-tick-all', { type: 'button', onclick: guard(function () {
      var all = items.length && items.every(function (it) { return it.on; });
      items.forEach(function (it) { it.on = !all; it.check.checked = !all; if (it.chip) it.refresh(); else it.card.classList.toggle('is-off', all); });
      count();
    }) }, 'Untick all');
    var apply = h('button.btn.btn-primary.btn-block', { type: 'button', onclick: guard(confirmRun) });
    // the tools first (Add, Delete, Merge, Rename, UK / US, the wand), then the AI models (in the subtab; a screen of its
    // own has them in its top bar), then the keywords, the Concepts and the changes to apply
    var form = h('div.form.org-form',
      bar,
      host ? h('button.btn.btn-quiet.btn-small.org-ai-models', { type: 'button', onclick: guard(openTagSetup) }, icon('sparkle', 16), 'Setup AI models') : null,
      h('h2.form-section', 'Your keywords'), cloud, aiRow,
      h('h2.form-section', 'Concepts'), conceptBox,
      h('h2.form-section.org-changes-head', 'Changes', tickAll), fromFile, list);
    function count() {
      drawFromFile();
      var n = items.filter(function (it) { return it.on; }).length;
      apply.textContent = 'Apply ' + plural(n, 'change');
      apply.disabled = !n;
      apply.hidden = !n;   // nothing to apply: no button (in the subtab, its bar goes too)
      if (apply.parentNode && apply.parentNode.classList.contains('org-inline-apply')) apply.parentNode.hidden = !n;
      tickAll.hidden = !items.length;
      tickAll.textContent = items.length && items.every(function (it) { return it.on; }) ? 'Untick all' : 'Tick all';
      drawChanges();
      drawCloud();
    }
    // the tags as they will be once the ticked changes are applied
    function preview() {
      var names = S.tagCounts().map(function (t) { return t.tag; });
      items.forEach(function (it) {
        if (!it.on) return;
        var c = chosenOf(it), drop = {};
        if (c.kind === 'merge') { c.from.forEach(function (t) { drop[U.fold(t)] = 1; }); names = names.filter(function (t) { return !drop[U.fold(t)]; }); names.push(c.into); }
        else if (c.kind === 'rename') names = names.map(function (t) { return U.fold(t) === U.fold(c.from) ? c.to : t; });
        else if (c.kind === 'delete') names = names.filter(function (t) { return U.fold(t) !== U.fold(c.tag); });
        else if (c.kind === 'new' || c.kind === 'shelve' || c.kind === 'move') names.push(c.kind === 'new' ? c.tag : c.shelf);
      });
      var seen = {};
      return names.filter(function (t) { var k = U.fold(t); if (!k || seen[k]) return false; seen[k] = 1; return true; });
    }
    // hold a keyword or a Concept to start choosing; then Delete (one or more), Merge (two or more of one kind), Rename
    // (one), beside the search box while anything is chosen
    var choosing = false, sel = [], selC = [];
    function isSel(t) { return sel.some(function (x) { return U.fold(x) === U.fold(t); }); }
    function isSelC(n) { return selC.some(function (x) { return U.fold(x) === U.fold(n); }); }
    function toggleSelC(n) { if (isSelC(n)) selC = selC.filter(function (x) { return U.fold(x) !== U.fold(n); }); else selC.push(n); }
    function endChoice() { choosing = false; sel = []; selC = []; }
    function redrawChoice() { drawConcepts(); drawCloud(); }
    // a keyword's aliases: other names looked for with it (AD for Alzheimer's disease); papers and chips show it only
    var openAlias = null;
    function aliasRow(t) {
      var row = h('div.org-alias-row', { style: '--c:' + labelColour(t) },
        h('p.concept-panel-head', 'Aliases of ', h('b', t)));
      var list = h('div.org-alias-list');
      S.aliasesOf(t).forEach(function (a) {
        list.appendChild(h('span.org-alias', a, h('button.org-alias-x', { type: 'button', 'aria-label': 'Forget the alias ' + a, onclick: guard(function () { S.removeAlias(t, a); drawCloud(); }) }, icon('close', 11))));
      });
      list.appendChild(inlineAdd('Add alias', 'Alias', function (v) {
        if (sameName(v, t)) return false;
        var has = preview().filter(function (x) { return U.fold(x) === U.fold(v); })[0];
        // a keyword of yours made an alias: its papers get this keyword (as a merge)
        S.addAliases(t, [has || v]);
        refreshLibrary(false);
        drawCloud();
        drawConcepts();
      }, 'org-alias-add'));
      row.appendChild(list);
      row.appendChild(h('div.org-drop-buttons', h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { openAlias = null; drawCloud(); } }, 'Done')));
      return row;
    }
    function drawCloud() {
      D.clear(cloud);
      var now = preview();
      sel = sel.filter(function (t) { return now.some(function (x) { return U.fold(x) === U.fold(t); }); });
      selC = selC.filter(function (n) { return S.concepts().some(function (c) { return U.fold(c.name) === U.fold(n); }); });
      if (choosing && !sel.length && !selC.length) { choosing = false; drawConcepts(); }
      cloud.classList.toggle('is-choosing', choosing);
      now.forEach(function (t) {
        var on = choosing && isSel(t);
        var chip = h('button.label-chip', { type: 'button', 'class': on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', style: '--c:' + labelColour(t) }, t);
        holdOrTap(chip, function () { if (!choosing) { choosing = true; sel = [t]; drawCloud(); } }, function () {
          choosing = true;
          if (isSel(t)) sel = sel.filter(function (x) { return U.fold(x) !== U.fold(t); }); else sel.push(t);
          drawCloud();
          if (!sel.length && selC.length) drawConcepts();
        });
        cloud.appendChild(chip);
        // its aliases: +2 beside it; tapped, they open in a row under it
        var al = S.aliasesOf(t);
        if (al.length) cloud.appendChild(h('button.org-alias-count', { type: 'button', 'aria-label': 'Aliases of ' + t, 'aria-expanded': sameName(openAlias || '', t) ? 'true' : 'false',
          style: '--c:' + labelColour(t), onclick: guard(function () { openAlias = sameName(openAlias || '', t) ? null : t; drawCloud(); }) }, '+' + al.length));
        if (openAlias && U.fold(openAlias) === U.fold(t)) cloud.appendChild(aliasRow(t));
      });
      // a new keyword: typed in place, at the end of the keywords (the tick or Enter keeps it, the cross or Esc leaves it)
      var addK = inlineAdd('New keyword', 'New keyword', function (v) {
        var twin = preview().filter(function (x) { return sameName(x, v); })[0];
        if (twin) { D.toast(U.fold(twin) === U.fold(v) ? 'There is a keyword with that name' : 'There is a keyword with that name: ' + twin); return false; }
        manual({ kind: 'new', tag: v });
      }, 'org-new-kw');
      cloud.appendChild(addK);
      drawBar();
      drawChoiceTools();
    }
    // Delete, Merge and Rename, in colour beside the search box, only while one or more keywords or Concepts are chosen
    var choiceTools = h('span.org-sel-tools', { hidden: 'hidden' });
    (function () {
      Array.prototype.forEach.call(doc.querySelectorAll('.org-sel-tools'), function (old) { if (old !== choiceTools && old.parentNode) old.parentNode.removeChild(old); });
      var v = host && host.closest('.view');
      var menu = v && v.querySelector('.ribbon .ribbon-menu');
      if (menu) menu.parentNode.insertBefore(choiceTools, menu);
    })();
    function drawChoiceTools() {
      D.clear(choiceTools);
      var any = choosing && (sel.length || selC.length);
      choiceTools.hidden = !any || !choiceTools.isConnected;
      if (!any) return;
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function tool(label, ic, enabled, fn, cls) {
        return h('button.org-sel-tool', { type: 'button', 'class': cls + (enabled ? '' : ' is-frozen'), disabled: enabled ? null : 'disabled', 'aria-label': label, title: label, onclick: guard(fn) }, icon(ic, 20));
      }
      var kws = sel.slice(), cns = selC.slice();
      choiceTools.appendChild(tool('Delete', 'trash', true, function () {
        endChoice();
        kws.forEach(function (t) { manual({ kind: 'delete', tag: t }); });
        cns.forEach(function (n) { manual({ kind: 'concept-delete', name: n }); });
        redrawChoice();
      }, 'is-delete'));
      choiceTools.appendChild(tool('Merge', 'merge', (kws.length >= 2 && !cns.length) || (cns.length >= 2 && !kws.length), function () {
        if (kws.length) {
          var group = kws.sort(function (a, b) { return (counts[U.fold(b)] || 0) - (counts[U.fold(a)] || 0); });
          mainDialog(group, function (v) { endChoice(); manual({ kind: 'merge', from: group, into: v }); redrawChoice(); });
        } else {
          nameDialog('Merge Concepts', 'Merging ' + quoteList(cns) + ' into one Concept named:', cns[0], 'Merge', function (v) { endChoice(); manual({ kind: 'concept-merge', from: cns, into: v }); redrawChoice(); });
        }
      }, 'is-merge'));
      if (kws.length === 1 && !cns.length) choiceTools.appendChild(tool('Aliases', 'hash', true, function () {
        var t = kws[0];
        endChoice(); openAlias = t; redrawChoice(); drawCloud();
      }, 'is-alias'));
      choiceTools.appendChild(tool('Rename', 'edit', kws.length + cns.length === 1, function () {
        if (kws.length) {
          var from = kws[0];
          nameDialog('Rename keyword', 'Renaming \u201c' + from + '\u201d to:', from, 'Rename', function (v) {
            if (v === from) return;
            var into = preview().filter(function (x) { return U.fold(x) === U.fold(v) && U.fold(x) !== U.fold(from); })[0];
            endChoice();
            if (into) manual({ kind: 'merge', from: [from], into: into }); else manual({ kind: 'rename', from: from, to: v });
            redrawChoice();
          });
        } else {
          var cf = cns[0];
          nameDialog('Rename Concept', 'Renaming the Concept \u201c' + cf + '\u201d to:', cf, 'Rename', function (v) {
            if (v === cf) return;
            if (S.concepts().some(function (x) { return sameName(x.name, v) && U.fold(x.name) !== U.fold(cf); })) { D.toast('There is a Concept with that name'); return; }
            endChoice(); manual({ kind: 'concept-rename', from: cf, to: v }); redrawChoice();
          });
        }
      }, 'is-rename'));
    }
    // one small window for a new tag, a merge and a rename: a line saying what happens, a name, and the button
    function nameDialog(title, lead, start, confirmLabel, done) {
      var input = h('input.input.org-dialog-input', { type: 'text', 'aria-label': title, autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'Keyword name' });
      input.value = start || '';
      var entry = D.dialog({ title: title, confirm: confirmLabel,
        body: h('div', lead ? h('p.org-dialog-lead', lead) : null, input),
        onConfirm: guard(function () {
          var v = input.value.replace(/\s+/g, ' ').trim();
          if (v) done(v);
        }) });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var b = entry && entry.el ? entry.el.querySelector('.dialog .btn-primary') : null; if (b) b.click(); else { var x = document.querySelector('.dialog .btn-primary'); if (x) x.click(); } } });
      root.setTimeout(function () { input.focus(); input.select(); }, 60);
    }
    /** Merging keywords: which one is the main keyword; the others become its aliases (nothing is forgotten). */
    function mainDialog(group, done) {
      var pick = group[0], box = h('div.org-main-pick', { role: 'radiogroup', 'aria-label': 'Main keyword' });
      group.forEach(function (t, i) {
        var r = h('input', { type: 'radio', name: 'org-main', value: t });
        r.checked = i === 0;
        r.addEventListener('change', function () { if (r.checked) pick = t; });
        var n = 0;
        S.tagCounts().forEach(function (x) { if (U.fold(x.tag) === U.fold(t)) n = x.count; });
        box.appendChild(h('label.org-main-row', r, h('span', t), n ? h('span.org-main-n', plural(n, 'paper')) : null));
      });
      D.dialog({ title: 'Merge keywords', confirm: 'Merge',
        body: h('div', h('p.org-dialog-lead', 'Which is the main keyword? The others become its aliases: papers and chips show the main one, and the aliases are still looked for in titles and abstracts.'), box),
        onConfirm: guard(function () { done(pick); }) });
    }
    function quoteList(list) { return list.map(function (t) { return '\u201c' + t + '\u201d'; }).join(', ').replace(/, ([^,]*)$/, ' and $1'); }
    function drawBar() {
      D.clear(bar);
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function tool(label, ic, enabled, fn, cls) {
        return h('button.org-tool', { type: 'button', 'class': (cls || '') + (enabled ? '' : ' is-frozen'), disabled: enabled ? null : 'disabled', 'aria-label': label, onclick: guard(fn) },
          icon(ic, 21), h('span.org-tool-label', label));
      }
      // British or American spelling for the chosen keywords: each becomes a rename (or a merge, if the other spelling exists)
      bar.appendChild(tool('UK / US', 'globe', choosing && sel.length >= 1, function () {
        var list = sel.slice();
        function to(way) {
          endChoice();
          var n = 0;
          list.forEach(function (from) {
            var v = TESS.logic.spellAs(from, way);
            if (v === from) return;
            n++;
            var into = preview().filter(function (x) { return U.fold(x) === U.fold(v) && U.fold(x) !== U.fold(from); })[0];
            if (into) manual({ kind: 'merge', from: [from], into: into }); else manual({ kind: 'rename', from: from, to: v });
          });
          if (!n) { drawCloud(); D.toast('Already spelled that way'); }
        }
        D.actionSheet(plural(list.length, 'keyword'), [
          { icon: 'edit', label: 'British spelling', hint: 'ageing, tumour, organise, haemorrhage', action: guard(function () { to('uk'); }) },
          { icon: 'edit', label: 'American spelling', hint: 'aging, tumor, organize, hemorrhage', action: guard(function () { to('us'); }) }
        ]);
      }));
      // the keywords file: keywords, aliases and Concepts as plain lines, to read or change elsewhere (an AI) and bring back
      bar.appendChild(tool('Export', 'share', true, exportVocab, 'is-export'));
      bar.appendChild(tool('Import', 'import', true, function () { bridge.pickImport(); }, 'is-import'));
      var wand = tool('Organise', 'wand', true, askAi, 'is-ai');   // the wand, labelled as the other tools
      wand.setAttribute('aria-label', 'Organise with AI');
      bar.appendChild(wand);
    }
    function manual(p) { p.why = 'Your change'; p.papers = p.papers || 0; p.manual = true; add(p); }
    function quote(t) { return '\u201c' + t + '\u201d'; }
    // the AI's proposals: coloured chips, all on; tap one to switch it off (or on again), hold it to change the name in place
    // (aiChips is made with the screen, above)
    // a change's icon, as on the tools you use by hand: Add, Delete, Merge, Rename, and an arrow for a move
    var KIND_ICON = { merge: 'merge', rename: 'edit', 'delete': 'trash', 'new': 'plus', shelve: 'plus', move: 'next', untag: 'close',
      concept: 'hash', 'concept-rename': 'edit', 'concept-merge': 'merge', 'concept-delete': 'trash', 'concept-move': 'next', alias: 'hash' };
    function kindIcon(p) { return icon(KIND_ICON[p.kind] || 'plus', 13); }
    // a change to papers names them: the first title (shortened), and how many more
    function onPapers(p) {
      var t = (p.titles || []).filter(Boolean);
      if (!t.length) return '';
      var first = t[0].length > 70 ? t[0].slice(0, 68).replace(/\s+\S*$/, '') + '\u2026' : t[0];
      return ': \u201c' + first + '\u201d' + (t.length > 1 ? ' and ' + (t.length - 1) + ' more' : '');
    }
    function chipText(p, name) {
      if (p.kind === 'merge' || p.kind === 'concept-merge') return p.from.join(' + ') + ' \u2192 ' + name;
      if (p.kind === 'rename') return p.from + ' \u2192 ' + name;
      if (p.kind === 'delete') return p.tag;
      if (p.kind === 'alias') return p.tag + (p.add.length ? ' +' + p.add.join(', +') : '') + (p.drop.length ? ' \u2212' + p.drop.join(', \u2212') : '');
      if (p.kind === 'untag') return p.tag + ' \u00b7 ' + plural(p.papers, 'paper') + onPapers(p);
      if (p.kind === 'concept-delete') return p.name;
      if (p.kind === 'concept-move') return p.word + ': ' + p.from + ' \u2192 ' + p.to;
      if (p.kind === 'concept-rename') return p.from + ' \u2192 ' + name;
      if (p.kind === 'concept') return (p.was && U.fold(p.was) !== U.fold(name) ? p.was + ' \u2192 ' : '') + name +
        (p.add && p.add.length ? ' +' + p.add.length : '') + (p.drop && p.drop.length ? ' \u2212' + p.drop.length : '');
      if (p.kind === 'shelve' || p.kind === 'move') return name + (p.papers ? ' \u00b7 ' + plural(p.papers, 'paper') : '') + onPapers(p);
      return name + (p.papers ? ' \u00b7 ' + p.papers : '');
    }
    // what a change does, in rows under its chip: the papers by full title, the keywords a Concept gets or loses ...
    function changeDetail(p, name) {
      var out = [];
      function rows(head, list, cls) {
        if (!list || !list.length) return;
        out.push(h('p.org-detail-head', head));
        out.push(h('ul.org-detail-rows' + (cls ? '.' + cls : ''), list.map(function (x) { return h('li', x); })));
      }
      var counts = {};
      S.tagCounts().forEach(function (t) { counts[U.fold(t.tag)] = t.count; });
      function withCount(t) { var n = counts[U.fold(t)] || 0; return t + (n ? ' (' + plural(n, 'paper') + ')' : ''); }
      function titlesWith(tag) {
        return refs.filter(function (r) { return (r.tags || []).some(function (t) { return U.fold(t) === U.fold(tag); }); }).map(function (r) { return r.title || 'Untitled'; });
      }
      function conceptWords(n) { var c = S.concepts().filter(function (x) { return U.fold(x.name) === U.fold(n); })[0]; return c ? c.words || [] : []; }
      var k = p.kind;
      if (k === 'merge') {
        rows('Joined into ' + name, p.from.map(withCount));
        rows('Kept as aliases of ' + name, p.from.filter(function (t) { return U.fold(t) !== U.fold(name); }));
        rows('Papers', U.uniq([].concat.apply([], p.from.map(titlesWith))));
      }
      else if (k === 'rename') { out.push(h('p.org-detail-head', p.from + ' becomes ' + name)); rows('Papers', titlesWith(p.from)); }
      else if (k === 'delete') rows('Taken off these papers', titlesWith(p.tag));
      else if (k === 'alias') {
        rows('Aliases added to ' + p.tag, p.add, 'is-add');
        rows('Aliases forgotten', p.drop, 'is-drop');
        var joined = p.add.filter(function (a) { return titlesWith(a).length; });
        if (joined.length) rows('Keywords of yours that become aliases (their papers get ' + p.tag + ')', joined.map(withCount));
      }
      else if (k === 'untag') rows('Taken off these papers', p.titles);
      else if (k === 'shelve' || k === 'move' || k === 'new') rows((k === 'move' ? 'Moved to ' : 'Given to ') + name, p.titles || (p.ids || []).map(function (id) { var r = S.get(id); return r ? r.title : ''; }).filter(Boolean));
      else if (k === 'concept') {
        rows('Keywords added', p.add, 'is-add');
        rows('Keywords taken out', p.drop, 'is-drop');
        rows('Its keywords then', p.words);
      } else if (k === 'concept-merge') { p.from.forEach(function (n) { rows(n, conceptWords(n)); }); rows('Its keywords then', p.words); }
      else if (k === 'concept-rename') { out.push(h('p.org-detail-head', p.from + ' becomes ' + name)); rows('Its keywords', conceptWords(p.from)); }
      else if (k === 'concept-delete') rows('Its keywords (they stay as keywords)', conceptWords(p.name));
      else if (k === 'concept-move') out.push(h('p.org-detail-head', p.word + ' leaves ' + p.from + ' and joins ' + p.to));
      if (p.why) out.push(h('p.org-detail-why', p.why));
      if (!fixedName(p)) out.push(h('p.org-detail-why', 'Hold the chip to change the name.'));
      return out;
    }
    // changes with no new name to edit: a keyword or Concept removed, a keyword moved
    function fixedName(p) { return p.kind === 'alias' || p.kind === 'delete' || p.kind === 'untag' || p.kind === 'concept-delete' || p.kind === 'concept-move'; }
    function addChip(p) {
      var it = { p: p, on: true, chip: true };
      var target = p.kind === 'merge' || p.kind === 'concept-merge' ? p.into : p.kind === 'rename' || p.kind === 'concept-rename' ? p.to
        : p.kind === 'concept' ? p.name : p.kind === 'new' ? p.tag : p.shelf || '';
      it.input = h('input', { type: 'hidden' });
      it.input.value = target;
      var label = h('span.org-chip-text');
      var chip = h('button.label-chip.org-chip.is-on', { type: 'button', 'aria-pressed': 'true' }, kindIcon(p), label);
      function paint() {
        label.textContent = chipText(p, it.input.value);
        chip.style.setProperty('--c', labelColour(it.input.value || p.tag || p.name || p.word || ''));
        chip.classList.toggle('is-on', it.on);
        chip.classList.toggle('is-delete', p.kind === 'delete' || p.kind === 'untag' || p.kind === 'concept-delete');
        chip.setAttribute('aria-pressed', it.on ? 'true' : 'false');
      }
      it.refresh = paint;
      // hold (or double-click with a mouse): the chip becomes a text box with the name; Enter or leaving it keeps the change
      function edit() {
        if (fixedName(p)) return;
        var box = h('input.input.org-chip-edit', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Keyword name' });
        box.value = it.input.value;
        box.style.width = Math.max(8, box.value.length + 2) + 'ch';
        chip.parentNode.replaceChild(box, chip);
        box.focus(); box.select();
        keepAboveKeyboard(box);
        var done = false;
        function finish(keep) {
          if (done) return; done = true;
          var v = box.value.replace(/\s+/g, ' ').trim();
          if (keep && v) { it.input.value = v; it.on = true; }
          if (box.parentNode) box.parentNode.replaceChild(chip, box);
          paint(); count();
        }
        box.addEventListener('input', function () { box.style.width = Math.max(8, box.value.length + 2) + 'ch'; });
        box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
        box.addEventListener('blur', function () { finish(true); });
      }
      var timer = null, held = false;
      chip.addEventListener('pointerdown', function () { held = false; timer = root.setTimeout(function () { held = true; edit(); }, 520); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { chip.addEventListener(n, function () { root.clearTimeout(timer); }); });
      chip.addEventListener('contextmenu', function (e) { e.preventDefault(); if (!held) { root.clearTimeout(timer); edit(); } });
      chip.addEventListener('dblclick', function (e) { e.preventDefault(); edit(); });
      // the tick box on the left switches the change on or off; a tap on the chip opens what it does, in rows
      var tick = h('input.org-change-tick', { type: 'checkbox', 'aria-label': 'Apply this change' });
      tick.checked = it.on;
      tick.addEventListener('change', function () { it.on = tick.checked; paint(); count(); });
      var detail = null;
      chip.setAttribute('aria-expanded', 'false');
      chip.addEventListener('click', function (e) {
        if (held) { e.preventDefault(); held = false; return; }
        if (detail) { detail.parentNode.removeChild(detail); detail = null; wrap.classList.remove('is-open'); chip.setAttribute('aria-expanded', 'false'); return; }
        detail = h('div.org-change-detail', changeDetail(p, it.input.value));
        wrap.appendChild(detail);
        wrap.classList.add('is-open');
        chip.setAttribute('aria-expanded', 'true');
      });
      var wrap = h('span.org-change', tick, chip);
      var basePaint = paint;
      paint = function () { basePaint(); tick.checked = it.on; wrap.classList.toggle('is-off', !it.on); };
      it.refresh = paint;
      paint();
      it.card = wrap;
      it.check = tick;
      items.push(it);
      count();
      return it;
    }
    // what each change does, for its group in the list (and in the confirmation)
    function groupOf(p) {
      var k = p.kind;
      if (k === 'merge') return 'Merge keywords';
      if (k === 'rename') return 'Rename keywords';
      if (k === 'delete') return 'Remove keywords';
      if (k === 'alias') return 'Aliases';
      if (k === 'new') return 'Create keywords';
      if (k === 'shelve') return 'Add keywords to papers';
      if (k === 'move') return 'Move papers to keywords';
      if (k === 'concept-rename') return 'Rename Concepts';
      if (k === 'concept') return p.was ? 'Revise Concepts' : 'Create Concepts';
      if (k === 'untag') return 'Remove keywords from papers';
      if (k === 'concept-merge') return 'Merge Concepts';
      if (k === 'concept-delete') return 'Remove Concepts';
      if (k === 'concept-move') return 'Move keywords between Concepts';
      return 'Other changes';
    }
    var GROUP_ORDER = ['Aliases', 'Merge keywords', 'Rename keywords', 'Remove keywords', 'Create keywords', 'Add keywords to papers', 'Remove keywords from papers', 'Move papers to keywords',
      'Create Concepts', 'Revise Concepts', 'Rename Concepts', 'Merge Concepts', 'Move keywords between Concepts', 'Remove Concepts', 'Other changes'];
    // the changes, yours and the AI's, as chips in groups (as in the confirmation): tap a chip to switch it off or on,
    // hold it to change the name; each group switched all on or all off at once
    function drawChanges() {
      if (list.querySelector('.org-chip-edit')) return;   // a name being typed: drawn again when it is done
      D.clear(list);
      if (!items.length) { emptyNote(); return; }
      var groups = [], byName = {};
      items.forEach(function (it) {
        var g = groupOf(it.p);
        if (!byName[g]) { byName[g] = { name: g, list: [] }; groups.push(byName[g]); }
        byName[g].list.push(it);
      });
      groups.sort(function (a, b) { return GROUP_ORDER.indexOf(a.name) - GROUP_ORDER.indexOf(b.name); });
      groups.forEach(function (g) {
        var on = g.list.filter(function (it) { return it.on; }).length;
        var toggle = h('button.inline-link.org-group-all', { type: 'button', onclick: guard(function () {
          var all = g.list.every(function (it) { return it.on; });
          g.list.forEach(function (it) { it.on = !all; if (it.refresh) it.refresh(); });
          count();
        }) }, on === g.list.length ? 'None' : 'All');
        list.appendChild(h('section.org-group',
          h('div.org-group-head', h('b', g.name), h('span.org-group-count', on + ' of ' + g.list.length), toggle),
          h('div.label-cloud.org-group-chips.org-ai-chips', g.list.map(function (it) { return it.card; }))));
      });
    }
    function add(p) {
      return addChip(p);
    }
    var local = G.propose(refs);
    local.forEach(add);
    function emptyNote() {
      if (!items.length && !list.querySelector('.org-empty')) list.appendChild(h('p.org-empty', 'No changes yet. Your keywords look tidy: no spellings to merge and nothing for the papers without keywords.'));
    }
    // AI proposals, when a service is set up: small steps, with progress, a running log and a time estimate
    if (T.configured()) {
      emptyNote();
    } else {
      emptyNote();
    }
    // the wand in the tools: asks first, then AI proposes deletes, merges, renames and new tags as tick boxes
    var aiStarted = false;
    function askAi() {
      if (!T.configured()) {
        D.dialog({ title: 'Organise keywords with AI?', body: 'AI is not set up yet. Add a key for a free online service; then it proposes deletes, merges, renames and new keywords for you to choose.',
          confirm: 'Set up AI', onConfirm: guard(openTagSetup) });
        return;
      }
      if (aiStarted) { D.toast('AI is already working on it'); return; }
      if (!G.steps(refs, local, 10, undefined, S.concepts()).length) { D.toast('Nothing for the AI to look at yet'); return; }
      // the instructions the AI gets, to read and revise (kept for next time); and whether to read every full text
      var guide = h('textarea.input.ai-guide', { rows: '9', 'aria-label': 'Instructions for the AI', spellcheck: 'true' });
      guide.value = S.getMeta('ai_organise_guide', '') || G.DEFAULT_GUIDE;
      // your edits kept on this phone as you type; Reset to default puts the default back and forgets them
      function keepGuide() { var g = guide.value.trim(); S.setMeta('ai_organise_guide', !g || g === G.DEFAULT_GUIDE ? '' : g); }
      guide.addEventListener('input', keepGuide);
      var reset = h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: function () { guide.value = G.DEFAULT_GUIDE; keepGuide(); } }, 'Reset to default');
      var pdfs = refs.filter(function (r) { return r.pdf; }).length;
      var full = h('input', { type: 'checkbox', 'aria-label': 'Read every full text' });
      full.checked = S.getMeta('ai_organise_fulltext', '') === '1';
      if (!pdfs) full.disabled = true;
      var extra = h('div.ai-guide-box',
        h('div.ai-guide-head', h('span.field-label', 'Instructions for the AI'), reset),
        guide,
        h('p.help-note.note-line.flush', 'Tesseract adds your keywords, Concepts and papers after this, and the answer format it reads back.'),
        h('label.ai-fulltext', full, h('span', h('span.ai-fulltext-title', 'Read every full text: 10 new keywords per paper'),
          h('span.ai-fulltext-sub', pdfs ? 'One more request for ' + (pdfs === 1 ? 'the paper' : 'each of the ' + pdfs + ' papers') + ' with a PDF (slower; the whole PDF with Gemini, its first pages with the other services).' : 'None of your papers has a PDF yet.'))));
      chooseAi('Organise keywords with AI?', 'Organise',
        'The AI reads your keywords, your Concepts and the papers\u2019 titles and abstracts; it revises and adds Concepts (other spellings, wordings and closely related keywords, and better names), and proposes merges, renames (capitals, spelling, punctuation, hyphens), deletes, and ' +
          '10 keywords for each paper, at least 5 of them new. Each comes as a coloured chip, switched on: tap one to switch it off, hold it to change the name. Nothing changes until you apply.',
        function () {
          if (aiStarted) return;
          var g = guide.value.trim();
          S.setMeta('ai_organise_guide', !g || g === G.DEFAULT_GUIDE ? '' : g);
          S.setMeta('ai_organise_fulltext', full.checked ? '1' : '');
          var plan = G.steps(refs, local, 10, undefined, S.concepts(), { guide: g, fullText: full.checked && pdfs > 0 });
          aiStarted = true; runAi(plan, T.chain().map(function (p) { return p.name; }).join(', ').replace(/, ([^,]*)$/, ' and $1'));
        }, extra, true);
    }
    function clock(ms) {
      var t = Math.max(0, Math.round(ms / 1000));
      return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2);
    }
    function runAi(plan, who) {
      var started = Date.now(), done = 0, found = 0, stopping = false, timer = null, finished = false;
      var shelfCards = {};   // AI shelve proposals by shelf, so batches add to one card
      var bar = h('span', { style: 'width:0%' });
      var barBox = h('div.local-bar.org-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(plan.length), 'aria-valuenow': '0' }, bar);
      var status = h('p.org-status');
      var timing = h('p.org-timing');
      var log = h('ul.org-log');
      var stop = h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: guard(function () {
        stopping = true; stop.disabled = true; stop.textContent = 'Stopping after this step\u2026';
      }) }, 'Stop');
      // a bar for each AI service, all asked at once (their steps done), and one for combining their answers
      var lanes = {};
      function lane(id, name) {
        if (lanes[id]) return lanes[id];
        var fill = h('span', { style: 'width:0%' }), state = h('span.org-lane-state', 'Waiting');
        var row = h('div.org-lane', h('div.org-lane-head', h('span.org-lane-name', name), state),
          h('div.local-bar.org-lane-bar', { role: 'progressbar', 'aria-label': name, 'aria-valuemin': '0', 'aria-valuemax': String(plan.length), 'aria-valuenow': '0' }, fill));
        lanes[id] = { row: row, fill: fill, state: state, done: 0 };
        laneBox.appendChild(row);
        return lanes[id];
      }
      var laneBox = h('div.org-lanes');
      T.chain().forEach(function (p) { lane(p.id, p.name); });
      var mix = lane('_combine', 'Combining the answers');
      function onProgress(ev) {
        if (ev.state === 'combining' || ev.state === 'combined' || ev.combining) {
          mix.state.textContent = ev.state === 'combining' ? ev.name + '\u2026' : ev.state === 'combined' ? 'By ' + ev.name : ev.name + ' failed; next';
          mix.row.classList.toggle('is-busy', ev.state === 'combining');
          if (ev.state === 'combined') { mix.done++; mix.fill.style.width = Math.round(mix.done / plan.length * 100) + '%'; }
          return;
        }
        var l = lane(ev.id, ev.name);
        l.row.classList.toggle('is-busy', ev.state === 'asking');
        l.row.classList.toggle('is-failed', ev.state === 'failed');
        if (ev.state === 'asking') l.state.textContent = 'Working on step ' + (current + 1) + '\u2026';
        else {
          l.done++;
          l.fill.style.width = Math.round(l.done / plan.length * 100) + '%';
          l.fill.parentNode.setAttribute('aria-valuenow', String(l.done));
          l.state.textContent = ev.state === 'failed' ? 'Failed: ' + String(ev.message || '').slice(0, 60) : l.done + ' of ' + plan.length;
        }
      }
      var current = 0;
      aiRow.appendChild(h('div.org-progress',
        h('p.org-wait', h('span.spinner.spinner-small', { 'aria-hidden': 'true' }), 'Asking ' + who + ' at once for more proposals'),
        barBox, laneBox, status, timing, log, stop));
      function tick() {
        if (!aiRow.isConnected) { clearInterval(timer); return; }
        var el = Date.now() - started;
        var share = done ? (done / plan.length) : 0;
        var pct = Math.round(share * 100);
        bar.style.width = pct + '%';
        barBox.setAttribute('aria-valuenow', String(done));
        if (finished) return;
        timing.textContent = done
          ? 'Elapsed ' + clock(el) + ' \u00b7 about ' + clock(el / done * (plan.length - done)) + ' left (' + done + ' of ' + plan.length + ' steps done)'
          : 'Elapsed ' + clock(el) + ' \u00b7 estimate after the first step.';
      }
      timer = setInterval(tick, 1000);
      function note(text) { log.appendChild(h('li', text)); }
      function finish(msg) {
        finished = true;
        clearInterval(timer);
        bar.style.width = '100%';
        D.clear(aiRow);
        aiRow.appendChild(h('ul.org-log', Array.prototype.map.call(log.children, function (li) { return h('li', li.textContent); })));
        aiRow.appendChild(h('p.org-note', msg + ' Total time ' + clock(Date.now() - started) + '. The coloured chips come from ' + who + ', which ' + (/ and /.test(who) ? 'were' : 'was') + ' sent your keywords and the papers\u2019 titles and the start of their abstracts.'));
        emptyNote();
      }
      function addAi(p) {
        if (p.kind === 'shelve' || p.kind === 'move') {
          var k = p.kind + ':' + U.fold(p.shelf), ex = shelfCards[k];
          if (ex) {
            ex.p.ids = ex.p.ids.concat(p.ids); ex.p.titles = ex.p.titles.concat(p.titles); ex.p.papers = ex.p.ids.length;
            if (p.from) { ex.p.from = ex.p.from || {}; Object.keys(p.from).forEach(function (id) { ex.p.from[id] = p.from[id]; }); }
            ex.refresh();
            return;
          }
          shelfCards[k] = add(p);
        } else add(p);
      }
      function next(i) {
        if (!aiRow.isConnected) { clearInterval(timer); return; }
        if (i >= plan.length || stopping) { finish(stopping && i < plan.length ? 'Stopped after ' + done + ' of ' + plan.length + ' steps.' : (found ? 'Finished.' : 'Finished; the AI had nothing more to propose.')); return; }
        var st = plan[i], t0 = Date.now();
        current = i;
        status.textContent = 'Step ' + (i + 1) + ' of ' + plan.length + ': ' + st.label + '\u2026';
        var job = { prompt: st.prompt.text, json: !!st.prompt.json };
        if (st.pdf) {
          var pages = '';
          try { pages = JSON.parse(bridge.pdfText(st.pdf)).text || ''; } catch (e) { pages = ''; }
          job = { prompt: st.prompt.text + (pages ? '\nThe paper\'s text:\n' + pages.slice(0, 30000) : ''), pdfFile: st.pdf, pdfPrompt: st.prompt.text + '\nThe paper is the attached PDF.' };
        }
        job.everyone = true;
        job.onProgress = guard(function (ev) { if (aiRow.isConnected) onProgress(ev); });
        // an answer that cannot be read is asked for once more, saying so (from the first service ready, then the next)
        var retried = false;
        function ask(j) { T.generate(j, answered); }
        var answered = guard(function (err, text, info) {
          if (!aiRow.isConnected) { clearInterval(timer); return; }
          if (!err && !retried && st.prompt.json && !G.parse(text, st.prompt)) {
            retried = true;
            note('Step ' + (i + 1) + ': the answer could not be read; asking ' + (info && info.name ? info.name.split(',')[0] : 'again') + ' once more');
            ask({ prompt: st.prompt.text + '\n\nYour last answer could not be read. Answer again with only the JSON object described above: {"actions": [...]}.', json: true, single: true,
              onProgress: job.onProgress });
            return;
          }
          var secs = Math.round((Date.now() - t0) / 1000);
          done++;
          if (err) {
            note('Step ' + (i + 1) + ' failed after ' + secs + ' s: ' + err.message);
            finish('Stopped: ' + err.message);
            return;
          }
          var more = G.parse(text, st.prompt);
          if (!more) {
            var said = String(text || '').replace(/\s+/g, ' ').trim();
            note('Step ' + (i + 1) + ': ' + info.name + ' answered in a form Tesseract could not read (' + secs + ' s)' +
              (said ? ': \u201c' + said.slice(0, 140) + (said.length > 140 ? '\u2026' : '') + '\u201d' : ': an empty answer') +
              '. A larger model gives better results.');
          }
          else {
            more = G.fresh(local, more);
            var drop = list.querySelector('.org-empty');
            if (drop) drop.parentNode.removeChild(drop);
            more.forEach(addAi);
            found += more.length;
            note('Step ' + (i + 1) + ': ' + (more.length ? plural(more.length, 'proposal') + ' added' : 'nothing to add') + ' (' + secs + ' s)');
          }
          tick();
          next(i + 1);
        });
        ask(job);
      }
      setTimeout(function () { tick(); next(0); }, 0);   // after the screen is on show
    }
    function chosenOf(it) {
      var p = it.p, v = it.input.value.replace(/\s+/g, ' ').trim();
      var c = {};
      Object.keys(p).forEach(function (k) { c[k] = p[k]; });
      if (p.kind === 'merge' || p.kind === 'concept-merge') c.into = v || p.into;
      else if (p.kind === 'rename' || p.kind === 'concept-rename') c.to = v || p.to;
      else if (p.kind === 'concept') c.name = v || p.name;
      else if (p.kind === 'new') c.tag = v || p.tag;
      else if (!fixedName(p) && p.kind !== 'concept-merge') c.shelf = v || p.shelf;
      return c;
    }
    function confirmRun() {
      var chosen = items.filter(function (it) { return it.on; });
      if (!chosen.length) return;
      var lines = chosen.map(function (it) {
        if (it.chip && it.p.kind === 'shelve') return (it.input.value || it.p.shelf) + (it.p.papers ? ' \u00b7 ' + plural(it.p.papers, 'paper') : '');
        if (it.chip) return chipText(it.p, it.input.value);
        var v = it.input.value.trim(), hd = it.card.querySelector('.org-head').textContent;
        // short: the keywords and an arrow
        if (it.p.kind === 'merge' && it.p.from) return it.p.from.join(' + ') + ' \u2192 ' + (v || it.p.into);
        if (it.p.kind === 'rename' && it.p.from) return it.p.from + ' \u2192 ' + (v || it.p.to);
        if (it.p.kind === 'delete' && it.p.tag) return it.p.tag;
        if (it.p.kind === 'new' && v) return v;
        if (it.p.kind === 'concept-rename' && it.p.from) return it.p.from + ' \u2192 ' + (v || it.p.to);
        if (it.p.kind === 'concept') return v || it.p.name;
        if (it.p.kind === 'concept-rename') return hd + ' to \u201c' + v + '\u201d';
        if (it.p.kind === 'concept') return hd + (v && v !== it.p.name ? ', named \u201c' + v + '\u201d' : it.p.was ? '' : ', named \u201c' + it.p.name + '\u201d');
        return hd + (it.p.kind === 'delete' || it.p.manual ? '' : ': ' + v);
      });
      // the changes as chips to switch on and off, grouped by what they do and to what (keywords or Concepts); each
      // group can be switched all on or all off. Switched here, a change is switched in the list behind too
      function setOn(it, on) {
        it.on = on;
        if (it.chip) { if (it.refresh) it.refresh(); }
        else { it.check.checked = on; it.card.classList.toggle('is-off', !on); }
      }
      var applyBtn = null, title = h('span'), groups = [], byName = {};
      chosen.forEach(function (it, i) {
        var g = groupOf(it.p);
        if (!byName[g]) { byName[g] = { name: g, list: [] }; groups.push(byName[g]); }
        byName[g].list.push({ it: it, text: lines[i] });
      });
      groups.sort(function (a, b) { return GROUP_ORDER.indexOf(a.name) - GROUP_ORDER.indexOf(b.name); });
      function recount() {
        var n = chosen.filter(function (it) { return it.on; }).length;
        title.textContent = 'Apply ' + plural(n, 'change') + '?';
        if (applyBtn) { applyBtn.disabled = !n; applyBtn.textContent = n ? 'Apply ' + n : 'Apply'; }
        groups.forEach(function (g) {
          var on = g.list.filter(function (x) { return x.it.on; }).length;
          g.count.textContent = on + ' of ' + g.list.length;
          g.toggle.textContent = on === g.list.length ? 'None' : 'All';
          g.list.forEach(function (x) { x.chip.classList.toggle('is-on', x.it.on); x.chip.setAttribute('aria-pressed', x.it.on ? 'true' : 'false'); });
        });
        count();
      }
      var box = h('div.org-confirm');
      groups.forEach(function (g) {
        g.count = h('span.org-group-count');
        g.toggle = h('button.inline-link.org-group-all', { type: 'button', onclick: function () {
          var on = !g.list.every(function (x) { return x.it.on; });
          g.list.forEach(function (x) { setOn(x.it, on); });
          recount();
        } });
        var chips = h('div.org-group-chips', g.list.map(function (x) {
          x.chip = h('button.org-cchip', { type: 'button', onclick: function () { setOn(x.it, !x.it.on); recount(); } }, kindIcon(x.it.p), h('span', x.text));
          return x.chip;
        }));
        box.appendChild(h('section.org-group', h('div.org-group-head', h('b', g.name), g.count, g.toggle), chips));
      });
      D.dialog({ title: '', confirm: 'Apply', body: h('div.org-confirm-box', h('div.org-confirm-head', h('b.org-confirm-title', title)), box),
        onConfirm: guard(function () { if (items.some(function (it) { return it.on; })) run(); }) });
      var dlg = doc.querySelectorAll('.overlay-dialog');
      dlg = dlg[dlg.length - 1];
      applyBtn = dlg ? dlg.querySelector('.dialog-buttons .btn-primary') : null;
      recount();
    }
    function run() {
      var chosen = items.filter(function (it) { return it.on; }).map(chosenOf);
      // Concepts: renamed first, then merged, then moved or revised, deleted last, so each finds the Concept it names
      // (a change named after a Concept renamed or merged in this run follows it there)
      var RANK = { 'concept-rename': 1, 'concept-merge': 2, 'concept-move': 3, concept: 3, 'concept-delete': 4 };
      chosen = chosen.map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) {
        var ra = RANK[a.c.kind] || 0, rb = RANK[b.c.kind] || 0;
        return ra - rb || a.i - b.i;
      }).map(function (x) { return x.c; });
      conceptNotes = [];
      var before = {};
      S.all({}).forEach(function (ref) { before[ref.id] = (ref.tags || []).join('\n'); });
      chosen.forEach(function (c) {
        if (c.kind === 'merge') { c.from.forEach(function (t) { if (U.fold(t) !== U.fold(c.into)) keepColour(t, c.into); }); S.retag(c.from, c.into); S.addAliases(c.into, c.from); }
        else if (c.kind === 'rename') { keepColour(c.from, c.to); S.retag([c.from], c.to); }
        else if (c.kind === 'delete') S.retag([c.tag], '');
        else if (c.kind === 'new') S.addTag(c.tag);
        else if (c.kind === 'alias') {
          if (c.add.length) { c.add.forEach(function (a) { keepColour(a, c.tag); }); S.addAliases(c.tag, c.add); }
          c.drop.forEach(function (a) { S.removeAlias(c.tag, a); });
        }
        else if (/^concept/.test(c.kind)) applyConcept(c);
        else {
          S.all({}).forEach(function (ref) {
            var next = G.apply({ id: ref.id, tags: ref.tags }, c);
            if (next) { ref.tags = next; S.update(ref.id, ref); }
          });
        }
      });
      var changed = 0;
      S.all({}).forEach(function (ref) { if (before[ref.id] !== (ref.tags || []).join('\n')) changed++; });
      if (host) openOrganise(host); else pop();
      refreshLibrary(false);
      if (roots.folders && roots.folders.render) roots.folders.render();
      var note = conceptNotes.length ? ' ' + conceptNotes.join(' ') : '';
      D.toast((changed ? 'Keywords tidied: ' + plural(changed, 'paper') + ' changed.' : 'Keywords updated.') + note);
    }
    var conceptNotes = [];
    // Concepts: a revised or new one replaces any of the same name; a new name carries the reading logic along
    var renamedTo = {};   // folded old name -> the name it has now (renamed or merged in this run)
    function currentName(n) {
      var seen = {};
      while (renamedTo[U.fold(n)] && !seen[U.fold(n)]) { seen[U.fold(n)] = 1; n = renamedTo[U.fold(n)]; }
      return n;
    }
    function cleanName(n) { return U.capital(String(n || '').replace(/[,@]/g, ' ').replace(/\s+/g, ' ').trim()); }
    // a Concept's name is a keyword too: an existing keyword of that name (any spelling) gives its spelling, else it is added
    function asKeyword(n) {
      var kw = S.tagCounts().filter(function (t) { return sameName(t.tag, n); })[0];
      if (kw) return kw.tag;
      S.addTag(n);
      return n;
    }
    function applyConcept(c) {
      var list = S.concepts();
      function named(n) { n = currentName(n); return list.filter(function (x) { return sameName(x.name, n); })[0]; }
      if (c.kind === 'concept-delete') {
        var gone = named(c.name);
        if (!gone) return;
        S.setConcepts(list.filter(function (x) { return x !== gone; }));
        var used = conceptUses(gone.name);
        if (used) conceptNotes.push('@' + gone.name + ' was in ' + plural(used, 'keyword group') + ' of your search logic: ' + (used === 1 ? 'it matches' : 'they match') + ' nothing now.');
        return;
      }
      if (c.kind === 'concept-merge') {
        var into = cleanName(c.into);
        if (!into) return;
        var froms = c.from.map(named).filter(Boolean), target = named(into);
        if (!froms.length) return;
        // into an existing Concept (one of them, or another): it keeps its spelling; a new name: a keyword too
        into = target ? target.name : asKeyword(into);
        var words = [];
        froms.concat(target && froms.indexOf(target) < 0 ? [target] : []).forEach(function (x) {
          x.words.forEach(function (w) { if (!words.some(function (y) { return sameName(y, w); })) words.push(w); });
        });
        list = list.filter(function (x) { return x !== target && froms.indexOf(x) < 0; });
        list.push({ name: into, words: words });
        S.setConcepts(list);
        // the reading logic follows: each merged Concept's name becomes the new one
        froms.forEach(function (x) { if (!sameName(x.name, into)) { renameConceptInLogic(x.name, into); renamedTo[U.fold(x.name)] = into; } });
        return;
      }
      if (c.kind === 'concept-move') {
        var from = named(c.from), to = named(c.to);
        if (!from) return;
        from.words = from.words.filter(function (w) { return !sameName(w, c.word); });
        if (to) { if (!to.words.some(function (w) { return sameName(w, c.word); })) to.words.push(c.word); }
        else list.push({ name: asKeyword(cleanName(c.to)), words: [c.word] });
        S.setConcepts(list);
        return;
      }
      if (c.kind === 'concept-rename') {
        var old = named(c.from), newName = cleanName(c.to);
        if (!old || !newName || sameName(old.name, newName)) return;
        // a name another Concept has: not renamed (merge them instead), and said so
        if (list.some(function (x) { return x !== old && sameName(x.name, newName); })) { conceptNotes.push(old.name + ' was not renamed: there is a Concept named ' + newName + ' (merge them instead).'); return; }
        newName = asKeyword(newName);
        list = list.map(function (x) { return x === old ? { name: newName, words: x.words } : x; });
        S.setConcepts(list);
        renameConceptInLogic(old.name, newName);
        renamedTo[U.fold(old.name)] = newName;
        return;
      }
      // a Concept renamed in this same run is found, and kept, by its new name
      var now = c.was ? currentName(c.was) : '';
      var was = now && list.filter(function (x) { return sameName(x.name, now); })[0];
      var name = cleanName(c.was && sameName(c.name, c.was) ? now : c.name);
      if (!name) return;
      list = list.filter(function (x) { return x !== was && !sameName(x.name, name); });
      list.push({ name: name, words: c.words });
      S.setConcepts(list);
      if (was && !sameName(was.name, name)) renameConceptInLogic(was.name, name);
    }
    function keepColour(from, to) {
      labelColour(from);
      var a = U.fold(from), b = U.fold(to);
      if (labelMap[a] !== undefined && labelMap[b] === undefined) { labelMap[b] = labelMap[a]; S.setMeta('label_colours', JSON.stringify(labelMap)); }
    }
    // a keywords file brought in: its changes as chips to tick (additions on, removals off until you tick them)
    if (pendingVocab) { var pv = pendingVocab; pendingVocab = null; vocabChanges(pv).forEach(function (p) { var it = add(p); if (p.off && it) { it.on = false; it.refresh(); } }); drawChanges(); count(); }
    count();
    if (host) {
      D.clear(host);
      host.appendChild(form);
      host.appendChild(h('div.org-inline-apply', { hidden: apply.hidden ? 'hidden' : null }, apply));
      return;
    }
    var view = frame('Keywords and Concepts', D.iconButton('sparkle', 'AI models', guard(openTagSetup)), form, apply);
    push(view);
  }


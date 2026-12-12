  // =====================================================================
  // A paper someone brought in (Public library, a message thread): a box that opens to a preview with Add to library
  // =====================================================================

  // a date as milliseconds; sorting asks for each paper's date many times, so each date text is read once
  var whenMemo = Object.create(null);
  function whenOf(at) {
    var k = String(at === null || at === undefined ? '' : at);
    var got = whenMemo[k];
    if (got !== undefined) return got;
    var t = Date.parse(/^\d{4}$/.test(at || '') ? at + '-07-01' : /^\d{4}-\d{2}$/.test(at || '') ? at + '-15' : at);
    return (whenMemo[k] = isNaN(t) ? 0 : t);
  }
  /** For the time slider: when a date's period ends (a year: its last day, a month: its last day; a full date: that day),
   *  so a paper dated only 2026 counts as recent all year. 0 when there is no date. */
  function endOf(at) {
    var s = String(at === null || at === undefined ? '' : at);
    var t = /^\d{4}$/.test(s) ? Date.parse(s + '-12-31') : /^\d{4}-\d{2}$/.test(s) ? Date.parse(s + '-01') + 31 * 86400000 - 1 : Date.parse(s);
    return isNaN(t) ? 0 : t;
  }

  var ROLE = { shared: 'shared this', sent: 'sent this', published: 'published this', journal: 'published this', search: 'matched this' };

  // Standard abbreviations of words in journal titles (ISO 4 style, as in PubMed): Nature Neuroscience -> Nat Neurosci.
  var JOURNAL_WORDS = {
    academy: 'Acad', acta: 'Acta', advances: 'Adv', aging: 'Aging', alzheimers: 'Alzheimers', american: 'Am', analytical: 'Anal', anatomy: 'Anat',
    annals: 'Ann', annual: 'Annu', applied: 'Appl', archives: 'Arch', association: 'Assoc', behavior: 'Behav', behavioral: 'Behav', behavioural: 'Behav',
    biochemistry: 'Biochem', biochemical: 'Biochem', bioinformatics: 'Bioinformatics', biological: 'Biol', biology: 'Biol', biomedical: 'Biomed',
    biomedicine: 'Biomed', biophysics: 'Biophys', biophysical: 'Biophys', biotechnology: 'Biotechnol', brain: 'Brain', british: 'Br', bulletin: 'Bull',
    cancer: 'Cancer', cardiology: 'Cardiol', cell: 'Cell', cellular: 'Cell', cerebral: 'Cereb', chemical: 'Chem', chemistry: 'Chem', clinical: 'Clin',
    cognitive: 'Cogn', communications: 'Commun', comparative: 'Comp', computational: 'Comput', current: 'Curr', dementia: 'Dement', development: 'Dev',
    developmental: 'Dev', disease: 'Dis', diseases: 'Dis', disorders: 'Disord', ecology: 'Ecol', endocrinology: 'Endocrinol', engineering: 'Eng',
    environmental: 'Environ', epidemiology: 'Epidemiol', european: 'Eur', evolution: 'Evol', evolutionary: 'Evol', experimental: 'Exp', frontiers: 'Front',
    general: 'Gen', genetics: 'Genet', genomics: 'Genomics', geriatric: 'Geriatr', health: 'Health', human: 'Hum', immunology: 'Immunol', international: 'Int',
    investigation: 'Invest', journal: 'J', letters: 'Lett', medical: 'Med', medicine: 'Med', metabolism: 'Metab', methods: 'Methods', microbiology: 'Microbiol',
    molecular: 'Mol', national: 'Natl', nature: 'Nat', neural: 'Neural', neurobiology: 'Neurobiol', neurochemistry: 'Neurochem', neurodegeneration: 'Neurodegener',
    neurological: 'Neurol', neurology: 'Neurol', neuropathologica: 'Neuropathol', neuropathology: 'Neuropathol', neurophysiology: 'Neurophysiol',
    neuropsychopharmacology: 'Neuropsychopharmacol', neuroscience: 'Neurosci', neurosciences: 'Neurosci', neurosurgery: 'Neurosurg', nucleic: 'Nucleic',
    oncology: 'Oncol', opinion: 'Opin', pathology: 'Pathol', pharmacology: 'Pharmacol', physical: 'Phys', physics: 'Phys', physiology: 'Physiol',
    proceedings: 'Proc', psychiatric: 'Psychiatr', psychiatry: 'Psychiatry', psychological: 'Psychol', psychology: 'Psychol', public: 'Public',
    quarterly: 'Q', research: 'Res', review: 'Rev', reviews: 'Rev', royal: 'R', science: 'Sci', sciences: 'Sci', scientific: 'Sci', society: 'Soc',
    surgery: 'Surg', systems: 'Syst', technology: 'Technol', therapy: 'Ther', translational: 'Transl', united: 'U', states: 'S'
  };
  var JOURNAL_SKIP = { of: 1, the: 1, and: 1, '&': 1, in: 1, for: 1, on: 1 };

  /** A journal's name for a tag: as it is when short, else abbreviated word by word (Acta Neuropathologica -> Acta Neuropathol). */
  // journals whose short name is not made from their words
  var JOURNAL_KNOWN = { 'proceedings of the national academy of sciences of the united states of america': 'Proc Natl Acad Sci USA',
    'proceedings of the national academy of sciences': 'Proc Natl Acad Sci USA', 'pnas': 'PNAS' };
  function shortJournal(name) {
    name = String(name || '').replace(/\s*[:(].*$/, '').trim();
    var known = JOURNAL_KNOWN[U.fold(name)];
    if (known) return known;
    if (name.length <= 16) return name;
    var words = name.split(/\s+/);
    if (words.length === 1) return name;
    return words.filter(function (w) { return !JOURNAL_SKIP[w.toLowerCase()]; }).map(function (w) {
      var k = U.fold(w).replace(/[^a-z]/g, ''), short = JOURNAL_WORDS[k];
      // a word kept whole keeps its apostrophe (Alzheimer's, not Alzheimers)
      if (short && /['\u2019]/.test(w) && short.toLowerCase() === k) return w.replace(/[.,]$/, '');
      return short || w.replace(/[.,]$/, '');
    }).join(' ');
  }

  /** The keyword groups (words joined by commas, all must appear) that a folded title and abstract match. */
  /**
   * Who brought a paper in, pooled: the authors you read ("wrote this") and the journal ("published this", or "wrote this
   * in" after the authors), then the keyword tags it matched once; searches likewise ("matched this"); each share or send on its own line.
   */
  /**
   * A Concept as a chip, wherever it appears (logic strings, matched keywords): a dashed border, and the number of
   * keywords it holds in front of its name. concepts: whose Concepts (someone else's shared logic), else yours.
   */
  function conceptTag(name, spec, concepts, noCount) {
    var ck = TESS.logic.canonWords(name).join(' ');
    var c = (concepts || S.concepts()).filter(function (x) { return x && x.name && TESS.logic.canonWords(x.name).join(' ') === ck; })[0];
    var n = c ? (c.words || []).length : 0;
    return h(spec || 'span.kw-chip', { 'class': 'is-concept' + (c ? '' : ' is-missing'), style: '--c:' + labelColour(name),
      title: c ? (c.words || []).join(', ') : 'No such Concept' }, noCount ? null : h('span.concept-n', String(n)), c ? c.name : name);
  }

  function sourceLines(x, noteFor, openNote) {
    var lines = [];
    function pool(role, list) {
      if (!list.length) return;
      // what brought it in, as the logic says it: a Concept used in the logic stays that Concept (@name), a keyword stays
      // the keyword
      var words = [];
      list.forEach(function (src) {
        (src.matched || []).forEach(function (g) {
          String(g).split(',').forEach(function (w) {
            w = w.trim();
            if (!w) return;
            if (words.map(U.fold).indexOf(U.fold(w)) < 0) words.push(w);
          });
        });
      });
      words.sort(function (a, b) { return a.replace(/^@/, '').length - b.replace(/^@/, '').length; });
      function tags(l) { return l.map(function (src) { return h('span.ltag', { style: '--c:' + labelColour(src.name) }, src.name); }); }
      // names joined as in a sentence: A, B and C
      function joined(l) {
        var out = [];
        tags(l).forEach(function (t, i) { if (i) out.push(h('span.src-sep', i === l.length - 1 ? 'and' : ',')); out.push(t); });
        return out;
      }
      // the authors you read, by name only ("A, B and C"); a journal alone: "Journal published this"; both: the authors,
      // then the journal
      var who;
      if (role === 'published') {
        var au = list.filter(function (s) { return s.role === 'published'; }), jo = list.filter(function (s) { return s.role === 'journal'; });
        who = au.length && jo.length ? [joined(au), h('span.src-sep', 'in'), tags(jo)]
          : au.length ? joined(au) : [tags(jo), h('span', 'published this')];
      } else who = [tags(list), h('span', ROLE[role])];
      lines.push(h('span.pcard-src',
        h('span.src-who', who),
        words.length ? h('span.src-matched', words.map(function (w) { return w.charAt(0) === '@' ? conceptTag(w.slice(1), 'span.ltag', null, true) : h('span.ltag', { style: '--c:' + labelColour(w) }, w); })) : null));
    }
    var srcs = x.sources || [];
    pool('published', srcs.filter(function (s) { return s.role === 'published' || s.role === 'journal'; }));
    pool('search', srcs.filter(function (s) { return s.role === 'search'; }));
    srcs.filter(function (s) { return s.role === 'shared' || s.role === 'sent'; }).forEach(function (src) {
      var withNote = noteFor(src);
      lines.push(h('span.pcard-src', h('span.ltag', { style: '--c:' + labelColour(src.name) }, src.name), ' ' + ROLE[src.role] + (withNote ? ' ' : ''),
        withNote ? quiet(h('button.feed-note', { type: 'button', 'aria-label': 'Open their note', onclick: openNote }, 'with a note', icon('quill', 14))) : null));
    });
    return lines;
  }

  /** A paper in the Public library as a box: like the Personal library's, tagged with who brought it in, and how long ago. */
  function paperBox(x, ctx) {
    var r = x.ref;
    var first = r.authors && r.authors.length ? String(r.authors[0]).split(',')[0] : '';
    var who = first ? first + (r.authors.length > 1 ? ' et al.' : '') : '';
    var meta = [who, r.year ? '(' + r.year + ')' : ''].filter(function (v) { return v; }).join(' ');
    var role = x.sources && x.sources[0] ? x.sources[0].role : '';
    var pubAt = r.published || (x.share && x.share.published) || (role === 'published' || role === 'journal' || role === 'search' ? x.at : '');
    var pubDays = pubAt ? (Date.now() - whenOf(pubAt)) / 86400000 : Infinity;
    var ago = pubDays < 365 && /^\d{4}-\d/.test(String(pubAt)) ? agoText(pubAt) : '';
    var noteShown = false;
    function openNote() {
      if (!card.classList.contains('is-open')) toggleFeedPreview(card, x, ctx);
      var n = card.querySelector('.sender-note');
      if (n) root.setTimeout(function () { n.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 260);
    }
    var card = h('div.pcard', { role: 'listitem', tabindex: '0', 'aria-label': (r.title || 'Untitled') + (meta ? ', ' + meta : '') },
      h('div.pcard-head',
        h('span.pcard-title', r.title || 'Untitled'),
        meta || r.journal || ago ? h('span.pcard-meta', meta, r.journal ? h('i', (meta ? ' ' : '') + r.journal) : null,
          ago ? h('span.pcard-ago', ((meta || r.journal) ? ' ' : '') + '(' + ago + ')') : null) : null,
        h('span.pcard-tags', sourceLines(x, function (src) {
          var withNote = !noteShown && x.share && x.share.note && (src.role === 'shared' || src.role === 'sent');
          if (withNote) noteShown = true;
          return withNote;
        }, openNote))),
      h('div.pcard-fold', h('div.pcard-fold-inner')));
    if (ctx.panel && !card.swipeOf) card.swipeOf = { x: x, ctx: ctx };   // its Share button opens the panel's box
    if (x.copied) markCopied(card, true);
    if (ctx.isLow && ctx.isLow(x)) markLow(card, true);
    var rk = TESS.records && TESS.records.known(r);
    if (retractedRef(r) || (rk && rk.retracted)) markRetracted(card, true);
    // a journal paper with a preprint beside it: the purple mark (a preprint itself shows its server as its journal)
    if (r._pair && !(TESS.records && TESS.records.isPreprint(r))) {
      var mline = card.querySelector('.pcard-meta');
      if (mline) mline.appendChild(h('span.badge-preprint', 'Preprint version'));
    }
    card.addEventListener('click', guard(function (e) {
      if (card.swipedAt && Date.now() - card.swipedAt < 400) { e.preventDefault(); return; }
      if (textChosen()) return;   // held to select text: the paper stays as it is
      toggleFeedPreview(card, x, ctx);
    }));
    if (ctx.swipe) swipeable(card, x, ctx);
    return card;
  }

  /** A low-priority paper: a faint grey outline, fainter text, and a line saying so. */
  function markLow(card, on) {
    card.classList.toggle('is-low', on);
    var head = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-lowline');
    if (on && !line && head) head.appendChild(h('span.pcard-lowline', 'This paper is out of scope. Tap to override.'));
    if (!on && line) line.parentNode.removeChild(line);
  }

  /**
   * Swiping a paper (finger or mouse).
   * With ctx.panel (the Personal and Public libraries): to the right, the paper's panel opens under its title (its note,
   * kept as it is typed, Send privately, Share publicly); while it is open, nothing swipes (its tick, or a tap
   * elsewhere, closes it). To the left: in the Public library out of scope (or that taken back), in the Personal library
   * marked to be removed (faint, removed when you leave the library; swiped right, it is kept).
   * With ctx.saveBySwipe too (the Public library): the first swipe to the right saves it to your Personal library (green);
   * the next opens its panel.
   * Without ctx.panel (another member's library): to the right, letting go adds it to your library.
   */
  function swipeable(card, x, ctx) {
    var head = card.querySelector('.pcard-head');
    // an open paper moves as a whole: its head, its panel and its opened part (abstract, buttons)
    function moving() {
      var list = [head], pn = card.querySelector('.pcard-panel'), f = card.classList.contains('is-open') ? card.querySelector('.pcard-fold') : null;
      if (pn) list.push(pn);
      if (f) list.push(f);
      return list;
    }
    function slide(v) { moving().forEach(function (n) { n.style.transform = v; }); }
    var under = h('div.swipe-under', { 'aria-hidden': 'true' },
      h('span.swipe-add', h('span.swipe-word')), h('span.swipe-low', h('span.swipe-low-word')));
    card.insertBefore(under, card.firstChild);
    card.classList.add('is-swipeable');
    card.swipeOf = { x: x, ctx: ctx };   // to open its panel again (after the pen's form)
    var st = null;
    function step() { return Math.max(48, card.clientWidth * 0.16); }
    function show(dx) {
      var low = ctx.isLow(x), doomed = ctx.isDoomed ? ctx.isDoomed(x) : false;
      slide('translateX(' + dx + 'px)');
      var right = dx > 0;
      under.classList.toggle('to-right', right);
      under.classList.toggle('to-left', !right);
      var word = under.querySelector('.swipe-word');
      var bySave = ctx.saveBySwipe && !low && !card.querySelector('.pcard-panel') && !card.classList.contains('is-copied');
      if (right && (ctx.panel || low || doomed) && !bySave) {
        var armed = dx >= step();
        st.level = armed ? 1 : 0;
        word.textContent = low || doomed ? (armed ? (doomed ? 'Keep it' : ctx.saveBySwipe ? 'Save to your Personal library' : 'Back in scope') : '') :
          card.querySelector('.pcard-panel') ? (armed ? 'Close' : '') : (armed ? 'Share' : 'Keep going');
        under.classList.toggle('is-armed', armed);
        card.classList.toggle('arm-ok', armed);
        card.classList.remove('arm-low');
      } else if (right) {
        var n = dx >= step() ? 1 : 0;
        if (st.level !== n && n && bridge && bridge.vibrate) { try { bridge.vibrate(12); } catch (e) { /* no vibration */ } }
        st.level = n;
        word.textContent = n ? (ctx.saveWords ? 'Save to your Personal library' : 'Add to your library') : ctx.rightHint || 'Keep going to add';
        under.classList.toggle('is-armed', n > 0);
        // the outline says, as it goes, what letting go now does: green, it is added
        card.classList.toggle('arm-ok', n > 0);
        card.classList.remove('arm-low');
      } else if (card.querySelector('.pcard-panel')) {
        // the panel open: a swipe to the left only closes it
        var armedC = -dx >= step();
        st.level = armedC ? -1 : 0;
        under.querySelector('.swipe-low-word').textContent = armedC ? 'Close' : '';
        under.classList.toggle('is-armed', armedC);
        card.classList.toggle('arm-ok', armedC);
        card.classList.remove('arm-low');
      } else {
        var armedL = -dx >= step();
        st.level = armedL ? -1 : 0;
        under.querySelector('.swipe-low-word').textContent = doomed ? 'Keep it' : low ? 'Back in scope' : ctx.leftWord || 'Out of scope';
        under.classList.toggle('is-armed', armedL);
        // bright red: letting go marks it low priority, or to be removed (green: no longer low priority, or kept)
        card.classList.toggle('arm-low', armedL && !low && !doomed);
        card.classList.toggle('arm-ok', armedL && (low || doomed));
      }
    }
    function end(commit) {
      if (!st) return;
      var s0 = st;
      st = null;
      var moved = moving();
      moved.forEach(function (n) { n.classList.add('is-returning'); n.style.transform = ''; });
      card.classList.remove('arm-ok', 'arm-low');
      root.setTimeout(function () { moved.forEach(function (n) { n.classList.remove('is-returning'); }); card.classList.remove('is-swiping'); under.className = 'swipe-under'; }, 220);
      if (!commit || !s0.on) return;
      card.swipedAt = Date.now();
      var low = ctx.isLow(x), doomed = ctx.isDoomed ? ctx.isDoomed(x) : false;
      // the panel open: a swipe to the left only closes it (nothing marked, nothing removed)
      if (s0.dx < 0 && card.querySelector('.pcard-panel')) { if (s0.level === -1) closePanel(card); return; }
      // marked to be removed: a swipe either way only takes that back (no panel)
      if (doomed && s0.level !== 0) { ctx.undoom(x, card); return; }
      if (s0.dx > 0 && low && s0.dx >= step()) {
        // Public library: straight to green, saved to your Personal library (never back to neutral)
        if (ctx.saveBySwipe && !card.classList.contains('is-copied')) ctx.add(x, card);
        ctx.setLow(x, false, card);
        return;
      }
      if (s0.dx < 0 && s0.level === -1) {
        if (card.classList.contains('is-open')) card.classList.remove('is-open');   // swiped away: the open paper closes
        closePanel(card);
        if (ctx.left) ctx.left(x, card); else ctx.setLow(x, !low, card);
        return;
      }
      if (s0.dx > 0 && s0.level > 0 && card.classList.contains('is-open')) card.classList.remove('is-open');   // the abstract closes
      // Public library: the first swipe saves it (green, in your Personal library), the next opens its panel
      if (s0.dx > 0 && ctx.saveBySwipe && !card.querySelector('.pcard-panel') && !card.classList.contains('is-copied') && s0.level > 0) { ctx.add(x, card); return; }
      // swiped right again (Public library), or once (Personal library): the share box, with your note on the paper
      if (s0.dx > 0 && ctx.panel && s0.level > 0) { if (ctx.saveBySwipe) togglePanel(card, x, ctx); else toggleShareButton(card, x, ctx); return; }
      if (s0.dx > 0 && !ctx.panel && s0.level > 0) ctx.add(x, card);
    }
    // a red paper (out of scope, or to be removed) does not swipe: a tap keeps it (before anything else hears the tap)
    function isRed() { return card.classList.contains('is-low') || card.classList.contains('is-doomed'); }
    var redDown = null;   // where the finger last went down on the paper (a tap moves less than 10px)
    card.addEventListener('pointerdown', function (e) { redDown = { x: e.clientX, y: e.clientY }; }, true);
    card.addEventListener('click', guard(function (e) {
      if (!isRed() || e.target.closest('.pcard-panel, .swipe-under')) return;
      // the click that ends a swipe (the one that just made it red, or a drag on it now) is not a tap
      var dragged = redDown && (Math.abs(e.clientX - redDown.x) > 10 || Math.abs(e.clientY - redDown.y) > 10);
      if (dragged) { e.stopPropagation(); e.preventDefault(); return; }
      e.stopPropagation(); e.preventDefault();
      var doomed = ctx.isDoomed ? ctx.isDoomed(x) : false;
      if (doomed && ctx.undoom) { ctx.undoom(x, card); return; }
      if (ctx.setLow) ctx.setLow(x, false, card);
    }), true);
    // a swipe starts on the paper's head or, when it is open, anywhere on it (not on its buttons, links or fields)
    card.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.target.closest('.swipe-under')) return;
      if (isRed()) return;   // red: no swiping
      if (!e.target.closest('.pcard-head') && !e.target.closest('.pcard-panel') && !(card.classList.contains('is-open') && e.target.closest('.pcard-fold'))) return;
      if (e.target.closest('button, a, input, textarea, select') || ctx.off && ctx.off()) return;
      if (panelCard) return;   // a panel open: no swiping (its tick, or a tap elsewhere, closes it)
      st = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, dx: 0, level: 0 };
    });
    card.addEventListener('pointermove', function (e) {
      if (!st || e.pointerId !== st.id) return;
      var dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.on) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }   // a scroll
        if (Math.abs(dx) < 12 || Math.abs(dx) < 1.4 * Math.abs(dy)) return;
        st.on = true;
        if (panelCard && panelCard !== card) closePanel(panelCard);   // swiping another paper closes the open panel
        under.style.setProperty('--swipe-h', moving().reduce(function (t, n) { return t + n.offsetHeight; }, 0) + 'px');
        // an open paper is tall: the words come where the finger is, not in the middle
        var tall = card.classList.contains('is-open') || !!card.querySelector('.pcard-panel');
        under.classList.toggle('at-finger', tall);
        if (tall) under.style.setProperty('--swipe-y', Math.max(0, st.y - card.getBoundingClientRect().top) + 'px');
        card.classList.add('is-swiping');
        try { card.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
      }
      if (ctx.noLeft && dx < 0 && !card.querySelector('.pcard-panel')) dx = 0;
      if (ctx.saveBySwipe && dx < 0 && ctx.isLow(x)) dx = 0;   // out of scope already: only a swipe to the right
      st.dx = dx;
      if (e.cancelable) e.preventDefault();
      show(dx);
    });
    card.addEventListener('pointerup', guard(function (e) { if (st && e.pointerId === st.id) end(true); }));
    card.addEventListener('pointercancel', function () { end(false); });
  }

  // ---------------------------------------------------------------- a paper's panel (swiped right)
  // Under the title: the paper's note, kept as it is typed, then Send privately, Share publicly, Send to third-party
  // app and the tick. One panel open at a time;
  // tapping or swiping another paper closes it. The abstract does not open with it.
  var panelCard = null;

  function closePanel(card) {
    if (!card) return;
    var pn = card.querySelector('.pcard-panel');
    if (pn) { if (pn.flush) pn.flush(); pn.parentNode.removeChild(pn); }
    var pen = card.querySelector('.panel-edit');
    if (pen) pen.parentNode.removeChild(pen);
    card.classList.remove('has-panel', 'has-pub-panel');
    if (panelCard === card) panelCard = null;
    // a saved Public library paper keeps its own pen on its green line
    if (card.classList.contains('is-copied') && card.querySelector('.pcard-copied')) markCopied(card, true);
  }
  // another paper tapped: closed when the tap ends (closing it as the finger comes down would move the papers under it,
  // and a hold there would not start); another paper swiped: closed as the swipe starts (swipeable)
  // A tap on a paper (outside the panel's own pen, note and buttons) only closes the panel, its note kept: no
  // abstract opens, no PDF is looked for.
  var downAt = null;
  root.document.addEventListener('pointerdown', function (e) { downAt = { x: e.clientX, y: e.clientY }; }, true);
  root.document.addEventListener('click', function (e) {
    if (!panelCard) return;
    // a drag (a swipe, which does nothing while the panel is open), not a tap: the panel stays, nothing opens
    if (downAt && Math.abs(e.clientX - downAt.x) + Math.abs(e.clientY - downAt.y) > 16 && e.target.closest && e.target.closest('.pcard') && !e.target.closest('.pcard-panel')) {
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (!root.document.body.contains(panelCard)) { panelCard = null; return; }
    var c = e.target.closest ? e.target.closest('.pcard') : null;
    if (c === panelCard && e.target.closest('.pcard-panel, .panel-edit')) return;
    if (c && c.swipedAt && Date.now() - c.swipedAt < 400) return;   // the click that ends a swipe (the paper ignores it)
    if (e.target.closest && e.target.closest('.overlay, .sheet, #toasts')) return;   // a dialog over it (from its buttons)
    closePanel(panelCard);
    if (c) { e.stopPropagation(); e.preventDefault(); }   // a paper tapped: nothing opens
  }, true);

  function panelKey(x) { return x.ref ? shareKey(x.ref) || 't:' + (x.ref.title || '') : 'id:' + x.id; }
  function togglePanel(card, x, ctx) {
    if (card.querySelector('.pcard-panel')) { closePanel(card); return; }
    if (panelCard) closePanel(panelCard);
    // the panel open: the abstract never is
    if (card.classList.contains('is-open')) { card.classList.remove('is-open'); card.setAttribute('aria-expanded', 'false'); placeCorner(card); }
    var built = buildPanel(card, x, ctx, function () { closePanel(card); });
    var panel = built.panel, pen = built.pen, pub = built.pub;
    var head = card.querySelector('.pcard-head');
    card.insertBefore(panel, head.nextSibling);
    // the pen: right after the paper's last keyword, as tall as the keywords
    // (a Public library paper: after "Copied to your Personal library")
    var chips = head.querySelectorAll('.pcard-tags > .ltag:not(.ltag-add)'), last = chips.length ? chips[chips.length - 1] : null;
    var copied = head.querySelector('.pcard-copied');
    if (pub && copied) {
      // the panel's pen (it opens the panel again after the form) in place of the green line's own
      var own = copied.querySelector('.panel-edit');
      if (own) copied.replaceChild(pen, own); else copied.appendChild(pen);
    }
    else if (last) last.parentNode.insertBefore(pen, last.nextSibling);
    else (head.querySelector('.pcard-meta') || head.querySelector('.pcard-title')).appendChild(pen);
    card.classList.add('has-panel');
    card.classList.toggle('has-pub-panel', pub);
    panelCard = card;
  }

  /** The panel's parts: its note, Send privately, Share publicly, Other apps and Done (onDone). */
  function buildPanel(card, x, ctx, onDone, boxed) {
    var pub = !!x.ref;                   // a Public library paper carries its reference
    var ref = pub ? x.ref : x;
    function mineId() {
      if (!pub) return x.id;
      if (x.have === undefined) x.have = S.checkDuplicates([ref])[0];
      return x.have === null || x.have === undefined ? null : x.have;
    }
    // the note: kept as it is typed (a Public library paper is saved to your Personal library with it)
    var id0 = mineId(), mine0 = id0 === null ? null : S.get(id0);
    var note = h('textarea.input.panel-note', { rows: '3', 'aria-label': 'Your note', placeholder: pub && id0 === null ? 'Write a note (saves the paper with it)' : 'Your note on this paper (optional)' });
    note.value = mine0 && mine0.notes ? mine0.notes : '';
    var timer = null, lastSaved = note.value;
    function saveNote() {
      timer = null;
      var text = note.value;
      if (text === lastSaved) return;
      var id = mineId();
      if (id === null) {
        if (!text.trim()) return;
        ctx.add(x, card);
        id = mineId();
      }
      if (id === null) return;
      patchRef(id, function (fresh) { fresh.notes = text; });
      lastSaved = text;
      if (!pub) x.hasNote = !!text.trim();
      refreshLibrary(false);
      // the open paper shows the note as it now is
      var area = card.querySelector('.pv-note-area');
      if (!pub && area && card.classList.contains('is-open')) { D.clear(area); area.className = 'pv-note-area'; if (text.trim()) noteInline(card, id, 'show'); }
    }
    // the cross over the box's right corner: the note removed
    var noteX = h('button.panel-note-x', { type: 'button', 'aria-label': 'Remove the note', title: 'Remove the note', onclick: guard(function () {
      note.value = '';
      if (timer) root.clearTimeout(timer);
      saveNote();
      noteX.hidden = true;
    }) }, icon('close', 14));
    noteX.hidden = !note.value.trim();
    note.addEventListener('input', function () { noteX.hidden = !note.value.trim(); });
    note.addEventListener('input', function () { if (timer) root.clearTimeout(timer); timer = root.setTimeout(guard(saveNote), 500); });
    note.addEventListener('blur', function () { if (timer) { root.clearTimeout(timer); guard(saveNote)(); } });
    function currentNote() { return note.value.replace(/\s+/g, ' ').trim(); }
    // writing: the chips on top fold away, and the paper moves up so the box stays above the keyboard
    function keepInView() { try { note.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { note.scrollIntoView(); } }
    note.addEventListener('focus', function () {
      var v = card.closest('.view'), r0 = v ? Object.keys(roots).map(function (k) { return roots[k]; }).filter(function (rv) { return rv && rv.el === v; })[0] : null;
      if (r0 && r0.foldFilters) r0.foldFilters();
      root.setTimeout(keepInView, 350);   // after the keyboard has come up
      if (root.visualViewport) { var once = function () { root.visualViewport.removeEventListener('resize', once); root.setTimeout(keepInView, 60); }; root.visualViewport.addEventListener('resize', once); }
    });
    // the pen: the paper's form (in the Public library, its copy in your Personal library, saved by the swipe)
    var pen = h('button.panel-edit', { type: 'button', 'aria-label': 'Edit this paper', title: 'Edit', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // on the paper's head: the paper itself does not open
      var id = mineId();
      if (id === null) { ctx.add(x, card); id = mineId(); }
      if (id === null) return;
      // back from the form: the same paper's panel open again, at the same scroll
      var v = card.closest('.view'), sc = card.closest('.view-body'), top0 = sc ? sc.scrollTop : 0, key = panelKey(x);
      closePanel(card);
      openEdit(id, null, function () {
        root.setTimeout(guard(function () {
          var again = v ? Array.prototype.filter.call(v.querySelectorAll('.pcard'), function (c) { return c.swipeOf && panelKey(c.swipeOf.x) === key; })[0] : null;
          if (again && !again.querySelector('.pcard-panel')) togglePanel(again, again.swipeOf.x, again.swipeOf.ctx);
          var sc2 = v ? v.querySelector('.view-body') : null;
          if (sc2) sc2.scrollTop = top0;
        }), 0);
      });
    }) }, icon('pencil', 15));
    var panel = quiet(h('div.pcard-panel',
      h('div.panel-top', noteX),
      note,
      h('div.panel-buttons',
        h('button.btn.btn-outline.panel-send', { type: 'button', onclick: guard(function () {
          if (needNetwork(false)) return;
          // your note goes along, to change in the next step; from the box, the box closes first
          var n0 = currentNote();
          if (boxed) onDone();
          TESS.people.askSend([ref], n0);
        }) }, icon('envelope', 16), 'Send privately'),
        h('button.btn.btn-outline.panel-share', { type: 'button', onclick: guard(function () {
          if (needNetwork(true)) return;
          if (!pub) { sharePublicly([ref]); return; }
          // from the Public library: it is (or stays) in your Personal library, kept a week; said once, the first time
          function go() {
            if (mineId() === null) ctx.add(x, card);
            sharePublicly([ref], currentNote());
          }
          if (S.getMeta('public_share_told', '') === '1') { go(); return; }
          D.dialog({
            title: 'Share publicly?',
            body: 'A paper you share publicly is also kept in your Personal library, and it cannot be removed from there for a week. Share it?',
            confirm: 'Share', cancel: 'Not now',
            onConfirm: guard(function () { S.setMeta('public_share_told', '1'); go(); })
          });
        }) }, icon('dish', 16), 'Share publicly'),
        h('button.btn.btn-outline.panel-other', { type: 'button', onclick: guard(function () {
          if (demo) { D.toast('Sending and sharing are off during the tour'); return; }
          bridge.shareText(ref.title || 'A paper', shareMessage(ref));
          if (WEB && !root.navigator.share) D.toast('Copied: paste it into any app');
        }) }, icon('share', 16), 'Other apps'),
        // done: the note kept, the panel closed
        h('button.btn.btn-outline.panel-done', { type: 'button', 'aria-label': 'Done', title: 'Done', onclick: guard(function () { onDone(); }) }, icon('check', 18)))));
    panel.flush = function () { if (timer) { root.clearTimeout(timer); guard(saveNote)(); } };
    return { panel: panel, pen: pen, pub: pub };
  }

  /**
   * A Personal library paper swiped right: a Share chip on it, at the end of its keywords; tapped, the share box.
   * Swiped right again, or a touch anywhere else, and the chip goes.
   */
  function toggleShareButton(card, x, ctx) {
    var old = card.querySelector('.pcard-share-chip');
    if (old) { old.dismiss(); return; }
    var tags = card.querySelector('.pcard-tags');
    if (!tags) return;
    // a chip like the keywords, on their last row when there is room (else the next row)
    var btn = h('button.pcard-share-chip', { type: 'button', 'aria-label': 'Share this paper', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // the paper itself does not open
      btn.dismiss();
      shareBox(card, x, ctx);
    }) }, icon('share', 11), 'Share');
    tags.insertBefore(btn, tags.querySelector('.pick-tools'));
    // any touch anywhere else: back to the paper as it was (the touch then does what it would anyway)
    function away(e) { if (!btn.contains(e.target)) btn.dismiss(); }
    btn.dismiss = function () {
      root.document.removeEventListener('pointerdown', away, true);
      if (btn.parentNode) btn.parentNode.removeChild(btn);
    };
    root.setTimeout(function () { if (btn.parentNode) root.document.addEventListener('pointerdown', away, true); }, 0);
  }

  /** The Share button of a paper box: the one share sheet. */
  function shareBox(card, x, ctx) { return openShareSheet(card, x, ctx); }

  /**
   * The one share sheet, wherever a paper is shared from (a paper box, a paper's page, a search result): who sees it
   * (one person, your followers, any app) with your note, then who can open your whole Personal library. x: a Personal library record, or { ref } for any other paper (ctx.add keeps it).
   */
  function openShareSheet(card, x, ctx) {
    if (panelCard) closePanel(panelCard);
    var entry = null, r = x.ref || x;
    var built = buildPanel(card || h('div.pcard'), x, ctx || {}, function () { if (entry) entry.close(); }, true);
    built.panel.classList.add('is-boxed');
    var lib = libraryShareChoices();
    entry = D.sheet({ title: 'Share', onClose: function () { built.panel.flush(); } },
      h('div.sheet-pad.share-sheet',
        h('p.sheet-note.flush.share-box-title', r.title || ''),
        built.panel,
        lib ? [h('h2.form-section.share-sec', 'Your whole Personal library'), lib] : null));
    return entry;
  }

  /** Who can open your Personal library (read only, never notes or PDFs): private, your followers, or everyone. */
  function libraryShareChoices() {
    var P = TESS.people;
    if (!P || !P.libraryShare || demo || !(P.canShare && P.canShare())) return null;
    var box = h('div.actions.share-lib', { role: 'radiogroup', 'aria-label': 'Who can open your Personal library' });
    var CH = [['off', 'Private', 'Only you'], ['followers', 'Your followers', 'They can add it to their Libraries'], ['everyone', 'Everyone on Tesseract', 'Any member can open it']];
    function paint(now) {
      D.clear(box);
      CH.forEach(function (c) {
        var on = now === c[0];
        box.appendChild(h('button.action', { type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', onclick: guard(function () {
          if (on) return;
          if (c[0] !== 'off' && P.networkOn && !P.networkOn()) { D.toast('Switch your network on first'); return; }
          paint(c[0]);
          P.setLibraryShare(c[0], function () { paint(P.libraryShare()); });
        }) }, h('span.action-icon', h('span.radio-dot')), h('span.action-text', h('span.action-label', c[1]), h('span.action-hint', c[2]))));
      });
    }
    paint(P.libraryShare());
    return box;
  }

  // ---------------------------------------------------------------- papers to be removed (Personal library, swiped left)
  // Faint, with a line saying so; removed when you leave the library (another tab, or the app put away); swiped right,
  // kept.
  var doomed = {};
  function markDoomed(card, on) {
    card.classList.toggle('is-doomed', on);
    var hd = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-doomline');
    if (on && !line && hd) hd.appendChild(h('span.pcard-doomline', 'This paper will be deleted. Tap to override.'));
    if (!on && line) line.parentNode.removeChild(line);
  }
  function removeDoomed() {
    var ids = Object.keys(doomed).map(Number);
    if (!ids.length) return;
    doomed = {};
    var n = 0;
    ids.forEach(function (id) {
      if (!S.get(id) || heldUntil(S.get(id))) return;
      lowerInPublic([S.get(id)]);
      var file = S.remove(id);
      if (file) bridge.deleteFile(file);
      n++;
    });
    if (!n) return;
    refreshLibrary(false);
    syncTabs();
    D.toast(n === 1 ? 'Paper removed from your library' : n + ' papers removed from your library');
  }
  root.document.addEventListener('visibilitychange', function () { if (root.document.visibilityState === 'hidden') guard(removeDoomed)(); });

  /** A paper copied to the Personal library: a green border, and a line saying so (shareHint: and how to share it). */
  function markCopied(card, shareHint) {
    card.classList.add('is-copied');
    var head = card.querySelector('.pcard-head'), old = card.querySelector('.pcard-copied');
    var pen = old ? old.querySelector('.panel-edit') : null;   // the panel open: its pen stays on the line
    if (old) old.parentNode.removeChild(old);
    // saved: the pen edits its copy in your Personal library (keywords, note and the rest), as there
    if (!pen && card.swipeOf) pen = h('button.panel-edit', { type: 'button', 'aria-label': 'Edit this paper', title: 'Edit', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // the paper itself does not open
      var x = card.swipeOf.x, id = x.have;
      if (id === undefined || id === null) id = S.checkDuplicates([x.ref])[0];
      if (id === null || id === undefined) return;
      openEdit(id, null, function () { refreshLibrary(false); });
    }) }, icon('pencil', 15));
    var shareBtn = shareHint && card.swipeOf ? h('button.copied-share', { type: 'button', 'aria-label': 'Share this paper', onclick: guard(function (e) {
      if (e) e.stopPropagation();   // the paper itself does not open
      shareBox(card, card.swipeOf.x, card.swipeOf.ctx);
    }) }, icon('share', 13), 'Share') : null;
    if (head) head.appendChild(h('span.pcard-copied', icon('check', 12), 'Copied to your Personal library', pen, shareBtn));
  }

  /** Adds a Public library paper to the Personal library. Returns its id. */
  function addFromPublic(x) {
    var r = x.ref, share = x.share;
    var have = x.have;
    if (have === undefined) have = S.checkDuplicates([r])[0];
    var id = have;
    if (have === null || have === undefined) {
      var res = S.importRefs([r]);
      id = res.ids[0];
      // the note that came with it is kept as the paper's own note
      if (share && share.note && id) patchRef(id, function (fresh) { fresh.notes = U.clean((fresh.notes ? fresh.notes + '\n\n' : '') + (share.by ? 'From ' + share.by.name + ': ' : '') + share.note); });
      autoSuggest(id);
    }
    if (x.feed && r._item) { S.setFeedState(r._item.key, 4); r._item.copied = true; }
    if (x.feed) (x.pairKeys || []).forEach(function (k) { S.setFeedState(k, 2); });
    x.have = id;
    x.copied = true;
    refreshLibrary(false);
    if (roots.folders && roots.folders.render) roots.folders.render();
    return id;
  }

  function toggleFeedPreview(card, x, ctx) {
    var body = ctx.scroller;
    var wrap = card.querySelector('.pcard-fold');
    var open = !card.classList.contains('is-open');
    keepInPlace(card, body, function () {
      if (open) {
        snapClose(body.querySelectorAll('.pcard.is-open'), card);
        if (!wrap.firstChild.firstChild) wrap.firstChild.appendChild(feedPreview(x, ctx));
      }
      card.classList.toggle('is-open', open);
    });
  }

  /** The open paper: authors, where it appeared, the abstract, who sent it and their note, Add to library, and a menu. */
  var followedNames = [];   // people you follow on the network, as last loaded by the Public library

  /**
   * The authors and journals you read: asked for once per author or per paper while one screen is drawn, so read once
   * and kept until either library changes (they are added and removed only here, which counts as a change).
   * { authors: [author keys, with the people you follow on the network], journals: { 'r:' + folded label: label } }
   */
  var readMemo = null;
  function readNames() {
    var at = S.generation() + '|' + OWN.generation();
    if (readMemo && readMemo.at === at && readMemo.store === S && readMemo.net === followedNames) return readMemo;
    var fs = S.follows(), journals = {};
    fs.forEach(function (f) { if (f.kind === 'journal') journals['r:' + U.fold(f.label)] = f.label; });
    var authors = fs.filter(function (f) { return f.kind === 'author'; }).map(function (f) { return f.label; }).concat(followedNames)
      .map(function (n) { return O.authorKey(n); });
    return (readMemo = { at: at, store: S, net: followedNames, authors: authors, journals: journals });
  }

  /** True for an author you read (privately) or follow on the network. */
  function knownAuthor(name) {
    var keys = readNames().authors;
    var p = String(name).split(','), flipped = p.length > 1 ? p[1].trim() + ' ' + p[0].trim() : name;   // "Noctua, Athene" as "Athene Noctua"
    return keys.some(function (k) { return O.sameAuthor(k, name) || O.sameAuthor(k, flipped); });
  }

  /**
   * The author line of an open paper. With many authors, the middle ones give way: the first ones, every author you
   * read or follow (highlighted when mark is set), and the last (senior) author always show; a gap reads "\u2026".
   */
  var MAX_AUTHORS = 12;
  function authorLine(authors, mark, rec) {
    var list = authors || [];
    var line = h('p.pv-authors.selectable');
    var known = list.map(function (a) { return knownAuthor(a); });
    var keep = list.map(function (a, i) { return list.length <= MAX_AUTHORS || i === list.length - 1 || known[i]; });
    // fill up with the first authors, as many as fit
    var room = MAX_AUTHORS - keep.filter(Boolean).length;
    for (var i = 0; i < list.length && room > 0; i++) if (!keep[i]) { keep[i] = true; room--; }
    var gap = false, first = true, hidden = 0;
    list.forEach(function (a, i) {
      if (!keep[i]) { gap = true; hidden++; return; }
      var p = String(a).split(','), name = p.length > 1 ? (p[1].trim() + ' ' + p[0].trim()) : a;
      if (!first) line.appendChild(doc.createTextNode(gap ? ', \u2026, ' : ', '));
      else if (gap) line.appendChild(doc.createTextNode('\u2026, '));
      gap = false; first = false;
      line.appendChild(mark && known[i] ? h('mark.pv-known', name) : doc.createTextNode(name));
      var orcid = rec && TESS.records ? TESS.records.orcidOf(rec, a) : '';
      if (orcid) line.appendChild(h('button.orcid-mark', { type: 'button', title: 'ORCID ' + orcid, 'aria-label': 'ORCID of ' + name,
        onclick: guard(function (e) { e.stopPropagation(); bridge.openUrl('https://orcid.org/' + orcid); }) }, 'iD'));
    });
    if (hidden) line.appendChild(h('span.pv-more', ' and ' + plural(hidden, 'other')));
    return line;
  }

  function abstractNode(text) {
    var ab = h('div.pv-abstract.selectable');
    String(text).split(/\n\s*\n/).forEach(function (para) { if (para.trim()) ab.appendChild(h('p', para.trim())); });
    return ab;
  }

  /** A retracted paper: its title bright red, and a line saying so. */
  function markRetracted(card, on) {
    if (!card) return;
    card.classList.toggle('is-retracted', !!on);
    var head = card.querySelector('.pcard-head'), line = card.querySelector('.pcard-retracted');
    if (on && !line && head) head.insertBefore(h('span.pcard-retracted', 'Retracted: check the notice before relying on this paper'), head.children[1] || null);
    if (!on && line) line.parentNode.removeChild(line);
  }
  function retractedRef(r) {
    if (r.retracted) return true;
    var n = N.headline(r.notices);
    return !!(n && n.severe && /retract|withdraw|removal/.test(n.type));
  }

  /**
   * An open paper's full record (records.full: OpenAlex, Crossref, PubMed, Semantic Scholar): the abstract when it
   * came without one, the authors' ORCIDs, a retraction or correction, and its other version (preprint or journal)
   * with both PDFs and the publisher's page. got(rec) is told what was found.
   */
  function fillRecord(box, r, got) {
    var R = TESS.records;
    if (!R || !R.keyOf(r)) return;
    var none = box.querySelector('.pv-none');
    if (none && !R.known(r)) none.textContent = 'Looking for the abstract\u2026';
    function apply(rec) {
      if (!rec) { if (none) none.textContent = 'No abstract came with this paper.'; return; }
      var card = box.closest('.pcard');
      none = box.querySelector('.pv-none');
      if (none) {
        if (!r.abstract && rec.abstract) {
          r.abstract = rec.abstract;
          var ab = abstractNode(rec.abstract);
          if (rec.abstractFrom) ab.appendChild(h('p.pv-from-src', 'Abstract from ' + rec.abstractFrom));
          none.parentNode.replaceChild(ab, none);
        } else if (rec.summary) {
          none.parentNode.replaceChild(h('div.pv-abstract.selectable', h('p', rec.summary), h('p.pv-from-src', 'No abstract is public; this one-line summary is from Semantic Scholar.')), none);
        } else none.textContent = 'No abstract came with this paper, and none was found online.';
      }
      var al = box.querySelector('.pv-authors');
      if (al && rec.orcids && rec.orcids.length) al.parentNode.replaceChild(authorLine(r.authors, true, rec), al);
      if (rec.retracted) { r.retracted = true; markRetracted(card, true); }
      var shown = box.querySelector('.pv-notices');
      if (!shown) {
        var notes = (rec.notices || []).filter(function (n) { return n.type !== 'published'; });
        if (notes.length || rec.retracted) {
          var nb = h('div.pv-notices');
          if (rec.retracted && !notes.some(function (n) { return n.severe; })) nb.appendChild(h('p.notice.is-severe', h('b', 'Retracted. '), 'Check the notice before relying on this paper.'));
          notes.forEach(function (n) {
            nb.appendChild(h('p.notice', { 'class': n.severe ? 'is-severe' : '' }, h('b', n.label + (n.date ? ' (' + n.date + ')' : '') + '. '),
              n.severe ? 'Check the notice before relying on this paper. ' : 'The paper has a published update. ',
              n.doi ? h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: guard(function (e) { e.stopPropagation(); bridge.openUrl(M.bestUrl({ doi: n.doi })); }) }, 'Read the notice') : null));
          });
          var at = box.querySelector('.pv-abstract, .pv-none');
          box.insertBefore(nb, at || null);
        }
      }
      if (!box.querySelector('.pv-versions')) {
        var v = versionsNode(r, rec);
        if (v) box.insertBefore(v, box.querySelector('.pv-actions'));
      }
      if (got) got(rec);
    }
    var have = R.known(r);
    if (have) apply(have); else R.full(r, guard(apply));
  }

  /** A preprint and its journal version, as one: a badge, both PDFs and the publisher's page. */
  function versionsNode(r, rec) {
    var R = TESS.records, pre = R.isPreprint(r);
    var other = pre ? rec && rec.published : rec && rec.preprint;
    var pair = r._pair;   // the other version, when both came into the Public library
    if (!other && !pair) return null;
    var thisPdf = (r._pdf && r._pdf[0]) || (rec && rec.pdf) || '';
    var o = other || {};
    if (pair) o = { doi: pair.doi || o.doi, journal: pair.journal || o.journal, pdf: (pair._pdf && pair._pdf[0]) || o.pdf, url: M.bestUrl(pair) || o.url };
    var journal = pre ? o : { doi: r.doi, journal: r.journal, pdf: thisPdf, url: M.bestUrl(r) };
    var preprint = pre ? { doi: r.doi, journal: r.journal, pdf: thisPdf, url: M.bestUrl(r) } : o;
    function go(url) { return guard(function (e) { e.stopPropagation(); bridge.openUrl(url); }); }
    return h('div.pv-versions',
      h('p.pv-versions-line', pre ? null : h('span.badge-preprint', 'Preprint version'), pre
        ? 'This preprint has been published' + (journal.journal ? ' in ' : '') : ' Also out as a preprint' + (preprint.journal ? ' on ' : ''),
        h('i', pre ? (journal.journal || '') : (M.cleanJournal ? M.cleanJournal(preprint.journal || '') : preprint.journal || '')), '.'),
      h('div.pv-versions-buttons',
        journal.pdf ? h('button.btn.btn-outline.btn-small', { type: 'button', onclick: go(journal.pdf) }, icon('file', 12), 'Journal PDF') : null,
        preprint.pdf ? h('button.btn.btn-outline.btn-small', { type: 'button', onclick: go(preprint.pdf) }, icon('file', 12), 'Preprint PDF') : null,
        journal.url ? h('button.btn.btn-outline.btn-small', { type: 'button', onclick: go(journal.url) }, icon('open', 12), 'Publisher page') : null,
        preprint.url && !preprint.pdf ? h('button.btn.btn-quiet.btn-small', { type: 'button', onclick: go(preprint.url) }, 'Preprint page') : null));
  }

  function feedPreview(x, ctx) {
    var r = x.ref, share = x.share;
    var box = h('div.pcard-preview');
    if ((r.authors || []).length) box.appendChild(authorLine(r.authors, true));
    var line = [M.sourceLine(r), r.year, r.doi ? 'doi:' + r.doi : ''].filter(function (v) { return v; }).join(', ');
    if (line) box.appendChild(h('p.pv-source.selectable', line));
    if (share && share.by) {
      box.appendChild(h('p.pv-from', (share.private ? 'Sent to you by ' : 'Shared by ') , h('button.pv-person', { type: 'button', onclick: guard(function () { TESS.people.openMember(share.by); }) }, share.by.name),
        share.by.affiliation ? ', ' + share.by.affiliation : ''));
    }
    if (share && share.note) box.appendChild(h('blockquote.sender-note.selectable', share.note));
    // your own note, when the paper is in your Personal library with one: first, under the title's box
    var mineHave = x.have !== undefined ? x.have : S.checkDuplicates([r])[0];
    var mineRef = mineHave === null || mineHave === undefined ? null : S.get(mineHave);
    if (mineRef && mineRef.notes) box.insertBefore(h('div.pv-note-area.is-showing', h('div.pv-note-text.selectable', String(mineRef.notes).split(/\n/).map(function (l) { return h('p', l || '\u00a0'); }))), box.firstChild);
    if (r.abstract) {
      var absNode = abstractNode(r.abstract);
      // tapping the abstract closes the paper again
      absNode.addEventListener('click', guard(function () {
        var card = box.closest('.pcard'), sel = root.getSelection && root.getSelection();
        if (!card || (sel && String(sel).trim()) || (card.swipedAt && Date.now() - card.swipedAt < 400)) return;
        toggleFeedPreview(card, x, ctx);
      }));
      box.appendChild(absNode);
    }
    else box.appendChild(h('p.pv-none', 'No abstract came with this paper.'));
    var have = x.have;
    if (have === undefined) { var d = S.checkDuplicates([r]); have = d[0]; }
    function added() {
      addFromPublic(x);
      // it stays where it is, open, with a green border saying it was copied
      var card = box.closest('.pcard');
      if (card) markCopied(card, true);
      box.parentNode.replaceChild(feedPreview(x, ctx), box);
    }
    // no buttons under the abstract: saving is a swipe, sharing is the Share button and the swipe's panel, and the
    // page and the sender are on the paper (where swiping is off, a plain Add stays)
    var main = null;
    if ((have === null || have === undefined) && !ctx.swipe) {
      main = h('button.btn.btn-primary.btn-small', { type: 'button', onclick: guard(function () { added(); }) }, icon('plus', 12), 'Add to library');
    }
    box.appendChild(h('div.pv-actions', main));
    box.addEventListener('click', function (e) { e.stopPropagation(); });
    root.setTimeout(function () { fillRecord(box, r); }, 0);
    return box;
  }


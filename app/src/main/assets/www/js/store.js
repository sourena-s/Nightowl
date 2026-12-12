/* Tesseract - the library database. All SQL lives here; the native side only executes it (SQLite). */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, M = TESS.model;

  // A store: one library database and everything kept about it. The app has one (TESS.store); a second, made with
  // TESS.makeStore(), holds another member's shared library while you look at it (in memory, read only).
  function makeStore() {
  var bridge = null;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function unwrap(json) {
    var res = JSON.parse(json);
    if (res && res.error) throw new Error(res.error);
    return res;
  }
  function query(sql, args) { return unwrap(bridge.dbQuery(sql, JSON.stringify(args || []))).rows; }
  // when the library or what you read last changed, for the backups (Download/Tesseract and your account)
  var changedAt = 0, changeSeq = 0;   // when the library last changed, and how many changes (caches compare the count)
  function touches(sql) { return /\b(refs|follows)\b/i.test(sql) && !/^\s*select/i.test(sql); }
  function exec(sql, args) {
    if (touches(sql)) { changedAt = Date.now(); changeSeq++; }
    return unwrap(bridge.dbExec(sql, JSON.stringify(args || [])));
  }
  function batch(stmts) {
    if (!stmts.length) return [];
    if (stmts.some(function (s) { return touches(s.sql); })) { changedAt = Date.now(); changeSeq++; }
    return unwrap(bridge.dbBatch(JSON.stringify(stmts))).results;
  }

  // ref field, column, kind (s = text, l = list stored one per line, y = year)
  var COLS = [
    ['type', 'type', 's'], ['title', 'title', 's'], ['authors', 'authors', 'l'], ['editors', 'editors', 'l'], ['year', 'year', 'y'],
    ['date', 'date', 's'], ['journal', 'journal', 's'], ['journalAbbr', 'journal_abbr', 's'], ['volume', 'volume', 's'],
    ['issue', 'issue', 's'], ['pages', 'pages', 's'], ['publisher', 'publisher', 's'], ['place', 'place', 's'], ['doi', 'doi', 's'],
    ['pmid', 'pmid', 's'], ['pmcid', 'pmcid', 's'], ['isbn', 'isbn', 's'], ['issn', 'issn', 's'], ['url', 'url', 's'],
    ['preprint', 'preprint', 's'],
    ['abstract', 'abstract', 's'], ['keywords', 'keywords', 'l'], ['tags', 'tags', 'l'], ['language', 'language', 's'],
    ['notes', 'notes', 's'], ['citekey', 'citekey', 's'], ['source', 'source', 's']
  ];

  var SCHEMA = [
    'CREATE TABLE IF NOT EXISTS refs (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
      "type TEXT NOT NULL DEFAULT 'article', " +
      COLS.filter(function (c) { return c[1] !== 'type' && c[2] !== 'y'; }).map(function (c) { return c[1] + " TEXT NOT NULL DEFAULT ''"; }).join(', ') + ', ' +
      'year INTEGER, ' +
      'starred INTEGER NOT NULL DEFAULT 0, ' +
      "pdf TEXT NOT NULL DEFAULT '', " +
      "pdf_name TEXT NOT NULL DEFAULT '', " +
      'pdf_size INTEGER NOT NULL DEFAULT 0, ' +
      'added INTEGER NOT NULL DEFAULT 0, ' +
      'modified INTEGER NOT NULL DEFAULT 0, ' +
      "doi_key TEXT NOT NULL DEFAULT '', " +
      "title_key TEXT NOT NULL DEFAULT '', " +
      "tag_key TEXT NOT NULL DEFAULT '', " +
      "author_key TEXT NOT NULL DEFAULT '', " +
      "sort_author TEXT NOT NULL DEFAULT '', " +
      "sort_title TEXT NOT NULL DEFAULT '', " +
      "search TEXT NOT NULL DEFAULT '')",
    'CREATE INDEX IF NOT EXISTS refs_doi ON refs(doi_key)',
    'CREATE INDEX IF NOT EXISTS refs_pmid ON refs(pmid)',
    'CREATE INDEX IF NOT EXISTS refs_title ON refs(title_key)',
    'CREATE INDEX IF NOT EXISTS refs_added ON refs(added)',
    "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL DEFAULT '')",
    // keep these two identical to Feed.java, which also creates them
    "CREATE TABLE IF NOT EXISTS follows (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT '', " +
      "label TEXT NOT NULL DEFAULT '', q_epmc TEXT NOT NULL DEFAULT '', q_arxiv TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL DEFAULT 0, " +
      "checked INTEGER NOT NULL DEFAULT 0, q_openalex TEXT NOT NULL DEFAULT '', keywords TEXT NOT NULL DEFAULT '')",
    "CREATE TABLE IF NOT EXISTS feed (follow_id INTEGER NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', " +
      "raw TEXT NOT NULL DEFAULT '', pubdate TEXT NOT NULL DEFAULT '', found INTEGER NOT NULL DEFAULT 0, state INTEGER NOT NULL DEFAULT 0, " +
      "PRIMARY KEY (follow_id, key))",
    // the Public library reads and marks papers by key and state (the key is second in the primary key, so unindexed)
    'CREATE INDEX IF NOT EXISTS feed_key ON feed(key, state)',
    'CREATE INDEX IF NOT EXISTS feed_state ON feed(state)',
    // papers you removed from the Public library: they stay removed whoever brings them, also after reading an author
    // again (kept identical in Feed.java and webbridge.js, which create it too)
    "CREATE TABLE IF NOT EXISTS dismissed (key TEXT PRIMARY KEY, at INTEGER NOT NULL DEFAULT 0)"
  ];
  // feed states: 0 new, 1 seen, 2 removed by you (or not a paper), 3 older than the follow, 4 in your Personal library,
  // 5 not wanted by that follow's keywords (judged again whenever keywords change)

  /** Columns added after the first release; older databases get them on start. */
  var ADDED_COLUMNS = [
    ['notices', "notices TEXT NOT NULL DEFAULT ''"],
    ['checked', 'checked INTEGER NOT NULL DEFAULT 0'],
    ['author_key', "author_key TEXT NOT NULL DEFAULT ''"],
    ['preprint', "preprint TEXT NOT NULL DEFAULT ''"]
  ];

  function init(b) {
    metaMemo = null;
    bridge = b;
    for (var i = 0; i < SCHEMA.length; i++) exec(SCHEMA[i]);
    var have = {};
    query('PRAGMA table_info(refs)').forEach(function (c) { have[c.name] = true; });
    ADDED_COLUMNS.forEach(function (c) { if (!have[c[0]]) exec('ALTER TABLE refs ADD COLUMN ' + c[1]); });
    if (!have.author_key) {
      // fill the new author column for existing references
      var stmts = query("SELECT id, authors, editors FROM refs").map(function (r) {
        return { sql: 'UPDATE refs SET author_key = ? WHERE id = ?', args: [authorKey(r.authors ? String(r.authors).split('\n') : [], r.editors ? String(r.editors).split('\n') : []), Number(r.id)] };
      });
      for (var bi = 0; bi < stmts.length; bi += 500) batch(stmts.slice(bi, bi + 500));
    }
    var fhave = {};
    query('PRAGMA table_info(follows)').forEach(function (c) { fhave[c.name] = true; });
    if (!fhave.q_openalex) exec("ALTER TABLE follows ADD COLUMN q_openalex TEXT NOT NULL DEFAULT ''");
    if (!fhave.keywords) exec("ALTER TABLE follows ADD COLUMN keywords TEXT NOT NULL DEFAULT ''");
    if (!getMeta('schema', '')) setMeta('schema', '1');
    // a journal's own keywords are always used now (there is no switch for them): any left switched off start afresh
    if (getMeta('own_off', '')) {
      String(getMeta('own_off', '')).split(',').filter(Boolean).forEach(function (id) {
        exec('UPDATE follows SET checked = 0 WHERE id = ?', [Number(id)]);
        exec('DELETE FROM feed WHERE follow_id = ? AND state NOT IN (2, 4)', [Number(id)]);
      });
      setMeta('own_off', '');
    }
    // journals are not read in full any more (only authors are): they keep their keywords and those for all journals
    if (!getMeta('journals_not_all', '')) {
      query("SELECT id FROM follows WHERE q_openalex LIKE 'filter=primary_location.source.id:%'").forEach(function (r) {
        if (readsAll(r.id)) {
          var ids = String(getMeta('read_all', '')).split(',').filter(function (x) { return x && x !== String(Number(r.id)); });
          setMeta('read_all', ids.length ? ',' + ids.join(',') + ',' : '');
        }
      });
      setMeta('journals_not_all', '1');
    }
    // one star became three levels: a paper starred before is high priority
    if (!getMeta('keyword_capitals', '')) capitalsOnce();
    if (!getMeta('priority_levels', '')) { exec('UPDATE refs SET starred = 3 WHERE starred = 1'); setMeta('priority_levels', '1'); }
    // preprint servers without their host's name: bioRxiv, not bioRxiv (Cold Spring Harbor Laboratory)
    if (!getMeta('preprint_names', '')) {
      query("SELECT id, journal FROM refs WHERE journal LIKE '%Cold Spring Harbor%'").forEach(function (r) {
        exec('UPDATE refs SET journal = ? WHERE id = ?', [M.cleanJournal(r.journal), Number(r.id)]);
      });
      query("SELECT id, label FROM follows WHERE label LIKE '%Cold Spring Harbor%'").forEach(function (r) {
        exec('UPDATE follows SET label = ? WHERE id = ?', [M.cleanJournal(r.label), Number(r.id)]);
      });
      setMeta('preprint_names', '1');
    }
  }

  // ---------------------------------------------------------------- rows <-> records

  function rowToRef(row) {
    var r = {};
    COLS.forEach(function (c) {
      var v = row[c[1]];
      if (c[2] === 'l') r[c[0]] = v ? String(v).split('\n') : [];
      else if (c[2] === 'y') r[c[0]] = (v === null || v === undefined || v === '') ? null : Number(v);
      else r[c[0]] = (v === null || v === undefined) ? '' : String(v);
    });
    r.id = Number(row.id);
    r.priority = priorityOf(row.starred);
    r.starred = r.priority > 0;
    r.pdf = row.pdf || '';
    r.pdfName = row.pdf_name || '';
    r.pdfSize = Number(row.pdf_size) || 0;
    r.added = Number(row.added) || 0;
    r.modified = Number(row.modified) || 0;
    r.notices = parseNotices(row.notices);
    r.checked = Number(row.checked) || 0;
    return r;
  }

  function parseNotices(v) {
    if (!v) return [];
    try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function columnValues(ref) {
    var cols = [], vals = [];
    COLS.forEach(function (c) {
      var v = ref[c[0]];
      cols.push(c[1]);
      if (c[0] === 'tags') vals.push((v || []).map(U.capital).join('\n'));   // keywords start with a capital
      else if (c[2] === 'l') vals.push((v || []).join('\n'));
      else if (c[2] === 'y') vals.push(v ? Number(v) : null);
      else vals.push(v === null || v === undefined ? '' : String(v));
    });
    cols.push('doi_key', 'title_key', 'tag_key', 'author_key', 'sort_author', 'sort_title', 'search');
    vals.push((ref.doi || '').toLowerCase(), U.titleKey(ref.title), tagKey(ref.tags), authorKey(ref.authors, ref.editors), M.sortAuthor(ref), U.fold(ref.title), M.searchText(ref));
    return { cols: cols, vals: vals };
  }

  /** Tags folded and fenced with line breaks, so one tag can be matched exactly: "\nrna-seq\nmethods\n". */
  function tagKey(tags) {
    if (!tags || !tags.length) return '';
    return '\n' + tags.map(function (t) { return U.fold(t); }).join('\n') + '\n';
  }

  /** Every author and editor, folded, one per line with both name orders: "\nnoctua athene\nathene noctua\n". */
  function authorKey(authors, editors) {
    var out = [];
    (authors || []).concat(editors || []).forEach(function (n) {
      var p = M.nameParts(n);
      out.push(U.fold(p.literal ? n : p.family + ' ' + p.given));
      if (!p.literal) out.push(U.fold(p.given + ' ' + p.family));
    });
    return out.length ? '\n' + out.join('\n').replace(/[.,]/g, '') + '\n' : '';
  }

  function insertStatement(ref, extra) {
    extra = extra || {};
    var cv = columnValues(ref);
    var now = Date.now();
    cv.cols.push('starred', 'pdf', 'pdf_name', 'pdf_size', 'added', 'modified');
    cv.vals.push(priorityOf(extra.priority !== undefined ? extra.priority : (extra.starred ? 3 : 0)), extra.pdf || '', extra.pdfName || '', extra.pdfSize || 0, extra.added || now, extra.modified || now);
    return {
      sql: 'INSERT INTO refs (' + cv.cols.join(', ') + ') VALUES (' + cv.cols.map(function () { return '?'; }).join(', ') + ')',
      args: cv.vals
    };
  }

  function updateStatement(id, ref) {
    var cv = columnValues(ref);
    cv.cols.push('modified');
    cv.vals.push(Date.now());
    cv.vals.push(id);
    return { sql: 'UPDATE refs SET ' + cv.cols.map(function (c) { return c + ' = ?'; }).join(', ') + ' WHERE id = ?', args: cv.vals };
  }

  function insert(ref, extra) {
    var st = insertStatement(ref, extra);
    return exec(st.sql, st.args).lastId;
  }

  function update(id, ref) {
    var st = updateStatement(id, ref);
    exec(st.sql, st.args);
  }

  function get(id) {
    var rows = query('SELECT ' + recordCols() + ' FROM refs WHERE id = ?', [Number(id)]);
    return rows.length ? rowToRef(rows[0]) : null;
  }

  /** Deletes the record; returns the name of its PDF file ('' if none) so the caller can remove the file. */
  function remove(id) {
    var rows = query('SELECT pdf, doi, pmid, title FROM refs WHERE id = ?', [Number(id)]);
    exec('DELETE FROM refs WHERE id = ?', [Number(id)]);
    if (rows.length) bury([goneKey(rows[0])]);
    return rows.length ? (rows[0].pdf || '') : '';
  }

  // ---- papers deleted on purpose: remembered (and carried in the backup), so restoring a copy from your account or
  // another device does not bring them back. Importing the paper again yourself forgets it.
  var GONE_MAX = 3000;
  function goneKey(r) {
    var d = String(r.doi || '').toLowerCase().trim();
    if (d) return 'doi:' + d;
    if (r.pmid) return 'pmid:' + String(r.pmid);
    var t = U.titleKey(r.title || '');
    return t.length >= 12 ? 't:' + t : '';
  }
  function gone() {
    try { var o = JSON.parse(getMeta('deleted_keys', '{}')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
  }
  function setGone(o) {
    var keys = Object.keys(o);
    if (keys.length > GONE_MAX) {
      keys.sort(function (a, b) { return o[a] - o[b]; });
      keys.slice(0, keys.length - GONE_MAX).forEach(function (k) { delete o[k]; });
    }
    setMeta('deleted_keys', JSON.stringify(o));
  }
  function bury(keys) {
    var o = gone(), now = Date.now(), any = false;
    keys.forEach(function (k) { if (k) { o[k] = now; any = true; } });
    if (any) setGone(o);
  }
  function unbury(refs) {
    var o = gone(), any = false;
    refs.forEach(function (r) { var k = goneKey(r); if (k && has(o, k)) { delete o[k]; any = true; } });
    if (any) setGone(o);
  }

  /**
   * A preprint and its journal version both in the library become one paper, the journal version, which keeps the
   * preprint's link (and its keywords, note, abstract, stars and PDF where it had none). isPre(ref) and keyOf(ref)
   * say what a preprint is and which papers are the same. Returns how many preprints were joined.
   */
  function joinVersions(isPre, keyOf) {
    // only when papers came or went since the last time (not on every start: it reads the whole library)
    var mark = query('SELECT COUNT(*) AS n, MAX(id) AS m FROM refs').map(function (r) { return r.n + ':' + r.m; })[0];
    if (getMeta('joined_mark', '') === mark) return 0;
    var n0 = joinVersionsNow(isPre, keyOf);
    setMeta('joined_mark', query('SELECT COUNT(*) AS n, MAX(id) AS m FROM refs').map(function (r) { return r.n + ':' + r.m; })[0]);
    return n0;
  }
  function joinVersionsNow(isPre, keyOf) {
    var groups = {};
    query('SELECT id, type, title, authors, doi, journal FROM refs').forEach(function (row) {
      var r = { id: Number(row.id), type: row.type, title: row.title || '', authors: row.authors ? String(row.authors).split('\n') : [], doi: row.doi || '', journal: row.journal || '' };
      var k = keyOf(r);
      if (k) (groups[k] = groups[k] || []).push(r);
    });
    var n = 0;
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      if (g.length < 2) return;
      var pre = g.filter(isPre), pub = g.filter(function (r) { return !isPre(r); });
      if (!pre.length || pub.length !== 1) return;
      var keep = get(pub[0].id);
      pre.forEach(function (p0) {
        var p = get(p0.id);
        if (!p) return;
        if (!keep.preprint) keep.preprint = p.doi || p.url || '';
        p.tags.forEach(function (t) { if (!keep.tags.some(function (x) { return U.fold(x) === U.fold(t); })) keep.tags.push(t); });
        var note = String(p.notes || '').trim();
        if (note && String(keep.notes || '').indexOf(note) < 0) keep.notes = keep.notes ? keep.notes + '\n\n' + note : note;
        if (!keep.abstract && p.abstract) keep.abstract = p.abstract;
        if (p.priority > keep.priority) { keep.priority = p.priority; setPriority(keep.id, p.priority); }
        if (!keep.pdf && p.pdf) {
          exec('UPDATE refs SET pdf = ?, pdf_name = ?, pdf_size = ? WHERE id = ?', [p.pdf, p.pdfName, p.pdfSize, keep.id]);
          keep.pdf = p.pdf;
          exec('UPDATE refs SET pdf = ? WHERE id = ?', ['', p.id]);
        }
        var file = remove(p.id);
        if (file && file !== keep.pdf && bridge && bridge.deleteFile) bridge.deleteFile(file);
        n++;
      });
      update(keep.id, keep);
    });
    return n;
  }

  /** Priority 0 (none) to 3 (high), kept in the starred column; the old single star became 3. */
  function priorityOf(v) { var n = Math.round(Number(v) || 0); return n < 0 ? 0 : n > 3 ? 3 : n; }
  function setPriority(id, level) {
    exec('UPDATE refs SET starred = ?, modified = ? WHERE id = ?', [priorityOf(level), Date.now(), Number(id)]);
  }
  function setStar(id, on) { setPriority(id, on ? 3 : 0); }

  /** Attach (or with file '' detach) a PDF. Returns the previously attached file name, if it differs. */
  function setPdf(id, file, name, size) {
    var rows = query('SELECT pdf FROM refs WHERE id = ?', [Number(id)]);
    var old = rows.length ? (rows[0].pdf || '') : '';
    exec('UPDATE refs SET pdf = ?, pdf_name = ?, pdf_size = ?, modified = ? WHERE id = ?', [file || '', name || '', size || 0, Date.now(), Number(id)]);
    return old && old !== file ? old : '';
  }

  // ---------------------------------------------------------------- searching and listing

  function likeArg(term) {
    return '%' + U.fold(term).replace(/[\\%_]/g, function (c) { return '\\' + c; }) + '%';
  }

  /** "deep learning" -lecun year:2015-2018 title:nature tag:"to read" -> structured terms. */
  function parseQuery(q) {
    var out = [], m;
    var re = /(-?)(?:(title|year|keyword|tag|author):)?(?:"([^"]*)"?|(\S+))/gi;
    while ((m = re.exec(String(q || '')))) {
      var text = m[3] !== undefined ? m[3] : m[4];
      if (!text || !U.fold(text)) continue;
      var field = (m[2] || '').toLowerCase();
      if (field === 'keyword') field = 'tag';
      if (field === 'year') {
        var ym = /^(\d{4})(?:\s*-\s*(\d{4}))?$/.exec(text);
        if (ym) { out.push({ field: 'year', from: Number(ym[1]), to: Number(ym[2] || ym[1]), neg: m[1] === '-' }); continue; }
        field = '';
      }
      out.push({ field: field, text: text, neg: m[1] === '-' });
    }
    return out;
  }

  var LIKE = " LIKE ? ESCAPE '\\'";

  function buildWhere(opts) {
    var where = [], args = [], rank = [], rankArgs = [];
    parseQuery(opts.q).forEach(function (t) {
      if (t.field === 'year') {
        // -year:2020: papers of other years and those without a year
        where.push(t.neg ? '(year IS NULL OR NOT (year BETWEEN ? AND ?))' : '(year BETWEEN ? AND ?)');
        args.push(Math.min(t.from, t.to), Math.max(t.from, t.to));
        return;
      }
      if (t.field === 'tag') {
        where.push('tag_key' + (t.neg ? ' NOT' : '') + LIKE);
        args.push('%\n' + likeArg(t.text).slice(1, -1) + '\n%');
        return;
      }
      if (t.field === 'author') {
        // the text must start a name part, so "li" finds "Li" but not "Ollivier"
        // stored names have no dots or commas (authorKey): "smith j." finds Smith, J.
        var body = likeArg(t.text.replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()).slice(1);
        where.push(t.neg ? '(author_key NOT' + LIKE + ' AND author_key NOT' + LIKE + ')' : '(author_key' + LIKE + ' OR author_key' + LIKE + ')');
        args.push('%\n' + body, '% ' + body);
        return;
      }
      var col = t.field === 'title' ? 'sort_title' : 'search';
      where.push(col + (t.neg ? ' NOT' : '') + LIKE);
      args.push(likeArg(t.text));
      if (!t.neg) { rank.push('sort_title' + LIKE); rankArgs.push(likeArg(t.text)); }
    });
    if (opts.filter === 'pdf') where.push("pdf <> ''");
    else if (opts.filter === 'nopdf') where.push("pdf = ''");
    else if (opts.filter === 'starred') where.push('starred > 0');
    return { sql: where.length ? ' WHERE ' + where.join(' AND ') : '', args: args, rank: rank, rankArgs: rankArgs };
  }

  var SORTS = {
    added: 'added DESC, id DESC',
    year_desc: '(year IS NULL), year DESC, sort_title',
    year_asc: '(year IS NULL), year ASC, sort_title',
    title: "(sort_title = ''), sort_title, id",
    author: "(sort_author = ''), sort_author, year, sort_title"
  };
  var SORT_LABELS = [
    ['added', 'Recently added'], ['year_desc', 'Newest publication'], ['year_asc', 'Oldest publication'],
    ['title', 'Title A\u2013Z'], ['author', 'First author A\u2013Z']
  ];
  var LIGHT = 'id, type, title, authors, editors, year, journal, journal_abbr, volume, issue, pages, publisher, starred, pdf, added, notices';

  function lightRow(row) {
    return {
      id: Number(row.id), type: row.type, title: row.title,
      authors: row.authors ? String(row.authors).split('\n') : [],
      editors: row.editors ? String(row.editors).split('\n') : [],
      year: (row.year === null || row.year === undefined || row.year === '') ? null : Number(row.year),
      journal: row.journal, journalAbbr: row.journal_abbr, volume: row.volume, issue: row.issue, pages: row.pages,
      publisher: row.publisher, priority: priorityOf(row.starred), starred: priorityOf(row.starred) > 0, pdf: row.pdf || '', added: Number(row.added) || 0,
      notices: parseNotices(row.notices)
    };
  }

  /**
   * Finding papers in the library for the Personal library's search box: title, authors, journal, year, abstract,
   * keywords and notes (the search column holds them all), every filter applied. -> { rows, total, inAbstract }
   */
  function find(q, limit) {
    var res = list({ q: q, sort: 'added', limit: limit || 60 });
    return { rows: res.rows, total: res.total, inAbstract: false };
  }

  /** Every paper matching the search, as ids, title hits first, then the newest added (no limit, one light query). */
  function findIds(q) {
    var w = buildWhere({ q: q }), order = 'added DESC, id DESC', args = w.args.slice();
    if (w.rank.length) { order = '(CASE WHEN ' + w.rank.join(' AND ') + ' THEN 0 ELSE 1 END), ' + order; args = args.concat(w.rankArgs); }
    return query('SELECT id FROM refs' + w.sql + ' ORDER BY ' + order, args).map(function (r) { return Number(r.id); });
  }

  /**
   * The Personal library's papers, newest first, narrowed by labels and the search box.
   * opts: { tags: [..], any: bool (else all of them), untagged: bool, years: [..] (any of them), q, limit, offset }
   * -> { rows, total, inAbstract }
   */
  function labelled(opts) {
    opts = opts || {};
    var want = (opts.tags || []).map(U.fold).filter(Boolean);
    var allow = null, inAbstract = false;
    if (opts.q && U.fold(opts.q)) {
      // every match, as ids (find() stops at list()'s 2000)
      allow = {};
      findIds(opts.q).forEach(function (id) { allow[id] = 1; });
    }
    var ids = [];
    var years = {}, anyYear = false;
    (opts.years || []).forEach(function (y) { years[Number(y)] = 1; anyYear = true; });
    overview().forEach(function (row) {
      var id = Number(row.id);
      if (allow && !allow[id]) return;
      if (anyYear && !years[Number(row.year)]) return;
      var have = {}, n = 0;
      String(row.tags || '').split('\n').forEach(function (t) { var k = U.fold(t); if (k && !have[k]) { have[k] = 1; n++; } });
      if (opts.untagged) { if (n) return; }
      else if (want.length) {
        var ok = opts.any ? want.some(function (k) { return have[k]; }) : want.every(function (k) { return have[k]; });
        if (!ok) return;
      }
      ids.push(id);
    });
    var off = opts.offset || 0, page = ids.slice(off, off + (opts.limit || 60));
    var rows = [];
    if (page.length) {
      var byId = {};
      query('SELECT ' + LIGHT + ', tags, notes, doi, pmid, pmcid, url, preprint FROM refs WHERE id IN (' + page.join(',') + ')').forEach(function (row) {
        var r = lightRow(row);
        r.doi = row.doi || ''; r.pmid = row.pmid || ''; r.pmcid = row.pmcid || ''; r.url = row.url || ''; r.preprint = row.preprint || '';
        r.hasNote = !!String(row.notes || '').trim();
        r.tags = String(row.tags || '').split('\n').filter(function (t) { return !!U.fold(t); });
        byId[r.id] = r;
      });
      rows = page.map(function (id) { return byId[id]; }).filter(Boolean);
    }
    return { rows: rows, total: ids.length, inAbstract: inAbstract };
  }

  /**
   * Every paper's keywords and publication date, newest added first, for the Personal library's keyword overview:
   * { list: [{ id, tags, date }], inAbstract }. opts.q keeps only papers the search finds; opts.since ('2025-06-08')
   * only those published on or after it (a paper with only a year counts as published in the middle of it).
   */
  // the last answer is kept while the library, the search and the time are the same (the Personal library asks on every tap)
  var tagIndexMemo = null;
  function tagIndex(opts) {
    opts = opts || {};
    var memoKey = changeSeq + '|' + gen + '|' + (opts.q || '') + '|' + (opts.since || '');
    if (tagIndexMemo && tagIndexMemo.key === memoKey) return tagIndexMemo.res;
    var res = tagIndexNow(opts);
    tagIndexMemo = { key: memoKey, res: res };
    return res;
  }
  function tagIndexNow(opts) {
    var inAbstract = false, rows = overview();
    // a search: every paper it finds (no cap), in its order (title hits first)
    if (opts.q && U.fold(opts.q)) {
      var byId = {};
      rows.forEach(function (row) { byId[row.id] = row; });
      rows = findIds(opts.q).map(function (id) { return byId[id]; }).filter(Boolean);
    }
    var out = [];
    rows.forEach(function (row) {
      var id = Number(row.id);
      // a paper with only a year or a month counts as its period's last day (so the time slider keeps it all that time)
      var d = /^\d{4}-\d{2}(-\d{2})?/.test(String(row.date || '')) ? String(row.date).slice(0, 10) : (row.year ? String(row.year) + '-12-31' : '');
      if (d.length === 7) d += '-31';
      if (opts.since && (!d || d < opts.since)) return;
      out.push({ id: id, tags: String(row.tags || '').split('\n').filter(function (t) { return !!U.fold(t); }), date: d,
        journal: String(row.journal || '').trim(), authors: row.authors ? String(row.authors).split('\n').filter(Boolean) : [], priority: priorityOf(row.starred) });
    });
    return { list: out, inAbstract: inAbstract };
  }

  // every paper's keywords, dates and stars, read once and kept until the library changes (the Personal library draws
  // from it on every refresh)
  var overviewRows = null, overviewAt = -1;
  function overview() {
    if (!overviewRows || overviewAt !== changeSeq) {
      overviewRows = query('SELECT id, tags, year, date, journal, authors, starred FROM refs ORDER BY added DESC, id DESC');
      overviewAt = changeSeq;
    }
    return overviewRows;
  }

  /** Light rows (as labelled gives them) for these ids, in this order. */
  function rowsFor(ids) {
    if (!ids.length) return [];
    var byId = {};
    for (var i = 0; i < ids.length; i += 400) {
      query('SELECT ' + LIGHT + ', tags, notes, doi, pmid, pmcid, url, preprint FROM refs WHERE id IN (' + ids.slice(i, i + 400).map(Number).join(',') + ')').forEach(function (row) {
        var r = lightRow(row);
        r.doi = row.doi || ''; r.pmid = row.pmid || ''; r.pmcid = row.pmcid || ''; r.url = row.url || ''; r.preprint = row.preprint || '';
        r.hasNote = !!String(row.notes || '').trim();
        r.tags = String(row.tags || '').split('\n').filter(function (t) { return !!U.fold(t); });
        byId[r.id] = r;
      });
    }
    return ids.map(function (id) { return byId[id]; }).filter(Boolean);
  }

  /** opts: { q, filter: ''|'pdf'|'nopdf'|'starred', sort, limit, offset } -> { rows, total } */
  function list(opts) {
    opts = opts || {};
    var w = buildWhere(opts);
    var total = Number(query('SELECT COUNT(*) AS n FROM refs' + w.sql, w.args)[0].n);
    var sort = has(SORTS, opts.sort) ? opts.sort : 'added';
    var order = SORTS[sort], args = w.args.slice();
    if (sort === 'added' && w.rank.length) {
      // with a search and no explicit ordering wish, title hits come first
      order = '(CASE WHEN ' + w.rank.join(' AND ') + ' THEN 0 ELSE 1 END), ' + order;
      args = args.concat(w.rankArgs);
    }
    var limit = Math.max(1, Math.min(2000, Math.floor(Number(opts.limit) || 60)));
    var offset = Math.max(0, Math.floor(Number(opts.offset) || 0));
    var rows = query('SELECT ' + LIGHT + ' FROM refs' + w.sql + ' ORDER BY ' + order + ' LIMIT ' + limit + ' OFFSET ' + offset, args);
    return { rows: rows.map(lightRow), total: total };
  }

  /** For the reading network: each paper's authors, keywords, title and abstract only (a fraction of SELECT *). */
  function readingRefs() {
    var out = [], last = 0, chunk;
    do {
      chunk = query('SELECT id, authors, tags, keywords, title, abstract FROM refs WHERE id > ? ORDER BY id LIMIT 2000', [last]);
      chunk.forEach(function (r) {
        last = Number(r.id);
        out.push({ id: last, authors: r.authors ? String(r.authors).split('\n') : [], tags: r.tags ? String(r.tags).split('\n').filter(Boolean) : [],
          keywords: r.keywords ? String(r.keywords).split('\n').filter(Boolean) : [], title: r.title || '', abstract: r.abstract || '' });
      });
    } while (chunk.length === 2000);
    return out;
  }

  /** Only the records with a PDF (the backup lists their files): not the whole library. */
  function withPdfs() {
    return query('SELECT ' + recordCols() + " FROM refs WHERE pdf <> '' ORDER BY id").map(rowToRef);
  }

  /** Every record matching opts (for export), read in chunks. */
  // the record's own columns (not the search text and sort keys, which double the size): what rowToRef reads
  var RECORD_COLS = null;
  function recordCols() {
    if (!RECORD_COLS) RECORD_COLS = ['id'].concat(COLS.map(function (c) { return c[1]; }), ['starred', 'pdf', 'pdf_name', 'pdf_size', 'added', 'modified', 'notices', 'checked']).join(', ');
    return RECORD_COLS;
  }
  function all(opts) {
    var w = buildWhere(opts || {});
    var out = [], last = 0, chunk;
    // in chunks by id (each chunk starts where the last ended, instead of counting past every earlier row)
    var where = w.sql ? w.sql + ' AND id > ?' : ' WHERE id > ?';
    do {
      chunk = query('SELECT ' + recordCols() + ' FROM refs' + where + ' ORDER BY id LIMIT 2000', w.args.concat([last]));
      for (var i = 0; i < chunk.length; i++) { out.push(rowToRef(chunk[i])); last = Number(chunk[i].id); }
    } while (chunk.length === 2000);
    return out;
  }

  // counts and keyword counts: asked for on every screen, worked out once per change of the library
  var statsMemo = null, statsAt = -1, countsMemo = null, countsAt = -1, gen = 0;
  /** Changes whenever the library may have changed (here or on the native side): screens that show it compare it. */
  // what the screens compare to know whether to draw again: the papers (changeSeq, gen) and the settings they show
  // (Concepts, colours, keyword groups: settingsSeq)
  var settingsSeq = 0;
  function generation() { return changeSeq + ':' + gen + ':' + settingsSeq; }
  function stats() {
    if (statsMemo && statsAt === changeSeq) return statsMemo;
    statsAt = changeSeq;
    return (statsMemo = statsNow());
  }
  function statsNow() {
    var r = query("SELECT COUNT(*) AS n, SUM(CASE WHEN pdf <> '' THEN 1 ELSE 0 END) AS pdfs, SUM(pdf_size) AS bytes, SUM(CASE WHEN starred > 0 THEN 1 ELSE 0 END) AS stars FROM refs")[0];
    return { count: Number(r.n) || 0, withPdf: Number(r.pdfs) || 0, pdfBytes: Number(r.bytes) || 0, starred: Number(r.stars) || 0 };
  }

  /** Every tag in use with the number of references carrying it, most used first. */
  function tagCounts() {
    if (countsMemo && countsAt === changeSeq) return countsMemo.slice();
    countsAt = changeSeq;
    countsMemo = tagCountsNow();
    return countsMemo.slice();
  }
  function tagCountsNow() {
    var seen = {}, out = [];
    query("SELECT tags FROM refs WHERE tags <> ''").forEach(function (row) {
      String(row.tags).split('\n').forEach(function (t) {
        var k = U.fold(t);
        if (!k) return;
        if (!has(seen, k)) { seen[k] = { tag: t, count: 0 }; out.push(seen[k]); }
        seen[k].count++;
      });
    });
    out.sort(function (a, b) { return b.count - a.count || (U.fold(a.tag) < U.fold(b.tag) ? -1 : 1); });
    // tags made by hand that no paper carries yet come last
    spareTags().forEach(function (t) { if (!has(seen, U.fold(t))) { seen[U.fold(t)] = 1; out.push({ tag: t, count: 0 }); } });
    return out;
  }

  function spareTags() {
    try { var l = JSON.parse(getMeta('spare_tags', '[]')); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  }
  function setSpare(list) { setMeta('spare_tags', JSON.stringify(list)); }

  /** A new tag with no papers yet. false when it exists already. */
  function addTag(name) {
    name = U.capital(String(name || '').replace(/\s+/g, ' ').trim());
    var k = U.fold(name);
    if (!k || tagCounts().some(function (t) { return U.fold(t.tag) === k; })) return false;
    var log = keywordChanges();
    if (has(log, k)) { delete log[k]; setMeta('keyword_changes', JSON.stringify(log)); }   // wanted again
    setSpare(spareTags().concat([name]));
    return true;
  }

  /**
   * Every paper carrying one of the tags in from gets to instead (in the place of the first one, once), or loses them
   * when to is empty: renaming, merging and deleting tags. Returns the number of papers changed.
   */
  function retag(from, to, opts) {
    var gone = {};
    from.forEach(function (t) { gone[U.fold(t)] = 1; });
    to = U.capital(String(to || '').replace(/\s+/g, ' ').trim());
    // remembered, so a copy from another device (or an old backup) does not bring the old name back
    if (!(opts && opts.nolog)) {
      var log = keywordChanges(), now = Date.now();
      Object.keys(gone).forEach(function (k) { if (k !== U.fold(to)) log[k] = { to: to, at: now }; });
      if (to && has(log, U.fold(to))) delete log[U.fold(to)];   // the new name is wanted again
      setMeta('keyword_changes', JSON.stringify(log));
    }
    var n = 0, stmts = [], newTags = {};
    query("SELECT id, tags FROM refs WHERE tags <> ''").forEach(function (row) {
      var old = String(row.tags).split('\n').filter(Boolean);
      if (!old.some(function (t) { return has(gone, U.fold(t)); })) return;
      var out = [], seen = {};
      old.forEach(function (t) {
        var x = has(gone, U.fold(t)) ? to : t, k = U.fold(x);
        if (!k || has(seen, k)) return;
        seen[k] = 1;
        out.push(x);
      });
      newTags[row.id] = out;
    });
    // the papers it changes, read 400 at a time (not one query per paper)
    var ids = Object.keys(newTags);
    for (var ci = 0; ci < ids.length; ci += 400) {
      query('SELECT ' + recordCols() + ' FROM refs WHERE id IN (' + ids.slice(ci, ci + 400).map(Number).join(',') + ')').forEach(function (row) {
        var ref = rowToRef(row);
        ref.tags = newTags[row.id];
        stmts.push(updateStatement(ref.id, ref));
        n++;
      });
    }
    // in transactions of 500: much quicker than one write per paper
    for (var bi = 0; bi < stmts.length; bi += 500) batch(stmts.slice(bi, bi + 500));
    var spare = spareTags().filter(function (t) { return !has(gone, U.fold(t)); });
    if (to && n === 0 && !tagCounts().some(function (t) { return U.fold(t.tag) === U.fold(to); }) && !spare.some(function (t) { return U.fold(t) === U.fold(to); })) spare.push(to);
    setSpare(spare);
    // a keyword with aliases renamed or merged: its aliases go with it (deleted: forgotten)
    if (!(opts && opts.keepAliases)) {
      var fams = aliasList(), moved = [], keep = [];
      fams.forEach(function (f) { if (has(gone, U.fold(f.name)) && U.fold(f.name) !== U.fold(to)) moved.push(f); else keep.push(f); });
      if (moved.length) {
        setAliasList(keep);
        if (to) addAliases(to, [].concat.apply([], moved.map(function (f) { return f.aliases || []; })));
      }
    }
    renameInLogic(gone, to);
    return n;
  }

  // ---- aliases: other names of one keyword (AD, Alzheimer for Alzheimer's disease). Papers, chips and logic carry the
  // main name only; the aliases are looked for in titles and abstracts too, and a paper that comes with one gets the
  // main name. Kept as [{ name, aliases: [...] }].
  var aliasMemo = null;
  function aliasList() {
    try { var l = JSON.parse(getMeta('keyword_aliases', '[]')); return Array.isArray(l) ? l.filter(function (x) { return x && x.name; }) : []; } catch (e) { return []; }
  }
  /** { folded name (main or alias): { name: main, aliases } }, worked out once until they change. */
  function aliasMap() {
    var raw = getMeta('keyword_aliases', '[]');
    if (aliasMemo && aliasMemo.raw === raw) return aliasMemo.map;
    var map = {};
    aliasList().forEach(function (f) {
      var fam = { name: f.name, aliases: (f.aliases || []).slice() };
      map[U.fold(f.name)] = fam;
      fam.aliases.forEach(function (a) { if (!has(map, U.fold(a))) map[U.fold(a)] = fam; });
    });
    aliasMemo = { raw: raw, map: map };
    return map;
  }
  /** The main name of a keyword (itself when it is no alias). */
  function mainOf(t) { var f = aliasMap()[U.fold(t)]; return f ? f.name : t; }
  /** A keyword's aliases (none: []). */
  function aliasesOf(t) { var f = aliasMap()[U.fold(t)]; return f && U.fold(f.name) === U.fold(t) ? f.aliases.slice() : []; }
  function setAliasList(list) {
    var clean = [], owner = {};
    (list || []).forEach(function (f) {
      var name = U.capital(U.cleanLine(f && f.name).replace(/,/g, ' ').replace(/\s+/g, ' ').trim());
      if (!name || has(owner, U.fold(name))) return;
      owner[U.fold(name)] = 1;
      clean.push({ name: name, aliases: (f.aliases || []).map(function (a) { return U.cleanLine(a).replace(/,/g, ' ').replace(/\s+/g, ' ').trim(); }) });
    });
    // an alias belongs to one keyword, and is no main name itself
    clean.forEach(function (f) {
      f.aliases = f.aliases.filter(function (a) { if (!a || has(owner, U.fold(a))) return false; owner[U.fold(a)] = 1; return true; });
    });
    clean = clean.filter(function (f) { return f.aliases.length; });
    setMeta('keyword_aliases', JSON.stringify(clean));
    aliasMemo = null;
    // what you read is looked for again with the new names
    batch([{ sql: 'UPDATE follows SET checked = 0', args: [] }, { sql: 'DELETE FROM feed WHERE state NOT IN (2, 4)', args: [] }]);
    return clean;
  }
  /**
   * names become aliases of main: papers carrying them get main (as a merge), their own aliases come along, and
   * Concepts and logic follow. Returns the aliases main has then.
   */
  function addAliases(main, names) {
    main = U.capital(String(main || '').replace(/\s+/g, ' ').trim());
    if (!main) return [];
    var list = aliasList(), gone = {}, add = [];
    (names || []).forEach(function (n) {
      n = String(n || '').replace(/\s+/g, ' ').trim();
      if (!n || U.fold(n) === U.fold(main) || has(gone, U.fold(n))) return;
      gone[U.fold(n)] = 1; add.push(n);
      // a keyword with aliases of its own: they come along
      list.forEach(function (f) { if (U.fold(f.name) === U.fold(n)) (f.aliases || []).forEach(function (a) { if (!has(gone, U.fold(a)) && U.fold(a) !== U.fold(main)) { gone[U.fold(a)] = 1; add.push(a); } }); });
    });
    list = list.filter(function (f) { return !has(gone, U.fold(f.name)); }).map(function (f) {
      return { name: f.name, aliases: (f.aliases || []).filter(function (a) { return !has(gone, U.fold(a)) && U.fold(a) !== U.fold(main); }) };
    });
    var mine = list.filter(function (f) { return U.fold(f.name) === U.fold(main); })[0];
    if (!mine) { mine = { name: main, aliases: [] }; list.push(mine); }
    add.forEach(function (a) { if (!mine.aliases.some(function (x) { return U.fold(x) === U.fold(a); })) mine.aliases.push(a); });
    setAliasList(list);
    if (add.length) retag(add, main, { nolog: true, keepAliases: true });
    return aliasesOf(main);
  }
  /** An alias forgotten: it is looked for no more (papers keep the main name). */
  function removeAlias(main, alias) {
    setAliasList(aliasList().map(function (f) {
      return U.fold(f.name) === U.fold(main) ? { name: f.name, aliases: (f.aliases || []).filter(function (a) { return U.fold(a) !== U.fold(alias); }) } : f;
    }));
  }

  /** Renamed, merged and deleted keywords: { folded old name: { to (new name, or '' when deleted), at } }. */
  function keywordChanges() {
    try { var o = JSON.parse(getMeta('keyword_changes', '{}')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
  }

  /**
   * A keyword renamed or merged (to) or deleted (to ''): its Concepts follow (a deleted keyword leaves them); the keyword
   * groups of the authors and journals you read follow a rename or merge (a deletion leaves them: they are words looked
   * for in titles and abstracts, not your library's keywords). Only what changed starts afresh.
   */
  function renameInLogic(gone, to) {
    var cs = concepts(), csChanged = false;
    cs.forEach(function (c) {
      var words = [];
      (c.words || []).forEach(function (w) {
        var x = has(gone, U.fold(w)) ? to : w;
        if (x !== w) csChanged = true;
        if (x && !words.some(function (y) { return U.fold(y) === U.fold(x); })) words.push(x);
      });
      c.words = words;
    });
    if (csChanged) setConcepts(cs);
    if (!to) return;
    function fixLines(lines) {
      var changed = false;
      var out = lines.map(function (line) {
        var parts = String(line).split(',').map(function (p) {
          var t = p.trim();
          if (t && t.charAt(0) !== '@' && has(gone, U.fold(t))) { changed = true; return to; }
          return t;
        });
        return parts.filter(function (p, i) { return p && parts.map(U.fold).indexOf(U.fold(p)) === i; }).join(', ');
      });
      return changed ? out : null;
    }
    var jg = fixLines(journalGroups().groups); if (jg) setJournalGroups(jg);
    var ag = fixLines(authorGroups().groups); if (ag) setAuthorGroups(ag);
    follows().forEach(function (f) { var k = fixLines(f.keywords); if (k) setFollowKeywords(f.id, k); });
  }

  /**
   * Folder-style browsing by tag. path is a list of tags (or ['\u0000untagged']).
   * Returns the papers carrying every tag in the path, and as sub-folders the other tags those papers carry.
   */
  var UNTAGGED = '\u0000untagged';

  /** WHERE clause for the papers carrying every tag of the path (or none at all, for [UNTAGGED]). */
  function pathWhere(path) {
    var where = [], args = [];
    if (path.length === 1 && path[0] === UNTAGGED) where.push("tag_key = ''");
    else path.forEach(function (t) { where.push('tag_key' + LIKE); args.push('%\n' + likeArg(t).slice(1, -1) + '\n%'); });
    return { sql: where.length ? ' WHERE ' + where.join(' AND ') : '', args: args };
  }

  /** The books on one shelf of the bookcase: papers with all the path's tags (plus tag), newest first. */
  function shelf(path, tag, limit) {
    var full = (path || []).concat(tag === null || tag === undefined ? [] : [tag]);
    var pw = pathWhere(full);
    var total = Number(query('SELECT COUNT(*) AS n FROM refs' + pw.sql, pw.args)[0].n);
    var rows = query('SELECT ' + LIGHT + ' FROM refs' + pw.sql + ' ORDER BY (year IS NULL), year DESC, sort_title LIMIT ' + Math.max(1, limit | 0), pw.args).map(lightRow);
    return { rows: rows, total: total };
  }

  function browse(path, limit) {
    path = path || [];
    var pw = pathWhere(path), w = pw.sql, args = pw.args;
    var inPath = {};
    path.forEach(function (t) { inPath[U.fold(t)] = true; });
    var seen = {}, folders = [];
    if (path[0] !== UNTAGGED) {
      query('SELECT tags FROM refs' + w, args).forEach(function (row) {
        String(row.tags || '').split('\n').forEach(function (t) {
          var k = U.fold(t);
          if (!k || inPath[k]) return;
          if (!has(seen, k)) { seen[k] = { tag: t, count: 0 }; folders.push(seen[k]); }
          seen[k].count++;
        });
      });
      folders.sort(function (a, b) { return b.count - a.count || (U.fold(a.tag) < U.fold(b.tag) ? -1 : 1); });
    }
    var total = Number(query('SELECT COUNT(*) AS n FROM refs' + w, args)[0].n);
    var untagged = path.length ? 0 : Number(query("SELECT COUNT(*) AS n FROM refs WHERE tag_key = ''")[0].n);
    var rows = path.length ? query('SELECT ' + LIGHT + ' FROM refs' + w + ' ORDER BY (year IS NULL), year DESC, sort_title LIMIT ' + (limit || 300), args).map(lightRow) : [];
    return { folders: folders, rows: rows, total: total, untagged: untagged };
  }

  // ---------------------------------------------------------------- retractions, corrections, published versions

  /**
   * A paper's notices, looked at now. unchanged: the same as before, so only when it was checked is written, quietly:
   * nothing kept for the screens is worked out again and no backup is made for it (the background check looks at 25
   * papers every two weeks, nearly always finding nothing new).
   */
  function setNotices(id, list, unchanged) {
    var args = [list && list.length ? JSON.stringify(list) : '', Date.now(), Number(id)];
    if (unchanged) unwrap(bridge.dbExec('UPDATE refs SET notices = ?, checked = ? WHERE id = ?', JSON.stringify(args)));
    else exec('UPDATE refs SET notices = ?, checked = ? WHERE id = ?', args);
  }

  /** References with a DOI or arXiv link whose notices were last looked at before `before`, oldest first. */
  function dueForCheck(before, limit) {
    return query("SELECT id FROM refs WHERE (doi <> '' OR pmid <> '') AND checked < ? ORDER BY checked, id LIMIT " + Math.max(1, limit | 0), [before])
      .map(function (r) { return Number(r.id); });
  }

  // ---------------------------------------------------------------- following

  function follows() {
    return query('SELECT f.id, f.kind, f.label, f.created, f.checked, f.keywords, f.q_openalex, (SELECT COUNT(*) FROM feed WHERE follow_id = f.id AND state = 0) AS fresh FROM follows f ORDER BY f.label')
      .map(function (r) {
        return { id: Number(r.id), kind: r.kind, label: r.label, created: Number(r.created), checked: Number(r.checked), fresh: Number(r.fresh),
          oa: r.q_openalex || '', senior: /;senior$/.test(r.q_openalex || ''),
          keywords: r.keywords ? String(r.keywords).split('\n') : [] };
      });
  }

  /**
   * The follow for this kind and label. An author with an OpenAlex id (oa 'filter=author.id:A1') is found by that id:
   * two people with the same name are two follows (one read with an old follow without an id is found by name).
   */
  function findFollow(kind, label, oa) {
    var id = kind === 'author' ? (/author\.id:([A-Za-z0-9]+)/.exec(String(oa || '')) || [])[1] : '';
    if (id) {
      var byId = query("SELECT id FROM follows WHERE kind = 'author' AND (q_openalex = ? OR q_openalex = ?)", ['filter=author.id:' + id, 'filter=author.id:' + id + ';senior']);
      if (byId.length) return Number(byId[0].id);
      var named = query("SELECT id, q_openalex FROM follows WHERE kind = ? AND label = ?", [kind, label]);
      for (var i = 0; i < named.length; i++) if (!/author\.id:/.test(String(named[i].q_openalex || ''))) return Number(named[i].id);
      return null;
    }
    var rows = query('SELECT id FROM follows WHERE kind = ? AND label = ?', [kind, label]);
    return rows.length ? Number(rows[0].id) : null;
  }

  function addFollow(f) {
    var id = findFollow(f.kind, f.label, f.oa);
    if (id !== null) return id;
    id = Number(exec('INSERT INTO follows (kind, label, q_epmc, q_arxiv, q_openalex, keywords, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [f.kind, f.label, f.epmc || '', f.arxiv || '', f.oa || '', cleanKeywords(f.keywords).join('\n'), Date.now()]).lastId);
    // a new author or journal read starts without notifications; Notify on its row switches them on
    if (f.notify !== true) setListed('notify_off', id, true);
    return id;
  }

  /**
   * Once: every keyword and Concept already kept starts with a capital (papers' keywords, spare keywords, the keywords of
   * what you read, the global ones and Concepts). Matching ignores capitals, so nothing read is started afresh.
   */
  function capitalsOnce() {
    var stmts = [];
    query("SELECT id, tags FROM refs WHERE tags <> ''").forEach(function (row) {
      var old = String(row.tags), now = old.split('\n').map(U.capital).join('\n');
      if (now !== old) stmts.push({ sql: 'UPDATE refs SET tags = ? WHERE id = ?', args: [now, Number(row.id)] });
    });
    query("SELECT id, keywords FROM follows WHERE keywords <> ''").forEach(function (row) {
      var old = String(row.keywords), now = old.split('\n').map(U.capital).join('\n');
      if (now !== old) stmts.push({ sql: 'UPDATE follows SET keywords = ? WHERE id = ?', args: [now, Number(row.id)] });
    });
    for (var i = 0; i < stmts.length; i += 500) batch(stmts.slice(i, i + 500));
    ['journal_groups', 'author_groups'].forEach(function (k) {
      var v = String(getMeta(k, ''));
      if (v) setMeta(k, v.split('\n').map(U.capital).join('\n'));
    });
    setMeta('spare_tags', JSON.stringify(spareTags().map(U.capital)));
    var cs = concepts();
    if (cs.length) setMeta('concepts', JSON.stringify(cs.map(function (c) { return { name: U.capital(c.name), words: (c.words || []).map(U.capital) }; })));
    setMeta('keyword_capitals', '1');
  }

  function cleanKeywords(list) {
    // a keyword in a line by its main name (an alias typed, such as AD, is saved as Alzheimer's disease)
    return U.uniq((list || []).map(function (k) {
      var line = U.capital(U.cleanLine(k));
      if (!line || !getMeta('keyword_aliases', '')) return line;
      return line.split(',').map(function (p) { var t = p.trim(); return t && t.charAt(0) !== '@' ? mainOf(t) : t; }).join(', ');
    }).filter(function (k) { return k.length > 1; }));
  }

  /** Keyword groups for every journal followed (each line: words that must all appear), and whether they apply. */
  function journalGroups() {
    return { groups: cleanKeywords(String(getMeta('journal_groups', '')).split('\n')) };
  }
  /** Keyword groups for every author read, on top of each author's own. */
  function authorGroups() {
    return { groups: cleanKeywords(String(getMeta('author_groups', '')).split('\n')) };
  }
  function setAuthorGroups(groups) {
    setMeta('author_groups', cleanKeywords(groups).join('\n'));
    batch([
      { sql: "UPDATE follows SET checked = 0 WHERE kind = 'author'", args: [] },
      { sql: "DELETE FROM feed WHERE state NOT IN (2, 4) AND follow_id IN (SELECT id FROM follows WHERE kind = 'author')", args: [] }
    ]);
  }
  /** Changing them starts the journals afresh, so earlier papers are judged by the new groups. */
  function setJournalGroups(groups) {
    setMeta('journal_groups', cleanKeywords(groups).join('\n'));
    batch([
      { sql: "UPDATE follows SET checked = 0 WHERE q_openalex LIKE 'filter=primary_location.source.id:%'", args: [] },
      { sql: "DELETE FROM feed WHERE state NOT IN (2, 4) AND follow_id IN (SELECT id FROM follows WHERE q_openalex LIKE 'filter=primary_location.source.id:%')", args: [] }
    ]);
  }

  /**
   * Journals and authors whose every new paper is read ("Read all papers"); the others bring only papers with their own
   * keyword groups or the groups for all journals (or all authors). Kept as ",12,15," in meta read_all (read by the
   * background check too).
   */
  function readsAll(id) { return String(getMeta('read_all', '')).indexOf(',' + Number(id) + ',') >= 0; }
  function setReadsAll(id, on) {
    var ids = String(getMeta('read_all', '')).split(',').filter(function (x) { return x && x !== String(Number(id)); });
    if (on) ids.push(String(Number(id)));
    setMeta('read_all', ids.length ? ',' + ids.join(',') + ',' : '');
    batch([
      { sql: 'UPDATE follows SET checked = 0 WHERE id = ?', args: [Number(id)] },
      { sql: 'DELETE FROM feed WHERE follow_id = ? AND state NOT IN (2, 4)', args: [Number(id)] }
    ]);
  }

  // Per follow, kept as ",12,15," lists in meta (read by the background check too, Feed.java):
  // global_off: the keywords for all journals (or all authors) are not used;
  // notify_off: new papers are not notified on the phone.
  function listedIn(k, id) { return String(getMeta(k, '')).indexOf(',' + Number(id) + ',') >= 0; }
  function setListed(k, id, on, restart) {
    var ids = String(getMeta(k, '')).split(',').filter(function (x) { return x && x !== String(Number(id)); });
    if (on) ids.push(String(Number(id)));
    setMeta(k, ids.length ? ',' + ids.join(',') + ',' : '');
    if (restart) batch([
      { sql: 'UPDATE follows SET checked = 0 WHERE id = ?', args: [Number(id)] },
      { sql: 'DELETE FROM feed WHERE follow_id = ? AND state NOT IN (2, 4)', args: [Number(id)] }
    ]);
  }
  /** A follow's switches: { own, global, notify, all } (all: every paper, authors only). */
  function followOptions(id) {
    return { own: true, global: !listedIn('global_off', id), notify: !listedIn('notify_off', id), all: readsAll(id) };
  }
  function setFollowOption(id, which, on) {
    if (which === 'global') setListed('global_off', id, !on, true);
    else if (which === 'notify') setListed('notify_off', id, !on, false);
    else if (which === 'all') setReadsAll(id, on);
  }

  /** Concepts: named sets of keywords ([{ name, words }]), used in the reading logic as @name. */
  function concepts() {
    try { var c = JSON.parse(getMeta('concepts', '[]')); return Array.isArray(c) ? c.filter(function (x) { return x && x.name; }) : []; } catch (e) { return []; }
  }
  /** Changing them starts afresh every journal and author whose logic uses a Concept. */
  function setConcepts(list) {
    var clean = [], seen = {};
    (list || []).forEach(function (c) {
      var name = U.capital(U.cleanLine(c && c.name).replace(/^@+/, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim());
      var key = TESS.logic ? TESS.logic.canonWords(name).join(' ') : U.fold(name);
      if (!name) return;
      // a keyword in a Concept by its main name: its aliases are in the Concept with it
      var words = (c.words || []).map(function (w) { return mainOf(U.capital(U.cleanLine(w).replace(/,/g, ' ').replace(/\s+/g, ' ').trim())); }).filter(Boolean);
      // names that read the same (Tumour, Tumor) are one Concept: their keywords together
      if (seen[key]) { var at = seen[key]; words.forEach(function (w) { if (!at.words.some(function (x) { return U.fold(x) === U.fold(w); })) at.words.push(w); }); return; }
      var one = { name: name, words: [] };
      words.forEach(function (w) { if (!one.words.some(function (x) { return U.fold(x) === U.fold(w); })) one.words.push(w); });
      seen[key] = one;
      clean.push(one);
    });
    setMeta('concepts', JSON.stringify(clean));
    var uses = /@/.test(getMeta('journal_groups', '') + getMeta('author_groups', ''));
    batch([
      { sql: uses ? "UPDATE follows SET checked = 0" : "UPDATE follows SET checked = 0 WHERE keywords LIKE '%@%'", args: [] },
      { sql: uses ? "DELETE FROM feed WHERE state NOT IN (2, 4)" : "DELETE FROM feed WHERE state NOT IN (2, 4) AND follow_id IN (SELECT id FROM follows WHERE keywords LIKE '%@%')", args: [] }
    ]);
    return clean;
  }

  /** New keywords start the follow afresh, so earlier papers are judged by the new words. */
  function setFollowKeywords(id, list) {
    batch([
      { sql: 'UPDATE follows SET keywords = ?, checked = 0 WHERE id = ?', args: [cleanKeywords(list).join('\n'), Number(id)] },
      { sql: 'DELETE FROM feed WHERE follow_id = ? AND state NOT IN (2, 4)', args: [Number(id)] }
    ]);
  }

  /** Changes what a follow asks for (an author's papers: all, or only as senior/corresponding author) and its keywords. */
  function setFollow(id, oa, list) {
    batch([
      { sql: 'UPDATE follows SET q_openalex = ?, keywords = ?, checked = 0 WHERE id = ?', args: [oa, cleanKeywords(list).join('\n'), Number(id)] },
      { sql: 'DELETE FROM feed WHERE follow_id = ? AND state NOT IN (2, 4)', args: [Number(id)] }
    ]);
  }

  function removeFollow(id) {
    batch([{ sql: 'DELETE FROM feed WHERE follow_id = ?', args: [Number(id)] }, { sql: 'DELETE FROM follows WHERE id = ?', args: [Number(id)] }]);
  }

  /** Feed entries to show (new and seen), newest first, one per paper. */
  function feedItems(limit) {
    // as many papers as asked (not rows: a paper several follows brought is one), newest first
    var rows = query('SELECT feed.key, feed.kind, feed.raw, feed.pubdate, feed.state, follows.label, follows.kind AS fkind FROM feed ' +
      'JOIN follows ON follows.id = feed.follow_id WHERE feed.state IN (0, 1, 4) AND feed.key IN (SELECT f2.key FROM feed f2 JOIN follows o2 ON o2.id = f2.follow_id ' +
      'WHERE f2.state IN (0, 1, 4) GROUP BY f2.key ORDER BY MAX(f2.pubdate) DESC, MAX(f2.found) DESC LIMIT ' + Math.max(1, limit || 300) + ') ' +
      'ORDER BY feed.pubdate DESC, feed.found DESC');
    var seen = {}, out = [];
    rows.forEach(function (r) {
      if (has(seen, r.key)) { seen[r.key].via.push(r.label); if (Number(r.state) === 0) seen[r.key].fresh = true; if (Number(r.state) === 4) seen[r.key].copied = true; return; }
      seen[r.key] = { key: r.key, kind: r.kind, raw: r.raw, date: r.pubdate, fresh: Number(r.state) === 0, copied: Number(r.state) === 4, via: [r.label] };
      out.push(seen[r.key]);
    });
    return out;
  }

  /** Changes whenever a paper is stored, removed or changes state in the Public library (it is drawn again then). */
  function feedSig() {
    var r = query('SELECT COUNT(*) AS n, MAX(found) AS f, SUM(state) AS s FROM feed')[0] || {};
    return r.n + ':' + r.f + ':' + r.s;
  }

  function feedUnseen() {
    return Number(query('SELECT COUNT(DISTINCT key) AS n FROM feed WHERE state = 0')[0].n);
  }

  function setFeedState(key, state, onlyFrom) {
    if (key === null) { exec('UPDATE feed SET state = ? WHERE state = ?', [state, onlyFrom]); return; }
    // removed: everywhere it came from, and remembered (it stays removed after reading an author again)
    if (state === 2) { batch([{ sql: 'UPDATE feed SET state = 2 WHERE key = ?', args: [key] }, { sql: 'INSERT OR REPLACE INTO dismissed (key, at) VALUES (?, ?)', args: [key, Date.now()] }]); return; }
    // copied to the Personal library: only where it was shown (not where a follow's keywords turned it down)
    if (state === 4) { exec('UPDATE feed SET state = 4 WHERE key = ? AND state IN (0, 1)', [key]); return; }
    exec('UPDATE feed SET state = ? WHERE key = ?', [state, key]);
  }

  // ---------------------------------------------------------------- duplicates and import

  function loadIndex() {
    var index = { byDoi: {}, byPmid: {}, byTitle: {} };
    var offset = 0, chunk;
    do {
      chunk = query('SELECT id, doi_key, pmid, title_key, year, sort_author, type, journal FROM refs ORDER BY id LIMIT 2000 OFFSET ' + offset);
      for (var i = 0; i < chunk.length; i++) {
        var c = chunk[i];
        indexAdd(index, Number(c.id), c.doi_key || '', c.pmid || '', c.title_key || '', c.year === null ? null : Number(c.year), c.sort_author || '',
          isPre({ type: c.type, doi: c.doi_key, journal: c.journal }));
      }
      offset += chunk.length;
    } while (chunk.length === 2000);
    return index;
  }

  function indexAdd(index, id, doiKey, pmid, titleKey, year, sortAuthor, pre) {
    if (doiKey && !has(index.byDoi, doiKey)) index.byDoi[doiKey] = id;
    if (pmid && !has(index.byPmid, pmid)) index.byPmid[pmid] = id;
    if (titleKey) {
      if (!has(index.byTitle, titleKey)) index.byTitle[titleKey] = [];
      index.byTitle[titleKey].push({ id: id, doiKey: doiKey, pmid: pmid, year: year, author: sortAuthor, pre: !!pre });
    }
  }

  function indexAddRef(index, id, ref) {
    indexAdd(index, id, (ref.doi || '').toLowerCase(), ref.pmid || '', U.titleKey(ref.title), ref.year || null, M.sortAuthor(ref), isPre(ref));
  }

  /** A preprint (bioRxiv, arXiv ...), by its type, DOI or server. */
  function isPre(r) { return TESS.records && TESS.records.isPreprint ? TESS.records.isPreprint(r) : r.type === 'preprint'; }
  /**
   * A preprint and its journal version joined in one record: the journal version's details (DOI, journal, volume,
   * pages, date ...) first, the gaps filled from the preprint, keywords and notes of both; the preprint's DOI kept as
   * the record's preprint.
   */
  function mergeVersions(a, b) {
    var journal = isPre(a) ? b : a, pre = journal === a ? b : a;
    var out = M.mergeRefs(journal, pre).ref;
    if (pre.doi || pre.url) out.preprint = out.preprint || pre.doi || pre.url;
    if (out.type === 'preprint') out.type = journal.type && journal.type !== 'preprint' ? journal.type : 'article';
    return out;
  }

  /** Id of the record this reference duplicates, or null. Same DOI, same PubMed ID, or same title with compatible year and first author. */
  function findDuplicate(index, ref) {
    var dk = (ref.doi || '').toLowerCase();
    if (dk && has(index.byDoi, dk)) return index.byDoi[dk];
    if (ref.pmid && has(index.byPmid, ref.pmid)) return index.byPmid[ref.pmid];
    var tk = U.titleKey(ref.title);
    if (tk.length < 3 || !has(index.byTitle, tk)) return null;
    // A short title ("Editorial", "A chapter") proves little: then year and first author must both agree exactly.
    var strict = tk.length < 12;
    var mine = M.sortAuthor(ref).split(' ')[0];
    var cands = index.byTitle[tk], refPre = isPre(ref);
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      // a preprint and its journal version: two DOIs, one paper (the same title, years close, the same first author)
      var versions = !strict && c.pre !== refPre;
      if (versions && (!mine || !(c.author || ''))) continue;
      if (dk && c.doiKey && c.doiKey !== dk && !versions) continue;
      if (ref.pmid && c.pmid && c.pmid !== ref.pmid && !versions) continue;
      var theirs = (c.author || '').split(' ')[0];
      if (strict) {
        if (!ref.year || ref.year !== c.year || !mine || mine !== theirs) continue;
        return c.id;
      }
      if (ref.year && c.year && Math.abs(ref.year - c.year) > (versions ? 2 : 1)) continue;
      if (mine && theirs && mine !== theirs && mine.indexOf(theirs) !== 0 && theirs.indexOf(mine) !== 0) continue;
      return c.id;
    }
    return null;
  }

  /**
   * Preprints and their journal versions already in the library as two records: each pair joined into the journal
   * version's record (keywords, notes, priority and a PDF it lacks taken from the preprint's), the preprint's record
   * removed (and remembered as deleted, so a backup or the Public library does not bring it back). Returns how many.
   */
  function joinVersionPairs() {
    var index = loadIndex(), joined = 0;
    Object.keys(index.byTitle).forEach(function (tk) {
      var list = index.byTitle[tk];
      if (list.length < 2 || tk.length < 12) return;
      var pres = list.filter(function (c) { return c.pre; }), journals = list.filter(function (c) { return !c.pre; });
      pres.forEach(function (p) {
        var mineP = (p.author || '').split(' ')[0];
        var j = journals.filter(function (c) {
          var theirs = (c.author || '').split(' ')[0];
          if (!mineP || !theirs || (mineP !== theirs && mineP.indexOf(theirs) !== 0 && theirs.indexOf(mineP) !== 0)) return false;
          return !(p.year && c.year && Math.abs(p.year - c.year) > 2);
        })[0];
        if (!j) return;
        if (joinTwo(j.id, p.id) !== null) joined++;
      });
    });
    return joined;
  }

  /**
   * Two papers chosen by hand joined as one: one must be a preprint and the other not. The journal version stays (its
   * id), with the gaps filled from the preprint, keywords and notes of both, the PDF moved over if it had none, and
   * the higher priority; the preprint goes. Returns the id kept, or null when they are not a preprint and a paper.
   */
  function joinTwo(idA, idB) {
    var x = get(idA), y = get(idB);
    if (!x || !y || idA === idB || isPre(x) === isPre(y)) return null;
    var keep = isPre(x) ? idB : idA, drop = keep === idA ? idB : idA;
    var a = keep === idA ? x : y, b = keep === idA ? y : x;
    var out = mergeVersions(a, b);
    var stmts = [updateStatement(keep, out)];
    if (!a.pdf && b.pdf) stmts.push({ sql: 'UPDATE refs SET pdf = ?, pdf_name = ?, pdf_size = ? WHERE id = ?', args: [b.pdf, b.pdfName || '', b.pdfSize || 0, keep] });
    if ((b.priority || 0) > (a.priority || 0)) stmts.push({ sql: 'UPDATE refs SET starred = ? WHERE id = ?', args: [b.priority, keep] });
    batch(stmts);
    if (!a.pdf && b.pdf) exec('UPDATE refs SET pdf = ? WHERE id = ?', ['', drop]);   // the file now belongs to the journal version
    remove(drop);
    return keep;
  }

  /** For the import preview: which incoming references already exist. Returns an array of ids (or null) aligned with refs. */
  // the library's index of DOIs, PMIDs and titles, kept until the library changes (the Public library asks on every visit)
  var cachedIndex = null, cachedAt = -1;
  /** The library may have changed outside this page (an import or restore in the app itself): look again next time. */
  function forgetIndex() { cachedIndex = null; overviewRows = null; statsMemo = null; countsMemo = null; gen++; }
  function checkDuplicates(refs) {
    if (!cachedIndex || cachedAt !== changeSeq) { cachedIndex = loadIndex(); cachedAt = changeSeq; }
    var index = cachedIndex;
    return refs.map(function (r) { return findDuplicate(index, r); });
  }

  /**
   * Add references. Ones already in the library are merged into the existing record (gaps filled, nothing overwritten).
   * items: [{ ref, extra }] or plain refs. Everything is written in one transaction.
   * Returns { added: [ids], merged: [ids], unchanged: [ids], ids: [id per input item] }.
   */
  function importRefs(items, keepBuried) {
    // a paper you bring in again is no longer one you deleted
    if (!keepBuried) unbury(items.map(function (item) { return item && item.ref ? item.ref : item; }));
    var index = loadIndex();
    var pending = [];          // new records, in order
    var updates = {};          // existing id -> merged record
    var slots = [];            // per input: { pending: i } or { id: n }
    var NEG = -1;
    items.forEach(function (item) {
      var ref = item && item.ref ? item.ref : item;
      var extra = item && item.ref ? (item.extra || {}) : {};
      var dup = findDuplicate(index, ref);
      if (dup === null) {
        var slot = pending.length;
        pending.push({ ref: ref, extra: extra });
        indexAddRef(index, NEG - slot, ref);
        slots.push({ pending: slot });
        return;
      }
      if (dup < 0) {
        var p = pending[NEG - dup];
        p.ref = isPre(p.ref) !== isPre(ref) ? mergeVersions(p.ref, ref) : M.mergeRefs(p.ref, ref).ref;
        if (!p.extra.pdf && extra.pdf) { p.extra.pdf = extra.pdf; p.extra.pdfName = extra.pdfName; p.extra.pdfSize = extra.pdfSize; }
        slots.push({ pending: NEG - dup, repeat: true });
        return;
      }
      var base = has(updates, dup) ? updates[dup] : { ref: get(dup), changed: false, pdf: null };
      if (!base.ref) { slots.push({ id: dup }); return; }
      if (isPre(base.ref) !== isPre(ref)) {
        var joined = mergeVersions(base.ref, ref);
        if (JSON.stringify(joined) !== JSON.stringify(base.ref)) base.changed = true;
        base.ref = joined;
      } else {
        var m = M.mergeRefs(base.ref, ref);
        base.ref = m.ref;
        if (m.changed.length) base.changed = true;
      }
      if (!base.ref.pdf && !base.pdf && extra.pdf) base.pdf = { file: extra.pdf, name: extra.pdfName || '', size: extra.pdfSize || 0 };
      var want = priorityOf(extra.priority !== undefined ? extra.priority : (extra.starred ? 3 : 0));
      if (want > (base.ref.priority || 0) && want > (base.star || 0)) { base.star = want; }
      updates[dup] = base;
      slots.push({ id: dup });
    });

    var stmts = [], k;
    pending.forEach(function (p) { stmts.push(insertStatement(p.ref, p.extra)); });
    var merged = [], unchanged = [];
    for (k in updates) {
      if (!has(updates, k)) continue;
      var u = updates[k], id = Number(k), touched = false;
      if (u.changed) { stmts.push(updateStatement(id, u.ref)); touched = true; }
      if (u.pdf) {
        stmts.push({ sql: 'UPDATE refs SET pdf = ?, pdf_name = ?, pdf_size = ?, modified = ? WHERE id = ?', args: [u.pdf.file, u.pdf.name, u.pdf.size, Date.now(), id] });
        touched = true;
      }
      if (u.star) { stmts.push({ sql: 'UPDATE refs SET starred = ? WHERE id = ?', args: [u.star, id] }); touched = true; }
      if (touched) merged.push(id); else unchanged.push(id);
    }
    var results = batch(stmts);
    var added = pending.map(function (p, i) { return Number(results[i].lastId); });
    var ids = slots.map(function (s) { return has(s, 'pending') ? added[s.pending] : s.id; });
    return { added: added, merged: merged, unchanged: unchanged, ids: ids };
  }

  // ---------------------------------------------------------------- settings

  // the settings, read once into memory: the screens ask for them hundreds of times while drawing, and on the phone every
  // database call crosses from the page to Java and back. Only this file writes them (setMeta), so the copy stays true;
  // init reads them afresh (after a restore, or a new database).
  var metaMemo = null;
  function getMeta(k, fallback) {
    if (!metaMemo) {
      metaMemo = Object.create(null);
      query('SELECT k, v FROM meta').forEach(function (r) { metaMemo[r.k] = r.v; });
    }
    var v = metaMemo[k];
    return v === undefined || v === null ? fallback : v;
  }

  function setMeta(k, v) {
    // the same value again (screens write some settings on every draw, such as the label colours): nothing to do, and
    // nothing counts as changed (which would make every screen work out its papers again, and a backup be made)
    if (getMeta(k, null) === String(v)) return;
    exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', [k, String(v)]);
    if (metaMemo) metaMemo[k] = String(v);
    // a setting that is backed up: a backup is due (changedAt). The papers' caches (counted by changeSeq) are worked out
    // again only for the keywords without papers, which the keyword counts list; colours, groups, Concepts and the
    // like are not part of them
    if (BACKUP_META.indexOf(k) >= 0 || FOLLOW_META.indexOf(k) >= 0) { changedAt = Date.now(); settingsSeq++; if (k === 'spare_tags') changeSeq++; }
  }

  // ---------------------------------------------------------------- the full backup: library, what you read, settings

  // settings that travel with the backup (not the device's own state: what was seen, the network session, models)
  // the switches on each author or journal you read: kept in the backup through follows, so a change to them is a change too
  var FOLLOW_META = ['read_all', 'global_off', 'notify_off'];
  var BACKUP_META = ['label_colours', 'spare_tags', 'sort', 'unpaywall_email', 'journal_groups', 'author_groups', 'gemini_auto', 'ai_base_custom', 'msgs_deleted', 'threads_cleared', 'concepts', 'deleted_keys', 'keyword_changes', 'library_picks', 'keyword_aliases'];

  // the library's own state besides papers and what you read (a library of another account starts without them)
  var LIBRARY_STATE = ['public_shares', 'public_hidden', 'public_low', 'public_low_refs', 'feed_updates', 'shares_seen', 'people_seen', 'records', 'preprint_names',
    'account_backup_at', 'account_backup_server_at', 'reading_net_state', 'public_network'];
  /** Empties the library: papers, what you read, its Public library and its settings (the device's own stay). */
  function wipeLibrary() {
    var keys = BACKUP_META.concat(FOLLOW_META, LIBRARY_STATE);
    batch([{ sql: 'DELETE FROM refs', args: [] }, { sql: 'DELETE FROM feed', args: [] }, { sql: 'DELETE FROM follows', args: [] },
      { sql: 'DELETE FROM meta WHERE k IN (' + keys.map(function () { return '?'; }).join(', ') + ')', args: keys }]);
    metaMemo = null;
    changedAt = Date.now(); changeSeq++; settingsSeq++;
  }

  /** Everything worth keeping, as one JSON text: papers (with tags and notes), what you read with its keywords, settings. */
  // ---- incremental backups: each paper's JSON is kept from the last backup and made again only when the paper changed.
  // A paper's change key: modified, plus the columns some writes change without touching modified (keywords renamed
  // everywhere, notices, the PDF, priority, a journal name cleaned). Reading these is light: no abstract or authors.
  var backupCache = {}, backupStats = { made: 0, kept: 0 };
  var BACKUP_KEY_COLS = 'id, modified, starred, pdf, pdf_name, pdf_size, tags, notices, checked, journal';
  function backupKey(row) {
    return [row.modified, row.starred, row.pdf, row.pdf_name, row.pdf_size, row.tags, row.notices, row.checked, row.journal].join('\u0001');
  }
  /** Every paper as a JSON array (the same as JSON.stringify(all({}))), re-made only for the papers that changed. */
  function backupRefsJson() {
    var rows = [], last = 0, chunk;
    do {
      chunk = query('SELECT ' + BACKUP_KEY_COLS + ' FROM refs WHERE id > ? ORDER BY id LIMIT 5000', [last]);
      for (var i = 0; i < chunk.length; i++) { rows.push(chunk[i]); last = Number(chunk[i].id); }
    } while (chunk.length === 5000);
    var keys = {}, need = [], fresh = {};
    rows.forEach(function (r) {
      var id = Number(r.id), k = backupKey(r);
      keys[id] = k;
      var c = backupCache[id];
      if (c && c.key === k) fresh[id] = c; else need.push(id);
    });
    for (var j = 0; j < need.length; j += 400) {
      var ids = need.slice(j, j + 400);
      query('SELECT ' + recordCols() + ' FROM refs WHERE id IN (' + ids.map(function () { return '?'; }).join(',') + ')', ids).forEach(function (row) {
        var id = Number(row.id);
        fresh[id] = { key: keys[id], json: JSON.stringify(rowToRef(row)) };
      });
    }
    backupCache = fresh;   // papers deleted since are dropped with the old cache
    backupStats = { made: need.length, kept: rows.length - need.length };
    return '[' + rows.map(function (r) { var c = fresh[Number(r.id)]; return c ? c.json : 'null'; }).filter(function (x) { return x !== 'null'; }).join(',') + ']';
  }

  function fullBackup() {
    var meta = {};
    BACKUP_META.forEach(function (k) { var v = getMeta(k, null); if (v !== null && v !== '') meta[k] = v; });
    var REFS = '"\\u0000refs\\u0000"';   // the placeholder as JSON.stringify writes it
    return JSON.stringify({
      app: 'tesseract', format: 2, exported: Date.now(),
      refs: '\u0000refs\u0000',
      follows: follows().map(function (f) {
        var o = { kind: f.kind, label: f.label, oa: f.oa, keywords: f.keywords };
        if (readsAll(f.id)) o.readAll = true;
        var op = followOptions(f.id);
        if (!op.global) o.globalOff = true;
        if (!op.notify) o.notifyOff = true;
        return o;
      }),
      meta: meta
    }).replace(REFS, function () { return backupRefsJson(); });
  }

  /** Brings a full backup in: papers added or merged, what you read added, settings filled where empty here. */
  function restoreFull(jsonText, present) {
    var data = JSON.parse(jsonText);
    // papers deleted here or on the device that saved this copy stay deleted (unless added again after the deletion)
    var buried = gone(), theirs = {};
    try { theirs = data.meta && data.meta.deleted_keys ? JSON.parse(data.meta.deleted_keys) : {}; } catch (e) { theirs = {}; }
    Object.keys(theirs || {}).forEach(function (k) { if (!has(buried, k) || buried[k] < theirs[k]) buried[k] = Number(theirs[k]) || 0; });
    setGone(buried);
    // keywords renamed, merged or deleted on either device stay so: the later change of each wins
    var mine = keywordChanges(), their = {}, fresh = {};
    try { their = data.meta && data.meta.keyword_changes ? JSON.parse(data.meta.keyword_changes) : {}; } catch (e) { their = {}; }
    Object.keys(their || {}).forEach(function (k) {
      var c = their[k];
      if (c && (!has(mine, k) || Number(mine[k].at) < Number(c.at))) { mine[k] = { to: String(c.to || ''), at: Number(c.at) || 0 }; fresh[k] = mine[k]; }
    });
    setMeta('keyword_changes', JSON.stringify(mine));
    function mapTags(tags, modified) {
      var out = [];
      (tags || []).forEach(function (t) {
        var k = U.fold(t), c = has(mine, k) ? mine[k] : null;
        var x = c && !(Number(modified) > Number(c.at)) ? c.to : t;
        if (x && !out.some(function (y) { return U.fold(y) === U.fold(x); })) out.push(x);
      });
      return out;
    }
    if (Array.isArray(data.refs)) {
      data.refs = data.refs.filter(function (raw) {
        var k = raw ? goneKey(M.normalizeRef(raw)) : '';
        return !(k && has(buried, k) && !(Number(raw.added) > buried[k]));
      });
      data.refs.forEach(function (raw) { if (raw && Array.isArray(raw.tags)) raw.tags = mapTags(raw.tags, raw.modified); });
      jsonText = JSON.stringify(data);
    }
    // what the other device renamed or deleted, done here too
    Object.keys(fresh).forEach(function (k) { retag([k], fresh[k].to, { nolog: true }); });
    var res = restoreBackup(jsonText, {}, present, true);
    var follows0 = 0;
    (Array.isArray(data.follows) ? data.follows : []).forEach(function (f) {
      if (!f || !f.label || (f.kind !== 'author' && f.kind !== 'journal' && f.kind !== 'search')) return;
      var had = findFollow(f.kind, String(f.label), String(f.oa || '')) !== null;
      var id = addFollow({ kind: f.kind, label: String(f.label), oa: String(f.oa || ''), keywords: Array.isArray(f.keywords) ? f.keywords : [], notify: true });
      if (!had) {
        follows0++;
        if (f.readAll && f.kind === 'author') setReadsAll(id, true);
        if (f.globalOff) setListed('global_off', id, true);
        if (f.notifyOff) setListed('notify_off', id, true);
      }
    });
    var meta = data.meta && typeof data.meta === 'object' ? data.meta : {};
    Object.keys(meta).forEach(function (k) {
      if (k !== 'deleted_keys' && k !== 'keyword_changes' && BACKUP_META.indexOf(k) >= 0 && !getMeta(k, '')) setMeta(k, meta[k]);
    });
    res.follows = follows0;
    return res;
  }

  /**
   * A Tesseract profile: what you read with its logic, Concepts, keyword groups, settings and every record (tags and
   * notes), without PDFs (no PDF names either). Opened again with Import Tesseract profile.
   */
  function profileExport() {
    var data = JSON.parse(fullBackup());
    data.kind = 'profile';
    (data.refs || []).forEach(function (r) { delete r.pdf; delete r.pdfName; delete r.pdfSize; });
    return JSON.stringify(data);
  }

  function lastChange() { return changedAt; }

  // ---------------------------------------------------------------- backup

  function buildBackup() {
    return JSON.stringify({ app: 'tesseract', format: 1, exported: Date.now(), refs: all({}) });
  }

  /**
   * Merge a backup into the library. renamed maps PDF file names in the backup to the names they were stored under;
   * present lists the PDF files that actually exist after extraction.
   */
  function restoreBackup(jsonText, renamed, present, keepBuried) {
    var data = JSON.parse(jsonText);
    var list = data && Array.isArray(data.refs) ? data.refs : null;
    if (!list) throw new Error('This file is not a Tesseract backup.');
    renamed = renamed || {};
    var have = {};
    (present || []).forEach(function (f) { have[f] = true; });
    var items = [];
    list.forEach(function (raw) {
      var ref = M.normalizeRef(raw);
      if (M.isEmptyRef(ref)) return;
      var file = raw.pdf ? (has(renamed, raw.pdf) ? renamed[raw.pdf] : raw.pdf) : '';
      if (file && present && !has(have, file)) file = '';
      items.push({ ref: ref, extra: {
        priority: raw.priority !== undefined ? priorityOf(raw.priority) : (raw.starred ? 3 : 0), pdf: file, pdfName: file ? (raw.pdfName || '') : '', pdfSize: file ? (Number(raw.pdfSize) || 0) : 0,
        added: Number(raw.added) || 0, modified: Number(raw.modified) || 0
      } });
    });
    return importRefs(items, keepBuried);
  }

  /** PDF files on disk that no record points to. */
  function unreferencedFiles(files) {
    var used = {};
    query("SELECT pdf FROM refs WHERE pdf <> ''").forEach(function (r) { used[r.pdf] = true; });
    return files.filter(function (f) { return !has(used, f.name); });
  }

  /** Records whose PDF file is not on the phone (say, a library brought back after reinstalling) lose the PDF link. */
  function forgetMissingPdfs(files) {
    var have = {};
    files.forEach(function (f) { have[f.name] = true; });
    var gone = query("SELECT id, pdf FROM refs WHERE pdf <> ''").filter(function (r) { return !has(have, r.pdf); });
    gone.forEach(function (r) { exec("UPDATE refs SET pdf = '', pdf_name = '', pdf_size = 0 WHERE id = ?", [Number(r.id)]); });
    return gone.length;
  }

  return { readingRefs: readingRefs, findIds: findIds, find: find, forgetMissingPdfs: forgetMissingPdfs, labelled: labelled, tagIndex: tagIndex, rowsFor: rowsFor,
    aliasList: aliasList, aliasMap: aliasMap, mainOf: mainOf, aliasesOf: aliasesOf, setAliasList: setAliasList, addAliases: addAliases, removeAlias: removeAlias,
    init: init, insert: insert, update: update, get: get, remove: remove, setStar: setStar, setPriority: setPriority, joinVersions: joinVersions, followOptions: followOptions, setFollowOption: setFollowOption, concepts: concepts, setConcepts: setConcepts, priorityOf: priorityOf, setPdf: setPdf,
    list: list, all: all, stats: stats, wipeLibrary: wipeLibrary, parseQuery: parseQuery, tagCounts: tagCounts, addTag: addTag, retag: retag, browse: browse, UNTAGGED: UNTAGGED,
    setNotices: setNotices, dueForCheck: dueForCheck, withPdfs: withPdfs,
    shelf: shelf, follows: follows, findFollow: findFollow, addFollow: addFollow, removeFollow: removeFollow, setFollowKeywords: setFollowKeywords, forgetIndex: forgetIndex, generation: generation, fullBackup: fullBackup, profileExport: profileExport, restoreFull: restoreFull, lastChange: lastChange, journalGroups: journalGroups, setJournalGroups: setJournalGroups, authorGroups: authorGroups, setAuthorGroups: setAuthorGroups, readsAll: readsAll, setReadsAll: setReadsAll, setFollow: setFollow,
    feedSig: feedSig, feedItems: feedItems, feedUnseen: feedUnseen, setFeedState: setFeedState,
    checkDuplicates: checkDuplicates, importRefs: importRefs, joinVersionPairs: joinVersionPairs, joinTwo: joinTwo, isPreprint: isPre, backupStats: function () { return backupStats; },
    getMeta: getMeta, setMeta: setMeta, buildBackup: buildBackup, restoreBackup: restoreBackup,
    unreferencedFiles: unreferencedFiles, SORT_LABELS: SORT_LABELS
  };
  }

  TESS.makeStore = makeStore;
  TESS.store = makeStore();
})(typeof window !== 'undefined' ? window : global);

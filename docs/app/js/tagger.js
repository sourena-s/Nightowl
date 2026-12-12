/* Tesseract - optional AI help (tag suggestions, summaries) through free AI services, with the owner's own keys. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var U = TESS.util, S = TESS.store;

  var bridge = null, seq = 0, waiting = {};
  var API = 'https://generativelanguage.googleapis.com/v1beta/';
  var DEFAULT_MODEL = 'gemini-flash-latest';   // Google's alias for its current Flash model
  var MAX_TAGS = 20;
  var PER_PAPER = 10;

  /**
   * AI services with a free tier. All but Gemini speak the OpenAI chat-completions format. They are tried in
   * this order; when one fails or is out of quota the next one with a key takes over. Only Gemini reads PDFs.
   */
  var PROVIDERS = [
    { id: 'gemini', name: 'Google Gemini', kind: 'gemini', keyUrl: 'https://aistudio.google.com/apikey', pdf: true },
    // Anthropic's Messages API (not OpenAI-compatible): x-api-key and anthropic-version are set by the bridge for this host
    { id: 'claude', name: 'Anthropic Claude', kind: 'claude', base: 'https://api.anthropic.com/v1/', models: 'https://api.anthropic.com/v1/models?limit=100',
      keyUrl: 'https://console.anthropic.com/settings/keys', fixed: 'claude-opus-5-5', prefer: [/^claude-opus-5-5$/, /^claude-opus/, /^claude-sonnet/] },
    { id: 'groq', name: 'Groq', base: 'https://api.groq.com/openai/v1/', keyUrl: 'https://console.groq.com/keys', prefer: [/gpt-oss-120b/, /llama-3\.3-70b/, /70b/] },
    { id: 'openrouter', name: 'OpenRouter (free models)', base: 'https://openrouter.ai/api/v1/', keyUrl: 'https://openrouter.ai/settings/keys', only: /:free$/, prefer: [/llama-3\.3-70b.*:free/, /gpt-oss.*:free/, /:free$/] },
    { id: 'mistral', name: 'Mistral', base: 'https://api.mistral.ai/v1/', keyUrl: 'https://console.mistral.ai/api-keys', fixed: 'mistral-small-latest' },
    { id: 'cerebras', name: 'Cerebras', base: 'https://api.cerebras.ai/v1/', keyUrl: 'https://cloud.cerebras.ai', prefer: [/gpt-oss/, /llama.*70b/, /llama/, /qwen/] },
    { id: 'github', name: 'GitHub Models', base: 'https://models.github.ai/inference/', models: 'https://models.github.ai/catalog/models', keyUrl: 'https://github.com/settings/personal-access-tokens/new', prefer: [/gpt-4\.1-mini/, /gpt-4o-mini/, /gpt-4\.1/] },
    { id: 'custom', name: 'Another OpenAI-compatible service', base: '', keyUrl: '' }
  ];
  var BY_ID = {};
  PROVIDERS.forEach(function (p) { BY_ID[p.id] = p; });

  function init(b) { bridge = b; }

  /** Called by the event loop; returns true if the event answered one of our requests. */
  function onHttpEvent(ev) {
    var w = waiting[ev.id];
    if (!w) return false;
    delete waiting[ev.id];
    root.clearTimeout(w.timer);
    w.done(ev);
    return true;
  }

  function call(method, url, key, body, done) {
    var id = 'g' + (++seq);
    waiting[id] = {
      done: done,
      timer: root.setTimeout(function () {
        if (!waiting[id]) return;
        delete waiting[id];
        done({ status: 0, error: 'timeout' });
      }, 150000)
    };
    if (method === 'POST') bridge.aiPost(id, url, key, body);
    else bridge.aiGet(id, url, key);
  }

  // ---------------------------------------------------------------- settings per service

  function secretName(id) { return id === 'gemini' ? 'gemini_key' : 'ai_key_' + id; }
  function modelName(id) { return id === 'gemini' ? 'gemini_model' : 'ai_model_' + id; }

  function keyOf(id) {
    try { return JSON.parse(bridge.secretGet(secretName(id))).value || ''; } catch (e) { return ''; }
  }

  function baseOf(p) {
    if (p.id !== 'custom') return p.base || '';
    var b = S.getMeta('ai_base_custom', '').trim();
    return b && !/\/$/.test(b) ? b + '/' : b;
  }

  function provider(id) {
    var p = BY_ID[id];
    return { id: id, name: p.name, key: keyOf(id), model: S.getMeta(modelName(id), '') || (id === 'gemini' ? DEFAULT_MODEL : (p.fixed || '')),
      base: baseOf(p), keyUrl: p.keyUrl, pdf: !!p.pdf, def: p };
  }

  /** Services ready to use (a key, and an address), in the order they are tried. */
  function chain() {
    return PROVIDERS.map(function (p) { return provider(p.id); }).filter(function (p) { return p.key && (p.id === 'gemini' || p.base); });
  }

  /**
   * The services asked together (meta ai_pick, ",gemini,groq,"; every ready one when not set) and the one that
   * revises their answers into the final one (meta ai_reviser; the first picked when not set).
   */
  function picked() {
    var ready = chain(), set = S.getMeta('ai_pick', '');
    if (!set) return ready;
    var on = ready.filter(function (p) { return set.indexOf(',' + p.id + ',') >= 0; });
    return on.length ? on : ready;
  }
  function setPicked(ids) { S.setMeta('ai_pick', ids.length ? ',' + ids.join(',') + ',' : ''); }
  function reviser() {
    var list = picked(), id = S.getMeta('ai_reviser', '');
    return list.filter(function (p) { return p.id === id; })[0] || list[0] || null;
  }
  function setReviser(id) { S.setMeta('ai_reviser', id || ''); }

  function settings() {
    var first = chain()[0] || provider('gemini');
    return { key: first.key, model: first.model, provider: first.name, auto: S.getMeta('gemini_auto', '1') === '1' };
  }

  function configured() { return chain().length > 0; }

  /** values: { provider, key, model, base, auto }; provider defaults to Gemini. */
  function save(values) {
    var id = values.provider || 'gemini';
    if (values.key !== undefined) bridge.secretSet(secretName(id), String(values.key).trim());
    if (values.model !== undefined) S.setMeta(modelName(id), String(values.model).trim());
    if (values.base !== undefined && id === 'custom') S.setMeta('ai_base_custom', String(values.base).trim());
    if (values.auto !== undefined) S.setMeta('gemini_auto', values.auto ? '1' : '0');
  }

  // ---------------------------------------------------------------- prompt and answer

  function clip(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + ' [...]' : s;
  }

  /** The instructions for keywords; the owner can change them (AI services), the paper and the list are added. */
  var KEYWORD_PROMPT = [
    'You choose keywords for scientific papers for one researcher\'s personal reference library.',
    '',
    'Give ' + PER_PAPER + ' keywords for the paper below.',
    '- Reuse keywords from "Keywords already used in this library" wherever they fit the paper; copy those exactly as written.',
    '- At least 5 of the ' + PER_PAPER + ' must be new keywords that are not in that list yet.',
    '- Cover the disease or condition studied (its type and, where it matters, its subtype), the methods (study design, techniques, ' +
      'analyses, models or organisms), and the main topic and findings.',
    '- Use British English spelling (tumour, ageing, haemorrhage, behaviour, organisation).',
    '- A keyword is 1 to 3 words, starting with a capital letter (Microglia, Sleep deprivation; acronyms as written: MRI, mRNA), singular, without punctuation.',
    '- No duplicates and no near-synonyms of each other or of an existing keyword.',
    '- Order the keywords from most to least relevant.',
    '- Answer with a JSON array of strings and nothing else.'
  ].join('\n');
  function keywordPrompt() { try { return S.getMeta('ai_prompt_keywords', '') || KEYWORD_PROMPT; } catch (e) { return KEYWORD_PROMPT; } }
  function setKeywordPrompt(text) { S.setMeta('ai_prompt_keywords', String(text || '').trim() === KEYWORD_PROMPT ? '' : String(text || '').trim()); }

  function buildPrompt(ref, vocabulary, pdfText) {
    var lines = [
      keywordPrompt(),
      '',
      'Keywords already used in this library:',
      vocabulary.length ? vocabulary.join(', ') : '(none yet)',
      '',
      'Paper:',
      'Title: ' + clip(ref.title, 500)
    ];
    if (ref.journal || ref.year) lines.push('Published in: ' + [ref.journal, ref.year || ''].filter(function (x) { return x; }).join(', '));
    if (ref.keywords && ref.keywords.length) lines.push('Keywords from the source: ' + clip(ref.keywords.join('; '), 1200));
    if (ref.abstract) lines.push('Abstract: ' + clip(ref.abstract, 7000));
    else if (pdfText) lines.push('First pages of the PDF: ' + clip(pdfText, 9000));
    return lines.join('\n');
  }

  /** The model's text from a generateContent response body. */
  function extractText(body) {
    var data = JSON.parse(body);
    var cand = data && data.candidates && data.candidates[0];
    var parts = cand && cand.content && cand.content.parts;
    if (!parts) return '';
    return parts.filter(function (p) { return p && typeof p.text === 'string' && !p.thought; }).map(function (p) { return p.text; }).join('');
  }

  /** Tags from the model's answer: a JSON array, tolerated inside a code fence or surrounding prose. */
  function parseTags(text, vocabulary) {
    var raw = String(text || '').trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '');
    var list = null;
    try { list = JSON.parse(raw); } catch (e) { list = null; }
    if (!Array.isArray(list)) {
      if (list && typeof list === 'object') {
        for (var k in list) if (Array.isArray(list[k])) { list = list[k]; break; }
      }
      if (!Array.isArray(list)) {
        var m = /\[[\s\S]*\]/.exec(raw);
        try { list = m ? JSON.parse(m[0]) : null; } catch (e2) { list = null; }
      }
    }
    var plain = !Array.isArray(list);
    // plain text: one per line, or separated by commas or semicolons, or numbered on one line ("1) tau 2) sleep")
    if (plain) list = raw.split(/\n|,|;|\s(?=\d{1,2}[.)]\s)/);
    var canon = {};
    (vocabulary || []).forEach(function (t) { canon[U.fold(t)] = t; });
    var seen = {}, out = [];
    list.forEach(function (item) {
      if (item && typeof item === 'object') item = item.tag || item.name || item.label || '';
      // a list's number or bullet goes (only "1." or "2)" with a space, so 3D imaging and 16S rRNA keep theirs)
      var t = U.cleanLine(String(item === null || item === undefined ? '' : item)).replace(/^[\s"'`*\-\u2022]+/, '').replace(/^\d{1,2}[.)]\s+/, '').replace(/^[\s"'`*\-\u2022]+|[\s"'`.,;:]+$/g, '');
      var key = U.fold(t);
      if (key.length < 2 || t.length > 40 || seen[key] || out.length >= MAX_TAGS) return;
      seen[key] = true;
      out.push(U.capital(Object.prototype.hasOwnProperty.call(canon, key) ? canon[key] : t));
    });
    return out;
  }

  function explain(ev, name) {
    name = name || 'The AI service';
    var detail = '';
    try { var d = JSON.parse(ev.body); detail = String((d.error && (d.error.message || d.error)) || d.message || ''); } catch (e) { detail = ''; }
    if (!ev.status) return name + ' could not be reached. Check the internet connection and try again.';
    if (ev.status === 429) return 'The quota for the ' + name + ' key is used up for now. Free allowances are small and renew daily.';
    if (ev.status === 400 && /api key/i.test(detail)) return name + ' did not accept the API key. Check it in AI services.';
    if (ev.status === 401 || ev.status === 403) return name + ' did not accept the key.' + (detail ? ' It says: ' + clip(detail, 160) : '');
    if (ev.status === 404) return name + ' does not know the model set in AI services.';
    if (ev.status >= 500) return name + ' is not available right now. Try again later.';
    return name + ' answered with an error (' + ev.status + ').' + (detail ? ' ' + clip(detail, 160) : '');
  }

  // ---------------------------------------------------------------- models

  /** Model names a service offers. cb(list) */
  function listModels(p, cb) {
    if (p.id === 'gemini') {
      call('GET', API + 'models?pageSize=200', p.key, '', function (ev) {
        var out = [];
        try {
          (JSON.parse(ev.body).models || []).forEach(function (m) {
            if ((m.supportedGenerationMethods || []).indexOf('generateContent') >= 0) out.push(String(m.name).replace(/^models\//, ''));
          });
        } catch (e) { out = []; }
        cb(out);
      });
      return;
    }
    var url = p.def.models || (p.base + 'models');
    call('GET', url, p.key, '', function (ev) {
      var out = [];
      try {
        var d = JSON.parse(ev.body);
        var list = Array.isArray(d) ? d : (d.data || d.models || []);
        list.forEach(function (m) { var id = typeof m === 'string' ? m : (m.id || m.name); if (id) out.push(String(id)); });
      } catch (e) { out = []; }
      if (p.def.only) out = out.filter(function (m) { return p.def.only.test(m); });
      cb(out);
    });
  }

  function choose(p, models) {
    if (p.id === 'gemini') {
      var best = '', bestVersion = -1;
      models.forEach(function (name) {
        var v = /^gemini-(\d+(?:\.\d+)?)-flash$/.exec(name);
        if (v && parseFloat(v[1]) > bestVersion) { bestVersion = parseFloat(v[1]); best = name; }
      });
      return best;
    }
    var prefer = p.def.prefer || [];
    for (var i = 0; i < prefer.length; i++) {
      for (var j = 0; j < models.length; j++) if (prefer[i].test(models[j])) return models[j];
    }
    return models[0] || '';
  }

  // ---------------------------------------------------------------- one request, then the fallback chain

  function geminiRun(p, job, done, retried) {
    var url = API + 'models/' + encodeURIComponent(p.model) + ':generateContent';
    function after(ev) {
      if (ev.status === 404 && !retried) {
        listModels(p, function (models) {
          var better = choose(p, models);
          if (!better || better === p.model) { done(ev); return; }
          S.setMeta(modelName('gemini'), better);
          p.model = better;
          geminiRun(p, job, done, true);
        });
        return;
      }
      var text = '';
      if (ev.status === 200) { try { text = extractText(ev.body); } catch (e) { text = ''; } }
      done(ev, text);
    }
    if (job.pdfFile) {
      var id = 'g' + (++seq);
      waiting[id] = { done: function (ev) { ev.fromPdf = true; after(ev); }, timer: root.setTimeout(function () {
        if (!waiting[id]) return;
        var w = waiting[id]; delete waiting[id]; w.done({ status: 0, error: 'timeout' });
      }, 150000) };
      var res = {};
      try { res = JSON.parse(bridge.aiPostPdf(id, url, p.key, job.pdfPrompt, job.pdfFile)); } catch (e) { res = { error: 'failed' }; }
      if (!res.error) return;
      root.clearTimeout(waiting[id].timer);
      delete waiting[id];
    }
    if (!job.prompt) { done({ status: -1 }); return; }
    // job.json: the answer as JSON (Gemini's JSON mode); refused (400), asked again without it
    var req = { contents: [{ parts: [{ text: job.prompt }] }] };
    if (job.json && !job.plain) req.generationConfig = { responseMimeType: 'application/json' };
    call('POST', url, p.key, JSON.stringify(req), function (ev) {
      if (ev.status === 400 && job.json && !job.plain) { geminiRun(p, { prompt: job.prompt, json: true, plain: true }, done, retried); return; }
      after(ev);
    });
  }

  /** The Claude models offered first in the model menus (the service's own list is added when the key can read it). */
  var CLAUDE_MODELS = [
    { id: 'claude-opus-5-5', name: 'Opus 5.5 (best overall)' },
    { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5 (faster, cheaper)' },
    { id: 'claude-haiku-5-5', name: 'Haiku 5.5 (fastest, cheapest)' },
    { id: 'claude-fable-5-2', name: 'Fable 5.2 (most capable, priciest)' }
  ];
  // models on which the API, when the chosen model declines a request, hands it to another Claude model in the same call
  var CLAUDE_FALLBACK = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-2|fable-5-1)$/;
  // models that take output_config.effort
  var CLAUDE_EFFORT = /^claude-(opus|sonnet|haiku|fable|mythos)-(5|4-[5-9])/;

  /** The text of a Messages API answer, and why there is none: { text, refused }. */
  function claudeText(body) {
    var d = JSON.parse(body);
    var text = (d.content || []).filter(function (b) { return b && b.type === 'text'; }).map(function (b) { return b.text; }).join('').trim();
    return { text: text, refused: d.stop_reason === 'refusal' };
  }

  function claudeRun(p, job, done) {
    if (!job.prompt) { done({ status: -1 }); return; }
    var model = p.model || 'claude-opus-5-5';
    var req = { model: model, max_tokens: 16000, messages: [{ role: 'user', content: job.prompt }] };
    if (CLAUDE_EFFORT.test(model)) req.output_config = { effort: 'medium' };
    if (CLAUDE_FALLBACK.test(model)) req.fallbacks = 'default';   // the bridge adds the beta header this needs
    call('POST', p.base + 'messages', p.key, JSON.stringify(req), function (ev) {
      if (ev.status !== 200) { done(ev, ''); return; }
      var out = { text: '', refused: false };
      try { out = claudeText(ev.body); } catch (e) { out = { text: '', refused: false }; }
      if (out.refused && !out.text) { done({ status: -2 }, ''); return; }
      done(ev, out.text);
    });
  }

  function openaiRun(p, job, done) {
    if (!job.prompt) { done({ status: -1 }); return; }
    var asJson = !!job.json;
    function go() {
      // job.json: the answer as a JSON object (response_format); a service that refuses it (400) is asked again without
      var req = { model: p.model, messages: [{ role: 'user', content: job.prompt }], temperature: 0.2 };
      if (asJson) req.response_format = { type: 'json_object' };
      var body = JSON.stringify(req);
      call('POST', p.base + 'chat/completions', p.key, body, function (ev) {
        if (ev.status === 400 && asJson) { asJson = false; go(); return; }
        var text = '';
        if (ev.status === 200) {
          try {
            var c = JSON.parse(ev.body).choices[0].message;
            text = String(c.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
          } catch (e) { text = ''; }
        }
        done(ev, text);
      });
    }
    if (p.model) { go(); return; }
    listModels(p, function (models) {
      p.model = choose(p, models);
      if (!p.model) { done({ status: 404, body: '' }); return; }
      S.setMeta(modelName(p.id), p.model);
      go();
    });
  }

  /**
   * job: { prompt (plain text, may be ''), pdfFile, pdfPrompt }. Tries each ready service in turn.
   * cb(err, text, info) with info = { name, fromPdf }.
   */
  /** One service, once. done(err, text, fromPdf) */
  function runOne(p, job, done) {
    var run = p.id === 'gemini' ? geminiRun : p.id === 'claude' ? claudeRun : openaiRun;
    run(p, p.pdf ? job : { prompt: job.prompt, json: job.json }, function (ev, text) {
      if (ev.status === 200 && text) { done(null, text, !!ev.fromPdf); return; }
      if (ev.status === -1) done({ message: 'There is nothing ' + p.name + ' can read: it does not take PDFs and the reference has no abstract.' });
      else if (ev.status === -2) done({ message: p.name + ' declined this request.' });
      else done({ message: ev.status === 200 ? p.name + ' gave an empty answer.' : explain(ev, p.name) });
    });
  }

  /** The request that turns several draft answers into one. It speaks of drafts, never of where they came from. */
  function revisePrompt(job, drafts) {
    var task = job.prompt || job.pdfPrompt || '';
    return task + '\n\n----\nBelow are ' + drafts.length + ' draft answers to the task above. Check each one against the material in the task, ' +
      'keep what is correct and well supported, add what all of them missed, drop what is wrong, unsupported or repeated, and give one final answer. ' +
      'Follow the format the task asks for exactly, and write nothing else.\n\n' +
      drafts.map(function (d, i) { return 'Draft ' + (i + 1) + ':\n' + clip(d, 6000); }).join('\n\n');
  }

  /**
   * job: { prompt (plain text, may be ''), pdfFile, pdfPrompt, everyone, onProgress }. With one service picked, that
   * one is asked and the other ready ones take over if it fails. With several (or everyone: every ready one), all are
   * asked at once; one then combines their answers into the final one (when only one answered, that answer stands). cb(err, text, info) with
   * info = { name, fromPdf, asked: [names], answered: n }.
   */
  function generate(job, cb) {
    var ready = chain();
    if (!ready.length) { cb({ message: 'No AI service is set up. Add a key in AI services.' }); return; }
    // job.everyone: every ready service at once (organising keywords); job.onProgress(ev) hears how each one is doing:
    // { id, name, state: 'asking' | 'answered' | 'failed' | 'combining' | 'combined', message }
    var list = job.everyone ? ready : picked();
    var tell = job.onProgress || function () {};
    if (list.length < 2 || job.single) {
      var order = list.concat(ready.filter(function (p) { return list.indexOf(p) < 0 && list.every(function (q) { return q.id !== p.id; }); }));
      var i = 0, last = null;
      (function next() {
        if (i >= order.length) { cb(last || { message: 'No AI service could do this.' }); return; }
        var p = order[i++];
        tell({ id: p.id, name: p.name, state: 'asking' });
        runOne(p, job, function (err, text, fromPdf) {
          if (!err) { tell({ id: p.id, name: p.name, state: 'answered' }); cb(null, text, { name: p.name, fromPdf: fromPdf, asked: [p.name], answered: 1 }); return; }
          tell({ id: p.id, name: p.name, state: 'failed', message: err.message });
          last = err;
          next();
        });
      })();
      return;
    }
    var left = list.length, answers = [], errors = [];
    list.forEach(function (p) {
      tell({ id: p.id, name: p.name, state: 'asking' });
      runOne(p, job, function (err, text, fromPdf) {
        if (err) { errors.push(err); tell({ id: p.id, name: p.name, state: 'failed', message: err.message }); }
        else { answers.push({ p: p, text: text, fromPdf: fromPdf }); tell({ id: p.id, name: p.name, state: 'answered' }); }
        if (--left) return;
        var names = list.map(function (q) { return q.name; });
        if (!answers.length) { cb(errors[0] || { message: 'No AI service could do this.' }); return; }
        if (answers.length === 1) { cb(null, answers[0].text, { name: answers[0].p.name, fromPdf: answers[0].fromPdf, asked: names, answered: 1 }); return; }
        // one service combines the answers: everyone's: in order of priority (Gemini, Claude, Groq, OpenRouter,
        // Mistral, Cerebras, GitHub Models, another), each next one if the one before fails; else the reviser chosen
        var order = job.everyone ? ready.slice() : [reviser() || answers[0].p].concat(ready);
        var seen = {}, k = 0, prompt = revisePrompt(job, answers.map(function (a) { return a.text; }));
        order = order.filter(function (q) { if (seen[q.id]) return false; seen[q.id] = true; return true; });
        (function combine() {
          // none could combine: the first answer stands
          if (k >= order.length) { cb(null, answers[0].text, { name: answers[0].p.name, fromPdf: answers[0].fromPdf, asked: names, answered: answers.length, unrevised: true }); return; }
          var rev = order[k++];
          tell({ id: rev.id, name: rev.name, state: 'combining' });
          runOne(rev, { prompt: prompt, json: job.json }, function (e2, text) {
            if (e2) { tell({ id: rev.id, name: rev.name, state: 'failed', message: e2.message, combining: true }); combine(); return; }
            tell({ id: rev.id, name: rev.name, state: 'combined' });
            cb(null, text, { name: answers.map(function (a) { return a.p.name; }).join(', ') + ', combined by ' + rev.name, fromPdf: answers.some(function (a) { return a.fromPdf; }),
              asked: names, answered: answers.length, reviser: rev.name });
          });
        })();
      });
    });
  }

  /**
   * Ask for tags for one reference. cb(err, tags, vocabulary): err is { message }.
   * Sends title, journal, year, source keywords, abstract (or, without one, the first pages of the PDF) and the tag list. Never notes.
   */
  function suggest(ref, cb) {
    var vocabulary = S.tagCounts().map(function (t) { return t.tag; }).slice(0, 200);
    var pdfText = '';
    if ((!ref.abstract || ref.abstract.length < 200) && ref.pdf) {
      try { pdfText = JSON.parse(bridge.pdfText(ref.pdf)).text || ''; } catch (e) { pdfText = ''; }
    }
    generate({ prompt: buildPrompt(ref, vocabulary, pdfText) }, function (err, text) {
      if (err) { cb(err); return; }
      var tags = [];
      try { tags = parseTags(text, vocabulary); } catch (e) { tags = []; }
      if (!tags.length) { cb({ message: 'The AI answered, but not with keywords. Try again.' }); return; }
      cb(null, tags, vocabulary);
    });
  }

  /**
   * Which of the library's keywords and Concepts fit one paper, from those names alone (a Concept by its name, not its
   * keywords). Every ready service is asked at once, and one combines their answers. Nothing new is made up: only
   * names on the lists come back. cb(err, { keywords: [name], concepts: [name] }); onProgress as for generate.
   */
  function matchLabels(ref, keywords, concepts, onProgress, cb) {
    var pdfText = '';
    if ((!ref.abstract || ref.abstract.length < 200) && ref.pdf && bridge.pdfText) {
      try { pdfText = JSON.parse(bridge.pdfText(ref.pdf)).text || ''; } catch (e) { pdfText = ''; }
    }
    var lines = [
      'Below are a scientific paper, a list of keywords and a list of Concepts (broader topics, each named once). ' +
      'Choose every keyword and every Concept from the lists that clearly fits this paper. Use only names from the lists, written exactly as listed; ' +
      'add nothing new. Answer with JSON only, in this form: {"keywords": ["..."], "concepts": ["..."]}. Use empty lists when nothing fits.',
      '',
      'Keywords: ' + (keywords.length ? keywords.join('; ') : '(none)'),
      'Concepts: ' + (concepts.length ? concepts.join('; ') : '(none)'),
      '',
      'Paper:',
      'Title: ' + clip(ref.title || '', 500)
    ];
    if (ref.journal || ref.year) lines.push('Published in: ' + [ref.journal, ref.year || ''].filter(function (x) { return x; }).join(', '));
    if (ref.keywords && ref.keywords.length) lines.push('Keywords from the source: ' + clip(ref.keywords.join('; '), 1200));
    if (ref.abstract) lines.push('Abstract: ' + clip(ref.abstract, 7000));
    else if (pdfText) lines.push('First pages of the PDF: ' + clip(pdfText, 9000));
    generate({ prompt: lines.join('\n'), everyone: true, json: true, onProgress: onProgress }, function (err, text) {
      if (err) { cb(err); return; }
      var raw = String(text || '').trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, ''), data = null;
      try { data = JSON.parse(raw); } catch (e) { var m = /\{[\s\S]*\}/.exec(raw); try { data = m ? JSON.parse(m[0]) : null; } catch (e2) { data = null; } }
      if (!data || typeof data !== 'object') { cb({ message: 'The AI answered, but not with keywords.' }); return; }
      function pick(list, from) {
        var canon = {};
        from.forEach(function (t) { canon[U.fold(t)] = t; });
        var out = [];
        (Array.isArray(list) ? list : []).forEach(function (x) { var c = canon[U.fold(String(x || '').replace(/^@/, '').trim())]; if (c && out.indexOf(c) < 0) out.push(c); });
        return out;
      }
      cb(null, { keywords: pick(data.keywords, keywords), concepts: pick(data.concepts, concepts) });
    });
  }

  // ---------------------------------------------------------------- summaries

  var SUMMARY_PROMPT = 'Summarise this scientific paper for a researcher in the field, in about 150 words of plain text ' +
    '(no headings, no markdown): the question, the approach, the main findings with key numbers, and the most important limitation. ' +
    'Then, after a blank line, end with exactly these six bullet points, each one line starting with "- " and the label shown:\n' +
    '- Sample size: \n' +
    '- Effect size range: \n' +
    '- Multiple comparisons correctly applied: (yes, no or unclear, with the correction used, if any)\n' +
    '- Main methods: \n' +
    '- Closest related work and its method: (the closest earlier work the paper itself cites or compares with, and how that work did it)\n' +
    '- Main conclusion: \n' +
    'Take everything from the paper text only. Where the paper does not say, write "not stated". Do not add anything the paper does not say.';

  /** cb(err, text, info) with info.from 'pdf' | 'pages' and info.name of the service. Only ever from the PDF. */
  function summarize(ref, cb) {
    var pages = '';
    if (ref.pdf) { try { pages = JSON.parse(bridge.pdfText(ref.pdf)).text || ''; } catch (e) { pages = ''; } }
    var prompt = '', from = '';
    if (pages.length > 800) { prompt = SUMMARY_PROMPT + '\n\nThe first pages of the paper:\n' + clip(pages, 30000); from = 'pages'; }
    // Summaries come from the paper itself, never from its abstract.
    if (!ref.pdf) { cb({ message: 'Summaries are made from the PDF. Attach the PDF to this reference first.' }); return; }
    generate({ prompt: prompt, pdfFile: ref.pdf || '', pdfPrompt: SUMMARY_PROMPT }, function (err, text, info) {
      if (err) { cb(err); return; }
      cb(null, text.replace(/^\s*[\u2022*]\s+/gm, '- ').replace(/\*\*?|^#+\s*/gm, '').trim(), { from: info.fromPdf ? 'pdf' : from, name: info.name });
    });
  }

  TESS.tagger = { ask: function (p, prompt, done) { runOne(p, { prompt: prompt }, done); }, CLAUDE_MODELS: CLAUDE_MODELS, claudeText: claudeText, summarize: summarize, generate: generate, PROVIDERS: PROVIDERS, provider: provider, chain: chain, listModels: listModels, choose: choose,
    init: init, onHttpEvent: onHttpEvent, settings: settings, configured: configured, save: save, suggest: suggest, matchLabels: matchLabels,
    buildPrompt: buildPrompt, parseTags: parseTags, extractText: extractText, explain: explain, DEFAULT_MODEL: DEFAULT_MODEL,
    picked: picked, setPicked: setPicked, reviser: reviser, setReviser: setReviser, revisePrompt: revisePrompt,
    keywordPrompt: keywordPrompt, setKeywordPrompt: setKeywordPrompt, KEYWORD_PROMPT: KEYWORD_PROMPT, PER_PAPER: PER_PAPER
  };
})(typeof window !== 'undefined' ? window : global);

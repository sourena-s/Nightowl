/* Nightowl - optional AI help (tag suggestions, summaries) through free AI services, with the owner's own keys. */
(function (root) {
  'use strict';
  var OWL = root.OWL = root.OWL || {};
  var U = OWL.util, S = OWL.store;

  var bridge = null, seq = 0, waiting = {};
  var API = 'https://generativelanguage.googleapis.com/v1beta/';
  var DEFAULT_MODEL = 'gemini-flash-latest';   // Google's alias for its current Flash model
  var MAX_TAGS = 20;

  /**
   * AI services with a free tier. All but Gemini speak the OpenAI chat-completions format. They are tried in
   * this order; when one fails or is out of quota the next one with a key takes over. Only Gemini reads PDFs.
   */
  var PROVIDERS = [
    { id: 'gemini', name: 'Google Gemini', kind: 'gemini', keyUrl: 'https://aistudio.google.com/apikey', pdf: true },
    { id: 'groq', name: 'Groq', base: 'https://api.groq.com/openai/v1/', keyUrl: 'https://console.groq.com/keys', prefer: [/gpt-oss-120b/, /llama-3\.3-70b/, /70b/] },
    { id: 'openrouter', name: 'OpenRouter (free models)', base: 'https://openrouter.ai/api/v1/', keyUrl: 'https://openrouter.ai/settings/keys', only: /:free$/, prefer: [/llama-3\.3-70b.*:free/, /gpt-oss.*:free/, /:free$/] },
    { id: 'mistral', name: 'Mistral', base: 'https://api.mistral.ai/v1/', keyUrl: 'https://console.mistral.ai/api-keys', fixed: 'mistral-small-latest' },
    { id: 'cerebras', name: 'Cerebras', base: 'https://api.cerebras.ai/v1/', keyUrl: 'https://cloud.cerebras.ai', prefer: [/gpt-oss/, /llama.*70b/, /llama/, /qwen/] },
    { id: 'github', name: 'GitHub Models', base: 'https://models.github.ai/inference/', models: 'https://models.github.ai/catalog/models', keyUrl: 'https://github.com/settings/personal-access-tokens/new', prefer: [/gpt-4\.1-mini/, /gpt-4o-mini/, /gpt-4\.1/] },
    { id: 'custom', name: 'Another OpenAI-compatible service', base: '', keyUrl: '' }
  ];
  // Gemma on the phone itself (LocalAi.java): no key, a downloaded model; tried first or last (meta local_order)
  var LOCAL = { id: 'local', name: 'On this phone (Gemma or Qwen)', kind: 'local' };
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
      }, 90000)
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

  /** The phone's models: [{ id, name, size, bytes, ramGb, note, page, downloaded, partial, downloading }] plus totals. */
  function localStatus() {
    try {
      var st = JSON.parse(bridge.localAiStatus());
      return st && st.models ? st : { models: [], supported: false };
    } catch (e) {
      return { models: [], supported: false };
    }
  }

  function localModel() {
    var id = S.getMeta('local_model', '');
    var m = localStatus().models.filter(function (x) { return x.id === id && x.downloaded; })[0];
    return m || null;
  }

  function provider(id) {
    if (id === 'local') {
      var m = localModel();
      return { id: 'local', name: m ? m.name + ' on this phone' : LOCAL.name, key: m ? m.id : '', model: m ? m.id : '', base: '', pdf: false, def: LOCAL, local: true };
    }
    var p = BY_ID[id];
    return { id: id, name: p.name, key: keyOf(id), model: S.getMeta(modelName(id), '') || (id === 'gemini' ? DEFAULT_MODEL : (p.fixed || '')),
      base: baseOf(p), keyUrl: p.keyUrl, pdf: !!p.pdf, def: p };
  }

  /** Services ready to use, in the order they are tried. */
  function chain() {
    var online = PROVIDERS.map(function (p) { return provider(p.id); }).filter(function (p) { return p.key && (p.id === 'gemini' || p.base); });
    var local = provider('local');
    if (!local.key) return online;
    return S.getMeta('local_order', 'first') === 'last' ? online.concat([local]) : [local].concat(online);
  }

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

  function buildPrompt(ref, vocabulary, pdfText) {
    var lines = [
      'You choose keywords for scientific papers for one researcher\'s personal reference library.',
      '',
      'Suggest up to ' + MAX_TAGS + ' keywords for the paper below.',
      '- First reuse keywords from "Keywords already used in this library" wherever they fit the paper. Copy those exactly as written.',
      '- Then add new keywords only for important topics, methods, organisms, diseases, data types or concepts that the existing keywords do not cover.',
      '- A keyword is 1 to 3 words, lower case unless it is an acronym or a proper name, singular, without punctuation.',
      '- No duplicates and no near-synonyms of each other or of an existing keyword.',
      '- Order the keywords from most to least relevant.',
      '- Answer with a JSON array of strings and nothing else.',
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
    if (!Array.isArray(list)) list = raw.split(/\n|,/);
    var canon = {};
    (vocabulary || []).forEach(function (t) { canon[U.fold(t)] = t; });
    var seen = {}, out = [];
    list.forEach(function (item) {
      if (item && typeof item === 'object') item = item.tag || item.name || item.label || '';
      var t = U.cleanLine(String(item === null || item === undefined ? '' : item)).replace(/^[\s"'`*\-\u2022\d.)]+|[\s"'`.,;:]+$/g, '');
      var key = U.fold(t);
      if (key.length < 2 || t.length > 40 || seen[key] || out.length >= MAX_TAGS) return;
      seen[key] = true;
      out.push(Object.prototype.hasOwnProperty.call(canon, key) ? canon[key] : t);
    });
    return out;
  }

  function explain(ev, name) {
    name = name || 'The AI service';
    var detail = '';
    try { var d = JSON.parse(ev.body); detail = String((d.error && (d.error.message || d.error)) || d.message || ''); } catch (e) { detail = ''; }
    if (!ev.status) return name + ' could not be reached. Check the internet connection and try again.';
    if (ev.status === 429) return 'The quota for the ' + name + ' key is used up for now. Free allowances are small and renew daily.';
    if (ev.status === 400 && /api key/i.test(detail)) return name + ' did not accept the API key. Check it in Library tools, AI.';
    if (ev.status === 401 || ev.status === 403) return name + ' did not accept the key.' + (detail ? ' It says: ' + clip(detail, 160) : '');
    if (ev.status === 404) return name + ' does not know the model set in Library tools, AI.';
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
    call('POST', url, p.key, JSON.stringify({ contents: [{ parts: [{ text: job.prompt }] }] }), after);
  }

  function openaiRun(p, job, done) {
    if (!job.prompt) { done({ status: -1 }); return; }
    function go() {
      var body = JSON.stringify({ model: p.model, messages: [{ role: 'user', content: job.prompt }], temperature: 0.2 });
      call('POST', p.base + 'chat/completions', p.key, body, function (ev) {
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
  var localWaiting = {}, localSeq = 0, localListeners = [];

  /** "localai" events: answers to runs, and download progress for whoever listens (the settings screen). */
  function onLocalEvent(ev) {
    if (ev.kind === 'result') {
      var w = localWaiting[ev.id];
      if (!w) return;
      delete localWaiting[ev.id];
      clearTimeout(w.timer);
      w.done(ev);
      return;
    }
    localListeners.slice().forEach(function (f) { try { f(ev); } catch (e) { /* a closed screen */ } });
  }

  function onLocal(f) {
    localListeners.push(f);
    return function () { localListeners = localListeners.filter(function (g) { return g !== f; }); };
  }

  /** Small models have a short memory: keep the prompt to about 1,500 tokens. */
  function localRun(p, job, done) {
    if (!job.prompt) { done({ status: -1 }); return; }
    var id = 'l' + (++localSeq);
    localWaiting[id] = {
      done: function (ev) { done({ status: ev.ok ? 200 : 500, body: ev.message || '' }, ev.ok ? String(ev.text || '').trim() : ''); },
      timer: setTimeout(function () {
        if (!localWaiting[id]) return;
        delete localWaiting[id];
        done({ status: 0, body: 'The phone took too long.' });
      }, 240000)
    };
    bridge.localAiRun(id, p.model, clip(job.prompt, 6000));
  }

  function generate(job, cb) {
    var list = chain(), i = 0, last = null;
    if (!list.length) { cb({ message: 'No AI service is set up. Add a key in Library tools, AI.' }); return; }
    (function next() {
      if (i >= list.length) { cb(last || { message: 'No AI service could do this.' }); return; }
      var p = list[i++];
      var run = p.local ? localRun : p.id === 'gemini' ? geminiRun : openaiRun;
      run(p, p.pdf ? job : { prompt: job.prompt }, function (ev, text) {
        if (ev.status === 200 && text) { cb(null, text, { name: p.name, fromPdf: !!ev.fromPdf }); return; }
        if (ev.status === -1) last = last || { message: 'There is nothing this service can read: it does not take PDFs and the reference has no abstract.' };
        else if (p.local) last = { message: ev.status === 200 ? p.name + ' gave an empty answer.' : p.name + ': ' + (ev.body || 'it did not answer.') };
        else last = { message: ev.status === 200 ? p.name + ' gave an empty answer.' : explain(ev, p.name) };
        next();
      });
    })();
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

  OWL.tagger = { summarize: summarize, generate: generate, PROVIDERS: PROVIDERS, provider: provider, chain: chain, listModels: listModels, choose: choose,
    init: init, onHttpEvent: onHttpEvent, settings: settings, configured: configured, save: save, suggest: suggest,
    buildPrompt: buildPrompt, parseTags: parseTags, extractText: extractText, explain: explain, DEFAULT_MODEL: DEFAULT_MODEL,
    localStatus: localStatus, onLocalEvent: onLocalEvent, onLocal: onLocal
  };
})(typeof window !== 'undefined' ? window : global);

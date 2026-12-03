/* Nightowl - optional tag suggestions from Google's Gemini API, using the owner's own API key. */
(function (root) {
  'use strict';
  var OWL = root.OWL = root.OWL || {};
  var U = OWL.util, S = OWL.store;

  var bridge = null, seq = 0, waiting = {};
  var API = 'https://generativelanguage.googleapis.com/v1beta/';
  var DEFAULT_MODEL = 'gemini-flash-latest';   // Google's alias for its current Flash model
  var MAX_TAGS = 20;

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

  function readKey() {
    try { return JSON.parse(bridge.secretGet('gemini_key')).value || ''; } catch (e) { return ''; }
  }

  function settings() {
    return {
      key: readKey(),
      model: S.getMeta('gemini_model', '') || DEFAULT_MODEL,
      auto: S.getMeta('gemini_auto', '1') === '1'
    };
  }

  function configured() { return !!readKey(); }

  function save(values) {
    if (values.key !== undefined) bridge.secretSet('gemini_key', String(values.key).trim());
    if (values.model !== undefined) S.setMeta('gemini_model', String(values.model).trim());
    if (values.auto !== undefined) S.setMeta('gemini_auto', values.auto ? '1' : '0');
  }

  // ---------------------------------------------------------------- prompt and answer

  function clip(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + ' [...]' : s;
  }

  function buildPrompt(ref, vocabulary, pdfText) {
    var lines = [
      'You tag scientific papers for one researcher\'s personal reference library.',
      '',
      'Suggest up to ' + MAX_TAGS + ' tags for the paper below.',
      '- First reuse tags from "Tags already used in this library" wherever they fit the paper. Copy those exactly as written.',
      '- Then add new tags only for important topics, methods, organisms, diseases, data types or concepts that the existing tags do not cover.',
      '- A tag is 1 to 3 words, lower case unless it is an acronym or a proper name, singular, without punctuation.',
      '- No duplicates and no near-synonyms of each other or of an existing tag.',
      '- Order the tags from most to least relevant.',
      '- Answer with a JSON array of strings and nothing else.',
      '',
      'Tags already used in this library:',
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

  function explain(ev) {
    var detail = '';
    try { detail = String(JSON.parse(ev.body).error.message || ''); } catch (e) { detail = ''; }
    if (!ev.status) return 'Gemini could not be reached. Check the internet connection and try again.';
    if (ev.status === 429) return 'The quota for this API key is used up for now. The free allowance is small and renews daily.';
    if (ev.status === 400 && /api key/i.test(detail)) return 'Google did not accept the API key. Check it in Library tools.';
    if (ev.status === 401 || ev.status === 403) return 'This API key is not allowed to use the Gemini API.' + (detail ? ' Google says: ' + clip(detail, 160) : '');
    if (ev.status === 404) return 'Google does not know the model name set in Library tools.';
    if (ev.status >= 500) return 'Gemini is not available right now. Try again later.';
    return 'Gemini answered with an error (' + ev.status + ').' + (detail ? ' ' + clip(detail, 160) : '');
  }

  // ---------------------------------------------------------------- requests

  /** When the configured name is unknown, pick the newest plain Flash model the key can use. */
  function pickModel(key, cb) {
    call('GET', API + 'models?pageSize=200', key, '', function (ev) {
      var best = '', bestVersion = -1;
      try {
        (JSON.parse(ev.body).models || []).forEach(function (m) {
          var name = String(m.name || '').replace(/^models\//, '');
          var methods = m.supportedGenerationMethods || [];
          var v = /^gemini-(\d+(?:\.\d+)?)-flash$/.exec(name);
          if (!v || methods.indexOf('generateContent') < 0) return;
          if (parseFloat(v[1]) > bestVersion) { bestVersion = parseFloat(v[1]); best = name; }
        });
      } catch (e) { best = ''; }
      cb(best);
    });
  }

  function generate(st, prompt, done, retried) {
    var body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
    call('POST', API + 'models/' + encodeURIComponent(st.model) + ':generateContent', st.key, body, function (ev) {
      if (ev.status === 404 && !retried) {
        pickModel(st.key, function (better) {
          if (!better || better === st.model) { done(ev); return; }
          S.setMeta('gemini_model', better);
          generate({ key: st.key, model: better }, prompt, done, true);
        });
        return;
      }
      done(ev);
    });
  }

  /**
   * Ask for tags for one reference. cb(err, tags, vocabulary): err is { message }.
   * Sends title, journal, year, source keywords, abstract (or, without one, the first pages of the PDF) and the tag list. Never notes.
   */
  function suggest(ref, cb) {
    var st = settings();
    if (!st.key) { cb({ message: 'No API key is set.' }); return; }
    var vocabulary = S.tagCounts().map(function (t) { return t.tag; }).slice(0, 200);
    var pdfText = '';
    if ((!ref.abstract || ref.abstract.length < 200) && ref.pdf) {
      try { pdfText = JSON.parse(bridge.pdfText(ref.pdf)).text || ''; } catch (e) { pdfText = ''; }
    }
    generate(st, buildPrompt(ref, vocabulary, pdfText), function (ev) {
      if (ev.status !== 200) { cb({ message: explain(ev) }); return; }
      var tags = [];
      try { tags = parseTags(extractText(ev.body), vocabulary); } catch (e) { tags = []; }
      if (!tags.length) { cb({ message: 'Gemini answered, but not with tags. Try again.' }); return; }
      cb(null, tags, vocabulary);
    });
  }

  // ---------------------------------------------------------------- summaries

  var SUMMARY_PROMPT = 'Summarise this scientific paper for a researcher in the field, in about 150 words of plain text ' +
    '(no headings, no markdown): the question, the approach, the main findings with key numbers, and the most important limitation. ' +
    'Do not add anything the paper does not say.';

  /** cb(err, text, from) where from is 'pdf' or 'abstract'. The whole PDF is sent when the reference has one. */
  function summarize(ref, cb) {
    var st = settings();
    if (!st.key) { cb({ message: 'No API key is set.' }); return; }
    function answer(from) {
      return function (ev) {
        if (ev.status !== 200) { cb({ message: explain(ev) }); return; }
        var text = '';
        try { text = extractText(ev.body).replace(/\*\*?|^#+\s*/gm, '').trim(); } catch (e) { text = ''; }
        if (!text) { cb({ message: 'Gemini gave no summary. Try again.' }); return; }
        cb(null, text, from);
      };
    }
    var url = API + 'models/' + encodeURIComponent(st.model) + ':generateContent';
    if (ref.pdf) {
      var id = 'g' + (++seq);
      waiting[id] = { done: answer('pdf'), timer: root.setTimeout(function () {
        if (!waiting[id]) return;
        var w = waiting[id]; delete waiting[id]; w.done({ status: 0, error: 'timeout' });
      }, 150000) };
      var res = {};
      try { res = JSON.parse(bridge.aiPostPdf(id, url, st.key, SUMMARY_PROMPT, ref.pdf)); } catch (e) { res = { error: 'failed' }; }
      if (!res.error) return;
      root.clearTimeout(waiting[id].timer);
      delete waiting[id];
    }
    if (!ref.abstract) { cb({ message: ref.pdf ? 'The PDF is too large to send, and there is no abstract to summarise instead.' : 'There is no PDF or abstract to summarise.' }); return; }
    var prompt = SUMMARY_PROMPT + '\n\nOnly the abstract is available:\nTitle: ' + clip(ref.title, 500) + '\nAbstract: ' + clip(ref.abstract, 8000);
    call('POST', url, st.key, JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }), answer('abstract'));
  }

  OWL.tagger = { summarize: summarize,
    init: init, onHttpEvent: onHttpEvent, settings: settings, configured: configured, save: save, suggest: suggest,
    buildPrompt: buildPrompt, parseTags: parseTags, extractText: extractText, explain: explain, DEFAULT_MODEL: DEFAULT_MODEL
  };
})(typeof window !== 'undefined' ? window : global);

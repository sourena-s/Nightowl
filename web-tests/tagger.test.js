/* Node tests for the tag-suggestion helpers (prompt building, answer parsing). Run: node web-tests/tagger.test.js */
'use strict';
var path = require('path');
var JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www', 'js');
['util.js', 'model.js', 'parsers.js', 'exporters.js', 'store.js', 'tagger.js'].forEach(function (f) { require(path.join(JS, f)); });
var T = global.TESS.tagger;

var passed = 0, failed = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + e + '\n   actual   ' + a);
}

eq(T.parseTags('["deep learning", "Neural networks", "deep learning", "review"]', ['neural networks']), ['Deep learning', 'Neural networks', 'Review'], 'JSON array; library spelling wins; duplicates dropped');
eq(T.parseTags('```json\n["a b", "C-d"]\n```', []), ['A b', 'C-d'], 'code fence');
eq(T.parseTags('Here are the tags: ["x-ray", "mice"] hope it helps', []), ['X-ray', 'Mice'], 'array inside prose');
eq(T.parseTags('{"tags": ["one tag", "two"]}', []), ['One tag', 'Two'], 'object wrapper');
eq(T.parseTags('- genomics\n- 2. single cell\n* RNA-seq', []), ['Genomics', 'Single cell', 'RNA-seq'], 'bullet list fallback');
eq(T.parseTags('[1, null, "", "x", "ok tag", {"tag":"from object"}]', []), ['Ok tag', 'From object'], 'junk entries skipped');
eq(T.parseTags(JSON.stringify(Array.from({ length: 30 }, function (_, i) { return 'tag ' + i; })), []).length, 20, 'capped at 20');
eq(T.parseTags('', []), [], 'empty answer');
eq(T.parseTags('["' + new Array(60).join('x') + '", "fine"]', []), ['Fine'], 'over-long entries skipped');
eq(T.extractText(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: '["a"' }, { text: ',"b"]' }] } }] })), '["a","b"]', 'text parts joined, thoughts skipped');
eq(T.extractText('{"candidates":[]}'), '', 'no candidates');
eq(T.explain({ status: 429, body: '{}' }).indexOf('quota') > 0, true, '429 explained');
eq(T.explain({ status: 0 }).indexOf('could not be reached') > 0, true, 'offline explained');
eq(T.explain({ status: 400, body: JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }) }).indexOf('did not accept') > 0, true, 'bad key explained');
eq(T.explain({ status: 404, body: '{}' }, 'Groq').indexOf('does not know the model') > 0, true, 'unknown model explained');
var p = T.buildPrompt({ title: 'T', journal: 'J', year: 2020, keywords: ['k1'], abstract: 'A', notes: 'SECRET NOTE' }, ['tag a', 'tag b'], 'PDF TEXT');
eq([p.indexOf('SECRET') < 0, p.indexOf('tag a, tag b') > 0, p.indexOf('Abstract: A') > 0, p.indexOf('PDF TEXT') < 0], [true, true, true, true], 'prompt: tags and abstract, never notes; PDF text only without an abstract');
p = T.buildPrompt({ title: 'T', keywords: [], abstract: '' }, [], 'PDF TEXT');
eq([p.indexOf('(none yet)') > 0, p.indexOf('First pages of the PDF: PDF TEXT') > 0], [true, true], 'prompt without abstract or tags');

// the request for keywords: ten, at least five new, disease and methods, British English
eq([/Give 10 keywords/.test(T.KEYWORD_PROMPT), /At least 5/.test(T.KEYWORD_PROMPT), /disease/.test(T.KEYWORD_PROMPT), /methods/.test(T.KEYWORD_PROMPT), /British English/.test(T.KEYWORD_PROMPT)],
  [true, true, true, true, true], 'the default request');
var rp = T.revisePrompt({ prompt: 'TASK' }, ['["a"]', '["b"]']);
eq([rp.indexOf('TASK') === 0, /Draft 2:/.test(rp), /\b(AI|model|assistant)s?\b/i.test(rp.replace('TASK', ''))], [true, true, false], 'the revision request speaks of drafts, never of AIs');

// several services asked at once, then the reviser: a stand-in bridge answers as each service would
var meta = { ai_pick: ',groq,mistral,', ai_reviser: 'mistral' }, sent = [];
global.TESS.store.getMeta = function (k, d) { return meta[k] !== undefined ? meta[k] : d; };
global.TESS.store.setMeta = function (k, v) { meta[k] = v; };
T.init({
  secretGet: function (n) { return JSON.stringify({ value: /groq|mistral|cerebras|claude/.test(n) ? 'k' : '' }); },
  aiPost: function (id, url, key, body) {
    var b = JSON.parse(body);
    if (/anthropic/.test(url)) {
      sent.push({ url: url, body: b });
      var reply = b.model === 'claude-haiku-5-5' ? { content: [], stop_reason: 'refusal' }
        : { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '["tau", ' }, { type: 'text', text: '"glia"]' }], stop_reason: 'end_turn' };
      setTimeout(function () { T.onHttpEvent({ id: id, status: 200, body: JSON.stringify(reply) }); }, 1);
      return;
    }
    var text = /Draft 1/.test(b.messages[0].content) ? 'FINAL' : /groq/.test(url) ? 'from groq' : /mistral/.test(url) ? 'from mistral' : 'from cerebras';
    sent.push(url.replace(/^https:\/\/api\.([a-z]+).*$/, '$1') + (text === 'FINAL' ? ':revise' : ''));
    setTimeout(function () { T.onHttpEvent({ id: id, status: 200, body: JSON.stringify({ choices: [{ message: { content: text } }] }) }); }, 1);
  },
  aiGet: function (id) { setTimeout(function () { T.onHttpEvent({ id: id, status: 200, body: JSON.stringify({ data: [{ id: 'm' }] }) }); }, 1); }
});
eq(T.picked().map(function (p) { return p.id; }), ['groq', 'mistral'], 'the services ticked');
T.generate({ prompt: 'TASK' }, function (err, text, info) {
  eq([err, text, info.asked, info.answered, info.reviser], [null, 'FINAL', ['Groq', 'Mistral'], 2, 'Mistral'], 'both asked, the reviser writes the final answer');
  eq(sent.sort(), ['groq', 'mistral', 'mistral:revise'], 'two requests, then one revision');
  meta.ai_pick = ',cerebras,';
  T.generate({ prompt: 'TASK' }, function (e2, t2, i2) {
    eq([t2, i2.answered], ['from cerebras', 1], 'one service ticked: its answer, no revision');
    // Claude: the Messages API, the text parts of the answer, no sampling settings, the refusal fallback on the models that have it
    meta.ai_pick = ',claude,';
    sent = [];
    eq(T.provider('claude').model, 'claude-opus-5-5', 'Claude Opus 5.5 unless another model is chosen');
    T.generate({ prompt: 'TASK' }, function (e3, t3, i3) {
      var req = sent[0] || { body: {} };
      eq([e3, t3, i3.name], [null, '["tau", "glia"]', 'Anthropic Claude'], 'Claude answers: its text parts joined');
      eq([req.url, req.body.model, req.body.max_tokens, req.body.messages, req.body.output_config, req.body.fallbacks, 'temperature' in req.body],
        ['https://api.anthropic.com/v1/messages', 'claude-opus-5-5', 16000, [{ role: 'user', content: 'TASK' }], { effort: 'medium' }, 'default', false], 'the Messages API request');
      meta.ai_model_claude = 'claude-haiku-5-5';
      sent = [];
      T.generate({ prompt: 'TASK', single: true }, function (e4) {
        eq('fallbacks' in ((sent[0] || {}).body || {}), false, 'no refusal fallback asked of Haiku');
        eq(!!(e4 && /Cerebras|declined/.test(e4.message)) || !!(e4 === null), true, 'a declined request moves on to the next service, or says so');
        eq(T.claudeText(JSON.stringify({ content: [], stop_reason: 'refusal' })), { text: '', refused: true }, 'a refusal is seen');
        console.log('\n' + passed + ' passed, ' + failed + ' failed');
        process.exit(failed ? 1 : 0);
      });
    });
  });
});

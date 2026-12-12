/* The reading network (js/reading.js): whom to read, the pruned graph, and keywords you may be missing. */
'use strict';
global.window = global;
['util', 'model', 'reading'].forEach(function (m) { require('../app/src/main/assets/www/js/' + m + '.js'); });
const R = global.TESS.reading;

let passed = 0, failed = 0;
function eq(a, e, label) {
  if (JSON.stringify(a) === JSON.stringify(e)) { passed++; return; }
  failed++;
  console.log('FAIL  ' + label + '\n   expected ' + JSON.stringify(e) + '\n   actual   ' + JSON.stringify(a));
}

const refs = [
  { id: 1, authors: ['Smith, John A.', 'Lee, Ann', 'Okafor, Chidi'], tags: ['Sleep'], keywords: ['Circadian rhythm', 'Melatonin'], title: 'Sleep and circadian rhythm in mice', abstract: '' },
  { id: 2, authors: ['Smith, J.', 'Lee, A.', 'Brown, Tom'], tags: [], keywords: ['Circadian rhythm'], title: 'Sleep loss and memory', abstract: 'We studied sleep.' },
  { id: 3, authors: ['Lee, Ann', 'Garcia, Maria'], tags: ['Memory'], keywords: ['Melatonin'], title: 'Memory traces', abstract: '' },
  { id: 4, authors: ['Nobody, Else'], tags: [], keywords: [], title: 'Unrelated', abstract: '' }
];
const a = R.authors(refs, ['John Smith']);
eq(R.personKey('Smith, John A.') === R.personKey('Smith, J.'), true, 'one person: family name and first initial');
eq(R.libraryName('John A. Smith'), 'Smith, John A.', 'a name you read, as the library writes names');
eq(a.read.map(function (p) { return [p.name, p.papers]; }), [['Smith, John A.', 2]], 'the author you read, found in two papers');
eq(a.suggest[0].name, 'Lee, Ann', 'whom to read first: wrote with them twice');
eq(a.suggest[0].with, ['Smith, John A.'], 'and with whom');
eq(a.suggest.map(function (p) { return p.name; }).indexOf('Garcia, Maria'), -1, 'nobody who never wrote with an author you read');
eq(a.graph.nodes.some(function (n) { return n.read; }), true, 'the graph has the author you read');
eq(a.graph.parts.length >= 1 && a.graph.parts[0].box.x1 > a.graph.parts[0].box.x0, true, 'pieces, each with its box');
eq(a.graph.links.filter(function (l) { return l.n === 2; }).length, 1, 'Smith and Lee: two papers together');
eq(R.authors(refs, ['Somebody Unknown']).fallback, true, 'nobody you read in the library: the most frequent authors');

const k = R.keywords(refs, ['Sleep', 'Memory']);
eq(k.missing.slice(0, 2).map(function (m) { return [m.name, m.papers]; }), [['Circadian rhythm', 2], ['Melatonin', 2]], 'the papers\u2019 keywords you do not have');
eq(k.gaps.map(function (g) { return [g.name, g.ids]; }), [['Memory', [2]], ['Sleep', [2]]], 'papers mentioning your keywords without having them');

// a big graph stays small
const many = [];
for (let i = 0; i < 80; i++) many.push({ id: i, authors: ['Smith, John', 'Person' + i + ', A', 'Person' + (i + 1) + ', B'], tags: [], keywords: [], title: 'T' + i });
const g = R.authors(many, ['John Smith']).graph;
eq(g.nodes.length <= 17, true, 'pruned: the author you read and at most 16 others');
eq(g.links.every(function (l) { return l.n >= 1; }), true, 'links carry their paper count');
// degree centrality and groups: two tight groups joined by one paper
const two = [];
['A', 'B', 'C', 'D'].forEach((x, i, l) => l.forEach((y, j) => { if (j > i) { two.push({ id: two.length, authors: ['Reader, Ruth', x + 'aa, Xavier', y + 'aa, Xavier'], title: '' }); } }));
['P', 'Q', 'S', 'T'].forEach((x, i, l) => l.forEach((y, j) => { if (j > i) { for (let r = 0; r < 2; r++) two.push({ id: two.length, authors: ['Writer, Wil', x + 'pp, Xavier', y + 'pp, Xavier'], title: '' }); } }));
two.push({ id: 99, authors: ['Reader, Ruth', 'Writer, Wil'], title: '' });
const tg = R.authors(two, ['Ruth Reader', 'Wil Writer']).graph;
const by = {}; tg.nodes.forEach((d) => { by[d.name] = d; });
eq(by['Reader, Ruth'].degree, 5, 'degree: the distinct people one wrote with');
eq(tg.nodes.every((d) => d.step >= 0 && d.step <= 4 && d.centrality > 0 && d.centrality <= 1), true, 'a colour step and a centrality for each');
eq(tg.clusters >= 2, true, 'at least two groups (' + tg.clusters + ')');
eq(by['Aaa, Xavier'].cluster === by['Baa, Xavier'].cluster && by['Ppp, Xavier'].cluster === by['Qpp, Xavier'].cluster && by['Aaa, Xavier'].cluster !== by['Ppp, Xavier'].cluster, true, 'the two tight groups apart');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
eq(dist(by['Aaa, Xavier'], by['Baa, Xavier']) < dist(by['Aaa, Xavier'], by['Ppp, Xavier']), true, 'a group sits closer together than to the other group');
// unconnected pieces, largest first; nobody overlapping anybody
const apart = [];
for (let i = 0; i < 6; i++) apart.push({ id: i, authors: ['Reader, Ruth', 'Big' + i + ', Bea'], title: '' });
for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) apart.push({ id: 100 + i * 10 + j, authors: ['Big' + i + ', Bea', 'Big' + j + ', Bea'], title: '' });
apart.push({ id: 200, authors: ['Writer, Wil', 'Small, Sam'], title: '' });
apart.push({ id: 201, authors: ['Lonely, Lou'], title: '' });
const ap = R.authors(apart, ['Ruth Reader', 'Wil Writer', 'Lou Lonely']).graph;
eq(ap.parts.map((p) => [p.nodes.length, p.alone]), [[7, false], [2, false], [1, true]], 'pieces: the largest first, those linked to nobody last');
let overlaps = 0;
ap.parts.forEach((p) => p.nodes.forEach((x, i) => p.nodes.forEach((y, j) => {
  if (j <= i) return;
  const b = R.boxOf(x), c = R.boxOf(y);
  if (Math.min(b.x1, c.x1) - Math.max(b.x0, c.x0) > 0 && Math.min(b.y1, c.y1) - Math.max(b.y0, c.y0) > 0) overlaps++;
})));
eq(overlaps, 0, 'no dot or label overlaps another');
eq(ap.parts[0].nodes.every((d) => d.label && d.lw > 0 && d.r > 0), true, 'each node has its surname as label');
// the deep scan: people by OpenAlex id (namesakes apart), the scanned authors as anchors, institutions known
const deep = [
  { id: 'W1', authors: ['Wang, Li', 'Smith, Ann', 'Novak, Petr'], authorIds: ['A1', 'A2', 'A3'] },
  { id: 'W2', authors: ['Wang, Li', 'Novak, Petr'], authorIds: ['A1', 'A3'] },
  { id: 'W3', authors: ['Wang, Li', 'Kim, Jo'], authorIds: ['A9', 'A4'] }   // another Li Wang
];
const D = R.authors(deep, [], { readIds: ['A2'], anchors: ['A1'], inst: { A3: 'Charles University' } });
eq(D.anchors.map((p) => p.oaId).sort(), ['A1', 'A2'], 'anchors: the author you read and the one scanned');
eq(D.suggest[0].oaId, 'A3', 'to read: who writes most with the anchors');
eq(D.suggest[0].inst, 'Charles University', 'with their institution');
eq(D.suggest.some((p) => p.oaId === 'A4'), false, 'the namesake\u2019s co-author is not suggested');
eq(D.graph.nodes.filter((n) => n.oaId === 'A1').length, 1, 'the scanned author in the graph');
// several groups in one network: each group's authors on a circle of its own, the circles apart
{
  const part = tg.parts[0], groups = {};
  part.nodes.forEach((d) => { (groups[d.cluster] = groups[d.cluster] || []).push(d); });
  const gs = Object.keys(groups).map((k) => groups[k]).filter((l) => l.length >= 3);
  eq(gs.length >= 2, true, 'two groups of authors who write together (' + Object.keys(groups).length + ')');
  const rings = gs.map((l) => {
    const cx = l.reduce((t, d) => t + d.x, 0) / l.length, cy = l.reduce((t, d) => t + d.y, 0) / l.length;
    const ds = l.map((d) => Math.hypot(d.x - cx, d.y - cy)), m = ds.reduce((t, v) => t + v, 0) / ds.length;
    return { cx, cy, r: m, spread: Math.max(...ds.map((v) => Math.abs(v - m))) / m };
  });
  eq(rings.every((g) => g.spread < 0.3), true, 'each group round a circle (most off by ' + rings.map((g) => g.spread.toFixed(2)) + ')');
  eq(Math.hypot(rings[0].cx - rings[1].cx, rings[0].cy - rings[1].cy) > rings[0].r + rings[1].r, true, 'and the circles apart');
}

console.log('reading: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

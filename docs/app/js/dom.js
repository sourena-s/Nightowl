/* Tesseract - DOM building blocks: element helper, icons, sheets, dialogs, toasts. Record text only ever enters as text nodes. */
(function (root) {
  'use strict';
  var TESS = root.TESS = root.TESS || {};
  var doc = root.document;
  var SVG = 'http://www.w3.org/2000/svg';

  function append(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { for (var i = 0; i < child.length; i++) append(parent, child[i]); return; }
    parent.appendChild(typeof child === 'object' ? child : doc.createTextNode(String(child)));
  }

  /** h('button.primary#save', { type: 'button', onclick: fn }, 'Save') */
  // ---- the tesseract (a 4D cube seen in perspective), as tools/icon/make_icons.py makes it for the app's icons: its 16
  // corners (tools/icon/tesseract.json, within -0.5..0.5), numbered by their four coordinates as bits (the lowest is the
  // fourth dimension: odd corners make the outer cube); 5 is the outer cube's far corner
  var T_POINTS = [[0.0023, -0.2627], [-0.0965, -0.5], [-0.1044, -0.1863], [-0.4895, -0.3878], [0.0069, -0.0505], [-0.0722, 0.0015], [-0.0909, 0.0541], [-0.3734, 0.309], [0.2323, -0.2376], [0.4895, -0.4697], [0.1609, -0.1515], [0.4004, -0.3087], [0.2214, -0.0159], [0.4221, 0.0891], [0.1538, 0.1009], [0.32, 0.5]];
  var T_FAR = 5;
  // its 32 edges: corners whose numbers differ in one bit
  var T_EDGES = (function () {
    var out = [];
    for (var a = 0; a < 16; a++) for (var b = a + 1; b < 16; b++) { var d = a ^ b; if (!(d & (d - 1))) out.push([a, b]); }
    return out;
  })();
  /** An edge's part: 'links' (joining the cubes), 'back' (the outer cube's 3 at its far corner), 'outer' or 'inner'. */
  function tesseractPart(a, b) {
    if ((a ^ b) === 1) return 'links';
    if (a & 1) return a === T_FAR || b === T_FAR ? 'back' : 'outer';
    return 'inner';
  }
  /** A corner's part: the colour of the joint where its edges meet. */
  function cornerPart(v) { return v & 1 ? (v === T_FAR ? 'back' : 'outer') : 'inner'; }
  /**
   * The edges as filled bands of width 2 * hw that meet in sharp corners, as lines drawn with mitred joins: at each
   * corner the edges there are sorted by direction, each two neighbours meet where their outlines cross (bevelled only
   * when that point would be very far out), and the joint between them is filled. Every edge is drawn once, ending
   * exactly at its neighbours. P: the 16 corners on the page. Returns { part: [polygon, ...] } with each polygon's
   * corners (band.ends: the two corners an edge joins; joint.corner: the corner of a joint).
   */
  /** The polygon turning one way (positive area): overlapping shapes filled together then add up, never cancel. */
  function sameTurn(poly) {
    var area = 0;
    for (var i = 0; i < poly.length; i++) { var p = poly[i], q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; }
    if (area >= 0) return poly;
    var r = poly.slice().reverse();
    if (poly.ends) r.ends = poly.ends;
    if (poly.corner !== undefined) r.corner = poly.corner;
    return r;
  }
  function tesseractBands(P, hw) {
    var LIMIT = 4;   // a mitre at most 4 half-widths out, else bevelled
    var out = { outer: [], back: [], inner: [], links: [] };
    var ends = {};   // 'v>u': [left point, right point] where edge v-u leaves corner v
    for (var v = 0; v < 16; v++) {
      var around = [];
      T_EDGES.forEach(function (e) {
        if (e[0] !== v && e[1] !== v) return;
        var u = e[0] === v ? e[1] : e[0];
        var dx = P[u][0] - P[v][0], dy = P[u][1] - P[v][1], l = Math.sqrt(dx * dx + dy * dy);
        if (l < 1e-9) return;
        around.push({ u: u, d: [dx / l, dy / l], t: Math.atan2(dy, dx) });
      });
      around.sort(function (a, b) { return a.t - b.t; });
      var c = P[v], n = around.length, joint = [];
      var left = [], right = [];
      for (var i = 0; i < n; i++) {
        var A = around[i], B = around[(i + 1) % n];
        // A's left side (offset +normal) and B's right side (offset -normal), as lines: where do they cross?
        var nA = [-A.d[1], A.d[0]], nB = [-B.d[1], B.d[0]];
        var pA = [c[0] + nA[0] * hw, c[1] + nA[1] * hw], pB = [c[0] - nB[0] * hw, c[1] - nB[1] * hw];
        var det = A.d[0] * (-B.d[1]) - A.d[1] * (-B.d[0]);
        var m = null;
        if (n > 1 && Math.abs(det) > 1e-6) {
          var rx = pB[0] - pA[0], ry = pB[1] - pA[1];
          var t = (rx * (-B.d[1]) - ry * (-B.d[0])) / det;
          m = [pA[0] + A.d[0] * t, pA[1] + A.d[1] * t];
          var mx = m[0] - c[0], my = m[1] - c[1];
          if (mx * mx + my * my > LIMIT * LIMIT * hw * hw) m = null;
        }
        if (m) { left[i] = m; right[(i + 1) % n] = m; joint.push(m); }
        else { left[i] = pA; right[(i + 1) % n] = pB; joint.push(pA, pB); }
      }
      for (var k = 0; k < n; k++) ends[v + '>' + around[k].u] = [left[k], right[k]];
      // the joint as triangles fanned out from the corner: no gap, however its points are placed
      for (var j = 0; j < joint.length; j++) {
        var tri = sameTurn([c, joint[j], joint[(j + 1) % joint.length]]);
        tri.corner = v;
        out[cornerPart(v)].push(tri);
      }
    }
    T_EDGES.forEach(function (e) {
      var a = ends[e[0] + '>' + e[1]], b = ends[e[1] + '>' + e[0]];
      if (!a || !b) return;
      // from a's left, along that side to b's right (the same side seen from b), then b's left, back to a's right
      var band = sameTurn([a[0], b[1], b[0], a[1]]);
      band.ends = e;
      out[tesseractPart(e[0], e[1])].push(band);
    });
    return out;
  }
  /** Bands as an SVG path, the corners placed by at(x, y). */
  function bandsPath(list) {
    return list.map(function (b) { return 'M' + b.map(function (p) { return p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join('L') + 'Z'; }).join('');
  }
  function tesseractPaths(scale, cx, cy, hw) {
    var P = T_POINTS.map(function (p) { return [cx + p[0] * scale, cy + p[1] * scale]; });
    var bands = tesseractBands(P, hw), out = {};
    Object.keys(bands).forEach(function (k) { out[k] = bandsPath(bands[k]); });
    return out;
  }
  /** The tesseract as an SVG of `size` pixels, in the class given (its colour comes from the class). */
  var TESS_FACE_PATHS = null;
  function tesseract(size, cls) {
    var svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '-56 -56 112 112');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', cls || 'tesseract-mark');
    // four parts, filled, so a style can colour them apart: the outer cube (its front, its 3 back edges), the inner
    // cube, and the edges joining them (in a 100-unit box, the edges 3.2 wide)
    var parts = TESS_FACE_PATHS || (TESS_FACE_PATHS = tesseractPaths(100, 0, 0, 1.6));
    [['t-links', 'links'], ['t-back', 'back'], ['t-outer', 'outer'], ['t-inner', 'inner']].forEach(function (part) {
      var path = doc.createElementNS(SVG, 'path');
      path.setAttribute('class', part[0]);
      path.setAttribute('d', parts[part[1]]);
      svg.appendChild(path);
    });
    return svg;
  }
  /** The tesseract in the app icon's colours (cyan at the top left to violet at the bottom right), `size` pixels. */
  var glowCount = 0;
  function tesseractGlow(size, cls) {
    var svg = tesseract(size, 'tesseract-glow' + (cls ? ' ' + cls : ''));
    var id = 'tess-glow-' + (++glowCount);
    var defs = doc.createElementNS(SVG, 'defs'), grad = doc.createElementNS(SVG, 'linearGradient');
    grad.setAttribute('id', id);
    // across the whole drawing (not each part's own box), as in the icon
    grad.setAttribute('gradientUnits', 'userSpaceOnUse');
    grad.setAttribute('x1', '-50'); grad.setAttribute('y1', '-50'); grad.setAttribute('x2', '50'); grad.setAttribute('y2', '50');
    [['0', '#30d0ff'], ['1', '#a050ff']].forEach(function (st) {
      var stop = doc.createElementNS(SVG, 'stop');
      stop.setAttribute('offset', st[0]); stop.setAttribute('stop-color', st[1]);
      grad.appendChild(stop);
    });
    defs.appendChild(grad);
    svg.insertBefore(defs, svg.firstChild);
    // shaded as the placeholder is: the two cubes full, the outer cube's back edges and the joining edges a shade darker
    Array.prototype.forEach.call(svg.querySelectorAll('path'), function (path) {
      path.setAttribute('fill', 'url(#' + id + ')');
      if (/t-(links|back)/.test(path.getAttribute('class'))) path.setAttribute('fill-opacity', String(PART_DIM));
    });
    return svg;
  }
  var PART_DIM = 0.62;   // the joining edges and the back edges, against the cubes
  // the tesseract's 8 cubes (cells): each the 8 corners with one coordinate fixed, as [its bit, 1 or 0]. In the order they
  // light one after another: round the view at rest (top, back, right, bottom, front, left), then the outer cube, the
  // inner cube last
  var T_CELLS = [[4, 0], [2, 0], [8, 1], [4, 1], [2, 1], [8, 0], [1, 1], [1, 0]];
  var CELL_INNER = 7;
  function inCell(v, c) { return !!(v & T_CELLS[c][0]) === !!T_CELLS[c][1]; }
  /**
   * A tesseract (a 4D cube: 16 corners, 32 edges) turning in 4D, drawn in perspective in bright yellow on a canvas: the
   * Public library's sign that it is searching. draw(angle) shows one moment; spin() turns it until stop().
   */
  /**
   * opts: glow (the app icon's colours), parts (shaded by part as the placeholder: cubes full, joining and back edges
   * darker; else by depth), rest (at rest exactly as tesseract(size): the same place, size and line width, the turning
   * free to reach past its box; else sized so no moment of the turning crosses it), half (the line half-width), lit
   * (with parts: one of its 8 cubes bright and the rest darker, a number in T_CELLS; else shaded by part).
   */
  function tesseractSpinner(size, opts) {
    opts = opts || {};
    var dpr = Math.min(3, root.devicePixelRatio || 1);
    var pad = opts.rest ? Math.ceil(size * 0.3) : 0, box = size + 2 * pad;   // at rest: room around for the turning
    var canvas = h('canvas' + (opts.cls || '.pull-cube'), { width: String(box * dpr), height: String(box * dpr), 'aria-hidden': 'true' });
    canvas.style.width = canvas.style.height = box + 'px';
    if (pad) canvas.style.margin = -pad + 'px';
    var ctx = canvas.getContext && canvas.getContext('2d');
    // the 16 corners, numbered as the app's tesseract numbers them (x, y, z, w as bits, w the lowest)
    var V = [], i;
    for (i = 0; i < 16; i++) V.push([i & 8 ? 1 : -1, i & 4 ? 1 : -1, i & 2 ? 1 : -1, i & 1 ? 1 : -1]);
    var frame = null, angle = 0, last = 0;
    // with parts: how coloured, 0 grey (as the placeholder) to 1 the app icon's colours
    var mix = opts.mix === undefined ? 1 : opts.mix;
    var lit = opts.lit === undefined ? null : opts.lit;
    // seen as the photo placeholder and the app icon are (tools/icon/make_icons.py): turned 20 degrees in x-z and -24 in
    // y-z, then in perspective. Turning by a in x-w and y-z first: a quarter turn brings back the same picture, so a
    // pull starts and ends on that view and the turning passes through it every quarter turn
    var XZ = 20 * Math.PI / 180, YZ = -24 * Math.PI / 180, cxz = Math.cos(XZ), sxz = Math.sin(XZ), cyz = Math.cos(YZ), syz = Math.sin(YZ);
    function project(a) {
      var ca = Math.cos(a), sa = Math.sin(a);
      return V.map(function (v) {
        var x = v[0] * ca - v[3] * sa, w = v[0] * sa + v[3] * ca;
        var y = v[1] * ca - v[2] * sa, z = v[1] * sa + v[2] * ca;
        var x2 = x * cxz - z * sxz, z2 = x * sxz + z * cxz;
        var y3 = y * cyz - z2 * syz, z3 = y * syz + z2 * cyz;
        var k = 1 / (2.2 - w), X = x2 * k, Y = y3 * k, Z = z3 * k, k3 = 1 / (3.4 - Z);
        return [X * k3, Y * k3, w];
      });
    }
    // placed and sized by the view at rest, the same for every frame
    var rest = project(0), xs = rest.map(function (p) { return p[0]; }), ys = rest.map(function (p) { return p[1]; });
    var mx = (Math.max.apply(null, xs) + Math.min.apply(null, xs)) / 2, my = (Math.max.apply(null, ys) + Math.min.apply(null, ys)) / 2;
    // sized by the widest moment of the quarter turn (where the fourth dimension stretches it most), so that no moment
    // of the turning crosses the edges of its space
    var reach = 0;
    for (var t = 0; t <= 48; t++) project(t / 48 * Math.PI / 2).forEach(function (p) { reach = Math.max(reach, Math.abs(p[0] - mx), Math.abs(p[1] - my)); });
    var span = 2 * reach;
    // at rest as the SVG tesseract: the view at rest 100 of 112 units wide, its lines 3.2 units
    var restSpan = Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys));
    var hwPx = opts.rest ? size * 1.6 / 112 : (opts.half || 0.8);
    function draw(a) {
      if (!ctx) return;
      angle = a;
      // room at each edge for a sharp corner, which reaches up to 4 half-widths (0.8 each) past its point
      var W = box * dpr, c = W / 2;
      var f = opts.rest ? size * dpr * (100 / 112) / restSpan : (W - 2 * (4 * hwPx + 1) * dpr) / span;
      var P = project(a).map(function (p) { return [c + (p[0] - mx) * f, c + (p[1] - my) * f, p[2]]; });
      ctx.clearRect(0, 0, W, W);
      if (opts.parts) {
        // as the placeholder: the two cubes full, the joining and back edges darker; grey fading into the colours
        var bp = tesseractBands(P.map(function (p) { return [p[0], p[1]]; }), hwPx * dpr);
        var full = bp.inner.concat(bp.outer), dim = bp.links.concat(bp.back);
        if (lit !== null) {
          // one cube lit: its 12 edges and 8 corners full, the other 20 edges darker
          full = []; dim = [];
          ['links', 'back', 'inner', 'outer'].forEach(function (part) {
            bp[part].forEach(function (bd) {
              var on = bd.ends ? inCell(bd.ends[0], lit) && inCell(bd.ends[1], lit) : inCell(bd.corner, lit);
              (on ? full : dim).push(bd);
            });
          });
        }
        var fillSet = function (list) {
          ctx.beginPath();
          list.forEach(function (bd) { ctx.moveTo(bd[0][0], bd[0][1]); for (var n = 1; n < bd.length; n++) ctx.lineTo(bd[n][0], bd[n][1]); ctx.closePath(); });
          ctx.fill('nonzero');
        };
        if (mix < 1) {
          var day = doc.documentElement.getAttribute('data-theme') === 'day';
          ctx.globalAlpha = 1 - mix;
          ctx.fillStyle = day ? '#a9aab1' : '#5f6067'; fillSet(dim);
          ctx.fillStyle = day ? '#7d7e86' : '#8a8b93'; fillSet(full);
        }
        if (mix > 0) {
          var bx0 = W, by0 = W, bx1 = 0, by1 = 0;
          P.forEach(function (q) { bx0 = Math.min(bx0, q[0]); by0 = Math.min(by0, q[1]); bx1 = Math.max(bx1, q[0]); by1 = Math.max(by1, q[1]); });
          var gp = ctx.createLinearGradient(bx0, by0, bx1, by1);
          gp.addColorStop(0, '#30d0ff'); gp.addColorStop(1, '#a050ff');
          ctx.fillStyle = gp;
          ctx.globalAlpha = mix * PART_DIM; fillSet(dim);
          ctx.globalAlpha = mix; fillSet(full);
        }
        ctx.globalAlpha = 1;
        return;
      }
      if (opts.glow) {
        // the app icon's colours: cyan at the drawing's top left to violet at its bottom right
        var x0 = W, y0 = W, x1 = 0, y1 = 0;
        P.forEach(function (q) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); });
        var g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, '#30d0ff'); g.addColorStop(1, '#a050ff');
        ctx.fillStyle = g;
      } else ctx.fillStyle = getPull();
      // the edges as bands meeting in sharp corners (as the app's icons), the nearer cube brighter
      var bands = tesseractBands(P.map(function (p) { return [p[0], p[1]]; }), hwPx * dpr);
      // the nearer cube brighter: shapes of the same shade are filled together, so where they overlap (an edge's end in
      // its corner's joint) the shade stays even
      var levels = {};
      function shade(w) { return Math.round((0.45 + 0.55 * (w + 1) / 2) * 12) / 12; }
      ['links', 'back', 'inner', 'outer'].forEach(function (part) {
        bands[part].forEach(function (bd) {
          var lv = opts.parts ? (part === 'links' || part === 'back' ? PART_DIM : 1)
            : bd.ends ? shade((P[bd.ends[0]][2] + P[bd.ends[1]][2]) / 2) : shade(P[bd.corner][2]);
          (levels[lv] = levels[lv] || []).push(bd);
        });
      });
      Object.keys(levels).sort().forEach(function (lv) {
        ctx.globalAlpha = Number(lv);
        ctx.beginPath();
        levels[lv].forEach(function (bd) { ctx.moveTo(bd[0][0], bd[0][1]); for (var n = 1; n < bd.length; n++) ctx.lineTo(bd[n][0], bd[n][1]); ctx.closePath(); });
        ctx.fill('nonzero');
      });
      ctx.globalAlpha = 1;
    }
    var colour = null;
    function getPull() { if (!colour) colour = (root.getComputedStyle(canvas).color || '#ffd60a'); return colour; }
    function tick(t) {
      if (last) draw(angle + Math.min(64, t - last) / 1000 * 3.3);   // searching: 1.5 times the first speed
      last = t;
      frame = root.requestAnimationFrame(tick);
    }
    draw(0);
    // one turn and back to rest: from the view at rest through `quarters` quarter turns in 4D (each ends on the same
    // view), slowing at the end; done() after
    var once = null;
    // toMix (with parts): the colour moves there along the turn (grey to the colours, or back)
    function turnOnce(quarters, ms, done, toMix) {
      if (once !== null) root.cancelAnimationFrame(once);
      stopCells();
      var t0 = 0, total = (quarters || 2) * Math.PI / 2, m0 = mix, m1 = toMix === undefined ? mix : toMix;
      function step(t) {
        if (!t0) t0 = t;
        var k = Math.min(1, (t - t0) / (ms || 1100)), e = 1 - Math.pow(1 - k, 3);
        mix = m0 + (m1 - m0) * Math.min(1, k * 1.4);
        draw(e * total);
        if (k < 1) once = root.requestAnimationFrame(step); else { once = null; draw(0); if (done) done(); }
      }
      once = root.requestAnimationFrame(step);
    }
    // the 8 cubes lit one after another (at rest), `loops` times round, each for `ms`; it stops on the inner cube, which
    // stays lit; done() after
    var cellFrame = null;
    function stopCells() { if (cellFrame !== null) root.cancelAnimationFrame(cellFrame); cellFrame = null; }
    function lightCells(loops, ms, done) {
      if (once !== null) { root.cancelAnimationFrame(once); once = null; }
      stopCells();
      var t0 = 0, total = (loops || 10) * T_CELLS.length;
      function step(t) {
        if (!t0) t0 = t;
        var n = Math.floor((t - t0) / (ms || 250));
        lit = n < total ? n % T_CELLS.length : CELL_INNER;
        draw(0);
        if (n < total) cellFrame = root.requestAnimationFrame(step); else { cellFrame = null; if (done) done(); }
      }
      cellFrame = root.requestAnimationFrame(step);
    }
    // which cube, at angle a of the turn, stands where cube c stands at rest: the turn moves the corners (and so the
    // cubes) onto each other's places
    function cellAt(a) {
      var P0 = project(0), PA = project(a), map = [];
      for (var v = 0; v < 16; v++) {
        var best = 0, bd = Infinity;
        for (var u = 0; u < 16; u++) { var dx = PA[v][0] - P0[u][0], dy = PA[v][1] - P0[u][1], d = dx * dx + dy * dy; if (d < bd) { bd = d; best = u; } }
        map[v] = best;
      }
      // cube c at rest is shown, at angle a, by the cube whose corners land on c's corners
      return T_CELLS.map(function (_, c) {
        for (var k = 0; k < T_CELLS.length; k++) {
          var all = true;
          for (var w = 0; w < 16 && all; w++) if (inCell(w, k) && !inCell(map[w], c)) all = false;
          if (all) return k;
        }
        return c;
      });
    }
    /**
     * Switched on: the turn in 4D (quarters, turnMs; the colour moving to toMix) with the 8 cubes lighting one after
     * another all through it, every cellMs. The lighting stops when the turn does, on the inner (small) cube, which
     * stays lit. During the turn the cube lit is the one that will stand where the sweep is when the turn ends, so
     * nothing jumps. (loops: no longer used.)
     */
    function turnAndLight(quarters, turnMs, loops, cellMs, toMix, done) {
      if (once !== null) { root.cancelAnimationFrame(once); once = null; }
      stopCells();
      var total = (quarters || 2) * Math.PI / 2, m0 = mix, m1 = toMix === undefined ? mix : toMix;
      var atEnd = cellAt(total), t0 = 0, N = T_CELLS.length;
      // counted so that the last cube lit before the turn ends is the inner one
      var lastN = Math.max(0, Math.ceil(turnMs / cellMs) - 1), off = ((CELL_INNER - lastN) % N + N) % N;
      function step(t) {
        if (!t0) t0 = t;
        var el = t - t0;
        if (el < turnMs) {
          var k = el / turnMs, e = 1 - Math.pow(1 - k, 3);
          mix = m0 + (m1 - m0) * Math.min(1, k * 1.4);
          lit = atEnd[(Math.floor(el / cellMs) + off) % N];
          draw(e * total);
          cellFrame = root.requestAnimationFrame(step);
        } else { cellFrame = null; mix = m1; lit = CELL_INNER; draw(0); if (done) done(); }
      }
      cellFrame = root.requestAnimationFrame(step);
    }
    return {
      node: canvas, draw: draw, turnOnce: turnOnce, lightCells: lightCells, turnAndLight: turnAndLight, inner: CELL_INNER,
      setLit: function (c) { stopCells(); lit = c === undefined ? null : c; if (once === null) draw(angle); },
      setMix: function (m) { mix = m; if (once === null && cellFrame === null) draw(angle); },
      mix: function () { return mix; },
      spin: function () { colour = null; if (frame === null) { last = 0; frame = root.requestAnimationFrame(tick); } },
      stop: function () { if (frame !== null) root.cancelAnimationFrame(frame); frame = null; colour = null; }
    };
  }

  /** The placeholder portrait: the tesseract, quiet. */
  function placeholder(size) { return tesseract(size, 'tesseract-face'); }

  /** A round portrait: the photo when there is one (a data: URL made by the app), else the tesseract. */
  /** A member's photo: round at size; with height, an upright rectangle (the profile photo, at the golden ratio). */
  function avatar(photo, size, height, glow) {
    size = size || 40;
    var box = doc.createElement('span');
    box.className = height ? 'avatar is-rect' : 'avatar';
    box.style.width = size + 'px';
    box.style.height = (height || size) + 'px';
    if (photo && /^data:image\/jpeg;base64,/.test(photo)) {
      var img = doc.createElement('img');
      img.src = photo;
      img.alt = '';
      img.width = size; img.height = height || size;
      box.appendChild(img);
    } else {
      box.classList.add('is-placeholder');   // no photo: the tesseract alone, without a frame
      box.appendChild(glow ? tesseractGlow(Math.round(size * 0.7), 'tesseract-face-glow') : placeholder(Math.round(size * 0.7)));
    }
    return box;
  }

  function h(spec, props) {
    var parts = spec.split(/(?=[.#])/);
    var el = doc.createElement(parts[0]);
    for (var i = 1; i < parts.length; i++) {
      if (parts[i].charAt(0) === '.') el.classList.add(parts[i].slice(1));
      else el.id = parts[i].slice(1);
    }
    var start = 1;
    if (props && typeof props === 'object' && !Array.isArray(props) && !props.nodeType) {
      start = 2;
      for (var k in props) {
        if (!Object.prototype.hasOwnProperty.call(props, k)) continue;
        var v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'class') String(v).split(/\s+/).forEach(function (c) { if (c) el.classList.add(c); });
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k === 'disabled') el.disabled = !!v;
        // no tooltips for now (README, Hidden messages): a title is kept only as the name a screen reader says
        else if (k === 'title' && !TOOLTIPS) { if (!props['aria-label']) el.setAttribute('aria-label', String(v)); }
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (var j = start; j < arguments.length; j++) append(el, arguments[j]);
    return el;
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  // ---------------------------------------------------------------- icons (24px grid, drawn as strokes)

  var ICONS = {
    search: [['circle', { cx: 11, cy: 11, r: 6.5 }], ['path', { d: 'M20 20l-4.2-4.2' }]],
    plus: [['path', { d: 'M12 5v14M5 12h14' }]],
    // in the reading logic: an author (a quill) and a journal (an open book)
    author: [['path', { d: 'M7.4 16.1C8.6 9 13.6 4.3 20 3.6c-.4 2.4-1.3 4.6-2.6 6.4l-2.3.3 1.2 1.1c-2.2 2.5-5.2 4.2-8.9 4.7z' }], ['path', { d: 'M4 20.5l3.4-4.4' }]],
    journal: [['path', { d: 'M12 6.5C10 5 7 4.5 3 5v14c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5z' }], ['path', { d: 'M12 6.5v14' }]],
    // the Search logic tab: the magnifier, and A \u2229 B beside it, a little below the glass
    searchlogic: [['circle', { cx: 15.2, cy: 7.4, r: 5.6 }], ['path', { d: 'M19.2 11.4l3.4 3.4' }],
      // A, \u2229 and B drawn as lines on one baseline (y 22.4) and one height (y 17), about 1px clear between them
      ['path', { d: 'M0.4 22.4L2.2 17L4 22.4M1.05 20.6h2.3', 'stroke-width': 1.3 }],
      ['path', { d: 'M6 22.4v-3.2a1.4 1.4 0 0 1 2.8 0v3.2', 'stroke-width': 1.3 }],
      ['path', { d: 'M11.2 22.4V17h1.8a1.3 1.3 0 0 1 0 2.6h-1.8h2.1a1.4 1.4 0 0 1 0 2.8z', 'stroke-width': 1.3 }]],
    // who follows whom, in People: the lines all run from x 4 to x 20, so the signs line up in a column
    'rel-mutual': [['path', { d: 'M4 8.5H20M16 4.5l4 4-4 4' }], ['path', { d: 'M20 15.5H4M8 11.5l-4 4 4 4' }]],
    'rel-ifollow': [['path', { d: 'M4 12H20M16 8l4 4-4 4' }]],
    'rel-followsme': [['path', { d: 'M20 12H4M8 8l-4 4 4 4' }]],
    back: [['path', { d: 'M19 12H5M11 6l-6 6 6 6' }]],
    close: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
    more: [['circle', { cx: 12, cy: 5, r: 1.4, fill: 'currentColor' }], ['circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor' }], ['circle', { cx: 12, cy: 19, r: 1.4, fill: 'currentColor' }]],
    edit: [['path', { d: 'M4 20h4L19.5 8.5l-4-4L4 16v4zM13.5 6.5l4 4' }]],
    share: [['circle', { cx: 18, cy: 5.5, r: 2.5 }], ['circle', { cx: 6, cy: 12, r: 2.5 }], ['circle', { cx: 18, cy: 18.5, r: 2.5 }], ['path', { d: 'M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1' }]],
    trash: [['path', { d: 'M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10 11v5M14 11v5' }]],
    file: [['path', { d: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4' }]],
    open: [['path', { d: 'M10 6H6v12h12v-4M14 5h5v5M19 5l-8 8' }]],
    check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
    paste: [['path', { d: 'M9 4.5h6v3H9zM9 6H5.5v14h13V6H15' }]],
    hash: [['path', { d: 'M9.5 4l-2 16M16.5 4l-2 16M4.5 9h16M3.5 15h16' }]],
    globe: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M3.5 12h17M12 3.5c-2.6 2.4-3.6 5.4-3.6 8.5s1 6.1 3.6 8.5M12 3.5c2.6 2.4 3.6 5.4 3.6 8.5s-1 6.1-3.6 8.5' }]],
    'import': [['path', { d: 'M12 4v11M7 10.5l5 5 5-5M5 19.5h14' }]],
    'export': [['path', { d: 'M12 15.5v-11M7 9l5-5 5 5M5 19.5h14' }]],
    pencil: [['path', { d: 'M5 19h3.5L18 9.5 14.5 6 5 15.5V19z' }]],
    link: [['path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' }]],
    help: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.6' }], ['circle', { cx: 12, cy: 16.6, r: 0.6, fill: 'currentColor' }]],
    shelf: [['path', { d: 'M5 4.5v15M9 4.5v15M13 5l4.5 14.5M4 19.5h16' }]],
    // the app's tesseract, its edges as thin sharp-cornered bands (filled, not stroked): My network
    tesseract: (function () { var t = tesseractPaths(21, 12, 12, 0.5); return [['path', { d: t.links + t.back + t.outer + t.inner, fill: 'currentColor', stroke: 'none' }]]; })(),
    // rows in two groups, each with a line on its left: the papers in boxes, or one by one
    groups: [['path', { d: 'M4 4.5v6M4 13.5v6' }], ['path', { d: 'M7.5 5.5h12.5M7.5 9.5h8M7.5 14.5h12.5M7.5 18.5h8' }]],
    // newest first: an arrow pointing down beside a stopwatch
    chrono: [['path', { d: 'M4.5 4v15.5M1.8 16.8l2.7 2.7 2.7-2.7' }], ['circle', { cx: 15, cy: 13.5, r: 6.5 }], ['path', { d: 'M13 4h4M15 4v3M15 13.5V10M20 7.5l1.2-1.2' }]],
    moon: [['path', { d: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z' }]],
    copy: [['path', { d: 'M9 9h10v11H9zM6 15H5V4h10v2' }]],
    folder: [['path', { d: 'M3.5 6.5h6l2 2h9v10h-17z' }]],
    // a page with a magnifier (finding papers) and a person with a magnifier (finding authors)
    paperSearch: [['path', { d: 'M13.5 20.5H6.5a1.5 1.5 0 0 1-1.5-1.5V5a1.5 1.5 0 0 1 1.5-1.5h7l4 4v3.5M8 8h5M8 11.5h3' }], ['circle', { cx: 16, cy: 16, r: 3.2 }], ['path', { d: 'M18.4 18.4l2.3 2.3' }]],
    personSearch: [['circle', { cx: 9.5, cy: 7.8, r: 3.3 }], ['path', { d: 'M3.5 19.5c.7-3.5 3.2-5.4 6-5.4 1 0 1.9.2 2.7.6' }], ['circle', { cx: 17, cy: 15.5, r: 3 }], ['path', { d: 'M19.2 17.7l2.2 2.3' }]],
    // an antenna mast sending both ways: share publicly
    dish: [['path', { d: 'M12 11v10M9.5 21h5' }], ['circle', { cx: '12', cy: '9', r: '1.7', fill: 'currentColor', stroke: 'none' }],
      ['path', { d: 'M8.8 5.8a4.5 4.5 0 0 0 0 6.4M15.2 5.8a4.5 4.5 0 0 1 0 6.4M6 3a8.4 8.4 0 0 0 0 12M18 3a8.4 8.4 0 0 1 0 12' }]],
    // an envelope, solid, the flap cut out: send privately
    envelope: [['path', { 'fill-rule': 'evenodd', fill: 'currentColor', stroke: 'none',
      d: 'M4.6 5.4h14.8a1.8 1.8 0 0 1 1.8 1.8v9.6a1.8 1.8 0 0 1-1.8 1.8H4.6a1.8 1.8 0 0 1-1.8-1.8V7.2a1.8 1.8 0 0 1 1.8-1.8zM3.9 6.9 12 12.4l8.1-5.5v1.9L12 14.3 3.9 8.8z' }]],
    // two lines joining into one: merge
    merge: [['path', { d: 'M6 3.5v4.2c0 3.3 6 4.4 6 8.3v4.5M18 3.5v4.2c0 3.3-6 4.4-6 8.3' }], ['path', { d: 'M8.6 17.9 12 21.2l3.4-3.3' }]],
    // a bound tome with clasp and studs: a journal
    tome: [['path', { d: 'M6.5 3h11a1.5 1.5 0 0 1 1.5 1.5v15a1.5 1.5 0 0 1-1.5 1.5h-11A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3z' }], ['path', { d: 'M7 3v18' }],
      ['path', { d: 'M19 10.5h1.6v3H19' }], ['path', { d: 'M13 8.2l2.3 3.3-2.3 3.3-2.3-3.3z' }],
      ['circle', { cx: '10', cy: '5.6', r: '.5', fill: 'currentColor' }], ['circle', { cx: '16.5', cy: '5.6', r: '.5', fill: 'currentColor' }],
      ['circle', { cx: '10', cy: '18.4', r: '.5', fill: 'currentColor' }], ['circle', { cx: '16.5', cy: '18.4', r: '.5', fill: 'currentColor' }]],
    // a scholar in a pointed hat and round glasses, holding a quill: an author
    scholar: [['path', { d: 'M6.2 6.9 9.4 1.4c.4-.7 1.4-.5 1.6.3l.4 1.6 1.6.5-1.3.4.9 2.7' }], ['path', { d: 'M3.8 7.4c1.4-.9 3.6-1.3 6.2-1.3s4.8.4 6.2 1.3' }],
      ['circle', { cx: '8.3', cy: '10', r: '1.5' }], ['circle', { cx: '11.7', cy: '10', r: '1.5' }], ['path', { d: 'M9.8 10h.4' }],
      ['path', { d: 'M6.6 9.4c.1 2.6 1.5 4.2 3.4 4.2s3.3-1.6 3.4-4.2' }], ['path', { d: 'M3.5 22c.4-4.4 2.9-7 6.5-7 1.9 0 3.5.7 4.6 2' }],
      ['path', { d: 'M14.2 21.5 20.6 10' }], ['path', { d: 'M20.6 10c-1.9.3-3.4 1.8-4 3.9 1.9-.3 3.4-1.8 4-3.9z', fill: 'currentColor' }]],
    // a magic wand with sparkles: organise with AI
    wand: [['path', { d: 'M4 20 14.5 9.5' }], ['path', { d: 'M13.2 8.2l2.6 2.6', 'stroke-width': '2.6' }],
      ['path', { d: 'M18 2.8v3.4M16.3 4.5h3.4M20.4 9.6v2.2M19.3 10.7h2.2M11.4 2.6v2M10.4 3.6h2' }]],
    // a quill pen writing: a note
    quill: [['path', { d: 'M7.4 16.1C8.6 9 13.6 4.3 20 3.6c-.4 2.4-1.3 4.6-2.6 6.4l-2.3.3 1.2 1.1c-2.2 2.5-5.2 4.2-8.9 4.7z' }],
      ['path', { d: 'M14.4 9.3 4.2 19.8' }], ['path', { d: 'M11 20.3c1-.7 2-.7 3 0s2 .7 3 0' }]],
    // a rolled scroll
    scroll: [['path', { d: 'M8 4.5h9a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-1V17a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5v-1H8z' }], ['path', { d: 'M10.5 10.5h3M10.5 13.5h3' }]],
    menu: [['path', { d: 'M4 7h16M4 12h16M4 17h16' }]],
    next: [['path', { d: 'M9.5 6l6 6-6 6' }]],
    // people linked to each other
    // My network (its tab too): three people (nodes) joined
    network: [['circle', { cx: 12, cy: 5, r: 2.2 }], ['circle', { cx: 5, cy: 17, r: 2.2 }], ['circle', { cx: 19, cy: 17, r: 2.2 }], ['path', { d: 'M10.8 6.9l-4.6 8.2M13.2 6.9l4.6 8.2M7.2 17h9.6' }]],
    // a public library: a building with columns
    hall: [['path', { d: 'M3.5 9L12 4.2 20.5 9zM6 11.5v6M10 11.5v6M14 11.5v6M18 11.5v6M3.5 20h17' }]],
    bell: [['path', { d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4' }]],
    refresh: [['path', { d: 'M19 12a7 7 0 1 1-2.1-5M19 4.5V8h-3.5' }]],
    restore: [['path', { d: 'M8.5 5.94A7 7 0 1 0 12 5M14.5 2.5L12 5l2.5 2.5' }]],   // a whole turn round
    down: [['path', { d: 'M6 9l6 6 6-6' }]],
    filter: [['path', { d: 'M3.5 5h17l-6.5 7.6v5.6l-4 2v-7.6z' }]],
    camera: [['path', { d: 'M4 8h3.5l1.5-2.5h6L16.5 8H20v11H4z' }], ['circle', { cx: 12, cy: 13.3, r: 3.4 }]],
    image: [['path', { d: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17' }], ['circle', { cx: 15.5, cy: 9, r: 1.3 }]],
    send: [['path', { d: 'M4 11.5L20 4l-5.5 16-3-6.5zM11.5 13.5L20 4' }]],
    person: [['circle', { cx: 12, cy: 8.5, r: 3.6 }], ['path', { d: 'M5 20c.8-3.8 3.6-5.8 7-5.8s6.2 2 7 5.8' }]],
    sparkle: [['path', { d: 'M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z' }], ['path', { d: 'M18.5 16v4M16.5 18h4' }]],
    tag: [['path', { d: 'M4 4.5h7.5l8.5 8.5-7 7-9-8.5z' }], ['circle', { cx: 8.3, cy: 8.6, r: 1.2, fill: 'currentColor' }]]
  };

  function icon(name, size) {
    var svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size || 22);
    svg.setAttribute('height', size || 22);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'icon');
    (ICONS[name] || []).forEach(function (shape) {
      var el = doc.createElementNS(SVG, shape[0]);
      if (shape[2]) el.textContent = shape[2];   // a text shape: its letters
      for (var k in shape[1]) if (Object.prototype.hasOwnProperty.call(shape[1], k)) el.setAttribute(k, shape[1][k]);
      svg.appendChild(el);
    });
    return svg;
  }

  /** The mark: the tesseract, in amber. */
  function mark(size) { return tesseract(size || 48, 'tesseract-mark'); }

  function iconButton(name, label, onclick, extraClass) {
    return h('button.icon-btn', { type: 'button', 'aria-label': label, title: label, onclick: onclick, 'class': extraClass || '' }, icon(name));
  }

  // ---------------------------------------------------------------- overlays

  var overlays = [];   // stack of { el, close }

  function layer() { return doc.getElementById('overlays'); }

  // the browser's Back button closes sheets and dialogs too: views.js listens (hooks.opened / hooks.closed)
  var hooks = { opened: null, closed: null };
  var FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function openOverlay(el, onClose) {
    var before = doc.activeElement;
    var entry = {
      el: el,
      close: function (fromHistory) {
        var i = overlays.indexOf(entry);
        if (i < 0) return;
        overlays.splice(i, 1);
        if (el.parentNode) el.parentNode.removeChild(el);
        if (onClose) onClose();
        // keyboard focus goes back where it was before the sheet opened
        if (before && before.focus && doc.body.contains(before)) { try { before.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
        if (hooks.closed) hooks.closed(entry, fromHistory === true);
      }
    };
    overlays.push(entry);
    dismissToast();
    layer().appendChild(el);
    // next frame: let the entry transition run, and move keyboard focus into the sheet (unless something there took it)
    root.requestAnimationFrame(function () {
      el.classList.add('is-open');
      if (!el.contains(doc.activeElement)) {
        // data-no-focus: the box itself takes the focus, so no text field (and no phone keyboard) opens at once
        var first = el.hasAttribute('data-no-focus') ? null : el.querySelector('input:not([type=hidden]):not([disabled]), textarea') || el.querySelector(FOCUSABLE);
        var box = el.firstChild;
        if (first && first.tagName !== 'BUTTON') { try { first.focus({ preventScroll: true }); } catch (e) { /* fine */ } }
        else if (box && box.focus) { if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1'); try { box.focus({ preventScroll: true }); } catch (e) { /* fine */ } }
      }
    });
    if (hooks.opened) hooks.opened(entry);
    return entry;
  }

  // Esc closes the top sheet; Tab stays inside it (a keyboard, on a computer)
  doc.addEventListener('keydown', function (e) {
    var top = overlays[overlays.length - 1];
    if (!top) return;
    if (e.key !== 'Tab') return;
    var items = Array.prototype.filter.call(top.el.querySelectorAll(FOCUSABLE), function (n) { return n.offsetParent !== null; });
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (!top.el.contains(doc.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  }, true);
  doc.addEventListener('keydown', function (e) {
    var top = overlays[overlays.length - 1];
    if (!top || e.key !== 'Escape' || top.locked || e.defaultPrevented) return;
    // in a text field Esc first leaves the field (an edit there may cancel itself on Esc)
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.value) { t.blur(); return; }
    e.preventDefault();
    top.close();
  });

  function overlayCount() { return overlays.length; }

  /** Close the top-most sheet or dialog. Returns true if there was one (used by the Android back button). */
  function closeTopOverlay(fromHistory) {
    for (var i = overlays.length - 1; i >= 0; i--) {
      if (overlays[i].locked) return true;
      overlays[i].close(fromHistory);
      return true;
    }
    return false;
  }

  /**
   * Bottom sheet. content: nodes. Returns { close }.
   * opts.title optional heading; opts.onClose runs when dismissed by any route.
   */
  function sheet(opts, content) {
    var entry;
    var box = h('div.sheet', { role: 'dialog', 'aria-modal': 'true' },
      h('div.sheet-grip', { 'aria-hidden': 'true' }),
      opts.title ? h('h2.sheet-title', opts.title) : null,
      content);
    var wrap = h('div.overlay.overlay-sheet', { 'data-no-focus': opts.noFocus ? '1' : null, onclick: function (e) { if (e.target === wrap) entry.close(); } }, box);
    entry = openOverlay(wrap, opts.onClose);
    return entry;
  }

  /**
   * A menu dropping down from a button, its right edge under the button's: content nodes. Closed by a tap outside it,
   * Esc or the back button, like a sheet. Returns { close }.
   */
  function dropdown(anchor, content, opts) {
    var entry;
    var r = anchor.getBoundingClientRect();
    var vw = root.innerWidth || doc.documentElement.clientWidth;   // the overlays cover the window (fixed)
    var box = h('div.dropdown', { role: 'menu' }, content);
    box.style.top = Math.round(r.bottom + 6) + 'px';
    box.style.right = Math.max(8, Math.round(vw - r.right)) + 'px';
    // opened by holding a finger down: the click that comes when it is lifted does not close it again
    var openedAt = Date.now();
    var wrap = h('div.overlay.overlay-dropdown', { onclick: function (e) { if (e.target === wrap && Date.now() - openedAt > 450) entry.close(); } }, box);
    entry = openOverlay(wrap, opts && opts.onClose);
    return entry;
  }

  /** A sheet listing actions: items = [{ icon, label, hint, danger, action }] */
  function actionSheet(title, items) {
    var entry;
    var list = h('div.actions');
    // { sep: true }: a line between groups (never first, last or twice)
    items = items.filter(Boolean).filter(function (it, i, a) { return !it.sep || (i > 0 && i < a.length - 1 && !a[i - 1].sep); });
    items.forEach(function (it) {
      if (!it) return;
      if (it.sep) { list.appendChild(h('hr.action-sep')); return; }
      list.appendChild(h('button.action', { type: 'button', 'class': it.danger ? 'is-danger' : '', onclick: function () { entry.close(); it.action(); } },
        it.icon ? icon(it.icon) : null,
        h('span.action-text', h('span.action-label', it.label), it.hint ? h('span.action-hint', it.hint) : null)));
    });
    entry = sheet({ title: title }, list);
    return entry;
  }

  /** Centered dialog with up to two buttons. opts: { title, body (string|node), confirm, cancel, danger, onConfirm, onClose (however it closes) } */
  function dialog(opts) {
    var entry;
    var buttons = h('div.dialog-buttons');
    if (opts.cancel !== false) {
      buttons.appendChild(h('button.btn.btn-quiet', { type: 'button', onclick: function () { entry.close(); if (opts.onCancel) opts.onCancel(); } }, opts.cancel || 'Cancel'));
    }
    if (opts.confirm) {
      buttons.appendChild(h('button.btn', { type: 'button', 'class': opts.danger ? 'btn-danger' : 'btn-primary', onclick: function () { entry.close(); if (opts.onConfirm) opts.onConfirm(); } }, opts.confirm));
    }
    var box = h('div.dialog', { role: 'alertdialog', 'aria-modal': 'true' },
      opts.title ? h('h2.dialog-title', opts.title) : null,
      typeof opts.body === 'string' ? h('p.dialog-body', opts.body) : h('div.dialog-body', opts.body),
      buttons);
    var wrap = h('div.overlay.overlay-dialog', { onclick: function (e) { if (e.target === wrap && opts.cancel !== false) entry.close(); } }, box);
    entry = openOverlay(wrap, opts.onClose);
    return entry;
  }

  /** Blocking progress note for work that takes a moment. Returns { set(text), close() }. */
  function busy(text) {
    var label = h('p.busy-text', text);
    var wrap = h('div.overlay.overlay-dialog', h('div.dialog.dialog-busy', { role: 'status' }, h('div.spinner', { 'aria-hidden': 'true' }), label));
    var entry = openOverlay(wrap);
    entry.locked = true;
    return {
      set: function (t) { label.textContent = t; },
      close: function () { entry.locked = false; entry.close(); }
    };
  }

  var toastTimer = null;

  function dismissToast() {
    var host = doc.getElementById('toasts');
    if (host) clear(host);
  }

  /** Short message at the bottom; optional single action button. */
  // Messages hidden for now (README, Hidden messages): a toast shows only when it says why something did not work, or
  // offers a button (Undo, Review). Tests that read every message set window.TESS_ALL_MESSAGES first.
  var TOOLTIPS = false;
  var NEEDED = /could ?n.t|cannot|can.t|not right|not the same|went wrong|failed|no longer exists|does not take|not found|is empty|look right|first\b|^enter |^type |^choose |^tick |^keep at least|needs? |at least|off during the tour|not during the tour|update the app|nothing to|no (free )?pdf|no doi|already (in|one of|follow|spelled|working)|there is a (keyword|concept)|no network|^no |no text/i;
  function toast(text, actionLabel, action) {
    if (!actionLabel && !root.TESS_ALL_MESSAGES && !NEEDED.test(String(text || ''))) return;
    var host = doc.getElementById('toasts');
    clear(host);
    if (toastTimer) root.clearTimeout(toastTimer);
    var el = h('div.toast', { role: 'status' }, h('span.toast-text', text),
      actionLabel ? h('button.toast-action', { type: 'button', onclick: function () { clear(host); action(); } }, actionLabel) : null);
    host.appendChild(el);
    toastTimer = root.setTimeout(function () { if (el.parentNode === host) host.removeChild(el); }, actionLabel ? 7000 : 3800);
  }

  /** A profile photo filling the screen; a tap anywhere (or Back) closes it. */
  function photoViewer(photo, name) {
    if (!photo || !/^data:image\/jpeg;base64,/.test(photo)) return null;
    var entry;
    var wrap = h('div.overlay.overlay-photo', { role: 'dialog', 'aria-modal': 'true', 'aria-label': name || 'Photo', onclick: function () { entry.close(); } },
      h('img.photo-full', { src: photo, alt: name || '' }),
      name ? h('p.photo-full-name', name) : null);
    entry = openOverlay(wrap);
    return entry;
  }

  TESS.dom = {
    hooks: hooks, overlayCount: overlayCount,
    h: h, clear: clear, icon: icon, mark: mark, placeholder: placeholder, tesseract: tesseract, avatar: avatar, iconButton: iconButton,
    tesseractBands: tesseractBands, tesseractGlow: tesseractGlow, tesseractSpinner: tesseractSpinner, sheet: sheet, dropdown: dropdown, actionSheet: actionSheet, dialog: dialog, photoViewer: photoViewer, busy: busy, toast: toast,
    closeTopOverlay: closeTopOverlay, hasOverlay: function () { return overlays.length > 0; }
  };
})(window);

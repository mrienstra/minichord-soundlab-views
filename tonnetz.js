/* tonnetz.js: a live Tonnetz for the Play view.
 *
 * The Tonnetz lays the twelve notes out on a triangular grid: across, each row
 * climbs in fifths (F C G D A E B, as the device's chord columns run); up and to
 * the right is a major third, down and to the right a minor third. Every
 * triangle is a triad, major pointing up (C E G) and minor pointing down (C E♭ G),
 * and two triangles that share an edge share two notes: moving between them
 * moves one note by a step. The three such moves have names (neo-Riemannian):
 *   P, parallel        C ↔ Cm   (the third moves by a semitone)
 *   R, relative        C ↔ Am   (the fifth moves by a tone)
 *   L, leading-tone    C ↔ Em   (the root moves by a semitone)
 * and a caption under the grid names each one as it is played.
 *
 * The grid repeats: every note is in it more than once. The chord lights one
 * copy, the most compact one (a triad its own triangle, a seventh two triangles
 * or a triangle and a note), and of those the one nearest the last chord held,
 * so a progression walks across the grid rather than jumping about. The
 * chord's other copies get a faint tint. Harp notes have no shape of their own,
 * so every copy of a plucked note is ringed. The last chord held leaves a fading
 * dashed outline, as the pitch circle's trail does.
 *
 * A move is named once the new chord has been steady a moment (NAME_MS), so the
 * in-between sets a chord change passes through are never named, and against
 * the steady chord before it; letting go keeps it named.
 *
 * Notes come from the raw note stream, counted per role, as circle.js counts
 * them; the root comes from the mirror's readout. Built once and then only
 * restyled: a note event changes classes and some text, and creates elements
 * only for the trail (a shape or two, removed when it has faded).
 */
(function (window) {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";

  // ---- the grid ---------------------------------------------------------------
  // A node is (i, j): i fifths and j major thirds up from C, so its pitch class is 7i + 4j.
  // It is drawn at x = i + j/2, y = -j (in rows of √3/2), so the grid is a rectangle of
  // rows: XMAX either side of the middle, ROWS rows, C in the middle of the middle row.
  const U = 46;                       // edge length, view-box units
  const RH = U * Math.sqrt(3) / 2;    // row height
  const NODE = 13;                    // node radius
  const PAD = NODE + 5;
  const XMAX = 4.5;
  const ROWS = [2, 1, 0, -1, -2];     // j, top row first
  const W = 2 * XMAX * U + 2 * PAD, H = (ROWS.length - 1) * RH + 2 * PAD;
  const SETTLE_MS = 150;   // a chord counts as held (for "nearest the last chord" and the trail) once up this long
  const NAME_MS = 50;      // a chord is steady (for naming moves) once unchanged this long: past the firmware's
                           // 14-17 ms voice steps, so a passing set is never named, short of a quick tap
  const EXPIRE_MS = 4000;  // silence after which the last chord no longer counts as the one before
  const TRAIL_MS = 1600;

  const pcAt = (i, j) => (((7 * i + 4 * j) % 12) + 12) % 12;
  const pcOf = midi => ((Math.round(midi) % 12) + 12) % 12;

  function buildGrid() {
    const nodes = [], at = new Map();
    ROWS.forEach(j => {
      for (let x = -XMAX; x <= XMAX + 1e-9; x += 0.5) {
        const i = x - j / 2;
        if (Math.abs(i - Math.round(i)) > 1e-9) continue;
        const n = { i: Math.round(i), j, x, y: -j * Math.sqrt(3) / 2, pc: pcAt(Math.round(i), j) };
        n.px = PAD + (x + XMAX) * U;
        n.py = PAD + (ROWS[0] - j) * RH;
        at.set(n.i + "," + n.j, nodes.length);
        nodes.push(n);
      }
    });
    const idx = (i, j) => at.get(i + "," + j);
    const edges = [], tris = [];
    nodes.forEach((n, a) => {
      // a fifth across, a major third up-right, a minor third down-right
      [[1, 0], [0, 1], [1, -1]].forEach(([di, dj]) => {
        const b = idx(n.i + di, n.j + dj);
        if (b != null) edges.push([a, b]);
      });
      const up = [a, idx(n.i + 1, n.j), idx(n.i, n.j + 1)];
      if (up.every(v => v != null)) tris.push({ nodes: up, minor: false, rootPc: n.pc });
      const down = [a, idx(n.i + 1, n.j), idx(n.i + 1, n.j - 1)];
      if (down.every(v => v != null)) tris.push({ nodes: down, minor: true, rootPc: n.pc });
    });
    return { nodes, edges, tris };
  }
  const GRID = buildGrid();
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ORIGIN = { x: 0, y: 0 };

  // The copy of a set of pitch classes to light: for each node on one of them, the nearest
  // node on each of the others makes a cluster, and the most compact cluster wins (a triad is
  // its triangle). Among equally compact ones, the one nearest the last chord held, note by
  // note (each node's distance to the nearest of the last chord's), so the notes two chords
  // share stay put and a progression walks across the grid: I, IV and V side by side in a
  // row. Left to itself that walk drifts off an edge, so a gentle pull toward the middle
  // (PULL per unit of distance) brings it back over a few chords, and a chord that recurs in
  // a loop lands on the same copy each time. Returns node indices.
  const PULL = 0.25;
  function nearness(ix, prev) {
    if (!prev || !prev.length) return 0;
    let sum = 0;
    ix.forEach(k => { sum += Math.min(...prev.map(p => dist(GRID.nodes[k], GRID.nodes[p]))); });
    return sum / ix.length;
  }
  function cluster(pcs, prev) {
    const want = [...pcs];
    let best = null, bestScore = Infinity;
    GRID.nodes.forEach((seed, s) => {
      if (!pcs.has(seed.pc)) return;
      const picked = [s];
      let spread = 0;
      want.forEach(pc => {
        if (pc === seed.pc) return;
        let bi = -1, bd = Infinity;
        GRID.nodes.forEach((n, k) => { if (n.pc === pc) { const d = dist(n, seed); if (d < bd - 1e-9) { bd = d; bi = k; } } });
        if (bi >= 0) { picked.push(bi); spread += bd; }
      });
      const score = spread * 100 + nearness(picked, prev) + PULL * dist(centroid(picked), ORIGIN);
      if (score < bestScore - 1e-9) { bestScore = score; best = picked; }
    });
    return best || [];
  }
  function centroid(ix) {
    if (!ix.length) return null;
    let x = 0, y = 0;
    ix.forEach(k => { x += GRID.nodes[k].x; y += GRID.nodes[k].y; });
    return { x: x / ix.length, y: y / ix.length };
  }

  // a set of three pitch classes as a major or minor triad: { rootPc, minor } or null
  function triadOf(pcs) {
    if (pcs.size !== 3) return null;
    for (const r of pcs) {
      if (pcs.has((r + 4) % 12) && pcs.has((r + 7) % 12)) return { rootPc: r, minor: false };
      if (pcs.has((r + 3) % 12) && pcs.has((r + 7) % 12)) return { rootPc: r, minor: true };
    }
    return null;
  }
  // the neo-Riemannian move from one triad to another, or null
  function moveOf(a, b) {
    if (!a || !b || a.minor === b.minor) return null;
    const maj = a.minor ? b : a, min = a.minor ? a : b;
    const d = ((min.rootPc - maj.rootPc) % 12 + 12) % 12;
    if (d === 0) return { letter: "P", word: "parallel" };
    if (d === 9) return { letter: "R", word: "relative" };
    if (d === 4) return { letter: "L", word: "leading-tone" };
    return null;
  }

  // labels: the pitch circle's, when it is loaded (one spelling rule in the app)
  const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  function label(pc, key, spelled) {
    const PC = window.PitchCircle;
    return PC && PC.label ? PC.label(pc, key, spelled) : SHARP_NAMES[pc];
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  }
  const ptsOf = ix => ix.map(k => GRID.nodes[k].px.toFixed(1) + "," + GRID.nodes[k].py.toFixed(1)).join(" ");

  function create() {
    const root = document.createElement("div");
    root.className = "tonnetz-panel";
    const svg = el("svg", { class: "tonnetz-svg", viewBox: `0 0 ${W.toFixed(1)} ${H.toFixed(1)}`, role: "img",
      "aria-label": "Tonnetz: the notes sounding on a grid of fifths and thirds, each triangle a triad" });
    root.appendChild(svg);

    const edgeLayer = el("g", { class: "tz-edges" }, svg);
    const triLayer = el("g", { class: "tz-tris" }, svg);
    const trailLayer = el("g", { class: "tz-trail" }, svg);
    const litEdgeLayer = el("g", { class: "tz-lit-edges" }, svg);
    const nodeLayer = el("g", { class: "tz-nodes" }, svg);

    const edges = GRID.edges.map(([a, b]) => {
      const A = GRID.nodes[a], B = GRID.nodes[b];
      const attrs = { x1: A.px.toFixed(1), y1: A.py.toFixed(1), x2: B.px.toFixed(1), y2: B.py.toFixed(1) };
      el("line", Object.assign({ class: "tz-edge" }, attrs), edgeLayer);
      return { a, b, line: el("line", Object.assign({ class: "tz-lit-edge" }, attrs), litEdgeLayer), on: false };
    });
    const tris = GRID.tris.map(t => ({ t, poly: el("polygon", { class: "tz-tri", points: ptsOf(t.nodes) }, triLayer), cls: "tz-tri" }));
    const nodes = GRID.nodes.map(n => {
      const g = el("g", { class: "tz-node", transform: `translate(${n.px.toFixed(1)} ${n.py.toFixed(1)})` }, nodeLayer);
      el("circle", { class: "tz-ring", cx: 0, cy: 0, r: NODE + 3.5 }, g);
      el("circle", { class: "tz-dot", cx: 0, cy: 0, r: NODE }, g);
      const text = el("text", { class: "tz-label", x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "central" }, g);
      text.textContent = SHARP_NAMES[n.pc];
      return { g, text, cls: "tz-node", name: SHARP_NAMES[n.pc] };
    });

    const caption = document.createElement("div");
    caption.className = "tonnetz-move";
    // (not a live region: it changes with every chord, and a screen reader would fall behind)
    root.appendChild(caption);

    const legend = document.createElement("div");
    legend.className = "circle-legend tonnetz-legend";
    legend.innerHTML = '<span class="k-chord">● <b>chord</b></span><span class="k-harp">○ <b>harp</b></span>'
      + '<span class="k-rhythm">● <b>rhythm</b></span><span class="k-root">◎ <b>root</b></span>';
    root.appendChild(legend);

    const approxNote = document.createElement("div");
    approxNote.className = "circle-approx";
    approxNote.textContent = "This tuning divides the octave finer than twelve: each note is shown at its nearest semitone.";
    approxNote.hidden = true;
    root.appendChild(approxNote);

    let key = 0;
    let speller = () => null;
    let chordIsRhythm = false;
    let chord = null;               // { name, rootPc } from the mirror's readout
    let trailOn = true;
    const sounding = { chord: new Map(), harp: new Map() };   // midi -> count
    let pcsKey = "";                // the chord's pitch classes, as last clustered
    let lit = [];                   // node indices of the chord's lit copy
    let litSince = 0;
    let held = null;                // { centroid, ix, triad } of the last chord held SETTLE_MS
    let trailT = null, trailAnims = [], trailShapes = [], trailIx = [];
    // naming moves: the last steady chord ({ key, pcs, triad, names: pc -> label }), when it
    // stopped sounding (null while it sounds), and the move into the chord after it
    let steady = null, steadyEnd = null, nameT = null;
    let move = null;            // { from, to, letter, word }, each end a steady chord
    let moveText = "";

    function byPc(bag) {
      const out = new Map();
      bag.forEach((n, midi) => { const pc = pcOf(midi); if (!out.has(pc)) out.set(pc, midi); });
      return out;
    }

    function setTrail(ix) {
      clearTimeout(trailT);
      trailT = null;
      trailAnims.forEach(a => a.cancel());
      trailAnims = [];
      trailShapes.forEach(s => s.remove());
      trailShapes = [];
      trailIx = [];
      if (!ix || !ix.length) return;
      // the triangles it filled, and its edges outside them (a seventh's hanging note, a dyad)
      const inIx = new Set(ix);
      const filled = GRID.tris.filter(t => t.nodes.every(k => inIx.has(k)));
      const shapes = filled.map(t => el("polygon", { class: "tz-trail-shape", points: ptsOf(t.nodes) }, trailLayer));
      GRID.edges.forEach(([a, b]) => {
        if (inIx.has(a) && inIx.has(b) && !filled.some(t => t.nodes.includes(a) && t.nodes.includes(b)))
          shapes.push(el("polyline", { class: "tz-trail-shape", points: ptsOf([a, b]) }, trailLayer));
      });
      trailShapes = shapes;
      trailIx = ix.slice();
      shapes.forEach(s => { if (s.animate) trailAnims.push(s.animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: TRAIL_MS, easing: "ease-in", fill: "forwards" })); });
      trailT = setTimeout(() => setTrail(null), TRAIL_MS);
    }

    function refresh() {
      const chordPcs = byPc(sounding.chord), harpPcs = byPc(sounding.harp);
      const pcs = new Set(chordPcs.keys());
      const k = [...pcs].sort((a, b) => a - b).join(",");
      if (k !== pcsKey) {
        // the chord changed: what was up long enough counts as held, and is where the new one
        // is looked for (a chord change passes through in-between sets as the firmware retunes
        // one voice at a time, 14 to 17 ms apart, and those mustn't move the anchor)
        const now = Date.now();
        if (lit.length && now - litSince >= SETTLE_MS) {
          const prevPcs = new Set(lit.map(ix => GRID.nodes[ix].pc));
          const prev = { centroid: centroid(lit), ix: lit.slice(), triad: chordIsRhythm ? null : triadOf(prevPcs) };
          if (trailOn && !chordIsRhythm && lit.length >= 2) setTrail(prev.ix);
          held = prev;
        }
        pcsKey = k;
        lit = pcs.size ? cluster(pcs, held && held.ix) : [];
        litSince = now;
        // naming: a chord is named against the one before once it has been steady NAME_MS
        clearTimeout(nameT);
        nameT = null;
        if (steady && steadyEnd == null && steady.key !== k) steadyEnd = now;
        if (pcs.size) nameT = setTimeout(() => steadied(k), NAME_MS);
      }
      const inLit = new Set(lit);
      const rootPc = chord && chord.rootPc != null ? chord.rootPc : null;
      nodes.forEach((n, ix) => {
        const pc = GRID.nodes[ix].pc;
        const here = inLit.has(ix), inChord = chordPcs.has(pc), inHarp = harpPcs.has(pc);
        const cls = "tz-node"
          + (here ? (chordIsRhythm ? " is-rhythm" : " is-chord") : inChord ? " is-tint" : "")
          + (inHarp ? " is-harp" : "")
          + (here && rootPc === pc ? " is-root" : "");
        if (cls !== n.cls) { n.cls = cls; n.g.setAttribute("class", cls); }
        const role = inChord ? "chord" : inHarp ? "harp" : null;
        const name = label(pc, key, role ? speller(role, (role === "chord" ? chordPcs : harpPcs).get(pc)) : null);
        if (name !== n.name) { n.name = name; n.text.textContent = name; }
      });
      edges.forEach(e => {
        const on = inLit.has(e.a) && inLit.has(e.b);
        if (on !== e.on) { e.on = on; e.line.setAttribute("class", "tz-lit-edge" + (on ? " is-on" : "")); }
      });
      tris.forEach(t => {
        const on = t.t.nodes.every(ix => inLit.has(ix));
        const cls = "tz-tri" + (on ? (chordIsRhythm ? " is-rhythm" : " is-on") : "");
        if (cls !== t.cls) { t.cls = cls; t.poly.setAttribute("class", cls); }
      });
      root.classList.toggle("is-rhythm", chordIsRhythm);
      // the steady chord sounding keeps its names as the lit nodes spell them (the spelling can
      // catch up a moment after the notes), and the caption with them
      if (steady && steady.key === pcsKey) { steady.names = litNames(); renderMove(); }
    }
    // pitch class -> the label its lit node wears
    function litNames() {
      const out = new Map();
      lit.forEach(ix => out.set(GRID.nodes[ix].pc, nodes[ix].name));
      return out;
    }
    // the chord sounding has been steady NAME_MS: name the move from the steady chord before it,
    // if that was a triad a P, L or R away and it hasn't been silent for EXPIRE_MS
    function steadied(k) {
      nameT = null;
      if (k !== pcsKey || !k) return;
      const pcs = new Set(k.split(",").map(Number));
      const cur = { key: k, pcs, triad: chordIsRhythm ? null : triadOf(pcs), names: litNames() };
      const prev = steady;
      steady = cur;
      if (prev && prev.key === k) { prev.names = cur.names; steady = prev; steadyEnd = null; return; }   // the same chord again
      const fresh = prev && !(steadyEnd != null && Date.now() - steadyEnd > EXPIRE_MS);
      steadyEnd = null;
      const mv = fresh ? moveOf(prev.triad, cur.triad) : null;
      move = mv ? Object.assign({ from: prev, to: cur }, mv) : null;
      renderMove();
    }
    function renderMove() {
      let text = "";
      if (move) {
        const { from, to } = move;
        const nm = (c, pc) => c.names.get(pc) || label(pc, key, null);
        const name = c => nm(c, c.triad.rootPc) + (c.triad.minor ? "m" : "");
        // the notes kept, root, third, fifth of the new chord
        const kept = [...to.pcs].filter(pc => from.pcs.has(pc)).sort((a, b) => ((a - to.triad.rootPc + 12) % 12) - ((b - to.triad.rootPc + 12) % 12));
        const gone = [...from.pcs].find(pc => !to.pcs.has(pc)), came = [...to.pcs].find(pc => !from.pcs.has(pc));
        text = `${name(from)} → ${name(to)}: ${move.letter}, ${move.word}. ${kept.map(pc => nm(to, pc)).join(" and ")} stay, ${nm(from, gone)} moves to ${nm(to, came)}.`;
      }
      if (text !== moveText) { moveText = text; caption.textContent = text; }
    }
    refresh();

    return {
      el: root,
      setSpeller(fn) { speller = typeof fn === "function" ? fn : (() => null); },
      reflow() { refresh(); },
      setRhythm(on) { on = !!on; if (on === chordIsRhythm) return; chordIsRhythm = on; refresh(); },
      setKey(k) { const kk = Math.max(0, Math.min(20, k | 0)); if (kk === key) return; key = kk; refresh(); },
      setTrail(on) { trailOn = !!on; if (!trailOn) setTrail(null); },
      setApprox(on) { approxNote.hidden = !on; },
      setChord(c) {
        chord = c ? { name: String(c.name || ""), rootPc: Number.isFinite(c.rootPc) ? pcOf(c.rootPc) : null } : null;
        refresh();
      },
      noteOn(role, midi) {
        const bag = role === "harp" ? sounding.harp : sounding.chord;
        bag.set(midi, (bag.get(midi) || 0) + 1);
        refresh();
      },
      noteOff(role, midi) {
        const bag = role === "harp" ? sounding.harp : sounding.chord;
        const n = (bag.get(midi) || 0) - 1;
        if (n > 0) bag.set(midi, n); else bag.delete(midi);
        refresh();
      },
      clear() {
        sounding.chord.clear(); sounding.harp.clear();
        refresh();
        clearTimeout(nameT); nameT = null;
        steady = null; steadyEnd = null; move = null;
        renderMove();
      },
      // for the harness: what is lit, without reading the DOM
      _state() {
        return {
          lit: lit.map(ix => ({ pc: GRID.nodes[ix].pc, i: GRID.nodes[ix].i, j: GRID.nodes[ix].j })),
          nodes: nodes.map(n => n.cls), labels: nodes.map(n => n.name),
          tris: tris.filter(t => / is-on| is-rhythm/.test(t.cls)).map(t => ({ rootPc: t.t.rootPc, minor: t.t.minor })),
          litEdges: edges.filter(e => e.on).length, trail: trailShapes.length, trailAt: trailIx.map(ix => ({ pc: GRID.nodes[ix].pc, i: GRID.nodes[ix].i, j: GRID.nodes[ix].j })),
          move: moveText,
        };
      },
    };
  }

  window.Tonnetz = { create, _internals: { GRID, pcAt, cluster, triadOf, moveOf } };
})(window);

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
 * and a caption under the grid describes each change of chord as it is played:
 * these three by name, any other by how far the root moved, and for all of them
 * which notes stayed and which moved.
 *
 * The grid is laid out by the key: the tonic in the middle of the middle row, so a
 * change of key relabels the notes and nothing moves. Every note is on the grid
 * more than once, so each of the device's seven chord columns has a seat: the
 * root's copy its chords are drawn from. In C, F C G sit side by side in the middle
 * row and D A E B in the row above, a block of six triangles holding the key's
 * six major and minor chords (shaded faintly), and a chord lights the most compact
 * shape that holds its root's seat. So a chord is always in the same place in its
 * key; a column's major and minor share their root and fifth (the major points up
 * from that edge, the minor down: switching row is a P move); a seventh is two
 * triangles or a triangle and a tail; a diminished, augmented or sus chord is a
 * straight line, drawn as a bar. A root outside the key sits where both its major
 * and minor triangles fit, beside as many seats as it can be.
 *
 * Seven seats in a block means one seam: ii's D (on the left, beside IV) and V's D
 * (on the right) are different copies, so ii to V jumps. When a note stays but is
 * drawn somewhere else, a fading arc links its two copies.
 *
 * "Follow" (setPlace) is the other way to place: a chord in the key still sits in
 * its seat, but a chord outside it is drawn as near the last chord held as it can
 * be, so a run of chromatic moves walks across the grid rather than hopping
 * between fixed places.
 *
 * The chord's other copies get a faint tint. A harp note rings the copy nearest
 * the chord (or the key's block, with no chord). The last chord held leaves a
 * fading dashed outline, as the pitch circle's trail does.
 *
 * A change is described once the new chord has been steady a moment (NAME_MS), so
 * the in-between sets a chord change passes through never are, and against the
 * steady chord before it; letting go keeps it described.
 *
 * Notes come from the raw note stream, counted per role, as circle.js counts
 * them. What chord they make is read from the notes themselves (the readout's
 * root settles only what the notes leave open, C6 or Am7), so a readout a moment
 * behind or ahead of them never misnames or misplaces one; the transpose comes
 * from the patch and, as each chord sounds, from the readout.
 * Built once and then only restyled: a note event changes classes and some text,
 * and creates elements only for the trail and the arcs (removed once faded).
 */
(function (window) {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";

  // ---- the grid ---------------------------------------------------------------
  // A node is (i, j): i fifths and j major thirds up from the tonic, so it is that many
  // semitones up from it (7i + 4j, its "rel"). It is drawn at x = i + j/2, y = -j (in rows
  // of √3/2), so the grid is a rectangle of rows: XMAX either side of the middle, ROWS
  // rows, the tonic in the middle of the middle row.
  const U = 46;                       // edge length, view-box units
  const RH = U * Math.sqrt(3) / 2;    // row height
  const NODE = 13;                    // node radius
  const PAD = NODE + 5;
  const XMAX = 4.5;
  const ROWS = [2, 1, 0, -1, -2];     // j, top row first
  const W = 2 * XMAX * U + 2 * PAD, H = (ROWS.length - 1) * RH + 2 * PAD;
  const SETTLE_MS = 150;   // a chord counts as held (for the trail and "follow") once up this long
  const NAME_MS = 50;      // a chord is steady (for describing changes) once unchanged this long: past the
                           // firmware's 14-17 ms voice steps, so a passing set is never described, short of a quick tap
  const EXPIRE_MS = 4000;  // silence after which the last chord no longer counts as the one before
  const TRAIL_MS = 1600;
  const LINK_MS = 2200;    // the arc between two copies of a note that stayed lingers a little longer

  const pcAt = (i, j) => (((7 * i + 4 * j) % 12) + 12) % 12;
  const pcOf = midi => ((Math.round(midi) % 12) + 12) % 12;
  const mod12 = n => ((n % 12) + 12) % 12;

  function buildGrid() {
    const nodes = [], at = new Map();
    ROWS.forEach(j => {
      for (let x = -XMAX; x <= XMAX + 1e-9; x += 0.5) {
        const i = x - j / 2;
        if (Math.abs(i - Math.round(i)) > 1e-9) continue;
        const n = { i: Math.round(i), j, x, y: -j * Math.sqrt(3) / 2, rel: pcAt(Math.round(i), j) };
        n.px = PAD + (x + XMAX) * U;
        n.py = PAD + (ROWS[0] - j) * RH;
        at.set(n.i + "," + n.j, nodes.length);
        nodes.push(n);
      }
    });
    const idx = (i, j) => at.get(i + "," + j);
    const edges = [], tris = [];
    const adj = nodes.map(() => new Set());
    nodes.forEach((n, a) => {
      // a fifth across, a major third up-right, a minor third down-right
      [[1, 0], [0, 1], [1, -1]].forEach(([di, dj]) => {
        const b = idx(n.i + di, n.j + dj);
        if (b != null) { edges.push([a, b]); adj[a].add(b); adj[b].add(a); }
      });
      const up = [a, idx(n.i + 1, n.j), idx(n.i, n.j + 1)];
      if (up.every(v => v != null)) tris.push({ nodes: up, minor: false, rootRel: n.rel });
      const down = [a, idx(n.i + 1, n.j), idx(n.i + 1, n.j - 1)];
      if (down.every(v => v != null)) tris.push({ nodes: down, minor: true, rootRel: n.rel });
    });
    const byRel = Array.from({ length: 12 }, () => []);
    nodes.forEach((n, k) => byRel[n.rel].push(k));
    return { nodes, edges, tris, adj, idx, byRel };
  }
  const GRID = buildGrid();
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const distK = (a, b) => dist(GRID.nodes[a], GRID.nodes[b]);
  function centroid(ix) {
    if (!ix.length) return null;
    let x = 0, y = 0;
    ix.forEach(k => { x += GRID.nodes[k].x; y += GRID.nodes[k].y; });
    return { x: x / ix.length, y: y / ix.length };
  }

  // ---- seats ------------------------------------------------------------------
  // The seven columns' roots, as semitones above the tonic, and where each sits: IV I V in
  // the middle row, ii vi iii vii above, so the six triangles between them are the key's
  // six major and minor chords (ii IV vi I iii V, each sharing an edge with the next).
  const DIATONIC = new Set([0, 2, 4, 5, 7, 9, 11]);
  const SEAT_IJ = { 5: [-1, 0], 0: [0, 0], 7: [1, 0], 2: [-2, 1], 9: [-1, 1], 4: [0, 1], 11: [1, 1] };
  const SEAT = new Array(12);
  Object.keys(SEAT_IJ).forEach(r => { SEAT[r] = GRID.idx(SEAT_IJ[r][0], SEAT_IJ[r][1]); });
  const SEATS = new Set(Object.keys(SEAT_IJ).map(r => SEAT[r]));
  const BLOCK = centroid([...SEATS]);

  // a root outside the key: a copy with room for both its triangles, beside as many seats as
  // can be (B♭ beside F and D, E♭ under C and G, A♭ under C and F), then the nearest the block
  {
    const fits = k => { const n = GRID.nodes[k]; return [[1, 0], [0, 1], [1, -1]].every(([di, dj]) => GRID.idx(n.i + di, n.j + dj) != null); };
    for (let r = 0; r < 12; r++) {
      if (SEAT[r] != null) continue;
      let best = -1, bestScore = Infinity;
      GRID.byRel[r].forEach(k => {
        if (!fits(k)) return;
        const beside = [...GRID.adj[k]].filter(n => SEATS.has(n)).length;
        const score = -beside * 10 + dist(GRID.nodes[k], BLOCK);
        if (score < bestScore - 1e-9) { bestScore = score; best = k; }
      });
      SEAT[r] = best;
    }
  }

  // The most compact shape holding the seat: the seat's note there, each other note at
  // one of its copies near it, and of all the ways to pick them the one with the least
  // distance between every pair of notes (a triad its triangle, a diminished triad its
  // line). Ties go to the shape nearer the block. rels: distinct semitones above the tonic.
  const NEAR = 3;          // copies further than this from the seat are never the compact ones
  const MAX_TRIES = 4096;  // past this many combinations (eight notes or so), each note takes its nearest copy
  function shapeAt(rels, seat) {
    const r0 = GRID.nodes[seat].rel;
    const cands = rels.filter(r => r !== r0).map(r => {
      const all = GRID.byRel[r].slice().sort((a, b) => distK(a, seat) - distK(b, seat) || a - b);
      const near = all.filter(k => distK(k, seat) <= NEAR + 1e-9);
      return (near.length ? near : all).slice(0, 4);
    });
    const spreadOf = ix => { let s = 0; for (let a = 0; a < ix.length; a++) for (let b = a + 1; b < ix.length; b++) s += distK(ix[a], ix[b]); return s; };
    if (cands.reduce((p, c) => p * c.length, 1) > MAX_TRIES) {
      const ix = [seat, ...cands.map(c => c[0])];
      return { ix, spread: spreadOf(ix) };
    }
    let best = null, bestSpread = Infinity, bestNear = Infinity;
    const pick = [seat];
    (function walk(n) {
      if (n === cands.length) {
        const s = spreadOf(pick);
        if (s > bestSpread + 1e-9) return;
        const near = dist(centroid(pick), BLOCK);
        if (s < bestSpread - 1e-9 || near < bestNear - 1e-9) { bestSpread = s; bestNear = near; best = pick.slice(); }
        return;
      }
      for (const k of cands[n]) { pick.push(k); walk(n + 1); pick.pop(); }
    })(0);
    return { ix: best, spread: bestSpread };
  }
  // A chord's place by the key: its root's seat. With no root to go on (the readout behind
  // the notes, a passing set), each note's seat is tried and the most compact shape wins.
  function homeOf(rels, rootRel) {
    if (!rels.length) return [];
    if (rootRel != null && rels.includes(rootRel)) return shapeAt(rels, SEAT[rootRel]).ix;
    let best = null, bestScore = Infinity;
    rels.slice().sort((a, b) => a - b).forEach(r => {
      const s = shapeAt(rels, SEAT[r]);
      const score = s.spread * 100 + dist(centroid(s.ix), BLOCK);
      if (score < bestScore - 1e-9) { bestScore = score; best = s.ix; }
    });
    return best;
  }

  // the key's six major and minor chords, each where it is drawn (G's triangle takes the D
  // beside it, not ii's seat): shaded, so the key's place on the grid shows before a note
  const HOME_TRIS = new Set();
  [[5, 4], [0, 4], [7, 4], [2, 3], [9, 3], [4, 3]].forEach(([r, third]) => {
    const ix = shapeAt([r, (r + third) % 12, (r + 7) % 12], SEAT[r]).ix;
    GRID.tris.forEach((t, k) => { if (t.nodes.every(n => ix.includes(n))) HOME_TRIS.add(k); });
  });

  // "Follow", for a chord outside the key: for each node on one of its notes, the nearest
  // node on each of the others makes a cluster, and the most compact cluster wins; among
  // equally compact ones, the one nearest the last chord held, note by note (each node's
  // distance to the nearest of the last chord's), so the notes two chords share stay put. A
  // gentle pull toward the block (PULL per unit of distance) keeps a long walk on the grid.
  const PULL = 0.25;
  function nearness(ix, prev) {
    if (!prev || !prev.length) return 0;
    let sum = 0;
    ix.forEach(k => { sum += Math.min(...prev.map(p => distK(k, p))); });
    return sum / ix.length;
  }
  function cluster(rels, prev) {
    const want = new Set(rels);
    let best = null, bestScore = Infinity;
    GRID.nodes.forEach((seed, s) => {
      if (!want.has(seed.rel)) return;
      const picked = [s];
      let spread = 0;
      want.forEach(r => {
        if (r === seed.rel) return;
        let bi = -1, bd = Infinity;
        GRID.byRel[r].forEach(k => { const d = dist(GRID.nodes[k], seed); if (d < bd - 1e-9) { bd = d; bi = k; } });
        if (bi >= 0) { picked.push(bi); spread += bd; }
      });
      const score = spread * 100 + nearness(picked, prev) + PULL * dist(centroid(picked), BLOCK);
      if (score < bestScore - 1e-9) { bestScore = score; best = picked; }
    });
    return best || [];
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
  // The chords the device plays, by their notes above the root, with the readout's names for
  // them (devicemap's TYPE_NAME), so a chord can be named from the notes sounding rather than
  // from the readout, which can be a moment behind (or ahead of) them.
  const SHAPES = {
    "0,4,7": "", "0,3,7": "m", "0,3,6": "dim", "0,4,8": "aug", "0,5,7": "sus4", "0,2,7": "sus2",
    "0,4,7,10": "7", "0,4,7,11": "maj7", "0,3,7,10": "m7", "0,4,7,9": "6", "0,3,7,9": "m6",
    "0,3,6,9": "°7", "0,3,6,10": "m7♭5", "0,5,7,10": "7sus4",
    "0,2,4,7,11": "maj9", "0,2,3,7,10": "m9", "0,2,4,7": "add9", "0,2,4,7,9": "6/9",
  };
  const shapeKey = (pcs, r) => [...pcs].map(pc => mod12(pc - r)).sort((a, b) => a - b).join(",");
  // What a set of pitch classes is: { rootPc, suffix } (suffix null for a set that isn't one of
  // SHAPES), or null with no root to go on. A major or minor triad is its own root. Otherwise the
  // readout's root, when the notes are a chord on it (it tells C6 from Am7, the same notes),
  // and failing that the note with the most of a third, a fifth (perfect, or diminished over a
  // minor third) and a seventh above it, preferring one the notes make a chord on (G B D F is
  // G7; C E G B is Cmaj7, not E-something; B D F is Bdim).
  function identify(pcs, readoutRoot) {
    if (!pcs.size) return null;
    const t = triadOf(pcs);
    if (t) return { rootPc: t.rootPc, suffix: t.minor ? "m" : "" };
    if (readoutRoot != null && pcs.has(readoutRoot) && SHAPES[shapeKey(pcs, readoutRoot)] != null)
      return { rootPc: readoutRoot, suffix: SHAPES[shapeKey(pcs, readoutRoot)] };
    const scored = [...pcs].sort((a, b) => a - b).map(r => {
      const has = iv => pcs.has((r + iv) % 12);
      return { r, score: (has(3) || has(4) ? 1 : 0) + (has(7) || (has(3) && has(6)) ? 1 : 0) + (has(10) || has(11) ? 1 : 0) };
    }).sort((a, b) => b.score - a.score);
    const named = scored.find(c => SHAPES[shapeKey(pcs, c.r)] != null);
    if (named) return { rootPc: named.r, suffix: SHAPES[shapeKey(pcs, named.r)] };
    return scored[0].score >= 2 ? { rootPc: scored[0].r, suffix: null } : null;
  }
  // the neo-Riemannian move from one triad to another, or null
  function moveOf(a, b) {
    if (!a || !b || a.minor === b.minor) return null;
    const maj = a.minor ? b : a, min = a.minor ? a : b;
    const d = mod12(min.rootPc - maj.rootPc);
    if (d === 0) return { letter: "P", word: "parallel" };
    if (d === 9) return { letter: "R", word: "relative" };
    if (d === 4) return { letter: "L", word: "leading-tone" };
    return null;
  }
  // how far the root moved, in plain words (pitch classes: up a fifth is down a fourth too;
  // each interval is named the way it is usually heard)
  const MOTION = [null, "up a half step", "up a whole step", "up a minor third", "up a major third", "up a fourth",
    "a tritone away", "up a fifth", "down a major third", "down a minor third", "down a whole step", "down a half step"];
  const listOf = xs => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);

  // labels: the pitch circle's, when it is loaded (one spelling rule in the app)
  const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  function label(pc, key, spelled) {
    const PC = window.PitchCircle;
    return PC && PC.label ? PC.label(pc, key, spelled) : SHARP_NAMES[pc];
  }
  // the key's tonic as a pitch class: staff.js holds the table (one reading of the key in the app)
  const tonicOfKey = key => { const S = window.Staff; return S && S.tonicOf ? S.tonicOf(key) : 0; };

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
    // the settings gear's corner (soundlab.js fills it): the grid's top row stops half an
    // edge short of the side, which leaves the corner empty at most widths (on a narrow
    // panel the CSS moves the grid down out of its way)
    const controls = document.createElement("div");
    controls.className = "circle-controls tonnetz-controls";
    root.appendChild(controls);
    const svg = el("svg", { class: "tonnetz-svg", viewBox: `0 0 ${W.toFixed(1)} ${H.toFixed(1)}`, role: "img",
      "aria-label": "Tonnetz: the notes sounding on a grid of fifths and thirds, each triangle a triad" });
    root.appendChild(svg);

    const edgeLayer = el("g", { class: "tz-edges" }, svg);
    const triLayer = el("g", { class: "tz-tris" }, svg);
    const trailLayer = el("g", { class: "tz-trail" }, svg);
    const litEdgeLayer = el("g", { class: "tz-lit-edges" }, svg);
    const nodeLayer = el("g", { class: "tz-nodes" }, svg);
    const linkLayer = el("g", { class: "tz-links" }, svg);   // over the nodes: an arc crosses the grid

    const edges = GRID.edges.map(([a, b]) => {
      const A = GRID.nodes[a], B = GRID.nodes[b];
      const attrs = { x1: A.px.toFixed(1), y1: A.py.toFixed(1), x2: B.px.toFixed(1), y2: B.py.toFixed(1) };
      el("line", Object.assign({ class: "tz-edge" }, attrs), edgeLayer);
      return { a, b, line: el("line", Object.assign({ class: "tz-lit-edge" }, attrs), litEdgeLayer), on: false };
    });
    const tris = GRID.tris.map((t, k) => {
      const base = "tz-tri" + (HOME_TRIS.has(k) ? " is-home" : "");
      return { t, base, poly: el("polygon", { class: base, points: ptsOf(t.nodes) }, triLayer), cls: base };
    });
    const nodes = GRID.nodes.map(n => {
      const g = el("g", { class: "tz-node", transform: `translate(${n.px.toFixed(1)} ${n.py.toFixed(1)})` }, nodeLayer);
      el("circle", { class: "tz-ring", cx: 0, cy: 0, r: NODE + 3.5 }, g);
      el("circle", { class: "tz-dot", cx: 0, cy: 0, r: NODE }, g);
      const text = el("text", { class: "tz-label", x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "central" }, g);
      return { g, text, cls: "tz-node", name: "" };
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
    let keyShift = 0;               // the semitones transpose moves the sound from the key as fingered
    let tonic = 0;                  // the key as it sounds: the pitch class in the middle
    let speller = () => null;
    let chordIsRhythm = false;
    let chord = null;               // { rootPc } from the mirror's readout
    let trailOn = true;
    let follow = false;             // place chords outside the key near the last one (setPlace)
    const sounding = { chord: new Map(), harp: new Map() };   // midi -> count
    let pcsKey = "";                // the chord's pitch classes, as last seen
    let placedKey = "";             // ...with the root, tonic and placing they were placed by
    let lit = [];                   // node indices of the chord's lit copy
    let litSince = 0;
    let held = null;                // { ix } of the last chord held SETTLE_MS
    let harpIx = [];                // the copies the harp's notes ring
    let trailT = null, trailAnims = [], trailShapes = [], trailIx = [];
    let linkT = null, linkAnims = [], linkShapes = [], links = [];
    // describing changes: the last steady chord ({ key, pcs, triad, rootPc, name, names, ix }),
    // when it stopped sounding (null while it sounds), and the change into the chord after it
    let steady = null, steadyEnd = null, nameT = null;
    let move = null;            // { from, to, at }, each end a steady chord, at when it was made
    let moveText = "";

    const pcOfNode = k => (GRID.nodes[k].rel + tonic) % 12;
    const relOf = pc => mod12(pc - tonic);

    function byPc(bag) {
      const out = new Map();
      bag.forEach((n, midi) => { const pc = pcOf(midi); if (!out.has(pc)) out.set(pc, midi); });
      return out;
    }
    function retonic() {
      const t = mod12(tonicOfKey(key) + Math.round(keyShift || 0));
      if (t === tonic) return;
      tonic = t;
      // positions on the old layout mean other notes on this one: no trail, arcs or following from them
      setTrail(null); setLinks(null);
      held = null;
      if (steady) steady.ix = [];
    }

    // fading shapes: the trail (where the last chord was) and the arcs (a note kept but redrawn)
    function fade(shapes, anims, ms) {
      shapes.forEach(s => { if (s.animate) anims.push(s.animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: ms, easing: "ease-in", fill: "forwards" })); });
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
      // the triangles it filled, and its edges outside them (a seventh's tail, a line chord)
      const inIx = new Set(ix);
      const filled = GRID.tris.filter(t => t.nodes.every(k => inIx.has(k)));
      const shapes = filled.map(t => el("polygon", { class: "tz-trail-shape", points: ptsOf(t.nodes) }, trailLayer));
      GRID.edges.forEach(([a, b]) => {
        if (inIx.has(a) && inIx.has(b) && !filled.some(t => t.nodes.includes(a) && t.nodes.includes(b)))
          shapes.push(el("polyline", { class: "tz-trail-shape", points: ptsOf([a, b]) }, trailLayer));
      });
      trailShapes = shapes;
      trailIx = ix.slice();
      fade(shapes, trailAnims, TRAIL_MS);
      trailT = setTimeout(() => setTrail(null), TRAIL_MS);
    }
    // pairs: [[from node, to node]], one per note that stayed but is drawn somewhere else
    function setLinks(pairs) {
      clearTimeout(linkT);
      linkT = null;
      linkAnims.forEach(a => a.cancel());
      linkAnims = [];
      linkShapes.forEach(s => s.remove());
      linkShapes = [];
      links = [];
      if (!pairs || !pairs.length) return;
      linkShapes = pairs.map(([a, b]) => {
        const A = GRID.nodes[a], B = GRID.nodes[b];
        // an arc bowed upward, high enough to pass between the rows rather than through the
        // labels on the way; downward if up would leave the grid (two copies of a note are
        // never one above the other, so there is always an up)
        const mx = (A.px + B.px) / 2, my = (A.py + B.py) / 2, dx = B.px - A.px, dy = B.py - A.py;
        let nx = -dy, ny = dx;
        if (ny > 0) { nx = -nx; ny = -ny; }
        const len = Math.hypot(nx, ny) || 1, bow = 0.4 * Math.hypot(dx, dy);
        let cx = mx + nx / len * bow, cy = my + ny / len * bow;
        if ((my + cy) / 2 < PAD / 2) { cx = mx - nx / len * bow; cy = my - ny / len * bow; }   // the curve peaks halfway to its control point
        return el("path", { class: "tz-link", d: `M${A.px.toFixed(1)},${A.py.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${B.px.toFixed(1)},${B.py.toFixed(1)}` }, linkLayer);
      });
      links = pairs.map(p => p.slice());
      fade(linkShapes, linkAnims, LINK_MS);
      linkT = setTimeout(() => setLinks(null), LINK_MS);
    }

    function place(rels, rootRel) {
      if (follow && held && held.ix.length && !rels.every(r => DIATONIC.has(r))) return cluster(rels, held.ix);
      return homeOf(rels, rootRel);
    }

    function refresh() {
      const chordPcs = byPc(sounding.chord), harpPcs = byPc(sounding.harp);
      const pcs = new Set(chordPcs.keys());
      const k = [...pcs].sort((a, b) => a - b).join(",");
      if (k !== pcsKey) {
        // the chord changed: what was up long enough counts as held (a chord change passes
        // through in-between sets as the firmware retunes one voice at a time, 14 to 17 ms
        // apart, and those mustn't leave trails or be followed)
        const now = Date.now();
        if (lit.length && now - litSince >= SETTLE_MS) {
          if (trailOn && !chordIsRhythm && lit.length >= 2) setTrail(lit);
          held = { ix: lit.slice() };
        }
        pcsKey = k;
        litSince = now;
        // describing: a chord is described against the one before once it has been steady NAME_MS
        clearTimeout(nameT);
        nameT = null;
        if (steady && steadyEnd == null && steady.key !== k) steadyEnd = now;
        if (pcs.size) nameT = setTimeout(() => steadied(k), NAME_MS);
      }
      // the root: what the notes are (identify), the readout's root only where the notes agree with it
      const ident = identify(pcs, chord ? chord.rootPc : null);
      const rootPc = ident ? ident.rootPc : null;
      const pk = k + "|" + rootPc + "|" + tonic + "|" + follow;
      if (pk !== placedKey) {
        placedKey = pk;
        lit = pcs.size ? place([...pcs].map(relOf), rootPc == null ? null : relOf(rootPc)) : [];
      }
      // the harp's notes: the copy nearest the chord, or the block with no chord
      harpIx = [...harpPcs.keys()].map(pc => {
        let best = -1, bestScore = Infinity;
        const c = lit.length ? centroid(lit) : BLOCK;
        GRID.byRel[relOf(pc)].forEach(n => {
          const score = (lit.length ? Math.min(...lit.map(m => distK(n, m))) * 100 : 0) + dist(GRID.nodes[n], c);
          if (score < bestScore - 1e-9) { bestScore = score; best = n; }
        });
        return best;
      });
      const inLit = new Set(lit), inHarp = new Set(harpIx);
      nodes.forEach((n, ix) => {
        const pc = pcOfNode(ix);
        const here = inLit.has(ix), inChord = chordPcs.has(pc), harpNote = harpPcs.has(pc);
        const cls = "tz-node"
          + (here ? (chordIsRhythm ? " is-rhythm" : " is-chord") : inChord ? " is-tint" : "")
          + (inHarp.has(ix) ? " is-harp" : "")
          + (here && rootPc === pc ? " is-root" : "");
        if (cls !== n.cls) { n.cls = cls; n.g.setAttribute("class", cls); }
        const role = inChord ? "chord" : harpNote ? "harp" : null;
        const name = label(pc, key, role ? speller(role, (role === "chord" ? chordPcs : harpPcs).get(pc)) : null);
        if (name !== n.name) { n.name = name; n.text.textContent = name; }
      });
      let litEdges = 0;
      edges.forEach(e => {
        const on = inLit.has(e.a) && inLit.has(e.b);
        if (on) litEdges++;
        if (on !== e.on) { e.on = on; e.line.setAttribute("class", "tz-lit-edge" + (on ? " is-on" : "")); }
      });
      let filled = 0;
      tris.forEach(t => {
        const on = t.t.nodes.every(ix => inLit.has(ix));
        if (on) filled++;
        const cls = t.base + (on ? (chordIsRhythm ? " is-rhythm" : " is-on") : "");
        if (cls !== t.cls) { t.cls = cls; t.poly.setAttribute("class", cls); }
      });
      root.classList.toggle("is-rhythm", chordIsRhythm);
      // a chord with no triangle (diminished, augmented, sus) is drawn as a bar along its line
      // (a chord: two notes are an edge, as a chord change passes through them)
      root.classList.toggle("tz-bar", !filled && litEdges > 0 && lit.length >= 3);
      // the steady chord sounding keeps up with what is drawn: its names as the lit nodes
      // spell them (the spelling can catch up a moment after the notes), its root and name
      // as the readout gives them, and the caption with them
      if (steady && steady.key === pcsKey) {
        const was = steady.ix.join();
        Object.assign(steady, describe(pcsKey));
        // redrawn (the readout's root arriving, the placing switched): the arcs follow, while they last
        if (steady.ix.join() !== was && move && move.to === steady && Date.now() - move.at < LINK_MS) linkMove();
        renderMove();
      }
    }
    // pitch class -> the label its lit node wears
    function litNames() {
      const out = new Map();
      lit.forEach(ix => out.set(pcOfNode(ix), nodes[ix].name));
      return out;
    }
    // the chord sounding, as a caption needs it: its root and name, from its notes (identify),
    // spelled as its lit nodes are; none for the rhythm engine's, whose moves aren't described
    // (nor linked: it keeps no positions)
    function describe(k) {
      const pcs = new Set(k.split(",").map(Number));
      const names = litNames();
      if (chordIsRhythm) return { pcs, triad: null, rootPc: null, name: null, names, ix: [] };
      const triad = triadOf(pcs);
      const id = identify(pcs, chord ? chord.rootPc : null);
      const nm = pc => names.get(pc) || label(pc, key, null);
      const name = id && id.suffix != null ? nm(id.rootPc) + id.suffix : null;
      return { pcs, triad, rootPc: id ? id.rootPc : null, name, names, ix: lit.slice() };
    }
    // the arcs for the change just described: a note kept, drawn at another copy
    function linkMove() {
      if (!trailOn || chordIsRhythm || !move) { setLinks(null); return; }
      const was = new Map(move.from.ix.map(ix => [pcOfNode(ix), ix]));
      setLinks(move.to.ix.map(ix => [was.get(pcOfNode(ix)), ix]).filter(([a, b]) => a != null && a !== b));
    }
    // the chord sounding has been steady NAME_MS: describe the change from the steady chord
    // before it, unless that has been silent for EXPIRE_MS; and link the notes kept but redrawn
    function steadied(k) {
      nameT = null;
      if (k !== pcsKey || !k) return;
      const prev = steady;
      if (prev && prev.key === k) { Object.assign(prev, describe(k)); steadyEnd = null; renderMove(); return; }   // the same chord again
      const cur = Object.assign({ key: k }, describe(k));
      steady = cur;
      const fresh = prev && !(steadyEnd != null && Date.now() - steadyEnd > EXPIRE_MS);
      steadyEnd = null;
      move = fresh ? { from: prev, to: cur, at: Date.now() } : null;
      if (move) linkMove();
      renderMove();
    }
    function renderMove() {
      let text = "";
      if (move && move.from.name && move.to.name) {
        const { from, to } = move;
        const nm = (c, pc) => c.names.get(pc) || label(pc, key, null);
        const byDegree = c => (a, b) => mod12(a - c.rootPc) - mod12(b - c.rootPc);
        const names = (c, pcs) => listOf(pcs.sort(byDegree(c)).map(pc => nm(c, pc)));
        const kept = [...to.pcs].filter(pc => from.pcs.has(pc));
        const gone = [...from.pcs].filter(pc => !to.pcs.has(pc)), came = [...to.pcs].filter(pc => !from.pcs.has(pc));
        const plr = moveOf(from.triad, to.triad);
        const how = plr ? `${plr.word} (${plr.letter})` : from.rootPc === to.rootPc ? "same root" : MOTION[mod12(to.rootPc - from.rootPc)];
        let notes;
        if (!kept.length) notes = "no notes in common";
        else {
          notes = `${names(to, kept)} ${kept.length > 1 ? "stay" : "stays"}`;
          if (gone.length === 1 && came.length === 1) notes += `, ${nm(from, gone[0])} moves to ${nm(to, came[0])}`;
          else if (gone.length && came.length) notes += `, ${names(from, gone)} ${gone.length > 1 ? "give" : "gives"} way to ${names(to, came)}`;
          else if (came.length) notes += `, ${names(to, came)} ${came.length > 1 ? "join" : "joins"}`;
          else if (gone.length) notes += `, ${names(from, gone)} ${gone.length > 1 ? "drop out" : "drops out"}`;
        }
        text = `${from.name} → ${to.name}, ${how}: ${notes}.`;
      }
      if (text !== moveText) { moveText = text; caption.textContent = text; }
    }
    refresh();

    return {
      el: root,
      controls,
      setSpeller(fn) { speller = typeof fn === "function" ? fn : (() => null); },
      reflow() { refresh(); },
      setRhythm(on) { on = !!on; if (on === chordIsRhythm) return; chordIsRhythm = on; refresh(); },
      setKey(k) { const kk = Math.max(0, Math.min(20, k | 0)); if (kk === key) return; key = kk; retonic(); refresh(); },
      setTrail(on) { trailOn = !!on; if (!trailOn) { setTrail(null); setLinks(null); } },
      // "key": every chord in its root's seat; "follow": a chord outside the key near the last one
      setPlace(mode) { const f = mode === "follow"; if (f === follow) return; follow = f; refresh(); },
      setApprox(on) { approxNote.hidden = !on; },
      setChord(c) {
        chord = c ? { rootPc: Number.isFinite(c.rootPc) ? pcOf(c.rootPc) : null } : null;
        // the transpose the chord sounds at (frozen at the press, with any live shift)
        if (c && Number.isFinite(c.keyShift)) { keyShift = c.keyShift; retonic(); }
        refresh();
      },
      // the patch's transpose, in semitones: where the tonic sounds before a chord says otherwise
      setTranspose(semis) { if (!Number.isFinite(semis)) return; keyShift = semis; retonic(); refresh(); },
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
        steady = null; steadyEnd = null; move = null; held = null;
        setTrail(null); setLinks(null);   // (the refresh above leaves a trail of what it cut off)
        renderMove();
      },
      // for the harness: what is lit, without reading the DOM
      _state() {
        const at = ix => ({ pc: pcOfNode(ix), i: GRID.nodes[ix].i, j: GRID.nodes[ix].j });
        return {
          tonic,
          lit: lit.map(at), harp: harpIx.map(at),
          nodes: nodes.map(n => n.cls), labels: nodes.map(n => n.name), pcs: nodes.map((n, ix) => pcOfNode(ix)),
          tris: tris.filter(t => / is-on| is-rhythm/.test(t.cls)).map(t => ({ rootPc: (t.t.rootRel + tonic) % 12, minor: t.t.minor })),
          home: tris.filter(t => / is-home/.test(t.cls)).length,
          bar: root.classList.contains("tz-bar"),
          litEdges: edges.filter(e => e.on).length, trail: trailShapes.length, trailAt: trailIx.map(at),
          links: links.map(([a, b]) => ({ pc: pcOfNode(a), from: at(a), to: at(b) })),
          move: moveText,
        };
      },
    };
  }

  window.Tonnetz = { create, _internals: { GRID, SEAT, DIATONIC, SHAPES, pcAt, homeOf, shapeAt, cluster, triadOf, identify, moveOf } };
})(window);

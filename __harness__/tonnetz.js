"use strict";
/* Checks the Tonnetz (tonnetz.js), in unit checks and against real device captures.
 *
 * Unit checks: the grid holds all 24 triads, each one triangle. The seats: IV I V
 * in the middle row, ii vi iii vii above, the chromatic roots where both their
 * triangles fit (B♭ beside F and D, E♭ and A♭ under the middle row, D♭ under F,
 * F♯ beside B), every major and minor triad a triangle at its root's seat, the
 * key's six shaded. Placing: a column's major and minor share their root and
 * fifth (P); the same chord lands in the same place whatever came before;
 * progression fixtures (ii–V–I, I–vi–IV–V, Pachelbel, a 12-bar blues, borrowed
 * and secondary chords) put each root where it belongs; a key change or the
 * transpose relabels the grid and moves nothing, and leaves no arc from the old
 * layout. Naming: a chord is read from its notes, so a readout behind or ahead
 * of them (its root still the last chord's) neither misnames nor misplaces it,
 * while it still settles what the notes leave open (C6 or Am7). Captions: P, L
 * and R by name, any other change by its root's motion and the notes kept and
 * changed; only once the new chord is steady (never a passing set), against the
 * chord just before (not one held earlier, nor one before a long silence),
 * spelled as the lit notes are, kept on release. Shapes: a seventh is two
 * triangles or a triangle and a tail; a diminished triad a bar from its root's
 * seat; two notes never a bar. Trail and arcs: a held chord leaves a trail where
 * it was; ii to V links its two Ds with an arc, V to I none; an arc follows the
 * chord when it is redrawn; both fade, never come from the rhythm engine, and
 * neither is left by clear() or with the trail off. The harp rings one copy,
 * nearest the chord or the key's block; the chord's other copies are tinted, the
 * root ringed where the chord is drawn. Following: chords in the key placed as
 * by key, a chord outside it drawn beside the last; a long walk through all 24
 * triads keeps every one a triangle at its seat.
 *
 * Captures: every neonpad capture at 12 transposes, notes to the mirror and the
 * Tonnetz as soundlab.js wires them. While chord notes sound, exactly one copy of
 * each sounding pitch class is lit, a triad lights exactly its own triangle, and
 * once everything is let go nothing is lit.
 *
 * Run by `npm test`. Exits non-zero on any mismatch.
 */
const fs = require("fs"), vm = require("vm"), path = require("path");

/* ---- virtual clock (as capture.js) ---------------------------------------- */
let clock = 0, seq = 0, timers = [];
const setT = (fn, ms) => { const t = { fn, due: clock + (ms || 0), seq: seq++, dead: false }; timers.push(t); return t; };
const clrT = t => { if (t) t.dead = true; };
function advance(ms) {
  const target = clock + ms;
  for (;;) {
    let next = null;
    for (const t of timers) if (!t.dead && t.due <= target && (!next || t.due < next.due || (t.due === next.due && t.seq < next.seq))) next = t;
    if (!next) break;
    clock = next.due; next.dead = true; next.fn();
  }
  clock = target;
  timers = timers.filter(t => !t.dead);
}

/* ---- the minimum DOM devicemap and the circle build into ------------------ */
function makeEl(tag) {
  const classes = new Set();
  const attrs = {};
  return {
    tagName: tag, nodeKids: [], className: "", textContent: "", title: "", type: "", innerHTML: "", value: "",
    hidden: false, offsetWidth: 0, attrs,
    style: { setProperty() {}, removeProperty() {}, display: "", animation: "" },
    classList: {
      add: (...c) => c.forEach(x => x && classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: x => classes.has(x),
      toggle: (x, force) => { const on = force === undefined ? !classes.has(x) : !!force; if (on) classes.add(x); else classes.delete(x); return on; },
      _classes: classes,
    },
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { attrs[k] = String(v); }, removeAttribute(k) { delete attrs[k]; },
    appendChild(c) { this.nodeKids.push(c); return c; },
    append(...cs) { cs.forEach(c => this.nodeKids.push(c)); },
    remove() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  };
}
const document = {
  createElement: makeEl, createElementNS: (ns, tag) => makeEl(tag),
  createTextNode: t => ({ textContent: t, nodeKids: [] }),
  documentElement: { classList: { contains: () => false } },
};
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const engineSrc = read("devicemap.js"), circleSrc = read("circle.js"), staffSrc = read("staff.js"), tonnetzSrc = read("tonnetz.js");
function load() {   // a fresh engine and Tonnetz per capture: no state carries over
  const window = { PLAY_DEBUG: false };
  const sandbox = { window, document, console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout: setT, clearTimeout: clrT, Date: { now: () => clock }, Math, JSON, Set, Map, Array, Object, String, Number };
  vm.createContext(sandbox);
  vm.runInContext(engineSrc, sandbox, { filename: "devicemap.js" });
  vm.runInContext(circleSrc, sandbox, { filename: "circle.js" });
  vm.runInContext(staffSrc, sandbox, { filename: "staff.js" });   // the key's tonic
  vm.runInContext(tonnetzSrc, sandbox, { filename: "tonnetz.js" });
  return window;
}

const failures = [];
const fail = msg => { if (failures.length < 40) failures.push(msg); };
const pcsOf = notes => new Set(notes.map(n => ((n % 12) + 12) % 12));
const near = (st, pc) => st.lit.find(n => n.pc === pc);

/* ---- unit checks ----------------------------------------------------------- */
{
  const w = load(), T = w.Tonnetz, { GRID, SEAT, triadOf, moveOf, homeOf } = T._internals;
  const maj = new Set(), min = new Set();
  GRID.tris.forEach(t => {
    (t.minor ? min : maj).add(t.rootRel);
    const tr = triadOf(new Set(t.nodes.map(k => GRID.nodes[k].rel)));
    if (!tr || tr.rootPc !== t.rootRel || tr.minor !== t.minor) fail(`triangle on ${t.rootRel}${t.minor ? "m" : ""} holds ${JSON.stringify(tr)}`);
  });
  if (maj.size !== 12 || min.size !== 12) fail(`the grid holds ${maj.size} major and ${min.size} minor triads, not 12 and 12`);
  if (!moveOf({ rootPc: 0, minor: false }, { rootPc: 9, minor: true }) || moveOf({ rootPc: 0, minor: false }, { rootPc: 9, minor: true }).letter !== "R") fail("C to Am is R");
  if (moveOf({ rootPc: 0, minor: false }, { rootPc: 4, minor: true }).letter !== "L") fail("C to Em is L");
  if (moveOf({ rootPc: 0, minor: true }, { rootPc: 0, minor: false }).letter !== "P") fail("Cm to C is P");
  if (moveOf({ rootPc: 0, minor: false }, { rootPc: 2, minor: true })) fail("C to Dm is no single move");

  // the seats: IV I V in the middle row, ii vi iii vii above; every root's seat holds both its
  // triangles, so every major and minor triad is a triangle wherever its root sits
  const ij = k => GRID.nodes[k].i + "," + GRID.nodes[k].j;
  const SEATS = { 5: "-1,0", 0: "0,0", 7: "1,0", 2: "-2,1", 9: "-1,1", 4: "0,1", 11: "1,1" };
  Object.keys(SEATS).forEach(r => { if (ij(SEAT[r]) !== SEATS[r]) fail(`the seat of ${r} is ${ij(SEAT[r])}, not ${SEATS[r]}`); });
  for (let r = 0; r < 12; r++) {
    [false, true].forEach(minor => {
      const ix = homeOf([r, (r + (minor ? 3 : 4)) % 12, (r + 7) % 12], r);
      const on = GRID.tris.filter(t => t.nodes.every(k => ix.includes(k)));
      if (on.length !== 1 || on[0].rootRel !== r || on[0].minor !== minor || !ix.includes(SEAT[r])) fail(`${r}${minor ? "m" : ""} by its seat is ${ix.map(ij)}`);
    });
  }
  // chromatic roots: B♭ beside F and D, E♭ under C and G, A♭ under C and F, D♭ under F, F♯ beside B
  [[10, "-2,0"], [3, "1,-1"], [8, "0,-1"], [1, "-1,-1"], [6, "2,1"]].forEach(([r, at]) => { if (ij(SEAT[r]) !== at) fail(`the seat of ${r} is ${ij(SEAT[r])}, not ${at}`); });

  const tz = T.create();
  const play = (notes, holdMs) => { notes.forEach(n => tz.noteOn("chord", n)); advance(holdMs); };
  const stop = notes => notes.forEach(n => tz.noteOff("chord", n));
  const at = (n, m) => !!n && !!m && n.i === m.i && n.j === m.j;
  const C = [48, 52, 55, 60], Am = [45, 52, 57, 60], F = [41, 53, 57, 60];
  if (tz._state().home !== 6) fail(`${tz._state().home} triangles are shaded as the key's, not 6`);

  play(C, 400);
  let st = tz._state();
  if (st.tris.length !== 1 || st.tris[0].rootPc !== 0 || st.tris[0].minor) fail(`C lights ${JSON.stringify(st.tris)}`);
  if (st.lit.length !== 3) fail(`C lights ${st.lit.length} nodes`);
  if (st.litEdges !== 3) fail(`C lights ${st.litEdges} edges`);
  const cAt = { c: near(st, 0), e: near(st, 4) };
  if (cAt.c.i !== 0 || cAt.c.j !== 0) fail(`C isn't in the middle: ${JSON.stringify(cAt.c)}`);
  // C to Am the way the firmware does it, a voice at a time: G (55) goes, A (57) comes 15 ms later
  tz.noteOff("chord", 55); advance(15); tz.noteOn("chord", 57); advance(15);
  tz.noteOff("chord", 48); tz.noteOn("chord", 45); advance(400);
  st = tz._state();
  if (st.tris.length !== 1 || st.tris[0].rootPc !== 9 || !st.tris[0].minor) fail(`Am lights ${JSON.stringify(st.tris)}`);
  if (!at(near(st, 0), cAt.c) || !at(near(st, 4), cAt.e)) fail("Am isn't drawn across C's edge (C and E in the same places)");
  if (st.move !== "C → Am, relative (R): C and E stay, G moves to A.") fail(`C to Am, with a passing set between, reads "${st.move}"`);
  if (st.links.length) fail(`C to Am links ${JSON.stringify(st.links)}: nothing was redrawn`);
  if (st.trail < 1) fail("a held C leaves a trail when Am replaces it");
  if (st.trailAt.length !== 3 || !at(st.trailAt.find(n => n.pc === 0), cAt.c) || !at(st.trailAt.find(n => n.pc === 4), cAt.e) || !st.trailAt.some(n => n.pc === 7))
    fail(`the trail is drawn where C was: ${JSON.stringify(st.trailAt)}`);
  advance(2300);
  if (tz._state().trail !== 0) fail("the trail is gone once it has faded");
  stop([45, 52, 57, 60]);
  play(F, 400);
  st = tz._state();
  if (!/^Am → F, leading-tone \(L\): A and C stay, E moves to F\.$/.test(st.move)) fail(`Am to F, with a release between, reads "${st.move}"`);
  stop(F);
  advance(300);
  if (!/^Am → F, leading-tone/.test(tz._state().move)) fail(`letting go keeps the move named, not "${tz._state().move}"`);
  // Cmaj7 with the readout still on F (its root one of the notes): read from the notes all the same
  tz.setChord({ name: "F", rootPc: 5 });
  play([48, 52, 55, 59], 400);
  st = tz._state();
  if (st.tris.length !== 2) fail(`Cmaj7 lights ${st.tris.length} triangles`);
  if (st.move !== "F → Cmaj7, up a fifth: C stays, F and A give way to E, G and B.") fail(`F to Cmaj7, the readout behind, reads "${st.move}"`);
  stop([48, 52, 55, 59]);
  tz.setChord(null);
  play([48, 52, 55, 58], 400);   // C7: a triangle and a tail
  st = tz._state();
  if (st.tris.length !== 1 || st.lit.length !== 4 || st.litEdges !== 4 || st.bar) fail(`C7 lights ${st.tris.length} triangles, ${st.lit.length} nodes, ${st.litEdges} edges${st.bar ? ", as a bar" : ""}`);
  // the chord's other copies tinted, the harp's note ringed at one copy, the root ringed where drawn
  tz.setChord({ name: "C7", rootPc: 0 });
  tz.noteOn("harp", 62);
  st = tz._state();
  const cNodes = st.pcs.map((pc, k) => (pc === 0 ? k : -1)).filter(k => k >= 0);
  const drawn = cNodes.filter(k => / is-chord/.test(st.nodes[k])), tinted = cNodes.filter(k => / is-tint/.test(st.nodes[k]));
  if (drawn.length !== 1 || tinted.length !== cNodes.length - 1) fail(`C: ${drawn.length} drawn, ${tinted.length} tinted of ${cNodes.length}`);
  if (!/ is-root/.test(st.nodes[drawn[0]]) || tinted.some(k => / is-root/.test(st.nodes[k]))) fail("the root ring is on the drawn C only");
  const ringed = st.nodes.map((c, k) => (/ is-harp/.test(c) ? k : -1)).filter(k => k >= 0);
  // the D nearest C7 (C E G B♭): beside its G and B♭
  if (ringed.length !== 1 || st.pcs[ringed[0]] !== 2 || ij(ringed[0]) !== "2,0") fail(`a harp D with C7 rings ${ringed.map(ij)}`);
  tz.noteOff("harp", 62);
  stop([48, 52, 55, 58]);
  tz.setChord(null);
  // the harp alone: the copy in the key's block
  tz.noteOn("harp", 62);
  st = tz._state();
  if (st.harp.length !== 1 || st.harp[0].i !== -2 || st.harp[0].j !== 1) fail(`a harp D alone rings ${JSON.stringify(st.harp)}`);
  tz.noteOff("harp", 62);
  advance(2500);
  // spelled as the lit nodes spell it: C to Cm with the speller giving E♭ (not D#)
  tz.setSpeller((role, midi) => (((midi % 12) + 12) % 12 === 3 ? { letter: 2, alt: -1 } : null));
  play(C, 400); stop(C); play([48, 51, 55, 60], 400);
  if (tz._state().move !== "C → Cm, parallel (P): C and G stay, E moves to E♭.") fail(`C to Cm reads "${tz._state().move}"`);
  // Cm is C's P flip: the same root and fifth, pointing down
  st = tz._state();
  if (!at(near(st, 0), cAt.c) || !st.tris[0].minor) fail(`Cm isn't drawn under C's edge: ${JSON.stringify(st.lit)}`);
  stop([48, 51, 55, 60]);
  tz.setSpeller(() => null);
  advance(2500);
  // a passing triad isn't named: C to Cdim a voice at a time passes through Cm for 6 ms
  play(C, 400);
  tz.noteOff("chord", 52); tz.noteOn("chord", 51); advance(6); tz.noteOff("chord", 55); tz.noteOn("chord", 54); advance(400);
  st = tz._state();
  if (st.move !== "C → Cdim, same root: C stays, E and G give way to D# and F#.") fail(`C to Cdim, through a passing Cm, reads "${st.move}"`);
  // ...and Cdim, with no triangle, is a bar along its minor thirds, from C's seat
  if (!st.bar || st.tris.length || st.litEdges !== 2 || !at(near(st, 0), cAt.c)) fail(`Cdim: bar ${st.bar}, ${st.tris.length} triangles, ${st.litEdges} edges, at ${JSON.stringify(st.lit)}`);
  stop([48, 51, 54, 60]);
  // described against the chord just before, however short: C, then G and D tapped, then Am
  play(C, 300); stop(C); play([43, 47, 50], 100); stop([43, 47, 50]); play([50, 54, 57], 100); stop([50, 54, 57]); play(Am, 400);
  if (tz._state().move !== "D → Am, up a fifth: A stays, D and F# give way to C and E.") fail(`D then Am reads "${tz._state().move}"`);
  stop(Am);
  // ...and not after a long silence
  play(C, 400); stop(C); advance(5000); play(Am, 400);
  if (tz._state().move) fail(`C, five seconds' silence, then Am reads "${tz._state().move}"`);
  stop(Am);
  advance(2500);
  // the plain words: no notes in common
  play(F, 400); stop(F); play([43, 47, 50], 400);
  if (tz._state().move !== "F → G, up a whole step: no notes in common.") fail(`F to G reads "${tz._state().move}"`);
  stop([43, 47, 50]);
  advance(2500);

  // fixed seats: the same chord in the same place whatever came before
  const placeOf = notes => { play(notes, 300); const s = tz._state().lit.map(n => n.i + "," + n.j).sort().join(" "); stop(notes); return s; };
  const amAfterC = (placeOf(C), placeOf(Am)), amAfterE = (placeOf([52, 56, 59]), placeOf(Am)), amAfterBb = (placeOf([46, 50, 53]), placeOf(Am));
  if (amAfterC !== amAfterE || amAfterC !== amAfterBb) fail(`Am lands in different places: after C ${amAfterC}, after E ${amAfterE}, after B♭ ${amAfterBb}`);
  // the progressions: where each chord's root sits (i,j), in C
  const rootsOf = prog => prog.map(([r, q]) => {
    const iv = { M: [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10] }[q];
    const notes = iv.map(x => 48 + r + x);
    tz.setChord({ name: "", rootPc: r % 12 });
    play(notes, 300);
    const n = near(tz._state(), r % 12);
    stop(notes);
    tz.setChord(null);
    return n ? n.i + "," + n.j : "none";
  }).join(" ");
  const FIXTURES = [
    // ii–V–I: ii on the left beside IV, V on the right beside I (the seam is between them)
    ["ii V I", [[2, "m"], [7, "M"], [0, "M"]], "-2,1 1,0 0,0"],
    ["I vi IV V", [[0, "M"], [9, "m"], [5, "M"], [7, "M"]], "0,0 -1,1 -1,0 1,0"],
    ["Pachelbel", [[0, "M"], [7, "M"], [9, "m"], [4, "m"], [5, "M"], [0, "M"], [5, "M"], [7, "M"]], "0,0 1,0 -1,1 0,1 -1,0 0,0 -1,0 1,0"],
    ["12-bar blues", [[0, "7"], [5, "7"], [0, "7"], [0, "7"], [5, "7"], [5, "7"], [0, "7"], [0, "7"], [7, "7"], [5, "7"], [0, "7"], [7, "7"]],
      "0,0 -1,0 0,0 0,0 -1,0 -1,0 0,0 0,0 1,0 -1,0 0,0 1,0"],
    // borrowed and secondary chords: iv and i under IV and I; V/V over ii; ♭VII beside IV; ♭VI under I
    ["borrowed", [[5, "m"], [0, "m"], [2, "M"], [10, "M"], [8, "M"]], "-1,0 0,0 -2,1 -2,0 0,-1"],
    // E major (V/vi, harmonic minor's V in A minor) over Em: the column's two share E and B
    ["Am E Am", [[9, "m"], [4, "M"], [9, "m"]], "-1,1 0,1 -1,1"],
  ];
  FIXTURES.forEach(([name, prog, want]) => { const got = rootsOf(prog); if (got !== want) fail(`${name}: roots at ${got}, not ${want}`); });
  // ii to V redraws D: an arc links the two Ds; V to I keeps G where it was, so none
  tz.setChord({ name: "", rootPc: 2 }); play([50, 53, 57], 400); stop([50, 53, 57]);
  tz.setChord({ name: "", rootPc: 7 }); play([43, 47, 50], 400);
  st = tz._state();
  if (st.links.length !== 1 || st.links[0].pc !== 2 || st.links[0].from.i !== -2 || st.links[0].to.i !== 2) fail(`ii to V links ${JSON.stringify(st.links)}`);
  if (st.move !== "Dm → G, up a fourth: D stays, F and A give way to G and B.") fail(`Dm to G reads "${st.move}"`);
  advance(2500);
  if (tz._state().links.length) fail("the arcs are gone once faded");
  stop([43, 47, 50]);
  tz.setChord({ name: "", rootPc: 0 }); play(C, 400);
  if (tz._state().links.length) fail(`G to C links ${JSON.stringify(tz._state().links)}`);
  stop(C); tz.setChord(null);
  advance(2500);
  // the readout a moment behind: G sounds while its root is still ii's D (one of G's notes). G
  // is read from its notes, drawn at V's seat from the start, and the arc is there
  tz.setChord({ name: "", rootPc: 2 }); play([50, 53, 57], 400); stop([50, 53, 57]);
  play([43, 47, 50], 60);
  st = tz._state();
  if (!near(st, 7) || ij(GRID.idx(near(st, 7).i, near(st, 7).j)) !== "1,0" || st.links.length !== 1) fail(`G under a stale root D: at ${JSON.stringify(st.lit)}, links ${JSON.stringify(st.links)}`);
  tz.setChord({ name: "", rootPc: 7 }); advance(400);
  stop([43, 47, 50]); tz.setChord(null);
  advance(2500);
  // ...and a seventh whose readout root is the last chord's: C7 to F7, the readout still on C
  // (C is in F7): F7 at F's seat, named F7
  tz.setChord({ name: "", rootPc: 0 }); play([48, 52, 55, 58], 400); stop([48, 52, 55, 58]);
  play([53, 57, 60, 63], 400);
  st = tz._state();
  if (!near(st, 5) || near(st, 5).i !== -1 || near(st, 5).j !== 0 || !/^C7 → F7, up a fourth:/.test(st.move)) fail(`F7 under a stale root C: at ${JSON.stringify(st.lit)}, reads "${st.move}"`);
  stop([53, 57, 60, 63]); tz.setChord(null);
  advance(2500);
  // the readout settles what the notes leave open: C E G A is C6 on C, Am7 on A
  tz.setChord({ name: "", rootPc: 0 }); play([48, 52, 55, 57], 400);
  if (tz._state().lit.find(n => n.pc === 0).i !== 0 || / is-root/.test(tz._state().nodes[GRID.idx(-1, 1)])) fail("C6 isn't drawn from C's seat");
  stop([48, 52, 55, 57]);
  tz.setChord({ name: "", rootPc: 9 }); play([45, 48, 52, 55], 400);
  if (!/ is-root/.test(tz._state().nodes[GRID.idx(-1, 1)])) fail("Am7 isn't rooted at A's seat");
  stop([45, 48, 52, 55]); tz.setChord(null);
  advance(2500);
  // switching the placing mid-fade: the arc follows the chord to where it is now drawn
  tz.setChord({ name: "", rootPc: 7 }); play([43, 47, 50], 400); stop([43, 47, 50]);
  tz.setChord({ name: "", rootPc: 2 }); play([50, 54, 57, 60], 400);   // D7 (F# outside C): by key, at ii's seat
  const d7By = tz._state().links.map(l => l.to.i + "," + l.to.j).join();
  tz.setPlace("follow");   // beside G: the D it kept is G's D
  st = tz._state();
  if (d7By !== "-2,1" || st.links.length || near(st, 2).i !== 2) fail(`D7 after G: by key links to ${d7By}, following ${JSON.stringify(st.links)} with D at ${JSON.stringify(near(st, 2))}`);
  tz.setPlace("key");
  if (tz._state().links.map(l => l.to.i + "," + l.to.j).join() !== "-2,1") fail("back by key, the arc isn't redrawn");
  stop([50, 54, 57, 60]); tz.setChord(null);
  advance(2500);

  // a change of key relabels the grid and moves nothing: in F, F is in the middle and B♭ beside it
  tz.setKey(6);
  st = tz._state();
  if (st.tonic !== 5) fail(`key 6's tonic is ${st.tonic}, not F`);
  if (st.labels[st.pcs.findIndex(pc => pc === 1)] !== "D♭") fail("in a flat key a resting C#/D♭ reads D♭");
  play([41, 45, 48], 300);
  if (!near(tz._state(), 5) || near(tz._state(), 5).i !== 0 || near(tz._state(), 5).j !== 0) fail(`F in F isn't in the middle: ${JSON.stringify(tz._state().lit)}`);
  stop([41, 45, 48]);
  play([46, 50, 53], 300);
  if (!near(tz._state(), 10) || near(tz._state(), 10).i !== -1 || near(tz._state(), 10).j !== 0) fail(`B♭ in F isn't IV's seat: ${JSON.stringify(tz._state().lit)}`);
  stop([46, 50, 53]);
  tz.setKey(0);
  if (tz._state().labels[tz._state().pcs.findIndex(pc => pc === 1)] !== "C#") fail("in C a resting C#/D♭ reads C#");
  // a key change between chords: what was drawn on the old layout leaves no arc on the new
  // (G in C, the key to G, then Am: they share no note)
  play([43, 47, 50], 400); stop([43, 47, 50]);
  tz.setKey(1);
  play(Am, 400);
  if (tz._state().links.length || tz._state().move !== "G → Am, up a whole step: no notes in common.") fail(`G, a key change, Am: links ${JSON.stringify(tz._state().links)}, "${tz._state().move}"`);
  stop(Am);
  tz.setKey(0);
  // the patch's transpose places the tonic before any chord: up a tone, D in the middle
  tz.setTranspose(2);
  if (tz._state().tonic !== 2) fail(`transposed up a tone with no chord, the tonic is ${tz._state().tonic}`);
  tz.setTranspose(0);
  advance(2500);
  // ...and so does the transpose: C fingered, sounding D, sits in the middle
  tz.setChord({ name: "", rootPc: 2, keyShift: 2 });
  play([50, 54, 57], 300);
  if (tz._state().tonic !== 2 || !near(tz._state(), 2) || near(tz._state(), 2).i !== 0) fail(`transposed up a tone, D isn't in the middle: ${JSON.stringify(tz._state().lit)}`);
  stop([50, 54, 57]);
  tz.setChord({ name: "", rootPc: 0, keyShift: 0 });
  tz.setChord(null);
  advance(2500);

  // I, IV and V side by side in a row, the same copies every time round
  const seen = {};
  for (let k = 0; k < 4; k++) {
    [[0, C], [5, [41, 45, 48]], [7, [43, 47, 50]]].forEach(([r, notes]) => {
      play(notes, 400);
      const rootNode = near(tz._state(), r);
      (seen[r] = seen[r] || new Set()).add(rootNode.i + "," + rootNode.j);
      stop(notes);
    });
  }
  const rows = new Set(Object.values(seen).map(v => [...v][0].split(",")[1]));
  if (Object.values(seen).some(v => v.size !== 1) || rows.size !== 1) fail(`I IV V loop: roots at ${JSON.stringify(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v]])))}`);
  // clear() takes everything off, the caption, trail and arcs too; with the trail off, no trail and no arcs
  play(C, 400); stop(C); play(Am, 400);
  tz.clear();
  if (tz._state().lit.length || tz._state().move || tz._state().trail || tz._state().nodes.some(c => / is-/.test(c))) fail("clear() leaves something lit, named or trailing");
  advance(2500);
  tz.setTrail(false);
  play(C, 400); stop(C); play(Am, 400); stop(Am);
  tz.setChord({ name: "", rootPc: 2 }); play([50, 53, 57], 400); stop([50, 53, 57]);
  tz.setChord({ name: "", rootPc: 7 }); play([43, 47, 50], 400);
  if (tz._state().trail || tz._state().links.length) fail("with the trail off, a held chord leaves a trail or an arc");
  stop([43, 47, 50]); tz.setChord(null);
  tz.setTrail(true);
  advance(2500);
  // a divided tuning's MIDI carries a fraction: 60.6 is nearest C#, 60.4 nearest C
  tz.noteOn("chord", 60.6); tz.noteOn("chord", 64.4);
  if (tz._state().lit.map(n => n.pc).sort((a, b) => a - b).join() !== "1,4") fail(`60.6 and 64.4 light ${JSON.stringify(tz._state().lit)}`);
  tz.noteOff("chord", 60.6); tz.noteOff("chord", 64.4);
  advance(2500);

  // the rhythm engine leaves no trail or arcs and names no moves (Dm to G would link the Ds)
  tz.setRhythm(true);
  play([50, 53, 57], 400); stop([50, 53, 57]); play([43, 47, 50], 400);
  st = tz._state();
  if (st.trail || st.move || st.links.length) fail(`the rhythm engine left a trail (${st.trail}), arcs (${st.links.length}) or named "${st.move}"`);
  if (!st.nodes.some(c => / is-rhythm/.test(c))) fail("rhythm notes light in the rhythm style");
  stop([43, 47, 50]);
  tz.setRhythm(false);
  if (tz._state().lit.length) fail("nothing lit once everything is let go");
  // ...nor is the first chord after it linked to one of its
  play([50, 53, 57], 400);
  if (tz._state().links.length) fail(`the first chord after the rhythm engine links ${JSON.stringify(tz._state().links)}`);
  stop([50, 53, 57]);
  // two notes (a chord change passing through) are an edge, never a bar
  play([48, 52], 300);
  if (tz._state().bar) fail("a dyad is drawn as a bar");
  stop([48, 52]);
  advance(2500);

  // R and L in turn (C Am F Dm B♭ Gm): by key, each chord to B♭ is drawn across the last
  // one's edge, its two kept notes where they were, and Gm in G's seat; following, Gm too
  const walk = (followOn) => {
    tz.setPlace(followOn ? "follow" : "key");
    let last = null;
    const out = [];
    [[0, false], [9, true], [5, false], [2, true], [10, false], [7, true]].forEach(([r, minor], k) => {
      const notes = [48 + r, 48 + r + (minor ? 3 : 4), 48 + r + 7];
      play(notes, 400);
      const s = tz._state();
      if (last) {
        const kept = s.lit.filter(n => last.some(m => m.pc === n.pc));
        out.push(kept.length === 2 && kept.every(n => at(n, last.find(x => x.pc === n.pc))));
      }
      if (k === 5) out.push(near(s, 7).i + "," + near(s, 7).j);
      last = s.lit;
      stop(notes);
    });
    advance(2500);
    return out.join(" ");
  };
  const walkByKey = walk(false), walkFollowing = walk(true);
  if (walkByKey !== "true true true true false 1,0") fail(`the walk by key: ${walkByKey}`);
  if (walkFollowing !== "true true true true true -3,1") fail(`the walk following: ${walkFollowing}`);
  // following places chords in the key exactly as by key (switching mid-lesson moves nothing
  // that is diatonic)
  const diatonic = [C, F, [43, 47, 50], Am, [50, 53, 57], [52, 55, 59], C];
  const byKey = diatonic.map(placeOf).join(" | ");
  tz.setPlace("follow");
  if (diatonic.map(placeOf).join(" | ") !== byKey) fail("following moves a chord in the key");
  tz.setPlace("key");
  advance(2500);

  // every chord of 24, in a scrambled order, stays one triangle on the grid, at its seat
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 120; k++) {
    const r = Math.floor(rnd() * 12), minor = rnd() < 0.5;
    const notes = [48 + r, 48 + r + (minor ? 3 : 4), 48 + r + 7];
    play(notes, 300);
    const s = tz._state();
    if (s.tris.length !== 1 || s.tris[0].rootPc !== r || s.tris[0].minor !== minor) fail(`walk step ${k}: ${r}${minor ? "m" : ""} lights ${JSON.stringify(s.tris)}`);
    const rn = near(s, r);
    if (!rn || rn.i + "," + rn.j !== ij(SEAT[r])) fail(`walk step ${k}: ${r}${minor ? "m" : ""} isn't at its seat`);
    stop(notes);
  }
}

/* ---- capture replays ------------------------------------------------------- */
const files = fs.readdirSync(__dirname).filter(f => /^neonpad-capture\d*\.json$/.test(f)).sort();
const summary = [];
const TRANSPOSE = 30;
function replay(file, shift) {
  const cap = JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8"));
  const src = cap.patchFrom ? JSON.parse(fs.readFileSync(path.join(__dirname, cap.patchFrom), "utf8")).patch : cap.patch;
  const patch = Object.assign({}, src);
  patch[TRANSPOSE] = (patch[TRANSPOSE] || 0) + shift;
  const tag = `${file} +${shift}`;
  const w = load();
  let tz = null, triads = 0, arcs = 0;
  const dm = w.DeviceMap.create({
    getPatch: () => patch, getHue: () => 210,
    onLabels: () => { if (tz) { const r = dm.readoutChord(); tz.setChord(r ? { name: "", rootPc: r.rootPc, keyShift: r.keyShift } : null); } },
  });
  tz = w.Tonnetz.create();
  tz.setSpeller((role, midi) => dm.spellSounding(role, midi));
  tz.setKey(patch[35] || 0); tz.setTranspose(patch[TRANSPOSE] || 0);   // as syncStaffKey does
  dm.rebuild(); dm.setConnected(true); dm.rebuild();
  const chordBag = new Map();
  let lastLinks = "[]";
  for (const [dt, role, on, raw] of cap.events) {
    const note = raw + shift;
    advance(dt);
    // an arc joins two copies of one note, sounding when the arc appears (it fades on after):
    // arcs appear on a timer, so they're looked at here, before the next note changes what sounds
    const linksNow = JSON.stringify(tz._state().links);
    if (linksNow !== lastLinks) {
      const sounding = pcsOf([...chordBag.keys()]);
      tz._state().links.forEach(l => { if (!sounding.has(l.pc) || (l.from.i === l.to.i && l.from.j === l.to.j)) fail(`${tag} at ${clock} ms: an arc ${JSON.stringify(l)} appears while ${[...sounding]} sound`); });
      arcs += tz._state().links.length;
    }
    lastLinks = linksNow;
    dm.onNote(role, on ? "on" : "off", note);
    if (on) tz.noteOn(role, note); else tz.noteOff(role, note);
    if (role !== "chord") continue;
    const n = (chordBag.get(note) || 0) + (on ? 1 : -1);
    if (n > 0) chordBag.set(note, n); else chordBag.delete(note);
    const st = tz._state(), pcs = pcsOf([...chordBag.keys()]);
    const litPcs = st.lit.map(x => x.pc);
    if (litPcs.length !== pcs.size || new Set(litPcs).size !== pcs.size || litPcs.some(pc => !pcs.has(pc))) fail(`${tag} at ${clock} ms: lit ${litPcs} but sounding ${[...pcs]}`);
    const tr = w.Tonnetz._internals.triadOf(pcs);
    if (tr) {
      triads++;
      if (st.tris.length !== 1 || st.tris[0].rootPc !== tr.rootPc || st.tris[0].minor !== tr.minor) fail(`${tag} at ${clock} ms: ${tr.rootPc}${tr.minor ? "m" : ""} lights ${JSON.stringify(st.tris)}`);
    }
  }
  advance(2500);
  if (chordBag.size === 0 && tz._state().nodes.some(c => / is-(chord|tint|rhythm|harp)/.test(c))) fail(`${tag}: still lit after the last release`);
  return { notes: cap.events.length, triads, arcs };
}
for (const file of files) {
  let notes = 0, triads = 0, arcs = 0;
  for (let shift = 0; shift < 12; shift++) { const r = replay(file, shift); notes = r.notes; triads += r.triads; arcs += r.arcs; }
  summary.push(`${file}: ${notes} notes at 12 transposes, ${triads} triad states and ${arcs} arcs checked`);
}

if (failures.length) {
  console.log("tonnetz: FAILED");
  failures.forEach(f => console.log("  " + f));
  process.exit(1);
}
summary.forEach(s => console.log("tonnetz " + s));
console.log("tonnetz: grid, moves, trail and the captures all agree");

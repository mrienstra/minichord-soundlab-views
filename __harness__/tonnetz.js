"use strict";
/* Checks the Tonnetz (tonnetz.js), in unit checks and against real device captures.
 *
 * Unit checks: the grid holds all 24 triads, each one triangle; a triad lights one
 * triangle, and the next triad of a P, L or R move lights the triangle across the
 * shared edge, with the move named; a seventh lights its two triangles (maj7) or a
 * triangle and a note (dominant); in-between sets as a chord changes don't move the
 * anchor or get named; the trail is left by a held chord and gone once faded, and
 * never by the rhythm engine, and is drawn where the old chord was; a move is named
 * once the new chord is steady (never a passing one), against the chord just before
 * (not one held earlier, nor one before a long silence), spelled as the lit notes are,
 * and stays named on release; I, IV and V sit in a row, the same copies each time
 * round; clear() and the trail switch work; the chord's other copies are tinted, the harp's notes
 * ringed at every copy, the root ringed only where the chord is drawn; and a long
 * walk through all 24 triads keeps every one a triangle on the grid; a walk away
 * from the middle by R and L moves keeps each chord across the last one's edge.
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
      toggle: x => (classes.has(x) ? (classes.delete(x), false) : (classes.add(x), true)),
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
const engineSrc = read("devicemap.js"), circleSrc = read("circle.js"), tonnetzSrc = read("tonnetz.js");
function load() {   // a fresh engine and Tonnetz per capture: no state carries over
  const window = { PLAY_DEBUG: false };
  const sandbox = { window, document, console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout: setT, clearTimeout: clrT, Date: { now: () => clock }, Math, JSON, Set, Map, Array, Object, String, Number };
  vm.createContext(sandbox);
  vm.runInContext(engineSrc, sandbox, { filename: "devicemap.js" });
  vm.runInContext(circleSrc, sandbox, { filename: "circle.js" });
  vm.runInContext(tonnetzSrc, sandbox, { filename: "tonnetz.js" });
  return window;
}

const failures = [];
const fail = msg => { if (failures.length < 40) failures.push(msg); };
const pcsOf = notes => new Set(notes.map(n => ((n % 12) + 12) % 12));
const near = (st, pc) => st.lit.find(n => n.pc === pc);

/* ---- unit checks ----------------------------------------------------------- */
{
  const w = load(), T = w.Tonnetz, { GRID, triadOf, moveOf } = T._internals;
  const maj = new Set(), min = new Set();
  GRID.tris.forEach(t => {
    (t.minor ? min : maj).add(t.rootPc);
    const tr = triadOf(new Set(t.nodes.map(k => GRID.nodes[k].pc)));
    if (!tr || tr.rootPc !== t.rootPc || tr.minor !== t.minor) fail(`triangle on ${t.rootPc}${t.minor ? "m" : ""} holds ${JSON.stringify(tr)}`);
  });
  if (maj.size !== 12 || min.size !== 12) fail(`the grid holds ${maj.size} major and ${min.size} minor triads, not 12 and 12`);
  if (!moveOf({ rootPc: 0, minor: false }, { rootPc: 9, minor: true }) || moveOf({ rootPc: 0, minor: false }, { rootPc: 9, minor: true }).letter !== "R") fail("C to Am is R");
  if (moveOf({ rootPc: 0, minor: false }, { rootPc: 4, minor: true }).letter !== "L") fail("C to Em is L");
  if (moveOf({ rootPc: 0, minor: true }, { rootPc: 0, minor: false }).letter !== "P") fail("Cm to C is P");
  if (moveOf({ rootPc: 0, minor: false }, { rootPc: 2, minor: true })) fail("C to Dm is no single move");

  const tz = T.create();
  const play = (notes, holdMs) => { notes.forEach(n => tz.noteOn("chord", n)); advance(holdMs); };
  const stop = notes => notes.forEach(n => tz.noteOff("chord", n));
  const C = [48, 52, 55, 60], Am = [45, 52, 57, 60], F = [41, 53, 57, 60];

  play(C, 400);
  let st = tz._state();
  if (st.tris.length !== 1 || st.tris[0].rootPc !== 0 || st.tris[0].minor) fail(`C lights ${JSON.stringify(st.tris)}`);
  if (st.lit.length !== 3) fail(`C lights ${st.lit.length} nodes`);
  if (st.litEdges !== 3) fail(`C lights ${st.litEdges} edges`);
  const cAt = { c: near(st, 0), e: near(st, 4) };
  // C to Am the way the firmware does it, a voice at a time: G (55) goes, A (57) comes 15 ms later
  tz.noteOff("chord", 55); advance(15); tz.noteOn("chord", 57); advance(15);
  tz.noteOff("chord", 48); tz.noteOn("chord", 45); advance(400);
  st = tz._state();
  if (st.tris.length !== 1 || st.tris[0].rootPc !== 9 || !st.tris[0].minor) fail(`Am lights ${JSON.stringify(st.tris)}`);
  const amC = near(st, 0), amE = near(st, 4);
  if (!amC || amC.i !== cAt.c.i || amC.j !== cAt.c.j || amE.i !== cAt.e.i || amE.j !== cAt.e.j) fail("Am isn't drawn across C's edge (C and E in the same places)");
  if (!/^C → Am: R, relative\. C and E stay, G moves to A\.$/.test(st.move)) fail(`C to Am, with a passing set between, is named "${st.move}"`);
  if (st.trail < 1) fail("a held C leaves a trail when Am replaces it");
  // the trail is C's triangle, where C was drawn (its C and E are the ones Am kept)
  const at = (n, m) => !!n && !!m && n.i === m.i && n.j === m.j;
  if (st.trailAt.length !== 3 || !at(st.trailAt.find(n => n.pc === 0), cAt.c) || !at(st.trailAt.find(n => n.pc === 4), cAt.e) || !st.trailAt.some(n => n.pc === 7))
    fail(`the trail is drawn where C was: ${JSON.stringify(st.trailAt)}`);
  advance(1700);
  if (tz._state().trail !== 0) fail("the trail is gone once it has faded");
  stop([45, 52, 57, 60]);
  play(F, 400);
  st = tz._state();
  if (!/^Am → F: L, leading-tone\./.test(st.move)) fail(`Am to F, with a release between, is named "${st.move}"`);
  stop(F);
  advance(300);
  if (!/^Am → F: L/.test(tz._state().move)) fail(`letting go keeps the move named, not "${tz._state().move}"`);
  play([48, 52, 55, 59], 400);   // Cmaj7
  st = tz._state();
  if (st.tris.length !== 2) fail(`Cmaj7 lights ${st.tris.length} triangles`);
  if (st.move) fail(`a seventh chord names a move: "${st.move}"`);
  stop([48, 52, 55, 59]);
  play([48, 52, 55, 58], 400);   // C7
  st = tz._state();
  if (st.tris.length !== 1 || st.lit.length !== 4 || st.litEdges !== 4) fail(`C7 lights ${st.tris.length} triangles, ${st.lit.length} nodes, ${st.litEdges} edges`);
  // the chord's other copies tinted, the harp's every copy ringed, the root ringed where drawn
  tz.setChord({ name: "C7", rootPc: 0 });
  tz.noteOn("harp", 62);
  st = tz._state();
  const cNodes = GRID.nodes.map((n, k) => (n.pc === 0 ? k : -1)).filter(k => k >= 0);
  const drawn = cNodes.filter(k => / is-chord/.test(st.nodes[k])), tinted = cNodes.filter(k => / is-tint/.test(st.nodes[k]));
  if (drawn.length !== 1 || tinted.length !== cNodes.length - 1) fail(`C: ${drawn.length} drawn, ${tinted.length} tinted of ${cNodes.length}`);
  if (!/ is-root/.test(st.nodes[drawn[0]]) || tinted.some(k => / is-root/.test(st.nodes[k]))) fail("the root ring is on the drawn C only");
  const dNodes = GRID.nodes.map((n, k) => (n.pc === 2 ? k : -1)).filter(k => k >= 0);
  if (!dNodes.every(k => / is-harp/.test(st.nodes[k]))) fail("a harp D rings every D on the grid");
  tz.noteOff("harp", 62);
  stop([48, 52, 55, 58]);
  advance(2000);
  // spelled as the lit nodes spell it: C to Cm with the speller giving E♭ (not D#)
  tz.setSpeller((role, midi) => (((midi % 12) + 12) % 12 === 3 ? { letter: 2, alt: -1 } : null));
  play(C, 400); stop(C); play([48, 51, 55, 60], 400);
  if (tz._state().move !== "C → Cm: P, parallel. C and G stay, E moves to E♭.") fail(`C to Cm reads "${tz._state().move}"`);
  stop([48, 51, 55, 60]);
  tz.setSpeller(() => null);
  advance(2000);
  // a passing triad isn't named: C to Cdim a voice at a time passes through Cm for 6 ms
  play(C, 400);
  tz.noteOff("chord", 52); tz.noteOn("chord", 51); advance(6); tz.noteOff("chord", 55); tz.noteOn("chord", 54); advance(400);
  if (tz._state().move) fail(`C to Cdim, through a passing Cm, is named "${tz._state().move}"`);
  stop([48, 51, 54, 60]);
  // named against the chord just before, however short: C, then G and D tapped, then Am
  play(C, 300); stop(C); play([43, 47, 50], 100); stop([43, 47, 50]); play([50, 54, 57], 100); stop([50, 54, 57]); play(Am, 400);
  if (tz._state().move) fail(`D then Am is named from an older chord: "${tz._state().move}"`);
  stop(Am);
  // ...and not after a long silence
  play(C, 400); stop(C); advance(5000); play(Am, 400);
  if (tz._state().move) fail(`C, five seconds' silence, then Am is named "${tz._state().move}"`);
  stop(Am);
  advance(2000);
  // I, IV and V side by side in a row, and the same copies every time round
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
  // clear() takes everything off, the caption too; with the trail off, none is left
  play(C, 400); stop(C); play(Am, 400);
  tz.clear();
  if (tz._state().lit.length || tz._state().move || tz._state().nodes.some(c => / is-/.test(c))) fail("clear() leaves something lit or named");
  advance(2000);
  tz.setTrail(false);
  play(C, 400); stop(C); play(Am, 400);
  if (tz._state().trail) fail("with the trail off, a held chord leaves one");
  stop(Am);
  tz.setTrail(true);
  advance(2000);
  // a divided tuning's MIDI carries a fraction: 60.6 is nearest C#, 60.4 nearest C
  tz.noteOn("chord", 60.6); tz.noteOn("chord", 64.4);
  if (tz._state().lit.map(n => n.pc).sort((a, b) => a - b).join() !== "1,4") fail(`60.6 and 64.4 light ${JSON.stringify(tz._state().lit)}`);
  tz.noteOff("chord", 60.6); tz.noteOff("chord", 64.4);
  advance(2000);
  // labels: resting ones by the key (a flat key writes D♭), lit ones as spelled
  tz.setKey(6);
  if (tz._state().labels[GRID.nodes.findIndex(n => n.pc === 1)] !== "D♭") fail("in a flat key a resting C#/D♭ reads D♭");
  tz.setKey(0);
  if (tz._state().labels[GRID.nodes.findIndex(n => n.pc === 1)] !== "C#") fail("in C a resting C#/D♭ reads C#");

  // the rhythm engine leaves no trail and names no moves
  tz.setRhythm(true);
  play(C, 400); stop(C); play(Am, 400);
  st = tz._state();
  if (st.trail || st.move) fail(`the rhythm engine left a trail (${st.trail}) or named "${st.move}"`);
  if (!st.nodes.some(c => / is-rhythm/.test(c))) fail("rhythm notes light in the rhythm style");
  stop(Am);
  tz.setRhythm(false);
  if (tz._state().lit.length) fail("nothing lit once everything is let go");

  // a walk away from the middle, R and L moves in turn (C Am F Dm B♭ Gm): each chord is drawn
  // across the last one's edge, its two kept notes where they were
  advance(2000);
  let last = null;
  [[0, false], [9, true], [5, false], [2, true], [10, false], [7, true]].forEach(([r, minor], k) => {
    const notes = [48 + r, 48 + r + (minor ? 3 : 4), 48 + r + 7];
    play(notes, 400);
    const s = tz._state();
    if (last) {
      const kept = s.lit.filter(n => last.some(m => m.pc === n.pc));
      if (kept.length !== 2 || kept.some(n => { const m = last.find(x => x.pc === n.pc); return m.i !== n.i || m.j !== n.j; }))
        fail(`walk from the middle, step ${k}: the kept notes moved (${JSON.stringify(last)} to ${JSON.stringify(s.lit)})`);
    }
    last = s.lit;
    stop(notes);
  });

  // a long walk: every chord of 24, in a scrambled order, stays one triangle on the grid
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 120; k++) {
    const r = Math.floor(rnd() * 12), minor = rnd() < 0.5;
    const notes = [48 + r, 48 + r + (minor ? 3 : 4), 48 + r + 7];
    play(notes, 300);
    const s = tz._state();
    if (s.tris.length !== 1 || s.tris[0].rootPc !== r || s.tris[0].minor !== minor) fail(`walk step ${k}: ${r}${minor ? "m" : ""} lights ${JSON.stringify(s.tris)}`);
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
  let tz = null, triads = 0;
  const dm = w.DeviceMap.create({
    getPatch: () => patch, getHue: () => 210,
    onLabels: () => { if (tz) { const r = dm.readoutChord(); tz.setChord(r ? { name: "", rootPc: r.rootPc } : null); } },
  });
  tz = w.Tonnetz.create();
  tz.setSpeller((role, midi) => dm.spellSounding(role, midi));
  dm.rebuild(); dm.setConnected(true); dm.rebuild();
  const chordBag = new Map();
  for (const [dt, role, on, raw] of cap.events) {
    const note = raw + shift;
    advance(dt);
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
  return { notes: cap.events.length, triads };
}
for (const file of files) {
  let notes = 0, triads = 0;
  for (let shift = 0; shift < 12; shift++) { const r = replay(file, shift); notes = r.notes; triads += r.triads; }
  summary.push(`${file}: ${notes} notes at 12 transposes, ${triads} triad states checked`);
}

if (failures.length) {
  console.log("tonnetz: FAILED");
  failures.forEach(f => console.log("  " + f));
  process.exit(1);
}
summary.forEach(s => console.log("tonnetz " + s));
console.log("tonnetz: grid, moves, trail and the captures all agree");

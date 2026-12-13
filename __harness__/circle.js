"use strict";
/* Checks the pitch circle (circle.js) against real device captures.
 *
 * Every neonpad capture is replayed through the Play mirror and the circle
 * together, wired the way soundlab.js wires them: notes go to both, and on each
 * onLabels the circle takes the mirror's readoutChord. Each capture is played
 * as recorded and again at every transpose from +1 to +11 (every note moved up,
 * the transpose setting to match), so the roots cover all twelve pitch classes
 * and both sharp and flat spellings (F#, G♭). The checks:
 *
 *   - readoutChord's root pitch class is the pitch class its own name spells
 *     (F#7 roots on 6, G♭7 on 6), every time the readout changes
 *   - its bassPc is the pitch class a slash name spells after the "/" (null
 *     without one), and it gives the engine's chord type
 *   - readoutChord is null after a reset, before anything is read
 *   - while chord notes sound, the polygon has one corner per sounding pitch
 *     class, and the lit dots are exactly those pitch classes
 *   - once a capture has let go of everything, nothing on the circle is lit
 *   - the root ring shows at some point in every capture (the hook is alive)
 *
 * Each capture also plays once in fifths order. Plus unit checks on labels,
 * rounding, reference counting, the rhythm style, when the centre name is
 * bright, and the fifths order itself (a fifth per step, the seven columns
 * side by side, dots moved to match), and the trail (left by a held shape,
 * never by a passing one, gone once faded, none from the rhythm engine),
 * degrees (held from the readout's root through a strum, ♯5, ♭♭7, 9 and ♯11
 * where the chord says so) and root up (the short way round, labels upright,
 * no swing on release, turning with an order glide), and the octave numbers
 * (F/C's "4 5" by C, by spelled letter, anchored outward, re-anchored when the
 * face turns) with the root ring drawn under the shape.
 *
 * Not covered: the captures are all chord-port, key of C, 12-TET, sharp button.
 * Harp notes, flat keys and divided tunings are only in the unit checks, and
 * namedRootPc reads names as twelve-note names.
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
const engineSrc = read("devicemap.js"), circleSrc = read("circle.js");
function load() {   // a fresh engine and circle per capture: no state carries over
  const window = { PLAY_DEBUG: false };
  const sandbox = { window, document, console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout: setT, clearTimeout: clrT, Date: { now: () => clock }, Math, JSON, Set, Map, Array, Object, String, Number };
  vm.createContext(sandbox);
  vm.runInContext(engineSrc, sandbox, { filename: "devicemap.js" });
  vm.runInContext(circleSrc, sandbox, { filename: "circle.js" });
  return window;
}

const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// the root a chord name spells: its letter and the accidentals straight after it
function namedRootPc(name) {
  const m = /^([A-G])([#x♭]*)/.exec(name);
  if (!m) return null;
  let pc = LETTER_PC[m[1]];
  for (const ch of m[2]) pc += ch === "#" ? 1 : ch === "x" ? 2 : -1;
  return ((pc % 12) + 12) % 12;
}

// a dot's place, read back from its group's transform, as the polygon writes a corner ("x,y")
const dotXY = t => { const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(t || ""); return m ? `${m[1]},${m[2]}` : null; };
// the polygon's corners are exactly where the lit chord dots are (true when nothing is lit too)
function cornersOnDots(st) {
  const corners = st.points ? st.points.split(" ") : [];
  const dots = st.lit.map((cls, pc) => (/is-chord|is-rhythm/.test(cls) ? dotXY(st.transforms[pc]) : null)).filter(Boolean);
  if (corners.length === 0) return dots.length < 2;
  return corners.length === dots.length && corners.every(p => dots.includes(p));
}

const failures = [];
const fail = msg => { if (failures.length < 40) failures.push(msg); };

/* ---- unit checks ----------------------------------------------------------- */
{
  const PC = load().PitchCircle;
  const { pcOf, label, shapePoints } = PC._internals;
  if (pcOf(61) !== 1 || pcOf(60.4) !== 0 || pcOf(60.6) !== 1 || pcOf(-1) !== 11) fail("pcOf rounding/wrapping");
  if (label(1, 0, null) !== "C#") fail(`resting label in C: ${label(1, 0, null)}`);
  if (label(1, 6, null) !== "D♭") fail(`resting label in a flat key: ${label(1, 6, null)}`);
  if (label(5, 0, { letter: 2, alt: 1 }) !== "E#") fail("a sounding E# keeps its spelling");
  if (label(7, 0, { letter: 3, alt: 2 }) !== "Fx") fail("a sounding F double sharp keeps its spelling");
  if (label(1, 0, { letter: 0, alt: 0.5 }) !== "C#") fail("a quarter tone falls back to the resting label");
  if (shapePoints([7, 0, 4]).length !== 3) fail("shapePoints corner count");
  if (PC.plainChordName('F#<sub class="dm-ro-oct">3</sub>m7/C#') !== "F#m7/C#") fail("plainChordName strips the octave");

  const c = PC.create();
  c.noteOn("chord", 60); c.noteOn("chord", 60); c.noteOff("chord", 60);
  if (!/is-chord/.test(c._state().lit[0])) fail("a note sounding twice stays lit after one note-off");
  c.noteOff("chord", 60);
  if (/is-chord/.test(c._state().lit[0])) fail("a note goes dark once every voice on it has let go");
  c.noteOn("harp", 64);
  if (!/is-harp/.test(c._state().lit[4]) || /is-chord/.test(c._state().lit[4])) fail("a harp note lights as harp only");
  c.setChord({ name: "C", rootPc: 0 });
  if (/is-root/.test(c._state().lit[0])) fail("the root ring needs its note to be sounding");
  c.noteOn("chord", 48);
  if (!/is-root/.test(c._state().lit[0])) fail("the root ring shows on a sounding root");
  if (!c._state().nameLive) fail("the name is bright while its root sounds");
  c.noteOn("chord", 52);   // E added under the same notes: the shape changes, not the role
  c.setRhythm(true);
  if (!/is-rhythm/.test(c._state().lit[0])) fail("rhythm-engine chord notes light as rhythm");
  if (c._state().shape !== "circle-shape is-rhythm") fail("the shape follows a rhythm toggle even when the notes do not change");
  c.noteOff("chord", 48); c.noteOff("chord", 60 - 12);
  c.setChord({ name: "C", rootPc: 0 });
  if (c._state().nameLive) fail("the name dims once its root stops sounding, even with other notes on");
  c.setChord({ name: "C half-sharp", rootPc: null });
  if (c._state().lit.some(x => / is-root/.test(x))) fail("no root ring when the root has no pitch class");

  // the fifths order: a fifth per step, every slot used once, F C G D A E B side by side
  const { slotOf, xyOf } = PC._internals;
  const fifths = [...Array(12).keys()].map(pc => slotOf(pc, "fifths"));
  if (new Set(fifths).size !== 12) fail(`fifths order is not one pitch class per slot: ${fifths}`);
  for (let pc = 0; pc < 12; pc++) {
    if (slotOf((pc + 7) % 12, "fifths") !== (slotOf(pc, "fifths") + 1) % 12) fail(`a fifth above ${pc} is not the next slot`);
  }
  const cols = [5, 0, 7, 2, 9, 4, 11].map(pc => slotOf(pc, "fifths"));   // F C G D A E B
  if (cols.join() !== "11,0,1,2,3,4,5") fail(`the seven columns are not side by side in fifths order: ${cols}`);
  const ceg = shapePoints([0, 4, 7], "fifths").map(p => p.map(v => v.toFixed(1)).join());
  const want = [0, 1, 4].map(slot => xyOf(slot).map(v => v.toFixed(1)).join());
  if (ceg.join(" ") !== want.join(" ")) fail("C E G in fifths order should run C, G, E round the face");
  const f = PC.create();
  const at = pc => f._state().transforms[pc];
  const gChromatic = at(7);
  f.noteOn("chord", 60); f.noteOn("chord", 64); f.noteOn("chord", 67);
  const chromaticPoints = f._state().points;
  if (!cornersOnDots(f._state())) fail("the triad's corners sit on its dots");
  f.setOrder("fifths");   // a glide
  const [gx, gy] = xyOf(1);
  if (at(7) !== `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`) fail(`G should move to one o'clock in fifths order: ${at(7)}`);
  if (f._state().order !== "fifths") fail("setOrder records the order");
  if (!f._state().moving) fail("a glide marks the panel as moving, so the shape can step aside");
  if (f._state().points !== chromaticPoints) fail("mid-glide, the shape stays on the dots' starting places");
  advance(1000);
  if (f._state().moving) fail("the glide ends");
  if (!cornersOnDots(f._state())) fail("after the glide the shape is redrawn on the dots' new places");
  f.setOrder("chromatic");
  f.setOrder("fifths", true);   // an instant switch in the middle of a glide
  if (f._state().moving) fail("an instant switch mid-glide clears the moving state");
  if (!cornersOnDots(f._state())) fail("an instant switch mid-glide redraws the shape at once");
  f.setOrder("chromatic", true);
  if (at(7) !== gChromatic) fail("back to chromatic puts G back at seven o'clock");
  if (f._state().points !== chromaticPoints) fail("back to chromatic draws the chromatic shape again");

  // the trail: a held shape that gives way stays behind for a while; the in-between
  // sets a chord change passes through (one voice retuned every ~15 ms) never do
  const t = PC.create();
  const move = (offs, ons) => { offs.forEach(n => t.noteOff("chord", n)); ons.forEach(n => t.noteOn("chord", n)); };
  [60, 64, 67].forEach(n => t.noteOn("chord", n));                 // C, held
  const cShape = t._state().points;
  advance(300);
  move([60], [65]); advance(15); move([64], [69]); advance(15); move([67], [72]);   // to F, a voice at a time
  if (t._state().trail !== cShape) fail(`a held C left no trail on the way to F: ${t._state().trail}`);
  const fShape = t._state().points;
  advance(1000);
  if (t._state().trail !== cShape) fail("the trail lingers a while");
  advance(1000);
  if (t._state().trail !== "") fail("the trail goes once it has faded");
  [65, 69, 72].forEach(n => t.noteOff("chord", n));                // F let go after a long hold
  if (t._state().trail !== fShape) fail("letting go of a held chord leaves its trail");
  advance(2000);
  [60, 64, 67].forEach(n => t.noteOn("chord", n)); advance(40);    // a 40 ms tap is not a held chord
  [60, 64, 67].forEach(n => t.noteOff("chord", n));
  if (t._state().trail !== "") fail("a passing shape left a trail");
  t.setRhythm(true);
  [60, 64, 67].forEach(n => t.noteOn("chord", n)); advance(300);
  [60, 64, 67].forEach(n => t.noteOff("chord", n));
  if (t._state().trail !== "") fail("the rhythm engine's steps leave no trail");
  t.setRhythm(false); t.setTrail(false);
  [60, 64, 67].forEach(n => t.noteOn("chord", n)); advance(300);
  [60, 64, 67].forEach(n => t.noteOff("chord", n));
  if (t._state().trail !== "") fail("with the trail off, nothing is left behind");
  t.setTrail(true);
  [60, 64, 67].forEach(n => t.noteOn("chord", n)); advance(300);
  move([60], [65]);
  t.setOrder("fifths", true);
  if (t._state().trail !== "") fail("a change of order clears the trail");

  // degrees: counted from the sounding root, spelled by the chord where it matters
  const { degree } = PC._internals;
  [[4, 0, "C", "3"], [0, 9, "Am", "♭3"], [10, 0, "C7", "♭7"], [8, 0, "Caug", "♯5"], [8, 0, "Cm", "♭6"],
    [9, 0, "C°7", "♭♭7"], [9, 0, "C6", "6"], [6, 0, "Cdim", "♭5"], [2, 0, "Cadd9", "9"], [2, 0, "Cmaj9", "9"],
    [2, 0, "Csus2", "2"], [6, 0, "Chex", "♯11"], [8, 0, "Cjaug", "♯5"], [2, 0, "C/D", "2"]].forEach(([pc, rootPc, name, want]) => {
    if (degree(pc, rootPc, name) !== want) fail(`degree of ${pc} over ${rootPc} in ${name}: ${degree(pc, rootPc, name)}, not ${want}`);
  });
  const q = PC.create();
  q.setDegrees(true);
  [57, 60, 64, 67].forEach(n => q.noteOn("chord", n));
  q.setChord({ name: "Am7", rootPc: 9 });
  const ql = q._state().labels;
  if (ql[9] !== "R" || ql[0] !== "♭3" || ql[4] !== "5" || ql[7] !== "♭7" || ql[2] !== "4") fail(`Am7 by degree: ${ql}`);
  // one note at a time (a harp strum, the rhythm engine): the labels hold the readout's root
  // rather than flipping between degree and name as the root comes and goes
  [57, 60, 64, 67].forEach(n => q.noteOff("chord", n));
  const strum = [];
  [55, 59, 62, 67, 71, 74].forEach(n => { q.noteOn("harp", n); strum.push(q._state().labels[7]); q.noteOff("harp", n); });
  if (strum.some(x => x !== "♭7")) fail(`G's label over Am7 flickers through a strum: ${strum}`);
  q.setChord(null);   // nothing read (a reset): back to names
  if (q._state().labels[0] !== "C") fail(`with no chord read, the dots are named: ${q._state().labels}`);

  // root up: the face turns the short way to put the root on top, the labels turn back
  const mod = a => ((a % 360) + 360) % 360;
  const r = PC.create();
  r.setRootUp(true);
  [55, 59, 62].forEach(n => r.noteOn("chord", n));
  r.setChord({ name: "G", rootPc: 7 });
  let a = r._state().faceAngle;
  if (mod(a) !== mod(-7 * 30) || Math.abs(a) > 180) fail(`G up: the face should turn -210 the short way (150), not ${a}`);
  if (r._state().labelTurns[0] !== `rotate(${-a}deg)`) fail(`labels turn back to stay upright: ${r._state().labelTurns[0]}`);
  [55, 59, 62].forEach(n => r.noteOff("chord", n));
  [65, 69, 72].forEach(n => r.noteOn("chord", n));
  r.setChord({ name: "F", rootPc: 5 });
  const b = r._state().faceAngle;
  if (mod(b) !== mod(-5 * 30) || Math.abs(b - a) > 180) fail(`G to F up: turned ${b - a}, to ${b}`);
  [65, 69, 72].forEach(n => r.noteOff("chord", n));
  if (r._state().faceAngle !== b) fail("letting go doesn't swing the face back");
  r.setChord(null);
  if (r._state().faceAngle !== b) fail("a reset (no chord read) doesn't swing the face back either");
  [55, 59, 62].forEach(n => r.noteOn("chord", n));
  r.setChord({ name: "G", rootPc: 7 });
  r.setOrder("fifths");   // with the glide: the face turns with it, not after
  if (mod(r._state().faceAngle) !== mod(-1 * 30)) fail(`G up in fifths order sits at slot 1: ${r._state().faceAngle}`);
  advance(1000);
  r.setRootUp(false);
  if (mod(r._state().faceAngle) !== 0) fail(`turning root up off puts C back on top: ${r._state().faceAngle}`);

  // octaves: F/C as C4 A4 C5 F5 shows "4 5" by C, "4" by A, "5" by F, anchored on the outer side
  const o = PC.create();
  [60, 69, 72, 77].forEach(n => o.noteOn("chord", n));
  if (o._state().octaves.some(x => x)) fail("octaves stay hidden until asked for");
  o.setOctaves(true);
  const os = o._state();
  if (os.octaves[0] !== "4 5" || os.octaves[9] !== "4" || os.octaves[5] !== "5" || os.octaves[2] !== "")
    fail(`F/C's octaves: ${JSON.stringify(os.octaves)}`);
  if (os.octAnchors[0] !== "middle" || os.octAnchors[9] !== "end" || os.octAnchors[5] !== "start")
    fail(`octave lists anchor away from the circle: top ${os.octAnchors[0]}, left ${os.octAnchors[9]}, lower right ${os.octAnchors[5]}`);
  o.setSpeller((role, midi) => (midi === 60 ? { letter: 6, alt: 1 } : null));   // C4 written as B#3
  o.reflow();
  if (o._state().octaves[0] !== "3 5") fail(`a B# sounding as C4 is in octave 3: ${o._state().octaves[0]}`);
  o.setSpeller(null);
  o.reflow();
  o.noteOn("harp", 81);   // A5 on the harp: A's list gains a 5, in the harp's colour; its 4 stays the chord's
  if (o._state().octaves[9] !== "4 5" || o._state().octRoles[9] !== "4c 5h") fail(`A with A4 chord, A5 harp: ${o._state().octRoles[9]}`);
  o.noteOff("harp", 81);
  o.setChord({ name: "F/C", rootPc: 5 });
  if (!o._state().rootRings[5] || o._state().rootRings.filter(Boolean).length !== 1) fail("the root ring is on F, alone");
  if (o._state().ringsUnderShape !== true) fail("the root rings are drawn under the chord's shape");
  o.setRootUp(true);   // F to the top turns the face 150° back, which puts C on the left
  if (o._state().octAnchors[0] !== "end") fail(`turned, C's octaves anchor to its new side: ${o._state().octAnchors[0]}`);
  o.setOctaves(false);
  if (o._state().octaves.some(x => x)) fail("turning octaves off clears them");
  c.clear();
  if (c._state().lit.some(x => / is-/.test(x)) || c._state().points !== "") fail("clear() leaves nothing lit");
}

/* ---- capture replays ------------------------------------------------------- */
const files = fs.readdirSync(__dirname).filter(f => /^neonpad-capture\d*\.json$/.test(f)).sort();
const summary = [];
let slashTotal = 0;   // slash readings seen, so the bass check is known to have run
const TRANSPOSE = 30;   // the transpose setting's address
function replay(file, shift, order) {
  const cap = JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8"));
  const src = cap.patchFrom ? JSON.parse(fs.readFileSync(path.join(__dirname, cap.patchFrom), "utf8")).patch : cap.patch;
  const patch = Object.assign({}, src);
  patch[TRANSPOSE] = (patch[TRANSPOSE] || 0) + shift;
  const tag = `${file} +${shift}${order ? " " + order : ""}`;
  const w = load();
  let circle = null, dm = null, readouts = 0, rootShown = 0, slashes = 0;
  dm = w.DeviceMap.create({
    getPatch: () => patch, getHue: () => 210,
    onLabels: () => {
      if (!circle) return;
      const r = dm.readoutChord();
      if (r) {
        readouts++;
        const name = w.PitchCircle.plainChordName(r.html);
        const want = namedRootPc(name);
        if (want !== r.rootPc) fail(`${tag} at ${clock} ms: readout ${name} spells root ${want}, readoutChord says ${r.rootPc}`);
        const slash = name.split("/")[1];
        const wantBass = slash ? namedRootPc(slash) : null;
        if (wantBass !== r.bassPc) fail(`${tag} at ${clock} ms: readout ${name} spells bass ${wantBass}, readoutChord says ${r.bassPc}`);
        if (typeof r.type !== "string" || !r.type) fail(`${tag} at ${clock} ms: readoutChord gives no type for ${name}`);
        if (slash) slashes++;
      }
      circle.setChord(r ? { name: w.PitchCircle.plainChordName(r.html), rootPc: r.rootPc } : null);
    },
  });
  circle = w.PitchCircle.create();
  if (order) { circle.setOrder(order, true); circle.setDegrees(true); circle.setRootUp(true); }
  circle.setSpeller((role, midi) => dm.spellSounding(role, midi));
  dm.rebuild(); dm.setConnected(true); dm.rebuild();
  if (dm.readoutChord() !== null) fail(`${tag}: readoutChord is ${JSON.stringify(dm.readoutChord())} before anything was played`);
  if (circle._state().name) fail(`${tag}: the circle names ${circle._state().name} before anything was played`);

  const chordBag = new Map();
  function look() {
    const st = circle._state();
    if (st.lit.some(x => / is-root/.test(x))) rootShown++;
    const pcs = new Set([...chordBag.keys()].map(m => ((m % 12) + 12) % 12));
    const lit = new Set(st.lit.map((x, pc) => (/is-chord|is-rhythm/.test(x) ? pc : -1)).filter(pc => pc >= 0));
    if (pcs.size !== lit.size || [...pcs].some(pc => !lit.has(pc))) fail(`${tag} at ${clock} ms: lit ${[...lit]} but sounding ${[...pcs]}`);
    const corners = st.points ? st.points.split(" ").length : 0;
    if (corners !== (pcs.size >= 2 ? pcs.size : 0)) fail(`${tag} at ${clock} ms: ${corners} corners for ${pcs.size} pitch classes`);
    if (!cornersOnDots(st)) fail(`${tag} at ${clock} ms: the shape's corners ${st.points} are not on the lit dots`);
    if (order) st.lit.forEach((cls, pc) => { if (/ is-root/.test(cls) && st.labels[pc] !== "R") fail(`${tag} at ${clock} ms: the ringed root is labelled ${st.labels[pc]}`); });
  }
  for (const [dt, role, on, raw] of cap.events) {
    const note = raw + shift;
    advance(dt);
    dm.onNote(role, on ? "on" : "off", note);
    if (on) circle.noteOn(role, note); else circle.noteOff(role, note);
    if (role === "chord") {
      const n = (chordBag.get(note) || 0) + (on ? 1 : -1);
      if (n > 0) chordBag.set(note, n); else chordBag.delete(note);
    }
    look();
  }
  advance(2500);
  const end = circle._state();
  if (chordBag.size === 0 && end.lit.some(x => / is-/.test(x))) fail(`${tag}: still lit after the last release: ${end.lit.join("|")}`);
  if (!readouts) fail(`${tag}: the readout never named a chord`);
  if (!rootShown) fail(`${tag}: the root ring never showed`);
  return { notes: cap.events.length, readouts, rootShown, slashes };
}
for (const file of files) {
  let notes = 0, readouts = 0;
  for (let shift = 0; shift < 12; shift++) { const r = replay(file, shift); notes = r.notes; readouts += r.readouts; slashTotal += r.slashes; }
  replay(file, 0, "fifths");   // the shape and lit checks hold in the other order too, with degrees and root up on
  summary.push(`${file}: ${notes} notes at 12 transposes, ${readouts} readouts checked`);
}

if (!slashTotal) fail("no capture produced a slash chord, so readoutChord's bass went unchecked");

if (failures.length) {
  console.log("circle: FAILED");
  failures.forEach(f => console.log("  " + f));
  process.exit(1);
}
summary.forEach(s => console.log("circle " + s));
console.log("circle: labels, counting and the readout root all agree");

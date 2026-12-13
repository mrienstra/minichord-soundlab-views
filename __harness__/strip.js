"use strict";
/* Checks the chord history strip (chordstrip.js).
 *
 * Unit checks: a progression in C reads I IV V7 I vi with the right
 * functions; a chord with a note outside the key's scale (E major in C, a
 * secondary dominant; C minor, borrowed; F augmented; Am6's F#; a microtonal
 * type) reads "outside", while Cmaj7, Dm6, G7sus4 and Bm7♭5 read in the key;
 * a slash bass outside the key gets an altered degree; a re-reading of the same root
 * soon after the newest entry's first reading replaces it (held longer, it's a new entry,
 * and a passing reading that goes straight back folds away); a null readout adds nothing; the strip keeps
 * eight; a change of key re-reads every numeral.
 *
 * Then every neonpad capture is replayed through the Play mirror with the
 * strip fed from readoutChord on each onLabels, as soundlab.js feeds it, at
 * all twelve transposes: the strip must fill, never pass eight, never show a
 * "?" numeral or two identical neighbours, and (the captures being in C, the
 * transpose moving the key with them) give the same numerals and functions at
 * every transpose as untransposed. Plus unit checks on the re-reading window,
 * a transposed reading, and figured bass (which chord tone is in the bass).
 *
 * Run by `npm test`. Exits non-zero on any mismatch.
 */
const fs = require("fs"), vm = require("vm"), path = require("path");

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

function makeEl(tag) {
  const classes = new Set();
  return {
    tagName: tag, nodeKids: [], className: "", textContent: "", title: "", type: "", innerHTML: "", value: "",
    hidden: false, offsetWidth: 0,
    style: { setProperty() {}, removeProperty() {}, display: "", animation: "" },
    classList: {
      add: (...c) => c.forEach(x => x && classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: x => classes.has(x),
      toggle: x => (classes.has(x) ? (classes.delete(x), false) : (classes.add(x), true)),
      _classes: classes,
    },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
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
const srcs = ["devicemap.js", "staff.js", "circle.js", "chordstrip.js"].map(f => [f, read(f)]);
function load() {
  const window = { PLAY_DEBUG: false };
  const sandbox = { window, document, console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout: setT, clearTimeout: clrT, requestAnimationFrame: () => 0, Date: { now: () => clock },
    Math, JSON, Set, Map, Array, Object, String, Number };
  vm.createContext(sandbox);
  srcs.forEach(([f, src]) => vm.runInContext(src, sandbox, { filename: f }));
  return window;
}

const failures = [];
const fail = msg => { if (failures.length < 40) failures.push(msg); };

/* ---- unit checks ----------------------------------------------------------- */
{
  const w = load();
  const s = w.ChordStrip.create();
  const st = () => s._state();
  const C = (name, rootPc, type, bassPc) => ({ name, rootPc, type, bassPc: bassPc == null ? null : bassPc });
  s.push(C("C", 0, "major")); s.push(C("F", 5, "major")); s.push(C("G7", 7, "seventh"));
  s.push(C("C", 0, "major")); s.push(C("Am", 9, "minor"));
  const got = st().map(e => `${e.roman}:${e.fn}`).join(" ");
  if (got !== "I:home IV:motion V7:tension I:home vi:home") fail(`C F G7 C Am in C: ${got}`);
  s.push(C("E", 4, "major"));   // III, a secondary dominant
  if (st().slice(-1)[0].fn !== "outside") fail(`E major in C is outside the key: ${JSON.stringify(st().slice(-1))}`);
  s.push(C("E7", 4, "seventh"));   // the same root read again: replaces
  if (st().length !== 6 || st().slice(-1)[0].name !== "E7") fail(`a re-reading replaces the newest entry: ${JSON.stringify(st())}`);
  s.push(null);
  if (st().length !== 6) fail("a null readout adds nothing");
  s.push(C("Dm", 2, "minor")); s.push(C("Bdim", 11, "dim")); s.push(C("Cm", 0, "minor"));
  const last3 = st().slice(-3).map(e => `${e.roman}:${e.fn}`).join(" ");
  if (last3 !== "ii:motion vii°:tension i:outside") fail(`ii, vii°, borrowed i in C: ${last3}`);
  if (st().length !== 8 || st()[0].name !== "F") fail(`the strip keeps the last eight: ${st().map(e => e.name)}`);
  s.setKey(1);   // one sharp, G major: every numeral is read again
  const inG = st().map(e => e.roman).join(" ");
  if (st()[0].roman !== "♭VII") fail(`F in G is ♭VII: ${inG}`);
  if (st().find(e => e.name === "C").roman !== "IV") fail(`C in G is IV: ${inG}`);
  s.clear();
  if (st().length) fail("clear() empties the strip");
  s.setKey(0);
  [C("Faug", 5, "aug"), C("Cmaj7", 0, "maj_seventh"), C("Dm6", 2, "min_sixth"), C("Am6", 9, "min_sixth"),
    C("G7sus4", 7, "seventh_sus"), C("Bm7♭5", 11, "half_dim"), C("Eneut", 4, "neutral"), C("F/G", 5, "major", 7)].forEach(c => s.push(c));
  const kinds = st().map(e => `${e.name}:${e.fn}`).join(" ");
  if (kinds !== "Faug:outside Cmaj7:home Dm6:motion Am6:outside G7sus4:tension Bm7♭5:tension Eneut:outside F/G:motion")
    fail(`which chords are in C, and their function: ${kinds}`);
  s.clear();
  s.push(C("C♭5/G♭", 0, "major", 6));   // a slash bass outside the key: an altered degree, never "?"
  if (/\?/.test(st()[0].roman)) fail(`a bass outside the key reads ${st()[0].roman}`);

  // the same root: a refinement within REREAD_MS replaces, a later chord is a new entry
  s.clear();
  s.push(C("C", 0, "major")); advance(100); s.push(C("Cmaj7", 0, "maj_seventh"));
  if (st().length !== 1 || st()[0].name !== "Cmaj7") fail(`a refinement 100 ms on replaces: ${JSON.stringify(st())}`);
  advance(1000); s.push(C("Cm", 0, "minor"));
  if (st().length !== 2 || st()[1].fn !== "outside") fail(`C then C minor a second later are two entries: ${JSON.stringify(st())}`);
  // a held chord is re-read often; that doesn't keep it open to refinement: F held, then F/C
  s.clear();
  s.push(C("F", 5, "major"));
  for (let t = 0; t < 10; t++) { advance(150); s.push(C("F", 5, "major")); }
  s.push(C("F/C", 5, "major", 0));
  if (st().map(e => e.name).join(" ") !== "F F/C") fail(`F held a while, then F/C, is two entries: ${JSON.stringify(st())}`);
  // a passing reading that goes straight back folds into the chord before it, which stays settled
  s.clear();
  s.push(C("Faug", 5, "aug")); advance(1000); s.push(C("Fm", 5, "minor")); advance(90); s.push(C("Faug", 5, "aug"));
  if (st().map(e => e.name).join(" ") !== "Faug") fail(`Faug, a moment of Fm, Faug again is one entry: ${JSON.stringify(st())}`);
  advance(100); s.push(C("F", 5, "major"));
  if (st().map(e => e.name).join(" ") !== "Faug F") fail(`after a fold, the next change is a new entry: ${JSON.stringify(st())}`);
  // refinements chain only within REREAD_MS of the first reading
  s.clear();
  s.push(C("C", 0, "major")); advance(150); s.push(C("C7", 0, "seventh")); advance(150); s.push(C("Cmaj7", 0, "maj_seventh"));
  advance(150); s.push(C("C6", 0, "maj_sixth"));
  if (st().map(e => e.name).join(" ") !== "Cmaj7 C6") fail(`a refinement 450 ms after the first reading is a new entry: ${JSON.stringify(st())}`);

  // transposed: a C fingering sounding as D, in the key of C transposed up two, is still I
  s.clear();
  s.push({ name: "D", rootPc: 2, type: "major", bassPc: null, keyShift: 2 });
  s.push({ name: "A7", rootPc: 9, type: "seventh", bassPc: null, keyShift: 2 });
  if (st().map(e => e.roman).join(" ") !== "I V7") fail(`transposed up two, D and A7 read ${st().map(e => e.roman)}`);

  // figured bass: which chord tone is in the bass, triads and sevenths told apart
  const R = w.Staff.roman;
  [[7, "seventh", 5, "V42"], [7, "seventh", 11, "V65"], [7, "seventh", 2, "V43"], [0, "major", 4, "I6"], [0, "major", 7, "I64"],
    [0, "major", 11, "I/VII"], [0, "major", 2, "I/II"], [11, "dim", 5, "vii°64"], [0, "maj_sixth", 9, "I6/VI"], [0, "major", 6, "I/♯IV"]]
    .forEach(([root, type, bass, want]) => { const got = R(root, type, 0, bass); if (got !== want) fail(`${want}: roman gives ${got}`); });
}

/* ---- the readout's resting B major ------------------------------------------ */
{
  // a reset (disconnect, a spelling change) redraws the resting B major: no chip from it.
  // And B major as the first chord after a reset must still be read.
  const src = JSON.parse(fs.readFileSync(path.join(__dirname, "neonpad-capture.json"), "utf8")).patch;
  const patch = Object.assign({}, src);
  const w = load();
  const strip = w.ChordStrip.create();
  let dm = null;
  dm = w.DeviceMap.create({ getPatch: () => patch, getHue: () => 210, onLabels: () => {
    const c = dm && dm.readoutChord();
    if (c) strip.push({ name: w.PitchCircle.plainChordName(c.html), rootPc: c.rootPc, type: c.type, bassPc: c.bassPc, keyShift: c.keyShift });
  } });
  dm.rebuild(); dm.setConnected(true); dm.rebuild(); advance(500);
  const play = (notes, hold) => { notes.forEach(n => dm.onNote("chord", "on", n)); advance(hold); notes.forEach(n => dm.onNote("chord", "off", n)); advance(600); };
  play([71, 75, 78], 400);   // B major, first thing after connecting
  const first = strip._state().map(e => e.name).join(" ");
  if (!/^B/.test(first)) fail(`B major played first wasn't read: strip "${first}"`);
  play([60, 64, 67], 400); play([67, 71, 74], 400);   // C, G
  const before = strip._state().map(e => e.name).join(" ");
  dm.setSpelling("meantone"); advance(500);
  dm.setConnected(false); advance(500);
  const after = strip._state().map(e => e.name).join(" ");
  if (after !== before) fail(`a reset added to the strip: "${before}" became "${after}"`);
}

/* ---- capture replays ------------------------------------------------------- */
const files = fs.readdirSync(__dirname).filter(f => /^neonpad-capture\d*\.json$/.test(f)).sort();
const summary = [];
for (const file of files) {
  let most = 0, baseline = null;
  for (let shift = 0; shift < 12; shift++) {
    const cap = JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8"));
    const src = cap.patchFrom ? JSON.parse(fs.readFileSync(path.join(__dirname, cap.patchFrom), "utf8")).patch : cap.patch;
    const patch = Object.assign({}, src);
    patch[30] = (patch[30] || 0) + shift;   // transpose, with every note moved to match
    const w = load();
    const strip = w.ChordStrip.create();
    strip.setKey(patch[35] || 0);
    let dm = null;
    dm = w.DeviceMap.create({
      getPatch: () => patch, getHue: () => 210,
      onLabels: () => {
        if (!dm) return;
        const c = dm.readoutChord();
        if (c) strip.push({ name: w.PitchCircle.plainChordName(c.html), rootPc: c.rootPc, type: c.type, bassPc: c.bassPc, keyShift: c.keyShift });
      },
    });
    dm.rebuild(); dm.setConnected(true); dm.rebuild();
    const tag = `${file} +${shift}`;
    const timeline = [];   // the numerals and functions after every note, to compare across transposes
    const t0 = clock;
    for (const [dt, role, on, raw] of cap.events) {
      advance(dt);
      dm.onNote(role, on ? "on" : "off", raw + shift);
      const st = strip._state();
      if (st.length > 8) fail(`${tag} at ${clock} ms: ${st.length} entries`);
      if (st.some(e => /\?/.test(e.roman))) fail(`${tag} at ${clock} ms: a "?" numeral: ${JSON.stringify(st)}`);
      for (let i = 1; i < st.length; i++) {
        if (st[i].name === st[i - 1].name && st[i].roman === st[i - 1].roman) {
          fail(`${tag} at ${clock} ms: two identical neighbours: ${st[i].name}`); break;
        }
      }
      const line = st.map(e => e.roman + ":" + e.fn).join(" ");
      if (timeline[timeline.length - 1] !== line) timeline.push(line);
    }
    // the captures are all in C: transposed, every chord moves with the key, so the
    // numerals and functions must come out the same at every transpose
    if (shift === 0) baseline = timeline;
    else if (timeline.join("\n") !== baseline.join("\n")) {
      const i = timeline.findIndex((l, k) => l !== baseline[k]);
      fail(`${tag}: numerals differ from the untransposed replay at change ${i}: "${timeline[i]}" vs "${baseline[i]}" (${clock - t0} ms in)`);
    }
    advance(2500);
    most = Math.max(most, strip._state().length);
    if (!strip._state().length) fail(`${tag}: the strip stayed empty`);
  }
  summary.push(`${file}: strip filled to ${most} at its fullest`);
}

if (failures.length) {
  console.log("strip: FAILED");
  failures.forEach(f => console.log("  " + f));
  process.exit(1);
}
summary.forEach(s => console.log("strip " + s));
console.log("strip: numerals, functions and the history rules hold");

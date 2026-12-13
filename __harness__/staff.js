"use strict";
/* Checks the notation panel's scrolling score (staff.js, "the score").
 *
 * Unit checks: a chord's voices landing a few ms apart are one column, and so is a
 * change inside SETTLE_MS of its first note; a change later (F held, then F/C) is a
 * new column, the old one past. Letting a chord go a voice at a time adds nothing;
 * a voice let go with the rest still held is a new column only once they have
 * stayed. Each harp note is a column, live until let go. A held chord draws a line
 * from each sounding note to the present, and none once let go. The columns fill
 * from the left, then the newest sits at the right edge and the oldest fade and
 * go; a chord still held, pushed past the edge, waits there whole while the rest
 * fade behind it. The rhythm engine's chords keep their colour; clear() empties
 * the score; a key change keeps it.
 *
 * Captures: every neonpad capture, its notes to the mirror and the staff as
 * soundlab.js wires them (the staff spelled by the mirror). After every event the
 * open chord column holds exactly the sounding chord notes once SETTLE_MS has
 * passed, nothing sits past the right edge or at a NaN, and the columns stay
 * within KEEP.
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

/* ---- the minimum DOM the staff and the mirror build into ------------------ */
function makeEl(tag) {
  const classes = new Set();
  const attrs = {};
  const el = {
    tagName: tag, nodeKids: [], parent: null, className: "", textContent: "", title: "", type: "", innerHTML: "", value: "",
    hidden: false, offsetWidth: 0, attrs, dataset: {},
    style: { setProperty() {}, removeProperty() {}, display: "", animation: "" },
    classList: {
      add: (...c) => c.forEach(x => x && classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: x => classes.has(x),
      toggle: (x, force) => { const on = force === undefined ? !classes.has(x) : !!force; if (on) classes.add(x); else classes.delete(x); return on; },
    },
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { attrs[k] = String(v); }, setAttributeNS(ns, k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
    appendChild(c) { if (c.parent) c.remove(); c.parent = this; this.nodeKids.push(c); return c; },
    append(...cs) { cs.forEach(c => this.appendChild(c)); },
    replaceChildren(...cs) { this.nodeKids.forEach(c => { c.parent = null; }); this.nodeKids = []; this.append(...cs); },
    removeChild(c) { this.nodeKids = this.nodeKids.filter(k => k !== c); c.parent = null; return c; },
    remove() { if (this.parent) this.parent.removeChild(this); },
    get firstChild() { return this.nodeKids[0] || null; },
    get childNodes() { return this.nodeKids; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getBBox() { throw new Error("not laid out"); },
  };
  return el;
}
const document = {
  createElement: makeEl, createElementNS: (ns, tag) => makeEl(tag),
  createTextNode: t => ({ textContent: t, nodeKids: [] }),
  documentElement: { classList: { contains: () => false } },
};
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const engineSrc = read("devicemap.js"), staffSrc = read("staff.js");
function load() {
  const window = { PLAY_DEBUG: false };
  const sandbox = { window, document, console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout: setT, clearTimeout: clrT, requestAnimationFrame: () => 0, Date: { now: () => clock },
    Math, JSON, Set, Map, Array, Object, String, Number };
  vm.createContext(sandbox);
  vm.runInContext(engineSrc, sandbox, { filename: "devicemap.js" });
  vm.runInContext(staffSrc, sandbox, { filename: "staff.js" });
  return window;
}

let failures = 0;
const fail = msg => { failures++; if (failures <= 40) console.log("  " + msg); };

/* ---- unit checks ------------------------------------------------------------ */
{
  clock = 0; timers = [];
  const w = load();
  const s = w.Staff.create();
  const G = s._geometry, S = G.SETTLE_MS;
  const st = () => s._state();
  const brief = () => st().map(c => c.role[0] + ":" + c.notes.join(".") + (c.live ? "*" : "")).join(" ");
  const chordOn = notes => notes.forEach((n, i) => { if (i) advance(2); s.noteOn("chord", n); });
  const chordOff = notes => notes.forEach((n, i) => { if (i) advance(2); s.noteOff("chord", n); });

  // C, its voices landing 2 ms apart: one column, sounding, three lines to the present
  chordOn([60, 64, 67]);
  if (brief() !== "c:60.64.67*") fail(`C lands as one live column: ${brief()}`);
  if (s._holds() !== 0) fail(`a chord alone has nothing to hold over: ${s._holds()} lines`);
  advance(300);
  s.noteOn("harp", 72); advance(150); s.noteOff("harp", 72); advance(100); s.noteOn("harp", 76);
  if (brief() !== "c:60.64.67* h:72 h:76*") fail(`a harp note a column each, live until let go: ${brief()}`);
  if (s._holds() !== 3) fail(`C held under the harp draws three lines: ${s._holds()}`);
  const [c0, h1, h2] = st();
  if (!(c0.x < h1.x && h1.x < h2.x)) fail(`columns run left to right: ${[c0.x, h1.x, h2.x]}`);
  if (Math.abs(c0.x - (G.contentLeft() + 4)) > 0.01) fail(`the first column sits at the left while the staff fills: ${c0.x}`);
  if (st().some(c => c.opacity !== 1)) fail(`nothing fades while the staff is filling: ${JSON.stringify(st().map(c => c.opacity))}`);
  s.noteOff("harp", 76);
  chordOff([60, 64, 67]);
  if (s._holds() !== 0 || st()[0].live) fail(`let go, C is past and holds nothing: ${brief()} ${s._holds()}`);

  // F, then 700 ms on F/C (F's voice moves to C): two columns
  advance(400);
  chordOn([65, 69, 72]);
  advance(700);
  s.noteOff("chord", 65); s.noteOn("chord", 60);
  if (!brief().endsWith("c:65.69.72 c:60.69.72*")) fail(`F held, then F/C, is two columns: ${brief()}`);
  // and a change inside SETTLE_MS of the first note is the same column
  chordOff([60, 69, 72]);
  advance(300);
  chordOn([67, 71, 74]); advance(S - 30); s.noteOn("chord", 77);
  if (!brief().endsWith("c:60.69.72 c:67.71.74.77*")) fail(`a voice landing ${S - 30} ms in joins the chord: ${brief()}`);
  // let go a voice at a time, 15 ms apart: nothing new
  const n0 = st().length;
  [67, 71, 74, 77].forEach((n, i) => { if (i) advance(15); s.noteOff("chord", n); });
  advance(S * 2);
  if (st().length !== n0 || st()[n0 - 1].live) fail(`letting go voice by voice adds nothing: ${brief()}`);
  // a voice let go with the rest held: a new column once they've stayed
  advance(300);
  chordOn([67, 71, 74, 77]); advance(500);
  s.noteOff("chord", 77);
  if (st().length !== n0 + 1) fail(`the column waits to see whether the rest follow: ${brief()}`);
  advance(S + 1);
  if (!brief().endsWith("c:67.71.74.77 c:67.71.74*")) fail(`G7 then G, the seventh let go and the rest held: ${brief()}`);

  // a long run on the harp over the held G: the staff fills, the newest at the right edge,
  // the oldest fade and go, and G waits at the left edge, whole
  const seen = new Map();   // id -> the opacity it last had
  let cut = 0, offEdge = 0, unsteady = 0;
  for (let i = 0; i < 40; i++) {
    advance(120); s.noteOn("harp", 72 + (i % 12)); advance(60); s.noteOff("harp", 72 + (i % 12));
    const now = st(), ids = new Set(now.map(c => c.id));
    seen.forEach((o, id) => { if (!ids.has(id) && o > 0) cut++; });
    seen.clear(); now.forEach(c => seen.set(c.id, c.opacity));
    const l = now[now.length - 1];
    if (Math.abs(l.x + l.width - (G.WIDTH - G.RIGHT_PAD - 2)) > 0.01 && now.reduce((t, c) => t + c.width, 0) > G.WIDTH - G.RIGHT_PAD - 2 - (G.contentLeft() + 4)) offEdge++;
    const xs = now.map(c => c.x).join();
    s.reflow();
    if (st().map(c => c.x).join() !== xs) unsteady++;
  }
  if (cut) fail(`${cut} columns dropped before they had faded out`);
  if (offEdge) fail(`${offEdge} times the newest column was off the right edge`);
  if (unsteady) fail(`${unsteady} times placing again moved the columns`);
  const all = st(), last = all[all.length - 1], first = all[0];
  if (Math.abs(last.x + last.width - (G.WIDTH - G.RIGHT_PAD - 2)) > 0.01) fail(`the newest column ends at the right edge: ${last.x + last.width}`);
  if (!(first.role === "chord" && first.live && first.opacity === 1 && Math.abs(first.x - (G.contentLeft() + 4)) < 0.01))
    fail(`the held G waits at the left edge, whole: ${JSON.stringify(first)}`);
  const behind = all.filter(c => c !== first && c.x < first.x + first.width);
  if (behind.some(c => c.opacity > 0)) fail(`what passes under the held chord is faded out: ${JSON.stringify(behind.map(c => c.opacity))}`);
  if (all.length > 40) fail(`columns gone past the edge are dropped: ${all.length} kept`);
  if (s._holds() !== 3) fail(`the held G still draws its lines: ${s._holds()}`);
  if (all.some(c => c.opacity > 0 && c.opacity < 1 && c.x > first.x + first.width + 18)) fail("only the columns at the edge fade");
  const hidden = new Set(st().filter(c => c.opacity === 0).map(c => c.id));
  chordOff([67, 71, 74]);
  advance(10);
  if (st()[0].role === "chord" && st()[0].opacity > 0) fail(`let go, the pinned chord fades with the rest: ${JSON.stringify(st()[0])}`);
  const back = st().filter(c => hidden.has(c.id) && c.opacity > 0);
  if (back.length) fail(`columns faded out under the held chord come back when it's let go: ${back.map(c => c.notes)}`);
  advance(G.GONE_MS); s.reflow();
  if (st().some(c => hidden.has(c.id))) fail("faded columns are dropped once their fade is done");

  // a stab let go a voice at a time just as SETTLE_MS ends keeps all its notes
  advance(300);
  chordOn([67, 71, 74, 77]); advance(S - 10);
  [67, 71, 74, 77].forEach((n, i) => { if (i) advance(8); s.noteOff("chord", n); });
  advance(S * 2);
  if (!brief().endsWith("c:67.71.74.77")) fail(`a stab let go across SETTLE_MS keeps its notes: ${brief()}`);

  // a string struck twice with no off between (MPE): each off ends the older pluck first
  advance(300);
  s.noteOn("harp", 72); advance(50); s.noteOn("harp", 72); advance(50); s.noteOff("harp", 72);
  if (!brief().endsWith("h:72 h:72*")) fail(`the first off ends the first pluck: ${brief()}`);
  s.noteOff("harp", 72);
  if (!brief().endsWith("h:72 h:72")) fail(`the second off ends the second: ${brief()}`);

  // a run an octave up is marked 8va once, where it starts
  advance(300);
  [91, 93, 95, 96].forEach(n => { advance(100); s.noteOn("harp", n); advance(50); s.noteOff("harp", n); });
  const oct = st().slice(-4).map(c => c.octave).join(" ");
  if (oct !== "visible hidden hidden hidden") fail(`an 8va run is marked once: ${oct}`);
  // two octaves up is 15ma, its own run, and drawn on the staff, not above the picture
  [108, 105, 103, 96].forEach(n => { advance(100); s.noteOn("harp", n); advance(50); s.noteOff("harp", n); });
  const oct2 = st().slice(-4).map(c => c.octave).join(" ");
  if (oct2 !== "visible hidden hidden visible") fail(`C8 A7 G7 then C7: 15ma, then 8va: ${oct2}`);

  // the rhythm engine's chords keep their colour after it stops
  s.setRhythm(true);
  chordOn([60, 64, 67]); advance(100); chordOff([60, 64, 67]);
  s.setRhythm(false);
  advance(100);
  chordOn([60, 64, 67]);
  const two = st().slice(-2);
  if (!(two[0].rhythm && /is-past/.test(two[0].cls) && !two[1].rhythm)) fail(`rhythm chords stay rhythm-coloured: ${JSON.stringify(two)}`);
  // a key change keeps the score (a wider signature leaves less room: the newest stay)
  const newest = () => st().slice(-3).map(c => c.notes.join(".")).join(" ");
  const before = newest();
  s.setKey(2);
  if (newest() !== before) fail(`a key change keeps the score: ${before} became ${newest()}`);
  // a chord let go inside SETTLE_MS keeps all its notes
  chordOff([60, 64, 67]);
  advance(300);
  chordOn([62, 65, 69]); advance(20); chordOff([62, 65, 69]); advance(S * 2);
  if (!brief().endsWith("c:62.65.69")) fail(`a short chord keeps its notes: ${brief()}`);
  // a voice let go while it lands, the rest held: the column is what's left, once landed
  advance(300);
  chordOn([62, 65, 69, 72]); advance(30); s.noteOff("chord", 72);
  if (!brief().endsWith("c:62.65.69.72*")) fail(`while landing, a voice let go stays for now: ${brief()}`);
  advance(S);
  if (!brief().endsWith("c:62.65.69*")) fail(`landed, the column is what's held: ${brief()}`);
  chordOff([62, 65, 69]);
  // clear() empties it
  s.clear();
  if (st().length || s._holds()) fail("clear() empties the score");
  s.noteOn("chord", 60);
  if (brief() !== "c:60*") fail(`after clear(), the next note starts afresh: ${brief()}`);
}

/* ---- capture replays ------------------------------------------------------- */
const files = fs.readdirSync(__dirname).filter(f => /^neonpad-capture\d*\.json$/.test(f)).sort();
for (const file of files) {
  clock = 0; timers = [];
  const cap = JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8"));
  const patch = Object.assign({}, cap.patchFrom ? JSON.parse(fs.readFileSync(path.join(__dirname, cap.patchFrom), "utf8")).patch : cap.patch);
  const w = load();
  const staff = w.Staff.create();
  staff.setKey(patch[35] || 0);
  let dm = null;
  dm = w.DeviceMap.create({ getPatch: () => patch, getHue: () => 210, onLabels: () => { if (dm) staff.reflow(); } });
  dm.rebuild(); dm.setConnected(true); dm.rebuild();
  staff.setSpeller((role, midi) => dm.spellSounding(role, midi));
  const G = staff._geometry, right = G.WIDTH - G.RIGHT_PAD - 2;
  const sounding = new Map();
  let most = 0, chords = 0, harps = 0, bad = 0;
  const check = when => {
    const st = staff._state();
    most = Math.max(most, st.length);
    if (st.length > 64) { bad++; fail(`${file} at ${when} ms: ${st.length} columns`); }
    if (st.some(c => !Number.isFinite(c.x) || !Number.isFinite(c.width) || c.x + c.width > right + 0.01)) { bad++; fail(`${file} at ${when} ms: a column out of place`); }
    const open = st.find(c => c.role === "chord" && c.live);
    const notes = [...sounding.keys()].sort((a, b) => a - b).join(".");
    if (!notes && open) { bad++; fail(`${file} at ${when} ms: nothing sounding, a chord column live`); }
    if (notes && !open) { bad++; fail(`${file} at ${when} ms: ${notes} sounding, no chord column live`); }
  };
  let pending = false;
  let runFrom = null, runAt = 0;   // the chord sounding when the current run of let-gos began
  for (const [dt, role, on, raw] of cap.events) {
    // SETTLE_MS on from the last chord event, the open column must hold what sounds
    if (pending && dt > G.SETTLE_MS) {
      advance(G.SETTLE_MS + 1);
      const open = staff._state().find(c => c.role === "chord" && c.live);
      const notes = [...sounding.keys()].sort((a, b) => a - b).join(".");
      if (notes && (!open || open.notes.join(".") !== notes)) { bad++; fail(`${file} at ${clock} ms: ${notes} sounding, the open column holds ${open && open.notes.join(".")}`); }
      advance(dt - G.SETTLE_MS - 1);
    } else advance(dt);
    dm.onNote(role, on ? "on" : "off", raw);
    if (on) staff.noteOn(role, raw); else staff.noteOff(role, raw);
    if (role === "chord") {
      if (!on && runFrom === null) { runFrom = [...sounding.keys()]; runAt = clock; }
      if (on) runFrom = null;
      if (on) sounding.set(raw, (sounding.get(raw) || 0) + 1);
      else { const n = (sounding.get(raw) || 0) - 1; if (n > 0) sounding.set(raw, n); else sounding.delete(raw); }
      pending = true;
      if (on) chords++;
    } else if (on) harps++;
    check(clock);
    // a chord let go inside SETTLE_MS keeps every note it had when the letting go began
    if (role === "chord" && !on && !sounding.size && runFrom && clock - runAt < G.SETTLE_MS) {
      const closed = staff._state().filter(c => c.role === "chord").pop();
      if (closed && runFrom.some(n => !closed.notes.includes(n))) { bad++; fail(`${file} at ${clock} ms: let go, the column holds ${closed.notes.join(".")} of ${runFrom.sort((a, b) => a - b).join(".")}`); }
    }
    if (role === "chord" && !sounding.size) runFrom = null;
    if (bad > 5) break;
  }
  console.log(`staff ${file}: ${chords} chord and ${harps} harp notes, at most ${most} columns`);
}

if (failures) { console.log("staff: FAILED"); process.exit(1); }
console.log("staff: the score scrolls, holds and settles as it should");

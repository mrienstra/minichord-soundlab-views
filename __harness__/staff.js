"use strict";
/* Checks the notation panel's scrolling score (staff.js, "the score").
 *
 * Unit checks: a chord's voices landing a few ms apart are one column, and so is a
 * change inside SETTLE_MS of its first note; a change later (F held, then F/C) is a
 * new column, the old one past. Letting a chord go a voice at a time adds nothing;
 * a voice let go with the rest still held is a new column only once they have
 * stayed. A harp note is a column, live until let go; plucks within STRUM_GAP_MS one way
 * across the strings stack into one, a rolled chord, until a string repeats, the way
 * turns, STRUM_SPAN_MS passes or the octave sign changes; no two heads in a column meet.
 * A held chord draws a line
 * from each sounding note to the present; let go, its lines stay, dimmed, to the
 * last harp note over it, while that note is on the staff. The newest column sits
 * at the right edge from the first note and the oldest fade and go; a chord still
 * held, pushed past the edge, waits there whole while the rest fade behind it, and
 * let go, fades there. A silence of BREAK_MS (after a harp note whose off came at the
 * finger's lift, HARP_RING_MS more) puts a break before the next note. A note whose letter was drawn otherwise
 * earlier in the phrase, on the staff, is signed, and stays as first drawn. The
 * rhythm engine's chords keep their colour; clear() empties the score; a key
 * change keeps it.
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
  const RIGHT = G.WIDTH - G.RIGHT_PAD - 2;
  if (Math.abs(h2.x + h2.width - RIGHT) > 0.01) fail(`the newest column sits at the right edge from the first note: ${h2.x + h2.width}`);
  if (st().some(c => c.opacity !== 1)) fail(`nothing fades while the staff is filling: ${JSON.stringify(st().map(c => c.opacity))}`);
  s.noteOff("harp", 76);
  chordOff([60, 64, 67]);
  if (s._holds() !== 0 || st()[0].live) fail(`let go, C is past and draws no live lines: ${brief()} ${s._holds()}`);
  // its lines stay, dimmed, to the last note played over it
  const endH2 = st()[2].x + st()[2].width - 9 + 6;
  if (s._holds(true) !== 3 || s._holdEnds().some(x => Math.abs(x - endH2) > 0.01)) fail(`let go, C keeps three dimmed lines to the last harp note: ${s._holds(true)} ${s._holdEnds()}`);

  // F, then 700 ms on F/C (F's voice moves to C): two columns
  advance(400);
  chordOn([65, 69, 72]);
  advance(700);
  s.noteOff("chord", 65); s.noteOn("chord", 60);
  if (!brief().endsWith("c:65.69.72 c:60.69.72*")) fail(`F held, then F/C, is two columns: ${brief()}`);
  chordOff([60, 69, 72]);
  // a chord changed under the harp: the first's lines end at the last note played over it
  advance(300);
  chordOn([62, 65, 69]); advance(200); s.noteOn("harp", 74); advance(100); s.noteOff("harp", 74);
  advance(200); s.noteOff("chord", 62); s.noteOn("chord", 60); advance(200);
  s.noteOn("harp", 76); advance(100); s.noteOff("harp", 76);
  {
    const k = st(), dm = k[k.length - 4], h = k[k.length - 3];
    if (k.slice(-4).map(c => c.role[0]).join("") !== "chch") fail(`Dm, a harp note, Dm/C, a harp note: ${brief()}`);
    const endH = h.x + h.width - 9 + 6;
    if (s._holds(true) < 3 || s._holdEnds().filter(x => Math.abs(x - endH) < 0.01).length !== 3) fail(`Dm's lines end at the harp note over it: ${s._holdEnds()}`);
    if (s._holds() !== 3) fail(`Dm/C, held, draws its own three: ${s._holds()}`);
    if (dm.notes.join(".") !== "62.65.69") fail(`the first is Dm: ${dm.notes}`);
  }
  chordOff([60, 65, 69]);
  advance(G.BREAK_MS + 10);   // a silence: the next note starts a phrase
  // and a change inside SETTLE_MS of the first note is the same column
  chordOn([67, 71, 74]); advance(S - 30); s.noteOn("chord", 77);
  if (!brief().endsWith("h:76 b: c:67.71.74.77*")) fail(`after a silence, a break; a voice landing ${S - 30} ms in joins the chord: ${brief()}`);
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
    if (Math.abs(l.x + l.width - (G.WIDTH - G.RIGHT_PAD - 2)) > 0.01) offEdge++;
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
  // a pause, the faded columns behind it dropped: the held chord stays where it waits
  advance(G.GONE_MS + 100); s.reflow();
  if (Math.abs(st()[0].x - (G.contentLeft() + 4)) > 0.01 || st()[0].role !== "chord") fail(`held, the pinned chord stays put once what's behind it goes: ${JSON.stringify(st()[0])}`);
  const hidden = new Set(st().filter(c => c.opacity === 0).map(c => c.id));
  chordOff([67, 71, 74]);
  advance(10);
  if (st()[0].role === "chord" && st()[0].opacity > 0) fail(`let go, the pinned chord fades with the rest: ${JSON.stringify(st()[0])}`);
  if (st()[0].role === "chord" && Math.abs(st()[0].x - (G.contentLeft() + 4)) > 0.01) fail(`let go, the pinned chord fades where it waited: ${st()[0].x}`);
  if (s._holds(true) !== 3 || s._holdStarts().some(x => x < G.contentLeft() + 4)) fail(`let go, the pinned chord's lines stay, from the left edge: ${s._holds(true)} ${s._holdStarts()}`);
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
  // courtesy signs: in D (two sharps), C natural after C# is signed, and again unsigned;
  // a letter drawn two ways in one column is signed both times; a break forgets
  chordOff([62, 65, 69]);
  s.clear(); s.setKey(2);
  const harp = (n, gap) => { advance(gap || 200); s.noteOn("harp", n); advance(60); s.noteOff("harp", n); };
  const sg = () => st().filter(c => c.role !== "break").slice(-1)[0].signed;
  harp(73); if (sg() !== "0") fail(`C# in D needs no sign: ${sg()}`);
  harp(72); if (sg() !== "1") fail(`C after C# in D is signed natural: ${sg()}`);
  harp(72); if (sg() !== "1") fail(`C natural again is still off the signature, signed: ${sg()}`);
  harp(73); if (sg() !== "1") fail(`C# after C natural is signed sharp again: ${sg()}`);
  harp(73); if (sg() !== "0") fail(`C# after C# needs no sign: ${sg()}`);
  harp(85); if (sg() !== "0") fail(`C# an octave up after C# needs no sign: ${sg()}`);
  s.setKey(0);
  harp(66); harp(65);
  if (sg() !== "1") fail(`in C, F after F# is signed natural: ${sg()}`);
  harp(65); if (sg() !== "0") fail(`in C, F after F natural needs nothing: ${sg()}`);
  harp(66); harp(65, G.BREAK_MS + 10);
  if (st().slice(-2)[0].role !== "break" || sg() !== "0") fail(`after a break, F is plain again: ${brief()} ${sg()}`);
  chordOn([62, 65, 66]); advance(10);
  if (sg() !== "011") fail(`F and F# in one chord are both signed: ${sg()}`);
  chordOff([62, 65, 66]);
  // the held chord re-spelled (Gb read again as F#) re-reads the courtesy signs after it
  let asFlat = true;
  s.setSpeller((role, m) => (role === "chord" && m === 66 ? (asFlat ? { letter: 4, alt: -1 } : { letter: 3, alt: 1 }) : null));
  advance(G.BREAK_MS + 10);
  chordOn([62, 66, 69]); advance(200); s.noteOn("harp", 67); advance(60); s.noteOff("harp", 67);
  if (sg() !== "1") fail(`G after a Gb is signed natural: ${sg()}`);
  asFlat = false; s.reflow();
  if (sg() !== "0") fail(`the Gb re-spelled F#, the G played after it needs nothing: ${sg()}`);
  chordOff([62, 66, 69]);
  s.setSpeller(() => null);
  // a silence shorter than BREAK_MS, or while the rhythm engine plays, is no break
  const nb = () => st().filter(c => c.role === "break").length;
  const b0 = nb();
  harp(67, G.BREAK_MS - 100);
  if (nb() !== b0) fail(`a pause under BREAK_MS is no break: ${brief()}`);
  s.setRhythm(true);
  chordOn([60, 64, 67]); advance(100); chordOff([60, 64, 67]); advance(G.BREAK_MS + 500); chordOn([60, 64, 67]);
  if (nb() !== b0) fail(`the rhythm engine's gaps are no break: ${brief()}`);
  chordOff([60, 64, 67]); s.setRhythm(false);
  // clear() empties it
  s.clear();
  advance(G.BREAK_MS * 2);
  if (st().length || s._holds()) fail("clear() empties the score");
  s.noteOn("chord", 60);
  if (brief() !== "c:60*") fail(`after clear(), the next note starts afresh: ${brief()}`);
  s.noteOff("chord", 60);

  // a chord let go under the harp, then scrolled off: its lines run on, from the left
  // edge, while the notes it was held under are on the staff
  s.clear(); advance(100);
  chordOn([60, 64, 67]); advance(100);
  for (let i = 0; i < 9; i++) harp(72 + i, 100);
  chordOff([60, 64, 67]);
  for (let i = 0; i < 4; i++) harp(84, 100);
  {
    const c = st().find(k => k.role === "chord");
    if (!c || c.opacity > 0) fail(`the chord has scrolled off: ${JSON.stringify(c)}`);
    if (s._holds(true) !== 3 || s._holdStarts().some(x => Math.abs(x - (G.contentLeft() + 4)) > 0.01)) fail(`its lines run on from the left edge: ${s._holds(true)} ${s._holdStarts()}`);
    for (let i = 0; i < 14; i++) harp(86, 100);
    if (s._holds(true) !== 0) fail(`once the last note it was held under has gone, so have its lines: ${s._holds(true)}`);
    if (st().some(k => k.role === "chord")) fail("and so has the chord");
  }

  // courtesy signs are read once, against what's on the staff
  s.clear(); s.setKey(0); advance(G.BREAK_MS * 2);
  harp(66);                       // F#
  const fsId = st()[0].id;
  for (let i = 0; i < 30 && st().find(k => k.id === fsId).opacity > 0; i++) harp([67, 69, 71, 72, 74, 76, 79][i % 7], 100);
  if (!st().find(k => k.id === fsId)) fail("the F# is faded but not yet dropped");
  harp(65, 10);
  if (sg() !== "0") fail(`F just after the F# faded from the staff is plain: ${sg()}`);
  s.clear(); advance(G.BREAK_MS * 2);
  harp(66); chordOn([62, 65, 69]); advance(50);
  const dmSigned = sg(), dmW = st().slice(-1)[0].width;
  if (dmSigned !== "010") fail(`Dm after F# signs its F: ${dmSigned}`);
  for (let i = 0; i < 16; i++) { harp([72, 74, 76, 79][i % 4], 100); advance(G.GONE_MS); s.reflow(); }
  const dmNow = st().find(k => k.role === "chord");
  if (!dmNow || dmNow.signed !== "010" || Math.abs(dmNow.width - dmW) > 0.01) fail(`held, Dm keeps its sign after the F# has gone: ${JSON.stringify(dmNow)}`);
  chordOff([62, 65, 69]);
  // comma signs count: an E with a syntonic arrow, then a plain E, is signed
  s.clear(); advance(G.BREAK_MS * 2);
  let arrow = true;
  s.setSpeller((role, m) => (m === 64 ? (arrow ? { letter: 2, alt: 0, heji: { 5: 1 } } : { letter: 2, alt: 0 }) : null));
  harp(64); arrow = false; harp(64);
  if (sg() !== "1") fail(`a plain E after an arrowed E is signed: ${sg()}`);
  s.setSpeller(() => null);
  // in G, a chord with F and F#, then F#: signed
  s.clear(); s.setKey(1); advance(G.BREAK_MS * 2);
  chordOn([62, 65, 66]); advance(50); chordOff([62, 65, 66]);
  harp(66);
  if (sg() !== "1") fail(`F# after a chord with F and F# is signed: ${sg()}`);
  s.setKey(0);

  // strums: plucks within STRUM_GAP_MS of each other, one way across the strings, are one
  // column, a rolled chord, its arrow the way it went
  s.clear(); advance(G.BREAK_MS * 2);
  const strum = (notes, gap) => notes.forEach((n, i) => { if (i) advance(gap); s.noteOn("harp", n); });
  const harpOff = notes => notes.forEach(n => s.noteOff("harp", n));
  strum([60, 64, 67, 72, 76, 79], 15);
  {
    const k = st().slice(-1)[0];
    if (st().length !== 1 || k.notes.join(".") !== "60.64.67.72.76.79" || !k.live || !k.rolled || k.arrow !== "up") fail(`a quick strum up is one live rolled column: ${JSON.stringify(k)}`);
  }
  advance(30); harpOff([60, 64, 67]);
  if (!st().slice(-1)[0].live) fail("a strum stays live while any of its strings rings");
  harpOff([72, 76, 79]);
  if (st().slice(-1)[0].live) fail("let go, the strum is past");
  advance(300); strum([79, 76, 72, 67], 20);
  if (brief().split(" ").length !== 2 || st().slice(-1)[0].arrow !== "down") fail(`a strum down, its own column, arrow down: ${brief()}`);
  // turning back is a new strum, even at once
  advance(20); strum([69, 74], 20);
  if (!brief().endsWith("h:67.72.76.79* h:69.74*")) fail(`down then straight back up is two strums: ${brief()}`);
  harpOff([79, 76, 72, 67, 69, 74]);
  // a string plucked again is a new column; so is a pluck after STRUM_GAP_MS
  advance(300); strum([60, 64, 64], 15);
  if (!brief().endsWith("h:60.64* h:64*")) fail(`a string again starts a new column: ${brief()}`);
  advance(G.STRUM_GAP_MS + 5); s.noteOn("harp", 67);
  if (!brief().endsWith("h:64* h:67*")) fail(`a pluck after STRUM_GAP_MS is its own column: ${brief()}`);
  harpOff([60, 64, 64, 67]);
  // a slow, steady strum is cut at STRUM_SPAN_MS
  advance(300);
  const slow = []; for (let n = 48; slow.length * 55 <= G.STRUM_SPAN_MS + 60; n += 2) slow.push(n);
  strum(slow, 55);
  if (st().slice(-2)[0].notes.length + st().slice(-1)[0].notes.length !== slow.length || st().slice(-2)[0].role !== "harp" || st().slice(-2)[0].notes.length < 3) fail(`a strum longer than STRUM_SPAN_MS goes on in a new column: ${brief()}`);
  harpOff(slow);
  // a chord changed between plucks ends the strum
  advance(300); chordOn([60, 64, 67]); advance(100);
  strum([72, 76], 15); s.noteOff("chord", 60); s.noteOn("chord", 59); advance(15); s.noteOn("harp", 79);
  if (!brief().endsWith("h:72.76* c:59.64.67* h:79*")) fail(`a chord between plucks ends the strum: ${brief()}`);
  harpOff([72, 76, 79]); chordOff([59, 64, 67]);
  // a full sweep up four octaves: under C6 one column, above it another, under 8va; no
  // head lands on another
  const meet = k => k.heads.some((a, i) => k.heads.some((b, j) => j > i && Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 8));
  advance(300);
  const sweep = [48, 52, 55, 60, 64, 67, 72, 76, 79, 84, 88, 91];
  strum(sweep, 12);
  {
    const two = st().slice(-2);
    if (two.map(k => k.notes.join(".")).join(" ") !== "48.52.55.60.64.67.72.76.79.84 88.91" || two[1].octave !== "visible" || two[0].octave !== null) fail(`a sweep past C6 goes on under its own 8va: ${brief()} ${two.map(k => k.octave)}`);
    if (two.some(meet)) fail(`no head of the sweep lands on another: ${JSON.stringify(two.map(k => k.heads))}`);
  }
  harpOff(sweep);
  // E F F# G strummed: F and F# on one line, a second either side: four heads apart
  advance(300); strum([64, 65, 66, 67], 12);
  if (meet(st().slice(-1)[0]) || st().slice(-1)[0].notes.length !== 4) fail(`E F F# G: no two heads meet: ${JSON.stringify(st().slice(-1)[0].heads)}`);
  harpOff([64, 65, 66, 67]);
  // a ringing strum isn't re-spelled once another column follows it
  advance(300);
  let flat = false;
  s.setSpeller((role, m) => (role === "harp" && m === 63 ? (flat ? { letter: 2, alt: -1 } : { letter: 1, alt: 1 }) : null));
  strum([60, 63, 67], 12); advance(300); s.noteOn("harp", 72);
  const ringBefore = JSON.stringify(st().slice(-2)[0].heads);
  flat = true; s.reflow();
  if (JSON.stringify(st().slice(-2)[0].heads) !== ringBefore) fail(`a strum still ringing, no longer the newest, keeps its spelling: ${ringBefore} became ${JSON.stringify(st().slice(-2)[0].heads)}`);
  harpOff([60, 63, 67, 72]); s.setSpeller(() => null);
  // a chord voice let go just before a strum: the chord's change goes before the strum
  advance(300); chordOn([60, 64, 67, 72]); advance(300);
  s.noteOff("chord", 72); advance(30); strum([76, 79, 84], 12);
  advance(S * 2);
  if (!brief().endsWith("c:60.64.67.72 c:60.64.67* h:76.79.84*")) fail(`a voice let go before a strum changes the chord before it: ${brief()}`);
  harpOff([76, 79, 84]); chordOff([60, 64, 67]);
  // a single pluck is no rolled chord
  advance(300); s.noteOn("harp", 72);
  if (st().slice(-1)[0].rolled) fail("one pluck draws no wavy line");
  if (st().slice(-1)[0].glides || !st().slice(-2)[0].glides) fail(`the newest column doesn't glide (it grows in place), the rest do: ${JSON.stringify(st().map(c => c.glides))}`);
  s.noteOff("harp", 72);

  // the silence is counted from when everything was let go, not from a stray note-off
  s.clear(); advance(100);
  chordOn([60, 64, 67]); advance(100); chordOff([60, 64, 67]); advance(1400);
  s.noteOff("chord", 50); advance(G.BREAK_MS - 1400 + 10);
  s.noteOn("chord", 60);
  if (brief() !== "c:60.64.67 b: c:60*") fail(`a stray note-off doesn't restart the silence: ${brief()}`);
  s.noteOff("chord", 60);
  // a harp note's off comes when it has rung out (the firmware's default): silence from there
  s.clear(); advance(100);
  harp(72); harp(74, G.BREAK_MS + 10);
  if (brief() !== "h:72 b: h:74") fail(`a harp note rung out, then BREAK_MS of silence, is a break: ${brief()}`);
  // sent at the finger's lift instead (patch 215), the string rings on: HARP_RING_MS more
  s.setHarpOffAtLift(() => true);
  s.clear(); advance(100);
  harp(72); harp(74, G.BREAK_MS + 10);
  if (brief() !== "h:72 h:74") fail(`off at the lift, a slow harp melody has no breaks: ${brief()}`);
  harp(76, G.BREAK_MS + G.HARP_RING_MS + 10);
  if (brief() !== "h:72 h:74 b: h:76") fail(`off at the lift, a note rung out and then silence is a break: ${brief()}`);
  s.setHarpOffAtLift(null);
}

/* ---- capture replays ------------------------------------------------------- */
const files = fs.readdirSync(__dirname).filter(f => /^(neonpad|harp)-capture[\w-]*\.json$/.test(f)).sort();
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
  let most = 0, chords = 0, harps = 0, bad = 0, breaks = 0;
  const check = when => {
    const st = staff._state();
    most = Math.max(most, st.length);
    if (st.length > 64) { bad++; fail(`${file} at ${when} ms: ${st.length} columns`); }
    if (st.some(c => !Number.isFinite(c.x) || !Number.isFinite(c.width) || c.x + c.width > right + 0.01)) { bad++; fail(`${file} at ${when} ms: a column out of place`); }
    if (st.length && st[0].role === "break" && st.length < 3) { bad++; fail(`${file} at ${when} ms: a break first`); }
    if (st.some((c, i) => i && c.role === "break" && st[i - 1].role === "break")) { bad++; fail(`${file} at ${when} ms: two breaks in a row`); }
    breaks = Math.max(breaks, st.filter(c => c.role === "break").length);
    // no two heads of a column meet
    const meets = st.find(c => (c.heads || []).some((a, i) => c.heads.some((b, j) => j > i && Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 8)));
    if (meets) { bad++; fail(`${file} at ${when} ms: two heads meet in column ${meets.id} (${meets.notes}): ${JSON.stringify(meets.heads)}`); }
    // what can be seen doesn't overlap
    const seen = st.filter(c => c.opacity > 0);
    for (let i = 1; i < seen.length; i++) {
      if (seen[i - 1].x + seen[i - 1].width > seen[i].x + 0.01) { bad++; fail(`${file} at ${when} ms: columns ${seen[i - 1].id} and ${seen[i].id} overlap (${seen[i - 1].x}+${seen[i - 1].width} > ${seen[i].x})`); break; }
    }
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
  console.log(`staff ${file}: ${chords} chord and ${harps} harp notes, at most ${most} columns, ${breaks} breaks on the staff at once`);
}

if (failures) { console.log("staff: FAILED"); process.exit(1); }
console.log("staff: the score scrolls, holds and settles as it should");

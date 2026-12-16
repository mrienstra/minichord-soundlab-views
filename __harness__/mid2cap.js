"use strict";
/* Reads a Sound Lab "Record MIDI" file back into capture events, so a recording can
 * be replayed by the harnesses.
 *
 *   node __harness__/mid2cap.js recording.mid > __harness__/harp-capture-name.json
 *
 * The recorder (soundlab.js, midiRec) writes a format-1 file: a "minichord chords"
 * track with the tempo first, then "minichord harp". Each note on or off becomes
 * [ms since the previous event, role, 1 for on or 0 for off, note]. The recorder
 * rounds times to 480 ticks a beat at the patch's tempo, so they come back within a
 * millisecond at 120 bpm (1.5 at 60, 2.6 at 30). Events at the same moment keep their
 * order within a track; across tracks, chord before harp. One tempo (the last); the
 * role comes from the track's name, so another program's file reads as all chord.
 * Add "patchFrom" (a capture with a patch) before the harness replays it.
 */
const fs = require("fs");
const b = fs.readFileSync(process.argv[2]);
let p = 0;
const u32 = () => { const v = b.readUInt32BE(p); p += 4; return v; };
const u16 = () => { const v = b.readUInt16BE(p); p += 2; return v; };
const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80); return v; };
if (b.toString("ascii", 0, 4) !== "MThd") throw new Error("not a MIDI file");
p = 8; u16(); const ntr = u16(), tpq = u16();
let usPerQ = 500000;
const evs = [];
for (let t = 0; t < ntr; t++) {
  if (b.toString("ascii", p, p + 4) !== "MTrk") throw new Error("bad track");
  p += 4; const end = u32() + p;
  let tick = 0, name = "", run = 0;
  const mine = [];
  while (p < end) {
    tick += vlq();
    let st = b[p];
    if (st & 0x80) p++; else st = run;
    if (st === 0xff) {
      const type = b[p++], len = vlq();
      if (type === 0x51) usPerQ = (b[p] << 16) | (b[p + 1] << 8) | b[p + 2];
      if (type === 0x03) name = b.toString("ascii", p, p + len);
      p += len;
    } else if (st === 0xf0 || st === 0xf7) { const n = vlq(); p += n; }
    else {
      run = st;
      const hi = st & 0xf0, d1 = b[p++], d2 = (hi === 0xc0 || hi === 0xd0) ? 0 : b[p++];
      if (hi === 0x90 || hi === 0x80) mine.push({ tick, on: hi === 0x90 && d2 > 0 ? 1 : 0, note: d1 });
    }
  }
  p = end;
  const role = /harp/i.test(name) ? "harp" : "chord";
  mine.forEach(e => evs.push({ ...e, role, ord: evs.length }));
}
const ms = tick => tick * usPerQ / 1000 / tpq;
evs.sort((a, c) => a.tick - c.tick || a.ord - c.ord);
let last = 0;
const out = evs.map(e => { const t = ms(e.tick); const dt = Math.round(t - last); last += dt; return [dt, e.role, e.on, e.note]; });
process.stdout.write(JSON.stringify({ source: process.argv[2].split("/").pop(), events: out }) + "\n");

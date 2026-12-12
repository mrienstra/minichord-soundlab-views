/* circle.js: a live pitch-class circle for the Play view.
 *
 * The twelve pitch classes sit around a clock face with C at twelve o'clock, in
 * one of two orders: chromatic (a semitone per hour) or fifths (a fifth per
 * hour, so F C G D A E B sit side by side as the device's columns do, and
 * chords a fifth apart are neighbours). The chord voices light their dots and
 * are joined into a polygon, so every chord quality has one shape in every key
 * (transposing only rotates it). Harp strings light a ring and ripple as they are plucked. The
 * held chord's name sits in the middle and its root gets a second ring. When
 * one held chord gives way to another, its shape stays behind for a moment as
 * a fading dashed trail, so the move between them (what stayed, what moved)
 * can be seen.
 *
 * Octaves fold together here: C3 and C5 are the same dot. The staff keeps the
 * register; this view keeps the shape.
 *
 * Notes come from the raw note stream, counted per role as the staff counts
 * them, so nothing is guessed about buttons. The chord name and root come from
 * the mirror's own readout (devicemap's readoutChord), so the two never
 * disagree and there is only one chord matcher in the app.
 *
 * Built once and then only restyled: a note event changes classes, one
 * polygon's points and some text, and never creates elements.
 */
(function (window) {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";

  // ---- geometry -----------------------------------------------------------
  const SIZE = 240;              // viewBox is SIZE x SIZE
  const MID = SIZE / 2;
  const RADIUS = 90;             // centre of the dots
  const DOT = 17;                // dot radius: room for a two-character label at a readable size
  const ROOT_RING = DOT + 4;     // the held chord's root wears a second ring

  // where a pitch class sits on the face, C at twelve o'clock either way. Seven
  // semitones is a fifth, and 7 is its own inverse mod 12, so the fifths order is
  // one multiplication: G (7) lands on 1, D (2) on 2, F (5) on 11.
  const ORDERS = {
    chromatic: pc => pc,
    fifths: pc => (pc * 7) % 12,
  };
  const slotOf = (pc, order) => (ORDERS[order] || ORDERS.chromatic)(pc);
  const angleOf = slot => slot * Math.PI / 6;
  const xyOf = slot => [MID + RADIUS * Math.sin(angleOf(slot)), MID - RADIUS * Math.cos(angleOf(slot))];

  // ---- spelling -----------------------------------------------------------
  // the resting labels, before a sounding note brings its own spelling
  const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const FLAT_NAMES  = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
  const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
  // the alterations a dot can name, written as the mirror's readout writes them.
  // Quarter tones and HEJI fall back to the resting label: the circle has twelve
  // places, so it only ever claims a semitone.
  const ALT = { "-2": "♭♭", "-1": "♭", "0": "", "1": "#", "2": "x" };
  // the same rule as staff.js: the flat keys and the enharmonic keys drawn with flats
  const flatSide = key => (key >= 6 && key <= 11) || key >= 19;

  // MIDI from a divided tuning can carry a fraction; round to the nearest semitone
  const pcOf = midi => ((Math.round(midi) % 12) + 12) % 12;

  function label(pc, key, spelled) {
    if (spelled && !spelled.heji && String(spelled.alt) in ALT) return LETTERS[spelled.letter] + ALT[String(spelled.alt)];
    return (flatSide(key) ? FLAT_NAMES : SHARP_NAMES)[pc];
  }

  // the mirror's readout label as plain text, minus its octave subscript: a
  // pitch-class circle has no octave to show
  function plainChordName(html) {
    return String(html || "")
      .replace(/<sub class="dm-ro-oct">[^<]*<\/sub>/g, "")
      .replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&");
  }

  // the polygon's corners: the lit pitch classes in their order round the face
  function shapePoints(pcs, order) {
    return [...pcs].sort((a, b) => slotOf(a, order) - slotOf(b, order)).map(pc => xyOf(slotOf(pc, order)));
  }
  const GLIDE_MS = 450;   // the dots glide to a new order; matches .circle-node's transition
  // A shape becomes the trail only once it has been on screen this long: a chord change
  // passes through in-between sets as the firmware retunes one voice at a time (14 to 17 ms
  // apart), and those must not leave trails of their own.
  const TRAIL_SETTLE_MS = 150;
  const TRAIL_MS = 1600;     // how long the trail lingers, fading

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  }

  // the app's own motion setting (html.motion-off, which follows the OS when set to auto).
  // Its CSS rule shortens CSS animations only; the ripple is a Web Animation, so it asks.
  const reducedMotion = () => document.documentElement.classList.contains("motion-off");

  function create() {
    const root = document.createElement("div");
    root.className = "circle-panel";

    // the host fills this with the order switch (it owns the preference)
    const controls = document.createElement("div");
    controls.className = "circle-controls";
    root.appendChild(controls);

    const svg = el("svg", { class: "circle-svg", viewBox: `0 0 ${SIZE} ${SIZE}`, role: "img" });
    root.appendChild(svg);

    el("circle", { class: "circle-track", cx: MID, cy: MID, r: RADIUS }, svg);
    const trail = el("polygon", { class: "circle-trail", points: "" }, svg);   // behind the live shape
    const shape = el("polygon", { class: "circle-shape", points: "" }, svg);

    // each dot is drawn at the origin and moved into place by its group's CSS
    // transform, so a change of order can glide every dot at once
    const nodes = [];
    for (let pc = 0; pc < 12; pc++) {
      const g = el("g", { class: "circle-node" }, svg);
      const ripple = el("circle", { class: "circle-ripple", cx: 0, cy: 0, r: DOT }, g);
      const ring = el("circle", { class: "circle-root-ring", cx: 0, cy: 0, r: ROOT_RING }, g);
      const dot = el("circle", { class: "circle-dot", cx: 0, cy: 0, r: DOT }, g);
      const text = el("text", { class: "circle-label", x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "central" }, g);
      text.textContent = SHARP_NAMES[pc];
      nodes.push({ g, ripple, ring, dot, text, cls: "", name: SHARP_NAMES[pc] });
    }

    const nameText = el("text", { class: "circle-name", x: MID, y: MID, "text-anchor": "middle", "dominant-baseline": "central" }, svg);

    const legend = document.createElement("div");
    legend.className = "circle-legend";
    legend.innerHTML = '<span class="k-chord">● <b>chord</b></span><span class="k-harp">○ <b>harp</b></span>'
      + '<span class="k-rhythm">● <b>rhythm</b></span><span class="k-root">◎ <b>root</b></span>';
    root.appendChild(legend);

    const approxNote = document.createElement("div");
    approxNote.className = "circle-approx";
    approxNote.textContent = "This tuning divides the octave finer than twelve: each note is shown at its nearest semitone.";
    approxNote.hidden = true;
    root.appendChild(approxNote);

    let key = 0;
    let order = "chromatic";
    // the order the polygon is drawn in. It lags `order` through a glide: the shape stays on
    // the dots' starting places while it fades out, and is redrawn once they have arrived.
    let shapeOrder = order;
    let glideT = null;
    let speller = () => null;      // replaced by setSpeller once devicemap exists
    let chordIsRhythm = false;     // the chord port is carrying the rhythm engine
    let chord = null;              // { name, rootPc } from the mirror's readout, or null
    let lastName = null, lastPoints = null, lastShapeCls = null, lastNameCls = null;
    let trailOn = true;
    let shownSince = 0;            // when the current shape went up (Date.now)
    let trailPoints = "", trailT = null, trailAnim = null;
    const sounding = { chord: new Map(), harp: new Map() };   // midi -> count

    function place() {
      nodes.forEach((n, pc) => {
        const [x, y] = xyOf(slotOf(pc, order));
        n.g.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      });
      svg.setAttribute("aria-label", `Pitch circle in ${order === "fifths" ? "fifths" : "chromatic"} order: the notes sounding, by pitch class`);
    }

    function setTrailPoints(pts) {
      clearTimeout(trailT);
      trailT = null;
      if (trailAnim) { trailAnim.cancel(); trailAnim = null; }   // one fade at a time; finished ones don't pile up
      trailPoints = pts;
      trail.setAttribute("points", pts);
      if (!pts) return;
      // the fade is for the eye; the timer is what actually takes the trail away
      if (trail.animate) trailAnim = trail.animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: TRAIL_MS, easing: "ease-in", fill: "forwards" });
      trailT = setTimeout(() => setTrailPoints(""), TRAIL_MS);
    }

    // pitch class -> the first sounding midi note on it, so a lit dot can wear that note's spelling
    function byPc(bag) {
      const out = new Map();
      bag.forEach((n, midi) => { const pc = pcOf(midi); if (!out.has(pc)) out.set(pc, midi); });
      return out;
    }

    function refresh() {
      const chordPcs = byPc(sounding.chord), harpPcs = byPc(sounding.harp);

      nodes.forEach((n, pc) => {
        const inChord = chordPcs.has(pc), inHarp = harpPcs.has(pc);
        const isRoot = !!chord && chord.rootPc === pc && (inChord || inHarp);   // never when rootPc is null
        const cls = "circle-node"
          + (inChord ? (chordIsRhythm ? " is-rhythm" : " is-chord") : "")
          + (inHarp ? " is-harp" : "")
          + (isRoot ? " is-root" : "");
        if (cls !== n.cls) { n.cls = cls; n.g.setAttribute("class", cls); }
        const role = inChord ? "chord" : inHarp ? "harp" : null;
        const name = label(pc, key, role ? speller(role, (role === "chord" ? chordPcs : harpPcs).get(pc)) : null);
        if (name !== n.name) { n.name = name; n.text.textContent = name; }
      });

      const pts = chordPcs.size >= 2 ? shapePoints(chordPcs.keys(), shapeOrder).map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") : "";
      if (pts !== lastPoints) {
        // a held shape giving way leaves its trail (not the rhythm engine's, which changes every step)
        const held = lastPoints && lastPoints.split(" ").length >= 3 && Date.now() - shownSince >= TRAIL_SETTLE_MS;
        if (trailOn && !chordIsRhythm && held) setTrailPoints(lastPoints);
        lastPoints = pts;
        shownSince = Date.now();
        shape.setAttribute("points", pts);
      }
      const shapeCls = "circle-shape" + (chordIsRhythm ? " is-rhythm" : "");
      if (shapeCls !== lastShapeCls) { lastShapeCls = shapeCls; shape.setAttribute("class", shapeCls); }

      // The name is bright only while its root sounds. The readout trails a chord change by a few
      // tens of ms and keeps the last name through anything it cannot read, so "something is
      // sounding" would light a name that no longer matches the dots.
      const name = chord ? chord.name : "";
      if (name !== lastName) { lastName = name; nameText.textContent = name; }
      const named = !!chord && (chord.rootPc == null ? chordPcs.size > 0 : (chordPcs.has(chord.rootPc) || harpPcs.has(chord.rootPc)));
      const nameCls = "circle-name" + (named ? " is-live" : "");
      if (nameCls !== lastNameCls) { lastNameCls = nameCls; nameText.setAttribute("class", nameCls); }
    }

    place();

    function pluck(midi) {
      const r = nodes[pcOf(midi)].ripple;
      if (!r.animate || reducedMotion()) return;
      r.animate([{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(1.9)", opacity: 0 }],
        { duration: 520, easing: "ease-out" });
    }

    return {
      el: root,
      // whoever knows what is being played supplies (role, midi) -> {letter, alt}
      setSpeller(fn) { speller = typeof fn === "function" ? fn : (() => null); },
      // re-label the notes already sounding, for when the spelling has caught up
      reflow() { refresh(); },
      setRhythm(on) {
        on = !!on;
        if (on === chordIsRhythm) return;
        chordIsRhythm = on;
        refresh();
      },
      setKey(k) {
        const kk = Math.max(0, Math.min(20, k | 0));
        if (kk === key) return;
        key = kk;
        refresh();
      },
      // "chromatic" or "fifths". The dots glide to their new places while the shape steps
      // aside, then it is redrawn through them: a polygon morphing between orders would
      // pass through shapes that mean nothing.
      // `instant` skips the glide (the first placement, before anything is on screen).
      setOrder(o, instant) {
        o = o === "fifths" ? "fifths" : "chromatic";
        if (o === order) return;
        order = o;
        clearTimeout(glideT);
        glideT = null;
        place();
        setTrailPoints("");   // drawn through the old places, it would point at the wrong dots
        const settle = () => { glideT = null; shapeOrder = order; root.classList.remove("circle-moving"); refresh(); };
        if (instant || reducedMotion()) { settle(); return; }
        root.classList.add("circle-moving");
        glideT = setTimeout(settle, GLIDE_MS);
      },
      controls,
      // whether a held chord leaves a fading trail when the next one replaces it
      setTrail(on) { trailOn = !!on; if (!trailOn) setTrailPoints(""); },
      // a divided octave (19, 24, 31) only fits this face to the nearest semitone
      setApprox(on) { approxNote.hidden = !on; },
      // the mirror's current readout: { name, rootPc } or null. rootPc is null when the root sits
      // between two semitones (a quarter-tone modifier in 24): the name shows, with no ring.
      setChord(c) {
        chord = c ? { name: String(c.name || ""), rootPc: Number.isFinite(c.rootPc) ? pcOf(c.rootPc) : null } : null;
        refresh();
      },
      noteOn(role, midi) {
        const bag = role === "harp" ? sounding.harp : sounding.chord;
        bag.set(midi, (bag.get(midi) || 0) + 1);
        refresh();
        if (role === "harp") pluck(midi);
      },
      noteOff(role, midi) {
        const bag = role === "harp" ? sounding.harp : sounding.chord;
        const n = (bag.get(midi) || 0) - 1;
        if (n > 0) bag.set(midi, n); else bag.delete(midi);
        refresh();
      },
      clear() { sounding.chord.clear(); sounding.harp.clear(); refresh(); },
      // for the harness: what is lit, without reading the DOM
      _state() {
        return {
          lit: nodes.map(n => n.cls),
          labels: nodes.map(n => n.name),
          order, moving: root.classList.contains("circle-moving"), transforms: nodes.map(n => n.g.style.transform),
          points: lastPoints, trail: trailPoints, name: lastName, nameLive: lastNameCls === "circle-name is-live", shape: lastShapeCls,
        };
      },
    };
  }

  window.PitchCircle = { create, plainChordName, _internals: { pcOf, label, shapePoints, xyOf, slotOf } };
})(window);

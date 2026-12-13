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
 * can be seen. Two root-relative options: label the dots by their degree from
 * the chord's root (R, 3, 5, ♭7) rather than by name, and turn the face so the
 * root sits at twelve o'clock, so every chord of one quality points the same
 * way whatever its root. And an octave option, which puts back what the face
 * folds away: beside each lit dot, outside the circle, the octaves it is
 * sounding in (F/C as C4 A4 C5 F5 shows "4 5" by C).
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
  const OCT_GAP = ROOT_RING + 7; // the octave numbers sit this far out from a dot's centre, clear of the root ring
  const OCT_MARGIN = 24;         // room round the face for them, added to the viewBox while they are on
  const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];   // C D E F G A B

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

  // a pitch class's degree above the root, by semitones. Some depend on the chord, read
  // from the readout's own type names (devicemap's TYPE_NAME): the augmented fifth is ♯5
  // (aug, jaug), the fully diminished seventh ♭♭7 (°7), a ninth chord's 2 is its 9 (maj9,
  // m9, add9, 6/9, h9), and the otonal hexad's 11th harmonic, nearest the tritone, is ♯11.
  const DEGREES = ["R", "♭2", "2", "♭3", "3", "4", "♭5", "5", "♭6", "6", "♭7", "7"];
  function degree(pc, rootPc, chordName) {
    const iv = ((pc - rootPc) % 12 + 12) % 12;
    const type = String(chordName || "").split("/")[0];   // the chord, not its slash bass
    if (iv === 8 && /aug/.test(type)) return "♯5";
    if (iv === 9 && /°7/.test(type)) return "♭♭7";
    if (iv === 2 && /9/.test(type)) return "9";
    if (iv === 6 && /hex/.test(type)) return "♯11";
    return DEGREES[iv];
  }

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

  // opts.secondary: a second circle shown beside the first (the host's "both" orders). It has
  // no controls, legend or tuning note of its own: the first one's serve both.
  function create(opts) {
    opts = opts || {};
    const root = document.createElement("div");
    root.className = "circle-panel" + (opts.secondary ? " is-secondary" : "");

    // the host fills this with the order switch (it owns the preference)
    const controls = document.createElement("div");
    controls.className = "circle-controls";
    if (!opts.secondary) root.appendChild(controls);

    // the face and, above it, a caption naming its order (written only when two circles sit
    // side by side, showOrderCaption). The caption is HTML, not SVG text: Chrome can leave SVG
    // text set while the Play view is still hidden unlaid-out, at zero width, for good.
    const faceBox = document.createElement("div");
    faceBox.className = "circle-facebox";
    const orderCap = document.createElement("div");
    orderCap.className = "circle-order-cap";
    const svg = el("svg", { class: "circle-svg", viewBox: `0 0 ${SIZE} ${SIZE}`, role: "img" });
    faceBox.append(orderCap, svg);
    root.appendChild(faceBox);

    // everything that turns with "root up": the track, the shapes and the dots. The
    // chord name in the middle stays outside it, upright.
    const face = el("g", { class: "circle-face" }, svg);
    el("circle", { class: "circle-track", cx: MID, cy: MID, r: RADIUS }, face);
    // the root rings, under the shape: its solid fill covers the ring's arc inside it and its
    // edges cross over the ring. The trail goes above the shape (dashed, no fill), so the
    // filled shape doesn't hide the part of the last chord's outline that falls inside it.
    const ringLayer = el("g", { class: "circle-rings" }, face);
    const shape = el("polygon", { class: "circle-shape", points: "" }, face);
    const trail = el("polygon", { class: "circle-trail", points: "" }, face);

    // each dot is drawn at the origin and moved into place by its group's CSS
    // transform, so a change of order can glide every dot at once
    const nodes = [];
    for (let pc = 0; pc < 12; pc++) {
      const ringPos = el("g", { class: "circle-ringpos" }, ringLayer);   // placed with its dot
      const ring = el("circle", { class: "circle-root-ring", cx: 0, cy: 0, r: ROOT_RING }, ringPos);
      const g = el("g", { class: "circle-node" }, face);
      const ripple = el("circle", { class: "circle-ripple", cx: 0, cy: 0, r: DOT }, g);
      const dot = el("circle", { class: "circle-dot", cx: 0, cy: 0, r: DOT }, g);
      const text = el("text", { class: "circle-label", x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "central" }, g);
      text.textContent = SHARP_NAMES[pc];
      const oct = el("text", { class: "circle-oct", x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "central" }, g);
      nodes.push({ g, ripple, ringPos, ring, dot, text, oct, cls: "", ringCls: "", name: SHARP_NAMES[pc], octText: "", octKey: "", octAnchor: "middle" });
    }

    const nameText = el("text", { class: "circle-name", x: MID, y: MID, "text-anchor": "middle", "dominant-baseline": "central" }, svg);
    let captionOn = false;

    const legend = document.createElement("div");
    legend.className = "circle-legend";
    legend.innerHTML = '<span class="k-chord">● <b>chord</b></span><span class="k-harp">○ <b>harp</b></span>'
      + '<span class="k-rhythm">● <b>rhythm</b></span><span class="k-root">◎ <b>root</b></span>';
    if (!opts.secondary) root.appendChild(legend);

    const approxNote = document.createElement("div");
    approxNote.className = "circle-approx";
    approxNote.textContent = "This tuning divides the octave finer than twelve: each note is shown at its nearest semitone.";
    approxNote.hidden = true;
    if (!opts.secondary) root.appendChild(approxNote);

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
    let degreesOn = false, rootUp = false, octavesOn = false;
    let faceAngle = 0;             // degrees, unwrapped so each turn takes the short way round
    let shownSince = 0;            // when the current shape went up (Date.now)
    let trailPoints = "", trailT = null, trailAnim = null;
    const sounding = { chord: new Map(), harp: new Map() };   // midi -> count

    // an octave list sits out along its dot's spoke, upright, anchored on the side away from the
    // circle (left of a dot on the left, right of one on the right, centred at top and bottom)
    function placeOct(n, pc) {
      const a = slotOf(pc, order) * 30;
      const ux = Math.sin(a * Math.PI / 180), uy = -Math.cos(a * Math.PI / 180);
      n.oct.style.transform = `translate(${(ux * OCT_GAP).toFixed(1)}px, ${(uy * OCT_GAP).toFixed(1)}px) rotate(${-faceAngle}deg)`;
      const side = Math.sin((a + faceAngle) * Math.PI / 180);
      const anchor = side > 0.35 ? "start" : side < -0.35 ? "end" : "middle";
      if (anchor !== n.octAnchor) { n.octAnchor = anchor; n.oct.setAttribute("text-anchor", anchor); }
    }

    function place() {
      nodes.forEach((n, pc) => {
        const [x, y] = xyOf(slotOf(pc, order));
        const t = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        n.g.style.transform = t;
        n.ringPos.style.transform = t;
        placeOct(n, pc);
      });
      orderCap.textContent = captionOn ? (order === "fifths" ? "fifths" : "chromatic") : "";
      svg.setAttribute("aria-label", `Pitch circle in ${order === "fifths" ? "fifths" : "chromatic"} order`
        + (rootUp ? ", turned to put the chord's root at the top" : "") + ": the notes sounding, by pitch class");
    }

    // Root up: turn the face so the root's slot is at twelve o'clock. With no root read (after
    // a reset) it stays where it is rather than swinging back to C. The labels turn the other
    // way, so they stay upright through the turn.
    function turn(named) {
      let target = 0;
      if (rootUp && named && chord && chord.rootPc != null) target = -slotOf(chord.rootPc, order) * 30;
      else if (rootUp) return;
      const delta = ((target - faceAngle) % 360 + 540) % 360 - 180;
      if (delta === 0) return;
      faceAngle += delta;
      face.style.transform = `rotate(${faceAngle}deg)`;
      nodes.forEach((n, pc) => { n.text.style.transform = `rotate(${-faceAngle}deg)`; placeOct(n, pc); });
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

    // the octave a note is written in, scientific pitch (C4 is middle C), by its spelled letter
    // as the staff writes it: a B# sounding as C4 is B#3, a C♭ sounding as B3 is C♭4
    function octaveOf(role, midi) {
      const sp = speller(role, midi);
      if (sp && Number.isInteger(sp.letter)) return Math.round((midi - LETTER_PC[sp.letter]) / 12) - 1;
      return Math.floor(Math.round(midi) / 12) - 1;
    }

    // pitch class -> the first sounding midi note on it, so a lit dot can wear that note's spelling
    function byPc(bag) {
      const out = new Map();
      bag.forEach((n, midi) => { const pc = pcOf(midi); if (!out.has(pc)) out.set(pc, midi); });
      return out;
    }

    function refresh() {
      const chordPcs = byPc(sounding.chord), harpPcs = byPc(sounding.harp);
      // The name is bright only while its root sounds. The readout trails a chord change by a few
      // tens of ms and keeps the last name through anything it cannot read, so "something is
      // sounding" would light a name that no longer matches the dots.
      const named = !!chord && (chord.rootPc == null ? chordPcs.size > 0 : (chordPcs.has(chord.rootPc) || harpPcs.has(chord.rootPc)));
      // Degrees and root up count from the readout's root whether or not it is sounding this
      // instant: a harp strum or the rhythm engine sounds one note at a time, and asking for the
      // root itself would flip every label between degree and name note by note. They hold the
      // last chord read until the readout reads another.
      const rooted = !!chord && chord.rootPc != null;
      // pitch class -> (octave -> { chord: whether the chord has that one })
      const octaves = new Map();
      if (octavesOn) {
        ["chord", "harp"].forEach(role => sounding[role].forEach((count, midi) => {
          const pc = pcOf(midi), oct = octaveOf(role, midi);
          const byOct = octaves.get(pc) || new Map();
          const o = byOct.get(oct) || { chord: false };
          if (role === "chord") o.chord = true;
          byOct.set(oct, o);
          octaves.set(pc, byOct);
        }));
      }

      nodes.forEach((n, pc) => {
        const inChord = chordPcs.has(pc), inHarp = harpPcs.has(pc);
        const isRoot = !!chord && chord.rootPc === pc && (inChord || inHarp);   // never when rootPc is null
        const cls = "circle-node"
          + (inChord ? (chordIsRhythm ? " is-rhythm" : " is-chord") : "")
          + (inHarp ? " is-harp" : "")
          + (isRoot ? " is-root" : "");
        if (cls !== n.cls) { n.cls = cls; n.g.setAttribute("class", cls); }
        const ringCls = "circle-ringpos" + (isRoot ? " is-root" : "");
        if (ringCls !== n.ringCls) { n.ringCls = ringCls; n.ringPos.setAttribute("class", ringCls); }
        // the octaves it sounds in, lowest first, each in the harp's colour when only the harp
        // has it (rebuilt only when the list changes, which is once per note at most)
        const octs = octavesOn ? octaves.get(pc) : null;
        const list = octs ? [...octs.keys()].sort((p, q) => p - q) : [];
        const octKey = list.map(o => o + (octs.get(o).chord ? "c" : "h")).join(" ");
        if (octKey !== n.octKey) {
          n.octKey = octKey;
          n.octText = list.join(" ");
          n.oct.textContent = "";
          list.forEach((o, i) => {
            const t = document.createElementNS(SVG, "tspan");
            if (!octs.get(o).chord) t.setAttribute("class", "is-harp");
            t.textContent = (i ? " " : "") + o;
            n.oct.appendChild(t);
          });
        }
        const role = inChord ? "chord" : inHarp ? "harp" : null;
        const name = degreesOn && rooted
          ? degree(pc, chord.rootPc, chord.name)
          : label(pc, key, role ? speller(role, (role === "chord" ? chordPcs : harpPcs).get(pc)) : null);
        if (name !== n.name) { n.name = name; n.text.textContent = name; }
      });
      turn(rooted);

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

      const name = chord ? chord.name : "";
      if (name !== lastName) { lastName = name; nameText.textContent = name; }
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
        refresh();   // root up: the root has a new slot in this order, so the face turns with the glide
        setTrailPoints("");   // drawn through the old places, it would point at the wrong dots
        const settle = () => { glideT = null; shapeOrder = order; root.classList.remove("circle-moving"); refresh(); };
        if (instant || reducedMotion()) { settle(); return; }
        root.classList.add("circle-moving");
        glideT = setTimeout(settle, GLIDE_MS);
      },
      controls,
      // name this face's order above it, for when two circles are side by side
      showOrderCaption(on) { captionOn = !!on; place(); },
      // label the dots by degree from the sounding root (R, 3, ♭7) instead of by name
      setDegrees(on) { degreesOn = !!on; refresh(); },
      // turn the face so the sounding root sits at twelve o'clock
      setRootUp(on) {
        rootUp = !!on;
        if (!rootUp) turn(false);   // back to C at the top
        place();
        refresh();
      },
      // the octaves each lit note sounds in, as numbers outside the circle by its dot
      setOctaves(on) {
        octavesOn = !!on;
        const m = octavesOn ? OCT_MARGIN : 0;
        svg.setAttribute("viewBox", `${-m} ${-m} ${SIZE + 2 * m} ${SIZE + 2 * m}`);
        refresh();
      },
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
          octaves: nodes.map(n => n.octText), octRoles: nodes.map(n => n.octKey), octAnchors: nodes.map(n => n.octAnchor),
          rootRings: nodes.map(n => / is-root/.test(n.ringCls)),
          ringsUnderShape: face.nodeKids ? face.nodeKids.indexOf(ringLayer) < face.nodeKids.indexOf(shape) : null,
          faceAngle, labelTurns: nodes.map(n => n.text.style.transform || ""),
          order, moving: root.classList.contains("circle-moving"), transforms: nodes.map(n => n.g.style.transform),
          points: lastPoints, trail: trailPoints, name: lastName, nameLive: lastNameCls === "circle-name is-live", shape: lastShapeCls,
        };
      },
    };
  }

  window.PitchCircle = { create, plainChordName, label, _internals: { pcOf, label, shapePoints, xyOf, slotOf, degree } };
})(window);

/* staff.js: a live grand staff for the Play view.
 *
 * Draws what the minichord is sounding on a two-stave system — chord voices on
 * the bass stave, harp strings on the treble — with the key signature in place
 * and a roman numeral for the held chord. What has sounded scrolls to the left,
 * a column per chord and per harp note, the present at the right (see "the
 * score" below).
 *
 * The staves, clefs and key signature are static until the key changes. A
 * note event draws only the column it starts or changes; the rest just move.
 *
 * Positions are diatonic "steps": letter index (C=0..B=6) plus seven per octave,
 * so C4 is 28. Every staff line and space is one step, which makes placement a
 * subtraction and keeps enharmonics on the right line — F# sits on F, G♭ on G.
 */
(function (window) {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";

  // ---- geometry -----------------------------------------------------------
  const GAP = 9;                 // px between staff lines
  const HALF = GAP / 2;          // one diatonic step
  // the treble's top line leaves room above for a note drawn under an octave sign (up to
  // C6, four steps up) and, above that, the sign itself on a row of its own
  const TREBLE_TOP = 33;         // y of the treble's top line (F5, step 38)
  const BASS_TOP = 115;          // y of the bass's top line (A3, step 26)
  const OTTAVA_Y = 9;            // the baseline of the 8va / 15ma row
  const TREBLE_TOP_STEP = 38;
  const BASS_TOP_STEP = 26;
  const CLEF_X = 8;              // clefs sit hard left
  const KEYACC_W = 10;           // width of one key-signature accidental: a Bravura sharp, one staff space, and a pixel
  const LEFT = 52;               // fallback content start, before the clefs are measured
  const RIGHT_PAD = 14;
  const WIDTH = 360;
  const HEIGHT = 183;

  const trebleY = step => TREBLE_TOP + (TREBLE_TOP_STEP - step) * HALF;
  const bassY = step => BASS_TOP + (BASS_TOP_STEP - step) * HALF;

  // ---- spelling -----------------------------------------------------------
  // letter index and alteration for each pitch class, sharp-side and flat-side
  const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];   // natural pitch class of C D E F G A B
  const SHARP_SPELL = [[0,0],[0,1],[1,0],[1,1],[2,0],[3,0],[3,1],[4,0],[4,1],[5,0],[5,1],[6,0]];
  const FLAT_SPELL  = [[0,0],[1,-1],[1,0],[2,-1],[2,0],[3,0],[4,-1],[4,0],[5,-1],[5,0],[6,-1],[6,0]];

  // how each of the 21 key signatures is drawn. Notation has no eight-sharp
  // signature, so the keys past the usual twelve borrow their enharmonic
  // equivalent's: G# major is drawn as Ab, and so on.
  //   [accidental (1 sharp, -1 flat), count, drawn-as label or null]
  const KEY_SIG = [
    [1,0,null],[1,1,null],[1,2,null],[1,3,null],[1,4,null],[1,5,null],
    [-1,1,null],[-1,2,null],[-1,3,null],[-1,4,null],[-1,5,null],[-1,6,null],
    [1,6,null],[1,7,null],
    [-1,4,"A\u266d"],[-1,3,"E\u266d"],[-1,2,"B\u266d"],[-1,1,"F"],[1,0,"C"],
    [1,4,"E"],[-1,7,null],
  ];
  const SHARP_ORDER = [3,0,4,1,5,2,6];   // F C G D A E B, as letter indices
  const FLAT_ORDER  = [6,2,5,1,4,0,3];   // B E A D G C F

  // where each key-signature accidental sits, as a step within its stave
  const SHARP_STEPS_TREBLE = [38,35,39,36,33,37,34];   // F5 C5 G5 D5 A4 E5 B4
  const FLAT_STEPS_TREBLE  = [34,37,33,36,32,35,31];   // B4 E5 A4 D5 G4 C5 F4
  const shift = (arr, by) => arr.map(v => v - by);

  // A flat key spells with flats; everything else uses sharps. Matches how the
  // rest of the app names notes.
  //
  // The sharp/flat modifier deliberately does NOT come into this. The staff
  // draws a key signature, and its noteheads have to agree with it: three
  // sharps in the signature and a G# drawn as A♭ is not notation anyone can
  // read.
  const flatSide = key => (key >= 6 && key <= 11) || key >= 19;

  // pitch classes the key signature already alters, so a note on them needs no
  // accidental of its own
  function keyAltered(key) {
    const [acc, count] = KEY_SIG[key] || KEY_SIG[0];
    const order = acc > 0 ? SHARP_ORDER : FLAT_ORDER;
    const set = new Map();
    for (let i = 0; i < count && i < 7; i++) set.set(order[i], acc);
    return set;
  }

  // `spelled` is {letter, alt} from whoever knows what chord or scale produced
  // this note. The staff's own table is a fallback for notes nobody claims: it
  // can only go by pitch class, so it cannot tell E# from F.
  function place(midi, key, spelled) {
    const pc = ((midi % 12) + 12) % 12;
    const [letter, alt] = spelled
      ? [spelled.letter, spelled.alt]
      : (flatSide(key) ? FLAT_SPELL : SHARP_SPELL)[pc];
    // the octave the LETTER belongs to: the one whose natural letter lies
    // nearest the sounding pitch. B#3 and Cb4 cross the octave boundary, and so
    // do the double and quarter-tone alterations the divided octaves spell:
    // B half-sharp in 31 rounds to B and stays with it, where a rule keyed on
    // the sign of the alteration dropped it an octave.
    const octave = Math.round((midi - LETTER_PC[letter]) / 12) - 1;
    return { step: octave * 7 + letter, alt, heji: spelled ? spelled.heji : null };
  }

  /* ---- accidentals ------------------------------------------------------
   * Drawn in "Sound Lab Accidentals Staff", a subset of Steinberg's Bravura
   * (fonts/accidentals.css), by SMuFL code point. SMuFL fixes the geometry:
   * at a font size of four staff spaces a glyph drawn at a note's height sits
   * exactly on it (36px here, set in soundlab.css with the font), so nothing
   * here is nudged by eye. Alterations count sharps;
   * in 31 a single step is half of one, drawn as a Stein-Zimmermann sign, and a
   * note spelled in Helmholtz-Ellis (the "ratio" spelling) carries its comma
   * signs, the higher primes to the left and the syntonic arrows fused with the
   * accidental.
   */
  const STD = { "-3": "\ue266", "-2.5": "\ue264\ue280", "-2": "\ue264", "-1.5": "\ue281", "-1": "\ue260",
    "-0.5": "\ue280", "0": "\ue261", "0.5": "\ue282", "1": "\ue262", "1.5": "\ue283", "2": "\ue263",
    "2.5": "\ue263\ue282", "3": "\ue265" };
  // advance widths in staff spaces, from Bravura's metadata (the wider of the
  // advance and the bounding box, since a few arrows overhang their advance)
  const ADV = {
    "\ue260": 0.904, "\ue261": 0.672, "\ue262": 0.996, "\ue263": 1.000, "\ue264": 1.652, "\ue265": 2.052,
    "\ue266": 2.400, "\ue280": 0.908, "\ue281": 1.864, "\ue282": 0.716, "\ue283": 1.268, "\ue284": 0.656,
    "\ue285": 1.656, "\ue2c0": 1.676, "\ue2c1": 0.912, "\ue2c2": 0.952, "\ue2c3": 1.072, "\ue2c4": 0.988,
    "\ue2c5": 1.668, "\ue2c6": 0.904, "\ue2c7": 0.676, "\ue2c8": 1.000, "\ue2c9": 0.992, "\ue2ca": 1.676,
    "\ue2cb": 0.912, "\ue2cc": 0.956, "\ue2cd": 1.076, "\ue2ce": 0.988, "\ue2cf": 1.668, "\ue2d0": 0.904,
    "\ue2d1": 0.676, "\ue2d2": 1.000, "\ue2d3": 0.992, "\ue2d4": 1.676, "\ue2d5": 0.912, "\ue2d6": 0.956,
    "\ue2d7": 1.076, "\ue2d8": 0.988, "\ue2d9": 1.668, "\ue2da": 0.904, "\ue2db": 0.676, "\ue2dc": 1.000,
    "\ue2dd": 0.988, "\ue2de": 0.688, "\ue2df": 0.688, "\ue2e0": 0.688, "\ue2e1": 0.688, "\ue2e2": 0.908,
    "\ue2e3": 1.084, "\ue2e4": 0.860, "\ue2e5": 1.080,
  };
  // how far each glyph reaches above and below its note, in staff spaces
  // (Bravura's bounding boxes): what decides whether two can share a column
  const EXTENT = {
    "\ue260": [1.76, -0.70], "\ue261": [1.36, -1.34], "\ue262": [1.40, -1.39], "\ue263": [0.51, -0.50], "\ue264": [1.75, -0.70],
    "\ue265": [1.40, -1.39], "\ue266": [1.76, -0.70], "\ue280": [1.76, -0.70], "\ue281": [1.76, -0.70], "\ue282": [1.23, -1.41],
    "\ue283": [1.48, -1.39], "\ue284": [1.68, -0.78], "\ue285": [1.68, -0.78], "\ue2c0": [1.75, -1.41], "\ue2c1": [1.75, -1.41],
    "\ue2c2": [1.37, -1.68], "\ue2c3": [1.40, -2.06], "\ue2c4": [0.51, -1.29], "\ue2c5": [2.14, -0.73], "\ue2c6": [2.14, -0.73],
    "\ue2c7": [1.70, -1.33], "\ue2c8": [2.04, -1.39], "\ue2c9": [1.32, -0.50], "\ue2ca": [1.75, -1.85], "\ue2cb": [1.75, -1.85],
    "\ue2cc": [1.37, -2.13], "\ue2cd": [1.40, -2.50], "\ue2ce": [0.51, -1.73], "\ue2cf": [2.58, -0.73], "\ue2d0": [2.58, -0.73],
    "\ue2d1": [2.15, -1.33], "\ue2d2": [2.48, -1.39], "\ue2d3": [1.76, -0.50], "\ue2d4": [1.75, -2.29], "\ue2d5": [1.75, -2.29],
    "\ue2d6": [1.37, -2.57], "\ue2d7": [1.40, -2.94], "\ue2d8": [0.51, -2.17], "\ue2d9": [3.02, -0.73], "\ue2da": [3.02, -0.73],
    "\ue2db": [2.58, -1.33], "\ue2dc": [2.92, -1.39], "\ue2dd": [2.21, -0.50], "\ue2de": [1.74, -0.38], "\ue2df": [0.43, -1.68],
    "\ue2e0": [1.60, -1.17], "\ue2e1": [1.19, -1.58], "\ue2e2": [1.75, -0.73], "\ue2e3": [1.37, -1.31], "\ue2e4": [1.74, -0.69],
    "\ue2e5": [1.52, -1.30],
  };
  function accGlyphs(alt, heji) {
    let t = "";
    if (heji) {
      const pair = (n, down, up) => (n < 0 ? down : up).repeat(Math.abs(n));
      if (heji[13]) t += pair(heji[13], "\ue2e4", "\ue2e5");
      if (heji[11]) t += pair(heji[11], "\ue2e2", "\ue2e3");
      if (heji[7]) t += Math.abs(heji[7]) === 2 ? (heji[7] < 0 ? "\ue2e0" : "\ue2e1") : pair(heji[7], "\ue2de", "\ue2df");
      const arrows = heji[5] || 0;
      if (arrows && Math.abs(arrows) <= 3 && Math.abs(alt) <= 2) {
        t += String.fromCharCode(0xE2C0 + (Math.abs(arrows) - 1) * 10 + (arrows > 0 ? 5 : 0) + alt + 2);
      } else if (alt) t += STD[String(alt)] || "";
      else if (!t) t = STD["0"];
    } else {
      t = STD[String(alt)] || (alt > 0 ? STD["1"] : STD["-1"]);
    }
    let w = 0, up = 0, down = 0;
    for (const ch of t) {
      w += ADV[ch] || 1;
      const x = EXTENT[ch] || [1.5, -1.5];
      up = Math.max(up, x[0]); down = Math.min(down, x[1]);
    }
    return { text: t, width: w * GAP, up: up * GAP, down: -down * GAP };
  }

  // ---- roman numerals -----------------------------------------------------
  const TONIC = [0,7,2,9,4,11,5,10,3,8,1,6,6,1,8,3,10,5,0,4,11];
  const DEGREE = { 0:"I", 2:"II", 4:"III", 5:"IV", 7:"V", 9:"VI", 11:"VII" };
  const ALTERED = { 1:"\u266dII", 3:"\u266dIII", 6:"\u266fIV", 8:"\u266dVI", 10:"\u266dVII" };
  const QUALITY = {
    major:[0,""], minor:[1,""], seventh:[0,"7"], maj_seventh:[0,"maj7"],
    min_seventh:[1,"7"], dim:[1,"\u00b0"], aug:[0,"+"], maj_sixth:[0,"6"],
    min_sixth:[1,"6"], full_dim:[1,"\u00b07"], half_dim:[1,"\u00f87"],
    sus_fourth:[0,"sus4"], sus_second:[0,"sus2"], seventh_sus:[0,"7sus4"],
    major_ninth:[0,"maj9"], minor_ninth:[1,"9"], added_ninth:[0,"add9"], six_nine:[0,"6/9"],
  };
  // the tones of each twelve-note chord type in semitones above the root, root, third,
  // fifth, then seventh (or sixth, or ninth). Shared with the chord history strip.
  const TONES = {
    major: [0, 4, 7], minor: [0, 3, 7], seventh: [0, 4, 7, 10], maj_seventh: [0, 4, 7, 11],
    min_seventh: [0, 3, 7, 10], dim: [0, 3, 6], aug: [0, 4, 8], maj_sixth: [0, 4, 7, 9],
    min_sixth: [0, 3, 7, 9], full_dim: [0, 3, 6, 9], half_dim: [0, 3, 6, 10],
    sus_fourth: [0, 5, 7], sus_second: [0, 2, 7], seventh_sus: [0, 5, 7, 10],
    major_ninth: [0, 4, 7, 11, 2], minor_ninth: [0, 3, 7, 10, 2], added_ninth: [0, 4, 7, 2], six_nine: [0, 4, 7, 9, 2],
  };
  // A chord over one of its own tones takes figured bass, not a second numeral: third or
  // fifth in the bass is 6 or 64 for a triad, 65 or 43 for a seventh chord, the seventh 42.
  // Any other bass (a sixth, a ninth, a note not in the chord) is a slash and its degree.
  const SEVENTHS = new Set(["seventh", "maj_seventh", "min_seventh", "half_dim", "full_dim", "seventh_sus", "major_ninth", "minor_ninth"]);
  function figure(type, iv) {
    const tones = TONES[type];
    const at = tones ? tones.indexOf(iv) : -1;
    if (at === 1) return SEVENTHS.has(type) ? "65" : "6";
    if (at === 2) return SEVENTHS.has(type) ? "43" : "64";
    if (at === 3 && SEVENTHS.has(type)) return "42";
    return null;
  }

  function roman(rootPc, type, key, bassPc) {
    const semi = (((rootPc - TONIC[key]) % 12) + 12) % 12;
    let num = DEGREE[semi] || ALTERED[semi] || "?";
    const q = QUALITY[type] || QUALITY.major;
    if (q[0]) num = num.replace(/(I|V)+$/, m => m.toLowerCase());
    const fig = bassPc != null && bassPc !== rootPc ? figure(type, (((bassPc - rootPc) % 12) + 12) % 12) : null;
    // an inverted seventh's figure says it is a seventh chord (V42, vii°65): the 7 goes
    let out = num + (fig && SEVENTHS.has(type) ? q[1].replace("7", "") : q[1]);
    if (fig) out += fig;
    else if (bassPc != null && bassPc !== rootPc) {
      // a bass outside the key takes its altered degree (/♭V), as a root does
      const bassSemi = (((bassPc - TONIC[key]) % 12) + 12) % 12;
      out += "/" + (DEGREE[bassSemi] || ALTERED[bassSemi] || "?");
    }
    return out;
  }

  // ---- building -----------------------------------------------------------
  function el(name, attrs) {
    const n = document.createElementNS(SVG, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function create() {
    const root = document.createElement("div");
    root.className = "staff-panel";

    const svg = el("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "staff-svg" });
    root.appendChild(svg);

    // one note-head definition, instanced by every <use>
    const defs = el("defs");
    const head = el("ellipse", { id: "sl-head", rx: 4.6, ry: 3.4, transform: "rotate(-20)" });
    defs.appendChild(head);
    svg.appendChild(defs);

    const staticLayer = el("g", { class: "staff-static" });
    const noteLayer = el("g", { class: "staff-notes" });
    svg.appendChild(staticLayer);
    svg.appendChild(noteLayer);

    // the ten staff lines and the brace
    for (let i = 0; i < 5; i++) {
      staticLayer.appendChild(el("line", { x1: CLEF_X - 4, x2: WIDTH - RIGHT_PAD, y1: TREBLE_TOP + i * GAP, y2: TREBLE_TOP + i * GAP, class: "staff-line" }));
      staticLayer.appendChild(el("line", { x1: CLEF_X - 4, x2: WIDTH - RIGHT_PAD, y1: BASS_TOP + i * GAP, y2: BASS_TOP + i * GAP, class: "staff-line" }));
    }
    staticLayer.appendChild(el("line", { x1: CLEF_X - 4, x2: CLEF_X - 4, y1: TREBLE_TOP, y2: BASS_TOP + 4 * GAP, class: "staff-brace" }));

    // Clefs come from the musical symbol block, but nothing about where a system
    // font puts them can be relied on: the glyph sits on the text baseline, and
    // its size and proportions vary. So each one is measured once it is on the
    // page and then scaled and shifted to fill a box defined in staff steps.
    // Whatever the font draws, it ends up spanning the right lines.
    //   treble: from a step below the bottom line to one above the top
    //   bass:   from the top line down to the second line from the bottom
    const clefs = [];
    function addClef(glyph, topStep, botStep, onTreble, refStep, boost) {
      const t = el("text", { x: 0, y: 0, class: "staff-clef" });
      t.textContent = glyph;
      staticLayer.appendChild(t);
      const yFn = onTreble ? trebleY : bassY;
      clefs.push({ el: t, top: yFn(topStep), bottom: yFn(botStep), ref: yFn(refStep), boost: boost || 1 });
      return t;
    }
    // The boost is applied about the reference line, so growing a clef keeps it
    // anchored. The bass glyph carries more empty space in its box than the
    // treble does, so fitting the boxes alike leaves it looking small.
    addClef("\uD834\uDD1E", 40, 25, true, 32, 1);      // treble, spiral on G4
    addClef("\uD834\uDD22", 27, 18, false, 24, 1.9);   // bass, dots astride F3

    // Measure and fit. Called once the panel is in the document, since a
    // detached element measures as zero.
    let clefsFitted = false;
    let keyLeft = 30, contentLeft = LEFT;   // recomputed once the clefs are measured
    function fitClefs() {
      let ok = false, right = CLEF_X;
      clefs.forEach(c => {
        let bb;
        try { bb = c.el.getBBox(); } catch (e) { return; }
        if (!bb || !bb.height) return;
        ok = true;
        const target = c.bottom - c.top;
        const base = target / bb.height;
        const k = base * c.boost;
        const tx = CLEF_X - bb.x * k;
        // fit the box, then grow about the reference line so it stays anchored
        const ty0 = c.top - bb.y * base;
        const ty = c.ref - (c.ref - ty0) * c.boost;
        c.el.setAttribute("transform", `translate(${tx} ${ty}) scale(${k})`);
        right = Math.max(right, CLEF_X + bb.width * k);
      });
      if (!ok) return;
      clefsFitted = true;
      // the key signature clears the widest clef
      keyLeft = right + 7;
      layoutForKey();
      drawKeySignature();
      refresh();
    }

    // The notes have to clear the key signature, and the signature's width
    // depends on the key — so this is not a one-off measurement. It was computed
    // only inside fitClefs, which runs at build, so changing from C to a key with
    // accidentals grew the signature rightwards while the notes stayed where no
    // accidentals had put them, and the two overlapped.
    function layoutForKey() {
      const [, count] = KEY_SIG[key] || KEY_SIG[0];
      contentLeft = keyLeft + Math.min(count, 7) * KEYACC_W + 12;
    }

    const keyLayer = el("g", { class: "staff-key" });
    staticLayer.appendChild(keyLayer);

    // the score: a column per chord and per harp note, oldest on the left, and under them
    // the lines a held chord draws to the present
    const holdLayer = el("g", { class: "staff-holds" });
    const colLayer = el("g", { class: "staff-cols" });
    const holdLines = new Map();   // "<column id>:<midi>" -> its line
    noteLayer.append(holdLayer, colLayer);

    const analysis = document.createElement("p");
    analysis.className = "staff-analysis";
    root.appendChild(analysis);

    const legend = document.createElement("div");
    legend.className = "staff-legend";
    legend.innerHTML = '<span class="k-chord">● <b>chord</b></span><span class="k-harp">● <b>harp</b></span>'
      + '<span class="k-rhythm">● <b>rhythm</b></span>';
    root.appendChild(legend);

    let key = 0;
    let speller = () => null;      // replaced by setSpeller once devicemap exists
    const sounding = { chord: new Map(), harp: new Map() };
    // Notes from the device's own rhythm engine arrive on the chord port and are
    // indistinguishable from played ones, so the app has to say which they are.
    // They stack and spell exactly like a chord; only the colour differs.
    let chordIsRhythm = false;

    function drawKeySignature() {
      while (keyLayer.firstChild) keyLayer.removeChild(keyLayer.firstChild);
      const [acc, count, drawnAs] = KEY_SIG[key] || KEY_SIG[0];
      const order = acc > 0 ? SHARP_STEPS_TREBLE : FLAT_STEPS_TREBLE;
      const glyph = acc > 0 ? STD["1"] : STD["-1"];
      for (let i = 0; i < count && i < 7; i++) {
        const t = el("text", { x: keyLeft + i * KEYACC_W, y: trebleY(order[i]), class: "staff-keyacc" });
        t.textContent = glyph;
        keyLayer.appendChild(t);
        // the same accidentals sit two octaves lower on the bass stave
        const b = el("text", { x: keyLeft + i * KEYACC_W, y: bassY(order[i] - 14), class: "staff-keyacc" });
        b.textContent = glyph;
        keyLayer.appendChild(b);
      }
      root.dataset.drawnAs = drawnAs || "";
    }

    /* ---- the score ---------------------------------------------------------
     * What has sounded reads left to right like a line of music, the present at its
     * right end. A chord is one column, its voices stacked; a harp note is a column of
     * its own, unless it carries on a strum: a string plucked within STRUM_GAP_MS of
     * the last, the same way across the strings, joins its column, drawn as a rolled
     * chord (the wavy line, its arrow the way the strum went). The newest column sits at the right edge from the
     * first note on, so the eye stays in one place; each new one moves the rest left,
     * and the oldest fade out at the key signature. What is sounding is drawn bright,
     * what has finished dimmed. Spacing is by event, not by clock: a column is as wide
     * as its notes need, however long it sounded.
     *
     * Silence is not measured, only marked: when everything has been let go for
     * BREAK_MS, the next note starts a new phrase after a caesura (//). Rests would
     * claim a metre the playing doesn't have.
     *
     * With no bar lines to cancel an accidental, one stays in the reader's mind until
     * the next break, so a note whose letter was last drawn altered differently (since
     * that break) carries its own sign: F# then F in C is drawn F# then F natural.
     *
     * A chord change is one column even though its voices arrive one at a time: the
     * firmware retunes a voice every 14-17 ms, so a column takes in every note that
     * joins in the SETTLE_MS after its first. A change after that is a new chord, so F
     * held and then turned to F/C is two columns. A voice let go counts only if the
     * rest are still held SETTLE_MS later, so letting a chord go, all at once or a
     * voice at a time, leaves its column whole: inside SETTLE_MS of its first note
     * what's held is the column, after it what's held is a new column.
     *
     * A column fades out at the left edge before it goes, and once faded it stays
     * gone, even if the chord that pushed it there is let go.
     *
     * A held chord draws a faint line from each of its notes to the present, so the
     * harp notes played over it read as played over it. Let go, the lines stay, dimmed,
     * ending at the last note played over it: what each chord underpinned. Pushed past
     * the left edge by the harp, a held chord waits there, the line still running, as a
     * tied chord is printed again at the start of a new line of music; let go there, it
     * fades where it waits. */
    const SETTLE_MS = 80;     // a change while held retunes four voices in about 60 ms
    const GONE_MS = 250;      // a faded column is dropped this long after, its fade done
    const KEEP = 64;          // a backstop: columns are dropped long before this
    const COL_GAP = 9;        // between one column's last head and the next column
    const FADE = 18;          // px over which a column fades as it nears the left edge
    const BREAK_MS = 1500;    // everything let go this long: the next note starts a new phrase
    const BREAK_W = 20;       // the caesura's column
    const HARP_RING_MS = 1000;   // a harp note sent off at the lift still rings about this long
    // A strum across the strings comes 4-40 ms a string when it's quick; slower, 40-130
    // ms, it reads as a run of notes, and turning back takes 100 ms or more.
    const STRUM_GAP_MS = 60;     // a pluck this soon after the last carries the strum on
    const STRUM_SPAN_MS = 500;   // and no strum is longer than this
    const ARP_W = 9;             // the rolled chord's wavy line, left of the accidentals
    let cols = [];
    let openChord = null;     // the chord column that is sounding now
    let offTimer = null;      // a voice let go: is the rest of the chord still held?
    let pendingOff = null;    // ...and what to do once that's known
    let quietFrom = null;     // when the last sounding note was let go, while nothing sounds
    let harpOffAtLift = () => false;   // the patch sends a harp note's off at the lift, not when it has rung out

    // the chord's or the harp's column that is sounding now: drawn bright, and spelled
    // as the speller reads it now (a past one keeps the spelling it had)
    const isLive = c => (c.role === "chord" ? c === openChord : c.role === "harp" && c.ringing.size > 0);

    // Which stave a note belongs on, and whether it needs an octave sign. This
    // is decided by pitch, not by whether it came from the chord or the harp:
    // the minichord's chord voices sit above middle C, so putting them on the
    // bass stave by role would leave every one of them on ledger lines.
    //   treble comfortably holds steps 28-42 (C4 to C6)
    //   bass   comfortably holds steps 14-28 (C2 to C4)
    // Beyond that the note is drawn an octave in and marked 8va or 8vb, and past
    // another octave two octaves in, marked 15ma or 15mb.
    function assign(step) {
      if (step >= 50) return { treble: true, shift: -14, mark: "15ma" };
      if (step >= 43) return { treble: true, shift: -7, mark: "8va" };
      if (step >= 28) return { treble: true, shift: 0, mark: null };
      if (step >= 13) return { treble: false, shift: 0, mark: null };
      if (step >= 6) return { treble: false, shift: 7, mark: "8vb" };
      return { treble: false, shift: 14, mark: "15mb" };
    }

    // Two heads a step apart (or on the same step, F and F#) cannot share an x; notation
    // nudges the upper one right by a head width. Read where each is drawn, stave by
    // stave: each head takes the leftmost x whose last head is two steps or more below
    // it, so a second alternates and a cluster fans out. The x offset for each note.
    function headOffsets(drawnAt) {
      const off = new Array(drawnAt.length).fill(0);
      [true, false].forEach(treble => {
        const lastAt = [];   // per x, the step of the last head there
        drawnAt.map((d, i) => i).filter(i => drawnAt[i].treble === treble)
          .sort((a, b) => drawnAt[a].drawStep - drawnAt[b].drawStep)
          .forEach(i => {
            const st = drawnAt[i].drawStep;
            let k = 0;
            while (lastAt[k] != null && st - lastAt[k] < 2) k++;
            lastAt[k] = st;
            off[i] = k * 9.2;
          });
      });
      return off;
    }

    // a phrase break: a caesura through the top line of each stave
    function buildBreak(col) {
      const kids = [];
      [TREBLE_TOP, BASS_TOP].forEach(top => {
        [0, 4].forEach(dx => kids.push(el("line", { class: "staff-caesura", x1: 6 + dx, y1: top + 4, x2: 11 + dx, y2: top - 8 })));
      });
      col.g.replaceChildren(...kids);
      col.g.setAttribute("class", "staff-col staff-break");
      col.heads = []; col.marks = {}; col.alts = new Map();
      col.width = BREAK_W;
      col.dirty = false;
    }

    // how each letter was last drawn, in the columns still on the staff before this one
    // since the last break: a note drawn otherwise carries a sign
    function priorAlts(col) {
      const seen = new Map();
      for (let i = cols.indexOf(col) - 1; i >= 0 && cols[i].role !== "break"; i--) {
        if (cols[i].goneAt != null) continue;
        (cols[i].alts || new Map()).forEach((alt, letter) => { if (!seen.has(letter)) seen.set(letter, alt); });
      }
      return seen;
    }

    // draws a column's notes in its own coordinates (x from its left edge) and
    // measures it: hx is where its heads sit, width how far the next column starts
    function build(col) {
      if (col.role === "break") { buildBreak(col); return; }
      const altered = keyAltered(key);
      const live = isLive(col);
      const list = col.notes;
      // what sounds is spelled as the speller reads it now; a harp column only while it
      // is the newest, so a strum still ringing doesn't re-form once others follow it
      const respell = live && (col.role === "chord" || col === cols[cols.length - 1]);
      const placed = list.map(m => {
        if (respell || !col.spell.has(m)) col.spell.set(m, speller(col.role, m));
        return place(m, key, col.spell.get(m));
      });
      const isChord = col.role === "chord";
      const rolled = !isChord && placed.length > 1;   // a strum
      // Accidentals sit in their own column to the LEFT of the whole stack, so a
      // note nudged right by a second cannot cover the one belonging to the note
      // below it. Two share a column only if their glyphs clear each other
      // vertically, measured from the font's own bounding boxes: a flat reaches
      // almost two spaces above its note and a quarter-tone flat just as far,
      // so a stack of thirds needs a column each. Highest note first, as
      // engraving does.
      const letterOf = p => ((p.step % 7) + 7) % 7;
      // how a note is drawn: its alteration and its comma signs
      const drawn = p => p.alt + (p.heji ? "|" + JSON.stringify(p.heji) : "");
      // what came before is read once, when the column is first drawn, and again only
      // if one of those columns changed (or the key did): a column that has scrolled
      // away doesn't take a sign off one still on the staff
      if (!col.prior || col.reread) col.prior = priorAlts(col);
      col.reread = false;
      const prior = col.prior;
      // a letter drawn two ways in one column is signed both times, and after it
      const clash = new Set(placed.filter(p => placed.some(q => letterOf(q) === letterOf(p) && drawn(q) !== drawn(p))).map(letterOf));
      col.alts = new Map(placed.map(p => [letterOf(p), clash.has(letterOf(p)) ? "clash" : drawn(p)]));
      const accAt = placed.map(p => {
        const a = assign(p.step);
        const drawStep = p.step + a.shift;
        const letter = letterOf(p);
        const need = !!p.heji || p.alt !== (altered.get(letter) || 0)
          || (prior.has(letter) && prior.get(letter) !== drawn(p)) || clash.has(letter);
        return { drawStep, treble: a.treble, mark: a.mark, need, glyph: need ? accGlyphs(p.alt, p.heji) : null };
      });
      const nudge = headOffsets(accAt);
      const accCol = new Array(placed.length).fill(0);
      const colW = [];   // each column's widest glyph, so the next sits clear of it
      const stacks = [];   // the accidentals in each column
      accAt.map((v, i) => i).filter(i => accAt[i].need)
        .sort((a, b) => accAt[b].drawStep - accAt[a].drawStep)
        .forEach(i => {
          // vertical extent in px, on the note's own stave (steps are HALF apart)
          const span = v => ({ top: -v.drawStep * HALF - v.glyph.up, bottom: -v.drawStep * HALF + v.glyph.down });
          const me = span(accAt[i]);
          let c = 0;
          while ((stacks[c] || []).some(o => {
            if (o.treble !== accAt[i].treble) return false;
            const them = span(o);
            return me.top < them.bottom + 1 && them.top < me.bottom + 1;
          })) c++;
          (stacks[c] = stacks[c] || []).push(accAt[i]);
          accCol[i] = c;
          colW[c] = Math.max(colW[c] || 0, accAt[i].glyph.width);
        });
      // the right edge of accidental column c: clear of the notehead, then of every
      // column to its right
      const ACC_GAP = 2;
      const colRight = (c, x) => { let r = x - 7; for (let k = 0; k < c; k++) r -= (colW[k] || 0) + ACC_GAP; return r; };
      const accReach = colW.length ? 7 + colW.reduce((sum, w) => sum + (w || 0) + ACC_GAP, 0) : 0;
      const hx = Math.max(9, accReach + 1) + (rolled ? ARP_W : 0);   // a ledger line reaches 8 px left of its head
      const kind = col.role === "harp" ? "is-harp" : col.rhythm ? "is-rhythm" : "is-chord";
      const kids = [];
      col.heads = [];
      list.forEach((midi, i) => {
        const acc = accAt[i];
        const y = acc.treble ? trebleY(acc.drawStep) : bassY(acc.drawStep);
        const x = hx + nudge[i];
        col.heads.push({ midi, x, y });
        const g = el("g", { class: "staff-note " + kind });
        const topStep = acc.treble ? TREBLE_TOP_STEP : BASS_TOP_STEP;
        const ledger = ls => {
          const ly = acc.treble ? trebleY(ls) : bassY(ls);
          g.appendChild(el("line", { class: "staff-ledger", x1: x - 8, x2: x + 8, y1: ly, y2: ly }));
        };
        for (let ls = topStep - 10, n = 0; ls >= acc.drawStep && n < 3; ls -= 2, n++) ledger(ls);
        for (let ls = topStep + 2, n = 0; ls <= acc.drawStep && n < 3; ls += 2, n++) ledger(ls);
        const use = el("use", { href: "#sl-head", x, y });
        use.setAttributeNS("http://www.w3.org/1999/xlink", "href", "#sl-head");
        g.appendChild(use);
        if (acc.need) {
          const t = el("text", { class: "staff-acc", x: colRight(accCol[i], hx) - acc.glyph.width, y });
          t.textContent = acc.glyph.text;
          g.appendChild(t);
        }
        kids.push(g);
      });
      // the octave sign (the column's widest, if it has two): above the treble on a row of
      // its own, below the bass clear of the column's heads. layout() shows it only where a
      // run of columns with that sign starts
      col.marks = {};
      [true, false].forEach(treble => {
        const at = accAt.map((a, i) => i).filter(i => accAt[i].treble === treble && accAt[i].mark);
        if (!at.length) return;
        const mark = at.map(i => accAt[i].mark).sort().reverse().find(m => m.startsWith("15")) || at.map(i => accAt[i].mark)[0];
        const ys = at.map(i => col.heads[i].y);
        const y = treble ? OTTAVA_Y : Math.min(HEIGHT - 2, Math.max(BASS_TOP + 4 * GAP + 13, Math.max(...ys) + 13));
        const t = el("text", { class: "staff-ottava", x: hx - 8, y });
        t.textContent = mark; kids.push(t); col.marks[treble ? "t" : "b"] = t;
      });
      // a strum: the wavy line of a rolled chord from its lowest note to its highest, left
      // of the accidentals, its arrow the way the strum went
      if (rolled) {
        const ys = col.heads.map(h => h.y);
        const top = Math.min(...ys) - 5, bottom = Math.max(...ys) + 5, x0 = 4;
        let d = `M ${x0} ${bottom}`;
        for (let y = bottom, i = 0; y > top; y -= 3, i++) d += ` L ${x0 + (i % 2 ? -1.8 : 1.8)} ${Math.max(top, y - 3)}`;
        const up = col.dir >= 0, tip = up ? top - 4 : bottom + 4, base = up ? top + 1 : bottom - 1;
        col.arrow = up ? "up" : "down";
        kids.push(el("path", { class: "staff-arpeggio", d }));
        kids.push(el("path", { class: "staff-arpeggio-tip", d: `M ${x0 - 3} ${base} L ${x0} ${tip} L ${x0 + 3} ${base} Z` }));
      }
      col.g.replaceChildren(...kids);
      col.g.setAttribute("class", "staff-col " + (live ? "is-live" : "is-past"));
      col.width = hx + 5 + Math.max(0, ...nudge) + COL_GAP;
      col.dirty = false;
    }

    // places the columns: the newest at the right edge, the rest to its left; the chord
    // still sounding waits at the left edge rather than leave
    function layout() {
      // first, what faded out a while ago goes (before anything is placed, so placing
      // twice places alike)
      const t = Date.now();
      const drop = c => { c.g.remove(); cols.splice(cols.indexOf(c), 1); };
      // (a chord whose lines still run under columns on the staff stays, unseen, for them)
      const linesLive = c => c.holdTo && c.holdTo.goneAt == null && cols.includes(c.holdTo);
      cols.filter(c => c !== openChord && c.goneAt != null && t - c.goneAt >= GONE_MS && !linesLive(c)).forEach(drop);
      while (cols.length > KEEP) drop(cols.find(k => k !== openChord));
      const left = contentLeft, right = WIDTH - RIGHT_PAD - 2;
      const total = cols.reduce((s, c) => s + c.width, 0);
      const start = left + 4;   // the left edge of the score, where a held chord waits
      let x = right - total;
      cols.forEach(c => { c.x = x; x += c.width; });
      const now = x - COL_GAP + 6;   // just past the newest head
      // once pinned, a held chord stays pinned until let go, even if what faded behind it
      // has gone and it would fit further right
      const pin = openChord && (openChord.parked || openChord.x < start) ? openChord : null;
      if (pin) pin.x = start;
      // a column is whole where the first one sits and gone FADE px further left; with a
      // chord waiting there, gone by the time it reaches that chord. Gone, it stays gone.
      const gone0 = pin ? start + pin.width : start - FADE;
      let markT = null, markB = null;   // the octave sign the column before shows
      cols.forEach(c => {
        if (c === pin) c.parked = true;
        else if (c.parked && c !== openChord) c.x = start;   // let go where it waited: it fades there
        let fade = c === pin ? 1 : Math.max(0, Math.min(1, (c.x - gone0) / FADE));
        if (c.parked && c !== openChord) fade = 0;
        if (c.goneAt != null && c !== openChord) fade = 0;
        else if (fade === 0 && c !== openChord) c.goneAt = t;
        c.fade = fade;
        // the newest sits against the right edge, its heads still as it grows (a strum
        // gaining strings, accidentals to its left): it doesn't glide, the rest do
        c.g.style.transition = c === cols[cols.length - 1] ? "opacity 0.18s ease-out" : "";
        c.g.style.transform = `translate(${c.x}px, 0px)`;
        c.g.style.opacity = String(Math.round(fade * 100) / 100);
        // a run of columns an octave up (or down) is marked once, where it starts
        if (c.marks.t) c.marks.t.setAttribute("visibility", markT === c.marks.t.textContent ? "hidden" : "visible");
        if (c.marks.b) c.marks.b.setAttribute("visibility", markB === c.marks.b.textContent ? "hidden" : "visible");
        markT = fade > 0 && c.marks.t ? c.marks.t.textContent : null;
        markB = fade > 0 && c.marks.b ? c.marks.b.textContent : null;
      });
      // the held chord's lines, from each sounding note to the present, once anything has
      // been played over it; a chord let go keeps its lines, dimmed, to the last note
      // played over it, for as long as that note is on the staff (its own column may
      // have faded: the lines then start at the left edge)
      const want = new Map();
      const endOf = c => c.x + c.width - COL_GAP + 6;   // just past a column's head
      cols.forEach(c => {
        if (c.role !== "chord" || !c.heads || !c.holdTo) return;
        const live = c === openChord;
        if (live ? c === cols[cols.length - 1] : !(c.holdTo.fade > 0)) return;
        const x2 = live ? now : endOf(c.holdTo);
        c.heads.forEach(h => {
          if (live && !sounding.chord.has(h.midi)) return;
          const x1 = Math.max(c.x + h.x + 6, start);
          if (x2 - x1 < 4) return;
          want.set(c.id + ":" + h.midi, { x1, x2, y: h.y, cls: "staff-hold" + (c.rhythm ? " is-rhythm" : "") + (live ? "" : " is-past") });
        });
      });
      // each line is one element for as long as it is drawn, moved and stretched by a
      // transform, so it glides with the columns rather than jumping ahead of them
      holdLines.forEach((line, k) => { if (!want.has(k)) { line.remove(); holdLines.delete(k); } });
      want.forEach((w, k) => {
        let line = holdLines.get(k);
        if (!line) {
          line = el("line", { x1: 0, y1: 0, x2: 1, y2: 0, "vector-effect": "non-scaling-stroke" });
          holdLines.set(k, line);
          holdLayer.appendChild(line);
        }
        line.setAttribute("class", w.cls);
        line.setAttribute("data-x1", w.x1); line.setAttribute("data-x2", w.x2);
        line.style.transform = `translate(${w.x1}px, ${w.y}px) scaleX(${w.x2 - w.x1})`;
      });
    }

    // builds what changed; a column whose accidentals changed rebuilds those after it,
    // whose courtesy signs read against it
    function refresh() {
      const sig = c => (c.alts ? [...c.alts].join() : "");
      let after = false;
      cols.forEach(c => {
        if (after) { c.dirty = true; c.reread = true; }
        if (!c.dirty) return;
        const was = sig(c);
        build(c);
        if (sig(c) !== was) after = true;
      });
      layout();
    }
    let nextId = 0;
    function addCol(col) {
      col.id = nextId++;
      if (col.role === "harp" && openChord) openChord.holdTo = col;   // played over the held chord
      col.g = el("g", { class: "staff-col" });
      col.spell = new Map();
      col.dirty = true;
      cols.push(col);
      build(col);
      // in place before it is shown, so it doesn't slide in from the corner
      layout();
      colLayer.appendChild(col.g);
    }
    const chordNow = () => [...sounding.chord.keys()].sort((a, b) => a - b);
    // whether a pluck carries on the strum in the newest column: soon enough after the
    // last, the same way across the strings, and a string it hasn't plucked yet
    function strumGoesOn(col, midi, t) {
      if (!col || col.role !== "harp" || col.notes.includes(midi)) return false;
      if (t - col.lastAt > STRUM_GAP_MS || t - col.at > STRUM_SPAN_MS) return false;
      const prev = col.order[col.order.length - 1], d = Math.sign(midi - prev);
      if (col.order.length > 1 && d !== col.dir) return false;
      // a strum up past C6 (or down past C2) goes on in a column of its own, under its
      // octave sign: one column has one sign, and a note drawn an octave in would land
      // on the one it is an octave from
      const sign = m => assign(place(m, key, speller("harp", m)).step).mark || "";
      return sign(midi) === sign(prev);
    }
    function newChord(notes) {
      const was = openChord;
      openChord = null;
      if (was) was.dirty = true;   // now past
      addCol({ role: "chord", notes, at: Date.now(), rhythm: chordIsRhythm });
      openChord = cols[cols.length - 1];
      openChord.dirty = true;      // built while it was not yet open: spelled and drawn live
    }
    // decides a voice let go now: when SETTLE_MS is up, or sooner if the harp plays (the
    // chord changed before that note, so its column goes before it)
    function settleOff() {
      clearTimeout(offTimer); offTimer = null;
      const f = pendingOff; pendingOff = null;
      if (f) f();
    }
    function chordChanged(on) {
      clearTimeout(offTimer); offTimer = null; pendingOff = null;
      const notes = chordNow();
      if (!notes.length) {   // all let go: the chord is over, its column keeps what it was
        if (openChord) { openChord.dirty = true; openChord = null; }
      } else if (!openChord) {
        newChord(notes);
      } else if (notes.join() !== openChord.notes.join()) {
        const col = openChord, landing = Date.now() - col.at < SETTLE_MS;
        if (on && landing) { col.notes = notes; col.dirty = true; }   // a voice joining
        else if (on) newChord(notes);
        else {
          // a voice let go with others held: it counts only if they stay. Inside SETTLE_MS
          // of the chord's first note what's held is this chord, after it a new one.
          pendingOff = () => {
            const now = chordNow();
            if (openChord !== col || !now.length || now.join() === col.notes.join()) return;
            if (landing) { col.notes = now; col.dirty = true; } else newChord(now);
            refresh();
          };
          offTimer = setTimeout(settleOff, SETTLE_MS);
        }
      }
      refresh();
    }

    return {
      el: root,
      // whoever knows what is being played supplies (role, midi) -> {letter, alt}
      setSpeller(fn) { speller = typeof fn === "function" ? fn : (() => null); },
      // whether the patch ends a harp note's MIDI at the finger's lift (the string rings on)
      // rather than when it has rung out: asked when a harp note is let go
      setHarpOffAtLift(fn) { harpOffAtLift = typeof fn === "function" ? fn : (() => false); },
      // re-spell what is sounding, for when the spelling has caught up
      reflow() { cols.forEach(c => { if (isLive(c)) c.dirty = true; }); refresh(); },
      // the chord port is carrying the device's rhythm engine rather than
      // something being played. Safe to call on every reconcile: unchanged is free.
      // It colours the chord sounding now and those after; the past keeps its colour.
      setRhythm(on) {
        on = !!on;
        if (on === chordIsRhythm) return;
        chordIsRhythm = on;
        if (openChord) { openChord.rhythm = on; openChord.dirty = true; }
        refresh();
      },
      // call once the panel is in the document so the clefs can be measured
      fit() { fitClefs(); if (!clefsFitted) requestAnimationFrame(fitClefs); },
      setKey(k) {
        const kk = Math.max(0, Math.min(20, k | 0));
        if (kk === key) return;
        key = kk;
        layoutForKey();       // a wider signature pushes the notes right
        drawKeySignature();
        cols.forEach(c => { c.dirty = true; c.reread = true; });   // accidentals are read against the signature
        refresh();
      },
      noteOn(role, midi) {
        // after a silence, a new phrase (not for the rhythm engine's own gaps)
        const quiet = quietFrom != null && Date.now() - quietFrom >= BREAK_MS;
        quietFrom = null;
        if (quiet && !chordIsRhythm && cols.length && cols[cols.length - 1].role !== "break") addCol({ role: "break", notes: [] });
        const bag = role === "harp" ? sounding.harp : sounding.chord;
        bag.set(midi, (bag.get(midi) || 0) + 1);
        if (role === "harp") {
          if (pendingOff) settleOff();
          const t = Date.now(), last = cols[cols.length - 1];
          if (strumGoesOn(last, midi, t)) {
            if (last.order.length === 1) last.dir = Math.sign(midi - last.order[0]);
            last.order.push(midi); last.lastAt = t;
            last.notes = [...last.notes, midi].sort((a, b) => a - b);
            last.ringing.set(midi, (last.ringing.get(midi) || 0) + 1);
            last.dirty = true;
          } else addCol({ role: "harp", notes: [midi], order: [midi], at: t, lastAt: t, dir: 0, ringing: new Map([[midi, 1]]) });
          refresh();
        }
        else chordChanged(true);
      },
      noteOff(role, midi) {
        const bag = role === "harp" ? sounding.harp : sounding.chord;
        const n = (bag.get(midi) || 0) - 1;
        if (n > 0) bag.set(midi, n); else bag.delete(midi);
        // the silence starts once nothing sounds; a harp string is let go at the lift of
        // the finger but rings on, so after one the silence starts HARP_RING_MS later
        if (quietFrom == null && !sounding.chord.size && !sounding.harp.size) quietFrom = Date.now() + (role === "harp" && harpOffAtLift() ? HARP_RING_MS : 0);
        if (role === "harp") {
          // each note-off ends the oldest pluck of that string still sounding (a string
          // struck twice with no off between, as MPE can, is two plucks)
          const c = cols.find(k => k.role === "harp" && k.ringing.has(midi));
          if (c) {
            const left = c.ringing.get(midi) - 1;
            if (left > 0) c.ringing.set(midi, left); else c.ringing.delete(midi);
            if (!c.ringing.size) c.dirty = true;   // now past
          }
          refresh();
        } else chordChanged(false);
      },
      // nothing sounding, and no history
      clear() {
        sounding.chord.clear(); sounding.harp.clear();
        clearTimeout(offTimer); offTimer = null; pendingOff = null;
        quietFrom = null;
        cols.forEach(c => c.g.remove());
        cols = []; openChord = null;
        holdLayer.replaceChildren(); holdLines.clear();
      },
      // the held chord, as devicemap identified it
      setChord(held) {
        if (!held) { analysis.textContent = ""; return; }
        const rootPc = ((held.rootPc % 12) + 12) % 12;
        const bassPc = held.bassPc == null ? null : (((held.bassPc % 12) + 12) % 12);
        analysis.textContent = roman(rootPc, held.type, key, bassPc);
      },
      // for the harness: the columns, oldest first
      _state() {
        return cols.map(c => ({ id: c.id, role: c.role, notes: c.notes.slice(), live: isLive(c), x: c.x, width: c.width,
          opacity: +c.g.style.opacity, rhythm: !!c.rhythm, cls: c.g.getAttribute("class"),
          rolled: Array.from(c.g.childNodes).some(k => k.getAttribute("class") === "staff-arpeggio"), arrow: c.arrow || null, glides: !c.g.style.transition,
          heads: (c.heads || []).map(h => [Math.round(h.x * 10) / 10, h.y]),
          signed: (c.heads || []).map((h, i) => c.g.childNodes[i] && Array.from(c.g.childNodes[i].childNodes).some(k => k.getAttribute("class") === "staff-acc") ? 1 : 0).join(""),
          octave: c.marks.t ? c.marks.t.getAttribute("visibility") : null }));
      },
      // the lines drawn: a held chord's to the present, or (past) let-go chords' frozen ones
      _holds(past) { return Array.from(holdLayer.childNodes).filter(l => /is-past/.test(l.getAttribute("class")) === !!past).length; },
      _holdEnds() { return Array.from(holdLayer.childNodes).map(l => +l.getAttribute("data-x2")); },
      _holdStarts() { return Array.from(holdLayer.childNodes).map(l => +l.getAttribute("data-x1")); },
      _geometry: { WIDTH, RIGHT_PAD, contentLeft: () => contentLeft, SETTLE_MS, GONE_MS, BREAK_MS, HARP_RING_MS, STRUM_GAP_MS, STRUM_SPAN_MS },
      _internals: { place, roman, keyAltered, KEY_SIG },
    };
  }

  // roman() and the key's tonic are shared with the chord history strip (chordstrip.js),
  // so the app reads a chord against the key one way
  window.Staff = {
    create, roman, TONES,
    tonicOf: key => TONIC[Math.max(0, Math.min(20, key | 0))],
  };
})(window);

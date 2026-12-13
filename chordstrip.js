/* chordstrip.js: the last few chords played, as a strip under the Play view.
 *
 * Each chord the mirror's readout names joins the strip, newest on the right,
 * with its roman numeral in the device's key and its harmonic function:
 *   home     I, iii, vi  (the tonic and the chords that share most of it)
 *   motion   ii, IV      (moving away)
 *   tension  V, vii°     (pulling back home)
 *   outside  any chord with a note outside the key's scale: E major in C (a
 *            secondary dominant), C minor in C (borrowed), F augmented, and
 *            the microtonal types, whose notes no twelve-note scale holds
 * Numerals and functions are read in the major key the key signature names, as
 * it sounds: transposed up two, a C fingering is a D chord in D, so still I.
 * Consequences of a major-key reading, by design: a piece in the relative minor
 * reads from its vi (its v home, its V outside); Barry Harris mode's sixth and
 * diminished chords add a tone outside the scale (iii6, vi6, vii°7 read
 * outside); a slash bass outside the key doesn't change the chord's function.
 *
 * It shows as many of the newest chords as its width holds at about CHIP_TARGET each,
 * in equal slots that fill it (none wider than CHIP_MAX or, but for a lone chip, narrower
 * than CHIP_MIN): more as it widens, fewer as it narrows, and it never scrolls. It
 * remembers up to KEEP, so widening it brings older chords back.
 * Unlaid-out (hidden, or the headless harness), it holds SLOTS.
 *
 * A re-reading of the same root within REREAD_MS of the newest entry's first
 * reading (a fourth voice landing as the chord goes down) replaces it instead of
 * adding one; the same root changed later (F held, then F/C; C, then C minor) is a
 * new entry. The same reading again changes nothing, and in particular doesn't
 * hold the window open: the readout re-reads a held chord often.
 */
(function (window) {
  "use strict";

  const SLOTS = 8;          // the chords shown when there is no width to go by
  const KEEP = 48;          // the chords remembered, for a strip as wide as a wide screen
  const CHIP_MIN = 3.4, CHIP_TARGET = 4.4, CHIP_MAX = 6;   // a chip's width, rem
  const REREAD_MS = 400;   // how soon after a reading the same root is a refinement of it
  // A chord is in the key when every one of its tones (staff.js's TONES, per twelve-note
  // type) is in the key's major scale.
  const MAJOR_SCALE = new Set([0, 2, 4, 5, 7, 9, 11]);
  // the function of a chord in the key, by its root's degree
  const BY_DEGREE = { 0: "home", 4: "home", 9: "home", 2: "motion", 5: "motion", 7: "tension", 11: "tension" };
  const FN_WORD = { home: "home", motion: "motion", tension: "tension", outside: "outside" };

  function functionOf(rootPc, type, key) {
    const S = window.Staff, tones = S && S.TONES ? S.TONES[type] : null;
    if (!S || !S.tonicOf || !tones) return "outside";
    const semi = (((rootPc - S.tonicOf(key)) % 12) + 12) % 12;
    if (!tones.every(iv => MAJOR_SCALE.has((semi + iv) % 12))) return "outside";
    return BY_DEGREE[semi] || "outside";
  }
  function romanOf(c, key) {
    const S = window.Staff;
    return S && S.roman ? S.roman(c.rootPc, c.type, key, c.bassPc) : "";
  }

  function create() {
    const root = document.createElement("div");
    root.className = "chord-strip";

    const list = document.createElement("ol");
    list.className = "cs-list";
    list.setAttribute("aria-label", "Recent chords, oldest first");
    root.appendChild(list);

    const empty = document.createElement("p");
    empty.className = "cs-empty";
    empty.textContent = "The chords you play line up here, with their roman numerals in the key.";
    root.appendChild(empty);

    const legend = document.createElement("div");
    legend.className = "cs-legend";
    legend.innerHTML = '<span class="fn-home">■ <b>home</b></span><span class="fn-motion">■ <b>motion</b></span>'
      + '<span class="fn-tension">■ <b>tension</b></span><span class="fn-outside">□ <b>outside the key</b></span>';
    root.appendChild(legend);

    let key = 0;
    let entryAt = 0;      // when the newest entry was first read
    const entries = [];   // { name, rootPc, type, bassPc }, the pitch classes as fingered in the key

    // how many chips the list's width holds (CSS sizes them from --cs-n, so they fill it
    // exactly); true when that changed
    let shown = SLOTS;
    function fit() {
      if (!(list.clientWidth > 0) || typeof getComputedStyle !== "function") return false;
      const cs = getComputedStyle(list);
      const w = list.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
      if (!(w > 0)) return false;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const gap = parseFloat(cs.columnGap) || 0;
      const fits = cw => (w + gap) / (cw * rem + gap);
      const n = Math.max(1, Math.min(KEEP, Math.floor(fits(CHIP_MIN)),
        Math.max(Math.floor(fits(CHIP_TARGET)), Math.ceil(fits(CHIP_MAX)))));
      const changed = n !== shown || !list.classList.contains("is-fit");
      shown = n;
      list.style.setProperty("--cs-n", String(n));
      list.classList.add("is-fit");
      return changed;
    }
    // re-fit on the next frame, not in the observer's callback: a re-render can change the
    // list's height (a chip with a wrapped numeral), which inside it would be a loop
    let refitQueued = false;
    function refit() {
      if (refitQueued) return;
      refitQueued = true;
      requestAnimationFrame(() => { refitQueued = false; if (fit()) render(); });
    }
    if (typeof ResizeObserver === "function") new ResizeObserver(refit).observe(list);

    function render() {
      list.textContent = "";
      fit();
      const from = entries.length - Math.min(shown, entries.length);
      entries.slice(from).forEach((c, j) => {
        const i = from + j;
        const fn = functionOf(c.rootPc, c.type, key);
        const li = document.createElement("li");
        li.className = "cs-chip fn-" + fn + (i === entries.length - 1 ? " is-current" : "");
        const rn = document.createElement("span");
        rn.className = "cs-roman";
        rn.textContent = romanOf(c, key);
        const nm = document.createElement("span");
        nm.className = "cs-name";
        nm.textContent = c.name;
        const fw = document.createElement("span");
        fw.className = "cs-fn";
        fw.textContent = FN_WORD[fn];
        li.append(rn, nm, fw);
        list.appendChild(li);
      });
      empty.hidden = entries.length > 0;
    }
    render();

    return {
      el: root,
      // the mirror's readout: { name, rootPc, type, bassPc, keyShift }. The pitch classes
      // sound transposed by keyShift; taking it off reads them against the key as fingered,
      // which is the key as it sounds, moved the same way. null (a reset, or a root off the
      // semitones) adds nothing, and the strip keeps what it has.
      push(c) {
        if (!c || c.rootPc == null) return;
        const unshift = pc => (pc == null ? null : (((pc - (c.keyShift || 0)) % 12) + 12) % 12);
        const entry = { name: String(c.name || ""), rootPc: unshift(c.rootPc), type: c.type, bassPc: unshift(c.bassPc) };
        const last = entries[entries.length - 1];
        const now = Date.now();
        if (last && last.name === entry.name && last.type === entry.type && last.bassPc === entry.bassPc && last.rootPc === entry.rootPc) {
          return;   // the same reading again
        }
        if (last && last.rootPc === entry.rootPc && now - entryAt < REREAD_MS) {
          // the chord just read, refined; back to the one before it (Faug, a moment of Fm, Faug
          // again), it was only a passing reading and folds into that one
          const prev = entries[entries.length - 2];
          if (prev && prev.name === entry.name && prev.type === entry.type && prev.bassPc === entry.bassPc && prev.rootPc === entry.rootPc) { entries.pop(); entryAt = 0; }
          else entries[entries.length - 1] = entry;
        } else {
          entryAt = now;
          entries.push(entry);
          if (entries.length > KEEP) entries.shift();
        }
        render();
      },
      setKey(k) {
        const kk = Math.max(0, Math.min(20, k | 0));
        if (kk === key) return;
        key = kk;
        render();
      },
      clear() { entries.length = 0; render(); },
      // the root font size changed (the text size setting) with no change of width
      refit,
      // for the harness: the chords shown
      _state() {
        return entries.slice(-shown).map(c => ({ name: c.name, roman: romanOf(c, key), fn: functionOf(c.rootPc, c.type, key) }));
      },
    };
  }

  window.ChordStrip = { create, _internals: { functionOf, SLOTS, KEEP, REREAD_MS } };
})(window);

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
 * A re-reading of the same root within REREAD_MS (a fourth voice landing, a
 * slash added) replaces the newest entry instead of adding one; the same root
 * played again later (C, then C minor) is a new entry.
 */
(function (window) {
  "use strict";

  const SLOTS = 8;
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
    list.setAttribute("tabindex", "0");   // it scrolls sideways when narrow: reachable from the keyboard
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
    let lastAt = 0;       // when the newest entry was last read
    const entries = [];   // { name, rootPc, type, bassPc }, the pitch classes as fingered in the key

    function render() {
      list.textContent = "";
      entries.forEach((c, i) => {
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
      // newest on the right: when the eight don't fit, keep the newest in view
      list.scrollLeft = list.scrollWidth || 0;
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
          lastAt = now;   // the same reading again
          return;
        }
        if (last && last.rootPc === entry.rootPc && now - lastAt < REREAD_MS) {
          entries[entries.length - 1] = entry;   // the chord just read, refined
          lastAt = now;
        } else {
          lastAt = now;
          entries.push(entry);
          if (entries.length > SLOTS) entries.shift();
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
      // for the harness
      _state() {
        return entries.map(c => ({ name: c.name, roman: romanOf(c, key), fn: functionOf(c.rootPc, c.type, key) }));
      },
    };
  }

  window.ChordStrip = { create, _internals: { functionOf, SLOTS, REREAD_MS } };
})(window);

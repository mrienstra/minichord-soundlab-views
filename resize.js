/* resize.js: a resize handle for a widget, snapping to a grid.
 *
 * attach(el, opts) puts a small grip in the element's bottom-right corner.
 * Dragging it sets the element's width, snapped to `step` px and clamped to
 * [min, max]; its height follows its content (the Play views draw at 100%
 * width, so a circle stays round and the staff keeps its proportions).
 *
 * The drag is followed by the corner, wherever the layout puts it. At the
 * start of a drag the grip measures how the element's corner actually moves
 * as its width changes (all the way in a left-aligned column, half as far
 * when the element is centred and grows both ways, down as well as across as
 * its height follows), and reads the pointer along that direction, so the
 * corner stays under the pointer.
 *
 * It starts from the size you see. A view whose drawing is capped by height
 * (the staff's and the circle's are, in the focus view) can be drawn narrower
 * than its box; a drag starts from the drawing's width, not the box's, so
 * making it smaller never makes it bigger.
 *
 * The width goes into a CSS custom property (--rs-w) with a class
 * (rs-sized), not into style.width: the page's CSS decides where a size
 * applies (the focus view only, for now) and everywhere else ignores it.
 *
 * The grip is a slider for assistive technology (its value the width in px).
 * Arrow keys step by `step`, Home (or a double-click) goes back to the
 * natural size. Pointer Events with pointer capture, so mouse, touch and pen
 * are one path, and nothing listens on the document between drags.
 */
(function (window) {
  "use strict";

  const DEAD_ZONE = 4;   // px the pointer must travel before a press is a drag (a click is not)

  // the width actually drawn by the first <svg viewBox> in el, as a share of its box: under 1
  // when a height cap letterboxes it
  function drawnShare(el) {
    const svg = el.querySelector("svg[viewBox]");
    if (!svg) return 1;
    const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
    const r = svg.getBoundingClientRect();
    if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0) || !(r.width > 0)) return 1;
    const drawn = Math.min(r.width, r.height * vb[2] / vb[3]);
    return Math.max(0.1, Math.min(1, drawn / r.width));
  }

  // opts: { label (or a function giving it), step = 16, min = 120, max (px, or a function giving the room
  // available), get() -> saved width or null, set(width | null) }
  function attach(el, opts) {
    const step = opts.step || 16;
    const min = opts.min || 120;
    const maxOf = () => {
      const m = typeof opts.max === "function" ? opts.max() : opts.max;
      return Number.isFinite(m) && m > 0 ? m : Infinity;
    };
    const clamp = w => Math.max(min, Math.min(maxOf(), w));
    const snap = w => clamp(Math.round(w / step) * step);

    const grip = document.createElement("button");
    grip.type = "button";
    grip.className = "rs-handle";
    grip.setAttribute("role", "slider");
    el.appendChild(grip);
    // the label can be a function, for a part whose contents change (re-read on sync)
    function relabel() {
      const label = typeof opts.label === "function" ? opts.label() : opts.label;
      grip.setAttribute("aria-label", `Width of ${label}`);
      grip.title = `Resize ${label}: drag, or arrow keys; double-click or Home for its natural size`;
    }

    function describe(w) {
      grip.setAttribute("aria-valuemin", String(min));
      const mx = maxOf();
      if (Number.isFinite(mx)) grip.setAttribute("aria-valuemax", String(Math.round(mx)));
      const now = w == null ? Math.round(el.getBoundingClientRect().width) : w;
      grip.setAttribute("aria-valuenow", String(now));
      grip.setAttribute("aria-valuetext", w == null ? "natural size" : `${w} pixels wide`);
    }
    function apply(w) {
      if (w == null) {
        el.classList.remove("rs-sized");
        el.style.removeProperty("--rs-w");
      } else {
        el.classList.add("rs-sized");
        el.style.setProperty("--rs-w", w + "px");
      }
      describe(w);
    }
    const saved = () => { const w = opts.get(); return Number.isFinite(w) ? w : null; };
    // the saved size, re-read whenever the host says it may have changed
    function sync() { relabel(); apply(saved()); }
    function commit(w) { apply(w); opts.set(w); }

    // the width a drag starts from, and how the corner moves per px of width: (kx, ky)
    function measure() {
      const r0 = el.getBoundingClientRect();
      const w0 = el.classList.contains("rs-sized") ? r0.width : r0.width * drawnShare(el);
      // try the width at w0 and a little off it (narrower when there's no room to grow), and see
      // where the corner goes; then put back what was there until the drag decides
      // A probe that sends the element to another line (a wrapping row) says nothing about
      // how its corner moves: try the other way, and failing both, assume it moves straight
      // across
      apply(Math.round(w0));
      const ra = el.getBoundingClientRect();
      let kx = 1, ky = 0;
      for (const probe of w0 + 64 <= maxOf() ? [64, -64] : [-64, 64]) {
        if (w0 + probe < min || w0 + probe > maxOf()) continue;
        apply(Math.round(w0) + probe);
        const rb = el.getBoundingClientRect();
        if (Math.abs(rb.top - ra.top) > 1) continue;
        kx = (rb.right - ra.right) / probe; ky = (rb.bottom - ra.bottom) / probe;
        break;
      }
      apply(saved());
      return {
        w0,
        kx: Number.isFinite(kx) && Math.abs(kx) > 0.05 ? kx : 1,
        ky: Number.isFinite(ky) ? ky : 0,
      };
    }

    let drag = null;
    function stop(keep) {
      if (!drag) return;
      const w = drag.last;
      drag = null;
      el.classList.remove("rs-dragging");
      if (keep && w != null) commit(w); else sync();   // a cancelled drag goes back to what was saved
    }
    grip.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, last: null, m: null };
      try { grip.setPointerCapture(e.pointerId); } catch (err) { /* a synthetic event has no pointer to capture */ }
      e.preventDefault();
    });
    grip.addEventListener("pointermove", e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (e.isTrusted && e.buttons === 0) { stop(false); return; }   // the press ended out of sight
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < DEAD_ZONE) return;   // a click, or a hand's tremor: not a resize
        drag.moved = true;
        drag.m = measure();
        el.classList.add("rs-dragging");
      }
      // the pointer's travel read along the direction the corner moves, as a change of width
      const { w0, kx, ky } = drag.m;
      const w = snap(w0 + (kx * dx + ky * dy) / (kx * kx + ky * ky));
      if (w !== drag.last) { drag.last = w; apply(w); }
    });
    grip.addEventListener("pointerup", e => { if (drag && e.pointerId === drag.id) stop(true); });
    grip.addEventListener("pointercancel", e => { if (drag && e.pointerId === drag.id) stop(false); });
    // capture lost before the press ended (the grip hidden, the window left): the drag didn't finish
    grip.addEventListener("lostpointercapture", e => { if (drag && e.pointerId === drag.id) stop(false); });
    grip.addEventListener("dblclick", () => { stop(false); commit(null); });
    grip.addEventListener("keydown", e => {
      const cur = el.classList.contains("rs-sized") ? el.getBoundingClientRect().width
        : el.getBoundingClientRect().width * drawnShare(el);
      let w;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") w = snap(cur + step);
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") w = snap(cur - step);
      else if (e.key === "Home") { commit(null); e.preventDefault(); return; }
      else return;
      commit(w);
      e.preventDefault();
      e.stopPropagation();
    });

    sync();
    // cancel(): drop a drag in progress without saving it (the grip is about to vanish)
    return { el, grip, sync, cancel: () => stop(false), _snap: snap };
  }

  window.Resize = { attach };
})(window);

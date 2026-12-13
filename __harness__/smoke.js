/* Headless boot smoke test for the whole app.
 *
 * Serves the repo over a throwaway local HTTP server, loads index.html in
 * headless Chrome, walks the three views and asserts the load-bearing DOM:
 * the Play grid + harp, painted graph canvases, the About cards, zero page
 * errors and no leaked "undefined" text. Zero dependencies.
 *
 * Usage:  node smoke.js            (from __harness__/, or anywhere)
 *         CHROME="path/to/chrome" node smoke.js   to override the browser
 */
"use strict";
const http = require("http");
const path = require("path");
const fs = require("fs");
const { execFile } = require("child_process");

const ROOT = path.join(__dirname, "..");
const CHROME = process.env.CHROME || [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find(p => fs.existsSync(p));

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };

// the driver page: loads the app in an iframe (same origin), dismisses the
// first-run welcome, walks the views and prints one RESULT json line
const DRIVER = `<!doctype html><html><body>
<iframe src="/index.html#customize/chord/chord_osc" style="width:1480px;height:900px"></iframe>
<div id="out">PENDING</div>
<script>
// load directly at a graph tab (canvases paint during the initial render —
// post-hashchange redraws don't reliably produce frames under --dump-dom),
// then walk to Play and About with clicks like a user would.
const f = document.querySelector("iframe");
f.onload = () => setTimeout(() => {
  const w = f.contentWindow, d = f.contentDocument, out = { errors: [] };
  w.addEventListener("error", e => out.errors.push(String(e.message)));
  try {
    const ov = d.querySelector(".welcome-overlay");
    if (ov) {
      Array.from(ov.querySelectorAll(".seg-btn")).find(b => b.textContent === "Beginner").click();
      ov.querySelector(".welcome-go").click();
    }
    const canv = Array.from(d.querySelectorAll("canvas")).filter(c => c.clientWidth > 0);
    out.canvases = canv.length;
    out.painted = canv.some(c => {
      try {
        const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < px.length; i += 4) if (px[i] !== 0) return true;
      } catch (e) { /* tainted canvas can't happen same-origin; be safe */ }
      return false;
    });
    d.querySelector('#view-switch .view-btn[data-view="play"]').click();
    out.playGrid = d.querySelectorAll(".dm-chord").length;            // 21 chord pads
    out.harpStrings = d.querySelectorAll(".dm-string").length;        // 12 strings
    out.circleDots = d.querySelectorAll(".play-views > .circle-panel > .circle-facebox .circle-node").length;   // 12 pitch classes
    out.circleShown = (d.querySelector(".circle-panel") || {}).offsetWidth > 0;
    const orderBtns = Array.from(d.querySelectorAll(".circle-panel .circle-controls .seg .seg-btn"));   // the order group, not the toggles beside it
    const toggles = Array.from(d.querySelectorAll(".circle-panel .circle-controls .circle-opt-list > .seg-btn")).map(b => b.textContent + "=" + b.getAttribute("aria-pressed")).join(" ");
    out.circleToggles = toggles;   // Trail on; Degrees and Root up off, by default
    // the options open as a dropdown over the circle (no room taken from it) and Escape closes them
    const opts = d.querySelector(".circle-opts"), csvg = d.querySelector(".circle-svg");
    const before = csvg.getBoundingClientRect().height;
    opts.querySelector("summary").click();
    out.circleOptsOverlay = opts.open && csvg.getBoundingClientRect().height === before;
    d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    out.circleOptsEscape = !opts.open;
    out.circleOrderBtns = orderBtns.length;
    // closed, the settings are one small gear in the panel's corner, taking no row of their own
    const ctl0 = d.querySelector(".play-views > .circle-panel > .circle-controls"), ctlBox = ctl0.getBoundingClientRect();
    out.circleGear = getComputedStyle(ctl0).position === "absolute" && ctlBox.height <= 32 && ctlBox.width <= 32
      && !!ctl0.querySelector("summary[title]") ? true : JSON.stringify({ pos: getComputedStyle(ctl0).position, w: ctlBox.width, h: ctlBox.height });
    const gNode = () => (d.querySelectorAll(".circle-node")[7] || { style: {} }).style.transform;   // G
    const gBefore = gNode();
    // by default both orders show, side by side
    out.circleDefaultBoth = w.Prefs.get("circleOrder") === "both" && (d.querySelector(".circle-panel.is-secondary") || { getClientRects: () => [] }).getClientRects().length > 0;
    (orderBtns.find(b => b.textContent === "Fifths") || { click() {} }).click();
    out.circleOrderMoves = !!gBefore && gNode() !== gBefore;
    // both orders: a second circle appears beside the first, in fifths order (G a step from C)
    const second = d.querySelector(".circle-panel.is-secondary");
    const gIn = root => ((root && root.querySelectorAll(".circle-node")[7]) || { style: {} }).style.transform;
    (orderBtns.find(b => b.textContent === "Both") || { click() {} }).click();
    const firstFace = d.querySelector(".play-views > .circle-panel > .circle-facebox");
    const caps = Array.from(d.querySelectorAll(".circle-order-cap")).map(c => c.getClientRects().length ? c.textContent : "").join("/");
    out.circleBoth = !!second && second.getClientRects().length > 0 && second.querySelectorAll(".circle-node").length === 12
      && gIn(firstFace) === gBefore && gIn(second) !== gBefore && caps === "chromatic/fifths";
    if (!out.circleBoth) out.circleBoth = "captions " + caps;
    (orderBtns.find(b => b.textContent === "Chromatic") || { click() {} }).click();
    out.circleBothOff = !!second && second.getClientRects().length === 0;
    // focus view: in with the button, a part hidden from the bar, out with Escape
    const shown = sel => { const e = d.querySelector(sel); return !!e && e.getClientRects().length > 0; };
    try {
      d.querySelector(".focus-btn").click();
      out.focusHistoryToggle = ["History", "Tonnetz"].every(t => Array.from(d.querySelectorAll(".play-focus-bar .seg-btn")).some(b => b.textContent === t));
      out.focusIn = !shown(".topbar") && !shown("#left") && !shown("#right") && shown(".pfm-btn") && shown(".dm-grid") && shown(".circle-panel");
      // the bar is a dropdown from a menu button, closed on entry
      const fmenu = d.querySelector(".play-focus-menu");
      const menuClosed = !fmenu.open;
      fmenu.querySelector("summary").click();
      // (outside the parts' row, whose reading-flow would leave it out of the Tab order)
      out.focusMenu = menuClosed && fmenu.open && d.querySelector(".play-focus-bar").offsetHeight > 0 && getComputedStyle(fmenu).position === "fixed"
        && !d.getElementById("middle-content").contains(fmenu)
        ? true : JSON.stringify({ menuClosed, open: fmenu.open, pos: getComputedStyle(fmenu).position });
      // resizing, focus only: drag the circle's grip, then step it with a key
      const cp = d.querySelector(".play-views > .circle-panel"), grip = cp && cp.querySelector(":scope > .rs-handle");
      if (grip) {
        // the face as drawn (the box can be wider than its height-capped drawing)
        const face = () => { const r = cp.querySelector(".circle-svg").getBoundingClientRect(); return Math.min(r.width, r.height); };
        const f0 = face(), gr = grip.getBoundingClientRect();
        const pe = (type, x, y) => grip.dispatchEvent(new w.PointerEvent(type, { pointerId: 7, button: 0, clientX: x, clientY: y, bubbles: true }));
        pe("pointerdown", gr.left, gr.top); pe("pointerup", gr.left + 1, gr.top + 1);   // a click: no resize
        const clicked = w.Prefs.get("focusSizes").circle === undefined && !cp.classList.contains("rs-sized");
        pe("pointerdown", gr.left, gr.top); pe("pointermove", gr.left + 70, gr.top + 70); pe("pointerup", gr.left + 70, gr.top + 70);
        const f1 = face(), w1 = cp.getBoundingClientRect().width, saved = w.Prefs.get("focusSizes").circle;
        grip.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        const w2 = cp.getBoundingClientRect().width;
        out.focusResize = clicked && f1 > f0 && saved % 16 === 0 && Math.round(w1) === saved && Math.round(w2) === saved + 16
          && grip.getAttribute("role") === "slider" && grip.getAttribute("aria-valuenow") === String(saved + 16)
          ? true : JSON.stringify({ clicked, f0, f1, w1, saved, w2, now: grip.getAttribute("aria-valuenow") });
      } else out.focusResize = "no grip on the circle";
      const padsBtn = Array.from(d.querySelectorAll(".play-focus-bar .seg-btn")).find(b => b.textContent === "Pads & harp");
      padsBtn.click();
      const mGrip = d.querySelector("#middle-content > .devicemap-root > .rs-handle");
      const gripName = () => (mGrip ? mGrip.getAttribute("aria-label") : "no grip");
      out.focusHidesPads = !shown(".dm-grid") && shown(".dm-ro-wrap") && padsBtn.getAttribute("aria-pressed") === "false";
      // the mirror's grip names what's left in it, and with nothing left the part goes
      const nameBtn = Array.from(d.querySelectorAll(".play-focus-bar .seg-btn")).find(b => b.textContent === "Chord name");
      const named1 = gripName();
      nameBtn.click();
      const gone = !shown("#middle-content > .devicemap-root");
      padsBtn.click();
      const named2 = gripName();
      nameBtn.click();   // leave the saved pref as found
      const named3 = gripName();
      out.focusMirrorLabel = named1 === "Width of the chord name" && gone && named2 === "Width of the pads and harp"
        && named3 === "Width of the chord name, pads and harp" ? true : JSON.stringify({ named1, gone, named2, named3 });
      // reordering from the bar: drag History before the first unit, then Alt+→ moves it back one
      try {
        const histBtn = Array.from(d.querySelectorAll(".play-focus-bar .seg-btn")).find(b => b.textContent === "History");
        const first = d.querySelector(".play-focus-bar .pfb-unit").getBoundingClientRect(), hb = histBtn.getBoundingClientRect();
        const showBefore = w.Prefs.get("stripShow");
        const pe = (type, x, y) => histBtn.dispatchEvent(new w.PointerEvent(type, { pointerId: 9, button: 0, clientX: x, clientY: y, bubbles: true }));
        pe("pointerdown", hb.left + 5, hb.top + 5);
        pe("pointermove", first.left + 2, first.top + 5);
        pe("pointerup", first.left + 2, first.top + 5);
        histBtn.click();   // the click a drag ends with: no toggle
        const dragged = w.Prefs.get("focusOrder").join(" "), toggled = w.Prefs.get("stripShow") !== showBefore;
        const strip = d.querySelector("#middle-content > .chord-strip"), mirror = d.querySelector("#middle-content > .devicemap-root");
        const above = strip.getBoundingClientRect().top < mirror.getBoundingClientRect().top;
        histBtn.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true }));
        const keyed = w.Prefs.get("focusOrder").join(" ");
        const barOrder = Array.from(d.querySelectorAll(".play-focus-bar .pfb-unit")).map(u => u.dataset.part).join(" ");
        w.Prefs.set("focusOrder", ["staff", "circle", "tonnetz", "strip", "mirror", "rhythm"]);   // leave the saved pref as found
        // a press that wanders a few px but moves nothing is still a click: it toggles
        const nb = Array.from(d.querySelectorAll(".play-focus-bar .seg-btn")).find(b => b.textContent === "Notation"), nr = nb.getBoundingClientRect();
        const staffBefore = w.Prefs.get("staffShow");
        const pn = (type, x) => nb.dispatchEvent(new w.PointerEvent(type, { pointerId: 10, button: 0, clientX: x, clientY: nr.top + 5, bubbles: true }));
        pn("pointerdown", nr.left + 5); pn("pointermove", nr.left + 11); pn("pointerup", nr.left + 11);
        nb.click();
        const wanderToggles = w.Prefs.get("staffShow") !== staffBefore && w.Prefs.get("focusOrder").join(" ") === "staff circle tonnetz strip mirror rhythm";
        if (w.Prefs.get("staffShow") !== staffBefore) nb.click();   // put it back
        out.focusReorder = dragged === "strip staff circle tonnetz mirror rhythm" && !toggled && above
          && keyed === "staff strip circle tonnetz mirror rhythm" && barOrder === keyed && wanderToggles
          ? true : JSON.stringify({ dragged, toggled, above, keyed, barOrder, wanderToggles });
      } catch (err) { out.focusReorder = "threw: " + err.message; }
      // with the menu open, Escape closes it and stays in focus
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      out.focusMenuEscape = !d.querySelector(".play-focus-menu").open && d.body.classList.contains("play-focus");
      const term = d.querySelector("#middle-content [data-term]");   // a glossary popover open: Escape closes it, not focus
      if (term) {
        term.click();
        d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        out.focusKeptForGloss = shown(".pfm-btn");
      } else out.focusKeptForGloss = "no glossary term in the Play column";
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      out.focusOut = shown(".topbar") && shown("#left") && !shown(".pfm-btn") && shown(".dm-grid")
        && d.activeElement === d.querySelector(".focus-btn") ? true : JSON.stringify({ active: d.activeElement && d.activeElement.className });
      // out of focus, a focus size doesn't apply and the grips are gone; then put it back
      if (grip) {
        const cpw = cp.getBoundingClientRect().width;
        out.focusSizeStaysInFocus = cpw < w.Prefs.get("focusSizes").circle && grip.getClientRects().length === 0;
        grip.dispatchEvent(new w.MouseEvent("dblclick", { bubbles: true }));
        out.focusSizeReset = w.Prefs.get("focusSizes").circle === undefined && !cp.classList.contains("rs-sized");
      }
    } catch (e) { out.focusError = String(e); }
    (orderBtns.find(b => b.textContent === "Both") || { click() {} }).click();   // leave the circle's order as found
    d.querySelector('#view-switch .view-btn[data-view="about"]').click();
    out.aboutCards = d.querySelectorAll(".about-root .about-card, .about-side .about-card").length;
    out.playViewsOffPlay = (d.querySelector(".play-views") || {}).offsetWidth === 0   // staff, circle, history: Play-only
      && (d.querySelector(".chord-strip") || {}).offsetWidth === 0;
    out.undefinedText = (d.body.textContent.match(/undefined/g) || []).length;
    // the staff's roman numeral, from the mirror's readout: play a D#7 voicing and look a
    // moment later (the readout names a chord once its voices have had time to land)
    const ctl = w.SoundLab.controller, d7 = [63, 67, 70, 73];
    d7.forEach(n => ctl.onNoteEvent("chord", "on", n, 100, 1));
    setTimeout(() => {
      out.staffRoman = (d.querySelector(".staff-analysis") || {}).textContent || "";
      out.stripChips = d.querySelectorAll(".chord-strip .cs-chip").length;
      // the Tonnetz's own gear: placing by key (pressed) or following, and the shared Trail; Follow sets
      // the pref, Escape closes it; the key's six chords shaded
      {
        const tzOpts = d.querySelector(".tonnetz-panel > .tonnetz-controls > .circle-opts");
        const tzBtns = tzOpts ? Array.from(tzOpts.querySelectorAll(".seg-btn:not(summary)")).map(b => b.textContent + "=" + (b.getAttribute("aria-pressed") || b.classList.contains("on"))).join(" ") : "none";
        let followed = false, closed = false, opened = false;
        if (tzOpts) {
          tzOpts.querySelector("summary").click();
          opened = tzOpts.open;
          const follow = Array.from(tzOpts.querySelectorAll(".seg .seg-btn")).find(b => b.textContent === "Follow");
          if (follow) {
            follow.click();
            // the pref, and the button showing it
            followed = w.Prefs.get("tonnetzPlace") === "follow" && (follow.getAttribute("aria-pressed") === "true" || follow.classList.contains("on"));
            w.Prefs.set("tonnetzPlace", "key");
          }
          d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          closed = opened && !tzOpts.open;
        }
        out.tonnetzGear = { btns: tzBtns, followed, closed, home: d.querySelectorAll(".tonnetz-panel .tz-tri.is-home").length };
      }
      out.tonnetz = d.querySelectorAll(".play-views > .tonnetz-panel .tz-node").length + " nodes, "
        + d.querySelectorAll(".tonnetz-panel .tz-node.is-chord").length + " lit, " + d.querySelectorAll(".tonnetz-panel .tz-tri.is-on").length + " triangle";
      d7.forEach(n => ctl.onNoteEvent("chord", "off", n, 0, 1));
      // back on Play, the history sizes its chips to its width once it's laid out
      d.querySelector('#view-switch .view-btn[data-view="play"]').click();
      setTimeout(() => {
        // strips of their own, 485 px wide (Play's at 1440) and 900, given more chords than fit:
        // each shows the newest that fit, about 4.4 rem each, the last one inside the list.
        // (A strip refits on resize from a ResizeObserver, which this virtual-time run never
        // fires: each strip is measured as built.)
        const stripAt = px => {
          const host = d.createElement("div");
          host.style.width = px + "px";
          d.getElementById("middle-content").appendChild(host);
          const cs = w.ChordStrip.create();
          host.appendChild(cs.el);
          let t = 0;
          const realNow = w.Date.now;
          w.Date.now = () => (t += 1000);   // a second apart: each one a new entry
          for (let i = 0; i < 20; i++) cs.push({ name: "C" + i, rootPc: (i * 7) % 12, type: i % 2 ? "minor" : "seventh", bassPc: null, keyShift: 0 });
          w.Date.now = realNow;
          const l = cs.el.querySelector(".cs-list"), chips = l.querySelectorAll(".cs-chip"), last = chips[chips.length - 1];
          const m = { n: chips.length, newest: !!last && last.textContent.includes("C19"),
            inside: !!last && last.getBoundingClientRect().right <= l.getBoundingClientRect().right + 0.01, scroll: l.scrollWidth - l.clientWidth };
          host.remove();
          return m;
        };
        const narrow = stripAt(485), wide = stripAt(900);
        out.stripFits = narrow.n >= 5 && narrow.n < 20 && narrow.newest && narrow.inside && narrow.scroll <= 0
          && wide.n > narrow.n && wide.newest && wide.inside && wide.scroll <= 0 ? true : JSON.stringify({ narrow, wide });
        document.getElementById("out").textContent = "RESULT " + JSON.stringify(out);
      }, 150);
    }, 300);
  } catch (e) {
    document.getElementById("out").textContent = "RESULT " + JSON.stringify({ fatal: String(e) });
  }
}, 1000);
</script></body></html>`;

function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const url = req.url.split("?")[0];
      if (url === "/__smoke__") { res.writeHead(200, { "content-type": "text/html" }); res.end(DRIVER); return; }
      const file = path.join(ROOT, decodeURIComponent(url === "/" ? "/index.html" : url));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

(async () => {
  if (!CHROME) { console.error("smoke: no Chrome found — set CHROME=path/to/chrome"); process.exit(2); }
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/__smoke__`;
  execFile(CHROME, ["--headless", "--disable-gpu", "--dump-dom", "--virtual-time-budget=10000", url],
    { maxBuffer: 64 * 1024 * 1024, timeout: 60000 }, (err, stdout) => {
      srv.close();
      const m = (stdout || "").match(/RESULT ({.*?})</);
      if (err && !m) { console.error("smoke: chrome failed:", err.message); process.exit(2); }
      if (!m) { console.error("smoke: no RESULT in page output (driver never finished)"); process.exit(1); }
      const r = JSON.parse(m[1]);
      const checks = [
        ["page errors", (r.errors || []).length === 0, JSON.stringify(r.errors)],
        ["no fatal driver error", !r.fatal, r.fatal],
        ["21 chord pads", r.playGrid === 21, r.playGrid],
        ["12 harp strings", r.harpStrings === 12, r.harpStrings],
        ["12 pitch circle dots", r.circleDots === 12, r.circleDots],
        ["the staff shows the chord's roman numeral", r.staffRoman !== "", JSON.stringify(r.staffRoman)],
        ["the chord history gets the chord", r.stripChips === 1, r.stripChips],
        ["the Tonnetz lights the D#7: four notes, one triangle", r.tonnetz === "47 nodes, 4 lit, 1 triangle", r.tonnetz],
        ["the Tonnetz gear: by key (the default) or follow, and Trail; Follow sets it, Escape closes it once open; six chords shaded",
          !!r.tonnetzGear && r.tonnetzGear.btns === "By key=true Follow=false Trail=true" && r.tonnetzGear.followed && r.tonnetzGear.closed && r.tonnetzGear.home === 6, JSON.stringify(r.tonnetzGear)],
        ["the chord history shows the newest chords that fit, unscrolled, more when wider", r.stripFits === true, r.stripFits],
        ["the focus bar has History and Tonnetz toggles", r.focusHistoryToggle === true, r.focusHistoryToggle],
        ["pitch circle shown on Play", r.circleShown === true, r.circleShown],
        ["pitch circle order switch", r.circleOrderBtns === 3, r.circleOrderBtns],
        ["the pitch circle shows both orders by default", r.circleDefaultBoth === true, r.circleDefaultBoth],
        ["Fifths moves the dots", r.circleOrderMoves === true, r.circleOrderMoves],
        ["Both shows a fifths circle beside the chromatic one", r.circleBoth === true, r.circleBoth],
        ["Chromatic hides the second circle again", r.circleBothOff === true, r.circleBothOff],
        ["pitch circle toggles and their defaults", r.circleToggles === "Trail=true Degrees=false Root up=false Octaves=false", r.circleToggles],
        ["circle options open over the circle", r.circleOptsOverlay === true, r.circleOptsOverlay],
        ["the circle's settings are a gear in its corner", r.circleGear === true, r.circleGear],
        ["Escape closes the circle options", r.circleOptsEscape === true, r.circleOptsEscape],
        ["focus view hides the chrome", r.focusIn === true, r.focusIn + " " + (r.focusError || "")],
        ["the focus bar drops down from a fixed menu button, closed on entry", r.focusMenu === true, r.focusMenu],
        ["Escape closes the focus menu before leaving focus", r.focusMenuEscape === true, r.focusMenuEscape],
        ["focus bar hides a part", r.focusHidesPads === true, r.focusHidesPads],
        ["the mirror's grip names what it shows; empty, it hides", r.focusMirrorLabel === true, r.focusMirrorLabel],
        ["focus parts reorder by dragging in the bar, and with Alt+arrows", r.focusReorder === true, r.focusReorder],
        ["Escape closes a glossary popover before focus", r.focusKeptForGloss === true, r.focusKeptForGloss],
        ["Escape leaves the focus view, focus back on its button", r.focusOut === true, r.focusOut],
        ["focus: a click doesn't resize; a drag grows the face in 16 px steps", r.focusResize === true, r.focusResize],
        ["a focus size stays in the focus view", r.focusSizeStaysInFocus === true, r.focusSizeStaysInFocus],
        ["double-clicking a grip resets the size", r.focusSizeReset === true, r.focusSizeReset],
        ["staff, circle and history hidden off Play", r.playViewsOffPlay === true, r.playViewsOffPlay],
        ["graph canvases sized", r.canvases > 0, r.canvases],
        ["a graph painted pixels", r.painted === true, r.painted],
        ["8 about cards", r.aboutCards === 8, r.aboutCards],
        ["no leaked 'undefined' text", r.undefinedText === 0, r.undefinedText],
      ];
      let failed = 0;
      for (const [name, ok, got] of checks) {
        console.log((ok ? "  ok  " : "  FAIL") + "  " + name + (ok ? "" : "   (got: " + got + ")"));
        if (!ok) failed++;
      }
      if (failed) console.log("raw: " + JSON.stringify(r));
      console.log(failed ? `smoke: ${failed} check(s) FAILED` : "smoke: all checks passed");
      process.exit(failed ? 1 : 0);
    });
})();

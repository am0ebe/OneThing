#!/usr/bin/env node
/* test_kb_mmd.mjs — jsdom test for site/assets/kb_mmd.js (mermaid fullscreen + pan/zoom):
   zoom keeps the point under the cursor · fit centres · click a diagram -> re-render from the hook's span -> overlay ·
   Esc · ✕ · click beside = close · + - 0 · wheel · drag · pinch · page keys stand down · no src / render error = no overlay
     node test_kb_mmd.mjs        # jsdom: npm i jsdom
   Exit: 0 pass (or skip without jsdom) · 1 fail */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.resolve(HERE, "../site/assets/kb_mmd.js"), "utf8");
const require = createRequire(import.meta.url);
function loadJsdom() {
  try { return require("jsdom"); } catch (e) {}
  for (const p of (process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean)) {
    try { return require(path.join(p, "jsdom")); } catch (e) {}
  }
  try { return require(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "jsdom")); } catch (e) { return null; }
}
const jsdom = loadJsdom();
if (!jsdom) { console.log("SKIP: jsdom not installed (npm i jsdom)"); process.exit(0); }
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✔", m); } else { fail++; console.log("  ✗ FAIL", m); } };
const near = (a, b) => Math.abs(a - b) < 1e-6;

const SRC1 = 'flowchart LR\n  a["x & y"] --> b';
const dom = new jsdom.JSDOM(
  '<body><article class="md-typeset">' +
  '<div class="mermaid" id="d1"></div><span class="kb-mmd" hidden data-src="' + SRC1.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"></span>' +
  '<div class="mermaid" id="d2"></div><p>no span</p>' +
  '<div class="mermaid" id="d3"></div><span class="kb-mmd" hidden data-src="boom"></span>' +
  '</article></body>', { runScripts: "outside-only", url: "http://kb.test/pr/demo/x.html" });
const W = dom.window, D = W.document;
Object.defineProperty(W.HTMLElement.prototype, "clientWidth", { get() { return 1000; } });
Object.defineProperty(W.HTMLElement.prototype, "clientHeight", { get() { return 800; } });
const calls = [];
W.mermaid = { render: (id, s) => { calls.push([id, s]); return s === "boom" ? Promise.reject(new Error("parse")) :
  Promise.resolve({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 200px" viewBox="0 0 200 100"><g id="n"><rect width="10" height="10"/></g></svg>' }); } };
let pageKeys = 0;
W.eval(SRC);
W.addEventListener("keydown", () => { pageKeys++; });          // = kb.js page keys (registered after, bubbles)
const M = W.KBMmd;
const tick = () => new Promise((r) => setTimeout(r, 0));
const key = (k) => W.dispatchEvent(new W.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
const ov = () => D.querySelector(".kb-mmd-ov");
const isOpen = () => !!ov() && ov().classList.contains("open");
function ptr(type, el, id, x, y) {
  const e = new W.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, "pointerId", { value: id });
  el.dispatchEvent(e);
}

// pure fns
const v0 = { x: 10, y: 20, k: 1 }, z = M.zoomAt(v0, 2, 110, 70);
ok(z.k === 2 && near((110 - z.x) / z.k, (110 - v0.x) / v0.k) && near((70 - z.y) / z.k, (70 - v0.y) / v0.k),
   `zoomAt: k x2 · the content point under (110,70) stays put (${JSON.stringify(z)})`);
ok(M.zoomAt({ x: 0, y: 0, k: 1 }, 1e9, 0, 0).k === M.MAX && M.zoomAt({ x: 0, y: 0, k: 1 }, 1e-9, 0, 0).k === M.MIN, "zoomAt: clamped MIN <-> MAX");
const f = M.fit(200, 100, 1000, 800, 0);
ok(f.k === 3 && f.x === 200 && f.y === 250, `fit: small diagram max 3x · centred (${JSON.stringify(f)})`);
const f2 = M.fit(4000, 1000, 1000, 800, 0);
ok(f2.k === 0.25 && f2.x === 0 && f2.y === 275, `fit: wide diagram shrinks to width (${JSON.stringify(f2)})`);
const s1 = M.start(200, 100, 1000, 800, 0), s2 = M.start(1400, 300, 412, 900, 0);
ok(s1.k === 3 && s1.x === 200, "start: readable fit -> = fit");
ok(s2.k === 1 && s2.x === (412 - 1400) / 2 && s2.y === 300, `start: wide diagram on a phone (fit k 0.29) -> native size, centred, pan to explore (${JSON.stringify(s2)})`);
ok(M.srcOf(D.getElementById("d1")) === SRC1 && M.srcOf(D.getElementById("d2")) === null, "srcOf: hook span -> decoded source · no span -> null");

(async () => {
  D.getElementById("d2").click(); await tick(); await tick();
  ok(!isOpen() && calls.length === 0, "diagram without source span -> click does nothing");
  D.getElementById("d3").click(); await tick(); await tick();
  ok(!isOpen() && calls.length === 1, "render error -> no overlay, page stays usable");

  D.getElementById("d1").click(); await tick(); await tick();
  ok(isOpen() && calls[1][1] === SRC1 && calls[1][0] !== calls[0][0], "click diagram -> re-rendered from its source (fresh id) -> overlay open");
  ok(D.documentElement.classList.contains("kb-modal"), "html.kb-modal while open = kb.js page keys stand down + no page scroll");
  const svg = ov().querySelector("svg"), box = ov().querySelector(".kb-mmd-box");
  ok(svg.getAttribute("width") === null && svg.style.maxWidth === "none" && svg.style.width === "600px" && svg.style.height === "300px",
     `svg sized from viewBox × k (crisp, no bitmap scale): ${svg.style.width} × ${svg.style.height}`);
  ok(box.style.transform.replace(/\s/g, "") === "translate(200px,250px)",      // newer jsdom prints a space after the comma
`fitted + centred in 1000×800 (${box.style.transform})`);

  key("+"); ok(near(M.view().k, 3 * 1.25), `+ -> zoom in (${M.view().k})`);
  key("-"); ok(near(M.view().k, 3), "- -> back");
  key("ArrowLeft"); ok(M.view().x === 260, `left -> pan (${M.view().x})`);
  key("0"); ok(M.view().k === 3 && M.view().x === 200, "0 -> fit again");
  key("h"); ok(pageKeys === 0, `keys swallowed while open (page saw ${pageKeys})`);

  const stage = ov().querySelector(".kb-mmd-stage");
  stage.dispatchEvent(new W.WheelEvent("wheel", { deltaY: -200, clientX: 500, clientY: 400, bubbles: true, cancelable: true }));
  ok(M.view().k > 3, `wheel up -> zoom in (${M.view().k.toFixed(2)})`);
  key("0");
  ptr("pointerdown", stage, 1, 100, 100); ptr("pointermove", stage, 1, 150, 130); ptr("pointerup", stage, 1, 150, 130);
  ok(isOpen() && M.view().x === 250 && M.view().y === 280, `drag -> pan 50,30 · stays open (${M.view().x},${M.view().y})`);
  key("0");
  ptr("pointerdown", stage, 1, 400, 400); ptr("pointerdown", stage, 2, 600, 400);
  ptr("pointermove", stage, 2, 800, 400);                       // spread 200 -> 400 = x2
  ptr("pointerup", stage, 2, 800, 400); ptr("pointerup", stage, 1, 400, 400);
  ok(isOpen() && near(M.view().k, 6), `pinch spread x2 -> k x2 (${M.view().k})`);
  key("0");
  const g = svg.querySelector("rect");
  ptr("pointerdown", g, 4, 300, 300); ptr("pointerup", g, 4, 300, 300);
  ok(isOpen(), "tap ON the diagram -> stays open");
  ov().querySelector('[data-a="in"]').click(); ok(near(M.view().k, 3.75), "+ button zooms");
  ptr("pointerdown", stage, 5, 20, 20); ptr("pointerup", stage, 5, 20, 20);
  ok(!isOpen() && !D.documentElement.classList.contains("kb-modal"), "click beside the diagram (no drag) -> closes · kb-modal off");

  D.getElementById("d1").click(); await tick(); await tick();
  key("Escape"); ok(!isOpen() && ov().querySelector("svg") === null, "Esc -> closes + drops the svg");
  D.getElementById("d1").click(); await tick(); await tick();
  ov().querySelector('[data-a="x"]').click(); ok(!isOpen(), "✕ -> closes");
  key("h"); ok(pageKeys === 1, "closed -> page keys work again");

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

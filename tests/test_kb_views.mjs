#!/usr/bin/env node
/* test_kb_views.mjs — jsdom test for site/assets/kb_views.js (view pattern):
   switch (1 panel at a time · hash deep link · closed + 2nd tap closes) · +N more · card opens wide ·
   click outside + Esc close · reads the SOURCE file (no site build needed)
     node test_kb_views.mjs        # jsdom: npm i jsdom
   Exit: 0 pass (or skip without jsdom) · 1 fail */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.resolve(HERE, "../site/assets/kb_views.js"), "utf8");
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

const li = (n) => Array.from({ length: n }, (_, i) => `<li>i${i}</li>`).join("");
const HTML = `<body><p id="out">outside</p>
<div class="kb-sw" data-key="v"><nav class="kb-sw-t"><button data-p="a">A</button><button data-p="b">B</button></nav>
<section class="kb-sw-p" data-p="a"><div class="kb-cards"><div class="kb-c"><div class="kb-c-h">H</div><ul class="kb-more" data-n="3">${li(10)}</ul></div>
<div class="kb-c" id="c2"><div class="kb-c-h">H2</div><ul class="kb-more" data-n="3">${li(4)}</ul></div></div></section>
<section class="kb-sw-p" data-p="b"><h3 id="deep">deep</h3></section>
<section class="kb-sw-p" data-p="n"><div class="kb-sw" data-key="c" data-closed><nav class="kb-sw-t"><button data-p="c1">C1</button><button data-p="c2">C2</button></nav>
<section class="kb-sw-p" data-p="c1"><h3 id="card-1">one</h3></section><section class="kb-sw-p" data-p="c2">two</section></div></section></div>
<div class="kb-sw acc" data-key="d" data-closed data-hover><nav class="kb-sw-t"><button data-p="x">X</button><button data-p="y">Y</button></nav>
<section class="kb-sw-p" data-p="x">px</section><section class="kb-sw-p" data-p="y">py</section></div></body>`;

function page(hash) {
  const dom = new jsdom.JSDOM(HTML, { runScripts: "outside-only", url: "http://kb.test/board.html" + (hash || "") });
  dom.window.eval(SRC);
  dom.window.KBV.init();                  // jsdom fires DOMContentLoaded async -> init now (idempotent)
  return dom;
}
const vis = (w, sw) => Array.from(w.document.querySelectorAll(`.kb-sw[data-key="${sw}"] > .kb-sw-p`)).filter((p) => !p.hidden).map((p) => p.dataset.p);
const click = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));

console.log("[switch]");
let dom = page(), w = dom.window, d = w.document;
ok(vis(w, "v").join() === "a", "default = first panel only");
ok(vis(w, "d").join() === "", "data-closed = none open");
click(w, d.querySelector('[data-key="v"] button[data-p="b"]'));
ok(vis(w, "v").join() === "b" && d.querySelector('[data-key="v"] button[data-p="b"]').classList.contains("on"), "tap tab = switch in place + .on");
ok(w.location.hash === "#v=b", "url hash = deep link");
click(w, d.querySelector('[data-key="v"] button[data-p="b"]'));
ok(vis(w, "v").join() === "b", "plain switch: 2nd tap keeps it open");
ok(vis(page("#v=b").window, "v").join() === "b", "#v=b opens tab b on load");
ok(vis(page("#deep").window, "v").join() === "b", "#anchor inside a panel opens that panel");
{ // switch inside a panel of another switch
  const n0 = page().window;
  ok(vis(n0, "v").join() === "a" && vis(n0, "c").join() === "", "nested switch: outer default · inner closed");
  const n1 = page("#c=c2").window;
  ok(vis(n1, "v").join() === "n" && vis(n1, "c").join() === "c2", "#c=c2 (inner deep link) -> outer tab opens too");
  const n2 = page("#card-1").window;
  ok(vis(n2, "v").join() === "n" && vis(n2, "c").join() === "c1", "#anchor 2 levels deep -> both open");
  const n3 = page("#v=n").window;
  click(n3, n3.document.querySelector('[data-key="c"] button[data-p="c1"]'));
  ok(vis(n3, "v").join() === "n" && vis(n3, "c").join() === "c1", "tap an inner tab -> outer stays");
  click(n3, n3.document.querySelector('[data-key="v"] button[data-p="a"]'));
  ok(vis(n3, "v").join() === "a" && vis(n3, "c").join() === "" && n3.location.hash === "#v=a", "tap an outer tab -> inner closes (click outside) · url = outer tab");
  // the board as built: inner switch waits in a top-level .kb-raw-src, init moves it into its tab's slot first, then reveal finds the outer panel
  const RAW = `<body><div class="kb-sw" data-key="v"><nav class="kb-sw-t"><button data-p="a">A</button><button data-p="cards">C</button></nav>
<section class="kb-sw-p" data-p="a">pa</section><section class="kb-sw-p" data-p="cards"><div class="kb-raw" data-raw="cards"></div></section></div>
<div class="kb-raw-src" data-raw="cards" hidden><div class="kb-sw" data-key="c" data-closed><nav class="kb-sw-t"><button data-p="card-x">X</button></nav>
<section class="kb-sw-p" data-p="card-x"><h3 id="card-x">x</h3></section></div></div></body>`;
  const raw = (hash) => { const dm = new jsdom.JSDOM(RAW, { runScripts: "outside-only", url: "http://kb.test/board.html" + hash }); dm.window.eval(SRC); dm.window.KBV.init(); return dm.window; };
  for (const h of ["#c=card-x", "#card-x"]) {
    const r = raw(h), inner = r.document.querySelector('.kb-sw[data-key="c"]');
    ok(!r.document.querySelector(".kb-raw-src") && inner.closest('.kb-sw-p[data-p="cards"]') && vis(r, "v").join() === "cards" && vis(r, "c").join() === "card-x",
      `moved-in switch (board as built): ${h} -> cards tab + card open`);
  }
}

console.log("[accordion · outside · Esc]");
click(w, d.querySelector('[data-key="d"] button[data-p="x"]'));
ok(vis(w, "d").join() === "x", "tap = pin open");
click(w, d.querySelector('[data-key="d"] button[data-p="x"]'));
ok(vis(w, "d").join() === "", "2nd tap = close");
click(w, d.querySelector('[data-key="d"] button[data-p="y"]'));
click(w, d.getElementById("out"));
ok(vis(w, "d").join() === "", "click outside closes");
click(w, d.querySelector('[data-key="d"] button[data-p="y"]'));
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
ok(vis(w, "d").join() === "", "Esc closes");

console.log("[+N more · cards]");
dom = page(); w = dom.window; d = w.document;
const ul = d.querySelector(".kb-c .kb-more");
const shown = () => Array.from(ul.querySelectorAll(":scope > li:not(.kb-more-btn)")).filter((x) => !x.hidden).length;
ok(shown() === 3 && ul.querySelector(".kb-more-btn button").textContent === "+7 more", "10 items -> 3 + '+7 more'");
ok(!d.querySelector("#c2 .kb-more-btn"), "4 items, n=3 -> no '+1 more' (just shown)");
click(w, ul.querySelector(".kb-more-btn button"));
ok(shown() === 10 && ul.querySelector(".kb-more-btn button").textContent === "less", "tap = rest unfolds in place");
click(w, ul.querySelector(".kb-more-btn button"));
ok(shown() === 3, "less = fold back");
click(w, d.querySelector(".kb-c .kb-c-h"));
ok(d.querySelector(".kb-c").classList.contains("open") && shown() === 10, "tap card head = open wide + all items");
click(w, d.querySelector("#c2 .kb-c-h"));
ok(!d.querySelector(".kb-c").classList.contains("open") && d.getElementById("c2").classList.contains("open"), "1 open card at a time");
click(w, d.getElementById("out"));
ok(!d.querySelector(".kb-c.open"), "click outside closes the card");

console.log("[board card = fixed height -> +N more opens it wide]");
{
  const hd = new jsdom.JSDOM(`<body><p id="o">o</p><div class="kb-homes"><div class="kb-cards">
<div class="kb-c" id="h1"><div class="kb-c-h">H1</div><ul class="kb-more" data-n="3">${li(9)}</ul></div>
<div class="kb-c" id="h2"><div class="kb-c-h">H2</div><ul class="kb-more" data-n="3">${li(6)}</ul></div></div></div></body>`,
    { runScripts: "outside-only", url: "http://kb.test/board.html" });
  hd.window.eval(SRC); hd.window.KBV.init();
  const hw = hd.window, h = hw.document, h1 = h.getElementById("h1"), h2 = h.getElementById("h2");
  const vis1 = (c) => Array.from(c.querySelectorAll(".kb-more > li:not(.kb-more-btn)")).filter((x) => !x.hidden).length;
  const mb = (c) => c.querySelector(".kb-more-btn button");
  ok(vis1(h1) === 3 && mb(h1).textContent === "+6 more" && !h1.classList.contains("open"), "closed board card: 3 + '+6 more'");
  click(hw, mb(h1));
  ok(h1.classList.contains("open") && vis1(h1) === 9 && mb(h1).textContent === "less", "+N more -> card opens wide + all items (never unfolds inside the fixed box)");
  click(hw, mb(h2));
  ok(!h1.classList.contains("open") && vis1(h1) === 3 && h2.classList.contains("open") && vis1(h2) === 6, "+N more on another card -> the first closes + folds back");
  click(hw, mb(h2));
  ok(!h2.classList.contains("open") && vis1(h2) === 3 && mb(h2).textContent === "+3 more", "less -> card closed + folded (no open-but-folded state)");
  click(hw, h1.querySelector(".kb-c-h")); click(hw, h.getElementById("o"));
  ok(!h.querySelector(".kb-c.open") && vis1(h1) === 3, "head tap opens · click outside closes + folds");
}

console.log("[timeline]");
const TL = { metrics: [{ k: "n", l: "commits" }, { k: "s", l: "open", agg: "last" }, { k: "p", l: "pd", agg: "avg" }],
  stack: { k: "m", l: "by kind", keys: ["alpha", "beta"] }, agg: "sum", gran: ["d", "w", "m", "y"], dflt: "w",
  days: { "2026-11-02": { n: 2, s: 5, p: 10, m: { beta: 3 }, x: ["demo 2"] }, "2026-11-04": { n: 1, s: 7, p: 20, m: { alpha: 1, beta: 1 } },
          "2026-11-10": { n: 4, s: 6, p: 30 } } };
const tdom = new jsdom.JSDOM(`<body><p id="o">o</p><div class="kb-tl"><script type="application/json" class="kb-tl-data">${JSON.stringify(TL)}</script></div></body>`,
  { runScripts: "outside-only", url: "http://kb.test/dash.html" });
tdom.window.eval(SRC); tdom.window.KBV.init();
const tw = tdom.window, td = tw.document, tl = td.querySelector(".kb-tl");
const bars = () => tl.querySelectorAll("svg g[data-i]").length;
const btn = (g, v) => tl.querySelector(`.kb-tl-ctl [data-g="${g}"] [data-v="${v}"]`);
ok(bars() === 2 && btn("g", "w").classList.contains("on"), "default week: 2 week buckets (continuous, Mon 2.11 · Mon 9.11)");
click(tw, btn("g", "d"));
ok(bars() === 9, "day: 9 bars 2.11 -> 10.11 (empty days = 0, no gaps)");
click(tw, btn("g", "y"));
ok(bars() === 1 && tl.querySelector("svg text.mo").textContent === "2026", "year gran = 1 bar labelled 2026");
click(tw, btn("g", "w"));
const tipOf = (i) => { tl.querySelector(`svg g[data-i="${i}"]`).dispatchEvent(new tw.MouseEvent("mousemove", { bubbles: true })); return tl.querySelector(".kb-tl-tip"); };
let tip = tipOf(0);
ok(!tip.hidden && /Nov w1/.test(tip.textContent) && /commits3/.test(tip.textContent.replace(/\s/g, "")), "hover = overlay: week label (Nov w1) + sum");
ok(/open7/.test(tip.textContent.replace(/\s/g, "")) && /pd15/.test(tip.textContent.replace(/\s/g, "")), "agg last = stock at bucket end · agg avg = mean");
ok(/beta80%/.test(tip.textContent.replace(/\s/g, "")), "stack share in the overlay (beta 4/5)");
click(tw, btn("m", "m"));
ok(tl.querySelectorAll("svg rect.s1, svg rect.s2").length === 2 && /alpha 20%/.test(tl.querySelector(".kb-tl-leg").textContent), "by kind = stacked rects + legend %");
click(tw, btn("m", "n")); click(tw, btn("s", "v"));
tip = tipOf(0);
ok(/Nov w2/.test(tip.textContent), "↓ sort: biggest bucket first (w2 = 4 > 3)");
click(tw, td.getElementById("o"));
ok(tl.querySelector(".kb-tl-tip").hidden, "click outside hides the overlay");

// ── Material navigation.tracking vs app-state hashes ──
{
  const w = page("#v=b").window;
  const K = w.KBV.keepAppHash;
  ok(K({}, "http://kb.test/board.html#deep", "#v=b") === "http://kb.test/board.html#v=b", "tracker: heading anchor while #v=b -> app hash kept");
  ok(K({}, "http://kb.test/board.html", "#v=b") === "http://kb.test/board.html#v=b", "tracker: top of page (no hash) -> app hash kept");
  ok(K(null, "#v=n", "#v=b") === "#v=n", "our own write (state null) passes");
  ok(K({}, "#deep", "") === "#deep" && K({}, "#deep", "#deep2") === "#deep", "no app hash set -> tracker untouched (heading deep-links still work)");
  ok(K({}, "#__codelineno-1-4", "#v=b") === "#__codelineno-1-4", "Material code-line link passes");
  ok(K({ x: 1 }, undefined, "#v=b") === undefined && K(5, undefined, "#v=b") === undefined, "scroll-restore writes (no url) untouched");
  ok(K({}, "#deep", "#kbtoken=abc") === "#deep", "kbtoken hash ≠ app state");
  w.history.replaceState({}, "", "http://kb.test/board.html#deep");
  ok(w.location.hash === "#v=b", "patched history.replaceState: tracker write on a #v= page keeps #v=b");
  w.document.querySelector('.kb-sw[data-key="v"] button[data-p="a"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  ok(w.location.hash === "#v=a", "tab click still rewrites the app hash");
  w.eval(SRC);
  w.history.replaceState({}, "", "#deep");
  ok(w.location.hash === "#v=a", "loaded twice -> patched once, still keeps");
}

console.log("[📈 hostile names are not html]");
{
  const X = { title: 't" id="ttl" x="', metrics: [{ k: "n", l: "n<i id=m1>" }],
    stack: { k: "m", l: "by <b id=sl>M", keys: ["<img src=x onerror=1>", "opus"] }, agg: "sum", gran: ["d", "w"], dflt: "d",
    days: { "2026-11-02": { n: 2, m: { "<img src=x onerror=1>": 3, opus: 1 } } } };
  const xd = new jsdom.JSDOM(`<body><div class="kb-tl"><script type="application/json" class="kb-tl-data">${JSON.stringify(X).replace(/</g, "\\u003c")}</script></div></body>`,
    { runScripts: "outside-only", url: "http://kb.test/dash.html" });
  xd.window.eval(SRC); xd.window.KBV.init();
  const xw = xd.window, x = xw.document.querySelector(".kb-tl");
  click(xw, x.querySelector('.kb-tl-ctl [data-g="m"] [data-v="m"]'));
  x.querySelector('svg g[data-i="0"]').dispatchEvent(new xw.MouseEvent("mousemove", { bubbles: true }));
  ok(!x.querySelector("img, #m1, #sl, #ttl"), "series / metric / title strings with html -> no element built from them (legend · controls · tip · aria-label)");
  ok(/<img src=x onerror=1> 75%/.test(x.querySelector(".kb-tl-leg").textContent) && x.querySelector("svg").getAttribute("aria-label") === X.title,
     "... and shown as typed");
}

console.log(`\n${fail ? "❌" : "✔️"} ${pass} pass · ${fail} fail`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/* test_kb_js.mjs — jsdom smoke test of the generated site's client JS (site/assets/kb.js):
   the file://-safe search palette, key navigation, jump hints and recently-visited tracking.
   Also drives KBEdit from kb_edit.js (pure md-surgery helpers + the task-box click).

   Hermetic: loads the SOURCE assets next to this repo (site/assets) and an invented fixture
   KB (areas home / health / learn, projects pr/demo + pr/site). Builds nothing.
   Needs jsdom (pure JS, no browser binary):  npm i jsdom   (or NODE_PATH=<dir with jsdom>)
   Exit: 0 pass (or graceful skip if jsdom is absent) · 1 failure. */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { execSync } from "child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.resolve(here, "../site/assets");

// resolve jsdom: local node_modules · each NODE_PATH entry · global root
const require = createRequire(import.meta.url);
function loadJsdom() {
  try { return require("jsdom"); } catch (e) {}
  for (const p of (process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean)) {
    try { return require(path.join(p, "jsdom")); } catch (e) {}
  }
  try { return require(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "jsdom")); }
  catch (e) { return null; }
}
const jsdom = loadJsdom();
if (!jsdom) { console.log("SKIP: jsdom not installed (npm i jsdom)"); process.exit(0); }
const { JSDOM, VirtualConsole } = jsdom;
const kbJs = fs.readFileSync(`${ASSETS}/kb.js`, "utf8");
const editJs = fs.readFileSync(`${ASSETS}/kb_edit.js`, "utf8");

// ── invented fixture KB ───────────────────────────────────────────────────────
const NOW = Math.floor(Date.now() / 1000);
const page = (u, t, a, e, s, age) => ({ u, t, a, e, s, m: NOW - age * 3600 });
const IDX = [
  page("home/todo_home.html", "Home todo", "home", "🏠", "home/todo_home.md", 5),
  page("home/notes_home.html", "Home notes", "home", "🏠", "home/notes_home.md", 4),
  page("home/res_home.html", "Home resources", "home", "🏠", "home/res_home.md", 30),
  page("home/garden/index.html", "Garden", "home", "🏠", "", 2),
  page("home/garden/herbs.html", "Herbs", "home", "🏠", "home/garden/herbs.md", 1),
  page("health/todo_health.html", "Health todo", "health", "🩺", "health/todo_health.md", 50),
  page("health/notes_health.html", "Health notes", "health", "🩺", "health/notes_health.md", 60),
  page("learn/todo_learn.html", "Learn todo", "learn", "📚", "learn/todo_learn.md", 70),
  page("learn/shelf/index.html", "Shelf", "learn", "📚", "", 80),
  page("pr/demo/todo_demo.html", "Demo todo", "pr/demo", "🎬", "pr/demo/todo_demo.md", 90),
  page("pr/demo/notes_demo.html", "Demo notes", "pr/demo", "🎬", "pr/demo/notes_demo.md", 91),
  page("pr/demo/voice/primer.html", "Primer", "pr/demo", "🎬", "pr/demo/voice/primer.md", 92),
  page("pr/site/todo_site.html", "Site todo", "pr/site", "🌐", "pr/site/todo_site.md", 100),
  page("index.html", "Home", "", "🌲", "", 0),
];
const COMP = {
  home: { todo: "home/todo_home.html", notes: "home/notes_home.html", res: "home/res_home.html" },
  health: { todo: "health/todo_health.html", notes: "health/notes_health.html" },
  learn: { todo: "learn/todo_learn.html", home: "learn/shelf/index.html" },
  "pr/demo": { todo: "pr/demo/todo_demo.html", notes: "pr/demo/notes_demo.html" },
  "pr/site": { todo: "pr/site/todo_site.html" },
};
const AREAS = [
  { e: "🏠", pages: ["home/todo_home.html", "home/notes_home.html", "home/res_home.html", "home/garden/herbs.html"] },
  { e: "🩺", pages: ["health/todo_health.html", "health/notes_health.html"] },
  { e: "📚", pages: ["learn/todo_learn.html", "learn/shelf/index.html"] },
  { e: "🎬", pages: ["pr/demo/todo_demo.html", "pr/demo/notes_demo.html", "pr/demo/voice/primer.html"] },
  { e: "🌐", pages: ["pr/site/todo_site.html"] },
];
const code = (k, c, e, l, u) => ({ k, c, e, l, u });
const CODES = [
  code("home", "home", "🏠", "home stuff", "home/todo_home.html"),
  code("health", "health", "🩺", "body", "health/todo_health.html"),
  code("learn", "learn", "📚", "learning", "learn/todo_learn.html"),
  code("pr/demo", "demo", "🎬", "demo project", "pr/demo/todo_demo.html"),
  code("pr/site", "site", "🌐", "site project", "pr/site/todo_site.html"),
  code("m1", "m1", "📁", "extra one", "home/todo_home.html"),
  code("m2", "m2", "📁", "extra two", "health/todo_health.html"),
  code("x1", "x1", "📁", "extra", "home/todo_home.html"),
  code("x2", "x2", "📁", "extra", "home/todo_home.html"),
  code("x3", "x3", "📁", "extra", "home/todo_home.html"),
  code("x4", "x4", "📁", "extra", "home/todo_home.html"),
  code("x5", "x5", "📁", "extra", "home/todo_home.html"),
];
const NEW = [{ u: "learn/todo_learn.html" }, { u: "home/garden/herbs.html" }];
const FILTERS = [{ k: ["2", "m"], p: ["‼️", "🔥"], s: "", d: "committed or fire" }];
const idxJs = `window.KB_IDX=${JSON.stringify(IDX)};window.KB_COMPANIONS=${JSON.stringify(COMP)};` +
  `window.KB_AREAS=${JSON.stringify(AREAS)};window.KB_CODES=${JSON.stringify(CODES)};` +
  `window.KB_NEW=${JSON.stringify(NEW)};window.KB_FILTERS=${JSON.stringify(FILTERS)};`;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✔", m); } else { fail++; console.log("  ✗ FAIL", m); } };

function makeDom(url, cssHref, pre, body) {  // pre(w) runs before kb.js (seed storage …) · body = page html (default: recent host)
  // http origin so jsdom's localStorage works (file:// -> opaque origin -> throws; kb.js
  // guards that, but the test wants to read the store back). Prefix detection is
  // origin-agnostic: it reads the *relative* asset href.
  const html = `<!doctype html><html><head>
    <link rel="stylesheet" href="${cssHref}assets/kb.css"></head>
    <body>${body || '<div id="kb-recent"></div>'}</body></html>`;
  const vc = new VirtualConsole();              // swallow jsdom "not implemented" noise
  const dom = new JSDOM(html, { runScripts: "outside-only", url, pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.Element.prototype.scrollIntoView = () => {};
  w.eval(idxJs);
  if (pre) pre(w);
  w.eval(kbJs);
  // jsdom fires DOMContentLoaded on a later tick; in a real browser kb.js's
  // deferred init() (fab + recent) runs once DOM is ready — force it here.
  if (w.document.readyState === "loading")
    w.document.dispatchEvent(new w.Event("DOMContentLoaded", { bubbles: true }));
  return w;
}
const store = (w) => { try { return JSON.parse(w.localStorage.getItem("kb_recent") || "[]"); } catch (e) { return null; } };
const ORIGIN = "http://localhost/";
const NOTES = ORIGIN + "home/notes_home.html";
const AT = "@";                                 // date marks in md fixtures: AT + MMDD

// ── 1. homepage: search palette + recent + fab ────────────────────────────────
console.log("[homepage]");
const home = makeDom("http://localhost/index.html", "");
ok(Array.isArray(home.KB_IDX) && home.KB_IDX.length === IDX.length, `KB_IDX loaded (${home.KB_IDX.length})`);
ok(Object.keys(home.KB_COMPANIONS).length === 5, `companions loaded (${Object.keys(home.KB_COMPANIONS).length})`);
ok(home.document.querySelector("#kb-fab .kb-fab-main"), "speed-dial injected (1 main button)");
ok(home.document.querySelectorAll("#kb-fab .kb-fab-item").length >= 1, "dial has items (keys at least)");
const rec = store(home);
ok(rec && rec.some(x => x.u === "index.html"), "visit recorded in localStorage");

let ev = new home.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true });
home.document.dispatchEvent(ev);
ok(ev.defaultPrevented, "'/' key handled (preventDefault)");
ok(home.document.getElementById("kbp-overlay").classList.contains("open"), "palette opens on '/'");
ok([...home.document.querySelectorAll("#kbp-modes button")].every(b => (b.dataset.m === "rag") === b.hidden), "no server behind it -> the meaning-search chip is hidden, the other 4 show");

const input = home.document.getElementById("kbp-input");
input.value = "herbs"; input.dispatchEvent(new home.Event("input", { bubbles: true }));
let items = [...home.document.querySelectorAll("#kbp-results .kbp-item")];
ok(items.length > 0, `search 'herbs' -> matches (${items.length})`);
ok(items.some(li => /herbs/i.test(li.textContent)), "results contain 'herbs'");

input.value = "\u{1FA7A}"; input.dispatchEvent(new home.Event("input", { bubbles: true }));  // 🩺
ok(home.document.querySelectorAll("#kbp-results .kbp-item").length > 0, "emoji search '🩺' -> matches");

// arrow + enter selects (scrollIntoView stubbed)
let down = new home.KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true });
input.dispatchEvent(down);
ok(down.defaultPrevented, "ArrowDown handled in palette");

let esck = new home.KeyboardEvent("keydown", { key: "Escape", cancelable: true });
input.dispatchEvent(esck);
ok(!home.document.getElementById("kbp-overlay").classList.contains("open"), "Esc closes palette");

// ── 2. nested page: keyboard = navigation; companions = buttons ───────────────
console.log("\n[nav keys + companion buttons on home/]");
const hm = makeDom(NOTES, "../");
ok(Array.isArray(hm.KB_AREAS) && hm.KB_AREAS.some(g => g.pages.includes("home/notes_home.html")), "KB_AREAS has this page");
for (const [key, name] of [["ArrowRight", "next page"], ["ArrowLeft", "prev page"], ["]", "next area"],
                           ["[", "prev area"], ["n", "notes"], ["s", "res"], ["+", "zoom out"],
                           ["t", "todo view"], ["a", "all view"], ["e", "edit"], ["g", "home"], ["/", "search"]]) {
  const pov = hm.document.getElementById("kbp-overlay"); if (pov) pov.classList.remove("open"); // reset prior '/'
  let e = new hm.KeyboardEvent("keydown", { key, cancelable: true, bubbles: true });
  hm.document.dispatchEvent(e);
  ok(e.defaultPrevented, `'${key}' (${name}) handled`);
}
for (const [mod, d] of [[{ ctrlKey: true }, 5], [{ shiftKey: true }, -5]]) {     // ±5 files
  const w = makeDom(NOTES, "../");
  const pg = w.KB_AREAS.find(g => g.pages.includes("home/notes_home.html")).pages, n = pg.length;
  const want = pg[((pg.indexOf("home/notes_home.html") + d) % n + n) % n];
  const e = new w.KeyboardEvent("keydown", { key: d > 0 ? "ArrowRight" : "ArrowLeft", cancelable: true, bubbles: true, ...mod });
  w.document.dispatchEvent(e);
  ok(e.defaultPrevented && store(w)[0] && store(w)[0].u === want, `${mod.ctrlKey ? "^->" : "⇧<-"} ${d > 0 ? "+" : ""}${d} files (${want}, n=${n})`);
}
{ // 📋 inline code tap = copy
  const w = makeDom(NOTES, "../", (w) => {
    w.document.body.insertAdjacentHTML("beforeend", '<article class="md-typeset"><p>run <code id="c1">mksite --edit-token</code> · <a href="#"><code id="c2">x</code></a></p><pre><code id="c3">blk</code></pre></article>');
  });
  let got = []; w.document.execCommand = (cmd) => { if (cmd === "copy") got.push(w.getSelection ? "x" : ""); return true; };
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: (t) => { got.push(t); return Promise.resolve(); } }, configurable: true });
  w.document.getElementById("c1").click(); w.document.getElementById("c2").click(); w.document.getElementById("c3").click();
  ok(got.length === 1 && got[0] === "mksite --edit-token", `tap inline code -> copied · link code + block code not (${JSON.stringify(got)})`);
}
const dialText = (w) => [...w.document.querySelectorAll("#kb-fab .kb-fab-item")].map(b => b.textContent);
const tbtns = dialText(makeDom(NOTES, "../"));
ok(tbtns.some(t => /todo/.test(t)) && tbtns.some(t => /res/.test(t)), "todo + res companions in the dial on home/");
ok(!makeDom("http://localhost/health/todo_health.html", "../").document.querySelector("#kb-fab").textContent.match(/📌/),
   "no res button where the area has no res file (health)");
const probe = hm.document.createElement("input");
hm.document.body.appendChild(probe);
let typed = new hm.KeyboardEvent("keydown", { key: "n", cancelable: true, bubbles: true });
Object.defineProperty(typed, "target", { value: probe });
hm.document.dispatchEvent(typed);
ok(!typed.defaultPrevented, "nav suppressed while typing in a field");
// a ticked checkbox keeps focus: every page key was swallowed as "typing"
{
  const w = makeDom("http://localhost/health/todo_health.html", "../");
  const box = w.document.createElement("input"); box.type = "checkbox"; w.document.body.appendChild(box);
  const k = new w.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true });
  Object.defineProperty(k, "target", { value: box });
  w.document.dispatchEvent(k);
  const pov = w.document.getElementById("kbp-overlay");
  ok(k.defaultPrevented && pov && pov.classList.contains("open"), "focus on a checkbox (just ticked) is not typing: `/` still opens the palette");
  // ... and Esc closes the palette wherever focus went (was: only on its input)
  const e2 = new w.KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
  Object.defineProperty(e2, "target", { value: w.document.body });
  w.document.dispatchEvent(e2);
  ok(!pov.classList.contains("open"), "palette: Esc with focus outside the input -> closed");
  const txt = w.document.createElement("input"); txt.type = "text"; w.document.body.appendChild(txt);
  const k2 = new w.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true });
  Object.defineProperty(k2, "target", { value: txt });
  w.document.dispatchEvent(k2);
  ok(!k2.defaultPrevented && !pov.classList.contains("open"), "a text input still counts as typing");
}
// a malformed % in the hash threw URIError: init() died half-wired (no button, no search)
for (const bad of ["#100%", "#%E0%A4%A"]) {
  let threw = null, w = null;
  try { w = makeDom("http://localhost/health/todo_health.html" + bad, "../"); } catch (e) { threw = e; }
  ok(!threw && w && w.document.querySelector("#kb-fab"), `hash ${bad} -> init survives (button wired)`);
}

// ── 3. help (h / k, dismiss-on-any-key) · edit · home controls ────────────────
console.log("\n[help · dismiss · edit]");
const fresh = makeDom("http://localhost/index.html", "");
// THE bug: after closing search, focus must leave the (hidden) input or keys go dead
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true }));
const fi = fresh.document.getElementById("kbp-input");
fi.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
ok(fresh.document.activeElement !== fi, "search input blurred on close (keys stay live)");

// ? = find in all files · help = h / k; ANY key dismisses it
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "?", cancelable: true, bubbles: true }));
ok(fresh.document.getElementById("kbp-overlay").classList.contains("open") &&
   fresh.document.querySelector("#kbp-modes button.on").dataset.m === "text", "'?' opens find in all files (text)");
{ // `?` + a file name finds the file first, not just content lines
  const fi2 = fresh.document.getElementById("kbp-input");
  fi2.value = "notes_home"; fi2.dispatchEvent(new fresh.Event("input", { bubbles: true }));
  await new Promise(r => setTimeout(r, 600));                    // text mode = 160 ms debounce + grep
  const first = fresh.document.querySelector("#kbp-results .kbp-item");
  ok(first && /home\/notes_home/.test(first.textContent), `? + a file name -> that file = first row (${first && first.textContent.slice(0, 40)})`);
  fi2.value = ""; fi2.dispatchEvent(new fresh.Event("input", { bubbles: true }));
}
fi.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
ok(!fresh.document.getElementById("kbh-overlay"), "'?' no longer opens help");
for (const [o, m, what] of [[{ key: "/", ctrlKey: true }, "page", "^/ -> this file"], [{ key: "?", ctrlKey: true, shiftKey: true }, "area", "^? -> this dir"],
                            [{ key: "Dead", code: "Slash", ctrlKey: true, shiftKey: true }, "area", "^⇧ Slash key (layout fallback) -> this dir"]]) {
  const ev = new fresh.KeyboardEvent("keydown", Object.assign({ cancelable: true, bubbles: true }, o));
  fresh.document.dispatchEvent(ev);
  ok(ev.defaultPrevented && fresh.document.querySelector("#kbp-modes button.on").dataset.m === m, what);
  fi.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
}
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "h", cancelable: true, bubbles: true }));
let hov = fresh.document.getElementById("kbh-overlay");
ok(hov && hov.classList.contains("open"), "'h' opens help");
ok(/\^\/[\s\S]*this file/.test(hov.textContent) && /\^\?[\s\S]*this dir/.test(hov.textContent) && /zen/.test(hov.textContent) && /editor_url/.test(hov.textContent)
   && /e\s+E/.test(hov.textContent) && /double-tap/.test(hov.textContent),
   "help = key overview incl ^/ ^? · z zen · e E editor · in-place edit row");
ok(!/subl|scrap|week|expanded|meaning/.test(hov.textContent), "help has no private-setup rows");
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "x", cancelable: true, bubbles: true }));
ok(!hov.classList.contains("open"), "any key dismisses the help popup");
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "h", cancelable: true, bubbles: true }));
ok(hov.classList.contains("open"), "'h' opens help too");
ok(/keys/i.test(hov.textContent) && /next/i.test(hov.textContent), "help lists the shortcuts");
ok(/committed or fire/.test(hov.textContent) && /filter keys/.test(hov.textContent), "help lists the configured filters");
{ // tab bands + the lit tab: the overview tab (📊) counts as "here" on its own pages
  const tabs = '<ul class="md-tabs__list"><li class="md-tabs__item"><a class="md-tabs__link" href="board.html">📊</a></li>' +
    '<li class="md-tabs__item"><a class="md-tabs__link" href="home/todo_home.html">🏠</a></li><li class="md-tabs__item"><a class="md-tabs__link" href="pr/demo/todo_demo.html">🎬</a></li></ul>';
  const at = (url, pfx, b) => makeDom("http://localhost/" + url, pfx, (w) => { w.KB_META = { label: "📊", pages: ["board.html", "home/week.html"] }; }, b);
  const lit = (w) => [...w.document.querySelectorAll(".kb-tab-active")].map((a) => a.textContent).join();
  const b1 = at("board.html", "", tabs);
  ok([...b1.document.querySelectorAll(".md-tabs__item")].map((l) => l.className.split(" ")[1]).join() === "kb-tab-meta,kb-tab-area,kb-tab-pr", "tab bands: overview · areas · projects");
  const up = tabs.replace(/href="/g, 'href="../');
  ok(lit(b1) === "📊" && lit(at("home/week.html", "../", up)) === "📊" && lit(at("home/todo_home.html", "../", up)) === "🏠", "the overview tab is lit on its own pages (also one inside an area folder), the area's tab on the rest");
}
{ // a plugin's own keys
  const p = makeDom(NOTES, "../", (w) => { w.KBKIT = { inboxes: ["scrap", "two"] }; });
  const hit = (k) => { const e = new p.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true }); p.document.dispatchEvent(e); return e.defaultPrevented; };
  const got = [];
  hit("h"); hit("Escape");                                       // help was built before the key came
  ok(p.KB.addKey("w", "open my week <page>", () => got.push("w")) === true && hit("w") && got.join() === "w", "KB.addKey: the key runs the plugin's function");
  ok(p.KB.addKey("t", "x", () => got.push("t")) === false && p.KB.addKey("w", "x", () => {}) === false && p.KB.addKey("ab", "x", () => {}) === false
     && p.KB.addKey("y", "x") === false, "... a key of the kit, a taken one, two characters, no function = refused");
  ok(p.KB.addKey("m", "mine", () => got.push("m")) && hit("m") && got.join() === "w,m", "... a filter key gives way to it");
  hit("h");
  const t = p.document.getElementById("kbh-overlay");
  ok(/yours/.test(t.textContent) && /open my week <page>/.test(t.textContent) && t.querySelector('kbd[data-k="w"]') && !t.querySelector("page")
     && [...t.querySelectorAll('kbd[data-k="m"]')].length === 1, "... listed in the help (text, not html), the shadowed filter key is not listed twice");
  hit("Escape");
  const ta = p.document.createElement("textarea"); p.document.body.appendChild(ta); ta.focus();
  ta.dispatchEvent(new p.KeyboardEvent("keydown", { key: "w", cancelable: true, bubbles: true }));
  ok(got.join() === "w,m", "... silent while you type");
  ok(p.KB.SCRAPS.join() === "scrap,two" && fresh.KB.SCRAPS.join() === "inbox", "capture inboxes come from the config, default = inbox");
}
// rows are a tap menu (phone has no keyboard): kbd carries the real key · swipe row flips per device
ok(hov.querySelector('kbd[data-k="ArrowLeft"]') && hov.querySelector('kbd[data-k=","]') === null, "help kbds carry the key they fire (<- = ArrowLeft)");
const sw = hov.querySelector('tr[data-act="swipe"]'), sw0 = sw.textContent;
sw.dispatchEvent(new fresh.MouseEvent("click", { bubbles: true }));
ok(fresh.localStorage.getItem("kb_swipe_flip") === "1" && sw.textContent !== sw0 && hov.classList.contains("open"),
   "tap swipe row -> direction flipped + remembered, help stays open");
sw.dispatchEvent(new fresh.MouseEvent("click", { bubbles: true }));
ok(fresh.localStorage.getItem("kb_swipe_flip") === "0", "… tap again -> back");
hov.dispatchEvent(new fresh.MouseEvent("click", { bubbles: true }));
ok(!hov.classList.contains("open"), "tap backdrop -> help closes");

// home has no area -> no companion buttons, keeps search
const hbtns = dialText(fresh).join(" ");
ok(!/✅|📝/.test(hbtns), "home shows no companion buttons (no area)");

// palette: a jump code (`home`) is pinned on top
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true }));
fi.value = "home"; fi.dispatchEvent(new fresh.Event("input", { bubbles: true }));
let top = fresh.document.querySelector("#kbp-results .kbp-item");
ok(top && top.classList.contains("kbp-code") && /^home/.test(top.querySelector(".kbp-title").textContent), "code 'home' pinned first in palette");
fi.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "Escape", cancelable: true }));

// ; jump box lists the codes
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: ";", cancelable: true, bubbles: true }));
let hb0 = fresh.document.getElementById("kb-hintbox");
ok(hb0 && hb0.classList.contains("open") && [...hb0.querySelectorAll(".kbj-item kbd")].some(k => k.textContent === "health"), "';' opens jump box with codes");
fresh.document.dispatchEvent(new fresh.KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true }));
ok(!hb0.classList.contains("open"), "esc closes jump box");

// edit without editor_url: no iframe, a toast says how to set it up
{
  const te0 = makeDom(NOTES, "../");
  te0.document.dispatchEvent(new te0.KeyboardEvent("keydown", { key: "e", cancelable: true, bubbles: true }));
  ok(/editor_url/.test(te0.document.getElementById("kb-toast")?.textContent || ""), "e without editor_url -> toast names editor_url");
  ok(!te0.document.querySelector(".kb-hsubl"), "no editor button in the header without editor_url");
  ok(!dialText(te0).some(t => /editor/.test(t)), "no editor item in the dial without editor_url");
}

// ── 4. companions toggle back · recent top-5 · breadcrumb · palette modes ─────
console.log("\n[toggle-back · recent · crumbs · modes · editor keys]");
{
  // jsdom can't navigate -> assert the toggle via its sessionStorage trail
  const press = (w, key) => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key, cancelable: true, bubbles: true }));
  const a = makeDom(ORIGIN + "home/garden/herbs.html", "../../");
  press(a, "n");
  ok(JSON.parse(a.sessionStorage.getItem("kb_back_notes")) === "home/garden/herbs.html", "n on a home page -> notes, remembers where from");
  const b = makeDom(NOTES, "../", (w) => w.sessionStorage.setItem("kb_back_notes", '"home/garden/herbs.html"'));
  ok(dialText(b).some(t => /↩/.test(t) && /back/.test(t)), "on notes the dial's notes button turns into ↩ back");
  press(b, "n");
  ok(b.sessionStorage.getItem("kb_back_notes") === "null" && !/already on/.test(b.document.getElementById("kb-toast")?.textContent || ""),
     "n on the notes page -> toggles back (trail consumed)");

  // recent: >5 visits -> 5 rows + "+N more" disclosure
  const r = makeDom("http://localhost/index.html", "");
  r.localStorage.setItem("kb_recent", JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ u: `home/p${i}.html`, t: `page ${i}`, ts: Date.now() - i * 3600e3 }))));
  const host = r.document.getElementById("kb-recent");
  const ps = new r.Event("pageshow"); Object.defineProperty(ps, "persisted", { value: true });
  r.dispatchEvent(ps);                          // = back/forward restore -> re-render recent
  const cols = host.querySelectorAll(".kbr-cols > .kbr-col");
  ok(cols.length === 2 && /recent/.test(cols[0].textContent) && /new/.test(cols[1].textContent), "home: recent and new side by side");
  ok(cols[0].querySelectorAll(":scope > .kbr-list .kbr-row").length === 5, "recent shows top 5");
  ok(/\+4 more/.test(cols[0].querySelector("details.kbr-more summary")?.textContent || ""), "rest behind '+4 more'");
  ok(/🏠/.test(host.querySelector(".kbr-row").textContent), "recent row carries the area emoji");
  ok(/· 1h/.test(cols[0].querySelectorAll(".kbr-row")[1].textContent), "recent age = real (1h), not 1m for all");
  const nw = r.KB_NEW.filter(x => r.KB_IDX.some(e => e.u === x.u));
  const nrow = cols[1].querySelector(".kbr-row"), nsrc = nw[0] && r.KB_IDX.find(e => e.u === nw[0].u).s;
  ok(nw.length && nrow && nrow.getAttribute("href") === nw[0].u, `new: newest add first (${nw[0] && nw[0].u})`);
  ok(nrow && nsrc && nrow.querySelector(".kbr-t").textContent.endsWith(nsrc.split("/").pop().replace(/\.md$/, "")) &&
     !/\]\(/.test(nrow.querySelector(".kbr-t").textContent), "new row = filename (no raw-md H1)");
  ok(!host.querySelector(".kbr-pins, .kbr-pin"), "no pinned shortcut row");

  // breadcrumb: header title gets 🌲 › 🏠 home › garden › page
  const withEditor = (w) => { w.KBKIT = { editor_url: "vscode://file{path}:{line}" }; w.KB_GO = "/srv/kb"; };
  const c2 = (() => {   // crumbs() runs at init -> need the header present before kb.js runs
    const html = `<!doctype html><html><head><link rel="stylesheet" href="../../assets/kb.css"></head><body>
      <header class="md-header"><div class="md-header__inner"><div class="md-header__title"></div><form class="md-header__option"></form></div></header>
      <article class="md-content__inner md-typeset"><h1>Herbs</h1><p>water twice a week</p><ul><li>prune in spring</li></ul></article></body></html>`;
    const dom = new JSDOM(html, { runScripts: "outside-only", url: ORIGIN + "home/garden/herbs.html", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
    dom.window.Element.prototype.scrollIntoView = () => {};
    dom.window.eval(idxJs); withEditor(dom.window); dom.window.eval(kbJs);
    if (dom.window.document.readyState === "loading")
      dom.window.document.dispatchEvent(new dom.window.Event("DOMContentLoaded", { bubbles: true }));
    return dom.window;
  })();
  const cr = c2.document.querySelector(".kb-crumbs");
  ok(cr && cr.querySelector(".kb-cr-home")?.getAttribute("href") === "../../index.html", "crumb 🌲 -> home");
  const area = cr && cr.querySelector(".kb-cr-area");
  ok(area && /🏠/.test(area.textContent) && /todo_home\.html$/.test(area.getAttribute("href")), "crumb 🏠 home -> area todo");
  ok(cr && cr.querySelector(".kb-cr-dir")?.textContent === "garden", "crumb shows the sub-dir (garden)");
  ok(c2.document.querySelector(".kb-hsearch"), "🔍 button in the header");
  // 🧘 zen: header button + z · class + session-sticky · esc out (no Fullscreen API in jsdom = class only)
  const zb = c2.document.querySelector(".kb-hzen"), root = c2.document.documentElement;
  ok(zb, "🧘 zen button in the header");
  zb.dispatchEvent(new c2.MouseEvent("click", { bubbles: true }));
  ok(root.classList.contains("kb-zen") && c2.sessionStorage.getItem("kb_zen") === "true", "button -> zen on (sticky for the session)");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true }));
  ok(!root.classList.contains("kb-zen"), "esc -> zen off");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "z", cancelable: true, bubbles: true }));
  ok(root.classList.contains("kb-zen"), "z -> zen on");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "z", cancelable: true, bubbles: true }));
  ok(!root.classList.contains("kb-zen") && c2.sessionStorage.getItem("kb_zen") === "false", "z again -> off");
  // ✎ external editor (editor_url set): E -> vscode://file/srv/kb/<src>:<line> through a hidden iframe
  const ifr = [];
  const oAppend = c2.document.body.appendChild.bind(c2.document.body);
  c2.document.body.appendChild = (el) => { if (el.tagName === "IFRAME") ifr.push(el.src); return oAppend(el); };
  ok(c2.document.querySelector(".kb-hsubl"), "✎ editor button in the header (editor_url set, desktop)");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "E", cancelable: true, bubbles: true }));
  const ent = c2.KB_IDX.find(e => e.u === "home/garden/herbs.html");
  ok(ent && ifr.length === 1 && ifr[0].startsWith("vscode://file/srv/kb/" + "home/garden/herbs.md:"),
     `E -> editor_url template filled (${ifr[0] || "none"})`);
  ok(/herbs\.md/.test(c2.document.getElementById("kb-toast")?.textContent || ""), "E -> toast names the file");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "e", cancelable: true, bubbles: true }));
  ok(ifr.length === 2 && ifr[1] === ifr[0], "e = same editor url as E");
  ok(!c2.document.querySelector(".kbe-overlay.open, #kbe-overlay.open"), "e is not the in-place editor");
  ok(!c2.document.querySelector(".kb-rebuild"), "no rebuild button in the left pane (stays in the dial)");

  // palette modes: Tab cycles name -> text -> area -> page; page mode finds lines on this page
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "*", cancelable: true, bubbles: true }));
  const pi = c2.document.getElementById("kbp-input");
  ok(c2.document.querySelector("#kbp-modes .on")?.dataset.m === "page", "'*' opens find-on-page mode");
  pi.value = "prune"; pi.dispatchEvent(new c2.Event("input", { bubbles: true }));
  ok(c2.document.querySelectorAll("#kbp-results .kbp-item").length === 1, "page mode: 'prune' -> the 1 li");
  pi.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
  ok(c2.document.querySelector("mark.kb-hl")?.textContent.toLowerCase() === "prune", "pick -> hit highlighted on the page");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true }));
  ok(!c2.document.querySelector("mark.kb-hl"), "esc clears the highlight");
  c2.document.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true }));
  pi.dispatchEvent(new c2.KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
  ok(c2.document.querySelector("#kbp-modes .on")?.dataset.m === "text", "Tab: names -> text");
  pi.value = "garden"; c2.document.querySelector("#kbp-modes button[data-m=name]").click();
  pi.dispatchEvent(new c2.Event("input", { bubbles: true }));
  const dRow = [...c2.document.querySelectorAll("#kbp-results .kbp-item")].find(li => li.querySelector(".kbp-fn")?.textContent === "garden/");
  ok(dRow && dRow.querySelector(".kbp-dir bdi")?.textContent === "home/", "names mode lists dirs: home/ dim + garden/ bold");
  ok(dRow && !dRow.querySelector(".kbp-title"), "dir row: no title, just the name");
  ok(![...c2.document.querySelectorAll("#kbp-results .kbp-item")].some(li => li.querySelector(".kbp-file") && li.querySelector(".kbp-title")), "name hits: no heading beside a file");
  ok(c2.document.querySelector("#kbp-results .kbp-fn mark"), "match lit in the filename");
  ok(/^\d+ hits?/.test(c2.document.getElementById("kbp-count")?.textContent || ""), "hit count shown");
  pi.value = "todo_home.md"; pi.dispatchEvent(new c2.Event("input", { bubbles: true }));
  const f1 = c2.document.querySelector("#kbp-results .kbp-item .kbp-file");
  ok(f1 && /todo_home$/.test(f1.textContent), "`todo_home.md` -> that file first (.md suffix = name)");
  pi.value = "zzqq.md"; pi.dispatchEvent(new c2.Event("input", { bubbles: true }));
  ok(c2.document.getElementById("kbp-count")?.textContent === "0 hits", "no file -> 0 hits");
}

// ── 5. kb_edit.js: md-aware Enter (continue / end a bullet) ───────────────────
{
  const w = makeDom(NOTES, "../");
  w.eval(editJs);
  ok(w.KBEdit && typeof w.KBEdit.open === "function", "kb_edit.js exposes KBEdit");
  const ta = w.document.createElement("textarea"); w.document.body.appendChild(ta);
  const enter = () => { const e = new w.KeyboardEvent("keydown", { key: "Enter", cancelable: true }); w.KBEdit._mdKeys(ta, e); return e.defaultPrevented; };
  ta.value = "    - foo"; ta.selectionStart = ta.selectionEnd = ta.value.length;
  ok(enter() && ta.value === "    - foo\n    - ", "Enter on a bullet -> new bullet, same indent");
  ok(enter() && ta.value === "    - foo\n", "Enter on an empty bullet -> ends the list");
  ta.value = "2. two"; ta.selectionStart = ta.selectionEnd = ta.value.length;
  ok(enter() && ta.value.endsWith("\n3. "), "numbered list counts up");
  ok(w.KBEdit._lineOf("# a\n## Herb notes\n- x", "Herb notes") === 1, "cursor lands on the line you were reading");
  // 💬 comment anywhere
  const CM = w.KBEdit._md, mm = ("0" + (new Date().getMonth() + 1)).slice(-2) + ("0" + new Date().getDate()).slice(-2);
  let CL = CM.commentAt(["- a", "    - sub", "- b"], 0, true, "hm\nok");
  ok(CL.join("|") === `- a|    - sub|    - 💬 @${mm} hm ok|- b`, "💬 bullet -> sub-bullet after its block, 1 line");
  CL = CM.commentAt(["## H", "para one", "still para", "", "## next"], 1, false, "x");
  ok(CL.join("|") === `## H|para one|still para||> 💬 @${mm} x||## next`, "💬 paragraph -> quote after the paragraph, blank lines kept");
  CL = CM.commentAt(["## H", "text"], 0, false, "y");
  ok(CL.join("|") === `## H||> 💬 @${mm} y||text`, "💬 heading -> quote right under it");
  CL = CM.tickAt(["- 🔁 **stretch** · 1 w⁻¹", "  - ✔️ 1110", "- next"], 0, "1122");
  ok(CL.join("|") === "- 🔁 **stretch** · 1 w⁻¹|  - ✔️ 1110|    - ✔️ 1122|- next", "✔️ habit log a day -> `- ✔️ MMDD` sub-line after the habit block");
  const pe = w.document.createElement("p"); pe.textContent = "unique para text here";
  ok(CM.blockLine(["# t", "unique para text here", "other"], pe) === 1 && CM.blockLine(["unique para text here", "unique para text here"], pe) === -1,
     "💬 block -> md line: unique match only (ambiguous -> -1 = editor)");

  // md toolbar (8 buttons) — line ops + wrap + move
  const T = w.KBEdit._tools;
  ok(T.n === 8, "toolbar has 8 buttons");
  ok(T.bullet("  foo") === "  - foo" && T.bullet("  - foo") === "  foo" && T.bullet("- [ ] x") === "- x", "• toggles a bullet, keeps indent, drops a checkbox");
  ok(T.check("x") === "- [ ] x" && T.check("- [ ] x") === "- [x] x" && T.check("- [x] x") === "- x", "☐ cycles ☐ -> ☑ -> plain bullet");
  ok(T.head("t") === "# t" && T.head("## t") === "### t" && T.head("### t") === "t", "H cycles # -> ## -> ### -> off");
  ta.value = "a word b"; ta.selectionStart = 2; ta.selectionEnd = 6; T.wrap(ta, "**");
  ok(ta.value === "a **word** b", "B wraps the selection");
  T.wrap(ta, "**"); ok(ta.value === "a word b", "B again unwraps");
  ta.value = "one\ntwo\nthree"; ta.selectionStart = ta.selectionEnd = 5; T.move(ta, -1);
  ok(ta.value === "two\none\nthree" && ta.selectionStart === 1, "↑ moves the line up, caret follows");
  T.move(ta, 1); T.move(ta, 1);
  ok(ta.value === "one\nthree\ntwo", "↓ moves it down past the neighbour");

  // bullet ops (long-press move · drag) — pure md surgery, keyed by {rendered text, section}
  const M = w.KBEdit._md;
  const src = ["## ⏳", "- **fix** the [fence](fence.md) gate", "    - sub a", "- other", "", "## 🔵", "- other", "- tail", "", "## ✔️", "_hist_", ""];
  const L = () => src.slice();
  ok(M.findBullet(L(), { want: "fix the fence gate", sec: "⏳" }) === 1, "find: rendered text matches md with ** + link stripped");
  ok(M.findBullet(L(), { want: "other", sec: "🔵" }) === 6, "find: same text in 2 sections -> section decides");
  ok(M.findBullet(L(), { want: "other", sec: "" }) === -1, "find: ambiguous without section -> -1 (editor fallback, no guess)");
  let l = L(), blk = M.cut(l, 1);
  ok(blk.join("|") === "- **fix** the [fence](fence.md) gate|    - sub a" && l[1] === "- other", "cut takes the kids along");
  ok(M.intoSection(l, blk, "✔️", false).join("\n").endsWith("## ✔️\n_hist_\n- **fix** the [fence](fence.md) gate\n    - sub a\n"),
     "-> section: appended at its end, kids kept");
  l = L(); blk = M.cut(l, 1);
  const top = M.intoSection(l, blk, "🔵", true);
  ok(top.indexOf("## 🔵") + 1 === top.indexOf("- **fix** the [fence](fence.md) gate"), "drop on heading -> top of the section");
  l = L(); blk = M.cut(l, 7);
  ok(M.afterBullet(l, blk, { want: "fix the fence gate", sec: "⏳" }).slice(1, 4).join("|") === "- **fix** the [fence](fence.md) gate|    - sub a|- tail",
     "drop on a bullet -> after its block, same depth");
  l = ["- a", "    - deep", "- b"]; blk = M.cut(l, 1);
  ok(blk[0] === "- deep" && M.afterBullet(l, blk, { want: "b", sec: "" }).join("|") === "- a|- b|- deep", "deep bullet re-indented to the target's depth");

  // ☐ toggle — pure line surgery + exact ns -> s
  const K = w.KBEdit._task;
  ok(K.set("    - [ ] 🤖 test green", true) === "    - [x] 🤖 test green" && K.set("- [X] a [ ] b", false) === "- [ ] a [ ] b",
     "☐ set: only the leading box flips, indent + text kept");
  ok(K.set("- plain", true) === null && K.set("[ ] no bullet", true) === null && K.set("1. [ ] n", true) === "1. [x] n",
     "☐ set: non-task line -> null (editor fallback) · numbered ok");
  ok(K.secs("1763650000999999999") === "1763650000" && K.secs("") === "0", "mtime ns -> s by string cut (no float round-up)");
  ok(M.findBullet(["## 👀", "- [ ] 🙋 look", "- [x] 🤖 ran"], { want: "🤖 ran", sec: "👀" }) === 2, "find: rendered task text matches the `- [x]` line");
  // same-text boxes (`- [ ] 🙋 pick` per item) + stacked `1. - [ ]`
  const ASK = ["## 👀", "- **A**", "  - [ ] 🙋 pick", "- **B**", "  - [ ] 🙋 pick", "- **C**", "  - [ ] 🙋 pick"];
  ok(M.findBullet(ASK, { want: "🙋 pick", sec: "👀", nth: 1, cnt: 3 }) === 4 && M.findBullet(ASK, { want: "🙋 pick", sec: "👀", nth: 2, cnt: 3 }) === 6,
     "find: same text x3 -> box number n on the page = line number n in the md");
  ok(M.findBullet(ASK, { want: "🙋 pick", sec: "👀", nth: 0, cnt: 2 }) === -1 && M.findBullet(ASK, { want: "🙋 pick", sec: "👀" }) === -1,
     "find: page and md count differ (or no count) -> still -1, never a guess");
  ok(M.findBullet(["## qa", "1. - [ ] **Gestures (2 min):** open it", "2. - [ ] **Book:** read"], { want: "Gestures (2 min): open it", sec: "qa" }) === 1,
     "find: stacked `1. - [ ]` line matches rendered task text");
  ok(K.set("1. - [ ] **x** y", true) === "1. - [x] **x** y" && K.set("  2. - [x] z", false) === "  2. - [ ] z", "☐ set: stacked `1. - [ ]` flips");
  // line link = text fragment: skip lead moji -> <=5 word tokens -> stop at the first non-word · `-` -> %2D
  const LU = w.KBEdit._lineUrl, PG = "http://localhost/pr/demo/todo_demo.html";
  ok(LU(PG + "#old", "🙋 desk tick") === PG + "#:~:text=desk%20tick", "🔗 lead moji skipped · old #hash dropped");
  ok(LU(PG, "fix fence-gate für Müller now and more") === PG + "#:~:text=fix%20fence%2Dgate%20f%C3%BCr%20M%C3%BCller%20now",
     "🔗 <=5 words · `-` escaped (fragment syntax) · umlauts = word chars");
  ok(LU(PG, "über -> später") === PG + "#:~:text=%C3%BCber", "🔗 stops at the first non-word token (->)");
  ok(LU(PG, "🏗️ 🙋 ⏳") === PG && LU(PG, "") === PG, "🔗 no word -> plain page url, no empty fragment");
  // link menu: link url -> root-rel KB page (edit the target) · outside the KB = ""
  const LR = w.KBEdit._linkRel, RT = "http://localhost:8020/";
  ok(LR(RT + "home/notes_home.html#x", RT) === "home/notes_home.html" && LR("http://localhost:8020/pr/demo/", RT) === "pr/demo/index.html",
     "🔗 link rel: #hash dropped · dir -> index.html");
  ok(LR("https://example.org/a.html", RT) === "" && LR("http://localhost:8020/x.png", RT) === "" && LR("file:///var/x/site/pr/a%20b.html", "file:///var/x/site/") === "pr/a b.html",
     "🔗 link rel: other host / non-page = \"\" · file:// + %20 decoded");
  ok(LR("http://localhost:8020/other/a.html", "http://localhost:8020/site/") === "", "🔗 link rel: outside the site root = \"\"");
  const HT = w.KBEdit._habitTick;
  ok(HT(["## ⏳", "- 🔁 **stretch** · 4 w⁻¹", "  - ✔️ 1118 1119", "- x"], "stretch", "1120").join("|") === "## ⏳|- 🔁 **stretch** · 4 w⁻¹|  - ✔️ 1118 1119 1120|- x",
     "🔁 tick: same month -> appended to the ✔️ line");
  ok(HT(["- 🔁 **stretch**", "  - ✔️ 1030", "- x"], "stretch", "1101").join("|") === "- 🔁 **stretch**|  - ✔️ 1030|  - ✔️ 1101|- x", "🔁 tick: new month -> new ✔️ line");
  ok(HT(["- 🔁 **read** · x", "  - note", "- y"], "read", "1120").join("|") === "- 🔁 **read** · x|  - note|  - ✔️ 1120|- y", "🔁 tick: no ✔️ yet -> after the block");
  ok(HT(["- 🔁 **stretch**", "  - ✔️ 1120"], "stretch", "1120") === "dup" && HT(["- x"], "stretch", "1120") === "nokey", "🔁 tick: dup · unknown key");
  // a note goes under THE picked line, nothing else moves
  const nl = K.note(["## 👀", "- item", "    - [ ] 🙋 look", "    - [x] 🤖 ran", "- next", ""], 2, "too slow");
  ok(nl.join("|") === "## 👀|- item|    - [ ] 🙋 look|        - 💬 too slow|    - [x] 🤖 ran|- next|", "💬 note -> nested under THAT box only (not after its siblings)");
  ok(K.note(["- [ ] 🙋 solo", "- b"], 0, "x").join("|") === "- [ ] 🙋 solo|    - 💬 x|- b", "💬 top-level line -> note nested under it");
  ok(K.note(["- a", "    - kid", "- b"], 0, "x").join("|") === "- a|    - 💬 x|    - kid|- b", "💬 line with kids -> note = its first child (right under the text)");
  ok(K.note(["- long", "  wrapped tail", "- b"], 0, "x").join("|") === "- long|  wrapped tail|    - 💬 x|- b", "💬 skips a wrapped continuation line");
  const B = () => ["## ⏳", "- w", "", "## 👀", "- **it**", "    - [x] 🤖 test", "    - [x] 🙋 ok", "- other", "    - [ ] 🙋 no", "", "## ✔️", "- " + AT + "1101 old", "", "## 💭", "- idea"];
  let dl = B();
  ok(K.done(dl, 6, "1120") && dl.join("|") === `## ⏳|- w||## 👀|- other|    - [ ] 🙋 no||## ✔️|- ${AT}1120 **it**|    - [x] 🤖 test|    - [x] 🙋 ok|- ${AT}1101 old||## 💭|- idea`,
     "last box ticked -> item -> top of ## ✔️ (dated, boxes kept)");
  dl = B(); ok(!K.done(dl, 8, "1120") && dl.join("|") === B().join("|"), "open box left -> item stays");
  dl = ["## ⏳", "- x", "    - [x] 🙋 a"]; ok(!K.done(dl, 2, "1120"), "not in ## 👀 -> no move");
  dl = ["## 👀", "- it", "    - [x] 🙋 a", "## 💭", "- i"]; K.done(dl, 2, "1120");
  ok(dl.join("|") === `## 👀|## ✔️|- ${AT}1120 it|    - [x] 🙋 a||## 💭|- i`, "no ## ✔️ -> made before ## 💭");
}

// ── 5b. ☐ click -> src -> save (fake fetch) · stale page -> refuse ────────────
console.log("\n[☐ toggle]");
{
  const md = "## 👀\n- [ ] 🙋 look at it\n- [x] 🤖 ran\n";
  const run = async (srcM, entM) => {
    const calls = [];
    const w = makeDom(NOTES, "../", (w) => {
      w.document.body.insertAdjacentHTML("beforeend", '<article class="md-content__inner md-typeset"><h2>👀</h2><ul class="task-list">' +
        '<li class="task-list-item"><label class="task-list-control"><input type="checkbox" disabled><span class="task-list-indicator"></span></label> 🙋 look at it</li>' +
        '<li class="task-list-item"><label class="task-list-control"><input type="checkbox" disabled checked><span class="task-list-indicator"></span></label> 🤖 ran</li></ul></article>');
      const e = w.KB_IDX.find(x => x.u === "home/notes_home.html"); e.s = "home/notes_home.md"; e.m = entM;
      w.localStorage.setItem("kb_token", "t");
      w.fetch = (u, o) => {
        calls.push([String(u), o && o.body ? JSON.parse(o.body) : null]);
        const j = /api\/ping/.test(u) ? { ok: 1, edit: true, build: 1 } : /api\/src/.test(u) ? { text: md, mtime: srcM }
                : /api\/save/.test(u) ? { ok: 1, mtime: "1700000099000000000", build: 2 } : { build: 1, building: false };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(j) });
      };
    });
    w.eval(editJs);
    const tick = () => new Promise(r => setTimeout(r, 30));
    await tick(); await tick();
    const box = w.document.querySelector("li.task-list-item input");
    const enabled = !box.disabled;
    box.click(); for (let i = 0; i < 6; i++) await tick();
    return { w, calls, enabled, box };
  };
  const a = await run("1700000000123456789", 1700000000);
  ok(a.enabled, "kbserve + edit -> ☐ enabled");
  const sv = a.calls.find(c => /api\/save/.test(c[0]));
  ok(sv && sv[1].text === "## 👀\n- [x] 🙋 look at it\n- [x] 🤖 ran\n" && sv[1].mtime === "1700000000123456789",
     "click -> save with `[x]` on the right line + the src mtime lock");
  ok(a.box.checked && String(a.w.KB.entryFor("home/notes_home.html").m) === "1700000099", "box stays ☑ · page mtime follows our own write");
  const b = await run("1700000500000000000", 1700000000);
  ok(!b.calls.some(c => /api\/save/.test(c[0])) && b.calls.some(c => /api\/rebuild/.test(c[0])) && !b.box.checked,
     "src changed since build -> no save · rebuild + reload · box unchanged");

  // two quick ticks: a stateful fake server with slow replies and the real 409 rule
  let disk = "## 👀\n- [ ] 🙋 look at it\n- [ ] 🤖 ran\n", mt = 1700000000, calls = [];
  const w = makeDom(NOTES, "../", (w) => {
    w.document.body.insertAdjacentHTML("beforeend", '<article class="md-content__inner md-typeset"><h2>👀</h2><ul class="task-list">' +
      ["🙋 look at it", "🤖 ran"].map(t => `<li class="task-list-item"><label class="task-list-control"><input type="checkbox" disabled><span class="task-list-indicator"></span></label> ${t}</li>`).join("") + "</ul></article>");
    const e = w.KB_IDX.find(x => x.u === "home/notes_home.html"); e.s = "home/notes_home.md"; e.m = mt;
    w.localStorage.setItem("kb_token", "t");
    w.fetch = (u, o) => new Promise(res => setTimeout(() => {
      u = String(u); calls.push(u); let st = 200, j = { build: 1, building: false };
      if (/api\/ping/.test(u)) j = { ok: 1, edit: true, build: 1 };
      else if (/api\/src/.test(u)) j = { text: disk, mtime: mt + "000000000" };
      else if (/api\/save/.test(u)) {
        const b = JSON.parse(o.body);
        if (b.mtime !== mt + "000000000") { st = 409; j = { err: "conflict", mtime: mt + "000000000", text: disk }; }
        else { disk = b.text; mt += 7; j = { ok: 1, mtime: mt + "000000000", build: 2 }; }
      }
      res({ ok: st === 200, status: st, json: () => Promise.resolve(j) });
    }, 15));
  });
  w.eval(editJs);
  await new Promise(r => setTimeout(r, 90));
  const bx = [...w.document.querySelectorAll("li.task-list-item input")];
  bx[0].click(); bx[1].click();
  await new Promise(r => setTimeout(r, 300));
  ok(disk === "## 👀\n- [x] 🙋 look at it\n- [x] 🤖 ran\n" && bx.every(b => b.checked) && !calls.some(u => /api\/rebuild/.test(u)),
     "two quick ticks -> both land in the md, no false 'changed on disk' reload");
}

// ── 6. help on k (scroll · Tab pick) · C-] · text hits banded per file · hit stepping ──
console.log("\n[help k · C-] · file bands · hit stepping]");
{
  const art = '<article class="md-content__inner md-typeset"><p>alpha foo one</p><ul><li>beta foo two</li></ul></article>';
  const w = makeDom("http://localhost/index.html", "", (w) => {
    w.document.body.insertAdjacentHTML("beforeend", art);
    w.KB_TEXT = [["a.html", "foo 1\nbar\nfoo 2"], ["b.html", "foo 3"], ["c.html", "x\nfoo 4\nfoo 5"]];
  });
  const D = w.document, key = (k, o) => { const e = new w.KeyboardEvent("keydown", Object.assign({ key: k, cancelable: true, bubbles: true }, o)); D.dispatchEvent(e); return e; };
  key("k"); const hv = D.getElementById("kbh-overlay");
  ok(hv && hv.classList.contains("open"), "'k' opens help");
  ok(D.querySelector("#kbh-box h3").textContent.replace(/\s+/g, " ").trim() === "⌨ keys tap to run", "heading = keys + small tap-to-run note");
  const cur = () => [...hv.querySelectorAll("tr.kbh-go")].findIndex(t => t.classList.contains("kbh-cur"));
  const nrows = hv.querySelectorAll("tr.kbh-go").length;
  key("ArrowDown"); key("ArrowDown");
  ok(hv.classList.contains("open") && cur() === 1, "↓ ↓ -> 2nd row picked (arrows walk rows)");
  key("ArrowUp");
  ok(cur() === 0, "↑ -> back 1 row");
  key("PageDown");
  ok(cur() === 8, `PgDn -> 8 rows down (${cur()})`);
  key("End");
  ok(cur() === nrows - 1, "End -> last row");
  key("Home"); key("Tab"); key("Tab");
  ok(hv.querySelectorAll("tr.kbh-cur").length === 1 && cur() === 2, "Tab Tab -> 2 rows on");
  ok(D.querySelectorAll("#kbh-cols > table").length >= 3, "1 table per section (-> 2 cols on wide screens)");
  key("k");
  ok(!hv.classList.contains("open"), "'k' again closes");
  ok(key("]", { ctrlKey: true }).defaultPrevented && key("[", { ctrlKey: true, code: "BracketLeft" }).defaultPrevented, "C-] / C-[ handled (5 areas)");
  ok(key("}").defaultPrevented && key("{").defaultPrevented, "{ } handled (5 areas)");
  key("p"); const hb = D.getElementById("kb-hintbox");
  ok(hb && hb.classList.contains("open"), "'p' opens the area jump");
  key("h"); const left = [...hb.querySelectorAll(".kbj-item kbd")].map(k => k.textContent);
  ok(left.length > 1 && left.every(c => c[0] === "h"), `'h' filters to h… codes (${left.join(" ")})`);
  key("Escape");
  ok(!hb.classList.contains("open"), "esc closes the jump");
  key("p");
  ok(hb.querySelector(".kbj-item").textContent.indexOf("🏠") >= 0 && hb.querySelector(".kbj-item kbd").textContent === "h", "jump list starts with h = 🏠 home");
  const jsel = () => [...hb.querySelectorAll(".kbj-item")].findIndex(i => i.classList.contains("sel"));
  const njump = hb.querySelectorAll(".kbj-item").length;
  ok(jsel() === 0, "jump: first item pre-picked (↵ = it)");
  key("ArrowRight"); ok(jsel() === 1, "jump: -> = next item");
  key("Tab"); ok(jsel() === 2, "jump: Tab = next item");
  key("Tab", { shiftKey: true }); key("ArrowLeft"); ok(jsel() === 0, "jump: ⇧Tab <- = back");
  key("ArrowLeft"); ok(jsel() === njump - 1, "jump: <- at first wraps to last");
  key("Home"); key("PageDown"); ok(jsel() === Math.min(8, njump - 1), `jump: PgDn -> 8 on (${jsel()})`);
  key("PageUp"); ok(jsel() === 0, "jump: PgUp -> back 8 (clamps)");
  key("ArrowDown"); ok(jsel() === 1, "jump: ↓ without layout -> next (grid -> item below)");
  const nums = [...hb.querySelectorAll(".kbj-n")].map(n => n.textContent);
  ok(nums.length === Math.min(30, njump) && nums[0] === "1", `jump: number circles 1…${nums.length} (<=30)`);
  key("Escape"); key("p"); key("h"); key("9");
  ok(hb.classList.contains("open"), "jump: digit past the list (h -> 9) -> toast, box stays");
  key("Escape"); key("p"); key("m"); key("2");
  ok(!hb.classList.contains("open"), "jump: m -> 2 = code m2 (code wins over the 2nd item)");
  key("p");
  key("q");
  ok(!hb.classList.contains("open"), "q closes the jump");
  ok(key(".").defaultPrevented && key("<").defaultPrevented, ". (prev file) + < (quick capture) handled");

  key("F"); const pin = D.getElementById("kbp-input");
  pin.value = "foo"; pin.dispatchEvent(new w.Event("input", { bubbles: true }));
  await new Promise(r => setTimeout(r, 400));
  const li = [...D.querySelectorAll("#kbp-results .kbp-snip")];
  ok(li.length === 5, `text hits listed (${li.length})`);
  ok(li[0].classList.contains("kbp-gtop") && li[1].classList.contains("kbp-gin") && li[1].classList.contains("kbp-gend") &&
     li[2].classList.contains("kbp-gtop") && li[2].classList.contains("kbp-gend"), "hits banded per file (top · in · end)");
  ok(li[0].style.getPropertyValue("--kbp-hue") !== li[2].style.getPropertyValue("--kbp-hue"), "neighbour files get different hues");
  ok(!li[1].querySelector(".kbp-title") && /:3/.test(li[1].textContent), "follow-up line in a file shows only :line");
  const pk = (k, o) => { const e = new w.KeyboardEvent("keydown", Object.assign({ key: k, cancelable: true }, o)); pin.dispatchEvent(e); return e; };
  const psel = () => [...D.querySelectorAll("#kbp-results .kbp-item")].findIndex(i => i.classList.contains("sel"));
  pk("PageDown"); ok(psel() === 2, `text hits: PgDn -> first hit of next file (${psel()})`);
  ok(!pk("ArrowRight").defaultPrevented && psel() === 2 && !pk("ArrowLeft").defaultPrevented && psel() === 2,
     "<- -> = caret in the typed string, selection stays");
  pk("ArrowDown", { ctrlKey: true }); ok(psel() === 3, "text hits: ^↓ = PgDn -> next file");
  pk("PageDown"); ok(psel() === 3, "text hits: PgDn in the last file -> stays");
  pk("ArrowDown"); pk("PageUp"); ok(psel() === 3, "text hits: PgUp mid-file -> its first hit");
  pk("ArrowUp", { shiftKey: true }); ok(psel() === 2, "text hits: ⇧↑ = PgUp at a file start -> prev file");
  pk("ArrowDown", { altKey: true }); ok(psel() === 3, "text hits: alt↓ = PgDn too");
  ok(!pk("ArrowLeft", { shiftKey: true }).defaultPrevented && !pk("ArrowRight", { ctrlKey: true }).defaultPrevented, "⇧/ctrl + <- -> stay caret keys");
  pin.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", cancelable: true }));

  key("*"); pin.value = "foo"; pin.dispatchEvent(new w.Event("input", { bubbles: true }));
  pin.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
  const mk = () => [...D.querySelectorAll("article mark.kb-hl")];
  ok(mk().length === 2 && mk()[0].classList.contains("cur"), "page hit -> whole page marked, first = current");
  ok(D.querySelectorAll(".kb-hlblk").length === 2, "blocks holding a hit get a wash");
  const bar = D.getElementById("kb-hitbar");
  ok(bar && bar.classList.contains("open") && /1 \/ 2/.test(bar.textContent), "hit pill shows 1 / 2");
  key("Tab");
  ok(mk()[1].classList.contains("cur") && /2 \/ 2/.test(bar.textContent), "Tab -> next hit");
  key("Tab");
  ok(mk()[0].classList.contains("cur"), "Tab past the last -> wraps (no file list)");
  key("Tab", { shiftKey: true });
  ok(mk()[1].classList.contains("cur"), "⇧Tab -> prev (wraps to last)");
  key("Escape");
  ok(!mk().length && !bar.classList.contains("open"), "esc clears marks + pill");
}

// ── 7. home tiles walk by key ───────────────────────────────────────────────
console.log("\n[home tiles: <- -> Tab PgUp PgDn]");
{
  const tl = (c) => `<a class="kb-tile" href="${c}.html" data-code="${c}">${c}</a>`;
  const w = makeDom("http://localhost/index.html", "", (w) => w.document.body.insertAdjacentHTML("beforeend",
    `<nav class="kb-tiles">${["a", "b", "c"].map(tl).join("")}</nav><nav class="kb-tiles">${["d", "e"].map(tl).join("")}</nav>`));
  const D = w.document, key = (k, o) => { const e = new w.KeyboardEvent("keydown", Object.assign({ key: k, cancelable: true, bubbles: true }, o)); D.dispatchEvent(e); return e; };
  const at = () => D.activeElement && D.activeElement.dataset.code;
  key("Tab"); ok(at() === "a", "Tab -> first tile");
  key("ArrowRight"); ok(at() === "b", "-> = next tile");
  key("Tab", { shiftKey: true }); ok(at() === "a", "⇧Tab -> prev");
  key("ArrowLeft"); ok(at() === "e", "<- on the first -> wraps to last");
  key("Home"); key("PageDown"); ok(at() === "d", "PgDn -> first tile of next section");
  key("PageUp"); ok(at() === "a", "PgUp -> prev section");
  ok(key("Escape").defaultPrevented && at() !== "a", "esc -> leaves the tiles");
}

// ── 8. share (X): the page alone, no personal ctx ───────────────────────────
console.log("\n[share: X -> PDF / HTML]");
{
  const art = `<header class="md-header">🌲 kb › secret-crumb</header><nav class="md-tabs">tabs</nav>
    <article class="md-content__inner md-typeset"><h1>Share me</h1>
    <h2 id="kbserve">kbserve<a class="headerlink" href="#kbserve">¶</a></h2>
    <ul><li class="kb-hit">see <a href="../../private/priv.html">priv note</a> · <a href="https://example.org">ext</a> · <a href="#kbserve">up</a></li>
    <li class="kb-off">hidden by filter</li><li>find <mark class="kb-hl">foo</mark></li></ul>
    <p><img src="img/x.png" alt="pic"></p></article>`;
  const w = makeDom("http://localhost/pr/demo/todo_demo.html", "../../", (w) => w.document.body.insertAdjacentHTML("beforeend", art));
  const D = w.document, key = (k) => { const e = new w.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true }); D.dispatchEvent(e); return e; };
  ok(key("X").defaultPrevented && D.getElementById("kb-share").classList.contains("open"), "X opens the share chooser");
  key("Escape");
  ok(!D.getElementById("kb-share").classList.contains("open"), "esc closes it");
  const h = w.KB.shareHtml(), doc = new w.DOMParser().parseFromString(h, "text/html");
  ok(/^<!doctype html>/.test(h) && doc.querySelector("style") && !doc.querySelector("link,script"), "1 self-contained file (inline css, no links/scripts)");
  ok(!/secret-crumb|tabs|md-header/.test(h), "no header / tabs / crumbs");
  ok(doc.getElementById("kbserve") && !doc.querySelector(".headerlink"), "headings kept (even 'kb…' ids) · ¶ anchors dropped");
  ok(!doc.querySelector('a[href*="private"]') && /priv note/.test(h), "KB-internal link unlinked, text kept");
  ok(doc.querySelector('a[href="https://example.org"]') && doc.querySelector('a[href="#kbserve"]'), "external + #anchor links kept");
  ok(!/hidden by filter/.test(h) && !doc.querySelector("mark") && !doc.querySelector('[class^="kb"]'), "filtered-out lines, search marks, kb state classes gone");
  ok(!doc.querySelector("img") && /\[pic\]/.test(h), "un-inlinable img -> alt text (no local path)");
}

// ── o dir list · ` alt-tab · O outline · ^↓ pieces ──────────────────────────
console.log("[o · ` · O · pieces]");
{
  const key = (w, k, o = {}) => { const e = new w.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true, ...o }); w.document.dispatchEvent(e); return e; };
  const seed = (w) => {
    w.sessionStorage.setItem("kb_amru", JSON.stringify(["pr/demo"]));
    w.sessionStorage.setItem("kb_lastv", JSON.stringify({ "pr/demo": "pr/demo/voice/primer.html" }));
    w.document.body.insertAdjacentHTML("beforeend", '<article class="md-content__inner md-typeset">' +
      '<h1 id="a">Alpha</h1><p>one</p><h2 id="b">Beta part</h2><ul><li>two</li><li>three</li></ul><h2 id="c">Gamma</h2><p>four</p></article>');
  };
  const w = makeDom(NOTES, "../", seed);
  ok(key(w, "o").defaultPrevented && w.document.getElementById("kbp-overlay").classList.contains("open"), "'o' opens the dir list");
  const inHome = w.KB_IDX.filter(e => /^home\/[^/]+$/.test(e.u) && e.u !== "home/notes_home.html").sort((a, b) => (b.m || 0) - (a.m || 0));
  const first = w.document.querySelector("#kbp-results .kbp-item");
  // dirList mixes files + subdirs (dir m = its newest file) -> the newest may be a subdir
  const sub = w.KB_IDX.filter(e => /^home\/[^/]+\//.test(e.u)).sort((a, b) => (b.m || 0) - (a.m || 0))[0];
  const newest = sub && inHome[0] && (sub.m || 0) > (inHome[0].m || 0) ? sub.u.split("/")[1] + "/"
    : inHome[0] && inHome[0].s.split("/").pop().replace(/\.md$/, "");
  ok(inHome.length && w.KB_IDX.every(e => typeof e.m === "number"), `KB_IDX carries mtime m (${inHome.length} files in home/)`);
  ok(first && newest && first.textContent.includes(newest), `newest first: ${newest}`);
  ok(!w.document.querySelector("#kbp-results").textContent.includes("notes_home"), "cur file left out");
  ok(w.document.querySelector("#kbp-ghost .kbg-r") && w.document.querySelector("#kbp-ghost .kbg-r").textContent.length > 0, "ghost shows the top pick");
  const esc = () => w.document.getElementById("kbp-input").dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true }));
  esc();                                          // palette owns its keys (input handler)
  ok(!w.document.querySelector("#kbp-ghost .kbg-r"), "ghost cleared on close");
  // alt-tab
  ok(JSON.parse(w.sessionStorage.getItem("kb_amru"))[0] === "home", "visit pushes the area on the MRU");
  ok(JSON.parse(w.sessionStorage.getItem("kb_lastv")).home === "home/notes_home.html", "last view per area remembered");
  ok(key(w, "`").defaultPrevented && w.sessionStorage.getItem("kb_restore") === '"pr/demo/voice/primer.html"', "` -> prev area's last view (+ scroll restore armed)");
  // outline + pieces
  ok(key(w, "O").defaultPrevented, "'O' handled");
  const rows = [...w.document.querySelectorAll("#kbp-results .kbp-item")].map(li => li.textContent);
  ok(rows.length === 3 && /Alpha/.test(rows[0]) && /Gamma/.test(rows[2]), `outline lists the headings (${rows.length})`);
  esc();
  ok(key(w, "ArrowDown").defaultPrevented && w.document.querySelectorAll(".kb-piece").length === 1, "↓ sets the piece cursor (plain ↓↑ = items)");
  // jsdom = no layout (all rects 0) -> the first ↓ lands on the last piece · step back: four -> Gamma -> three
  key(w, "ArrowUp"); key(w, "ArrowUp");
  ok(w.document.querySelector(".kb-piece") && w.document.querySelector(".kb-piece").textContent === "three", "↑ steps pieces (heading · li = 1 piece each)");
  const pcs = () => w.document.querySelector(".kb-piece") && w.document.querySelector(".kb-piece").textContent;
  ok(key(w, "PageUp").defaultPrevented && pcs() !== "three", `PgUp = 5 items back (${pcs()})`);
  key(w, "PageDown");
  ok(pcs() === "Gamma", `PgDn = 5 items on: Alpha -> Gamma (${pcs()})`);
  key(w, "PageDown"); ok(pcs() === "four", `PgDn clamps at the last item (${pcs()})`);
  ok(key(w, "PageUp", { ctrlKey: true }).defaultPrevented, "^PgUp = 5 items too (if the browser delivers it)");
  let sy = 0; w.scrollBy = (x, y) => { sy += y; };
  ok(key(w, "ArrowDown", { ctrlKey: true }).defaultPrevented && sy === 40 && !w.document.querySelector(".kb-piece"),
     "^↓ = fine scroll 1 line + drops the cursor");
  key(w, "ArrowUp", { ctrlKey: true }); ok(sy === 0, "^↑ = fine scroll back");
  key(w, "ArrowDown");
  key(w, "Escape");
  ok(!w.document.querySelector(".kb-piece"), "esc drops the piece cursor");
  ok(key(w, "ArrowDown", { shiftKey: true }).defaultPrevented, "⇧↓ (section) handled");
}

// ── fast `g` `.` chain: flip back before the nav lands = stay, no 3rd file ────
console.log("\n[fast g . chain]");
{
  const w = makeDom(NOTES, "../", (w) => w.localStorage.setItem("kb_recent",
    JSON.stringify([{ u: "home/notes_home.html", t: "t" }, { u: "health/todo_health.html", t: "m" }])));
  const kd = (k) => w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true }));
  let stopped = 0; w.stop = () => { stopped++; };
  kd("g"); ok(store(w)[0].u === "index.html", "`g` records the nav target at once");
  kd("."); ok(stopped === 1 && store(w)[0].u === "home/notes_home.html", "`g` `.` fast -> window.stop, stay here (was: jumped to health)");
  kd("."); ok(store(w)[0].u === "index.html", "`.` after settling -> real prev (home page)");
}

// ── a tab with a pinned landing page ignores the area's last view ─────────────
console.log("\n[pinned tab landing]");
{
  const w = makeDom(NOTES, "../", (w) => {
    w.sessionStorage.setItem("kb_lastv", JSON.stringify({ learn: "learn/todo_learn.html", health: "health/todo_health.html" }));
    w.document.body.insertAdjacentHTML("afterbegin",
      '<nav class="md-tabs"><ul><li><a class="md-tabs__link" href="../learn/todo_learn.html">learn</a></li><li><a class="md-tabs__link" href="../health/todo_health.html">health</a></li></ul></nav>');
  });
  ok(w.KB_COMPANIONS.learn && w.KB_COMPANIONS.learn.home === "learn/shelf/index.html", `companions carry a pinned home (${JSON.stringify(w.KB_COMPANIONS.learn)})`);
  const tabs = w.document.querySelectorAll(".md-tabs__link");
  tabs[0].dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
  ok(store(w)[0].u === "learn/shelf/index.html", `learn tab -> pinned page, even with a remembered view (${store(w)[0].u})`);
  tabs[1].dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
  ok(store(w)[0].u === "health/todo_health.html", "other tabs unchanged: last view");
}

// ── jump box 11-30 (⇧digit · ^digit by e.code) · tab codes = fixed layer, bar untouched ──
console.log("\n[jump 11-30 · tab badges]");
{
  const w = makeDom(NOTES, "../");
  const D = w.document;
  const kd = (k, o = {}) => D.dispatchEvent(new w.KeyboardEvent("keydown", Object.assign({ key: k, cancelable: true, bubbles: true }, o)));
  kd("p");
  const items = [...D.querySelectorAll("#kb-hintbox .kbj-item")];
  const labels = items.map(i => (i.querySelector(".kbj-n") || {}).textContent);
  ok(labels[9] === "0" && labels[10] === "⇧1" && (items.length < 21 || labels[20] === "^1"), `circles 1…0 · ⇧1… · ^1… (${labels.slice(8, 12).join(" ")})`);
  ok(!D.querySelector(".md-tabs__link .kb-hint"), "no badge inside a tab link (bar layout untouched)");
  const want = items[10].querySelector("kbd").textContent;
  kd("!", { code: "Digit1", shiftKey: true });
  ok(!D.getElementById("kb-hintbox").classList.contains("open") && store(w)[0].u.length > 0,
     `⇧1 ("!" layout) -> item 11 (${want} -> ${store(w)[0].u})`);
}

// ── mouse dblclick = native word select · touch double-tap / ctrl+dblclick = edit ──
{
  ok(/lastPtr === "mouse" && !e\.ctrlKey\) return/.test(editJs), "kb_edit: plain mouse dblclick -> no editor (word select stays)");
}

// ── 🧠 meaning search: a 5th find mode, only when the server says a plugin brings one ──
console.log("[find by meaning]");
{
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const boot = async (rag) => {
    const urls = [];
    const w = makeDom(NOTES, "../", (x) => { x.fetch = (u) => { urls.push(String(u)); const j = /api\/ping/.test(u) ? { ok: 1, edit: false, rag } : boot.ans;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(j) }); }; });
    await nap(5);
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true }));
    const chip = w.document.querySelector('#kbp-modes button[data-m="rag"]'), inp = w.document.getElementById("kbp-input");
    return { w, urls, chip, inp, type: (v) => { inp.value = v; inp.dispatchEvent(new w.Event("input", { bubbles: true })); },
             res: () => w.document.getElementById("kbp-results") };
  };
  const tabs = (o, n) => { for (let i = 0; i < n; i++) o.inp.dispatchEvent(new o.w.KeyboardEvent("keydown", { key: "Tab", cancelable: true, bubbles: true })); };
  const on = (o) => o.w.document.querySelector("#kbp-modes button.on").dataset.m;
  const off = await boot(false);
  ok(off.chip.hidden, "ping says rag: false -> chip hidden");
  tabs(off, 4);
  ok(on(off) === "name", "... and Tab cycles through the 4 modes only");
  boot.ans = { hits: [{ u: "home/garden/herbs.html", s: "home/garden/herbs.md", n: 7, l: "basil <b>dies</b> outside", h: ["# herbs"], c: [6, ["x", "basil"]], w: "basil dies", sc: 0.7 },
                      { u: "home/notes_home.html", s: "home/notes_home.md", n: 2, l: "second", w: "" }] };
  const o = await boot(true);
  ok(!o.chip.hidden, "ping says rag: true -> chip shown");
  tabs(o, 4);
  ok(on(o) === "rag", "Tab reaches it as the 5th mode");
  o.type("ba"); await nap(500);
  ok(!o.urls.some((u) => u.includes("api/rag")), "under 3 characters: no request");
  o.type("what dies on"); o.type("what dies on the balcony?"); await nap(520);
  const asked = o.urls.filter((u) => u.includes("api/rag"));
  ok(asked.length === 1 && asked[0].endsWith("q=" + encodeURIComponent("what dies on the balcony?")), `typing on = 1 request, for the last text (${asked.length})`);
  const rows = [...o.res().querySelectorAll(".kbp-snip")];
  ok(rows.length === 2 && /basil <b>dies<\/b> outside/.test(rows[0].textContent) && !rows[0].querySelector("b.x, .kbp-line b"), "hits in the server's order, their text escaped");
  boot.ans = { err: "meaning search failed: URLError" };
  o.type("another question"); await nap(520);
  ok(/meaning search failed/.test(o.res().textContent), "the engine is down -> the box says so");
}

// ── editor write races · twins · conflict dialog ──────────────────────────────
// fetch is a hand-fed queue: each call waits until the test answers it. KB_EDIT_JS=<file> runs a mutant copy.
console.log("[editor: save / capture races · twins · conflict dialog]");
{
  const src = process.env.KB_EDIT_JS ? fs.readFileSync(process.env.KB_EDIT_JS, "utf8") : editJs;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
  const boot = () => {
    const w = makeDom(NOTES, "../", (x) => x.localStorage.setItem("kb_token", "t0k"));
    const calls = [], toasts = [];
    w.fetch = (url, opts) => new Promise((res, rej) => calls.push({
      url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null,
      ok: (status, j) => res({ status, json: () => Promise.resolve(j) }), fail: () => rej(new Error("net")) }));
    w.eval(src);
    w.KB.toast = (m) => toasts.push(String(m));
    return { w, calls, toasts, E: w.KBEdit, of: (name) => calls.filter((c) => c.url.includes("api/" + name)) };
  };

  const P = boot().E;
  const tw = ["## 👀", "- item a", "    - [ ] tests green", "- item b", "    - [ ] tests green", "    - [ ] tests green", "```", "    - [ ] tests green", "```"];
  const W = (i) => JSON.stringify(P._which(tw, i));
  ok(W(2) === '{"nth":0,"cnt":3,"up":"- item a"}' && W(4) === '{"nth":1,"cnt":3,"up":"- item b"}' && W(5) === '{"nth":2,"cnt":3,"up":"- item b"}',
     `twins: n-th of cnt + parent line, the fenced look-alike is not counted (${W(2)} ${W(4)})`);
  ok(P._which(tw, 1) === null, "one of a kind -> no hint sent");
  const dd = P._diskDiff("a\nb\nc\nd", "a\nB1\nB2\nd");
  ok(/from line 2: 2 line\(s\) new · 2 gone/.test(dd) && dd.includes("+ B1") && dd.includes("+ B2") && dd.includes("− b") && dd.includes("− c") && !dd.includes("+ a") && !dd.includes("− d"),
     `conflict summary: where, and what the other writer added / removed (${JSON.stringify(dd)})`);
  const long = P._diskDiff("x", ["x", "1", "2", "3", "4", "5", "y".repeat(90)].join("\n"));
  ok(long.includes("+ … +3 more") && !long.includes("y".repeat(71)) && /6 line\(s\) new · 0 gone/.test(long), "conflict summary: at most 3 lines a side, long line cut");
  ok(/same text/.test(P._diskDiff("a\nb", "a\nb")) && P._diskDiff("a", undefined) === "", "same text says so · no disk text = empty, no crash");

  {
    const { w, of, E } = boot();
    E.open("home/x.md");
    await settle();
    of("src")[0].ok(200, { text: "a\n", mtime: "1" });
    await settle();
    const ed = w.document.getElementById("kb-editor"), ta = ed.querySelector("textarea"), stat = ed.querySelector(".kbe-stat");
    ta.value = "a\nb\n"; ed.classList.add("dirty");
    E._save(); E._save(); E._save();
    await settle();
    ok(of("save").length === 1 && of("save")[0].body.text === "a\nb\n" && of("save")[0].body.mtime === "1", `save pressed 3 times while one is out -> 1 request (${of("save").length})`);
    ta.value = "a\nb\nc\n";
    w.localStorage.setItem("kb_draft:home/x.md", JSON.stringify({ text: ta.value, ts: Date.now(), mtime: "1" }));
    of("save")[0].ok(200, { mtime: "2", build: 7 });
    await settle();
    ok(ed.classList.contains("dirty") && /newer edits not saved/.test(stat.textContent) && w.localStorage.getItem("kb_draft:home/x.md") !== null,
       `text typed during the save: still unsaved, draft kept, status says so (${stat.textContent})`);
    ok(of("ping").length === 0, "… and no reload over the unsaved text");
    E._save();
    await settle();
    ok(of("save").length === 2 && of("save")[1].body.text === "a\nb\nc\n" && of("save")[1].body.mtime === "2", "the next save sends the newer text on the new mtime");
    let asked = "";
    w.confirm = (m) => { asked = String(m); return false; };
    of("save")[1].ok(409, { err: "changed on disk", mtime: "9", text: "a\nb\nZED\n" });
    await settle();
    ok(asked.includes("+ ZED") && /overwrite/.test(asked), `conflict dialog names the change on disk (${JSON.stringify(asked.slice(0, 120))})`);
    ok(of("save").length === 2 && /conflict/.test(stat.textContent) && ta.value === "a\nb\nc\n", "Cancel -> no overwrite sent, my text stays");
    w.confirm = () => true;
    E._save();
    await settle();
    of("save")[2].ok(409, { err: "changed on disk", mtime: "9", text: "a\nb\nZED\n" });
    await settle();
    ok(of("save").length === 4 && of("save")[3].body.mtime === "9" && of("save")[3].body.text === "a\nb\nc\n", "OK -> one overwrite on the new mtime");
    of("save")[3].fail();
    await settle();
    E._save();
    await settle();
    ok(of("save").length === 5, "a network error frees the save lock (the next save goes out)");
  }

  {
    const { w, of, E, toasts } = boot();
    E.capture();
    const cta = w.document.querySelector("#kb-capture textarea");
    cta.value = "an idea";
    E._sendCapture(); E._sendCapture();
    await settle();
    ok(of("capture").length === 1 && of("capture")[0].body.text === "an idea", `capture sent twice fast -> 1 request (${of("capture").length})`);
    of("capture")[0].ok(200, { ok: 1 });
    await settle();
    ok(cta.value === "" && toasts.some((t) => t.includes("✔")), "after the answer: box cleared + ✔ toast");
    E.capture(); cta.value = "2nd idea"; E._sendCapture();
    await settle();
    ok(of("capture").length === 2, "lock freed -> the next capture goes out");
    of("capture")[1].fail();
    await settle();
    E._sendCapture();
    await settle();
    ok(of("capture").length === 3 && cta.value === "2nd idea", "network error: text kept + lock freed (the retry goes out)");
  }

  {
    const { of, E, toasts } = boot();
    E._mutate({ want: "x", sec: "" }, (lines, blk) => lines.concat(blk), "moved");
    await settle();
    ok(of("src").length === 1, `mutate reads the md first (${toasts.join(" | ") || "no toast"})`);
    of("src")[0].ok(200, { text: "- x\n- y\n", mtime: "1" });
    await settle();
    ok(of("save").length === 1, "… then saves the patched text");
    of("save")[0].fail();
    await settle();
    ok(toasts.some((t) => /unreachable/.test(t)), `the inner save fails (network) -> toast (${toasts.join(" | ") || "silent"})`);
    // a failed save puts the row back (it fades / moves before the answer)
    for (const status of [500, 200]) {
      const b = boot(), d = b.w.document, ul = d.createElement("ul");
      ul.innerHTML = "<li id=A>x</li><li id=B>y</li>"; d.body.appendChild(ul);
      const A = d.getElementById("A"), back = b.E._hold(A);
      A.classList.add("kb-moving"); d.getElementById("B").after(A);
      b.E._mutate({ want: "x", sec: "" }, (lines, blk) => lines.concat(blk), "moved", back);
      await settle();
      b.of("src")[0].ok(200, { text: "- x\n- y\n", mtime: "1" });
      await settle();
      b.of("save")[0].ok(status, { err: "disk full", mtime: "2", build: 1 });
      await settle();
      const now = [...ul.children].map((x) => x.id).join("");
      ok(status === 200 ? now === "BA" : now === "AB" && !A.classList.contains("kb-moving"), `save ${status} -> the row ${status === 200 ? "stays at its new spot" : "is back where it was, not faded"} (${now})`);
    }
    const sl = ["## sec", "- parent item", "    - kid shown", "        - grandkid", "", "    - not its kid (blank line before)", "- next"];
    ok(E._subs(sl, 1) === 2 && E._subs(sl, 2) === 1 && E._subs(sl, 6) === 0, `sub-bullet count the delete sends = bullets deeper than the line, until a blank / shallower line (${E._subs(sl, 1)})`);
  }
}

console.log(`\n${"=".repeat(40)}\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

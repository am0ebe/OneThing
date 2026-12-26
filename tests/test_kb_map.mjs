#!/usr/bin/env node
/* test_kb_map.mjs — jsdom test for site/assets/kb_map.js (map):
   why: the map is a canvas -> nothing to grep in the html · these checks pin what the page relies on: every area has 1 fixed home,
        hover / click / lens / Esc / outside click do what the hint line says, private areas never show text.
   what: layout (no overlap · same homes on every load) · hit test · open + panel rows · lens filters map + panel ·
        close = ✕ · Esc · open water · click outside · arrows · hash deep link · reads the SOURCE file (no site build needed)
     node test_kb_map.mjs          # jsdom: npm i jsdom
   (jsdom has no canvas -> draw is skipped, state + dom are real)
   Exit: 0 pass (or skip without jsdom) · 1 fail */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.resolve(HERE, "../site/assets/kb_map.js"), "utf8");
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

const OWN = "🙋";   // default owner when window.KBKIT is absent
const it = (s, t, n = "") => ({ s, t, u: "http://kb.test/todo.html#:~:text=" + t, n });
const many = (n, s) => Array.from({ length: n }, (_, i) => it(s, s + i));
const DATA = {
  lens: [["n", "📥", "needs you"], ["w", "⏳", "doing"], ["e", "👀", "eval"], ["m", "🏔️", "milestones"], ["b", "🔵", "backlog"]],
  areas: [
    { id: "home", name: "home", moji: "🏠", g: "life", what: "household", url: "http://kb.test/areas/todo_home.html", done: 2, items: [it("e", "look <b>x</b>", "👀"), ...many(5, "b")] },
    { id: "health", name: "health", moji: "🩺", g: "life", what: "", url: "", done: 0, items: [] },
    { id: "priv", name: "private", moji: "🔒", g: "life", what: "private · counts only", url: "", done: 1, priv: true, items: [{ s: "w", n: "" }, { s: "b", n: "💬" }] },
    { id: "demo", name: "demo", moji: "📚", g: "pr", what: "the demo project", url: "http://kb.test/pr/demo/todo_demo.html", done: 44,
      dn: [{ t: "done a", u: "http://kb.test/pr/demo/todo_demo.html#:~:text=done%20a" }, { t: "done <b>b</b>", u: "http://kb.test/pr/demo/todo_demo.html#:~:text=done" }],
      items: [it("n", "pick one", "💬"), it("w", "doing one"), it("e", "eval one", "👀"), it("m", "ms one"), ...many(60, "b")] },
    { id: "site", name: "site", moji: "🏗️", g: "pr", what: "", url: "", done: 0, items: many(40, "b") },
    { id: "archive", name: "archive", moji: "🚀", g: "cold", what: "", url: "", done: 9, items: many(2, "b") },
  ],
};
const HTML = `<body><p id="out">outside</p><div class="kb-map"><script type="application/json" class="kb-map-data">${JSON.stringify(DATA).replace(/</g, "\\u003c")}</script>
<ul class="kb-map-list"><li data-a="home">home</li></ul></div></body>`;

function page(hash) {
  const dom = new jsdom.JSDOM(HTML, { runScripts: "outside-only", url: "http://kb.test/map.html" + (hash || ""),
    virtualConsole: new jsdom.VirtualConsole() });      // quiet: jsdom's "canvas not implemented" note = the expected no-draw path
  dom.window.eval(SRC);
  dom.window.KBMAP.init();
  return dom;
}
const ev = (w, el, type, x = 0, y = 0, o = {}) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...o }));
const key = (w, k) => { const e = new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }); w.document.body.dispatchEvent(e); return e; };

console.log("[build · layout]");
let dom = page(), w = dom.window, d = w.document, root = d.querySelector(".kb-map"), m = root.__kbm, cv = root.querySelector("canvas");
ok(root.classList.contains("js") && cv && root.querySelector(".kbm-panel").hidden, "widget built: canvas + hidden panel");
ok(root.querySelectorAll(".kbm-chip").length === 6 && root.querySelector('.kbm-chip[data-l="n"] b').textContent === "4", "6 lens chips (all + 5) with real counts (needs you = 4: home 1 · private 1 · demo 2)");
ok(root.querySelector(".kb-map-list") !== null, "plain list stays in the dom (screen readers · no-JS page)");
const homes = m.homes(), H = Object.fromEntries(homes.map((h) => [h[0], h]));
let clash = null;
for (const a of homes) for (const b of homes) if (a[0] < b[0] && Math.hypot(a[1] - b[1], a[2] - b[2]) < a[3] + b[3]) clash = [a[0], b[0]];
ok(homes.length === 6 && clash === null, `6 islands, none overlap (${clash})`);
const far = (id) => Math.hypot(H[id][1] / 1, H[id][2]);
ok(Math.max(far("home"), far("health"), far("priv")) < Math.min(far("demo"), far("site"), far("archive")), "areas = inner ring · projects (+ parked) = outer ring");
ok(JSON.stringify(page().window.document.querySelector(".kb-map").__kbm.homes()) === JSON.stringify(homes), "same homes on every load (the eye learns the spot)");
const pk = w.KBMAP.pack(64);
ok(pk.pts.length === 64 && pk.pts.every((p, i) => pk.pts.every((q, j) => i === j || Math.hypot(p.x - q.x, p.y - q.y) > 6)), "64 dots packed, no 2 on the same spot");
ok(d.querySelector('link[rel~="icon"]').href.startsWith("data:image/svg+xml"), "own favicon");

console.log("[hit · hover]");
const at = (id) => m.pos(id), dot = (id, j) => m.dotPos(id, j);
let [x, y] = at("demo");
ok(m.hit(x, y).hub === 3 && m.hit(x, y).dot === -1, "hub centre = the area, no dot");
[x, y] = dot("demo", 1);
ok(m.hit(x, y).hub === 3 && m.hit(x, y).dot === 1, "on a dot = that item");
ok(m.hit(5, 5) === null, "corner = open water");
ev(w, cv, "pointermove", ...at("demo"));
let tip = root.querySelector(".kbm-tip");
ok(!tip.hidden && tip.textContent.includes("📚 demo") && tip.textContent.includes("the demo project") && m.state().hov === "demo", "hover an area -> card: name · what it is · counts");
ev(w, cv, "pointermove", ...dot("home", 0));
ok(tip.textContent.includes("look <b>x</b>") && !tip.querySelector(".t b") && tip.textContent.includes("waits on " + OWN), "hover a dot -> its text (escaped) + waits-on-owner line");
ev(w, cv, "pointermove", ...dot("priv", 0));
ok(tip.textContent.includes("private") && m.state().hot === 0, "private dot -> 'private', no text");
ev(w, cv, "pointerleave");
ok(tip.hidden && m.state().hov === "", "pointer leaves -> card gone");

console.log("[open · panel]");
ev(w, cv, "click", ...at("demo"));
let panel = root.querySelector(".kbm-panel");
ok(m.state().sel === "demo" && !panel.hidden && panel.getAttribute("data-a") === "demo", "click an area -> panel opens in place");
ok(panel.querySelectorAll("li[data-j]").length === 64, "panel lists every item (64), no '+N more'");
ok(panel.querySelector("li a").getAttribute("href").includes("todo.html#:~:text="), "row = link to its todo line");
ok(panel.querySelector(".f a").getAttribute("href").endsWith("pr/demo/todo_demo.html") && panel.querySelector(".f").textContent.includes("44 done"), "foot: open the todo + done count");
let dnBox = panel.querySelector("details.kbm-done");
ok(dnBox && !dnBox.open && dnBox.querySelector("summary").textContent.includes("44") && dnBox.querySelectorAll("li").length === 2,
  "✔️ done = own folded section: count 44 + the 2 rows the blob holds");
ok(!dnBox.querySelector("li b") && dnBox.querySelectorAll("li")[1].textContent === "done <b>b</b>" && !dnBox.querySelector("[data-j], .kbm-more"),
  "done rows: text escaped · read-only (no ⋯ tray, no drag index)");
ok(/\+42 more/.test(dnBox.textContent) && dnBox.querySelector(".p a").getAttribute("href").endsWith("todo_demo.html"), "+42 more -> open the todo");
ok([...panel.children].indexOf(dnBox) > [...panel.querySelectorAll("section")].map((s) => [...panel.children].indexOf(s)).reduce((a, b) => Math.max(a, b), -1),
  "done sits below the open groups");
dnBox.open = true; dnBox.dispatchEvent(new w.Event("toggle"));
m.setLens("b");
ok(panel.querySelector("details.kbm-done") !== dnBox && panel.querySelector("details.kbm-done").open, "opened once -> stays open across redraws (lens = refill)");
m.setLens("");
ok(w.location.hash === "#map=demo", "url hash = deep link");
ok(m.state().z > m.state().fit, "camera flies in (zoom > whole-map fit)");
ev(w, cv, "click", ...at("site"));
ok(m.state().sel === "site", "click another area -> panel switches");
key(w, "ArrowRight");
ok(m.state().sel === "archive", "-> = next area");
key(w, "ArrowRight");
ok(m.state().sel === "home", "-> wraps · skips the empty one (health)");
key(w, "ArrowLeft");
ok(m.state().sel === "archive", "<- = previous area");
ev(w, cv, "click", ...at("health"));
ok(m.state().sel === "health" && panel.textContent.includes("nothing open"), "empty area (while a panel is open) -> says nothing open");

console.log("[close: ✕ · Esc · open water · outside]");
panel.querySelector(".kbm-x").click();
ok(m.state().sel === "" && panel.hidden && w.location.hash === "", "✕ closes + clears the hash");
ev(w, cv, "click", ...at("health"));
ok(m.state().sel === "", "empty area without an open panel -> stays closed (nothing to show)");
m.open("demo");
const e1 = key(w, "Escape");
ok(m.state().sel === "" && e1.defaultPrevented, "Esc closes (+ eats the key before the page's own)");
ok(!key(w, "Escape").defaultPrevented && !key(w, "ArrowRight").defaultPrevented, "closed -> Esc + arrows pass through to the page (kb.js)");
m.open("demo"); ev(w, cv, "click", 5, 5);
ok(m.state().sel === "", "click open water -> closes");
m.open("demo"); ev(w, d.getElementById("out"), "pointerdown");
ok(m.state().sel === "", "click outside the map -> closes");
m.open("demo"); ev(w, root.querySelector('.kbm-chip[data-l="w"]'), "pointerdown");
ok(m.state().sel === "demo", "lens chip is not outside (steers the same view)");
m.close(); m.setLens("");

console.log("[lens]");
root.querySelector('.kbm-chip[data-l="n"]').click();
ok(m.state().lens === "n" && root.querySelector('.kbm-chip[data-l="n"]').getAttribute("aria-pressed") === "true" && root.querySelector('.kbm-chip[data-l=""]').getAttribute("aria-pressed") === "false", "chip -> lens on, 'all' off");
[x, y] = dot("demo", 5);
ok(m.hit(x, y).dot === -1, "lens: a dot outside it can't be hit");
[x, y] = dot("demo", 0);
ok(m.hit(x, y).dot === 0, "lens: a dot inside it still can");
m.open("demo");
ok(panel.querySelectorAll("li[data-j]").length === 2 && panel.querySelector(".all").textContent.includes("64"), "lens filters the panel (2 need you) + 'show all 64'");
key(w, "ArrowRight");
ok(m.state().sel === "home", "-> under a lens = next area that has a match (site · archive skipped)");
panel.querySelector(".all").click();
ok(m.state().lens === "" && panel.querySelectorAll("li[data-j]").length === 6, "'show all' -> lens off, all rows back");
root.querySelector('.kbm-chip[data-l="n"]').click(); root.querySelector('.kbm-chip[data-l="n"]').click();
ok(m.state().lens === "", "2nd tap on a chip = lens off");
m.open("priv");
ok(!panel.querySelector("li") && panel.textContent.includes("text stays private") && !panel.querySelector(".f a"), "private panel = counts only: no rows, no link");
m.close();

console.log("[move · zoom]");
const z0 = m.state().z, x0 = m.state().x;
cv.dispatchEvent(new w.WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: 500, clientY: 300, deltaY: -300 }));
ok(m.state().z > z0, "wheel up = zoom in");
ev(w, cv, "pointerdown", 400, 300, { pointerId: 1 }); ev(w, w, "pointermove", 480, 300, { pointerId: 1 }); ev(w, w, "pointerup", 480, 300, { pointerId: 1 });
ok(m.state().x < x0 + 1e-9 && m.state().x !== x0, "drag right -> the map follows the hand (camera x goes left)");
ev(w, cv, "click", ...at("demo"));
ok(m.state().sel === "", "the click that ends a drag doesn't open anything");
root.querySelectorAll(".kbm-ctl button")[1].click();
ok(Math.abs(m.state().z - m.state().fit) < 1e-9, "⌂ = whole map again");

console.log("[⛶ fill the window]");
const fb = root.querySelector(".kbm-fullb"), html = d.documentElement;
fb.click();
ok(m.full() && root.classList.contains("full") && html.classList.contains("kb-keys") && html.style.overflow === "hidden", "⛶ -> stage fills the window · page scroll locked · map owns Esc");
m.open("demo"); key(w, "Escape");
ok(m.state().sel === "" && m.full(), "Esc 1 = closes the panel, stays full");
key(w, "Escape");
ok(!m.full() && !root.classList.contains("full") && !html.classList.contains("kb-keys") && html.style.overflow === "", "Esc 2 = back into the page · scroll + keys handed back");

console.log("[deep link]");
const m2 = page("#map=demo,n").window.document.querySelector(".kb-map").__kbm;
ok(m2.state().sel === "demo" && m2.state().lens === "n", "#map=demo,n opens demo under the needs lens");
ok(page("#map=nope").window.document.querySelector(".kb-map").__kbm.state().sel === "", "unknown area in the hash = ignored");

/* ── work view: a fake /api/item keeps 1 todo in memory -> the panel must send the right patch + follow the reply ── */
{
console.log("[work view · ⋯ tray]");
const wit = (s, t, k, n = "") => ({ s, t, u: "http://kb.test/pr/demo/todo_demo.html#:~:text=" + t, n, f: 0, k });
const WDATA = {
  lens: DATA.lens, files: ["pr/demo/todo_demo.md"],
  areas: [
    { id: "home", name: "home", moji: "🏠", g: "life", what: "", url: "", done: 0, items: many(3, "b") },
    { id: "priv", name: "private", moji: "🔒", g: "life", what: "", url: "", done: 0, priv: true, items: [{ s: "w", n: "" }] },
    { id: "demo", name: "demo", moji: "📚", g: "pr", what: "", url: "http://kb.test/pr/demo/todo_demo.html", done: 4,
      items: [it("n", "pick one", "💬"), wit("e", "eval one · 1/2 ☑", "k-eval", "👀"), wit("w", "doing one", "k-w1"), wit("w", "doing two", "k-w2"), wit("b", "back one", "k-b1"), wit("b", "back two", "k-b2")] },
  ],
};
const SRV = () => ({
  calls: [], n: 0, fail: null,
  items: { "k-eval": { text: "eval **one**", sec: "👀", sub: ["    - [x] 🤖 tests green", "    - [ ] " + OWN + " looks right", "    - 💬 old note"] },
           "k-w1": { text: "doing one", sec: "⏳", sub: [] }, "k-w2": { text: "doing two", sec: "⏳", sub: [] },
           "k-b1": { text: "back one", sec: "🔵", sub: [] }, "k-b2": { text: "back two", sec: "🔵", sub: [] } },
});
function wpage(opts = {}) {
  const dom = new jsdom.JSDOM(HTML.replace(JSON.stringify(DATA).replace(/</g, "\\u003c"), JSON.stringify(WDATA).replace(/</g, "\\u003c")),
    { runScripts: "outside-only", url: "http://kb.test/map.html", virtualConsole: new jsdom.VirtualConsole() });
  const W = dom.window, S = SRV();
  if (!opts.noKB) W.KB = { token: () => (opts.noToken ? "" : "tok"), api: () => ({ edit: true }), toRoot: (u) => "/" + u, apiReady: Promise.resolve() };
  W.fetch = (url, o) => {
    const body = o.body ? JSON.parse(o.body) : null, call = { url, method: o.method, body, tok: o.headers["X-KB-Token"] };
    S.calls.push(call);
    const res = (status, j) => Promise.resolve({ status, json: () => Promise.resolve(j) });
    if (S.fail) { const f = S.fail; S.fail = null; return res(f[0], { err: f[1] }); }
    if (o.method === "GET") { const k = new URL(url, "http://kb.test").searchParams.get("k"), v = S.items[k]; return v ? res(200, { ...v, k, line: "- " + v.text }) : res(409, { err: "this item changed in the file since the page was built" }); }
    const id = "op" + (++S.n);
    if (body.op === "undo") return res(200, { ok: 1, id, op: "undo" });
    const v = S.items[body.k]; if (!v) return res(409, { err: "this item changed in the file since the page was built" });
    let nk = body.k;
    if (body.op === "edit") { nk = "k-new" + S.n; S.items[nk] = { ...v, text: body.text }; }
    if (body.op === "note") v.sub = [...v.sub, "    - 💬 " + body.text];
    if (body.op === "tick") v.sub = v.sub.map((s) => (s === body.sub ? s.replace(/\[( |x)\]/, body.on ? "[x]" : "[ ]") : s));
    if (body.op === "move") { nk = body.to === "✔️" ? "k-done" + S.n : body.k; S.items[nk] = { ...v, sec: body.to }; }
    if (body.op === "delete") return res(200, { ok: 1, id, k: null, op: "delete" });
    return res(200, { ok: 1, id, k: nk, op: body.op, item: { ...S.items[nk], k: nk } });
  };
  W.eval(SRC); W.KBMAP.init();
  const R = W.document.querySelector(".kb-map");
  return { W, S, R, M: R.__kbm, P: R.querySelector(".kbm-panel"), D: W.document };
}
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const rowOf = (P, txt) => [...P.querySelectorAll("li[data-j]")].find((li) => li.querySelector("a.r").textContent.includes(txt));
const clickB = (W, el) => el.dispatchEvent(new W.MouseEvent("click", { bubbles: true, cancelable: true }));
const typeKey = (W, el, k, o = {}) => { const e = new W.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }); el.dispatchEvent(e); return e; };
const texts = (M, id) => M.items(id).map((i) => i.s + ":" + i.t);

let x = wpage(); x.M.open("demo");
ok(rowOf(x.P, "doing one").querySelector(".kbm-more") && rowOf(x.P, "doing one").getAttribute("draggable") === "true", "a todo row gets ⋯ + is draggable");
ok(!rowOf(x.P, "pick one").querySelector(".kbm-more") && !rowOf(x.P, "pick one").hasAttribute("draggable"), "a row without a todo line (open 💬 decision) = link only");
clickB(x.W, rowOf(x.P, "eval one").querySelector(".kbm-more"));
ok(x.M.work().tray >= 0 && x.P.querySelector(".kbm-tray .wait") && x.S.calls[0].method === "GET" && x.S.calls[0].url.includes("p=pr%2Fdemo%2Ftodo_demo.md&k=k-eval") && x.S.calls[0].tok === "tok",
  "⋯ opens the tray + reads the item fresh from the md (token sent)");
await flush();
let tr = x.P.querySelector(".kbm-tray");
ok(tr.querySelectorAll("ul.s li").length === 3 && tr.querySelectorAll('input[type="checkbox"]').length === 2 && tr.querySelector("li.nt").textContent.includes("old note"),
  "tray shows the sub-lines: 2 boxes (1 ticked) + the 💬 note");
ok([...tr.querySelectorAll("button[data-to]")].map((b) => b.getAttribute("data-to") + (b.disabled ? "!" : "")).join(" ") === "w e! b d" && tr.querySelector('[data-act="del"]'),
  "actions: ✎ · 💬 · move ⏳ 👀(current, off) 🔵 ✔️ · 🗑");
ok(x.P.classList.contains("work"), "panel grows for work (phone sheet)");

console.log("[work view · edit inline]");
clickB(x.W, tr.querySelector('[data-act="edit"]'));
let ta = x.P.querySelector("textarea.kbm-ed");
ok(ta && ta.value === "eval **one**" && !x.P.querySelector(".kbm-tray ul.s"), "✎ = a textarea with the RAW md line (no md-editor page)");
ta.value = "eval one, reworded";
ok(typeKey(x.W, ta, "x").defaultPrevented === false && x.M.state().sel === "demo", "typing stays in the field");
x.M.close(); ok(x.M.state().open && x.M.work().bad && /unsaved/.test(x.M.work().log), "unsaved text -> the panel refuses to close (close · outside click · Esc on the map)");
ev(x.W, x.D.getElementById("out"), "pointerdown"); ok(x.M.state().open, "… click outside too");
x.M.setLens("b"); ok(x.M.state().lens === "" && x.P.querySelector("textarea.kbm-ed").value === "eval one, reworded", "… a lens chip too: the draft survives");
ta = x.P.querySelector("textarea.kbm-ed"); typeKey(x.W, ta, "Enter"); await flush();
let c = x.S.calls.at(-1);
ok(c.method === "POST" && c.body.op === "edit" && c.body.k === "k-eval" && c.body.p === "pr/demo/todo_demo.md" && c.body.text === "eval one, reworded", "↵ -> POST edit {p, k, text}");
ok(texts(x.M, "demo").includes("e:eval one, reworded · 1/2 ☑") && x.M.items("demo").find((i) => i.t.startsWith("eval one,")).k === "k-new1", "row shows the new text (+ ticks) · carries the new key");
ok(x.M.work().undo === 1 && /edited/.test(x.M.work().log) && x.P.querySelector('.log [data-act="undo"]') && x.M.work().tray >= 0 && x.M.work().mode === "", "log line says what was saved + ↶ undo · tray stays on the row");
ta = null; clickB(x.W, x.P.querySelector('[data-act="edit"]')); x.P.querySelector("textarea.kbm-ed").value = "zzz";
typeKey(x.W, x.P.querySelector("textarea.kbm-ed"), "Escape");
ok(x.M.work().mode === "" && x.M.state().open && x.S.calls.at(-1) === c, "Esc in the field = drop the draft, nothing sent, panel stays");

console.log("[work view · answer as the owner · tick]");
clickB(x.W, x.P.querySelector('[data-act="note"]'));
x.P.querySelector("textarea.kbm-note").value = "no: B first\nthen A"; clickB(x.W, x.P.querySelector('[data-act="send"]')); await flush();
c = x.S.calls.at(-1);
ok(c.body.op === "note" && c.body.text === "no: B first then A" && c.body.k === "k-new1", "💬 -> POST note (1 line) on the item's current key");
ok(x.P.querySelectorAll(".kbm-tray li.nt").length === 2 && x.P.querySelector(".kbm-tray li.nt:last-child").textContent.includes("B first"), "the new 💬 shows under the item at once");
const cb = x.P.querySelector('.kbm-tray input[data-sub="1"]'); cb.checked = true; cb.dispatchEvent(new x.W.Event("change", { bubbles: true })); await flush();
c = x.S.calls.at(-1);
ok(c.body.op === "tick" && c.body.sub === "    - [ ] " + OWN + " looks right" && c.body.on === true, "tick a box -> POST tick with the box's exact line");
let evi = x.M.items("demo").find((i) => i.k === "k-new1");
ok(evi.t.endsWith("2/2 ☑") && evi.n === "", "all owner boxes ticked -> row says 2/2 ☑ + no longer waits on the owner");

console.log("[work view · move · delete · undo]");
const done0 = 4;
clickB(x.W, x.P.querySelector('.kbm-tray [data-to="d"]')); await flush();
c = x.S.calls.at(-1);
ok(c.body.op === "move" && c.body.to === "✔️" && !x.M.items("demo").some((i) => i.t.startsWith("eval one")) && x.P.querySelector(".f span").textContent.includes(String(done0 + 1)),
  "-> ✔️ done: POST move · row leaves the open list · done count +1");
ok(x.P.querySelector(".kbm-done li a").textContent.startsWith("eval one") && x.P.querySelector(".kbm-done summary b").textContent === String(done0 + 1),
  "… + lands on top of the ✔️ done section");
ok(x.R.querySelector('.kbm-chip[data-l=""] b').textContent === "9" && x.R.querySelector('.kbm-chip[data-l="e"] b').textContent === "0", "lens chips recount (all 10 -> 9 · 👀 1 -> 0)");
x.M.setTray(x.M.items("demo").findIndex((i) => i.k === "k-b1")); await flush();
clickB(x.W, x.P.querySelector('.kbm-tray [data-to="w"]')); await flush();
ok(x.S.calls.at(-1).body.to === "⏳" && x.M.items("demo").find((i) => i.k === "k-b1").s === "w" && rowOf(x.P, "back one").closest("section").querySelector("h4").textContent.includes("doing"),
  "🔵 -> ⏳ via the menu: row now under doing");
ok(rowOf(x.P, "back one").classList.contains("open"), "its tray follows the row to the new spot");
clickB(x.W, x.P.querySelector('.kbm-tray [data-act="del"]')); await flush();
ok(Number.isInteger(x.S.calls.at(-1).body.subs), `🗑 sends how many sub-bullets the tray showed (subs: ${x.S.calls.at(-1).body.subs}) -> the server refuses when one was added meanwhile`);
ok(!x.P.querySelector(".kbm-tray .ask") && x.S.calls.at(-1).body.op === "delete" &&!x.M.items("demo").some((i) => i.k === "k-b1")
   && x.M.work().undo === 6 && /deleted · ↶ undo/.test(x.M.work().log), "🗑 deletes at once, no confirm -> row gone · undo entry + ↶ hint");
key(x.W, "z"); ok(x.S.calls.at(-1).body.op === "delete", "plain z = no undo");
x.D.body.dispatchEvent(new x.W.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })); await flush();
ok(x.S.calls.at(-1).body.op === "undo" && x.S.calls.at(-1).body.id === "op6" && x.M.items("demo").find((i) => i.k === "k-b1").s === "w" && x.M.work().undo === 5, "ctrl+z -> POST undo <id> · the row is back where it was");
clickB(x.W, x.P.querySelector('.log [data-act="undo"]')); await flush();
ok(x.S.calls.at(-1).body.id === "op5" && x.M.items("demo").find((i) => i.k === "k-b1").s === "b", "↶ again = the move undone (newest first)");

console.log("[work view · drag · stale · read-only]");
const dragEv = (t, type) => t.dispatchEvent(new x.W.Event(type, { bubbles: true, cancelable: true }));
dragEv(rowOf(x.P, "doing two"), "dragstart");
ok(x.R.classList.contains("dragging") && x.P.querySelectorAll(".kbm-drop [data-drop]").length === 4, "drag a row -> drop strip with the 4 sections shows");
const zone = x.P.querySelector('.kbm-drop [data-drop="e"]');
const over = new x.W.Event("dragover", { bubbles: true, cancelable: true }); zone.dispatchEvent(over);
ok(over.defaultPrevented && zone.classList.contains("over"), "over a target = drop allowed + lit");
dragEv(zone, "drop"); await flush();
ok(x.S.calls.at(-1).body.op === "move" && x.S.calls.at(-1).body.to === "👀" && x.S.calls.at(-1).body.k === "k-w2" && !x.R.classList.contains("dragging") && x.M.items("demo").find((i) => i.k === "k-w2").s === "e",
  "drop on 👀 -> POST move · row now eval");
dragEv(rowOf(x.P, "doing one"), "dragstart"); dragEv(x.P.querySelector('h4[data-drop="b"]'), "drop"); await flush();
ok(x.S.calls.at(-1).body.to === "🔵" && x.S.calls.at(-1).body.k === "k-w1", "a section title is a drop target too");
const nCalls = x.S.calls.length;
dragEv(rowOf(x.P, "doing one"), "dragstart"); dragEv(x.P.querySelector('h4[data-drop="b"]'), "drop"); await flush();
ok(x.S.calls.length === nCalls && /already/.test(x.M.work().log), "drop on its own section = nothing sent");
x.S.fail = [409, "this item changed in the file since the page was built"];
x.M.setTray(x.M.items("demo").findIndex((i) => i.k === "k-b2")); await flush();
ok(x.M.work().err && x.P.querySelector('.kbm-tray [data-act="reload"]') && !x.P.querySelector('.kbm-tray [data-act="edit"]'), "line changed in the file (409) -> tray says so + reload, no edit on stale text");
x.M.setTray(-1); x.M.setTray(x.M.items("demo").findIndex((i) => i.k === "k-b2")); await flush();
x.S.fail = [409, "this item changed in the file since the page was built"];
const before = JSON.stringify(x.M.items("demo"));
clickB(x.W, x.P.querySelector('.kbm-tray [data-to="w"]')); await flush();
ok(JSON.stringify(x.M.items("demo")) === before && x.M.work().bad && /not saved/.test(x.M.work().log), "a refused write changes nothing on the map + says not saved");
x.M.open("priv");
ok(!x.P.querySelector(".kbm-more") && !x.P.querySelector(".kbm-drop") && !x.P.querySelector("li[data-j]"), "private island: no rows, no work tools");
let y = wpage({ noToken: true }); y.M.open("demo");
ok(!rowOf(y.P, "doing one").hasAttribute("draggable"), "no edit token -> rows not draggable");
clickB(y.W, rowOf(y.P, "doing one").querySelector(".kbm-more")); await flush();
ok(y.P.querySelector(".kbm-tray .no") && y.S.calls.length === 0 && !y.P.querySelector(".kbm-tray button"), "… ⋯ says read-only, no request, no buttons");
y = wpage({ noKB: true }); y.M.open("demo");
ok(rowOf(y.P, "doing one").querySelector("a.r").href.includes("todo_demo.html"), "no KB api (file://) -> rows stay plain links");

/* ── accept <-> eval split · question · device test · plan = own lenses + own panel groups ── */
console.log("[categories · accept <-> eval split]");
const A = "🫴";
WDATA.accept = A;
WDATA.lens = [["n", "📥", "needs you", ""], ["a", A, "accept", A], ["q", "💬", "Q", "💬"], ["x", "🧪", "device test", "🧪"], ["p", "🧠", "plan", "🧠"],
              ["w", "⏳", "doing", ""], ["e", "👀", "eval", ""], ["m", "🏔️", "milestones", ""], ["b", "🔵", "backlog", ""]];
WDATA.areas[2].items = [it("n", "pick one", "💬"), wit("e", "built, your turn · 0/1 ☑", "k-eval", A), wit("w", "legacy look", "k-w1", A), wit("w", "phone test", "k-w2", "🧪"),
                        wit("b", "ask in backlog", "k-b1", "💬"), wit("b", "vague plan", "k-b2", "🧠"), wit("e", "bot still checks · 0/1 ☑", "k-e2"), wit("w", "plain doing", "k-w3"), wit("m", "ms", "k-m"), wit("b", "plain back", "k-b3")];
let z = wpage(); z.M.open("demo");
const chipN = (l) => z.R.querySelector(`.kbm-chip[data-l="${l}"] b`).textContent;
ok(z.R.querySelectorAll(".kbm-chip").length === 10 && [..."naqxpwemb"].map(chipN).join(" ") === "6 2 2 1 1 4 1 1 6",
  "10 lens chips, map-wide: all · 📥 6 = 🫴 2 + 💬 2 + 🧪 1 + 🧠 1 · ⏳ 4 · 👀 1 (bot part only) · 🏔️ 1 · 🔵 6");
const secs = () => [...z.P.querySelectorAll("section")].map((s) => s.querySelector("h4").textContent.replace(/\s+\d+$/, "") + ":" + s.querySelectorAll("li[data-j]").length);
ok(secs().join(" | ") === `${A} accept:2 | 💬 Q:2 | 🧪 device test:1 | 🧠 plan:1 | ⏳ doing:1 | 👀 eval:1 | 🏔️ milestones:1 | 🔵 backlog:1`, `panel groups, hot first (${secs().join(" | ")})`);
ok(z.P.querySelectorAll("li[data-j]").length === 10 && new Set([...z.P.querySelectorAll("li[data-j]")].map((l) => l.getAttribute("data-j"))).size === 10, "every row sits in exactly 1 group");
ok(rowOf(z.P, "legacy look").closest("section").querySelector("h4").textContent.includes("accept") && rowOf(z.P, "ask in backlog").closest("section").querySelector("h4").textContent.includes("Q"),
  "a row that waits on the owner sits under its kind, whatever its section (legacy 👀 lead in ⏳ -> accept · 💬 in 🔵 -> Q)");
ok(z.P.querySelectorAll(".c button").length === 8 && !z.P.querySelector('.c button[data-l="n"]'), "panel count tiles = the 8 groups (📥 = their sum, not a tile)");
z.M.setLens("a");
ok(z.P.querySelectorAll("li[data-j]").length === 2 && z.R.getAttribute("data-lens") === "a", "🫴 lens -> only the 2 accept rows");
z.M.setLens("e");
ok(z.P.querySelectorAll("li[data-j]").length === 1 && rowOf(z.P, "bot still checks"), "👀 lens -> eval the bot still checks, without the accept ones (the split)");
z.M.setLens("w");
ok(z.P.querySelectorAll("li[data-j]").length === 3, "⏳ lens = the whole section (3), kinds included");
z.M.setLens("");
z.S.items["k-eval"] = { text: "built, your turn", sec: "👀", sub: ["    - [ ] " + OWN + " looks right"] };
z.M.setTray(z.M.items("demo").findIndex((i) => i.k === "k-eval")); await flush();
const zb = z.P.querySelector('.kbm-tray input[data-sub="0"]'); zb.checked = true; zb.dispatchEvent(new z.W.Event("change", { bubbles: true })); await flush();
ok(rowOf(z.P, "built, your turn").closest("section").querySelector("h4").textContent.includes("eval") && chipN("a") === "1" && chipN("e") === "2",
  "tick the last owner box -> the row leaves 🫴 accept for 👀 eval · chips recount");
clickB(z.W, z.P.querySelector('.kbm-tray [data-to="d"]')); await flush();
ok(!z.M.items("demo").some((i) => i.k && i.t.startsWith("built, your turn")) && chipN("e") === "1", "… then -> ✔️ done = accept flow, start to end on the map");
const zDone = () => [...z.P.querySelectorAll(".kbm-done li a")].map((a) => a.textContent);
const zN0 = zDone().length;
ok(zDone()[0].startsWith("built, your turn"), "… + tops the ✔️ done list");
clickB(z.W, z.P.querySelector('.log [data-act="undo"]')); await flush();
ok(z.S.calls.at(-1).body.op === "undo" && z.M.items("demo").some((i) => i.t.startsWith("built, your turn"))
   && zDone().length === zN0 - 1 && !zDone().some((t) => t.startsWith("built, your turn")), "↶ undo -> row back in eval · ✔️ done list restored (snapshot)");
}

console.log(`\n${fail ? "✗" : "✔"} ${pass} passed · ${fail} failed`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/* test_kb_plot.mjs — jsdom test for site/assets/kb_plot.js (interactive charts): day / week / month buckets ·
   by group (top 6 + grey "+N more") / by kind · metric column · drill filter · vendored lib path · no plotly needed (pure fns)
     node test_kb_plot.mjs        # jsdom: npm i jsdom
   Exit: 0 pass (or skip without jsdom) · 1 fail */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.resolve(HERE, "../site/assets");
const SRC = fs.readFileSync(path.join(ASSETS, "kb_plot.js"), "utf8");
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

const dom = new jsdom.JSDOM("<body></body>", { runScripts: "outside-only", url: "http://kb.test/dash.html" });
dom.window.eval(SRC);
const P = dom.window.KBPlot;
// 2026-11-30 = Mon · 10 days · 8 groups (rank 0-7) · kinds: alpha (slot 2) · beta (slot 1) · metrics: cost (col 3) · size (col 4) · count (col 5)
const groups = ["g0", "g1", "g2", "g3", "g4", "g5", "g6", "g7"];
const v = [];
groups.forEach((c, i) => { v.push([0, i, 0, 10 - i, 100, 1]); v.push([9, i, 1, 1, 50, 2]); });   // day 0 (Mon 11-30) + day 9 (Wed 12-09)
const D = { d0: "2026-11-30", n: 10, groups, kinds: ["Alpha", "Beta"], slot: [2, 1],
            metrics: [["cost", 3, "$"], ["size", 4, ""], ["count", 5, ""]], v };

const day = P.series(D, { g: "d", split: "group", m: 0, f: null });
ok(day.x.length === 10 && day.x[0] === "2026-11-30" && day.x[9] === "2026-12-09", `day: 10 continuous buckets, empty days kept (${day.x.length})`);
ok(day.series.length === 7 && day.series.slice(0, 6).map((x) => x.name).join() === "g0,g1,g2,g3,g4,g5",
   `by group: top 6 by rank + 1 rest (${day.series.map((x) => x.name)})`);
const rest = day.series[6];
ok(rest.key === "rest" && rest.name === "+2 more" && rest.y[0] === (10 - 6) + (10 - 7) && rest.rest.join() === "g6,g7", `rest = grey "+2 more" = g6 + g7 summed (${rest.y[0]})`);
ok(day.series[0].y[0] === 10 && day.series[0].y[9] === 1 && day.series[0].y[3] === 0, "g0: 10 on day 0 · 1 on day 9 · 0 between");
const wk = P.series(D, { g: "w", split: "group", m: 0, f: null });
ok(wk.x.join() === "2026-11-30,2026-12-07" && wk.series[0].y.join() === "10,1", `week: Monday-based buckets (${wk.x})`);
const mo = P.series(D, { g: "m", split: "group", m: 0, f: null });
ok(mo.x.join() === "2026-11-01,2026-12-01" && mo.series[0].y.join() === "10,1", `month: 1st-of-month buckets (${mo.x})`);
const byK = P.series(D, { g: "d", split: "kind", m: 0, f: null });
ok(byK.series.map((x) => x.name).join() === "Alpha,Beta" && byK.series[0].y[0] === 10 + 9 + 8 + 7 + 6 + 5 + 4 + 3 && byK.series[1].y[9] === 8,
   "by kind: Alpha = all groups' day-0 cost · Beta = 8 x 1 on day 9 · no rest bucket");
const out = P.series(D, { g: "d", split: "kind", m: 1, f: null });
const turns = P.series(D, { g: "d", split: "kind", m: 2, f: null });
ok(out.series[0].y[0] === 800 && turns.series[1].y[9] === 16, "metric switch: size = col 4 · count = col 5");
const drill = P.series(D, { g: "d", split: "kind", m: 0, f: { dim: "group", i: 7 } });
ok(drill.series.length === 2 && drill.series[0].y[0] === 3 && drill.series[1].y[9] === 1, "drill group g7 -> its kinds only (Alpha 3 · Beta 1)");
const drillK = P.series(D, { g: "d", split: "group", m: 0, f: { dim: "kind", i: 1 } });
ok(drillK.series.length === 7 && drillK.series[6].key === "rest" && drillK.series[2].idx === 2 && drillK.series[0].y[9] === 1,
   "drill kind Beta -> groups (top 6 + rest, no cycled hue), idx = global rank (colour stays)");
const pg2 = P.series(D, { g: "d", split: "group", m: 0, f: null, off: 6 });
ok(pg2.series.map((x) => x.name).join() === "g6,g7" && pg2.series[0].idx === 6, `tap grey -> page 2 = groups 7-12 (here g6 · g7), no rest (${pg2.series.map((x) => x.name)})`);
const z = { ...D, v: D.v.concat([[3, 0, 1, 0, 0, 0]]) };
ok(P.series(z, { g: "d", split: "kind", m: 0, f: { dim: "group", i: 0 } }).series.every((x) => x.y.some((y) => y)), "all-zero series dropped (no empty legend entry)");
const D1 = { d0: "2026-11-30", n: 2, groups: ["only"], kinds: ["k"], slot: [1], v: [[0, 0, 0, 7]] };
ok(P.series(D1, { g: "d", split: "group", m: 0, f: null }).series[0].y[0] === 7, "no metrics given -> one default metric in col 3");
const pts = [["g0", 10], ["g1", 0], ["g2", 5], ["rest", 3]].map(([m, y]) => ({ y, data: { meta: m } }));
ok(P.pick(pts, 4) === "g0" && P.pick(pts, 12) === "g2" && P.pick(pts, 16.5) === "rest" && P.pick(pts, 30) === null,
   "x-unified click: segment under the pointer by stacked y (bottom g0 · g2 · rest on top · above = none)");
for (const [bad, why] of [['{"d0":"2026-11-30","n":2,"crews":["a"],"v":[]}', "other field names"], ["[]", "a list"], ["{oops", "broken json"]]) {
  const errs = [], vc = new jsdom.VirtualConsole(); vc.on("jsdomError", (e) => errs.push(e.message)); vc.on("warn", () => {});
  const d = new jsdom.JSDOM(`<body><div class="kb-plot"><script type="application/json" class="kb-plot-data">${bad}</script></div><p>rest</p></body>`,
    { runScripts: "outside-only", url: "http://kb.test/dash.html", virtualConsole: vc });
  let threw = "";
  try { d.window.eval(SRC); d.window.document.dispatchEvent(new d.window.Event("DOMContentLoaded")); } catch (e) { threw = e.message; }
  ok(!threw && !errs.length && !d.window.document.querySelector(".kb-tl-ctl"), `chart data with ${why} -> no chart, no error (${threw || errs[0] || "clean"})`);
}
ok(P.vend.endsWith("vendor/plotly-cartesian-4.3.1.min.js"), `lib path = vendored, no CDN (${P.vend})`);
ok(fs.existsSync(path.join(ASSETS, "vendor/plotly-cartesian-4.3.1.min.js")), "vendored plotly file exists (pinned 4.3.1)");
const yml = fs.readFileSync(path.join(HERE, "../site/mkdocs.yml"), "utf8");
ok(/assets\/kb_plot\.js/.test(yml) && !/plotly/.test(yml.split("extra_javascript")[1].split("\n\n")[0].replace(/#.*$/gm, "")),
   "mkdocs loads kb_plot.js on every page · plotly itself NOT (lazy, only pages with a chart)");

console.log(`\n${fail ? "✗ " + fail + " fail" : "✔ all pass"} (${pass} ok)`);
process.exit(fail ? 1 : 0);

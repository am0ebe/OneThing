/* kb_plot.js — interactive over-time stacked bar charts
   wakes only on a page with a .kb-plot, then loads the vendored plotly.js once (assets/vendor, pinned, no CDN)
   data = <script type=application/json class=kb-plot-data>
     {d0: "YYYY-MM-DD", n: days, groups: [names, ranked], kinds: [names], slot: [colour slot per kind, 0 = grey],
      glabel: "group", klabel: "kind",                         // optional: names of the two split dimensions
      metrics: [["label", column, "prefix"], ...],             // optional, default [["value", 3, ""]]
      v: [[day index, group index, kind index, metric values ...]]}
   ctl row: day · week · month | by group <-> by kind | metric | drill chip · tap a bar = drill (group -> its kinds · kind -> its groups)
   colours: kinds = fixed --kb-cat slots · groups = rank in the whole window (stable under filters) · rest = grey
   pure fns on window.KBPlot (jsdom test: tests/test_kb_plot.mjs) */
(function () {
  "use strict";
  var SRC = (document.currentScript && document.currentScript.src) ||
    (document.querySelector('script[src*="kb_plot.js"]') || {}).src || "assets/kb_plot.js";
  var VEND = SRC.replace(/kb_plot\.js[^/]*$/, "vendor/plotly-cartesian-4.3.1.min.js");
  var TOPN = 6, MET0 = [["value", 3, ""]];
  var GR = [["d", "day"], ["w", "week"], ["m", "month"]];
  var loading = null;

  function usable(D) { return !!D && !!D.d0 && D.n > 0 && [D.groups, D.kinds, D.v].every(Array.isArray); }   // else: page stays, no half-drawn chart
  function mets(D) { return D.metrics && D.metrics.length ? D.metrics : MET0; }
  function pad(n) { return ("0" + n).slice(-2); }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dayOf(D, i) { var a = D.d0.split("-"); return new Date(+a[0], +a[1] - 1, +a[2] + i); }
  function bucket(d, g) {                                   // day -> bucket start (ISO) · w = Mon · m = 1st
    if (g === "w") { d = new Date(d); d.setDate(d.getDate() - (d.getDay() + 6) % 7); }
    else if (g === "m") d = new Date(d.getFullYear(), d.getMonth(), 1);
    return iso(d);
  }

  /* D + state {g, split: "group"|"kind", m: metric index, f: null|{dim, i}} -> {x: [bucket iso], series: [{key, name, idx, rest, y: []}]} */
  function series(D, st) {
    var xs = [], xi = {}, k;
    for (var i = 0; i < D.n; i++) { k = bucket(dayOf(D, i), st.g); if (!(k in xi)) { xi[k] = xs.length; xs.push(k); } }
    var col = mets(D)[st.m][1], dim = st.split === "group" ? 1 : 2, fdim = st.f ? (st.f.dim === "group" ? 1 : 2) : -1;
    var names = dim === 1 ? D.groups : D.kinds, acc = {};
    D.v.forEach(function (r) {
      if (fdim >= 0 && r[fdim] !== st.f.i) return;
      var s = r[dim], b = xi[bucket(dayOf(D, r[0]), st.g)];
      (acc[s] = acc[s] || xs.map(function () { return 0; }))[b] += r[col];
    });
    var keys = Object.keys(acc).map(Number).sort(function (a, b) { return a - b; });   // groups: index = rank · kinds: fixed order
    var out = [], rest = null, off = st.off || 0;
    keys.forEach(function (s) {
      if (!acc[s].some(function (v) { return v; })) return;    // all-zero in this metric -> no legend entry
      if (dim === 1 && s < off) return;                         // paged past (tap "+N more" -> groups off+1 … off+N)
      if (dim === 1 && s >= off + TOPN) {                       // more than N groups -> 1 grey "+N more" (no cycled hue)
        if (!rest) rest = { key: "rest", name: "", idx: -1, rest: [], y: xs.map(function () { return 0; }) };
        rest.rest.push(D.groups[s]); acc[s].forEach(function (v, j) { rest.y[j] += v; });
      } else out.push({ key: (dim === 1 ? "g" : "k") + s, name: names[s], idx: s, y: acc[s] });
    });
    if (rest) { rest.name = "+" + rest.rest.length + " more"; out.push(rest); }
    return { x: xs, series: out };
  }

  function css(v, dflt) { var s = getComputedStyle(document.body).getPropertyValue(v).trim(); return s || dflt; }
  function colour(D, st, s) {
    if (s.idx < 0) return css("--kb-viz-ink", "#888");
    if (st.split === "kind") return (D.slot || [])[s.idx] ? css("--kb-cat-" + D.slot[s.idx], "#888") : css("--kb-viz-ink", "#888");
    return css("--kb-cat-" + (s.idx - (st.off || 0) + 1), "#888");   // group rank 0-5 (on page) = slot 1-6 · a drilled view keeps it
  }
  function fmt(D, m, v) {
    var p = mets(D)[m][2] || "";
    return p ? p + (v >= 10 ? Math.round(v).toLocaleString() : v.toFixed(1))
      : v >= 1e6 ? (v / 1e6).toFixed(1) + " M" : v >= 1e4 ? Math.round(v / 1e3) + " k" : Math.round(v).toLocaleString();
  }

  function draw(el) {
    var D = el.__D, st = el.__st, S = series(D, st), ink = css("--kb-viz-ink", "#999"), pre = mets(D)[st.m][2] || "";
    var traces = S.series.map(function (s) {
      var c = colour(D, st, s), opa = s.idx < 0 || (st.split === "kind" && !(D.slot || [])[s.idx]) ? 0.45 : 1;
      return { type: "bar", x: S.x, y: s.y, name: s.name, meta: s.key, marker: { color: c, opacity: opa, line: { width: 0 } },
        customdata: s.y.map(function (v) { return fmt(D, st.m, v); }),
        hovertemplate: "%{customdata}<extra>" + s.name.replace(/</g, "") + "</extra>" };
    });
    var tot = S.x.map(function (_, j) { return S.series.reduce(function (a, s) { return a + s.y[j]; }, 0); });
    var last = S.x.length - 1, span = { d: 45, w: 16, m: 12 }[st.g];
    var layout = {
      barmode: "stack", bargap: st.g === "d" ? 0.12 : 0.2, hovermode: "x unified", dragmode: "zoom", showlegend: true,
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", height: 300,
      margin: { l: 44, r: 8, t: 8, b: 30 }, font: { family: css("--kb-font", "sans-serif"), size: 11, color: ink },
      hoverlabel: { bgcolor: css("--kb-surface-2", "#222"), bordercolor: css("--kb-border-color", "#555"), font: { color: css("--kb-ink", "#eee") } },
      legend: { orientation: "h", y: -0.14, x: 0, font: { size: 11 }, traceorder: "normal", itemclick: "toggle", itemdoubleclick: "toggleothers" },
      xaxis: { type: "date", range: [S.x[Math.max(0, last - span + 1)], S.x[last]].map(function (x, i) {    // newest end, zoom out = drag/double-tap
                 var d = new Date(x); d.setHours(i ? 36 : -12); return d.getTime(); }),
               showgrid: false, linecolor: ink, tickfont: { size: 10 }, hoverformat: st.g === "m" ? "%b %Y" : st.g === "w" ? "w of %b %d" : "%a %b %d" },
      yaxis: { fixedrange: true, gridcolor: "rgba(128,128,128,.18)", zeroline: false, tickprefix: pre, tickformat: pre ? ",.0f" : "~s" },
      annotations: tot[last] ? [{ x: S.x[last], y: tot[last], text: "<b>" + fmt(D, st.m, tot[last]) + "</b>", showarrow: false, yshift: 9, font: { size: 11, color: ink } }] : []
    };
    window.Plotly.react(el.__div, traces, layout, { displayModeBar: false, responsive: true, doubleClick: "reset" });
    chips(el, S);
  }

  function dimName(D, dim) { return dim === "group" ? (D.glabel || "group") : (D.klabel || "kind"); }

  function chips(el, S) {
    var st = el.__st, D = el.__D, c = el.__chip, h = "";
    if (st.f) h += '<button type="button" class="on" data-x="f">✕ ' +
      (st.f.dim === "group" ? D.groups[st.f.i] : D.kinds[st.f.i]).replace(/[&<>]/g, "") + " only</button>";
    if (st.off) h += '<button type="button" class="on" data-x="o">✕ ' + dimName(D, "group") + "s " + (st.off + 1) + "–" + (st.off + TOPN) + "</button>";
    c.innerHTML = h || '<span class="hint">tap a bar = drill · tap grey = next ' + TOPN + " " + dimName(D, "group") + "s</span>";
  }

  function ctl(el) {
    var st = el.__st, D = el.__D, grp = function (name, opts, cur) {
      return '<span class="g" data-g="' + name + '">' + opts.map(function (o) {
        return '<button type="button" data-v="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' class="on"' : "") + ">" + o[1] + "</button>"; }).join("") + "</span>";
    };
    el.__ctl.innerHTML = grp("g", GR, st.g) +
      grp("split", [["group", "by " + dimName(D, "group")], ["kind", "by " + dimName(D, "kind")]], st.split) +
      (mets(D).length > 1 ? grp("m", mets(D).map(function (m, i) { return [i, m[0]]; }), st.m) : "");
  }

  function init(el) {
    if (el.__kb) return; el.__kb = 1;
    var js = el.querySelector("script.kb-plot-data"); if (!js) return;
    try { el.__D = JSON.parse(js.textContent); } catch (e) { return; }
    if (!usable(el.__D)) { console.warn("kb-plot: data needs d0, n, groups[], kinds[], v[]; chart skipped"); return; }
    el.__st = { g: "d", split: "group", m: 0, f: null };
    el.__ctl = document.createElement("div"); el.__ctl.className = "kb-tl-ctl";
    el.__chip = document.createElement("span"); el.__chip.className = "kb-plot-chip";
    el.__div = document.createElement("div"); el.__div.className = "kb-plot-c";
    el.appendChild(el.__ctl); el.appendChild(el.__chip); el.appendChild(el.__div);
    ctl(el);
    el.__ctl.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var g = b.parentNode.getAttribute("data-g"), v = b.getAttribute("data-v");
      if (g === "split") { el.__st.split = v; el.__st.f = null; el.__st.off = 0; } else if (g === "m") el.__st.m = +v; else el.__st.g = v;
      ctl(el); draw(el);
    });
    el.__chip.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-x]"); if (!b) return;
      if (b.getAttribute("data-x") === "o") el.__st.off = 0;
      else { var f = el.__st.f; el.__st.f = null; el.__st.split = f.dim; }            // back to the view you drilled from
      ctl(el); draw(el);
    });
    load().then(function () {
      draw(el);
      if (window.ResizeObserver) new ResizeObserver(function () {          // panel in a closed tab = 0 wide -> fit when it opens
        if (el.__div.offsetWidth) window.Plotly.Plots.resize(el.__div);
      }).observe(el.__div);
      el.__div.on("plotly_click", function (ev) {
        var k = hit(el, ev); if (!k) return;
        if (k === "rest") { el.__st.off = (el.__st.off || 0) + TOPN; draw(el); return; }   // grey -> next N groups
        if (el.__st.f) return;
        el.__st.f = { dim: k[0] === "g" ? "group" : "kind", i: +k.slice(1) };
        if (k[0] === "g") el.__st.off = 0;
        el.__st.split = k[0] === "g" ? "kind" : "group"; ctl(el); draw(el);
      });
    }, function () { el.__chip.innerHTML = '<span class="hint">⚠️ chart lib did not load (' + VEND.split("/").pop() + ")</span>"; });
    new MutationObserver(function () { if (window.Plotly) draw(el); })                 // day <-> night: recolour from the tokens
      .observe(document.body, { attributes: true, attributeFilter: ["data-md-color-scheme"] });
  }

  /* x-unified click = every trace at that x (bottom first) -> the segment under the pointer = pick(points, y of the pointer) */
  function pick(pts, y) {
    var acc = 0, hit = null;
    pts.forEach(function (p) {
      var v = +p.y || 0; if (!v || hit) return;
      if (y <= acc + v) hit = p.data.meta;
      acc += v;
    });
    return hit;                                                  // above the stack = no drill
  }
  function hit(el, ev) {
    var pts = (ev.points || []).filter(function (p) { return p.data.visible !== "legendonly"; })
      .sort(function (a, b) { return a.curveNumber - b.curveNumber; });           // = stack order, bottom first
    if (pts.length === 1) return pts[0].data.meta;
    var fl = el.__div._fullLayout, e = ev.event, r = el.__div.getBoundingClientRect();
    if (!fl || !e || e.clientY == null) return null;
    var ya = fl.yaxis, px = e.clientY - r.top - fl._size.t;                       // px down from the plot area's top
    return pick(pts, ya.range[1] - px / ya._length * (ya.range[1] - ya.range[0]));
  }

  function load() {
    if (window.Plotly) return Promise.resolve();
    return loading = loading || new Promise(function (ok, bad) {
      var s = document.createElement("script"); s.src = VEND; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
  }

  function start() { Array.prototype.forEach.call(document.querySelectorAll(".kb-plot"), init); }
  window.KBPlot = { series: series, bucket: bucket, pick: pick, init: start, vend: VEND };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  if (window.document$ && window.document$.subscribe) window.document$.subscribe(start);   // Material instant nav
})();

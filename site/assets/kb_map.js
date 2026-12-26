/* kb_map.js — map: the whole KB from above, on 1 canvas.
   the owner in the middle · every area = 1 island at a fixed bearing (areas = inner ring, projects = outer ring)
   · every open item = 1 dot around it (inner rows = hot, outer = backlog).
   hover = info · click = fly in + panel with every item · drag = move · wheel / pinch = zoom · lens chip = 1 question, map-wide
   · Esc / ✕ / click outside = close. Flattened to 2D: clarity before effects.

   data = <script type="application/json" class="kb-map-data"> inside .kb-map (kbpages.render_map) · no JS = the plain list stays.
   test hooks: window.KBMAP.init() · root.__kbm (state · pos · dotPos · open · close · setLens · home · tick) */
(function () {
  "use strict";
  var TAU = Math.PI * 2;
  var OWNER = (window.KBKIT || {}).owner || "🙋";
  var HUB = 17, ROW0 = 9, ROW = 7.6, PITCH = 8.6, GAP = 34, LABEL = 70;   // world px: hub disc · first dot row · row step · dot pitch · room between islands · slot for a ring's name
  var RAD = { n: 3.3, w: 3.3, e: 3.1, m: 3.6, b: 2.3 };
  var NAME = { n: "asks " + OWNER, w: "doing", e: "eval", m: "milestone", b: "backlog" };
  var MOJI = { n: "💬", w: "⏳", e: "👀", m: "🏔️", b: "🔵" };
  var GROUP = { life: "area", pr: "project", cold: "parked project" };
  var EMOJI = '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
  var ICON = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🗺️</text></svg>');

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  var SECS = [["w", "⏳", "doing"], ["e", "👀", "eval"], ["b", "🔵", "backlog"], ["d", "✔️", "done"]];   // where a row can go = the todo's sections
  var ORD = { n: 0, w: 1, e: 2, m: 3, b: 4 }, TXT = 160;
  /* md item line -> the 1 plain line the panel shows (= mkdeck.clean) */
  function plain(t, w) {
    t = String(t == null ? "" : t).replace(/\[🔗\s*([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|`|~~|<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    return w && t.length > w ? t.slice(0, w - 1).replace(/\s+$/, "") + "…" : t;
  }
  function boxes(sub) { return (sub || []).map(function (s) { var m = /^\s*- \[( |x|X)\]\s*(\S*)/.exec(s); return m ? [m[1] === " ", m[2]] : null; }).filter(Boolean); }

  /* dots of 1 island: concentric rows, filled clockwise from 12 o'clock in the given order (hot first) -> [{x, y}] + island radius */
  function pack(n) {
    var out = [], k = 0, left = n, r = HUB + ROW0;
    while (left > 0) {
      var cap = Math.floor(TAU * r / PITCH), take = Math.min(cap, left);
      for (var j = 0; j < take; j++) { var a = -Math.PI / 2 + j / cap * TAU; out.push({ x: r * Math.cos(a), y: r * Math.sin(a) }); }
      left -= take; k++; r = HUB + ROW0 + k * ROW;
    }
    return { pts: out, cr: n ? HUB + ROW0 + (k - 1) * ROW + 5 : HUB + 4 };
  }
  /* 1 ring = an ellipse (sx·R, sy·R) · every island gets a slot as wide as itself, laid clockwise from 12 o'clock
     -> same order + same side of the map every day (the eye learns the spot) · R grows until all slots fit */
  function ringPlace(list, rmin, sx, sy) {
    var N = 360, i, a, need = LABEL, cum = [0], px = [], py = [];
    list.forEach(function (h) { need += 2 * h.cr + GAP; });
    for (i = 0; i <= N; i++) {
      a = -Math.PI / 2 + i / N * TAU; px.push(sx * Math.cos(a)); py.push(sy * Math.sin(a));
      if (i) cum.push(cum[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1]));
    }
    var R = Math.max(rmin, need * 1.06 / cum[N]), unit = cum[N] / need, at = LABEL / 2, k = 0;
    list.forEach(function (h) {
      var s = (at + h.cr + GAP / 2) * unit; at += 2 * h.cr + GAP;
      while (k < N - 1 && cum[k + 1] < s) k++;
      var f = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
      h.hx = R * (px[k] + (px[k + 1] - px[k]) * f); h.hy = R * (py[k] + (py[k + 1] - py[k]) * f);
    });
    return R;
  }

  function KbMap(root) {
    var data;
    try { data = JSON.parse(root.querySelector(".kb-map-data").textContent); } catch (e) { return; }
    if (!data || !data.areas || !data.areas.length) return;
    root.classList.add("js");
    var LENS = data.lens || [], KIND = {}, ACCEPT = data.accept || "👀", FILES = data.files || [];
    LENS.forEach(function (l) { if (l[3]) KIND[l[0]] = l[3]; });     // lens with a 4th field = 1 needs kind (accept · question · device test · plan)
    var SPLIT = Object.keys(KIND).length > 0;                        // accept <-> eval = 2 groups, not 1
    /* lens: "" all · n = anything that waits on the owner · a kind lens = that kind · e = eval not yet handed to the owner · else = the todo section */
    function hits(it, lens) {
      if (!lens) return true;
      if (lens === "n") return !!it.n;
      if (KIND[lens]) return it.n === KIND[lens];
      if (lens === "e" && SPLIT) return it.s === "e" && it.n !== ACCEPT;
      return it.s === lens;
    }
    function isNeed(l) { return l === "n" || !!KIND[l]; }
    function group(it) {                                             // the 1 panel section a row sits in
      if (SPLIT && it.n) for (var k in KIND) if (KIND[k] === it.n) return k;
      return it.s;
    }
    var GROUPS = SPLIT ? LENS.filter(function (l) { return l[0] !== "n"; }) : LENS;
    var hubs = data.areas.map(function (a, i) {
      var p = pack(a.items.length), c = {};
      LENS.forEach(function (l) { c[l[0]] = a.items.filter(function (it) { return hits(it, l[0]); }).length; });
      return { i: i, a: a, id: a.id, pts: p.pts, cr: p.cr, c: c, x: 0, y: 0, hx: 0, hy: 0, bloom: 0, dim: 1 };
    });
    var byId = {}; hubs.forEach(function (h) { byId[h.id] = h; });
    var tot = {}; LENS.forEach(function (l) { tot[l[0]] = hubs.reduce(function (s, h) { return s + h.c[l[0]]; }, 0); });
    var nOpen = hubs.reduce(function (s, h) { return s + h.a.items.length; }, 0);

    /* ── dom ─────────────────────────────────────────────────────────── */
    var bar = el("div", "kbm-bar"), stage = el("div", "kbm-stage"), cv = el("canvas"), tip = el("div", "kbm-tip"),
        panel = el("aside", "kbm-panel"), ctl = el("div", "kbm-ctl"), hint = el("p", "kbm-hint");
    bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "lens: colour the map by 1 question");
    var chips = [["", "", "all", nOpen]].concat(LENS.map(function (l) { return [l[0], l[1], l[2], tot[l[0]]]; })).map(function (l) {
      var b = el("button", "kbm-chip" + (l[0] ? " k-" + l[0] : ""), (l[1] ? esc(l[1]) + " " : "") + esc(l[2]) + " <b>" + l[3] + "</b>");
      b.type = "button"; b.setAttribute("data-l", l[0]); b.setAttribute("aria-pressed", l[0] ? "false" : "true");
      b.addEventListener("click", function () { setLens(lens === l[0] ? "" : l[0]); });
      bar.appendChild(b); return b;
    });
    cv.setAttribute("role", "img");
    cv.setAttribute("aria-label", "map: " + hubs.length + " areas around " + OWNER + ", 1 dot per open item (" + nOpen + "). The list below the map holds the same areas as links.");
    tip.hidden = true; panel.hidden = true; panel.setAttribute("aria-live", "polite"); panel.setAttribute("aria-label", "area details");
    [["−", "zoom out", function () { zoomBy(1 / 1.5); }], ["⌂", "whole map", function () { close(); home(); }], ["+", "zoom in", function () { zoomBy(1.5); }]].forEach(function (b) {
      var x = el("button", "", b[0]); x.type = "button"; x.title = b[1]; x.setAttribute("aria-label", b[1]); x.addEventListener("click", b[2]); ctl.appendChild(x);
    });
    var full = false, fullBtn = el("button", "kbm-fullb", "⛶");
    fullBtn.type = "button"; fullBtn.title = "fill the window"; fullBtn.setAttribute("aria-label", "fill the window"); fullBtn.setAttribute("aria-pressed", "false");
    fullBtn.addEventListener("click", function () { setFull(!full); }); ctl.appendChild(fullBtn);
    hint.textContent = "hover = info · click an area or a dot = open it · drag = move · wheel / pinch = zoom · Esc or a click outside = close · ← → = next area · ⋯ on a row = edit · answer · move (or drag it) · ctrl+z = undo";
    stage.appendChild(cv); stage.appendChild(tip); stage.appendChild(panel); stage.appendChild(ctl);
    root.insertBefore(bar, root.firstChild); root.insertBefore(stage, bar.nextSibling); root.insertBefore(hint, stage.nextSibling);
    var g = cv.getContext ? cv.getContext("2d") : null;
    var RM = !g || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) || /[?&]still/.test(location.search);

    /* ── state ───────────────────────────────────────────────────────── */
    var W = 1000, H = 640, dpr = 1, phone = false, COL = {}, FONT = "sans-serif", REM = 1, LFONT = "600 11px ";
    var cam = { x: 0, y: 0, z: 1 }, goal = { x: 0, y: 0, z: 1 }, fit = { x: 0, y: 0, z: 1 }, back = null, moved = false;
    var lens = "", sel = null, hov = null, hot = -1, pick = -1, born = RM ? 1 : 0, t = 0, lensMix = 0, rings = [];

    function colors() {
      var cs = getComputedStyle(root), v = function (n, d) { return (cs.getPropertyValue(n) || "").trim() || d; };
      COL = { n: v("--kbm-n", "#ff7d5c"), w: v("--kbm-w", "#f2a93b"), e: v("--kbm-e", "#3cc4b4"), m: v("--kbm-m", "#e7efe6"), b: v("--kbm-b", "#6f8a80"),
              ink: v("--kb-ink", "#e7efe6"), mut: v("--kb-ink-muted", "#8ea69a"), line: v("--kb-border-color", "#2a3d35"),
              surf: v("--kb-surface-2", "#1d2f28"), acc: v("--kb-accent", "#b9e873"), heart: v("--kbm-n", "#ff7d5c") };
      FONT = v("--kb-font", "system-ui, sans-serif");
      REM = clamp((parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16, 1, 1.3);   // the site grows its text on wide screens -> names follow
      LFONT = "600 " + 11 * REM + "px ";
    }
    function layout() {
      var asp = W / Math.max(H, 1), sx = asp >= 1 ? clamp(asp * 0.86, 1, 2.1) : 1, sy = asp < 1 ? clamp(0.86 / asp, 1, 1.8) : 1;
      var life = hubs.filter(function (h) { return h.a.g === "life"; }), pr = hubs.filter(function (h) { return h.a.g !== "life"; });
      var mx = function (l) { return l.reduce(function (m, h) { return Math.max(m, h.cr); }, 0); };
      var R1 = ringPlace(life, 92, sx, sy), R2 = ringPlace(pr, life.length ? R1 + mx(life) + mx(pr) + GAP : 150, sx, sy);
      rings = [];
      if (life.length) rings.push({ rx: R1 * sx, ry: R1 * sy, label: "areas" });
      if (pr.length) rings.push({ rx: R2 * sx, ry: R2 * sy, label: "projects" });
      var x0 = -40, x1 = 40, y0 = -40, y1 = 40;
      hubs.forEach(function (h) { x0 = Math.min(x0, h.hx - h.cr); x1 = Math.max(x1, h.hx + h.cr); y0 = Math.min(y0, h.hy - h.cr); y1 = Math.max(y1, h.hy + h.cr + 20); });
      fit = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: clamp(Math.min((W - 24) / (x1 - x0), (H - 24) / (y1 - y0)), 0.2, 1.7) };
      place();
    }
    function place() { var k = 1 - Math.pow(1 - born, 3); hubs.forEach(function (h) { h.x = h.hx * k; h.y = h.hy * k; }); }
    /* the whole map shows without a scroll: the stage takes what is left of the window under the page's own header rows */
    function fitStage() {
      if (full) { stage.style.height = ""; return; }
      var top = stage.getBoundingClientRect().top + (window.pageYOffset || 0), room = (window.innerHeight || 0) - top - (hint.offsetHeight || 24) - 22;
      if (top > 0 && room > 0) stage.style.height = clamp(room, 380, 1200) + "px";
    }
    function setFull(on) {
      full = !!on; root.classList.toggle("full", full); fullBtn.setAttribute("aria-pressed", full ? "true" : "false");
      fullBtn.title = full ? "back into the page (Esc)" : "fill the window";
      document.documentElement.style.overflow = full ? "hidden" : "";
      keys(); fitStage(); size(); wake();
    }
    function keys() { document.documentElement.classList.toggle("kb-keys", !!sel || full); }   // kb.js yields Esc + ← → while we own them
    function size() {
      var r = stage.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) { W = r.width; H = r.height; }
      phone = W < 700; dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      layout();
      if (sel) focus(sel, true); else if (!moved) { goal.x = cam.x = fit.x; goal.y = cam.y = fit.y; goal.z = cam.z = fit.z; }
    }
    /* the panel covers part of the stage -> the free part is where the map centres */
    function free() {
      if (!sel) return { cx: W / 2, cy: H / 2, w: W, h: H };
      if (phone) { var ph = Math.min(H * 0.56, panel.offsetHeight || H * 0.5); return { cx: W / 2, cy: (H - ph) / 2, w: W, h: H - ph }; }
      var pw = (panel.offsetWidth || 360) + 16; return { cx: (W - pw) / 2, cy: H / 2, w: W - pw, h: H };
    }
    var view = { cx: 500, cy: 320 };
    function sxy(x, y) { return [view.cx + (x - cam.x) * cam.z, view.cy + (y - cam.y) * cam.z]; }
    function wxy(px, py) { return [cam.x + (px - view.cx) / cam.z, cam.y + (py - view.cy) / cam.z]; }

    /* ── draw ────────────────────────────────────────────────────────── */
    function draw() {
      if (!g) return;
      var z = cam.z, i, h;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      // paper grid: moves with the map, so a drag reads as travel
      var step = 44; while (step * z < 26) step *= 2;
      var o = wxy(0, 0), gx0 = Math.floor(o[0] / step) * step, gy0 = Math.floor(o[1] / step) * step;
      g.fillStyle = COL.mut; g.globalAlpha = 0.16;
      for (var gx = gx0; (gx - cam.x) * z + view.cx < W; gx += step) for (var gy = gy0; (gy - cam.y) * z + view.cy < H; gy += step) {
        var q = sxy(gx, gy); g.fillRect(q[0] - 0.6, q[1] - 0.6, 1.2, 1.2);
      }
      g.globalAlpha = 1;
      var c0 = sxy(0, 0), kb = 1 - Math.pow(1 - born, 3);
      rings.forEach(function (r) {
        g.beginPath(); g.ellipse(c0[0], c0[1], r.rx * z * kb, r.ry * z * kb, 0, 0, TAU);
        g.strokeStyle = COL.line; g.globalAlpha = sel ? 0.45 : 0.9; g.lineWidth = 1; g.setLineDash([2, 6]); g.stroke(); g.setLineDash([]);
        g.globalAlpha = (sel ? 0.25 : 0.75) * kb; g.font = LFONT + FONT; g.textAlign = "center"; g.textBaseline = "middle";
        var tw = g.measureText(r.label).width + 12, ty = c0[1] - r.ry * z * kb;
        g.clearRect(c0[0] - tw / 2, ty - 8 * REM, tw, 16 * REM); g.fillStyle = COL.mut; g.fillText(r.label, c0[0], ty);
      });
      g.globalAlpha = 1;
      var hh = hov != null ? hubs[hov] : null, lit = sel || hh;
      if (lit) {                                       // thread owner -> the area you point at, with 1 spark running out
        var p1 = sxy(lit.x, lit.y);
        g.beginPath(); g.moveTo(c0[0], c0[1]); g.lineTo(p1[0], p1[1]); g.strokeStyle = COL.n; g.globalAlpha = 0.28 * lit.bloom; g.lineWidth = 1.2; g.stroke();
        if (!RM) { var k = (t * 0.7) % 1; g.beginPath(); g.arc(c0[0] + (p1[0] - c0[0]) * k, c0[1] + (p1[1] - c0[1]) * k, 2.4, 0, TAU); g.fillStyle = COL.n; g.globalAlpha = 0.9 * lit.bloom * Math.sin(k * Math.PI); g.fill(); }
        g.globalAlpha = 1;
      }
      for (i = 0; i < hubs.length; i++) { h = hubs[i]; if (h !== lit) drawHub(h); }
      if (lit) drawHub(lit);
      drawHeart(c0);
    }
    function drawHub(h) {
      var z = cam.z, p = sxy(h.x, h.y), a = h.dim * (h.a.g === "cold" ? 0.6 : 1) * (0.35 + 0.65 * born), items = h.a.items, n = items.length, j, it;
      if (p[0] < -h.cr * z - 60 || p[0] > W + h.cr * z + 60 || p[1] < -h.cr * z - 60 || p[1] > H + h.cr * z + 60) return;
      var grow = 1 + 0.05 * h.bloom, breathe = RM ? 1 : 1 + 0.07 * Math.sin(t * 2.6);
      if (h.bloom > 0.02) {                            // soft halo = "this one"
        var gr = g.createRadialGradient(p[0], p[1], HUB * z, p[0], p[1], (h.cr + 16) * z);
        gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.5, COL.acc); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.globalAlpha = 0.10 * h.bloom; g.fillStyle = gr; g.beginPath(); g.arc(p[0], p[1], (h.cr + 16) * z, 0, TAU); g.fill();
      }
      ["b", "m", "e", "w", "n"].forEach(function (s) {
        [0, 1].forEach(function (want) {               // 0 = outside the lens (a faint ghost: the pile's size still reads) · 1 = in it
          var any = false;
          g.beginPath();
          for (j = 0; j < n; j++) {
            it = items[j]; if (it.s !== s) continue;
            var m = hits(it, lens) ? 1 : 0; if (m !== want) continue;
            var r = RAD[s] * z * (lens && m ? 1 + 0.25 * lensMix * breathe : 1) * (0.6 + 0.4 * born), x = p[0] + h.pts[j].x * z * grow, y = p[1] + h.pts[j].y * z * grow;
            if (s === "m") { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.25, y); g.lineTo(x, y + r * 1.25); g.lineTo(x - r * 1.25, y); g.closePath(); }
            else { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); }
            any = true;
          }
          if (!any) return;
          g.fillStyle = COL[s]; g.globalAlpha = a * (want ? (s === "b" && !lens ? 0.8 : 1) : 1 - 0.88 * lensMix); g.fill();
        });
      });
      if (isNeed(lens)) {                              // coral ring = waits on the owner (needs lenses only: the default map stays calm)
        g.beginPath();
        for (j = 0; j < n; j++) { it = items[j]; if (!hits(it, lens) || it.s === "n") continue; var rr = (RAD[it.s] + 1.9) * z, xx = p[0] + h.pts[j].x * z * grow, yy = p[1] + h.pts[j].y * z * grow; g.moveTo(xx + rr, yy); g.arc(xx, yy, rr, 0, TAU); }
        g.strokeStyle = COL.n; g.lineWidth = Math.max(1, 1.1 * z); g.globalAlpha = a * lensMix; g.stroke();
      }
      [hot >= 0 && (sel === h || (hov === h.i && !sel)) ? hot : -1, sel === h ? pick : -1].forEach(function (k, which) {
        if (k < 0 || !h.pts[k] || (which && k === hot)) return;      // ring = the dot under the pointer / the hovered row · the dot you clicked
        g.beginPath(); g.arc(p[0] + h.pts[k].x * z * grow, p[1] + h.pts[k].y * z * grow, (RAD[items[k].s] + 4) * z, 0, TAU);
        g.strokeStyle = which ? COL.acc : COL.ink; g.lineWidth = 1.6; g.globalAlpha = 1; g.stroke();
      });
      var R = HUB * z * grow;                          // hub disc + emoji + name
      g.globalAlpha = a; g.beginPath(); g.arc(p[0], p[1], R, 0, TAU); g.fillStyle = COL.surf; g.fill();
      g.strokeStyle = h.bloom > 0.05 ? COL.acc : COL.line; g.lineWidth = 1 + 1.2 * h.bloom; g.stroke();
      g.font = Math.max(8, Math.round(R * 1.05)) + "px " + EMOJI; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = COL.ink;
      g.fillText(h.a.moji, p[0], p[1] + R * 0.07);
      var fs = clamp(12 * Math.sqrt(z), 10.5, 16) * REM, ly = p[1] + h.cr * z * grow + fs * 0.9, cnt = lens ? h.c[lens] : n;
      g.font = "600 " + fs + "px " + FONT; var nw = g.measureText(h.a.name).width;
      g.font = "500 " + (fs - 1) + "px " + FONT; var cw = cnt ? g.measureText(" " + cnt).width : 0, lx = p[0] - (nw + cw) / 2;
      g.textAlign = "left"; g.font = "600 " + fs + "px " + FONT; g.fillStyle = h.bloom > 0.3 ? COL.acc : COL.ink; g.fillText(h.a.name, lx, ly);
      if (cnt) { g.font = "500 " + (fs - 1) + "px " + FONT; g.fillStyle = lens ? (COL[lens] || COL.n) : COL.mut; g.fillText(" " + cnt, lx + nw, ly); }
      g.globalAlpha = 1;
    }
    function drawHeart(c) {
      var z = cam.z, r = 13 * Math.sqrt(z) * (0.5 + 0.5 * born), a = sel ? 0.45 : 1, j;
      var gr = g.createRadialGradient(c[0], c[1], 0, c[0], c[1], r * 5);
      gr.addColorStop(0, COL.heart); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = 0.22 * a; g.fillStyle = gr; g.beginPath(); g.arc(c[0], c[1], r * 5, 0, TAU); g.fill();
      g.beginPath();
      for (j = 0; j <= 32; j++) { var an = j / 32 * TAU, rr = r * (1 + (RM ? 0 : 0.09 * Math.sin(3 * an + t * 1.2) + 0.05 * Math.sin(5 * an - t * 0.9))); g.lineTo(c[0] + rr * Math.cos(an), c[1] + rr * Math.sin(an)); }
      g.closePath(); g.globalAlpha = a; g.fillStyle = COL.heart; g.fill();
      g.font = Math.round(r * 1.15) + "px " + EMOJI; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = COL.ink; g.fillText(OWNER, c[0], c[1] + r * 0.06);
      g.globalAlpha = 1;
    }

    /* ── life: ease camera + blooms · returns true while something still moves ── */
    function tick(dt) {
      t += dt;
      var f = free(), busy = false, kc = RM ? 1 : Math.min(1, dt * 6), d;
      d = f.cx - view.cx; if (Math.abs(d) > 0.3) { view.cx += d * kc; busy = true; } else view.cx = f.cx;
      d = f.cy - view.cy; if (Math.abs(d) > 0.3) { view.cy += d * kc; busy = true; } else view.cy = f.cy;
      ["x", "y", "z"].forEach(function (k) { var e = goal[k] - cam[k]; if (Math.abs(e) > (k === "z" ? 1e-4 : 0.05)) { cam[k] += e * kc; busy = true; } else cam[k] = goal[k]; });
      if (born < 1) { born = Math.min(1, born + dt / 0.9); place(); busy = true; }
      var lm = lens ? 1 : 0; if (Math.abs(lm - lensMix) > 0.01) { lensMix += (lm - lensMix) * (RM ? 1 : Math.min(1, dt * 9)); busy = true; } else lensMix = lm;
      hubs.forEach(function (h) {
        var on = sel === h || (hov === h.i && !sel), wb = on ? 1 : 0;
        var wd = sel ? (sel === h ? 1 : 0.2) : (hov != null && hov !== h.i ? 0.62 : 1);
        if (lens && !h.c[lens] && sel !== h) wd = Math.min(wd, 0.28);
        var kk = RM ? 1 : Math.min(1, dt * 10);
        if (Math.abs(wb - h.bloom) > 0.01) { h.bloom += (wb - h.bloom) * kk; busy = true; } else h.bloom = wb;
        if (Math.abs(wd - h.dim) > 0.01) { h.dim += (wd - h.dim) * kk; busy = true; } else h.dim = wd;
      });
      return busy;
    }

    /* ── hit test (stage px) -> {hub, dot} · hub -2 = owner · null = open water ── */
    function hit(px, py) {
      var w = wxy(px, py), best = null, bd = 1e9;
      hubs.forEach(function (h) { var d = Math.hypot(h.x - w[0], h.y - w[1]); if (d < h.cr + 6 && d - h.cr < bd) { bd = d - h.cr; best = h; } });
      if (best) {
        var dot = -1, dd = Math.max(5 / cam.z, 4.5);
        best.pts.forEach(function (p, j) { var d = Math.hypot(best.x + p.x - w[0], best.y + p.y - w[1]); if (d < dd && hits(best.a.items[j], lens)) { dd = d; dot = j; } });
        return { hub: best.i, dot: dot };
      }
      return Math.hypot(w[0], w[1]) < 22 / Math.sqrt(cam.z) ? { hub: -2, dot: -1 } : null;
    }
    function counts(c) { return LENS.filter(function (l) { return c[l[0]]; }).map(function (l) { return '<span class="k-' + l[0] + '">' + esc(l[1]) + " <b>" + c[l[0]] + "</b></span>"; }).join(""); }
    function showTip(px, py, html) {
      tip.innerHTML = html; tip.hidden = false;
      var tw = tip.offsetWidth || 220, tH = tip.offsetHeight || 80;
      tip.style.left = clamp(px + 16, 8, Math.max(8, W - tw - 8)) + "px";
      tip.style.top = clamp(py - tH - 14 < 8 ? py + 20 : py - tH - 14, 8, Math.max(8, H - tH - 8)) + "px";
    }
    function hover(r, px, py) {
      var nh = r && r.hub >= 0 ? r.hub : null, nd = r && r.hub >= 0 ? r.dot : -1;
      if (sel && nh !== sel.i) nd = -1;
      hov = nh; hot = nd; markRow();
      cv.classList.toggle("hot", !!r);
      if (!r) { tip.hidden = true; return; }
      if (r.hub === -2) return showTip(px, py, "<b>" + OWNER + " the center</b><div class=\"w\">everything on this map orbits it · click = whole map</div><div class=\"c\">" + counts(tot) + "</div>");
      var h = hubs[r.hub], a = h.a;
      if (nd >= 0) {
        var it = a.items[nd];
        return showTip(px, py, '<b class="k-' + it.s + '">' + MOJI[it.s] + " " + NAME[it.s] + "</b> <i>" + esc(a.moji + " " + a.name) + "</i>" +
          '<div class="t">' + (a.priv ? "🔒 private · no text here" : esc(it.t)) + "</div>" + (it.n && it.s !== "n" ? '<div class="k k-n">📥 waits on ' + OWNER + "</div>" : ""));
      }
      var first = a.priv ? [] : a.items.slice(0, 2).map(function (it) { return '<div class="t k-' + it.s + '">' + MOJI[it.s] + " " + esc(it.t) + "</div>"; });
      showTip(px, py, "<b>" + esc(a.moji + " " + a.name) + "</b> <i>" + esc(GROUP[a.g] || "") + "</i>" + (a.what ? '<div class="w">' + esc(a.what) + "</div>" : "") +
        '<div class="c">' + (counts(h.c) || "nothing open") + "</div>" + first.join("") + (a.items.length ? '<div class="k">click = all ' + a.items.length + "</div>" : ""));
    }

    /* ── panel = everything about 1 area, in place · and the place to work on it ──
       a row = 1 todo line · ⋯ opens its tray: the sub-lines fresh from the md (boxes tick) + ✎ edit · 💬 answer · move · 🗑
       every change = 1 small patch through /api/item (found by the line's hash: a stale page gets a 409, never overwrites)
       · every write shows in the log line with ↶ undo · drag a row onto a section / the drop strip = move */
    var tray = -1, mode = "", fresh = null, trayErr = "", undos = [], logMsg = "", logBad = false, dragJ = -1, busy = false;
    function KBX() { return window.KB || null; }
    function canEdit() { var K = KBX(), a = K && K.api && K.api(); return !!(K && K.token && K.token() && a && a.edit); }
    function srcOf(it) { return it && it.k && it.f >= 0 && FILES[it.f] ? FILES[it.f] : ""; }
    function call(method, body, qs) {
      var K = KBX(), o = { method: method, cache: "no-store", headers: { "X-KB-Token": K && K.token ? K.token() : "" } };
      if (body) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      if (!window.fetch) return Promise.resolve({ __s: 0, err: "no fetch" });
      return window.fetch((K && K.toRoot ? K.toRoot("api/item") : "/api/item") + (qs || ""), o)
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.__s = r.status; return j; }); })
        .catch(function () { return { __s: 0, err: "server unreachable" }; });
    }
    function ticksOf(sub) { var b = boxes(sub); return b.length ? " · " + b.filter(function (x) { return !x[0]; }).length + "/" + b.length + " ☑" : ""; }
    /* the fresh md item -> the row's text + (eval column) who it waits on: an open owner box = accept, else a check nobody needs to do by hand */
    function retext(it, v) {
      if (!v) return;
      it.t = plain(v.text, TXT) + (it.s === "e" ? ticksOf(v.sub) : "");
      if (it.s === "e" && (!it.n || it.n === ACCEPT)) { var b = boxes(v.sub); it.n = !b.length || b.some(function (x) { return x[0] && x[1].indexOf(OWNER) >= 0; }) ? ACCEPT : ""; }
      else if (it.s !== "e" && it.n === ACCEPT && !/👀/.test(v.text.slice(0, 12))) it.n = "";
    }
    /* an item changed -> this island's dots · counts · chips follow (hot first, same rule as the page build) */
    function rehub(h) {
      h.a.items = h.a.items.map(function (it, i) { return [it, i]; }).sort(function (x, y) {
        return ((x[0].n ? 0 : 1) - (y[0].n ? 0 : 1)) || (ORD[x[0].s] - ORD[y[0].s]) || (x[1] - y[1]);
      }).map(function (x) { return x[0]; });
      var p = pack(h.a.items.length); h.pts = p.pts; h.cr = p.cr;
      LENS.forEach(function (l) { h.c[l[0]] = h.a.items.filter(function (it) { return hits(it, l[0]); }).length; tot[l[0]] = hubs.reduce(function (s, x) { return s + x.c[l[0]]; }, 0); });
      nOpen = hubs.reduce(function (s, x) { return s + x.a.items.length; }, 0);
      chips.forEach(function (b) { var l = b.getAttribute("data-l"), n = b.querySelector("b"); if (n) n.textContent = l ? tot[l] : nOpen; });
      hot = pick = -1; layout(); if (sel) focus(sel);
      wake();
    }
    function say(msg, bad) { logMsg = msg; logBad = !!bad; var l = panel.querySelector(".log"); if (l) { l.outerHTML = logHtml(); } }
    function logHtml() {
      if (!logMsg && !undos.length) return '<div class="log" hidden></div>';
      return '<div class="log' + (logBad ? " bad" : "") + '" role="status"><span>' + esc(logMsg || "") + "</span>" +
        (undos.length ? '<button type="button" data-act="undo" title="undo the last change (ctrl+z)">↶ undo' + (undos.length > 1 ? " · " + undos.length : "") + "</button>" : "") + "</div>";
    }
    function subHtml(s, n) {
      var m = /^(\s*)- \[( |x|X)\]\s*(.*)$/.exec(s), deep = /^\s{5,}/.test(s) ? " d" : "", t = m ? m[3] : s.replace(/^\s*-\s*/, "").trim();
      if (m) return '<li class="bx' + deep + '"><label><input type="checkbox" data-sub="' + n + '"' + (m[2] !== " " ? " checked" : "") + (canEdit() ? "" : " disabled") + "> <span>" + esc(plain(t)) + "</span></label></li>";
      return '<li class="' + (/^💬/.test(t) ? "nt" : "") + deep + '">' + esc(plain(t)) + "</li>";
    }
    function trayHtml(it) {
      var v = fresh, h = '<div class="kbm-tray">';
      if (!canEdit()) return h + '<p class="no">read-only on this device: no edit token (<code>mksite --edit-token</code> prints the link that hands it over)</p></div>';
      if (trayErr) return h + '<p class="no">⚠ ' + esc(trayErr) + '</p><div class="acts"><button type="button" data-act="reload">reload the map</button><a href="' + esc(it.u) + '">open the todo →</a></div></div>';
      if (!v) return h + '<p class="wait">reading the md…</p></div>';
      if (v.sub.length && mode !== "edit") h += '<ul class="s">' + v.sub.map(subHtml).join("") + "</ul>";
      if (mode === "edit") h += '<textarea class="kbm-ed" rows="4" spellcheck="false" aria-label="item text (markdown, 1 line)">' + esc(v.text) + '</textarea><div class="acts"><button type="button" data-act="save" class="go">save ↵</button><button type="button" data-act="cancel">cancel</button><span class="h">md · Esc = cancel</span></div>';
      else if (mode === "note") h += '<textarea class="kbm-ed kbm-note" rows="2" placeholder="answer / comment …" aria-label="comment"></textarea><div class="acts"><button type="button" data-act="send" class="go">add 💬 ↵</button><button type="button" data-act="cancel">cancel</button><span class="h">lands under the item</span></div>';
      else h += '<div class="acts"><button type="button" data-act="edit" title="edit the text (e)">✎ edit</button><button type="button" data-act="note" title="answer / comment (c)">💬 answer</button></div>' +
        '<div class="acts mv" role="group" aria-label="move to"><span class="h">move -></span>' + SECS.map(function (s) {
          return '<button type="button" data-to="' + s[0] + '"' + (it.s === s[0] ? ' disabled aria-current="true"' : "") + ' title="move to ' + esc(s[1] + " " + s[2]) + '">' + esc(s[1]) + "<small>" + esc(s[2]) + "</small></button>";
        }).join("") + '<button type="button" data-act="del" class="danger" aria-label="delete" title="delete now (↶ / ctrl+z brings it back)">🗑</button></div>';
      return h + "</div>";
    }
    function rowHtml(it, j) {
      var src = srcOf(it);
      return '<li data-j="' + j + '" class="k-' + it.s + (it.n && it.s !== "n" ? " need" : "") + (tray === j ? " open" : "") + '"' + (src && canEdit() ? ' draggable="true"' : "") + ">" +
        '<a class="r" draggable="false" href="' + esc(it.u) + '">' + esc(it.t) + "</a>" +
        (src ? '<button type="button" class="kbm-more" aria-expanded="' + (tray === j) + '" aria-label="edit · answer · move" title="edit · answer · move">⋯</button>' : "") +
        (tray === j ? trayHtml(it) : "") + "</li>";
    }
    /* ✔️ done = own faint section under the open groups · folded, opens on click and stays open per session ·
       rows = read-only links (newest first = file order) · 🔒 = count only · more than the blob holds -> "open the todo" */
    var doneOpen = false;
    function doneHtml(a) {
      var dn = a.dn || [];
      if (!a.done) return "";
      var more = a.done - dn.length;
      return '<details class="kbm-done"' + (doneOpen ? " open" : "") + '><summary class="k-d">✔️ done <b>' + a.done + "</b></summary>" +
        (a.priv || !dn.length ? '<p class="p">' + (a.priv ? "🔒 text stays private" : "no rows in the blob") + "</p>" :
          "<ul>" + dn.map(function (d) { return '<li class="k-d"><a href="' + esc(d.u) + '">' + esc(d.t) + "</a></li>"; }).join("") + "</ul>" +
          (more > 0 ? '<p class="p">+' + more + (a.url ? ' more · <a href="' + esc(a.url) + '">open the todo →</a>' : " more") + "</p>" : "")) +
        "</details>";
    }
    function fill() {
      var h = sel, a = h.a, top = panel.scrollTop, html = '<button type="button" class="kbm-x" aria-label="close">✕</button><p class="g">' + esc(GROUP[a.g] || "") + "</p><h3>" + esc(a.moji + " " + a.name) + "</h3>";
      if (a.what) html += '<p class="w">' + esc(a.what) + "</p>";
      html += '<div class="c">' + GROUPS.map(function (l) {
        return '<button type="button" class="k-' + l[0] + (lens === l[0] ? " on" : "") + '" data-l="' + l[0] + '"' + (h.c[l[0]] ? "" : " disabled") + "><b>" + h.c[l[0]] + "</b>" + esc(l[1] + " " + l[2]) + "</button>";
      }).join("") + "</div>";
      if (!a.priv && canEdit()) html += '<div class="kbm-drop" aria-hidden="true">' + SECS.map(function (s) { return '<span data-drop="' + s[0] + '">' + esc(s[1] + " " + s[2]) + "</span>"; }).join("") + "</div>";
      var shown = 0;
      GROUPS.forEach(function (l) {
        var s = l[0], rows = []; a.items.forEach(function (it, j) { if (group(it) === s && hits(it, lens)) rows.push([it, j]); });
        if (!rows.length) return;
        shown += rows.length;
        html += "<section><h4 class=\"k-" + s + '"' + (ORD[s] != null && s !== "n" && s !== "m" ? ' data-drop="' + s + '"' : "") + ">" + esc(l[1] + " " + l[2]) + " <b>" + rows.length + "</b></h4>" +
          (a.priv ? '<p class="p">🔒 ' + rows.length + " · text stays private</p>" : "<ul>" + rows.map(function (r) { return rowHtml(r[0], r[1]); }).join("") + "</ul>") + "</section>";
      });
      if (!shown) html += '<p class="p">' + (a.items.length ? "nothing here under this lens" : "nothing open") + "</p>";
      if (lens && a.items.length > shown) html += '<p class="p"><button type="button" class="all" data-l="">show all ' + a.items.length + "</button></p>";
      html += doneHtml(a);
      html += '<p class="f">' + (a.url ? '<a href="' + esc(a.url) + '">open the todo →</a>' : "") + (a.done ? " <span>✔️ " + a.done + " done</span>" : "") + "</p>" +
        '<div class="nav">' + logHtml() + '<button type="button" data-step="-1" aria-label="previous area">← prev</button><button type="button" data-step="1" aria-label="next area">next →</button></div>';
      panel.innerHTML = html; panel.setAttribute("data-a", h.id); panel.classList.toggle("work", tray >= 0); panel.scrollTop = top;
      var ta = panel.querySelector("textarea.kbm-ed");
      if (ta) { try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* jsdom */ } }
    }
    function markRow() {
      if (panel.hidden) return;
      Array.prototype.forEach.call(panel.querySelectorAll("li.cur"), function (x) { x.classList.remove("cur"); });
      [hot, pick].forEach(function (k) { var li = k >= 0 && panel.querySelector('li[data-j="' + k + '"]'); if (li) li.classList.add("cur"); });
    }
    /* text typed but not saved -> nothing may close or redraw the panel under it */
    function dirty() {
      var ta = panel.querySelector("textarea.kbm-ed");
      return !!ta && (mode === "edit" ? !!fresh && ta.value.trim() !== fresh.text.trim() : !!ta.value.trim());
    }
    function hold() {
      if (!dirty()) return false;
      var ta = panel.querySelector("textarea.kbm-ed"); ta.classList.remove("nudge"); void ta.offsetWidth; ta.classList.add("nudge"); try { ta.focus(); } catch (e) { /* jsdom */ }
      say("unsaved text · ↵ saves · Esc drops it", true); return true;
    }
    function setTray(j, m) {
      if (hold()) return;
      var same = tray === j; tray = j; mode = m || ""; trayErr = "";
      if (j < 0) { fresh = null; fill(); return; }
      var it = sel.a.items[j], h = sel;
      if (phone && !full) setFull(true);               // phone: the sheet inside the page is too low to type in -> working = the map fills the window
      var show = function () { var li = panel.querySelector("li.open"); if (li && li.scrollIntoView) li.scrollIntoView({ block: "nearest" }); };
      if (same && fresh) { fill(); show(); return; }
      fresh = null; fill(); show();
      if (!canEdit() || !srcOf(it)) return;
      call("GET", null, "?p=" + encodeURIComponent(srcOf(it)) + "&k=" + it.k).then(function (r) {
        if (sel !== h || sel.a.items[tray] !== it) return;
        if (r.__s === 200) fresh = r; else trayErr = r.err || ("can't read the md (" + r.__s + ")");
        fill(); show();
      });
    }
    /* 1 write: POST -> patch the local item the way the md changed -> log line + undo entry */
    function act(j, body, msg, after) {
      var h = sel, a = h.a, it = a.items[j]; if (!it || busy) return Promise.resolve(false);
      var snap = JSON.stringify(a.items), done0 = a.done, dn0 = JSON.stringify(a.dn || []);
      busy = true; panel.classList.add("busy");
      return call("POST", Object.assign({ p: srcOf(it), k: it.k }, body)).then(function (r) {
        busy = false; panel.classList.remove("busy");
        if (r.__s !== 200) {
          if (r.__s === 409) trayErr = r.err || "changed in the file";
          logMsg = "⚠ not saved: " + (r.err || (r.__s === 401 ? "no edit token" : r.__s)); logBad = true;
          if (sel === h) fill();
          return false;
        }
        after(it, r);
        if (r.k) it.k = r.k;
        undos.push({ id: r.id, aid: h.id, snap: snap, done: done0, dn: dn0, msg: msg });
        logMsg = "✔ " + msg + " · saved to the md"; logBad = false;
        mode = ""; fresh = r.item || null; trayErr = "";
        rehub(h);
        tray = sel === h ? a.items.indexOf(it) : -1; if (tray < 0) fresh = null;     // the row keeps its tray, wherever the sort put it
        if (sel) fill();
        return true;
      });
    }
    function saveEdit() {
      var ta = panel.querySelector("textarea.kbm-ed"), txt = ta ? ta.value.replace(/\s*\n\s*/g, " ").trim() : "";
      if (!txt) return say("empty text · 🗑 deletes an item", true);
      if (fresh && txt === fresh.text.trim()) { mode = ""; fill(); return; }
      act(tray, { op: "edit", text: txt }, "edited", function (it, r) { retext(it, r.item); it.u = String(it.u || "").split("#")[0]; });
    }
    function sendNote() {
      var ta = panel.querySelector("textarea.kbm-ed"), txt = ta ? ta.value.replace(/\s*\n\s*/g, " ").trim() : "";
      if (!txt) return say("nothing typed", true);
      act(tray, { op: "note", text: txt }, "💬 added", function () {});
    }
    function moveTo(j, code) {
      var s = SECS.filter(function (x) { return x[0] === code; })[0], it = sel && sel.a.items[j];
      if (!s || !it || !srcOf(it)) return;
      if (it.s === code) return say("already in " + s[1] + " " + s[2], true);
      if (hold()) return;
      var a = sel.a;
      act(j, { op: "move", to: s[1] }, "moved -> " + s[1] + " " + s[2], function (it, r) {
        if (code === "d") { a.items.splice(a.items.indexOf(it), 1); a.done = (a.done || 0) + 1; a.dn = [{ t: it.t, u: it.u }].concat(a.dn || []); return; }
        it.s = code; retext(it, r.item);
      });
    }
    function tickBox(n, on) {
      var j = tray, sub = fresh && fresh.sub[n]; if (sub == null) return;
      act(j, { op: "tick", sub: sub, on: on }, on ? "☑ ticked" : "☐ unticked", function (it, r) { retext(it, r.item); });
    }
    function undo() {
      var u = undos[undos.length - 1]; if (!u || busy || hold()) return;
      busy = true; panel.classList.add("busy");
      call("POST", { op: "undo", id: u.id }).then(function (r) {
        busy = false; panel.classList.remove("busy");
        if (r.__s !== 200) {
          if (r.__s === 409 || r.__s === 404) undos.pop();     // can't ever succeed: the text moved on (git has it)
          logMsg = "⚠ not undone: " + (r.err || r.__s); logBad = true; if (sel) fill(); return;
        }
        undos.pop();
        var h = byId[u.aid]; h.a.items = JSON.parse(u.snap); h.a.done = u.done; h.a.dn = JSON.parse(u.dn || "[]");
        logMsg = "↶ undone: " + u.msg; logBad = false; mode = ""; fresh = null; trayErr = ""; tray = -1;
        rehub(h); if (sel) fill();
      });
    }
    panel.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return;
      var li = b.closest("li[data-j]"), j = li ? +li.getAttribute("data-j") : -1, act_ = b.getAttribute("data-act");
      if (b.classList.contains("kbm-x")) close();
      else if (b.hasAttribute("data-step")) step(+b.getAttribute("data-step"));
      else if (b.hasAttribute("data-l")) setLens(lens === b.getAttribute("data-l") ? "" : b.getAttribute("data-l"));
      else if (b.classList.contains("kbm-more")) setTray(tray === j ? -1 : j);
      else if (b.hasAttribute("data-to")) moveTo(tray, b.getAttribute("data-to"));
      else if (act_ === "undo") undo();
      else if (act_ === "reload") location.reload();
      else if (act_ === "save") saveEdit();
      else if (act_ === "send") sendNote();
      else if (act_ === "cancel") { mode = ""; fill(); }
      else if (act_ === "del") { if (!hold()) { var a0 = sel.a; act(tray, fresh ? { op: "delete", subs: fresh.sub.filter(function (s) { return /^\s*- /.test(s); }).length } : { op: "delete" }, "deleted · ↶ undo", function (it) { a0.items.splice(a0.items.indexOf(it), 1); }); } }   // no confirm: undo + journal = the safety net
      else if (act_ === "edit" || act_ === "note") { if (!hold()) { mode = act_; fill(); } }
    });
    panel.addEventListener("change", function (e) {
      var c = e.target; if (c && c.matches && c.matches('input[type="checkbox"][data-sub]')) tickBox(+c.getAttribute("data-sub"), c.checked);
    });
    panel.addEventListener("keydown", function (e) {
      var ta = e.target && e.target.matches && e.target.matches("textarea.kbm-ed") ? e.target : null;
      if (ta) {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); if (mode === "edit") saveEdit(); else sendNote(); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); mode = ""; fill(); }
        else e.stopPropagation();                      // typing never reaches the page's 1-key shortcuts
        return;
      }
      if (tray >= 0 && !mode && fresh && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "e" || e.key === "c")) { e.preventDefault(); e.stopPropagation(); mode = e.key === "e" ? "edit" : "note"; fill(); }
    });
    /* drag a row -> a section title or the drop strip (desktop · touch uses the ⋯ move buttons) */
    function dropAt(t) { var z = t && t.closest ? t.closest("[data-drop]") : null; return z && panel.contains(z) ? z : null; }
    function endDrag() { dragJ = -1; root.classList.remove("dragging"); Array.prototype.forEach.call(panel.querySelectorAll(".over"), function (x) { x.classList.remove("over"); }); }
    panel.addEventListener("dragstart", function (e) {
      var li = e.target.closest && e.target.closest('li[draggable="true"]'); if (!li || dirty()) { if (e.preventDefault) e.preventDefault(); return; }
      dragJ = +li.getAttribute("data-j"); root.classList.add("dragging");
      try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", sel.a.items[dragJ].t); } catch (x) { /* synthetic event */ }
    });
    panel.addEventListener("dragover", function (e) {
      var z = dropAt(e.target); if (!z || dragJ < 0) return;
      e.preventDefault(); if (!z.classList.contains("over")) { Array.prototype.forEach.call(panel.querySelectorAll(".over"), function (x) { x.classList.remove("over"); }); z.classList.add("over"); }
    });
    panel.addEventListener("drop", function (e) {
      var z = dropAt(e.target), j = dragJ; if (!z || j < 0) return;
      e.preventDefault(); endDrag(); moveTo(j, z.getAttribute("data-drop"));
    });
    panel.addEventListener("dragend", endDrag);
    panel.addEventListener("toggle", function (e) { if (e.target.classList && e.target.classList.contains("kbm-done")) doneOpen = e.target.open; }, true);   // toggle doesn't bubble
    panel.addEventListener("mouseover", function (e) { var li = e.target.closest && e.target.closest("li[data-j]"); var j = li ? +li.getAttribute("data-j") : -1; if (j !== hot) { hot = j; markRow(); wake(); } });
    panel.addEventListener("mouseleave", function () { hot = -1; markRow(); wake(); });
    if (KBX() && KBX().apiReady && KBX().apiReady.then) KBX().apiReady.then(function () { if (sel && !dirty()) fill(); });   // the edit probe lands after the first paint

    function focus(h, snap) {
      var f = free(), z = clamp(Math.min(f.w, f.h) * 0.11 / h.cr, fit.z * 1.15, 2.2);   // close enough to read its dots, far enough to keep the neighbours
      goal.x = h.hx; goal.y = h.hy; goal.z = z;
      if (snap || RM) { cam.x = goal.x; cam.y = goal.y; cam.z = goal.z; view.cx = f.cx; view.cy = f.cy; }
    }
    function open(id, dot) {
      var h = typeof id === "string" ? byId[id] : hubs[id]; if (!h) return false;
      if (sel && hold()) return false;
      if (sel !== h) { tray = -1; mode = ""; fresh = null; trayErr = ""; }
      if (!sel) back = { x: goal.x, y: goal.y, z: goal.z };
      sel = h; hov = null; hot = -1; pick = dot >= 0 ? dot : -1; tip.hidden = true;
      fill(); panel.hidden = false; root.classList.add("open"); keys(); focus(h);
      markRow();
      var cur = panel.querySelector("li.cur"); if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "center" });
      hash(); wake(); return true;
    }
    function close() {
      if (!sel || hold()) return;
      tray = -1; mode = ""; fresh = null; trayErr = "";
      sel = null; hot = pick = -1; panel.hidden = true; panel.removeAttribute("data-a"); root.classList.remove("open");
      keys();
      var b = back || fit; goal.x = b.x; goal.y = b.y; goal.z = b.z; back = null;
      hash(); wake();
    }
    function step(d) {
      var L = hubs.filter(function (h) { return h.a.items.length && (!lens || h.c[lens]); }); if (!L.length) return;
      var k = L.indexOf(sel); open(L[((k < 0 ? (d > 0 ? -1 : 0) : k) + d + L.length) % L.length].i);
    }
    function home() { moved = false; back = null; goal.x = fit.x; goal.y = fit.y; goal.z = fit.z; wake(); }
    function zoomBy(f, px, py) {
      var zmin = fit.z * 0.6, nz = clamp(goal.z * f, zmin, 6);
      if (px != null) { var w = wxy(px, py); goal.x = w[0] - (px - view.cx) / nz; goal.y = w[1] - (py - view.cy) / nz; }
      goal.z = nz; moved = true; tip.hidden = true; wake();
    }
    function setLens(l) {
      if (sel && hold()) return;
      tray = -1; mode = ""; fresh = null; trayErr = "";
      lens = l || ""; chips.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-l") === lens ? "true" : "false"); });
      root.setAttribute("data-lens", lens);
      if (sel) { hot = pick = -1; fill(); }
      hash(); wake();
    }
    function hash() {
      if (!history.replaceState) return;
      var v = (sel ? sel.id : "") + (lens ? "," + lens : "");
      try { history.replaceState(null, "", v ? "#map=" + encodeURIComponent(v) : location.pathname + location.search); } catch (e) { /* file:// may refuse */ }
    }
    function fromHash() {
      var hsh = location.hash || "";
      try { hsh = decodeURIComponent(hsh); } catch (x) { /* `#map=100%`: use it raw */ }
      var m = /^#map=([^,]*)(?:,(\w))?/.exec(hsh);
      if (!m) return;
      if (m[2] && tot[m[2]] != null) setLens(m[2]);
      if (m[1] && byId[m[1]]) open(m[1]);
    }

    /* ── pointer: drag = move · 2 fingers = pinch · still = hover / click ── */
    var ptr = {}, drag = null, pinch = null, dragged = false;
    function pos(e) { var r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    cv.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      var p = pos(e); ptr[e.pointerId] = p;
      var ids = Object.keys(ptr);
      if (ids.length === 2) { var a = ptr[ids[0]], b = ptr[ids[1]]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: goal.z }; drag = null; return; }
      drag = { id: e.pointerId, x: p[0], y: p[1], x0: p[0], y0: p[1], moved: 0 };
    });
    window.addEventListener("pointermove", function (e) {
      var p = pos(e);
      if (ptr[e.pointerId]) ptr[e.pointerId] = p;
      if (pinch) {
        var ids = Object.keys(ptr); if (ids.length < 2) return;
        var a = ptr[ids[0]], b = ptr[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        var nz = clamp(pinch.z * d / pinch.d, fit.z * 0.6, 6); goal.z = cam.z = nz; moved = true; wake(); return;
      }
      if (drag && e.pointerId === drag.id) {
        var dx = p[0] - drag.x, dy = p[1] - drag.y; drag.x = p[0]; drag.y = p[1]; drag.moved += Math.abs(dx) + Math.abs(dy);
        if (drag.moved > 5) {
          cv.classList.add("drag"); tip.hidden = true;
          try { if (cv.setPointerCapture && !cv.hasPointerCapture(e.pointerId)) cv.setPointerCapture(e.pointerId); } catch (x) { /* synthetic event */ }
          goal.x = cam.x = cam.x - dx / cam.z; goal.y = cam.y = cam.y - dy / cam.z; moved = true; if (sel) back = null; wake();
        }
        return;
      }
      if (e.target !== cv || (e.pointerType && e.pointerType !== "mouse")) return;
      var r = hit(p[0], p[1]), was = hov + ":" + hot;
      hover(r, p[0], p[1]); if (was !== hov + ":" + hot) wake();
    });
    cv.addEventListener("pointerleave", function (e) { if (!drag && (!e.pointerType || e.pointerType === "mouse")) { hover(null); wake(); } });
    function up(e) {
      delete ptr[e.pointerId];
      if (pinch) { if (Object.keys(ptr).length < 2) pinch = null; return; }
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag; drag = null; cv.classList.remove("drag");
      dragged = d.moved > 6 || e.type === "pointercancel";
    }
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    // act on `click`, not pointerup: a touch tap's late click would else land on the panel that just slid in under the finger
    cv.addEventListener("click", function (e) {
      if (dragged) { dragged = false; return; }
      var p = pos(e), r = hit(p[0], p[1]);
      if (!r) close();                                 // open water = outside -> closes
      else if (r.hub === -2) { close(); home(); }
      else if (hubs[r.hub].a.items.length || sel) open(r.hub, r.dot);
    });
    cv.addEventListener("wheel", function (e) { e.preventDefault(); var p = pos(e); zoomBy(Math.exp(-(e.deltaMode ? e.deltaY * 30 : e.deltaY) * 0.0016), p[0], p[1]); }, { passive: false });
    cv.addEventListener("dblclick", function (e) { e.preventDefault(); e.stopPropagation(); var p = pos(e); if (!hit(p[0], p[1])) zoomBy(1.7, p[0], p[1]); });
    // the page's own gestures (swipe = next file · long-press / right-click = comment box) stay out of the map
    ["touchstart", "contextmenu"].forEach(function (ev) { stage.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
    // shared rule: a click / tap outside closes · the lens chips steer this same view, so they don't count as outside
    document.addEventListener("pointerdown", function (e) { if (sel && !stage.contains(e.target) && !bar.contains(e.target)) close(); });
    window.addEventListener("keydown", function (e) {     // capture: an open panel eats Esc + ← → before the page's own keys (kb.js)
      if ((!sel && !full) || document.documentElement.classList.contains("kb-modal")) return;
      if (e.target && e.target.closest && e.target.closest("input, textarea, select")) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "z" || e.key === "Z") && sel && undos.length) { e.preventDefault(); e.stopImmediatePropagation(); undo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {                        // innermost first: confirm / tray -> panel -> ⛶
        e.preventDefault(); e.stopImmediatePropagation();
        if (sel && (mode || tray >= 0)) { if (mode) mode = ""; else { tray = -1; fresh = null; } fill(); }
        else if (sel) close(); else setFull(false);
      }
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); step(e.key === "ArrowRight" ? 1 : -1); }
    }, true);
    window.addEventListener("hashchange", fromHash);

    /* ── loop: only while something moves, on screen, tab visible (the heart keeps it breathing) ── */
    var raf = 0, last = 0, vis = true, RAF = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : null;
    function frame(now) {
      raf = 0; var dt = clamp((now - last) / 1000 || 0.016, 0.001, 0.05); last = now;
      tick(dt); draw();
      if (!RM && vis && !document.hidden) raf = RAF(frame);
    }
    function wake() {
      if (RM || !RAF) { for (var i = 0; i < 4; i++) tick(1); draw(); return; }
      if (!raf && vis && !document.hidden) { last = performance.now(); raf = RAF(frame); }
    }
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; wake(); }).observe(stage);
    document.addEventListener("visibilitychange", wake);
    if (window.ResizeObserver) new ResizeObserver(function () { size(); wake(); }).observe(stage);
    if (window.MutationObserver) new MutationObserver(function () { colors(); wake(); }).observe(document.body, { attributes: true, attributeFilter: ["data-md-color-scheme"] });
    window.addEventListener("resize", fitStage);
    colors(); fitStage(); size(); view.cx = W / 2; view.cy = H / 2; fromHash(); wake();

    root.__kbm = {
      state: function () { return { sel: sel ? sel.id : "", lens: lens, hov: hov != null ? hubs[hov].id : "", hot: hot, pick: pick, open: !panel.hidden, x: goal.x, y: goal.y, z: goal.z, fit: fit.z, n: hubs.length }; },
      pos: function (id) { var h = byId[id], r = stage.getBoundingClientRect(), p = sxy(h.x, h.y); return [r.left + p[0], r.top + p[1]]; },
      dotPos: function (id, j) { var h = byId[id], r = stage.getBoundingClientRect(), p = sxy(h.x + h.pts[j].x, h.y + h.pts[j].y); return [r.left + p[0], r.top + p[1]]; },
      homes: function () { return hubs.map(function (h) { return [h.id, Math.round(h.hx), Math.round(h.hy), Math.round(h.cr)]; }); },
      hit: hit, open: open, close: close, setLens: setLens, home: home, step: step, zoomBy: zoomBy, setFull: setFull, full: function () { return full; },
      work: function () { return { tray: tray, mode: mode, undo: undos.length, log: logMsg, bad: logBad, busy: busy, fresh: !!fresh, err: trayErr }; },
      setTray: setTray, moveTo: moveTo, undo: undo, items: function (id) { return byId[id].a.items; },
      tick: function (n) { for (var i = 0; i < (n || 1); i++) tick(1); }
    };
  }

  function init() {
    var maps = Array.prototype.slice.call(document.querySelectorAll(".kb-map:not(.js)"));
    maps.forEach(function (m) { KbMap(m); });
    if (maps.length) {                                 // own tab icon
      var l = document.querySelector('link[rel~="icon"]') || document.head.appendChild(document.createElement("link"));
      l.rel = "icon"; l.type = "image/svg+xml"; l.href = ICON;
    }
  }
  window.KBMAP = { init: init, pack: pack, ringPlace: ringPlace };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();

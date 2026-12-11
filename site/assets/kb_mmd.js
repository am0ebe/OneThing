/* kb_mmd.js — mermaid fullscreen + pan/zoom
   click / tap a rendered diagram -> fullscreen overlay, crisp at any zoom (svg re-sized, not a scaled bitmap)
   wheel · pinch · + - = zoom at the pointer · drag · arrows = pan · 0 = fit · Esc · ✕ · click beside the diagram = close
   src: Material renders mermaid into a CLOSED shadow root -> the build hook (kb_md.mermaid_tag) keeps each source
   in a <span class=kb-mmd hidden data-src> right after its block -> re-rendered here with the page's own mermaid (same theme)
   pure fns on window.KBMmd (jsdom test: tests/test_kb_mmd.mjs) */
(function () {
  "use strict";
  var MIN = 0.1, MAX = 16, STEP = 1.25, PAN = 60, READ = 0.5, n = 0;
  var ov = null, stage = null, box = null, svg = null, nat = null, view = null, ptrs = {}, gest = null;

  function clamp(k) { return Math.max(MIN, Math.min(MAX, k)); }
  /* view {x, y, k} · zoom by f around point (px, py) -> new view, the point under the cursor stays put */
  function zoomAt(v, f, px, py) {
    var k = clamp(v.k * f); f = k / v.k;
    return { x: px - (px - v.x) * f, y: py - (py - v.y) * f, k: k };
  }
  /* content w × h in a box W × H -> view that fits it, centred, margin m (small diagrams: max 3x so a 2-box chart is not a poster) */
  function fit(w, h, W, H, m) {
    m = m == null ? 24 : m;
    var k = clamp(Math.min((W - 2 * m) / w, (H - 2 * m) / h, 3));
    return { x: (W - w * k) / 2, y: (H - h * k) / 2, k: k };
  }
  /* first view on open: fit · but a fit below READ (wide diagram on a phone) is unreadable -> native-ish size (max 1, fits the height), centred, pan to explore */
  function start(w, h, W, H, m) {
    var v = fit(w, h, W, H, m);
    if (v.k >= READ) return v;
    m = m == null ? 24 : m;
    var k = clamp(Math.max(READ, Math.min(1, (H - 2 * m) / h)));
    return { x: (W - w * k) / 2, y: (H - h * k) / 2, k: k };
  }
  /* svg -> natural size from its viewBox (mermaid sets width=100% + max-width) */
  function natural(s) {
    var vb = (s.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { w: vb[2], h: vb[3] };
    var r = s.getBoundingClientRect();
    return { w: r.width || 800, h: r.height || 600 };
  }
  /* rendered host div.mermaid -> its source (the hook's span = next sibling) · none -> null */
  function srcOf(host) {
    var s = host && host.nextElementSibling;
    return s && s.classList.contains("kb-mmd") ? s.getAttribute("data-src") : null;
  }

  function apply() {
    if (!svg) return;
    svg.style.width = nat.w * view.k + "px";
    svg.style.height = nat.h * view.k + "px";
    box.style.transform = "translate(" + view.x + "px," + view.y + "px)";
  }
  function refit() { if (svg) { view = fit(nat.w, nat.h, stage.clientWidth, stage.clientHeight); apply(); } }
  function zoomBy(f, px, py) {
    if (!svg) return;
    if (px == null) { px = stage.clientWidth / 2; py = stage.clientHeight / 2; }
    view = zoomAt(view, f, px, py); apply();
  }
  function local(e) { var r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  function build() {
    ov = document.createElement("div");
    ov.className = "kb-mmd-ov";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", "diagram fullscreen");
    ov.innerHTML = '<div class="kb-mmd-stage"><div class="kb-mmd-box"></div></div>' +
      '<div class="kb-mmd-bar"><button type="button" data-a="in" title="zoom in (+)">+</button>' +
      '<button type="button" data-a="out" title="zoom out (−)">−</button>' +
      '<button type="button" data-a="fit" title="fit (0)">⤢</button>' +
      '<button type="button" data-a="x" title="close (Esc)">✕</button></div>' +
      '<div class="kb-mmd-hint">drag = pan · wheel / pinch = zoom · Esc = close</div>';
    stage = ov.querySelector(".kb-mmd-stage");
    box = ov.querySelector(".kb-mmd-box");
    ov.querySelector(".kb-mmd-bar").addEventListener("click", function (e) {
      var a = e.target.closest("button"); a = a && a.getAttribute("data-a");
      if (a === "in") zoomBy(STEP); else if (a === "out") zoomBy(1 / STEP); else if (a === "fit") refit(); else if (a === "x") close();
    });
    stage.addEventListener("wheel", function (e) {
      e.preventDefault();
      var d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1), p = local(e);
      zoomBy(Math.exp(-d * 0.0015), p.x, p.y);
    }, { passive: false });
    stage.addEventListener("pointerdown", function (e) {
      ptrs[e.pointerId] = local(e);
      gest = { moved: false, bg: !(svg && svg.contains(e.target)), v: view, p: snap() };
      if (stage.setPointerCapture) try { stage.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!(e.pointerId in ptrs) || !gest) return;
      ptrs[e.pointerId] = local(e);
      var now = snap(), b = gest.p;
      if (now.n !== b.n) { gest.v = view; gest.p = now; return; }       // finger added / lifted -> re-base
      if (Math.abs(now.x - b.x) + Math.abs(now.y - b.y) > 4 || (now.d && Math.abs(now.d - b.d) > 4)) gest.moved = true;
      var v = { x: gest.v.x + now.x - b.x, y: gest.v.y + now.y - b.y, k: gest.v.k };
      if (now.n === 2 && b.d) v = zoomAt(v, now.d / b.d, now.x, now.y);   // pinch = zoom around the midpoint
      view = v; apply();
    });
    function up(e) {
      delete ptrs[e.pointerId];
      if (!gest) return;
      if (!Object.keys(ptrs).length) {
        var g = gest; gest = null;
        if (!g.moved && g.bg && e.type === "pointerup") close();        // click beside the diagram = close
      } else { gest.v = view; gest.p = snap(); }
    }
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
    window.addEventListener("resize", function () { if (ov.classList.contains("open")) refit(); });
    document.body.appendChild(ov);
  }
  function snap() {                                         // pointers -> centroid + spread (pinch)
    var ks = Object.keys(ptrs), x = 0, y = 0, d = 0;
    ks.forEach(function (k) { x += ptrs[k].x; y += ptrs[k].y; });
    if (ks.length) { x /= ks.length; y /= ks.length; }
    if (ks.length === 2) d = Math.hypot(ptrs[ks[0]].x - ptrs[ks[1]].x, ptrs[ks[0]].y - ptrs[ks[1]].y);
    return { n: ks.length, x: x, y: y, d: d };
  }

  function key(e) {
    if (!ov || !ov.classList.contains("open")) return;
    var k = e.key, h = true;
    if (k === "Escape") close();
    else if (k === "+" || k === "=") zoomBy(STEP);
    else if (k === "-" || k === "_") zoomBy(1 / STEP);
    else if (k === "0") refit();
    else if (k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown") {
      view = { x: view.x + (k === "ArrowLeft" ? PAN : k === "ArrowRight" ? -PAN : 0),
               y: view.y + (k === "ArrowUp" ? PAN : k === "ArrowDown" ? -PAN : 0), k: view.k };
      apply();
    } else h = !(e.ctrlKey || e.metaKey);                   // other plain keys: swallowed (kb.js page keys off) · ctrl-C etc pass
    if (h) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  function show(html) {
    if (!ov) build();
    box.innerHTML = html;
    svg = box.querySelector("svg");
    if (!svg) return false;
    svg.removeAttribute("width"); svg.removeAttribute("height");
    svg.style.maxWidth = "none";
    nat = natural(svg);
    ptrs = {}; gest = null;
    ov.classList.add("open");
    document.documentElement.classList.add("kb-modal", "kb-mmd-on");   // kb.js page keys stand down while open
    view = start(nat.w, nat.h, stage.clientWidth, stage.clientHeight); apply();
    return true;
  }
  function close() {
    if (!ov || !ov.classList.contains("open")) return;
    ov.classList.remove("open");
    box.innerHTML = ""; svg = null;
    document.documentElement.classList.remove("kb-modal", "kb-mmd-on");
  }
  function open(host) {
    var src = srcOf(host), M = window.mermaid;
    if (!src || !M || !M.render) return Promise.resolve(false);
    return Promise.resolve(M.render("kbmmd" + n++, src)).then(function (r) {
      return show(typeof r === "string" ? r : r && r.svg);
    }).catch(function () { return false; });
  }

  document.addEventListener("click", function (e) {
    var host = e.target && e.target.closest && e.target.closest("div.mermaid");
    if (!host || (ov && ov.contains(host)) || !srcOf(host)) return;
    e.preventDefault();
    open(host);
  });
  window.addEventListener("keydown", key, true);

  window.KBMmd = { zoomAt: zoomAt, fit: fit, start: start, natural: natural, srcOf: srcOf, open: open, close: close,
                   view: function () { return view; }, MIN: MIN, MAX: MAX };
})();

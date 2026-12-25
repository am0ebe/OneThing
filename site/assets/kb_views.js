/* kb_views.js — one view pattern for every generated page:
   less list, more view. 3 parts, all plain html from python, this file only enhances
   (no JS = every panel + every item shows = the plain long page, nothing lost):

   .kb-sw   switch: tab buttons (.kb-sw-t > button[data-p]) -> panels (.kb-sw-p[data-p]) in the SAME view
            data-closed = none open at start, 2nd tap on the open tab closes it (accordion)
            data-hover  = pointer hover opens too (desktop only · tap/click pins) · #<key>=<p> in the url = deep link
   .kb-more ul / ol: show the first data-n items (default 3) + a "+N more" row -> tap = rest unfolds in place
   .kb-c    card in a .kb-cards grid: tap the head -> card goes full row + all items (= "open in the view")

   + click outside / Esc closes an open data-closed switch */
(function () {
  "use strict";
  function sel(root, q) { return Array.prototype.slice.call(root.querySelectorAll(q)); }
  function key(sw) { return sw.getAttribute("data-key") || ""; }

  /* ── switch ─────────────────────────────────────────────────────────── */
  function show(sw, p, pin) {
    var tabs = sel(sw, ":scope > .kb-sw-t button[data-p]");
    var cur = sw.getAttribute("data-on") || "";
    if (p === cur && sw.hasAttribute("data-closed") && pin) p = "";      // 2nd tap = close
    sw.setAttribute("data-on", p);
    tabs.forEach(function (b) {
      var on = b.getAttribute("data-p") === p;
      b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
    sel(sw, ":scope > .kb-sw-p").forEach(function (x) {
      x.hidden = x.getAttribute("data-p") !== p;
      if (!x.hidden) sel(x, ".kb-tl").forEach(function (t) { try { tlDraw(t); } catch (e) { /* not built yet */ } });   // drawn while hidden = 0 px wide -> redraw on show
    });
    if (pin && key(sw) && history.replaceState) {
      var h = p ? "#" + key(sw) + "=" + encodeURIComponent(p) : location.pathname + location.search;
      try { history.replaceState(null, "", h); } catch (e) { /* file:// may refuse */ }
    }
  }
  function fromHash(sw) {
    var m = location.hash.match(new RegExp("^#" + key(sw) + "=([^&]+)"));
    try { return m ? decodeURIComponent(m[1]) : null; } catch (e) { return null; }   // `#x=100%` threw: init died
  }
  function reveal(sw) {                                                // switch inside a hidden panel of another switch -> open the way down to it
    var p = sw.parentNode && sw.parentNode.closest && sw.parentNode.closest(".kb-sw-p");
    while (p) {
      var up = p.parentNode;
      if (up && up.classList && up.classList.contains("kb-sw") && p.hidden) show(up, p.getAttribute("data-p"), false);
      p = up && up.parentNode && up.parentNode.closest ? up.parentNode.closest(".kb-sw-p") : null;
    }
  }
  function initSwitch(sw) {
    if (sw.__kb) return; sw.__kb = 1;
    sw.classList.add("js");
    var tabs = sel(sw, ":scope > .kb-sw-t button[data-p]");
    if (!tabs.length) return;
    var want = key(sw) && fromHash(sw);
    if (!want && location.hash.length > 1) {                           // #anchor inside a panel (old #card-x links) -> open it
      var t = null;
      try { t = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { /* bad hash */ }
      var hp = t && t.closest(".kb-sw-p");
      if (hp && hp.parentNode === sw) want = hp.getAttribute("data-p");
    }
    var first = sw.hasAttribute("data-closed") ? "" : tabs[0].getAttribute("data-p");
    show(sw, want || sw.getAttribute("data-dflt") || first, false);
    if (want) reveal(sw);
    tabs.forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.preventDefault(); show(sw, b.getAttribute("data-p"), true); sw.__pinned = 1;
        var p = sw.querySelector(":scope > .kb-sw-p:not([hidden])");   // opened below the fold -> bring its top into view
        if (p && sw.hasAttribute("data-closed") && p.getBoundingClientRect().top > innerHeight * .8 && p.scrollIntoView)
          p.scrollIntoView({ block: "start", behavior: "smooth" });
      });
      if (sw.hasAttribute("data-hover")) b.addEventListener("mouseenter", function () {
        if (window.matchMedia && !matchMedia("(hover: hover)").matches) return;
        show(sw, b.getAttribute("data-p"), false);
      });
    });
    if (sw.hasAttribute("data-hover")) sw.addEventListener("mouseleave", function () {
      if (!sw.__pinned) show(sw, "", false);                            // hover-only peek -> closes again
    });
  }

  /* ── +N more ────────────────────────────────────────────────────────── */
  function initMore(ul) {
    if (ul.__kb) return; ul.__kb = 1;
    var n = parseInt(ul.getAttribute("data-n") || "3", 10);
    var items = sel(ul, ":scope > li");
    if (items.length <= n + 1) return;                                 // +1 more = just show it
    items.slice(n).forEach(function (li) { li.hidden = true; });
    var more = document.createElement("li");
    more.className = "kb-more-btn";
    var b = document.createElement("button");
    b.type = "button"; b.textContent = "+" + (items.length - n) + " more";
    more.appendChild(b); ul.appendChild(more);
    function toggle() {
      var open = ul.classList.toggle("kb-more-open");
      items.slice(n).forEach(function (li) { li.hidden = !open; });
      b.textContent = open ? "less" : "+" + (items.length - n) + " more";
    }
    ul.__kbToggle = toggle;
    b.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      // a board card has a fixed height, so the rest cannot unfold in place: "+N more" opens the card wide, "less" closes it
      var c = ul.closest && ul.closest(".kb-homes .kb-c");
      if (c) return openCard(c, !c.classList.contains("open"));
      toggle();
    });
  }

  /* ── cards: tap the head -> open wide in place ─────────────────────────── */
  function cardClick(e) {
    var h = e.target.closest && e.target.closest(".kb-c:not(.empty) > .kb-c-h");   // empty card = nothing to open
    if (!h || e.target.closest("a")) return;                           // the area link still navigates
    openCard(h.parentNode, !h.parentNode.classList.contains("open"));
  }
  function openCard(c, open) {                                         // one open card per grid
    sel(c.parentNode, ":scope > .kb-c.open").forEach(function (x) { if (x !== c) setCard(x, false); });
    setCard(c, open);
  }
  function setCard(c, open) {
    c.classList.toggle("open", open);
    var ul = c.querySelector(".kb-more");
    if (ul && ul.__kbToggle && ul.classList.contains("kb-more-open") !== open) ul.__kbToggle();
  }

  /* ── click outside / Esc closes (data-closed switches + open cards) ───── */
  function outside(e) {
    sel(document, ".kb-sw[data-closed]").forEach(function (sw) {
      if (sw.getAttribute("data-on") && !sw.contains(e.target)) { sw.__pinned = 0; show(sw, "", true); }
    });
    sel(document, ".kb-c.open").forEach(function (c) { if (!c.contains(e.target)) setCard(c, false); });
    sel(document, ".kb-tl").forEach(function (t) { if (!t.contains(e.target)) tlTip(t, -1); });   // tapped tooltip (touch)
  }
  function esc(e) {
    if (e.key !== "Escape") return;
    var hit = false;
    sel(document, ".kb-sw[data-closed]").forEach(function (sw) { if (sw.getAttribute("data-on")) { hit = true; sw.__pinned = 0; show(sw, "", true); } });
    sel(document, ".kb-c.open").forEach(function (c) { hit = true; setCard(c, false); });
    if (hit) e.stopPropagation();
  }

  /* ── timeline (.kb-tl): one bar chart for any daily series ────────────────────
     data = <script type=application/json class=kb-tl-data> {metrics:[{k,l}], stack?:{k,l,keys}, agg:"sum"|"avg",
            gran:["d","w","m"], dflt, days:{YYYY-MM-DD:{<k>:n, <stack.k>:{key:n}, x:[detail lines]}}, note?}
     ctl row: day · week · month | metric (stack = stacked bars) | time <-> sort · hover/tap a bar = overlay ·
     wide = scrolls sideways, starts at the newest end · week label = month + w1-5 */
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function pd(s) { var a = s.split("-"); return new Date(+a[0], +(a[1] || 1) - 1, +(a[2] || 1)); }   // YYYY · YYYY-MM · YYYY-MM-DD
  function bkey(s, g) {
    if (g === "d") return s;
    if (g === "m") return s.slice(0, 7);
    if (g === "y") return s.slice(0, 4);
    var d = pd(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d);
  }
  function blabel(k, g) {
    var d = pd(k);
    if (g === "d") return MON[d.getMonth()] + " " + d.getDate() + " " + ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][d.getDay()];
    if (g === "m") return MON[d.getMonth()] + " " + d.getFullYear();
    if (g === "y") return String(d.getFullYear());
    var e = new Date(d); e.setDate(e.getDate() + 6);
    return MON[d.getMonth()] + " w" + Math.ceil(d.getDate() / 7) + " · " + d.getDate() + "." + (d.getMonth() + 1) + "–" + e.getDate() + "." + (e.getMonth() + 1);
  }
  // chart data (names from your own files) reaches innerHTML: escape it at every sink
  function hx(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function nfmt(n) { n = +n || 0; var a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toFixed(1) + " M" : a >= 1e4 ? Math.round(n / 1e3) + " k" : (Math.round(n * 10) / 10).toLocaleString(); }
  function buckets(D, g) {
    var keys = Object.keys(D.days).sort(); if (!keys.length) return [];
    var out = {}, order = [], d = pd(keys[0]), end = pd(keys[keys.length - 1]);
    for (; d <= end; d.setDate(d.getDate() + 1)) {                       // continuous time: empty days = 0 bars, not gaps
      var s = iso(d), k = bkey(s, g);
      if (!out[k]) { out[k] = { k: k, n: 0, v: {}, st: {}, x: [] }; order.push(k); }
      var r = D.days[s]; if (!r) continue;
      var b = out[k]; b.n++;
      D.metrics.forEach(function (m) {                                  // agg last = stock (open items) at bucket end
        b.v[m.k] = (m.agg === "last" ? 0 : b.v[m.k] || 0) + (+r[m.k] || 0);
      });
      if (D.stack && r[D.stack.k]) Object.keys(r[D.stack.k]).forEach(function (sk) { b.st[sk] = (b.st[sk] || 0) + r[D.stack.k][sk]; });
      (r.x || []).forEach(function (x) { if (b.x.length < 4) b.x.push((g === "d" ? "" : d.getDate() + "." + (d.getMonth() + 1) + " ") + x); });
    }
    return order.map(function (k) {
      var b = out[k];
      if (b.n) D.metrics.forEach(function (m) { if ((m.agg || D.agg) === "avg") b.v[m.k] = b.v[m.k] / b.n; });
      return b;
    });
  }
  function tlDraw(el) {
    var D = el.__D, g = el.__g, mk = el.__m, srt = el.__s, isSt = D.stack && mk === D.stack.k;
    var bs = buckets(D, g), val = function (b) {
      return isSt ? D.stack.keys.reduce(function (a, k) { return a + (b.st[k] || 0); }, 0) : (b.v[mk] || 0);
    };
    if (srt) bs = bs.slice().sort(function (a, b) { return val(b) - val(a); });
    var sc = el.querySelector(".kb-tl-sc"), gap = 2, H = 170, top = 10, base = 132, L = 34;
    var bw = { d: 7, w: 20, m: 40, y: 64 }[g], fit = Math.floor(((sc.clientWidth || 0) - L - 6) / Math.max(bs.length, 1)) - gap;
    bw = Math.min(Math.max(bw, fit), 64);                               // few bars -> stretch to the panel (cap = no fat blobs)
    var max = Math.max.apply(null, bs.map(val).concat([1]));
    var W = L + bs.length * (bw + gap) + 6;
    var y = function (v) { return base - (base - top) * v / max; };
    var s = ['<svg width="' + W + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + hx(D.title || "timeline") + '">',
      '<line class="ax" x1="' + L + '" y1="' + base + '" x2="' + W + '" y2="' + base + '"/>',
      '<text x="' + (L - 4) + '" y="' + (top + 4) + '" text-anchor="end">' + nfmt(max) + "</text>",
      '<text x="' + (L - 4) + '" y="' + base + '" text-anchor="end">0</text>'];
    var tot = 0, nz = 0, lastMo = "";
    bs.forEach(function (b, i) {
      var x = L + i * (bw + gap), v = val(b); tot += v; if (v) nz++;
      s.push('<g data-i="' + i + '"><rect class="hit" x="' + x + '" y="' + top + '" width="' + (bw + gap) + '" height="' + (H - top) + '"/>');
      if (isSt) {
        var yy = base;
        D.stack.keys.forEach(function (k, j) {
          var h = (base - top) * (b.st[k] || 0) / max; if (h < .5) return;
          s.push('<rect class="s' + (j + 1) + '" x="' + x + '" y="' + (yy - h) + '" width="' + bw + '" height="' + Math.max(h - 1, .5) + '"/>');
          yy -= h;
        });
      } else if (v) {
        var t = y(v), r = Math.min(3, bw / 2, base - t);
        s.push('<path class="b" d="M' + x + "," + base + "V" + (t + r) + "Q" + x + "," + t + " " + (x + r) + "," + t + "H" + (x + bw - r) +
          "Q" + (x + bw) + "," + t + " " + (x + bw) + "," + (t + r) + "V" + base + 'Z"/>');
      }
      s.push("</g>");
      var d = pd(b.k), mo = MON[d.getMonth()] + (d.getMonth() === 0 || !lastMo ? " " + String(d.getFullYear()).slice(2) : "");
      if (srt) { if (bw >= 20) s.push('<text x="' + (x + bw / 2) + '" y="' + (base + 12) + '" text-anchor="middle">' + (g === "m" ? MON[d.getMonth()] : d.getDate() + "." + (d.getMonth() + 1)) + "</text>"); }
      else if (g === "w") {
        s.push('<text x="' + (x + bw / 2) + '" y="' + (base + 12) + '" text-anchor="middle">w' + Math.ceil(d.getDate() / 7) + "</text>");
        // first bar late in its month = no month label (would collide with the next one)
        if (MON[d.getMonth()] !== lastMo && (i || d.getDate() <= 21)) s.push('<text class="mo" x="' + x + '" y="' + (base + 26) + '">' + mo + "</text>");
      } else if (g === "d") {
        if (d.getDay() === 1) s.push('<text x="' + x + '" y="' + (base + 12) + '">' + d.getDate() + "</text>");
        if (MON[d.getMonth()] !== lastMo) s.push('<text class="mo" x="' + x + '" y="' + (base + 26) + '">' + mo + "</text>");
      } else if (g === "y") s.push('<text class="mo" x="' + (x + bw / 2) + '" y="' + (base + 12) + '" text-anchor="middle">' + d.getFullYear() + "</text>");
      else s.push('<text class="mo" x="' + (x + bw / 2) + '" y="' + (base + 12) + '" text-anchor="middle">' + mo.split(" ")[0] + "</text>" +
        (d.getMonth() === 0 || i === 0 ? '<text x="' + (x + bw / 2) + '" y="' + (base + 26) + '" text-anchor="middle">' + d.getFullYear() + "</text>" : ""));
      lastMo = MON[d.getMonth()];
    });
    if (!srt && nz) { var av = tot / bs.length; s.push('<line class="avg" x1="' + L + '" y1="' + y(av) + '" x2="' + W + '" y2="' + y(av) + '"><title>avg ' + nfmt(av) + "</title></line>"); }
    sc.innerHTML = s.join("") + "</svg>";
    el.__bs = bs; el.__val = val;
    var leg = el.querySelector(".kb-tl-leg");
    if (isSt) {
      var sum = {}, all = 0;
      bs.forEach(function (b) { D.stack.keys.forEach(function (k) { sum[k] = (sum[k] || 0) + (b.st[k] || 0); all += b.st[k] || 0; }); });
      leg.innerHTML = D.stack.keys.map(function (k, j) {
        return '<span><i class="s' + (j + 1) + '" style="background:var(--kb-cat-' + (j + 1) + ')"></i>' + hx(k) + " " + (all ? Math.round(100 * sum[k] / all) : 0) + "%</span>";
      }).join("") + "<span>· share of all bars shown</span>";
    } else leg.innerHTML = nz ? "<span>avg " + nfmt(tot / bs.length) + " / " + { d: "day", w: "week", m: "month", y: "year" }[g] +
      ((D.metrics.filter(function (m) { return m.k === mk; })[0] || {}).agg === "avg" || D.agg === "avg" ? " (mean of entries)" : "") + " · dashed line</span>" : "";
    if (!srt) sc.scrollLeft = sc.scrollWidth;
  }
  function tlTip(el, i, ev) {
    var tip = el.querySelector(".kb-tl-tip"), b = el.__bs && el.__bs[i], D = el.__D;
    sel(el, "svg g.cur").forEach(function (x) { x.classList.remove("cur"); });
    if (!b) { tip.hidden = true; return; }
    var g = el.querySelector('svg g[data-i="' + i + '"]'); if (g) g.classList.add("cur");
    var h = "<b>" + blabel(b.k, el.__g) + "</b>" + (el.__g !== "d" ? ' <span class="d">· ' + b.n + " days with data</span>" : "");
    D.metrics.forEach(function (m) { h += '<div class="r"><span>' + hx(m.l) + "</span><span>" + nfmt(b.v[m.k]) + "</span></div>"; });
    if (D.stack) {
      var all = D.stack.keys.reduce(function (a, k) { return a + (b.st[k] || 0); }, 0);
      if (all) h += '<div class="d">' + hx(D.stack.l) + ": " + D.stack.keys.filter(function (k) { return b.st[k]; }).map(function (k) {
        return hx(k) + " " + Math.round(100 * b.st[k] / all) + "%"; }).join(" · ") + "</div>";
    }
    if (b.x.length) h += '<div class="d">' + b.x.map(function (x) { return String(x).replace(/[&<>]/g, ""); }).join("<br>") + "</div>";
    tip.innerHTML = h; tip.hidden = false;
    var r = el.getBoundingClientRect(), x = ev.clientX - r.left + 12;
    if (x + tip.offsetWidth > r.width) x = Math.max(0, ev.clientX - r.left - tip.offsetWidth - 12);
    tip.style.left = x + "px"; tip.style.top = Math.max(0, ev.clientY - r.top - tip.offsetHeight - 8) + "px";
  }
  function initTl(el) {
    if (el.__kb) return; el.__kb = 1;
    var js = el.querySelector("script.kb-tl-data"); if (!js) return;
    try { el.__D = JSON.parse(js.textContent); } catch (e) { return; }
    var D = el.__D, gran = D.gran || ["d", "w", "m"];
    el.__g = D.dflt || gran[1] || gran[0]; el.__m = D.metrics[0].k; el.__s = false;
    var ms = D.metrics.map(function (m) { return [m.k, m.l]; }).concat(D.stack ? [[D.stack.k, D.stack.l]] : []);
    var grp = function (name, opts, cur) {
      return '<span class="g" data-g="' + name + '">' + opts.map(function (o) {
        return '<button type="button" data-v="' + hx(o[0]) + '"' + (o[0] === cur ? ' class="on"' : "") + ">" + hx(o[1]) + "</button>"; }).join("") + "</span>";
    };
    var ctl = document.createElement("div"); ctl.className = "kb-tl-ctl";
    ctl.innerHTML = grp("g", gran.map(function (x) { return [x, { d: "day", w: "week", m: "month", y: "year" }[x]]; }), el.__g) +
      (ms.length > 1 ? grp("m", ms, el.__m) : "") + grp("s", [["t", "⏱ time"], ["v", "↓ sort"]], "t");
    var sc = document.createElement("div"); sc.className = "kb-tl-sc";
    var leg = document.createElement("div"); leg.className = "kb-tl-leg";
    var tip = document.createElement("div"); tip.className = "kb-tl-tip"; tip.hidden = true;
    el.appendChild(ctl); el.appendChild(sc); el.appendChild(leg); el.appendChild(tip);
    ctl.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var gname = b.parentNode.getAttribute("data-g"), v = b.getAttribute("data-v");
      sel(b.parentNode, "button").forEach(function (x) { x.classList.toggle("on", x === b); });
      if (gname === "g") el.__g = v; else if (gname === "m") el.__m = v; else el.__s = v === "v";
      tip.hidden = true; tlDraw(el);
    });
    var at = function (e) { var g = e.target.closest && e.target.closest("svg g[data-i]"); tlTip(el, g ? +g.getAttribute("data-i") : -1, e); };
    sc.addEventListener("mousemove", at);
    sc.addEventListener("click", at);
    sc.addEventListener("mouseleave", function () { tlTip(el, -1); });
    tlDraw(el);
  }

  function init(root) {
    root = root || document;
    /* big widget html is written at the page's top level + moved into its tab here:
       nested 2 levels deep the md converter closed the switch early · moved nodes keep their listeners */
    sel(root, ".kb-raw-src[data-raw]").forEach(function (s) {
      var t = root.querySelector('.kb-raw[data-raw="' + s.getAttribute("data-raw") + '"]');
      if (!t) return;
      while (s.firstChild) t.appendChild(s.firstChild);
      s.parentNode.removeChild(s);
    });
    sel(root, ".kb-more").forEach(initMore);
    sel(root, ".kb-sw").forEach(initSwitch);
    sel(root, ".kb-tl").forEach(initTl);
  }
  window.addEventListener("hashchange", function () {                  // TOC click on a heading inside a closed panel -> open it
    var hit = false;                                                   // #<key>=<p> deep link pasted / clicked on the same page
    sel(document, ".kb-sw[data-key]").forEach(function (sw) {
      var w = fromHash(sw);
      if (w && sel(sw, ":scope > .kb-sw-p").some(function (x) { return x.getAttribute("data-p") === w; })) { show(sw, w, false); reveal(sw); hit = true; }
    });
    if (hit) return;
    var t = null;
    try { t = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { return; }
    var p = t && t.closest(".kb-sw-p"), sw = p && p.parentNode;
    if (sw && sw.classList.contains("kb-sw") && (p.hidden || sw.closest(".kb-sw-p[hidden]"))) { show(sw, p.getAttribute("data-p"), false); reveal(sw); t.scrollIntoView(); }
  });
  // Material navigation.tracking writes the heading in view into the url hash on scroll (replaceState({}, "", url))
  // -> app state (#v=cards · #map=…) was lost after a scroll; share / reload opened the wrong tab
  // while an app hash is set, a tracker write (state {} + plain anchor or none) keeps the app hash;
  // our own writes pass state null, Material's code-line links (#__codelineno-…) pass through
  function isAppHash(h) { return /^#[\w-]+=/.test(h || "") && !/kbtoken=/.test(h); }
  function keepAppHash(state, url, cur) {
    if (url == null || !isAppHash(cur) || state === null || typeof state !== "object" || Object.keys(state).length) return url;
    var s = String(url), i = s.indexOf("#"), h = i < 0 ? "" : s.slice(i);
    if (isAppHash(h) || h.indexOf("#__") === 0) return url;
    return (i < 0 ? s : s.slice(0, i)) + cur;
  }
  if (window.history && history.replaceState && !history.__kbKeep) {
    var rs = history.replaceState;
    history.replaceState = function (state, title, url) {
      return rs.call(history, state, title, keepAppHash(state, url, location.hash));
    };
    history.__kbKeep = 1;
  }
  document.addEventListener("click", cardClick);
  document.addEventListener("click", outside, true);
  document.addEventListener("keydown", esc, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { init(); });
  else init();
  window.KBV = { init: init, show: show, keepAppHash: keepAppHash };
})();

/* kb.js — file://-safe search palette, key navigation, jump hints,
   edit bridge and recently-visited for the generated KB html tree.

   Generated data (loaded just before this file, in assets/kb_index.js):
     window.KB_IDX        = [ {u:"home/x.html", t, a:"home", e:"🏠", s:"home/x.md"}, … ]
     window.KB_COMPANIONS = { "home": {todo,notes,res}, "pr/demo": {…}, … }
     window.KB_AREAS      = [ {e:"🏠", pages:[url..]} ] per top tab
     window.KB_CODES      = [ {k:"home", c:"home", e:"🏠", l:"home …", u:"home/todo_home.html"} ] jump codes
     window.KB_FILTERS    = [ {k:["2","m"], p:["‼️","🔥"], s:"", d:"committed or fire"} ] (filter keys)
     window.KB_GO         = "/abs/path/to/md/root"     (optional, absolute source root)
   Site settings (assets/kb_conf.js, loaded before this file):
     window.KBKIT = { owner, others, url, title, editor_url? }
     editor_url = template like "vscode://file{path}:{line}" — enables the `e` key outside kbserve.

   Resolves all urls against the site root, so it works by double-click
   over file:// — no server. Full key table: HELP below / `h` on the page. */
(function () {
  "use strict";
  var IDX = window.KB_IDX || [];
  var COMP = window.KB_COMPANIONS || {};
  var AREAS = window.KB_AREAS || [];
  var CODES = window.KB_CODES || [];
  var FILTERS = window.KB_FILTERS || [];
  var CONF = window.KBKIT || {};
  var SCRAPS = CONF.inboxes && CONF.inboxes.length ? CONF.inboxes : ["inbox"];   // capture targets, no .md (`inboxes` in onething.toml, same list as kbserve)
  var PARKED = window.KB_PARKED || { label: "", keys: [] };   // 1 tab holds all parked projects
  var META = window.KB_META || { label: "", pages: [] };      // the first tab: generated overview pages (dash · today · board …)
  function isMetaTab(a) { return !!META.label && a.textContent.trim() === META.label; }
  function isParkedTab(a) { return !!PARKED.label && a.textContent.trim() === PARKED.label; }
  var GO = window.KB_GO || "";
  var EDITOR_URL = CONF.editor_url || "";

  /* ── root path (read back our own rewritten asset href; theme-agnostic) ──*/
  function rootPrefix() {
    var els = document.querySelectorAll('link[href*="assets/kb.css"], script[src*="assets/kb"]');
    for (var i = 0; i < els.length; i++) {
      var u = els[i].getAttribute("href") || els[i].getAttribute("src") || "";
      var m = u.match(/^(.*?)assets\/kb/);
      if (m) return m[1];
    }
    try { var b = JSON.parse(document.getElementById("__config").textContent).base || ""; return b === "." ? "" : b.replace(/\/?$/, "/"); }
    catch (e) { return ""; }
  }
  var PREFIX = rootPrefix();
  var DEPTH = (PREFIX.match(/\.\.\//g) || []).length;
  function toRoot(u) { return PREFIX + u; }
  /* HERE = the page we're logically on: the nav target once a key fired, before it lands. Fast repeated
     `,` `.` used to read recent from the OLD page and jump to a 3rd file; now the target is recorded at
     once, and flipping back to this page before the nav lands = window.stop(), stay put. */
  var HERE = null;
  function go(u) {
    if (!u) return;
    var rel = /^[^:#?]+\.html$/.test(u) ? u : "";   // root-rel page -> chain it (anchors · urls: plain nav)
    if (rel && HERE && HERE !== REL && rel === REL) { try { window.stop(); } catch (e) {} HERE = REL; recordVisit(REL); return; }
    if (rel) { HERE = rel; recordVisit(rel); }
    location.href = toRoot(u);
  }

  var segs = location.pathname.split("/").filter(Boolean);
  var REL = decodeURIComponent(segs.slice(segs.length - DEPTH - 1).join("/")) || "index.html";
  var AREA = REL.indexOf("/") > 0 ? REL.split("/")[0] : "";       // root files (about.html …) = no area
  var COMP_KEY = (AREA === "pr" && REL.split("/").length > 2) ? "pr/" + REL.split("/")[1] : AREA;
  function codeFor(key) { for (var i = 0; i < CODES.length; i++) if (CODES[i].k === key) return CODES[i]; return null; }

  /* ── kbserve api (http only): /api/ping answers -> full-text grep, ✎ edit, 🖊️ capture.
     file:// or a plain static server -> API stays null, everything else still works. */
  var API = null;
  var apiReady = (/^https?:$/.test(location.protocol) && window.fetch)
    ? window.fetch(toRoot("api/ping"), { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          API = j && j.ok ? j : null;
          // same-machine browser: the server re-hands the token (a browser that clears storage on exit wiped it)
          if (API && API.token) { try { localStorage.setItem("kb_token", API.token); } catch (e) {} }
          return API;
        })
        .catch(function () { return null; })
    : Promise.resolve(null);
  function token() { try { return localStorage.getItem("kb_token") || ""; } catch (e) { return ""; } }
  // `mksite --edit-token` link: #kbtoken=… -> store once, strip from the url (never sent to a server)
  var gotToken = false;
  (function () {
    var m = location.hash.match(/kbtoken=([\w-]+)/);
    if (!m) return;
    try { localStorage.setItem("kb_token", m[1]); gotToken = true; } catch (e) {}
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  })();
  function entryFor(rel) { for (var i = 0; i < IDX.length; i++) if (IDX[i].u === rel) return IDX[i]; return null; }
  function curArea() { for (var i = 0; i < AREAS.length; i++) if (AREAS[i].pages.indexOf(REL) >= 0) return i; return -1; }
  function pageNav(d) {                             // ←/→ : through THIS tab's pages (wraps) = prev/next file
    var gi = curArea();
    if (gi < 0) { toast("not inside an area"); return; }
    var pages = AREAS[gi].pages, n = pages.length;
    go(pages[((pages.indexOf(REL) + d) % n + n) % n]);   // ±5 (^←→) can exceed n
  }
  function areaNav(d) {                             // [ / ] : sibling -> prev/next tab (wraps)
    var n = AREAS.length; if (!n) return;
    var gi = curArea(); if (gi < 0) gi = d > 0 ? -1 : 0;
    var pages = AREAS[((gi + d) % n + n) % n].pages;
    if (pages.length) goView(areaLast(keyOf(pages[0]), pages[0]));   // that area's last view (session)
  }

  /* ── session store (per tab; survives page loads, not the window) ─────────*/
  function sget(k, dflt) { try { var v = sessionStorage.getItem(k); return v === null ? dflt : JSON.parse(v); } catch (e) { return dflt; } }
  function sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* ── zoom (+ / -), mapped onto the tree ────────────────────────────────────
     + : page -> its area's todo -> home.  - : back down the path you came up.  */
  function areaHome() { var c = COMP[COMP_KEY] || {}, gi = curArea(); return c.todo || (gi >= 0 ? AREAS[gi].pages[0] : ""); }
  function genUp() {                                 // nearest generated landing page above this one
    var segs = REL.split("/");
    for (var i = segs.length - 1; i >= 1; i--) {
      var u = segs.slice(0, i).join("/") + "/index.html", e = u !== REL && entryFor(u);
      if (e && !e.s) return u;                       // s = "" -> generated page (no md source)
    }
    return "";
  }
  function zoomOut() {
    var up = (REL === "index.html") ? "" : genUp() || (areaHome() && areaHome() !== REL ? areaHome() : "index.html");
    if (!up) { toast("already at the top"); return; }
    var st = sget("kb_zoom", []); st.push(REL); sset("kb_zoom", st.slice(-20));
    go(up);
  }
  function zoomIn() {
    var st = sget("kb_zoom", []), dn = st.pop();
    sset("kb_zoom", st);
    if (dn) { go(dn); return; }
    var r = recentList().filter(function (x) { return x.u !== REL && x.u !== "index.html"; })[0];
    if (REL === "index.html" && r) go(r.u); else toast("nothing below — zoom out first (+)");
  }

  /* ── toast ──────────────────────────────────────────────────────────────*/
  var toastEl, toastT;
  function toast(msg, ms) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.id = "kb-toast"; document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove("show"); }, ms || 2400);
  }
  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).catch(function () { fallbackCopy(t); });
        return;
      }
    } catch (e) { /* fall through */ }
    fallbackCopy(t);
  }
  function fallbackCopy(t) {                          // never throw — copy is best-effort
    try {
      var ta = document.createElement("textarea");
      ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (e) {}
  }

  /* ── edit: kbserve edits in place; else open the md source via the editor_url
     template (e.g. "vscode://file{path}:{line}"). Browsers can't exec, but they can
     follow a custom scheme: it is fired through a hidden iframe so an unregistered
     scheme doesn't navigate the page away. No editor_url -> toast how to set it. */
  function editorHref(src, line) {
    var path = GO ? GO + "/" + src : src;
    return EDITOR_URL.replace("{path}", encodeURI(path)).replace("{line}", line || 1);
  }
  function edit() {
    var e = entryFor(REL);
    if (!e || !e.s) { toast("nothing to edit here (generated / non-md page)"); return; }
    if (API && API.edit && window.KBEdit) { window.KBEdit.open(e.s); return; }   // kbserve: edit right here
    if (!EDITOR_URL) { toast("no editor: set editor_url in onething.toml"); return; }
    try {
      var f = document.createElement("iframe");
      f.style.display = "none"; f.src = editorHref(e.s);
      document.body.appendChild(f); setTimeout(function () { f.remove(); }, 1500);
    } catch (x) {}
    toast("✎ " + e.s);
  }

  /* ── recently-visited ─────────────────────────────────────────────────────*/
  var RKEY = "kb_recent", RMAX = 14;
  function recentList() { try { return JSON.parse(localStorage.getItem(RKEY)) || []; } catch (e) { return []; } }
  function fileOf(u) { var m = /([^\/]+)\.html$/.exec(u || ""); return m ? m[1] : ""; }   // home/notes_home.html -> notes_home
  function dirOf(u) { var i = (u || "").lastIndexOf("/"); return i < 0 ? "" : u.slice(0, i); }
  function titleOf(u) {
    var e = entryFor(u), t = document.title || u, s = CONF.title || "";
    if (e) return e.t;
    return s && t.slice(-s.length - 3).replace(/^\s+[–-]\s+/, "") === s ? t.slice(0, -s.length - 3) : t;   // drop " – site title"
  }
  /* ── home: walk the tiles by key (←→ Tab = flow order · ↑↓ = grid · PgUp PgDn = section · ↵ = the link itself) ──*/
  function tileKey(e) {
    if (REL !== "index.html" || marks().length) return false;   // hits lit -> Tab = hits
    var tiles = Array.prototype.slice.call(document.querySelectorAll("a.kb-tile"));
    if (!tiles.length) return false;
    var k = e.key, i = tiles.indexOf(document.activeElement), n = tiles.length, j = -1;
    var fwd = k === "ArrowRight" || (k === "Tab" && !e.shiftKey), back = k === "ArrowLeft" || (k === "Tab" && e.shiftKey);
    if (k === "Escape") { if (i < 0) return false; tiles[i].blur(); return true; }
    if (fwd || back) j = i < 0 ? (fwd ? 0 : n - 1) : (i + (fwd ? 1 : n - 1)) % n;           // wraps
    else if (k === "ArrowDown" || k === "ArrowUp") j = i < 0 ? 0 : geoMove(tiles, i, k === "ArrowDown" ? "d" : "u");   // edge -> stays
    else if (k === "Home" || k === "End") j = k === "Home" ? 0 : n - 1;
    else if (k === "PageDown" || k === "PageUp") {   // first tile of the next / this-or-previous section (areas · projects · parked)
      var firsts = Array.prototype.map.call(document.querySelectorAll(".kb-tiles"), function (s) { return tiles.indexOf(s.querySelector("a.kb-tile")); })
        .filter(function (x) { return x >= 0; });
      var s = firsts.filter(function (f) { return f <= i; }).length - 1;
      j = k === "PageDown" ? firsts[Math.min(s + 1, firsts.length - 1)] : firsts[Math.max(i > firsts[s] ? s : s - 1, 0)];
    }
    else return false;
    if (j >= 0) { tiles[j].focus(); tiles[j].scrollIntoView({ block: "nearest" }); }
    return true;
  }
  function prevFile() {                             // . = the page before this one (recent[0] = here) -> again = flip back
    var here = HERE || REL;
    var r = recentList().filter(function (x) { return x.u !== here; })[0];
    if (r) go(r.u); else toast("no prev file yet");
  }
  function recordVisit(u) {
    u = u || REL;
    if (!u || /(^|\/)404\.html$/.test(u)) return;
    var list = recentList().filter(function (x) { return x.u !== u; });
    var e = u === REL ? null : entryFor(u);         // nav target: index title or the path (page re-records on load)
    list.unshift({ u: u, t: u === REL ? titleOf(u) : (e ? e.t : u), ts: Date.now() });
    try { localStorage.setItem(RKEY, JSON.stringify(list.slice(0, RMAX))); } catch (e) {}
  }
  function keyOf(u) {                               // page url -> area key (same rule as COMP_KEY)
    var p = u.split("/");
    return p.length < 2 ? "" : (p[0] === "pr" && p.length > 2) ? "pr/" + p[1] : p[0];
  }
  // ago(epoch s) is defined once, in the list section below — a second ms-based def here was shadowed by it (hoisting)
  var RSHOW = 5;                                    // home: top 5, the rest behind "more" (tiles stay on top)
  var NEW = window.KB_NEW || [];                  // mksite: newest docs by first git add, shown next to "recent"
  function renderRecent() {
    var host = document.getElementById("kb-recent"); if (!host) return;
    var list = recentList().filter(function (x) { return x.u !== "index.html"; });
    function row(x, ms) {
      // filename = the row (files, not H1s · H1s carry raw md links) · dir dim · H1 = hover
      var k = keyOf(x.u), c = codeFor(k), f = entryFor(x.u), src = f && f.s ? f.s : "", name = src ? src.split("/").pop().replace(/\.md$/, "") : "";
      var dir = src ? dirOf(src) : "", sub = dir && k && dir.indexOf(k) === 0 ? dir.slice(k.length).replace(/^\//, "") : dir;
      return '<a class="kbr-row" href="' + esc(toRoot(x.u)) + '" title="' + esc((x.t || "") + (src ? "  · " + src : "")) + '">' +
        '<span class="kbr-e">' + esc(c ? c.e : "📄") + '</span><span class="kbr-t">' +
        (name ? (sub ? '<span class="kbr-d">' + esc(sub) + "/</span>" : "") + esc(name) : esc(x.t || x.u)) + '</span><span class="kbr-m">' +
        esc((c ? c.c : k || "go") + (x.ts ? " · " + ago(ms ? x.ts / 1000 : x.ts) : "")) + "</span></a>";   // ago() takes epoch s
    }
    function col(title, items, ms) {
      if (!items.length) return "";
      var top = items.slice(0, RSHOW), rest = items.slice(RSHOW);
      return '<div class="kbr-col"><div class="kb-sec">' + title + '</div><div class="kbr-list">' +
        top.map(function (x) { return row(x, ms); }).join("") + "</div>" +
        (rest.length ? '<details class="kbr-more"><summary>+' + rest.length + " more</summary>" +
          '<div class="kbr-list">' + rest.map(function (x) { return row(x, ms); }).join("") + "</div></details>" : "") + "</div>";
    }
    var fresh = NEW.filter(function (x) { return entryFor(x.u); });
    host.innerHTML = (list.length || fresh.length ? '<div class="kbr-cols">' + col("recent", list, true) + col("new 🌱", fresh, false) + "</div>" : "");
  }

  /* ── page views + filters (t/d/a/v + filter keys) ──────────────────────────
     Filters work on lines of the rendered article.
     Sections classify by heading (h1/h2 only; h3+ inherit).
     view = todo|done|all persists per tab (←/→ through files keeps it). */
  function article() { return document.querySelector("article.md-content__inner") || document.querySelector(".md-typeset"); }
  function classify(txt) {
    var low = txt.toLowerCase();
    if (low.indexOf("done") >= 0 || txt.indexOf("✔️") >= 0 || txt.indexOf("✅") >= 0) return "done";
    if (low.indexOf("backlog") >= 0 || txt.indexOf("🔵") >= 0 || txt.indexOf("💭") >= 0) return "backlog";   // 💭 someday
    return "todo";
  }
  function blocks() {                               // [{el, sec, head}] top-level article children w their section
    var art = article(), out = [], sec = "todo", head = "";
    if (!art) return out;
    Array.prototype.forEach.call(art.children, function (el) {
      if (/^H[12]$/.test(el.tagName)) { sec = classify(el.textContent); head = el.textContent; }
      out.push({ el: el, sec: sec, head: head });
    });
    return out;
  }
  function clearMarks() {
    var art = article(); if (!art) return;
    art.classList.remove("kb-filt");
    Array.prototype.forEach.call(art.querySelectorAll(".kb-hit,.kb-keep,.kb-off"), function (el) {
      el.classList.remove("kb-hit", "kb-keep", "kb-off");
    });
  }
  var VIEWS = { all: "all", todo: "todo ⏳", done: "done ✔️" };
  function setView(mode, quiet) {
    clearMarks(); curFilter = null;
    sset("kb_view", mode);
    if (mode === "all") { if (!quiet) toast("view: all"); return true; }
    var bl = blocks(), n = 0;
    bl.forEach(function (b) {
      var on = b.sec === mode && !/^H1$/.test(b.el.tagName);
      if (!on && !/^H1$/.test(b.el.tagName)) b.el.classList.add("kb-off");
      if (on && !/^H[1-6]$/.test(b.el.tagName)) n++;
    });
    if (!n) {                                         // nothing in this view — keep the page readable instead
      clearMarks(); sset("kb_view", "all");
      if (!quiet) toast("no " + mode + " section here");
      return false;
    }
    if (!quiet) toast("view: " + VIEWS[mode] + "   (a = all)");
    return true;
  }
  function toggleView(mode) { setView(sget("kb_view", "all") === mode ? "all" : mode); }

  var DATE_RE = /@(\d{6}|\d{3,4})(?!\d)/g;
  function parseDate(dg) {                          // @MMDD (next occurrence) or @YYMMDD
    var t = new Date(); t.setHours(0, 0, 0, 0);
    if (dg.length <= 4) {
      var d = new Date(t.getFullYear(), +dg.slice(0, -2) - 1, +dg.slice(-2));
      if (d < t) d.setFullYear(t.getFullYear() + 1);
      return d;
    }
    return new Date(2000 + +dg.slice(0, 2), +dg.slice(2, 4) - 1, +dg.slice(4));
  }
  function ownText(el) {                            // li text minus its nested lists
    var s = "";
    Array.prototype.forEach.call(el.childNodes, function (c) {
      if (!(c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName))) s += c.textContent;
    });
    return s;
  }
  function lineHit(f, txt, sec, head) {
    var pats = f.p, i;
    if (pats.indexOf("📆") >= 0 || pats.indexOf("⏰") >= 0) {   // date views
      if (sec === "done" || txt.indexOf("✔️") >= 0) return false;
      var ds = [], m; DATE_RE.lastIndex = 0;
      while ((m = DATE_RE.exec(txt))) ds.push(parseDate(m[1]));
      if (pats.indexOf("📆") >= 0) return ds.length > 0;
      var wk = new Date(); wk.setHours(0, 0, 0, 0); wk.setDate(wk.getDate() + 7);
      for (i = 0; i < pats.length; i++) if ((pats[i] === "⏰" || pats[i] === "🔥") && txt.indexOf(pats[i]) >= 0) return true;
      return ds.some(function (d) { return d <= wk; });
    }
    if (f.s && head.toLowerCase().indexOf(f.s.toLowerCase()) >= 0) return true;
    for (i = 0; i < pats.length; i++) if (txt.indexOf(pats[i]) >= 0) return true;
    return false;
  }
  var curFilter = null;
  function runFilter(f) {
    if (curFilter === f) { setView("all", true); toast("filter off"); return; }   // same key again = toggle off
    clearMarks();
    var art = article(); if (!art) return;
    var hits = 0, secHit = {};
    var dated = f.p.indexOf("📆") >= 0 || f.p.indexOf("⏰") >= 0;
    blocks().forEach(function (b) {
      var el = b.el, any = false;
      if (/^H[1-6]$/.test(el.tagName)) return;
      var lis = el.querySelectorAll("li");
      // pattern in the section header (`## 🔵` + b) -> the whole section is the hit
      var headHit = !dated && f.p.some(function (p) { return b.head.indexOf(p) >= 0; });
      if (headHit) {
        el.classList.add("kb-hit"); any = true;
        hits += lis.length ? el.querySelectorAll(":scope > li").length || 1 : 1;
        Array.prototype.forEach.call(lis, function (li) { li.classList.add("kb-hit"); });
      } else if (lis.length) {
        Array.prototype.forEach.call(lis, function (li) {
          if (!lineHit(f, ownText(li), b.sec, b.head)) return;
          li.classList.add("kb-hit"); hits++; any = true;
          for (var p = li.parentElement; p && p !== el; p = p.parentElement) if (p.tagName === "LI") p.classList.add("kb-keep");
        });
      } else if (el.querySelectorAll("tr").length) {
        Array.prototype.forEach.call(el.querySelectorAll("tbody tr"), function (tr) {
          if (lineHit(f, tr.textContent, b.sec, b.head)) { tr.classList.add("kb-hit"); hits++; any = true; }
        });
      } else if (lineHit(f, el.textContent, b.sec, b.head)) { hits++; any = true; el.classList.add("kb-hit"); }
      if (any) { el.classList.add("kb-keep"); secHit[b.head] = 1; }
    });
    if (!hits) { toast("no " + f.p.join(" ") + " here"); return; }
    blocks().forEach(function (b) {                  // keep the headers of sections with hits (context)
      if (/^H[1-6]$/.test(b.el.tagName) && (secHit[b.el.textContent] || b.el.tagName === "H1")) b.el.classList.add("kb-keep");
    });
    art.classList.add("kb-filt"); curFilter = f;
    toast((f.p.join(" ") || f.s) + " " + f.d + " — " + hits + " hit" + (hits > 1 ? "s" : "") + "   (same key / a / esc = off)", 3200);
  }
  function filterFor(key) {
    for (var i = 0; i < FILTERS.length; i++) if (FILTERS[i].k.indexOf(key) >= 0) return FILTERS[i];
    return null;
  }

  /* ── v : cycle all -> todo -> done -> notes -> res -> all ───────────────────
     notes/res are separate pages here -> remember where the cycle started, so its
     last step ("all") brings you back there. */
  function cycleView() {
    var c = COMP[COMP_KEY] || {}, cyc = sget("kb_vcyc", null), v = sget("kb_view", "all");
    if (cyc && cyc.at === REL) {                     // we're on the notes/res step
      if (cyc.step === "notes" && c.res && c.res !== REL) { sset("kb_vcyc", { at: c.res, step: "res", from: cyc.from }); go(c.res); return; }
      sset("kb_vcyc", null); setView("all", true); go(cyc.from); return;
    }
    if (v === "all" && setView("todo")) return;
    if ((v === "all" || v === "todo") && setView("done")) return;
    setView("all", true);
    var step = c.notes && c.notes !== REL ? "notes" : (c.res && c.res !== REL ? "res" : "");
    if (!step) { toast("view: all"); return; }
    sset("kb_vcyc", { at: c[step], step: step, from: REL });
    go(c[step]);
  }
  /* todo / notes / res = toggles: press on the companion -> back to where you came from */
  function companion(kind, label) {
    var c = COMP[COMP_KEY] || {};
    if (!c[kind]) { toast("no " + label + " for " + (COMP_KEY || "home")); return; }
    if (c[kind] !== REL) { sset("kb_back_" + kind, REL); go(c[kind]); return; }
    var back = compBack(kind);
    sset("kb_back_" + kind, null);
    if (back) go(back); else toast("already on " + label + " — nothing to toggle back to");
  }
  function compBack(kind) {                         // stored origin, else last page visited before this one
    var b = sget("kb_back_" + kind, null);
    if (b && b !== REL) return b;
    var r = recentList().filter(function (x) { return x.u !== REL && x.u !== "index.html"; })[0];
    return r ? r.u : "";
  }

  /* ── search / command palette ─────────────────────────────────────────────
     default source = all pages (+ jump codes pinned on top). l / L reuse it with a
     fixed list (this area's pages · this page's links). */
  var ov, input, results, hintEl, countEl, sel = 0, view = [], fixed = null;
  function countDraw() {                            // hit count · text hits + n files
    if (!countEl) return;
    var n = view.filter(function (it) { return !it.code && !it.act; }).length, files = {};
    view.forEach(function (it) { if (it.snip) files[it.u] = 1; });
    var nf = Object.keys(files).length;
    countEl.textContent = !(input && input.value.trim()) ? "" : n + " hit" + (n === 1 ? "" : "s") + (nf > 1 ? " · " + nf + " files" : "");
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function hl(text, toks) {
    var out = esc(text);
    toks.forEach(function (t) { if (!t) return; out = out.replace(new RegExp("(" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"), "<mark>$1</mark>"); });
    return out;
  }
  /* modes (Tab cycles · chips tap): name = titles·paths·emoji·dirs ·
     text = every line of every file (kbserve /api/grep, else lazy kb_text.js) · area · page
     scopes: 🌐 all (names · text) · 📂 area = current area / pr (names + text) · 📄 this file
     page keys: / all · A area · ^F / * this file · Tab cycles in the box */
  var MODES = [["name", "🌐 names + dirs"], ["text", "🌐 text · all"], ["area", "📂 area"], ["page", "📄 this file"], ["rag", "🧠 meaning"]];
  function hasRag() { return !!(API && API.rag); }  // a plugin on the server answers by meaning (`serve` hook) -> 5th mode, else hidden
  function modes() { return MODES.filter(function (m) { return m[0] !== "rag" || hasRag(); }); }
  var mode = "name", modesEl;
  function build() {
    ov = document.createElement("div"); ov.id = "kbp-overlay";
    ov.innerHTML = '<div id="kbp-box"><input id="kbp-input" autocomplete="off" spellcheck="false" enterkeyhint="go">' +
      '<div id="kbp-modes">' + MODES.map(function (m) { return '<button type="button" data-m="' + m[0] + '">' + m[1] + "</button>"; }).join("") +
      '<span id="kbp-count"></span></div><ul id="kbp-results"></ul><div id="kbp-hint"></div></div>';
    document.body.appendChild(ov);
    input = ov.querySelector("#kbp-input"); results = ov.querySelector("#kbp-results"); hintEl = ov.querySelector("#kbp-hint");
    modesEl = ov.querySelector("#kbp-modes"); countEl = ov.querySelector("#kbp-count");
    Array.prototype.forEach.call(modesEl.children, function (b) {
      b.addEventListener("click", function () { setMode(b.dataset.m); input.focus(); });
    });
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    input.addEventListener("input", refresh);
    input.addEventListener("keydown", paletteKey);
  }
  var PH = { name: "find: title · path · dir · 🔎 emoji · jump code", text: "grep every file — words on 1 line",
             area: "find in " + COMP_KEY + " — names + text", page: "find in this file",
             rag: "ask by meaning, any words: what did I decide about the roof?" };
  function setMode(m) {
    if (m === "rag" && !hasRag()) m = "name";
    mode = m;
    Array.prototype.forEach.call(modesEl.children, function (b) {
      b.classList.toggle("on", b.dataset.m === m);
      if (b.dataset.m === "rag") b.hidden = !hasRag();
      if (b.dataset.m === "area") b.textContent = "📂 " + COMP_KEY;
    });
    input.placeholder = PH[m];
    refresh();
  }

  /* dirs as results: "ml" -> home/ml/ -> its landing (todo › index › notes › first page) */
  var DIRS = null;
  function dirLanding(d) {
    var own = [], deep = [];
    IDX.forEach(function (e) {
      if (e.u.indexOf(d + "/") !== 0) return;
      (e.u.slice(d.length + 1).indexOf("/") < 0 ? own : deep).push(e.u);
    });
    var pool = own.length ? own : deep, rank = function (u) {
      var n = u.split("/").pop();
      return /^todo/.test(n) ? 0 : n === "index.html" ? 1 : /^notes/.test(n) ? 2 : 3;
    };
    pool.sort(function (a, b) { return rank(a) - rank(b) || (a < b ? -1 : 1); });
    return pool[0] || "";
  }
  function dirs() {
    if (DIRS) return DIRS;
    var seen = {}; DIRS = [];
    IDX.forEach(function (e) {
      var p = e.u.split("/");
      for (var i = 1; i < p.length; i++) {
        var d = p.slice(0, i).join("/");
        if (seen[d]) continue;
        seen[d] = 1;
        var c = codeFor(d);
        DIRS.push({ u: dirLanding(d), t: d + "/", e: c ? c.e : "📁", p: "dir" });
      }
    });
    return DIRS;
  }

  /* full-text: server grep (fresh source) or the lazily loaded corpus (file://) */
  var textT = 0, textSeq = 0;
  function loadText(cb) {
    if (window.KB_TEXT) { cb(); return; }
    var s = document.createElement("script");
    s.src = toRoot("assets/kb_text.js"); s.onload = cb;
    s.onerror = function () { results.innerHTML = '<li class="kbp-empty">no text index (rebuild with mksite)</li>'; };
    document.head.appendChild(s);
  }
  /* same shape as kbserve /api/grep: + h (parent headings, fence-aware) · c ([first line no, ±CTX lines]) */
  var CTX = 4, HEAD = /^(#{1,6})\s+\S/, FENCE = /^\s*(```|~~~)/;
  function grepLocal(toks, under) {
    var out = [];
    (window.KB_TEXT || []).forEach(function (f) {
      if (under && f[0].indexOf(under + "/") !== 0) return;
      var n = 0, lines = f[1].split("\n"), stack = [], fence = false;
      for (var i = 0; i < lines.length && n < 5; i++) {
        var low = lines[i].toLowerCase(), a = Math.max(0, i - CTX);
        if (toks.every(function (t) { return low.indexOf(t) >= 0; })) {
          out.push({ u: f[0], n: i + 1, l: lines[i].trim().slice(0, 240),
                     h: stack.map(function (x) { return x[1]; }),
                     c: [a + 1, lines.slice(a, i + CTX + 1).map(function (x) { return x.slice(0, 200); })] });
          n++;
        }
        var m;
        if (FENCE.test(lines[i])) fence = !fence;
        else if (!fence && (m = HEAD.exec(lines[i]))) {
          var lvl = m[1].length;
          stack = stack.filter(function (x) { return x[0] < lvl; }).concat([[lvl, lines[i].trim().slice(0, 120)]]);
        }
      }
    });
    return out.slice(0, 200);
  }
  /* Ctrl-1 = context (grep -C) under the selected hit · sticky */
  var showCtx = !!sget("kb_pctx", false);
  function ctxHtml(it, toks) {
    if (!it.c || !it.c[1]) return "";
    return '<div class="kbp-ctx">' + it.c[1].map(function (l, j) {
      var no = it.c[0] + j, hit = no === it.n;
      return '<div class="kbp-cl' + (hit ? " kbp-chit" : "") + '"><span class="kbp-cn">' + no + "</span>" +
        (hit ? hl(l, toks) : esc(l)) + "</div>";
    }).join("") + "</div>";
  }
  function around(line, toks) {                    // long line -> start just before the first hit, so it's visible
    var i = line.toLowerCase().indexOf(toks[0]);
    return i > 40 ? "…" + line.slice(i - 30) : line;
  }
  function textHits(hits, toks, pre) {
    var order = {};                                 // same file -> contiguous (first appearance keeps the rank)
    hits.forEach(function (h, i) { if (!(h.u in order)) order[h.u] = i; });
    hits = hits.map(function (h, i) { return [order[h.u], i, h]; })
      .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
    view = hits.map(function (h) {
      var e = entryFor(h.u) || { t: h.u, e: "" };
      return { u: h.u, t: e.t, e: e.e, n: h.n, snip: around(h.l, toks), p: h.u.replace(/\.html$/, "") + ":" + h.n, hl: toks.join(" "),
               h: h.h, c: h.c };
    });
    view = (pre || []).concat(view);                 // area scope: name hits first, then text hits
    render(toks);
  }
  function refreshText(q, toks, under, pre) {       // under = "pr/demo" -> only that subtree · pre = rows shown above
    clearTimeout(textT);
    pre = pre || [];
    if (q.length < 2) {
      view = pre;
      if (pre.length) render(toks); else results.innerHTML = '<li class="kbp-empty">type 2+ chars</li>';
      return;
    }
    var seq = ++textSeq;
    if (pre.length) { view = pre.slice(); render(toks); }   // name hits now · text hits append when grep lands
    var local = function () { loadText(function () { if (seq === textSeq) textHits(grepLocal(toks, under), toks, pre); }); };
    textT = setTimeout(function () {
      if (API) {
        window.fetch(toRoot("api/grep?q=" + encodeURIComponent(q) + (under ? "&under=" + encodeURIComponent(under) : "")), { cache: "no-store" })
          .then(function (r) { return r.json(); })
          .then(function (j) { if (seq === textSeq) textHits(j.hits || [], toks, pre); })
          .catch(function () { if (seq === textSeq) local(); });
      } else local();
    }, 160);
  }
  /* by meaning: the server ranks -> keep its order (no regroup by file) · w = words to land on (the question's own
     words need not be on the page) · an answer takes 0.3-3 s -> longer pause before asking, 3+ characters */
  var ragT = 0;
  function refreshRag(q) {
    clearTimeout(ragT);
    var seq = ++textSeq;
    if (q.length < 3) { view = []; results.innerHTML = '<li class="kbp-empty">type 3+ characters: a question or a fact, any words</li>'; return; }
    ragT = setTimeout(function () {
      results.innerHTML = '<li class="kbp-empty">🧠 thinking…</li>';
      window.fetch(toRoot("api/rag?q=" + encodeURIComponent(q)), { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (seq !== textSeq) return;
          if (j.err) { results.innerHTML = '<li class="kbp-empty">🧠 ' + esc(j.err) + "</li>"; return; }
          view = nameHits(q.toLowerCase().split(/\s+/), 3).concat((j.hits || []).map(function (h) {
            var e = entryFor(h.u) || { t: h.u, e: "" };
            return { u: h.u, t: e.t, e: e.e, n: h.n, snip: h.l || "", p: h.u.replace(/\.html$/, "") + ":" + h.n,
                     hl: h.w || "", h: h.h, c: h.c, sc: h.sc };
          }));
          render([]);
        })
        .catch(function () { if (seq === textSeq) results.innerHTML = '<li class="kbp-empty">🧠 the server did not answer</li>'; });
    }, 450);
  }
  function inArea(it) {                             // name / dir row lives under the current area / pr
    var k = COMP_KEY + "/";
    return it.p === "dir" ? it.t.indexOf(k) === 0 && it.t !== k : (it.u || "").indexOf(k) === 0;
  }

  /* this page: each paragraph / list line / row / heading = 1 result */
  function pageHits(toks) {
    var art = article(), out = [];
    if (!art) return out;
    Array.prototype.forEach.call(art.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,td,pre,blockquote > p"), function (el) {
      if (el.closest(".kb-off")) return;
      var txt = (el.tagName === "LI" ? ownText(el) : el.textContent).replace(/\s+/g, " ").trim(), low = txt.toLowerCase();
      if (!txt || !toks.every(function (t) { return low.indexOf(t) >= 0; })) return;
      out.push({ u: "", el: el, t: txt.slice(0, 160), e: /^H\d$/.test(el.tagName) ? "§" : "·", p: el.tagName.toLowerCase() });
    });
    return out.slice(0, 150);
  }

  /* highlight + scroll to a search hit (same page, or after landing from text mode) */
  function clearHl() {
    Array.prototype.forEach.call(document.querySelectorAll("mark.kb-hl"), function (m) {
      var p = m.parentNode; m.replaceWith(document.createTextNode(m.textContent)); p.normalize();
    });
    Array.prototype.forEach.call(document.querySelectorAll(".kb-hlblk"), function (el) { el.classList.remove("kb-hlblk"); });
    hitI = -1; hitBarDraw();
  }
  function highlight(q, root) {
    root = root || article(); if (!root || !q) return null;
    var toks = q.toLowerCase().split(/\s+/).filter(Boolean).sort(function (a, b) { return b.length - a.length; });
    var src = "(" + toks.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|") + ")";
    var re = new RegExp(src, "ig"), has = new RegExp(src, "i");
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [], n;
    while ((n = walker.nextNode())) if (has.test(n.nodeValue) && !n.parentNode.closest("script,style,mark,.headerlink")) nodes.push(n);
    var first = null;
    nodes.slice(0, 300).forEach(function (node) {
      var frag = document.createDocumentFragment(), s = node.nodeValue, last = 0, m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        var mk = document.createElement("mark"); mk.className = "kb-hl"; mk.textContent = m[0];
        frag.appendChild(mk); first = first || mk; last = re.lastIndex;
      }
      frag.appendChild(document.createTextNode(s.slice(last)));
      var blk = node.parentNode.closest(HLBLK);       // + a faint wash on the line/para holding it
      if (blk) blk.classList.add("kb-hlblk");
      node.parentNode.replaceChild(frag, node);
    });
    hitBarDraw();
    return first;
  }
  var HLBLK = "li,p,td,th,pre,h1,h2,h3,h4,h5,h6,blockquote";
  function landOn(q, d) {                           // highlight all, jump to the first block holding every word
    var first = highlight(q), toks = q.toLowerCase().split(/\s+/).filter(Boolean), art = article(), best = null;
    if (d < 0) { hitGo(-1); return; }              // came back from the next file -> start at the last mark
    if (art) Array.prototype.some.call(art.querySelectorAll("li,p,td,h1,h2,h3,h4,h5,h6,pre"), function (el) {
      var t = (el.tagName === "LI" ? ownText(el) : el.textContent).toLowerCase();
      if (toks.every(function (k) { return t.indexOf(k) >= 0; })) { best = el; return true; }
      return false;
    });
    best = best || (first && first.closest(HLBLK)) || first;
    if (best) hitAt(best, 1);
    flash(best);
  }

  /* ── hit stepping: Tab / ⇧Tab (or the pill's ‹ ›) walk the marks, the current one pops ──
     past the last mark -> next file of the text search that led here (kb_hits) */
  var hitI = -1, hitBar;
  function marks() { return document.querySelectorAll("mark.kb-hl"); }
  function hitAt(el, d) {                           // current = first mark inside el (else nearest after it)
    var m = marks(), j = -1;
    for (var i = 0; i < m.length && j < 0; i++) if (el.contains(m[i])) j = i;
    if (j < 0) for (i = 0; i < m.length && j < 0; i++) if (el.compareDocumentPosition(m[i]) & 4) j = i;
    setHit(j < 0 ? (d < 0 ? m.length - 1 : 0) : j, true);
  }
  function setHit(j, quiet) {
    var m = marks(); if (!m.length) return;
    if (m[hitI]) m[hitI].classList.remove("cur");
    hitI = j; m[j].classList.add("cur");
    if (!quiet) m[j].scrollIntoView({ block: "center" });
    hitBarDraw();
  }
  function hitFiles() { var h = sget("kb_hits", null); return h && h.f && h.f.indexOf(REL) >= 0 ? h : null; }
  function hitGo(d) {
    var m = marks(); if (!m.length) return false;
    var j = hitI < 0 ? (d > 0 ? 0 : m.length - 1) : hitI + d;
    if (j >= m.length || j < 0) {
      var h = hitFiles(), fi = h ? h.f.indexOf(REL) + d : -1;
      if (h && fi >= 0 && fi < h.f.length) { sset("kb_hl", h.q); sset("kb_hldir", d); go(h.f[fi]); return true; }
      toast(d > 0 ? "↻ last hit — back to the first" : "↻ first hit — on to the last", 1200);
      j = (j + m.length) % m.length;
    }
    setHit(j); return true;
  }
  function hitJump(n) {                             // ±5: clamps at the ends · already at the end -> on to the next file (hitGo)
    var m = marks(); if (!m.length) return;
    if (hitI < 0) { setHit(n > 0 ? Math.min(n - 1, m.length - 1) : Math.max(m.length + n, 0)); return; }
    var j = hitI + n;
    if ((j >= m.length && hitI === m.length - 1) || (j < 0 && hitI === 0)) { hitGo(n > 0 ? 1 : -1); return; }
    setHit(Math.max(0, Math.min(m.length - 1, j)));
  }
  function hitBarDraw() {
    var m = marks();
    if (!m.length) { if (hitBar) hitBar.classList.remove("open"); return; }
    if (!hitBar) {
      hitBar = document.createElement("div"); hitBar.id = "kb-hitbar";
      document.body.appendChild(hitBar);
      hitBar.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b) return;
        if (b.dataset.d === "x") clearHl(); else hitGo(+b.dataset.d);
      });
    }
    var h = hitFiles(), fi = h ? h.f.indexOf(REL) : -1;
    hitBar.innerHTML = '<button type="button" data-d="-1" title="⇧Tab">‹</button><span>' + (hitI + 1 || "–") + " / " + m.length +
      (h && h.f.length > 1 ? ' <i>· file ' + (fi + 1) + " / " + h.f.length + "</i>" : "") +
      '</span><button type="button" data-d="1" title="Tab">›</button><button type="button" data-d="x" title="esc">✕</button>';
    hitBar.classList.add("open");
  }
  function flash(el) {
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.add("kb-flash"); setTimeout(function () { el.classList.remove("kb-flash"); }, 1600);
  }
  function actionsFor() {
    var c = COMP[COMP_KEY] || {}, acts = [];
    if (c.todo) acts.push({ u: c.todo, t: "todo — " + COMP_KEY, e: "✅" });
    if (c.notes) acts.push({ u: c.notes, t: "notes — " + COMP_KEY, e: "📝" });
    if (c.res) acts.push({ u: c.res, t: "res — " + COMP_KEY, e: "📌" });
    acts.push({ u: "index.html", t: "home", e: "🏠" });
    recentList().forEach(function (x) { if (x.u !== REL && x.u !== "index.html") acts.push({ u: x.u, t: "recent · " + (x.t || x.u), e: "🕐" }); });
    return acts;
  }
  function codeHits(q) {                            // `home` `health` … = jump codes
    var exact = [], pre = [];
    CODES.forEach(function (c) {
      var it = { u: c.u, t: c.c + (c.l ? " — " + c.l : ""), e: c.e || "📁", code: 1 };
      if (c.c === q) exact.push(it); else if (q.length >= 1 && c.c.indexOf(q) === 0) pre.push(it);
    });
    return exact.concat(pre);
  }
  function score(it, toks) {
    var hT = it.t.toLowerCase(), hU = it.u.toLowerCase(), s = 0;
    var hF = it.p === "dir" ? "" : it.s ? it.s.split("/").pop().replace(/\.md$/, "").toLowerCase() : fileOf(hU);   // md name (README ≠ index) · dir -> its landing's name ≠ its name
    for (var j = 0; j < toks.length; j++) {
      var tk = toks[j];
      if (tk.length > 3 && /\.md$/.test(tk)) {        // `foo.md` = file name only · exact name ≫ part
        tk = tk.slice(0, -3);
        if (hF && hF.indexOf(tk) >= 0) { s += hF === tk ? 9 : 3; continue; }
        return -1;
      }
      if (hT.indexOf(tk) >= 0 || hF.indexOf(tk) >= 0) s += 3;    // filename = as strong as the title
      else if ((it.e || "").indexOf(tk) >= 0 || it.t.indexOf(tk) >= 0) s += 2;
      else if (hU.indexOf(tk) >= 0) s += 1;
      else return -1;
    }
    return s - it.t.length * 0.002;
  }
  function nameHits(toks, n) {                      // files whose NAME holds every token -> shown first in text mode
    if (!toks.length) return [];
    var out = [];
    IDX.forEach(function (it) {
      var f = it.s ? it.s.split("/").pop().replace(/\.md$/, "").toLowerCase() : fileOf(it.u.toLowerCase());
      if (f && toks.every(function (t) { return f.indexOf(t.replace(/\.md$/, "")) >= 0; })) out.push([f === toks.join(" ") ? 1 : 0, it]);
    });
    out.sort(function (a, b) { return b[0] - a[0] || a[1].u.length - b[1].u.length; });
    return out.slice(0, n).map(function (x) { return x[1]; });
  }
  function refresh() {
    var q = input.value.trim().toLowerCase(), toks = q ? q.split(/\s+/) : [];
    if (fixed) {
      view = toks.length ? fixed.filter(function (it) { return score(it, toks) >= 0; }) : fixed.slice();
      render(toks); return;
    }
    if (mode === "text") { refreshText(q, toks, undefined, nameHits(toks, 3)); return; }
    if (mode === "rag") { refreshRag(q); return; }
    if (mode === "area") {
      var pool0 = IDX.concat(dirs()).filter(inArea), nm = [];
      if (!toks.length) { view = pool0.slice(0, 60); render(toks); return; }
      pool0.forEach(function (it) { var s = score(it, toks); if (s >= 0) nm.push([s, it]); });
      nm.sort(function (a, b) { return b[0] - a[0]; });
      refreshText(q, toks, COMP_KEY, nm.slice(0, 15).map(function (x) { return x[1]; }));
      return;
    }
    if (mode === "page") {
      view = toks.length ? pageHits(toks) : [];
      if (!toks.length) { results.innerHTML = '<li class="kbp-empty">type to find on this page</li>'; return; }
      render(toks); return;
    }
    if (!toks.length) { view = actionsFor(); render(toks); return; }
    var scored = [], pool = IDX.concat(dirs());
    for (var i = 0; i < pool.length; i++) { var s = score(pool[i], toks); if (s >= 0) scored.push([s, pool[i]]); }
    scored.sort(function (a, b) { return b[0] - a[0]; });
    view = (toks.length === 1 ? codeHits(q) : []).concat(scored.slice(0, 60).map(function (x) { return x[1]; }));
    render(toks);
  }
  function render(toks) {
    sel = 0; countDraw();
    if (!view.length) {
      results.innerHTML = '<li class="kbp-empty">no matches' + (mode === "name" && !fixed && toks.length ? " — <kbd>Tab</kbd> to search all text" : "") + "</li>";
      return;
    }
    // text hits: 1 band per file (own hue, golden angle -> neighbours never alike) · title only on the first line
    var g = -1;
    results.innerHTML = view.map(function (it, i) {
      var grp = "", top = false;
      if (it.snip) {
        top = !i || view[i - 1].u !== it.u; if (top) g++;
        var end = !view[i + 1] || view[i + 1].u !== it.u;
        grp = (top ? " kbp-gtop" : " kbp-gin") + (end ? " kbp-gend" : "") + '" style="--kbp-hue:' + Math.round(g * 137.5 % 360);
      }
      // file + dir rows: name = the anchor, bold + never clipped first · parent dirs dim,
      // shrink first + clip at the LEFT (…/demo/) · name hits show no H1 (just names) · text hits keep it
      var isDir = it.p === "dir" && !it.code && !it.href;
      var f = !it.code && !isDir && !it.href && fileOf(it.u), d = f ? dirOf(it.u) : "";
      var en = f && entryFor(it.u);                   // md source name (README ≠ index.html)
      if (en && en.s) f = en.s.split("/").pop().replace(/\.md$/, "");
      if (isDir) { var segs = it.t.replace(/\/$/, "").split("/"); f = segs.pop(); d = segs.join("/"); }
      var showT = !f || (it.snip && it.t.toLowerCase() !== f.toLowerCase());
      var head = it.snip && !top ? '<span class="kbp-path">:' + esc(it.n) + "</span>" :
        '<span class="kbp-emoji">' + (it.e ? esc(Array.from(it.e).slice(0, 2).join("")) : "📄") + "</span>" +   // code points: never split a surrogate pair
        (f ? '<span class="kbp-file">' + (d ? '<span class="kbp-dir"><bdi>' + esc(d) + "/</bdi></span>" : "") +
             '<span class="kbp-fn">' + hl(f, toks) + (isDir ? "/" : "") + "</span>" +
             (it.snip ? '<span class="kbp-ln">:' + esc(it.n) + "</span>" : "") + "</span>" : "") +
        (showT ? '<span class="kbp-title">' + hl(it.t, toks) + "</span>" : "") +
        (it.ago ? '<span class="kbp-path kbp-ago">' + esc(it.ago) + "</span>" :              // o list: age
         f ? "" : '<span class="kbp-path">' + esc(it.p || it.u.replace(/\.html$/, "")) + "</span>");
      var body = it.snip ? '<span class="kbp-line">' + hl(it.snip, toks) + "</span>" +
                           (showCtx && i === 0 ? ctxHtml(it, toks) : "") : "";
      return '<li class="kbp-item' + (i === 0 ? " sel" : "") + (it.code ? " kbp-code" : "") + (it.snip ? " kbp-snip" : "") + grp + '" data-i="' + i + '">' +
        head + body + "</li>";
    }).join("");
    lastToks = toks;
    ghostDraw();
    Array.prototype.forEach.call(results.children, function (li) {
      li.addEventListener("click", function () { pick(view[+li.dataset.i]); });
    });
  }
  function pick(it) {
    if (!it) return;
    if (it.jump) { close(); jumpTo(it.el); return; }   // outline row: no marks, just go + glow
    if (it.el) {                                    // page hit: mark the whole page, start at this block
      var q = input.value.trim(); close(); clearHl(); highlight(q); sset("kb_hits", null);
      hitAt(it.el, 1); flash(it.el); return;
    }
    if (it.hl) {                                    // text hit: highlight it on the target page
      var files = [];                               // + the file list -> Tab past the last mark = next file
      view.forEach(function (v) { if (v.hl && files.indexOf(v.u) < 0) files.push(v.u); });
      sset("kb_hits", { q: it.hl, f: files }); sset("kb_hl", it.hl);
      if (it.u === REL) { close(); clearHl(); landOn(it.hl); sset("kb_hl", null); return; }
    }
    if (it.href) location.href = it.href; else go(it.u);
  }
  var lastToks = [];
  function ctxFollow(items) {                       // ctx block rides along with the selection
    Array.prototype.forEach.call(results.querySelectorAll(".kbp-ctx"), function (c) { c.remove(); });
    var it = view[sel];
    if (showCtx && it && it.snip && items[sel]) items[sel].insertAdjacentHTML("beforeend", ctxHtml(it, lastToks));
  }
  function move(d, clamp) {
    var items = results.querySelectorAll(".kbp-item"), n = items.length; if (!n) return;
    items[sel] && items[sel].classList.remove("sel");
    sel = clamp ? Math.max(0, Math.min(n - 1, sel + d)) : (sel + d + n) % n;
    items[sel].classList.add("sel"); ctxFollow(items); items[sel].scrollIntoView({ block: "nearest" });
    ghostDraw();
  }
  function paletteView() {                          // Ctrl-1 ctx -> re-render, keep the selection
    showCtx = !showCtx; sset("kb_pctx", showCtx);
    var keep = sel; render(lastToks); move(keep, true);
    toast("ctx ±" + CTX + " lines" + (showCtx ? " on" : " off"));
  }
  function pageJump(d) {                            // text hits -> first hit of the next / this-or-previous file · else ±8
    if (!(view[sel] && view[sel].snip)) { move(d * 8, true); return; }
    var j = sel, u = view[sel].u;
    if (d > 0) { while (j < view.length && view[j].u === u) j++; if (j >= view.length) j = sel; }
    else {
      while (j > 0 && view[j - 1].u === u) j--;     // start of this file …
      if (j === sel && j > 0) { u = view[j - 1].u; j--; while (j > 0 && view[j - 1].u === u) j--; }   // … already there -> prev file
    }
    move(j - sel, true);
  }
  /* ↑↓ (+ Tab in l / L lists) = 1 · PgUp PgDn = ^↑↓ = ⇧↑↓ = alt↑↓ = 8, or next / prev file in text hits ·
     ←→ = caret in the typed string (fix a typo) */
  function paletteKey(e) {
    var k = e.key, caret = e.ctrlKey || e.shiftKey || e.altKey || e.metaKey;
    if (e.ctrlKey && !e.altKey && !e.metaKey && e.code === "Digit1") {   // code -> any layout
      e.preventDefault(); paletteView(); return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === "KeyF" && !fixed) {   // ^F in the box -> this-file scope
      e.preventDefault(); setMode("page"); return;
    }
    var sl = !fixed && slashScope(e);                 // ^/ ^? in the box -> file / dir scope
    if (sl) { e.preventDefault(); setMode(sl); return; }
    if (k === "ArrowRight" && ghostOn && !caret && input.selectionStart === input.value.length) {   // o list: → takes the ghost
      e.preventDefault(); pick(view[sel]); return;
    }
    var vert = k === "ArrowDown" || k === "ArrowUp";
    if (vert && (e.ctrlKey || e.shiftKey || e.altKey) && !e.metaKey) { e.preventDefault(); pageJump(k === "ArrowDown" ? 1 : -1); }
    else if (k === "ArrowDown") { e.preventDefault(); move(1); }
    else if (k === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (k === "PageDown") { e.preventDefault(); pageJump(1); }
    else if (k === "PageUp") { e.preventDefault(); pageJump(-1); }
    else if (k === "Enter") { e.preventDefault(); pick(view[sel]); }
    else if (k === "Escape") { e.preventDefault(); close(); }
    else if (k === "Tab" && fixed) { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
    else if (k === "Tab") {
      e.preventDefault();
      var ms = modes(), i = ms.map(function (m) { return m[0]; }).indexOf(mode);
      setMode(ms[(i + (e.shiftKey ? -1 : 1) + ms.length) % ms.length][0]);
    }
  }
  var HINT_DFLT = '<kbd>↑↓</kbd> move <kbd>PgUp/Dn</kbd> <kbd>^↑↓</kbd> 8 · next file <kbd>←→</kbd> edit typed <kbd>↵</kbd> open <kbd>Tab</kbd> mode <kbd>^/</kbd> file <kbd>^?</kbd> dir <kbd>esc</kbd> close · <kbd>^1</kbd> ctx · <kbd>foo.md</kbd> = file · jump code (<kbd>home</kbd> …) to jump';
  function open(list, placeholder, m) {
    if (!ov) build();
    ghostOn = false;
    fixed = list || null;
    modesEl.style.display = fixed ? "none" : "";
    hintEl.innerHTML = HINT_DFLT;
    ov.classList.add("open"); input.value = "";
    if (fixed) { input.placeholder = placeholder || ""; refresh(); }
    else setMode(m || "name");
    input.focus();
  }
  function close() { if (ov) ov.classList.remove("open"); if (input) input.blur(); ghostOn = false; if (ghostEl) ghostEl.innerHTML = ""; }   // blur -> keys live again
  function filePicker() {                           // l / j = file picker -> this area's pages
    var gi = curArea();
    if (gi < 0) { open(null); return; }
    open(AREAS[gi].pages.map(function (u) { var e = entryFor(u) || { t: u, e: "" }; return { u: u, t: e.t, e: e.e }; }),
         "files in " + (AREAS[gi].e || COMP_KEY) + " — type to narrow");
  }
  function linkList() {                             // L = links list
    var art = article(), seen = {}, list = [];
    if (art) Array.prototype.forEach.call(art.querySelectorAll("a[href]"), function (a) {
      var h = a.getAttribute("href");
      if (!h || h[0] === "#" || seen[a.href] || a.classList.contains("headerlink") || /^\s*(javascript|data|vbscript):/i.test(h)) return;
      seen[a.href] = 1;
      var ext = /^[a-z]+:/i.test(h);
      list.push({ u: "", href: a.href, t: a.textContent.trim() || h, e: ext ? "🔗" : "📄", p: ext ? a.hostname : h.replace(/\.html(#.*)?$/, "") });
    });
    if (!list.length) { toast("No links"); return; }
    open(list, "links on this page (" + list.length + ")");
  }

  /* ── ; jump hints: code badges on the tabs, type the code -> go ────────────
     jumps the moment a prefix is unique. */
  var hintOn = false, hbuf = "", hbox, hsel = 0;
  /* tab codes = badges in a fixed layer UNDER each tab (inline badges inside the links widened
     the tabs, so the bar reflowed) · the bar's own DOM is never touched */
  function hintTabs(on) {
    var lay = document.getElementById("kb-hintlay"); if (lay) lay.remove();
    if (!on) return;
    lay = document.createElement("div"); lay.id = "kb-hintlay";
    Array.prototype.forEach.call(document.querySelectorAll(".md-tabs__link"), function (a) {
      if (isParkedTab(a)) return;                     // ❄️ = a group, its projects are in the jump box
      var code = tabCode(a), r = a.getBoundingClientRect(); if (!code || code.indexOf(".") >= 0) return;   // a plain .html page = no code
      var s = document.createElement("span"); s.className = "kb-hint"; s.textContent = code;
      s.style.left = (r.left + r.width / 2) + "px"; s.style.top = (r.bottom + 2) + "px";
      lay.appendChild(s);
    });
    document.body.appendChild(lay);
  }
  function tabCode(a) { var k = tabKey(a.getAttribute("href") || ""); return k ? k.split("/").pop() : ""; }
  function hintsOpen() {
    hintOn = true; hbuf = ""; hsel = 0;
    if (!hbox) {
      hbox = document.createElement("div"); hbox.id = "kb-hintbox"; document.body.appendChild(hbox);
      hbox.addEventListener("click", function (e) {   // tap a code = go
        var it = e.target.closest(".kbj-item"), c = it && hintCands()[+it.dataset.i];
        if (c) { hintsClose(); go(c.u); }
      });
    }
    hintTabs(true); hintDraw();
    hbox.classList.add("open");
  }
  function hintsClose() { hintOn = false; hintTabs(false); if (hbox) hbox.classList.remove("open"); }
  /* jump digits by e.code (layout-free: ⇧1 may be "!") · 1…9 0 -> 1-10 · ⇧ +10 · ^ +20 -> 30 items 1 key away */
  function digitSlot(e) {
    var m = /^(?:Digit|Numpad)(\d)$/.exec(e.code || ""), d = m ? +m[1] : /^\d$/.test(e.key) ? +e.key : -1;
    if (d < 0) return 0;
    return (d || 10) + (e.shiftKey ? 10 : 0) + (e.ctrlKey ? 20 : 0);
  }
  function slotLabel(i) { var n = i + 1, d = String(n % 10); return n <= 10 ? d : n <= 20 ? "⇧" + d : n <= 30 ? "^" + d : ""; }
  var HOME = { c: "h", e: "🏠", u: "index.html" };    // h = home
  function hintCands() { return [HOME].concat(CODES).filter(function (c) { return c.c.indexOf(hbuf) === 0; }); }
  function hintDraw() {
    var cands = hintCands();
    hbox.innerHTML = '<div class="kbj-buf">jump -> <b>' + esc(hbuf || "…") + '</b></div><div class="kbj-grid">' +
      cands.map(function (c, i) {
        return '<span class="kbj-item' + (i === hsel ? " sel" : "") + '" data-i="' + i + '">' + (i < 30 ? '<i class="kbj-n' + (i >= 9 ? " kbj-n2" : "") + '">' + slotLabel(i) + "</i>" : "") +
          '<span class="kbj-e">' + esc(c.e || "📁") + '</span><kbd><b>' + esc(c.c.slice(0, hbuf.length)) + "</b>" +
          esc(c.c.slice(hbuf.length)) + "</kbd></span>";
      }).join("") + '</div><div class="kbj-foot"><kbd>↑↓←→</kbd> <kbd>Tab</kbd> <kbd>PgUp/Dn</kbd> pick · <kbd>↵</kbd> go · ' +
      '<kbd>1</kbd>…<kbd>0</kbd> go · <kbd>⇧</kbd>/<kbd>^</kbd>+digit = 11-30 · <kbd>⌫</kbd> undo · <kbd>esc</kbd> <kbd>q</kbd> cancel</div>';
  }
  /* ↑↓←→ Tab ⇧Tab PgUp PgDn Home End walk the list (= help · palette) · digit = numbered item, unless a code
     goes on with it (e.g. "p" then "2" = code p2, not the 2nd item) */
  function hintKey(e) {
    e.preventDefault();
    if (e.key === "Escape" || e.key === ";" || e.key === "q") { hintsClose(); return; }   // no code starts w q
    if (e.key === "Backspace") { hbuf = hbuf.slice(0, -1); hsel = 0; hintDraw(); return; }
    var cands = hintCands(), n = cands.length, last = n - 1, k = e.key;
    if (k === "Enter") { hintsClose(); if (n) go(cands[Math.min(hsel, last)].u); return; }
    var step = { ArrowRight: 1, ArrowLeft: -1, Tab: e.shiftKey ? -1 : 1 }[k], jump = { PageDown: 8, PageUp: -8 }[k];
    if (k === "ArrowDown" || k === "ArrowUp") {      // grid -> the item below / above (geometry) · 1 col or no layout -> ±1
      var els = Array.prototype.slice.call(hbox.querySelectorAll(".kbj-item")), j = els.length ? geoMove(els, hsel, k === "ArrowDown" ? "d" : "u", true) : -1;
      step = j >= 0 && j !== hsel ? j - hsel : (k === "ArrowDown" ? 1 : -1);
    }
    if (step || jump || k === "Home" || k === "End") {
      if (!n) return;
      hsel = step ? (hsel + step + n) % n : jump ? Math.max(0, Math.min(last, hsel + jump)) : k === "Home" ? 0 : last;
      hintDraw(); return;
    }
    var sl = digitSlot(e);                            // 1…9 0 = 1-10 · ⇧ = 11-20 · ^ = 21-30
    if (sl && (sl > 10 || !hintCands().some(function (c) { return c.c.indexOf(hbuf + k) === 0; }))) {
      var c = cands[sl - 1];
      if (c) { hintsClose(); go(c.u); } else toast("no item " + slotLabel(sl - 1));
      return;
    }
    if (e.ctrlKey || k.length !== 1) return;
    hbuf += k.toLowerCase(); hsel = 0; cands = hintCands();
    if (!cands.length) { hbuf = hbuf.slice(0, -1); toast("no code " + hbuf + e.key); return; }
    var exact = cands.filter(function (c) { return c.c === hbuf; });
    if (cands.length === 1 || (exact.length && cands.length === exact.length)) { hintsClose(); go((exact[0] || cands[0]).u); return; }
    hintDraw();
  }

  /* ── help overlay ─────────────────────────────────────────────────────────*/
  var hov;
  var HELP = [
    ["— nav", ""], ["←  →", "prev / next file (this area)"], ["^←  ^→", "5 files back / on (⇧← ⇧→ same)"], ["[  ]", "prev / next area (sibling)"],
    ["{  }", "5 areas back / fwd (also C-[ C-])"], ["Tab ⇧Tab", "next / prev area (= ] [ · hits lit -> hits)", "info"],
    ["+  -", "zoom out (-> area todo -> home) / back in"], ["g", "home"], [".", "back to the prev file (again = flip)"],
    ["(home) ←→↑↓", "walk the tiles · Tab ⇧Tab next / prev · PgUp PgDn section · ↵ open", "info"],
    ["p  ;", "jump to an area — type a code (e.g. h = home) · esc q cancel"],
    ["(jump) ↑↓←→ Tab", "pick (PgUp PgDn 8) · ↵ go · 1…0 = item 1-10 · ⇧digit 11-20 · ^digit 21-30", "info"],
    ["— find", "4 scopes"], ["/  f", "🌐 names + dirs (code -> jump)"], ["?  F", "🌐 text in all files"],
    ["^/  *", "📄 this file (also ^F)", "page"], ["^?  A", "📂 this dir = area / pr (names + text)", "area"],
    ["Tab", "(in find) cycle names -> text -> area -> file · ^/ ^? ^F jump scope"],
    ["(find) PgUp PgDn ^↑↓ ⇧↑↓", "8 rows · text hits -> next / prev file · ^1 ctx · `foo.md` = that file", "info"],
    ["(find) ←  →", "move in the typed string (fix a typo)", "info"],
    ["↵ → ← · Tab ⇧Tab", "(hits lit) next / prev hit · past the last -> next file", "info"],
    ["^← ^→ · PgUp PgDn", "(hits lit) ±5 hits · esc clears", "info"],
    ["o", "this dir's files, newest first · ghost = top pick · ↵ / → open"],
    ["`", "alt-tab: prev area's last page (+ scroll) · tabs + ] [ land on an area's last page"],
    ["O", "outline: headings · type to jump"], ["⇧↓ ⇧↑", "next / prev section", "info"],
    ["^↓ ^↑", "next / prev piece (paragraph · bullet · table) · esc drops the cursor", "info"],
    ["l  j", "file picker (this area)"], ["L", "links on this page"],
    ["n  s", "notes / res (again = back)"],
    ["e  E", "✎ open in your editor at the heading you are under (needs editor_url in onething.toml)"],
    ["(⊕) edit", "edit md right here (kbserve) · touch: double-tap · mouse: ctrl+dbl-click", "inplace"], ["z", "🧘 zen: fullscreen, no bars (z / esc = back)"],
    ["X", "share page: 📄 PDF · 🌐 HTML — no bars, KB links unlinked"],
    ["<", "quick capture: 1 line -> inbox (kbserve + token)"],
    ["— views", ""], ["t  d", "todo / done view (again = back)"], ["a", "all (reset)"],
    ["v", "cycle all -> todo -> done -> notes -> res"], ["h  k", "this help · ↑↓ Tab pick · ←→ column · PgUp PgDn 8 rows · ↵ run"], ["esc", "close · clear highlight · reset filter"],
    ["— touch · tap a row = do it", ""], ["swipe", swipeText, "swipe"], ["tap ◧", "left edge -> file navigator", "drawer"],
    ["tap ◨", "right edge -> ⊕ actions", "dial"],
    ["2 fingers", "swipe sideways -> prev / next area", "info"], ["hold •", "bullet ½s -> menu: move to section · edit · copy", "info"],
    ["hold+drag", "drop on a bullet = after it · on a heading = top of it", "info"], ["double-tap", "edit the md right there", "info"]];
  // help row label -> the key it fires (rows are clickable = a menu for the phone, no keyboard there)
  var KEYNAME = { "←": "ArrowLeft", "→": "ArrowRight", "esc": "Escape" }, HELPKEYS = { k: 1, h: 1 };
  function swipeText() { return "finger ← " + (SWIPE.left < 0 ? "prev" : "next") + " · → " + (SWIPE.right > 0 ? "next" : "prev") + "   ⇆ tap to flip"; }
  var HELP_ACT = {
    swipe: function () { swipeFlip(); var c = hov.querySelector('[data-act="swipe"] td:last-child'); if (c) c.textContent = swipeText(); return true; },
    drawer: function () { hov.classList.remove("open"); drawerOpen(); },
    dial: function () { hov.classList.remove("open"); dialToggle(true); },
    inplace: function () { hov.classList.remove("open"); edit(); },   // no key (e = external editor) -> row / ⊕ / double-tap
    page: function () { hov.classList.remove("open"); open(null, null, "page"); },   // ^/ row (a chord is not an act() key)
    area: function () { hov.classList.remove("open"); open(null, null, "area"); }
  };
  function helpRow(r) {
    if (/^— /.test(r[0])) return '<tr class="kbh-sec"><td colspan="2">' + esc(r[0].slice(2)) + (r[1] ? " · " + esc(r[1]) : "") + "</td></tr>";
    if (r[2] === "info") return "<tr><td><kbd>" + esc(r[0]) + "</kbd></td><td>" + esc(r[1]) + "</td></tr>";   // gesture = doc only
    var keys = r[0].split(/\s+/), live = r[2] || keys.some(function (k) { return k !== "Tab"; });
    return "<tr" + (r[2] ? ' data-act="' + r[2] + '"' : "") + (live ? ' class="kbh-go"' : "") + "><td>" +
      keys.map(function (k) { return '<kbd data-k="' + esc(KEYNAME[k] || k) + '">' + esc(k) + "</kbd>"; }).join(" ") +
      "</td><td>" + esc(typeof r[1] === "function" ? r[1]() : r[1]) + "</td></tr>";
  }
  function help() {
    if (!hov) {
      var reserved = BUILTIN;
      var frows = FILTERS.map(function (f) {
        var ks = f.k.filter(function (k) { return !reserved[k] && !ownKey(k); });
        return ks.length ? [ks.join("  "), (f.p.join(" ") || "§" + f.s) + " " + f.d] : null;
      }).filter(Boolean);
      var orows = Object.keys(OWNKEYS).map(function (k) { return [k, OWNKEYS[k].text]; });
      var rows = HELP.concat(orows.length ? [["— yours", "keys from your plugins"]].concat(orows) : []).concat(frows.length ? [["— filters", "filter keys from onething.toml"]].concat(frows) : []);
      var tables = [], cur = null;                  // 1 table per section -> wide screen flows them into 2 columns
      rows.forEach(function (r) {
        if (/^— /.test(r[0]) || !cur) tables.push(cur = []);
        cur.push(helpRow(r));
      });
      hov = document.createElement("div"); hov.id = "kbh-overlay";
      hov.innerHTML = '<div id="kbh-box"><h3>⌨ keys <small class="kbh-note">tap to run</small></h3><div id="kbh-cols">' +
        tables.map(function (t) { return "<table>" + t.join("") + "</table>"; }).join("") + "</div></div>";
      document.body.appendChild(hov);
      hov.addEventListener("click", function (e) {
        var tr = e.target.closest && e.target.closest("tr.kbh-go");
        if (!tr) { hov.classList.remove("open"); return; }   // backdrop / header / section = close
        helpRun(tr, e.target.closest("kbd"));
      });
    }
    helpSel(-1);
    hov.classList.toggle("open");
  }
  function helpRun(tr, kb) {
    if (tr.dataset.act) { HELP_ACT[tr.dataset.act](); return; }
    kb = kb || tr.querySelector("kbd");             // tapped a key -> that one, else the row's first
    hov.classList.remove("open");
    if (!HELPKEYS[kb.dataset.k]) act(kb.dataset.k);
  }
  var hsel = -1;
  function helpSel(j) {                             // Tab / ⇧Tab -> walk the runnable rows, ↵ runs it
    var trs = hov.querySelectorAll("tr.kbh-go");
    if (trs[hsel]) trs[hsel].classList.remove("kbh-cur");
    hsel = j < 0 || !trs.length ? -1 : (j + trs.length) % trs.length;
    if (hsel >= 0) { trs[hsel].classList.add("kbh-cur"); trs[hsel].scrollIntoView({ block: "nearest" }); }
  }
  // nearest element in a direction (screen geometry) · wrap -> none that way = the far side (left of the left col -> right col)
  function geoMove(els, i, dir, wrap) {
    var c = mid(els[i]), best = -1, bd = Infinity, horiz = dir === "l" || dir === "r";
    function mid(el) { var q = el.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }
    function pick(sign) {
      for (var j = 0; j < els.length; j++) {
        if (j === i) continue;
        var p = mid(els[j]), along = horiz ? p.x - c.x : p.y - c.y, across = Math.abs(horiz ? p.y - c.y : p.x - c.x);
        along *= sign;
        if (along <= 2) continue;
        var d = (wrap === "far" ? -along : along) + across * 3;
        if (d < bd) { bd = d; best = j; }
      }
    }
    var sign = dir === "r" || dir === "d" ? 1 : -1;
    pick(sign);
    if (best < 0 && wrap) { wrap = "far"; pick(-sign); }
    return best;
  }
  function helpKey(e) {                             // ↑↓ Tab ⇧Tab = next / prev row · ←→ other column · PgUp PgDn = 8 rows · ↵ run · rest = close
    var k = e.key, trs = hov.querySelectorAll("tr.kbh-go"), n = trs.length, last = n - 1;
    var step = { ArrowDown: 1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1 }[k], jump = { PageDown: 8, " ": 8, PageUp: -8 }[k];
    if (k === "ArrowLeft" || k === "ArrowRight") {   // 2 cols (wide) -> jump across, wraps · 1 col -> stays
      var j = hsel < 0 ? 0 : geoMove(Array.prototype.slice.call(trs), hsel, k === "ArrowLeft" ? "l" : "r", true);
      if (j >= 0) helpSel(j);
    }
    else if (step) helpSel(hsel < 0 ? (step < 0 ? last : 0) : hsel + step);               // wraps
    else if (jump) helpSel(hsel < 0 ? (jump < 0 ? last : 0) : Math.max(0, Math.min(last, hsel + jump)));   // clamps
    else if (k === "Home" || k === "End") helpSel(k === "Home" ? 0 : last);
    else if (k === "Enter" && hsel >= 0) helpRun(hov.querySelectorAll("tr.kbh-go")[hsel]);
    else if (k !== "Shift") hov.classList.remove("open");
    e.preventDefault(); e.stopImmediatePropagation();
  }

  /* ── export / share (X): the page alone — no header · tabs · crumbs · fab ─────
     📄 PDF  = browser print · print css (kb.css) hides the chrome, beforeprint
               forces day colours + a clean title (= the PDF's file name)
     🌐 HTML = 1 self-contained file: inline css · imgs inlined when the browser
               lets us (file:// taints the canvas -> alt text) · KB-internal links
               unlinked (dead for the reader + they'd show your tree) · http/#anchor kept
     Exports what you see: t / d filter applies, search marks dropped. */
  var SHARE_CSS =
    ":root{color-scheme:light}body{margin:0;background:#fff;color:#1d2125;font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
    "main{max-width:46rem;margin:0 auto;padding:2rem 1.25rem 4rem}" +
    "h1,h2,h3,h4,h5{line-height:1.25;margin:1.6em 0 .5em}h1{font-size:1.9em;margin-top:0}" +
    "h2{font-size:1.4em;border-bottom:1px solid #e3e6ea;padding-bottom:.2em}h3{font-size:1.15em}" +
    "a{color:#3f51b5}ul,ol{padding-left:1.6em}li{margin:.15em 0}img{max-width:100%}hr{border:0;border-top:1px solid #e3e6ea}" +
    "code,pre{font:.88em/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f3f4f6;border-radius:4px}" +
    "code{padding:.1em .35em}pre{padding:.8em 1em;overflow:auto}pre code{padding:0;background:none}" +
    "table{border-collapse:collapse;margin:1em 0;display:block;overflow-x:auto}" +
    "th,td{border:1px solid #dde1e6;padding:.35em .7em;text-align:left;vertical-align:top}th{background:#f6f7f9}" +
    "blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid #c5cae9;color:#4a5058}" +
    ".admonition,details{border:1px solid #dde1e6;border-left:4px solid #3f51b5;border-radius:4px;padding:.4em 1em;margin:1em 0}" +
    ".admonition-title,summary{font-weight:600}";
  var shov;
  function shareHtml() {
    var art = article(); if (!art) return "";
    var c = art.cloneNode(true), src = art.querySelectorAll("img");
    Array.prototype.forEach.call(c.querySelectorAll("img"), function (im, i) {   // before any removal: index = same img
      var o = src[i], data = "";
      try {
        if (o.complete && o.naturalWidth) {
          var cv = document.createElement("canvas"); cv.width = o.naturalWidth; cv.height = o.naturalHeight;
          cv.getContext("2d").drawImage(o, 0, 0); data = cv.toDataURL("image/png");
        }
      } catch (e) {}                                // tainted / no canvas -> no pixels for us
      im.removeAttribute("srcset"); im.removeAttribute("loading");
      if (/^data:image\/png;base64,./.test(data)) im.setAttribute("src", data);
      else if (!/^(https?|data):/i.test(im.getAttribute("src") || "")) im.replaceWith(document.createTextNode("[" + (im.alt || "image") + "]"));
    });
    Array.prototype.forEach.call(c.querySelectorAll(".headerlink,.md-content__button,.kb-off,.bk-tags,.bk-up,button,script,style,#kb-editor,#kb-ghost,#kb-bmenu,#kb-capture,#kb-hitbar"), function (el) { el.remove(); });
    Array.prototype.forEach.call(c.querySelectorAll("mark.kb-hl"), function (m) { m.replaceWith(document.createTextNode(m.textContent)); });
    Array.prototype.forEach.call(c.querySelectorAll("[class]"), function (el) {   // our state classes (kb-hit · kb-hlblk …)
      var cls = (el.getAttribute("class") || "").split(/\s+/).filter(function (x) { return x && !/^kb/.test(x); }).join(" ");
      if (cls) el.setAttribute("class", cls); else el.removeAttribute("class");
    });
    Array.prototype.forEach.call(c.querySelectorAll("a[href]"), function (a) {
      var h = a.getAttribute("href");
      if (/^#/.test(h)) return;
      if (/^(https?|mailto):/i.test(h)) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener"); return; }
      var s = document.createElement("span");       // KB-internal -> keep the text, drop the path
      while (a.firstChild) s.appendChild(a.firstChild);
      a.replaceWith(s);
    });
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(titleOf(REL)) + "</title>" +
      "<style>" + SHARE_CSS + "</style></head><body><main>\n" + c.innerHTML.trim() + "\n</main></body></html>\n";
  }
  function shareFile() {
    var html = shareHtml(); if (!html) { toast("no page to export"); return; }
    var name = (titleOf(REL).replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "page") + ".html";
    var a = document.createElement("a"), url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast("🌐 " + name + " — just the page, KB links unlinked");
  }
  function sharePdf() {
    toast("📄 pick 'Save as PDF' · untick headers & footers (they print the file path)", 6000);
    setTimeout(function () { window.print(); }, 60);
  }
  var printSaved = null;                            // also covers C-p / the browser menu
  window.addEventListener("beforeprint", function () {
    if (printSaved) return;
    var b = document.body;
    printSaved = { s: b.getAttribute("data-md-color-scheme"), t: document.title };
    b.setAttribute("data-md-color-scheme", "default"); document.title = titleOf(REL);
  });
  window.addEventListener("afterprint", function () {
    if (!printSaved) return;
    if (printSaved.s) document.body.setAttribute("data-md-color-scheme", printSaved.s);
    document.title = printSaved.t; printSaved = null;
  });
  function share() {
    if (!shov) {
      shov = document.createElement("div"); shov.id = "kb-share";
      shov.innerHTML = '<div id="kbs-box"><div class="kbs-h">share this page — just the page, no bars</div>' +
        '<button type="button" data-s="pdf"><kbd>p</kbd><span>📄 PDF</span><small>print -> save as PDF</small></button>' +
        '<button type="button" data-s="html"><kbd>h</kbd><span>🌐 HTML</span><small>1 file, opens anywhere</small></button></div>';
      document.body.appendChild(shov);
      shov.addEventListener("click", function (e) {
        var b = e.target.closest("button");
        if (!b && e.target !== shov) return;        // tap inside the box, not on a button
        shareClose();
        if (b) (b.dataset.s === "pdf" ? sharePdf : shareFile)();
      });
    }
    shov.classList.add("open");
  }
  function shareClose() { if (shov) shov.classList.remove("open"); }
  function shareKey(e) {                            // p = PDF · h = HTML · anything else = close
    var k = e.key.toLowerCase();
    if (k === "shift") return;
    shareClose();
    if (k === "p") sharePdf(); else if (k === "h") shareFile();
    e.preventDefault(); e.stopImmediatePropagation();
  }

  /* ── global keys ───────────────────────────────────────────────────────────*/
  var BUILTIN = {};                                 // built-ins shadow filter keys
  ("< . / f F * A o O ` ArrowLeft ArrowRight [ ] { } + = - _ g ; p l j L n s e E X t d a v z ? h k Escape").split(" ").forEach(function (k) { BUILTIN[k] = 1; });
  // a plugin's js adds its own page keys: KB.addKey("w", "open my week page", fn) · 1 character, the kit's own keys win
  var OWNKEYS = {};
  function ownKey(k) { return Object.prototype.hasOwnProperty.call(OWNKEYS, k) ? OWNKEYS[k] : null; }
  function addKey(k, text, fn) {
    if (typeof k !== "string" || Array.from(k).length !== 1 || typeof fn !== "function" || BUILTIN[k] || ownKey(k)) return false;
    OWNKEYS[k] = { text: String(text || ""), fn: fn };
    if (hov) { hov.remove(); hov = null; }          // help was already built -> next open lists the new key
    return true;
  }
  // a ticked checkbox keeps focus: every page key was swallowed as "typing". Only text-like inputs count.
  var NOTEXT = /^(checkbox|radio|button|submit|reset|range|file|image|color)$/i;
  function typing(el) {
    if (!el) return false;
    if (el.tagName === "INPUT") return !NOTEXT.test(el.type || "");
    return /^(TEXTAREA|SELECT)$/.test(el.tagName) || !!el.isContentEditable;
  }
  function safeDec(s) { try { return decodeURIComponent(s); } catch (x) { return s; } }   // `#100%` threw URIError: init() died half-wired
  // ^/ -> "page" · ^? (= ^⇧/) -> "area" · e.key first (other layouts: ^⇧7 = "/") · US fallback: the Slash key + shift
  function slashScope(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return "";
    if (e.key === "?") return "area";
    if (e.key === "/") return "page";
    return e.code === "Slash" ? (e.shiftKey ? "area" : "page") : "";
  }
  // window + capture: runs before Material's own keys (its n/p = footer next/prev link,
  // which raced our n -> notes) — every key we handle is stopped right here.
  window.addEventListener("keydown", function (e) {
    if (hov && hov.classList.contains("open")) { helpKey(e); return; }
    if (shov && shov.classList.contains("open")) { shareKey(e); return; }
    if (ov && ov.classList.contains("open")) {        // palette runs its own handlers · Esc works wherever focus went
      if (e.key === "Escape" && e.target !== input) { e.preventDefault(); close(); }
      return;
    }
    if (document.documentElement.classList.contains("kb-modal")) return;   // editor / capture own the keys
    if (document.documentElement.classList.contains("kb-keys") && /^(Escape|ArrowLeft|ArrowRight)$/.test(e.key)) return;   // an open widget panel (🗺️ map) owns Esc + ← →
    if (e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target) &&   // C-[ / C-] -> 5 areas (code = non-US layouts)
        (e.key === "[" || e.key === "]" || e.code === "BracketLeft" || e.code === "BracketRight")) {
      act(e.key === "]" || (e.key !== "[" && e.code === "BracketRight") ? "C-]" : "C-[");
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyF") {   // ^F = our in-file find, not the browser's
      open(null, null, "page"); e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    var sl = slashScope(e);                           // ^/ this file · ^? this dir
    if (sl && !typing(e.target)) { open(null, null, sl); e.preventDefault(); e.stopImmediatePropagation(); return; }
    // in-file hits lit: ↵ / → next · ← prev · ^←/^→ · PgUp/PgDn = ±5 · esc clears (then ←→ = pages again)
    if (marks().length && !typing(e.target) && !e.altKey && !e.metaKey && !e.shiftKey && !hintOn) {
      var hk = e.key, step = 0;
      if (e.ctrlKey) step = hk === "ArrowRight" ? 5 : hk === "ArrowLeft" ? -5 : 0;
      else step = hk === "Enter" || hk === "ArrowRight" ? 1 : hk === "ArrowLeft" ? -1 : hk === "PageDown" ? 5 : hk === "PageUp" ? -5 : 0;
      if (step) { if (Math.abs(step) === 1) hitGo(step); else hitJump(step); e.preventDefault(); e.stopImmediatePropagation(); return; }
    }
    // on a file: ↓↑ = next / prev item (piece) · ^↓↑ = fine scroll (1 line) ·
    //     ⇧↓↑ = section · PgDn/PgUp (+ ^, if the browser lets it through) = 5 items · home: arrows walk the tiles
    var vk = e.key === "ArrowDown" || e.key === "ArrowUp", pk = e.key === "PageDown" || e.key === "PageUp";
    if ((vk || pk) && !(e.shiftKey && e.ctrlKey) && !e.altKey && !e.metaKey && !typing(e.target) && REL !== "index.html" &&
        !(pk && e.shiftKey)) {
      var dd = e.key === "ArrowDown" || e.key === "PageDown" ? 1 : -1;
      if (pk) pieceGo(5 * dd);
      else if (e.shiftKey) { pieceSet(null); sectionGo(dd); }
      else if (e.ctrlKey) { pieceSet(null); window.scrollBy(0, FINE * dd); }   // drop the cursor -> next ↓ starts from the view
      else pieceGo(dd);
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    // ^←/^→ · ⇧←/⇧→ = ±5 files in the ←→ chain · hits lit -> ^←→ = hits (above, wins)
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && e.shiftKey !== e.ctrlKey && !e.altKey && !e.metaKey &&
        !typing(e.target) && !hintOn && !document.documentElement.classList.contains("kb-modal")) {
      pageNav(e.key === "ArrowRight" ? 5 : -5); e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (hintOn && !e.metaKey && !e.altKey && !typing(e.target)) { hintKey(e); e.stopImmediatePropagation(); return; }   // ^digit = 21-30
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    if (tileKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.key === "Tab") {                            // hits lit -> walk them · else next / prev area
      if (marks().length) hitGo(e.shiftKey ? -1 : 1); else areaNav(e.shiftKey ? -1 : 1);
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (!act(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  function act(k) {                                 // 1 key -> its action · false = not ours (shared by keys + help rows)
    var f;
    switch (k) {
      case "/": case "f": open(null); break;
      case "?": case "F": open(null, null, "text"); break;   // ? = in files · help -> h / k
      case "z": zenSet(!zenOn()); break;
      case "e": case "E": editExternal(); break;   // external editor (needs editor_url) · in-place edit -> ⊕ / double-tap
      case "*": open(null, null, "page"); break;
      case "A": open(null, null, "area"); break;
      case "o": dirPicker(); break;
      case "O": outline(); break;
      case "`": altTab(); break;
      case "ArrowRight": pageNav(1); break;
      case "ArrowLeft": pageNav(-1); break;
      case "]": areaNav(1); break;
      case "[": areaNav(-1); break;
      case "}": case "C-]": areaNav(5); break;
      case "{": case "C-[": areaNav(-5); break;
      case "+": case "=": zoomOut(); break;
      case "-": case "_": zoomIn(); break;
      case "g": go("index.html"); break;
      case ";": case "p": hintsOpen(); break;   // p = area jump
      case "l": case "j": filePicker(); break;
      case "L": linkList(); break;
      case "n": companion("notes", "notes"); break;
      case "s": companion("res", "res"); break;
      case "X": share(); break;
      case "<": capture(); break;                // quick capture · = shift of the , key (US)
      case ".": prevFile(); break;
      case "t": toggleView("todo"); break;
      case "d": toggleView("done"); break;
      case "a": setView("all"); break;
      case "v": cycleView(); break;
      case "h": case "k": help(); break;
      case "Escape":
        if (document.querySelector("mark.kb-hl")) { clearHl(); break; }
        if (pieceEl) { pieceSet(null); break; }
        if (curFilter || sget("kb_view", "all") !== "all") setView("all");
        else if (zenOn()) zenSet(false);
        else return false;
        break;
      default:
        if (ownKey(k)) { ownKey(k).fn(); break; }
        if (!(f = filterFor(k))) return false;
        runFilter(f);
    }
    return true;
  }

  /* ── speed-dial (bottom-right) ────────────────────────────────────────────
     1 small button instead of a column that covered text + the footer ‹ › links.
     Tap -> fans out the actions (labelled pills). Hides while scrolling down, back
     on scroll up. Companion buttons only exist if the file does; on the companion
     itself they turn into "↩ back" (toggle). Search lives in the header (🔍). */
  var fab, fabOpen = false;
  function dialItems() {
    var c = COMP[COMP_KEY] || {}, out = [];
    [["todo", "✅", "todo", "+"], ["notes", "📝", "notes", "n"], ["res", "📌", "res", "s"]].forEach(function (x) {
      if (!c[x[0]]) return;                         // no file -> no button
      var here = c[x[0]] === REL, back = here ? compBack(x[0]) : "";
      if (here && !back) return;                    // on it, nowhere to go back to -> hide
      out.push({ e: here ? "↩" : x[1], l: here ? "back" : x[2], k: x[3], on: here,
                 fn: function () { companion(x[0], x[2]); } });
    });
    var e = entryFor(REL);
    if (e && e.s) out.push({ e: "✎", l: "edit", k: "", fn: edit });   // in place when kbserve is up
    if (API && API.edit) out.push({ e: "🖊️", l: "capture", k: "<", fn: capture });   // ↗ in the box opens the file
    if (API && API.edit && window.KBEdit) out.push({ e: "⟳", l: "rebuild", k: "", fn: window.KBEdit.rebuild });
    out.push({ e: "🧘", l: "zen", k: "z", fn: function () { zenSet(!zenOn()); } });   // touch: header has no room for 🧘
    out.push({ e: "⤴", l: "share", k: "X", fn: share });
    if (EDITOR_URL && e && e.s && !(window.matchMedia && matchMedia("(pointer: coarse)").matches)) out.push({ e: "✎", l: "editor", k: "e", fn: editExternal });
    out.push({ e: "⌨", l: "keys", k: "h", fn: help });
    return out;
  }
  function dialToggle(on) {
    fabOpen = on === undefined ? !fabOpen : on;
    if (!fab) return;
    fab.classList.toggle("open", fabOpen);
    fab.querySelector(".kb-fab-main").setAttribute("aria-expanded", fabOpen ? "true" : "false");
  }
  function controls() {
    if (fab) fab.remove();
    fab = document.createElement("div"); fab.id = "kb-fab";
    var items = dialItems();
    fab.innerHTML = '<div class="kb-fab-items">' + items.map(function (it, i) {
      return '<button type="button" class="kb-fab-item' + (it.on ? " on" : "") + '" data-i="' + i + '" style="--i:' + (items.length - 1 - i) +
        '" title="' + esc(it.l + "  ( " + it.k + " )") + '"><span class="kb-fab-l">' + esc(it.l) + '</span><span class="kb-fab-e">' + esc(it.e) + "</span></button>";
    }).join("") + '</div><button type="button" class="kb-fab-main" aria-label="actions" aria-expanded="false"><span>+</span></button>';
    document.body.appendChild(fab);
    fab.addEventListener("click", function (e) { if (e.target === fab) dialToggle(false); });   // scrim tap
    fab.querySelector(".kb-fab-main").addEventListener("click", function (e) { e.stopPropagation(); dialToggle(); });
    Array.prototype.forEach.call(fab.querySelectorAll(".kb-fab-item"), function (b) {
      b.addEventListener("click", function (e) { e.stopPropagation(); dialToggle(false); items[+b.dataset.i].fn(); });
    });
    try {                                           // signifier: pulse on the first page of a session
      if (!sessionStorage.getItem("kb_fab_seen")) { fab.classList.add("hello"); sessionStorage.setItem("kb_fab_seen", "1"); }
    } catch (x) {}
  }
  document.addEventListener("click", function (e) { if (fabOpen && fab && !fab.contains(e.target)) dialToggle(false); });
  var lastY = 0;
  window.addEventListener("scroll", function () {
    var y = window.scrollY || 0;
    if (fab && !fabOpen && Math.abs(y - lastY) > 12) fab.classList.toggle("away", y > lastY && y > 80);
    if (Math.abs(y - lastY) > 12) lastY = y;
  }, { passive: true });

  function headerSearch() {                         // 🔍 in the header, next to the day/night toggle
    var hdrEl = document.querySelector(".md-header__inner");
    if (!hdrEl || hdrEl.querySelector(".kb-hsearch")) return;
    var b = document.createElement("button"); b.type = "button";
    b.className = "md-header__button kb-hsearch"; b.title = "find ( / )"; b.setAttribute("aria-label", "find");
    b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M9.5 3A6.5 6.5 0 0 1 16 9.5c0 1.61-.59 3.09-1.56 4.23l.27.27h.79l5 5-1.5 1.5-5-5v-.79l-.27-.27A6.52 6.52 0 0 1 9.5 16 6.5 6.5 0 0 1 3 9.5 6.5 6.5 0 0 1 9.5 3m0 2C7 5 5 7 5 9.5S7 14 9.5 14 14 12 14 9.5 12 5 9.5 5"/></svg>';
    b.addEventListener("click", function () { open(null); });
    var opt = hdrEl.querySelector(".md-header__option");
    hdrEl.insertBefore(b, opt || null);
  }

  /* ── breadcrumb header: 🌲 › 🏠 home › sub › page — every crumb clickable ────*/
  function crumbs() {
    var t = document.querySelector(".md-header__title");
    if (!t || t.querySelector(".kb-crumbs")) return;
    var nav = document.createElement("nav"); nav.className = "kb-crumbs"; nav.setAttribute("aria-label", "path");
    function add(html, u, cls, title) {
      if (nav.children.length) { var s = document.createElement("span"); s.className = "kb-cr-sep"; s.textContent = "›"; nav.appendChild(s); }
      var a = document.createElement(u ? "a" : "span");
      a.className = "kb-cr " + (cls || ""); a.innerHTML = html;
      if (u) a.href = toRoot(u);
      if (title) a.title = title;
      nav.appendChild(a);
    }
    add('<img src="' + esc(toRoot("theme/tree.svg")) + '" alt="home">', "index.html", "kb-cr-home", "home ( g )");
    var parts = REL.split("/"), file = parts.pop(), c = COMP_KEY && codeFor(COMP_KEY);
    var depth = COMP_KEY ? COMP_KEY.split("/").length : 0;
    if (COMP_KEY) {
      var land = c ? c.u : dirLanding(COMP_KEY);
      add('<span class="kb-cr-e">' + esc(c ? c.e : "📁") + '</span><span class="kb-cr-c">' + esc(c ? c.c : COMP_KEY) + "</span>",
          land === REL ? "" : land, "kb-cr-area", c && c.l);
    }
    for (var i = depth; i < parts.length; i++) {    // sub-dirs below the area (home › sub › …)
      var d = parts.slice(0, i + 1).join("/"), dl = dirLanding(d);
      add(esc(parts[i]), dl === REL ? "" : dl, "kb-cr-dir");
    }
    if (REL !== "index.html") {                     // last crumb = the md filename only (no H1 · H1 = tooltip)
      var en = entryFor(REL), src = en && en.s ? en.s.split("/").pop() : "", tt = titleOf(REL) || file;
      add(src ? '<span class="kb-cr-f">' + esc(src) + "</span>" : esc(tt), "", "kb-cr-page", tt);
    }
    t.appendChild(nav); t.classList.add("kb-has-crumbs");
  }

  /* ── drawer (phone ☰): top-level areas get their code + label, tap -> todo ───*/
  function drawer() {
    var side = document.querySelector(".md-sidebar--primary");
    if (side) side.addEventListener("click", function (e) {   // tap the empty glass below the list -> close
      // empty = the list/panel itself (its items sit inside a parent .md-nav__item, so test the target, not ancestors)
      if (!/^(UL|NAV|DIV)$/.test(e.target.tagName) || e.target.closest(".md-nav__link, .md-nav__title, a, label, input, button")) return;
      var d = document.getElementById("__drawer");
      if (d && d.checked) { d.checked = false; d.dispatchEvent(new Event("change")); }
    });
    var top = document.querySelectorAll(".md-nav--primary > .md-nav__list > .md-nav__item--nested");
    Array.prototype.forEach.call(top, function (li) {
      var lab = li.querySelector(":scope > label.md-nav__link, :scope > .md-nav__link");
      var a = li.querySelector("a.md-nav__link[href]");
      if (!lab || !a) return;
      var parked = PARKED.label && lab.textContent.trim() === PARKED.label;
      var items = parked ? li.querySelectorAll(":scope > nav > ul > .md-nav__item--nested") : [li];
      Array.prototype.forEach.call(items, function (it) {
        var l = it === li ? lab : it.querySelector(":scope > label.md-nav__link, :scope > .md-nav__link");
        var first = it.querySelector("a.md-nav__link[href]");
        if (!l || !first) return;
        var k = tabKey(first.getAttribute("href")), c = codeFor(k), comp = COMP[k] || {};
        if (!c) return;
        var span = l.querySelector(".md-ellipsis") || l;
        if (!span.querySelector(".kb-dl")) {
          span.insertAdjacentHTML("beforeend", it === li ? ' <span class="kb-dl">' + esc(c.c) + '</span><span class="kb-dl-l">' + esc(c.l || "") + "</span>" : "");
        }
        var nested = it.querySelector(":scope > nav .md-nav__title");   // level-1 header (phone: "🏠" -> "🏠 home")
        if (nested && !nested.querySelector(".kb-dl")) nested.insertAdjacentHTML("beforeend", ' <span class="kb-dl">' + esc(c.c) + "</span>");
        var dest = comp.todo || c.u;
        // label text -> area todo · the › chevron -> Material's own drill-in (sub-dirs, ‹ back out)
        if (dest && it === li) l.addEventListener("click", function (e) {
          if (e.target.closest(".md-nav__icon")) return;
          e.preventDefault(); go(dest);
        });
      });
    });
  }

  /* ── swipe (touch): finger ← = prev file · finger → = next file in this area ──
     SWIPE maps a finger direction to a step (default: left=prev, right=next).
     Help overlay -> "swipe" row flips it per device (localStorage kb_swipe_flip). */
  var SWIPE = { left: -1, right: 1 };
  function swipeLoad() { var f = false; try { f = localStorage.getItem("kb_swipe_flip") === "1"; } catch (e) {} SWIPE.left = f ? 1 : -1; SWIPE.right = -SWIPE.left; }
  function swipeFlip() {
    try { localStorage.setItem("kb_swipe_flip", SWIPE.left < 0 ? "1" : "0"); } catch (e) {}
    swipeLoad(); toast("swipe: finger ← = " + (SWIPE.left < 0 ? "prev" : "next") + " file");
  }
  swipeLoad();

  /* ── edge taps (touch): left strip -> file navigator (drawer) · right strip -> ⊕ ──
     only a plain tap on page text — links/buttons/inputs/selections keep their own job */
  function drawerOpen() { var d = document.getElementById("__drawer"); if (d) { d.checked = true; d.dispatchEvent(new Event("change")); } }
  function edgeTaps() {
    if (!window.matchMedia || !matchMedia("(pointer: coarse)").matches) return;
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || document.documentElement.classList.contains("kb-modal") || fabOpen) return;
      if (!e.target.closest || e.target.closest("a, button, input, textarea, select, label, summary, kbd, .md-header, .md-sidebar, .md-tabs, #kb-fab, #kbp-overlay, #kbh-overlay, [onclick], .kb-plot")) return;   // 📈 tap = drill down
      var d = document.getElementById("__drawer");
      if (d && d.checked) return;
      var s = window.getSelection && String(window.getSelection()); if (s) return;
      var w = window.innerWidth, zone = Math.min(56, w * 0.13);
      if (e.clientX < zone) drawerOpen();
      else if (e.clientX > w - zone) dialToggle(true);
    });
  }
  function swipe() {
    var x0, y0, t0, ok, tip;
    function scrollsX(el) {                         // tables / code / tab rail scroll sideways themselves
      for (; el && el !== document.body; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
        if (/^(PRE|TEXTAREA|INPUT)$/.test(el.tagName) || el.id === "kbp-overlay" || el.id === "kb-editor") return true;
        if (el.classList && el.classList.contains("kb-plot")) return true;   // 📈 chart: drag = zoom, not page swipe
      }
      return false;
    }
    var two = null;                                 // 2 fingers sideways -> prev / next AREA (= [ ])
    function mid(e) {
      var a = e.touches[0], b = e.touches[1];
      return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
    }
    document.addEventListener("touchstart", function (e) {
      if (e.touches.length === 2) { two = mid(e); two.last = two; ok = false; if (tip) tip.className = ""; return; }
      ok = e.touches.length === 1 && curArea() >= 0 && !scrollsX(e.target) && !document.documentElement.classList.contains("kb-modal");
      if (!ok) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
      if (x0 < 24 || x0 > window.innerWidth - 24) ok = false;   // edge = the browser's own back gesture
    }, { passive: true });
    document.addEventListener("touchmove", function (e) {
      if (two && e.touches.length === 2) { two.last = mid(e); return; }
      if (ok && document.documentElement.classList.contains("kb-holding")) { ok = false; if (tip) tip.className = ""; }
      if (!ok) return;
      var dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if (Math.abs(dy) > Math.abs(dx) * 0.7 && Math.abs(dy) > 14) { ok = false; if (tip) tip.className = ""; return; }
      if (Math.abs(dx) > 40) {
        if (!tip) { tip = document.createElement("div"); tip.id = "kb-swipe"; document.body.appendChild(tip); }
        var step = dx < 0 ? SWIPE.left : SWIPE.right, n = neighbour(step);
        tip.textContent = (step < 0 ? "‹ " : "") + (n ? titleOf(n) : "") + (step > 0 ? " ›" : "");
        tip.className = "show " + (dx < 0 ? "r" : "l") + (Math.abs(dx) > 90 ? " go" : "");
      }
    }, { passive: true });
    document.addEventListener("touchend", function (e) {
      if (tip) tip.className = "";
      if (two) {                                    // first finger up = decide (pinch-zoom = distance changed -> ignore)
        var s = two, l = two.last, dx = l.x - s.x, dy = l.y - s.y; two = null;
        if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.6 && Math.abs(l.d - s.d) < s.d * 0.35)
          areaNav(dx < 0 ? SWIPE.left : SWIPE.right);
        return;
      }
      if (document.documentElement.classList.contains("kb-holding")) { ok = false; return; }   // a held bullet is being dragged
      if (!ok) return;
      ok = false;
      var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 90 && Math.abs(dy) < Math.abs(dx) * 0.5 && Date.now() - t0 < 800) pageNav(dx < 0 ? SWIPE.left : SWIPE.right);
    }, { passive: true });
  }
  function neighbour(d) {
    var gi = curArea(); if (gi < 0) return "";
    var pages = AREAS[gi].pages, n = pages.length;
    return pages[(pages.indexOf(REL) + d + n) % n];
  }

  /* ── top emoji tabs -> jump to the area's todo first ─────────────────────────
     A tab's default href is the section's first nav page (index/notes). Clicking
     an area is almost always "what's on deck here?" -> retarget it to that area's
     todo when one exists. The tab href is PREFIX + <root-rel target>, so strip
     PREFIX to recover the area key the same way COMP_KEY is derived. */
  function tabKey(href) {
    // resolve first: on pr/demo/x.html the demo tab's href is a bare "todo_demo.html" (no PREFIX)
    var u;
    try {
      var abs = new URL(href || "", location.href).pathname, root = new URL(PREFIX || "./", location.href).pathname;
      if (abs.indexOf(root) !== 0) return "";
      u = decodeURIComponent(abs.slice(root.length));
    } catch (e) { return ""; }
    var p = u.split("/").filter(Boolean);
    if (!p.length) return "";
    return (p[0] === "pr" && p[1]) ? "pr/" + p[1] : p[0];
  }
  function retargetTabs() {
    var links = document.querySelectorAll(".md-tabs__link");
    Array.prototype.forEach.call(links, function (a) {
      if (isParkedTab(a)) { a.title = "parked projects"; return; }   // group tab: keep its own href
      var code = tabCode(a);
      if (code) a.title = code + "  ( ; " + code + " )";   // learn the codes by hovering
      var key = tabKey(a.getAttribute("href") || ""), c = COMP[key];
      if (!c || !(c.todo || c.home)) return;
      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;  // keep new-tab/open-in-bg
        e.preventDefault();
        if (c.home) { go(c.home); return; }                            // pinned landing page
        goView(areaLast(key, c.todo));                                 // back to where you were in that area
      });
    });
  }

  /* ── mark the current area's top tab (you-are-here) ──────────────────────
     Material's own .md-tabs__link--active is unreliable over file:// + our
     promoted-pr nav, so we set our own class from COMP_KEY (same derivation
     tabKey uses), and style it in kb.css. */
  function markActiveTab() {
    var links = document.querySelectorAll(".md-tabs__link");
    Array.prototype.forEach.call(links, function (a) {
      var on = isMetaTab(a) ? META.pages.indexOf(REL) >= 0
             : isParkedTab(a) ? PARKED.keys.indexOf(COMP_KEY) >= 0
             : tabKey(a.getAttribute("href") || "") === COMP_KEY && PARKED.keys.indexOf(COMP_KEY) < 0 && META.pages.indexOf(REL) < 0;
      a.classList.toggle("kb-tab-active", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function capture() {
    if (API && API.edit && window.KBEdit) window.KBEdit.capture(); else toast("capture needs kbserve + an edit token");
  }

  /* ── jump flash: TOC / anchor link -> the target passage glows briefly ─────────────
     heading -> flash it + its section (siblings until the next heading of same/higher level, max 8) */
  function flashTarget(id) {
    var el = id && document.getElementById(safeDec(id));
    if (!el) return;
    var els = [el], m = /^H([1-6])$/.exec(el.tagName);
    if (m) {
      for (var n = el.nextElementSibling, k = 0; n && k < 8; n = n.nextElementSibling, k++) {
        var hm = /^H([1-6])$/.exec(n.tagName);
        if (hm && +hm[1] <= +m[1]) break;
        els.push(n);
      }
    }
    els.forEach(function (e) {
      e.classList.remove("kb-flash"); void e.offsetWidth;          // restart the animation on a 2nd jump
      e.classList.add("kb-flash");
      setTimeout(function () { e.classList.remove("kb-flash"); }, 1700);
    });
  }
  function jumpFlash() {
    window.addEventListener("hashchange", function () { flashTarget(location.hash.slice(1)); });
    document.addEventListener("click", function (e) {             // same-hash click fires no hashchange
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (a && a.getAttribute("href").slice(1) === location.hash.slice(1)) flashTarget(location.hash.slice(1));
    });
    if (location.hash && !/kbtoken=/.test(location.hash)) flashTarget(location.hash.slice(1));
  }

  /* ── 🃏 cards: h2 + details.kb-card = 1 card · tap the name = open/close · jump (icon row · TOC · hash) = open */
  function cardOf(h) { var d = h && h.nextElementSibling; return d && d.matches && d.matches("details.kb-card") ? d : null; }
  function openCard(id) { var d = id && cardOf(document.getElementById(safeDec(id))); if (d) d.open = true; }
  function evalCards() {
    if (!document.querySelector("details.kb-card")) return;
    window.addEventListener("hashchange", function () { openCard(location.hash.slice(1)); });
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (a) { openCard(a.getAttribute("href").slice(1)); return; }   // same hash = no hashchange
      var h = e.target.closest && e.target.closest(".md-typeset h2"), d = cardOf(h);
      if (d) d.open = !d.open;
    });
    if (location.hash) openCard(location.hash.slice(1));
  }

  /* ── o = this dir's files + sub-dirs, newest first · ghost = the top pick, ↵ / → takes it ──*/
  var ghostOn = false, ghostEl;
  function ago(t) {
    if (!t) return "";
    var s = Date.now() / 1000 - t;
    return s < 3600 ? Math.max(1, Math.round(s / 60)) + "m" : s < 86400 ? Math.round(s / 3600) + "h" :
           s < 86400 * 60 ? Math.round(s / 86400) + "d" : Math.round(s / (86400 * 30)) + "mo";
  }
  function dirList() {
    var here = dirOf(REL), pre = here ? here + "/" : "", files = [], subs = {};
    IDX.forEach(function (e) {
      if (pre && e.u.indexOf(pre) !== 0) return;
      var rest = e.u.slice(pre.length), i = rest.indexOf("/");
      if (i < 0) { if (e.u !== REL) files.push({ u: e.u, t: e.t, e: e.e, s: e.s, m: e.m || 0 }); return; }
      var d = pre + rest.slice(0, i);
      if (!subs[d]) subs[d] = { u: dirLanding(d), t: d + "/", e: "📁", p: "dir", m: 0 };
      subs[d].m = Math.max(subs[d].m, e.m || 0);
    });
    var all = files.concat(Object.keys(subs).map(function (k) { return subs[k]; }));
    all.sort(function (a, b) { return b.m - a.m; });
    all.forEach(function (x) { x.ago = ago(x.m); });
    return all;
  }
  function dirPicker() {
    open(dirList(), "in " + (dirOf(REL) || "site root") + "/ — newest first · type to narrow · ↵ / → open");
    ghostOn = true; ghostDraw();
  }
  function ghostName(it) {
    return it.p === "dir" ? it.t.split("/").slice(-2, -1)[0] + "/" : it.s ? it.s.split("/").pop().replace(/\.md$/, "") : fileOf(it.u);
  }
  function ghostDraw() {                            // greyed completion behind the input, same font + padding
    if (!input) return;
    if (!ghostEl) { ghostEl = document.createElement("div"); ghostEl.id = "kbp-ghost"; input.parentNode.insertBefore(ghostEl, input); }
    var it = ghostOn && view[sel], typed = input.value;
    if (!it) { ghostEl.innerHTML = ""; return; }
    var name = ghostName(it), cs = window.getComputedStyle(input);
    var st = ghostEl.style;                         // longhands: the `font` shorthand reads back "" in Chromium
    ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "paddingTop", "paddingRight", "paddingBottom",
     "paddingLeft", "borderTopWidth", "borderLeftWidth", "boxSizing", "textIndent"].forEach(function (k) { st[k] = cs[k]; });
    st.borderStyle = "solid"; st.borderColor = "transparent";
    st.left = input.offsetLeft + "px"; st.top = input.offsetTop + "px";
    st.width = input.offsetWidth + "px"; st.height = input.offsetHeight + "px";
    var tail = name.toLowerCase().indexOf(typed.toLowerCase()) === 0 ? name.slice(typed.length) : (typed ? "  → " : "") + name;
    ghostEl.innerHTML = '<span class="kbg-t">' + esc(typed) + '</span><span class="kbg-r">' + esc(tail) + "</span>";
  }

  /* ── last view per area (this tab's session) · ` = alt-tab to the prev area's last page + its scroll ─────
     tabs + ] [ land on an area's last view too (or its todo the first time · + = todo always) */
  function keyOf(u) { var p = (u || "").split("/"); return p[0] === "pr" && p.length > 2 ? "pr/" + p[1] : p.length > 1 ? p[0] : ""; }
  function rememberView() {
    if (!COMP_KEY) return;
    var lv = sget("kb_lastv", {}); lv[COMP_KEY] = REL; sset("kb_lastv", lv);
    var mru = sget("kb_amru", []).filter(function (k) { return k !== COMP_KEY; });
    mru.unshift(COMP_KEY); sset("kb_amru", mru.slice(0, 12));
  }
  var scrollT;
  function trackScroll() {
    window.addEventListener("scroll", function () {
      clearTimeout(scrollT);
      scrollT = setTimeout(function () { var s = sget("kb_scroll", {}); s[REL] = Math.round(window.scrollY || 0); sset("kb_scroll", s); }, 250);
    }, { passive: true });
    if (sget("kb_restore", null) === REL) {
      sset("kb_restore", null);
      var y = sget("kb_scroll", {})[REL];
      if (y && !location.hash) window.scrollTo(0, y);
    }
  }
  function areaLast(key, fallback) {
    if (key === COMP_KEY) return fallback;          // on it already -> 2nd press = the landing (toggle)
    var u = sget("kb_lastv", {})[key];
    return u && entryFor(u) ? u : fallback;
  }
  function goView(u) { if (!u) return; sset("kb_restore", u); go(u); }
  function altTab() {
    var mru = sget("kb_amru", []), k = mru[0] === COMP_KEY ? mru[1] : mru[0];
    if (!k) { toast("no other area yet in this tab — ` flips between the last 2"); return; }
    goView(areaLast(k, ""));
  }

  /* ── in-doc nav: O = outline (type -> jump) · ⇧↓↑ = next / prev section · ^↓↑ = next / prev piece ─────
     a piece = 1 paragraph / bullet / table / code block -> read in small bits, the cursor glows */
  var HTOP = 110;                                   // px under the sticky header = "here"
  function docHeads() { var a = article(); return a ? Array.prototype.slice.call(a.querySelectorAll("h1[id],h2[id],h3[id],h4[id]")) : []; }
  function hText(h) { return h.textContent.replace(/¶/g, "").replace(/\s+/g, " ").trim(); }
  function curHead(hs) { var j = -1; hs.forEach(function (h, i) { if (h.getBoundingClientRect().top <= HTOP) j = i; }); return j; }
  function jumpTo(el) {
    if (!el) return;
    if (el.id && location.hash.slice(1) !== el.id) location.hash = el.id;   // hashchange -> scroll + flashTarget
    else { el.scrollIntoView({ block: "start" }); flashTarget(el.id); }
  }
  function outline() {
    var hs = docHeads();
    if (!hs.length) { toast("no headings here"); return; }
    open(hs.map(function (h) {
      var lv = +h.tagName[1];
      return { u: "", el: h, jump: 1, t: (lv > 2 ? new Array(lv - 1).join("· ") : "") + hText(h), e: lv <= 2 ? "§" : "·", p: h.tagName.toLowerCase() };
    }), "outline — type to jump · ↵ go");
    var c = curHead(hs); if (c > 0) move(c, true);
  }
  var secAt = null;                                 // {i, y}: the section ⇧↓↑ last landed on + scrollY then
  function sectionGo(d) {
    var hs = docHeads(); if (!hs.length) { toast("no headings here"); return; }
    var c, j, y = window.scrollY || 0;
    if (secAt && secAt.y !== null && Math.abs(y - secAt.y) < 4 && hs[secAt.i]) c = secAt.i;   // not scrolled since -> trust it
    else {                                          // geometry: last head at / above "here" (+ slack for the scroll-margin)
      c = -1; hs.forEach(function (h, i) { if (h.getBoundingClientRect().top <= HTOP + 70) c = i; });
    }
    if (d > 0) j = Math.min(hs.length - 1, c + 1);
    else j = c >= 0 && hs[c].getBoundingClientRect().top < -10 ? c : Math.max(0, c - 1);   // mid-section -> its own head first
    jumpTo(hs[j]);
    secAt = { i: j, y: null };
    setTimeout(function () { if (secAt && secAt.i === j) secAt.y = window.scrollY || 0; }, 250);
  }
  var pieceEl = null, FINE = 40;                    // FINE = px per ^↓↑ (~1 text line)
  function pieces() {
    var a = article(), out = []; if (!a) return out;
    Array.prototype.forEach.call(a.children, function (c) {
      if (/^(SCRIPT|STYLE|HR|NAV)$/.test(c.tagName) || c.classList.contains("headerlink")) return;
      if (/^(UL|OL)$/.test(c.tagName)) Array.prototype.forEach.call(c.children, function (li) { out.push(li); });
      else out.push(c);
    });
    return out.filter(function (el) { return el.textContent.trim() || el.querySelector("img,svg,table"); });
  }
  function pieceGo(d) {
    var ps = pieces(); if (!ps.length) return;
    var i = ps.indexOf(pieceEl), j;
    if (i < 0) {                                    // no cursor yet -> start at the first piece below the header
      j = 0; while (j < ps.length - 1 && ps[j].getBoundingClientRect().top < HTOP) j++;
      if (d < 0) j = Math.max(0, j - 1);
    } else j = Math.max(0, Math.min(ps.length - 1, i + d));
    pieceSet(ps[j]);
  }
  function pieceSet(el) {
    if (pieceEl) pieceEl.classList.remove("kb-piece");
    pieceEl = el; if (!el) return;
    el.classList.add("kb-piece");
    var r = el.getBoundingClientRect();
    window.scrollTo(0, Math.max(0, (window.scrollY || 0) + r.top - HTOP - window.innerHeight * 0.12));
  }

  /* ── 🧘 zen: fullscreen + no bars (header · tabs · sidebars · footer · ⊕) · z / header button ·
     esc or the browser leaving fullscreen = out · sticky per tab (session) so ←→ through files stays zen ──*/
  var FS = function () { return document.fullscreenElement || document.webkitFullscreenElement; };
  function zenOn() { return document.documentElement.classList.contains("kb-zen"); }
  function zenSet(on, quiet) {
    var root = document.documentElement;
    root.classList.toggle("kb-zen", on); sset("kb_zen", on);
    try {
      if (on && !FS() && root.requestFullscreen) root.requestFullscreen().catch(function () {});
      if (!on && FS() && document.exitFullscreen) document.exitFullscreen().catch(function () {});
    } catch (e) {}
    if (!quiet) toast(on ? "🧘 zen — z or esc = back" : "bars back");
  }
  function zenInit() {
    document.addEventListener("fullscreenchange", function () { if (!FS() && zenOn()) zenSet(false, true); });
    if (sget("kb_zen", false)) zenSet(true, true);   // next page of the session: bars stay hidden (fullscreen needs a key/tap -> z)
    var b = document.createElement("button"); b.type = "button"; b.id = "kb-zen-out";
    b.title = "leave zen ( z )"; b.textContent = "🧘"; b.addEventListener("click", function () { zenSet(false); });
    document.body.appendChild(b);
  }
  function headerBtn(cls, label, title, fn, before) {   // 1 small button in the header (🔍 🧘 ✎ …)
    var hdrEl = document.querySelector(".md-header__inner");
    if (!hdrEl || hdrEl.querySelector("." + cls)) return null;
    var b = document.createElement("button"); b.type = "button";
    b.className = "md-header__button kb-hsearch " + cls; b.title = title; b.setAttribute("aria-label", title);
    b.textContent = label; b.addEventListener("click", fn);
    hdrEl.insertBefore(b, (before && hdrEl.querySelector(before)) || hdrEl.querySelector(".md-header__option") || null);
    return b;
  }

  /* ── external editor ───────────────────────────────────────────────────────
     e (E alias) / header ✎ = open this md in your editor AT the heading you are under, through the
     KBKIT.editor_url template ("vscode://file{path}:{line}") · no editor_url = toast, nothing else ·
     h = md heading lines from mksite (heading number n = h[id] number n here) -> count mismatch = file top */
  function curLine() {
    var e = entryFor(REL), hs = article() ? article().querySelectorAll("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]") : [];
    if (!e || !e.h || e.h.length !== hs.length) return 0;
    var j = curHead(Array.prototype.slice.call(hs));
    return j >= 0 ? e.h[j] : 0;
  }
  function editExternal(atLine, src) {             // atLine = src md line (kb_edit's right-click menu) · else the heading line ·
    var e = src ? { s: src } : entryFor(REL);       // src = another page's md (link menu) -> top of that file
    if (!e || !e.s) { toast("nothing to edit here (generated / non-md page)"); return; }
    if (!EDITOR_URL) { toast("no editor: set editor_url in onething.toml"); return; }
    var ln = typeof atLine === "number" && atLine > 0 ? atLine : src ? 0 : curLine();
    try {
      var f = document.createElement("iframe");
      f.style.display = "none"; f.src = editorHref(e.s, ln);
      document.body.appendChild(f); setTimeout(function () { f.remove(); }, 1500);
    } catch (x) {}
    toast("✎ " + e.s.split("/").pop() + (ln ? ":" + ln : ""));
  }

  /* ── top bar hides on scroll down, back on scroll up · not at the top · not with the drawer open ──*/
  function hdrAutohide() {
    var y0 = window.scrollY || 0, root = document.documentElement;
    window.addEventListener("scroll", function () {
      var y = window.scrollY || 0, d = document.getElementById("__drawer");
      if (Math.abs(y - y0) < 10) return;
      root.classList.toggle("kb-hdr-away", y > y0 && y > 120 && !(d && d.checked));
      y0 = y;
    }, { passive: true });
  }

  /* ── tabs: areas left, projects right (mksite sorts) · own bg per group · active = bigger lit circle ──*/
  /* 1 continuous strip, 3 bands: areas -> projects -> ❄️ parked
     · band = class on the <li> · round ends only on the strip's first + last item (CSS) */
  function tabGroup(a) {
    if (isMetaTab(a)) return "meta";
    if (isParkedTab(a)) return "cold";
    var k = tabKey(a.getAttribute("href") || "");
    return /^pr\//.test(k) ? "pr" : "area";
  }
  function groupTabs() {
    Array.prototype.forEach.call(document.querySelectorAll(".md-tabs__item"), function (li) {
      var a = li.querySelector(".md-tabs__link"); if (!a) return;
      li.classList.add("kb-tab-" + tabGroup(a));
    });
  }

  function init() {
    recordVisit(); renderRecent(); controls(); retargetTabs(); groupTabs(); markActiveTab(); jumpFlash(); evalCards();
    rememberView(); trackScroll(); hdrAutohide();
    crumbs(); headerSearch(); drawer(); swipe(); edgeTaps();
    headerBtn("kb-hzen", "🧘", "zen: fullscreen, no bars ( z )", function () { zenSet(!zenOn()); });
    var en = entryFor(REL);
    if (EDITOR_URL && en && en.s && !(window.matchMedia && matchMedia("(pointer: coarse)").matches))   // external editor = desktop only
      headerBtn("kb-hsubl", "✎", "edit in your editor at this heading ( E )", editExternal, ".kb-hzen");
    zenInit();
    var v = sget("kb_view", "all");                  // keeps the view while you flip files
    if (v !== "all") setView(v, true);
    var q = sget("kb_hl", null);                     // landed from a text-search hit
    if (q) { var hd = sget("kb_hldir", 1); sset("kb_hl", null); sset("kb_hldir", null); landOn(q, hd); }
    apiReady.then(function (a) {
      if (!a) return;
      controls();                                    // + ✎ edit / 🖊️ capture / ⟳ rebuild now that the server answers
      if (gotToken) toast(a.edit ? "✎ edit unlocked on this device" : "token saved — but the server has no token file");
    });
  }
  /* 📋 tap / click inline `code` = copy it (blocks = Material's copy button, content.code.copy).
     drag-select still works (non-empty selection -> skip) · code in a link = the link wins · plain http -> fallbackCopy */
  document.addEventListener("click", function (e) {
    var c = e.target.closest && e.target.closest(".md-typeset code");
    if (!c || c.closest("pre, a, button, .kbp-item") || document.documentElement.classList.contains("kb-modal")) return;
    var sel = window.getSelection && String(window.getSelection() || "");
    if (sel && sel.trim()) return;
    var t = c.textContent; if (!t.trim()) return;
    copyText(t);
    c.classList.add("kb-copied"); setTimeout(function () { c.classList.remove("kb-copied"); }, 700);
    toast("📋 " + (t.length > 40 ? t.slice(0, 38) + "…" : t));
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  // back/forward restores from bfcache WITHOUT refiring DOMContentLoaded -> the
  // recent list would look stale; refresh it on pageshow.
  window.addEventListener("pageshow", function (e) { if (e.persisted) renderRecent(); });

  // shared with kb_edit.js (editor + capture) — loaded right after this file
  window.KB = { toast: toast, go: go, toRoot: toRoot, REL: REL, entryFor: entryFor, article: article,
                token: token, api: function () { return API; }, apiReady: apiReady, esc: esc, help: help,
                SCRAPS: SCRAPS, ownText: ownText, areaNav: areaNav, copyText: copyText, shareHtml: shareHtml,
                subl: editExternal, addKey: addKey, headerBtn: headerBtn, sget: sget, sset: sset };
})();

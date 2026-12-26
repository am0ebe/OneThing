/* kb_edit.js — edit the md behind the page, right in the tree (✎ / `e`), and capture a
   line to inbox.md (🖊️ / `<`). Needs kbserve + the edit token;
   kb.js only offers these when /api/ping says edit is on.

   The md stays the source of truth: a save writes <file>.md (atomic), any other
   editor sees the same file, kbserve rebuilds the tree (~10s) and the page reloads itself.
   Safety: optimistic lock on the file's mtime (409 -> you choose, nothing is lost),
   unsaved text survives a closed tab as a local draft. */
(function () {
  "use strict";
  var KB = window.KB;
  if (!KB) return;
  var esc = KB.esc;

  function modal(on) { document.documentElement.classList.toggle("kb-modal", on); }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ "X-KB-Token": KB.token() }, opts.headers || {});
    opts.cache = "no-store";
    return window.fetch(KB.toRoot("api/" + path), opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j.__status = r.status; return j; });
    });
  }
  function dget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function dset(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* ── token prompt (first use on a device that didn't open the --edit-token link) ─*/
  function askToken(then) {
    var t = window.prompt("edit token (print it with: mksite --edit-token)", "");
    if (!t) return;
    try { localStorage.setItem("kb_token", t.trim()); } catch (e) {}
    then();
  }

  /* ── where to put the cursor: the block nearest the top of the viewport ───────────*/
  function anchorText() {
    var art = KB.article(); if (!art) return "";
    var els = art.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li");
    for (var i = 0; i < els.length; i++) {
      var r = els[i].getBoundingClientRect();
      if (r.bottom > 70) {
        var t = (els[i].tagName === "LI" ? (els[i].firstChild && els[i].firstChild.textContent) || els[i].textContent : els[i].textContent);
        return (t || "").replace(/[¶#]/g, "").trim().slice(0, 40);
      }
    }
    return "";
  }
  function lineOf(text, needle) {
    if (!needle) return 0;
    var lines = text.split("\n"), words = needle.split(/\s+/).filter(function (w) { return w.length > 2; }).slice(0, 4);
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf(needle) >= 0) return i;
    }
    for (i = 0; i < lines.length; i++) {           // rendered text != md (links, **, emoji) -> fuzzy
      var l = lines[i];
      if (words.length && words.every(function (w) { return l.indexOf(w) >= 0; })) return i;
    }
    return 0;
  }

  /* ── md-aware typing: Enter continues a bullet · Tab / Shift+Tab (de)indent ──────*/
  var IND = "    ";
  function lineBounds(ta, pos) {
    var v = ta.value, s = v.lastIndexOf("\n", pos - 1) + 1, e = v.indexOf("\n", pos);
    return [s, e < 0 ? v.length : e];
  }
  function replaceRange(ta, s, e, txt, caret) {
    ta.setRangeText(txt, s, e, "end");
    if (caret !== undefined) ta.selectionStart = ta.selectionEnd = caret;
    ta.dispatchEvent(new Event("input"));
  }
  function mdKeys(ta, e) {
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && ta.selectionStart === ta.selectionEnd) {
      var b = lineBounds(ta, ta.selectionStart), line = ta.value.slice(b[0], ta.selectionStart);
      var m = line.match(/^(\s*)([-*+]|\d+[.)])(\s+)(\[[ x]\]\s+)?/);
      if (!m) return;
      e.preventDefault();
      if (line.trim() === m[0].trim() && ta.value.slice(ta.selectionStart, b[1]).trim() === "") {   // empty item -> end the list
        replaceRange(ta, b[0], b[1], "", b[0]); return;
      }
      var bullet = /\d/.test(m[2]) ? (parseInt(m[2], 10) + 1) + m[2].slice(-1) : m[2];
      var ins = "\n" + m[1] + bullet + m[3] + (m[4] ? "[ ] " : "");
      replaceRange(ta, ta.selectionStart, ta.selectionStart, ins, ta.selectionStart + ins.length);
    } else if (e.key === "Tab") {
      e.preventDefault();
      var a = ta.selectionStart, z = ta.selectionEnd, single = a === z;
      var s = lineBounds(ta, a)[0], en = lineBounds(ta, z)[1];
      var block = ta.value.slice(s, en);
      var out = e.shiftKey ? block.replace(/^( {1,4}|\t)/gm, "") : block.replace(/^/gm, IND);
      ta.setRangeText(out, s, en, single ? "preserve" : "select");
      if (single) {                                 // caret stays on its char, shifted by the first line's delta
        var d = out.split("\n")[0].length - block.split("\n")[0].length;
        ta.selectionStart = ta.selectionEnd = Math.max(s, a + d);
      }
      ta.dispatchEvent(new Event("input"));
    }
  }

  /* ── md toolbar (touch devices have no Tab/ctrl) ─────────────────────────
     acts on the selection, or the line(s) under the caret: 8 main actions. */
  function selLines(ta) {                          // [start, end] covering every line touched by the selection
    return [lineBounds(ta, ta.selectionStart)[0], lineBounds(ta, ta.selectionEnd)[1]];
  }
  function mapLines(ta, fn) {
    var r = selLines(ta), block = ta.value.slice(r[0], r[1]);
    var out = block.split("\n").map(fn).join("\n");
    ta.setRangeText(out, r[0], r[1], "select");
    ta.dispatchEvent(new Event("input"));
  }
  var LEAD = /^(\s*)/;
  function toggleBullet(l) {
    var ind = l.match(LEAD)[1], body = l.slice(ind.length);
    if (/^[-*+] \[[ x]\] /.test(body)) return ind + "- " + body.slice(6);
    if (/^[-*+] /.test(body)) return ind + body.slice(2);
    return ind + "- " + body;
  }
  function toggleCheck(l) {
    var ind = l.match(LEAD)[1], body = l.slice(ind.length);
    if (/^[-*+] \[ \] /.test(body)) return ind + "- [x] " + body.slice(6);
    if (/^[-*+] \[x\] /.test(body)) return ind + "- " + body.slice(6);
    if (/^[-*+] /.test(body)) return ind + "- [ ] " + body.slice(2);
    return ind + "- [ ] " + body;
  }
  function cycleHead(l) {                          // text -> # -> ## -> ### -> text
    var m = l.match(/^(#{1,6}) /), n = m ? m[1].length : 0, body = m ? l.slice(n + 1) : l;
    return n >= 3 ? body : "#".repeat(n + 1) + " " + body;
  }
  function wrapSel(ta, mk) {
    var a = ta.selectionStart, z = ta.selectionEnd, v = ta.value, k = mk.length;
    if (v.slice(a - k, a) === mk && v.slice(z, z + k) === mk) {          // already wrapped -> unwrap
      ta.setRangeText(v.slice(a, z), a - k, z + k, "select");
    } else {
      ta.setRangeText(mk + v.slice(a, z) + mk, a, z, "end");
      if (a === z) ta.selectionStart = ta.selectionEnd = a + k;           // empty -> caret between the marks
      else { ta.selectionStart = a + k; ta.selectionEnd = z + k; }
    }
    ta.dispatchEvent(new Event("input"));
  }
  function moveLines(ta, d) {                      // up/down: move the selected line block past its neighbour
    var r = selLines(ta), v = ta.value, block = v.slice(r[0], r[1]);
    var a = ta.selectionStart - r[0], z = ta.selectionEnd - r[0];
    if (d < 0) {
      if (r[0] === 0) return;
      var ps = v.lastIndexOf("\n", r[0] - 2) + 1, prev = v.slice(ps, r[0] - 1);
      ta.setRangeText(block + "\n" + prev, ps, r[1], "preserve");
      ta.selectionStart = ps + a; ta.selectionEnd = ps + z;
    } else {
      if (r[1] >= v.length) return;
      var ne = v.indexOf("\n", r[1] + 1); if (ne < 0) ne = v.length;
      var next = v.slice(r[1] + 1, ne), ns = r[0] + next.length + 1;
      ta.setRangeText(next + "\n" + block, r[0], ne, "preserve");
      ta.selectionStart = ns + a; ta.selectionEnd = ns + z;
    }
    ta.dispatchEvent(new Event("input"));
  }
  var TOOLS = [
    ["B", "bold", function () { wrapSel(ta, "**"); }],
    ["H", "heading # -> ## -> ### -> off", function () { mapLines(ta, cycleHead); }],
    ["•", "bullet on/off", function () { mapLines(ta, toggleBullet); }],
    ["☐", "checkbox ☐ -> ☑ -> off", function () { mapLines(ta, toggleCheck); }],
    ["⇤", "outdent", function () { mapLines(ta, function (l) { return l.replace(/^( {1,4}|\t)/, ""); }); }],
    ["⇥", "indent", function () { mapLines(ta, function (l) { return IND + l; }); }],
    ["↑", "move line up", function () { moveLines(ta, -1); }],
    ["↓", "move line down", function () { moveLines(ta, 1); }]
  ];
  function buildTools(host) {
    TOOLS.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = t[0]; b.title = t[1]; b.setAttribute("aria-label", t[1]);
      // pointerdown + preventDefault -> the textarea keeps focus (touch keyboard stays up)
      b.addEventListener("pointerdown", function (e) { e.preventDefault(); });
      b.addEventListener("click", function (e) { e.preventDefault(); ta.focus(); t[2](); });
      host.appendChild(b);
    });
  }

  /* ── the editor ─────────────────────────────────────────────────────────────*/
  var ed, ta, stat, cur = null;                    // cur = {p, mtime, orig}
  function buildEditor() {
    ed = document.createElement("div"); ed.id = "kb-editor";
    ed.innerHTML =
      '<div class="kbe-bar">' +
        '<button type="button" class="kbe-x" title="close (esc)">✕</button>' +
        '<span class="kbe-name"></span><span class="kbe-stat"></span>' +
        '<button type="button" class="kbe-save" title="save (ctrl+s)">save</button>' +
      "</div>" +
      '<div class="kbe-tools" role="toolbar" aria-label="markdown"></div>' +
      '<textarea class="kbe-ta" spellcheck="false" autocapitalize="sentences"></textarea>';
    document.body.appendChild(ed);
    ta = ed.querySelector(".kbe-ta"); stat = ed.querySelector(".kbe-stat");
    buildTools(ed.querySelector(".kbe-tools"));
    ed.querySelector(".kbe-x").addEventListener("click", function () { closeEditor(); });
    ed.querySelector(".kbe-save").addEventListener("click", save);
    var draftT;
    ta.addEventListener("input", function () {
      var dirty = cur && ta.value !== cur.orig;
      ed.classList.toggle("dirty", !!dirty);
      clearTimeout(draftT);
      draftT = setTimeout(function () {
        if (cur) dset("kb_draft:" + cur.p, dirty ? { text: ta.value, mtime: cur.mtime, ts: Date.now() } : null);
      }, 400);
    });
    ta.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
      if (e.key === "Escape") { e.preventDefault(); closeEditor(); return; }
      mdKeys(ta, e);
    });
  }
  function status(s, cls) { stat.textContent = s; stat.className = "kbe-stat " + (cls || ""); }

  function open(p, at) {                           // at = a page element (double-tap) -> cursor on its line
    if (!KB.token()) { askToken(function () { open(p, at); }); return; }
    api("src?p=" + encodeURIComponent(p)).then(function (j) {
      if (j.__status === 401) { try { localStorage.removeItem("kb_token"); } catch (e) {} KB.toast("token rejected — enter it again"); askToken(function () { open(p, at); }); return; }
      if (j.__status !== 200) { KB.toast("can't edit: " + (j.err || j.__status)); return; }
      if (!ed) buildEditor();
      var anchor = at ? norm(at.tagName === "LI" ? KB.ownText(at) : at.textContent).slice(0, 40) : anchorText();
      var exact = at && at.tagName === "LI" ? findBullet(j.text.split("\n"), at) : -1;
      cur = { p: p, mtime: j.mtime, orig: j.text };
      var draft = dget("kb_draft:" + p), text = j.text;
      if (draft && draft.text !== j.text) {
        var age = Math.round((Date.now() - draft.ts) / 60000);
        var same = draft.mtime === j.mtime;
        if (window.confirm("unsaved edit from " + (age < 60 ? age + "m" : Math.round(age / 60) + "h") + " ago" +
                           (same ? "" : " (⚠ file changed since — restoring overwrites that change on save)") + ".\nrestore it?")) text = draft.text;
        else dset("kb_draft:" + p, null);
      }
      ed.querySelector(".kbe-name").textContent = p;
      ta.value = text;
      ed.classList.toggle("dirty", text !== j.text);
      status(text !== j.text ? "draft restored" : "");
      ed.classList.add("open"); modal(true);
      var ln = exact >= 0 && text === j.text ? exact : lineOf(text, anchor), pos = text.split("\n").slice(0, ln).join("\n").length + (ln ? 1 : 0);
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(pos, pos);
      var lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      ta.scrollTop = Math.max(0, ln * lh - ta.clientHeight / 4);
    }).catch(function () { KB.toast("server unreachable"); });
  }
  function closeEditor(force) {
    if (!ed) return;
    if (!force && cur && ta.value !== cur.orig && !window.confirm("discard unsaved changes?\n(draft stays on this device — reopen ✎ to restore)")) return;
    ed.classList.remove("open"); modal(false); cur = null;
  }
  window.addEventListener("beforeunload", function (e) {
    if (cur && ed && ed.classList.contains("open") && ta.value !== cur.orig) { e.preventDefault(); e.returnValue = ""; }
  });

  function save(overwrite) {
    if (!cur) return;
    if (ta.value === cur.orig) { status("no changes"); return; }
    if (saving) return;                            // a second ctrl+s while the first is out = two writes racing one mtime
    saving = true;
    status("saving…");
    var sent = ta.value, body = { p: cur.p, text: sent, mtime: cur.mtime };   // what was sent, not the textarea at reply time
    api("save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (j) {
      saving = false;
      if (!cur) return;                            // editor closed meanwhile
      if (j.__status === 409) {
        // changed on disk (another editor or device) since we loaded it
        if (overwrite !== true && window.confirm("⚠ file changed on disk since you opened it.\n" + diskDiff(cur.orig, j.text) +
                                                 "\nOK = overwrite with mine (the + lines are lost) · Cancel = keep editing (mine stays as draft)")) {
          cur.mtime = j.mtime; save(true); return;
        }
        status("conflict — not saved", "err"); return;
      }
      if (j.__status !== 200) { status("save failed: " + (j.err || j.__status), "err"); return; }
      cur.orig = sent; cur.mtime = j.mtime;
      if (ta.value !== sent) {                     // typed on while the save was out: still dirty, draft kept, no reload over it
        status("saved ✔ · newer edits not saved yet (ctrl+s)", "ok");
        return;
      }
      dset("kb_draft:" + cur.p, null);
      ed.classList.remove("dirty");
      undoable(j, "✎ " + cur.p.split("/").pop());
      status("saved ✔ · rebuilding…", "ok");
      waitRebuild(j.build);
    }).catch(function () { saving = false; status("server unreachable — kept as draft", "err"); });
  }
  var saving = false;
  /* the conflict dialog was blind ("overwrite?" without saying what dies): what the OTHER writer did = disk now
     against the text you opened. Common head and tail lines are cut off -> the changed run, at most 3 lines a side. */
  function diskDiff(orig, disk) {
    if (typeof disk !== "string" || typeof orig !== "string") return "";
    var a = orig.split("\n"), b = disk.split("\n"), s = 0, ea = a.length, eb = b.length;
    while (s < ea && s < eb && a[s] === b[s]) s++;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    if (s === ea && s === eb) return "(same text on disk, only the timestamp moved)\n";
    var cutl = function (l) { l = l.trim(); return l.length > 70 ? l.slice(0, 69) + "…" : l; };
    var show = function (arr, lo, hi, sign) {
      var out = arr.slice(lo, Math.min(hi, lo + 3)).map(function (l) { return sign + " " + cutl(l); });
      if (hi - lo > 3) out.push(sign + " … +" + (hi - lo - 3) + " more");
      return out;
    };
    return "on disk, from line " + (s + 1) + ": " + (eb - s) + " line(s) new · " + (ea - s) + " gone\n" +
           show(b, s, eb, "+").concat(show(a, s, ea, "−")).join("\n") + "\n";
  }
  function waitRebuild(from, say) {                // poll until the tree has the new version, then reload
    var t0 = Date.now();
    say = say || status;
    (function poll() {
      api("status").then(function (s) {
        if (s.build > from && !s.building) {
          if (s.rc && s.rc > 1) { say("saved ✔ · rebuild failed (rc " + s.rc + ")", "err"); return; }
          closeEditor(true); location.reload(); return;
        }
        if (Date.now() - t0 > 90000) { say("saved ✔ · rebuild slow — reload later", "err"); return; }
        setTimeout(poll, 800);
      }).catch(function () { setTimeout(poll, 1500); });
    })();
  }

  /* ── capture: 1 line -> inbox.md (KB.SCRAPS = the inbox shortlist) ─────
     chip = where it lands (remembered) · ↗ = open that file */
  var SCRAPS = KB.SCRAPS;
  var cap, cta;
  function capTo() { var t = dget("kb_cap_to"); return SCRAPS.indexOf(t) >= 0 ? t : SCRAPS[0]; }
  function markTo() {
    Array.prototype.forEach.call(cap.querySelectorAll(".kbc-to"), function (b) {
      var on = b.dataset.to === capTo(); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function buildCapture() {
    cap = document.createElement("div"); cap.id = "kb-capture";
    cap.innerHTML = '<div class="kbc-box"><div class="kbc-head"><span>🖊️ -></span>' +
      SCRAPS.map(function (s) {
        return '<span class="kbc-chip"><button type="button" class="kbc-to" data-to="' + s + '">' + s + '</button>' +
          '<a class="kbc-open" href="' + KB.esc(KB.toRoot(s + ".html")) + '" title="open ' + s + '.md">↗</a></span>';
      }).join("") + "</div>" +
      '<textarea rows="3" placeholder="idea · todo · link … (Tab switches inbox · ctrl+Enter sends)"></textarea>' +
      '<div class="kbc-row"><button type="button" class="kbc-x">cancel</button><button type="button" class="kbc-go">add</button></div></div>';
    document.body.appendChild(cap);
    cta = cap.querySelector("textarea");
    Array.prototype.forEach.call(cap.querySelectorAll(".kbc-to"), function (b) {
      b.addEventListener("click", function () { dset("kb_cap_to", b.dataset.to); markTo(); cta.focus(); });
    });
    Array.prototype.forEach.call(cap.querySelectorAll(".kbc-open"), function (a) {
      a.addEventListener("click", function () { closeCapture(); });   // ↗ = just the file (draft stays in kb_draft:capture)
    });
    cap.addEventListener("click", function (e) { if (e.target === cap) closeCapture(); });
    cap.querySelector(".kbc-x").addEventListener("click", closeCapture);
    cap.querySelector(".kbc-go").addEventListener("click", sendCapture);
    cta.addEventListener("input", function () { dset("kb_draft:capture", cta.value || null); });
    cta.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); closeCapture(); }
      else if (e.key === "Tab") {                  // Tab / Shift+Tab -> flip the target inbox
        e.preventDefault();
        dset("kb_cap_to", SCRAPS[(SCRAPS.indexOf(capTo()) + (e.shiftKey ? SCRAPS.length - 1 : 1)) % SCRAPS.length]); markTo();
      }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendCapture(); }
    });
  }
  function capture() {
    if (!KB.token()) { askToken(capture); return; }
    if (!cap) buildCapture();
    cta.value = dget("kb_draft:capture") || "";
    markTo(); cap.classList.add("open"); modal(true); cta.focus();
  }
  function closeCapture() { cap.classList.remove("open"); modal(false); cta.blur(); }
  document.addEventListener("keydown", function (e) {          // Esc closes it wherever focus went (was: only in the textarea)
    if (e.key === "Escape" && cap && cap.classList.contains("open") && e.target !== cta) { e.preventDefault(); closeCapture(); }
  });
  function sendCapture() {
    var t = cta.value.trim(); if (!t) { closeCapture(); return; }
    if (capBusy) return;                           // ctrl+Enter twice or a double tap wrote the bullet twice
    capBusy = true;
    var to = capTo() + ".md";
    api("capture", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t, to: to }) }).then(function (j) {
      capBusy = false;
      if (j.__status === 401) { askToken(sendCapture); return; }
      if (j.__status !== 200) { KB.toast("capture failed: " + (j.err || j.__status)); return; }
      dset("kb_draft:capture", null); cta.value = "";
      closeCapture(); KB.toast("✔ -> " + to);
    }).catch(function () { capBusy = false; KB.toast("server unreachable — text kept"); });
  }
  var capBusy = false;

  /* ── bullets: find a rendered <li> in the raw md, cut its block, paste it elsewhere ─
     match = plain text (md markup stripped both sides), scoped to the li's section;
     block = the line + its deeper-indented kids. Saved through the editor's mtime
     lock; a 409 (changed elsewhere) -> redone once on the fresh text. */
  var BUL = /^\s*(?:[-*+]|\d+[.)])\s+/;
  var BULS = /^\s*(?:(?:[-*+]|\d+[.)])\s+)+/;       // stacked markers: `1. - [ ] …` = ordered item holding a task
  function norm(s) { return String(s).replace(/[*_`~¶]/g, "").replace(/\s+/g, " ").trim(); }
  function plain(s) {
    return norm(s.replace(BULS, "").replace(/^\[[ xX]\]\s+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, ""));
  }
  function indentOf(l) { return l.match(/^\s*/)[0].replace(/\t/g, "    ").length; }
  function heads(lines) {                          // [{i, lvl, t}] outside code fences
    var out = [], fence = false;
    lines.forEach(function (l, i) {
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
      var m = !fence && l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (m) out.push({ i: i, lvl: m[1].length, t: plain(m[2]) });
    });
    return out;
  }
  function section(lines, hs, h) {                 // [first line after the heading, end) — up to the next same-or-higher heading
    for (var k = 0; k < hs.length; k++) if (hs[k].i > h.i && hs[k].lvl <= h.lvl) return [h.i + 1, hs[k].i];
    return [h.i + 1, lines.length];
  }
  function blockEnd(lines, i) {
    var n = indentOf(lines[i]), last = i;
    for (var j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      if (indentOf(lines[j]) > n) last = j; else break;
    }
    return last + 1;
  }
  function domHead(el) {                           // the heading the element sits under (page order)
    var art = KB.article(), hs = art ? art.querySelectorAll("h1,h2,h3,h4,h5,h6") : [], best = null;
    for (var i = 0; i < hs.length; i++) if (hs[i].compareDocumentPosition(el) & 4) best = hs[i];
    return best ? norm(best.textContent) : "";
  }
  function bkey(li) {                              // snapshot before any DOM move
    if (!li.nodeType) return li;
    var want = norm(KB.ownText(li)), sec = domHead(li), art = KB.article(), nth = 0, cnt = 0;
    // same text twice in one section (e.g. a repeated sub-item under every item) -> remember which one
    Array.prototype.forEach.call(art ? art.querySelectorAll("li") : [], function (x) {
      if (norm(KB.ownText(x)) !== want || domHead(x) !== sec) return;
      if (x === li) nth = cnt;
      cnt++;
    });
    return { want: want, sec: sec, nth: nth, cnt: cnt };
  }
  function findBullet(lines, li) {
    var k = bkey(li), want = k.want, sec = k.sec, hs = heads(lines), lo = 0, hi = lines.length;
    var h = sec && hs.filter(function (x) { return x.t === sec; })[0];
    if (h) { var r = section(lines, hs, h); lo = r[0]; hi = r[1]; }
    for (var pass = 0; pass < 2; pass++) {         // exact, then first 40 chars (multi-line items)
      var hits = [];
      for (var i = lo; i < hi; i++) if (BUL.test(lines[i])) {
        var p = plain(lines[i]);
        if (pass ? want.length > 12 && p.slice(0, 40) === want.slice(0, 40) : p === want) hits.push(i);
      }
      if (hits.length === 1) return hits[0];
      if (hits.length > 1 && !pass && k.cnt === hits.length) return hits[k.nth];   // page and md same count -> same position
      if (hits.length > 1) return -1;              // ambiguous -> don't guess, open the editor instead
    }
    return -1;
  }
  function cut(lines, i) {                         // remove the block, return it dedented to col 0
    var e = blockEnd(lines, i), n = indentOf(lines[i]);
    var blk = lines.splice(i, e - i).map(function (l) { return l.replace(new RegExp("^[ \\t]{0," + n + "}"), ""); });
    return blk;
  }
  function pad(blk, n) { var s = new Array(n + 1).join(" "); return blk.map(function (l) { return l.trim() ? s + l : l; }); }
  function intoSection(lines, blk, headT, top) {
    var hs = heads(lines), h = hs.filter(function (x) { return x.t === headT; })[0];
    if (!h) return "no section " + headT + " in the md";
    var r = section(lines, hs, h), at;
    if (top) { at = r[0]; while (at < r[1] && !lines[at].trim()) at++; }
    else { at = r[1]; while (at > r[0] && !lines[at - 1].trim()) at--; }
    if (top && at === r[1] && at > r[0]) at = r[0] + 1;   // empty section: keep 1 blank after the heading
    lines.splice.apply(lines, [at, 0].concat(blk));
    var nx = at + blk.length;
    if (nx < lines.length && /^#/.test(lines[nx])) lines.splice(nx, 0, "");   // blank before the next heading
    return lines;
  }
  function afterBullet(lines, blk, target) {
    var t = findBullet(lines, target);
    if (t < 0) return "can't find the drop target in the md";
    lines.splice.apply(lines, [blockEnd(lines, t), 0].concat(pad(blk, indentOf(lines[t]))));
    return lines;
  }
  function srcOf() { var e = KB.entryFor(KB.REL); return e && e.s; }
  function editable() { var a = KB.api(); return !!(a && a.edit && srcOf() && KB.token()); }
  /* the row fades / jumps before the save answers -> a save that failed must put it back, or the page shows a
     move the md never got · hold(li) remembers the spot, the returned function restores it */
  function hold(li) {
    var up = li && li.parentNode, nx = li && li.nextSibling;
    return function () {
      if (!li || !li.classList) return;
      li.classList.remove("kb-moving");
      if (up && li.parentNode !== up || nx !== li.nextSibling) up.insertBefore(li, nx && nx.parentNode === up ? nx : null);
    };
  }
  function mutate(li, fn, done, undo) {            // fn(lines, blk) -> lines | error string · undo() = nothing was saved
    var p = srcOf(), el = li; li = bkey(li); undo = undo || function () {};
    (function attempt(retry) {
      api("src?p=" + encodeURIComponent(p)).then(function (j) {
        if (j.__status !== 200) { undo(); KB.toast("can't read the md: " + (j.err || j.__status)); return; }
        var lines = j.text.split("\n"), i = findBullet(lines, li);
        if (i < 0) { undo(); KB.toast("can't pin that bullet down — opening the editor"); open(p, el); return; }
        var blk = cut(lines, i);
        while (blk.length && !blk[blk.length - 1].trim()) blk.pop();
        var out = fn(lines, blk);
        if (typeof out === "string") { undo(); KB.toast(out); return; }
        return api("save", { method: "POST", headers: { "Content-Type": "application/json" },   // returned: a failed save reaches the catch below
                      body: JSON.stringify({ p: p, text: out.join("\n"), mtime: j.mtime }) }).then(function (s) {
          if (s.__status === 409 && retry) { attempt(false); return; }
          if (s.__status !== 200) { undo(); KB.toast("not saved: " + (s.err || s.__status)); return; }
          undoable(s, done);
          KB.toast(done + " · rebuilding…", 4000);
          waitRebuild(s.build, function (m) { KB.toast(m, 5000); });
        });
      }).catch(function () { undo(); KB.toast("server unreachable"); });
    })(true);
  }

  /* ── 💬 comment anywhere ──────────────────────────────
     bullet -> sub-bullet `- 💬 @MMDD text` under it · any other block (p · heading · table · quote) ->
     `> 💬 @MMDD text` after the md block it sits in · same 1-emoji format as the ☑ note */
  function stamp() { var d = new Date(); return ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2); }
  function blockLine(lines, el) {                  // non-bullet block -> its first md line (first 30 plain chars, unique)
    var want = norm(KB.ownText ? KB.ownText(el) : el.textContent).replace(/[¶#]/g, "").trim().slice(0, 30);
    if (want.length < 4) return -1;
    var hits = [];
    lines.forEach(function (l, i) { if (plain(l.replace(/^\s*(#+|>|\|)\s*/, "")).indexOf(want) >= 0) hits.push(i); });
    return hits.length === 1 ? hits[0] : -1;       // 0 or ambiguous -> don't guess (caller opens the editor)
  }
  function commentAt(lines, i, isBullet, txt) {
    var tag = "💬 @" + stamp() + " " + txt.replace(/\s*\n\s*/g, " ").trim();
    if (isBullet) {
      var at = blockEnd(lines, i);
      lines.splice(at, 0, new Array(indentOf(lines[i]) + 5).join(" ") + "- " + tag);
      return lines;
    }
    var e = i + 1;
    if (!/^#/.test(lines[i])) while (e < lines.length && lines[e].trim() && !/^#/.test(lines[e])) e++;   // end of the paragraph / table / quote
    lines.splice(e, 0, "", "> " + tag);
    if (e + 2 < lines.length && lines[e + 2].trim()) lines.splice(e + 2, 0, "");
    return lines;
  }
  function comment(el, txt) {
    var p = srcOf(), isB = el.tagName === "LI", key = isB ? bkey(el) : el;
    api("src?p=" + encodeURIComponent(p)).then(function (j) {
      if (j.__status !== 200) { KB.toast("can't read the md: " + (j.err || j.__status)); return; }
      var lines = j.text.split("\n"), i = isB ? findBullet(lines, key) : blockLine(lines, el);
      if (i < 0) { KB.toast("can't pin that spot down — opening the editor"); open(p, isB ? el : null); return; }
      commentAt(lines, i, isB, txt);
      api("save", { method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ p: p, text: lines.join("\n"), mtime: j.mtime }) }).then(function (s) {
        if (s.__status !== 200) { KB.toast("not saved: " + (s.err || s.__status)); return; }
        undoable(s, "💬 note");
        KB.toast("💬 noted in " +p.split("/").pop() + " · rebuilding…", 4000);
        waitRebuild(s.build, function (m) { KB.toast(m, 5000); });
      });
    }).catch(function () { KB.toast("server unreachable"); });
  }
  /* ✔️ log a habit day after the fact · 🔁 bullet -> `- ✔️ MMDD` sub-line
     (same line a habit tick writes; duplicates are ignored on read) */
  function tickAt(lines, i, mmdd) {
    lines.splice(blockEnd(lines, i), 0, new Array(indentOf(lines[i]) + 5).join(" ") + "- ✔️ " + mmdd);
    return lines;
  }
  function tickBox(li) {
    ensureBm();
    bm.innerHTML = '<div class="kbc-box"><div class="kbm-t">✔️ ' + esc(norm(KB.ownText(li)).slice(0, 80)) + "</div>" +
      '<input class="kbm-c" inputmode="numeric" maxlength="4" value="' + stamp() + '" aria-label="day MMDD">' +
      '<div class="kbm-row kbm-acts"><button type="button" data-a="ok">✔️ log</button><button type="button" data-a="x">cancel</button></div>' +
      '<div class="kbm-tip">MMDD · today prefilled · change it for a past day · Enter = log</div></div>';
    var inp = bm.querySelector("input"), go = function () {
      var v = inp.value.trim();
      if (!/^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(v)) { inp.focus(); KB.toast("MMDD, e.g. " + stamp()); return; }
      closeMenu();
      var p = srcOf(), key = bkey(li);
      api("src?p=" + encodeURIComponent(p)).then(function (j) {
        if (j.__status !== 200) { KB.toast("can't read the md: " + (j.err || j.__status)); return; }
        var lines = j.text.split("\n"), i = findBullet(lines, key);
        if (i < 0) { KB.toast("can't pin that habit down — opening the editor"); open(p, li); return; }
        api("save", { method: "POST", headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ p: p, text: tickAt(lines, i, v).join("\n"), mtime: j.mtime }) }).then(function (s) {
          if (s.__status !== 200) { KB.toast("not saved: " + (s.err || s.__status)); return; }
          undoable(s, "✔️ " + v);
          KB.toast("✔️ " + v + " logged · rebuilding…", 4000);
          waitRebuild(s.build, function (m) { KB.toast(m, 5000); });
        });
      }).catch(function () { KB.toast("server unreachable"); });
    };
    bm.querySelector('[data-a="ok"]').addEventListener("click", go);
    bm.querySelector('[data-a="x"]').addEventListener("click", closeMenu);
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
    bm.classList.add("open"); modal(true); setTimeout(function () { inp.focus(); inp.select(); }, 30);
  }
  function commentBox(el) {                        // 1 textarea in the same sheet as the menu · Enter = save · Esc / outside = close
    ensureBm();
    var txt = norm(KB.ownText ? KB.ownText(el) : el.textContent);
    bm.innerHTML = '<div class="kbc-box"><div class="kbm-t">💬 ' + esc(txt.length > 90 ? txt.slice(0, 88) + "…" : txt) + "</div>" +
      '<textarea class="kbm-c" rows="3" placeholder="your note — lands in the md as 💬 @date"></textarea>' +
      '<div class="kbm-row kbm-acts"><button type="button" data-a="ok">💬 save</button>' +
      (el.tagName === "LI" ? "" : '<button type="button" data-a="copy">📋 copy</button>') +   // touch hold eats text-select -> copy the block here
      '<button type="button" data-a="x">cancel</button></div>' +
      '<div class="kbm-tip">Enter = save · shift+Enter = new line · Esc = cancel</div></div>';
    var cp = bm.querySelector('[data-a="copy"]');
    if (cp) cp.addEventListener("click", function () { closeMenu(); KB.copyText(txt); KB.toast("📋 copied"); });
    var ta = bm.querySelector("textarea"), go = function () {
      var v = ta.value.trim(); if (!v) { ta.focus(); return; }
      closeMenu(); comment(el, v);
    };
    bm.querySelector('[data-a="ok"]').addEventListener("click", go);
    bm.querySelector('[data-a="x"]').addEventListener("click", closeMenu);
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } });
    bm.classList.add("open"); modal(true); setTimeout(function () { ta.focus(); }, 30);
  }

  /* ── long-press menu: move to section · ✎ edit here · 📋 copy ─────────────────────*/
  var bm;
  // external-editor button only when mksite wrote an editor_url template into window.KBKIT
  function extEditor() { return !!(KB.subl && (window.KBKIT || {}).editor_url); }
  function ensureBm() {
    if (bm) return;
    bm = document.createElement("div"); bm.id = "kb-bmenu";
    document.body.appendChild(bm);
    bm.addEventListener("click", function (e) { if (e.target === bm) closeMenu(); });   // click outside closes
  }
  function menu(li) {
    ensureBm();
    var here = domHead(li), art = KB.article();
    var secs = Array.prototype.map.call(art.querySelectorAll("h2"), function (h) { return norm(h.textContent); })
      .filter(function (t, i, a) { return t && t !== here && a.indexOf(t) === i; }).slice(0, 14);
    var txt = norm(KB.ownText(li));
    var box = ownBox(li);
    bm.innerHTML = '<div class="kbc-box"><div class="kbm-t">' + esc(txt.length > 90 ? txt.slice(0, 88) + "…" : txt) + "</div>" +
      (secs.length ? '<div class="kbm-h">move to</div><div class="kbm-row">' + secs.map(function (s, i) {
        return '<button type="button" class="kbm-sec" data-i="' + i + '">' + esc(s.length > 18 ? s.slice(0, 17) + "…" : s) + "</button>";
      }).join("") + "</div>" : "") +
      '<div class="kbm-row kbm-acts">' + (/^🔁/.test(txt) ? '<button type="button" data-a="tick">✔️ log a day</button>' : "") +
      (box ? '<button type="button" data-a="box">' + (box.checked ? "☐ untick" : "☑ tick") + "</button>" : "") +
      '<button type="button" data-a="iedit">✎ edit</button><button type="button" data-a="note">💬 comment</button>' +
      '<button type="button" data-a="del" title="delete now (↶ / ctrl+z brings it back)">🗑</button><button type="button" data-a="edit" title="the whole md file, cursor on this line">✎ full md</button>' +
      (fine() && extEditor() ? '<button type="button" data-a="subl">e editor</button>' : "") +
      '<button type="button" data-a="copy">📋 copy</button><button type="button" data-a="link">🔗 link</button>' +
      '<button type="button" data-a="x">cancel</button></div>' +
      (fine() ? '<div class="kbm-tip">tip: shift + right-click = browser menu</div>'
              : '<div class="kbm-tip">tip: hold + drag a bullet to move it anywhere</div>') + "</div>";
    Array.prototype.forEach.call(bm.querySelectorAll(".kbm-sec"), function (b) {
      b.addEventListener("click", function () {
        var s = secs[+b.dataset.i], back = hold(li); closeMenu(); li.classList.add("kb-moving");
        mutate(li, function (lines, blk) { return intoSection(lines, blk, s, false); }, "-> " + s, back);
      });
    });
    bm.querySelector('[data-a="note"]').addEventListener("click", function () { commentBox(li); });
    bm.querySelector('[data-a="iedit"]').addEventListener("click", function () { closeMenu(); itemEdit(li); });
    bm.querySelector('[data-a="del"]').addEventListener("click", function () { closeMenu(); itemDelete(li); });
    var tb = bm.querySelector('[data-a="tick"]');
    if (tb) tb.addEventListener("click", function () { tickBox(li); });
    bm.querySelector('[data-a="edit"]').addEventListener("click", function () { closeMenu(); open(srcOf(), li); });
    bm.querySelector('[data-a="copy"]').addEventListener("click", function () { closeMenu(); KB.copyText(txt); KB.toast("📋 copied"); });
    // ☑ = same path as a ☐ click · e = external editor at THIS bullet's src line · 🔗 = url that lands on the line
    var bb = bm.querySelector('[data-a="box"]');
    if (bb) bb.addEventListener("click", function () { closeMenu(); box.checked = !box.checked; toggleTask(box); });
    var sb = bm.querySelector('[data-a="subl"]');
    if (sb) sb.addEventListener("click", function () { closeMenu(); sublAt(li); });
    bm.querySelector('[data-a="link"]').addEventListener("click", function () {
      closeMenu(); var u = lineUrl(location.href, txt); KB.copyText(u); KB.toast("🔗 copied · " + (u.split("#")[1] || "page url").slice(0, 40));   // no word -> no fragment
    });
    bm.querySelector('[data-a="x"]').addEventListener("click", closeMenu);
    bm.classList.add("open"); modal(true);
  }
  /* ── 1 bullet = 1 line patch (kbitems via /api/item), any page, any depth ──
     ✎ = its src text in the sheet, Enter saves · 🗑 = gone at once · ↶ pill + ctrl+z = undo
     (journal id kept in localStorage <= 10 min, so it survives the rebuild reload) · the page sends the src
     line, the server hashes it -> line changed meanwhile = 409, nothing written */
  var UNDO_K = "kb_item_undo", UNDO_MS = 600000, undoPill;
  function srcLine(li, then) {
    var p = srcOf();
    api("src?p=" + encodeURIComponent(p)).then(function (j) {
      if (j.__status !== 200) { KB.toast("not saved: " + (j.err || j.__status)); return; }
      var lines = j.text.split("\n"), i = findBullet(lines, li);
      if (i < 0) { KB.toast("can't pin this bullet in the md -> use ✎ full md"); return; }
      then(p, lines[i], whichOf(lines, i), subsOf(lines, i));
    }).catch(function () { KB.toast("server unreachable"); });
  }
  /* twins (`- [ ] tests green` under 2 items): the line's hash names both, so the server refused both (409).
     The tie-break sent along = n-th of cnt same lines + the parent bullet line (= kbitems.parent) · one of a kind -> null */
  function whichOf(lines, i) {
    var nth = 0, cnt = 0, fence = false, up = "", ind = indentOf(lines[i]);
    for (var j = 0; j < lines.length; j++) {
      if (/^\s*(```|~~~)/.test(lines[j])) { fence = !fence; continue; }
      if (fence || lines[j] !== lines[i]) continue;
      if (j === i) nth = cnt;
      cnt++;
    }
    if (cnt < 2) return null;
    for (var k = i - 1; k >= 0; k--) {
      if (/^#{1,6}\s/.test(lines[k])) break;
      if (/^\s*- /.test(lines[k]) && indentOf(lines[k]) < ind) { up = lines[k]; break; }
    }
    return { nth: nth, cnt: cnt, up: up };
  }
  function postItem(body, msg) {
    return api("item", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) {
      if (r.__status !== 200) { KB.toast("not saved: " + (r.err || r.__status), 5000); return r; }
      dset(UNDO_K, body.op === "undo" ? null : { id: r.id, msg: msg, rel: KB.REL, t: Date.now() });
      hidePill();
      KB.toast(msg + (body.op === "undo" ? "" : " · ↶ ctrl+z"), 4000);
      waitRebuild(r.build, function (m) { KB.toast(m, 5000); });
      return r;
    }).catch(function () { KB.toast("server unreachable"); });
  }
  function itemEdit(li) {
    srcLine(li, function (p, line, which) {
      ensureBm();
      var m = line.match(/^(\s*)- (.*)$/), cur = m ? m[2] : line;
      bm.innerHTML = '<div class="kbc-box"><div class="kbm-t">✎ edit this bullet (its md line)</div>' +
        '<textarea class="kbm-c kbm-e" rows="3"></textarea>' +
        '<div class="kbm-row kbm-acts"><button type="button" data-a="ok">✎ save</button><button type="button" data-a="x">cancel</button></div>' +
        '<div class="kbm-tip">Enter = save · Esc = cancel · sub-bullets stay · 1 line (newline -> space)</div></div>';
      var ta = bm.querySelector("textarea"), go = function () {
        var v = ta.value.trim();
        if (!v || v === cur) { closeMenu(); return; }
        closeMenu(); postItem({ p: p, line: line, which: which, op: "edit", text: v }, "✎ saved");
      };
      ta.value = cur;
      bm.querySelector('[data-a="ok"]').addEventListener("click", go);
      bm.querySelector('[data-a="x"]').addEventListener("click", closeMenu);
      ta.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
      bm.classList.add("open"); modal(true); setTimeout(function () { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 30);
    });
  }
  function itemDelete(li) {
    // the delete takes the bullet's whole block -> sub-bullets someone added after this page was built would
    // go unseen · page count < md count -> ask first · the md count rides along (`subs`), so a line landing
    // between this read and the POST = 409 on the server
    srcLine(li, function (p, line, which, n) {
      var seen = li.querySelectorAll("li").length;
      if (n > seen && !window.confirm("⚠ " + (n - seen) + " sub-bullet(s) under this one are not on this page yet (added after it was built).\n\nOK = delete them too (↶ undo brings all back) · Cancel = keep, reload first")) { KB.toast("kept: reload to see the new sub-bullets"); return; }
      var back = hold(li);
      li.classList.add("kb-moving");
      postItem({ p: p, line: line, which: which, op: "delete", subs: n }, "🗑 deleted").then(function (r) { if (!r || r.__status !== 200) back(); });
    });
  }
  /* = kbitems.n_subs: bullets deeper than line i, until the first blank / shallower line */
  function subsOf(lines, i) {
    var n = indentOf(lines[i]), c = 0;
    for (var j = i + 1; j < lines.length && lines[j].trim() && indentOf(lines[j]) > n; j++) if (/^\s*- /.test(lines[j])) c++;
    return c;
  }
  /* whole-file saves (editor · drag · note · last box of an item) get the same undo pill: the server kept the text
     from before the save · undo works only while nobody wrote the file since, else 409 + its reason */
  function undoable(r, msg) { if (r && r.id) dset(UNDO_K, { id: r.id, msg: msg, rel: KB.REL, t: Date.now() }); }
  function lastUndo() {
    var u = dget(UNDO_K);
    return u && u.id && u.rel === KB.REL && Date.now() - (u.t || 0) < UNDO_MS ? u : null;
  }
  function itemUndo() {
    var u = lastUndo();
    if (!u) return false;
    postItem({ op: "undo", id: u.id }, "↶ undone (" + u.msg + ")").then(function (r) { if (r && r.__status && r.__status !== 200) dset(UNDO_K, null); });
    return true;
  }
  function hidePill() { if (undoPill) { undoPill.remove(); undoPill = null; } }
  function showPill() {                            // after the reload: 1 small ↶ button, gone after 20 s
    var u = lastUndo();
    if (!u || !editable()) return;
    undoPill = document.createElement("button");
    undoPill.type = "button"; undoPill.id = "kb-undo-pill"; undoPill.textContent = "↶ undo " + u.msg;
    undoPill.title = "undo your last bullet change (ctrl+z)";
    undoPill.addEventListener("click", function () { itemUndo(); });
    document.body.appendChild(undoPill);
    setTimeout(hidePill, 20000);
  }
  document.addEventListener("keydown", function (e) {             // ctrl+z = undo the last bullet change (same as the map)
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.key || "").toLowerCase() !== "z") return;
    var t = e.target, tag = t && t.tagName;
    if ((tag === "INPUT" && !/^(checkbox|radio|button)$/i.test(t.type || "")) || tag === "TEXTAREA" || (t && t.isContentEditable) || document.documentElement.classList.contains("kb-modal")) return;   // a ticked checkbox keeps focus: not typing
    if (/(^|\/)map\.html$/.test(KB.REL) || !editable()) return;   // the map has its own undo stack
    if (itemUndo()) e.preventDefault();
  });
  KB.apiReady.then(showPill);

  function ownBox(li) {                            // the bullet's own ☐ (not a child's)
    var b = li.querySelector("input[type=checkbox]");
    return b && b.closest("li") === li ? b : null;
  }
  /* pure: page url + bullet text -> url with a text fragment (#:~:text=) = lands on the line ·
     same rule as mkdeck.frag_url (first run of <= 5 word tokens, `-` escaped) */
  function lineUrl(href, text) {
    var toks = String(text || "").split(/\s+/).filter(Boolean), i = 0, words = [], W = /[\p{L}\p{N}_]/u;   // = py \w (ä · ß count)
    while (i < toks.length && !W.test(toks[i])) i++;
    for (var j = i; j < toks.length && words.length < 5 && W.test(toks[j]); j++) words.push(toks[j]);
    var base = String(href).split("#")[0];
    return words.length ? base + "#:~:text=" + encodeURIComponent(words.join(" ")).replace(/-/g, "%2D") : base;
  }
  function sublAt(li) {                            // src line via findBullet · not found -> heading line (KB.subl fallback)
    var p = srcOf();
    api("src?p=" + encodeURIComponent(p)).then(function (j) {
      var i = j.__status === 200 ? findBullet(j.text.split("\n"), li) : -1;
      KB.subl(i >= 0 ? i + 1 : 0);
    }).catch(function () { KB.subl(0); });
  }
  function closeMenu() { if (bm) bm.classList.remove("open"); modal(false); }
  function fine() { return !!(window.matchMedia && matchMedia("(pointer: fine)").matches); }
  document.addEventListener("keydown", function (e) {             // Esc closes it (outside click + Esc)
    if (e.key === "Escape" && bm && bm.classList.contains("open")) { e.preventDefault(); e.stopPropagation(); closeMenu(); }
  }, true);

  /* ── desktop right-click on a bullet -> the same menu ─────
     mouse only (pointer: fine) · shift + right-click = the browser's menu · outside a
     bullet (text · images · links in headings) = browser menu · touch = long-press above */
  function rightClick() {
    var art = KB.article();
    if (!art || !fine()) return;
    art.addEventListener("contextmenu", function (e) {
      if (e.shiftKey || !editable() || document.documentElement.classList.contains("kb-modal")) return;
      if (e.target.closest("input, button, textarea, svg, .kb-sw-t, .kb-tl")) return;
      var li = e.target.closest("li");
      if (li && art.contains(li)) { e.preventDefault(); menu(li); return; }
      if (e.target.closest("img")) return;                          // images = browser menu (save as · copy image)
      var a = e.target.closest("a[href]");
      if (a) { if (!art.contains(a) || a.closest("nav")) return; e.preventDefault(); linkMenu(a); return; }
      var blk = blockOf(e.target, art);
      if (!blk) return;
      e.preventDefault();
      commentBox(blk);
    });
  }
  // 💬 any other block: paragraph · heading · table cell · quote -> straight to the comment box ·
  // widgets (switch · cards · timeline · nav) keep their own clicks · shared by desktop right-click + touch hold
  function blockOf(t, art) {
    var blk = t.closest("p, h1, h2, h3, h4, td, th, blockquote, dd, dt");
    if (!blk || !art.contains(blk) || blk.closest("li, .kb-sw, .kb-c, .kb-tl, nav")) return null;
    return blk;
  }
  /* ── desktop right-click on a link outside a bullet -> link menu ──
     ↗ new tab · 📋 url · e open the TARGET md in the external editor (KB pages only) · 💬 comment on the block it sits in ·
     bullet links keep the bullet menu · shift = browser menu */
  function linkRel(href, root) {                   // pure: abs link url + site root url -> root-rel page ("area/x.html") · "" = outside the KB
    var u, r;
    try { u = new URL(href); r = new URL(root); } catch (x) { return ""; }
    if (u.protocol !== r.protocol || u.host !== r.host || u.pathname.indexOf(r.pathname) !== 0) return "";
    var p = u.pathname.slice(r.pathname.length);
    try { p = decodeURIComponent(p); } catch (x) { return ""; }     // `a%.html` threw after preventDefault: no menu at all
    if (!p || /\/$/.test(p)) p += "index.html";
    return /\.html$/.test(p) ? p : "";
  }
  function linkMenu(a) {
    ensureBm();
    var href = a.href, rel = linkRel(href, new URL(KB.toRoot(""), location.href).href),
        ent = rel && KB.entryFor(rel), blk = blockOf(a, KB.article()), lt = norm(a.textContent) || href,
        shown = href.replace(/^https?:\/\//, "").replace(/^file:\/\/\/?/, "");
    bm.innerHTML = '<div class="kbc-box"><div class="kbm-t">🔗 ' + esc(lt.length > 60 ? lt.slice(0, 58) + "…" : lt) +
      '<div class="kbm-tip">' + esc(shown.length > 80 ? shown.slice(0, 78) + "…" : shown) + "</div></div>" +
      '<div class="kbm-row kbm-acts"><button type="button" data-a="tab">↗ new tab</button><button type="button" data-a="url">📋 copy url</button>' +
      (ent && ent.s && extEditor() ? '<button type="button" data-a="subl">e editor</button>' : "") +
      (blk ? '<button type="button" data-a="note">💬 comment</button>' : "") +
      '<button type="button" data-a="x">cancel</button></div>' +
      '<div class="kbm-tip">tip: shift + right-click = browser menu</div></div>';
    bm.querySelector('[data-a="tab"]').addEventListener("click", function () { closeMenu(); window.open(href, "_blank", "noopener"); });
    bm.querySelector('[data-a="url"]').addEventListener("click", function () { closeMenu(); KB.copyText(href); KB.toast("📋 copied · " + shown.slice(0, 50)); });
    var sb = bm.querySelector('[data-a="subl"]');
    if (sb) sb.addEventListener("click", function () { closeMenu(); KB.subl(0, ent.s); });
    var nb = bm.querySelector('[data-a="note"]');
    if (nb) nb.addEventListener("click", function () { commentBox(blk); });
    bm.querySelector('[data-a="x"]').addEventListener("click", closeMenu);
    bm.classList.add("open"); modal(true);
  }
  KB.apiReady.then(rightClick);

  /* ── touch gestures on the page text ─────────────────────────────────────────
     hold a bullet ~1/2 s -> buzz -> let go = menu · move = drag (drop on a bullet =
     after it, same depth · on a heading = top of that section) · double-tap = ✎ there */
  function gestures() {
    var art = KB.article(), root = document.documentElement;
    if (!art || !window.matchMedia || !matchMedia("(pointer: coarse)").matches) return;
    var lp = null, ghost = null, tgt = null;
    function clearTgt() { if (tgt) tgt.classList.remove("kb-drop"); tgt = null; }
    function end() {
      if (!lp) return;
      clearTimeout(lp.timer); lp.li.classList.remove("kb-arm", "kb-lp");
      root.classList.remove("kb-holding");
      if (ghost) { ghost.remove(); ghost = null; }
      lp = null;
    }
    art.addEventListener("touchstart", function (e) {
      end();
      if (e.touches.length !== 1 || !editable() || root.classList.contains("kb-modal")) return;
      if (e.target.closest("a, input, label, button, summary")) return;   // label = ☐ tap
      var li = e.target.closest("li"), blk = null;
      if (!li || !art.contains(li)) {                                     // hold a paragraph -> 💬
        li = null;
        if (!e.target.closest("img, svg, .kb-sw-t")) blk = blockOf(e.target, art);
      }
      if (!li && !blk) return;
      var t = e.touches[0];
      lp = { li: li || blk, blk: !!blk, x: t.clientX, y: t.clientY, fired: false, drag: false };
      li = lp.li;
      li.classList.add("kb-arm");                  // no native text-select/callout while we wait
      lp.timer = setTimeout(function () {
        if (!lp) return;
        lp.fired = true; li.classList.add("kb-lp"); root.classList.add("kb-holding");
        if (navigator.vibrate) navigator.vibrate(12);
      }, 450);
    }, { passive: true });
    document.addEventListener("touchmove", function (e) {
      if (!lp) return;
      var t = e.touches[0], dx = t.clientX - lp.x, dy = t.clientY - lp.y;
      if (!lp.fired) { if (Math.abs(dx) + Math.abs(dy) > 10) end(); return; }
      if (lp.blk) { if (Math.abs(dx) + Math.abs(dy) > 12) end(); return; }   // a paragraph doesn't drag: move = never mind
      if (e.cancelable) e.preventDefault();        // holding a bullet: the finger moves it, not the page
      if (!lp.drag && Math.abs(dx) + Math.abs(dy) > 12) {
        lp.drag = true;
        ghost = document.createElement("div"); ghost.id = "kb-ghost";
        ghost.textContent = norm(KB.ownText(lp.li)).slice(0, 60);
        document.body.appendChild(ghost);
      }
      if (!lp.drag) return;
      ghost.style.transform = "translate(" + (t.clientX + 14) + "px," + (t.clientY - 18) + "px)";
      if (t.clientY < 70) window.scrollBy(0, -14); else if (t.clientY > window.innerHeight - 70) window.scrollBy(0, 14);
      var el = document.elementFromPoint(t.clientX, t.clientY), d = null;
      if (el && art.contains(el) && !lp.li.contains(el)) d = el.closest("li, h2, h3");
      if (d !== tgt) { clearTgt(); tgt = d; if (d) d.classList.add("kb-drop"); }
    }, { passive: false });
    document.addEventListener("touchend", function (e) {
      if (!lp) return;
      var s = lp, d = tgt; clearTgt();
      if (!s.fired) { end(); return; }
      if (e.cancelable) e.preventDefault();        // no click / edge-tap after a hold
      end();
      if (s.blk) { commentBox(s.li); return; }
      if (!s.drag) { menu(s.li); return; }
      if (!d) return;
      var back = hold(s.li);
      s.li.classList.add("kb-moving");
      if (d.tagName === "LI") {
        var dk = bkey(d);
        mutate(s.li, function (lines, blk) { return afterBullet(lines, blk, dk); }, "moved", back);
        d.after(s.li);                             // optimistic: show it there right away (keys are already snapshotted)
      } else {
        var head = norm(d.textContent);
        mutate(s.li, function (lines, blk) { return intoSection(lines, blk, head, true); }, "-> " + head, back);
      }
    }, { passive: false });
    document.addEventListener("touchcancel", function () { clearTgt(); end(); });
    document.addEventListener("contextmenu", function (e) { if (lp) e.preventDefault(); });
  }

  KB.apiReady.then(gestures);

  /* ── double-tap (touch) / ctrl+double-click (mouse) -> edit the md at that line.
     Plain mouse dblclick = the browser's own word select (+ triple = line) ·
     touch or pen double-tap still edits · mouse: ctrl+dblclick or the ⊕ "edit" button.
     No token yet -> open() asks for it once (then it lives in localStorage). */
  var lastPtr = "mouse";
  document.addEventListener("pointerdown", function (e) { lastPtr = e.pointerType || "mouse"; }, true);
  function dblEdit() {
    var art = KB.article();
    if (!art) return;
    art.addEventListener("dblclick", function (e) {
      var a = KB.api();
      if (lastPtr === "mouse" && !e.ctrlKey) return;     // native select wins
      if (!a || !a.edit || !srcOf() || e.target.closest("a, input, label, button, .bk-tags, .kb-tagbar")) return;
      var el = e.target.closest("li, p, h1, h2, h3, h4, h5, h6, td");
      if (!el || !art.contains(el)) return;
      e.preventDefault();
      try { window.getSelection().removeAllRanges(); } catch (x) {}   // mouse dblclick selects a word -> drop it
      open(srcOf(), el);
    });
  }
  KB.apiReady.then(dblEdit);

  /* ── tag pills (.bk-tags, rendered by the kb_md hook) -> toggle = rewrite the
     note's frontmatter `tags: [a, b]` via src -> save (same mtime lock as the editor). */
  function withTags(text, tags) {                  // pure: md text + tag list -> md text
    var line = tags.length ? "tags: [" + tags.join(", ") + "]" : "";
    var fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
    if (fm) {
      var body = fm[1].split("\n").filter(function (l) { return !/^tags\s*:/.test(l); });
      if (line) body.unshift(line);
      var rest = text.slice(fm[0].length);
      return body.join("\n").trim() ? "---\n" + body.join("\n") + "\n---\n" + rest : rest;
    }
    return line ? "---\n" + line + "\n---\n" + text : text;
  }
  function tagBars() {
    document.querySelectorAll(".bk-tags[data-p]").forEach(function (bar) {
      bar.addEventListener("click", function (e) {
        var b = e.target.closest(".bk-tag"); if (!b) return;
        if (!KB.api() || !KB.api().edit) { KB.toast("tags save via kbserve + edit token"); return; }
        if (!KB.token()) { askToken(function () { b.click(); }); return; }
        var p = bar.dataset.p;
        b.classList.toggle("on"); b.classList.add("busy");
        var tags = Array.prototype.filter.call(bar.querySelectorAll(".bk-tag.on"), function () { return true; })
          .map(function (x) { return x.dataset.t; });
        var undo = function (msg) { b.classList.toggle("on"); b.classList.remove("busy"); KB.toast(msg); };
        api("src?p=" + encodeURIComponent(p)).then(function (j) {
          if (j.__status !== 200) { undo("can't read: " + (j.err || j.__status)); return; }
          var body = { p: p, text: withTags(j.text, tags), mtime: j.mtime };
          return api("save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (s) {
            if (s.__status !== 200) { undo("not saved: " + (s.err || s.__status)); return; }
            b.classList.remove("busy");
            KB.toast((b.classList.contains("on") ? "+ " : "− ") + b.dataset.t + " · saved ✔");
          });
        }).catch(function () { undo("server unreachable"); });
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tagBars); else tagBars();

  /* ── task checkboxes (`- [ ]` -> ☐ in the page) -> click = toggle `[x]` in the src md.
     Same path as ✎: /api/src -> findBullet (text + section) -> /api/save with the mtime lock · kbserve
     + edit token only (static / file:// stay disabled). Conflict-safe: the src must still have the
     mtime this page was built from (idx `m` = stage copy's mtime, s) -> else refuse + rebuild + reload. */
  var TASK = /^(\s*(?:(?:[-*+]|\d+[.)])\s+)+)\[([ xX])\]/;   // + stacked `1. - [ ]`
  function setTask(line, on) {                     // pure: md line -> toggled line · null = not a task line
    var m = line.match(TASK);
    return m ? m[1] + (on ? "[x]" : "[ ]") + line.slice(m[0].length) : null;
  }
  /* all boxes of a `## 👀` item ticked -> the item -> top of `## ✔️` (@MMDD, boxes kept), done at
     tick time · pure: (lines, box line i, "MMDD") -> true if moved (lines mutated) */
  function doneMove(lines, i, mmdd) {
    var hs = heads(lines), h = null;
    hs.forEach(function (x) { if (x.i < i && x.lvl === 2) h = x; });
    if (!h || h.t.indexOf("👀") !== 0) return false;
    var t = i; while (t > h.i && !(BUL.test(lines[t]) && indentOf(lines[t]) === 0)) t--;
    if (t === h.i) return false;
    var e = blockEnd(lines, t), boxes = lines.slice(t + 1, e).filter(function (l) { return TASK.test(l); });
    if (!boxes.length || !boxes.every(function (l) { return /\[[xX]\]/.test(l.match(TASK)[0]); })) return false;
    var blk = lines.splice(t, e - t);
    blk[0] = blk[0].replace(/^- (?:👀\s*)?/, "- @" + mmdd + " ");
    var hs2 = heads(lines), d = hs2.filter(function (x) { return x.lvl === 2 && x.t.indexOf("✔") === 0; })[0];
    if (!d) {
      var ide = hs2.filter(function (x) { return x.lvl === 2 && x.t.indexOf("💭") === 0; })[0];
      var at = ide ? ide.i : lines.length;
      lines.splice(at, 0, "## ✔️", "");
      d = { i: at };
    }
    lines.splice.apply(lines, [d.i + 1, 0].concat(blk));
    return true;
  }
  function mmdd() { var d = new Date(); return ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2); }
  function secsOf(ns) { ns = String(ns || ""); return ns.length > 9 ? ns.slice(0, -9) : "0"; }   // ns string -> epoch s (exact, no float)
  function staleReload(msg) {
    KB.toast(msg + " — reloading…", 6000);
    api("rebuild", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(function (j) {
      if (j.__status === 200) waitRebuild(j.build, function (m) { KB.toast(m.replace("saved ✔ · ", ""), 5000); });
      else location.reload();
    }).catch(function () { location.reload(); });
  }
  /* One md write at a time per page: tick 2 used to read the md while tick 1's save was in flight -> mtime differs
     -> a false "changed on disk" + reload. Each job ends (caught) before the next one reads. */
  var turn = Promise.resolve();
  function inTurn(job) { var r = turn.then(job); turn = r.catch(function () {}); return r; }
  function toggleTask(box) {
    var p = srcOf(), li = box.closest("li"), ent = KB.entryFor(KB.REL), on = box.checked;   // click already flipped it = the wish
    if (!p || !li || !ent) return;
    if (!KB.token()) { askToken(function () { box.checked = on; toggleTask(box); }); box.checked = !on; return; }
    var key = bkey(li);
    box.checked = !on; li.classList.add("kb-ck-busy");
    var done = function (msg) { li.classList.remove("kb-ck-busy"); if (msg) KB.toast(msg); };
    inTurn(function () { return api("src?p=" + encodeURIComponent(p)).then(function (j) {
      if (j.__status === 401) { try { localStorage.removeItem("kb_token"); } catch (e) {} done("token rejected — click again"); return; }
      if (j.__status !== 200) { done("can't read the md: " + (j.err || j.__status)); return; }
      if (secsOf(j.mtime) !== String(ent.m)) { done(); staleReload("⚠ " + p.split("/").pop() + " changed since this page was built"); return; }
      var lines = j.text.split("\n"), i = findBullet(lines, key), nl = i >= 0 ? setTask(lines[i], on) : null;
      if (nl === null) { done("can't pin that checkbox down — opening the editor"); open(p, li); return; }
      if (nl === lines[i]) { done(); staleReload("⚠ already " + (on ? "☑" : "☐") + " in the md"); return; }
      lines[i] = nl;
      var moved = on && /(^|\/)todo_[^/]*\.md$/.test(p) && doneMove(lines, i, mmdd());
      return api("save", { method: "POST", headers: { "Content-Type": "application/json" },
                           body: JSON.stringify({ p: p, text: lines.join("\n"), mtime: j.mtime }) }).then(function (s) {
        if (s.__status === 409) { done(); staleReload("⚠ changed on disk just now"); return; }
        if (s.__status !== 200) { done("not saved: " + (s.err || s.__status)); return; }
        box.checked = on; ent.m = secsOf(s.mtime);          // our own write is not a conflict -> next click still passes
        if (moved) {                                        // page layout changed -> show the rebuilt one
          var top = li.closest("ul") && li.closest("ul").closest("li"); if (top) top.classList.add("kb-moving");
          undoable(s, "☑ item -> ✔️");
          done("☑ all boxes ticked -> item -> ✔️ · rebuilding…");
          waitRebuild(s.build, function (m) { KB.toast(m.replace("saved ✔ · ", ""), 5000); });
          return;
        }
        done((on ? "☑ " : "☐ ") + "saved ✔");
      });
    }).catch(function () { box.checked = !on; done("server unreachable"); }); });
  }
  /* ── 💬 annotate 1 bullet: note = first child of THAT line, never the parent's block end
     (after all siblings it would read as "under all items") -> `<indent+4>- 💬 <note>` */
  function addNote(lines, i, note) {               // pure: lines + bullet line i -> lines with the note (mutates)
    var n = indentOf(lines[i]), at = i + 1;
    while (at < lines.length && lines[at].trim() && !BUL.test(lines[at]) && indentOf(lines[at]) > n) at++;   // wrapped continuation
    lines.splice(at, 0, new Array(n + 5).join(" ") + "- 💬 " + note);
    return lines;
  }
  function noteTask(li, key, note, box) {          // 1 save: box -> `[ ]` (feedback = not good) + note (if any)
    var p = srcOf(), ent = KB.entryFor(KB.REL);
    li.classList.add("kb-ck-busy");
    var done = function (msg) { li.classList.remove("kb-ck-busy"); if (msg) KB.toast(msg); };
    return inTurn(function () { return api("src?p=" + encodeURIComponent(p)).then(function (j) {
      if (j.__status !== 200) { done("can't read the md: " + (j.err || j.__status)); return false; }
      if (secsOf(j.mtime) !== String(ent.m)) { done(); staleReload("⚠ " + p.split("/").pop() + " changed since this page was built (note kept: retype after reload)"); return false; }
      var lines = j.text.split("\n"), i = findBullet(lines, key);
      if (i < 0) { done("can't pin that box down — opening the editor"); open(p, li); return false; }
      var un = box ? setTask(lines[i], false) : null;
      if (un !== null) lines[i] = un;
      if (note) addNote(lines, i, note);
      return api("save", { method: "POST", headers: { "Content-Type": "application/json" },
                           body: JSON.stringify({ p: p, text: lines.join("\n"), mtime: j.mtime }) }).then(function (s) {
        if (s.__status === 409) { done(); staleReload("⚠ changed on disk just now"); return false; }
        if (s.__status !== 200) { done("not saved: " + (s.err || s.__status)); return false; }
        ent.m = secsOf(s.mtime);
        if (box) box.checked = false;
        if (note) {
          var ul = li.querySelector(":scope > ul");   // = the md: first child of THIS li
          if (!ul) { ul = document.createElement("ul"); li.appendChild(ul); }
          var nl = document.createElement("li"); nl.className = "kb-note-new"; nl.textContent = "💬 " + note;
          ul.insertBefore(nl, ul.firstChild);
        }
        done(note ? "💬 saved ✔ (box ☐)" : "☐ saved ✔"); return true;
      });
    }).catch(function () { done("server unreachable — note kept in the field"); return false; }); });
  }
  /* ── box ☐ <-> ☑ + feedback button on the right · like a doc-margin comment / inline review form:
     small grey outline bubble at the row's right edge (touch: always there, no hover) -> field right under THAT
     line -> Enter = box `[ ]` (feedback = open again) + `- 💬 <note>` nested under it ·
     Enter empty / esc / tap outside / tap the bubble again = close, nothing saved (typed draft kept) */
  var fbOpen = null;                                // the one open field (1 at a time)
  function fbOff(li) {
    li.classList.remove("kb-fb"); var f = li.querySelector(":scope > .kb-note-f"); if (f) f.remove();
    if (fbOpen === li) fbOpen = null;
  }
  var TOUCH = !!(window.matchMedia && matchMedia("(hover: none) and (pointer: coarse)").matches);   // touch-only device
  document.addEventListener("pointerdown", function (e) {      // tap outside closes
    if (!fbOpen || e.target.closest(".kb-note-f, .kb-fbb")) return;
    if (TOUCH && e.target.closest("li") === fbOpen) return;     // touch: tap on the 💬 row itself = cycle -> ☐ (rowTap)
    fbOff(fbOpen);
  }, true);
  function noteField(li, box) {
    var old = li.querySelector(":scope > .kb-note-f"); if (old) { fbOff(li); return; }   // bubble again = close
    if (fbOpen) fbOff(fbOpen);
    var key = bkey(li);                             // snapshot before we add nodes to the li
    li.classList.add("kb-fb"); fbOpen = li;
    var f = document.createElement("form"); f.className = "kb-note-f";
    f.innerHTML = '<input type="text" enterkeyhint="send" placeholder="what\'s off? (Enter = add + reopen ☐ · esc = close)" aria-label="feedback">' +
                  '<button type="submit" class="kb-note-go" aria-label="add note"></button>';   // labels via CSS -> li text stays the same
    li.insertBefore(f, li.querySelector(":scope > ul"));   // right under the line (inline-comment spot)
    var inp = f.querySelector("input"), draftK = "kb_draft:note:" + srcOf() + ":" + key.want.slice(0, 40);
    inp.value = dget(draftK) || "";
    inp.addEventListener("input", function () { dset(draftK, inp.value || null); });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fbOff(li); }
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = inp.value.replace(/\s*\n\s*/g, " · ").trim();
      if (!t) { fbOff(li); return; }
      if (!KB.token()) { askToken(function () { f.requestSubmit(); }); return; }
      inp.disabled = true;
      noteTask(li, key, t, box).then(function (ok) { if (ok) { dset(draftK, null); fbOff(li); } else inp.disabled = false; });
    });
    inp.focus();
  }
  function fbButton(li, box) {                      // no text node (icon = CSS mask) -> bkey / findBullet text unchanged
    var b = document.createElement("button"); b.type = "button"; b.className = "kb-fbb";
    b.title = "feedback on this line"; b.setAttribute("aria-label", "feedback on this line");
    b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); noteField(li, box); });
    li.insertBefore(b, li.firstChild);              // float right -> sits at the first line's right edge
  }
  /* ── touch: tap the whole item = 3-way cycle ☐ -> ☑ -> 💬 (field opens, box shows the bubble) -> ☐ ·
     desktop keeps box ☐ <-> ☑ + bubble button · bubble button stays on touch (direct jump to 💬) ·
     row tap waits 300 ms: a 2nd tap = double-tap ✎ (dblEdit) instead · long-press menu unchanged */
  function cycle(li, box) {
    if (li.classList.contains("kb-ck-busy")) return;
    if (li.classList.contains("kb-fb")) { fbOff(li); if (box.checked) { box.checked = false; toggleTask(box); } return; }   // 💬 -> ☐
    if (box.checked) { noteField(li, box); return; }                                                                       // ☑ -> 💬
    box.checked = true; toggleTask(box);                                                                                   // ☐ -> ☑
  }
  function rowTap(li, box) {
    var tapT = null;
    li.addEventListener("click", function (e) {
      if (e.target.closest("li") !== li || e.target.closest("a, input, label, button, textarea, form, summary")) return;
      try { if (String(window.getSelection()).trim()) return; } catch (x) {}   // selecting text is not a tap
      if (tapT) { clearTimeout(tapT); tapT = null; return; }                   // 2nd tap -> dblclick ✎ owns it
      tapT = setTimeout(function () { tapT = null; cycle(li, box); }, 300);
    });
  }
  function taskBoxes() {
    var art = KB.article(), a = KB.api();
    if (!art || !a || !a.edit || !srcOf()) return;
    if (TOUCH) document.documentElement.classList.add("kb-touch");
    Array.prototype.forEach.call(art.querySelectorAll("li.task-list-item input[type=checkbox]"), function (box) {
      box.disabled = false; box.classList.add("kb-ck");
      var li = box.closest("li");
      box.title = TOUCH ?"tap the item: ☐ -> ☑ -> 💬 -> ☐" : "tap: ☐ <-> ☑ · feedback = the bubble on the right";
      box.addEventListener("click", function (e) {
        if (!TOUCH || !li) { toggleTask(box); return; }
        e.preventDefault(); e.stopPropagation();                          // browser reverts its flip after this handler
        setTimeout(function () { cycle(li, box); }, 0);                   // -> read the real state then
      });
      if (li) { fbButton(li, box); if (TOUCH) rowTap(li, box); }
    });
  }
  KB.apiReady.then(taskBoxes);


  /* ── 🔁 1-tap habit tick on deck / dash:
     `  - ✔️ MMDD` under the habit's `- 🔁 **key**` line, same-month days share 1 line · read fresh -> patch ->
     save with mtime lock (409 -> 1 retry) · append-only, so no page-age check needed */
  function habitTick(lines, key, mmdd) {           // pure -> "dup" | "nokey" | lines (mutated)
    var hl = -1, re = new RegExp("^\\s*- 🔁 \\*\\*" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\*\\*");
    for (var k = 0; k < lines.length; k++) if (re.test(lines[k])) { hl = k; break; }
    if (hl < 0) return "nokey";
    var i = hl + 1, last = -1;
    while (i < lines.length && /^[ \t]/.test(lines[i]) && lines[i].trim()) {
      if (/^\s+- ✔️/.test(lines[i])) { if (lines[i].indexOf(mmdd) >= 0) return "dup"; last = i; }
      i++;
    }
    var days = last >= 0 ? lines[last].match(/\b\d{4}\b/g) : null;
    if (days && days[days.length - 1].slice(0, 2) === mmdd.slice(0, 2)) lines[last] = lines[last].replace(/\s+$/, "") + " " + mmdd;
    else lines.splice(last >= 0 ? last + 1 : i, 0, "  - ✔️ " + mmdd);
    return lines;
  }
  function habitButtons() {
    var art = KB.article(), a = KB.api();
    if (!art || !a || !a.edit) return;
    var here = decodeURIComponent(location.pathname), root = here.slice(0, here.length - KB.REL.length);   // site root (any prefix)
    Array.prototype.forEach.call(art.querySelectorAll("li"), function (li) {
      var st = li.querySelector("strong"), link = li.querySelector('a[href$=".html"]');
      if (!st || !link || KB.ownText(li).trim().indexOf("🔁") !== 0) return;
      var u = decodeURIComponent(new URL(link.getAttribute("href"), location.href).pathname).slice(root.length);
      var ent = KB.entryFor(u), key = st.textContent.trim();
      if (!ent || !ent.s) return;
      var b = document.createElement("button"); b.type = "button"; b.className = "kb-htick";
      b.textContent = "✔ today"; b.title = "log today for 🔁 " + key;
      b.addEventListener("click", function () {
        if (!KB.token()) { askToken(function () { b.click(); }); return; }
        b.disabled = true;
        (function attempt(retry) {
          api("src?p=" + encodeURIComponent(ent.s)).then(function (j) {
            if (j.__status !== 200) { b.disabled = false; KB.toast("can't read " + ent.s + ": " + (j.err || j.__status)); return; }
            var out = habitTick(j.text.split("\n"), key, mmdd());
            if (out === "dup") { b.textContent = "✔ done"; KB.toast("🔁 " + key + " already logged today"); return; }
            if (out === "nokey") { b.disabled = false; KB.toast("no 🔁 " + key + " line in " + ent.s); return; }
            api("save", { method: "POST", headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ p: ent.s, text: out.join("\n"), mtime: j.mtime }) }).then(function (s) {
              if (s.__status === 409 && retry) { attempt(false); return; }
              if (s.__status !== 200) { b.disabled = false; KB.toast("not saved: " + (s.err || s.__status)); return; }
              b.textContent = "✔ done"; KB.toast("🔁 " + key + " ✔ " + mmdd() + " -> " + ent.s.split("/").pop());
            });
          }).catch(function () { b.disabled = false; KB.toast("server unreachable"); });
        })(true);
      });
      li.appendChild(b);
    });
  }
  KB.apiReady.then(function () { if (/(^|\/)(deck|dash)\.html$/.test(KB.REL)) habitButtons(); });

  /* ⟳ rebuild the tree (sidebar button + dial) -> kbserve's builder -> page reloads when done */
  function rebuild() {
    api("rebuild", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(function (j) {
      if (j.__status !== 200) { KB.toast("rebuild: " + (j.err || j.__status)); return; }
      KB.toast("⟳ rebuilding… (~50s, page reloads)", 6000);
      waitRebuild(j.build, function (m) { KB.toast(m.replace("saved ✔ · ", ""), 5000); });
    }).catch(function () { KB.toast("server unreachable"); });
  }

  window.KBEdit = { open: open, capture: capture, menu: menu, rebuild: rebuild, _mdKeys: mdKeys, _lineOf: lineOf, _withTags: withTags,
                    _tools: { bullet: toggleBullet, check: toggleCheck, head: cycleHead, wrap: wrapSel, move: moveLines, n: TOOLS.length },
                    _md: { findBullet: findBullet, cut: cut, intoSection: intoSection, afterBullet: afterBullet, plain: plain,
                           commentAt: commentAt, blockLine: blockLine, tickAt: tickAt },
                    _task: { set: setTask, secs: secsOf, toggle: toggleTask, note: addNote, done: doneMove },
                    _habitTick: habitTick, _lineUrl: lineUrl, _linkRel: linkRel,
                    _item: { edit: itemEdit, del: itemDelete, undo: itemUndo, last: lastUndo },
                    _which: whichOf, _subs: subsOf, _hold: hold, _diskDiff: diskDiff, _save: save, _sendCapture: sendCapture, _mutate: mutate };
})();

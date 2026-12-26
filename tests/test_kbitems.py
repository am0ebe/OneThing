#!/usr/bin/env python3
"""test_kbitems.py — the work view's write path, on a throwaway todo tree.

Why: these writes change your todo files from a web page · a wrong splice = lost work.
What: pure ops (edit · note · move · delete · undo, each undo = byte-identical file) · the 2-writer cases
    (another editor rewrote the item -> 409 · edited another line -> both survive · file changed mid-write -> re-read)
    · http: token gate · todo files only · path firewall · journal on disk. Touches nothing outside its tmp dir.
  python3 tests/test_kbitems.py
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="kbitems-test-"))
(TMP / "onething.toml").write_text('owner = "🙋"\nothers = ["🤖", "👤"]\n[areas]\nhome = "🏠"\n[projects]\ngarden = "🌱"\n')
os.environ.update(ONETHING_CONFIG=str(TMP / "onething.toml"), ONETHING_ROOT=str(TMP / "root"), ONETHING_WORK=str(TMP / "work"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "bin"))
import kbitems as K  # noqa: E402
import kbserve  # noqa: E402
import tags  # noqa: E402

PASS = FAIL = 0
TODAY = "9901"                      # a fake month-day stamp, easy to spot


def check(cond, msg):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ✔ {msg}")
    else:
        FAIL += 1
        print(f"  ✗ FAIL {msg}")


TODO = """▶ resume -> notes.md

## 🏔️

## ⏳
- 🤖 **alpha** doing one
    - sub a1
    - [ ] 🙋 look at it
- 🙋🧪 beta device test

## 👀
- gamma built
    - [x] 🤖 test green
    - [ ] 🙋 looks right

## 🔵
- delta backlog
- epsilon backlog
  wrapped line of epsilon

```
- not an item (code fence)
## 🔵 not a heading
```

## ✔️
- @9902 old done
"""


def L(s=TODO):
    return s.split("\n")


def raises(fn, exc):
    try:
        fn()
    except exc as e:
        return str(e) or True
    return False


def req(base, path, data=None, token="s3cret", method=None):
    h = {"Content-Type": "application/json"}
    if token is not None:
        h["X-KB-Token"] = token
    r = urllib.request.Request(base + path, data=json.dumps(data).encode() if data is not None else None, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=5) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def main():
    print("[parse]")
    lines = L()
    its = K.items(lines)
    first = [lines[i] for i, _, _ in its]
    check(len(its) == 6 and "- not an item (code fence)" not in first, f"6 top-level items, the code fence is skipped ({len(its)})")
    check([s for _, _, s in its] == ["⏳", "⏳", "👀", "🔵", "🔵", "✔️"], "each item knows its section (`## ` in a fence is no heading)")
    i, j, sec = K.find(lines, K.key("- 🤖 **alpha** doing one"))
    check(lines[i:j] == ["- 🤖 **alpha** doing one", "    - sub a1", "    - [ ] 🙋 look at it"] and sec == "⏳", "find: block = item + its indented lines")
    i, j, _ = K.find(lines, K.key("- epsilon backlog"))
    check(j - i == 2, "a wrapped continuation line belongs to the block")
    check(raises(lambda: K.find(lines, "0000000000"), K.Miss), "unknown key -> Miss (409)")
    check(raises(lambda: K.find(L(TODO + "- delta backlog\n"), K.key("- delta backlog")), K.Miss), "the same line twice -> Miss, never a guess")
    check(K.ORDER == list(tags.TODO_SECTIONS), "section order = tags.TODO_SECTIONS")
    v = K.view(lines, K.key("- gamma built"))
    check(v["sec"] == "👀" and len(v["sub"]) == 2 and v["text"] == "gamma built", "view: text · section · subs")

    def ap(op, line, src=None, **d):
        return K.apply(L(src) if src else L(), op, K.key(line), d, TODAY)

    print("\n[nested bullets · any md]")
    DOC = "# notes\n\nsome text\n\n- top a\n    - kid one\n        - grandkid\n    - kid two\n- top b\n\n```\n    - fenced kid\n```\n"
    dl = L(DOC)
    check(len(K.bullets(dl)) == 5 and len(K.items(dl)) == 2, "bullets = any depth (5) · items = top-level only (2) · fence skipped")
    i, j, _ = K.find(dl, K.key("    - kid one"))
    check(dl[i:j] == ["    - kid one", "        - grandkid"], "nested block = deeper lines only (sibling `kid two` not in it)")
    out, rec, nk = ap("edit", "    - kid one", DOC, text="kid 1")
    check(out[5] == "    - kid 1" and out[6] == "        - grandkid" and nk == K.key("    - kid 1"), "edit keeps indent + subs · new key = indented line")
    check(K.undo(out, rec) == dl, "undo nested edit = byte-identical")
    out, rec, _ = ap("note", "    - kid one", DOC, text="why?")
    check(out[7] == f"        - 💬 @{TODAY} why?" and out[8] == "    - kid two", "note = 4 deeper, after the kid's own subs")
    check(K.undo(out, rec) == dl, "undo nested note")
    out, rec, nk = ap("delete", "    - kid one", DOC)
    check("    - kid one" not in out and "        - grandkid" not in out and out[5] == "    - kid two" and nk is None,
          "delete nested = it + its subs, sibling stays")
    check(K.undo(out, rec) == dl, "undo nested delete -> back under the line above")
    # the page showed 0 subs under `kid one`, the file has 1 now (someone added it) -> refuse
    kid = dl.index("    - kid one")
    check(K.n_subs(dl, kid) == 1 and K.n_subs(dl, dl.index("- top a")) == 3, "n_subs = bullets in the block, any depth")
    check(raises(lambda: ap("delete", "    - kid one", DOC, subs=0), K.Miss), "delete with a stale sub count (page saw 0, file has 1) -> Miss, nothing deleted")
    late = dl[:kid + 2] + ["        - 💬 note added meanwhile: keep this"] + dl[kid + 2:]
    check(raises(lambda: K.apply(late, "delete", K.key("    - kid one"), {"subs": 1}, TODAY), K.Miss), "a sub-bullet added after the page read -> Miss")
    o3, r3, _ = K.apply(late, "delete", K.key("    - kid one"), {"subs": 2}, TODAY)
    check(len(r3["rem"]) == 3 and K.undo(o3, r3) == late, "count matches -> deletes the block · undo = byte-identical")
    check(ap("delete", "    - kid one", DOC, subs=5)[0] == out, "fewer subs than the page saw -> still deletes (nothing unseen is lost)")
    for bad in (True, -1, "1", 1.0, None):
        check(K.apply(dl, "delete", K.key("    - kid one"), {"subs": bad}, TODAY)[0] == out, f"subs = {bad!r} (not a count) -> ignored")
    out2, _, _ = K.apply(out, "edit", K.key("    - kid two"), {"text": "kid 2"}, TODAY)
    check(K.undo(out2, rec) == L(DOC.replace("    - kid two", "    - kid 2")), "undo nested delete after a sibling edit = still lands right")
    check(raises(lambda: ap("move", "    - kid one", DOC, to="✔️"), ValueError), "move a nested bullet -> refused (top-level todo items only)")
    out, rec, _ = ap("edit", "- top b", DOC, text="top B")
    check(out[8] == "- top B" and K.undo(out, rec) == dl, "top-level bullet in a non-todo md: edit + undo")
    out, rec, _ = ap("delete", "- top a", DOC)
    check(out[4] == "- top b" and K.undo(out, rec) == dl, "top-level delete in a doc without sections -> undo = same spot")
    box = "## 👀\n- item\n    - [ ] 🙋 look\n        - [ ] deeper box\n"
    out, rec, _ = ap("tick", "    - [ ] 🙋 look", box, sub="        - [ ] deeper box", on=True)
    check(out[3] == "        - [x] deeper box", "tick a box under a nested bullet")

    print("\n[edit]")
    out, rec, nk = ap("edit", "- delta backlog", text="delta **new** text\nsecond line")
    check("- delta **new** text second line" in out and "- delta backlog" not in out, "edit swaps the 1 line (newline -> space)")
    check(len(out) == len(lines) and nk == K.key("- delta **new** text second line"), "no line added · reply carries the new key")
    check(K.undo(out, rec) == lines, "undo edit = the file as it was")
    check(raises(lambda: ap("edit", "- delta backlog", text="  \n "), ValueError), "empty text -> refused")
    check(raises(lambda: ap("edit", "- delta backlog", text="delta backlog"), ValueError), "unchanged text -> refused (no empty write)")
    out, rec, _ = ap("edit", "- 🤖 **alpha** doing one", text="alpha 2")
    check(out[out.index("- alpha 2") + 1] == "    - sub a1", "edit keeps the sub-lines under the item")

    print("\n[note = your answer]")
    out, rec, nk = ap("note", "- 🤖 **alpha** doing one", text="no, do B first")
    at = out.index(f"    - 💬 @{TODAY} no, do B first")
    check(out[at - 1] == "    - [ ] 🙋 look at it" and out[at + 1] == "- 🙋🧪 beta device test", "note = last sub-line of that item (`- 💬 @<date>`)")
    check(nk == K.key("- 🤖 **alpha** doing one"), "the item's key stays (its line did not change)")
    check(K.undo(out, rec) == lines, "undo note = the file as it was")
    out2, rec2, _ = K.apply(out, "note", K.key("- 🤖 **alpha** doing one"), {"text": "2nd"}, TODAY)
    check(out2.index(f"    - 💬 @{TODAY} 2nd") == at + 1, "a 2nd note lands under the 1st (a thread reads top to bottom)")
    out, rec, _ = ap("note", "- delta backlog", text="hi")
    check(out[out.index("- delta backlog") + 1] == f"    - 💬 @{TODAY} hi", "note on an item without subs")

    print("\n[tick a box]")
    out, rec, nk = ap("tick", "- gamma built", sub="    - [ ] 🙋 looks right", on=True)
    check("    - [x] 🙋 looks right" in out and nk == K.key("- gamma built") and K.undo(out, rec) == lines, "tick -> `[x]` on that box only · undo exact")
    out, rec, _ = ap("tick", "- gamma built", sub="    - [x] 🤖 test green", on=False)
    check("    - [ ] 🤖 test green" in out, "untick -> `[ ]`")
    check(raises(lambda: ap("tick", "- gamma built", sub="    - [ ] 🙋 look at it", on=True), K.Miss), "a box of another item -> Miss")
    check(raises(lambda: ap("tick", "- 🤖 **alpha** doing one", sub="    - sub a1", on=True), K.Miss), "a sub-line that is no box -> Miss")
    check(raises(lambda: ap("tick", "- gamma built", sub="    - [x] 🤖 test green", on=True), ValueError), "already ticked -> refused")

    print("\n[move]")
    out, rec, nk = ap("move", "- gamma built", to="✔️")
    d = out.index("## ✔️")
    check(out[d + 1] == f"- @{TODAY} gamma built" and out[d + 2] == "    - [x] 🤖 test green" and out[d + 4] == "- @9902 old done",
          "👀 -> ✔️: on top of done, date stamp, block intact (= todo_tidy)")
    check("- gamma built" not in out and len(out) == len(lines) and nk == K.key(f"- @{TODAY} gamma built"), "gone from 👀 · no line lost · new key")
    check(K.undo(out, rec) == lines, "undo move -> back in 👀, byte-identical")
    out, rec, _ = ap("move", "- delta backlog", to="⏳")
    w = out.index("## ⏳")
    check(out[w + 5] == "- delta backlog" and out[w + 4] == "- 🙋🧪 beta device test", "🔵 -> ⏳: after the last item of the target")
    check(K.undo(out, rec) == lines, "undo -> delta is the 1st 🔵 item again (not the last)")
    out, rec, _ = ap("move", "- epsilon backlog", to="👀")
    check(out[out.index("- epsilon backlog") + 1] == "  wrapped line of epsilon" and K.undo(out, rec) == lines, "the wrapped line moves along · undo exact")
    out, rec, _ = ap("move", "- 🙋🧪 beta device test", to="🏔️")
    check(out[out.index("## 🏔️") + 1] == "- 🙋🧪 beta device test" and K.undo(out, rec) == lines, "into an empty section = right under its heading · undo exact")
    check(raises(lambda: ap("move", "- delta backlog", to="🔵"), ValueError), "move to its own section -> refused")
    check(raises(lambda: ap("move", "- delta backlog", to="🚀"), ValueError), "unknown section -> refused")
    out, rec, _ = ap("move", "- delta backlog", to="💭")
    check(out[-3:] == ["## 💭", "- delta backlog", ""], f"missing `## 💭` is made at the end, file still ends with a newline ({out[-4:]})")
    out, rec, _ = ap("move", "- a", src="## ⏳\n- a\n\n## ✔️\n- z\n", to="👀")
    check(out == ["## ⏳", "", "## 👀", "- a", "", "## ✔️", "- z", ""], f"missing `## 👀` is made in the canonical order, before ✔️ ({out})")
    out, rec, _ = ap("move", "- 👀 a", src="## ⏳\n- 👀 a\n", to="✔")
    check(f"- @{TODAY} a" in out, "a legacy lead 👀 is dropped on the way to ✔️ (= todo_tidy)")

    print("\n[delete]")
    out, rec, nk = ap("delete", "- 🤖 **alpha** doing one")
    check(nk is None and len(out) == len(lines) - 3 and "    - sub a1" not in out, "delete takes the whole block")
    check(rec["rem"] == lines[5:8], "the journal record holds every deleted line")
    check(K.undo(out, rec) == lines, "undo delete = the file as it was (1st item of ⏳ again)")
    out, rec, _ = ap("delete", "- 🙋🧪 beta device test")
    check(K.undo(out, rec) == lines, "undo delete of a later item -> after its old neighbour")

    print("\n[undo = the exact spot]")
    doc = ("# t\n- top a\n\ntext\n\n- top b\n\n## 2026 jan\n- a1\n\n### sub\n- a2\n\npara\n\n- a3\n- a4\n\n\n- a5\n## 2026 feb\n\n- b1\n    - kid\n\ntext\n- b2\n"
           "```\n- a1\n```\n- b3").split("\n")
    wrong = [doc[i] for i, _, _ in K.bullets(doc) if (lambda o, r: K.undo(o, r))(*K.delete(doc, i)) != doc]
    check(not wrong, f"paragraphs and sub-headings between bullets · two headings with the same first word · last line: every delete + undo is byte-identical ({wrong})")
    i = doc.index("- a3")
    out, rec = K.delete(doc, i)
    late = ["# t", "other line", "other line 2"] + out[1:]
    check(K.undo(late, rec) == ["# t", "other line", "other line 2"] + doc[1:], "lines added above since -> still between its old neighbours")
    out2 = [x for x in out if x != "- a4"]
    check(K.undo(out2, rec).count("- a3") == 1 and sorted(K.undo(out2, rec)) == sorted([*out2, "- a3"]), "the line below it is gone -> fallback, nothing lost or doubled")
    old = {**rec, "anchor": {k: rec["anchor"][k] for k in ("sec", "prev")}}
    check(sorted(K.undo(out, old)) == sorted(doc), "a journal record from before this field still undoes")
    two = "## ⏳\n- a\n\n## 👀\n- b\n".split("\n")
    out, rec = K.move(two, 1, "✔️", TODAY)
    check("## ✔️" in out and K.undo(out, rec) == two, "the move made `## ✔️` -> undo takes the empty section out again")
    n = out.index(f"- @{TODAY} a")
    fill = out[:n + 1] + ["- filled since"] + out[n + 1:]
    check("## ✔️" in K.undo(fill, rec) and "- filled since" in K.undo(fill, rec), "... but not once somebody filled it")

    print("\n[2 writers]")
    other = TODO.replace("- delta backlog", "- delta backlog (rewritten elsewhere)")
    check(raises(lambda: ap("edit", "- delta backlog", src=other, text="mine"), K.Miss), "item rewritten elsewhere -> my edit of the old text = Miss, nothing written")
    other2 = TODO.replace("- @9902 old done", "- @9902 old done\n- @9903 added elsewhere").replace("    - sub a1", "    - sub a1 (other)")
    out, rec, _ = ap("edit", "- delta backlog", src=other2, text="mine")
    check("- mine" in out and "- @9903 added elsewhere" in out and "    - sub a1 (other)" in out, "other lines changed elsewhere -> both edits are in the file")
    out, rec, _ = ap("move", "- gamma built", to="✔️")
    later = [x.replace("- delta backlog", "- delta backlog + other") for x in out] + ["- other tail"]
    back = K.undo(later, rec)
    check("- gamma built" in back and "- delta backlog + other" in back and "- other tail" in back, "undo after an edit elsewhere keeps those lines")
    touched = [x.replace(f"- @{TODAY} gamma built", f"- @{TODAY} gamma built ✔ other") for x in out]
    check(raises(lambda: K.undo(touched, rec), K.Miss), "undo when the moved text was changed since -> Miss (no blind restore)")
    out, rec, _ = ap("delete", "- gamma built")
    nosec = [x for x in out if x != "## 👀"]
    check(raises(lambda: K.undo(nosec, rec), K.Miss), "undo delete when its section is gone -> Miss")

    print("\n[twins: the very same line under 2 items]")
    TW = "## 👀\n- item a\n    - [ ] tests green\n- item b\n    - [ ] tests green\n    - [ ] tests green\n"
    tl, tk = L(TW), K.key("    - [ ] tests green")
    check(raises(lambda: K.find(tl, tk), K.Miss), "no tie-break -> Miss (never a guess)")
    check(K.parent(tl, 2) == "- item a" and K.parent(tl, 5) == "- item b" and K.parent(tl, 1) == "", "parent = the bullet it hangs under · top = ''")
    check(K.find(tl, tk, {"nth": 1, "cnt": 3, "up": "- item b"})[0] == 4, "n-th of cnt + parent -> the right twin")
    out, rec, _ = K.apply(tl, "edit", tk, {"text": "[x] tests green", "which": {"nth": 0, "cnt": 3, "up": "- item a"}}, "1223")
    check(out[2] == "    - [x] tests green" and out[4] == tl[4] and out[5] == tl[5] and K.undo(out, rec) == tl, "edit one twin: the other 2 untouched · undo = same")
    out, rec, _ = K.apply(tl, "delete", tk, {"which": {"nth": 2, "cnt": 3, "up": "- item b"}}, "1223")
    check(out == tl[:5] + tl[6:], "delete the 3rd twin only")
    for bad, y in (({"nth": 1, "cnt": 2, "up": "- item b"}, "count changed since the page read it"),
                   ({"nth": 1, "cnt": 3, "up": "- item a"}, "parent is not the one the page saw"),
                   ({"nth": 3, "cnt": 3, "up": "- item b"}, "nth out of range"), ({"nth": -1, "cnt": 3, "up": "- item b"}, "negative nth"),
                   ({"nth": "1", "cnt": 3, "up": "- item b"}, "nth not a number"), ({"nth": True, "cnt": 3, "up": "- item a"}, "nth = bool"),
                   ({"nth": 1, "cnt": 3}, "no parent sent"), ({}, "empty hint")):
        check(raises(lambda: K.find(tl, tk, bad), K.Miss), f"twin hint refused: {y}")
    check(raises(lambda: K.apply(tl, "edit", tk, {"text": "x", "which": "0"}, "1223"), K.Miss), "which is not a dict -> Miss, no crash")

    print("\n[http · /api/item]")
    root, site = TMP / "root", TMP / "site"
    (root / "pr" / "garden").mkdir(parents=True)
    site.mkdir()
    f = root / "pr" / "garden" / "todo_garden.md"
    f.write_text(TODO)
    (root / "pr" / "garden" / "notes.md").write_text("- a note item\n")
    tokf = TMP / "tok"
    tokf.write_text("s3cret\n")
    app = kbserve.App(site, root, tokf, None)
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    srv = ThreadingHTTPServer(("127.0.0.1", port), kbserve.make_handler(app))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base, P = f"http://127.0.0.1:{port}", "pr/garden/todo_garden.md"
    kd = K.key("- delta backlog")
    try:
        st, _ = req(base, "/api/item", {"p": P, "k": kd, "op": "delete"}, token=None)
        check(st == 401 and f.read_text() == TODO, "no token -> 401, file untouched")
        st, _ = req(base, f"/api/item?p={P}&k={kd}", token="wrong")
        check(st == 401, "GET with a wrong token -> 401")
        NP = "pr/garden/notes.md"
        st, j = req(base, "/api/item", {"p": NP, "k": K.key("- a note item"), "op": "move", "to": "✔️"})
        check(st == 404 and (root / NP).read_text() == "- a note item\n", "move on a non-todo md -> 404, untouched")
        st, j = req(base, f"/api/item?p={NP}&k={K.key('- a note item')}")
        check(st == 200 and j["text"] == "a note item", "GET on any md")
        st, j = req(base, "/api/item", {"p": NP, "k": K.key("- a note item"), "op": "edit", "text": "a note edited"})
        check(st == 200 and (root / NP).read_text() == "- a note edited\n", "edit on any md -> 200")
        st, j = req(base, "/api/item", {"op": "undo", "id": j["id"]})
        check(st == 200 and (root / NP).read_text() == "- a note item\n", "undo on any md -> byte-identical")
        st, j2 = req(base, "/api/item", {"op": "undo", "id": j.get("id", "")})
        check(j.get("id") and st == 409 and (root / NP).read_text() == "- a note item\n", f"undo of an undo -> 409, file untouched (was a silent 200) ({st})")
        st, j = req(base, "/api/item", {"p": "pr/garden/x.txt", "k": kd, "op": "edit", "text": "x"})
        check(st == 404, "not an md -> 404")
        DP = "pr/garden/doc.md"
        DOC0 = "# doc\n- top\n    - kid\n        - [ ] box\n    - kid 2\n"
        (root / DP).write_text(DOC0)
        kk = K.key("    - kid")
        st, j = req(base, f"/api/item?p={DP}&k={kk}")
        check(st == 200 and j["sub"] == ["        - [ ] box"] and j["n"] == 3 and j["text"] == "kid", "GET nested bullet over http: text without indent + `- ` · its subs only")
        ids = []
        for op, d in (("edit", {"text": "kid E"}), ("note", {"text": "hm"}), ("tick", {"sub": "        - [ ] box", "on": True})):
            st, j = req(base, "/api/item", dict({"p": DP, "k": kk, "op": op}, **d))
            ids.append(j.get("id"))
            kk = j.get("k") or kk
            check(st == 200, f"nested {op} over http -> 200")
        t = (root / DP).read_text()
        check("    - kid E\n        - [x] box\n        - 💬 @" in t and "    - kid 2\n" in t, "nested edit + tick + note landed under the kid, sibling intact")
        st, j = req(base, "/api/item", {"p": DP, "k": kk, "op": "delete", "subs": 1})
        check(st == 409 and "sub-bullet" in j.get("err", "") and (root / DP).read_text() == t,
              f"delete over http with a stale sub count (page saw 1, file has 2) -> 409, file untouched ({st})")
        st, j = req(base, "/api/item", {"p": DP, "k": kk, "op": "delete", "subs": 2})
        ids.append(j.get("id"))
        check(st == 200 and (root / DP).read_text() == "# doc\n- top\n    - kid 2\n", "nested delete over http = kid + its subs")
        for rid in reversed(ids):
            st, _ = req(base, "/api/item", {"op": "undo", "id": rid})
        check(st == 200 and (root / DP).read_text() == DOC0, "undo all 4 (newest first) -> byte-identical")
        st, j = req(base, "/api/item", {"p": DP, "line": "    - kid 2", "op": "edit", "text": "kid two"})
        check(st == 200 and "    - kid two\n" in (root / DP).read_text() and j["k"] == K.key("    - kid two"), "`line` instead of `k` (the page has no sha1 on http)")
        st, j2 = req(base, "/api/item", {"p": DP, "line": "    - kid 2", "op": "edit", "text": "again"})
        check(st == 409, "stale `line` -> 409")
        req(base, "/api/item", {"op": "undo", "id": j["id"]})
        st, j = req(base, "/api/item", {"p": "../../etc/todo_x.md", "k": kd, "op": "delete"})
        check(st == 404, "path outside the root -> 404")
        st, j = req(base, f"/api/item?p={P}&k={K.key('- gamma built')}")
        check(st == 200 and j["sec"] == "👀" and len(j["sub"]) == 2, "GET = the item fresh from the md, with its boxes")
        st, j = req(base, "/api/item", {"p": P, "k": kd, "op": "edit", "text": "delta edited"})
        check(st == 200 and "- delta edited\n" in f.read_text() and j["k"] == K.key("- delta edited") and j["item"]["sec"] == "🔵",
              "edit -> 200, md changed, reply = new key + the item")
        check(f.read_text().endswith("- @9902 old done\n") and f.read_text().count("\n") == TODO.count("\n"), "file keeps its final newline, no line added")
        e1 = j["id"]
        st, j = req(base, "/api/item", {"p": P, "k": kd, "op": "edit", "text": "stale page edit"})
        check(st == 409 and "stale page edit" not in f.read_text(), "the old key again (stale page) -> 409, nothing written")
        st, j = req(base, "/api/item", {"p": P, "k": K.key("- delta edited"), "op": "move", "to": "✔️"})
        check(st == 200 and j["item"]["sec"] == "✔️" and j["item"]["line"].startswith("- @"), "move -> ✔️ over http")
        m1 = j["id"]
        st, j = req(base, "/api/item", {"op": "undo", "id": e1})
        check(st == 409 and "can't undo" in j["err"], "undo the edit while the item has moved on (stamped) -> 409 with a reason")
        st, j = req(base, "/api/item", {"op": "undo", "id": m1})
        check(st == 200 and j["item"]["sec"] == "🔵" and j["k"] == K.key("- delta edited"), "undo the move -> back in 🔵")
        st, j = req(base, "/api/item", {"op": "undo", "id": m1})
        check(st == 409 and j["err"] == "already undone", "undo twice -> 409")
        st, j = req(base, "/api/item", {"op": "undo", "id": e1})
        check(st == 200 and f.read_text() == TODO, "then undo the edit -> the file is byte-identical to the start")
        st, j = req(base, "/api/item", {"p": P, "k": K.key("- gamma built"), "op": "note", "text": "ship it"})
        check(st == 200 and "    - [ ] 🙋 looks right\n    - 💬 @" in f.read_text() and len(j["item"]["sub"]) == 3, "note over http -> under the item's boxes")
        st, j = req(base, "/api/item", {"p": P, "k": K.key("- 🙋🧪 beta device test"), "op": "delete"})
        check(st == 200 and "beta device" not in f.read_text() and j["k"] is None, "delete over http")
        jf = TMP / "kbserve_ops.jsonl"
        jr = [json.loads(x) for x in jf.read_text().splitlines()]
        check(any(r["op"] == "delete" and r["rem"] == ["- 🙋🧪 beta device test"] for r in jr) and len(jr) == 18,
              f"journal on disk: every write, the deleted text included ({len(jr)})")
        check(oct(jf.stat().st_mode & 0o777) == "0o600", "journal = 0600")
        st, j2 = req(base, "/api/item", {"op": "undo", "id": j["id"]})
        check(st == 200 and "- 🙋🧪 beta device test\n\n## 👀" in f.read_text(), "undo delete over http -> back at its old spot")
        st, j = req(base, "/api/item", {"p": P, "k": kd, "op": "boom"})
        check(st == 400, "unknown op -> 400")
        st, j = req(base, "/api/item", {"op": "undo", "id": "nope"})
        check(st == 404, "undo of an unknown id -> 404")

        # the file changes between our read and our write -> the patch is redone on the new text
        real, n = K.apply, [0]

        def racing(lines, op, k, d, today):
            if not n[0]:
                n[0] = 1
                f.write_text(f.read_text() + "- someone wrote this meanwhile\n")
            return real(lines, op, k, d, today)
        K.apply = racing
        try:
            st, j = req(base, "/api/item", {"p": P, "k": kd, "op": "edit", "text": "delta raced"})
        finally:
            K.apply = real
        t = f.read_text()
        check(st == 200 and "- delta raced\n" in t and "- someone wrote this meanwhile\n" in t, "a write mid-request -> re-read, both lines in the file")
    finally:
        srv.shutdown()
        shutil.rmtree(TMP, ignore_errors=True)

    print(f"\n{'=' * 40}\n{PASS} passed, {FAIL} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())

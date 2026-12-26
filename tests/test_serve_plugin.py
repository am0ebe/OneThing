#!/usr/bin/env python3
"""Tests for what a plugin adds to the server (`serve` + `sources` hooks).

Why: these are the three places where the server opens a door it keeps shut by default: a file in a dot-folder
becomes editable, a second site is served, and another device gets the edit token. Each check here is
"this one, and nothing next to it".

What: a throwaway tree + a plugin file, the real server on a free port.
  sources   the named md: read, save, undo, tick, search, watcher · its neighbours in the same folder: 404
  mounts    /pub/ serves its own folder with its own policy · no way up · gate says no -> 404
  search    hits passed through · not ready, failing, too long, busy
  shapes    a hook that returns nonsense is named and dropped, the rest works
  trust     yes / no / no opinion / an error · the Host and Origin checks hold either way

Run: python3 tests/test_serve_plugin.py      Exit: 0 all pass - 1 failure.
"""
from __future__ import annotations

import io
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from contextlib import redirect_stderr
from http.server import ThreadingHTTPServer
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="serve-plugin-test-")).resolve()
ROOT, WORK, SITE = TMP / "root", TMP / "work", TMP / "work" / "site"
(TMP / "onething.toml").write_text(f'root = "{ROOT}"\nwork = "{WORK}"\nplugins = ["p.py", "odd.py"]\n'
                                   '[areas]\nhome = "🏠"\n')
os.environ["ONETHING_CONFIG"] = str(TMP / "onething.toml")
for k in ("ONETHING_ROOT", "ONETHING_WORK", "ONETHING_URL", "ONETHING_HOST", "ONETHING_PORT", "ONETHING_PLUGINS", "ONETHING_CSP"):
    os.environ.pop(k, None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "bin"))
import kbserve  # noqa: E402
import kitconf  # noqa: E402
import plugins  # noqa: E402

PASS = FAIL = 0
TOK = "s3cret"

PLUG = '''
STATE = {"ready": True, "gate": True, "asked": [], "trust": []}

def trust(ip, headers):
    w = headers.get("X-Who")
    STATE["trust"].append((ip, w))
    return {None: None, "phone": True, "truthy": "yes"}.get(w, False) if w != "boom" else 1 / 0

def sources(ctx):
    return {"week/week.md": ".conf/week.md", "week/later.md": ".conf/later.md", "home/notes_home.md": ".conf/week.md",
            "x.md": "../outside/secret.md", "y.md": ".conf/link.md", "z.md": ".conf/data.json", ".hid/x.md": ".conf/week.md"}

def find(q, under):
    STATE["asked"].append((q, under))
    if q == "boom":
        raise OSError("engine down")
    return [{"u": "home/notes_home.html", "s": "home/notes_home.md", "n": 2, "l": "rag pipe", "sc": 0.9}]

def serve(ctx):
    return {"search": find, "search_ready": lambda: STATE["ready"], "after_build": ["touch", str(ctx.work / "after.ran")],
            "mounts": {"pub": lambda: ctx.work / "pub" if STATE["gate"] else None, "fixed": str(ctx.work / "nowhere")},
            "search_pages": ["wiki/*.md"], "trust": trust}
'''
ODD = '''
def sources(ctx):
    return ["week.md"]

def serve(ctx):
    return {"search": "not a function", "after_build": "rm -rf x", "mounts": {"api": "/tmp", "../up": "/tmp", "UP": "/tmp"},
            "search_pages": ["../*.md"], "wat": 1}
'''


def check(cond, msg):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ✔ {msg}")
    else:
        FAIL += 1
        print(f"  ✗ FAIL {msg}")


def w(p: Path, text: str) -> Path:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)
    return p


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **kw):
        return None


OPEN = urllib.request.build_opener(NoRedirect)


def req(path, data=None, token=TOK, headers=None):
    h = {"Content-Type": "application/json", **({"X-KB-Token": token} if token else {}), **(headers or {})}
    r = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None, headers=h)
    try:
        with OPEN.open(r, timeout=5) as resp:
            code, body, hd = resp.status, resp.read(), resp.headers
    except urllib.error.HTTPError as e:
        code, body, hd = e.code, e.read(), e.headers
    try:
        return code, json.loads(body), hd
    except ValueError:
        return code, body.decode(errors="replace"), hd


def fixture():
    w(ROOT / "home/notes_home.md", "# home\nrag pipe\n")
    w(ROOT / ".conf/week.md", "# week\n\n## mon\n- [ ] 🙋 zebra crossing\n- plain\n")
    w(ROOT / ".conf/other.md", "# other\nzebra hidden\n")
    w(ROOT / ".conf/data.json", "{}")
    w(TMP / "outside/secret.md", "zebra secret\n")
    os.symlink(TMP / "outside/secret.md", ROOT / ".conf/link.md")
    w(WORK / "stage/wiki/cmds.md", "# cmds\n## zoo\nzebra command\n")
    w(WORK / "stage/other/gen.md", "zebra generated, not listed\n")
    w(SITE / "index.html", "<h1>private home</h1>")
    w(SITE / "404.html", "<script>var ours=1</script>private 404")
    w(WORK / "pub/index.html", "<script>var theirs=1</script><h1>public home</h1>")
    w(WORK / "pub/404.html", "<script>var theirs=1</script>public 404")
    w(WORK / "pub/a/b.html", "<h1>public b</h1>")
    w(WORK / "edit_token", TOK + "\n")
    w(TMP / "p.py", PLUG)
    w(TMP / "odd.py", ODD)


def main():
    global BASE
    fixture()
    err = io.StringIO()
    with redirect_stderr(err):
        mods = plugins.load(plugins.paths(kitconf.PLUGINS))
        ctx = plugins.Ctx(ROOT, kitconf.STAGE, WORK, kitconf.CFG, quiet=True)
        ext, srcs = plugins.serve_ext(mods, ctx), plugins.sources(mods, ctx)
    e = err.getvalue()
    state = mods[0][1].STATE

    print("[shapes]")
    check(srcs == {"week/week.md": ".conf/week.md", "week/later.md": ".conf/later.md"},
          f"sources: the named md + one not written yet · a real note keeps its page ({srcs})")
    check(all(f"'{p}'" in e for p in ("x.md", "y.md", "z.md", ".hid/x.md")), "... outside the notes, a symlink, not an md, a hidden page: named and dropped")
    check("odd.py: sources() must return a dict" in e and "'search' must be a function" in e and "'after_build' must be a command" in e
          and e.count("'mounts' must be") == 3 and "'search_pages' must be" in e and "knows no key 'wat'" in e,
          "serve: every value of the wrong shape is named")
    check(sorted(ext.mounts) == ["fixed", "pub"] and len(ext.after_build) == 1 and ext.search_pages == ["wiki/*.md"] and callable(ext.search),
          "... and the good plugin's part stands")

    app = kbserve.App(SITE, ROOT, kitconf.TOKEN, None, ext=ext, sources=srcs, stage=kitconf.STAGE)
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    srv = ThreadingHTTPServer(("127.0.0.1", port), kbserve.make_handler(app))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    BASE = f"http://127.0.0.1:{port}"

    print("\n[sources: one md in a dot-folder]")
    wk = ROOT / ".conf/week.md"
    st, j, _ = req("/api/src?p=.conf/week.md")
    check(st == 200 and j["text"] == wk.read_text(), "read")
    check(req("/api/src?p=.conf/week.md", token="")[0] == 401, "... not without the token")
    was = wk.read_text()
    st, s1, _ = req("/api/save", {"p": ".conf/week.md", "text": was + "- new\n", "mtime": j["mtime"]})
    check(st == 200 and wk.read_text() == was + "- new\n", "save")
    st, _, _ = req("/api/item", {"op": "undo", "id": s1.get("id")})
    check(st == 200 and wk.read_text() == was, "undo -> byte for byte what it was")
    st, t, _ = req("/api/item", {"p": ".conf/week.md", "op": "edit", "line": "- plain", "text": "plain, edited"})
    check(st == 200 and "- plain, edited\n" in wk.read_text(), f"one bullet patched ({st} {t})")
    for p in (".conf/other.md", ".conf/link.md", ".conf/data.json", ".conf/../.conf/week.md", "./.conf/week.md", ".conf/later.md", "week/week.md"):
        a, b, c = req(f"/api/src?p={p}")[0], req("/api/save", {"p": p, "text": "x\n", "mtime": "0"})[0], req("/api/item", {"p": p, "op": "edit", "line": "- plain", "text": "x"})[0]
        check((a, b, c) == (404, 404, 404), f"nothing next to it: {p} ({a} {b} {c})")
    check((TMP / "outside/secret.md").read_text() == "zebra secret\n" and (ROOT / ".conf/other.md").read_text().startswith("# other"), "... and no file changed")
    w(ROOT / ".conf/later.md", "# later\n")
    check(req("/api/src?p=.conf/later.md")[0] == 200, "an md written after the start: there, no restart")
    wk.unlink(); os.symlink(TMP / "outside/secret.md", wk)
    check(req("/api/src?p=.conf/week.md")[0] == 404, "the named md swapped for a symlink -> refused")
    wk.unlink(); wk.write_text(was)
    snap = app.builder.scan()
    wk.write_text(was + "- watcher\n")
    check(app.builder.scan() != snap, "an edit by another tool is seen by the watcher")
    (ROOT / ".conf/other.md").write_text("changed\n")
    snap = app.builder.scan(); (ROOT / ".conf/other.md").write_text("zebra changed again\n")
    check(app.builder.scan() == snap, "... its neighbours are not")

    print("\n[full text]")
    hits = {h["u"]: h for h in req("/api/grep?q=zebra", token="")[1]["hits"]}
    check(set(hits) == {"week/week.html", "wiki/cmds.html"}, f"the source page + the listed staged page, nothing else ({sorted(hits)})")
    check(hits["week/week.html"]["s"] == ".conf/week.md" and hits["wiki/cmds.html"]["s"] == "" and hits["wiki/cmds.html"]["h"] == ["# cmds", "## zoo"],
          "... with the md to edit, or none for a generated page")

    print("\n[mounts]")
    st, body, hd = req("/pub/")
    check(st == 200 and "public home" in body, "/pub/ = the second site")
    csp_pub, csp_own = hd["Content-Security-Policy"], req("/index.html")[2]["Content-Security-Policy"]
    check("sha256-" in csp_pub and "sha256-" not in csp_own.split("script-src")[1], "its pages get its own policy (its theme script by hash), ours do not trust that script")
    st, _, hd = req("/pub")
    check(st == 301 and hd["Location"] == "/pub/", "/pub -> /pub/")
    check(req("/pub/a/b.html")[0] == 200 and req("/index.html")[1] == "<h1>private home</h1>", "deeper page · our own site as before")
    st, body, _ = req("/pub/nope.html")
    check(st == 404 and "public 404" in body, "a missing page there -> its 404 page, not our private one")
    for p in ("/pub/../edit_token", "/pub/../../edit_token", "/pub/%2e%2e/edit_token", "/pub/..%2f..%2fedit_token", "/pub//etc/passwd"):
        st, body, _ = req(p)
        check(st in (404, 400) and TOK not in str(body) and "root:" not in str(body), f"no way up: {p} ({st})")
    state["gate"] = False
    st, body, _ = req("/pub/")
    check(st == 404 and "public home" not in body, "the hook says no (gate red) -> 404")
    state["gate"] = True
    check(req("/fixed/")[0] == 404, "a mount whose folder is not there -> 404")
    check(req("/api/save", {"p": "pub/index.md", "text": "x", "mtime": "0"})[0] == 404, "read-only: nothing under it can be saved")

    print("\n[search by meaning]")
    check(req("/api/ping")[1]["rag"] is True, "ping says it is there")
    st, j, _ = req("/api/rag?q=what%20pipe&under=home/")
    check(st == 200 and j["hits"][0]["u"] == "home/notes_home.html" and state["asked"][-1] == ("what pipe", "home"), "question + area handed over, hits passed through")
    st, j, _ = req("/api/rag?q=boom")
    check(st == 502 and "OSError" in j["err"], "engine down -> 502 with a reason")
    n = len(state["asked"])
    check(req("/api/rag?q=" + "x" * 400)[0] == 400 and len(state["asked"]) == n, "too long -> 400, engine not asked")
    state["ready"] = False
    check(req("/api/ping")[1]["rag"] is False and req("/api/rag?q=what")[0] == 503, "not ready -> mode hidden, 503")
    check(all(app.busy.acquire(blocking=False) for _ in range(4)), "every slot given back, also after the error")
    for _ in range(4):
        app.busy.release()

    print("\n[trust: who gets the edit token without the link]")
    ping = lambda **h: req("/api/ping", token="", headers={k.replace("_", "-"): v for k, v in h.items()})  # noqa: E731
    check(ping()[1].get("token") == TOK and state["trust"][-1] == ("127.0.0.1", None), "None = the kit's own rule: this machine -> token (address + headers were handed over)")
    check("token" not in ping(X_Forwarded_For="elsewhere")[1],"... and a proxied caller nobody vouches for -> none")
    check(ping(X_Who="phone", X_Forwarded_For="elsewhere")[1].get("token") == TOK,"True -> token, although the kit alone would say no")
    check("token" not in ping(X_Who="phone", Origin="http://evil.example")[1] and "token" not in ping(X_Who="phone", Sec_Fetch_Site="cross-site")[1],
          "... but never to a foreign page")
    check(ping(X_Who="phone", Host="evil.example")[0] == 421, "... nor under a foreign Host")
    check("token" not in ping(X_Who="stranger")[1], "False -> none, although the kit alone would say yes")
    check("token" not in ping(X_Who="boom")[1] and "token" not in ping(X_Who="truthy")[1], "it raises, or answers something else than True -> none")
    check(req("/api/src?p=home/notes_home.md", token="", headers={"X-Who": "phone"})[0] == 401, "a write still needs the token itself, the yes alone opens nothing")
    ext.trust.append(lambda ip, h: False)
    check("token" not in ping(X_Who="phone")[1], "two plugins: one no wins over a yes")
    ext.trust.clear()
    check(ping()[1].get("token") == TOK and "token" not in ping(X_Who="phone", X_Forwarded_For="elsewhere")[1], "no plugin: as before")
    with redirect_stderr(io.StringIO()) as er:
        e2 = plugins.serve_ext([(TMP / "x.py", type("M", (), {"serve": staticmethod(lambda ctx: {"trust": True})}))], ctx)
    check(e2.trusted("127.0.0.1", {}) is False and "'trust' must be a function" in er.getvalue(), "`trust: True` instead of a function -> nobody, not everybody")

    srv.shutdown()
    shutil.rmtree(TMP, ignore_errors=True)
    print(f"\n{'=' * 40}\n{PASS} passed, {FAIL} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""install e2e — a stranger's first five minutes, in a throwaway HOME:
`uv tool install <this repo>` -> `onething init notes` -> `onething build` -> `onething serve` -> pages answer.

Slow (builds the MkDocs venv) and may need the network the first time, so it is opt-in:
  ONETHING_E2E=1 python3 tests/test_install.py
Without ONETHING_E2E=1 (or without `uv` on PATH) it prints a skip line and passes.
pip and uv caches are kept from your real HOME, so a second run is quick and mostly offline.
"""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
fails = 0


def ck(name, ok, detail=""):
    global fails
    print(("✔️ " if ok else "❌ ") + name + (f"\n    {detail}" if (detail and not ok) else ""))
    fails += not ok


def skip(why):
    print(f"~ test_install skipped ({why})")
    sys.exit(0)


if os.environ.get("ONETHING_E2E") != "1":
    skip("set ONETHING_E2E=1 to run")
uv = shutil.which("uv")
if not uv:
    skip("uv not on PATH")
if not (REPO / "pyproject.toml").is_file():
    skip("not a git clone: run it from the repository, the installed copy can't reinstall itself")
if not (REPO / "tui/browsefiles/bin/browsefiles.py").is_file():
    skip("browsefiles submodule not checked out: git submodule update --init")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def get(url, timeout=3):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except Exception as e:          # noqa: BLE001 — any failure = "not up (yet)"
        return 0, str(e)


real_home = Path.home()
with tempfile.TemporaryDirectory(prefix="onething-e2e-") as tmp:
    home = Path(tmp) / "home"
    home.mkdir()
    tbin = Path(tmp) / "bin"
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ONETHING_", "BF_"))}
    env.update(HOME=str(home), XDG_CONFIG_HOME=str(home / ".config"), XDG_CACHE_HOME=str(home / ".cache"),
               UV_TOOL_DIR=str(Path(tmp) / "tools"), UV_TOOL_BIN_DIR=str(tbin),
               UV_CACHE_DIR=os.environ.get("UV_CACHE_DIR", str(real_home / ".cache/uv")),
               PIP_CACHE_DIR=os.environ.get("PIP_CACHE_DIR", str(real_home / ".cache/pip")))

    r = subprocess.run([uv, "tool", "install", "--quiet", str(REPO)], env=env, capture_output=True, text=True, timeout=300)
    kb = tbin / "onething"
    ck("uv tool install puts `onething` on the tool bin path", r.returncode == 0 and kb.is_file(), r.stderr[-400:])
    if fails:
        sys.exit(1)

    def onething(*a, cwd=None, timeout=120, **kw):
        return subprocess.run([str(kb), *a], env={**env, **kw}, cwd=cwd, capture_output=True, text=True, timeout=timeout)

    r = onething("-V")
    ck("installed `onething -V` runs", r.returncode == 0 and r.stdout.startswith("onething "), r.stderr)

    notes = home / "notes"
    r = onething("init", str(notes))
    ck("init creates onething.toml + a todo per area",
       r.returncode == 0 and (notes / "onething.toml").is_file() and (notes / "home/todo_home.md").is_file(), r.stderr)

    cfg = str(notes / "onething.toml")
    work = home / ".cache/onething"
    r = onething("build", cwd=notes, timeout=900, ONETHING_CONFIG=cfg)
    ck("build: site written under work (default ~/.cache/onething)", r.returncode in (0, 1) and (work / "site/index.html").is_file(),
       (r.stdout + r.stderr)[-600:])
    ck("build never writes into the notes tree", not any(p.suffix == ".html" for p in notes.rglob("*")))

    port = free_port()
    p = subprocess.Popen([str(kb), "serve"], env={**env, "ONETHING_CONFIG": cfg, "ONETHING_PORT": str(port)}, cwd=notes,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        base = f"http://127.0.0.1:{port}"
        deadline, st = time.monotonic() + 180, 0
        while time.monotonic() < deadline and p.poll() is None:
            st, body = get(base + "/")
            if st == 200:
                break
            time.sleep(0.5)
        ck("serve answers on 127.0.0.1", st == 200, f"server rc={p.poll()}")
        st, body = get(base + "/board.html")
        ck("generated board page is served", st == 200 and "kb" in body.lower())
        st, body = get(base + "/api/status")
        ck("edit API status answers", st == 200 and '"build"' in body)
        ck("edit token created (0600)", (work / "edit_token").is_file()
           and (work / "edit_token").stat().st_mode & 0o077 == 0)
    finally:
        p.terminate()
        try:
            p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            p.kill()

print("\n" + ("✔️ all pass" if not fails else f"❌ {fails} failed"))
sys.exit(1 if fails else 0)

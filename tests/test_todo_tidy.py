#!/usr/bin/env python3
"""todo_tidy tests — fake tree + own onething.toml -> done pass · cap warning · stray done items · private areas.
run: python3 tests/test_todo_tidy.py"""
import os
import pathlib
import subprocess
import tempfile

BIN = pathlib.Path(__file__).resolve().parent.parent / "bin"
fails = 0


def ck(name, ok):
    global fails
    print(("✔️ " if ok else "❌ ") + name)
    fails += not ok


SECRET = "SECRETDOC"
FILES = {
    "pr/alpha/todo_alpha.md": "# t\n## 🏔️\n\n## ⏳\n- 🤖 build x\n\n## 👀\n- **done one**\n    - [x] 🤖 tests green\n    - [X] 🙋 looks right\n"
                              "- **half**\n    - [x] 🤖 tests\n    - [ ] 🙋 taste\n- **no boxes yet**\n\n## 🔵\n- y\n\n## ✔️\n- @1101 old\n\n## 💭\n- idea\n",
    "pr/beta/todo_beta.md": "## ⏳\n- x\n## 👀\n" + "".join(f"- e{i}\n    - [ ] 🙋 c\n" for i in range(7)),
    "health/todo_health.md": f"## ⏳\n- 🙋 {SECRET} letter\n## 👀\n- {SECRET} fin\n    - [x] 🙋 ok\n",
    "home/todo_home.md": "## ⏳\n- ✔️ @1112 **stray done**\n    - sub kept\n- 🤖 ✔️ bot done\n- keep · D-019 ✔️ mid-line\n"
                         "    - ✔️ step (sub, parent open)\n## 🔵\n- ✅ also done\n## ✔️\n- @1101 old\n",
    "pr/.old/dead/todo_dead.md": "## 👀\n- gone\n    - [x] 🙋 ok\n",
}

with tempfile.TemporaryDirectory() as tmp:
    H = pathlib.Path(tmp)
    G = H / "tree"
    for rel, txt in FILES.items():
        (G / rel).parent.mkdir(parents=True, exist_ok=True)
        (G / rel).write_text(txt)
    conf = H / "onething.toml"
    conf.write_text(f'root = "{G}"\nwork = "{H / "work"}"\nprivate_areas = ["health"]\n'
                    '[areas]\nhome = {emoji = "🏠"}\nhealth = {emoji = "🏋️"}\n[projects]\nalpha = {emoji = "🅰️"}\nbeta = {emoji = "🅱️"}\n')
    env = dict(os.environ, ONETHING_CONFIG=str(conf))
    run = lambda *a: subprocess.run([str(BIN / "todo_tidy"), *a], capture_output=True, text=True, env=env, cwd=G)  # noqa: E731
    d = run()
    ck("dry: lists the done one, not half / no-boxes · files unchanged", "done one" in d.stdout and "half" not in d.stdout
       and (G / "pr/alpha/todo_alpha.md").read_text() == FILES["pr/alpha/todo_alpha.md"])
    ck("dry: cap warning 7 > 5 in beta", "⚠️ 👀 7 > 5 · pr/beta/todo_beta.md" in d.stdout)
    ck("private: no text in output", SECRET not in d.stdout and "✔️ health/todo_health.md · 🔒" in d.stdout)
    ck("archive folder skipped", "gone" not in d.stdout and ".old" not in d.stdout)
    a = run("--apply")
    t = (G / "pr/alpha/todo_alpha.md").read_text()
    ck("apply: done one -> top of ## ✔️ with @MMDD + boxes kept", "## ✔️\n- @" in t and "**done one**\n    - [x] 🤖 tests green" in t
       and t.index("done one") > t.index("## ✔️") and "@1101 old" in t)
    ck("apply: half + no-boxes stay in 👀 · 💭 still last", t.index("half") < t.index("## 🔵") and t.index("no boxes yet") < t.index("## 🔵")
       and t.rstrip().endswith("- idea"))
    ck("dry: 3 stray ✔️ counted (lead only)", "+ 3 stray ✔️ items (1 files)" in d.stdout)
    t = (G / "home/todo_home.md").read_text()
    done = t.split("## ✔️")[1]
    ck("stray: lead ✔️/✅ items -> ## ✔️ (@MMDD, ✔️ dropped, subs kept)", "@1112 **stray done**\n    - sub kept" in done
       and "- @" in done and "bot done" in done and "also done" in done and "- ✔️ @1112" not in t)
    ck("stray: mid-line ✔️ + ✔️ sub-step (open parent) stay", t.index("keep · D-019") < t.index("## 🔵")
       and t.index("✔️ step (sub") < t.index("## 🔵"))
    a2 = run("--apply")
    ck("apply again = idempotent (0 moved)", "0 fully-ticked" in a2.stdout)
    real, link = H / "real.md", G / "home/todo_home.md"
    for txt in ("## 👀\n- a\n    - [x] 🤖 ok\n## ✔️\n", "## ⏳\n- ✔️ b\n## ✔️\n"):
        real.write_text(txt); link.unlink(); link.symlink_to(real); ino = real.stat().st_ino
        r = run("--apply")
        ck(f"write = temp + rename, a symlinked todo stays a link ({txt.split(chr(10))[1]})", r.returncode == 0 and real.read_text() != txt
           and link.is_symlink() and real.stat().st_ino != ino and not list(H.glob(".real.md*")))
    q = run("-q")
    ck("-q: counts only", "ticked" in q.stdout or "moved" in q.stdout or "dry" in q.stdout)
    h = subprocess.run([str(BIN / "todo_tidy"), "--help"], capture_output=True, text=True)
    ck("--help = why + what + e.g.", "Why:" in h.stdout and "e.g." in h.stdout)
    v = subprocess.run([str(BIN / "todo_tidy"), "-V"], capture_output=True, text=True)
    ck("-V = version", v.stdout.startswith("todo_tidy "))

print(f"\n{'✔️ all' if not fails else f'❌ {fails} fail'}")
raise SystemExit(1 if fails else 0)

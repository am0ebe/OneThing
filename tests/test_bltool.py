#!/usr/bin/env python3
"""test_bltool — fake tree -> bltool sort · next · dups · lint · never touches a real notes tree

run: python3 tests/test_bltool.py
"""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "bin" / "bltool"
PASS = FAIL = 0


def check(ok, msg):
    global PASS, FAIL
    PASS, FAIL = PASS + bool(ok), FAIL + (not ok)
    print(("  ✔ " if ok else "  ✘ ") + msg)


T = tempfile.TemporaryDirectory()
ROOT = (Path(T.name) / "tree").resolve()
ROOT.mkdir()
CONF = Path(T.name) / "onething.toml"
CONF.write_text(f'''root = "{ROOT}"
work = "{Path(T.name) / 'work'}"
private_areas = ["health"]
[areas]
home = {{ emoji = "🏠", label = "home" }}
health = {{ emoji = "🏋️", label = "health" }}
[projects]
alpha = {{ emoji = "🅰️", label = "alpha" }}
beta = {{ emoji = "🅱️", label = "beta" }}
''')


def run(*a, cwd=None):
    env = dict(os.environ, ONETHING_CONFIG=str(CONF))
    r = subprocess.run([sys.executable, str(TOOL), *a], cwd=cwd or ROOT, capture_output=True, text=True, env=env)
    return r.returncode, r.stdout + r.stderr


A = """# todo alpha
## ⏳
- 🤖 doing x
## 🔵
- 🤖 untagged plain thing
- 🙋 ask me something ⏱3
- 🤖 🟡 big build with [plan.md](plan.md)
  - sub a
  - sub b
- 💬 ‼️ pinned one
- 🤖 🤏 quick fix ⭐
- 🤖 waits on 👤 another team row
- 🤖 🤏 tiny tweak with `plan.md`
- ‼️ pinned two
- ~~struck old~~
- 🤖 🤏 another small rename in [plan.md](plan.md)

## ✔️
- done a
"""

B = """## 🔵
- 🤖 rewire overview wording follow-up stop writing pages
"""
B2 = """## 🔵
- 🤖 rewire overview wording follow-up stop writing pages again
- 🤖 🛑 huge thing
"""
LOOSE = """## 🔵
- 🤖 🤏 b ⭐
_note line_
- 🤖 a
"""
SECRETS = """## 🔵
- 🤖 secret health plan thing
- 🤖 🤏 health quick ⭐
"""


def mk(files):
    for k, v in files.items():
        p = ROOT / k
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(v)


mk({"pr/alpha/todo_alpha.md": A, "pr/beta/todo_beta.md": B, "pr/gamma/todo_gamma.md": B2, "pr/lo/todo_lo.md": LOOSE,
    "health/todo_health.md": SECRETS, "pr/.old/dead/todo_dead.md": B})
alpha = ROOT / "pr/alpha/todo_alpha.md"

print("bare · version")
rc, out = run()
check(rc == 0 and "commands: sort" in out, "bare run = short help, rc 0, acts on nothing")
r = subprocess.run([sys.executable, str(TOOL), "-V"], capture_output=True, text=True)
check("bltool 0." in r.stdout, "-V = version")

print("sort (dry)")
rc, out = run("sort", "pr/alpha/todo_alpha.md")
order = [ln.split("·", 2)[-1].strip() for ln in out.splitlines() if " -> " in ln]
check(order[:2] == ["💬 ‼️ pinned one", "‼️ pinned two"], "pinned first, own order kept")
check(order[2].startswith("🤖 🤏 quick fix ⭐"), "agent items ranked: ⭐ 🤏 = top score")
check(order.index("🙋 ask me something ⏱3") < order.index("🤖 waits on 👤 another team row") < order.index("🤖 untagged plain thing"),
      "lanes: owner asks -> blocked -> untagged")
check(order[-1] == "~~struck old~~", "struck = last")
check(alpha.read_text() == A, "dry = file untouched")

print("sort --apply")
rc, out = run("sort", "pr/alpha/todo_alpha.md", "--apply", cwd=ROOT / "pr/alpha")
new = alpha.read_text()
check(rc == 0 and "written" in out, "apply writes")
check(new.split("## 🔵")[0] == A.split("## 🔵")[0] and new.split("## ✔️")[1] == A.split("## ✔️")[1],
      "only the 🔵 section changes (⏳ + ✔️ byte-identical)")
check("- 🤖 🟡 big build with [plan.md](plan.md)\n  - sub a\n  - sub b\n" in new, "subs move with their item")
check(sorted(new.splitlines()) == sorted(A.splitlines()), "same lines, only reordered")
check("\n\n## ✔️" in new, "blank line before the next section kept")
rc, out = run("sort", "pr/alpha/todo_alpha.md", "--apply", cwd=ROOT / "pr/alpha")
check("already sorted" in out and alpha.read_text() == new, "idempotent: 2nd apply = no change")

print("sort --apply = only todos under the current directory")
before = {p: p.read_text() for p in ROOT.rglob("todo_*.md")}
rc, out = run("sort", "-A", "--apply", cwd=ROOT.parent)
check(all(p.read_text() == v for p, v in before.items()), "--apply from outside the root: nothing touched")
rc, out = run("sort", "pr/gamma/todo_gamma.md", "--apply", cwd=ROOT / "pr/alpha")
check(rc == 1 and (ROOT / "pr/gamma/todo_gamma.md").read_text() == B2, "another folder's file from here -> refused")

print("sort --apply refuses loose text")
rc, out = run("sort", "pr/lo/todo_lo.md", "--apply", cwd=ROOT / "pr/lo")
check(rc == 1 and "refused" in out and (ROOT / "pr/lo/todo_lo.md").read_text() == LOOSE, "loose line in 🔵 -> rc 1, file untouched")

print("current-directory scope")
rc, out = run("sort", cwd=ROOT / "pr/gamma")
check("pr/gamma/todo_gamma.md" in out and "todo_alpha" not in out, "no paths = todo_*.md under the current directory only")

print("next")
alpha.write_text(A)
rc, out = run("next", "pr/alpha/todo_alpha.md")
rows = [ln for ln in out.splitlines() if ln.startswith("  pr/")]
check(len(rows) == 1 and "pinned two" in rows[0], "seed = first agent-doable pin (💬 pin is the owner's, skipped) · no size = 1 session, alone")
mk({"pr/n/todo_n.md": "## 🔵\n- 🙋 🤏 ask ⭐\n- 🤖 🤏 quick fix ⭐\n- 🤖 waits on 👤 🤏 blocked ⭐\n- 🤖 🟡 big ⭐\n"
                       "- 🤖 🤏 tiny a\n- 🤖 🤏 tiny b\n- 🤖 🤏 tiny c\n"})
rc, out = run("next", "pr/n/todo_n.md")
rows = [ln for ln in out.splitlines() if ln.startswith("  pr/")]
check(len(rows) == 3 and "quick fix" in rows[0] and "quick batch" in out, "🤏 seed + 2 🤏 = 3 units = 1 session cap")
check(not any("ask" in r or "blocked" in r or "big" in r for r in rows), "no owner ask · no blocked · no 🟡 over budget")
mk({"pr/s/todo_s.md": "## 🔵\n- 🤖 🤏 fix [p.md](p.md) ⭐\n- 🤖 🤏 tiny\n- 🤖 🤏 also `p.md`\n"})
rc, out = run("next", "pr/s/todo_s.md")
check("same context `p.md`" in out, "same context key (link or code span) = bundle reason")

print("dups")
rc, out = run("dups")
check("pr/beta/todo_beta.md:2 <> pr/gamma/todo_gamma.md:2" in out, "cross-file pair found (word overlap)")
check(".old" not in out, "archive folder skipped")
check(rc == 1, "rc 1 = pairs found")

print("private areas")
rc, out = run("sort", "-A")
check("health/todo_health.md" in out and "secret health" not in out and "🔒 item" in out, "-A: private item text hidden")
rc, out = run("sort", cwd=ROOT / "health")
check("secret health" in out, "inside the private area its text shows")

print("lint")
rc, out = run("lint", "pr/gamma/todo_gamma.md", "-v")
check(rc == 1 and "✂️ 1" in out and "❔ 1" in out and "↕ unsorted" in out, "untagged + 🛑 split + unsorted counted")
mk({"pr/c/todo_c.md": "## 🔵\n- 🤖 🤏 a ⭐\n- 🤖 🟡 b\n"})
rc, out = run("lint", "pr/c/todo_c.md")
check(rc == 0 and "✔️ clean" in out, "tagged + sorted file = clean, rc 0")

print(f"\n{PASS} pass · {FAIL} fail")
sys.exit(1 if FAIL else 0)

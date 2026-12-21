#!/usr/bin/env python3
"""today tests — run: python3 tests/test_today.py
A fake tree in a tmp dir (own onething.toml), today frozen at 2026-11-27: the one = the most important
open line · due today beats overdue · long overdue stops shouting · in-progress items count · untagged
backlog and agent items stay out · tags stripped from the text · private areas never leak · page = calm
(no counts) · cli."""
import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

BIN = Path(__file__).resolve().parent.parent / "bin"
TMP = tempfile.TemporaryDirectory()
ROOT = Path(TMP.name) / "tree"
ROOT.mkdir()
CONF = Path(TMP.name) / "onething.toml"
CONF.write_text(f'''root = "{ROOT}"
work = "{Path(TMP.name) / 'work'}"
private_areas = ["health"]
[areas]
home = {{ emoji = "🏠", label = "home" }}
health = {{ emoji = "🏋️", label = "health" }}
[projects]
plan = {{ emoji = "📐", label = "plan" }}
''')
os.environ["ONETHING_CONFIG"] = str(CONF)
for k in ("ONETHING_ROOT", "ONETHING_WORK"):
    os.environ.pop(k, None)
sys.path.insert(0, str(BIN))
sys.dont_write_bytecode = True
import deck_lib as D  # noqa: E402
import kbpages  # noqa: E402
import today as T  # noqa: E402

TODAY = dt.date(2026, 11, 27)
SECRET = "SECRETBANKNAME"
FILES = {
    "pr/plan/todo_plan.md": "\n".join([
        "## ⏳",
        "- 🙋 due today thing ⏰ @1127 ⏱20",
        "- 🙋 three days over ⏰ @1124 ⏱5",
        "- 🙋 due in two ⏰ @1129 ⏱5",
        "- 🙋⭐ long over ⏰ @1101 ⏱5",
        "- 🙋 far dated ⏰ @1220 ⏱5",
        "- 🙋 unlocks many 🔓4 ⏱2",
        "- 🙋 plain doing, no tags",
        "- 🙋 escaped <b>bold</b> doing",
        "- 🤖 agent wip item ⏰ @1127",
        "## 👀",
        "- 🤖 built thing ⏱3",
        "  - [ ] 🙋 look at it",
        "## 🔵",
        "- 🙋 backlog no tag",
        "- 🙋 ⭐ backlog star no minutes",
        "- 🙋 cheap backlog ⏱1",
        "## ✔️",
        "- 🙋 done dated ⏰ @1127 ⏱1",
        ""]),
    "home/todo_home.md": "## 🔵\n- someday life\n",
    "health/todo_health.md": f"## ⏳\n- 🔥 {SECRET} transfer ⏰ @1128 ⏱10\n",
}
fails = 0


def ck(name, ok):
    global fails
    print(("✔️ " if ok else "❌ ") + name)
    fails += not ok


for rel, t in FILES.items():
    p = ROOT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(t)

res = T.pick(ROOT, today=TODAY)
rows = [res["one"]] + res["rest"]
order = [T.plain(r, priv=True) for r in rows]
print("   order:", order)
ck("the one = due today (beats 3 d over and a private item due tomorrow)", order[0] == "due today thing")
ck("due tier: today ➡ tomorrow ➡ in two ➡ then over (still worth saving)",
   order[:4] == ["due today thing", f"{SECRET} transfer", "due in two", "three days over"])
ck("then value per minute, then in progress, then value w/o ⏱, then verdict, then cheap",
   order[4:] == ["unlocks many", "long over", "plain doing, no tags", "escaped bold doing",
                 "backlog star no minutes", "built thing"][:len(order) - 4])
lo = next(r for r in rows if "long over" in r["text"])
ck("over > 7 d = no longer 'due': ranks by value, marked 'was due 01 Nov'", lo["tier"] == 1 and T.when(lo) == "was due 01 Nov")
ck("not today: dated > 7 d out · untagged backlog · agent items · done", not any(
    s in " ".join(order) for s in ("far dated", "backlog no tag", "agent wip", "done dated", "someday")))
ck("10 rows max · cheap item squeezed out when the list is full", len(rows) == 10 and "cheap backlog" not in " ".join(order))
ck("-n 3 = the one + two", len(T.pick(ROOT, today=TODAY, n=3)["rest"]) == 2)

out = T.render(res)
ck("render: owner moji + ⏰ @MMDD + ⏱N stripped from the text (meta line says it)",
   "▶ due today thing" in out and "@1127" not in out and "⏱20" not in out.split("\n")[2])
ck("render: gentle words, no backlog counts", "due today" in out and "3 d over" in out and "late" not in out
   and "ranked" not in out and "unranked" not in out)
ck("render: private item = no text, no path", SECRET not in out and "🔒 health item" in out and "todo_health" not in out)
ck("render -P: private text on your own terminal", SECRET in T.render(res, priv=True))
js = json.loads(T.to_json(res))
ck("json: one + rest, private text + path hidden", js["one"]["text"] == "due today thing" and len(js["rest"]) == 9
   and SECRET not in json.dumps(js) and all(r["path"] is None for r in js["rest"] if r["priv"]))

h = T.html(res, D)
ck("html: 1 line (md_in_html) · the one links to its todo line · rest = ol start 2",
   "\n" not in h and h.count('class="kb-today-one"') == 1 and "#:~:text=" in h and '<ol class="kb-today-rest" start="2">' in h)
ck("html: `<` escaped · private = text-free span, no link", "<b>bold" not in h and "&lt;b&gt;" not in h and SECRET not in h
   and '<span class="t">🔒 health item</span>' in h)

page = kbpages.render_today(ROOT)
ck("page: no numbers in the nav (calm) · today tab bold · no backlog count", "**🎯 today**" in page and "📥" not in page
   and not re.search(r"\[\w+ \d", page))
ck("page: other pages' nav lists today first", D.nav_line(ROOT, "board", counts=False).startswith("🎯 [today]"))

empty = Path(TMP.name) / "empty"
(empty / "home").mkdir(parents=True)
(empty / "home/todo_home.md").write_text("## 🔵\n- nothing tagged\n")
e = T.pick(empty, today=TODAY)
ck("empty: no one · calm message, not an error", e["one"] is None and "rest" in T.render(e) and "rest" in T.html(e, D))

env = {**os.environ, "ONETHING_CONFIG": str(CONF)}
r = subprocess.run([sys.executable, str(BIN / "today.py")], capture_output=True, text=True, env=env)
ck("cli: bare run = list, rc 0", r.returncode == 0 and r.stdout.startswith("🎯 today"))
r = subprocess.run([sys.executable, str(BIN / "today.py"), "--json", "--num", "2"], capture_output=True, text=True, env=env)
ck("cli: --json --num 2", r.returncode == 0 and len(json.loads(r.stdout)["rest"]) == 1)
r = subprocess.run([sys.executable, str(BIN / "today.py"), "--help"], capture_output=True, text=True)
ck("cli: --help = why + how it picks + examples", r.returncode == 0 and "Why:" in r.stdout and "Examples:" in r.stdout)
r = subprocess.run([sys.executable, str(BIN / "onething"), "today", "-V"], capture_output=True, text=True, env=env)
ck("onething today = this tool", r.returncode == 0 and r.stdout.startswith("today "))

print(f"\n{'✔️ all pass' if not fails else f'❌ {fails} failed'}")
sys.exit(1 if fails else 0)

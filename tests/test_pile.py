#!/usr/bin/env python3
"""pile tests — run: python3 tests/test_pile.py
A fake tree in a tmp dir (own onething.toml), today frozen at 2026-11-27: rank -> a date beats no date ·
overdue first · 🔓/⏱ math · missing tag = unranked (never silently low) · tie = oldest · private areas
never leak · --project order · cli."""
import datetime as dt
import json
import os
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
import pile  # noqa: E402

TODAY = dt.date(2026, 11, 27)
SECRET = "SECRETBANKNAME"
FILES = {
    "pr/plan/todo_plan.md": "\n".join([
        "## ⏳",
        "- 🙋 dated soon ⏰ @1129 ⏱5",
        "- 🙋⭐ star cheap thing ⏱5",
        "- 🙋 prose star mid-line ⭐ is no tag ⏱5",
        "- 🙋 unlocks many 🔓4 ⏱2",
        "- 🙋 ⭐ star no minutes",
        "- 🙋 no value at all ⏱5",
        "- 🙋 cheap no value ⏱2",
        "- 🙋 no tag at all",
        "- 🙋 far dated ⏰ @1220 ⏱5",
        "- 🙋 overdue thing ⏰ @1120 ⏱5",
        "- 🙋 wrap year ⏰ @0105 ⏱5",
        "- 🙋 tie young @1120 ⏰ @1130 ⏱5",
        "- 🙋 tie old @1101 ⏰ @1130 ⏱5",
        "- 🤖 agent wip item",
        "## 👀",
        "- 🤖 built thing ⏱3",
        "  - [ ] 🙋 look at it",
        "## 🔵",
        "- 🤖 agent backlog top",
        "- 🤖 agent dated ⏰ @1128",
        "- 🙋 sub-dated parent ⏱5",
        "  - [ ] 🙋 box ⏰ @1201",
        "## ✔️",
        "- 🙋 done dated ⏰ @1128 ⏱1",
        ""]),
    "home/todo_home.md": "## ⏳\n- plain life item\n- ⭐ life star 10 min\n## 🔵\n- someday life\n",
    "health/todo_health.md": f"## ⏳\n- 🔥 {SECRET} transfer ⏰ @1128 ⏱10\n",
    "pr/plan/wt/lane/todo_plan.md": "## ⏳\n- 🙋 worktree dup ⏰ @1128 ⏱1\n",
}
fails = 0


def ck(name, ok):
    global fails
    print(("✔️ " if ok else "❌ ") + name)
    fails += not ok


def txt(rows):
    return [r["text"] for r in rows]


def pos(rows, s):
    return next((i for i, r in enumerate(rows) if s in r["text"]), None)


for rel, t in FILES.items():
    p = ROOT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(t)
res = pile.rank(ROOT, today=TODAY, n=10)
top, G = res["top"], res["groups"]

ck("date beats no date: every 🔥 row above the 🗳️ rows", pos(top, "dated soon") < pos(top, "unlocks many"))
ck("overdue = 🔥 + first (soonest deadline)", top[0]["text"].endswith("overdue thing ⏰ @1120 ⏱5") and top[0]["days"] == -7)
ck("private-area dated item ranks in 🔥 (score parts kept)", any(r["priv"] and r["group"] == "🔥" for r in top))
ck("tie (same date, same ⏱) = oldest @stamp first", pos(G["🔥"], "tie old") < pos(G["🔥"], "tie young"))
ck("sub-line ⏰ (open box) dates the parent", any("sub-dated parent" in t for t in txt(G["🔥"])))
ck("> 7 d = 🚫 later, not top", "far dated" in " ".join(txt(G["later"])) and pos(top, "far dated") is None)
ck("@0105 in Nov = next Jan (later, not overdue)", any("wrap year" in r["text"] and r["deadline"] == dt.date(2027, 1, 5)
                                                      for r in G["later"]))
ck("gated: 🔓4 / ⏱2 (= 2/min) beats ⭐ / ⏱5 (= 0.6/min)", pos(G["🗳️"], "unlocks many") < pos(G["🗳️"], "star cheap"))
ck("prose `10 min` = minutes fallback (source marked)", any("life star" in r["text"] and r["minutes"] == 10
                                                            and r["minutes_src"] == "prose" for r in G["🗳️"]))
ck("missing ⏱ -> unranked ?⏱, never in top", "🙋 ⭐ star no minutes" in txt(G["?⏱"]) and pos(top, "star no minutes") is None)
ck("⏱ but no value -> ⚡ cheap group, not unranked", "🙋 no value at all ⏱5" in txt(G["⚡"])
   and not any("no value" in t for t in txt(G["?why"]) + txt(G["?⏱"])))
ck("⚡ sorted by ⏱: ⏱2 before ⏱5", pos(G["⚡"], "cheap no value") < pos(G["⚡"], "no value at all"))
ck("no tag at all -> unranked ?why", "🙋 no tag at all" in txt(G["?why"]) and pos(top, "no tag at all") is None)
ck("⚡ only fills spare top room: full top (10) = 0 ⚡ rows", len(top) < 10 or all(r["group"] != "⚡" for r in top))
r2 = pile.rank(ROOT, today=TODAY, n=40)
ck("⚡ fills the top after every 🔥 🗳️ accept row, never before", any(r["group"] == "⚡" for r in r2["top"])
   and [r["group"] for r in r2["top"]] == sorted((r["group"] for r in r2["top"]), key=["🔥", "🗳️", pile.ACC, "⚡"].index))
ck("area item without tags -> ?why (not dropped, not ranked)", "plain life item" in txt(G["?why"]))
ck("⭐ mid-line = prose, only the lead moji run counts", any("prose star" in t for t in txt(G["⚡"]))
   and not any("prose star" in t for t in txt(G["🗳️"])))
ck("review item waiting on the owner = accept group (tags.ACCEPT)", "🤖 built thing ⏱3" in txt(G[pile.ACC]) and pile.ACC == "🫴")
ck("✔️ section + 🔵 area item (no tag) + agent items not on the owner's pile",
   not any(s in " ".join(r["text"] for g in G.values() for r in g) for s in ("done dated", "someday life", "agent wip")))
ck("wt/ worktree lane skipped", not any("worktree dup" in r["text"] for g in G.values() for r in g))
ck("top <= n + groups in order 🔥 -> 🗳️ -> accept", len(top) <= 10 and [r["group"] for r in top] ==
   sorted((r["group"] for r in top), key=["🔥", "🗳️", pile.ACC].index))

out = pile.render(res)
js = pile.to_json(res)
rows, nq, nu = pile.board_rows(ROOT, n=10)
ck("private: SECRET never in plain · json · board card", SECRET not in out and SECRET not in js and SECRET not in str(rows))
ck("private json row: no path · no url", all(r["path"] is None and r["url"] is None for r in json.loads(js)["top"] if r["priv"]))
ck("-P shows it (your own terminal)", SECRET in pile.render(res, priv=True))
ck("render: ❔ unranked line names the tag syntax", "❔ unranked" in out and "⏱10 🔓3" in out)
ck("render: head = ranked · ⚡ cheap · unranked (3 counts)", f"· ⚡ {len(G['⚡'])} cheap · "
   f"{len(G['?⏱']) + len(G['?why'])} unranked" in out.splitlines()[0] and "`pile -q`" in out)
ck("render -q lists every ⚡ row", all(_t in pile.render(res, quick=True) for _t in ("cheap no value", "no value at all")))
ck("json: quick list != unranked list", {r["text"] for r in json.loads(js)["quick"]}.isdisjoint(
    r["text"] for r in json.loads(js)["unranked"]) and json.loads(js)["quick"])
ck("render: one screen (<= 20 lines)", len(out.splitlines()) <= 20)
ck("board rows: url = todo line, private = None", all(u is None for t, u in rows if "🔒" in t) and
   any(u and "todo_plan.html" in u for t, u in rows) and nu == len(G["?⏱"]) + len(G["?why"]) and nq == len(G["⚡"]))

cr = pile.project_rank(ROOT, "plan", today=TODAY)
ck("--project: dated agent item first -> doing -> backlog file order · review column out",
   txt(cr) == ["🤖 agent dated ⏰ @1128", "🤖 agent wip item", "🤖 agent backlog top"])

env = dict(os.environ)
r = subprocess.run([sys.executable, str(BIN / "pile.py")], capture_output=True, text=True, env=env)
ck("cli: bare run = list, rc 0", r.returncode == 0 and r.stdout.startswith("🗂️ pile"))
r = subprocess.run([sys.executable, str(BIN / "pile.py"), "-p", "pr/plan", "-j"], capture_output=True, text=True, env=env)
ck("cli: -p pr/plan -j = json list", r.returncode == 0 and len(json.loads(r.stdout)) == 3)
r = subprocess.run([sys.executable, str(BIN / "pile.py"), "--help"], capture_output=True, text=True)
ck("cli: --help opens with how to use + both flag forms", "How to use" in r.stdout[:600]
   and "-w, --why" in r.stdout and "-p, --project" in r.stdout)
r = subprocess.run([sys.executable, str(BIN / "pile.py"), "-V"], capture_output=True, text=True)
ck("cli: -V prints the version", r.stdout.startswith("pile "))

print(f"\n{'❌ ' + str(fails) + ' fail' if fails else '✔️ all pass'}")
sys.exit(1 if fails else 0)

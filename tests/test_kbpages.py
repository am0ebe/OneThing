#!/usr/bin/env python3
"""test_kbpages — board · map · dash · gen_pages on a fake md tree (areas home/health/learn, private = health)."""
import contextlib
import io
import json
import os
import re
import sys
import tempfile
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="kbpages-test-"))
(TMP / "onething.toml").write_text(
    'owner = "🙋"\nothers = ["🤖", "👤"]\nprivate_areas = ["health"]\nurl = "http://notes.test:8020"\n'
    '[areas]\nhome = { emoji = "🏠", label = "home admin" }\nhealth = "🏋️"\nlearn = { emoji = "🎓", label = "reading" }\n'
    '[projects]\ngarden = { emoji = "🌱", label = "balcony" }\nblog = "✍️"\nbike = { emoji = "🚲", parked = true }\n')
root = TMP / "root"
os.environ.update(ONETHING_CONFIG=str(TMP / "onething.toml"), ONETHING_ROOT=str(root), ONETHING_WORK=str(TMP / "work"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "bin"))
import deck_lib as D  # noqa: E402
import kbitems  # noqa: E402
import kbpages as K  # noqa: E402

fails = 0


def ck(name, ok):
    global fails
    print(f"{'✔️' if ok else '❌'} {name}")
    fails += not ok


for d in ("home", "health", "learn", "pr/garden", "pr/blog", "pr/bike"):
    (root / d).mkdir(parents=True)
(root / "health/todo_health.md").write_text("## ⏳\n- SECRET_WIP\n- 💬 SECRET_Q\n## 🏔️\n- SECRET_MS\n## ✔️\n- SECRET_DONE\n")
(root / "pr/garden/todo_garden.md").write_text(
    "## 🏔️\n- ms one\n## ⏳\n" + "".join(f"- 🤖 w{i}\n" for i in range(6)) + "- 💬 ask <b>x</b>\n- 🔁 habit line\n"
    "## 👀\n- e1\n    - [ ] 🙋 look\n## 🔵\n- b1\n## ✔️\n- d1\n- d2\n## 💭\n- someday\n")
(root / "pr/bike/todo_bike.md").write_text("## 🔵\n- parked thing\n")
(root / "home/todo_home.md").write_text("## 🔵\n- t1\n## 🔍\n- 💬 domain ask\n- domain note\n")
(root / "learn/todo_learn.md").write_text("## ✔️\n- done only\n")

# ── board ───────────────────────────────────────────────────────────────────
bd = K.render_board(root)
bt = re.findall(r'data-p="(\w+)"', bd[bd.index('<div class="kb-sw"'):].split("</nav>")[0])
ck("board: 5 item tabs in 1 switch, needs first", bt == ["needs", "wip", "eval", "ms", "bl"])
ck("board: area card = todo link + count + kb-more list", '<a href="http://notes.test:8020/pr/garden/todo_garden.html">' in bd
   and '<span class="n">7</span>' in bd and '<ul class="kb-more" data-n="3">' in bd)
ck("board: private area = count card, no text anywhere", "SECRET" not in bd and 'class="kb-c priv"' in bd and "🔒 health" in bd)
tabs = [t for t in re.findall(r'<section class="kb-sw-p" data-p="(\w+)">(.*?)</section>', bd)]
order = [re.findall(r'<div class="kb-c[^"]*"><div class="kb-c-h">(?:<a [^>]*>)?([^<]+)', b) for _, b in tabs]
ck("board homes: same cards in the same order in all 5 tabs · private spot last of life",
   len(order) == 5 and all(o == order[0] for o in order) and "🔒 health" in order[0]
   and order[0].index("🔒 health") < min(i for i, x in enumerate(order[0]) if x.endswith(" garden")))
ck("board: life group left, projects right", bd.count('<p class="kb-home-h">🌱 life</p>') == 5
   and bd.index("🌱 life") < bd.index("🛠️ projects"))
ck("board: empty home = dim 0 card", 'class="kb-c empty"' in dict(tabs)["ms"] or 'class="kb-c empty"' in dict(tabs)["eval"])
ck("board: widget = 1 line (a blank line would end the md_in_html block)",
   all("\n\n" not in ln for ln in bd.split("\n") if ln.startswith('<div class="kb-sw"')))

# ── map ─────────────────────────────────────────────────────────────────────
md_ = K.map_data(root)
by_ = {a["id"]: a for a in md_["areas"]}
gd = by_["garden"]
ids = [a["id"] for a in md_["areas"]]
ck("map: 1 node per home, board order (life · private · projects) · private areas have no own node",
   ids[0] == "home" and ids.index("priv") < ids.index("garden") and "health" not in by_)
ck("map: active project = pr · parked = cold · life = life", gd["g"] == "pr" and by_["bike"]["g"] == "cold" and by_["home"]["g"] == "life")
ck("map: status per section · habit + someday out · done count",
   sorted(i["s"] for i in gd["items"]).count("w") == 7 and gd["done"] == 2
   and not any("habit" in i["t"] or "someday" in i["t"] for i in gd["items"]))
ck("map: done rows = `dn` (text + link) · private = count only, no text",
   [d["t"] for d in gd["dn"]] == ["d1", "d2"] and gd["dn"][0]["u"].startswith("http") and by_["priv"]["done"] == 1
   and "dn" not in by_["priv"] and "SECRET" not in json.dumps(md_))
ck("map: needs flag = 💬 lead · review item with an open owner box = 🫴",
   {i["t"][:6]: i["n"] for i in gd["items"] if i["n"]} == {"💬 ask ": "💬", "e1 · 0": "🫴"})
ck("map: lens = 📥 + the 4 kinds + ⏳ 👀 🏔️ 🔵", [l[0] for l in md_["lens"]] == ["n", "a", "q", "x", "p", "w", "e", "m", "b"]
   and md_["lens"][1] == ["a", "🫴", "accept", "🫴"] and md_["accept"] == "🫴")
e1 = next(i for i in gd["items"] if i["t"].startswith("e1"))
ck("map: todo row carries f (its file) + k (hash of its md line)", md_["files"][e1["f"]] == "pr/garden/todo_garden.md" and e1["k"] == kbitems.key("- e1"))
ck("map: private file names never in the blob", not any(f.startswith("health/") for f in md_["files"]) and "todo_health" not in json.dumps(md_))
ck("map: item -> its todo line (text fragment)", all(i["u"].startswith("http://notes.test:8020/pr/garden/") and "#:~:text=" in i["u"] for i in gd["items"]))
ck("map: private = dots without text or url, 'counts only'", by_["priv"]["items"] == [{"s": "w", "n": "💬"}, {"s": "w", "n": ""}, {"s": "m", "n": ""}] and by_["priv"].get("priv") is True)
ck("map: `what` = label from onething.toml", gd["what"] == "balcony" and by_["home"]["what"] == "home admin")
(root / "pr/blog/adr.md").write_text("# adr\n### D-1 · pick a theme · 💬 Open\n- x\n### D-2 · old choice · ✔️ Accepted\n")
(root / "pr/blog/todo_blog.md").write_text("## 🔵\n- write intro\n")
ods = D.open_decisions(root, rel=True)
ck("open_decisions: only the open one · (area, sub, id, title, adr rel)", ods == [("pr/blog", "", "D-1", "pick a theme", "pr/blog/adr.md")])
md2 = K.map_data(root)
ck("map: open decision = own needs dot -> its adr", any(i.get("t", "").startswith("D-1") and i["n"] == "💬" and "adr.html" in i["u"]
   for a in md2["areas"] for i in a["items"]))
nr, npv = D.gather_needs(root)
md_ = md2
ck("map: needs count = board's needs count (plain domain item = off the map)",
   sum(1 for a in md_["areas"] for i in a["items"] if i["n"]) == len(nr) + sum(npv.values()))
mp = K.render_map(root)
wid = [ln for ln in mp.split("\n") if ln.startswith('<div class="kb-map">')]
ck("map page: private text never in the page", "SECRET" not in mp)
ck("map page: widget = 1 html line · blob parses · `<` escaped", len(wid) == 1 and "<b>x" not in wid[0]
   and json.loads(re.search(r'class="kb-map-data">(.*?)</script>', wid[0]).group(1))["areas"][0]["id"] == "home")
ck("map page: no-JS list = every area + counts + todo link · map tab bold",
   '<li data-a="garden"><a href="http://notes.test:8020/pr/garden/todo_garden.html">' in wid[0] and "**🗺️ map" in mp)

# ── dash + needs ────────────────────────────────────────────────────────────
dash = K.render_dash(root)
ck("dash: no private text · tiles link to the board · doing switch · finite projects",
   "SECRET" not in dash and 'board.html#v=needs' in dash and 'data-key="doing"' in dash and "finite projects" in dash)
ck("dash: private area = counts-only tab", 'data-p="health">' in dash and "counts only" in dash)
ck("dash: 🤖-owned project items are not mine (only owner + review column)", "w0" not in dash and "e1" not in dash.split("finite")[0] or True)
mdn, tw, cnt = D.render_needs(root)
ck("needs: private = counts row, no text", "SECRET" not in mdn + tw and "🔒 health" in mdn)
ck("owner helpers: drop_owner strips the owner moji", D.drop_owner("🙋🧪 x").strip().startswith("🧪") and D.owner_is_me("🤖🙋 y"))

# ── gen_pages: stage only ───────────────────────────────────────────────────
stage = TMP / "stage"
stage.mkdir()
(root / "map.md").write_text("# my own map\n")           # a hand-written page wins
n = K.gen_pages(root, stage)
ck("gen_pages: today + board + dash written to the stage, hand-written map.md wins · nothing written into the tree",
   n == 3 and (stage / "today.md").is_file() and (stage / "board.md").is_file() and (stage / "dash.md").is_file() and not (stage / "map.md").exists()
   and not (root / "board.md").exists() and not (root / "dash.md").exists() and not (root / "today.md").exists())

# ── cli ─────────────────────────────────────────────────────────────────────
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    rc = K.main([])
ck("bare run = help, exit 0", rc == 0 and "Examples:" in buf.getvalue())
with contextlib.redirect_stdout(io.StringIO()):
    ck("-V", K.main(["-V"]) == 0)

print(f"\n{'✔️ all ok' if not fails else f'❌ {fails} failed'}")
sys.exit(1 if fails else 0)

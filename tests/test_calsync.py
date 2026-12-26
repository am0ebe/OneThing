#!/usr/bin/env python3
"""calsync tests — run: python3 tests/test_calsync.py
A fake tree + an in-memory calendar (no network): new dated line -> event · phone move -> line moves ·
local move -> event moves · phone delete -> line removed · line removed -> event deleted · tagged phone
event -> new line · untagged event ignored · ❄️ and recurring left alone · both moved = conflict, skipped ·
unreachable calendar = nothing touched · dry run writes nothing · private areas stay off · write cap.
ONETHING_CAL_E2E=1 + a python with caldav, icalendar, radicale (ONETHING_CAL_PY) = the same round trip against
a real CalDAV server (Radicale on a free local port)."""
import datetime as dt
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

BIN = Path(__file__).resolve().parent.parent / "bin"
TMP = Path(tempfile.mkdtemp(prefix="calsync-test-"))
ROOT = TMP / "tree"
CONF = TMP / "onething.toml"
CONF.write_text(f'''root = "{ROOT}"
work = "{TMP / 'work'}"
owner = "🙋"
private_areas = ["health"]
[areas]
home = {{ emoji = "🏠", label = "home" }}
health = {{ emoji = "🏋️", label = "health" }}
[projects]
plan = {{ emoji = "📐", label = "plan" }}
[cal]
url = "http://unused.test/"
user = "me"
calendar = "personal"
route = {{ "pr/plan" = "Work" }}
''')
os.environ["ONETHING_CONFIG"] = str(CONF)
for k in ("ONETHING_ROOT", "ONETHING_WORK"):
    os.environ.pop(k, None)
sys.path.insert(0, str(BIN))
sys.dont_write_bytecode = True
import calsync as C  # noqa: E402
import kitconf  # noqa: E402

TODAY = dt.date(2026, 11, 27)
fails = 0


def ck(name, ok):
    global fails
    print(("✔️ " if ok else "❌ ") + name)
    fails += not ok


class Fake:
    """in-memory calendar with the CalDAVStore interface."""

    def __init__(self):
        self.ev, self.log, self.down, self.n = {}, [], False, 0

    def events(self, lo, hi):
        if self.down:
            raise ConnectionError("no route")
        return {u: dict(e, frozen=C.FROZEN in e["title"] or e.get("rrule", False)) for u, e in self.ev.items() if lo <= e["date"] <= hi}

    def get(self, uid):
        if self.down:
            raise ConnectionError("no route")
        e = self.ev.get(uid)
        return dict(e, frozen=C.FROZEN in e["title"] or e.get("rrule", False)) if e else None

    def create(self, cal, title, day):
        self.n += 1
        uid = f"u{self.n}"
        self.ev[uid] = {"date": day, "title": title, "cal": cal}
        self.log.append(("create", cal, title, day))
        return uid

    def move(self, uid, day):
        self.ev[uid]["date"] = day
        self.log.append(("move", uid, day))

    def retitle(self, uid, title):
        self.ev[uid]["title"] = title
        self.log.append(("retitle", uid, title))

    def delete(self, uid):
        self.ev.pop(uid)
        self.log.append(("delete", uid))


def write(rel, text):
    p = ROOT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)


def read(rel):
    return (ROOT / rel).read_text()


write("home/todo_home.md", "## ⏳\n- plain doing\n## 📆\n- 🙋 @1203 dentist [card](x.md)\n- @1210 ❄️ frozen visit\n"
      "## 🔵\n- 📆 @1205 inline dated thing\n- @1206 dated, no calendar mark\n## ✔️\n- @1201 📆 done dated\n")
write("pr/plan/todo_plan.md", "## 📆\n- @261215 review with Ana\n")
write("health/todo_health.md", "## 📆\n- @1204 SECRETDOC appointment\n")
cfg = dict(kitconf.CAL)
st = TMP / "state.json"
sync = lambda store, **k: C.run(ROOT, store, cfg, today=TODAY, state_file=st, out=lambda *_: None, pace=0, **k)  # noqa: E731

# ── parsing ─────────────────────────────────────────────────────────────────
loc, fro = C.local_items(ROOT, TODAY)
titles = sorted(v["title"] for v in loc.values())
ck("local: 📆 section + 📆 on the line, dated · title = area emoji + text, no owner/dates/link target",
   titles == sorted(["📐 review with Ana", "🏠 dentist card", "🏠 inline dated thing"]))
ck("local: ❄️ = frozen · not-📆, done and private lines out", len(fro) == 1 and not any("SECRET" in t or "no calendar" in t or "done" in t for t in titles))
ck("dates: @MMDD rolls to next year only when > a month back · @YYMMDD as written",
   C.resolve("1203", TODAY) == dt.date(2026, 12, 3) and C.resolve("0105", TODAY) == dt.date(2027, 1, 5)
   and C.resolve("1101", TODAY) == dt.date(2026, 11, 1) and C.resolve("261215", TODAY) == dt.date(2026, 12, 15))
JAN5 = dt.date(2027, 1, 5)
ck("a year-less date keeps its month of grace across new year (Jan 5: @1228 = last week, not Dec next)",
   C.resolve("1228", JAN5) == dt.date(2026, 12, 28) and C.resolve("1201", JAN5) == dt.date(2027, 12, 1)
   and C.resolve("0103", JAN5) == dt.date(2027, 1, 3))
ck("@0229 -> the next leap day (was dropped in a non-leap year) · @0230 = no date",
   C.resolve("0229", JAN5) == dt.date(2028, 2, 29) and C.resolve("0230", JAN5) is None and C.resolve("1301", JAN5) is None)
ck("date tag: @MMDD only when it reads back as the same day, else @YYMMDD",
   C.date_tag(dt.date(2026, 12, 5), TODAY) == "@1205" and C.date_tag(dt.date(2027, 6, 1), TODAY) == "@0601"
   and C.date_tag(dt.date(2028, 1, 5), TODAY) == "@280105" and C.date_tag(dt.date(2026, 12, 5), TODAY, True) == "@261205")
ck("event title -> area by its emoji (🏋️ with or without VS16)", C.area_of_title("🏋 run", C.areas()) == "health"
   and C.area_of_title("lunch", C.areas()) is None)

# ── first sync ──────────────────────────────────────────────────────────────
F = Fake()
F.ev["p1"] = {"date": dt.date(2026, 12, 8), "title": "🏠 call the plumber", "cal": "personal"}
F.ev["p2"] = {"date": dt.date(2026, 12, 9), "title": "lunch with Bo", "cal": "personal"}
F.ev["p3"] = {"date": dt.date(2026, 12, 1), "title": "🏠 weekly bins", "cal": "personal", "rrule": True}
F.ev["p4"] = {"date": dt.date(2026, 12, 3), "title": "dentist card", "cal": "personal"}   # phone event, no emoji, same text
before = read("home/todo_home.md")
r = sync(F)
ck("dry run (default): plan shown, nothing written either side", r["changes"] == 4 and read("home/todo_home.md") == before
   and not F.log and not st.exists())
r = sync(F, do_apply=True)
cr = [x for x in F.log if x[0] == "create"]
ck("apply: new 📆 lines -> events, project routed to its calendar",
   sorted((c, t) for _, c, t, _ in cr) == [("Work", "📐 review with Ana"), ("personal", "🏠 inline dated thing")])
ck("apply: untagged phone event with the same text = linked + renamed to carry the emoji, not duplicated",
   F.ev["p4"]["title"] == "🏠 dentist card" and ("retitle", "p4", "🏠 dentist card") in F.log)
ck("apply: tagged phone event -> new line under the area's ## 📆", "- @1208 🏠 call the plumber" in read("home/todo_home.md"))
ck("untagged + recurring events never become lines", "lunch" not in read("home/todo_home.md") and "bins" not in read("home/todo_home.md"))
ck("private area never reaches the calendar", not any("SECRET" in e["title"] for e in F.ev.values()))
state = json.loads(st.read_text())
ck("state: one remembered pair per synced item (4)", len(state) == 4)
F.log.clear()
r = sync(F, do_apply=True)
ck("second run: in step, no writes", r["changes"] == 0 and not F.log)

# ── changes on one side ─────────────────────────────────────────────────────
uid_inline = next(u for u, e in F.ev.items() if "inline" in e["title"])
F.ev[uid_inline]["date"] = dt.date(2026, 12, 7)                                    # moved on the phone
write("pr/plan/todo_plan.md", read("pr/plan/todo_plan.md").replace("@261215", "@261216"))   # moved locally
F.ev.pop("p1")                                                                      # deleted on the phone
write("home/todo_home.md", read("home/todo_home.md").replace("- 🙋 @1203 dentist [card](x.md)\n", ""))  # deleted locally
r = sync(F, do_apply=True)
h = read("home/todo_home.md")
ck("phone move -> the line's @MMDD follows", "- 📆 @1207 inline dated thing" in h)
ck("local move -> the event follows (@YYMMDD kept)", any(e["title"] == "📐 review with Ana" and e["date"] == dt.date(2026, 12, 16) for e in F.ev.values()))
ck("phone delete -> the line is removed", "plumber" not in h)
ck("line removed locally -> the event is deleted", "p4" not in F.ev)
ck("❄️ line untouched throughout", "- @1210 ❄️ frozen visit" in h)

# ── window: a past date is not a delete ─────────────────────────────────────
write("home/todo_home.md", read("home/todo_home.md").replace("## 📆\n", "## 📆\n- @1129 soon thing\n", 1))
sync(F, do_apply=True)
past = next(u for u, e in F.ev.items() if "soon thing" in e["title"])
F.log.clear()
r = C.run(ROOT, F, cfg, today=dt.date(2026, 12, 2), state_file=st, out=lambda *_: None, pace=0, do_apply=True)
ck("days later, a past event is outside the window: line + event kept, no delete either side",
   "- @1129 soon thing" in read("home/todo_home.md") and past in F.ev and not any(x[0] == "delete" for x in F.log))

# ── conflict · unreachable · cap ────────────────────────────────────────────
F.ev[uid_inline]["date"] = dt.date(2026, 12, 11)
write("home/todo_home.md", read("home/todo_home.md").replace("@1207 inline", "@1212 inline"))
F.log.clear()
r = sync(F, do_apply=True)
ck("moved on both sides = conflict: shown, nothing overwritten", len(r["plan"]["conflict"]) == 1 and not F.log
   and F.ev[uid_inline]["date"] == dt.date(2026, 12, 11) and "@1212 inline" in read("home/todo_home.md"))
F.down = True
snap = read("home/todo_home.md")
r = sync(F, do_apply=True)
ck("calendar unreachable = stop, todo files untouched (an empty calendar would look like 'all deleted')",
   r["ok"] is False and read("home/todo_home.md") == snap)
F.down = False
write("home/todo_home.md", read("home/todo_home.md").replace("## 📆\n", "## 📆\n" + "".join(f"- @12{10 + i} bulk {i}\n" for i in range(5)), 1))
F.log.clear()
r = sync(F, do_apply=True, cap=2)
ck("write cap: 2 per run, the rest waits for the next run", len([x for x in F.log if x[0] == "create"]) == 2)
r = sync(F, do_apply=True)
ck("next run picks up the rest", len([x for x in F.log if x[0] == "create"]) == 5)

# ── moved on the phone beyond the window = a move, not a delete ─────────────
far = next(u for u, e in F.ev.items() if "review with Ana" in e["title"])
F.ev[far]["date"] = dt.date(2027, 6, 1)                       # > 90 days ahead: not in events(lo, hi)
sync(F, do_apply=True)
ck("phone move past the window: looked up by UID -> the line follows (@YYMMDD kept), not removed",
   "- @270601 review with Ana" in read("pr/plan/todo_plan.md"))

# ── private area event from the phone · same text in ✔️ above the 📆 line ───
F.ev["h1"] = {"date": dt.date(2026, 12, 9), "title": "🏋️ gym with Kai", "cal": "personal"}
sync(F, do_apply=True)
sync(F, do_apply=True)
ck("phone event with a private area's emoji: no line written, event kept after 2 runs",
   "gym" not in read("health/todo_health.md") and "h1" in F.ev)
write("pr/plan/todo_plan.md", "## ✔️\n- @1222 sprint demo\n## 📆\n- @1222 sprint demo\n" + read("pr/plan/todo_plan.md").split("## 📆\n", 1)[1])
sync(F, do_apply=True)
sd = next(u for u, e in F.ev.items() if "sprint demo" in e["title"])
F.ev[sd]["date"] = dt.date(2026, 12, 23)
sync(F, do_apply=True)
ck("phone move edits the 📆 line, never the same-text line in ✔️ above it",
   read("pr/plan/todo_plan.md").startswith("## ✔️\n- @1222 sprint demo\n## 📆\n- @1223 sprint demo\n"))

# ── link + move hits the cap: retried, never rolls the line back ─────────────
write("home/todo_home.md", read("home/todo_home.md").replace("## 📆\n", "## 📆\n- @1220 gift shopping\n", 1))
F.ev["p9"] = {"date": dt.date(2026, 12, 18), "title": "gift shopping", "cal": "personal"}   # phone copy, other date
sync(F, do_apply=True, cap=0)                                                                 # link made, move capped
ck("cap hit on a link's move: calendar unchanged, line unchanged", F.ev["p9"]["date"] == dt.date(2026, 12, 18)
   and "- @1220 gift shopping" in read("home/todo_home.md"))
sync(F, do_apply=True)
ck("next run: the move is retried (event -> @1220), the line is NOT rolled back to the calendar's old date",
   F.ev["p9"]["date"] == dt.date(2026, 12, 20) and "- @1220 gift shopping" in read("home/todo_home.md"))

# ── cli ─────────────────────────────────────────────────────────────────────
# two appointments with the same title: the key is area + title, the last line used to win and the first one's event moved
D = [dt.date(2026, 12, n) for n in (4, 9, 20, 26, 28)]


def two(lines, state, events):
    ln = [{"date": d, "title": "dentist", "source": "home/todo_home.md", "raw": f"- @{d:%m%d} dentist", "area": "home"} for d in lines]
    key = ("home", C.norm("dentist"))
    loc_ = {key: dict(ln[-1], **({"twins": ln} if len(ln) > 1 else {}))} if ln else {}
    stt = {u: {"date": d.isoformat(), "norm": key[1], "area": "home", "title": "dentist"} for u, d in state.items()}
    evs = {u: {"date": d, "title": C.areas()["home"] + " dentist", "frozen": False} for u, d in events.items()}
    p = C.plan(loc_, set(), evs, stt, C.areas(), {key[1]}, D[0] - dt.timedelta(days=9), D[-1] + dt.timedelta(days=90))
    return p, {k: v for k, v in p.items() if v and k not in ("link", "cal_retitle")}


a, b, c3, d4, d5 = D
p, ch = two([a, b], {"A": a}, {"A": a})
ck(f"same title, 2nd line added -> its own event, the first stays put ({sorted(ch)})", list(ch) == ["create"] and [x[1]["date"] for x in p["create"]] == [b])
ck("2 lines, 2 events -> in step", two([a, b], {"A": a, "B": b}, {"A": a, "B": b})[1] == {})
p, ch = two([b], {"A": a, "B": b}, {"A": a, "B": b})
ck("1st line removed -> its event deleted, not the 2nd", list(ch) == ["cal_delete"] and p["cal_delete"][0][0] == "A")
p, ch = two([a, c3], {"A": a, "B": b}, {"A": a, "B": b})
ck("2nd line moved -> only its event moves", list(ch) == ["cal_move"] and p["cal_move"][0][0] == "B" and p["cal_move"][0][2] == c3)
p, ch = two([a, b], {"A": a, "B": b}, {"A": a})
ck("2nd event deleted on the phone -> the 2nd line goes", list(ch) == ["todo_delete"] and p["todo_delete"][0][1]["date"] == b)
p, ch = two([d4, d5], {"A": a, "B": b}, {"A": a, "B": b})
ck("both lines moved -> ambiguous: nothing touched, and it says so", list(ch) == ["held"] and C.n_changes(p) == 0 and "not synced" in C.render(p))
p, ch = two([a, b], {}, {"X": c3})
ck("an untracked event on a third day is not dragged onto either line", list(ch) == ["create"] and len(ch["create"]) == 2)
write("home/todo_twin.md", "## 📆\n- @1204 dentist\n- @1209 dentist\n")
ck("line editor: exact line gone and the title twice -> hands off", not C.edit_line(ROOT, "home/todo_twin.md", "- @1230 dentist", lambda _r: None)
   and C.edit_line(ROOT, "home/todo_twin.md", "- @1209 dentist", lambda _r: None) and read("home/todo_twin.md") == "## 📆\n- @1204 dentist\n")
(ROOT / "home/todo_twin.md").write_text("## 📆\n- @1204 checkup\n- @1209 checkup\n")
got = [v for v in C.local_items(ROOT, TODAY)[0].values() if v["title"].endswith("checkup")]
ck("reader keeps both dates of one title", len(got) == 1 and [t["date"].day for t in got[0].get("twins", [])] == [4, 9])
(ROOT / "home/todo_twin.md").unlink()

r = subprocess.run([sys.executable, str(BIN / "calsync.py"), "--help"], capture_output=True, text=True)
ck("cli --help: why + setup + examples", r.returncode == 0 and "Setup" in r.stdout and "Examples:" in r.stdout)
(TMP / "bare").mkdir()
(TMP / "bare" / "nocal.toml").write_text(f'root = "{ROOT}"\n')            # pinned: never a user config with a real [cal]
env = {**os.environ, "ONETHING_CONFIG": str(TMP / "bare" / "nocal.toml")}
r = subprocess.run([sys.executable, str(BIN / "calsync.py")], capture_output=True, text=True, env=env, cwd=TMP / "bare")
ck("cli: no [cal] in the config = a hint, rc 2", r.returncode == 2 and "[cal]" in r.stdout)

# ── real CalDAV (opt-in) ────────────────────────────────────────────────────
PY = os.environ.get("ONETHING_CAL_PY", sys.executable)
if os.environ.get("ONETHING_CAL_E2E") != "1":
    print("~ real CalDAV round trip skipped (ONETHING_CAL_E2E=1 + ONETHING_CAL_PY=<python with caldav icalendar radicale>)")
else:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    store_dir = TMP / "radicale"
    srv = subprocess.Popen([PY, "-m", "radicale", "--server-hosts", f"127.0.0.1:{port}", "--storage-filesystem-folder",
                            str(store_dir), "--auth-type", "none", "--rights-type", "owner_only"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", port), 0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        e2e = TMP / "e2e"
        (e2e / "home").mkdir(parents=True)
        (e2e / "home/todo_home.md").write_text("## 📆\n- @1203 dentist\n")
        econf = TMP / "e2e.toml"
        econf.write_text(f'root = "{e2e}"\nwork = "{TMP / "ework"}"\n[areas]\nhome = "🏠"\n'
                         f'[cal]\nurl = "http://127.0.0.1:{port}/"\nuser = "me"\ncalendar = "personal"\npace = 0\n')
        script = f'''
import sys, datetime as dt, caldav
sys.path.insert(0, {str(BIN)!r})
c = caldav.DAVClient(url="http://127.0.0.1:{port}/", username="me", password="x")
c.principal().make_calendar(name="personal")
import calsync as C, kitconf
from pathlib import Path
cfg = dict(kitconf.CAL); root = Path({str(e2e)!r}); today = dt.date(2026, 11, 27); stf = Path({str(TMP / "e2e_state.json")!r})
run = lambda: C.run(root, C.CalDAVStore(cfg), cfg, do_apply=True, today=today, state_file=stf, out=lambda *_: None)
run()
cal = c.principal().calendars()[0]
evs = {{str(v.icalendar_component["SUMMARY"]): v for v in cal.events()}}
print("CREATED", sorted(evs))
v = evs["🏠 dentist"]; comp = v.icalendar_component; comp["DTSTART"].dt = dt.date(2026, 12, 5); comp["DTEND"].dt = dt.date(2026, 12, 6); v.save()
run()
print("LINE", (root / "home/todo_home.md").read_text().strip().splitlines()[-1])
(root / "home/todo_home.md").write_text("## 📆\\n")
run()
print("LEFT", len(cal.events()))
(root / "home/todo_home.md").write_text("## 📆\\n- @1204 vet\\n- @1206 haircut\\n")
run()
evs = {{str(v.icalendar_component["SUMMARY"]): v for v in cal.events()}}
evs["🏠 vet"].delete()                                              # deleted on the phone
v = evs["🏠 haircut"]; comp = v.icalendar_component; comp["DTSTART"].dt = dt.date(2027, 6, 1); comp["DTEND"].dt = dt.date(2027, 6, 2); v.save()
run()
print("FAR", (root / "home/todo_home.md").read_text().replace(chr(10), "|"))
'''
        r = subprocess.run([PY, "-c", script], capture_output=True, text=True, env={**os.environ, "ONETHING_CONFIG": str(econf), "ONETHING_CAL_PASS": "x"})
        o = r.stdout
        if os.environ.get("ONETHING_CAL_DEBUG"):
            print(o, r.stderr[-1500:])
        ck(f"real CalDAV: line -> event ({o.split(chr(10))[0] if o else r.stderr[-200:]})", "CREATED ['🏠 dentist']" in o)
        ck("real CalDAV: event moved on the server -> line follows", "LINE - @1205 dentist" in o)
        ck("real CalDAV: line removed -> event deleted", "LEFT 0" in o)
        far = next((ln for ln in o.splitlines() if ln.startswith("FAR")), "")
        ck(f"real CalDAV: deleted on the server -> line removed · moved past the window -> line follows ({far})",
           "vet" not in far and "- @0601 haircut" in far)
    finally:
        srv.terminate()
        srv.wait(5)

shutil.rmtree(TMP, ignore_errors=True)
print(f"\n{'✔️ all pass' if not fails else f'❌ {fails} failed'}")
sys.exit(1 if fails else 0)

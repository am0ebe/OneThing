#!/usr/bin/env python3
"""calsync — keep dated todo lines and your calendar in step, both ways.

Why: dates live in the todo files, but your phone shows a calendar. With calsync the two stay one
list: add a dated line in a todo file and it shows up on the phone; move or delete the event on the
phone and the line follows. Any CalDAV server works (Radicale, Nextcloud, a mail provider's
calendar); on Android, DAVx5 brings that calendar into the phone's calendar app.

What gets synced:
  a todo line under a `## 📆` section (or with 📆 on the line) that carries a date: @MMDD or @YYMMDD
  -> an all-day event "<area emoji> <line text>" in the area's calendar
  an event whose title holds an area's emoji -> a new line under that area's `## 📆`
  ❄️ on the line or in the event title = frozen: left alone on both sides, never deleted
  only dates from yesterday to [cal] days ahead are synced: older ones are left as they are
  recurring events, done lines (✔️ section) and 🔁 habits are never synced
  private areas (onething.toml private_areas) stay off the calendar unless [cal] private = true

Each pair is remembered in <work>/calsync.json, so a change is read as a move or a delete, not as
a new item. A change on both sides is a conflict: shown, skipped, nothing overwritten.

Setup (onething.toml, the password never goes in the file):
  [cal]
  url = "https://dav.example.org/"         # your CalDAV server
  user = "me"
  password_file = "~/.config/onething/cal.pass"   # or the env var ONETHING_CAL_PASS
  calendar = "personal"                     # new events go here
  route = { work = "Work" }                 # optional: area -> its own calendar
  days = 90                                 # how far ahead to look
  max_writes = 25                           # calendar writes per run (the rest waits for the next run)
  pace = 1.0                                # seconds between calendar writes (some providers rate-limit)
  private = false                           # true = private areas go to the calendar too
Needs the optional deps: pip install caldav icalendar  (or: pip install "onething[cal]")

Examples:
  calsync                  show what would change, both ways (read-only)
  calsync -a, --apply      apply it (calendar writes are paced, at most max_writes per run)
  calsync -c, --check      connect and list the calendars, nothing else
  calsync -j, --json       the planned changes as json
"""
# cli_lint: dflt-ok bare run = dry diff · reads the calendar, writes nothing
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
import kitconf  # noqa: E402

VERSION = "0.1"
FROZEN = "❄️"
DATE_RE = re.compile(r"@(\d{6}|\d{4})(?!\d)")
ITEM_RE = re.compile(r"^(?:- |\d+\.\s)")
SEC_RE = re.compile(r"^(#{2,})\s")
PAST_GRACE = dt.timedelta(days=31)       # a year-less date up to a month back still means this year
STRIP = ("‼️", "🔥", "⏰", "⭐", "⏳", "💬", "🔵", "📆", FROZEN, "❗", "🔗")


# ── todo side ───────────────────────────────────────────────────────────────
def resolve(mmdd: str, today: dt.date) -> dt.date | None:
    """@MMDD -> the first year (last, this, next ...) whose date is not more than a month back · @YYMMDD = as
    written. Last year first: on Jan 5, `@1228` is last week, not eleven months ahead. `@0229` -> the next leap day."""
    try:
        if len(mmdd) == 6:
            return dt.date(2000 + int(mmdd[:2]), int(mmdd[2:4]), int(mmdd[4:]))
        mm, dd = int(mmdd[:2]), int(mmdd[2:])
    except ValueError:
        return None
    for y in range(today.year - 1, today.year + 5):
        try:
            d = dt.date(y, mm, dd)
        except ValueError:
            continue                                    # Feb 29 in a non-leap year
        if d >= today - PAST_GRACE:
            return d
    return None


def norm(s: str) -> str:
    """match key across todo <-> calendar: no dates, no emoji, no punctuation, lower case."""
    s = DATE_RE.sub(" ", s)
    s = re.sub(r"[^\w\s]", " ", s)
    return " ".join(s.lower().split())


def areas() -> dict:
    """area key (`home` · `pr/garden`) -> emoji, from onething.toml."""
    out = {code: e for code, e, _, _ in kitconf.AREAS}
    out.update({f"{kitconf.PROJECTS_DIR}/{n}": e for n, e, _, _ in kitconf.PROJECTS})
    return out


def area_of_title(title: str, amap: dict) -> str | None:
    """the area whose emoji is in the event title (longest emoji first: 🏋️ before 🏋)."""
    t = title.replace("\ufe0f", "")
    for key, e in sorted(amap.items(), key=lambda kv: -len(kv[1])):
        if e and e.replace("\ufe0f", "") in t:
            return key
    return None


def title_of(line: str, emoji: str) -> str:
    """todo line -> event title: '<area emoji> <text>' without dates, owner moji, markers, link targets."""
    t = ITEM_RE.sub("", line.strip())
    t = re.sub(r"^[" + re.escape("".join((kitconf.OWNER, *kitconf.OTHERS))) + r"]+\s*", "", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"@\d{3,6}(?:-\d{2,4})?", "", t)
    for m in STRIP:
        t = t.replace(m, "")
    if emoji:
        for v in (emoji, emoji.replace("\ufe0f", "")):
            t = t.replace(v, "")
    t = " ".join(t.split())
    return f"{emoji} {t}".strip() if emoji else t


def todo_files(root: Path) -> list:
    import deck_lib as D
    return D.todo_files(root)


def area_key(f: Path, root: Path) -> str:
    import deck_lib as D
    return D.area_of(f, root)


def is_private(area: str | None) -> bool:
    return bool(area) and (area.split("/")[0] in kitconf.PRIVATE_AREAS or area.split("/")[-1] in kitconf.PRIVATE_AREAS)


def local_items(root: Path, today: dt.date, private: bool = False) -> tuple[dict, set]:
    """-> (items {(area, norm): info}, frozen {(area, norm)}) · dated lines under a 📆 section or with 📆 on them."""
    amap, items, frozen = areas(), {}, set()
    for f in todo_files(root):
        area = area_key(f, root)
        if not area or (not private and is_private(area)):
            continue
        emoji = amap.get(area, "")
        rel = str(f.relative_to(root))
        cal_lvl, done = 0, False
        for raw in f.read_text(errors="ignore").splitlines():
            m = SEC_RE.match(raw)
            if m:
                lvl = len(m.group(1))
                if cal_lvl and lvl <= cal_lvl:
                    cal_lvl = 0
                done = "✔" in raw
                if "📆" in raw and not done:
                    cal_lvl = lvl
                continue
            if done or not ITEM_RE.match(raw) or "✔" in raw or raw.lstrip().startswith("- 🔁"):
                continue
            if not (cal_lvl or "📆" in raw):
                continue
            dm = DATE_RE.search(raw)
            d = resolve(dm.group(1), today) if dm else None
            if not d:
                continue
            title = title_of(raw, emoji)
            key = (area, norm(title))
            if not key[1]:
                continue
            if FROZEN in raw:
                frozen.add(key)
                continue
            info = {"date": d, "title": title, "source": rel, "raw": raw, "area": area}
            prev = items.get(key)                 # same title on another date = a second appointment: keep both
            if prev:
                twins = prev.pop("twins", [prev])
                if all(t["date"] != d for t in twins):
                    twins = twins + [info]
                info = dict(info, twins=twins) if len(twins) > 1 else info
            items[key] = info
    return items, frozen


def pair_lines(local: dict, state: dict, cal: dict) -> tuple[dict, list, dict]:
    """which todo line belongs to which remembered event when a title sits in more than one of either.
    -> (of {uid: line}, free [(key, line)] without an event, held {key: why} = ambiguous, touch nothing).
    Per title: same day first (as remembered, then as the calendar says) · one line and one event left over =
    the moved pair · more left on both sides would be a guess. An event left without a line = its line is gone."""
    of, free, held, uids = {}, [], {}, {}
    for u, s in state.items():
        uids.setdefault((s.get("area"), s.get("norm")), []).append(u)
    for key, l in local.items():
        lines, left = list(l.get("twins") or [l]), list(uids.get(key, []))
        for day in (lambda u: dt.date.fromisoformat(state[u]["date"]) if state[u].get("date") else None,
                    lambda u: cal[u]["date"] if u in cal else None):
            for u in list(left):
                hit = next((x for x in lines if x["date"] == day(u)), None)
                if hit:
                    of[u] = hit
                    lines.remove(hit)
                    left.remove(u)
        if len(lines) == 1 and len(left) == 1:
            of[left[0]] = lines[0]
        elif lines and left:
            held[key] = f"{len(lines)} lines and {len(left)} events with this title, none on the same day"
        else:
            free += [(key, x) for x in lines]
    return of, free, held


def _write(path: Path, text: str):
    tmp = path.with_name(f".{path.name}.calsync")
    tmp.write_text(text)
    tmp.replace(path)


def edit_line(root: Path, rel: str, raw_line: str, fn) -> bool:
    """the item line in `rel` -> fn(line) (None = delete) · exact line first, else the open line with the same
    title if there is only one (never one in a ✔️ section) · True when changed."""
    p = root / rel
    if not p.exists():
        return False
    lines, hit = p.read_text().splitlines(), False
    key_norm, done, idx, same = norm(title_of(raw_line, "")), False, None, []
    for i, raw in enumerate(lines):
        if SEC_RE.match(raw):
            done = "✔" in raw
            continue
        if raw == raw_line and not done:
            idx = i
            break
        if not done and ITEM_RE.match(raw) and norm(title_of(raw, "")) == key_norm:
            same.append(i)
    if idx is None and len(same) == 1:
        idx = same[0]
    out = []
    for i, raw in enumerate(lines):
        if i == idx:
            hit = True
            new = fn(raw)
            if new is not None:
                out.append(new)
        else:
            out.append(raw)
    if hit:
        _write(p, "\n".join(out) + "\n")
    return hit


def add_line(root: Path, area: str, line: str) -> str | None:
    """append under the area's `## 📆` (made when missing) -> the todo file's rel path."""
    import deck_lib as D
    rel = D.todo_rel(root, area)
    if not rel:
        return None
    p = root / rel
    text = p.read_text() if p.exists() else ""
    m = re.search(r"^(##+ .*📆.*)$", text, re.M)
    text = text[:m.end()] + f"\n{line}" + text[m.end():] if m else text.rstrip("\n") + f"\n\n## 📆\n{line}\n"
    _write(p, text)
    return rel


# ── calendar side ───────────────────────────────────────────────────────────
class CalDAVStore:
    """the calendars named in [cal] (calendar + route values) over CalDAV · all-day events only are written."""

    def __init__(self, cfg: dict):
        try:
            import caldav
            from icalendar import Calendar, Event
        except ImportError:
            sys.exit("calsync needs caldav + icalendar: pip install caldav icalendar  (or onething[cal])")
        self.Calendar, self.Event = Calendar, Event
        url, user = cfg.get("url"), cfg.get("user")
        pw = os.environ.get("ONETHING_CAL_PASS")
        if not pw and cfg.get("password_file"):
            pf = Path(str(cfg["password_file"])).expanduser()
            pw = pf.read_text().strip() if pf.is_file() else None
        if not (url and user and pw):
            sys.exit("calsync: set [cal] url + user in onething.toml and the password in ONETHING_CAL_PASS or password_file")
        self.client = caldav.DAVClient(url=url, username=user, password=pw)
        self.names = [cfg.get("calendar") or "personal", *dict(cfg.get("route") or {}).values()]
        self.names = list(dict.fromkeys(self.names))
        self.cals, self._ev = {}, {}

    def calendars(self) -> list:
        return [c.name for c in self.client.principal().calendars()]

    def _open(self):
        if not self.cals:
            have = {c.name: c for c in self.client.principal().calendars()}
            missing = [n for n in self.names if n not in have]
            if missing:
                raise LookupError(f"calendar not found: {', '.join(missing)} (have: {', '.join(have) or 'none'})")
            self.cals = {n: have[n] for n in self.names}
        return self.cals

    def events(self, lo: dt.date, hi: dt.date) -> dict:
        start, end = dt.datetime.combine(lo, dt.time.min), dt.datetime.combine(hi + dt.timedelta(days=1), dt.time.min)
        out = {}
        for name, cal in self._open().items():
            for e in cal.search(start=start, end=end, event=True, expand=False):
                for comp in e.icalendar_instance.walk("VEVENT"):
                    uid, dp = str(comp.get("UID", "")), comp.get("DTSTART")
                    if not uid or not dp:
                        continue
                    v = dp.dt
                    title = str(comp.get("SUMMARY", ""))
                    out[uid] = {"date": v.date() if isinstance(v, dt.datetime) else v, "title": title, "cal": name,
                                "frozen": FROZEN in title or comp.get("RRULE") is not None}
                    self._ev[uid] = (e, comp)
        return out

    def get(self, uid: str) -> dict | None:
        """one event by UID, any date (a remembered event missing from the window: moved far, or really deleted?)."""
        for name, cal in self._open().items():
            try:
                e = cal.event_by_uid(uid)
            except Exception as x:                               # noqa: BLE001
                # "gone" = the not-found class or a real status 404 only. Never the message text, never a generic
                # ResponseError: a 401/403/500 read as "deleted on the phone" would propose deleting the todo line.
                status = getattr(getattr(x, "response", None), "status_code", None) or getattr(x, "status", None)
                if type(x).__name__ in ("NotFoundError", "NotFound") or (isinstance(status, int) and status == 404):
                    continue
                raise
            for comp in e.icalendar_instance.walk("VEVENT"):
                v, title = comp["DTSTART"].dt, str(comp.get("SUMMARY", ""))
                self._ev[uid] = (e, comp)
                return {"date": v.date() if isinstance(v, dt.datetime) else v, "title": title, "cal": name,
                        "frozen": FROZEN in title or comp.get("RRULE") is not None}
        return None

    def create(self, cal: str, title: str, day: dt.date) -> str:
        uid = f"{uuid.uuid4()}@onething"
        c = self.Calendar()
        c.add("prodid", "-//onething calsync//EN")
        c.add("version", "2.0")
        ev = self.Event()
        ev.add("uid", uid)
        ev.add("summary", title)
        ev.add("dtstart", day)
        ev.add("dtend", day + dt.timedelta(days=1))
        ev.add("dtstamp", dt.datetime.now(dt.timezone.utc))
        c.add_component(ev)
        self._open()[cal].save_event(c.to_ical().decode())
        return uid

    def move(self, uid: str, day: dt.date):
        e, comp = self._ev[uid]
        timed = isinstance(comp["DTSTART"].dt, dt.datetime)
        old = comp["DTSTART"].dt
        new = dt.datetime.combine(day, old.timetz()) if timed else day
        span = (comp["DTEND"].dt - old) if comp.get("DTEND") else dt.timedelta(days=1)
        comp["DTSTART"].dt = new
        if comp.get("DTEND"):
            comp["DTEND"].dt = new + span
        e.save()

    def retitle(self, uid: str, title: str):
        e, comp = self._ev[uid]
        comp["SUMMARY"] = title
        e.save()

    def delete(self, uid: str):
        self._ev[uid][0].delete()


# ── the sync ────────────────────────────────────────────────────────────────
def state_path() -> Path:
    return kitconf.WORK / "calsync.json"


def load_state(p: Path) -> dict:
    try:
        return json.loads(p.read_text())
    except (OSError, ValueError):
        return {}


def plan(local: dict, frozen: set, cal: dict, state: dict, amap: dict, existing: set, lo=None, hi=None, private=False) -> dict:
    """pure: both sides + the remembered pairs -> the changes, by kind · nothing is written here.
    lo..hi = the window both sides were read for: a date outside it is left alone, never read as a delete
    (the calendar was not asked about it)."""
    inside = lambda d: d is not None and (lo is None or lo <= d) and (hi is None or d <= hi)  # noqa: E731
    P = {k: [] for k in ("create", "cal_move", "cal_retitle", "cal_delete",
                         "todo_add", "todo_move", "todo_delete", "phone_retitle", "conflict", "link", "held")}
    done_u = set()
    line_of, open_lines, held = pair_lines(local, state, cal)
    P["held"] = [(local[k]["title"], why) for k, why in held.items() if private or not is_private(k[0])]
    for uid, s in list(state.items()):
        key = (s.get("area"), s.get("norm"))
        sdate = dt.date.fromisoformat(s["date"]) if s.get("date") else None
        in_c, in_l = uid in cal, uid in line_of
        if key in frozen or key in held or (in_c and cal[uid]["frozen"]) or (not private and is_private(key[0])) or (not in_c and not (inside(sdate) and (not in_l or inside(line_of[uid]["date"])))):
            done_u.add(uid)                           # frozen, ambiguous, or out of the window: not ours to judge
            continue
        if in_c and in_l:
            done_u.add(uid)
            c, l = cal[uid], line_of[uid]
            if norm(c["title"]) != s.get("norm"):
                P["phone_retitle"].append((uid, l, c))
            elif c["title"].strip() != l["title"]:
                P["cal_retitle"].append((uid, c, l["title"]))
            if l["date"] != sdate and c["date"] == sdate:
                P["cal_move"].append((uid, c, l["date"]))
            elif c["date"] != sdate and l["date"] == sdate:
                P["todo_move"].append((uid, l, c["date"]))
            elif l["date"] != c["date"]:
                P["conflict"].append((uid, l, c))
        elif in_c:
            done_u.add(uid)
            P["cal_delete"].append((uid, cal[uid]))            # line gone (or un-📆'd) locally
        elif in_l:
            P["todo_delete"].append((uid, line_of[uid]))       # event deleted on the phone
        else:
            P["link"].append((uid, None))                      # gone both sides: forget it
    free = {u: c for u, c in cal.items() if u not in state and u not in done_u and not c["frozen"]}
    tracked = {(s.get("area"), s.get("norm")) for s in state.values()}
    for key, l in open_lines:
        if key in frozen or not inside(l["date"]):
            continue

        def untracked(area, key=key, l=l):
            hits = [u for u, c in free.items() if area_of_title(c["title"], amap) == area and norm(c["title"]) == key[1]]
            same = [u for u in hits if free[u]["date"] == l["date"]]
            # a title in several lines or events: only the same day proves the pair (else one appointment moves onto another)
            alone = len(hits) == 1 and not local[key].get("twins") and key not in tracked
            return same[0] if same else hits[0] if alone else None
        hit = untracked(key[0]) or untracked(None)
        if hit:
            c = free.pop(hit)
            done_u.add(hit)
            # remember the CALENDAR's date + title: the move / rename below updates them only once it lands,
            # so a capped or failed write is retried next run instead of reading as "moved on the phone"
            P["link"].append((hit, {"date": c["date"].isoformat(), "norm": key[1], "area": key[0],
                                    "title": c["title"], "source": l["source"]}))
            if c["date"] != l["date"]:
                P["cal_move"].append((hit, c, l["date"]))
            if c["title"].strip() != l["title"]:
                P["cal_retitle"].append((hit, c, l["title"]))
        else:
            P["create"].append((key, l))
    for uid, c in free.items():
        area = area_of_title(c["title"], amap)
        if area and not (not private and is_private(area)) and norm(c["title"]) not in existing:
            P["todo_add"].append((uid, area, c))
    return P


def all_norms(root: Path) -> set:
    return {norm(title_of(raw, "")) for f in todo_files(root) for raw in f.read_text(errors="ignore").splitlines()
            if ITEM_RE.match(raw)}


CHANGES = ("create", "cal_move", "cal_retitle", "cal_delete", "todo_add", "todo_move", "todo_delete")


def n_changes(P) -> int:
    return sum(len(P[k]) for k in CHANGES)


def render(P) -> str:
    md = lambda d: f"@{d:%m%d}"  # noqa: E731
    L = []
    rows = [("create", "calendar, new", lambda x: f"+ {md(x[1]['date'])} {x[1]['title']}"),
            ("cal_move", "calendar, move", lambda x: f"~ {x[1]['title']} -> {md(x[2])}"),
            ("cal_retitle", "calendar, rename", lambda x: f"~ {x[1]['title']} -> {x[2]}"),
            ("cal_delete", "calendar, delete (line gone from the todo)", lambda x: f"- {md(x[1]['date'])} {x[1]['title']}"),
            ("todo_add", "todo, new line under ## 📆", lambda x: f"+ {md(x[2]['date'])} {x[2]['title']}  ({x[1]})"),
            ("todo_move", "todo, move", lambda x: f"~ {x[1]['title']} -> {md(x[2])}  ({x[1]['source']})"),
            ("todo_delete", "todo, remove (event deleted on the calendar)", lambda x: f"- {x[1]['title']}  ({x[1]['source']})"),
            ("phone_retitle", "renamed on the calendar: edit the line by hand", lambda x: f"! {x[1]['title']} -> {x[2]['title']}  ({x[1]['source']})"),
            ("conflict", "changed on both sides: skipped", lambda x: f"! {x[1]['title']}: todo {md(x[1]['date'])} · calendar {md(x[2]['date'])}"),
            ("held", "same title more than once: not synced, add a word to one of them", lambda x: f"! {x[0]}: {x[1]}")]
    for k, head, fmt in rows:
        if P[k]:
            L.append(f"{head} ({len(P[k])}):")
            L += ["  " + fmt(x) for x in P[k]]
    return "\n".join(L) if L else "todo ⬄ calendar in step ✔️"


def to_json(P) -> str:
    def j(x):
        if isinstance(x, dt.date):
            return x.isoformat()
        if isinstance(x, dict):
            return {k: j(v) for k, v in x.items() if k not in ("raw",)}
        if isinstance(x, (list, tuple)):
            return [j(v) for v in x]
        return x
    return json.dumps({k: j(v) for k, v in P.items() if k != "link"}, ensure_ascii=False, indent=1)


def date_tag(d: dt.date, today: dt.date, long: bool = False) -> str:
    """@MMDD when it reads back as the same date (year rule in resolve), else @YYMMDD."""
    return f"@{d:%y%m%d}" if long or resolve(f"{d:%m%d}", today) != d else f"@{d:%m%d}"


def apply(P, store, root: Path, state: dict, cfg: dict, pace=None, cap=None, sleep=time.sleep, out=print, today=None) -> dict:
    """calendar writes first (paced, capped: rerun to continue), then the todo files · a failed write warns, never aborts."""
    pace = float(cfg.get("pace", 1.0) if pace is None else pace)
    cap = int(cfg.get("max_writes", 25) if cap is None else cap)
    route, default = dict(cfg.get("route") or {}), cfg.get("calendar") or "personal"
    today = today or dt.date.today()
    n, failed = 0, []

    def write(fn, label):
        nonlocal n
        if n >= cap:
            return None
        try:
            fn()
        except Exception as e:                                   # noqa: BLE001
            failed.append(label)
            out(f"  ✗ {label}: {type(e).__name__}: {e}")
            return False
        n += 1
        if pace:
            sleep(pace)
        return True

    for uid, rec in P["link"]:
        if rec is None:
            state.pop(uid, None)
        else:
            state[uid] = rec
    for key, l in P["create"]:
        cal = route.get(key[0]) or route.get(key[0].split("/")[-1]) or default
        box = {}
        if write(lambda: box.setdefault("uid", store.create(cal, l["title"], l["date"])), f"create {l['title']}"):
            state[box["uid"]] = {"date": l["date"].isoformat(), "norm": key[1], "area": key[0], "title": l["title"], "source": l["source"]}
            out(f"  calendar +: {l['date']:%m%d} {l['title']} [{cal}]")
    for uid, c, d in P["cal_move"]:
        if write(lambda: store.move(uid, d), f"move {c['title']}"):
            if uid in state:
                state[uid]["date"] = d.isoformat()
            out(f"  calendar ~: {c['title']} -> {d:%m%d}")
    for uid, c, t in P["cal_retitle"]:
        if write(lambda: store.retitle(uid, t), f"rename {c['title']}"):
            if uid in state:
                state[uid]["title"] = t
            out(f"  calendar ~: {c['title']} -> {t}")
    for uid, c in P["cal_delete"]:
        if write(lambda: store.delete(uid), f"delete {c['title']}"):
            state.pop(uid, None)
            out(f"  calendar -: {c['title']}")
    if n >= cap and n_changes(P):
        out(f"  ⏸ {cap} calendar writes this run: run again to continue")
    for uid, area, c in P["todo_add"]:
        rel = add_line(root, area, f"- {date_tag(c['date'], today)} {c['title']}")
        if rel:
            state[uid] = {"date": c["date"].isoformat(), "norm": norm(c["title"]), "area": area, "title": c["title"], "source": rel}
            out(f"  todo +: {c['title']} -> {rel}")
    for uid, l, d in P["todo_move"]:
        dm = DATE_RE.search(l["raw"])
        new = l["raw"][:dm.start()] + date_tag(d, today, len(dm.group(1)) == 6) + l["raw"][dm.end():]
        if edit_line(root, l["source"], l["raw"], lambda _r: new):
            state[uid]["date"] = d.isoformat()
            out(f"  todo ~: {l['title']} -> {d:%m%d}")
    for uid, l in P["todo_delete"]:
        if edit_line(root, l["source"], l["raw"], lambda _r: None):
            state.pop(uid, None)
            out(f"  todo -: {l['title']}")
    return {"writes": n, "failed": failed}


def run(root: Path, store, cfg: dict, do_apply=False, today=None, state_file: Path = None, out=print, **kw) -> dict:
    """read both sides -> plan -> (apply) · calendar unreachable = stop, todo files untouched."""
    today = today or dt.date.today()
    state_file = state_file or state_path()
    local, frozen = local_items(root, today, bool(cfg.get("private", False)))
    try:
        lo, hi = today - dt.timedelta(days=1), today + dt.timedelta(days=int(cfg.get("days", 90)))
        cal = store.events(lo, hi)
        state = load_state(state_file)
        for uid, s in state.items():                             # remembered + in the window but not returned:
            d = s.get("date")                                    # moved past the window on the phone, or deleted?
            if uid not in cal and d and lo <= dt.date.fromisoformat(d) <= hi:
                e = store.get(uid)
                if e:
                    cal[uid] = e
    except Exception as e:                                       # noqa: BLE001
        out(f"calsync: calendar unreachable ({type(e).__name__}: {e}) · nothing changed")
        return {"ok": False}
    P = plan(local, frozen, cal, state, areas(), all_norms(root), lo, hi, bool(cfg.get("private", False)))
    out(render(P))
    res = {"ok": True, "plan": P, "changes": n_changes(P)}
    if do_apply and (n_changes(P) or P["link"]):
        res.update(apply(P, store, root, state, cfg, out=out, today=today, **kw))
        state_file.parent.mkdir(parents=True, exist_ok=True)
        state_file.write_text(json.dumps(state, indent=1, ensure_ascii=False))
    elif n_changes(P):
        out("\n(dry run · `calsync --apply` writes it)")
    return res


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="calsync", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-a", "--apply", action="store_true", help="write the changes (default: show them)")
    ap.add_argument("-c", "--check", action="store_true", help="connect and list the calendars")
    ap.add_argument("-j", "--json", action="store_true", help="planned changes as json (read-only)")
    ap.add_argument("-r", "--root", type=Path, default=kitconf.ROOT, help="markdown root (default: onething.toml root)")
    ap.add_argument("-V", "--version", action="version", version=f"calsync {VERSION}")
    a = ap.parse_args(argv)
    cfg = dict(kitconf.CAL)
    if not cfg.get("url"):
        print("calsync: no [cal] section in onething.toml (see `calsync --help` · Setup)")
        return 2
    store = CalDAVStore(cfg)
    if a.check:
        try:
            names = store.calendars()
        except Exception as e:                                   # noqa: BLE001
            print(f"✗ {type(e).__name__}: {e}")
            return 1
        print("calendars: " + ", ".join(names))
        miss = [n for n in store.names if n not in names]
        print("✔️ the ones in onething.toml exist" if not miss else f"✗ missing: {', '.join(miss)}")
        return 1 if miss else 0
    if a.json:
        res = run(a.root, store, cfg, out=lambda *_: None)
        print(to_json(res["plan"]) if res["ok"] else '{"error": "calendar unreachable"}')
        return 0 if res["ok"] else 1
    res = run(a.root, store, cfg, do_apply=a.apply)
    return 0 if res["ok"] and not res.get("failed") else 1


if __name__ == "__main__":
    sys.exit(main())

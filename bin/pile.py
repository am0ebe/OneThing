#!/usr/bin/env python3
"""pile — one ranked list: what to do next, highest impact first.

How to use:
  type   `pile`           -> top 10, one screen · go top to bottom, stop anywhere
  read   🔥 = has a date within 7 days · 🗳️ = unblocks the most per minute · accept = your verdict
         ⚡ = a time estimate, nothing waits on it · 🚫 not today = dated further out
  answer open the item's todo line and decide · the list re-ranks on the next run

Why: triage = capture, classify, dedupe, prioritize, assign. This tool does the prioritize step.
What: reads the todo files under the onething root · read-only.
Score (tags on the item line, never guessed):
  ⏰ @MMDD  deadline (or any @MMDD on a `## 📆` line) within 7 days  -> 🔥 group, soonest first
  ⭐        long-term value (leading moji, or 🔥)                    -> value +3
  🔓N       unblocks N agent items                                   -> value +N
  ⏱N       costs you N minutes (⏱2h works · prose `N min` = fallback) -> rank = value / minutes
  ⏱ only    ⏱N but no value (nothing waits on it) -> ⚡ cheap group, shortest first; fills the top 10 only if room
  missing   no ⏱ -> "unranked", never silently low · tie = oldest @MMDD stamp first

Examples:
  pile                   top 10 for the owner
  pile -w, --why         + the score parts per item (path:line)
  pile -q, --quick       list the cheap items (⏱ set, nothing waits), shortest first
  pile -u, --unranked    list the unranked items (which tag each one lacks)
  pile -p, --project garden   next agent items of one project or area (deadline, doing, strong, star, backlog order)
  pile -j, --json        same data as json
  pile -n, --num 20      more rows
  pile -P, --private     show titles of private areas (your own terminal only)
"""
# cli_lint: dflt-ok bare run = print the ranked list · read-only, writes nothing
import argparse
import datetime as dt
import json
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
import kitconf  # noqa: E402
import tags  # noqa: E402

VERSION = "0.1"
ROOT = kitconf.ROOT

DEADLINE = re.compile(r"(?:⏰|🔥)\s*@(\d{4})\b")
ANYDATE = re.compile(r"@(\d{4})\b")
MINUTES = re.compile(r"⏱\s*(\d+)\s*(h|m|min)?\b")
PROSE_MIN = re.compile(r"\b(\d{1,3})\s?min\b")
GATED = re.compile(r"🔓\s*(\d+)")
HORIZON = 7                       # days: dated within this = fire group
STAR_W = 3                        # ⭐ = worth 3 unblocked agent items
ACC = tags.ACCEPT                 # accept moji = one place: tags.ACCEPT
QUOTA = (("🔥", 4), ("🗳️", 4), (ACC, 2), ("⚡", 0))   # top-10 fill, leftovers flow down the list (⚡ = only spare room)
GROUPS = {"🔥": "has a date", "🗳️": "unblocks most per minute", ACC: "your verdict · look when you feel like it",
          "⚡": "cheap · nothing waits"}
UNRANKED = ("?⏱", "?why")
SEC_ORDER = {"⏳": 0, "‼️": 1, "📆": 1, "👀": 2, "🔵": 3}


def _deck(D=None):
    """the todo parser lives in deck_lib.py (plain import; bin/ is already on sys.path)."""
    if D is not None:
        return D
    import deck_lib
    return deck_lib


def is_priv(area):
    return area.split("/")[0] in tags.PRIVATE_AREAS


def is_project(area):
    return area.startswith(kitconf.PROJECTS_DIR + "/")


def led_by(lead, who):
    """True when the item's leading moji run starts with one of the `who` moji."""
    return lead.lstrip().startswith(tuple(who))


def to_date(mmdd: str, today: dt.date):
    """@MMDD -> date · more than 120 days in the past = next year (a January deadline filed in November)."""
    try:
        d = dt.date(today.year, int(mmdd[:2]), int(mmdd[2:]))
    except ValueError:
        return None
    return d.replace(year=d.year + 1) if (today - d).days > 120 else d


def deadline(t, subs, sec, today):
    """earliest ⏰ @MMDD on the line + its open sub-lines · on a `## 📆` line any @MMDD counts."""
    lines = [t] + [s for s in subs if "✔" not in s and not s.startswith(("- [x]", "- [X]"))]
    hits = [m for ln in lines for m in DEADLINE.findall(ln)]
    if sec == "📆":
        hits += ANYDATE.findall(t)[:1]
    ds = [d for d in (to_date(h, today) for h in hits) if d]
    return min(ds) if ds else None


def minutes(t):
    """-> (minutes, source) · the ⏱N tag first, prose `N min` on the item line = fallback."""
    m = MINUTES.search(t)
    if m:
        return int(m.group(1)) * (60 if m.group(2) == "h" else 1), "⏱"
    m = PROSE_MIN.search(t)
    return (int(m.group(1)), "prose") if m else (None, None)


def stamp(t, today):
    """oldest @MMDD that is not a deadline = when it was filed (tie-break: oldest first)."""
    clean = DEADLINE.sub("", t)
    ds = [d for d in (to_date(h, today) for h in ANYDATE.findall(clean)) if d and d <= today]
    return min(ds) if ds else None


def _line_of(lines, t):
    want = "- " + t
    return next((i + 1 for i, ln in enumerate(lines) if ln.startswith(want)), None)


def collect(root: Path, D, today: dt.date) -> list:
    """every open item on the owner's plate (+ agent items, for --project) -> [dict] · 1 row per item."""
    out = []
    for f in D.todo_files(root):
        area = D.area_of(f, root)
        if not area:
            continue
        rel = str(f.relative_to(root))
        lines = f.read_text(errors="ignore").splitlines()
        for n, (sec, t, subs) in enumerate(D.blocks(f)):
            if sec is None or sec in D.DONE or sec == D.IDEA or sec.startswith("🏔") or t.startswith("🔁"):
                continue
            if sec not in D.OPEN:
                continue
            lead = D.LEAD.match(t).group(0)
            st = D.status(sec, t)
            kind = D.kind_of(t, subs, sec)
            dl = deadline(t, subs, sec, today)
            star = "⭐" in lead or "🔥" in lead
            bot = led_by(lead, tags.OTHERS[:1])
            others = led_by(lead, tags.OTHERS)
            if is_project(area):
                mine = bool(kind) or tags.OWNER in lead
            else:
                mine = bool(kind) or (not others and (st in ("⏳", "‼️", "📆") or dl is not None or star))
            mins, msrc = minutes(t)
            g = GATED.search(t)
            out.append(dict(area=area, path=rel, line=_line_of(lines, t), text=t, sec=st, kind=kind,
                            mine=mine, bot=bot, deadline=dl, star=star, gated=int(g.group(1)) if g else 0,
                            minutes=mins, minutes_src=msrc, stamp=stamp(t, today), order=n,
                            url=D.frag_url(rel, D.drop_kind(t)), priv=is_priv(area)))
    return out


def classify(r, today):
    """-> group key: 🔥 · 🗳️ · accept · later · ⚡ (⏱ but nothing waits) · ?⏱ (has a value, no minutes) · ?why (no tag)."""
    if r["deadline"]:
        r["days"] = (r["deadline"] - today).days
        return "🔥" if r["days"] <= HORIZON else "later"
    r["value"] = STAR_W * r["star"] + r["gated"]
    if r["value"]:
        if not r["minutes"]:
            return "?⏱"
        r["score"] = round(r["value"] / r["minutes"], 3)
        return "🗳️"
    if r["kind"] == ACC:
        return ACC
    return "⚡" if r["minutes"] else "?why"


def _old(r):
    return r["stamp"] or dt.date.max


SORT = {
    "🔥": lambda r: (r["deadline"], not r["star"], r["minutes"] or 10 ** 6, _old(r)),
    "🗳️": lambda r: (-r["score"], _old(r)),
    ACC: lambda r: (r["minutes"] is None, r["minutes"] or 0, _old(r)),
    "later": lambda r: (r["deadline"], _old(r)),
    "⚡": lambda r: (r["minutes"], _old(r)),
    "?⏱": lambda r: (-r["value"], _old(r)),
    "?why": lambda r: (_old(r), r["order"]),
}


def rank(root: Path = None, D=None, today=None, n=10) -> dict:
    """the owner's pile -> {top: [rows with group + rank], groups: {key: [rows]}} · dedupe = same path + text."""
    root = root or ROOT
    D = _deck(D)
    today = today or dt.date.today()
    seen, rows = set(), []
    for r in collect(root, D, today):
        k = (r["path"], r["text"])
        if r["mine"] and k not in seen:
            seen.add(k)
            rows.append(r)
    groups = {g: [] for g in ("🔥", "🗳️", ACC, "⚡", "later", "?⏱", "?why")}
    for r in rows:
        r["group"] = classify(r, today)
        groups[r["group"]].append(r)
    for g, key in SORT.items():
        groups[g].sort(key=key)
    top, left = [], {g: list(groups[g]) for g, _ in QUOTA}
    for g, q in QUOTA:                               # quota pass, then leftovers in group order
        top += [left[g].pop(0) for _ in range(min(q, len(left[g])))]
    for g, _ in QUOTA:
        while left[g] and len(top) < n:
            top.append(left[g].pop(0))
    top = [dict(r) for r in top[:n]]
    order = {g: i for i, (g, _) in enumerate(QUOTA)}
    top.sort(key=lambda r: (order[r["group"]], SORT[r["group"]](r)))
    for i, r in enumerate(top, 1):
        r["rank"] = i
    return {"at": dt.datetime.now().strftime("%m%d %H:%M"), "today": today, "top": top, "groups": groups}


def project_rank(root: Path, project: str, D=None, today=None, n=10) -> list:
    """next agent items of one project (or area): deadline within 7 days, then doing, strong, star, backlog order."""
    root = root or ROOT
    D = _deck(D)
    today = today or dt.date.today()
    want = {project, f"{kitconf.PROJECTS_DIR}/{project}"}
    rows = [r for r in collect(root, D, today) if r["area"] in want and r["bot"] and r["sec"] != "👀"]
    for r in rows:
        r["days"] = (r["deadline"] - today).days if r["deadline"] else None
    rows.sort(key=lambda r: (not (r["days"] is not None and r["days"] <= HORIZON), r["deadline"] or dt.date.max,
                             SEC_ORDER.get(r["sec"], 4), not r["star"], r["order"]))
    return rows[:n]


# ── output ──────────────────────────────────────────────────────────────────
def _clean(t, w):
    t = re.sub(r"\[🔗\s*([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\*\*|`|~~|<[^>]+>", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t if len(t) <= w else t[: w - 1].rstrip() + "…"


def title(r, priv=False):
    """private areas show no text and no path (counts + score parts only) unless -P."""
    return f"🔒 {r['area']} item" if r["priv"] and not priv else r["text"]


def tags_of(r):
    """short score chips: ⏰ 2d · ⭐ · 🔓3 · ⏱10 (? = missing)."""
    c = []
    if r.get("days") is not None:
        d = r["days"]
        c.append("⏰ " + ("today" if d == 0 else f"{-d}d late" if d < 0 else f"{d}d"))
    if r["star"]:
        c.append("⭐")
    if r["gated"]:
        c.append(f"🔓{r['gated']}")
    c.append(f"⏱{r['minutes']}" if r["minutes"] else "⏱?")
    return " ".join(c)


def why(r, priv=False):
    v = []
    if r.get("days") is not None:
        v.append(f"deadline {r['deadline']:%m%d} ({r['days']} d)")
    if r["star"]:
        v.append(f"⭐ +{STAR_W}")
    if r["gated"]:
        v.append(f"🔓 +{r['gated']}")
    v.append(f"⏱ {r['minutes']} ({r['minutes_src']})" if r["minutes"] else "⏱ missing")
    if "score" in r:
        v.append(f"= {r['score']}/min")
    if r["stamp"]:
        v.append(f"filed {r['stamp']:%m%d}")
    where = "🔒" if r["priv"] and not priv else f"{r['path']}{':' + str(r['line']) if r['line'] else ''}"
    return "   why: " + " · ".join(v) + f" · {where}"


def label(r):
    return r["area"].split("/")[-1]


def counts(G) -> tuple:
    """-> (ranked, cheap, unranked) · cheap = ⏱ set and nothing waits = its own group, not "unranked"."""
    return sum(len(G[g]) for g in ("🔥", "🗳️", ACC)), len(G["⚡"]), sum(len(G[g]) for g in UNRANKED)


def render(res, w=False, unranked=False, priv=False, width=100, quick=False) -> str:
    G = res["groups"]
    nr, nq, nu = counts(G)
    L = [f"🗂️ pile @{res['at']} · top {len(res['top'])} of {nr} ranked · ⚡ {nq} cheap · {nu} unranked"]
    cur = None
    for r in res["top"]:
        if r["group"] != cur:
            cur = r["group"]
            L.append(f"{cur} {GROUPS[cur]}")
        head = f"{r['rank']:>2}. {tags_of(r)} · {label(r)} · "
        L.append(head + _clean(title(r, priv), max(30, width - len(head))))
        if w:
            L.append(why(r, priv))
    if nq:
        sh = G["⚡"][0]
        L.append(f"⚡ cheap · nothing waits {nq}: shortest ⏱{sh['minutes']} {label(sh)} · "
                 + _clean(title(sh, priv), 40) + " -> `pile -q`")
    if quick:
        L += [f"   - ⏱{r['minutes']} · {label(r)} · " + _clean(title(r, priv), width - 16) for r in G["⚡"]]
    L.append(f"❔ unranked {nu}: {len(G['?⏱'])} need ⏱N (has a value) · {len(G['?why'])} no tag (⏱N + ⭐ · 🔓N · ⏰ @MMDD)"
             " -> `pile -u` · tag on the item line: `⏱10 🔓3`")
    if unranked:
        for g, lab in (("?⏱", "need ⏱N (has a value)"), ("?why", "no tag")):
            if G[g]:
                L.append(f"  {lab}")
                L += [f"   - {label(r)} · " + _clean(title(r, priv), width - 12) for r in G[g]]
    lat = G["later"]
    if lat:
        nx = lat[0]
        L.append(f"🚫 not today: {len(lat)} dated > {HORIZON} d · next @{nx['deadline']:%m%d} {label(nx)} · "
                 + _clean(title(nx, priv), 50))
    return "\n".join(L)


def render_project(rows, project, w=False, width=100, priv=False) -> str:
    owner = tags.OTHERS[0]
    if not rows:
        return f"{owner} pile -p {project}: no open {owner} items (owner moji {owner} first on the line)"
    L = [f"{owner} pile -p {project} · next {len(rows)}"]
    for i, r in enumerate(rows, 1):
        c = [r["sec"]] + ([f"⏰ {r['days']}d"] if r["days"] is not None else []) + (["⭐"] if r["star"] else [])
        head = f"{i:>2}. {' '.join(c)} · "
        L.append(head + _clean(title(r, priv), width - len(head)))
        if w and not (r["priv"] and not priv):
            L.append(f"   {r['path']}:{r['line']}")
    return "\n".join(L)


def _json_row(r, priv):
    hide = r["priv"] and not priv
    out = {k: r.get(k) for k in ("rank", "group", "area", "sec", "kind", "days", "star", "gated", "minutes",
                                 "minutes_src", "value", "score")}
    out.update(text=title(r, priv), path=None if hide else r["path"], line=None if hide else r["line"],
               url=None if hide else r["url"], deadline=f"{r['deadline']:%Y-%m-%d}" if r["deadline"] else None,
               priv=r["priv"])
    return out


def to_json(res, priv=False) -> str:
    G = res["groups"]
    return json.dumps({"at": res["at"], "top": [_json_row(r, priv) for r in res["top"]],
                       "quick": [_json_row(r, priv) for r in G["⚡"]],
                       "unranked": [_json_row(r, priv) for g in UNRANKED for r in G[g]],
                       "later": [_json_row(r, priv) for r in G["later"]],
                       "ranked": counts(G)[0]}, ensure_ascii=False, indent=1)


def board_rows(root: Path = None, D=None, n=10) -> tuple:
    """board's first card -> ([(text, url or None)], cheap count, unranked count) · private = no text, no url."""
    res = rank(root, D, n=n)
    rows = [(f"{r['group']} {tags_of(r)} · {label(r)} · {title(r)}", None if r["priv"] else r["url"]) for r in res["top"]]
    _, nq, nu = counts(res["groups"])
    return rows, nq, nu


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="pile", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-w", "--why", action="store_true", help="+ score parts per item (path:line)")
    ap.add_argument("-q", "--quick", action="store_true", help="list the cheap items (⏱ set, nothing waits)")
    ap.add_argument("-u", "--unranked", action="store_true", help="list the unranked items")
    ap.add_argument("-p", "--project", metavar="NAME", help="next agent items of one project (or area code)")
    ap.add_argument("-j", "--json", action="store_true", help="json out")
    ap.add_argument("-n", "--num", type=int, default=10, help="rows (default 10)")
    ap.add_argument("-P", "--private", action="store_true", help="show titles of private areas (your terminal only)")
    ap.add_argument("-r", "--root", type=Path, default=ROOT, help="markdown root (default: onething.toml root)")
    ap.add_argument("-V", "--version", action="version", version=f"pile {VERSION}")
    a = ap.parse_args(argv)
    width = shutil.get_terminal_size((100, 20)).columns
    if a.project:
        proj = a.project.removeprefix(kitconf.PROJECTS_DIR + "/")
        rows = project_rank(a.root, proj, n=a.num)
        if a.json:
            print(json.dumps([_json_row(r, a.private) for r in rows], ensure_ascii=False, indent=1))
        else:
            print(render_project(rows, proj, a.why, width, a.private))
        return 0
    res = rank(a.root, n=a.num)
    print(to_json(res, a.private) if a.json else render(res, a.why, a.unranked, a.private, width, a.quick))
    return 0


if __name__ == "__main__":
    sys.exit(main())

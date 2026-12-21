#!/usr/bin/env python3
"""today — the one thing to do, then at most nine more. One screen, nothing else.

Why: a long backlog is noise on a tired day. This shows the most important open line,
then a few behind it, and leaves everything else where it is: in the files, out of sight.
What: reads the todo files under the onething root (same items and tags as `onething next`) · read-only.
How it picks (tags on the item line, never guessed):
  1. due     ⏰ @MMDD today or within 7 days                    soonest first, ⭐ first on a tie
             then over by up to 7 days                          most recent first (still worth saving)
  2. worth   value per minute: ⭐ = 3, 🔓N = N, divided by ⏱N    highest first
  3. doing   in ## ⏳ (or ‼️ · ## 📆)                             ⭐ first, then file order
  4. worth   has a value, no ⏱ yet                              highest value first
  5. verdict an agent's work waits for your look                 shortest first
  6. cheap   ⏱ set, nothing waits on it                          shortest first
  Over by more than 7 days = not urgent any more: it ranks like any other item, marked "was due".
  Dated further out than 7 days, or no tag at all = not today.

Examples:
  today                  the one + nine
  today -n 3             the one + two
  today -j, --json       same data as json
  today -P, --private    show titles of private areas (your own terminal only)
"""
# cli_lint: dflt-ok bare run = print today's list · read-only, writes nothing
import argparse
import datetime as dt
import json
import re
import shutil
import sys
import textwrap
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
import kitconf  # noqa: E402
import pile  # noqa: E402

VERSION = "0.1"
ROOT = kitconf.ROOT
N = 10
STALE = 7                         # days over a deadline before it stops counting as urgent
DOING = ("⏳", "‼️", "📆")
TIERS = ("due", "worth", "doing", "worth?", "verdict", "cheap")


def tier(r, today):
    """-> (tier index, sort key) · None = not today."""
    dl = r["deadline"]
    if dl:
        days = r["days"] = (dl - today).days
        if days > pile.HORIZON:
            return None
        if days >= -STALE:
            return 0, (days < 0, abs(days), not r["star"], r["minutes"] or 10 ** 6, pile._old(r))
        r["was_due"] = dl                              # long over: no longer shouts, ranks by value below
        r["days"] = None
    value = r["value"] = pile.STAR_W * r["star"] + r["gated"]
    if value and r["minutes"]:
        r["score"] = round(value / r["minutes"], 3)
        return 1, (-r["score"], pile._old(r))
    if r["sec"] in DOING:
        return 2, (not r["star"], -value, r["order"])
    if value:
        return 3, (-value, pile._old(r))
    if r["kind"] == pile.ACC:
        return 4, (r["minutes"] is None, r["minutes"] or 0, pile._old(r))
    if r["minutes"]:
        return 5, (r["minutes"], pile._old(r))
    return None


def pick(root: Path = None, D=None, today=None, n=N) -> dict:
    """-> {"one": row or None, "rest": [rows], "today": date} · same items as `pile` (the owner's open lines)."""
    root = root or ROOT
    D = pile._deck(D)
    today = today or dt.date.today()
    seen, rows = set(), []
    for r in pile.collect(root, D, today):
        k = (r["path"], r["text"])
        if not r["mine"] or k in seen:
            continue
        seen.add(k)
        t = tier(r, today)
        if t is not None:
            r["tier"], r["key"] = t
            rows.append(r)
    rows.sort(key=lambda r: (r["tier"], r["key"]))
    rows = rows[:max(n, 1)]
    for i, r in enumerate(rows, 1):
        r["rank"] = i
    return {"one": rows[0] if rows else None, "rest": rows[1:], "today": today}


# ── output ──────────────────────────────────────────────────────────────────
TAGS = re.compile(r"(?:⏰|🔥)\s*@\d{4}\b|⏰(?!\S)|⏱\s*\d+\s*(?:h|min|m)?\b|🔓\s*\d+")


def plain(r, priv=False, w=400):
    """item text without what the meta line already says: owner moji, ⏰ @MMDD, ⏱N, 🔓N, a leading ⭐."""
    t = pile.title(r, priv)
    if r["priv"] and not priv:
        return t
    t = TAGS.sub("", t)
    lead = re.match(r"^[\s" + re.escape("".join((kitconf.OWNER, *kitconf.OTHERS))) + "⭐️🔥]+", t)
    if lead:
        t = t[lead.end():]
    return pile._clean(t, w) or pile._clean(pile.title(r, priv), w)


def when(r):
    """gentle date words: due today · due in 3 d · 2 d over · was due 21 Nov."""
    if r.get("days") is not None:
        d = r["days"]
        return "due today" if d == 0 else f"due in {d} d" if d > 0 else f"{-d} d over"
    if r.get("was_due"):
        return f"was due {r['was_due']:%d %b}"
    return ""


def meta(r):
    """area · when · ⭐ · ⏱N — the few facts that explain the place in the list."""
    bits = [pile.label(r), when(r), "⭐" if r["star"] else "", f"⏱{r['minutes']}" if r["minutes"] else ""]
    return " · ".join(b for b in bits if b)


def render(res, priv=False, width=100) -> str:
    one = res["one"]
    head = f"🎯 today · {res['today']:%a %d %b}"
    if not one:
        return "\n".join([head, "", "   nothing is dated, in progress or tagged as worth it.",
                          "   pick anything you like, or rest."])
    w = max(40, min(width, 100))
    L = [head, ""]
    lines = textwrap.wrap(plain(one, priv), w - 6) or [""]
    L.append("   ▶ " + lines[0])
    L += ["     " + x for x in lines[1:3]]
    where = "" if one["priv"] and not priv else f"  ·  {one['path']}" + (f":{one['line']}" if one["line"] else "")
    L.append("     " + meta(one) + where)
    if res["rest"]:
        L += ["", "   then, only if there's room:"]
        for r in res["rest"]:
            m = meta(r)
            L.append(f"   {r['rank']:>2}  " + plain(r, priv, max(20, w - len(m) - 10)) + f"   {m}")
    L += ["", "   everything else can wait — it stays in the files."]
    return "\n".join(L)


def _json_row(r, priv):
    hide = r["priv"] and not priv
    return {"rank": r["rank"], "tier": TIERS[r["tier"]], "text": plain(r, priv), "area": r["area"],
            "when": when(r), "star": r["star"], "minutes": r["minutes"], "priv": r["priv"],
            "path": None if hide else r["path"], "line": None if hide else r["line"], "url": None if hide else r["url"]}


def to_json(res, priv=False) -> str:
    return json.dumps({"today": f"{res['today']:%Y-%m-%d}",
                       "one": _json_row(res["one"], priv) if res["one"] else None,
                       "rest": [_json_row(r, priv) for r in res["rest"]]}, ensure_ascii=False, indent=1)


def html(res, D=None) -> str:
    """one raw html line for the today page (a blank line would end the md_in_html block) · private = no text, no link."""
    D = pile._deck(D)
    one = res["one"]
    if not one:
        return ('<div class="kb-today"><p class="kb-today-none">Nothing is dated, in progress or tagged as worth it. '
                'Pick anything you like, or rest.</p></div>')

    def link(r, cls):
        t = D.esc(plain(r, w=300))
        return f'<a class="{cls}" href="{D.esc(r["url"])}">{t}</a>' if r["url"] and not r["priv"] else f'<span class="{cls}">{t}</span>'

    out = ['<div class="kb-today">', '<p class="kb-today-k">the one</p>',
           f'<p class="kb-today-one">{link(one, "t")}</p>', f'<p class="kb-today-m">{D.esc(meta(one))}</p>']
    if res["rest"]:
        out.append('<p class="kb-today-k">then, only if there\'s room</p><ol class="kb-today-rest" start="2">')
        out += [f'<li>{link(r, "t")} <small>{D.esc(meta(r))}</small></li>' for r in res["rest"]]
        out.append("</ol>")
    out.append('<p class="kb-today-foot">Everything else can wait. It stays in the files.</p></div>')
    return "".join(out)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="today", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-n", "--num", type=int, default=N, help=f"rows including the one (default {N})")
    ap.add_argument("-j", "--json", action="store_true", help="json out")
    ap.add_argument("-P", "--private", action="store_true", help="show titles of private areas (your terminal only)")
    ap.add_argument("-r", "--root", type=Path, default=ROOT, help="markdown root (default: onething.toml root)")
    ap.add_argument("-V", "--version", action="version", version=f"today {VERSION}")
    a = ap.parse_args(argv)
    res = pick(a.root, n=a.num)
    print(to_json(res, a.private) if a.json else render(res, a.private, shutil.get_terminal_size((100, 20)).columns))
    return 0


if __name__ == "__main__":
    sys.exit(main())

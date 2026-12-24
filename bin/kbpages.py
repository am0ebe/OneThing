#!/usr/bin/env python3
"""kbpages — the generated overview pages mksite builds into the stage on every rebuild: today · board · map · dash.

Why: one page per question ("what waits on me?" · "where is everything?") that is always fresh and
     can't rot, because it is built from the todo files.
What: today = the one most important open line + at most nine more, nothing else (today.py)
      board = needs · wip · eval · ms · bl in one tabbed view, one card per area (+ pile + hygiene cards)
      map   = one island per area, one dot per open item (needs the site's kb_map.js)
      dash  = tiles -> board, doing per area, finite projects (see deck_lib.render_dash)
      mksite calls `gen_pages(root, stage)`, which writes today.md / board.md / map.md / dash.md into the stage
      (never into the md tree · a hand-written page of the same name in the tree wins)
      private areas (onething.toml `private_areas`) = counts only, never item text

Examples:
  kbpages.py -t | less          # today page md -> stdout
  kbpages.py -o | less          # board page md -> stdout
  kbpages.py -m | less          # map page md -> stdout
  kbpages.py -d | less          # dash page md -> stdout
  kbpages.py -g ~/notes -o      # another md tree

Flags: -t, --today · -o, --board · -m, --map · -d, --dash · -g, --root DIR · -h, --help · -V, --version
"""
from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path

VERSION = "1.0"
BIN = Path(__file__).resolve().parent
if str(BIN) not in sys.path:
    sys.path.insert(0, str(BIN))
import kbitems  # noqa: E402  (item key = the work view's handle on a todo line)
import kitconf  # noqa: E402
import tags  # noqa: E402
import deck_lib as D  # noqa: E402

ROOT = kitconf.ROOT
sys.dont_write_bytecode = True


def _load(name: str, path: Path):
    import importlib.machinery
    import importlib.util
    ldr = importlib.machinery.SourceFileLoader(name, str(path))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader(name, ldr))
    ldr.exec_module(mod)
    return mod


# ── board = needs · wip · eval · ms · bl in one view ────────────────────────
BOARD_TABS = (("needs", "📥", "needs", f"what only {D.OWNER} can move"), ("wip", "⏳", "wip", "in flight"),
              ("eval", "👀", "eval", "built, waits for a verdict"), ("ms", "🏔️", "ms", "milestones"),
              ("bl", "🔵", "bl", "backlog · top = committed"))
BOARD_N = 2                      # items per board card before "+N more" · box = 3 rows, css --kb-home-box


def board_homes(root: Path) -> tuple:
    """fixed homes: every area with a todo = 1 card spot in every tab, same place always (the eye learns where things live)
    -> (life areas in AREA_ORDER, projects A-Z, {area: todo rel}) · private areas = 1 shared spot at the end of life."""
    rel = {}
    for f in D.todo_files(root):
        a = D.area_of(f, root)
        if a and (a not in rel or f.name == f"todo_{a.split('/')[-1]}.md"):
            rel[a] = str(f.relative_to(root))
    proj = D.PROJ + "/"
    life = D.area_sort([a for a in rel if not a.startswith(proj) and not D.is_priv(a)])
    return life, sorted(a for a in rel if a.startswith(proj)), rel


def _board_panel(by: dict, todo: dict, priv: dict, what: str, moj: str, homes=None) -> tuple:
    """{area: [(txt, url)]} -> (panel html, total) = 1 summary line + life | projects card grids, 1 fixed spot per area
    (empty = dimmed 0 card) · the bar under the head = load vs the biggest pile in the tab."""
    tot = sum(map(len, by.values())) + sum(priv.values())
    life, proj, rel = homes or ([], [], {})
    pp = D.PROJ + "/"
    life = life + [a for a in D.area_sort(by) if not a.startswith(pp) and a not in life]    # area without a todo spot yet
    proj = proj + sorted(a for a in by if a.startswith(pp) and a not in proj)
    big = max(by, key=lambda a: len(by[a]), default=None)
    top = max([len(v) for v in by.values()] + [sum(priv.values()), 1])
    summ = f"{tot} {moj} · {sum(1 for a in by if by[a]) + (1 if sum(priv.values()) else 0)} areas · {what}" + (
        f" · biggest pile: {D.esc(D.label(big))} ({len(by[big])})" if big else "")

    def load(n):
        return f'<i class="kb-load" style="--l:{n / top:.2f}"></i>' if n else ""

    def home(a):
        r, n = todo.get(a) or rel.get(a), len(by.get(a, []))
        head = f'<a href="{D.esc(D.page_url(r))}">{D.esc(D.label(a))}</a>' if r else D.esc(D.label(a))
        return D.h_card(head, n, load(n) + (D.h_items(by[a], BOARD_N) if n else ""), "" if n else "empty")

    lc = [home(a) for a in life]
    pn, pl = sum(priv.values()), D.priv_label()
    if pl:
        lc.append(D.h_card(f"🔒 {pl}", pn, load(pn) + (f'<ul><li>{D.esc(" · ".join(f"{k} {v}" for k, v in sorted(priv.items())))}'
                                                      " · counts only</li></ul>" if pn else ""), "priv" + ("" if pn else " empty")))
    grp = "".join(f'<div class="kb-home"><p class="kb-home-h">{h}</p><div class="kb-cards">{"".join(cs)}</div></div>'
                  for h, cs in (("🌱 life", lc), ("🛠️ projects", [home(a) for a in proj])) if cs)
    # kb-home-sum = always one line (css): a summary that wraps to two lines in one tab only pushed every card down
    body = f'<p class="kb-sw-sum kb-home-sum">{summ}</p><div class="kb-homes">{grp}</div>'
    return body, tot


def render_board(root: Path = ROOT) -> str:
    D._TODOS[str(root)] = D.todo_files(root)                # 1 walk for all 5 tabs
    try:
        tabs = []
        rows, priv = D.gather_needs(root)
        order = {k: i for i, (k, _) in enumerate(D.NEEDS)}
        by, todo = {}, {}
        for k, a, t, u in sorted(rows, key=lambda r: order.get(r[0], 9)):
            by.setdefault(a, []).append((f"{k} {t}", u))
            r = D.todo_rel(root, a)
            if r:
                todo[a] = r
        pk = {f"{k}": v for k, v in priv.items() if v}
        homes = board_homes(root)
        body, tot = _board_panel(by, todo, pk, BOARD_TABS[0][3], "📥", homes)
        tabs.append(("needs", "📥 needs", tot, body))
        for key, moj, lab, what in BOARD_TABS[1:]:
            r, p, td = D.gather_view(root, key)
            body, tot = _board_panel(r, td, p, what, moj, homes)
            tabs.append((key, f"{moj} {lab}", tot, body))
        nav = D.nav_line(root, "board")
        cards = [c for c in (pile_card(root), hyg_card(root)) if c]
    finally:
        D._TODOS.pop(str(root), None)
    md = [f"# 🗂️ board @{dt.datetime.now():%m%d %H:%M}",
          "_fresh on every rebuild (`kbpages.py`, never hand-edit) · tab = switch · card head = opens wide · +N more = the rest · area name = its todo_", "",
          nav, ""] + ["\n\n".join(cards), ""] * bool(cards)
    # the switch stays 1 raw html line (md_in_html rewrites html inside a md block)
    md += [D.h_switch("v", tabs), ""]
    return "\n".join(md) + "\n"


PILE_N = 10


def pile_card(root: Path) -> str:
    """first card = `pile` top 10 (what to do next) · item -> its todo line · private = no text, no url.
    No pile module / any error = no card (the board never dies on a card)."""
    try:
        import pile
        rows, nq, nu = pile.board_rows(root, D, PILE_N)
    except Exception:
        return ""
    head = (f'🗂️ pile · do next <small>🔥 date · 🗳️ unblocks/min · {D.esc(D.ACCEPT)} your verdict · ⚡ {nq} cheap · ❔ {nu} unranked</small>')
    return D.h_card(head, len(rows), D.h_items(rows, 3), "kb-pile")


def hyg_card(root: Path) -> str:
    """second card = backlog hygiene counts per todo file (`bltool lint -A`) · worst first · counts only (private areas too) ·
    no bltool / any error = no card."""
    try:
        bt = _load("bltool_kbp", BIN / "bltool")
        for attr in ("GO", "ROOT"):
            if hasattr(bt, attr):
                setattr(bt, attr, root.resolve())
        every = bt.lint_rows(bt.todo_files(root))
        rows = [r for r in every if r["untagged"] or r["split"] or r["loose"] or r["unsorted"]]
        rows.sort(key=lambda r: (-(r["untagged"] + r["split"] + r["loose"] + 5 * r["unsorted"]), r["path"]))
        tot = {k: sum(r[k] for r in every) for k in ("items", "untagged", "split", "unsorted")}
        head = (f'🧹 bl hygiene <small>{tot["items"]} 🔵 · ❔ {tot["untagged"]} untagged · ✂️ {tot["split"]} split · ↕ {tot["unsorted"]} unsorted'
                ' · fix: <code>bltool lint -v</code> + <code>sort -a</code></small>')
        items = [(f"{str(Path(r['path']).parent)} · {bt.flags(r)}",
                  None if D.is_priv(r["path"].split("/")[0]) else D.page_url(r["path"])) for r in rows]   # private = no link
        return D.h_card(head, len(rows), D.h_items(items, 3), "kb-hyg")
    except Exception:
        return ""


# ── map = every area 1 island, every open item 1 dot ────────────────────────
def map_lens() -> list:
    """lens = [key, moji, label, needs kind | ""] · 📥 = every kind · the 4 kinds (tags.NEEDS_KINDS) ·
    then the todo sections · 👀 eval = built + still waiting on a check."""
    keys = dict(zip(("a", "q", "x", "p"), D.NEEDS))
    return ([["n", "📥", "needs me", ""]] + [[k, m, name, m] for k, (m, name) in keys.items()]
            + [["w", "⏳", "doing", ""], ["e", "👀", "eval", ""], ["m", "🏔️", "milestones", ""], ["b", "🔵", "backlog", ""]])


MAP_LENS = (("n", "📥", "needs me"), ("w", "⏳", "doing"), ("e", "👀", "eval"), ("m", "🏔️", "milestones"), ("b", "🔵", "backlog"))   # no-JS list counts
MAP_TXT = 160                    # item chars in the blob (hover tip + panel row)
MAP_DONE, MAP_DONE_TXT = 25, 110  # ✔️ rows per area in the panel (file order = newest first by habit) · rest = "open the todo"


def map_data(root: Path = ROOT) -> dict:
    """-> {areas: [{id, name, moji, g, what, url, done, items: [{s, t, u, n}]}], lens} · 1 fixed home per area
    (= board_homes order) · s = n (needs, no todo item) · w ⏳ · e 👀 · m 🏔️ · b 🔵 · n = needs kind
    (waits on the owner, same rule as 📥 needs) · private areas = 1 island, dots without text or url."""
    D._TODOS[str(root)] = D.todo_files(root)
    try:
        life, proj, rel = board_homes(root)
        active = {f"{D.PROJ}/{n}" for n in tags.PROJECT_ORDER} | {a for a in proj if a.split("/")[-1] not in tags.PARKED}
        acc, priv, done, dn, files = {}, [], {}, {}, []

        def put(a, it):
            if D.is_priv(a):
                priv.append({"s": it["s"], "n": it.get("n", "")})
            else:
                acc.setdefault(a, []).append(it)

        for f in D._TODOS[str(root)]:
            a = D.area_of(f, root)
            if not a:
                continue
            r = str(f.relative_to(root))
            fi = -1 if D.is_priv(a) else len(files)        # private file names stay out of the blob too
            if fi >= 0:
                files.append(r)
            for sec, t, subs in D.blocks(f):
                sec = D.SECMAP.get(sec, sec) or ""
                if sec in D.DONE:
                    done[a] = done.get(a, 0) + 1
                    if not D.is_priv(a) and len(dn.setdefault(a, [])) < MAP_DONE:   # ✔️ section in the panel, faint
                        dn[a].append({"t": D.clean(t, MAP_DONE_TXT), "u": D.frag_url(r, t)})
                    continue
                if t.startswith(("🔁", "▶ resume")):
                    continue
                s = "m" if sec.startswith("🏔") else {"⏳": "w", "👀": "e", "🔵": "b", "‼️": "b", "📆": "b"}.get(sec)
                k = "" if s == "m" or sec == D.IDEA else (D.kind_of(t, subs, sec) or "")
                if not s and not k:
                    continue                             # domain section, not waiting on me = off the map, as on the board
                s = s or "n"                             # ... but a needs item there still asks me (= 📥 needs count)
                put(a, {"s": s, "t": D.clean(t + (D.ticks(subs) if sec == "👀" else ""), MAP_TXT), "u": D.frag_url(r, t), "n": k,
                        "f": fi, "k": kbitems.key("- " + t)})    # f + k = where the work view patches the md
        xr, xp = D.needs_extra(root)                      # open decisions = own needs dots
        for k, a, t, u in xr:
            put(a, {"s": "n", "t": D.clean(t, MAP_TXT), "u": u, "n": k})
        priv += [{"s": "n", "n": k} for k, v in xp.items() for _ in range(v)]
        order = {"n": 0, "w": 1, "e": 2, "m": 3, "b": 4}

        def node(a, g):
            its = sorted(acc.get(a, []), key=lambda i: (0 if i["n"] else 1, order[i["s"]]))   # stable = file order inside a group
            code = a.split("/")[-1]
            return {"id": code, "name": code, "moji": D.moji(a), "g": g, "what": D.clean(tags.NAV_LABELS.get(code, ""), 120),
                    "url": D.page_url(rel[a]) if a in rel else "", "done": done.get(a, 0), "dn": dn.get(a, []), "items": its}

        areas = [node(a, "life") for a in life]
        ps = sorted(priv, key=lambda i: (0 if i["n"] else 1, order[i["s"]]))
        if D.priv_label():
            areas.append({"id": "priv", "name": D.priv_label(), "moji": "🔒", "g": "life", "what": "private · counts only", "url": "",
                          "done": sum(v for a, v in done.items() if D.is_priv(a)), "priv": True, "items": ps})
        areas += [node(a, "pr" if a in active else "cold") for a in proj]
    finally:
        D._TODOS.pop(str(root), None)
    return {"areas": areas, "lens": map_lens(), "accept": D.ACCEPT, "files": files}


def render_map(root: Path = ROOT) -> str:
    """map page: 1 html line (blob + no-JS list) -> `site/assets/kb_map.js` draws it on a canvas."""
    now = dt.datetime.now()
    data = map_data(root)
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")

    def row(a):
        c = {k: sum(1 for i in a["items"] if (i["n"] if k == "n" else i["s"] == k)) for k, _, _ in MAP_LENS}
        cnt = " · ".join(f"{m} {c[k]}" for k, m, _ in MAP_LENS if c[k]) or "empty"
        head = f'<a href="{D.esc(a["url"])}">{D.esc(a["moji"])} {D.esc(a["name"])}</a>' if a["url"] else f'{D.esc(a["moji"])} {D.esc(a["name"])}'
        return f'<li data-a="{D.esc(a["id"])}">{head} <small>{D.esc(cnt)}</small></li>'

    n = sum(len(a["items"]) for a in data["areas"])
    wid = (f'<div class="kb-map"><script type="application/json" class="kb-map-data">{js}</script>'
           f'<ul class="kb-map-list">{"".join(row(a) for a in data["areas"])}</ul></div>')
    md = [f"# 🗺️ map @{now:%m%d %H:%M}",
          f"_generated by `kbpages.py` on every rebuild = always fresh · {len(data['areas'])} areas · {n} open items · never hand-edit_", "",
          D.nav_line(root, "map"), "", wid, ""]
    return "\n".join(md) + "\n"


def render_dash(root: Path = ROOT) -> str:
    return D.render_dash(root) + "\n"


def render_today(root: Path = ROOT) -> str:
    """🎯 today = the one + at most nine (today.py) · calm on purpose: no counts, no groups, one screen."""
    import today as T
    res = T.pick(root, D)
    return "\n".join([f"# 🎯 today · {res['today']:%a %d %b}",
                      "_fresh on every rebuild (`onething today` in a terminal) · the most important open line, then a few more_", "",
                      D.nav_line(root, "today", counts=False), "", T.html(res, D), ""])


# ── entry point for mksite ──────────────────────────────────────────────────
PAGES = (("today.md", render_today), ("board.md", render_board), ("map.md", render_map), ("dash.md", render_dash))


def gen_pages(root: Path = ROOT, stage: Path | None = None) -> int:
    """write board.md · map.md · dash.md into the stage root (never into the md tree) · a hand-written page of the
    same name in the tree wins · a failing page is skipped, never aborts the build -> number of pages written."""
    stage = Path(stage) if stage else kitconf.STAGE
    n = 0
    for name, fn in PAGES:
        if (root / name).exists():
            continue
        try:
            text = fn(root)
        except Exception as e:
            print(f"  pages: {name} failed ({type(e).__name__}: {e})", file=sys.stderr)
            continue
        (stage / name).parent.mkdir(parents=True, exist_ok=True)
        (stage / name).write_text(text, encoding="utf-8")
        n += 1
    return n


def main(a: list[str]) -> int:
    if not a or {"-h", "--help"} & set(a):
        print(__doc__.strip())
        return 0
    if {"-V", "--version"} & set(a):
        print(f"kbpages {VERSION}")
        return 0
    root = ROOT
    for k in ("-g", "--root"):
        if k in a:
            root = Path(a[a.index(k) + 1])
    if {"-t", "--today"} & set(a):
        sys.stdout.write(render_today(root))
    elif {"-o", "--board"} & set(a):
        sys.stdout.write(render_board(root))
    elif {"-m", "--map"} & set(a):
        sys.stdout.write(render_map(root))
    elif {"-d", "--dash"} & set(a):
        sys.stdout.write(render_dash(root))
    else:
        print(__doc__.strip())
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

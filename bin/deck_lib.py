"""deck_lib — the library behind mkdeck, kbpages and pile: todo scan · needs / views gather · html + md widgets · tab row · dash render.

mkdeck = thin CLI (argv -> render_* -> stdout or a file) · everything else is a plain `import deck_lib`.
`blocks` = todo_md rules (fence-aware, a blank line ends an item).
Private areas (kitconf private_areas) are counts only: no item text, path or file name leaves them.
"""
import datetime as dt
import html
import pathlib
import re
import sys
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import kitconf  # noqa: E402
import tags  # noqa: E402
import todo_md  # noqa: E402
from kbserve import PRUNE_DIRS, linked_worktree, vendored  # noqa: E402  (one rule with mksite)

TAG = dict(tags.TAG_MAP)
AREA_ORDER = list(tags.AREA_ORDER)
PRIV = set(tags.PRIVATE_AREAS)      # counts only
OWNER = tags.OWNER                  # "only I can move this"
OTHERS = tuple(tags.OTHERS)         # other owners: an item led by one of them is not mine
PROJ = kitconf.PROJECTS_DIR         # finite projects live under <root>/<PROJ>/<name>/
PROJ_PARTS = pathlib.Path(PROJ).parts
OPEN = todo_md.OPEN                 # sections that hold open items (retired names are still read)
SHOW_ORDER = ("⏳", "👀", "‼️", "📆", "🔵", "▶")
EVAL_CAP = tags.EVAL_CAP
BOXRE = todo_md.BOX                 # stripped sub-line -> (tick, lead moji = who ticks)
SECMAP = todo_md.RETIRED_AS         # retired `## ▶ NEXT` counts as ⏳
DONE = todo_md.DONE
IDEA = tags.IDEA_SECTION            # `## 💭` someday/maybe
FINITE_MAX = tags.FINITE_MAX        # 🏔️ finite projects active per area
KB_URL = kitconf.URL
ACCEPT = tags.ACCEPT                # needs kind "accept" = waits on the owner's verdict
NEEDS = list(tags.NEEDS_KINDS)
KIND_ALIAS = {"👀": ACCEPT}          # `needs 👀` keeps working
W = 64                              # max item chars in terminal lines
SUB = "    - "                      # sub-item: 4 spaces -> py-markdown nests it

now = dt.datetime.now()


# ── helpers ────────────────────────────────────────────────────────────────
def hidden(p, root):
    """dot-dirs · PRUNE_DIRS (worktree lanes, venv ... = same as mksite) · vendored kit copies · archived projects."""
    rel = p.relative_to(root)
    return (any(part.startswith(".") for part in rel.parts) or any(part in PRUNE_DIRS for part in rel.parts[:-1])
            or vendored(root, rel) or rel.as_posix().startswith(kitconf.ARCHIVE_DIR + "/")
            or any(linked_worktree(root.joinpath(*rel.parts[:i])) for i in range(1, len(rel.parts))))


def area_of(p, root):
    """root-relative path -> area key: `home` · `pr/garden` (nested dirs fold up)."""
    parts = p.relative_to(root).parts
    n = len(PROJ_PARTS)
    if parts[:n] == PROJ_PARTS and len(parts) > n + 1:
        return PROJ + "/" + parts[n]
    return parts[0] if len(parts) > 1 else ""


def is_priv(area):
    return area.split("/")[0] in PRIV or area.split("/")[-1] in PRIV


def priv_name(area):
    """the private area's own code (for count rows)."""
    return area.split("/")[-1]


def moji(area):
    return TAG.get(area.split("/")[-1], "📁")


def label(area):
    return f"{moji(area)} {area.split('/')[-1]}"


def clean(t, w=W):
    """md item -> 1 short plain line."""
    t = re.sub(r"\[🔗\s*([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\*\*|`|~~|<[^>]+>", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t if len(t) <= w else t[: w - 1].rstrip() + "…"


LEAD = todo_md.LEAD                 # leading moji run (stops at the 1st word/markup)
owner_is_me = todo_md.owner_is_me


def drop_owner(t):
    """lead run minus the owner moji and ‼️ (the section heading says it)."""
    lead = LEAD.match(t).group(0)
    return lead.replace(OWNER, "").replace("‼️", "").strip() + " " + t[len(lead):] if lead else t


def rank(t):
    """⏰/🔥 first, then ⭐, then the rest."""
    return 0 if ("🔥" in t or "⏰" in t) else 1 if "⭐" in t else 2


def link(rel, text):
    return f"[{text}]({rel})"


# ── view pattern html (site/assets/kb_views.js) ────────────────────────────
# 1 line of raw html per widget (md_in_html passes it through · a blank line inside would end the block)
def esc(s):
    return html.escape(str(s), quote=True)


def inl(t):
    """clean() text -> safe html · `code` + **bold** kept (clean() already drops links)."""
    t = esc(t)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    return re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", t)


def page_url(rel):
    """root-relative md -> site html url (absolute, so it is link-checker safe inside raw html)."""
    page = (rel[:-len("README.md")] + "index.html") if rel.endswith("README.md") else rel[:-3] + ".html"
    return f"{KB_URL}/{page}"


def h_items(rows, n=3):
    """[(txt, url or None)] -> <ul class=kb-more> (first n shown, '+N more' unfolds in place)."""
    li = "".join(f'<li><a href="{esc(u)}">{inl(clean(t, 300))}</a></li>' if u else f"<li>{inl(clean(t, 300))}</li>" for t, u in rows)
    return f'<ul class="kb-more" data-n="{n}">{li}</ul>'


def h_card(head, n, body, cls=""):
    """outlined card: head (html) + count + body · tap the head = opens wide in place."""
    return f'<div class="kb-c{" " + cls if cls else ""}"><div class="kb-c-h">{head}<span class="n">{n}</span></div>{body}</div>'


def h_switch(key, tabs, closed=False, hover=False, cls=""):
    """tabs [(id, label html, count or '', panel html)] -> 1 view, 1 panel at a time (no JS = all panels)."""
    at = (" data-closed" if closed else "") + (" data-hover" if hover else "")
    bt = "".join(f'<button type="button" data-p="{esc(p)}">{lab}{f" <b>{c}</b>" if c != "" else ""}</button>' for p, lab, c, _ in tabs)
    ps = "".join(f'<section class="kb-sw-p" data-p="{esc(p)}">{body}</section>' for p, _, _, body in tabs)
    return f'<div class="kb-sw{" " + cls if cls else ""}" data-key="{esc(key)}"{at}><nav class="kb-sw-t">{bt}</nav>{ps}</div>'


# ── gather ─────────────────────────────────────────────────────────────────
_TODOS = {}                         # set only while a page renders (1 walk, not 5)


def todo_files(root):
    if str(root) in _TODOS:
        return _TODOS[str(root)]
    return sorted(p for p in root.rglob("todo_*.md") if not hidden(p, root))


def blocks(f):
    """every top-level item: (section moji, text, [sub-lines]) · ~~struck~~ skipped · rules = todo_md."""
    return todo_md.blocks(f.read_text(errors="ignore").splitlines())


def status(sec, t):
    """section + line -> status · a `‼️` in the lead run of a 🔵 line = more important."""
    sec = SECMAP.get(sec, sec)
    if sec == "🔵" and "‼️" in LEAD.match(t).group(0):
        return "‼️"
    return sec


def items(f):
    """top-level items per open section: (status, text) · `🔁` habit lines are not work."""
    for sec, t, subs in blocks(f):
        if sec in OPEN and not t.startswith("🔁"):
            yield status(sec, t), t + (ticks(subs) if sec == "👀" else "")


def scan_todos(root):
    """-> (counts per area, queue [(section, area, text)]) · queue = what waits on me."""
    counts, queue = {}, []
    for f in todo_files(root):
        area = area_of(f, root)
        if not area:
            continue
        c = counts.setdefault(area, {"⏳": 0, "‼️": 0, "👀": 0})
        for sec, t in items(f):
            if sec in c:
                c[sec] += 1
            mine = not area.startswith(PROJ + "/") or owner_is_me(t) or sec == "👀"   # review column = mine by definition
            if sec in ("⏳", "👀", "‼️") and mine:
                queue.append((sec, area, t))
    return counts, queue


# ── milestones · needs ─────────────────────────────────────────────────────
def milestones(root):
    """`## 🏔️` items per area -> {area: [text]} (private areas = count only, text never kept)."""
    out = {}
    for f in todo_files(root):
        area = area_of(f, root)
        for sec, t, _ in blocks(f):
            if (sec or "").startswith("🏔"):
                out.setdefault(area, []).append(None if is_priv(area) else t)
    return out


boxes = todo_md.boxes               # sub-lines -> [(open?, who moji)]


def ticks(subs):
    bx = boxes(subs)
    return f" · {sum(1 for o, _ in bx if not o)}/{len(bx)} ☑" if bx else ""


def kind_of(t, subs, sec=None):
    """item -> needs kind (accept 💬 🧪 🧠) or None · the marker must sit in the lead moji run
    (a mid-line 🧠 is prose, not a plan item) · 🧪 = a hands-on test for the owner
    (`<other owner> 🧪` = their own experiment)."""
    lead = LEAD.match(t).group(0)
    if sec == "👀":                       # review column: waits on the owner only while an owner box is open
        bx = boxes(subs)
        return ACCEPT if not bx or any(o and OWNER in who for o, who in bx) else None
    if "👀" in lead:                       # legacy lead 👀 = "look at it" = accept
        return ACCEPT
    if "🧪" in lead and not lead.lstrip().startswith(OTHERS):
        return "🧪"
    if "💬" in lead:                       # waits on a person
        return "💬"
    if "🧠" in lead:
        return "🧠"
    return None


def frag_url(rel, text):
    """root-relative md + item text -> site url with a text fragment (#:~:text=) = lands on the line."""
    toks = clean(text, 999).split()          # contiguous run of word tokens (fragment = exact page text)
    i = next((j for j, w in enumerate(toks) if re.search(r"\w", w)), len(toks))
    words = []
    for w in toks[i:i + 5]:
        if not re.search(r"\w", w):
            break
        words.append(w)
    q = urllib.parse.quote(" ".join(words), safe="").replace("-", "%2D")
    page = (rel[:-len("README.md")] + "index.html") if rel.endswith("README.md") else rel[:-3] + ".html"
    return f"{KB_URL}/{page}" + (f"#:~:text={q}" if words else "")


DHEAD = re.compile(r"^###\s+(D-\d+)\s+(?:@\d{4}\s*)?·\s*(.*)$")
# bullet form: `- **D-NNN** 💬 · title` · status = 1st moji after the id
DBULL = re.compile(r"^- \*\*(D-\d+)\*\*\s+(\S+)\s+(?:@\d{4}\s*)?·?\s*(.*)$")


def _head_open(rest):
    """heading form: 💬 in a status segment (after the title) or `Proposed` / `Open` -> open ·
    a 💬 only in the title is a feature name -> closed."""
    segs = re.split(r"\s·\s", rest)
    if len(segs) < 2:
        return True
    return any("💬" in s or re.match(r"(Proposed|Open)\b", s) for s in segs[1:])


def open_decisions(root, rel=False):
    """open 💬 decisions in any adr.md -> [(area, sub, D-NNN, title[, adr rel path])].
    Heading form `### D-NNN · title · 💬` (or Proposed/Open) · bullet form `- **D-NNN** 💬 · title`."""
    out = []
    for f in sorted(root.rglob("adr.md")):
        if hidden(f, root):
            continue
        area = area_of(f, root)
        sub = "/".join(f.relative_to(root).parts[len(PROJ_PARTS) + 1:-1]) if area.startswith(PROJ + "/") else ""
        for line in f.read_text(errors="ignore").splitlines():
            m, b = DHEAD.match(line), DBULL.match(line)
            if m and "💬" in line and _head_open(m.group(2)):
                d, title = m.group(1), re.split(r"\s·\s(?=[✔️💬❌⏳🔵])", m.group(2))[0]
            elif b and "💬" in b.group(2) and "✔" not in b.group(2):
                d, title = b.group(1), re.sub(r"^ctx:\s*", "", b.group(3))
            else:
                continue
            row = (area, sub, d, title)
            out.append(row + (str(f.relative_to(root)),) if rel else row)
    return out


def needs_extra(root):
    """needs rows that are no todo item: open decisions -> rows [(kind, area, text, url)] + private counts."""
    rows, priv = [], {}
    for area, sub, d, title, rel in open_decisions(root, rel=True):
        if is_priv(area):
            priv["💬"] = priv.get("💬", 0) + 1
        else:
            rows.append(("💬", area, f"{d}{' ' + sub if sub else ''} · {title}", frag_url(rel, d)))
    return rows, priv


def gather_needs(root):
    """-> rows [(kind, area, text, url)] + private counts {kind: n} · done + milestone + idea sections skipped ·
    open decisions (adr.md) included."""
    rows, priv = [], {}
    for f in todo_files(root):
        area = area_of(f, root)
        if not area:
            continue
        rel = str(f.relative_to(root))
        for sec, t, subs in blocks(f):
            if sec in DONE or sec == IDEA or (sec or "").startswith("🏔"):   # someday is not waiting on me
                continue
            k = kind_of(t, subs, sec)
            if not k:
                continue
            if is_priv(area):
                priv[k] = priv.get(k, 0) + 1
            else:
                rows.append((k, area, drop_kind(t) + ticks(subs), frag_url(rel, drop_kind(t))))
    xr, xp = needs_extra(root)
    return rows + xr, {k: priv.get(k, 0) + xp.get(k, 0) for k in {**priv, **xp}}


def drop_kind(t):
    """lead run minus the needs moji (the tile says it) · keeps other moji."""
    lead = LEAD.match(t).group(0)
    rest, keep = t[len(lead):], lead
    for k in [k for k, _ in NEEDS] + ["👀"]:      # 👀 = legacy accept lead
        keep = keep.replace(k, "")
    return (keep.strip() + " " + rest).strip()


def area_sort(areas):
    return [a for a in AREA_ORDER if a in areas] + sorted(a for a in areas if a not in AREA_ORDER)


def priv_label():
    """the private area names, for one shared 🔒 row."""
    return " · ".join(sorted(PRIV))


def first(d, specs, code):
    for s in specs:
        p = d / s.format(code=code)
        if p.exists():
            return p
    return None


def todo_rel(root, area):
    """the area's own todo file (root-relative) or None."""
    f = first(root / area, tags.TODO_SPEC, area.split("/")[-1])
    return str(f.relative_to(root)) if f else None


def render_needs(root, only=None):
    """-> (md page, terminal text, counts) · tiles -> area -> item (progressive disclosure)."""
    rows, priv = gather_needs(root)
    if only:
        rows, priv = [r for r in rows if r[0] == only], {k: v for k, v in priv.items() if k == only}
    kinds = [k for k in NEEDS if not only or k[0] == only]
    cnt = {k: sum(1 for r in rows if r[0] == k) + priv.get(k, 0) for k, _ in kinds}
    tot = sum(cnt.values())
    by = {}
    for r in rows:
        by.setdefault(r[1], []).append(r)
    order = {k: i for i, (k, _) in enumerate(NEEDS)}
    areas = area_sort(by)
    big = max(by, key=lambda a: len(by[a]), default=None)

    md = [f"# 📥 needs @{now:%m%d %H:%M}",
          f"_generated by `needs` / `mkdeck` · never hand-edit · what only {OWNER} can move_", "",
          nav_line(root, "needs"), "",
          f"**{tot} wait on {OWNER}**" + (f" · biggest pile: {label(big)} ({len(by[big])})" if big else ""), "",
          "| " + " | ".join(f"{k} {n}" for k, n in kinds) + " |",
          "|" + ":-:|" * len(kinds),
          "| " + " | ".join(f"**{cnt[k]}**" for k, _ in kinds) + " |", ""]
    if len(kinds) > 1 and tot:                                   # balance: area x kind of session
        md += ["### ⚖️ balance · area × session kind", "_what kind of session each area needs · filter: `needs 🫴` (terminal) · 0 = ·_", "",
               "| area | " + " | ".join(k for k, _ in kinds) + " | Σ |", "|---|" + ":-:|" * (len(kinds) + 1)]
        for a in areas:
            n = {k: sum(1 for r in by[a] if r[0] == k) for k, _ in kinds}
            md.append(f"| {label(a)} | " + " | ".join(str(n[k]) if n[k] else "·" for k, _ in kinds) + f" | {sum(n.values())} |")
        if any(priv.values()):
            md.append(f"| 🔒 {priv_label()} | " + " | ".join(str(priv.get(k, 0)) if priv.get(k) else "·" for k, _ in kinds)
                      + f" | {sum(priv.values())} |")
        md += ["| **Σ** | " + " | ".join(f"**{cnt[k]}**" for k, _ in kinds) + f" | **{tot}** |", ""]
    tw = [f"📥 needs · {tot} wait on {OWNER} · " + " · ".join(f"{k}{cnt[k]} {n}" for k, n in kinds)]
    for a in areas:
        rs = sorted(by[a], key=lambda r: order.get(r[0], 9))
        c = " ".join(f"{k}{sum(1 for r in rs if r[0] == k)}" for k, _ in kinds if any(r[0] == k for r in rs))
        todo = todo_rel(root, a)
        head = link(todo, label(a)) if todo else label(a)
        md += [f"### {head} · {c}"] + [f"- {k} [{clean(t)}]({u})" for k, _, t, u in rs]
        tw += ["", f"{label(a)} · {c}"] + [f"  {k} {clean(t)}\n     {u}" for k, _, t, u in rs]
        md.append("")
    if any(priv.values()):
        pc = " ".join(f"{k}{v}" for k, v in priv.items() if v)
        md += [f"### 🔒 {priv_label()} · {pc}", "_counts only — open the todo yourself_", ""]
        tw += ["", f"🔒 {priv_label()} · {pc}"]
    if not tot:
        md.append(f"_nothing waits on {OWNER} 🎉_")
    return "\n".join(md), "\n".join(tw), cnt


# ── wip · eval · ms · bl views ─────────────────────────────────────────────
# key -> (section moji, page, title, top-N per area or None)
VIEWS = {"wip": ("⏳", "wip.md", "wip · in flight", None), "eval": ("👀", "eval.md", "eval · built, waits for a verdict", None),
         "ms": ("🏔", "ms.md", "milestones · finite projects", None), "bl": ("🔵", "bl.md", "backlog", 5)}
# top bar: dash · board · map (board + map are built into the stage by mksite, see kbpages.gen_pages)
NAV_GROUPS = [[("🎯", "today", f"{KB_URL}/today.html"), ("📊", "dash", f"{KB_URL}/dash.html"), ("🗂️", "board", f"{KB_URL}/board.html"),
               ("🗺️", "map", f"{KB_URL}/map.html")]]
NAV = [x for g in NAV_GROUPS for x in g]


def in_view(sec, want):
    sec = SECMAP.get(sec, sec) or ""
    return sec.startswith("🏔") if want == "🏔" else sec == want


def gather_view(root, key):
    """-> {area: [(text, url)]} (file order) + private {area: n} + {area: todo rel} · 🔁 habit lines out."""
    want = VIEWS[key][0]
    rows, priv, todo = {}, {}, {}
    for f in todo_files(root):
        area = area_of(f, root)
        if not area:
            continue
        rel = str(f.relative_to(root))
        for sec, t, subs in blocks(f):
            if not in_view(sec, want) or t.startswith(("🔁", "▶ resume")):     # resume = a pointer to a notes file, not work
                continue
            todo.setdefault(area, rel)
            if is_priv(area):
                priv[priv_name(area)] = priv.get(priv_name(area), 0) + 1
            else:
                rows.setdefault(area, []).append((t + ticks(subs), frag_url(rel, t)))
    return rows, priv, todo


def nav_line(root, cur=None, counts=True):
    """tab row on top of every generated overview page: current = bold, rest = links (+ counts · counts=False = calm, no numbers)."""
    n = {}
    if counts:
        _TODOS[str(root)] = todo_files(root)
        try:
            rows, priv = gather_needs(root)
            n = {"needs": len(rows) + sum(priv.values())}
        finally:
            _TODOS.pop(str(root), None)
        n["board"] = f"{n['needs']}📥"
    lab = {k: f"{k} {n[k]}" if k in n else k for _, k, _ in NAV}
    return " ┃ ".join(" · ".join(f"**{m} {lab[k]}**" if k == cur else f"{m} [{lab[k]}]({p})" for m, k, p in g)
                       for g in NAV_GROUPS)


def render_view(root, key):
    """-> (md page, terminal text, total) · per area `### todo · N` -> item + url (top-N + '+N more')."""
    want, page, title, top = VIEWS[key]
    rows, priv, todo = gather_view(root, key)
    moj = "🏔️" if want == "🏔" else want
    tot = sum(map(len, rows.values())) + sum(priv.values())
    areas = area_sort(rows)
    big = max(rows, key=lambda a: len(rows[a]), default=None)
    md = [f"# {moj} {title} @{now:%m%d %H:%M}",
          f"_generated by `needs --{key}` / `mkdeck` · never hand-edit_", "", nav_line(root, key), "",
          f"**{tot} {moj} · {len(areas) + len(priv)} areas**" + (f" · biggest pile: {label(big)} ({len(rows[big])})" if big else ""), ""]
    if top:
        md += [f"_top {top} per area = the top of each `## {moj}` (committed first) · the rest is in the todo_", ""]
    tw = [f"{moj} {key} · {tot} · {len(areas) + len(priv)} areas"]
    for a in areas:
        rs, rel = rows[a], todo[a]
        head = link(rel, label(a))
        md.append(f"### {head} · {len(rs)}")
        tw += ["", f"{label(a)} · {len(rs)}"]
        for t, u in rs[:top] if top else rs:
            md.append(f"- [{clean(t)}]({u})")
            tw.append(f"  {clean(t)}\n     {u}")
        if top and len(rs) > top:
            md.append(f"- +{len(rs) - top} more -> {link(rel, rel.split('/')[-1])}")
            tw.append(f"  +{len(rs) - top} more -> {frag_url(rel, '')}")
        md.append("")
    if priv:
        pc = " · ".join(f"{a} {n}" for a, n in sorted(priv.items()))
        md += [f"### 🔒 {pc}", "_counts only — open the todo yourself_", ""]
        tw += ["", f"🔒 {pc}"]
    if not tot:
        md.append(f"_no {moj} items_")
    return "\n".join(md), "\n".join(tw), tot


def render_dash(root):
    """📊 dash page: need tiles -> board · ⏳ doing (per area) · 🏔️ finite projects · private areas = counts only."""
    _, _, nc = render_needs(root)
    counts, queue = scan_todos(root)
    vc = {k: sum(map(len, r.values())) + sum(p.values()) for k in VIEWS for r, p, _ in [gather_view(root, k)]}
    board = f"{KB_URL}/board.html#v="
    tiles = ([(f"{k} {n}", nc[k], "needs") for k, n in NEEDS] +
             [("⏳ wip", vc["wip"], "wip"), ("👀 eval", vc["eval"], "eval"), ("🏔️ ms", vc["ms"], "ms"), ("🔵 bl", vc["bl"], "bl")])
    L = [f"# 📊 dash @{now:%m%d %H:%M}",
         "_generated by `mkdeck` · never hand-edit · tiles open the 🗂️ board_", "",
         nav_line(root, "dash"), "",
         '<nav class="kb-sw-t kb-tiles">' + "".join(f'<a href="{board}{p}">{esc(t)} <b>{n}</b></a>' for t, n, p in tiles) + "</nav>", ""]
    # doing = accordion: hover / tap an area -> only ITS wip slides open
    pub = sorted((q for q in queue if q[0] == "⏳" and not is_priv(q[1])), key=lambda q: rank(q[2]))
    by = {}
    for _, a, t in pub:
        by.setdefault(a, []).append(drop_owner(t))

    def todo_url(a):
        r = todo_rel(root, a)
        return page_url(r) if r else None
    tabs = []
    for a in area_sort(by):
        u = todo_url(a)
        body = h_items([(t, None) for t in by[a]], 99) + (f'<p class="kb-sw-sum"><a href="{esc(u)}">-> {esc(label(a))} todo</a></p>' if u else "")
        tabs.append((a.split("/")[-1], esc(label(a)), len(by[a]), body))
    pc = 0
    for a in sorted({q[1] for q in queue if q[0] == "⏳" and is_priv(q[1])}):
        n = sum(1 for q in queue if q[0] == "⏳" and q[1] == a)
        pc += n
        tabs.append((priv_name(a), f"🔒 {esc(priv_name(a))}", n, "<p>counts only — open the todo yourself</p>"))
    L += [f"## ⏳ doing · {len(pub) + pc}", "_hover an area = peek · tap = pin open · tap again or outside = close_", "",
          h_switch("doing", tabs, closed=True, hover=True, cls="acc"), ""]
    ms = milestones(root)
    cs = []
    for a in area_sort(ms):
        if not ms[a]:
            continue
        over = " ⚠️" if len(ms[a]) > FINITE_MAX else ""
        if is_priv(a):
            cs.append(h_card(esc(label(a)), f"{len(ms[a])}{over}", "<ul><li>🔒 counts only</li></ul>", "priv"))
        else:
            u = todo_url(a)
            head = f'<a href="{esc(u)}">{esc(label(a))}</a>' if u else esc(label(a))
            cs.append(h_card(head, f"{len(ms[a])}{over}", h_items([(t, None) for t in ms[a]], FINITE_MAX)))
    L += [f"## 🏔️ finite projects · ≤{FINITE_MAX}/area", "", f'<div class="kb-cards">{"".join(cs)}</div>', ""]
    return "\n".join(L)

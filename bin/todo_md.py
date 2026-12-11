"""todo_md — the one todo-md parser.

Why: several tools parse `todo_*.md`; one parser means a format change is one edit and
the board, the needs inbox and the tidy tool never disagree about an item.
What: pure functions over a file's lines, no I/O policy · callers: deck_lib (read: mkdeck,
kbpages, pile) · todo_tidy (write)

Rules (the todo format, see docs/md-spec.md):
  section  `## <moji> ...` -> moji = 1st word · a `#`-line ends the item above it · `### x` keeps the section
  item     top-level `- ` line + the indented, non-blank lines right under it (a blank or unindented line = end)
  struck   `- ~~...` = dropped item (readers skip it, writers keep it)
  fence    inside ``` ... ``` nothing is a section or an item (code)
  lead     the moji run before the 1st word = owner + modifiers
  box      sub-line `- [ ] <who> ...` / `- [x] ...` (review column)
  open     sections = tags.TODO_SECTIONS minus milestones, done, ideas + tags.TODO_RETIRED (still read) · check-mark variants = done
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tags  # noqa: E402

_SECS, _RETIRED, _IDEA = list(tags.TODO_SECTIONS), list(tags.TODO_RETIRED), tags.IDEA_SECTION

DONE = ("✔️", "✔", "✅")                                      # `## ✔️` spellings seen in the wild
OPEN = tuple(s for s in _SECS if s not in ("🏔️", _IDEA) and s not in DONE) + tuple(_RETIRED)
RETIRED_AS = {"▶": "⏳"}                                       # retired `## ▶ NEXT` -> read as ⏳ (‼️ stays ‼️)
LEAD = re.compile(r"^[^\w\[`*\"'(]*")                         # leading moji run (stops at 1st word/markup)
BOX = re.compile(r"^- \[( |x|X)\]\s*(\S*)")                   # stripped sub-line -> (tick, lead moji = who ticks)
SECTION = re.compile(r"^##\s+(\S+)")
FENCE = "```"


def lead(t):
    """item text (after `- `) -> its leading moji run."""
    return LEAD.match(t).group(0)


def owner_is_me(t):
    """the item's lead run carries the owner moji (tags.OWNER)."""
    return tags.OWNER in lead(t)


def boxes(subs):
    """sub-lines (stripped or raw) -> [(open?, who moji)] from `- [ ] <who> ...` boxes."""
    return [(m.group(1) == " ", m.group(2)) for m in (BOX.match(s.strip()) for s in subs) if m]


def ticked(subs):
    """-> (all boxes ticked + at least 1 box, n boxes) = ready for `## ✔️` (todo_tidy)."""
    bx = boxes(subs)
    return bool(bx) and not any(o for o, _ in bx), len(bx)


def fenced(lines):
    """-> set of line idx inside a ``` fence (fence lines incl) · `## ` / `- ` there = code, not structure."""
    out, on = set(), False
    for i, ln in enumerate(lines):
        if ln.startswith(FENCE):
            on = not on
            out.add(i)
        elif on:
            out.add(i)
    return out


def sections(lines):
    """-> [(moji or None, header idx or -1, end idx excl)] · 1st = the part before any `## `."""
    out, cur, start = [], None, -1
    code = fenced(lines) if any(ln.startswith(FENCE) for ln in lines) else ()
    for i, ln in enumerate(lines):
        m = SECTION.match(ln)
        if m and i not in code:
            out.append((cur, start, i))
            cur, start = m.group(1), i
    out.append((cur, start, len(lines)))
    return out


def spans(lines, a=-1, b=None):
    """top-level items in lines[a+1:b] -> [(i, j)] = block lines[i:j] (item line + its subs)."""
    b = len(lines) if b is None else b
    code = fenced(lines) if any(ln.startswith(FENCE) for ln in lines[a + 1:b]) else ()
    out, i = [], a + 1
    while i < b:
        if lines[i].startswith("- ") and i not in code:
            j = i + 1
            while j < b and lines[j].startswith((" ", "\t")) and lines[j].strip():
                j += 1
            out.append((i, j))
            i = j
        else:
            i += 1
    return out


def blocks(lines):
    """every live top-level item -> (section moji, text after `- `, [stripped sub-lines]) · struck skipped."""
    for moji, a, b in sections(lines):
        for i, j in spans(lines, a, b):
            if not lines[i][2:].startswith("~~"):
                yield moji, lines[i][2:], [ln.strip() for ln in lines[i + 1:j]]


def find(lines, moji):
    """1st section whose moji starts with `moji` -> (header idx, end idx) or None."""
    return next(((s, e) for m, s, e in sections(lines) if m and m.startswith(moji)), None)

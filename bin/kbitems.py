#!/usr/bin/env python3
"""kbitems — 1 bullet = 1 small patch on the md: edit · note · tick · move · delete · undo.

Works on any md and on bullets at any depth (`find` = `bullets`, indent kept on edit,
note = 4 deeper, nested delete anchored by the line above) · `move` = top-level todo items only.

Why: the map panel is a work view: you change an item where you see it. The md stays the source of
    truth, so a change must be a patch on the *current* file, never the page's stale copy written back whole.
What: pure functions over a list of lines (no I/O) + a tiny journal. kbserve's `/api/item` is the only caller.

  key(line)            10-hex name of a top-level item line (the page carries it instead of the text)
  find(lines, k)       -> (i, j, sec) = block lines[i:j] + its `## <moji>` · Miss if gone / twice
  edit · note · move · delete   -> (lines, rec)   rec = what was removed + added = the undo recipe
  undo(lines, rec)     -> lines · Miss when the added text is no longer there as written

  python3 kbitems.py -l todo_home.md           # list the items with their keys
  python3 kbitems.py -k 3f2a91c0de todo_home.md  # show 1 item's block
  python3 tests/test_kbitems.py                # the fixture tests
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path

VERSION = "1.0"
SEC_RE = re.compile(r"^##\s+(\S+)")
ORDER = ["🏔️", "⏳", "👀", "📆", "🔵", "✔️", "💭"]      # = tags.TODO_SECTIONS (test_kbitems pins it)
DONE = ("✔", "✅")
NOTE = "💬"                                             # 1 emoji, easy to grep: `💬 @`
MAX_TXT = 2000
JOURNAL_MAX = 4000                                      # lines kept (≈ weeks of clicks)
SAVES_MAX = 200                                         # whole-file saves whose previous text is kept


class Miss(Exception):
    """the item / the text to undo is not in the file as the page knew it (http 409)."""


def key(line: str) -> str:
    return hashlib.sha1(line.encode("utf-8", "replace")).hexdigest()[:10]


def _base(m: str | None) -> str:
    return (m or "").replace("️", "")


def same_sec(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and (_base(a).startswith(_base(b)) or _base(b).startswith(_base(a)))


def sections(lines: list) -> list:
    """-> [(moji | None, heading idx | -1, end idx excl)] · `## ` inside a code fence is not a heading."""
    out, cur, start, fence = [], None, -1, False
    for i, l in enumerate(lines):
        if l.lstrip().startswith(("```", "~~~")):
            fence = not fence
            continue
        m = None if fence else SEC_RE.match(l)
        if m:
            out.append((cur, start, i))
            cur, start = m.group(1), i
    out.append((cur, start, len(lines)))
    return out


def block_end(lines: list, i: int, stop: int | None = None) -> int:
    j, stop = i + 1, len(lines) if stop is None else stop
    while j < stop and lines[j].startswith((" ", "\t")) and lines[j].strip():
        j += 1
    return j


def items(lines: list) -> list:
    """every top-level `- ` item -> [(i, j, sec moji)] (same block rule as todo_tidy: item + indented lines)."""
    out = []
    for moji, a, b in sections(lines):
        i, fence = a + 1, False
        while i < b:
            if lines[i].lstrip().startswith(("```", "~~~")):
                fence = not fence
            elif not fence and lines[i].startswith("- "):
                j = block_end(lines, i, b)
                out.append((i, j, moji))
                i = j
                continue
            i += 1
    return out


BULLET_RE = re.compile(r"^(\s*)- ")


def indent(line: str) -> int:
    return len(line.expandtabs(4)) - len(line.expandtabs(4).lstrip())


def sub_end(lines: list, i: int) -> int:
    """end of the block of the bullet at i, any depth: lines indented deeper than it, non-blank (top-level = block_end)."""
    n, j = indent(lines[i]), i + 1
    while j < len(lines) and lines[j].strip() and indent(lines[j]) > n:
        j += 1
    return j


def bullets(lines: list) -> list:
    """every `- ` bullet at any depth, outside code fences -> [(i, j, sec moji)] (any md, nested)."""
    out = []
    for moji, a, b in sections(lines):
        fence = False
        for i in range(a + 1, b):
            if lines[i].lstrip().startswith(("```", "~~~")):
                fence = not fence
            elif not fence and BULLET_RE.match(lines[i]):
                out.append((i, min(sub_end(lines, i), b), moji))
    return out


def nested(line: str) -> bool:
    return not line.startswith("- ")


def parent(lines: list, i: int) -> str:
    """the bullet line this one hangs under ("" = top level) · stops at a heading."""
    ind = len(BULLET_RE.match(lines[i]).group(1).replace("\t", "    "))
    for j in range(i - 1, -1, -1):
        if re.match(r"#{1,6}\s", lines[j]):
            break
        m = BULLET_RE.match(lines[j])
        if m and len(m.group(1).replace("\t", "    ")) < ind:
            return lines[j]
    return ""


def find(lines: list, k: str, which: dict | None = None) -> tuple:
    """which = the page's tie-break for twins (`- [ ] tests green` under 2 items): {nth, cnt, up} from the
    md it just read · same count of twins now + the n-th still hangs under the same parent line -> that one.
    Anything else (no hint, count changed, parent changed) -> Miss: never guess between look-alikes."""
    hit = [x for x in bullets(lines) if key(lines[x[0]]) == k]
    if not hit:
        raise Miss("this item changed in the file since the page was built")
    if len(hit) > 1:
        w = which or {}
        nth, cnt = w.get("nth"), w.get("cnt")
        if (isinstance(nth, int) and isinstance(cnt, int) and not isinstance(nth, bool) and cnt == len(hit) and 0 <= nth < cnt
                and isinstance(w.get("up"), str) and parent(lines, hit[nth][0]) == w["up"]):
            return hit[nth]
        raise Miss("2 items with the very same text: open the todo to tell them apart")
    return hit[0]


def _one_line(text: str) -> str:
    t = re.sub(r"\s*[\r\n]+\s*", " ", str(text or "")).strip()
    if not t:
        raise ValueError("empty text")
    if len(t) > MAX_TXT:
        raise ValueError("too long for 1 item line")
    return t


def _anchor(lines: list, i: int) -> dict:
    """where a block sat: line number + the lines right above and below it (the exact spot) · its section heading +
    the item before it (None = it was the 1st) = the fallback once those neighbours changed."""
    its, j = items(lines), block_end(lines, i)
    k = next(n for n, x in enumerate(its) if x[0] == i)
    sec = its[k][2]
    head = next((lines[a] for _, a, b in sections(lines) if 0 <= a < i < b), None) if sec else None    # its own: two headings may share the first word
    prev = lines[its[k - 1][0]] if k and its[k - 1][2] == sec else None
    return {"sec": head, "prev": prev, "at": i, "up": lines[i - 1] if i else None, "down": lines[j] if j < len(lines) else None}


def edit(lines: list, i: int, text: str) -> tuple:
    new = BULLET_RE.match(lines[i]).group(0) + _one_line(text)          # indent + `- ` kept (nested bullets)
    if new == lines[i]:
        raise ValueError("nothing changed")
    rec = {"op": "edit", "rem": [lines[i]], "add": [new], "inplace": True, "at": i}
    lines = lines[:i] + [new] + lines[i + 1:]
    return lines, rec


def note(lines: list, i: int, text: str, today: str) -> tuple:
    """`    - 💬 @<month-day> <text>` as the last sub-line of the item (a thread reads top to bottom)."""
    j = sub_end(lines, i)
    new = " " * (indent(lines[i]) + 4) + "- " + NOTE + " @" + today + " " + _one_line(text)
    return lines[:j] + [new] + lines[j:], {"op": "note", "rem": [], "add": [new], "inplace": False, "at": j}


BOX_RE = re.compile(r"^(\s*- \[)( |x|X)(\])")


def tick(lines: list, i: int, sub: str, on: bool) -> tuple:
    """1 `- [ ]` box under the item, named by its exact line -> `[x]` / `[ ]`."""
    j = sub_end(lines, i)
    hit = [k for k in range(i + 1, j) if lines[k] == sub]
    if len(hit) != 1 or not BOX_RE.match(sub):
        raise Miss("that box changed in the file since you opened the item")
    new = BOX_RE.sub(lambda m: m.group(1) + ("x" if on else " ") + m.group(3), sub, count=1)
    if new == sub:
        raise ValueError("nothing changed")
    k = hit[0]
    return lines[:k] + [new] + lines[k + 1:], {"op": "tick", "rem": [sub], "add": [new], "inplace": True, "at": k}


def _sec_span(lines: list, to: str):
    return next(((a, b) for m, a, b in sections(lines) if m and a >= 0 and same_sec(m, to)), None)


def _make_sec(lines: list, to: str) -> list:
    """missing `## <to>` -> made in the canonical order (before the next section that exists, else at the end)."""
    rank = next((n for n, m in enumerate(ORDER) if same_sec(m, to)), len(ORDER))
    at = len(lines)
    for later in ORDER[rank + 1:]:
        sp = _sec_span(lines, later)
        if sp:
            at = sp[0]
            break
    head = next((m for m in ORDER if same_sec(m, to)), to)
    if at == len(lines):
        nl = bool(lines) and lines[-1] == ""                # a last "" = the file's final newline: keep it last
        body = lines[:-1] if nl else lines
        return body + ([""] if body and body[-1].strip() else []) + ["## " + head] + ([""] if nl else [])
    return lines[:at] + ["## " + head, ""] + lines[at:]


def move(lines: list, i: int, to: str, today: str) -> tuple:
    """block -> `## <to>` · ✔️ = on top + an `@<month-day>` stamp (= todo_tidy.put_done) · any other = after its last item."""
    j = block_end(lines, i)
    its = items(lines)
    cur = next(x[2] for x in its if x[0] == i)
    if same_sec(cur, to):
        raise ValueError("already there")
    anchor, blk = _anchor(lines, i), lines[i:j]
    rest, made = lines[:i] + lines[j:], None
    if not _sec_span(rest, to):
        full = _make_sec(rest, to)
        p = next((n for n, (x, y) in enumerate(zip(rest, full)) if x != y), len(rest))
        made = {"at": p, "run": full[p:p + len(full) - len(rest)]}          # undo takes the new section out again
        rest = full
    a, b = _sec_span(rest, to)
    new = list(blk)
    if _base(to).startswith(DONE):
        new[0] = re.sub(r"^- (?:👀\s*)?", "- @" + today + " ", blk[0], count=1)
        at = a + 1
    else:
        inside = [x for x in items(rest) if a < x[0] < b]
        at = inside[-1][1] if inside else a + 1
    out = rest[:at] + new + rest[at:]
    return out, {"op": "move", "to": to, "from": cur, "rem": blk, "add": new, "inplace": False, "at": at, "anchor": anchor,
                 **({"made": made} if made else {})}


def n_subs(lines: list, i: int) -> int:
    """sub-bullets (any depth) in the block of the bullet at i = what a delete takes along."""
    return sum(1 for l in lines[i + 1:sub_end(lines, i)] if BULLET_RE.match(l))


def delete(lines: list, i: int, subs: int | None = None) -> tuple:
    """top-level item -> anchored by section + the item before it · nested bullet -> by the line right above it.
    subs = how many sub-bullets the page showed under it: more in the file now (someone added one after the
    page was built) -> Miss, never delete a line nobody saw · None = the caller sent no count."""
    j = sub_end(lines, i)
    if subs is not None and n_subs(lines, i) > subs:
        raise Miss(f"{n_subs(lines, i) - subs} sub-bullet(s) were added under this item since the page was built: reload, then delete")
    anchor = {"after": lines[i - 1]} if nested(lines[i]) else _anchor(lines, i)
    rec = {"op": "delete", "rem": lines[i:j], "add": [], "inplace": False, "at": i, "anchor": anchor}
    return lines[:i] + lines[j:], rec


def _find_run(lines: list, run: list, near: int) -> int:
    n = len(run)
    hits = [k for k in range(len(lines) - n + 1) if lines[k:k + n] == run]
    if not hits:
        raise Miss("can't undo: that text was changed after your edit (git still has both)")
    return min(hits, key=lambda k: abs(k - near))


def _spot(lines: list, anchor: dict) -> int | None:
    """the exact spot a top-level block was cut from: between the same 2 lines, in the same section · None = those
    changed (or 2 blank lines that fit more than one place) -> the caller falls back to section + item before."""
    if "at" not in anchor:                                   # a journal record from before this field
        return None
    n, up, down = len(lines), anchor.get("up"), anchor.get("down")
    hits = []
    for m, a, b in sections(lines):
        if (lines[a] if m and a >= 0 else None) == anchor.get("sec"):
            hits += [k for k in range(a + 1, b + 1) if (lines[k - 1] if k else None) == up and (lines[k] if k < n else None) == down]
    if anchor["at"] in hits:
        return anchor["at"]
    if not hits or (len(hits) > 1 and not (up or "").strip() and not (down or "").strip()):
        return None
    return min(hits, key=lambda k: abs(k - anchor["at"]))


def _unmake(lines: list, made: dict) -> list:
    """a move made its target section: take it out again when nobody filled it since."""
    run, near = made.get("run") or [], int(made.get("at", 0))
    n = len(run)
    hits = [k for k in range(len(lines) - n + 1) if lines[k:k + n] == run] if n else []
    if not hits:
        return lines
    k = min(hits, key=lambda h: abs(h - near))
    head = next((h for h in range(k, k + n) if lines[h].startswith("## ")), None)
    span = next(((a, b) for _, a, b in sections(lines) if a == head), None) if head is not None else None
    if not span or any(l.strip() for l in lines[span[0] + 1:span[1]]):
        return lines
    return lines[:k] + lines[k + n:]


def _put_back(lines: list, blk: list, anchor: dict, near: int = 0) -> list:
    if "after" in anchor:                                    # nested bullet: right under the line it sat under
        hits = [k for k, l in enumerate(lines) if l == anchor["after"]]
        if not hits:
            raise Miss("can't undo: the line above it was changed (git still has both)")
        k = min(hits, key=lambda h: abs(h + 1 - near))
        return lines[:k + 1] + blk + lines[k + 1:]
    k = _spot(lines, anchor)
    if k is not None:
        return lines[:k] + blk + lines[k:]
    secs = sections(lines)
    sp = next(((a, b) for m, a, b in secs if a >= 0 and lines[a] == anchor.get("sec")), None)
    if not sp and anchor.get("sec"):
        m0 = SEC_RE.match(anchor["sec"])
        sp = _sec_span(lines, m0.group(1)) if m0 else None
    if not sp:
        if anchor.get("sec"):
            raise Miss("can't undo: the section it came from is gone")
        sp = (-1, secs[0][2])                                # the item sat above the 1st heading
    a, b = sp
    inside = [x for x in items(lines) if a < x[0] < b]
    prev = next((x for x in inside if lines[x[0]] == anchor.get("prev")), None) if anchor.get("prev") else None
    at = prev[1] if prev else (inside[0][0] if inside else a + 1)
    return lines[:at] + blk + lines[at:]


def undo(lines: list, rec: dict) -> list:
    add, rem = rec.get("add") or [], rec.get("rem") or []
    if add:
        k = _find_run(lines, add, int(rec.get("at", 0)))
        if rec.get("inplace"):
            return lines[:k] + rem + lines[k + len(add):]
        lines = lines[:k] + lines[k + len(add):]
    if rec.get("made"):
        lines = _unmake(lines, rec["made"])
    if rem:
        lines = _put_back(lines, rem, rec.get("anchor") or {}, int(rec.get("at", 0)))
    return lines


def view(lines: list, k: str) -> dict:
    i, j, sec = find(lines, k)
    return {"line": lines[i], "text": lines[i][BULLET_RE.match(lines[i]).end():], "n": i + 1, "sec": sec or "", "sub": lines[i + 1:j], "k": k}


# ── journal: every write + what it removed (delete = nothing is ever only in RAM) ──
class Journal:
    def __init__(self, path: Path):
        self.path = path

    def add(self, rec: dict) -> str:
        rec = dict(rec, id=f"{int(time.time() * 1000):x}{hashlib.sha1(json.dumps(rec, ensure_ascii=False).encode()).hexdigest()[:4]}",
                   ts=time.strftime("%Y-%m-%d %H:%M:%S"))
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            old = self.path.read_text(encoding="utf-8").splitlines() if self.path.exists() else []
            old = old[-JOURNAL_MAX:] + [json.dumps(rec, ensure_ascii=False)]
            tmp = self.path.with_name(self.path.name + "~")
            tmp.write_text("\n".join(old) + "\n", encoding="utf-8")
            tmp.chmod(0o600)
            tmp.replace(self.path)
        except OSError:
            pass                                             # no journal ≠ no write: git + the reply's rec still hold it
        return rec["id"]

    def stash(self, prev: bytes) -> str | None:
        """Whole-file save (/api/save): the bytes it is about to replace -> `<journal>.saves/<name>` (0600, the newest
        SAVES_MAX are kept) · name or None (no stash ≠ no save). Own files, not a journal line: add() rewrites all lines."""
        d, name = self.path.with_name(self.path.name + ".saves"), f"{time.time_ns():020d}.md"
        try:
            d.mkdir(mode=0o700, parents=True, exist_ok=True)
            fd = os.open(d / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(prev)
            for old in sorted(d.glob("[0-9]*.md"))[:-SAVES_MAX]:
                old.unlink(missing_ok=True)
            return name
        except OSError:
            return None

    def stashed(self, name: str) -> bytes | None:
        try:
            return (self.path.with_name(self.path.name + ".saves") / Path(name).name).read_bytes()
        except OSError:
            return None

    def get(self, rid: str) -> dict | None:
        try:
            for l in reversed(self.path.read_text(encoding="utf-8").splitlines()):
                r = json.loads(l)
                if r.get("id") == rid:
                    return r
        except (OSError, ValueError):
            pass
        return None

    def undone(self, rid: str) -> bool:
        try:
            return any(json.loads(l).get("undoes") == rid for l in self.path.read_text(encoding="utf-8").splitlines())
        except (OSError, ValueError):
            return False


def apply(lines: list, op: str, k: str, d: dict, today: str) -> tuple:
    """1 op on the current lines -> (lines, rec, new key | None) · ValueError = bad ask (400) · Miss = 409."""
    i, _, _ = find(lines, k, d.get("which") if isinstance(d.get("which"), dict) else None)
    if op == "edit":
        out, rec = edit(lines, i, d.get("text", ""))
    elif op == "note":
        out, rec = note(lines, i, d.get("text", ""), today)
    elif op == "move":
        if nested(lines[i]):
            raise ValueError("move = top-level todo items only")
        to = str(d.get("to", ""))
        if not any(same_sec(m, to) for m in ORDER):
            raise ValueError("no such section")
        out, rec = move(lines, i, to, today)
    elif op == "delete":
        subs = d.get("subs")
        out, rec = delete(lines, i, subs if isinstance(subs, int) and not isinstance(subs, bool) and subs >= 0 else None)
    elif op == "tick":
        out, rec = tick(lines, i, str(d.get("sub", "")), bool(d.get("on")))
    else:
        raise ValueError("no such op")
    nk = None if op == "delete" else key(rec["add"][0] if op in ("edit", "move") else lines[i])
    return out, rec, nk


def main(a: list) -> int:
    if not a or a[0] in ("-h", "--help"):
        print(__doc__.strip())
        return 0
    if a[0] in ("-V", "--version"):
        print(VERSION)
        return 0
    if a[0] in ("-l", "--list") and len(a) == 2:
        lines = Path(a[1]).read_text(encoding="utf-8").split("\n")
        for i, _, sec in items(lines):
            print(key(lines[i]), sec or "-", lines[i][:90])
        return 0
    if a[0] in ("-k", "--key") and len(a) == 3:
        lines = Path(a[2]).read_text(encoding="utf-8").split("\n")
        try:
            v = view(lines, a[1])
        except Miss as e:
            print(e, file=sys.stderr)
            return 1
        print("\n".join([f"## {v['sec']} · line {v['n']}", v["line"]] + v["sub"]))
        return 0
    print("usage: kbitems.py -l, --list <todo.md> | -k, --key <key> <todo.md> | -h, --help | -V, --version", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

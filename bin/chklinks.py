#!/usr/bin/env python3
"""chklinks - audit (and optionally auto-fix) internal markdown links across your tree.

Why: moved/renamed files leave dead md links - find them, fix the unambiguous ones.

Scans every *.md under the root and reports `[text](target)` links whose target does not
resolve. Only LOCAL links count (relative paths, or absolute paths that point inside the
root). Web links, mailto/geo/tel/etc. URI schemes, pure #anchors and links pointing outside
the root are left alone. A `[x](y)` inside inline code or a ``` fence is text, not a link
(it renders as code) and is skipped. Dot-dirs, junk dirs (venv, node_modules ...) and the
archive dir from onething.toml are skipped.

  -f, --fix    repair broken local links deterministically: if exactly one file with the
               linked basename exists under the root, rewrite the link to the correct
               relative path. With several candidates pick the one sharing the most path
               components with the original target; on a tie leave it untouched. Never
               invents a target - links whose file exists nowhere are reported, not changed.
  -j, --json   machine-readable report (no-fix mode only)

Usage:
    chklinks.py [root]          # report (default root = onething.toml root, or $ONETHING_ROOT)
    chklinks.py --fix [root]    # repair what is deterministically resolvable, report the rest
Exit 0 = nothing broken (or all fixed), 1 = unresolved broken links remain.
"""
import os
import re
import sys
import json
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kitconf  # noqa: E402
from kbserve import linked_worktree  # noqa: E402  (same fence as the site)

JUNK_DIRS = {"venv", ".venv", "env", "node_modules", "site-packages", "__pycache__"}
ARCHIVE = kitconf.ARCHIVE_DIR

LINK_RE   = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
FENCE_RE  = re.compile(r"^(```|~~~).*?^\1[^\n]*$", re.M | re.S)
BLOCK_TAGS = ("address|article|aside|blockquote|body|canvas|center|details|dialog|dd|div|dl|dt|fieldset|figcaption|figure"
              "|footer|form|h[1-6]|header|hgroup|hr|html|iframe|li|main|math|menu|nav|noscript|ol|p|pre|script|section|style"
              "|summary|svg|table|tbody|td|tfoot|th|thead|tr|ul|video")
# a line opening with a block-level tag is raw html: a [x](y) inside is literal text (inline tags like <kbd> are not)
HTML_LINE_RE = re.compile(rf"^ {{0,3}}(?:<!--|</?(?:{BLOCK_TAGS})\b)[^\n]*$", re.M | re.I)
CODE_RE   = re.compile(r"(`+)(?!`)(?:(?!\n[ \t]*\n).)+?(?<!`)\1(?!`)", re.S)   # never across a blank line

def mask_code(text: str) -> str:
    """Blank fenced blocks + inline code spans (same length, newlines kept): a `[x](y)` shown
    as code is not a link (it renders as text), e.g. `[name](some link)` in a format rule."""
    blank = lambda m: re.sub(r"[^\n]", " ", m.group(0))
    text = CODE_RE.sub(blank, FENCE_RE.sub(blank, text))
    return HTML_LINE_RE.sub(lambda m: m.group(0) if 'markdown="1"' in m.group(0) else blank(m), text)

def skipped(p: Path, root: Path) -> bool:
    """True when p (a file or dir under root) is outside the scanned set."""
    try:
        rel = p.relative_to(root)
    except ValueError:
        return True
    if any(part.startswith(".") or part in JUNK_DIRS for part in rel.parts):
        return True
    if p.is_dir() and linked_worktree(p):                # a git worktree = second checkout, never on the site
        return True
    return bool(ARCHIVE) and (rel.as_posix() == ARCHIVE or rel.as_posix().startswith(ARCHIVE + "/"))

def walk(root: Path):
    """yield every non-skipped file under root (symlinked dirs are not entered)."""
    for dirpath, dirs, files in os.walk(root, followlinks=False):
        dp = Path(dirpath)
        dirs[:] = [d for d in dirs if not skipped(dp / d, root) and not (dp / d).is_symlink()]
        for f in files:
            yield dp / f

def in_kb(p: Path, root: Path) -> bool:
    return root in p.parents and not skipped(p, root)

def link_path(raw, src_dir, root):
    """raw link target -> (path_token, abs_dest) for LOCAL links, else None to skip."""
    t = raw.strip()
    if not t or t.startswith(("<", "{", "#")):        # autolink / templated / pure anchor
        return None
    if re.match(r"^[a-z][a-z0-9+.-]*:", t):           # URI scheme: http(s)/mailto/geo/tel/file/data...
        return None
    tok  = t.split()[0].split("#", 1)[0]              # drop `"title"` and #anchor
    if not tok:
        return None
    dest = (Path(tok) if os.path.isabs(tok) else (src_dir / tok)).resolve()
    if "?" in tok and not dest.exists():              # `page.html?view` = a query on a real file, not a file name
        bare = tok.split("?", 1)[0]
        bd = (Path(bare) if os.path.isabs(bare) else (src_dir / bare)).resolve()
        if bare and bd.exists():
            tok, dest = bare, bd
    if os.path.isabs(tok) and root not in dest.parents and dest != root:
        return None                                   # absolute link pointing outside the root -> not ours
    return tok, dest

def scan(root):
    """-> ({src_rel: [(raw, abs_dest), ...]} of broken local links, n_files, n_links)."""
    broken, n_files, n_links = {}, 0, 0
    for md in walk(root):
        if md.suffix != ".md":
            continue
        if md.is_symlink():
            # same file, 2 paths: relative links can only be right for one of them.
            # Check the real file; --fix on the alias would just ping-pong.
            continue
        n_files += 1
        try:
            text = md.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for m in LINK_RE.finditer(mask_code(text)):
            lp = link_path(m.group(1), md.parent, root)
            if lp is None:
                continue
            n_links += 1
            tok, dest = lp
            if not dest.exists():
                broken.setdefault(str(md.relative_to(root)), []).append((m.group(1), str(dest)))
    return broken, n_files, n_links

def build_index(root):
    idx = {}
    for p in walk(root):
        try:
            if not p.is_symlink():
                idx.setdefault(p.name, []).append(p)
        except OSError:
            pass
    return idx

def resolve(raw, src_abs, index, root):
    """Deterministically map a broken target -> (abs_target, reason). reason in moved/ambiguous/missing."""
    tok  = raw.strip().split()[0].split("#", 1)[0]
    cands = [p for p in index.get(os.path.basename(tok), []) if p != src_abs]
    if not cands:
        return None, "missing"
    if len(cands) == 1:
        return cands[0], "moved"
    # several files share the basename -> prefer the one sharing the most path components
    want = {s for s in tok.split("/") if s not in ("", ".", "..")}
    scored = sorted(cands, key=lambda p: len(want & set(p.relative_to(root).parts)), reverse=True)
    top = len(want & set(scored[0].relative_to(root).parts))
    if top > 0 and (len(scored) == 1 or top > len(want & set(scored[1].relative_to(root).parts))):
        return scored[0], "moved"
    return None, "ambiguous"

def main():
    root = kitconf.ROOT
    args = sys.argv[1:]
    if {"-h", "--help"} & set(args):
        print(__doc__.split("\n", 2)[2].rstrip())
        print("\nexamples:\n  chklinks.py                 # report broken links in the tree\n"
              "  chklinks.py --fix           # rewrite the deterministically resolvable ones\n"
              "  chklinks.py --json notes/projects   # machine report for one subtree")
        return 0
    unknown = [a for a in args if a.startswith("-") and a not in ("-f", "--fix", "-j", "--json")]
    if unknown or len([a for a in args if not a.startswith("-")]) > 1:      # a mistyped `--fxi` was a silent report-only scan
        print(f"chklinks: unknown argument {' '.join(unknown) or '(2 roots)'} · flags: -f/--fix · -j/--json · -h/--help", file=sys.stderr)
        return 2
    do_fix  = bool({"-f", "--fix"} & set(args))
    as_json = bool({"-j", "--json"} & set(args))
    rest = [a for a in args if not a.startswith("-")]
    if rest:
        root = Path(os.path.expanduser(rest[0])).resolve()

    broken, n_files, n_links = scan(root)

    if as_json and not do_fix:
        print(json.dumps(broken, indent=2)); return 1 if broken else 0

    index = build_index(root)

    fixed, ambiguous, missing = [], [], []
    edits = {}   # src_rel -> {old_substr: new_substr}
    for src in sorted(broken):
        src_abs = root / src
        for raw, _dest in broken[src]:
            tgt, why = resolve(raw, src_abs, index, root)
            if why == "moved":
                tok = raw.strip().split()[0].split("#", 1)[0]
                new_rel = os.path.relpath(tgt, src_abs.parent)
                new_raw = raw.replace(tok, new_rel, 1)
                fixed.append((src, raw, new_raw))
                edits.setdefault(src, {})[f"]({raw})"] = f"]({new_raw})"
            elif why == "ambiguous":
                ambiguous.append((src, raw, [str(p.relative_to(root)) for p in index[os.path.basename(raw.strip().split()[0].split('#',1)[0])]]))
            else:
                missing.append((src, raw))

    if do_fix:
        for src, repl in edits.items():
            f = root / src
            text = f.read_text(encoding="utf-8", errors="replace")
            for old, new in repl.items():
                text = text.replace(old, new)
            f.write_text(text)
        print(f"fixed {len(fixed)} link(s) in {len(edits)} file(s)\n")
        for src, old, new in fixed:
            print(f"  {src}:  {old}  ->  {new}")
    else:
        nb = sum(len(v) for v in broken.values())
        print(f"scanned {n_files} files · {n_links} local links · {nb} broken in {len(broken)} files")
        print(f"  -> {len(fixed)} auto-fixable (run --fix) · {len(ambiguous)} ambiguous · {len(missing)} missing target\n")
        for src, raw, new in fixed:
            print(f"  [fix] {src}: {raw}  ->  {new}")

    if ambiguous:
        print("\nambiguous (several candidates - left untouched):")
        for src, raw, cands in ambiguous:
            print(f"  {src}: {raw}   candidates: {', '.join(cands)}")
    if missing:
        print("\nmissing (target exists nowhere under the root - not changed):")
        for src, raw in missing:
            print(f"  {src}: {raw}")

    return 1 if (ambiguous or missing) else 0

if __name__ == "__main__":
    sys.exit(main())

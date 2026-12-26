"""mkdocs hook - makes quickly-typed md render the way it reads.

Python-Markdown wants a blank line before a list; many phone editors do not care, so a
note like
    Marcus Aurelius - the obstacle is the way
    - stoicism as armor
melts into one paragraph. The blank is inserted at render time only: the source md and
the stage stay byte-identical (text search, line numbers, edit all see the real file).
Wired in by mksite render_config() (`hooks:`), not by the canonical mkdocs.yml.
"""
import os
import re

# -- stage image -> site = hardlink, not a copy ---------------------------------
# mkdocs copies every docs_dir image into site_dir on every build. Stage and site live
# in the same work dir, so a hardlink writes 0 bytes. Images only, docs_dir only
# (theme/venv files keep the real copy) · dst is unlinked first: copyfile onto a shared
# inode would write THROUGH to the stage (and to the source if the stage linked it) ·
# a failed link falls back to mkdocs' own copy.
IMG = {".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".bmp", ".ico", ".avif"}   # = mksite IMAGE_SUFFIXES
DOCS = ""
_COPY = None


def site_copy(src: str, dst: str) -> None:
    if DOCS and os.path.splitext(src)[1].lower() in IMG and os.path.realpath(src).startswith(DOCS + os.sep):
        if os.path.isdir(dst):
            dst = os.path.join(dst, os.path.basename(src))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        try:
            if os.path.lexists(dst):
                os.unlink(dst)
            os.link(src, dst)
            return
        except OSError:
            pass
    _COPY(src, dst)


def on_config(config):
    global DOCS, _COPY
    from mkdocs import utils
    DOCS = os.path.realpath(config["docs_dir"])
    if _COPY is None:
        _COPY = utils.copy_file
    utils.copy_file = site_copy                     # files.File.copy_file calls utils.copy_file at run time
    return config


LIST = re.compile(r"^ {0,3}(?:[-*+]|\d+[.)]) +\S")
FENCE = re.compile(r"^\s*(?:```|~~~)")
HEAD = re.compile(r"^ {0,3}#{1,6}\s")


def loosen(md: str) -> str:
    out, fence, in_list = [], False, False
    for line in md.split("\n"):
        if FENCE.match(line):
            fence = not fence
        elif not fence:
            if not line.strip() or HEAD.match(line):
                in_list = False                     # blank / heading ends the list
            elif LIST.match(line):
                if not in_list and out and out[-1].strip():
                    out.append("")                  # the fix: text line -> list
                in_list = True
            # other lines (incl. lazy continuations inside a list) pass through
        out.append(line)
    return "\n".join(out)


# Obsidian callouts `> [!tip]+ title` -> Material admonitions (!!! open · ??? folded · ???+ foldable-open).
# All Obsidian types + aliases · GitHub alerts (NOTE TIP IMPORTANT WARNING CAUTION) use the same syntax.
CALLOUT = re.compile(r"^ {0,3}> ?\[!([A-Za-z-]+)\]([+-]?) *(.*)$")
QUOTE = re.compile(r"^ {0,3}> ?(.*)$")
CALLOUT_TYPE = {   # Obsidian alias -> Material type (unknown -> note, label kept as the title)
    "note": "note", "abstract": "abstract", "summary": "abstract", "tldr": "abstract", "info": "info",
    "tip": "tip", "hint": "tip", "important": "tip", "success": "success", "check": "success", "done": "success",
    "question": "question", "help": "question", "faq": "question", "warning": "warning", "caution": "warning",
    "attention": "warning", "failure": "failure", "fail": "failure", "missing": "failure", "danger": "danger",
    "error": "danger", "bug": "bug", "example": "example", "quote": "quote", "cite": "quote"}


def callouts(md: str) -> str:
    lines, out, fence, i = md.split("\n"), [], False, 0
    while i < len(lines):
        line = lines[i]
        if FENCE.match(line):
            fence = not fence
        m = not fence and CALLOUT.match(line)
        if not m:
            out.append(line); i += 1
            continue
        kind, fold, title = m.group(1).lower(), m.group(2), m.group(3).strip()
        body = []
        i += 1
        while i < len(lines) and QUOTE.match(lines[i]):
            body.append(QUOTE.match(lines[i]).group(1)); i += 1
        mat = CALLOUT_TYPE.get(kind, "note")
        title = title or (kind.capitalize() if mat != kind else "")
        mark = "!!!" if not fold else ("???+" if fold == "+" else "???")
        if out and out[-1].strip():
            out.append("")
        out.append(f'{mark} {mat}' + (' "' + title.replace('"', "'") + '"' if title else ""))
        out.extend(("    " + b) if b.strip() else "" for b in callouts(loosen("\n".join(body))).split("\n"))   # nested `>> [!x]` · list in the body
        out.append("")
    return "\n".join(out)


# -- md aliases: an in-tree symlink to another md file --------------------------
# mksite never stages a symlink (no duplicate page), so every link to the alias would be
# a 404. mksite writes {alias: target} (root-relative) next to the stage; links are
# rewritten to the target at render time (the source md stays byte-identical) and
# on_post_build drops a redirect stub at the alias url (typed urls, old bookmarks).
ALIASES: dict = {}
MDLINK = re.compile(r"(\]\(\s*<?)([^)\s<>#?]+\.md)(?=[#?)\s>])")     # [t](x.md#a) · [t](<x.md>)
REFDEF = re.compile(r"^( {0,3}\[[^\]]+\]:\s*<?)([^\s<>#?]+\.md)(?=[#?\s>]|$)")   # [t]: x.md
CODE = re.compile(r"(`+)[^`]*?\1")


def load_aliases(docs_dir: str) -> dict:
    import json
    p = os.path.join(os.path.dirname(os.path.normpath(docs_dir)), "aliases.json")
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def root_abs() -> str:
    """the source tree's absolute path with a trailing slash (mksite exports ONETHING_ROOT), or ''."""
    r = os.environ.get("ONETHING_ROOT", "").replace("\\", "/").rstrip("/")
    return r + "/" if r else ""


def alias_links(md: str, src: str, aliases: dict, root: str = None) -> str:
    """Links (md) to an alias -> the same link to its target · absolute links into the
    source tree (`/path/to/root/x.md`) -> page-relative, so they resolve on the site.
    Code spans + fences untouched · other absolute paths untouched."""
    import posixpath
    root = root_abs() if root is None else root
    base = posixpath.dirname(src.replace("\\", "/"))

    def fix(m):
        t = m.group(2)
        if "://" in t:
            return m.group(0)
        if t.startswith("/"):
            if not root or not t.startswith(root):
                return m.group(0)
            rel = posixpath.normpath(t[len(root):])
            if rel.startswith(".."):                         # outside the tree -> as-is
                return m.group(0)
            return m.group(1) + posixpath.relpath(aliases.get(rel, rel), base or ".")
        hit = aliases.get(posixpath.normpath(posixpath.join(base, t)))
        return m.group(1) + posixpath.relpath(hit, base or ".") if hit else m.group(0)

    def line_fix(line: str) -> str:
        out, last = [], 0
        for c in CODE.finditer(line):                       # only rewrite outside `code`
            out.append(MDLINK.sub(fix, line[last:c.start()])); out.append(c.group(0)); last = c.end()
        out.append(MDLINK.sub(fix, line[last:]))
        return REFDEF.sub(fix, "".join(out))

    res, fence = [], False
    for line in md.split("\n"):
        if FENCE.match(line):
            fence = not fence
        res.append(line if fence or FENCE.match(line) else line_fix(line))
    return "\n".join(res)


def html_url(rel: str) -> str:
    """= mksite._html_url: README.md / index.md -> <dir>/index.html."""
    d, n = os.path.split(rel)
    if n.lower() in ("readme.md", "index.md"):
        return os.path.join(d, "index.html") if d else "index.html"
    return rel[:-3] + ".html"


def stub_html(alias: str, target: str) -> str:
    import html as _h
    href = _h.escape(os.path.relpath(html_url(target), os.path.dirname(html_url(alias)) or "."))
    return ('<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">'
            f'<title>{_h.escape(os.path.basename(target))}</title>'
            f'<link rel="canonical" href="{href}"><meta http-equiv="refresh" content="0; url={href}">'
            f'<script>location.replace("{href}"+location.hash)</script>'
            f'<p>{_h.escape(os.path.basename(alias))} -> <a href="{href}">{_h.escape(target)}</a></p>\n')


PLUG: tuple = ([], None)          # (plugin modules, ctx) · the owner's `page` hooks (bin/plugins.py), loaded once per build


def load_plugins() -> tuple:
    import sys
    here = os.path.dirname(os.path.abspath(__file__))
    bin_dir = os.path.normpath(os.path.join(here, "..", "..", "bin"))
    try:
        if bin_dir not in sys.path:
            sys.path.insert(0, bin_dir)
        import plugins
        return plugins.for_hook() + (plugins,)
    except Exception as e:                           # noqa: BLE001  no plugin may take the build down
        print(f"  ⚠️ plugins not loaded in the page hook ({type(e).__name__}: {e})", file=sys.stderr)
        return [], None, None


def on_pre_build(config):
    global ALIASES, PLUG
    ALIASES = load_aliases(config["docs_dir"])
    PLUG = load_plugins()


def on_post_build(config):
    """Alias url -> tiny redirect to the target · never over a real page."""
    for alias, target in ALIASES.items():
        out = os.path.join(config["site_dir"], html_url(alias))
        if os.path.exists(out) or not os.path.isdir(os.path.dirname(out) or "."):
            continue
        with open(out, "w", encoding="utf-8") as f:
            f.write(stub_html(alias, target))


# -- a stray `</x` must not eat the rest of the page -------------------------------
# Python-Markdown's raw-html pass runs before code spans exist, so `read _ </dev/zero` (in a code
# span or in prose) looks like an end tag. The html parser then searches for its `>` and skips
# quoted text on the way: one apostrophe later, everything up to the end of the file is "inside the
# tag" and silently dropped (no warning, the build is green). Shield: the `<` of every `</letter…`
# that is NOT a plain end tag (`</div>` · `</summary >`) becomes a Unicode noncharacter before
# markdown runs, and `&lt;` again on the finished page. The md file is never touched.
_LT = "\ufdd0"
_STRAY_END = re.compile(r"</(?=[A-Za-z])(?![A-Za-z][A-Za-z0-9:-]*\s*>)")


def shield(md: str) -> str:
    return _STRAY_END.sub(_LT + "/", md) if "</" in md else md


def unshield(html: str) -> str:
    return html.replace(_LT, "&lt;") if _LT in html else html


def on_page_markdown(markdown, page, config, files):
    if PLUG[0]:                                      # the owner's page hooks first, the kit's fixes run on their output
        markdown = PLUG[2].pipe(PLUG[0], PLUG[1], page.file.src_uri, markdown, page.meta or {})
    md = alias_links(markdown, page.file.src_uri, ALIASES)
    return shield(loosen(callouts(md)))


# -- stable decision-record anchors ---------------------------------------------
# `### ADR-005 2026-01-20 title (Proposed)` slugs to `#adr-005-2026-01-20-title-proposed`, so
# the link dies the day the status flips to Accepted. The heading id becomes `adr-005`
# (permalink + TOC follow) and the old slug stays as a hidden alias so older links still
# land. Bullet form `- **ADR-028** ...` gets `id="adr-028"` on its li. The first record
# per number on a page wins (a second one keeps its slug, never a duplicate id).
# The prefix is `ADR` or `D` followed by a 3-digit number.
REC_HEAD = re.compile(r'<h([1-6]) id="((adr|d)-(\d{3})[^"]*)"')
REC_LI = re.compile(r'<li>(\s*)<strong>((?:ADR|D)-(\d{3}))</strong>')


def stable_records(html: str, toc=None) -> str:
    seen, remap = set(), {}

    def head(m):
        old, new = m.group(2), f"{m.group(3)}-{m.group(4)}"
        if new in seen or old == new:
            seen.add(new)
            return m.group(0)
        seen.add(new)
        remap[old] = new
        return f'<h{m.group(1)} id="{new}"'

    out = REC_HEAD.sub(head, html)
    for old, new in remap.items():
        out = out.replace(f'href="#{old}"', f'href="#{new}"')                      # permalink
        out = re.sub(rf'(<h[1-6] id="{new}"[^>]*>)', rf'\1<span id="{old}" class="kb-alias"></span>', out, count=1)

    def li(m):
        new = m.group(2).lower()
        if new in seen:
            return m.group(0)
        seen.add(new)
        return f'<li id="{new}">{m.group(1)}<strong>{m.group(2)}</strong>'

    out = REC_LI.sub(li, out)
    if toc is not None and remap:
        stack = list(toc)
        while stack:
            it = stack.pop()
            if getattr(it, "id", None) in remap:
                it.id = remap[it.id]
            stack.extend(getattr(it, "children", []) or [])
    return out


# ── calm record headings ──────────────────────────────────────────────────────
# `D-012 @1114 · output name = <name>_MMDD.wav · Accepted (owner)` is a lot of heading. Page: date and
# status go small and grey, the title keeps its size. Side navigation: number + the first four words.
REC_TEXT = re.compile(r"^((?:ADR|D)-\d{3})\s+@(\d{4})\s+·\s+(.*)$", re.S)
REC_STATUS = re.compile(r"^(?:✔️|✔|✅|❌|💬|⏸️|🔵|Accepted|Proposed|Superseded|Rejected)|decides|\(🦠", re.I)
REC_INNER = re.compile(r'(<h[1-6] id="(?:adr|d)-\d{3}[^"]*">(?:<span[^>]*class="kb-alias"></span>)?)(.*?)(<a class="headerlink"|</h[1-6]>)', re.S)


def record_parts(text: str):
    """`D-005 @1120 · title · more · Status` -> (D-005, 1120, title · more, status) · None: not a record heading."""
    m = REC_TEXT.match(text.strip())
    if not m:
        return None
    rest = m.group(3).split(" · ")
    status = rest.pop() if len(rest) > 1 and REC_STATUS.search(rest[-1].strip()) else ""
    return m.group(1), m.group(2), " · ".join(rest), status


def calm_records(html: str, toc=None) -> str:
    def inner(m):
        p = record_parts(m.group(2))
        if not p or "<" in m.group(2).split(" · ")[0]:
            return m.group(0)
        d, mmdd, title, status = p
        meta = f' <small class="kb-dmeta">· {status}</small>' if status else ""
        return f'{m.group(1)}{d} <small class="kb-dmeta">@{mmdd}</small> {title}{meta}{m.group(3)}'

    out = REC_INNER.sub(inner, html)
    stack = list(toc or [])
    while stack:
        it = stack.pop()
        p = record_parts(getattr(it, "title", "") or "")
        if p:
            w = p[2].split()
            it.title = f"{p[0]} {' '.join(w[:4])}{'…' if len(w) > 4 else ''}"
        stack.extend(getattr(it, "children", []) or [])
    return out


# ── links to files the site does not carry ────────────────────────────────────
# The site publishes md + images only, so a link to a script, a .tsv, a .ods, a pdf or a folder that
# EXISTS in the notes tree was a 404. That is not rot (the link is right on the machine), so it is
# rendered as a marked label instead of a link; the title says where the file lives. A target that
# exists nowhere stays a link: real rot, and the checker keeps reporting it. An absolute path into
# the tree that IS on the site is rewritten to the page. A path OUTSIDE the tree that exists on this
# machine (`../../dotfiles/x`, `/home/me/x`) is a label too: no web page can open it.
_A =re.compile(r'<a\s([^>]*?)href="([^"]*)"([^>]*)>(.*?)</a>', re.S)
_SCHEME = re.compile(r"^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|//|#)")
_DESTS: tuple = (None, frozenset(), {})


_REC_FRAG = re.compile(r"((?:adr|d)-\d{3})-.")
_NO_LOOK = (".ssh", ".gnupg")                         # home folders the hook never even checks for existence


def _home(rel: str, projects_dir: str = "") -> str:
    """the area or project a page belongs to: `area` · `pr/<name>` (each project is a home of its own)."""
    pd = projects_dir.strip("/")
    p = rel.split("/")
    if pd and rel.startswith(pd + "/"):
        return "/".join(p[:pd.count("/") + 2])
    return p[0]


def private_dirs() -> list:
    home = os.path.expanduser("~")
    extra = [d for d in os.environ.get("ONETHING_PRIVATE_DIRS", "").split(os.pathsep) if d]
    return [os.path.normpath(d) for d in [os.path.join(home, n) for n in _NO_LOOK] + extra]


def off_links(html: str, page_dest: str, dests, root_dir: str, names=None) -> str:
    """page_dest = this page's site path (`projects/x/notes.html`) · dests = every site path · root_dir = the notes tree ·
    names = {source file name: (site paths)}: a target that is gone but has exactly ONE file of that name on the site
    (several: the one in the dead target's own area or project) is healed to it, with `title="moved to …"`, because a
    folder reorg breaks every inbound link at once. The md keeps its stale link: `chklinks --fix` is the real repair.
    Outside the tree: a label if it exists on this machine (private_dirs are never looked at), else untouched.
    Same-page `#adr-005-old-slug` that nothing on the page has -> `#adr-005` (the short id is stable, see stable_records)."""
    import html as _h
    names = names or {}
    from urllib.parse import unquote
    if not root_dir or "<a " not in html:
        return html
    root_dir = root_dir.rstrip("/") + "/"
    here = os.path.dirname(page_dest)
    pd = os.environ.get("ONETHING_PROJECTS_DIR", "")
    hidden = private_dirs()
    home = os.path.expanduser("~").rstrip("/") + "/"

    def label(inner, tip):
        return f'<span class="kb-away" title="{_h.escape(tip, quote=True)}">{inner}</span>'

    def outside(real, inner, keep):
        real = os.path.normpath(real)
        if any(real == d or real.startswith(d + "/") for d in hidden) or not os.path.lexists(real):
            return keep
        return label(inner, "not on the site · on this machine: " + ("~/" + real[len(home):] if real.startswith(home) else real))

    def fix(m):
        pre, href, post, inner = m.groups()
        raw = _h.unescape(href)
        if raw.startswith("#"):
            d = _REC_FRAG.match(raw[1:])
            if d and f'id="{_h.escape(raw[1:], quote=True)}"' not in html and f'id="{d.group(1)}"' in html:
                return f'<a {pre}href="#{d.group(1)}"{post}>{inner}</a>'
            return m.group(0)
        inroot = raw.startswith(root_dir)
        if not raw or (_SCHEME.match(raw) and not inroot):
            return m.group(0)
        path, sep, frag = raw.partition("#")
        path = unquote(path.split("?", 1)[0])
        if path.startswith("/") and not inroot:
            return outside(path, inner, m.group(0))   # a file on this machine, or a site-absolute url (no such file: kept)
        rel = path[len(root_dir):] if inroot else os.path.normpath(os.path.join(here, path))
        rel = rel.replace("\\", "/")
        if not rel or rel == ".":
            return m.group(0)
        if rel == ".." or rel.startswith("../"):
            return outside(os.path.join(root_dir, rel), inner, m.group(0))
        isdir = path.endswith("/")
        rel = rel.rstrip("/")
        cands = [rel, rel + "/index.html"] + ([html_url(rel)] if rel.lower().endswith(".md") else [])
        hit = next((c for c in cands if c in dests), None)
        if hit:
            if not inroot:
                return m.group(0)                     # a normal on-site link
            url = os.path.relpath(hit, here or ".").replace("\\", "/") + (sep + frag if frag else "")
            return f'<a {pre}href="{_h.escape(url, quote=True)}"{post}>{inner}</a>'
        if os.path.lexists(os.path.join(root_dir, rel)):
            return label(inner, f"not on the site (md + images only) · in the notes folder: {rel}{'/' if isdir else ''}")
        c = () if isdir else names.get(os.path.basename(rel), ())
        if len(c) > 1:
            c = [x for x in c if _home(x, pd) == _home(rel, pd)]
        if len(c) != 1:
            return m.group(0)                         # exists nowhere (or several look-alikes): real rot, stays a link
        url = os.path.relpath(c[0], here or ".").replace("\\", "/") + (sep + frag if frag else "")
        tip = "" if "title=" in pre + post else f' title="{_h.escape("moved to " + c[0] + " · the link in the md file is stale", quote=True)}"'
        return f'<a {pre}href="{_h.escape(url, quote=True)}"{post} data-kb-moved="1"{tip}>{inner}</a>'

    return _A.sub(fix, html)


def _dests(files) -> tuple:
    """(every site path, {source file name: (site paths)}) · built once per build."""
    global _DESTS
    if _DESTS[0] is not files:
        names: dict = {}
        for f in files:
            names.setdefault(os.path.basename(f.src_uri), []).append(f.dest_uri)
        _DESTS = (files, frozenset(f.dest_uri for f in files), {k: tuple(v) for k, v in names.items()})
    return _DESTS[1], _DESTS[2]


# ── defang: a note is text, not a program ─────────────────────────────────────────────────────────────────
# Markdown renders raw html as written, so `<img onerror=...>`, `<script>` or `[x](javascript:...)` in any note
# (a pasted web clip, a synced file) would run on the site's own origin, where the edit token lives. Removed
# from every rendered page: on*= handlers, script-scheme urls, srcdoc, <base>, and every <script> except data
# blocks (type=...json) and a plain redirect one-liner. Code spans are already escaped and stay as typed.
# A plugin that needs its own js ships a file through its `assets` hook.
_TAG = re.compile(r"<([A-Za-z][^\s/>]*)((?:[^>\"']|\"[^\"]*\"|'[^']*')*)>")
_ATTR = re.compile(r"""([\s/]+)([^\s=>"'/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?""")   # `/` separates attributes too
_URL_KEYS = {"href", "src", "action", "formaction", "xlink:href", "data", "poster", "background", "srcset", "ping",
             "values", "to", "from"}                       # svg <animate|set attributeName=href to=javascript:...>
_SCRIPT = re.compile(r"<script\b((?:[^>\"']|\"[^\"]*\"|'[^']*')*)>(.*?)</script\s*>", re.S | re.I)
_SCRIPT_OPEN = re.compile(r"<script\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*>", re.I)
_DATA_TYPE = re.compile(r"""\stype\s*=\s*["']?application/(?:ld\+)?json["']?(?=[\s>]|$)""", re.I)
_SAFE_URL = r'"(?:https?://|\.{0,2}/|#)?[\w.~%/#=&?:@+-]*"'
_OWN_JS = re.compile(r"location\.replace\(" + _SAFE_URL + r"(?:\s*\+\s*(?:location\.hash|"
                     r'\(/\^#\(c=\)\?card-/\.test\(location\.hash\) \? location\.hash : "#v=cards"\)))?\);?')
_BAD_SCHEME = re.compile(r"^(?:javascript|vbscript|livescript|data:text/html|data:image/svg|data:application/x)", re.I)


def _bad_url(v: str) -> bool:
    import html as _h
    v = _h.unescape(v.strip("\"'"))                       # `java&#115;cript:` · tabs and newlines inside: the browser's rules
    v = re.sub(r"[\x00-\x20\u00a0\u1680\u2000-\u200f\u2028\u2029\ufeff]+", "", v)
    return bool(_BAD_SCHEME.match(v))


def _defang_tag(m):
    name, attrs = m.group(1), m.group(2)
    if name.lower() == "base":
        return ""
    if "=" not in attrs:
        return m.group(0)
    out, hit, pos = [], False, 0
    for a in _ATTR.finditer(attrs):                       # real attributes only: `title="x online=1"` stays as typed
        out.append(attrs[pos:a.start()])
        pos = a.end()
        k, v = a.group(2).lower(), a.group(3)
        if k.startswith("on") or k == "srcdoc":
            hit = True
            continue
        if v is not None and k in _URL_KEYS and _bad_url(v):
            hit = True
            out.append(f'{a.group(1)}{a.group(2)}="#"')
            continue
        out.append(a.group(0))
    if not hit:
        return m.group(0)
    return f"<{name}{''.join(out)}{attrs[pos:]}>"


def _defang_script(m):
    attrs, body = m.group(1), m.group(2)
    if _DATA_TYPE.search(attrs):                          # a data block never runs
        return m.group(0)
    if not attrs.strip() and _OWN_JS.fullmatch(body.strip()):
        return m.group(0)
    return ""


def _own_open(html: str, m) -> bool:
    """An opening <script> that survived _SCRIPT is a kept redirect -> leave it; an unclosed one goes."""
    end = html.lower().find("</script", m.end())
    return end != -1 and bool(_OWN_JS.fullmatch(html[m.end():end].strip())) and m.group(0).lower() == "<script>"


def defang(html: str) -> str:
    if "<" not in html:
        return html
    if "<script" in html.lower():
        html = _SCRIPT.sub(_defang_script, html)
        html = _SCRIPT_OPEN.sub(lambda m: m.group(0) if _DATA_TYPE.search(m.group(0)) or _own_open(html, m) else "", html)
    return _TAG.sub(_defang_tag, html)


def on_page_content(html, page, config, files):
    toc = getattr(page, "toc", None)
    html = calm_records(stable_records(html, toc), toc)
    dests, names = _dests(files)
    return defang(off_links(html, page.file.dest_uri, dests, root_abs(), names))


MERMAID_JS = "assets/vendor/mermaid-11.17.2.min.js"     # pinned npm tarball · a bump = a new file name here + in site/assets/vendor
_BUNDLE = re.compile(r'<script src="[^"]*assets/javascripts/bundle\.[^"]*"')


_MMD_PRE = re.compile(r'(<pre class="mermaid"><code>(.*?)</code></pre>)', re.S)


def mmd_src(output: str) -> str:
    """Keep each mermaid source in a hidden span right after its block (kb_mmd.js fullscreen):
    Material renders into a CLOSED shadow root, so the source is gone from the DOM ·
    an attribute, not text = not in search / page text."""
    import html as H
    return _MMD_PRE.sub(lambda m: m.group(1) + '<span class="kb-mmd" hidden data-src="'
                        + H.escape(H.unescape(m.group(2)), quote=True) + '"></span>', output)


def mermaid_tag(output: str, page_url: str, js: str = MERMAID_JS) -> str:
    """Page with a ```mermaid block -> load the vendored mermaid.js before Material's bundle (it
    skips its CDN when `mermaid` is already defined) so diagrams render offline / file:// /
    on a phone · + source spans for fullscreen · other pages: untouched (3.5 MB)."""
    if 'class="mermaid"' not in output:
        return output
    output = mmd_src(output)
    import posixpath
    src = posixpath.relpath(js, posixpath.dirname(page_url) or ".")
    tag = f'<script src="{src}"></script>\n'
    m = _BUNDLE.search(output)
    if m:
        return output[:m.start()] + tag + output[m.start():]
    return output.replace("</body>", tag + "</body>", 1)


def on_post_page(output, page, config):
    return unshield(mermaid_tag(output, getattr(page, "url", "") or ""))

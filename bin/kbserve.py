#!/usr/bin/env python3
"""kbserve — serve the built site + a tiny API for the page's JS.

`mksite --static` runs this. Static files come from kitconf.SITE exactly like
`python -m http.server` would serve them; on top of that, /api/* lets the page
scripts do what a static page can't:

  GET  /api/ping              {edit, build, building, rag, token?} — feature probe (no auth;
                                                                token only to a same-machine client)
  GET  /api/grep?q=…          full-text hits over the md tree — read-only (no auth;
                                                                same content the site shows)
  GET  /api/rag?q=…           meaning search, same shape as grep — answers when a plugin brings one
                              (`serve` hook, bin/plugins.py), else 503
  GET  /api/src?p=rel.md      raw md + mtime                 — token
  POST /api/save              {p, text, mtime} -> write md   — token · 409 if changed on disk
  POST /api/capture           {text, to?} -> append to inbox.md — token
  POST /api/rebuild           ask for a rebuild              — token
  GET  /api/status            {build, building, rc}          — poll after a save
  GET  /api/item?p=rel.md&k=…  1 bullet fresh from the md (line · subs · section) — token
  POST /api/item              {p, k | line, op: edit|note|tick|move|delete} | {op: undo, id}   — token ·
                              409 if the bullet's line changed · a line patch on the current file
                              (kbitems.py) · any md, any depth · move = top-level items in todo_*.md only

Edits land in the md tree (the md stays the source of truth), then a debounced
background rebuild refreshes the site. A watcher also rebuilds when an md file
changes underneath (another editor, a sync tool).

Token: kitconf.TOKEN (0600). No token file -> edit API off, the site stays
read-only. `mksite --edit-token` creates/prints it. A client on this machine
gets the token from /api/ping (it could read the file anyway); a proxied
request never does. The Host header must be a name this server is reached by
(DNS-rebinding guard): localhost, loopback, own addresses, the host of
kitconf.URL, plus the optional `serve_names` setting.
A plugin's `trust` function can say yes to more callers (your phone on your VPN)
or no to one the kit would trust; the Host and Origin checks hold either way.
Writable paths = existing *.md under the root, no dot-dir / venv part, no
symlink anywhere on the way (same firewall as mksite's stage) + the files a
plugin's `sources` hook names one by one.
Plugins (`serve` hook) can add a read-only second site under /<name>/, a
command that runs after each rebuild and pages for the full-text search.
"""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import csp  # noqa: E402
import kbitems  # noqa: E402
import kitconf  # noqa: E402
import plugins  # noqa: E402

PRUNE_DIRS = {"venv", ".venv", "env", "node_modules", "site-packages", "__pycache__",
              "wt",   # worktree lanes (<repo>/wt/<slug>) = full repo duplicates · = mksite.PRUNE_DIRS
              "intermediates"}   # build output = asset copies
MAX_Q = 300                          # search query chars: nobody types more, and the call needs no token
MAX_BODY = 4 * 1024 * 1024           # an md file bigger than this isn't hand-edited
MAX_HITS = 200
INBOXES = kitconf.INBOXES            # `inboxes` in onething.toml · /api/capture appends here (a shortlist, never an arbitrary path)


def html_url(rel: str) -> str:
    """root-relative md -> the html url mkdocs emits (= mksite._html_url)."""
    p = Path(rel)
    if p.name.lower() in ("readme.md", "index.md"):
        return "index.html" if str(p.parent) == "." else f"{p.parent}/index.html"
    return str(p.with_suffix(".html"))


def linked_worktree(path) -> bool:
    """Dir = a second checkout (`git worktree add`): its `.git` is a FILE pointing at `<repo>/.git/worktrees/<name>`.
    The main checkout is the page; the copy would mean duplicate pages, search hits and cards. Submodules
    (`.git/modules/...`) are real content and stay. No cache: a long-lived server sees new worktrees at once."""
    g = os.path.join(path, ".git")
    if not os.path.isfile(g):
        return False
    try:
        with open(g, encoding="utf-8", errors="replace") as f:
            return "/.git/worktrees/" in f.read(400).replace("\\", "/")
    except OSError:
        return False


def _own_repo(root: str, kit: str) -> bool:     # no cache: kbserve lives long, a new kit repo must count at once
    return (Path(root) / kitconf.PROJECTS_DIR / kit / ".git").exists()


def vendored(root, rel) -> bool:
    """root-relative path inside a vendored kit copy: `<projects_dir>/<app>/<kit>/...` where
    `<projects_dir>/<kit>` is its own repo (git subtree) -> the canonical copy is the page, the vendored copy is skipped."""
    parts = Path(rel).parts
    pd = Path(kitconf.PROJECTS_DIR).parts
    n = len(pd)
    return (len(parts) >= n + 2 and parts[:n] == pd and parts[n + 1] != parts[n]
            and _own_repo(str(root), parts[n + 1]))


IGN_TTL = 60                         # s · a repo's ignored dirs, re-asked after this (or at once when its .gitignore changes)
_IGN: dict[str, tuple] = {}          # repo abs -> (stamp, .gitignore mtime, {abs dir})


def repo_ignored(repo: str) -> set[str]:
    """Abs dirs the repo's own git ignores (build and test output, logs = duplicate noise on the site).
    One `git ls-files -oi --directory` per repo, cached · git missing / fails -> empty set."""
    try:
        gi = os.stat(os.path.join(repo, ".gitignore")).st_mtime_ns
    except OSError:
        gi = 0
    hit = _IGN.get(repo)
    if hit and hit[1] == gi and time.monotonic() - hit[0] < IGN_TTL:
        return hit[2]
    out: set[str] = set()
    try:
        r = subprocess.run(["git", "-C", repo, "ls-files", "-z", "-oi", "--exclude-standard", "--directory"],
                           capture_output=True, timeout=10)
        if r.returncode == 0:
            # ignored dirs + single ignored md files (a `NOTES.local.md` is local-only by its repo's own rule)
            out = {os.path.join(repo, p.decode(errors="replace").rstrip("/"))
                   for p in r.stdout.split(b"\0") if p.endswith((b"/", b".md"))}
    except (OSError, subprocess.SubprocessError):
        pass
    _IGN[repo] = (time.monotonic(), gi, out)
    return out


def git_ignored_dir(root: str, d: str, ign: set[str]) -> bool:
    """`root/d` is git-ignored by its repo (ign = repo_ignored() of the repos walked so far) · a nested repo inside = kept."""
    p = os.path.join(root, d)
    return p in ign and not os.path.exists(os.path.join(p, ".git"))


def walk_md(root: Path):
    """Yield root-relative paths of every publishable md (mksite stage rules · no vendored kit copies ·
    no git-ignored dirs)."""
    ign: set[str] = set()
    for cur, dirs, files in os.walk(root):
        rr = os.path.relpath(cur, root)
        if ".git" in dirs or ".git" in files:            # repo root (dir, or file for a worktree) -> its ignore list
            ign |= repo_ignored(cur)
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in PRUNE_DIRS
                         and not os.path.islink(os.path.join(cur, d)) and not vendored(root, os.path.join(rr, d))
                         and not git_ignored_dir(cur, d, ign) and not linked_worktree(os.path.join(cur, d)))
        for f in sorted(files):
            if (f.endswith(".md") and ".sync-conflict-" not in f       # = mksite.is_conflict
                    and not os.path.islink(os.path.join(cur, f)) and os.path.join(cur, f) not in ign):
                yield os.path.relpath(os.path.join(cur, f), root)


def safe_md(root: Path, rel: str, must_exist: bool = True) -> Path | None:
    """rel -> abs path iff it's an editable md inside root, else None.
    Checks every component for symlinks (never resolve through one)."""
    if not isinstance(rel, str) or not rel or "\x00" in rel or rel.startswith(("/", "\\")):
        return None
    parts = Path(rel).parts
    if not parts or not rel.endswith(".md"):
        return None
    if any(p in ("", ".", "..") or p.startswith(".") or p in PRUNE_DIRS for p in parts):
        return None
    cur = root
    for p in parts:
        cur = cur / p
        if cur.is_symlink():
            return None
    if must_exist and not cur.is_file():
        return None
    try:
        cur.resolve().relative_to(root.resolve())
    except ValueError:
        return None
    return cur


def todo_md(root: Path, rel: str) -> Path | None:
    """/api/item `move` = todo files only (`todo_*.md`, sections = tags.TODO_SECTIONS), behind the same path firewall as /api/save."""
    return safe_md(root, rel) if re.fullmatch(r"todo_[\w.+-]*\.md", Path(rel or "x").name) else None


def mtime_ns(p: Path) -> str:
    return str(p.stat().st_mtime_ns)


class Changed(Exception):
    """Someone else wrote the file between our read and our swap."""


def write_atomic(p: Path, text: str | bytes, expect: str = "") -> None:
    """Temp file in the same folder, then rename. mkstemp = a new 0600 file opened O_EXCL (a fixed temp name
    followed a planted symlink, and the text sat world-readable for a moment) · fsync before the swap, so a
    power cut can't leave an empty md. expect = the mtime_ns the text was made from, checked again right before
    the swap (after the slow fsync) -> Changed, nothing written. Editors and sync tools take no lock, so a file
    lock would not see them."""
    data = text.encode("utf-8") if isinstance(text, str) else text
    fd, tmp = tempfile.mkstemp(prefix=f".{p.name}.", suffix=".kbsave~", dir=p.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            try:
                os.fchmod(f.fileno(), p.stat().st_mode & 0o777)
            except OSError:
                os.fchmod(f.fileno(), 0o644)            # new file (the inbox) = the usual md mode
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        if expect and mtime_ns(p) != expect:
            raise Changed(p.name)
        os.replace(tmp, p)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


# ── full-text grep (source md, cached by mtime) ─────────────────────────────
HEAD_RE = re.compile(r"^(#{1,6})\s+\S")
CTX = 4                              # +-lines per hit for the palette's context view (grep -C 4)


class Grep:
    def __init__(self, root: Path, stage: Path | None = None, pages: list | None = None, sources: dict | None = None):
        self.root = root
        self.stage, self.pages = stage, pages or []      # a plugin's own staged pages (globs) that are searched too
        self.sources = sources or {}                     # page -> md in a folder the walk skips (`sources` hook)
        self.cache: dict[str, tuple[int, list[str]]] = {}
        self.lock = threading.Lock()

    def _files(self):
        """(page rel, abs path, editable md or "") over the md tree + what the plugins add."""
        for rel in walk_md(self.root):
            yield rel, self.root / rel, rel
        for page, src in self.sources.items():
            p = plugins.source_file(self.root, src)
            if p:
                yield page, p, src
        seen = set(self.sources)
        for g in self.pages if self.stage and self.stage.is_dir() else []:
            for p in sorted(self.stage.glob(g)):
                rel = p.relative_to(self.stage).as_posix()
                if p.suffix == ".md" and rel not in seen and not p.is_symlink() and not (self.root / rel).exists():
                    seen.add(rel)                        # a note of the same name was walked already
                    yield rel, p, ""

    def _lines(self, rel: str, p: Path | None = None) -> list[str]:
        p = p or self.root / rel
        try:
            mt = p.stat().st_mtime_ns
        except OSError:
            return []
        with self.lock:
            hit = self.cache.get(rel)
        if hit and hit[0] == mt:
            return hit[1]
        try:
            lines = p.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            lines = []
        with self.lock:
            self.cache[rel] = (mt, lines)
        return lines

    def search(self, q: str, limit: int = MAX_HITS, under: str = "") -> list[dict]:
        """All tokens (case-insensitive) on one line = a hit. Ranked: file with most
        hits first, then path. [{u, s, n: line no, l: line, h: parent headings, c: [1st line no, ctx lines]}]
        h + c feed the palette's heading-path and context views."""
        toks = [t for t in q.lower().split() if t]
        if not toks:
            return []
        per: list[tuple[int, str, list, list, str]] = []
        under = under.strip("/")
        for rel, path, src in self._files():
            if under and not rel.startswith(under + "/"):     # area scope
                continue
            hits, lines, stack, fence = [], self._lines(rel, path), [], False
            for i, line in enumerate(lines, 1):
                low = line.lower()
                if all(t in low for t in toks):
                    s = line.strip()                   # window round the first hit, not the line's head
                    at = max(0, s.lower().find(toks[0]) - 60)
                    hits.append((i, ("…" if at else "") + s[at:at + 240], [h for _, h in stack]))
                if line.lstrip().startswith(("```", "~~~")):
                    fence = not fence                  # `# comment` in a code block is not a heading
                elif not fence and (m := HEAD_RE.match(line)):
                    lvl = len(m.group(1))
                    stack = [x for x in stack if x[0] < lvl] + [(lvl, line.strip()[:120])]
            if hits:
                per.append((len(hits), rel, hits, lines, src))
        per.sort(key=lambda x: (-x[0], x[1]))
        out = []
        for _, rel, hits, lines, src in per:
            for n, l, h in hits[:5]:                   # cap per file -> variety of files
                a = max(1, n - CTX)
                out.append({"u": html_url(rel), "s": src, "n": n, "l": l, "h": h,
                            "c": [a, [x[:200] for x in lines[a - 1:n + CTX]]]})
                if len(out) >= limit:
                    return out
        return out


# ── debounced background rebuild + watcher ──────────────────────────────────
class Builder:
    def __init__(self, root: Path, cmd: list[str] | None, debounce: float = 1.5, poll: float = 10.0,
                 max_wait: float = 120.0, post: list | None = None, sources: dict | None = None):
        self.root, self.cmd, self.debounce, self.poll, self.max_wait = root, cmd, debounce, poll, max_wait
        self.post = post or []           # commands after every build, in the background · never block the next build
        self.sources = sources or {}     # page -> md in a folder the walk skips: an edit there rebuilds too
        self.build = 0                   # bumps after each finished build (client polls it)
        self.building = False
        self.rc = None
        self.want = threading.Event()
        self.snap = self.scan()          # tree state the current site was built from
        self.last = self.snap            # tree state at the previous watcher tick
        self.dirty_since = None          # 1st tick the watcher saw the tree differ from snap (None = clean)

    def scan(self) -> tuple:
        st = []
        for rel in [*walk_md(self.root), *self.sources.values()]:
            try:
                st.append((rel, (self.root / rel).stat().st_mtime_ns))
            except OSError:
                pass
        return tuple(st)

    def request(self):
        self.want.set()

    def start(self):
        if not self.cmd:
            return
        threading.Thread(target=self._run, daemon=True).start()
        threading.Thread(target=self._watch, daemon=True).start()

    def tick(self, now: float) -> bool:
        """One watcher poll -> build now? Waits for the tree to settle (unchanged for one whole
        poll) so an autosave burst = 1 build · still builds after max_wait if the tree never goes
        quiet. Saves and the rebuild button bypass this (request())."""
        if self.building:
            return False
        cur = self.scan()
        if cur == self.snap:
            self.dirty_since, self.last = None, cur
            return False
        settled = cur == self.last
        if self.dirty_since is None:
            self.dirty_since = now
            settled = False              # first sight of a change -> give it 1 poll to settle
        self.last = cur
        if settled or now - self.dirty_since >= self.max_wait:
            self.dirty_since = None
            return True
        return False

    def _watch(self):                    # an edit by another tool also rebuilds
        while True:
            time.sleep(self.poll)
            if self.tick(time.monotonic()):
                self.request()

    def _run(self):
        while True:
            self.want.wait()
            time.sleep(self.debounce)    # coalesce a burst (save + watcher, sync batch)
            self.want.clear()
            self.building = True
            self.snap = self.scan()
            try:
                self.rc = subprocess.run(self.cmd, stdout=subprocess.DEVNULL,
                                         stderr=subprocess.DEVNULL).returncode
            except Exception:
                self.rc = -1
            self.building = False
            self.build += 1
            log(f"rebuild #{self.build} rc={self.rc}")
            for cmd in self.post:
                threading.Thread(target=self._after, args=(cmd,), daemon=True).start()

    @staticmethod
    def _after(cmd: list):
        """one `after_build` command · a failure is a line in the log, never a failed build."""
        try:
            r = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace")
            if r.returncode:
                log(f"after build: rc {r.returncode} from {' '.join(cmd)[:120]} · {r.stderr.strip()[-200:]}")
        except (OSError, ValueError) as e:
            log(f"after build: {cmd[0]} did not start ({e})")


def log(s: str):
    print(time.strftime("%H:%M:%S"), s, flush=True)


def is_own_addr(ip: str) -> bool:
    """ip = one of this host's addresses? bind() succeeds only for a local addr -> follows address
    changes, no `hostname -I` parsing. Container peers (172.x) are not own -> False."""
    ip = ip.removeprefix("::ffff:")
    try:
        ipaddress.ip_address(ip.split("%")[0])          # a NAME would be resolved by bind(): any name pointed
    except ValueError:                                  # at this machine passed as "own" (DNS rebinding)
        return False
    fam =socket.AF_INET6 if ":" in ip else socket.AF_INET
    try:
        with socket.socket(fam, socket.SOCK_DGRAM) as s:
            s.bind((ip, 0))
        return True
    except OSError:
        return False


def host_names() -> set[str]:
    """names the server may be reached by: localhost, the host of kitconf.URL, kitconf.SERVE_NAMES."""
    names = {"localhost"} | {n.lower() for n in kitconf.SERVE_NAMES}
    h = urlsplit(kitconf.URL).hostname
    if h:
        names.add(h.lower())
    return names


def host_ok(host: str) -> bool:
    """Host header = a name this server is reached by (localhost · configured names · own ip) -> a page on
    another site that re-points its DNS at this machine (DNS rebinding) can't read the token from /api/ping."""
    h = (host or "").strip().lower()
    h = h[1:h.index("]")] if h.startswith("[") and "]" in h else h.rsplit(":", 1)[0] if h.count(":") == 1 else h
    return h in host_names() or (bool(h) and is_own_addr(h))


LOCAL_TLDS = (".local", ".lan", ".home.arpa", ".internal", ".localhost")


def host_local(host: str) -> bool:
    """The Host guard for EVERY request (pages and api, not only the token): a web page that re-points
    its DNS at this machine (DNS rebinding) could otherwise read the notes through your own browser.
    Rebinding needs a public DNS name, so only those are refused: a dotted name that is not ours.
    Allowed: no Host (curl, scripts), an IP literal (same origin as that address, no DNS involved),
    a one-label name, a local-only suffix, the configured names, and $ONETHING_HOSTS (comma list)."""
    h = (host or "").strip().lower()
    if not h:
        return True
    h = h[1:h.index("]")] if h.startswith("[") and "]" in h else h.rsplit(":", 1)[0] if h.count(":") == 1 else h
    h = h.rstrip(".")
    if ":" in h or re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){3}", h):
        return True
    if "." not in h or h.endswith(LOCAL_TLDS) or h in host_names():
        return True
    extra = [x.strip().lower() for x in os.environ.get("ONETHING_HOSTS", "").split(",") if x.strip()]
    return h in extra or any(h.endswith("." + n.lstrip(".")) for n in extra if n.startswith(".")) or h == socket.getfqdn().lower()


# ── http ────────────────────────────────────────────────────────────────────
class App:
    def __init__(self, site: Path, root: Path, token_file: Path, rebuild_cmd: list[str] | None,
                 inboxes: tuple = INBOXES, poll: float = 10.0, ext: "plugins.Ext | None" = None,
                 sources: dict | None = None, stage: Path | None = None):
        self.site, self.root, self.token_file, self.inboxes = site, root, token_file, inboxes
        self.ext = ext or plugins.Ext()                 # what the plugins' `serve` hooks add
        self.sources = sources or {}                    # page -> its md in a folder the walk skips (`sources` hooks)
        self.grep = Grep(root, stage, self.ext.search_pages, self.sources)
        self.builder = Builder(root, rebuild_cmd, poll=poll, post=self.ext.after_build, sources=self.sources)
        self.busy = threading.BoundedSemaphore(4)       # searches at once (each one walks the whole tree)
        self.wlock = threading.Lock()   # ThreadingHTTPServer -> serialize our own md writes
        self.journal = kbitems.Journal(token_file.with_name("kbserve_ops.jsonl"))
        self.csp = csp.Policies(site)
        self._mcsp: dict = {}                           # mounted site -> its own policies (its theme scripts, not ours)
        self.csp_mode = os.environ.get("ONETHING_CSP", "enforce").strip().lower()    # enforce · report · off

    def md(self, rel, must_exist: bool = True) -> Path | None:
        """rel -> the md it may read / write: any note (safe_md) + exactly the files the `sources` hooks named."""
        if isinstance(rel, str) and rel in self.sources.values():
            return plugins.source_file(self.root, rel)
        return safe_md(self.root, rel, must_exist)

    def mounted(self, path: str) -> tuple | None:
        """url path -> (name, folder | None, rest) when it is under a plugin's mount."""
        name, _, rest = path.lstrip("/").partition("/")
        return (name, self.ext.mount(name), rest) if name in self.ext.mounts else None

    def csp_of(self, root: Path) -> csp.Policies:
        if root == self.site:
            return self.csp
        if root not in self._mcsp:
            self._mcsp[root] = csp.Policies(root)
        return self._mcsp[root]

    def token(self) -> str:
        try:
            return self.token_file.read_text().strip()
        except OSError:
            return ""


def make_handler(app: App):
    class H(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(app.site), **kw)

        timeout = 30                         # an idle or half-sent request no longer pins a thread forever

        def log_message(self, fmt, *args):   # static GETs = noise; api calls logged explicitly
            pass

        def end_headers(self):
            # pages + generated index change on every rebuild -> revalidate (cheap 304s)
            # no .path on a request that never parsed (eg https/TLS sent to this plain-http port)
            if getattr(self, "path", "").split("?")[0].endswith((".html", "/", ".js", ".css")):
                self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")     # no type sniffing · no framing by another
            self.send_header("X-Frame-Options", "SAMEORIGIN")         # site (a hidden click on a checkbox) · no
            self.send_header("Referrer-Policy", "same-origin")        # note path in the Referer of an outside link
            if app.csp_mode != "off" and b"content-type: text/html" in b"".join(getattr(self, "_headers_buffer", [])).lower():
                m = app.mounted(self._url_path())
                pol = app.csp_of(m[1] if m and m[1] else app.site).for_file(Path(self.translate_path(getattr(self, "path", "/"))))
                self.send_header("Content-Security-Policy" + ("-Report-Only" if app.csp_mode == "report" else ""), pol)
            super().end_headers()

        # ── helpers
        def _json(self, code: int, obj):
            body = json.dumps(obj, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _authed(self) -> bool:
            tok = app.token()
            got = self.headers.get("X-KB-Token", "")
            return bool(tok) and hmac.compare_digest(tok.encode(), got.encode("utf-8", "surrogateescape"))   # str compare raises on non-ascii

        def _same_box(self) -> bool:
            """Client = this machine (it can read the token file anyway). Proxied (any reverse
            proxy) -> the peer is localhost but the real client isn't -> never trust."""
            if any(h in self.headers for h in ("X-Forwarded-For", "Forwarded")):
                return False
            return is_own_addr(self.client_address[0])

        def _own_origin(self) -> bool:
            """The token goes only to our own pages: a cross-site fetch says so (Sec-Fetch-Site · Origin) and
            gets no token in the answer, even though the browser would block the read anyway."""
            if self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
                return False
            o = self.headers.get("Origin", "")
            return not o or host_ok(urlsplit(o).netloc)

        def _body(self):
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                return None
            if n > MAX_BODY or n < 0:                  # < 0: rfile.read(-1) blocks until the client hangs up
                return None
            try:
                return json.loads(self.rfile.read(n) or b"{}")
            except ValueError:
                return None

        # ── guard: every request passes here first (Host check · a crash becomes a 400, never a dropped connection)
        def _guarded(self, fn):
            if not host_local(self.headers.get("Host", "")):
                log(f"refused Host {self.headers.get('Host', '')[:60]!r} from {self.client_address[0]}")
                return self._json(421, {"err": "unknown Host for this server (DNS rebinding guard) · allow it: ONETHING_HOSTS=name"})
            try:
                return fn()
            except (BrokenPipeError, ConnectionResetError):
                raise
            except Exception as e:                      # noqa: BLE001 — a malformed request still gets an answer
                log(f"bad request {self.command} {self.path[:80]!r}: {type(e).__name__}: {e}")
                try:
                    return self._json(400, {"err": f"bad request ({type(e).__name__})"})
                except Exception:                       # noqa: BLE001 — headers already sent
                    return None

        def do_GET(self):
            return self._guarded(self._get)

        def do_HEAD(self):
            return self._guarded(super().do_HEAD)

        def do_POST(self):
            return self._guarded(self._post)

        # ── static: the site · + a plugin's second site under /<name>/ (read-only, its own folder, nothing above it)
        def _url_path(self) -> str:
            return urlsplit(getattr(self, "path", "/")).path

        def translate_path(self, path):
            m = app.mounted(urlsplit(path).path)
            if not m:
                return super().translate_path(path)
            if not m[1]:
                return str(app.site / ".not-there")     # mount says no (not built, gate red) -> 404, never our own page
            real = super().translate_path("/" + m[2])   # drops `..`, decodes, keeps a trailing slash
            return str(m[1]) + real[len(str(app.site)):]

        def send_error(self, code, message=None, explain=None):
            m = app.mounted(self._url_path())
            page = (m[1] if m and m[1] else app.site) / "404.html"      # the built not-found page instead of the bare default
            if code == 404 and self.command == "GET" and not self.path.startswith("/api/") and page.is_file():
                body = page.read_bytes()
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            return super().send_error(code, message, explain)

        # ── routes
        def _get(self):
            u = urlsplit(self.path)
            if u.path.strip("/") in app.ext.mounts and not u.path.endswith("/"):     # /pub -> /pub/ (its links are relative)
                self.send_response(301)
                self.send_header("Location", f"/{u.path.strip('/')}/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            if not u.path.startswith("/api/"):
                return super().do_GET()
            q ={k: v[0] for k, v in parse_qs(u.query).items()}
            b = app.builder
            if u.path == "/api/ping":
                tok = app.token()
                j = {"ok": 1, "edit": bool(tok), "build": b.build, "building": b.building, "rag": app.ext.search_ready()}
                if tok and host_ok(self.headers.get("Host", "")) and self._own_origin():
                    said = app.ext.trusted(self.client_address[0], self.headers)      # a plugin's yes / no · None = the kit's own rule
                    if self._same_box() if said is None else said:
                        j["token"] = tok    # browser storage wiped -> re-hand it, no paste needed
                return self._json(200, j)
            if u.path == "/api/status":
                return self._json(200, {"build": b.build, "building": b.building, "rc": b.rc})
            if u.path in ("/api/grep", "/api/rag") and len(q.get("q", "")) > MAX_Q:
                return self._json(400, {"err": f"query too long (max {MAX_Q})"})
            if u.path == "/api/grep":
                if not app.busy.acquire(timeout=20):    # a flood of searches starved the pages and the watcher
                    return self._json(503, {"err": "busy"})
                try:
                    return self._json(200, {"hits": app.grep.search(q.get("q", ""), under=q.get("under", ""))})
                finally:
                    app.busy.release()
            if u.path == "/api/rag":
                if not app.ext.search_ready():
                    return self._json(503, {"err": "no meaning search here (a plugin's `serve` hook brings one)"})
                if not app.busy.acquire(timeout=20):
                    return self._json(503, {"err": "busy"})
                t0 = time.monotonic()
                try:
                    hits = list(app.ext.search(q.get("q", ""), q.get("under", "").strip("/")) or [])
                except Exception as e:                  # noqa: BLE001 — the plugin's engine is down: the search box says so
                    log(f"rag err: {type(e).__name__}: {e}")
                    return self._json(502, {"err": f"meaning search failed: {type(e).__name__}"})
                finally:
                    app.busy.release()
                log(f"rag q={q.get('q', '')[:60]!r} hits={len(hits)} {int((time.monotonic() - t0) * 1000)}ms")
                return self._json(200, {"hits": hits})
            if u.path == "/api/src":
                if not self._authed():
                    return self._json(401, {"err": "token"})
                p = app.md(q.get("p", ""))
                if not p:
                    return self._json(404, {"err": "not an editable md"})
                return self._json(200, {"text": p.read_text(encoding="utf-8", errors="replace"), "mtime": mtime_ns(p)})
            if u.path == "/api/item":                       # 1 todo item, fresh from the md
                if not self._authed():
                    return self._json(401, {"err": "token"})
                p = app.md(q.get("p", ""))                  # any md (= /api/src's firewall)
                if not p:
                    return self._json(404, {"err": "not an editable md"})
                try:
                    v = kbitems.view(p.read_text(encoding="utf-8", errors="replace").split("\n"), q.get("k", ""))
                except kbitems.Miss as e:
                    return self._json(409, {"err": str(e)})
                return self._json(200, dict(v, mtime=mtime_ns(p)))
            return self._json(404, {"err": "no such api"})

        def _item(self):
            """POST /api/item {p, k, op: edit|note|move|delete, text?, to?} | {op: undo, id}.
            A patch on the file as it is NOW, under the write lock: the item is found by the hash of
            its line (page stale or another editor rewrote it -> 409, nothing written) · other lines
            are never touched, so an edit elsewhere in the file survives · the file changing between
            our read and write -> re-read, 3 tries."""
            d = self._body()
            if not isinstance(d, dict):
                return self._json(400, {"err": "bad body"})
            op, rec0 = str(d.get("op", "")), None
            if op == "undo":
                rec0 = app.journal.get(str(d.get("id", "")))
                if not rec0:
                    return self._json(404, {"err": "no such write in the journal"})
                if rec0.get("op") == "undo":            # its record holds no lines: a no-op that still said "undone"
                    return self._json(409, {"err": "that is an undo itself (edit the line instead)"})
                if app.journal.undone(rec0["id"]):
                    return self._json(409, {"err": "already undone"})
            rel = rec0["p"] if rec0 else d.get("p", "")
            p = todo_md(app.root, rel) if op == "move" else app.md(rel)   # any md · move = todo sections only
            if not p:
                return self._json(404, {"err": "not a todo file" if op == "move" else "not an editable md"})
            if rec0 and rec0.get("op") == "save":
                return self._undo_save(p, rel, rec0)
            today = time.strftime("%m%d")
            with app.wlock:
                for _ in range(3):
                    mt = mtime_ns(p)
                    lines = p.read_text(encoding="utf-8", errors="replace").split("\n")
                    try:
                        if rec0:
                            out, rec = kbitems.undo(lines, rec0), {"op": "undo", "undoes": rec0["id"], "of": rec0["op"]}
                            nk = kbitems.key(rec0["rem"][0]) if rec0.get("rem") else rec0.get("k")
                        else:
                            k = str(d.get("k") or (kbitems.key(str(d["line"])) if d.get("line") else ""))   # the page may send the src line instead of a key
                            out, rec, nk = kbitems.apply(lines, op, k, d, today)
                    except kbitems.Miss as e:
                        return self._json(409, {"err": str(e)})
                    except ValueError as e:
                        return self._json(400, {"err": str(e)})
                    try:
                        write_atomic(p, "\n".join(out), expect=mt)
                    except Changed:                            # another tool wrote meanwhile -> patch the new text
                        continue
                    break
                else:
                    return self._json(409, {"err": "the file keeps changing, try again"})
                rid = app.journal.add(dict(rec, p=rel, k=nk, ip=self.client_address[0]))
            log(f"item {rec['op']} {rel} from {self.client_address[0]}")
            b = app.builder
            seen = b.build + (1 if b.building else 0)
            b.request()
            j = {"ok": 1, "id": rid, "k": nk, "mtime": mtime_ns(p), "build": seen, "op": rec["op"]}
            if nk:
                try:
                    j["item"] = kbitems.view(out, nk)
                except kbitems.Miss:
                    pass
            return self._json(200, j)

        def _undo_save(self, p, rel, rec0):
            """Undo of a whole-file save: only while the file is still byte for byte what that save wrote, else 409
            (any newer line, by any tool, wins) · the undone text is stashed too."""
            with app.wlock:
                if app.journal.undone(rec0["id"]):              # two clicks at once: the second waited here
                    return self._json(409, {"err": "already undone"})
                mt, cur = mtime_ns(p), p.read_bytes()
                if hashlib.sha1(cur).hexdigest() != rec0.get("sha"):
                    return self._json(409, {"err": "can't undo: the file was changed after that save"})
                prev = app.journal.stashed(str(rec0.get("bak", "")))
                if prev is None:
                    return self._json(409, {"err": "can't undo: the text before that save is no longer kept"})
                bak = app.journal.stash(cur)
                try:
                    write_atomic(p, prev, expect=mt)
                except Changed:
                    return self._json(409, {"err": "the file just changed, try again"})
                rid = app.journal.add({"op": "undo", "undoes": rec0["id"], "of": "save", "p": rel, "bak": bak, "ip": self.client_address[0]})
                mt = mtime_ns(p)
            log(f"item undo save {rel} from {self.client_address[0]}")
            b = app.builder
            seen = b.build + (1 if b.building else 0)
            b.request()
            return self._json(200, {"ok": 1, "id": rid, "k": None, "mtime": mt, "build": seen, "op": "undo"})

        def _post(self):
            u = urlsplit(self.path)
            if u.path == "/api/item":
                if not self._authed():
                    return self._json(401, {"err": "token"})
                return self._item()
            if u.path not in ("/api/save", "/api/capture", "/api/rebuild"):
                return self._json(404, {"err": "no such api"})
            if not self._authed():
                return self._json(401, {"err": "token"})
            if u.path == "/api/rebuild":                    # rebuild button -> same debounced builder as a save
                b = app.builder
                if not b.cmd:
                    return self._json(503, {"err": "no rebuild cmd (plain --serve)"})
                seen = b.build + (1 if b.building else 0)
                b.request()
                log(f"rebuild asked from {self.client_address[0]}")
                return self._json(200, {"ok": 1, "build": seen})
            d = self._body()
            if not isinstance(d, dict) or not isinstance(d.get("text"), str):
                return self._json(400, {"err": "bad body"})
            if u.path == "/api/save":
                p = app.md(d.get("p", ""))
                if not p:
                    return self._json(404, {"err": "not an editable md"})
                text = d["text"] if d["text"].endswith("\n") or not d["text"] else d["text"] + "\n"
                if not text.strip() and p.stat().st_size and not d.get("force"):   # one call wiped a note, no undo
                    return self._json(400, {"err": "empty text would wipe the file (send force:true to mean it)"})
                with app.wlock:                        # check + write under one lock: an item patch between the two was overwritten
                    mt, data, rid = str(d.get("mtime", "")), text.encode("utf-8"), None      # (POSIX: a text file ends with \n)
                    try:
                        prev = p.read_bytes()
                        if mt != mtime_ns(p):          # changed under us
                            raise Changed
                        bak = app.journal.stash(prev) if prev != data else None
                        write_atomic(p, data, expect=mt)
                    except Changed:
                        return self._json(409, {"err": "changed on disk", "mtime": mtime_ns(p),
                                                "text": p.read_text(encoding="utf-8", errors="replace")})
                    if bak:                            # {op: undo, id} on /api/item puts `prev` back
                        rid = app.journal.add({"op": "save", "p": d["p"], "bak": bak, "sha": hashlib.sha1(data).hexdigest(),
                                               "ip": self.client_address[0]})
                    mt = mtime_ns(p)
                log(f"save {d['p']} ({len(d['text'])}B) from {self.client_address[0]}")
                b = app.builder
                # a build already running staged the OLD text -> the client must wait for the one after it
                seen = b.build + (1 if b.building else 0)
                b.request()
                return self._json(200, {"ok": 1, "id": rid, "mtime": mt, "build": seen})
            # capture: 1 bullet appended to the inbox file
            txt = d["text"].strip()
            if not txt:
                return self._json(400, {"err": "empty"})
            to = d.get("to") or app.inboxes[0]
            if to not in app.inboxes:                  # only the shortlisted inboxes, never an arbitrary path
                return self._json(400, {"err": "capture target"})
            p = safe_md(app.root, to, must_exist=False)
            if not p:
                return self._json(500, {"err": "inbox path"})
            lines = txt.splitlines()
            entry = "- " + lines[0] + "".join("\n    " + l if l.strip() else "\n    ·" for l in lines[1:]) + "\n"   # a spaces-only line would split the item
            with app.wlock:                            # 2 captures at once = read-modify-write race
                old = p.read_text(encoding="utf-8") if p.exists() else ""
                write_atomic(p, old + ("" if not old or old.endswith("\n") else "\n") + entry)
            log(f"capture {len(txt)}B -> {to} from {self.client_address[0]}")
            app.builder.request()
            return self._json(200, {"ok": 1, "to": to})
    return H


def serve(site: Path, root: Path, token_file: Path, addr: str, rebuild_cmd: list[str] | None):
    host, _, port = addr.partition(":")
    mods = plugins.load(plugins.paths(kitconf.PLUGINS))
    ctx = plugins.Ctx(root, kitconf.STAGE, kitconf.WORK, kitconf.CFG)
    app = App(site, root, token_file, rebuild_cmd, ext=plugins.serve_ext(mods, ctx),
              sources=plugins.sources(mods, ctx), stage=kitconf.STAGE)
    app.builder.start()
    ThreadingHTTPServer.request_queue_size = 64         # default 5: a handful of slow clients filled the backlog
    srv = ThreadingHTTPServer((host or "127.0.0.1", int(port or kitconf.PORT)), make_handler(app))
    srv.daemon_threads = True
    log(f"kbserve http://{host or '127.0.0.1'}:{port or kitconf.PORT}  <-  {site}  ·  edit "
        f"{'ON (token)' if app.token() else 'off (no token — mksite --edit-token)'}  ·  watch {root}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(serve(kitconf.SITE, kitconf.ROOT, kitconf.TOKEN, sys.argv[1] if len(sys.argv) > 1 else kitconf.ADDR, None))

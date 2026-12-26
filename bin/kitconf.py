"""kitconf — the one place onething reads its settings from.

Every tool imports this module instead of hard-coding a path, host or area.
Settings come from a TOML file (see onething.toml.example); environment
variables override single values, which is what the tests use.

Lookup order for the file:
  1. $ONETHING_CONFIG
  2. ./onething.toml            (current directory)
  3. <root>/onething.toml       (when $ONETHING_ROOT is set)
  4. $XDG_CONFIG_HOME/onething/onething.toml  (default ~/.config/onething/onething.toml)
No file found -> built-in defaults (root = ./ , work = ~/.cache/onething).

Env overrides: ONETHING_ROOT · ONETHING_WORK · ONETHING_HOST · ONETHING_PORT · ONETHING_URL
"""
from __future__ import annotations

import os
import re
import sys
import tomllib
from pathlib import Path

# ── renamed from kbkit (2026-12): old names keep working for one release, with a hint ──
OLD = "kbkit"
_renamed: list[str] = []
for _k in [k for k in os.environ if k.startswith("KBKIT_")]:
    _new = "ONETHING_" + _k[len("KBKIT_"):]
    if _new not in os.environ:
        os.environ[_new] = os.environ[_k]          # tools that read os.environ directly see it too
        _renamed.append(f"${_k} -> ${_new}")

DEFAULTS = {
    "root": ".",                 # the markdown tree (the source of truth)
    "work": "~/.cache/onething",    # stage + built site + venv + caches + edit token
    "title": "onething",            # site name (header + tab title)
    "author": "",
    "host": "127.0.0.1",         # kbserve bind address · 0.0.0.0 = LAN (phone)
    "port": 8020,
    "url": "",                   # base url for links printed by tools · "" = http://host:port
    "serve_names": [],           # extra host names kbserve accepts in the Host header (DNS-rebinding guard)
    "owner": "🙋",               # moji that marks an item only YOU can move (the needs inbox)
    "others": ["🤖", "👤"],      # other owner moji (agent · another person)
    "projects_dir": "pr",        # finite projects live under <root>/<projects_dir>/<name>/
    "archive_dir": "pr/.old",    # archived projects (off the site)
    "private_areas": [],         # areas whose item text never reaches a generated page (counts only)
    "private_dirs": [],          # folders outside root a build never even looks into (~/.ssh and ~/.gnupg never are)
    "html_publish": [],          # dir globs whose raw .html/.js/.css are published as-is (opt-in)
    "editor_url": "",            # `e` key opens the source in an editor: url template with {path} {line} · "" = off
    "areas": {},                 # code -> {emoji, label} · order = tab order
    "projects": {},              # name -> {emoji, label, parked?}
    "tab_order": [],             # tabs that come first, in this order (area code / project name) · rest = default order
    "tab_hide": [],              # folders without a tab of their own (pages still built and searchable)
    "tab_fold": {},              # folder -> tab it is shown under as a section, e.g. { tui = "notes-tool" }
    "tab_home": {},              # tab -> page its click always opens, e.g. { learn = "learn/shelf/index.md" }
    "inboxes": ["inbox.md"],     # files the capture box may append to (md in root, first = default)
    "filters": "",               # filter keys (key | pattern | text), the file the terminal browser reads · "" = none
    "plugins": [],             # your own build hooks: python files, relative to the toml (bin/plugins.py)
    "cal": {},                   # calsync: url · user · password_file · calendar · route · days (password never here)
}


def _find() -> Path | None:
    cands = []
    if os.environ.get("ONETHING_CONFIG"):
        cands.append(Path(os.environ["ONETHING_CONFIG"]).expanduser())
    cands.append(Path.cwd() / "onething.toml")
    if os.environ.get("ONETHING_ROOT"):
        cands.append(Path(os.environ["ONETHING_ROOT"]).expanduser() / "onething.toml")
    xdg = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    cands.append(xdg / "onething" / "onething.toml")
    hit = next((p for p in cands if p.is_file()), None)
    if hit:
        return hit
    old = [Path.cwd() / f"{OLD}.toml", xdg / OLD / f"{OLD}.toml"]   # the old names, last
    if os.environ.get("ONETHING_ROOT"):
        old.insert(1, Path(os.environ["ONETHING_ROOT"]).expanduser() / f"{OLD}.toml")
    hit = next((p for p in old if p.is_file()), None)
    if hit:
        _renamed.append(f"{hit} -> {hit.parent / 'onething.toml'}")
    return hit


CONFIG_FILE = _find()
if _renamed and not os.environ.get("ONETHING_QUIET_RENAME"):
    print("onething (was kbkit): old name still read, please rename: " + " · ".join(_renamed), file=sys.stderr)
    os.environ["ONETHING_QUIET_RENAME"] = "1"      # once per run, not once per child tool
_raw: dict = {}
if CONFIG_FILE:
    with open(CONFIG_FILE, "rb") as fh:
        _raw = tomllib.load(fh)
CFG = {**DEFAULTS, **_raw}


def _path(key: str, env: str) -> Path:
    v = os.environ.get(env) or CFG[key]
    p = Path(v).expanduser()
    if not p.is_absolute() and CONFIG_FILE and not os.environ.get(env):
        p = CONFIG_FILE.parent / p          # relative paths in the file = relative to the file
    return p.resolve()


ROOT = _path("root", "ONETHING_ROOT")          # md source tree
WORK = _path("work", "ONETHING_WORK")          # everything generated lives here
STAGE = WORK / "stage"                      # md + images copied from ROOT (never follows a symlink)
SITE = WORK / "site"                        # built html
VENV = WORK / ".venv"                       # mkdocs venv (auto-created)
TOKEN = WORK / "edit_token"                 # kbserve edit token (0600) · absent = edit API off

HOST = os.environ.get("ONETHING_HOST") or str(CFG["host"])
PORT = int(os.environ.get("ONETHING_PORT") or CFG["port"])
ADDR = f"{HOST}:{PORT}"
_shown = "localhost" if HOST in ("127.0.0.1", "0.0.0.0", "") else HOST
URL = (os.environ.get("ONETHING_URL") or CFG["url"] or f"http://{_shown}:{PORT}").rstrip("/")

SERVE_NAMES = [str(n) for n in CFG["serve_names"]]
TITLE = str(CFG["title"])
AUTHOR = str(CFG["author"])
OWNER = str(CFG["owner"])
OTHERS = tuple(CFG["others"])
PROJECTS_DIR = str(CFG["projects_dir"]).strip("/")
ARCHIVE_DIR = str(CFG["archive_dir"]).strip("/")
PRIVATE_AREAS = set(CFG["private_areas"])
HTML_PUBLISH = list(CFG["html_publish"])
PRIVATE_DIRS = [str(Path(str(d)).expanduser()) for d in CFG["private_dirs"] or []]


def glob_re(pat: str) -> re.Pattern:
    """glob -> regex: `*` stays inside one path part, `**` crosses parts, `?` is one char."""
    out, i = "", 0
    while i < len(pat):
        if pat.startswith("**", i):
            out += ".*"; i += 2
        elif pat[i] == "*":
            out += "[^/]*"; i += 1
        elif pat[i] == "?":
            out += "[^/]"; i += 1
        else:
            out += re.escape(pat[i]); i += 1
    return re.compile(out + r"\Z")


EDITOR_URL = str(CFG["editor_url"])
CAL = dict(CFG["cal"] or {})                # calsync settings ([cal] table)
TAB_ORDER = [str(x).strip("/") for x in CFG["tab_order"] or []]
TAB_HIDE = [str(x).strip("/") for x in CFG["tab_hide"] or []]
TAB_FOLD = {str(k).strip("/"): str(v).strip("/") for k, v in (CFG["tab_fold"] or {}).items()}
TAB_HOME = {str(k).strip("/"): str(v).strip("/") for k, v in (CFG["tab_home"] or {}).items()}


def inboxes(names) -> tuple:
    """the capture shortlist: plain `*.md` paths inside root · anything else is dropped · never empty."""
    ok = [str(n) for n in names or [] if re.fullmatch(r"[\w][\w .+-]*(?:/[\w][\w .+-]*)*\.md", str(n))]
    return tuple(dict.fromkeys(ok)) or ("inbox.md",)


INBOXES = inboxes(CFG["inboxes"])


def _filters_file() -> Path | None:
    if not CFG["filters"]:
        return None
    p = Path(str(CFG["filters"])).expanduser()
    return p if p.is_absolute() or not CONFIG_FILE else CONFIG_FILE.parent / p


FILTERS_FILE = _filters_file()
PLUGINS = [(p if p.is_absolute() or not CONFIG_FILE else CONFIG_FILE.parent / p)   # as listed; $ONETHING_PLUGINS wins (plugins.paths)
           for p in (Path(str(x)).expanduser() for x in CFG["plugins"] or [])]


def _entries(tbl: dict) -> list[tuple[str, str, str, bool]]:
    out = []
    for code, v in (tbl or {}).items():
        if isinstance(v, str):
            v = {"emoji": v}
        out.append((code, v.get("emoji", "📁"), v.get("label", ""), bool(v.get("parked", False))))
    return out


AREAS = _entries(CFG["areas"])        # [(code, emoji, label, _)]
PROJECTS = _entries(CFG["projects"])  # [(name, emoji, label, parked)]


def describe() -> str:
    """one block for `onething config`: where every setting came from."""
    src = str(CONFIG_FILE) if CONFIG_FILE else "(none found, defaults)"
    return "\n".join([
        f"config  {src}",
        f"root    {ROOT}",
        f"work    {WORK}",
        f"serve   {ADDR}  ->  {URL}",
        f"owner   {OWNER}   others {' '.join(OTHERS)}",
        f"areas   {' '.join(e + ' ' + c for c, e, _, _ in AREAS) or '-'}",
        f"proj    {' '.join(e + ' ' + c for c, e, _, _ in PROJECTS) or '-'}",
        f"private {' '.join(sorted(PRIVATE_AREAS)) or '-'}",
        f"cal     {CAL.get('url') or '-'}" + (f"  ->  {CAL.get('calendar') or 'personal'}" if CAL.get("url") else ""),
        f"plugins {' · '.join(str(p) for p in PLUGINS) or '-'}",
    ])

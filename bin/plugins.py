"""plugins — your own pages, tabs and files on top of the kit, without forking it.

Why: every setup has a few pages nobody else needs (a stats panel, a reading list with covers, a page
generated from another tool). A plugin adds them at build time; the kit itself stays untouched and updatable.

onething.toml:

    plugins = ["my_plugin.py"]          # python files, relative to the toml

A plugin is one python file. Every hook is optional:

    def stage(ctx):                      # after the kit staged your tree and wrote its own pages
        (ctx.stage / "stats.md").write_text("# stats\\n")       # add or replace files in the staged copy

    def tabs(ctx):                       # extra pages in the first (overview) tab: (label, staged md)
        return [("📈 stats", "stats.md")]

    def assets(ctx):                     # .js / .css files, loaded on every page
        return [ctx.here / "stats.js"]

    def home(ctx):                       # lines for the top of the home page, above "recent"
        return ['<a class="my-pin" href="stats.html">📈 stats</a>']

    def page(ctx, rel, markdown, meta):  # every page right before it is rendered -> the markdown to render
        return markdown

    def sources(ctx):                    # a page you staged from a file the build skips (a dot-folder): page -> its md
        return {"week/week.md": ".conf/week.md"}     # -> that page can be edited, ticked and searched like any other

    def serve(ctx):                      # what `onething serve` gets on top, asked once at server start · every key is optional
        return {
            "search": find,              # find(question, under) -> hits, best first: the "by meaning" mode of the search box
            "search_ready": is_ready,    # -> False hides that mode (no index yet) · asked on every page load, keep it cheap
            "after_build": ["my-indexer", "-q"],       # a command, run in the background after every rebuild
            "mounts": {"pub": folder},   # /pub/ = a second built site, read-only · a path, or a function -> path or None (= 404)
            "search_pages": ["wiki/*.md"],             # staged pages of yours that full-text search covers too
            "trust": is_mine,            # is_mine(ip, headers) -> True: hand this caller the edit token without the
        }                                #   one-time link · False: never · None: the kit decides (same machine only)

A hit: {"u": page url, "s": md path, "n": line, "l": the line} · optional "h": [parent headings], "c": [first line
no, [lines around it]], "w": words to land on, "sc": score.

ctx: root (your notes) · stage (the copy that gets built) · work · here (the plugin's folder) ·
     config (onething.toml as a dict) · log(text)

A plugin's js can add keys: KB.addKey("w", "open my week page", function () { KB.go("week.html"); })
(shown in the `h` help; a key the kit uses itself is refused, a filter key of the same name gives way).

Rules:
  * A plugin that raises is named in the build output and skipped. The build goes on, the server too.
  * `stage` and `page` only ever see the staged copy: nothing a plugin does reaches your notes.
  * `sources` opens exactly the files it names (*.md inside your notes folder, no symlink on the way), nothing else.
  * `trust` decides who may edit your notes: say True only for an identity you can check (a VPN that names the peer),
    never for an address range or a header the caller can write. One False wins over any True; one that raises = no.
  * What `serve` adds is readable by whoever can reach the server, like the pages. Search answers may quote private areas.
  * A plugin is your own code and runs with your rights, like a shell script you call. Only list files you trust.
  * Private areas: the kit keeps their text off its own pages. What a plugin writes is up to the plugin.

Examples:
    onething build                       # runs the plugins listed in onething.toml
    ONETHING_PLUGINS=/tmp/p.py onething build     # one-off, without touching the toml
"""
from __future__ import annotations

import importlib.util
import os
import re
import sys
from pathlib import Path

ENV ="ONETHING_PLUGINS"                 # os.pathsep-joined absolute paths · mksite exports it for the mkdocs hook
CTX_ENV = "ONETHING_PLUGIN_CTX"          # path of the json below · mksite writes + exports it when a plugin loaded
CTX_JSON = "plugin_ctx.json"             # <work>/plugin_ctx.json: root · stage · work · config, for the mkdocs process
HOOKS = ("stage", "tabs", "assets", "home", "page", "sources", "serve")


class Ctx:
    """what a hook gets: paths + settings, nothing else."""

    def __init__(self, root, stage, work, config=None, quiet=False):
        self.root, self.stage, self.work = Path(root), Path(stage), Path(work)
        self.config = dict(config or {})
        self.here = Path(".")            # set per plugin before each call
        self.quiet = quiet

    def log(self, text: str) -> None:
        if not self.quiet:
            print(f"  plugin {self.here.name}: {text}", flush=True)


def paths(listed=(), base: Path | None = None) -> list[Path]:
    """the plugin files to load: $ONETHING_PLUGINS when set (absolute), else `listed` (relative to `base`)."""
    env = os.environ.get(ENV)
    if env is not None:
        return [Path(p).expanduser() for p in env.split(os.pathsep) if p.strip()]
    out = []
    for p in listed or ():
        p = Path(str(p)).expanduser()
        out.append(p if p.is_absolute() or base is None else base / p)
    return out


def warn(text: str) -> None:
    print(f"  ⚠️ plugin {text}", file=sys.stderr, flush=True)


def load(files) -> list:
    """[(path, module)] for every file that imports · a missing or broken file is named and skipped."""
    mods = []
    for i, f in enumerate(files):
        f = Path(f)
        if not f.is_file():
            warn(f"{f}: no such file, skipped")
            continue
        try:
            spec = importlib.util.spec_from_file_location(f"onething_plugin_{i}_{f.stem}", f)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
        except Exception as e:           # noqa: BLE001  a plugin must never take the build down
            warn(f"{f.name}: import failed ({type(e).__name__}: {e}), skipped")
            continue
        mods.append((f.resolve(), mod))
    return mods


def call(mods, hook: str, ctx: Ctx, *args) -> list:
    """run `hook` of every plugin that has it -> [(path, result)] · a hook that raises is named and skipped."""
    out = []
    for f, mod in mods:
        fn = getattr(mod, hook, None)
        if not callable(fn):
            continue
        ctx.here = f.parent
        try:
            out.append((f, fn(ctx, *args)))
        except Exception as e:           # noqa: BLE001
            warn(f"{f.name}: {hook}() failed ({type(e).__name__}: {e}), skipped")
    return out


def pipe(mods, ctx: Ctx, rel: str, markdown: str, meta: dict) -> str:
    """`page` hooks in listed order, each gets the previous one's text · a hook that raises or returns
    no text leaves the page as it was."""
    for f, mod in mods:
        fn = getattr(mod, "page", None)
        if not callable(fn):
            continue
        ctx.here = f.parent
        try:
            got = fn(ctx, rel, markdown, meta)
        except Exception as e:           # noqa: BLE001
            warn(f"{f.name}: page({rel}) failed ({type(e).__name__}: {e}), page left as is")
            continue
        if isinstance(got, str):
            markdown = got
    return markdown


def source_file(root: Path, rel, must_exist: bool = True) -> Path | None:
    """`rel` (from a `sources` hook) -> the md it names, else None: inside root, *.md, a real file, and no symlink
    on the way. Dot-folders are fine here, that is the point; everything else is the same fence as for any note."""
    if not isinstance(rel, str) or not rel.endswith(".md") or "\x00" in rel or "\\" in rel or rel.startswith("/"):
        return None
    cur = Path(root)
    for part in rel.split("/"):
        if part in ("", ".", ".."):
            return None
        cur = cur / part
        if cur.is_symlink():
            return None
    return cur if cur.is_file() or not (must_exist or cur.exists()) else None


def sources(mods, ctx: Ctx) -> dict:
    """{staged page: md it was made from} over all plugins · an entry that is no md inside root is named and dropped ·
    a page that has a real note of the same name keeps that note · an md not written yet stays listed (a server
    runs for weeks) -> callers go through source_file() at the moment they need the file."""
    out = {}
    for f, got in call(mods, "sources", ctx):
        if not isinstance(got, dict):
            if got is not None:
                warn(f"{f.name}: sources() must return a dict page -> md, ignored")
            continue
        for page, src in got.items():
            ok = isinstance(page, str) and re.fullmatch(r"(?!\.)[^/\\\0]+(?:/(?!\.)[^/\\\0]+)*\.md", page)
            if not ok or not source_file(ctx.root, src, must_exist=False):
                warn(f"{f.name}: sources() {page!r} -> {src!r} is not an md inside the notes folder, ignored")
            elif not (ctx.root / page).exists():
                out[page] = src
    return out


class Ext:
    """what the plugins add to the server (all `serve` hooks merged, first one wins per key)."""

    def __init__(self):
        self.search = None               # fn(question, under) -> hits
        self.ready = lambda: True
        self.after_build: list = []      # [argv, ...]
        self.mounts: dict = {}           # name -> fn() -> Path | None
        self.search_pages: list = []     # globs over the staged copy
        self.trust: list = []            # [fn(ip, headers) -> True | False | None]

    def trusted(self, ip: str, headers) -> bool | None:
        """may this caller get the edit token? None = no plugin has a say · anything but a plain True / None is a no."""
        said = []
        for fn in self.trust:
            try:
                said.append(fn(ip, headers))
            except Exception as e:       # noqa: BLE001
                warn(f"trust failed ({type(e).__name__}: {e}) -> no token")
                said.append(False)
        said = [x for x in said if x is not None]
        return all(x is True for x in said) if said else None

    def mount(self, name: str) -> Path | None:
        """the folder behind /<name>/ right now · None = not there (no such mount, not built, the hook says no)."""
        fn = self.mounts.get(name)
        if not fn:
            return None
        try:
            p = fn()
        except Exception as e:           # noqa: BLE001
            warn(f"mount /{name}/ failed ({type(e).__name__}: {e})")
            return None
        return Path(p) if p and (Path(p) / "index.html").is_file() else None

    def search_ready(self) -> bool:
        try:
            return bool(self.search and self.ready())
        except Exception as e:           # noqa: BLE001
            warn(f"search_ready failed ({type(e).__name__}: {e})")
            return False


def serve_ext(mods, ctx: Ctx) -> Ext:
    """ask every plugin's `serve` hook once · a value of the wrong shape is named and dropped, the rest counts."""
    ext = Ext()
    for f, got in call(mods, "serve", ctx):
        if not isinstance(got, dict):
            if got is not None:
                warn(f"{f.name}: serve() must return a dict, ignored")
            continue

        def bad(key, want, f=f):
            warn(f"{f.name}: serve() {key!r} must be {want}, ignored")
        for key, v in got.items():
            if v is None:
                continue
            if key == "search":
                if not callable(v):
                    bad(key, "a function")
                elif ext.search is None:
                    ext.search = v
                    if callable(got.get("search_ready")):
                        ext.ready = got["search_ready"]
            elif key == "search_ready":
                if not callable(v):
                    bad(key, "a function")
            elif key == "trust":
                ext.trust.append(v if callable(v) else (lambda ip, headers: False))      # broken = nobody, not "the default"
                if not callable(v):
                    warn(f"{f.name}: serve() 'trust' must be a function -> nobody gets the token by itself")
            elif key == "after_build":
                if isinstance(v, (list, tuple)) and v and all(isinstance(x, (str, Path)) for x in v):
                    ext.after_build.append([str(x) for x in v])
                else:
                    bad(key, "a command as a list")
            elif key == "search_pages":
                if isinstance(v, (list, tuple)) and all(isinstance(x, str) and x and not x.startswith("/") and ".." not in x for x in v):
                    ext.search_pages += v
                else:
                    bad(key, "a list of globs inside the staged copy")
            elif key == "mounts":
                for name, at in (v.items() if isinstance(v, dict) else [(None, None)]):
                    if not (isinstance(name, str) and re.fullmatch(r"[a-z0-9][a-z0-9_-]*", name)
                            and name not in ("api", "assets", "theme") and (callable(at) or isinstance(at, (str, Path)))):
                        bad(key, "a dict: a plain lower-case name (not api, assets, theme) -> a folder")
                    else:
                        ext.mounts.setdefault(name, at if callable(at) else (lambda at=at: at))
            else:
                warn(f"{f.name}: serve() knows no key {key!r}, ignored")
    return ext


def for_hook():
    """(modules, ctx) inside the mkdocs process, from what mksite exported · ([], None) when no plugin is active."""
    import json
    files, cj = os.environ.get(ENV, ""), os.environ.get(CTX_ENV, "")
    if not files.strip() or not cj:
        return [], None
    try:
        with open(cj, encoding="utf-8") as fh:
            c = json.load(fh)
    except (OSError, ValueError) as e:
        warn(f"context file {cj} unreadable ({type(e).__name__}), page hooks off")
        return [], None
    return load(paths()), Ctx(c["root"], c["stage"], c["work"], c.get("config"), quiet=True)


def main(a: list[str]) -> int:
    if {"-h", "--help"} & set(a):
        print(__doc__.strip())
        return 0
    import kitconf
    files = paths(kitconf.CFG.get("plugins"), kitconf.CONFIG_FILE.parent if kitconf.CONFIG_FILE else None)
    if not files:
        print("no plugins listed (onething.toml: plugins = [\"my_plugin.py\"]) · `onething plugins --help` shows the hooks")
        return 0
    mods = dict(load(files))
    for f in files:
        mod = mods.get(Path(f).resolve())
        has = [h for h in HOOKS if callable(getattr(mod, h, None))] if mod else []
        print(f"{'✔' if mod else '✗'} {f}  {' · '.join(has) if has else ('no hooks' if mod else 'not loaded')}")
    return 0 if len(mods) == len(files) else 1


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.exit(main(sys.argv[1:]))

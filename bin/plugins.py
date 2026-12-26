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

ctx: root (your notes) · stage (the copy that gets built) · work · here (the plugin's folder) ·
     config (onething.toml as a dict) · log(text)

A plugin's js can add keys: KB.addKey("w", "open my week page", function () { KB.go("week.html"); })
(shown in the `h` help; a key the kit uses itself is refused, a filter key of the same name gives way).

Rules:
  * A plugin that raises is named in the build output and skipped. The build goes on.
  * `stage` and `page` only ever see the staged copy: nothing a plugin does reaches your notes.
  * A plugin is your own code and runs with your rights, like a shell script you call. Only list files you trust.
  * Private areas: the kit keeps their text off its own pages. What a plugin writes is up to the plugin.

Examples:
    onething build                       # runs the plugins listed in onething.toml
    ONETHING_PLUGINS=/tmp/p.py onething build     # one-off, without touching the toml
"""
from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path

ENV = "ONETHING_PLUGINS"                 # os.pathsep-joined absolute paths · mksite exports it for the mkdocs hook
CTX_ENV = "ONETHING_PLUGIN_CTX"          # path of the json below · mksite writes + exports it when a plugin loaded
CTX_JSON = "plugin_ctx.json"             # <work>/plugin_ctx.json: root · stage · work · config, for the mkdocs process
HOOKS = ("stage", "tabs", "assets", "home", "page")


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

#!/usr/bin/env python3
"""Tests for plugins - the owner's own build hooks (onething.toml `plugins = [...]`).

Why: a plugin is foreign code inside the build. These checks pin the promise that it can add pages, tabs
and files, and that a broken one is named and skipped instead of taking the site down.

Two layers, both on a throwaway tree (nothing outside tmp is touched):
  * hermetic - load / call / pipe, the mksite wiring (stage hook, tabs, assets, config)
  * build    - a real `mksite` run with a good, a broken and a missing plugin (needs the mkdocs venv:
               ONETHING_TEST_VENV=<venv with mkdocs-material>; skipped with a notice without it)

Run:  python3 tests/test_plugins.py
Exit: 0 all pass - 1 failure.
"""
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
from contextlib import redirect_stderr
from importlib.machinery import SourceFileLoader
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
BIN = REPO / "bin"

TMP = Path(tempfile.mkdtemp(prefix="plugins_test_")).resolve()
SRC = TMP / "notes"
WORK = TMP / "work"
CFG = TMP / "onething.toml"
PLUG = TMP / "plug"
CFG.write_text(f'''root = "{SRC}"
work = "{WORK}"
title = "Plugin Notes"
private_areas = ["health"]
plugins = ["plug/good.py", "plug/broken.py", "plug/gone.py", "plug/raises.py"]

[areas]
home   = {{ emoji = "🏠", label = "home" }}
health = {{ emoji = "🏋️", label = "body" }}
''')
os.environ["ONETHING_CONFIG"] = str(CFG)
for k in ("ONETHING_ROOT", "ONETHING_WORK", "ONETHING_URL", "ONETHING_HOST", "ONETHING_PORT", "ONETHING_PLUGINS",
          "ONETHING_PLUGIN_CTX"):
    os.environ.pop(k, None)
TEST_VENV = os.environ.get("ONETHING_TEST_VENV", "")
if TEST_VENV and (Path(TEST_VENV) / "bin" / "mkdocs").exists():
    os.environ["ONETHING_VENV"] = TEST_VENV
else:
    os.environ.pop("ONETHING_VENV", None)

GOOD = '''"""a well-behaved plugin: one page, one tab, one css file, one page transform."""
CALLS = []

def stage(ctx):
    CALLS.append("stage")
    assert ctx.here.name == "plug" and ctx.config["title"] == "Plugin Notes"
    (ctx.stage / "stats.md").write_text("# stats\\n\\nfrom the plugin, root has %d md\\n" % len(list(ctx.root.rglob("*.md"))))
    (ctx.stage / "board.md").write_text("# my own board\\n")          # replaces a kit page
    (ctx.stage / "deep" / "x").mkdir(parents=True, exist_ok=True)
    (ctx.stage / "deep" / "x" / "page.md").write_text("# deep page\\n")
    ctx.log("3 pages")

def tabs(ctx):
    return [("📈 stats", "stats.md"), ("👻 ghost", "nope.md"), ("📈 again", "stats.md"), ("☀️ my today", "today.md")]

def sources(ctx):
    return {"deep/x/page.md": ".conf/deep.md", "stats.md": ".conf/gone.md"}

def assets(ctx):
    return [ctx.here / "stats.css",ctx.here / "stats.js", ctx.here / "notes.txt", ctx.here / "missing.css"]

def home(ctx):
    return ['<a class="my-pin" href="stats.html">stats %s</a>' % (ctx.stage / "stats.md").is_file()]

def page(ctx, rel, markdown, meta):
    if rel == "home/notes_home.md":
        return "PLUGIN-BANNER stage=%s\\n\\n" % ctx.stage.name + markdown
    if rel == "home/todo_home.md":
        return None                                                  # no text back -> page stays
    return markdown
'''
RAISES = '''def stage(ctx):
    raise RuntimeError("boom in stage")

def tabs(ctx):
    return 7                                                         # wrong shape

def home(ctx):
    return "one string"                                              # wrong shape too

def page(ctx, rel, markdown, meta):
    raise ValueError("boom in page")
'''

sys.path.insert(0, str(BIN))
import plugins  # noqa: E402
mksite = SourceFileLoader("mksite", str(BIN / "mksite")).load_module()

_passed = _failed = _skipped = 0


def check(cond, msg):
    global _passed, _failed
    if cond:
        _passed += 1
        print(f"  \033[32m✔\033[0m {msg}")
    else:
        _failed += 1
        print(f"  \033[31m✘ {msg}\033[0m")


def skip(msg):
    global _skipped
    _skipped += 1
    print(f"  \033[33m- SKIP\033[0m {msg}")


def w(rel, text, base=SRC):
    p = base / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)
    return p


def make_fixture():
    w("home/todo_home.md", "# home\n\n## ⏳\n- 🙋 fix the shelf\n")
    w("home/notes_home.md", "# home notes\n\nplain text\n")
    w(".conf/deep.md", "# deep page\n")
    w("health/todo_health.md", "# health\n\n## 🔵\n- 🙋 secret symptom\n")
    w("good.py", GOOD, PLUG)
    w("broken.py", "def stage(ctx:\n", PLUG)                        # syntax error
    w("raises.py", RAISES, PLUG)
    w("stats.css", ".stats{color:red}\n", PLUG)
    w("stats.js", "window.STATS=1;\n", PLUG)
    w("notes.txt", "not an asset\n", PLUG)


def test_loader():
    print("\n[load · call · pipe]")
    import kitconf
    check([p.name for p in kitconf.PLUGINS] == ["good.py", "broken.py", "gone.py", "raises.py"]
          and all(p.is_absolute() and p.parent == PLUG for p in kitconf.PLUGINS),
          "onething.toml `plugins`: paths relative to the toml, order kept")
    err = io.StringIO()
    with redirect_stderr(err):
        mods = plugins.load(plugins.paths(kitconf.PLUGINS))
    e = err.getvalue()
    check([f.name for f, _ in mods] == ["good.py", "raises.py"], "a file with a syntax error and a missing file are skipped, the rest load")
    check("broken.py: import failed (SyntaxError" in e and "gone.py: no such file" in e, f"... and both are named on stderr ({e.strip()[:80]}…)")
    ctx = plugins.Ctx(SRC, WORK / "stage", WORK, {"title": "Plugin Notes"}, quiet=True)
    (WORK / "stage").mkdir(parents=True, exist_ok=True)
    err = io.StringIO()
    with redirect_stderr(err):
        got = plugins.call(mods, "stage", ctx)
    check([f.name for f, _ in got] == ["good.py"] and (WORK / "stage" / "stats.md").is_file()
          and "raises.py: stage() failed (RuntimeError: boom in stage)" in err.getvalue(),
          "a hook that raises is named and skipped, the other plugin's hook still ran")
    err = io.StringIO()
    with redirect_stderr(err):
        a = plugins.pipe(mods, ctx, "home/notes_home.md", "body", {})
        b = plugins.pipe(mods, ctx, "home/todo_home.md", "body", {})
    check(a.startswith("PLUGIN-BANNER stage=stage\n\nbody") and b == "body",
          "page hooks: text changed by the good one · None back or a raise leaves the page as it was")
    check(err.getvalue().count("page(") == 2 and "boom in page" in err.getvalue(), "... and each failing page hook is named")
    os.environ["ONETHING_PLUGINS"] = f"{PLUG / 'good.py'}{os.pathsep}"
    check(plugins.paths(kitconf.PLUGINS) == [PLUG / "good.py"], "$ONETHING_PLUGINS wins over the toml list")
    os.environ["ONETHING_PLUGINS"] = ""
    check(plugins.paths(kitconf.PLUGINS) == [], "$ONETHING_PLUGINS empty = no plugins for this run")
    del os.environ["ONETHING_PLUGINS"]
    check(plugins.for_hook() == ([], None), "page hook side: no exported context -> no plugins (a plain mkdocs run is unaffected)")


def test_mksite_wiring():
    print("\n[mksite: stage hook · tabs · assets · config]")
    mksite.stage()
    mksite.gen_pages()
    kit_board = (mksite.STAGE / "board.md").read_text()
    err = io.StringIO()
    with redirect_stderr(err):
        mksite.plugin_stage()
        nav = mksite.gen_nav()
        mksite.gen_homepage()
        mksite.gen_assets()
        mksite.render_config()
    st = mksite.STAGE
    check((st / "stats.md").is_file() and (st / "deep" / "x" / "page.md").is_file(), "stage hook: pages added to the staged copy (nested too)")
    check((st / "board.md").read_text() == "# my own board\n" != kit_board, "... and a plugin page replaces the kit's generated one")
    check(not (SRC / "stats.md").exists() and not (SRC / "deep").exists(), "nothing written into the source tree")
    meta = dict(nav[0])["📊"]
    check({"📈 stats": "stats.md"} in meta and "ghost" not in json.dumps(meta, ensure_ascii=False)
          and json.dumps(meta, ensure_ascii=False).count("stats.md") == 1,
          f"tabs: the plugin page joins the overview tab · a tab without a staged page and a duplicate are dropped ({[list(m)[0] for m in meta]})")
    check({"☀️ my today": "today.md"} in meta and [list(m.values())[0] for m in meta][0] == "today.md"
          and "🎯 today" not in json.dumps(meta, ensure_ascii=False),
          "tabs: naming a page the kit already lists replaces its label, the page keeps its place")
    check("raises.py: tabs() must return" in err.getvalue(), "tabs() of the wrong shape: named, ignored")
    hm = (st / "index.md").read_text()
    check('<a class="my-pin" href="stats.html">stats True</a>\n\n<div id="kb-recent"' in hm and "one string" not in hm
          and "raises.py: home() must return" in err.getvalue(),
          "home hook: lines on top of the home page, after the stage hook ran · the wrong shape is named, ignored")
    adir = st / "assets" / "plugin"
    check(sorted(p.name for p in adir.iterdir()) == ["stats.css", "stats.js"], "assets: js + css copied to assets/plugin/, other files refused")
    check("notes.txt is not a .js / .css file" in err.getvalue() and "missing.css is not" in err.getvalue(), "... refused ones are named")
    yml = mksite.MKDOCS_YML.read_text()
    css, js = yml.split("extra_css:")[1].split("extra_javascript:")[0], yml.split("extra_javascript:")[1].split("\nhooks:")[0]
    check("  - assets/plugin/stats.css?v=" in css and css.index("assets/kb_map.css") < css.index("assets/plugin/stats.css"),
          "config: plugin css listed after the kit's css (it can override), cache-busted")
    check("  - assets/plugin/stats.js?v=" in js and js.index("assets/kb.js") < js.index("assets/plugin/stats.js")
          and "plugin" not in css.replace("assets/plugin/stats.css", ""), "config: plugin js listed after the kit's js, nowhere else")
    idx = (st / "assets" / "kb_index.js").read_text()
    pages = json.loads(idx.split("window.KB_META=")[1].split(";\n")[0])["pages"]
    check("stats.html" in pages, f"search index: the plugin tab is a meta page ({pages})")
    ent = next(e for e in json.loads(idx.split("window.KB_IDX=")[1].split(";\n")[0]) if e["u"] == "stats.html")
    check(ent["s"] == "", "a plugin page has no source file -> never offered for in-place edit (its named md is not there either)")
    ent = next(e for e in json.loads(idx.split("window.KB_IDX=")[1].split(";\n")[0]) if e["u"] == "deep/x/page.html")
    check(ent["s"] == ".conf/deep.md" and ent.get("h") == [1], f"`sources` names its md -> editable like a note, heading lines too ({ent['s']})")
    cj = json.loads((mksite.WORK / plugins.CTX_JSON).read_text())
    check(cj["root"] == str(SRC) and cj["stage"] == str(st) and cj["config"]["title"] == "Plugin Notes"
          and os.environ[plugins.CTX_ENV] == str(mksite.WORK / plugins.CTX_JSON)
          and os.environ[plugins.ENV].split(os.pathsep) == [str(PLUG / "good.py"), str(PLUG / "raises.py")],
          "the page hook gets the same root / stage / config, only the plugins that loaded")
    y2 = mksite._list_add("a: 1\nextra_css:\n  - x.css   # c\n\n  - y.css\nextra_javascript:\n  - k.js\n", "extra_css", ["p.css"])
    check(y2 == "a: 1\nextra_css:\n  - x.css   # c\n\n  - y.css\n  - p.css\nextra_javascript:\n  - k.js\n"
          and mksite._list_add("a: 1\n", "extra_css", ["p.css"]) == "a: 1\n\nextra_css:\n  - p.css\n"
          and mksite._list_add("a: 1\n", "extra_css", []) == "a: 1\n",
          "yaml list append: after the last entry (blank line inside the list ok) · list missing -> created · nothing to add -> untouched")


def test_build():
    print("\n[real build with a good, a broken and a missing plugin]")
    if not os.environ.get("ONETHING_VENV"):
        skip("no mkdocs venv: set ONETHING_TEST_VENV=<venv with mkdocs-material> to run the build checks")
        return
    env = {**os.environ, "NO_COLOR": "1"}
    for k in (plugins.ENV, plugins.CTX_ENV):                         # as a fresh shell: the toml list decides
        env.pop(k, None)
    r = subprocess.run([sys.executable, str(BIN / "mksite"), "--no-verify"], capture_output=True, text=True, env=env)
    out = r.stdout + r.stderr
    site = mksite.SITE
    check(r.returncode == 0 and (site / "index.html").is_file(), f"build ok although 3 of 4 plugins fail somewhere (rc {r.returncode})")
    check("broken.py: import failed" in out and "gone.py: no such file" in out and "raises.py: stage() failed" in out,
          "every failure is named in the build output")
    check("plugins: 2 loaded" in out and "2 page(s) added · 1 replaced" in out and "plugin plug: 3 pages" in out,
          "the build says what the plugins did (loaded · added · replaced · their own log line)")
    stats = (site / "stats.html").read_text() if (site / "stats.html").is_file() else ""
    check("from the plugin, root has 4 md" in stats, "plugin page built")
    check('href="assets/plugin/stats.css' in stats and 'src="assets/plugin/stats.js' in stats
          and (site / "assets" / "plugin" / "stats.js").is_file(), "plugin css + js loaded on the page and shipped")
    check("📈 stats" in stats and 'href="stats.html"' in (site / "today.html").read_text(),
          "plugin tab in the nav: labelled on its own page, linked from its sibling overview pages")
    notes = (site / "home" / "notes_home.html").read_text()
    check("PLUGIN-BANNER stage=stage" in notes and "plain text" in notes, "page hook ran inside mkdocs (banner + the original text)")
    todo = (site / "home" / "todo_home.html").read_text()
    check("fix the shelf" in todo and "PLUGIN-BANNER" not in todo, "other pages untouched, even with a page hook that raises")
    check("boom in page" in out, "the raising page hook is named in the build output")
    check("PLUGIN-BANNER" not in (SRC / "home" / "notes_home.md").read_text()
          and "PLUGIN-BANNER" not in (mksite.STAGE / "home" / "notes_home.md").read_text(),
          "page hook changes neither the source file nor the staged copy (render time only)")
    r = subprocess.run([sys.executable, str(BIN / "plugins.py")], capture_output=True, text=True, env=env)
    check(r.returncode == 1 and "✔" in r.stdout and "good.py  stage · tabs · assets · home · page · sources" in r.stdout
          and r.stdout.count("✗") == 2, f"`onething plugins`: lists each file with its hooks, rc 1 while one does not load ({r.stdout.strip()[:60]}…)")
    env[plugins.ENV] = ""
    r = subprocess.run([sys.executable, str(BIN / "mksite"), "--no-verify", "--quiet"], capture_output=True, text=True, env=env)
    check(r.returncode == 0 and not (site / "stats.html").exists() and "plugin" not in (site / "index.html").read_text(),
          "ONETHING_PLUGINS= (empty): same tree builds without any plugin page, tab or asset")


def main():
    try:
        make_fixture()
        test_loader()
        test_mksite_wiring()
        test_build()
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
    print(f"\n{_passed} pass · {_failed} fail · {_skipped} skip")
    return 1 if _failed else 0


if __name__ == "__main__":
    sys.exit(main())

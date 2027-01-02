#!/usr/bin/env python3
"""Tests for mksite - the markdown tree -> HTML site builder.

Two layers, both on a throwaway fixture tree + a tmp onething.toml (nothing outside tmp is touched):
  * hermetic - stage / nav / home / config logic and the mkdocs hook functions (the privacy
               guard is tested here: a symlink out of the tree must never be copied)
  * build    - a real `mksite` run (needs the mkdocs venv): point ONETHING_TEST_VENV at an existing
               venv that has mkdocs-material; without it these checks are skipped with a notice
               (nothing is downloaded by the tests)

Run:  python3 tests/test_mksite.py
Exit: 0 all pass - 1 failure.
"""
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
from importlib.machinery import SourceFileLoader
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
BIN = REPO / "bin"

TMP = Path(tempfile.mkdtemp(prefix="mksite_test_")).resolve()
SRC = TMP / "notes"
WORK = TMP / "work"
CFG = TMP / "onething.toml"
CFG.write_text(f'''root = "{SRC}"
work = "{WORK}"
title = "Test Notes"
author = "Tester"
owner = "🙋"
others = ["🤖", "👤"]
projects_dir = "pr"
archive_dir = "archive"
private_areas = ["health"]
html_publish = ["pr/*/wf"]

[areas]
home   = {{ emoji = "🏠", label = "home admin" }}
health = {{ emoji = "🏋️", label = "body" }}
learn  = {{ emoji = "🎓", label = "learning" }}

[projects]
garden = {{ emoji = "🌱", label = "balcony garden" }}
blog   = {{ emoji = "✍️", label = "personal blog" }}
bike   = {{ emoji = "🚲", label = "bike rebuild", parked = true }}
''')
os.environ["ONETHING_CONFIG"] = str(CFG)
for k in ("ONETHING_ROOT", "ONETHING_WORK", "ONETHING_URL", "ONETHING_HOST", "ONETHING_PORT"):
    os.environ.pop(k, None)
TEST_VENV = os.environ.get("ONETHING_TEST_VENV", "")
if TEST_VENV and (Path(TEST_VENV) / "bin" / "mkdocs").exists():
    os.environ["ONETHING_VENV"] = TEST_VENV
else:
    os.environ.pop("ONETHING_VENV", None)

_loader = SourceFileLoader("mksite", str(BIN / "mksite"))
_spec = importlib.util.spec_from_loader("mksite", _loader)
mksite = importlib.util.module_from_spec(_spec)
_loader.exec_module(mksite)

_hl = SourceFileLoader("kb_md", str(REPO / "site" / "hooks" / "kb_md.py"))
_hs = importlib.util.spec_from_loader("kb_md", _hl)
hook = importlib.util.module_from_spec(_hs)
_hl.exec_module(hook)

_passed = _failed = _skipped = 0
def check(cond, msg):
    global _passed, _failed
    if cond:
        _passed += 1
        print(f"  \033[32m✔\033[0m {msg}")
    else:
        _failed += 1
        print(f"  \033[31m✗ FAIL\033[0m {msg}")

def skip(msg):
    global _skipped
    _skipped += 1
    print(f"  \033[33m- SKIP\033[0m {msg}")

def w(rel, text="", base=None):
    p = (base or SRC) / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)
    return p


def make_fixture():
    w("home/todo_home.md", "# home\n\n## ⏳\n- 🙋 fix the shelf\n")
    w("home/notes_home.md", "# home notes\n[deep](sub/deep.md)\n")
    w("home/sub/deep.md", "# deep\n[up](../notes_home.md)\n")
    w("health/todo_health.md", "# health\n\n## 🔵\n- 🙋 secret symptom\n")
    w("learn/README.md", "# learn\n")
    w("pr/garden/todo_garden.md", "# garden\n\n## ⏳\n- 🤖 water the tomatoes\n")
    w("pr/garden/notes.md", "# garden notes\n")
    w("pr/blog/ref.md", "# blog\n")
    w("pr/bike/notes.md", "# bike\n")
    w("pr/alpha/notes.md", "# alpha (unlisted project)\n")
    w("pr/zeta/notes.md", "# zeta (unlisted project)\n")
    w("pr/loose.md", "# loose file in the projects dir\n")
    w("archive/oldproj/notes.md", "# old\n")
    w("recipes/pasta.md", "# pasta\n")
    w("atlas/maps.md", "# maps\n")
    w("img.png", "")                                              # empty file is enough
    (SRC / "img.png").write_bytes(b"\x89PNG\r\n")
    (SRC / "doc.pdf").write_bytes(b"%PDF-1.4")
    (SRC / "lane").mkdir()                                         # git worktree = second checkout -> never staged
    (SRC / "lane" / ".git").write_text("gitdir: /x/notes/.git/worktrees/lane\n")
    (SRC / "lane" / "copy.md").write_text("# copy\n")
    (SRC / "sub" / "subm").mkdir(parents=True)                     # submodule = real content
    (SRC / "sub" / "subm" / ".git").write_text("gitdir: ../../.git/modules/subm\n")
    (SRC / "sub" / "subm" / "s.md").write_text("# s\n")
    w("a.md", "# a\n[b](sub/b.md)\n")
    w("sub/b.md", "# b\n")
    (SRC / "pr" / "blog" / ".git").mkdir(parents=True)             # blog = its own repo ...
    w("pr/blog/guide.md", "# guide\n")
    w("pr/garden/blog/guide.md", "# guide (vendored copy)\n")      # ... and garden carries a copy of it
    w("pr/garden/blog/only_here.md", "# no twin in pr/blog\n")
    w("pr/garden/blog/pic.png", "x")
    w("a.sync-conflict-20260102-101010-ABCDEFG.md", "# stale dup\n")
    w("venv/lib.md", "venv junk\n")
    w(".git/config", "[core]\n")
    w(".old/cold.md", "# cold\n")
    secret = TMP / "SECRET_outside.md"                            # the danger: a symlink out of the tree
    secret.write_text("# outside content must never be published\n")
    os.symlink(secret, SRC / "leak.md")
    os.symlink(SRC / "a.md", SRC / "dup.md")                      # in-tree alias
    os.symlink("../a.md", SRC / "sub" / "AGENTS.md")              # relative alias
    os.symlink("../.old/cold.md", SRC / "sub" / "cold.md")        # target in a pruned dir -> no alias
    os.symlink("nope.md", SRC / "dead.md")                        # dangling
    w("pr/garden/wf/a.html", "<p>mock</p>")                       # html_publish = pr/*/wf
    w("pr/garden/wf/rig.js", "1")
    w("pr/garden/wf/deep/b.html", "<p>deep</p>")
    w("pr/blog/proto/page.html", "<p>private page</p>")
    w("v6.md", "# v6\n\nhost http://localhost|[::1] x\n")         # bare-url guard
    ig = SRC / "pr" / "ig"                                         # git-ignored out/ dir
    (ig / "out" / "sub").mkdir(parents=True); (ig / "kid").mkdir()
    subprocess.run(["git", "init", "-q", str(ig)], check=True)
    subprocess.run(["git", "init", "-q", str(ig / "kid")], check=True)   # ignored dir that is its own repo -> kept
    (ig / ".gitignore").write_text("out/\nkid/\nNOTES.local.md\n")
    (ig / "notes.md").write_text("# ig\n"); (ig / "NOTES.local.md").write_text("# local only\n")
    (ig / "out" / "x.md").write_text("# test output\n"); (ig / "out" / "sub" / "y.md").write_text("# deeper\n")
    (ig / "out" / "p.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (ig / "kid" / "k.md").write_text("# own repo\n")


# -- hermetic: pure functions ---------------------------------------------------
def test_pure():
    print("\n[pure functions]")
    check(mksite._is_external("https://x.com"), "http is external")
    check(mksite._is_external("mailto:a@b.c"), "mailto is external")
    check(not mksite._is_external("../foo.html"), "relative is not external")
    check(not mksite._is_external("#anchor"), "anchor is not external")
    check(mksite._LOCAL_HOST.match("http://localhost:6333/x"), "localhost filtered")
    check(mksite._LOCAL_HOST.match("http://127.0.0.1:8000"), "127.0.0.1 filtered")
    check(mksite._LOCAL_HOST.match("http://10.1.2.3/admin"), "LAN IP filtered")
    check(not mksite._LOCAL_HOST.match("https://example.com"), "real host not filtered")
    check(mksite.should_prune(".git") and mksite.should_prune("venv")
          and mksite.should_prune("__pycache__"), "junk dirs pruned")
    check(not mksite.should_prune("home") and not mksite.should_prune("notes.md"),
          "content dirs/files not pruned")
    ls = mksite.TAGS.LANDING_SPEC
    check("AGENTS.md" in ls and ls.index("AGENTS.md") < ls.index("todo_{code}.md"), "tags LANDING_SPEC lists AGENTS.md")
    check(mksite.is_conflict("a.sync-conflict-20260102-101010-ABC.md")
          and mksite.is_conflict("a (Bob's conflicted copy 2026-01-02).md") and not mksite.is_conflict("a.md"),
          "conflict-copy names recognised")
    check(mksite.conflict_original("x/a.sync-conflict-20260102-101010-ABCDEFG.md") == "x/a.md"
          and mksite.conflict_original("x/a (Bob's conflicted copy 2026-01-02).md") == "x/a.md",
          "conflict copy -> its original file")
    g = mksite._glob_re("pr/*/wf")
    check(g.match("pr/garden/wf") and not g.match("pr/garden/wf/deep") and not g.match("pr/a/b/wf"), "glob: * stays in one path part")
    check(mksite._glob_re("pr/**/wf").match("pr/a/b/wf"), "glob: ** crosses parts")

    # bare-url guard: magiclink href -> mkdocs urlsplit -> "Invalid IPv6 URL" = whole build dead
    bad = "host != http://localhost|127.0.0.1|[::1] · x"
    g, hits = mksite.url_guard(f"# t\n\n{bad}\n\nok http://[::1]:8080/a and https://x.com/[a]\n")
    check(hits == [(3, "http://localhost|127.0.0.1|[::1]")] and "`http://localhost|127.0.0.1|[::1]`" in g
          and "ok http://[::1]:8080/a and https://x.com/[a]" in g, f"url_guard: only the urlsplit-breaking bare url -> `code`, line named ({hits})")
    src = f"`{bad}`\n```\n{bad}\n```\n~~~\nhttp://[::1\n~~~\n"
    check(mksite.url_guard(src) == (src, []), "url_guard: code span + ``` + ~~~ fences untouched")
    check(mksite.url_guard("plain [x](y.md) http://a.b/c\n") == ("plain [x](y.md) http://a.b/c\n", []), "url_guard: nothing bad -> same text")
    lab = "[http://host:803...](http://host:8020/a.html#:~:text=x) · [https://example...](http://host:8020/b.html) [x]\n"
    check(mksite.url_guard(lab) == (lab, []), "url_guard: url as a md link label -> untouched")
    return g


# -- hermetic: staging + PRIVACY guard -----------------------------------------
def test_stage_privacy():
    print("\n[staging + privacy guard]")
    external, unpublished = mksite.stage()
    out = mksite.STAGE
    staged = {str(p.relative_to(out)) for p in out.rglob("*") if p.is_file()}
    aj = out.parent / mksite.ALIAS_JSON
    check(aj.is_file() and json.loads(aj.read_text()) == {"dup.md": "a.md", "sub/AGENTS.md": "a.md",
                                                           "pr/garden/blog/guide.md": "pr/blog/guide.md"},
          f"in-tree md symlinks -> aliases.json next to the stage (pruned, dangling, escaping -> none) {mksite.ALIASES}")
    check("`http://localhost|[::1]`" in (out / "v6.md").read_text() and "`" not in (SRC / "v6.md").read_text()
          and mksite.BAD_URLS == [("v6.md", 3, "http://localhost|[::1]")]
          and (out / "v6.md").stat().st_mtime_ns == (SRC / "v6.md").stat().st_mtime_ns,
          f"stage: bad bare url -> `code` in the STAGED copy only, source untouched, mtime kept, file:line named ({mksite.BAD_URLS})")
    check("a.md" in staged and "sub/b.md" in staged, "md copied (incl nested)")
    check("pr/blog/guide.md" in staged and not any(x.startswith("pr/garden/blog/") for x in staged),
          "copy of a sibling project (pr/garden/blog, pr/blog = own repo): not staged · md with a twin = alias, the rest dropped")
    check("img.png" in staged, "image copied")
    check("doc.pdf" not in staged, "pdf NOT copied (blob)")
    check("pr/garden/wf/a.html" in staged and "pr/garden/wf/rig.js" in staged, "raw html + js in an html_publish dir copied")
    check("pr/blog/proto/page.html" not in staged and "pr/garden/wf/deep/b.html" not in staged,
          "raw html outside the opt-in globs NOT copied (full match, no sub-dirs)")
    check("pr/ig/notes.md" in staged and "pr/ig/out/x.md" not in staged and "pr/ig/out/sub/y.md" not in staged
          and "pr/ig/out/p.png" in staged and "pr/ig/kid/k.md" in staged,
          "git-ignored dir: md NOT staged (deep too) · image still is · an ignored dir that is its own repo = kept")
    check(not any("sync-conflict" in s for s in staged), "conflict copy skipped")
    check(mksite.CONFLICTS == ["a.sync-conflict-20260102-101010-ABCDEFG.md"], "... but recorded for the warning")
    check(not (out / "venv").exists() and not (out / ".git").exists() and not (out / ".old").exists(), "venv, .git, dot-dirs pruned")
    check(not any(s.startswith("archive/") for s in staged), "archive dir pruned")
    check("leak.md" not in staged, "🔒 escaping symlink NOT copied (no leak)")
    leaked = any("must never be published" in (out / s).read_text(errors="replace") for s in staged if s.endswith(".md"))
    check(not leaked, "🔒 outside content absent from the stage")
    check(any("leak.md" == rel for rel, _ in external), "escaping symlink recorded in the external report")
    src_set = mksite._src_md()
    check("venv/lib.md" not in src_set and "archive/oldproj/notes.md" not in src_set and "sub/b.md" in src_set,
          "watch set skips pruned dirs + archive")
    try:
        import kbserve as _ks
        walked = set(_ks.walk_md(SRC))
        check("pr/ig/notes.md" in walked and not any(x.startswith("pr/ig/out/") for x in walked),
              "kbserve.walk_md (search / edit scope) skips git-ignored dirs too")
        check("pr/ig/NOTES.local.md" not in staged and "pr/ig/NOTES.local.md" not in walked,
              "one git-ignored md (NOTES.local.md) = not staged, not searched (it was published)")
        check(not any(x.startswith("lane/") for x in staged) and not any(x.startswith("lane/") for x in walked)
              and "sub/subm/s.md" in staged and "sub/subm/s.md" in walked,
              "git worktree: not staged, not searched · submodule still is")
        check(_ks.PRUNE_DIRS == mksite.PRUNE_DIRS, "kbserve.PRUNE_DIRS = mksite.PRUNE_DIRS (site / search / edit api share one fence)")
    except Exception as e:                                           # noqa: BLE001
        skip(f"kbserve not importable here ({type(e).__name__})")


# -- hermetic: homepage + nav + assets + config ----------------------------------
def test_home_nav_assets():
    print("\n[home + nav + assets + config]")
    mksite.stage()
    (mksite.STAGE / "board.md").write_text("# board\n")             # a generated meta page
    mksite.gen_homepage()
    home = (mksite.STAGE / "index.md").read_text()
    check("Test Notes" in home and 'id="kb-recent"' in home, "home carries the configured title + recent slot")
    check(home.startswith('---\ntitle: home\nhide:\n  - toc\n  - navigation\n---\n\n<h1 class="kb-sr">Test Notes</h1>\n'),
          "home front matter is closed, no side columns; the browser tab says `home - <title>`, not the title twice")
    check('data-code="home"' in home and 'data-code="learn"' in home and "kb-tile-e" in home, "area tiles")
    check('href="pr/garden/todo_garden.html"' in home, "project tile lands on its todo file")
    check('data-code="bike"' in home and "kb-arch" in home, "parked project tile under the archive heading")
    check("oldproj" in home and "archived" in home, "archive dir folders listed as a cold list")
    check('class="kb-warn"' in home and 'href="a.html"' in home, "home shows the conflict banner, linking the original")
    check("health" in home, "areas appear even when private (tile only)")
    check("secret symptom" not in home, "no item text on the home page")

    nav = mksite.gen_nav()
    labels = [list(e)[0] for e in nav]
    check(labels == ["📊", "🏠", "🏋️", "🎓", "🌱", "✍️", "alpha", "ig", "zeta", PARKED := "❄️", "atlas", "recipes", "sub"],
          f"nav order: meta, areas, configured projects, unlisted projects, parked tab, extra folders alphabetically ({labels})")
    parked = dict(nav[labels.index(PARKED)])[PARKED]
    check(list(parked[0])[0].endswith("bike"), "parked tab holds the parked project as a section")
    check("loose.md" not in json.dumps(nav), "loose file in the projects dir is not in the nav")
    kc = mksite.kitconf
    kc.TAB_ORDER, kc.TAB_HIDE = ["garden", "learn", "nope", "pr/zeta"], ["recipes", "pr/alpha", "ig", "bike"]
    try:
        l2 = [list(e)[0] for e in mksite.gen_nav()]
        groups = [g["e"] for g in mksite._area_groups()]
    finally:
        kc.TAB_ORDER, kc.TAB_HIDE = [], []
    check(l2 == ["📊", "🌱", "🎓", "zeta", "🏠", "🏋️", "✍️", "atlas", "sub"],
          f"tab_order: listed tabs first in that order (name or path, unknown name ignored), the rest keep the default order · "
          f"tab_hide: area-less folder, project, parked project gone from the tabs, an empty parked tab is dropped ({l2})")
    check(groups == l2, "keyboard tab list = the visible tabs")
    (mksite.STAGE / "map.md").write_text("# map\n")
    (mksite.STAGE / "recipes" / "index.md").write_text("# made by a plugin\n")      # no source file -> leads its folder
    kc.TAB_FOLD, kc.TAB_ORDER = {"blog": "garden", "recipes": "home", "nope": "home", "learn": "ghost"}, ["map.md", "nope.md"]
    try:
        n3 = mksite.gen_nav()
        l3 = [list(e)[0] for e in n3]
        garden, home = dict(n3[l3.index("🌱")])["🌱"], dict(n3[l3.index("🏠")])["🏠"]
        meta3 = [list(e.values())[0] for e in dict(n3[0])["📊"]]
        comp3 = mksite._companions_map()
        code3 = {c["k"]: c for c in mksite._jump_codes(comp3)}
        mksite.gen_homepage()
        home3 = (mksite.STAGE / "index.md").read_text()
        entry3 = mksite._entry_url(mksite.STAGE / "recipes", "recipes")
        TH, mksite.TAGS.TAB_HOME = mksite.TAGS.TAB_HOME, {"home": "recipes/index.md", "health": "nope.md"}
        pinned = mksite._companions_map()
        mksite.TAGS.TAB_HOME = TH
    finally:
        kc.TAB_FOLD, kc.TAB_ORDER = {}, []
        (mksite.STAGE / "map.md").unlink(); (mksite.STAGE / "recipes" / "index.md").unlink()
    check("✍️" not in l3 and "recipes" not in l3 and list(garden[-1])[0] == "blog" and list(home[-1])[0] == "recipes"
          and "pr/blog/ref.md" in json.dumps(garden) and "🎓" not in l3,
          f"tab_fold: a project and a plain folder become the last section of the named tab, their own tab is gone · "
          f"unknown folder ignored · folded under a tab that does not exist = off the tabs, pages still built ({l3})")
    check(list(home[-1].values())[0][0] == {"index": "recipes/index.md"},
          "an index.md with no source file (a plugin wrote it) leads its folder; a hand-written one keeps its place after the todo")
    check("pr/blog" in comp3 and code3["pr/blog"]["c"] == "blog" and 'data-code="blog"' in home3 and "learn" not in code3,
          "a folded folder keeps its home tile, jump code and companion keys · folded under no existing tab = gone from all three")
    check(entry3 == "recipes/index.md" and code3["recipes"]["u"] == "recipes/index.html" and code3["home"]["u"] == "home/todo_home.html",
          "a plugin's index.md is where the tile and the jump code land; without one it stays the todo")
    check(pinned["home"].get("home") == "recipes/index.html" and "home" not in pinned.get("health", {}), "tab_home: pinned page per tab, a missing page is ignored")
    ff = TMP / "filters.conf"
    ff.write_text("# note | x | y\n\n2,m | ‼️ 🔥 | committed or on fire\nb | §backlog 🔵\nbroken line\n | 🔥 | no key\nz | | no pattern\n")
    kc.FILTERS_FILE = ff
    fl = mksite._filters()
    kc.FILTERS_FILE = TMP / "gone.conf"
    import contextlib
    import io
    with contextlib.redirect_stderr(io.StringIO()) as er:
        gone = mksite._filters()
    kc.FILTERS_FILE = None
    check(fl == [{"k": ["2", "m"], "p": ["‼️", "🔥"], "s": "", "d": "committed or on fire"},
                 {"k": ["b"], "p": ["🔵"], "s": "backlog", "d": "§backlog 🔵"}] and mksite._filters() == [],
          f"filters: keys, patterns, section and text read; comments and half lines skipped · none configured = none ({fl})")
    check(gone == [] and "gone.conf" in er.getvalue(), "filters: a missing file is named, the build goes on")
    check(kc.inboxes(["scrap.md", "a b/two.md", "../x.md", "/etc/x.md", ".git/x.md", "x.txt", "a,b.md", "scrap.md"]) == ("scrap.md", "a b/two.md")
          and kc.inboxes([]) == kc.inboxes(["../x.md"]) == ("inbox.md",), "inboxes: plain md paths inside root only, no dot folders, never empty")
    check(meta3 == ["map.md", "board.md"], f"tab_order entries ending in .md sort the overview pages, unknown ones ignored ({meta3})")
    check([list(e)[0] for e in mksite.gen_nav()] == labels, "no tab_order / tab_hide -> the default order, unchanged")
    area = dict(nav[labels.index("🏠")])["🏠"]
    check(list(area[0])[0] == "todo_home", "todo file first in an area (becomes the tab landing)")

    mksite.gen_assets()
    adir = mksite.STAGE / "assets"
    conf = (adir / "kb_conf.js").read_text()
    check(conf.startswith("window.KBKIT = ") and json.loads(conf[len("window.KBKIT = "):].rstrip(";\n")) ==
          {"owner": "🙋", "others": ["🤖", "👤"], "url": "http://localhost:8020", "title": "Test Notes", "inboxes": ["inbox"]},
          f"kb_conf.js = window.KBKIT {{owner, others, url, title}} ({conf.strip()})")
    check((adir / "kb.js").is_file() and (adir / "kb_index.js").is_file() and (adir / "kb_text.js").is_file()
          and (mksite.STAGE / "theme" / "tokens.css").is_file(), "kb.js, kb_index.js, kb_text.js, theme copied/generated")
    idx = (adir / "kb_index.js").read_text()
    check("window.KB_IDX=" in idx and "home/todo_home.html" in idx and "window.KB_PARKED=" in idx, "search index + parked + meta keys")
    check("kbserve" not in idx, "no server detail in the generated index")
    check(json.loads(idx.split("window.KB_META=")[1].split(";\n")[0])["pages"] == ["board.html"], "meta pages listed")
    codes = json.loads(idx.split("window.KB_CODES=")[1].split(";\n")[0])
    check({"c": "garden", "k": "pr/garden", "e": "🌱", "u": "pr/garden/todo_garden.html", "l": "balcony garden"} in codes
          and any(c["c"] == "mg" for c in codes), "jump codes per tab + mg for the meta pages")

    mksite.render_config()
    yml = mksite.MKDOCS_YML.read_text()
    check('site_name: "Test Notes"' in yml and 'site_author: "Tester"' in yml, "mkdocs.yml: title + author from config")
    check(f'docs_dir: "{mksite.STAGE}"' in yml and f'site_dir: "{mksite.SITE}"' in yml, "mkdocs.yml: docs_dir / site_dir -> stage / site")
    js = yml.split("extra_javascript:")[1]
    check(js.index("assets/kb_conf.js") < js.index("assets/kb_index.js") < js.index("assets/kb.js"),
          "kb_conf.js listed before kb_index.js and kb.js")
    check("kb_md.py" in yml and yml.count("\nnav:") == 1 and '- "🏠":' in yml, "hook wired + generated nav block")
    check("~/" not in yml and str(SRC) not in yml, "no private text in the rendered config")


# -- hermetic: the mkdocs hook ------------------------------------------------
def test_hook():
    print("\n[mkdocs hook]")
    check(hook.loosen("text\n- a\n- b\n") == "text\n\n- a\n- b\n", "loosen: blank line inserted before a list")
    check(hook.loosen("```\ntext\n- a\n```\n") == "```\ntext\n- a\n```\n", "loosen: fences untouched")
    # a note is text, not a program: raw html in a note must not run on the site's origin (the edit token lives there)
    import re as _re
    df = hook.defang
    for bad, why in (
            ('<img src=x onerror=alert(1)>', "onerror, unquoted"),
            ('<img src="x" onerror="alert(1)">', "onerror, quoted"),
            ("<img src='x' OnError='alert(1)'>", "handler name in any case"),
            ('<img/onerror=alert(1)/src=x>', "`/` as the separator"),
            ('<svg onload=alert(1)><circle r=1 /></svg>', "svg onload"),
            ('<div title=">" onclick="alert(1)">x</div>', "`>` inside a quoted value before the handler"),
            ('<details ontoggle=alert(1) open>x</details>', "ontoggle"),
            ('<a href="javascript:alert(1)">x</a>', "javascript: link"),
            ('<a href="  JaVa\tScRiPt:alert(1)">x</a>', "scheme with case, tab and leading space"),
            ('<a href="java&#115;cript:alert(1)">x</a>', "scheme hidden by an entity"),
            ('<a href="&#x6A;avascript&colon;alert(1)">x</a>', "scheme and colon as entities"),
            ('<iframe src="data:text/html,<script>alert(1)</script>"></iframe>', "data:text/html frame"),
            ('<iframe srcdoc="<script>alert(1)</script>"></iframe>', "srcdoc"),
            ('<form action="javascript:alert(1)"><button formaction=javascript:alert(2)>x</button></form>', "form action and formaction"),
            ('<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>', "svg xlink:href"),
            ('<svg><animate attributeName=href to="javascript:alert(1)" /></svg>', "svg animate to="),
            ('<script>alert(1)</script>', "inline script"),
            ('<SCRIPT SRC="https://evil.example/x.js"></SCRIPT>', "external script, caps"),
            ('<script type="module">import("https://evil.example/x.js")</script>', "module script"),
            ('<script>location.replace("javascript:alert(1)")</script>', "the redirect shape with a script url"),
            ('<script>location.replace("board.html");alert(1)</script>', "the redirect shape plus a second statement"),
            ('<script>location.replace("x"+alert(1))</script>', "the redirect shape with a call inside"),
            ('<script >alert(1)', "unclosed script"),
            ('<base href="https://evil.example/">', "base tag"),
    ):
        out = df(f"<p>keep me</p>{bad}<p>tail</p>")
        live = _re.search(r"<script|\son\w+\s*=|/on\w+\s*=|srcdoc|<base|(?:href|src|action|to)\s*=\s*[\"']?\s*(?:j|&#)|alert\(\d\)[^<]*>", out, _re.I)
        check(not live and "<p>keep me</p>" in out and "<p>tail</p>" in out, f"defang: {why} -> dead, rest of the page kept")
    for good, why in (
            ('<p>plain <a href="x.html#a">link</a> <img src="a.png" alt="on=1"></p>', "plain html"),
            ('<a href="https://x.example/?a=1&amp;b=2" title="turn online=yes onward">x</a>', "`on...=` text inside a quoted title"),
            ('<p>code: <code>&lt;img onerror=alert(1)&gt;</code> · <code>javascript:void(0)</code></p>', "handlers shown as code"),
            ('<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>', "a script in a code block"),
            ('<div class="kb-tl"><script type="application/json" class="kb-tl-data">{"a":"\\u003cb onx=1>"}</script></div>', "a json data block"),
            ('<script>location.replace("http://localhost:8020/board.html#v=wip");</script>', "a plain redirect one-liner"),
            ('<script>location.replace("../x/y.html"+location.hash)</script>', "the alias stub redirect"),
            ('<a href="mailto:a@b.example">m</a> <img src="data:image/png;base64,AAAA">', "mailto and a data image"),
            ('<input type="checkbox" disabled checked> <br/> <hr />', "bare attributes and self-closing tags"),
            ('<details open><summary>s</summary>x</details>', "details open"),
    ):
        check(df(good) == good, f"defang: {why} -> byte-identical")
    check(df(hook.stub_html("a/old.md", "b/new.md")) == hook.stub_html("a/old.md", "b/new.md"), "defang: the real alias stub survives")
    c = hook.callouts("> [!tip]+ Nice\n> body\n")
    check(c.startswith('???+ tip "Nice"') and "    body" in c, "callout -> Material admonition")
    al = {"dup.md": "a.md", "sub/AGENTS.md": "a.md"}
    check(hook.alias_links("[x](dup.md#h) `[y](dup.md)`", "z.md", al) == "[x](a.md#h) `[y](dup.md)`", "alias link -> target, code spans untouched")
    check(hook.alias_links("[x](../dup.md)", "sub/q.md", al) == "[x](../a.md)", "alias link keeps the page-relative path")
    root = "/srv/tree/"
    check(hook.alias_links("[x](/srv/tree/area/n.md)", "sub/q.md", {}, root) == "[x](../area/n.md)"
          and hook.alias_links("[x](/etc/n.md)", "q.md", {}, root) == "[x](/etc/n.md)",
          "absolute link into the tree -> page-relative · other absolute paths untouched")
    check(hook.html_url("a/README.md") == "a/index.html" and hook.html_url("a/b.md") == "a/b.html", "html_url: README/index -> index.html")
    check('location.replace("a.html"' in hook.stub_html("dup.md", "a.md"), "alias stub redirects to the target")
    h = '<h2 id="adr-005-2026-01-20-title-proposed">ADR-005 t</h2><a href="#adr-005-2026-01-20-title-proposed">¶</a>'
    out = hook.stable_records(h)
    check('<h2 id="adr-005">' in out and 'href="#adr-005"' in out and 'id="adr-005-2026-01-20-title-proposed" class="kb-alias"' in out,
          "decision heading -> stable id, old slug kept as alias")
    check('<li id="adr-028">' in hook.stable_records("<li><strong>ADR-028</strong> x</li>"), "decision bullet gets an id")
    h = ('<h3 id="d-012"><span id="d-012-old" class="kb-alias"></span>D-012 @1114 · name = &lt;x&gt; · two parts · Accepted (owner @1120)'
         '<a class="headerlink" href="#d-012">¶</a></h3><h3 id="adr-004">ADR-004 @0102 · Keep it</h3>'
         '<h3 id="d-013"><em>D-013</em> @1115 · x · Accepted</h3><h2 id="plain">plain · Accepted</h2>')
    from types import SimpleNamespace as _NS
    kid, top = _NS(title="ADR-004 @0102 · Keep it", children=[]), _NS(title="D-012 @1114 · one two three four five · Accepted", children=[])
    top.children = [kid]
    out = hook.calm_records(h, [top])
    check('D-012 <small class="kb-dmeta">@1114</small> name = &lt;x&gt; · two parts <small class="kb-dmeta">· Accepted (owner @1120)</small><a class="headerlink"' in out
          and 'ADR-004 <small class="kb-dmeta">@0102</small> Keep it</h3>' in out, "decision heading: date and status small, title full, a ` · ` inside the title stays")
    check('<em>D-013</em> @1115 · x · Accepted</h3><h2 id="plain">plain · Accepted</h2>' in out, "... a heading that is not `D-NNN @MMDD · ` text = untouched")
    check(top.title == "D-012 one two three four…" and kid.title == "ADR-004 Keep it", f"... side navigation: number + 4 words ({top.title})")
    # a link to a file in the tree that the site does not carry = a marked label, not a 404
    with tempfile.TemporaryDirectory() as _t:
        g = Path(_t) / "notes"
        (g / "projects" / "x" / "bin").mkdir(parents=True)
        (g / "projects" / "x" / "bin" / "tool").write_text("#!/bin/sh\n")
        (g / "projects" / "x" / "a b.tsv").write_text("x\n")
        dests = {"projects/x/notes.html", "projects/x/todo.html", "projects/x/pic.png", "projects/y/index.html", "index.html"}
        ol = lambda s, page="projects/x/todo.html": hook.off_links(s, page, dests, str(g))   # noqa: E731
        o = ol('<p><a href="bin/tool">tool</a> · <a class="x" href="a%20b.tsv#r2"><code>scores</code></a> · <a href="bin/">dir</a></p>')
        check(o.count("<a ") == 0 and o.count('<span class="kb-away"') == 3 and ">tool</span>" in o and "<code>scores</code></span>" in o
              and "projects/x/bin/tool" in o and "projects/x/a b.tsv" in o, "file not on the site (also quoted name, anchor, folder) -> label + where it lives")
        keep = ('<a href="notes.html#top">n</a> <a href="pic.png">p</a> <a href="../y/">y</a> <a href="https://x.example/bin/tool">w</a> '
                '<a href="#top">t</a> <a href="mailto:a@b.example">m</a> <a href="/board.html">b</a> <a href="../../../other/x.pdf">out</a>')
        check(ol(keep) == keep, "on-site page, image, folder index, external, anchor, mailto, site-absolute, outside the tree = untouched")
        rot = '<a href="bin/nope.py">gone</a> <a href="nope.md">gone2</a>'
        check(ol(rot) == rot, "a target that exists nowhere stays a link (real rot, the checker reports it)")
        ab = ol(f'<a href="{g}/projects/x/notes.md#top">a</a> <a href="{g}/projects/x/bin/tool">k</a>', "area/deep/page.html")
        check('<a href="../../projects/x/notes.html#top">a</a>' in ab and ab.count("kb-away") == 1, "absolute path into the tree: on the site -> page link, else label")
        # outside the tree: on this machine -> label · a private folder is never looked at · gone -> left alone
        for d, f in (("dots", "hook.py"), ("tax", "2026.md")):
            (Path(_t) / d).mkdir()
            (Path(_t) / d / f).write_text("x\n")
        old_env, looked, real_lexists = dict(os.environ), [], os.path.lexists
        os.environ["ONETHING_PRIVATE_DIRS"] = f"{_t}/tax"
        os.path.lexists = lambda p: (looked.append(str(p)), real_lexists(p))[1]
        try:
            o = ol(f'<a href="../../../dots/hook.py">h</a> <a href="{_t}/dots/hook.py#L3">a</a>')
            check(o.count("<a ") == 0 and o.count("kb-away") == 2 and f"on this machine: {_t}/dots/hook.py" in o,
                  "file outside the tree, relative or absolute -> label + where it lives")
            sec = (f'<a href="{_t}/tax/2026.md">t</a> <a href="../../../tax/2026.md">t</a> <a href="{_t}/tax">d</a> '
                   f'<a href="{Path.home()}/.ssh/config">s</a> <a href="{_t}/dots/../tax/2026.md">w</a>')
            looked.clear()
            check(ol(sec) == sec and not looked, f"private_dirs + ~/.ssh: links left as typed, never checked for existence ({looked})")
            near = f'<a href="{_t}/taxi.md">t</a>'
            check(ol(near) == near and looked, "a name that only starts like a private folder is not private (looked at, gone -> kept)")
        finally:
            os.path.lexists = real_lexists
        rec = '<h2 id="adr-005">t</h2><h2 id="d-007">u</h2>'
        check(ol(rec + '<a href="#adr-005-old-slug">x</a> <a href="#d-007-was-open">y</a>') == rec + '<a href="#adr-005">x</a> <a href="#d-007">y</a>',
              "same-page link to a record's old slug -> its short id")
        same_page = '<h2 id="adr-005">t</h2><span id="adr-005-old"></span><a href="#adr-005-old">x</a> <a href="#adr-009-none">y</a> <a href="#notes-1">z</a>'
        check(ol(same_page) == same_page, "... an anchor that exists, a record that does not, any other anchor = untouched")
        check(hook.off_links('<a href="bin/tool">t</a>', "projects/x/todo.html", dests, "") == '<a href="bin/tool">t</a>', "no root known -> no-op")
        # a folder reorg breaks every inbound link at once: exactly one file of that name on the site -> healed
        names = {"plan.md": ("area/money/plan.html",), "notes.md": ("projects/x/notes.html", "area/notes.html", "area/sub/notes.html"),
                 "log.md": ("projects/y/log.html", "area/log.html")}
        mv = lambda s, page="projects/x/todo.html": hook.off_links(s, page, dests, str(g), names)   # noqa: E731
        o = mv('<a class="k" href="../../area/plan.md#goals">plan</a>')
        check('href="../../area/money/plan.html#goals"' in o and 'data-kb-moved="1"' in o and "moved to area/money/plan.html" in o and 'class="k"' in o,
              f"moved file, one of that name -> link healed, anchor kept, tip says where ({o})")
        o = mv('<a href="../../area/old/notes.md">n</a> <a href="../../other/log.md">l</a>')
        check('href="../../area/old/notes.md"' in o and 'href="../../other/log.md"' in o and "data-kb-moved" not in o,
              "several look-alikes (two under the same top folder, or none there) -> left alone, no guess")
        o = mv('<a href="../../area/gone/log.md">l</a> <a title="mine" href="../../area/plan.md">p</a> <a href="../../area/plan/">d</a>')
        check('href="../../area/log.html"' in o and o.count("title=") == 2 and 'title="mine"' in o and 'href="../../area/plan/"' in o,
              "several, one under the dead target's top folder -> that one · an own title is kept · a folder link is never healed")
        names["run.md"] = ("projects/x/2026/run.html", "projects/y/run.html")
        two = '<a href="run.md">r</a>'
        os.environ.pop("ONETHING_PROJECTS_DIR", None)
        check(mv(two) == two, "look-alikes in two projects, projects_dir unknown -> left alone")
        os.environ["ONETHING_PROJECTS_DIR"] = "projects"
        check('href="2026/run.html"' in mv(two) and hook._home("a/b/c/d.md", "a/b") == "a/b/c" and hook._home("area/x/y.md", "projects") == "area",
              "... projects_dir known: each project is a home of its own -> the one in the same project")
        os.environ.clear(); os.environ.update(old_env)
        check(mv('<a href="bin/tool">t</a>').count("kb-away") == 1 and mv('<a href="nope.md">x</a>') == '<a href="nope.md">x</a>',
              "a file that exists off the site still wins as a label · unknown name stays a link")
    # the label's class must not be a class the stylesheets hide (it once was the find filter's hide class: text gone)
    import re as _re
    lab = hook.off_links('<a href="README.md.x">t</a><a href="tests/">d</a>', "index.html", {"index.html"}, str(REPO))   # tests/ exists, is no page
    cls = (_re.search(r'<span class="([\w-]+)"', lab) or [None, ""])[1]
    ROOT = REPO
    css = "".join(p.read_text(encoding="utf-8") for p in (ROOT / "site" / "assets").glob("*.css"))
    css = _re.sub(r"/\*.*?\*/", "", css, flags=_re.S)
    hid = [sel.strip()[:60] for sel, body in _re.findall(r"([^{}]+)\{([^{}]*)\}", css)
           if _re.search(r"\." + _re.escape(cls) + r"(?![\w-])", sel) and _re.search(r"display\s*:\s*none", body)]
    js = "".join(p.read_text(encoding="utf-8") for p in (ROOT / "site" / "assets").glob("*.js"))
    check(cls == "kb-away" and not hid and f'"{cls}"' not in js and f".{cls}" in css,
          f"label class `{cls}`: styled, hidden by no css rule, toggled by no js ({hid})")
    # a stray `</x` (shell redirect in a code span) must not eat the rest of the page
    kill = ("# t\n\n- a shell `read -t 2 _ </dev/zero` as a \"sleep\" · it's bad\n\n### next head\n\n- kept `</div>` · <details><summary>s</summary>in</details>\n"
            "\n```\ncat </dev/null\n```\n\n    indented </dev/urandom\n\ntail it's here\n")
    sh = hook.shield(kill)
    check(sh.count(hook._LT) == 3 and "</div>" in sh and "</summary>" in sh and "</details>" in sh,
          f"shield: every stray `</x` (code span, fence, indented) marked, real end tags untouched ({sh.count(hook._LT)})")
    same = "a < b · x <- y · `<div` · <!-- c --> · </> · </2"
    check(hook.shield(same) == same and hook.unshield("plain") == "plain", "shield: only `</letter`, everything else byte-identical")
    check(hook.unshield(sh).count("&lt;/dev/") == 3 and hook._LT not in hook.unshield(sh), "unshield: back to &lt;, none left")
    try:
        import markdown as _mdlib
    except ImportError:
        _mdlib = None
        skip("python-markdown not importable here: run with the site venv for the real-renderer check")
    if _mdlib:
        ext = ["toc", "tables", "md_in_html"]
        raw = _mdlib.markdown(kill, extensions=ext)
        fixed = hook.unshield(_mdlib.markdown(hook.shield(kill), extensions=ext))
        check("next head" in fixed and "tail it" in fixed and "&lt;/dev/zero</code>" in fixed and "<summary>s</summary>" in fixed and hook._LT not in fixed,
              "real renderer + shield: the whole page is there, the code shows `</dev/zero`, real html intact")
        if "next head" in raw:
            skip("this python-markdown keeps the page without the shield (fixed upstream?): the shield is harmless")
        else:
            check(True, "... and without the shield the same text loses everything after the code span (the bug is real here)")
    p = '<pre class="mermaid"><code>graph TD\nA--&gt;B</code></pre><script src="../assets/javascripts/bundle.abc.js"></script>'
    mo = hook.mermaid_tag(p, "a/b.html")
    check(mo.index("vendor/mermaid") < mo.index("bundle.") and 'data-src="graph TD\nA--&gt;B"' in mo and "../assets/vendor/" in mo,
          "mermaid page: vendored js before the bundle + source span kept")
    check(hook.mermaid_tag("<p>x</p>", "a.html") == "<p>x</p>", "other pages untouched")


# -- build: real mksite run ------------------------------------------------------
def test_build():
    print("\n[real build]")
    if not os.environ.get("ONETHING_VENV"):
        skip("no mkdocs venv: set ONETHING_TEST_VENV=<venv with mkdocs-material> to run the build checks")
        return
    w("home/broken.md", "# broken\n[gone](nope.md) and [ok](notes_home.md#nothere)\n")
    env = {**os.environ, "NO_COLOR": "1"}
    r = subprocess.run([sys.executable, str(BIN / "mksite")], capture_output=True, text=True, env=env)
    out = r.stdout + r.stderr
    site = mksite.SITE
    check((site / "index.html").is_file(), f"site/index.html built (rc {r.returncode})")
    check(r.returncode == 1, "broken md link -> exit 1 (build itself ok)")
    rep = (mksite.WORK / "broken-links.md")
    check(rep.is_file() and "home/broken.md:2" in rep.read_text() and "nope.md" in rep.read_text(),
          "broken-links.md names file:line")
    page = (site / "home" / "todo_home.html").read_text()
    check(page.index("kb_conf.js") < page.index("kb_index.js") < page.index("kb.js"), "built page loads kb_conf.js before kb.js")
    check((site / "assets" / "kb_conf.js").is_file(), "kb_conf.js shipped in the site")
    check((site / "dup.html").is_file() and "a.html" in (site / "dup.html").read_text(), "alias url -> redirect stub")
    check("secret symptom" not in (site / "index.html").read_text(), "home has no private text")
    check(not any("outside content must never" in p.read_text(errors="replace") for p in site.rglob("*.html")),
          "🔒 outside content absent from the built site")
    check("❄️" in (site / "index.html").read_text(), "parked tab rendered")
    (SRC / "home" / "broken.md").unlink()
    r = subprocess.run([sys.executable, str(BIN / "mksite"), "--quiet", "--no-verify"], capture_output=True, text=True, env=env)
    check(r.returncode == 0, f"--quiet --no-verify rebuild ok (rc {r.returncode})")
    r = subprocess.run([sys.executable, str(BIN / "mksite"), "--edit-token"], capture_output=True, text=True, env=env)
    tok = mksite.TOKEN
    check(r.returncode == 0 and tok.is_file() and oct(tok.stat().st_mode & 0o777) == "0o600"
          and "#kbtoken=" in r.stdout, "--edit-token creates a 0600 token + hand-over link")


def test_venv():
    """A venv whose base python is gone (upgrade / restored home) must be rebuilt, not trusted."""
    print("\n[venv health: broken -> moved aside + rebuilt]")
    tmp = Path(tempfile.mkdtemp(prefix="onething_venv_"))
    try:
        bad = tmp / "venv"; (bad / "bin").mkdir(parents=True)
        (bad / "bin" / "mkdocs").write_text("#!/nowhere/python\n")
        (bad / "bin" / "python").symlink_to(tmp / "gone" / "python3")       # dangling interpreter
        check(not mksite.venv_ok(bad), "dangling interpreter -> not ok (an mkdocs file alone is not enough)")
        good = tmp / "good"; (good / "bin").mkdir(parents=True); (good / "lib" / "mkdocs").mkdir(parents=True)
        (good / "lib" / "mkdocs" / "__init__.py").write_text("")
        (good / "bin" / "mkdocs").write_text("")
        py = good / "bin" / "python"
        py.write_text(f"#!/bin/sh\nPYTHONPATH={good / 'lib'} exec {sys.executable} \"$@\"\n"); py.chmod(0o755)
        check(mksite.venv_ok(good), "interpreter runs + imports mkdocs -> ok")
        calls, real_run, real_venv = [], mksite.subprocess.run, mksite.VENV
        mksite.VENV = bad
        mksite.subprocess.run = lambda cmd, **k: calls.append(cmd) or subprocess.CompletedProcess(cmd, 0)
        try:
            mksite.ensure_venv()
            mksite.subprocess.run = lambda cmd, **k: subprocess.CompletedProcess(cmd, 1)     # no ensurepip (Debian / Ubuntu)
            err, real_err = io.StringIO(), sys.stderr
            sys.stderr = err
            try:
                mksite.ensure_venv(); code = None
            except SystemExit as e:
                code = e.code
            finally:
                sys.stderr = real_err
            check(code == 2 and "apt install python3-venv" in err.getvalue(), "python without venv support -> a hint and exit 2, no traceback")
        finally:
            mksite.subprocess.run, mksite.VENV = real_run, real_venv
        aside = [x for x in tmp.iterdir() if x.name.startswith("venv.broken-")]
        check(len(aside) == 1 and (aside[0] / "bin" / "mkdocs").exists() and not bad.exists(),
              "broken venv moved aside whole, not deleted")
        check(bool(calls) and calls[0][1:] == ["-m", "venv", str(bad)], "rebuilt with `python -m venv`")
        # a healthy venv follows requirements.lock (a security bump in the repo must reach the venv)
        lock = tmp / "requirements.lock"; lock.write_text("pymdown-extensions==11.0.1\n")
        pips, rc = [], [1]
        def fake_run(cmd, **k):
            if "install" in cmd:
                pips.append(cmd)
                return subprocess.CompletedProcess(cmd, rc[0], "", "ERROR: no network\n")
            return real_run(cmd, **k)
        real_req = mksite.REQ
        mksite.VENV, mksite.REQ, mksite.subprocess.run = good, lock, fake_run
        try:
            mksite.ensure_venv()
            check(len(pips) == 1 and not (good / ".lock.sha256").exists(), "pip fails (no network) -> no stamp, the build goes on")
            mksite.ensure_venv()
            check(len(pips) == 2, "... and the next build tries again")
            rc[0] = 0
            mksite.ensure_venv()
            check(len(pips) == 3 and pips[-1][-2:] == ["-r", str(lock)] and (good / ".lock.sha256").read_text().strip() == mksite.lock_sha(),
                  "healthy venv + changed lock -> pip install -r once, stamp = lock hash")
            mksite.ensure_venv()
            check(len(pips) == 3, "same lock -> no pip call")
            lock.write_text("pymdown-extensions==11.0.2\n")
            mksite.ensure_venv()
            check(len(pips) == 4, "next bump -> synced again")
        finally:
            mksite.VENV, mksite.REQ, mksite.subprocess.run = real_venv, real_req, real_run
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_clone():
    """Images reach the stage without their bytes being written again: hardlink, then reflink, then copy."""
    print("\n[image clone: hardlink -> reflink -> copy]")
    tmp = Path(tempfile.mkdtemp(prefix="onething_clone_"))
    real_link = os.link
    try:
        src, dst = tmp / "a.jpg", tmp / "b.jpg"
        src.write_bytes(b"\xff\xd8 v1")
        check(mksite.clone(src, dst) == "link" and dst.stat().st_ino == src.stat().st_ino, "same filesystem -> hardlink (first choice)")

        def exdev(*a, **k):
            raise OSError(18, "Invalid cross-device link")           # root and work on different subvolumes / filesystems
        os.link = exdev
        c = tmp / "c.jpg"
        how = mksite.clone(src, c)
        check(how in ("reflink", "copy") and c.read_bytes() == src.read_bytes() and c.stat().st_mtime_ns == src.stat().st_mtime_ns
              and c.stat().st_ino != src.stat().st_ino, f"hardlink refused -> {how}: same bytes, same mtime, its own inode")
        c.write_bytes(b"changed")
        check(src.read_bytes() == b"\xff\xd8 v1", f"... and writing the staged file never reaches the source ({how} = copy-on-write or a copy)")
        real_link(src, tmp / "old.jpg")                              # dst already is a hardlink of a source file
        (tmp / "new.jpg").write_bytes(b"\xff\xd8 v2")
        mksite.clone(tmp / "new.jpg", tmp / "old.jpg")
        check(src.read_bytes() == b"\xff\xd8 v1" and (tmp / "old.jpg").read_bytes() == b"\xff\xd8 v2",
              "🔒 dst already linked to a source file: unlinked first, the source is never truncated")
        import fcntl

        def no_reflink(*a, **k):
            raise OSError(95, "Operation not supported")
        keep, fcntl.ioctl = fcntl.ioctl, no_reflink
        try:
            d = tmp / "d.jpg"
            check(mksite.clone(src, d) == "copy" and d.read_bytes() == src.read_bytes(),
                  "no hardlink, no reflink (other filesystem) -> plain copy, full bytes (the empty file of the failed try is overwritten)")
        finally:
            fcntl.ioctl = keep
    finally:
        os.link = real_link
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    try:
        test_clone()
        make_fixture()
        test_pure()
        test_venv()
        test_stage_privacy()
        test_home_nav_assets()
        test_hook()
        test_build()
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
    print(f"\n{_passed} pass · {_failed} fail · {_skipped} skip")
    return 1 if _failed else 0


if __name__ == "__main__":
    sys.exit(main())

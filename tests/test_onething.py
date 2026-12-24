#!/usr/bin/env python3
"""onething front door tests — run: python3 tests/test_onething.py
help + version · bare run = help · unknown verb · config prints · init (creates, never overwrites) ·
verbs forward to the bin's own help · the test runner lists files, one line each · demo tree sanity."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
KIT = REPO / "bin" / "onething"
fails = 0


def ck(name, ok):
    global fails
    print(("✔️ " if ok else "❌ ") + name)
    fails += not ok


def run(*a, cwd=None, env=None):
    e = {k: v for k, v in os.environ.items() if not k.startswith(("ONETHING_", "KBKIT_"))}
    e.update(env or {})
    return subprocess.run([sys.executable, str(KIT), *a], capture_output=True, text=True, cwd=cwd, env=e)


r = run()
ck("bare run = help, rc 0", r.returncode == 0 and "usage: onething <verb>" in r.stdout)
r = run("-h")
ck("-h lists the verbs", all(v in r.stdout for v in ("init", "config", "build", "serve", "needs", "today", "next", "tidy", "cal",
                                                    "bl", "dash", "link", "links", "test", "st")))
ck("dropped verbs are gone (cal came back as calsync, 1221)", not any(f"\n    {v} " in r.stdout for v in ("week", "stats", "rag", "hyg")))
r = run("-V")
ck("-V prints the version", r.stdout.startswith("onething "))
r = run("nope")
ck("unknown verb -> rc 2 + help on stderr", r.returncode == 2 and "unknown verb" in r.stderr)
r = run("next", "-h")
ck("`onething next -h` = the pile help", r.returncode == 0 and "How to use" in r.stdout and "-p, --project" in r.stdout)
r = run("bl", "-h")
ck("`onething bl -h` = the bltool help", r.returncode == 0 and "backlog hygiene" in r.stdout)
r = run("tidy", "-h")
ck("`onething tidy -h` = the todo_tidy help", r.returncode == 0 and "todo_tidy" in r.stdout)

with tempfile.TemporaryDirectory() as tmp:
    t = Path(tmp)
    r = run("config", env={"ONETHING_ROOT": str(t / "r"), "ONETHING_WORK": str(t / "w"), "ONETHING_CONFIG": str(t / "none.toml")})
    ck("config prints root + work + owner", r.returncode == 0 and str(t / "r") in r.stdout and str(t / "w") in r.stdout
       and "owner" in r.stdout)
    r = run("plugins", env={"ONETHING_ROOT": str(t / "r"), "ONETHING_WORK": str(t / "w"), "ONETHING_CONFIG": str(t / "none.toml")})
    ck("`onething plugins` with none listed: rc 0 + how to list one (runs although plugins.py has no exec bit)",
       r.returncode == 0 and "no plugins listed" in r.stdout and "plugins = [" in r.stdout)
    r = run("plugins", "-h")
    ck("`onething plugins -h` = the hook contract", r.returncode == 0 and all(h in r.stdout for h in ("def stage(ctx)", "def tabs(ctx)", "def assets(ctx)", "def page(ctx")))
    r = run("config", env={"ONETHING_CONFIG": str(REPO / "demo" / "onething.toml")})
    ck("config on the demo: areas + projects listed", "home" in r.stdout and "garden" in r.stdout and "🙋" in r.stdout)

    dst = t / "notes"
    r = run("init", str(dst))
    ck("init: rc 0, config + index + one todo per area and project",
       r.returncode == 0 and (dst / "onething.toml").is_file() and (dst / "index.md").is_file()
       and (dst / "home" / "todo_home.md").is_file() and (dst / "pr" / "garden" / "adr.md").is_file()
       and "Next steps" in r.stdout)
    ck("init: placeholders are filled", "{{" not in (dst / "home" / "todo_home.md").read_text()
       and "{{" not in (dst / "index.md").read_text())
    mine = dst / "home" / "todo_home.md"
    mine.write_text("# my own todo\n")
    r = run("init", str(dst))
    ck("init again: never overwrites an existing file", mine.read_text() == "# my own todo\n" and "0 created" in r.stdout)
    r = run("next", cwd=dst)
    ck("init'd tree works with the tools (next, rc 0)", r.returncode == 0 and r.stdout.startswith("🗂️ pile"))
    r = run("st", cwd=dst, env={"ONETHING_WORK": str(t / "w2"), "ONETHING_PORT": "59123"})
    ck("st: config + site + server lines", r.returncode == 0 and "site " in r.stdout and "server" in r.stdout
       and "not built" in r.stdout and "down" in r.stdout)

r = run("test", "-h")
ck("test -h explains the runner", r.returncode == 0 and "one line each" in r.stdout)
r = run("test", "test_todo_md")
ck("test runner: one line per file, rc 0 on green", r.returncode == 0 and "✔️ test_todo_md.py" in r.stdout
   and "all pass" in r.stdout)
r = run("test", "no_such_test_name")
ck("test runner: no match -> rc 1", r.returncode == 1)

demo = REPO / "demo"
ck("demo tree: config + every area folder + archive", (demo / "onething.toml").is_file()
   and all((demo / a / f"todo_{a}.md").is_file() for a in ("home", "health", "learn"))
   and all((demo / "pr" / p / f"todo_{p}.md").is_file() for p in ("garden", "blog", "bike"))
   and (demo / "pr" / ".old" / "old-project").is_dir())
r = run("next", env={"ONETHING_CONFIG": str(demo / "onething.toml")})
ck("demo: pile ranks a 🔥 group", r.returncode == 0 and "🗂️ pile" in r.stdout)
r = run("bl", "lint", "-A", env={"ONETHING_CONFIG": str(demo / "onething.toml")})
ck("demo: bltool lint runs on every todo", "home/todo_home.md" in r.stdout and "pr/garden/todo_garden.md" in r.stdout)
ck("demo: archived project is skipped", "old-project" not in r.stdout)

# tui: the browse conf is generated from onething.toml (the TUI itself = browsefiles submodule, tested in its own repo)
r = subprocess.run([sys.executable, "-c",
                    "import sys, importlib.machinery as m; sys.path.insert(0, sys.argv[1]);"
                    "k = m.SourceFileLoader('onething', sys.argv[2]).load_module(); import kitconf;"
                    "print(k.browse_conf(kitconf))", str(REPO / "bin"), str(KIT)],
                   capture_output=True, text=True,
                   env={**{k: v for k, v in os.environ.items() if not k.startswith(("ONETHING_", "KBKIT_"))},
                        "ONETHING_CONFIG": str(demo / "onething.toml")})
bc = r.stdout
ck("tui conf: [all] lists every todo with a zoom target", r.returncode == 0 and "[all]" in bc
   and f"{demo / 'home' / 'todo_home.md'} > home" in bc and f"{demo / 'pr' / 'blog' / 'todo_blog.md'} > blog" in bc)
ck("tui conf: one section per area/project, ^all = zoom out", "[garden]\n^all\n" in bc and bc.count("^all") == 6)
# ── renamed from kbkit: old names still work for one release, with a hint ──
with tempfile.TemporaryDirectory() as td:
    t = Path(td)
    (t / "kbkit.toml").write_text('title = "old cwd"\n')
    r = run("config", cwd=t, env={"XDG_CONFIG_HOME": str(t / "xdg")})
    ck("rename: ./kbkit.toml is still read, with a 'please rename' hint",
       r.returncode == 0 and "kbkit.toml" in r.stdout.split("\n")[0] and "old name still read" in r.stderr and "kbkit.toml" in r.stderr)
    (t / "onething.toml").write_text('title = "new cwd"\n')
    r = run("config", cwd=t, env={"XDG_CONFIG_HOME": str(t / "xdg")})
    ck("rename: onething.toml wins over kbkit.toml, no hint", "onething.toml" in r.stdout.split("\n")[0] and "old name" not in r.stderr)
    (t / "x.toml").write_text('title = "old env"\n')
    (t / "e").mkdir()
    r = run("config", cwd=t / "e", env={"KBKIT_CONFIG": str(t / "x.toml"), "XDG_CONFIG_HOME": str(t / "xdg")})
    ck("rename: $KBKIT_CONFIG still works, hint names the new variable",
       "x.toml" in r.stdout.split("\n")[0] and "$KBKIT_CONFIG -> $ONETHING_CONFIG" in r.stderr)

with tempfile.TemporaryDirectory() as td:
    (Path(td) / "bad.toml").write_text("root = [broken\n")          # a stale old export on the user's box
    r = subprocess.run([sys.executable, str(KIT), "test", "todo_tidy"], capture_output=True, text=True,
                       env={**os.environ, "KBKIT_CONFIG": str(Path(td) / "bad.toml")})
ck("rename: `onething test` drops old KBKIT_* too (a stale export never reaches the tests)",
   r.returncode == 0 and "✔️ test_todo_tidy.py" in r.stdout)
r = run("tui", "-h")
ck("tui -h names the submodule", r.returncode == 0 and "git submodule update --init" in r.stdout)

print(f"\n{'❌ ' + str(fails) + ' fail' if fails else '✔️ all pass'}")
sys.exit(1 if fails else 0)

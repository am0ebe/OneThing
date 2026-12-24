#!/usr/bin/env python3
"""bin/release tests — run: python3 tests/test_release.py
help text · bare run = help · flag lint (every flag is `-w, --word` on one help line) · unknown / missing mode = rc 2 ·
a fake repo: matching versions pass, a drifted version or a dirty tree fails (rc 1, last line names the fix command),
missing outside tools are a visible warning not a pass · the script has no way to push, tag or publish."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
REL = REPO / "bin" / "release"
fails = 0


def ck(name, ok, detail=""):
    global fails
    print(("✔️ " if ok else "❌ ") + name + (f"\n    {detail}" if (detail and not ok) else ""))
    fails += not ok


def run(*a, script=REL, env=None, cwd=None):
    e = {k: v for k, v in os.environ.items() if not k.startswith(("ONETHING_", "KBKIT_"))}
    e.update(env or {})
    return subprocess.run([sys.executable, str(script), *a], capture_output=True, text=True, env=e, cwd=cwd)


# ── help, bare run, flags ────────────────────────────────────────────────────
r = run()
ck("bare run = help, rc 0", r.returncode == 0 and "Usage: bin/release" in r.stdout)
h = run("-h").stdout
ck("--help says why + what + examples", all(w in h for w in ("Why:", "What:", "Examples:")))
ck("-h == --help == bare", h == run("--help").stdout == r.stdout)
ck("-V prints a version", re.fullmatch(r"release \d+\.\d+", run("-V").stdout.strip()) is not None)
ck("--version == -V", run("--version").stdout == run("-V").stdout)

usage = [l for l in h.splitlines() if re.match(r"\s+-[a-zA-Z],", l)]
flags = re.findall(r"(-[a-zA-Z]), (--[a-z][a-z-]+)", " ".join(usage))
ck("flag lint: every flag documented as `-w, --word`", len(flags) >= 7, str(flags))
ck("flag lint: -h and -V exist", ("-h", "--help") in flags and ("-V", "--version") in flags)
src = REL.read_text(encoding="utf-8")
ck("flag lint: every documented flag is handled in the parser",
   all(f'"{s}"' in src and f'"{lg}"' in src for s, lg in flags))
ck("flag lint: no flag without a short form",
   not set(re.findall(r"\s(--[a-z-]+)", " ".join(usage))) - {lg for _, lg in flags})

r = run("--list")
ck("--list names every step and marks the CI ones", r.returncode == 0 and "wheel  (in --ci)" in r.stdout and "web" in r.stdout)
r = run("--bogus")
ck("unknown flag -> rc 2", r.returncode == 2 and "unknown argument" in r.stderr)
r = run("-s", "version")
ck("no --dry-run -> rc 2, nothing runs (a real release is not scripted)", r.returncode == 2 and "only --dry-run" in r.stderr)
r = run("-n", "-s", "nope")
ck("unknown step -> rc 2", r.returncode == 2 and "unknown step" in r.stderr)
r = run("-n", "-s")
ck("--steps without a list -> rc 2", r.returncode == 2)
ck("script cannot push, tag or publish: no such git/gh/uv call in any sh([...]) line",
   not re.search(r"sh\(\[[^\]]*(push|publish|\"tag\", \"(?!--list)|\"create\"|\"release\"|\"upload\"|\"commit\")", src))

# ── a fake repo: the script finds its repo from its own path ──────────────────
td = Path(tempfile.mkdtemp(prefix="release-test."))
try:
    fake = td / "repo"
    (fake / "bin").mkdir(parents=True)
    shutil.copy(REL, fake / "bin" / "release")
    (fake / "bin" / "onething").write_text(
        '#!/usr/bin/env python3\nVERSION = "1.2.3"\nimport sys\nprint("fakekit 1.2.3") if sys.argv[1:] == ["-V"] else None\n')
    (fake / "pyproject.toml").write_text('[project]\nname = "fakekit"\nversion = "1.2.3"\n')
    (fake / "README.md").write_text("# fakekit\n\nInstall fakekit 1.2.3 and go.\n")
    (fake / "CHANGELOG.md").write_text("# Changelog\n\n## 1.2.3 — unreleased\n\n- first thing\n- second thing\n")
    script = fake / "bin" / "release"
    g = lambda *a: subprocess.run(["git", "-C", str(fake), "-c", "user.name=t", "-c", "user.email=t@localhost", *a],
                                  capture_output=True, text=True)
    g("init", "-q")
    g("add", "-A")
    g("commit", "-qm", "init")

    r = run("-n", "-s", "tree,version,plan", script=script)
    ck("fake repo, all consistent: rc 0 and a ✔ table", r.returncode == 0 and "✔ ready" in r.stdout and "✘" not in r.stdout, r.stdout[-400:])
    ck("plan prints the tag, the push and the notes, and does not run them",
       "git tag -a v1.2.3" in r.stdout and "| - first thing" in r.stdout and not g("tag", "--list").stdout.strip())
    ck("table has one line per step", all(re.search(rf"(?m)^{s}\s+✔", r.stdout) for s in ("tree", "version", "plan")))
    ck("steps announce themselves with ▶", all(f"▶ {s}" in r.stdout for s in ("tree", "version", "plan")))

    # mutant 1: version drift (pyproject says 1.2.4, everything else 1.2.3)
    (fake / "pyproject.toml").write_text('[project]\nname = "fakekit"\nversion = "1.2.4"\n')
    r = run("-n", "-s", "version,plan", script=script)
    ck("mutant: version drift -> rc 1", r.returncode == 1, r.stdout[-300:])
    last = r.stdout.strip().splitlines()[-1]
    ck("mutant: last line is ✘ and names the fix command", last.startswith("✘") and "bin/release --dry-run --steps version" in last, last)
    ck("mutant: a failed step does not stop the next one (plan still ran)", "▶ plan" in r.stdout and re.search(r"(?m)^plan\s", r.stdout))
    (fake / "pyproject.toml").write_text('[project]\nname = "fakekit"\nversion = "1.2.3"\n')

    # mutant 2: README names an old version, CHANGELOG top is another one
    (fake / "README.md").write_text("# fakekit\n\nInstall fakekit 1.2.0 and go.\n")
    r = run("-n", "-s", "version", script=script)
    ck("mutant: stale README version -> rc 1", r.returncode == 1 and "README names version(s) 1.2.0" in r.stdout, r.stdout[-300:])
    (fake / "README.md").write_text("# fakekit\n\nInstall fakekit 1.2.3 and go.\n")
    (fake / "CHANGELOG.md").write_text("# Changelog\n\n## 1.2.2\n\n- old\n")
    r = run("-n", "-s", "version", script=script)
    ck("mutant: CHANGELOG top entry behind -> rc 1", r.returncode == 1 and "CHANGELOG top entry 1.2.2" in r.stdout)
    (fake / "CHANGELOG.md").unlink()
    r = run("-n", "-s", "version", script=script)
    ck("mutant: no CHANGELOG -> rc 1", r.returncode == 1 and "CHANGELOG.md missing" in r.stdout)
    (fake / "CHANGELOG.md").write_text("# Changelog\n\n## 1.2.3\n\n- ok\n")

    # mutant 3: dirty tree
    g("add", "-A")
    g("commit", "-qm", "all in")
    (fake / "stray.txt").write_text("x")
    r = run("-n", "-s", "tree", script=script)
    ck("mutant: dirty tree -> rc 1", r.returncode == 1 and "uncommitted" in r.stdout and "stray.txt" in r.stdout, r.stdout[-300:])
    (fake / "stray.txt").unlink()
    r = run("-n", "-s", "tree", script=script)
    ck("clean again -> rc 0", r.returncode == 0)

    # outside tools missing = a visible warning, never a silent pass (and not a failure)
    r = run("-n", "-s", "leak,web", script=script, env={"ONETHING_LEAKCK": "", "ONETHING_WEB": ""})
    ck("leak + web without their env vars: ⚠️ rows, rc 0",
       r.returncode == 0 and r.stdout.count("⚠️") >= 2 and "ONETHING_LEAKCK" in r.stdout and "ONETHING_WEB" in r.stdout, r.stdout[-400:])
    # a leak gate that fails -> rc 1
    gate = td / "gate"
    gate.write_text("#!/bin/sh\necho 'hard    3 hits'\nexit 1\n")
    gate.chmod(0o755)
    r = run("-n", "-s", "leak", script=script, env={"ONETHING_LEAKCK": str(gate)})
    ck("mutant: leak gate with hits -> rc 1", r.returncode == 1 and "✘" in r.stdout)
    gate.write_text("#!/bin/sh\necho '✔️ 0 leaks'\nexit 0\n")
    r = run("-n", "-s", "leak", script=script, env={"ONETHING_LEAKCK": str(gate)})
    ck("leak gate with 0 hits -> rc 0", r.returncode == 0 and "0 leaks" in r.stdout)

    # tests step: a failing suite is rc 1, skipped js tests are ⚠️ (✘ under --ci)
    (fake / "tests").mkdir()
    (fake / "bin" / "onething").write_text(
        '#!/usr/bin/env python3\nimport sys\nVERSION = "1.2.3"\n'
        'a = sys.argv[1:]\nif a == ["-V"]: print("fakekit 1.2.3")\n'
        'elif a == ["test"]: print("✔️ test_a.py\\n❌ test_b.py (rc 1) boom\\n\\n❌ 1 failed"); sys.exit(1)\n')
    r = run("-n", "-s", "tests", script=script)
    ck("mutant: a failing test file -> rc 1 and the file is named", r.returncode == 1 and "test_b.py" in r.stdout, r.stdout[-300:])
    (fake / "bin" / "onething").write_text(
        '#!/usr/bin/env python3\nimport sys\nVERSION = "1.2.3"\n'
        'a = sys.argv[1:]\nif a == ["-V"]: print("fakekit 1.2.3")\n'
        'elif a == ["test"]: print("✔️ test_a.py\\n⚠️ test_x.mjs skipped (node or jsdom missing)\\n\\n✔️ all pass")\n')
    r = run("-n", "-s", "tests", script=script)
    ck("skipped js test: ⚠️ and rc 0 locally", r.returncode == 0 and "⚠️" in r.stdout and "test_x.mjs" in r.stdout)
    r = run("--ci", "-s", "tests", script=script)
    ck("skipped js test under --ci: ✘ rc 1 (CI must install jsdom)", r.returncode == 1)
    (fake / "bin" / "onething").write_text(
        '#!/usr/bin/env python3\nimport sys\nVERSION = "1.2.3"\n'
        'a = sys.argv[1:]\nif a == ["-V"]: print("fakekit 1.2.3")\n'
        'elif a == ["test"]: print("✔️ test_a.py\\n✔️ test_mksite.py · real-build checks not run (no MkDocs venv)\\n\\n✔️ all pass")\n')
    r = run("-n", "-s", "tests", script=script)
    ck("green file without its real-build checks: ⚠️ naming the file, rc 0 locally (a pass that proves less is not a ✔)",
       r.returncode == 0 and re.search(r"(?m)^tests\s+⚠️", r.stdout) is not None and "test_mksite.py ran without the real-build checks" in r.stdout,
       r.stdout[-300:])
    r = run("--ci", "-s", "tests", script=script)
    ck("... under --ci: ✘ rc 1 (CI must bring a MkDocs venv)", r.returncode == 1 and "ONETHING_VENV" in r.stdout)
    (fake / "bin" / "onething").write_text(
        '#!/usr/bin/env python3\nimport sys\nVERSION = "1.2.3"\n'
        'a = sys.argv[1:]\nif a == ["-V"]: print("fakekit 1.2.3")\n'
        'elif a == ["test"]: print("✔️ test_a.py\\n✔️ test_mksite.py\\n\\n✔️ all pass")\n')
    r = run("--ci", "-s", "tests", script=script)
    ck("all files with their build checks: ✔ row says so", r.returncode == 0 and "2 test files passed (real-build checks included)" in r.stdout)
finally:
    shutil.rmtree(td, ignore_errors=True)

print(f"\n{'❌ ' + str(fails) + ' fail' if fails else '✔️ all pass'}")
sys.exit(1 if fails else 0)

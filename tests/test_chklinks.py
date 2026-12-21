#!/usr/bin/env python3
"""chklinks tests - run: python3 tests/test_chklinks.py
  fake tree in a tmp dir + tmp onething.toml -> real cli (--json, --fix): broken found ·
  code spans + fences are not links · archive dir + dot-dirs skipped · moved file
  auto-fixed · fix leaves code spans alone"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

BIN = Path(__file__).resolve().parent.parent / "bin"
PASS = FAIL = 0


def check(cond, msg):
    global PASS, FAIL
    if cond:
        PASS += 1; print(f"  ✔ {msg}")
    else:
        FAIL += 1; print(f"  ✗ FAIL {msg}")


def run(env, root, *args):
    return subprocess.run([sys.executable, str(BIN / "chklinks.py"), *args, str(root)],
                          capture_output=True, text=True, env=env)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        root = tmp / "notes"
        cfg = tmp / "onething.toml"
        cfg.write_text(f'root = "{root}"\nwork = "{tmp / "work"}"\narchive_dir = "projects/old"\n'
                       '[areas]\nhome = { emoji = "🏠" }\n')
        env = {**os.environ, "ONETHING_CONFIG": str(cfg)}
        files = {
            "a.md": ("# a\n[ok](b.md) · [gone](nope.md)\n"
                     "- fmt: `[name](some link)` · ``[x](y z)`` inline code\n"
                     "```\n[fenced](not/a/link.md)\n```\n"
                     "a lone ` backtick\n\n[after](also_gone.md) `\n"),
            "b.md": "# b\n[moved](old/c.md)\n",
            "sub/c.md": "# c\n",
            "projects/old/dead/README.md": "[dead](../adr.md)\n",           # archive dir
            "node_modules/pkg/README.md": "[dead](../x.md)\n",              # junk dir
            ".hidden/n.md": "[dead](../x.md)\n",                            # dot-dir
        }
        for rel, txt in files.items():
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            (root / rel).write_text(txt)

        r = run(env, root, "--json")
        rep = json.loads(r.stdout or "{}")
        raws = {src: [raw for raw, _ in v] for src, v in rep.items()}
        check(r.returncode == 1, "broken -> exit 1")
        check("nope.md" in raws.get("a.md", []), "real broken link reported")
        check("also_gone.md" in raws.get("a.md", []), "lone backtick does not mask past a blank line")
        check(not any("some link" in x or "y z" in x or "not/a/link" in x for x in raws.get("a.md", [])),
              "inline code + fenced block are not links")
        check(not any("old/dead" in s or "node_modules" in s or ".hidden" in s for s in rep),
              "archive dir, junk dir and dot-dir skipped")
        check(raws.get("b.md") == ["old/c.md"], "moved file seen as broken")

        r = run(env, root, "--fix")
        check("sub/c.md" in (root / "b.md").read_text(), "--fix rewrites the moved link")
        check("`[name](some link)`" in (root / "a.md").read_text(), "--fix leaves code spans alone")

        r = subprocess.run([sys.executable, str(BIN / "chklinks.py")], capture_output=True, text=True,
                           env={**env, "ONETHING_ROOT": str(root)})
        check("scanned" in r.stdout, "no arg -> scans the configured root")

    print(f"\n{PASS} pass · {FAIL} fail")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())

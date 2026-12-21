"""onething_cli — the `onething` command of an installed kit (`uv tool install`, `pipx install`, `pip install`).

The kit's tools are plain scripts in bin/; the wheel ships them as package data under kit/.
main() makes sure they are executable (some installers drop the bit), then execs bin/onething
with the interpreter of this environment. From a git clone you don't need this: run bin/onething.
"""
import os
import stat
import sys
from pathlib import Path

KIT = Path(__file__).resolve().parent / "kit"


def _ensure_exec(bin_dir: Path) -> None:
    for p in bin_dir.iterdir():
        if not p.is_file() or p.suffix in (".pyc",):
            continue
        try:
            if p.read_bytes()[:2] != b"#!":
                continue
            mode = p.stat().st_mode
            if not mode & stat.S_IXUSR:
                p.chmod(mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        except OSError:
            pass


def main() -> None:
    front = KIT / "bin" / "onething"
    if not front.is_file():
        sys.exit(f"onething: kit files missing at {KIT} (broken install?)")
    _ensure_exec(KIT / "bin")
    if Path(sys.argv[0]).name.startswith("kbkit"):
        print("kbkit is now onething: same tool, new name. `kbkit` keeps working for one release.", file=sys.stderr)
    os.execv(sys.executable, [sys.executable, str(front), *sys.argv[1:]])

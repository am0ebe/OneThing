#!/usr/bin/env python3
"""todo_md tests — run: python3 tests/test_todo_md.py
the one todo parser: sections · spans · blocks · find · struck · a blank or text line ends an item"""
import os
import sys
import tempfile
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="todo_md-test-"))
(TMP / "onething.toml").write_text('owner = "🙋"\nothers = ["🤖", "👤"]\n[areas]\nhome = "🏠"\n')
os.environ.update(ONETHING_CONFIG=str(TMP / "onething.toml"), ONETHING_ROOT=str(TMP), ONETHING_WORK=str(TMP / "work"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "bin"))
import todo_md as T  # noqa: E402

fails = []


def ck(name, ok):
    print(("✔️ " if ok else "❌ ") + name)
    if not ok:
        fails.append(name)


MD = """# todo
- before any section
## ⏳ doing
- a
  - a1
    - a2
- ~~struck~~
  - struck sub
### sub head
- b
## 👀 eval
- c
    - [ ] 🙋 look

  - after blank = not c's
- d
plain text
  - after text = not d's
## ✔️
- done""".split("\n")

S = T.sections(MD)
ck("sections: pre-part + 3 `## ` · moji = 1st word · ends chain", [m for m, _, _ in S] == [None, "⏳", "👀", "✔️"]
   and S[0][1] == -1 and S[-1][2] == len(MD) and all(S[k][2] == S[k + 1][1] for k in range(len(S) - 1)))
B = list(T.blocks(MD))
ck("blocks: struck skipped · `###` keeps the section", [(m, t) for m, t, _ in B] ==
   [(None, "before any section"), ("⏳", "a"), ("⏳", "b"), ("👀", "c"), ("👀", "d"), ("✔️", "done")])
ck("blocks: subs stripped, nested kept as lines", B[1][2] == ["- a1", "- a2"])
ck("blank line ends an item (write-path rule)", B[3][2] == ["- [ ] 🙋 look"])
ck("unindented text ends an item", B[4][2] == [])
a, b = T.find(MD, "👀")
ck("find: header idx + end · prefix match (✔ finds ✔️)", MD[a] == "## 👀 eval" and MD[b].startswith("## ✔") and T.find(MD, "✔") is not None)
ck("find: missing -> None", T.find(MD, "🔵") is None)
sp = T.spans(MD, a, b)
ck("spans: (i, j) = item line + subs · struck item still a span (writers keep it)",
   [MD[i] for i, _ in sp] == ["- c", "- d"] and len(T.spans(MD, *T.find(MD, "⏳"))) == 3)
ck("spans: default = whole file", len(T.spans(MD)) == 7)

FN = ["## ⏳", "- real", "```", "## 🔵 not a section", "- not an item", "```", "- real 2"]
ck("fence: `## ` + `- ` inside ``` = code", [m for m, _, _ in T.sections(FN)] == [None, "⏳"]
   and [t for _, t, _ in T.blocks(FN)] == ["real", "real 2"])

import tags  # noqa: E402
ck("OPEN = tags.TODO_SECTIONS minus milestones, done, ideas + TODO_RETIRED (1 list)",
   set(T.OPEN) == (set(tags.TODO_SECTIONS) - {"🏔️", "✔️", tags.IDEA_SECTION}) | set(tags.TODO_RETIRED)
   and not set(T.OPEN) & set(T.DONE))
ck("lead + owner: moji run before the 1st word · owner moji anywhere in it", T.lead("🙋🧪 ‼️ test it") == "🙋🧪 ‼️ "
   and T.owner_is_me("🤖🙋 run x") and not T.owner_is_me("🤖 see 🙋 later") and tags.OWNER == "🙋")
subs = ["- [x] 🤖 tests", "    - [ ] 🙋 look", "plain"]
ck("boxes: stripped or raw · who = lead moji", T.boxes(subs) == [(False, "🤖"), (True, "🙋")])
ck("ticked: all [x] + at least 1 box · 0 boxes = not done", T.ticked(["- [x] 🤖 a", "  - [X] b"]) == (True, 2)
   and T.ticked(subs) == (False, 2) and T.ticked(["text"]) == (False, 0))

print(f"\n{'✔️ all' if not fails else f'❌ {len(fails)} failed'}")
sys.exit(1 if fails else 0)

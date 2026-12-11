# adr — {{label}}

_The code says **what**, this file says **why**. If code and a decision disagree, that is a bug in one of them: flag it, do not silently fix either side. Format rules: `docs/md-spec.md` section 2._

## 🎯 Intent
- Who it is for, what problem it solves, what "good" looks like. One to three lines.

## 📐 Requirements and limits
- Must, must not, limits (money, privacy, hardware, time).

## 🧩 Architecture (current state)
- Components, data flow, interfaces, where state lives. A mermaid diagram is fine.

## 🧾 Decisions

_Newest on top. Append only: never delete, supersede instead._

### D-002 @MMDD · 🏛️ Outcome: what is now true · Accepted (owner @MMDD)
- **Y:** One or two sentences: why this is the right call.
- **Ctx:** What forced the choice.
- **Alt:** What else was on the table, and why not.
- **Effects:** What this makes easy, and what it makes hard.
- **Lock-in:** Why it is hard to undo (data, users or other decisions depend on it).
- **Ck:** `TestName` · `path/to/file` · `command`

### D-001 @MMDD · Outcome: what is now true · 💬 Proposed
- **Y:** One or two sentences, only for the recommended option.
- **Options:**
    - A: the recommended option (rec)
    - B: the other option
- **Scope:** _(optional)_ Where it applies, and where it does not.
- **Cost:** _(optional)_ What you give up or pay (size, speed, money, a lost option).
- **Prev:** _(optional)_ The decision this one supersedes: D-000.
- **Ck:** _(optional)_ Test, file or command that proves the code still fits.

### Rules
- **Title = outcome**, not topic. Good: "Tap turns the page; double-tap opens the menu". Bad: "Gestures swapped".
  - No ` · ` inside the title or the status: the tools split the heading on it.
- **Status is written out, never inferred:**
  - `Proposed` waits for the owner. Put the choices in an **Options:** field, one sub-bullet each, the recommendation marked `(rec)`. Mark it `💬 Proposed` so it is easy to find, and add a `💬` todo item so it reaches the `needs` inbox.
  - `Accepted (who @MMDD)`: who accepted, and when.
  - `Superseded by D-NNN`: keep the entry, change only the status.
  - A split or partial status joins with `;`, for example `Accepted (owner @1120); hold part superseded by D-005`. Never ` · ` inside a status.
- **Y** is required. Everything else only when it helps a reader who comes back cold.
- **Field order:** Y, Options (Proposed only), Ctx, Scope, Cost, Alt, Effects, Lock-in, Prev, Ck.
- **Link to a decision as `adr.md#d-002`**: it survives title and status changes. A long `#d-002-old-title` anchor breaks on every rename.
- **Date** `@MMDD` is required.
- **Link, do not copy.** Name the test, file or command. Implementation details live in code and git.
- **🏛️ tier** = foundational and hard to reverse (data format, security boundary, public interface, main stack). Only those need Ctx, Alt, Effects and Lock-in. Expect a few per project, not dozens.

## ❓ Open questions
- Unknowns worth naming. The next thing to decide.

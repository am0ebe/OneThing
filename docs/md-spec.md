# How to write your markdown

_onething format spec, v0.1. For someone who has never seen this toolkit. Every rule below is something a tool in `bin/` actually reads; anything not listed here is free prose and the tools ignore it._

## Top

- **What:** the conventions the tools rely on when they read your `.md` files: the site builder (`onething build`), the board and map, `pile`, `needs`, `bltool`, `todo_tidy`, `chklinks`.
- **Why:** plain markdown stays readable in any editor and on a phone. The tools need only a few conventions to turn it into a board, a ranked "what next" list and a map.
- **The six rules that matter most:**
  1. One folder per area or project, with one `todo_<code>.md` in each (section 1).
  2. In a todo file, the `##` section an item sits in **is** its status (section 3).
  3. An item is a top-level `- ` line plus the indented lines right under it (section 3).
  4. Tags go on the item line: `⏰ @MMDD`, `⏱N`, `🔓N`, a leading `⭐` (section 4).
  5. Link with relative paths: `[text](other.md#heading)` (section 5).
  6. Frontmatter is optional and not read by any tool (section 7).

The `demo/` folder is a complete small tree that follows every rule here. Run `ONETHING_CONFIG=demo/onething.toml bin/onething next` to see the tools on it.

---

## 1. Folders and file names

The layout follows **PARA** (Projects, Areas, Resources, Archive). Nothing breaks if you skip a part.

| PARA | folder | has an end? | example (from the demo) |
|---|---|---|---|
| **A**rea | `<code>/` at the root, a short code | no | `home/`, `health/`, `learn/` |
| **P**roject | `pr/<name>/` | yes | `pr/garden/`, `pr/blog/` |
| **R**esource | any sub-folder or page inside an area | no | `learn/spanish.md` |
| **A**rchive | `pr/.old/<name>/` (cold, off the site) or `parked = true` in the config (shown on one tab) | | `pr/.old/old-project/` |
| inbox | `inbox.md` at the root | | raw notes, filed later · the 🖊️ capture box appends here |

Areas and projects are declared in `onething.toml` (`[areas]`, `[projects]`). The folder name is the code. The order in the config is the tab order. `projects_dir` (default `pr`) and `archive_dir` (default `pr/.old`) are configurable.

**File names the tools look for** (first match wins, `<code>` = the folder's name):

| role | names tried, in order | used by |
|---|---|---|
| todo board | `todo_<code>.md` | board, map, pile, needs, bltool, todo_tidy |
| notes | `notes_<code>.md` · `notes.md` · `<code>.md` | landing page of the folder |
| project entry | `ref.md` · `README.md` | project page |
| resources | `res.md` · `res/res.md` | resource tab |
| landing page | `index.md` · `README.md` · notes · `AGENTS.md` · todo | what a click on the folder opens |
| decisions | `adr.md` | the decision log (section 2) |

- **Todo files are found by the pattern `todo_*.md`** anywhere under the root (dot-folders such as `pr/.old/` are skipped). A plain `todo.md` is not scanned by the board tools: name it `todo_<code>.md`.
- A todo file holds **todos only**. Content goes in a notes or concept file.
- The site tree shows **file names**, not the H1, so name files for scanning (`lesson_ports.md`, not `notes3.md`).
- Start a new small file for a new cluster of notes rather than growing one dense file for ever.
- The site builder **never follows symlinks**, and copies only `.md` files and images. A private folder linked into the tree cannot leak.
- Raw `.html` is published only from folders listed in `html_publish` in the config. It is opt-in, never wholesale.

## 2. Headings

- **One `# H1`** per file is its title. Emoji in headings are fine.
- `##` = sections, `###` = sub-sections. In a todo file only `##` changes the status (section 3); a `###` stays inside its section.
- **Anchors** are GitHub-style: lower case, spaces become `-`, punctuation is dropped (`## Links / anchors` becomes `#links--anchors`). The same anchor works on the site, on a Git host and in `onething link`.
- `onething link <file> "<heading>"` matches a heading fuzzily (exact, then starts-with, then contains) and prints the URL, so you never type slugs by hand.
- **Dated log headings** are a convention: `## <title> · MMDD` (for example `## week 49 · 1204`). One heading is one entry. No tool parses them.

### Decision log (`adr.md`), newest on top

```md
### D-002 @1203 · Collect rain water in a barrel · 💬 Proposed
- **Y:** why this is the right call, one or two sentences.
- **Options:** (only while Proposed)
    - A: a 60 litre barrel (rec)
    - B: self-watering pots
- **Ctx:** what forced the choice.
- **Alt:** what else was considered, and why not.
- **Ck:** the test, file or command that shows the code still fits.

### D-001 @1125 · Grow in boxes, not raised beds · Accepted (owner @1125)
- **Y:** ...
```

- Heading form: `### D-NNN @MMDD · <outcome: what is now true> · <status>`.
- **Title = outcome**, not topic. "Tap turns the page" beats "Gestures changed".
- **Status is written out:** `Proposed` · `Accepted (who @MMDD)` · `Superseded by D-NNN`. Never delete a decision: supersede it.
- Do not use ` · ` inside the title or the status. The tools split the heading on it.
- **Mark open decisions with `💬` and `Proposed`** : the `needs` inbox and the map list every open decision in any `adr.md` as a `💬` question. Two forms are read: the heading `### D-NNN · title · 💬 Proposed` (or `💬 Open`) and the bullet `- **D-NNN** 💬 · title`.
- Link to a decision as `adr.md#d-002`. The site gives every decision heading (and the bullet form `- **D-028** ...`) a stable id from its number, which survives title and status changes.
- Fields: Y is required, the rest only when they help a reader who comes back cold. Template: `templates/adr.md`.

## 3. Todo files

### Sections are status, in this order

```md
# todo — <area>
## 🏔️ milestones      always present, may be empty · one line per finite goal
## ⏳ doing            keep it short: three at most
## 👀 review           built, waiting for a check · at most five per area
## 📆 calendar         items tied to a date
## 🔵 backlog          the top is committed · new items land here
## 🔍 anything         your own sections (see below)
## ✔️ done             never deleted
## 💭 someday          optional, last · ideas without a status
```

- The **first word of the heading (its moji)** is what the parser reads: `## ⏳ doing` and `## ⏳` are the same.
- Moving an item = changing its status. There is nothing else to edit.
- **Open work** is the sections ⏳ 👀 📆 🔵. `pile`, `needs`, the board and the map read only those. ✔️ is done, 💭 is never counted as open, 🏔️ is shown separately.
- **Your own sections** (any other first word, such as `## 🔍 research`) are allowed but are plain notes to the tools: their items are not on any list.
- **Retired names** are still read: `## ‼️` counts as 🔵 with ‼️, `## ▶` counts as ⏳. Do not write new ones.
- **Done spellings** read as done: `✔️` `✔` `✅`.

### What counts as an item

```md
- 🤖 ⭐ build the export ⏱30 🔓2       <- item line: a top-level "- "
    - needs the new parser              <- belongs to it (indented, no blank line)
    - [ ] 🤖 tests green                <- a check box (review column)
- ~~dropped idea~~                      <- struck = dropped, readers skip it
```

- An item is a top-level `- ` line plus the indented, non-blank lines right under it. A blank line or an unindented line ends it.
- A `#` line ends the item above it.
- Inside a fenced code block (three backticks) nothing is a section or an item.
- Only `- ` bullets count (not `*` or `+`).
- **Lead run:** the emoji before the first word. It holds the owner and modifiers (section 4). Markup such as `**bold**` or a backtick ends the lead run.

### Limits: finish before you start

| what | limit | enforced by |
|---|---|---|
| `⏳` doing per file | 3 | convention only |
| `👀` review per area | 5 | `todo_tidy` warns, board marks the area |
| `🏔️` milestones per area | 3 | the dash marks the area |
| `‼️` per file | 5 | convention only |

The point of a limit is a pull system: finish one thing before starting the next.

### The 👀 review column (built is not done)

```md
## 👀
- 📦 export to csv
    - [ ] 🤖 `pytest tests/test_export.py` is green
    - [ ] 🙋 open the file in a spreadsheet, the columns read right
```

- Each box is `    - [ ] <who> <one-line recipe>` (indented under the item).
- `🤖` box = mechanical, ticked by an agent or a script. `🙋` (the owner) box = judgment only, ticked by you.
- The item **waits for the owner** (it shows in `needs` as an "accept" row, and `pile` ranks it) while at least one box with the owner moji is open, or while it has no boxes at all.
- When every box is `[x]`, `todo_tidy --apply` moves the item to `## ✔️` and stamps it with `@MMDD`.
- Done means done: tested, committed, and tried by a human if a human sees it.

### Milestones and ideas

- A finite goal inside an area is a `🏔️` line plus its sub-tasks and a `done = ...` condition. It gets its own `pr/<name>/` folder only if it is bigger than about a week.
- A small idea goes in `## 💭` at the bottom, one line, no status. A big idea gets its own file.

### Habits

```md
## ⏳
- 🔁 **train** · 3 w⁻¹ — strength A/B
```

A line that starts with `🔁` in `## ⏳` is an ongoing habit. It never finishes, and `pile`, `needs`, the board and the map skip it. Write the goal and any detail after it in free text.

## 4. Tags on the item line

Tags are read **only from the item line** (and, for deadlines, its open sub-lines). A missing tag means "unranked", never a guess.

### Owner: the first emoji on the line

The owner moji are set in `onething.toml` (`owner`, `others`). Defaults:

| moji | who |
|---|---|
| `🙋` | the owner: you. Only you can move this. |
| `🤖` | an agent (or a script) can do it, any time |
| `👤` | another named person |

- In an **area**, an item not led by an agent or another person is yours for `pile` when it is in ⏳ or 📆, is marked ‼️, has a deadline or has a star (plain backlog items are not). In a **project**, only items led by the owner moji (or waiting for a verdict) are yours; everything else is the project's.
- A second moji after the owner marks the kind of work: `🧪` hands-on at a device, `🧠` needs a planning session first.
- Only boards with more than one actor need owners. Do not tag every line in a solo area.

### Modifiers (optional, for exceptions)

| tag | means | read by |
|---|---|---|
| `‼️` | stronger than ❗: the strongest priority marker, never "soon" | board (shown under the review column) |
| `⭐` (in the lead run) | long-term value, not urgent | `pile` (+3 value), `bltool` (+3) |
| `⏰ @MMDD` | real external deadline; within 7 days it goes to the 🔥 group | `pile`, board |
| `🔥` | ⭐ and ⏰ in one: do it now | `pile` |
| `⏱N` | costs you N minutes (`⏱10`, `⏱2h`). Prose like `10 min` is the fallback | `pile` ranks by value per minute |
| `🔓N` | unblocks N agent items | `pile`, `bltool` (value +N) |
| `📈` | adds impact, a smaller ⭐ | `bltool` (+2) |
| `🤏` `🟡` `🛑` | size: under 30 min · about one session · more than one session (split it) | `bltool` |
| `🧠` | vague, needs a planning session first | `needs` ("plan" row) |
| `🧪` | hands-on test at a device (not when an agent or person leads) | `needs` ("device test" row) |
| `💬` | a question waiting on a person | `needs` ("question" row) |

The `needs` inbox has four kinds: **accept** (a review-column item waiting for your verdict), **question** (`💬` in the lead run), **device test** (`🧪`), **plan** (`🧠`). The marker must sit in the lead run: a `🧠` in the middle of a sentence is just prose.

### Types (optional, mostly for projects)

`📦` feature · `🔍` research or question · `🏗️` infra · `💼` business · `🛠️` action · `🩹` fix. A type says what bucket the work is in, not what state: a `📦` item can be 🔵 or ⏳. No tool reads types; they are for you.

### Dates

| form | means |
|---|---|
| `@MMDD` | a filing stamp: when the item was written (and the tie-breaker in `pile`: oldest first) |
| `⏰ @MMDD` or `🔥 @MMDD` | a deadline. A date more than 120 days in the past is read as next year, so a January deadline filed in November works |
| any `@MMDD` on a `## 📆` item | the item's calendar date, treated as a deadline |
| `@MMDD` stamp on a done item | added by `todo_tidy` when it moves the item to ✔️ |

Dates are `MMDD` (month, day) with no year. Use `YYMMDD` (`261205`) in file names and logs if you want a full date.

### Prose flags (never a status)

`❗` important · `👤` a person is involved · `🚧` obstacle · `⚠️` warning · `💡` insight (ideas live in `## 💭`, not here) · `❓` an open question. A line in a doc that ends in `❓` is a question waiting for an answer; scan for the mark.

### How `pile` ranks

Each open item on your plate lands in one group:

| group | rule |
|---|---|
| 🔥 | has `⏰ @MMDD` within 7 days (overdue first), soonest first |
| 🗳️ | has value (`⭐` = 3, `🔓N` = N) **and** `⏱N`: ranked by value per minute |
| accept | a review item waiting for your verdict, cheapest first |
| ⚡ | has `⏱N` but no value: nothing waits on it. Fills the top 10 only when there is room |
| ❔ unranked | has value but no `⏱`, or no tag at all. Never silently low |
| 🚫 not today | dated more than 7 days away |

## 5. Links

- **Inside the tree:** relative md links, `[text](../health/todo_health.md#heading)`. `onething links` reports dead ones, and `onething links --fix` repairs those with exactly one candidate.
- **Anchors:** `file.md#slug` (section 2 slug rules).
- **Outside the tree:** a bare `https://...` is turned into a link; use `[text](url)` when the text helps.
- **Decisions:** write `D-NNN` with a link to `adr.md#d-nnn`. Across projects, prefix the project name (`garden D-002`): every project has its own D-002.
- **Not supported:** `[[wikilinks]]` render as plain text. A `[x](y)` inside backticks is code, not a link.
- Link where it helps someone click. Do not link every file name on every todo line.

## 6. Rendering extras

| want | write |
|---|---|
| callout | `> [!tip] title` then `> body`. `[!x]-` folded. Types: note, abstract, info, todo, tip, success, question, warning, failure, danger, bug, example, quote |
| diagram | a fenced block with the language `mermaid`. Tall beats wide (`flowchart TD`: phones are narrow). Colour only with `stroke:` so dark mode works. No ASCII box art |
| task box | `- [ ]` and `- [x]` |
| line break | just a new line: one editor line is one page line |
| list after text | no blank line needed (the site adds it when rendering) |
| keys | `++ctrl+e++` |
| also | footnotes `[^1]`, definition lists, tables, `^^insert^^`, `~~strike~~` |

## 7. Frontmatter

Optional. YAML between `---` lines at the very top of a file. The site skips it when indexing, and the page looks the same. **No tool reads any key.** Do not add frontmatter for metadata the folder or file name already says.

## 8. What each tool reads

| tool | reads | writes |
|---|---|---|
| `onething build` (`mksite`) | every `.md` and image under the root (not dot-folders, not the archive) | the site under the work dir only |
| board, map (`kbpages`, `deck_lib`) | `todo_*.md` sections and items, the folder file names of section 1 | pages under the work dir only |
| `onething needs` | review items waiting for you, `💬` `🧪` `🧠` in the lead run | nothing (terminal), `-s` prints markdown |
| `onething next` (`pile`) | the same items, plus `⏰ @MMDD` `⏱N` `⭐` `🔓N` tags | nothing |
| `onething bl` (`bltool`) | only the `## 🔵` section of each todo | `bl sort --apply` reorders 🔵 in place |
| `onething tidy` (`todo_tidy`) | `## 👀` boxes, and top-level items with a leading ✔️ or ✅ outside `## ✔️` | `tidy --apply` moves them to `## ✔️` |
| `onething links` (`chklinks`) | every md link | `links --fix` rewrites unambiguous broken links |
| `onething link` (`kblink`) | headings | nothing |

## 9. Privacy

- Areas listed in `private_areas` in the config show **counts only** on generated pages (board, map, dash) and in terminal output: no item text, no path, no link.
- Never put passwords or ID numbers in the tree. Use a password manager. The inbox is no exception.
- Symlinks are never followed by the site build (section 1). Keep private folders outside the tree and link them in only if you must.

# 2. The files

[← 1. Areas and projects](guide-para.md) · [guide](guide.md) · next: [3. Navigate and edit →](guide-navigate.md)

Every rule here is spelled out in [md-spec.md](md-spec.md). This page is the tour: what each
file is for and how I use it.

## The tree

```
notes/
├── onething.toml               areas, projects, owner marks, host, port
├── index.md                 home page (the site generates one if missing)
├── inbox.md                 capture: anything, unsorted, filed weekly
├── home/                    an area
│   ├── todo_home.md         its todo board
│   ├── notes_home.md        its landing page: overview, links to the rest
│   └── taxes_2026.md        any other note, one topic per file
├── health/
│   └── …
└── pr/                      projects
    ├── ideas.md             big ideas that might become projects
    ├── build-house/
    │   ├── todo_build-house.md
    │   ├── notes_build-house.md   working notes, log
    │   ├── ref.md                 entry page: what it is, where things are
    │   └── adr.md                 decisions, newest on top
    └── .old/                archive (dot-folder: off the site)
```

Each folder has the same three or four files, so I always know where to look: **todo** for
what to do, **notes** for what I know, **ref** for how to find things, **adr** for why it is
the way it is.

## Todo files: sections are the status

A line's status is the section it sits in. Moving the line *is* changing the status — in any
editor, in the browser (hold a bullet, pick a section) or by dragging on the map.

```markdown
# todo — build-house

## 🏔️
- 🏔️ **Move into the new house** · done = keys in hand, boxes unpacked · ⏰ @0630

## ⏳
- 🙋 pick the roof tiles ⏰ @0215 ⏱30
- 🔁 **walk the site** · every Saturday, photo of each wall

## 👀
- 📦 floor plan v3
    - [x] 🤖 all rooms have a window on the plan
    - [ ] 🙋 walk through it with the family, nobody hates it

## 📆
- @0301 architect meeting, bring the soil report

## 🔵
- 🙋 ⭐ choose heating: heat pump or district heating ⏱60 🔓2
- 🤖 collect three offers for solar panels
- 👤 neighbour: sign the boundary agreement

## ✔️
- buy the plot @1104

## 💭
- a tiny observatory on the roof?
```

| section | meaning | my habit |
|---|---|---|
| `🏔️` milestones | finite goals with a "done =" test | always present, may be empty, three at most |
| `⏳` doing | in my hands now | three at most — the rest waits |
| `👀` review | built, waiting for a check | each item carries boxes: who checks what |
| `📆` calendar | tied to a date | the date is part of the line |
| `🔵` backlog | everything not started | new items land here |
| `✔️` done | finished, never deleted | the history of what got done |
| `💭` someday | ideas without a status | optional, always last |

### Backlog order is the priority

There is no priority field. **The top of `🔵` is what I committed to next**; position is the
priority. Grooming the backlog means reordering lines, and `onething bl sort` does a first pass
for me: lines I pinned with `‼️` stay on top in my order, then agent work ranked by value per
size, then the things only I can do, then the blocked, then the untagged.

### Review boxes: built is not done

When something is built it does not go to done — it goes to `👀` with one box per check.
`🤖` boxes are mechanical (tests green, file exists) and an agent or script ticks them.
`🙋` boxes are judgment only (does it read right, does it feel right) and only I tick them.
When every box is ticked, `onething tidy` moves the item to `✔️` and stamps the date.

## Every emoji in one table

Most lines need none of these. They are for exceptions, and the tools read only the
**lead run** — the emoji before the first word of an item.

| emoji | kind | means | read by |
|---|---|---|---|
| `🏔️` | section | milestone: a finite goal with a "done =" test | dash, board |
| `⏳` | section | doing now | board, pile |
| `👀` | section | review: built, waiting for its checks | board, needs, tidy |
| `📆` | section | calendar: tied to a date | pile, board |
| `🔵` | section | backlog: not started; top = committed | board, bl |
| `✔️` | section | done, never deleted | tidy |
| `💭` | section | someday / ideas; never counts as open | — |
| `🔁` | line start | habit: lives in `⏳`, never finishes | skipped by pile, needs, board, map |
| `🙋` | owner | me: only I can move this (set by `owner` in `onething.toml`) | needs, pile |
| `🤖` | owner | an agent or a script can do it | pile, bl |
| `👤` | owner | another person | board |
| `🫴` | inbox | "your turn": built, waiting for my verdict | needs |
| `💬` | inbox | a question waiting on a person; also an open decision | needs, map |
| `🧪` | inbox | hands-on test at a device | needs |
| `🧠` | inbox | vague: needs a planning session first | needs |
| `‼️` | modifier | stronger than ❗; the strongest priority mark, not "soon" | board |
| `⭐` | modifier | long-term value, not urgent (the easy-to-neglect kind) | pile, bl |
| `⏰ @MMDD` | modifier | real deadline; inside 7 days it jumps to the top | pile, board |
| `🔥` | modifier | ⭐ and ⏰ together: do it now | pile |
| `⏱N` | modifier | costs me N minutes (`⏱30`, `⏱2h`) | pile |
| `🔓N` | modifier | unblocks N other items | pile, bl |
| `📈` | modifier | adds impact, a smaller ⭐ | bl |
| `🤏` `🟡` `🛑` | size | under 30 min · about one session · more than one session (split it) | bl |
| `📦` `🔍` `🏗️` `💼` `🛠️` `🩹` | type | feature · research · infrastructure · business · action · fix | — (for me) |
| `❗` `🚧` `⚠️` `💡` `❓` | prose | important · obstacle · warning · insight · open question | — (never a status) |
| `@MMDD` | date | when the line was written; on a `📆` item, its date | pile (tie-break) |
| `~~text~~` | strike | dropped; every reader skips it | all |

The section emoji, the modifiers and the inbox kinds live in one file, `bin/tags.py`.
Change one there and the site, the board, the pile and the tests follow.

## Decisions: `adr.md`

Every project has an `adr.md` (architecture decision record): one short block per decision,
newest on top. It answers the question I always ask three months later — *why is it like
this?* — so the code or the plan says **what**, the decision log says **why**.

```markdown
### D-003 @0110 · Heat pump, not district heating · Accepted (me @0112)
- **Y:** lower running cost over 20 years, and the plot has room for the outdoor unit.
- **Alt:** district heating — cheaper to install, but the network ends 400 m away.
- **Ck:** the offer in quotes/heat-pump.md
```

Open decisions are marked `💬 Proposed` and show up in my inbox until I decide.

## Notes, ref and the inbox

- **notes** — `notes_<code>.md` is the landing page of a folder: a short overview, then links
  to topic files. When a section grows, it becomes its own file (`roof.md`, `budget.md`).
- **ref** — `ref.md` is a project's entry page for someone arriving cold: what it is, where
  things live, how to run it.
- **inbox** — `inbox.md` at the root takes everything I capture during the day, one line each.
  Once a week I empty it: each line goes into the todo, notes or decision file it belongs to,
  or gets deleted. Nothing lives in the inbox for long.

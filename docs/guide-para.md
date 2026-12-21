# 1. Areas and projects

[← guide](guide.md) · next: [2. The files →](guide-files.md)

The folder layout follows PARA (Projects, Areas, Resources, Archive). One rule decides where
anything goes: **does it end?**

| kind | ends? | example | lives in |
|---|---|---|---|
| **area** | never — a part of life you keep up | `home`, `health`, `money`, `learn` | `<area>/` at the top level |
| **project** | yes — it has a "done" | `build-house`, `projectX`, `world-domination` | `pr/<name>/` |
| **resource** | reference, no todos | a recipe collection, cheat sheets | any plain folder inside an area |
| **archive** | finished projects | `pr/.old/build-shed/` | `pr/.old/` — kept, but off the site |

Areas and projects are declared in `onething.toml`; the order there is the tab order on the site
and in the terminal browser:

```toml
[areas]
home   = { emoji = "🏠", label = "home · admin" }
health = { emoji = "🏋️", label = "body · movement" }

[projects]
build-house      = { emoji = "🏡", label = "build a house" }
world-domination = { emoji = "🌍", label = "world domination, phase 1" }
projectX         = { emoji = "🧪", label = "projectX", parked = true }
```

## Project states

A project is always in exactly one of these states:

| state | means | how |
|---|---|---|
| **idea** | not started, maybe never | a line in an area's `## 💭` (small) or in `pr/ideas.md` (big) |
| **active** | in the pipeline: has a todo file, shows on the board | folder `pr/<name>/` + entry in `[projects]` |
| **parked** | on ice: kept, browsable, not counted | `parked = true` — it moves to one ❄️ tab, its items leave the board |
| **done** | the milestone's "done =" line is true | harvest, then archive |
| **archived** | finished and harvested | folder moved to `pr/.old/<name>/`, entry removed from `[projects]` |

## The lifecycle

```mermaid
flowchart LR
  idea["💭 idea<br/>pr/ideas.md"] --> new["new project<br/>pr/name/"]
  new --> active["active<br/>on the board"]
  active <--> parked["❄️ parked"]
  active --> done["done"]
  done --> harvest["harvest<br/>keepers move to an area"]
  harvest --> old["archived<br/>pr/.old/"]
```

1. **Start:** add the project to `onething.toml`, run `onething init .` in your tree. It creates
   `pr/<name>/` with `todo_<name>.md`, `notes_<name>.md`, `ref.md` and `adr.md` from the
   templates, and never overwrites a file that already exists.
2. **Run it:** write one milestone (below), break it into todo lines, work the board.
3. **Park it** when it stalls for weeks: `parked = true`. Nothing is deleted, the board gets quieter.
4. **Finish:** when the milestone's "done =" is true, **harvest** — anything you will want
   again (a how-to, a lesson, a contact) moves into the area it belongs to. A project folder
   is a workbench, not a library.
5. **Archive:** move the folder to `pr/.old/`, remove its `[projects]` entry. It is still on
   disk and in git; it is no longer on the site or the board.

Not every task deserves a project. My rule: if it fits in an area todo as one milestone with a
handful of lines, keep it there. It becomes its own `pr/` folder when it runs longer than about
a week, has its own repository, or needs its own notes and decisions.

## Goals are milestones

A goal is a `🏔️` milestone: one line at the top of a todo file, with a test for "done".
Its todos are ordinary lines below it in the other sections.

```markdown
## 🏔️
- 🏔️ **Move into the new house** · done = keys in hand, boxes unpacked · ⏰ @0630
- 🏔️ **World domination, phase 1** · done = one city council agrees to the plan

## ⏳
- 🙋 get three quotes for the foundation ⏱60
```

- At most **three active milestones per area** — finish one before you pull the next.
- A milestone with no todo lines anywhere in the file is a wish, not a goal: add the first step.

## My local extras (not shipped)

My own setup has a small helper that does steps 1, 3 and 5 in one command each (new, park,
archive) and also writes shell shortcuts for the new project: one alias to `cd` into it, one to
open it in the terminal browser. They depend on my shell config, so the kit leaves them out and
the steps above are the portable version.

# 3. Navigate and edit

[← 2. The files](guide-files.md) · [guide](guide.md) · next: [4. Devices →](guide-devices.md)

There are two ways to look at the tree — a terminal browser and a website — and they share
their keys. Learn them once, use them in both.

## The terminal browser (`onething tui`)

browsefiles walks the tree **by area, not by path**. It opens on a list of every todo file;
`←` `→` step through them, `-` zooms into the current area's notes, `+` zooms back out. A
filter key hides done and backlog lines so a todo file reads as "what is open".

```
## file [2/8] ####################################################
#   ⇩   todo_bike.md[todo_blog.md] todo_garden.md todo_health.md …
## page [1/2] [TODO] #############################################

# todo — blog
## ⏳
- 🙋 ⭐ write post 2: "Plain markdown beats an app" ⏰ @1218 ⏱90
```

browsefiles is its own repository and runs without the kit (see its README). Inside the kit,
`onething tui` generates its configuration from `onething.toml` and hands it your tree, the inbox
and the site links, so there is nothing to set up.

## The site (`onething serve`)

The same tree as web pages: a file tree on the left, the page in the middle, a search palette,
and generated views on top. It works on a phone (swipe between files, tap the edges for menus).

## Shared keys

| key | terminal browser | site |
|---|---|---|
| `←` `→` | previous / next file | previous / next file in this area |
| `+` `-` | zoom out / in (todo list ↔ area notes) | zoom out to the area todo, then home / back in |
| `[` `]` · `{` `}` | previous / next area · five at a time | same |
| `p` `;` | jump to an area by typing its code | same |
| `.` | back to the previous file | same |
| `l` `j` | file picker | same |
| `/` `f` | find | find names and folders (`?` = text in all files) |
| `L` | links on this page | same |
| `t` `d` | todo / done view | same |
| `a` · `v` | reset view · cycle views | same |
| `<` | quick capture: one line to the inbox | same (needs the edit token) |
| `e` | open in your editor | open the source in your editor (set `editor_url`) |
| `ctrl+e` | open this file on the site | — |
| `h` | help: every key, filterable | same; rows are tappable on a phone |

## The views

All of these are computed from the todo files on every build. None of them stores anything.

| view | question it answers | where |
|---|---|---|
| **today** | what is the one thing? The most important open line, big, then at most nine more. No counts, no groups: one calm screen. Picks with the same tags as the pile; a deadline more than a week over stops shouting | `onething today` · site (first tab) |
| **next** (pile) | what should I do now? Ten items, ranked: deadlines, then value per minute, then reviews waiting for me | `onething next` · board |
| **needs** | what is waiting only on me? Reviews to accept, questions, device tests, things to plan, open decisions | `onething needs` · board |
| **board** | per area: doing, review, milestones, backlog, plus the pile and a backlog-hygiene card | site |
| **map** | one dot per open item, one island per area; click a dot to edit, tick, move or delete the line | site |
| **dash** | overview: what waits on you, what is in flight, milestones per area | site · `onething dash` |

## Three ways to edit

The markdown file is always the truth. All three ways write to it.

1. **The file itself**, in any editor. While `onething serve` runs, it notices the change and
   rebuilds the site within seconds.
2. **On the site**: double-tap (phone) or ctrl + double-click (desktop) to edit the markdown in
   place; hold a bullet for a menu (move to a section, edit, delete, copy); drag on the map.
   Each edit patches one line and is refused if the file changed underneath you — reload and
   try again. `ctrl+z` undoes the last change.
3. **From the terminal browser**: `e` opens the current file in your editor (`$VISUAL`, then
   `$EDITOR`); `A` adds a todo line and asks for its section.

## What ships in the kit, what is mine

| ships with onething | my local extras (not shipped) |
|---|---|
| `onething` front door: init, config, build, serve, tui, link, next, needs, bl, tidy, dash, links, test, st | shell aliases per area: one to `cd` into it, one to open it in the terminal browser, one to start an AI coding agent there |
| site: search, keys, in-place edit, capture, board, map, dash, charts | a prefix-matching `cd` (`go pr bu` → `pr/build-house/`) |
| browsefiles (submodule) | the project lifecycle helper (new / park / archive, see [part 1](guide-para.md)) |
| todo parser, backlog sort and lint, review tidy, link audit | search by meaning over the notes ([part 5](guide-addons.md)) |
| demo tree, templates, tests | week planner with calendar sync, habit and commit charts, reading library, token-usage page |

The extras are tied to my machines and habits. The kit is the part that works for anyone.

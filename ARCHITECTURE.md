# Architecture

onething is a stack of small tools around one folder of plain markdown. Nothing is stored
anywhere else: every page, board and list is computed from the `.md` files, and every
edit — from an editor, the browser or the terminal browser — lands back in those files.

This page explains the layers, how the pieces grew out of each other, and where each one
lives in the repository. How to use it day to day is in the [guide](docs/guide.md); the todo
format itself is in [docs/md-spec.md](docs/md-spec.md).

## The layers

| layer | what it is | lives in | you touch it by |
|---|---|---|---|
| **content** | a PARA folder tree of `.md` files: areas, projects, todo files, notes, decision logs | your notes folder (`root` in `onething.toml`) | any text editor |
| **sync** | copies the tree between your devices (phone gets the markdown only) | outside onething — any peer-to-peer or cloud file sync | set up once |
| **history** | one git repository per project (and one for the tree itself, if you like) | your notes folder | `git` |
| **config** | areas, projects, owner marks, host, port, private areas | `onething.toml` → `bin/kitconf.py` → `bin/tags.py` | editing `onething.toml` |
| **build** | md tree → staging copy → static HTML site with search, then a link check | `bin/mksite` · `site/` (MkDocs Material template, build hook, theme, front-end JS) | `onething build` |
| **serve** | static file server plus a small edit API, guarded by a token and a bind address | `bin/kbserve.py` · `bin/kbitems.py` | `onething serve` |
| **edit** | three ways in: the file in your editor · in-place edit in the browser · `e` in the terminal browser | editor · `site/assets/kb_edit.js` · browsefiles | — |
| **views** | generated pages: today, dash, board, map; terminal lists: today, pile, needs | `bin/kbpages.py` · `bin/deck_lib.py` · `bin/today.py` · `bin/pile.py` · `bin/mkdeck` | browser · `onething today` · `onething next` · `onething needs` |
| **tools** | todo hygiene and checks: backlog sort and lint, tidy finished reviews, link audit, page links | `bin/bltool` · `bin/todo_tidy` · `bin/chklinks.py` · `bin/kblink` | `onething bl` · `onething tidy` · `onething links` · `onething link` |
| **calendar** | dated todo lines ⬄ a CalDAV calendar, both ways (the phone sees it through DAVx5 or iOS) | `bin/calsync.py` · `[cal]` in `onething.toml` | `onething cal` |
| **terminal** | browsefiles, a curses browser that walks the tree by area | `tui/browsefiles` (its own repository, pinned as a submodule) | `onething tui` |

One parser reads every todo file (`bin/todo_md.py`), and one module holds every symbol
(`bin/tags.py`). Change a section emoji there and the site, the board, the pile and the
tests follow.

## How it grew

Each tool started as a new way to look at the same folder, and each one kept the keys of
the one before it, so moving between them costs no relearning.

```mermaid
flowchart LR
  para["PARA folders<br/>plain .md tree"]
  bf["browsefiles<br/>terminal browser"]
  site["mksite<br/>HTML tree"]
  srv["kbserve<br/>edit in place"]
  views["board · map · pile<br/>generated views"]

  para -- "walk by area, not by path" --> bf
  bf -- "same keys: ← → file · / find · e editor" --> site
  site -- "same page, now writable: double-tap · e · &lt; capture" --> srv
  srv -- "todo sections become columns" --> views
  views -. "every change is a line in an .md file" .-> para
```

1. **PARA folders.** Areas never finish, projects do. One todo file per area or project,
   and its `##` sections are the status columns.
2. **browsefiles** — a terminal browser that lists every todo file first and zooms into an
   area's notes with the arrow keys.
3. **mksite** — the same tree as a static site, for the phone and for reading. It kept the
   terminal's keys: arrows move between files, `/` searches, `e` opens the source.
4. **kbserve** — once the pages existed, editing them in place was the obvious next step:
   a small server that patches one line of markdown at a time and refuses stale edits.
5. **board · map · pile** — because the todo files already had a fixed structure, the server
   could compute views from them: what waits on you, what is in flight, what to do next.

## Build pipeline

```mermaid
flowchart LR
  tree["md tree<br/>(root)"] -->|"copy *.md + images<br/>never follow symlinks"| stage["stage<br/>(work dir)"]
  stage -->|"generate home, board,<br/>map, dash, search index"| stage
  stage -->|"mkdocs build"| html["site/"]
  html -->|"check md + html links"| report["broken-links.md"]
  html --> kbserve["kbserve<br/>static + /api/*"]
  kbserve -->|"patch one line"| tree
```

- **Staging firewall.** The build never reads your tree directly. It copies `.md` files and
  images into a staging folder under `work`, skips dot-folders, virtualenvs and the archive,
  and never follows a symlink. Areas listed in `private_areas` reach the views as counts only.
- **Generated pages** (board, map, dash) are written into the stage, never into your tree, so
  a rebuild cannot loop and your folder stays hand-written.
- **Plugins** (`plugins = [...]` in `onething.toml`) are the owner's own build hooks: `stage`
  adds or replaces pages in the stage after the kit wrote its own, `tabs` and `assets` put them
  in the nav and load their js and css, `home` adds lines on top of the home page, `page` changes
  one page's markdown at render time. A plugin's js can add keys with `KB.addKey`. They
  see the staged copy only. A plugin that raises is named and skipped, the build goes on.
  Two more hooks are for the server: `serve` brings a search by meaning, a command after each
  rebuild and read-only second sites; `sources` names the md in a dot-folder behind a staged page.
- **The write path** goes the other way: the browser sends "change this line", `kbitems`
  checks the line still has the same content (else HTTP 409, reload), patches the file and
  journals the change for undo. Then the site rebuilds.

## Serve and security

- Binds to `127.0.0.1` unless you set `host` in `onething.toml`.
- Reading is open to whoever can reach the port; **editing needs a token** stored in
  `<work>/edit_token`. A browser on the same machine picks it up by itself; another device
  gets it once through a link. Delete the file and editing is off.
- The token is only re-handed to a browser on the same machine that reaches the server by a
  known name (localhost, its own address, or a name in `serve_names`), so a web page that
  re-points its DNS at your machine cannot read it.
- A plugin's `trust` function may extend that to callers it can identify, or say no to one the kit
  would trust. The known-name and same-origin checks stay in front of it; an error in it means no.
- For a phone away from home, put the machine on a private network (a VPN such as
  WireGuard or a mesh VPN) instead of opening the port to the internet.

## Repository map

```
bin/onething           front door: onething <verb> runs the matching tool
bin/kitconf.py      reads onething.toml (the only place your layout lives)
bin/tags.py         every symbol: sections, modifiers, owner marks
bin/todo_md.py      the one todo parser: sections, items, spans
bin/mksite          build: stage -> mkdocs -> verify
bin/plugins.py      your own hooks: stage, tabs, assets, home, page (build) · sources, serve (server)
bin/kbserve.py      serve + edit API (token, Host check, atomic writes)
bin/csp.py          the Content-Security-Policy per page: our inline scripts by hash, nothing else
bin/kbitems.py      one-bullet patches: edit, note, tick, move, delete, undo
bin/deck_lib.py     scan + gather + render, shared by pages and CLIs
bin/kbpages.py      today, board, map and dash pages, written into the stage
bin/today.py        the one thing to do, then at most nine more
bin/calsync.py      dated todo lines <-> CalDAV calendar, both ways
bin/pile.py         the ranked "what next" list
bin/bltool          backlog: sort, next, dups, lint
bin/todo_tidy       move fully ticked review items to done
bin/chklinks.py     md link audit and deterministic fixes
bin/kblink          md file [+ heading] -> site URL
site/               mkdocs template, build hook, theme, front-end JS and CSS
tui/browsefiles     terminal browser (submodule, standalone repository)
```

## Timeline

From the git history of the two repositories the kit was extracted from: the knowledge-base
tooling and browsefiles. Dates are first appearance in git; counts are commits per month.

| date | step |
|---|---|
| 2026-04-26 | knowledge-base tooling repository starts |
| 2026-04-28 | browsefiles: first commit, arrow-key navigation and zoom by area |
| 2026-05-29 | one symbol table (`tags.py`) for every tool |
| 2026-06-15 | mksite: the tree as an HTML site, with the terminal's keys |
| 2026-10-31 | kbserve: in-place editing from the browser |
| 2026-11-02 | project scaffolding (new project = todo + notes + ref in one command) |
| 2026-11-16 | dash: generated overview page |
| 2026-11-21 | board: needs, doing, review, milestones and backlog per area |
| 2026-11-27 | map and pile: one dot per open item; one ranked list |
| 2026-11-28 | edit any bullet from the map or any page (one-line patches, undo) |
| 2026-11-29 | one shared todo parser |
| 2026-12-11 | onething: extracted, generalized, demo tree, fresh history |
| 2026-12-21 | today: the one most important line, then nine, on one calm screen |
| 2026-12-21 | calendar: dated lines and a CalDAV calendar in step, both ways |
| 2026-12-21 | git worktrees (second checkouts) stay off the site, search, cards and link check; raw html lines are not links |
| 2026-12-21 | renamed kbkit -> onething (command, package, config file, env vars, units); old names read for one release |

Commits per month:

| month | knowledge-base tooling | browsefiles |
|---|---:|---:|
| 2026-04 | 8 | 17 |
| 2026-05 | 41 | 5 |
| 2026-06 | 43 | 36 |
| 2026-07 | 16 | 3 |
| 2026-08 | 3 | 0 |
| 2026-09 | 1 | 0 |
| 2026-10 | 7 | 1 |
| 2026-11 | 333 | 24 |
| 2026-12 | 105 | 1 |
| **total** | **557** | **87** |

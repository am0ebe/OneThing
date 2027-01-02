# onething

**A markdown knowledge base you can drive with your keyboard, your phone and a todo board.**

Point it at a folder of plain `.md` files. You get a website of your notes that runs on your own
machine and can be edited in the browser, and your todo files become a board, a ranked
"what next" list and a page with the one thing to do today. The files stay yours: no database,
no account, no cloud.

![board view of the demo tree](docs/shots/board.png)

**Try it** with the invented demo notes (tested on Linux; needs Python 3.11+ and git, on
Debian and Ubuntu also `sudo apt install python3-venv`):

```sh
git clone --recurse-submodules https://github.com/am0ebe/OneThing.git
cd OneThing
ONETHING_CONFIG=demo/onething.toml bin/onething serve
```

The first start takes about half a minute, then open <http://localhost:8020>. Ctrl+C stops it.
Nothing is installed on your system: it only writes to the clone, `~/.cache/onething-demo` and
pip's download cache (`~/.cache/pip`).
For your own notes, go on with [Install](#install).

> Formerly **kbkit**. The old names (`kbkit` command, `kbkit.toml`, `KBKIT_*` variables) still work
> for one release and print a hint to rename them.

> **Work in progress, since 2026.** This is the toolchain I run my own notes,
> projects and machines on, extracted so others can use it. It changes often; expect sharp
> edges and renamed flags. Everything in the screenshots is invented demo data.

## The idea

One plain folder of markdown, and a stack of small tools that each add one way of seeing it:

```
PARA folders  ->  browsefiles  ->  mksite HTML tree  ->  dash / board / map  ->  todo structure
(the layout)      (terminal)       (browser, phone)      (overview pages)       (status = section)
```

1. **PARA layout.** *Projects* have an end (`pr/<name>/`), *Areas* don't (`health/`, `home/` …),
   *Resources* are plain reference folders, the *Archive* is where finished projects go (`pr/.old/`).
2. **browsefiles** — a curses TUI that walks the tree by area instead of by path: every todo
   file first, one key to zoom into an area's notes and back out.
3. **mksite** — the same tree as a static HTML site (MkDocs Material underneath) with a
   search palette, keyboard navigation and in-place editing through a small local server.
4. **Overview pages** — generated on every build: a dash, a board and a map of open items.
5. **Todo structure** — every area and project has one `todo_<code>.md`. Its `##` sections *are*
   the status columns: `🏔️` milestones → `⏳` doing → `👀` review → `🔵` backlog → `✔️` done.
   Move a line and the board moves. No database, no app.

How the layers fit together, and how the tools grew out of each other:
**[ARCHITECTURE.md](ARCHITECTURE.md)**. How I run my life and work in it day to day, with
invented examples: **[the guide](docs/guide.md)**.

## What you can use it for

- **A personal knowledge base** that stays plain files: readable in any editor, diffable in git,
  synced by whatever you already use.
- **Your own disaster recovery and machine setup notes.** Runbooks live next to their todos;
  after a reinstall the notes are files you can read before anything else works, and
  `onething serve` brings the browsable site back in one command.
- **A home for personal tools.** Each tool is a project folder with notes, a todo file and a
  decision log (`adr.md`); the board shows what is in flight across all of them.

## Screenshots (invented data)

| | |
|---|---|
| ![dash](docs/shots/dash.png) **dash** — what waits on you, what is in flight, milestones | ![map](docs/shots/map.png) **map** — one dot per open item, by area, zoom and drag |
| ![chart](docs/shots/chart.png) **charts** — interactive over-time bars (day / week / month, drill in); a one-off page built from generated data | ![board](docs/shots/board.png) **board** — ranked pile, backlog hygiene, per-area cards |

The terminal browser on the same demo tree (`onething tui`, zoomed into the blog project):

```
## file [2/8] ##########################################################################
#   ⇩   todo_bike.md[todo_blog.md] todo_garden.md todo_health.md todo_home.md …
## page [1/2] [TODO] ###################################################################

# todo — blog

## 🏔️
- 🏔️  **Launch with five posts** · done = five posts published and linked · ⏰ @0131

## ⏳
- 🙋 ⭐ write post 2: "Plain markdown beats an app" ⏰ @1218 ⏱90
- 🤖 build the post template with front matter and a reading time line 🔓2 ⏱25

## 👀
- 📦 post 1: "Why I keep notes in folders"
    - [x] 🤖 spell check done
    - [ ] 🙋 read it aloud once, cut the boring part
```

## Install

Needs Python 3.11+ (with `venv`) and git. The first build creates its own virtualenv with MkDocs
Material (under the `work` folder from your config, never inside your notes).

```sh
git clone --recurse-submodules https://github.com/am0ebe/OneThing.git
cd OneThing
uv tool install .                               # `onething` on PATH (or: pipx install .)
```

Or run it straight from the clone without installing: `bin/onething` (symlink it into
`~/.local/bin` if you like). Already cloned without submodules? `git submodule update --init`
fetches browsefiles. After a `git pull`, `uv tool install --reinstall .` picks up the changes.

From a clone, `ONETHING_E2E=1 bin/onething test` adds an end-to-end check of exactly this: a throwaway home folder,
`uv tool install`, `onething init`, `build` and `serve`, then the pages must answer.

## Quickstart

```sh
onething init ~/notes                              # onething.toml + a starter tree (never overwrites)
ONETHING_CONFIG=~/notes/onething.toml onething serve     # build + serve with editing on http://localhost:8020
ONETHING_CONFIG=~/notes/onething.toml onething tui       # the terminal browser
```

Running `onething` from inside a folder that holds a `onething.toml` needs no `ONETHING_CONFIG`.

## How the files are written

Set your own areas and projects in `onething.toml` (see [`onething.toml.example`](onething.toml.example)).
The leading moji of a todo item is its owner (`🙋` you · `🤖` an agent · `👤` someone else).
Items in `👀` review carry checkboxes: mechanical checks can be ticked by a tool, judgment
checks wait for you. Decisions go into a per-project `adr.md`; open ones show up in your inbox.

The full format — sections, modifiers, tags, review boxes — is in
**[docs/md-spec.md](docs/md-spec.md)**. Starter files are in [`templates/`](templates/).

## Commands

`onething` is the front door; `onething <verb> -h` shows each tool's own help.

| verb | what |
|---|---|
| `init` | new tree: `onething.toml` + one folder per area and project |
| `config` | where every setting came from |
| `build` | md tree → staged copy → HTML site → link check |
| `serve` | build, then serve with search and in-place editing |
| `tui` | terminal browser by area (browsefiles) |
| `link` | md file [heading] → site URL |
| `next` | top 10 open items, ranked |
| `needs` | what only you can move (review · questions · tests · planning) |
| `bl` | groom the backlog: sort · next · dups · lint |
| `tidy` | move fully ticked `👀` items to `✔️` |
| `dash` | print the overview page |
| `plugins` | your own build hooks: which are listed, which load |
| `links` | audit internal md links (`--fix` repairs the deterministic ones) |
| `test` | run the test suite |
| `st` | short status: config · site built? · server up? |

## Your own pages (plugins)

Every setup has a few pages nobody else needs: a stats panel, a reading list with covers, a page
another tool generates. A plugin adds them at build time, so you never have to fork the kit.

```toml
# onething.toml
plugins = ["my_plugin.py"]       # python files, relative to this file
```

```python
# my_plugin.py — every hook is optional
def stage(ctx):                          # add or replace pages in the staged copy
    (ctx.stage / "stats.md").write_text("# stats\n")

def tabs(ctx):                           # show them in the first (overview) tab
    return [("📈 stats", "stats.md")]

def assets(ctx):                         # your own .js / .css, loaded on every page
    return [ctx.here / "stats.js"]       # it can add page keys: KB.addKey("w", "my week", fn)

def home(ctx):                           # lines for the top of the home page
    return ['<a href="stats.html">📈 stats</a>']

def page(ctx, rel, markdown, meta):      # change a page right before it is rendered
    return markdown

def sources(ctx):                        # a page you staged from a dot-folder: it can be edited like any note
    return {"week/week.md": ".conf/week.md"}

def serve(ctx):                          # extras for `onething serve`
    return {"search": my_search,         # "by meaning" mode in the search box: (question, under) -> hits
            "after_build": ["my-indexer"],         # runs in the background after every rebuild
            "mounts": {"pub": "/srv/public-site"}} # a second built site, read-only, under /pub/
```

A plugin only ever touches the staged copy, never your notes (editing in the browser does, and
only the files you named). One that fails is named in the
build output and skipped; the site still builds. It is your own code and runs with your rights,
so only list files you trust. `onething plugins` shows which ones load, `onething plugins -h`
the full contract.

## Private by construction

- The build copies only `.md` files and images into a staging folder and **never follows a
  symlink** — a link to a private folder cannot leak into the site.
- Areas listed in `private_areas` show counts only, never item text.
- The server binds to `127.0.0.1` by default. Editing needs a token (`<work>/edit_token`):
  a browser on the same machine picks it up by itself; for a phone set `host = "0.0.0.0"`
  and open the link `bin/mksite --edit-token` prints once. Delete the file to turn editing off.
- If your VPN can tell who is calling, a plugin's `trust` function can hand your phone the token
  without that link (`onething plugins -h`). Without a plugin only this machine gets it.

## Layout

```
bin/             the tools (Python stdlib; MkDocs only inside the build venv)
site/            mkdocs template, build hook, theme (tokens.css = the re-skin knob), front-end JS/CSS
tui/browsefiles  the terminal browser (git submodule, its own repo)
docs/            md-spec.md — how to write your md so the board, map and pile work · shots/
templates/       starter todo · notes · ref · adr · index pages
demo/            an invented PARA tree that uses every feature
tests/           hermetic tests (fake trees in tmp dirs) · JS tests run under jsdom
```

`onething test` runs everything. The JS tests need jsdom (`npm i --no-save jsdom` in the repo);
without it they are skipped and the summary says so.

## Releasing

`bin/release --dry-run` is the one command before a release: clean tree, one version everywhere
(`pyproject.toml`, `bin/onething`, README, top `CHANGELOG.md` entry), all tests, wheel + sdist installed
into a fresh venv, a build and a short serve of the bundled demo, and a printout of the tag, push and
release notes a real release would use. It pushes, tags and publishes nothing. `bin/release --ci` is the
subset CI runs. Optional checks switch on with `ONETHING_LEAKCK` (a leak gate script) and `ONETHING_WEB`
(a site repo with `bin/kbdemo`); without them those rows show a ⚠️ skip. The tests that build a real
site need a MkDocs venv (`ONETHING_VENV`, e.g. `<work>/.venv` after one `onething build`); without one
the tests row is a ⚠️ that names the files, and in `--ci` a failure.

## License

MIT — see [LICENSE](LICENSE). Bundled mermaid and plotly.js keep their own MIT licenses
([THIRD_PARTY.md](THIRD_PARTY.md)).
browsefiles is its own repository.

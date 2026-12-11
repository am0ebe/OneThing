# kbkit

**A markdown knowledge base you can drive with your keyboard, your phone and a todo board.**

Point it at a folder of plain `.md` files. kbkit builds a browsable HTML site from it,
serves it locally with in-place editing, and turns your todo files into a board,
a ranked "what next" pile and a map of everything that is still open.

![kbkit demo: board view](docs/screenshot.png)

## Why

Static-site tools (MkDocs, Quartz, Obsidian Publish) publish notes. kbkit also runs the
*work* inside them:

- **One key scheme** — `/` search, `[` `]` jump areas, `e` edit, `h` help — on every page, no mouse.
- **Todo files are the board.** The sections of a `todo_<area>.md` *are* the status
  (`🏔️` milestones → `⏳` doing → `👀` review → `🔵` backlog → `✔️` done). No database, no app:
  move a line, the board moves.
- **"What next?" in one command.** `kbkit next` ranks open items from the tags on the line
  (deadlines, impact, size) so you don't have to re-read your lists.
- **Edit from anywhere on your LAN.** The server edits the md files in place (token-gated),
  so the site works from a phone browser.
- **Private by construction.** The build copies only `.md` files and images into a staging
  folder and never follows a symlink — a link to a private folder cannot leak into the site.
  Areas listed in `private_areas` show counts only, never text.

## Quickstart

Needs Python 3.11+. The first build creates its own virtualenv with MkDocs Material.

```sh
git clone <this repo> kbkit && cd kbkit
bin/kbkit init ~/notes                          # kbkit.toml + a starter tree (never overwrites)
KBKIT_CONFIG=~/notes/kbkit.toml bin/kbkit serve # build + serve with editing on http://localhost:8020
```

Try it on the bundled demo first: `KBKIT_CONFIG=demo/kbkit.toml bin/kbkit serve`.

## How it is organised

The folder layout follows **PARA**: *Projects* have an end (`pr/<name>/`), *Areas* don't
(`health/`, `home/` …), *Resources* are plain reference folders, and the *Archive* is
where finished projects go (`pr/.old/`). Set your own areas and projects in `kbkit.toml`
(see [`kbkit.toml.example`](kbkit.toml.example)).

Every area and project has one todo file. Its section headings are the status columns;
the leading moji of an item is its owner (`🙋` you · `🤖` an agent · `👤` someone else).
Items in `👀` review carry checkboxes: mechanical checks can be ticked by a tool, judgment
checks wait for you. Decisions go into a per-project `adr.md`.

The full format — sections, modifiers, tags, review boxes — is in
**[docs/md-spec.md](docs/md-spec.md)**. Starter files are in [`templates/`](templates/).

## Commands

`bin/kbkit` is the front door; `bin/kbkit <verb> -h` shows each tool's own help.

| verb | what |
|---|---|
| `build` | md tree → staged copy → HTML site → link check |
| `serve` | build, then serve with the edit API |
| `next` | top 10 open items, ranked |
| `needs` | what only you can move (review · questions · tests · planning) |
| `bl` | groom the backlog: sort · next · dups · lint |
| `tidy` | move fully ticked `👀` items to `✔️` |
| `dash` | regenerate the overview page |
| `link` | md file [heading] → site URL |
| `links` | audit internal md links (`--fix` repairs the deterministic ones) |
| `config` | where every setting came from |
| `test` | run the test suite |

## Layout

```
bin/        the tools (Python stdlib; MkDocs only inside the build venv)
site/       mkdocs template, build hook, theme (tokens.css = the re-skin knob), front-end JS/CSS
docs/       md-spec.md — how to write your md so the board, map and pile work
templates/  starter todo · notes · ref · adr · index pages
demo/       an invented PARA tree that uses every feature
tests/      hermetic tests (fake trees in tmp dirs) · JS tests run under jsdom
```

`bin/kbkit test` runs everything. The JS tests need jsdom (`npm i --no-save jsdom` in the
repo); without it they are skipped and the summary says so.

`kbkit serve` creates an edit token once (`<work>/edit_token`). A browser on the same machine
picks it up by itself; for a phone, set `host = "0.0.0.0"` and open the link
`bin/mksite --edit-token` prints. Delete the token file to turn editing off.

## License

MIT — see [LICENSE](LICENSE). Vendored mermaid and plotly.js keep their MIT licenses.

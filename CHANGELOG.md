# Changelog

## 0.2.0 — unreleased

First release. The project started as `kbkit` and is now called `onething`; the old command
`kbkit` and the old `KBKIT_*` settings keep working for one release.

- Site builder `mksite` (staging firewall, MkDocs build, link check), edit server `kbserve` with a token, search palette, shared keys, board, map, dashboard and plots.
- Todo tools: `next` (ranked list), `today` (the one thing, then at most nine more), `bl` (backlog hygiene), `tidy`, `needs` (inbox), `links` (audit md links).
- `cal`: dated todo lines and a CalDAV calendar kept in step, both ways (optional extra: `pip install onething[cal]`).
- Terminal browser as a pinned git submodule (`tui/browsefiles`).
- Installable with `uv tool install` or `pipx`: the wheel carries the whole kit; `ONETHING_E2E=1 onething test` checks install, init, build and serve in a throwaway home.
- Docs: guide, ARCHITECTURE, md-spec, starter templates and an invented demo tree.
- Security: the edit server checks the `Host` header on every request, pages and api alike. Before, only the token hand-out was guarded, so a web page using DNS rebinding could read the notes through your own browser. Names beyond localhost, IP addresses, one-label names and local suffixes go in `serve_names` or `ONETHING_HOSTS`.
- Server hardening: malformed requests (bad `Content-Length`, a non-string path, a non-ascii token) get a 400/401/404 instead of a dropped connection; a save checks and writes under one lock; missing pages show the built 404 page.
- `cal`: an event counts as deleted only on a real not-found answer. A login or server error is no longer read as "deleted on the phone".
- Editor: a double submit writes a capture once; text typed while a save is in flight stays marked unsaved.
- Links to files the site does not carry (scripts, `.tsv`, `.ods`, folders) render as a marked label instead of a 404; a target that exists nowhere stays a link, so the link check still reports it.
- Editor: two bullets with the very same text can be edited from the page (the page sends which one; anything that does not match is refused); the conflict dialog now shows what changed on disk before you overwrite it.
- First start on a Debian or Ubuntu without `python3-venv`: a one-line hint instead of a traceback.
- Fix: a stray `</x` in a note (a shell redirect such as `</dev/zero` in a code span) made the renderer silently drop the rest of the page. Such text is now shielded before rendering and shown as typed.
- Fix: the label for a file the site does not carry was invisible, because its class was also the find filter's "hide this block" class. Found in a real browser; the class is now `kb-away`.
- Links to a file that was moved (a folder reorg) are healed on the page when exactly one file of that name exists; the tooltip says where it went, and `links --fix` remains the repair for the md file.
- `links`: a mistyped flag is an error (exit 2) instead of a silent report-only run.
- `links`: `page.html?view` is read as a query on `page.html`, not as a missing file.
- Board: a card keeps its spot when you switch tabs. Closed cards have one fixed height (two items and "+N more") wherever cards sit side by side; "+N more" opens the card wide. One phone column keeps free heights, where a fixed box would only double the scroll.
- Plugins: `plugins = ["my_plugin.py"]` in `onething.toml` lists your own build hooks. `stage` adds or replaces pages in the staged copy, `tabs` and `assets` put them in the overview tab and load their js and css, `page` changes a page's markdown at render time. A plugin that fails is named and skipped; the site still builds. `onething plugins` shows which load.
- Tabs: `tab_order` puts the tabs you name first (names ending in `.md` sort the pages of the overview tab), `tab_hide` keeps a folder off the tab row while its pages stay built and searchable, `tab_fold` shows a folder as a section of another tab. A plugin's `tabs()` can relabel a page the kit already lists. An `index.md` a plugin generated leads its folder.
- Build: images reach the staged copy by reflink when a hardlink is refused (btrfs or xfs with `root` and `work` on different subvolumes). Before, every rebuild wrote every image again; a tree with 4 GB of photos cost 4 GB per build.
- Tests: `onething test` says when a file passed without its real-build checks (no MkDocs venv) and uses `ONETHING_VENV` or `ONETHING_TEST_VENV` when set. `bin/release` shows that as a ⚠️ row, `--ci` as a failure; CI now brings its own MkDocs venv.
- Security: MkDocs Material 9.7.7 (fixes a DOM XSS, CVE-2026-73295). The build now keeps an existing venv in step with `site/requirements.lock`: when the lock changes, the next build runs `pip install -r` once. Before, a healthy venv never saw a security bump. Without network the build warns and goes on.
- Server hardening, second pass: the token is handed only to a client whose address is an IP of this machine (a name was resolved, so a rebinding name could pass) and never to a cross-site request; every answer carries `nosniff`, same-origin framing and a same-origin Referer policy; idle connections time out after 30 s; a search query is capped at 300 characters and four searches run at once; a save with empty text is refused unless it says `force: true`; saves go through a private temp file and are synced to disk before the swap; an undo of an undo answers 409; a new edit token is created private and is longer.
- Security: a note is text, not a program. Raw html in a note used to run as written, so a pasted web clip with `<img onerror=...>`, a `<script>` or a `javascript:` link ran on the site's own origin, where the edit token lives. Every rendered page is now defanged: scripts, `on...=` handlers, script-scheme urls, `srcdoc` and `<base>` are removed; data blocks (`type="application/json"`) and a plain `location.replace("...")` redirect stay; code spans are shown as typed. A plugin that needs its own js ships a file through its `assets` hook.
- A single git-ignored markdown file (a `NOTES.local.md`) is no longer published or searched, like git-ignored folders.
- `cal`: a date without a year keeps its month of grace across new year (on Jan 5, `@1228` is last week, not next December); `@0229` means the next leap day.
- Keys: page keys work again right after ticking a checkbox (focus on the box counted as typing); Esc closes the palette and the capture box wherever focus went; a malformed `%` in the address no longer stops the page from starting up.
- Charts: names taken from your files are escaped in the legend, tooltip and controls.
- Security: every page now comes with a Content-Security-Policy. Inline scripts run only when they are the kit's own (matched by hash), inline handlers and `javascript:` links never run, and a page can only fetch from its own server. Folders in `html_publish` keep their inline scripts. `ONETHING_CSP=report` only logs, `ONETHING_CSP=off` removes it.
- Editor: when a move or delete could not be saved, the row goes back to where it was instead of staying faded at its new spot.
- Editor: two checkboxes ticked in quick succession are both saved. Before, the second one read the file while the first save was still in flight and reported a false "changed on disk".
- `tidy`: a todo file is written to a temp file and renamed, so a sync client never picks up half of it; a symlinked todo stays a link.
- `cal`: two todo lines with the same title on different dates are two appointments. Before, the last line won and the first one's event was moved to the second date. When it is unclear which line belongs to which event, neither side is touched and the run says so.
- Delete: 🗑 on a bullet no longer takes sub-bullets you never saw. The page sends how many it showed; when the file has more by now (someone added a note under the item after the page was built), the server refuses with a 409 and the page asks before it deletes them too.
- Undo for whole-file saves: a save from the page editor, a moved bullet or a note shows the same undo button as a bullet edit. The server keeps the text from before the last 200 saves (0600, next to its journal, outside your notes). Undo is refused once anyone else has written the file.
- Editor: a file written by another tool in the last moment before the swap is no longer overwritten; the save answers 409 instead.
- Links: a path outside the notes folder that exists on your machine is a label with its location, not a dead link. `private_dirs` names folders a build never even looks into (`~/.ssh` and `~/.gnupg` always are). A moved file with look-alikes heals to the one in the same project. An in-page link to a record's old slug goes to its short id.
- Decision headings (`D-012 @1114 · title · Accepted`): date and status are small and grey, the side navigation shows the number and four words.
- Filter keys: `filters = "filters.conf"` gives the site the same filter keys as the terminal browser. The help already spoke of them, nothing read them.
- `inboxes` lists the files the capture box may append to; `tab_home` pins the page a tab click opens.
- Plugins: a `home` hook adds lines on top of the home page; `KB.addKey(key, text, fn)` adds a page key and lists it in the help. The tile and jump code of a folder whose `index.md` a plugin wrote lead there.
- Fix: the overview tab (📊) lights up on its own pages and has its own colour band; before, no tab was marked there. The sync-conflict banner on the home page is styled. Pictures in table cells no longer shrink to almost nothing.
- Tabs: a folder folded into another tab keeps its home tile, jump code and companion keys.
- Plugins, server side: a `serve` hook brings a search by meaning (a fifth mode in the search box, hidden without one), a command after each rebuild, read-only second sites under `/<name>/` with their own Content-Security-Policy, and staged pages for the full-text search. A `sources` hook names the md in a dot-folder behind a staged page, so that page can be edited, ticked, undone and searched like a note; nothing next to it opens.
- Plugins: a `trust` function (part of the `serve` hook) can hand the edit token to a caller it can identify, for example your phone on your VPN, or refuse one the kit would trust. The Host and Origin checks stay in front of it; an error in it means no token. Without a plugin nothing changes: only this machine gets the token by itself.
- Fix: undoing a delete or a move puts the bullet back exactly where it was. Before, a bullet with a paragraph or a sub-heading near it could come back at another spot of the same file (no text was lost). A section that a move had to create goes away again with the undo.
- `mkdeck --help` exits 0.
- Cleanup: the overview tab no longer reserves names for pages the kit never rendered (`tok`, `bins`, `evals`); a plugin lists its own.
- Site: a folder that is a copy of a sibling project (a git subtree of `pr/<kit>` inside `pr/<app>/<kit>`) is no longer built as duplicate pages. Links into the copy land on the project's own page. Search and the dashboard already skipped these.
- Design: `theme/kb_tokens.css` (type, spacing, state colours, 44px touch targets, focus ring), stronger card borders and page titles, today page aligned with its title. `tests/test_tokens.py` holds every text pair at 4.5:1 or better in both schemes.
- Fixes: git worktrees stay off the site, raw html lines are not links, scrolling no longer clobbers a view's URL hash, a MkDocs venv whose interpreter is gone is rebuilt.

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
- Fixes: git worktrees stay off the site, raw html lines are not links, scrolling no longer clobbers a view's URL hash, a MkDocs venv whose interpreter is gone is rebuilt.

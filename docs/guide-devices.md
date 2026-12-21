# 4. Devices: sync, phone, serve

[← 3. Navigate and edit](guide-navigate.md) · [guide](guide.md) · next: [5. Add-ons →](guide-addons.md)

The tree is one folder, so getting it onto several devices is a file problem, not an app
problem. I use three layers: **sync** keeps the files the same everywhere, **git** keeps their
history, and **the server** shows them to any browser.

```mermaid
flowchart LR
  desk["desktop<br/>full tree + .git<br/>runs onething serve"] <-- "file sync<br/>everything" --> lap["laptop<br/>full tree + .git"]
  desk <-- "file sync<br/>*.md only" --> phone["phone<br/>markdown editor"]
  desk -- "git push" --> remote["git remote<br/>one repo per project"]
  phone -. "browser, over LAN or VPN" .-> desk
```

## Sync

I use a peer-to-peer file sync tool (no cloud in the middle); any sync that copies a folder
between devices works. Two rules make it pleasant:

- **Desktop and laptop get everything**, including `.git`, except machine-specific build
  output. My ignore list:

  ```
  **/.venv/
  **/venv/
  **/__pycache__/
  **/node_modules/
  **/build/
  **/dist/
  *.tmp
  ```

- **The phone gets markdown only.** Its ignore rules include `*.md` (and images, if you want
  them) and exclude everything else: no `.git`, no code, no large files. Check your sync tool's
  syntax for "include these, ignore the rest".
- Work on one device at a time. Sync handles that fine; two devices editing the same line
  within seconds leaves a conflict copy next to the file, which you merge by hand.

## Git: one repository per project

Each project folder (`pr/<name>/`) is its own git repository, with its own remote if it has
code. Areas can share one repository for the top level. Why separate repositories:

- a project's history stays with the project, and archiving it is moving one folder;
- a project can be shared or made public without the rest of your life coming along;
- `git log` in a folder answers "what happened here" without noise.

Commit from the desktop or the laptop, never from two at once while sync is still copying
`.git` between them.

## Phone

- **Editor:** [Markor](https://github.com/gsantner/markor) (Android, open source) opens the
  synced folder directly. Alternatives that edit a plain folder: Obsidian, 1Writer and iA Writer
  (iOS). Any editor works — the files are plain markdown.
- **Capture:** I keep `inbox.md` as a home-screen shortcut and add one line at the end.
  It shows up on the desktop a few seconds later.
- **Reading and the board:** the browser, pointed at the server below. The site is built for
  touch: swipe between files, tap the edges for the file tree and the actions menu.
- **Calendar:** `onething cal` keeps dated lines and a CalDAV calendar in step, both ways (next section).

## Calendar (`onething cal`)

A line under a `## 📆` section with a date (`- @1203 dentist`) becomes an all-day event
"🏠 dentist" in your calendar; an event you add on the phone with an area's emoji in its title
becomes a line under that area's `## 📆`. Moves and deletes follow in both directions, a change
on both sides is shown and skipped, `❄️` freezes a line or an event.

1. **A CalDAV calendar.** Any server: Radicale on your own machine, Nextcloud, or the calendar
   your mail provider gives you.
2. **The phone:** [DAVx5](https://www.davx5.com/) (Android, open source) adds that calendar to
   the phone's own calendar app. iOS speaks CalDAV natively (Settings → Calendar → Accounts).
3. **`onething.toml`:** a `[cal]` table with `url`, `user`, `calendar` (and optionally `route`, one
   calendar per area). The password goes in the env var `ONETHING_CAL_PASS` or a `password_file`,
   never in the toml.
4. `pip install caldav icalendar` (or `onething[cal]`), then `onething cal --check`, then `onething cal`
   to see what would change, then `onething cal --apply`. A user timer or cron line running
   `onething cal --apply` every hour keeps it going on its own.

Only dates from yesterday up to `days` ahead (90) are synced; older lines and events are left as
they are. Private areas stay off the calendar unless you set `private = true` under `[cal]`.
Calendar writes are paced (`pace`, 1 s) and capped (`max_writes`, 25 per run); a long first sync
simply continues on the next run.

**Check it works, once:**
1. Add `- @MMDD test from the desk` (a date this week) under `## 📆` in one area's todo file,
   run `onething cal --apply`: the event "<area emoji> test from the desk" appears in the phone's
   calendar after DAVx5 syncs (pull down to refresh in DAVx5).
2. On the phone, move it to another day. `onething cal` lists "todo, move"; `--apply` changes the
   line's `@MMDD`.
3. On the phone, add an event "<area emoji> test from the phone". `onething cal --apply` adds
   `- @MMDD <area emoji> test from the phone` under that area's `## 📆`.
4. Delete the first line in the file, `onething cal --apply`: the event is gone from the phone.
   Delete the second event on the phone, `--apply`: its line is gone.

## Serve

`onething serve` builds the site, then serves it and watches the tree: save a file anywhere and
the page rebuilds within seconds.

| who should reach it | `onething.toml` | how the phone gets in |
|---|---|---|
| this machine only (default) | `host = "127.0.0.1"` | — |
| devices at home | `host = "0.0.0.0"` | `http://<desktop-name>:8020` on the home network |
| devices anywhere | `host = "0.0.0.0"` on a machine inside a private VPN; add its VPN name to `serve_names` | the VPN name, from anywhere |

**Security:**

- Never forward the port to the internet. Use a private network (a mesh VPN or WireGuard)
  for access away from home.
- Reading is open to whoever reaches the port. **Editing needs a token** (`<work>/edit_token`,
  created by `onething serve`). A browser on the same machine picks it up by itself; for the phone,
  run `onething build --edit-token` once and open the link it prints on the phone.
- Delete the token file to turn editing off. Areas listed in `private_areas` never show item
  text on any page, only counts.

To keep it running, I start it as a user service. A systemd example:

```ini
# ~/.config/systemd/user/onething.service
[Unit]
Description=onething site

[Service]
Environment=ONETHING_CONFIG=%h/notes/onething.toml
ExecStart=%h/.local/bin/onething serve
Restart=on-failure

[Install]
WantedBy=default.target
```

```sh
systemctl --user enable --now onething
```

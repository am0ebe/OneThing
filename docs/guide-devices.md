# 4. Devices: sync, phone, serve

[← 3. Navigate and edit](guide-navigate.md) · [guide](guide.md) · next: [5. Add-ons →](guide-addons.md)

The tree is one folder, so getting it onto several devices is a file problem, not an app
problem. I use three layers: **sync** keeps the files the same everywhere, **git** keeps their
history, and **the server** shows them to any browser.

```mermaid
flowchart LR
  desk["desktop<br/>full tree + .git<br/>runs kbkit serve"] <-- "file sync<br/>everything" --> lap["laptop<br/>full tree + .git"]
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

## Serve

`kbkit serve` builds the site, then serves it and watches the tree: save a file anywhere and
the page rebuilds within seconds.

| who should reach it | `kbkit.toml` | how the phone gets in |
|---|---|---|
| this machine only (default) | `host = "127.0.0.1"` | — |
| devices at home | `host = "0.0.0.0"` | `http://<desktop-name>:8020` on the home network |
| devices anywhere | `host = "0.0.0.0"` on a machine inside a private VPN; add its VPN name to `serve_names` | the VPN name, from anywhere |

**Security:**

- Never forward the port to the internet. Use a private network (a mesh VPN or WireGuard)
  for access away from home.
- Reading is open to whoever reaches the port. **Editing needs a token** (`<work>/edit_token`,
  created by `kbkit serve`). A browser on the same machine picks it up by itself; for the phone,
  run `kbkit build --edit-token` once and open the link it prints on the phone.
- Delete the token file to turn editing off. Areas listed in `private_areas` never show item
  text on any page, only counts.

To keep it running, I start it as a user service. A systemd example:

```ini
# ~/.config/systemd/user/kbkit.service
[Unit]
Description=kbkit site

[Service]
Environment=KBKIT_CONFIG=%h/notes/kbkit.toml
ExecStart=%h/.local/bin/kbkit serve
Restart=on-failure

[Install]
WantedBy=default.target
```

```sh
systemctl --user enable --now kbkit
```

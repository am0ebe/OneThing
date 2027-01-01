# Guide: running your life and work in plain markdown

This guide is how I actually use onething: one folder of markdown holds my areas of life, my
projects, their todo lists, notes and decisions. Tools read that folder and show it to me as
a terminal browser, a website on my phone and a set of boards. Everything below uses invented
examples (`projectX`, building a house, world domination) — none of it is my real content.

If you only want the file format, read [md-spec.md](md-spec.md). If you want to know how the
pieces are built, read [ARCHITECTURE.md](../ARCHITECTURE.md). This guide is the part in
between: what goes where, and what I do with it every day.

## Read in this order

| page | what you learn |
|---|---|
| [1. Areas and projects](guide-para.md) | the PARA layout: what never ends, what does, and how a project lives and dies |
| [2. The files](guide-files.md) | folder tree, todo sections, backlog order, review boxes, every emoji, decisions, notes, inbox |
| [3. Navigate and edit](guide-navigate.md) | the terminal browser and the site share their keys; three ways to edit; which helpers ship |
| [4. Devices: sync, phone, serve](guide-devices.md) | the same folder on desktop, laptop and phone; serving the site safely |
| [5. Add-ons: search by meaning](guide-addons.md) | embeddings and a knowledge graph — what I built, and how little I use it |

## A day with it, in five lines

1. **Morning:** `onething next` (or the board on my phone) shows the ten things worth doing, ranked.
2. **Capture:** anything that pops up goes to `inbox.md` — one keypress on the site, the
   terminal browser, or the phone's editor. No filing during the day.
3. **Work:** a todo line moves from `🔵` backlog to `⏳` doing by moving the line. When it is
   built, it moves to `👀` review with a checkbox saying who checks what.
4. **Decide:** anything I might ask "why did we do it this way?" about later gets a short
   entry in that project's `adr.md`.
5. **Weekly:** empty the inbox into the right files, sort the backlogs (`onething bl sort`),
   move ticked reviews to done (`onething tidy`).

## Quick start

```sh
onething init ~/notes                              # onething.toml + a starter tree (never overwrites)
cd ~/notes && $EDITOR onething.toml                # your areas and projects
onething init .                                    # creates the folders you just added
onething serve                                     # site with search and editing on http://localhost:8020
onething tui                                       # the terminal browser
```

Try it on the bundled demo first: `ONETHING_CONFIG=demo/onething.toml onething serve`.

# 5. Add-ons: search by meaning and a knowledge graph

[← 4. Devices](guide-devices.md) · [guide](guide.md)

Neither of these ships with onething. They are in my own setup, and this page says honestly how
much they are worth so far: **built, measured, barely used.**

## Search by meaning (embeddings)

**What it is:** every markdown file is cut into chunks, each chunk is turned into a vector by a
local embedding model (bge-m3, multilingual), and the vectors sit in one SQLite file
(sqlite-vec). A question is embedded the same way and the closest chunks come back with
file, line and heading. Everything runs locally; nothing leaves the machine.

- A command line query (`q "what did we decide about the roof?"`) and a "by meaning" chip in
  the site's search palette.
- **Link hop:** after the top hits, it also pulls in the files those hits link to — the links
  and decision numbers I already write are free edges.
- Private areas are not indexed.

**How good it is** (my own test set of 30 questions about my notes):

| measure | result |
|---|---|
| right file in the hits | 29 of 30 |
| questions whose answer spans two linked files | 73 % without link hop → 100 % with it |
| index size | ~830 files, ~15 000 chunks |
| latency | ~3 s from the command line (model load), ~0.4 s from the site (model kept warm) |

**How much it is used** (counted from logs):

| measure | result |
|---|---|
| meaning searches by AI coding agents working in the notes, first 2½ weeks | 28, against ~16 000 plain text searches (0.17 %) |
| the same, in the week after I wrote this up | 3 |
| the "by meaning" chip in the site, over the six days it was logged | 0 |

**Where it helps:** questions without the right keyword ("that thing about urgent versus
important"), and questions in one language about notes written in another.
**Where it loses:** exact names and numbers — plain text search is faster and exact, and both
people and agents reach for it by reflex.

**Verdict:** the tool works; the habit is missing. It is not in the kit until it earns its keep.
The place to plug one in is there, though: a plugin's `serve` hook hands the server a search
function, and the search box then shows the "meaning" mode (`onething plugins -h`).

## Knowledge graph

**Status: planned, not built.** The link hop above is already a lightweight graph: md links and
decision numbers are edges, parsed at query time, no graph store.

The plan, if it happens:

1. **Typed edges from what I already write.** Decision logs get fixed fields (`Supersedes`,
   `Depends`, `Implements`, `Ck`), parsed into a small edge table. That answers questions no
   search can: "which decisions have no test?", "what still points at a superseded decision?",
   "what breaks if I change this file?".
2. **A graph view** of those edges on the site.
3. **An LLM-built graph** (entities and relations extracted by a local model) only as a measured
   experiment, and on documents that have no links of their own — scanned letters, not notes
   that are already linked by hand.

The lesson so far: in a tree where you link as you write, most of the graph is already there.

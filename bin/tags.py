"""tags — the symbol + layout SSOT every onething tool reads.

Two halves:
  * layout (areas, projects, emoji, labels)  -> comes from onething.toml via kitconf
  * the todo format (section order, modifiers, inbox kinds) -> fixed here, see docs/md-spec.md
Change a symbol here and the site, the board, the pile and the tests follow.
"""
import kitconf

# ── layout (from onething.toml) ────────────────────────────────────────────────
# area code = its top-level folder name · project name = its folder under <projects_dir>/
AREA_MAP = {code: emoji for code, emoji, _, _ in kitconf.AREAS}
TAG_MAP = {**AREA_MAP, **{name: emoji for name, emoji, _, _ in kitconf.PROJECTS}}
TAG_TO_CODE: dict = {}                      # tag == code in onething (kept for callers that map)
AREA_ORDER = [code for code, *_ in kitconf.AREAS]
PROJECT_ORDER = [name for name, _, _, parked in kitconf.PROJECTS if not parked]
PARKED = [name for name, _, _, parked in kitconf.PROJECTS if parked]
NAV_LABELS = {c: label for c, _, label, _ in kitconf.AREAS + kitconf.PROJECTS if label}
PRIVATE_AREAS = kitconf.PRIVATE_AREAS
OWNER = kitconf.OWNER                       # "only you can move this" (needs inbox · board)
OTHERS = kitconf.OTHERS                     # other owners: agent · another person

# ── companion files per area / project folder (first existing wins) ─────────
# {code} = the folder's area code / project name
HTML_PUBLISH = kitconf.HTML_PUBLISH         # raw .html (+ .js/.css/.json) published as-is, opt-in by dir glob
RES_SPEC     = ["res.md", "res/res.md"]
TODO_SPEC    = ["todo_{code}.md", "todo.md"]
NOTES_SPEC   = ["notes_{code}.md", "notes.md", "{code}.md"]
TAB_HOME     = kitconf.TAB_HOME             # `tab_home` in onething.toml: area -> page a top-tab click always lands on
REF_SPEC     = ["ref.md", "README.md"]      # project entry page
LANDING_SPEC = ["index.md", "README.md", "notes_{code}.md", "{code}.md",
                "AGENTS.md", "todo_{code}.md"]


# ── the todo format (docs/md-spec.md § 3-4) ─────────────────────────────────
# section order in every todo_*.md · 🏔️ always present (may be empty) · domain
# sections sit between 🔵 and ✔️
TODO_SECTIONS = ["🏔️", "⏳", "👀", "📆", "🔵", "✔️", "💭"]   # 💭 = someday/maybe, bottom, optional
EVAL_SECTION  = "👀"                     # review column: built -> 👀 with `- [ ] <owner> …` boxes -> all [x] -> todo_tidy -> ✔️
EVAL_CAP      = 5                        # ≤ 5 visible 👀 per area (batch reviews)
IDEA_SECTION  = "💭"                     # small idea -> `## 💭` · never counts as open
FINITE_MAX    = 3                        # 🏔️ milestones ≤ 3 active per area -> finish -> pull next
TODO_RETIRED  = ["‼️", "▶"]              # old section names, still parsed -> treated as 🔵 ‼️
TODO_MODS     = {"‼️": "more important than ❗ (strength)", "⭐": "long-term impact, not urgent",
                 "⏰": "deadline (@date)", "🔥": "⭐+⏰", "👀": "legacy marker -> `## 👀` column + boxes",
                 "🧠": "vague -> needs a planning session", "🧪": "hands-on test at a device"}
WIP_EXEMPT    = "👀"                     # legacy 👀 lines in ⏳ don't count against the ⏳ cap
ACCEPT        = "🫴"                     # "your turn": built, waits on the owner's verdict
NEEDS_KINDS   = [(ACCEPT, "accept"), ("💬", "Q"), ("🧪", "device test"), ("🧠", "plan")]
HABIT_HEAD    = "🔁"                     # `- 🔁` line in a todo's `## ⏳` = ongoing habit, never done


# ── emoji rendering helpers (CLI display) ──────────────────────────────────
_VS16, _ZWJ, _KEYCAP = "️", "‍", "⃣"
_EMOJI_MOD = {_VS16, _ZWJ, _KEYCAP}                  # VS16, ZWJ, keycap combiner


def is_emoji_char(c):
    """True for emoji bases + their modifiers (VS16/ZWJ/keycap/skin/regional)."""
    o = ord(c)
    return (
        0x1F000 <= o <= 0x1FAFF      # astral emoji (pictographs, faces, symbols)
        or 0x2600 <= o <= 0x27BF     # misc symbols + dingbats
        or 0x2B00 <= o <= 0x2BFF     # stars + extra arrows
        or 0x2300 <= o <= 0x23FF     # clocks / hourglass
        or 0x2190 <= o <= 0x21FF     # arrows
        or 0x25A0 <= o <= 0x25FF     # geometric shapes
        or 0x2900 <= o <= 0x297F     # supplemental arrows-B
        or o in (0x203C, 0x2049, 0x2122, 0x2139)   # ‼ ⁉ ™ ℹ
        or 0x1F1E6 <= o <= 0x1F1FF   # regional indicators
        or 0x1F3FB <= o <= 0x1F3FF   # skin-tone modifiers
        or c in _EMOJI_MOD
    )


def pad_emoji(s):
    """Insert a space after an emoji cluster glued to the next visible char, so
    narrow/VS16 emoji don't overlap in the terminal. Display-only — never write
    the result to a file."""
    res = []
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if not is_emoji_char(c) or c in _EMOJI_MOD:
            res.append(c)
            i += 1
            continue
        res.append(c)        # emoji base; swallow its modifiers / ZWJ-joined parts
        i += 1
        had_vs16 = False
        while i < n and (s[i] in _EMOJI_MOD or 0x1F3FB <= ord(s[i]) <= 0x1F3FF
                         or (res[-1] == _ZWJ and is_emoji_char(s[i]))):
            if s[i] == _VS16:
                had_vs16 = True
            res.append(s[i])
            i += 1
        # VS16 emoji render 2-wide but advance the cursor 1 -> pad before a glued char
        if i < n and not s[i].isspace() and (s[i] not in "])}" or had_vs16):
            res.append(" ")
    return "".join(res)

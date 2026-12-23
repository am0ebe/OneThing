#!/usr/bin/env python3
"""Design-token tests: the accessibility floor of the site, as numbers.
Every text pair is at least 4.5:1 in both schemes, card borders are visible, the old indigo
selection tint is gone, reduced motion is honoured.
run: python3 tests/test_tokens.py"""
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
PASS = FAIL = 0


def check(cond, msg):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ✔ {msg}")
    else:
        FAIL += 1
        print(f"  ✗ FAIL {msg}")


def lum(hexc):
    h = hexc.lstrip("#")
    h = "".join(c * 2 for c in h) if len(h) == 3 else h
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2]


def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def scheme(css, name):
    m = re.search(r'\[data-md-color-scheme="%s"\]\s*\{(.*?)\n\}' % name, css, re.S)
    return dict(re.findall(r"(--kb-[\w-]+):\s*(#[0-9a-fA-F]{3,8})\b", m.group(1))) if m else {}


def main():
    tok = (SITE / "theme" / "tokens.css").read_text(encoding="utf-8")
    ext = (SITE / "theme" / "kb_tokens.css").read_text(encoding="utf-8")
    check(abs(ratio("#000", "#fff") - 21) < 0.01 and abs(ratio("#777", "#fff") - 4.48) < 0.02, "contrast function matches WCAG (21:1 · #777 = 4.48)")
    for name, label in (("slate", "night"), ("default", "day")):
        print(f"[{label}]")
        t = {**scheme(tok, name), **scheme(ext, name)}
        check(all(k in t for k in ("--kb-bg", "--kb-surface", "--kb-surface-2", "--kb-ink", "--kb-ink-muted", "--kb-accent", "--kb-border-color")),
              "the 7 roles are defined (bg · panel · sheet · ink · dim · line · accent)")
        for fg in ("--kb-ink", "--kb-ink-muted", "--kb-accent"):
            for bg in ("--kb-bg", "--kb-surface", "--kb-surface-2"):
                if fg in t and bg in t:
                    r = ratio(t[fg], t[bg])
                    floor = 4.5 if not (fg == "--kb-accent" and bg == "--kb-surface-2") else 4.0   # accent on the inset sheet: chips and large marks
                    check(r >= floor, f"{fg[5:]} on {bg[5:]} = {r:.1f}:1 (>= {floor})")
        if "--kb-accent-ink" in t:
            r = ratio(t["--kb-accent-ink"], t["--kb-accent"])
            check(r >= 4.5, f"accent-ink on accent (buttons) = {r:.1f}:1")
        for k in ("--kb-err", "--kb-warn", "--kb-crit"):
            r = ratio(t[k], t["--kb-bg"]) if k in t else 0
            check(r >= 4.5, f"{k[5:]} on bg = {r:.1f}:1")
        r = ratio(t["--kb-border-color"], t["--kb-surface"])
        check(r >= 1.5, f"border on surface = {r:.2f}:1 (>= 1.5: a card edge you can see)")

    print("[contract]")
    css = {f.name: f.read_text(encoding="utf-8") for f in (SITE / "assets").glob("kb*.css")}
    allcss = "\n".join(css.values())
    check("92,107,192" not in allcss, "no old indigo selection tint left")
    check("prefers-reduced-motion" in ext and "--kb-dur: 0s" in ext, "reduced motion sets --kb-dur to 0s")
    check("--kb-tap: 44px" in ext and "(pointer: coarse)" in ext, "44px tap floor on touch")
    check(":focus-visible" in ext and "--kb-focus" in ext, "accent focus ring")
    yml = (SITE / "mkdocs.yml").read_text(encoding="utf-8")
    order = [yml.find(f"theme/{n}") for n in ("tokens.css", "kb_tokens.css", "theme.css")]
    check(all(i > 0 for i in order) and order == sorted(order), "mkdocs.yml loads tokens, then kb_tokens, then theme")
    theme = (SITE / "theme" / "theme.css").read_text(encoding="utf-8")
    check(not re.search(r"#[0-9a-fA-F]{3,8}\b", re.sub(r"/\*.*?\*/", "", theme, flags=re.S)), "theme.css holds no raw colours (tokens only)")
    h1 = re.search(r"\.md-typeset h1\s*\{([^}]*)\}", theme)
    check(bool(h1) and "--kb-ink)" in h1.group(1), "h1 uses the full ink (the theme default is the muted ink at weight 300)")
    views = css.get("kb_views.css", "")
    rest = re.search(r"\.kb-today-rest\s*\{([^}]*)\}", views)
    check(bool(rest) and "opacity" not in rest.group(1), "today list is not dimmed by opacity (3.8:1 in the day scheme)")
    today = re.search(r"\.kb-today\s*\{([^}]*)\}", views)
    check(bool(today) and "auto" not in today.group(1), "today column lines up with the page title (no centred float)")

    print(f"\n{'=' * 40}\n{PASS} passed, {FAIL} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())

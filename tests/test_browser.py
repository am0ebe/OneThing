#!/usr/bin/env python3
"""Browser test - the bundled demo, built for real, served by kbserve, driven in headless Chromium.

Why: the other tests prove the build and the scripts (jsdom). None of them proves that a real browser can
use the result: that every page loads without a script error, fits a phone, that the keys, the board,
ticking a box and capturing a note work end to end, and that a plugin's page and script arrive.

What: copies demo/ to a temp folder (your files are never touched), adds a small plugin, builds with
mksite, serves on 127.0.0.1 (free port) and checks, on a desktop and a phone viewport:
  every page loads: no script error, no failed js / css / image, no sideways scroll at 390 px
  palette: `/` opens it, a name jumps to the page, full text finds a word
  board: cards keep their spot between tabs · today: the one thing is there · map: a drawn canvas
  tick a box on the page -> the md file changes · capture -> one new line in inbox.md, once
  plugin: its page, its tab and its script are on the site

Needs (nothing is downloaded; without them the test is skipped with a notice, rc 0):
  ONETHING_TEST_VENV   a venv with mkdocs-material (after one `onething build`: <work>/.venv)
  ONETHING_BROWSER_PY  a python that has playwright + a Chromium it can launch
                       (python3 -m venv ~/.cache/pw && ~/.cache/pw/bin/pip install playwright &&
                        ~/.cache/pw/bin/playwright install chromium)

Run:  ONETHING_TEST_VENV=... ONETHING_BROWSER_PY=~/.cache/pw/bin/python python3 tests/test_browser.py
      ONETHING_SHOTS=<dir> keeps screenshots of today, board and the phone view (invented demo data).
Exit: 0 all pass or skipped - 1 failure.
"""
import glob
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
BIN = REPO / "bin"


def skip(why: str):
    print(f"~ test_browser skipped ({why})")
    sys.exit(0)


VENV = os.environ.get("ONETHING_TEST_VENV", "")
if not (VENV and (Path(VENV).expanduser() / "bin" / "mkdocs").exists()):
    skip("no MkDocs venv: ONETHING_TEST_VENV=<venv with mkdocs-material>")
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    py = os.environ.get("ONETHING_BROWSER_PY", "")
    if py and Path(py).expanduser().exists() and not os.environ.get("_ONETHING_BROWSER_REEXEC"):
        os.environ["_ONETHING_BROWSER_REEXEC"] = "1"
        py = str(Path(py).expanduser())
        os.execv(py, [py, __file__, *sys.argv[1:]])
    skip("no playwright: ONETHING_BROWSER_PY=<python that has playwright and a Chromium>")

PASS = FAIL = 0


def check(cond, msg):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  \033[32m✔\033[0m {msg}")
    else:
        FAIL += 1
        print(f"  \033[31m✘ {msg}\033[0m")


PLUGIN = '''def stage(ctx):
    (ctx.stage / "stats.md").write_text("# stats\\n\\nplugin page body\\n")

def tabs(ctx):
    return [("📈 stats", "stats.md")]

def assets(ctx):
    return [ctx.here / "stats.js"]
'''


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def build(tmp: Path):
    notes = tmp / "notes"
    shutil.copytree(REPO / "demo", notes)
    cfg = notes / "onething.toml"
    toml = cfg.read_text(encoding="utf-8").replace('work  = "~/.cache/onething-demo"', f'work  = "{tmp / "work"}"')
    toml = toml.replace('projects_dir = "pr"', 'plugins = ["../plug/stats.py"]\nprojects_dir = "pr"')
    cfg.write_text(toml, encoding="utf-8")
    (tmp / "plug").mkdir()
    (tmp / "plug" / "stats.py").write_text(PLUGIN, encoding="utf-8")
    (tmp / "plug" / "stats.js").write_text("window.STATS_PLUGIN = 1;\n", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ONETHING_", "KBKIT_"))}
    env.update(ONETHING_CONFIG=str(cfg), ONETHING_VENV=str(Path(VENV).expanduser()), NO_COLOR="1")
    r = subprocess.run([sys.executable, str(BIN / "mksite"), "--no-verify"], env=env, capture_output=True, text=True, timeout=900)
    if r.returncode != 0:
        print((r.stdout + r.stderr)[-1500:])
        sys.exit("❌ demo build failed")
    r = subprocess.run([sys.executable, str(BIN / "mksite"), "--edit-token"], env=env, capture_output=True, text=True, timeout=60)
    token = (tmp / "work" / "edit_token").read_text().strip()
    return notes, env, token


def serve(env: dict):
    port = free_port()
    log = open(os.devnull, "w")
    proc = subprocess.Popen([sys.executable, str(BIN / "kbserve.py"), f"127.0.0.1:{port}"], env=env, stdout=log, stderr=log)
    base = f"http://127.0.0.1:{port}/"
    for _ in range(150):
        try:
            urllib.request.urlopen(base, timeout=1)
            return proc, base
        except OSError:
            time.sleep(0.1)
    proc.kill()
    sys.exit("❌ kbserve did not come up")


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="onething-browser-")).resolve()
    proc = None
    try:
        t0 = time.time()
        notes, env, token = build(tmp)
        site = tmp / "work" / "site"
        pages = sorted(p.relative_to(site).as_posix() for p in site.rglob("*.html") if p.name != "404.html")
        print(f"[build] demo -> {len(pages)} pages in {time.time() - t0:.0f}s")
        proc, B = serve(env)
        shots = Path(os.environ["ONETHING_SHOTS"]).expanduser() if os.environ.get("ONETHING_SHOTS") else None
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
        chrome = glob.glob(str(Path.home() / ".cache/ms-playwright/chromium-*/chrome-linux*/chrome"))
        with sync_playwright() as p:
            try:
                br = p.chromium.launch(args=["--no-sandbox"])
            except Exception:                        # noqa: BLE001  playwright newer than the cached browser: use that one
                if not chrome:
                    raise
                br = p.chromium.launch(executable_path=sorted(chrome)[-1], args=["--no-sandbox"])

            csp_v = []                     # every page of the run is watched: one blocked script = the policy broke a feature

            def ctx(width, height, phone=False):
                c = br.new_context(viewport={"width": width, "height": height}, is_mobile=phone, has_touch=phone,
                                   device_scale_factor=2 if phone else 1)
                pg = c.new_page()
                errs, bad = [], []
                pg.on("pageerror", lambda e: errs.append(str(e)))
                pg.on("console", lambda m: csp_v.append(f"{pg.url[len(B):]}: {m.text[:200]}") if "Content Security Policy" in m.text else None)
                pg.on("response", lambda r: bad.append(f"{r.status} {r.url[len(B):]}") if r.status >= 400 and r.url.startswith(B)
                      and not r.url.endswith("favicon.ico") else None)
                return c, pg, errs, bad

            def go(pg, rel, wait=350):
                pg.goto(B + rel)
                pg.wait_for_function("document.readyState == 'complete'")
                pg.wait_for_timeout(wait)

            print("\n[every page: desktop 1400 px]")
            c, pg, errs, bad = ctx(1400, 900)
            titles = 0
            for rel in pages:
                go(pg, rel, 120)
                titles += bool(pg.title())
            check(titles == len(pages), f"all {len(pages)} pages load with a title ({titles})")
            check(not errs, f"no script error on any page {errs[:2]}")
            check(not bad, f"no failed js / css / image request {bad[:3]}")

            print("\n[palette · keys]")
            go(pg, "home/todo_home.html")
            pg.keyboard.press("/")
            pg.wait_for_timeout(350)
            check(pg.is_visible("#kbp-input"), "/ opens the palette")
            pg.keyboard.type("spanish")
            pg.wait_for_timeout(400)
            pg.keyboard.press("Enter")
            pg.wait_for_timeout(900)
            check(pg.url.endswith("learn/spanish.html"), f"typing a file name + Enter jumps there ({pg.url[len(B):]})")
            word = next(w for w in (notes / "home" / "budget.md").read_text(encoding="utf-8").split() if len(w) > 6 and w.isalpha())
            pg.keyboard.press("Shift+F")
            pg.wait_for_timeout(350)
            pg.keyboard.type(word)
            pg.wait_for_timeout(1200)
            res = pg.inner_text("#kbp-results") if pg.query_selector("#kbp-results") else ""
            check("budget" in res.lower(), f"full text: a word from budget.md ('{word}') finds that page")
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(200)
            check(not pg.is_visible("#kbp-input"), "Esc closes the palette")

            print("\n[board · today · map]")
            go(pg, "board.html", 600)
            spots = {}
            tabs = pg.evaluate("[...document.querySelectorAll('.kb-sw-t button[data-p]')].map(b => b.dataset.p)")
            for t in tabs:
                pg.click(f'.kb-sw-t button[data-p="{t}"]')
                pg.wait_for_timeout(150)
                spots[t] = pg.evaluate("""() => [...document.querySelectorAll('.kb-sw-p:not([hidden]) .kb-homes .kb-c')]
                    .filter(c => c.offsetParent).map(c => { const r = c.getBoundingClientRect();
                      return [Math.round(r.x + scrollX), Math.round(r.y + scrollY), Math.round(r.height), c.scrollHeight - c.clientHeight]; })""")
            first = spots[tabs[0]] if tabs else []
            moved = next(((t, a, b) for t, v in spots.items() for a, b in zip(v, first) if abs(a[0] - b[0]) > 1 or abs(a[1] - b[1]) > 1), None)
            check(len(tabs) >= 4 and len(first) >= 4, f"board: {len(tabs)} tabs, {len(first)} home cards")
            check(moved is None and all(len(v) == len(first) for v in spots.values()),
                  f"every card keeps its spot on every tab (first moved: {moved})")
            check(len({h for v in spots.values() for _, _, h, _ in v}) == 1 and all(cut <= 1 for v in spots.values() for *_, cut in v),
                  "closed cards share one height and nothing is cut off inside")
            if shots:
                pg.locator(".md-content").screenshot(path=str(shots / "board_desk.png"))
            go(pg, "today.html", 500)
            one = pg.evaluate("(document.querySelector('.kb-today-one') || {}).textContent") or ""
            check(len(one.strip()) > 3, f"today: the one thing is there ({one.strip()[:40]!r})")
            sizes = pg.evaluate("""() => { const o = document.querySelector('.kb-today-one'), r = document.querySelector('.kb-today-rest');
                return [parseFloat(getComputedStyle(o).fontSize), r ? parseFloat(getComputedStyle(r).fontSize) : 0]; }""")
            check(sizes[0] > sizes[1] > 0, f"... and it is visibly the biggest line ({sizes[0]} px over {sizes[1]} px)")
            if shots:
                pg.locator(".md-content").screenshot(path=str(shots / "today_desk.png"))
            go(pg, "map.html", 900)
            ink = pg.evaluate("""() => { const c = document.querySelector('.kb-map canvas'); if (!c) return -1;
                const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
                for (let i = 3; i < d.length; i += 4 * 97) if (d[i]) n++; return n; }""")
            check(ink > 20, f"map: a canvas with something drawn on it ({ink} sampled pixels set)")
            check(not errs and not bad, f"no script error / failed request in these flows {(errs + bad)[:2]}")

            print("\n[plugin page · tab · script]")
            go(pg, "stats.html")
            check("plugin page body" in pg.inner_text(".md-content"), "the plugin's page is on the site")
            check(pg.evaluate("window.STATS_PLUGIN === 1"), "the plugin's script ran on it")
            go(pg, "board.html")
            check(pg.evaluate("window.STATS_PLUGIN === 1") and pg.evaluate("!!document.querySelector('a[href$=\"stats.html\"]')"),
                  "... and on every other page · the overview tab links the plugin page")
            c.close()

            print("\n[write: tick a box, capture a note (edit token)]")
            c, pg, errs, bad = ctx(1200, 900)
            pg.goto(B + f"index.html#kbtoken={token}")
            pg.wait_for_timeout(600)
            todo = notes / "home" / "todo_home.md"
            line = "🙋 use it once at the supermarket"
            go(pg, "home/todo_home.html", 800)
            xy = pg.evaluate("""(want) => { const li = [...document.querySelectorAll('li.task-list-item')].find(l => l.textContent.includes(want));
                if (!li) return null; li.scrollIntoView({block: 'center'});
                const s = li.querySelector('.task-list-indicator'), r = s.getBoundingClientRect(), c = getComputedStyle(s, '::before');
                return [r.left + (parseFloat(c.left) || 0) + (parseFloat(c.width) || 16) / 2, r.top + (parseFloat(c.top) || 0) + (parseFloat(c.height) || 16) / 2]; }""",
                             "use it once at the supermarket")
            check(xy is not None and f"- [ ] {line}" in todo.read_text(encoding="utf-8"), "the open box is on the page and in the file")
            if xy:
                pg.mouse.click(xy[0], xy[1])
                pg.wait_for_timeout(1500)
            after = todo.read_text(encoding="utf-8")
            check(f"- [x] {line}" in after and f"- [ ] {line}" not in after, "click the box on the page -> `- [x]` in the md file")
            inbox = notes / "inbox.md"
            n0 = inbox.read_text(encoding="utf-8").count("\n")
            go(pg, "learn/spanish.html", 800)        # a fresh page: the tick above started a rebuild + reload of that one
            pg.keyboard.press("<")
            pg.wait_for_timeout(400)
            check(pg.is_visible("#kb-capture textarea"), "< opens the capture box")
            pg.keyboard.type("browser test note")
            pg.evaluate("""() => { const t = document.querySelector('#kb-capture textarea');
                for (let i = 0; i < 2; i++) t.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true})); }""")
            pg.wait_for_timeout(1000)
            txt = inbox.read_text(encoding="utf-8")
            check(txt.count("browser test note") == 1 and txt.count("\n") == n0 + 1, "ctrl+Enter twice (a double tap) -> exactly one new line in inbox.md")
            check(not errs, f"no script error while writing {errs[:2]}")
            c.close()

            # writing without a token (a visitor from another machine) is refused: tests/test_kbserve.py holds that check

            print("\n[every page: phone 390 px]")
            c, pg, errs, bad = ctx(390, 800, phone=True)
            wide = []
            for rel in pages:
                go(pg, rel, 120)
                ov = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                if ov > 1:
                    wide.append(f"{rel} +{ov}px")
            check(not wide, f"no page scrolls sideways at 390 px {wide[:4]}")
            check(not errs and not bad, f"no script error / failed request on the phone {(errs + bad)[:2]}")
            go(pg, "today.html", 500)
            check(pg.is_visible(".kb-today-one"), "phone: today's one thing is visible")
            if shots:
                pg.screenshot(path=str(shots / "today_phone.png"))
            go(pg, "board.html", 600)
            small = pg.evaluate("""() => [...document.querySelectorAll('.kb-sw-t button[data-p]')].map(b => b.getBoundingClientRect())
                .filter(r => r.width && (r.height < 43.5)).length""")
            check(small == 0, f"phone: every board tab is a 44 px touch target ({small} smaller)")
            if shots:
                pg.screenshot(path=str(shots / "board_phone.png"))
            print("\n[content security policy]")
            check(not csp_v, f"whole run, desktop + phone: nothing of ours is blocked ({csp_v[:3]})")
            got = pg.evaluate("""() => { const s = document.createElement('script'); s.textContent = 'window.__p1 = 1'; document.head.appendChild(s);
                const d = document.createElement('div'); d.innerHTML = '<img src="/nope.png" onerror="window.__p2 = 1"><a href="javascript:window.__p3 = 1">x</a>';
                document.body.appendChild(d); d.querySelector('a').click();
                return new Promise(r => setTimeout(() => r([window.__p1, window.__p2, window.__p3]), 700)); }""")
            check(got == [None, None, None] and len(csp_v) >= 3, f"a script that reaches the page anyway does not run: inline, onerror=, javascript: ({got}, {len(csp_v)} blocks logged)")
            c.close()
            br.close()
    finally:
        if proc:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{PASS} pass · {FAIL} fail")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())

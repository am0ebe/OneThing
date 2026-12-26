"""csp — the Content-Security-Policy kbserve sends with every html page.

Second fence behind the markdown hook, which already strips scripts and handlers from rendered notes.
Should a shape slip past it, the browser still must not run it: inline handlers and `javascript:` urls
never run under this policy, and an inline <script> runs only if it is one the kit wrote:
  - the theme's own (= the inline scripts of 404.html, a page without any note text)
  - a plain `location.replace("page.html")` redirect (the same shape the hook keeps)
Each is allowed by its sha256, so there is no 'unsafe-inline' and no nonce to rewrite into static files.

Pages published as-is (`html_publish` in onething.toml) are your own programs: they keep inline scripts.
ONETHING_CSP = enforce (default) · report (browser logs, blocks nothing) · off
"""
from __future__ import annotations

import base64
import hashlib
import re
from pathlib import Path

import kitconf

_INLINE = re.compile(r"<script\b((?:[^>\"']|\"[^\"]*\"|'[^']*')*)>(.*?)</script\s*>", re.S | re.I)
_JS_TYPE = re.compile(r"""\stype\s*=\s*["']?\s*([^"'\s>]*)""", re.I)
_HAS_SRC = re.compile(r"""\ssrc\s*=""", re.I)
_JS_TYPES = {"", "module", "text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript"}
_SAFE_URL = r'"(?:https?://|\.{0,2}/|#)?[\w.~%/#=&?:@+-]*"'
OWN_JS = re.compile(r"location\.replace\(" + _SAFE_URL + r"(?:\s*\+\s*(?:location\.hash|"     # = _OWN_JS in site/hooks/kb_md.py
                    r'\(/\^#\(c=\)\?card-/\.test\(location\.hash\) \? location\.hash : "#v=cards"\)))?\);?')
_MD_SCOPE = re.compile(r'^__md_scope=new URL\("(?:\.|/|\.\.(?:/\.\.)*)",location\)')     # the one theme script that differs by page depth
REST = ("default-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com", "img-src 'self' data: blob: https: http:",
        "media-src 'self' data: blob: https: http:", "connect-src 'self'", "worker-src 'self' blob:",
        "frame-src 'self' https:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'")


def inline_scripts(html: str) -> list[str]:
    """bodies of the inline scripts a browser would run (no src, a js type or none) · data blocks don't count."""
    out = []
    for attrs, body in _INLINE.findall(html):
        t = _JS_TYPE.search(attrs)
        if not _HAS_SRC.search(attrs) and body.strip() and (t.group(1).lower() if t else "") in _JS_TYPES:
            out.append(body)
    return out


def _theme_key(js: str) -> str:
    return _MD_SCOPE.sub('__md_scope=new URL("@",location)', js, count=1)


def theme_scripts(html404: str) -> frozenset:
    return frozenset(_theme_key(b) for b in inline_scripts(html404))


def policy(html: str, theme: frozenset, raw: bool = False) -> str:
    if raw:
        src = ["'self'", "'unsafe-inline'"]
    else:
        ok = {b for b in inline_scripts(html) if _theme_key(b) in theme or OWN_JS.fullmatch(b.strip())}
        src = ["'self'"] + sorted("'sha256-" + base64.b64encode(hashlib.sha256(b.encode("utf-8")).digest()).decode() + "'" for b in ok)
    return "; ".join((*REST, "script-src " + " ".join(src)))


def raw_page(rel: str, html: str = "") -> bool:
    """published as-is (its folder matches html_publish) and not rendered from a note: a `mock/x.md` lands in
    the same folder, but the theme's scripts mark it -> normal policy."""
    d = rel.rpartition("/")[0]
    return (any(kitconf.glob_re(g).match(d) for g in kitconf.HTML_PUBLISH)
            and not any(_MD_SCOPE.match(b) for b in inline_scripts(html)))


class Policies:
    """policy per built html file, cached by mtime · any error -> the strictest one (no inline script at all)."""

    def __init__(self, site: Path):
        self.site, self._c = site, {}

    def _get(self, fp: Path, make, dep: int = 0):
        mt = (fp.stat().st_mtime_ns, dep)
        if self._c.get(fp, (None,))[0] != mt:
            if len(self._c) > 5000:
                self._c.clear()
            self._c[fp] = (mt, make(fp.read_text(encoding="utf-8", errors="replace")))
        return self._c[fp][1]

    def for_file(self, fp: Path) -> str:
        """fp = what the url maps to · a folder -> its index.html · a miss -> 404.html (that is what gets sent)."""
        try:
            t404 = self.site / "404.html"
            theme = self._get(t404, lambda t: (theme_scripts(t), policy(t, theme_scripts(t)))) if t404.is_file() else (frozenset(), "")
            fp = fp / "index.html" if fp.is_dir() else fp
            if fp == t404 or not fp.is_file():
                return theme[1] or policy("", frozenset())
            rel = fp.resolve().relative_to(self.site.resolve()).as_posix()
            # 404.html's mtime counts too: a page asked mid-rebuild (old theme set) must not keep a too strict policy
            return self._get(fp, lambda t: policy(t, theme[0], raw_page(rel, t)), t404.stat().st_mtime_ns if t404.is_file() else 0)
        except (OSError, ValueError):
            return policy("", frozenset())

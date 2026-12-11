/* daynight.js — first visit follows the clock, then the header toggle wins forever.

   MkDocs-Material owns the color scheme and persists it via __md_set("__palette"),
   which stores under a SCOPED key: <site-root pathname> + ".__palette" (e.g.
   "/.__palette"). One key for the whole site → the toggle is global, not per page.

   Only when Material has nothing stored yet do we seed its own key from the
   clock (via its own __md_get/__md_set, defined by the inline <head> script, so the
   key is always right). Any click → Material persists it → we never touch it again.

   Window: day = [DAY_START, DAY_END) in 24h local time. */
(function () {
  "use strict";
  var DAY_START = 7, DAY_END = 19;
  try {
    ["__palette", "kb_pal_manual", "kb_theme"].forEach(function (k) { localStorage.removeItem(k); });  // legacy keys
    if (typeof __md_get !== "function" || __md_get("__palette")) return;
    var h = new Date().getHours(), day = h >= DAY_START && h < DAY_END;
    // palette order in mkdocs.yml: index 0 = slate (dark), index 1 = default (light)
    var p = { index: day ? 1 : 0,
              color: { media: "", scheme: day ? "default" : "slate", primary: "indigo", accent: "indigo" } };
    __md_set("__palette", p);
    for (var k in p.color) document.body.setAttribute("data-md-color-" + k, p.color[k]);
  } catch (e) {}
})();

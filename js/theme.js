/* Runs in <head> before paint: sets html[data-mode] (light|dark; ultra is dark on pure black via html[data-theme]) and html[data-motion]
   from saved settings so there is no flash of the wrong theme. */
(() => {
  "use strict";
  const html = document.documentElement;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  let theme = "system", motion = "full";
  try {
    const s = JSON.parse(localStorage.getItem("nt.settings") || "{}");
    if (s.appearance) {
      if (["system", "light", "dark", "ultra"].includes(s.appearance.theme)) theme = s.appearance.theme;
      if (s.appearance.motion === "reduced") motion = "reduced";
    }
  } catch { /* corrupt settings: fall back to defaults */ }
  function apply(t, m) {
    if (t) theme = t;
    if (m) motion = m;
    html.dataset.theme = theme;
    html.dataset.mode = theme === "system" ? (mq.matches ? "dark" : "light") : theme === "ultra" ? "dark" : theme;
    html.dataset.motion = motion;
  }
  mq.addEventListener("change", () => apply());
  apply();
  window.NT_applyTheme = apply;
})();

/* Runs in <head> before paint: sets html[data-mode] (light|dark), html[data-theme], html[data-motion]
   and, for colour themes and accents, the CSS anchors (--base, --ink, --card, --accent) from saved
   settings, so there is no flash of the wrong theme. NT_THEMES lives here because this runs first. */
(() => {
  "use strict";
  const html = document.documentElement;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  /* mode: the light/dark base a theme sits on. base/ink/card: the anchors every tone mixes from. */
  const THEMES = (window.NT_THEMES = {
    paper:     { name: "Paper",     mode: "light", base: "#f6f1e7", ink: "#2b2620", card: "#fffaf0", accent: "#b45309" },
    rose:      { name: "Rose",      mode: "light", base: "#fbf1f3", ink: "#3a1f27", card: "#fff8f9", accent: "#db2777" },
    solarized: { name: "Solarized", mode: "light", base: "#fdf6e3", ink: "#073642", card: "#fffbee", accent: "#268bd2" },
    midnight:  { name: "Midnight",  mode: "dark",  base: "#0b1020", ink: "#e3e8f5", card: "#121a30", accent: "#7c9cff" },
    nord:      { name: "Nord",      mode: "dark",  base: "#2e3440", ink: "#eceff4", card: "#3b4252", accent: "#88c0d0" },
    forest:    { name: "Forest",    mode: "dark",  base: "#0f1a14", ink: "#e2eee5", card: "#16241c", accent: "#4ade80" },
  });
  const MODES = ["system", "light", "dark", "ultra"];
  const HEX = /^#[0-9a-f]{6}$/i;
  let theme = "system", motion = "full", accent = "";
  try {
    const s = JSON.parse(localStorage.getItem("nt.settings") || "{}");
    if (s.appearance) {
      if (MODES.includes(s.appearance.theme) || Object.prototype.hasOwnProperty.call(THEMES, s.appearance.theme)) theme = s.appearance.theme;
      if (s.appearance.motion === "reduced") motion = "reduced";
      if (HEX.test(s.appearance.accent || "")) accent = s.appearance.accent;
    }
  } catch { /* corrupt settings: fall back to defaults */ }

  /* Black or white text on the accent, whichever has the higher WCAG contrast ratio. */
  function onColor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#ffffff" : "#111111";
  }
  function apply(t, m, a) {
    if (t) theme = MODES.includes(t) || Object.prototype.hasOwnProperty.call(THEMES, t) ? t : "system";
    if (m) motion = m;
    if (a !== undefined) accent = HEX.test(a || "") ? a : "";
    const p = Object.prototype.hasOwnProperty.call(THEMES, theme) ? THEMES[theme] : null;
    html.dataset.theme = theme;
    html.dataset.mode = p ? p.mode : theme === "system" ? (mq.matches ? "dark" : "light") : theme === "ultra" ? "dark" : theme;
    html.dataset.motion = motion;
    const st = html.style;
    for (const k of ["--base", "--ink", "--card", "--glass", "--accent", "--on-accent"]) st.removeProperty(k);
    if (p) {
      st.setProperty("--base", p.base);
      st.setProperty("--ink", p.ink);
      st.setProperty("--card", p.card);
      st.setProperty("--glass", `color-mix(in oklab, ${p.card} 80%, transparent)`);
    }
    const acc = accent || (p ? p.accent : "");
    if (acc) { st.setProperty("--accent", acc); st.setProperty("--on-accent", onColor(acc)); }
    html.toggleAttribute("data-accent", !!acc);
  }
  mq.addEventListener("change", () => apply());
  apply();
  window.NT_applyTheme = apply;
})();

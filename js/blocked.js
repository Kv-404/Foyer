/* The page a blocked site lands on (background.js sends it here with ?u=<original address>).
   Shows which site, and how long the focus session has left; once blocking ends, offers the site again. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  /* the original address: everything after "?u=", encoded (tab watcher) or raw (network rule) */
  const raw = location.search.startsWith("?u=") ? location.search.slice(3) : "";
  let orig = null;
  for (const v of [raw, (() => { try { return decodeURIComponent(raw); } catch { return ""; } })()]) {
    try { const u = new URL(v); if (u.protocol === "https:" || u.protocol === "http:") { orig = u; break; } } catch { /* next */ }
  }
  const host = orig ? orig.hostname.replace(/^www\./, "") : "";
  let focus = null, block = null;

  const listedNow = () => !!host && !!block && Array.isArray(block.sites) && block.sites.some((d) => host === d || host.endsWith("." + d));
  function blockedNow() {
    if (!block || !block.on || !host) return !!block && !!block.on;
    const listed = (block.sites || []).some((d) => host === d || host.endsWith("." + d));
    if (!listed) return false;
    if (block.mode === "always") return true;
    return !!focus && focus.phase === "work" && !focus.paused && focus.endsAt > Date.now();
  }
  function paint() {
    const why = $("blocked-why"), left = $("blocked-left"), open = $("blocked-open");
    const name = host || "This site";
    const on = blockedNow();
    $("blocked-url").textContent = orig ? orig.href : "";
    // only offer a site that is on the user's own list; any web page can link here with any ?u=
    open.hidden = on || !orig || !listedNow();
    if (!on) { why.textContent = `${name} isn't blocked any more.`; left.textContent = ""; return; }
    if (block && block.mode === "always") { why.textContent = `${name} is blocked in Foyer.`; left.textContent = ""; return; }
    why.textContent = `${name} is blocked while you focus.`;
    const ms = focus ? focus.endsAt - Date.now() : 0;
    const s = Math.max(0, Math.ceil(ms / 1000));
    left.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)} left`;
  }
  $("blocked-back").onclick = () => chrome.tabs?.update({ url: "chrome://newtab/" });
  $("blocked-open").onclick = () => { if (orig) location.replace(orig.href); };
  if (typeof chrome !== "undefined" && chrome.storage) {
    chrome.storage.local.get(["focus", "block"]).then((v) => { focus = v.focus; block = v.block; paint(); });
    chrome.storage.onChanged.addListener((c) => { if (c.focus) focus = c.focus.newValue; if (c.block) block = c.block.newValue; paint(); });
  }
  setInterval(paint, 1000);
  paint();
})();

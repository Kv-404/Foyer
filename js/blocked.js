/* Where you end up when you cave. Gets ?u=<address> from background.js. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  /* everything after "?u=", encoded or raw depending on who sent you */
  const raw = location.search.startsWith("?u=") ? location.search.slice(3) : "";
  let whereYouWereGoing = null;
  for (const v of [raw, (() => { try { return decodeURIComponent(raw); } catch { return ""; } })()]) {
    try { const u = new URL(v); if (u.protocol === "https:" || u.protocol === "http:") { whereYouWereGoing = u; break; } } catch { /* nope, next */ }
  }
  const host = whereYouWereGoing ? whereYouWereGoing.hostname.replace(/^www\./, "") : "";
  let theTimer = null, theBouncer = null;

  const onTheNaughtyList = () => !!host && !!theBouncer && Array.isArray(theBouncer.sites) && theBouncer.sites.some((d) => host === d || host.endsWith("." + d));
  function stillGrounded() {
    if (!theBouncer || !theBouncer.on || !host) return !!theBouncer && !!theBouncer.on;
    const listed = (theBouncer.sites || []).some((d) => host === d || host.endsWith("." + d));
    if (!listed) return false;
    if (theBouncer.mode === "always") return true;
    return !!theTimer && theTimer.phase === "work" && !theTimer.paused && theTimer.endsAt > Date.now();
  }
  function showTheShame() {
    const what = $("blocked-what"), why = $("blocked-why"), left = $("blocked-left"), open = $("blocked-open");
    const name = host || "This site", on = stillGrounded(), timed = on && !(theBouncer && theBouncer.mode === "always");
    // only offer sites from your own list, anyone can link here with any ?u=
    open.hidden = on || !whereYouWereGoing || !onTheNaughtyList();
    open.textContent = `Open ${name}`;
    what.textContent = on ? `${name} is blocked` : `${name} isn't blocked`;
    left.hidden = !timed;
    if (timed) { const s = Math.max(0, Math.ceil(((theTimer ? theTimer.endsAt : 0) - Date.now()) / 1000)); left.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }
    why.textContent = timed ? "left in this session. It opens again after that." : on ? "It's on your list of blocked sites. You can change the list in Focus." : "";
  }
  $("blocked-back").onclick = () => chrome.tabs?.update({ url: "chrome://newtab/" });
  $("blocked-open").onclick = () => { if (whereYouWereGoing) location.replace(whereYouWereGoing.href); };
  if (typeof chrome !== "undefined" && chrome.storage) {
    chrome.storage.local.get(["focus", "block"]).then((v) => { theTimer = v.focus; theBouncer = v.block; showTheShame(); });
    chrome.storage.onChanged.addListener((c) => { if (c.focus) theTimer = c.focus.newValue; if (c.block) theBouncer = c.block.newValue; showTheShame(); });
  }
  setInterval(showTheShame, 1000);
  showTheShame();
})();

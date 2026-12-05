/* Runs first, in <head>. Brave and Chrome put a new tab's keyboard focus in their own address bar,
   never in the page, and a page cannot take it back. Two facts get around that:
   a tab that opens on a normal address starts with the focus in the page, and a tab that then
   goes back to the browser's own new-tab address keeps it. So, in ~50 ms, behind a blank screen:
     1. the new tab opens a fresh tab in its place, on this file's own address, and closes;
     2. that tab (focus now in the page) navigates itself to chrome://newtab, which is this page again;
     3. this copy, marked by step 2, boots and hands the focus to Foyer's search bar.
   The address bar ends up empty, as on any new tab, and Back has nothing extra in it. A short-lived
   "nt.reopen" stamp ({ s: stage, t: time, n: hops }) tells each copy which step it is; a hop cap
   stops any chance of a loop. A tab holding only the new tab page is not kept in "Reopen closed
   tab". Off when Settings → Search → "Start in Foyer's search bar" is off. Extension only. */
(() => {
  "use strict";
  const ext = typeof chrome !== "undefined" && !!(chrome.runtime && chrome.runtime.id && chrome.tabs);
  if (!ext || location.search || location.hash) return;
  const KEY = "nt.reopen", FRESH = 4000, MAX_HOPS = 4;
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && Date.now() - v.t < FRESH ? v : null; } catch { return null; } };
  const write = (s, n) => { try { localStorage.setItem(KEY, JSON.stringify({ s, t: Date.now(), n })); } catch {} };
  const clear = () => { try { localStorage.removeItem(KEY); } catch {} };
  const leave = () => { window.NT_LEAVING = true; document.documentElement.dataset.leaving = ""; }; // app.js boots nothing; nothing paints

  const st = read();
  // 3. the copy step 2 opened (or the hop cap was hit): stay, and take the focus
  if (st && (st.s === "back" || st.n >= MAX_HOPS)) { clear(); window.NT_REOPENED = true; return; }
  // 2. the fresh tab: go back to the browser's new-tab address, keeping the focus we now have
  if (st && st.s === "fresh") {
    leave();
    write("back", st.n + 1);
    try {
      chrome.tabs.getCurrent((t) => {
        if (chrome.runtime.lastError || !t) { write("back", MAX_HOPS); return location.reload(); }
        chrome.tabs.update(t.id, { url: "chrome://newtab/" }, () => {
          if (chrome.runtime.lastError) { write("back", MAX_HOPS); location.reload(); }
        });
      });
    } catch { write("back", MAX_HOPS); location.reload(); }
    return;
  }

  // 1. a new tab, in front, with the setting on: open the fresh tab in its place
  if (document.visibilityState !== "visible") return;
  let on = true;
  try {
    const s = JSON.parse(localStorage.getItem("nt.settings") || "{}");
    if (s && s.search && s.search.focus === false) on = false;
  } catch { /* corrupt settings: keep the default */ }
  if (!on) return;
  leave();
  const giveUp = () => { write("back", MAX_HOPS); location.reload(); }; // just show the page
  try {
    chrome.tabs.getCurrent((t) => {
      if (chrome.runtime.lastError || !t || t.id == null) return giveUp();
      write("fresh", 1);
      chrome.tabs.create({ url: location.pathname, windowId: t.windowId, index: t.index, active: true, pinned: !!t.pinned }, (n) => {
        if (chrome.runtime.lastError || !n) return giveUp();
        chrome.tabs.remove(t.id, () => void chrome.runtime.lastError);
      });
    });
  } catch { giveUp(); }
})();

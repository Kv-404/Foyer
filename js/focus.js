/* Runs first, in <head>. Brave and Chrome give a new tab's keyboard focus to their own address bar,
   never to the page, and a page cannot take it back. A tab the browser did not open as its
   "new tab" starts with the focus in the page, though. So this copy opens a fresh one in the same
   place and closes itself; that copy focuses Foyer's own search bar. A short-lived "nt.reopen"
   stamp tells the fresh copy it is the reopened one, so the address bar shows plain newtab.html.
   Re-navigating in place (location.replace) races the browser and loses about a third of the time;
   a fresh tab is deterministic. A tab holding only the new tab page is not kept in "Reopen closed
   tab", so nothing piles up there. Off when Settings → Search → "Start in Foyer's search bar" is off. */
(() => {
  "use strict";
  const ext = typeof chrome !== "undefined" && !!(chrome.runtime && chrome.runtime.id && chrome.tabs);
  if (!ext || location.search || location.hash) return;
  const STAMP = "nt.reopen";
  let stamp = 0;
  try { stamp = Number(localStorage.getItem(STAMP)) || 0; } catch { /* storage unavailable */ }
  if (stamp && Date.now() - stamp < 4000) {          // this is the fresh copy
    try { localStorage.removeItem(STAMP); } catch {}
    window.NT_REOPENED = true;
    return;
  }
  if (document.visibilityState !== "visible") return; // a background tab keeps nothing to focus
  let on = true;
  try {
    const s = JSON.parse(localStorage.getItem("nt.settings") || "{}");
    if (s && s.search && s.search.focus === false) on = false;
  } catch { /* corrupt settings: keep the default */ }
  if (!on) return;
  window.NT_LEAVING = true;                         // app.js boots nothing on this copy
  document.documentElement.dataset.leaving = "";    // and it paints nothing but the background
  const url = location.pathname;
  const mark = () => { try { localStorage.setItem(STAMP, String(Date.now())); } catch {} };
  const inPlace = () => { mark(); location.replace(url); };
  try {
    chrome.tabs.getCurrent((t) => {
      if (chrome.runtime.lastError || !t || t.id == null) return inPlace();
      mark();
      chrome.tabs.create({ url, windowId: t.windowId, index: t.index, active: true, pinned: !!t.pinned }, (n) => {
        if (chrome.runtime.lastError || !n) return inPlace();
        chrome.tabs.remove(t.id, () => void chrome.runtime.lastError);
      });
    });
  } catch { inPlace(); }
})();

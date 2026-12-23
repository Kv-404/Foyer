/* The most cursed file here, and it works. If you know what you're doing, close it.
   Browsers put a new tab's focus in the address bar and pages can't take it back. So, in ~50 ms:
     1. the new tab opens a fresh tab on our own address and closes itself;
     2. that one has focus in the page, and goes to chrome://newtab, keeping it;
     3. this copy starts up and hands the focus to our search bar.
   "nt.reopen" in localStorage remembers the step, and a hop cap stops it looping forever. */
(() => {
  "use strict";
  const ext = typeof chrome !== "undefined" && !!(chrome.runtime && chrome.runtime.id && chrome.tabs);
  if (!ext || location.search || location.hash) return;
  const STICKY_NOTE = "nt.reopen", STILL_WARM = 4000, MAX_HOPS_BEFORE_PANIC = 4;
  const readTheStamp = () => { try { const v = JSON.parse(localStorage.getItem(STICKY_NOTE) || "null"); return v && Date.now() - v.t < STILL_WARM ? v : null; } catch { return null; } };
  const stampIt = (s, n) => { try { localStorage.setItem(STICKY_NOTE, JSON.stringify({ s, t: Date.now(), n })); } catch {} };
  const burnTheStamp = () => { try { localStorage.removeItem(STICKY_NOTE); } catch {} };
  const getTheHellOut = () => { window.NT_LEAVING = true; document.documentElement.dataset.leaving = ""; }; // app.js skips this copy, nothing paints

  const st = readTheStamp();
  // step 3: we made it, take the focus
  if (st && (st.s === "back" || st.n >= MAX_HOPS_BEFORE_PANIC)) { burnTheStamp(); window.NT_REOPENED = true; return; }
  // step 2: go back to the new-tab address, focus in hand
  if (st && st.s === "fresh") {
    getTheHellOut();
    stampIt("back", st.n + 1);
    try {
      chrome.tabs.getCurrent((t) => {
        if (chrome.runtime.lastError || !t) { stampIt("back", MAX_HOPS_BEFORE_PANIC); return location.reload(); }
        chrome.tabs.update(t.id, { url: "chrome://newtab/" }, () => {
          if (chrome.runtime.lastError) { stampIt("back", MAX_HOPS_BEFORE_PANIC); location.reload(); }
        });
      });
    } catch { stampIt("back", MAX_HOPS_BEFORE_PANIC); location.reload(); }
    return;
  }

  // step 1: swap this tab for a fresh one
  if (document.visibilityState !== "visible") return;
  let on = true;
  try {
    const s = JSON.parse(localStorage.getItem("nt.settings") || "{}");
    if (s && s.search && s.search.focus === false) on = false;
  } catch { /* settings are fucked, use the default */ }
  if (!on) return;
  getTheHellOut();
  const fuckItShowThePage = () => { stampIt("back", MAX_HOPS_BEFORE_PANIC); location.reload(); }; // abort, just show the page
  try {
    chrome.tabs.getCurrent((t) => {
      if (chrome.runtime.lastError || !t || t.id == null) return fuckItShowThePage();
      stampIt("fresh", 1);
      chrome.tabs.create({ url: location.pathname, windowId: t.windowId, index: t.index, active: true, pinned: !!t.pinned }, (n) => {
        if (chrome.runtime.lastError || !n) return fuckItShowThePage();
        chrome.tabs.remove(t.id, () => void chrome.runtime.lastError);
      });
    });
  } catch { fuckItShowThePage(); }
})();

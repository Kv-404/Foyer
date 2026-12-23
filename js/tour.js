/* First-time setup, five quick steps. Every answer saves right away, quit halfway and you pick up there.
   If you already had Foyer you get one line at the bottom, once. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT || window.NT_LEAVING) return;
  const { el } = NT, html = document.documentElement;
  const isBrave = !!navigator.brave;
  const listOrNothing = (p) => { const v = NT.get(p); return Array.isArray(v) ? v : []; };
  const on = (k) => NT.get("sections." + k) === true;
  let root = null, now, foot, dots, at = 0, frozenShit = [], waitingForAYes = false;

  const btn = NT.kit.btn;
  const bigTitle = (title, say) => { const h = el("h2", null, title); h.tabIndex = -1; now.append(h); if (say) now.append(el("p", "su-say", say)); return h; };
  const nextBit = (title, ...kids) => { const b = NT.block(title, ...kids); now.append(b); return b; };
  const sameDamnSite = (a, b) => NT.hostOf(a.url) === NT.hostOf(b.url);

  /* Your bookmarks, as ideas for sites. */
  async function snoopThroughBookmarks() {
    if (typeof chrome === "undefined" || !chrome.bookmarks) return [];
    try {
      const [tree] = await chrome.bookmarks.getTree(), out = [], seen = new Set();
      const walk = (n) => { for (const c of n.children || []) { const u = c.url && NT.safeUrl(c.url), host = u && NT.hostOf(u); if (host && !seen.has(host)) { seen.add(host); out.push({ label: (c.title || host).trim().slice(0, 24) || host, url: u }); } if (c.children && out.length < 40) walk(c); } };
      const first = (tree.children || []).find((c) => c.id === "1") || (tree.children || [])[0];
      if (first) walk(first);
      return out.slice(0, 6);
    } catch { return []; }
  }

  const STEPS = [
    { id: "look", draw() {
      bigTitle("Welcome to Foyer", "A calm new tab that's yours. Change anything later.");
      const i = el("input", "input su-name");
      i.placeholder = "Your first name"; i.value = NT.get("profile.name") || ""; i.maxLength = 40; i.autocomplete = "off"; i.spellcheck = false;
      i.setAttribute("aria-label", "Your first name");
      i.oninput = () => NT.set("profile.name", i.value.trim().slice(0, 40));
      i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); okayNext(); } };
      now.append(i);
      nextBit("Mode", NT.modes());
      nextBit("Background", NT.backgrounds());
      return i;
    } },
    { id: "clock", draw() {
      bigTitle("Your clock", "Pick one. It sits above the greeting.");
      now.append(NT.clockStyles());
      const g = NT.choose({ label: "Hours", cls: "seg small", value: NT.get("appearance.hour12") === true, options: [{ value: false, label: "24-hour" }, { value: true, label: "12-hour" }], onPick: (v) => { NT.set("appearance.hour12", v); drawTheStep(true); } });
      nextBit("Beside it", NT.flipRow("Date", "", "layout.date"), NT.flipRow("Weather", "", "sections.weather"), NT.flipRow("Greeting", "", "layout.greeting"));
      now.append(g);
    } },
    { id: "feel", draw() {
      bigTitle("Your style", "Letters, colour and how much it moves.");
      nextBit("Font", NT.fontStyles());
      nextBit("Button colour", NT.highlights());
      const eff = Object.entries(window.NT_EFFECTS).map(([value, label]) => ({ value, label }));
      nextBit("Search bar and menus", NT.choose({ label: "Search bar and menus", cls: "seg small", value: NT.get("appearance.effect"), options: eff, onPick: (v) => NT.set("appearance.effect", v) }));
      nextBit("", NT.flipRow("Animations", "bouncy menus", "appearance.motion", (v) => NT.set("appearance.motion", v ? "full" : "reduced")));
    } },
    { id: "search", draw() {
      bigTitle("Search", "Type anything on the page and press Enter.");
      const words = (label, list, path) => nextBit(label, NT.choose({ label, cls: "words", value: NT.get(path), options: list, onPick: (v) => NT.set(path, v) }));
      words("Search with", Object.entries(NT_ENGINES).filter(([, e]) => e.url).map(([value, e]) => ({ value, label: e.name })), "search.engine");
      words("Ask button opens", [...Object.entries(NT_AI).map(([value, e]) => ({ value, label: e.name })), { value: "off", label: "No Ask button" }], "search.ai");
      const mac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
      nextBit("Bookmarks", NT.flipRow("Foyer's own bookmarks row", "", "sections.bookmarks"),
        el("p", "st-small", `Your bookmarks, tidy, along the top of this page. With it on you can hide the browser's own bar: press ${mac ? "\u2318 Shift B" : "Ctrl Shift B"}.`));
    } },
    { id: "page", last: true, async draw() {
      const h = bigTitle("Your page", "Tap what you use. Change it whenever you like.");
      const one = (p) => ({ label: p.label, url: p.url, img: NT.siteIcon(p.url, [32, 64]), isOn: () => listOrNothing("pins").some((x) => sameDamnSite(x, p)), flip: () => { const l = listOrNothing("pins"), i = l.findIndex((x) => sameDamnSite(x, p)); if (i >= 0) l.splice(i, 1); else l.push({ label: p.label, url: p.url }); NT.set("pins", l); if (!on("pins")) NT.set("sections.pins", true); } });
      const own = NT.kit.write({ label: "Another one", ph: "example.com", onAdd: (v) => {
        const u = NT.safeUrl(/^[a-z]+:\/\//i.test(v) ? v : "https://" + (/[.:]/.test(v) ? v : v + ".com")), host = u && NT.hostOf(u);
        if (!host || !host.includes(".")) return "That doesn't look like a website.";
        if (listOrNothing("pins").some((x) => NT.hostOf(x.url) === host)) return "That one's already there.";
        const parts = host.split("."), w = parts[Math.max(0, parts.length - 2)];
        NT.set("pins", [...listOrNothing("pins"), { label: w.charAt(0).toUpperCase() + w.slice(1), url: u }]);
        return "";
      } });
      const spot = el("div");
      nextBit("Sites you open every day", spot, own);
      nextBit("Tools", NT.switches());
      // your bookmarks first, then the usual suspects
      const mine = await snoopThroughBookmarks(), all = [...mine, ...NT_POPULAR.filter((p) => !mine.some((x) => sameDamnSite(x, p)))].slice(0, 12);
      if (h.isConnected) spot.append(NT.tiles(all.map(one), "sites"));
    },
      ask: () => (on("localhost") ? ["http://localhost/*", "http://127.0.0.1/*"] : []),
      after() {} },
  ];

  /* THE PANEL */
  function drawTheStep(quietly) {
    const S = STEPS[at];
    root.dataset.step = S.id;
    dots.replaceChildren(...STEPS.map((_, i) => { const d = el("i"); if (i <= at) d.dataset.on = ""; return d; }));
    dots.setAttribute("aria-label", `Step ${at + 1} of ${STEPS.length}`);
    now.replaceChildren();
    const first = S.draw();
    foot.replaceChildren(...(at ? [btn("Back", "btn ghost", () => { waitingForAYes = false; at--; drawTheStep(); })] : []), btn(S.last ? "Start using Foyer" : "Next", "btn", okayNext));
    now.scrollTop = 0;
    const f = first instanceof HTMLElement ? first : now.querySelector("h2");
    if (f) f.focus({ preventScroll: true });
    if (!quietly && !NT.calm()) now.animate([{ opacity: 0, transform: "translateX(14px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
    NT.store.set("tour", { step: S.id, v: 7 });
  }
  function okayNext() {
    const S = STEPS[at], go = () => { if (S.last) return close(); at++; drawTheStep(); };
    // ask inside the click, or no prompt
    const origins = NT.isExt && chrome.permissions && S.ask ? [...new Set(S.ask())] : [];
    if (!origins.length || waitingForAYes) { waitingForAYes = false; return go(); }
    // people miss the browser's question, so say it and let them skip
    waitingForAYes = true;
    const from = at, hint = setTimeout(() => { if (waitingForAYes && at === from) foot.prepend(el("p", null, "Your browser is asking if Foyer may read those pages. Choose Allow, or press Next again to skip it.")); }, 900);
    chrome.permissions.request({ origins }).catch(() => false).then((ok) => { clearTimeout(hint); S.after(ok); if (waitingForAYes && at === from) { waitingForAYes = false; go(); } });
  }
  function close() {
    if (!root) return;
    NT.store.set("tour", { done: true, v: 7 });
    NT.store.set("offer", "done");
    frozenShit.forEach((n) => { n.inert = false; });
    frozenShit = [];
    delete html.dataset.setup;
    root.remove();
    root = null;
    dispatchEvent(new Event("resize"));
    if (NT.search) NT.search.focus();
  }
  function open() {
    if (root) return;
    if (NT.settings && NT.settings.isOpen()) NT.settings.close();
    if (NT.sheet) NT.sheet.close();
    const o = document.querySelector(".offer");
    if (o) o.remove();
    waitingForAYes = false;
    root = el("section", "setup");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Set up Foyer");
    const top = el("header", "su-head");
    dots = el("div", "su-dots"); dots.setAttribute("role", "img");
    now = el("div", "su-now"); foot = el("footer", "su-foot");
    top.append(dots, btn("Skip setup", "su-skip", close));
    root.append(top, now, foot);
    // the page is just a preview here
    frozenShit = [...document.body.children].filter((n) => !n.inert && n.localName !== "script");
    frozenShit.forEach((n) => { n.inert = true; });
    document.body.append(root);
    html.dataset.setup = "";
    drawTheStep();
    dispatchEvent(new Event("resize"));
  }
  NT.tour = { open: () => { at = 0; open(); }, isOpen: () => !!root };

  /* YOU ALREADY HAD FOYER: one line, once */
  function oneLineThenShutUp() {
    const bar = el("aside", "offer"), end = () => { NT.store.set("offer", "done"); bar.remove(); };
    bar.setAttribute("aria-label", "New in Foyer");
    bar.append(el("span", null, "Foyer has a new look. Pick your clock, font and background?"), btn("Not now", "btn ghost", end), btn("Set it up", "btn", () => { end(); NT.tour.open(); }));
    document.body.append(bar);
  }

  const haveWeMet = NT.store.get("tour"), usedToKnowUs = !!NT.store.get("settings");
  // seen.demo: the website's demo has no old Foyer
  if (NT.fromOld && !NT.store.get("offer") && !(haveWeMet && haveWeMet.demo)) { NT.store.set("offer", "show"); if (!haveWeMet) NT.store.set("tour", { done: true, v: 7 }); }
  if (NT.store.get("offer") === "show") oneLineThenShutUp();
  else if (haveWeMet && haveWeMet.step) { at = Math.max(0, STEPS.findIndex((x) => x.id === haveWeMet.step)); open(); }
  else if (!haveWeMet && usedToKnowUs) NT.store.set("tour", { done: true, v: 7 });
  else if (!haveWeMet) {
    if (!isBrave) NT.set("search.engine", "google");
    NT.set("appearance.mode", "auto");
    if (NT.guessCountry() === "US") NT.set("weather.units", "imperial");
    NT.set("stocks.symbols", NT.homeMarket());
    NT.set("ports", [3000, 5173]);
    // 12 or 24 hours, whatever this computer uses
    try { if (new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12) NT.set("appearance.hour12", true); } catch { /* fuck it, 24 */ }
    open();
  }
})();

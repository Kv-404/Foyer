/* The boring glue: clock, greeting, site tiles, panels, boot. Loads after page.js. */
(() => {
  "use strict";
  if (window.NT_LEAVING) return; // focus.js is mid-trick, the next copy boots
  const { $, el } = NT;
  const pad = NT.pad;
  const busyTypingLeaveMeAlone = () => {
    const a = document.activeElement;
    return a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
  };
  const isTheDrawerOpen = () => !!(NT.settings && NT.settings.isOpen && NT.settings.isOpen());

  /* LOOK: theme.js does the work */
  const putOnSomethingNice = () => { window.NT_applyTheme(NT.get("appearance")); NT.emit("look"); };
  NT.on("settings", ({ path }) => { if (NT.touches(path, "appearance")) putOnSomethingNice(); });

  /* THE TOP BIT: date, time, weather, hello */
  const shoveEverythingAround = () => { const L = NT.get("layout") || {}, html = document.documentElement; html.toggleAttribute("data-no-greeting", L.greeting === false); html.toggleAttribute("data-no-date", L.date === false); };
  shoveEverythingAround();
  NT.on("settings", ({ path }) => { if (NT.touches(path, "layout")) shoveEverythingAround(); });
  const sayHiLikeYouMeanIt = (h) => (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
  const americanOrCorrect = /^en-US/i.test(navigator.language) ? "en-US" : "en-GB";
  const whatFuckingDayIsIt = (d, o) => d.toLocaleDateString(americanOrCorrect, o).replace(/,/g, "");
  /* WORLD CLOCKS: click the line to change them */
  const zones = $("zones"), zoneClocks = new Map();
  function whatTimeIsItOverThere(d) {
    const list = NT.get("sections.clocks") === true ? (NT.get("clocks") || []).slice(0, 4) : [], h12 = NT.get("appearance.hour12") === true;
    zones.hidden = !list.length;
    const today = d.toLocaleDateString("en-CA");
    zones.replaceChildren(...list.map((c) => {
      const k = c.tz + h12;
      try {
        if (!zoneClocks.has(k)) zoneClocks.set(k, [new Intl.DateTimeFormat(h12 ? "en-US" : "en-GB", { timeZone: c.tz, hour: h12 ? "numeric" : "2-digit", minute: "2-digit", hour12: h12 }), new Intl.DateTimeFormat("en-CA", { timeZone: c.tz })]);
        const [time, day] = zoneClocks.get(k), there = day.format(d), s = el("span", "zone");
        s.append(el("span", null, c.name), " ", el("b", null, time.format(d).toLowerCase()));
        if (there !== today) s.append(" ", el("small", null, there > today ? "tomorrow" : "yesterday"));
        return s;
      } catch { return el("span"); } // a time zone this browser has never heard of
    }));
  }
  zones.onclick = () => NT.settings.open("clocks");

  let lastMinuteWeCared = -1;
  function tickTockMotherfucker(forceAll) {
    if (document.hidden && !forceAll) return;
    const d = new Date(), h = d.getHours(), m = d.getMinutes();
    const h12 = NT.get("appearance.hour12"), secs = NT.get("appearance.seconds");
    const extra = [secs ? pad(d.getSeconds()) : "", h12 ? (h < 12 ? "am" : "pm") : ""].filter(Boolean).join(" ");
    if ($("ampm").textContent !== extra) $("ampm").textContent = extra;
    if (m === lastMinuteWeCared && !forceAll) return;
    lastMinuteWeCared = m;
    $("clock").replaceChildren(NT.clockFace(document.documentElement.dataset.clock, d, h12));
    $("clock").dateTime = `${pad(h)}:${pad(m)}`;
    const name = (NT.get("profile.name") || "").trim().slice(0, 40);
    $("hello").textContent = sayHiLikeYouMeanIt(h) + (name ? `, ${name}` : "");
    whatTimeIsItOverThere(d);
    $("date").replaceChildren(el("b", null, whatFuckingDayIsIt(d, { weekday: "long" })), el("span", null, whatFuckingDayIsIt(d, { day: "numeric", month: "long" })));
    $("now").title = `${h12 ? h % 12 || 12 : pad(h)}:${pad(m)}, ${whatFuckingDayIsIt(d, { weekday: "long", day: "numeric", month: "long" })}`;
  }
  tickTockMotherfucker(true);
  setInterval(tickTockMotherfucker, 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tickTockMotherfucker(true); });
  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "appearance") || NT.touches(path, "profile") || NT.touches(path, "clocks") || NT.touches(path, "sections")) tickTockMotherfucker(true);
  });

  /* QUICK LINKS: keys 1 to 9 open the first nine */
  const tileShelf = $("pins"), PIN_MAX = 48;
  let editing = false, tileBeingKidnapped = -1;
  const whatTilesDoWeHave = () => (NT.get("pins") || []).filter((p) => p && NT.safeUrl(p.url));
  const saveTheTiles = (next) => NT.set("pins", next.slice(0, PIN_MAX));
  /* The site's icon, or its first letter if there isn't one. */
  function begForTheIcon(p) {
    const ico = el("span", "ico", (p.label || "?").trim().charAt(0).toUpperCase() || "?");
    ico.setAttribute("aria-hidden", "true");
    if (NT.brand(p.url)) ico.style.setProperty("--brand", NT.brand(p.url));
    NT.siteIcon(p.url, [64, 32]).then((img) => { if (img) { ico.replaceChildren(img); ico.classList.add("has-img"); } });
    return ico;
  }
  /* the little card behind "+ Add" */
  let pop = null;
  function fuckOffLittlePopup() { if (!pop) return; pop.remove(); pop = null; const b = tileShelf.querySelector(".pin-add"); if (b) b.focus({ preventScroll: true }); }
  function helloLittlePopup(at) {
    if (pop) return fuckOffLittlePopup();
    const f = el("form", "pin-form"), url = el("input", "input"), name = el("input", "input"), add = el("button", "btn", "Add"), msg = el("p", "pin-msg");
    url.placeholder = "Website, like youtube.com"; url.maxLength = 2048; url.autocomplete = "off"; url.spellcheck = false; url.setAttribute("aria-label", "Website address");
    name.placeholder = "Name (optional)"; name.maxLength = 40; name.autocomplete = "off"; name.setAttribute("aria-label", "Name");
    msg.setAttribute("aria-live", "polite");
    add.type = "submit";
    f.append(url, name, msg, add);
    url.oninput = () => { msg.textContent = ""; };
    f.onsubmit = (e) => {
      e.preventDefault();
      let raw = url.value.trim();
      if (raw && !/[.:]/.test(raw)) raw += ".com";
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = (/^(localhost|127\.0\.0\.1)/i.test(raw) ? "http://" : "https://") + raw;
      const safe = NT.safeUrl(raw), pins = whatTilesDoWeHave();
      if (!safe || !NT.hostOf(safe)) { msg.textContent = "That doesn't look like a website."; url.focus(); return; }
      if (pins.some((p) => p.url === safe)) { msg.textContent = "You've already added that one."; return; }
      if (pins.length >= PIN_MAX) { msg.textContent = `That's the limit of ${PIN_MAX} sites.`; return; }
      const host = NT.hostOf(safe).split("."), guess = (host.length > 1 ? host[host.length - 2] : host[0]) || "Site";
      saveTheTiles([...pins, { label: (name.value.trim() || guess.charAt(0).toUpperCase() + guess.slice(1)).slice(0, 40), url: safe }]);
      fuckOffLittlePopup();
    };
    pop = el("div", "pin-pop");
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Add a website");
    pop.append(el("h3", null, "Add a website"), f);
    document.body.append(pop);
    const r = at.getBoundingClientRect();
    pop.style.left = Math.max(12, Math.min(r.left + r.width / 2 - 160, innerWidth - 332)) + "px";
    pop.style.top = Math.max(12, Math.min(r.bottom + 10, innerHeight - pop.offsetHeight - 12)) + "px";
    pop.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fuckOffLittlePopup(); } };
    url.focus();
  }
  document.addEventListener("pointerdown", (e) => { if (pop && !pop.contains(e.target) && !(e.target.closest && e.target.closest(".pin-add"))) { pop.remove(); pop = null; } });
  function makeOneDamnTile(p, i) {
    const n = i + 1, a = editing ? el("span", "pin") : NT.link(p.url, "pin");
    a.title = NT.hostOf(p.url);
    a.append(begForTheIcon(p), el("span", "name", p.label), el("span", "key", String(n)));
    if (!editing) { if (n < 10) a.setAttribute("aria-keyshortcuts", String(n)); return a; }
    const del = el("button", "del", "×");
    del.type = "button";
    del.setAttribute("aria-label", "Remove " + p.label);
    del.onclick = () => { const next = whatTilesDoWeHave(), at = next.findIndex((x) => x.url === p.url); if (at >= 0) { next.splice(at, 1); saveTheTiles(next); } };
    a.append(del);
    a.draggable = true;
    a.addEventListener("dragstart", (e) => { tileBeingKidnapped = i; a.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
    a.addEventListener("dragend", () => a.classList.remove("dragging"));
    a.addEventListener("dragover", (e) => { e.preventDefault(); a.classList.add("over"); });
    a.addEventListener("dragleave", () => a.classList.remove("over"));
    a.addEventListener("drop", (e) => {
      e.preventDefault();
      if (tileBeingKidnapped < 0 || tileBeingKidnapped === i) { tileBeingKidnapped = -1; return; }
      const next = whatTilesDoWeHave(), [m] = next.splice(tileBeingKidnapped, 1);
      next.splice(i, 0, m);
      tileBeingKidnapped = -1;
      saveTheTiles(next);
    });
    return a;
  }
  /* One row, however many you hoard. It slides: trackpad, wheel, arrows, or Tab. */
  function slideButton(list, way) {
    const b = el("button", way < 0 ? "slide slide-l" : "slide slide-r");
    b.type = "button"; b.tabIndex = -1; b.setAttribute("aria-hidden", "true");
    b.append(NT.svg("0 0 24 24", [["path", { d: way < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7" }]]));
    b.onclick = () => list.scrollBy({ left: way * list.clientWidth * 0.8, behavior: NT.calm() ? "auto" : "smooth" });
    return b;
  }
  function makeItSlide(list) {
    const ends = () => { const max = list.scrollWidth - list.clientWidth; tileShelf.toggleAttribute("data-more-l", list.scrollLeft > 4); tileShelf.toggleAttribute("data-more-r", list.scrollLeft < max - 4); };
    list.addEventListener("scroll", ends, { passive: true });
    list.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && list.scrollWidth > list.clientWidth) { e.preventDefault(); list.scrollLeft += e.deltaY; } }, { passive: false });
    new ResizeObserver(ends).observe(list);
    ends();
  }
  function drawTheDamnTiles() {
    const pins = whatTilesDoWeHave(), list = el("div", "pins-list"), add = el("button", "pin pin-add"), ico = el("span", "ico", "+");
    add.type = "button";
    ico.setAttribute("aria-hidden", "true");
    add.append(ico, el("span", "name", pins.length ? "Add" : "Add a site"));
    add.setAttribute("aria-label", "Add a website");
    add.onclick = () => helloLittlePopup(add);
    list.append(...pins.map(makeOneDamnTile), add);
    const was = tileShelf.querySelector(".pins-list"), stood = was ? was.scrollLeft : 0, more = was && pins.length > was.children.length - 1;
    tileShelf.replaceChildren(slideButton(list, -1), list, slideButton(list, 1));
    list.scrollLeft = more ? list.scrollWidth : stood; // just added one? Go look at it
    makeItSlide(list);
    tileShelf.classList.toggle("editing", editing);
    tileShelf.hidden = !NT.get("sections.pins");
  }
  NT.on("settings", ({ path }) => { if (NT.touches(path, "pins") || NT.touches(path, "sections.pins")) drawTheDamnTiles(); });
  NT.editPins = (on) => { editing = on; drawTheDamnTiles(); NT.emit("pins"); };
  drawTheDamnTiles();

  /* PANELS */
  const layer = $("sheet-layer");
  let openId = null, whereWereWe = null, slowDoorTimer = 0;
  const sheetEl = (id) => document.querySelector(`.sheet[data-sheet="${id}"]`);
  /* the weather drops from its own button, everything else stands on the dock */
  function hangItUnderTheClock() {
    const sh = sheetEl("weather"), c = $("weather-mini").getBoundingClientRect(), h = sh.offsetHeight, floor = $("dock").hidden ? innerHeight - 16 : $("dock").getBoundingClientRect().top - 12;
    if (h) sh.style.top = Math.max(12, Math.min((c.height ? c.bottom : 60) + 18, floor - h)) + "px";
  }
  new ResizeObserver(hangItUnderTheClock).observe(sheetEl("weather"));
  addEventListener("resize", hangItUnderTheClock);
  function openTheDamnSheet(id) {
    const sh = sheetEl(id);
    if (!sh || sh.dataset.off === "1") return;
    if (isTheDrawerOpen()) NT.settings.close();
    clearTimeout(slowDoorTimer);
    if (!openId) whereWereWe = document.activeElement;
    document.querySelectorAll(".sheet").forEach((s) => { s.hidden = s !== sh; });
    layer.hidden = false;
    openId = id;
    document.documentElement.dataset.sheet = id; // the page fades back a bit
    requestAnimationFrame(() => layer.classList.add("open"));
    document.querySelectorAll("[data-sheet-open]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.sheetOpen === id)));
    const body = sh.querySelector(".sheet-body");
    body.tabIndex = -1;
    body.focus({ preventScroll: true });
    NT.emit("sheet", { id, open: true });
    dispatchEvent(new Event("resize"));
    if (id === "weather") hangItUnderTheClock();
    if (NT.bubble) NT.bubble.out(sh, id);
  }
  function closeTheDamnSheet() {
    if (!openId) return;
    const id = openId;
    openId = null;
    if (NT.bubble) NT.bubble.back(sheetEl(id), id);
    layer.classList.remove("open");
    delete document.documentElement.dataset.sheet;
    document.querySelectorAll("[data-sheet-open]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    const reduced = document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    slowDoorTimer = setTimeout(() => { layer.hidden = true; }, reduced ? 0 : 380);
    if (whereWereWe && whereWereWe.focus) whereWereWe.focus({ preventScroll: true });
    NT.emit("sheet", { id, open: false });
    dispatchEvent(new Event("resize"));
  }
  NT.sheet = { open: openTheDamnSheet, close: closeTheDamnSheet, current: () => openId };
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-sheet-open]");
    if (t) { const id = t.dataset.sheetOpen; openId === id ? closeTheDamnSheet() : openTheDamnSheet(id); return; }
    if (e.target.closest(".sheet-close")) return closeTheDamnSheet();
    // clicked anywhere else: swallow it. (A row that just redrew itself isn't in the page any more, that's not "outside")
    if (openId && e.target.isConnected && !e.target.closest(".sheet, .dock")) closeTheDamnSheet();
  });
  /* KEYS nobody but me will use */
  const SHEET_KEYS = { d: "day", w: "weather", g: "github", s: "status", o: "ports", f: "focus", m: "stocks" };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isTheDrawerOpen()) { e.preventDefault(); NT.settings.close(); return; } // Escape works even when focus wandered off
    if (e.key === "Escape" && openId) { e.preventDefault(); closeTheDamnSheet(); return; }
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || busyTypingLeaveMeAlone() || isTheDrawerOpen()) return;
    if (NT.tour && NT.tour.isOpen()) return;
    const k = e.key.toLowerCase();
    if (k === "e" && !openId) { e.preventDefault(); NT.settings.open(); return; }
    if (SHEET_KEYS[k]) { e.preventDefault(); openId === SHEET_KEYS[k] ? closeTheDamnSheet() : openTheDamnSheet(SHEET_KEYS[k]); return; }
    if (k === "r" && !openId) { e.preventDefault(); turnItOffAndOnAgain(); return; }
    if (openId || editing || !NT.get("sections.pins")) return;
    const n = Number(e.key);
    if (n >= 1 && n <= 9) { const p = whatTilesDoWeHave()[n - 1]; if (p) location.assign(NT.safeUrl(p.url)); }
  });

  /* HOST ACCESS: browsers can quietly take it away. Rude. */
  async function didTheBrowserScrewUs() {
    if (!NT.isExt || !chrome.permissions) return;
    const origins = (chrome.runtime.getManifest().host_permissions || []).filter((o) => o.startsWith("https://"));
    let ok = true;
    try { ok = await chrome.permissions.contains({ origins }); } catch { ok = true; }
    const btn = $("access");
    btn.hidden = ok;
    btn.title = "The browser is blocking Foyer from reading status pages and your sites. Click to allow.";
    btn.onclick = async () => {
      let granted = false;
      try { granted = await chrome.permissions.request({ origins }); } catch (e) { console.warn(e); }
      if (granted) { NT.store.clearCache(); location.reload(); }
    };
  }
  didTheBrowserScrewUs();

  /* BOOT: page blank? Start looking here. */
  const alreadyAwake = new Set();
  function letThereBeShit() {
    const on = NT.get("sections");
    document.querySelectorAll("[data-section]").forEach((node) => { node.hidden = on[node.dataset.section] === false; });
    tileShelf.hidden = on.pins === false;
    // off means off, no opening it by shortcut
    document.querySelectorAll(".sheet[data-sheet]").forEach((sh) => {
      const id = sh.dataset.sheet;
      const off = id === "status" ? !["projects", "services"].some((k) => on[k]) : on[id === "ports" ? "localhost" : id] === false;
      sh.dataset.off = off ? "1" : "0";
      if (off && openId === id) closeTheDamnSheet();
    });
    for (const [name, mod] of Object.entries(NT.modules)) {
      if (on[name] !== false && !alreadyAwake.has(name) && mod.init) {
        alreadyAwake.add(name);
        try { mod.init(); } catch (e) { console.error(name, e); }
      }
    }
  }
  NT.on("settings", ({ path }) => { if (NT.touches(path, "sections")) letThereBeShit(); });
  letThereBeShit();

  /* R: bin everything, fetch it again */
  async function turnItOffAndOnAgain() {
    NT.force = true;
    const on = NT.get("sections");
    await Promise.allSettled(Object.entries(NT.modules).filter(([name, mod]) => on[name] !== false && mod.refresh).map(([, mod]) => Promise.resolve().then(() => mod.refresh())));
    NT.force = false;
  }
})();

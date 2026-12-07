/* Foyer — first-run tour. A fresh install starts almost empty; this walks the user through
   who they are (a loadout), which panels to show, their sites, and the extras those panels need.
   Shown once on a fresh install (no saved settings); Settings → General can run it again.
   Nothing is saved until "Finish": the host / blocker permissions are asked for inside that click. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT || window.NT_LEAVING) return;
  const { el } = NT;
  const LOADOUTS = typeof NT_LOADOUTS === "object" ? NT_LOADOUTS : {};
  const POPULAR = typeof NT_POPULAR === "object" ? NT_POPULAR : [];
  const DISTRACT = typeof NT_DISTRACTIONS === "object" ? NT_DISTRACTIONS : [];
  const TICKERS = typeof NT_TICKERS === "object" ? NT_TICKERS : [];
  const SVC = typeof NT_SERVICE_PRESETS === "object" ? NT_SERVICE_PRESETS : [];
  const AIS = typeof NT_AI === "object" ? NT_AI : {};
  const MARKETS = typeof NT_MARKETS === "object" ? NT_MARKETS : {};
  const COUNTRIES = typeof NT_COUNTRIES === "object" ? NT_COUNTRIES : {};
  const homeMarket = () => (d.country && COUNTRIES[d.country] ? COUNTRIES[d.country].market : "") || "US";
  const PANELS = {
    brief: ["Daily brief", "A short summary of your day"],
    weather: ["Weather", "Now, hourly and the week"],
    pins: ["Your sites", "Quick tiles under the search bar"],
    bookmarks: ["Bookmarks bar", "Your browser's bookmarks"],
    news: ["News", "Headlines you pick"],
    focus: ["Focus timer", "Pomodoro + site blocker"],
    pinterest: ["Pinterest", "Your boards as a mood board"],
    stocks: ["Markets", "A stock watchlist"],
    github: ["GitHub", "Open PRs and issues"],
    services: ["Service status", "GitHub, Vercel, Cloudflare…"],
    projects: ["Your sites' uptime", "Is my site up?"],
    localhost: ["Localhost", "Running dev servers"],
  };

  let dlg = null, step = 0, d = null;
  const STEPS = ["hello", "who", "panels", "sites", "extras", "done"];

  function draftFromSettings() {
    const s = NT.all();
    return {
      name: s.profile.name || "",
      loadout: s.profile.loadout || "",
      sections: { ...s.sections },
      pins: (s.pins || []).slice(),
      sites: (s.focus.sites || []).slice(),
      block: !!s.focus.block,
      gh: s.github.user || "",
      services: (s.services || []).slice(),
      boards: (s.pinterest.boards || []).slice(),
      symbols: (s.stocks.symbols || []).slice(),
      ai: s.search.ai || "claude",
      country: NT.country() || NT.guessCountry(),
      local: s.news.local !== false,
    };
  }

  /* ───────── small builders ───────── */
  const btn = (text, cls, fn) => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
  function chip(label, on, fn, iconUrl) {
    const b = el("button", "tour-chip");
    b.type = "button";
    b.setAttribute("aria-pressed", String(!!on));
    const img = iconUrl ? NT.favicon(iconUrl, 32) : null;
    if (img) b.append(img);
    b.append(el("span", null, label));
    b.onclick = () => { fn(); paint(); };
    return b;
  }
  function addRow(ph, onAdd) {
    const f = el("form", "tour-add");
    const i = el("input", "input");
    i.placeholder = ph; i.autocomplete = "off"; i.spellcheck = false; i.maxLength = 300;
    const msg = el("p", "tour-msg");
    f.append(i, Object.assign(el("button", "btn ghost", "Add"), { type: "submit" }));
    f.onsubmit = (e) => {
      e.preventDefault();
      const err = onAdd(i.value.trim());
      if (err) { msg.textContent = err; return; }
      i.value = "";
      paint({ focusSel: "." + ph.replace(/\W/g, "") });
    };
    i.classList.add(ph.replace(/\W/g, ""));
    const wrap = el("div");
    wrap.append(f, msg);
    return wrap;
  }
  const toggleIn = (arr, v, same = (a, b) => a === b) => {
    const i = arr.findIndex((x) => same(x, v));
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
  };
  const sameUrl = (a, b) => NT.hostOf(a.url) === NT.hostOf(b.url);

  /* ───────── steps ───────── */
  const VIEWS = {
    hello(b) {
      b.append(el("h2", null, "Welcome to Foyer."), el("p", null, "Your new tab starts empty, on purpose. Take a minute and make it yours. You can change everything later in Settings."));
      const i = el("input", "input tour-name");
      i.placeholder = "What should we call you? (optional)";
      i.maxLength = 40;
      i.value = d.name;
      i.oninput = () => { d.name = i.value; };
      i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); next(); } };
      b.append(i);
      const guessed = d.country && COUNTRIES[d.country];
      b.append(el("h3", null, guessed ? `You're in ${guessed.name}?` : "Where are you?"));
      const sel = el("select", "input tour-name");
      sel.setAttribute("aria-label", "Country");
      const none = el("option", null, "Somewhere else / skip");
      none.value = "";
      sel.append(none, ...Object.entries(COUNTRIES).sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([k, c]) => { const o = el("option", null, c.name); o.value = k; return o; }));
      sel.value = d.country || "";
      sel.onchange = () => { d.country = sel.value; };
      b.append(sel, el("p", "tour-hint", "For local news and your home market. Change it any time."));
      setTimeout(() => i.focus(), 50);
    },
    who(b) {
      b.append(el("h2", null, "Who is this for?"), el("p", null, "Pick a starting point. Next you can add or remove any panel."));
      const g = el("div", "tour-cards");
      for (const [k, L] of Object.entries(LOADOUTS)) {
        const c = el("button", "tour-card");
        c.type = "button";
        c.setAttribute("aria-pressed", String(d.loadout === k));
        c.append(el("b", null, L.name), el("span", null, L.hint));
        c.onclick = () => {
          d.loadout = k;
          for (const key of Object.keys(d.sections)) d.sections[key] = L.on.includes(key);
          if (k === "trader" && !d.symbols.length) d.symbols = (MARKETS[homeMarket()] || { list: [] }).list.slice(0, 5).map((t) => t.s);
          paint();
        };
        g.append(c);
      }
      b.append(g);
    },
    panels(b) {
      b.append(el("h2", null, "What goes on your new tab?"), el("p", null, "Developer tools like GitHub and site status are off unless you want them."));
      const g = el("div", "tour-toggles");
      for (const [k, [name, hint]] of Object.entries(PANELS)) {
        if (!(k in d.sections)) continue;
        const row = el("label", "tour-toggle");
        const t = el("span");
        t.append(document.createTextNode(name), el("small", null, hint));
        const sw = el("button", "switch");
        sw.type = "button";
        sw.setAttribute("role", "switch");
        sw.setAttribute("aria-checked", String(!!d.sections[k]));
        sw.setAttribute("aria-label", name);
        sw.onclick = () => { d.sections[k] = !d.sections[k]; sw.setAttribute("aria-checked", String(d.sections[k])); };
        row.append(t, sw);
        g.append(row);
      }
      b.append(g);
    },
    sites(b) {
      b.append(el("h2", null, "Your sites"), el("p", null, "Tap to add them as tiles. Keys 1 to 7 open them; 8 and 9 turn the page. Add as many as you like."));
      const g = el("div", "tour-chips");
      for (const p of POPULAR) g.append(chip(p.label, d.pins.some((x) => sameUrl(x, p)), () => toggleIn(d.pins, { ...p }, sameUrl), p.url));
      for (const p of d.pins.filter((x) => !POPULAR.some((q) => sameUrl(q, x)))) g.append(chip(p.label, true, () => toggleIn(d.pins, p, sameUrl), p.url));
      b.append(g, addRow("Any site, e.g. example.com", (v) => {
        let raw = v;
        if (!/^[a-z]+:\/\//i.test(raw)) raw = "https://" + raw;
        const u = NT.safeUrl(raw);
        if (!u || !NT.hostOf(u).includes(".")) return "That doesn't look like a web address.";
        if (d.pins.some((x) => NT.hostOf(x.url) === NT.hostOf(u))) return "Already added.";
        const parts = NT.hostOf(u).split(".");
        const w = parts.length > 1 ? parts[parts.length - 2] : parts[0];
        d.pins.push({ label: w.charAt(0).toUpperCase() + w.slice(1), url: u });
      }));
    },
    extras(b) {
      b.append(el("h2", null, "A few details"), el("p", null, "Only for the panels you picked. Skip anything you don't need."));
      b.append(el("h3", null, "Ask AI from the search bar with"));
      const ai = el("div", "tour-chips");
      for (const [k, a] of Object.entries(AIS)) ai.append(chip(a.name, d.ai === k, () => { d.ai = k; }, new URL(a.url.replace("%s", "")).origin));
      ai.append(chip("Off", d.ai === "off", () => { d.ai = "off"; }));
      b.append(ai);

      if (d.sections.focus) {
        b.append(el("h3", null, "Block while you focus"));
        const g = el("div", "tour-chips");
        for (const s of DISTRACT) g.append(chip(s, d.sites.includes(s), () => { toggleIn(d.sites, s); d.block = d.sites.length > 0; }, "https://" + s));
        for (const s of d.sites.filter((x) => !DISTRACT.includes(x))) g.append(chip(s, true, () => { toggleIn(d.sites, s); d.block = d.sites.length > 0; }, "https://" + s));
        b.append(g, addRow("Another site to block", (v) => {
          const dm = NT.toDomain(v);
          if (!dm) return "Enter a domain like youtube.com.";
          if (!d.sites.includes(dm)) d.sites.push(dm);
          d.block = true;
        }));
      }
      if (d.sections.news && d.country && COUNTRIES[d.country]) {
        b.append(el("h3", null, "News"));
        const g = el("div", "tour-chips");
        g.append(chip(`Local news for ${COUNTRIES[d.country].name}`, d.local, () => { d.local = !d.local; }));
        b.append(g);
      }
      if (d.sections.stocks) {
        const hm = homeMarket();
        b.append(el("h3", null, `Watchlist · ${(MARKETS[hm] || {}).name || "Markets"}`));
        const g = el("div", "tour-chips");
        for (const t of (MARKETS[hm] || { list: [] }).list) g.append(chip(t.name, d.symbols.includes(t.s), () => toggleIn(d.symbols, t.s)));
        for (const s of d.symbols.filter((x) => !TICKERS.some((t) => t.s === x))) g.append(chip(s, true, () => toggleIn(d.symbols, s)));
        b.append(g, el("h3", null, "Track other markets too"));
        const o = el("div", "tour-chips");
        for (const [k, m] of Object.entries(MARKETS)) {
          if (k === hm) continue;
          const syms = m.list.map((t) => t.s);
          const all = syms.every((x) => d.symbols.includes(x));
          o.append(chip(m.name, all, () => { if (all) d.symbols = d.symbols.filter((x) => !syms.includes(x)); else syms.forEach((x) => { if (!d.symbols.includes(x)) d.symbols.push(x); }); }));
        }
        b.append(o);
        const g2 = el("div");
        b.append(g2, addRow("Any symbol, e.g. INFY.NS or GOOG", (v) => {
          const s = v.toUpperCase();
          if (!NT.SYMBOL || !NT.SYMBOL.test(s)) return "Use a Yahoo Finance symbol, like AAPL or ^NSEI.";
          if (!d.symbols.includes(s)) d.symbols.push(s);
        }));
      }
      if (d.sections.pinterest) {
        b.append(el("h3", null, "Pinterest boards"));
        const g = el("div", "tour-chips");
        for (const bd of d.boards) g.append(chip(bd.name, true, () => toggleIn(d.boards, bd, (a, c) => a.url === c.url)));
        b.append(g, addRow("Board link, e.g. pinterest.com/user/board", (v) => {
          const f = NT.pinFeed && NT.pinFeed(v);
          if (!f) return "Paste a public board or profile link from pinterest.com.";
          if (!d.boards.some((x) => x.url === f.page)) d.boards.push({ name: f.name.slice(0, 40), url: f.page });
        }));
      }
      if (d.sections.github) {
        b.append(el("h3", null, "GitHub username"));
        const i = el("input", "input tour-name");
        i.placeholder = "username";
        i.maxLength = 39;
        i.value = d.gh;
        i.oninput = () => { d.gh = i.value.trim(); };
        b.append(i);
      }
      if (d.sections.services) {
        b.append(el("h3", null, "Service status pages"));
        const g = el("div", "tour-chips");
        for (const s of SVC) g.append(chip(s.name, d.services.some((x) => x.url === s.url), () => toggleIn(d.services, { ...s }, (a, c) => a.url === c.url), s.url));
        b.append(g);
      }
    },
    done(b) {
      b.append(el("h2", null, "All set."), el("p", null, "A few keys worth knowing:"));
      const ul = el("ul", "tour-tips");
      const tips = [["/", "Search from anywhere"], ["⇧↵", "Ask your AI instead of searching"], ["1–7", "Open a site · 8 and 9 turn the page"], [",", "Settings: loadouts, panels, everything"]];
      if (d.sections.focus) tips.splice(3, 0, ["F", "Start a focus session"]);
      for (const [k, t] of tips) { const li = el("li"); li.append(el("kbd", null, k), document.createTextNode(t)); ul.append(li); }
      b.append(ul);
      if (d.note) b.append(el("p", "tour-msg", d.note));
    },
  };

  /* ───────── save (inside the Finish click) ───────── */
  function finish() {
    const wantBlock = d.sections.focus && d.block && d.sites.length > 0;
    const origins = [];
    if (d.sections.pinterest && d.boards.length) origins.push("https://www.pinterest.com/*");
    if (d.sections.services) d.services.forEach((s) => { const o = NT.originPattern(s.url); if (o) origins.push(o); });
    if (wantBlock && NT.focus) origins.push(...NT.focus.originsFor(d.sites));
    if (d.sections.news && d.country && d.local) origins.push("https://news.google.com/*");
    const perms = [];
    const ask = NT.isExt && chrome.permissions && (origins.length || perms.length)
      ? chrome.permissions.request({ origins: [...new Set(origins)], permissions: perms }).catch(() => false)
      : Promise.resolve(true);
    ask.then((ok) => {
      d.note = ok ? "" : "Some access wasn't granted, so the blocker is off. You can turn it on later from the Focus panel.";
      NT.set("profile.name", d.name.trim().slice(0, 40));
      NT.set("profile.loadout", d.loadout);
      NT.set("pins", d.pins.slice(0, 96));
      NT.set("focus.sites", d.sites.slice(0, 100));
      NT.set("focus.block", !!(wantBlock && ok));
      if (/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(d.gh) || d.gh === "") NT.set("github.user", d.gh);
      NT.set("services", d.services.slice(0, 12));
      NT.set("pinterest.boards", d.boards.slice(0, 12));
      NT.set("stocks.symbols", d.symbols.slice(0, 30));
      NT.set("search.ai", d.ai);
      NT.set("profile.country", d.country || "");
      NT.set("news.local", !!d.local);
      NT.set("sections", d.sections);
      NT.store.set("tour", { done: true, v: 2 });
      step = STEPS.indexOf("done");
      paint();
    });
  }

  /* ───────── frame ───────── */
  function next() {
    if (STEPS[step] === "extras") return finish();
    if (STEPS[step] === "done") return close();
    step = Math.min(STEPS.length - 1, step + 1);
    paint();
  }
  function back() { step = Math.max(0, step - 1); paint(); }
  function close() {
    if (!NT.store.get("tour")) NT.store.set("tour", { done: true, v: 2, skipped: true });
    dlg.close();
  }

  function paint(opts = {}) {
    const name = STEPS[step];
    const head = el("div", "tour-head");
    const dots = el("span", "tour-steps");
    STEPS.forEach((_, i) => dots.append(el("i", i <= step ? "on" : "")));
    head.append(dots, name === "done" ? el("span") : btn("Skip", "tour-skip", close));
    const body = el("div", "tour-body");
    VIEWS[name](body);
    const foot = el("div", "tour-foot");
    const left = step > 0 && name !== "done" ? btn("Back", "btn ghost", back) : el("span");
    const label = name === "extras" ? "Finish" : name === "done" ? "Start using Foyer" : name === "who" && !d.loadout ? "Skip" : "Next";
    foot.append(left, btn(label, "btn", next));
    dlg.replaceChildren(head, body, foot);
    if (opts.focusSel) dlg.querySelector(opts.focusSel)?.focus();
  }

  function open() {
    if (!dlg) {
      dlg = el("dialog", "tour");
      dlg.setAttribute("aria-label", "Set up Foyer");
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
      document.body.append(dlg);
    }
    if (NT.settings && NT.settings.isOpen()) NT.settings.close();
    d = draftFromSettings();
    step = 0;
    paint();
    dlg.showModal();
  }
  NT.tour = { open };

  // fresh install: no saved settings and no tour yet. An update from 1.x keeps its settings and skips it.
  if (!NT.store.get("tour")) {
    if (NT.store.get("settings")) NT.store.set("tour", { done: true, v: 2, upgraded: true });
    else open();
  }
})();

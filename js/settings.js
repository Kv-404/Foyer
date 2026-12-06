/* Foyer — settings drawer.
   Self-initialising: binds the #open-settings gear and the "," key, and builds a right-side
   dialog inside #settings-root. Every change is written at once with NT.set (live preview,
   no Save button). All DOM is built with NT.el / NT.svg / textContent: user-entered strings
   never reach innerHTML, and nothing here sets inline style attributes. */
(() => {
  "use strict";
  const NT = window.NT;
  const root = document.getElementById("settings-root");
  if (!NT || typeof NT.el !== "function" || !root) return;

  const h = NT.el;
  const gear = NT.$("open-settings");
  const ENGINES = typeof NT_ENGINES === "object" && NT_ENGINES ? NT_ENGINES : {};
  const LIMIT = { projects: 24, feeds: 40, ports: 16, services: 12, pins: 96, categories: 12, block: 100, boards: 12, symbols: 30 };
  const LOADOUTS = typeof NT_LOADOUTS === "object" && NT_LOADOUTS ? NT_LOADOUTS : {};
  const AIS = typeof NT_AI === "object" && NT_AI ? NT_AI : {};
  const SVC_PRESETS = typeof NT_SERVICE_PRESETS === "object" ? NT_SERVICE_PRESETS : [];
  const TICKERS = typeof NT_TICKERS === "object" ? NT_TICKERS : [];
  const MARKETS = typeof NT_MARKETS === "object" ? NT_MARKETS : {};
  const COUNTRIES = typeof NT_COUNTRIES === "object" ? NT_COUNTRIES : {};
  const THEMES = window.NT_THEMES || {};
  const ACCENTS = typeof NT_ACCENTS === "object" ? NT_ACCENTS : [];
  const HEX = /^#[0-9a-f]{6}$/i;
  const MODES = { system: ["System", "#e9e9ec", "#1d1d1f"], light: ["Light", "#fbfbfd", "#1d1d1f"], dark: ["Dark", "#151517", "#ececef"], ultra: ["Ultra dark", "#000000", "#e8e8ea"] };
  const NAME_MAX = 40;
  const IMPORT_MAX = 256 * 1024;
  const GH_USER = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
  const API_KEY = /^[A-Za-z0-9_-]{8,64}$/;   // AccuWeather key / WAQI token (same rule as weather.js)
  const cleanKey = (v) => { const k = typeof v === "string" ? v.trim() : ""; return API_KEY.test(k) ? k : ""; };
  const FEED_TYPES = ["rss", "hn", "lobsters", "devto"];
  const SECTION_INFO = {
    brief: ["Daily brief", "A short written summary of your day."],
    weather: ["Weather", "Current conditions and the forecast."],
    pins: ["Your sites", "Tiles under the search bar. Keys 1 to 9 open the first nine."],
    bookmarks: ["Bookmarks bar", "Your browser's bookmarks bar, in the top bar."],
    news: ["News", "One merged feed of headlines, filterable by category."],
    projects: ["Projects", "Status and latency of your sites."],
    github: ["GitHub", "Open PRs and issues on your repos."],
    localhost: ["Localhost", "Dev servers running on this machine."],
    services: ["Services", "Status of the services you rely on."],
    focus: ["Focus timer", "A Pomodoro timer and a site blocker (F)."],
    pinterest: ["Pinterest", "Your public boards as a mood board (P)."],
    stocks: ["Markets", "A stock watchlist (M)."],
  };

  /* ───────── small helpers ───────── */
  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  const own = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
  const clean = (v, max = NAME_MAX) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  /* "example.com" → "https://example.com"; anything with a scheme is left alone (and vetted later). */
  const withScheme = (v) => {
    const s = String(v == null ? "" : v).trim();
    return s && !/^[a-z][a-z\d+.-]*:/i.test(s) ? "https://" + s : s;
  };
  const httpsUrl = (v) => { const u = NT.safeUrl(v); return u && u.startsWith("https://") ? u : null; };
  const sameUrl = (a, b) => { const x = NT.safeUrl(a); return !!x && x === NT.safeUrl(b); };
  const engineUrl = (v) => { const u = httpsUrl(withScheme(v)); return u && u.includes("%s") ? u : null; };
  const validPort = (n) => Number.isInteger(n) && n >= 1 && n <= 65535;
  const applyTheme = (t, m, a) => { if (typeof window.NT_applyTheme === "function") window.NT_applyTheme(t, m, a); };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const rawList = (path) => { const v = NT.get(path); return Array.isArray(v) ? v : []; };
  let uidN = 0;
  const uid = (p) => `st-${p}-${++uidN}`;

  function cleanCity(c) {
    if (!isObj(c)) return null;
    const lat = typeof c.lat === "number" ? c.lat : c.latitude;
    const lon = typeof c.lon === "number" ? c.lon : c.longitude;
    const name = clean(c.name, 80);
    if (!name || typeof lat !== "number" || typeof lon !== "number") return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return {
      name, admin1: clean(c.admin1, 80), country: clean(c.country, 80),
      lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, // ~1 km, same as weather.js
    };
  }
  const cityLabel = (c) => [...new Set([c.name, c.admin1, c.country].filter(Boolean))].join(", ");
  const coords = (c) => `${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}`;

  /* ───────── state ───────── */
  /* Tabs. "when" hides a tab until its panel is on, so people only see what they use. */
  const on = (k) => NT.get("sections." + k) !== false;
  const SECTIONS = [
    { id: "home", tab: "Home", title: "Home screen", desc: "What shows on your new tab. Turn off anything you don't need.", render: renderHome },
    { id: "look", tab: "Look", title: "Look", desc: "Colours, clock and animation.", render: renderLook },
    { id: "search", tab: "Search", title: "Search", desc: "Where your searches go, and Ask AI.", render: renderSearch },
    { id: "weather", tab: "Weather", title: "Weather", desc: "Location and units.", render: renderWeather, when: () => on("weather") },
    { id: "news", tab: "News", title: "News", desc: "Local news and the topics you read. Turn off what you don't want.", render: renderNews, when: () => on("news") },
    { id: "focus", tab: "Focus", title: "Focus", desc: "Timer lengths and the sites to block. Blocking works in every tab, even with Foyer closed.", render: renderFocus, when: () => on("focus") },
    { id: "stocks", tab: "Markets", title: "Markets", desc: "Your watchlist and the ticker along the bottom.", render: renderStocks, when: () => on("stocks") },
    { id: "pinterest", tab: "Pinterest", title: "Pinterest", desc: "Public boards or profiles, shown as a mood board. No login.", render: renderPinterest, when: () => on("pinterest") },
    { id: "developer", tab: "Developer", title: "Developer", desc: "GitHub, your sites' uptime, local servers and service status.", render: (p, o) => { renderDeveloper(p, o); renderProjects(p, o); }, when: () => ["github", "projects", "services", "localhost"].some((k) => NT.get("sections." + k) === true) },
    { id: "data", tab: "Backup", title: "Backup & privacy", desc: "Save or restore your settings, start fresh, and what leaves this browser.", render: renderData },
  ];
  const ALIAS = { general: "home", sections: "home", projects: "developer" };   // old names still open the right tab
  let VIS = SECTIONS;
  const visible = () => SECTIONS.filter((x) => !x.when || x.when());
  const state = { pendingCustom: false, pendingCity: false, expanded: new Set(), needAccess: [], flash: null };
  let isOpen = false, current = 0, writing = 0;
  let drawer, nav, body, tabs = [];
  let cityTimer = 0, citySeq = 0, liveTimer = 0;

  const live = h("div", "sr-only");
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  const announce = (t) => {
    live.textContent = "";
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { live.textContent = t; }, 60);
  };

  /* Write a setting. Our own writes don't trigger the generic re-render;
     pass render options (or nothing) to redraw the open panel, or false to skip. */
  function save(path, value, render) {
    writing++;
    try { NT.set(path, value); } finally { writing--; }
    if (render !== false && isOpen) renderPanel(render || {});
  }

  /* ───────── UI primitives ───────── */
  const ICON = {
    close: [["path", { d: "M6 6l12 12M18 6 6 18" }]],
    chev: [["path", { d: "m6 9 6 6 6-6" }]],
    up: [["path", { d: "M12 19V5m-6 6 6-6 6 6" }]],
    down: [["path", { d: "M12 5v14m-6-6 6 6 6-6" }]],
    remove: [["path", { d: "M7 7l10 10M17 7 7 17" }]],
  };
  const icon = (name, cls) => NT.svg("0 0 24 24", ICON[name], cls || "st-ico");

  function msgEl() {
    const p = h("p", "st-msg");
    p.id = uid("msg");
    p.setAttribute("aria-live", "polite");
    return p;
  }
  function say(p, text, tone) {
    p.textContent = text || "";
    if (tone) p.dataset.tone = tone; else delete p.dataset.tone;
  }
  function fail(msg, text, field) {
    say(msg, text, "bad");
    if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
  }

  /* Arrow-key step for radio groups and the tab grid (cols = grid width). */
  function arrowStep(e, i, n, cols) {
    const k = e.key;
    if (k === "ArrowRight" || (!cols && k === "ArrowDown")) return (i + 1) % n;
    if (k === "ArrowLeft" || (!cols && k === "ArrowUp")) return (i - 1 + n) % n;
    if (cols && k === "ArrowDown") return i + cols < n ? i + cols : i;
    if (cols && k === "ArrowUp") return i - cols >= 0 ? i - cols : i;
    if (k === "Home") return 0;
    if (k === "End") return n - 1;
    return -1;
  }

  const LABELABLE = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA"]);
  /* A settings row: label (+ hint) on the left, control on the right (or below with stack).
     target = the element the label names; assoc:false keeps a button's own text as its name. */
  function row({ label, hint, control, target = control, stack, assoc = true, cls }) {
    const r = h("div", "st-row" + (stack ? " st-stack" : "") + (cls ? " " + cls : ""));
    const text = h("div", "st-row-text");
    const id = uid("c");
    let lab;
    if (assoc && target && LABELABLE.has(target.tagName)) {
      lab = h("label", "st-row-label", label);
      if (!target.id) target.id = id;
      lab.htmlFor = target.id;
    } else {
      lab = h("span", "st-row-label", label);
      lab.id = id + "-l";
      if (assoc && target) target.setAttribute("aria-labelledby", lab.id);
    }
    text.append(lab);
    if (hint != null) {
      const p = h("p", "st-hint", hint);
      p.id = id + "-h";
      text.append(p);
      if (target) target.setAttribute("aria-describedby", p.id);
    }
    r.append(text);
    if (control) r.append(control);
    return r;
  }

  function group(title, children, { note, meta, cls } = {}) {
    const s = h("section", "st-sec");
    if (title) {
      const t = h("h4", "st-gtitle");
      t.id = uid("g");
      t.append(h("span", "mono label", title));
      if (meta) t.append(h("span", "mono label st-meta", meta));
      s.setAttribute("aria-labelledby", t.id);
      s.append(t);
    }
    const g = h("div", "st-group" + (cls ? " " + cls : ""));
    g.append(...children.filter(Boolean));
    s.append(g);
    if (note) s.append(h("p", "st-note", note));
    return s;
  }

  function toggle(checked, fk, onChange, disabled) {
    const b = h("button", "switch st-switch");
    b.type = "button";
    b.setAttribute("role", "switch");
    b.setAttribute("aria-checked", String(!!checked));
    b.dataset.fk = fk;
    b.disabled = !!disabled;
    b.addEventListener("click", () => {
      const v = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(v));
      onChange(v);
    });
    return b;
  }

  /* Segmented control: role=radiogroup, buttons role=radio + aria-checked, sliding ink via data-i. */
  function seg({ options, value, fk, onChange }) {
    const g = h("div", "st-seg");
    g.setAttribute("role", "radiogroup");
    g.dataset.n = String(options.length);
    let cur = Math.max(0, options.findIndex((o) => o.value === value));
    const btns = options.map((o, i) => {
      const b = h("button", "st-seg-btn", o.label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.fk = `${fk}:${i}`;
      b.addEventListener("click", () => pick(i));
      return b;
    });
    const sync = () => {
      g.dataset.i = String(cur);
      btns.forEach((b, j) => { b.setAttribute("aria-checked", String(j === cur)); b.tabIndex = j === cur ? 0 : -1; });
    };
    function pick(i, focus) {
      if (focus) btns[i].focus();
      if (i === cur) return;
      cur = i;
      sync();
      onChange(options[i].value);
    }
    g.addEventListener("keydown", (e) => {
      const j = arrowStep(e, cur, btns.length);
      if (j < 0) return;
      e.preventDefault();
      pick(j, true);
    });
    sync();
    g.append(...btns);
    return g;
  }

  function iconBtn(name, label, fk, onClick, disabled) {
    const b = h("button", "icon-btn st-ibtn");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.title = label;
    b.dataset.fk = fk;
    b.disabled = !!disabled;
    b.append(icon(name));
    b.addEventListener("click", onClick);
    return b;
  }

  /* Destructive button with an inline two-step confirm (no window.confirm). */
  function confirmBtn(label, armedLabel, fk, onConfirm) {
    const b = h("button", "btn danger st-confirm", label);
    b.type = "button";
    b.dataset.fk = fk;
    let t = 0;
    const disarm = () => { clearTimeout(t); delete b.dataset.armed; b.textContent = label; };
    b.addEventListener("click", () => {
      if (!("armed" in b.dataset)) {
        b.dataset.armed = "";
        b.textContent = armedLabel;
        announce(armedLabel + ".");
        t = setTimeout(disarm, 5000);
        return;
      }
      disarm();
      onConfirm();
    });
    b.addEventListener("blur", disarm);
    return b;
  }

  function actionBtn(text, fk, onClick, cls = "btn ghost") {
    const b = h("button", cls, text);
    b.type = "button";
    b.dataset.fk = fk;
    b.addEventListener("click", onClick);
    return b;
  }

  /* A list row: name + mono host, remove button on the right. */
  function item({ name, url, fk, rmLabel, onRemove, fresh, badge }) {
    const li = h("li", "st-item" + (fresh ? " st-new" : ""));
    const t = h("div", "st-item-text");
    const host = h("span", "st-item-host", NT.hostOf(url) || "invalid address");
    if (badge) host.append(h("span", "st-badge", badge));
    t.append(h("span", "st-item-name", name || NT.hostOf(url) || "Untitled"), host);
    const rm = iconBtn("remove", rmLabel, fk, onRemove);
    rm.classList.add("st-rm");
    li.append(t, rm);
    return li;
  }

  /* Name + URL add form. onSubmit runs synchronously inside the submit event, so it can call
     NT.ensureOrigins as its first await (the permission prompt needs the user gesture). */
  function addForm({ fk, namePh, urlPh, nameLabel, urlLabel, onSubmit }) {
    const f = h("form", "st-add");
    f.noValidate = true;
    const n = h("input", "input");
    n.type = "text"; n.maxLength = NAME_MAX; n.placeholder = namePh; n.autocomplete = "off";
    n.setAttribute("aria-label", nameLabel);
    n.dataset.fk = fk + ":name"; n.dataset.draft = "";
    const u = h("input", "input");
    u.type = "url"; u.inputMode = "url"; u.maxLength = 2048; u.placeholder = urlPh; u.autocomplete = "off"; u.spellcheck = false;
    u.setAttribute("aria-label", urlLabel);
    u.dataset.fk = fk + ":url"; u.dataset.draft = "";
    const b = h("button", "btn", "Add");
    b.type = "submit"; b.dataset.fk = fk + ":add";
    const msg = msgEl();
    n.setAttribute("aria-describedby", msg.id);
    u.setAttribute("aria-describedby", msg.id);
    for (const el of [n, u]) {
      el.addEventListener("input", () => {
        el.removeAttribute("aria-invalid");
        if (msg.dataset.tone === "bad") say(msg, "");
      });
    }
    let busy = false;
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      Promise.resolve(onSubmit({ name: n.value, url: u.value, nameEl: n, urlEl: u, msg }))
        .catch((err) => { console.error("settings", err); say(msg, "Something went wrong. Try again.", "bad"); })
        .finally(() => { busy = false; });
    });
    f.append(n, u, b);
    return { form: f, msg };
  }

  /* Validate a {name, url} entry for an https list. Returns {name, url} or {error, field}. */
  function checkSite({ name, url, list, cap, noun, origin }) {
    if (!String(url || "").trim()) return { error: "Enter an address.", field: "url" };
    let u = httpsUrl(withScheme(url));
    if (!u) return { error: "Use a full https:// address.", field: "url" };
    if (origin) u = new URL(u).origin;
    if (list.length >= cap) return { error: `That's the limit of ${cap} ${noun}. Remove one first.` };
    if (list.some((x) => x && sameUrl(x.url, u))) return { error: "That address is already in the list.", field: "url" };
    return { name: clean(name) || NT.hostOf(u).slice(0, NAME_MAX), url: u };
  }
  const deniedText = (u, what) => `Access to ${NT.hostOf(u)} wasn't granted, so the ${what} wasn't added.`;

  function removeAt(path, j, fkp) {
    const next = rawList(path);
    if (j < 0 || j >= next.length) return;
    const [gone] = next.splice(j, 1);
    save(path, next, { focus: [`${fkp}-rm:${j}`, `${fkp}-rm:${j - 1}`, `${fkp}:name`, `${fkp}:input`] });
    const label = isObj(gone) ? clean(gone.name) || NT.hostOf(gone.url) : "";
    announce(label ? `Removed ${label}.` : "Removed.");
  }

  /* ───────── 1. General ───────── */
  function renderHome(p, opts) { renderGeneral(p, opts, "home"); }
  function renderLook(p, opts) { renderGeneral(p, opts, "look"); }
  function renderGeneral(p, opts, part) {
    const a = NT.get("appearance") || {};

    const name = h("input", "input st-in");
    name.type = "text"; name.maxLength = NAME_MAX; name.autocomplete = "off"; name.spellcheck = false;
    name.placeholder = "Optional";
    name.value = clean(NT.get("profile.name"));
    name.dataset.fk = "name";
    name.addEventListener("input", () => save("profile.name", clean(name.value), false));

    /* theme: modes + colour themes, as swatches (role=radiogroup) */
    const theme = h("div", "st-themes");
    theme.setAttribute("role", "radiogroup");
    const themeOpts = [
      ...Object.entries(MODES).map(([k, [name, base, ink]]) => ({ k, name, base, ink, acc: ink })),
      ...Object.entries(THEMES).map(([k, t]) => ({ k, name: t.name, base: t.base, ink: t.ink, acc: t.accent })),
    ];
    const cur = themeOpts.some((o) => o.k === a.theme) ? a.theme : "system";
    themeOpts.forEach((o) => {
      const b = h("button", "st-theme");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(o.k === cur));
      b.tabIndex = o.k === cur ? 0 : -1;
      b.dataset.fk = "theme:" + o.k;
      const sw = h("i");
      sw.style.setProperty("--sw-base", o.base);
      sw.style.setProperty("--sw-ink", o.ink);
      sw.style.setProperty("--sw-acc", o.acc);
      b.append(sw, h("span", null, o.name));
      b.addEventListener("click", () => { save("appearance.theme", o.k, { focus: "theme:" + o.k }); applyTheme(o.k); });
      theme.append(b);
    });
    theme.addEventListener("keydown", (e) => {
      const bs = [...theme.children], i = bs.indexOf(document.activeElement);
      const j = arrowStep(e, i, bs.length, 5);
      if (i < 0 || j < 0) return;
      e.preventDefault();
      bs[j].click();
    });

    /* accent: theme default, swatches, or any colour */
    const accent = h("div", "st-accents");
    accent.setAttribute("role", "radiogroup");
    const curAcc = HEX.test(a.accent || "") ? a.accent.toLowerCase() : "";
    const accBtn = (val, label) => {
      const b = h("button", "st-acc" + (val ? "" : " auto"));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", label);
      b.title = label;
      b.setAttribute("aria-checked", String(curAcc === val));
      b.dataset.fk = "acc:" + (val || "auto");
      if (val) b.style.setProperty("--sw-acc", val);
      b.addEventListener("click", () => { save("appearance.accent", val, { focus: "acc:" + (val || "auto") }); applyTheme(undefined, undefined, val); });
      return b;
    };
    accent.append(accBtn("", "Theme default"), ...ACCENTS.map((c) => accBtn(c.toLowerCase(), c)));
    const pick = h("input", "st-acc-pick");
    pick.type = "color";
    pick.value = curAcc || "#059669";
    pick.title = "Any colour";
    pick.setAttribute("aria-label", "Pick any accent colour");
    pick.addEventListener("input", () => applyTheme(undefined, undefined, pick.value));
    pick.addEventListener("change", () => save("appearance.accent", pick.value.toLowerCase()));
    accent.append(pick);

    /* country */
    const country = h("select", "input st-select");
    country.dataset.fk = "country";
    const guess = NT.guessCountry ? NT.guessCountry() : "";
    const none = h("option", null, guess && COUNTRIES[guess] ? `Not set · ${COUNTRIES[guess].name}?` : "Not set");
    none.value = "";
    country.append(none, ...Object.entries(COUNTRIES).sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([k, c]) => { const o = h("option", null, c.name); o.value = k; return o; }));
    country.value = NT.country ? NT.country() : "";
    country.addEventListener("change", async () => {
      const v = country.value;
      if (v && NT.get("news.local") !== false) await NT.ensureOrigins(["https://news.google.com/"]);
      save("profile.country", v);
      announce(v ? `Country set to ${COUNTRIES[v].name}. Local news follows it.` : "Country cleared.");
    });

    /* home screen pieces */
    const L = NT.get("layout") || {};
    const lay = (path, label, hint) => row({ label, hint, control: toggle(NT.get(path) !== false, "lay:" + path, (v) => save(path, v, false)) });
    const motion = seg({
      options: [{ value: "full", label: "Full" }, { value: "reduced", label: "Reduced" }],
      value: a.motion === "reduced" ? "reduced" : "full", fk: "motion",
      onChange: (v) => { save("appearance.motion", v, false); applyTheme(undefined, v); },
    });

    const fmtRow = row({ label: "Format", hint: "", control: null });
    const fmtHint = fmtRow.querySelector(".st-hint");
    const sample = () => { fmtHint.textContent = "Now " + NT.fmtTime(new Date()); };
    const fmt = seg({
      options: [{ value: false, label: "24-hour" }, { value: true, label: "12-hour" }],
      value: !!a.hour12, fk: "hour12",
      onChange: (v) => { save("appearance.hour12", v, false); sample(); },
    });
    fmt.setAttribute("aria-labelledby", fmtRow.querySelector(".st-row-label").id);
    fmt.setAttribute("aria-describedby", fmtHint.id);
    fmtRow.append(fmt);
    sample();

    const secs = toggle(a.seconds !== false, "seconds", (v) => save("appearance.seconds", v, false));

    const lo = seg({
      options: Object.entries(LOADOUTS).map(([value, L]) => ({ value, label: L.name })),
      value: NT.get("profile.loadout"), fk: "loadout",
      onChange: (v) => {
        const L = LOADOUTS[v];
        if (!L) return;
        const next = { ...(NT.get("sections") || {}) };
        for (const k of Object.keys(next)) next[k] = L.on.includes(k);
        save("profile.loadout", v, false);
        save("sections", next, false);
        announce(`${L.name} loadout. ${L.hint}`);
      },
    });
    lo.classList.add("st-seg-wrap");
    const tourBtn = actionBtn("Take the tour", "tour", () => NT.tour && NT.tour.open());
    if (part === "look") {
      p.append(
        group("Theme", [theme]),
        group("Accent colour", [row({ label: "Accent", hint: "Buttons, switches, rings and highlights.", control: accent, stack: true })]),
        group("Clock", [fmtRow, row({ label: "Show seconds", control: secs })]),
        group("Animation", [row({ label: "Motion", hint: "Reduced turns animation off. Your device setting is always respected.", control: motion })]),
      );
      return;
    }
    p.append(
      group("You", [
        row({ label: "Your name", hint: "Used in the greeting. Leave empty for a plain hello.", control: name }),
        row({ label: "Where you are", hint: "For local news and your home market.", control: country }),
      ]),
      group("Show on the screen", [
        lay("sections.bookmarks", "Bookmarks bar", "Your browser's bookmarks along the top. Turn it off and everything moves up."),
        lay("layout.greeting", "Greeting", "\u201cGood morning, \u2026\u201d above the clock."),
        lay("layout.date", "Date", "Day, date and week in the top corner."),
        lay("sections.pins", "Your sites", "The tiles under the search bar."),
        lay("layout.meters.day", "Day bar", "How much of today has gone."),
        lay("layout.meters.week", "Week bar", null),
        lay("layout.meters.year", "Year bar", null),
      ]),
    );
    renderPanels(p);
    p.append(group("Start over", [
      row({ label: "Quick setup", hint: "Pick a starting point. It turns a set of panels on; you can still change each one above.", control: lo, stack: true }),
      row({ label: "Setup tour", hint: "Walk through your sites, panels and extras again.", control: tourBtn, assoc: false }),
    ]));
  }

  /* ───────── 2. Search ───────── */
  function renderSearch(p) {
    const s = NT.get("search") || {};
    const keys = Object.keys(ENGINES);
    if (!keys.length) { p.append(h("p", "st-note", "No search engines are defined.")); return; }
    const savedKey = () => { const k = NT.get("search.engine"); return own(ENGINES, k) ? k : keys[0]; };
    let sel = state.pendingCustom ? "custom" : savedKey();

    const titleId = uid("eng");
    const list = h("div", "st-group st-opts");
    list.setAttribute("role", "radiogroup");
    list.setAttribute("aria-labelledby", titleId);
    const opts = keys.map((k) => {
      const E = ENGINES[k];
      const b = h("button", "st-opt");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.fk = "eng:" + k;
      const dot = h("span", "st-radio");
      dot.setAttribute("aria-hidden", "true");
      const host = k === "custom" ? NT.hostOf(s.custom) || "Your own URL" : NT.hostOf(E.url);
      b.append(dot, h("span", "st-opt-name", E.name), h("span", "st-opt-host", host));
      b.addEventListener("click", () => choose(k, true));
      return b;
    });
    list.append(...opts);
    list.addEventListener("keydown", (e) => {
      const i = Math.max(0, keys.indexOf(sel));
      const j = arrowStep(e, i, keys.length);
      if (j < 0) return;
      e.preventDefault();
      opts[j].focus();
      choose(keys[j], false);
    });

    /* custom engine URL (never fetched, so no host permission needed) */
    const cIn = h("input", "input");
    cIn.type = "url"; cIn.inputMode = "url"; cIn.maxLength = 2048; cIn.autocomplete = "off"; cIn.spellcheck = false;
    cIn.placeholder = "https://example.com/search?q=%s";
    cIn.value = typeof s.custom === "string" ? s.custom : "";
    cIn.dataset.fk = "custom:url"; cIn.dataset.draft = "";
    const cBtn = h("button", "btn", "Use");
    cBtn.type = "submit"; cBtn.dataset.fk = "custom:use";
    const cForm = h("form", "st-inline");
    cForm.noValidate = true;
    cForm.append(cIn, cBtn);
    const cMsg = msgEl();
    const cRow = row({ label: "Search URL", hint: "Put %s where the search words go. Must start with https://.", control: cForm, target: cIn, stack: true });
    cRow.append(cMsg);
    const cGroup = h("div", "st-group st-custom");
    cGroup.append(cRow);
    cIn.addEventListener("input", () => { cIn.removeAttribute("aria-invalid"); if (cMsg.dataset.tone === "bad") say(cMsg, ""); });
    cForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const u = engineUrl(cIn.value);
      if (!u) return fail(cMsg, "Use a full https:// address that contains %s where the search goes.", cIn);
      cIn.value = u;
      save("search.custom", u, false);
      state.pendingCustom = false;
      sel = "custom";
      if (NT.get("search.engine") !== "custom") save("search.engine", "custom", false);
      const ci = keys.indexOf("custom");
      if (ci >= 0) opts[ci].querySelector(".st-opt-host").textContent = NT.hostOf(u);
      sync();
      syncSuggest();
      say(cMsg, `Searches now go to ${NT.hostOf(u)}.`);
    });

    function sync() {
      opts.forEach((b, j) => {
        const on = keys[j] === sel;
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      cGroup.hidden = sel !== "custom";
    }
    function choose(k, fromClick) {
      if (k === "custom" && !engineUrl(NT.get("search.custom"))) {
        state.pendingCustom = true;
        sel = "custom";
        sync();
        say(cMsg, `Enter a URL to start using it. Until then, searches still use ${(ENGINES[savedKey()] || {}).name}.`);
        if (fromClick) cIn.focus();
        return;
      }
      state.pendingCustom = false;
      sel = k;
      sync();
      say(cMsg, "");
      if (NT.get("search.engine") !== k) save("search.engine", k, false);
      syncSuggest();
    }

    /* suggestions + privacy note */
    const sugg = toggle(s.suggestions !== false, "suggest", (v) => save("search.suggestions", v, false));
    const suggRow = row({ label: "Search suggestions", hint: "", control: sugg });
    const suggHint = suggRow.querySelector(".st-hint");
    function syncSuggest() {
      const E = ENGINES[savedKey()] || {};
      if (E.suggest) {
        sugg.disabled = false;
        suggHint.textContent = `When on, what you type is sent to ${E.name} (${NT.hostOf(E.suggest)}) as you type.`;
      } else {
        sugg.disabled = true;
        suggHint.textContent = `${E.name || "This engine"} has no suggestion service, so nothing is sent while you type.`;
      }
    }

    const engSec = h("section", "st-sec");
    const engTitle = h("h4", "st-gtitle");
    engTitle.id = titleId;
    engTitle.append(h("span", "mono label", "Search engine"));
    engSec.setAttribute("aria-labelledby", titleId);
    engSec.append(engTitle, list, cGroup);

    sync();
    syncSuggest();
    if (state.pendingCustom) say(cMsg, `Enter a URL to start using it. Until then, searches still use ${(ENGINES[savedKey()] || {}).name}.`);
    const foc = toggle(s.focus !== false, "focus", (v) => save("search.focus", v, false));
    const focRow = row({ label: "Start in Foyer's search bar", hint: "A new tab puts the cursor here instead of the browser's address bar. To do it the tab quietly reopens itself once (about 50 ms); the address bar stays empty.", control: foc });
    const aiSel = h("select", "input st-select");
    aiSel.dataset.fk = "ai";
    for (const [k, a] of [...Object.entries(AIS), ["off", { name: "Off" }]]) {
      const o = h("option", null, a.name);
      o.value = k;
      aiSel.append(o);
    }
    aiSel.value = own(AIS, s.ai) || s.ai === "off" ? s.ai : "claude";
    aiSel.addEventListener("change", () => save("search.ai", aiSel.value, false));
    const aiRow = row({ label: "Ask AI with", hint: "Shift+Enter or the Ask AI chip opens your assistant with the question filled in, signed in with your own account. Foyer sees nothing and keeps no keys.", control: aiSel });
    p.append(engSec, group("AI", [aiRow]), group("New tab", [focRow]), group("Privacy", [suggRow]));
  }

  /* ───────── 3. Weather ───────── */
  function renderWeather(p) {
    const w = NT.get("weather") || {};
    const city = cleanCity(w.city);
    const cityMode = w.mode === "city" || state.pendingCity;

    const modeRow = row({ label: "Location", hint: "", control: null });
    const modeHint = modeRow.querySelector(".st-hint");
    const mode = seg({
      options: [{ value: "auto", label: "Automatic" }, { value: "city", label: "City" }],
      value: cityMode ? "city" : "auto", fk: "wmode",
      onChange: (v) => {
        if (v === "auto") { state.pendingCity = false; save("weather.mode", "auto", false); }
        else if (cleanCity(NT.get("weather.city"))) { state.pendingCity = false; save("weather.mode", "city", false); }
        else { state.pendingCity = true; }
        syncMode(v);
        if (v === "city" && state.pendingCity) q.focus();
      },
    });
    mode.setAttribute("aria-labelledby", modeRow.querySelector(".st-row-label").id);
    mode.setAttribute("aria-describedby", modeHint.id);
    modeRow.append(mode);

    /* current city */
    const curRow = h("div", "st-row st-current");
    if (city) {
      const t = h("div", "st-row-text");
      t.append(h("span", "st-row-label", cityLabel(city)), h("span", "st-item-host", coords(city)));
      curRow.append(t, h("span", "mono label st-meta", "Current"));
    }

    /* city search (NT.weather.searchCity comes from weather.js) */
    const q = h("input", "input");
    q.type = "search"; q.placeholder = "Search a city"; q.autocomplete = "off"; q.spellcheck = false; q.maxLength = 80;
    q.dataset.fk = "city-q"; q.dataset.draft = "";
    const results = h("ul", "st-results");
    results.id = uid("res");
    q.setAttribute("aria-controls", results.id);
    const status = msgEl();
    const qRow = row({ label: city ? "Change city" : "City", control: q, stack: true });
    qRow.append(status, results);

    const pickCity = (c) => {
      state.pendingCity = false;
      save("weather.city", c, false);
      save("weather.mode", "city", { focus: "city-q", clear: ["city-q"] });
      announce(`Weather now uses ${cityLabel(c)}.`);
    };
    async function runCity(v) {
      const my = ++citySeq;
      results.replaceChildren();
      if (v.length < 2) { say(status, ""); return; }
      if (!(NT.weather && typeof NT.weather.searchCity === "function")) {
        say(status, "City search isn't available right now.", "bad");
        return;
      }
      say(status, "Searching…");
      let list = null;
      try { list = await NT.weather.searchCity(v); } catch (e) { console.warn("city search", e); }
      if (my !== citySeq || !results.isConnected) return;
      if (!Array.isArray(list)) { say(status, "Couldn't search. Check your connection and try again.", "bad"); return; }
      const found = list.map(cleanCity).filter(Boolean).slice(0, 8);
      say(status, found.length ? plural(found.length, "match", "matches") : "No matches. Try a nearby larger city.");
      found.forEach((c, i) => {
        const li = h("li");
        const b = h("button", "st-result");
        b.type = "button";
        b.dataset.fk = "city-r:" + i;
        b.append(h("span", "st-result-name", cityLabel(c)), h("span", "st-result-geo", coords(c)));
        b.addEventListener("click", () => pickCity(c));
        li.append(b);
        results.append(li);
      });
    }
    q.addEventListener("input", () => {
      clearTimeout(cityTimer);
      const v = q.value.trim();
      cityTimer = setTimeout(() => runCity(v), 320);
    });
    q.addEventListener("keydown", (e) => {
      const first = results.querySelector("button");
      if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
      else if (e.key === "Enter") { e.preventDefault(); if (first) first.click(); }
    });
    results.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const btns = [...results.querySelectorAll("button")];
      const i = btns.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      if (e.key === "ArrowUp" && i === 0) q.focus();
      else btns[Math.min(btns.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
    });

    function syncMode(v) {
      const on = v === "city";
      curRow.hidden = !on || !city;
      qRow.hidden = !on;
      preciseRow.hidden = on;
      modeHint.textContent = !on
        ? (NT.get("weather.precise") ? "Uses your device location." : "Uses your device location, rounded to about 1 km.")
        : cleanCity(NT.get("weather.city")) ? "The forecast follows the city below." : "Search for a city and pick it to switch.";
    }
    /* exact location (off = coordinates rounded to ~1 km before they leave the browser) */
    const precise = toggle(w.precise === true, "wprecise", (v) => {
      save("weather.precise", v, false);
      syncMode(state.pendingCity || NT.get("weather.mode") === "city" ? "city" : "auto");
      announce(v ? "Exact location on." : "Location rounded to about 1 km.");
    });
    const preciseRow = row({ label: "Exact location", hint: "Sends your exact location to the weather providers. Off rounds it to about 1 km.", control: precise });
    syncMode(cityMode ? "city" : "auto");

    /* sources: forecast provider + air quality, each with an optional key of the user's own */
    function keyField({ path, fk, label, getText, getUrl, onSaved }) {
      const inp = h("input");
      inp.type = "password"; inp.autocomplete = "off"; inp.spellcheck = false; inp.maxLength = 64;
      inp.placeholder = "Paste your key";
      inp.setAttribute("autocapitalize", "off");
      inp.value = cleanKey(NT.get(path));
      inp.dataset.fk = fk; inp.dataset.draft = "";
      const eye = h("button", "st-key-eye mono", "Show");
      eye.type = "button";
      eye.dataset.fk = fk + ":eye";
      eye.setAttribute("aria-pressed", "false");
      eye.setAttribute("aria-label", "Show key");
      eye.addEventListener("click", () => {
        const show = inp.type === "password";
        inp.type = show ? "text" : "password";
        eye.textContent = show ? "Hide" : "Show";
        eye.setAttribute("aria-pressed", String(show));
        eye.setAttribute("aria-label", show ? "Hide key" : "Show key");
      });
      const box = h("div", "st-affix st-key");
      box.append(inp, eye);
      const r = row({ label, hint: null, control: box, target: inp, stack: true });
      const foot = h("div", "st-key-foot");
      const get = NT.link(getUrl, "st-key-link", getText);
      if (get.tagName === "A") get.target = "_blank";
      const msg = msgEl();
      foot.append(msg, get);
      r.append(foot);
      inp.setAttribute("aria-describedby", msg.id);
      const check = () => {
        const v = inp.value.trim();
        const ok = v === "" || API_KEY.test(v);
        inp.setAttribute("aria-invalid", String(!ok));
        box.toggleAttribute("data-invalid", !ok);
        if (!ok) say(msg, "Use 8 to 64 letters, numbers, - or _.", "bad");
        else if (msg.dataset.tone === "bad") say(msg, "");
        return ok ? v : null;
      };
      const commit = () => {
        const v = check();
        if (v === null || v === cleanKey(NT.get(path))) return;
        save(path, v, false);
        say(msg, v ? "Saved in this browser." : "Removed.");
        announce(v ? `${label} saved.` : `${label} removed.`);
        if (onSaved) onSaved(v);
      };
      inp.addEventListener("input", check);
      inp.addEventListener("change", commit);
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
      return r;
    }

    const provRow = row({ label: "Source", hint: "", control: null });
    const provHint = provRow.querySelector(".st-hint");
    const provText = (v) => (v === "accuweather"
      ? "AccuWeather, with your own free key. The free tier allows 50 requests a day; Foyer caches to stay under it and falls back to Open-Meteo."
      : "Open-Meteo blends national weather models. Free, no key.");
    const awRow = keyField({ path: "weather.accuweatherKey", fk: "aw-key", label: "AccuWeather key",
      getText: "Get a free key", getUrl: "https://developer.accuweather.com/" });
    const prov = seg({
      options: [{ value: "openmeteo", label: "Open-Meteo" }, { value: "accuweather", label: "AccuWeather" }],
      value: w.provider === "accuweather" ? "accuweather" : "openmeteo", fk: "wprov",
      onChange: (v) => {
        save("weather.provider", v, false);
        provHint.textContent = provText(v);
        awRow.hidden = v !== "accuweather";
        if (v === "accuweather" && !cleanKey(NT.get("weather.accuweatherKey"))) awRow.querySelector("input").focus();
      },
    });
    prov.setAttribute("aria-labelledby", provRow.querySelector(".st-row-label").id);
    prov.setAttribute("aria-describedby", provHint.id);
    provHint.textContent = provText(w.provider);
    provRow.append(prov);
    awRow.hidden = w.provider !== "accuweather";

    const aqRow = row({ label: "Air quality", hint: "", control: null });
    const aqHint = aqRow.querySelector(".st-hint");
    const aqText = (v) => (v === "waqi"
      ? "The nearest monitoring station, from the World Air Quality Index (WAQI). Needs your own free token."
      : "Modelled by CAMS, via Open-Meteo. Free, but can differ from local monitors.");
    const waqiRow = keyField({ path: "weather.waqiToken", fk: "waqi-key", label: "WAQI token",
      getText: "Get a free token", getUrl: "https://aqicn.org/data-platform/token/",
      onSaved: (v) => {
        // a saved token means the user wants station data: switch to it
        if (v && NT.get("weather.aqiSource") !== "waqi") {
          save("weather.aqiSource", "waqi", { focus: "waqi-key" });
          announce("Air quality now uses the nearest station.");
        }
      } });
    const aq = seg({
      options: [{ value: "openmeteo", label: "Model" }, { value: "waqi", label: "Nearby station" }],
      value: w.aqiSource === "waqi" ? "waqi" : "openmeteo", fk: "waqsrc",
      onChange: (v) => {
        save("weather.aqiSource", v, false);
        aqHint.textContent = aqText(v);
        waqiRow.hidden = v !== "waqi";
        if (v === "waqi" && !cleanKey(NT.get("weather.waqiToken"))) waqiRow.querySelector("input").focus();
      },
    });
    aq.setAttribute("aria-labelledby", aqRow.querySelector(".st-row-label").id);
    aq.setAttribute("aria-describedby", aqHint.id);
    aqHint.textContent = aqText(w.aqiSource);
    aqRow.append(aq);
    waqiRow.hidden = w.aqiSource !== "waqi";

    /* what the last update actually used (weather.js), kept live while this panel is open */
    const inUse = h("p", "st-note st-inuse");
    inUse.setAttribute("aria-live", "polite");
    const syncInUse = () => {
      const st = NT.weather && typeof NT.weather.status === "function" ? NT.weather.status() : null;
      inUse.textContent = st ? `Now showing: ${st.forecast}${st.aqi ? ", air quality from " + st.aqi : ""}.${st.notes.length ? " " + st.notes.join(". ") + "." : ""}` : "";
    };
    syncInUse();
    const offData = NT.on("data", (k) => { if (!inUse.isConnected) { offData(); return; } if (k === "weather") syncInUse(); });

    const unitsRow = row({ label: "Units", hint: "", control: null });
    const unitsHint = unitsRow.querySelector(".st-hint");
    const unitText = (v) => (v === "imperial" ? "°F, mph and miles." : "°C, km/h and kilometres.");
    const units = seg({
      options: [{ value: "metric", label: "Metric" }, { value: "imperial", label: "Imperial" }],
      value: w.units === "imperial" ? "imperial" : "metric", fk: "units",
      onChange: (v) => { save("weather.units", v, false); unitsHint.textContent = unitText(v); },
    });
    units.setAttribute("aria-labelledby", unitsRow.querySelector(".st-row-label").id);
    units.setAttribute("aria-describedby", unitsHint.id);
    unitsHint.textContent = unitText(w.units);
    unitsRow.append(units);

    p.append(
      group("Location", [modeRow, curRow, qRow, preciseRow]),
      group("Sources", [provRow, awRow, aqRow, waqiRow], { note: "Keys are kept only in this browser's extension storage, sent only to their own service, and left out of exports." }),
      inUse,
      group("Units", [unitsRow]),
    );
  }

  /* ───────── 4. Sections ───────── */
  function renderPanels(p) {
    const sw = (k, label, hint) => row({ label, hint, control: toggle(NT.get("sections." + k) !== false, "sec:" + k, (v) => save("sections." + k, v)) });
    const BL = [["outside", "Weather outside", null], ["headline", "Top headline", null], ["focus", "Focus timer", null],
      ["markets", "Markets", null], ["pinterest", "Pinterest pins", null], ["sites", "Your sites' uptime", null],
      ["github", "GitHub", null], ["systems", "Services and servers", null]];
    const lines = BL.map(([k, label, hint]) => row({ label, hint, control: toggle(NT.get("layout.brief." + k) !== false, "bl:" + k, (v) => save("layout.brief." + k, v, false)) }));
    p.append(
      group("Panels", [
        sw("brief", "Daily brief", "A few lines under the search bar about your day."),
        sw("weather", "Weather", "Now, today and the week. Key W."),
        sw("news", "News", "Headlines you pick. Key N."),
        sw("focus", "Focus timer", "A timer that can block distracting sites. Key F."),
        sw("stocks", "Markets", "A stock watchlist and ticker. Key M."),
        sw("pinterest", "Pinterest", "Your boards as a mood board. Key P."),
      ], { note: "Each panel you turn on gets its own tab here." }),
      group("For developers", [
        sw("github", "GitHub", "Open pull requests and issues."),
        sw("projects", "Site uptime", "Is your website up?"),
        sw("services", "Service status", "GitHub, Vercel, Cloudflare and more."),
        sw("localhost", "Local servers", "Dev servers running on this computer."),
      ], { note: "Off unless you build software." }),
      group("What the brief says", lines),
    );
  }


  /* ───────── 5. News ───────── */
  function renderNews(p, opts) {
    const cc = NT.country ? NT.country() : "";
    const localSw = toggle(NT.get("news.local") !== false, "news-local", async (v) => {
      if (v && cc) await NT.ensureOrigins(["https://news.google.com/"]);
      save("news.local", v, false);
    }, !cc);
    p.append(group("Local", [row({
      label: cc ? `Local news · ${COUNTRIES[cc].name}` : "Local news",
      hint: cc ? "A tab with Google News for your country, first in the list." : "Pick your country in General first.",
      control: localSw,
    })]));
    const cats = rawList("news.categories").filter(isObj);
    const locate = (list, id, i) => (list[i] && String(list[i].id) === id ? i : list.findIndex((c) => c && String(c.id) === id));

    const blocks = cats.map((c, i) => {
      const id = String(c.id != null ? c.id : i);
      const label = clean(c.label) || id;
      const rawFeeds = Array.isArray(c.feeds) ? c.feeds : [];
      const feedCount = rawFeeds.filter(isObj).length;
      const open = state.expanded.has(id);

      const block = h("div", "st-group st-cat");
      if (c.on === false) block.dataset.off = "";
      if (open) block.dataset.open = "";

      const bodyId = uid("cat");
      const disc = h("button", "st-disc");
      disc.type = "button";
      disc.dataset.fk = "cat-disc:" + id;
      disc.setAttribute("aria-expanded", String(open));
      disc.setAttribute("aria-controls", bodyId);
      disc.append(icon("chev", "st-chev"), h("span", "st-cat-name", label), h("span", "st-cat-count", plural(feedCount, "feed", "feeds")));
      disc.addEventListener("click", () => {
        const now = !state.expanded.has(id);
        if (now) { state.expanded.add(id); block.dataset.open = ""; }
        else { state.expanded.delete(id); delete block.dataset.open; }
        disc.setAttribute("aria-expanded", String(now));
      });

      const move = (d) => {
        const next = rawList("news.categories");
        const k = locate(next, id, i);
        const j = k + d;
        if (k < 0 || j < 0 || j >= next.length) return;
        [next[k], next[j]] = [next[j], next[k]];
        const first = d < 0 ? "cat-up:" : "cat-down:";
        const other = d < 0 ? "cat-down:" : "cat-up:";
        save("news.categories", next, { focus: [first + id, other + id] });
        announce(`${label} moved ${d < 0 ? "up" : "down"}.`);
      };
      const up = iconBtn("up", `Move ${label} up`, "cat-up:" + id, () => move(-1), i === 0);
      const down = iconBtn("down", `Move ${label} down`, "cat-down:" + id, () => move(1), i === cats.length - 1);
      const sw = toggle(c.on !== false, "cat-on:" + id, (v) => {
        const next = rawList("news.categories");
        const k = locate(next, id, i);
        if (k < 0) return;
        next[k].on = v;
        save("news.categories", next, false);
        if (v) delete block.dataset.off; else block.dataset.off = "";
      });
      sw.setAttribute("aria-label", `Show ${label}`);

      const head = h("div", "st-cat-head");
      const tools = h("div", "st-cat-tools");
      tools.append(up, down, sw);
      head.append(disc, tools);

      /* feeds + add form (collapsible) */
      const bodyEl = h("div", "st-cat-body");
      bodyEl.id = bodyId;
      const inner = h("div", "st-cat-inner");
      const ul = h("ul", "st-items");
      rawFeeds.forEach((f, j) => isObj(f) && ul.append(item({
        name: clean(f.name), url: f.url, fk: `feed-${id}-rm:${j}`,
        rmLabel: `Remove ${clean(f.name) || NT.hostOf(f.url)} from ${label}`,
        badge: f.type && f.type !== "rss" ? "API" : "",
        fresh: opts.fresh === `feed:${id}:${f.url}`,
        onRemove: () => {
          const next = rawList("news.categories");
          const k = locate(next, id, i);
          if (k < 0 || !Array.isArray(next[k].feeds)) return;
          const [gone] = next[k].feeds.splice(j, 1);
          save("news.categories", next, { focus: [`feed-${id}-rm:${j}`, `feed-${id}-rm:${j - 1}`, `feed-${id}:name`] });
          if (gone) announce(`Removed ${clean(gone.name) || NT.hostOf(gone.url)} from ${label}.`);
        },
      })));
      if (!feedCount) ul.append(h("li", "st-empty", "No feeds. Add one below."));

      const add = addForm({
        fk: `feed-${id}`, namePh: "Name", urlPh: "https://… RSS or Atom",
        nameLabel: `Feed name for ${label}`, urlLabel: `Feed address for ${label}`,
        onSubmit: async ({ name, url, nameEl, urlEl, msg }) => {
          const now = rawList("news.categories");
          const k0 = locate(now, id, i);
          const list = k0 >= 0 && Array.isArray(now[k0].feeds) ? now[k0].feeds : [];
          const v = checkSite({ name, url, list, cap: LIMIT.feeds, noun: "feeds per category" });
          if (v.error) return fail(msg, v.error, v.field === "url" ? urlEl : v.field === "name" ? nameEl : null);
          const ok = await NT.ensureOrigins([v.url]);
          if (!ok) return fail(msg, deniedText(v.url, "feed"));
          const next = rawList("news.categories");
          const k = locate(next, id, i);
          if (k < 0) return;
          const feedsNow = Array.isArray(next[k].feeds) ? next[k].feeds : [];
          if (feedsNow.length >= LIMIT.feeds || feedsNow.some((f) => f && sameUrl(f.url, v.url))) return fail(msg, "That feed is already in the list.");
          feedsNow.push({ name: v.name, url: v.url, type: "rss" });
          next[k].feeds = feedsNow;
          save("news.categories", next, { focus: `feed-${id}:name`, clear: [`feed-${id}:name`, `feed-${id}:url`], fresh: `feed:${id}:${v.url}` });
          announce(`Added ${v.name} to ${label}.`);
        },
      });
      inner.append(ul, add.form, add.msg);
      bodyEl.append(inner);
      block.append(head, bodyEl);
      return block;
    });

    const catSec = h("section", "st-sec");
    const t = h("h4", "st-gtitle");
    t.id = uid("g");
    t.append(h("span", "mono label", "Categories"), h("span", "mono label st-meta", String(cats.length)));
    catSec.setAttribute("aria-labelledby", t.id);
    const wrap = h("div", "st-cats");
    if (blocks.length) wrap.append(...blocks);
    else wrap.append(h("p", "st-note", "No categories. Reset news to bring the defaults back."));
    catSec.append(t, wrap, h("p", "st-note", "Feeds you add must be https. Your browser asks once for access to each new site."));

    const reset = confirmBtn("Reset", "Click again to confirm", "news-reset", () => {
      state.expanded.clear();
      save("news", NT.defaults().news, { focus: "news-reset" });
      announce("News reset to defaults.");
    });
    p.append(catSec, group("Defaults", [
      row({ label: "Reset news to defaults", hint: "Restores the original categories and feeds.", control: reset, assoc: false }),
    ]));
  }

  /* ───────── 6. Projects ───────── */
  function renderProjects(p, opts) {
    const raw = rawList("projects");
    const count = raw.filter(isObj).length;
    const ul = h("ul", "st-items");
    raw.forEach((x, j) => isObj(x) && ul.append(item({
      name: clean(x.name), url: x.url, fk: `proj-rm:${j}`,
      rmLabel: `Remove ${clean(x.name) || NT.hostOf(x.url)}`,
      fresh: opts.fresh === "proj:" + x.url,
      onRemove: () => removeAt("projects", j, "proj"),
    })));
    if (!count) ul.append(h("li", "st-empty", "No projects yet. Add your first site below."));

    const add = addForm({
      fk: "proj", namePh: "Name", urlPh: "https://your-site.com",
      nameLabel: "Project name", urlLabel: "Project address",
      onSubmit: async ({ name, url, nameEl, urlEl, msg }) => {
        const v = checkSite({ name, url, list: rawList("projects"), cap: LIMIT.projects, noun: "projects" });
        if (v.error) return fail(msg, v.error, v.field === "url" ? urlEl : v.field === "name" ? nameEl : null);
        const ok = await NT.ensureOrigins([v.url]);
        if (!ok) return fail(msg, deniedText(v.url, "project"));
        const next = rawList("projects");
        if (next.length >= LIMIT.projects || next.some((x) => x && sameUrl(x.url, v.url))) return fail(msg, "That address is already in the list.");
        next.push({ name: v.name, url: v.url });
        save("projects", next, { focus: "proj:name", clear: ["proj:name", "proj:url"], fresh: "proj:" + v.url });
        announce(`Added ${v.name}.`);
      },
    });
    p.append(group("Your sites", [ul, add.form, add.msg], {
      meta: `${count} / ${LIMIT.projects}`,
      note: "Only a quick request to each address. Your browser asks once for access to each new site.",
    }));
  }

  /* ───────── 7. Developer ───────── */
  function renderDeveloper(p, opts) {
    /* GitHub username: validated live, saved on change (blur / Enter) so we don't refetch per keystroke */
    const gh = h("input");
    gh.type = "text"; gh.maxLength = 39; gh.autocomplete = "off"; gh.spellcheck = false; gh.placeholder = "username";
    gh.setAttribute("autocapitalize", "off");
    gh.value = typeof NT.get("github.user") === "string" ? NT.get("github.user") : "";
    gh.dataset.fk = "gh";
    const affix = h("div", "st-affix");
    affix.append(h("span", "st-affix-pre", "github.com/"), gh);
    const ghRow = row({ label: "Username", hint: "Shows open PRs and issues on your public repos.", control: affix, target: gh });
    const ghMsg = msgEl();
    ghRow.querySelector(".st-row-text").append(ghMsg);
    const check = () => {
      const v = gh.value.trim();
      const ok = v === "" || GH_USER.test(v);
      gh.setAttribute("aria-invalid", String(!ok));
      affix.toggleAttribute("data-invalid", !ok);
      say(ghMsg, ok ? "" : "Letters, numbers and hyphens only, up to 39 characters.", ok ? "" : "bad");
      return ok ? v : null;
    };
    const commit = () => {
      const v = check();
      if (v === null || v === NT.get("github.user")) return;
      save("github.user", v, false);
      announce(v ? `GitHub user set to ${v}.` : "GitHub user cleared.");
    };
    gh.addEventListener("input", check);
    gh.addEventListener("change", commit);
    gh.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });

    /* Localhost ports */
    const ports = rawList("ports").filter(validPort);
    const removePort = (pt, j) => {
      save("ports", rawList("ports").filter((x) => x !== pt), { focus: [`port-rm:${j}`, `port-rm:${j - 1}`, "port:input"] });
      announce(`Removed port ${pt}.`);
    };
    const chips = h("ul", "st-chips");
    chips.setAttribute("aria-label", "Ports");
    ports.forEach((pt, j) => {
      const li = h("li", "st-chip" + (opts.fresh === "port:" + pt ? " st-new" : ""));
      const rm = h("button", "st-chip-x");
      rm.type = "button";
      rm.dataset.fk = `port-rm:${j}`;
      rm.setAttribute("aria-label", `Remove port ${pt}`);
      rm.title = `Remove port ${pt}`;
      rm.append(icon("remove"));
      rm.addEventListener("click", () => removePort(pt, j));
      li.append(h("span", null, String(pt)), rm);
      chips.append(li);
    });
    if (!ports.length) chips.append(h("li", "st-empty", "No ports."));
    const pForm = h("form", "st-add st-add-one");
    pForm.noValidate = true;
    const pIn = h("input", "input");
    pIn.type = "text"; pIn.inputMode = "numeric"; pIn.maxLength = 5; pIn.autocomplete = "off"; pIn.placeholder = "Add a port, e.g. 5173";
    pIn.setAttribute("aria-label", "Port number");
    pIn.dataset.fk = "port:input"; pIn.dataset.draft = "";
    const pBtn = h("button", "btn", "Add");
    pBtn.type = "submit"; pBtn.dataset.fk = "port:add";
    const pMsg = msgEl();
    pIn.setAttribute("aria-describedby", pMsg.id);
    pIn.addEventListener("input", () => { pIn.removeAttribute("aria-invalid"); if (pMsg.dataset.tone === "bad") say(pMsg, ""); });
    pForm.append(pIn, pBtn);
    pForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = pIn.value.trim();
      const n = /^\d{1,5}$/.test(raw) ? Number(raw) : NaN;
      if (!validPort(n)) return fail(pMsg, "Enter a whole number from 1 to 65535.", pIn);
      const next = rawList("ports").filter(validPort);
      if (next.includes(n)) return fail(pMsg, `Port ${n} is already listed.`, pIn);
      if (next.length >= LIMIT.ports) return fail(pMsg, `That's the limit of ${LIMIT.ports} ports. Remove one first.`, pIn);
      next.push(n);
      save("ports", next, { focus: "port:input", clear: ["port:input"], fresh: "port:" + n });
      announce(`Added port ${n}.`);
    });

    /* Services (Statuspage.io) — stored as the site origin */
    const svcRaw = rawList("services");
    const svcCount = svcRaw.filter(isObj).length;
    const sUl = h("ul", "st-items");
    svcRaw.forEach((x, j) => isObj(x) && sUl.append(item({
      name: clean(x.name), url: x.url, fk: `svc-rm:${j}`,
      rmLabel: `Remove ${clean(x.name) || NT.hostOf(x.url)}`,
      fresh: opts.fresh === "svc:" + x.url,
      onRemove: () => removeAt("services", j, "svc"),
    })));
    if (!svcCount) sUl.append(h("li", "st-empty", "No services yet."));
    const sAdd = addForm({
      fk: "svc", namePh: "Name", urlPh: "https://www.githubstatus.com",
      nameLabel: "Service name", urlLabel: "Status page address",
      onSubmit: async ({ name, url, nameEl, urlEl, msg }) => {
        const v = checkSite({ name, url, list: rawList("services"), cap: LIMIT.services, noun: "services", origin: true });
        if (v.error) return fail(msg, v.error, v.field === "url" ? urlEl : v.field === "name" ? nameEl : null);
        const ok = await NT.ensureOrigins([v.url]);
        if (!ok) return fail(msg, deniedText(v.url, "service"));
        const next = rawList("services");
        if (next.length >= LIMIT.services || next.some((x) => x && sameUrl(x.url, v.url))) return fail(msg, "That status page is already in the list.");
        next.push({ name: v.name, url: v.url });
        save("services", next, { focus: "svc:name", clear: ["svc:name", "svc:url"], fresh: "svc:" + v.url });
        announce(`Added ${v.name}.`);
      },
    });

    const presets = h("div", "st-presets");
    for (const ps of SVC_PRESETS) {
      const have = rawList("services").some((x) => x && sameUrl(x.url, ps.url));
      const b = actionBtn((have ? "✓ " : "+ ") + ps.name, "svc-pre:" + ps.name, async () => {
        if (have) return removeAt("services", rawList("services").findIndex((x) => x && sameUrl(x.url, ps.url)), "svc");
        const ok = await NT.ensureOrigins([ps.url]);
        if (!ok) return announce(deniedText(ps.url, "service"));
        const next = rawList("services");
        if (next.length >= LIMIT.services) return;
        next.push({ ...ps });
        save("services", next, { fresh: "svc:" + ps.url });
        announce(`Added ${ps.name}.`);
      }, "btn ghost st-pre" + (have ? " on" : ""));
      b.setAttribute("aria-pressed", String(have));
      presets.append(b);
    }
    p.append(
      group("GitHub", [ghRow]),
      group("Localhost ports", [chips, pForm, pMsg], {
        meta: `${ports.length} / ${LIMIT.ports}`,
        note: "Checked on localhost. These requests never leave your machine.",
      }),
      group("Services", [presets, sUl, sAdd.form, sAdd.msg], {
        meta: `${svcCount} / ${LIMIT.services}`,
        note: "Any Statuspage.io site, for example https://www.githubstatus.com.",
      }),
    );
  }

  /* ───────── Focus: timer + blocker ───────── */
  function numIn(path, fk, min, max) {
    const i = h("input", "input st-num");
    i.type = "number"; i.min = String(min); i.max = String(max); i.step = "1";
    i.value = String(NT.get(path));
    i.dataset.fk = fk;
    i.addEventListener("change", () => {
      const n = Math.round(Number(i.value));
      if (!Number.isFinite(n) || n < min || n > max) { i.value = String(NT.get(path)); return; }
      save(path, n, false);
    });
    return i;
  }
  function chipList(values, label, fkp, onRemove) {
    const ul = h("ul", "st-chips");
    ul.setAttribute("aria-label", label);
    values.forEach((v, j) => {
      const li = h("li", "st-chip");
      const rm = h("button", "st-chip-x");
      rm.type = "button";
      rm.dataset.fk = `${fkp}-rm:${j}`;
      rm.setAttribute("aria-label", `Remove ${v}`);
      rm.append(icon("remove"));
      rm.addEventListener("click", () => onRemove(v, j));
      li.append(h("span", null, v), rm);
      ul.append(li);
    });
    if (!values.length) ul.append(h("li", "st-empty", "None yet."));
    return ul;
  }
  function oneInput({ fk, ph, label, onAdd }) {
    const f = h("form", "st-add st-add-one");
    f.noValidate = true;
    const i = h("input", "input");
    i.type = "text"; i.autocomplete = "off"; i.spellcheck = false; i.maxLength = 300; i.placeholder = ph;
    i.setAttribute("aria-label", label);
    i.dataset.fk = fk + ":input"; i.dataset.draft = "";
    const b = h("button", "btn", "Add");
    b.type = "submit";
    const msg = msgEl();
    i.setAttribute("aria-describedby", msg.id);
    f.append(i, b);
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      Promise.resolve(onAdd(i.value.trim(), i, msg)).catch((err) => { console.error(err); say(msg, "Something went wrong.", "bad"); });
    });
    return [f, msg];
  }
  function renderFocus(p) {
    const f = NT.get("focus") || {};
    const sites = Array.isArray(f.sites) ? f.sites : [];
    const blk = toggle(!!f.block, "blk", async (v) => {
      if (v && NT.focus) {
        const ok = await NT.focus.allowBlock(sites);
        if (!ok) { announce(NT.focus.lastError ? `The browser refused the request: ${NT.focus.lastError}` : "Permission wasn't given, so blocking stays off."); return renderPanel(); }
      }
      save("focus.block", v);
    });
    const mode = seg({
      options: [{ value: "focus", label: "During focus" }, { value: "always", label: "Always" }],
      value: f.blockMode === "always" ? "always" : "focus", fk: "blkmode",
      onChange: (v) => save("focus.blockMode", v, false),
    });
    const list = chipList(sites, "Blocked sites", "blk", (v) => { save("focus.sites", sites.filter((x) => x !== v), { focus: "blk:input" }); announce(`Unblocked ${v}.`); });
    const [form, msg] = oneInput({
      fk: "blk", ph: "youtube.com", label: "Site to block",
      onAdd: async (v, input) => {
        const d = NT.toDomain ? NT.toDomain(v) : null;
        if (!d) return fail(msg, "Enter a domain, like youtube.com.", input);
        if (sites.includes(d)) return fail(msg, `${d} is already blocked.`, input);
        if (sites.length >= LIMIT.block) return fail(msg, `That's the limit of ${LIMIT.block} sites.`, input);
        if (f.block && NT.focus && !(await NT.focus.allowBlock([d]))) return fail(msg, `Permission for ${d} wasn't given, so it can't be blocked yet.`, input);
        save("focus.sites", [...sites, d], { focus: "blk:input", clear: ["blk:input"] });
        announce(`Blocking ${d}.`);
      },
    });
    p.append(
      group("Timer", [
        row({ label: "Focus length", hint: "Minutes, 1 to 240.", control: numIn("focus.work", "work", 1, 240) }),
        row({ label: "Break length", hint: "Minutes, 1 to 60.", control: numIn("focus.rest", "rest", 1, 60) }),
      ]),
      (() => {
        // shown only while blocking is on but Foyer lacks access to some of the sites
        const slot = h("div");
        if (f.block && sites.length && NT.focus) NT.focus.missing(sites).then((need) => {
          if (!need) return;
          const give = actionBtn("Give permission", "blk-perm", async () => { if (await NT.focus.allowBlock(sites)) renderPanel({ focus: "blk" }); }, "btn");
          slot.replaceWith(group("Permission needed", [row({ label: "Foyer can't block these sites yet", hint: "Your browser asks once. Without it the blocker does nothing.", control: give, assoc: false, cls: "st-warn" })]));
        });
        return slot;
      })(),
      group("Site blocker", [
        row({ label: "Block sites", hint: "Blocked sites open a quiet Foyer page instead. Their short links, embeds and videos on other sites are blocked too (YouTube in a search page, for one). Needs one extra permission, asked for when you turn this on.", control: blk }),
        row({ label: "When", hint: "During focus blocks only while a focus session runs (press F, then Start). Always blocks all the time.", control: mode, stack: true }),
        list, form, msg,
      ], { meta: `${sites.length} / ${LIMIT.block}` }),
    );
  }

  /* ───────── Pinterest ───────── */
  function renderPinterest(p, opts) {
    const boards = rawList("pinterest.boards").filter(isObj);
    const ul = h("ul", "st-items");
    boards.forEach((b, j) => ul.append(item({
      name: clean(b.name), url: b.url, fk: `pn-rm:${j}`, rmLabel: `Remove ${clean(b.name)}`,
      fresh: opts.fresh === "pn:" + b.url,
      onRemove: () => removeAt("pinterest.boards", j, "pn"),
    })));
    if (!boards.length) ul.append(h("li", "st-empty", "No boards yet."));
    const [form, msg] = oneInput({
      fk: "pn", ph: "pinterest.com/username/board-name", label: "Pinterest board or profile link",
      onAdd: async (v, input) => {
        const f = NT.pinFeed ? NT.pinFeed(v) : null;
        if (!f) return fail(msg, "Paste a public board or profile link from pinterest.com.", input);
        if (boards.some((b) => b.url === f.page)) return fail(msg, "That board is already added.", input);
        if (boards.length >= LIMIT.boards) return fail(msg, `That's the limit of ${LIMIT.boards} boards.`, input);
        const ok = await NT.ensureOrigins(["https://www.pinterest.com/"]);
        if (!ok) return fail(msg, "Access to pinterest.com wasn't granted, so the board wasn't added.");
        save("pinterest.boards", [...boards, { name: clean(f.name), url: f.page }], { focus: "pn:input", clear: ["pn:input"], fresh: "pn:" + f.page });
        announce(`Added ${f.name}.`);
      },
    });
    p.append(group("Boards", [ul, form, msg], { meta: `${boards.length} / ${LIMIT.boards}`, note: "Boards must be public. New pins show within 30 minutes." }));
  }

  /* ───────── Markets ───────── */
  function renderStocks(p) {
    const syms = rawList("stocks.symbols").filter((x) => typeof x === "string");
    const list = chipList(syms, "Watchlist", "sym", (v) => save("stocks.symbols", syms.filter((x) => x !== v), { focus: "sym:input" }));
    const home = NT.country && NT.country() && COUNTRIES[NT.country()].market;
    const mkKeys = Object.keys(MARKETS).sort((x, y) => (x === home ? -1 : y === home ? 1 : 0));
    const mSel = h("select", "input st-select");
    mSel.dataset.fk = "mkt";
    for (const k of mkKeys) { const o = h("option", null, MARKETS[k].name + (k === home ? " (yours)" : "")); o.value = k; mSel.append(o); }
    mSel.value = state.market && MARKETS[state.market] ? state.market : mkKeys[0];
    mSel.addEventListener("change", () => { state.market = mSel.value; renderPanel({ focus: "mkt" }); });
    const quick = h("div", "st-presets");
    for (const t of (MARKETS[mSel.value] || { list: TICKERS }).list) {
      const have = syms.includes(t.s);
      const b = actionBtn((have ? "✓ " : "+ ") + t.name, "tk:" + t.s, () => save("stocks.symbols", have ? syms.filter((x) => x !== t.s) : [...syms, t.s].slice(0, LIMIT.symbols)), "btn ghost st-pre" + (have ? " on" : ""));
      b.setAttribute("aria-pressed", String(have));
      quick.append(b);
    }
    const [form, msg] = oneInput({
      fk: "sym", ph: "AAPL, ^NSEI, INFY.NS", label: "Symbol",
      onAdd: (v, input) => {
        const s = v.toUpperCase();
        if (!NT.SYMBOL || !NT.SYMBOL.test(s)) return fail(msg, "Use a Yahoo Finance symbol, like AAPL or ^NSEI.", input);
        if (syms.includes(s)) return fail(msg, `${s} is already on the list.`, input);
        if (syms.length >= LIMIT.symbols) return fail(msg, `That's the limit of ${LIMIT.symbols} symbols.`, input);
        save("stocks.symbols", [...syms, s], { focus: "sym:input", clear: ["sym:input"] });
        announce(`Added ${s}.`);
      },
    });
    const tape = toggle(NT.get("stocks.tape") !== false, "tape", (v) => save("stocks.tape", v, false));
    p.append(
      group("Ticker tape", [row({ label: "Scrolling ticker", hint: "Your watchlist runs along the bottom edge. Hover to pause.", control: tape })]),
      group("Quick add", [row({ label: "Market", control: mSel }), quick]),
      group("Watchlist", [list, form, msg], { meta: `${syms.length} / ${LIMIT.symbols}`, note: "Quotes from Yahoo Finance, delayed. Not advice." }),
    );
  }

  /* ───────── 8. Data & privacy ───────── */
  function exportSettings() {
    const all = NT.all();
    if (isObj(all.weather)) { all.weather.accuweatherKey = ""; all.weather.waqiToken = ""; }   // API keys never leave this browser
    const blob = new Blob([JSON.stringify(all, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = h("a");
    a.href = url;
    a.download = "foyer-settings.json";
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function cleanSites(arr, cap, origin) {
    if (!Array.isArray(arr)) return undefined;
    const out = [], seen = new Set();
    for (const x of arr) {
      if (out.length >= cap) break;
      if (!isObj(x)) continue;
      let u = httpsUrl(typeof x.url === "string" ? x.url : "");
      if (!u) continue;
      if (origin) u = new URL(u).origin;
      if (seen.has(u)) continue;
      seen.add(u);
      out.push({ name: clean(x.name) || NT.hostOf(u), url: u });
    }
    return out;
  }
  function cleanPorts(arr) {
    if (!Array.isArray(arr)) return undefined;
    return [...new Set(arr.filter(validPort))].slice(0, LIMIT.ports);
  }
  function cleanPins(arr) {
    if (!Array.isArray(arr)) return undefined;
    const out = [];
    for (const x of arr) {
      if (out.length >= LIMIT.pins) break;
      const u = isObj(x) && NT.safeUrl(typeof x.url === "string" ? x.url : "");
      if (u) out.push({ label: clean(x.label) || NT.hostOf(u), url: u });
    }
    return out;
  }
  function cleanCats(arr) {
    if (!Array.isArray(arr)) return undefined;
    const out = [], ids = new Set();
    for (const c of arr) {
      if (out.length >= LIMIT.categories) break;
      if (!isObj(c)) continue;
      const id = typeof c.id === "string" ? c.id.trim().slice(0, 32) : "";
      if (!/^[\w-]+$/.test(id) || ids.has(id)) continue;
      ids.add(id);
      const feeds = [];
      for (const f of Array.isArray(c.feeds) ? c.feeds : []) {
        if (feeds.length >= LIMIT.feeds) break;
        if (!isObj(f)) continue;
        const u = httpsUrl(typeof f.url === "string" ? f.url : "");
        const type = FEED_TYPES.includes(f.type) ? f.type : "rss";
        if (!u || feeds.some((g) => g.url === u && g.type === type)) continue;
        const feed = { name: clean(f.name) || NT.hostOf(u), url: u, type };
        if (["india", "us", "global"].includes(f.region)) feed.region = f.region;
        feeds.push(feed);
      }
      out.push({ id, label: clean(c.label) || id, on: c.on !== false, feeds });
    }
    return out;
  }
  /* Defence in depth on import: NT.replaceSettings checks keys and types; this also vets values. */
  function cleanImport(src) {
    const o = JSON.parse(JSON.stringify(src));
    const fix = (obj, k, fn) => {
      if (!own(obj, k)) return;
      const v = fn(obj[k]);
      if (v === undefined) delete obj[k]; else obj[k] = v;
    };
    const oneOf = (list) => (v) => (list.includes(v) ? v : undefined);
    fix(o.profile, "name", (v) => clean(v));
    fix(o.appearance, "theme", oneOf(["system", "light", "dark", "ultra", ...Object.keys(THEMES)]));
    fix(o.appearance, "accent", (v) => (v === "" || HEX.test(v) ? String(v).toLowerCase() : undefined));
    fix(o.profile, "country", (v) => (v === "" || own(COUNTRIES, v) ? v : undefined));
    fix(o.news, "local", (v) => (typeof v === "boolean" ? v : undefined));
    fix(o.stocks, "tape", (v) => (typeof v === "boolean" ? v : undefined));
    fix(o.appearance, "motion", oneOf(["full", "reduced"]));
    fix(o.search, "engine", (v) => (own(ENGINES, v) ? v : undefined));
    fix(o.search, "custom", (v) => engineUrl(v) || "");
    if (isObj(o.search) && o.search.engine === "custom" && !o.search.custom) delete o.search.engine;
    fix(o.weather, "mode", oneOf(["auto", "city"]));
    fix(o.weather, "units", oneOf(["metric", "imperial"]));
    fix(o.weather, "city", cleanCity);
    fix(o.weather, "precise", (v) => (typeof v === "boolean" ? v : undefined));
    fix(o.weather, "provider", oneOf(["openmeteo", "accuweather"]));
    fix(o.weather, "aqiSource", oneOf(["openmeteo", "waqi"]));
    fix(o.weather, "accuweatherKey", cleanKey);
    fix(o.weather, "waqiToken", cleanKey);
    if (isObj(o.weather) && o.weather.mode === "city" && !o.weather.city) o.weather.mode = "auto";
    fix(o.github, "user", (v) => { const u = clean(v, 39); return u === "" || GH_USER.test(u) ? u : undefined; });
    fix(o, "projects", (v) => cleanSites(v, LIMIT.projects, false));
    fix(o, "services", (v) => cleanSites(v, LIMIT.services, true));
    fix(o, "ports", cleanPorts);
    fix(o, "pins", cleanPins);
    fix(o.news, "categories", cleanCats);
    fix(o.news, "perCategory", (v) => (Number.isInteger(v) && v >= 1 && v <= 50 ? v : undefined));
    fix(o.news, "tab", (v) => (typeof v === "string" ? v.slice(0, 32) : undefined));
    fix(o.profile, "loadout", (v) => (v === "" || own(LOADOUTS, v) ? v : undefined));
    fix(o.search, "ai", (v) => (v === "off" || own(AIS, v) ? v : undefined));
    fix(o.focus, "work", (v) => (Number.isInteger(v) && v >= 1 && v <= 240 ? v : undefined));
    fix(o.focus, "rest", (v) => (Number.isInteger(v) && v >= 1 && v <= 60 ? v : undefined));
    fix(o.focus, "block", () => undefined);   // re-enabling the blocker needs a fresh permission click
    fix(o.focus, "blockMode", oneOf(["focus", "always"]));
    fix(o.focus, "sites", (v) => (Array.isArray(v) ? [...new Set(v.map((x) => NT.toDomain && NT.toDomain(x)).filter(Boolean))].slice(0, LIMIT.block) : undefined));
    fix(o.pinterest, "boards", (v) => (Array.isArray(v) ? v.map((b) => isObj(b) && NT.pinFeed && NT.pinFeed(b.url)).filter(Boolean).slice(0, LIMIT.boards).map((f) => ({ name: clean(f.name), url: f.page })) : undefined));
    fix(o.stocks, "symbols", (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && NT.SYMBOL && NT.SYMBOL.test(x)))].slice(0, LIMIT.symbols) : undefined));
    return o;
  }

  /* Hosts in the current settings that Foyer has no access to yet (e.g. after an import). */
  async function missingAccess() {
    if (!NT.isExt || !chrome.permissions || !chrome.permissions.contains) return [];
    const s = NT.all();
    const urls = [...(s.projects || []), ...(s.services || [])].map((x) => x && x.url);
    ((s.news && s.news.categories) || []).forEach((c) => (c.feeds || []).forEach((f) => { if (f && f.type === "rss") urls.push(f.url); }));
    const out = [], seen = new Set();
    for (const u of urls) {
      const pat = NT.originPattern(u);
      if (!pat || seen.has(pat) || !httpsUrl(u)) continue;
      seen.add(pat);
      try { if (!(await chrome.permissions.contains({ origins: [pat] }))) out.push(u); } catch { /* ignore */ }
    }
    return out;
  }

  async function importFile(f) {
    if (f.size > IMPORT_MAX) return { text: "That file is larger than 256 KB, so it wasn't imported.", tone: "bad" };
    let data;
    try { data = JSON.parse(await f.text()); } catch { return { text: "That file isn't valid JSON.", tone: "bad" }; }
    if (!isObj(data) || Object.getPrototypeOf(data) !== Object.prototype) return { text: "That file doesn't contain settings.", tone: "bad" };
    const known = NT.defaults();
    if (!Object.keys(data).some((k) => own(known, k))) return { text: "That file doesn't look like Foyer settings.", tone: "bad" };
    writing++;
    try { NT.replaceSettings(cleanImport(data)); } finally { writing--; }
    applyTheme(NT.get("appearance.theme"), NT.get("appearance.motion"));
    state.pendingCustom = state.pendingCity = false;
    state.expanded.clear();
    state.needAccess = await missingAccess();
    return { text: "Settings imported." };
  }

  function wipeEverything() {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith("nt.")).forEach((k) => NT.store.del(k.slice(3)));
    } catch (e) { console.warn("reset", e); }
    location.reload();
  }

  function renderData(p) {
    const msg = msgEl();
    msg.classList.add("st-msg-out");
    if (state.flash) { say(msg, state.flash.text, state.flash.tone); state.flash = null; }

    const file = h("input");
    file.type = "file";
    file.accept = "application/json,.json";
    file.hidden = true;
    file.tabIndex = -1;
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      say(msg, "Importing…");
      let r;
      try { r = await importFile(f); } catch (e) { console.error("import", e); r = { text: "Couldn't read that file.", tone: "bad" }; }
      if (!isOpen) return;
      if (r.tone === "bad") { say(msg, r.text, "bad"); return; }
      state.flash = r;
      renderPanel({ clear: "all", focus: "import" });
      announce(r.text);
    });

    const exp = actionBtn("Export", "export", () => { exportSettings(); say(msg, "Exported foyer-settings.json."); });
    const imp = actionBtn("Import…", "import", () => file.click());
    const backup = [
      row({ label: "Export settings", hint: "Download every setting as a JSON file.", control: exp, assoc: false }),
      row({ label: "Import settings", hint: "Replace your settings from a file (256 KB max).", control: imp, assoc: false }),
    ];

    let access = null;
    if (state.needAccess.length) {
      const n = state.needAccess.length;
      const allow = actionBtn("Allow", "allow", async () => {
        const ok = await NT.ensureOrigins(state.needAccess);
        if (ok) state.needAccess = [];
        state.flash = ok ? { text: "Access granted." } : { text: "Access wasn't granted. Those sites won't load until you allow them.", tone: "bad" };
        renderPanel({ focus: ["allow", "import"] });
      }, "btn");
      access = row({ label: `${plural(n, "site needs", "sites need")} access`, hint: "Imported feeds, projects or status pages on new hosts. Your browser asks once.", control: allow, assoc: false });
    }

    const clear = actionBtn("Clear", "clear-cache", () => { NT.store.clearCache(); location.reload(); });
    const reset = confirmBtn("Reset", "Click again to confirm", "reset-all", wipeEverything);

    /* privacy summary */
    const eng = ENGINES[NT.get("search.engine")] || {};
    const suggest = NT.get("search.suggestions") && eng.suggest ? `${eng.name}, only while you type` : "Off";
    const user = NT.get("github.user");
    const dl = (pairs) => {
      const d = h("dl", "st-dl");
      for (const [k, v] of pairs) {
        const r = h("div");
        r.append(h("dt", null, k), h("dd", null, v));
        d.append(r);
      }
      return d;
    };
    const facts = dl([
      ["Accounts", "None. There is nothing to sign in to."],
      ["Analytics", "None. No tracking, no telemetry."],
      ["Storage", "Everything stays in this browser."],
    ]);
    const sends = dl([
      ["Weather", NT.get("weather.provider") === "accuweather" ? "AccuWeather with your key (Open-Meteo as fallback)." : "Open-Meteo, for the forecast."],
      ["Air quality", NT.get("weather.aqiSource") === "waqi" ? "WAQI with your token, for the nearest station." : "Open-Meteo (CAMS model)."],
      ["Place name", "BigDataCloud, with rounded coordinates."],
      ["Suggestions", suggest + "."],
      ["News", "Each feed's own site."],
      ["Status", "Your status pages and your projects."],
      ["GitHub", user ? `GitHub's public API, for ${user}.` : "Not used."],
      ["Localhost", "Your own machine only."],
    ]);

    let version = "Foyer";
    try { if (NT.isExt) version += " " + chrome.runtime.getManifest().version; } catch { /* ignore */ }

    p.append(
      group("Backup", [...backup, access]),
      msg,
      group("Reset", [
        row({ label: "Clear cached data", hint: "Forget stored weather, news and status responses. Settings stay. The page reloads.", control: clear, assoc: false }),
        row({ label: "Reset everything", hint: "Restore every default and clear the cache. This can't be undone.", control: reset, assoc: false }),
      ]),
      group("Privacy in short", [facts]),
      group("Requests go to", [sends], { note: "Nothing else is contacted. Removing a site from a list stops its requests." }),
      h("p", "st-ver mono label", version),
    );
    p.append(file);
  }

  /* ───────── drawer shell ───────── */
  function build() {
    root.classList.add("st-root");

    const overlay = h("div", "st-overlay");
    overlay.addEventListener("click", close);

    drawer = h("div", "st-drawer");
    drawer.id = "st-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", "st-title");
    drawer.tabIndex = -1;
    drawer.inert = true;

    const head = h("header", "st-head");
    const ht = h("div", "st-head-text");
    const title = h("h2", "st-title", "Settings");
    title.id = "st-title";
    ht.append(h("span", "mono label st-eyebrow", "Changes save instantly"), title);
    const x = h("button", "st-close");
    x.type = "button";
    x.setAttribute("aria-label", "Close settings");
    x.title = "Close (Esc)";
    x.append(icon("close"));
    x.addEventListener("click", close);
    head.append(ht, x);

    nav = h("div", "st-nav");
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", "Settings sections");
    makeTabs();
    nav.addEventListener("keydown", (e) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const j = arrowStep(e, i, tabs.length, 4);
      if (j < 0) return;
      e.preventDefault();
      tabs[j].focus();
      select(j);
    });
    const navWrap = h("div", "st-navwrap");
    navWrap.append(nav);

    body = h("div", "st-body");
    body.id = "st-body";
    body.setAttribute("role", "tabpanel");
    body.addEventListener("scroll", () => drawer.toggleAttribute("data-scrolled", body.scrollTop > 2), { passive: true });

    /* the live region sits inside the dialog: aria-modal hides everything outside it */
    drawer.append(head, navWrap, body, live);
    drawer.addEventListener("keydown", onKey);
    root.append(overlay, drawer);
  }

  /* (Re)build the tab strip from the tabs that are visible now, keeping the open one if it still is. */
  function makeTabs() {
    const keep = VIS[current] && VIS[current].id;
    VIS = visible();
    current = Math.max(0, VIS.findIndex((x) => x.id === keep));
    tabs = VIS.map((sec, i) => {
      const b = h("button", "st-tab");
      b.type = "button";
      b.id = "st-tab-" + sec.id;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", "st-body");
      const n = h("span", "st-n", NT.pad(i + 1));
      n.setAttribute("aria-hidden", "true");
      b.append(n, h("span", null, sec.tab));
      b.addEventListener("click", () => select(i));
      return b;
    });
    nav.replaceChildren(...tabs);
    nav.style.setProperty("--rows", String(Math.ceil(tabs.length / 4)));
  }

  function syncTabs() {
    nav.dataset.i = String(current);
    tabs.forEach((t, j) => {
      t.setAttribute("aria-selected", String(j === current));
      t.tabIndex = j === current ? 0 : -1;
    });
    body.setAttribute("aria-labelledby", tabs[current].id);
  }

  function select(i) {
    if (i === current) return;
    current = i;
    state.pendingCustom = state.pendingCity = false;
    syncTabs();
    renderPanel({ enter: true });
  }

  const findFk = (k) => body.querySelector(`[data-fk="${CSS.escape(k)}"]`);

  /* (Re)draw the open section. Keeps scroll, focus (by data-fk) and unsaved drafts in add forms.
     opts: { enter, focus: key | [keys], clear: [keys] | "all", fresh } */
  function renderPanel(opts = {}) {
    if (!body) return;
    const sec = VIS[current];
    const act = document.activeElement;
    const inBody = !!act && body.contains(act);
    const keys = [].concat(opts.focus || [], inBody && act.dataset && act.dataset.fk ? [act.dataset.fk] : []);
    const drafts = new Map();
    if (opts.clear !== "all") {
      const skip = opts.clear || [];
      body.querySelectorAll("[data-draft]").forEach((el) => {
        if (el.value && !skip.includes(el.dataset.fk)) drafts.set(el.dataset.fk, el.value);
      });
    }
    const top = body.scrollTop;

    const panel = h("div", "st-panel" + (opts.enter ? " st-enter" : ""));
    const intro = h("header", "st-intro");
    const title = h("h3", "st-h", sec.title);
    title.tabIndex = -1;
    intro.append(h("span", "mono label st-idx", `${NT.pad(current + 1)} / ${NT.pad(VIS.length)}`), title, h("p", "st-desc", sec.desc));
    panel.append(intro);
    try { sec.render(panel, opts); }
    catch (e) { console.error("settings", e); panel.append(h("p", "st-note", "This section couldn't be shown.")); }
    body.replaceChildren(panel);

    drafts.forEach((v, k) => { const el = findFk(k); if (el && "value" in el) el.value = v; });
    body.scrollTop = opts.enter ? 0 : top;
    if (opts.enter) drawer.removeAttribute("data-scrolled");

    if (keys.length || inBody) {
      const usable = (el) => el && !el.disabled && el.getClientRects().length > 0;
      const target = keys.map(findFk).find(usable) || title;
      target.focus({ preventScroll: true });
      if (target !== title && target.scrollIntoView) target.scrollIntoView({ block: "nearest" });
    }
  }

  function focusables() {
    return [...drawer.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((el) =>
      !el.disabled && el.tabIndex >= 0 && !el.closest("[hidden]") && el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden");
  }

  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    const f = focusables();
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || !drawer.contains(a) || a === drawer)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !drawer.contains(a))) { e.preventDefault(); first.focus(); }
  }

  function open(section) {
    if (!isOpen) makeTabs();
    if (typeof section === "string") {
      const id = ALIAS[section] || section;
      const i = VIS.findIndex((x) => x.id === id);
      if (i >= 0 && i !== current) {
        current = i;
        if (isOpen) { syncTabs(); renderPanel({ enter: true }); }
      }
    }
    if (isOpen) return;
    isOpen = true;
    syncTabs();
    drawer.inert = false;
    root.dataset.open = "";
    document.documentElement.classList.add("st-lock");
    if (gear) gear.setAttribute("aria-expanded", "true");
    renderPanel({ enter: true });
    tabs[current].focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    clearTimeout(cityTimer);
    citySeq++;
    state.pendingCustom = state.pendingCity = false;
    delete root.dataset.open;
    document.documentElement.classList.remove("st-lock");
    if (gear) {
      gear.setAttribute("aria-expanded", "false");
      gear.focus({ preventScroll: true }); /* blurs any field first, so pending "change" commits run */
    }
    drawer.inert = true;
  }

  /* ───────── init ───────── */
  build();

  if (gear) {
    gear.setAttribute("aria-expanded", "false");
    gear.setAttribute("aria-controls", "st-drawer");
    gear.addEventListener("click", () => (isOpen ? close() : open()));
  }

  const typing = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "," || isOpen || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return;
    if (typing(e.target)) return;
    e.preventDefault();
    open();
  });

  /* keep focus inside the dialog while it is open */
  document.addEventListener("focusin", (e) => {
    if (!isOpen || root.contains(e.target)) return;
    const f = focusables();
    (f[0] || drawer).focus({ preventScroll: true });
  });

  /* settings changed elsewhere (other modules, import): redraw the open section */
  NT.on("settings", ({ path }) => {
    if (!isOpen) return;
    if (NT.touches(path, "sections")) {
      const before = VIS.map((x) => x.id).join();
      makeTabs();
      if (VIS.map((x) => x.id).join() !== before) { syncTabs(); if (writing) renderPanel(); }
    }
    if (writing) return;
    renderPanel();
  });

  NT.settings = { open, close, isOpen: () => isOpen };
})();

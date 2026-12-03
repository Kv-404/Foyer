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
  const LIMIT = { projects: 24, feeds: 40, ports: 16, services: 12, pins: 48, categories: 12 };
  const NAME_MAX = 40;
  const IMPORT_MAX = 256 * 1024;
  const GH_USER = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
  const API_KEY = /^[A-Za-z0-9_-]{8,64}$/;   // AccuWeather key / WAQI token (same rule as weather.js)
  const cleanKey = (v) => { const k = typeof v === "string" ? v.trim() : ""; return API_KEY.test(k) ? k : ""; };
  const FEED_TYPES = ["rss", "hn", "lobsters", "devto"];
  const SECTION_INFO = {
    brief: ["Daily brief", "A short written summary of your day."],
    weather: ["Weather", "Current conditions and the forecast."],
    pins: ["Pinned sites", "Your shortcuts, opened with keys 1 to 9."],
    bookmarks: ["Bookmarks bar", "Your browser's bookmarks bar, in the top bar."],
    news: ["News", "One merged feed of headlines, filterable by category."],
    projects: ["Projects", "Status and latency of your sites."],
    github: ["GitHub", "Open PRs and issues on your repos."],
    localhost: ["Localhost", "Dev servers running on this machine."],
    services: ["Services", "Status of the services you rely on."],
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
  const applyTheme = (t, m) => { if (typeof window.NT_applyTheme === "function") window.NT_applyTheme(t, m); };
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
  const SECTIONS = [
    { id: "general", tab: "General", title: "General", desc: "Greeting, appearance and clock.", render: renderGeneral },
    { id: "search", tab: "Search", title: "Search", desc: "Where your searches go, and what is sent while you type.", render: renderSearch },
    { id: "weather", tab: "Weather", title: "Weather", desc: "Location and units for the forecast and air quality.", render: renderWeather },
    { id: "sections", tab: "Sections", title: "Sections", desc: "Choose which blocks appear on the page.", render: renderSections },
    { id: "news", tab: "News", title: "News", desc: "Categories and the feeds behind them. Everything on is merged into the All view; turn off what you don't read.", render: renderNews },
    { id: "projects", tab: "Projects", title: "Projects", desc: "Your deployed sites. Checked every 5 minutes for status and latency.", render: renderProjects },
    { id: "developer", tab: "Developer", title: "Developer", desc: "GitHub activity, local dev servers and the services you rely on.", render: renderDeveloper },
    { id: "data", tab: "Data", title: "Data & privacy", desc: "Back up, restore or reset. What leaves this browser, and where it goes.", render: renderData },
  ];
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
  function renderGeneral(p) {
    const a = NT.get("appearance") || {};

    const name = h("input", "input st-in");
    name.type = "text"; name.maxLength = NAME_MAX; name.autocomplete = "off"; name.spellcheck = false;
    name.placeholder = "Optional";
    name.value = clean(NT.get("profile.name"));
    name.dataset.fk = "name";
    name.addEventListener("input", () => save("profile.name", clean(name.value), false));

    const theme = seg({
      options: [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "ultra", label: "Ultra dark" }],
      value: a.theme, fk: "theme",
      onChange: (v) => { save("appearance.theme", v, false); applyTheme(v); },
    });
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

    p.append(
      group("Profile", [
        row({ label: "Your name", hint: "Used in the greeting. Leave empty for a plain hello.", control: name }),
      ]),
      group("Appearance", [
        row({ label: "Theme", hint: "System follows your device. Ultra dark is pure black.", control: theme }),
        row({ label: "Motion", hint: "Reduced turns animation off. Your device setting is always respected.", control: motion }),
      ]),
      group("Clock", [fmtRow, row({ label: "Show seconds", control: secs })]),
    );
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
    p.append(engSec, group("New tab", [focRow]), group("Privacy", [suggRow]));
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
  function renderSections(p) {
    const s = NT.get("sections") || {};
    const rows = Object.keys(s).filter((k) => typeof s[k] === "boolean").map((k) => {
      const [label, hint] = SECTION_INFO[k] || [k.charAt(0).toUpperCase() + k.slice(1), null];
      return row({ label, hint, control: toggle(s[k], "sec:" + k, (v) => save("sections." + k, v, false)) });
    });
    p.append(group("Show on the page", rows, { note: "Pins are edited on the page with Edit." }));
  }

  /* ───────── 5. News ───────── */
  function renderNews(p, opts) {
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

    p.append(
      group("GitHub", [ghRow]),
      group("Localhost ports", [chips, pForm, pMsg], {
        meta: `${ports.length} / ${LIMIT.ports}`,
        note: "Checked on localhost. These requests never leave your machine.",
      }),
      group("Services", [sUl, sAdd.form, sAdd.msg], {
        meta: `${svcCount} / ${LIMIT.services}`,
        note: "Any Statuspage.io site, for example https://www.githubstatus.com.",
      }),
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
    fix(o.appearance, "theme", oneOf(["system", "light", "dark", "ultra"]));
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
    tabs = SECTIONS.map((s, i) => {
      const b = h("button", "st-tab");
      b.type = "button";
      b.id = "st-tab-" + s.id;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", "st-body");
      const n = h("span", "st-n", NT.pad(i + 1));
      n.setAttribute("aria-hidden", "true");
      b.append(n, h("span", null, s.tab));
      b.addEventListener("click", () => select(i));
      return b;
    });
    nav.append(...tabs);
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
    const sec = SECTIONS[current];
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
    intro.append(h("span", "mono label st-idx", `${NT.pad(current + 1)} / ${NT.pad(SECTIONS.length)}`), title, h("p", "st-desc", sec.desc));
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
    if (typeof section === "string") {
      const i = SECTIONS.findIndex((s) => s.id === section);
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
  NT.on("settings", () => {
    if (writing || !isOpen) return;
    renderPanel();
  });

  NT.settings = { open, close, isOpen: () => isOpen };
})();

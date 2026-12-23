/* TWO THOUSAND LINES of settings. Shittiest thing I've ever written, weirdly proud of it.
   Everything saves as you change it. What you type never touches innerHTML. */
(() => {
  "use strict";
  const NT = window.NT;
  const root = document.getElementById("settings-root");
  if (!NT || typeof NT.el !== "function" || !root) return;

  const h = NT.el;
  const gear = NT.$("open-settings");
  const ENGINES = typeof NT_ENGINES === "object" && NT_ENGINES ? NT_ENGINES : {};
  const LIMIT = { projects: 24, ports: 16, services: 12, pins: 96, block: 100, boards: 12, symbols: 30 };
  const AIS = typeof NT_AI === "object" && NT_AI ? NT_AI : {};
  const SVC_PRESETS = typeof NT_SERVICE_PRESETS === "object" ? NT_SERVICE_PRESETS : [];
  const TICKERS = typeof NT_TICKERS === "object" ? NT_TICKERS : [];
  const MARKETS = typeof NT_MARKETS === "object" ? NT_MARKETS : {};
  const COUNTRIES = typeof NT_COUNTRIES === "object" ? NT_COUNTRIES : {};
  const HEX = /^#[0-9a-f]{6}$/i;
  const NAME_MAX = 40;
  const IMPORT_MAX = 256 * 1024;
  const GH_USER = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
  const API_KEY = /^[A-Za-z0-9_-]{8,64}$/;   // keys and tokens, same rule as weather.js
  const cleanKey = (v) => { const k = typeof v === "string" ? v.trim() : ""; return API_KEY.test(k) ? k : ""; };

  /* HELPERS */
  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  const own = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
  const scrubText = (v, max = NAME_MAX) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  /* "example.com" → "https://example.com" */
  const slapHttpsOnIt = (v) => {
    const s = String(v == null ? "" : v).trim();
    return s && !/^[a-z][a-z\d+.-]*:/i.test(s) ? "https://" + s : s;
  };
  const httpsUrl = (v) => { const u = NT.safeUrl(v); return u && u.startsWith("https://") ? u : null; };
  const sameDamnUrl = (a, b) => { const x = NT.safeUrl(a); return !!x && x === NT.safeUrl(b); };
  // %s never goes in the host, or a stranger gets every search
  const isThisEngineSafe = (v) => { const u = httpsUrl(slapHttpsOnIt(v)); const a = u && /^https:\/\/[^/?#]*/i.exec(u); return u && u.includes("%s") && a && !a[0].includes("%s") ? u : null; };
  const validPort = (n) => Number.isInteger(n) && n >= 1 && n <= 65535;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const rawList = (path) => { const v = NT.get(path); return Array.isArray(v) ? v : []; };
  let uidN = 0;
  const uid = (p) => `st-${p}-${++uidN}`;

  function washTheCity(c) {
    if (!isObj(c)) return null;
    const lat = typeof c.lat === "number" ? c.lat : c.latitude;
    const lon = typeof c.lon === "number" ? c.lon : c.longitude;
    const name = scrubText(c.name, 80);
    if (!name || typeof lat !== "number" || typeof lon !== "number") return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return {
      name, admin1: scrubText(c.admin1, 80), country: scrubText(c.country, 80),
      lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, // about 1 km, same as weather.js
    };
  }
  const cityLabel = (c) => [...new Set([c.name, c.admin1, c.country].filter(Boolean))].join(", ");
  const coords = (c) => `${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}`;

  /* STATE */
  /* Three tabs hold nearly everything. A tool's own options are one step in, from the Edit button beside its switch.
     "when" hides pages for things you've turned off. */
  const on = (k) => NT.get("sections." + k) !== false;
  const dev = () => ["github", "projects", "services", "localhost"].some((k) => NT.get("sections." + k) === true);
  const SECTIONS = [
    { id: "look", title: "Look", tab: true, render: renderTheLook },
    { id: "page", title: "My page", tab: true, render: renderThePage },
    { id: "settings", title: "Settings", tab: true, render: renderTheRest },
    { id: "focus", title: "Focus timer", up: "page", render: renderStudyTorture, when: () => on("focus") },
    { id: "clocks", title: "World clocks", up: "page", render: renderFarAwayPlaces, when: () => on("clocks") },
    { id: "stocks", title: "Markets", up: "page", render: renderTheMoneyPit, when: () => on("stocks") },
    { id: "developer", title: "Developer tools", up: "page", render: renderNerdHeaven },
    { id: "search", title: "Search", up: "settings", render: renderSearchCrap },
    { id: "weather", title: "Weather", up: "settings", render: renderWeatherCrap },
    { id: "data", title: "Backup and privacy", up: "settings", render: renderPanicButtons },
  ];
  const ALIAS = { general: "look", home: "look", main: "look", menu: "settings", you: "settings", projects: "developer" };   // old page names still work
  let VIS = SECTIONS;
  const pagesThatExist = () => SECTIONS.filter((x) => !x.when || x.when());
  const pileOfState = { pendingCity: false, needAccess: [], flash: null, pending: null };
  let isOpen = false, whichPageAreWeOn = 0, busyWritingShutUp = 0;
  let drawer, body, head, tabs, titleEl, closeBtn;
  let cityTimer = 0, citySeq = 0, screenReaderTimer = 0;

  const live = h("div", "sr-only");
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  const shoutAtScreenReader = (t) => {
    live.textContent = "";
    clearTimeout(screenReaderTimer);
    screenReaderTimer = setTimeout(() => { live.textContent = t; }, 60);
  };

  /* Save. Pass options to redraw the panel, or false to leave it alone. */
  function saveThisShit(path, value, render) {
    busyWritingShutUp++;
    try { NT.set(path, value); } finally { busyWritingShutUp--; }
    if (render !== false && isOpen) redrawThisWholeMess(render || {});
  }

  /* PARTS: I basically reinvented HTML */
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
  function mumble(p, text, tone) {
    p.textContent = text || "";
    if (tone) p.dataset.tone = tone; else delete p.dataset.tone;
  }
  function complainAbout(msg, text, field) {
    mumble(msg, text, "bad");
    if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
  }

  /* Arrow keys for radio groups (cols = grid width). */
  function reinventArrowKeys(e, i, n, cols) {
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
  /* A row: label left, control right. assoc:false when the button names itself. */
  function row({ label, hint, control, target = control, stack, assoc = true, cls, key }) {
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
    if (key) {
      const k = h("kbd", "st-kbd", key);   // shortcut, just for show
      k.setAttribute("aria-hidden", "true");
      lab.append(k);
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

  function makeGroup(title, children, { note, meta, cls } = {}) {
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

  /* A fold for shit nobody opens. Remembers if you left it open. */
  const moreOpen = new Map();
  function more(label = "More options", children = [], { key, open } = {}) {
    const k = key || label;
    const d = h("details", "st-more");
    d.open = !!open || moreOpen.get(k) === true;
    const sum = h("summary", "st-more-sum");
    sum.dataset.fk = "more:" + k;
    sum.append(icon("chev", "st-chev"), h("span", null, label));
    const b = h("div", "st-more-body");
    b.append(...children.filter(Boolean));
    d.append(sum, b);
    d.addEventListener("toggle", () => moreOpen.set(k, d.open));
    return d;
  }

  function makeSwitch(checked, fk, onChange, disabled) {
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

  /* The sliding switcher, really a radio group. */
  const wherePillWas = new Map(); // where the pill was, so it can slide from there
  function seg({ options, value, fk, onChange }) {
    const g = h("div", "st-seg");
    g.setAttribute("role", "radiogroup");
    g.dataset.n = String(options.length);
    let cur = Math.max(0, options.findIndex((o) => o.value === value));
    const was = wherePillWas.get(fk);
    const btns = options.map((o, i) => {
      const b = h("button", "st-seg-btn", o.label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.fk = `${fk}:${i}`;
      b.addEventListener("click", () => pick(i));
      return b;
    });
    let sync = () => {
      g.dataset.i = String(cur);
      wherePillWas.set(fk, cur);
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
      const j = reinventArrowKeys(e, cur, btns.length);
      if (j < 0) return;
      e.preventDefault();
      pick(j, true);
    });
    const ink = h("span", "st-seg-ink");
    ink.setAttribute("aria-hidden", "true");
    const rub = NT.rubber(ink, g);
    const show = () => rub.to(btns[cur]);
    const sync0 = sync;
    sync = () => { sync0(); show(); };
    sync0();
    g.append(ink, ...btns);
    // slides from the old spot after a redraw
    const start = was != null && was !== cur && was < options.length ? was : cur;
    requestAnimationFrame(() => requestAnimationFrame(() => { rub.to(btns[start], true); if (start !== cur) show(); }));
    g.set = (v) => { const i = options.findIndex((o) => o.value === v); if (i >= 0 && i !== cur) { cur = i; sync(); } };
    return g;
  }

  function makeTinyButton(name, label, fk, onClick, disabled) {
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

  /* Dangerous button: click once, "sure?", click again. */
  function makeAreYouSureButton(label, armedLabel, fk, onConfirm) {
    const b = h("button", "btn danger st-confirm", label);
    b.type = "button";
    b.dataset.fk = fk;
    let t = 0;
    const disarm = () => { clearTimeout(t); delete b.dataset.armed; b.textContent = label; };
    b.addEventListener("click", () => {
      if (!("armed" in b.dataset)) {
        b.dataset.armed = "";
        b.textContent = armedLabel;
        shoutAtScreenReader(armedLabel + ".");
        t = setTimeout(disarm, 5000);
        return;
      }
      disarm();
      onConfirm();
    });
    b.addEventListener("blur", disarm);
    return b;
  }

  function makeButtonThatDoesShit(text, fk, onClick, cls = "btn ghost") {
    const b = h("button", cls, text);
    b.type = "button";
    b.dataset.fk = fk;
    b.addEventListener("click", onClick);
    return b;
  }

  /* A list row with a remove button. */
  function makeListRow({ name, url, fk, rmLabel, onRemove, fresh, badge }) {
    const li = h("li", "st-item" + (fresh ? " st-new" : ""));
    const t = h("div", "st-item-text");
    const host = h("span", "st-item-host", NT.hostOf(url) || "invalid address");
    if (badge) host.append(h("span", "st-badge", badge));
    t.append(h("span", "st-item-name", name || NT.hostOf(url) || "Untitled"), host);
    const rm = makeTinyButton("remove", rmLabel, fk, onRemove);
    rm.classList.add("st-rm");
    li.append(t, rm);
    return li;
  }

  /* Name + address form. The permission prompt must come first in the submit, or the browser ignores it. */
  function makeAddForm({ fk, namePh, urlPh, nameLabel, urlLabel, onSubmit }) {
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
        if (msg.dataset.tone === "bad") mumble(msg, "");
      });
    }
    let busy = false;
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      Promise.resolve(onSubmit({ name: n.value, url: u.value, nameEl: n, urlEl: u, msg }))
        .catch((err) => { console.error("settings", err); mumble(msg, "Something went wrong. Try again.", "bad"); })
        .finally(() => { busy = false; });
    });
    f.append(n, u, b);
    return { form: f, msg };
  }

  /* Checks a { name, url }. Returns it clean, or { error, field }. */
  function isThisSiteLegit({ name, url, list, cap, noun, origin }) {
    if (!String(url || "").trim()) return { error: "Enter an address.", field: "url" };
    let u = httpsUrl(slapHttpsOnIt(url));
    if (!u) return { error: "Use a full https:// address.", field: "url" };
    if (origin) u = new URL(u).origin;
    if (list.length >= cap) return { error: `That's the limit of ${cap} ${noun}. Remove one first.` };
    if (list.some((x) => x && sameDamnUrl(x.url, u))) return { error: "That address is already in the list.", field: "url" };
    return { name: scrubText(name) || NT.hostOf(u).slice(0, NAME_MAX), url: u };
  }
  const politeWayToSayNo = (u, what) => `Access to ${NT.hostOf(u)} wasn't granted, so the ${what} wasn't added.`;

  function yeetFromList(path, j, fkp) {
    const next = rawList(path);
    if (j < 0 || j >= next.length) return;
    const [gone] = next.splice(j, 1);
    saveThisShit(path, next, { focus: [`${fkp}-rm:${j}`, `${fkp}-rm:${j - 1}`, `${fkp}:name`, `${fkp}:input`] });
    const label = isObj(gone) ? scrubText(gone.name) || NT.hostOf(gone.url) : "";
    shoutAtScreenReader(label ? `Removed ${label}.` : "Removed.");
  }

  /* small parts the tabs share */
  const segRow = (label, options, value, fk, change) => { const x = row({ label, control: null }), g = seg({ options, value, fk, onChange: change }); g.setAttribute("aria-labelledby", x.querySelector(".st-row-label").id); x.append(g); return x; };
  const pickOne = (label, options, value, fk, change, hint) => { const sel = h("select", "input st-select"); sel.dataset.fk = fk; for (const [v, name] of options) { const o = h("option", null, name); o.value = v; sel.append(o); } sel.value = value; sel.addEventListener("change", () => change(sel.value, sel)); return row({ label, hint, control: sel }); };
  const onOff = (label, path, hint) => row({ label, hint, control: makeSwitch(NT.get(path) !== false, "lay:" + path, (v) => saveThisShit(path, v, false)) });
  /* a row that opens another page, with what's set now on the right */
  const door = (id, label, value) => { const b = makeButtonThatDoesShit("", "go:" + id, () => open(id), "st-door"); b.append(h("span", "st-row-label", label), h("span", "st-door-v", value || ""), icon("chev", "st-chev")); return b; };

  /* LOOK */
  function renderTheLook(p) {
    const a = NT.get("appearance") || {};
    p.append(NT.block("Mode", NT.modes()), NT.block("Background", NT.backgrounds()), NT.block("Button colour", NT.highlights()),
      makeGroup(null, [
        segRow("Effect", Object.entries(window.NT_EFFECTS).map(([value, label]) => ({ value, label })), a.effect || "blur", "effect", (v) => saveThisShit("appearance.effect", v, false)),
      ], { cls: "st-tight" }), NT.block("Clock", NT.clockStyles()), NT.block("Font", NT.fontStyles()));
  }

  /* PAGE: every tool on one row. Switch it on, press Edit if it has options. */
  function renderThePage(p) {
    const tool = (t) => {
      const x = h("div", "st-tool"), text = h("span", "st-tool-t"), isOn = t.isOn();
      text.append(h("b", null, t.name), h("small", null, t.hint));
      const sw = makeSwitch(isOn, "tool:" + t.id, async () => { busyWritingShutUp++; try { await t.flip(); } finally { busyWritingShutUp--; } redrawThisWholeMess(); });
      sw.setAttribute("aria-label", t.name);
      x.append(NT.icon(t.icon), text);
      if (isOn && t.edit) { const e = makeButtonThatDoesShit("Edit", "edit:" + t.id, () => open(t.edit), "st-edit"); e.setAttribute("aria-label", `Edit ${t.name}`); x.append(e); }
      x.append(sw);
      return x;
    };
    const mac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
    p.append(
      makeGroup("Tools", NT.tools.map(tool)),
      makeGroup("Basics", [onOff("Greeting", "layout.greeting"), onOff("Date", "layout.date"), onOff("Weather", "sections.weather"), onOff("My sites", "sections.pins"),
        onOff("Bookmarks at the top", "sections.bookmarks", `Seeing them twice? Press ${mac ? "\u2318 Shift B" : "Ctrl Shift B"}.`)], { cls: "st-tight" }),
    );
  }

  /* SETTINGS: set once, forget forever */
  function renderTheRest(p) {
    const a = NT.get("appearance") || {}, w = NT.get("weather") || {}, name = h("input", "input st-in");
    name.type = "text"; name.maxLength = NAME_MAX; name.autocomplete = "off"; name.spellcheck = false;
    name.placeholder = "Your first name"; name.value = scrubText(NT.get("profile.name")); name.dataset.fk = "name";
    name.addEventListener("input", () => saveThisShit("profile.name", scrubText(name.value), false));
    const engines = Object.entries(ENGINES).filter(([, e]) => e.url).map(([k, e]) => [k, e.name]), custom = NT.get("search.engine") === "custom" && NT.hostOf(NT.get("search.custom") || "");
    p.append(
      makeGroup("You", [row({ label: "Name", control: name }),
        segRow("Clock", [{ value: false, label: "24-hour" }, { value: true, label: "12-hour" }], !!a.hour12, "hour12", (v) => saveThisShit("appearance.hour12", v, false)),
        row({ label: "Show seconds", control: makeSwitch(a.seconds === true, "seconds", (v) => saveThisShit("appearance.seconds", v, false)) })], { cls: "st-tight" }),
      makeGroup("Search", [
        pickOne("Search with", custom ? [...engines, ["custom", custom]] : engines, custom ? "custom" : NT.get("search.engine"), "engine", (v) => saveThisShit("search.engine", v, false)),
        pickOne("Ask button opens", [...Object.entries(AIS).map(([k, x]) => [k, x.name]), ["off", "Nothing, hide it"]], NT.get("search.ai"), "ai", (v) => saveThisShit("search.ai", v, false)),
        door("search", "More about search")], { cls: "st-tight" }),
      makeGroup("Weather", [
        door("weather", "City", w.mode === "city" && w.city ? w.city.name : "Automatic"),
        segRow("Temperature", [{ value: "metric", label: "\u00b0C" }, { value: "imperial", label: "\u00b0F" }], w.units === "imperial" ? "imperial" : "metric", "units", (v) => saveThisShit("weather.units", v, false))], { cls: "st-tight" }),
      makeGroup("Foyer", [
        row({ label: "Animations", control: makeSwitch(a.motion !== "reduced", "motion", (v) => saveThisShit("appearance.motion", v ? "full" : "reduced", false)) }),
        door("data", "Backup and privacy")], { cls: "st-tight" }),
      makeButtonThatDoesShit("Run the setup again", "tour", () => { close(); NT.tour.open(); }, "btn soft st-again"),
    );
  }

  /* WORLD CLOCKS */
  function renderFarAwayPlaces(p) {
    const MAX = 4, list = (NT.get("clocks") || []).filter((c) => isObj(c) && c.tz), full = list.length >= MAX;
    const same = (x, y) => x.name === y.name && x.tz === y.tz, timeIn = (tz) => { try { return new Date().toLocaleTimeString(NT.get("appearance.hour12") ? "en-US" : "en-GB", { timeZone: tz, hour: NT.get("appearance.hour12") ? "numeric" : "2-digit", minute: "2-digit" }).toLowerCase(); } catch { return ""; } };
    const ul = h("ul", "st-items");
    list.forEach((c, j) => {
      const li = h("li", "st-place"), x = makeTinyButton("remove", `Remove ${c.name}`, `clock-rm:${j}`, () => { saveThisShit("clocks", list.filter((_, i) => i !== j), { focus: [`clock-rm:${j}`, `clock-rm:${j - 1}`, "clock:q"] }); shoutAtScreenReader(`Removed ${c.name}.`); });
      li.append(h("b", null, c.name), h("span", null, timeIn(c.tz)), x);
      ul.append(li);
    });
    if (!list.length) ul.append(h("li", "st-empty", "No clocks yet. Pick a city below."));
    const q = h("input", "input"), found = h("div", "st-presets");
    q.type = "text"; q.maxLength = 40; q.autocomplete = "off"; q.spellcheck = false; q.placeholder = "Search for a city"; q.dataset.fk = "clock:q"; q.dataset.draft = ""; q.disabled = full;
    q.setAttribute("aria-label", "Search for a city");
    const show = () => {
      const t = q.value.trim().toLowerCase(), plain = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const hits = NT_CITIES.filter((c) => !list.some((y) => same(c, y)) && (t ? plain(c.name).includes(plain(t)) : ["London", "New York", "San Francisco", "Dubai", "Singapore", "Tokyo", "Sydney", "Berlin"].includes(c.name))).sort((x, y) => (t ? plain(y.name).startsWith(plain(t)) - plain(x.name).startsWith(plain(t)) : 0)).slice(0, 8);
      found.replaceChildren(...(full ? [] : hits.length ? hits.map((c) => makeButtonThatDoesShit("+ " + c.name, "clock-add:" + c.name, () => { saveThisShit("clocks", [...list, { name: c.name, tz: c.tz }], { focus: "clock:q", clear: ["clock:q"] }); shoutAtScreenReader(`Added ${c.name}.`); }, "st-city")) : [h("p", "st-note", "Not on the list. Try the nearest big city.")]));
    };
    q.addEventListener("input", show);
    q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const b = found.querySelector("button"); if (b && q.value.trim()) b.click(); } });
    p.append(makeGroup(null, [ul]), makeGroup("Add a city", [q, found], { note: full ? "Four is the most that fits. Remove one to add another." : "" }));
    requestAnimationFrame(show); // after a half-typed search is put back
  }

  /* DEVELOPER TOOLS: where each one stands, then what's in it, folded away */
  function renderNerdHeaven(p, o) {
    p.append(NT.devTools());
    if (!dev()) return;
    const pile = h("div");
    renderMySitesCrap(pile, o);
    renderNerdStuff(pile, o);
    for (const sec of [...pile.children]) {
      const t = sec.querySelector(".st-gtitle");
      if (!t) { p.append(sec); continue; }
      const [name, count] = [...t.children].map((x) => x.textContent);
      t.remove();
      p.append(more(name + (count ? ` (${count.split("/")[0].trim()})` : ""), [sec], { key: "dev:" + name }));
    }
  }

  /* SEARCH OPTIONS */
  function renderSearchCrap(p) {
    const s = NT.get("search") || {}, E = ENGINES[s.engine] || {};
    const cIn = h("input", "input"), cBtn = h("button", "btn", "Use"), cForm = h("form", "st-inline"), cMsg = msgEl();
    cIn.type = "url"; cIn.inputMode = "url"; cIn.maxLength = 2048; cIn.autocomplete = "off"; cIn.spellcheck = false;
    cIn.placeholder = "https://example.com/search?q=%s"; cIn.value = typeof s.custom === "string" ? s.custom : "";
    cIn.dataset.fk = "custom:url"; cIn.dataset.draft = "";
    cBtn.type = "submit"; cBtn.dataset.fk = "custom:use";
    cForm.noValidate = true;
    cForm.append(cIn, cBtn);
    const cRow = row({ label: "Use another search engine", hint: "Its search address, with %s where the words go.", control: cForm, target: cIn, stack: true });
    cRow.append(cMsg);
    cIn.addEventListener("input", () => { cIn.removeAttribute("aria-invalid"); if (cMsg.dataset.tone === "bad") mumble(cMsg, ""); });
    cForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const u = isThisEngineSafe(cIn.value);
      if (!u) return complainAbout(cMsg, "Use a full https:// address that contains %s where the search goes.", cIn);
      cIn.value = u;
      saveThisShit("search.custom", u, false);
      saveThisShit("search.engine", "custom", false);
      mumble(cMsg, `Searches now go to ${NT.hostOf(u)}.`);
    });
    const sugg = makeSwitch(s.suggestions !== false && !!E.suggest, "suggest", (v) => saveThisShit("search.suggestions", v, false), !E.suggest);
    const suggRow = row({ label: "Suggestions while you type", hint: E.suggest ? `Sends what you type to ${E.name}.` : `${E.name || "This engine"} has none. Nothing is sent.`, control: sugg });
    const focRow = row({ label: "Start typing straight away", hint: "New tabs open with the cursor in this search bar.", control: makeSwitch(s.focus !== false, "focus", (v) => saveThisShit("search.focus", v, false)) });
    /* history, asks for permission right in the click */
    const hist = makeSwitch(!!s.history, "hist", async (v) => {
      if (v && NT.isExt && chrome.permissions) {
        let ok = false;
        try { ok = await chrome.permissions.request({ permissions: ["history"] }); } catch (e) { console.warn(e); }
        if (!ok) { shoutAtScreenReader("Permission wasn't given, so history stays off."); return redrawThisWholeMess({ focus: "hist" }); }
      }
      if (!v && NT.isExt && chrome.permissions) { try { await chrome.permissions.remove({ permissions: ["history"] }); } catch { /* they said no, fair */ } }
      saveThisShit("search.history", v, false);
      shoutAtScreenReader(v ? "History suggestions on." : "History suggestions off.");
    });
    // permission can vanish behind our back, show it as off
    if (s.history && NT.isExt && chrome.permissions && chrome.permissions.contains) {
      chrome.permissions.contains({ permissions: ["history"] }).then((ok) => {
        if (ok) return;
        hist.setAttribute("aria-checked", "false");
        saveThisShit("search.history", false, false);
      }, () => {});
    }
    p.append(makeGroup(null, [suggRow, row({ label: "Suggest from my history", hint: "Read on this computer only. Your browser asks first.", control: hist }), focRow]), makeGroup(null, [cRow]));
  }

  /* WEATHER */
  function renderWeatherCrap(p) {
    const w = NT.get("weather") || {};
    const city = washTheCity(w.city);
    const cityMode = w.mode === "city" || pileOfState.pendingCity;

    const modeRow = row({ label: "Location", hint: "", control: null });
    const modeHint = modeRow.querySelector(".st-hint");
    const mode = seg({
      options: [{ value: "auto", label: "Automatic" }, { value: "city", label: "City" }],
      value: cityMode ? "city" : "auto", fk: "wmode",
      onChange: (v) => {
        if (v === "auto") { pileOfState.pendingCity = false; saveThisShit("weather.mode", "auto", false); }
        else if (washTheCity(NT.get("weather.city"))) { pileOfState.pendingCity = false; saveThisShit("weather.mode", "city", false); }
        else { pileOfState.pendingCity = true; }
        syncMode(v);
        if (v === "city" && pileOfState.pendingCity) q.focus();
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

    /* city search */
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
      pileOfState.pendingCity = false;
      saveThisShit("weather.city", c, false);
      saveThisShit("weather.mode", "city", { focus: "city-q", clear: ["city-q"] });
      shoutAtScreenReader(`Weather now uses ${cityLabel(c)}.`);
    };
    async function runCity(v) {
      const my = ++citySeq;
      results.replaceChildren();
      if (v.length < 2) { mumble(status, ""); return; }
      if (!(NT.weather && typeof NT.weather.searchCity === "function")) {
        mumble(status, "City search isn't available right now.", "bad");
        return;
      }
      mumble(status, "Searching…");
      let list = null;
      try { list = await NT.weather.searchCity(v); } catch (e) { console.warn("city search", e); }
      if (my !== citySeq || !results.isConnected) return;
      if (!Array.isArray(list)) { mumble(status, "Couldn't search. Check your connection and try again.", "bad"); return; }
      const found = list.map(washTheCity).filter(Boolean).slice(0, 8);
      mumble(status, found.length ? plural(found.length, "match", "matches") : "No matches. Try a nearby larger city.");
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
        : washTheCity(NT.get("weather.city")) ? "The forecast follows the city below." : "Search for a city and pick it to switch.";
    }
    /* exact location, otherwise rounded to about 1 km */
    const precise = makeSwitch(w.precise === true, "wprecise", (v) => {
      saveThisShit("weather.precise", v, false);
      syncMode(pileOfState.pendingCity || NT.get("weather.mode") === "city" ? "city" : "auto");
      shoutAtScreenReader(v ? "Exact location on." : "Location rounded to about 1 km.");
    });
    const preciseRow = row({ label: "Exact location", hint: "Off: rounded to about 1 km before it leaves this computer.", control: precise });
    syncMode(cityMode ? "city" : "auto");

    /* where forecasts come from, your own keys if you have them */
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
        if (!ok) mumble(msg, "Use 8 to 64 letters, numbers, - or _.", "bad");
        else if (msg.dataset.tone === "bad") mumble(msg, "");
        return ok ? v : null;
      };
      const commit = () => {
        const v = check();
        if (v === null || v === cleanKey(NT.get(path))) return;
        saveThisShit(path, v, false);
        mumble(msg, v ? "Saved in this browser." : "Removed.");
        shoutAtScreenReader(v ? `${label} saved.` : `${label} removed.`);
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
      ? "Your free key, 50 calls a day. Falls back to Open-Meteo."
      : "National weather models. Free, no key.");
    const awRow = keyField({ path: "weather.accuweatherKey", fk: "aw-key", label: "AccuWeather key",
      getText: "Get a free key", getUrl: "https://developer.accuweather.com/" });
    const prov = seg({
      options: [{ value: "openmeteo", label: "Open-Meteo" }, { value: "accuweather", label: "AccuWeather" }],
      value: w.provider === "accuweather" ? "accuweather" : "openmeteo", fk: "wprov",
      onChange: (v) => {
        saveThisShit("weather.provider", v, false);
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
      ? "Nearest station, via WAQI. Needs a free token."
      : "CAMS model via Open-Meteo. May differ from local stations.");
    const waqiRow = keyField({ path: "weather.waqiToken", fk: "waqi-key", label: "WAQI token",
      getText: "Get a free token", getUrl: "https://aqicn.org/data-platform/token/",
      onSaved: (v) => {
        // you got a token, so use it
        if (v && NT.get("weather.aqiSource") !== "waqi") {
          saveThisShit("weather.aqiSource", "waqi", { focus: "waqi-key" });
          shoutAtScreenReader("Air quality now uses the nearest station.");
        }
      } });
    const aq = seg({
      options: [{ value: "openmeteo", label: "Model" }, { value: "waqi", label: "Nearby station" }],
      value: w.aqiSource === "waqi" ? "waqi" : "openmeteo", fk: "waqsrc",
      onChange: (v) => {
        saveThisShit("weather.aqiSource", v, false);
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

    /* what the last update really used */
    const inUse = h("p", "st-note st-inuse");
    inUse.setAttribute("aria-live", "polite");
    const syncInUse = () => {
      const st = NT.weather && typeof NT.weather.status === "function" ? NT.weather.status() : null;
      inUse.textContent = st ? `Now showing: ${st.forecast}${st.aqi ? ", air quality from " + st.aqi : ""}.${st.notes.length ? " " + st.notes.join(". ") + "." : ""}` : "";
    };
    syncInUse();
    const offData = NT.on("data", (k) => { if (!inUse.isConnected) { offData(); return; } if (k === "weather") syncInUse(); });

    p.append(
      makeGroup("Location", [modeRow, curRow, qRow, preciseRow]),
      more("Where forecasts come from", [
        makeGroup(null, [provRow, awRow, aqRow, waqiRow], { note: "Keys stay in this browser, go only to their service. Never exported." }),
        inUse,
      ]),
    );
  }

  /* MY SITES */
  function renderMySitesCrap(p, opts) {
    if (NT.get("sections.projects") !== true) return;
    const raw = rawList("projects");
    const count = raw.filter(isObj).length;
    const ul = h("ul", "st-items");
    raw.forEach((x, j) => isObj(x) && ul.append(makeListRow({
      name: scrubText(x.name), url: x.url, fk: `proj-rm:${j}`,
      rmLabel: `Remove ${scrubText(x.name) || NT.hostOf(x.url)}`,
      fresh: opts.fresh === "proj:" + x.url,
      onRemove: () => yeetFromList("projects", j, "proj"),
    })));
    if (!count) ul.append(h("li", "st-empty", "No projects yet. Add your first site below."));

    const add = makeAddForm({
      fk: "proj", namePh: "Name", urlPh: "https://your-site.com",
      nameLabel: "Project name", urlLabel: "Project address",
      onSubmit: async ({ name, url, nameEl, urlEl, msg }) => {
        const v = isThisSiteLegit({ name, url, list: rawList("projects"), cap: LIMIT.projects, noun: "projects" });
        if (v.error) return complainAbout(msg, v.error, v.field === "url" ? urlEl : v.field === "name" ? nameEl : null);
        const ok = await NT.ensureOrigins([v.url]);
        if (!ok) return complainAbout(msg, politeWayToSayNo(v.url, "project"));
        const next = rawList("projects");
        if (next.length >= LIMIT.projects || next.some((x) => x && sameDamnUrl(x.url, v.url))) return complainAbout(msg, "That address is already in the list.");
        next.push({ name: v.name, url: v.url });
        saveThisShit("projects", next, { focus: "proj:name", clear: ["proj:name", "proj:url"], fresh: "proj:" + v.url });
        shoutAtScreenReader(`Added ${v.name}.`);
      },
    });
    p.append(makeGroup("Your sites", [ul, add.form, add.msg], {
      meta: `${count} / ${LIMIT.projects}`,
      note: "Your browser asks once per new site.",
    }));
  }

  /* DEVELOPER: my people */
  function renderNerdStuff(p, opts) {
    /* GitHub username. Saved when you're done, not on every fucking letter. */
    const gh = h("input");
    gh.type = "text"; gh.maxLength = 39; gh.autocomplete = "off"; gh.spellcheck = false; gh.placeholder = "username";
    gh.setAttribute("autocapitalize", "off");
    gh.value = typeof NT.get("github.user") === "string" ? NT.get("github.user") : "";
    gh.dataset.fk = "gh";
    const affix = h("div", "st-affix");
    affix.append(h("span", "st-affix-pre", "github.com/"), gh);
    const ghRow = row({ label: "Username", hint: "Open PRs and issues on your public repos.", control: affix, target: gh });
    const ghMsg = msgEl();
    ghRow.querySelector(".st-row-text").append(ghMsg);
    const check = () => {
      const v = gh.value.trim();
      const ok = v === "" || GH_USER.test(v);
      gh.setAttribute("aria-invalid", String(!ok));
      affix.toggleAttribute("data-invalid", !ok);
      mumble(ghMsg, ok ? "" : "Letters, numbers and hyphens only, up to 39 characters.", ok ? "" : "bad");
      return ok ? v : null;
    };
    const commit = () => {
      const v = check();
      if (v === null || v === NT.get("github.user")) return;
      saveThisShit("github.user", v, false);
      shoutAtScreenReader(v ? `GitHub user set to ${v}.` : "GitHub user cleared.");
    };
    gh.addEventListener("input", check);
    gh.addEventListener("change", commit);
    gh.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });

    /* ports */
    const ports = rawList("ports").filter(validPort);
    const removePort = (pt, j) => {
      saveThisShit("ports", rawList("ports").filter((x) => x !== pt), { focus: [`port-rm:${j}`, `port-rm:${j - 1}`, "port:input"] });
      shoutAtScreenReader(`Removed port ${pt}.`);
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
      li.append(h("span", null, ((NT.get("portNames") || {})[pt] ? `${NT.get("portNames")[pt]} ${pt}` : String(pt))), rm);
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
    pIn.addEventListener("input", () => { pIn.removeAttribute("aria-invalid"); if (pMsg.dataset.tone === "bad") mumble(pMsg, ""); });
    pForm.append(pIn, pBtn);
    pForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = pIn.value.trim();
      const n = /^\d{1,5}$/.test(raw) ? Number(raw) : NaN;
      if (!validPort(n)) return complainAbout(pMsg, "Enter a whole number from 1 to 65535.", pIn);
      const next = rawList("ports").filter(validPort);
      if (next.includes(n)) return complainAbout(pMsg, `Port ${n} is already listed.`, pIn);
      if (next.length >= LIMIT.ports) return complainAbout(pMsg, `That's the limit of ${LIMIT.ports} ports. Remove one first.`, pIn);
      if (NT.isExt) NT.ensureOrigins(["http://localhost/", "http://127.0.0.1/"]); // say no and we still check, just less precisely
      next.push(n);
      saveThisShit("ports", next, { focus: "port:input", clear: ["port:input"], fresh: "port:" + n });
      shoutAtScreenReader(`Added port ${n}.`);
    });

    /* status pages */
    const svcRaw = rawList("services");
    const svcCount = svcRaw.filter(isObj).length;
    const sUl = h("ul", "st-items");
    svcRaw.forEach((x, j) => isObj(x) && sUl.append(makeListRow({
      name: scrubText(x.name), url: x.url, fk: `svc-rm:${j}`,
      rmLabel: `Remove ${scrubText(x.name) || NT.hostOf(x.url)}`,
      fresh: opts.fresh === "svc:" + x.url,
      onRemove: () => yeetFromList("services", j, "svc"),
    })));
    if (!svcCount) sUl.append(h("li", "st-empty", "No services yet."));
    const sAdd = makeAddForm({
      fk: "svc", namePh: "Name", urlPh: "https://www.githubstatus.com",
      nameLabel: "Service name", urlLabel: "Status page address",
      onSubmit: async ({ name, url, nameEl, urlEl, msg }) => {
        const v = isThisSiteLegit({ name, url, list: rawList("services"), cap: LIMIT.services, noun: "services", origin: true });
        if (v.error) return complainAbout(msg, v.error, v.field === "url" ? urlEl : v.field === "name" ? nameEl : null);
        const ok = await NT.ensureOrigins([v.url]);
        if (!ok) return complainAbout(msg, politeWayToSayNo(v.url, "service"));
        const next = rawList("services");
        if (next.length >= LIMIT.services || next.some((x) => x && sameDamnUrl(x.url, v.url))) return complainAbout(msg, "That status page is already in the list.");
        next.push({ name: v.name, url: v.url });
        saveThisShit("services", next, { focus: "svc:name", clear: ["svc:name", "svc:url"], fresh: "svc:" + v.url });
        shoutAtScreenReader(`Added ${v.name}.`);
      },
    });

    const presets = h("div", "st-presets");
    for (const ps of SVC_PRESETS) {
      const have = rawList("services").some((x) => x && sameDamnUrl(x.url, ps.url));
      const b = makeButtonThatDoesShit((have ? "✓ " : "+ ") + ps.name, "svc-pre:" + ps.name, async () => {
        if (have) return yeetFromList("services", rawList("services").findIndex((x) => x && sameDamnUrl(x.url, ps.url)), "svc");
        const ok = await NT.ensureOrigins([ps.url]);
        if (!ok) return shoutAtScreenReader(politeWayToSayNo(ps.url, "service"));
        const next = rawList("services");
        if (next.length >= LIMIT.services) return;
        next.push({ ...ps });
        saveThisShit("services", next, { fresh: "svc:" + ps.url });
        shoutAtScreenReader(`Added ${ps.name}.`);
      }, "btn ghost st-pre" + (have ? " on" : ""));
      b.setAttribute("aria-pressed", String(have));
      presets.append(b);
    }
    const dev = (k) => NT.get("sections." + k) === true;
    if (dev("github")) p.append(makeGroup("GitHub", [ghRow]));
    if (dev("localhost")) p.append(makeGroup("Localhost ports", [chips, pForm, pMsg], {
      meta: `${ports.length} / ${LIMIT.ports}`,
      note: "Checked locally. Never leaves your machine.",
    }));
    if (dev("services")) p.append(makeGroup("Services", [presets, sUl,
      more("Add another status page", [sAdd.form, sAdd.msg, h("p", "st-note", "Any Statuspage.io site, e.g. githubstatus.com.")]),
    ], { meta: `${svcCount} / ${LIMIT.services}` }));
  }

  /* FOCUS TIMER AND BLOCKER */
  function numIn(path, fk, min, max) {
    const i = h("input", "input st-num");
    i.type = "number"; i.min = String(min); i.max = String(max); i.step = "1";
    i.value = String(NT.get(path));
    i.dataset.fk = fk;
    i.addEventListener("change", () => {
      const n = Math.round(Number(i.value));
      if (!Number.isFinite(n) || n < min || n > max) { i.value = String(NT.get(path)); return; }
      saveThisShit(path, n, false);
    });
    return i;
  }
  function makeChips(values, label, fkp, onRemove, labelOf = (v) => v) {
    const ul = h("ul", "st-chips");
    ul.setAttribute("aria-label", label);
    values.forEach((v, j) => {
      const li = h("li", "st-chip");
      const rm = h("button", "st-chip-x");
      rm.type = "button";
      rm.dataset.fk = `${fkp}-rm:${j}`;
      rm.setAttribute("aria-label", `Remove ${labelOf(v)}`);
      rm.append(icon("remove"));
      rm.addEventListener("click", () => onRemove(v, j));
      li.append(h("span", null, labelOf(v)), rm);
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
      Promise.resolve(onAdd(i.value.trim(), i, msg)).catch((err) => { console.error(err); mumble(msg, "Something went wrong.", "bad"); });
    });
    return [f, msg];
  }
  function renderStudyTorture(p) {
    const f = NT.get("focus") || {};
    const sites = Array.isArray(f.sites) ? f.sites : [];
    const blk = makeSwitch(!!f.block, "blk", async (v) => {
      if (v && NT.focus) {
        const ok = await NT.focus.allowBlock(sites);
        if (!ok) { shoutAtScreenReader(NT.focus.lastError ? `The browser refused the request: ${NT.focus.lastError}` : "Permission wasn't given, so blocking stays off."); return redrawThisWholeMess(); }
      }
      saveThisShit("focus.block", v);
    });
    const mode = seg({
      options: [{ value: "focus", label: "During focus" }, { value: "always", label: "Always" }],
      value: f.blockMode === "always" ? "always" : "focus", fk: "blkmode",
      onChange: (v) => saveThisShit("focus.blockMode", v, false),
    });
    const list = makeChips(sites, "Blocked sites", "blk", (v) => { saveThisShit("focus.sites", sites.filter((x) => x !== v), { focus: "blk:input" }); shoutAtScreenReader(`Unblocked ${v}.`); });
    const [form, msg] = oneInput({
      fk: "blk", ph: "youtube.com", label: "Site to block",
      onAdd: async (v, input) => {
        const d = NT.toDomain ? NT.toDomain(v) : null;
        if (!d) return complainAbout(msg, "Enter a domain, like youtube.com.", input);
        if (sites.includes(d)) return complainAbout(msg, `${d} is already blocked.`, input);
        if (sites.length >= LIMIT.block) return complainAbout(msg, `That's the limit of ${LIMIT.block} sites.`, input);
        const first = !f.block && !sites.length; // first site switches the blocker on
        if ((f.block || first) && NT.focus && !(await NT.focus.allowBlock([d]))) return complainAbout(msg, `Permission for ${d} wasn't given, so it can't be blocked yet.`, input);
        if (first) { saveThisShit("focus.blockMode", "focus", false); saveThisShit("focus.block", true, false); }
        saveThisShit("focus.sites", [...sites, d], { focus: "blk:input", clear: ["blk:input"] });
        shoutAtScreenReader(`Blocking ${d}.`);
      },
    });
    p.append(
      makeGroup("Timer", [(() => {
        const work = numIn("focus.work", "work", 1, 240), rest = numIn("focus.rest", "rest", 1, 60);
        work.setAttribute("aria-label", "Focus minutes, 1 to 240");
        rest.setAttribute("aria-label", "Break minutes, 1 to 60");
        const pair = h("div", "st-pair");
        const sep = h("span", "st-pair-sep", "/");
        sep.setAttribute("aria-hidden", "true");
        pair.append(work, sep, rest, h("span", "st-pair-unit", "min"));
        return row({ label: "Focus / break", control: pair, assoc: false });
      })()]),
      (() => {
        // only when we're missing access to something you blocked
        const slot = h("div");
        if (f.block && sites.length && NT.focus) NT.focus.missing(sites).then((need) => {
          if (!need) return;
          const give = makeButtonThatDoesShit("Give permission", "blk-perm", async () => { if (await NT.focus.allowBlock(sites)) redrawThisWholeMess({ focus: "blk" }); }, "btn");
          slot.replaceWith(makeGroup("Permission needed", [row({ label: "Foyer can't block these sites yet", hint: "Your browser asks once. Without it the blocker does nothing.", control: give, assoc: false, cls: "st-warn" })]));
        });
        return slot;
      })(),
      makeGroup("Site blocker", [
        row({ label: "Block sites", hint: "Opens a quiet page instead. Needs one permission.", control: blk }),
        f.block ? row({ label: "When", hint: "Only while a focus session runs, or always.", control: mode, stack: true }) : null,
        list, form, msg,
      ], { meta: `${sites.length} / ${LIMIT.block}` }),
    );
  }

  /* MARKETS */
  function renderTheMoneyPit(p, opts = {}) {
    const syms = rawList("stocks.symbols").filter((x) => typeof x === "string");
    // always read fresh values here. Cost me a watchlist once.
    const curSyms = () => rawList("stocks.symbols").filter((x) => typeof x === "string");
    const curNames = () => (isObj(NT.get("stocks.names")) ? { ...NT.get("stocks.names") } : {});
    /* save the list, forget names nobody uses */
    const setSyms = (next, o) => {
      const nm = curNames(), keep = {};
      for (const k of Object.keys(nm)) if (next.includes(k)) keep[k] = nm[k];
      if (Object.keys(keep).length !== Object.keys(nm).length) saveThisShit("stocks.names", keep, false);
      saveThisShit("stocks.symbols", next, o);
    };
    const list = makeChips(syms, "Watchlist", "sym", (v) => setSyms(curSyms().filter((x) => x !== v), { focus: "sym:input" }), (v) => (NT.symbolName ? NT.symbolName(v) : v));
    const home = (COUNTRIES[NT.guessCountry()] || {}).market;
    const mkKeys = Object.keys(MARKETS).sort((x, y) => (x === home ? -1 : y === home ? 1 : 0));
    const mSel = h("select", "input st-select");
    mSel.dataset.fk = "mkt";
    for (const k of mkKeys) { const o = h("option", null, MARKETS[k].name + (k === home ? " (yours)" : "")); o.value = k; mSel.append(o); }
    mSel.value = pileOfState.market && MARKETS[pileOfState.market] ? pileOfState.market : mkKeys[0];
    mSel.addEventListener("change", () => { pileOfState.market = mSel.value; redrawThisWholeMess({ focus: "mkt" }); });
    const quick = h("div", "st-presets");
    for (const t of (MARKETS[mSel.value] || { list: TICKERS }).list) {
      const have = syms.includes(t.s);
      const b = makeButtonThatDoesShit((have ? "✓ " : "+ ") + t.name, "tk:" + t.s, () => { const now = curSyms(); setSyms(now.includes(t.s) ? now.filter((x) => x !== t.s) : [...now, t.s].slice(0, LIMIT.symbols)); }, "btn ghost st-pre" + (have ? " on" : ""));
      b.setAttribute("aria-pressed", String(have));
      quick.append(b);
    }
    /* type "tata motors", pick it from the list */
    const addSym = (s, name, msg, input) => {
      const now = curSyms();
      if (now.includes(s)) return complainAbout(msg, `${name || s} is already on your watchlist.`, input);
      if (now.length >= LIMIT.symbols) return complainAbout(msg, `That's the limit of ${LIMIT.symbols}.`, input);
      if (name && name !== s) saveThisShit("stocks.names", { ...curNames(), [s]: scrubText(name, 40) }, false);
      saveThisShit("stocks.symbols", [...now, s], { focus: "sym:input", clear: ["sym:input"] });
      shoutAtScreenReader(`Added ${name || s}.`);
    };
    const results = h("ul", "st-found");
    results.setAttribute("aria-label", "Search results");
    results.hidden = true;
    let found = [], seq = 0, searchTimer = 0;
    const [form, msg] = oneInput({
      fk: "sym", ph: "Search: Apple, Nifty, Bitcoin", label: "Search companies",
      onAdd: async (v, input) => {
        if (!v) return;
        // Enter: exact symbol, else first result, else whatever you typed
        if (!found.length && v.length >= 2) { mumble(msg, "Looking for it"); found = await NT.findSymbols(v).catch(() => []); }
        const s = v.toUpperCase().replace(/\s+/g, "");
        if (found.length) { const pick = found.find((r) => String(r.s).toUpperCase() === s) || found[0]; return addSym(pick.s, pick.name, msg, input); }
        if (!NT.SYMBOL || !NT.SYMBOL.test(s)) return complainAbout(msg, "Nothing found. Try the company's name, or its Yahoo Finance symbol.", input);
        addSym(s, "", msg, input);
      },
    });
    const input = form.querySelector("input");
    input.setAttribute("aria-controls", (results.id = uid("found")));
    function showFound(list, q) {
      found = list;
      results.replaceChildren();
      results.hidden = !q;
      if (!q) return;
      if (!list.length) { results.append(h("li", "st-empty", `No match for "${q}". Try another spelling or the symbol.`)); return; }
      list.forEach((r, j) => {
        const have = syms.includes(r.s);
        const b = h("button", "st-found-b" + (have ? " on" : ""));
        b.type = "button";
        b.dataset.fk = "found:" + j;
        b.disabled = have;
        b.append(h("span", "st-found-n", r.name), h("span", "st-found-s", r.s), h("span", "st-found-x", [r.type, r.ex].filter(Boolean).join(", ")));
        b.title = have ? "Already on your watchlist" : `Add ${r.name} (${r.s})`;
        b.addEventListener("click", () => addSym(r.s, r.name, msg, input));
        const li = h("li");
        li.append(b);
        results.append(li);
      });
    }
    input.addEventListener("input", () => {
      clearTimeout(searchTimer);
      found = [];
      const q = input.value.trim();
      mumble(msg, "");
      if (q.length < 2) { seq++; showFound([], ""); return; }
      const my = ++seq;
      searchTimer = setTimeout(async () => {
        let list = [];
        try { list = await NT.findSymbols(q); } catch { if (my === seq) { mumble(msg, "Couldn't reach Yahoo Finance to search.", "bad"); } return; }
        if (my === seq) showFound(list, q);
      }, 280);
    });
    p.append(
      makeGroup("What you follow", [list], { meta: `${syms.length} / ${LIMIT.symbols}`, note: "Yahoo Finance prices. Some delayed. Not advice." }),
      makeGroup(null, [row({ label: "Moving prices along the bottom", hint: "Instead of the button in the dock.", control: makeSwitch(NT.get("stocks.bar") === true, "bar", (v) => saveThisShit("stocks.bar", v, false)) })]),
      makeGroup("Add another", [form, results, msg,
        more("Pick from popular ones", [row({ label: "Market", control: mSel }), quick]),
      ]),
    );
  }

  /* BACKUP AND PRIVACY */
  function packYourShit() {
    const all = NT.all();
    if (NT.desk) all.desk = NT.desk.all();   // photos and videos stay behind
    if (isObj(all.weather)) { all.weather.accuweatherKey = ""; all.weather.waqiToken = ""; }   // API keys never get exported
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

  function washTheSites(arr, cap, origin) {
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
      out.push({ name: scrubText(x.name) || NT.hostOf(u), url: u });
    }
    return out;
  }
  function washThePorts(arr) {
    if (!Array.isArray(arr)) return undefined;
    return [...new Set(arr.filter(validPort))].slice(0, LIMIT.ports);
  }
  function washTheTiles(arr) {
    if (!Array.isArray(arr)) return undefined;
    const out = [];
    for (const x of arr) {
      if (out.length >= LIMIT.pins) break;
      const u = isObj(x) && NT.safeUrl(typeof x.url === "string" ? x.url : "");
      if (u) out.push({ label: scrubText(x.label) || NT.hostOf(u), url: u });
    }
    return out;
  }
  /* A backup is a file from the internet. Check every value. */
  function disinfectImport(src) {
    const o = JSON.parse(JSON.stringify(src));
    const fix = (obj, k, fn) => {
      if (!own(obj, k)) return;
      const v = fn(obj[k]);
      if (v === undefined) delete obj[k]; else obj[k] = v;
    };
    const oneOf = (list) => (v) => (list.includes(v) ? v : undefined);
    fix(o.profile, "name", (v) => scrubText(v));
    // photos and videos aren't in it, so don't point at them
    fix(o.appearance, "look", (v) => (typeof v === "string" && v !== "video" ? v.slice(0, 20) : undefined));
    fix(o.appearance, "mode", (v) => (own(window.NT_MODES || {}, v) ? v : undefined));
    fix(o.appearance, "bg", (v) => (own(window.NT_BACKGROUNDS || {}, v) ? (v === "video" ? "plain" : v) : undefined));
    fix(o.appearance, "effect", (v) => (own(window.NT_EFFECTS || {}, v) ? v : undefined));
    fix(o.stocks, "bar", (v) => (typeof v === "boolean" ? v : undefined));
    fix(o.appearance, "paint", (v) => (HEX.test(v) ? String(v).toLowerCase() : undefined));
    fix(o.appearance, "photo", (v) => (own(window.NT_PHOTOS || {}, v) ? v : undefined));
    fix(o.appearance, "auto", (v) => v === true);
    fix(o.appearance, "font", (v) => (own(window.NT_FONTS || {}, v) ? v : undefined));
    fix(o.appearance, "clock", (v) => (own(window.NT_CLOCKS || {}, v) ? v : undefined));
    fix(o.layout, "sides", (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => own(window.NT_TOOLS || {}, k) && ["l", "r"].includes(x))) : undefined));
    fix(o, "portNames", (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, n]) => validPort(Number(k)) && typeof n === "string").slice(0, 48).map(([k, n]) => [k, scrubText(n, 24)])) : null));
    fix(o, "desk", (v) => (NT.desk ? NT.desk.clean(v) : undefined));
    fix(o.appearance, "theme", (v) => (typeof v === "string" ? v.slice(0, 20) : undefined));
    fix(o.appearance, "accent", (v) => (v === "" || HEX.test(v) ? String(v).toLowerCase() : undefined));
    fix(o.appearance, "color", (v) => (v === "" || own(window.NT_COLORS || {}, v) ? v : HEX.test(v) ? String(v).toLowerCase() : undefined));
    fix(o.appearance, "motion", oneOf(["full", "reduced"]));
    fix(o.search, "engine", (v) => (own(ENGINES, v) ? v : undefined));
    fix(o.search, "custom", (v) => isThisEngineSafe(v) || "");
    if (isObj(o.search) && o.search.engine === "custom" && !o.search.custom) delete o.search.engine;
    fix(o.weather, "mode", oneOf(["auto", "city"]));
    fix(o.weather, "units", oneOf(["metric", "imperial"]));
    fix(o.weather, "city", washTheCity);
    fix(o.weather, "precise", (v) => (typeof v === "boolean" ? v : undefined));
    fix(o.weather, "provider", oneOf(["openmeteo", "accuweather"]));
    fix(o.weather, "aqiSource", oneOf(["openmeteo", "waqi"]));
    fix(o.weather, "accuweatherKey", cleanKey);
    fix(o.weather, "waqiToken", cleanKey);
    if (isObj(o.weather) && o.weather.mode === "city" && !o.weather.city) o.weather.mode = "auto";
    fix(o.github, "user", (v) => { const u = scrubText(v, 39); return u === "" || GH_USER.test(u) ? u : undefined; });
    fix(o, "projects", (v) => washTheSites(v, LIMIT.projects, false));
    fix(o, "services", (v) => washTheSites(v, LIMIT.services, true));
    fix(o, "ports", washThePorts);
    fix(o, "pins", washTheTiles);
    fix(o.profile, "custom", (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, b]) => typeof b === "boolean" && /^[a-z]{2,20}$/.test(k))) : undefined));
    fix(o.search, "ai", (v) => (v === "off" || own(AIS, v) ? v : undefined));
    fix(o.search, "history", () => undefined);   // history needs a fresh yes
    fix(o.focus, "work", (v) => (Number.isInteger(v) && v >= 1 && v <= 240 ? v : undefined));
    fix(o.focus, "rest", (v) => (Number.isInteger(v) && v >= 1 && v <= 60 ? v : undefined));
    fix(o.focus, "block", () => undefined);   // so does the blocker
    fix(o.focus, "blockMode", oneOf(["focus", "always"]));
    fix(o.focus, "sites", (v) => (Array.isArray(v) ? [...new Set(v.map((x) => NT.toDomain && NT.toDomain(x)).filter(Boolean))].slice(0, LIMIT.block) : undefined));
    fix(o.pinterest, "boards", (v) => (Array.isArray(v) ? v.map((b) => isObj(b) && NT.pinFeed && NT.pinFeed(b.url)).filter(Boolean).slice(0, LIMIT.boards).map((f) => ({ name: scrubText(f.name), url: f.page })) : undefined));
    fix(o, "clocks", (v) => (Array.isArray(v) ? v.filter(isObj).map((c) => NT_CITIES.find((x) => x.name === c.name && x.tz === c.tz)).filter(Boolean).slice(0, 4).map((c) => ({ name: c.name, tz: c.tz })) : undefined));
    fix(o.stocks, "symbols", (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && NT.SYMBOL && NT.SYMBOL.test(x)))].slice(0, LIMIT.symbols) : undefined));
    fix(o.stocks, "names", (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, n]) => NT.SYMBOL && NT.SYMBOL.test(k) && typeof n === "string").slice(0, LIMIT.symbols * 2).map(([k, n]) => [k, scrubText(n, 40)])) : undefined));
    return o;
  }

  /* Sites we have no access to yet. */
  async function whatWeStillCantTouch() {
    if (!NT.isExt || !chrome.permissions || !chrome.permissions.contains) return [];
    const s = NT.all();
    const urls = [...(s.projects || []), ...(s.services || [])].map((x) => x && x.url);
    const out = [], seen = new Set();
    for (const u of urls) {
      const pat = NT.originPattern(u);
      if (!pat || seen.has(pat) || !httpsUrl(u)) continue;
      seen.add(pat);
      try { if (!(await chrome.permissions.contains({ origins: [pat] }))) out.push(u); } catch { /* meh */ }
    }
    return out;
  }

  /* What an import would change that you should know about first. */
  function snitchOnImport(c) {
    const cur = NT.all(), lines = [];
    const eng = isObj(c.search) ? c.search : {};
    if (own(eng, "engine") && eng.engine !== NT.get("search.engine")) lines.push(`Search engine: ${eng.engine === "custom" ? "custom" : (ENGINES[eng.engine] || {}).name || eng.engine}.`);
    if (eng.custom && eng.custom !== NT.get("search.custom")) lines.push(`Custom search address: ${NT.hostOf(eng.custom.split("%s").join("q")) || "set"}. Your searches go there.`);
    const n = (k) => (Array.isArray(c[k]) ? c[k].length : 0);
    const was = (k) => (Array.isArray(cur[k]) ? cur[k].length : 0);
    for (const [k, one, many] of [["projects", "project", "projects"], ["services", "service", "services"], ["ports", "local port", "local ports"]]) {
      if (own(c, k) && n(k) && JSON.stringify(c[k]) !== JSON.stringify(cur[k])) lines.push(`${plural(n(k), one, many)} (now ${was(k)}). Foyer checks these automatically.`);
    }
    const boards = isObj(c.pinterest) && Array.isArray(c.pinterest.boards) ? c.pinterest.boards.length : 0;
    if (boards && JSON.stringify(c.pinterest.boards) !== JSON.stringify((cur.pinterest || {}).boards)) lines.push(`${plural(boards, "Pinterest board", "Pinterest boards")}.`);
    return lines;
  }

  /* Reads and checks a file. Changes nothing until fineImportIt(). */
  async function interrogateBackup(f) {
    if (f.size > IMPORT_MAX) return { text: "That file is larger than 256 KB, so it wasn't imported.", tone: "bad" };
    let data;
    try { data = JSON.parse(await f.text()); } catch { return { text: "That file isn't valid JSON.", tone: "bad" }; }
    if (!isObj(data) || Object.getPrototypeOf(data) !== Object.prototype) return { text: "That file doesn't contain settings.", tone: "bad" };
    const known = NT.defaults();
    if (!Object.keys(data).some((k) => own(known, k) || k === "desk")) return { text: "That file doesn't look like Foyer settings.", tone: "bad" };
    const vetted = disinfectImport(data);
    return { data: vetted, lines: snitchOnImport(vetted) };
  }
  async function fineImportIt(data) {
    busyWritingShutUp++;
    try { NT.replaceSettings(data); } finally { busyWritingShutUp--; }
    if (NT.desk && isObj(data.desk)) NT.desk.load(data.desk);
    // history and blocker start off, so drop their access too
    await freeTheInternet(false);
    await giveBackTheKeys({ history: true, origins: false });
    window.NT_applyTheme(NT.get("appearance"));
    pileOfState.pendingCity = false;
    pileOfState.needAccess = await whatWeStillCantTouch();
    return { text: "Settings imported." };
  }

  /* The worker keeps its own copy of the blocker. Clear it, or you reset everything and YouTube stays blocked. */
  async function freeTheInternet(timerToo) {
    if (!NT.isExt || !chrome.storage || !chrome.storage.local) return;
    try { await chrome.storage.local.remove(timerToo ? ["block", "focus"] : ["block"]); } catch (e) { console.warn("blocker", e); }
  }
  /* Give back every permission you granted later. */
  async function giveBackTheKeys({ history = true, origins = true } = {}) {
    if (!NT.isExt || !chrome.permissions) return;
    try {
      const have = await chrome.permissions.getAll();
      const req = new Set((chrome.runtime.getManifest().host_permissions) || []);
      const drop = {};
      if (history && (have.permissions || []).includes("history")) drop.permissions = ["history"];
      const os = origins ? (have.origins || []).filter((o) => !req.has(o)) : [];
      if (os.length) drop.origins = os;
      if (!drop.permissions && !drop.origins) return;
      try { await chrome.permissions.remove(drop); }
      catch { for (const o of os) { try { await chrome.permissions.remove({ origins: [o] }); } catch { /* this one's required */ } } if (drop.permissions) { try { await chrome.permissions.remove({ permissions: drop.permissions }); } catch { /* whatever */ } } }
    } catch (e) { console.warn("permissions", e); }
  }

  async function nukeFuckingEverything() {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith("nt.")).forEach((k) => NT.store.del(k.slice(3)));
    } catch (e) { console.warn("reset", e); }
    await freeTheInternet(true);
    if (NT.isExt && NT.desk) { try { await chrome.storage.local.remove(NT.desk.keys); } catch (e) { console.warn("reset", e); } }
    if (NT.media) await NT.media.clear();
    await giveBackTheKeys();
    location.reload();
  }

  function renderPanicButtons(p) {
    const msg = msgEl();
    msg.classList.add("st-msg-out");
    if (pileOfState.flash) { mumble(msg, pileOfState.flash.text, pileOfState.flash.tone); pileOfState.flash = null; }

    const file = h("input");
    file.type = "file";
    file.accept = "application/json,.json";
    file.hidden = true;
    file.tabIndex = -1;
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      mumble(msg, "Importing…");
      let r;
      try {
        r = await interrogateBackup(f);
        // new places or a new search engine: ask first
        if (r.data && r.lines.length) { pileOfState.pending = r; if (isOpen) { redrawThisWholeMess({ focus: "import-apply" }); shoutAtScreenReader("Review the import before it is applied."); } return; }
        if (r.data) r = await fineImportIt(r.data);
      } catch (e) { console.error("import", e); r = { text: "Couldn't read that file.", tone: "bad" }; }
      if (!isOpen) return;
      if (r.tone === "bad") { mumble(msg, r.text, "bad"); return; }
      pileOfState.flash = r;
      redrawThisWholeMess({ clear: "all", focus: "import" });
      shoutAtScreenReader(r.text);
    });

    const exp = makeButtonThatDoesShit("Export", "export", () => { packYourShit(); mumble(msg, "Exported foyer-settings.json."); });
    const imp = makeButtonThatDoesShit("Import…", "import", () => file.click());
    const btns = h("div", "st-btns");
    btns.append(exp, imp);
    const backup = row({ label: "Backup", hint: "Settings, tasks, deadlines, notes and saved links as a file. Photos and videos aren't included.", control: btns, assoc: false });

    let review = null;
    if (pileOfState.pending) {
      const pend = pileOfState.pending;
      const yes = makeButtonThatDoesShit("Apply import", "import-apply", async () => {
        mumble(msg, "Importing…");
        let r;
        try { r = await fineImportIt(pend.data); } catch (e) { console.error("import", e); r = { text: "Couldn't apply that file.", tone: "bad" }; }
        pileOfState.pending = null;
        if (!isOpen) return;
        pileOfState.flash = r;
        redrawThisWholeMess({ clear: "all", focus: "import" });
        shoutAtScreenReader(r.text);
      }, "btn");
      const no = makeButtonThatDoesShit("Cancel", "import-cancel", () => { pileOfState.pending = null; redrawThisWholeMess({ focus: "import" }); shoutAtScreenReader("Import cancelled."); });
      const bb = h("div", "st-btns");
      bb.append(yes, no);
      review = makeGroup("Review import", [...pend.lines.map((t) => h("p", "st-note", t)), row({ label: "Apply this file?", hint: "Anything else in the file is applied too.", control: bb, assoc: false })]);
    }

    let access = null;
    if (pileOfState.needAccess.length) {
      const n = pileOfState.needAccess.length;
      const allow = makeButtonThatDoesShit("Allow", "allow", async () => {
        const ok = await NT.ensureOrigins(pileOfState.needAccess);
        if (ok) pileOfState.needAccess = [];
        pileOfState.flash = ok ? { text: "Access granted." } : { text: "Access wasn't granted. Those sites won't load until you allow them.", tone: "bad" };
        redrawThisWholeMess({ focus: ["allow", "import"] });
      }, "btn");
      access = row({ label: `${plural(n, "site needs", "sites need")} access`, hint: "New sites from the import. Browser asks once.", control: allow, assoc: false });
    }

    const clear = makeButtonThatDoesShit("Clear", "clear-cache", () => { NT.store.clearCache(); location.reload(); });
    const reset = makeAreYouSureButton("Reset", "Click again to confirm", "reset-all", nukeFuckingEverything);

    /* privacy, in plain words */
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
    const on2 = (k) => NT.get("sections." + k) === true;
    const boards = rawList("pinterest.boards").filter(isObj).length;
    const sends = dl([
      ["Weather", NT.get("weather.provider") === "accuweather" ? "AccuWeather with your key (Open-Meteo as fallback)." : "Open-Meteo, for the forecast."],
      ["Air quality", NT.get("weather.aqiSource") === "waqi" ? "WAQI with your token, for the nearest station." : "Open-Meteo (CAMS model)."],
      ["Place name", "BigDataCloud, with rounded coordinates. With no location given, it works out roughly where you are from your IP address."],
      ["Suggestions", suggest + "."],
      ["History", NT.get("search.history") ? "Read on this device only. Never sent." : "Not read."],
      ["Markets", on("stocks") ? "Yahoo Finance: prices every 15 s while the panel is on screen, and the company names you type in search. Opening the panel reads market news from Mint, Economic Times, Business Standard, CNBC, MarketWatch, FT and BBC." : "Not used."],
      ["Quick answers", "Sums and units are worked out here. For money, Yahoo Finance is told the two currencies, not the amount."],
      ["Ask AI", NT.get("search.ai") === "off" ? "Off." : "Opens the AI site you chose, with your question. Foyer sends nothing."],
      ["Pinterest", on("pinterest") && boards ? `Pinterest, for your ${plural(boards, "board", "boards")}.` : "Not used."],
      ["Your things", "Tasks, deadlines, notes, saved links, photos and videos never leave this browser."],
      ["Status", "Your websites and the services you follow."],
      ["GitHub", user && on2("github") ? `GitHub's public API, for ${user}.` : user ? `GitHub's public API, for ${user}, when the panel is on.` : "Not used."],
      ["Localhost", "Your own machine only."],
    ]);
    const privacy = h("p", "st-lead", "No accounts, no tracking. Stored in this browser.");

    let version = "Foyer";
    try { if (NT.isExt) version += " " + chrome.runtime.getManifest().version; } catch { /* whatever */ }

    p.append(
      ...(review ? [review] : []),
      makeGroup("Backup", [backup, access]),
      msg,
      makeGroup("Privacy", [privacy,
        more("What is sent where", [sends, h("p", "st-note", "Nothing else is contacted. Removing a site stops its requests.")]),
      ]),
      more("Reset", [makeGroup(null, [
        row({ label: "Clear cached data", hint: "Forgets stored weather, prices and status. Page reloads.", control: clear, assoc: false }),
        row({ label: "Reset everything", hint: "Erases your settings, tasks, notes, saved links, photos and videos. Can't be undone.", control: reset, assoc: false }),
      ])]),
      h("p", "st-ver mono label", version),
    );
    p.append(file);
  }

  /* THE DRAWER */
  function buildTheDamnDrawer() {
    root.classList.add("st-root");


    drawer = h("div", "st-drawer paper");
    drawer.id = "st-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-labelledby", "st-title");
    drawer.tabIndex = -1;
    drawer.inert = true;

    head = h("header", "st-head");
    titleEl = h("h2", "st-title", "Customise");
    titleEl.id = "st-title";
    closeBtn = h("button", "round");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.title = "Close (Esc)";
    closeBtn.append(icon("close"));
    closeBtn.addEventListener("click", close);
    head.append(titleEl, closeBtn);

    tabs = h("div", "st-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Customise");
    for (const x of SECTIONS.filter((y) => y.tab)) {
      const b = makeButtonThatDoesShit(x.title, "tab:" + x.id, () => open(x.id), "st-tab");
      b.setAttribute("role", "tab"); b.setAttribute("aria-controls", "st-body"); b.dataset.id = x.id;
      tabs.append(b);
    }
    tabs.addEventListener("keydown", (e) => { const l = [...tabs.children], i = l.indexOf(document.activeElement), n = reinventArrowKeys(e, i, l.length); if (i < 0 || n < 0) return; e.preventDefault(); l[n].focus(); l[n].click(); });

    body = h("div", "st-body");
    body.id = "st-body";
    body.addEventListener("scroll", () => drawer.toggleAttribute("data-scrolled", body.scrollTop > 2), { passive: true });

    /* must be inside the dialog, or screen readers go silent */
    drawer.append(head, tabs, body, live);
    drawer.addEventListener("keydown", keyboardBullshit);
    root.append(drawer);
  }

  function backBtn(sec) {
    const b = makeButtonThatDoesShit("", "back", () => open(sec.up || "look"), "round");
    b.setAttribute("aria-label", "Back");
    b.append(icon("chev", "st-back"));
    return b;
  }
  /* Which pages exist right now. */
  function whichPagesExist() {
    const keep = VIS[whichPageAreWeOn] && VIS[whichPageAreWeOn].id;
    VIS = pagesThatExist();
    whichPageAreWeOn = Math.max(0, VIS.findIndex((x) => x.id === keep));
  }

  /* hidden inside a closed fold */
  const isItHiding = (el) => !!el.closest("details:not([open]) > :not(summary)");
  const findItAgain = (k) => body.querySelector(`[data-fk="${CSS.escape(k)}"]`);

  /* Redraws the page but keeps scroll, focus and half-typed text. Held together with spit.
     opts: { enter, focus: key | [keys], clear: [keys] | "all", fresh } */
  function redrawThisWholeMess(opts = {}) {
    if (!body) return;
    const sec = VIS[whichPageAreWeOn];
    NT.page.edit(isOpen && !!sec.tab); // sites can be moved while a tab is open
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
    const intro = h("header", "st-intro" + (sec.desc ? "" : " st-intro-bare"));
    // inner pages get a name and a way back
    const title = h("h3", "st-h sr-only", sec.title); // the heading is the name
    title.tabIndex = -1;
    head.replaceChildren(...(sec.tab ? [] : [backBtn(sec)]), titleEl, closeBtn);
    titleEl.textContent = sec.tab ? "Customise" : sec.title;
    tabs.hidden = !sec.tab;
    for (const b of tabs.children) { const me = b.dataset.id === sec.id; b.setAttribute("aria-selected", String(me)); b.tabIndex = me ? 0 : -1; }
    intro.append(title);
    if (sec.desc) intro.append(h("p", "st-desc", sec.desc));
    panel.append(intro);
    try { sec.render(panel, opts); }
    catch (e) { console.error("settings", e); panel.append(h("p", "st-note", "This section couldn't be shown.")); }
    body.replaceChildren(panel);

    drafts.forEach((v, k) => { const el = findItAgain(k); if (el && "value" in el) el.value = v; });
    body.scrollTop = opts.enter ? 0 : top;
    if (opts.enter) drawer.removeAttribute("data-scrolled");

    if (keys.length || inBody) {
      const usable = (el) => el && !el.disabled && !isItHiding(el) && el.getClientRects().length > 0;
      const target = keys.map(findItAgain).find(usable) || title;
      target.focus({ preventScroll: true });
      if (target !== title && target.scrollIntoView) target.scrollIntoView({ block: "nearest" });
    }
  }

  function whatCanWeTabTo() {
    return [...drawer.querySelectorAll('button, input, select, textarea, summary, a[href], [tabindex]:not([tabindex="-1"])')].filter((el) =>
      !el.disabled && el.tabIndex >= 0 && !el.closest("[hidden]") && !isItHiding(el) && el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden");
  }

  function keyboardBullshit(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    const f = whatCanWeTabTo();
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || !drawer.contains(a) || a === drawer)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !drawer.contains(a))) { e.preventDefault(); first.focus(); }
  }

  function open(section) {
    if (!isOpen) { whichPagesExist(); if (typeof section !== "string") whichPageAreWeOn = 0; }
    if (typeof section === "string") {
      const id = ALIAS[section] || section;
      const i = VIS.findIndex((x) => x.id === id);
      if (i >= 0 && i !== whichPageAreWeOn) {
        whichPageAreWeOn = i;
        if (isOpen) { redrawThisWholeMess({ enter: true }); }
      }
    }
    if (isOpen) return;
    if (NT.sheet && NT.sheet.current()) NT.sheet.close();
    isOpen = true;
    drawer.inert = false;
    root.dataset.open = "";
    document.documentElement.dataset.settings = ""; // the page moves over and stays usable
    if (gear) gear.setAttribute("aria-expanded", "true");
    redrawThisWholeMess({ enter: true });
    dispatchEvent(new Event("resize"));
    closeBtn.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    clearTimeout(cityTimer);
    citySeq++;
    pileOfState.pendingCity = false;
    pileOfState.pending = null;
    delete root.dataset.open;
    delete document.documentElement.dataset.settings;
    NT.page.edit(false);
    if (gear) {
      gear.setAttribute("aria-expanded", "false");
      gear.focus({ preventScroll: true }); /* leave the field first, or you lose what they typed */
    }
    drawer.inert = true;
    dispatchEvent(new Event("resize"));
  }

  /* AND OFF WE GO */
  buildTheDamnDrawer();

  if (gear) {
    gear.setAttribute("aria-expanded", "false");
    gear.setAttribute("aria-controls", "st-drawer");
    gear.addEventListener("click", () => (isOpen ? close() : open()));
  }

  const typing = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "," || isOpen || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return;
    if (typing(e.target) || (NT.tour && NT.tour.isOpen())) return;
    e.preventDefault();
    open();
  });

  /* keep focus in the drawer */
  document.addEventListener("focusin", (e) => {
    if (!isOpen || root.contains(e.target) || e.target.closest(".stage, .pin-pop, .sheet-layer")) return; // page stays usable
    const f = whatCanWeTabTo();
    (f[0] || drawer).focus({ preventScroll: true });
  });

  /* changed somewhere else: redraw */
  /* timer turned off: stop the blocker too, or someone's Instagram stays bricked */
  NT.on("settings", ({ path }) => {
    if (!NT.touches(path, "sections") && !NT.touches(path, "sections.focus")) return;
    if (NT.get("sections.focus") !== false) return;
    if (NT.get("focus.block")) { busyWritingShutUp++; try { NT.set("focus.block", false); } finally { busyWritingShutUp--; } }
    freeTheInternet(true);
  });

  NT.on("settings", ({ path }) => {
    if (!isOpen) return;
    if (NT.touches(path, "sections")) {
      const before = VIS.map((x) => x.id).join();
      whichPagesExist();
      if (VIS.map((x) => x.id).join() !== before && busyWritingShutUp) redrawThisWholeMess();
    }
    if (busyWritingShutUp || NT.picking) return;
    redrawThisWholeMess();
  });

  NT.settings = { open, close, isOpen: () => isOpen };
})();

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
  // %s must sit in the path, query or fragment: never in the scheme or host (https://%s.example.com would send every search elsewhere)
  const engineUrl = (v) => { const u = httpsUrl(withScheme(v)); const a = u && /^https:\/\/[^/?#]*/i.exec(u); return u && u.includes("%s") && a && !a[0].includes("%s") ? u : null; };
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
    { id: "home", tab: "Home", title: "Home screen", render: renderHome },
    { id: "look", tab: "Look", title: "Look", render: renderLook },
    { id: "search", tab: "Search", title: "Search", render: renderSearch },
    { id: "weather", tab: "Weather", title: "Weather", render: renderWeather, when: () => on("weather") },
    { id: "news", tab: "News", title: "News", render: renderNews, when: () => on("news") },
    { id: "focus", tab: "Focus", title: "Focus", desc: "Blocks sites in every tab, even when Foyer is closed.", render: renderFocus, when: () => on("focus") },
    { id: "stocks", tab: "Markets", title: "Markets", render: renderStocks, when: () => on("stocks") },
    { id: "pinterest", tab: "Pinterest", title: "Pinterest", desc: "Public boards only. No login.", render: renderPinterest, when: () => on("pinterest") },
    { id: "developer", tab: "Developer", title: "Developer", render: (p, o) => { renderProjects(p, o); renderDeveloper(p, o); }, when: () => ["github", "projects", "services", "localhost"].some((k) => NT.get("sections." + k) === true) },
    { id: "data", tab: "Backup", title: "Backup & privacy", render: renderData },
  ];
  const ALIAS = { general: "home", sections: "home", projects: "developer" };   // old names still open the right tab
  let VIS = SECTIONS;
  const visible = () => SECTIONS.filter((x) => !x.when || x.when());
  const state = { pendingCustom: false, pendingCity: false, expanded: new Set(), needAccess: [], flash: null, pending: null };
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
      const k = h("kbd", "st-kbd", key);   // the panel's shortcut, shown only (the label stays the name)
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

  /* A fold for the less-used settings: <details> + <summary>. Its open state is remembered by
     key (default: the label), so it survives renderPanel redrawing the panel after a save.
     opts.open forces it open (e.g. the chosen engine is inside). */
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
  const segAt = new Map(); // fk → last index shown, so a redrawn control slides from where it was
  function seg({ options, value, fk, onChange }) {
    const g = h("div", "st-seg");
    g.setAttribute("role", "radiogroup");
    g.dataset.n = String(options.length);
    let cur = Math.max(0, options.findIndex((o) => o.value === value));
    const was = segAt.get(fk);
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
      segAt.set(fk, cur);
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
    const ink = h("span", "st-seg-ink");
    ink.setAttribute("aria-hidden", "true");
    const rub = NT.rubber(ink, g);
    const show = () => rub.to(btns[cur]);
    const sync0 = sync;
    sync = () => { sync0(); show(); };
    sync0();
    g.append(ink, ...btns);
    // placed once it's in the page; redrawn after a change, it starts where the pill was and travels
    const start = was != null && was !== cur && was < options.length ? was : cur;
    requestAnimationFrame(() => requestAnimationFrame(() => { rub.to(btns[start], true); if (start !== cur) show(); }));
    g.set = (v) => { const i = options.findIndex((o) => o.value === v); if (i >= 0 && i !== cur) { cur = i; sync(); } };
    return g;
  }

  /* ───────── rubber segment: the preset picker ─────────
     A thumb that stretches across the old and new choice, then snaps onto the new one with a small
     squash. Drag or flick it too. The active label is a copy inside the thumb, revealed by a
     clip-path, so the text colour flips exactly at the thumb's edge. Plain JS port of the idea behind
     React Bits' RubberSegment (no React, no motion library). Same API as seg(). */
  const rubs = new Map(); // fk → live picker: a panel redraw reuses it, so a slide in progress carries on
  function rubberSeg({ options, value, fk, onChange, label = "Preset" }) {
    const sig = options.map((o) => o.value).join("|");
    const live = rubs.get(fk);
    if (live && live.sig === sig) { live.cb = onChange; live.el.set(value); return live.el; }
    const self = { sig, cb: onChange, el: null };
    rubs.set(fk, self);
    const INSET = 3, DILATE = 190, HANDOFF = 150, LAND = 300, MOMENTUM = 400, RELAX = 160;
    const SQUASH = 3, FLICK = 110, DEADZONE = 4, SLOP = 10, RUBBER = 0.55, GLIDE = 75;
    const calm = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const outQuart = (t) => 1 - Math.pow(1 - t, 4);
    const outCubic = (t) => 1 - Math.pow(1 - t, 3);
    const outBack = (t) => { const c = 1.2; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

    const g = h("div", "st-rub");
    g.setAttribute("role", "radiogroup");
    g.setAttribute("aria-label", label);
    let cur = Math.max(0, options.findIndex((o) => o.value === value));
    const was = segAt.get(fk);
    const btns = options.map((o, i) => {
      const b = h("button", "st-rub-i", o.label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.fk = `${fk}:${i}`;
      return b;
    });
    const thumb = h("div", "st-rub-thumb");
    thumb.setAttribute("aria-hidden", "true");
    thumb.append(...options.map((o) => h("span", "st-rub-i st-rub-copy", o.label)));
    g.append(...btns, thumb);

    /* edges of the thumb, in px from the track's inner left; every frame writes the clip-path */
    const e = { l: 0, r: 0 };
    let slots = [], width = 0, anims = {}, handoff = 0, gen = 0;
    const paint = () => { thumb.style.clipPath = `inset(0 ${Math.max(0, width - e.r)}px 0 ${Math.max(0, e.l)}px round 7px)`; };
    function measure() {
      const box = g.getBoundingClientRect();
      if (!box.width) return false;
      width = box.width - INSET * 2;
      slots = btns.map((b) => { const r = b.getBoundingClientRect(); return { l: r.left - box.left - INSET, r: r.right - box.left - INSET }; });
      return true;
    }
    function stop(k) { if (anims[k]) { cancelAnimationFrame(anims[k]); anims[k] = 0; } }
    function tween(k, to, ms, ease, done) {
      stop(k);
      const from = e[k], t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        e[k] = from + (to - from) * ease(t);
        paint();
        if (t < 1) anims[k] = requestAnimationFrame(step); else { anims[k] = 0; if (done) done(); }
      };
      anims[k] = requestAnimationFrame(step);
    }
    function jump(i) {
      const s = slots[i];
      if (!s) return;
      clearTimeout(handoff); gen++; stop("l"); stop("r");
      e.l = s.l; e.r = s.r; paint();
    }
    /* lead edge reaches the slot; the trailing edge lands a few px past it, then relaxes */
    function land(to, flick) {
      const b = slots[to];
      if (!b) return;
      const my = ++gen;
      const dir = Math.sign((b.l + b.r) / 2 - (e.l + e.r) / 2) || 1;
      const [lead, leadTo, trail, trailTo] = dir > 0 ? ["r", b.r, "l", b.l] : ["l", b.l, "r", b.r];
      tween(lead, leadTo, flick ? MOMENTUM : LAND, flick ? outBack : outCubic);
      tween(trail, trailTo + dir * SQUASH, LAND, outCubic, () => { if (gen === my) tween(trail, trailTo, RELAX, outCubic); });
    }
    /* a tap: stretch over both slots, then hand off to the landing */
    function travel(from, to) {
      const a = slots[from], b = slots[to];
      if (!a || !b) return;
      clearTimeout(handoff); gen++;
      if (calm()) { jump(to); return; }
      tween("l", Math.min(a.l, b.l), DILATE, outQuart);
      tween("r", Math.max(a.r, b.r), DILATE, outQuart);
      handoff = setTimeout(() => land(to, false), HANDOFF);
    }
    const sync = () => {
      segAt.set(fk, cur);
      btns.forEach((b, j) => { b.setAttribute("aria-checked", String(j === cur)); b.tabIndex = j === cur ? 0 : -1; });
    };
    function commit(i) {
      if (i === cur) return false;
      cur = i;
      sync();
      self.cb(options[i].value);
      return true;
    }

    /* pointer: tap a slot, or grab the thumb and drag / flick it */
    let drag = null;
    const localX = (ev) => ev.clientX - g.getBoundingClientRect().left - INSET;
    const nearest = (x) => slots.reduce((best, s, i) => (Math.abs((s.l + s.r) / 2 - x) < Math.abs((slots[best].l + slots[best].r) / 2 - x) ? i : best), 0);
    const rubber = (over, dim) => (over * dim * RUBBER) / (dim + RUBBER * Math.abs(over));
    g.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || drag) return;
      const b = ev.target.closest(".st-rub-i");
      const slot = btns.indexOf(b);
      if (slot < 0) return;
      measure();
      const x = localX(ev);
      const onThumb = x >= e.l && x <= e.r;
      try { g.setPointerCapture(ev.pointerId); } catch { /* old browsers */ }
      drag = { id: ev.pointerId, x0: x, slot, onThumb, live: false, offset: 0, w: 0, hist: [[ev.timeStamp, x]] };
      if (onThumb) { clearTimeout(handoff); gen++; stop("l"); stop("r"); }
      else if (!calm()) b.dataset.pressed = "";
    });
    g.addEventListener("pointermove", (ev) => {
      const d = drag;
      if (!d || ev.pointerId !== d.id || !d.onThumb) return;
      const x = localX(ev);
      d.hist.push([ev.timeStamp, x]);
      if (d.hist.length > 8) d.hist.shift();
      if (!d.live) {
        if (Math.abs(x - d.x0) < DEADZONE) return;
        d.live = true; d.offset = x - e.l; d.w = e.r - e.l;
        g.dataset.held = "";
      }
      const l = x - d.offset, maxL = width - d.w;
      if (calm()) { const c = Math.min(maxL, Math.max(0, l)); e.l = c; e.r = c + d.w; }
      else if (l < 0) { e.l = 0; e.r = d.w - rubber(-l, d.w); }
      else if (l > maxL) { e.r = width; e.l = maxL + rubber(l - maxL, d.w); }
      else { e.l = l; e.r = l + d.w; }
      paint();
    });
    const end = (ev, cancel) => {
      const d = drag;
      if (!d || ev.pointerId !== d.id) return;
      drag = null;
      delete g.dataset.held;
      btns.forEach((b) => delete b.dataset.pressed);
      if (cancel) { if (d.live) { if (calm()) jump(cur); else land(cur, false); } return; }
      const x = localX(ev);
      if (!d.live) {
        if (Math.abs(x - d.x0) <= SLOP && d.slot !== cur) { const from = cur; commit(d.slot); travel(from, d.slot); btns[d.slot].focus({ preventScroll: true }); }
        return;
      }
      // where the flick would carry the thumb
      const recent = d.hist.filter(([t]) => ev.timeStamp - t <= 100);
      let v = 0;
      if (recent.length > 1) { const [t0, x0] = recent[0], [t1, x1] = recent[recent.length - 1]; if (t1 - t0 >= 8) v = ((x1 - x0) / (t1 - t0)) * 1000; }
      v = Math.max(-2000, Math.min(2000, v));
      const k = 1 - 0.1 * Math.pow(0.05, GLIDE / 100);
      const flick = Math.abs(v) > FLICK;
      let to = nearest((e.l + e.r) / 2 + ((v / 1000) * k) / (1 - k));
      if (flick && to === cur) to = Math.max(0, Math.min(slots.length - 1, to + Math.sign(v)));
      commit(to);
      if (calm()) jump(to); else land(to, flick);
    };
    g.addEventListener("pointerup", (ev) => end(ev, false));
    /* click from a screen reader, voice control or Enter/Space: no pointer gesture came first, so pick the slot here */
    let lastDown = 0;
    g.addEventListener("pointerdown", () => { lastDown = performance.now(); }, true);
    g.addEventListener("click", (ev) => {
      if (ev.detail > 0 && performance.now() - lastDown < 1000) return; // the pointer path handled it
      const slot = btns.indexOf(ev.target.closest(".st-rub-i"));
      if (slot < 0 || slot === cur) return;
      const from = cur;
      commit(slot);
      if (measure()) travel(from, slot);
      btns[slot].focus({ preventScroll: true });
    });
    g.addEventListener("pointercancel", (ev) => end(ev, true));
    g.addEventListener("keydown", (ev) => {
      const j = arrowStep(ev, cur, btns.length);
      if (j < 0) return;
      ev.preventDefault();
      const from = cur;
      if (commit(j)) { measure(); travel(from, j); }
      btns[j].focus();
    });

    sync();
    /* placed once it is in the page; a redraw starts where the thumb was and travels to the choice */
    const start = was != null && was !== cur && was < options.length ? was : cur;
    const place = () => {
      if (!measure()) return;
      jump(start);
      if (start !== cur) travel(start, cur);
    };
    requestAnimationFrame(() => requestAnimationFrame(place));
    if (window.ResizeObserver) new ResizeObserver(() => { if (measure() && !anims.l && !anims.r && !drag) jump(cur); }).observe(g);
    g.set = (v) => {
      const i = options.findIndex((o) => o.value === v);
      if (i < 0 || i === cur) return;
      const from = cur;
      cur = i;
      sync();
      if (measure()) travel(from, i);
    };
    self.el = g;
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

    const lo = rubberSeg({
      options: [...Object.entries(LOADOUTS).map(([value, L]) => ({ value, label: L.name })), { value: "custom", label: "Custom" }],
      value: NT.get("profile.loadout"), fk: "loadout",
      onChange: (v) => {
        const cur = NT.get("sections") || {};
        let next, msg;
        if (v === "custom") {
          // back to your own mix, as you last left it
          const mine = NT.get("profile.custom");
          next = { ...cur };
          if (isObj(mine)) for (const k of Object.keys(next)) if (typeof mine[k] === "boolean") next[k] = mine[k];
          msg = "Custom: your own mix of panels.";
        } else {
          const L = LOADOUTS[v];
          if (!L) return;
          next = { ...cur };
          for (const k of Object.keys(next)) next[k] = L.on.includes(k);
          msg = `${L.name} loadout. ${L.hint}`;
        }
        loadingPreset++;
        try {
          save("profile.loadout", v, false);
          save("sections", next, false);
        } finally { loadingPreset--; }
        announce(msg);
      },
    });
    loSeg = lo;
    lo.classList.add("st-seg-wrap");
    if (part === "look") {
      p.append(
        group("Theme", [theme]),
        group("Accent colour", [row({ label: "Accent", hint: "Buttons, switches and highlights.", control: accent, stack: true })]),
        group("Clock", [fmtRow, row({ label: "Show seconds", control: secs })]),
        group("Animation", [row({ label: "Motion", hint: "Reduced turns animations off.", control: motion })]),
      );
      return;
    }
    p.append(
      group("Start from a preset", [
        row({ label: "Preset", hint: "Turns a set of panels on. Changes are kept as Custom.", control: lo, stack: true }),
      ]),
      group("You", [
        row({ label: "Your name", hint: "For the greeting. Optional.", control: name }),
        row({ label: "Where you are", hint: "For local news and your home market.", control: country }),
      ]),
      group("Show on the screen", [
        lay("sections.bookmarks", "Bookmarks bar", "Your browser's bookmarks, along the top."),
        lay("layout.greeting", "Greeting", "\u201cGood morning, \u2026\u201d above the clock."),
        lay("layout.date", "Date", "Day, date and week in the corner."),
        lay("sections.pins", "Your sites", "The tiles under the search bar."),
        lay("layout.meters.day", "Day bar", "How much of today has gone."),
        lay("layout.meters.week", "Week bar", null),
        lay("layout.meters.year", "Year bar", null),
      ]),
    );
    renderPanels(p);
  }

  /* ───────── 2. Search ───────── */
  function renderSearch(p) {
    const s = NT.get("search") || {};
    const keys = Object.keys(ENGINES);
    if (!keys.length) { p.append(h("p", "st-note", "No search engines are defined.")); return; }
    const savedKey = () => { const k = NT.get("search.engine"); return own(ENGINES, k) ? k : keys[0]; };
    let sel = state.pendingCustom ? "custom" : savedKey();

    const titleId = uid("eng");
    /* the four big engines up front, the rest (and Custom) in a fold; one radiogroup spans both */
    const MAIN = ["brave", "google", "duckduckgo", "bing"];
    const radios = h("div", "st-radios");
    radios.setAttribute("role", "radiogroup");
    radios.setAttribute("aria-labelledby", titleId);
    const list = h("div", "st-group st-opts");
    const rest = h("div", "st-group st-opts");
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
    keys.forEach((k, i) => (MAIN.includes(k) ? list : rest).append(opts[i]));
    radios.addEventListener("keydown", (e) => {
      if (!e.target.closest || !e.target.closest(".st-opt")) return;
      const i = Math.max(0, keys.indexOf(sel));
      const j = arrowStep(e, i, keys.length);
      if (j < 0) return;
      e.preventDefault();
      const fold = opts[j].closest("details");
      if (fold && !fold.open) fold.open = true;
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
    const cRow = row({ label: "Search URL", hint: "Use %s for the search words. https only.", control: cForm, target: cIn, stack: true });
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
        suggHint.textContent = `Sends what you type to ${E.name} (${NT.hostOf(E.suggest)}).`;
      } else {
        sugg.disabled = true;
        suggHint.textContent = `${E.name || "This engine"} has no suggestions. Nothing is sent.`;
      }
    }

    const engSec = h("section", "st-sec");
    const engTitle = h("h4", "st-gtitle");
    engTitle.id = titleId;
    engTitle.append(h("span", "mono label", "Search engine"));
    engSec.setAttribute("aria-labelledby", titleId);
    radios.append(list);
    if (rest.childElementCount) radios.append(more("More engines", [rest, cGroup], { open: !MAIN.includes(sel) }));
    else radios.append(cGroup);
    engSec.append(engTitle, radios);

    sync();
    syncSuggest();
    if (state.pendingCustom) say(cMsg, `Enter a URL to start using it. Until then, searches still use ${(ENGINES[savedKey()] || {}).name}.`);
    const foc = toggle(s.focus !== false, "focus", (v) => save("search.focus", v, false));
    const focRow = row({ label: "Start in Foyer's search bar", hint: "Cursor starts here, not in the address bar.", control: foc });
    const aiSel = h("select", "input st-select");
    aiSel.dataset.fk = "ai";
    for (const [k, a] of [...Object.entries(AIS), ["off", { name: "Off" }]]) {
      const o = h("option", null, a.name);
      o.value = k;
      aiSel.append(o);
    }
    aiSel.value = own(AIS, s.ai) || s.ai === "off" ? s.ai : "claude";
    aiSel.addEventListener("change", () => save("search.ai", aiSel.value, false));
    const aiRow = row({ label: "Ask AI with", hint: "Shift+Enter asks it, signed in as you. Foyer sees nothing.", control: aiSel });
    /* history: needs the optional "history" permission, asked for in this click */
    const histOn = !!s.history;
    const hist = toggle(histOn, "hist", async (v) => {
      if (v && NT.isExt && chrome.permissions) {
        let ok = false;
        try { ok = await chrome.permissions.request({ permissions: ["history"] }); } catch (e) { console.warn(e); }
        if (!ok) { announce("Permission wasn't given, so history stays off."); return renderPanel({ focus: "hist" }); }
      }
      if (!v && NT.isExt && chrome.permissions) { try { await chrome.permissions.remove({ permissions: ["history"] }); } catch { /* not granted */ } }
      save("search.history", v, false);
      announce(v ? "History suggestions on." : "History suggestions off.");
    });
    // the permission can be revoked in the browser's own settings: show off and save it
    if (histOn && NT.isExt && chrome.permissions && chrome.permissions.contains) {
      chrome.permissions.contains({ permissions: ["history"] }).then((ok) => {
        if (ok) return;
        hist.setAttribute("aria-checked", "false");
        save("search.history", false, false);
      }, () => {});
    }
    const histRow = row({ label: "Suggest from your history", hint: "Read on this device only. Browser asks once.", control: hist });
    p.append(engSec, group("Options", [aiRow, focRow]), group("Privacy", [suggRow, histRow]));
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
    const preciseRow = row({ label: "Exact location", hint: "Sends exact location. Off rounds to ~1 km.", control: precise });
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
      ? "Your free key, 50 calls a day. Falls back to Open-Meteo."
      : "National weather models. Free, no key.");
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
      ? "Nearest station, via WAQI. Needs a free token."
      : "CAMS model via Open-Meteo. May differ from local stations.");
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

    const unitsRow = row({ label: "Units", control: null });
    const units = seg({
      options: [{ value: "metric", label: "Metric" }, { value: "imperial", label: "Imperial" }],
      value: w.units === "imperial" ? "imperial" : "metric", fk: "units",
      onChange: (v) => save("weather.units", v, false),
    });
    units.setAttribute("aria-labelledby", unitsRow.querySelector(".st-row-label").id);
    unitsRow.append(units);

    p.append(
      group("Location", [modeRow, curRow, qRow, preciseRow, unitsRow]),
      more("Data sources", [
        group(null, [provRow, awRow, aqRow, waqiRow], { note: "Keys stay in this browser, go only to their service. Never exported." }),
        inUse,
      ]),
    );
  }

  /* ───────── 4. Sections ───────── */
  function renderPanels(p) {
    // `ask` runs in the click, before any await (a permission prompt needs the user gesture)
    const sw = (k, label, hint, key, ask) => row({ label, hint, key, control: toggle(NT.get("sections." + k) !== false, "sec:" + k, (v) => { if (v && ask) ask(); save("sections." + k, v); }) });
    const devOn = (k) => NT.get("sections." + k) === true;
    /* brief lines, shown only for panels that are on (a line about an off panel says nothing) */
    const BL = [["outside", "Mention the weather", on("weather")], ["headline", "Mention the top headline", on("news")],
      ["focus", "Mention focus", on("focus")], ["markets", "Mention markets", on("stocks")],
      ["pinterest", "Mention Pinterest", on("pinterest")], ["sites", "Mention site uptime", devOn("projects")],
      ["github", "Mention GitHub", devOn("github")], ["systems", "Mention services and servers", devOn("services") || devOn("localhost")]];
    const lines = BL.filter((x) => x[2]).map(([k, label]) => row({ label, control: toggle(NT.get("layout.brief." + k) !== false, "bl:" + k, (v) => save("layout.brief." + k, v, false)) }));
    const DEV = ["github", "projects", "services", "localhost"];
    p.append(
      group("Panels", [
        sw("brief", "Daily brief", "A few lines about your day."),
        sw("weather", "Weather", "Now, today and the week.", "W"),
        sw("news", "News", "Headlines you pick.", "N"),
        sw("focus", "Focus timer", "Timer and site blocker.", "F"),
        sw("stocks", "Markets", "Watchlist and ticker.", "M"),
        sw("pinterest", "Pinterest", "Boards as a mood board.", "P"),
      ], { note: "Each panel you turn on gets its own tab here." }),
      more("Developer panels", [group(null, [
        sw("github", "GitHub", "Open pull requests and issues."),
        sw("projects", "Site uptime", "Is your website up?"),
        sw("services", "Service status", "GitHub, Vercel, Cloudflare and more."),
        sw("localhost", "Local servers", "Dev servers on this computer.", undefined, () => { if (NT.isExt) NT.ensureOrigins(["http://localhost/", "http://127.0.0.1/"]); }),
      ])], { open: DEV.some(devOn) && !moreOpen.has("Developer panels") }),
    );
    if (on("brief") && lines.length) p.append(more("Brief details", [group(null, lines)]));
  }


  /* A feed list with remove buttons and an add form. write(nextFeeds, saveOpts) stores it. */
  function feedEditor({ fk, label, feeds, write, opts = {} }) {
    const ul = h("ul", "st-items");
    feeds.forEach((f, j) => isObj(f) && ul.append(item({
      name: clean(f.name), url: f.url, fk: `${fk}-rm:${j}`,
      rmLabel: `Remove ${clean(f.name) || NT.hostOf(f.url)} from ${label}`,
      badge: f.type && f.type !== "rss" ? "API" : "",
      fresh: opts.fresh === `${fk}:${f.url}`,
      onRemove: () => {
        const next = feeds.slice();
        const [gone] = next.splice(j, 1);
        write(next, { focus: [`${fk}-rm:${j}`, `${fk}-rm:${j - 1}`, `${fk}:name`] });
        if (gone) announce(`Removed ${clean(gone.name) || NT.hostOf(gone.url)} from ${label}.`);
      },
    })));
    if (!feeds.length) ul.append(h("li", "st-empty", "No feeds. Add one below."));
    const add = addForm({
      fk, namePh: "Name", urlPh: "https://… RSS or Atom",
      nameLabel: `Feed name for ${label}`, urlLabel: `Feed address for ${label}`,
      onSubmit: async ({ name, url, nameEl, urlEl, msg }) => {
        const v = checkSite({ name, url, list: feeds, cap: LIMIT.feeds, noun: "feeds" });
        if (v.error) return fail(msg, v.error, v.field === "url" ? urlEl : v.field === "name" ? nameEl : null);
        const ok = await NT.ensureOrigins([v.url]);
        if (!ok) return fail(msg, deniedText(v.url, "feed"));
        write([...feeds, { name: v.name, url: v.url, type: "rss" }], { focus: `${fk}:name`, clear: [`${fk}:name`, `${fk}:url`], fresh: `${fk}:${v.url}` });
        announce(`Added ${v.name} to ${label}.`);
      },
    });
    const box = h("div", "st-feeds");
    box.append(ul, add.form, add.msg);
    return box;
  }

  /* ───────── 5. News ───────── */
  function renderNews(p, opts) {
    const cc = NT.country ? NT.country() : "";
    const localSw = toggle(NT.get("news.local") !== false, "news-local", async (v) => {
      if (v && cc) await NT.ensureOrigins(["https://news.google.com/"]);
      save("news.local", v, false);
    }, !cc);
    const localRow = h("div", "st-group");
    localRow.append(row({
      label: cc ? `Local news · ${COUNTRIES[cc].name}` : "Local news",
      hint: cc ? "Your country's news, listed first." : "Set your country in Home first.",
      control: localSw,
    }));
    if (cc && NT.get("news.local") !== false) {
      const C = COUNTRIES[cc];
      const builtIn = () => [{ name: "Google News", url: "https://news.google.com/rss?" + C.gn, type: "rss" }, ...(C.feeds || [])].map((f) => ({ name: f.name, url: f.url, type: f.type || "rss" }));
      const mine = isObj(NT.get("news.localFeeds")) ? NT.get("news.localFeeds") : {};
      const edited = Array.isArray(mine[cc]);
      const feeds = edited ? mine[cc].filter(isObj) : builtIn();
      const writeLocal = (list, o) => {
        const all = isObj(NT.get("news.localFeeds")) ? { ...NT.get("news.localFeeds") } : {};
        if (list) all[cc] = list; else delete all[cc];
        save("news.localFeeds", all, o);
      };
      const parts = [feedEditor({ fk: "local-feed", label: `Local news`, feeds, write: writeLocal, opts })];
      if (edited) {
        const back = confirmBtn("Use the built-in list", "Click again to restore it", "local-reset", () => {
          writeLocal(null, { focus: "local-reset" });
          announce(`Local news for ${C.name} is back to the built-in list.`);
        });
        back.classList.add("st-textbtn");
        parts.push(back);
      }
      localRow.append(more(`Local feeds · ${feeds.length}`, parts, { key: "Local feeds" }));
    }
    // Markets news lives in Settings → Markets, next to the watchlist it belongs to
    const cats = rawList("news.categories").filter((c) => isObj(c) && String(c.id) !== "markets");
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
        let j = k + d;
        while (next[j] && String(next[j].id) === "markets") j += d;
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
    wrap.append(localRow);
    if (blocks.length) wrap.append(...blocks);
    else wrap.append(h("p", "st-note", "No categories. Reset news to bring the defaults back."));

    const reset = confirmBtn("Reset news to defaults", "Click again to reset news", "news-reset", () => {
      state.expanded.clear();
      save("news", NT.defaults().news, { focus: "news-reset" });
      announce("News reset to defaults.");
    });
    reset.classList.add("st-textbtn");
    const foot = h("div", "st-foot");
    foot.append(h("p", "st-note", "Feeds must be https. Browser asks per site."), reset);
    catSec.append(t, wrap, foot);
    p.append(catSec);
  }

  /* ───────── 6. Projects ───────── */
  function renderProjects(p, opts) {
    if (NT.get("sections.projects") !== true) return;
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
      note: "Your browser asks once per new site.",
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
    const ghRow = row({ label: "Username", hint: "Open PRs and issues on your public repos.", control: affix, target: gh });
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
      if (NT.isExt) NT.ensureOrigins(["http://localhost/", "http://127.0.0.1/"]); // optional host access; if refused, ports are still probed without it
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
    const dev = (k) => NT.get("sections." + k) === true;
    if (dev("github")) p.append(group("GitHub", [ghRow]));
    if (dev("localhost")) p.append(group("Localhost ports", [chips, pForm, pMsg], {
      meta: `${ports.length} / ${LIMIT.ports}`,
      note: "Checked locally. Never leaves your machine.",
    }));
    if (dev("services")) p.append(group("Services", [presets, sUl,
      more("Add another status page", [sAdd.form, sAdd.msg, h("p", "st-note", "Any Statuspage.io site, e.g. githubstatus.com.")]),
    ], { meta: `${svcCount} / ${LIMIT.services}` }));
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
  function chipList(values, label, fkp, onRemove, labelOf = (v) => v) {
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
      group("Timer", [(() => {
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
        row({ label: "Block sites", hint: "Opens a quiet page instead. Needs one permission.", control: blk }),
        f.block ? row({ label: "When", hint: "Only while a focus session runs, or always.", control: mode, stack: true }) : null,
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
    p.append(group("Boards", [ul, form, msg], { meta: `${boards.length} / ${LIMIT.boards}`, note: "Public boards only. Updates every 30 min." }));
  }

  /* ───────── Markets ───────── */
  function renderStocks(p, opts = {}) {
    const syms = rawList("stocks.symbols").filter((x) => typeof x === "string");
    // always read the stored values when acting: the render-time copies can be stale after another edit
    const curSyms = () => rawList("stocks.symbols").filter((x) => typeof x === "string");
    const curNames = () => (isObj(NT.get("stocks.names")) ? { ...NT.get("stocks.names") } : {});
    /* write the watchlist; names kept only for symbols still on it */
    const setSyms = (next, o) => {
      const nm = curNames(), keep = {};
      for (const k of Object.keys(nm)) if (next.includes(k)) keep[k] = nm[k];
      if (Object.keys(keep).length !== Object.keys(nm).length) save("stocks.names", keep, false);
      save("stocks.symbols", next, o);
    };
    const list = chipList(syms, "Watchlist", "sym", (v) => setSyms(curSyms().filter((x) => x !== v), { focus: "sym:input" }), (v) => (NT.symbolName && NT.symbolName(v) !== v ? `${NT.symbolName(v)} · ${v}` : v));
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
      const b = actionBtn((have ? "✓ " : "+ ") + t.name, "tk:" + t.s, () => { const now = curSyms(); setSyms(now.includes(t.s) ? now.filter((x) => x !== t.s) : [...now, t.s].slice(0, LIMIT.symbols)); }, "btn ghost st-pre" + (have ? " on" : ""));
      b.setAttribute("aria-pressed", String(have));
      quick.append(b);
    }
    /* add by name: type "tata motors", pick "Tata Motors · TMCV.NS · NSE" (or type a symbol) */
    const addSym = (s, name, msg, input) => {
      const now = curSyms();
      if (now.includes(s)) return fail(msg, `${name || s} is already on your watchlist.`, input);
      if (now.length >= LIMIT.symbols) return fail(msg, `That's the limit of ${LIMIT.symbols}.`, input);
      if (name && name !== s) save("stocks.names", { ...curNames(), [s]: clean(name, 40) }, false);
      save("stocks.symbols", [...now, s], { focus: "sym:input", clear: ["sym:input"] });
      announce(`Added ${name || s}.`);
    };
    const results = h("ul", "st-found");
    results.setAttribute("aria-label", "Search results");
    results.hidden = true;
    let found = [], seq = 0, searchTimer = 0;
    const [form, msg] = oneInput({
      fk: "sym", ph: "Search: Apple, Nifty, Bitcoin", label: "Search companies",
      onAdd: async (v, input) => {
        if (!v) return;
        // Enter: the result whose symbol is what was typed, else the first result, else the text itself as a symbol
        if (!found.length && v.length >= 2) found = await NT.findSymbols(v).catch(() => []);
        const s = v.toUpperCase().replace(/\s+/g, "");
        if (found.length) { const pick = found.find((r) => String(r.s).toUpperCase() === s) || found[0]; return addSym(pick.s, pick.name, msg, input); }
        if (!NT.SYMBOL || !NT.SYMBOL.test(s)) return fail(msg, "Nothing found. Try the company's name, or its Yahoo Finance symbol.", input);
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
        b.append(h("span", "st-found-n", r.name), h("span", "st-found-s", r.s), h("span", "st-found-x", [r.type, r.ex].filter(Boolean).join(" · ")));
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
      say(msg, "");
      if (q.length < 2) { seq++; showFound([], ""); return; }
      const my = ++seq;
      searchTimer = setTimeout(async () => {
        let list = [];
        try { list = await NT.findSymbols(q); } catch { if (my === seq) { say(msg, "Couldn't reach Yahoo Finance to search.", "bad"); } return; }
        if (my === seq) showFound(list, q);
      }, 280);
    });
    const tape = toggle(NT.get("stocks.tape") !== false, "tape", (v) => save("stocks.tape", v, false));
    p.append(
      group("Watchlist", [list], { meta: `${syms.length} / ${LIMIT.symbols}`, note: "Yahoo Finance prices. Some delayed. Not advice." }),
      group("Add to your watchlist", [form, results, msg,
        more("Browse popular", [row({ label: "Market", control: mSel }), quick]),
      ]),
      group("Ticker tape", [row({ label: "Scrolling ticker", hint: "Your watchlist along the bottom. Hover to pause.", control: tape })]),
    );
    // market news: the "markets" news category, shown under the watchlist
    const all = rawList("news.categories");
    let k = all.findIndex((c) => isObj(c) && String(c.id) === "markets");
    const mc = k >= 0 ? all[k] : null;
    const feeds = mc && Array.isArray(mc.feeds) ? mc.feeds.filter(isObj) : [];
    const writeMkt = (list, o) => {
      const next = rawList("news.categories");
      let i = next.findIndex((c) => isObj(c) && String(c.id) === "markets");
      if (i < 0) { next.push({ id: "markets", label: "Markets", on: true, feeds: [] }); i = next.length - 1; }
      // keep each feed's region (India / US / Global chips) when it stays in the list
      const old = Array.isArray(next[i].feeds) ? next[i].feeds : [];
      next[i].feeds = list.map((f) => { const was = old.find((g) => isObj(g) && sameUrl(g.url, f.url)); return was && was.region ? { ...f, region: was.region } : f; });
      save("news.categories", next, o);
    };
    const setMktOn = (v) => {
      const next = rawList("news.categories");
      let i = next.findIndex((c) => isObj(c) && String(c.id) === "markets");
      if (i < 0) { next.push({ id: "markets", label: "Markets", on: v, feeds: [] }); i = next.length - 1; }
      next[i] = { ...next[i], on: v };
      save("news.categories", next, false);
    };
    const mktOn = toggle(!mc || mc.on !== false, "mkt-news", setMktOn);
    p.append(group("Market news", [row({ label: "Show market news", hint: "Headlines under your watchlist.", control: mktOn }), feedEditor({ fk: "mkt-feed", label: "Market news", feeds, write: writeMkt, opts })],
      { meta: String(feeds.length), note: "Shown under your watchlist. Feeds must be https." }));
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
    fix(o.news, "localFeeds", (v) => {
      if (!isObj(v)) return undefined;
      const out = {};
      for (const [cc, list] of Object.entries(v)) {
        if (!own(COUNTRIES, cc)) continue;
        const c = cleanCats([{ id: "x", feeds: list }]);
        if (c && c[0]) out[cc] = c[0].feeds;
      }
      return out;
    });
    fix(o.news, "perCategory", (v) => (Number.isInteger(v) && v >= 1 && v <= 50 ? v : undefined));
    fix(o.news, "tab", (v) => (typeof v === "string" ? v.slice(0, 32) : undefined));
    fix(o.profile, "loadout", (v) => (v === "" || v === "custom" || own(LOADOUTS, v) ? v : undefined));
    fix(o.profile, "custom", (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, b]) => typeof b === "boolean" && /^[a-z]{2,20}$/.test(k))) : undefined));
    fix(o.search, "ai", (v) => (v === "off" || own(AIS, v) ? v : undefined));
    fix(o.search, "history", () => undefined);   // turning history on needs a fresh permission click
    fix(o.focus, "work", (v) => (Number.isInteger(v) && v >= 1 && v <= 240 ? v : undefined));
    fix(o.focus, "rest", (v) => (Number.isInteger(v) && v >= 1 && v <= 60 ? v : undefined));
    fix(o.focus, "block", () => undefined);   // re-enabling the blocker needs a fresh permission click
    fix(o.focus, "blockMode", oneOf(["focus", "always"]));
    fix(o.focus, "sites", (v) => (Array.isArray(v) ? [...new Set(v.map((x) => NT.toDomain && NT.toDomain(x)).filter(Boolean))].slice(0, LIMIT.block) : undefined));
    fix(o.pinterest, "boards", (v) => (Array.isArray(v) ? v.map((b) => isObj(b) && NT.pinFeed && NT.pinFeed(b.url)).filter(Boolean).slice(0, LIMIT.boards).map((f) => ({ name: clean(f.name), url: f.page })) : undefined));
    fix(o.stocks, "symbols", (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && NT.SYMBOL && NT.SYMBOL.test(x)))].slice(0, LIMIT.symbols) : undefined));
    fix(o.stocks, "names", (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, n]) => NT.SYMBOL && NT.SYMBOL.test(k) && typeof n === "string").slice(0, LIMIT.symbols * 2).map(([k, n]) => [k, clean(n, 40)])) : undefined));
    return o;
  }

  /* Hosts in the current settings that Foyer has no access to yet (e.g. after an import). */
  async function missingAccess() {
    if (!NT.isExt || !chrome.permissions || !chrome.permissions.contains) return [];
    const s = NT.all();
    const urls = [...(s.projects || []), ...(s.services || [])].map((x) => x && x.url);
    ((s.news && s.news.categories) || []).forEach((c) => (c.feeds || []).forEach((f) => { if (f && f.type === "rss") urls.push(f.url); }));
    Object.values((s.news && isObj(s.news.localFeeds) && s.news.localFeeds) || {}).forEach((l) => (Array.isArray(l) ? l : []).forEach((f) => { if (f && f.url) urls.push(f.url); }));
    const out = [], seen = new Set();
    for (const u of urls) {
      const pat = NT.originPattern(u);
      if (!pat || seen.has(pat) || !httpsUrl(u)) continue;
      seen.add(pat);
      try { if (!(await chrome.permissions.contains({ origins: [pat] }))) out.push(u); } catch { /* ignore */ }
    }
    return out;
  }

  /* Hosts a settings object would have Foyer contact for feeds. */
  function feedHosts(s) {
    const out = new Set();
    const add = (f) => { const h = f && f.url && NT.hostOf(f.url); if (h) out.add(h); };
    const news = isObj(s.news) ? s.news : {};
    (Array.isArray(news.categories) ? news.categories : []).forEach((c) => isObj(c) && (Array.isArray(c.feeds) ? c.feeds : []).forEach(add));
    Object.values(isObj(news.localFeeds) ? news.localFeeds : {}).forEach((l) => (Array.isArray(l) ? l : []).forEach(add));
    return out;
  }
  /* What an import would change that makes Foyer contact new places or switches where searches go. */
  function importLines(c) {
    const cur = NT.all(), lines = [];
    const eng = isObj(c.search) ? c.search : {};
    if (own(eng, "engine") && eng.engine !== NT.get("search.engine")) lines.push(`Search engine: ${eng.engine === "custom" ? "custom" : (ENGINES[eng.engine] || {}).name || eng.engine}.`);
    if (eng.custom && eng.custom !== NT.get("search.custom")) lines.push(`Custom search address: ${NT.hostOf(eng.custom.split("%s").join("q")) || "set"}. Your searches go there.`);
    const n = (k) => (Array.isArray(c[k]) ? c[k].length : 0);
    const was = (k) => (Array.isArray(cur[k]) ? cur[k].length : 0);
    for (const [k, one, many] of [["projects", "project", "projects"], ["services", "service", "services"], ["ports", "local port", "local ports"]]) {
      if (own(c, k) && n(k) && JSON.stringify(c[k]) !== JSON.stringify(cur[k])) lines.push(`${plural(n(k), one, many)} (now ${was(k)}). Foyer checks these automatically.`);
    }
    const before = feedHosts(cur), fresh = [...feedHosts(c)].filter((x) => !before.has(x));
    if (fresh.length) lines.push(`New news feed sites: ${fresh.slice(0, 8).join(", ")}${fresh.length > 8 ? ` and ${fresh.length - 8} more` : ""}.`);
    const boards = isObj(c.pinterest) && Array.isArray(c.pinterest.boards) ? c.pinterest.boards.length : 0;
    if (boards && JSON.stringify(c.pinterest.boards) !== JSON.stringify((cur.pinterest || {}).boards)) lines.push(`${plural(boards, "Pinterest board", "Pinterest boards")}.`);
    return lines;
  }

  /* Read and vet a file. Nothing is changed until applyImport(). */
  async function readImport(f) {
    if (f.size > IMPORT_MAX) return { text: "That file is larger than 256 KB, so it wasn't imported.", tone: "bad" };
    let data;
    try { data = JSON.parse(await f.text()); } catch { return { text: "That file isn't valid JSON.", tone: "bad" }; }
    if (!isObj(data) || Object.getPrototypeOf(data) !== Object.prototype) return { text: "That file doesn't contain settings.", tone: "bad" };
    const known = NT.defaults();
    if (!Object.keys(data).some((k) => own(known, k))) return { text: "That file doesn't look like Foyer settings.", tone: "bad" };
    const vetted = cleanImport(data);
    return { data: vetted, lines: importLines(vetted) };
  }
  async function applyImport(data) {
    writing++;
    try { NT.replaceSettings(data); } finally { writing--; }
    // history and the blocker come back off (the import drops both): drop the grant and the live blocker too
    await stopBlocker(false);
    await revokeAccess({ history: true, origins: false });
    applyTheme(NT.get("appearance.theme"), NT.get("appearance.motion"));
    state.pendingCustom = state.pendingCity = false;
    state.expanded.clear();
    state.needAccess = await missingAccess();
    return { text: "Settings imported." };
  }

  /* The blocker lives in chrome.storage.local ("block", "focus"); background.js reads only those keys and
     lifts its rules when they go. Clearing them here works even when the Focus panel never started. */
  async function stopBlocker(timerToo) {
    if (!NT.isExt || !chrome.storage || !chrome.storage.local) return;
    try { await chrome.storage.local.remove(timerToo ? ["block", "focus"] : ["block"]); } catch (e) { console.warn("blocker", e); }
  }
  /* Give back optional permissions: history, and every host the user granted beyond the install list. */
  async function revokeAccess({ history = true, origins = true } = {}) {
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
      catch { for (const o of os) { try { await chrome.permissions.remove({ origins: [o] }); } catch { /* required host */ } } if (drop.permissions) { try { await chrome.permissions.remove({ permissions: drop.permissions }); } catch { /* ignore */ } } }
    } catch (e) { console.warn("permissions", e); }
  }

  async function wipeEverything() {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith("nt.")).forEach((k) => NT.store.del(k.slice(3)));
    } catch (e) { console.warn("reset", e); }
    await stopBlocker(true);
    await revokeAccess();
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
      try {
        r = await readImport(f);
        // anything that sends searches elsewhere or makes Foyer contact new places waits for a yes
        if (r.data && r.lines.length) { state.pending = r; if (isOpen) { renderPanel({ focus: "import-apply" }); announce("Review the import before it is applied."); } return; }
        if (r.data) r = await applyImport(r.data);
      } catch (e) { console.error("import", e); r = { text: "Couldn't read that file.", tone: "bad" }; }
      if (!isOpen) return;
      if (r.tone === "bad") { say(msg, r.text, "bad"); return; }
      state.flash = r;
      renderPanel({ clear: "all", focus: "import" });
      announce(r.text);
    });

    const exp = actionBtn("Export", "export", () => { exportSettings(); say(msg, "Exported foyer-settings.json."); });
    const imp = actionBtn("Import…", "import", () => file.click());
    const btns = h("div", "st-btns");
    btns.append(exp, imp);
    const backup = row({ label: "Backup", hint: "Your settings as a JSON file.", control: btns, assoc: false });
    const tour = row({ label: "Setup tour", hint: "Walk through Foyer again.", control: actionBtn("Take the tour", "tour", () => NT.tour && NT.tour.open()), assoc: false });

    let review = null;
    if (state.pending) {
      const pend = state.pending;
      const yes = actionBtn("Apply import", "import-apply", async () => {
        say(msg, "Importing…");
        let r;
        try { r = await applyImport(pend.data); } catch (e) { console.error("import", e); r = { text: "Couldn't apply that file.", tone: "bad" }; }
        state.pending = null;
        if (!isOpen) return;
        state.flash = r;
        renderPanel({ clear: "all", focus: "import" });
        announce(r.text);
      }, "btn");
      const no = actionBtn("Cancel", "import-cancel", () => { state.pending = null; renderPanel({ focus: "import" }); announce("Import cancelled."); });
      const bb = h("div", "st-btns");
      bb.append(yes, no);
      review = group("Review import", [...pend.lines.map((t) => h("p", "st-note", t)), row({ label: "Apply this file?", hint: "Anything else in the file is applied too.", control: bb, assoc: false })]);
    }

    let access = null;
    if (state.needAccess.length) {
      const n = state.needAccess.length;
      const allow = actionBtn("Allow", "allow", async () => {
        const ok = await NT.ensureOrigins(state.needAccess);
        if (ok) state.needAccess = [];
        state.flash = ok ? { text: "Access granted." } : { text: "Access wasn't granted. Those sites won't load until you allow them.", tone: "bad" };
        renderPanel({ focus: ["allow", "import"] });
      }, "btn");
      access = row({ label: `${plural(n, "site needs", "sites need")} access`, hint: "New sites from the import. Browser asks once.", control: allow, assoc: false });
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
    const on2 = (k) => NT.get("sections." + k) === true;
    const cc = NT.country ? NT.country() : "";
    const boards = rawList("pinterest.boards").filter(isObj).length;
    const sends = dl([
      ["Weather", NT.get("weather.provider") === "accuweather" ? "AccuWeather with your key (Open-Meteo as fallback)." : "Open-Meteo, for the forecast."],
      ["Air quality", NT.get("weather.aqiSource") === "waqi" ? "WAQI with your token, for the nearest station." : "Open-Meteo (CAMS model)."],
      ["Place name", "BigDataCloud, with rounded coordinates. With no location given, it works out roughly where you are from your IP address."],
      ["Suggestions", suggest + "."],
      ["History", NT.get("search.history") ? "Read on this device only. Never sent." : "Not read."],
      ["News", "Each feed's own site."],
      ["Local news", on("news") && cc && NT.get("news.local") !== false ? "Google News, for your country." : "Not used."],
      ["Markets", on("stocks") ? "Yahoo Finance: prices every 15 s while the panel is on screen, and the company names you type in search. Market news comes from the feed sites you list." : "Not used."],
      ["Ask AI", NT.get("search.ai") === "off" ? "Off." : "Opens the AI site you chose, with your question. Foyer sends nothing."],
      ["Pinterest", on("pinterest") && boards ? `Pinterest, for your ${plural(boards, "board", "boards")}.` : "Not used."],
      ["Status", "Your status pages and your projects."],
      ["GitHub", user && on2("github") ? `GitHub's public API, for ${user}.` : user ? `GitHub's public API, for ${user}, when the panel is on.` : "Not used."],
      ["Localhost", "Your own machine only."],
      ["Welcome page", "Opens foyer.kv404.dev/welcome once, when Foyer is first installed."],
    ]);
    const privacy = h("p", "st-lead", "No accounts, no tracking. Stored in this browser.");

    let version = "Foyer";
    try { if (NT.isExt) version += " " + chrome.runtime.getManifest().version; } catch { /* ignore */ }

    p.append(
      ...(review ? [review] : []),
      group("Backup", [backup, access, tour]),
      msg,
      group("Privacy", [privacy,
        more("What is sent where", [sends, h("p", "st-note", "Nothing else is contacted. Removing a site stops its requests.")]),
      ]),
      more("Reset", [group(null, [
        row({ label: "Clear cached data", hint: "Forgets stored weather, news, status. Page reloads.", control: clear, assoc: false }),
        row({ label: "Reset everything", hint: "Restores all defaults. Can't be undone.", control: reset, assoc: false }),
      ])]),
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
    ht.append(title);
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
      b.append(h("span", null, sec.tab));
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

  /* inside a closed fold (its summary still counts as visible) */
  const folded = (el) => !!el.closest("details:not([open]) > :not(summary)");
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
    const intro = h("header", "st-intro" + (sec.desc ? "" : " st-intro-bare"));
    // the tab already names the panel: the heading is for screen readers and is the focus fallback
    const title = h("h3", "st-h sr-only", sec.title);
    title.tabIndex = -1;
    intro.append(title);
    if (sec.desc) intro.append(h("p", "st-desc", sec.desc));
    panel.append(intro);
    try { sec.render(panel, opts); }
    catch (e) { console.error("settings", e); panel.append(h("p", "st-note", "This section couldn't be shown.")); }
    body.replaceChildren(panel);

    drafts.forEach((v, k) => { const el = findFk(k); if (el && "value" in el) el.value = v; });
    body.scrollTop = opts.enter ? 0 : top;
    if (opts.enter) drawer.removeAttribute("data-scrolled");

    if (keys.length || inBody) {
      const usable = (el) => el && !el.disabled && !folded(el) && el.getClientRects().length > 0;
      const target = keys.map(findFk).find(usable) || title;
      target.focus({ preventScroll: true });
      if (target !== title && target.scrollIntoView) target.scrollIntoView({ block: "nearest" });
    }
  }

  function focusables() {
    return [...drawer.querySelectorAll('button, input, select, textarea, summary, a[href], [tabindex]:not([tabindex="-1"])')].filter((el) =>
      !el.disabled && el.tabIndex >= 0 && !el.closest("[hidden]") && !folded(el) && el.getClientRects().length > 0 &&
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
    state.pending = null;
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
  /* Custom loadout: changing any panel by hand (here, on the Home tab or in the tour) is kept as
     your own mix in profile.custom, and Quick setup moves to "Custom" unless it still matches a preset. */
  let loadingPreset = 0, loSeg = null;
  const matches = (sec, L) => !!L && Object.keys(sec).every((k) => (sec[k] === true) === L.on.includes(k));
  NT.on("settings", ({ path }) => {
    if (loadingPreset || !(path === "sections" || path.startsWith("sections."))) return;
    const sec = NT.get("sections") || {};
    const lo = NT.get("profile.loadout");
    if (lo !== "custom" && matches(sec, LOADOUTS[lo])) return; // still exactly the preset
    writing++;
    try {
      NT.set("profile.custom", sec);
      if (lo !== "custom") NT.set("profile.loadout", "custom");
    } finally { writing--; }
    if (loSeg) loSeg.set("custom");
  });

  /* Focus panel turned off (here, in the tour or a loadout): the blocker must stop too, since
     only the panel's own code mirrors it to chrome.storage.local for background.js */
  NT.on("settings", ({ path }) => {
    if (!NT.touches(path, "sections") && !NT.touches(path, "sections.focus")) return;
    if (NT.get("sections.focus") !== false) return;
    if (NT.get("focus.block")) { writing++; try { NT.set("focus.block", false); } finally { writing--; } }
    stopBlocker(true);
  });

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

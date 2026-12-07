/* Foyer core — shared helpers every module uses. Loaded after defaults.js.
   Rules for all modules:
   - Never put remote text into innerHTML. Use NT.el(...) / textContent.
   - Every remote URL that becomes an href goes through NT.safeUrl().
   - Network goes through NT.fetchJSON / NT.fetchText (timeouts + size caps). */
(() => {
  "use strict";
  const NT = (window.NT = window.NT || {});
  const PREFIX = "nt.";

  /* ───────── storage (extension-origin localStorage; web pages cannot read it) ───────── */
  NT.store = {
    get(k, fallback = null) {
      try { const v = localStorage.getItem(PREFIX + k); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { console.warn("store", k, e); } },
    del(k) { try { localStorage.removeItem(PREFIX + k); } catch {} },
    /* drop cached entries "c.<prefix>*" except "c.<keep>" (stale keys left by changed inputs) */
    prune(prefix, keep) {
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX + "c." + prefix) && k !== PREFIX + "c." + keep).forEach((k) => localStorage.removeItem(k));
    },
    /* remove every cached response (keys "nt.c.*") */
    clearCache() {
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX + "c.")).forEach((k) => localStorage.removeItem(k));
    },
  };

  /* ───────── events ───────── */
  const subs = {};
  NT.on = (evt, fn) => { (subs[evt] = subs[evt] || []).push(fn); return () => { subs[evt] = subs[evt].filter((f) => f !== fn); }; };
  NT.emit = (evt, data) => (subs[evt] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(evt, e); } });

  /* ───────── settings ───────── */
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  /* Merge saved over defaults. Only keys that exist in defaults survive, and types must match
     (so a tampered or old settings blob cannot inject unexpected shapes). */
  function merge(base, over) {
    if (!isObj(over)) return base;
    for (const k of Object.keys(base)) {
      if (!(k in over)) continue;
      const b = base[k], o = over[k];
      if (isObj(b)) base[k] = merge(b, o);
      else if (Array.isArray(b)) { if (Array.isArray(o)) base[k] = o; }
      else if (b === null) { if (o === null || isObj(o)) base[k] = o; } // nullable slots hold an object or nothing
      else if (typeof b === typeof o) base[k] = o;
    }
    return base;
  }
  let settings = merge(clone(NT_DEFAULTS), NT.store.get("settings"));

  NT.defaults = () => clone(NT_DEFAULTS);
  NT.all = () => clone(settings);
  /* NT.get("weather.units") — returns a copy for objects/arrays so callers can't mutate state. */
  NT.get = (path) => {
    const v = path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), settings);
    return v && typeof v === "object" ? clone(v) : v;
  };
  /* NT.set("weather.units", "imperial") — saves and emits "settings" with { path, value }. */
  const BAD_KEYS = new Set(["__proto__", "prototype", "constructor"]);
  NT.set = (path, value) => {
    const keys = String(path).split(".");
    if (keys.some((k) => !k || BAD_KEYS.has(k))) { console.warn("settings: refused path", path); return; } // no prototype pollution
    let o = settings;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!isObj(o[keys[i]])) o[keys[i]] = {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = value && typeof value === "object" ? clone(value) : value;
    NT.store.set("settings", settings);
    NT.emit("settings", { path, value });
  };
  /* Replace everything (import / reset). Validated through merge(). */
  NT.replaceSettings = (obj) => {
    settings = merge(clone(NT_DEFAULTS), obj);
    NT.store.set("settings", settings);
    NT.emit("settings", { path: "*", value: null });
  };
  /* Does a settings change at `changedPath` affect `prefix`? */
  NT.touches = (changedPath, prefix) => changedPath === "*" || changedPath === prefix || changedPath.startsWith(prefix + ".") || prefix.startsWith(changedPath + ".");

  /* ───────── shared data for the brief ───────── */
  NT.state = {};
  /* Modules call NT.report("weather", {...}) when they have fresh data. */
  NT.report = (key, data) => { NT.state[key] = data; NT.emit("data", key); };

  /* ───────── DOM ───────── */
  NT.$ = (id) => document.getElementById(id);
  NT.el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  };
  /* NT.svg("0 0 24 24", [["path", { d: "M..." }], ["circle", { cx: 12, cy: 12, r: 4 }]], "cls") */
  const SVGNS = "http://www.w3.org/2000/svg";
  NT.svg = (viewBox, parts, cls) => {
    const s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", viewBox);
    s.setAttribute("aria-hidden", "true");
    if (cls) s.setAttribute("class", cls);
    for (const [tag, attrs] of parts) {
      const n = document.createElementNS(SVGNS, tag);
      for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
      s.append(n);
    }
    return s;
  };
  /* An <a> with a vetted href. Returns a <span> if the URL is unsafe. */
  NT.link = (href, cls, text) => {
    const safe = NT.safeUrl(href);
    const a = NT.el(safe ? "a" : "span", cls, text);
    if (safe) { a.href = safe; a.rel = "noreferrer noopener"; }
    return a;
  };
  NT.skeleton = (box, n = 5) => {
    box.replaceChildren();
    for (let i = 0; i < n; i++) {
      const s = NT.el("div", "sk");
      const a = NT.el("div", "shimmer"); a.style.width = 55 + ((i * 37) % 40) + "%";
      const b = NT.el("div", "shimmer"); b.style.width = "28%"; b.style.height = "9px";
      s.append(a, b); box.append(s);
    }
  };
  NT.empty = (box, text) => box.replaceChildren(NT.el("div", "empty", text));

  /* ───────── formatting ───────── */
  NT.pad = (n) => String(n).padStart(2, "0");
  NT.ago = (ms) => {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (!isFinite(s)) return "";
    if (s < 60) return "now";
    if (s < 3600) return Math.floor(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    return Math.floor(s / 86400) + "d";
  };
  NT.fmtTime = (d) => {
    if (!(d instanceof Date)) d = new Date(d);
    if (!NT.get("appearance.hour12")) return `${NT.pad(d.getHours())}:${NT.pad(d.getMinutes())}`;
    return `${d.getHours() % 12 || 12}:${NT.pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;
  };
  NT.hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };

  /* ───────── URL safety ───────── */
  /* Returns a normalized http(s) URL string, or null. Blocks javascript:, data:, file:, chrome:, credentials in URL. */
  NT.safeUrl = (u) => {
    if (typeof u !== "string" || u.length > 2048) return null;
    try {
      const url = new URL(u.trim());
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      if (url.username || url.password) return null;
      return url.href;
    } catch { return null; }
  };
  NT.isLocal = (u) => { try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(u).hostname); } catch { return false; } };

  // Loopback, LAN, link-local and .local hosts: a public host must not redirect us onto these.
  NT.isPrivateHost = (u) => {
    try {
      const h = new URL(u).hostname.toLowerCase();
      return NT.isLocal(u) || h === "[::1]" || h.endsWith(".local") || h.endsWith(".localhost") ||
        /^(10|127)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\[(fe80|fc|fd)/i.test(h);
    } catch { return false; }
  };
  NT.calm = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ───────── network ───────── */
  NT.force = false; // true during a manual refresh: bypass caches
  /* Read a body as UTF-8, aborting as soon as it passes maxBytes (a missing or lying
     Content-Length can't make us buffer an unbounded response). */
  async function readCapped(r, maxBytes) {
    if (!r.body || typeof r.body.getReader !== "function") {
      const t = await r.text();
      if (t.length > maxBytes) throw new Error("response too large");
      return t;
    }
    const reader = r.body.getReader();
    const chunks = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > maxBytes) { reader.cancel().catch(() => {}); throw new Error("response too large"); }
      chunks.push(value);
    }
    const buf = new Uint8Array(n);
    let at = 0;
    for (const c of chunks) { buf.set(c, at); at += c.byteLength; }
    return new TextDecoder("utf-8").decode(buf);
  }
  NT.fetchText = async (url, { timeout = 9000, maxBytes = 3_000_000, accept, method = "GET" } = {}) => {
    const safe = NT.safeUrl(url);
    if (!safe) throw new Error("blocked url");
    const signal = AbortSignal.timeout(timeout); // covers headers and the whole body
    const init = {
      method,
      signal,
      cache: "no-store",
      credentials: "omit",          // never send cookies to third parties
      referrerPolicy: "no-referrer",
      headers: accept ? { Accept: accept } : undefined,
    };
    const r = await fetch(safe, init);
    const where = safe.split(/[?#]/)[0]; // errors never carry query strings (coordinates, search words)
    // A remote host must not bounce us onto this machine: we hold host access to localhost,
    // so a redirect there would let a feed read local dev servers.
    if (r.redirected && !NT.isPrivateHost(safe) && NT.isPrivateHost(r.url)) { if (r.body) r.body.cancel().catch(() => {}); throw new Error("blocked redirect " + where); }
    if (!r.ok) { if (r.body) r.body.cancel().catch(() => {}); throw new Error(`${r.status} ${where}`); }
    const len = Number(r.headers.get("content-length") || 0);
    if (len > maxBytes) { if (r.body) r.body.cancel().catch(() => {}); throw new Error("response too large"); }
    return readCapped(r, maxBytes);
  };
  NT.fetchJSON = async (url, opts = {}) => JSON.parse(await NT.fetchText(url, { accept: "application/json", ...opts }));

  /* Show cached data at once, refresh in the background when stale.
     render(value) is called with cached data, then fresh data; render(null) if nothing at all. */
  NT.cached = async (key, ttlMs, load, render) => {
    const c = NT.store.get("c." + key);
    if (c) try { render(c.v, true); } catch (e) { console.error(key, e); }
    if (c && !NT.force && Date.now() - c.t < ttlMs) return c.v;
    try {
      const v = await load();
      NT.store.set("c." + key, { t: Date.now(), v });
      render(v, false);
      return v;
    } catch (e) {
      console.warn(key, e.message || e);
      if (!c) render(null, false);
      return c ? c.v : null;
    }
  };

  /* ───────── extension APIs ───────── */
  NT.isExt = typeof chrome !== "undefined" && !!(chrome.runtime && chrome.runtime.id);
  NT.originPattern = (u) => { try { const x = new URL(u); return `${x.protocol}//${x.hostname}/*`; } catch { return null; } };
  /* Ask for host access to user-added URLs (optional_host_permissions).
     MUST be called directly inside a click/submit handler, before any other await. Resolves true/false. */
  NT.ensureOrigins = async (urls) => {
    if (!NT.isExt || !chrome.permissions) return true;
    const origins = [...new Set(urls.map(NT.originPattern).filter(Boolean))];
    if (!origins.length) return false;
    try { return await chrome.permissions.request({ origins }); } catch (e) { console.warn(e); return false; }
  };
  /* Small grey favicon <img> via the browser's favicon cache, or null outside the extension. */
  NT.favicon = (pageUrl, size = 32) => {
    const safe = NT.safeUrl(pageUrl);
    if (!NT.isExt || !safe || NT.isLocal(safe)) return null;
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.src = `/_favicon/?pageUrl=${encodeURIComponent(safe)}&size=${size}`;
    return img;
  };

  /* ───────── shared state (chrome.storage.local) ─────────
     For state every tab and the background worker must agree on (the focus timer, the blocker).
     Outside the extension (the website demo) it falls back to localStorage "nt.s.*". */
  const useChrome = () => NT.isExt && chrome.storage && chrome.storage.local;
  NT.shared = {
    async get(k) {
      if (useChrome()) { try { return (await chrome.storage.local.get(k))[k]; } catch { return undefined; } }
      return NT.store.get("s." + k, undefined);
    },
    async set(k, v) {
      if (useChrome()) { try { await chrome.storage.local.set({ [k]: v }); } catch (e) { console.warn("shared", k, e); } return; }
      NT.store.set("s." + k, v);
      NT.emit("shared:" + k, v);
    },
    on(k, fn) {
      if (useChrome()) chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c[k]) fn(c[k].newValue); });
      else {
        NT.on("shared:" + k, fn);
        addEventListener("storage", (e) => { if (e.key === "nt.s." + k) { try { fn(JSON.parse(e.newValue)); } catch { fn(undefined); } } });
      }
    },
  };

  /* ───────── country ───────── */
  /* The saved country, or a guess from the time zone, then the browser language ("en-IN" → IN). */
  NT.guessCountry = () => {
    const C = typeof NT_COUNTRIES === "object" ? NT_COUNTRIES : {};
    let tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
    for (const [k, c] of Object.entries(C)) if ((c.tz || []).includes(tz)) return k;
    for (const l of navigator.languages || [navigator.language || ""]) {
      const r = (String(l).split("-")[1] || "").toUpperCase();
      if (r && Object.prototype.hasOwnProperty.call(C, r)) return r;
    }
    return "";
  };
  NT.country = () => {
    const c = NT.get("profile.country");
    return c && typeof NT_COUNTRIES === "object" && Object.prototype.hasOwnProperty.call(NT_COUNTRIES, c) ? c : "";
  };

  /* ───────── rubber pill ─────────
     The pill behind the chosen tab or chip. On a change it stretches over the old and new choice,
     lets go of the old side, and lands on the new one with a small squash. One motion for every
     switcher: news tabs, region chips, Pinterest boards, settings. `ink` is absolutely placed in
     its track; positions are the items' offsetLeft/offsetWidth. */
  NT.rubber = (ink, track) => {
    const DILATE = 190, HANDOFF = 150, LAND = 300, RELAX = 160, SQUASH = 3;
    const calm = NT.calm;
    const outQuart = (t) => 1 - Math.pow(1 - t, 4);
    const outCubic = (t) => 1 - Math.pow(1 - t, 3);
    const e = { l: 0, r: 0 }, anims = {};
    let handoff = 0, gen = 0, placed = false, target = null;
    ink.style.transition = "none";
    const paint = () => { ink.style.transform = `translateX(${e.l}px)`; ink.style.width = Math.max(0, e.r - e.l) + "px"; };
    const stop = (k) => { if (anims[k]) { cancelAnimationFrame(anims[k]); anims[k] = 0; } };
    const busy = () => !!(anims.l || anims.r || handoff);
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
    const halt = () => { clearTimeout(handoff); handoff = 0; gen++; stop("l"); stop("r"); };
    function land(b) {
      handoff = 0;
      const my = ++gen;
      const dir = Math.sign((b.l + b.r) / 2 - (e.l + e.r) / 2) || 1;
      const [lead, leadTo, trail, trailTo] = dir > 0 ? ["r", b.r, "l", b.l] : ["l", b.l, "r", b.r];
      tween(lead, leadTo, LAND, outCubic);
      tween(trail, trailTo + dir * SQUASH, LAND, outCubic, () => { if (gen === my) tween(trail, trailTo, RELAX, outCubic); });
    }
    function to(n, instant) {
      target = n || null;
      if (!n || !n.offsetWidth) { ink.hidden = !n; placed = false; halt(); return; } // not laid out yet: placed when it is
      ink.hidden = false;
      const b = { l: n.offsetLeft, r: n.offsetLeft + n.offsetWidth };
      if (instant || !placed || calm()) { halt(); e.l = b.l; e.r = b.r; paint(); placed = true; return; }
      if (!busy() && Math.abs(b.l - e.l) < 1 && Math.abs(b.r - e.r) < 1) return;
      halt();
      const my = gen;
      tween("l", Math.min(e.l, b.l), DILATE, outQuart);
      tween("r", Math.max(e.r, b.r), DILATE, outQuart);
      handoff = setTimeout(() => { if (gen === my) land(b); }, HANDOFF);
    }
    const fit = () => { if (!busy()) to(target, true); };
    if (track && window.ResizeObserver) {
      const ro = new ResizeObserver(() => { if (!track.isConnected) { ro.disconnect(); return; } fit(); });
      ro.observe(track);
    }
    return { to, fit, busy };
  };

  /* ───────── modules ───────── */
  /* NT.register("weather", { init(), refresh() }) — app.js calls init() when the section is on. */
  NT.modules = {};
  NT.register = (name, mod) => { NT.modules[name] = mod; };
})();

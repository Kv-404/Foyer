/* Everything leans on this file. Break it and it all goes to shit. Loaded after defaults.js.
   Rules, no jokes:
   - No remote text in innerHTML, ever. Use NT.el / textContent.
   - Every remote link goes through NT.safeUrl().
   - Network only through NT.fetchJSON / NT.fetchText (timeouts, size caps). */
(() => {
  "use strict";
  const NT = (window.NT = window.NT || {});
  const PREFIX = "nt.";

  /* STORAGE: extension localStorage, web pages can't read it */
  NT.store = {
    get(k, fallback = null) {
      try { const v = localStorage.getItem(PREFIX + k); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { console.warn("store", k, e); } },
    del(k) { try { localStorage.removeItem(PREFIX + k); } catch {} },
    /* drop cached "c.<prefix>*" except "c.<keep>" */
    prune(prefix, keep) {
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX + "c." + prefix) && k !== PREFIX + "c." + keep).forEach((k) => localStorage.removeItem(k));
    },
    /* drop every cached response */
    clearCache() {
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX + "c.")).forEach((k) => localStorage.removeItem(k));
    },
  };

  /* EVENTS: tiny homemade pub/sub */
  const nosyListeners = {};
  NT.on = (evt, fn) => { (nosyListeners[evt] = nosyListeners[evt] || []).push(fn); return () => { nosyListeners[evt] = nosyListeners[evt].filter((f) => f !== fn); }; };
  NT.emit = (evt, data) => (nosyListeners[evt] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(evt, e); } });

  /* SETTINGS */
  const photocopy = (o) => JSON.parse(JSON.stringify(o));
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  /* Saved over defaults. Unknown keys and wrong types get thrown out. Leave it alone. */
  function mergeButTrustNobody(base, over) {
    if (!isObj(over)) return base;
    for (const k of Object.keys(base)) {
      if (!(k in over)) continue;
      const b = base[k], o = over[k];
      if (isObj(b)) base[k] = mergeButTrustNobody(b, o);
      else if (Array.isArray(b)) { if (Array.isArray(o)) base[k] = o; }
      else if (b === null) { if (o === null || isObj(o)) base[k] = o; } // null in the defaults means "object or nothing"
      else if (typeof b === typeof o) base[k] = o;
    }
    return base;
  }
  /* Coming from 2.1? You keep your mode and accent. */
  function digUpSettings(saved) {
    const s = mergeButTrustNobody(photocopy(NT_DEFAULTS), saved), a = s.appearance;
    const was = isObj(saved) ? (isObj(saved.appearance) ? saved.appearance : {}) : null;
    if (was && window.NT_dragIntoTheFuture) Object.assign(a, window.NT_dragIntoTheFuture(was));
    if (was && typeof was.look !== "string" && typeof was.mode !== "string") {
      if (/^#[0-9a-f]{6}$/i.test(a.accent)) a.color = a.accent.toLowerCase();
      NT.fromOld = true;
    }
    s.sections.pinterest = a.bg === "pinterest";
    if (window.NT_MODES && !Object.hasOwn(window.NT_MODES, a.mode)) a.mode = "light";
    if (window.NT_BACKGROUNDS && !Object.hasOwn(window.NT_BACKGROUNDS, a.bg)) a.bg = "plain";
    if (!/^#[0-9a-f]{6}$/i.test(a.paint)) a.paint = "#cfe3ff";
    if (window.NT_COLORS && !Object.hasOwn(window.NT_COLORS, a.color) && !/^#[0-9a-f]{6}$/i.test(a.color)) a.color = "blue";
    if (window.NT_PHOTOS && a.photo !== "mine" && !Object.hasOwn(window.NT_PHOTOS, a.photo)) a.photo = "sunlight";
    return s;
  }
  let theHolySettings = digUpSettings(NT.store.get("settings"));
  /* Foyer used to have news. Bin the headlines it left behind. */
  if (NT.store.get("news.rev") != null) for (const k of Object.keys(localStorage)) if (/^nt\.(?:c\.)?news\./.test(k)) localStorage.removeItem(k);

  NT.defaults = () => photocopy(NT_DEFAULTS);
  NT.all = () => photocopy(theHolySettings);
  /* Returns a copy, so you can't fuck up everyone else's state. */
  NT.get = (path) => {
    const v = path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), theHolySettings);
    return v && typeof v === "object" ? photocopy(v) : v;
  };
  /* Saves and tells everyone: "settings" with { path, value }. */
  const NICE_TRY_HACKER = new Set(["__proto__", "prototype", "constructor"]);
  NT.set = (path, value) => {
    const keys = String(path).split(".");
    if (keys.some((k) => !k || NICE_TRY_HACKER.has(k))) { console.warn("settings: refused path", path); return; } // no prototype pollution in this house
    let o = theHolySettings;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!isObj(o[keys[i]])) o[keys[i]] = {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = value && typeof value === "object" ? photocopy(value) : value;
    NT.store.set("settings", theHolySettings);
    NT.emit("settings", { path, value });
  };
  /* Replace the lot (import, reset). Still checked, I trust nobody. */
  NT.replaceSettings = (obj) => {
    theHolySettings = digUpSettings(obj);
    NT.store.set("settings", theHolySettings);
    NT.emit("settings", { path: "*", value: null });
  };
  /* Another tab saved settings: take them, or this tab overwrites them with old ones. Happened once. */
  const shitWeSleptThrough = new Set();
  function otherTabDidSomeShit() {
    if (document.hidden || !shitWeSleptThrough.size) return;
    const keys = [...shitWeSleptThrough];
    shitWeSleptThrough.clear();
    keys.forEach((k) => NT.emit("settings", { path: k, value: null }));
  }
  addEventListener("storage", (e) => {
    if (e.key !== PREFIX + "settings" || !e.newValue) return;
    let next;
    try { next = digUpSettings(JSON.parse(e.newValue)); } catch { return; }
    for (const k of Object.keys(next)) if (JSON.stringify(next[k]) !== JSON.stringify(theHolySettings[k])) shitWeSleptThrough.add(k);
    theHolySettings = next;
    otherTabDidSomeShit();
  });
  document.addEventListener("visibilitychange", otherTabDidSomeShit);
  /* Does a change at `changedPath` affect `prefix`? Tiny and load-bearing. */
  NT.touches = (changedPath, prefix) => changedPath === "*" || changedPath === prefix || changedPath.startsWith(prefix + ".") || prefix.startsWith(changedPath + ".");

  /* REPORTS */
  NT.state = {};
  /* A module says NT.report("weather", {...}) when it has something new. */
  NT.report = (key, data) => { NT.state[key] = data; NT.emit("data", key); };

  /* DOM: could've used React, chose pain */
  NT.$ = (id) => document.getElementById(id);
  NT.el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  };
  /* NT.svg("0 0 24 24", [["path", { d: "M..." }]], "class") */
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
  /* A checked link. Dodgy URL? You get a <span>. */
  NT.link = (href, cls, text) => {
    const safe = NT.safeUrl(href);
    const a = NT.el(safe ? "a" : "span", cls, text);
    if (safe) { a.href = safe; a.rel = "noreferrer noopener"; }
    return a;
  };

  /* FORMATTING */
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

  /* URL SAFETY: no jokes in this bit */
  /* Clean http(s) URL or null. Blocks javascript:, data:, file:, chrome: and passwords in URLs.
     Don't "simplify" it. */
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

  // localhost and LAN addresses: public sites must never redirect us here
  NT.isPrivateHost = (u) => {
    try {
      const h = new URL(u).hostname.toLowerCase();
      return NT.isLocal(u) || h === "[::1]" || h.endsWith(".local") || h.endsWith(".localhost") ||
        /^(10|127)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\[(fe80|fc|fd)/i.test(h);
    } catch { return false; }
  };
  NT.calm = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Read this one. Our CSP enforces Trusted Types, and DOMParser counts as a sink, so all parsing goes
     through this single policy. It's safe only because parsed documents are inert and we read textContent.
     Use it for anything else and you've made a security hole. */
  let inert = null;
  try {
    if (window.trustedTypes && trustedTypes.createPolicy) inert = trustedTypes.createPolicy("foyer-inert", { createHTML: (s) => s });
  } catch (e) { console.error("Trusted Types policy 'foyer-inert' unavailable", e); }
  NT.parseInert = (s, type) => new DOMParser().parseFromString(inert ? inert.createHTML(s) : s, type);

  /* NETWORK */
  NT.force = false; // true during a manual refresh, skips caches
  /* Read a body, bail once it's too big. Servers lie about Content-Length. */
  async function readButNotTooMuch(r, maxBytes) {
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
    const signal = AbortSignal.timeout(timeout); // covers headers and body
    const init = {
      method,
      signal,
      cache: "no-store",
      credentials: "omit",          // no cookies to third parties, ever
      referrerPolicy: "no-referrer",
      headers: accept ? { Accept: accept } : undefined,
    };
    const r = await fetch(safe, init);
    const where = safe.split(/[?#]/)[0]; // no query strings in errors, your location and searches are in there
    // We have access to localhost, so a remote site redirecting there
    // could read your dev servers. Absolutely the fuck not.
    if (r.redirected && !NT.isPrivateHost(safe) && NT.isPrivateHost(r.url)) { if (r.body) r.body.cancel().catch(() => {}); throw new Error("blocked redirect " + where); }
    if (!r.ok) { if (r.body) r.body.cancel().catch(() => {}); throw new Error(`${r.status} ${where}`); }
    const len = Number(r.headers.get("content-length") || 0);
    if (len > maxBytes) { if (r.body) r.body.cancel().catch(() => {}); throw new Error("response too large"); }
    return readButNotTooMuch(r, maxBytes);
  };
  NT.fetchJSON = async (url, opts = {}) => JSON.parse(await NT.fetchText(url, { accept: "application/json", ...opts }));

  /* Show the cached copy now, refresh behind it. This is why the page feels fast. */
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

  /* EXTENSION APIS */
  NT.isExt = typeof chrome !== "undefined" && !!(chrome.runtime && chrome.runtime.id);
  NT.originPattern = (u) => { try { const x = new URL(u); return `${x.protocol}//${x.hostname}/*`; } catch { return null; } };
  /* Ask for access to a site you added. Call it first thing in a click handler, before any await,
     or the browser silently ignores you. */
  NT.ensureOrigins = async (urls) => {
    if (!NT.isExt || !chrome.permissions) return true;
    const origins = [...new Set(urls.map(NT.originPattern).filter(Boolean))];
    if (!origins.length) return false;
    try { return await chrome.permissions.request({ origins }); } catch (e) { console.warn(e); return false; }
  };
  /* Small favicon from the browser's cache, or null outside the extension. */
  NT.favicon = (pageUrl, size = 32) => {
    const safe = NT.safeUrl(pageUrl);
    if (!NT.isExt || !safe || NT.isLocal(safe)) return null;
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.src = `/_favicon/?pageUrl=${encodeURIComponent(safe)}&size=${size}`;
    return img;
  };

  /* Is it a real icon or the browser's grey globe? Globes look like shit, we use a letter instead. */
  const uglyGreyGlobes = new Map(); // size → what the globe looks like. Yes, I fingerprint a globe.
  const squintAtIcon = (img) => {
    const c = document.createElement("canvas");
    c.width = c.height = 16;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, 16, 16);
    return g.getImageData(0, 0, 16, 16).data.join();
  };
  /* Marks pure white or black icons, so page.css can flip the ones that'd vanish. */
  function blackOrWhiteOrWhatever(img, d) {
    let n = 0, sum = 0, flat = true;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const r = +d[i], g = +d[i + 1], b = +d[i + 2];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 24) flat = false;
      n++; sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    if (n && n < 240 && flat) { const l = sum / n; if (l > 215) img.dataset.tone = "light"; else if (l < 50) img.dataset.tone = "dark"; }
  }
  NT.ownIcon = async (img, size = 32) => {
    if (img.naturalWidth <= 1) return false;
    try {
      if (!uglyGreyGlobes.has(size)) uglyGreyGlobes.set(size, (async () => { const n = NT.favicon("https://no-such-site.invalid/", size); await n.decode(); return squintAtIcon(n); })());
      const own = squintAtIcon(img);
      blackOrWhiteOrWhatever(img, own.split(","));
      return own !== (await uglyGreyGlobes.get(size));
    } catch { return true; }
  };

  /* Known brand colours, for the letter tiles. */
  const COLOURS_I_EYEBALLED = { "youtube.com": "#e8112d", "google.com": "#3b78e7", "chatgpt.com": "#0e8f6e", "claude.ai": "#c15f3c", "reddit.com": "#e8480c", "whatsapp.com": "#149c4b", "linkedin.com": "#0a66c2", "amazon.com": "#c77700", "netflix.com": "#d5101c", "instagram.com": "#cf2f7b", "figma.com": "#8a4bdb", "pinterest.com": "#d5101c", "spotify.com": "#15883e", "brave.com": "#e2470f", "duckduckgo.com": "#d2502b", "bing.com": "#0c7a8c", "kagi.com": "#b38600", "startpage.com": "#5561c9", "perplexity.ai": "#177f8a", "microsoft.com": "#2f6fdb", "facebook.com": "#1b6fe0", "discord.com": "#5865d8", "twitch.tv": "#8145d6" };
  NT.brand = (url) => { const h = NT.hostOf(url) || "", k = Object.keys(COLOURS_I_EYEBALLED).find((d) => h === d || h.endsWith("." + d)); return k ? COLOURS_I_EYEBALLED[k] : ""; };
  /* First icon size the browser actually has. Resolves to an <img> or null. */
  NT.siteIcon = async (url, sizes) => {
    for (const size of sizes) {
      const img = NT.favicon(url, size);
      if (!img) return null;
      try { await img.decode(); } catch { continue; }
      if (await NT.ownIcon(img, size)) { img.dataset.size = size; return img; }
    }
    return null;
  };

  /* SHARED STATE: things every tab and the worker agree on (timer, blocker, tasks). localStorage in the web demo. */
  const areWeInTheExtension = () => NT.isExt && chrome.storage && chrome.storage.local;
  NT.shared = {
    async get(k) {
      if (areWeInTheExtension()) { try { return (await chrome.storage.local.get(k))[k]; } catch { return undefined; } }
      return NT.store.get("s." + k, undefined);
    },
    async set(k, v) {
      if (areWeInTheExtension()) { try { await chrome.storage.local.set({ [k]: v }); } catch (e) { console.warn("shared", k, e); } return; }
      NT.store.set("s." + k, v);
      NT.emit("shared:" + k, v);
    },
    on(k, fn) {
      if (areWeInTheExtension()) chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c[k]) fn(c[k].newValue); });
      else {
        NT.on("shared:" + k, fn);
        addEventListener("storage", (e) => { if (e.key === "nt.s." + k) { try { fn(JSON.parse(e.newValue)); } catch { fn(undefined); } } });
      }
    },
  };

  /* COUNTRY: guessed from the time zone, then the language */
  /* A few symbols from your own market, so the bar isn't empty. */
  NT.homeMarket = () => { const c = NT_COUNTRIES[NT.guessCountry()], m = NT_MARKETS[c && c.market] || NT_MARKETS.US; return m.list.slice(0, 5).map((t) => t.s); };
  /* Two clocks to start with, not counting the one you live in. */
  NT.someClocks = () => { let here = ""; try { here = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {} const now = (tz) => new Date().toLocaleString("en", { timeZone: tz }); return ["London", "New York", "Tokyo"].map((n) => NT_CITIES.find((c) => c.name === n)).filter((c) => c && c.tz !== here && now(c.tz) !== now(here || undefined)).slice(0, 2); };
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
  /* RUBBER PILL: the highlight behind the chosen tab. Stretches, lets go, squashes. Pointless. Staying. */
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
      if (!n || !n.offsetWidth) { ink.hidden = !n; placed = false; halt(); return; } // not laid out yet, place it later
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

  /* MODULES */
  /* NT.register("weather", { init(), refresh() }): init runs when the section is on. */
  NT.modules = {};
  NT.register = (name, mod) => { NT.modules[name] = mod; };
})();

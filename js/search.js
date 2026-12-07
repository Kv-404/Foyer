/* Foyer — search bar (omnibox).
   Owns #search-root. Always on; initialises as soon as this script runs.
   Security: suggestion text is untrusted (textContent only); every navigation target goes through
   NT.safeUrl (http/https only); the query is always encodeURIComponent'd into the engine template.
   Privacy: nothing about queries is stored. The suggestion cache lives in memory for this page only,
   and URL-looking input (domains, localhost, IPs) is never sent to the suggestion endpoint. */
(() => {
  "use strict";
  const NT = window.NT;
  const root = NT && NT.$("search-root");
  if (!root) return;

  const MAX_ROWS = 8;
  const MAX_PINS = 3;
  const DEBOUNCE = 120;
  const MAX_SUGGEST_Q = 120;
  const CACHE_MAX = 80;
  const FALLBACK = { name: "Brave", url: "https://search.brave.com/search?q=%s", suggest: "https://search.brave.com/api/suggest?q=%s" };
  const ENGINES = typeof NT_ENGINES === "object" && NT_ENGINES ? NT_ENGINES : { brave: FALLBACK };
  const isMac = /Mac|iPhone|iPad/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
  const reduced = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const wellFormed = (s) => (typeof s.toWellFormed === "function" ? s.toWellFormed() : s);

  /* ───────── glyphs ───────── */
  const G = {
    search: () => NT.svg("0 0 24 24", [["circle", { cx: 11, cy: 11, r: 6.5 }], ["path", { d: "m20 20-4.2-4.2" }]]),
    go: () => NT.svg("0 0 24 24", [["path", { d: "M7 17 17 7" }], ["path", { d: "M8.5 7H17v8.5" }]]),
    ai: () => NT.svg("0 0 24 24", [["path", { d: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" }], ["path", { d: "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" }]]),
  };
  const AIS = typeof NT_AI === "object" && NT_AI ? NT_AI : {};
  const aiOf = () => { const k = NT.get("search.ai"); return k !== "off" && has(AIS, k) ? AIS[k] : null; };
  let askMode = false;   // the AI chip is on: Enter asks the assistant instead of searching

  /* ───────── engine ───────── */
  function validCustom(t) {
    if (typeof t !== "string") return null;
    t = t.trim();
    if (!t.includes("%s") || t.length > 1024) return null;
    const auth = /^https:\/\/[^/?#]*/i.exec(t);
    if (!auth || auth[0].includes("%s")) return null; // %s only in the path, query or fragment, never the host
    try {
      const u = new URL(t.split("%s").join("q"));
      if (u.protocol !== "https:" || u.username || u.password || !u.hostname) return null;
    } catch { return null; }
    return t;
  }
  function nameFromHost(t) {
    let h = "";
    try { h = new URL(t.split("%s").join("q")).hostname.replace(/^www\./, ""); } catch {}
    const parts = h.split(".").filter(Boolean);
    const label = parts.length > 1 ? parts[parts.length - 2] : parts[0];
    if (!label || label.length > 24) return "Custom";
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const originOf = (t) => { try { return new URL(t.split("%s").join("q")).origin; } catch { return null; } };

  function resolveEngine() {
    const key = NT.get("search.engine");
    if (key === "custom") {
      const t = validCustom(NT.get("search.custom"));
      if (t) return { key: "custom", name: nameFromHost(t), url: t, suggest: null, home: originOf(t) };
    }
    const k = typeof key === "string" && key !== "custom" && has(ENGINES, key) && ENGINES[key] && ENGINES[key].url ? key : "brave";
    const e = (has(ENGINES, k) && ENGINES[k]) || FALLBACK;
    return { key: k, name: e.name || "Brave", url: e.url, suggest: e.suggest || null, home: originOf(e.url) };
  }

  /* Fill a %s template with the query. Shortens over-long queries so the URL stays valid (≤ 2048). */
  function fill(tpl, q) {
    if (!tpl) return null;
    let chars = Array.from(wellFormed(q.trim()));
    for (let i = 0; i < 14 && chars.length; i++) {
      const u = NT.safeUrl(tpl.split("%s").join(encodeURIComponent(chars.join(""))));
      if (u) return u;
      chars = chars.slice(0, Math.floor(chars.length * 0.75));
    }
    return null;
  }
  const searchUrl = (q) => fill(engine.url, q);

  /* ───────── URL detection ───────── */
  const TLDS = new Set(("com net org edu gov mil int io dev app ai co me gg sh so to tv fm ly is im xyz tech info biz " +
    "page site online store shop blog cloud design studio agency email today news wiki link live life world space website " +
    "club pro name mobi art run fun zone tools codes software systems network digital media social chat games lol ninja " +
    "rocks guru works company global solutions services academy center city land photo video new one top vip icu inc ltd " +
    "llc host foundation eu asia travel bot build").split(" "));
  // Country-code TLDs, minus .md/.py, which are far more often typed as file extensions.
  const CCTLDS = new Set(("ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz " +
    "ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gd ge gf " +
    "gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr " +
    "kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl " +
    "no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw qa re ro rs ru rw sa sb sc sd se sg sh si sk sl sm sn so sr ss st su " +
    "sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw").split(" "));
  const LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$/u;

  function isIPv4(h) {
    const p = h.split(".");
    return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255);
  }
  function hostKind(host) {
    const h = host.toLowerCase();
    if (h === "localhost" || h === "[::1]" || h.endsWith(".localhost") || h.endsWith(".test")) return "local";
    if (isIPv4(h)) return "ip";
    const parts = h.split(".");
    if (parts.length < 2 || !parts.every((l) => LABEL.test(l))) return null;
    const tld = parts[parts.length - 1];
    if (/^\d+$/.test(tld)) return null;
    if (TLDS.has(tld) || CCTLDS.has(tld) || tld.startsWith("xn--")) return "domain";
    if (/^\p{L}{2,}$/u.test(tld) && /[^\x00-\x7f]/.test(tld)) return "domain"; // IDN TLD (e.g. Cyrillic .rf)
    return null;
  }

  /* → { kind: "url", url, display, ambiguous } | { kind: "search" } */
  function classify(v) {
    let m = /^:(\d{1,5})([/?#]\S*)?$/.exec(v);
    if (m) {
      if (+m[1] < 1 || +m[1] > 65535) return { kind: "search" };
      return urlResult("http://localhost:" + m[1] + (m[2] || ""), false);
    }
    if (/\s/.test(v)) return { kind: "search" };
    if (/^https?:\/\//i.test(v)) return urlResult(v, false);
    m = /^([^/?#:@\\[\]]+|\[[0-9a-f:.]+\])(?::(\d{1,5}))?([/?#]\S*)?$/i.exec(v);
    if (!m) return { kind: "search" };
    if (m[2] && (+m[2] < 1 || +m[2] > 65535)) return { kind: "search" };
    const k = hostKind(m[1]);
    if (!k) return { kind: "search" };
    return urlResult((k === "domain" ? "https://" : "http://") + v, k === "domain");
  }
  function urlResult(raw, ambiguous) {
    const url = NT.safeUrl(raw);
    if (!url) return { kind: "search" };
    const x = new URL(url);
    let d = x.host + (x.pathname === "/" ? "" : x.pathname) + x.search + x.hash;
    if (x.protocol === "http:" && !NT.isLocal(url) && hostKind(x.hostname) !== "local" && !isIPv4(x.hostname)) d = "http://" + d;
    return { kind: "url", url, display: d, ambiguous };
  }

  /* ───────── suggestions (memory only) ───────── */
  const cache = new Map();
  let sugg = { q: "", list: [] };
  let timer = 0;
  const ck = (q) => engine.key + "\u0000" + q;
  const remember = (k, list) => {
    cache.delete(k);
    cache.set(k, list);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  };
  const suggestOn = () => !!(NT.get("search.suggestions") && engine.suggest);
  /* Input that must never leave the machine as a suggestion request: anything URL-ish
     (including rejected schemes / credentials) and e-mail addresses. */
  const privateInput = (q) => classify(q).kind !== "search" || /^[a-z][\w+.-]*:\/\//i.test(q) || /^(javascript|data|file|blob|about|chrome|brave|view-source|mailto|tel):/i.test(q) || /\S@\S+\.\S/.test(q);

  function suggestUrl(q) {
    const u = fill(engine.suggest, q);
    if (!u) return null;
    try { // ask Google for UTF-8 explicitly; anything else that decodes badly is dropped in parse()
      const x = new URL(u);
      if (x.hostname === "suggestqueries.google.com" && !x.searchParams.has("oe")) { x.searchParams.set("ie", "utf-8"); x.searchParams.set("oe", "utf-8"); }
      return NT.safeUrl(x.href);
    } catch { return null; }
  }
  /* OpenSearch suggestions: [query, [s1, s2, …], …] */
  function parse(d, q) {
    if (!Array.isArray(d) || !Array.isArray(d[1])) return [];
    const seen = new Set([q.toLowerCase()]);
    const out = [];
    for (const s of d[1]) {
      if (typeof s !== "string") continue;
      // strip control + bidi override characters (spoofing), drop mis-decoded text
      const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim();
      if (!t || t.length > 160 || t.includes("\ufffd")) continue;
      const k = t.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
      if (out.length >= MAX_ROWS) break;
    }
    return out;
  }
  function schedule(q) {
    clearTimeout(timer);
    if (!q || !suggestOn() || q.length > MAX_SUGGEST_Q || navigator.onLine === false || privateInput(q)) return;
    if (cache.has(ck(q))) { sugg = { q, list: cache.get(ck(q)) }; return; }
    timer = setTimeout(() => load(q), DEBOUNCE);
  }
  async function load(q) {
    const url = suggestUrl(q);
    if (!url) return;
    const key = ck(q);
    let list;
    try { list = parse(await NT.fetchJSON(url, { timeout: 3500, maxBytes: 200_000 }), q); }
    catch { return; }
    remember(key, list);
    // Out-of-order / stale responses: only render if this is still the current query for this engine.
    if (key !== ck(input.value.trim()) || !focused) return;
    sugg = { q, list };
    if (open) refresh(); // never re-open a panel the user dismissed with Esc
  }
  /* Exact cached result, or the last result narrowed to the new prefix (avoids flicker while typing). */
  function visibleSugg(q) {
    if (!suggestOn() || q.length > MAX_SUGGEST_Q || privateInput(q)) return [];
    const hit = cache.get(ck(q));
    if (hit) return hit;
    const ql = q.toLowerCase();
    if (sugg.q && ql.startsWith(sugg.q.toLowerCase())) return sugg.list.filter((s) => { const l = s.toLowerCase(); return l !== ql && l.startsWith(ql); });
    return [];
  }

  /* ───────── history (optional; chrome.history, read on this device, never sent) ───────── */
  const MAX_HIST = 3;
  let hist = { q: "", list: [] }, histSeq = 0;
  let histGranted = true; // false once the browser says the optional "history" permission is gone
  const histOn = () => !!(NT.get("search.history") && histGranted && NT.isExt && chrome.history && chrome.history.search);
  const histRevoked = () => { histGranted = false; if (NT.get("search.history")) NT.set("search.history", false); hist = { q: "", list: [] }; };
  if (NT.isExt && chrome.permissions) {
    try {
      if (NT.get("search.history") && chrome.permissions.contains) {
        chrome.permissions.contains({ permissions: ["history"] }).then((ok) => { if (!ok) histRevoked(); }, () => {});
      }
      if (chrome.permissions.onRemoved) chrome.permissions.onRemoved.addListener((p) => { if (p && p.permissions && p.permissions.includes("history")) histRevoked(); });
      if (chrome.permissions.onAdded) chrome.permissions.onAdded.addListener((p) => { if (p && p.permissions && p.permissions.includes("history")) histGranted = true; });
    } catch { /* keep going without the check */ }
  }
  let histTimer = 0;
  function scheduleHist(q) {
    clearTimeout(histTimer);
    ++histSeq;
    if (!q || !histOn()) { hist = { q: "", list: [] }; return; }
    histTimer = setTimeout(() => runHist(q), 100);
  }
  function runHist(q) {
    if (!histOn()) return;
    const my = ++histSeq;
    let res;
    try { res = chrome.history.search({ text: q.slice(0, 200), startTime: 0, maxResults: 40 }); } catch { return; }
    Promise.resolve(res).then((items) => {
      if (my !== histSeq || q !== input.value.trim()) return;
      hist = { q, list: rankHist(Array.isArray(items) ? items : [], q) };
      if (open) refresh();
    }, () => {});
  }
  /* best matches first: typed-at-start beats anywhere, then how often and how lately */
  function rankHist(items, q) {
    const ql = q.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
    const now = Date.now(), seen = new Set(), out = [];
    for (const h of items) {
      const url = h && NT.safeUrl(h.url);
      if (!url) continue;
      const host = NT.hostOf(url);
      const title = (typeof h.title === "string" ? h.title : "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
      const bare = url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
      if (seen.has(bare)) continue;
      seen.add(bare);
      const tl = title.toLowerCase();
      let s = bare.startsWith(ql) ? 0 : host.startsWith(ql) ? 1 : tl.startsWith(ql) ? 2 : tl.includes(" " + ql) ? 3 : 4;
      const days = h.lastVisitTime ? (now - h.lastVisitTime) / 864e5 : 365;
      const score = s * 10 - Math.log2(1 + (h.visitCount || 0) + 2 * (h.typedCount || 0)) + Math.min(6, days / 7);
      out.push({ url, host, title: title || bare, bare, score });
    }
    return out.sort((a, b) => a.score - b.score).slice(0, 10);
  }
  /* rows for the current query only: every typed word must be in the address or title (no stale prefix rows) */
  const visibleHist = (q) => {
    if (!histOn() || !hist.q || !q.toLowerCase().startsWith(hist.q.toLowerCase())) return [];
    const words = q.toLowerCase().replace(/^https?:\/\//, "").split(/\s+/).filter(Boolean);
    return hist.list.filter((r) => { const t = (r.bare + " " + r.title).toLowerCase(); return words.every((w) => t.includes(w)); });
  };

  /* ───────── pins ───────── */
  function matchPins(q) {
    const list = NT.get("pins");
    if (!Array.isArray(list)) return [];
    const ql = q.toLowerCase();
    const qh = ql.replace(/^https?:\/\//, "").replace(/^www\./, "");
    const out = [];
    for (const p of list) {
      if (!p || typeof p.url !== "string") continue;
      const url = NT.safeUrl(p.url);
      if (!url) continue;
      const host = NT.hostOf(url);
      const label = (typeof p.label === "string" ? p.label.trim().slice(0, 60) : "") || host;
      const l = label.toLowerCase();
      let s = -1;
      if (l.startsWith(ql)) s = 0;
      else if (qh && host.startsWith(qh)) s = 1;
      else if (ql.length > 1 && l.includes(" " + ql)) s = 2;
      else if (ql.length > 1 && (l.includes(ql) || (qh && host.includes(qh)))) s = 3;
      if (s >= 0) out.push({ s, label, host, url });
    }
    return out.sort((a, b) => a.s - b.s || a.label.localeCompare(b.label)).slice(0, MAX_PINS);
  }

  /* ───────── DOM ───────── */
  let engine = resolveEngine();
  const ID = "search";
  root.classList.add("search");
  root.setAttribute("role", "search");

  const shell = NT.el("div", "search-shell");
  const glow = NT.el("div", "search-glow");
  glow.setAttribute("aria-hidden", "true");
  const bar = NT.el("div", "search-bar");

  const engineEl = NT.el("label", "search-engine");
  engineEl.htmlFor = ID + "-input";
  const engineIco = NT.el("span", "search-engine-ico");
  const engineName = NT.el("span", "search-engine-name");
  engineEl.append(engineIco, engineName);

  const input = NT.el("input", "search-input");
  Object.assign(input, { id: ID + "-input", type: "text", autocomplete: "off", spellcheck: false, maxLength: 2048 });
  for (const [k, v] of Object.entries({
    role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": ID + "-list",
    autocapitalize: "off", autocorrect: "off", enterkeyhint: "go", "data-1p-ignore": "", "data-lpignore": "true",
  })) input.setAttribute(k, v);

  /* The placeholder is drawn here, not with the placeholder attribute, so the "/" shortcut can sit
     in it as a small key: "Search with DuckDuckGo or type a URL · press /". Gone once you type. */
  const field = NT.el("span", "search-field");
  const ph = NT.el("span", "search-ph");
  ph.setAttribute("aria-hidden", "true");
  const phText = NT.el("span", "search-ph-t");
  const phKey = NT.el("span", "search-ph-key");
  phKey.append(document.createTextNode("\u00b7 press "), NT.el("kbd", null, "/"));
  ph.append(phText, phKey);
  field.append(input, ph);

  const aiBtn = NT.el("button", "search-ai");
  aiBtn.type = "button";
  aiBtn.append(G.ai(), NT.el("span", null, "Ask AI"));
  aiBtn.addEventListener("click", () => { askMode = !askMode; applyEngine(); input.focus(); refresh(); });

  bar.append(engineEl, field, aiBtn);
  shell.append(glow, bar);

  const panel = NT.el("div", "search-panel");
  const inner = NT.el("div", "search-inner");
  const body = NT.el("div", "search-body");
  const hl = NT.el("div", "search-hl");
  hl.setAttribute("aria-hidden", "true");
  const list = NT.el("div", "search-list");
  list.id = ID + "-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Suggestions");
  body.append(hl, list);

  const foot = NT.el("div", "search-foot");
  foot.setAttribute("aria-hidden", "true");
  const footKeys = NT.el("span", "search-foot-keys");
  const footSrc = NT.el("span", "search-foot-src");
  foot.append(footKeys, footSrc);
  inner.append(body, foot);
  panel.append(inner);

  const live = NT.el("div", "sr-only");
  live.setAttribute("aria-live", "polite");

  root.replaceChildren(shell, panel, live);

  /* ───────── state ───────── */
  let rows = [];
  let active = 0;
  let userMoved = false;
  let open = false;
  let focused = false;
  let liveTimer = 0;
  const favs = new Map(); // url → <img>, reused across renders so icons don't flash

  function favicon(url, letter) {
    if (favs.has(url)) return favs.get(url);
    const img = NT.favicon(url, 32);
    if (img) {
      img.addEventListener("error", () => { favs.set(url, null); img.replaceWith(txt("search-letter", letter)); }, { once: true });
      if (favs.size > 40) favs.delete(favs.keys().next().value);
      favs.set(url, img);
    }
    return img;
  }

  function applyEngine() {
    engine = resolveEngine();
    cache.clear();
    sugg = { q: "", list: [] };
    clearTimeout(timer);
    engineName.textContent = engine.name;
    engineEl.title = `Searching with ${engine.name}. Change it in Settings.`;
    const ai = aiOf();
    if (!ai) askMode = false;
    aiBtn.hidden = !ai;
    aiBtn.setAttribute("aria-pressed", String(askMode));
    aiBtn.title = ai ? (askMode ? `Asking ${ai.name}. Click to search again.` : `Ask ${ai.name} instead (Shift+Enter)`) : "";
    root.dataset.ask = String(askMode);
    phText.textContent = askMode && ai ? `Ask ${ai.name} anything` : `Search with ${engine.name} or type a URL`;
    phKey.hidden = !!(askMode && ai);
    input.setAttribute("aria-label", askMode && ai ? `Ask ${ai.name}` : `Search with ${engine.name} or enter address`);
    const img = engine.home ? NT.favicon(engine.home, 32) : null;
    engineIco.replaceChildren(G.search());
    if (img) {
      img.addEventListener("load", () => { if (img.naturalWidth > 1) engineIco.replaceChildren(img); }, { once: true });
    }
    renderFoot();
  }

  function renderFoot() {
    const keys = [["\u2191\u2193", "Select"], ["\u21b5", "Open"], [(isMac ? "\u2318" : "Ctrl ") + "\u21b5", "New tab"]];
    if (rows.some((r) => r.kind === "sugg")) keys.push(["Tab", "Complete"]);
    footKeys.replaceChildren(...keys.map(([k, t]) => {
      const s = NT.el("span", "search-foot-key");
      s.append(NT.el("kbd", null, k), document.createTextNode(t));
      return s;
    }));
    const src = suggestOn() ? `${engine.name} suggestions` : engine.suggest ? "Suggestions off" : "";
    footSrc.textContent = histOn() ? (src ? "History · " + src : "Your history") : src || "No history kept";
  }

  /* ───────── rows ───────── */
  const txt = (cls, s) => NT.el("span", cls, s);

  function build(q) {
    const out = [];
    const c = classify(q);
    const searchRow = () => {
      const url = searchUrl(q);
      if (url) out.push({ key: "search", kind: "search", url, ico: G.search(), parts: [txt("search-dim", `Search ${engine.name} for `), txt("search-em", `\u201c${q}\u201d`)] });
    };
    const ai = aiOf();
    const askRow = () => {
      const url = ai ? fill(ai.url, q) : null;
      if (url) out.push({ key: "ask", kind: "ask", url, ico: G.ai(), tag: askMode ? null : "\u21e7\u21b5", parts: [txt("search-dim", `Ask ${ai.name} `), txt("search-em", `\u201c${q}\u201d`)] });
    };
    if (askMode && ai) { askRow(); return out; }
    if (c.kind === "url") {
      out.push({ key: "go", kind: "go", url: c.url, ico: G.go(), parts: [txt("search-dim", "Go to "), txt("search-em", c.display)] });
      if (c.ambiguous) searchRow();
    } else { searchRow(); askRow(); }

    const pins = matchPins(q);
    for (const p of pins) {
      if (out.some((r) => r.url === p.url)) continue;
      const letter = p.label.charAt(0).toUpperCase();
      const ico = favicon(p.url, letter) || txt("search-letter", letter);
      out.push({ key: "pin:" + p.url, kind: "pin", url: p.url, ico, tag: "Pinned",
        parts: [txt("search-dim", "Open "), txt("search-em", p.label), txt("search-meta", " \u00b7 " + p.host)] });
    }

    // history first, then the engine's suggestions
    let nh = 0;
    for (const hi of visibleHist(q)) {
      if (nh >= MAX_HIST || out.length >= MAX_ROWS) break;
      if (out.some((r) => r.url === hi.url) || pins.some((p) => p.url === hi.url)) continue;
      const letter = (hi.host || "?").charAt(0).toUpperCase();
      const ico = favicon(hi.url, letter) || txt("search-letter", letter);
      out.push({ key: "hist:" + hi.url, kind: "hist", url: hi.url, ico, tag: "History",
        parts: [txt("search-em", hi.title), txt("search-meta", " \u00b7 " + hi.bare.slice(0, 60))] });
      nh++;
    }

    if (c.kind === "search") {
      for (const s of visibleSugg(q)) {
        if (out.length >= MAX_ROWS) break;
        const url = searchUrl(s);
        if (url) out.push({ key: "sugg:" + s, kind: "sugg", url, text: s, ico: G.search(), parts: highlight(s, q) });
      }
    }
    return out.slice(0, MAX_ROWS);
  }

  /* typed part vs completion, as separate text spans (never HTML) */
  function highlight(s, q) {
    const sl = s.toLowerCase(), ql = q.toLowerCase();
    const i = sl.length === s.length ? sl.indexOf(ql) : -1;
    if (i < 0 || !ql) return [txt("search-comp", s)];
    return [
      i > 0 && txt("search-comp", s.slice(0, i)),
      txt("search-typed", s.slice(i, i + q.length)),
      i + q.length < s.length && txt("search-comp", s.slice(i + q.length)),
    ].filter(Boolean);
  }

  function render() {
    const prevKey = rows[active] && rows[active].key;
    const q = input.value.trim();
    rows = q ? build(q) : [];
    const keep = userMoved && prevKey ? rows.findIndex((r) => r.key === prevKey) : -1;
    active = keep >= 0 ? keep : 0;
    if (keep < 0) userMoved = false;

    list.replaceChildren(...rows.map((r, i) => {
      const el = NT.el("div", "search-opt");
      el.id = `${ID}-opt-${i}`;
      el.dataset.i = String(i);
      el.dataset.kind = r.kind;
      el.setAttribute("role", "option");
      const ico = NT.el("span", "search-ico");
      ico.append(r.ico);
      const text = NT.el("span", "search-text");
      text.append(...r.parts);
      el.append(ico, text);
      if (r.tag) el.append(NT.el("span", "search-tag", r.tag));
      const ret = NT.el("kbd", "search-ret", "\u21b5");
      ret.setAttribute("aria-hidden", "true");
      el.append(ret);
      return el;
    }));
    renderFoot();
    paintActive(false);
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      live.textContent = open && rows.length ? `${rows.length} result${rows.length === 1 ? "" : "s"}` : "";
    }, 600);
  }

  function paintActive(snap) {
    const opts = list.children;
    for (let i = 0; i < opts.length; i++) opts[i].setAttribute("aria-selected", String(i === active));
    const el = opts[active];
    if (!el || !open) {
      hl.classList.remove("on");
      input.removeAttribute("aria-activedescendant");
      return;
    }
    input.setAttribute("aria-activedescendant", el.id);
    if (snap) hl.classList.add("snap");
    hl.style.setProperty("--y", el.offsetTop + "px");
    hl.style.setProperty("--rh", el.offsetHeight + "px");
    hl.classList.add("on");
    if (snap) { void hl.offsetWidth; hl.classList.remove("snap"); }
  }

  /* ───────── open / close (height follows content via ResizeObserver) ───────── */
  const sizePanel = () => panel.style.setProperty("--h", open ? inner.offsetHeight + "px" : "0px");
  if ("ResizeObserver" in window) new ResizeObserver(sizePanel).observe(inner);

  function setOpen(v) {
    if (v === open) return;
    open = v;
    root.dataset.open = String(v);
    input.setAttribute("aria-expanded", String(v));
    sizePanel();
    if (v) paintActive(true);
    else {
      hl.classList.remove("on");
      input.removeAttribute("aria-activedescendant");
      live.textContent = "";
    }
  }

  function sync() {
    root.dataset.value = String(!!input.value);
  }
  function refresh() {
    sync();
    const q = input.value.trim();
    if (!focused || !q) { setOpen(false); return; } // rows stay in place while the panel fades out
    render();
    setOpen(true);
    sizePanel();
  }

  /* ───────── actions ───────── */
  function go(url, newTab) {
    const safe = NT.safeUrl(url);
    if (!safe) return;
    if (newTab) {
      window.open(safe, "_blank", "noopener,noreferrer");
      return;
    }
    root.dataset.going = "true";
    if (reduced()) location.assign(safe);
    else setTimeout(() => location.assign(safe), 150);
  }
  function activate(i, newTab) {
    if (!open) { const q = input.value.trim(); if (!q) return; rows = build(q); i = 0; }
    const r = rows[i];
    if (r) go(r.url, newTab);
  }
  function move(d) {
    if (!rows.length) return;
    active = (active + d + rows.length) % rows.length;
    userMoved = true;
    paintActive(false);
  }
  function accept(text) {
    input.value = text;
    input.setSelectionRange(text.length, text.length);
    userMoved = false;
    schedule(text.trim());
    refresh();
  }
  function focusSearch() {
    const r = shell.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) shell.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    input.focus({ preventScroll: true });
    input.select();
  }

  /* ───────── events ───────── */
  input.addEventListener("focus", () => {
    focused = true;
    root.dataset.focus = "true";
    schedule(input.value.trim());
    scheduleHist(input.value.trim());
    refresh();
  });
  input.addEventListener("blur", () => {
    focused = false;
    root.dataset.focus = "false";
    clearTimeout(timer);
    setOpen(false);
  });
  input.addEventListener("input", () => {
    userMoved = false;
    schedule(input.value.trim());
    scheduleHist(input.value.trim());
    refresh();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return; // IME composition
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
        if (e.altKey || e.shiftKey || e.metaKey || e.ctrlKey || !input.value.trim()) return;
        e.preventDefault();
        if (!open) { refresh(); return; }
        move(e.key === "ArrowDown" ? 1 : -1);
        return;
      case "Enter": {
        e.preventDefault();
        const ai = aiOf(), q = input.value.trim();
        if (e.shiftKey && ai && q) { const url = fill(ai.url, q); if (url) go(url, e.metaKey || e.ctrlKey); return; }
        activate(active, e.metaKey || e.ctrlKey);
        return;
      }
      case "Tab": {
        const r = open && rows[active];
        if (!e.shiftKey && r && r.kind === "sugg") { e.preventDefault(); accept(r.text); }
        return;
      }
      case "Escape":
        e.preventDefault();
        if (open) setOpen(false);
        else if (input.value) { input.value = ""; clearTimeout(timer); sync(); }
        else input.blur();
        return;
    }
  });

  // Keep focus in the input while using the bar chrome or the panel.
  bar.addEventListener("mousedown", (e) => {
    if (e.target !== input) { e.preventDefault(); if (document.activeElement !== input) input.focus(); }
  });
  panel.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("pointermove", (e) => {
    const opt = e.target.closest(".search-opt");
    if (!opt) return;
    const i = +opt.dataset.i;
    if (i !== active) { active = i; userMoved = true; paintActive(false); }
  });
  list.addEventListener("click", (e) => {
    const opt = e.target.closest(".search-opt");
    if (opt) activate(+opt.dataset.i, e.metaKey || e.ctrlKey);
  });
  list.addEventListener("auxclick", (e) => {
    const opt = e.button === 1 && e.target.closest(".search-opt");
    if (opt) { e.preventDefault(); activate(+opt.dataset.i, true); }
  });
  bar.addEventListener("animationend", () => { delete root.dataset.going; });

  // "/" anywhere focuses search (not while typing elsewhere or inside a dialog).
  const typing = (n) => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
  const inDialog = (n) => n && n.closest && n.closest('dialog, [role="dialog"], [aria-modal="true"]');
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (typing(e.target) || typing(document.activeElement)) return;
    if (inDialog(e.target) || inDialog(document.activeElement) || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    focusSearch();
  });

  // Back/forward cache: don't resurrect the last query or a half-played press.
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    delete root.dataset.going;
    input.value = "";
    sugg = { q: "", list: [] };
    cache.clear();
    refresh();
  });

  NT.on("settings", ({ path }) => {
    const s = NT.touches(path, "search"), p = NT.touches(path, "pins");
    if (s) applyEngine();
    if ((s || p) && open) refresh();
  });

  applyEngine();
  sync();
  root.dataset.focus = "false";
  root.dataset.open = "false";
  NT.search = { focus: focusSearch };

  // A new tab starts here, not in the browser's address bar (focus.js hands the page the focus).
  // Only on the copy focus.js opened, and only if nothing else has focus yet.
  if (NT.isExt && window.NT_REOPENED && NT.get("search.focus") !== false) {
    const take = () => {
      const a = document.activeElement;
      if (!a || a === document.body || a === document.documentElement) input.focus({ preventScroll: true });
    };
    take();
    requestAnimationFrame(take);
    window.addEventListener("focus", take, { once: true });
  }
})();

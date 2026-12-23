/* Looks like one text box. It's 680 lines.
   Suggestions are shown as text only, links go through NT.safeUrl, and queries are encoded.
   Nothing you search is stored. Anything that looks like an address is never sent for suggestions. */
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
  const reduced = () => document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isThisTextOkay = (s) => (typeof s.toWellFormed === "function" ? s.toWellFormed() : s);

  /* ICONS */
  const G = {
    search: () => NT.svg("0 0 24 24", [["circle", { cx: 11, cy: 11, r: 6.5 }], ["path", { d: "m20 20-4.2-4.2" }]]),
    go: () => NT.svg("0 0 24 24", [["path", { d: "M7 17 17 7" }], ["path", { d: "M8.5 7H17v8.5" }]]),
    sum: () => NT.svg("0 0 24 24", [["path", { d: "M5 9h14M5 15h14" }]]),
    ai: () => NT.svg("0 0 24 24", [["path", { d: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" }], ["path", { d: "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" }]]),
  };
  const AIS = typeof NT_AI === "object" && NT_AI ? NT_AI : {};
  const aiOf = () => { const k = NT.get("search.ai"); return k !== "off" && has(AIS, k) ? AIS[k] : null; };
  let askingTheRobot = false;   // AI mode: Enter asks the robot

  /* ENGINE */
  function validCustom(t) {
    if (typeof t !== "string") return null;
    t = t.trim();
    if (!t.includes("%s") || t.length > 1024) return null;
    const auth = /^https:\/\/[^/?#]*/i.exec(t);
    if (!auth || auth[0].includes("%s")) return null; // %s never goes in the host, or a stranger gets every search
    try {
      const u = new URL(t.split("%s").join("q"));
      if (u.protocol !== "https:" || u.username || u.password || !u.hostname) return null;
    } catch { return null; }
    return t;
  }
  function guessTheSiteName(t) {
    let h = "";
    try { h = new URL(t.split("%s").join("q")).hostname.replace(/^www\./, ""); } catch {}
    const parts = h.split(".").filter(Boolean);
    const label = parts.length > 1 ? parts[parts.length - 2] : parts[0];
    if (!label || label.length > 24) return "Custom";
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const originOf = (t) => { try { return new URL(t.split("%s").join("q")).origin; } catch { return null; } };

  function whichEngineAreWeOn() {
    const key = NT.get("search.engine");
    if (key === "custom") {
      const t = validCustom(NT.get("search.custom"));
      if (t) return { key: "custom", name: guessTheSiteName(t), url: t, suggest: null, home: originOf(t) };
    }
    const k = typeof key === "string" && key !== "custom" && has(ENGINES, key) && ENGINES[key] && ENGINES[key].url ? key : "brave";
    const e = (has(ENGINES, k) && ENGINES[k]) || FALLBACK;
    return { key: k, name: e.name || "Brave", url: e.url, suggest: e.suggest || null, home: originOf(e.url) };
  }

  /* Put the query in the address, cut if it's stupidly long (2048 max). */
  function stuffTheQueryIn(tpl, q) {
    if (!tpl) return null;
    let chars = Array.from(isThisTextOkay(q.trim()));
    for (let i = 0; i < 14 && chars.length; i++) {
      const u = NT.safeUrl(tpl.split("%s").join(encodeURIComponent(chars.join(""))));
      if (u) return u;
      chars = chars.slice(0, Math.floor(chars.length * 0.75));
    }
    return null;
  }
  const searchUrl = (q) => stuffTheQueryIn(engine.url, q);

  /* IS IT A URL? */
  const TLDS = new Set(("com net org edu gov mil int io dev app ai co me gg sh so to tv fm ly is im xyz tech info biz " +
    "page site online store shop blog cloud design studio agency email today news wiki link live life world space website " +
    "club pro name mobi art run fun zone tools codes software systems network digital media social chat games lol ninja " +
    "rocks guru works company global solutions services academy center city land photo video new one top vip icu inc ltd " +
    "llc host foundation eu asia travel bot build").split(" "));
  // no .md or .py: "readme.md" is a file, not Moldova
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
  function whatKindOfHost(host) {
    const h = host.toLowerCase();
    if (h === "localhost" || h === "[::1]" || h.endsWith(".localhost") || h.endsWith(".test")) return "local";
    if (isIPv4(h)) return "ip";
    const parts = h.split(".");
    if (parts.length < 2 || !parts.every((l) => LABEL.test(l))) return null;
    const tld = parts[parts.length - 1];
    if (/^\d+$/.test(tld)) return null;
    if (TLDS.has(tld) || CCTLDS.has(tld) || tld.startsWith("xn--")) return "domain";
    if (/^\p{L}{2,}$/u.test(tld) && /[^\x00-\x7f]/.test(tld)) return "domain"; // non-Latin domains
    return null;
  }

  /* → { kind: "url", url, display, ambiguous } or { kind: "search" }. So many edge cases. Hands off. */
  function isThisAUrlOrNot(v) {
    let m = /^:(\d{1,5})([/?#]\S*)?$/.exec(v);
    if (m) {
      if (+m[1] < 1 || +m[1] > 65535) return { kind: "search" };
      return yepItsAUrl("http://localhost:" + m[1] + (m[2] || ""), false);
    }
    if (/\s/.test(v)) return { kind: "search" };
    if (/^https?:\/\//i.test(v)) return yepItsAUrl(v, false);
    m = /^([^/?#:@\\[\]]+|\[[0-9a-f:.]+\])(?::(\d{1,5}))?([/?#]\S*)?$/i.exec(v);
    if (!m) return { kind: "search" };
    if (m[2] && (+m[2] < 1 || +m[2] > 65535)) return { kind: "search" };
    const k = whatKindOfHost(m[1]);
    if (!k) return { kind: "search" };
    return yepItsAUrl((k === "domain" ? "https://" : "http://") + v, k === "domain");
  }
  function yepItsAUrl(raw, ambiguous) {
    const url = NT.safeUrl(raw);
    if (!url) return { kind: "search" };
    const x = new URL(url);
    let d = x.host + (x.pathname === "/" ? "" : x.pathname) + x.search + x.hash;
    if (x.protocol === "http:" && !NT.isLocal(url) && whatKindOfHost(x.hostname) !== "local" && !isIPv4(x.hostname)) d = "http://" + d;
    return { kind: "url", url, display: d, ambiguous };
  }

  /* SUGGESTIONS: memory only */
  const cache = new Map();
  let sugg = { q: "", list: [] };
  let timer = 0;
  const ck = (q) => engine.key + "\u0000" + q;
  const rememberBriefly = (k, list) => {
    cache.delete(k);
    cache.set(k, list);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  };
  const areWeSuggesting = () => !!(NT.get("search.suggestions") && engine.suggest);
  /* Never sent out as suggestions: addresses, credentials, e-mails. */
  const noneOfGooglesBusiness = (q) => (NT.answer && NT.answer.handled(q)) || isThisAUrlOrNot(q).kind !== "search" || /^[a-z][\w+.-]*:\/\//i.test(q) || /^(javascript|data|file|blob|about|chrome|brave|view-source|mailto|tel):/i.test(q) || /\S@\S+\.\S/.test(q);

  function suggestUrl(q) {
    const u = stuffTheQueryIn(engine.suggest, q);
    if (!u) return null;
    try { // ask Google for UTF-8, or it sends garbage
      const x = new URL(u);
      if (x.hostname === "suggestqueries.google.com" && !x.searchParams.has("oe")) { x.searchParams.set("ie", "utf-8"); x.searchParams.set("oe", "utf-8"); }
      return NT.safeUrl(x.href);
    } catch { return null; }
  }
  /* the standard reply: [query, [s1, s2, …], …] */
  function makeSenseOfReply(d, q) {
    if (!Array.isArray(d) || !Array.isArray(d[1])) return [];
    const seen = new Set([q.toLowerCase()]);
    const out = [];
    for (const s of d[1]) {
      if (typeof s !== "string") continue;
      // strip characters used to fake text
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
  function waitTillTheyStopTyping(q) {
    clearTimeout(timer);
    if (!q || !areWeSuggesting() || q.length > MAX_SUGGEST_Q || navigator.onLine === false || noneOfGooglesBusiness(q)) return;
    if (cache.has(ck(q))) { sugg = { q, list: cache.get(ck(q)) }; return; }
    timer = setTimeout(() => askTheEngine(q), DEBOUNCE);
  }
  async function askTheEngine(q) {
    const url = suggestUrl(q);
    if (!url) return;
    const key = ck(q);
    let list;
    try { list = makeSenseOfReply(await NT.fetchJSON(url, { timeout: 3500, maxBytes: 200_000 }), q); }
    catch { return; }
    rememberBriefly(key, list);
    // replies come back in any damn order, only draw the current one
    if (key !== ck(input.value.trim()) || !focused) return;
    sugg = { q, list };
    if (open) freshenUp(); // you pressed Esc, it stays shut
  }
  /* Reuse the last answer while you type, so it doesn't flicker. */
  function visibleSugg(q) {
    if (!areWeSuggesting() || q.length > MAX_SUGGEST_Q || noneOfGooglesBusiness(q)) return [];
    const hit = cache.get(ck(q));
    if (hit) return hit;
    const ql = q.toLowerCase();
    if (sugg.q && ql.startsWith(sugg.q.toLowerCase())) return sugg.list.filter((s) => { const l = s.toLowerCase(); return l !== ql && l.startsWith(ql); });
    return [];
  }

  /* HISTORY: optional, stays on this device */
  const MAX_HIST = 3;
  let hist = { q: "", list: [] }, histSeq = 0;
  let histGranted = true; // false once you take the permission back
  const histOn = () => !!(NT.get("search.history") && histGranted && NT.isExt && chrome.history && chrome.history.search);
  const theyTookHistoryAway = () => { histGranted = false; if (NT.get("search.history")) NT.set("search.history", false); hist = { q: "", list: [] }; };
  if (NT.isExt && chrome.permissions) {
    try {
      if (NT.get("search.history") && chrome.permissions.contains) {
        chrome.permissions.contains({ permissions: ["history"] }).then((ok) => { if (!ok) theyTookHistoryAway(); }, () => {});
      }
      if (chrome.permissions.onRemoved) chrome.permissions.onRemoved.addListener((p) => { if (p && p.permissions && p.permissions.includes("history")) theyTookHistoryAway(); });
      if (chrome.permissions.onAdded) chrome.permissions.onAdded.addListener((p) => { if (p && p.permissions && p.permissions.includes("history")) histGranted = true; });
    } catch { /* fine, don't check */ }
  }
  let histTimer = 0;
  function waitThenDigHistory(q) {
    clearTimeout(histTimer);
    ++histSeq;
    if (!q || !histOn()) { hist = { q: "", list: [] }; return; }
    histTimer = setTimeout(() => digThroughHistory(q), 100);
  }
  function digThroughHistory(q) {
    if (!histOn()) return;
    const my = ++histSeq;
    let res;
    try { res = chrome.history.search({ text: q.slice(0, 200), startTime: 0, maxResults: 40 }); } catch { return; }
    Promise.resolve(res).then((items) => {
      if (my !== histSeq || q !== input.value.trim()) return;
      hist = { q, list: rankQuestionableHistory(Array.isArray(items) ? items : [], q) };
      if (open) freshenUp();
    }, () => {});
  }
  /* best match first, then how often and how recently */
  function rankQuestionableHistory(items, q) {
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
  /* every word must be in the address or title */
  const historyWeAdmitTo = (q) => {
    if (!histOn() || !hist.q || !q.toLowerCase().startsWith(hist.q.toLowerCase())) return [];
    const words = q.toLowerCase().replace(/^https?:\/\//, "").split(/\s+/).filter(Boolean);
    return hist.list.filter((r) => { const t = (r.bare + " " + r.title).toLowerCase(); return words.every((w) => t.includes(w)); });
  };

  /* PINS */
  function doAnyTilesMatch(q) {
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

  /* DOM */
  let engine = whichEngineAreWeOn();
  const ID = "search";
  root.classList.add("search");
  root.setAttribute("role", "search");

  const shell = NT.el("div", "search-shell");
  const bar = NT.el("div", "search-bar");

  const input = NT.el("input", "search-input");
  Object.assign(input, { id: ID + "-input", type: "text", autocomplete: "off", spellcheck: false, maxLength: 2048 });
  for (const [k, v] of Object.entries({
    role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": ID + "-list",
    autocapitalize: "off", autocorrect: "off", enterkeyhint: "go", "data-1p-ignore": "", "data-lpignore": "true",
  })) input.setAttribute(k, v);

  /* The placeholder, drawn here because it changes with the engine. */
  const field = NT.el("span", "search-field");
  const ph = NT.el("span", "search-ph");
  ph.setAttribute("aria-hidden", "true");
  const phText = NT.el("span", "search-ph-t");
  const phMore = NT.el("span", "search-ph-more"); // dropped when the bar is narrow
  ph.append(phText, phMore);
  field.append(input, ph);

  /* the engine you're on. Click it to change it. */
  const engineBtn = NT.el("button", "search-engine"), engineIco = NT.el("span", "search-engine-ico"), engineName = NT.el("span", "search-engine-name");
  engineBtn.type = "button";
  engineBtn.append(engineIco, engineName);
  engineBtn.addEventListener("click", () => { input.blur(); NT.settings.open("settings"); });

  const aiBtn = NT.el("button", "search-ai");
  aiBtn.type = "button";
  aiBtn.addEventListener("click", () => { askingTheRobot = !askingTheRobot; switchEngine(); input.focus(); freshenUp(); });

  bar.append(engineBtn, field, aiBtn);
  shell.append(bar);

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

  /* the keys, for people who like keys */
  const foot = NT.el("div", "search-foot"), footKeys = NT.el("span", "search-foot-keys"), footSrc = NT.el("span", "search-foot-src");
  foot.setAttribute("aria-hidden", "true");
  foot.append(footKeys, footSrc);
  const isMac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
  function drawTheKeys() {
    const keys = [["\u2191\u2193", "choose"], ["\u21b5", "open"], [(isMac ? "\u2318" : "Ctrl ") + "\u21b5", "new tab"]];
    if (rows.some((x) => x.kind === "sugg")) keys.push(["Tab", "complete"]);
    footKeys.replaceChildren(...keys.map(([k, t]) => { const x = NT.el("span", "search-foot-key"); x.append(NT.el("kbd", null, k), t); return x; }));
    footSrc.textContent = rows[0] && rows[0].kind === "answer" ? rows[0].from || "Worked out here" : areWeSuggesting() ? `${engine.name} suggestions` : "";
  }

  inner.append(body, foot);
  panel.append(inner);

  const live = NT.el("div", "sr-only");
  live.setAttribute("aria-live", "polite");

  root.replaceChildren(shell, panel, live);

  /* STATE: sorry */
  let rows = [];
  let active = 0;
  let userTouchedSomething = false;
  let open = false;
  let focused = false;
  let liveTimer = 0;
  const iconStash = new Map(); // url → <img>, reused so icons don't blink

  function begForAnIcon(url, letter) {
    if (iconStash.has(url)) return iconStash.get(url);
    const img = NT.favicon(url, 32);
    if (img) {
      img.addEventListener("error", () => { iconStash.set(url, null); img.replaceWith(txt("search-letter", letter)); }, { once: true });
      let size = 32;
      img.addEventListener("load", async () => {
        if (await NT.ownIcon(img, size)) return;
        if (size === 32) { size = 64; img.src = NT.favicon(url, 64).src; return; }
        iconStash.set(url, null);
        if (img.isConnected) img.replaceWith(txt("search-letter", letter));
      });
      if (iconStash.size > 40) iconStash.delete(iconStash.keys().next().value);
      iconStash.set(url, img);
    }
    return img;
  }

  function switchEngine() {
    engine = whichEngineAreWeOn();
    cache.clear();
    sugg = { q: "", list: [] };
    clearTimeout(timer);
    const ai = aiOf();
    if (!ai) askingTheRobot = false;
    aiBtn.hidden = !ai;
    aiBtn.setAttribute("aria-pressed", String(askingTheRobot));
    aiBtn.title = ai ? (askingTheRobot ? `Asking ${ai.name}. Click to search again.` : `Ask ${ai.name} instead (Shift+Enter)`) : "";
    root.dataset.ask = String(askingTheRobot);
    aiBtn.replaceChildren(...(ai ? [askingTheRobot ? G.search() : G.ai(), askingTheRobot ? "Search" : `Ask ${ai.name}`] : []));
    phText.textContent = askingTheRobot && ai ? "Ask anything" : "Search";
    const who = askingTheRobot && ai ? ai : engine, home = who.home || originOf(who.url);
    engineName.textContent = who.name;
    engineBtn.title = "Change your search engine";
    engineBtn.setAttribute("aria-label", `Searching with ${who.name}. Change it.`);
    engineIco.replaceChildren(askingTheRobot ? G.ai() : G.search());
    const mine = (engineIco.dataset.for = home || "");
    if (home && NT.siteIcon) NT.siteIcon(home, [32, 64]).then((img) => { if (img && engineIco.dataset.for === mine) engineIco.replaceChildren(img); });
    phMore.textContent = askingTheRobot && ai ? "" : "\u00a0or type a website";
    input.setAttribute("aria-label", askingTheRobot && ai ? `Ask ${ai.name}` : `Search with ${engine.name} or enter address`);
  }

  /* ROWS */
  const txt = (cls, s) => NT.el("span", cls, s);

  function assembleTheRows(q) {
    const out = [];
    const c = isThisAUrlOrNot(q);
    const searchRow = () => {
      const url = searchUrl(q);
      if (url) out.push({ key: "search", kind: "search", url, ico: G.search(), parts: [txt("search-dim", `Search ${engine.name} for `), txt("search-em", `\u201c${q}\u201d`)] });
    };
    const a = NT.answer ? NT.answer(q) : null;
    if (a) out.push({ key: "answer", kind: "answer", ico: G.sum(), copy: a.copy, from: a.from, tag: a.wait ? "" : "Copy", parts: [txt("search-dim", a.small + (a.wait ? "  getting the rate" : "  ")), txt("search-big", a.big)] });
    const ai = aiOf();
    const askRow = () => {
      const url = ai ? stuffTheQueryIn(ai.url, q) : null;
      if (url) out.push({ key: "ask", kind: "ask", url, ico: G.ai(), tag: askingTheRobot ? null : "\u21e7\u21b5", parts: [txt("search-dim", `Ask ${ai.name} `), txt("search-em", `\u201c${q}\u201d`)] });
    };
    if (askingTheRobot && ai) { askRow(); return out; }
    if (c.kind === "url") {
      out.push({ key: "go", kind: "go", url: c.url, ico: G.go(), parts: [txt("search-dim", "Go to "), txt("search-em", c.display)] });
      if (c.ambiguous) searchRow();
    } else { searchRow(); askRow(); }

    const pins = doAnyTilesMatch(q);
    for (const p of pins) {
      if (out.some((r) => r.url === p.url)) continue;
      const letter = p.label.charAt(0).toUpperCase();
      const ico = begForAnIcon(p.url, letter) || txt("search-letter", letter);
      out.push({ key: "pin:" + p.url, kind: "pin", url: p.url, ico, tag: "Pinned",
        parts: [txt("search-dim", "Open "), txt("search-em", p.label), txt("search-meta", "  " + p.host)] });
    }

    // your history first
    let nh = 0;
    for (const hi of historyWeAdmitTo(q)) {
      if (nh >= MAX_HIST || out.length >= MAX_ROWS) break;
      if (out.some((r) => r.url === hi.url) || pins.some((p) => p.url === hi.url)) continue;
      const letter = (hi.host || "?").charAt(0).toUpperCase();
      const ico = begForAnIcon(hi.url, letter) || txt("search-letter", letter);
      out.push({ key: "hist:" + hi.url, kind: "hist", url: hi.url, ico, tag: "History",
        parts: [txt("search-em", hi.title), txt("search-meta", "  " + hi.bare.slice(0, 60))] });
      nh++;
    }

    if (c.kind === "search") {
      for (const s of visibleSugg(q)) {
        if (out.length >= MAX_ROWS) break;
        const url = searchUrl(s);
        if (url) out.push({ key: "sugg:" + s, kind: "sugg", url, text: s, ico: G.search(), parts: highlightTheObvious(s, q) });
      }
    }
    return out.slice(0, MAX_ROWS);
  }

  /* what you typed and what we guessed, as text */
  function highlightTheObvious(s, q) {
    const sl = s.toLowerCase(), ql = q.toLowerCase();
    const i = sl.length === s.length ? sl.indexOf(ql) : -1;
    if (i < 0 || !ql) return [txt("search-comp", s)];
    return [
      i > 0 && txt("search-comp", s.slice(0, i)),
      txt("search-typed", s.slice(i, i + q.length)),
      i + q.length < s.length && txt("search-comp", s.slice(i + q.length)),
    ].filter(Boolean);
  }

  /* Enter still searches. The answer is right there, you can read. */
  const firstRealRow = () => Math.max(0, rows.findIndex((x) => x.kind !== "answer"));

  function drawTheSuggestions() {
    const prevKey = rows[active] && rows[active].key;
    const q = input.value.trim();
    rows = q ? assembleTheRows(q) : [];
    const keep = userTouchedSomething && prevKey ? rows.findIndex((r) => r.key === prevKey) : -1;
    active = keep >= 0 ? keep : firstRealRow();
    if (keep < 0) userTouchedSomething = false;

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
    drawTheKeys();
    showWhereWeAre(false);
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      const ans = rows.find((x) => x.kind === "answer" && x.copy);
      live.textContent = open && ans ? ans.parts.map((x) => x.textContent).join(" ") : open && rows.length ? `${rows.length} result${rows.length === 1 ? "" : "s"}` : "";
    }, 600);
  }

  function showWhereWeAre(snap) {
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

  /* OPEN AND CLOSE: height follows the content */
  function stretchThePanel() {
    // where the bar stands when nothing is moving
    let y = bar.offsetHeight;
    for (let n = bar; n; n = n.offsetParent) y += n.offsetTop;
    const want = inner.offsetHeight, up = open && NT.scootUp ? NT.scootUp(y - bar.offsetHeight, y + want + 28) : 0;
    panel.style.setProperty("--h", open ? Math.max(120, Math.min(want, innerHeight - y + up - 26)) + "px" : "0px");
  }
  if ("ResizeObserver" in window) new ResizeObserver(stretchThePanel).observe(inner);

  let comeDown = 0;
  function openUpOrShutUp(v) {
    if (v === open) return;
    open = v;
    clearTimeout(comeDown);
    if (!v && NT.scootBack) comeDown = setTimeout(NT.scootBack, 160); // you might just be fixing a typo
    root.dataset.open = String(v);
    input.setAttribute("aria-expanded", String(v));
    stretchThePanel();
    if (v) showWhereWeAre(true);
    else {
      hl.classList.remove("on");
      input.removeAttribute("aria-activedescendant");
      live.textContent = "";
    }
  }

  function catchUpWithTyping() {
    root.dataset.value = String(!!input.value);
  }
  function freshenUp() {
    catchUpWithTyping();
    const q = input.value.trim();
    if (!focused || !q) { openUpOrShutUp(false); return; } // rows stay while it fades, or it collapses
    drawTheSuggestions();
    openUpOrShutUp(true);
    stretchThePanel();
  }

  /* ACTIONS */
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
  async function copyTheAnswer(r, i) {
    if (!r.copy) return;
    try { await navigator.clipboard.writeText(r.copy); } catch { return; }
    const tag = list.children[i] && list.children[i].querySelector(".search-tag");
    if (tag) tag.textContent = "Copied";
    live.textContent = "Copied";
  }
  function doTheDamnThing(i, newTab) {
    if (!open) { const q = input.value.trim(); if (!q) return; rows = assembleTheRows(q); i = firstRealRow(); }
    const r = rows[i];
    if (r && r.kind === "answer") { copyTheAnswer(r, i); return; }
    if (r) go(r.url, newTab);
  }
  function upOrDown(d) {
    if (!rows.length) return;
    active = (active + d + rows.length) % rows.length;
    userTouchedSomething = true;
    showWhereWeAre(false);
  }
  function fineTakeTheSuggestion(text) {
    input.value = text;
    input.setSelectionRange(text.length, text.length);
    userTouchedSomething = false;
    waitTillTheyStopTyping(text.trim());
    freshenUp();
  }
  function focusSearch() {
    const r = shell.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) shell.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    input.focus({ preventScroll: true });
    input.select();
  }

  /* EVENTS */
  input.addEventListener("focus", () => {
    focused = true;
    root.dataset.focus = "true";
    waitTillTheyStopTyping(input.value.trim());
    waitThenDigHistory(input.value.trim());
    freshenUp();
  });
  input.addEventListener("blur", () => {
    focused = false;
    root.dataset.focus = "false";
    clearTimeout(timer);
    openUpOrShutUp(false);
  });
  input.addEventListener("input", () => {
    userTouchedSomething = false;
    waitTillTheyStopTyping(input.value.trim());
    waitThenDigHistory(input.value.trim());
    freshenUp();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return; // mid-character in Japanese, Chinese etc: Enter picks a character, don't search
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
        if (e.altKey || e.shiftKey || e.metaKey || e.ctrlKey || !input.value.trim()) return;
        e.preventDefault();
        if (!open) { freshenUp(); return; }
        upOrDown(e.key === "ArrowDown" ? 1 : -1);
        return;
      case "Enter": {
        e.preventDefault();
        const ai = aiOf(), q = input.value.trim();
        if (e.shiftKey && ai && q) { const url = stuffTheQueryIn(ai.url, q); if (url) go(url, e.metaKey || e.ctrlKey); return; }
        doTheDamnThing(active, e.metaKey || e.ctrlKey);
        return;
      }
      case "Tab": {
        const r = open && rows[active];
        if (!e.shiftKey && r && r.kind === "sugg") { e.preventDefault(); fineTakeTheSuggestion(r.text); }
        return;
      }
      case "Escape":
        e.preventDefault();
        if (open) openUpOrShutUp(false);
        else if (input.value) { input.value = ""; clearTimeout(timer); catchUpWithTyping(); }
        else input.blur();
        return;
    }
  });

  // clicking the bar keeps the cursor in it
  bar.addEventListener("mousedown", (e) => {
    if (engineBtn.contains(e.target)) return;
    if (e.target !== input) { e.preventDefault(); if (document.activeElement !== input) input.focus(); }
  });
  panel.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("pointermove", (e) => {
    const opt = e.target.closest(".search-opt");
    if (!opt) return;
    const i = +opt.dataset.i;
    if (i !== active) { active = i; userTouchedSomething = true; showWhereWeAre(false); }
  });
  list.addEventListener("click", (e) => {
    const opt = e.target.closest(".search-opt");
    if (opt) doTheDamnThing(+opt.dataset.i, e.metaKey || e.ctrlKey);
  });
  list.addEventListener("auxclick", (e) => {
    const opt = e.button === 1 && e.target.closest(".search-opt");
    if (opt) { e.preventDefault(); doTheDamnThing(+opt.dataset.i, true); }
  });
  bar.addEventListener("animationend", () => { delete root.dataset.going; });

  // "/" jumps to search
  const busyTypingLeaveMeAlone = (n) => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
  const areWeInADialog = (n) => n && n.closest && n.closest('dialog, [role="dialog"], [aria-modal="true"]');
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (busyTypingLeaveMeAlone(e.target) || busyTypingLeaveMeAlone(document.activeElement)) return;
    if (areWeInADialog(e.target) || areWeInADialog(document.activeElement) || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    focusSearch();
  });

  // came back with the Back button: start clean
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    delete root.dataset.going;
    input.value = "";
    sugg = { q: "", list: [] };
    cache.clear();
    freshenUp();
  });

  NT.on("settings", ({ path }) => {
    const s = NT.touches(path, "search"), p = NT.touches(path, "pins");
    if (s) switchEngine();
    if ((s || p) && open) freshenUp();
  });

  NT.on("answer", () => { if (open) freshenUp(); });

  switchEngine();
  catchUpWithTyping();
  root.dataset.focus = "false";
  root.dataset.open = "false";
  NT.search = { focus: focusSearch };

  // New tabs start here. focus.js sells its soul for this.
  // only if nothing else has the focus
  if (NT.isExt && window.NT_REOPENED && NT.get("search.focus") !== false) {
    const grabTheFocus = () => {
      const a = document.activeElement;
      if (!a || a === document.body || a === document.documentElement) input.focus({ preventScroll: true });
    };
    grabTheFocus();
    requestAnimationFrame(grabTheFocus);
    window.addEventListener("focus", grabTheFocus, { once: true });
  }
})();

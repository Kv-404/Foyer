/* Watch your money leave, live. Prices from Yahoo Finance, no key, no cookies.
   Every 15 s while you're looking, every 10 minutes when you're not. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const API = "https://query1.finance.yahoo.com/v7/finance/spark";
  const SEARCH = "https://query1.finance.yahoo.com/v1/finance/search";
  const QUOTE = "https://finance.yahoo.com/quote/";
  const LIVE_MS = 15e3, IDLE_MS = 10 * 60e3;
  NT.SYMBOL = /^[\^A-Z0-9][A-Z0-9.=\-^_&]{0,19}$/;
  const numberOrNothing = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const first = (...xs) => { for (const x of xs) { const n = numberOrNothing(x); if (n != null) return n; } return null; };
  const prettyPrice = (n, dp = 2) => n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const plusOrMinusPain = (n, dp) => (n > 0 ? "+" : n < 0 ? "−" : "") + prettyPrice(Math.abs(n), dp);
  const whatDoWeFollow = () => (NT.get("stocks.symbols") || []).filter((s) => typeof s === "string" && NT.SYMBOL.test(s)).slice(0, 30);
  /* our name for it, or the one you found it by */
  function whatDoWeCallIt(s) {
    const k = typeof NT_TICKERS === "object" ? NT_TICKERS.find((t) => t.s === s) : null;
    if (k) return k.name;
    const saved = NT.get("stocks.names");
    const n = saved && typeof saved === "object" && Object.prototype.hasOwnProperty.call(saved, s) ? saved[s] : "";
    return typeof n === "string" && n ? n : s;
  }
  NT.symbolName = whatDoWeCallIt;

  /* SEARCH BY NAME, because nobody knows "TMCV.NS" */
  const TYPES = { EQUITY: "Stock", ETF: "ETF", INDEX: "Index", CRYPTOCURRENCY: "Crypto", MUTUALFUND: "Fund", FUTURE: "Futures", CURRENCY: "Currency" };
  /* "TATA MOTORS LIMITED" → "Tata Motors". Stop yelling, Yahoo. */
  function stopYelling(name) {
    let n = String(name || "").replace(/\s+/g, " ").trim();
    if (n && n === n.toUpperCase() && /[A-Z]{3}/.test(n)) n = n.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
    return n.replace(/[,.]?\s+(limited|ltd\.?|inc\.?|corporation|corp\.?|plc|s\.?a\.?|ag|n\.?v\.?)$/i, "").slice(0, 40);
  }
  NT.findSymbols = async (text) => {
    const q = String(text || "").trim().slice(0, 60);
    if (q.length < 2) return [];
    const p = new URLSearchParams({ q, quotesCount: "10", newsCount: "0", listsCount: "0", enableFuzzyQuery: "true" });
    const j = await NT.fetchJSON(`${SEARCH}?${p}`, { timeout: 7000, maxBytes: 300_000 });
    const quotes = j && Array.isArray(j.quotes) ? j.quotes : [];
    return quotes
      .filter((x) => x && typeof x.symbol === "string" && NT.SYMBOL.test(x.symbol.toUpperCase()) && Object.prototype.hasOwnProperty.call(TYPES, x.quoteType))
      .map((x) => ({
        s: x.symbol.toUpperCase(),
        name: stopYelling(x.shortname || x.longname || x.symbol) || x.symbol,
        ex: String(x.exchDisp || x.exchange || "").slice(0, 24),
        type: TYPES[x.quoteType],
      }))
      .slice(0, 8);
  };

  /* PRICES */
  async function fetchThePain() {
    const list = whatDoWeFollow();
    const rows = [];
    for (let i = 0; i < list.length; i += 10) {
      const q = new URLSearchParams({ symbols: list.slice(i, i + 10).join(","), range: "1d", interval: "5m" });
      const j = await NT.fetchJSON(`${API}?${q}`, { timeout: 8000, maxBytes: 900_000 });
      const res = j && j.spark && Array.isArray(j.spark.result) ? j.spark.result : [];
      for (const r of res) {
        const resp = r && Array.isArray(r.response) ? r.response[0] : null;
        const m = resp && resp.meta;
        const price = numberOrNothing(m && m.regularMarketPrice);
        if (price == null) continue;
        const prev = first(m.previousClose, m.chartPreviousClose);
        // Yahoo's own change first, crypto counts 24 hours differently
        const change = first(m.regularMarketChange, prev != null ? price - prev : null);
        const pct = first(m.regularMarketChangePercent, change != null && prev ? (change / prev) * 100 : null);
        const quote = resp.indicators && Array.isArray(resp.indicators.quote) ? resp.indicators.quote[0] : null;
        const closes = (quote && Array.isArray(quote.close) ? quote.close : []).slice(-150).map(numberOrNothing).filter((v) => v != null);
        const at = (numberOrNothing(m.regularMarketTime) || 0) * 1000;
        rows.push({ s: String(r.symbol), price, change, pct, prev, closes, at, cur: typeof m.currency === "string" ? m.currency.slice(0, 4) : "" });
      }
    }
    if (list.length && !rows.length) throw new Error("no quotes");
    return { rows: list.map((s) => rows.find((r) => r.s === s)).filter(Boolean), t: Date.now() };
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  function drawTinyPanic(row) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 64 22");
    svg.setAttribute("class", "mkt-spark");
    svg.setAttribute("aria-hidden", "true");
    const pts = row.closes;
    if (pts.length < 2) return svg;
    const all = row.prev != null ? [...pts, row.prev] : pts;
    const lo = Math.min(...all), hi = Math.max(...all);
    const Y = (v) => (hi === lo ? 11 : 20 - ((v - lo) / (hi - lo)) * 18);
    const path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", pts.map((v, i) => `${i ? "L" : "M"}${((i / (pts.length - 1)) * 64).toFixed(1)} ${Y(v).toFixed(1)}`).join(""));
    path.setAttribute("class", "line");
    svg.append(path);
    return svg;
  }
  const upOrFucked = (r) => { const mv = r.pct != null ? r.pct : r.change; return mv == null || mv === 0 ? "flat" : mv > 0 ? "up" : "down"; };
  /* which prices moved, for the flash */
  let lastKnownDamage = new Map();
  function whoMoved(rows) {
    const out = new Map();
    for (const r of rows) {
      const p = lastKnownDamage.get(r.s);
      if (p != null && p !== r.price) out.set(r.s, r.price > p ? "up" : "down");
    }
    lastKnownDamage = new Map(rows.map((r) => [r.s, r.price]));
    return out;
  }

  let box = null, main = null, data = null, didYahooGhostUs = false, timer = 0, sheetOpen = false, whoJustMoved = new Map();
  let timesRejected = 0, sulkUntil = 0; // it said no, back off for a while

  /* THE BAR AT THE BOTTOM */
  const isTheBarOn = () => NT.get("sections.stocks") !== false && NT.get("stocks.bar") === true && whatDoWeFollow().length > 0;
  let tapeSig = "";
  const upDownArrowThing = (r) => (upOrFucked(r) === "up" ? "▲ " : upOrFucked(r) === "down" ? "▼ " : "") + (r.pct == null ? "" : prettyPrice(Math.abs(r.pct)) + "%");
  const makeOpenButton = () => { const b = NT.kit.btn("Markets", "tp-open", null); b.dataset.sheetOpen = "stocks"; return b; };
  function drawWallStreetCosplay() {
    const tape = NT.$("tape");
    if (!tape) return;
    const on = isTheBarOn(), ready = on && data && data.rows.length;
    tape.hidden = !on;
    document.documentElement.toggleAttribute("data-tape", !!on);
    if (!ready) { tapeSig = ""; tape.replaceChildren(...(on ? [makeOpenButton(), el("p", "tp-wait", didYahooGhostUs ? "Yahoo Finance didn't answer. Trying again shortly." : "Getting prices")] : [])); return; }
    // same list: only swap the numbers, or it jumps back to the start
    const sig = data.rows.map((r) => r.s).join(",") + "|" + data.rows.map((r) => whatDoWeCallIt(r.s)).join(",");
    if (sig === tapeSig) {
      for (const r of data.rows) {
        tape.querySelectorAll(`[data-s="${CSS.escape(r.s)}"]`).forEach((a) => {
          a.dataset.dir = upOrFucked(r);
          a.querySelector(".tp-p").textContent = prettyPrice(r.price);
          a.querySelector(".tp-c").textContent = upDownArrowThing(r);
          flashThatBastard(a, whoJustMoved.get(r.s));
        });
      }
      return;
    }
    tapeSig = sig;
    const run = () => data.rows.map((r) => {
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "tp-i");
      a.dataset.s = r.s;
      a.dataset.dir = upOrFucked(r);
      a.append(el("b", null, whatDoWeCallIt(r.s)), el("span", "tp-p", prettyPrice(r.price)), el("span", "tp-c", upDownArrowThing(r)));
      return a;
    });
    const track = el("div", "tp-track");
    const a = el("div", "tp-run"), b = el("div", "tp-run");
    a.append(...run()); b.append(...run());
    b.setAttribute("aria-hidden", "true");
    b.querySelectorAll("a").forEach((x) => { x.tabIndex = -1; });
    track.append(a, b);
    const win = el("div", "tp-win");
    win.append(track);
    tape.replaceChildren(makeOpenButton(), win);
    requestAnimationFrame(() => track.style.setProperty("--dur", Math.max(20, a.scrollWidth / 40) + "s"));
  }
  function flashThatBastard(node, dir) {
    if (!node || !dir) return;
    node.dataset.flash = "";
    void node.offsetWidth; // kick it so the animation restarts
    node.dataset.flash = dir;
  }

  /* THE PANEL */
  const K = NT.kit;
  function drawThePanel() {
    drawWallStreetCosplay();
    if (!main) return;
    const list = whatDoWeFollow(), edit = K.btn("+ Add a company, index or crypto", "ulink", () => { NT.sheet.close(); NT.settings.open("stocks"); });
    const head = K.title("Markets", data ? `Prices from ${NT.fmtTime(new Date(data.t))}.` : "");
    if (!list.length) { const p = K.say("Nothing to follow yet. "); edit.textContent = "Add companies, indices or crypto"; p.append(edit); main.replaceChildren(head, p); return; }
    if (!data) { main.replaceChildren(head, K.say(didYahooGhostUs ? "Yahoo Finance didn't answer. Trying again shortly." : "Getting prices.")); return; }
    const ul = K.rows(...data.rows.map((r) => {
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "rw-m", whatDoWeCallIt(r.s)), right = el("span", "rw-r mk-r"), price = el("span", "mk-price", prettyPrice(r.price)), ch = el("span", "mk-c", r.pct == null ? "" : plusOrMinusPain(r.pct) + "%"), li = K.line(a, right, "mk-row");
      ch.dataset.dir = right.dataset.dir = upOrFucked(r);
      right.append(drawTinyPanic(r), price, ch);
      a.title = `${r.s}${r.cur ? ", in " + r.cur : ""}${r.at ? ", last trade " + NT.fmtTime(new Date(r.at)) : ""}`;
      flashThatBastard(price, whoJustMoved.get(r.s));
      return li;
    }));
    const p = el("p", "sh-more");
    p.append(edit);
    main.replaceChildren(head, ul, p);
  }
  async function checkTheDamage(force, ttl) {
    if (!whatDoWeFollow().length) { data = null; drawThePanel(); return; }
    if (!force && Date.now() < sulkUntil) return;
    if (ttl == null) ttl = force ? 0 : IDLE_MS;
    const key = "wl." + whatDoWeFollow().join(",");
    // one tab fetches, the others read its copy
    const v = await NT.cached(key, ttl, async () => {
      try { const r = await fetchThePain(); timesRejected = 0; sulkUntil = 0; return r; }
      catch (e) { sulkUntil = Date.now() + Math.min(LIVE_MS * 2 ** ++timesRejected, 120e3); throw e; }
    }, (val, cached) => {
      if (key !== "wl." + whatDoWeFollow().join(",")) return; // list changed while loading, bin it
      if (val && Array.isArray(val.rows)) { whoJustMoved = whoMoved(val.rows); data = val; didYahooGhostUs = false; } else if (!data) didYahooGhostUs = true;
      drawThePanel();
      whoJustMoved = new Map(); // flash once, it's not a disco
      if (!cached) NT.store.prune("wl.", key);
    });
    if (key !== "wl." + whatDoWeFollow().join(",")) return;
    if (!v && !data) { didYahooGhostUs = true; drawThePanel(); }
  }
  /* fast while you're looking, slow when you're not */
  const isAnyoneStaring = () => document.visibilityState === "visible" && (sheetOpen || isTheBarOn());
  function checkAgainLater() {
    clearInterval(timer);
    const fast = isAnyoneStaring();
    timer = setInterval(() => checkTheDamage(false, fast ? LIVE_MS - 1500 : IDLE_MS), fast ? LIVE_MS : IDLE_MS);
    if (fast) checkTheDamage(false, LIVE_MS - 1500);
  }

  NT.register("stocks", {
    init() {
      box = NT.$("stocks");
      if (box) {
        main = el("div", "wl-main");
        box.replaceChildren(main, ...(NT.marketNews ? [NT.marketNews.mount()] : []));
      }
      drawThePanel();
      checkTheDamage(false);
      checkAgainLater();
      NT.on("sheet", ({ id, open }) => {
        if (id !== "stocks") return;
        sheetOpen = open;
        if (open && NT.marketNews) NT.marketNews.open();
        checkAgainLater();
      });
      document.addEventListener("visibilitychange", checkAgainLater);
      NT.on("page", checkAgainLater);
      NT.on("settings", ({ path }) => {
        if (path === "stocks.bar") { drawWallStreetCosplay(); checkAgainLater(); return; }
        if (path === "stocks.names") { tapeSig = ""; drawThePanel(); return; }
        if (NT.touches(path, "stocks")) { data = null; lastKnownDamage = new Map(); timesRejected = 0; sulkUntil = 0; checkTheDamage(false); checkAgainLater(); }
        if (NT.touches(path, "sections")) { drawWallStreetCosplay(); checkAgainLater(); }
      });
    },
    refresh: () => checkTheDamage(true),
  });
})();

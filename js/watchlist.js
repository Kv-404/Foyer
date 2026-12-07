/* Foyer — stock watchlist (section "stocks"), the Markets sheet and the ticker tape.
   Any Yahoo Finance symbol (AAPL, ^NSEI, TMCV.NS, BTC-USD, GC=F), from Yahoo Finance's public
   spark endpoint. No key, no cookies. Numbers only; rendered as text.
   Live: every 15 s while the page is visible and the sheet or the tape is showing; otherwise every
   10 minutes for the brief. Prices are as fresh as Yahoo has them (some exchanges are delayed).
   The sheet holds only what you chose to watch, then market news (news.js).
   NT.findSymbols(text) searches Yahoo Finance by company name, for Settings → Markets. */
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
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const first = (...xs) => { for (const x of xs) { const n = num(x); if (n != null) return n; } return null; };
  const fmt = (n, dp = 2) => n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const signed = (n, dp) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n), dp);
  const symbols = () => (NT.get("stocks.symbols") || []).filter((s) => typeof s === "string" && NT.SYMBOL.test(s)).slice(0, 30);
  /* a display name: the built-in list, then names saved when the symbol was found by search */
  function nameOf(s) {
    const k = typeof NT_TICKERS === "object" ? NT_TICKERS.find((t) => t.s === s) : null;
    if (k) return k.name;
    const saved = NT.get("stocks.names");
    const n = saved && typeof saved === "object" && Object.prototype.hasOwnProperty.call(saved, s) ? saved[s] : "";
    return typeof n === "string" && n ? n : s;
  }
  NT.symbolName = nameOf;

  /* ───────── search by name (Settings → Markets) ───────── */
  const TYPES = { EQUITY: "Stock", ETF: "ETF", INDEX: "Index", CRYPTOCURRENCY: "Crypto", MUTUALFUND: "Fund", FUTURE: "Futures", CURRENCY: "Currency" };
  /* "TATA MOTORS LIMITED" → "Tata Motors" */
  function tidy(name) {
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
        name: tidy(x.shortname || x.longname || x.symbol) || x.symbol,
        ex: String(x.exchDisp || x.exchange || "").slice(0, 24),
        type: TYPES[x.quoteType],
      }))
      .slice(0, 8);
  };

  /* ───────── quotes ───────── */
  async function load() {
    const list = symbols();
    const rows = [];
    for (let i = 0; i < list.length; i += 10) {
      const q = new URLSearchParams({ symbols: list.slice(i, i + 10).join(","), range: "1d", interval: "5m" });
      const j = await NT.fetchJSON(`${API}?${q}`, { timeout: 8000, maxBytes: 900_000 });
      const res = j && j.spark && Array.isArray(j.spark.result) ? j.spark.result : [];
      for (const r of res) {
        const resp = r && Array.isArray(r.response) ? r.response[0] : null;
        const m = resp && resp.meta;
        const price = num(m && m.regularMarketPrice);
        if (price == null) continue;
        const prev = first(m.previousClose, m.chartPreviousClose);
        // Yahoo's own figures first (crypto uses a rolling 24 h, not the chart's previous close)
        const change = first(m.regularMarketChange, prev != null ? price - prev : null);
        const pct = first(m.regularMarketChangePercent, change != null && prev ? (change / prev) * 100 : null);
        const quote = resp.indicators && Array.isArray(resp.indicators.quote) ? resp.indicators.quote[0] : null;
        const closes = (quote && Array.isArray(quote.close) ? quote.close : []).slice(-150).map(num).filter((v) => v != null);
        const at = (num(m.regularMarketTime) || 0) * 1000;
        rows.push({ s: String(r.symbol), price, change, pct, prev, closes, at, cur: typeof m.currency === "string" ? m.currency.slice(0, 4) : "" });
      }
    }
    if (list.length && !rows.length) throw new Error("no quotes");
    return { rows: list.map((s) => rows.find((r) => r.s === s)).filter(Boolean), t: Date.now() };
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  function spark(row) {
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
  const dirOf = (r) => { const mv = r.pct != null ? r.pct : r.change; return mv == null || mv === 0 ? "flat" : mv > 0 ? "up" : "down"; };
  /* which prices moved since the last update: "up" / "down" for a brief flash */
  let lastPrice = new Map();
  function moves(rows) {
    const out = new Map();
    for (const r of rows) {
      const p = lastPrice.get(r.s);
      if (p != null && p !== r.price) out.set(r.s, r.price > p ? "up" : "down");
    }
    lastPrice = new Map(rows.map((r) => [r.s, r.price]));
    return out;
  }

  let box = null, main = null, data = null, failed = false, timer = 0, sheetOpen = false, moved = new Map();
  let fails = 0, holdUntil = 0; // error backoff: skip polls until holdUntil

  /* ───────── ticker tape: a slow scrolling strip along the bottom edge ───────── */
  const tapeOn = () => NT.get("sections.stocks") !== false && NT.get("stocks.tape") !== false && symbols().length > 0;
  let tapeSig = "";
  const tapeChange = (r) => (dirOf(r) === "up" ? "▲ " : dirOf(r) === "down" ? "▼ " : "") + (r.pct == null ? "" : fmt(Math.abs(r.pct)) + "%");
  function renderTape() {
    const tape = NT.$("tape");
    if (!tape) return;
    const on = tapeOn() && data && data.rows.length;
    tape.hidden = !on;
    document.documentElement.toggleAttribute("data-tape", !!on);
    if (!on) { tapeSig = ""; return; }
    // same symbols: update the numbers in place, so the strip keeps scrolling without a jump
    const sig = data.rows.map((r) => r.s).join(",") + "|" + data.rows.map((r) => nameOf(r.s)).join(",");
    if (sig === tapeSig) {
      for (const r of data.rows) {
        tape.querySelectorAll(`[data-s="${CSS.escape(r.s)}"]`).forEach((a) => {
          a.dataset.dir = dirOf(r);
          a.querySelector(".tp-p").textContent = fmt(r.price);
          a.querySelector(".tp-c").textContent = tapeChange(r);
          flash(a, moved.get(r.s));
        });
      }
      return;
    }
    tapeSig = sig;
    const run = () => data.rows.map((r) => {
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "tp-i");
      a.dataset.s = r.s;
      a.dataset.dir = dirOf(r);
      a.append(el("b", null, nameOf(r.s)), el("span", "tp-p", fmt(r.price)), el("span", "tp-c", tapeChange(r)));
      return a;
    });
    const track = el("div", "tp-track");
    const a = el("div", "tp-run"), b = el("div", "tp-run");
    a.append(...run()); b.append(...run());
    b.setAttribute("aria-hidden", "true");
    b.querySelectorAll("a").forEach((x) => { x.tabIndex = -1; });
    track.append(a, b);
    tape.replaceChildren(track);
    requestAnimationFrame(() => track.style.setProperty("--dur", Math.max(20, a.scrollWidth / 40) + "s"));
  }
  function flash(node, dir) {
    if (!node || !dir) return;
    node.dataset.flash = "";
    void node.offsetWidth; // restart the animation
    node.dataset.flash = dir;
  }

  /* ───────── the sheet ───────── */
  /* 14:08:42 (or 2:08:42 PM): seconds show that prices are moving */
  const hms = (t) => {
    const d = new Date(t), sec = ":" + String(d.getSeconds()).padStart(2, "0"), f = NT.fmtTime(d);
    return f.includes(" ") ? f.replace(" ", sec + " ") : f + sec;
  };
  const statusDiv = (text) => { const d = el("div", "empty", text); d.setAttribute("role", "status"); return d; };
  const live = () => !!data && Date.now() - data.t < LIVE_MS * 3 && document.visibilityState === "visible";
  function render() {
    renderTape();
    if (!main) return;
    const head = el("div", "mkt-head");
    const state = el("span", "mkt-state");
    state.append(el("i", "mkt-dot"), el("span", "mkt-k", "Watchlist"));
    if (data) state.append(el("span", "mkt-when", (live() ? "Live · " : "Updated ") + hms(data.t)));
    main.dataset.live = String(live());
    const edit = el("button", "text-btn", symbols().length ? "Edit" : "Add companies");
    edit.type = "button";
    edit.onclick = () => { NT.sheet.close(); NT.settings && NT.settings.open("stocks"); };
    head.append(state, edit);
    if (!symbols().length) { main.replaceChildren(head, statusDiv("Add companies, indices or crypto by name in Settings → Markets.")); return; }
    if (!data) { main.replaceChildren(head, statusDiv(failed ? "Couldn't load quotes from Yahoo Finance." : "Loading quotes…")); return; }
    const grid = el("ol", "wl-grid");
    for (const r of data.rows) {
      const li = el("li", "mkt-i");
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "mkt-a");
      a.dataset.dir = dirOf(r);
      const top = el("span", "mkt-top");
      top.append(el("span", "mkt-n", nameOf(r.s)), el("span", "mkt-pct", r.pct == null ? "" : signed(r.pct) + "%"));
      const mid = el("span", "mkt-mid");
      const price = el("span", "mkt-p", fmt(r.price));
      mid.append(price, spark(r));
      a.append(top, mid, el("span", "mkt-ch", `${r.s}${r.cur ? " · " + r.cur : ""}`));
      a.title = `${nameOf(r.s)} · ${r.s}${r.at ? " · last trade " + NT.fmtTime(new Date(r.at)) : ""}`;
      li.append(a);
      grid.append(li);
      flash(price, moved.get(r.s));
    }
    main.replaceChildren(head, grid);
  }
  async function refresh(force, ttl) {
    if (!symbols().length) { data = null; render(); NT.report("stocks", null); return; }
    if (!force && Date.now() < holdUntil) return;
    if (ttl == null) ttl = force ? 0 : IDLE_MS;
    const key = "wl." + symbols().join(",");
    // NT.cached reads the shared localStorage copy, so a tab that fetched within ttl makes the others skip the request
    const v = await NT.cached(key, ttl, async () => {
      try { const r = await load(); fails = 0; holdUntil = 0; return r; }
      catch (e) { holdUntil = Date.now() + Math.min(LIVE_MS * 2 ** ++fails, 120e3); throw e; }
    }, (val, cached) => {
      if (key !== "wl." + symbols().join(",")) return; // symbols changed while this was in flight
      if (val && Array.isArray(val.rows)) { moved = moves(val.rows); data = val; failed = false; } else if (!data) failed = true;
      render();
      moved = new Map(); // flash once
      if (!cached) NT.store.prune("wl.", key);
    });
    if (key !== "wl." + symbols().join(",")) return;
    if (!v && !data) { failed = true; render(); }
    if (data) NT.report("stocks", { rows: data.rows.slice(0, 4).map((r) => ({ name: nameOf(r.s), pct: r.pct })) });
  }
  /* fast while something on screen shows prices, slow otherwise */
  const watching = () => document.visibilityState === "visible" && (sheetOpen || tapeOn());
  function schedule() {
    clearInterval(timer);
    const fast = watching();
    timer = setInterval(() => refresh(false, fast ? LIVE_MS - 1500 : IDLE_MS), fast ? LIVE_MS : IDLE_MS);
    if (fast) refresh(false, LIVE_MS - 1500);
  }

  NT.register("stocks", {
    init() {
      box = NT.$("stocks");
      if (box) {
        main = el("div", "wl-main");
        const news = NT.marketNews ? NT.marketNews.mount() : null;
        box.replaceChildren(main, ...(news ? [news] : []));
      }
      render();
      refresh(false);
      schedule();
      NT.on("sheet", ({ id, open }) => {
        if (id !== "stocks") return;
        sheetOpen = open;
        schedule();
        if (open && NT.marketNews) NT.marketNews.load(false);
      });
      document.addEventListener("visibilitychange", schedule);
      NT.on("settings", ({ path }) => {
        if (path === "stocks.tape") { renderTape(); schedule(); return; }
        if (path === "stocks.names") { tapeSig = ""; render(); return; }
        if (NT.touches(path, "stocks")) { data = null; lastPrice = new Map(); fails = 0; holdUntil = 0; refresh(false); schedule(); }
        if (NT.touches(path, "sections")) { renderTape(); schedule(); }
      });
    },
    refresh: () => refresh(true),
  });
})();

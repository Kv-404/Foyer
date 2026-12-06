/* Foyer — stock watchlist (section "stocks").
   Any Yahoo Finance symbol (AAPL, ^NSEI, RELIANCE.NS, BTC-USD, GC=F), from the same public spark
   endpoint as markets.js. No key, no cookies. Numbers only; rendered as text.
   Refreshed every minute while the sheet is open, otherwise every 10 minutes for the brief. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const API = "https://query1.finance.yahoo.com/v7/finance/spark";
  const QUOTE = "https://finance.yahoo.com/quote/";
  NT.SYMBOL = /^[\^A-Z0-9][A-Z0-9.=\-^]{0,19}$/;
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const first = (...xs) => { for (const x of xs) { const n = num(x); if (n != null) return n; } return null; };
  const fmt = (n, dp = 2) => n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const signed = (n, dp) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n), dp);
  const known = (s) => (typeof NT_TICKERS === "object" ? NT_TICKERS.find((t) => t.s === s) : null);
  const symbols = () => (NT.get("stocks.symbols") || []).filter((s) => typeof s === "string" && NT.SYMBOL.test(s)).slice(0, 30);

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
        rows.push({ s: String(r.symbol), price, change, pct, prev, closes, cur: typeof m.currency === "string" ? m.currency.slice(0, 4) : "" });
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

  let box = null, data = null, failed = false, timer = 0, sheetOpen = false;

  /* ───────── ticker tape: a slow scrolling strip along the bottom edge ───────── */
  const tapeOn = () => NT.get("sections.stocks") !== false && NT.get("stocks.tape") !== false && symbols().length > 0;
  function renderTape() {
    const tape = NT.$("tape");
    if (!tape) return;
    const on = tapeOn() && data && data.rows.length;
    tape.hidden = !on;
    document.documentElement.toggleAttribute("data-tape", !!on);
    if (!on) return;
    const run = () => data.rows.map((r) => {
      const k = known(r.s);
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "tp-i");
      const mv = r.pct != null ? r.pct : r.change;
      a.dataset.dir = mv == null || mv === 0 ? "flat" : mv > 0 ? "up" : "down";
      a.append(el("b", null, k ? k.name : r.s), el("span", "tp-p", fmt(r.price)),
        el("span", "tp-c", (mv > 0 ? "▲ " : mv < 0 ? "▼ " : "") + (r.pct == null ? "" : fmt(Math.abs(r.pct)) + "%")));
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

  function render() {
    renderTape();
    if (!box) return;
    const head = el("div", "mkt-head");
    const state = el("span", "mkt-state");
    state.append(el("span", "mkt-k", "Watchlist"));
    if (data) state.append(el("span", "mkt-when", "Updated " + NT.fmtTime(new Date(data.t))));
    const edit = el("button", "text-btn", symbols().length ? "Edit" : "Add symbols");
    edit.type = "button";
    edit.onclick = () => { NT.sheet.close(); NT.settings && NT.settings.open("stocks"); };
    head.append(state, edit);
    if (!symbols().length) { box.replaceChildren(head, el("div", "empty", "Add symbols like AAPL, ^NSEI or BTC-USD in Settings → Markets.")); return; }
    if (!data) { box.replaceChildren(head, el("div", "empty", failed ? "Couldn't load quotes from Yahoo Finance." : "Loading quotes…")); return; }
    const grid = el("ol", "wl-grid");
    for (const r of data.rows) {
      const k = known(r.s);
      const li = el("li", "mkt-i");
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "mkt-a");
      const mv = r.pct != null ? r.pct : r.change;
      a.dataset.dir = mv == null || mv === 0 ? "flat" : mv > 0 ? "up" : "down";
      const top = el("span", "mkt-top");
      top.append(el("span", "mkt-n", k ? k.name : r.s), el("span", "mkt-pct", r.pct == null ? "" : signed(r.pct) + "%"));
      const mid = el("span", "mkt-mid");
      mid.append(el("span", "mkt-p", fmt(r.price)), spark(r));
      a.append(top, mid, el("span", "mkt-ch", `${r.s}${r.cur ? " · " + r.cur : ""}`));
      li.append(a);
      grid.append(li);
    }
    box.replaceChildren(head, grid);
  }
  async function refresh(force) {
    if (!symbols().length) { data = null; render(); NT.report("stocks", null); return; }
    const ttl = force ? 0 : sheetOpen ? 55e3 : tapeOn() ? 110e3 : 10 * 60e3;
    const key = "wl." + symbols().join(",");
    const v = await NT.cached(key, ttl, load, (val) => {
      if (val && Array.isArray(val.rows)) { data = val; failed = false; } else if (!data) failed = true;
      render();
    });
    if (!v && !data) { failed = true; render(); }
    if (data) NT.report("stocks", { rows: data.rows.slice(0, 4).map((r) => ({ name: (known(r.s) || {}).name || r.s, pct: r.pct })) });
  }
  function schedule() {
    clearInterval(timer);
    timer = setInterval(() => refresh(false), sheetOpen ? 60e3 : tapeOn() ? 2 * 60e3 : 10 * 60e3);
  }

  NT.register("stocks", {
    init() {
      box = NT.$("stocks");
      render();
      refresh(false);
      schedule();
      NT.on("sheet", ({ id, open }) => { if (id === "stocks") { sheetOpen = open; schedule(); if (open) refresh(false); } });
      NT.on("settings", ({ path }) => {
        if (path === "stocks.tape") { renderTape(); schedule(); return; }
        if (NT.touches(path, "stocks")) { data = null; refresh(false); }
        if (NT.touches(path, "sections")) renderTape();
      });
    },
    refresh: () => refresh(true),
  });
})();

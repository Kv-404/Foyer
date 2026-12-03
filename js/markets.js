/* Foyer — Indian market strip, above the Markets news (news.js decides when it shows).
   Sensex, Nifty 50, Bank Nifty, Nifty IT, Nifty Midcap 100 and India VIX, from Yahoo Finance's public
   chart data (no key; like every Foyer request, no cookies are sent).
   While NSE/BSE are open (09:15–15:30 IST, Mon–Fri) it is live: refreshed every 30 s, but only while
   the strip is on screen. Otherwise it shows the last close, checked every 30 minutes.
   Remote data is numbers only; everything is rendered as text. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;

  const API = "https://query1.finance.yahoo.com/v7/finance/spark";
  const QUOTE = "https://finance.yahoo.com/quote/";
  const LIST = [
    { s: "^BSESN", name: "Sensex" },
    { s: "^NSEI", name: "Nifty 50" },
    { s: "^NSEBANK", name: "Bank Nifty" },
    { s: "^CNXIT", name: "Nifty IT" },
    { s: "NIFTY_MIDCAP_100.NS", name: "Midcap 100" },
    { s: "^INDIAVIX", name: "India VIX" },
  ];
  const KEY = "mkt.in";
  const LIVE_EVERY = 30e3;          // poll while open and on screen
  const OPEN_TTL = 25e3;            // cache age that still counts as fresh while open
  const CLOSED_TTL = 30 * 60e3;     // while closed
  const IST = 5.5 * 3600e3;
  const OPEN_MIN = 9 * 60 + 15, CLOSE_MIN = 15 * 60 + 30;

  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const first = (...xs) => { for (const x of xs) { const n = num(x); if (n != null) return n; } return null; };
  const fmt = (n, dp = 2) => n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const signed = (n, dp) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n), dp);

  /* IST wall clock, whatever the machine's zone */
  function ist(t = Date.now()) {
    const d = new Date(t + IST);
    return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  const inSession = (t) => { const { day, min } = ist(t); return day >= 1 && day <= 5 && min >= OPEN_MIN && min < CLOSE_MIN; };
  /* open = inside trading hours AND the exchange has printed recently (holidays print nothing) */
  const isLive = (q) => !!q && inSession(Date.now()) && Date.now() - q.t < 12 * 60e3;

  /* ───────── data ───────── */
  async function load() {
    const q = new URLSearchParams({ symbols: LIST.map((x) => x.s).join(","), range: "1d", interval: "5m" });
    const j = await NT.fetchJSON(`${API}?${q}`, { timeout: 8000, maxBytes: 600_000 });
    const res = j && j.spark && Array.isArray(j.spark.result) ? j.spark.result : [];
    const rows = [];
    let t = 0;
    for (const def of LIST) {
      const r = res.find((x) => x && x.symbol === def.s);
      const resp = r && Array.isArray(r.response) ? r.response[0] : null;
      const m = resp && resp.meta;
      const price = num(m && m.regularMarketPrice);
      if (price == null) continue;
      const prevRaw = first(m.previousClose, m.regularMarketPreviousClose, m.chartPreviousClose);
      let change = first(m.regularMarketChange, m.fulldayChange);
      if (change == null && prevRaw != null) change = price - prevRaw;
      const prev = change != null ? price - change : prevRaw;
      let pct = first(m.regularMarketChangePercent, m.fulldayChangePercent);
      if (pct == null && change != null && prev) pct = (change / prev) * 100;
      const quote = resp.indicators && Array.isArray(resp.indicators.quote) ? resp.indicators.quote[0] : null;
      const closes = (quote && Array.isArray(quote.close) ? quote.close : []).slice(-150).map(num).filter((v) => v != null);
      const at = (num(m.regularMarketTime) || 0) * 1000;
      if (at > t) t = at;
      rows.push({ s: def.s, price, change, pct, prev, closes });
    }
    if (!rows.length) throw new Error("no quotes");
    return { rows, t };
  }

  /* ───────── view ───────── */
  let box = null, head = null, list = null, wanted = false, sheetOpen = false, timer = 0, data = null, failed = false, busy = false;

  const SVGNS = "http://www.w3.org/2000/svg";
  function spark(row) {
    const pts = row.closes;
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 64 22");
    svg.setAttribute("class", "mkt-spark");
    svg.setAttribute("aria-hidden", "true");
    if (pts.length < 2) return svg;
    const all = row.prev != null ? [...pts, row.prev] : pts;
    const lo = Math.min(...all), hi = Math.max(...all);
    const Y = (v) => (hi === lo ? 11 : 20 - ((v - lo) / (hi - lo)) * 18);
    // a full session is 75 five-minute bars; an unfinished day draws only as far as it has got
    const span = Math.max(pts.length - 1, 74);
    const d = pts.map((v, i) => `${i ? "L" : "M"}${((i / span) * 64).toFixed(1)} ${Y(v).toFixed(1)}`).join("");
    if (row.prev != null) {
      const base = document.createElementNS(SVGNS, "line");
      base.setAttribute("x1", "0"); base.setAttribute("x2", "64");
      base.setAttribute("y1", Y(row.prev).toFixed(1)); base.setAttribute("y2", Y(row.prev).toFixed(1));
      base.setAttribute("class", "base");
      svg.append(base);
    }
    const path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", "line");
    svg.append(path);
    return svg;
  }

  function render() {
    if (!box) return;
    const live = data && isLive(data);
    box.dataset.live = String(!!live);
    // head: state on the left, where from on the right
    const state = el("span", "mkt-state");
    state.append(el("i", "mkt-dot"), el("span", "mkt-k", "Indian markets"));
    let when = "";
    if (data) when = live ? `Live · ${NT.fmtTime(new Date(data.t))}` : `Closed · as of ${closedWhen(data.t)}`;
    else if (failed) when = "Unavailable";
    if (when) state.append(el("span", "mkt-when", when));
    const src = NT.link("https://finance.yahoo.com/markets/world-indices/", "mkt-src", "Yahoo Finance");
    head.replaceChildren(state, src);

    if (!data) {
      list.replaceChildren(...LIST.map(() => { const li = el("li", "mkt-i is-sk"); li.append(el("span", "shimmer mkt-sk-a"), el("span", "shimmer mkt-sk-b")); return li; }));
      if (failed) list.replaceChildren(el("li", "mkt-fail", "Couldn't load market data. It comes from Yahoo Finance; check your connection or Foyer's site access."));
      return;
    }
    list.replaceChildren(...data.rows.map((r) => {
      const def = LIST.find((x) => x.s === r.s);
      const li = el("li", "mkt-i");
      const a = NT.link(QUOTE + encodeURIComponent(r.s), "mkt-a");
      const dir = r.change == null ? "flat" : r.change > 0 ? "up" : r.change < 0 ? "down" : "flat";
      a.dataset.dir = dir;
      const top = el("span", "mkt-top");
      top.append(el("span", "mkt-n", def ? def.name : r.s), el("span", "mkt-pct", r.pct == null ? "" : signed(r.pct) + "%"));
      const mid = el("span", "mkt-mid");
      mid.append(el("span", "mkt-p", fmt(r.price)), spark(r));
      const ch = el("span", "mkt-ch", r.change == null ? "" : signed(r.change));
      a.append(top, mid, ch);
      a.setAttribute("aria-label", `${def ? def.name : r.s}: ${fmt(r.price)}${r.change != null ? `, ${r.change >= 0 ? "up" : "down"} ${fmt(Math.abs(r.change))} (${fmt(Math.abs(r.pct || 0))}%)` : ""}`);
      li.append(a);
      return li;
    }));
  }
  function closedWhen(t) {
    if (!t) return "last close";
    const d = new Date(t);
    const sameDay = new Date().toDateString() === d.toDateString();
    return sameDay ? NT.fmtTime(d) : `${d.toLocaleDateString("en", { weekday: "short" })} ${NT.fmtTime(d)}`;
  }

  /* ───────── refresh loop: only while the strip is on screen ───────── */
  const onScreen = () => wanted && sheetOpen && document.visibilityState === "visible";
  async function refresh(force) {
    if (busy) return;
    busy = true;
    const ttl = force ? 0 : inSession(Date.now()) ? OPEN_TTL : CLOSED_TTL;
    try {
      const v = await NT.cached(KEY, ttl, load, (val) => {
        if (val && Array.isArray(val.rows)) { data = val; failed = false; } else if (!data) failed = true;
        render();
      });
      if (!v && !data) { failed = true; render(); }
    } finally { busy = false; }
  }
  function schedule() {
    clearInterval(timer);
    timer = 0;
    if (!onScreen()) return;
    refresh(false);
    timer = setInterval(() => { if (onScreen() && (inSession(Date.now()) || (data && isLive(data)))) refresh(true); }, LIVE_EVERY);
  }

  function mount() {
    if (box) return box;
    box = el("section", "news-mkt");
    box.setAttribute("aria-label", "Indian market indices");
    box.hidden = true;
    head = el("div", "mkt-head");
    list = el("ol", "mkt-row");
    box.append(head, list);
    const c = NT.store.get("c." + KEY);
    if (c && c.v && Array.isArray(c.v.rows)) data = c.v;
    render();
    NT.on("sheet", ({ id, open }) => { if (id === "news") { sheetOpen = open; schedule(); } });
    document.addEventListener("visibilitychange", schedule);
    NT.on("settings", ({ path }) => { if (NT.touches(path, "appearance.hour12") && wanted) render(); });
    return box;
  }
  /* news.js: on when the Markets tab (all regions or India) is showing */
  function show(on) {
    if (!box) return;
    wanted = !!on;
    box.hidden = !wanted;
    schedule();
  }

  NT.markets = { mount, show, refresh: () => (wanted ? refresh(true) : null) };
})();

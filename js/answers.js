/* Quick answers for the search bar: sums, units, money.
   Does the maths itself, because our CSP bans eval, and so should you. Sums and units never leave this computer. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;

  /* SUMS: a tiny calculator that reads left to right like you were taught */
  function doTheSum(text) {
    let s = text.replace(/=\s*$/, "").replace(/[×✕]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/(\d)\s*[xX]\s*(?=[\d(.])/g, "$1*").replace(/(\d),(?=\d{2,3}(?!\d))/g, "$1");
    s = s.replace(/%\s*of\b/gi, "%*").trim();
    if (!/\d/.test(s) || !/^[\d\s.+\-*/^%()]*$/.test(s.replace(/sqrt|pi/gi, "")) || !/[+\-*/^%]|sqrt/i.test(s.replace(/^\s*-/, ""))) return null;
    // dates, phone numbers and 24/7 are not sums
    if (/^\d{1,4}([-/])\d{1,2}\1\d{1,4}$/.test(s) || /^\+?[\d\s-]{7,}$/.test(s) && !/\s-\s|\+\s*\d+\s*$/.test(s) || /^(24\/7|9\/11|50\/50)$/.test(s)) return null;
    const t = s.match(/\d+\.?\d*|\.\d+|sqrt|pi|[+\-*/^%()]/gi) || [];
    let i = 0;
    const eat = (x) => (t[i] === x ? (i++, true) : false);
    // each returns { v, pc }: pc marks a bare percentage, so 240 + 15% means what you think it means
    const atom = () => {
      const x = t[i++];
      if (x === undefined) throw 0;
      if (x === "(") { const r = sum(); if (!eat(")") && i < t.length) throw 0; return { v: r.v }; }
      if (/^sqrt$/i.test(x)) return { v: Math.sqrt(atom().v) };
      if (/^pi$/i.test(x)) return { v: Math.PI };
      if (!/^[\d.]/.test(x)) throw 0;
      return { v: parseFloat(x) };
    };
    const post = () => { let r = atom(); while (t[i] === "%" ) { i++; r = { v: r.v / 100, pc: true }; } return r; };
    const pow = () => { const r = post(); return eat("^") ? { v: r.v ** sign().v } : r; };
    const sign = () => (eat("-") ? { v: -sign().v } : eat("+") ? sign() : pow());
    const mul = () => { let r = sign(); for (;;) { if (eat("*")) r = { v: r.v * sign().v }; else if (eat("/")) r = { v: r.v / sign().v }; else return r; } };
    function sum() { let r = mul(); for (;;) { const op = t[i]; if (op !== "+" && op !== "-") return r; i++; const b = mul(), x = b.pc ? r.v * b.v : b.v; r = { v: op === "+" ? r.v + x : r.v - x }; } }
    try { const r = sum(); return i === t.length && Number.isFinite(r.v) ? r.v : null; } catch { return null; }
  }

  /* UNITS: [kind, how many of the base unit, short name, other spellings] */
  const U = {
    km: ["len", 1000, "km", "kilometre kilometer kilometres kilometers kms"], m: ["len", 1, "m", "metre meter metres meters"], cm: ["len", 0.01, "cm", "centimetre centimeter centimetres centimeters cms"], mm: ["len", 0.001, "mm", "millimetre millimeter millimetres millimeters"],
    mi: ["len", 1609.344, "miles", "mile miles"], yd: ["len", 0.9144, "yards", "yard yards yds"], ft: ["len", 0.3048, "ft", "foot feet"], in: ["len", 0.0254, "in", "inch inches"],
    kg: ["mass", 1, "kg", "kilo kilos kilogram kilograms kgs"], g: ["mass", 0.001, "g", "gram grams"], lb: ["mass", 0.45359237, "lb", "lbs pound pounds"], oz: ["mass", 0.028349523125, "oz", "ounce ounces"], st: ["mass", 6.35029318, "st", "stone stones"], t: ["mass", 1000, "tonnes", "tonne tonnes"],
    l: ["vol", 1, "litres", "litre liter litres liters"], ml: ["vol", 0.001, "ml", "millilitre milliliter millilitres milliliters"], gal: ["vol", 3.785411784, "US gallons", "gallon gallons"], cup: ["vol", 0.2365882365, "US cups", "cups"], tbsp: ["vol", 0.01478676478125, "tbsp", "tablespoon tablespoons"], tsp: ["vol", 0.00492892159375, "tsp", "teaspoon teaspoons"], pint: ["vol", 0.473176473, "US pints", "pints pt"],
    kmh: ["speed", 1, "km/h", "km/h kph kmph"], mph: ["speed", 1.609344, "mph", "mi/h"], knot: ["speed", 1.852, "knots", "knots kn"],
    c: ["temp", 0, "\u00b0C", "\u00b0c celsius centigrade"], f: ["temp", 0, "\u00b0F", "\u00b0f fahrenheit"],
    kb: ["data", 1e3, "KB", "kilobyte kilobytes"], mb: ["data", 1e6, "MB", "megabyte megabytes"], gb: ["data", 1e9, "GB", "gigabyte gigabytes"], tb: ["data", 1e12, "TB", "terabyte terabytes"],
    min: ["time", 60, "minutes", "mins minute minutes"], hr: ["time", 3600, "hours", "hour hours hrs"], day: ["time", 86400, "days", "days"], week: ["time", 604800, "weeks", "weeks wk"], sec: ["time", 1, "seconds", "secs second seconds"],
    acre: ["area", 4046.8564224, "acres", "acres"], hectare: ["area", 10000, "hectares", "hectares ha"], sqft: ["area", 0.09290304, "sq ft", "ft2 ft\u00b2"], sqm: ["area", 1, "sq m", "m2 m\u00b2"],
  };
  const unitNames = new Map();
  for (const [k, u] of Object.entries(U)) for (const n of [k, ...u[3].split(" ")]) unitNames.set(n, k);
  /* no "in ..."? These get the obvious one. */
  const OBVIOUS = { km: "mi", mi: "km", cm: "in", in: "cm", ft: "m", kg: "lb", lb: "kg", oz: "g", st: "kg", c: "f", f: "c", kmh: "mph", mph: "kmh", gal: "l", acre: "hectare", hectare: "acre", sqft: "sqm", sqm: "sqft" };
  const squash = (s) => s.replace(/\bsq(?:uare)?\.?\s*(ft|feet|foot|m|met(?:re|er)s?)\b/g, (_, x) => (x[0] === "f" ? "sqft" : "sqm"));
  const convert = (n, a, b) => (U[a][0] === "temp" ? (a === b ? n : a === "c" ? n * 1.8 + 32 : (n - 32) / 1.8) : (n * U[a][1]) / U[b][1]);

  /* MONEY */
  const CASH = { USD: "$ us$ usd dollar dollars bucks", EUR: "\u20ac eur euro euros", GBP: "\u00a3 gbp quid sterling pound pounds", INR: "\u20b9 inr rs rupee rupees", JPY: "\u00a5 jpy yen", CNY: "cny rmb yuan", AED: "aed dirham dirhams", CAD: "cad", AUD: "aud", NZD: "nzd", SGD: "sgd", HKD: "hkd", CHF: "chf franc francs", KRW: "\u20a9 krw won", IDR: "idr rupiah", PKR: "pkr", PHP: "php", NGN: "\u20a6 ngn naira", ZAR: "zar rand", BRL: "brl real reais", MXN: "mxn", SEK: "sek", NOK: "nok", DKK: "dkk", PLN: "pln zloty", TRY: "try lira", THB: "thb baht", MYR: "myr ringgit", SAR: "sar riyal", BDT: "bdt taka", LKR: "lkr", NPR: "npr", VND: "vnd dong", RUB: "rub" };
  const cashNames = new Map();
  for (const [k, v] of Object.entries(CASH)) for (const n of v.split(" ")) cashNames.set(n, k);
  const homeCash = () => { const c = typeof NT_COUNTRIES === "object" && NT_COUNTRIES[NT.guessCountry()]; return (c && c.cash) || ""; };
  /* Yahoo only hears which two currencies, never how much. An hour old is fine, you're not a bank. */
  const rates = new Map();
  function whatsItWorth(a, b) {
    const k = `${a}${b}`, had = rates.get(k) || (NT.store.get("c.fx." + k) || {}).v;
    if (!rates.has(k)) {
      rates.set(k, had || 0);
      NT.cached("fx." + k, 36e5, async () => {
        const j = await NT.fetchJSON(`https://query1.finance.yahoo.com/v7/finance/spark?${new URLSearchParams({ symbols: k + "=X", range: "1d", interval: "1d" })}`, { timeout: 7000, maxBytes: 200_000 });
        const v = (((((j || {}).spark || {}).result || [])[0] || {}).response || [])[0];
        const r = Number(v && v.meta && v.meta.regularMarketPrice);
        if (!(r > 0)) throw new Error("no rate");
        return r;
      }, (v) => { if (v > 0 && rates.get(k) !== v) { rates.set(k, v); NT.emit("answer"); } });
    }
    return had || rates.get(k) || 0;
  }

  const nice = (v, d) => { const n = Math.abs(v); return Number(v.toPrecision(12)).toLocaleString(undefined, { maximumFractionDigits: d ?? (n >= 1000 ? 2 : n >= 1 ? 4 : 8) }); };
  const money = (v, c) => { try { return v.toLocaleString(undefined, { style: "currency", currency: c, maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2 }); } catch { return `${nice(v, 2)} ${c}`; } };
  const N = "(-?\\d[\\d,]*(?:\\.\\d+)?|-?\\.\\d+)";
  const toN = (s) => parseFloat(s.replace(/,/g, ""));

  /* → { big, small, copy } or null. small says what was understood, so nobody trusts a wrong guess. */
  NT.answer = (raw) => {
    const q = String(raw || "").trim();
    if (!q || q.length > 80 || !/\d/.test(q)) return null;
    const v = doTheSum(q);
    if (v != null) return { big: nice(v), small: q.replace(/\s*=\s*$/, "") + " =", copy: String(Number(v.toPrecision(12))) };
    const s = squash(q.toLowerCase()).replace(/\s+/g, " ").replace(/^(?:convert|what is|what's|how much is) /, "").replace(/\?$/, "").trim();
    // 5'10" and 5 ft 10 in
    let m = s.match(/^(\d+) ?(?:'|\u2019|ft|feet|foot) ?(\d+(?:\.\d+)?) ?(?:"|\u201d|''|in|inch|inches)?(?: (?:in|to) (.+))?$/);
    if (m) { const to = m[3] ? unitNames.get(m[3]) : "cm"; if (to && U[to][0] === "len") { const x = convert(toN(m[1]) * 12 + toN(m[2]), "in", to); return { big: `${nice(x, 2)} ${U[to][2]}`, small: `${m[1]} ft ${m[2]} in`, copy: nice(x, 2) }; } }
    m = s.match(new RegExp(`^${N} ?([^\\d\\s,.]+|km/h|m2|ft2)(?: (?:in|to|as|into) ([^\\d\\s]+|km/h|m2|ft2))?$`)) || (s.match(new RegExp(`^([$\u20ac\u00a3\u20b9\u00a5\u20a9\u20a6]|us\\$|rs\\.?) ?${N}(?: (?:in|to|as|into) (\\S+))?$`)) || []).map((x, i, a) => (i === 1 ? a[2] : i === 2 ? String(a[1]).replace(".", "") : x));
    if (!m || !m.length) return null;
    const n = toN(m[1]), a = unitNames.get(m[2]), b = m[3] ? unitNames.get(m[3]) : OBVIOUS[a], ca = cashNames.get(m[2]), cb = m[3] ? cashNames.get(m[3]) : ca && ca !== homeCash() ? homeCash() : ca === "USD" ? "" : "USD";
    if (a && b && a !== b && U[a][0] === U[b][0]) {
      const x = convert(n, a, b), inch = Math.round(x * 12 * 10) / 10, tall = b === "ft" && x > 1 && x < 10; // nobody is 5.91 feet tall
      return { big: tall ? `${Math.floor(inch / 12)} ft ${nice(inch % 12, 1)} in` : `${nice(x, U[a][0] === "temp" ? 1 : Math.abs(x) >= 1 ? 2 : 4)} ${U[b][2]}`.replace(" \u00b0", "\u00b0"), small: `${nice(n)} ${U[a][2]}`.replace(" \u00b0", "\u00b0"), copy: nice(x) };
    }
    if (ca && cb && ca !== cb && (m[3] || !a)) {
      const r = whatsItWorth(ca, cb);
      return r ? { big: money(n * r, cb), small: money(n, ca), copy: String(Math.round(n * r * 100) / 100), from: "Rate from Yahoo Finance" } : { big: "", small: money(n, ca), wait: true };
    }
    return null;
  };
  /* true when we answered it ourselves, so the search engine doesn't need to hear about it while you type */
  NT.answer.handled = (q) => !!NT.answer(q);
})();

/* Foyer — weather.
   Renders the hero chip (#weather-mini) and the weather sheet (#weather, opened by app.js).
   Forecast: Open-Meteo (default, no key) or AccuWeather (the user's own key).
   Air quality: CAMS model via Open-Meteo (default) or the nearest WAQI station (the user's own token).
   Place name / IP fallback: BigDataCloud.
   Privacy: coordinates are rounded to 2 decimals (~1 km) unless weather.precise is on.
   Keys/tokens live in settings only; they are never logged and never shown in errors.
   Exposes NT.weather.searchCity(query) and NT.weather.status() for the settings panel. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;

  /* ───────── constants ───────── */
  const API = {
    forecast: "https://api.open-meteo.com/v1/forecast",
    air: "https://air-quality-api.open-meteo.com/v1/air-quality",
    geocode: "https://geocoding-api.open-meteo.com/v1/search",
    reverse: "https://api.bigdatacloud.net/data/reverse-geocode-client",
    waqi: "https://api.waqi.info/feed/",
    aw: "https://dataservice.accuweather.com/",
  };
  const LINKS = { openmeteo: "https://open-meteo.com/", accuweather: "https://www.accuweather.com/", cams: "https://open-meteo.com/en/docs/air-quality-api", waqi: "https://aqicn.org/" };
  const F_CURRENT = ["temperature_2m", "apparent_temperature", "relative_humidity_2m", "dew_point_2m", "weather_code", "is_day",
    "cloud_cover", "pressure_msl", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "visibility", "uv_index"];
  const F_HOURLY = ["temperature_2m", "precipitation_probability", "weather_code", "is_day", "uv_index"];
  const F_DAILY = ["weather_code", "temperature_2m_max", "temperature_2m_min", "sunrise", "sunset", "daylight_duration",
    "uv_index_max", "precipitation_probability_max"];
  const STR_KEYS = ["time", "sunrise", "sunset"];
  const MIN = 60e3, HOUR = 3600e3;
  const TTL = { wx: 15 * MIN, air: 20 * MIN, loc: 6 * HOUR, awCur: 45 * MIN, awHr: 3 * HOUR, awDay: 6 * HOUR, awQuota: HOUR, prune: 12 * HOUR };
  const HOURS = 12;                                  // hourly strip length
  const CURVE_H = 58, Y_TOP = 22, Y_BOT = 50;        // hourly curve geometry, px
  const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;            // same rule as settings.js
  const V = 2;                                       // cache shape version

  /* ───────── small helpers ───────── */
  const el = NT.el;
  const SVGNS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, text) => {
    const n = document.createElementNS(SVGNS, tag);
    for (const k in attrs || {}) n.setAttribute(k, String(attrs[k]));
    if (text != null) n.textContent = String(text);
    return n;
  };
  const hide = (n) => { n.setAttribute("aria-hidden", "true"); return n; };
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const rnd = (x) => { const n = num(x); return n == null ? null : Math.round(n) + 0; };
  const signed = (n) => (n < 0 ? "−" + Math.abs(n) : String(n));
  const deg = (x) => { const n = rnd(x); return n == null ? "—" : signed(n) + "°"; };
  const rd = (x, dp) => { const f = 10 ** dp; return Math.round(x * f) / f; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const fx = (n) => String(Math.round(n * 10) / 10);
  const pct = (f) => (clamp(f, 0, 1) * 100).toFixed(2) + "%";
  const str = (s, max = 80) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const validCoord = (o) => !!o && num(o.lat) != null && num(o.lon) != null && Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180;
  const best = (list, cmp) => list.reduce((a, b) => (b.v != null && (a == null || cmp(b.v, a.v)) ? b : a), null);
  /* Log a failure without its message: messages can carry request paths (WAQI puts coordinates there). */
  const statusOf = (e) => { const m = /^(\d{3})\b/.exec(String((e && e.message) || "")); return m ? +m[1] : 0; };
  const warn = (what, e) => console.warn("weather:", what, statusOf(e) || (e && e.name === "TimeoutError" ? "timeout" : "failed"));
  const fp = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

  /* ───────── settings ───────── */
  const unitsNow = () => (NT.get("weather.units") === "imperial" ? "imperial" : "metric");
  const precise = () => NT.get("weather.precise") === true;
  const cleanKey = (k) => { const s = typeof k === "string" ? k.trim() : ""; return KEY_RE.test(s) ? s : ""; };
  const awKey = () => cleanKey(NT.get("weather.accuweatherKey"));
  const waqiToken = () => cleanKey(NT.get("weather.waqiToken"));
  const provider = () => (NT.get("weather.provider") === "accuweather" ? "accuweather" : "openmeteo");
  const aqiSource = () => (NT.get("weather.aqiSource") === "waqi" ? "waqi" : "openmeteo");

  /* ───────── time (all API times are the location's wall clock) ───────── */
  function wall(s) {   // "2026-12-03T06:57[...]" → a Date whose local fields equal that wall-clock time
    const m = typeof s === "string" && /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
  }
  function wallNow(offsetSec) {
    const u = new Date(Date.now() + offsetSec * 1000);
    return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds());
  }
  const isoOff = (s) => {   // "+05:30" / "Z" at the end of an ISO time → seconds
    if (typeof s !== "string") return null;
    if (/Z$/.test(s)) return 0;
    const m = /([+-])(\d{2}):?(\d{2})$/.exec(s);
    return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60) : null;
  };
  const dayKey = (d) => `${d.getFullYear()}-${NT.pad(d.getMonth() + 1)}-${NT.pad(d.getDate())}`;
  const hourKey = (d) => `${dayKey(d)}T${NT.pad(d.getHours())}`;
  const mins = (d) => d.getHours() * 60 + d.getMinutes();
  const h12 = () => !!NT.get("appearance.hour12");
  const fmtHour = (d) => (h12() ? `${d.getHours() % 12 || 12} ${d.getHours() < 12 ? "AM" : "PM"}` : `${NT.pad(d.getHours())}:00`);
  const fmtShort = (d) => (h12() ? `${d.getHours() % 12 || 12}:${NT.pad(d.getMinutes())}` : `${NT.pad(d.getHours())}:${NT.pad(d.getMinutes())}`);
  const fmtDur = (minutes) => { const m = Math.max(0, Math.round(minutes)); return `${Math.floor(m / 60)}h ${NT.pad(m % 60)}m`; };
  const weekday = (d, long) => d.toLocaleDateString("en", { weekday: long ? "long" : "short" });

  /* ───────── WMO weather codes (0–99) ───────── */
  const WMO = {
    0: ["Clear", "clear"], 1: ["Mainly clear", "clear"], 2: ["Partly cloudy", "part"], 3: ["Overcast", "cloud"],
    4: ["Smoke", "fog"], 5: ["Haze", "fog"], 6: ["Dust", "fog"], 10: ["Mist", "fog"], 11: ["Shallow fog", "fog"], 12: ["Shallow fog", "fog"],
    45: ["Fog", "fog"], 48: ["Rime fog", "fog"],
    51: ["Light drizzle", "drizzle"], 53: ["Drizzle", "drizzle"], 55: ["Heavy drizzle", "drizzle"],
    56: ["Freezing drizzle", "sleet"], 57: ["Freezing drizzle", "sleet"],
    61: ["Light rain", "rain"], 63: ["Rain", "rain"], 65: ["Heavy rain", "rain"], 66: ["Freezing rain", "sleet"], 67: ["Freezing rain", "sleet"],
    68: ["Rain and snow", "sleet"], 69: ["Rain and snow", "sleet"],
    71: ["Light snow", "snow"], 73: ["Snow", "snow"], 75: ["Heavy snow", "snow"], 77: ["Snow grains", "snow"], 79: ["Ice pellets", "sleet"],
    80: ["Light showers", "rain"], 81: ["Showers", "rain"], 82: ["Violent showers", "rain"],
    85: ["Snow showers", "snow"], 86: ["Heavy snow showers", "snow"],
    95: ["Thunderstorm", "storm"], 96: ["Thunderstorm, hail", "storm"], 99: ["Thunderstorm, hail", "storm"],
  };
  const WMO_RANGES = [[7, 9, "Dust", "fog"], [13, 19, "Showers nearby", "drizzle"], [20, 29, "Recent showers", "rain"], [30, 39, "Dust", "fog"],
    [40, 49, "Fog", "fog"], [50, 59, "Drizzle", "drizzle"], [60, 69, "Rain", "rain"], [70, 79, "Snow", "snow"], [80, 84, "Showers", "rain"],
    [85, 90, "Snow showers", "snow"], [91, 99, "Thunderstorm", "storm"]];
  function wmo(code) {
    const c = rnd(code);
    if (c == null || c < 0 || c > 99) return { label: "Unknown", kind: "cloud" };
    const e = WMO[c] || (WMO_RANGES.find(([a, b]) => c >= a && c <= b) || [0, 0, "Cloudy", "cloud"]).slice(2);
    return { label: e[0], kind: e[1] };
  }
  const precipWord = (code) => ({ snow: "Snow", sleet: "Sleet", storm: "Storms" })[wmo(code).kind] || "Rain";
  /* AccuWeather icon numbers (1–44) → nearest WMO code */
  const AW_ICON = { 1: 0, 2: 1, 3: 2, 4: 2, 5: 5, 6: 3, 7: 3, 8: 3, 11: 45, 12: 80, 13: 80, 14: 80, 15: 95, 16: 95, 17: 95, 18: 63,
    19: 85, 20: 85, 21: 85, 22: 73, 23: 73, 24: 79, 25: 79, 26: 66, 29: 68, 30: 0, 31: 0, 32: 0, 33: 0, 34: 1, 35: 2, 36: 2, 37: 5,
    38: 3, 39: 80, 40: 80, 41: 95, 42: 95, 43: 85, 44: 73 };
  const awCode = (i) => { const c = AW_ICON[rnd(i)]; return c == null ? null : c; };

  /* ───────── line icons (24×24, stroked by CSS) ───────── */
  const CLOUD = "M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 10.6 3.75 3.75 0 0 0 7 18z";
  const CLOUD_HI = "M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 6.6 3.75 3.75 0 0 0 7 14z";
  const CLOUD_LO = "M9 20h8a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 8 13.3 3.3 3.3 0 0 0 9 20z";
  const flake = (x, y) => `M${x} ${y - 1.1}v2.2M${x - 1.1} ${y}h2.2`;
  const P = (d) => ["path", { d }];
  const ICONS = {
    sun: [["circle", { cx: 12, cy: 12, r: 4 }], P("M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4")],
    moon: [P("M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z")],
    partDay: [P("M8 3v1.5M3.5 8H2M4.3 4.3l1 1M12.7 4.3l-1 1"), P("M5.5 10.5a3.5 3.5 0 0 1 6.3-2.6"), P(CLOUD_LO)],
    partNight: [P("M9.5 7.25A4 4 0 0 1 4.25 2a4 4 0 1 0 5.25 5.25z"), P(CLOUD_LO)],
    cloud: [P(CLOUD)],
    fog: [P("M5 7h14M3 11h18M5 15h14M8 19h8")],
    drizzle: [P(CLOUD_HI), P("M8.4 17.4 8 18.6M12.4 17.4 12 18.6M16.4 17.4 16 18.6M10.4 20.4 10 21.6M14.4 20.4 14 21.6")],
    rain: [P(CLOUD_HI), P("M8.5 17 7 21M12.5 17 11 21M16.5 17 15 21")],
    snow: [P(CLOUD_HI), P(flake(8, 18) + flake(12, 20.6) + flake(16, 18))],
    sleet: [P(CLOUD_HI), P("M8.5 17l-1.2 3.2M16.5 17l-1.2 3.2" + flake(12, 19.4))],
    storm: [P(CLOUD_HI), P("M12.8 15l-2.3 3.6h3l-2.3 3.6")],
    arrow: [P("M12 19.5V4.5M6.5 10 12 4.5 17.5 10")],
  };
  const icon = (kind, cls) => NT.svg("0 0 24 24", ICONS[kind] || ICONS.cloud, "wx-ic" + (cls ? " " + cls : ""));
  const skyIcon = (kind, day) => (kind === "clear" ? (day ? "sun" : "moon") : kind === "part" ? (day ? "partDay" : "partNight") : kind);

  /* ───────── scales ───────── */
  const UV_LEVELS = [[2, "Low", "ok"], [5, "Moderate", "warn"], [7, "High", "warn"], [10, "Very high", "bad"], [Infinity, "Extreme", "bad"]];
  function uvLevel(u) {
    const v = Math.max(0, Math.round(num(u) || 0));
    const [, label, s] = UV_LEVELS.find(([z]) => v <= z);
    return { v, label, s };
  }
  const AQI_LEVELS = [
    [50, "Good", "Good", "ok"], [100, "Moderate", "Moderate", "warn"], [150, "Unhealthy for sensitive groups", "Sensitive", "warn"],
    [200, "Unhealthy", "Unhealthy", "bad"], [300, "Very unhealthy", "Very unhealthy", "bad"], [Infinity, "Hazardous", "Hazardous", "bad"],
  ];
  function aqiLevel(a) {
    const v = Math.max(0, Math.round(a));
    const k = AQI_LEVELS.findIndex(([z]) => v <= z);
    const [z, label, short, s] = AQI_LEVELS[k];
    const lo = k ? AQI_LEVELS[k - 1][0] : 0, hi = Number.isFinite(z) ? z : 500;
    return { v, k, label, short, s, frac: (k + clamp((v - lo) / (hi - lo), 0, 1)) / AQI_LEVELS.length };
  }
  const BEAUFORT = [[1, "Calm"], [6, "Light air"], [12, "Light breeze"], [20, "Gentle breeze"], [29, "Moderate breeze"], [39, "Fresh breeze"],
    [50, "Strong breeze"], [62, "Near gale"], [75, "Gale"], [89, "Strong gale"], [103, "Storm"], [118, "Violent storm"], [Infinity, "Hurricane force"]];
  const beaufort = (kmh) => BEAUFORT.find(([z]) => kmh < z)[1];
  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const compass = (d) => COMPASS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
  function km(a, b) {   // great-circle distance
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  const fmtDist = (k, imp) => {
    if (k == null) return "";
    const v = imp ? k / 1.609344 : k;
    return `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} ${imp ? "mi" : "km"}`;
  };
  const fmtAcc = (m, imp) => (m < 1000 ? (imp ? `${Math.round(m * 3.281)} ft` : `${Math.round(m)} m`) : fmtDist(m / 1000, imp));

  /* ───────── location ───────── */
  const coordKey = (loc) => `${loc.lat.toFixed(loc.dp || 2)},${loc.lon.toFixed(loc.dp || 2)}`;
  const placeOf = (g) => ({
    name: str(g && (g.city || g.locality || g.principalSubdivision)),
    region: str(g && g.principalSubdivision),
    country: str(g && g.countryName),
  });
  function cityLoc() {
    const c = NT.get("weather.city");
    if (!c || typeof c !== "object" || num(c.lat) == null || num(c.lon) == null) return null;
    const loc = { lat: rd(c.lat, 2), lon: rd(c.lon, 2), dp: 2, name: str(c.name), region: str(c.admin1), country: str(c.country), src: "city" };
    return validCoord(loc) ? loc : null;
  }
  function savedLoc() {
    const s = NT.store.get("loc");
    if (!s || s.mode !== "auto" || !validCoord(s) || !!s.precise !== precise()) return null;
    const dp = s.src === "gps" && s.precise ? 4 : 2;
    return { lat: rd(s.lat, dp), lon: rd(s.lon, dp), dp, name: str(s.name), region: str(s.region), country: str(s.country),
      src: s.src === "gps" ? "gps" : "ip", acc: num(s.acc), precise: !!s.precise, mode: "auto", t: num(s.t) || 0 };
  }
  function geoPosition(exact) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      let done = false, timer = 0;
      const fin = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
      timer = setTimeout(() => fin(null), exact ? 12000 : 8000);
      const dp = exact ? 4 : 2;   // rounded before anything else sees it (4 dp ≈ 11 m)
      try {
        navigator.geolocation.getCurrentPosition(
          (p) => fin({ lat: rd(p.coords.latitude, dp), lon: rd(p.coords.longitude, dp), dp, acc: num(p.coords.accuracy) }),
          () => fin(null),
          { timeout: exact ? 10000 : 6000, maximumAge: exact ? 10 * MIN : HOUR, enableHighAccuracy: exact });
      } catch { fin(null); }
    });
  }
  async function locate() {
    const exact = precise();
    const pos = await geoPosition(exact);
    if (pos && validCoord(pos)) {
      let place = placeOf(null);
      try { place = placeOf(await NT.fetchJSON(`${API.reverse}?latitude=${pos.lat.toFixed(2)}&longitude=${pos.lon.toFixed(2)}&localityLanguage=en`)); }
      catch (e) { warn("reverse geocode", e); }
      return { ...pos, ...place, src: "gps", precise: exact };
    }
    try {   // no coordinates sent: the service geolocates the request IP
      const g = await NT.fetchJSON(`${API.reverse}?localityLanguage=en`);
      const loc = { lat: rd(num(g.latitude) || 0, 2), lon: rd(num(g.longitude) || 0, 2), dp: 2, ...placeOf(g), src: "ip", precise: exact };
      return num(g.latitude) != null && num(g.longitude) != null && validCoord(loc) ? loc : null;
    } catch (e) { warn("ip location", e); return null; }
  }
  async function getLocation() {
    if (NT.get("weather.mode") === "city") {
      const c = cityLoc();
      if (!c) throw new Error("nocity");
      return c;
    }
    const saved = savedLoc();
    if (saved && !NT.force && Date.now() - saved.t < TTL.loc) return saved;
    const found = await locate();
    if (found) {
      const loc = { ...found, mode: "auto", t: Date.now() };
      NT.store.set("loc", loc);
      return loc;
    }
    if (saved) return saved;   // stale beats nothing
    throw new Error("noloc");
  }

  /* ───────── cache ───────── */
  const peek = (key) => { const c = NT.store.get("c." + key); return c && c.v != null ? { v: c.v, t: num(c.t) || 0 } : null; };
  /* Fresh cache → it; else load. A failed load falls back to the stale copy and passes the error along. */
  async function viaCache(key, ttl, loader, force) {
    const c = peek(key);
    if (c && !force && Date.now() - c.t < ttl) return c;
    try {
      const v = await loader();
      const t = Date.now();
      NT.store.set("c." + key, { t, v });
      return { v, t };
    } catch (err) {
      if (c) return { ...c, err };
      throw err;
    }
  }

  /* ───────── Open-Meteo ───────── */
  function pick(o, keys) {
    const r = {};
    for (const k of keys) r[k] = STR_KEYS.includes(k) ? str(o && o[k], 20) : num(o && o[k]);
    return r;
  }
  function pickArrays(o, keys) {
    const r = {};
    for (const k of keys) {
      const a = o && Array.isArray(o[k]) ? o[k].slice(0, 400) : [];
      r[k] = STR_KEYS.includes(k) ? a.map((x) => str(x, 20)) : a.map(num);
    }
    return r;
  }
  const meteoBase = (loc) => ({ latitude: loc.lat.toFixed(loc.dp || 2), longitude: loc.lon.toFixed(loc.dp || 2), timezone: "auto" });
  async function meteoForecast(loc, units) {
    const q = new URLSearchParams({ ...meteoBase(loc), current: F_CURRENT.join(","), hourly: F_HOURLY.join(","), daily: F_DAILY.join(","), forecast_days: "7" });
    if (units === "imperial") { q.set("temperature_unit", "fahrenheit"); q.set("wind_speed_unit", "mph"); q.set("precipitation_unit", "inch"); }
    const f = await NT.fetchJSON(`${API.forecast}?${q}`);
    if (!f || typeof f !== "object" || !f.current || !f.hourly || !Array.isArray(f.hourly.time) || !f.daily || !Array.isArray(f.daily.time)) {
      throw new Error("unexpected forecast response");
    }
    const cur = pick(f.current, ["time", ...F_CURRENT]);
    const vu = str(f.current_units && f.current_units.visibility, 8);
    if (cur.visibility != null && vu === "ft") cur.visibility *= 0.3048;   // always metres internally
    return { v: V, src: "openmeteo", units, off: num(f.utc_offset_seconds) || 0, cur,
      hourly: pickArrays(f.hourly, ["time", ...F_HOURLY]), daily: pickArrays(f.daily, ["time", ...F_DAILY]), link: "" };
  }
  async function meteoAir(loc) {
    const q = new URLSearchParams({ ...meteoBase(loc), current: "us_aqi,pm2_5,pm10" });
    const a = await NT.fetchJSON(`${API.air}?${q}`, { maxBytes: 200_000 });
    const c = a && a.current;
    if (!c || num(c.us_aqi) == null) throw new Error("no air data");
    return { src: "cams", aqi: num(c.us_aqi), pm25: num(c.pm2_5), pm10: num(c.pm10), unit: "µg/m³", station: "", full: "", dist: null, url: "", time: str(c.time, 20) };
  }

  /* ───────── WAQI (nearest monitoring station, US EPA scale) ───────── */
  const stationName = (s) => str(String(s || "").split(",")[0].replace(/\([^)]*\)/g, " ").replace(/\s+-\s+.*$/, ""), 40);
  async function waqiAir(loc, token) {
    const dp = loc.dp || 2;
    const url = `${API.waqi}geo:${loc.lat.toFixed(dp)};${loc.lon.toFixed(dp)}/?${new URLSearchParams({ token })}`;
    const j = await NT.fetchJSON(url, { maxBytes: 300_000 });
    if (!j || j.status !== "ok" || !j.data || typeof j.data !== "object") {
      const msg = j && typeof j.data === "string" ? j.data : "";
      throw new Error(/key|token/i.test(msg) ? "waqi-key" : /quota|limit/i.test(msg) ? "waqi-quota" : "waqi-error");
    }
    const d = j.data;
    const aqi = num(d.aqi) != null ? d.aqi : typeof d.aqi === "string" && /^\d{1,4}$/.test(d.aqi) ? +d.aqi : null;
    if (aqi == null) throw new Error("waqi-nodata");
    const city = d.city && typeof d.city === "object" ? d.city : {};
    const geo = Array.isArray(city.geo) ? city.geo : [];
    const st = { lat: num(geo[0]), lon: num(geo[1]) };
    const iaqi = d.iaqi && typeof d.iaqi === "object" ? d.iaqi : {};
    const sub = (k) => num(iaqi[k] && iaqi[k].v);
    return {
      src: "waqi", aqi, pm25: sub("pm25"), pm10: sub("pm10"), unit: "index",
      station: stationName(city.name), full: str(city.name, 120),
      dist: validCoord(st) ? Math.round(km(loc, st) * 10) / 10 : null,
      url: NT.safeUrl(str(city.url, 300)) || "", time: str(d.time && d.time.iso, 30),
    };
  }

  /* ───────── AccuWeather (user's own key; free tier = 50 calls/day, so every part is cached) ───────── */
  const AW_NOTE = { key: "AccuWeather: key rejected", quota: "AccuWeather: quota reached", nokey: "AccuWeather: add a key in Settings", down: "AccuWeather: unavailable" };
  const awUrl = (path, params) => `${API.aw}${path}?${new URLSearchParams({ apikey: awKey(), ...params })}`;
  function awBlocked() {
    const b = NT.store.get("aw.block");
    if (!b || b.k !== fp(awKey())) return null;
    if (b.why === "key") return "key";
    if (b.why === "quota" && Date.now() < (num(b.until) || 0)) return "quota";
    return null;
  }
  function awBlock(e) {
    const s = statusOf(e);
    const why = s === 401 || s === 403 ? "key" : s === 503 || s === 429 ? "quota" : null;
    if (why) NT.store.set("aw.block", { why, k: fp(awKey()), until: Date.now() + TTL.awQuota });
    return why;
  }
  async function awLocation(loc) {
    const ck = "awloc." + coordKey(loc);
    const c = peek(ck);
    if (c && c.v && typeof c.v.key === "string" && /^[0-9A-Za-z_-]{1,24}$/.test(c.v.key)) return c.v;   // kept until the cache is cleared
    const dp = loc.dp || 2;
    const j = await NT.fetchJSON(awUrl("locations/v1/cities/geoposition/search", { q: `${loc.lat.toFixed(dp)},${loc.lon.toFixed(dp)}` }), { maxBytes: 200_000 });
    const key = str(j && j.Key, 24);
    if (!/^[0-9A-Za-z_-]{1,24}$/.test(key)) throw new Error("unexpected accuweather location");
    const v = { key, name: str(j.LocalizedName) };
    NT.store.set("c." + ck, { t: Date.now(), v });
    return v;
  }
  function awCurrent(j, units) {
    const o = Array.isArray(j) ? j[0] : null;
    if (!o || typeof o !== "object") throw new Error("unexpected accuweather current");
    const U = units === "imperial" ? "Imperial" : "Metric";
    const g = (x) => num(x && x[U] && x[U].Value);
    const gm = (x) => num(x && x.Metric && x.Metric.Value);
    const t = str(o.LocalObservationDateTime, 30);
    const vis = gm(o.Visibility);
    return {
      time: t.slice(0, 16), off: isoOff(t), label: str(o.WeatherText, 40),
      temperature_2m: g(o.Temperature), apparent_temperature: g(o.RealFeelTemperature),
      relative_humidity_2m: num(o.RelativeHumidity), dew_point_2m: g(o.DewPoint),
      weather_code: awCode(o.WeatherIcon), is_day: o.IsDayTime === true ? 1 : o.IsDayTime === false ? 0 : null,
      cloud_cover: num(o.CloudCover), pressure_msl: gm(o.Pressure),   // mb = hPa
      wind_speed_10m: g(o.Wind && o.Wind.Speed), wind_direction_10m: num(o.Wind && o.Wind.Direction && o.Wind.Direction.Degrees),
      wind_gusts_10m: g(o.WindGust && o.WindGust.Speed),
      visibility: vis == null ? null : vis * 1000, uv_index: num(o.UVIndex),
      link: NT.safeUrl(str(o.Link || o.MobileLink, 400)) || "",
    };
  }
  function awHourly(j) {
    if (!Array.isArray(j)) throw new Error("unexpected accuweather hourly");
    const r = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [], is_day: [], uv_index: [] };
    for (const o of j.slice(0, 24)) {
      const t = o && str(o.DateTime, 30);
      if (!t || !wall(t)) continue;
      r.time.push(t.slice(0, 16));
      r.temperature_2m.push(num(o.Temperature && o.Temperature.Value));
      r.precipitation_probability.push(num(o.PrecipitationProbability));
      r.weather_code.push(awCode(o.WeatherIcon));
      r.is_day.push(o.IsDaylight === true ? 1 : 0);
      r.uv_index.push(num(o.UVIndex));
    }
    return r;
  }
  function awDaily(j) {
    const list = j && Array.isArray(j.DailyForecasts) ? j.DailyForecasts.slice(0, 7) : null;
    if (!list) throw new Error("unexpected accuweather daily");
    const r = { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], sunrise: [], sunset: [], daylight_duration: [],
      uv_index_max: [], precipitation_probability_max: [] };
    for (const o of list) {
      const date = o && str(o.Date, 30);
      if (!date || !wall(date)) continue;
      const T = o.Temperature || {}, D = o.Day || {}, N = o.Night || {}, S = o.Sun || {};
      const rise = str(S.Rise, 30).slice(0, 16), set = str(S.Set, 30).slice(0, 16);
      const wr = wall(rise), ws = wall(set);
      const uv = (Array.isArray(o.AirAndPollen) ? o.AirAndPollen : []).find((x) => x && x.Name === "UVIndex");
      const pd = num(D.PrecipitationProbability), pn = num(N.PrecipitationProbability);
      r.time.push(date.slice(0, 10));
      r.weather_code.push(awCode(D.Icon));
      r.temperature_2m_max.push(num(T.Maximum && T.Maximum.Value));
      r.temperature_2m_min.push(num(T.Minimum && T.Minimum.Value));
      r.sunrise.push(wr ? rise : "");
      r.sunset.push(ws ? set : "");
      r.daylight_duration.push(wr && ws ? Math.max(0, (ws - wr) / 1000) : null);
      r.uv_index_max.push(uv ? num(uv.Value) : null);
      r.precipitation_probability_max.push(pd == null && pn == null ? null : Math.max(pd || 0, pn || 0));
    }
    return r;
  }
  /* current + hourly + daily → the Open-Meteo-like shape the model reads */
  function awAssemble(cur, hr, dy, units) {
    if (!cur || !hr || !dy || !Array.isArray(hr.time) || !Array.isArray(dy.time)) return null;
    const hk = (cur.time || "").slice(0, 13);
    const keys = Object.keys(hr);
    const hourly = {};
    keys.forEach((k) => { hourly[k] = []; });
    if (hk.length === 13) {   // the current hour, from current conditions (the hourly feed starts at the next hour)
      const p0 = hr.time.findIndex((t) => t.slice(0, 13) > hk);
      hourly.time.push(hk + ":00");
      hourly.temperature_2m.push(cur.temperature_2m);
      hourly.precipitation_probability.push(p0 >= 0 ? hr.precipitation_probability[p0] : null);
      hourly.weather_code.push(cur.weather_code);
      hourly.is_day.push(cur.is_day);
      hourly.uv_index.push(cur.uv_index);
    }
    hr.time.forEach((t, i) => { if (!hk || t.slice(0, 13) > hk) keys.forEach((k) => hourly[k].push(hr[k][i])); });
    return { v: V, src: "accuweather", units, off: num(cur.off) != null ? cur.off : 0, cur, hourly, daily: dy, link: cur.link || "" };
  }
  const awParts = (lk, units) => ({ cur: `aw.cur.${lk}.${units}`, hr: `aw.hr.${lk}.${units}`, dy: `aw.dy.${lk}.${units}` });
  async function accuForecast(loc, units) {
    const lk = await awLocation(loc);
    const id = encodeURIComponent(lk.key);
    const k = awParts(lk.key, units);
    const metric = units === "imperial" ? "false" : "true";
    const [cur, hr, dy] = await Promise.all([
      viaCache(k.cur, TTL.awCur, async () => awCurrent(await NT.fetchJSON(awUrl(`currentconditions/v1/${id}`, { details: "true" }), { maxBytes: 300_000 }), units), NT.force),
      viaCache(k.hr, TTL.awHr, async () => awHourly(await NT.fetchJSON(awUrl(`forecasts/v1/hourly/12hour/${id}`, { metric, details: "true" }), { maxBytes: 500_000 })), false),
      viaCache(k.dy, TTL.awDay, async () => awDaily(await NT.fetchJSON(awUrl(`forecasts/v1/daily/5day/${id}`, { metric, details: "true" }), { maxBytes: 500_000 })), false),
    ]);
    const v = awAssemble(cur.v, hr.v, dy.v, units);
    if (!valid(v)) throw new Error("unexpected accuweather data");
    return { v, t: cur.t, err: cur.err || hr.err || dy.err || null };
  }

  /* ───────── source selection, with honest fallbacks ───────── */
  const meteoKey = (loc, units) => `wx.om.${coordKey(loc)}.${units}`;
  const airKey = (loc, src) => `wx.aq.${src}.${coordKey(loc)}`;
  async function getForecast(loc, units) {
    const notes = [];
    if (provider() === "accuweather") {
      const blocked = awKey() ? awBlocked() : "nokey";
      if (!blocked) {
        try {
          const r = await accuForecast(loc, units);
          if (r.err) { warn("accuweather", r.err); const why = awBlock(r.err); if (why) notes.push(AW_NOTE[why]); }
          return { v: r.v, t: r.t, notes };
        } catch (e) { warn("accuweather", e); notes.push(AW_NOTE[awBlock(e) || "down"]); }
      } else notes.push(AW_NOTE[blocked]);
    }
    const r = await viaCache(meteoKey(loc, units), TTL.wx, () => meteoForecast(loc, units), NT.force);
    if (r.err) warn("forecast", r.err);
    return { v: r.v, t: r.t, notes };
  }
  async function getAir(loc) {
    const notes = [];
    if (aqiSource() === "waqi") {
      const tok = waqiToken();
      if (!tok) notes.push("WAQI: add a token in Settings");
      else {
        try {
          const r = await viaCache(airKey(loc, "waqi"), TTL.air, () => waqiAir(loc, tok), NT.force);
          if (r.err) warn("waqi", r.err);
          return { air: r.v, t: r.t, notes };
        } catch (e) {
          warn("waqi", e);
          const m = e && e.message;
          notes.push(m === "waqi-key" ? "WAQI: token rejected" : m === "waqi-quota" ? "WAQI: quota reached" : m === "waqi-nodata" ? "WAQI: no station nearby" : "WAQI: unavailable");
        }
      }
    }
    try {
      const r = await viaCache(airKey(loc, "cams"), TTL.air, () => meteoAir(loc), NT.force);
      return { air: r.v, t: r.t, notes };
    } catch (e) { warn("air quality", e); return { air: null, t: 0, notes }; }
  }
  /* Synchronous best guess from cache, for the first paint */
  function cachedSnapshot(loc, units) {
    let fc = null;
    if (provider() === "accuweather" && awKey() && !awBlocked()) {
      const lk = peek("awloc." + coordKey(loc));
      if (lk && lk.v && lk.v.key) {
        const k = awParts(lk.v.key, units);
        const cur = peek(k.cur), hr = peek(k.hr), dy = peek(k.dy);
        const v = cur && hr && dy ? awAssemble(cur.v, hr.v, dy.v, units) : null;
        if (valid(v)) fc = { v, t: cur.t };
      }
    }
    if (!fc) fc = peek(meteoKey(loc, units));
    if (!fc || !valid(fc.v)) return null;
    const a = (aqiSource() === "waqi" && waqiToken() && peek(airKey(loc, "waqi"))) || peek(airKey(loc, "cams"));
    return { fc: { ...fc, notes: [] }, air: { air: a ? a.v : null, t: a ? a.t : 0, notes: [] } };
  }
  const valid = (v) => !!v && v.v === V && !!v.cur && !!v.hourly && Array.isArray(v.hourly.time) && v.hourly.time.length > 0 &&
    !!v.daily && Array.isArray(v.daily.time) && v.daily.time.length > 0;
  const validAir = (a) => !!a && typeof a === "object" && num(a.aqi) != null && (a.src === "waqi" || a.src === "cams");

  /* ───────── model: everything the views need, derived once per paint ───────── */
  function model(s) {
    const v = s.fc.v, loc = s.loc;
    const imp = v.units === "imperial";
    const c = v.cur, h = v.hourly, d = v.daily;
    const hv = (k, i) => num((h[k] || [])[i]);
    const dv = (k, i) => num((d[k] || [])[i]);
    const ht = h.time, dt = d.time;
    const now = wallNow(num(v.off) || 0);

    let i0 = ht.findIndex((t) => t.slice(0, 13) === hourKey(now));
    if (i0 < 0) { i0 = 0; ht.forEach((t, i) => { const w = wall(t); if (w && w <= now) i0 = i; }); }
    let di = dt.indexOf(dayKey(now));
    if (di < 0) { di = 0; dt.forEach((t, i) => { const w = wall(t); if (w && w <= now) di = i; }); }

    // sun
    const sunAt = (k, key) => wall((d[key] || [])[k]);
    const rise0 = sunAt(di, "sunrise"), set0 = sunAt(di, "sunset");
    const dayLen = dv("daylight_duration", di);
    let polar = null;
    if (!rise0 || !set0 || +rise0 === +set0) polar = dayLen != null && dayLen > 43200 ? "day" : dayLen != null ? "night" : null;
    const nextOf = (key) => {
      for (let k = di; k < dt.length; k++) { const w = sunAt(k, key), r = sunAt(k, "sunrise"), st = sunAt(k, "sunset"); if (w && r && st && +r !== +st && w > now) return w; }
      return null;
    };
    const isDay = polar ? polar === "day" : rise0 && set0 ? now >= rise0 && now < set0 : c.is_day === 1;

    const temp = num(c.temperature_2m);
    const base = wmo(c.weather_code);
    const cond = { label: str(c.label, 40) || base.label, kind: base.kind };

    // hourly: now + 11
    const cells = [];
    for (let i = i0; i < Math.min(ht.length, i0 + HOURS); i++) {
      const t = wall(ht[i]);
      if (!t) continue;
      const first = i === i0;
      cells.push({
        i, t, now: first,
        temp: first && temp != null ? temp : hv("temperature_2m", i),
        code: first && c.weather_code != null ? c.weather_code : hv("weather_code", i),
        day: first ? isDay : hv("is_day", i) === 1,
        p: hv("precipitation_probability", i),
      });
    }
    for (let i = 1; i < cells.length; i++) if (cells[i].temp == null) cells[i].temp = cells[i - 1].temp;

    // rain: first hour in the strip with ≥ 50 %
    let rain = null, maxP = null, maxPi = -1;
    for (let i = i0; i < Math.min(ht.length, i0 + HOURS); i++) {
      const p = hv("precipitation_probability", i);
      if (p == null) continue;
      if (!rain && p >= 50) rain = { i, t: i === i0 ? now : wall(ht[i]), p: Math.round(p), word: precipWord(hv("weather_code", i)) };
      if (maxP == null || p > maxP) { maxP = p; maxPi = i; }
    }

    // one-line outlook
    const hours = (a, b) => { const r = []; for (let i = a; i < Math.min(ht.length, b); i++) r.push({ i, t: wall(ht[i]), v: hv("temperature_2m", i) }); return r; };
    const todayEnd = (() => { let e = i0; const k = dayKey(now); while (e < ht.length && ht[e].startsWith(k)) e++; return e; })();
    let outlook = null;
    if (isDay && temp != null) {
      const pk = best(hours(i0 + 1, todayEnd), (a, b) => a > b);
      if (pk && pk.v >= temp + 1) outlook = `High of ${deg(pk.v)} around ${NT.fmtTime(pk.t)}.`;
    }
    if (!outlook && temp != null) {
      const tr = best(hours(i0 + 1, i0 + 13), (a, b) => a < b);
      if (tr && tr.v <= temp - 1) outlook = `Low of ${deg(tr.v)} around ${NT.fmtTime(tr.t)}.`;
    }
    if (!outlook && di + 1 < dt.length && dv("temperature_2m_max", di + 1) != null) {
      outlook = `Tomorrow ${deg(dv("temperature_2m_max", di + 1))}, ${wmo(dv("weather_code", di + 1)).label.toLowerCase()}.`;
    }
    let say;
    if (rain) say = rain.i === i0 ? `${rain.word} likely now (${rain.p}%).` : `${rain.word} likely from ${NT.fmtTime(rain.t)} (${rain.p}%).`;
    else if (maxP != null && maxP >= 30) say = `${Math.round(maxP)}% chance of ${precipWord(hv("weather_code", maxPi)).toLowerCase()} later.`;
    else say = `Dry for the next ${HOURS} hours.`;

    // UV: what it is now; the rest of today's peak only as context
    const uv = uvLevel(c.uv_index != null ? c.uv_index : hv("uv_index", i0));
    const uvAhead = best(hours(i0 + 1, todayEnd).map((x) => ({ t: x.t, v: hv("uv_index", x.i) })), (a, b) => a > b);
    const uvTomorrow = dv("uv_index_max", di + 1);

    const air = validAir(s.air.air) ? s.air.air : null;
    return {
      v, s, imp, c, h, d, hv, dv, ht, dt, now, i0, di, todayEnd,
      loc: { name: str(loc && loc.name), region: str(loc && loc.region), country: str(loc && loc.country), src: loc && loc.src,
        acc: num(loc && loc.acc), precise: !!(loc && loc.precise) },
      u: { t: imp ? "°F" : "°C", wind: imp ? "mph" : "km/h", dist: imp ? "mi" : "km" },
      cond, isDay, temp, feels: num(c.apparent_temperature),
      hi: dv("temperature_2m_max", di), lo: dv("temperature_2m_min", di),
      cells, rain, say, outlook, uv, uvAhead, uvTomorrow,
      air, aq: air ? aqiLevel(air.aqi) : null,
      rise0, set0, polar, dayLen, nextRise: nextOf("sunrise"), nextSet: nextOf("sunset"),
      toC: (t) => (imp ? (t - 32) / 1.8 : t),
      kmh: (w) => (imp ? w * 1.609344 : w),
    };
  }
  const airSource = (m) => {
    if (!m.air) return "";
    if (m.air.src === "waqi") return `WAQI${m.air.station ? ` — ${m.air.station} station` : ""}${m.air.dist != null ? `, ${fmtDist(m.air.dist, m.imp)}` : ""}`;
    return "CAMS model (Open-Meteo)";
  };

  /* ───────── hero chip ───────── */
  function sDot(s) { const i = el("i", "wx-dot"); if (s) i.dataset.s = s; return i; }
  function paintMini(m) {
    const box = NT.$("weather-mini");
    if (!box) return;
    const top = el("span", "wm-top");
    top.append(icon(skyIcon(m.cond.kind, m.isDay), "wm-ic"), el("span", "wm-temp", deg(m.temp)));
    const sub = el("span", "wm-sub mono");
    sub.append(el("span", "wm-cond", m.cond.label));
    if (m.aq) {
      const a = el("span", "wm-aqi");
      a.append(el("span", "wm-sep", "·"), sDot(m.aq.s), document.createTextNode(`AQI ${m.aq.v}`));
      sub.append(a);
    }
    box.replaceChildren(hide(top), hide(sub));
    const parts = [`${m.loc.name ? m.loc.name + ": " : ""}${deg(m.temp)}, ${m.cond.label.toLowerCase()}`,
      `feels like ${deg(m.feels)}`, `high ${deg(m.hi)}, low ${deg(m.lo)}`];
    if (m.aq) parts.push(`air quality ${m.aq.v}, ${m.aq.label.toLowerCase()}`);
    box.setAttribute("aria-label", `Weather. ${parts.join(". ")}. Open the forecast.`);
    box.title = `${m.loc.name ? m.loc.name + " · " : ""}Feels ${deg(m.feels)} · H ${deg(m.hi)} L ${deg(m.lo)}`;
  }

  /* ───────── sheet ───────── */
  function unitsToggle(units) {
    const g = el("div", "wx-units");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", "Units");
    for (const [val, label, name] of [["metric", "°C", "Celsius"], ["imperial", "°F", "Fahrenheit"]]) {
      const b = el("button", "wx-u mono", label);
      b.type = "button";
      b.title = name;
      b.dataset.wxf = "u-" + val;
      b.setAttribute("aria-pressed", String(units === val));
      b.addEventListener("click", () => { if (unitsNow() !== val) NT.set("weather.units", val); });
      g.append(b);
    }
    return g;
  }
  function headBlock(m) {
    const head = el("header", "wx-head");
    const l = el("div", "wx-place");
    l.append(el("h2", "wx-city", m.loc.name || "Your location"));
    if (m.loc.src === "ip") {
      const a = el("span", "mono wx-approx", "Approx.");
      a.title = "Approximate location from your network. Allow location access or set a city in Settings.";
      l.append(a);
    }
    const region = [m.loc.region && m.loc.region !== m.loc.name ? m.loc.region : "", m.loc.country].filter(Boolean).join(", ");
    if (region) l.title = region;
    l.append(el("span", "wx-sep", "·"), el("span", "wx-hcond", m.cond.label));
    const r = el("div", "wx-head-r");
    r.append(el("span", "mono wx-upd", `Updated ${NT.fmtTime(m.s.fc.t || Date.now())}`), unitsToggle(m.v.units));
    head.append(l, r);
    return head;
  }
  function nowBlock(m) {
    const box = el("section", "wx-now");
    box.setAttribute("aria-label", "Now");
    const main = el("div", "wx-now-main");
    main.append(icon(skyIcon(m.cond.kind, m.isDay), "wx-now-ic"), el("span", "wx-now-t", deg(m.temp)));
    const meta = el("div", "wx-now-meta mono");
    meta.append(el("span", null, `Feels ${deg(m.feels)}`), el("span", null, `H ${deg(m.hi)}`), el("span", null, `L ${deg(m.lo)}`));
    const say = el("p", "wx-say", m.say + (m.outlook ? " " + m.outlook : ""));
    box.append(main, meta, say);
    return box;
  }

  /* hourly strip + curve */
  function smooth(pts) {        // monotone cubic (no overshoot)
    const n = pts.length;
    if (n < 2) return `M${fx(pts[0][0])} ${fx(pts[0][1])}`;
    const s = [], t = [];
    for (let i = 0; i < n - 1; i++) s[i] = (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]);
    t[0] = 0; t[n - 1] = 0;
    for (let i = 1; i < n - 1; i++) t[i] = s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (s[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / s[i], b = t[i + 1] / s[i], q = a * a + b * b;
      if (q > 9) { const k = 3 / Math.sqrt(q); t[i] = k * a * s[i]; t[i + 1] = k * b * s[i]; }
    }
    let d = `M${fx(pts[0][0])} ${fx(pts[0][1])}`;
    for (let i = 0; i < n - 1; i++) {
      const h = (pts[i + 1][0] - pts[i][0]) / 3;
      d += `C${fx(pts[i][0] + h)} ${fx(pts[i][1] + t[i] * h)} ${fx(pts[i + 1][0] - h)} ${fx(pts[i + 1][1] - t[i + 1] * h)} ${fx(pts[i + 1][0])} ${fx(pts[i + 1][1])}`;
    }
    return d;
  }
  function curve(pts, n) {
    const W = n * 100;
    const s = sv("svg", { class: "wx-curve", viewBox: `0 0 ${W} ${CURVE_H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
    const defs = sv("defs");
    const g = sv("linearGradient", { id: "wx-fade", x1: 0, y1: 0, x2: 0, y2: 1 });
    g.append(sv("stop", { offset: 0, "stop-opacity": 0.12 }), sv("stop", { offset: 1, "stop-opacity": 0 }));
    defs.append(g);
    const line = `M0 ${fx(pts[0][1])}L${smooth(pts).slice(1)}L${W} ${fx(pts[pts.length - 1][1])}`;
    s.append(defs, sv("path", { d: `${line}L${W} ${CURVE_H}L0 ${CURVE_H}Z`, class: "wx-area", fill: "url(#wx-fade)" }), sv("path", { d: line, class: "wx-line" }));
    return s;
  }
  function hoursBlock(m) {
    const sec = el("section", "wx-hours");
    sec.setAttribute("aria-label", "Next 12 hours");
    const cells = m.cells, n = cells.length;
    if (!n) return sec;
    const wrap = el("div", "wx-hwrap");
    const row = el("ol", "wx-hrow");
    row.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
    const temps = cells.map((c) => c.temp).filter((t) => t != null);
    const lo = temps.length ? Math.min(...temps) : 0, hi = temps.length ? Math.max(...temps) : 1;
    const mid = (Y_TOP + Y_BOT) / 2;
    const yOf = (t) => (t == null || hi === lo ? mid : Y_TOP + (1 - (t - lo) / (hi - lo)) * (Y_BOT - Y_TOP));
    wrap.append(curve(cells.map((c, i) => [i * 100 + 50, yOf(c.temp)]), n));
    cells.forEach((c, i) => {
      const y = yOf(c.temp);
      const li = el("li", "wx-h" + (c.now ? " is-now" : ""));
      li.style.setProperty("--i", i);
      const w = wmo(c.code), p = rnd(c.p) || 0;
      const vis = hide(el("div", "wx-hv"));
      const lab = el("span", "wx-ht mono", deg(c.temp));
      lab.style.top = fx(y - 19) + "px";
      const dot = el("i", "wx-hd");
      dot.style.top = fx(y) + "px";
      const mid0 = !c.now && c.t.getHours() === 0;
      vis.append(lab, dot, icon(skyIcon(w.kind, c.day)), el("span", "wx-hp mono" + (p >= 50 ? " hi" : ""), p >= 20 ? p + "%" : ""),
        el("span", "wx-hh mono", c.now ? "Now" : mid0 ? weekday(c.t) : fmtHour(c.t)));
      li.append(vis, el("span", "sr-only",
        `${c.now ? "Now" : (mid0 ? weekday(c.t, true) + " " : "") + NT.fmtTime(c.t)}: ${deg(c.temp)}, ${w.label.toLowerCase()}${p >= 20 ? `, ${p}% chance of precipitation` : ""}.`));
      row.append(li);
    });
    wrap.append(row);
    sec.append(wrap);
    return sec;
  }

  /* daily */
  function daysBlock(m) {
    const sec = el("section", "wx-days");
    sec.setAttribute("aria-label", "Next days");
    const days = [];
    for (let k = m.di; k < Math.min(m.dt.length, m.di + 7); k++) {
      const date = wall(m.dt[k]);
      if (date) days.push({ k, date, lo: m.dv("temperature_2m_min", k), hi: m.dv("temperature_2m_max", k), code: m.dv("weather_code", k), p: rnd(m.dv("precipitation_probability_max", k)) });
    }
    const all = days.flatMap((x) => [x.lo, x.hi]).concat(m.temp).filter((x) => x != null);
    const gmin = all.length ? Math.min(...all) : 0, gmax = all.length ? Math.max(...all) : 1, span = gmax - gmin || 1;
    const ol = el("ol", "wx-dlist");
    days.forEach((x, n) => {
      const today = x.k === m.di, w = wmo(x.code);
      const li = el("li", "wx-day" + (today ? " is-today" : ""));
      li.style.setProperty("--i", n);
      const range = el("span", "wx-range");
      if (x.lo != null && x.hi != null) {
        const b = el("b");
        b.style.left = pct((x.lo - gmin) / span);
        b.style.width = pct((x.hi - x.lo) / span);
        range.append(b);
      }
      if (today && m.temp != null) { const i = el("i"); i.style.left = pct((m.temp - gmin) / span); range.append(i); }
      const vis = [el("span", "wx-dn", today ? "Today" : weekday(x.date)), icon(skyIcon(w.kind, true), "wx-dic"),
        el("span", "wx-dr mono" + (x.p >= 50 ? " hi" : ""), x.p != null && x.p >= 20 ? x.p + "%" : ""),
        el("span", "wx-dlo mono", deg(x.lo)), range, el("span", "wx-dhi mono", deg(x.hi))];
      vis.forEach(hide);
      li.append(...vis, el("span", "sr-only",
        `${today ? "Today" : weekday(x.date, true)}: ${w.label.toLowerCase()}, low ${deg(x.lo)}, high ${deg(x.hi)}${x.p >= 20 ? `, ${x.p}% chance of precipitation` : ""}.`));
      ol.append(li);
    });
    sec.append(ol);
    return sec;
  }

  /* six small tiles */
  function tile({ label, value, unit, sub, subS, sub2, viz, tip }) {
    const t = el("div", "wx-tile");
    if (tip) t.title = tip;
    const top = el("span", "mono wx-tl", label);
    const tv = el("div", "wx-tv");
    tv.append(el("span", "wx-big", value == null || value === "" ? "—" : value));
    if (unit && value != null) tv.append(el("span", "wx-unit", unit));
    const z = hide(el("div", "wx-viz"));
    if (viz) z.append(viz);
    const s1 = el("span", "mono wx-ts");
    if (subS) s1.append(sDot(subS));
    s1.append(document.createTextNode(sub || ""));
    t.append(top, tv, z, s1);
    if (sub2) t.append(el("span", "mono wx-ts wx-ts2", sub2));
    if (tip) t.append(el("span", "sr-only", tip));
    return t;
  }
  function meter(frac, s, cls) {   // thin track with a fill, or a marker when cls = "mark"
    const w = el("div", "wx-meter" + (cls ? " " + cls : ""));
    const b = el("b");
    if (s) b.dataset.s = s;
    if (cls === "mark") b.style.left = pct(frac); else b.style.width = pct(frac);
    w.append(b);
    return w;
  }
  function tAir(m) {
    if (!m.aq) return tile({ label: "Air quality", value: null, sub: "Unavailable", tip: "No air quality data for this location." });
    const bands = el("div", "wx-bands");
    AQI_LEVELS.forEach(() => bands.append(el("i")));
    const dot = el("b");
    dot.dataset.s = m.aq.s;
    dot.style.left = pct(m.aq.frac);
    bands.append(dot);
    const a = m.air;
    const idx = a.unit === "index";
    const pol = [a.pm25 != null ? `PM2.5 ${Math.round(a.pm25)}${idx ? "" : " µg/m³"}` : "", a.pm10 != null ? `PM10 ${Math.round(a.pm10)}${idx ? "" : " µg/m³"}` : ""].filter(Boolean).join(", ");
    const tip = [`US AQI ${m.aq.v}: ${m.aq.label}.`,
      pol ? `${idx ? "Sub-indices" : "Concentrations"}: ${pol}.` : "",
      a.src === "waqi" ? `Station: ${a.full || a.station || "nearest"}${a.dist != null ? ` (${fmtDist(a.dist, m.imp)} away)` : ""}.` : "Modelled by CAMS, about 40 km resolution; local stations can differ.",
      a.time && wall(a.time) ? `Measured ${fmtShort(wall(a.time))} local time.` : ""].filter(Boolean).join(" ");
    const src = a.src === "waqi" ? [a.station, a.dist != null ? fmtDist(a.dist, m.imp) : ""].filter(Boolean).join(" · ") || "Station" : "CAMS model";
    return tile({ label: "Air quality", value: String(m.aq.v), sub: m.aq.short, subS: m.aq.s, sub2: src, viz: bands, tip });
  }
  function tUV(m) {
    const u = m.uv;
    let sub2 = "";
    if (m.uvAhead && uvLevel(m.uvAhead.v).v > u.v) sub2 = `Peak ${uvLevel(m.uvAhead.v).v} at ${fmtShort(m.uvAhead.t)}`;
    else if (m.uvTomorrow != null) sub2 = `Tomorrow ${uvLevel(m.uvTomorrow).v}`;
    const tip = u.v >= 3 ? "Use sun protection when outside." : "No sun protection needed right now.";
    return tile({ label: "UV index", value: String(u.v), sub: u.label, subS: u.s, sub2, viz: meter(Math.min(u.v, 11) / 11, u.s, "mark"), tip });
  }
  function tWind(m) {
    const sp = num(m.c.wind_speed_10m), gust = num(m.c.wind_gusts_10m), dir = num(m.c.wind_direction_10m);
    const k = sp == null ? null : m.kmh(sp);
    let viz = null;
    if (k != null && k >= 1 && dir != null) {
      viz = icon("arrow", "wx-arrow");
      viz.style.setProperty("--deg", Math.round((dir + 180) % 360) + "deg");   // points where the wind blows to
    }
    const tip = k == null ? "" : `${beaufort(k)}${dir != null && k >= 1 ? ` from the ${compass(dir)} (${Math.round(dir)}°)` : ""}.${gust != null ? ` Gusts ${rnd(gust)} ${m.u.wind}.` : ""}`;
    return tile({ label: "Wind", value: sp == null ? null : String(rnd(sp)), unit: m.u.wind,
      sub: k == null ? "" : k < 1 ? "Calm" : dir != null ? `From ${compass(dir)}` : beaufort(k),
      sub2: gust != null ? `Gusts ${rnd(gust)}` : "", viz, tip });
  }
  function tHumidity(m) {
    const rh = rnd(m.c.relative_humidity_2m), dp = num(m.c.dew_point_2m);
    let feel = "";
    if (dp != null) { const c = m.toC(dp); feel = c <= 10 ? "Dry" : c <= 15 ? "Comfortable" : c <= 18 ? "A little humid" : c <= 21 ? "Humid" : c <= 24 ? "Muggy" : "Oppressive"; }
    return tile({ label: "Humidity", value: rh == null ? null : String(rh), unit: "%", sub: dp != null ? `Dew point ${deg(dp)}` : "",
      sub2: feel, viz: rh == null ? null : meter(rh / 100), tip: feel ? `${feel} air.` : "" });
  }
  function sunArc(m) {
    const W = 100, H = 26, MID = 16, AMP = 10;
    const has = m.rise0 && m.set0 && !m.polar;
    const rm = has ? mins(m.rise0) : 360, sm = has ? mins(m.set0) : 1080, noon = (rm + sm) / 2;
    const Y = (t) => MID - AMP * Math.cos((2 * Math.PI * (t - noon)) / 1440);
    const X = (t) => (t / 1440) * W;
    const hz = m.polar === "night" ? MID - AMP - 2 : m.polar === "day" ? MID + AMP + 2 : Y(rm);
    const path = (a, b) => { let d = ""; for (let t = a; ; t = Math.min(b, t + 15)) { d += (d ? "L" : "M") + fx(X(t)) + " " + fx(Y(t)); if (t >= b) break; } return d; };
    const s = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "wx-sunv", preserveAspectRatio: "xMinYMid meet", "aria-hidden": "true" });
    s.append(sv("path", { d: path(0, 1440), class: "wx-sun-all" }));
    if (m.polar !== "night") s.append(sv("path", { d: m.polar === "day" ? path(0, 1440) : path(rm, sm), class: "wx-sun-day" }));
    s.append(sv("line", { x1: 0, x2: W, y1: fx(hz), y2: fx(hz), class: "wx-sun-hz" }));
    const nm = mins(m.now);
    s.append(sv("circle", { cx: fx(X(nm)), cy: fx(Y(nm)), r: 2.6, class: "wx-sun-dot" + (m.isDay ? " up" : "") }));
    return s;
  }
  function tSun(m) {
    if (m.polar || !m.rise0 || !m.set0) {
      const v = m.polar === "day" ? "24h" : m.polar === "night" ? "0h" : null;
      return tile({ label: "Daylight", value: v, sub: m.polar === "day" ? "Midnight sun" : m.polar === "night" ? "Polar night" : "Unavailable", viz: sunArc(m) });
    }
    const setNext = m.now >= m.rise0 && m.now < m.set0;
    const next = setNext ? m.set0 : m.now < m.rise0 ? m.rise0 : m.nextRise || m.rise0;
    const unit = h12() ? (next.getHours() < 12 ? "AM" : "PM") : "";
    const len = (m.set0 - m.rise0) / 60e3;
    const inMin = (next - m.now) / 60e3;
    return tile({ label: setNext ? "Sunset" : "Sunrise", value: fmtShort(next), unit,
      sub: setNext ? `Rise ${fmtShort(m.rise0)}` : `Set ${fmtShort(m.set0)}`, sub2: inMin > 0 ? `In ${fmtDur(inMin)}` : "",
      viz: sunArc(m), tip: `${fmtDur(len)} of daylight today.` });
  }
  function tVisibility(m) {
    const vis = num(m.c.visibility);
    const k = vis == null ? null : vis / 1000;
    const val = k == null ? null : m.imp ? k / 1.609344 : k;
    const big = val == null ? null : val < 10 ? String(Math.round(val * 10) / 10) : String(Math.round(val));
    const levels = [[20, "Excellent"], [10, "Clear"], [4, "Moderate"], [1, "Hazy"], [0.2, "Fog"], [0, "Dense fog"]];
    const lv = k == null ? null : levels.find(([z]) => k >= z);
    const p = num(m.c.pressure_msl), cc = rnd(m.c.cloud_cover);
    const pTxt = p == null ? "" : m.imp ? `${(p * 0.02953).toFixed(2)} inHg` : `${Math.round(p)} hPa`;
    const tip = [pTxt ? `Pressure ${pTxt}.` : "", cc != null ? `Cloud cover ${cc}%.` : ""].filter(Boolean).join(" ");
    return tile({ label: "Visibility", value: big, unit: m.u.dist, sub: lv ? lv[1] : "", sub2: pTxt,
      viz: val == null ? null : meter(val / (m.imp ? 12 : 20)), tip });
  }
  function tilesBlock(m) {
    const grid = el("section", "wx-tiles");
    grid.setAttribute("aria-label", "Conditions");
    [tAir, tUV, tWind, tHumidity, tSun, tVisibility].forEach((fn, n) => {
      let t;
      try { t = fn(m); } catch (e) { console.error("weather tile", fn.name, e); return; }
      t.style.setProperty("--i", n);
      grid.append(t);
    });
    return grid;
  }
  function footBlock(m) {
    const f = el("footer", "wx-foot mono");
    const seg = (label, name, href, rest) => {
      const s = el("span", "wx-src");
      s.append(document.createTextNode(label + ": "), href ? NT.link(href, "wx-srcl", name) : el("span", null, name));
      if (rest) s.append(document.createTextNode(rest));
      return s;
    };
    const aw = m.v.src === "accuweather";
    const parts = [seg("Forecast", aw ? "AccuWeather" : "Open-Meteo", aw ? m.v.link || LINKS.accuweather : LINKS.openmeteo)];
    if (m.air) {
      if (m.air.src === "waqi") {
        const rest = `${m.air.station ? ` — ${m.air.station} station` : ""}${m.air.dist != null ? `, ${fmtDist(m.air.dist, m.imp)}` : ""}`;
        parts.push(seg("AQI", "WAQI", m.air.url || LINKS.waqi, rest));
      } else parts.push(seg("AQI", "CAMS model (Open-Meteo)", LINKS.cams));
    }
    let where;
    if (m.loc.src === "city") where = "city in Settings";
    else if (m.loc.src === "ip") where = "network estimate (approx.)";
    else {
      const floor = m.loc.precise ? 0 : 1000;   // rounded coordinates are only good to ~1 km
      const acc = m.loc.acc != null ? Math.max(m.loc.acc, floor) : floor || null;
      where = acc ? `device ±${fmtAcc(acc, m.imp)}` : "device, exact";
    }
    parts.push(seg("Location", where));
    parts.forEach((p, i) => { if (i) f.append(el("span", "wx-sep", "·")); f.append(p); });
    const notes = [...(m.s.fc.notes || []), ...(m.s.air.notes || [])];
    if (notes.length) {
      const n = el("span", "wx-note");
      n.append(sDot("warn"), document.createTextNode(notes.join(" · ")));
      f.append(n);
    }
    return f;
  }
  function paintFull(m) {
    const box = NT.$("weather");
    if (!box) return;
    const a = document.activeElement;
    const keep = a && box.contains(a) && a.dataset ? a.dataset.wxf : null;
    const grid = el("div", "wx-grid");
    grid.append(nowBlock(m), daysBlock(m), hoursBlock(m), tilesBlock(m));
    box.replaceChildren(headBlock(m), grid, footBlock(m));
    if (keep) { const b = box.querySelector(`[data-wxf="${keep}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  /* ───────── states: skeleton, error, busy ───────── */
  const shim = (cls) => el("span", "shimmer " + cls);
  function skeleton() {
    const mini = NT.$("weather-mini"), full = NT.$("weather");
    if (mini) mini.replaceChildren(hide(shim("wm-sk-a")), hide(shim("wm-sk-b")));
    if (full) {
      const s = el("div", "wx-sk");
      const grid = el("div", "wx-grid");
      grid.append(shim("wx-sk-now"), shim("wx-sk-days"), shim("wx-sk-hours"), shim("wx-sk-tiles"));
      s.append(shim("wx-sk-head"), grid);
      full.replaceChildren(s);
    }
    setBusy(true);
  }
  function setBusy(on) {
    for (const id of ["weather-mini", "weather"]) {
      const b = NT.$(id);
      if (!b) continue;
      b.classList.toggle("is-busy", !!on && !!last);
      if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy");
    }
  }
  function fail(kind) {
    const msg = {
      nocity: ["No city selected.", "Pick a city in Settings to see the forecast."],
      noloc: ["Couldn’t find your location.", "Allow location access, or set a city in Settings."],
      net: ["Weather is unavailable right now.", "Check your connection and try again."],
    }[kind] || ["Weather is unavailable right now.", "Try again in a moment."];
    last = null;
    const mini = NT.$("weather-mini"), full = NT.$("weather");
    if (mini) {
      const top = el("span", "wm-top");
      top.append(el("span", "wm-temp", "—"));
      mini.replaceChildren(hide(top), hide(el("span", "wm-sub mono", kind === "net" ? "Offline" : "No location")));
      mini.setAttribute("aria-label", `Weather: ${msg[0]} Open details.`);
      mini.title = msg[0];
    }
    if (full) {
      const head = el("header", "wx-head");
      head.append(el("h2", "wx-city", "Weather"));
      const box = el("div", "wx-empty");
      const acts = el("div", "wx-acts");
      const retry = el("button", "text-btn", "Retry");
      retry.type = "button";
      retry.addEventListener("click", () => load());
      acts.append(retry);
      if (kind !== "net" && NT.$("open-settings")) {
        const open = el("button", "text-btn", "Open settings");
        open.type = "button";
        open.addEventListener("click", () => { if (NT.sheet) NT.sheet.close(); NT.$("open-settings").click(); });
        acts.append(open);
      }
      box.append(el("strong", null, msg[0]), el("span", null, msg[1]), acts);
      full.replaceChildren(head, box);
    }
    setBusy(false);
    NT.report("weather", null);
  }

  /* ───────── report for the brief ───────── */
  function report(m) {
    NT.report("weather", {
      city: m.loc.name || "",
      temp: rnd(m.temp),
      unit: m.u.t,
      cond: m.cond.label.toLowerCase(),
      hi: rnd(m.hi),
      lo: rnd(m.lo),
      feels: rnd(m.feels),
      rain: m.rain ? { at: NT.fmtTime(m.rain.t), p: m.rain.p } : null,
      uv: m.uv.v,
      uvLabel: m.uv.label,
      aqi: m.aq ? { value: m.aq.v, label: m.aq.label, source: airSource(m) } : null,
      sunrise: m.nextRise ? NT.fmtTime(m.nextRise) : "",
      sunset: m.nextSet ? NT.fmtTime(m.nextSet) : "",
      isDay: !!m.isDay,
    });
  }

  /* ───────── controller ───────── */
  let started = false, seq = 0, last = null, lastLoad = 0, stale = false, animated = false;

  function paint(snap) {
    let m;
    try { m = model(snap); } catch (e) { console.error("weather model", e); return false; }
    last = snap;
    // entrance motion: the chip on its first paint; the sheet each time it opens (see init)
    const mini = NT.$("weather-mini");
    if (mini && !animated) { animated = true; mini.classList.add("wx-anim"); setTimeout(() => mini.classList.remove("wx-anim"), 1600); }
    try { paintMini(m); } catch (e) { console.error("weather mini", e); }
    try { paintFull(m); } catch (e) { console.error("weather full", e); }
    setBusy(false);
    try { report(m); } catch (e) { console.error("weather report", e); }
    return true;
  }
  const repaint = () => { if (last) paint(last); };
  const viewKey = (loc, units) => `${coordKey(loc)}.${units}.${provider()}.${aqiSource()}`;
  const sigOf = (s) => [s.key, s.fc.t, s.air.t, s.fc.notes.join(), s.air.notes.join(), s.loc.name, s.loc.src].join("|");

  function prepaint() {
    const loc = NT.get("weather.mode") === "city" ? cityLoc() : savedLoc();
    if (!loc) return false;
    const units = unitsNow();
    const c = cachedSnapshot(loc, units);
    if (!c) return false;
    const snap = { ...c, loc, key: viewKey(loc, units) };
    snap.sig = sigOf(snap);
    return paint(snap);
  }

  function prune() {
    try {
      for (const k of Object.keys(localStorage)) {
        if (!/^nt\.c\.(wx|aw)\./.test(k)) continue;   // awloc.* (AccuWeather location keys) are kept
        const c = NT.store.get(k.slice(3));
        if (!c || Date.now() - (num(c.t) || 0) > TTL.prune) localStorage.removeItem(k);
      }
    } catch { /* storage unavailable */ }
  }

  async function load() {
    const my = ++seq;
    lastLoad = Date.now();
    stale = false;
    let loc;
    try { loc = await getLocation(); }
    catch (e) { if (my === seq) fail(e && e.message === "nocity" ? "nocity" : "noloc"); return; }
    if (my !== seq) return;
    const units = unitsNow(), key = viewKey(loc, units);
    if (!last || last.key !== key) setBusy(true);
    let fc, air;
    try { [fc, air] = await Promise.all([getForecast(loc, units), getAir(loc)]); }
    catch (e) {
      warn("forecast", e);
      if (my !== seq) return;
      if (last && last.key === key) setBusy(false); else fail("net");
      return;
    }
    if (my !== seq) return;
    if (!valid(fc.v)) { if (last && last.key === key) setBusy(false); else fail("net"); return; }
    const snap = { fc, air, loc, key };
    snap.sig = sigOf(snap);
    if (last && last.sig === snap.sig) setBusy(false);   // already on screen
    else if (!paint(snap)) fail("net");
    prune();
  }

  function init() {
    if (started) return;
    started = true;
    const full = NT.$("weather");
    if (full) full.setAttribute("aria-label", "Weather forecast");
    if (!prepaint()) skeleton();

    NT.on("settings", ({ path }) => {
      if (NT.touches(path, "weather")) load();
      else if (NT.touches(path, "appearance.hour12")) repaint();
    });
    let animTimer = 0;
    NT.on("sheet", ({ id, open }) => {
      if (id !== "weather" || !open) return;
      if (full && last) { full.classList.add("wx-anim"); clearTimeout(animTimer); animTimer = setTimeout(() => full.classList.remove("wx-anim"), 1600); }
      if (Date.now() - lastLoad >= TTL.wx) load();
    });
    const on = () => NT.get("sections.weather") !== false;
    setInterval(() => { if (document.hidden) stale = true; else if (on()) load(); }, TTL.wx);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && on() && (stale || Date.now() - lastLoad >= TTL.wx)) load();
    });
    load();
  }

  /* ───────── for the settings panel ───────── */
  async function searchCity(query) {
    const q = typeof query === "string" ? query.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (q.length < 2) return [];
    try {
      const j = await NT.fetchJSON(`${API.geocode}?${new URLSearchParams({ name: q, count: "6", language: "en", format: "json" })}`, { timeout: 7000 });
      const list = j && Array.isArray(j.results) ? j.results : [];
      return list
        .map((r) => ({ name: str(r && r.name), admin1: str(r && r.admin1), country: str(r && r.country), lat: num(r && r.latitude), lon: num(r && r.longitude) }))
        .filter((r) => r.name && r.lat != null && r.lon != null && validCoord(r))
        .map((r) => ({ ...r, lat: rd(r.lat, 2), lon: rd(r.lon, 2) }))
        .slice(0, 6);
    } catch (e) {
      warn("city search", e);
      return [];
    }
  }
  /* What the last paint actually used: { forecast, aqi, notes[] } (no keys, no coordinates). */
  function status() {
    if (!last) return null;
    return {
      forecast: last.fc.v.src === "accuweather" ? "AccuWeather" : "Open-Meteo",
      aqi: last.air.air && validAir(last.air.air) ? (last.air.air.src === "waqi" ? "WAQI" : "CAMS model") : "",
      notes: [...last.fc.notes, ...last.air.notes],
    };
  }

  NT.weather = { searchCity, status, validKey: (k) => !!cleanKey(k) };
  NT.register("weather", { init, refresh: () => load() });
})();

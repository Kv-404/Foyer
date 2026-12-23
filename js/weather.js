/* 900 lines to tell you to look out of the fucking window.
   Forecast from Open-Meteo or AccuWeather, air from CAMS or WAQI, place names from BigDataCloud.
   Your location is rounded to about 1 km unless you ask for exact. Keys never show up in logs or errors. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;

  /* CONSTANTS */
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
  const HOURS = 12;                                  // hours in the strip
  const SPAN = 24;                                   // hours we work out
  const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;            // same rule as settings.js, change both
  const V = 2;                                       // cached shape changed? Bump this

  /* HELPERS */
  const el = NT.el;
  const hideFromScreenReaders = (n) => { n.setAttribute("aria-hidden", "true"); return n; };
  const numberOrNothing = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const roundThatShit = (x) => { const n = numberOrNothing(x); return n == null ? null : Math.round(n) + 0; };
  const plusOrMinus = (n) => (n < 0 ? "−" + Math.abs(n) : String(n));
  const addDegreeThingy = (x) => { const n = roundThatShit(x); return n == null ? "—" : plusOrMinus(n) + "°"; };
  const rd = (x, dp) => { const f = 10 ** dp; return Math.round(x * f) / f; };
  const keepItReasonable = (x, a, b) => Math.min(b, Math.max(a, x));
  const textOrNothing = (s, max = 80) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const isThatOnEarth = (o) => !!o && numberOrNothing(o.lat) != null && numberOrNothing(o.lon) != null && Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180;
  const pickTheBest = (list, cmp) => list.reduce((a, b) => (b.v != null && (a == null || cmp(b.v, a.v)) ? b : a), null);
  /* Log failures without the message, it can contain your location. */
  const whatWentWrong = (e) => { const m = /^(\d{3})\b/.exec(String((e && e.message) || "")); return m ? +m[1] : 0; };
  const grumble = (what, e) => console.warn("weather:", what, whatWentWrong(e) || (e && e.name === "TimeoutError" ? "timeout" : "failed"));
  const fp = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

  /* SETTINGS */
  const celsiusOrWrong = () => (NT.get("weather.units") === "imperial" ? "imperial" : "metric");
  const precise = () => NT.get("weather.precise") === true;
  const cleanKey = (k) => { const s = typeof k === "string" ? k.trim() : ""; return KEY_RE.test(s) ? s : ""; };
  const awKey = () => cleanKey(NT.get("weather.accuweatherKey"));
  const waqiToken = () => cleanKey(NT.get("weather.waqiToken"));
  const provider = () => (NT.get("weather.provider") === "accuweather" ? "accuweather" : "openmeteo");
  const aqiSource = () => (NT.get("weather.aqiSource") === "waqi" ? "waqi" : "openmeteo");

  /* TIME: everything is the place's own clock. Time zones are a crime. */
  function lieAboutTimeZones(s) {   // a Date that lies: its local time is the place's time. Don't "fix" it.
    const m = typeof s === "string" && /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
  }
  function whatTimeIsItThere(offsetSec) {
    const u = new Date(Date.now() + offsetSec * 1000);
    return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds());
  }
  const offsetBullshit = (s) => {   // "+05:30" or "Z" → seconds
    if (typeof s !== "string") return null;
    if (/Z$/.test(s)) return 0;
    const m = /([+-])(\d{2}):?(\d{2})$/.exec(s);
    return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60) : null;
  };
  const dayKey = (d) => `${d.getFullYear()}-${NT.pad(d.getMonth() + 1)}-${NT.pad(d.getDate())}`;
  const hourKey = (d) => `${dayKey(d)}T${NT.pad(d.getHours())}`;
  const h12 = () => !!NT.get("appearance.hour12");
  const prettyHour = (d) => (h12() ? `${d.getHours() % 12 || 12} ${d.getHours() < 12 ? "AM" : "PM"}` : `${NT.pad(d.getHours())}:00`);
  const fmtShort = (d) => (h12() ? `${d.getHours() % 12 || 12}:${NT.pad(d.getMinutes())}` : `${NT.pad(d.getHours())}:${NT.pad(d.getMinutes())}`);
  const weekday = (d, long) => d.toLocaleDateString("en", { weekday: long ? "long" : "short" });

  /* WEATHER CODES 0 to 99 */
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
  function translateWeatherCode(code) {
    const c = roundThatShit(code);
    if (c == null || c < 0 || c > 99) return { label: "Unknown", kind: "cloud" };
    const e = WMO[c] || (WMO_RANGES.find(([a, b]) => c >= a && c <= b) || [0, 0, "Cloudy", "cloud"]).slice(2);
    return { label: e[0], kind: e[1] };
  }
  const whatIsFallingFromTheSky = (code) => ({ snow: "Snow", sleet: "Sleet", storm: "Storms" })[translateWeatherCode(code).kind] || "Rain";
  /* AccuWeather icon → normal weather code. Mapped by hand. */
  const AW_ICON = { 1: 0, 2: 1, 3: 2, 4: 2, 5: 5, 6: 3, 7: 3, 8: 3, 11: 45, 12: 80, 13: 80, 14: 80, 15: 95, 16: 95, 17: 95, 18: 63,
    19: 85, 20: 85, 21: 85, 22: 73, 23: 73, 24: 79, 25: 79, 26: 66, 29: 68, 30: 0, 31: 0, 32: 0, 33: 0, 34: 1, 35: 2, 36: 2, 37: 5,
    38: 3, 39: 80, 40: 80, 41: 95, 42: 95, 43: 85, 44: 73 };
  const awCode = (i) => { const c = AW_ICON[roundThatShit(i)]; return c == null ? null : c; };

  /* ICONS: drew every damn one */
  const CLOUD = "M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 10.6 3.75 3.75 0 0 0 7 18z";
  const CLOUD_HI = "M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 6.6 3.75 3.75 0 0 0 7 14z";
  const CLOUD_LO = "M9 20h8a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 8 13.3 3.3 3.3 0 0 0 9 20z";
  const tinySnowflake = (x, y) => `M${x} ${y - 1.1}v2.2M${x - 1.1} ${y}h2.2`;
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
    snow: [P(CLOUD_HI), P(tinySnowflake(8, 18) + tinySnowflake(12, 20.6) + tinySnowflake(16, 18))],
    sleet: [P(CLOUD_HI), P("M8.5 17l-1.2 3.2M16.5 17l-1.2 3.2" + tinySnowflake(12, 19.4))],
    storm: [P(CLOUD_HI), P("M12.8 15l-2.3 3.6h3l-2.3 3.6")],
    arrow: [P("M12 19.5V4.5M6.5 10 12 4.5 17.5 10")],
    sunrise: [P("M3 19h18M7 19a5 5 0 0 1 10 0"), P("M12 4v6M9.5 6.5 12 4l2.5 2.5")],
    sunset: [P("M3 19h18M7 19a5 5 0 0 1 10 0"), P("M12 4v6M9.5 7.5 12 10l2.5-2.5")],
    chev: [P("M6 9l6 6 6-6")],
  };
  const drawIcon = (kind, cls) => NT.svg("0 0 24 24", ICONS[kind] || ICONS.cloud, "wx-ic" + (cls ? " " + cls : ""));
  const whatDoesTheSkyLookLike = (kind, day) => (kind === "clear" ? (day ? "sun" : "moon") : kind === "part" ? (day ? "partDay" : "partNight") : kind);

  /* SCALES */
  const UV_LEVELS = [[2, "Low", "ok"], [5, "Moderate", "warn"], [7, "High", "warn"], [10, "Very high", "bad"], [Infinity, "Extreme", "bad"]];
  function howCrispyWillIGet(u) {
    const v = Math.max(0, Math.round(numberOrNothing(u) || 0));
    const [, label, s] = UV_LEVELS.find(([z]) => v <= z);
    return { v, label, s };
  }
  const AQI_LEVELS = [
    [50, "Good", "Good", "ok"], [100, "Moderate", "Moderate", "warn"], [150, "Unhealthy for sensitive groups", "Sensitive", "warn"],
    [200, "Unhealthy", "Unhealthy", "bad"], [300, "Very unhealthy", "Very unhealthy", "bad"], [Infinity, "Hazardous", "Hazardous", "bad"],
  ];
  function howFuckedAreMyLungs(a) {
    const v = Math.max(0, Math.round(a));
    const k = AQI_LEVELS.findIndex(([z]) => v <= z);
    const [z, label, short, s] = AQI_LEVELS[k];
    const lo = k ? AQI_LEVELS[k - 1][0] : 0, hi = Number.isFinite(z) ? z : 500;
    return { v, k, label, short, s, frac: (k + keepItReasonable((v - lo) / (hi - lo), 0, 1)) / AQI_LEVELS.length };
  }
  function km(a, b) {   // distance on a sphere. School maths, finally.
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

  /* LOCATION */
  const coordKey = (loc) => `${loc.lat.toFixed(loc.dp || 2)},${loc.lon.toFixed(loc.dp || 2)}`;
  const nameThisPlace = (g) => ({
    name: textOrNothing(g && (g.city || g.locality || g.principalSubdivision)),
    region: textOrNothing(g && g.principalSubdivision),
    country: textOrNothing(g && g.countryName),
  });
  function theCityYouPicked() {
    const c = NT.get("weather.city");
    if (!c || typeof c !== "object" || numberOrNothing(c.lat) == null || numberOrNothing(c.lon) == null) return null;
    const loc = { lat: rd(c.lat, 2), lon: rd(c.lon, 2), dp: 2, name: textOrNothing(c.name), region: textOrNothing(c.admin1), country: textOrNothing(c.country), src: "city" };
    return isThatOnEarth(loc) ? loc : null;
  }
  function lastKnownPlace() {
    const s = NT.store.get("loc");
    if (!s || s.mode !== "auto" || !isThatOnEarth(s) || !!s.precise !== precise()) return null;
    const dp = s.src === "gps" && s.precise ? 4 : 2;
    return { lat: rd(s.lat, dp), lon: rd(s.lon, dp), dp, name: textOrNothing(s.name), region: textOrNothing(s.region), country: textOrNothing(s.country),
      src: s.src === "gps" ? "gps" : "ip", acc: numberOrNothing(s.acc), precise: !!s.precise, mode: "auto", t: numberOrNothing(s.t) || 0 };
  }
  function askBrowserWhereWeAre(exact) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      let done = false, timer = 0;
      const fin = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
      timer = setTimeout(() => fin(null), exact ? 12000 : 8000);
      const dp = exact ? 4 : 2;   // rounded before anyone sees it
      try {
        navigator.geolocation.getCurrentPosition(
          (p) => fin({ lat: rd(p.coords.latitude, dp), lon: rd(p.coords.longitude, dp), dp, acc: numberOrNothing(p.coords.accuracy) }),
          () => fin(null),
          { timeout: exact ? 10000 : 6000, maximumAge: exact ? 10 * MIN : HOUR, enableHighAccuracy: exact });
      } catch { fin(null); }
    });
  }
  async function guessWhereTheHellWeAre() {
    const exact = precise();
    const pos = await askBrowserWhereWeAre(exact);
    if (pos && isThatOnEarth(pos)) {
      let place = nameThisPlace(null);
      try { place = nameThisPlace(await NT.fetchJSON(`${API.reverse}?latitude=${pos.lat.toFixed(2)}&longitude=${pos.lon.toFixed(2)}&localityLanguage=en`)); }
      catch (e) { grumble("reverse geocode", e); }
      return { ...pos, ...place, src: "gps", precise: exact };
    }
    try {   // no coordinates sent, it guesses from your IP
      const g = await NT.fetchJSON(`${API.reverse}?localityLanguage=en`);
      const loc = { lat: rd(numberOrNothing(g.latitude) || 0, 2), lon: rd(numberOrNothing(g.longitude) || 0, 2), dp: 2, ...nameThisPlace(g), src: "ip", precise: exact };
      return numberOrNothing(g.latitude) != null && numberOrNothing(g.longitude) != null && isThatOnEarth(loc) ? loc : null;
    } catch (e) { grumble("ip location", e); return null; }
  }
  async function whereTheFuckAreWe() {
    if (NT.get("weather.mode") === "city") {
      const c = theCityYouPicked();
      if (!c) throw new Error("nocity");
      return c;
    }
    const saved = lastKnownPlace();
    if (saved && !NT.force && Date.now() - saved.t < TTL.loc) return saved;
    const found = await guessWhereTheHellWeAre();
    if (found) {
      const loc = { ...found, mode: "auto", t: Date.now() };
      NT.store.set("loc", loc);
      return loc;
    }
    if (saved) return saved;   // old beats nothing
    throw new Error("noloc");
  }

  /* CACHE */
  const peek = (key) => { const c = NT.store.get("c." + key); return c && c.v != null ? { v: c.v, t: numberOrNothing(c.t) || 0 } : null; };
  /* Fresh copy, else load, else the old one plus the error. */
  async function cacheItOrDie(key, ttl, loader, force) {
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

  /* OPEN-METEO: free, no key, actually good */
  function pick(o, keys) {
    const r = {};
    for (const k of keys) r[k] = STR_KEYS.includes(k) ? textOrNothing(o && o[k], 20) : numberOrNothing(o && o[k]);
    return r;
  }
  function grabWhatWeNeed(o, keys) {
    const r = {};
    for (const k of keys) {
      const a = o && Array.isArray(o[k]) ? o[k].slice(0, 400) : [];
      r[k] = STR_KEYS.includes(k) ? a.map((x) => textOrNothing(x, 20)) : a.map(numberOrNothing);
    }
    return r;
  }
  const meteoBase = (loc) => ({ latitude: loc.lat.toFixed(loc.dp || 2), longitude: loc.lon.toFixed(loc.dp || 2), timezone: "auto" });
  async function askOpenMeteo(loc, units) {
    const q = new URLSearchParams({ ...meteoBase(loc), current: F_CURRENT.join(","), hourly: F_HOURLY.join(","), daily: F_DAILY.join(","), forecast_days: "8" });
    if (units === "imperial") { q.set("temperature_unit", "fahrenheit"); q.set("wind_speed_unit", "mph"); q.set("precipitation_unit", "inch"); }
    const f = await NT.fetchJSON(`${API.forecast}?${q}`);
    if (!f || typeof f !== "object" || !f.current || !f.hourly || !Array.isArray(f.hourly.time) || !f.daily || !Array.isArray(f.daily.time)) {
      throw new Error("unexpected forecast response");
    }
    const cur = pick(f.current, ["time", ...F_CURRENT]);
    const vu = textOrNothing(f.current_units && f.current_units.visibility, 8);
    if (cur.visibility != null && vu === "ft") cur.visibility *= 0.3048;   // always metres inside
    return { v: V, src: "openmeteo", units, off: numberOrNothing(f.utc_offset_seconds) || 0, cur,
      hourly: grabWhatWeNeed(f.hourly, ["time", ...F_HOURLY]), daily: grabWhatWeNeed(f.daily, ["time", ...F_DAILY]), link: "" };
  }
  async function askAboutTheAir(loc) {
    const q = new URLSearchParams({ ...meteoBase(loc), current: "us_aqi,pm2_5,pm10" });
    const a = await NT.fetchJSON(`${API.air}?${q}`, { maxBytes: 200_000 });
    const c = a && a.current;
    if (!c || numberOrNothing(c.us_aqi) == null) throw new Error("no air data");
    return { src: "cams", aqi: numberOrNothing(c.us_aqi), pm25: numberOrNothing(c.pm2_5), pm10: numberOrNothing(c.pm10), unit: "µg/m³", station: "", full: "", dist: null, url: "", time: textOrNothing(c.time, 20) };
  }

  /* WAQI: nearest real station, tells you how screwed your lungs are */
  const cleanStationName = (s) => textOrNothing(String(s || "").split(",")[0].replace(/\([^)]*\)/g, " ").replace(/\s+-\s+.*$/, ""), 40);
  async function askTheAirNerds(loc, token) {
    const dp = loc.dp || 2;
    const url = `${API.waqi}geo:${loc.lat.toFixed(dp)};${loc.lon.toFixed(dp)}/?${new URLSearchParams({ token })}`;
    const j = await NT.fetchJSON(url, { maxBytes: 300_000 });
    if (!j || j.status !== "ok" || !j.data || typeof j.data !== "object") {
      const msg = j && typeof j.data === "string" ? j.data : "";
      throw new Error(/key|token/i.test(msg) ? "waqi-key" : /quota|limit/i.test(msg) ? "waqi-quota" : "waqi-error");
    }
    const d = j.data;
    const aqi = numberOrNothing(d.aqi) != null ? d.aqi : typeof d.aqi === "string" && /^\d{1,4}$/.test(d.aqi) ? +d.aqi : null;
    if (aqi == null) throw new Error("waqi-nodata");
    const city = d.city && typeof d.city === "object" ? d.city : {};
    const geo = Array.isArray(city.geo) ? city.geo : [];
    const st = { lat: numberOrNothing(geo[0]), lon: numberOrNothing(geo[1]) };
    const iaqi = d.iaqi && typeof d.iaqi === "object" ? d.iaqi : {};
    const sub = (k) => numberOrNothing(iaqi[k] && iaqi[k].v);
    return {
      src: "waqi", aqi, pm25: sub("pm25"), pm10: sub("pm10"), unit: "index",
      station: cleanStationName(city.name), full: textOrNothing(city.name, 120),
      dist: isThatOnEarth(st) ? Math.round(km(loc, st) * 10) / 10 : null,
      url: NT.safeUrl(textOrNothing(city.url, 300)) || "", time: textOrNothing(d.time && d.time.iso, 30),
    };
  }

  /* ACCUWEATHER: your key, 50 calls a day. FIFTY. So cache everything. */
  const AW_NOTE = { key: "AccuWeather: key rejected", quota: "AccuWeather: quota reached", nokey: "AccuWeather: add a key in Settings", down: "AccuWeather: unavailable" };
  const awUrl = (path, params) => `${API.aw}${path}?${new URLSearchParams({ apikey: awKey(), ...params })}`;
  function didTheyCutUsOff() {
    const b = NT.store.get("aw.block");
    if (!b || b.k !== fp(awKey())) return null;
    if (b.why === "key") return "key";
    if (b.why === "quota" && Date.now() < (numberOrNothing(b.until) || 0)) return "quota";
    return null;
  }
  function theyCutUsOff(e) {
    const s = whatWentWrong(e);
    const why = s === 401 || s === 403 ? "key" : s === 503 || s === 429 ? "quota" : null;
    if (why) NT.store.set("aw.block", { why, k: fp(awKey()), until: Date.now() + TTL.awQuota });
    return why;
  }
  async function awLocation(loc) {
    const ck = "awloc." + coordKey(loc);
    const c = peek(ck);
    if (c && c.v && typeof c.v.key === "string" && /^[0-9A-Za-z_-]{1,24}$/.test(c.v.key)) return c.v;   // kept until you clear it
    const dp = loc.dp || 2;
    const j = await NT.fetchJSON(awUrl("locations/v1/cities/geoposition/search", { q: `${loc.lat.toFixed(dp)},${loc.lon.toFixed(dp)}` }), { maxBytes: 200_000 });
    const key = textOrNothing(j && j.Key, 24);
    if (!/^[0-9A-Za-z_-]{1,24}$/.test(key)) throw new Error("unexpected accuweather location");
    const v = { key, name: textOrNothing(j.LocalizedName) };
    NT.store.set("c." + ck, { t: Date.now(), v });
    return v;
  }
  function awCurrent(j, units) {
    const o = Array.isArray(j) ? j[0] : null;
    if (!o || typeof o !== "object") throw new Error("unexpected accuweather current");
    const U = units === "imperial" ? "Imperial" : "Metric";
    const g = (x) => numberOrNothing(x && x[U] && x[U].Value);
    const gm = (x) => numberOrNothing(x && x.Metric && x.Metric.Value);
    const t = textOrNothing(o.LocalObservationDateTime, 30);
    const vis = gm(o.Visibility);
    return {
      time: t.slice(0, 16), off: offsetBullshit(t), label: textOrNothing(o.WeatherText, 40),
      temperature_2m: g(o.Temperature), apparent_temperature: g(o.RealFeelTemperature),
      relative_humidity_2m: numberOrNothing(o.RelativeHumidity), dew_point_2m: g(o.DewPoint),
      weather_code: awCode(o.WeatherIcon), is_day: o.IsDayTime === true ? 1 : o.IsDayTime === false ? 0 : null,
      cloud_cover: numberOrNothing(o.CloudCover), pressure_msl: gm(o.Pressure),   // mb = hPa, two names for one thing
      wind_speed_10m: g(o.Wind && o.Wind.Speed), wind_direction_10m: numberOrNothing(o.Wind && o.Wind.Direction && o.Wind.Direction.Degrees),
      wind_gusts_10m: g(o.WindGust && o.WindGust.Speed),
      visibility: vis == null ? null : vis * 1000, uv_index: numberOrNothing(o.UVIndex),
      link: NT.safeUrl(textOrNothing(o.Link || o.MobileLink, 400)) || "",
    };
  }
  function awHourly(j) {
    if (!Array.isArray(j)) throw new Error("unexpected accuweather hourly");
    const r = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [], is_day: [], uv_index: [] };
    for (const o of j.slice(0, 24)) {
      const t = o && textOrNothing(o.DateTime, 30);
      if (!t || !lieAboutTimeZones(t)) continue;
      r.time.push(t.slice(0, 16));
      r.temperature_2m.push(numberOrNothing(o.Temperature && o.Temperature.Value));
      r.precipitation_probability.push(numberOrNothing(o.PrecipitationProbability));
      r.weather_code.push(awCode(o.WeatherIcon));
      r.is_day.push(o.IsDaylight === true ? 1 : 0);
      r.uv_index.push(numberOrNothing(o.UVIndex));
    }
    return r;
  }
  function awDaily(j) {
    const list = j && Array.isArray(j.DailyForecasts) ? j.DailyForecasts.slice(0, 7) : null;
    if (!list) throw new Error("unexpected accuweather daily");
    const r = { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], sunrise: [], sunset: [], daylight_duration: [],
      uv_index_max: [], precipitation_probability_max: [] };
    for (const o of list) {
      const date = o && textOrNothing(o.Date, 30);
      if (!date || !lieAboutTimeZones(date)) continue;
      const T = o.Temperature || {}, D = o.Day || {}, N = o.Night || {}, S = o.Sun || {};
      const rise = textOrNothing(S.Rise, 30).slice(0, 16), set = textOrNothing(S.Set, 30).slice(0, 16);
      const wr = lieAboutTimeZones(rise), ws = lieAboutTimeZones(set);
      const uv = (Array.isArray(o.AirAndPollen) ? o.AirAndPollen : []).find((x) => x && x.Name === "UVIndex");
      const pd = numberOrNothing(D.PrecipitationProbability), pn = numberOrNothing(N.PrecipitationProbability);
      r.time.push(date.slice(0, 10));
      r.weather_code.push(awCode(D.Icon));
      r.temperature_2m_max.push(numberOrNothing(T.Maximum && T.Maximum.Value));
      r.temperature_2m_min.push(numberOrNothing(T.Minimum && T.Minimum.Value));
      r.sunrise.push(wr ? rise : "");
      r.sunset.push(ws ? set : "");
      r.daylight_duration.push(wr && ws ? Math.max(0, (ws - wr) / 1000) : null);
      r.uv_index_max.push(uv ? numberOrNothing(uv.Value) : null);
      r.precipitation_probability_max.push(pd == null && pn == null ? null : Math.max(pd || 0, pn || 0));
    }
    return r;
  }
  /* dress AccuWeather up as Open-Meteo so nothing else has to know */
  function pretendToBeOpenMeteo(cur, hr, dy, units) {
    if (!cur || !hr || !dy || !Array.isArray(hr.time) || !Array.isArray(dy.time)) return null;
    const hk = (cur.time || "").slice(0, 13);
    const keys = Object.keys(hr);
    const hourly = {};
    keys.forEach((k) => { hourly[k] = []; });
    if (hk.length === 13) {   // their hours start at the next one, so fill in this one
      const p0 = hr.time.findIndex((t) => t.slice(0, 13) > hk);
      hourly.time.push(hk + ":00");
      hourly.temperature_2m.push(cur.temperature_2m);
      hourly.precipitation_probability.push(p0 >= 0 ? hr.precipitation_probability[p0] : null);
      hourly.weather_code.push(cur.weather_code);
      hourly.is_day.push(cur.is_day);
      hourly.uv_index.push(cur.uv_index);
    }
    hr.time.forEach((t, i) => { if (!hk || t.slice(0, 13) > hk) keys.forEach((k) => hourly[k].push(hr[k][i])); });
    return { v: V, src: "accuweather", units, off: numberOrNothing(cur.off) != null ? cur.off : 0, cur, hourly, daily: dy, link: cur.link || "" };
  }
  const awParts = (lk, units) => ({ cur: `aw.cur.${lk}.${units}`, hr: `aw.hr.${lk}.${units}`, dy: `aw.dy.${lk}.${units}` });
  async function askAccuWeatherNicely(loc, units) {
    const lk = await awLocation(loc);
    const id = encodeURIComponent(lk.key);
    const k = awParts(lk.key, units);
    const metric = units === "imperial" ? "false" : "true";
    const [cur, hr, dy] = await Promise.all([
      cacheItOrDie(k.cur, TTL.awCur, async () => awCurrent(await NT.fetchJSON(awUrl(`currentconditions/v1/${id}`, { details: "true" }), { maxBytes: 300_000 }), units), NT.force),
      cacheItOrDie(k.hr, TTL.awHr, async () => awHourly(await NT.fetchJSON(awUrl(`forecasts/v1/hourly/12hour/${id}`, { metric, details: "true" }), { maxBytes: 500_000 })), false),
      cacheItOrDie(k.dy, TTL.awDay, async () => awDaily(await NT.fetchJSON(awUrl(`forecasts/v1/daily/5day/${id}`, { metric, details: "true" }), { maxBytes: 500_000 })), false),
    ]);
    const v = pretendToBeOpenMeteo(cur.v, hr.v, dy.v, units);
    if (!isThisForecastLegit(v)) throw new Error("unexpected accuweather data");
    return { v, t: cur.t, err: cur.err || hr.err || dy.err || null };
  }

  /* WHERE IT CAME FROM */
  const meteoKey = (loc, units) => `wx.om.${coordKey(loc)}.${units}`;
  const airKey = (loc, src) => `wx.aq.${src}.${coordKey(loc)}`;
  async function getTheDamnForecast(loc, units) {
    const notes = [];
    if (provider() === "accuweather") {
      const blocked = awKey() ? didTheyCutUsOff() : "nokey";
      if (!blocked) {
        try {
          const r = await askAccuWeatherNicely(loc, units);
          if (r.err) { grumble("accuweather", r.err); const why = theyCutUsOff(r.err); if (why) notes.push(AW_NOTE[why]); }
          return { v: r.v, t: r.t, notes };
        } catch (e) { grumble("accuweather", e); notes.push(AW_NOTE[theyCutUsOff(e) || "down"]); }
      } else notes.push(AW_NOTE[blocked]);
    }
    const r = await cacheItOrDie(meteoKey(loc, units), TTL.wx, () => askOpenMeteo(loc, units), NT.force);
    if (r.err) grumble("forecast", r.err);
    return { v: r.v, t: r.t, notes };
  }
  async function getTheDamnAir(loc) {
    const notes = [];
    if (aqiSource() === "waqi") {
      const tok = waqiToken();
      if (!tok) notes.push("WAQI: add a token in Settings");
      else {
        try {
          const r = await cacheItOrDie(airKey(loc, "waqi"), TTL.air, () => askTheAirNerds(loc, tok), NT.force);
          if (r.err) grumble("waqi", r.err);
          return { air: r.v, t: r.t, notes };
        } catch (e) {
          grumble("waqi", e);
          const m = e && e.message;
          notes.push(m === "waqi-key" ? "WAQI: token rejected" : m === "waqi-quota" ? "WAQI: quota reached" : m === "waqi-nodata" ? "WAQI: no station nearby" : "WAQI: unavailable");
        }
      }
    }
    try {
      const r = await cacheItOrDie(airKey(loc, "cams"), TTL.air, () => askAboutTheAir(loc), NT.force);
      return { air: r.v, t: r.t, notes };
    } catch (e) { grumble("air quality", e); return { air: null, t: 0, notes }; }
  }
  /* Best guess from cache, for the first paint */
  function bestGuessFromTheFridge(loc, units) {
    let fc = null;
    if (provider() === "accuweather" && awKey() && !didTheyCutUsOff()) {
      const lk = peek("awloc." + coordKey(loc));
      if (lk && lk.v && lk.v.key) {
        const k = awParts(lk.v.key, units);
        const cur = peek(k.cur), hr = peek(k.hr), dy = peek(k.dy);
        const v = cur && hr && dy ? pretendToBeOpenMeteo(cur.v, hr.v, dy.v, units) : null;
        if (isThisForecastLegit(v)) fc = { v, t: cur.t };
      }
    }
    if (!fc) fc = peek(meteoKey(loc, units));
    if (!fc || !isThisForecastLegit(fc.v)) return null;
    const a = (aqiSource() === "waqi" && waqiToken() && peek(airKey(loc, "waqi"))) || peek(airKey(loc, "cams"));
    return { fc: { ...fc, notes: [] }, air: { air: a ? a.v : null, t: a ? a.t : 0, notes: [] } };
  }
  const isThisForecastLegit = (v) => !!v && v.v === V && !!v.cur && !!v.hourly && Array.isArray(v.hourly.time) && v.hourly.time.length > 0 &&
    !!v.daily && Array.isArray(v.daily.time) && v.daily.time.length > 0;
  const validAir = (a) => !!a && typeof a === "object" && numberOrNothing(a.aqi) != null && (a.src === "waqi" || a.src === "cams");

  /* THE MODEL: everything the views need, worked out once. Big, ugly, right. */
  function theBigUglyModel(s) {
    const v = s.fc.v, loc = s.loc;
    const imp = v.units === "imperial";
    const c = v.cur, h = v.hourly, d = v.daily;
    const hv = (k, i) => numberOrNothing((h[k] || [])[i]);
    const dv = (k, i) => numberOrNothing((d[k] || [])[i]);
    const ht = h.time, dt = d.time;
    const now = whatTimeIsItThere(numberOrNothing(v.off) || 0);

    let i0 = ht.findIndex((t) => t.slice(0, 13) === hourKey(now));
    if (i0 < 0) { i0 = 0; ht.forEach((t, i) => { const w = lieAboutTimeZones(t); if (w && w <= now) i0 = i; }); }
    let di = dt.indexOf(dayKey(now));
    if (di < 0) { di = 0; dt.forEach((t, i) => { const w = lieAboutTimeZones(t); if (w && w <= now) di = i; }); }

    // sun
    const sunAt = (k, key) => lieAboutTimeZones((d[key] || [])[k]);
    const rise0 = sunAt(di, "sunrise"), set0 = sunAt(di, "sunset");
    const dayLen = dv("daylight_duration", di);
    let polar = null;
    if (!rise0 || !set0 || +rise0 === +set0) polar = dayLen != null && dayLen > 43200 ? "day" : dayLen != null ? "night" : null;
    const nextOf = (key) => {
      for (let k = di; k < dt.length; k++) { const w = sunAt(k, key), r = sunAt(k, "sunrise"), st = sunAt(k, "sunset"); if (w && r && st && +r !== +st && w > now) return w; }
      return null;
    };
    const isDay = polar ? polar === "day" : rise0 && set0 ? now >= rise0 && now < set0 : c.is_day === 1;

    const temp = numberOrNothing(c.temperature_2m);
    const base = translateWeatherCode(c.weather_code);
    const cond = { label: textOrNothing(c.label, 40) || base.label, kind: base.kind };

    // this hour and the next 23
    const span = [];
    for (let i = i0; i < Math.min(ht.length, i0 + SPAN); i++) {
      const t = lieAboutTimeZones(ht[i]);
      if (!t) continue;
      const first = i === i0;
      span.push({
        i, t, now: first,
        temp: first && temp != null ? temp : hv("temperature_2m", i),
        code: first && c.weather_code != null ? c.weather_code : hv("weather_code", i),
        day: first ? isDay : hv("is_day", i) === 1,
        p: hv("precipitation_probability", i),
      });
    }
    for (let i = 1; i < span.length; i++) if (span[i].temp == null) span[i].temp = span[i - 1].temp;
    const cells = span.slice(0, HOURS);

    // first hour that's likely wet
    let rain = null, maxP = null, maxPi = -1;
    for (let i = i0; i < Math.min(ht.length, i0 + HOURS); i++) {
      const p = hv("precipitation_probability", i);
      if (p == null) continue;
      if (!rain && p >= 50) rain = { i, t: i === i0 ? now : lieAboutTimeZones(ht[i]), p: Math.round(p), word: whatIsFallingFromTheSky(hv("weather_code", i)) };
      if (maxP == null || p > maxP) { maxP = p; maxPi = i; }
    }

    // the outlook in one line
    const hours = (a, b) => { const r = []; for (let i = a; i < Math.min(ht.length, b); i++) r.push({ i, t: lieAboutTimeZones(ht[i]), v: hv("temperature_2m", i) }); return r; };
    const todayEnd = (() => { let e = i0; const k = dayKey(now); while (e < ht.length && ht[e].startsWith(k)) e++; return e; })();
    let outlook = null;
    if (isDay && temp != null) {
      const pk = pickTheBest(hours(i0 + 1, todayEnd), (a, b) => a > b);
      if (pk && pk.v >= temp + 1) outlook = `High of ${addDegreeThingy(pk.v)} around ${NT.fmtTime(pk.t)}.`;
    }
    if (!outlook && temp != null) {
      const tr = pickTheBest(hours(i0 + 1, i0 + 13), (a, b) => a < b);
      if (tr && tr.v <= temp - 1) outlook = `Low of ${addDegreeThingy(tr.v)} around ${NT.fmtTime(tr.t)}.`;
    }
    if (!outlook && di + 1 < dt.length && dv("temperature_2m_max", di + 1) != null) {
      outlook = `Tomorrow ${addDegreeThingy(dv("temperature_2m_max", di + 1))}, ${translateWeatherCode(dv("weather_code", di + 1)).label.toLowerCase()}.`;
    }
    let say;
    if (rain) say = rain.i === i0 ? `${rain.word} likely now (${rain.p}%).` : `${rain.word} likely from ${NT.fmtTime(rain.t)} (${rain.p}%).`;
    else if (maxP != null && maxP >= 30) say = `${Math.round(maxP)}% chance of ${whatIsFallingFromTheSky(hv("weather_code", maxPi)).toLowerCase()} later.`;
    else say = `Dry for the next ${HOURS} hours.`;

    // UV now, and today's peak if it's still coming
    const uv = howCrispyWillIGet(c.uv_index != null ? c.uv_index : hv("uv_index", i0));
    const uvAhead = pickTheBest(hours(i0 + 1, todayEnd).map((x) => ({ t: x.t, v: hv("uv_index", x.i) })), (a, b) => a > b);
    const uvTomorrow = dv("uv_index_max", di + 1);

    const air = validAir(s.air.air) ? s.air.air : null;
    return {
      v, s, imp, c, h, d, hv, dv, ht, dt, now, i0, di, todayEnd,
      loc: { name: textOrNothing(loc && loc.name), region: textOrNothing(loc && loc.region), country: textOrNothing(loc && loc.country), src: loc && loc.src,
        acc: numberOrNothing(loc && loc.acc), precise: !!(loc && loc.precise) },
      u: { t: imp ? "°F" : "°C", wind: imp ? "mph" : "km/h", dist: imp ? "mi" : "km" },
      cond, isDay, temp, feels: numberOrNothing(c.apparent_temperature),
      hi: dv("temperature_2m_max", di), lo: dv("temperature_2m_min", di),
      cells, span, rain, say, outlook, uv, uvAhead, uvTomorrow,
      air, aq: air ? howFuckedAreMyLungs(air.aqi) : null,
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

  /* THE CHIP by the clock: icon, degrees, and one word about it */
  function sayTheWeather(box, sky, temp, word) {
    const t = el("span", "wx-t");
    t.append(el("b", null, temp), el("span", null, word || ""));
    box.dataset.sky = sky;
    box.replaceChildren(drawIcon(sky), t);
  }
  function drawTheLittleChip(m) {
    const box = NT.$("weather-mini");
    if (!box) return;
    sayTheWeather(box, whatDoesTheSkyLookLike(m.cond.kind, m.isDay), addDegreeThingy(m.temp), m.cond.label);
    NT.store.set("wx.line", [box.dataset.sky, addDegreeThingy(m.temp), m.cond.label]);
    const parts = [`${m.loc.name ? m.loc.name + ": " : ""}${addDegreeThingy(m.temp)}, ${m.cond.label.toLowerCase()}`,
      `feels like ${addDegreeThingy(m.feels)}`, `high ${addDegreeThingy(m.hi)}, low ${addDegreeThingy(m.lo)}`];
    if (m.aq) parts.push(`air quality ${m.aq.v}, ${m.aq.label.toLowerCase()}`);
    box.setAttribute("aria-label", `Weather. ${parts.join(". ")}. Open the forecast.`);
    box.title = `${m.loc.name ? m.loc.name + ". " : ""}Feels like ${addDegreeThingy(m.feels)}, high ${addDegreeThingy(m.hi)}, low ${addDegreeThingy(m.lo)}`;
  }

  /* THE PANEL: now on the left, the week on the right, the next hours along the bottom. Third time lucky. */
  const whenIsTheSun = (d) => (h12() ? `${fmtShort(d)} ${d.getHours() < 12 ? "am" : "pm"}` : fmtShort(d));
  const lc = (t) => String(t || "").toLowerCase();
  function oneSentence(m) {
    const t = m.cells.slice(0, 12).map((c) => c.temp), lo = Math.min(...t), up = Math.max(...t), dry = /^Dry/.test(m.say || "");
    const where = m.temp - lo >= 2 ? `, down to ${addDegreeThingy(lo)}` : up - m.temp >= 2 ? `, up to ${addDegreeThingy(up)}` : "";
    return `${m.cond.label}. ${dry ? `Dry for the next 12 hours${where}.` : m.say || ""}`.trim();
  }
  /* the sun doesn't come out at 2am, whatever the icon thinks */
  function isTheSunUp(m, t) {
    if (m.polar || !m.rise0 || !m.set0) return !!m.isDay;
    const mins = (d) => d.getHours() * 60 + d.getMinutes();
    return mins(t) >= mins(m.rise0) && mins(t) < mins(m.set0);
  }
  function theNextFewHours(m) {
    const ol = el("ol", "wx-hours");
    m.cells.slice(0, 12).forEach((c) => {
      const p = roundThatShit(c.p) || 0, li = el("li"), w = translateWeatherCode(c.code), vis = hideFromScreenReaders(el("div"));
      vis.append(el("span", null, c.now ? "Now" : prettyHour(c.t).replace(":00", "")), drawIcon(whatDoesTheSkyLookLike(w.kind, c.now ? m.isDay : isTheSunUp(m, c.t))), el("b", null, addDegreeThingy(c.temp)), el("small", null, p >= 20 ? p + "%" : ""));
      li.append(vis, el("span", "sr-only", `${c.now ? "Now" : NT.fmtTime(c.t)}: ${addDegreeThingy(c.temp)}, ${lc(w.label)}${p >= 20 ? `, ${p}% chance of rain` : ""}.`));
      ol.append(li);
    });
    return ol;
  }
  /* each day gets a bar from its coldest to its warmest, all on the same scale */
  function sevenDaysOfThis(m) {
    const days = [];
    for (let k = m.di; k < Math.min(m.dt.length, m.di + 8); k++) {
      const date = lieAboutTimeZones(m.dt[k]), lo = m.dv("temperature_2m_min", k), hi = m.dv("temperature_2m_max", k);
      if (date && lo != null && hi != null) days.push({ date, lo, hi, today: k === m.di, p: roundThatShit(m.dv("precipitation_probability_max", k)) || 0, w: translateWeatherCode(m.dv("weather_code", k)) });
    }
    const ul = el("ul", "wx-week"), cold = Math.min(...days.map((d) => d.lo)), range = Math.max(...days.map((d) => d.hi)) - cold || 1;
    for (const d of days) {
      const li = el("li"), bar = hideFromScreenReaders(el("i", "wx-bar"));
      bar.style.setProperty("--a", (((d.lo - cold) / range) * 100).toFixed(1) + "%");
      bar.style.setProperty("--b", (100 - ((d.hi - cold) / range) * 100).toFixed(1) + "%");
      li.title = d.w.label;
      li.append(el("span", "wx-d", d.today ? "Today" : weekday(d.date)), hideFromScreenReaders(drawIcon(whatDoesTheSkyLookLike(d.w.kind, true))), el("small", null, d.p >= 20 ? `${d.p}%` : ""), el("span", "wx-lo", addDegreeThingy(d.lo)), bar, el("b", null, addDegreeThingy(d.hi)), el("span", "sr-only", d.w.label));
      ul.append(li);
    }
    return ul;
  }
  function aFewFacts(m) {
    const dl = el("dl", "wx-facts"), add = (k, v) => { const d = el("div"); d.append(el("dt", null, k), el("dd", null, v)); dl.append(d); }, sp = numberOrNothing(m.c.wind_speed_10m), rh = roundThatShit(m.c.relative_humidity_2m);
    if (m.feels != null) add("Feels like", addDegreeThingy(m.feels));
    if (sp != null) add("Wind", m.kmh(sp) < 1 ? "None" : `${roundThatShit(sp)} ${m.u.wind}`);
    if (rh != null) add("Humidity", `${rh}%`);
    if (m.aq) add("Air", `${m.aq.v}, ${lc(m.aq.label)}`);
    if (m.uv && m.uv.v >= 3) add("UV", `${m.uv.v}, ${lc(m.uv.label)}`);
    if (!m.polar && m.rise0 && m.set0) { const up = m.now >= m.rise0 && m.now < m.set0; add(up ? "Sunset" : "Sunrise", whenIsTheSun(up ? m.set0 : m.now < m.rise0 ? m.rise0 : m.nextRise || m.rise0)); }
    return dl;
  }
  function smallPrint(m) {
    const f = el("footer", "sh-foot"), aw = m.v.src === "accuweather", src = el("p");
    src.append(NT.link(aw ? m.v.link || LINKS.accuweather : LINKS.openmeteo, "ulink", aw ? "AccuWeather" : "Open-Meteo"));
    if (m.air) src.append(" and ", m.air.src === "waqi" ? NT.link(m.air.url || LINKS.waqi, "ulink", "WAQI") : NT.link(LINKS.cams, "ulink", "CAMS"));
    src.append(`, ${NT.fmtTime(m.s.fc.t || Date.now())}`);
    const city = NT.kit.btn(m.loc.src === "ip" ? "Wrong place?" : "Change city", "ulink", () => { NT.sheet.close(); NT.settings.open("weather"); });
    f.append(NT.choose({ label: "Units", cls: "plain", value: m.v.units, options: [{ value: "metric", label: "°C" }, { value: "imperial", label: "°F" }], onPick: (v) => { if (celsiusOrWrong() !== v) NT.set("weather.units", v); } }), src, city);
    const notes = [...(m.s.fc.notes || []), ...(m.s.air.notes || [])];
    if (notes.length) f.append(el("p", null, notes.join(" ")));
    return f;
  }
  function drawAllTheWeather(m) {
    const box = NT.$("weather");
    if (!box) return;
    const at = box.contains(document.activeElement) ? document.activeElement.dataset.fk : "";
    const now = el("section", "wx-now");
    now.append(el("h2", null, m.loc.name || "Weather"), el("p", "wx-deg", addDegreeThingy(m.temp)), el("p", "wx-say", oneSentence(m)), aFewFacts(m));
    box.replaceChildren(now, sevenDaysOfThis(m), theNextFewHours(m), smallPrint(m));
    if (at) { const n = box.querySelector(`[data-fk="${CSS.escape(at)}"]`); if (n) n.focus({ preventScroll: true }); }
  }

  /* STATES: skeleton, error, busy, regret */
  function spookySkeleton() {
    const mini = NT.$("weather-mini"), full = NT.$("weather"), was = NT.store.get("wx.line");
    if (mini) { mini.replaceChildren(); if (Array.isArray(was)) sayTheWeather(mini, was[0], String(was[1]).slice(0, 8), String(was[2] || "").slice(0, 40)); } // keep saying what it said last time until there's news. Politician mode.
    if (full) full.replaceChildren(NT.kit.title("Weather"), NT.kit.say("Getting the forecast."));
    lookBusy(true);
  }
  function lookBusy(on) {
    for (const id of ["weather-mini", "weather"]) {
      const b = NT.$(id);
      if (!b) continue;
            if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy");
    }
  }
  function admitDefeat(kind) {
    const msg = {
      nocity: ["No city selected.", "Pick a city in Settings to see the forecast."],
      noloc: ["Couldn’t find your location.", "Allow location access, or set a city in Settings."],
      net: ["Weather is unavailable right now.", "Check your connection and try again."],
    }[kind] || ["Weather is unavailable right now.", "Try again in a moment."];
    whatWeShowedLast = null;
    const mini = NT.$("weather-mini"), full = NT.$("weather");
    if (mini) {
      mini.textContent = kind === "net" ? "No weather right now" : "Set your city";
      mini.setAttribute("aria-label", `Weather: ${msg[0]} Open details.`);
      mini.title = msg[0];
    }
    if (full) {
      const acts = el("p", "sh-acts"), { btn } = NT.kit;
      acts.append(btn("Try again", "btn", () => goGetTheWeather()));
      if (kind !== "net") acts.append(btn("Set your city", "ulink", () => { NT.sheet.close(); NT.settings.open("weather"); }));
      full.replaceChildren(NT.kit.title("Weather", msg[0]), NT.kit.say(msg[1]), acts);
    }
    lookBusy(false);
    NT.report("weather", null);
  }

  /* REPORT */
  function tellEveryone(m) {
    NT.report("weather", {
      city: m.loc.name || "",
      temp: roundThatShit(m.temp),
      unit: m.u.t,
      cond: m.cond.label.toLowerCase(),
      hi: roundThatShit(m.hi),
      lo: roundThatShit(m.lo),
      feels: roundThatShit(m.feels),
      rain: m.rain ? { at: NT.fmtTime(m.rain.t), p: m.rain.p } : null,
      uv: m.uv.v,
      uvLabel: m.uv.label,
      aqi: m.aq ? { value: m.aq.v, label: m.aq.label, source: airSource(m) } : null,
      sunrise: m.nextRise ? NT.fmtTime(m.nextRise) : "",
      sunset: m.nextSet ? NT.fmtTime(m.nextSet) : "",
      isDay: !!m.isDay,
    });
  }

  /* THE CONTROLLER: where it all gets tied together with string */
  let started = false, onlyTheLastOneCounts = 0, whatWeShowedLast = null, lastLoad = 0, isItRotten = false;

  function drawEverything(snap) {
    let m;
    try { m = theBigUglyModel(snap); } catch (e) { console.error("weather model", e); return false; }
    whatWeShowedLast = snap;
    try { drawTheLittleChip(m); } catch (e) { console.error("weather mini", e); }
    try { drawAllTheWeather(m); } catch (e) { console.error("weather full", e); }
    lookBusy(false);
    try { tellEveryone(m); } catch (e) { console.error("weather report", e); }
    return true;
  }
  const drawItAgain = () => { if (whatWeShowedLast) drawEverything(whatWeShowedLast); };
  const viewKey = (loc, units) => `${coordKey(loc)}.${units}.${provider()}.${aqiSource()}`;
  const sigOf = (s) => [s.key, s.fc.t, s.air.t, s.fc.notes.join(), s.air.notes.join(), s.loc.name, s.loc.src].join("|");

  function bullshitFirstPaint() {
    const loc = NT.get("weather.mode") === "city" ? theCityYouPicked() : lastKnownPlace();
    if (!loc) return false;
    const units = celsiusOrWrong();
    const c = bestGuessFromTheFridge(loc, units);
    if (!c) return false;
    const snap = { ...c, loc, key: viewKey(loc, units) };
    snap.sig = sigOf(snap);
    return drawEverything(snap);
  }

  function takeOutTheTrash() {
    try {
      for (const k of Object.keys(localStorage)) {
        if (!/^nt\.c\.(wx|aw)\./.test(k)) continue;   // awloc.* (AccuWeather location keys) survive the purge
        const c = NT.store.get(k.slice(3));
        if (!c || Date.now() - (numberOrNothing(c.t) || 0) > TTL.prune) localStorage.removeItem(k);
      }
    } catch { /* storage said no */ }
  }

  async function goGetTheWeather() {
    const my = ++onlyTheLastOneCounts;
    lastLoad = Date.now();
    isItRotten = false;
    let loc;
    try { loc = await whereTheFuckAreWe(); }
    catch (e) { if (my === onlyTheLastOneCounts) admitDefeat(e && e.message === "nocity" ? "nocity" : "noloc"); return; }
    if (my !== onlyTheLastOneCounts) return;
    const units = celsiusOrWrong(), key = viewKey(loc, units);
    if (!whatWeShowedLast || whatWeShowedLast.key !== key) lookBusy(true);
    let fc, air;
    try { [fc, air] = await Promise.all([getTheDamnForecast(loc, units), getTheDamnAir(loc)]); }
    catch (e) {
      grumble("forecast", e);
      if (my !== onlyTheLastOneCounts) return;
      if (whatWeShowedLast && whatWeShowedLast.key === key) lookBusy(false); else admitDefeat("net");
      return;
    }
    if (my !== onlyTheLastOneCounts) return;
    if (!isThisForecastLegit(fc.v)) { if (whatWeShowedLast && whatWeShowedLast.key === key) lookBusy(false); else admitDefeat("net"); return; }
    const snap = { fc, air, loc, key };
    snap.sig = sigOf(snap);
    if (whatWeShowedLast && whatWeShowedLast.sig === snap.sig) lookBusy(false);   // already on screen, stop fussing
    else if (!drawEverything(snap)) admitDefeat("net");
    takeOutTheTrash();
  }

  function init() {
    if (started) return;
    started = true;
    const full = NT.$("weather");
    if (full) full.setAttribute("aria-label", "Weather forecast");
    if (!bullshitFirstPaint()) spookySkeleton();

    NT.on("settings", ({ path }) => {
      if (NT.touches(path, "weather")) goGetTheWeather();
      else if (NT.touches(path, "appearance.hour12")) drawItAgain();
    });
    NT.on("sheet", ({ id, open }) => {
      if (id !== "weather" || !open) return;
      if (Date.now() - lastLoad >= TTL.wx) goGetTheWeather();
    });
    const on = () => NT.get("sections.weather") !== false;
    setInterval(() => { if (document.hidden) isItRotten = true; else if (on()) goGetTheWeather(); }, TTL.wx);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && on() && (isItRotten || Date.now() - lastLoad >= TTL.wx)) goGetTheWeather();
    });
    goGetTheWeather();
  }

  /* FOR THE SETTINGS PANEL */
  async function searchCity(query) {
    const q = typeof query === "string" ? query.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (q.length < 2) return [];
    try {
      const j = await NT.fetchJSON(`${API.geocode}?${new URLSearchParams({ name: q, count: "6", language: "en", format: "json" })}`, { timeout: 7000 });
      const list = j && Array.isArray(j.results) ? j.results : [];
      return list
        .map((r) => ({ name: textOrNothing(r && r.name), admin1: textOrNothing(r && r.admin1), country: textOrNothing(r && r.country), lat: numberOrNothing(r && r.latitude), lon: numberOrNothing(r && r.longitude) }))
        .filter((r) => r.name && r.lat != null && r.lon != null && isThatOnEarth(r))
        .map((r) => ({ ...r, lat: rd(r.lat, 2), lon: rd(r.lon, 2) }))
        .slice(0, 6);
    } catch (e) {
      grumble("city search", e);
      return [];
    }
  }
  /* What the last paint used. No keys, no coordinates. */
  function status() {
    if (!whatWeShowedLast) return null;
    return {
      forecast: whatWeShowedLast.fc.v.src === "accuweather" ? "AccuWeather" : "Open-Meteo",
      aqi: whatWeShowedLast.air.air && validAir(whatWeShowedLast.air.air) ? (whatWeShowedLast.air.air.src === "waqi" ? "WAQI" : "CAMS model") : "",
      notes: [...whatWeShowedLast.fc.notes, ...whatWeShowedLast.air.notes],
    };
  }

  NT.weather = { searchCity, status, validKey: (k) => !!cleanKey(k) };
  NT.register("weather", { init, refresh: () => goGetTheWeather() });
})();

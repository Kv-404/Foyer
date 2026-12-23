/* Default settings and way too many constants. Read them through NT.get(path), never edit at runtime. */
"use strict";

const NT_ENGINES = {
  brave:      { name: "Brave",      url: "https://search.brave.com/search?q=%s",  suggest: "https://search.brave.com/api/suggest?q=%s" },
  google:     { name: "Google",     url: "https://www.google.com/search?q=%s",    suggest: "https://suggestqueries.google.com/complete/search?client=firefox&q=%s" },
  duckduckgo: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=%s",          suggest: "https://duckduckgo.com/ac/?type=list&q=%s" },
  bing:       { name: "Bing",       url: "https://www.bing.com/search?q=%s",      suggest: "https://api.bing.com/osjson.aspx?query=%s" },
  kagi:       { name: "Kagi",       url: "https://kagi.com/search?q=%s",          suggest: null },
  startpage:  { name: "Startpage",  url: "https://www.startpage.com/do/search?q=%s", suggest: null },
  perplexity: { name: "Perplexity", url: "https://www.perplexity.ai/search?q=%s", suggest: null },
  custom:     { name: "Custom",     url: null,                                     suggest: null },
};

/* AI assistants the search bar can open. We send your question over and never see the answer. */
const NT_AI = {
  claude:     { name: "Claude",     url: "https://claude.ai/new?q=%s" },
  chatgpt:    { name: "ChatGPT",    url: "https://chatgpt.com/?q=%s" },
  perplexity: { name: "Perplexity", url: "https://www.perplexity.ai/search?q=%s" },
  grok:       { name: "Grok",       url: "https://grok.com/?q=%s" },
  copilot:    { name: "Copilot",    url: "https://copilot.microsoft.com/?q=%s" },
};

const NT_DEFAULTS = {
  version: 2,

  profile: { name: "" },

  appearance: {
    mode: "light",        // light | dark | black | auto (follows the computer)
    bg: "plain",          // key of NT_BACKGROUNDS (theme.js): plain | colour | photo | video | pinterest
    effect: "blur",       // blur | tint | solid: the search bar, sites, dock and panels
    paint: "#cfe3ff",     // the background colour, when bg is colour
    color: "blue",        // highlight: key of NT_COLORS (theme.js) | #rrggbb
    photo: "sunlight",    // key of NT_PHOTOS (theme.js) | "mine": the photos you added (kept in IndexedDB, backdrop.js)
    font: "clean",        // key of NT_FONTS
    clock: "plain",      // key of NT_CLOCKS
    theme: "",            // old theme, read once when upgrading from 2.1
    accent: "",           // old accent, same story
    hour12: false,
    seconds: false,
    motion: "full",       // full | reduced
  },

  /* What's on the page. Starts almost empty, because everything-on looked like shit. */
  sections: {
    weather: true, pins: true, bookmarks: true,
    day: false, later: false, focus: false, clocks: false, stocks: false,
    projects: false, github: false, localhost: false, services: false,
    pinterest: false,     // follows the Pinterest background
  },

  layout: {
    sides: { projects: "l", github: "l", localhost: "r", services: "r" },   // which edge each nerd tool stands at
    greeting: true,       // "Good morning, …"
    date: true,           // the date beside the clock
  },

  /* Focus timer and blocker (timer.js, background.js). */
  focus: {
    work: 25,             // minutes
    rest: 5,
    block: false,         // block the sites below
    blockMode: "focus",   // focus (only while a session runs) | always
    sites: [],            // bare domains, e.g. "youtube.com". You know which ones. You KNOW.
  },

  /* Public Pinterest boards or profiles, read from their RSS feeds (pinterest.js). */
  pinterest: { boards: [] },   // { name, url: "https://www.pinterest.com/user/board/" }

  /* Watchlist (watchlist.js): Yahoo symbols like "AAPL", "^NSEI", "BTC-USD". Not advice. */
  stocks: { symbols: [], names: null, bar: false },   // names: { symbol: name }, saved when found by search (null slot: kept whole)

  search: {
    engine: "brave",      // key of NT_ENGINES
    custom: "",           // https URL containing %s, used when engine = custom
    suggestions: true,    // ask the engine for suggestions while typing
    history: false,       // suggest from browser history (needs permission, stays on this device)
    focus: true,          // new tabs start in our search bar. See focus.js, bring a drink.
    ai: "claude",         // key of NT_AI, or "off": the "Ask AI" row and mode in the search bar
  },

  weather: {
    mode: "auto",         // auto (browser location, rounded) | city
    city: null,           // { name, admin1, country, lat, lon } when mode = city
    units: "metric",      // metric (°C, km/h, km) | imperial (°F, mph, mi)
    precise: false,       // true = full device precision; false = rounded to 2 decimals (~1 km)
    provider: "openmeteo",   // openmeteo (free, no key) | accuweather (needs accuweatherKey)
    accuweatherKey: "",      // user's own key from developer.accuweather.com (stays in this browser)
    aqiSource: "openmeteo",  // openmeteo (CAMS model) | waqi (nearest station, needs waqiToken)
    waqiToken: "",           // user's own token from aqicn.org/data-platform/token (stays in this browser)
  },

  github: { user: "" },        // your GitHub username (Settings → Developer)

  /* Your sites, checked for up or down. */
  projects: [],                  // e.g. { name: "Blog", url: "https://example.com" } — add in Settings → Projects

  ports: [3000, 5173, 8080, 4321],
  portNames: null,               // { "3000": "shop" }

  /* Status pages (statuspage.io). For proving it's not your fault. */
  services: [],

  clocks: [],                    // world clocks: { name, tz }, up to 4

  pins: [],

};

/* One-tap status pages. */
const NT_SERVICE_PRESETS = [
  { name: "GitHub", url: "https://www.githubstatus.com" },
  { name: "Vercel", url: "https://www.vercel-status.com" },
  { name: "Cloudflare", url: "https://www.cloudflarestatus.com" },
  { name: "npm", url: "https://status.npmjs.org" },
];

/* One-tap sites in setup. Half of them belong in the blocker. */
const NT_POPULAR = [
  { label: "YouTube", url: "https://www.youtube.com" },
  { label: "Gmail", url: "https://mail.google.com" },
  { label: "Instagram", url: "https://www.instagram.com" },
  { label: "WhatsApp", url: "https://web.whatsapp.com" },
  { label: "ChatGPT", url: "https://chatgpt.com" },
  { label: "Drive", url: "https://drive.google.com" },
  { label: "Netflix", url: "https://www.netflix.com" },
  { label: "Reddit", url: "https://www.reddit.com" },
  { label: "X", url: "https://x.com" },
  { label: "LinkedIn", url: "https://www.linkedin.com" },
  { label: "GitHub", url: "https://github.com" },
  { label: "Amazon", url: "https://www.amazon.com" },
];
const NT_DISTRACTIONS = ["youtube.com", "instagram.com", "reddit.com", "x.com", "facebook.com", "tiktok.com", "netflix.com", "twitch.tv"];
/* Market presets. Typed by hand. */
const NT_MARKETS = {
  IN: { name: "India", list: [
    { s: "^NSEI", name: "Nifty 50" }, { s: "^BSESN", name: "Sensex" }, { s: "^NSEBANK", name: "Bank Nifty" },
    { s: "RELIANCE.NS", name: "Reliance" }, { s: "TCS.NS", name: "TCS" }, { s: "HDFCBANK.NS", name: "HDFC Bank" },
    { s: "INFY.NS", name: "Infosys" }, { s: "USDINR=X", name: "USD/INR" } ] },
  US: { name: "United States", list: [
    { s: "^GSPC", name: "S&P 500" }, { s: "^IXIC", name: "Nasdaq" }, { s: "^DJI", name: "Dow Jones" }, { s: "^RUT", name: "Russell 2000" },
    { s: "AAPL", name: "Apple" }, { s: "MSFT", name: "Microsoft" }, { s: "NVDA", name: "Nvidia" }, { s: "TSLA", name: "Tesla" } ] },
  GB: { name: "United Kingdom", list: [{ s: "^FTSE", name: "FTSE 100" }] },
  EU: { name: "Europe", list: [{ s: "^STOXX50E", name: "Euro Stoxx 50" }, { s: "^GDAXI", name: "DAX" }, { s: "^FCHI", name: "CAC 40" }, { s: "EURUSD=X", name: "EUR/USD" }] },
  JP: { name: "Japan", list: [{ s: "^N225", name: "Nikkei 225" }] },
  CN: { name: "China & Hong Kong", list: [{ s: "000001.SS", name: "Shanghai" }, { s: "^HSI", name: "Hang Seng" }] },
  KR: { name: "South Korea", list: [{ s: "^KS11", name: "KOSPI" }] },
  SG: { name: "Singapore", list: [{ s: "^STI", name: "STI" }] },
  AU: { name: "Australia", list: [{ s: "^AXJO", name: "ASX 200" }] },
  CA: { name: "Canada", list: [{ s: "^GSPTSE", name: "TSX" }] },
  BR: { name: "Brazil", list: [{ s: "^BVSP", name: "Bovespa" }] },
  CRYPTO: { name: "Crypto", list: [{ s: "BTC-USD", name: "Bitcoin" }, { s: "ETH-USD", name: "Ethereum" }, { s: "SOL-USD", name: "Solana" }] },
  CMDTY: { name: "Commodities", list: [{ s: "GC=F", name: "Gold" }, { s: "SI=F", name: "Silver" }, { s: "CL=F", name: "Crude oil" }] },
};
const NT_TICKERS = Object.values(NT_MARKETS).flatMap((m) => m.list);   // every symbol we know by name

/* Home market and money by country. tz is for guessing where you are. */
const NT_COUNTRIES = {
  IN: { market: "IN", cash: "INR", tz: ["Asia/Kolkata", "Asia/Calcutta"] },
  US: { market: "US", cash: "USD", tz: ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "America/Detroit", "Pacific/Honolulu"] },
  GB: { market: "GB", cash: "GBP", tz: ["Europe/London"] },
  CA: { market: "CA", cash: "CAD", tz: ["America/Toronto", "America/Vancouver", "America/Edmonton", "America/Winnipeg", "America/Halifax"] },
  AU: { market: "AU", cash: "AUD", tz: ["Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Perth", "Australia/Adelaide"] },
  NZ: { market: "AU", cash: "NZD", tz: ["Pacific/Auckland"] },
  IE: { market: "EU", cash: "EUR", tz: ["Europe/Dublin"] },
  DE: { market: "EU", cash: "EUR", tz: ["Europe/Berlin"] },
  FR: { market: "EU", cash: "EUR", tz: ["Europe/Paris"] },
  ES: { market: "EU", cash: "EUR", tz: ["Europe/Madrid"] },
  IT: { market: "EU", cash: "EUR", tz: ["Europe/Rome"] },
  NL: { market: "EU", cash: "EUR", tz: ["Europe/Amsterdam"] },
  JP: { market: "JP", cash: "JPY", tz: ["Asia/Tokyo"] },
  KR: { market: "KR", cash: "KRW", tz: ["Asia/Seoul"] },
  HK: { market: "CN", cash: "HKD", tz: ["Asia/Hong_Kong"] },
  SG: { market: "SG", cash: "SGD", tz: ["Asia/Singapore"] },
  PH: { market: "", cash: "PHP", tz: ["Asia/Manila"] },
  ID: { market: "", cash: "IDR", tz: ["Asia/Jakarta"] },
  PK: { market: "", cash: "PKR", tz: ["Asia/Karachi"] },
  AE: { market: "", cash: "AED", tz: ["Asia/Dubai"] },
  NG: { market: "", cash: "NGN", tz: ["Africa/Lagos"] },
  ZA: { market: "", cash: "ZAR", tz: ["Africa/Johannesburg"] },
  BR: { market: "BR", cash: "BRL", tz: ["America/Sao_Paulo"] },
  MX: { market: "", cash: "MXN", tz: ["America/Mexico_City"] },
};

/* Ports dev servers usually hide on. */
const NT_COMMON_PORTS = [3000, 3001, 3002, 3003, 3333, 4000, 4173, 4200, 4321, 5000, 5001, 5173, 5174, 5175, 5500, 6006, 7000, 7860, 8000, 8001, 8080, 8081, 8787, 8888, 9000, 9090];

/* Cities for the world clocks. Typed by hand, so yours might be missing. Not personal. */
const NT_CITIES = Object.entries({
  "Asia/Kolkata": "Mumbai|Delhi|Bengaluru|Chennai|Kolkata|Hyderabad|Pune", "Europe/London": "London|Manchester|Edinburgh", "America/New_York": "New York|Boston|Washington|Miami|Atlanta", "America/Los_Angeles": "Los Angeles|San Francisco|Seattle|San Diego|Las Vegas",
  "America/Chicago": "Chicago|Austin|Dallas|Houston", "America/Denver": "Denver|Salt Lake City", "America/Phoenix": "Phoenix", "America/Toronto": "Toronto|Montreal|Ottawa", "America/Vancouver": "Vancouver", "America/Mexico_City": "Mexico City", "America/Sao_Paulo": "S\u00e3o Paulo|Rio de Janeiro",
  "America/Argentina/Buenos_Aires": "Buenos Aires", "America/Bogota": "Bogot\u00e1", "America/Lima": "Lima", "America/Santiago": "Santiago", "Pacific/Honolulu": "Honolulu", "America/Anchorage": "Anchorage",
  "Europe/Paris": "Paris|Lyon", "Europe/Berlin": "Berlin|Munich|Hamburg|Frankfurt", "Europe/Madrid": "Madrid|Barcelona", "Europe/Rome": "Rome|Milan", "Europe/Amsterdam": "Amsterdam", "Europe/Brussels": "Brussels", "Europe/Zurich": "Zurich|Geneva", "Europe/Vienna": "Vienna", "Europe/Dublin": "Dublin", "Europe/Lisbon": "Lisbon",
  "Europe/Stockholm": "Stockholm", "Europe/Oslo": "Oslo", "Europe/Copenhagen": "Copenhagen", "Europe/Helsinki": "Helsinki", "Europe/Warsaw": "Warsaw", "Europe/Prague": "Prague", "Europe/Budapest": "Budapest", "Europe/Athens": "Athens", "Europe/Bucharest": "Bucharest", "Europe/Kyiv": "Kyiv", "Europe/Moscow": "Moscow", "Europe/Istanbul": "Istanbul",
  "Asia/Dubai": "Dubai|Abu Dhabi", "Asia/Riyadh": "Riyadh", "Asia/Qatar": "Doha", "Asia/Jerusalem": "Tel Aviv|Jerusalem", "Asia/Tehran": "Tehran", "Asia/Karachi": "Karachi|Lahore", "Asia/Dhaka": "Dhaka", "Asia/Colombo": "Colombo", "Asia/Kathmandu": "Kathmandu",
  "Asia/Bangkok": "Bangkok", "Asia/Ho_Chi_Minh": "Ho Chi Minh City|Hanoi", "Asia/Jakarta": "Jakarta", "Asia/Kuala_Lumpur": "Kuala Lumpur", "Asia/Singapore": "Singapore", "Asia/Manila": "Manila", "Asia/Hong_Kong": "Hong Kong", "Asia/Shanghai": "Shanghai|Beijing|Shenzhen", "Asia/Taipei": "Taipei", "Asia/Seoul": "Seoul", "Asia/Tokyo": "Tokyo|Osaka|Kyoto",
  "Australia/Sydney": "Sydney|Canberra", "Australia/Melbourne": "Melbourne", "Australia/Brisbane": "Brisbane", "Australia/Perth": "Perth", "Australia/Adelaide": "Adelaide", "Pacific/Auckland": "Auckland|Wellington",
  "Africa/Cairo": "Cairo", "Africa/Lagos": "Lagos", "Africa/Nairobi": "Nairobi", "Africa/Johannesburg": "Johannesburg|Cape Town", "Africa/Accra": "Accra", "Africa/Casablanca": "Casablanca", "Africa/Addis_Ababa": "Addis Ababa",
}).flatMap(([tz, names]) => names.split("|").map((name) => ({ name, tz })));

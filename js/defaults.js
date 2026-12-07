/* Foyer — default settings and constants.
   User changes live in localStorage ("nt.settings") and are merged over these.
   Every module reads settings through NT.get(path); never edit this at runtime. */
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

/* "Ask AI" in the search bar: opens the assistant with the question filled in, signed in with
   the user's own account there. Foyer never sees a reply and holds no keys. */
const NT_AI = {
  claude:     { name: "Claude",     url: "https://claude.ai/new?q=%s" },
  chatgpt:    { name: "ChatGPT",    url: "https://chatgpt.com/?q=%s" },
  perplexity: { name: "Perplexity", url: "https://www.perplexity.ai/search?q=%s" },
  grok:       { name: "Grok",       url: "https://grok.com/?q=%s" },
  copilot:    { name: "Copilot",    url: "https://copilot.microsoft.com/?q=%s" },
};

const NT_DEFAULTS = {
  version: 2,

  profile: { name: "", loadout: "", country: "", custom: null },   // loadout: key of NT_LOADOUTS or "custom"; country: key of NT_COUNTRIES ("" = guess); custom: { section: on } as you last set it

  appearance: {
    theme: "system",      // system | light | dark | ultra | a key of NT_THEMES
    accent: "",           // "" = the theme's own, or #rrggbb
    hour12: false,
    seconds: true,
    motion: "full",       // full | reduced
  },

  /* Which blocks are shown. Keys match data-section in newtab.html.
     A fresh install starts small; the tour (tour.js) and loadouts turn the rest on. */
  sections: {
    brief: true, weather: true, pins: true, bookmarks: true, news: true,
    projects: false, github: false, localhost: false, services: false,
    focus: false, pinterest: false, stocks: false,
  },

  /* What the home screen shows, piece by piece. */
  layout: {
    greeting: true,       // "Good morning, …"
    date: true,           // date + week in the top bar
    meters: { day: true, week: true, year: true },
    brief: {              // which lines the brief may write
      outside: true, headline: true, focus: true, markets: true, pinterest: true,
      sites: true, github: true, systems: true,
    },
  },

  /* Focus timer + site blocker (focus.js / background.js). */
  focus: {
    work: 25,             // minutes
    rest: 5,
    block: false,         // block the sites below
    blockMode: "focus",   // focus (only while a session runs) | always
    sites: [],            // bare domains, e.g. "youtube.com"
  },

  /* Public Pinterest boards or profiles, read from their RSS feeds (pinterest.js). */
  pinterest: { boards: [] },   // { name, url: "https://www.pinterest.com/user/board/" }

  /* Stock watchlist (watchlist.js). Yahoo Finance symbols, e.g. "AAPL", "^NSEI", "BTC-USD". */
  stocks: { symbols: [], tape: true, names: null },   // tape: scrolling ticker along the bottom edge; names: { symbol: name }, saved when found by search (null slot: kept whole)

  search: {
    engine: "brave",      // key of NT_ENGINES
    custom: "",           // https URL containing %s, used when engine = custom
    suggestions: true,    // ask the engine for suggestions while typing
    history: false,       // also suggest pages from browser history (optional "history" permission, read on this device only)
    focus: true,          // a new tab starts in Foyer's search bar, not the browser's address bar (see focus.js)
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

  /* Your deployed sites, checked for up/down + latency. */
  projects: [],                  // e.g. { name: "Blog", url: "https://example.com" } — add in Settings → Projects

  ports: [3000, 5173, 8080, 4321],

  /* Statuspage.io sites (they expose /api/v2/status.json). Empty: add from NT_SERVICE_PRESETS. */
  services: [],

  /* News. type "rss" = RSS/Atom feed; "hn" | "lobsters" | "devto" = JSON APIs.
     tab: "all" (one merged feed across the enabled categories) or a category id. */
  news: {
    tab: "all",
    local: true,          // a "Local" tab for profile.country (Google News + local feeds)
    localFeeds: null,     // { country code: [feeds] } once you edit a country's Local feeds; else the built-in list
    perCategory: 20,      // items kept per category (the merged view interleaves them)
    categories: [
      { id: "world", label: "World", on: true, feeds: [
        { name: "BBC", url: "https://feeds.bbci.co.uk/news/world/rss.xml", type: "rss" },
        { name: "DW", url: "https://rss.dw.com/xml/rss-en-world", type: "rss" },
        { name: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", type: "rss" },
        { name: "NPR Politics", url: "https://feeds.npr.org/1014/rss.xml", type: "rss" },
      ] },
      { id: "markets", label: "Markets", on: true, feeds: [
        { name: "Mint Markets", url: "https://www.livemint.com/rss/markets", type: "rss", region: "india" },
        { name: "ET Markets", url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", type: "rss", region: "india" },
        { name: "Business Standard", url: "https://www.business-standard.com/rss/markets-106.rss", type: "rss", region: "india" },
        { name: "CNBC Markets", url: "https://www.cnbc.com/id/20910258/device/rss/rss.html", type: "rss", region: "us" },
        { name: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", type: "rss", region: "us" },
        { name: "WSJ Markets", url: "https://feeds.a.dj.com/rss/RSSMarketsMain.xml", type: "rss", region: "us" },
        { name: "CNBC World", url: "https://www.cnbc.com/id/100727362/device/rss/rss.html", type: "rss", region: "global" },
        { name: "FT Markets", url: "https://www.ft.com/markets?format=rss", type: "rss", region: "global" },
        { name: "BBC Business", url: "https://feeds.bbci.co.uk/news/business/rss.xml", type: "rss", region: "global" },
      ] },
      { id: "tech", label: "Tech", on: true, feeds: [
        { name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/index", type: "rss" },
        { name: "The Verge", url: "https://www.theverge.com/rss/index.xml", type: "rss" },
        { name: "TechCrunch", url: "https://techcrunch.com/feed/", type: "rss" },
      ] },
      { id: "security", label: "Security", on: true, feeds: [
        { name: "The Hacker News", url: "https://feeds.feedburner.com/TheHackersNews", type: "rss" },
        { name: "The Record", url: "https://therecord.media/feed", type: "rss" },
        { name: "Krebs", url: "https://krebsonsecurity.com/feed/", type: "rss" },
        { name: "Schneier", url: "https://www.schneier.com/feed/atom/", type: "rss" },
      ] },
      { id: "dev", label: "Dev", on: true, feeds: [
        { name: "Hacker News", url: "https://news.ycombinator.com", type: "hn" },
        { name: "Lobsters", url: "https://lobste.rs", type: "lobsters" },
        { name: "dev.to", url: "https://dev.to", type: "devto" },
      ] },
    ],
  },

  pins: [],

};

/* One-tap status pages (Settings → Developer, and the tour). */
const NT_SERVICE_PRESETS = [
  { name: "GitHub", url: "https://www.githubstatus.com" },
  { name: "Vercel", url: "https://www.vercel-status.com" },
  { name: "Cloudflare", url: "https://www.cloudflarestatus.com" },
  { name: "npm", url: "https://status.npmjs.org" },
];

/* Loadouts: a starting set of panels for a kind of user. Picking one only turns sections on/off;
   everything stays editable afterwards (Settings → Sections). */
const NT_LOADOUTS = {
  simple:    { name: "Simple",    hint: "Clock, weather, news and your sites.", on: ["brief", "weather", "pins", "bookmarks", "news"] },
  student:   { name: "Student",   hint: "Focus timer and a site blocker.",       on: ["brief", "weather", "pins", "bookmarks", "focus"] },
  developer: { name: "Developer", hint: "GitHub, site status, local servers.",   on: ["brief", "weather", "pins", "bookmarks", "news", "projects", "github", "localhost", "services"] },
  designer:  { name: "Designer",  hint: "Pinterest boards as a mood board.",     on: ["brief", "weather", "pins", "bookmarks", "pinterest"] },
  trader:    { name: "Trader",    hint: "A stock watchlist and market news.",    on: ["brief", "weather", "pins", "bookmarks", "news", "stocks"] },
};

/* Popular sites, offered as one-tap tiles in the tour. */
const NT_POPULAR = [
  { label: "YouTube", url: "https://www.youtube.com" },
  { label: "Gmail", url: "https://mail.google.com" },
  { label: "ChatGPT", url: "https://chatgpt.com" },
  { label: "Claude", url: "https://claude.ai" },
  { label: "Reddit", url: "https://www.reddit.com" },
  { label: "X", url: "https://x.com" },
  { label: "WhatsApp", url: "https://web.whatsapp.com" },
  { label: "LinkedIn", url: "https://www.linkedin.com" },
  { label: "Wikipedia", url: "https://www.wikipedia.org" },
  { label: "Amazon", url: "https://www.amazon.com" },
  { label: "Netflix", url: "https://www.netflix.com" },
  { label: "Instagram", url: "https://www.instagram.com" },
  { label: "Notion", url: "https://www.notion.so" },
  { label: "Figma", url: "https://www.figma.com" },
  { label: "Pinterest", url: "https://www.pinterest.com" },
  { label: "GitHub", url: "https://github.com" },
  { label: "Drive", url: "https://drive.google.com" },
  { label: "Calendar", url: "https://calendar.google.com" },
];
const NT_DISTRACTIONS = ["youtube.com", "instagram.com", "reddit.com", "x.com", "facebook.com", "tiktok.com", "netflix.com", "twitch.tv"];
/* Market presets: indices and big names per market, all Yahoo Finance symbols. */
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
const NT_TICKERS = Object.values(NT_MARKETS).flatMap((m) => m.list);   // every known symbol, for names

/* Countries: local news (Google News for that country) and a home market.
   tz: time zones that point to it, for the first guess. feeds: extra local feeds. */
const NT_COUNTRIES = {
  IN: { name: "India", gn: "hl=en-IN&gl=IN&ceid=IN:en", market: "IN", tz: ["Asia/Kolkata", "Asia/Calcutta"], feeds: [
    { name: "The Hindu", url: "https://www.thehindu.com/news/national/feeder/default.rss", type: "rss" },
    { name: "Indian Express", url: "https://indianexpress.com/section/india/feed/", type: "rss" } ] },
  US: { name: "United States", gn: "hl=en-US&gl=US&ceid=US:en", market: "US", tz: ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "America/Detroit", "Pacific/Honolulu"] },
  GB: { name: "United Kingdom", gn: "hl=en-GB&gl=GB&ceid=GB:en", market: "GB", tz: ["Europe/London"] },
  CA: { name: "Canada", gn: "hl=en-CA&gl=CA&ceid=CA:en", market: "CA", tz: ["America/Toronto", "America/Vancouver", "America/Edmonton", "America/Winnipeg", "America/Halifax"] },
  AU: { name: "Australia", gn: "hl=en-AU&gl=AU&ceid=AU:en", market: "AU", tz: ["Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Perth", "Australia/Adelaide"] },
  NZ: { name: "New Zealand", gn: "hl=en-NZ&gl=NZ&ceid=NZ:en", market: "AU", tz: ["Pacific/Auckland"] },
  IE: { name: "Ireland", gn: "hl=en-IE&gl=IE&ceid=IE:en", market: "EU", tz: ["Europe/Dublin"] },
  DE: { name: "Germany", gn: "hl=de&gl=DE&ceid=DE:de", market: "EU", tz: ["Europe/Berlin"] },
  FR: { name: "France", gn: "hl=fr&gl=FR&ceid=FR:fr", market: "EU", tz: ["Europe/Paris"] },
  ES: { name: "Spain", gn: "hl=es&gl=ES&ceid=ES:es", market: "EU", tz: ["Europe/Madrid"] },
  IT: { name: "Italy", gn: "hl=it&gl=IT&ceid=IT:it", market: "EU", tz: ["Europe/Rome"] },
  NL: { name: "Netherlands", gn: "hl=nl&gl=NL&ceid=NL:nl", market: "EU", tz: ["Europe/Amsterdam"] },
  JP: { name: "Japan", gn: "hl=ja&gl=JP&ceid=JP:ja", market: "JP", tz: ["Asia/Tokyo"] },
  KR: { name: "South Korea", gn: "hl=ko&gl=KR&ceid=KR:ko", market: "KR", tz: ["Asia/Seoul"] },
  HK: { name: "Hong Kong", gn: "hl=zh-HK&gl=HK&ceid=HK:zh-Hant", market: "CN", tz: ["Asia/Hong_Kong"] },
  SG: { name: "Singapore", gn: "hl=en-SG&gl=SG&ceid=SG:en", market: "SG", tz: ["Asia/Singapore"] },
  PH: { name: "Philippines", gn: "hl=en-PH&gl=PH&ceid=PH:en", market: "", tz: ["Asia/Manila"] },
  ID: { name: "Indonesia", gn: "hl=id&gl=ID&ceid=ID:id", market: "", tz: ["Asia/Jakarta"] },
  PK: { name: "Pakistan", gn: "hl=en-PK&gl=PK&ceid=PK:en", market: "", tz: ["Asia/Karachi"] },
  AE: { name: "United Arab Emirates", gn: "hl=ar&gl=AE&ceid=AE:ar", market: "", tz: ["Asia/Dubai"] },
  NG: { name: "Nigeria", gn: "hl=en-NG&gl=NG&ceid=NG:en", market: "", tz: ["Africa/Lagos"] },
  ZA: { name: "South Africa", gn: "hl=en-ZA&gl=ZA&ceid=ZA:en", market: "", tz: ["Africa/Johannesburg"] },
  BR: { name: "Brazil", gn: "hl=pt-BR&gl=BR&ceid=BR:pt-419", market: "BR", tz: ["America/Sao_Paulo"] },
  MX: { name: "Mexico", gn: "hl=es-419&gl=MX&ceid=MX:es-419", market: "", tz: ["America/Mexico_City"] },
};

/* Accent swatches (Settings → General). */
const NT_ACCENTS = ["#059669", "#2563eb", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#ca8a04", "#0891b2"];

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

const NT_DEFAULTS = {
  version: 1,

  profile: { name: "" },

  appearance: {
    theme: "system",      // system | light | dark | ultra
    hour12: false,
    seconds: true,
    motion: "full",       // full | reduced
  },

  /* Which blocks are shown. Keys match data-section in newtab.html. */
  sections: {
    brief: true, weather: true, pins: true, bookmarks: true, news: true,
    projects: true, github: true, localhost: true, services: true,
  },

  search: {
    engine: "brave",      // key of NT_ENGINES
    custom: "",           // https URL containing %s, used when engine = custom
    suggestions: true,    // ask the engine for suggestions while typing
    focus: true,          // a new tab starts in Foyer's search bar, not the browser's address bar (see focus.js)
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

  /* Statuspage.io sites (they expose /api/v2/status.json). */
  services: [
    { name: "GitHub", url: "https://www.githubstatus.com" },
    { name: "Vercel", url: "https://www.vercel-status.com" },
    { name: "Cloudflare", url: "https://www.cloudflarestatus.com" },
  ],

  /* News. type "rss" = RSS/Atom feed; "hn" | "lobsters" | "devto" = JSON APIs.
     tab: "all" (one merged feed across the enabled categories) or a category id. */
  news: {
    tab: "all",
    perCategory: 20,      // items kept per category (the merged view interleaves them)
    categories: [
      { id: "world", label: "World", on: true, feeds: [
        { name: "BBC", url: "https://feeds.bbci.co.uk/news/world/rss.xml", type: "rss" },
        { name: "DW", url: "https://rss.dw.com/xml/rss-en-world", type: "rss" },
        { name: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", type: "rss" },
        { name: "NPR Politics", url: "https://feeds.npr.org/1014/rss.xml", type: "rss" },
      ] },
      { id: "india", label: "India", on: true, feeds: [
        { name: "The Hindu", url: "https://www.thehindu.com/news/national/feeder/default.rss", type: "rss" },
        { name: "Indian Express", url: "https://indianexpress.com/section/india/feed/", type: "rss" },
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

  pins: [
    { label: "GitHub", url: "https://github.com" },
    { label: "Stack Overflow", url: "https://stackoverflow.com" },
    { label: "MDN", url: "https://developer.mozilla.org" },
    { label: "npm", url: "https://www.npmjs.com" },
    { label: "Hacker News", url: "https://news.ycombinator.com" },
    { label: "Can I use", url: "https://caniuse.com" },
  ],

};

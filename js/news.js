/* Foyer — news, inside the news sheet (#news). RSS/Atom feeds plus Hacker News, Lobsters and dev.to.
   Default view "All": one interleaved feed across every enabled category; chips filter to one.
   The Markets category is not shown here: its news lives in the Markets sheet (NT.marketNews),
   under the watchlist, and loads only while the Markets panel is on.
   Feeds are untrusted: XML/HTML is parsed with DOMParser (inert, never executed) and
   rendered with textContent only. Every href goes through NT.safeUrl (via cleanUrl / NT.link).
   Most feeds send no CORS headers, so they only load while the browser grants Foyer its host
   permissions; a failed fetch is checked against chrome.permissions so the reason is visible. */
(() => {
  "use strict";
  const { $, el } = NT;

  const TTL = 15 * 60e3;               // per-feed cache
  const RETRY_MS = 2 * 60e3;           // a failed feed is tried again after this
  const FRESH_MS = 4 * 864e5;          // older items only fill in when there aren't enough newer ones
  const STALE_LEAD = 24 * 36e5;        // a category whose top story is older than this doesn't lead
  const SETTLE_MS = 1500;              // wait this long for slow feeds before showing a partial merge
  const PER_FEED = 30;                 // items kept per feed
  const MAX_FEEDS = 12;                // per category
  const ALL = "all";                   // the merged view (also the value stored in news.tab)
  /* sub-filter for categories whose feeds carry a region (Markets: India · US · Global) */
  const REGIONS = { india: "India", us: "US", global: "Global" };
  let sub = (() => { const v = NT.store.get("news.sub"); return Object.prototype.hasOwnProperty.call(REGIONS, v) ? v : ALL; })();
  let subRow = null;
  const ALL_CAP = 40;                  // items in the merged view
  const SHOW = 16;                     // items shown before "More", when they fit the sheet
  const SHOW_MIN = 6;
  const BLOCKED = "blocked (no site access)";
  const ACCEPT_XML = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5"; // CORS-safelisted: no preflight
  const TYPES = new Set(["rss", "hn", "lobsters", "devto"]);
  const ATOM_NS = "http://www.w3.org/2005/Atom";
  const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
  const MEDIA_NS = "http://search.yahoo.com/mrss/";
  const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
  const HN_API = "https://hacker-news.firebaseio.com/v0/";
  const LOBSTERS_API = "https://lobste.rs/hottest.json";
  const DEVTO_API = "https://dev.to/api/articles?top=1&per_page=15";

  /* ───────── text ───────── */
  const parser = new DOMParser();
  /* The page enforces Trusted Types (CSP: require-trusted-types-for 'script'; trusted-types foyer-inert).
     DOMParser.parseFromString is a TrustedHTML sink for EVERY type (text/html and application/xml alike),
     so all parsing goes through this one pass-through policy, created exactly once here.
     It is safe only because DOMParser documents are inert (no scripts run, nothing loads) and we read
     them back with textContent. Use it for nothing else. */
  let inert = null;
  try {
    if (window.trustedTypes && trustedTypes.createPolicy) inert = trustedTypes.createPolicy("foyer-inert", { createHTML: (s) => s });
  } catch (e) { console.error("news: Trusted Types policy 'foyer-inert' unavailable", e); }
  const parse = (s, type) => parser.parseFromString(inert ? inert.createHTML(s) : s, type);
  NT.parseXML = (s) => parse(s, "application/xml"); // shared with pinterest.js (same inert rules)
  const EMOJI = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?))*[\u{1F3FB}-\u{1F3FF}\uFE0F\u20E3]*/gu;
  // control, zero-width and bidi-override characters (no direction spoofing in titles)
  const CTRL = /[\u0000-\u001f\u007f-\u009f\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060-\u2069\uFEFF]/g;
  const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/i;

  /* HTML string -> visible text. DOMParser documents are inert: no scripts, no loads. */
  function htmlText(s) {
    const doc = parse(s, "text/html");
    doc.querySelectorAll("script,style,noscript,template,iframe,object,svg,math").forEach((n) => n.remove());
    doc.querySelectorAll("br,p,div,li,h1,h2,h3,h4,h5,h6,blockquote,tr,figcaption").forEach((n) => n.after(" "));
    return (doc.documentElement && doc.documentElement.textContent) || "";
  }
  function clip(s, n) {
    if (s.length <= n) return s;
    let cut = s.slice(0, n - 1);
    const sp = cut.lastIndexOf(" ");
    if (sp > n * 0.6) cut = cut.slice(0, sp);
    if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
    return cut.replace(/[\s,.;:–—-]+$/, "") + "…";
  }
  /* Untrusted text (maybe HTML, maybe entity-encoded twice) -> clean single-line plain text. */
  function plain(s, max) {
    if (s == null) return "";
    s = String(s).slice(0, 20000);
    if (/[<&]/.test(s)) {
      s = htmlText(s);
      if (ENTITY.test(s)) s = htmlText(s.replace(/</g, "&lt;")); // double-encoded feeds; keep literal "<"
    }
    s = s.replace(EMOJI, "").replace(CTRL, " ").replace(/\s+/g, " ").trim();
    return max ? clip(s, max) : s;
  }
  function summarize(raw, title) {
    let s = plain(raw);
    s = s.replace(/\s*The post\s.{1,300}?\sappeared first on\s.{1,120}$/i, "")
      .replace(/\s*(?:\[(?:…|\.\.\.)\]|Continue reading\b.*|Read more\b.*)$/i, "").trim();
    if (!s || s.toLowerCase() === title.toLowerCase()) return "";
    return clip(s, 200);
  }
  const num = (v) => (v != null && Number.isFinite(+v) && +v >= 0 ? Math.round(+v) : null);

  /* ───────── dates ───────── */
  const TZ = { UT: "+0000", UTC: "+0000", GMT: "+0000", IST: "+0530", BST: "+0100", CET: "+0100", CEST: "+0200", EET: "+0200", EEST: "+0300", MSK: "+0300", JST: "+0900", KST: "+0900", SGT: "+0800", HKT: "+0800", AEST: "+1000", AEDT: "+1100" };
  function parseDate(s) {
    s = String(s || "").trim().slice(0, 64);
    if (!s) return 0;
    let t = Date.parse(s);
    if (Number.isNaN(t)) {
      const m = s.match(/^(.*\d)\s*([A-Z]{2,5})$/);
      if (m && TZ[m[2]]) t = Date.parse(`${m[1]} ${TZ[m[2]]}`);
    }
    return Number.isFinite(t) && t > 0 ? t : 0;
  }

  /* ───────── urls ───────── */
  const TRACK = /^(?:utm_[a-z_]+|maca|traffic_source|ocid|cmpid|at_[a-z_]+|mc_cid|mc_eid|fbclid|gclid)$/i;
  /* Resolve (against base), vet (http/https only), and drop tracking params. Returns href or null. */
  function cleanUrl(u, base) {
    if (typeof u !== "string" || !u.trim() || u.length > 2048) return null;
    let url;
    try { url = base ? new URL(u.trim(), base) : new URL(u.trim()); } catch { return null; }
    if (!NT.safeUrl(url.href)) return null;
    const drop = [...url.searchParams.keys()].filter((k) => TRACK.test(k));
    if (drop.length) drop.forEach((k) => url.searchParams.delete(k));
    return NT.safeUrl(url.href);
  }
  const originOf = (u) => { try { return new URL(u).origin + "/"; } catch { return null; } };

  /* ───────── XML feeds (RSS 2.0, RSS 1.0/RDF, Atom) ───────── */
  const itemCount = (doc) => doc.getElementsByTagNameNS("*", "item").length + doc.getElementsByTagNameNS("*", "entry").length;
  const broken = (doc) => doc.getElementsByTagName("parsererror").length > 0;
  function parseXML(text) {
    text = String(text).replace(/^\uFEFF/, "").trimStart();
    // refuse internal DTD subsets (entity declarations, "billion laughs"); plain <!DOCTYPE rss ...> is fine.
    // Scan the raw text, nothing stripped: removing comments/PIs first can be fooled by "<?" inside a quoted DOCTYPE id.
    if (!/<[A-Za-z_]/.test(text)) throw new Error("unreadable feed");
    if (/<!DOCTYPE[^>]*\[|<!ENTITY/i.test(text)) throw new Error("feed declares entities");
    let doc = parse(text, "application/xml");
    if (broken(doc)) {
      // the usual culprit: bare "&" or HTML-only entities (&nbsp;) in XML
      const fixed = parse(text.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/g, "&amp;"), "application/xml");
      if (!broken(fixed) || itemCount(fixed) >= itemCount(doc)) doc = fixed;
      if (broken(doc) && !itemCount(doc)) throw new Error("unreadable feed");
    }
    return doc;
  }
  /* first child element with one of `names` (in priority order), skipping media:* */
  function kid(node, names) {
    for (const name of names) {
      for (const c of node.children) if (c.localName === name && c.namespaceURI !== MEDIA_NS) return c;
    }
    return null;
  }
  const txt = (n) => (n ? n.textContent || "" : "").trim();
  function rssLink(n, base) {
    const orig = kid(n, ["origLink"]); // feedburner
    const o = orig && cleanUrl(txt(orig), base);
    if (o) return o;
    for (const c of n.children) {
      if (c.localName !== "link") continue;
      const rel = c.getAttribute("rel");
      const href = c.namespaceURI === ATOM_NS ? (!rel || rel === "alternate" ? c.getAttribute("href") : "") : txt(c) || c.getAttribute("href");
      const u = href && cleanUrl(href, base);
      if (u) return u;
    }
    const g = kid(n, ["guid"]);
    if (g && g.getAttribute("isPermaLink") !== "false") { const u = cleanUrl(txt(g)); if (u) return u; }
    const about = n.getAttributeNS(RDF_NS, "about");
    return about ? cleanUrl(about) : null;
  }
  function atomLink(n, base) {
    const links = [...n.children].filter((c) => c.localName === "link" && c.namespaceURI !== MEDIA_NS);
    const alt = (l) => (l.getAttribute("rel") || "alternate") === "alternate";
    const pick = links.find((l) => alt(l) && /html/i.test(l.getAttribute("type") || "text/html")) || links.find(alt);
    const href = pick && pick.getAttribute("href");
    if (href) return cleanUrl(href, base);
    const id = txt(kid(n, ["id"]));
    return /^https?:\/\//i.test(id) ? cleanUrl(id) : null;
  }
  function parseFeed(doc, feed) {
    const root = doc.documentElement;
    if (!root) throw new Error("empty feed");
    const atom = root.localName === "feed";
    let base = feed.url;
    if (atom) {
      const l = [...root.children].find((c) => c.localName === "link" && (c.getAttribute("rel") || "alternate") === "alternate");
      base = (l && cleanUrl(l.getAttribute("href"), feed.url)) || base;
    }
    const nodes = [...doc.getElementsByTagNameNS("*", atom ? "entry" : "item")].slice(0, PER_FEED * 2);
    const out = [];
    for (const n of nodes) {
      const title = plain(txt(kid(n, ["title"])), 300);
      const url = atom ? atomLink(n, base) : rssLink(n, base);
      if (!title || !url) continue;
      const t = parseDate(txt(kid(n, atom ? ["published", "updated", "issued", "modified"] : ["pubDate", "date", "published", "updated", "issued"])));
      const sumNode = kid(n, atom ? ["summary", "content"] : ["description", "summary", "encoded", "content"]);
      out.push({ title, url, source: feed.name, t, summary: summarize(txt(sumNode), title) });
      if (out.length >= PER_FEED) break;
    }
    return out;
  }
  async function loadRSS(feed) {
    const text = await NT.fetchText(feed.url, { timeout: 9000, maxBytes: 3_000_000, accept: ACCEPT_XML });
    const items = parseFeed(parseXML(text), feed);
    if (!items.length) throw new Error("no items");
    return items;
  }

  /* ───────── JSON sources ───────── */
  async function loadHN(feed) {
    const ids = await NT.fetchJSON(HN_API + "topstories.json", { timeout: 8000, maxBytes: 200_000 });
    if (!Array.isArray(ids)) throw new Error("bad response");
    const raw = await Promise.all(ids.filter(Number.isSafeInteger).slice(0, 15).map((id) =>
      NT.fetchJSON(`${HN_API}item/${id}.json`, { timeout: 7000, maxBytes: 200_000 }).catch(() => null)));
    const out = [];
    for (const x of raw) {
      if (!x || x.dead || x.deleted || x.type !== "story" || !Number.isSafeInteger(x.id)) continue;
      const cUrl = `https://news.ycombinator.com/item?id=${x.id}`;
      const url = x.url ? cleanUrl(x.url) : cUrl;
      const title = plain(x.title, 300);
      if (!title || !url) continue;
      out.push({
        title, url, source: feed.name, t: (num(x.time) || 0) * 1000,
        summary: x.text ? summarize(x.text, title) : "",
        points: num(x.score), comments: num(x.descendants) ?? 0, cUrl,
      });
    }
    if (!out.length) throw new Error("no stories");
    return out;
  }
  async function loadLobsters(feed) {
    const list = await NT.fetchJSON(LOBSTERS_API, { timeout: 8000, maxBytes: 1_500_000 });
    if (!Array.isArray(list)) throw new Error("bad response");
    const out = list.slice(0, 15).map((x) => {
      if (!x) return null;
      const cUrl = cleanUrl(x.comments_url) || cleanUrl(x.short_id_url);
      const url = cleanUrl(x.url) || cUrl;
      const title = plain(x.title, 300);
      if (!title || !url) return null;
      return {
        title, url, source: feed.name, t: parseDate(x.created_at),
        summary: summarize(x.description_plain || x.description || "", title),
        points: num(x.score), comments: num(x.comment_count) ?? 0, cUrl,
      };
    }).filter(Boolean);
    if (!out.length) throw new Error("no stories");
    return out;
  }
  async function loadDevto(feed) {
    const list = await NT.fetchJSON(DEVTO_API, { timeout: 8000, maxBytes: 1_500_000 });
    if (!Array.isArray(list)) throw new Error("bad response");
    const out = list.slice(0, 15).map((x) => {
      if (!x) return null;
      const url = cleanUrl(x.url);
      const title = plain(x.title, 300);
      if (!title || !url) return null;
      const c = new URL(url); c.hash = "comments";
      return {
        title, url, source: feed.name, t: parseDate(x.published_at),
        summary: summarize(x.description || "", title),
        points: num(x.public_reactions_count ?? x.positive_reactions_count), unit: "reactions",
        comments: num(x.comments_count) ?? 0, cUrl: c.href,
      };
    }).filter(Boolean);
    if (!out.length) throw new Error("no articles");
    return out;
  }
  const LOADERS = { rss: loadRSS, hn: loadHN, lobsters: loadLobsters, devto: loadDevto };
  /* the URL actually fetched (for permission checks) */
  const endpoint = (f) => ({ hn: HN_API + "topstories.json", lobsters: LOBSTERS_API, devto: DEVTO_API })[f.type] || f.url;

  /* ───────── why a feed failed (shown in the sources list) ───────── */
  async function hasAccess(u) {
    if (!NT.isExt || !chrome.permissions || !chrome.permissions.contains) return null;
    const o = NT.originPattern(u);
    if (!o) return null;
    try { return await chrome.permissions.contains({ origins: [o] }); } catch { return null; }
  }
  async function why(e, f) {
    if (!e) return "error";
    const m = String(e.message || e);
    if (e.name === "TimeoutError" || e.name === "AbortError") return "timeout";
    if (/TrustedHTML|trusted.?type/i.test(m)) return "parser blocked (Trusted Types)";
    // fetch() from an extension page rejects with a bare TypeError ("Failed to fetch") on CORS,
    // DNS or connection failure. Without host access, CORS is by far the likeliest.
    if (e.name === "TypeError" && /fetch|network|load failed/i.test(m)) {
      if (navigator.onLine === false) return "offline";
      if ((await hasAccess(endpoint(f))) === false) return BLOCKED;
      return "network error";
    }
    const code = m.match(/^(\d{3})\b/);
    if (code) return "HTTP " + code[1];
    if (/^blocked redirect/.test(m)) return "redirect blocked";
    if (/too large/.test(m)) return "too large";
    if (/^blocked url/.test(m)) return "invalid address";
    if (e.name === "SyntaxError" || /^bad response/.test(m)) return "bad response";
    if (/unreadable|empty feed|declares entities/.test(m)) return "not a feed";
    if (/^no (?:items|stories|articles)/.test(m)) return "empty feed";
    return m.slice(0, 60);
  }
  /* cached values come from our own storage, but check the shape anyway */
  const okItem = (x) => x && typeof x.title === "string" && x.title && typeof x.url === "string" && NT.safeUrl(x.url);

  /* ───────── settings ───────── */
  const fkey = (f) => `news.${f.type}.${f.url}`;
  const sigOf = (cat) => cat.feeds.map(fkey).join("|");
  const perCat = () => Math.min(40, Math.max(3, Math.round(+NT.get("news.perCategory") || 20)));
  /* "Local": the user's country (Settings → General), first in the list. Built here, not saved. */
  function localCat() {
    const code = NT.get("profile.country");
    const C = typeof NT_COUNTRIES === "object" && code && Object.prototype.hasOwnProperty.call(NT_COUNTRIES, code) ? NT_COUNTRIES[code] : null;
    if (!C || NT.get("news.local") === false) return null;
    const mine = NT.get("news.localFeeds");
    const saved = mine && typeof mine === "object" && Array.isArray(mine[code]) ? mine[code] : null;
    return { id: "local", label: C.name, on: true, feeds: saved || [{ name: "Google News", url: "https://news.google.com/rss?" + C.gn, type: "rss" }, ...(C.feeds || [])] };
  }
  /* every enabled category, Markets included (see readCats / marketCat) */
  function readAllCats() {
    const raw = NT.get("news.categories");
    const seen = new Set();
    const local = localCat();
    // a saved category for the same country (the old built-in "India") gives way to Local
    const same = (c) => local && c && (String(c.id).toLowerCase() === local.label.toLowerCase() || String(c.label).toLowerCase() === local.label.toLowerCase());
    return [...(local ? [local] : []), ...(Array.isArray(raw) ? raw : []).filter((c) => !same(c))].filter((c) => c && typeof c === "object" && c.on !== false).map((c, i) => {
      let key = "c:" + ((typeof c.id === "string" && c.id.slice(0, 40)) || i);
      while (seen.has(key)) key += "~";
      seen.add(key);
      const feeds = (Array.isArray(c.feeds) ? c.feeds : [])
        .filter((f) => f && f.on !== false && TYPES.has(f.type || "rss") && NT.safeUrl(f.url))
        .slice(0, MAX_FEEDS)
        .map((f) => ({ name: plain(f.name, 40) || NT.hostOf(f.url), url: NT.safeUrl(f.url), type: f.type || "rss", region: REGIONS[f.region] ? f.region : null }));
      return { key, id: typeof c.id === "string" ? c.id : null, label: plain(c.label, 24) || String(c.id || "News"), feeds };
    });
  }
  const isMarkets = (c) => !!c && c.id === "markets";
  /* the News sheet: everything but Markets */
  const readCats = () => readAllCats().filter((c) => !isMarkets(c));
  /* the Markets sheet's news, only while the Markets panel is on */
  const marketCat = () => (NT.get("sections.stocks") ? readAllCats().find(isMarkets) || null : null);
  /* One-time upgrade of saved settings: Science left the defaults, and "All" is the new default view.
     A Science category is dropped only if it still holds nothing but the stock feeds. */
  const OLD_SCIENCE = ["https://www.quantamagazine.org/feed/", "https://www.sciencedaily.com/rss/top/science.xml", "https://www.sciencenews.org/feed"];
  function migrate() {
    if (NT.store.get("news.rev") >= 2) return;
    NT.store.set("news.rev", 2);
    if (!NT.store.get("settings")) return; // nothing saved: the defaults are already current
    const list = NT.get("news.categories");
    if (Array.isArray(list)) {
      const i = list.findIndex((c) => c && c.id === "science");
      const sc = list[i];
      if (sc && Array.isArray(sc.feeds) && sc.feeds.every((f) => f && OLD_SCIENCE.includes(f.url))) {
        list.splice(i, 1);
        NT.set("news.categories", list);
      }
    }
    if (NT.get("news.tab") === "world") NT.set("news.tab", ALL);
  }
  /* rev 3: Markets joined the defaults — add it to saved settings once (after India if present). */
  const OLD_MARKETS = ["https://www.cnbc.com/id/20910258/device/rss/rss.html", "https://feeds.content.dowjones.io/public/rss/mw_topstories", "https://www.livemint.com/rss/markets", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"];
  function migrateRegions() {
    if (NT.store.get("news.rev") >= 4) return;
    NT.store.set("news.rev", 4);
    if (!NT.store.get("settings")) return;
    const list = NT.get("news.categories");
    if (!Array.isArray(list)) return;
    const m = list.find((c) => c && c.id === "markets");
    const def = (NT.defaults().news.categories || []).find((c) => c.id === "markets");
    if (!m || !def || !Array.isArray(m.feeds) || !m.feeds.every((f) => f && OLD_MARKETS.includes(f.url))) return;
    m.feeds = def.feeds;
    NT.set("news.categories", list);
  }
  function migrateMarkets() {
    if (NT.store.get("news.rev") >= 3) return;
    NT.store.set("news.rev", 3);
    if (!NT.store.get("settings")) return;
    const list = NT.get("news.categories");
    if (!Array.isArray(list) || list.some((c) => c && c.id === "markets")) return;
    const def = (NT.defaults().news.categories || []).find((c) => c.id === "markets");
    if (!def) return;
    const at = list.findIndex((c) => c && c.id === "india");
    list.splice(at >= 0 ? at + 1 : list.length, 0, def);
    NT.set("news.categories", list);
  }

  /* ───────── feed state + loading ───────── */
  const F = new Map(); // fkey -> { items, fail, at, busy, settled, done }
  let ver = 0, loadStarted = 0;
  const fs = (k) => {
    let s = F.get(k);
    if (!s) F.set(k, (s = { items: null, fail: "", at: 0, busy: null, settled: false, done: 0 }));
    return s;
  };
  const peek = (f) => F.get(fkey(f)) || {};
  function bump() {
    ver++;
    renderSoon();
    reportSoon();
    mRenderSoon();
  }
  function loadFeed(f, force) {
    const k = fkey(f), s = fs(k);
    if (s.busy) return s.busy;
    if (!force && s.done && Date.now() - s.done < (s.fail ? RETRY_MS : TTL)) return Promise.resolve();
    const prev = NT.force;
    if (force) NT.force = true; // NT.cached reads it synchronously, before its first await
    let p;
    try {
      p = NT.cached(k, TTL, async () => {
        try {
          const v = await LOADERS[f.type](f);
          s.fail = "";
          return v;
        } catch (e) {
          s.fail = await why(e, f);
          throw e;
        }
      }, (v, fromCache) => {
        if (Array.isArray(v)) {
          s.items = v.filter(okItem).slice(0, PER_FEED);
          const c = fromCache ? NT.store.get("c." + k) : null;
          s.at = fromCache ? (c && c.t) || s.at : Date.now();
        }
        bump();
      });
    } finally { NT.force = prev; }
    s.busy = p.catch(() => {}).then(() => {
      s.busy = null;
      s.settled = true;
      s.done = Date.now();
      bump();
    });
    return s.busy;
  }
  /* every enabled feed once, even if it sits in two categories */
  function allFeeds() {
    const seen = new Set(), out = [];
    for (const c of [...cats, ...(mcat ? [mcat] : [])]) for (const f of c.feeds) { const k = fkey(f); if (!seen.has(k)) { seen.add(k); out.push(f); } }
    return out;
  }
  /* the News sheet's own feeds (for the brief's headline) */
  function viewAllFeeds() {
    const seen = new Set(), out = [];
    for (const c of cats) for (const f of c.feeds) { const k = fkey(f); if (!seen.has(k)) { seen.add(k); out.push(f); } }
    return out;
  }
  function loadAll(force) {
    const feeds = allFeeds();
    if (feeds.some((f) => !peek(f).settled && !peek(f).busy)) {
      loadStarted = Date.now();
      setTimeout(() => { renderSoon(); reportSoon(); }, SETTLE_MS + 40); // show partial results if one feed is slow
    }
    return Promise.all(feeds.map((f) => loadFeed(f, force)));
  }
  function retry(feeds) {
    loadStarted = Date.now();
    feeds.forEach((f) => loadFeed(f, true));
    bump();
  }

  /* ───────── merge ───────── */
  const normTitle = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const normUrl = (u) => { try { const x = new URL(u); return x.host.replace(/^www\./, "") + x.pathname.replace(/\/+$/, ""); } catch { return u; } };
  const byTime = (a, b) => b.s - a.s;
  function deduper() {
    const seen = new Set();
    return (x) => {
      const a = normTitle(x.title), b = normUrl(x.url);
      if ((a && seen.has("t:" + a)) || seen.has("u:" + b)) return false;
      seen.add("t:" + a); seen.add("u:" + b);
      return true;
    };
  }
  /* one category: newest first (or by rank for HN/Lobsters/dev.to), no single source taking over */
  const memo = new Map();
  function catList(cat) {
    const cap = perCat(), sig = sigOf(cat);
    const m = memo.get(cat.key);
    if (m && m.ver === ver && m.cap === cap && m.sig === sig) return m.list;
    const now = Date.now();
    const lists = cat.feeds.map((f) => peek(f).items || []).filter((l) => l.length)
      .map((l) => l.map((x) => ({ ...x, s: Math.min(x.t || 0, now), cat: cat.label, ck: cat.key })));
    const ranked = cat.feeds.some((f) => f.type !== "rss");
    const fresh = deduper();
    let out = [];
    if (ranked) {
      const len = Math.max(0, ...lists.map((l) => l.length));
      for (let i = 0; i < len; i++) for (const l of lists) if (l[i] && fresh(l[i])) out.push(l[i]);
    } else {
      out = lists.flat().sort(byTime).filter(fresh);
    }
    const recent = out.filter((x) => !x.t || now - x.t < FRESH_MS);
    if (recent.length >= cap) out = recent;
    if (!ranked && lists.length > 1) {
      const limit = Math.max(3, Math.ceil(cap / lists.length) + 1);
      const n = {}, pick = [], rest = [];
      for (const x of out) ((n[x.source] = (n[x.source] || 0) + 1) <= limit ? pick : rest).push(x);
      out = pick.length >= cap ? pick : pick.concat(rest.slice(0, cap - pick.length)).sort(byTime);
    }
    const list = out.slice(0, cap);
    memo.set(cat.key, { ver, cap, sig, list });
    return list;
  }
  /* each category's top story, in the user's category order (World, India, Tech, Security, Dev by
     default); a category whose top story is more than a day old drops behind the fresh ones */
  function tops() {
    const now = Date.now();
    const old = (o) => (o.x.t && now - o.x.t > STALE_LEAD ? 1 : 0);
    return cats.map((c, i) => ({ c, i, x: catList(c)[0] })).filter((o) => o.x).sort((a, b) => old(a) - old(b) || a.i - b.i);
  }
  /* All: round-robin across categories so each screenful is balanced; the first round follows the
     category order (the lead is the best headline), later rounds are newest first */
  let allMemo = null;
  function allList() {
    if (allMemo && allMemo.ver === ver && allMemo.sig === cats.map(sigOf).join("/")) return allMemo.list;
    const order = tops().map((o) => o.c);
    const lists = order.map(catList);
    const fresh = deduper();
    const out = [];
    const len = Math.max(0, ...lists.map((l) => l.length));
    for (let r = 0; r < len && out.length < ALL_CAP; r++) {
      const round = lists.map((l) => l[r]).filter(Boolean);
      if (r > 0) round.sort(byTime);
      for (const x of round) if (fresh(x)) out.push(x);
    }
    const list = out.slice(0, ALL_CAP);
    allMemo = { ver, sig: cats.map(sigOf).join("/"), list };
    return list;
  }

  /* ───────── report for the brief ───────── */
  let reportTimer = 0, reportSig = "";
  function reportSoon() { clearTimeout(reportTimer); reportTimer = setTimeout(report, 300); }
  function report() {
    const feeds = viewAllFeeds();
    const settled = feeds.filter((f) => peek(f).settled || peek(f).items).length;
    if (settled < feeds.length && Date.now() - loadStarted < SETTLE_MS) return; // don't flash a lesser headline first
    const heads = tops().map(({ c, x }) => ({ category: c.label, title: x.title, url: x.url, source: x.source }));
    const sig = JSON.stringify(heads);
    if (sig === reportSig) return;
    reportSig = sig;
    NT.report("news", { heads });
  }

  /* ───────── DOM ───────── */
  let root, head, titleEl, tablist, ink, rub, meta, srcBox, panel, moreB = null;
  let subInk = null, subRub = null, subSig = "";
  let tabs = [], tabKeys = [];
  let cats = [], mcat = null, active = null, selfSet = false;
  let expanded = false, srcOpen = false;
  let panelSig = "", panelKind = "", panelView = "", leadN = 0, viewLen = 0;
  const reduced = NT.calm;
  const shown = () => !!root && root.getClientRects().length > 0; // the sheet is display:none while closed
  const curCat = () => cats.find((c) => c.key === active) || null;
  const validKey = (k) => (k === ALL && cats.length > 1) || cats.some((c) => c.key === k);
  /* feeds behind the current view, with the category they belong to */
  const regionsOf = (c) => (c ? [...new Set(c.feeds.map((f) => f.region).filter(Boolean))] : []);
  /* the active category narrowed to the chosen region (or as-is) */
  function subCat(c) {
    if (!c || sub === ALL || !c.feeds.some((f) => f.region === sub)) return c;
    return { key: c.key + "/" + sub, id: c.id, label: c.label, feeds: c.feeds.filter((f) => f.region === sub) };
  }
  const viewKey = () => { const c = curCat(), v = subCat(c); return v && v !== c ? v.key : active; };
  function viewFeeds() {
    if (active !== ALL) { const c = subCat(curCat()); return c ? c.feeds.map((f) => ({ f, cat: c })) : []; }
    const seen = new Set(), out = [];
    for (const c of cats) for (const f of c.feeds) { const k = fkey(f); if (!seen.has(k)) { seen.add(k); out.push({ f, cat: c }); } }
    return out;
  }
  const viewItems = () => (active === ALL ? allList() : curCat() ? catList(subCat(curCat())) : []);

  function build() {
    root.replaceChildren();
    head = el("div", "news-head");
    titleEl = el("span", "mono label news-title", "News");
    tablist = el("div", "tabs news-tabs");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Filter news");
    ink = el("span", "tab-ink");
    ink.setAttribute("aria-hidden", "true");
    tablist.append(ink);
    rub = NT.rubber(ink);
    meta = el("button", "mono label news-meta");
    meta.type = "button";
    meta.setAttribute("aria-controls", "news-sources");
    meta.setAttribute("aria-expanded", "false");
    meta.addEventListener("click", () => { srcOpen = !srcOpen; renderSources(); renderMeta(); fit(); });
    head.append(titleEl, tablist, meta);
    subRow = el("div", "news-sub");
    subRow.setAttribute("role", "group");
    subRow.setAttribute("aria-label", "Region");
    subRow.hidden = true;
    subInk = el("span", "chip-ink");
    subInk.setAttribute("aria-hidden", "true");
    subRub = NT.rubber(subInk, subRow);
    srcBox = el("div", "news-sources");
    srcBox.id = "news-sources";
    srcBox.hidden = true;
    panel = el("div", "news-panel still");
    panel.id = "news-panel";
    panel.setAttribute("role", "tabpanel");
    root.append(head, subRow, srcBox, panel);

    tablist.addEventListener("keydown", (e) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      let j = -1;
      if (e.key === "ArrowRight") j = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft") j = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = tabs.length - 1;
      if (j < 0) return;
      e.preventDefault();
      tabs[j].focus();
      select(tabKeys[j], true);
    });
    if (window.ResizeObserver) new ResizeObserver(() => moveInk(true)).observe(tablist);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveInk(true));
  }

  function buildTabs() {
    tablist.replaceChildren(ink);
    const defs = cats.length > 1 ? [{ key: ALL, label: "All" }, ...cats] : [];
    tabKeys = defs.map((d) => d.key);
    tabs = defs.map((d, i) => {
      const b = el("button", "tab", d.label);
      b.type = "button";
      b.id = "news-tab-" + i;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", "news-panel");
      b.addEventListener("click", () => select(d.key, true));
      tablist.append(b);
      return b;
    });
    head.classList.toggle("solo", !tabs.length);
    titleEl.textContent = cats.length === 1 ? cats[0].label : "News";
    syncTabs(true);
  }
  function renderSub() {
    const regs = active === ALL ? [] : regionsOf(curCat());
    subRow.hidden = regs.length < 2;
    if (subRow.hidden) return;
    if (sub !== ALL && !regs.includes(sub)) sub = ALL;
    const keys = [ALL, ...Object.keys(REGIONS).filter((r) => regs.includes(r))];
    const sig = keys.join(",");
    let pick = null;
    subRow.replaceChildren(subInk, ...keys.map((r) => {
      const b = el("button", "news-subchip", r === ALL ? "All" : REGIONS[r]);
      b.type = "button";
      b.setAttribute("aria-pressed", String(r === sub));
      if (r === sub) pick = b;
      b.addEventListener("click", () => {
        if (r === sub) return;
        sub = r;
        NT.store.set("news.sub", r);
        expanded = false;
        renderSub();
        panelSig = "";
        swap(() => renderPanel(true));
      });
      return b;
    }));
    subRub.to(pick, sig !== subSig); // same chips: the pill travels; a new set: it starts in place
    subSig = sig;
  }
  function syncTabs(instant) {
    renderSub();
    tabs.forEach((b, i) => {
      const on = tabKeys[i] === active;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const t = tabs[tabKeys.indexOf(active)];
    if (t) panel.setAttribute("aria-labelledby", t.id); else panel.setAttribute("aria-label", titleEl.textContent);
    if (t) panel.removeAttribute("aria-label"); else panel.removeAttribute("aria-labelledby");
    moveInk(instant);
  }
  function moveInk(instant) {
    const t = tabs[tabKeys.indexOf(active)];
    rub.to(t, instant);
    if (!t || !t.offsetWidth) return; // hidden sheet: measured again when it opens
    const l = t.offsetLeft, r = l + t.offsetWidth, sl = tablist.scrollLeft, w = tablist.clientWidth;
    const behavior = instant || reduced() ? "auto" : "smooth";
    if (l < sl + 8) tablist.scrollTo({ left: Math.max(0, l - 8), behavior });
    else if (r > sl + w - 8) tablist.scrollTo({ left: r - w + 8, behavior });
  }

  function select(key, user) {
    if (key === active || !validKey(key)) return;
    active = key;
    expanded = false;
    syncTabs(false);
    if (user) {
      const c = curCat();
      const v = key === ALL ? ALL : c && c.id;
      if (v) { selfSet = true; try { NT.set("news.tab", v); } finally { selfSet = false; } }
    }
    if (root.scrollTop) root.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
    swap(() => renderPanel(true));
  }

  /* cross-fade the panel, morphing its height between old and new content */
  let swapToken = 0, morphAnim = null;
  function morph(fn) {
    if (reduced() || !panel.animate || !shown()) { fn(); return; }
    const h0 = panel.getBoundingClientRect().height;
    if (morphAnim) morphAnim.cancel();
    fn();
    const h1 = panel.getBoundingClientRect().height;
    if (Math.abs(h1 - h0) < 4) return;
    panel.classList.add("morph");
    morphAnim = panel.animate([{ height: h0 + "px" }, { height: h1 + "px" }], { duration: 420, easing: EASE });
    morphAnim.onfinish = morphAnim.oncancel = () => { panel.classList.remove("morph"); morphAnim = null; };
  }
  function swap(fn) {
    const token = ++swapToken;
    if (reduced() || !shown()) { panel.classList.remove("is-out"); fn(); return; }
    panel.classList.add("is-out");
    setTimeout(() => {
      if (token !== swapToken) return;
      morph(fn);
      void panel.offsetWidth;
      panel.classList.remove("is-out");
    }, 160);
  }

  let renderTimer = 0;
  function renderSoon() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => { if (panel && !panel.classList.contains("is-out")) renderPanel(false); }, 50);
  }

  function renderPanel(enter) {
    renderMeta();
    renderSources();
    if (!cats.length) return show("empty:none", "empty", () => [emptyState("No news categories are on. Turn some on in Settings.")]);
    const feeds = viewFeeds();
    if (!feeds.length) return show("empty:" + viewKey(), "empty", () => [emptyState("No feeds here yet. Add some in Settings.")]);
    const settled = feeds.filter(({ f }) => peek(f).settled || peek(f).items).length;
    const ready = settled >= feeds.length || Date.now() - loadStarted > SETTLE_MS || (panelKind === "content" && panelView === active);
    const items = ready ? viewItems() : [];
    if (!items.length) {
      if (!ready || feeds.some(({ f }) => peek(f).busy)) return show("sk:" + viewKey(), "sk", skeleton);
      return show("fail:" + viewKey() + ":" + feeds.map(({ f }) => peek(f).fail).join(","), "empty", failState);
    }
    const sig = viewKey() + "|" + items.map((x) => `${x.url}@${NT.ago(x.t)}:${x.points ?? ""}/${x.comments ?? ""}`).join("|");
    if (sig === panelSig && !enter) return;
    show(sig, "content", () => content(items), enter || panelKind !== "content");
  }
  let stillTimer = 0;
  function show(sig, kind, make, animate = true) {
    if (sig === panelSig && kind !== "content") return;
    panelSig = sig;
    panelKind = kind;
    panelView = active;
    if (kind === "sk") panel.setAttribute("aria-busy", "true"); else panel.removeAttribute("aria-busy");
    clearTimeout(stillTimer);
    panel.classList.toggle("still", !animate || reduced());
    moreB = null;
    panel.replaceChildren(...make());
    if (kind === "content") fit();
    // once the entrance has played, freeze items so later updates don't replay it
    if (animate) stillTimer = setTimeout(() => panel.classList.add("still"), 1200);
  }

  /* ───────── fit: show as many items as the sheet holds without scrolling ───────── */
  function columns() {
    const g = panel.querySelector(".news-grid");
    return g ? Math.max(1, getComputedStyle(g).gridTemplateColumns.split(" ").filter(Boolean).length) : 1;
  }
  function apply(n) {
    const rows = panel.querySelectorAll(".news-item");
    rows.forEach((r, i) => { r.hidden = !expanded && i + leadN >= n; });
    if (!moreB) return;
    const hiddenN = expanded ? 0 : Math.max(0, rows.length - Math.max(0, n - leadN));
    moreB.hidden = !expanded && hiddenN === 0;
    moreB.firstChild.textContent = expanded ? "Less" : `${hiddenN} more`;
    moreB.setAttribute("aria-expanded", String(expanded));
  }
  function fit() {
    if (panelKind !== "content") return;
    let n = Math.min(SHOW, viewLen);
    apply(n);
    if (expanded || !shown()) return;
    const step = columns();
    while (n - step >= SHOW_MIN && root.scrollHeight > root.clientHeight + 1) { n -= step; apply(n); }
  }

  /* ───────── pieces ───────── */
  function emptyState(text) { const d = el("div", "news-empty", text); d.setAttribute("role", "status"); return d; }
  function failState() {
    const feeds = viewFeeds().map(({ f }) => f);
    const blocked = feeds.filter((f) => peek(f).fail === BLOCKED);
    const box = el("div", "news-empty");
      box.setAttribute("role", "status");
    box.append(el("p", null, blocked.length
      ? "The browser isn't letting Foyer read these news sites."
      : "Couldn't load news. Check your connection, then try again."));
    const row = el("div", "news-actions");
    if (blocked.length) row.append(allowBtn(blocked));
    row.append(retryBtn(feeds.filter((f) => peek(f).fail)), detailsBtn());
    box.append(row);
    return [box];
  }
  function allowBtn(feeds) {
    const b = el("button", "text-btn news-allow", "Allow access");
    b.type = "button";
    b.title = "Let Foyer read these sites: " + [...new Set(feeds.map((f) => NT.hostOf(endpoint(f))))].join(", ");
    b.addEventListener("click", async () => {
      const ok = await NT.ensureOrigins(feeds.map(endpoint)); // asks inside the click, before any other await
      if (ok) retry(feeds);
    });
    return b;
  }
  function retryBtn(feeds) {
    const b = el("button", "text-btn", "Retry");
    b.type = "button";
    b.hidden = !feeds.length;
    b.addEventListener("click", () => retry(feeds));
    return b;
  }
  function detailsBtn() {
    const b = el("button", "text-btn", "Details");
    b.type = "button";
    b.addEventListener("click", () => { srcOpen = true; renderSources(); renderMeta(); fit(); meta.focus(); });
    return b;
  }
  function skeleton() {
    const leads = el("div", "news-leads");
    for (let i = 0; i < 2; i++) {
      const l = el("div", "news-lead is-sk");
      ["sk-a", "sk-b", "sk-c", "sk-d"].forEach((c) => l.append(el("div", "shimmer " + c)));
      leads.append(l);
    }
    const grid = el("div", "news-grid");
    for (let i = 0; i < 8; i++) {
      const r = el("div", "news-item is-sk");
      const b = el("div", "news-body");
      b.append(el("div", "shimmer sk-t w" + (i % 4)), el("div", "shimmer sk-m"));
      r.append(el("span", "news-ico"), b);
      grid.append(r);
    }
    return [leads, grid];
  }
  function timeEl(t) {
    const d = new Date(t);
    if (!t || !Number.isFinite(d.getTime())) return null;
    const n = el("time", null, NT.ago(t));
    n.dateTime = d.toISOString();
    n.title = d.toLocaleString();
    return n;
  }
  function icon(it) {
    const box = el("span", "news-ico", (it.source || "?").charAt(0).toUpperCase());
    box.setAttribute("aria-hidden", "true");
    const site = originOf(it.url);
    const img = site && NT.favicon(site, 32);
    if (img) img.onload = () => { if (img.naturalWidth > 1) box.replaceChildren(img); };
    return box;
  }
  /* "BBC · World · 2h", "Hacker News · 312 pts · 88 comments · 4h" */
  function metaLine(it, cls) {
    const m = el("span", cls);
    const parts = [el("span", "news-name", it.source)];
    if (active === ALL && it.cat) parts.push(el("span", "news-cat", it.cat));
    if (it.points != null) parts.push(`${it.points} ${it.unit || "pts"}`);
    if (it.cUrl && it.comments != null) parts.push(NT.link(it.cUrl, "news-c", `${it.comments} comment${it.comments === 1 ? "" : "s"}`));
    const t = timeEl(it.t);
    if (t) parts.push(t);
    parts.forEach((p, i) => { if (i) m.append(el("span", "news-dot", "·")); m.append(p); });
    return m;
  }
  function lead(it, i) {
    const box = el("article", "news-lead");
    box.style.setProperty("--i", i);
    const src = el("div", "news-src");
    src.append(icon(it), metaLine(it, "news-m"));
    const a = NT.link(it.url, "news-lead-t", it.title);
    box.append(src, a);
    if (it.summary) box.append(el("p", "news-sum", it.summary));
    return box;
  }
  function item(it, i) {
    const r = el("div", "news-item");
    r.style.setProperty("--i", i + 2);
    const body = el("div", "news-body");
    const a = NT.link(it.url, "news-t", it.title);
    if (it.summary) a.title = it.summary;
    body.append(a, metaLine(it, "news-m"));
    r.append(icon(it), body);
    return r;
  }
  function content(items) {
    viewLen = items.length;
    leadN = items.length >= 4 ? 2 : 1;
    const leads = el("div", "news-leads" + (leadN === 1 ? " one" : ""));
    items.slice(0, leadN).forEach((it, i) => leads.append(lead(it, i)));
    const out = [leads];
    if (items.length > leadN) {
      const grid = el("div", "news-grid");
      items.slice(leadN).forEach((it, i) => grid.append(item(it, i)));
      out.push(grid);
      out.push((moreB = moreBtn()));
    }
    return out;
  }
  function moreBtn() {
    const b = el("button", "news-more");
    b.type = "button";
    b.setAttribute("aria-controls", "news-panel");
    b.append(el("span"), NT.svg("0 0 24 24", [["path", { d: "M6 9l6 6 6-6" }]], "news-chev"));
    b.addEventListener("click", () => {
      expanded = !expanded;
      const before = [...panel.querySelectorAll(".news-item[hidden]")];
      morph(() => { if (expanded) apply(Infinity); else fit(); });
      if (expanded && !reduced()) {
        before.forEach((r, j) => r.animate(
          [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
          { duration: 460, delay: Math.min(j, 12) * 25, easing: EASE, fill: "backwards" }));
      }
      if (!expanded) root.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
    });
    return b;
  }

  /* ───────── header meta + sources list ───────── */
  function renderMeta() {
    const feeds = viewFeeds();
    meta.replaceChildren();
    meta.hidden = !feeds.length;
    if (!feeds.length) return;
    const total = feeds.length;
    const failed = feeds.filter(({ f }) => peek(f).fail);
    if (failed.length) meta.append(el("i", "news-warn"));
    meta.append(el("span", null, failed.length ? `${total - failed.length}/${total} sources` : `${total} source${total === 1 ? "" : "s"}`));
    const times = feeds.map(({ f }) => peek(f).at).filter(Boolean);
    let when = "";
    if (times.length) {
      const t = Math.max(...times);
      when = Date.now() - t > 12 * 36e5 ? NT.ago(t) + " ago" : NT.fmtTime(t);
    } else if (feeds.some(({ f }) => peek(f).busy)) when = "Loading";
    if (when) meta.append(el("span", "news-sep", "·"), el("span", null, when));
    meta.title = failed.length
      ? "Couldn't refresh:\n" + failed.map(({ f }) => `${f.name}: ${peek(f).fail}`).join("\n") + "\n\nClick for details."
      : "Show sources";
    meta.setAttribute("aria-label", `${meta.textContent}. ${srcOpen ? "Hide" : "Show"} sources`);
  }
  let srcSig = "";
  function renderSources() {
    srcBox.hidden = !srcOpen;
    meta.setAttribute("aria-expanded", String(srcOpen));
    if (!srcOpen) { srcBox.replaceChildren(); srcSig = ""; return; }
    const feeds = viewFeeds();
    // rebuild only when something changed, so focus on its buttons survives background updates
    const sig = active + "|" + feeds.map(({ f }) => { const s = peek(f); return `${fkey(f)}:${s.fail}:${!!s.items}:${s.at}:${!!s.busy}`; }).join("|");
    if (sig === srcSig) return;
    srcSig = sig;
    const ul = el("ul", "news-src-list");
    for (const { f, cat } of feeds) {
      const s = peek(f);
      const state = s.fail ? (s.items ? "warn" : "bad") : s.items ? "ok" : "wait";
      const li = el("li", "news-src-row");
      li.dataset.s = state;
      li.append(el("i", "news-src-dot"), el("span", "news-src-name", f.name));
      if (active === ALL) li.append(el("span", "news-src-cat", cat.label));
      let note;
      if (s.fail) note = s.fail + (s.items ? " · showing cached" : "");
      else if (s.at) note = NT.fmtTime(s.at);
      else note = s.busy ? "loading" : "waiting";
      li.append(el("span", "news-src-note", note));
      li.title = `${f.name} — ${NT.hostOf(endpoint(f))}${s.fail ? "\n" + s.fail : ""}`;
      ul.append(li);
    }
    const blocked = feeds.filter(({ f }) => peek(f).fail === BLOCKED).map(({ f }) => f);
    const failed = feeds.filter(({ f }) => peek(f).fail).map(({ f }) => f);
    const foot = el("div", "news-src-foot");
    foot.append(el("span", "news-src-hint", blocked.length
      ? "Blocked feeds need site access: their servers don't allow cross-site reads."
      : failed.length ? "Failed feeds are tried again in a few minutes." : "All sources are reachable."));
    const acts = el("span", "news-actions");
    if (blocked.length) acts.append(allowBtn(blocked));
    if (failed.length) acts.append(retryBtn(failed));
    foot.append(acts);
    srcBox.replaceChildren(ul, foot);
  }


  /* ───────── market news (the Markets sheet, under the watchlist) ─────────
     The saved Markets category's feeds, merged like a News tab, with its region chips. */
  let mBox = null, mHead = null, mSubRow = null, mList = null, mTimer = 0, mSig = "", mMore = false;
  let mInk = null, mRub = null, mChipSig = "";
  let msub = (() => { const v = NT.store.get("news.msub"); return REGIONS[v] ? v : ALL; })();
  const M_SHOW = 8;
  function mView() {
    if (!mcat) return null;
    if (msub === ALL || !mcat.feeds.some((f) => f.region === msub)) return mcat;
    return { key: mcat.key + "/" + msub, id: mcat.id, label: mcat.label, feeds: mcat.feeds.filter((f) => f.region === msub) };
  }
  function mRenderSoon() { clearTimeout(mTimer); mTimer = setTimeout(mRender, 60); }
  function mItem(it) {
    const r = el("div", "news-item");
    const body = el("div", "news-body");
    const a = NT.link(it.url, "news-t", it.title);
    if (it.summary) a.title = it.summary;
    const m = el("span", "news-m");
    m.append(el("span", "news-name", it.source));
    const t = timeEl(it.t);
    if (t) m.append(el("span", "news-dot", "·"), t);
    body.append(a, m);
    r.append(icon(it), body);
    return r;
  }
  function mRender() {
    if (!mBox) return;
    mBox.hidden = !mcat;
    if (!mcat) return;
    const regs = regionsOf(mcat);
    if (msub !== ALL && !regs.includes(msub)) msub = ALL;
    mSubRow.hidden = regs.length < 2;
    if (!mSubRow.hidden) {
      const keys = [ALL, ...Object.keys(REGIONS).filter((r) => regs.includes(r))];
      const sig = keys.join(",");
      let pick = null;
      mSubRow.replaceChildren(mInk, ...keys.map((r) => {
        const b = el("button", "news-subchip", r === ALL ? "All" : REGIONS[r]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(r === msub));
        if (r === msub) pick = b;
        b.addEventListener("click", () => { if (r === msub) return; msub = r; mMore = false; NT.store.set("news.msub", r); mSig = ""; mRender(); });
        return b;
      }));
      mRub.to(pick, sig !== mChipSig);
      mChipSig = sig;
    }
    const v = mView();
    const feeds = v.feeds;
    if (!feeds.length) { mSig = "none"; mList.replaceChildren(emptyState("No market news feeds. Add some in Settings → Markets.")); return; }
    const items = catList(v);
    if (!items.length) {
      const busy = feeds.some((f) => peek(f).busy || !peek(f).settled);
      const blocked = feeds.filter((f) => peek(f).fail === BLOCKED);
      const sig = "e:" + busy + ":" + blocked.length;
      if (sig === mSig) return;
      mSig = sig;
      if (busy) { mList.replaceChildren(emptyState("Loading market news…")); return; }
      const box = el("div", "news-empty");
      box.setAttribute("role", "status");
      box.append(el("p", null, blocked.length ? "The browser isn't letting Foyer read these news sites." : "Couldn't load market news."));
      const row = el("div", "news-actions");
      if (blocked.length) row.append(allowBtn(blocked));
      row.append(retryBtn(feeds.filter((f) => peek(f).fail)));
      box.append(row);
      mList.replaceChildren(box);
      return;
    }
    const sig = v.key + "|" + mMore + "|" + items.map((x) => `${x.url}@${NT.ago(x.t)}`).join("|");
    if (sig === mSig) return;
    mSig = sig;
    const grid = el("div", "news-grid mn-grid");
    items.slice(0, mMore ? items.length : M_SHOW).forEach((it) => grid.append(mItem(it)));
    const out = [grid];
    if (items.length > M_SHOW) {
      const b = el("button", "text-btn mn-more", mMore ? "Less" : `${items.length - M_SHOW} more`);
      b.type = "button";
      b.addEventListener("click", () => { mMore = !mMore; mSig = ""; mRender(); });
      out.push(b);
    }
    mList.replaceChildren(...out);
  }
  NT.marketNews = {
    /* the section watchlist.js puts in the Markets sheet */
    mount() {
      if (mBox) return mBox;
      if (!panel) {
        // the News panel is off: market news still loads, on its own
        mcat = marketCat();
        loadAll(false);
        NT.on("settings", ({ path }) => {
          if (panel || !(path === "sections" || path === "sections.stocks" || NT.touches(path, "news"))) return;
          mcat = marketCat();
          mSig = "";
          mRenderSoon();
          loadAll(false);
        });
      }
      mBox = el("section", "mn");
      mBox.setAttribute("aria-label", "Market news");
      mHead = el("div", "mkt-head mn-head");
      mHead.append(el("span", "mkt-k", "Market news"));
      mSubRow = el("div", "news-sub mn-sub");
      mInk = el("span", "chip-ink");
      mInk.setAttribute("aria-hidden", "true");
      mRub = NT.rubber(mInk, mSubRow);
      mChipSig = "";
      mSubRow.setAttribute("role", "group");
      mSubRow.setAttribute("aria-label", "Region");
      mList = el("div", "mn-list");
      mBox.append(mHead, mSubRow, mList);
      mRender();
      return mBox;
    },
    load: (force) => loadAll(!!force),
  };

  /* ───────── settings reactions ───────── */
  function pickActive() {
    if (cats.length <= 1) return cats[0] ? cats[0].key : null;
    const want = NT.get("news.tab");
    if (want === ALL || typeof want !== "string") return ALL;
    const c = cats.find((x) => x.id === want);
    return c ? c.key : validKey(active) ? active : ALL;
  }
  function rebuild() {
    cats = readCats();
    mcat = marketCat();
    mRenderSoon();
    active = pickActive();
    allMemo = null;
    buildTabs();
    panelSig = "";
    renderPanel(true);
    loadAll(false);
    reportSoon();
  }
  const secNow = () => [NT.get("sections.news"), NT.get("sections.stocks")].join();
  let secSig = "";
  function onSettings({ path, value }) {
    if (path === "profile.country") path = "news.local"; // the Local tab follows the country
    if (path === "sections" || path === "sections.stocks") { // market news follows the Markets panel; other section writes change nothing here
      const now = secNow();
      if (now === secSig) return;
      secSig = now;
      path = "news.categories";
    }
    if (!root || !NT.touches(path, "news")) return;
    if (path === "news.tab") {
      if (selfSet) return;
      const key = value === ALL ? ALL : (cats.find((x) => x.id === value) || {}).key;
      if (key) select(key, false);
      return;
    }
    if (path === "news.perCategory") { panelSig = ""; renderPanel(false); reportSoon(); return; }
    rebuild();
  }

  let resizeTimer = 0;
  NT.register("news", {
    init() {
      root = $("news");
      if (!root || panel) return;
      migrate();
      migrateMarkets();
      migrateRegions();
      build();
      cats = readCats();
      mcat = marketCat();
      active = pickActive();
      buildTabs();
      renderPanel(true);
      loadAll(false);
      secSig = secNow();
      NT.on("settings", onSettings);
      // the sheet is display:none until opened, so measure the tab ink and fit the list then
      NT.on("sheet", ({ id, open }) => {
        if (id !== "news" || !open) return;
        requestAnimationFrame(() => { moveInk(true); fit(); });
        loadAll(false);
      });
      window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { if (shown()) { moveInk(true); fit(); } }, 120);
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        loadAll(false);
        renderSoon(); // refresh "2h" style times
      });
      setInterval(() => { if (document.visibilityState === "visible") renderSoon(); }, 5 * 60e3);
    },
    refresh() {
      if (!panel) return;
      return loadAll(true);
    },
  });
})();

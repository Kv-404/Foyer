/* Market news, under the prices in the Markets panel. Loads only when you open it.
   Feeds are untrusted: parsed inert, shown as text, links checked by NT.safeUrl. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const FEEDS = [
    { name: "Mint", url: "https://www.livemint.com/rss/markets", region: "IN" },
    { name: "Economic Times", url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", region: "IN" },
    { name: "Business Standard", url: "https://www.business-standard.com/rss/markets-106.rss", region: "IN" },
    { name: "CNBC", url: "https://www.cnbc.com/id/20910258/device/rss/rss.html", region: "US" },
    { name: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", region: "US" },
    { name: "CNBC World", url: "https://www.cnbc.com/id/100727362/device/rss/rss.html", region: "" },
    { name: "Financial Times", url: "https://www.ft.com/markets?format=rss", region: "" },
    { name: "BBC", url: "https://feeds.bbci.co.uk/news/business/rss.xml", region: "" },
  ];
  const TTL = 15 * 60e3, FIRST = 8, PER_FEED = 20, OLD_NEWS = 4 * 864e5;
  const ATOM_NS = "http://www.w3.org/2005/Atom";
  const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
  const MEDIA_NS = "http://search.yahoo.com/mrss/";

  /* TEXT: cleaning up other people's crap */
  const EMOJI = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?))*[\u{1F3FB}-\u{1F3FF}\uFE0F\u20E3]*/gu;
  // invisible and text-flipping characters. People hide them in headlines.
  const INVISIBLE_BULLSHIT = /[\u0000-\u001f\u007f-\u009f\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060-\u2069\uFEFF]/g;
  const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/i;
  /* HTML → visible text. Nothing runs, nothing loads. */
  function squeezeTextOut(s) {
    const doc = NT.parseInert(s, "text/html");
    doc.querySelectorAll("script,style,noscript,template,iframe,object,svg,math").forEach((n) => n.remove());
    doc.querySelectorAll("br,p,div,li,h1,h2,h3,h4,h5,h6,blockquote,tr,figcaption").forEach((n) => n.after(" "));
    return (doc.documentElement && doc.documentElement.textContent) || "";
  }
  function chopItShort(s, n) {
    if (s.length <= n) return s;
    let cut = s.slice(0, n - 1);
    const sp = cut.lastIndexOf(" ");
    if (sp > n * 0.6) cut = cut.slice(0, sp);
    if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
    return cut.replace(/[\s,.;:–—-]+$/, "") + "…";
  }
  /* Untrusted text, sometimes encoded twice because why the fuck not → one clean line. */
  function scrubThisShit(s, max) {
    if (s == null) return "";
    s = String(s).slice(0, 20000);
    if (/[<&]/.test(s)) {
      s = squeezeTextOut(s);
      if (ENTITY.test(s)) s = squeezeTextOut(s.replace(/</g, "&lt;")); // double-encoded, keep a real "<"
    }
    s = s.replace(EMOJI, "").replace(INVISIBLE_BULLSHIT, " ").replace(/\s+/g, " ").trim();
    return max ? chopItShort(s, max) : s;
  }
  const TZ = { UT: "+0000", UTC: "+0000", GMT: "+0000", IST: "+0530", BST: "+0100", CET: "+0100", CEST: "+0200", EET: "+0200", EEST: "+0300", MSK: "+0300", JST: "+0900", KST: "+0900", SGT: "+0800", HKT: "+0800", AEST: "+1000", AEDT: "+1100" };
  function makeSenseOfThisDate(s) {
    s = String(s || "").trim().slice(0, 64);
    if (!s) return 0;
    let t = Date.parse(s);
    if (Number.isNaN(t)) {
      const m = s.match(/^(.*\d)\s*([A-Z]{2,5})$/);
      if (m && TZ[m[2]]) t = Date.parse(`${m[1]} ${TZ[m[2]]}`);
    }
    return Number.isFinite(t) && t > 0 ? t : 0;
  }

  const TRACKING_CRAP = /^(?:utm_[a-z_]+|maca|traffic_source|ocid|cmpid|at_[a-z_]+|mc_cid|mc_eid|fbclid|gclid)$/i;
  /* Full http(s) address without the tracking crap, or null. */
  function stripTheTrackers(u, base) {
    if (typeof u !== "string" || !u.trim() || u.length > 2048) return null;
    let url;
    try { url = base ? new URL(u.trim(), base) : new URL(u.trim()); } catch { return null; }
    if (!NT.safeUrl(url.href)) return null;
    const drop = [...url.searchParams.keys()].filter((k) => TRACKING_CRAP.test(k));
    if (drop.length) drop.forEach((k) => url.searchParams.delete(k));
    return NT.safeUrl(url.href);
  }

  /* XML FEEDS: three standards, nobody follows them */
  const howManyStories = (doc) => doc.getElementsByTagNameNS("*", "item").length + doc.getElementsByTagNameNS("*", "entry").length;
  const isThisXmlFucked = (doc) => doc.getElementsByTagName("parsererror").length > 0;
  function wrestleXML(text) {
    text = String(text).replace(/^\uFEFF/, "").trimStart();
    // Refuse entity declarations ("billion laughs" attack). A plain DOCTYPE is fine.
    // Check the raw text: stripping comments first can be tricked.
    if (!/<[A-Za-z_]/.test(text)) throw new Error("unreadable feed");
    if (/<!DOCTYPE[^>]*\[|<!ENTITY/i.test(text)) throw new Error("feed declares entities");
    let doc = NT.parseInert(text, "application/xml");
    if (isThisXmlFucked(doc)) {
      // usually a naked "&". Professionals run these sites.
      const fixed = NT.parseInert(text.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/g, "&amp;"), "application/xml");
      if (!isThisXmlFucked(fixed) || howManyStories(fixed) >= howManyStories(doc)) doc = fixed;
      if (isThisXmlFucked(doc) && !howManyStories(doc)) throw new Error("unreadable feed");
    }
    return doc;
  }
  /* first child with one of these names, skipping media:* */
  function firstbornNamed(node, names) {
    for (const name of names) {
      for (const c of node.children) if (c.localName === name && c.namespaceURI !== MEDIA_NS) return c;
    }
    return null;
  }
  const justTheText = (n) => (n ? n.textContent || "" : "").trim();
  function findTheRssLink(n, base) {
    const orig = firstbornNamed(n, ["origLink"]); // feedburner, still alive somehow
    const o = orig && stripTheTrackers(justTheText(orig), base);
    if (o) return o;
    for (const c of n.children) {
      if (c.localName !== "link") continue;
      const rel = c.getAttribute("rel");
      const href = c.namespaceURI === ATOM_NS ? (!rel || rel === "alternate" ? c.getAttribute("href") : "") : justTheText(c) || c.getAttribute("href");
      const u = href && stripTheTrackers(href, base);
      if (u) return u;
    }
    const g = firstbornNamed(n, ["guid"]);
    if (g && g.getAttribute("isPermaLink") !== "false") { const u = stripTheTrackers(justTheText(g)); if (u) return u; }
    const about = n.getAttributeNS(RDF_NS, "about");
    return about ? stripTheTrackers(about) : null;
  }
  function findTheAtomLink(n, base) {
    const links = [...n.children].filter((c) => c.localName === "link" && c.namespaceURI !== MEDIA_NS);
    const alt = (l) => (l.getAttribute("rel") || "alternate") === "alternate";
    const pick = links.find((l) => alt(l) && /html/i.test(l.getAttribute("type") || "text/html")) || links.find(alt);
    const href = pick && pick.getAttribute("href");
    if (href) return stripTheTrackers(href, base);
    const id = justTheText(firstbornNamed(n, ["id"]));
    return /^https?:\/\//i.test(id) ? stripTheTrackers(id) : null;
  }
  function surviveThisFeed(doc, feed) {
    const root = doc.documentElement;
    if (!root) throw new Error("empty feed");
    const atom = root.localName === "feed";
    let base = feed.url;
    if (atom) {
      const l = [...root.children].find((c) => c.localName === "link" && (c.getAttribute("rel") || "alternate") === "alternate");
      base = (l && stripTheTrackers(l.getAttribute("href"), feed.url)) || base;
    }
    const nodes = [...doc.getElementsByTagNameNS("*", atom ? "entry" : "item")].slice(0, PER_FEED * 2);
    const out = [];
    for (const n of nodes) {
      const title = scrubThisShit(justTheText(firstbornNamed(n, ["title"])), 300);
      const url = atom ? findTheAtomLink(n, base) : findTheRssLink(n, base);
      if (!title || !url) continue;
      const t = makeSenseOfThisDate(justTheText(firstbornNamed(n, atom ? ["published", "updated", "issued", "modified"] : ["pubDate", "date", "published", "updated", "issued"])));
      out.push({ title, url, source: feed.name, t });
      if (out.length >= PER_FEED) break;
    }
    return out;
  }

  /* THE LIST */
  const { btn } = NT.kit;
  let box = null, region = NT.store.get("mkt.region"), more = false, got = new Map(), asked = 0, busy = false;
  const plainTitle = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  function theGoodStuff() {
    const seen = new Set(), now = Date.now();
    return FEEDS.filter((f) => region == null || f.region === region).flatMap((f) => got.get(f.url) || []).filter((x) => !x.t || now - x.t < OLD_NEWS).sort((a, b) => b.t - a.t)
      .filter((x) => { const k = plainTitle(x.title); return !seen.has(k) && seen.add(k); }).slice(0, 40);
  }
  function drawTheNews() {
    if (!box) return;
    const list = theGoodStuff(), ol = el("ol", "stories");
    ol.append(...list.slice(0, more ? 40 : FIRST).map((x) => { const li = el("li", "story"); li.append(NT.link(x.url, "story-t", x.title), el("p", "story-m", x.source + (x.t ? ", " + NT.kit.ago(x.t) : ""))); return li; }));
    box.replaceChildren(NT.kit.sub("Market news"),
      NT.choose({ label: "Market news from", cls: "words", value: region, options: [{ value: null, label: "Everywhere" }, { value: "IN", label: "India" }, { value: "US", label: "US" }, { value: "", label: "World" }], onPick: (v) => { region = v; more = false; NT.store.set("mkt.region", v); drawTheNews(); } }),
      ...(list.length ? [ol] : [NT.kit.say(busy ? "Getting the news." : "No news right now. Try again in a bit.")]),
      ...(!more && list.length > FIRST ? [btn(`${list.length - FIRST} more`, "ulink sh-more", () => { more = true; drawTheNews(); })] : []));
  }
  async function getTheNews() {
    if (busy || Date.now() - asked < 60e3) return;
    busy = true; asked = Date.now();
    drawTheNews();
    await Promise.all(FEEDS.map((f) => NT.cached("mkt." + f.url, TTL, async () => {
      const items = surviveThisFeed(wrestleXML(await NT.fetchText(f.url, { timeout: 9000, maxBytes: 3_000_000 })), f);
      if (!items.length) throw new Error("no items");
      return items;
    }, (v) => { if (Array.isArray(v)) { got.set(f.url, v.filter((x) => x && NT.safeUrl(x.url) && typeof x.title === "string")); drawTheNews(); } })));
    busy = false;
    drawTheNews();
  }
  NT.marketNews = { mount: () => (box = el("section", "mkt-news")), open: getTheNews };
})();

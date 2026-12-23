/* Pins for the Pinterest background, from public RSS feeds. No login, no key.
     /<user>/<board>/  →  /<user>/<board>.rss
     /<user>/          →  /<user>/feed.rss
   Untrusted: only i.pinimg.com images and pinterest.com/pin/ links get in. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const TTL = 30 * 60e3;
  const PER_BOARD = 30;
  const REAL_PINTEREST_IMAGE = /https:\/\/i\.pinimg\.com\/(?:\d+x|originals)\/[\w/.-]+\.(?:jpe?g|png|webp|gif)/i;

  /* Board or profile address → { page, feed }, or null. */
  NT.pinFeed = (raw) => {
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(String(raw).trim()) ? String(raw).trim() : "https://" + String(raw).trim()); } catch { return null; }
    if (!/(^|\.)pinterest\.[a-z.]+$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (!parts.length || parts.length > 2 || parts.some((p) => !/^[\w.-]{1,100}$/.test(p) || p === "pin")) return null;
    const base = "https://www.pinterest.com/" + parts.map(encodeURIComponent).join("/");
    const feed = parts.length === 1 ? base + "/feed.rss" : base + ".rss";
    return { page: base + "/", feed, name: parts[parts.length - 1].replace(/[-_]+/g, " ") };
  };

  /* pinterest has like forty domains, check the real host */
  function isActuallyAPin(link) {
    try {
      const u = new URL(link);
      return u.protocol === "https:" && /^(?:[a-z0-9-]+\.)*pinterest\.[a-z]{2,3}(?:\.[a-z]{2})?$/i.test(u.hostname) && u.pathname.startsWith("/pin/");
    } catch { return false; }
  }
  async function raidOneBoard(b) {
    const f = NT.pinFeed(b.url);
    if (!f) return [];
    const doc = NT.parseInert(await NT.fetchText(f.feed, { maxBytes: 1_500_000 }), "application/xml");
    const out = [];
    for (const it of [...doc.querySelectorAll("item")].slice(0, PER_BOARD)) {
      const desc = (it.querySelector("description") || {}).textContent || "";
      const m = desc.match(REAL_PINTEREST_IMAGE);
      if (!m) continue;
      const link = NT.safeUrl(((it.querySelector("link") || {}).textContent || "").trim());
      const t = Date.parse((it.querySelector("pubDate") || {}).textContent || "") || 0;
      out.push({
        img: m[0].replace(/\/(?:\d+x)\//, "/474x/"),
        thumb: m[0].replace(/\/(?:\d+x|originals)\//, "/236x/"),
        url: link && isActuallyAPin(link) ? link : f.page,
        title: ((it.querySelector("title") || {}).textContent || "").trim().slice(0, 140),
        t, board: b.name || f.name,
      });
    }
    return out;
  }
  async function raidAllTheBoards() {
    const boards = (NT.get("pinterest.boards") || []).slice(0, 12);
    const res = await Promise.allSettled(boards.map(raidOneBoard));
    const pins = res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (boards.length && !pins.length && res.every((r) => r.status === "rejected")) throw new Error("pinterest unreachable");
    const seen = new Set();
    return pins.filter((p) => !seen.has(p.img) && seen.add(p.img)).sort((a, b) => b.t - a.t).slice(0, 90);
  }

  let data = null;
  /* changes when your boards do */
  const boardsFingerprint = () => {
    let h = 0;
    for (const c of (NT.get("pinterest.boards") || []).map((b) => b.url).join("|")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return "pin." + h.toString(36);
  };

  async function raidThemAgain() {
    if (!(NT.get("pinterest.boards") || []).length) { data = []; NT.report("pinterest", null); return; }
    await NT.cached(boardsFingerprint(), TTL, raidAllTheBoards, (v) => {
      data = Array.isArray(v) ? v : data || [];
     
      NT.report("pinterest", data.length ? { wall: data.slice(0, 60).map((p) => ({ img: p.img, url: p.url, title: p.title })) } : { none: true });
    });
  }

  NT.register("pinterest", {
    init() {
     
      raidThemAgain();
      NT.on("settings", ({ path }) => { if (NT.touches(path, "pinterest")) { data = null; raidThemAgain(); } });
    },
    refresh: raidThemAgain,
  });
})();

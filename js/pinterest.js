/* Foyer — Pinterest mood board (section "pinterest").
   Reads public boards and profiles from their RSS feeds (no login, no key):
     https://www.pinterest.com/<user>/<board>/  →  .../<user>/<board>.rss
     https://www.pinterest.com/<user>/          →  .../<user>/feed.rss
   Host access to www.pinterest.com is optional and asked for when a board is added.
   Feeds are untrusted: parsed inert by NT.parseXML, only https://i.pinimg.com images and
   https://*.pinterest.com/pin/ links are used, titles are text. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const TTL = 30 * 60e3;
  const PER_BOARD = 30;
  const IMG = /https:\/\/i\.pinimg\.com\/(?:\d+x|originals)\/[\w/.-]+\.(?:jpe?g|png|webp|gif)/i;

  /* Board/profile page URL → { page, feed } on www.pinterest.com, or null. */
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

  async function loadBoard(b) {
    const f = NT.pinFeed(b.url);
    if (!f) return [];
    const doc = NT.parseXML(await NT.fetchText(f.feed, { maxBytes: 1_500_000 }));
    const out = [];
    for (const it of [...doc.querySelectorAll("item")].slice(0, PER_BOARD)) {
      const desc = (it.querySelector("description") || {}).textContent || "";
      const m = desc.match(IMG);
      if (!m) continue;
      const link = NT.safeUrl(((it.querySelector("link") || {}).textContent || "").trim());
      const t = Date.parse((it.querySelector("pubDate") || {}).textContent || "") || 0;
      out.push({
        img: m[0].replace(/\/(?:\d+x)\//, "/474x/"),
        thumb: m[0].replace(/\/(?:\d+x|originals)\//, "/236x/"),
        url: link && /^https:\/\/([a-z]+\.)?pinterest\.[a-z.]+\/pin\//i.test(link) ? link : f.page,
        title: ((it.querySelector("title") || {}).textContent || "").trim().slice(0, 140),
        t, board: b.name || f.name,
      });
    }
    return out;
  }
  async function load() {
    const boards = (NT.get("pinterest.boards") || []).slice(0, 12);
    const res = await Promise.allSettled(boards.map(loadBoard));
    const pins = res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (boards.length && !pins.length && res.every((r) => r.status === "rejected")) throw new Error("pinterest unreachable");
    const seen = new Set();
    return pins.filter((p) => !seen.has(p.img) && seen.add(p.img)).sort((a, b) => b.t - a.t).slice(0, 90);
  }

  let box = null, data = null;
  /* cache key changes whenever the board list does */
  const key = () => {
    let h = 0;
    for (const c of (NT.get("pinterest.boards") || []).map((b) => b.url).join("|")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return "pin." + h.toString(36);
  };

  function pinImg(src) {
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.src = src;
    return img;
  }
  function render() {
    if (!box) return;
    const boards = NT.get("pinterest.boards") || [];
    const head = el("div", "pn-head");
    const h = el("span", "mono label", "Pinterest");
    const edit = el("button", "text-btn", boards.length ? "Boards" : "Add a board");
    edit.type = "button";
    edit.onclick = () => { NT.sheet.close(); NT.settings && NT.settings.open("pinterest"); };
    head.append(h, el("span", "pn-meta mono", boards.length ? `${boards.length} board${boards.length === 1 ? "" : "s"}` : ""), edit);
    if (!boards.length) { box.replaceChildren(head, el("div", "empty", "Add a public Pinterest board in Settings → Pinterest to see it here.")); return; }
    if (!data) { box.replaceChildren(head, el("div", "empty", "Loading pins…")); return; }
    if (!data.length) { box.replaceChildren(head, el("div", "empty", "No pins found. Is the board public?")); return; }
    const grid = el("div", "pn-grid");
    for (const p of data) {
      const a = NT.link(p.url, "pn-pin");
      a.title = p.title || p.board;
      a.append(pinImg(p.img));
      if (p.title) a.append(el("span", "pn-cap", p.title));
      grid.append(a);
    }
    box.replaceChildren(head, grid);
  }
  async function refresh() {
    if (!(NT.get("pinterest.boards") || []).length) { data = []; render(); NT.report("pinterest", null); return; }
    await NT.cached(key(), TTL, load, (v) => {
      data = Array.isArray(v) ? v : data || [];
      render();
      NT.report("pinterest", data.length ? { thumbs: data.slice(0, 6).map((p) => ({ src: p.thumb, url: p.url })), n: data.length } : null);
    });
  }

  NT.register("pinterest", {
    init() {
      box = NT.$("pinterest");
      render();
      refresh();
      NT.on("settings", ({ path }) => { if (NT.touches(path, "pinterest")) { data = null; refresh(); } });
    },
    refresh,
  });
})();

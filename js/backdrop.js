/* Whatever's behind the page: photo, video or Pinterest wall.
   Your files stay in this browser (IndexedDB). Never uploaded, never exported. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const root = NT.$("backdrop");
  const SIDE = 2560, MAX = { photo: 24, video: 4 }, VIDEO_MB = 300;

  /* THE STORE: { id, t, kind: "photo" | "video", blob, poster? }. IndexedDB hates you too. */
  let dbp = null;
  const db = () => (dbp = dbp || new Promise((ok, no) => {
    const r = indexedDB.open("foyer-media", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("media", { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbp = null; no(r.error); };
  }));
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((ok, no) => {
      const t = d.transaction("media", mode), q = fn(t.objectStore("media"));
      t.oncomplete = () => ok(q && q.result);
      t.onerror = t.onabort = () => no(t.error || new Error("storage"));
    });
  };
  const ramEaters = new Map(); // key → object URL. Not revoking these eats RAM.
  const feedTheRam = (key, blob) => { if (!ramEaters.has(key)) ramEaters.set(key, URL.createObjectURL(blob)); return ramEaters.get(key); };
  let items = null;
  const rummageForFiles = async () => {
    if (!items) { try { items = ((await tx("readonly", (s) => s.getAll())) || []).sort((a, b) => a.t - b.t); } catch (e) { console.warn("media", e); items = []; } }
    return items;
  };

  const squashIntoJpeg = (src, w, h, side) => new Promise((ok, no) => {
    const k = Math.min(1, side / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.86);
  });
  async function eatPhoto(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    try { return { blob: await squashIntoJpeg(bmp, bmp.width, bmp.height, SIDE) }; } finally { bmp.close(); }
  }
  /* Keeps the video as is, plus its first frame to show instantly. Throws if the browser can't play it. */
  async function eatVideo(file) {
    const v = document.createElement("video"), url = URL.createObjectURL(file);
    v.muted = true; v.preload = "auto"; v.playsInline = true;
    // 15 seconds of actually looking at the tab, browsers freeze video in the background
    const giveUp = (fn) => { let left = 15; const t = setInterval(() => { if (!document.hidden && --left <= 0) { clearInterval(t); fn(); } }, 1000); timers.push(t); };
    const timers = [];
    try {
      const until = (ev) => new Promise((ok, no) => { v.addEventListener(ev, ok, { once: true }); v.addEventListener("error", () => no(new Error("unplayable")), { once: true }); giveUp(() => no(new Error("unplayable"))); });
      const ready = until("loadeddata");
      v.src = url;
      await ready;
      if (!v.videoWidth) throw new Error("unplayable");
      const seek = until("seeked");
      v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
      await seek;
      return { blob: file, poster: await squashIntoJpeg(v, v.videoWidth, v.videoHeight, 1600) };
    } finally { timers.forEach(clearInterval); v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
  }
  NT.media = {
    max: MAX,
    count: (kind) => (items || []).filter((m) => m.kind === kind).length,
    /* [{ id, url, poster }] for "photo" or "video" */
    async list(kind) { return (await rummageForFiles()).filter((m) => m.kind === kind).map((m) => ({ id: m.id, url: feedTheRam(m.id, m.blob), poster: m.poster ? feedTheRam(m.id + "p", m.poster) : "" })); },
    /* Adds files. Resolves { ids, note }; note says what we refused and why. */
    async add(kind, files) {
      await rummageForFiles();
      const ids = [];
      let note = "";
      for (const f of files) {
        if (items.filter((m) => m.kind === kind).length >= MAX[kind]) { note = `That's the limit of ${MAX[kind]} ${kind}s. Remove one first.`; break; }
        if (kind === "video" && f.size > VIDEO_MB * 1048576) { note = `Videos can be up to ${VIDEO_MB} MB. This one is ${Math.round(f.size / 1048576)} MB.`; continue; }
        try {
          const m = { id: crypto.randomUUID(), t: Date.now() + ids.length, kind, ...(await (kind === "video" ? eatVideo(f) : eatPhoto(f))) };
          await tx("readwrite", (s) => s.put(m));
          items.push(m);
          ids.push(m.id);
        } catch (e) {
          console.warn(kind, e);
          note = e && e.name === "QuotaExceededError" ? "There isn't enough space left on this computer to keep it." : kind === "video" ? "This browser can't play that video. An MP4 usually works." : "That file couldn't be read as a picture.";
        }
      }
      if (ids.length) tellTheOtherTabs();
      return { ids, note };
    },
    async remove(id) {
      await rummageForFiles();
      const gone = items.find((m) => m.id === id);
      await tx("readwrite", (s) => s.delete(id));
      items = items.filter((m) => m.id !== id);
      // the last one is gone: fall back to something nice, not a sad empty void
      if (gone && !items.some((m) => m.kind === gone.kind)) {
        if (gone.kind === "photo" && NT.get("appearance.photo") === "mine") NT.set("appearance.photo", "sunlight");
        if (gone.kind === "video" && NT.get("appearance.bg") === "video") NT.set("appearance.bg", "plain");
      }
      tellTheOtherTabs();
      for (const k of [id, id + "p"]) if (ramEaters.has(k)) { URL.revokeObjectURL(ramEaters.get(k)); ramEaters.delete(k); }
    },
    async clear() { try { await tx("readwrite", (s) => s.clear()); } catch (e) { console.warn("media", e); } items = []; },
    /* Show this one now. */
    show(id) { chosenOne = id; sig = ""; paintThePrettyShit(); },
  };
  const tabGossip = typeof BroadcastChannel === "function" ? new BroadcastChannel("foyer-media") : null;
  function tellTheOtherTabs() { if (tabGossip) tabGossip.postMessage(1); sig = ""; paintThePrettyShit(); }
  if (tabGossip) tabGossip.onmessage = () => { items = null; sig = ""; paintThePrettyShit(); };

  /* A PHOTO OR A VIDEO */
  let sig = "", onlyTheLastOneCounts = 0, chosenOne = "";
  const diceRoll = Math.random();
  function slapItOnTheWall(node) {
    for (const o of [...root.children]) { if (o.localName === "video") { o.pause(); o.removeAttribute("src"); o.load(); } o.remove(); }
    if (node) root.append(node);
  }
  /* White text on a white photo is unreadable, so dim pale ones. */
  async function dimThisShit(src) {
    let v = 0;
    try {
      if (typeof src === "string") { const i = new Image(); i.src = src; await i.decode(); src = i; }
      const c = document.createElement("canvas"), W = 32, H = 20;
      c.width = W; c.height = H;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(src, 0, 0, W, H);
      const d = x.getImageData(0, 0, W, H).data, l = [];
      for (let i = 0; i < d.length; i += 4) l.push(0.21 * d[i] + 0.72 * d[i + 1] + 0.07 * d[i + 2]);
      l.sort((a, b) => a - b);
      v = l[Math.floor(l.length * 0.85)];
    } catch { /* fine, leave it */ }
    return v > 112 ? Math.min(0.56, 1 - 112 / v).toFixed(2) : "0";
  }
  const darknessMyOldFriend = (v) => root.style.setProperty("--veil", v);
  function pressPlayOnThisShit(m) {
    const v = document.createElement("video");
    v.className = "bk-photo";
    v.muted = true; v.loop = true; v.playsInline = true; v.disablePictureInPicture = true; v.tabIndex = -1;
    if (m.poster) v.poster = m.poster;
    v.src = m.url;
    playIfAnyoneIsWatching(v);
    return v;
  }
  /* Only plays while you're looking, and not if you asked for less motion. */
  const playIfAnyoneIsWatching = (v) => { if (document.hidden || NT.calm()) v.pause(); else v.play().catch(() => {}); };
  const wakeTheVideos = () => root && root.querySelectorAll("video").forEach(playIfAnyoneIsWatching);
  document.addEventListener("visibilitychange", wakeTheVideos);

  const credit = NT.$("credit");
  async function paintThePrettyShit() {
    if (!root) return;
    const my = ++onlyTheLastOneCounts, look = document.documentElement.dataset.bg, pick = NT.get("appearance.photo"), ready = look === "photo" && pick !== "mine" ? window.NT_PHOTOS[pick] : null;
    buildTheFuckingWall();
    if (credit) { credit.hidden = !ready; if (ready) credit.textContent = `Photo: ${ready.credit || "NASA"}`; }
    if (ready) {
      const s = "nasa" + pick;
      if (s === sig) return;
      const img = new Image();
      img.className = "bk-photo"; img.alt = ""; img.src = `photos/${pick}.jpg`;
      if (!root.firstChild) { sig = s; darknessMyOldFriend("0"); slapItOnTheWall(img); return; } // first frame: don't wait, just fucking show it
      try { await img.decode(); } catch { /* shows up when it shows up */ }
      if (my === onlyTheLastOneCounts) { sig = s; darknessMyOldFriend("0"); slapItOnTheWall(img); }
      return;
    }
    const kind = look === "photo" || look === "video" ? look : "", list = kind ? await NT.media.list(kind) : [];
    if (my !== onlyTheLastOneCounts) return;
    if (!list.length) { sig = ""; slapItOnTheWall(null); return; }
    const m = list.find((x) => x.id === chosenOne) || list[Math.floor(diceRoll * list.length)], s = kind + m.id; // every new tab rolls the dice and picks one
    if (s === sig) return wakeTheVideos();
    if (kind === "video") {
      const v = m.poster ? await dimThisShit(m.poster) : "0";
      if (my === onlyTheLastOneCounts) { sig = s; darknessMyOldFriend(v); slapItOnTheWall(pressPlayOnThisShit(m)); }
      return;
    }
    const img = new Image();
    img.className = "bk-photo"; img.alt = ""; img.src = m.url;
    try { await img.decode(); } catch { /* same here */ }
    if (my === onlyTheLastOneCounts) { sig = s; darknessMyOldFriend("0"); slapItOnTheWall(img); }
  }

  /* PINTEREST WALL: columns around the middle, lower ones start under your sites. Only this scrolls, the page stays put. Don't touch the numbers. */
  const wall = NT.$("wall"), ask = NT.$("ask"), core = NT.$("core");
  const ROWS = [[340, 230, 330, 260], [230, 300, 220, 310], [280, 210, 320, 240], [220, 310, 240, 300], [300, 230, 330, 250], [250, 330, 230, 320]];
  let shape = "", waitingOnPinterest = "", whatPinterestSaid = "", shapesWeKnow = NT.store.get("pin.ratio") || {}, saveT = 0, whatWeAlreadyAsked = "";
  const whatBoardsDoWeHave = () => NT.get("pinterest.boards") || [];
  function rememberThisShape(url, r) { if (Math.abs((shapesWeKnow[url] || 0) - r) < 0.01) return false; shapesWeKnow[url] = Math.round(r * 1000) / 1000; clearTimeout(saveT); saveT = setTimeout(() => { shapesWeKnow = Object.fromEntries(Object.entries(shapesWeKnow).slice(-200)); NT.store.set("pin.ratio", shapesWeKnow); }, 500); return true; }

  /* The one place that asks for a board link. There were three. Never again. */
  function begForABoard(show) {
    ask.hidden = !show;
    const s = show ? waitingOnPinterest + "|" + whatPinterestSaid : "";
    if (s === whatWeAlreadyAsked) return;
    whatWeAlreadyAsked = s;
    if (!show) { ask.replaceChildren(); return; }
    ask.className = "board-ask";
    if (waitingOnPinterest) { ask.replaceChildren(el("h2", null, "Getting your pins")); return; }
    const f = el("form"), i = el("input", "input"), go = el("button", "btn", "Add board"), msg = el("p", "ask-msg", whatPinterestSaid);
    i.id = "pn-link"; i.placeholder = "pinterest.com/you/board"; i.autocomplete = "off"; i.spellcheck = false; i.maxLength = 300; i.setAttribute("aria-label", "Link to your Pinterest board");
    go.type = "submit";
    msg.setAttribute("aria-live", "polite");
    i.oninput = () => { msg.textContent = ""; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = NT.pinFeed && NT.pinFeed(i.value);
      if (!b) { msg.textContent = "That isn't a board link. Open your board on Pinterest and copy its address."; return; }
      if (!(await NT.ensureOrigins(["https://www.pinterest.com/"]))) { msg.textContent = "Your browser needs to allow pinterest.com first."; return; }
      whatPinterestSaid = ""; waitingOnPinterest = b.page;
      NT.set("pinterest.boards", [{ name: b.name.slice(0, 40), url: b.page }]);
      buildTheFuckingWall();
    };
    f.append(i, go);
    ask.replaceChildren(el("h2", null, "Your Pinterest board goes here"), el("p", null, "Paste the link to any public board. You don't need to sign in."), f, msg);
  }
  /* each tab starts at a different pin, or you'd only ever see the newest ones */
  const spinTheFuckingWheel = (l) => { const i = Math.floor(diceRoll * l.length); return [...l.slice(i), ...l.slice(0, i)]; };
  async function buildTheFuckingWall() {
    if (!wall) return;
    if (document.documentElement.dataset.bg !== "pinterest") { if (shape) { shape = ""; wall.replaceChildren(); wall.removeAttribute("data-scroll"); arePinsBehindUs(); core.style.maxWidth = core.style.margin = ""; } begForABoard(false); return; }
    const st = NT.state.pinterest, items = whatBoardsDoWeHave().length && st && st.wall ? spinTheFuckingWheel(st.wall.filter((p) => /^https:\/\/i\.pinimg\.com\//.test(p.img))) : [];
    if (items.length) waitingOnPinterest = "";
    if (whatBoardsDoWeHave().length && st && (st.none || st.error) && waitingOnPinterest) { whatPinterestSaid = "That board is private or the link is wrong. Try a public one."; waitingOnPinterest = ""; NT.set("pinterest.boards", []); return; }
    begForABoard(!whatBoardsDoWeHave().length || !!waitingOnPinterest);
    const w = wall.clientWidth;
    if (!w) return;
    const n = w >= 1000 ? 6 : w >= 640 ? 4 : 2, side = n > 4 ? 1 : 0, gap = 14, cw = (w - gap * (n - 1)) / n;
    core.style.maxWidth = side ? Math.floor(w - 2 * (cw + gap)) + "px" : "";
    core.style.margin = side ? "0 auto" : "";
    const drop = Math.ceil(core.offsetTop + [...core.children].reduce((m, c) => (c.hidden ? m : Math.max(m, c.offsetTop + c.offsetHeight)), 0)) - wall.offsetTop + 34, low = Math.max(innerHeight - wall.offsetTop, drop + 200);
    const s = JSON.stringify([n, Math.round(cw), drop, low, items.map((p) => p.img)]);
    if (s === shape) return;
    shape = s;
    const stood = wall.scrollTop;
    wall.toggleAttribute("data-scroll", items.length > 0);
    const cols = Array.from({ length: n }, (_, c) => { const d = el("div", "wall-col"), under = !side || (c > 0 && c < n - 1); const from = under ? drop : 50; d.style.paddingTop = from + "px"; return { d, h: from, c, k: 0 }; });
    const howTall = (u) => Math.min(cw * (shapesWeKnow[u] || 1.3), 560);
    const put = (c, node, h) => { node.style.height = Math.round(h) + "px"; c.d.append(node); c.h += h + gap; c.k++; };
    for (const p of items) {
      const c = cols.reduce((a, b) => (b.h < a.h - 1 ? b : a)), a = NT.link(p.url, "pn"), img = new Image();
      img.loading = "lazy"; img.alt = p.title || ""; img.decoding = "async"; img.referrerPolicy = "no-referrer";
      // found out its real shape? Fix that one pin. Rebuilding the lot mid-scroll made people seasick (me)
      img.onload = () => { if (img.naturalWidth && rememberThisShape(p.img, img.naturalHeight / img.naturalWidth)) a.style.height = Math.round(howTall(p.img)) + "px"; };
      img.src = p.img;
      if (p.title) a.title = p.title;
      a.append(img);
      put(c, a, howTall(p.img));
    }
    // empty frames to the bottom, never the same pin twice
    for (const c of cols) while (c.h < low) { const f = el("div", "pn"); f.setAttribute("aria-hidden", "true"); put(c, f, ROWS[c.c % 6][c.k % 4]); }
    wall.replaceChildren(...cols.map((c) => c.d));
    wall.scrollTop = stood;
    arePinsBehindUs();
  }
  /* Pins behind the clock? Then the clock, sites and bookmarks sit on frosted glass-ish stuff so you can read them. Back at the top, it's gone. */
  const arePinsBehindUs = () => document.documentElement.toggleAttribute("data-drift", canTheWallMove() && wall.scrollTop > 6);
  if (wall) wall.addEventListener("scroll", arePinsBehindUs, { passive: true });
  /* Scroll anywhere and the pins move, even with the mouse over the clock. */
  const canTheWallMove = () => wall && wall.hasAttribute("data-scroll");
  NT.$("stage").addEventListener("wheel", (e) => {
    if (!canTheWallMove() || e.defaultPrevented || e.ctrlKey || e.target.closest(".wall, .search-panel, .spot")) return;
    wall.scrollTop += e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? innerHeight : 1);
  }, { passive: true });
  document.addEventListener("keydown", (e) => {
    const by = { PageDown: 0.85, PageUp: -0.85, " ": e.shiftKey ? -0.85 : 0.85 }[e.key], d = document.documentElement;
    if (!by || !canTheWallMove() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || d.dataset.sheet || "settings" in d.dataset || "setup" in d.dataset || (e.target.closest && e.target.closest("input, textarea, select, button, a, [contenteditable]"))) return;
    e.preventDefault();
    wall.scrollBy({ top: by * wall.clientHeight, behavior: NT.calm() ? "auto" : "smooth" });
  });
  let doItAgainTimer = 0;
  const watch = window.ResizeObserver ? new ResizeObserver(() => { clearTimeout(doItAgainTimer); doItAgainTimer = setTimeout(buildTheFuckingWall, 30); }) : null;
  if (watch) for (const c of core.children) watch.observe(c);
  NT.on("page", () => buildTheFuckingWall());
  NT.on("look", paintThePrettyShit);
  NT.on("data", (k) => { if (k === "pinterest") buildTheFuckingWall(); });
  NT.on("settings", ({ path }) => { if (NT.touches(path, "pinterest")) buildTheFuckingWall(); });
  let rs = 0;
  addEventListener("resize", () => { clearTimeout(rs); rs = setTimeout(paintThePrettyShit, 80); });
  paintThePrettyShit();
})();

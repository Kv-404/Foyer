/* Foyer app shell: clock, greeting, meters, pin row, the brief, dock + sheets,
   host-access check, section toggles and module boot. Loaded last. */
(() => {
  "use strict";
  if (window.NT_LEAVING) return; // focus.js is re-opening the page; the next copy boots
  const { $, el } = NT;
  const pad = NT.pad;
  let briefTimer = 0, briefSig = "", briefAnimated = false; // declared early: tick() schedules the brief
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const typing = () => {
    const a = document.activeElement;
    return a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
  };
  const settingsOpen = () => !!(NT.settings && NT.settings.isOpen && NT.settings.isOpen());

  /* ───────── theme ───────── */
  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "appearance") && window.NT_applyTheme) {
      window.NT_applyTheme(NT.get("appearance.theme"), NT.get("appearance.motion"), NT.get("appearance.accent"));
    }
  });

  /* ───────── layout: what the home screen shows ───────── */
  const BRIEF_KEY = { Outside: "outside", Headline: "headline", Focus: "focus", Markets: "markets", Pinterest: "pinterest", Sites: "sites", GitHub: "github", Systems: "systems" };
  function applyLayout() {
    const L = NT.get("layout") || {};
    const html = document.documentElement;
    html.toggleAttribute("data-no-greeting", L.greeting === false);
    html.toggleAttribute("data-no-date", L.date === false);
    const m = L.meters || {};
    let n = 0;
    for (const k of ["day", "week", "year"]) {
      const node = $("m-" + k).closest(".meter");
      node.hidden = m[k] === false;
      if (!node.hidden) n++;
    }
    document.querySelector(".meters").dataset.n = String(n);
    const b = L.brief || {};
    const lines = Object.values(BRIEF_KEY).filter((k) => b[k] !== false).length;
    $("brief-card").classList.toggle("no-lines", lines === 0);
  }
  applyLayout();
  NT.on("settings", ({ path }) => { if (NT.touches(path, "layout")) { applyLayout(); briefSig = ""; briefSoon(); } });

  /* ───────── clock, greeting, meters ───────── */
  function greeting(h) {
    if (h < 5) return "Good night";
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }
  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  }
  function setMeter(key, frac) {
    const p = Math.min(100, Math.max(0, frac * 100));
    $("m-" + key).style.width = p.toFixed(2) + "%";
    $("v-" + key).textContent = Math.floor(p) + "%";
  }
  let lastMin = -1;
  function tick(forceAll) {
    if (document.hidden && !forceAll) return;
    const d = new Date();
    const h = d.getHours(), m = d.getMinutes();
    const h12 = NT.get("appearance.hour12");
    $("clock").firstChild.nodeValue = `${h12 ? h % 12 || 12 : pad(h)}:${pad(m)}`;
    const secs = NT.get("appearance.seconds");
    $("sec").textContent = (secs ? pad(d.getSeconds()) : "") + (h12 ? (secs ? " " : "") + (h < 12 ? "AM" : "PM") : "");
    if (m === lastMin && !forceAll) return;
    lastMin = m;
    const name = (NT.get("profile.name") || "").trim().slice(0, 40);
    $("greet").replaceChildren(el("strong", null, greeting(h)), name ? `, ${name}.` : ".");
    $("stamp").textContent = `${DAYS[d.getDay()].slice(0, 3).toUpperCase()} ${pad(d.getDate())} ${MON[d.getMonth()]} ${d.getFullYear()} · WK ${pad(isoWeek(d))}`;
    const sod = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const dayF = (d - sod) / 864e5;
    setMeter("day", dayF);
    setMeter("week", (((d.getDay() + 6) % 7) + dayF) / 7);
    const y0 = new Date(d.getFullYear(), 0, 1), y1 = new Date(d.getFullYear() + 1, 0, 1);
    setMeter("year", (d - y0) / (y1 - y0));
  }
  tick(true);
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(true); });
  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "appearance") || NT.touches(path, "profile")) { tick(true); briefSoon(); }
  });

  /* ───────── pins: quick-launch tiles, a page at a time ─────────
     Names always show. More than one page: swipe sideways (trackpad), scroll the wheel over
     the tiles, or use the arrows and dots. Up to seven a page: keys 1–7 open the tiles on the
     page you're on; 8 and 9 (or ← and →) turn the page. */
  const pinBox = $("pins");
  const PIN_MAX = 96;
  let editing = false, dragFrom = -1, formOpen = false, page = 0, perPage = 7, wheelLock = 0;
  const PAGE_MAX = 7; // keys 1–7 open, 8 and 9 turn the page
  const getPins = () => (NT.get("pins") || []).filter((p) => p && NT.safeUrl(p.url));
  const savePins = (next) => NT.set("pins", next.slice(0, PIN_MAX));
  const HUES = [12, 32, 145, 175, 205, 230, 262, 292, 330];
  function pinIcon(p) {
    const ch = (p.label || "?").trim().charAt(0).toUpperCase() || "?";
    const ico = el("span", "ico", ch);
    let h = 0;
    for (const c of NT.hostOf(p.url)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    ico.classList.add("hue-" + (h % HUES.length));
    const img = NT.favicon(p.url, 64);
    if (img) img.onload = () => { if (img.naturalWidth > 1) { ico.replaceChildren(img); ico.classList.add("has-img"); } };
    return ico;
  }
  function pinForm() {
    const f = el("form", "pin-form");
    const label = el("input", "input");
    label.placeholder = "Name"; label.maxLength = 40; label.setAttribute("aria-label", "Site name");
    const url = el("input", "input url");
    url.placeholder = "example.com"; url.maxLength = 2048; url.required = true; url.setAttribute("aria-label", "Site address");
    const add = el("button", "btn", "Add");
    add.type = "submit";
    f.append(url, label, add);
    url.addEventListener("input", () => url.setCustomValidity(""));
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      let raw = url.value.trim();
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = (/^(localhost|127\.0\.0\.1)/i.test(raw) ? "http://" : "https://") + raw;
      const safe = NT.safeUrl(raw);
      if (!safe) { url.setCustomValidity("Enter an http(s) address"); url.reportValidity(); return; }
      const host = NT.hostOf(safe).split(".");
      const guess = (host.length > 1 ? host[host.length - 2] : host[0]) || "Site";
      const name = (label.value.trim() || guess.charAt(0).toUpperCase() + guess.slice(1)).slice(0, 40);
      const pins = getPins();
      if (pins.length >= PIN_MAX) { url.setCustomValidity(`That's the limit of ${PIN_MAX} sites.`); url.reportValidity(); return; }
      formOpen = true;
      page = Math.floor(pins.length / perPage);
      savePins([...pins, { label: name, url: safe }]);
      setTimeout(() => { const u = pinBox.querySelector(".pin-form .url"); if (u) u.focus(); }, 0);
    });
    return f;
  }
  function tile(p, i) {
    const item = editing ? el("span", "pin") : NT.link(p.url, "pin");
    item.dataset.k = p.url;
    item.style.setProperty("--i", i % perPage);
    item.title = `${p.label} · ${NT.hostOf(p.url)}${editing ? "" : ` · key ${(i % perPage) + 1}`}`;
    item.append(pinIcon(p), el("span", "name", p.label));
    if (editing) {
      const del = el("button", "del", "×");
      del.type = "button";
      del.setAttribute("aria-label", "Remove " + p.label);
      del.onclick = () => {
        if (del.disabled) return;
        const out = () => { const next = getPins(); const at = next.findIndex((x) => x.url === p.url); if (at >= 0) { next.splice(at, 1); savePins(next); } };
        if (NT.calm()) return out();
        del.disabled = true;
        item.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.86)" }], { duration: 160, easing: "ease-in", fill: "forwards" }).finished.then(out, out);
      };
      item.append(del);
      item.draggable = true;
      item.addEventListener("dragstart", (e) => { dragFrom = i; item.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
      item.addEventListener("dragend", () => item.classList.remove("dragging"));
      item.addEventListener("dragover", (e) => { e.preventDefault(); item.classList.add("over"); });
      item.addEventListener("dragleave", () => item.classList.remove("over"));
      item.addEventListener("drop", (e) => {
        e.preventDefault();
        if (dragFrom < 0 || dragFrom === i) { dragFrom = -1; return renderPins(); }
        const next = getPins();
        const [m] = next.splice(dragFrom, 1);
        next.splice(i, 0, m);
        dragFrom = -1;
        savePins(next);
      });
    } else {
      item.append(el("span", "key", String((i % perPage) + 1)));
    }
    return item;
  }
  function addTile() {
    const b = el("button", "pin pin-add");
    b.dataset.k = "+add";
    b.type = "button";
    b.title = "Add a site";
    const ico = el("span", "ico", "+");
    b.append(ico, el("span", "name", "Add"));
    b.onclick = () => { editing = true; formOpen = true; renderPins(); setTimeout(() => pinBox.querySelector(".pin-form .url")?.focus(), 0); };
    return b;
  }
  let track = null, dots = null, prevBtn = null, nextBtn = null;
  function goPage(n, smooth = true) {
    if (!track) return;
    const pages = track.children.length;
    page = Math.max(0, Math.min(pages - 1, n));
    track.scrollTo({ left: page * track.clientWidth, behavior: smooth && !NT.calm() ? "smooth" : "instant" });
    syncDots();
  }
  function syncDots() {
    if (!dots) return;
    const pages = track.children.length;
    [...dots.children].forEach((d, j) => d.setAttribute("aria-current", String(j === page)));
    prevBtn.disabled = page <= 0;
    nextBtn.disabled = page >= pages - 1;
  }
  /* Smooth changes (add, remove, reorder, edit on/off): tiles glide from where they were to where
     they are now, new ones fade in, and the row's height eases to fit (FLIP). Quick and subtle. */
  const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
  const calm = NT.calm;
  let drawn = false;
  function renderPins() {
    if (!drawn || calm() || !pinBox.isConnected || !pinBox.offsetParent) { drawPins(); drawn = true; return; }
    pinBox.classList.add("settled"); // the page-load entrance plays once, never on later changes
    const view = pinBox.getBoundingClientRect();
    const seen = (r) => r.right > view.left && r.left < view.right;
    const before = new Map();
    pinBox.querySelectorAll(".pin[data-k]").forEach((n) => { const r = n.getBoundingClientRect(); if (seen(r) && !before.has(n.dataset.k)) before.set(n.dataset.k, r); });
    const h0 = pinBox.offsetHeight;
    drawPins();
    requestAnimationFrame(() => {
      const h1 = pinBox.offsetHeight;
      if (Math.abs(h1 - h0) > 2) {
        pinBox.style.overflow = "hidden";
        pinBox.animate([{ height: h0 + "px" }, { height: h1 + "px" }], { duration: 260, easing: EASE_OUT }).finished.finally(() => { pinBox.style.overflow = ""; });
      }
      pinBox.querySelectorAll(".pin[data-k]").forEach((n) => {
        const r = n.getBoundingClientRect();
        if (!seen(r)) return;
        const o = before.get(n.dataset.k);
        if (o) {
          const dx = o.left - r.left, dy = o.top - r.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 260, easing: EASE_OUT });
        } else {
          n.animate([{ opacity: 0, transform: "scale(.86)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE_OUT });
        }
      });
      const form = pinBox.querySelector(".pin-form");
      if (form && h1 > h0 + 2) form.animate([{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE_OUT });
    });
  }
  function drawPins() {
    const pins = getPins();
    const w = pinBox.clientWidth || pinBox.parentElement.clientWidth || 640;
    perPage = Math.max(4, Math.min(PAGE_MAX, Math.floor((w - 8) / 82)));
    pinBox.replaceChildren();
    pinBox.classList.toggle("editing", editing);
    const items = pins.map(tile);
    if (editing || !pins.length) items.push(addTile());
    const pages = Math.max(1, Math.ceil(items.length / perPage));
    page = Math.min(page, pages - 1);
    track = el("div", "pins-track");
    for (let pg = 0; pg < pages; pg++) {
      const pe = el("div", "pins-page");
      pe.append(...items.slice(pg * perPage, (pg + 1) * perPage));
      track.append(pe);
    }
    track.addEventListener("scroll", () => {
      const n = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (n !== page) { page = n; syncDots(); }
    }, { passive: true });
    track.addEventListener("wheel", (e) => {
      if (pages < 2 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return; // sideways swipes scroll natively
      e.preventDefault();
      if (Date.now() < wheelLock) return;
      wheelLock = Date.now() + 450;
      goPage(page + (e.deltaY > 0 ? 1 : -1));
    }, { passive: false });
    pinBox.append(track);

    const foot = el("div", "pins-foot");
    prevBtn = el("button", "pins-arrow", "‹"); prevBtn.type = "button"; prevBtn.setAttribute("aria-label", "Previous page");
    nextBtn = el("button", "pins-arrow", "›"); nextBtn.type = "button"; nextBtn.setAttribute("aria-label", "Next page");
    prevBtn.title = "Previous page · key 8"; prevBtn.setAttribute("aria-keyshortcuts", "8 ArrowLeft");
    nextBtn.title = "Next page · key 9"; nextBtn.setAttribute("aria-keyshortcuts", "9 ArrowRight");
    prevBtn.onclick = () => goPage(page - 1);
    nextBtn.onclick = () => goPage(page + 1);
    dots = el("span", "pins-dots");
    for (let pg = 0; pg < pages; pg++) {
      const d = el("button", "pins-dot");
      d.type = "button";
      d.setAttribute("aria-label", `Page ${pg + 1} of ${pages}`);
      d.onclick = () => goPage(pg);
      dots.append(d);
    }
    const tool = el("button", "pin-tool", editing ? "Done" : "Edit");
    tool.type = "button";
    tool.title = editing ? "Done editing sites" : "Add, remove or reorder sites";
    tool.setAttribute("aria-pressed", String(editing));
    tool.onclick = () => { editing = !editing; formOpen = editing; renderPins(); };
    if (pages > 1) foot.append(el("kbd", "pins-kbd", "8"), prevBtn, dots, nextBtn, el("kbd", "pins-kbd", "9"));
    if (pins.length) foot.append(tool);
    foot.classList.toggle("paged", pages > 1);
    pinBox.append(foot);
    if (editing && formOpen) pinBox.append(pinForm());
    requestAnimationFrame(() => goPage(page, false));
  }
  NT.on("settings", ({ path }) => { if (NT.touches(path, "pins")) renderPins(); });
  let pinResize = 0;
  addEventListener("resize", () => { clearTimeout(pinResize); pinResize = setTimeout(renderPins, 150); });
  NT.pinsEditing = () => editing;
  renderPins();

  /* ───────── sheets + dock ───────── */
  const layer = $("sheet-layer");
  let openId = null, returnFocus = null, closeTimer = 0;
  const sheetEl = (id) => document.querySelector(`.sheet[data-sheet="${id}"]`);
  function openSheet(id) {
    const sh = sheetEl(id);
    if (!sh || sh.dataset.off === "1") return;
    if (settingsOpen()) NT.settings.close();
    clearTimeout(closeTimer);
    if (!openId) returnFocus = document.activeElement;
    document.querySelectorAll(".sheet").forEach((s) => { s.hidden = s !== sh; });
    layer.hidden = false;
    openId = id;
    requestAnimationFrame(() => layer.classList.add("open"));
    document.querySelectorAll("[data-sheet-open]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.sheetOpen === id)));
    const body = sh.querySelector(".sheet-body");
    body.tabIndex = -1;
    body.focus({ preventScroll: true });
    NT.emit("sheet", { id, open: true });
  }
  function closeSheet() {
    if (!openId) return;
    const id = openId;
    openId = null;
    layer.classList.remove("open");
    document.querySelectorAll("[data-sheet-open]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    const reduced = document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    closeTimer = setTimeout(() => { layer.hidden = true; }, reduced ? 0 : 380);
    if (returnFocus && returnFocus.focus) returnFocus.focus({ preventScroll: true });
    NT.emit("sheet", { id, open: false });
  }
  NT.sheet = { open: openSheet, close: closeSheet, current: () => openId };
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-sheet-open]");
    if (t) { const id = t.dataset.sheetOpen; openId === id ? closeSheet() : openSheet(id); return; }
    if (e.target.closest(".sheet-close") || e.target === $("sheet-scrim")) closeSheet();
  });
  // keep Tab inside the open sheet
  layer.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || !openId) return;
    const f = [...sheetEl(openId).querySelectorAll("a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ───────── keys ───────── */
  const SHEET_KEYS = { w: "weather", n: "news", g: "github", s: "status", f: "focus", p: "pinterest", m: "stocks" };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openId && !settingsOpen()) { e.preventDefault(); closeSheet(); return; }
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing() || settingsOpen()) return;
    if (e.key === "Escape" && editing) { editing = false; renderPins(); return; }
    if (document.querySelector(".tour[open]")) return;
    const k = e.key.toLowerCase();
    if (SHEET_KEYS[k]) { e.preventDefault(); openId === SHEET_KEYS[k] ? closeSheet() : openSheet(SHEET_KEYS[k]); return; }
    if (openId || editing || !NT.get("sections.pins")) return;
    // 8 / ← previous page, 9 / → next page; 1–7 open a tile on the page you're on
    const multi = track && track.children.length >= 2;
    if (e.key === "8" || (e.key === "ArrowLeft" && multi)) { e.preventDefault(); goPage(page - 1); return; }
    if (e.key === "9" || (e.key === "ArrowRight" && multi)) { e.preventDefault(); goPage(page + 1); return; }
    const n = Number(e.key);
    if (n >= 1 && n <= perPage) {
      const p = getPins()[page * perPage + n - 1];
      if (p) location.assign(NT.safeUrl(p.url));
    }
  });

  /* ───────── host access (Brave/Chrome can withhold site access from an extension) ───────── */
  async function checkAccess() {
    if (!NT.isExt || !chrome.permissions) return;
    const origins = (chrome.runtime.getManifest().host_permissions || []).filter((o) => o.startsWith("https://"));
    let ok = true;
    try { ok = await chrome.permissions.contains({ origins }); } catch { ok = true; }
    const btn = $("access");
    btn.hidden = ok;
    btn.title = "The browser is blocking Foyer from reading news, status pages and your sites. Click to allow.";
    btn.onclick = async () => {
      let granted = false;
      try { granted = await chrome.permissions.request({ origins }); } catch (e) { console.warn(e); }
      if (granted) { NT.store.clearCache(); location.reload(); }
    };
  }
  checkAccess();

  /* ───────── the brief: only what matters right now ─────────
     A line is [label, ...segments]; a segment is a string or { b | warn | bad: text } or { a: text, href }. */
  const lc = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  const listJoin = (arr) => (arr.length < 2 ? arr.join("") : arr.slice(0, -1).join(", ") + " and " + arr[arr.length - 1]);
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  function compose() {
    const lines = [];
    const on = NT.get("sections");
    const s = NT.state;

    const w = on.weather && s.weather;
    if (w) {
      const segs = [{ b: `${w.temp}${w.unit || "°"}` }, `, ${lc(w.cond || "")}${w.city ? " in " + w.city : ""}. High ${w.hi}°. `];
      if (w.rain) segs.push({ warn: `Rain likely around ${w.rain.at} (${w.rain.p}%). ` });
      if (w.aqi && w.aqi.value > 100) segs.push({ [w.aqi.value > 150 ? "bad" : "warn"]: `Air ${lc(w.aqi.label)}, AQI ${w.aqi.value}. ` });
      if (w.isDay && w.uv >= 6) segs.push({ warn: `UV ${lc(w.uvLabel || "high")}. ` });
      lines.push(["Outside", ...segs]);
    }

    const fx = on.focus && s.focus;
    if (fx && (fx.phase === "work" || fx.phase === "rest")) {
      const m = Math.max(1, Math.ceil(fx.left / 60e3));
      lines.push(["Focus", { b: fx.paused ? "Paused" : `${m} min left` }, fx.phase === "rest" ? " in your break." : " in this session."]);
    } else if (fx && fx.n) lines.push(["Focus", { b: plural(fx.n, "session") }, " done today."]);

    const st = on.stocks && s.stocks;
    if (st && st.rows && st.rows.length) {
      lines.push(["Markets", ...st.rows.flatMap((r, i) => {
        const seg = r.pct == null ? `${r.name}` : `${r.name} ${r.pct >= 0 ? "+" : "−"}${Math.abs(r.pct).toFixed(2)}%`;
        const sep = i ? " · " : "";
        return [sep, r.pct != null && r.pct <= -2 ? { bad: seg } : { b: seg }];
      })]);
    }

    const pn = on.pinterest && s.pinterest;
    if (pn && pn.thumbs && pn.thumbs.length) lines.push(["Pinterest", { imgs: pn.thumbs }]);

    const head = on.news && s.news && s.news.heads && s.news.heads.find((h) => h && h.title);
    if (head) lines.push(["Headline", { a: head.title, href: head.url }, head.source ? ` — ${head.source}` : ""]);

    const pj = on.projects && s.projects;
    if (pj && pj.all && pj.all.length) {
      if (!pj.down.length) {
        lines.push(["Sites", { b: pj.all.length === 1 ? `${pj.all[0].name} is up.` : `${listJoin(pj.all.map((p) => p.name))} are up.` }]);
      } else {
        lines.push(["Sites", ...pj.down.map((p) => ({ [p.state === "down" ? "bad" : "warn"]: `${p.name} ${p.state === "down" ? "is down" : "has issues"}${typeof p.code === "number" ? ` (${p.code})` : ""}. ` }))]);
      }
    }

    const gh = on.github && s.github;
    if (gh && (gh.openPRs || gh.openIssues)) {
      const parts = [];
      if (gh.openPRs) parts.push(plural(gh.openPRs, "open PR"));
      if (gh.openIssues) parts.push(plural(gh.openIssues, "open issue"));
      lines.push(["GitHub", { b: listJoin(parts) }, " on your repos."]);
    }

    const sys = [];
    if (on.localhost && s.ports && s.ports.up && s.ports.up.length) {
      sys.push({ b: listJoin(s.ports.up.map((p) => ":" + p)) + " running. " });
    }
    if (on.services && s.services) {
      if (!s.services.bad.length) sys.push("All services operational.");
      else s.services.bad.forEach((x) => sys.push({ [x.level === "bad" ? "bad" : "warn"]: `${x.name}: ${x.desc}. ` }));
    }
    if (sys.length) lines.push(["Systems", ...sys]);
    return lines;
  }

  const briefBox = $("brief");
  function briefSoon() { clearTimeout(briefTimer); briefTimer = setTimeout(renderBrief, 350); }
  function renderBrief() {
    if (!NT.get("sections.brief")) return;
    const want = NT.get("layout.brief") || {};
    const lines = compose().filter(([k]) => want[BRIEF_KEY[k]] !== false);
    // Markets numbers change every live tick: keep them out of the signature and patch the text in place
    const mk = lines.find((l) => l[0] === "Markets");
    const sig = JSON.stringify(lines.map((l) => (l === mk ? ["Markets", ((NT.state.stocks || {}).rows || []).map((r) => r.name), l.slice(1).map((sg) => (typeof sg === "string" ? sg : Object.keys(sg)[0]))] : l)));
    if (sig === briefSig) {
      const nodes = briefBox.querySelectorAll("[data-mk]");
      const segs = mk ? mk.slice(1).filter((sg) => typeof sg !== "string") : [];
      if (nodes.length === segs.length) nodes.forEach((n, i) => { const t = segs[i].b != null ? segs[i].b : segs[i].bad; if (n.textContent !== t) n.textContent = t; });
      return;
    }
    briefSig = sig;
    const animate = !briefAnimated && lines.length >= 2;
    let wi = 0;
    const words = (text, parent) => {
      if (!animate) { parent.append(text); return; }
      String(text).split(/(?<=\s)/).forEach((t) => {
        const sp = el("span", "w", t);
        sp.style.setProperty("--d", wi++);
        parent.append(sp);
      });
    };
    if (!lines.length) { briefBox.replaceChildren(el("p", null, "All quiet.")); return; }
    briefBox.replaceChildren(...lines.map(([k, ...segs]) => {
      const p = el("p");
      p.append(el("span", "k", k));
      const body = el("span");
      segs.forEach((sg) => {
        if (typeof sg === "string") return words(sg, body);
        let n = null;
        if (sg.a) { n = NT.link(sg.href, null); words(sg.a, n); }
        else if (sg.b) { n = el("strong"); words(sg.b, n); }
        else if (sg.warn) { n = el("span", "warn"); words(sg.warn, n); }
        else if (sg.bad) { n = el("span", "bad"); words(sg.bad, n); }
        else if (sg.imgs) {
          n = el("span", "brief-thumbs");
          for (const t of sg.imgs) {
            const a = NT.link(t.url, "brief-thumb");
            if (!/^https:\/\/i\.pinimg\.com\//.test(t.src)) continue;
            const img = new Image();
            img.alt = ""; img.decoding = "async"; img.referrerPolicy = "no-referrer"; img.src = t.src;
            a.append(img);
            n.append(a);
          }
        }
        if (n && k === "Markets") n.dataset.mk = "1";
        if (n) body.append(n);
      });
      p.append(body);
      return p;
    }));
    if (animate) briefAnimated = true;
    $("brief-time").textContent = "Updated " + NT.fmtTime(new Date());
  }
  [86, 64, 72].forEach((wd) => { const sh = el("div", "shimmer"); sh.style.width = wd + "%"; briefBox.append(sh); });
  NT.on("data", briefSoon);
  setTimeout(renderBrief, 2500); // show what we have even if something is slow

  /* ───────── sections + module boot ───────── */
  const started = new Set();
  function applySections() {
    const on = NT.get("sections");
    document.querySelectorAll("[data-section]").forEach((node) => { node.hidden = on[node.dataset.section] === false; });
    // sheets for disabled sections can't be opened
    document.querySelectorAll(".sheet[data-sheet]").forEach((sh) => {
      const id = sh.dataset.sheet;
      const off = id === "status" ? !["projects", "localhost", "services"].some((k) => on[k]) : on[id] === false;
      sh.dataset.off = off ? "1" : "0";
      document.querySelectorAll(`.dock-btn[data-sheet-open="${id}"]`).forEach((b) => { b.hidden = off; });
      if (off && openId === id) closeSheet();
    });
    for (const [name, mod] of Object.entries(NT.modules)) {
      if (on[name] !== false && !started.has(name) && mod.init) {
        started.add(name);
        try { mod.init(); } catch (e) { console.error(name, e); }
      }
    }
    briefSig = "";
    briefSoon();
  }
  NT.on("settings", ({ path }) => { if (NT.touches(path, "sections")) applySections(); });
  applySections();

  $("refresh").onclick = async () => {
    const b = $("refresh");
    b.classList.remove("spin"); void b.offsetWidth; b.classList.add("spin");
    NT.force = true;
    const on = NT.get("sections");
    await Promise.allSettled(Object.entries(NT.modules)
      .filter(([name, mod]) => on[name] !== false && mod.refresh)
      .map(([, mod]) => Promise.resolve().then(() => mod.refresh())));
    NT.force = false;
    briefAnimated = false;
    briefSig = "";
    renderBrief();
  };
})();

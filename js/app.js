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
      window.NT_applyTheme(NT.get("appearance.theme"), NT.get("appearance.motion"));
    }
  });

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
  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "appearance") || NT.touches(path, "profile")) { tick(true); briefSoon(); }
  });

  /* ───────── pins: a quiet quick-launch row ───────── */
  const pinBox = $("pins");
  let editing = false, dragFrom = -1, formOpen = false;
  const getPins = () => (NT.get("pins") || []).filter((p) => p && NT.safeUrl(p.url));
  const savePins = (next) => NT.set("pins", next.slice(0, 24));
  function pinIcon(p) {
    const ico = el("span", "ico", (p.label || "?").trim().charAt(0).toUpperCase() || "?");
    const img = NT.favicon(p.url);
    if (img) img.onload = () => { if (img.naturalWidth > 1) ico.replaceChildren(img); };
    return ico;
  }
  function pinForm() {
    const f = el("form", "pin-form");
    const label = el("input", "input");
    label.placeholder = "Label"; label.maxLength = 40; label.required = true; label.setAttribute("aria-label", "Pin label");
    const url = el("input", "input url");
    url.placeholder = "https://…"; url.maxLength = 2048; url.required = true; url.setAttribute("aria-label", "Pin address");
    const add = el("button", "btn", "Add");
    add.type = "submit";
    f.append(label, url, add);
    url.addEventListener("input", () => url.setCustomValidity(""));
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      let raw = url.value.trim();
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = (/^(localhost|127\.0\.0\.1)/i.test(raw) ? "http://" : "https://") + raw;
      const safe = NT.safeUrl(raw);
      const name = label.value.trim().slice(0, 40);
      if (!safe || !name) { url.setCustomValidity("Enter an http(s) address"); url.reportValidity(); return; }
      formOpen = true;
      savePins([...getPins(), { label: name, url: safe }]);
      setTimeout(() => { const l = pinBox.querySelector(".pin-form .input"); if (l) l.focus(); }, 0);
    });
    return f;
  }
  function renderPins() {
    const pins = getPins();
    pinBox.replaceChildren();
    pinBox.classList.toggle("editing", editing);
    pins.forEach((p, i) => {
      const item = editing ? el("span", "pin") : NT.link(p.url, "pin");
      item.style.setProperty("--i", i);
      item.title = `${p.label} · ${NT.hostOf(p.url)}`;
      item.append(pinIcon(p), el("span", "name", p.label));
      if (editing) {
        const del = el("button", "del", "×");
        del.type = "button";
        del.setAttribute("aria-label", "Remove " + p.label);
        del.onclick = () => { const next = getPins(); next.splice(i, 1); savePins(next); };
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
      } else if (i < 9) {
        item.append(el("span", "key", String(i + 1)));
      }
      pinBox.append(item);
    });
    const tool = el("button", "pin-tool", editing ? "✓" : "✎");
    tool.type = "button";
    tool.title = editing ? "Done editing pins" : "Edit pins";
    tool.setAttribute("aria-label", tool.title);
    tool.setAttribute("aria-pressed", String(editing));
    tool.onclick = () => { editing = !editing; formOpen = editing; renderPins(); };
    pinBox.append(tool);
    if (editing && formOpen) pinBox.append(pinForm());
  }
  NT.on("settings", ({ path }) => { if (NT.touches(path, "pins")) renderPins(); });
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
  const SHEET_KEYS = { w: "weather", n: "news", g: "github", s: "status" };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openId && !settingsOpen()) { e.preventDefault(); closeSheet(); return; }
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing() || settingsOpen()) return;
    if (e.key === "Escape" && editing) { editing = false; renderPins(); return; }
    const k = e.key.toLowerCase();
    if (SHEET_KEYS[k]) { e.preventDefault(); openId === SHEET_KEYS[k] ? closeSheet() : openSheet(SHEET_KEYS[k]); return; }
    const n = Number(e.key);
    if (!openId && !editing && n >= 1 && n <= 9 && NT.get("sections.pins")) {
      const p = getPins()[n - 1];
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
    const lines = compose();
    const sig = JSON.stringify(lines);
    if (sig === briefSig) return;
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

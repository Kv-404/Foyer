/* Foyer — focus timer and site blocker (section "focus").
   Timer state is shared by every tab and the background worker through NT.shared "focus":
     { phase: "idle" | "work" | "rest" | "done", endsAt, paused (ms left, 0 = running), len (ms), today: { d, n } }
   The blocker list lives in settings (focus.sites) and is mirrored to NT.shared "block" for
   background.js, which owns the declarativeNetRequest rules. Blocking needs host access to the
   blocked sites and their aliases (blockmap.js); it is asked for inside the click that turns
   blocking on or adds a site (NT.focus.allowBlock), and a "Give permission" button shows while
   any of it is missing. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el, pad } = NT;
  const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  const today = () => new Date().toLocaleDateString("en-CA");

  let st = { phase: "idle", endsAt: 0, paused: 0, len: 0, today: { d: today(), n: 0 } };
  let box = null, ticker = 0, started = false;
  const view = {};

  /* "https://www.YouTube.com/watch" | "youtube.com" → "youtube.com"; null if not a domain */
  NT.toDomain = (v) => {
    let s = String(v || "").trim().toLowerCase();
    if (!s) return null;
    try { if (/^[a-z][a-z\d+.-]*:\/\//.test(s)) s = new URL(s).hostname; } catch { return null; }
    s = s.replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
    return DOMAIN.test(s) ? s : null;
  };

  /* ───────── permission (must run first thing in a click handler) ───────── */
  const originsFor = (sites) => {
    const all = typeof self.NT_blockDomains === "function" ? self.NT_blockDomains(sites.filter((d) => DOMAIN.test(d))) : sites;
    // https only: the manifest's optional_host_permissions is "https://*/*", and a request that names
    // anything outside it is refused by the browser before any prompt is shown
    return all.map((d) => `https://*.${d}/*`);
  };
  async function allowBlock(sites) {
    if (!NT.isExt || !chrome.permissions) return true;
    const origins = originsFor(sites);
    if (!origins.length) return true;
    try { return await chrome.permissions.request({ origins }); }
    catch (e) { console.error("blocker: permission request refused", e); NT.focus.lastError = String((e && e.message) || e); return false; }
  }
  /* true when Foyer can't block every listed site yet */
  async function missing(sites) {
    if (!NT.isExt || !chrome.permissions || !sites.length) return false;
    try { return !(await chrome.permissions.contains({ origins: originsFor(sites) })); } catch { return true; }
  }
  function mirrorBlock() {
    const f = NT.get("focus") || {};
    NT.shared.set("block", {
      on: !!f.block,
      mode: f.blockMode === "always" ? "always" : "focus",
      sites: (Array.isArray(f.sites) ? f.sites : []).filter((d) => DOMAIN.test(d)),
    });
  }

  /* ───────── timer ───────── */
  const left = () => (st.paused ? st.paused : Math.max(0, st.endsAt - Date.now()));
  const running = () => (st.phase === "work" || st.phase === "rest") && !st.paused;
  function counted() { return st.today && st.today.d === today() ? st.today.n : 0; }
  function write(next) { st = { ...st, ...next }; NT.shared.set("focus", st); paint(); }

  function start(kind) {
    const mins = kind === "rest" ? NT.get("focus.rest") : NT.get("focus.work");
    const len = Math.max(1, Math.min(240, Number(mins) || 25)) * 60e3;
    write({ phase: kind, len, endsAt: Date.now() + len, paused: 0 });
  }
  function pause() { if (running()) write({ paused: Math.max(1, st.endsAt - Date.now()) }); }
  function resume() { if (st.paused) write({ endsAt: Date.now() + st.paused, paused: 0 }); }
  function reset() { write({ phase: "idle", endsAt: 0, paused: 0, len: 0 }); }

  function chime() {
    try {
      const ac = new AudioContext();
      [0, 0.18].forEach((t, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = i ? 880 : 660;
        g.gain.setValueAtTime(0.0001, ac.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.15, ac.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.6);
        o.connect(g).connect(ac.destination);
        o.start(ac.currentTime + t);
        o.stop(ac.currentTime + t + 0.65);
      });
      setTimeout(() => ac.close(), 1500);
    } catch { /* no audio: fine */ }
  }
  function tick() {
    if (running() && st.endsAt <= Date.now()) {
      if (st.phase === "work") {
        const n = counted() + 1;
        if (document.visibilityState === "visible") chime();
        write({ phase: "done", endsAt: 0, paused: 0, today: { d: today(), n } });
      } else {
        write({ phase: "idle", endsAt: 0, paused: 0 });
      }
      report();
      return;
    }
    paintTime();
  }
  function loop() {
    clearInterval(ticker);
    ticker = running() ? setInterval(tick, 1000) : 0;
    paint();
    tick();
  }

  /* ───────── view ───────── */
  const fmt = (ms) => { const s = Math.ceil(ms / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const SVGNS = "http://www.w3.org/2000/svg";
  function ring() {
    const s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", "0 0 120 120");
    s.setAttribute("class", "fx-ring");
    s.setAttribute("aria-hidden", "true");
    const bg = document.createElementNS(SVGNS, "circle");
    const fg = document.createElementNS(SVGNS, "circle");
    for (const c of [bg, fg]) { c.setAttribute("cx", "60"); c.setAttribute("cy", "60"); c.setAttribute("r", "54"); }
    bg.setAttribute("class", "bg");
    fg.setAttribute("class", "fg");
    fg.setAttribute("pathLength", "100");
    s.append(bg, fg);
    view.arc = fg;
    return s;
  }
  function btn(text, cls, fn) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }

  function mount() {
    box = NT.$("focus");
    if (!box) return;
    const face = el("div", "fx-face");
    view.time = el("div", "fx-time mono", "25:00");
    view.phase = el("div", "fx-phase mono label", "Ready");
    const mid = el("div", "fx-mid");
    mid.append(view.phase, view.time);
    face.append(ring(), mid);

    view.lens = el("div", "fx-lens");
    view.actions = el("div", "fx-actions");
    view.count = el("p", "fx-count mono");

    const side = el("div", "fx-side");
    view.blockHead = el("div", "fx-bhead");
    view.blockList = el("ul", "fx-sites");
    view.blockNote = el("p", "fx-note");
    side.append(el("h3", "fx-h", "Blocked sites"), view.blockHead, view.blockList, view.blockNote);

    const main = el("div", "fx-main");
    main.append(face, view.lens, view.actions, view.count);
    box.replaceChildren(main, side);
    view.dock = document.querySelector('.dock-btn[data-sheet-open="focus"] span');
  }

  /* every second: just the numbers */
  function paintTime() {
    if (!box) return;
    const ms = st.phase === "work" || st.phase === "rest" ? left() : (Number(NT.get("focus.work")) || 25) * 60e3;
    const frac = st.len && (st.phase === "work" || st.phase === "rest") ? 1 - ms / st.len : 0;
    view.time.textContent = fmt(ms);
    view.arc.style.strokeDashoffset = String(100 - frac * 100);
    document.title = running() ? `${fmt(ms)} · ${st.phase === "work" ? "Focus" : "Break"}` : "New Tab";
    if (view.dock) view.dock.textContent = running() || st.paused ? fmt(ms) : "Focus";
  }
  /* on any change: the whole sheet */
  function paint() {
    if (!box) return;
    paintTime();
    box.dataset.phase = st.phase;
    box.dataset.paused = String(!!st.paused);
    view.phase.textContent = st.phase === "work" ? (st.paused ? "Paused" : "Focus") : st.phase === "rest" ? "Break" : st.phase === "done" ? "Done. Nice." : "Ready";
    // actions
    const a = [];
    if (st.phase === "idle") a.push(btn("Start focus", "btn", () => start("work")));
    else if (st.phase === "done") a.push(btn(`Take a ${NT.get("focus.rest")} min break`, "btn", () => start("rest")), btn("Focus again", "btn ghost", () => start("work")));
    else {
      a.push(st.paused ? btn("Resume", "btn", resume) : btn("Pause", "btn", pause));
      a.push(btn(st.phase === "rest" ? "Skip break" : "Stop", "btn ghost", reset));
    }
    view.actions.replaceChildren(...a);

    // lengths (only before a session)
    const work = Number(NT.get("focus.work")) || 25;
    view.lens.hidden = st.phase === "work" || st.phase === "rest";
    view.lens.replaceChildren(...[15, 25, 50, 90].map((m) => {
      const b = btn(m + " min", "text-btn", () => NT.set("focus.work", m));
      b.setAttribute("aria-pressed", String(m === work));
      return b;
    }));
    const n = counted();
    view.count.textContent = n ? `${n} session${n === 1 ? "" : "s"} today` : "No sessions yet today";

    // blocker
    const f = NT.get("focus") || {};
    const sites = Array.isArray(f.sites) ? f.sites : [];
    const sw = el("button", "switch");
    sw.type = "button";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(!!f.block));
    sw.setAttribute("aria-label", "Block sites");
    sw.onclick = async () => {
      if (!f.block) { const ok = await allowBlock(sites); if (!ok) { view.blockNote.textContent = NT.focus.lastError ? `The browser refused the request: ${NT.focus.lastError}` : "Permission wasn't given, so blocking stays off."; return; } }
      NT.set("focus.block", !f.block);
    };
    const mode = btn(f.blockMode === "always" ? "Always" : "During focus", "text-btn", () => NT.set("focus.blockMode", f.blockMode === "always" ? "focus" : "always"));
    mode.title = "When to block: only while a focus session runs, or always";
    const live = f.block && sites.length && (f.blockMode === "always" || (st.phase === "work" && !st.paused));
    const state = !f.block ? "Off" : !sites.length ? "On · add sites" : live ? "Blocking now" : "Waits for focus";
    const lab = el("span", "fx-blabel", state);
    lab.dataset.live = String(!!live);
    view.blockHead.replaceChildren(sw, lab, mode);
    view.blockList.replaceChildren(...(sites.length ? sites.map((d) => {
      const li = el("li", "fx-site");
      const img = NT.favicon("https://" + d, 32);
      if (img) li.append(img);
      li.append(el("span", null, d));
      return li;
    }) : [el("li", "fx-empty", "No sites yet.")]));
    const edit = btn("Edit sites", "text-btn", () => { NT.sheet.close(); NT.settings && NT.settings.open("focus"); });
    view.blockNote.replaceChildren(edit);
    if (f.block && sites.length) missing(sites).then((need) => {
      if (!need) return;
      const give = btn("Give permission", "btn", async () => { if (await allowBlock(sites)) paint(); });
      const warn = el("p", "fx-warn", "Foyer needs your permission to block these sites. Until then it can't stop them.");
      view.blockNote.replaceChildren(warn, give, edit);
      lab.textContent = "Needs permission";
      lab.dataset.live = "false";
    });
  }

  function report() {
    NT.report("focus", { phase: st.phase, left: left(), paused: !!st.paused, n: counted() });
  }

  NT.focus = { allowBlock, missing, start, mirrorBlock, originsFor };

  NT.register("focus", {
    async init() {
      if (started) return;
      started = true;
      mount();
      const saved = await NT.shared.get("focus");
      if (saved && typeof saved === "object") st = { ...st, ...saved };
      NT.shared.on("focus", (v) => { if (v && typeof v === "object") { st = { ...st, ...v }; loop(); report(); } });
      NT.on("settings", ({ path }) => {
        if (NT.touches(path, "focus")) { paint(); if (path !== "focus.work" && path !== "focus.rest") mirrorBlock(); }
      });
      mirrorBlock();
      loop();
      report();
      setInterval(report, 30e3);
    },
  });
})();

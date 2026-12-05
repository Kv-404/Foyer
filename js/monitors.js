/* Foyer — monitors. Four modules from one file:
     projects  — are my live sites up?  rail tabs on the LEFT edge  + "Sites" in the status sheet
     services  — Statuspage.io lights   rail tabs on the RIGHT edge + "Services" in the status sheet
     localhost — running dev servers    rail tabs on the RIGHT edge + "Localhost" in the status sheet
     github    — open PRs + issues on your repos, plus a small recent-activity strip → GitHub sheet
   Rails: each item is a small coloured notch with a faint 2–3 letter label; hover / focus shows a
   glass popover with the details (one shared popover, flips to stay on screen, Esc closes).
   The dock's Status button gets a dot when anything is down or degraded.

   Timers: each module owns exactly ONE setTimeout chain (see loop()). It is re-armed only after a
   pass finishes (passes never stack), never armed while the tab is hidden, cleared on re-init/stop,
   and visibilitychange brings it back.
   Security: remote text only via textContent (NT.el); every href via NT.link / NT.safeUrl; no
   innerHTML anywhere (Trusted Types is enforced); styles only via classes and CSSOM custom props. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const MIN = 60e3;

  /* ───────── shared helpers ───────── */
  const reducedMotion = () =>
    document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sectionOn = (name) => NT.get("sections." + name) !== false;
  const clip = (s, n) => {
    s = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  };
  const isTimeout = (e) => !!e && (e.name === "TimeoutError" || e.name === "AbortError");
  /* Probes never read the body: cancel it so the connection is released at once. */
  const drain = (r) => { if (r && r.body) r.body.cancel().catch(() => {}); };
  const plural = (n, w, ws) => `${n} ${n === 1 ? w : ws || w + "s"}`;
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const pick = (arr, seed) => arr[hash(seed) % arr.length];
  const stamp = (t) => {
    const d = new Date(t);
    const day = d.toDateString() === new Date().toDateString() ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " ";
    return day + NT.fmtTime(d);
  };
  /* "2m" labels (and "checked 2m ago" with data-long) that re-render in place: elements carry data-t. */
  const agoLong = (t) => { const a = NT.ago(t); return a === "now" ? "just now" : a ? a + " ago" : ""; };
  function agoEl(t, cls, pre, long) {
    const n = el("span", cls);
    n.dataset.t = t;
    if (pre) n.dataset.pre = pre;
    if (long) n.dataset.long = "1";
    n.textContent = (pre || "") + (long ? agoLong(t) : NT.ago(t));
    return n;
  }
  const tickAgo = (root) => {
    if (!root) return;
    for (const n of root.querySelectorAll("[data-t]")) {
      const t = Number(n.dataset.t);
      n.textContent = (n.dataset.pre || "") + (n.dataset.long ? agoLong(t) : NT.ago(t));
    }
  };

  /* 2–3 letter tags for the rails: "My Blog" → MB, GitHub → GH, Portfolio → PF,
     Cloudflare → CF (first letter + first consonant of the word's second half). */
  function abbr(name) {
    const words = String(name || "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
    const w = words[0];
    if (w.length <= 3) return w.toUpperCase();
    const cap = /\p{Ll}/u.test(w) && w.slice(1).match(/\p{Lu}/u);
    if (cap) return (w[0] + cap[0]).toUpperCase();
    const rest = w.slice(Math.floor(w.length / 2));
    const c = rest.match(/[^aeiou\d]/i);
    return (w[0] + (c ? c[0] : rest[0])).toUpperCase();
  }
  function abbrAll(names) {
    const out = names.map(abbr), seen = new Map();
    return out.map((a, i) => {
      if (!seen.has(a)) { seen.set(a, 1); return a; }
      const n = seen.get(a) + 1;
      seen.set(a, n);
      const three = String(names[i] || "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 3).toUpperCase();
      return three && !out.includes(three) ? three : a.slice(0, 2) + n;
    });
  }

  /* One timer per module. run(why) is de-duplicated: while a pass is running, other calls just wait
     for it; "config"/"refresh" queue exactly one more pass. why: init | timer | visible | config | refresh */
  const loops = [];
  function loop(name, period, fn) {
    const L = { active: false, timer: 0, busy: null, again: null };
    const disarm = () => { clearTimeout(L.timer); L.timer = 0; };
    L.arm = () => {
      disarm();
      if (L.active && !document.hidden) L.timer = setTimeout(() => L.run("timer"), period);
    };
    L.run = (why) => {
      if (!L.active) return Promise.resolve();
      if (L.busy) {
        if (why === "config" || why === "refresh") L.again = why;
        return L.busy;
      }
      disarm();
      if (why === "timer" && document.hidden) return Promise.resolve();
      L.busy = (async () => {
        try { await fn(why); } catch (e) { console.warn(name, e); }
        L.busy = null;
        const next = L.again;
        L.again = null;
        if (next && L.active) return L.run(next);
        L.arm();
      })();
      return L.busy;
    };
    /* a pass still running from before a stop() belongs to the old view: queue a fresh one */
    L.start = () => { L.active = true; if (L.busy) L.again = "init"; return L.run("init"); };
    L.stop = () => { L.active = false; L.again = null; disarm(); };
    L.pause = disarm;
    loops.push(L);
    return L;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hidePop(true);
    for (const L of loops) if (document.hidden) L.pause(); else L.run("visible");
  });

  /* NT.cached, plus: a cached copy for another config (valid() false) or a forced pass is marked
     stale first, so it is refetched even if NT.force was already reset by the time we run. */
  function cachedLoad(key, ttl, valid, load, render, force) {
    const c = NT.store.get("c." + key);
    if (c && (force || !valid(c.v))) NT.store.set("c." + key, { t: 0, v: c.v });
    return NT.cached(key, ttl, load, render);
  }

  /* 40-tick history strip (oldest left). entries: [{ t, s, ms, code }] */
  const HIST = 40;
  const P_WORD = { up: "Up", slow: "Slow", warn: "Error", down: "Down" };
  const fmtCode = (c) => (c === "" || c == null ? "—" : String(c));
  const fmtPct = (f) => (f >= 1 ? "100%" : (Math.floor(f * 1000) / 10).toFixed(1) + "%");
  const tickLabel = (e) => [stamp(e.t), P_WORD[e.s], e.code ? e.code : "", e.ms != null ? e.ms + " ms" : ""].filter(Boolean).join(" · ");
  function makeTicks(titles) {
    const ticks = el("span", "mon-ticks");
    ticks.setAttribute("aria-hidden", "true");
    for (let k = 0; k < HIST; k++) { const b = el("i"); b.style.setProperty("--i", k); ticks.append(b); }
    ticks.dataset.titles = titles ? "1" : "";
    return ticks;
  }
  function paintTicks(ticks, entries) {
    const off = HIST - entries.length;
    for (let k = 0; k < HIST; k++) {
      const b = ticks.children[k], e = entries[k - off];
      if (e) { b.dataset.s = e.s; if (ticks.dataset.titles) b.title = tickLabel(e); }
      else { delete b.dataset.s; b.removeAttribute("title"); }
    }
  }
  const uptime = (entries) => {
    const n = entries.length, ok = entries.filter((e) => e.s === "up" || e.s === "slow").length;
    return n ? fmtPct(ok / n) : "—";
  };

  /* ═════════ rails: status tabs on the screen edges ═════════ */
  const RAIL = { left: NT.$("rail-left"), right: NT.$("rail-right") };
  const G_ORDER = { sites: 0, sys: 1, dev: 2 };
  const SPEC = new WeakMap(); // rail item → its current spec (label, state, detail builder…)

  function railGroup(key, side, label, aria) {
    const rail = RAIL[side];
    if (!rail) return null;
    let g = rail.querySelector(`.rgroup[data-g="${key}"]`);
    if (g) return g;
    g = el("div", "rgroup");
    g.dataset.g = key;
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", aria);
    const lab = el("span", "rgroup-label", label);
    lab.setAttribute("aria-hidden", "true");
    g.append(lab, el("div", "rgroup-items"));
    const after = [...rail.children].find((c) => (G_ORDER[c.dataset.g] ?? 9) > G_ORDER[key]);
    rail.insertBefore(g, after || null);
    return g;
  }
  function dropGroup(key) {
    for (const rail of Object.values(RAIL)) {
      const g = rail && rail.querySelector(`.rgroup[data-g="${key}"]`);
      if (!g) continue;
      if (popFor && g.contains(popFor)) hidePop(true);
      g.remove();
      countRail(rail);
    }
  }
  /* --n lets the CSS shrink the notches when a rail holds many items, so it always fits. */
  const countRail = (rail) => { if (rail) rail.style.setProperty("--n", Math.max(1, rail.querySelectorAll(".rtab").length)); };

  /* spec: { key, label, s: live|warn|bad|idle, stale?, dim?, href? | open? (sheet id), aria, detail() → Node[] } */
  function syncItems(g, side, specs) {
    if (!g) return;
    const box = g.querySelector(".rgroup-items");
    const old = new Map([...box.children].map((n) => [n.dataset.k, n]));
    const out = [];
    specs.forEach((sp, i) => {
      const href = sp.href ? NT.safeUrl(sp.href) : null;
      if (sp.href && !href) return;
      let n = old.get(sp.key);
      const fits = n && (href ? n.tagName === "A" && n.getAttribute("href") === href : n.tagName === "BUTTON");
      if (!fits) {
        n = href ? NT.link(href, "rtab") : el("button", "rtab");
        if (!href) n.type = "button";
        n.dataset.k = sp.key;
        const notch = el("span", "rtab-notch");
        notch.setAttribute("aria-hidden", "true");
        const lab = el("span", "rtab-key");
        lab.setAttribute("aria-hidden", "true");
        n.append(notch, lab);
      }
      n.style.setProperty("--i", i);
      n.dataset.s = sp.s;
      n.classList.toggle("stale", !!sp.stale);
      n.classList.toggle("dim", !!sp.dim);
      if (sp.open) n.dataset.sheetOpen = sp.open; else delete n.dataset.sheetOpen;
      n.lastChild.textContent = sp.label;
      n.setAttribute("aria-label", sp.aria);
      SPEC.set(n, { ...sp, side });
      out.push(n);
    });
    const same = out.length === box.children.length && out.every((n, i) => box.children[i] === n);
    if (!same) {
      if (popFor && box.contains(popFor) && !out.includes(popFor)) hidePop(true);
      box.replaceChildren(...out);
    }
    countRail(RAIL[side]);
    if (popFor && out.includes(popFor)) fillPop();
  }

  /* ───────── the popover (one, shared) ───────── */
  const pop = el("div", "rpop");
  pop.id = "rail-pop";
  pop.setAttribute("role", "tooltip");
  pop.hidden = true;
  document.body.append(pop);
  let popFor = null, hideT = 0, muted = null;

  function fillPop() {
    const sp = popFor && SPEC.get(popFor);
    if (!sp) return;
    pop.dataset.s = sp.s;
    pop.dataset.side = sp.side;
    pop.replaceChildren(...sp.detail());
    place();
  }
  /* Beside the item, its header level with the notch; flips up near the bottom, clamped on screen. */
  function place() {
    if (!popFor || pop.hidden) return;
    const r = popFor.getBoundingClientRect();
    const nr = popFor.firstChild.getBoundingClientRect();
    const M = 12, GAP = 12, H = window.innerHeight;
    const ph = pop.offsetHeight;
    const anchor = nr.top + nr.height / 2;
    let top = anchor - 20, flip = false;
    if (top + ph > H - M) { top = anchor + 20 - ph; flip = true; }
    top = Math.max(M, Math.min(top, H - ph - M));
    pop.style.top = Math.round(top) + "px";
    if (pop.dataset.side === "left") { pop.style.left = Math.round(r.right + GAP) + "px"; pop.style.right = "auto"; }
    else { pop.style.right = Math.round(window.innerWidth - r.left + GAP) + "px"; pop.style.left = "auto"; }
    pop.classList.toggle("flip", flip);
    pop.style.setProperty("--ay", Math.round(Math.max(14, Math.min(anchor - top, ph - 14))) + "px");
  }
  function showPop(n) {
    if (!n || n === muted || !SPEC.get(n)) return;
    clearTimeout(hideT);
    if (popFor !== n) {
      if (popFor) popFor.removeAttribute("aria-describedby");
      popFor = n;
      n.setAttribute("aria-describedby", pop.id);
    }
    const wasHidden = pop.hidden;
    pop.hidden = false;
    fillPop();
    if (wasHidden) { pop.classList.remove("show"); void pop.offsetWidth; }
    pop.classList.add("show");
  }
  function hidePop(now) {
    clearTimeout(hideT);
    const go = () => {
      if (popFor) popFor.removeAttribute("aria-describedby");
      popFor = null;
      pop.classList.remove("show");
      hideT = setTimeout(() => { if (!popFor) pop.hidden = true; }, reducedMotion() ? 0 : 220);
    };
    if (now) go(); else hideT = setTimeout(go, 140);
  }
  for (const rail of Object.values(RAIL)) {
    if (!rail) continue;
    rail.addEventListener("mouseover", (e) => { const n = e.target.closest(".rtab"); if (n) showPop(n); });
    rail.addEventListener("mouseout", (e) => {
      const n = e.target.closest(".rtab");
      if (!n || n.contains(e.relatedTarget) || pop.contains(e.relatedTarget)) return;
      if (muted === n) muted = null;
      if (document.activeElement !== n) hidePop();
    });
    rail.addEventListener("focusin", (e) => { const n = e.target.closest(".rtab"); if (n) showPop(n); });
    rail.addEventListener("focusout", (e) => { if (!rail.contains(e.relatedTarget)) { muted = null; hidePop(); } });
  }
  pop.addEventListener("mouseenter", () => { if (popFor) clearTimeout(hideT); });
  pop.addEventListener("mouseleave", (e) => { if (popFor && !popFor.contains(e.relatedTarget) && document.activeElement !== popFor) hidePop(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !popFor || pop.hidden) return;
    muted = popFor; // stays closed until the pointer or focus leaves this item
    hidePop(true);
    e.preventDefault(); // so app.js doesn't also treat this Esc as "leave pin editing"
  });
  window.addEventListener("resize", () => hidePop(true));
  window.addEventListener("blur", () => hidePop(true));

  /* Popover body. o: { title, word, sub, stats: [[k, v, s?]], ticks: entries, notes: [], t, mood } */
  function detail(o) {
    const out = [];
    const head = el("div", "rp-head");
    head.append(el("span", "rp-name", o.title), el("span", "rp-word", o.word));
    out.push(head);
    if (o.sub) out.push(el("div", "rp-sub", o.sub));
    if (o.stats && o.stats.length) {
      const st = el("div", "rp-stats");
      for (const [k, v, s] of o.stats) {
        const cell = el("div", "rp-stat");
        const val = el("span", "rp-v", v);
        if (s) val.dataset.s = s;
        cell.append(el("span", "rp-k", k), val);
        st.append(cell);
      }
      out.push(st);
    }
    if (o.ticks) {
      const ticks = makeTicks(false);
      paintTicks(ticks, o.ticks);
      out.push(ticks);
    }
    for (const n of o.notes || []) if (n) out.push(el("p", "rp-note", n));
    const foot = el("div", "rp-foot");
    if (o.t) foot.append(agoEl(o.t, "rp-ago", "checked ", true));
    if (o.mood) foot.append(el("span", "rp-mood", o.mood));
    if (foot.childNodes.length) out.push(foot);
    return out;
  }

  /* ═════════ the status sheet: header + Sites | Services / Localhost ═════════ */
  const statusRoot = NT.$("status");
  const SH = {};
  function block(section, title, cls) {
    const root = el("section", "mon-block " + cls);
    root.dataset.section = section; // app.js hides it with the section
    root.hidden = !sectionOn(section);
    const head = el("div", "mon-bhead");
    const count = el("span", "mono label mon-count");
    head.append(el("h3", "mono label", title), count);
    const body = el("div", "mon-bbody");
    root.append(head, body);
    return { root, count, body };
  }
  if (statusRoot) {
    const head = el("header", "mon-head");
    SH.mood = el("p", "mon-mood", "Taking the pulse…");
    SH.mood.setAttribute("aria-live", "polite");
    SH.stats = el("p", "mon-stats");
    const lead = el("div", "mon-lead");
    lead.append(el("h2", "mon-title", "Status"), SH.mood);
    head.append(lead, SH.stats);
    SH.sites = block("projects", "Sites", "mon-sites");
    SH.svcs = block("services", "Services", "mon-svcs");
    SH.ports = block("localhost", "Localhost", "mon-ports");
    const side = el("div", "mon-side");
    side.append(SH.svcs.root, SH.ports.root);
    const grid = el("div", "mon-grid");
    grid.append(SH.sites.root, side);
    statusRoot.replaceChildren(head, grid);
  }
  function setCount(b, text, s) {
    if (!b) return;
    b.count.textContent = text || "";
    if (s) b.count.dataset.s = s; else delete b.count.dataset.s;
  }

  /* ═════════ projects — live sites up / down ═════════ */
  const P = { loop: null, list: [], rows: null, sig: "", fresh: null, last: 0, painted: false, view: [] };
  const P_EVERY = 5 * MIN, P_SLOW = 2000, P_TIMEOUT = 10000, H_KEY = "hist.projects", P_STALE = 30 * MIN;
  const P_STATES = ["up", "slow", "warn", "down"];
  const P_RAIL = { up: "live", slow: "warn", warn: "warn", down: "bad" };
  const P_DOT = { up: "ok", slow: "warn", warn: "warn", down: "bad" };
  const P_MOOD = {
    up: ["Breathing fine.", "Humming along.", "Alive and well.", "Green across the board."],
    slow: ["Up, but dawdling.", "Taking the scenic route."],
    warn: ["Answering, but not happily.", "Up, with complaints."],
    down: ["Not picking up.", "Gone quiet."],
  };

  function projectList() {
    const raw = NT.get("projects"), seen = new Set();
    return (Array.isArray(raw) ? raw : []).map((p) => {
      const url = p && NT.safeUrl(p.url);
      if (!url || seen.has(url)) return null;
      seen.add(url);
      return { name: clip(p.name, 60) || NT.hostOf(url), url };
    }).filter(Boolean).slice(0, 24);
  }
  const hostPath = (u) => { try { const x = new URL(u); return NT.hostOf(u) + (x.pathname === "/" ? "" : x.pathname); } catch { return u; } };

  async function lacksAccess(url) {
    if (!NT.isExt || !chrome.permissions || !chrome.permissions.contains) return true;
    const origin = NT.originPattern(url);
    try { return !origin || !(await chrome.permissions.contains({ origins: [origin] })); } catch { return true; }
  }
  /* Raw fetch, not NT.fetchText: we need the status code and the time to response headers, and we
     never read the body (drain() cancels it). Same hardening as core: URL already vetted by
     NT.safeUrl, no cookies, no referrer, no HTTP cache, hard timeout. */
  const getHeaders = (url, mode) => fetch(url, {
    method: "GET", mode, redirect: "follow",
    credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
    signal: AbortSignal.timeout(P_TIMEOUT),
  });
  async function probeSite(rawUrl) {
    const url = NT.safeUrl(rawUrl);
    if (!url) return { t: Date.now(), s: "down", code: "", ms: null, why: "Blocked URL" };
    let t0 = performance.now();
    try {
      const r = await getHeaders(url, "cors");
      const ms = Math.round(performance.now() - t0);
      drain(r);
      const code = r.status;
      const s = code >= 500 ? "down" : code >= 400 ? "warn" : ms >= P_SLOW ? "slow" : "up";
      const to = r.redirected ? NT.hostOf(r.url) : "";
      return { t: Date.now(), s, code, ms, to: to !== NT.hostOf(url) ? to : "" };
    } catch (e) {
      if (isTimeout(e)) return { t: Date.now(), s: "down", code: "", ms: null, why: "Timed out after 10 s" };
      /* A cors-mode fetch also throws when the extension lacks host access (a site added in Settings
         without granting it, or a redirect to a host we have no access to). An opaque no-cors
         response still proves the server answered; we just can't see the status code. */
      const noAccess = await lacksAccess(url);
      t0 = performance.now();
      try {
        const r = await getHeaders(url, "no-cors");
        const ms = Math.round(performance.now() - t0);
        drain(r);
        return {
          t: Date.now(), s: ms >= P_SLOW ? "slow" : "up", code: "", ms,
          why: noAccess ? "Reachable. Allow this site in Settings to see its status code." : "Reachable (status code hidden by a cross-site redirect).",
        };
      } catch (e2) {
        return { t: Date.now(), s: "down", code: "", ms: null, why: isTimeout(e2) ? "Timed out after 10 s" : "Unreachable" };
      }
    }
  }

  /* history: { [url]: [{ t, s, ms, code }] } — last 40 checks per site */
  const validEntry = (e) => !!e && typeof e === "object" && Number.isFinite(e.t) && P_STATES.includes(e.s);
  function readHist() {
    const h = NT.store.get(H_KEY, {});
    return h && typeof h === "object" && !Array.isArray(h) ? h : {};
  }
  const histFor = (h, url) => (Array.isArray(h[url]) ? h[url].filter(validEntry).slice(-HIST) : []);
  /* Several open tabs check on their own: within a minute, an unchanged state replaces the previous
     tick instead of adding one. Sites no longer configured are dropped. */
  function record(results) {
    const h = readHist(), out = {};
    for (const p of P.list) {
      const arr = histFor(h, p.url), r = results.get(p.url);
      if (r) {
        const e = { t: r.t, s: r.s, ms: r.ms, code: r.code };
        const prev = arr[arr.length - 1];
        if (prev && prev.s === e.s && e.t - prev.t < MIN) arr[arr.length - 1] = e;
        else arr.push(e);
      }
      out[p.url] = arr.slice(-HIST);
    }
    NT.store.set(H_KEY, out);
  }

  /* cur = this tab's fresh result (live) or the last recorded one. */
  function projectView() {
    const h = readHist();
    return P.list.map((p) => {
      const entries = histFor(h, p.url);
      const fresh = (P.fresh && P.fresh.get(p.url)) || null;
      return { p, entries, cur: fresh || entries[entries.length - 1] || null, live: !!fresh };
    });
  }

  /* ── rail ── */
  function projectDetail(v) {
    const { p, cur, live, entries } = v;
    const stats = [
      ["Code", cur ? fmtCode(cur.code) : "—", cur && cur.s !== "up" && cur.s !== "slow" ? P_RAIL[cur.s] : ""],
      ["Latency", cur && cur.ms != null ? cur.ms + " ms" : "—", cur && cur.s === "slow" ? "warn" : ""],
      ["Uptime", uptime(entries)],
    ];
    return detail({
      title: p.name,
      word: cur ? P_WORD[cur.s] : "Checking",
      sub: hostPath(p.url),
      stats,
      ticks: entries,
      notes: [cur && cur.to ? "Redirects to " + cur.to : "", cur && cur.why ? cur.why : ""],
      t: cur ? cur.t : 0,
      mood: !cur ? "Taking its pulse…" : !live ? "Last known state. A fresh check is on its way." : pick(P_MOOD[cur.s], p.name + cur.t),
    });
  }
  function paintProjectRail(view) {
    if (!view.length) { dropGroup("sites"); return; }
    const g = railGroup("sites", "left", "Sites", "Your sites");
    const tags = abbrAll(view.map((v) => v.p.name));
    syncItems(g, "left", view.map((v, i) => {
      const { p, cur, live } = v;
      const known = cur && (live || Date.now() - cur.t < P_STALE);
      const word = cur ? P_WORD[cur.s].toLowerCase() : "not checked yet";
      return {
        key: p.url, href: p.url, label: tags[i],
        s: known ? P_RAIL[cur.s] : "idle", stale: known && !live,
        aria: `${p.name}: ${word}${cur && cur.ms != null ? `, ${cur.ms} ms` : ""}. Open ${NT.hostOf(p.url)}`,
        detail: () => projectDetail(v),
      };
    }));
  }

  /* ── sheet ── */
  function siteRow(p, i) {
    const a = NT.link(p.url, "row mon-site");
    a.style.setProperty("--i", i);
    const dot = el("span", "dot");
    dot.dataset.s = "idle";
    const who = el("span", "mon-who");
    who.append(el("span", "mon-name", p.name), el("span", "mon-host", hostPath(p.url)));
    const ticks = makeTicks(true);
    const pct = el("span", "mon-num mon-pct", "—");
    const code = el("span", "mon-num mon-code", "—");
    const ms = el("span", "mon-num mon-ms", "—");
    const ago = el("span", "mon-num mon-ago", "");
    a.append(dot, who, ticks, pct, code, ms, ago);
    return { p, a, dot, ticks, pct, code, ms, ago };
  }
  function paintSiteRow(R, v) {
    const { cur, live, entries } = v;
    R.dot.dataset.s = cur && live ? P_DOT[cur.s] : "idle";
    if (cur) {
      R.ms.dataset.s = cur.s;
      R.ms.textContent = cur.s === "down" ? "down" : cur.ms != null ? cur.ms + " ms" : "—";
      R.code.textContent = fmtCode(cur.code);
      R.code.dataset.s = cur.s;
      R.ago.dataset.t = cur.t;
      R.ago.textContent = NT.ago(cur.t);
    }
    paintTicks(R.ticks, entries);
    R.pct.textContent = uptime(entries);
    R.pct.title = entries.length ? `Uptime over the last ${plural(entries.length, "check")}` : "";
    const state = cur ? P_WORD[cur.s] + (live ? "" : " (last check)") : "Not checked yet";
    const bits = cur ? [fmtCode(cur.code), cur.ms != null ? cur.ms + " ms" : "", "checked " + stamp(cur.t)].filter(Boolean) : [];
    R.a.title = [`${R.p.name} — ${R.p.url}`, [state, ...bits].join(" · "), cur && cur.to ? "Redirects to " + cur.to : "", cur && cur.why ? cur.why : ""].filter(Boolean).join("\n");
    R.a.setAttribute("aria-label", `${R.p.name}: ${state}${cur && cur.ms != null ? `, ${cur.ms} ms` : ""}${entries.length ? `, uptime ${R.pct.textContent}` : ""}`);
  }
  function paintProjectSheet(view) {
    const b = SH.sites;
    if (!b) return;
    if (!view.length) {
      P.rows = null; P.sig = "";
      NT.empty(b.body, "Add projects in Settings to watch your live sites.");
      setCount(b, "");
      return;
    }
    const sig = JSON.stringify(P.list);
    if (sig !== P.sig || !P.rows) {
      if (!P.fresh && !view.some((v) => v.entries.length)) {
        if (!b.body.querySelector(".sk")) NT.skeleton(b.body, view.length);
        P.rows = null; P.sig = "";
        setCount(b, `—/${view.length} up`);
        return;
      }
      P.rows = P.list.map(siteRow);
      const cols = el("div", "mon-cols");
      cols.setAttribute("aria-hidden", "true");
      ["", "Site", `Last ${HIST} checks`, "Uptime", "Code", "Latency", ""].forEach((t) => cols.append(el("span", null, t)));
      const list = el("div", "list mon-site-list");
      list.classList.toggle("settled", P.painted); // rows rise in only the first time
      list.append(...P.rows.map((R) => R.a));
      b.body.replaceChildren(cols, list);
      P.sig = sig;
    }
    P.painted = true;
    let up = 0, worst = "";
    P.rows.forEach((R, i) => {
      const v = view[i];
      paintSiteRow(R, v);
      if (!v.live) return;
      if (v.cur.s === "up" || v.cur.s === "slow") up++;
      if (v.cur.s === "down") worst = "bad";
      else if (v.cur.s !== "up" && worst !== "bad") worst = "warn";
    });
    setCount(b, P.fresh ? `${up}/${view.length} up` : `—/${view.length} up`, P.fresh ? worst : "");
  }

  function paintProjects() {
    P.view = projectView();
    paintProjectRail(P.view);
    paintProjectSheet(P.view);
    updateStatus();
  }

  function reportProjects() {
    const all = P.list.map((p) => {
      const r = P.fresh.get(p.url) || {};
      // code: HTTP status; "—" when reachable but hidden (opaque no-cors); null when down without one
      const code = r.code === "" || r.code == null ? (r.s === "up" || r.s === "slow" ? "—" : null) : r.code;
      return { name: p.name, url: p.url, state: r.s || "down", code, ms: r.ms ?? null };
    });
    NT.report("projects", { all, down: all.filter((x) => x.state === "warn" || x.state === "down") });
  }

  async function runProjects(why) {
    P.list = projectList();
    if (!P.list.length) {
      paintProjects();
      if (!P.fresh || P.fresh.size) { P.fresh = new Map(); NT.report("projects", { all: [], down: [] }); updateStatus(); }
      return;
    }
    const age = Date.now() - P.last;
    const due = !P.last || why === "init" || why === "config" || why === "refresh" || age >= (why === "visible" ? MIN : P_EVERY);
    if (!due) { tickAgo(SH.sites && SH.sites.body); tickAgo(pop); return; } // 60 s heartbeat: just age the labels
    const list = P.list, cfg = JSON.stringify(list);
    const results = await Promise.all(list.map((p) => probeSite(p.url)));
    if (JSON.stringify(projectList()) !== cfg || !P.loop.active) return; // settings changed mid-check; a new pass is queued
    P.fresh = new Map(list.map((p, i) => [p.url, results[i]]));
    P.last = Date.now();
    record(P.fresh);
    paintProjects();
    reportProjects();
  }

  function initProjects() {
    if (P.loop.active) return P.loop.busy || undefined; // already running
    P.rows = null; P.sig = ""; P.fresh = null; P.last = 0; P.painted = false;
    P.list = projectList();
    paintProjects();
    return P.loop.start();
  }

  /* ═════════ services — Statuspage.io ═════════ */
  const S = { loop: null, list: [], data: null, failed: false, sig: "", painted: false };
  const S_TTL = 3 * MIN;
  const S_LEVEL = { none: "ok", minor: "warn", maintenance: "warn", major: "bad", critical: "bad", unknown: "idle" };
  const S_RAIL = { ok: "live", warn: "warn", bad: "bad", idle: "idle" };
  const S_SHORT = { none: "OK", minor: "Degraded", maintenance: "Maintenance", major: "Major outage", critical: "Outage", unknown: "Unknown" };
  const S_MOOD = {
    ok: ["Nothing on fire.", "Smooth sailing.", "Quiet on this front."],
    warn: ["Wobbling a little.", "Someone's poking at it."],
    bad: ["Somebody's having a day.", "Rough one over there."],
    idle: ["Couldn't read its status page."],
  };

  function serviceList() {
    const raw = NT.get("services");
    return (Array.isArray(raw) ? raw : []).map((s) => {
      const safe = s && NT.safeUrl(s.url);
      if (!safe) return null;
      const u = new URL(safe);
      u.search = ""; u.hash = "";
      const base = u.href.replace(/\/+$/, "");
      return { name: clip(s.name, 40) || NT.hostOf(base), base };
    }).filter(Boolean).slice(0, 24);
  }
  const cfgSig = (list) => JSON.stringify(list);

  async function loadServices(list) {
    const out = await Promise.all(list.map(async ({ name, base }) => {
      try {
        const j = await NT.fetchJSON(base + "/api/v2/status.json", { timeout: 8000, maxBytes: 500_000 });
        const st = j && typeof j === "object" ? j.status : null;
        const ind = st && typeof st.indicator === "string" && Object.hasOwn(S_LEVEL, st.indicator) ? st.indicator : "unknown";
        const desc = clip(st && st.description, 90) || (ind === "none" ? "All systems operational" : "Unknown");
        return { name, base, ind, desc };
      } catch { return { name, base, ind: "unknown", desc: "Unreachable" }; }
    }));
    // all failed (offline?): throw so NT.cached keeps the last good copy instead of caching nothing
    if (out.every((s) => s.desc === "Unreachable")) throw new Error("status pages unreachable");
    return { cfg: cfgSig(list), list: out, at: Date.now() };
  }

  /* rail: every configured service, coloured once we know */
  function paintServiceRail() {
    if (!S.list.length) { dropGroup("sys"); return; }
    const g = railGroup("sys", "right", "Sys", "Services");
    const known = S.data && S.data.cfg === cfgSig(S.list) ? S.data : null;
    const tags = abbrAll(S.list.map((s) => s.name));
    syncItems(g, "right", S.list.map((svc, i) => {
      const d = known && known.list.find((x) => x.base === svc.base);
      const lvl = d ? S_LEVEL[d.ind] || "idle" : "idle";
      const word = d ? S_SHORT[d.ind] || "Unknown" : S.failed ? "Unknown" : "Checking";
      return {
        key: svc.base, href: svc.base, label: tags[i], s: S_RAIL[lvl],
        aria: `${svc.name}: ${d ? d.desc : word}. Open status page`,
        detail: () => detail({
          title: svc.name, word, sub: NT.hostOf(svc.base),
          notes: [d ? d.desc : S.failed ? "Couldn't reach the status page. Retrying every few minutes." : ""],
          t: d && Number.isFinite(known.at) ? known.at : 0,
          mood: d ? pick(S_MOOD[lvl], svc.name + d.ind + new Date().toDateString()) : S.failed ? "" : "Asking politely…",
        }),
      };
    }));
  }

  function paintServices(v, list) {
    if (!v || v.cfg !== cfgSig(list) || !Array.isArray(v.list)) return; // other config: ignore
    S.data = v;
    S.failed = false;
    const sig = JSON.stringify(v.list.map((s) => [s.name, s.ind, s.desc]));
    paintServiceRail();
    if (sig !== S.sig) {
      S.sig = sig;
      const b = SH.svcs;
      if (b) {
        const rows = v.list.map((s, i) => {
          const lvl = S_LEVEL[s.ind] || "idle";
          const a = NT.link(s.base, "row mon-svc");
          a.style.setProperty("--i", i);
          const dot = el("span", "dot");
          dot.dataset.s = lvl;
          const who = el("span", "mon-who");
          who.append(el("span", "mon-name", s.name));
          if (lvl !== "ok") who.append(el("span", "mon-host", s.desc));
          const state = el("span", "mon-state", S_SHORT[s.ind] || s.desc);
          state.dataset.s = lvl;
          a.append(dot, who, state);
          a.title = `${s.name}: ${s.desc}`;
          return a;
        });
        const listEl = el("div", "list");
        listEl.classList.toggle("settled", S.painted);
        listEl.append(...rows);
        b.body.replaceChildren(listEl);
        S.painted = true;
      }
      const bad = v.list.filter((s) => S_LEVEL[s.ind] === "warn" || S_LEVEL[s.ind] === "bad");
      const okN = v.list.filter((s) => s.ind === "none").length;
      setCount(b,
        bad.length ? plural(bad.length, "issue") : `${okN}/${v.list.length} ok`,
        bad.some((s) => S_LEVEL[s.ind] === "bad") ? "bad" : bad.length ? "warn" : "");
      NT.report("services", { bad: bad.map((s) => ({ name: s.name, desc: s.desc, level: S_LEVEL[s.ind] })) });
    }
    updateStatus();
  }

  async function runServices(why) {
    const list = serviceList(), cfg = cfgSig(list);
    S.list = list;
    if (!list.length) {
      S.data = { cfg, list: [], at: Date.now() }; S.failed = false; S.sig = "";
      if (SH.svcs) { NT.empty(SH.svcs.body, "Add Statuspage sites in Settings."); setCount(SH.svcs, ""); }
      paintServiceRail();
      NT.report("services", { bad: [] });
      updateStatus();
      return;
    }
    if (S.data && S.data.cfg !== cfg) { S.data = null; S.sig = ""; }
    if (!S.data && SH.svcs && !SH.svcs.body.querySelector(".sk")) NT.skeleton(SH.svcs.body, list.length);
    paintServiceRail();
    const force = why === "refresh" || why === "config";
    await cachedLoad("mon.services", S_TTL, (v) => !!v && v.cfg === cfg, () => loadServices(list), (v) => paintServices(v, list), force);
    if (!S.data && cfgSig(serviceList()) === cfg && S.loop.active) {
      S.failed = true; S.sig = "";
      if (SH.svcs) { NT.empty(SH.svcs.body, "Couldn't reach the status pages. Retrying every few minutes."); setCount(SH.svcs, ""); }
      paintServiceRail();
      updateStatus();
    }
  }

  function initServices() {
    if (S.loop.active) return S.loop.busy || undefined; // already running
    S.data = null; S.failed = false; S.sig = ""; S.painted = false;
    S.list = serviceList();
    if (S.list.length && SH.svcs) NT.skeleton(SH.svcs.body, S.list.length);
    paintServiceRail();
    updateStatus();
    return S.loop.start();
  }

  /* ═════════ localhost — dev servers ═════════ */
  const LH = { loop: null, ports: [], up: null, at: 0, sig: "", rsig: "" };
  const LH_EVERY = 10e3, LH_TIMEOUT = 1500, LH_KEY = "mon.ports";
  const LH_MOOD = ["Something's cooking.", "Dev server awake.", "Hot-reloading, probably.", "Listening."];
  function portList() {
    const raw = NT.get("ports");
    return [...new Set((Array.isArray(raw) ? raw : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535))].slice(0, 24);
  }
  /* Anything that answers counts as running: any status, an opaque redirect, an opaque response.
     Only a rejected fetch (connection refused, timeout) means idle. Bodies are never read.
     In the extension we hold host access to http://localhost/*, so a cors-mode fetch works and
     redirect "manual" keeps a dev server from bouncing us anywhere. Outside it (or if that fails on
     CORS) fall back to no-cors, which only allows redirect "follow" — its response is opaque, so a
     redirect can't leak anything back to us. */
  const PROBE_BASE = { method: "GET", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };
  async function probePort(port) {
    const url = NT.safeUrl(`http://localhost:${port}/`);
    if (!url) return false;
    if (NT.isExt) {
      try {
        const r = await fetch(url, { ...PROBE_BASE, mode: "cors", redirect: "manual", signal: AbortSignal.timeout(LH_TIMEOUT) });
        drain(r);
        return true;
      } catch (e) {
        if (isTimeout(e)) return false;
        // TypeError: refused, or a CORS refusal — the no-cors probe below tells them apart
      }
    }
    try {
      const r = await fetch(url, { ...PROBE_BASE, mode: "no-cors", redirect: "follow", signal: AbortSignal.timeout(LH_TIMEOUT) });
      drain(r);
      return true;
    } catch { return false; }
  }

  function paintPortRail() {
    if (!LH.ports.length || !LH.up) { dropGroup("dev"); return; }
    const g = railGroup("dev", "right", "Dev", "Local dev servers");
    const watch = LH.ports.map((p) => ":" + p).join(" · ");
    const running = LH.ports.filter((p) => LH.up.has(p));
    const specs = running.map((p) => ({
      key: ":" + p, href: `http://localhost:${p}/`, label: ":" + p, s: "live",
      aria: `localhost:${p} is running. Open it`,
      detail: () => detail({
        title: `localhost:${p}`, word: "Running", sub: `http://localhost:${p}/`,
        notes: [`running on :${p} — open`],
        t: LH.at, mood: pick(LH_MOOD, p + new Date().toDateString()),
      }),
    }));
    if (!specs.length) {
      specs.push({
        key: "none", open: "status", label: "0 local", s: "idle", dim: true,
        aria: `No local dev servers running (watching ${watch}). Show status`,
        detail: () => detail({
          title: "No dev servers", word: "Idle", sub: "watching " + watch,
          notes: ["Start one and it shows up here within ten seconds."],
          t: LH.at, mood: "All quiet on localhost.",
        }),
      });
    }
    syncItems(g, "right", specs);
  }

  function paintPorts() {
    paintPortRail();
    const b = SH.ports;
    if (!b) return;
    const ports = LH.ports, up = LH.up;
    if (!ports.length) {
      LH.sig = "";
      NT.empty(b.body, "Add dev-server ports in Settings.");
      setCount(b, "");
      return;
    }
    const sig = JSON.stringify([ports, up ? [...up] : null]);
    if (sig === LH.sig) return;
    LH.sig = sig;
    const box = el("div", "chips mon-chips");
    box.append(...ports.map((p) => {
      const on = !!up && up.has(p);
      const chip = on ? NT.link(`http://localhost:${p}/`, "chip up") : el("span", up ? "chip" : "chip pending");
      chip.title = !up ? `Checking localhost:${p}…` : on ? `localhost:${p} is running — open` : `Nothing on localhost:${p}`;
      const dot = el("span", "dot");
      dot.dataset.s = on ? "ok" : "idle";
      chip.append(dot, ":" + p, el("span", "mon-chip-state", !up ? "…" : on ? "running" : "idle"));
      return chip;
    }));
    b.body.replaceChildren(box);
    setCount(b, up ? `${up.size}/${ports.length} running` : `—/${ports.length}`);
  }

  async function runPorts(why) {
    const ports = portList();
    LH.ports = ports;
    if (!ports.length) {
      LH.up = null;
      paintPorts();
      if (LH.rsig !== "[]") { LH.rsig = "[]"; NT.report("ports", { up: [], total: 0 }); }
      updateStatus();
      return;
    }
    if (why === "config") { LH.up = null; paintPorts(); }
    const res = await Promise.all(ports.map(probePort));
    if (JSON.stringify(portList()) !== JSON.stringify(ports) || !LH.loop.active) return; // changed mid-scan; a new pass is queued
    LH.up = new Set(ports.filter((_, i) => res[i]));
    LH.at = Date.now();
    NT.store.set("c." + LH_KEY, { t: LH.at, v: { ports, up: [...LH.up] } });
    paintPorts();
    const rsig = JSON.stringify([[...LH.up], ports.length]);
    if (rsig !== LH.rsig) { LH.rsig = rsig; NT.report("ports", { up: [...LH.up], total: ports.length }); }
    updateStatus();
  }

  function initLocalhost() {
    if (LH.loop.active) return LH.loop.busy || undefined; // already running
    LH.sig = ""; LH.rsig = ""; LH.up = null; LH.at = 0;
    LH.ports = portList();
    // a scan from the last minute (any tab) paints at once; the real scan follows in ~1 s
    const c = NT.store.get("c." + LH_KEY);
    if (c && c.v && Date.now() - c.t < MIN && JSON.stringify(c.v.ports) === JSON.stringify(LH.ports) && Array.isArray(c.v.up)) {
      LH.up = new Set(c.v.up.filter((p) => LH.ports.includes(p)));
      LH.at = c.t;
    }
    paintPorts();
    return LH.loop.start();
  }

  /* ═════════ summary line + dock badge ═════════ */
  function updateStatus() {
    const issues = [], stats = [];
    let pending = false, watched = 0;
    if (sectionOn("projects") && P.list.length) {
      watched++;
      if (!P.fresh) pending = true;
      else {
        let up = 0;
        for (const v of P.view) {
          const r = v.live ? v.cur : null;
          if (!r) continue;
          if (r.s === "up" || r.s === "slow") up++;
          if (r.s === "down") issues.push({ s: "bad", text: `${v.p.name} is down` });
          else if (r.s === "warn") issues.push({ s: "warn", text: `${v.p.name} answers ${r.code || "with an error"}` });
          else if (r.s === "slow") issues.push({ s: "warn", text: `${v.p.name} is slow` });
        }
        stats.push(`${up}/${P.list.length} sites up`);
      }
    }
    if (sectionOn("services") && S.list.length) {
      watched++;
      if (S.data && S.data.cfg === cfgSig(S.list)) {
        let ok = 0;
        for (const s of S.data.list) {
          const lvl = S_LEVEL[s.ind];
          if (lvl === "ok") ok++;
          if (lvl === "warn" || lvl === "bad") issues.push({ s: lvl, text: `${s.name}: ${S_SHORT[s.ind].toLowerCase()}` });
        }
        stats.push(`${ok}/${S.data.list.length} services ok`);
      } else if (S.failed) stats.push("status pages unreachable");
      else pending = true;
    }
    if (sectionOn("localhost") && LH.ports.length && LH.up) stats.push(`${LH.up.size} of ${plural(LH.ports.length, "port")} running`);
    const worst = issues.some((x) => x.s === "bad") ? "bad" : issues.length ? "warn" : "";

    if (SH.mood) {
      const mood = worst
        ? (issues.length === 1 ? issues[0].text + "." : `${issues.length} things need a look.`)
        : pending ? "Taking the pulse…"
          : !watched ? "Nothing to watch yet. Add sites and status pages in Settings."
            : pick(["All quiet. Everything's breathing.", "All green. Go build something.", "Nothing on fire."], new Date().toDateString());
      // write only on change: the mood line is a live region, don't re-announce it every 10 s
      if (SH.mood.textContent !== mood) SH.mood.textContent = mood;
      if (worst) SH.mood.dataset.s = worst; else delete SH.mood.dataset.s;
      const st = stats.join(" · ");
      if (SH.stats.textContent !== st) SH.stats.textContent = st;
    }

    const btn = document.querySelector('.dock-btn[data-sheet-open="status"]');
    if (!btn) return;
    let b = btn.querySelector(".badge");
    if (!worst) { if (b) b.remove(); btn.title = "Status (S)"; return; }
    if (!b) { b = el("span", "badge"); btn.append(b); }
    b.dataset.s = worst;
    const summary = issues.map((x) => x.text).join(", ");
    if (b.textContent !== ` — ${summary}`) b.replaceChildren(el("span", "sr-only", ` — ${summary}`));
    btn.title = `Status (S) — ${summary}`;
  }

  /* ═════════ github — open PRs + issues, recent activity ═════════ */
  const ghRoot = NT.$("github");
  const G = {
    loop: null, user: "", ui: null,
    open: null, ev: null, repos: null, osig: "", esig: "", rsig: "",
    errOpen: "", errEv: "", retryOpen: 0, retryEv: 0, painted: false,
  };
  const GH_USER = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
  const GH_REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
  const SHA = /^[0-9a-f]{7,40}$/i;
  const GH_TTL = 10 * MIN, GH_REPO_TTL = 3 * MIN, GH_COL_ROWS = 7, GH_ACT_ROWS = 5;
  const GH_REPOS = 4;                 // most recently pushed repos whose commits we read
  const GH_RECENT = 14 * 864e5;       // a push older than this isn't "recent"
  const ghUser = () => { const u = NT.get("github.user"); return typeof u === "string" ? u.trim() : ""; };
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
  const posInt = (x) => (Number.isInteger(x) && x > 0 ? x : null);
  const shortRepo = (full, user) => (full.toLowerCase().startsWith(user.toLowerCase() + "/") ? full.slice(user.length + 1) : full);

  const ICON = {
    pr: [["circle", { cx: 4.5, cy: 3.5, r: 1.7 }], ["circle", { cx: 4.5, cy: 12.5, r: 1.7 }], ["path", { d: "M4.5 5.2v5.6" }],
      ["circle", { cx: 11.5, cy: 12.5, r: 1.7 }], ["path", { d: "M11.5 10.8V6.5a2 2 0 0 0-2-2H7.2" }], ["path", { d: "M8.7 3 7.2 4.5 8.7 6" }]],
    issue: [["circle", { cx: 8, cy: 8, r: 6 }], ["circle", { cx: 8, cy: 8, r: 1.2, class: "fill" }]],
    talk: [["path", { d: "M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" }]],
    calm: [["circle", { cx: 12, cy: 12, r: 9 }], ["path", { d: "m8 12.3 2.7 2.7L16.2 9.5" }]],
  };

  /* One search item → { pr, draft, title, num, href, repo, t (updated), c (created), comments, labels, by } */
  function parseItem(it) {
    if (!it || typeof it !== "object") return null;
    const href = NT.safeUrl(it.html_url);
    if (!href || !href.startsWith("https://github.com/")) return null;
    const m = typeof it.repository_url === "string" ? it.repository_url.match(/^https:\/\/api\.github\.com\/repos\/([^/?#]+\/[^/?#]+)$/) : null;
    const repo = m && GH_REPO.test(m[1]) ? m[1] : "";
    const num = posInt(it.number);
    const title = clip(it.title, 200);
    if (!num || !title) return null;
    const t = Date.parse(it.updated_at), c = Date.parse(it.created_at);
    return {
      pr: !!it.pull_request, draft: it.draft === true, title, num, href, repo,
      t: Number.isFinite(t) ? t : 0, c: Number.isFinite(c) ? c : Number.isFinite(t) ? t : 0,
      comments: posInt(it.comments) || 0,
      labels: Array.isArray(it.labels) ? it.labels.map((l) => clip(l && l.name, 28)).filter(Boolean).slice(0, 8) : [],
      by: GH_USER.test((it.user && it.user.login) || "") ? it.user.login : "",
    };
  }
  const ghErr = (e) => {
    const m = String((e && e.message) || "");
    return /^(403|429)\b/.test(m) ? "rate" : /^(404|422)\b/.test(m) ? "404" : "net";
  };
  async function loadOpen(user) {
    try {
      const q = encodeURIComponent(`user:${user} is:open`);
      const j = await NT.fetchJSON(`https://api.github.com/search/issues?q=${q}&sort=updated&per_page=30`, { timeout: 9000, maxBytes: 2_000_000 });
      if (!j || typeof j !== "object" || !Array.isArray(j.items)) throw new Error("unexpected payload");
      G.errOpen = ""; G.retryOpen = 0;
      const items = j.items.map(parseItem).filter(Boolean);
      return { user, items, total: Number.isInteger(j.total_count) ? j.total_count : items.length };
    } catch (e) {
      G.errOpen = ghErr(e);
      G.retryOpen = Date.now() + (G.errOpen === "rate" ? 3 : 2) * MIN; // search allows 10/min anonymously
      throw e;
    }
  }

  /* One event → { tag, main, sub, text (full sentence), href, repoHref, t, push, n }.
     GitHub's events API no longer always sends push sizes/commits: every field is optional. */
  function describe(e, user) {
    if (!e || typeof e.type !== "string" || !e.repo || typeof e.repo.name !== "string") return null;
    const t = Date.parse(e.created_at);
    if (!Number.isFinite(t)) return null;
    const full = clip(e.repo.name, 120);
    const ok = GH_REPO.test(full);
    const repo = shortRepo(full, user);
    const base = ok ? `https://github.com/${full}` : `https://github.com/${user}`;
    const p = e.payload && typeof e.payload === "object" ? e.payload : {};
    const ref = (r) => clip(typeof r === "string" ? r.replace(/^refs\/(heads|tags)\//, "") : "", 60);
    const act = (fallback) => clip(p.action, 20) || fallback;
    const mk = (tag, text, main, sub, href) => ({ tag, text, main, sub: sub || "", href: href || base, repoHref: base, t, push: false, n: null });
    switch (e.type) {
      case "PushEvent": {
        const n = posInt(p.size) ?? posInt(p.distinct_size) ?? (Array.isArray(p.commits) ? posInt(p.commits.length) : null);
        const br = ref(p.ref);
        const cmp = ok && SHA.test(p.before || "") && SHA.test(p.head || "") && !/^0+$/.test(p.before)
          ? `${base}/compare/${p.before.slice(0, 12)}...${p.head.slice(0, 12)}` : base;
        return { ...mk("Push", n ? `Pushed ${n} commit${n > 1 ? "s" : ""} to ${repo}` : `Pushed to ${repo}`, repo, br, cmp), push: true, n };
      }
      case "PullRequestEvent": {
        let a = act("updated");
        if (a === "closed" && p.pull_request && p.pull_request.merged) a = "merged";
        const n = posInt(p.number) ?? posInt(p.pull_request && p.pull_request.number);
        const num = n ? ` #${n}` : "";
        return { ...mk("PR", `${cap(a)} PR${num} in ${repo}`, cap(a) + num, repo, n && ok ? `${base}/pull/${n}` : base), pr: n ? `${full}#${n}` : "" };
      }
      case "PullRequestReviewEvent": {
        const n = posInt(p.pull_request && p.pull_request.number);
        return mk("Rev", `Reviewed PR${n ? " #" + n : ""} in ${repo}`, n ? `PR #${n}` : "PR", repo, n && ok ? `${base}/pull/${n}` : base);
      }
      case "PullRequestReviewCommentEvent": {
        const n = posInt(p.pull_request && p.pull_request.number);
        return mk("Note", `Commented on PR${n ? " #" + n : ""} in ${repo}`, n ? `PR #${n}` : "PR", repo, n && ok ? `${base}/pull/${n}` : base);
      }
      case "IssuesEvent": {
        const n = posInt(p.issue && p.issue.number);
        const a = cap(act("updated"));
        return mk("Issue", `${a} issue${n ? " #" + n : ""} in ${repo}`, a + (n ? ` #${n}` : ""), repo, n && ok ? `${base}/issues/${n}` : base);
      }
      case "IssueCommentEvent": {
        const n = posInt(p.issue && p.issue.number);
        const kind = p.issue && p.issue.pull_request ? "PR" : "issue";
        return mk("Note", `Commented on ${kind}${n ? " #" + n : ""} in ${repo}`, n ? `#${n}` : kind, repo, n && ok ? `${base}/issues/${n}` : base);
      }
      case "CommitCommentEvent": return mk("Note", `Commented on a commit in ${repo}`, "commit", repo);
      case "CreateEvent": {
        const kind = clip(p.ref_type, 20) || "ref";
        if (kind === "repository") return mk("New", `Created ${repo}`, repo, "repository");
        return mk("New", `Created ${kind} ${ref(p.ref)} in ${repo}`.replace(/\s+/g, " "), `${kind} ${ref(p.ref)}`.trim(), repo);
      }
      case "DeleteEvent": {
        const kind = clip(p.ref_type, 20) || "ref";
        return mk("Del", `Deleted ${kind} ${ref(p.ref)} in ${repo}`.replace(/\s+/g, " "), `${kind} ${ref(p.ref)}`.trim(), repo);
      }
      case "WatchEvent": return mk("Star", `Starred ${full}`, full, "");
      case "ForkEvent": return mk("Fork", `Forked ${full}`, full, "");
      case "ReleaseEvent": {
        const tag = clip(p.release && p.release.tag_name, 40);
        return mk("Rel", `Released ${tag ? tag + " of " : ""}${repo}`, tag || "release", repo, ok ? `${base}/releases` : base);
      }
      case "PublicEvent": return mk("Pub", `Made ${repo} public`, repo, "now public");
      case "GollumEvent": return mk("Wiki", `Edited the ${repo} wiki`, "wiki", repo, ok ? `${base}/wiki` : base);
      case "MemberEvent": return mk("Team", `Added a collaborator to ${repo}`, repo, "collaborator");
      default: return mk(e.type.replace(/Event$/, "").replace(/[^A-Za-z]/g, "").slice(0, 5) || "Event", `${e.type.replace(/Event$/, "")} in ${repo}`, repo, "");
    }
  }

  /* Merge consecutive identical actions: pushes to the same repo collapse into one row ("×N", with
     the branches they touched); anything else merges when tag + main + sub match exactly.
     Consecutive events on the same PR (opened → merged) fold into the newest one, without a count. */
  function mergeRuns(list) {
    const out = [];
    for (const x of list) {
      const key = x.push ? "push|" + x.main : `${x.tag}|${x.main}|${x.sub}`;
      const prev = out[out.length - 1];
      if (prev && x.pr && prev.pr === x.pr) {
        prev.text = `${x.text.split(" PR")[0]} and ${prev.text.charAt(0).toLowerCase()}${prev.text.slice(1)}`;
      } else if (prev && prev.key === key) {
        prev.count++;
        if (x.push && x.sub && !prev.subs.includes(x.sub)) prev.subs.push(x.sub);
        prev.n = prev.n != null && x.n != null ? prev.n + x.n : null;
        prev.href = prev.repoHref; // several pushes: link the repo, not one compare view
      } else out.push({ ...x, key, count: 1, subs: x.sub ? [x.sub] : [] });
    }
    return out;
  }

  async function loadEvents(user) {
    try {
      const ev = await NT.fetchJSON(`https://api.github.com/users/${encodeURIComponent(user)}/events/public?per_page=30`, { timeout: 9000 });
      if (!Array.isArray(ev)) throw new Error("unexpected payload");
      G.errEv = ""; G.retryEv = 0;
      // the API is not strictly ordered: newest first, then merge runs at render time
      return { user, list: ev.map((e) => describe(e, user)).filter(Boolean).sort((a, b) => b.t - a.t) };
    } catch (e) {
      G.errEv = ghErr(e);
      G.retryEv = Date.now() + (G.errEv === "rate" ? 15 : 2) * MIN; // don't hammer a rate-limited API every minute
      throw e;
    }
  }

  /* Pushes, live. GitHub's events feed (above) can lag by days, so pushes come from the repos
     themselves: /users/:u/repos sorted by pushed_at is current, and each recently pushed repo's
     commits give the count and the latest message. Commits are fetched again only when that repo's
     pushed_at moves, so a refresh usually costs one request (anonymous limit: 60 an hour). */
  const COMMITS_KEY = "c.mon.gh.commits";
  async function repoCommits(r) {
    const memo = NT.store.get(COMMITS_KEY) || {};
    const hit = memo[r.full];
    if (hit && hit.pushed === r.pushed && hit.v) return hit.v;
    const since = new Date(Date.now() - 7 * 864e5).toISOString();
    const list = await NT.fetchJSON(`https://api.github.com/repos/${r.full}/commits?per_page=50&since=${encodeURIComponent(since)}`, { timeout: 9000, maxBytes: 2_000_000 });
    if (!Array.isArray(list)) throw new Error("unexpected payload");
    const when = (c) => Date.parse((c && c.commit && ((c.commit.committer && c.commit.committer.date) || (c.commit.author && c.commit.author.date))) || "");
    const day = Date.now() - 864e5;
    const top = list[0];
    const v = {
      day: list.filter((c) => when(c) > day).length,
      week: list.length,
      msg: top && top.commit ? clip(String(top.commit.message || "").split("\n")[0], 90) : "",
      href: top && typeof top.html_url === "string" && top.html_url.startsWith("https://github.com/") ? top.html_url : "",
      t: top ? when(top) : 0,
    };
    const next = NT.store.get(COMMITS_KEY) || {};
    next[r.full] = { pushed: r.pushed, v };
    for (const k of Object.keys(next).slice(0, -24)) delete next[k];   // keep the memo small
    NT.store.set(COMMITS_KEY, next);
    return v;
  }
  async function loadRepos(user) {
    const list = await NT.fetchJSON(`https://api.github.com/users/${encodeURIComponent(user)}/repos?sort=pushed&per_page=10&type=owner`, { timeout: 9000, maxBytes: 2_000_000 });
    if (!Array.isArray(list)) throw new Error("unexpected payload");
    const recent = list
      .map((r) => ({ full: clip(r && r.full_name, 120), pushed: Date.parse(r && r.pushed_at), branch: clip(r && r.default_branch, 60) }))
      .filter((r) => GH_REPO.test(r.full) && Number.isFinite(r.pushed) && Date.now() - r.pushed < GH_RECENT)
      .slice(0, GH_REPOS);
    const rows = await Promise.all(recent.map(async (r) => {
      let c = null;
      try { c = await repoCommits(r); } catch { /* the push time alone still says something */ }
      const repo = shortRepo(r.full, user), base = `https://github.com/${r.full}`;
      const n = c ? (c.day || (Date.now() - r.pushed < 864e5 ? 1 : c.week) || null) : null;
      const span = c && c.day ? "today" : "this week";
      return {
        tag: "Push", main: repo, sub: (c && c.msg) || r.branch, href: (c && c.href) || `${base}/commits`, repoHref: base,
        t: Math.max(r.pushed, (c && c.t) || 0), push: true, live: true, n,
        text: n ? `${n} commit${n > 1 ? "s" : ""} to ${repo} ${span}` : `Pushed to ${repo}`,
      };
    }));
    return { user, list: rows };
  }

  /* ── sheet frame ── */
  function ghShell() {
    if (!ghRoot) return null;
    const head = el("header", "gh-head");
    const lead = el("div", "gh-lead");
    const who = el("span", "gh-who");
    lead.append(el("h2", "gh-title", "GitHub"), who);
    const sum = el("p", "gh-sum");
    // refresh: re-asks GitHub for everything now, whatever the caches say
    const btn = el("button", "icon-btn gh-refresh", "↻");
    btn.type = "button";
    btn.title = "Check GitHub now";
    btn.setAttribute("aria-label", "Check GitHub now");
    btn.addEventListener("click", async () => {
      if (!G.loop.active || btn.classList.contains("busy")) return;
      btn.classList.add("busy");
      try { await G.loop.run("refresh"); } finally { btn.classList.remove("busy"); }
    });
    const right = el("div", "gh-right");
    right.append(sum, btn);
    head.append(lead, right);
    const open = el("div", "gh-open");
    const recent = el("section", "gh-recent");
    const rhead = el("div", "mon-bhead");
    rhead.append(el("h3", "mono label", "Recent activity"), el("span"));
    const rbody = el("div", "gh-act-body");
    recent.append(rhead, rbody);
    ghRoot.replaceChildren(head, open, recent);
    return { who, sum, btn, open, recent, rbody, headUser: null };
  }
  function ghHead(user) {
    const ui = G.ui;
    if (!ui || ui.headUser === user) return;
    ui.headUser = user;
    if (user && GH_USER.test(user)) {
      const a = NT.link(`https://github.com/${user}`, "gh-user", `@${user} ↗`);
      a.title = `github.com/${user}`;
      ui.who.replaceChildren(a);
    } else ui.who.replaceChildren();
  }

  function ghItem(x, i, user) {
    const a = NT.link(x.href, "row gh-item");
    a.style.setProperty("--i", i);
    const ico = NT.svg("0 0 16 16", x.pr ? ICON.pr : ICON.issue, "gh-ico");
    const wrap = el("span", "gh-ico-wrap");
    wrap.dataset.s = x.draft ? "draft" : "open";
    wrap.append(ico);
    const body = el("span", "gh-body");
    const title = el("span", "title gh-t", x.title);
    const meta = el("span", "meta gh-meta");
    meta.append(el("span", "gh-repo", x.repo ? shortRepo(x.repo, user) : "repo"), el("span", "gh-num", ` #${x.num}`), el("span", "gh-dot", "·"), agoEl(x.c, "gh-age"));
    if (x.comments) {
      const talk = el("span", "gh-talk");
      talk.append(NT.svg("0 0 16 16", ICON.talk), String(x.comments));
      meta.append(el("span", "gh-dot", "·"), talk);
    }
    body.append(title, meta);
    if (x.draft || x.labels.length) {
      const labs = el("span", "gh-labels");
      if (x.draft) labs.append(el("span", "gh-label draft", "draft"));
      x.labels.slice(0, 3).forEach((l) => labs.append(el("span", "gh-label", l)));
      if (x.labels.length > 3) labs.append(el("span", "gh-label more", "+" + (x.labels.length - 3)));
      body.append(labs);
    }
    a.append(wrap, body);
    a.title = [`${x.repo || "?"}#${x.num} — ${x.title}`,
      `opened ${stamp(x.c)}${x.by ? " by @" + x.by : ""} · updated ${stamp(x.t)}`,
      x.comments ? plural(x.comments, "comment") : "", x.labels.length ? "labels: " + x.labels.join(", ") : ""].filter(Boolean).join("\n");
    return a;
  }
  function ghColumn(title, items, user, kind) {
    const col = el("section", "gh-col");
    const head = el("div", "mon-bhead");
    head.append(el("h3", "mono label", title), el("span", "mono label mon-count", String(items.length)));
    const list = el("div", "list gh-list");
    list.classList.toggle("settled", G.painted);
    if (!items.length) list.append(el("div", "empty", kind === "pr" ? "No open pull requests." : "No open issues."));
    else list.append(...items.slice(0, GH_COL_ROWS).map((x, i) => ghItem(x, i, user)));
    if (items.length > GH_COL_ROWS) {
      const q = encodeURIComponent(`is:open is:${kind === "pr" ? "pr" : "issue"} user:${user}`);
      list.append(NT.link(`https://github.com/${kind === "pr" ? "pulls" : "issues"}?q=${q}`, "gh-more", `+${items.length - GH_COL_ROWS} more on GitHub ↗`));
    }
    col.append(head, list);
    return col;
  }

  function paintOpen(v, user) {
    if (!G.ui || !v || v.user !== user || !Array.isArray(v.items) || user !== G.user) return; // cache for another user: ignore
    G.open = v;
    const items = v.items.filter((x) => x && typeof x.title === "string" && typeof x.href === "string" && NT.safeUrl(x.href) && Array.isArray(x.labels));
    const sig = JSON.stringify([user, v.total, items.map((x) => [x.href, x.t, x.comments, x.labels, x.draft])]);
    if (sig === G.osig) { tickAgo(G.ui.open); return; }
    G.osig = sig;
    const prs = items.filter((x) => x.pr), iss = items.filter((x) => !x.pr);
    G.ui.sum.textContent = items.length
      ? `${plural(prs.length, "open PR")} · ${plural(iss.length, "open issue")}${v.total > items.length ? ` · newest ${items.length} of ${v.total}` : ""}`
      : "";
    if (!items.length) {
      const calm = el("div", "gh-calm");
      calm.append(NT.svg("0 0 24 24", ICON.calm, "gh-calm-ico"), el("p", "gh-calm-title", "No open issues or PRs"),
        el("p", "gh-calm-sub", pick(["Inbox zero, repo edition.", "Nothing waiting on you. Enjoy it.", "Clean slate across your public repos."], new Date().toDateString())));
      G.ui.open.replaceChildren(calm);
    } else {
      const cols = el("div", "gh-cols");
      cols.append(ghColumn("Pull requests", prs, user, "pr"), ghColumn("Issues", iss, user, "issue"));
      G.ui.open.replaceChildren(cols);
    }
    G.painted = true;
    reportGithub();
  }

  function paintRepos(v, user) {
    if (!G.ui || !v || v.user !== user || !Array.isArray(v.list) || user !== G.user) return;
    G.repos = v;
    paintEvents(G.ev || { user, list: [] }, user);
  }
  function paintEvents(v, user) {
    if (!G.ui || !v || v.user !== user || !Array.isArray(v.list) || user !== G.user) return;
    if (v !== G.ev && v.list.length) G.ev = v;
    // live pushes replace the feed's (late) pushes for the same repos; everything else comes from the feed
    const live = G.repos && G.repos.user === user ? G.repos.list : [];
    const liveRepos = new Set(live.map((x) => x.main));
    const feed = v.list.filter((x) => !(x.push && (liveRepos.has(x.main) || live.length)));
    const list = [...live, ...feed].filter((x) => x && typeof x.text === "string" && Number.isFinite(x.t)).sort((a, b) => b.t - a.t);
    const sig = JSON.stringify(list.map((x) => [x.t, x.text, x.sub]));
    if (sig === G.esig) { tickAgo(G.ui.rbody); return; }
    G.esig = sig;
    reportGithub();
    if (!list.length) { NT.empty(G.ui.rbody, "No public activity lately."); return; }
    const rows = mergeRuns(list).slice(0, GH_ACT_ROWS).map((x, i) => {
      const a = NT.link(x.href, "row gh-ev");
      a.style.setProperty("--i", i);
      const title = el("span", "title");
      title.append(el("span", "gh-main", x.main));
      if (x.live && x.n) title.append(el("span", "gh-x", `${x.n} commit${x.n > 1 ? "s" : ""}`));
      else if (x.count > 1) title.append(el("span", "gh-x", "×" + x.count));
      const sub = x.push ? x.subs.join(", ") : x.sub;
      if (sub) title.append(el("span", "gh-sub", sub));
      a.append(el("span", "gh-tag", x.tag), title, agoEl(x.t, "when"));
      const sentence = x.live ? x.text : x.push && x.count > 1
        ? (x.n ? `Pushed ${x.n} commits to ${x.main}` : `Pushed ${x.count} times to ${x.main}`)
        : x.text + (x.count > 1 ? ` (×${x.count})` : "");
      a.title = `${sentence}${x.push && sub ? " · " + sub : ""}\n${stamp(x.t)}`;
      return a;
    });
    const box = el("div", "list compact gh-act");
    box.classList.toggle("settled", G.painted);
    box.append(...rows);
    G.ui.rbody.replaceChildren(box);
  }

  function reportGithub() {
    const user = G.user;
    const o = G.open && G.open.user === user && Array.isArray(G.open.items) ? G.open.items : [];
    const live = G.repos && G.repos.user === user && Array.isArray(G.repos.list) ? G.repos.list : [];
    const ev = [...live, ...(G.ev && G.ev.user === user && Array.isArray(G.ev.list) ? G.ev.list.filter((x) => !x.push || !live.length) : [])].sort((a, b) => b.t - a.t);
    const dayAgo = Date.now() - 864e5;
    const data = {
      openPRs: o.filter((x) => x.pr).length,
      openIssues: o.filter((x) => !x.pr).length,
      last: ev.length ? { text: ev[0].text, t: ev[0].t } : null,
      pushes24h: ev.filter((x) => x.push && x.t > dayAgo).length,
    };
    const sig = JSON.stringify(data);
    if (sig !== G.rsig) { G.rsig = sig; NT.report("github", data); }
  }

  function ghMessage(text) {
    G.osig = ""; G.esig = "";
    G.ui.sum.textContent = "";
    NT.empty(G.ui.open, text);
    G.ui.recent.hidden = true;
    reportGithub();
  }
  const ghFailText = (err, user) =>
    err === "rate" ? "GitHub's limit for anonymous requests was reached. It will retry on its own."
      : err === "404" ? `No GitHub user named “${user}”.`
        : "Couldn't reach GitHub. It will retry on its own.";

  async function runGithub(why) {
    if (!G.ui) return;
    const user = ghUser();
    if (user !== G.user) { G.user = user; G.open = null; G.ev = null; G.repos = null; G.osig = ""; G.esig = ""; }
    ghHead(user);
    if (!user) return ghMessage("Add your GitHub username in Settings.");
    if (!GH_USER.test(user)) return ghMessage("That GitHub username isn't valid. Fix it in Settings.");
    G.ui.recent.hidden = false;
    if (!G.open && !G.ui.open.querySelector(".sk")) NT.skeleton(G.ui.open, 4);
    if (!G.ev && !G.ui.rbody.querySelector(".sk")) NT.skeleton(G.ui.rbody, 2);
    const force = why === "refresh" || why === "config";
    const now = Date.now(), jobs = [];
    const validOpen = (v) => !!v && v.user === user && Array.isArray(v.items);
    const validEv = (v) => !!v && v.user === user && Array.isArray(v.list);
    if (!force && now < G.retryOpen) { const c = NT.store.get("c.mon.gh.open"); if (c && validOpen(c.v)) paintOpen(c.v, user); }
    // open issues/PRs: every 3 minutes, and again on opening the sheet if over a minute old
    else jobs.push(cachedLoad("mon.gh.open", why === "visible" ? MIN : GH_REPO_TTL, validOpen, () => loadOpen(user), (v) => paintOpen(v, user), force));
    if (!force && now < G.retryEv) { const c = NT.store.get("c.mon.github"); if (c && validEv(c.v)) paintEvents(c.v, user); }
    else jobs.push(cachedLoad("mon.github", GH_TTL, validEv, () => loadEvents(user), (v) => paintEvents(v, user), force));
    // opening the sheet counts as wanting it fresh: live pushes refresh then if they're over a minute old
    const reposTtl = why === "visible" ? MIN : GH_REPO_TTL;
    jobs.push(cachedLoad("mon.gh.repos", reposTtl, validEv, () => loadRepos(user), (v) => paintRepos(v, user), force).catch(() => null));
    await Promise.all(jobs);
    if (user !== ghUser() || !G.loop.active) return;
    if (!G.open) {
      if (G.errOpen === "404") return ghMessage(ghFailText("404", user));
      G.osig = "";
      NT.empty(G.ui.open, ghFailText(G.errOpen, user));
    }
    if (!G.ev && !G.repos) { G.esig = ""; NT.empty(G.ui.rbody, "Couldn't load recent activity."); }
    const c = NT.store.get("c.mon.gh.open");
    if (c && c.t) G.ui.btn.title = `Check GitHub now (last checked ${NT.fmtTime(new Date(c.t))})`;
    reportGithub();
  }

  function initGithub() {
    if (G.loop.active) return G.loop.busy || undefined; // already running
    G.ui = ghShell();
    if (!G.ui) return;
    G.user = ""; G.open = null; G.ev = null; G.repos = null; G.osig = ""; G.esig = ""; G.painted = false;
    return G.loop.start();
  }

  /* ═════════ wiring ═════════ */
  P.loop = loop("projects", MIN, runProjects);     // 60 s heartbeat; network every 5 min
  G.loop = loop("github", MIN, runGithub);         // 60 s heartbeat; NT.cached fetches every 10 min
  LH.loop = loop("localhost", LH_EVERY, runPorts); // 10 s
  S.loop = loop("services", S_TTL, runServices);   // 3 min

  const MODS = {
    projects: { M: P, init: initProjects, rail: "sites" },
    github: { M: G, init: initGithub, rail: "" },
    localhost: { M: LH, init: initLocalhost, rail: "dev" },
    services: { M: S, init: initServices, rail: "sys" },
  };
  for (const [name, { M, init }] of Object.entries(MODS)) {
    NT.register(name, { init, refresh: () => M.loop.run("refresh") });
  }

  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "projects") && P.loop.active) { P.list = projectList(); paintProjects(); P.loop.run("config"); }
    if (NT.touches(path, "github") && G.loop.active) G.loop.run("config");
    if (NT.touches(path, "ports") && LH.loop.active) LH.loop.run("config");
    if (NT.touches(path, "services") && S.loop.active) { S.list = serviceList(); paintServiceRail(); S.loop.run("config"); }
    // section switched: stop a hidden module's timer and clear its rail; start one that was switched on
    for (const [name, { M, init, rail }] of Object.entries(MODS)) {
      if (!NT.touches(path, "sections." + name)) continue;
      if (!sectionOn(name)) { M.loop.stop(); if (rail) dropGroup(rail); }
      else if (!M.loop.active) init();
    }
    if (NT.touches(path, "sections")) updateStatus();
    if (NT.touches(path, "appearance")) { tickAgo(statusRoot); tickAgo(pop); }
  });

  /* sheets: close the popover; opening one is a good moment to freshen what it shows */
  NT.on("sheet", ({ id, open }) => {
    hidePop(true);
    if (!open) return;
    if (id === "status") {
      tickAgo(statusRoot);
      if (P.loop.active) P.loop.run("visible");
      if (LH.loop.active) LH.loop.run("visible");
    } else if (id === "github") {
      tickAgo(ghRoot);
      if (G.loop.active) G.loop.run("visible");
    }
  });

  updateStatus();
})();

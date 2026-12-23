/* Three things: your sites, service status, GitHub. Dev servers are in ports.js.
   Each has exactly one timer (see onePainfulLoop). It re-arms after a pass, sleeps with the tab, never stacks.
   Remote text only through textContent, links only through NT.link / NT.safeUrl. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const MIN = 60e3;

  /* SHARED HELPERS */
  const sectionOn = (name) => NT.get("sections." + name) !== false;
  const chopItShort = (s, n) => {
    s = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  };
  const gotBoredWaiting = (e) => !!e && (e.name === "TimeoutError" || e.name === "AbortError");
  /* We don't read the body, so drop it. */
  const flushTheToilet = (r) => { if (r && r.body) r.body.cancel().catch(() => {}); };
  const addAnSMaybe = (n, w, ws) => `${n} ${n === 1 ? w : ws || w + "s"}`;
  /* One timer per module. While it runs, others wait; "config" and "refresh" queue one more. It bites. */
  const loops = [];
  function onePainfulLoop(name, period, fn) {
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
    /* an old pass is still running, queue a fresh one */
    L.start = () => { L.active = true; if (L.busy) L.again = "init"; return L.run("init"); };
    L.stop = () => { L.active = false; L.again = null; disarm(); };
    L.pause = disarm;
    loops.push(L);
    return L;
  }
  document.addEventListener("visibilitychange", () => {
    for (const L of loops) if (document.hidden) L.pause(); else L.run("visible");
  });

  NT.loop = onePainfulLoop; // ports.js uses this too, so break it twice for free

  /* NT.cached, but stale if the config changed or you forced it. Race conditions, baby. */
  function cachedButPickyLoad(key, ttl, valid, load, render, force) {
    const c = NT.store.get("c." + key);
    if (c && (force || !valid(c.v))) NT.store.set("c." + key, { t: 0, v: c.v });
    return NT.cached(key, ttl, load, render);
  }

  const HIST = 40;
  const fmtPct = (f) => (f >= 1 ? "100%" : (Math.floor(f * 1000) / 10).toFixed(1) + "%");
  const whatsOnFireBox = NT.$("status");
  const K = NT.kit;

  /* MY SITES: up or fucked */
  const P = { loop: null, list: [], fresh: null, last: 0, view: [] };
  const P_EVERY = 5 * MIN, P_SLOW = 2000, P_TIMEOUT = 10000, H_KEY = "hist.projects";
  const P_STATES = ["up", "slow", "warn", "down"];

  function projectList() {
    const raw = NT.get("projects"), seen = new Set();
    return (Array.isArray(raw) ? raw : []).map((p) => {
      const url = p && NT.safeUrl(p.url);
      if (!url || seen.has(url)) return null;
      seen.add(url);
      return { name: chopItShort(p.name, 60) || NT.hostOf(url), url };
    }).filter(Boolean).slice(0, 24);
  }

  async function didWeForgetToAsk(url) {
    if (!NT.isExt || !chrome.permissions || !chrome.permissions.contains) return true;
    const origin = NT.originPattern(url);
    try { return !origin || !(await chrome.permissions.contains({ origins: [origin] })); } catch { return true; }
  }
  /* Raw fetch on purpose: we want the status code and timing, not the body. No cookies, no cache, hard timeout. */
  const getHeaders = (url, mode) => fetch(url, {
    method: "GET", mode, redirect: "follow",
    credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
    signal: AbortSignal.timeout(P_TIMEOUT),
  });
  async function pokeTheSite(rawUrl) {
    const url = NT.safeUrl(rawUrl);
    if (!url) return { t: Date.now(), s: "down", code: "", ms: null, why: "Blocked URL" };
    let t0 = performance.now();
    try {
      const r = await getHeaders(url, "cors");
      const ms = Math.round(performance.now() - t0);
      flushTheToilet(r);
      const code = r.status;
      const s = code >= 500 ? "down" : code >= 400 ? "warn" : ms >= P_SLOW ? "slow" : "up";
      const to = r.redirected ? NT.hostOf(r.url) : "";
      return { t: Date.now(), s, code, ms, to: to !== NT.hostOf(url) ? to : "" };
    } catch (e) {
      if (gotBoredWaiting(e)) return { t: Date.now(), s: "down", code: "", ms: null, why: "Timed out after 10 s" };
      /* No access also throws here. A no-cors try still proves the server is alive. */
      const noAccess = await didWeForgetToAsk(url);
      t0 = performance.now();
      try {
        const r = await getHeaders(url, "no-cors");
        const ms = Math.round(performance.now() - t0);
        flushTheToilet(r);
        return {
          t: Date.now(), s: ms >= P_SLOW ? "slow" : "up", code: "", ms,
          why: noAccess ? "Reachable. Allow this site in Settings to see its status code." : "Reachable (status code hidden by a cross-site redirect).",
        };
      } catch (e2) {
        return { t: Date.now(), s: "down", code: "", ms: null, why: gotBoredWaiting(e2) ? "Timed out after 10 s" : "Unreachable" };
      }
    }
  }

  /* { [url]: [{ t, s, ms, code }] }, last 40 checks per site */
  const validEntry = (e) => !!e && typeof e === "object" && Number.isFinite(e.t) && P_STATES.includes(e.s);
  function readTheReceipts() {
    const h = NT.store.get(H_KEY, {});
    return h && typeof h === "object" && !Array.isArray(h) ? h : {};
  }
  const receiptsFor = (h, url) => (Array.isArray(h[url]) ? h[url].filter(validEntry).slice(-HIST) : []);
  /* Several tabs check at once, so same state within a minute replaces the last entry. */
  function keepTheReceipt(results) {
    const h = readTheReceipts(), out = {};
    for (const p of P.list) {
      const arr = receiptsFor(h, p.url), r = results.get(p.url);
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

  /* cur = fresh from this tab, or the last one saved */
  function howAreMySitesDoing() {
    const h = readTheReceipts();
    return P.list.map((p) => {
      const entries = receiptsFor(h, p.url);
      const fresh = (P.fresh && P.fresh.get(p.url)) || null;
      return { p, entries, cur: fresh || entries[entries.length - 1] || null, live: !!fresh };
    });
  }

  /* THE PANEL */
  const SITE = { up: "up", slow: "slow", warn: "has problems", down: "down" };
  let statusSig = "", sitesBody = null, servicesBody = null;
  function drawWhatsOnFire() {
    if (!whatsOnFireBox) return;
    if (!sitesBody) {
      sitesBody = el("div"); servicesBody = el("div");
      const site = K.write({ label: "Add a website", ph: "example.com", onAdd: async (v) => {
        const u = NT.safeUrl(/^https?:\/\//i.test(v) ? v : "https://" + v), have = projectList();
        if (!u || !NT.hostOf(u).includes(".")) return "That doesn't look like a web address.";
        if (have.some((p) => p.url === u)) return "It's already on the list.";
        if (have.length >= 24) return "That's the limit of 24 sites.";
        await NT.ensureOrigins([u]); // no permission? We still check, just without the status code
        NT.set("projects", [...have, { name: NT.hostOf(u), url: u }]);
        if (!sectionOn("projects")) NT.set("sections.projects", true);
        return "";
      } });
      const known = typeof NT_SERVICE_PRESETS === "object" ? NT_SERVICE_PRESETS : [], has = (x) => (NT.get("services") || []).some((y) => y && y.url === x.url);
      const words = K.words(known.map((x) => ({ label: x.name, isOn: () => has(x), flip: async () => {
        if (!has(x)) await NT.ensureOrigins([x.url]);
        const list = NT.get("services") || [];
        NT.set("services", has(x) ? list.filter((y) => y.url !== x.url) : [...list, { ...x }]);
        if (!sectionOn("services")) NT.set("sections.services", true);
      } })));
      whatsOnFireBox.replaceChildren(K.title("My sites", "Foyer checks that they are up."), sitesBody, site, K.sub("Service status"), servicesBody, words);
    }
    const rows = [], more = [];
    if (sectionOn("projects")) for (const v of P.view) {
      const c = v.cur, pct = v.entries.length > 1 ? fmtPct(v.entries.filter((e) => e.s === "up" || e.s === "slow").length / v.entries.length) : "";
      rows.push([v.p.name, v.p.url, !c ? "checking" : `${SITE[c.s]}${c.s === "up" || c.s === "slow" ? (c.ms != null ? `, ${c.ms} ms` : "") : c.code ? `, ${c.code}` : ""}${pct && pct !== "100%" ? `, up ${pct} of the time` : ""}`, !c || !v.live ? "" : c.s === "down" ? "bad" : c.s === "warn" ? "warn" : "", c && c.why ? c.why : ""]);
    }
    if (sectionOn("services")) for (const x of S.list) {
      const d = S.data && S.data.cfg === cfgSig(S.list) ? S.data.list.find((y) => y.base === x.base) : null, lvl = d ? S_LEVEL[d.ind] : "";
      more.push([x.name, x.base, !d ? (S.failed ? "didn't answer" : "checking") : lvl === "ok" ? "up" : d.desc.toLowerCase(), lvl === "bad" || lvl === "warn" ? lvl : "", ""]);
    }
    const sig = JSON.stringify([rows, more]);
    if (sig === statusSig) return;
    statusSig = sig;
    const list = (l, none) => (l.length ? K.rows(...l.map(([name, url, word, s, why]) => { const li = K.line(NT.link(url, "rw-m", name), word, "st-i"); if (s) li.dataset.s = s; if (why) li.title = why; return li; })) : K.say(none));
    sitesBody.replaceChildren(list(rows, "Nothing here yet."));
    servicesBody.replaceChildren(list(more, "Pick the ones you rely on."));
  }

  function paintMySites() {
    P.view = howAreMySitesDoing();
    updateWhatsOnFire();
  }

  function snitchOnMySites() {
    const all = P.list.map((p) => {
      const r = P.fresh.get(p.url) || {};
      // "—" = alive but won't show its code; null = dead without one
      const code = r.code === "" || r.code == null ? (r.s === "up" || r.s === "slow" ? "—" : null) : r.code;
      const past = ((P.view.find((v) => v.p.url === p.url) || {}).entries || []), up = past.length ? past.filter((e) => e.s === "up" || e.s === "slow").length / past.length : null;
      let since = null; // when it went down, as far as we know
      for (let i = past.length - 1; i >= 0 && past[i].s === "down"; i--) since = past[i].t;
      return { name: p.name, url: p.url, state: r.s || "down", code, ms: r.ms ?? null, up, since };
    });
    NT.report("projects", { all, down: all.filter((x) => x.state === "warn" || x.state === "down") });
  }

  async function goPokeMySites(why) {
    P.list = projectList();
    if (!P.list.length) {
      paintMySites();
      if (!P.fresh || P.fresh.size) { P.fresh = new Map(); NT.report("projects", { all: [], down: [] }); updateWhatsOnFire(); }
      return;
    }
    const age = Date.now() - P.last;
    const due = !P.last || why === "init" || why === "config" || why === "refresh" || age >= (why === "visible" ? MIN : P_EVERY);
    if (!due) return; // nothing to do between heartbeats
    const list = P.list, cfg = JSON.stringify(list);
    const results = await Promise.all(list.map((p) => pokeTheSite(p.url)));
    if (JSON.stringify(projectList()) !== cfg || !P.loop.active) return; // settings changed mid-check, another pass is queued
    P.fresh = new Map(list.map((p, i) => [p.url, results[i]]));
    P.last = Date.now();
    keepTheReceipt(P.fresh);
    paintMySites();
    snitchOnMySites();
  }

  function wakeUpMySites() {
    if (P.loop.active) return P.loop.busy || undefined; // already running
    P.fresh = null; P.last = 0;
    P.list = projectList();
    paintMySites();
    return P.loop.start();
  }

  /* SERVICE STATUS: proof that it's Cloudflare and not you */
  const S = { loop: null, list: [], data: null, failed: false, sig: "" };
  const S_TTL = 3 * MIN;
  const S_LEVEL = { none: "ok", minor: "warn", maintenance: "warn", major: "bad", critical: "bad", unknown: "idle" };

  function serviceList() {
    const raw = NT.get("services");
    return (Array.isArray(raw) ? raw : []).map((s) => {
      const safe = s && NT.safeUrl(s.url);
      if (!safe) return null;
      const u = new URL(safe);
      u.search = ""; u.hash = "";
      const base = u.href.replace(/\/+$/, "");
      return { name: chopItShort(s.name, 40) || NT.hostOf(base), base };
    }).filter(Boolean).slice(0, 24);
  }
  const cfgSig = (list) => JSON.stringify(list);

  async function askWhoseFaultItIs(list) {
    const out = await Promise.all(list.map(async ({ name, base }) => {
      try {
        const j = await NT.fetchJSON(base + "/api/v2/status.json", { timeout: 8000, maxBytes: 500_000 });
        const st = j && typeof j === "object" ? j.status : null;
        const ind = st && typeof st.indicator === "string" && Object.hasOwn(S_LEVEL, st.indicator) ? st.indicator : "unknown";
        const desc = chopItShort(st && st.description, 90) || (ind === "none" ? "All systems operational" : "Unknown");
        return { name, base, ind, desc };
      } catch { return { name, base, ind: "unknown", desc: "Unreachable" }; }
    }));
    // all failed, you're probably offline: throw, so the old copy stays
    if (out.every((s) => s.desc === "Unreachable")) throw new Error("status pages unreachable");
    return { cfg: cfgSig(list), list: out, at: Date.now() };
  }

  function paintTheBlameGame(v, list) {
    if (!v || v.cfg !== cfgSig(list) || !Array.isArray(v.list)) return; // different config, ignore
    S.data = v;
    S.failed = false;
    const sig = JSON.stringify(v.list.map((s) => [s.name, s.ind, s.desc]));
    if (sig !== S.sig) {
      S.sig = sig;
      const bad = v.list.filter((s) => S_LEVEL[s.ind] === "warn" || S_LEVEL[s.ind] === "bad");
      NT.report("services", { all: v.list.map((s) => ({ name: s.name, level: S_LEVEL[s.ind] })), bad: bad.map((s) => ({ name: s.name, desc: s.desc, level: S_LEVEL[s.ind] })) });
    }
    updateWhatsOnFire();
  }

  async function goAskTheServices(why) {
    const list = serviceList(), cfg = cfgSig(list);
    S.list = list;
    if (!list.length) {
      S.data = { cfg, list: [], at: Date.now() }; S.failed = false; S.sig = "";
      NT.report("services", { all: [], bad: [] });
      updateWhatsOnFire();
      return;
    }
    if (S.data && S.data.cfg !== cfg) { S.data = null; S.sig = ""; }
    const force = why === "refresh" || why === "config";
    await cachedButPickyLoad("mon.services", S_TTL, (v) => !!v && v.cfg === cfg, () => askWhoseFaultItIs(list), (v) => paintTheBlameGame(v, list), force);
    if (!S.data && cfgSig(serviceList()) === cfg && S.loop.active) {
      S.failed = true; S.sig = "";
      updateWhatsOnFire();
    }
  }

  function wakeUpServices() {
    if (S.loop.active) return S.loop.busy || undefined; // already running
    S.data = null; S.failed = false; S.sig = "";
    S.list = serviceList();
    updateWhatsOnFire();
    return S.loop.start();
  }

  const updateWhatsOnFire = () => drawWhatsOnFire();

  /* GITHUB: open PRs, issues, recent pushes */
  const githubBox = NT.$("github");
  const G = {
    loop: null, user: "", ui: null,
    open: null, ev: null, repos: null, osig: "", esig: "", rsig: "",
    errOpen: "", errEv: "", retryOpen: 0, retryEv: 0,
  };
  const GH_USER = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
  const GH_REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
  const SHA = /^[0-9a-f]{7,40}$/i;
  const GH_TTL = 10 * MIN, GH_REPO_TTL = 3 * MIN, GH_COL_ROWS = 7, GH_ACT_ROWS = 5;
  const GH_REPOS = 4;                 // how many recently pushed repos to read
  const GH_RECENT = 14 * 864e5;       // older than this isn't "recent"
  const ghUser = () => { const u = NT.get("github.user"); return typeof u === "string" ? u.trim() : ""; };
  const makeItLookFancy = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
  const realNumberPlease = (x) => (Number.isInteger(x) && x > 0 ? x : null);
  const shortRepo = (full, user) => (full.toLowerCase().startsWith(user.toLowerCase() + "/") ? full.slice(user.length + 1) : full);


  /* One search result → { pr, draft, title, num, href, repo, t, c, comments, labels, by } */
  function parseItem(it) {
    if (!it || typeof it !== "object") return null;
    const href = NT.safeUrl(it.html_url);
    if (!href || !href.startsWith("https://github.com/")) return null;
    const m = typeof it.repository_url === "string" ? it.repository_url.match(/^https:\/\/api\.github\.com\/repos\/([^/?#]+\/[^/?#]+)$/) : null;
    const repo = m && GH_REPO.test(m[1]) ? m[1] : "";
    const num = realNumberPlease(it.number);
    const title = chopItShort(it.title, 200);
    if (!num || !title) return null;
    const t = Date.parse(it.updated_at), c = Date.parse(it.created_at);
    return {
      pr: !!it.pull_request, draft: it.draft === true, title, num, href, repo,
      t: Number.isFinite(t) ? t : 0, c: Number.isFinite(c) ? c : Number.isFinite(t) ? t : 0,
      comments: realNumberPlease(it.comments) || 0,
      labels: Array.isArray(it.labels) ? it.labels.map((l) => chopItShort(l && l.name, 28)).filter(Boolean).slice(0, 8) : [],
      by: GH_USER.test((it.user && it.user.login) || "") ? it.user.login : "",
    };
  }
  const githubSaysNo = (e) => {
    const m = String((e && e.message) || "");
    return /^(403|429)\b/.test(m) ? "rate" : /^(404|422)\b/.test(m) ? "404" : "net";
  };
  async function fetchUnfinishedBusiness(user) {
    try {
      const q = encodeURIComponent(`user:${user} is:open`);
      const j = await NT.fetchJSON(`https://api.github.com/search/issues?q=${q}&sort=updated&per_page=30`, { timeout: 9000, maxBytes: 2_000_000 });
      if (!j || typeof j !== "object" || !Array.isArray(j.items)) throw new Error("unexpected payload");
      G.errOpen = ""; G.retryOpen = 0;
      const items = j.items.map(parseItem).filter(Boolean);
      return { user, items, total: Number.isInteger(j.total_count) ? j.total_count : items.length };
    } catch (e) {
      G.errOpen = githubSaysNo(e);
      G.retryOpen = Date.now() + (G.errOpen === "rate" ? 3 : 2) * MIN; // 10 searches a minute without login. So generous.
      throw e;
    }
  }

  /* One event → { tag, main, sub, text, href, repoHref, t, push, n }. GitHub drops fields whenever it likes. */
  function explainWhatYouDid(e, user) {
    if (!e || typeof e.type !== "string" || !e.repo || typeof e.repo.name !== "string") return null;
    const t = Date.parse(e.created_at);
    if (!Number.isFinite(t)) return null;
    const full = chopItShort(e.repo.name, 120);
    const ok = GH_REPO.test(full);
    const repo = shortRepo(full, user);
    const base = ok ? `https://github.com/${full}` : `https://github.com/${user}`;
    const p = e.payload && typeof e.payload === "object" ? e.payload : {};
    const ref = (r) => chopItShort(typeof r === "string" ? r.replace(/^refs\/(heads|tags)\//, "") : "", 60);
    const act = (fallback) => chopItShort(p.action, 20) || fallback;
    const mk = (tag, text, main, sub, href) => ({ tag, text, main, sub: sub || "", href: href || base, repoHref: base, t, push: false, n: null });
    switch (e.type) {
      case "PushEvent": {
        const n = realNumberPlease(p.size) ?? realNumberPlease(p.distinct_size) ?? (Array.isArray(p.commits) ? realNumberPlease(p.commits.length) : null);
        const br = ref(p.ref);
        const cmp = ok && SHA.test(p.before || "") && SHA.test(p.head || "") && !/^0+$/.test(p.before)
          ? `${base}/compare/${p.before.slice(0, 12)}...${p.head.slice(0, 12)}` : base;
        return { ...mk("Push", n ? `Pushed ${n} commit${n > 1 ? "s" : ""} to ${repo}` : `Pushed to ${repo}`, repo, br, cmp), push: true, n };
      }
      case "PullRequestEvent": {
        let a = act("updated");
        if (a === "closed" && p.pull_request && p.pull_request.merged) a = "merged";
        const n = realNumberPlease(p.number) ?? realNumberPlease(p.pull_request && p.pull_request.number);
        const num = n ? ` #${n}` : "";
        return { ...mk("PR", `${makeItLookFancy(a)} PR${num} in ${repo}`, makeItLookFancy(a) + num, repo, n && ok ? `${base}/pull/${n}` : base), pr: n ? `${full}#${n}` : "" };
      }
      case "PullRequestReviewEvent": {
        const n = realNumberPlease(p.pull_request && p.pull_request.number);
        return mk("Rev", `Reviewed PR${n ? " #" + n : ""} in ${repo}`, n ? `PR #${n}` : "PR", repo, n && ok ? `${base}/pull/${n}` : base);
      }
      case "PullRequestReviewCommentEvent": {
        const n = realNumberPlease(p.pull_request && p.pull_request.number);
        return mk("Note", `Commented on PR${n ? " #" + n : ""} in ${repo}`, n ? `PR #${n}` : "PR", repo, n && ok ? `${base}/pull/${n}` : base);
      }
      case "IssuesEvent": {
        const n = realNumberPlease(p.issue && p.issue.number);
        const a = makeItLookFancy(act("updated"));
        return mk("Issue", `${a} issue${n ? " #" + n : ""} in ${repo}`, a + (n ? ` #${n}` : ""), repo, n && ok ? `${base}/issues/${n}` : base);
      }
      case "IssueCommentEvent": {
        const n = realNumberPlease(p.issue && p.issue.number);
        const kind = p.issue && p.issue.pull_request ? "PR" : "issue";
        return mk("Note", `Commented on ${kind}${n ? " #" + n : ""} in ${repo}`, n ? `#${n}` : kind, repo, n && ok ? `${base}/issues/${n}` : base);
      }
      case "CommitCommentEvent": return mk("Note", `Commented on a commit in ${repo}`, "commit", repo);
      case "CreateEvent": {
        const kind = chopItShort(p.ref_type, 20) || "ref";
        if (kind === "repository") return mk("New", `Created ${repo}`, repo, "repository");
        return mk("New", `Created ${kind} ${ref(p.ref)} in ${repo}`.replace(/\s+/g, " "), `${kind} ${ref(p.ref)}`.trim(), repo);
      }
      case "DeleteEvent": {
        const kind = chopItShort(p.ref_type, 20) || "ref";
        return mk("Del", `Deleted ${kind} ${ref(p.ref)} in ${repo}`.replace(/\s+/g, " "), `${kind} ${ref(p.ref)}`.trim(), repo);
      }
      case "WatchEvent": return mk("Star", `Starred ${full}`, full, "");
      case "ForkEvent": return mk("Fork", `Forked ${full}`, full, "");
      case "ReleaseEvent": {
        const tag = chopItShort(p.release && p.release.tag_name, 40);
        return mk("Rel", `Released ${tag ? tag + " of " : ""}${repo}`, tag || "release", repo, ok ? `${base}/releases` : base);
      }
      case "PublicEvent": return mk("Pub", `Made ${repo} public`, repo, "now public");
      case "GollumEvent": return mk("Wiki", `Edited the ${repo} wiki`, "wiki", repo, ok ? `${base}/wiki` : base);
      case "MemberEvent": return mk("Team", `Added a collaborator to ${repo}`, repo, "collaborator");
      default: return mk(e.type.replace(/Event$/, "").replace(/[^A-Za-z]/g, "").slice(0, 5) || "Event", `${e.type.replace(/Event$/, "")} in ${repo}`, repo, "");
    }
  }

  /* Merge repeats: pushes to one repo become "×N", a PR's steps become its latest one. */
  function squashTheSpam(list) {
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
        prev.href = prev.repoHref; // several pushes: link the repo
      } else out.push({ ...x, key, count: 1, subs: x.sub ? [x.sub] : [] });
    }
    return out;
  }

  async function fetchLateAsShitEvents(user) {
    try {
      const ev = await NT.fetchJSON(`https://api.github.com/users/${encodeURIComponent(user)}/events/public?per_page=30`, { timeout: 9000 });
      if (!Array.isArray(ev)) throw new Error("unexpected payload");
      G.errEv = ""; G.retryEv = 0;
      // the API isn't in order, whatever it says
      return { user, list: ev.map((e) => explainWhatYouDid(e, user)).filter(Boolean).sort((a, b) => b.t - a.t) };
    } catch (e) {
      G.errEv = githubSaysNo(e);
      G.retryEv = Date.now() + (G.errEv === "rate" ? 15 : 2) * MIN; // don't hammer it every minute
      throw e;
    }
  }

  /* GitHub's event feed can be days late. Repo push times aren't, so use those.
     Commits are only fetched when a repo moved. Best thing in this file. */
  const COMMITS_KEY = "c.mon.gh.commits";
  async function fetchCommitCrimes(r) {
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
      msg: top && top.commit ? chopItShort(String(top.commit.message || "").split("\n")[0], 90) : "",
      href: top && typeof top.html_url === "string" && top.html_url.startsWith("https://github.com/") ? top.html_url : "",
      t: top ? when(top) : 0,
    };
    const next = NT.store.get(COMMITS_KEY) || {};
    next[r.full] = { pushed: r.pushed, v };
    for (const k of Object.keys(next).slice(0, -24)) delete next[k];   // keep it small
    NT.store.set(COMMITS_KEY, next);
    return v;
  }
  async function fetchActuallyFreshPushes(user) {
    const list = await NT.fetchJSON(`https://api.github.com/users/${encodeURIComponent(user)}/repos?sort=pushed&per_page=10&type=owner`, { timeout: 9000, maxBytes: 2_000_000 });
    if (!Array.isArray(list)) throw new Error("unexpected payload");
    const recent = list
      .map((r) => ({ full: chopItShort(r && r.full_name, 120), pushed: Date.parse(r && r.pushed_at), branch: chopItShort(r && r.default_branch, 60) }))
      .filter((r) => GH_REPO.test(r.full) && Number.isFinite(r.pushed) && Date.now() - r.pushed < GH_RECENT)
      .slice(0, GH_REPOS);
    const rows = await Promise.all(recent.map(async (r) => {
      let c = null;
      try { c = await fetchCommitCrimes(r); } catch { /* the push time alone is still useful */ }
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

  /* THE PANEL */
  function buildTheGithubBox() {
    if (!githubBox) return null;
    const head = K.title("GitHub", " "), open = el("div"), recent = el("section"), rbody = el("div");
    const name = K.write({ label: "Username", value: ghUser(), keep: true, onAdd: (v) => { v = v.replace(/^@/, ""); if (!GH_USER.test(v)) return "Letters, numbers and hyphens only."; NT.set("github.user", v); return ""; } });
    recent.append(K.sub("Lately"), rbody);
    githubBox.replaceChildren(head, open, recent, name);
    return { say: head.lastChild, name: name.querySelector("input"), open, recent, rbody };
  }
  function ghHead(user) { if (G.ui && document.activeElement !== G.ui.name) G.ui.name.value = user || ""; }
  /* title gets the width, repo and age go under it */
  function ghRow(x, user) {
    const li = el("li", "story gh");
    li.append(NT.link(x.href, "story-t", x.title), el("p", "story-m", [x.repo ? shortRepo(x.repo, user) : "", x.draft ? "draft" : "", K.ago(x.c)].filter(Boolean).join(", ")));
    li.title = `${x.repo || ""} #${x.num}${x.comments ? `, ${addAnSMaybe(x.comments, "comment")}` : ""}${x.labels.length ? `, ${x.labels.join(", ")}` : ""}`;
    return li;
  }
  function ghGroup(name, items, user, kind) {
    const out = [K.sub(name)];
    if (!items.length) return [...out, K.say(`No open ${kind === "pr" ? "pull requests" : "issues"}.`)];
    const ol = el("ol", "stories");
    ol.append(...items.slice(0, GH_COL_ROWS).map((x) => ghRow(x, user)));
    out.push(ol);
    if (items.length > GH_COL_ROWS) {
      const p = el("p", "sh-more"), q = encodeURIComponent(`is:open is:${kind === "pr" ? "pr" : "issue"} user:${user}`);
      p.append(NT.link(`https://github.com/${kind === "pr" ? "pulls" : "issues"}?q=${q}`, "ulink", `${items.length - GH_COL_ROWS} more on GitHub`));
      out.push(p);
    }
    return out;
  }

  function paintUnfinishedBusiness(v, user) {
    if (!G.ui || !v || v.user !== user || !Array.isArray(v.items) || user !== G.user) return; // someone else's cache, ignore
    G.open = v;
    const items = v.items.filter((x) => x && typeof x.title === "string" && typeof x.href === "string" && NT.safeUrl(x.href) && Array.isArray(x.labels));
    const sig = JSON.stringify([user, v.total, items.map((x) => [x.href, x.t, x.comments, x.labels, x.draft])]);
    if (sig === G.osig) return;
    G.osig = sig;
    const prs = items.filter((x) => x.pr), iss = items.filter((x) => !x.pr);
    G.ui.say.textContent = items.length ? "" : `Nothing open on ${user}'s public repos.`;
    G.ui.open.replaceChildren(...(items.length ? [...ghGroup("Pull requests", prs, user, "pr"), ...ghGroup("Issues", iss, user, "issue")] : []));
    snitchOnGithub();
  }

  function paintRepoCrimes(v, user) {
    if (!G.ui || !v || v.user !== user || !Array.isArray(v.list) || user !== G.user) return;
    G.repos = v;
    paintWhatYouDid(G.ev || { user, list: [] }, user);
  }
  function paintWhatYouDid(v, user) {
    if (!G.ui || !v || v.user !== user || !Array.isArray(v.list) || user !== G.user) return;
    if (v !== G.ev && v.list.length) G.ev = v;
    // fresh pushes replace the late-as-shit ones from the feed
    const live = G.repos && G.repos.user === user ? G.repos.list : [];
    const liveRepos = new Set(live.map((x) => x.main));
    const feed = v.list.filter((x) => !(x.push && (liveRepos.has(x.main) || live.length)));
    const list = [...live, ...feed].filter((x) => x && typeof x.text === "string" && Number.isFinite(x.t)).sort((a, b) => b.t - a.t);
    const sig = JSON.stringify(list.map((x) => [x.t, x.text, x.sub]));
    if (sig === G.esig) return;
    G.esig = sig;
    snitchOnGithub();
    G.ui.recent.hidden = !list.length;
    G.ui.rbody.replaceChildren(K.rows(...squashTheSpam(list).slice(0, GH_ACT_ROWS).map((x) => {
      const words = x.live ? x.text : x.push && x.count > 1 ? (x.n ? `Pushed ${x.n} commits to ${x.main}` : `Pushed ${x.count} times to ${x.main}`) : x.text + (x.count > 1 ? `, ${x.count} times` : "");
      return K.line(NT.link(x.href, "rw-m", words), K.ago(x.t));
    })));
  }

  function snitchOnGithub() {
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
      push: ((p) => (p ? { repo: p.main, what: p.sub, t: p.t, url: p.href } : null))(ev.find((x) => x.push)),
    };
    const sig = JSON.stringify(data);
    if (sig !== G.rsig) { G.rsig = sig; NT.report("github", data); }
  }

  function sayItInThePanel(text) {
    G.osig = ""; G.esig = "";
    G.ui.say.textContent = text;
    G.ui.open.replaceChildren();
    G.ui.recent.hidden = true;
    snitchOnGithub();
  }
  const excuseFromGithub = (err, user) =>
    err === "rate" ? "GitHub's limit for anonymous requests was reached. It will retry on its own."
      : err === "404" ? `No GitHub user named “${user}”.`
        : "Couldn't reach GitHub. It will retry on its own.";

  async function goBotherGithub(why) {
    if (!G.ui) return;
    const user = ghUser();
    if (user !== G.user) { G.user = user; G.open = null; G.ev = null; G.repos = null; G.osig = ""; G.esig = ""; }
    ghHead(user);
    if (!user) return sayItInThePanel("Whose repos should Foyer watch? Public ones only, no sign-in.");
    if (!GH_USER.test(user)) return sayItInThePanel("That username isn't one GitHub allows.");
    G.ui.recent.hidden = !G.ui.rbody.querySelector(".rw"); // no heading over nothing
    if (!G.open) G.ui.say.textContent = "Asking GitHub.";
    const force = why === "refresh" || why === "config";
    const now = Date.now(), jobs = [];
    const validOpen = (v) => !!v && v.user === user && Array.isArray(v.items);
    const validEv = (v) => !!v && v.user === user && Array.isArray(v.list);
    if (!force && now < G.retryOpen) { const c = NT.store.get("c.mon.gh.open"); if (c && validOpen(c.v)) paintUnfinishedBusiness(c.v, user); }
    // PRs and issues: every 3 minutes, and when you open the panel
    else jobs.push(cachedButPickyLoad("mon.gh.open", why === "visible" ? MIN : GH_REPO_TTL, validOpen, () => fetchUnfinishedBusiness(user), (v) => paintUnfinishedBusiness(v, user), force));
    if (!force && now < G.retryEv) { const c = NT.store.get("c.mon.github"); if (c && validEv(c.v)) paintWhatYouDid(c.v, user); }
    else jobs.push(cachedButPickyLoad("mon.github", GH_TTL, validEv, () => fetchLateAsShitEvents(user), (v) => paintWhatYouDid(v, user), force));
    // opening the panel also refreshes pushes
    const reposTtl = why === "visible" ? MIN : GH_REPO_TTL;
    jobs.push(cachedButPickyLoad("mon.gh.repos", reposTtl, validEv, () => fetchActuallyFreshPushes(user), (v) => paintRepoCrimes(v, user), force).catch(() => null));
    await Promise.all(jobs);
    if (user !== ghUser() || !G.loop.active) return;
    if (!G.open) {
      if (G.errOpen === "404") return sayItInThePanel(excuseFromGithub("404", user));
      G.osig = "";
      G.ui.say.textContent = excuseFromGithub(G.errOpen, user);
    }
    if (!G.ev && !G.repos) { G.esig = ""; G.ui.recent.hidden = true; }
    snitchOnGithub();
  }

  function wakeUpGithub() {
    if (G.loop.active) return G.loop.busy || undefined; // already running
    G.ui = buildTheGithubBox();
    if (!G.ui) return;
    G.user = ""; G.open = null; G.ev = null; G.repos = null; G.osig = ""; G.esig = "";
    return G.loop.start();
  }

  /* WIRING */
  P.loop = onePainfulLoop("projects", MIN, goPokeMySites);     // 60 s heartbeat, network every 5 min
  G.loop = onePainfulLoop("github", MIN, goBotherGithub);         // 60 s heartbeat, network every 10 min
  S.loop = onePainfulLoop("services", S_TTL, goAskTheServices);   // 3 min

  const MODS = {
    projects: { M: P, init: wakeUpMySites },
    github: { M: G, init: wakeUpGithub },
    services: { M: S, init: wakeUpServices },
  };
  for (const [name, { M, init }] of Object.entries(MODS)) {
    NT.register(name, { init, refresh: () => M.loop.run("refresh") });
  }

  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "projects") && P.loop.active) { P.list = projectList(); paintMySites(); P.loop.run("config"); }
    if (NT.touches(path, "github") && G.loop.active) G.loop.run("config");
    if (NT.touches(path, "services") && S.loop.active) { S.list = serviceList(); S.loop.run("config"); }
    // section toggled: stop or start its timer
    for (const [name, { M, init }] of Object.entries(MODS)) {
      if (!NT.touches(path, "sections." + name)) continue;
      if (!sectionOn(name)) M.loop.stop();
      else if (!M.loop.active) init();
    }
    if (NT.touches(path, "sections")) updateWhatsOnFire();
  });

  /* panel opened, get something fresh */
  NT.on("sheet", ({ id, open }) => {
    if (!open) return;
    if (id === "status") {
      if (P.loop.active) P.loop.run("visible");
    } else if (id === "github") {
      if (G.loop.active) G.loop.run("visible");
    }
  });

  updateWhatsOnFire();
})();

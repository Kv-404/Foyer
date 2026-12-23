/* Focus timer and blocker. Written while not focusing.
   State, shared by every tab: { phase: "idle" | "work" | "rest" | "done", endsAt, paused, len, today: { d, n } }
   background.js does the blocking, we just send it the list and get permission. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el, pad } = NT;
  const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  const today = () => new Date().toLocaleDateString("en-CA");

  let st = { phase: "idle", endsAt: 0, paused: 0, len: 0, today: { d: today(), n: 0 } };
  let box = null, ticker = 0, started = false;
  const whatsThePhase = {};

  /* "https://www.YouTube.com/watch" → "youtube.com", or null */
  NT.toDomain = (v) => {
    let s = String(v || "").trim().toLowerCase();
    if (!s) return null;
    try { if (/^[a-z][a-z\d+.-]*:\/\//.test(s)) s = new URL(s).hostname; } catch { return null; }
    s = s.replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
    return DOMAIN.test(s) ? s : null;
  };

  /* PERMISSION: first thing in the click, or the browser ignores you */
  const whatAccessWeNeed = (sites) => {
    const all = typeof self.NT_blockDomains === "function" ? self.NT_blockDomains(sites.filter((d) => DOMAIN.test(d))) : sites;
    // https only. Ask for anything not in the manifest
    // and the browser refuses the lot without a word.
    return all.map((d) => `https://*.${d}/*`);
  };
  async function allowBlock(sites) {
    if (!NT.isExt || !chrome.permissions) return true;
    const origins = whatAccessWeNeed(sites);
    if (!origins.length) return true;
    try { return await chrome.permissions.request({ origins }); }
    catch (e) { console.error("blocker: permission request refused", e); NT.focus.lastError = String((e && e.message) || e); return false; }
  }
  /* true when we can't block everything on the list yet */
  async function whatWeCantBlockYet(sites) {
    if (!NT.isExt || !chrome.permissions || !sites.length) return false;
    try { return !(await chrome.permissions.contains({ origins: whatAccessWeNeed(sites) })); } catch { return true; }
  }
  function tellTheBouncer() {
    const f = NT.get("focus") || {};
    NT.shared.set("block", {
      on: !!f.block,
      mode: f.blockMode === "always" ? "always" : "focus",
      sites: (Array.isArray(f.sites) ? f.sites : []).filter((d) => DOMAIN.test(d)),
    });
  }

  /* THE TIMER */
  const sufferingLeft = () => (st.paused ? st.paused : Math.max(0, st.endsAt - Date.now()));
  const areWeSuffering = () => (st.phase === "work" || st.phase === "rest") && !st.paused;
  function didWeCountThatOne() { return st.today && st.today.d === today() ? st.today.n : 0; }
  function saveTheSuffering(next) { st = { ...st, ...next }; NT.shared.set("focus", st); drawTheTorture(); }

  function startSuffering(kind) {
    const mins = kind === "rest" ? NT.get("focus.rest") : NT.get("focus.work");
    const len = Math.max(1, Math.min(240, Number(mins) || 25)) * 60e3;
    saveTheSuffering({ phase: kind, len, endsAt: Date.now() + len, paused: 0 });
  }
  function takeACryBreak() { if (areWeSuffering()) saveTheSuffering({ paused: Math.max(1, st.endsAt - Date.now()) }); }
  function backToSuffering() { if (st.paused) saveTheSuffering({ endsAt: Date.now() + st.paused, paused: 0 }); }
  function pretendItNeverHappened() { saveTheSuffering({ phase: "idle", endsAt: 0, paused: 0, len: 0 }); }

  function ding() {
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
    } catch { /* no sound, fine */ }
  }
  function everyFuckingSecond() {
    if (areWeSuffering() && st.endsAt <= Date.now()) {
      if (st.phase === "work") {
        const n = didWeCountThatOne() + 1;
        if (document.visibilityState === "visible") ding();
        saveTheSuffering({ phase: "done", endsAt: 0, paused: 0, today: { d: today(), n } });
      } else {
        saveTheSuffering({ phase: "idle", endsAt: 0, paused: 0 });
      }
      tellEveryone();
      return;
    }
    drawTheNumbers();
  }
  function keepTicking() {
    clearInterval(ticker);
    ticker = areWeSuffering() ? setInterval(everyFuckingSecond, 1000) : 0;
    drawTheTorture();
    everyFuckingSecond();
  }

  /* THE PANEL */
  const prettyClock = (ms) => { const s = Math.ceil(ms / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const K = NT.kit, { btn } = K;
  function buildThePanel() {
    box = NT.$("focus");
    if (!box) return;
    whatsThePhase.time = el("p", "fx-time", "25:00");
    whatsThePhase.bar = el("i", "fx-bar");
    whatsThePhase.lens = el("div", "fx-lens");
    whatsThePhase.actions = el("p", "sh-acts");
    whatsThePhase.count = el("p", "sh-say");
    whatsThePhase.block = el("div", "rows");
    whatsThePhase.sites = el("div", "fx-sites");
    whatsThePhase.add = K.write({ label: "Add a site", ph: "example.com", onAdd: async (v) => {
      const d = NT.toDomain(v), list = NT.get("focus.sites") || [];
      if (!d) return "Write a site like youtube.com.";
      if (list.includes(d)) return "It's already on the list.";
      // you typed it in, so you want it blocked. First one switches the blocker on.
      const first = !NT.get("focus.block") && !list.length;
      if ((NT.get("focus.block") || first) && !(await allowBlock([...list, d]))) return "Your browser needs to allow that site first.";
      NT.set("focus.sites", [...list, d]);
      if (first) { NT.set("focus.blockMode", "focus"); NT.set("focus.block", true); }
      return "";
    } });
    whatsThePhase.note = el("div", "sh-trouble");
    whatsThePhase.head = K.title("Focus timer", " ");
    box.replaceChildren(whatsThePhase.head, whatsThePhase.time, whatsThePhase.bar, whatsThePhase.lens, whatsThePhase.actions, whatsThePhase.count, K.sub("Blocked sites"), whatsThePhase.block, whatsThePhase.note, whatsThePhase.sites, whatsThePhase.add);
  }

  /* every second, just the numbers */
  function drawTheNumbers() {
    if (!box) return;
    const ms = st.phase === "work" || st.phase === "rest" ? sufferingLeft() : (Number(NT.get("focus.work")) || 25) * 60e3;
    const frac = st.len && (st.phase === "work" || st.phase === "rest") ? 1 - ms / st.len : 0;
    whatsThePhase.time.textContent = prettyClock(ms);
    whatsThePhase.bar.style.transform = `scaleX(${frac.toFixed(4)})`;
    document.title = areWeSuffering() ? `${prettyClock(ms)} ${st.phase === "work" ? "Focus" : "Break"}` : "New Tab";
    NT.emit("focus-tick"); // the dock
  }
  /* Two switches: during sessions, or all the time. */
  async function groundYourself(on, always) {
    if (on && !NT.get("focus.block") && !(await allowBlock(NT.get("focus.sites") || []))) { whatsThePhase.note.replaceChildren(el("p", null, "Your browser didn't allow it, so nothing is blocked.")); return; }
    NT.set("focus.blockMode", always ? "always" : "focus");
    NT.set("focus.block", on);
  }
  /* real change: redraw it all */
  let whichLengthButton = 0;
  function drawTheTorture() {
    if (!box) return;
    drawTheNumbers();
    const run = st.phase === "work" || st.phase === "rest", rest = NT.get("focus.rest"), work = Number(NT.get("focus.work")) || 25, n = didWeCountThatOne();
    whatsThePhase.head.lastChild.textContent = st.phase === "work" ? (st.paused ? "Paused." : "You're in a session.") : st.phase === "rest" ? "You're on a break." : st.phase === "done" ? "That session is done." : "";
    whatsThePhase.actions.replaceChildren(...(st.phase === "idle" ? [btn("Start", "btn", () => startSuffering("work"))]
      : st.phase === "done" ? [btn(`Take ${rest} minutes off`, "btn", () => startSuffering("rest")), btn("Go again", "ulink", () => startSuffering("work"))]
        : [st.paused ? btn("Resume", "btn", backToSuffering) : btn("Pause", "btn", takeACryBreak), btn(st.phase === "rest" ? "Skip the break" : "Stop", "ulink", pretendItNeverHappened)]));
    whatsThePhase.lens.hidden = run;
    if (whichLengthButton !== work) { whichLengthButton = work; whatsThePhase.lens.replaceChildren(NT.choose({ label: "Minutes", cls: "words", value: work, options: [...new Set([15, 25, 50, 90, work])].sort((a, b) => a - b).map((m) => ({ value: m, label: String(m) })), onPick: (m) => { whichLengthButton = m; NT.set("focus.work", m); } }), el("span", null, "minutes")); }
    whatsThePhase.count.textContent = n ? `${n} session${n === 1 ? "" : "s"} today.` : "";

    // the blocker
    const f = NT.get("focus") || {}, sites = Array.isArray(f.sites) ? f.sites : [];
    whatsThePhase.block.replaceChildren(
      K.toggle({ label: "Block during sessions", hint: sites.length ? "" : "Turns on when you add a site.", isOn: () => NT.get("focus.block"), flip: () => groundYourself(!NT.get("focus.block"), false) }),
      K.toggle({ label: "Block all the time", isOn: () => NT.get("focus.block") && NT.get("focus.blockMode") === "always", flip: () => groundYourself(true, !(NT.get("focus.block") && NT.get("focus.blockMode") === "always")) }));
    whatsThePhase.sites.replaceChildren(...(sites.length ? [K.words(sites.map((d) => ({ label: d, isOn: () => (NT.get("focus.sites") || []).includes(d), flip: () => NT.set("focus.sites", (NT.get("focus.sites") || []).filter((x) => x !== d)) })))] : []));
    whatsThePhase.note.replaceChildren();
    if (f.block && sites.length) whatWeCantBlockYet(sites).then((need) => {
      if (!need) return;
      const p = el("p", null, "Your browser hasn't allowed Foyer to block these yet. ");
      p.append(btn("Allow", "ulink", async () => { if (await allowBlock(sites)) drawTheTorture(); }));
      whatsThePhase.note.replaceChildren(p);
    });
  }

  function tellEveryone() {
    NT.report("focus", { phase: st.phase, left: sufferingLeft(), paused: !!st.paused, n: didWeCountThatOne() });
  }

  /* What the dock shows: phase, time, how far along, today's count. */
  function now() {
    const on = st.phase === "work" || st.phase === "rest", ms = on ? sufferingLeft() : (Number(NT.get("focus.work")) || 25) * 60e3;
    return { phase: st.phase, paused: !!st.paused, text: prettyClock(ms), frac: on && st.len ? 1 - ms / st.len : 0, n: didWeCountThatOne() };
  }
  NT.focus = { allowBlock, missing: whatWeCantBlockYet, start: startSuffering, pause: takeACryBreak, resume: backToSuffering, reset: pretendItNeverHappened, now, mirrorBlock: tellTheBouncer, originsFor: whatAccessWeNeed };

  NT.register("focus", {
    async init() {
      if (started) return;
      started = true;
      buildThePanel();
      const saved = await NT.shared.get("focus");
      if (saved && typeof saved === "object") st = { ...st, ...saved };
      NT.shared.on("focus", (v) => { if (v && typeof v === "object") { st = { ...st, ...v }; keepTicking(); tellEveryone(); } });
      NT.on("settings", ({ path }) => {
        if (NT.touches(path, "focus")) { drawTheTorture(); if (path !== "focus.work" && path !== "focus.rest") tellTheBouncer(); }
      });
      tellTheBouncer();
      keepTicking();
      tellEveryone();
      setInterval(tellEveryone, 30e3);
    },
  });
})();

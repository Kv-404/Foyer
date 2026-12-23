/* My day and Read later (side panels), and the bars at the edges. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const shelf = NT.$("shelf");
  if (!shelf) return;

  /* WHAT YOU PROMISED TO DO TODAY */
  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  const str = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
  const DAY = /^\d{4}-\d\d-\d\d$/;
  const makeUpAnId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).slice(0, 36);
  const CLEAN = {
    tasks: (v) => (Array.isArray(v) ? v : []).filter(isObj).map((t) => ({ id: str(t.id, 36) || makeUpAnId(), text: str(t.text, 200), done: t.done === true })).filter((t) => t.text).slice(0, 200),
    deadlines: (v) => (Array.isArray(v) ? v : []).filter(isObj).map((t) => ({ id: str(t.id, 36) || makeUpAnId(), text: str(t.text, 120), date: str(t.date, 10) })).filter((t) => t.text && DAY.test(t.date)).slice(0, 100),
    note: (v) => (typeof v === "string" ? v.slice(0, 20000) : ""),
    later: (v) => { const seen = new Set(); return (Array.isArray(v) ? v : []).filter(isObj).map((t) => ({ id: str(t.id, 36) || makeUpAnId(), url: NT.safeUrl(t.url), title: str(t.title, 200), read: t.read === true })).filter((t) => t.url && !seen.has(t.url) && seen.add(t.url)).slice(0, 200); },
  };
  const data = { tasks: [], deadlines: [], note: "", later: [] };
  const paintOf = { tasks: () => paintBrokenPromises(), deadlines: () => paintImpendingDoom(), note: () => paintMyRamblings(), later: () => { paintGoodIntentions(); NT.emit("later"); } };
  function saveAndRepaint(part, v) { data[part] = CLEAN[part](v); NT.shared.set("desk." + part, data[part]); paintOf[part](); }
  NT.desk = {
    all: () => JSON.parse(JSON.stringify(data)),
    /* From an import: take what's there, check all of it. */
    load(o) { if (isObj(o)) for (const k of Object.keys(CLEAN)) if (k in o) saveAndRepaint(k, o[k]); },
    clean: (o) => Object.fromEntries(Object.keys(CLEAN).filter((k) => isObj(o) && k in o).map((k) => [k, CLEAN[k](o[k])])),
    anythingSaved: () => data.later.length > 0,
    keys: Object.keys(CLEAN).map((k) => "desk." + k),
  };

  /* Every side tool is a few slim bars on the edge of the screen. Point at them and they stretch out and talk. */
  function slimJims(id, title) {
    const root = el("section", "spot"), h = el("h2", "fly-h", title), sum = el("span", "fly-s"), body = el("div", "blk-b");
    root.id = "b-" + id;
    root.hidden = true;
    root.tabIndex = 0;
    root.setAttribute("role", "group");
    h.append(sum);
    root.append(h, body);
    shelf.append(root);
    /* state "" means there's nothing to say, so the whole thing fucks off */
    const set = (state, say, list) => {
      const some = !!(list && list.length);
      root.hidden = !state;
      root.toggleAttribute("data-many", some && list.length > 7);
      root.setAttribute("aria-label", say ? `${title}: ${say}` : title);
      sum.textContent = some ? say : "";
      body.replaceChildren(...(state ? [rows(...(some ? list : [state === "idle" && say === ADD ? oneLittleLine(ADD, "", state, "", () => NT.settings.open("developer")) : oneLittleLine(say, "", state)]))] : []));
    };
    return { set };
  }
  const ADD = "Add one";
  const K = NT.kit, { btn, line, rows } = K;
  function makeYeetButton(label, fn) {
    const b = btn("", "rw-x", fn);
    b.setAttribute("aria-label", label);
    b.title = "Remove";
    b.append(NT.svg("0 0 24 24", [["path", { d: "M6 6l12 12M18 6L6 18" }]]));
    return b;
  }

  /* TASKS */
  const clearDoneSpot = el("span", "blk-note");
  const tList = rows(), tForm = el("form", "day-add"), tIn = el("input", "rw-in");
  tIn.placeholder = "Add a task"; tIn.maxLength = 200; tIn.autocomplete = "off"; tIn.setAttribute("aria-label", "Add a task");
  tForm.append(tIn, clearDoneSpot);
  tForm.onsubmit = (e) => {
    e.preventDefault();
    const text = tIn.value.trim();
    if (!text) return;
    const open = data.tasks.filter((t) => !t.done), done = data.tasks.filter((t) => t.done);
    saveAndRepaint("tasks", [...open, { id: makeUpAnId(), text, done: false }, ...done]);
    tIn.value = "";
    tList.scrollTop = tList.scrollHeight;
  };
  function paintBrokenPromises() {
    const open = data.tasks.filter((t) => !t.done), done = data.tasks.filter((t) => t.done);
    clearDoneSpot.replaceChildren(...(done.length ? [btn("Clear done", "ulink", () => saveAndRepaint("tasks", data.tasks.filter((t) => !t.done)))] : []));
    const act = document.activeElement, at = tList.contains(act) ? act.dataset.k : "";
    const lis = [...open, ...done].map((t) => {
      const lab = el("label", "rw-m"), c = el("input");
      c.type = "checkbox"; c.checked = t.done; c.dataset.k = "c" + t.id;
      c.onchange = () => saveAndRepaint("tasks", data.tasks.map((x) => (x.id === t.id ? { ...x, done: c.checked } : x)));
      lab.append(c, el("span", null, t.text));
      const li = line(lab, null, "td-i");
      li.dataset.done = String(t.done);
      li.append(makeYeetButton(`Remove ${t.text}`, () => { saveAndRepaint("tasks", data.tasks.filter((x) => x.id !== t.id)); tIn.focus(); }));
      return li;
    });
    howManyLeft("tasks", open.length);
    tList.replaceChildren(...(lis.length ? lis : [el("li", "blk-say", "Nothing to do.")]));
    if (at) { const n = tList.querySelector(`[data-k="${CSS.escape(at)}"]`); if (n) n.focus(); }
  }

  /* DEADLINES */
  const midnightOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const turnIntoDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const iso = (d) => `${d.getFullYear()}-${NT.pad(d.getMonth() + 1)}-${NT.pad(d.getDate())}`;
  const daysUntilDoom = (s) => Math.round((turnIntoDate(s) - midnightOf(new Date())) / 864e5);
  const breakItToThemGently = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`);
  const sortedDoom = () => data.deadlines.map((d) => ({ ...d, left: daysUntilDoom(d.date) })).sort((a, b) => a.left - b.left);
  const dList = rows(), dForm = el("form", "day-add"), dIn = el("input", "rw-in"), dDate = el("input", "dl-date"), dDays = el("div", "dl-days");
  dIn.placeholder = "Add a deadline"; dIn.maxLength = 120; dIn.autocomplete = "off"; dIn.setAttribute("aria-label", "Add a deadline");
  dDate.type = "date"; dDate.tabIndex = -1; dDate.setAttribute("aria-label", "Pick a date");
  dForm.append(dIn);
  const addMoreDoom = (date) => { const text = dIn.value.trim(); if (!text || !date) return; dIn.value = ""; dDate.value = ""; dDays.hidden = true; saveAndRepaint("deadlines", [...data.deadlines, { id: makeUpAnId(), text, date }]); dIn.focus(); };
  dForm.onsubmit = (e) => { e.preventDefault(); if (dIn.value.trim()) { howScrewedAmI(); const b = dDays.querySelector("button"); if (b) b.focus(); } };
  dDate.onchange = () => addMoreDoom(dDate.value);
  /* Start typing and it offers today, tomorrow, the two days after, or any date. */
  function howScrewedAmI() {
    const on = !!dIn.value.trim();
    if (on === !dDays.hidden) return;
    dDays.hidden = !on;
    if (!on) return;
    const day = (i) => { const d = midnightOf(new Date()); d.setDate(d.getDate() + i); return d; };
    dDays.replaceChildren(el("span", "sr-only", "Due"), ...[0, 1, 2, 3].map((i) => btn(i === 0 ? "Today" : i === 1 ? "Tomorrow" : day(i).toLocaleDateString("en", { weekday: "short" }), "ulink", () => addMoreDoom(iso(day(i))))),
      btn("Other", "ulink", () => { try { dDate.showPicker(); } catch { dDate.focus(); } }), dDate);
  }
  dIn.oninput = howScrewedAmI;
  dDays.hidden = true;
  function paintImpendingDoom() {
    const list = sortedDoom();
    const lis = list.map((d) => {
      const li = line(d.text, breakItToThemGently(d.left), "dl-i");
      li.dataset.s = d.left < 0 ? "past" : d.left <= 2 ? "soon" : "later";
      li.lastChild.title = turnIntoDate(d.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
      li.append(makeYeetButton(`Remove ${d.text}`, () => saveAndRepaint("deadlines", data.deadlines.filter((x) => x.id !== d.id))));
      return li;
    });
    howManyLeft("deadlines", list.filter((d) => d.left >= 0).length);
    dList.replaceChildren(...(lis.length ? lis : [el("li", "blk-say", "Exams, bills, birthdays.")]));
  }

  /* NOTES: a textarea. Never gave me shit. */
  const area = el("textarea", "nt-area");
  area.placeholder = "Write anything. It saves by itself."; area.maxLength = 20000; area.setAttribute("aria-label", "Notes");
  let noteT = 0;
  const saveMyRamblings = () => { clearTimeout(noteT); noteT = 0; if (area.value !== data.note) { data.note = CLEAN.note(area.value); NT.shared.set("desk.note", data.note); } };
  area.oninput = () => { clearTimeout(noteT); noteT = setTimeout(saveMyRamblings, 350); };
  area.onblur = saveMyRamblings;
  addEventListener("pagehide", saveMyRamblings);
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveMyRamblings(); });
  /* MY DAY: three words on top, the rest underneath. Press a word, get that bit */
  const bits = [["tasks", "Tasks", [tForm, tList], tIn], ["deadlines", "Deadlines", [dForm, dDays, dList], dIn], ["notes", "Notes", [area], area]];
  const dayTabs = el("div", "day-tabs"), DAY_TAB = "day.tab";
  dayTabs.setAttribute("role", "tablist");
  dayTabs.setAttribute("aria-label", "My day");
  let whichBit = "tasks";
  const bitsOnScreen = bits.map(([id, name, kids, box]) => {
    const b = btn(name, "day-tab", () => showThisBit(id, true)), n = el("span", "day-n"), p = el("section", "day-p day-" + id);
    b.setAttribute("role", "tab"); b.id = "day-tab-" + id; b.append(n);
    p.setAttribute("role", "tabpanel"); p.setAttribute("aria-labelledby", b.id); p.append(...kids);
    dayTabs.append(b);
    return { id, b, n, p, box };
  });
  function showThisBit(id, andType) {
    whichBit = bitsOnScreen.some((x) => x.id === id) ? id : "tasks";
    for (const x of bitsOnScreen) { const on = x.id === whichBit; x.p.hidden = !on; x.b.setAttribute("aria-selected", String(on)); x.b.tabIndex = on ? 0 : -1; if (on && andType) x.box.focus({ preventScroll: true }); }
    NT.store.set(DAY_TAB, whichBit);
  }
  dayTabs.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], i = bitsOnScreen.findIndex((x) => x.b === document.activeElement);
    if (!d || i < 0) return;
    e.preventDefault();
    const next = bitsOnScreen[(i + d + bitsOnScreen.length) % bitsOnScreen.length];
    showThisBit(next.id);
    next.b.focus();
  });
  /* how many are left. Zero shows nothing, zero is nobody's business */
  const howManyLeft = (id, n) => { bitsOnScreen.find((x) => x.id === id).n.textContent = n || ""; };
  NT.$("day").replaceChildren(dayTabs, ...bitsOnScreen.map((x) => x.p));
  showThisBit(NT.store.get(DAY_TAB) || "tasks");
  NT.on("sheet", ({ id, open }) => { if (id === "day" && open) showThisBit(whichBit, true); });
  const paintMyRamblings = () => { if (!noteT && area.value !== data.note) area.value = data.note; };

  /* SMALL VIEWS of the big panels */
  /* READ LATER: pages you'll definitely get round to */
  const lList = rows(), lForm = el("form", "day-add"), lIn = el("input", "rw-in"), lMsg = el("span", "blk-note");
  lIn.placeholder = "Paste a link"; lIn.maxLength = 2000; lIn.autocomplete = "off"; lIn.spellcheck = false; lIn.setAttribute("aria-label", "Paste a link to read later");
  lMsg.setAttribute("aria-live", "polite");
  lForm.append(lIn, lMsg);
  NT.$("later").replaceChildren(K.title("Read later", NT.isExt ? "Right-click any page to save it here." : ""), lList, lForm);
  /* No title? The end of the address usually says it. */
  const guessTheTitle = (u) => { try { const x = new URL(u), bit = decodeURIComponent(x.pathname.split("/").filter(Boolean).pop() || "").replace(/\.\w{2,5}$/, "").replace(/[-_+]+/g, " ").trim(); return /[a-z]{3}/i.test(bit) && bit.length > 4 ? bit.charAt(0).toUpperCase() + bit.slice(1) : NT.hostOf(u); } catch { return NT.hostOf(u); } };
  const clearRead = () => (data.later.some((x) => x.read) ? [btn("Clear read", "ulink", () => saveAndRepaint("later", data.later.filter((x) => !x.read)))] : []);
  lIn.oninput = () => lMsg.replaceChildren(...clearRead());
  lForm.onsubmit = (e) => {
    e.preventDefault();
    const v = lIn.value.trim();
    if (!v) return;
    const u = NT.safeUrl(/^https?:\/\//i.test(v) ? v : "https://" + v);
    if (!u || /\s/.test(v) || !NT.hostOf(u).includes(".")) { lMsg.textContent = "Not a link"; return; }
    saveAndRepaint("later", [{ id: makeUpAnId(), url: u, title: "", read: false }, ...data.later.filter((x) => x.url !== u)]);
    lIn.value = "";
    lList.scrollTop = 0;
  };
  function paintGoodIntentions() {
    const lis = [...data.later.filter((x) => !x.read), ...data.later.filter((x) => x.read)].map((x) => {
      const name = x.title || guessTheTitle(x.url), a = NT.link(x.url, "rw-m lt-a", ""), i = el("span", "lt-i", NT.hostOf(x.url).charAt(0).toUpperCase());
      NT.siteIcon(x.url, [32, 64]).then((img) => { if (img) i.replaceChildren(img); });
      i.setAttribute("aria-hidden", "true");
      a.append(i, el("span", null, name));
      a.title = `${name}\n${NT.hostOf(x.url)}`;
      const done = () => { if (!x.read) saveAndRepaint("later", data.later.map((y) => (y.id === x.id ? { ...y, read: true } : y))); };
      a.addEventListener("click", done);
      a.addEventListener("auxclick", (e) => { if (e.button === 1) done(); });
      const li = line(a, null, "lt");
      li.dataset.read = String(x.read);
      li.append(makeYeetButton(`Remove ${name}`, () => { saveAndRepaint("later", data.later.filter((y) => y.id !== x.id)); lIn.focus(); }));
      return li;
    });
    lList.replaceChildren(...(lis.length ? lis : [el("li", "blk-say", "Nothing saved.")]));
    lMsg.replaceChildren(...clearRead());
  }
  /* the worker only shows "Read later" in the right-click menu while this card is on */
  const tellTheWorker = () => { const on = NT.get("sections.later") === true; NT.shared.get("later").then((v) => { if (!v || v.on !== on) NT.shared.set("later", { on }); }); };
  tellTheWorker();
  NT.on("settings", ({ path }) => { if (NT.touches(path, "sections")) tellTheWorker(); });

  /* one bar. The name and how it's doing stay hidden until you point at it */
  const oneLittleLine = (NT.edgeRow = (name, url, state, note, fn) => {
    const li = el("li", "eg"), x = el("span", "eg-x");
    li.dataset.s = state || "wait";
    x.append(fn ? btn(name, "eg-t", fn) : url ? NT.link(url, "eg-t", name) : el("span", "eg-t", name), el("span", "eg-n", note || ""));
    li.append(el("i", "eg-bar"), x);
    return li;
  });
  const many = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
  const G = slimJims("github", "GitHub");
  function paintProofOfWork() {
    const s = NT.state.github, u = NT.get("github.user");
    if (!u) return G.set("idle", ADD);
    if (!s) return G.set("wait", "Checking");
    const list = [], p = s.push;
    if (p && p.repo) { const li = oneLittleLine(`Pushed to ${p.repo}`, NT.safeUrl(p.url) || "", "up", K.ago(p.t)); li.title = p.what || ""; list.push(li); } // proof I did something today
    if (s.openPRs) list.push(oneLittleLine(many(s.openPRs, "pull request"), "https://github.com/pulls", "git", "open"));
    if (s.openIssues) list.push(oneLittleLine(many(s.openIssues, "issue"), "https://github.com/issues", "git", "open"));
    G.set(list.length ? "on" : "idle", list.length ? "" : "Nothing waiting", list);
  }

  const SW = slimJims("projects", "My sites");
  function paintIsMyShitUp() {
    const list = (NT.get("projects") || []).filter((p) => p && NT.safeUrl(p.url)), all = (NT.state.projects && NT.state.projects.all) || [];
    if (!list.length) return SW.set("idle", ADD);
    const now = list.map((p) => { const r = all.find((x) => NT.safeUrl(x.url) === NT.safeUrl(p.url)), s = r ? r.state : ""; return { p, r, s: s === "down" ? "bad" : s === "warn" || s === "slow" ? "warn" : s === "up" ? "up" : "wait" }; });
    const dead = now.filter((x) => x.s === "bad").length, meh = now.filter((x) => x.s === "warn").length;
    SW.set("on", dead ? `${dead} down` : meh ? `${meh} acting up` : now.some((x) => x.s === "wait") ? "Checking" : "All up", now.map(({ p, r, s }) =>
      oneLittleLine(p.name || NT.hostOf(p.url), p.url, s, s === "wait" ? "" : s === "bad" ? `down${r.since ? ` since ${NT.fmtTime(new Date(r.since))}` : ""}` : s === "warn" && r.state === "warn" ? "error" : r.ms != null ? `${r.ms} ms` : "up")));
  }
  const SV = slimJims("services", "Service status");
  function paintBlameList() {
    const list = NT.get("services") || [], all = (NT.state.services && NT.state.services.all) || [], why = (NT.state.services && NT.state.services.bad) || [];
    if (!list.length) return SV.set("idle", ADD);
    const now = list.map((x) => { const r = all.find((y) => y.name === x.name), l = r && r.level; return { x, s: !r ? "wait" : l === "ok" ? "up" : l === "bad" || l === "warn" ? l : "idle", b: why.find((y) => y.name === x.name) }; });
    const ill = now.filter((y) => y.s === "bad" || y.s === "warn").length;
    SV.set("on", ill ? `${many(ill, "problem")}` : now.some((y) => y.s === "wait") ? "Checking" : now.some((y) => y.s === "idle") ? "Some didn't answer" : "All working", now.map(({ x, s, b }) => oneLittleLine(x.name, x.url, s, s === "up" ? "working" : s === "wait" ? "" : b ? b.desc : "no answer")));
  }

  /* ports.js fills this one. Nothing running, no bars */
  const PT = slimJims("localhost", "Ports");
  NT.portsDot = (list) => PT.set(list.length ? "up" : "", list.length ? `${list.length} running` : "", list);

  /* KEEPING IT FRESH */
  const WHO_PAINTS_WHAT = { github: paintProofOfWork, projects: paintIsMyShitUp, services: paintBlameList };
  NT.on("data", (k) => { if (WHO_PAINTS_WHAT[k]) WHO_PAINTS_WHAT[k](); });
  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "github")) paintProofOfWork();
    if (["services", "projects", "sections"].some((k) => NT.touches(path, k))) { paintIsMyShitUp(); paintBlameList(); }
  });
  const everyDamnMinute = () => { paintImpendingDoom(); paintProofOfWork(); };
  setInterval(() => { if (!document.hidden) everyDamnMinute(); }, 30e3);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) everyDamnMinute(); });

  [paintBrokenPromises, paintImpendingDoom, paintGoodIntentions, paintProofOfWork, paintIsMyShitUp, paintBlameList].forEach((f) => f());
  /* First frame: last known state. Then the shared store corrects it. */
  const LAST = "desk.last";
  const rememberForNextTime = () => NT.store.set(LAST, data);
  { const was = NT.store.get(LAST); if (isObj(was)) for (const part of Object.keys(CLEAN)) if (part in was) { data[part] = CLEAN[part](was[part]); paintOf[part](); } }
  for (const part of Object.keys(CLEAN)) {
    NT.shared.get("desk." + part).then((v) => { const next = CLEAN[part](v === undefined || v === null ? undefined : v); if (JSON.stringify(next) !== JSON.stringify(data[part])) { data[part] = next; paintOf[part](); } rememberForNextTime(); });
    NT.shared.on("desk." + part, (v) => { const next = CLEAN[part](v); if (JSON.stringify(next) !== JSON.stringify(data[part])) { data[part] = next; paintOf[part](); } rememberForNextTime(); });
  }
})();

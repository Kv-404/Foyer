/* Which of your nine abandoned dev servers are still running. Only talks to this computer, never reads replies. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT || !NT.loop) return;
  const { el } = NT;
  const EVERY = 10e3, LOOK_EVERY = 60e3, TIMEOUT = 1500, KEY = "mon.ports", MAX = 24, NAME_MAX = 24;
  const isMac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
  const S = { ports: [], up: null, found: [], looked: 0, rsig: "" };
  const isThatEvenAPort = (n) => Number.isInteger(n) && n >= 1 && n <= 65535;
  const portsWeWatch = () => [...new Set((NT.get("ports") || []).map(Number).filter(isThatEvenAPort))].slice(0, MAX);
  const portNicknames = () => { const v = NT.get("portNames"); return v && typeof v === "object" ? v : {}; };
  const whatDoWeCallIt = (p) => String(portNicknames()[p] || "").slice(0, NAME_MAX);
  const whereItLives = (p) => `http://localhost:${p}/`;

  /* Any answer means it's alive, even an error. Only a refused connection or timeout means dead.
     Tries cors, then no-cors. Took ages. It's right. */
  const BASE = { method: "GET", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };
  const dontReadJustLeave = (r) => { if (r && r.body) r.body.cancel().catch(() => {}); };
  async function knockKnock(port) {
    if (NT.isExt) {
      try { dontReadJustLeave(await fetch(whereItLives(port), { ...BASE, mode: "cors", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) })); return true; }
      catch (e) { if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return false; }
    }
    try { dontReadJustLeave(await fetch(whereItLives(port), { ...BASE, mode: "no-cors", redirect: "follow", signal: AbortSignal.timeout(TIMEOUT) })); return true; }
    catch { return false; }
  }

  /* CHANGES */
  /* Call it inside the click, or no permission prompt. */
  const begForAccess = () => { if (NT.isExt) NT.ensureOrigins(["http://localhost/", "http://127.0.0.1/"]); };
  function adoptPort(port, name) {
    const ports = portsWeWatch();
    if (!isThatEvenAPort(port)) return "Enter a port number from 1 to 65535.";
    if (ports.includes(port)) return `${port} is already on your list.`;
    if (ports.length >= MAX) return `That's the limit of ${MAX} ports.`;
    begForAccess();
    if (name) NT.set("portNames", { ...portNicknames(), [port]: name.slice(0, NAME_MAX) });
    S.found = S.found.filter((p) => p !== port);
    NT.set("ports", [...ports, port]);
    return "";
  }
  function abandonPort(port) {
    const n = portNicknames();
    delete n[port];
    NT.set("portNames", Object.keys(n).length ? n : null);
    NT.set("ports", portsWeWatch().filter((p) => p !== port));
  }

  /* THE LIST */
  const littleCross = () => NT.svg("0 0 24 24", [["path", { d: "M6 6l12 12M18 6L6 18" }]]);
  function makeOnePortRow(p) {
    const on = !!S.up && S.up.has(p), li = el("li", "rw port"), name = whatDoWeCallIt(p);
    li.dataset.on = String(on);
    const main = on ? NT.link(whereItLives(p), "rw-m") : el("span", "rw-m");
    main.append(...(name ? [el("b", null, name), " " + p] : [el("b", null, p)]));
    if (on) main.title = `Open localhost:${p}`;
    const x = el("button", "rw-x");
    x.type = "button";
    x.setAttribute("aria-label", `Stop watching port ${p}`);
    x.title = "Remove";
    x.append(littleCross());
    x.onclick = () => abandonPort(p);
    const dot = el("span", "dot");
    dot.dataset.s = on ? "up" : "";
    li.append(dot, main, el("span", "rw-r", !S.up ? "" : on ? "running" : "off"), x);
    return li;
  }
  /* Running but not on your list. Probably yours. Probably from March. */
  function strayServerRow(p) {
    const li = el("li", "rw port"), b = el("button", "ulink", "add"), main = NT.link(whereItLives(p), "rw-m"), r = el("span", "rw-r");
    li.dataset.on = "true";
    main.append(el("b", null, p));
    b.type = "button";
    b.setAttribute("aria-label", `Add port ${p}`);
    b.onclick = () => adoptPort(p, "");
    r.append("running ", b);
    li.append(main, r);
    return li;
  }
  /* "3000", ":3000", "3000 shop", "http://localhost:3000/x": all fine */
  function makeThePortForm() {
    const f = el("form", "port-form"), n = el("input", "input"), t = el("input", "input"), b = el("button", "btn", "Add"), msg = el("p", "port-msg");
    n.placeholder = "Port, like 3000"; n.maxLength = 60; t.placeholder = "Name (optional)"; t.maxLength = 24;
    for (const x of [n, t]) { x.autocomplete = "off"; x.spellcheck = false; x.oninput = () => { msg.textContent = ""; }; }
    n.setAttribute("aria-label", "Port number"); t.setAttribute("aria-label", "Name");
    b.type = "submit";
    msg.setAttribute("aria-live", "polite");
    f.append(n, t, b, msg);
    f.onsubmit = (e) => {
      e.preventDefault();
      const m = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)?:?(\d{1,5})(?:[/?#]\S*)?(?:\s+(.+))?$/i.exec(n.value.trim());
      const err = adoptPort(m ? Number(m[1]) : NaN, (t.value || (m && m[2]) || "").replace(/\s+/g, " ").trim());
      if (err) { msg.textContent = err; n.focus(); return; }
      n.value = t.value = "";
      n.focus();
    };
    return f;
  }
  let whatTheDotKnows = "";
  function drawTheDamnPorts() {
    const run = S.ports.filter((p) => S.up && S.up.has(p)), idle = S.ports.filter((p) => !run.includes(p));
    const sum = !S.ports.length ? "" : !S.up ? "" : run.length ? `${run.length} running` : "none running";
    const box = NT.$("ports"), sig = JSON.stringify([S.ports, portNicknames(), S.up ? [...S.up] : null, S.found]);
    if (sig !== whatTheDotKnows) {
      whatTheDotKnows = sig;
      NT.portsDot(run.map((q) => { const n = portNicknames()[q]; return NT.edgeRow(n || `localhost:${q}`, whereItLives(q), "up", n ? String(q) : ""); }));
    }
    if (box && box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      // the form stays put so nobody gets kicked out mid-word
      let ul = box.querySelector(".port-list");
      if (!ul) {
        ul = el("ul", "rows port-list");
        const h = NT.kit.title("Ports", " ");
        h.lastChild.className = "port-sum";
        const f = makeThePortForm(), s = NT.kit.sub("Add a port");
        box.replaceChildren(h, ul, s, f);
      }
      ul.replaceChildren(...run.map(makeOnePortRow), ...S.found.map(strayServerRow), ...idle.map(makeOnePortRow));
      box.querySelector(".port-sum").textContent = !S.ports.length ? "Projects running on this computer." : sum ? sum[0].toUpperCase() + sum.slice(1) + "." : "";
    }
  }

  /* SCANNING */
  const isAnyoneLooking = () => (NT.sheet && NT.sheet.current() === "ports") || NT.get("sections.localhost") === true;
  async function snoopAround() {
    S.looked = Date.now();
    const mine = new Set(portsWeWatch());
    // 5000 and 7000 on a Mac are AirPlay. Two hours, gone.
    const rest = (typeof NT_COMMON_PORTS === "object" ? NT_COMMON_PORTS : []).filter((p) => !mine.has(p) && !(isMac && (p === 5000 || p === 7000)));
    const up = await Promise.all(rest.map(knockKnock));
    S.found = rest.filter((p, i) => up[i] && !portsWeWatch().includes(p) && String(p) !== location.port);
    drawTheDamnPorts();
  }
  async function knockOnEveryDoor(why) {
    const ports = (S.ports = portsWeWatch());
    if (why === "config") { if (S.up) S.up = new Set([...S.up].filter((p) => ports.includes(p))); drawTheDamnPorts(); }
    const res = await Promise.all(ports.map(knockKnock));
    if (!L.active || JSON.stringify(portsWeWatch()) !== JSON.stringify(ports)) return; // list changed mid-scan, go again
    S.up = new Set(ports.filter((_, i) => res[i]));
    NT.store.set("c." + KEY, { t: Date.now(), v: { ports, up: [...S.up] } });
    drawTheDamnPorts();
    const rsig = JSON.stringify([[...S.up], ports.length]);
    if (rsig !== S.rsig) { S.rsig = rsig; NT.report("ports", { up: [...S.up], total: ports.length }); }
    if (isAnyoneLooking() && Date.now() - S.looked > LOOK_EVERY) snoopAround();
  }
  const L = NT.loop("localhost", EVERY, knockOnEveryDoor);

  function startSnooping() {
    if (L.active) return L.busy || undefined;
    S.ports = portsWeWatch(); S.up = null; S.rsig = "";
    // show the last scan now, the real one is a second away
    const c = NT.store.get("c." + KEY);
    if (c && c.v && Date.now() - c.t < 60e3 && JSON.stringify(c.v.ports) === JSON.stringify(S.ports) && Array.isArray(c.v.up)) S.up = new Set(c.v.up);
    drawTheDamnPorts();
    return L.start();
  }
  NT.register("localhost", { init: startSnooping, refresh: () => { S.looked = 0; return L.run("refresh"); } });
  NT.on("settings", ({ path }) => {
    if (NT.touches(path, "sections.localhost")) { if (!NT.get("sections.localhost")) L.stop(); else if (!L.active) startSnooping(); }
    if (L.active && NT.touches(path, "ports")) { S.ports = portsWeWatch(); drawTheDamnPorts(); L.run("config"); } else if (L.active && NT.touches(path, "portNames")) drawTheDamnPorts();
  });
  NT.on("sheet", ({ id, open }) => { if (id === "ports" && open && L.active) { S.looked = 0; L.run("visible"); } });
  NT.ports = { valid: isThatEvenAPort, add: adoptPort, remove: abandonPort };
})();

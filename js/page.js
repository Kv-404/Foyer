/* The page: clock, search and sites in the middle, a dock at the bottom, dev bars at the edges.
   No boxes. There were boxes. We don't miss them. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const html = document.documentElement, dock = NT.$("dock");
  const TOOLS = (window.NT_TOOLS = { projects: "My sites", github: "My GitHub", localhost: "Ports", services: "Service status" });
  const isItSwitchedOn = (id) => NT.get("sections." + id) === true;
  // remember them. Taken off one edge and not yet on the other, the document swears they never existed
  const lostAndFound = {};
  const findTheThing = (id) => (lostAndFound[id] = lostAndFound[id] || NT.$("b-" + id));
  const leftOrRightDude = (id) => ((NT.get("layout.sides") || {})[id] === "l" ? "l" : "r");

  /* THE DOCK: one button per tool that's on. Each opens its panel from the side. */
  const DOCK = [
    ["day", "My day", () => true],
    ["focus", "Focus", () => true],
    ["later", "Read later", () => NT.desk.anythingSaved()],          // not until there's something in it
    ["stocks", "Markets", () => NT.get("stocks.bar") !== true],      // the moving bar has its own button
  ];
  let whatWeDrewLast = "";
  function putTheDockTogether() {
    const list = DOCK.filter(([id, , ok]) => isItSwitchedOn(id) && ok()), sig = list.map((x) => x[0]).join();
    if (sig !== whatWeDrewLast) {
      whatWeDrewLast = sig;
      dock.replaceChildren(...list.map(([id, name]) => {
        const b = el("button", "dk"), open = NT.sheet && NT.sheet.current() === id;
        b.type = "button"; b.id = "dk-" + id; b.dataset.sheetOpen = id; b.setAttribute("aria-expanded", String(!!open)); b.title = name;
        b.append(NT.icon(id), el("span", null, name));
        return b;
      }));
      dock.hidden = !list.length;
      html.toggleAttribute("data-dock", !!list.length);
      howLongLeft();
    }
  }
  /* while you're focusing, the button is the countdown */
  function howLongLeft() {
    const b = NT.$("dk-focus"), s = NT.focus && NT.focus.now && NT.focus.now();
    if (!b || !s) return;
    const run = s.phase === "work" || s.phase === "rest", say = run ? s.text : "Focus";
    if (b.lastChild.textContent !== say) b.lastChild.textContent = say;
    b.toggleAttribute("data-run", run && !s.paused);
  }
  NT.on("focus-tick", howLongLeft);

  function putShitOnThePage() {
    putTheDockTogether();
    const tools = Object.keys(TOOLS).filter(isItSwitchedOn);
    for (const id of Object.keys(TOOLS)) if (!tools.includes(id) && findTheThing(id)) NT.$("shelf").append(findTheThing(id));
    for (const k of ["l", "r"]) {
      const list = tools.filter((id) => leftOrRightDude(id) === k), box = NT.$("edge-" + k), now = [...box.children];
      const want = list.map(findTheThing);
      if (now.length !== want.length || now.some((n, i) => n !== want[i])) box.replaceChildren(...want);
      box.hidden = !list.length;
    }
    html.toggleAttribute("data-tools", !!tools.length);
    NT.emit("page");
  }

  /* Escape shuts the hover list. CSS does the rest, thank fuck. */
  for (const k of ["edge-l", "edge-r"]) NT.$(k).addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); document.activeElement.blur(); } });

  NT.on("settings", ({ path }) => { if (["sections", "layout.sides", "stocks.bar"].some((k) => NT.touches(path, k))) putShitOnThePage(); });
  NT.on("later", putTheDockTogether);
  let editing = false;
  NT.page = {
    /* on while Customise is open: sites can be moved and removed */
    edit(on) { on = !!on; if (on === editing) return; editing = on; html.toggleAttribute("data-editing", on); if (NT.editPins) NT.editPins(on); },
  };
  putShitOnThePage();
})();

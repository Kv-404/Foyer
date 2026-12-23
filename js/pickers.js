/* Every way to pick shit, for setup (tour.js) and Customise (settings.js). Saves as you tap, no Save button. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  /* Save without redrawing the panel, it already shows the change. */
  const saveQuietly = (path, v) => { NT.picking = true; try { NT.set(path, v); } finally { NT.picking = false; } };
  const tinyTickMark = () => NT.svg("0 0 24 24", [["path", { d: "M5 12.5l4.5 4.5L19 7.5" }]], "pk-tick");
  /* Runs fn after every choice until the control is gone. */
  const stalkThisNode = (node, fn) => { const off = NT.on("knob", () => (node.isConnected ? fn() : off())); };
  const makeAButton = (cls, fn, ...kids) => { const b = el("button", cls); b.type = "button"; b.onclick = fn; b.append(...kids); return b; };

  /* One choice from { value, label, hint?, cls?, style? }. */
  NT.choose = ({ label, options, value, onPick, cls = "rows" }) => {
    const g = el("div", "pk " + cls);
    g.setAttribute("role", "radiogroup");
    g.setAttribute("aria-label", label);
    const known = (v) => options.some((o) => o.value === v);
    const sync = (v) => [...g.children].forEach((b, i) => { const on = options[i].value === v; b.setAttribute("aria-checked", String(on)); b.tabIndex = on || (i === 0 && !known(v)) ? 0 : -1; });
    g.append(...options.map((o) => {
      const b = el("button", "pk-o" + (o.cls ? " " + o.cls : ""));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.fk = `pk:${label}:${o.value}`;
      if (o.before) b.append(o.before());
      b.append(el("span", "pk-l", o.label));
      if (o.hint) b.append(el("span", "pk-h", o.hint));
      if (o.style) for (const [k, v] of Object.entries(o.style)) b.style.setProperty(k, v);
      if (o.tick) b.append(tinyTickMark());
      b.onclick = () => { sync(o.value); onPick(o.value); };
      return b;
    }));
    g.addEventListener("keydown", (e) => { // arrow keys, like real radio buttons. I rebuilt radio buttons.
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], all = [...g.children], i = all.indexOf(document.activeElement);
      if (!d || i < 0) return;
      e.preventDefault();
      const n = all[(i + (/trio/.test(cls) && /Down|Up/.test(e.key) ? d * 3 : d) + all.length) % all.length]; // clocks and fonts stand three to a row, so down means three along. Maths!
      n.focus();
      n.click();
    });
    sync(value);
    g.set = sync;
    return g;
  };

  /* MODE AND BACKGROUND */
  const whatsBehindUs = () => NT.get("appearance.bg");
  function changeTheWallpaper(bg, more) {
    saveQuietly("appearance", { ...NT.get("appearance"), ...more, bg });
    // pins are only fetched while the Pinterest background is on
    if (NT.get("sections.pinterest") !== (bg === "pinterest")) NT.set("sections.pinterest", bg === "pinterest");
    NT.emit("knob");
  }
  NT.modes = () => {
    const g = NT.choose({ label: "Mode", cls: "seg modes", value: NT.get("appearance.mode"), options: Object.entries(window.NT_MODES).map(([k, n]) => ({ value: k, label: n, before: () => el("i", "md md-" + k) })), onPick: (k) => { saveQuietly("appearance.mode", k); NT.emit("knob"); } });
    stalkThisNode(g, () => g.set(NT.get("appearance.mode")));
    return g;
  };
  /* tiny pictures of each background */
  function tinyDrawingOfThePage(k) {
    const i = el("i", "th th-" + k);
    if (k === "colour") i.style.setProperty("--b", NT.get("appearance.paint"));
    if (k === "pinterest") i.append(...["a", "b", "c", "d", "e"].map((x) => el("s", x)));
    if (k === "photo") { const p = NT.get("appearance.photo"), m = new Image(); m.alt = ""; m.src = `photos/s-${p === "mine" ? "sunlight" : p}.jpg`; i.append(m); }
    return i;
  }
  NT.backgrounds = () => {
    const w = el("div"), msg = el("p", "pk-msg"), names = Object.entries(window.NT_BACKGROUNDS), more = el("div", "bg-more");
    const g = NT.choose({
      label: "Background", cls: "thumbs", value: whatsBehindUs(), options: names.map(([k, n]) => ({ value: k, label: n, before: () => tinyDrawingOfThePage(k) })),
      onPick: (k) => { if (k === "video" && !NT.media.count("video")) { msg.textContent = "Pick a video from your computer."; file.click(); g.set(whatsBehindUs()); return; } msg.textContent = ""; changeTheWallpaper(k); },
    });
    msg.setAttribute("aria-live", "polite");
    const file = gimmeAFile("video", (id) => { changeTheWallpaper("video"); NT.media.show(id); }, (t) => { msg.textContent = t; });
    const fillIn = () => { const k = whatsBehindUs(); if (more.dataset.k === k) return; more.dataset.k = k; more.replaceChildren(...(k === "photo" ? [spacePhotos()] : k === "video" ? [vibeyVideos()] : k === "pinterest" ? [pinterestNonsense()] : k === "colour" ? [bucketsOfPaint()] : [])); };
    fillIn();
    stalkThisNode(g, () => { fillIn(); g.set(whatsBehindUs()); [...g.children].forEach((b, i) => { const k = names[i][0]; if (k === "colour" || k === "photo") b.querySelector(".th").replaceWith(tinyDrawingOfThePage(k)); }); });
    w.append(g, file, msg, more);
    return w;
  };
  /* what the time looks like, and what the letters look like. Previews are the real thing */
  NT.clockStyles = () => NT.choose({ label: "Clock", cls: "trio faces", value: document.documentElement.dataset.clock, onPick: (k) => saveQuietly("appearance.clock", k),
    options: Object.entries(window.NT_CLOCKS).map(([k, n]) => ({ value: k, label: n, before: () => { const f = k === "none" ? el("span", "ck", "\u2013") : NT.clockFace(k, new Date(), NT.get("appearance.hour12")); f.setAttribute("aria-hidden", "true"); return f; } })) });
  NT.fontStyles = () => NT.choose({ label: "Font", cls: "trio fonts", value: document.documentElement.dataset.font, onPick: (k) => saveQuietly("appearance.font", k),
    options: Object.entries(window.NT_FONTS).map(([k, n]) => ({ value: k, label: n, before: () => { const f = el("span", "fz fz-" + k, "Aa"); f.setAttribute("aria-hidden", "true"); return f; } })) });
  NT.block = (title, ...kids) => { const x = el("section", "st-block"); if (title) x.append(el("h4", "st-bt", title)); x.append(...kids.filter(Boolean)); return x; };

  /* dots, plus one that takes any colour. list: [[value, name, hex]] */
  function makeColourDots(label, list, cur, set) {
    const g = el("div", "dots"), mix = el("label", "dot-c dot-mix"), inp = el("input");
    g.setAttribute("role", "radiogroup");
    g.setAttribute("aria-label", label);
    const all = list.map(([v, name, hex]) => { const b = makeAButton("dot-c" + (hex ? "" : " dot-bw"), () => { set(v); NT.emit("knob"); }); b.dataset.k = v; b.title = name; b.setAttribute("role", "radio"); b.setAttribute("aria-label", name); if (hex) b.style.setProperty("--dot", hex); return b; });
    inp.type = "color"; inp.setAttribute("aria-label", "Any colour"); mix.title = "Any colour";
    const known = list.find(([v]) => v === cur());
    inp.value = known ? known[2] || "#1b1c20" : cur();
    inp.oninput = () => { set(inp.value); NT.emit("knob"); };
    mix.append(inp);
    const sync = () => { for (const b of all) b.setAttribute("aria-checked", String(b.dataset.k === cur())); mix.toggleAttribute("data-on", !list.some(([v]) => v === cur())); };
    g.append(...all, mix);
    sync();
    stalkThisNode(g, sync);
    return g;
  }
  NT.highlights = () => makeColourDots("Button colour", Object.entries(window.NT_COLORS).map(([k, c]) => [k, c.name, c.hex]), () => NT.get("appearance.color"), (v) => saveQuietly("appearance.color", v));
  const PAINT_NAMES = ["Sky", "Lavender", "Rose", "Peach", "Butter", "Mint", "Sand", "Blue", "Violet", "Berry", "Red", "Orange", "Forest", "Teal", "Navy"];
  const bucketsOfPaint = () => { const g = makeColourDots("Background colour", window.NT_PAINTS.map((h, i) => [h, PAINT_NAMES[i], h]), () => NT.get("appearance.paint"), (v) => saveQuietly("appearance.paint", v)); g.classList.add("paints"); return g; };
  /* The photos that come with Foyer, then your own. */
  function spacePhotos() {
    const w = el("div"), g = el("div", "shots"), msg = el("p", "pk-msg"), own = el("div", "shot"), add = makeAButton("shot-b shot-add", () => file.click(), "+ Yours");
    add.title = "Use a photo from this computer. It stays on this computer.";
    own.append(add);
    msg.setAttribute("aria-live", "polite");
    const file = gimmeAFile("photo", (id) => { NT.media.show(id); changeTheWallpaper("photo", { photo: "mine" }); paint(); }, (t) => { msg.textContent = t; });
    async function paint() {
      const cur = NT.get("appearance.photo"), mine = await NT.media.list("photo");
      const shot = (src, name, on, use, del) => { const c = el("div", "shot"), b = makeAButton("shot-b", use), m = new Image(); m.src = src; m.alt = ""; b.setAttribute("aria-label", name); b.setAttribute("aria-pressed", String(on)); b.title = name; b.append(m); c.append(b); if (del) { const x = makeAButton("shot-x", del, "\u00d7"); x.setAttribute("aria-label", "Remove this photo"); c.append(x); } return c; };
      g.replaceChildren(own, ...mine.map((m, i) => shot(m.url, `Your photo ${i + 1}`, cur === "mine", () => { NT.media.show(m.id); changeTheWallpaper("photo", { photo: "mine" }); paint(); }, async () => { await NT.media.remove(m.id); NT.emit("knob"); paint(); })),
        ...Object.entries(window.NT_PHOTOS).map(([k, p]) => shot(`photos/s-${k}.jpg`, p.name, cur === k, () => { changeTheWallpaper("photo", { photo: k }); paint(); })));
    }
    paint();
    w.append(g, file, msg);
    return w;
  }
  function vibeyVideos() {
    const w = el("div"), g = el("div", "shots"), msg = el("p", "pk-msg"), file = gimmeAFile("video", (id) => { NT.media.show(id); changeTheWallpaper("video"); paint(); }, (t) => { msg.textContent = t; }), add = makeAButton("btn soft", () => file.click(), "Add another video");
    msg.setAttribute("aria-live", "polite");
    async function paint() {
      g.replaceChildren(...(await NT.media.list("video")).map((m, i) => { const c = el("div", "shot"), b = makeAButton("shot-b", () => NT.media.show(m.id)), im = new Image(), x = makeAButton("shot-x", async () => { await NT.media.remove(m.id); NT.emit("knob"); paint(); }, "\u00d7"); im.src = m.poster; im.alt = ""; b.setAttribute("aria-label", `Show video ${i + 1}`); x.setAttribute("aria-label", "Remove this video"); b.append(im); c.append(b, x); return c; }));
    }
    paint();
    w.append(g, add, file, msg, el("p", "st-small", "It plays on a loop without sound, and stays on this computer."));
    return w;
  }
  function pinterestNonsense() {
    const w = el("div"), list = el("div", "boards"), get = () => NT.get("pinterest.boards") || [];
    const paint = () => { list.replaceChildren(...get().map((b) => { const r = el("div", "board"), x = makeAButton("round", () => { NT.set("pinterest.boards", get().filter((y) => y.url !== b.url)); paint(); }, "\u00d7"); x.setAttribute("aria-label", `Remove ${b.name}`); r.append(el("span", null, b.name), x); return r; })); };
    paint();
    w.append(list, NT.kit.write({ label: "Add a board", ph: "pinterest.com/you/board", onAdd: async (v) => {
      const f = NT.pinFeed(v);
      if (!f) return "That isn't a board link. Copy the address of a public board.";
      if (get().some((b) => b.url === f.page)) return "You've added that one.";
      if (!(await NT.ensureOrigins(["https://www.pinterest.com/"]))) return "Your browser needs to allow pinterest.com first.";
      NT.set("pinterest.boards", [...get(), { name: f.name.slice(0, 40), url: f.page }]);
      paint();
      return "";
    } }), el("p", "st-small", "Open any public board on Pinterest, copy its address and paste it here."));
    return w;
  }
  /* WHAT'S ON THE PAGE */
  const THIS_DAMN_COMPUTER = ["http://localhost/", "http://127.0.0.1/"];
  const switchTheDamnThing = (k, v) => { if (v && k === "stocks" && !(NT.get("stocks.symbols") || []).length) NT.set("stocks.symbols", NT.homeMarket()); if (v && k === "clocks" && !(NT.get("clocks") || []).length) NT.set("clocks", NT.someClocks()); if (v && k === "localhost" && NT.isExt) NT.ensureOrigins(THIS_DAMN_COMPUTER); if (v && k === "services" && !(NT.get("services") || []).length) NT.set("services", NT_SERVICE_PRESETS.slice(0, 3)); };
  function makeARow(iconKey, name, hint, control) { const r = el("div", "sw"); if (iconKey) r.append(icon(iconKey)); const t = el("span", "sw-t", name); if (hint) t.append(el("small", null, hint)); r.append(t, control); return r; }
  function makeFlippyThing(name, isOn, set) { const b = makeAButton("switch", async () => { await set(!isOn()); b.setAttribute("aria-checked", String(isOn())); }); b.setAttribute("role", "switch"); b.setAttribute("aria-label", name); b.setAttribute("aria-checked", String(isOn())); return b; }
  /* Every tool there is. edit: its page in Customise. */
  const sectionOn = (k) => NT.get("sections." + k) === true, DEV = () => Object.keys(window.NT_TOOLS);
  const one = (k, name, hint, tiny, edit) => ({ id: k, name, hint, tiny, icon: k, edit, isOn: () => sectionOn(k), flip: () => { const v = !sectionOn(k); switchTheDamnThing(k, v); saveQuietly("sections." + k, v); } });
  NT.tools = [
    one("day", "My day", "Tasks, deadlines and notes", "Tasks and notes"),
    one("focus", "Focus timer", "Study sessions that block sites", "Blocks distractions", "focus"),
    one("later", "Read later", "Right-click any page to save it. Hidden until you do", "Save pages"),
    one("clocks", "World clocks", "The time for people far away", "Up to four cities", "clocks"),
    one("stocks", "Markets", "Prices and market news", "Prices and news", "stocks"),
    { id: "developer", name: "Developer tools", hint: "Your sites, ports, GitHub and status", tiny: "Sites, ports, GitHub", icon: "developer", edit: "developer", isOn: () => DEV().some(sectionOn), flip: () => { const v = !DEV().some(sectionOn); for (const k of DEV()) switchTheDamnThing(k, v); saveQuietly("sections", { ...NT.get("sections"), ...Object.fromEntries(DEV().map((k) => [k, v])) }); } },
  ];
  /* one plain row with a switch, for anything that's on or off */
  NT.flipRow = (name, hint, path, set) => makeARow("", name, hint, makeFlippyThing(name, () => NT.get(path) !== false && NT.get(path) !== "reduced", (v) => (set || saveQuietly)(...(set ? [v] : [path, v]))));
  NT.switches = () => NT.tiles(NT.tools.map((t) => ({ label: t.name, hint: t.tiny, icon: t.icon, isOn: t.isOn, flip: t.flip })), "snug");
  /* Developer tools: one switch, then left, right or off for each. */
  NT.devTools = () => {
    const w = el("div", "sws"), T = window.NT_TOOLS, on = (k) => NT.get("sections." + k) === true, any = () => Object.keys(T).some(on);
    function paint() {
      if (!any()) { w.replaceChildren(makeARow("developer", "Developer tools", "at the page edges", makeFlippyThing("Developer tools", any, (v) => { for (const k of Object.keys(T)) switchTheDamnThing(k, v); saveQuietly("sections", { ...NT.get("sections"), ...Object.fromEntries(Object.keys(T).map((k) => [k, v])) }); paint(); }))); return; }
      w.replaceChildren(...Object.entries(T).map(([k, name]) => makeARow("", name, "", NT.choose({ label: `Where ${name} stands`, cls: "seg small", value: on(k) ? (NT.get("layout.sides") || {})[k] || "r" : "", options: [{ value: "l", label: "Left" }, { value: "r", label: "Right" }, { value: "", label: "Off" }], onPick: (v) => {
        if (v) { switchTheDamnThing(k, true); saveQuietly("layout.sides", { ...(NT.get("layout.sides") || {}), [k]: v }); }
        saveQuietly("sections." + k, !!v);
        if (!any()) paint();
      } }))));
    }
    paint();
    return w;
  };

  /* TINY LINE DRAWINGS: my art career peaked here */
  const P = {
    day: ["M4 6.5l1.6 1.6L8.5 5", "M12 6.5h8", "M4 16.5l1.6 1.6 2.9-3.1", "M12 16.5h8"],
    focus: ["M12 21a7.5 7.5 0 100-15 7.5 7.5 0 000 15z", "M12 9.5v4l2.6 1.6", "M9.5 3h5"],
    stocks: ["M4 17l5-5.5 4 3.5 7-8.5", "M15.5 6.5H20V11"],
    developer: ["M8.5 7L4 12l4.5 5", "M15.5 7l4.5 5-4.5 5"],
    you: ["M12 11.5a4 4 0 100-8 4 4 0 000 8z", "M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"],
    search: ["M11 18a7 7 0 100-14 7 7 0 000 14z", "M20 20l-4-4"],
    weather: ["M12 16a4 4 0 100-8 4 4 0 000 8z", "M12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21M5.6 5.6l1.2 1.2M17.2 17.2l1.2 1.2M5.6 18.4l1.2-1.2M17.2 6.8l1.2-1.2"],
    later: ["M7 4h10v16l-5-3.6L7 20z"],
    clocks: ["M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17z", "M3.5 12h17", "M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.900 12 3.500z"],
    data: ["M12 4v10", "M8 10.5l4 4 4-4", "M5 19.5h14"],
  };
  const icon = (NT.icon = (k) => NT.svg("0 0 24 24", (P[k] || P.search).map((d) => ["path", { d }]), "li"));

  /* Tiles to switch on: { label, hint?, icon?, img?, isOn, flip } */
  NT.tiles = (items, cls = "") => {
    const g = el("div", "tiles " + cls);
    g.append(...items.map((it) => {
      const i = el("span", "tile-i"), t = el("span", "tile-t"), b = makeAButton("tile", async () => { await it.flip(); sync(); }, i, t);
      if (it.icon) i.append(icon(it.icon)); else { i.textContent = it.label.charAt(0).toUpperCase(); if (it.url && NT.brand(it.url)) i.style.setProperty("--brand", NT.brand(it.url)); if (it.img) it.img.then((m) => { if (m) i.replaceChildren(m); }); }
      t.append(el("b", null, it.label));
      if (it.hint) t.append(el("small", null, it.hint));
      b.append(el("span", "tile-c"));
      b.lastChild.append(tinyTickMark());
      if (it.fk) b.dataset.fk = it.fk;
      const sync = () => b.setAttribute("aria-pressed", String(!!it.isOn()));
      b.sync = sync;
      sync();
      return b;
    }));
    g.sync = () => [...g.children].forEach((b) => b.sync());
    return g;
  };

  /* YOUR FILES: they never leave this device */
  function gimmeAFile(kind, done, say) {
    const f = el("input");
    f.type = "file"; f.accept = kind === "video" ? "video/*" : "image/*"; f.multiple = kind === "photo"; f.hidden = true;
    f.onchange = async () => {
      const files = [...f.files];
      f.value = "";
      if (!files.length) return;
      say(kind === "video" ? "Adding your video" : files.length === 1 ? "Adding your photo" : `Adding ${files.length} photos`);
      const { ids, note } = await NT.media.add(kind, files);
      say(note);
      if (ids.length) done(ids[ids.length - 1]);
    };
    return f;
  }
})();

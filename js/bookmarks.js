/* Your bookmarks bar as plain text. Extra ones go under "More". Read-only, I'm not deleting your shit. */
(() => {
  const { el, svg } = NT;
  const api = () => (typeof chrome !== "undefined" && chrome.bookmarks) || null;
  let root, pop, whoseMenuIsThis = null, calmDownTimer = 0, whatWeDrewLast = "";

  const isBrowserBusiness = (u) => /^(brave|chrome|edge):\/\//i.test(u || "");

  /* The site's icon, or nothing. Folders get a little arrow. */
  const iconsWeKnow = new Map(); // address → icon size that works; 0 = still asking, or there isn't one
  function gimmeThatIcon(node) {
    if (!node.url) return null;
    const size = iconsWeKnow.get(node.url);
    if (size) { const img = NT.favicon(node.url, size); if (img) img.onload = () => NT.ownIcon(img, size); return img; }
    if (size === undefined) {
      iconsWeKnow.set(node.url, 0);
      NT.siteIcon(node.url, [32, 64]).then((img) => { if (img) { iconsWeKnow.set(node.url, +img.dataset.size); whatWeDrewLast = ""; inABitCalmDown(); } }); // different ones fit now, redo it
    }
    return null;
  }
  const littleArrow = () => svg("0 0 24 24", [["path", { d: "M6 9l6 6 6-6" }]], "bm-chev");

  /* One entry: link, browser page, or folder. */
  function makeBookmarkThingy(node, cls) {
    const name = node.title || (node.url ? node.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "Folder");
    let n;
    if (!node.url) {
      n = el("button", cls + " is-folder");
      n.type = "button";
      n.setAttribute("aria-haspopup", "menu");
      n.onclick = (e) => { e.stopPropagation(); pokeTheMenu(n, node.id, node.title); };
    } else if (isBrowserBusiness(node.url)) {
      n = el("button", cls);
      n.type = "button";
      n.onclick = () => chrome.tabs?.update({ url: node.url });
    } else {
      n = NT.link(node.url, cls);
      if (n.localName !== "a") return null; // skip javascript: bookmarklets and other unsafe crap
    }
    n.title = node.url ? `${node.title || ""}\n${node.url}`.trim() : node.title || "";
    n.append(...[gimmeThatIcon(node), el("span", "bm-name", name), !node.url && littleArrow()].filter(Boolean));
    return n;
  }

  /* MENU */
  function shutTheMenu() {
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    whoseMenuIsThis?.setAttribute("aria-expanded", "false");
    whoseMenuIsThis = null;
  }

  async function stuffTheMenu(nodes, title, back) {
    pop.replaceChildren();
    if (back) {
      const b = el("button", "bm-row bm-back");
      b.type = "button";
      b.append(svg("0 0 24 24", [["path", { d: "M15 18l-6-6 6-6" }]], "bm-chev"), el("span", "bm-name", title || "Back"));
      b.onclick = (e) => { e.stopPropagation(); back(); };
      pop.append(b);
    }
    if (!nodes.length) pop.append(el("div", "bm-empty", "Empty folder"));
    for (const node of nodes) {
      if (!node.url) {
        const f = el("button", "bm-row is-folder");
        f.type = "button";
        f.append(el("span", "bm-name", node.title || "Folder"), svg("0 0 24 24", [["path", { d: "M9 18l6-6-6-6" }]], "bm-chev"));
        f.onclick = async (e) => {
          e.stopPropagation();
          const kids = await api().getChildren(node.id);
          stuffTheMenu(kids, node.title || "Folder", () => stuffTheMenu(nodes, title, back));
        };
        pop.append(f);
      } else {
        const n = makeBookmarkThingy(node, "bm-row");
        if (n) pop.append(n);
      }
    }
    pop.querySelector("a, button")?.focus({ preventScroll: true });
  }

  async function pokeTheMenu(btn, folderId, title, list) {
    if (whoseMenuIsThis === btn && !pop.hidden) { shutTheMenu(); return; }
    shutTheMenu();
    const nodes = list || (await api().getChildren(folderId));
    whoseMenuIsThis = btn;
    btn.setAttribute("aria-expanded", "true");
    pop.hidden = false;
    await stuffTheMenu(nodes, title, null);
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    pop.style.top = r.bottom + 6 + "px";
  }

  /* STRIP */
  async function drawTheStrip() {
    const b = api();
    if (!root || !b) return;
    let nodes = [];
    try {
      const [tree] = await b.getTree();
      const bar = (tree.children || []).find((c) => c.id === "1") || (tree.children || [])[0];
      nodes = (bar && bar.children) || [];
    } catch (e) { console.warn("bookmarks", e); }
    // nothing changed? Leave it, or open menus slam shut
    const sig = root.clientWidth + "|" + JSON.stringify(nodes.map((n) => [n.id, n.title, n.url]));
    if (sig === whatWeDrewLast) return;
    whatWeDrewLast = sig;
    shutTheMenu();
    root.replaceChildren();
    root.hidden = !nodes.length || NT.get("sections.bookmarks") === false;
    const shown = [];
    for (const node of nodes) {
      const n = makeBookmarkThingy(node, "bm");
      if (n) { root.append(n); shown.push([n, node]); }
    }
    // no room? Into the menu
    const more = el("button", "bm bm-more");
    more.type = "button";
    more.title = "More bookmarks";
    more.setAttribute("aria-haspopup", "menu");
    more.append(el("span", "bm-name", "More"), littleArrow());
    root.append(more);
    const limit = root.clientWidth - more.offsetWidth - 4;
    const hidden = [];
    let used = 0;
    for (const [n, node] of shown) {
      used += n.offsetWidth + 2;
      if (used > limit) hidden.push(node);
    }
    shown.slice(shown.length - hidden.length).forEach(([n]) => n.remove());
    if (!hidden.length) more.remove();
    else more.onclick = (e) => { e.stopPropagation(); pokeTheMenu(more, null, "", hidden); };
  }
  const inABitCalmDown = () => { clearTimeout(calmDownTimer); calmDownTimer = setTimeout(drawTheStrip, 120); };

  NT.register("bookmarks", {
    init() {
      root = NT.$("bmarks");
      const b = api();
      if (!root || !b) { if (root) root.hidden = true; return; }
      pop = el("div", "bm-pop");
      pop.id = "bm-pop";
      pop.setAttribute("role", "menu");
      pop.hidden = true;
      document.body.append(pop);
      pop.addEventListener("click", (e) => e.stopPropagation());
      document.addEventListener("click", shutTheMenu);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { e.stopPropagation(); const b = whoseMenuIsThis; shutTheMenu(); b?.focus(); } }, true);
      new ResizeObserver(inABitCalmDown).observe(root); // less room? Then fewer of these
      NT.on("page", () => { whatWeDrewLast = ""; drawTheStrip(); });
      addEventListener("blur", shutTheMenu);
      for (const ev of ["onCreated", "onRemoved", "onChanged", "onMoved", "onChildrenReordered"]) b[ev]?.addListener(inABitCalmDown);
      drawTheStrip();
    },
    refresh: drawTheStrip,
  });
})();

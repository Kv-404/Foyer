/* Bookmarks strip: the browser's bookmarks bar, shown in the top bar of the new tab.
   Folders open a small menu; items that do not fit go into a » menu. Read-only. */
(() => {
  const { el, svg } = NT;
  const api = () => (typeof chrome !== "undefined" && chrome.bookmarks) || null;
  let root, pop, popFor = null, timer = 0, lastSig = "";

  const folderIcon = () => svg("0 0 24 24", [["path", { d: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }]], "bm-fold");
  const isInternal = (u) => /^(brave|chrome|edge):\/\//i.test(u || "");

  function icon(node) {
    if (!node.url) return folderIcon();
    const img = NT.favicon(node.url, 32);
    if (img) return img;
    return svg("0 0 24 24", [["circle", { cx: 12, cy: 12, r: 9 }], ["path", { d: "M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" }]], "bm-glob");
  }

  /* One entry: a link, a button for browser pages, or a folder button. */
  function entry(node, cls) {
    const name = node.title || (node.url ? node.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "Folder");
    let n;
    if (!node.url) {
      n = el("button", cls + " is-folder");
      n.type = "button";
      n.setAttribute("aria-haspopup", "menu");
      n.onclick = (e) => { e.stopPropagation(); toggleMenu(n, node.id, node.title); };
    } else if (isInternal(node.url)) {
      n = el("button", cls);
      n.type = "button";
      n.onclick = () => chrome.tabs?.update({ url: node.url });
    } else {
      n = NT.link(node.url, cls);
      if (n.localName !== "a") return null; // javascript: bookmarklets and other unsafe links are skipped
    }
    n.title = node.url ? `${node.title || ""}\n${node.url}`.trim() : node.title || "";
    n.append(icon(node), el("span", "bm-name", name));
    return n;
  }

  /* ───────── menu ───────── */
  function closeMenu() {
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    popFor?.setAttribute("aria-expanded", "false");
    popFor = null;
  }

  async function fill(nodes, title, back) {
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
        f.append(folderIcon(), el("span", "bm-name", node.title || "Folder"), svg("0 0 24 24", [["path", { d: "M9 18l6-6-6-6" }]], "bm-chev"));
        f.onclick = async (e) => {
          e.stopPropagation();
          const kids = await api().getChildren(node.id);
          fill(kids, node.title || "Folder", () => fill(nodes, title, back));
        };
        pop.append(f);
      } else {
        const n = entry(node, "bm-row");
        if (n) pop.append(n);
      }
    }
    pop.querySelector("a, button")?.focus({ preventScroll: true });
  }

  async function toggleMenu(btn, folderId, title, list) {
    if (popFor === btn && !pop.hidden) { closeMenu(); return; }
    closeMenu();
    const nodes = list || (await api().getChildren(folderId));
    popFor = btn;
    btn.setAttribute("aria-expanded", "true");
    pop.hidden = false;
    await fill(nodes, title, null);
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    pop.style.top = r.bottom + 6 + "px";
  }

  /* ───────── strip ───────── */
  async function render() {
    const b = api();
    if (!root || !b) return;
    let nodes = [];
    try {
      const [tree] = await b.getTree();
      const bar = (tree.children || []).find((c) => c.id === "1") || (tree.children || [])[0];
      nodes = (bar && bar.children) || [];
    } catch (e) { console.warn("bookmarks", e); }
    // skip when nothing changed, so an open menu stays open
    const sig = root.clientWidth + "|" + JSON.stringify(nodes.map((n) => [n.id, n.title, n.url]));
    if (sig === lastSig) return;
    lastSig = sig;
    closeMenu();
    root.replaceChildren();
    root.hidden = !nodes.length;
    const shown = [];
    for (const node of nodes) {
      const n = entry(node, "bm");
      if (n) { root.append(n); shown.push([n, node]); }
    }
    // move whatever does not fit into a » menu
    const more = el("button", "bm bm-more");
    more.type = "button";
    more.title = "More bookmarks";
    more.setAttribute("aria-haspopup", "menu");
    more.append(svg("0 0 24 24", [["path", { d: "M6 17l5-5-5-5M13 17l5-5-5-5" }]], "bm-fold"));
    root.append(more);
    const limit = root.clientWidth - more.offsetWidth - 4;
    const hidden = [];
    for (const [n, node] of shown) {
      if (n.offsetLeft - root.offsetLeft + n.offsetWidth > limit) { n.remove(); hidden.push(node); }
    }
    if (!hidden.length) more.remove();
    else more.onclick = (e) => { e.stopPropagation(); toggleMenu(more, null, "", hidden); };
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(render, 120); };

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
      document.addEventListener("click", closeMenu);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { e.stopPropagation(); const b = popFor; closeMenu(); b?.focus(); } }, true);
      addEventListener("resize", soon);
      addEventListener("blur", closeMenu);
      for (const ev of ["onCreated", "onRemoved", "onChanged", "onMoved", "onChildrenReordered"]) b[ev]?.addListener(soon);
      render();
    },
    refresh: render,
  });
})();

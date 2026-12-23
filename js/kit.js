/* The parts every list and form is made of. Change one here, change it everywhere. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el } = NT;
  const K = (NT.kit = {});
  const aBunchOfWords = (n, w) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  K.btn = (text, cls, fn) => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
  /* "3 min ago", "2 days ago" */
  K.ago = (t) => { const a = NT.ago(t), n = parseInt(a, 10); return !a ? "" : a === "now" ? "just now" : a.endsWith("m") ? `${n} min ago` : a.endsWith("h") ? `${n} h ago` : n >= 365 ? aBunchOfWords(Math.floor(n / 365), "year") : n >= 60 ? aBunchOfWords(Math.floor(n / 30), "month") : aBunchOfWords(n, "day"); };
  K.line = (main, right, cls) => {
    const li = el("li", "rw" + (cls ? " " + cls : ""));
    li.append(typeof main === "string" ? el("span", "rw-m", main) : main);
    if (right) li.append(typeof right === "string" ? el("span", "rw-r", right) : right);
    return li;
  };
  K.rows = (...lis) => { const u = el("ul", "rows"); u.append(...lis.filter(Boolean)); return u; };
  /* Top of a panel: name, and a sentence if there's one worth saying. */
  K.title = (text, say) => { const h = el("header", "sh-head"); h.append(el("h2", null, text)); if (say) h.append(typeof say === "string" ? el("p", null, say) : say); return h; };
  K.sub = (text) => el("h3", "sh-sub", text);
  /* "+" turns into a tick, same width */
  K.many = ({ label, isOn, flip }) => {
    const b = K.btn("", "pk-o", () => { flip(); sync(); });
    b.append(el("span", "pk-l", label), NT.svg("0 0 24 24", [["path", { class: "plus", d: "M12 5v14M5 12h14" }], ["path", { class: "check", d: "M5 12.5l4.5 4.5L19 7.5" }]], "pk-mark"));
    const sync = () => b.setAttribute("aria-pressed", String(!!isOn()));
    sync();
    return b;
  };
  K.words = (list) => { const g = el("div", "pk words many"); g.append(...list.map(K.many)); return g; };
  let n = 0;
  /* onAdd returns a sentence when you've messed up the input. */
  K.write = ({ label, ph = "", value = "", onAdd, onInput, onEnter, big, keep }) => {
    const f = el("form", "su-write" + (big ? " big" : "")), l = el("label", null, label), i = el("input"), m = el("p", "su-msg");
    l.htmlFor = i.id = "write-" + ++n;
    i.placeholder = ph; i.value = value; i.autocomplete = "off"; i.spellcheck = false; i.maxLength = 300;
    m.setAttribute("aria-live", "polite");
    if (big) l.className = "sr-only";
    f.append(l, i, m);
    i.oninput = () => { m.textContent = ""; if (onInput) onInput(i.value); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!onAdd) { if (onEnter) onEnter(); return; }
      if (!i.value.trim()) return;
      const bad = await onAdd(i.value.trim());
      m.textContent = bad || "";
      if (!bad && !keep) i.value = "";
    };
    return f;
  };
  K.toggle = ({ label, hint, isOn, flip }) => {
    const r = el("div", "rw sw-row"), t = el("span", "rw-m"), sw = el("button", "switch");
    t.append(el("b", null, label), hint ? " " : "", hint ? el("span", "sw-hint", hint) : "");
    sw.type = "button";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-label", label);
    const sync = () => sw.setAttribute("aria-checked", String(!!isOn()));
    sw.onclick = async () => { await flip(); sync(); };
    sync();
    r.append(t, sw);
    r.sync = sync;
    return r;
  };
  K.say = (text) => { const p = el("p", "sh-say", text); p.setAttribute("role", "status"); return p; };
})();

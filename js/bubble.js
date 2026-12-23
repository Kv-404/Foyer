/* The bouncy shit. A panel grows out of its dock button like a blob, and gets swallowed again when you're done.
   Two shapes under a goo filter, so they stick together and then snap. Purely for joy. Zero productivity. */
(() => {
  "use strict";
  const NT = window.NT, goo = NT && NT.$("goo"), dock = NT && NT.$("dock");
  if (!goo || !dock) return;
  const [puddle, blob] = goo.children;
  const BOING = "linear(0, .12 4%, .42 10%, .74 17%, .94 24%, 1.03 30%, 1.065 37%, 1.06 44%, 1.03 53%, 1.003 63%, .992 73%, .996 84%, 1)";
  let wobbling = [];
  function calmDown() { wobbling.forEach((a) => a.cancel()); wobbling = []; goo.hidden = true; }
  const jiggle = (n, frames, o) => { const a = n.animate(frames, { fill: "both", ...o }); wobbling.push(a); return a; };
  const at = (l, t, w, h, r) => ({ left: l + "px", top: t + "px", width: Math.max(1, w) + "px", height: Math.max(1, h) + "px", borderRadius: r + "px" });
  /* the dock button it came from, or the bottom of the screen if there isn't one */
  const isDrip = (id) => id === "weather"; // this one drips down from the clock
  function belly(id) {
    if (isDrip(id)) { const c = NT.$("weather-mini").getBoundingClientRect(); return c.width ? c : new DOMRect(innerWidth / 2 - 40, 60, 80, 40); }
    const b = NT.$("dk-" + id), d = dock.hidden ? null : dock.getBoundingClientRect();
    if (b && d) return b.getBoundingClientRect();
    return d ? new DOMRect(d.left + d.width / 2 - 40, d.top, 80, d.height) : new DOMRect(innerWidth / 2 - 40, innerHeight, 80, 40);
  }
  function fillThePuddle(id) {
    const d = dock.hidden || isDrip(id) ? null : dock.getBoundingClientRect();
    puddle.hidden = !d;
    if (d) Object.assign(puddle.style, at(d.left, d.top, d.width, d.height, d.height / 2));
    goo.hidden = false;
  }
  /* SEARCHING: if the results would fall off the bottom, everything scoots up by exactly that much. They fit? Nobody moves.
     Only ever goes up while you type, or it'd bob about like a drunk duck. */
  const html = document.documentElement, core = NT.$("core"), hero = NT.$("hero");
  const topOf = (n) => { let y = 0; for (; n; n = n.offsetParent) y += n.offsetTop; return y; }; // where it stands when nothing's moving
  let scooted = 0;
  NT.scootUp = (barTop, bottom) => {
    const easy = Math.max(0, (hero && hero.offsetHeight ? topOf(hero) : barTop) - 46), most = Math.max(easy, barTop - 50);
    scooted = Math.max(scooted, Math.min(Math.ceil(Math.max(0, bottom - innerHeight)), most));
    core.style.setProperty("--scoot", -scooted + "px");
    html.toggleAttribute("data-crowded", scooted > easy); // tiny window: the clock steps out for a second
    html.toggleAttribute("data-searching", true);
    return scooted;
  };
  NT.scootBack = () => { scooted = 0; core.style.removeProperty("--scoot"); html.removeAttribute("data-crowded"); html.removeAttribute("data-searching"); };
  NT.bubble = {
    out(sheet, id) {
      calmDown();
      if (NT.calm()) return;
      const b = belly(id), r = sheet.getBoundingClientRect(), mid = b.left + b.width / 2, down = isDrip(id), away = `translateY(${down ? -46 : 46}px) scale(.72, .6)`;
      if (!r.width) return;
      fillThePuddle(id);
      const reach = Math.min(110, r.height * 0.3), neck = down ? b.top : r.bottom - reach, long = down ? r.top + reach - b.top : b.bottom - neck;
      jiggle(blob, [
        { ...at(b.left, b.top, b.width, b.height, b.height / 2), easing: "cubic-bezier(.3,0,.6,1)" },
        { ...at(mid - b.width * 0.36, neck, b.width * 0.72, long, 46), offset: 0.2, easing: BOING },
        at(r.left, r.top, r.width, r.height, 26),
      ], { duration: 720 });
      jiggle(sheet, [{ transform: away }, { transform: away, offset: 0.2, easing: BOING }, { transform: "none" }], { duration: 740 });
      jiggle(sheet, [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: 380 }); // words wait for the blob
      jiggle(goo, [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: 560 });
      if (!down) jiggle(dock, [{ scale: "1 1" }, { scale: "1.04 .88", offset: 0.16 }, { scale: ".98 1.07", offset: 0.4 }, { scale: "1.01 .98", offset: 0.7 }, { scale: "1 1" }], { duration: 620, easing: "ease-out" });
      wobbling[1].finished.then(calmDown, () => {}); // cancelled? Something newer is wobbling
    },
    back(sheet, id) {
      const r = sheet.getBoundingClientRect(), b = belly(id), down = isDrip(id);
      calmDown();
      if (NT.calm() || !r.width) return;
      fillThePuddle(id);
      jiggle(sheet, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${down ? -24 : 24}px) scale(.9, .84)` }], { duration: 150, easing: "ease-in" });
      jiggle(blob, [
        { ...at(r.left, r.top, r.width, r.height, 26), easing: "cubic-bezier(.4,0,.8,.5)" },
        { ...at(b.left - b.width * 0.1, down ? b.top + 10 : b.top - 70, b.width * 1.2, b.height + 60, 40), offset: 0.7, easing: "ease-in" },
        at(b.left, b.top, b.width, b.height, b.height / 2),
      ], { duration: 340 });
      const fade = jiggle(goo, [{ opacity: 0.2 }, { opacity: 1, offset: 0.14 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }], { duration: 470 });
      if (down) return void fade.finished.then(calmDown, () => {});
      jiggle(dock, [{ scale: "1 1" }, { scale: "1.06 1.18", offset: 0.24 }, { scale: ".97 .93", offset: 0.52 }, { scale: "1.01 1.03", offset: 0.78 }, { scale: "1 1" }], { duration: 480, delay: 270, easing: "ease-out" }).finished.then(calmDown, () => {}); // gulp
    },
  };
})();

/* Every clock. All of them small, all in the corner. None will make you leave on time. */
(() => {
  "use strict";
  const NT = window.NT;
  if (!NT) return;
  const { el, svg, pad } = NT;
  /* 3 by 5 dots per digit, one number per row. Drawn by hand, on a bus. */
  const TINY_DIGITS = ["75557", "26227", "71747", "71717", "55711", "74717", "74757", "71111", "75757", "75717"];
  function dotDotDot(t) {
    const dots = [];
    let x = 0;
    for (const c of t) {
      if (c === ":") { dots.push([x, 1], [x, 3]); x += 2; continue; }
      [...TINY_DIGITS[+c]].forEach((row, y) => [4, 2, 1].forEach((bit, i) => { if (+row & bit) dots.push([x + i, y]); }));
      x += 4;
    }
    return svg(`-.5 -.5 ${x - 1} 5`, dots.map(([cx, cy]) => ["circle", { cx, cy, r: 0.41 }]), "ck-dots");
  }
  const hand = (turn, len) => { const a = (turn * 2 - 0.5) * Math.PI; return ["path", { d: `M20 20L${(20 + Math.cos(a) * len).toFixed(2)} ${(20 + Math.sin(a) * len).toFixed(2)}` }]; };
  const theOneFromSchool = (h, m) => svg("0 0 40 40", [["circle", { cx: 20, cy: 20, r: 17.6, class: "rim" }], hand(((h % 12) + m / 60) / 12, 8.6), hand(m / 60, 13)], "ck-dial");
  const RING = 2 * Math.PI * 15;
  const pieOfTheHour = (m) => svg("0 0 40 40", [["circle", { cx: 20, cy: 20, r: 15, class: "rim" }], ["circle", { cx: 20, cy: 20, r: 15, transform: "rotate(-90 20 20)", "stroke-dasharray": `${((m / 60) * RING).toFixed(1)} 200` }]], "ck-ring");
  const NUMBERS = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
  const BITS = ["", "five", "ten", "quarter", "twenty", "twenty-five", "half"];
  /* 18:16 → "Quarter past six". Rounds to five minutes, like your gran does. */
  function howYourGranSaysIt(h, m) {
    const n = Math.round(m / 5), late = n > 6, hour = NUMBERS[(h + (late ? 1 : 0)) % 12];
    const s = n % 12 === 0 ? `${hour} o'clock` : late ? `${BITS[12 - n]} to ${hour}` : `${BITS[n]} past ${hour}`;
    return s[0].toUpperCase() + s.slice(1);
  }
  /* → one clock, ready to put on the page */
  NT.clockFace = (style, d, h12) => {
    const h = d.getHours(), m = d.getMinutes(), hh = h12 ? String(h % 12 || 12) : pad(h), t = `${hh}:${pad(m)}`, box = el("span", "ck ck-" + style);
    const picture = (...bits) => { const p = el("span", "ck-pic"); p.setAttribute("aria-hidden", "true"); p.append(...bits); box.append(p, el("span", "sr-only", t)); };
    if (style === "none") box.append(el("span", "sr-only", t));
    else if (style === "dots") picture(dotDotDot(t));
    else if (style === "dial") picture(theOneFromSchool(h, m));
    else if (style === "stack") picture(el("b", null, hh), el("b", null, pad(m)));
    else if (style === "words") box.append(howYourGranSaysIt(h, m));
    else if (style === "ring") { const p = pieOfTheHour(m); p.setAttribute("aria-hidden", "true"); box.append(p, t); }
    else if (style === "day") { const i = el("i", "ck-day-bar"); i.style.setProperty("--f", ((h * 60 + m) / 1440).toFixed(3)); box.append(t, i); } // how much of today you've already wasted
    else box.append(t);
    return box;
  };
})();

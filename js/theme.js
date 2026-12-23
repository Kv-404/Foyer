/* Runs before the first paint, so nobody gets flashbanged at midnight.
   Three choices: mode, background, highlight colour. */
(() => {
  "use strict";
  const html = document.documentElement;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const HEX = /^#[0-9a-f]{6}$/i;

  /* mode is the panels, background is behind them. Any mix works. */
  const MODES = (window.NT_MODES = { light: "Light", dark: "Dark", black: "Black", auto: "Auto" });
  const BACKS = (window.NT_BACKGROUNDS = { plain: "Plain", colour: "Colour", photo: "Photo", video: "Video", pinterest: "Pinterest" });
  /* effect = what the search bar, sites, dock and panels are made of */
  const EFFECTS = (window.NT_EFFECTS = { blur: "Blur", tint: "Tinted", solid: "Solid" });
  window.NT_PHOTOS = {
    sunlight: { name: "Sunrise over Earth" }, shuttle: { name: "Space Shuttle Endeavour" }, stars: { name: "The Milky Way" }, launch: { name: "Shuttle night launch" }, aurora: { name: "Aurora" },
    edge: { name: "Edge of the Earth" }, moon: { name: "Earthrise from the Moon" }, earth: { name: "Earth" }, saturn: { name: "Saturn", credit: "NASA/JPL/Space Science Institute" },
  };
  /* highlight colours: buttons, links, switches */
  const COLORS = (window.NT_COLORS = {
    blue: { name: "Blue", hex: "#2f6fed" }, violet: { name: "Violet", hex: "#7a4fd0" }, pink: { name: "Pink", hex: "#d63f76" }, red: { name: "Red", hex: "#d3423a" },
    orange: { name: "Orange", hex: "#d9681d" }, yellow: { name: "Yellow", hex: "#c99a06" }, green: { name: "Green", hex: "#2c9a5b" }, teal: { name: "Teal", hex: "#0f8f95" }, ink: { name: "Black and white", hex: "" },
  });
  /* background colours: seven soft, eight loud */
  const PAINTS = (window.NT_PAINTS = ["#cfe3ff", "#e0d4ff", "#ffd3df", "#ffdcc2", "#fff0b8", "#cdeedd", "#ece3d4", "#2456d6", "#6a3fd0", "#b92c64", "#bf342d", "#c9570f", "#1f7a4d", "#0f6f78", "#1c2545"]);
  const FONTS = (window.NT_FONTS = { clean: "Clean", system: "System", round: "Round", book: "Book", classic: "Classic", elegant: "Elegant", hand: "Handwritten", code: "Code", gothic: "Gothic" });
  const CLOCKS = (window.NT_CLOCKS = { plain: "Plain", thin: "Thin", stack: "Stacked", dots: "Dots", dial: "Dial", ring: "Ring", day: "Day bar", words: "Words", none: "None" });

  /* COLOUR MATHS. Don't. */
  const fromHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const gammaBullshit = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const unGammaBullshit = (v) => { v = Math.min(1, Math.max(0, v)); return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; };
  const toHexAgain = (a) => "#" + a.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
  const howBrightIsThisCrap = (h) => { const [r, g, b] = fromHex(h).map(gammaBullshit); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const canYouReadThis = (a, b) => { const x = howBrightIsThisCrap(a), y = howBrightIsThisCrap(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const stirColours = (a, b, t) => { const x = fromHex(a), y = fromHex(b); return toHexAgain(x.map((v, i) => v * (1 - t) + y[i] * t)); }; // t of b over a
  function intoColourHell(h) {
    const [r, g, b] = fromHex(h).map(gammaBullshit);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
  }
  /* Closest colour a screen can actually show. */
  function backFromColourHell(L, C, H) {
    for (;;) {
      const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      const out = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
      if (C <= 0.002 || out.every((v) => v >= -0.0005 && v <= 1.0005)) return toHexAgain(out.map(unGammaBullshit));
      C -= 0.002;
    }
  }
  /* Any colour you pick, made readable. Yes, even piss yellow. */
  function makeItReadable(c, dark, base) {
    const h = own(COLORS, c) ? COLORS[c].hex : HEX.test(c || "") ? c : "";
    if (!h) return { acc: dark ? "#f1f2f5" : "#1b1c20", hue: 0, C: 0 };
    const [, C0, H] = intoColourHell(h), hue = (H + 360) % 360;
    let L = dark ? 0.76 : 0.58, acc = backFromColourHell(L, Math.min(C0, dark ? 0.13 : 0.2), hue);
    while (canYouReadThis(acc, base) < 4.6 && L > 0.2 && L < 0.97) { L += dark ? 0.01 : -0.01; acc = backFromColourHell(L, Math.min(C0, dark ? 0.13 : 0.2), hue); }
    return { acc, hue, C: C0 };
  }
  const blackOrWhiteText = (h) => (canYouReadThis(h, "#ffffff") >= canYouReadThis(h, "#16171a") ? "#ffffff" : "#16171a");

  /* I stared at greys for three days */
  const fiftyShadesOfGrey = { light: { base: "#f7f7f9", ink: "#1b1c20", card: "#ffffff" }, dark: { base: "#121318", ink: "#f1f2f5", card: "#1d1f27" }, black: { base: "#000000", ink: "#f4f5f7", card: "#0e0f12" } };
  /* text colour that still reads on any background */
  function makeSureYouCanReadIt(back, ink, enough = 4.8) {
    let k = 0.7, c = stirColours(back, ink, k);
    while (canYouReadThis(c, back) < enough && k < 1) { k += 0.02; c = stirColours(back, ink, Math.min(1, k)); }
    return c;
  }

  /* Settings from older versions. */
  window.NT_dragIntoTheFuture = (a) => {
    const o = {};
    if (own(MODES, a.mode)) o.mode = a.mode;
    if (own(BACKS, a.bg)) o.bg = a.bg;
    if (o.mode || o.bg) return o;
    if (typeof a.look === "string") {
      const back = { colour: "colour", photo: "photo", video: "video", pinterest: "pinterest" }[a.look];
      return { mode: a.auto && !back ? "auto" : a.look === "dark" || back === "photo" || back === "video" ? "dark" : "light", bg: back || "plain" };
    }
    const t = a.theme;
    return { mode: !t || t === "system" ? "auto" : t === "ultra" ? "black" : ["dark", "midnight", "nord", "forest"].includes(t) ? "dark" : "light", bg: "plain" };
  };

  /* up, trouble, dead, github. Deeper ones on a pale page. */
  const trafficLights = (pre, onDark) => Object.fromEntries(["up", "warn", "down", "git"].map((k, i) => [pre + k, (onDark ? ["#3ecf8e", "#f5b83d", "#ff6b6b", "#b69cff"] : ["#16935a", "#b87400", "#d23b3b", "#7447d6"])[i]]));

  const now = { mode: "auto", bg: "plain", effect: "blur", color: "blue", paint: PAINTS[0], motion: "full", font: "clean", clock: "plain" };
  function digOutSetting(a) {
    if (!a) return;
    Object.assign(now, window.NT_dragIntoTheFuture(a));
    if (HEX.test(a.paint || "")) now.paint = a.paint;
    if (own(EFFECTS, a.effect)) now.effect = a.effect;
    if (a.color !== undefined) now.color = own(COLORS, a.color) || HEX.test(a.color || "") ? a.color : "blue";
    else if (HEX.test(a.accent || "")) now.color = a.accent;
    if (a.motion !== undefined) now.motion = a.motion === "reduced" ? "reduced" : "full";
    if (a.font !== undefined) now.font = own(FONTS, a.font) ? a.font : "clean";
    if (a.clock !== undefined) now.clock = own(CLOCKS, a.clock) ? a.clock : "plain"; // used to be a size. It only comes in small now
  }
  try { const s = JSON.parse(localStorage.getItem("nt.settings") || "null"); digOutSetting(s && (s.appearance || {})); } catch { /* settings are fucked, use the defaults */ }

  function slapItOn(a) {
    digOutSetting(a);
    const mode = now.mode === "auto" ? (mq.matches ? "dark" : "light") : now.mode, dark = mode !== "light", t = fiftyShadesOfGrey[mode];
    const media = now.bg === "photo" || now.bg === "video", solid = now.bg === "colour", page = solid ? now.paint : t.base;
    const muted = makeSureYouCanReadIt(dark ? t.card : t.base, t.ink), { acc, hue, C } = makeItReadable(now.color, dark, dark ? t.card : t.base);
    const over = media ? "#ffffff" : solid ? (canYouReadThis(page, "#ffffff") >= canYouReadThis(page, "#0c0d10") ? "#ffffff" : "#0c0d10") : t.ink;
    // tinted: your colour, deep in the dark and pale in the light. No colour picked? A bit of grey.
    const tint = !C ? stirColours(t.card, t.ink, 0.12) : dark ? stirColours(t.card, backFromColourHell(0.42, Math.min(C, 0.15), hue), 0.62) : stirColours(t.card, acc, 0.16);
    const put = {
      "--tint": tint, "--tint-soft": stirColours(t.card, tint, 0.45), 
      "--page": page, "--base": t.base, "--ink": t.ink, "--card": t.card, "--pane": t.card, "--muted": muted, "--subtle": muted,
      "--line": stirColours(t.card, t.ink, mode === "black" ? 0.16 : 0.1), "--line-strong": stirColours(t.card, t.ink, 0.22), "--control-line": stirColours(t.card, t.ink, 0.5),
      "--fill": stirColours(t.card, t.ink, dark ? 0.08 : 0.05), "--fill-strong": stirColours(t.card, t.ink, dark ? 0.14 : 0.1), "--seg-on": dark ? stirColours(t.card, t.ink, 0.26) : t.card,
      "--accent": acc, "--on-accent": blackOrWhiteText(acc), "--soft": stirColours(t.card, acc, dark ? 0.18 : 0.1), "--lt": dark ? 0 : 1, "--dk": dark ? 1 : 0,
      // p- for things on a card, o- for words straight on the background
      "--p-accent": acc, "--p-on": blackOrWhiteText(acc), "--p-ink": t.ink, "--p-card": t.card, "--p-muted": muted, "--p-lt": dark ? 0 : 1, "--p-dk": dark ? 1 : 0,
      "--o-ink": over, "--o-muted": media ? "rgb(255 255 255 / .9)" : makeSureYouCanReadIt(page, over, 6.5), ...trafficLights("--", over === "#ffffff" || (dark && !solid)), ...trafficLights("--p-", dark), "--sun": over === "#ffffff" || (dark && !solid) ? "#ffd166" : "#b86400", "--o-lt": over === "#ffffff" ? 0 : 1, "--o-dk": over === "#ffffff" ? 1 : 0,
    };
    Object.assign(html.dataset, { bg: now.bg, effect: now.effect, mode: dark ? "dark" : "light", motion: now.motion, font: now.font, clock: now.clock });
    html.toggleAttribute("data-black", mode === "black");
    html.toggleAttribute("data-media", media);
    html.toggleAttribute("data-over", media || solid);
    for (const [n, v] of Object.entries(put)) html.style.setProperty(n, v);
  }
  mq.addEventListener("change", () => { slapItOn(); if (window.NT) window.NT.emit("knob"); });
  slapItOn();
  window.NT_applyTheme = slapItOn;
})();

<h1 align="center">Foyer</h1>

<p align="center">
  <b>A calm, private start page for Brave and Chromium. One screen with the time, a search bar, your bookmarks and a short brief of what matters right now.</b><br>
  Weather, news, GitHub and live status are each one key away. No account, no tracking, no build step.
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/extension-Manifest%20V3-1c1917?style=flat-square">
  <img alt="Browsers" src="https://img.shields.io/badge/browsers-Brave%20%C2%B7%20Chrome%20%C2%B7%20Edge-1c1917?style=flat-square">
  <img alt="Plain JS" src="https://img.shields.io/badge/code-plain%20JS%20%2B%20CSS-1c1917?style=flat-square">
  <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-0-047857?style=flat-square">
  <img alt="Tracking" src="https://img.shields.io/badge/tracking-none-047857?style=flat-square">
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-047857?style=flat-square">
</p>

<p align="center">
  <img src="docs/screenshots/home-dark.jpg" alt="Foyer in dark mode: the date and a bookmarks strip across the top, a large clock with the weather beside it, a search bar, a row of pinned site icons, a four-line brief with day, week and year meters, status lights on both screen edges and a dock at the bottom" width="100%">
</p>

---

## What it does

Foyer replaces the new tab page. It starts small: on first run a short tour asks who it's for (Simple, Student, Developer, Designer or Trader), which panels to show and which sites to add. Developer panels such as GitHub and status pages stay off unless you pick them. Everything fits on one screen, with no scrolling. The page stays quiet and only shows colour when something needs you: a site is down, a service is degraded, or rain is on the way.

| Part | What you get |
|---|---|
| **Brief** | Up to five short lines: the weather outside, one headline, whether your sites are up, open PRs and issues, and any service that is having trouble. Lines with nothing to say are left out. |
| **Search** | Brave, Google, DuckDuckGo, Bing, Kagi, Startpage, Perplexity or your own URL. Live suggestions, pin matches and URL detection. Optional: suggest from your history, matched on this device only. `:3000` opens `localhost:3000`. |
| **Bookmarks** | Your browser's bookmarks bar across the top. Folders open as small menus, and anything that does not fit goes into a `»` menu. |
| **Your sites** | Tiles with names, as many as you like. More than one page? Swipe, scroll or use the dots. Keys `1`–`7` open the first seven tiles, `8` and `9` go to the previous and next page; drag to reorder. |
| **Ask AI** | `Shift`+`Enter` (or the Ask AI chip) opens Claude, ChatGPT, Perplexity, Grok or Copilot with your question filled in, signed in with your own account. Foyer holds no keys. |
| **Focus** | A Pomodoro timer and a site blocker. Blocked sites open a quiet Foyer page while you focus, or always. |
| **Pinterest** | Your public boards as a mood board, read from Pinterest's RSS. No login. |
| **Markets** | A stock watchlist: any Yahoo Finance symbol, with a sparkline, live prices, company search and market news under the watchlist, and an optional ticker tape along the bottom edge. Presets for India, the US, Europe, Japan, crypto and more. |
| **Local news** | Pick your country and a Local tab appears with Google News for it (plus The Hindu and Indian Express for India). |
| **Themes** | Light, Dark, Ultra dark, or Paper, Rose, Solarized, Midnight, Nord and Forest, with any accent colour. |
| **Your layout** | Turn off anything: the greeting, the date, each meter, each line of the brief, the bookmarks bar. The page closes up around what's left. |
| **Weather** | Now, the next 12 hours, 7 days, air quality, UV, wind, humidity, sunrise, sunset and visibility. The source is always named. |
| **News** | World, India, Tech, Security and Dev. Read them merged or one category at a time. Add any RSS or Atom feed. |
| **Status lights** | Thin marks on the screen edges. Your own sites on the left; cloud services and running local dev servers on the right. Green, yellow or red, with details on hover. |
| **GitHub** | Open pull requests and issues across your public repositories. |

## Headline numbers

| | |
|---|---|
| **1** screen | nothing scrolls; panels float over the page and close with `Esc` |
| **25** feeds | in 6 news categories, out of the box |
| **8** search engines | plus a custom URL |
| **0** dependencies | plain HTML, CSS and JavaScript, about 8,400 lines; no build step |
| **0** keys needed | weather, news and status all work without an account |
| **0** bytes | of data sent to Foyer: there is no Foyer server (installing opens the welcome page on foyer.kv404.dev once) |

---

## A tour

All screenshots use generic demo settings.

### Weather

Press `W`. Current conditions, a 12-hour curve and a 7-day range bar per day. Below that, six tiles: air quality, UV, wind, humidity, sunrise and visibility. The footer names where each number comes from.

<p align="center">
  <img src="docs/screenshots/weather.jpg" alt="Weather panel: 11 degrees and overcast in Lisbon, a seven day forecast with range bars, a twelve hour temperature curve and tiles for air quality, UV, wind, humidity, sunrise and visibility" width="100%">
</p>

### News

Press `N`. Two lead stories, then one merged list from every category you turned on. Filter chips across the top, and a source counter that tells you if a feed failed and why.

<p align="center">
  <img src="docs/screenshots/news.jpg" alt="News panel: category chips for All, Tech, Security and Dev, two lead stories and a two column list of headlines with source, category and age" width="100%">
</p>

### Status lights

Hover any mark on the screen edge for the details: what the status page says, or your site's response code and time, and when it was last checked. Press `S` for the full Status panel.

<p align="center">
  <img src="docs/screenshots/rail.jpg" alt="Hovering the GitHub mark on the right edge shows a small card: GitHub, githubstatus.com, All Systems Operational, checked just now" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/status.jpg" alt="Status panel listing your sites with response codes and times, cloud services with their state, and local dev ports" width="100%">
</p>

### Search

Type to get suggestions from your engine, plus matching pins. If you turn on history suggestions, pages you have visited come first. Arrow keys move, `Enter` opens, `Tab` fills in.

<p align="center">
  <img src="docs/screenshots/search.jpg" alt="Search bar with the query rust async and a list of suggestions below it" width="100%">
</p>

### Settings and light mode

Press `,`. Eight sections: General, Search, Weather, Sections, News, Projects, Developer and Data. Changes apply at once. Light, dark or follow the system.

<p align="center">
  <img src="docs/screenshots/settings.jpg" alt="Settings drawer on the right, open on General: your name, theme, motion and clock format" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/home-light.jpg" alt="The same page in light mode" width="100%">
</p>

---

## Install

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/foyer/ioodnimfejdeehkaahfkipcjdbfhffbg). More at [foyer.kv404.dev](https://foyer.kv404.dev).

Or load it from source:

1. Download or clone this repository.
2. Open `brave://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the repository folder.
4. Open a new tab. If the browser asks whether to keep the new tab page, choose **Keep**.

A new tab starts with the cursor in Foyer's search bar, not the browser's address bar, and the address bar stays empty. To do it the tab quietly reopens itself once (about 50 ms, see `js/focus.js`); turn it off in **Settings → Search** if you prefer the browser's.

If news or status does not load, the browser may be holding back site access. Click **Allow access** in the top bar, or set **Site access** to *On all sites* in the extension's details.

## Keys

| Key | Action |
|---|---|
| `/` | Focus search |
| `Shift`+`Enter` | Ask your AI instead of searching |
| `1`–`7` | Open one of your first seven sites |
| `8` `9` | Previous page, next page of sites |
| `W` `N` `G` `S` | Weather, News, GitHub, Status |
| `F` `P` `M` | Focus, Pinterest, Markets |
| `,` | Settings |
| `Esc` | Close a panel or menu |

## Optional keys

Weather works without any keys, using [Open-Meteo](https://open-meteo.com).

- **Nearby air-quality station.** A free token from [aqicn.org](https://aqicn.org/data-platform/token/) switches air quality from a model estimate to the closest ground station.
- **AccuWeather.** Paste your own free key from [developer.accuweather.com](https://developer.accuweather.com/). The free tier allows 50 calls a day, and Foyer caches to stay under it.

Keys stay in this browser and are left out of settings exports.

## How it works

Foyer is a Manifest V3 extension that overrides the new tab. Each part is a small module that registers itself, fetches its own data, caches it in the extension's storage and reports a summary. The brief reads those summaries and writes a few lines.

```
newtab.html
  ├─ search.js     suggestions from your engine
  ├─ weather.js    Open-Meteo · WAQI · AccuWeather
  ├─ news.js       RSS / Atom / JSON feeds
  ├─ monitors.js   your sites · status pages · localhost · GitHub
  ├─ bookmarks.js  the browser's bookmarks bar (read only)
  ├─ timer.js      focus timer · site blocker (rules live in background.js)
  ├─ pinterest.js  public boards via RSS
  ├─ watchlist.js  stock watchlist (Yahoo Finance)
  ├─ app.js        clock · site tiles · brief · dock and panels
  └─ tour.js       first-run setup
```

## Project layout

```
manifest.json      extension manifest (MV3), permissions and CSP
newtab.html        the page
js/focus.js        hands a new tab's focus to Foyer's search bar instead of the address bar
js/theme.js        applies light or dark before first paint
js/defaults.js     default settings, news feeds and search engines
js/core.js         shared helpers: settings, safe fetch, safe links, events
js/app.js          clock, pins, brief, dock and panels
js/search.js       search bar and suggestions
js/weather.js      weather and air quality
js/news.js         news feeds
js/monitors.js     site status, services, localhost, GitHub
js/bookmarks.js    bookmarks strip
js/settings.js     settings drawer
js/timer.js        focus timer and site-blocker settings sync
js/background.js   service worker: welcome page on install, toolbar icon, blocker rules
js/blocked.js      the page a blocked site opens (blocked.html)
js/pinterest.js    Pinterest mood board
js/watchlist.js    stock watchlist
js/tour.js         first-run tour and loadouts
css/               styles, one file per part
fonts/             Geist and Geist Mono (SIL Open Font License)
docs/screenshots/  images for this README
```

## Privacy and security

No accounts, no analytics, no remote code. Settings live only in the extension's own storage. Requests go only to the services you can see on the page: the weather and air-quality providers, your search engine (suggestions can be turned off), the news feeds you turn on, Yahoo Finance for your watchlist prices and market news, and for company search (the text you type is sent to it), the status pages and sites you add, Google News for your country, Pinterest for boards you add, and `localhost` for dev servers. Prices refresh every 15 seconds while quotes are on screen (the Markets sheet or the ticker tape) and the tab is visible; otherwise every 10 minutes for the brief. Your location is rounded to about 1 km unless you turn on exact location. If location is denied or not given, the place-name lookup (BigDataCloud) is sent without coordinates, so the service estimates an approximate place from your IP; pick a city to avoid it.

History suggestions are off by default. If you turn them on, the browser asks for the optional `history` permission, and your history is matched on this device only. It is never sent or stored, and turning the setting off gives the permission back. Ask AI sends nothing itself: it opens the AI site you picked with your question in the address. Installing opens the welcome page on foyer.kv404.dev once; Foyer has no server of its own.

The page runs under a strict Content Security Policy with Trusted Types. Every link is checked before it is used, fetches send no cookies or referrer and are size-capped, and bookmarks are read only. See [SECURITY.md](SECURITY.md) for the full model and how to report an issue.

## License

[MIT](LICENSE). Copyright (c) 2026 Kv. Geist fonts by Vercel, under the SIL Open Font License 1.1.

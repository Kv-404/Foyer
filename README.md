<h1 align="center">Foyer</h1>

<p align="center">
  <b>A new tab that wants nothing from you.</b><br>
  The time, a search bar and the few things you actually use. No feed, no ads, no account.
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
  <img src="docs/screenshots/home.jpg" alt="Foyer over a NASA photo of Earth: the date, a heavy clock and the weather on one line, a greeting, a search bar, five sites and a small dock with My day, Focus and Markets" width="100%">
</p>

## What's on it

A short setup asks what you want and leaves the rest off. Nothing on the page ever needs scrolling.

| Part | What you get |
|---|---|
| **Clock** | Nine styles, from plain digits to a dial, dots or words ("Quarter past six"), with the date and weather beside it. |
| **Search** | Brave, Google, DuckDuckGo, Bing, Kagi, Startpage, Perplexity or your own. Start typing and the page moves up to make room for results. |
| **Quick answers** | Sums, units and money, answered as you type: `18% of 240`, `5 ft 8 in cm`, `20 usd in eur`. |
| **Ask AI** | `Shift`+`Enter` opens Claude, ChatGPT, Perplexity, Grok or Copilot with your question, in your own account. |
| **My day** | Tasks, deadlines and notes. |
| **Focus** | A timer that blocks the sites you choose while it runs, or all the time. |
| **Markets** | Prices for any stock, index or crypto, with market news beside them. |
| **Read later** | Right-click any page, or press `Alt`+`Shift`+`S`. The button only appears once something is saved. |
| **Weather** | Now, the next 12 hours, the week, air quality and UV. |
| **World clocks** | Up to four cities. |
| **Bookmarks** | Your bookmarks bar as one quiet row at the top, so you can hide the browser's. |
| **Developer tools** | Slim bars on the screen edges for your sites, service status, running ports and GitHub. Point at them to read them. |

## Make it yours

Light, dark, pure black or automatic. A plain page, any colour, nine NASA photos, your own photo or video, or a Pinterest board whose pins scroll behind the page. Nine fonts, any button colour, and blurred, tinted or solid menus.

<p align="center"><img src="docs/screenshots/customise.jpg" alt="The Customise panel with nine clocks and nine fonts, beside a pink page in an elegant italic font" width="100%"></p>

| | |
|---|---|
| ![My day with its Tasks section open](docs/screenshots/myday.jpg) | ![Focus timer with blocked sites, over a photo of Saturn](docs/screenshots/focus.jpg) |
| ![Markets with prices on the left and news on the right](docs/screenshots/markets.jpg) | ![Weather for London with the week and the next twelve hours](docs/screenshots/weather.jpg) |
| ![Search answering 18% of 240 as you type](docs/screenshots/search.jpg) | ![Service status opened from the edge of the screen](docs/screenshots/status.jpg) |

## Install

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/foyer/ioodnimfejdeehkaahfkipcjdbfhffbg), or try it live at [foyer.kv404.dev](https://foyer.kv404.dev).

From source:

1. Download or clone this repository.
2. Open `brave://extensions` or `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Open a new tab. If the browser asks, choose **Keep it**.

A new tab starts with the cursor in Foyer's search bar. To do that the tab reopens itself once, in about 50 ms (see `js/focus.js`). You can turn it off in the search settings.

## Keys

| Key | Action |
|---|---|
| `/` | Search |
| `Shift`+`Enter` | Ask your AI instead |
| `1`–`9` | Open one of your first nine sites |
| `D` `F` `M` `W` | My day, Focus, Markets, Weather |
| `E` or `,` | Customise |
| `Alt`+`Shift`+`S` | Save the page you're on to Read later |
| `Esc` | Close |

## Optional keys

Weather works without any keys, using [Open-Meteo](https://open-meteo.com).

- **Nearby air-quality station.** A free token from [aqicn.org](https://aqicn.org/data-platform/token/) switches air quality from a model estimate to the closest ground station.
- **AccuWeather.** Paste your own free key from [developer.accuweather.com](https://developer.accuweather.com/). The free tier allows 50 calls a day, and Foyer caches to stay under it.

Keys stay in this browser and are left out of settings exports.

## How it's built

Manifest V3, plain HTML, CSS and JavaScript. No framework, no dependencies, no build step. The comments are honest.

```
newtab.html        the page
js/theme.js        colours, before the first paint
js/defaults.js     default settings
js/core.js         settings, safe fetch, safe links, events
js/app.js          clock, sites, menus, keys
js/page.js         the dock and the edges
js/blocks.js       my day, read later, the edge bars
js/bubble.js       the bounce
js/clocks.js       nine clocks
js/backdrop.js     photos, videos, the Pinterest wall
js/search.js       search bar and suggestions
js/answers.js      sums, units, money
js/weather.js      weather and air quality
js/watchlist.js    markets; js/marketnews.js, its news
js/timer.js        focus timer; js/background.js, the blocker
js/monitors.js     sites, services, GitHub; js/ports.js, localhost
js/tour.js         setup; js/settings.js, Customise; js/pickers.js, shared by both
photos/            NASA photos, see photos/CREDITS.txt
fonts/             eight open fonts, see fonts/OFL.txt
```

## Privacy

No accounts, no analytics, no remote code, no Foyer server. Tasks, notes, saved links, photos and videos never leave your browser. Requests go only to the services you turn on, without cookies or a referrer. History suggestions are off until you turn them on, and are matched on your device only.

The page runs under a strict Content Security Policy with Trusted Types. See [SECURITY.md](SECURITY.md) for the details and how to report an issue, and the [privacy policy](https://foyer.kv404.dev/privacy/).

## Credits

Photos by NASA, and NASA/JPL/Space Science Institute for Saturn. NASA does not endorse Foyer. Weather by [Open-Meteo](https://open-meteo.com). Fonts under the SIL Open Font License.

## License

[MIT](LICENSE). Copyright (c) 2026 Kv.

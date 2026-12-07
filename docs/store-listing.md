# Chrome Web Store — Foyer 2.1.0

Upload: `foyer-2.1.0.zip` (in this folder). Developer Dashboard → Foyer → **Package** → Upload new package.

The **name** and **summary** come from the zip (manifest), not from the dashboard:

- Name: `Foyer – Private New Tab & Start Page`
- Summary: `Private new tab: your sites, weather, news, a focus timer that blocks distractions, markets and themes. No ads, no tracking.`

---

## 1. Store listing tab

### Description (paste as is)

```
Foyer is a calm, private new tab page for Chrome, Brave, Edge and other Chromium browsers. It starts empty and becomes yours in a one-minute setup.

PICK WHO IT'S FOR
Start from a loadout and change anything after:
• Simple: clock, weather, news and your sites
• Student: a focus timer that blocks distracting sites
• Developer: GitHub, site uptime, service status and local servers
• Designer: your Pinterest boards as a mood board
• Trader: a stock watchlist with a ticker tape

ON YOUR NEW TAB
• Your sites as tiles with names. Add as many as you like and swipe for more. Keys 1–7 open tiles, 8 and 9 turn the page.
• Search with Brave, Google, DuckDuckGo, Bing, Kagi and more, or press Shift+Enter to ask Claude, ChatGPT, Perplexity, Grok or Copilot. Your question opens in your own account.
• Optional history suggestions: pages you have visited, matched on your device only. Off until you turn it on.
• Weather and air quality, now and for the week.
• News you pick, plus a Local tab for your country.
• Focus timer: block YouTube, Instagram, Reddit, X and any site you choose, during a session or all the time. Short links, embeds and video players on other sites are blocked too.
• Markets: indices and stocks from India, the US, Europe, Japan, crypto and more, with live prices, company search, market news and a scrolling ticker.
• News you can edit: add or remove local and market feeds.
• Pinterest: your public boards as a mood board.
• A short daily brief that only speaks up when something matters.

MAKE IT YOURS
• Themes: Light, Dark, Ultra dark, Paper, Rose, Solarized, Midnight, Nord and Forest, with any accent colour.
• Turn off anything: the greeting, the date, each progress bar, each line of the brief, the bookmarks bar.

PRIVATE BY DESIGN
• No account, no ads, no analytics, no tracking.
• Settings stay in your browser. Foyer has no server.
• Extra access is asked for only when you turn a feature on.
• Open source: https://github.com/Kv-404/Foyer

Website and help: https://foyer.kv404.dev
```

### Other fields

| Field | Value |
|---|---|
| Category | Productivity (Tools if it asks for a subcategory) |
| Language | English |
| Official URL | `foyer.kv404.dev`. Shows only after the domain is verified in Google Search Console with the same Google account. This is the field that puts the **Website** link on the store page. |
| Homepage URL | `https://foyer.kv404.dev` |
| Support URL | `https://github.com/Kv-404/Foyer/issues` |
| Mature content | No |

### Graphics

| Asset | Size | Notes |
|---|---|---|
| Store icon | 128×128 PNG | `icons/icon128.png` |
| Screenshots | 1280×800 (or 640×400), up to 5 | The current ones show 1.0. Suggested 2.1 set: home with tiles + ticker, Focus panel, Settings → Look (themes), tour "Who is this for?", Pinterest board. |
| Small promo tile | 440×280 PNG | Needed to be featured |
| Marquee | 1400×560 PNG | Optional |

---

## 2. Privacy practices tab

### Single purpose

```
Foyer replaces the browser's new tab page with a private, customizable start page: your sites, search, weather, news and the tools you choose (focus timer with site blocker, markets, Pinterest boards), all on one screen.
```

### Permission justifications

| Permission | Justification (paste) |
|---|---|
| `newtab` override | Foyer is a new tab page; it replaces the default new tab with its own page. |
| `bookmarks` | Shows the user's bookmarks bar on the new tab page. Read only; bookmarks are never changed or sent anywhere. |
| `favicon` | Shows each site's icon on the user's site tiles and bookmarks, from the browser's own icon cache. |
| `geolocation` | Gets the user's approximate location (rounded to about 1 km) for local weather, only when they choose automatic location. They can pick a city instead. |
| `history` (optional) | Optional. Requested only when the user turns on "Suggest from your history" in Settings → Search. Used to suggest pages they have visited while they type in Foyer's search bar. Matched on the device only; nothing is transmitted, stored or shared. The user can turn it off, which releases the permission. |
| `storage` | Shares the focus timer and the list of sites to block between open tabs and the background worker, so blocking starts and ends at the right time. |
| `alarms` | Ends a focus session and lifts site blocking at the right moment, even when no Foyer tab is open. |
| `declarativeNetRequestWithHostAccess` | Blocks the sites the user adds to the focus blocker, only during a focus session or when they choose "always". It acts only on sites the user has granted access to; nothing is blocked or changed otherwise. |
| Host permissions | Fetches the data shown on the page: weather (Open-Meteo, AccuWeather, WAQI), news feeds, search suggestions, status pages, market prices and company search (Yahoo Finance) and GitHub. No cookies are sent. |
| Optional host permissions (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`) | Asked for only when the user adds something that needs it: a site to monitor, a news feed, a Pinterest board, local news, a site to block, or their own local dev servers (localhost, when they turn on Local servers). Only that site is requested. |
| Remote code | **No**, I am not using remote code. All code ships in the package. |

### Data usage

Tick only:

- **Location**: approximate location, used for weather. It is sent to the weather service and not stored or shared by the developer.
- **Web history**: optional history suggestions. History is read on the device only when the user turns the feature on, and is never transmitted, stored or shared.

Leave everything else unticked: personally identifiable info, health, financial, authentication, personal communications, user activity and website content.

Tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

| Field | Value |
|---|---|
| Privacy policy URL | `https://foyer.kv404.dev/privacy/` |

Before you submit 2.1, deploy the updated privacy policy (dated 7 December 2026, Foyer 2.1). It adds optional history suggestions and Yahoo Finance company search. Check the live page shows it.

---

## 3. Distribution tab

| Field | Value |
|---|---|
| Visibility | Public |
| Regions | All regions |

---

## 4. Submit

1. Upload `foyer-2.1.0.zip` on the Package tab.
2. Fill sections 1–3 above.
3. Click **Submit for review**. Edits saved without submitting stay as a draft and don't go live.
4. Because of the new optional `history` permission, review may take a few days.

# Chrome Web Store — Foyer 2.2.0

Upload: `foyer-2.2.0.zip` (in this folder). Developer Dashboard → Foyer → **Package** → Upload new package.

The **name** and **summary** come from the zip (manifest), not from the dashboard:

- Name: `Foyer – Private New Tab & Start Page`
- Summary: `Private new tab: your sites, weather, tasks, a focus timer that blocks distractions, markets and themes. No ads, no tracking.`

---

## 1. Store listing tab

### Description (paste as is)

```
A new tab that wants nothing from you.

Most new tab pages are loud: feeds, ads, trending stories. Foyer shows the time, a search bar and the few things you actually use. A short setup asks what you want and leaves the rest off.

ON YOUR NEW TAB
• A clock in nine styles, with the date and weather beside it
• Your sites, one click or one number key away
• Search with Brave, Google, DuckDuckGo, Bing, Kagi and more
• Sums, units and money answered as you type
• Shift+Enter asks Claude, ChatGPT, Perplexity, Grok or Copilot, in your own account
• Your bookmarks as one quiet row, so you can hide the browser's bar

TOOLS, ONLY IF YOU WANT THEM
• My day: tasks, deadlines and notes
• Focus: a timer that blocks the sites you choose
• Markets: stocks, indices and crypto, with market news
• Read later: right-click any page to save it
• World clocks for up to four cities
• Developer tools: your sites, service status, running ports and GitHub, as slim bars on the screen edge

MAKE IT YOURS
• Light, dark, pure black or automatic
• A plain page, any colour, NASA photos, your own photo or looping video, or a Pinterest board
• Nine fonts and any button colour

PRIVATE BY DESIGN
• No account, no ads, no analytics, no tracking
• Tasks, notes, photos and settings stay in your browser. Foyer has no server
• Extra access is asked for only when you turn a feature on
• Open source: https://github.com/Kv-404/Foyer

Photos by NASA. NASA does not endorse Foyer.
Website and live demo: https://foyer.kv404.dev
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
| Screenshots | 1280×800, up to 5 | `docs/store/`, in order: 1-home, 2-customise, 3-myday, 4-markets, 5-weather. Remove the old ones first. |
| Small promo tile | 440×280 PNG | Needed to be featured |
| Marquee | 1400×560 PNG | Optional |

---

## 2. Privacy practices tab

### Single purpose

```
Foyer replaces the browser's new tab page with a private, customizable start page: a clock, search, your sites, weather and the tools you choose (tasks, focus timer with site blocker, markets, read later), all on one screen.
```

### Permission justifications

| Permission | Justification (paste) |
|---|---|
| `newtab` override | Foyer is a new tab page; it replaces the default new tab with its own page. |
| `bookmarks` | Shows the user's bookmarks bar on the new tab page. Read only; bookmarks are never changed or sent anywhere. |
| `favicon` | Shows each site's icon on the user's site tiles and bookmarks, from the browser's own icon cache. |
| `geolocation` | Gets the user's approximate location (rounded to about 1 km) for local weather, only when they choose automatic location. They can pick a city instead. |
| `history` (optional) | Optional. Requested only when the user turns on "Suggest from your history" in Settings → Search. Used to suggest pages they have visited while they type in Foyer's search bar. Matched on the device only; nothing is transmitted, stored or shared. The user can turn it off, which releases the permission. |
| `storage` | Saves the user's tasks, notes, saved links and settings, and shares the focus timer and the list of sites to block between open tabs and the background worker. Everything stays on the device. |
| `alarms` | Ends a focus session and lifts site blocking at the right moment, even when no Foyer tab is open. |
| `declarativeNetRequestWithHostAccess` | Blocks the sites the user adds to the focus blocker, only during a focus session or when they choose "always". It acts only on sites the user has granted access to; nothing is blocked or changed otherwise. |
| `contextMenus` | **New in 2.2.** Adds one item, "Read later in Foyer", to the right-click menu when the user turns on Read later. |
| `activeTab` | **New in 2.2.** When the user picks "Read later in Foyer" or presses its shortcut, reads the address and title of the current tab so it can be saved to their list on this device. Nothing else is read, and nothing is sent. |
| Host permissions | Fetches the data shown on the page: weather (Open-Meteo, AccuWeather, WAQI), search suggestions, market prices, currency rates and company search (Yahoo Finance), market news feeds, status pages and GitHub. No cookies are sent. |
| Optional host permissions (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`) | Asked for only when the user adds something that needs it: a site to monitor, a Pinterest board, a site to block, or their own local dev servers. Only that site is requested. |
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

The live policy must show "Foyer 2.2" before you submit.

---

## 3. Distribution tab

| Field | Value |
|---|---|
| Visibility | Public |
| Regions | All regions |

---

## 4. Submit

1. Upload `foyer-2.2.0.zip` on the Package tab.
2. Fill sections 1–3 above.
3. Click **Submit for review**. Edits saved without submitting stay as a draft and don't go live.
4. Two new permissions (`contextMenus`, `activeTab`) mean the review may take a few days. Neither shows existing users a new warning.

# Security

Foyer is a new-tab page. It has no accounts, no server, no analytics and no remote code.
Everything it runs ships inside the extension.

## Permissions

| Permission | Why |
| --- | --- |
| `chrome_url_overrides.newtab` | Foyer is the new-tab page. |
| `bookmarks` | Read-only: shows your bookmarks bar in the top strip. Foyer never creates, changes or deletes bookmarks, and `javascript:` bookmarklets are not shown. |
| `favicon` | Site icons come from the browser's own favicon cache (`/_favicon/`). Nothing is fetched for them. |
| `storage`, `alarms` | Share the focus timer and block list between tabs and the background worker, and end a focus session on time. |
| `declarativeNetRequestWithHostAccess` | The focus blocker. It acts only on sites you added to the block list and granted access to. |
| `geolocation` | Weather in "Automatic" mode. Coordinates are rounded to 2 decimals (about 1 km) before use. |
| `history` (optional) | Asked for only when you turn on "Suggest from your history" in Settings → Search. Matched on this device while you type. Never sent or stored. Turning the setting off gives the permission back. |
| `contextMenus`, `activeTab` | "Read later" in the right-click menu and its keyboard shortcut. Foyer gets the address and title of a page only when you save it. |
| Fixed `host_permissions` | The weather, search-suggestion, market-news, market-data, GitHub and status hosts used by the defaults. |
| `optional_host_permissions: https://*/*` | Granted one host at a time, only when you add a feed, project or status page and click Add (or Allow after an import). Never granted up front. |

Foyer does **not** ask for `tabs`, `cookies`, `webRequest`, `<all_urls>` or any content scripts.
It cannot see or change the pages you visit. The one exception is a page you save to Read later: it gets that page's address and title, at that moment. It reads your history only if you turn on history suggestions, and only on this device.

`externally_connectable` is set to `{ "ids": [] }`: no other extension and no web page can message Foyer.
There are no `web_accessible_resources`, so web pages cannot load, frame or fingerprint Foyer's files.

## Content Security Policy

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self';
connect-src https: http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'none';
form-action 'none'; frame-ancestors 'none';
require-trusted-types-for 'script'; trusted-types foyer-inert
```

- Only the extension's own scripts run. No inline scripts, no `eval`, no CDN.
- Styles, fonts and images are local. Fonts ship in `fonts/`.
- Network requests go only to https hosts or to your own machine.
- The page cannot be framed (`frame-ancestors 'none'`).
- Trusted Types is enforced. `innerHTML` and similar HTML sinks throw.
  The only policy, `foyer-inert`, is used by the market news reader to hand feed text to `DOMParser`,
  whose documents are inert (no scripts run, nothing loads).

## Untrusted content

Feeds, API responses, search suggestions, imported settings and anything you type are treated as untrusted.

- Text is written with `textContent` only. Nothing remote is turned into HTML on the page.
- Every link and navigation goes through `NT.safeUrl`: only `http:` and `https:`, no credentials in the URL, at most 2048 characters.
  `javascript:`, `data:`, `file:`, `blob:`, `chrome:` and the rest are dropped.
- Links use `rel="noreferrer noopener"`. New tabs open with `noopener,noreferrer`.
- RSS/Atom feeds that declare entities (an internal DTD subset) are refused, so entity-expansion attacks don't parse.
- Control and bidi-override characters are removed from titles and suggestions.
- Settings are merged over the defaults. Only known keys of the right type survive.
  Imports are also capped at 256 KB, every URL is re-checked, list sizes are limited, and `__proto__` / `constructor` paths are refused.

## Network

- Every request uses `credentials: "omit"` and `referrerPolicy: "no-referrer"`. No cookies are sent anywhere, including to your own sites.
- Every request has a timeout. Response bodies are read with a hard size cap and abandoned once they pass it.
- A remote response that redirects to `localhost` is refused, so a feed can't read your dev servers.
- The localhost check is a body-less `GET` to the ports you list, with `redirect: "manual"`. The response is never read.
- User-added projects, status pages and custom search URLs must be `https://`.

## What leaves your browser

Every request reveals your IP address and browser to the host it goes to. Beyond that:

| Who | What they receive |
| --- | --- |
| Open-Meteo | Rounded coordinates (2 decimals) and units, for the forecast and air quality. City names you search for in Settings. |
| BigDataCloud | Rounded coordinates, to name the place. If location is denied or unavailable, the request has no coordinates and the service estimates an approximate place from your IP. |
| Your search engine | Text you type in the search box, only if suggestions are on. Anything that looks like a URL, an address or an e-mail is never sent. Searches you run go to the engine you picked. |
| Market news sites | A plain request for the feed, while Markets is on. |
| Yahoo Finance | The symbols on your watchlist, for prices (every 15 s while they are on screen and the tab is visible, otherwise every 10 min for the brief). Text you type in company search. |
| Pinterest | A request for each public board you added, and its image server for the pictures. |
| Your history | Nothing. It is matched on this device only. |
| Ask AI | Nothing from Foyer. It opens the AI site you picked with your question in the address; that site gets it. |
| GitHub API | Your GitHub username, to read your public events. |
| Status pages | A request for `/api/v2/status.json`. |
| Your projects | A request for the page, to time it and read its status code. |
| Your machine | A request to each port you listed. |

## Data stored

All data lives in the extension's own `localStorage`. Web pages and other extensions cannot read it.

- Settings: your name (optional), sites, projects, ports, status pages, GitHub username, chosen city.
- Tasks, deadlines, notes and saved links. Photos and videos you add.
- Caches: weather, market news, prices and status responses, and the last automatic location (rounded coordinates and place name).
- Uptime history for your projects (last 40 checks).

No passwords or tokens are needed; the optional weather keys you enter stay in the extension's storage. Search queries are never stored.
Settings → Data lets you export, import, clear the cache or reset everything.

## Reporting a problem

Please report security issues privately through the repository's GitHub security advisory form
(Security → Report a vulnerability), not in a public issue.
Include the version from Settings → Data and the steps to reproduce.

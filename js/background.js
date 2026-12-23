/* The bouncer: toolbar icon, read later, site blocker.
   Reads { block: { on, mode, sites }, focus: { phase, endsAt, paused } } from chrome.storage.local.
   Two layers, because YouTube is a sneaky bastard:
     1. a network rule that redirects blocked sites;
     2. a tab watcher, for sites whose service worker or pushState skips the network.
   An alarm lifts the block when the session ends. It works. Don't touch it. */
// Module worker on purpose. importScripts() is a Trusted Types sink,
// so our own CSP kills it and the whole worker dies. Found out the hard way.
import "./blockmap.js";

const RULE_PAGE = 1, RULE_ALL = 2;
const ALL_TYPES = ["main_frame", "sub_frame", "media", "image", "xmlhttprequest", "script", "stylesheet", "font", "object", "ping", "websocket", "webtransport", "other"];
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const BLOCKED = chrome.runtime.getURL("blocked.html");

let now = { active: false, sites: [], domains: [] };   // what's blocked right now, aliases included

chrome.runtime.onInstalled.addListener(() => layDownTheLaw());
chrome.runtime.onStartup.addListener(layDownTheLaw);
chrome.action.onClicked.addListener(() => chrome.tabs.create({}));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.block || changes.focus)) layDownTheLaw();
});
chrome.permissions.onAdded.addListener(layDownTheLaw);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "focus-end") layDownTheLaw(); });

/* TAB WATCHER: any address change in any tab */
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  await busyBouncer;
  if (now.active && isThisSiteForbidden(info.url)) throwThemOut(tabId, info.url);
});

function isThisSiteForbidden(url) {
  let h;
  try { const u = new URL(url); if (u.protocol !== "https:" && u.protocol !== "http:") return false; h = u.hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return false; }
  return now.domains.some((d) => h === d || h.endsWith("." + d));
}
function throwThemOut(tabId, url) {
  chrome.tabs.update(tabId, { url: BLOCKED + "?u=" + encodeURIComponent(url) }).catch(() => {});
}
async function kickOutTheSquatters() {
  // we only see URLs of sites you gave us access to, so just the blocked ones
  const watchTheTabs = await chrome.tabs.query({}).catch(() => []);
  for (const t of watchTheTabs) if (t.url && isThisSiteForbidden(t.url)) throwThemOut(t.id, t.url);
}

/* READ LATER: right-click a page or link, or press the shortcut. Only while the card is on. */
async function showOrHideTheMenu() {
  const { later } = await chrome.storage.local.get("later");
  await chrome.contextMenus.removeAll();
  if (later && later.on) chrome.contextMenus.create({ id: "later", title: "Read later in Foyer", contexts: ["page", "link", "selection", "image", "video"], documentUrlPatterns: ["http://*/*", "https://*/*"] });
}
async function saveForLater(url, title) {
  if (!/^https?:\/\//i.test(url || "")) return;
  const got = (await chrome.storage.local.get("desk.later"))["desk.later"], list = Array.isArray(got) ? got : [];
  await chrome.storage.local.set({ "desk.later": [{ id: crypto.randomUUID(), url, title: String(title || "").slice(0, 200), read: false }, ...list.filter((x) => x && x.url !== url)].slice(0, 200) });
  // a tick on the icon, so you know it worked
  await chrome.action.setBadgeBackgroundColor({ color: "#1f8a5b" });
  await chrome.action.setBadgeText({ text: "\u2713" });
  setTimeout(() => chrome.action.setBadgeText({ text: "" }), 1800);
}
chrome.contextMenus.onClicked.addListener((info, tab) => { if (info.menuItemId === "later") saveForLater(info.linkUrl || info.pageUrl, info.linkUrl ? "" : tab && tab.title); });
chrome.commands.onCommand.addListener(async (what, tab) => {
  const { later } = await chrome.storage.local.get("later");
  if (what === "read-later" && later && later.on && tab) saveForLater(tab.url, tab.title);
});
chrome.runtime.onInstalled.addListener(showOrHideTheMenu);
chrome.runtime.onStartup.addListener(showOrHideTheMenu);
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.later) showOrHideTheMenu(); });

let busyBouncer = Promise.resolve();
function layDownTheLaw() { busyBouncer = busyBouncer.then(enforceTheDamnRules, enforceTheDamnRules); return busyBouncer; }
layDownTheLaw(); // the worker naps constantly, rebuild the list whenever it wakes

async function enforceTheDamnRules() {
  const { block, focus } = await chrome.storage.local.get(["block", "focus"]);
  const t = Date.now();
  const supposedToBeWorking = !!focus && focus.phase === "work" && !focus.paused && focus.endsAt > t;
  await chrome.alarms.clear("focus-end");
  if (supposedToBeWorking) chrome.alarms.create("focus-end", { when: focus.endsAt + 500 });

  const sites = (block && Array.isArray(block.sites) ? block.sites : [])
    .filter((d) => typeof d === "string" && DOMAIN.test(d)).slice(0, 100);
  const naughtyListRightNow = !!block && block.on === true && sites.length > 0 && (block.mode === "always" || supposedToBeWorking);
  const domains = self.NT_blockDomains(sites);
  now = { active: naughtyListRightNow, sites, domains };
  if (naughtyListRightNow) kickOutTheSquatters();

  const dnr = chrome.declarativeNetRequest;
  if (!dnr) return;
  /* Rule 1: your sites land on our blocked page. Rule 2: their aliases (embeds, video servers) get told to fuck off. */
  const writeTheRules = naughtyListRightNow ? [{
    id: RULE_PAGE,
    priority: 2,
    action: { type: "redirect", redirect: { regexSubstitution: BLOCKED + "?u=\\0" } },
    condition: { regexFilter: "^https?://.*", requestDomains: sites, resourceTypes: ["main_frame"] },
  }, {
    id: RULE_ALL,
    priority: 1,
    action: { type: "block" },
    condition: { requestDomains: domains, resourceTypes: ALL_TYPES },
  }] : [];
  const old = await dnr.getDynamicRules();
  try {
    await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: writeTheRules });
  } catch (e) {
    console.warn("blocker rules", e);
    if (!naughtyListRightNow) return;
    // old Chrome or a dodgy regex: plain blocking still works
    writeTheRules.splice(0, 1);
    writeTheRules[0].condition.resourceTypes = ALL_TYPES.filter((t) => t !== "webtransport");
    await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: writeTheRules }).catch((e2) => console.warn("blocker rules", e2));
  }
}

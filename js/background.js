/* Foyer — background service worker.
   - First install: open the welcome page on the website.
   - Toolbar icon: open a new tab (Foyer).
   - Site blocker, from chrome.storage.local
       { block: { on, mode: "focus" | "always", sites: [domain] }, focus: { phase, endsAt, paused } }.
     Blocking is active while it is on and (mode = always, or a focus session is running). Two layers:
       1. a declarativeNetRequest rule that redirects the blocked sites before they load;
       2. a tab watcher. Sites with their own service worker (YouTube, for one) serve navigations
          without touching the network, so the rule never sees them; in-page navigation (pushState)
          is invisible to it too. The watcher catches every address change in a tab and sends it
          to blocked.html, and sweeps open tabs when blocking starts.
     Both need only what the user granted when turning the blocker on: host access to the blocked
     sites and their aliases ("declarativeNetRequestWithHostAccess" acts only on hosts it may access).
     An alarm lifts blocking when the focus session ends, even with no Foyer tab open. */
// A module worker: a static import is not a Trusted Types sink, unlike importScripts(), which the
// page CSP (require-trusted-types-for 'script') blocks and which would stop this whole worker.
import "./blockmap.js";

const WELCOME = "https://foyer.kv404.dev/welcome/";
const RULE_PAGE = 1, RULE_ALL = 2;
const ALL_TYPES = ["main_frame", "sub_frame", "media", "image", "xmlhttprequest", "script", "stylesheet", "font", "object", "ping", "websocket", "webtransport", "other"];
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const BLOCKED = chrome.runtime.getURL("blocked.html");

let now = { active: false, sites: [], domains: [] };   // what is blocked right now (domains: sites + their aliases)

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: WELCOME });
  sync();
});
chrome.runtime.onStartup.addListener(sync);
chrome.action.onClicked.addListener(() => chrome.tabs.create({}));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.block || changes.focus)) sync();
});
chrome.permissions.onAdded.addListener(sync);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "focus-end") sync(); });

/* tab watcher: any address change in any tab */
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  await running;
  if (now.active && isBlocked(info.url)) send(tabId, info.url);
});

function isBlocked(url) {
  let h;
  try { const u = new URL(url); if (u.protocol !== "https:" && u.protocol !== "http:") return false; h = u.hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return false; }
  return now.domains.some((d) => h === d || h.endsWith("." + d));
}
function send(tabId, url) {
  chrome.tabs.update(tabId, { url: BLOCKED + "?u=" + encodeURIComponent(url) }).catch(() => {});
}
async function sweep() {
  // only tabs on sites we hold host access to report their URL, which is exactly the blocked ones
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const t of tabs) if (t.url && isBlocked(t.url)) send(t.id, t.url);
}

let running = Promise.resolve();
function sync() { running = running.then(apply, apply); return running; }
sync(); // every time the worker wakes: rebuild what is blocked before any tab event is handled

async function apply() {
  const { block, focus } = await chrome.storage.local.get(["block", "focus"]);
  const t = Date.now();
  const focusing = !!focus && focus.phase === "work" && !focus.paused && focus.endsAt > t;
  await chrome.alarms.clear("focus-end");
  if (focusing) chrome.alarms.create("focus-end", { when: focus.endsAt + 500 });

  const sites = (block && Array.isArray(block.sites) ? block.sites : [])
    .filter((d) => typeof d === "string" && DOMAIN.test(d)).slice(0, 100);
  const active = !!block && block.on === true && sites.length > 0 && (block.mode === "always" || focusing);
  const domains = self.NT_blockDomains(sites);
  now = { active, sites, domains };
  if (active) sweep();

  const dnr = chrome.declarativeNetRequest;
  if (!dnr) return;
  /* Two rules. PAGE: the user's own sites open Foyer's blocked page (needs the host access granted
     for them). ALL: those sites and every alias (embeds, short links, image and video servers) are
     refused outright, in any frame and for any request (on hosts the user granted). */
  const addRules = active ? [{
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
    await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules });
  } catch (e) {
    console.warn("blocker rules", e);
    if (!active) return;
    // older Chrome without webtransport, or a bad regex: plain blocking of everything still works
    addRules.splice(0, 1);
    addRules[0].condition.resourceTypes = ALL_TYPES.filter((t) => t !== "webtransport");
    await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules }).catch((e2) => console.warn("blocker rules", e2));
  }
}

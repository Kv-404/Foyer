/* Foyer website (foyer.kv404.dev): serves the page from web/dist and runs one small endpoint.
   Config: wrangler.toml at the repo root.

   GET /api/fetch?url=https://…  — fetches a news feed / market / suggestion URL for the page, because
   on the web the browser enforces CORS and most feeds send no CORS headers (the extension doesn't
   need this; it holds host permissions instead).
   Rules: GET only; same-origin callers only; https only; the host must be one the extension's
   manifest lists in host_permissions (no open proxy); redirects are followed only within that list;
   no cookies or client headers are passed on; 3 MB cap; responses are sandboxed so they can never
   run as a page on this origin. Hosts outside the list get 403 + "x-foyer-proxy: refused" and the
   page tries them directly. */
import manifest from "../manifest.json";

const ALLOW = new Set(
  (manifest.host_permissions || [])
    .filter((p) => p.startsWith("https://"))
    .map((p) => { try { return new URL(p.replace(/\*$/, "")).hostname; } catch { return ""; } })
    .filter(Boolean),
);
const MAX_BYTES = 3_000_000;
const MAX_HOPS = 3;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const TYPES = /^(application\/(?:rss\+xml|atom\+xml|rdf\+xml|xml|json|x-javascript|javascript)|text\/(?:xml|plain|html|javascript))\b/i;
/* edge-cache seconds: market prices briefly, feeds for 5 minutes, search suggestions never */
const ttlFor = (u) => (u.hostname === "query1.finance.yahoo.com" ? 20 : /suggest|\/ac\/|osjson|\/complete\//.test(u.hostname + u.pathname) ? 0 : 300);

const SAFE = {
  "content-security-policy": "default-src 'none'; sandbox",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
};
const reply = (status, body, extra = {}) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...SAFE, ...extra } });
const refused = (why) => reply(403, why, { "x-foyer-proxy": "refused" });
const allowed = (u) => u.protocol === "https:" && !u.username && !u.password && !u.port && ALLOW.has(u.hostname);

async function proxy(req, url) {
  if (req.method !== "GET") return reply(405, "GET only", { allow: "GET" });
  // only this site's own page may use it (not other sites, not a typed-in address)
  if (req.headers.get("sec-fetch-site") !== "same-origin") return reply(403, "same-origin only");
  let target;
  try { target = new URL(url.searchParams.get("url") || ""); } catch { return refused("bad url"); }
  if (!allowed(target)) return refused("host not allowed");

  const accept = (req.headers.get("accept") || "*/*").slice(0, 200);
  let res = null;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const ttl = ttlFor(target);
    try {
      res = await fetch(target.href, {
        headers: { accept, "user-agent": UA },
        redirect: "manual",
        cf: ttl ? { cacheTtl: ttl, cacheEverything: true } : undefined,
      });
    } catch { return reply(502, "upstream unreachable"); }
    if (res.status < 300 || res.status >= 400) break;
    const loc = res.headers.get("location");
    if (!loc || hop === MAX_HOPS) return reply(502, "too many redirects");
    let next;
    try { next = new URL(loc, target); } catch { return reply(502, "bad redirect"); }
    if (!allowed(next)) return reply(502, "redirect left the allowed hosts");
    target = next;
  }
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_BYTES) return reply(502, "response too large");
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) return reply(502, "response too large");
  const type = res.headers.get("content-type") || "";
  return new Response(buf, {
    status: res.status,
    headers: {
      "content-type": TYPES.test(type) ? type : "application/octet-stream",
      "cache-control": res.ok ? "private, max-age=60" : "no-store",
      ...SAFE,
    },
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api/fetch") return proxy(req, url);
    return env.ASSETS.fetch(req);
  },
};

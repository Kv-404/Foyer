/* Foyer — sites that belong together, for the focus blocker. Blocking youtube.com also blocks
   youtu.be, the no-cookie embed domain (DuckDuckGo's player, embeds on other sites), its images
   and its video servers, so the site can't be reached through another door.
   Loaded by background.js (importScripts) and by the page. */
self.NT_BLOCK_ALIASES = {
  "youtube.com": ["youtu.be", "youtube-nocookie.com", "googlevideo.com", "ytimg.com", "youtubei.googleapis.com"],
  "instagram.com": ["instagr.am", "cdninstagram.com"],
  "x.com": ["twitter.com", "twimg.com"],
  "twitter.com": ["x.com", "twimg.com"],
  "reddit.com": ["redd.it", "redditmedia.com", "redditstatic.com", "reddit.app.link"],
  "facebook.com": ["fb.com", "fb.watch", "fbcdn.net"],
  "tiktok.com": ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokv.com", "ttwstatic.com"],
  "netflix.com": ["nflxvideo.net", "nflximg.net", "nflxext.com", "nflxso.net"],
  "twitch.tv": ["ttvnw.net", "jtvnw.net"],
  "primevideo.com": ["aiv-cdn.net"],
  "hotstar.com": ["hotstar.net"],
  "linkedin.com": ["licdn.com", "lnkd.in"],
  "discord.com": ["discord.gg", "discordapp.com", "discordapp.net"],
  "snapchat.com": ["sc-cdn.net"],
};
/* every domain to block for a list of user-chosen domains */
self.NT_blockDomains = (sites) => {
  const out = new Set();
  for (const d of sites) {
    out.add(d);
    for (const a of self.NT_BLOCK_ALIASES[d] || []) out.add(a);
  }
  return [...out];
};

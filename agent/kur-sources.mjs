import { saveRecord } from "../database/store.mjs";

const MAX_FEED_BYTES = 1_000_000;
const MAX_ITEMS = 30;
const TIMEOUT_MS = 8000;

// Only HTTPS feeds on explicitly approved hosts are fetched.
const DEFAULT_FEEDS = [
  "https://nodejs.org/en/blog/atom.xml",
  "https://github.blog/changelog/feed/"
];
const feeds = (process.env.KUR_SOURCE_FEEDS
  ? process.env.KUR_SOURCE_FEEDS.split(",")
  : DEFAULT_FEEDS).map(value => value.trim()).filter(Boolean);

function validateFeed(value) {
  const url = new URL(value);
  const approvedHosts = new Set(["nodejs.org", "github.blog"]);
  if (url.protocol !== "https:" || !approvedHosts.has(url.hostname.toLowerCase())) {
    throw new Error("Feed rejected: only HTTPS feeds from approved official hosts are allowed.");
  }
  if (url.username || url.password) throw new Error("Feed URL must not contain credentials.");
  return url;
}

function decodeXml(value = "") {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = block.match(new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + escaped + "\\s*>", "i"));
  return match ? decodeXml(match[1]) : "";
}

export function parseFeed(xml, feedUrl) {
  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi) || [];
  return blocks.slice(0, MAX_ITEMS).map(block => {
    const title = tag(block, "title");
    const summary = tag(block, "description") || tag(block, "summary") || tag(block, "content");
    let link = tag(block, "link");
    if (!link) {
      const href = block.match(/<link\b[^>]*href=["']([^"']+)["']/i);
      link = href?.[1] || "";
    }
    const published = tag(block, "pubDate") || tag(block, "published") || tag(block, "updated");
    return { title: title.slice(0, 300), summary: summary.slice(0, 3000), link: link.slice(0, 1000), published, feed: feedUrl };
  }).filter(item => item.title && item.link && /^https:\/\//i.test(item.link));
}

async function fetchFeed(feed) {
  const url = validateFeed(feed);
  const response = await fetch(url, {
    headers: { "user-agent": "Kur-KnowledgeCollector/0.1", accept: "application/atom+xml, application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error"
  });
  if (!response.ok) throw new Error("Feed returned HTTP " + response.status);
  const type = response.headers.get("content-type") || "";
  if (type && !/xml|rss|atom|text\/plain/i.test(type)) throw new Error("Feed response is not XML/RSS/Atom.");
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_FEED_BYTES) throw new Error("Feed is too large.");
  const xml = await response.text();
  if (Buffer.byteLength(xml, "utf8") > MAX_FEED_BYTES) throw new Error("Feed is too large.");
  return parseFeed(xml, url.href);
}

export function sourceStatus() {
  return { enabled: feeds.length > 0, feeds: feeds.map(feed => {
    try { return { url: validateFeed(feed).href, allowed: true }; }
    catch (error) { return { url: feed, allowed: false, error: error.message }; }
  }), max_items_per_feed: MAX_ITEMS };
}

export async function syncSources() {
  const results = [];
  for (const feed of feeds) {
    try {
      const items = await fetchFeed(feed);
      let saved = 0;
      // Load the current URL index once per feed instead of rescanning the full database for every item.
      const { readFile } = await import("node:fs/promises");
      const path = await import("node:path");
      const dbPath = path.resolve(process.env.KUR_DATA_DIR || "./data", "kur-records.jsonl");
      let rows = "";
      try { rows = await readFile(dbPath, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
      const knownUrls = new Set();
      for (const line of rows.split("\n")) {
        if (!line) continue;
        try {
          const record = JSON.parse(line);
          if (record.source_url) knownUrls.add(record.source_url);
        } catch {}
      }
      for (const item of items) {
        // Repeated syncs are idempotent by exact source URL.
        if (knownUrls.has(item.link)) continue;
        await saveRecord({
          type: "external_knowledge",
          source: "kur-rss-sync",
          source_url: item.link,
          feed_url: item.feed,
          title: item.title,
          summary: item.summary,
          published: item.published,
          status: "unverified",
          trust_note: "Collected from a configured official feed; content has not been independently verified."
        });
        knownUrls.add(item.link);
        saved++;
      }
      results.push({ feed, fetched: items.length, saved, status: "ok" });
    } catch (error) {
      results.push({ feed, status: "error", error: String(error.message || error).slice(0, 300) });
    }
  }
  return { synced_at: new Date().toISOString(), results };
}

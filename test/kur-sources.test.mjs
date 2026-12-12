import test from "node:test";
import assert from "node:assert/strict";
import { parseFeed, sourceStatus } from "../agent/kur-sources.mjs";

test("parses RSS entries and keeps content bounded", () => {
  const xml = `<?xml version="1.0"?><rss><channel>
    <item><title>Example &amp; update</title><link>https://github.blog/example</link><description><![CDATA[<p>Useful <b>summary</b></p>]]></description><pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate></item>
    <item><title>Ignore item without secure link</title><link>http://example.com/no</link></item>
  </channel></rss>`;
  const items = parseFeed(xml, "https://github.blog/changelog/feed/");
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Example & update");
  assert.match(items[0].summary, /Useful summary/);
  assert.equal(items[0].link, "https://github.blog/example");
});

test("default sources are HTTPS and restricted to the approved official hosts", () => {
  const status = sourceStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.feeds.length, 2);
  assert.ok(status.feeds.every(feed => feed.allowed && feed.url.startsWith("https://")));
});

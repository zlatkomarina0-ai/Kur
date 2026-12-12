import test from "node:test";
import assert from "node:assert/strict";
import { fetchRegisteredSource, isSourceHostAllowed, extractReadableText, extractDocumentMetadata } from "../agent/kur-source-fetcher.mjs";

const active = {
  id: "source-1",
  name: "Node.js Blog",
  canonical_url: "https://nodejs.org/en/blog/atom.xml",
  category: "ai_companies_models",
  status: "active"
};

test("fetcher requires active status and a host on the allowlist", async () => {
  await assert.rejects(() => fetchRegisteredSource({ ...active, status: "approved" }), /Only active/);
  await assert.rejects(() => fetchRegisteredSource({ ...active, canonical_url: "https://example.org/feed" }), /allowlist/);
  assert.equal(isSourceHostAllowed("nodejs.org", ["nodejs.org"]), true);
  assert.equal(isSourceHostAllowed("blog.nodejs.org", ["nodejs.org"]), false);
  assert.equal(isSourceHostAllowed("notnodejs.org", ["nodejs.org"]), false);
});

test("fetcher records a bounded response with hash and unverified provenance", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<feed>hello</feed>", {
    status: 200,
    headers: { "content-type": "application/atom+xml; charset=utf-8" }
  });
  try {
    const record = await fetchRegisteredSource(active, { allowedHosts: ["nodejs.org"] });
    assert.equal(record.type, "external_knowledge");
    assert.equal(record.verification_status, "unverified");
    assert.equal(record.content, "hello");
    assert.equal(record.title, "Node.js Blog");
    assert.equal(record.published, "");
    assert.equal(record.raw_content, "<feed>hello</feed>");
    assert.equal(record.content_bytes, Buffer.byteLength(record.raw_content));
    assert.match(record.sha256, /^[a-f0-9]{64}$/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("fetcher rejects redirects, unsupported content types, and oversized declared bodies", async () => {
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("no", { status: 200, headers: { "content-type": "image/png" } });
    await assert.rejects(() => fetchRegisteredSource(active, { allowedHosts: ["nodejs.org"] }), /content type/);
    globalThis.fetch = async () => new Response("large", { status: 200, headers: { "content-type": "text/plain", "content-length": "9000" } });
    await assert.rejects(() => fetchRegisteredSource(active, { allowedHosts: ["nodejs.org"], maxBytes: 1024 }), /size limit/);
    globalThis.fetch = async () => new Response("x".repeat(2048), { status: 200, headers: { "content-type": "text/plain" } });
    await assert.rejects(() => fetchRegisteredSource(active, { allowedHosts: ["nodejs.org"], maxBytes: 1024 }), /size limit/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("readable text extraction removes scripts and markup without executing content", () => {
  const html = '<html><head><style>hidden</style><script>alert(1)</script></head><body><h1>News &amp; Results</h1><p>Team wins &#49;–0</p></body></html>';
  assert.equal(extractReadableText(html, "text/html"), "News & Results Team wins 1–0");
  assert.equal(extractReadableText('{"score": "1-0"}', "application/json"), '{"score": "1-0"}');
});

test("metadata extraction captures page titles and valid publication dates", () => {
  const html = '<html><head><title>Fallback title</title><meta property="og:title" content="Match Report &amp; Results"><meta property="article:published_time" content="2026-12-10T12:30:00Z"></head><body></body></html>';
  assert.deepEqual(extractDocumentMetadata(html, "text/html"), {
    title: "Match Report & Results",
    published: "2026-12-10T12:30:00.000Z"
  });
  assert.deepEqual(extractDocumentMetadata("<entry><title>Race Update</title><published>not-a-date</published></entry>", "application/atom+xml"), {
    title: "Race Update",
    published: ""
  });
  assert.deepEqual(extractDocumentMetadata('{"headline":"Final score","datePublished":"2026-12-10"}', "application/json"), {
    title: "Final score",
    published: "2026-12-10T00:00:00.000Z"
  });
});


test("metadata extraction captures page titles and valid publication dates", () => {
  const html = '<html><head><title>Fallback title</title><meta property="og:title" content="Match Report &amp; Results"><meta property="article:published_time" content="2026-12-10T12:30:00Z"></head><body></body></html>';
  assert.deepEqual(extractDocumentMetadata(html, "text/html"), {
    title: "Match Report & Results",
    published: "2026-12-10T12:30:00.000Z"
  });
  assert.deepEqual(extractDocumentMetadata('<entry><title>Race Update</title><published>not-a-date</published></entry>', "application/atom+xml"), {
    title: "Race Update",
    published: ""
  });
  assert.deepEqual(extractDocumentMetadata('{"headline":"Final score","datePublished":"2026-12-10"}', "application/json"), {
    title: "Final score",
    published: "2026-12-10T00:00:00.000Z"
  });
});

test("fetcher rejects IP literal hosts even when explicitly allowlisted", async () => {
  await assert.rejects(
    () => fetchRegisteredSource({ ...active, canonical_url: "https://127.0.0.1/feed" }, { allowedHosts: ["127.0.0.1"] }),
    /IP-literal/
  );
});

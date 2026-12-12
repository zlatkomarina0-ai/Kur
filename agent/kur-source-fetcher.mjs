import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

const DEFAULT_HOSTS = ["nodejs.org", "github.blog"];
const ALLOWED_TYPES = /^(text\/(plain|html|xml|rss|atom)|application\/(rss\+xml|atom\+xml|xml|json|ld\+json))(;|$)/i;

function hostAllowed(host, allowlist) {
  const normalized = String(host || "").toLowerCase().replace(/\.$/, "");
  return allowlist.some(value => normalized === String(value).trim().toLowerCase().replace(/\.$/, ""));
}

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const octets = address.split(".").map(Number);
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 0 && c === 0) return false;
    if (a === 192 && b === 0 && c === 2) return false;
    if (a === 192 && b === 88 && c === 99) return false;
    if (a === 192 && b === 168) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    // Only accept global-unicast 2000::/3; reject mapped, loopback, link-local,
    // unique-local, multicast, and other special-use IPv6 ranges.
    if (!/^2[0-9a-f]{3}:/.test(normalized) && !/^3[0-9a-f]{3}:/.test(normalized)) return false;
    if (normalized.startsWith("2001:db8:")) return false;
    return true;
  }
  return false;
}

async function assertPublicDnsResolution(hostname, lookup = dnsLookup) {
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!Array.isArray(addresses) || addresses.length === 0 ||
      addresses.some(item => !item || !isPublicAddress(item.address))) {
    throw new Error("Source hostname resolves to a non-public or invalid IP address");
  }
}

export function extractReadableText(body, contentType = "") {
  const type = String(contentType).toLowerCase();
  const input = String(body);
  if (type.includes("json")) return input.slice(0, 1_000_000);
  return input
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/(p|div|article|section|li|h[1-6]|br|tr|td|th|item|entry|title|summary|description)\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))))
    .replace(/\s+/g, " ").trim().slice(0, 1_000_000);
}

export function extractDocumentMetadata(body, contentType = "") {
  const input = String(body);
  const type = String(contentType).toLowerCase();
  let rawTitle = "";
  let rawDate = "";
  if (type.includes("json")) {
    try {
      const data = JSON.parse(input);
      const items = Array.isArray(data) ? data : [data, data?.article, data?.item];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        rawTitle ||= item.headline || item.name || item.title || "";
        rawDate ||= item.datePublished || item.dateCreated || item.published || item.pubDate || item.date || item.dateModified || "";
      }
    } catch {}
  } else {
    const metaTags = input.match(/<meta\b[^>]*>/gi) || [];
    const metaValue = names => {
      for (const name of names) {
        const tag = metaTags.find(candidate => {
          const key = candidate.match(/\b(?:name|property|itemprop)\s*=\s*(['"])(.*?)\1/i);
          return key && key[2].toLowerCase() === name.toLowerCase();
        });
        const match = tag?.match(/\bcontent\s*=\s*(['"])([\s\S]*?)\1/i);
        if (match) return match[2];
      }
      return "";
    };
    rawTitle = metaValue(["og:title", "twitter:title", "headline"]) ||
      input.match(/<(?:title|h1)\b[^>]*>([\s\S]*?)<\/(?:title|h1)\s*>/i)?.[1] || "";
    rawDate = metaValue(["article:published_time", "datePublished", "pubdate", "date", "dc.date.issued"]) ||
      input.match(/<(?:published|pubDate|updated|date|lastBuildDate)\b[^>]*>([\s\S]*?)<\/(?:published|pubDate|updated|date|lastBuildDate)\s*>/i)?.[1] || "";
  }
  const title = extractReadableText(rawTitle, "text/html").slice(0, 300);
  const cleanDate = extractReadableText(rawDate, "text/html").trim();
  const parsed = cleanDate ? Date.parse(cleanDate) : NaN;
  return { title, published: Number.isFinite(parsed) ? new Date(parsed).toISOString() : "" };
}

export async function fetchRegisteredSource(entry, options = {}) {
  if (!entry || entry.status !== "active") throw new Error("Only active sources may be fetched");
  const url = new URL(entry.canonical_url);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Only credential-free HTTPS URLs are allowed");
  if (net.isIP(url.hostname)) throw new Error("IP-literal source hosts are not allowed");
  const configured = options.allowedHosts || (process.env.KUR_FETCH_ALLOWED_HOSTS || DEFAULT_HOSTS.join(",")).split(",");
  const allowlist = configured.map(host => String(host).trim().toLowerCase().replace(/\.$/, "")).filter(Boolean);
  if (!hostAllowed(url.hostname, allowlist)) throw new Error("Source host is not on Kur's fetch allowlist");
  await assertPublicDnsResolution(url.hostname, options.lookup || dnsLookup);
  const timeoutMs = Math.min(15000, Math.max(1000, options.timeoutMs || 8000));
  const maxBytes = Math.min(1024 * 1024, Math.max(1024, options.maxBytes || 1024 * 1024));
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "User-Agent": "KurSourceFetcher/1.0 (+user-approved-source-registry)", "Accept": "text/html, text/plain, application/json, application/xml, application/rss+xml, application/atom+xml" }
  });
  if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
  const type = response.headers.get("content-type") || "";
  if (!ALLOWED_TYPES.test(type)) throw new Error("Unsupported source content type");
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("Source response exceeds the size limit");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Source returned an empty response stream");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Source response exceeds the size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks.map(chunk => Buffer.from(chunk)));
  const body = bytes.toString("utf8");
  const metadata = extractDocumentMetadata(body, type);
  return {
    type: "external_knowledge",
    source: "kur-source-registry",
    source_id: entry.id,
    source_name: entry.name,
    source_url: url.toString(),
    title: metadata.title || entry.name,
    published: metadata.published,
    category: entry.category,
    retrieved_at: new Date().toISOString(),
    content_type: type.split(";")[0].trim().toLowerCase(),
    content_bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    verification_status: "unverified",
    content: extractReadableText(body, type),
    raw_content: body
  };
}

export { hostAllowed as isSourceHostAllowed };

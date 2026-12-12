import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { saveRecord } from "../database/store.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCES_FILE = path.join(__dirname, "sources.json");
const MAX_PAGES = Math.max(1, Math.min(8, Number(process.env.KUR_BROWSER_MAX_PAGES || 4)));
const TIMEOUT_MS = 12000;
const MAX_HTML_BYTES = 1_000_000;
const USER_AGENT = "KurResearch/0.1 (+public-web research; respects site access controls)";

function normalizeText(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function titleFrom(html) {
  return html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]
    ? normalizeText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)[1]).slice(0, 240)
    : "Untitled page";
}

function scoreSource(source, query) {
  const haystack = (source.name + " " + source.url + " " + (source.keywords || []).join(" ")).toLowerCase();
  const terms = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 2);
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

function validatePublicUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Only HTTPS sources are allowed");
  if (url.username || url.password) throw new Error("Credentials in URLs are not allowed");
  if (["localhost", "127.0.0.1", "::1"].includes(url.hostname.toLowerCase())) throw new Error("Local addresses are not allowed");
  return url;
}

async function fetchPage(source) {
  const url = validatePublicUrl(source.url);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": USER_AGENT, "accept": "text/html,application/xhtml+xml" },
      signal: controller.signal
    });
    const finalUrl = validatePublicUrl(response.url);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const type = response.headers.get("content-type") || "";
    if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) {
      throw new Error("Source did not return HTML");
    }
    const html = await response.text();
    if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) throw new Error("Page exceeded size limit");
    const text = normalizeText(html).slice(0, 6000);
    return {
      source_id: source.id,
      source_name: source.name,
      requested_url: url.href,
      final_url: finalUrl.href,
      title: titleFrom(html),
      excerpt: text,
      status: "success",
      fetched_at: new Date().toISOString()
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const query = process.argv.slice(2).join(" ").trim();
  if (!query) {
    console.log('Usage: npm run browser -- "question or topic"');
    process.exitCode = 2;
    return;
  }

  const config = JSON.parse(await readFile(SOURCES_FILE, "utf8"));
  const sources = Array.isArray(config.sources) ? config.sources : [];
  const selected = sources
    .map(source => ({ source, score: scoreSource(source, query) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_PAGES)
    .map(item => item.source);

  const results = [];
  for (const source of selected) {
    try {
      const result = await fetchPage(source);
      results.push(result);
      console.log("\n[" + result.source_name + "] " + result.title);
      console.log(result.final_url);
      console.log(result.excerpt.slice(0, 1200) || "(No readable text found)");
      await saveRecord({
        type: "web_research",
        source: "kur-browser",
        query,
        ...result
      });
    } catch (error) {
      const failure = {
        source_id: source.id,
        source_name: source.name,
        requested_url: source.url,
        status: "error",
        error: String(error.message || error),
        fetched_at: new Date().toISOString()
      };
      results.push(failure);
      console.error("\n[" + source.name + "] " + failure.error);
      try {
        await saveRecord({ type: "web_research", source: "kur-browser", query, ...failure });
      } catch (saveError) {
        console.error("Could not save result:", saveError.message);
      }
    }
  }

  console.log("\nKur Browser finished: " + results.filter(r => r.status === "success").length + "/" + results.length + " pages fetched.");
}

main().catch(error => {
  console.error("Kur Browser failed:", error.message);
  process.exitCode = 1;
});

import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { saveRecord, getDatabaseStatus } from "./database/store.mjs";
import { runLocalAgent, localModelStatus } from "./agent/kur-core.mjs";
import { KurTokenizer } from "./agent/kur-tokenizer.mjs";
import { sourceStatus, syncSources } from "./agent/kur-sources.mjs";
import { KurSourceRegistry } from "./agent/kur-source-registry.mjs";
import { fetchRegisteredSource } from "./agent/kur-source-fetcher.mjs";
import { KurAutoUpgradeWorker } from "./agent/kur-auto-upgrade.mjs";
import { googleConnectionStatus, createGoogleAuthUrl, completeGoogleOAuth, syncGoogleSources, disconnectGoogle } from "./agent/kur-google-connector.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.KUR_HOST || "127.0.0.1";
const API_KEY = process.env.OPENAI_API_KEY || "";
const BASE_URL = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const MODEL = process.env.OPENAI_MODEL || "";
const MAX_BODY = 64 * 1024;
const dictionary = new KurTokenizer(process.env.KUR_DICTIONARY_PATH || "./data/kur-dictionary.json");
const sourceRegistry = new KurSourceRegistry();
const autoUpgrade = new KurAutoUpgradeWorker();
let registryReady;
function getSourceRegistry() {
  if (!registryReady) registryReady = sourceRegistry.load();
  return registryReady;
}
let dictionaryReady;
function getDictionary() {
  if (!dictionaryReady) dictionaryReady = dictionary.load();
  return dictionaryReady;
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > MAX_BODY) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(data || "{}")); } catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "GET" && url.pathname === "/api/sources/catalog") {
    try {
      const catalogPath = path.join(__dirname, "config", "kur-source-catalog.json");
      const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
      return json(res, 200, catalog);
    } catch (error) {
      console.error("Source catalog read failed:", error.message);
      return json(res, 500, { error: "Could not read source catalog" });
    }
  }
  if (url.pathname === "/api/sources/registry" && req.method === "GET") {
    try {
      await getSourceRegistry();
      const limitValue = Number(url.searchParams.get("limit") || 50);
      const offsetValue = Number(url.searchParams.get("offset") || 0);
      const limit = Number.isFinite(limitValue) ? Math.trunc(limitValue) : 50;
      const offset = Number.isFinite(offsetValue) ? Math.trunc(offsetValue) : 0;
      const status = url.searchParams.get("status") || undefined;
      const category = url.searchParams.get("category") || undefined;
      if (status && !["discovered", "pending_review", "approved", "active", "paused", "rejected", "failed"].includes(status)) {
        return json(res, 400, { error: "Unsupported source status" });
      }
      return json(res, 200, { ...sourceRegistry.list({ limit, offset, status, category }), stats: sourceRegistry.stats() });
    } catch (error) {
      console.error("Source registry read failed:", error.message);
      return json(res, 500, { error: "Could not read source registry" });
    }
  }
  if (url.pathname === "/api/sources/registry" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (error) { return json(res, 400, { error: error.message }); }
    try {
      await getSourceRegistry();
      const result = await sourceRegistry.add(body);
      return json(res, result.created ? 201 : 200, result);
    } catch (error) {
      return json(res, 400, { error: error.message || "Could not add source" });
    }
  }
  const sourceFetchMatch = url.pathname.match(/^\/api\/sources\/registry\/([^/]+)\/fetch$/);
  if (sourceFetchMatch && req.method === "POST") {
    try {
      await getSourceRegistry();
      const entry = sourceRegistry.getById(decodeURIComponent(sourceFetchMatch[1]));
      if (!entry) return json(res, 404, { error: "Source not found" });
      const record = await fetchRegisteredSource(entry);
      const saved = await saveRecord(record);
      return json(res, 200, {
        fetched: true,
        saved: saved.saved,
        duplicate: Boolean(saved.duplicate),
        record_id: saved.id,
        source_id: entry.id,
        source_url: record.source_url,
        retrieved_at: record.retrieved_at,
        content_bytes: record.content_bytes,
        sha256: record.sha256,
        verification_status: record.verification_status
      });
    } catch (error) {
      const message = error.code === "KUR_STORAGE_LIMIT" ? error.message : (process.env.KUR_DEBUG === "1" ? error.message : "Source fetch failed; check that it is active, allowlisted, and publicly reachable.");
      const status = error.code === "KUR_STORAGE_LIMIT" ? 507 : 400;
      return json(res, status, { error: message });
    }
  }
  const sourceStatusMatch = url.pathname.match(/^\/api\/sources\/registry\/([^/]+)$/);
  if (sourceStatusMatch && req.method === "PATCH") {
    let body;
    try { body = await readBody(req); } catch (error) { return json(res, 400, { error: error.message }); }
    if (!body || typeof body.status !== "string") return json(res, 400, { error: "status is required" });
    try {
      await getSourceRegistry();
      const entry = await sourceRegistry.setStatus(decodeURIComponent(sourceStatusMatch[1]), body.status);
      if (!entry) return json(res, 404, { error: "Source not found" });
      return json(res, 200, { updated: true, entry, stats: sourceRegistry.stats() });
    } catch (error) {
      return json(res, 400, { error: error.message || "Could not update source status" });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/sources/status") {
    return json(res, 200, { ...sourceStatus(), automatic_sync: process.env.KUR_SOURCE_SYNC !== "0", interval_hours: 6 });
  }
  if (req.method === "POST" && url.pathname === "/api/sources/sync") {
    try { return json(res, 200, await syncSources()); }
    catch (error) { return json(res, 500, { error: "Source sync failed", detail: process.env.KUR_DEBUG === "1" ? error.message : undefined }); }
  }
  if (req.method === "GET" && url.pathname === "/api/dictionary/status") {
    try {
      await getDictionary();
      return json(res, 200, dictionary.stats());
    } catch (error) {
      return json(res, 500, { error: "Could not read dictionary status" });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/dictionary/search") {
    try {
      await getDictionary();
      const prefix = url.searchParams.get("q") || "";
      const limit = Number(url.searchParams.get("limit") || 20);
      return json(res, 200, { query: prefix, results: dictionary.searchPrefix(prefix, limit) });
    } catch (error) {
      return json(res, 500, { error: "Dictionary search failed" });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/dictionary/learn") {
    let body;
    try { body = await readBody(req); } catch (error) { return json(res, 400, { error: error.message }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "A JSON object is required" });
    if (typeof body.word !== "string" || !body.word.trim()) return json(res, 400, { error: "word is required" });
    if (body.word.length > 500) return json(res, 413, { error: "word is too long" });
    try {
      await getDictionary();
      const entry = await dictionary.learn(body.word, {
        language: typeof body.language === "string" ? body.language.slice(0, 30) : "und",
        note: typeof body.note === "string" ? body.note.slice(0, 500) : ""
      });
      return json(res, 201, { saved: true, entry, stats: dictionary.stats() });
    } catch (error) {
      return json(res, 400, { error: error.message || "Could not learn word" });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/google/status") {
    return json(res, 200, await googleConnectionStatus());
  }
  if (req.method === "GET" && url.pathname === "/api/google/connect") {
    try { return json(res, 200, { auth_url: createGoogleAuthUrl(), scopes: ["gmail.readonly", "drive.readonly"], permissions: "read-only" }); }
    catch (error) { return json(res, 503, { error: error.message, code: error.code || "KUR_GOOGLE_CONNECT_ERROR" }); }
  }
  if (req.method === "GET" && url.pathname === "/api/google/callback") {
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    if (url.searchParams.has("error")) return json(res, 400, { error: "Google authorization was cancelled or denied." });
    if (!code || !state) return json(res, 400, { error: "Google OAuth callback is missing code or state." });
    try {
      await completeGoogleOAuth({ code, state });
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end("<!doctype html><meta charset=\"utf-8\"><title>Kur Google connection</title><h1>Google connected</h1><p>Read-only Gmail and Drive access is connected. You can close this tab and return to Kur.</p>");
    } catch (error) {
      return json(res, 400, { error: process.env.KUR_DEBUG === "1" ? error.message : "Google authorization could not be completed. Check OAuth configuration and try again." });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/google/sync") {
    try {
      const status = await googleConnectionStatus();
      if (!status.connected) return json(res, 409, { error: "Google is not connected. Use GET /api/google/connect first." });
      const body = await readBody(req).catch(() => ({}));
      const result = await syncGoogleSources({
        maxEmails: body.max_emails,
        maxDriveFiles: body.max_drive_files,
        query: typeof body.gmail_query === "string" ? body.gmail_query : "newer_than:7d"
      });
      return json(res, 200, result);
    } catch (error) {
      return json(res, 502, { error: process.env.KUR_DEBUG === "1" ? error.message : "Google sync failed. Check connection, API enablement, and Google permissions." });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/google/disconnect") {
    try { return json(res, 200, await disconnectGoogle()); }
    catch { return json(res, 500, { error: "Could not disconnect Google tokens." }); }
  }
  if (req.method === "GET" && url.pathname === "/api/auto-upgrade/status") {
    return json(res, 200, autoUpgrade.status());
  }
  if (req.method === "POST" && url.pathname === "/api/auto-upgrade/run") {
    const result = await autoUpgrade.runOnce();
    return json(res, result.error ? 503 : 200, result);
  }
  if (req.method === "POST" && url.pathname === "/api/auto-upgrade/start") {
    return json(res, 200, autoUpgrade.start());
  }
  if (req.method === "POST" && url.pathname === "/api/auto-upgrade/stop") {
    return json(res, 200, autoUpgrade.stop());
  }
  if (req.method === "GET" && url.pathname === "/api/database/status") {
    try { return json(res, 200, await getDatabaseStatus()); }
    catch { return json(res, 500, { error: "Could not read database status" }); }
  }
  if (req.method === "POST" && url.pathname === "/api/records") {
    let body;
    try { body = await readBody(req); } catch (error) { return json(res, 400, { error: error.message }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "A JSON record object is required" });
    try {
      const result = await saveRecord({
        type: "workflow",
        source: "kur-api",
        record: body
      });
      return json(res, 201, result);
    } catch (error) {
      if (error.code === "KUR_STORAGE_LIMIT") return json(res, 507, { error: error.message });
      console.error("Database write failed:", error.message);
      return json(res, 500, { error: "Could not save record" });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/health") {
    const local = await localModelStatus();
    const providerMode = process.env.KUR_MODE === "provider";
    return json(res, 200, {
      ok: true,
      mode: providerMode ? "provider" : "local",
      local,
      configured: providerMode ? Boolean(API_KEY && MODEL) : local.configured,
      model: providerMode ? (MODEL || "Provider not configured") : (process.env.KUR_LOCAL_MODEL || "muse-glimmer-30b")
    });
  }
  if (req.method === "POST" && url.pathname === "/api/chat") {
    let body;
    try { body = await readBody(req); } catch (error) { return json(res, 400, { error: error.message }); }
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) return json(res, 400, { error: "message is required" });
    if (message.length > 12000) return json(res, 413, { error: "message is too long" });
    if (process.env.KUR_MODE !== "provider") {
      try {
        const result = await runLocalAgent(message);
        return json(res, 200, result);
      } catch (error) {
        console.error("Local Kur agent failed:", error.message);
        return json(res, 503, {
          error: "Local model is not ready. Install a compatible llama.cpp build, start its local server on http://127.0.0.1:8080, and confirm the Glimmer model is loaded.",
          mode: "local",
          detail: process.env.KUR_DEBUG === "1" ? error.message : undefined
        });
      }
    }
    if (!API_KEY || !MODEL) return json(res, 503, { error: "Provider mode is enabled but OPENAI_API_KEY or OPENAI_MODEL is missing." });
    try {
      const upstream = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          messages: [{ role: "user", content: message }],
          temperature: 0.7
        }),
        signal: AbortSignal.timeout(60000)
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        console.error("Provider request failed:", upstream.status, data?.error?.message || "No error detail");
        return json(res, 502, { error: "Provider request failed", status: upstream.status });
      }
      const reply = data?.choices?.[0]?.message?.content;
      if (typeof reply !== "string") return json(res, 502, { error: "Provider returned an unexpected response format" });
      try {
        await saveRecord({
          type: "chat_exchange",
          source: "provider-api",
          model: MODEL,
          user_message: message,
          assistant_reply: reply
        });
      } catch (error) {
        if (error.code === "KUR_STORAGE_LIMIT") {
          return json(res, 507, { error: "Reply received, but the local database is full; the exchange was not saved." });
        }
        console.error("Automatic database save failed:", error.message);
        return json(res, 500, { error: "Reply received, but automatic database save failed." });
      }
      return json(res, 200, { reply, model: MODEL, saved: true });
    } catch (error) {
      console.error("Provider connection error:", error.message);
      return json(res, 502, { error: "Could not reach the configured provider" });
    }
  }
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    try {
      const html = await readFile(path.join(__dirname, "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(html);
    } catch { return json(res, 500, { error: "Dashboard file not found" }); }
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});
if (process.env.KUR_AUTO_UPGRADE === "1") {
  autoUpgrade.start({ runImmediately: true });
}
if (process.env.KUR_SOURCE_SYNC !== "0") {
  const sync = () => syncSources().then(result => console.log("Kur source sync:", JSON.stringify(result.results))).catch(error => console.error("Kur source sync failed:", error.message));
  setTimeout(sync, 5000).unref();
  setInterval(sync, 6 * 60 * 60 * 1000).unref();
}

server.listen(PORT, HOST, () => {
  console.log(`Kur Hub running at http://${HOST}:${PORT}`);
  console.log(process.env.KUR_MODE === "provider" ? (API_KEY && MODEL ? `Provider configured: ${MODEL}` : "Provider mode enabled but not configured") : "Local-first mode: expects a model server on http://127.0.0.1:8080");
});
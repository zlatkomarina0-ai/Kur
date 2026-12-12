import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const STATUSES = new Set(["discovered", "pending_review", "approved", "active", "paused", "rejected", "failed"]);
const ALLOWED_TRANSITIONS = {
  discovered: new Set(["pending_review", "rejected"]),
  pending_review: new Set(["approved", "rejected"]),
  approved: new Set(["active", "paused", "rejected"]),
  active: new Set(["paused", "failed"]),
  paused: new Set(["active", "rejected"]),
  rejected: new Set([]),
  failed: new Set(["pending_review", "paused"])
};

function normalizeUrl(value) {
  if (typeof value !== "string" || value.length > 2048) throw new Error("canonical_url must be a URL no longer than 2048 characters");
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error("canonical_url must be a valid HTTPS URL"); }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Only HTTPS URLs without embedded credentials are allowed");
  }
  if (parsed.hostname === "localhost" || parsed.hostname.endsWith(".localhost") ||
      parsed.hostname === "metadata.google.internal" ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(parsed.hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname) || parsed.hostname === "[::1]") {
    throw new Error("Private or local network targets are not allowed");
  }
  parsed.hash = "";
  parsed.hostname = parsed.hostname.toLowerCase();
  if ((parsed.pathname === "/" || parsed.pathname === "") && !parsed.search) return parsed.origin;
  return parsed.toString();
}

export class KurSourceRegistry {
  constructor(filePath = process.env.KUR_SOURCE_REGISTRY_PATH || "./data/kur-source-registry.json") {
    this.filePath = path.resolve(filePath);
    this.ready = null;
    this.entries = [];
    this.writeQueue = Promise.resolve();
  }

  enqueueMutation(operation) {
    const pending = this.writeQueue.then(operation);
    this.writeQueue = pending.catch(() => {});
    return pending;
  }

  async load() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      try {
        const parsed = JSON.parse(await readFile(this.filePath, "utf8"));
        if (!Array.isArray(parsed.entries)) throw new Error("Invalid registry format");
        this.entries = parsed.entries;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        this.entries = [];
        await this.persist();
      }
      return this;
    })();
    return this.ready;
  }

  async persist() {
    const tempPath = `${this.filePath}.tmp`;
    await writeFile(tempPath, JSON.stringify({ version: 1, entries: this.entries }, null, 2) + "\n", { mode: 0o600 });
    await rename(tempPath, this.filePath);
  }

  list({ limit = 50, offset = 0, category, status } = {}) {
    const safeLimit = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : 50));
    const safeOffset = Math.max(0, Number.isInteger(offset) ? offset : 0);
    let filtered = this.entries;
    if (category) filtered = filtered.filter(entry => entry.category === category);
    if (status) filtered = filtered.filter(entry => entry.status === status);
    filtered = [...filtered].sort((a, b) => b.discovered_at.localeCompare(a.discovered_at));
    return {
      total: filtered.length,
      limit: safeLimit,
      offset: safeOffset,
      entries: filtered.slice(safeOffset, safeOffset + safeLimit)
    };
  }

  add(input) {
    return this.enqueueMutation(() => this.addUnlocked(input));
  }

  async addUnlocked(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("A JSON object is required");
    const name = typeof input.name === "string" ? input.name.trim().slice(0, 200) : "";
    if (!name) throw new Error("name is required");
    const canonicalUrl = normalizeUrl(input.canonical_url);
    const category = typeof input.category === "string" ? input.category.trim().slice(0, 100) : "";
    if (!category) throw new Error("category is required");
    const existing = this.entries.find(entry => entry.canonical_url === canonicalUrl);
    if (existing) return { created: false, duplicate: true, entry: existing };
    const now = new Date().toISOString();
    const entry = {
      id: randomUUID(),
      name,
      canonical_url: canonicalUrl,
      category,
      access_type: typeof input.access_type === "string" ? input.access_type.slice(0, 80) : "public_web",
      status: "pending_review",
      discovered_at: now,
      updated_at: now,
      description: typeof input.description === "string" ? input.description.slice(0, 1000) : "",
      auth_required: Boolean(input.auth_required),
      notes: typeof input.notes === "string" ? input.notes.slice(0, 1000) : ""
    };
    this.entries.push(entry);
    await this.persist();
    return { created: true, duplicate: false, entry };
  }

  getById(id) {
    return this.entries.find(entry => entry.id === id) || null;
  }

  setStatus(id, nextStatus) {
    return this.enqueueMutation(() => this.setStatusUnlocked(id, nextStatus));
  }

  async setStatusUnlocked(id, nextStatus) {
    if (!STATUSES.has(nextStatus)) throw new Error("Unsupported source status");
    const entry = this.entries.find(item => item.id === id);
    if (!entry) return null;
    if (entry.status !== nextStatus && !ALLOWED_TRANSITIONS[entry.status]?.has(nextStatus)) {
      throw new Error(`Status transition not allowed: ${entry.status} -> ${nextStatus}`);
    }
    entry.status = nextStatus;
    entry.updated_at = new Date().toISOString();
    await this.persist();
    return entry;
  }

  stats() {
    const byStatus = Object.fromEntries([...STATUSES].map(status => [status, 0]));
    for (const entry of this.entries) if (byStatus[entry.status] !== undefined) byStatus[entry.status]++;
    return { total: this.entries.length, target: 100000, by_status: byStatus };
  }
}

export { normalizeUrl as normalizeSourceUrl };

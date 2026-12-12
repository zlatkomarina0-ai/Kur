import { appendFile, mkdir, open, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";

const DATA_DIR = path.resolve(process.env.KUR_DATA_DIR || "./data");
const DB_FILE = path.join(DATA_DIR, "kur-records.jsonl");
const MAX_GB = Math.max(1, Number(process.env.KUR_STORAGE_LIMIT_GB || 100));
const MAX_BYTES = MAX_GB * 1024 ** 3;

await mkdir(DATA_DIR, { recursive: true });

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const clean = {};
    for (const [key, item] of Object.entries(value)) {
      clean[key] = /api[-_]?key|authorization|password|secret|access[-_]?token|refresh[-_]?token/i.test(key)
        ? "[REDACTED]"
        : redact(item);
    }
    return clean;
  }
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
      .replace(/\b(?:sk|gh[pousr])-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_API_KEY]");
  }
  return value;
}

export async function findExternalKnowledgeByHash(sha256) {
  if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(sha256)) return null;
  let raw = "";
  try { raw = await readFile(DB_FILE, "utf8"); } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const rows = raw.split("\n");
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!rows[i]) continue;
    try {
      const row = JSON.parse(rows[i]);
      if (row.type === "external_knowledge" && row.sha256 === sha256) {
        return { id: row.id, source_id: row.source_id, source_url: row.source_url, title: row.title, saved_at: row.saved_at };
      }
    } catch {}
  }
  return null;
}

async function saveRecordUnlocked(record) {
  if (record?.type === "external_knowledge" && record.sha256) {
    const existing = await findExternalKnowledgeByHash(record.sha256);
    if (existing) return { saved: false, duplicate: true, id: existing.id, existing };
  }
  // Redact secrets before serialization so credentials never enter the persistent knowledge base.
  const safeRecord = redact(record);
  const row = JSON.stringify({
    ...safeRecord,
    // Storage-owned metadata must not be overwritten by caller-supplied fields.
    id: crypto.randomUUID(),
    saved_at: new Date().toISOString()
  }) + "\n";

  let currentSize = 0;
  try { currentSize = (await stat(DB_FILE)).size; } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const bytes = Buffer.byteLength(row);
  if (currentSize + bytes > MAX_BYTES) {
    const error = new Error(`Kur storage limit reached (${MAX_GB} GB). No record was saved.`);
    error.code = "KUR_STORAGE_LIMIT";
    throw error;
  }
  await appendFile(DB_FILE, row, { encoding: "utf8", flag: "a" });
  return { saved: true, id: JSON.parse(row).id, bytes_written: bytes };
}

const LOCK_FILE = `${DB_FILE}.lock`;

async function withDatabaseFileLock(operation) {
  const startedAt = Date.now();
  while (true) {
    let handle;
    try {
      handle = await open(LOCK_FILE, "wx", 0o600);
      try {
        await handle.writeFile(JSON.stringify({ pid: process.pid, created_at: new Date().toISOString() }));
      } finally {
        await handle.close();
      }
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // Recover a lock left behind by a crashed process; normal writes should
      // finish far before this threshold. Re-check after unlinking races.
      try {
        const lockStat = await stat(LOCK_FILE);
        if (Date.now() - lockStat.mtimeMs > 120_000) {
          await unlink(LOCK_FILE);
          continue;
        }
      } catch (statError) {
        if (statError.code === "ENOENT") continue;
        throw statError;
      }
      if (Date.now() - startedAt > 20_000) {
        const timeout = new Error("Timed out waiting for Kur database write lock");
        timeout.code = "KUR_DATABASE_LOCK_TIMEOUT";
        throw timeout;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }

  try {
    return await operation();
  } finally {
    await unlink(LOCK_FILE).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

let writeQueue = Promise.resolve();

export async function saveRecord(record) {
  // The in-process queue reduces contention; the lock serializes check-and-
  // append across separate Kur processes sharing the same data directory.
  const pending = writeQueue.then(() => withDatabaseFileLock(() => saveRecordUnlocked(record)));
  writeQueue = pending.catch(() => {});
  return pending;
}

export async function getDatabaseStatus() {
  let bytes = 0;
  try { bytes = (await stat(DB_FILE)).size; } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return {
    file: DB_FILE,
    format: "JSON Lines (one JSON record per line)",
    limit_gb: MAX_GB,
    used_bytes: bytes,
    used_gb: Number((bytes / 1024 ** 3).toFixed(6)),
    remaining_bytes: Math.max(0, MAX_BYTES - bytes),
    records_file_exists: bytes > 0
  };
}

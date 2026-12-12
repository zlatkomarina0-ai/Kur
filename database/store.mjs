import { appendFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";

const DATA_DIR = path.resolve(process.env.KUR_DATA_DIR || "./data");
const DB_FILE = path.join(DATA_DIR, "kur-records.jsonl");
const MAX_GB = Math.max(1, Number(process.env.KUR_STORAGE_LIMIT_GB || 100));
const MAX_BYTES = MAX_GB * 1024 ** 3;

await mkdir(DATA_DIR, { recursive: true });

export async function saveRecord(record) {
  const row = JSON.stringify({
    id: crypto.randomUUID(),
    saved_at: new Date().toISOString(),
    ...record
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

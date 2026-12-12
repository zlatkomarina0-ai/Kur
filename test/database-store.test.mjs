import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

test("concurrent saves of identical external knowledge append only one record", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-store-test-"));
  try {
    const script = `
      import { saveRecord } from "./database/store.mjs";
      const record = {
        type: "external_knowledge",
        source_id: "source-test",
        sha256: "${"a".repeat(64)}",
        content: "same content"
      };
      const results = await Promise.all(
        Array.from({ length: 12 }, () => saveRecord(record))
      );
      process.stdout.write(JSON.stringify(results));
    `;
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        env: { ...process.env, KUR_DATA_DIR: dataDir },
        maxBuffer: 1024 * 1024
      }
    );

    const results = JSON.parse(stdout);
    assert.equal(results.filter((result) => result.saved === true).length, 1);
    assert.equal(results.filter((result) => result.duplicate === true).length, 11);

    const stored = await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8");
    assert.equal(stored.trim().split("\n").length, 1);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("database redacts credential fields and token-like strings before saving", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-redaction-test-"));
  try {
    const script = `
      import { saveRecord } from "./database/store.mjs";
      await saveRecord({
        type: "lesson",
        api_key: "sensitive-field-value",
        content: "Authorization: Bearer abc.DEF123 and key sk-1234567890abcdef",
        nested: { refresh_token: "another-sensitive-value" }
      });
    `;
    await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        env: { ...process.env, KUR_DATA_DIR: dataDir },
        maxBuffer: 1024 * 1024
      }
    );

    const stored = await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8");
    assert.doesNotMatch(stored, /sensitive-field-value|another-sensitive-value|abc\.DEF123|sk-1234567890abcdef/);
    assert.match(stored, /\[REDACTED\]/);
    assert.match(stored, /Bearer \[REDACTED\]/);
    assert.match(stored, /\[REDACTED_API_KEY\]/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("database owns record IDs and timestamps instead of trusting input fields", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-metadata-test-"));
  try {
    const script = `
      import { saveRecord } from "./database/store.mjs";
      await saveRecord({ type: "lesson", id: "forged-id", saved_at: "not-a-date", lesson: "preserve this" });
    `;
    await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        env: { ...process.env, KUR_DATA_DIR: dataDir },
        maxBuffer: 1024 * 1024
      }
    );
    const stored = JSON.parse((await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8")).trim());
    assert.notEqual(stored.id, "forged-id");
    assert.ok(Number.isFinite(Date.parse(stored.saved_at)));
    assert.equal(stored.lesson, "preserve this");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});


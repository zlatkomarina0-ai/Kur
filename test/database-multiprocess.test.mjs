import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

test("separate Node processes cannot save duplicate knowledge records", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-multiprocess-store-"));
  try {
    const script = `
      import { saveRecord } from "./database/store.mjs";
      const result = await saveRecord({
        type: "external_knowledge",
        source_id: "multi-process-test",
        sha256: "${"b".repeat(64)}",
        content: "identical content from separate processes"
      });
      process.stdout.write(JSON.stringify(result));
    `;
    const children = await Promise.all(
      Array.from({ length: 8 }, () => execFileAsync(
        process.execPath,
        ["--input-type=module", "-e", script],
        {
          cwd: process.cwd(),
          env: { ...process.env, KUR_DATA_DIR: dataDir },
          maxBuffer: 1024 * 1024
        }
      ))
    );
    const results = children.map(child => JSON.parse(child.stdout));
    assert.equal(results.filter(result => result.saved === true).length, 1);
    assert.equal(results.filter(result => result.duplicate === true).length, 7);

    const stored = await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8");
    const rows = stored.trim().split("\n").map(line => JSON.parse(line));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source_id, "multi-process-test");
    assert.equal(rows[0].sha256, "b".repeat(64));
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

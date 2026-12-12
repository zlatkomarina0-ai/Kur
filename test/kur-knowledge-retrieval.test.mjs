import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

test("saved external knowledge is searchable with provenance and verification metadata", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-knowledge-retrieval-"));
  try {
    const script = `
      import { saveRecord } from "./database/store.mjs";
      import { searchKnowledge } from "./agent/kur-core.mjs";

      await saveRecord({
        type: "external_knowledge",
        title: "Kur retrieval integration test",
        content: "Distinctive test phrase: quantum football analysis pipeline.",
        source_id: "retrieval-source-42",
        source_name: "Official Test Documentation",
        source_url: "https://nodejs.org/en/docs/",
        category: "technical_docs",
        sha256: "${"a".repeat(64)}",
        retrieved_at: new Date().toISOString(),
        verification_status: "unverified"
      });
      const result = await searchKnowledge("quantum football analysis");
      process.stdout.write(JSON.stringify(result));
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

    const result = JSON.parse(stdout);
    assert.equal(result.matches.length, 1);
    const match = result.matches[0];
    assert.equal(match.title, "Kur retrieval integration test");
    assert.equal(match.source_name, "Official Test Documentation");
    assert.equal(match.source_url, "https://nodejs.org/en/docs/");
    assert.equal(match.verification_status, "unverified");
    assert.equal(match.status, "unverified");
    assert.equal(match.freshness, "fresh");
    assert.equal(match.age_days, 0);
    assert.ok(match.retrieved_at);
    assert.match(result.note, /unverified evidence/i);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

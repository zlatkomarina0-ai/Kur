import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

test("source fetch to database preserves provenance and deduplicates identical content", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-source-pipeline-"));
  try {
    const script = `
      import { fetchRegisteredSource } from "./agent/kur-source-fetcher.mjs";
      import { saveRecord } from "./database/store.mjs";

      const entry = {
        id: "source-pipeline-test",
        name: "Node.js Test Feed",
        canonical_url: "https://nodejs.org/en/blog/atom.xml",
        category: "technical_docs",
        status: "active"
      };
      const options = {
        allowedHosts: ["nodejs.org"],
        lookup: async () => [{ address: "93.184.216.34", family: 4 }],
        requestPinned: async () => ({
          statusCode: 200,
          headers: { "content-type": "application/atom+xml; charset=utf-8" },
          body: Buffer.from("<feed><title>Test entry</title><entry><title>Release note</title></entry></feed>")
        })
      };

      const first = await fetchRegisteredSource(entry, options);
      const firstSave = await saveRecord(first);
      const second = await fetchRegisteredSource(entry, options);
      const secondSave = await saveRecord(second);
      process.stdout.write(JSON.stringify({ first, firstSave, secondSave }));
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
    assert.equal(result.firstSave.saved, true);
    assert.equal(result.secondSave.saved, false);
    assert.equal(result.secondSave.duplicate, true);
    assert.equal(result.first.type, "external_knowledge");
    assert.equal(result.first.source_id, "source-pipeline-test");
    assert.equal(result.first.source_url, "https://nodejs.org/en/blog/atom.xml");
    assert.equal(result.first.category, "technical_docs");
    assert.equal(result.first.verification_status, "unverified");
    assert.match(result.first.sha256, /^[a-f0-9]{64}$/);

    const rows = (await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8"))
      .trim().split("\n").map(line => JSON.parse(line));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source_id, "source-pipeline-test");
    assert.equal(rows[0].source_url, "https://nodejs.org/en/blog/atom.xml");
    assert.equal(rows[0].verification_status, "unverified");
    assert.equal(rows[0].sha256, result.first.sha256);
    assert.equal(rows[0].content, result.first.content);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

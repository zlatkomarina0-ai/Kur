import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

test("end-to-end source registry -> approved fetch -> database -> knowledge search", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-end-to-end-"));
  const registryPath = path.join(dataDir, "registry.json");
  try {
    const script = `
      import { KurSourceRegistry } from "./agent/kur-source-registry.mjs";
      import { fetchRegisteredSource } from "./agent/kur-source-fetcher.mjs";
      import { saveRecord } from "./database/store.mjs";
      import { searchKnowledge } from "./agent/kur-core.mjs";

      const registry = new KurSourceRegistry(process.env.KUR_SOURCE_REGISTRY_PATH);
      await registry.load();
      const added = await registry.add({
        name: "Kur Integration Fixture",
        canonical_url: "https://nodejs.org/en/docs/",
        category: "technical_docs"
      });
      const initialStatus = added.entry.status;
      const rejectedEarlyFetch = await fetchRegisteredSource(added.entry, {
        allowedHosts: ["nodejs.org"],
        lookup: async () => [{ address: "93.184.216.34", family: 4 }],
        requestPinned: async () => ({ statusCode: 200, headers: { "content-type": "text/html" }, body: Buffer.from("<title>Fixture</title><p>unique integration phrase</p>") })
      }).then(() => false, () => true);

      await registry.setStatus(added.entry.id, "approved");
      const active = await registry.setStatus(added.entry.id, "active");
      const options = {
        allowedHosts: ["nodejs.org"],
        lookup: async () => [{ address: "93.184.216.34", family: 4 }],
        requestPinned: async () => ({
          statusCode: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
          body: Buffer.from("<html><head><title>Kur Integration Fixture</title></head><body><p>unique integration phrase confirms retrieval pipeline</p></body></html>")
        })
      };
      const record = await fetchRegisteredSource(active, options);
      const saved = await saveRecord(record);
      const found = await searchKnowledge("unique integration phrase");
      process.stdout.write(JSON.stringify({ added: { created: added.created, initialStatus }, rejectedEarlyFetch, active, record, saved, found }));
    `;
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        env: { ...process.env, KUR_DATA_DIR: dataDir, KUR_SOURCE_REGISTRY_PATH: registryPath },
        maxBuffer: 1024 * 1024
      }
    );

    const result = JSON.parse(stdout);
    assert.equal(result.added.created, true);
    assert.equal(result.added.initialStatus, "pending_review");
    assert.equal(result.rejectedEarlyFetch, true, "unapproved sources must not be fetched");
    assert.equal(result.active.status, "active");
    assert.equal(result.saved.saved, true);
    assert.equal(result.record.source_id, result.active.id);
    assert.equal(result.record.verification_status, "unverified");
    assert.equal(result.found.matches.length, 1);
    assert.equal(result.found.matches[0].source_name, "Kur Integration Fixture");
    assert.equal(result.found.matches[0].source_url, "https://nodejs.org/en/docs/");
    assert.equal(result.found.matches[0].verification_status, "unverified");
    assert.equal(result.found.matches[0].freshness, "fresh");

    const rows = (await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8"))
      .trim().split("\n").map(line => JSON.parse(line));
    assert.equal(rows.length, 1, "the source content should be persisted exactly once");
    assert.equal(rows[0].source_id, result.active.id);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

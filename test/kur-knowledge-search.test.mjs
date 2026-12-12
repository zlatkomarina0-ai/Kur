import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

test("searchKnowledge reports verification status and freshness without inventing verification", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "kur-knowledge-search-"));
  const previousDataDir = process.env.KUR_DATA_DIR;
  process.env.KUR_DATA_DIR = dataDir;
  try {
    const now = Date.now();
    const isoDaysAgo = days => new Date(now - days * 86400000).toISOString();
    const rows = [
      { type: "external_knowledge", title: "fresh verified item", content: "alpha topic", verification_status: "verified", retrieved_at: isoDaysAgo(2), source_name: "Official source" },
      { type: "external_knowledge", title: "aging disputed item", content: "beta topic", status: "disputed", retrieved_at: isoDaysAgo(14) },
      { type: "external_knowledge", title: "stale unknown status", content: "gamma topic", status: "nonsense", retrieved_at: isoDaysAgo(45) },
      { type: "lesson", title: "missing date", lesson: "delta topic", status: "unverified" }
    ];
    await writeFile(path.join(dataDir, "kur-records.jsonl"), rows.map(row => JSON.stringify(row)).join("\n") + "\n");
    const { searchKnowledge } = await import(pathToFileURL(path.resolve("agent/kur-core.mjs")).href);
    const fresh = await searchKnowledge("alpha topic");
    assert.equal(fresh.matches[0].verification_status, "verified");
    assert.equal(fresh.matches[0].status, "verified");
    assert.equal(fresh.matches[0].freshness, "fresh");
    assert.equal(fresh.matches[0].source_name, "Official source");
    assert.ok(fresh.matches[0].age_days >= 1 && fresh.matches[0].age_days <= 3);

    const aging = await searchKnowledge("beta topic");
    assert.equal(aging.matches[0].verification_status, "disputed");
    assert.equal(aging.matches[0].freshness, "aging");
    assert.equal(aging.matches[0].age_days, 14);

    const stale = await searchKnowledge("gamma topic");
    assert.equal(stale.matches[0].verification_status, "unverified");
    assert.equal(stale.matches[0].freshness, "stale");
    assert.equal(stale.matches[0].age_days, 45);

    const unknown = await searchKnowledge("delta topic");
    assert.equal(unknown.matches[0].verification_status, "unverified");
    assert.equal(unknown.matches[0].freshness, "unknown");
    assert.equal(unknown.matches[0].age_days, null);
  } finally {
    if (previousDataDir === undefined) delete process.env.KUR_DATA_DIR;
    else process.env.KUR_DATA_DIR = previousDataDir;
    await rm(dataDir, { recursive: true, force: true });
  }
});

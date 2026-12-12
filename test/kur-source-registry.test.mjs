import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { KurSourceRegistry, normalizeSourceUrl } from "../agent/kur-source-registry.mjs";

test("source URLs require HTTPS, reject credentials and private hosts, and normalize duplicates", () => {
  assert.equal(normalizeSourceUrl("https://Example.com/#section"), "https://example.com");
  assert.throws(() => normalizeSourceUrl("http://example.com"), /HTTPS/);
  assert.throws(() => normalizeSourceUrl("https://user:pass@example.com"), /credentials/);
  assert.throws(() => normalizeSourceUrl("https://127.0.0.1/admin"), /Private or local/);
  assert.throws(() => normalizeSourceUrl("https://192.168.1.5/"), /Private or local/);
});

test("registry persists entries, deduplicates URLs, paginates, and enforces review transitions", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kur-registry-"));
  const file = path.join(dir, "registry.json");
  try {
    const registry = new KurSourceRegistry(file);
    await registry.load();
    const first = await registry.add({
      name: "Example Source",
      canonical_url: "https://Example.com/#news",
      category: "ai_companies_models"
    });
    assert.equal(first.created, true);
    assert.equal(first.entry.status, "pending_review");
    const duplicate = await registry.add({
      name: "Duplicate",
      canonical_url: "https://example.com",
      category: "ai_companies_models"
    });
    assert.equal(duplicate.duplicate, true);
    assert.equal(registry.list({ limit: 1, offset: 0 }).total, 1);
    assert.equal(registry.stats().target, 100000);
    await assert.rejects(() => registry.setStatus(first.entry.id, "active"), /transition not allowed/);
    const approved = await registry.setStatus(first.entry.id, "approved");
    assert.equal(approved.status, "approved");
    const active = await registry.setStatus(first.entry.id, "active");
    assert.equal(active.status, "active");
    const persisted = JSON.parse(await readFile(file, "utf8"));
    assert.equal(persisted.entries.length, 1);
    assert.equal(persisted.entries[0].status, "active");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("concurrent registry additions serialize and preserve unique canonical URLs", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kur-registry-race-"));
  try {
    const registry = new KurSourceRegistry(path.join(dir, "registry.json"));
    await registry.load();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      registry.add({
        name: `Concurrent source ${i}`,
        canonical_url: "https://example.org/news#section",
        category: "ai_companies_models"
      })
    ));
    assert.equal(results.filter(result => result.created).length, 1);
    assert.equal(results.filter(result => result.duplicate).length, 9);
    assert.equal(registry.list().total, 1);
    const persisted = JSON.parse(await readFile(path.join(dir, "registry.json"), "utf8"));
    assert.equal(persisted.entries.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


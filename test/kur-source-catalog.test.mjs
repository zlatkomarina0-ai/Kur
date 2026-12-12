import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const catalog = JSON.parse(await readFile(new URL("../config/kur-source-catalog.json", import.meta.url), "utf8"));

test("source catalog has the required research categories", () => {
  const ids = new Set(catalog.categories.map(category => category.id));
  for (const id of ["ai_companies_models", "sports_results", "f1_football_news", "sports_betting", "sports_betting_videos"]) {
    assert.ok(ids.has(id), "missing category: " + id);
  }
});

test("every catalog source has a unique name within its category and an HTTPS URL", () => {
  for (const category of catalog.categories) {
    assert.ok(category.sources.length > 0, category.id + " must have sources");
    const names = new Set();
    for (const source of category.sources) {
      assert.ok(source.name && source.name.trim(), category.id + " has a source without a name");
      assert.ok(!names.has(source.name), category.id + " has duplicate source name " + source.name);
      names.add(source.name);
      const url = new URL(source.url);
      assert.equal(url.protocol, "https:", source.name + " must use HTTPS");
      assert.equal(url.username, "", source.name + " URL must not include credentials");
      assert.equal(url.password, "", source.name + " URL must not include credentials");
    }
  }
});

test("sports betting category includes responsible-use guidance", () => {
  const category = catalog.categories.find(item => item.id === "sports_betting");
  assert.ok(category.responsible_use);
  assert.match(category.responsible_use, /do not guarantee outcomes/i);
});

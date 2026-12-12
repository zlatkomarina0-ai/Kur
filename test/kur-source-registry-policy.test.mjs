import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const policyUrl = new URL("../config/kur-source-registry-policy.json", import.meta.url);

test("source registry policy targets 100000 entries without claiming they are connected", async () => {
  const policy = JSON.parse(await readFile(policyUrl, "utf8"));
  assert.equal(policy.registry.target_source_count, 100000);
  assert.equal(policy.registry.current_catalog_is_seed_list, true);
  assert.ok(policy.notes.some((note) => note.includes("not the current number")));
});

test("new sources require approval and conservative fetch limits", async () => {
  const policy = JSON.parse(await readFile(policyUrl, "utf8"));
  assert.equal(policy.discovery.enabled_by_default, false);
  assert.equal(policy.discovery.approval_required_before_fetch, true);
  assert.deepEqual(policy.discovery.permitted_protocols, ["https:"]);
  assert.equal(policy.discovery.max_candidates_per_discovery_batch, 500);
  assert.equal(policy.discovery.max_active_sources_per_worker, 25);
  assert.equal(policy.discovery.max_response_bytes, 1048576);
  assert.equal(policy.discovery.request_timeout_ms, 8000);
  assert.equal(policy.discovery.never_execute_retrieved_content, true);
});

test("ingested knowledge keeps provenance and starts unverified", async () => {
  const policy = JSON.parse(await readFile(policyUrl, "utf8"));
  assert.equal(policy.ingestion.default_status_for_new_content, "unverified");
  assert.ok(policy.ingestion.required_provenance.includes("source_url"));
  assert.ok(policy.ingestion.required_provenance.includes("retrieved_at"));
  assert.equal(policy.scaling.keep_api_credentials_out_of_git, undefined);
  assert.equal(policy.scaling.keep_api_credentials_out_of_git, undefined);
});

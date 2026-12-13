import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("auto-upgrade stores a proposal for review and never auto-applies code", async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kur-auto-upgrade-"));
  const previous = process.env.KUR_DATA_DIR;
  process.env.KUR_DATA_DIR = dataDir;
  try {
    const { KurAutoUpgradeWorker } = await import("../agent/kur-auto-upgrade.mjs");
    const worker = new KurAutoUpgradeWorker({
      intervalMs: 1,
      runCycle: async prompt => {
        assert.match(prompt, /Do not claim you changed code/);
        return { reply: "Objective: improve retrieval. Diagnosis: missing coverage. Proposed change: add a regression test. Tests: verify provenance. Risks: low. Success: test passes.", model: "fixture-model" };
      }
    });
    const result = await worker.runOnce();
    assert.equal(result.saved, true);
    assert.equal(result.status.last_status, "proposal_saved");
    assert.equal(result.status.code_changes_auto_applied, false);
    assert.equal(result.status.cycles_completed, 1);
    const rows = (await readFile(path.join(dataDir, "kur-records.jsonl"), "utf8")).trim().split("\n").map(JSON.parse);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, "auto_upgrade_proposal");
    assert.equal(rows[0].status, "needs_review");
    assert.equal(rows[0].auto_applied, false);
    assert.equal(rows[0].verification_status, "unverified");
    assert.equal(worker.status().interval_ms, 60000);
    worker.stop();
  } finally {
    if (previous === undefined) delete process.env.KUR_DATA_DIR;
    else process.env.KUR_DATA_DIR = previous;
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("auto-upgrade prevents overlapping cycles and reports local model failures", async () => {
  const { KurAutoUpgradeWorker } = await import("../agent/kur-auto-upgrade.mjs");
  let finish;
  const worker = new KurAutoUpgradeWorker({
    runCycle: () => new Promise(resolve => { finish = resolve; })
  });
  const first = worker.runOnce();
  await new Promise(resolve => setImmediate(resolve));
  const second = await worker.runOnce();
  assert.equal(second.skipped, true);
  finish({ reply: "A sufficiently detailed fixture proposal that is safe and testable." });
  const completed = await first;
  assert.equal(completed.status.last_status, "proposal_saved");

  const failedWorker = new KurAutoUpgradeWorker({ runCycle: async () => { throw new Error("local model offline"); } });
  const failed = await failedWorker.runOnce();
  assert.equal(failed.status.last_status, "failed");
  assert.match(failed.error, /local model offline/);
});

import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { KurTokenizer, CHUNK_SIZES } from "../agent/kur-tokenizer.mjs";

test("learns words, preserves one-character tails, and searches prefixes", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kur-tokenizer-"));
  const file = path.join(dir, "dictionary.json");
  try {
    const tokenizer = await new KurTokenizer(file).load();
    const entry = await tokenizer.learn("МАКЕДОНСКИ", { language: "mk" });
    assert.equal(entry.word, "македонски");
    assert.deepEqual(CHUNK_SIZES, [2, 4, 6, 8, 10, 12, 14]);
    assert.deepEqual(entry.encoding.pairs.map((part) => part.text), ["ма", "ке", "до", "нс", "ки"]);
    assert.deepEqual(tokenizer.searchPrefix("мак").map((part) => part.word), ["македонски"]);

    await tokenizer.learn("македонец", { language: "mk" });
    assert.equal(tokenizer.searchPrefix("ма").length, 2);

    const reloaded = await new KurTokenizer(file).load();
    assert.equal(reloaded.getWord("МАКЕДОНСКИ").count, 1);
    assert.equal(reloaded.stats().words, 2);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("preserves a single-character tail in chunking", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kur-tokenizer-tail-"));
  try {
    const tokenizer = await new KurTokenizer(path.join(dir, "dictionary.json")).load();
    const entry = await tokenizer.learn("абв");
    assert.deepEqual(entry.encoding.pairs.map((part) => part.text), ["аб", "в"]);
    assert.deepEqual(entry.encoding.groups[14].map((part) => part.text), ["абв"]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

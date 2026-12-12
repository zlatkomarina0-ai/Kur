/**
 * Kur unified tokenizer + fast prefix dictionary.
 * This is a local dictionary/index layer, not a replacement for the native
 * tokenizer required by Muse Glimmer/Spark.
 */
import fs from "node:fs/promises";
import path from "node:path";

const CHUNK_SIZES = [2, 4, 6, 8, 10, 12, 14];
const LETTERS = /[\p{L}\p{M}\p{N}]/u;

export function normalizeWord(value) {
  return String(value ?? "")
    .normalize("NFC")
    .toLocaleLowerCase()
    .trim()
    .replace(/\s+/gu, " ");
}

function splitUnits(value, size) {
  const chars = Array.from(value);
  const result = [];
  for (let i = 0; i < chars.length; i += size) {
    // A one-character tail is deliberately preserved as its own unit.
    result.push(chars.slice(i, i + size).join(""));
  }
  return result;
}

function emptyDb() {
  return { version: 1, nextWordId: 1, nextTokenId: 1, words: {}, tokens: {} };
}

export class KurTokenizer {
  constructor(filePath = "./data/kur-dictionary.json") {
    this.filePath = path.resolve(filePath);
    this.db = emptyDb();
    this.sortedWords = [];
    this.loaded = false;
  }

  async load() {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed?.version === 1 && parsed.words && parsed.tokens) this.db = parsed;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    this.rebuildIndex();
    this.loaded = true;
    return this;
  }

  rebuildIndex() {
    this.sortedWords = Object.values(this.db.words)
      .map((entry) => entry.word)
      .sort((a, b) => a.localeCompare(b));
  }

  async save() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(this.db), "utf8");
    await fs.rename(tmp, this.filePath);
  }

  ensureToken(text, kind) {
    const key = kind + ":" + text;
    if (!this.db.tokens[key]) {
      this.db.tokens[key] = { id: this.db.nextTokenId++, text, kind, count: 0 };
    }
    this.db.tokens[key].count += 1;
    return this.db.tokens[key].id;
  }

  encode(value) {
    const normalized = normalizeWord(value);
    const letters = Array.from(normalized);
    const pairs = splitUnits(normalized, 2);
    const groups = {};
    for (const size of CHUNK_SIZES) {
      groups[size] = splitUnits(normalized, size).map((text) => ({
        text,
        tokenId: this.ensureToken(text, text.length === 1 ? "tail" : "chunk" + size)
      }));
    }
    return {
      normalized,
      pairs: pairs.map((text) => ({
        text,
        tokenId: this.ensureToken(text, text.length === 1 ? "tail" : "pair")
      })),
      groups,
      characterCount: letters.length
    };
  }

  async learn(value, { language = "und", note = "" } = {}) {
    if (!this.loaded) await this.load();
    const word = normalizeWord(value);
    if (!word || !Array.from(word).some((ch) => LETTERS.test(ch))) {
      throw new Error("Enter a word or text containing at least one letter, number, or mark.");
    }

    const encoded = this.encode(word);
    let entry = this.db.words[word];
    if (!entry) {
      entry = this.db.words[word] = {
        id: this.db.nextWordId++,
        word,
        language,
        count: 0,
        createdAt: new Date().toISOString(),
        notes: [],
        encoding: {
          characterCount: encoded.characterCount,
          pairs: encoded.pairs,
          groups: encoded.groups
        }
      };
    } else {
      entry.encoding = {
        characterCount: encoded.characterCount,
        pairs: encoded.pairs,
        groups: encoded.groups
      };
      if (language && entry.language === "und") entry.language = language;
    }

    entry.count += 1;
    entry.updatedAt = new Date().toISOString();
    if (note.trim() && !entry.notes.includes(note.trim())) entry.notes.push(note.trim());
    await this.save();
    this.rebuildIndex();
    return { ...entry };
  }

  searchPrefix(prefix, limit = 20) {
    const query = normalizeWord(prefix);
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 20));
    if (!query) {
      return this.sortedWords.slice(0, safeLimit).map((word) => this.db.words[word]);
    }

    // Binary-search the first possible match, then scan only the matching range.
    let low = 0;
    let high = this.sortedWords.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.sortedWords[mid].localeCompare(query) < 0) low = mid + 1;
      else high = mid;
    }

    const found = [];
    for (let i = low; i < this.sortedWords.length && found.length < safeLimit; i++) {
      const word = this.sortedWords[i];
      if (!word.startsWith(query)) break;
      found.push(this.db.words[word]);
    }
    return found;
  }

  getWord(value) {
    if (!this.loaded) throw new Error("Call load() before getWord().");
    return this.db.words[normalizeWord(value)] ?? null;
  }

  stats() {
    return {
      words: Object.keys(this.db.words).length,
      tokenUnits: Object.keys(this.db.tokens).length,
      tokenOccurrences: Object.values(this.db.tokens).reduce((sum, token) => sum + token.count, 0),
      chunkSizes: CHUNK_SIZES
    };
  }
}

export { CHUNK_SIZES };

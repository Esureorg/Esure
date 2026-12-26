import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { prepareScenario } from "../src/scenario-loader.js";

interface CorpusEntry {
  name: string;
  source: string;
  expectedHash: string;
  sameAs?: string;
}

const FIXTURE = new URL("./fixtures/scenario-hash-corpus.json", import.meta.url);

async function loadCorpus(): Promise<CorpusEntry[]> {
  return JSON.parse(await readFile(FIXTURE, "utf8")) as CorpusEntry[];
}

function compute(source: string): string {
  return prepareScenario(JSON.parse(source)).contentHash;
}

describe("canonical scenario hash compatibility corpus (#607)", () => {
  it("freezes reviewed fixtures with expected sha256 hashes", async () => {
    const entries = await loadCorpus();
    expect(entries.length).toBeGreaterThanOrEqual(6);
    for (const entry of entries) {
      expect(entry.expectedHash).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(compute(entry.source)).toBe(entry.expectedHash);
    }
  });

  it("treats semantically equal objects with reordered keys as identical", async () => {
    const entries = await loadCorpus();
    const reordered = entries.find((entry) => entry.name === "reordered-keys");
    const baseline = entries.find((entry) => entry.name === "baseline-minimal");
    expect(reordered).toBeDefined();
    expect(baseline).toBeDefined();
    expect(reordered?.sameAs).toBe("baseline-minimal");
    expect(compute(reordered!.source)).toBe(compute(baseline!.source));
  });

  it("keeps decimal strings distinct instead of normalizing them", async () => {
    const entries = await loadCorpus();
    const decimals = entries.filter((entry) => entry.name.startsWith("decimal-"));
    expect(decimals).toHaveLength(3);
    expect(new Set(decimals.map((entry) => compute(entry.source))).size).toBe(3);
  });

  it("treats array order as significant", async () => {
    const entries = await loadCorpus();
    const first = entries.find((entry) => entry.name === "array-order-a");
    const second = entries.find((entry) => entry.name === "array-order-b");
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(compute(first!.source)).not.toBe(compute(second!.source));
  });

  it("covers Unicode deterministically", async () => {
    const entries = await loadCorpus();
    const unicode = entries.find((entry) => entry.name === "unicode-name-description-memo");
    expect(unicode).toBeDefined();
    expect(compute(unicode!.source)).toBe(unicode!.expectedHash);
  });
});
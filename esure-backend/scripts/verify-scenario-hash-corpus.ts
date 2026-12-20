import { readFile, writeFile } from "node:fs/promises";
import { prepareScenario } from "../src/scenario-loader.js";

interface CorpusEntry {
  name: string;
  source: string;
  expectedHash: string;
  sameAs?: string;
}

const FIXTURE = new URL("../test/fixtures/scenario-hash-corpus.json", import.meta.url);

function computeHash(source: string): string {
  return prepareScenario(JSON.parse(source)).contentHash;
}

async function main(): Promise<number> {
  const update = process.argv.includes("--update");
  const entries = JSON.parse(await readFile(FIXTURE, "utf8")) as CorpusEntry[];
  const computed = new Map<string, string>();
  const findings: string[] = [];

  for (const entry of entries) {
    try {
      computed.set(entry.name, computeHash(entry.source));
    } catch (error) {
      findings.push(`${entry.name}: invalid scenario source: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (update) {
    const updated = entries.map((entry) => ({
      ...entry,
      expectedHash: computed.get(entry.name) ?? entry.expectedHash,
    }));
    await writeFile(FIXTURE, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
    console.log(`Updated ${updated.length} expected hash(es) in ${FIXTURE.pathname}`);
    return 0;
  }

  for (const entry of entries) {
    const actual = computed.get(entry.name);
    if (!actual) continue;
    if (!entry.expectedHash) {
      findings.push(`${entry.name}: missing expectedHash (run with --update)`);
    } else if (entry.expectedHash !== actual) {
      findings.push(`${entry.name}: expected ${entry.expectedHash}, got ${actual}`);
    }
    if (entry.sameAs) {
      const peer = computed.get(entry.sameAs);
      if (peer && actual !== peer) findings.push(`${entry.name}: expected the same hash as ${entry.sameAs} (${peer}), got ${actual}`);
    }
  }

  const decimals = entries.filter((entry) => entry.name.startsWith("decimal-"));
  for (let i = 0; i < decimals.length; i += 1) {
    for (let j = i + 1; j < decimals.length; j += 1) {
      if (computed.get(decimals[i].name) === computed.get(decimals[j].name)) {
        findings.push(`${decimals[i].name} and ${decimals[j].name} must differ as decimal strings`);
      }
    }
  }

  const arrayEntries = entries.filter((entry) => entry.name.startsWith("array-order-"));
  if (arrayEntries.length === 2 && computed.get(arrayEntries[0].name) === computed.get(arrayEntries[1].name)) {
    findings.push("array-order-a and array-order-b must differ because arrays are order-sensitive");
  }

  if (findings.length > 0) {
    console.error("Scenario hash corpus drift detected:");
    for (const finding of findings) console.error(`  - ${finding}`);
    return 1;
  }

  console.log(`Scenario hash corpus OK (${entries.length} fixtures).`);
  return 0;
}

main().then((code) => {
  process.exitCode = code;
}).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
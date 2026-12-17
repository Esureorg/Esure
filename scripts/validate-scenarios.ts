/**
 * Root scenario validator (#583).
 *
 * Walks every bundled JSON/YAML scenario under `esure-backend/scenarios/` and
 * validates it offline (no Testnet, no network) against the backend scenario
 * schema/loader. Reports every invalid fixture path with its issues, plus a
 * summary. Exit code is 0 when all scenarios are valid and 1 otherwise, so it
 * can be used as a CI gate.
 *
 * Usage:
 *   node scripts/validate-scenarios.ts [--json] [--dir <path>]
 *
 * With `--json` the output is a single JSON object with a machine-readable
 * summary, per-file validity, and the list of invalid paths (for #585).
 */
import { readdir, readFile } from "node:fs/promises";
import { extname, resolve, relative } from "node:path";
import { parse as parseYaml } from "yaml";
import { validateScenarioDefinition, ScenarioValidationError } from "../esure-backend/src/scenario-schema.js";
import { prepareScenario } from "../esure-backend/src/scenario-loader.js";

const SCENARIO_DIR = resolve("esure-backend/scenarios");
const SUPPORTED = new Set([".json", ".yaml", ".yml"]);

export interface FileResult {
  file: string;
  valid: boolean;
  issues?: string[];
  scenarioId?: string;
}

export interface Summary {
  directory: string;
  valid: boolean;
  total: number;
  passed: number;
  failed: number;
  files: FileResult[];
}

export async function collectFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && SUPPORTED.has(extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
}

export async function validateScenarioFile(filePath: string): Promise<FileResult> {
  const file = relative(process.cwd(), filePath);
  const format = extname(filePath).toLowerCase() === ".json" ? "json" : "yaml";
  try {
    const content = await readFile(filePath, "utf-8");
    const parsed: unknown = format === "json" ? JSON.parse(content) : parseYaml(content);
    const scenario = prepareScenario(validateScenarioDefinition(parsed));
    return { file, valid: true, scenarioId: scenario.id };
  } catch (error) {
    if (error instanceof ScenarioValidationError) {
      return { file, valid: false, issues: error.issues };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { file, valid: false, issues: [`unreadable: ${message}`] };
  }
}

export async function validateDirectory(
  dir: string = SCENARIO_DIR
): Promise<Summary> {
  const files = await collectFiles(dir);
  const results = await Promise.all(files.map((f) => validateScenarioFile(resolve(dir, f))));

  // Duplicate scenario IDs across the bundle are a validity failure too.
  const seen = new Map<string, string>();
  for (const r of results) {
    if (r.valid && r.scenarioId) {
      const prev = seen.get(r.scenarioId);
      if (prev) {
        r.valid = false;
        r.issues = [...(r.issues ?? []), `duplicate scenario id ${r.scenarioId} (also in ${prev})`];
      } else {
        seen.set(r.scenarioId, r.file);
      }
    }
  }

  return {
    directory: dir,
    valid: results.every((r) => r.valid),
    total: results.length,
    passed: results.filter((r) => r.valid).length,
    failed: results.filter((r) => !r.valid).length,
    files: results,
  };
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const dirFlag = args.indexOf("--dir");
  const dir = dirFlag !== -1 ? args[dirFlag + 1] : SCENARIO_DIR;

  const summary = await validateDirectory(dir);

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`\nValidate bundled scenarios: ${dir}\n`);
for (const r of summary.files) {
      const icon = r.valid ? "✓" : "✗";
      console.log(`  ${icon} ${r.file}`);
      if (!r.valid && r.issues) {
        for (const issue of r.issues) console.log(`    - ${issue}`);
      }
    }
    console.log(`\n${summary.total} file(s): ${summary.passed} valid, ${summary.failed} failed`);
  }

  return summary.valid ? 0 : 1;
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv?.[1] &&
  /validate-scenarios(\.ts)?$/.test(process.argv[1]);

if (isDirectRun) {
  main().then((code) => process.exit(code)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
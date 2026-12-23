import { promises as fs } from 'fs';
import { join, relative } from 'path';
import { createHash } from 'crypto';

interface HashEntry {
  path: string;
  hash: string;
}

async function computeHash(filePath: string): Promise<string> {
  const content = await fs.readFile(filePath);
  return createHash('sha256').update(content).digest('hex');
}

async function scanScenarios(dir: string): Promise<HashEntry[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = entries
    .filter(e => e.isFile() && (e.name.endsWith('.ts') || e.name.endsWith('.json')))
    .map(e => e.name);
  const results: HashEntry[] = [];

  for (const file of files) {
    const fullPath = join(dir, file);
    const hash = await computeHash(fullPath);
    // store relative path from repo root
    const repoRoot = join(__dirname, '..', '..', '..');
    const relPath = relative(repoRoot, fullPath);
    results.push({ path: relPath, hash });
  }
  return results;
}

async function main() {
  try {
    const scenarioDir = join(__dirname, '..', '..', 'src', 'scenarios');
    const report = await scanScenarios(scenarioDir);
    // sort by path for deterministic output
    report.sort((a, b) => a.path.localeCompare(b.path));
    const reportJson = JSON.stringify(report, null, 2);
    // write to a file in the repo root for easy access
    const outputPath = join(__dirname, '..', '..', '..', 'fixture-hash-report.json');
    await fs.writeFile(outputPath, reportJson);
    console.log(`Fixture hash report written to ${outputPath}`);
  } catch (err) {
    console.error('Error generating hash report:', err);
    process.exit(1);
  }
}

main();
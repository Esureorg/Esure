import { promises as fs } from 'fs';
import { join, relative } from 'path';
import { createHash } from 'crypto';

interface ManifestEntry {
  id: string;
  path: string;
  hash: string;
  version: string;
}

function sortEntries(entries: ManifestEntry[]): ManifestEntry[] {
  return entries.sort((a, b) => {
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return a.path.localeCompare(b.path);
  });
}

function computeHash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

async function scanScenarios(dir: string): Promise<ManifestEntry[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = entries
    .filter(e => e.isFile() && (e.name.endsWith('.ts') || e.name.endsWith('.json')))
    .map(e => e.name);
  const results: ManifestEntry[] = [];

  for (const file of files) {
    const fullPath = join(dir, file);
    const content = await fs.readFile(fullPath, 'utf8');
    const hash = computeHash(content);
    // scenario ID: file name without extension
    const id = file.replace(/\.(ts|json)$/, '');
    // version: we could extract from content or use a default; for now use 'v1'
    const version = 'v1';
    const repoRoot = join(__dirname, '..', '..', '..');
    const relPath = relative(repoRoot, fullPath);
    results.push({ id, path: relPath, hash, version });
  }
  return results;
}

async function main() {
  try {
    const scenarioDir = join(__dirname, '..', '..', 'src', 'scenarios');
    const manifestEntries = await scanScenarios(scenarioDir);
    const sorted = sortEntries(manifestEntries);
    const manifest = {
      generatedAt: new Date().toISOString(),
      scenarios: sorted,
    };
    const manifestJson = JSON.stringify(manifest, null, 2);
    // write manifest to repo root
    const outputPath = join(__dirname, '..', '..', '..', 'fixture-manifest.json');
    await fs.writeFile(outputPath, manifestJson);
    console.log(`Fixture manifest written to ${outputPath}`);
    // compute hash of manifest for reproducibility verification
    const manifestHash = computeHash(manifestJson);
    console.log(`Manifest SHA256: ${manifestHash}`);
    // Optionally, compare with a stored hash to detect stale manifest
    // For now, just output the hash.
  } catch (err) {
    console.error('Error generating fixture manifest:', err);
    process.exit(1);
  }
}

main();
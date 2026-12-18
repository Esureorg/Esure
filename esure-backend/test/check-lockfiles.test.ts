import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkAllPackages, checkPackageLockConsistency } from "../../scripts/check-lockfiles.mjs";

describe("monorepo lockfile consistency check (#575)", () => {
  it("passes for all monorepo packages (esure-backend, esure-frontend, esure-cli)", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..", "..");
    const summary = checkAllPackages(repoRoot);
    expect(summary.ok).toBe(true);
    expect(summary.results).toHaveLength(3);
  });

  it("detects a deliberate manifest/lockfile mismatch", () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), "esure-lockcheck-"));
    try {
      writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({
          name: "sample-pkg",
          version: "1.0.0",
          dependencies: { fastify: "^5.11.2" },
        })
      );
      writeFileSync(
        path.join(tempDir, "package-lock.json"),
        JSON.stringify({
          name: "sample-pkg",
          version: "1.0.0",
          lockfileVersion: 3,
          packages: {
            "": {
              name: "sample-pkg",
              version: "1.0.0",
              dependencies: { fastify: "^4.0.0" },
            },
          },
        })
      );

      const res = checkPackageLockConsistency(tempDir);
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.includes('Specifier mismatch for dependencies["fastify"]'))).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

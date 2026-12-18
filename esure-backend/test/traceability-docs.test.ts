import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

describe("Product claims traceability matrix (#554)", () => {
  it("maps implemented claims to existing source and test files and distinguishes proposals", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..", "..");
    const docPath = path.join(repoRoot, "esure-docs", "TRACEABILITY.md");
    expect(existsSync(docPath)).toBe(true);

    const content = readFileSync(docPath, "utf8");
    expect(content).toContain("## Implemented Capabilities");
    expect(content).toContain("## Proposed / Explicitly Excluded Capabilities");
    expect(content).toContain("## Review Triggers");

    const referencedPaths = [...content.matchAll(/`((?:esure-backend|esure-frontend|esure-cli|esure-docs)\/[^`]+)`/g)].map(
      (m) => m[1]
    );
    expect(referencedPaths.length).toBeGreaterThanOrEqual(10);

    for (const relPath of referencedPaths) {
      const absPath = path.join(repoRoot, relPath);
      expect(existsSync(absPath), `Referenced path does not exist: ${relPath}`).toBe(true);
    }
  });
});

import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkOrWriteApiTypes } from "../scripts/generate-api-types.mjs";

describe("generate-api-types --check mode (#574)", () => {
  it("passes in check mode when generated API types match src/generated/api-types.ts", () => {
    const res = checkOrWriteApiTypes({ check: true });
    expect(res.status).toBe("ok");
  });

  it("fails with an actionable diff without modifying the target file when drift exists", () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), "esure-api-types-"));
    try {
      const driftedPath = path.join(tempDir, "api-types.ts");
      const staleContent = "// stale generated types\nexport interface ApiOperations {}\n";
      writeFileSync(driftedPath, staleContent, "utf8");

      const res = checkOrWriteApiTypes({ check: true, targetPath: driftedPath });
      expect(res.status).toBe("drift");
      expect(res.reason).toContain("npm run generate:api-types");
      expect(res.reason).toContain("- [actual:");
      expect(res.reason).toContain("+ [expected:");

      // Must remain read-only
      expect(readFileSync(driftedPath, "utf8")).toBe(staleContent);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

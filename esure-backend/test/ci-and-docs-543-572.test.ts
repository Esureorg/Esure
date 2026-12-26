import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "../..");

describe("CI and docs regressions (#543, #545, #570, #572)", () => {
  it("documents PostgreSQL bootstrap roles matching bootstrap-roles.sql", () => {
    const persistenceDoc = readFileSync(resolve(repoRoot, "esure-docs/PERSISTENCE.md"), "utf8");
    const bootstrapSql = readFileSync(resolve(repoRoot, "esure-backend/database/bootstrap-roles.sql"), "utf8");

    for (const role of ["esure_migrations", "esure_application", "esure_worker", "esure_maintenance"]) {
      expect(persistenceDoc).toContain(role);
      expect(bootstrapSql).toContain(role);
    }
    expect(persistenceDoc).toContain("NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT");
    expect(persistenceDoc).toContain("GRANT USAGE, CREATE ON SCHEMA public TO esure_migrations;");
  });

  it("defines report and comparison format compatibility in docs", () => {
    const ciDoc = readFileSync(resolve(repoRoot, "esure-docs/CI_INTEGRATION.md"), "utf8");
    const apiDoc = readFileSync(resolve(repoRoot, "esure-docs/API.md"), "utf8");

    expect(ciDoc).toContain("## Report and Comparison Format Compatibility");
    expect(ciDoc).toContain('"formatVersion": 1');
    expect(ciDoc).toContain("Required report fields:");
    expect(ciDoc).toContain("Optional report fields:");
    expect(apiDoc).toContain("### Format compatibility policy");
  });

  it("runs offline link checking and uploads job-specific frontend artifacts on failure", () => {
    const ciYml = readFileSync(resolve(repoRoot, ".github/workflows/ci.yml"), "utf8");

    expect(ciYml).toContain("node esure-backend/scripts/check-links.mjs");
    expect(ciYml).toContain("if: failure()");
    expect(ciYml).toContain("name: frontend-playwright-report-node${{ matrix.node-version }}");
  });
});

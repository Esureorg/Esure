import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const docsDir = path.resolve(import.meta.dirname, "../../esure-docs");

describe("Esure documentation coverage (#547, #548, #550, #556)", () => {
  it("documents live Testnet smoke-run guidance matching testnet-smoke.test.ts (#556)", () => {
    const content = fs.readFileSync(path.join(docsDir, "TESTNET_SMOKE_GUIDE.md"), "utf8");
    expect(content).toContain("RUN_STELLAR_SMOKE=1");
    expect(content).toContain("Friendbot");
    expect(content).toContain("Horizon");
    expect(content).toContain("network: testnet");
  });

  it("documents the Testnet safety checklist for scenario authors (#550)", () => {
    const content = fs.readFileSync(path.join(docsDir, "TESTNET_SAFETY_CHECKLIST.md"), "utf8");
    expect(content).toContain("generate: true");
    expect(content).toContain("network: testnet");
    expect(content).toContain("/api/v1/scenarios/validate");
    expect(content).toContain("scenario-schema.test.ts");
  });

  it("documents privacy and retention for reports and favorites (#548)", () => {
    const content = fs.readFileSync(path.join(docsDir, "PRIVACY_AND_RETENTION.md"), "utf8");
    expect(content).toContain("RUN_RETENTION_MS");
    expect(content).toContain("RUN_PERSISTENCE_ENABLED");
    expect(content).toContain("clearRestoration");
    expect(content).toContain("esure-run-<id>.json");
  });

  it("documents clean-room Windows PowerShell and POSIX setup walkthroughs (#547)", () => {
    const content = fs.readFileSync(path.join(docsDir, "CLEAN_ROOM_SETUP.md"), "utf8");
    expect(content).toContain("PowerShell");
    expect(content).toContain("npm ci");
    expect(content).toContain("package-lock.json");
    expect(content).toContain("npm run check");
  });
});

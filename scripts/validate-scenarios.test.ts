import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateDirectory, validateScenarioFile } from "../scripts/validate-scenarios.js";

const VALID_YAML = `
schemaVersion: 1
id: test-valid
version: 1
name: Test Valid
description: A valid test scenario
network: testnet
accounts:
  - id: sender
    generate: true
    fund: true
  - id: destination
    generate: true
    fund: true
assets:
  - id: xlm
    type: native
steps:
  - id: initial-payment
    type: payment
    from: sender
    to: destination
    asset: xlm
    amount: "5"
assertions:
  - type: accountExists
    account: sender
  - type: stepSucceeded
    step: initial-payment
`;

const INVALID_YAML = `
schemaVersion: 1
id: test-invalid
version: 1
network: testnet
accounts: []
assets: []
steps: []
assertions: []
`;

describe("Root scenario validator (#583)", () => {
  let dir: string;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "esure-scenarios-"));
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  describe("validateScenarioFile", () => {
    it("accepts a conforming YAML scenario", async () => {
      const file = join(dir, "valid.yaml");
      await writeFile(file, VALID_YAML);
      const result = await validateScenarioFile(file);
      assert.equal(result.valid, true);
      assert.equal(result.scenarioId, "test-valid");
    });

    it("rejects a non-conforming YAML scenario with issues", async () => {
      const file = join(dir, "invalid.yaml");
      await writeFile(file, INVALID_YAML);
      const result = await validateScenarioFile(file);
      assert.equal(result.valid, false);
      assert.ok(result.issues && result.issues.length > 0);
    });

    it("rejects malformed JSON", async () => {
      const file = join(dir, "broken.json");
      await writeFile(file, "{ not valid json ");
      const result = await validateScenarioFile(file);
      assert.equal(result.valid, false);
      assert.ok(result.issues && result.issues.length > 0);
    });
  });

  describe("validateDirectory", () => {
    it("validates every file and reports invalid paths", async () => {
      const caseDir = await mkdtemp(join(tmpdir(), "esure-mixed-"));
      try {
        await writeFile(join(caseDir, "a.yaml"), VALID_YAML);
        await writeFile(join(caseDir, "b.json"), JSON.stringify({
          schemaVersion: 1,
          id: "test-json",
          version: 1,
          name: "Test JSON",
          description: "A valid json test scenario",
          network: "testnet",
          accounts: [
            { id: "sender", generate: true, fund: true },
            { id: "destination", generate: true, fund: true },
          ],
          assets: [{ id: "xlm", type: "native" }],
          steps: [
            {
              id: "initial-payment",
              type: "payment",
              from: "sender",
              to: "destination",
              asset: "xlm",
              amount: "5",
            },
          ],
          assertions: [{ type: "accountExists", account: "sender" }],
        }));
        // An invalid file
        await writeFile(join(caseDir, "c.yaml"), INVALID_YAML);

        const summary = await validateDirectory(caseDir);
        assert.equal(summary.total, 3);
        assert.equal(summary.passed, 2);
        assert.equal(summary.failed, 1);
        assert.equal(summary.valid, false);

        const invalid = summary.files.filter((f) => !f.valid);
        assert.equal(invalid.length, 1);
        assert.ok(invalid[0].file.endsWith("c.yaml"));
        assert.ok(invalid[0].issues && invalid[0].issues.length > 0);
      } finally {
        await rm(caseDir, { recursive: true, force: true });
      }
    });

    it("reports duplicate scenario ids as invalid", async () => {
      const dupDir = await mkdtemp(join(tmpdir(), "esure-dup-"));
      try {
        await writeFile(join(dupDir, "a.yaml"), VALID_YAML);
        await writeFile(join(dupDir, "b.yaml"), VALID_YAML); // same id
        const summary = await validateDirectory(dupDir);
        assert.equal(summary.valid, false);
        const dup = summary.files.find((f) => f.issues?.some((i) => i.includes("duplicate scenario id")));
        assert.ok(dup, "expected a duplicate-id issue");
      } finally {
        await rm(dupDir, { recursive: true, force: true });
      }
    });

    it("returns valid for an empty directory", async () => {
      const emptyDir = await mkdtemp(join(tmpdir(), "esure-empty-"));
      try {
        const summary = await validateDirectory(emptyDir);
        assert.equal(summary.total, 0);
        assert.equal(summary.valid, true);
      } finally {
        await rm(emptyDir, { recursive: true, force: true });
      }
    });
  });
});
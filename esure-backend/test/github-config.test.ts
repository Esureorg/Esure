import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

interface WorkflowStep {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}

interface WorkflowJob {
  name?: string;
  needs?: string[] | string;
  if?: string;
  permissions?: Record<string, string>;
  steps?: WorkflowStep[];
}

interface WorkflowDocument {
  on?: {
    pull_request?: unknown;
    push?: { branches?: string[] };
    release?: { types?: string[] };
  };
  permissions?: Record<string, string>;
  concurrency?: { group?: string; "cancel-in-progress"?: string };
  jobs?: Record<string, WorkflowJob>;
}

interface DependabotDocument {
  version: number;
  updates: { "package-ecosystem": string; directory: string; schedule?: { interval?: string }; "open-pull-requests-limit"?: number; groups?: Record<string, { "update-types"?: string[] }> }[];
}

describe("Monorepo CI concurrency", () => {
  it("groups runs per workflow and ref and cancels only superseded pull request runs", async () => {
    const workflow = parse(await readFile("../.github/workflows/ci.yml", "utf8")) as WorkflowDocument;
    expect(workflow.concurrency?.group).toBe("${{ github.workflow }}-${{ github.ref }}");
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
  });
});

describe("Monorepo CI SBOM generation and release attachment", () => {
  it("generates and verifies CycloneDX SBOMs in CI and attaches them only on published releases", async () => {
    const workflow = parse(await readFile("../.github/workflows/ci.yml", "utf8")) as WorkflowDocument;
    expect(workflow.permissions?.contents).toBe("read");
    expect(workflow.on?.release?.types).toEqual(["published"]);

    const sbomJob = workflow.jobs?.sbom;
    expect(sbomJob).toBeDefined();
    expect(sbomJob?.permissions?.contents).toBe("read");
    expect(
      sbomJob?.steps?.some((step) =>
        step.run?.includes("node scripts/generate-sbom.mjs --out-dir sbom-artifacts --verify")
      )
    ).toBe(true);
    expect(
      sbomJob?.steps?.some(
        (step) =>
          step.uses === "actions/upload-artifact@v4" &&
          step.with?.name === "sbom-cyclonedx" &&
          step.with?.["if-no-files-found"] === "error"
      )
    ).toBe(true);

    const releaseSbomJob = workflow.jobs?.["release-sbom"];
    expect(releaseSbomJob).toBeDefined();
    expect(releaseSbomJob?.needs).toEqual(["sbom"]);
    expect(releaseSbomJob?.if).toBe("github.event_name == 'release'");
    expect(releaseSbomJob?.permissions?.contents).toBe("write");
    expect(
      releaseSbomJob?.steps?.some(
        (step) =>
          step.uses === "actions/download-artifact@v4" && step.with?.name === "sbom-cyclonedx"
      )
    ).toBe(true);
    expect(
      releaseSbomJob?.steps?.some((step) => step.run?.includes("sha256sum -c SHA256SUMS.txt"))
    ).toBe(true);
    expect(
      releaseSbomJob?.steps?.some((step) => step.run?.includes("gh release upload"))
    ).toBe(true);
  });
});

describe("Dependabot configuration", () => {
  it("covers all three npm packages and GitHub Actions with bounded, grouped minor and patch updates", async () => {
    const config = parse(await readFile("../.github/dependabot.yml", "utf8")) as DependabotDocument;
    expect(config.version).toBe(2);
    const entries = config.updates.map((update) => `${update["package-ecosystem"]}:${update.directory}`).sort();
    expect(entries).toEqual([
      "github-actions:/",
      "npm:/esure-backend",
      "npm:/esure-cli",
      "npm:/esure-frontend",
    ]);
    for (const update of config.updates) {
      expect(update.schedule?.interval).toBe("weekly");
      expect(update["open-pull-requests-limit"]).toBeGreaterThan(0);
      expect(update["open-pull-requests-limit"]).toBeLessThanOrEqual(5);
      const groups = Object.values(update.groups ?? {});
      expect(groups).toHaveLength(1);
      expect(groups[0]?.["update-types"]).toEqual(["minor", "patch"]);
    }
  });
});

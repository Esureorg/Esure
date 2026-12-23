import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { RunReportValidationError, validateRunReport } from "../../esure-backend/src/report-schema.js";

const ciGuidePath = resolve(__dirname, "../../esure-docs/CI_INTEGRATION.md");
const cliReadmePath = resolve(__dirname, "../README.md");

function extractMarkedJsonBlock(markdown: string, marker: string): string {
  const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<!--\\s*${escaped}\\s*-->\\s*\`\`\`json\\r?\\n([\\s\\S]*?)\\r?\\n\`\`\``);
  const match = markdown.match(pattern);
  if (!match) {
    throw new Error(`Missing marked JSON block "${marker}" in CI_INTEGRATION.md`);
  }
  return match[1];
}

describe("Offline report validation CI documentation (#558)", () => {
  let ciGuide: string;
  let cliReadme: string;

  beforeAll(async () => {
    ciGuide = await readFile(ciGuidePath, "utf-8");
    cliReadme = await readFile(cliReadmePath, "utf-8");
  });

  it("documents copyable commands, exit behavior, artifact handling, and Testnet-only scope", () => {
    expect(ciGuide).toContain("## Offline Report Validation in CI");
    expect(ciGuide).toContain("node dist/cli.js report validate");
    expect(ciGuide).toContain("--output json");
    expect(ciGuide).toContain("--report-file");
    expect(ciGuide).toContain("actions/upload-artifact@v4");
    expect(ciGuide).toContain("if: always()");
    expect(ciGuide).toContain('"network": "testnet"');
    expect(ciGuide).toContain("5 MiB");

    expect(cliReadme).toContain("node ./dist/cli.js report validate");
    expect(cliReadme).toContain("../esure-docs/CI_INTEGRATION.md#offline-report-validation-in-ci");
  });

  it("validates the documented sanitized good report example against the v1 report contract", () => {
    const validReportJson = extractMarkedJsonBlock(ciGuide, "example:valid-report");
    const expectedOutputJson = extractMarkedJsonBlock(ciGuide, "example:valid-report-output");

    const parsedReport = JSON.parse(validReportJson) as unknown;
    const validated = validateRunReport(parsedReport);

    expect(validated.network).toBe("testnet");
    expect({
      valid: true,
      reportId: validated.id,
      scenarioId: validated.scenarioId,
      status: validated.status,
    }).toEqual(JSON.parse(expectedOutputJson));
  });

  it("rejects the documented sanitized bad report example with the documented schema issue", () => {
    const invalidReportJson = extractMarkedJsonBlock(ciGuide, "example:invalid-report");
    const parsedReport = JSON.parse(invalidReportJson) as unknown;

    let caught: unknown;
    try {
      validateRunReport(parsedReport);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(RunReportValidationError);
    expect((caught as RunReportValidationError).message).toBe("Run report is invalid.");
    expect((caught as RunReportValidationError).issues.join("\n")).toContain("/assertions/0/status");
  });
});

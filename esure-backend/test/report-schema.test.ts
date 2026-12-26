import { describe, expect, it } from "vitest";
import { reportFixturesV1, RunReportValidationError, validateRunReport } from "../src/report-schema.js";

describe("shared report fixtures v1", () => {
  it("accepts the minimal legacy report", () => {
    const report = validateRunReport(reportFixturesV1.minimalLegacy);
    expect(report.id).toBe("run-minimal-1");
    expect(report.completedAt).toBeUndefined();
    expect(report.expiresAt).toBeUndefined();
    expect(report.error).toBeUndefined();
    expect(report.steps[0]?.startedAt).toBeUndefined();
    expect(report.steps[0]?.feeCharged).toBeUndefined();
  });

  it("accepts the complete additive-field report", () => {
    const report = validateRunReport(reportFixturesV1.completeAdditive);
    expect(report.completedAt).toBe("2024-02-01T10:00:05.500Z");
    expect(report.expiresAt).toBe("2024-02-01T11:00:00.000Z");
    expect(report.steps[0]?.feeCharged).toBe("100");
    expect(report.steps[0]?.durationMs).toBe(2000);
    expect(report.steps[0]?.stellarOperationCodes).toEqual(["op_success"]);
    expect(report.error?.failedStepId).toBe("step-2");
  });

  it("rejects a report with an invalid optional timestamp", () => {
    const invalid = {
      ...reportFixturesV1.completeAdditive,
      steps: [
        { ...reportFixturesV1.completeAdditive.steps[0], startedAt: "not-a-date" },
        reportFixturesV1.completeAdditive.steps[1],
      ],
    };
    expect(() => validateRunReport(invalid)).toThrow(RunReportValidationError);
  });

  it("rejects a report with a non-canonical fee", () => {
    const invalid = {
      ...reportFixturesV1.completeAdditive,
      steps: [
        { ...reportFixturesV1.completeAdditive.steps[0], feeCharged: "0100" },
        reportFixturesV1.completeAdditive.steps[1],
      ],
    };
    expect(() => validateRunReport(invalid)).toThrow(RunReportValidationError);
  });
});
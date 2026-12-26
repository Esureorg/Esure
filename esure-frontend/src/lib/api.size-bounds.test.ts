import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  MAX_CATALOGUE_RESPONSE_BYTES,
  MAX_REPORT_RESPONSE_BYTES,
  MAX_RUN_RESPONSE_BYTES,
  downloadReport,
  getRun,
  listScenarios,
} from "./api";

const scenario = {
  id: "xlm-payment",
  version: 1,
  name: "XLM payment",
  description: "Transfer XLM on Testnet.",
  contentHash: "sha256:scenario",
};

const report = {
  id: "run-123",
  scenarioId: scenario.id,
  scenarioVersion: 1,
  scenarioSchemaVersion: 1,
  scenarioContentHash: scenario.contentHash,
  network: "testnet",
  status: "passed",
  createdAt: "2026-10-16T00:00:00.000Z",
  completedAt: "2026-10-16T00:00:10.000Z",
  steps: [],
  assertions: [],
  summary: { stepsPassed: 0, stepsFailed: 0, assertionsPassed: 0, assertionsFailed: 0 },
};

function mockResponse(body: string, headers: Record<string, string> = {}, status = 200) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, {
    status,
    headers: { "content-type": "application/json", ...headers },
  })));
}

function oversizedBody(payload: unknown, limit: number): string {
  return JSON.stringify({ ...(payload as Record<string, unknown>), padding: "x".repeat(limit) });
}

async function expectApiError(promise: Promise<unknown>, code: string): Promise<ApiError> {
  const error = await promise.catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(ApiError);
  if (!(error instanceof ApiError)) throw new Error("Expected ApiError");
  expect(error.code).toBe(code);
  return error;
}

afterEach(() => vi.unstubAllGlobals());

describe("bounded frontend API responses (#609)", () => {
  it("rejects an oversized catalogue body while streaming", async () => {
    mockResponse(oversizedBody({ items: [scenario] }, MAX_CATALOGUE_RESPONSE_BYTES));
    const error = await expectApiError(listScenarios(), "RESPONSE_TOO_LARGE");
    expect(error.message).toContain("catalogue");
    expect(error.message).toContain("1 MiB");
  });

  it("rejects an oversized run body while streaming", async () => {
    mockResponse(oversizedBody(report, MAX_RUN_RESPONSE_BYTES));
    await expectApiError(getRun("run-123"), "RESPONSE_TOO_LARGE");
  });

  it("rejects an oversized report body while streaming", async () => {
    mockResponse(oversizedBody(report, MAX_REPORT_RESPONSE_BYTES));
    await expectApiError(downloadReport("run-123"), "RESPONSE_TOO_LARGE");
  });

  it("rejects an oversized body before reading when content-length exceeds the limit", async () => {
    mockResponse("{}", { "content-length": String(MAX_CATALOGUE_RESPONSE_BYTES + 1) });
    await expectApiError(listScenarios(), "RESPONSE_TOO_LARGE");

    mockResponse("{}", { "content-length": String(MAX_RUN_RESPONSE_BYTES + 1) });
    await expectApiError(getRun("run-123"), "RESPONSE_TOO_LARGE");

    mockResponse("{}", { "content-length": String(MAX_REPORT_RESPONSE_BYTES + 1) });
    await expectApiError(downloadReport("run-123"), "RESPONSE_TOO_LARGE");
  });

  it("rejects truncated catalogue, run, and report bodies as invalid responses", async () => {
    mockResponse('{"items": [');
    await expectApiError(listScenarios(), "INVALID_RESPONSE");

    mockResponse('{"id": "run-123", ', undefined, 200);
    await expectApiError(getRun("run-123"), "INVALID_RESPONSE");

    mockResponse('{"id": "run-123", ', undefined, 200);
    await expectApiError(downloadReport("run-123"), "INVALID_RESPONSE");
  });

  it("still accepts valid small catalogue, run, and report bodies", async () => {
    mockResponse(JSON.stringify({ items: [scenario] }));
    await expect(listScenarios()).resolves.toEqual([scenario]);

    mockResponse(JSON.stringify(report));
    await expect(getRun("run-123")).resolves.toMatchObject({ id: "run-123", status: "passed" });

    mockResponse(JSON.stringify(report));
    await expect(downloadReport("run-123")).resolves.toMatchObject({ id: "run-123", status: "passed" });
  });
});
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DELETE,
  GET,
  HEAD,
  MAX_PROXY_BODY_BYTES,
  OPTIONS,
  PATCH,
  POST,
  PUT,
  isAllowedPath,
} from "./route";

afterEach(() => vi.unstubAllGlobals());

describe("backend proxy report downloads", () => {
  it("allows only the exact report route", () => {
    expect(isAllowedPath(["api", "v1", "runs", "run-123", "report"], "GET")).toBe(true);
    expect(isAllowedPath(["api", "v1", "runs", "run-123", "report", "extra"], "GET")).toBe(false);
    expect(isAllowedPath(["api", "v1", "runs", "run-123", "delete"], "GET")).toBe(false);
  });

  it("allows only history and exact-version scenario reads", () => {
    expect(isAllowedPath(["api", "v1", "scenarios", "xlm-payment", "versions"], "GET")).toBe(true);
    expect(isAllowedPath(["api", "v1", "scenarios", "xlm-payment", "versions", "2"], "GET")).toBe(true);
    expect(isAllowedPath(["api", "v1", "scenarios", "xlm-payment", "versions", "2", "export"], "GET")).toBe(false);
    expect(isAllowedPath(["api", "v1", "scenarios", "xlm-payment", "versions", "2"], "POST")).toBe(false);
  });

  it("forwards the attachment filename from the backend", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"status":"passed"}', {
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-disposition": "attachment; filename=esure-run-run-123.json",
      },
    })));

    const response = await GET(
      new NextRequest("http://localhost/api/backend/api/v1/runs/run-123/report"),
      { params: Promise.resolve({ path: ["api", "v1", "runs", "run-123", "report"] }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe("attachment; filename=esure-run-run-123.json");
  });

  it("forwards retry headers from the backend on report download", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"status":"passed"}', {
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-disposition": "attachment; filename=esure-run-run-123.json",
        "retry-after": "30",
        "x-retry-count": "2",
      },
    })));

    const response = await GET(
      new NextRequest("http://localhost/api/backend/api/v1/runs/run-123/report"),
      { params: Promise.resolve({ path: ["api", "v1", "runs", "run-123", "report"] }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(response.headers.get("x-retry-count")).toBe("2");
  });
});

describe("backend proxy run creation", () => {
  it("forwards idempotency and retry headers to the backend on POST", async () => {
    const fetchMock = vi.fn(async () => new Response('{"runId":"run-123"}', {
      status: 201,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new NextRequest("http://localhost/api/backend/api/v1/runs", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "idem-abc-123",
          "x-retry-count": "1",
          "retry-after": "15",
        },
        body: JSON.stringify({ scenario: "primary" }),
      }),
      { params: Promise.resolve({ path: ["api", "v1", "runs"] }) },
    );

    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("idempotency-key")).toBe("idem-abc-123");
    expect(headers.get("x-retry-count")).toBe("1");
    expect(headers.get("retry-after")).toBe("15");
  });

  it("forwards retry headers from the backend on POST run creation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"runId":"run-123"}', {
      status: 201,
      headers: {
        "content-type": "application/json",
        "retry-after": "20",
        "x-retry-count": "3",
      },
    })));

    const response = await POST(
      new NextRequest("http://localhost/api/backend/api/v1/runs", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "idem-abc-123",
        },
        body: JSON.stringify({ scenario: "primary" }),
      }),
      { params: Promise.resolve({ path: ["api", "v1", "runs"] }) },
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("retry-after")).toBe("20");
    expect(response.headers.get("x-retry-count")).toBe("3");
  });
});

describe("backend proxy denial paths", () => {
  const encodedSeparatorCases: { label: string; method: "GET" | "POST"; path: string[]; url: string }[] = [
    {
      label: "lowercase %2f separator in run id",
      method: "GET",
      path: ["api", "v1", "runs", "run-123%2freport"],
      url: "http://localhost/api/backend/api/v1/runs/run-123%2freport",
    },
    {
      label: "uppercase %2F separator in scenario id",
      method: "GET",
      path: ["api", "v1", "scenarios", "xlm-payment%2Fversions"],
      url: "http://localhost/api/backend/api/v1/scenarios/xlm-payment%2Fversions",
    },
    {
      label: "lowercase %5c backslash in run id",
      method: "GET",
      path: ["api", "v1", "runs", "run-123%5creport"],
      url: "http://localhost/api/backend/api/v1/runs/run-123%5creport",
    },
    {
      label: "uppercase %5C backslash in POST path",
      method: "POST",
      path: ["api", "v1", "runs%5Cadmin"],
      url: "http://localhost/api/backend/api/v1/runs%5Cadmin",
    },
    {
      label: "double-encoded %252f separator",
      method: "GET",
      path: ["api", "v1", "runs", "run-123%252fadmin"],
      url: "http://localhost/api/backend/api/v1/runs/run-123%252fadmin",
    },
    {
      label: "encoded dot-dot %2e%2e segment",
      method: "GET",
      path: ["api", "v1", "runs", "%2e%2e", "scenarios"],
      url: "http://localhost/api/backend/api/v1/runs/%2e%2e/scenarios",
    },
    {
      label: "encoded null byte %00 in segment",
      method: "GET",
      path: ["api", "v1", "runs", "run-123%00"],
      url: "http://localhost/api/backend/api/v1/runs/run-123%00",
    },
    {
      label: "literal slash inside path segment",
      method: "GET",
      path: ["api", "v1", "runs", "run-123/report"],
      url: "http://localhost/api/backend/api/v1/runs/run-123/report",
    },
    {
      label: "literal backslash inside path segment",
      method: "GET",
      path: ["api", "v1", "runs", "run-123\\report"],
      url: "http://localhost/api/backend/api/v1/runs/run-123/report",
    },
    {
      label: "raw URL encoded separator despite clean params",
      method: "GET",
      path: ["api", "v1", "runs", "run-123"],
      url: "http://localhost/api/backend/api/v1/runs/run-123%2freport",
    },
  ];

  it.each(encodedSeparatorCases)(
    "denies encoded separator ($label) without upstream fetch",
    async ({ method, path, url }) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const handler = method === "GET" ? GET : POST;
      const request = method === "POST"
        ? new NextRequest(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scenarioId: "xlm-payment" }),
        })
        : new NextRequest(url, { method: "GET" });

      const response = await handler(request, { params: Promise.resolve({ path }) });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "PROXY_ROUTE_DENIED", message: "Route is not available." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  const traversalAndUnknownPathCases: { label: string; method: "GET" | "POST"; path: string[] }[] = [
    { label: "parent directory traversal ..", method: "GET", path: [".."] },
    { label: "leading traversal to health", method: "GET", path: ["..", "health"] },
    { label: "nested parent traversal", method: "GET", path: ["api", "v1", "runs", "..", "scenarios"] },
    { label: "current directory segment .", method: "GET", path: ["api", "v1", "runs", "."] },
    { label: "empty path array", method: "GET", path: [] },
    { label: "empty segment", method: "GET", path: [""] },
    { label: "unknown top-level route", method: "GET", path: ["metrics"] },
    { label: "unknown nested api route", method: "GET", path: ["api", "v1", "admin"] },
    { label: "extra nested segment after health", method: "GET", path: ["health", "ready"] },
    { label: "extra nested segment after report", method: "GET", path: ["api", "v1", "runs", "run-123", "report", "extra"] },
    { label: "unknown run sub-resource", method: "GET", path: ["api", "v1", "runs", "run-123", "cancel"] },
    { label: "zero scenario version", method: "GET", path: ["api", "v1", "scenarios", "xlm-payment", "versions", "0"] },
    { label: "leading-zero scenario version", method: "GET", path: ["api", "v1", "scenarios", "xlm-payment", "versions", "01"] },
    { label: "non-numeric scenario version", method: "GET", path: ["api", "v1", "scenarios", "xlm-payment", "versions", "latest"] },
    { label: "unknown scenario version sub-resource", method: "GET", path: ["api", "v1", "scenarios", "xlm-payment", "versions", "2", "export"] },
    { label: "POST to unknown definitions route", method: "POST", path: ["api", "v1", "runs", "definitions"] },
    { label: "POST with traversal segment", method: "POST", path: ["api", "v1", "..", "runs"] },
  ];

  it.each(traversalAndUnknownPathCases)(
    "denies traversal or unknown path ($label) without upstream fetch",
    async ({ method, path }) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      expect(isAllowedPath(path, method)).toBe(false);

      const handler = method === "GET" ? GET : POST;
      const url = "http://localhost/api/backend/denied";
      const request = method === "POST"
        ? new NextRequest(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scenarioId: "xlm-payment" }),
        })
        : new NextRequest(url, { method: "GET" });

      const response = await handler(request, { params: Promise.resolve({ path }) });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "PROXY_ROUTE_DENIED", message: "Route is not available." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  const unsupportedVerbHandlers = [
    { verb: "PUT", handler: PUT },
    { verb: "PATCH", handler: PATCH },
    { verb: "DELETE", handler: DELETE },
    { verb: "OPTIONS", handler: OPTIONS },
    { verb: "HEAD", handler: HEAD },
  ] as const;

  it.each(unsupportedVerbHandlers)(
    "denies unsupported HTTP verb $verb with 405 and no upstream fetch",
    async ({ verb, handler }) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      expect(isAllowedPath(["api", "v1", "runs"], verb)).toBe(false);
      expect(isAllowedPath(["api", "v1", "scenarios"], verb)).toBe(false);
      expect(isAllowedPath(["health"], verb)).toBe(false);

      const response = await handler();

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("GET, POST");
      expect(await response.json()).toEqual({
        error: { code: "METHOD_NOT_ALLOWED", message: "Method is not allowed." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("denies mismatched request verb passed to GET or POST handler without upstream fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const deleteReq = new NextRequest("http://localhost/api/backend/api/v1/runs", { method: "DELETE" });
    const getResponse = await GET(deleteReq, { params: Promise.resolve({ path: ["api", "v1", "scenarios"] }) });
    const postResponse = await POST(deleteReq, { params: Promise.resolve({ path: ["api", "v1", "runs"] }) });

    expect(getResponse.status).toBe(405);
    expect(postResponse.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const disallowedMethodForRouteCases: { label: string; method: "GET" | "POST"; path: string[] }[] = [
    { label: "GET on POST-only runs collection", method: "GET", path: ["api", "v1", "runs"] },
    { label: "POST on GET-only health", method: "POST", path: ["health"] },
    { label: "POST on GET-only scenarios list", method: "POST", path: ["api", "v1", "scenarios"] },
    { label: "POST on GET-only scenario detail", method: "POST", path: ["api", "v1", "scenarios", "xlm-payment"] },
    { label: "POST on GET-only scenario versions", method: "POST", path: ["api", "v1", "scenarios", "xlm-payment", "versions"] },
    { label: "POST on GET-only scenario exact version", method: "POST", path: ["api", "v1", "scenarios", "xlm-payment", "versions", "2"] },
    { label: "POST on GET-only run detail", method: "POST", path: ["api", "v1", "runs", "run-123"] },
    { label: "POST on GET-only run report", method: "POST", path: ["api", "v1", "runs", "run-123", "report"] },
  ];

  it.each(disallowedMethodForRouteCases)(
    "denies disallowed method for route ($label) without upstream fetch",
    async ({ method, path }) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      expect(isAllowedPath(path, method)).toBe(false);

      const handler = method === "GET" ? GET : POST;
      const url = `http://localhost/api/backend/${path.join("/")}`;
      const request = method === "POST"
        ? new NextRequest(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scenarioId: "xlm-payment" }),
        })
        : new NextRequest(url, { method: "GET" });

      const response = await handler(request, { params: Promise.resolve({ path }) });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "PROXY_ROUTE_DENIED", message: "Route is not available." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  const disallowedContentTypeCases: { label: string; contentType?: string }[] = [
    { label: "missing content-type header", contentType: undefined },
    { label: "empty content-type header", contentType: "" },
    { label: "text/plain", contentType: "text/plain" },
    { label: "text/html", contentType: "text/html; charset=utf-8" },
    { label: "application/x-www-form-urlencoded", contentType: "application/x-www-form-urlencoded" },
    { label: "multipart/form-data", contentType: "multipart/form-data; boundary=----esure" },
    { label: "application/octet-stream", contentType: "application/octet-stream" },
    { label: "application/yaml", contentType: "application/yaml" },
    { label: "application/xml", contentType: "application/xml" },
  ];

  it.each(disallowedContentTypeCases)(
    "denies disallowed content type ($label) with 415 and no upstream fetch",
    async ({ contentType }) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const headers: Record<string, string> = {};
      if (contentType !== undefined) {
        headers["content-type"] = contentType;
      }

      const response = await POST(
        new NextRequest("http://localhost/api/backend/api/v1/runs", {
          method: "POST",
          headers,
          body: JSON.stringify({ scenarioId: "xlm-payment" }),
        }),
        { params: Promise.resolve({ path: ["api", "v1", "runs"] }) },
      );

      expect(response.status).toBe(415);
      expect(await response.json()).toEqual({
        error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "The request content type is not supported." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("allows application/json with charset parameter on POST", async () => {
    const fetchMock = vi.fn(async () => new Response('{"runId":"run-123"}', {
      status: 201,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      new NextRequest("http://localhost/api/backend/api/v1/runs", {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ scenarioId: "xlm-payment" }),
      }),
      { params: Promise.resolve({ path: ["api", "v1", "runs"] }) },
    );

    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  const oversizedBodyCases: { label: string; body: string; contentLength?: string }[] = [
    {
      label: "ASCII body 1 byte over limit",
      body: "a".repeat(MAX_PROXY_BODY_BYTES + 1),
    },
    {
      label: "multi-byte UTF-8 body exceeding byte limit",
      body: "é".repeat(Math.floor(MAX_PROXY_BODY_BYTES / 2) + 1),
    },
    {
      label: "declared content-length header exceeding limit",
      body: JSON.stringify({ scenarioId: "xlm-payment" }),
      contentLength: String(MAX_PROXY_BODY_BYTES + 1),
    },
  ];

  it.each(oversizedBodyCases)(
    "denies oversized body ($label) with 413 and no upstream fetch",
    async ({ body, contentLength }) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const headers: Record<string, string> = { "content-type": "application/json" };
      if (contentLength !== undefined) {
        headers["content-length"] = contentLength;
      }

      const response = await POST(
        new NextRequest("http://localhost/api/backend/api/v1/runs", {
          method: "POST",
          headers,
          body,
        }),
        { params: Promise.resolve({ path: ["api", "v1", "runs"] }) },
      );

      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({
        error: { code: "PAYLOAD_TOO_LARGE", message: "The request body exceeded the allowed size." },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("allows a POST body at the exact byte limit", async () => {
    const fetchMock = vi.fn(async () => new Response('{"runId":"run-123"}', {
      status: 201,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const prefix = '{"scenarioId":"xlm-payment","pad":"';
    const suffix = '"}';
    const padLength = MAX_PROXY_BODY_BYTES - prefix.length - suffix.length;
    const exactBody = `${prefix}${"a".repeat(padLength)}${suffix}`;

    const response = await POST(
      new NextRequest("http://localhost/api/backend/api/v1/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: exactBody,
      }),
      { params: Promise.resolve({ path: ["api", "v1", "runs"] }) },
    );

    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
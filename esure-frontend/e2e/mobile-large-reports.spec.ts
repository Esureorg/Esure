import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, devices, type Page } from "@playwright/test";
import type { RunReport } from "../src/lib/api";

// Issue #603: Add mobile browser coverage for large reports.
//
// Runs a mobile viewport journey against a report with long identifiers and a
// bounded number of rows, asserting there is no horizontal overflow and that
// controls remain reachable. Bounded maximum rows keep the assertion stable.
//
// Backend is mocked (page.route + a tiny local server) so the suite stays
// offline and Testnet-free.

const MAX_ROWS = 25;

const longId = "issued-asset-payment-with-a-very-long-identifier-for-mobile-testing-0001";

const makeReport = (): RunReport => ({
  id: "run-mobile-large",
  scenarioId: longId,
  scenarioVersion: 1,
  scenarioSchemaVersion: 1,
  scenarioContentHash: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  network: "testnet",
  status: "failed",
  createdAt: "2026-09-08T11:00:00.000Z",
  completedAt: "2026-09-08T11:01:00.000Z",
  steps: Array.from({ length: MAX_ROWS }, (_, i) => ({
    id: `step-${i}`,
    type: i % 2 === 0 ? "payment" : "changeTrust",
    status: i % 3 === 0 ? "failed" : "passed",
    message: `Step ${i} with a long human-readable description that must wrap within the mobile viewport width for the large report coverage test.`,
    transactionHash: `txhash${String(i).padStart(8, "0")}`,
    ledger: 1_000_000 + i,
  })),
  assertions: Array.from({ length: MAX_ROWS }, (_, i) => ({
    type: i % 2 === 0 ? "balanceChangedBy" : "trustlineExists",
    status: i % 4 === 0 ? "failed" : "passed",
    message: `Assertion ${i} with a long message that must remain reachable and wrap on mobile.`,
    expected: { value: `expected-${i}` },
    actual: { value: `actual-${i}` },
    step: `step-${i}`,
  })),
  summary: {
    stepsPassed: MAX_ROWS - 2,
    stepsFailed: 2,
    assertionsPassed: MAX_ROWS - 3,
    assertionsFailed: 3,
  },
});

async function startMockBackend(): Promise<{ server: Server; close: () => Promise<void> }> {
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const method = request.method ?? "GET";
    const path = request.url ?? "/";
    const sendJson = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (method === "GET" && path === "/api/v1/scenarios") {
      sendJson(200, { items: [{ id: longId, version: 1, name: "Large Mobile Report", description: "Long identifiers and bounded rows for mobile coverage.", contentHash: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }] });
      return;
    }
    if (method === "POST" && path === "/api/v1/runs") {
      sendJson(201, { id: "run-mobile-large", status: "running" });
      return;
    }
    if (method === "GET" && path === "/api/v1/runs/run-mobile-large") {
      sendJson(200, { success: true, data: makeReport() });
      return;
    }
    if (method === "GET" && path === "/api/v1/runs/run-mobile-large/report") {
      sendJson(200, makeReport());
      return;
    }
    sendJson(404, { error: { code: "NOT_FOUND", message: `Unexpected: ${method} ${path}` } });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  return { server, close: () => new Promise((resolveClose) => server.close(() => resolveClose())) };
}

test.use({ ...devices["Pixel 7"] });

test.describe("Mobile browser coverage for large reports (issue #603)", () => {
  let backend: Awaited<ReturnType<typeof startMockBackend>>;

  test.beforeAll(async () => {
    backend = await startMockBackend();
  });

  test.afterAll(async () => {
    await backend.close();
  });

  test("renders a large report without horizontal overflow and with reachable controls", async ({ page }) => {
    await page.route("**/api/backend/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^\/api\/backend/, "");
      const method = route.request().method();

      if (method === "GET" && path === "/api/v1/scenarios") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [{ id: longId, version: 1, name: "Large Mobile Report", description: "Long identifiers and bounded rows for mobile coverage.", contentHash: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }] }) });
        return;
      }
      if (method === "POST" && path === "/api/v1/runs") {
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "run-mobile-large", status: "running" }) });
        return;
      }
      if (method === "GET" && path === "/api/v1/runs/run-mobile-large") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: makeReport() }) });
        return;
      }
      if (method === "GET" && path === "/api/v1/runs/run-mobile-large/report") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(makeReport()) });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const start = page.locator("button:has-text(/Start|Run/)").first();
    if (await start.isVisible().catch(() => false)) {
      await start.click();
    }

    // Wait for the large report to render (bounded rows).
    await expect(page.locator(".report-meta")).toContainText("run-mobile-large", { timeout: 15_000 });

    // No horizontal overflow at the document level.
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      return doc.scrollWidth - doc.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(1);

    // Long identifiers must wrap and not push content off-screen.
    const report = page.locator(".report-grid, .timeline-card").first();
    const reportBox = await report.boundingBox();
    expect(reportBox).not.toBeNull();
    if (reportBox) {
      expect(reportBox.x).toBeGreaterThanOrEqual(0);
      expect(reportBox.x + reportBox.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }

    // Bounded maximum rows: we render at most MAX_ROWS step rows (plus any
    // assertion rows), so the report stays bounded.
    const stepRows = page.locator(".report-row").count();
    expect(stepRows).toBeLessThanOrEqual(MAX_ROWS * 2 + 5);

    // Controls remain reachable (interactive elements are focusable/hittable).
    const printButton = page.locator(".print-button");
    if (await printButton.count().catch(() => 0)) {
      await printButton.first().scrollIntoViewIfNeeded();
      await expect(printButton.first()).toBeVisible();
    }

    // The long scenario identifier is present (wrapping allowed).
    await expect(page.locator(".report-meta")).toContainText(longId.slice(0, 24));
  });
});
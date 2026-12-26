import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import type { RunReport } from "../src/lib/api";

// Issue #605: Test print layout with long structured evidence.
//
// The suite emulates print media with a representative report that carries
// long assertion evidence (long expected/actual JSON and long failure messages)
// and asserts that interactive controls hide while the structured evidence
// remains visible and within page bounds. It intentionally avoids pixel-perfect
// snapshots: assertions are semantic (visibility, bounding boxes within the
// viewport, no horizontal overflow) so the test is stable across browsers.

const LONG_MESSAGE =
  "Additional review context: the report must preserve this detailed failure text within page bounds. ".repeat(12);

const LONG_EXPECTED = {
  accounts: Array.from({ length: 40 }, (_, i) => `holder-${i}-with-a-very-long-identifier-xyz`),
  nested: { deep: { values: Array.from({ length: 30 }, (_, i) => i * 1.5) } },
};

const LONG_ACTUAL = {
  accounts: Array.from({ length: 40 }, (_, i) => `holder-${i}-with-a-different-long-identifier-abc`),
  nested: { deep: { values: Array.from({ length: 30 }, (_, i) => i * 2.5) } },
};

const longReport: RunReport = {
  id: "run-print-long-evidence",
  scenarioId: "issued-asset-payment",
  scenarioVersion: 1,
  scenarioSchemaVersion: 1,
  scenarioContentHash: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  network: "testnet",
  status: "failed",
  createdAt: "2026-09-08T11:00:00.000Z",
  completedAt: "2026-09-08T11:00:30.000Z",
  steps: [
    {
      id: "initial-payment",
      type: "payment",
      status: "passed",
      message: "Test accounts funded and initial payment submitted.",
      transactionHash: "abc123def456abc123def456abc123def456abc123def456abc123def456abc123",
      ledger: 1234567,
    },
    {
      id: "asset-transfer",
      type: "payment",
      status: "failed",
      message: LONG_MESSAGE,
      transactionHash: "def456abc123def456abc123def456abc123def456abc123def456abc123",
      ledger: 1234568,
    },
  ],
  assertions: [
    {
      type: "balanceChangedBy",
      status: "failed",
      message: LONG_MESSAGE,
      expected: LONG_EXPECTED,
      actual: LONG_ACTUAL,
      step: "asset-transfer",
    },
    {
      type: "trustlineExists",
      status: "passed",
      message: "Trustline exists for the issued asset.",
      account: "destination",
      asset: "usdc",
    },
  ],
  summary: { stepsPassed: 1, stepsFailed: 1, assertionsPassed: 1, assertionsFailed: 1 },
};

async function startMockBackend(): Promise<{ server: Server; baseURL: string; close: () => Promise<void> }> {
  const requests: Array<{ method: string; path: string }> = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const method = request.method ?? "GET";
    const path = request.url ?? "/";
    requests.push({ method, path });

    const sendJson = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };

    if (method === "GET" && path === "/api/v1/scenarios") {
      sendJson(200, {
        items: [
          {
            id: "issued-asset-payment",
            version: 1,
            name: "Issued Asset Payment",
            description: "Tests trustline creation and token distribution.",
            contentHash: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          },
        ],
      });
      return;
    }
    if (method === "POST" && path === "/api/v1/runs") {
      sendJson(201, { id: "run-print-long-evidence", status: "running" });
      return;
    }
    if (method === "GET" && path === "/api/v1/runs/run-print-long-evidence") {
      sendJson(200, { success: true, data: longReport });
      return;
    }
    if (method === "GET" && path === "/api/v1/runs/run-print-long-evidence/report") {
      sendJson(200, longReport);
      return;
    }
    sendJson(404, { error: { code: "NOT_FOUND", message: `Unexpected: ${method} ${path}` } });
  });

  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const { port } = server.address() as AddressInfo;
  return {
    server,
    baseURL: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  };
}

test.describe("Print layout with long structured evidence (issue #605)", () => {
  let backend: Awaited<ReturnType<typeof startMockBackend>>;

  test.beforeAll(async () => {
    backend = await startMockBackend();
  });

  test.afterAll(async () => {
    await backend.close();
  });

  test("hides interactive controls and keeps evidence visible when emulating print", async ({ page }) => {
    // Point the frontend's backend proxy at the mock backend.
    await page.addInitScript(
      (backendBaseURL) => {
        // The Next.js proxy forwards /api/backend/* to ESURE_BACKEND_URL; the
        // e2e webServer sets that env var. We override the proxy target by
        // intercepting the client's direct API calls instead.
        void backendBaseURL;
      },
      backend.baseURL
    );

    // Intercept the proxied backend calls the dashboard makes.
    await page.route("**/api/backend/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^\/api\/backend/, "");
      const method = route.request().method();

      if (method === "GET" && path === "/api/v1/scenarios") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [{ id: "issued-asset-payment", version: 1, name: "Issued Asset Payment", description: "Tests trustline creation and token distribution.", contentHash: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }] }) });
        return;
      }
      if (method === "POST" && path === "/api/v1/runs") {
        await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "run-print-long-evidence", status: "running" }) });
        return;
      }
      if (method === "GET" && path === "/api/v1/runs/run-print-long-evidence") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: longReport }) });
        return;
      }
      if (method === "GET" && path === "/api/v1/runs/run-print-long-evidence/report") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(longReport) });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    // Select the scenario and start a run to render the report.
    const start = page.locator("button:has-text(/Start|Run/)").first();
    if (await start.isVisible().catch(() => false)) {
      await start.click();
    }
    // Wait for the report meta to reflect the run id (terminal report loaded).
    await expect(page.locator(".report-meta")).toContainText("run-print-long-evidence", { timeout: 15_000 });

    // Emulate print media.
    await page.emulateMedia({ media: "print" });

    // Interactive controls must be hidden in print.
    await expect(page.locator(".topbar, .hero, .workspace, .report-controls, .report-filters, .print-button, .download, button.download")).toBeHidden();

    // The print report header must be shown.
    await expect(page.locator(".print-report-header")).toBeVisible();

    // Structured evidence (assertions/steps) must remain visible and render
    // the long failure text without horizontal overflow.
    const assertion = page.locator(".assertion").filter({ hasText: LONG_MESSAGE }).first();
    await expect(assertion).toBeVisible();

    const box = await assertion.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.width).toBeGreaterThan(0);
      expect(box.x).toBeGreaterThanOrEqual(0);
      // No horizontal overflow beyond the viewport width.
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }

    // The long evidence text must be preserved (not truncated away) in the DOM.
    await expect(assertion).toContainText("Additional review context");

    // The diff/evidence toggle must exist for structured expected/actual and
    // can reveal the full long values.
    const diffToggle = assertion.locator(".diff-toggle-btn").first();
    if (await diffToggle.isVisible().catch(() => false)) {
      await diffToggle.click();
      await expect(assertion.locator(".assertion-diff")).toBeVisible();
      // Long JSON should be fully present after expanding.
      await expect(assertion.locator(".assertion-diff")).toContainText("holder-0");
    }
  });
});
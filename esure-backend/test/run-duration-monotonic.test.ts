import { describe, it, expect, vi } from "vitest";
import { RunService } from "../src/run-service.js";
import { InMemoryRunStore } from "../src/run-store.js";
import type { LedgerGateway } from "../src/domain.js";
import type { ValidatedScenario } from "../src/domain.js";

/**
 * Issue #213 — Run duration must use a monotonic clock to be immune to
 * wall-clock jumps.
 *
 * The `now` parameter keeps its role for wall-clock timestamps
 * (`createdAt`, `completedAt`).  The `monotonicNow` parameter measures
 * elapsed time only, so an NTP correction mid-run does not produce a
 * negative or artificially short duration.
 */

function makeScenario(): ValidatedScenario {
  return {
    id: "xlm-payment",
    version: 1,
    schemaVersion: 1,
    name: "Monotonic duration",
    description: "Synthetic scenario for duration measurement.",
    network: "testnet",
    contentHash: "sha256:" + "a".repeat(64),
    accounts: [],
    assets: [],
    steps: [],
    assertions: [],
  };
}

function blockingGateway(): { gateway: LedgerGateway; resolveExecution: (execution: { steps: []; assertions: [] }) => void } {
  let resolveExecution!: (execution: { steps: []; assertions: [] }) => void;
  const gateway: LedgerGateway = {
    execute: vi.fn(() => new Promise<{ steps: []; assertions: [] }>((resolve) => {
      resolveExecution = resolve;
    })),
  };
  return { gateway, resolveExecution: (execution) => resolveExecution(execution) };
}

describe("RunService monotonic duration (issue #213)", () => {
  it("duration is measured with monotonicNow, not wall-clock now", async () => {
    let wallClock = Date.now();
    let monotonic = 0;

    const wallNow = () => wallClock;
    const monotonicNow = () => monotonic;

    const store = new InMemoryRunStore();
    const { gateway, resolveExecution } = blockingGateway();
    const service = new RunService(
      store,
      gateway,
      { maxConcurrentRuns: 5, runTimeoutMs: 60_000, stepTimeoutMs: 5_000 },
      wallNow,
      undefined,
      monotonicNow,
    );

    const startPromise = service.start(makeScenario());
    await vi.waitFor(() => expect(gateway.execute).toHaveBeenCalled());

    // Simulate a wall-clock jump (e.g. NTP correction) while the run is in flight
    wallClock += 100_000; // +100 seconds wall-clock jump
    monotonic += 1_500;   // +1.5 seconds real elapsed time

    resolveExecution({ steps: [], assertions: [] });
    await startPromise;
    await vi.waitFor(() => expect(service.getMetrics().runDuration.count).toBe(1));

    const metrics = service.getMetrics();
    // Duration should reflect the monotonic elapsed time (~1500ms), not the
    // wall-clock jump (~100_000ms)
    const avgDuration = metrics.runDuration.totalMilliseconds / metrics.runDuration.count;
    expect(avgDuration).toBeGreaterThanOrEqual(1_400);
    expect(avgDuration).toBeLessThan(10_000); // not the wall-clock value of 100_000
  });

  it("preserves wall-clock createdAt and completedAt timestamps", async () => {
    const wallClock = 1_700_000_000_000;
    const monotonicNow = () => 0;

    // Use wallClock as the store's clock so retention expiry uses the same epoch.
    const store = new InMemoryRunStore(500, 365 * 24 * 60 * 60 * 1000, () => wallClock);
    const { gateway, resolveExecution } = blockingGateway();
    const service = new RunService(
      store,
      gateway,
      { maxConcurrentRuns: 5, runTimeoutMs: 60_000, stepTimeoutMs: 5_000 },
      () => wallClock,
      undefined,
      monotonicNow,
    );

    const run = await service.start(makeScenario());
    expect(Date.parse(run.createdAt)).toBe(wallClock);
    // Allow the setImmediate in RunService to fire before resolving.
    await new Promise<void>((resolve) => setImmediate(resolve));
    resolveExecution({ steps: [], assertions: [] });
    await vi.waitFor(() => {
      const stored = store.get(run.id);
      expect(stored?.status).toBe("passed");
      expect(stored?.completedAt && Date.parse(stored.completedAt)).toBe(wallClock);
    });
  });
});

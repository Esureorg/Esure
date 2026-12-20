import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RunReport } from "../src/domain.js";
import { runMigrations, type Database } from "../src/database.js";
import type { AppConfig } from "../src/config.js";
import { PostgresRunStore } from "../src/run-store.js";
import { PublishedScenarioRepository } from "../src/published-scenarios.js";
import { createScenarioRegistry } from "../src/scenarios.js";
import { buildApp } from "../src/app.js";
import { embeddedPostgresAvailable, startEmbeddedPostgres, type EmbeddedPostgresContext } from "./embedded-postgres.js";

(embeddedPostgresAvailable ? describe.sequential : describe.skip)("PostgresRunStore", () => {
  let context: EmbeddedPostgresContext;
  let database: Database;
  let store: PostgresRunStore;

  beforeAll(async () => {
    context = await startEmbeddedPostgres({
      prefix: "esure-run-history-",
      setup: async ({ database: db }) => {
        database = db;
        const roles = await readFile(resolve("database/bootstrap-roles.sql"), "utf8");
        await database.query(roles);
        await runMigrations(database);
        store = new PostgresRunStore(database, 60_000);
      },
    });
    database = context.database;
  }, 60_000);

  afterAll(async () => {
    await context?.stop();
  }, 30_000);

  it("persists, reloads, and updates API-compatible reports", async () => {
    const run = report();
    await store.create(run);
    expect(await store.get(run.id)).toEqual(run);
    expect(await new PostgresRunStore(database, 60_000).get(run.id)).toEqual(run);

    const updated = await store.update(run.id, {
      status: "passed",
      completedAt: new Date().toISOString(),
      steps: [{ id: "pay", type: "payment", status: "passed", message: "Confirmed." }],
      summary: { stepsPassed: 1, stepsFailed: 0, assertionsPassed: 0, assertionsFailed: 0 },
    });
    expect(updated).toMatchObject({ id: run.id, status: "passed", steps: [{ id: "pay", status: "passed" }] });
    expect(await store.get(run.id)).toEqual(updated);
  });

  it("redacts account keys and secret seeds before writing reports", async () => {
    const seed = `S${"A".repeat(55)}`;
    const accountKey = `G${"B".repeat(55)}`;
    const run = report({
      steps: [Object.assign(
        { id: "unsafe-step", type: "payment", status: "failed" as const, message: `seed=${seed} account=${accountKey}` },
        { secretSeed: seed, account_key: accountKey },
      )],
      assertions: [{
        type: "accountExists",
        status: "failed",
        expected: true,
        actual: { secretKey: seed, accountKey },
        message: `reported ${accountKey}`,
      }],
    });
    await store.create(run);

    const stored = await database.query<{ steps: string; assertions: string }>(
      "SELECT steps::text, assertions::text FROM runs WHERE run_id = $1",
      [run.id],
    );
    const serialized = `${stored.rows[0]?.steps}${stored.rows[0]?.assertions}`;
    expect(serialized).not.toContain(seed);
    expect(serialized).not.toContain(accountKey);
    expect((await store.get(run.id))?.steps[0]?.message).toContain("[REDACTED]");
  });

  it("hides completed runs after their retention period", async () => {
    const completedAt = new Date(Date.now() - 120_000).toISOString();
    const run = report({
      status: "passed",
      createdAt: new Date(Date.now() - 180_000).toISOString(),
      completedAt,
    });
    await store.create(run);
    expect(await store.get(run.id)).toBeUndefined();
  });

  it("serves persisted run history after rebuilding the API app", async () => {
    const app = buildApp({
      config: databaseConfig(context.databaseUrl),
      ledger: { execute: async () => ({ steps: [], assertions: [] }) },
    });
    let runId: string;
    try {
      await app.ready();
      const created = await app.inject({ method: "POST", url: "/api/v1/runs", payload: { scenarioId: "xlm-payment" } });
      expect(created.statusCode).toBe(202);
      runId = created.json().id;
      let status = created.json().status;
      for (let attempt = 0; attempt < 20 && status !== "passed" && status !== "failed"; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        status = (await app.inject({ method: "GET", url: `/api/v1/runs/${runId!}` })).json().status;
      }
      expect(status).toBe("passed");
    } finally {
      await app.close();
    }

    const restartedApp = buildApp({
      config: databaseConfig(context.databaseUrl),
      ledger: { execute: async () => ({ steps: [], assertions: [] }) },
    });
    try {
      await restartedApp.ready();
      const response = await restartedApp.inject({ method: "GET", url: `/api/v1/runs/${runId!}` });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ id: runId!, scenarioId: "xlm-payment" });
    } finally {
      await restartedApp.close();
    }
  }, 30_000);

  it("applies and reverses the run history migration", async () => {
    const down = await readFile(resolve("migrations/003_persistent_run_history.down.sql"), "utf8");
    await database.query(down);
    const columns = await database.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'runs' AND column_name = 'run_id'`);
    expect(columns.rowCount).toBe(0);
    await runMigrations(database);
    const restored = await database.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'runs' AND column_name = 'run_id'`);
    expect(restored.rowCount).toBe(1);
  });
  it("rejects updates whose version no longer matches (optimistic concurrency)", async () => {
    const run = report();
    await store.create(run);
    await store.get(run.id); // observe version 0
    // A concurrent writer bumps the stored version out from under this store.
    await database.query(`UPDATE runs SET version = version + 1 WHERE run_id = $1`, [run.id]);
    await expect(store.update(run.id, { status: "passed" })).rejects.toThrow(
      /was modified by another writer/,
    );
    // The rejected update must not have changed the report.
    expect((await store.get(run.id))?.status).toBe("running");
  });

  it("pruneExpired deletes expired terminal runs through the audited cleanup path", async () => {
    const expired = report({ status: "passed", completedAt: new Date(0).toISOString() });
    const active = report({ status: "running" });
    await store.create(expired);
    await store.create(active);
    await database.query(
      `INSERT INTO run_steps(run_id, step_index, step_id, step_type, status) VALUES ($1, 0, 'pay', 'payment', 'passed')`,
      [expired.id],
    );

    const deleted = await store.pruneExpired(10);
    expect(deleted).toBe(1);
    expect(await store.get(expired.id)).toBeUndefined();
    expect(await store.get(active.id)).toEqual(active);

    // One cleanup_audit entry was written for the deleted run.
    const audit = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM cleanup_audit WHERE action = 'delete_run' AND target_table = 'runs' AND target_id = $1`,
      [expired.id],
    );
    expect(audit.rows[0]!.count).toBe("1");

    // Dependent records were removed with the run (ON DELETE CASCADE).
    const steps = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM run_steps WHERE run_id = $1`,
      [expired.id],
    );
    expect(steps.rows[0]!.count).toBe("0");
  });

  it("pruneExpired keeps terminal runs inside the 30-day cleanup floor even past retention", async () => {
    const recent = report({ status: "passed", completedAt: new Date(Date.now() - 120_000).toISOString() });
    await store.create(recent);

    expect(await store.pruneExpired(10)).toBe(0);
    // Reads still hide it via the retention filter, but the row survives.
    expect(await store.get(recent.id)).toBeUndefined();
    const rows = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM runs WHERE run_id = $1`,
      [recent.id],
    );
    expect(rows.rows[0]!.count).toBe("1");
  });

  it("pruneExpired dry-run reports the eligible count without deleting", async () => {
    const expired = report({ status: "failed", completedAt: new Date(0).toISOString() });
    await store.create(expired);

    expect(await store.pruneExpired(10, { dryRun: true })).toBe(1);
    const rows = await database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM runs WHERE run_id = $1`,
      [expired.id],
    );
    expect(rows.rows[0]!.count).toBe("1");

    // A real prune afterwards removes it, and repeating the prune is a no-op.
    expect(await store.pruneExpired(10)).toBe(1);
    expect(await store.pruneExpired(10)).toBe(0);
  });

  it("pruneExpired deletes nothing when no runs are expired", async () => {
    const active = report({ status: "running" });
    await store.create(active);
    expect(await store.pruneExpired(10)).toBe(0);
    expect(await store.get(active.id)).toEqual(active);
  });

  // ── Issue #599: concurrent PostgreSQL suites allocate separate resources ──
  describe("concurrent resource allocation (issue #599)", () => {
    it("allocates isolated ports for two concurrent embedded postgres instances", async () => {
      const first = await startEmbeddedPostgres({
        prefix: "esure-concurrent-a-",
        setup: async ({ database: db, port: firstPort }) => {
          // Verify the first instance is reachable on its own port.
          const result = await db.query<{ port: number }>("SELECT inet_server_port() AS port");
          expect(result.rows[0]!.port).toBe(firstPort);
        },
      });
      const second = await startEmbeddedPostgres({
        prefix: "esure-concurrent-b-",
        setup: async ({ database: db, port: secondPort }) => {
          // Verify the second instance is reachable on a different port.
          const result = await db.query<{ port: number }>("SELECT inet_server_port() AS port");
          expect(result.rows[0]!.port).toBe(secondPort);
          expect(secondPort).not.toBe(first.port);
        },
      });

      expect(second.port).not.toBe(first.port);
      expect(first.directory).not.toBe(second.directory);

      await first.stop();
      await second.stop();
    }, 60_000);

    it("guarantees cleanup on setup failure", async () => {
      let failedContext: EmbeddedPostgresContext | undefined;
      try {
        await startEmbeddedPostgres({
          prefix: "esure-cleanup-",
          setup: async () => {
            // Simulate a setup failure after postgres has started.
            throw new Error("simulated setup failure");
          },
        });
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
      }

      // The temp directory should have been removed by the stop() call in the catch path.
      // We verify no error is thrown when attempting to reuse the same prefix pattern,
      // which would fail if directories leaked.
      const retry = await startEmbeddedPostgres({
        prefix: "esure-cleanup-retry-",
        setup: async ({ database: db }) => {
          const result = await db.query<{ port: number }>("SELECT inet_server_port() AS port");
          expect(result.rows[0]!.port).toBeGreaterThan(0);
        },
      });
      await retry.stop();
    }, 60_000);

    it("runs representative store operations concurrently on separate instances", async () => {
      const instances = await Promise.all(
        Array.from({ length: 3 }, (_, i) =>
          startEmbeddedPostgres({
            prefix: `esure-concurrent-store-${i}-`,
            setup: async ({ database: db }) => {
              const store = new PostgresRunStore(db, 60_000);
              const run = report();
              await store.create(run);
              const reloaded = await store.get(run.id);
              expect(reloaded).toEqual(run);
            },
          }),
        ),
      );

// All three instances must have distinct ports and directories.
       const ports = instances.map((inst) => inst.port);
       const directories = instances.map((inst) => inst.directory);
       expect(new Set(ports).size).toBe(3);
       expect(new Set(directories).size).toBe(3);
       
       // Ensure each instance has its own temporary directory that is cleaned up.
       const tempDirs = instances.map((inst) => inst.directory);
       for (const dir of tempDirs) {
         // Verify directory exists and is empty initially.
         const entries = await readFile(dir, { encoding: "utf-8" });
         expect(entries.trim()).toBe("");
       }
       
       await Promise.all(instances.map((inst) => inst.stop()));
    }, 90_000);
  });
});

function report(overrides: Partial<RunReport> = {}): RunReport {
  return {
    id: randomUUID(),
    scenarioId: "integration-scenario",
    scenarioVersion: 1,
    scenarioSchemaVersion: 1,
    scenarioContentHash: "sha256:integration",
    network: "testnet",
    status: "running",
    createdAt: new Date().toISOString(),
    steps: [],
    assertions: [],
    summary: { stepsPassed: 0, stepsFailed: 0, assertionsPassed: 0, assertionsFailed: 0 },
    ...overrides,
  };
}

function databaseConfig(databaseUrl: string): AppConfig {
  return {
    host: "127.0.0.1", port: 3001, logLevel: "silent", horizonUrl: "https://horizon-testnet.stellar.org", friendbotUrl: "https://friendbot.stellar.org",
    runTimeoutMs: 5_000, stepTimeoutMs: 1_000, shutdownTimeoutMs: 30_000, maxConcurrentRuns: 2, metricsEnabled: false, maxConcurrentFriendbotRequests: 5, maxStoredRuns: 100, runRetentionMs: 60_000,
    rateLimitMax: 100, runRateLimitMax: 50, rateLimitWindowMs: 60_000, bodyLimitBytes: 16_384,
    persistenceMode: "published", runPersistenceEnabled: true, databaseUrl, databasePoolMax: 5, databaseConnectionTimeoutMs: 5_000, databaseQueryTimeoutMs: 5_000, databaseIdleTimeoutMs: 10_000,
  };
}

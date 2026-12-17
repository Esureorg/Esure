import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectDoctorReport } from "../src/doctor.js";

const roots: string[] = [];

const manifests: Record<string, { name: string; version: string }> = {
  "esure-backend": { name: "@esure/backend", version: "0.1.0" },
  "esure-frontend": { name: "@esure/frontend", version: "0.1.0" },
  "esure-cli": { name: "@esure/cli", version: "0.1.0" },
};

async function createRepo(options: {
  lockfile?: unknown | null;
  nodeModules?: boolean;
  dist?: boolean;
  omitManifest?: string;
} = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "esure-doctor-"));
  roots.push(root);
  const workspaces = Object.keys(manifests);
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "esure-monorepo", private: true, workspaces }, null, 2));

  for (const [path, manifest] of Object.entries(manifests)) {
    if (options.omitManifest === path) continue;
    await mkdir(join(root, path), { recursive: true });
    await writeFile(join(root, path, "package.json"), JSON.stringify(manifest, null, 2));
  }

  if (options.nodeModules !== false) await mkdir(join(root, "node_modules"), { recursive: true });
  if (options.dist !== false) {
    await mkdir(join(root, "esure-cli", "dist"), { recursive: true });
    await writeFile(join(root, "esure-cli", "dist", "cli.js"), "");
  }
  if (options.lockfile !== null) {
    const lock = options.lockfile ?? {
      lockfileVersion: 3,
      packages: {
        "": { name: "esure-monorepo", version: "0.1.0" },
        ...Object.fromEntries(Object.entries(manifests).map(([path, manifest]) => [path, { name: manifest.name, version: manifest.version }])),
      },
    };
    await writeFile(join(root, "package-lock.json"), JSON.stringify(lock, null, 2));
  }
  return root;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("repository doctor (#587)", () => {
  it("reports a healthy multi-package checkout", async () => {
    const root = await createRepo();
    const report = await collectDoctorReport({ root, nodeVersion: "22.11.0" });
    expect(report.ok).toBe(true);
    expect(report.checks.every((check) => check.ok)).toBe(true);
    expect(report.checks.map((check) => check.label)).toEqual([
      "Node.js >= 20",
      "Package lockfile",
      "Workspace package manifests",
      "Installed dependencies",
      "CLI build artifact",
    ]);
  });

  it("rejects unsupported Node versions with repair guidance", async () => {
    const root = await createRepo();
    const report = await collectDoctorReport({ root, nodeVersion: "18.20.4" });
    const node = report.checks.find((check) => check.label === "Node.js >= 20");
    expect(node?.ok).toBe(false);
    expect(node?.detail).toBe("v18.20.4");
    expect(node?.hint).toContain("Node.js 20");
    expect(report.ok).toBe(false);
  });

  it("reports a missing lockfile with repair guidance", async () => {
    const root = await createRepo({ lockfile: null });
    const report = await collectDoctorReport({ root });
    const lockfile = report.checks.find((check) => check.label === "Package lockfile");
    expect(lockfile?.ok).toBe(false);
    expect(lockfile?.hint).toContain("npm install");
    expect(report.ok).toBe(false);
  });

  it("detects an out-of-sync npm lockfile", async () => {
    const root = await createRepo({
      lockfile: {
        lockfileVersion: 3,
        packages: {
          "": { name: "esure-monorepo", version: "0.1.0" },
          "esure-backend": { name: "@esure/backend", version: "0.1.0" },
          "esure-frontend": { name: "@esure/frontend", version: "0.1.0" },
          "esure-cli": { name: "@esure/cli", version: "0.2.0" },
        },
      },
    });
    const report = await collectDoctorReport({ root });
    const lockfile = report.checks.find((check) => check.label === "Package lockfile");
    expect(lockfile?.ok).toBe(false);
    expect(lockfile?.detail).toContain("out of sync: esure-cli");
    expect(lockfile?.hint).toContain("synchronize package-lock.json");
  });

  it("reports missing workspace manifests", async () => {
    const root = await createRepo({ omitManifest: "esure-frontend" });
    const report = await collectDoctorReport({ root });
    const workspaces = report.checks.find((check) => check.label === "Workspace package manifests");
    expect(workspaces?.ok).toBe(false);
    expect(workspaces?.hint).toContain("esure-frontend");
    expect(report.ok).toBe(false);
  });

  it("reports missing dependencies and build artifacts with repair guidance", async () => {
    const root = await createRepo({ nodeModules: false, dist: false });
    const report = await collectDoctorReport({ root });
    const installed = report.checks.find((check) => check.label === "Installed dependencies");
    const artifact = report.checks.find((check) => check.label === "CLI build artifact");
    expect(installed?.ok).toBe(false);
    expect(installed?.hint).toContain("npm install");
    expect(artifact?.ok).toBe(false);
    expect(artifact?.hint).toContain("build --workspace=esure-cli");
    expect(report.ok).toBe(false);
  });

  it("never includes secret environment values", async () => {
    vi.stubEnv("ESURE_DOCTOR_SECRET", "super-secret-value");
    const root = await createRepo();
    const report = await collectDoctorReport({ root });
    expect(JSON.stringify(report)).not.toContain("super-secret-value");
  });
});
import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export interface DoctorCheck {
  label: string;
  ok: boolean;
  detail?: string;
  hint?: string;
}

export interface DoctorReport {
  ok: boolean;
  checks: DoctorCheck[];
}

export interface DoctorOptions {
  root?: string;
  nodeVersion?: string;
}

const MIN_NODE_MAJOR = 20;
const WORKSPACES = ["esure-backend", "esure-frontend", "esure-cli"] as const;
const LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"] as const;

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

async function findWorkspaceRoot(start: string): Promise<string> {
  let directory = resolve(start);
  while (true) {
    const manifestPath = join(directory, "package.json");
    try {
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { workspaces?: unknown };
      const workspaces = stringArray(manifest.workspaces);
      if (workspaces.some((workspace) => (WORKSPACES as readonly string[]).includes(workspace))) {
        return directory;
      }
    } catch {
      // keep walking up
    }
    const parent = dirname(directory);
    if (parent === directory) return resolve(start);
    directory = parent;
  }
}

export async function collectDoctorReport(options: DoctorOptions = {}): Promise<DoctorReport> {
  const root = options.root ? resolve(options.root) : await findWorkspaceRoot(process.cwd());
  const nodeVersion = options.nodeVersion ?? process.versions.node;
  const checks: DoctorCheck[] = [];

  const nodeMajor = Number.parseInt(nodeVersion.split(".")[0] ?? "0", 10);
  const nodeOk = Number.isFinite(nodeMajor) && nodeMajor >= MIN_NODE_MAJOR;
  checks.push({
    label: "Node.js >= 20",
    ok: nodeOk,
    detail: `v${nodeVersion}`,
    ...(nodeOk ? {} : { hint: "Upgrade to Node.js 20 or newer (for example: nvm install 22 && nvm use 22)." }),
  });

  let lockfileName: string | undefined;
  for (const file of LOCKFILES) {
    if (await fileExists(join(root, file))) {
      lockfileName = file;
      break;
    }
  }
  if (!lockfileName) {
    checks.push({
      label: "Package lockfile",
      ok: false,
      detail: "not found",
      hint: "Run npm install at the repository root to create package-lock.json.",
    });
  } else if (lockfileName === "package-lock.json") {
    const lock = await readJsonFile(join(root, lockfileName)).catch(() => null);
    const rootPkg = await readJsonFile(join(root, "package.json")).catch(() => null);
    const declared = isRecord(rootPkg) ? stringArray(rootPkg.workspaces) : [];
    const lockPackages = isRecord(lock) && isRecord(lock.packages) ? (lock.packages as Record<string, unknown>) : {};
    const outOfSync: string[] = [];
    for (const workspacePath of declared) {
      const manifest = await readJsonFile(join(root, workspacePath, "package.json")).catch(() => null);
      const locked = lockPackages[workspacePath];
      if (!isRecord(manifest) || !isRecord(locked) || manifest.name !== locked.name || manifest.version !== locked.version) {
        outOfSync.push(workspacePath);
      }
    }
    checks.push({
      label: "Package lockfile",
      ok: outOfSync.length === 0,
      detail: `npm (${lockfileName})${outOfSync.length ? `; out of sync: ${outOfSync.join(", ")}` : ""}`,
      ...(outOfSync.length ? { hint: "Run npm install at the repository root to synchronize package-lock.json with package.json files." } : {}),
    });
  } else {
    const manager = lockfileName === "pnpm-lock.yaml" ? "pnpm" : "yarn";
    checks.push({
      label: "Package lockfile",
      ok: true,
      detail: `${manager} (${lockfileName}); consistency not verified`,
    });
  }

  const rootPkg = await readJsonFile(join(root, "package.json")).catch(() => null);
  const declaredWorkspaces = isRecord(rootPkg) ? stringArray(rootPkg.workspaces) : [];
  const missingManifests: string[] = [];
  for (const workspacePath of WORKSPACES) {
    if (!declaredWorkspaces.includes(workspacePath) || !(await fileExists(join(root, workspacePath, "package.json")))) {
      missingManifests.push(workspacePath);
    }
  }
  checks.push({
    label: "Workspace package manifests",
    ok: missingManifests.length === 0 && declaredWorkspaces.length > 0,
    detail: declaredWorkspaces.length > 0 ? `${declaredWorkspaces.length} declared workspace(s)` : "no workspaces field",
    ...(missingManifests.length
      ? { hint: `Ensure the root package.json declares ${WORKSPACES.join(", ")} and each has a package.json. Missing: ${missingManifests.join(", ")}. Run npm install at the repository root.` }
      : {}),
  });

  const installed = await fileExists(join(root, "node_modules"));
  checks.push({
    label: "Installed dependencies",
    ok: installed,
    detail: installed ? "node_modules present" : "node_modules not found",
    ...(installed ? {} : { hint: "Run npm install at the repository root." }),
  });

  const cliArtifact = await fileExists(join(root, "esure-cli", "dist", "cli.js"));
  checks.push({
    label: "CLI build artifact",
    ok: cliArtifact,
    detail: cliArtifact ? "esure-cli/dist/cli.js present" : "esure-cli/dist/cli.js not found",
    ...(cliArtifact ? {} : { hint: "Run npm run build --workspace=esure-cli." }),
  });

  return { ok: checks.every((check) => check.ok), checks };
}
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MONOREPO_PACKAGES = ["esure-backend", "esure-frontend", "esure-cli"];

export function checkPackageLockConsistency(packageDir) {
  const manifestPath = path.join(packageDir, "package.json");
  const lockPath = path.join(packageDir, "package-lock.json");

  if (!existsSync(manifestPath)) {
    return { ok: false, packageDir, errors: [`Missing package.json at ${manifestPath}`] };
  }
  if (!existsSync(lockPath)) {
    return { ok: false, packageDir, errors: [`Missing package-lock.json at ${lockPath}`] };
  }

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  const errors = [];

  if (lock.name !== manifest.name) {
    errors.push(`Package name mismatch: package.json="${manifest.name}" vs package-lock.json="${lock.name}"`);
  }
  if (lock.version !== manifest.version) {
    errors.push(`Package version mismatch: package.json="${manifest.version}" vs package-lock.json="${lock.version}"`);
  }

  const rootLockEntry = lock.packages?.[""];
  if (!rootLockEntry || typeof rootLockEntry !== "object") {
    errors.push("Missing root entry packages[\"\"] in package-lock.json");
    return { ok: false, packageDir, errors };
  }

  const sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  for (const section of sections) {
    const manifestDeps = manifest[section] ?? {};
    const lockDeps = rootLockEntry[section] ?? {};

    for (const [dep, spec] of Object.entries(manifestDeps)) {
      if (!(dep in lockDeps)) {
        errors.push(`Missing ${section}["${dep}"] (${spec}) in package-lock.json`);
      } else if (lockDeps[dep] !== spec) {
        errors.push(
          `Specifier mismatch for ${section}["${dep}"]: package.json="${spec}" vs package-lock.json="${lockDeps[dep]}"`
        );
      }
    }

    for (const dep of Object.keys(lockDeps)) {
      if (!(dep in manifestDeps)) {
        errors.push(`Stale ${section}["${dep}"] in package-lock.json not present in package.json`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    packageDir,
    name: manifest.name,
    errors,
  };
}

export function checkAllPackages(repoRoot, packages = MONOREPO_PACKAGES) {
  const results = packages.map((pkg) => checkPackageLockConsistency(path.join(repoRoot, pkg)));
  return {
    ok: results.every((r) => r.ok),
    results,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const dirIdx = args.indexOf("--dir");
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  if (dirIdx !== -1 && args[dirIdx + 1]) {
    const res = checkPackageLockConsistency(path.resolve(args[dirIdx + 1]));
    if (!res.ok) {
      console.error(`Lockfile consistency check failed for ${res.packageDir}:\n- ${res.errors.join("\n- ")}`);
      process.exitCode = 1;
    } else {
      console.log(`Lockfile consistency OK for ${res.name ?? res.packageDir}`);
    }
  } else {
    const summary = checkAllPackages(repoRoot);
    for (const res of summary.results) {
      if (!res.ok) {
        console.error(`Lockfile consistency check failed for ${res.packageDir}:\n- ${res.errors.join("\n- ")}`);
      } else {
        console.log(`Lockfile consistency OK for ${res.name ?? res.packageDir}`);
      }
    }
    if (!summary.ok) {
      process.exitCode = 1;
    }
  }
}

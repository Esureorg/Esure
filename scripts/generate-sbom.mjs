#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = resolve(__dirname, "..");

export const WORKSPACE_LOCKFILES = [
  { id: "esure-backend", lockfile: "esure-backend/package-lock.json" },
  { id: "esure-frontend", lockfile: "esure-frontend/package-lock.json" },
  { id: "esure-cli", lockfile: "esure-cli/package-lock.json" },
];

const HASH_ALGORITHMS = {
  sha512: "SHA-512",
  sha384: "SHA-384",
  sha256: "SHA-256",
  sha1: "SHA-1",
};

const FORBIDDEN_PATTERNS = [
  {
    name: "unix-local-path",
    regex: /\/(?:Users|home|root|tmp|var|etc|opt|mnt|Volumes|github\/workspace|__w|runner)\/[^\s"'<>]*/g,
  },
  {
    name: "windows-local-path",
    regex: /[A-Za-z]:(?:\\\\|\\)[^\s"'<>]+/g,
  },
  {
    name: "file-uri-or-parent-traversal",
    regex: /(?:file:\/\/|file:\.\.|"(?:\.\.\/|\.\.\\\\))/g,
  },
  {
    name: "github-token",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    name: "npm-token",
    regex: /\bnpm_[A-Za-z0-9]{20,}\b/g,
  },
  {
    name: "aws-access-key",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    name: "stellar-secret-key",
    regex: /\bS[A-Z2-7]{55}\b/g,
  },
  {
    name: "private-key-block",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    name: "url-embedded-credentials",
    regex: /https?:\/\/[^/\s:@"'<>]+:[^/\s@"'<>]+@/g,
  },
  {
    name: "auth-header-token",
    regex: /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/g,
  },
  {
    name: "secret-assignment",
    regex: /\b(?:API_KEY|AUTH_TOKEN|ACCESS_TOKEN|PRIVATE_KEY|SECRET_KEY|DATABASE_URL|POSTGRES_PASSWORD)\s*[:=]\s*["']?[^\s"',}]{6,}/g,
  },
];

function splitPackageName(fullName) {
  if (fullName.startsWith("@") && fullName.includes("/")) {
    const slashIndex = fullName.indexOf("/");
    return {
      group: fullName.slice(0, slashIndex),
      name: fullName.slice(slashIndex + 1),
    };
  }
  return { group: undefined, name: fullName };
}

function buildNpmPurl(fullName, version) {
  const { group, name } = splitPackageName(fullName);
  const encodedName = group
    ? `${encodeURIComponent(group)}/${encodeURIComponent(name)}`
    : encodeURIComponent(name);
  return `pkg:npm/${encodedName}@${encodeURIComponent(version)}`;
}

function extractNameFromLockPath(lockPath) {
  const marker = "node_modules/";
  const lastIndex = lockPath.lastIndexOf(marker);
  if (lastIndex === -1) {
    return null;
  }
  return lockPath.slice(lastIndex + marker.length) || null;
}

function parseIntegrityHashes(integrity) {
  if (typeof integrity !== "string" || integrity.trim() === "") {
    return [];
  }
  const hashes = [];
  for (const token of integrity.trim().split(/\s+/)) {
    const dashIndex = token.indexOf("-");
    if (dashIndex === -1) continue;
    const rawAlg = token.slice(0, dashIndex).toLowerCase();
    const b64 = token.slice(dashIndex + 1);
    const alg = HASH_ALGORITHMS[rawAlg];
    if (!alg || !b64) continue;
    const content = Buffer.from(b64, "base64").toString("hex");
    if (content) {
      hashes.push({ alg, content });
    }
  }
  return hashes;
}

function deterministicUuid(seed) {
  const hex = createHash("sha256").update(seed).digest("hex");
  const versionNibble = "5";
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `${versionNibble}${hex.slice(13, 16)}`,
    `${variantNibble}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

function normalizeComponent({ fullName, version, license, integrity, optional, dev }) {
  const { group, name } = splitPackageName(fullName);
  const purl = buildNpmPurl(fullName, version);
  const component = {
    type: "library",
    "bom-ref": purl,
    ...(group ? { group } : {}),
    name,
    version,
    scope: optional ? "optional" : "required",
    purl,
  };

  const hashes = parseIntegrityHashes(integrity);
  if (hashes.length > 0) {
    component.hashes = hashes;
  }

  if (typeof license === "string" && license.trim() !== "") {
    component.licenses = [{ expression: license.trim() }];
  }

  if (dev) {
    component.properties = [{ name: "esure:dependency-scope", value: "dev" }];
  }

  return component;
}

function mergeComponent(existing, incoming) {
  if (incoming.scope === "required") {
    existing.scope = "required";
  }
  if (!existing.hashes && incoming.hashes) {
    existing.hashes = incoming.hashes;
  }
  if (!existing.licenses && incoming.licenses) {
    existing.licenses = incoming.licenses;
  }
  const existingIsDev = existing.properties?.some(
    (p) => p.name === "esure:dependency-scope" && p.value === "dev"
  );
  const incomingIsDev = incoming.properties?.some(
    (p) => p.name === "esure:dependency-scope" && p.value === "dev"
  );
  if (existingIsDev && !incomingIsDev) {
    delete existing.properties;
  }
}

export function generateCycloneDxFromLockfile(lockfileData, fallbackName = "unknown") {
  if (!lockfileData || typeof lockfileData !== "object") {
    throw new Error("Lockfile content must be a JSON object");
  }
  if (typeof lockfileData.lockfileVersion !== "number" || lockfileData.lockfileVersion < 2) {
    throw new Error(
      `Unsupported lockfileVersion: ${String(lockfileData.lockfileVersion)} (expected >= 2)`
    );
  }
  if (!lockfileData.packages || typeof lockfileData.packages !== "object") {
    throw new Error("Lockfile is missing a packages map");
  }

  const rootEntry = lockfileData.packages[""] ?? {};
  const rootFullName = rootEntry.name || lockfileData.name || fallbackName;
  const rootVersion = rootEntry.version || lockfileData.version || "0.0.0";
  const { group: rootGroup, name: rootName } = splitPackageName(rootFullName);
  const rootPurl = buildNpmPurl(rootFullName, rootVersion);

  const componentMap = new Map();
  const refsByFullName = new Map();

  for (const [lockPath, meta] of Object.entries(lockfileData.packages)) {
    if (lockPath === "" || !meta || typeof meta !== "object") continue;
    if (meta.link === true) continue;

    const fullName = meta.name || extractNameFromLockPath(lockPath);
    const version = meta.version;
    if (!fullName || !version) continue;

    const component = normalizeComponent({
      fullName,
      version,
      license: meta.license,
      integrity: meta.integrity,
      optional: Boolean(meta.optional),
      dev: Boolean(meta.dev),
    });

    const ref = component["bom-ref"];
    if (componentMap.has(ref)) {
      mergeComponent(componentMap.get(ref), component);
    } else {
      componentMap.set(ref, component);
    }

    if (!refsByFullName.has(fullName)) {
      refsByFullName.set(fullName, new Set());
    }
    refsByFullName.get(fullName).add(ref);
  }

  const components = [...componentMap.values()].sort((a, b) =>
    a["bom-ref"].localeCompare(b["bom-ref"])
  );

  const directDepNames = new Set([
    ...Object.keys(rootEntry.dependencies ?? {}),
    ...Object.keys(rootEntry.optionalDependencies ?? {}),
    ...Object.keys(rootEntry.devDependencies ?? {}),
  ]);

  const rootDependsOn = new Set();
  for (const depName of directDepNames) {
    const refs = refsByFullName.get(depName);
    if (!refs) continue;
    for (const ref of refs) {
      rootDependsOn.add(ref);
    }
  }

  const dependencies = [
    {
      ref: rootPurl,
      dependsOn: [...rootDependsOn].sort(),
    },
  ];

  const serialNumber = `urn:uuid:${deterministicUuid(
    JSON.stringify({ rootPurl, refs: components.map((c) => c["bom-ref"]) })
  )}`;

  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber,
    version: 1,
    metadata: {
      tools: {
        components: [
          {
            type: "application",
            name: "esure-sbom-generator",
            version: "1.0.0",
          },
        ],
      },
      component: {
        type: "application",
        "bom-ref": rootPurl,
        ...(rootGroup ? { group: rootGroup } : {}),
        name: rootName,
        version: rootVersion,
        purl: rootPurl,
      },
    },
    components,
    dependencies,
  };
}

export function mergeCycloneDxBoms(boms, rootMeta) {
  const { group, name } = splitPackageName(rootMeta.name);
  const rootPurl = buildNpmPurl(rootMeta.name, rootMeta.version);
  const componentMap = new Map();
  const rootDependsOn = new Set();

  for (const bom of boms) {
    const subRoot = bom.metadata?.component;
    if (subRoot?.["bom-ref"]) {
      rootDependsOn.add(subRoot["bom-ref"]);
      if (!componentMap.has(subRoot["bom-ref"])) {
        componentMap.set(subRoot["bom-ref"], {
          type: "application",
          "bom-ref": subRoot["bom-ref"],
          ...(subRoot.group ? { group: subRoot.group } : {}),
          name: subRoot.name,
          version: subRoot.version,
          purl: subRoot.purl,
        });
      }
    }

    for (const component of bom.components ?? []) {
      const ref = component["bom-ref"];
      const clone = structuredClone(component);
      if (componentMap.has(ref)) {
        mergeComponent(componentMap.get(ref), clone);
      } else {
        componentMap.set(ref, clone);
      }
    }
  }

  const components = [...componentMap.values()].sort((a, b) =>
    a["bom-ref"].localeCompare(b["bom-ref"])
  );

  const dependencies = [
    {
      ref: rootPurl,
      dependsOn: [...rootDependsOn].sort(),
    },
    ...boms
      .flatMap((bom) => bom.dependencies ?? [])
      .sort((a, b) => a.ref.localeCompare(b.ref)),
  ];

  const serialNumber = `urn:uuid:${deterministicUuid(
    JSON.stringify({ rootPurl, refs: components.map((c) => c["bom-ref"]) })
  )}`;

  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber,
    version: 1,
    metadata: {
      tools: {
        components: [
          {
            type: "application",
            name: "esure-sbom-generator",
            version: "1.0.0",
          },
        ],
      },
      component: {
        type: "application",
        "bom-ref": rootPurl,
        ...(group ? { group } : {}),
        name,
        version: rootMeta.version,
        purl: rootPurl,
      },
    },
    components,
    dependencies,
  };
}

export function verifySbomSanitized(serializedJson, label = "sbom") {
  const findings = [];
  for (const { name, regex } of FORBIDDEN_PATTERNS) {
    regex.lastIndex = 0;
    const match = regex.exec(serializedJson);
    if (match) {
      findings.push({
        rule: name,
        label,
        sample: match[0].slice(0, 64),
      });
    }
  }
  return findings;
}

export function generateMonorepoSboms({
  repoRoot = DEFAULT_REPO_ROOT,
  outDir = resolve(repoRoot, "sbom-artifacts"),
  verify = true,
} = {}) {
  const rootPkg = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8"));
  mkdirSync(outDir, { recursive: true });

  const workspaceBoms = [];
  const writtenFiles = [];

  for (const workspace of WORKSPACE_LOCKFILES) {
    const lockfilePath = resolve(repoRoot, workspace.lockfile);
    const lockfileData = JSON.parse(readFileSync(lockfilePath, "utf8"));
    const bom = generateCycloneDxFromLockfile(lockfileData, workspace.id);
    workspaceBoms.push(bom);

    const fileName = `${workspace.id}.cdx.json`;
    const serialized = `${JSON.stringify(bom, null, 2)}\n`;
    if (verify) {
      const findings = verifySbomSanitized(serialized, fileName);
      if (findings.length > 0) {
        throw new Error(
          `SBOM sanitization check failed for ${fileName}: ${findings
            .map((f) => `${f.rule} (${f.sample})`)
            .join(", ")}`
        );
      }
    }

    const outPath = resolve(outDir, fileName);
    writeFileSync(outPath, serialized, "utf8");
    writtenFiles.push({
      fileName,
      path: outPath,
      componentCount: bom.components.length,
      sha256: createHash("sha256").update(serialized).digest("hex"),
    });
  }

  const monorepoBom = mergeCycloneDxBoms(workspaceBoms, {
    name: rootPkg.name || "esure-monorepo",
    version: rootPkg.version || "0.1.0",
  });
  const monorepoFileName = "esure-monorepo.cdx.json";
  const monorepoSerialized = `${JSON.stringify(monorepoBom, null, 2)}\n`;

  if (verify) {
    const findings = verifySbomSanitized(monorepoSerialized, monorepoFileName);
    if (findings.length > 0) {
      throw new Error(
        `SBOM sanitization check failed for ${monorepoFileName}: ${findings
          .map((f) => `${f.rule} (${f.sample})`)
          .join(", ")}`
      );
    }
  }

  const monorepoOutPath = resolve(outDir, monorepoFileName);
  writeFileSync(monorepoOutPath, monorepoSerialized, "utf8");
  writtenFiles.push({
    fileName: monorepoFileName,
    path: monorepoOutPath,
    componentCount: monorepoBom.components.length,
    sha256: createHash("sha256").update(monorepoSerialized).digest("hex"),
  });

  const checksumLines = writtenFiles
    .slice()
    .sort((a, b) => a.fileName.localeCompare(b.fileName))
    .map((entry) => `${entry.sha256}  ${entry.fileName}`)
    .join("\n");
  const checksumPath = resolve(outDir, "SHA256SUMS.txt");
  writeFileSync(checksumPath, `${checksumLines}\n`, "utf8");

  return {
    outDir,
    files: writtenFiles,
    checksumPath,
  };
}

function parseCliArgs(argv) {
  const options = {
    repoRoot: DEFAULT_REPO_ROOT,
    outDir: resolve(DEFAULT_REPO_ROOT, "sbom-artifacts"),
    verify: true,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out-dir" && argv[i + 1]) {
      options.outDir = resolve(process.cwd(), argv[++i]);
    } else if (arg === "--repo-root" && argv[i + 1]) {
      options.repoRoot = resolve(process.cwd(), argv[++i]);
    } else if (arg === "--verify") {
      options.verify = true;
    } else if (arg === "--no-verify") {
      options.verify = false;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    const result = generateMonorepoSboms(options);
    for (const file of result.files) {
      console.log(`✓ Generated ${file.fileName} (${file.componentCount} components)`);
    }
    console.log("✓ Generated SHA256SUMS.txt");
    if (options.verify) {
      console.log("✓ Verified no local paths or secrets appear in generated SBOMs");
    }
    process.exit(0);
  } catch (error) {
    console.error(`✗ SBOM generation failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

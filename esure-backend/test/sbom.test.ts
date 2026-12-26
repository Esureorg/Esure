import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  generateCycloneDxFromLockfile,
  generateMonorepoSboms,
  mergeCycloneDxBoms,
  verifySbomSanitized,
} from "../../scripts/generate-sbom.mjs";

const repoRoot = resolve(process.cwd(), "..");

describe("SBOM generator (CycloneDX 1.5)", () => {
  it("generates deterministic, sanitized CycloneDX 1.5 SBOMs and checksums for all monorepo lockfiles", () => {
    const outDirA = mkdtempSync(join(tmpdir(), "esure-sbom-a-"));
    const outDirB = mkdtempSync(join(tmpdir(), "esure-sbom-b-"));

    try {
      const firstRun = generateMonorepoSboms({ repoRoot, outDir: outDirA, verify: true });
      const secondRun = generateMonorepoSboms({ repoRoot, outDir: outDirB, verify: true });

      const expectedFiles = [
        "esure-backend.cdx.json",
        "esure-frontend.cdx.json",
        "esure-cli.cdx.json",
        "esure-monorepo.cdx.json",
      ];

      expect(firstRun.files.map((f) => f.fileName)).toEqual(expectedFiles);
      expect(secondRun.files.map((f) => f.sha256)).toEqual(
        firstRun.files.map((f) => f.sha256)
      );

      for (const file of firstRun.files) {
        const raw = readFileSync(file.path, "utf8");
        expect(verifySbomSanitized(raw, file.fileName)).toEqual([]);

        const bom = JSON.parse(raw);
        expect(bom.bomFormat).toBe("CycloneDX");
        expect(bom.specVersion).toBe("1.5");
        expect(bom.version).toBe(1);
        expect(bom.serialNumber).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
        expect(bom.metadata?.component?.purl).toMatch(/^pkg:npm\//);
        expect(Array.isArray(bom.components)).toBe(true);
        expect(bom.components.length).toBeGreaterThan(0);

        const refs: string[] = bom.components.map((c: { "bom-ref": string }) => c["bom-ref"]);
        const sortedRefs = [...refs].sort((a, b) => a.localeCompare(b));
        expect(refs).toEqual(sortedRefs);
        expect(new Set(refs).size).toBe(refs.length);
      }

      const checksums = readFileSync(firstRun.checksumPath, "utf8").trim().split("\n");
      expect(checksums).toHaveLength(expectedFiles.length);
      for (const line of checksums) {
        const [expectedHash, fileName] = line.split("  ");
        expect(fileName).toBeDefined();
        const content = readFileSync(join(outDirA, fileName!), "utf8");
        const actualHash = createHash("sha256").update(content).digest("hex");
        expect(actualHash).toBe(expectedHash);
      }
    } finally {
      rmSync(outDirA, { recursive: true, force: true });
      rmSync(outDirB, { recursive: true, force: true });
    }
  });

  it("normalizes scoped packages, integrity hashes, licenses, and local workspace links without leaking paths", () => {
    const sampleLockfile = {
      name: "@esure/cli",
      version: "0.1.0",
      lockfileVersion: 3,
      packages: {
        "": {
          name: "@esure/cli",
          version: "0.1.0",
          dependencies: {
            "@esure/backend": "file:../esure-backend",
            yaml: "^2.9.0",
          },
        },
        "../esure-backend": {
          name: "@esure/backend",
          version: "0.1.0",
        },
        "node_modules/@esure/backend": {
          resolved: "../esure-backend",
          link: true,
        },
        "node_modules/yaml": {
          version: "2.9.0",
          resolved: "https://registry.npmjs.org/yaml/-/yaml-2.9.0.tgz",
          integrity: `sha512-${Buffer.from("abcd", "utf8").toString("base64")}`,
          license: "ISC",
        },
      },
    };

    const bom = generateCycloneDxFromLockfile(sampleLockfile);
    const serialized = JSON.stringify(bom, null, 2);

    expect(verifySbomSanitized(serialized, "sample")).toEqual([]);
    expect(serialized).not.toContain("../esure-backend");
    expect(serialized).not.toContain("file:");

    const backendComp = bom.components.find((c: { name: string }) => c.name === "backend");
    expect(backendComp).toMatchObject({
      group: "@esure",
      name: "backend",
      version: "0.1.0",
      purl: "pkg:npm/%40esure/backend@0.1.0",
    });

    const yamlComp = bom.components.find((c: { name: string }) => c.name === "yaml");
    expect(yamlComp).toMatchObject({
      name: "yaml",
      version: "2.9.0",
      purl: "pkg:npm/yaml@2.9.0",
      hashes: [{ alg: "SHA-512", content: Buffer.from("abcd", "utf8").toString("hex") }],
      licenses: [{ expression: "ISC" }],
    });
  });

  it("merges workspace BOMs without duplicating shared dependencies", () => {
    const bomA = generateCycloneDxFromLockfile({
      name: "@esure/a",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": { name: "@esure/a", version: "1.0.0", dependencies: { yaml: "^2.9.0" } },
        "node_modules/yaml": { version: "2.9.0", license: "ISC", dev: true },
      },
    });
    const bomB = generateCycloneDxFromLockfile({
      name: "@esure/b",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": { name: "@esure/b", version: "1.0.0", dependencies: { yaml: "^2.9.0" } },
        "node_modules/yaml": { version: "2.9.0", license: "ISC", dev: false },
      },
    });

    const merged = mergeCycloneDxBoms([bomA, bomB], { name: "esure-monorepo", version: "0.1.0" });
    const yamlMatches = merged.components.filter((c) => c.name === "yaml");
    expect(yamlMatches).toHaveLength(1);
    expect(yamlMatches[0]?.properties).toBeUndefined();
  });

  it("runs as a standalone CLI script and writes verified artifacts", () => {
    const outDir = mkdtempSync(join(tmpdir(), "esure-sbom-cli-"));
    try {
      const stdout = execFileSync(
        process.execPath,
        [resolve(repoRoot, "scripts/generate-sbom.mjs"), "--out-dir", outDir, "--verify"],
        { cwd: repoRoot, encoding: "utf8" }
      );
      expect(stdout).toContain("esure-monorepo.cdx.json");
      expect(stdout).toContain("Verified no local paths or secrets appear");
      expect(existsSync(join(outDir, "esure-monorepo.cdx.json"))).toBe(true);
      expect(existsSync(join(outDir, "SHA256SUMS.txt"))).toBe(true);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("rejects unsupported lockfile versions", () => {
    expect(() =>
      generateCycloneDxFromLockfile({ lockfileVersion: 1, packages: {} })
    ).toThrow(/Unsupported lockfileVersion/);
  });

  it("detects leaked local filesystem paths and secrets in SBOM content", () => {
    const cases: Array<{ label: string; payload: string; expectedRule: string }> = [
      {
        label: "unix home path",
        payload: '{"path": "/Users/alice/projects/esure"}',
        expectedRule: "unix-local-path",
      },
      {
        label: "github runner path",
        payload: '{"path": "/github/workspace/esure-backend"}',
        expectedRule: "unix-local-path",
      },
      {
        label: "windows path",
        payload: '{"path": "C:\\\\Users\\\\alice\\\\Esure"}',
        expectedRule: "windows-local-path",
      },
      {
        label: "relative parent path",
        payload: '{"resolved": "../esure-backend"}',
        expectedRule: "file-uri-or-parent-traversal",
      },
      {
        label: "file URI",
        payload: '{"resolved": "file:///tmp/secret.tgz"}',
        expectedRule: "file-uri-or-parent-traversal",
      },
      {
        label: "github personal access token",
        payload: '{"token": "ghp_1234567890abcdefghij1234567890abcd"}',
        expectedRule: "github-token",
      },
      {
        label: "npm token",
        payload: '{"token": "npm_1234567890abcdefghijklmnop"}',
        expectedRule: "npm-token",
      },
      {
        label: "stellar secret key",
        payload: '{"seed": "SBGWSG6BTNCKCOB3DIFBGCVMUPQFYPA2G4O34RMTB343OYPXU5DJDVMN"}',
        expectedRule: "stellar-secret-key",
      },
      {
        label: "embedded url credentials",
        payload: '{"resolved": "https://user:supersecret@registry.example.com/pkg.tgz"}',
        expectedRule: "url-embedded-credentials",
      },
      {
        label: "private key block",
        payload: '{"key": "-----BEGIN RSA PRIVATE KEY-----"}',
        expectedRule: "private-key-block",
      },
    ];

    for (const testCase of cases) {
      const findings = verifySbomSanitized(testCase.payload, testCase.label);
      expect(findings.length, `expected finding for ${testCase.label}`).toBeGreaterThan(0);
      expect(findings.map((f: { rule: string }) => f.rule)).toContain(testCase.expectedRule);
    }
  });
});

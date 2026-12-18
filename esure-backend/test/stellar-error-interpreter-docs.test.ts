import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("Stellar error interpretation process documentation (#552)", () => {
  it("documents authoritative lookup, retryability evidence, suggestion style, and unit coverage", () => {
    const apiDocPath = path.resolve(import.meta.dirname, "..", "..", "esure-docs", "API.md");
    const content = readFileSync(apiDocPath, "utf8");

    expect(content).toContain("## Adding Stellar Error Interpretations");
    expect(content).toContain("Authoritative Code Lookup");
    expect(content).toContain("Retryability Evidence");
    expect(content).toContain("Explanation and Suggestion Style");
    expect(content).toContain("Required Unit Coverage");
    expect(content).toContain("stellar-error-interpreter.ts");
    expect(content).toContain("Testnet");
  });
});

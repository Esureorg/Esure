import { describe, expect, it } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import type { ScenarioDefinition } from "../src/domain.js";
import { canonicalJson, contentHash, parseScenario, prepareScenario } from "../src/scenario-loader.js";
import { validateScenarioDefinition } from "../src/scenario-schema.js";
import { createScenarioRegistry } from "../src/scenarios.js";

/**
 * Export round-trip coverage (issue #116): a canonical definition must survive
 * JSON and YAML serialization without changing its validated shape or content
 * hash, and the recomputed hash of a re-parsed export must match the original.
 * These checks are pure: they exercise the same validation and canonicalization
 * path the published catalogue export endpoint uses.
 */

function versionedDefinition(): ScenarioDefinition {
  return {
    schemaVersion: 1,
    id: "export-round-trip",
    version: 3,
    name: "Export round trip",
    description: "Verify canonical exports re-validate to the same content hash.",
    network: "testnet",
    accounts: [
      { id: "issuer", generate: true, fund: true },
      { id: "recipient", generate: true, fund: true },
    ],
    assets: [
      { id: "xlm", type: "native" },
      { id: "test", type: "issued", code: "TEST", issuer: "issuer" },
    ],
    steps: [
      { id: "create-trustline", type: "changeTrust", account: "recipient", asset: "test", limit: "1000" },
      { id: "pay", type: "payment", from: "issuer", to: "recipient", asset: "test", amount: "25.5" },
    ],
    assertions: [
      { type: "trustlineExists", account: "recipient", asset: "test" },
      { type: "balanceEquals", account: "recipient", asset: "test", amount: "25.5" },
    ],
  };
}

describe("canonical export round trips", () => {
  it("JSON export re-validates to the same definition and content hash", () => {
    const prepared = prepareScenario(versionedDefinition());
    // Strip the runtime-only `contentHash` field before re-serializing — it
    // is not part of Schema v1 and would cause additionalProperties rejection.
    const { contentHash: _hash, ...definition } = prepared;
    const exported = JSON.stringify(definition);
    const revalidated = parseScenario(exported, "json");
    expect(revalidated.contentHash).toBe(prepared.contentHash);
    expect(revalidated.id).toBe(prepared.id);
    expect(revalidated.version).toBe(prepared.version);
  });

  it("YAML export re-validates to the same content hash as the JSON export", () => {
    const prepared = prepareScenario(versionedDefinition());
    const { contentHash: _hash, ...definition } = prepared;
    const exported = stringifyYaml(definition, { sortMapEntries: true });
    const revalidated = parseScenario(exported, "yaml");
    expect(revalidated.contentHash).toBe(prepared.contentHash);
    expect(canonicalJson(revalidated)).toBe(canonicalJson(prepareScenario(versionedDefinition())));
  });

  it("hash equivalence holds for every bundled fixture across JSON and YAML encodings", () => {
    for (const id of ["xlm-payment", "path-payment", "authorized-trustline-clawback", "offer-self-crossing"]) {
      const scenario = prepareScenarioById(id);
      const { contentHash: _hash, ...definition } = scenario;
      const json = parseScenario(JSON.stringify(definition), "json");
      const yaml = parseScenario(stringifyYaml(definition, { sortMapEntries: true }), "yaml");
      expect(yaml.contentHash).toBe(json.contentHash);
      expect(json.contentHash).toBe(scenario.contentHash);
    }
  });

  it("changing a definition body changes the content hash, but reordering keys does not", () => {
    const base = versionedDefinition();
    const reordered = Object.fromEntries(Object.entries(base).reverse()) as unknown as ScenarioDefinition;
    expect(contentHash(reordered)).toBe(contentHash(base));

    const changed: ScenarioDefinition = { ...base, description: `${base.description} changed` };
    expect(contentHash(changed)).not.toBe(contentHash(base));
    expect(() => validateScenarioDefinition(changed)).not.toThrow();
  });
});

let registrySingleton: ReturnType<typeof createScenarioRegistry> | undefined;
function prepareScenarioById(id: string) {
  registrySingleton ??= createScenarioRegistry();
  const scenario = registrySingleton.find(id);
  if (!scenario) throw new Error(`fixture ${id} is not bundled`);
  return scenario;
}

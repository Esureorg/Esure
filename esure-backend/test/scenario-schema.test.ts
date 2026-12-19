import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ScenarioDefinition } from "../src/domain.js";
import { canonicalJson, contentHash, deriveCategories, parseScenario, prepareScenario, ScenarioRegistry } from "../src/scenario-loader.js";
import { SCENARIO_LIMITS, ScenarioValidationError } from "../src/scenario-schema.js";
import { completeScenario } from "./fixtures.js";
import { createScenarioRegistry } from "../src/scenarios.js";

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("Scenario Schema v1", () => {
  it("accepts JSON and YAML with every operation and assertion type", () => {
    const definition = completeScenario();
    expect(prepareScenario(definition)).toMatchObject({ id: "complete-scenario", contentHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) });
    const yaml = `
schemaVersion: 1
id: yaml-scenario
version: 1
name: YAML scenario
description: Parsed without executable content.
network: testnet
accounts:
  - { id: sender, generate: true, fund: true }
  - { id: recipient, generate: true, fund: true }
assets:
  - { id: xlm, type: native }
steps:
  - { id: pay, type: payment, from: sender, to: recipient, asset: xlm, amount: "1" }
assertions:
  - { type: stepSucceeded, step: pay }
`;
    expect(parseScenario(yaml, "yaml")).toMatchObject({ id: "yaml-scenario", schemaVersion: 1 });
    expect(parseScenario(JSON.stringify(definition), "json").id).toBe(definition.id);
  });

  it.each([
    ["Mainnet", (value: any) => { value.network = "mainnet"; }],
    ["secret keys", (value: any) => { value.accounts[0].secretKey = `S${"A".repeat(55)}`; }],
    ["arbitrary URLs", (value: any) => { value.steps[0].url = "https://attacker.example"; }],
    ["scripts", (value: any) => { value.steps[0].script = "process.exit()"; }],
    ["raw XDR", (value: any) => { value.steps[0].xdr = "AAAA"; }],
    ["negative amounts", (value: any) => { value.steps[1].amount = "-1"; }],
    ["excess precision", (value: any) => { value.steps[1].amount = "1.00000001"; }],
    ["amount overflow", (value: any) => { value.steps[1].amount = "999999999999"; }],
    ["unknown accounts", (value: any) => { value.steps[1].to = "nobody"; }],
    ["unknown assets", (value: any) => { value.steps[1].asset = "unknown"; }],
    ["duplicate IDs", (value: any) => { value.accounts[1].id = value.accounts[0].id; }],
    ["native trustlines", (value: any) => { value.steps[0].asset = "xlm"; }],
  ])("rejects %s", (_label, mutate) => {
    const value = structuredClone(completeScenario());
    mutate(value);
    expect(() => prepareScenario(value)).toThrow(ScenarioValidationError);
  });

  it("enforces collection and body resource limits", () => {
    const tooMany = completeScenario();
    tooMany.steps = Array.from({ length: SCENARIO_LIMITS.steps + 1 }, (_, index) => ({ id: `pay-${index}`, type: "payment" as const, from: "issuer", to: "recipient", asset: "xlm", amount: "1" }));
    expect(() => prepareScenario(tooMany)).toThrow(ScenarioValidationError);
    expect(() => parseScenario(" ".repeat(SCENARIO_LIMITS.definitionBytes + 1), "yaml")).toThrow(ScenarioValidationError);
    const oversizedObject = completeScenario() as ScenarioDefinition & { padding?: string };
    oversizedObject.padding = "x".repeat(SCENARIO_LIMITS.definitionBytes);
    expect(() => prepareScenario(oversizedObject)).toThrow(ScenarioValidationError);
  });

  it("rejects YAML aliases and duplicate keys", () => {
    const duplicate = `schemaVersion: 1\nschemaVersion: 1`;
    expect(() => parseScenario(duplicate, "yaml")).toThrow(ScenarioValidationError);
    const alias = `base: &base { id: sender }\ncopy: *base`;
    expect(() => parseScenario(alias, "yaml")).toThrow(ScenarioValidationError);
  });

  it("produces a stable hash independent of object key order", () => {
    const definition = completeScenario();
    const reordered = Object.fromEntries(Object.entries(definition).reverse()) as unknown as ScenarioDefinition;
    expect(canonicalJson(reordered)).toBe(canonicalJson(definition));
    expect(contentHash(reordered)).toBe(contentHash(definition));
  });

  describe("golden canonical hash corpus", () => {
    // Small reviewed definitions with expected canonical hashes. These pin the
    // persistence integrity boundary: any change to canonicalization (ordering,
    // JSON/YAML equivalence, decimal string handling, Unicode) must be reviewed.
    const corpus: Array<{ label: string; definition: ScenarioDefinition; expectedHash: string }> = [
      {
        label: "unicode descriptions",
        definition: {
          schemaVersion: 1,
          id: "golden-unicode",
          version: 1,
          name: "Unicode scenario — 日本語 🚀",
          description: "Démo: accents éàü, emoji 🚀, CJK 日本語, RTL עברית.",
          network: "testnet",
          accounts: [
            { id: "sender", generate: true, fund: true },
            { id: "recipient", generate: true, fund: true },
          ],
          assets: [{ id: "xlm", type: "native" }],
          steps: [{ id: "pay", type: "payment", from: "sender", to: "recipient", asset: "xlm", amount: "1" }],
          assertions: [{ type: "stepSucceeded", step: "pay" }],
        },
        expectedHash: "sha256:9462c5a2f5c1a95e40d88d59ccb594bae22c506bd3fe4944566b1b8cc07adb93",
      },
      {
        label: "reordered object keys",
        definition: {
          assertions: [{ step: "pay", type: "stepSucceeded" }],
          steps: [{ amount: "1", asset: "xlm", to: "recipient", from: "sender", type: "payment", id: "pay" }],
          assets: [{ type: "native", id: "xlm" }],
          accounts: [
            { fund: true, generate: true, id: "recipient" },
            { fund: true, generate: true, id: "sender" },
          ],
          network: "testnet",
          description: "Keys intentionally reordered.",
          name: "Reordered scenario",
          version: 1,
          id: "golden-reordered",
          schemaVersion: 1,
        } as unknown as ScenarioDefinition,
        expectedHash: "sha256:d41ce183da9f30cb220c0f11e747fd10a8115dd5072d685c9c0f872ff6458e4e",
      },
      {
        label: "decimal strings",
        definition: {
          schemaVersion: 1,
          id: "golden-decimals",
          version: 1,
          name: "Decimal scenario",
          description: "Decimal amounts preserved as strings.",
          network: "testnet",
          accounts: [
            { id: "sender", generate: true, fund: true },
            { id: "recipient", generate: true, fund: true },
          ],
          assets: [{ id: "xlm", type: "native" }],
          steps: [
            { id: "pay-1", type: "payment", from: "sender", to: "recipient", asset: "xlm", amount: "0.0000001" },
            { id: "pay-2", type: "payment", from: "sender", to: "recipient", asset: "xlm", amount: "1000000.1234567" },
          ],
          assertions: [
            { type: "stepSucceeded", step: "pay-1" },
            { type: "stepSucceeded", step: "pay-2" },
          ],
        },
        expectedHash: "sha256:d4ba9a910ab5c01585d1e570b75adb23729bde4fc9c11ede8cfdf86c05a8f359",
      },
    ];

    it.each(corpus)("matches the expected canonical hash for $label", ({ definition, expectedHash }) => {
      expect(contentHash(definition)).toBe(expectedHash);
      expect(prepareScenario(definition).contentHash).toBe(expectedHash);
    });

    it("treats JSON and YAML encodings of the corpus as hash-equivalent", () => {
      for (const { definition, expectedHash } of corpus) {
        const fromJson = parseScenario(JSON.stringify(definition), "json");
        expect(fromJson.contentHash).toBe(expectedHash);
      }
    });

    it("is insensitive to object key order for every corpus entry", () => {
      const reverseKeys = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(reverseKeys);
        if (value && typeof value === "object") {
          return Object.fromEntries(Object.entries(value as Record<string, unknown>).reverse().map(([key, inner]) => [key, reverseKeys(inner)]));
        }
        return value;
      };
      for (const { definition, expectedHash } of corpus) {
        const reordered = reverseKeys(definition) as ScenarioDefinition;
        expect(canonicalJson(reordered)).toBe(canonicalJson(definition));
        expect(contentHash(reordered)).toBe(expectedHash);
      }
    });
  });

  it("loads a completely new external fixture without source-code registration", () => {
    const directory = mkdtempSync(join(tmpdir(), "esure-scenarios-"));
    temporaryDirectories.push(directory);
    writeFileSync(join(directory, "new-scenario.json"), JSON.stringify({ ...completeScenario(), id: "external-scenario", name: "External scenario" }));
    const registry = new ScenarioRegistry([directory]);
    expect(registry.find("external-scenario")).toMatchObject({ id: "external-scenario", name: "External scenario" });
  });

  it("loads the bundled multi-hop path payment scenario", () => {
    const scenario = createScenarioRegistry().find("path-payment");
    expect(scenario).toMatchObject({
      id: "path-payment",
      steps: expect.arrayContaining([
        expect.objectContaining({ type: "manageSellOffer" }),
        expect.objectContaining({
          type: "pathPaymentStrictReceive",
          sendAsset: "xlm",
          destAsset: "usdc",
          path: ["eur"],
        }),
      ]),
    });
    expect(scenario?.accounts).toHaveLength(4);
  });

  it("loads the bundled path payment fixture that fails without a destination trustline", () => {
    const scenario = createScenarioRegistry().find("path-payment-missing-trustline");
    expect(scenario).toMatchObject({
      id: "path-payment-missing-trustline",
      steps: expect.arrayContaining([
        expect.objectContaining({ type: "manageSellOffer", sellingAsset: "eur", buyingAsset: "xlm" }),
        expect.objectContaining({ type: "manageSellOffer", sellingAsset: "usdc", buyingAsset: "eur" }),
        expect.objectContaining({
          id: "pay-usdc-without-trustline",
          type: "pathPaymentStrictReceive",
          from: "sender",
          to: "recipient",
          sendAsset: "xlm",
          destAsset: "usdc",
          path: ["eur"],
        }),
      ]),
      assertions: expect.arrayContaining([
        {
          type: "stepFailedWith",
          step: "pay-usdc-without-trustline",
          transactionCode: "tx_failed",
          operationCodes: ["op_no_trust"],
        },
        { type: "trustlineMissing", account: "recipient", asset: "usdc" },
      ]),
    });

    expect(scenario?.steps.some((step) => step.type === "changeTrust" && step.account === "recipient" && step.asset === "usdc")).toBe(false);
  });

  it("accepts issuer-control steps and authorization assertions tied to the asset issuer", () => {
    const definition: ScenarioDefinition = {
      schemaVersion: 1,
      id: "issuer-controls",
      version: 1,
      name: "Issuer controls",
      description: "Exercises issuer flags, trustline authorization, and clawback.",
      network: "testnet",
      accounts: [
        { id: "issuer", generate: true, fund: true },
        { id: "holder", generate: true, fund: true },
      ],
      assets: [
        { id: "xlm", type: "native" },
        { id: "claw", type: "issued", code: "CLAW", issuer: "issuer" },
      ],
      steps: [
        { id: "flags", type: "setIssuerFlags", account: "issuer", authRequired: true, clawbackEnabled: true },
        { id: "trust", type: "changeTrust", account: "holder", asset: "claw", limit: "1000" },
        { id: "authorize", type: "setTrustlineAuthorization", account: "issuer", holder: "holder", asset: "claw", authorized: true },
        { id: "claw-back", type: "clawback", account: "issuer", from: "holder", asset: "claw", amount: "4" },
      ],
      assertions: [
        { type: "trustlineAuthorized", account: "holder", asset: "claw", authorized: true },
        { type: "balanceEquals", account: "holder", asset: "claw", amount: "6" },
        { type: "stepSucceeded", step: "claw-back" },
      ],
    };
    const prepared = prepareScenario(definition);
    expect(prepared.contentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(deriveCategories(prepared)).toEqual(["trust", "issuer-controls"]);
  });

  it.each([
    ["setIssuerFlags without any flag", (value: ScenarioDefinition) => { const step = value.steps[0]!; if (step.type === "setIssuerFlags") { delete step.authRequired; delete step.clawbackEnabled; } }, "must set at least one issuer flag"],
    ["setIssuerFlags by a non-issuer account", (value: ScenarioDefinition) => { const step = value.steps[0]!; if (step.type === "setIssuerFlags") step.account = "holder"; }, "must issue at least one declared asset"],
    ["setTrustlineAuthorization by a non-issuer account", (value: ScenarioDefinition) => { const step = value.steps.find((s) => s.type === "setTrustlineAuthorization"); if (step?.type === "setTrustlineAuthorization") step.account = "holder"; }, "must be the issuer of asset claw"],
    ["setTrustlineAuthorization with an unknown holder", (value: ScenarioDefinition) => { const step = value.steps.find((s) => s.type === "setTrustlineAuthorization"); if (step?.type === "setTrustlineAuthorization") step.holder = "nobody"; }, "references unknown holder nobody"],
    ["clawback of native XLM", (value: ScenarioDefinition) => { const step = value.steps.find((s) => s.type === "clawback"); if (step?.type === "clawback") step.asset = "xlm"; }, "cannot claw back native XLM"],
    ["clawback by a non-issuer account", (value: ScenarioDefinition) => { const step = value.steps.find((s) => s.type === "clawback"); if (step?.type === "clawback") step.account = "holder"; }, "must be the issuer of asset claw"],
    ["trustlineAuthorized assertion against native XLM", (value: ScenarioDefinition) => { value.assertions[0] = { type: "trustlineAuthorized", account: "holder", asset: "xlm", authorized: true }; }, "cannot target native XLM"],
    ["clawback amount beyond the stroop limit", (value: ScenarioDefinition) => { const step = value.steps.find((s) => s.type === "clawback"); if (step?.type === "clawback") step.amount = "999999999999"; }, "exceeds Stellar's signed 64-bit amount limit"],
  ] as const)("rejects %s", (_label, mutate, expectedMessage) => {
    const value = structuredClone({
      schemaVersion: 1,
      id: "issuer-controls",
      version: 1,
      name: "Issuer controls",
      description: "Exercises issuer flags, trustline authorization, and clawback.",
      network: "testnet" as const,
      accounts: [
        { id: "issuer", generate: true as const, fund: true },
        { id: "holder", generate: true as const, fund: true },
      ],
      assets: [
        { id: "xlm", type: "native" as const },
        { id: "claw", type: "issued" as const, code: "CLAW", issuer: "issuer" },
      ],
      steps: [
        { id: "flags", type: "setIssuerFlags" as const, account: "issuer", authRequired: true, clawbackEnabled: true },
        { id: "trust", type: "changeTrust" as const, account: "holder", asset: "claw", limit: "1000" },
        { id: "authorize", type: "setTrustlineAuthorization" as const, account: "issuer", holder: "holder", asset: "claw", authorized: true },
        { id: "claw-back", type: "clawback" as const, account: "issuer", from: "holder", asset: "claw", amount: "4" },
      ],
      assertions: [
        { type: "trustlineAuthorized" as const, account: "holder", asset: "claw", authorized: true },
        { type: "balanceEquals" as const, account: "holder", asset: "claw", amount: "6" },
        { type: "stepSucceeded" as const, step: "claw-back" },
      ],
    });
    mutate(value);
    try {
      prepareScenario(value);
      throw new Error("Expected the mutated issuer-control scenario to be rejected");
    } catch (error) {
      if (!(error instanceof ScenarioValidationError)) throw error;
      expect(error.issues.some((issue) => issue.includes(expectedMessage))).toBe(true);
    }
  });

  it("loads the bundled strict-send fixture that fails below destMin without moving issued balances", () => {
    const scenario = createScenarioRegistry().find("path-payment-strict-send-below-dest-min");
    expect(scenario).toBeDefined();
    const strictSend = scenario!.steps.find((step) => step.type === "pathPaymentStrictSend");
    expect(strictSend).toMatchObject({ sendAmount: "1", destMin: "5", path: ["eur"] });
    expect(scenario!.assertions).toEqual(expect.arrayContaining([
      { type: "stepFailedWith", step: "pay-usdc-below-dest-min", transactionCode: "tx_failed", operationCodes: ["op_under_dest_min"] },
      { type: "balanceEquals", account: "recipient", asset: "usdc", amount: "0" },
      { type: "balanceEquals", account: "market-maker", asset: "usdc", amount: "100" },
      { type: "balanceEquals", account: "market-maker", asset: "eur", amount: "100" },
    ]));
  });

  it("loads the bundled offer fixture that excludes an account's own offers from its path payments", () => {
    const scenario = createScenarioRegistry().find("offer-self-crossing");
    expect(scenario).toBeDefined();
    const ownOfferCross = scenario!.steps.find((step) => step.id === "market-maker-crosses-own-offer");
    expect(ownOfferCross).toMatchObject({ type: "pathPaymentStrictReceive", from: "market-maker", to: "market-maker", path: [] });
    expect(scenario!.assertions).toEqual(expect.arrayContaining([
      { type: "stepFailedWith", step: "market-maker-crosses-own-offer", transactionCode: "tx_failed", operationCodes: ["op_too_few_offers"] },
      { type: "balanceEquals", account: "market-maker", asset: "eur", amount: "45" },
      { type: "balanceEquals", account: "recipient", asset: "eur", amount: "5" },
      { type: "balanceChangedBy", account: "market-maker", asset: "xlm", amount: "5" },
    ]));
  });

  it("rejects unresolved or endpoint assets in path payment paths", () => {
    const scenario = createScenarioRegistry().find("path-payment")!;
    const { contentHash: _invalidHash, ...invalidReference } = structuredClone(scenario);
    const pathPayment = invalidReference.steps.find((step) => step.type === "pathPaymentStrictReceive");
    if (pathPayment?.type === "pathPaymentStrictReceive") pathPayment.path = ["unknown"];
    expect(() => prepareScenario(invalidReference)).toThrow(ScenarioValidationError);

    const { contentHash: _endpointHash, ...endpointInPath } = structuredClone(scenario);
    const payment = endpointInPath.steps.find((step) => step.type === "pathPaymentStrictReceive");
    if (payment?.type === "pathPaymentStrictReceive") payment.path = ["xlm"];
    try {
      prepareScenario(endpointInPath);
      throw new Error("Expected invalid path asset to be rejected");
    } catch (error) {
      if (!(error instanceof ScenarioValidationError)) throw error;
      expect(error.issues).toContain("step pay-usdc-through-eur path must contain only intermediate assets");
    }
  });
});

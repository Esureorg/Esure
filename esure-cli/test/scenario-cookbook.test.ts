import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseScenario } from "@esure/backend/src/scenario-loader.js";

const scenariosGuidePath = resolve(__dirname, "../../esure-docs/SCENARIOS.md");

const examplesByType = new Map([
  ["changeTrust", "changeTrust"],
  ["payment", "payment"],
  ["manageSellOffer", "manageSellOffer"],
  ["pathPaymentStrictReceive", "pathPaymentStrictReceive"],
  ["pathPaymentStrictSend", "pathPaymentStrictSend"],
  ["setIssuerFlags", "setIssuerFlags"],
  ["setTrustlineAuthorization", "setTrustlineAuthorization"],
  ["clawback", "clawback"],
  ["beginSponsoring", "beginSponsoring"],
  ["endSponsoring", "endSponsoring"],
  ["expected-failure", "stepFailedWith"],
]);

describe("scenario authoring cookbook examples", () => {
  it("parses every complete documented YAML example with the scenario validator", async () => {
    const guide = (await readFile(scenariosGuidePath, "utf-8")).replace(/\r\n/g, "\n");
    const examples = [...guide.matchAll(/<!-- scenario-example: ([a-zA-Z-]+) -->\n```yaml\n([\s\S]*?)\n```/g)];

    expect(examples.map((example) => example[1])).toEqual([...examplesByType.keys()]);

    for (const [, exampleName, source] of examples) {
      const scenario = parseScenario(source!, "yaml");
      const expectedType = examplesByType.get(exampleName!);
      if (expectedType === "stepFailedWith") {
        expect(scenario.assertions.filter((assertion) => assertion.type === expectedType)).toHaveLength(1);
      } else {
        expect(scenario.steps.filter((step) => step.type === expectedType)).toHaveLength(1);
      }
    }
  });
});

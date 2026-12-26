import { createHash } from "node:crypto";

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([l], [r]) => (l < r ? -1 : l > r ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
function contentHash(def) {
  return `sha256:${createHash("sha256").update(canonicalJson(def)).digest("hex")}`;
}

const unicode = {
  schemaVersion: 1, id: "golden-unicode", version: 1,
  name: "Unicode scenario \u2014 \u65E5\u672C\u8A9E \uD83D\uDE80",
  description: "D\u00E9mo: accents \u00E9\u00E0\u00FC, emoji \uD83D\uDE80, CJK \u65E5\u672C\u8A9E, RTL \u05E2\u05D1\u05E8\u05D9\u05EA.",
  network: "testnet",
  accounts: [{ id: "sender", generate: true, fund: true }, { id: "recipient", generate: true, fund: true }],
  assets: [{ id: "xlm", type: "native" }],
  steps: [{ id: "pay", type: "payment", from: "sender", to: "recipient", asset: "xlm", amount: "1" }],
  assertions: [{ type: "stepSucceeded", step: "pay" }],
};

const reordered = {
  assertions: [{ step: "pay", type: "stepSucceeded" }],
  steps: [{ amount: "1", asset: "xlm", to: "recipient", from: "sender", type: "payment", id: "pay" }],
  assets: [{ type: "native", id: "xlm" }],
  accounts: [{ fund: true, generate: true, id: "recipient" }, { fund: true, generate: true, id: "sender" }],
  network: "testnet",
  description: "Keys intentionally reordered.",
  name: "Reordered scenario",
  version: 1,
  id: "golden-reordered",
  schemaVersion: 1,
};

const decimals = {
  schemaVersion: 1, id: "golden-decimals", version: 1,
  name: "Decimal scenario",
  description: "Decimal amounts preserved as strings.",
  network: "testnet",
  accounts: [{ id: "sender", generate: true, fund: true }, { id: "recipient", generate: true, fund: true }],
  assets: [{ id: "xlm", type: "native" }],
  steps: [
    { id: "pay-1", type: "payment", from: "sender", to: "recipient", asset: "xlm", amount: "0.0000001" },
    { id: "pay-2", type: "payment", from: "sender", to: "recipient", asset: "xlm", amount: "1000000.1234567" },
  ],
  assertions: [{ type: "stepSucceeded", step: "pay-1" }, { type: "stepSucceeded", step: "pay-2" }],
};

console.log("unicode:  ", contentHash(unicode));
console.log("reordered:", contentHash(reordered));
console.log("decimals: ", contentHash(decimals));

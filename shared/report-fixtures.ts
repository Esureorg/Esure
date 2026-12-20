export const reportFixtureVersion = 1;

const baseReport = {
  scenarioId: "xlm-payment",
  scenarioVersion: 1,
  scenarioSchemaVersion: 1 as const,
  scenarioContentHash: "sha256:fixture",
  network: "testnet" as const,
  status: "failed" as const,
  createdAt: "2026-10-16T00:00:00.000Z",
  completedAt: "2026-10-16T00:00:10.000Z",
  steps: [
    {
      id: "pay",
      type: "payment",
      status: "failed" as const,
      message: "Payment failed.",
      transactionHash: "a".repeat(64),
      stellarOperationCodes: ["op_no_trust"],
    },
  ],
  assertions: [
    {
      type: "balanceEquals",
      status: "failed" as const,
      expected: "100.0000000",
      actual: "0.0000000",
      message: "Balance mismatch.",
    },
  ],
  summary: {
    stepsPassed: 0,
    stepsFailed: 1,
    assertionsPassed: 0,
    assertionsFailed: 1,
  },
  error: {
    code: "STELLAR_TRANSACTION_FAILED",
    message: "Payment failed.",
    category: "stellar" as const,
    retryable: false,
    failedStepId: "pay",
  },
};

export const minimalLegacyReportFixture = {
  ...baseReport,
  id: "fixture-minimal-legacy",
};

export const completeAdditiveReportFixture = {
  ...baseReport,
  id: "fixture-complete-additive",
  steps: [
    {
      ...baseReport.steps[0],
      startedAt: "2026-10-16T00:00:01.000Z",
      completedAt: "2026-10-16T00:00:02.000Z",
      durationMs: 1000,
      feeCharged: "200",
      subject: { account: "alice", asset: "xlm", amount: "1" },
    },
  ],
};
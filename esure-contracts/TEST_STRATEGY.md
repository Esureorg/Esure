# Deterministic Local Test Strategy

Status: **design checklist**. There is no executable contract package yet. This
document defines how a future fixture is tested so that results are
reproducible. It adds no deployment scripts, CI jobs, or network
infrastructure.

The strategy is written for the conditional-payment fixture chosen in
[FIRST_FIXTURE_DECISION.md](./FIRST_FIXTURE_DECISION.md), but the tiers apply
to any fixture admitted through [DESIGN.md](./DESIGN.md).

## Test tiers

| Tier | Runs | Network | Required for merge |
| --- | --- | --- | --- |
| 1. Rust unit tests | Every change, default CI | None (in-process Soroban test environment) | Yes |
| 2. Local integration | Every change that touches the artifact or harness, default CI | None, or a local network container started by the test itself | Yes, once a harness exists |
| 3. Testnet smoke | Manual or scheduled, opt-in | Stellar Testnet only | No |

### 1. Rust unit tests (in `esure-contracts`)

Checks that depend only on contract logic:

- Each public function's success path and return value.
- Each documented error code: wrong signer, release after expiry, refund
  before expiry, double settlement, unknown condition ID.
- Authorization: the expected address is required for each function, and no
  other address satisfies it.
- Events: each state transition emits exactly one event with the documented
  topics and data.
- Storage: one record per condition, correct key, correct storage type, and
  TTL extension behavior.
- Boundary values: minimum and maximum amount allowed by the schema, expiry at
  exactly the current ledger and one ledger after.
- Resource ceilings: CPU and memory budget for each function measured with the
  test environment's budget tracking and compared with the ceilings published
  in the artifact metadata (see
  [SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md)).
- **Resource budget regression (Issue 1):** For each of the ten allowed
  metrics (`cpuInstructions`, `memoryBytes`, `diskReadBytes`, `writeBytes`,
  `readOnlyEntries`, `readWriteEntries`, `transactionSizeBytes`,
  `minResourceFee`, `eventCount`, `eventBytes`), assert that the measured
  value stays below the published ceiling with at least 2× headroom. A test
  that starts failing because the fixture approaches its ceiling is a signal
  to revisit the implementation, not to raise the ceiling silently.
- **Authorization outcome cases (Issue 2):** Cover all five cases from
  [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md) at the unit level:
  valid authorization (success), absent authorization, wrong signer
  (unauthorized), stale entry (simulated by setting expiry to a past ledger),
  and unexpected sub-invocation auth requirement. Each must produce the
  documented error code and a sanitized message; none may appear as a passing
  assertion.
- **Host function boundaries (Issue 4):** Assert in Rust unit tests that no
  denied host function category (`prng`, `call`, `try_call`, `create_contract`,
  `upload_wasm`) is reachable from any public entry point of the fixture. If
  the in-process test environment supports host function tracing, assert the
  exact set of categories actually invoked matches the allowlist in
  [HOST_FUNCTIONS.md](./HOST_FUNCTIONS.md).

### 2. Local integration (harness in `esure-backend`, artifact from `esure-contracts`)

Checks that depend on the boundary between Esure and the contract:

- Artifact resolution: allowlisted `fixtureId@version` resolves, digest is
  verified, and a tampered artifact fails with `fixture_digest_mismatch`
  (gates G2 and G5 in [FIXTURE_IDENTITY.md](./FIXTURE_IDENTITY.md)).
- Schema v2 validation rejects literal contract IDs, unknown functions,
  untyped or oversized arguments, and non-Testnet networks before any network
  call.
- Simulation handling: resource evidence is recorded, ceilings are enforced,
  and `unavailable` simulation fails the step instead of submitting.
- Report shape: reports validate against the v2 report schema, stay within
  size limits, and contain no secrets, raw XDR, or WASM bytes.
- Assertion semantics: a false or absent result is distinguished from an RPC,
  simulation, or authorization failure.
- The full [user journey](./FIRST_FIXTURE_DECISION.md#user-journey) runs end
  to end against a local network or a recorded RPC double.
- **Resource budget ceilings (Issue 1):** For each step in the user journey,
  verify that every resource evidence field is present with `status: "complete"`
  or `status: "partial"` (never `unavailable`), that all values are below their
  ceilings, and that the `exceededFields` array is absent. Inject one step
  whose simulated `cpuInstructions` is artificially above the ceiling; assert
  the step fails with `resource_limit_exceeded`, `retryable: false`, and that
  the `exceededFields` array names the offending metric.
- **Authorization outcome cases (Issue 2):** At the harness boundary, verify
  that each of the five outcome shapes from
  [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md) appears correctly in
  the report. Specifically: (a) `depositor` calling `release` produces
  `authorization_unauthorized`; (b) omitting the authorization entry for a
  required signer produces `authorization_absent`; (c) a forced expiry ledger
  in the past produces `authorization_stale` with `retryable: true`; (d) a
  simulation result with an unexpected sub-invocation produces
  `authorization_unexpected_subinvocation`. Confirm in all failure cases that
  no secret key, nonce, signature, or authorization preimage appears in the
  report or in logged output.
- **Network epoch and stale fixture detection (Issue 3):** Using the recorded
  RPC double, serve a different ledger-2 hash than the one recorded at
  deployment time and confirm the harness reports `fixture_stale` before
  invoking the contract. Serve a ledger sequence lower than `deployLedger`
  and confirm the same. Confirm that gate G2 (`fixture_digest_mismatch`) fires
  when the local artifact's SHA-256 does not match the published record.
- **Host function offline and simulation-time denial (Issue 4):** Inject an
  artifact whose `interfaceMetadata.json` lists `prng` in
  `usedHostFunctionCategories`; assert the harness fails with
  `host_function_denied` before any network call. With a valid artifact,
  inject a simulated RPC diagnostic event containing a denied host function
  invocation; assert the same error code fires and no transaction is submitted.
  Confirm that raw diagnostic event XDR does not appear in the report.

### 3. Opt-in Testnet smoke

Checks that only a real network can show:

- The published artifact deploys and the full user journey completes.
- Contract IDs are new for the run (no reuse across runs).
- Bounded confirmation wait and bounded retry behave as configured.
- **Resource evidence (Issue 1):** Every step in the smoke run produces
  `resources.simulation.status` of `complete` or `partial`. No metric
  exceeds its ceiling on a correctly implemented fixture.
- **Authorization (Issue 2):** The five-step authorization journey from
  [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md) — including the
  deliberate wrong-signer attempt — completes with the correct outcome codes
  on a live Testnet ledger sequence and confirmed expiry ledger.
- **Epoch detection (Issue 3):** The smoke run records `networkEpoch` derived
  from ledger 2. A second smoke run against the same network reads the same
  epoch and does not report `fixture_stale`.
- **Host functions (Issue 4):** No `host_function_denied` error appears during
  a smoke run of a correctly built artifact; the metadata and the WASM bytecode
  are consistent.

Smoke tests run only when explicitly enabled, never on pull requests from
forks, and never against Mainnet. A smoke failure is reported for
investigation; it does not block merges because Testnet availability and resets
are outside the project's control (see
[Testnet Reset Recovery](../esure-docs/TESTNET_RESET_RECOVERY.md)).

## Reproducible fixtures

- **Pinned toolchain.** The Rust toolchain, `soroban-sdk` version, and build
  target are pinned in the contract package so the same source builds the same
  WASM.
- **Pinned artifact.** Tiers 2 and 3 consume the published artifact by version
  and SHA-256 digest, not a fresh local build, so they test what users run.
- **Fixed ledger state.** Unit tests set ledger timestamp, sequence, protocol
  version, and network ID explicitly; nothing reads wall-clock time.
- **Deterministic accounts.** Unit and local integration tests derive keypairs
  from fixed test seeds. Testnet smoke tests generate fresh keypairs, matching
  classic `generate: true` behavior; seeds never leave the test process.
- **Deterministic salts.** Deployment salts are derived from the run ID in
  tests so that contract IDs are predictable locally and unique per Testnet
  run.
- **Recorded RPC responses.** Where tier 2 uses an RPC double, responses are
  stored as sanitized fixtures with their RPC and SDK versions noted, and are
  refreshed deliberately, not automatically.
- **No shared state.** Each test creates its own contract instance; no test
  depends on order or on state from another test.

## Failure injection

Each injected failure must produce the documented error, not a passing or
silently skipped step.

| Injected condition | Tier | Expected outcome |
| --- | --- | --- |
| Wrong signer for `release` or `refund` | 1, 2 | Authorization error; report explains the required signer. |
| Ledger time advanced past expiry before `release` | 1, 2 | Contract "expired" error. |
| `refund` before expiry | 1, 2 | Contract "not expired" error. |
| Second `release` after settlement | 1, 2 | Contract "already settled" error. |
| Unknown condition ID | 1, 2 | Contract "not found" error. |
| Function exceeds CPU or memory ceiling | 1, 2 | Unit test fails; harness reports `resource_limit_exceeded` and does not submit. |
| Artifact bytes changed under the same version | 2 | `fixture_digest_mismatch`; run stops before network calls. |
| Simulation returns no resource data | 2 | `simulation_unavailable`; step fails, no submission. |
| RPC timeout during confirmation | 2 | Timeout error with `retryable: true`; no duplicate submission. |
| Contract instance missing (reset or TTL expiry) | 2 | `fixture_stale`; run stops before invocation. |
| Oversized argument or event payload | 2 | Validation error before submission, or bounded truncation in the report. |
| **Resource budget — multiple metrics over ceiling (Issue 1)** | 1, 2 | `resource_limit_exceeded`; `exceededFields` lists all over-budget metrics; transaction not submitted; `retryable: false`. |
| **Resource budget — `eventCount` ceiling reached (Issue 1)** | 1, 2 | Step fails before submission if simulated event count exceeds 5; report includes `eventCount` in `exceededFields`. |
| **Resource budget — `minResourceFee` ceiling reached (Issue 1)** | 1, 2 | Step fails before submission; report includes `minResourceFee` in `exceededFields`. |
| **Auth — absent authorization entry (Issue 2)** | 1, 2 | `authorization_absent`; `retryable: false`; report names the required signer's public key; no secret material in output. |
| **Auth — wrong signer provided (Issue 2)** | 1, 2 | `authorization_unauthorized`; `retryable: false`; report names required and provided public keys. |
| **Auth — expiry ledger in the past (Issue 2)** | 1, 2 | `authorization_stale`; `retryable: true`; report includes `expirationLedger` and `confirmedLedger`. |
| **Auth — unexpected sub-invocation auth requirement (Issue 2)** | 2 | `authorization_unexpected_subinvocation`; `retryable: false`; run stops before submission. |
| **Reset — different network epoch (Issue 3)** | 2 | `fixture_stale` from gate G3; `retryable: true`; run stops before any invocation; no redeployment attempted. |
| **Reset — ledger sequence regression (Issue 3)** | 2 | `fixture_stale`; same behavior as epoch change. |
| **Reset — epoch fallback source used (Issue 3)** | 2 | Deployment identity includes `"epochSource": "fallback"`; run completes normally; harness does not treat fallback as a failure. |
| **Host function — denied category in interface metadata (Issue 4)** | 2 | `host_function_denied`; `category: "validation"`; `retryable: false`; detected offline before any network call; no XDR in report. |
| **Host function — denied category in simulation diagnostic events (Issue 4)** | 2 | `host_function_denied`; `retryable: false`; transaction not submitted; raw diagnostic event XDR absent from report. |
| **Host function — `crossContractCalls: true` in metadata (Issue 4)** | 2 | `host_function_denied`; `deniedCategory: "call"`; rejected offline. |
| **Host function — `usesPrng: true` in metadata (Issue 4)** | 2 | `host_function_denied`; `deniedCategory: "prng"`; rejected offline. |
| **Host function — missing `usedHostFunctionCategories` in metadata (Issue 4)** | 2 | `fixture_digest_mismatch`; interface metadata treated as incomplete; run stops at G2. |

## Design checklist

A future pull request that adds the first contract package should satisfy:

- [ ] Contract package with pinned toolchain and `soroban-sdk` version.
- [ ] Rust unit tests for every function, error code, event, and auth rule.
- [ ] Unit tests set ledger time, sequence, and network ID explicitly.
- [ ] Unit tests assert per-function resource ceilings.
- [ ] Artifact metadata includes version, WASM digest, interface digest,
      source revision, and resource ceilings.
- [ ] Local integration tests cover every row in
      [Failure injection](#failure-injection) marked tier 2.
- [ ] No test reads wall-clock time, depends on test order, or reuses contract
      IDs across tests.
- [ ] Testnet smoke tests are opt-in, Testnet-only, and not required for merge.
- [ ] No deployment scripts, shared deployments, or Mainnet configuration are
      added in the same change.
- [ ] Reports produced by tests contain no secrets, raw XDR, or WASM bytes.

### Resource budget regression checks (Issue 1)

- [ ] Unit tests measure simulated `cpuInstructions` and `memoryBytes` for
      every public function and assert at least 2× headroom below the published
      ceilings in [SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md).
- [ ] Integration tests assert the full ten-metric evidence object is present
      with `status: "complete"` on the success path.
- [ ] Integration tests inject an over-ceiling `cpuInstructions` value and
      assert `resource_limit_exceeded` with `retryable: false` and the correct
      `exceededFields` array.
- [ ] Integration tests inject multiple over-ceiling metrics and assert all
      appear in `exceededFields`.
- [ ] Integration tests assert the step message does not exceed 512 characters
      on any `resource_limit_exceeded` failure.
- [ ] Integration tests assert no transaction is submitted when any metric
      exceeds its ceiling.

### Authorization regression checks (Issue 2)

- [ ] Unit tests cover all five authorization outcome cases defined in
      [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md): valid,
      absent, unauthorized, stale (past expiry ledger), unexpected
      sub-invocation.
- [ ] Integration tests assert each outcome produces the correct `error.code`
      and `authorization.status` in the report.
- [ ] Integration tests assert no secret key, nonce, signature, or
      authorization preimage appears in any report field, log line, or error
      message across all five cases.
- [ ] Integration tests assert `authorization_stale` carries `retryable: true`
      and all other authorization error codes carry `retryable: false`.
- [ ] Integration tests assert the `authorization.signers` array contains only
      G… Strkey public keys and has at most 10 elements.

### Fixture identity and reset detection checks (Issue 3)

- [ ] Integration tests simulate a changed epoch (different ledger-2 hash)
      and assert `fixture_stale` fires at gate G3 before any invocation.
- [ ] Integration tests simulate a ledger sequence regression and assert the
      same `fixture_stale` outcome.
- [ ] Integration tests simulate code or instance absence (gates G4) and
      assert `fixture_stale` with `retryable: true`.
- [ ] Integration tests use the epoch fallback path and assert
      `"epochSource": "fallback"` appears in deployment identity without
      causing a run failure.
- [ ] Integration tests assert gate G2 fires when the local artifact digest
      does not match the published record, with `fixture_digest_mismatch` and
      `retryable: false`.
- [ ] Integration tests assert gate G5 fires when the on-network code hash
      does not match the artifact after deployment.
- [ ] No integration test hardcodes a Testnet reset date or schedule.

### Host function allow/deny checks (Issue 4)

- [ ] Artifact metadata for the conditional-payment fixture includes
      `usedHostFunctionCategories`, `crossContractCalls: false`,
      `usesPrng: false`, and `deploysContracts: false`.
- [ ] Integration tests inject an `interfaceMetadata.json` with `prng` in
      `usedHostFunctionCategories` and assert `host_function_denied` fires
      offline before any network call.
- [ ] Integration tests inject `crossContractCalls: true` and assert
      `host_function_denied` with `deniedCategory: "call"`.
- [ ] Integration tests inject a simulation RPC response with a diagnostic
      event for a denied host function and assert `host_function_denied` fires
      without submitting the transaction.
- [ ] Integration tests assert raw diagnostic event XDR does not appear in the
      report under any failure path.
- [ ] Integration tests inject a metadata file missing
      `usedHostFunctionCategories` and assert `fixture_digest_mismatch` (gate
      G2 treats incomplete metadata as a digest failure).

## Dependencies

- [FIRST_FIXTURE_DECISION.md](./FIRST_FIXTURE_DECISION.md): fixture and
  acceptance criteria.
- [FIXTURE_IDENTITY.md](./FIXTURE_IDENTITY.md): identity fields and stale
  reference gates (Issues 1, 3).
- [SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md): resource evidence and
  ceilings (Issue 1).
- [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md): signer identity,
  expiry, nonce, and outcome cases (Issue 2).
- [HOST_FUNCTIONS.md](./HOST_FUNCTIONS.md): allowed/denied host function
  categories and offline validation procedure (Issue 4).

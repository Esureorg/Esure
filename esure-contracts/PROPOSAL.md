# Soroban Contract Testing Proposal

## Problem Statement

ESURE currently validates and runs classic Stellar operations. Soroban
applications need a similarly reproducible way to deploy a contract, invoke it
with generated Testnet accounts, and inspect public results. A payment-only
scenario cannot verify contract authorization, state transitions, or emitted
events. Contributors also need a clear boundary between supported contract
fixtures and arbitrary user-supplied code.

Soroban scenarios should extend ESURE only after a concrete contract-testing
need has been identified. The first fixtures should be deliberately small and
should demonstrate behavior that classic operations cannot cover.

## Proposed Scenarios

These examples illustrate intended behavior, not a finalized schema. Field
names and argument encoding are subject to schema design.

### Deploy a token fixture

Deploy a reviewed token contract from a pinned artifact, initialize it, then
verify its initialization event and public state.

```yaml
schemaVersion: 2
id: deploy-token-contract
network: testnet
accounts:
  - { id: admin, generate: true, fund: true }
contracts:
  - id: token
    artifact: esure-fixtures/token@1.0.0
steps:
  - id: deploy
    type: deployContract
    contract: token
    deployer: admin
    salt: scenario-generated
  - id: initialize
    type: invokeContract
    contract: token
    function: initialize
    source: admin
    arguments: { admin: account:admin, name: Example, symbol: EX }
assertions:
  - { type: contractDeployed, contract: token }
  - { type: eventEmitted, step: initialize, event: initialized }
  - type: contractStateEquals
    contract: token
    key: admin
    value: account:admin
```

### Invoke a token transfer

Deploy and initialize the fixture, transfer a bounded amount between generated
accounts, then inspect the invocation result, transfer event, and balances.
Invocation is represented separately here for readability; a complete scenario
would include the deployment and initialization prerequisites.

```yaml
schemaVersion: 2
id: invoke-transfer
network: testnet
accounts:
  - { id: alice, generate: true, fund: true }
  - { id: bob, generate: true, fund: true }
contracts:
  - id: token
    artifact: esure-fixtures/token@1.0.0
steps:
  - id: transfer
    type: invokeContract
    contract: token
    function: transfer
    source: alice
    arguments:
      from: account:alice
      to: account:bob
      amount: "10"
assertions:
  - { type: invocationResultEquals, step: transfer, value: true }
  - { type: eventEmitted, step: transfer, event: transfer }
  - type: contractStateEquals
    contract: token
    key: balance:account:bob
    value: "10"
```

Argument and state-value encodings must be typed and bounded by the schema.
These examples do not authorize arbitrary function names or unbounded data.

## Architecture

Keep scenario orchestration, validation, and sanitized reports in
`esure-backend`. Keep reviewed fixture contracts, their source, tests, interface
metadata, and published artifacts in `esure-contracts`. The backend should use
the Stellar SDK's Soroban RPC capabilities for simulation, transaction
submission, confirmation, and read-only state inspection. It should not embed a
general-purpose WebAssembly runtime.

A Soroban run should follow a bounded lifecycle:

1. Validate the schema version, fixture reference, typed arguments, account
   references, and resource policy before any network call.
2. Resolve the exact approved artifact and verify its digest and metadata.
3. Simulate deployment or invocation and reject transactions exceeding the
   configured resource budget.
4. Submit only to the configured Testnet, wait for bounded confirmation, and
   collect the public result, events, and requested state.
5. Evaluate assertions and store a sanitized report without account secrets or
   artifact contents.

Contract IDs and deployment results should be scoped to a run unless a later
design explicitly introduces shared deployed fixtures. Generated signers stay
in runner memory, following the existing classic-runner boundary.

## Contract Artifact Handling

Use references to immutable, versioned artifacts published by the contracts
project. A reference must resolve to an explicit version and cryptographic
digest; a floating tag such as `latest` is not acceptable for reproducible
runs. The backend should allowlist approved fixture identifiers and verify the
digest before use.

Do not accept inline WASM or arbitrary user uploads in the initial design.
Inline data increases request and storage exposure, while unrestricted uploads
turn a scenario endpoint into a vehicle for submitting unreviewed programs to
the public network. If user-authored contracts become a requirement, artifact
admission, malware/resource screening, retention, access control, and abuse
handling need a separate design.

Published artifacts should include interface metadata sufficient to validate
function names, argument types, and return types. Releases should be immutable
and traceable to reviewed source. Reports should record the artifact
identifier, version, and digest, but not duplicate the WASM binary.

## Soroban-Specific Assertions

The existing balance, account, and transaction assertions remain useful for
classic ledger effects, but are not sufficient to explain contract behavior.
Consider these bounded assertion types:

- `contractDeployed`: verifies that the deployment step succeeded and records
  the resulting contract ID.
- `invocationResultEquals`: compares a typed, sanitized invocation result with
  the expected value.
- `eventEmitted`: matches an event from a specific invocation using the
  contract, event type, and optionally bounded typed topics/data. Define whether
  matching requires exactly one event or at least one.
- `contractStateEquals`: performs a read-only query for a supported state key
  and compares its typed value. Limit keys and values; do not expose arbitrary
  RPC queries.

Assertions must distinguish a false/absent result from a failed RPC request,
simulation, or authorization check. Operational errors should fail the run
explicitly rather than being reported as a successful negative assertion.
Reports should include enough sanitized evidence to diagnose a mismatch without
including secret keys or unbounded raw XDR.

## Security & Safety

- Enforce Testnet in schema validation and runner configuration. Do not accept
  Mainnet URLs, network passphrases, or caller-selected RPC endpoints.
- Execute only allowlisted fixture artifacts with verified immutable digests;
  scenario input must never provide WASM bytes or executable code.
- Apply strict request-size, argument-size, event-count, state-read, simulation,
  submission, retry, and wall-clock limits.
- Enforce Soroban CPU and memory/instruction resource budgets before submission,
  and cap fees and transaction footprint according to a reviewed policy.
- Treat contract code, events, return values, RPC responses, and reports as
  untrusted data. Validate types and sizes and render/report them safely.
- Keep generated secret keys ephemeral and redacted from logs, errors, and
  persistent reports. Avoid logging sensitive invocation arguments.
- Rate-limit deployment and invocation endpoints. Isolate each run and avoid
  shared mutable fixture state unless explicitly designed and tested.
- Do not claim that Testnet simulation is a security audit or that an approved
  fixture is safe for production use.

Soroban contracts execute under Stellar's protocol resource metering on the
network. ESURE should constrain what it submits and what it waits for; it must
not describe Testnet as a sandbox that makes arbitrary code harmless.

## Schema Considerations

This proposal recommends a schema v2 rather than adding contract operations to
Scenario v1. V2 needs explicit contract/artifact declarations, deployment and
invocation steps, typed values, Soroban-specific assertions, and resource
limits. Keeping v1 behavior unchanged avoids weakening its strict validation
rules and gives APIs and stored reports an explicit compatibility boundary.

The backend should continue validating and running existing v1 scenarios.
Soroban v2 definitions should be accepted only by a runner that implements the
full v2 contract flow; unknown operation types must remain rejected. The API,
OpenAPI/JSON Schema documents, report version field, dashboard, CLI, and
persistence would all need coordinated version handling before execution is
enabled.

## Open Questions

- Should the first supported artifacts be limited to fixtures maintained in
  this repository, or may maintainers approve artifacts from other projects?
- Should contracts be deployed for every run, or can a run safely reuse an
  existing Testnet deployment with explicit isolation and cleanup semantics?
- What Soroban RPC provider and resource/fee ceilings should be supported, and
  how should transient provider behavior affect reproducibility?
- Which typed argument and return-value representation is easiest to validate
  across YAML, JSON, the CLI, API, and dashboard?
- Should event assertions match one exact event, any matching event, or an
  ordered event sequence?
- Which state reads are stable and useful enough for a public assertion API?
- How should authorization be represented when a contract requires multiple
  signers or custom authorization trees?
- What artifact signing and source-provenance policy is required in addition
  to digest verification?
- Which local Soroban test environment should provide deterministic tests
  without replacing required Testnet integration coverage?
- Does v2 require an explicit migration/version negotiation policy for
  clients, published scenarios, and persisted reports?

## Reproducible WASM Builds

A versioned artifact is only meaningful if the same source reliably produces
the same bytes. Without a pinned toolchain and a verified checksum manifest,
two copies of "version 1.0.0" may differ silently.

### Pinned toolchain

The contract package must include a `rust-toolchain.toml` (or equivalent
`rust-toolchain` file) that pins the Rust channel, version, and
`wasm32-unknown-unknown` target. Example:

```toml
[toolchain]
channel = "1.82.0"
targets = ["wasm32-unknown-unknown"]
```

The pinned version and the `soroban-sdk` / `stellar-xdr` crate versions must
appear together in a contract-level `README` or `DESIGN.md` section so a
reviewer can confirm they are consistent without running a build.

The CI job that produces the artifact must record the exact rustc version and
`cargo --locked` must be used for all builds to prevent dependency drift.

### Deterministic inputs

- Build the WASM with `cargo build --release --target wasm32-unknown-unknown
  --locked` and no features or environment variables that vary between machines.
- Do not embed a build timestamp, hostname, or anything else that changes
  between identical runs. The `soroban-sdk` optimization pass (`soroban contract
  optimize`) is part of the pinned toolchain step and must be applied before the
  digest is computed.
- The optimized WASM must be byte-for-byte identical when rebuilt from the same
  source, toolchain, and lock file on a clean checkout.

### Checksum manifest

Publish an `artifacts.json` manifest alongside each versioned release:

```json
{
  "fixtureId": "conditional-payment",
  "version": "1.0.0",
  "files": {
    "conditional_payment.wasm": {
      "sha256": "<64 hex digits of the optimized WASM>",
      "sizeBytes": 12345
    },
    "interface.json": {
      "sha256": "<64 hex digits of the interface metadata>",
      "sizeBytes": 890
    }
  },
  "sourceRevision": "<full git commit SHA>",
  "rustcVersion": "1.82.0",
  "sorobanSdkVersion": "21.7.0"
}
```

`artifacts.json` is committed to the repository at the tag that corresponds to
the release. The backend allowlist references the manifest by version; the
harness verifies the WASM digest against `artifacts.json` before every use
(gate G2 in `FIXTURE_IDENTITY.md`).

### Review evidence

A pull request that publishes a new artifact version must include:

- The `artifacts.json` manifest with correct digests.
- A reproducibility attestation: a maintainer ran the build independently and
  confirmed the WASM digest matches.
- The diff between the previous and new source revision.
- Updated resource ceilings in `artifacts.json` if CPU, memory, or I/O
  measurements changed.

No artifact version may be re-published with different bytes. If a build error
produced the wrong bytes, increment the version and document the reason.

## Testnet Identity and Mainnet Guard

Esure is Testnet-only. The harness must enforce this at every layer so that an
accidental or adversarial Mainnet call is impossible.

### Network passphrase binding

The network passphrase is the canonical identifier for a Stellar network
instance. The harness reads it from its own server configuration, never from
scenario input or an HTTP caller. The only accepted value is:

```
Test SDF Network ; September 2015
```

This string must be compared byte-for-byte at three points:

1. **Scenario validation (offline).** Any scenario that names a network other
   than `testnet` is rejected before any code path that could reach a network.
2. **RPC client construction.** The SDK client is initialized with the
   hardcoded Testnet passphrase. If the configured RPC endpoint returns a
   different passphrase in a capability response, the harness aborts the run
   with a `network_mismatch` error.
3. **Deployment identity recording.** The passphrase stored in deployment
   identity (see `FIXTURE_IDENTITY.md`) must equal the hardcoded value; a
   mismatch triggers `fixture_stale` before any invocation.

### Contract ID provenance

A contract ID is derived from the deployer address, salt, and network passphrase.
The same source values on Mainnet produce a different contract ID, but the IDs
are not distinguished by format alone. The harness therefore enforces provenance
by:

- Never accepting a literal contract ID from scenario input (gate G1 in
  `FIXTURE_IDENTITY.md`).
- Resolving contract IDs only from deployment results obtained during the
  current run against the Testnet-bound RPC client.
- Recording the `networkPassphrase` with every stored deployment identity and
  rejecting any reuse that shows a different passphrase (gate G3).

### Explicit Testnet allowlist

The harness maintains an allowlist of approved fixture identifiers. Only
entries in this list may be deployed or invoked. The list is a source-code
constant (not a configuration file or database table) and is reviewed on every
change. Example schema:

```ts
const APPROVED_FIXTURES: ReadonlyMap<string, { versions: string[] }> = new Map([
  ["conditional-payment", { versions: ["1.0.0"] }],
]);
```

An identifier or version absent from the list produces a `fixture_not_allowed`
error with `retryable: false` before any network call.

### Negative Mainnet criteria

A conforming implementation must satisfy all of the following. Any CI check
that covers the harness should verify at least the first three:

| Criterion | Verification |
| --- | --- |
| No RPC call is made when `network` is not `testnet` | Unit test: validation rejects non-testnet before any SDK call. |
| The SDK client is never constructed with the Mainnet passphrase | Static grep: `Public Global Stellar Network ; September 2015` must not appear outside comments or test fixtures. |
| A scenario with a literal contract ID fails validation offline | Unit test: G1 gate rejects `contractId: C...` in scenario input. |
| Deployment identity with wrong passphrase triggers `fixture_stale` | Unit test: G3 gate rejects a stored identity whose `networkPassphrase` differs from configuration. |
| RPC endpoint is not caller-supplied | Code review: RPC URL comes only from server environment configuration. |

## Event Reporting: Size Caps and Sensitive-Value Treatment

Contract events are untrusted data produced by on-chain execution. Without
explicit bounds and redaction rules, a malformed or adversarially crafted event
could bloat a report, leak sensitive values, or surface raw XDR.

### Event count and byte caps

These limits apply to events collected during a single step (one invocation or
deployment transaction):

| Limit | Value | Rationale |
| --- | --- | --- |
| Maximum events recorded per step | 5 | Matches `eventCount` ceiling in `SIMULATION_RESOURCES.md`. A step that emits more than 5 events exceeds the resource budget and fails before submission. |
| Maximum encoded bytes for all events in one step | 2 048 bytes | Matches `eventBytes` ceiling in `SIMULATION_RESOURCES.md`. |
| Maximum topic string length | 64 bytes | Topics are short symbolic identifiers; longer values are truncated and flagged. |
| Maximum data value length (after type encoding) | 256 bytes | Enough for a numeric balance or a Strkey address; prevents storage of arbitrary blobs. |
| Maximum events recorded per report | 100 (5 events × 20 steps) | Bounded by `SCENARIO_LIMITS.steps`. |

Events beyond the per-step count cap are dropped and the step records
`events.status: "capped"`. Exceeding the byte cap fails the step with
`resource_limit_exceeded` (the event budget is part of the resource budget
enforced before submission).

### Stable ordering

Events from a single invocation are recorded in the order the network returns
them. The harness must not sort, deduplicate, or reorder events. If the
assertion type is `eventEmitted` with no position constraint, the assertion
matches the first qualifying event in network order.

### Redacted fields

The following must never appear in a stored event record:

| Sensitive value | Treatment |
| --- | --- |
| Secret keys and signing material | Must never reach the event pipeline; the harness does not log or store invocation authorization entries. |
| Raw XDR (topics, data, auth entries, result meta, diagnostic events) | Excluded entirely. Only decoded, type-validated values are stored. |
| RPC request IDs, endpoint URLs, response headers | Excluded from reports; retained only in structured internal logs if needed for debugging. |
| WASM bytes or the WASM hash of anything other than the allowlisted artifact | Excluded from event records and reports. |
| Footprint ledger keys and contract storage values | Counts only (see `SIMULATION_RESOURCES.md`). |

### Report contribution limits

Each event in a step result contributes the following fields only:

```json
{
  "contract": "<Strkey contract address, 56 chars>",
  "type": "<event type: contract | system | diagnostic>",
  "topics": ["<decoded topic string, ≤ 64 bytes each>"],
  "data": "<decoded data string, ≤ 256 bytes>"
}
```

`diagnostic` events must not appear in stored reports or API responses. They
may be used internally for debugging but must be explicitly excluded before
persistence.

### Sanitized example

```json
{
  "id": "release",
  "type": "invokeContract",
  "status": "passed",
  "events": {
    "status": "complete",
    "items": [
      {
        "contract": "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
        "type": "contract",
        "topics": ["released"],
        "data": "true"
      }
    ]
  }
}
```

If event decoding fails for any item (unexpected type, oversized value, missing
field), that item is replaced with:

```json
{ "status": "decode_error", "index": 0 }
```

A `decode_error` item does not fail the step, but it is counted against the
per-step event cap.



- Implementing contracts, backend execution, CLI support, or dashboard changes.
- Compiling, uploading, or executing arbitrary user-provided WASM.
- Mainnet deployment or invocation.
- Production audits, formal verification, or guarantees about third-party
  contract safety.
- General-purpose contract authoring, WASM build pipelines, or contract
  upgrade/administration scenarios.
- Defining a complete token standard or production token implementation.

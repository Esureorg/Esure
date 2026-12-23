# Contract Authorization Design

Status: **design only; runtime support is gated**. This document defines how
the conditional-payment fixture and the Esure harness handle authorization:
which addresses may call which functions, how expiry and nonces are enforced,
how the harness constructs authorization entries, and what the report says in
each outcome case. No secrets are stored; no signing material leaves the
runner process.

## Gate

This design is not implemented until the first fixture prototype is approved
(see [FIRST_FIXTURE_DECISION.md](./FIRST_FIXTURE_DECISION.md)) and a Scenario
v2 / report v2 design is accepted (see
[PROPOSAL.md](./PROPOSAL.md#schema-considerations)).

## Background: Soroban authorization model

Soroban's native authorization model uses `require_auth` / `require_auth_for_args`
calls inside contract code. During simulation and submission, the transaction
carries a list of `SorobanAuthorizationEntry` structures. Each entry binds a
signer public key, a contract invocation context (contract ID + function name +
argument hash), an expiry ledger, and a nonce to prevent replay. The network
validates these entries during transaction application; the harness never
implements its own signature verification.

The harness's job is to:

1. Identify which accounts must authorize each invocation.
2. Construct correct authorization entries with sound ledger expiry and
   unique nonces.
3. Sign entries with ephemeral keys that exist only in runner memory.
4. Record only the public key and outcome in the report; never the secret key,
   the signature bytes, or the authorization preimage.

## Signer identity

Each signer identity is a Stellar Ed25519 keypair. The harness derives one
keypair per named account in the scenario (identical to the classic runner's
existing approach). Secret keys exist only in runner memory for the duration of
a run and are discarded on completion or failure.

| Property | Value |
| --- | --- |
| Algorithm | Ed25519 (Stellar native) |
| Derivation | Random generation at run start; no deterministic seeds in production runs |
| Scope | One keypair per named scenario account; no shared or reused keys across runs |
| Lifetime | Runner memory only; zeroed/discarded when the run completes or fails |
| Report representation | Public key (G… Strkey) only; secret key is never written to any log, error, or report |

For local integration tests, keypairs are derived from fixed test seeds so that
contract IDs and authorization entries are reproducible (see
[TEST_STRATEGY.md](./TEST_STRATEGY.md#reproducible-fixtures)). Test-only seeds
must never appear in production configuration.

## Authorization entry construction

The harness builds one `SorobanAuthorizationEntry` per required signer per
invocation. Each entry contains:

| Field | Value set by harness |
| --- | --- |
| `credentials.type` | `SOROBAN_CREDENTIALS_ADDRESS` |
| `credentials.address.address` | The signer's public key |
| `credentials.address.nonce` | A unique 64-bit integer; see [Nonce policy](#nonce-policy) |
| `credentials.address.signatureExpirationLedger` | Current ledger + expiry window; see [Expiry policy](#expiry-policy) |
| `rootInvocation.contractAddress` | The contract being invoked (from deployment identity) |
| `rootInvocation.functionName` | The function name from the scenario step |
| `rootInvocation.args` | Argument hash as supplied by the Stellar SDK simulation result |
| `signature` | Ed25519 signature over the network-defined payload; computed by the harness |

The harness never constructs authorization trees with sub-invocations beyond
what the SDK's simulation result dictates. If a simulation result contains
sub-invocation auth requirements that exceed the fixture's documented interface,
the harness fails the step with `authorization_unexpected_subinvocation`.

## Expiry policy

Authorization entries carry a `signatureExpirationLedger`. The harness sets this
to:

```
signatureExpirationLedger = latestLedger + AUTHORIZATION_EXPIRY_LEDGERS
```

| Constant | Value | Rationale |
| --- | --- | --- |
| `AUTHORIZATION_EXPIRY_LEDGERS` | `60` | ~5 minutes at 5-second ledger close. Long enough to survive confirmation latency and bounded retries; short enough that a leaked or replayed entry cannot be used after the run ends. |
| Minimum allowed | `10` | Guarantees the entry survives at least one confirmation cycle even under slow ledger close. |
| Maximum allowed | `120` | ~10 minutes; prevents entries from being valid long after a run should have finished. |

The harness reads `latestLedger` from the same simulation RPC response used to
obtain resource data. If `latestLedger` is unavailable, the step fails with
`simulation_unavailable` before constructing any authorization entry.

## Nonce policy

Each authorization entry carries a `nonce` that prevents replay on the network.
The nonce is a signed 64-bit integer.

| Rule | Detail |
| --- | --- |
| Source | Cryptographically random 64-bit value generated per authorization entry per run |
| Uniqueness scope | Per `(contractId, signerAddress)` pair within a run |
| Persistence | Never persisted; exists in runner memory only |
| Report content | Nonce values are never written to reports, logs, or errors |

The network rejects a transaction if any authorization entry carries a nonce
that has already been consumed for that `(contractId, signerAddress)` pair on
this ledger. Because each run deploys a fresh contract instance, nonce
collisions across runs are structurally impossible for the default run-scoped
deployment model.

## Per-function authorization requirements (conditional-payment fixture)

| Function | Required signer | Authorization type |
| --- | --- | --- |
| `create` | `depositor` account | `require_auth` on the depositor address |
| `release` | `recipient` account | `require_auth` on the recipient address |
| `refund` | `depositor` account | `require_auth` on the depositor address |
| `get` | None | Read-only; no authorization entry needed |

The harness infers required signers from the scenario step's `source` field and
the fixture's published interface metadata. It does not accept signer overrides
from scenario input.

## Outcome cases

The harness must distinguish all of the following cases explicitly in the report.
An authorization failure must never appear as a passing or silently skipped step.

### Case A — Valid authorization (success)

All required signers are present, the nonce is unique, and the expiry ledger is
in the future when the transaction is applied.

```json
{
  "id": "release",
  "type": "invokeContract",
  "status": "passed",
  "message": "release succeeded; authorized by recipient.",
  "authorization": {
    "status": "authorized",
    "signers": ["G<recipient-public-key>"]
  }
}
```

### Case B — Absent authorization

The contract's `require_auth` check fails because no authorization entry was
provided for the required signer. This is detected during simulation.

```json
{
  "id": "release",
  "type": "invokeContract",
  "status": "failed",
  "message": "Authorization required by recipient was not provided.",
  "authorization": {
    "status": "absent",
    "requiredSigner": "G<recipient-public-key>",
    "providedSigners": []
  },
  "error": {
    "code": "authorization_absent",
    "category": "validation",
    "retryable": false
  }
}
```

### Case C — Wrong signer (unauthorized)

An authorization entry was provided but signed by an address that the contract
does not accept for this function (for example, `depositor` trying to call
`release`).

```json
{
  "id": "release",
  "type": "invokeContract",
  "status": "failed",
  "message": "Authorization check failed: depositor is not authorized to call release.",
  "authorization": {
    "status": "unauthorized",
    "requiredSigner": "G<recipient-public-key>",
    "providedSigners": ["G<depositor-public-key>"]
  },
  "error": {
    "code": "authorization_unauthorized",
    "category": "validation",
    "retryable": false
  }
}
```

### Case D — Stale authorization (expired entry)

The authorization entry's `signatureExpirationLedger` was in the past when the
transaction was applied. This can happen if the confirmation wait exceeded the
expiry window.

```json
{
  "id": "release",
  "type": "invokeContract",
  "status": "failed",
  "message": "Authorization entry for recipient expired before the transaction was confirmed.",
  "authorization": {
    "status": "stale",
    "signers": ["G<recipient-public-key>"],
    "expirationLedger": 123456,
    "confirmedLedger": 123520
  },
  "error": {
    "code": "authorization_stale",
    "category": "network",
    "retryable": true
  }
}
```

`authorization_stale` uses `retryable: true` because the same invocation can
succeed if resubmitted with a fresh authorization entry. The harness may retry
once automatically within the confirmation wait window; it must not retry
indefinitely.

### Case E — Unexpected sub-invocation auth requirement

Simulation returned authorization requirements for sub-invocations that the
fixture's published interface does not document.

```json
{
  "id": "release",
  "type": "invokeContract",
  "status": "failed",
  "message": "Simulation required authorization for an unexpected sub-invocation; run stopped.",
  "error": {
    "code": "authorization_unexpected_subinvocation",
    "category": "validation",
    "retryable": false
  }
}
```

## Authorization fields in reports

The `authorization` object on a step is optional (absent for `get` calls and
for classic steps). When present it must conform to these rules:

- `status` is one of: `authorized`, `absent`, `unauthorized`, `stale`,
  `unexpected_subinvocation`.
- `signers` and `requiredSigner` contain only public keys (G… Strkey); never
  secret keys, signatures, nonces, or XDR bytes.
- Maximum `signers` array length: 10 (no fixture requires more than 2).
- Maximum field value lengths follow the same rules as other report string
  fields: public keys are at most 56 characters; `message` is at most 512
  characters.
- The `authorization` object must never contain `nonce`, `signature`,
  `preimage`, `secretKey`, or any raw XDR field.

## No stored secrets

The harness is stateless with respect to signing material:

- Secret keys are generated fresh at run start and never written to the
  database, file system, logs, or reports.
- Authorization entry signatures are computed in memory and transmitted only
  inside the signed transaction envelope sent to the network.
- If a run is interrupted mid-flight, any in-memory keys are lost; the next
  run generates new ones. No recovery of incomplete runs using old keys is
  possible or attempted.
- The report stores public keys for diagnostic traceability, not for
  re-signing.

## Relationship to fixture identity and resource evidence

Authorization expiry depends on the current ledger, which is read during
simulation. The same simulation call that returns resource evidence also
provides `latestLedger`. A simulation failure (`unavailable`) therefore blocks
both resource checks and authorization entry construction, failing the step
once with a single `simulation_unavailable` error.

Authorization resource use (CPU instructions consumed by `require_auth`
verification) is included in the simulated `cpuInstructions` metric and is
therefore covered by the ceiling in
[SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md).

## Dependencies

- [FIRST_FIXTURE_DECISION.md](./FIRST_FIXTURE_DECISION.md): fixture interface
  and per-function auth requirements.
- [SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md): resource ceilings that
  bound auth-related CPU and memory use.
- [FIXTURE_IDENTITY.md](./FIXTURE_IDENTITY.md): contract ID required for
  authorization entry construction.
- [TEST_STRATEGY.md](./TEST_STRATEGY.md): acceptance coverage for all outcome
  cases above.

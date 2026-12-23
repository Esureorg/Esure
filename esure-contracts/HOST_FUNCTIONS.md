# Host Function Allow/Deny Surface

Status: **design only; runtime support is gated**. This document defines which
Soroban host functions approved fixtures may use, which are denied, how the
harness detects unsupported calls during offline validation and simulation, and
what the report says in each case. It does not add contract code, a runtime,
or a WebAssembly interpreter.

## Gate

This document is not implemented until the first fixture prototype is approved
(see [FIRST_FIXTURE_DECISION.md](./FIRST_FIXTURE_DECISION.md)) and a Scenario
v2 / report v2 design is accepted (see
[PROPOSAL.md](./PROPOSAL.md#schema-considerations)).

## Background

Soroban contracts call the network through a stable set of host functions
exposed by the Stellar protocol. Each host function has well-defined
side-effect categories: some read ledger state, some write it, some emit
events, some perform cryptographic operations, and some interact with the
network environment. A few categories are incompatible with Esure's
Testnet-only, reproducible, run-scoped execution model.

Esure does not embed a WebAssembly runtime and cannot intercept host calls
at the WASM level. Instead it enforces the allow/deny surface at two
checkpoints:

1. **Offline (interface metadata review):** The fixture's published interface
   metadata lists which host function categories the contract uses. This is
   checked before any network call.
2. **Simulation (RPC diagnostic events):** The Stellar SDK's simulation result
   may include diagnostic events that record host function invocations. The
   harness scans these for denied categories and fails the step if any are
   found.

Enforcement at both checkpoints provides defense in depth without requiring a
local WASM interpreter.

## Host function categories

Soroban host functions group into the categories below. The table uses the
category names from the Stellar protocol specification; individual function
names within each category are listed in the [per-category detail](#per-category-detail)
section.

| Category | Allow/Deny | Rationale |
| --- | --- | --- |
| `ledger_read` | **Allowed** | Read-only ledger access is safe, reproducible, and bounded by `readOnlyEntries` and `diskReadBytes` ceilings. |
| `ledger_write` | **Allowed** | Writes to contract instance and persistent storage are the fixture's primary mechanism; bounded by `readWriteEntries` and `writeBytes` ceilings. |
| `contract_events` | **Allowed** | Emitting contract events is required for diagnostic value; bounded by `eventCount` and `eventBytes` ceilings. |
| `crypto` | **Allowed** | Hashing (SHA-256, Keccak) is stateless, deterministic, and bounded by CPU ceilings. Signature verification is used by `require_auth`. |
| `address` | **Allowed** | Converting between address representations and calling `require_auth` / `require_auth_for_args` is required for the authorization model. |
| `buf` | **Allowed** | Buffer manipulation (copy, slice, length) is stateless and bounded by memory ceilings. |
| `int` | **Allowed** | Integer arithmetic and conversion are stateless and bounded by CPU ceilings. |
| `map` / `vec` | **Allowed** | Immutable map and vector operations are stateless and bounded by memory and CPU ceilings. |
| `string` | **Allowed** | String construction and conversion; bounded by memory ceilings. No I/O side effects. |
| `prng` | **Denied** | Pseudo-random number generation produces non-deterministic results across ledgers and runs. Fixtures must not depend on PRNG output. |
| `ledger_time` | **Conditional — read-only** | `get_current_contract_address` and `get_ledger_sequence` / `get_ledger_timestamp` are allowed for expiry enforcement; writing or setting ledger time is not a host function and is not applicable. See note below. |
| `deploy` | **Denied in scenario input; allowed internally** | The harness deploys contracts via the SDK's upload-and-deploy flow, not via a `deployContract` host call inside a fixture. A fixture must not call `deploy` on itself or on other contracts. |
| `call` | **Denied (cross-contract calls)** | Cross-contract calls make execution trees unbounded, introduce dependencies on contracts outside Esure's allowlist, and can produce side effects that cannot be bounded or explained in a report. |
| `system_diagnostic` | **Denied in reports** | Diagnostic events from the host are consumed by the harness for validation; they are never forwarded to the report. |

> **Ledger time note.** A fixture may read `get_ledger_sequence()` and
> `get_ledger_timestamp()` for expiry checks. It must not attempt to set ledger
> time (not a host function), and unit tests must override ledger time
> explicitly rather than reading wall-clock time (see
> [TEST_STRATEGY.md](./TEST_STRATEGY.md#reproducible-fixtures)).

## Per-category detail

### Allowed: `ledger_read`

| Host function | Notes |
| --- | --- |
| `get_contract_data` | Read instance, persistent, or temporary storage entries. Bounded by `readOnlyEntries`. |
| `has_contract_data` | Existence check; same bounds as `get_contract_data`. |
| `get_contract_instance` | Read the contract's own instance entry. |

### Allowed: `ledger_write`

| Host function | Notes |
| --- | --- |
| `put_contract_data` | Write instance, persistent, or temporary storage. Bounded by `readWriteEntries` and `writeBytes`. |
| `del_contract_data` | Delete a storage entry. Bounded by `readWriteEntries`. |
| `extend_contract_data_ttl` | Extend TTL of a storage entry. Permitted for the conditional-payment fixture's data record. |
| `extend_contract_instance_ttl` | Extend TTL of the contract instance. Permitted. |

### Allowed: `contract_events`

| Host function | Notes |
| --- | --- |
| `contract_event` | Emit one contract event. Bounded by `eventCount` (5) and `eventBytes` (2 048). |

### Allowed: `crypto`

| Host function | Notes |
| --- | --- |
| `compute_hash_sha256` | Stateless; bounded by CPU. |
| `compute_hash_keccak256` | Stateless; bounded by CPU. |
| `verify_sig_ed25519` | Used internally by `require_auth`. |

### Allowed: `address`

| Host function | Notes |
| --- | --- |
| `require_auth` | Required for the authorization model (see [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md)). |
| `require_auth_for_args` | Scoped auth variant; same rules. |
| `address_to_strkey` / `strkey_to_address` | Address representation conversion; stateless. |

### Denied: `prng`

| Host function | Denial reason |
| --- | --- |
| `prng_reseed` | Non-deterministic across runs; output depends on ledger entropy. |
| `prng_u64_in_inclusive_range` | Non-deterministic. |
| `prng_vec_shuffle` | Non-deterministic. |

A fixture whose interface metadata lists `prng` use is rejected at the
artifact review stage. If simulation diagnostic events reveal a `prng` call,
the step fails with `host_function_denied`.

### Denied: cross-contract `call`

| Host function | Denial reason |
| --- | --- |
| `call` | Invokes another contract; makes the call tree unbounded and introduces unallowlisted dependencies. |
| `try_call` | Same as `call`; denial applies to the error-handling variant too. |

### Denied in fixture code: `deploy`

| Host function | Context |
| --- | --- |
| `create_contract` | The harness deploys fixtures via the SDK upload-and-deploy flow. A fixture must not deploy other contracts from within its own code. |
| `upload_wasm` | Same reasoning; fixture code must not upload WASM. |

The harness itself uses the SDK-level deploy flow; this is not a host function
call from within the fixture.

### Never forwarded: `system_diagnostic`

Diagnostic events (error details, debug traces) emitted by the host are
consumed by the harness for validation purposes only. They are not included in
run reports. If a step fails due to a denied host function detected in
diagnostic events, the report contains the structured error code and a human
message; raw diagnostic event XDR is never forwarded.

## Offline validation

Offline validation runs before any network call and uses the fixture's
published interface metadata. It checks:

1. **Category allowlist.** The metadata's `usedHostFunctionCategories` field
   lists every host function category the contract uses. Any category not in
   the allowed set causes an immediate `host_function_denied` validation error.
2. **Cross-contract call absence.** If the metadata indicates any `call` or
   `try_call` usage, the fixture is rejected regardless of other categories.
3. **PRNG absence.** Same: any `prng` usage rejects the fixture.
4. **Deploy absence.** A fixture must not list `deploy` in its used categories.

Offline validation is gate G2-equivalent (runs before network calls) and uses
the same error code and category:

```json
{
  "status": "failed",
  "error": {
    "code": "host_function_denied",
    "category": "validation",
    "retryable": false,
    "message": "Fixture conditional-payment@1.0.0 declares use of denied host function category 'prng'; run stopped before any network call.",
    "fixtureId": "conditional-payment",
    "version": "1.0.0",
    "deniedCategory": "prng"
  }
}
```

## Simulation-time detection

During simulation, the harness scans RPC diagnostic events for denied host
function calls. If any are found, the step fails before the transaction is
submitted:

```json
{
  "id": "create",
  "type": "invokeContract",
  "status": "failed",
  "message": "Simulation detected a denied host function call ('call'); transaction was not submitted.",
  "error": {
    "code": "host_function_denied",
    "category": "validation",
    "retryable": false,
    "deniedCategory": "call"
  }
}
```

Rules for simulation-time detection:

- The harness must scan diagnostic events only when the RPC returns them.
  Missing diagnostic events (RPC provider does not support them) do not cause
  a failure; offline validation is the primary gate.
- Raw diagnostic event XDR, event topics, event data, and RPC internals must
  not appear in the report. Only the denied category name is included.
- `deniedCategory` is a single string naming the first denied category found.
  If multiple denied categories appear, only the first is reported.
- `error.retryable` is `false`: the same contract code will produce the same
  denied call on every run.

## Stable report behavior for unsupported calls

The `host_function_denied` error code has consistent behavior across both
detection checkpoints:

| Property | Value |
| --- | --- |
| `error.code` | `host_function_denied` |
| `error.category` | `validation` |
| `error.retryable` | `false` |
| Step `status` | `failed` |
| Transaction submitted | Never — the run stops before submission |
| Diagnostic event XDR in report | Never |
| Resource evidence | Included if simulation ran before denial was detected; omitted if denial was caught offline |

A denied host function call is always a hard failure. It is not a negative
assertion result, not a contract-level error code, and not retryable. The
fixture or its metadata must be corrected by a maintainer before the scenario
can be run again.

## Interface metadata format

Each published artifact includes an `interfaceMetadata.json` file. The
host-function-relevant fields are:

```json
{
  "fixtureId": "conditional-payment",
  "version": "1.0.0",
  "usedHostFunctionCategories": [
    "ledger_read",
    "ledger_write",
    "contract_events",
    "crypto",
    "address",
    "buf",
    "int"
  ],
  "crossContractCalls": false,
  "usesPrng": false,
  "deploysContracts": false
}
```

`usedHostFunctionCategories` must list every category the contract uses,
verified by static analysis of the compiled WASM at artifact publication time.
The three boolean flags are redundant convenience fields that make offline
validation checks explicit and auditable without parsing the full category list.

If `usedHostFunctionCategories` is absent or malformed, the harness treats the
artifact as failing gate G2 (`fixture_digest_mismatch`) because the metadata is
incomplete.

## Relationship to other design documents

- Resource ceilings in [SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md)
  bound CPU, memory, and I/O for all allowed host function calls.
- Authorization host functions (`require_auth`, `require_auth_for_args`) are
  detailed in [CONTRACT_AUTHORIZATION.md](./CONTRACT_AUTHORIZATION.md).
- The artifact digest check (G2) in
  [FIXTURE_IDENTITY.md](./FIXTURE_IDENTITY.md) covers the interface metadata
  file as well as the WASM bytes.
- Local unit tests must assert that no denied host function category is reachable
  from any public entry point; see
  [TEST_STRATEGY.md](./TEST_STRATEGY.md).

## Dependencies

- [FIRST_FIXTURE_DECISION.md](./FIRST_FIXTURE_DECISION.md): fixture interface
  that determines which allowed categories are actually used.
- [SIMULATION_RESOURCES.md](./SIMULATION_RESOURCES.md): resource ceilings that
  bound all allowed host function usage.
- [FIXTURE_IDENTITY.md](./FIXTURE_IDENTITY.md): artifact review gate that
  includes interface metadata validation.
- [TEST_STRATEGY.md](./TEST_STRATEGY.md): regression coverage for denied host
  function detection at both checkpoints.

# Esure Backend API

## Conventions

- Base path: `/api/v1`
- Content type: `application/json`
- Identifiers: UUID strings
- Timestamps: UTC ISO 8601 strings
- Amounts: decimal strings, never floating-point JSON numbers
- MVP network: `testnet`

The backend publishes its machine-readable OpenAPI 3.1 document at
`GET /openapi.json`.

## Health

### `GET /health`

```json
{
  "status": "ok",
  "network": "testnet"
}
```

## Canonical scenario schema

### `GET /api/v1/schemas/scenario-v1.json`

Returns the canonical machine-readable JSON Schema for scenario definitions at schema version 1.
Served directly from the authoritative TypeScript definition with `Content-Type: application/json`.
Note that JSON Schema alone cannot express all semantic constraints (such as exactly one native asset, valid identifier references, Stellar signed 64-bit stroop limits, secret seed prohibitions, and 16 384 byte payload limit), which are enforced by the validator.

## List scenarios

### `GET /api/v1/scenarios`

Supports conditional GET via deterministic `ETag` and `Cache-Control: no-cache` headers.
For ETag-enabled GET resources, `If-None-Match` accepts a bounded list of up to
32 entity tags (within an 8 KiB header), weak tags, or the wildcard `*`.
Weak and strong tags use weak comparison for these GET requests. Malformed or
over-limit values do not match; a matching validator returns `304 Not Modified`
with an empty body.

```json
{
  "items": [
    {
      "id": "issued-asset-payment",
      "version": 1,
      "name": "Issued asset payment",
      "description": "Issue a test asset and send it through a trustline."
    }
  ]
}
```

## Read a scenario

### `GET /api/v1/scenarios/{scenarioId}`

Returns the public scenario definition or `404` when it is unavailable.

## Read immutable published versions

- `GET /api/v1/scenarios/{scenarioId}/versions` lists bounded version history.
- `GET /api/v1/scenarios/{scenarioId}/versions/{version}` returns one exact version.
- `GET /api/v1/scenarios/{scenarioId}/versions/{version}/export?format=json|yaml`
  exports that version.

These read-only routes require explicitly enabled PostgreSQL published mode.
Public scenario create, update, archive, and delete routes remain disabled.

### Exact-version scenario execution flow

1. **Discover scenarios or paginated version history:**

```bash
curl -s http://localhost:3001/api/v1/scenarios
curl -s "http://localhost:3001/api/v1/scenarios/issued-asset-payment/versions?limit=20&cursor=2"
```

When published persistence mode is disabled, `/versions` and `/versions/{version}` return `503 PERSISTENCE_REQUIRED`. When a scenario has no matching entries, `/versions` returns `404 SCENARIO_NOT_FOUND`.

2. **Inspect or export an exact version (published mode):**

```bash
curl -s http://localhost:3001/api/v1/scenarios/issued-asset-payment/versions/1
```

3. **Execute an exact version:**

```bash
curl -s -X POST http://localhost:3001/api/v1/runs \
  -H "content-type: application/json" \
  -d '{"scenarioId":"issued-asset-payment","scenarioVersion":1,"inputs":{}}'
```

4. **Missing or mismatched version responses:**
- In published mode, requesting a non-existent `scenarioVersion` returns `404 SCENARIO_VERSION_NOT_FOUND`.
- In disabled (bundled) mode, requesting a `scenarioVersion` that differs from the bundled version returns `409 SCENARIO_VERSION_MISMATCH`.

## Start a run

### `POST /api/v1/runs`

Request:

```json
{
  "scenarioId": "issued-asset-payment",
  "scenarioVersion": 1,
  "inputs": {}
}
```

- `scenarioVersion` (optional integer, >= 1): Selects an exact published scenario version. Omitting `scenarioVersion` executes the latest version from the active catalogue source. When run in disabled (bundled) mode, providing a version that mismatches the bundled version returns `409 SCENARIO_VERSION_MISMATCH`.
- `Idempotency-Key` (optional header, 1–128 chars): Deduplicates run creation within a 24-hour retention window. Sending the same key and identical request returns the existing run. Reusing the key with a different request returns `409 IDEMPOTENCY_CONFLICT`. If store capacity is reached, returns `503 IDEMPOTENCY_CAPACITY`.

Accepted response (`202`):

```json
{
  "id": "6e43bd3a-2278-4eaa-901e-f89d733d92e1",
  "status": "requested",
  "scenarioId": "issued-asset-payment",
  "scenarioVersion": 1,
  "createdAt": "2026-08-06T12:00:00.000Z"
}
```

Catalogued scenarios remain supported. To execute a validated client-supplied
Scenario Schema v1 definition, POST the raw JSON or YAML document to
`/api/v1/runs/definitions` using `application/json`, `application/yaml`, or
`text/yaml`. The `Idempotency-Key` header is also supported on this route. Validate without execution at `/api/v1/scenarios/validate`.

## Idempotency and report retention

The `Idempotency-Key` header (optional, 1–128 characters) deduplicates run
creation. The store is **process-local and in-memory**: entries are keyed by the
header value, bound to a canonical fingerprint of the request, retained for
24 hours from creation, and capped at 1000 entries. The same store is shared by
`POST /api/v1/runs` and `POST /api/v1/runs/definitions`.

Request header example:

```bash
curl -X POST http://localhost:3001/api/v1/runs \
  -H "content-type: application/json" \
  -H "Idempotency-Key: 7f3c2a9e-1b4d-4e6f-8a2b-9c0d1e2f3a4b" \
  -d '{"scenarioId":"issued-asset-payment","inputs":{}}'
```

The same header works on the definition route:

```bash
curl -X POST http://localhost:3001/api/v1/runs/definitions \
  -H "content-type: application/json" \
  -H "Idempotency-Key: 7f3c2a9e-1b4d-4e6f-8a2b-9c0d1e2f3a4b" \
  -d '{"schemaVersion":1,"id":"my-scenario","name":"My scenario","steps":[],"assertions":[]}'
```

### Replay

Sending the same key with an identical request returns the existing run
(`202`) without re-executing it. The response body is the same run metadata
that was returned when the run was first created.

### Conflict

Reusing a key with a different request returns `409 IDEMPOTENCY_CONFLICT`. The
error does not reveal the original request body or any details of the stored
run beyond the conflict itself. Use a new key for each logically distinct
request.

### Capacity

The process-local store defaults to 1000 entries and can be configured from
1 to 100000 with `IDEMPOTENCY_MAX_ENTRIES`. If it is full, a new key returns
`503 IDEMPOTENCY_CAPACITY`. Retry after existing entries expire or use a key
that is already stored.

### Process restart

Entries are lost when the backend process restarts. A request retried after a
restart with the same key is treated as new and creates a new run; it is not
deduplicated against the pre-restart run.

### Expired reports

Idempotency entries default to 24 hours and can be configured from 1 minute to
7 days with `IDEMPOTENCY_RETENTION_MS`. This window is independent of run report
retention (`RUN_RETENTION_MS`), which defaults to 1 hour and is bounded to at
most 24 hours. A replay within the idempotency window but after the report has
expired returns the existing run metadata, but the report may no longer be
retrievable: `GET /api/v1/runs/{runId}/report` returns `404` when the run is
unknown and `409` when the run is not complete. Clients that need the report
should download it promptly after completion rather than rely on replay.

### Multi-instance deployments

Multi-instance deduplication is **not currently guaranteed**. Because the store
is process-local, two requests with the same key routed to different backend
instances are not deduplicated and may create two runs. Distributed
idempotency would require a shared store such as a database.

## Read a run

### `GET /api/v1/runs/{runId}`

```json
{
  "id": "6e43bd3a-2278-4eaa-901e-f89d733d92e1",
  "scenarioId": "issued-asset-payment",
  "scenarioVersion": 1,
  "scenarioSchemaVersion": 1,
  "scenarioContentHash": "sha256:...",
  "network": "testnet",
  "status": "passed",
  "createdAt": "2026-08-06T12:00:00.000Z",
  "completedAt": "2026-08-06T12:00:08.000Z",
  "steps": [],
  "assertions": [],
  "summary": {
    "stepsPassed": 4,
    "stepsFailed": 0,
    "assertionsPassed": 1,
    "assertionsFailed": 0
  }
}
```

## Download a report

### `GET /api/v1/runs/{runId}/report`

Returns the final sanitized report as a JSON attachment. An unfinished run
returns `409`.

## Error envelope

```json
{
  "error": {
    "code": "SCENARIO_NOT_FOUND",
    "message": "The requested scenario is not available.",
    "requestId": "req_01J...",
    "details": []
  }
}
```

Errors must not expose secret keys, raw internal exceptions, or configuration.

## Error codes

Codes are grouped by where they surface. HTTP envelope codes are returned on
the failing request; run error codes appear inside the report `error` object of
a terminal run. Retry guidance for Testnet service issues is summarised in the
[docs troubleshooting guide](./README.md#troubleshooting).

### HTTP envelope codes

| Code | Status | Meaning |
| --- | --- | --- |
| `INVALID_REQUEST` | 400 | Body, headers, or query parameters failed request-level validation |
| `INVALID_SCENARIO` | 400 | Scenario definition violated a semantic constraint |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Request content type is not JSON or YAML |
| `SCENARIO_NOT_FOUND` | 404 | Requested scenario is unavailable |
| `SCENARIO_VERSION_NOT_FOUND` | 404 | Requested published scenario version is unavailable |
| `RUN_NOT_FOUND` | 404 | Requested run is unknown or its retained report expired |
| `SCENARIO_VERSION_MISMATCH` | 409 | Requested version does not match the bundled catalogue version |
| `IDEMPOTENCY_CONFLICT` | 409 | `Idempotency-Key` reused with a different request body |
| `RUN_NOT_COMPLETE` | 409 | Report requested before the run reached a terminal status |
| `RATE_LIMITED` | 429 | Request rate exceeded the configured window; honour `Retry-After` |
| `IDEMPOTENCY_CAPACITY` | 503 | Idempotency store reached its entry cap; retry later or omit the key |
| `PERSISTENCE_REQUIRED` | 503 | Route needs `PERSISTENCE_MODE=published` |
| `DATABASE_UNAVAILABLE` | 503 | Published catalogue database is temporarily unavailable |
| `CATALOGUE_INTEGRITY_ERROR` | 503 | Published catalogue failed its integrity check |
| `INTERNAL_ERROR` | 500 | Unexpected server-side failure; details are sanitized |

Rate-limited responses (except the liveness endpoint) include `X-RateLimit-Limit`,
`X-RateLimit-Remaining`, and `X-RateLimit-Reset`. The reset header is the
integer number of seconds until the client's fixed-window boundary, not an
absolute timestamp. At the boundary the expired window is replaced before the
request is counted, and the response reports the duration of the new window.

### Run error codes

These appear as `error.code` inside a terminal run report or a failed
`POST /api/v1/runs` response. The `retryable` flag accompanies each one.

| Code | Category | Retryable | Meaning |
| --- | --- | --- | --- |
| `NETWORK_UNAVAILABLE` | network | Yes | Stellar network execution failed during a step |
| `FRIENDBOT_UNAVAILABLE` | network | Yes | Friendbot funding request timed out or failed |
| `HORIZON_UNAVAILABLE` | network | Yes | Horizon submission, lookup, or account load timed out |
| `STELLAR_TRANSACTION_FAILED` | stellar | Varies | Stellar rejected a transaction; see the result code reference below |
| `ASSERTION_FAILED` | stellar | No | An assertion observed a value that did not match its expectation |
| `RUNNER_AT_CAPACITY` | capacity | Yes | No free run slots; response carries `Retry-After: 5` |
| `SERVER_DRAINING` | capacity | Yes | Graceful shutdown in progress; response carries `Retry-After: 60` |
| `STEP_TIMEOUT` | timeout | Yes | A step exceeded `STEP_TIMEOUT_MS` |
| `RUN_TIMEOUT` | timeout | Yes | The run exceeded `RUN_TIMEOUT_MS` |
| `OPTIMISTIC_CONCURRENCY_CONFLICT` | internal | Yes | Persisted run state was modified by another writer |
| `SERVER_SHUTDOWN` | internal | Yes | Run cancelled by server shutdown or marked failed by orphan cleanup |
| `ORPHANED_RUN` | internal | No | Persisted run marked failed by the operator cleanup tool after a process exit |
| `INTERNAL_ERROR` | internal | No | Unexpected execution failure with sanitized details |

Codes not listed here should be treated as opaque; clients must ignore unknown
additive codes and unknown fields per the format compatibility policy.

## Report field reference

The final sanitized report is the authoritative record of a completed run. This section explains each field using a complete annotated example.

### Terminal vs. active reports

- **Terminal reports** (status `passed` or `failed`) are complete and may be downloaded using `GET /api/v1/runs/{runId}/report`.
- **Active reports** (status `requested`, `validating`, or `running`) are not yet complete. Downloading an active report returns `409 CONFLICT` with message "run is not complete". Polling `GET /api/v1/runs/{runId}` returns the run metadata but not the downloadable report attachment.

### Report structure

```json
{
  "id": "48f2c1a3-7d22-4b1f-8c3e-9a5e2b1c4d0f",
  "scenarioId": "issued-asset-payment",
  "scenarioVersion": 1,
  "scenarioSchemaVersion": 1,
  "scenarioContentHash": "sha256:3e8f4a7c1b2d5f6e9a0c8d3e7f2a4b6c5d8e1f3a4b7c9d2e5f8a0c3e6f9b1d4",
  "network": "testnet",
  "status": "passed",
  "createdAt": "2026-10-20T14:32:15.000Z",
  "completedAt": "2026-10-20T14:32:23.000Z",
  "steps": [
    {
      "id": "create-trustline",
      "type": "changeTrust",
      "status": "passed",
      "transactionHash": "8d1a9c2f4e7b6a3d5c8e1f9a2b4d6e8f7c9a1b3d5e7f9a0c2d4e6f8a9b1c3d",
      "ledger": 899456,
      "stellarTransactionCode": "tx_success",
      "stellarOperationCodes": [],
      "message": "Account GXYZ... established trustline to TESTUSD issued by GABC...",
      "startedAt": "2026-10-20T14:32:16.000Z",
      "completedAt": "2026-10-20T14:32:18.000Z",
      "durationMs": 2150
    },
    {
      "id": "issue-asset",
      "type": "payment",
      "status": "passed",
      "transactionHash": "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a",
      "ledger": 899457,
      "stellarTransactionCode": "tx_success",
      "stellarOperationCodes": [],
      "message": "Issuer GABC... paid 100.0000000 TESTUSD to customer GXYZ...",
      "startedAt": "2026-10-20T14:32:18.500Z",
      "completedAt": "2026-10-20T14:32:20.000Z",
      "durationMs": 1500
    }
  ],
  "assertions": [
    {
      "type": "balanceEquals",
      "status": "passed",
      "expected": "100.0000000",
      "actual": "100.0000000",
      "message": "Account GXYZ... holds exactly 100.0000000 TESTUSD"
    },
    {
      "type": "trustlineExists",
      "status": "passed",
      "expected": true,
      "actual": true,
      "message": "Account GXYZ... has an active trustline to TESTUSD issued by GABC..."
    },
    {
      "type": "stepSucceeded",
      "status": "passed",
      "expected": true,
      "actual": true,
      "message": "Step issue-asset succeeded"
    }
  ],
  "summary": {
    "stepsPassed": 2,
    "stepsFailed": 0,
    "assertionsPassed": 3,
    "assertionsFailed": 0
  }
}
```

### Field explanations

#### Provenance
- **id** (UUID): Unique identifier for this run. Use it to retrieve the run status or download this report.
- **scenarioId** (string): The scenario definition that was executed (e.g., `issued-asset-payment`).
- **scenarioVersion** (integer): The version of the scenario definition executed (e.g., `1`).
- **scenarioSchemaVersion** (integer): Always `1` in the current API.
- **scenarioContentHash** (string): SHA-256 digest of the scenario definition; used to detect changes to a scenario across runs.
- **network** (string): Always `testnet` in the current API.

#### Timeline
- **createdAt** (ISO-8601): When the run was requested.
- **completedAt** (ISO-8601, optional): When the run finished execution. Absent if the run is still active.

#### Run outcome
- **status** (string): One of `requested`, `validating`, `running`, `passed`, or `failed`.
  - `requested`: Run accepted but not yet started.
  - `validating`: Scenario definition is being validated.
  - `running`: Steps and assertions are executing.
  - `passed`: All assertions passed.
  - `failed`: One or more assertions failed, or an execution error occurred.

#### Steps (executed operations)
Each step in the `steps` array represents one submitted transaction:

- **id** (string): Step identifier from the scenario definition (e.g., `create-trustline`).
- **type** (string): Operation type (e.g., `changeTrust`, `payment`, `manageSellOffer`).
- **status** (string): `passed` if Stellar accepted the transaction, `failed` if rejected.
- **transactionHash** (string, optional): The transaction hash on Horizon. Present only if the transaction was submitted to the ledger.
- **ledger** (integer, optional): The ledger sequence number that included this transaction.
- **stellarTransactionCode** (string): The top-level response from Stellar (e.g., `tx_success`, `tx_failed`, `tx_too_late`).
- **stellarOperationCodes** (array): Per-operation result codes from Stellar. Empty if the transaction succeeded. Contains one or more codes if operations failed.
- **message** (string): Plain-English summary of the step result.
- **startedAt** (ISO-8601, optional): When this step execution began.
- **completedAt** (ISO-8601, optional): When this step execution finished.
- **durationMs** (integer, optional): Elapsed time in milliseconds, derived from a monotonic clock.

#### Assertions (test outcomes)
Each assertion in the `assertions` array represents a deterministic check evaluated after execution:

- **type** (string): Assertion type (e.g., `balanceEquals`, `stepSucceeded`, `stepFailedWith`).
- **status** (string): `passed` if the assertion matched, `failed` if it did not.
- **expected** (mixed): The expected value from the scenario definition. Type depends on the assertion (string for balances, boolean for existence checks, array of codes for `stepFailedWith`).
- **actual** (mixed): The observed value. May be `null` if the evidence could not be retrieved (e.g., a transaction lookup failed).
- **message** (string): Plain-English explanation of the assertion result.

#### Summary
- **stepsPassed** (integer): Count of steps with status `passed`.
- **stepsFailed** (integer): Count of steps with status `failed`.
- **assertionsPassed** (integer): Count of assertions with status `passed`.
- **assertionsFailed** (integer): Count of assertions with status `failed`.

#### Error (optional)
If the run status is `failed`, an `error` object may be present:

```json
{
  "code": "STELLAR_TRANSACTION_FAILED",
  "message": "Step 'submit-payment' failed with Stellar error tx_failed / op_underfunded",
  "category": "stellar",
  "retryable": true,
  "failedStepId": "submit-payment",
  "stellarTransactionCode": "tx_failed",
  "stellarOperationCodes": ["op_underfunded"]
}
```

- **code** (string): Machine-readable error identifier.
- **message** (string): Human-readable error explanation.
- **category** (string): Error category (`stellar`, `network`, `timeout`, `capacity`, `validation`, or `internal`).
- **retryable** (boolean): Whether retrying the run is likely to succeed.
- **failedStepId** (string, optional): The step ID that caused the error.
- **stellarTransactionCode** (string, optional): Stellar's transaction-level error code.
- **stellarOperationCodes** (array, optional): Stellar's per-operation error codes.

### Decimal strings

All numeric amounts (balances, transaction values, fees) are represented as decimal strings, never as JSON numbers. This preserves precision and avoids floating-point rounding errors:

- ✓ Correct: `"amount": "100.0000000"`, `"expected": "25.5000001"`
- ✗ Incorrect: `"amount": 100, "expected": 25.5`

Decimal strings follow Stellar's stroop representation (at most 7 fractional digits).

## Adding Stellar Error Interpretations

Esure maps low-level Stellar Horizon and XDR transaction/operation result codes to developer-friendly explanations in `esure-backend/src/stellar-error-interpreter.ts`. When adding support for a new protocol error code, follow this repeatable workflow:

### 1. Authoritative Code Lookup
- Look up the exact canonical result code name (for example `tx_bad_seq`, `op_underfunded`, or `op_no_trust`) in the [Stellar Horizon Transaction Result Codes](https://developers.stellar.org/docs/data/horizon/api-reference/errors/result-codes/transactions) and [Operation Result Codes](https://developers.stellar.org/docs/data/horizon/api-reference/errors/result-codes/operations) references.
- Confirm whether the code is transaction-level (`TRANSACTION_CODE_INTERPRETATIONS`) or operation-level (`OPERATION_CODE_INTERPRETATIONS`) and match the exact snake_case identifier emitted by Stellar Horizon on Testnet.

### 2. Retryability Evidence
- Set `retryable: true` only when re-submitting or refreshing transient state (such as sequence numbers, time bounds, or Testnet Friendbot funding) can resolve the failure without changing the scenario's fundamental authorization or structural validity.
- Set `retryable: false` for deterministic validation, signature, or authorization errors (such as `tx_bad_auth`, `tx_missing_operation`, or invalid asset parameters) where blind retries will always fail.
- Document the rationale in the `causes` array so callers know why the error is or is not retryable.

### 3. Explanation and Suggestion Style
- Keep `summary` concise (2–6 words, no trailing period) and `explanation` in plain English focused on what happened on Stellar Testnet.
- Write `suggestions` as actionable, imperative steps scoped strictly to **Stellar Testnet** workflows (for example, funding via Friendbot or updating Testnet trustlines). Never reference Mainnet, real-value assets, or secret seeds.
- Never include raw secret keys, account seeds, or sensitive tokens in `summary`, `explanation`, `causes`, or `suggestions`.

### 4. Required Unit Coverage
- Add or update unit tests in `esure-backend/test/` verifying:
  - Direct lookup of the new transaction or operation code returns the expected `summary`, `retryable` flag, non-empty `causes`, and actionable `suggestions`.
  - Combined transaction + operation failure formatting produces a clear human-readable message without exposing secrets.
  - Unknown/unmapped fallback codes continue to degrade gracefully.

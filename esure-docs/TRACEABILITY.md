# Product Claims Traceability Matrix

This document maps Esure's documented product capabilities and MVP claims to their authoritative source implementations and automated regression checks. It also distinguishes currently implemented Testnet-only features from explicitly excluded or proposed future capabilities.

## Implemented Capabilities (Testnet-Only Scope)

| Product Claim | Authoritative Implementation | Regression / Acceptance Checks |
| --- | --- | --- |
| **Stellar Testnet-only execution (no Mainnet / real assets)** | `esure-backend/src/config.ts`, `esure-backend/src/stellar-gateway.ts` | `esure-backend/test/config.test.ts`, `esure-backend/test/stellar-gateway.test.ts` |
| **Predefined & custom Scenario Schema v1 validation** | `esure-backend/src/scenario-schema.ts`, `esure-backend/src/scenario-loader.ts` | `esure-backend/test/scenario-schema.test.ts`, `esure-backend/test/scenario-inventory.test.ts` |
| **Ephemeral Testnet account funding, trustlines, & classic payments** | `esure-backend/src/stellar-gateway.ts`, `esure-backend/src/run-service.ts` | `esure-backend/test/stellar-gateway.test.ts`, `esure-backend/test/trustline-limit-exact.test.ts`, `esure-backend/test/issued-asset-holder-transfer.test.ts` |
| **Human-readable Stellar error interpretations** | `esure-backend/src/stellar-error-interpreter.ts` | `esure-backend/test/errors.test.ts`, `esure-backend/test/unfunded-destination.test.ts` |
| **Sanitized execution reports & secret-seed redaction** | `esure-backend/src/report-schema.ts`, `esure-backend/src/run-service.ts` | `esure-backend/test/app.test.ts`, `esure-backend/test/export-round-trip.integration.test.ts` |
| **Idempotent run creation & bounded run persistence** | `esure-backend/src/run-store.ts`, `esure-backend/src/app.ts` | `esure-backend/test/idempotency-release.test.ts`, `esure-backend/test/postgres-run-store.integration.test.ts` |
| **OpenAPI 3.1 contract & read-only generated API types check** | `esure-backend/src/openapi.ts`, `esure-backend/scripts/generate-api-types.mjs` | `esure-backend/test/openapi-contract.test.ts`, `esure-backend/test/generate-api-types.test.ts` |
| **Browser dashboard & CLI runner** | `esure-frontend/src/components/dashboard.tsx`, `esure-cli/src/cli.ts` | `esure-frontend/src/components/dashboard.test.tsx`, `esure-cli/test/packaging.test.ts` |

## Proposed / Explicitly Excluded Capabilities

The following items are **not** implemented and remain explicitly out of scope for the current Testnet MVP (see `esure-docs/MVP.md`):

- **Proposed / Excluded — Mainnet transactions or real-value asset transfers:** Blocked by configuration and validation guards.
- **Proposed / Excluded — Persistent storage of user secret keys or custodial wallets:** Ephemeral Testnet keys are never persisted.
- **Proposed / Excluded — Soroban smart contract deployment and invocation:** Classic Stellar operations only in the current MVP.
- **Proposed / Excluded — Visual drag-and-drop scenario editor & hosted multi-tenant billing:** Not part of the current release.

## Review Triggers

Update this traceability index in the same pull request whenever any of the following occur:

1. A new scenario capability, assertion type, or API endpoint is added or removed.
2. A previously excluded/proposed capability is promoted to implemented status.
3. A documentation file (`README.md`, `esure-docs/MVP.md`, or `esure-docs/API.md`) introduces a new product claim.
4. A core implementation module or its corresponding regression test suite is renamed or relocated.

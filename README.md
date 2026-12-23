# Esure

[![Monorepo CI](https://github.com/Esureorg/Esure/actions/workflows/ci.yml/badge.svg)](https://github.com/Esureorg/Esure/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Stellar: Testnet](https://img.shields.io/badge/Stellar-Testnet-7C3AED)](https://developers.stellar.org/docs/networks/testnet)

**Test with confidence. Build on Stellar.**

Esure is an open-source testing and simulation toolkit that helps developers
validate Stellar payment flows before integrating them into production
applications. It turns multi-step Testnet operations into repeatable scenarios
with structured reports, transaction links, balance changes, and readable
failure explanations.

> [!IMPORTANT]
> Esure is an MVP built exclusively for Stellar Testnet. It must not be used for
> Mainnet transactions or real-value assets.

## Live services

| Service | URL |
| --- | --- |
| Web dashboard | [esure-testnet.vercel.app](https://esure-testnet.vercel.app) |
| Backend health | [esure.onrender.com/health](https://esure.onrender.com/health) |
| OpenAPI document | [esure.onrender.com/openapi.json](https://esure.onrender.com/openapi.json) |

The Render free service may sleep after inactivity, so its first response can
take longer than subsequent requests.

![Illustrative Esure execution report showing a passed Stellar Testnet XLM payment, two completed steps, one successful balance assertion, and a three-check summary.](esure-frontend/public/dashboard-report.png)

*Illustrative sample report rendered with local mock data; it does not show a live run or transaction identifier.*

## Capabilities

- **30 Bundled Scenarios**: XLM payments, issued assets, trustlines, expected failures, multi-op transactions (Testnet only)
- **35 Bundled Scenarios**: XLM payments, issued assets, trustlines, path payments, issuer controls, expected failures, multi-op transactions, offer management (Testnet only)
- **Developer-Friendly Errors**: Plain-English explanations for 30+ Stellar error codes with causes and fix suggestions
- **Command-Line Interface**: Run scenarios from terminal or CI pipelines (run from source; not yet published to npm)
- **CI/CD Integration**: First-class GitHub Actions, GitLab CI, and CircleCI support
- **Declarative Testing**: Bounded JSON/YAML scenario definitions with schema validation
- **Isolated Execution**: Fresh Testnet accounts per run, no cross-run contamination
- **Comprehensive Reports**: Steps, assertions, transaction hashes, balance changes, and readable failures
- **Security by Design**: Testnet-only, rejects secrets/Mainnet, ephemeral keys, sanitized outputs
- **Optional Persistence**: PostgreSQL-backed scenario catalogue and version history

See the [MVP specification](esure-docs/MVP.md) for the complete product scope.

## Why Esure

A realistic Stellar payment test spans account creation, Friendbot funding,
trustline configuration, transaction submission, ledger confirmation, and
balance verification. Rebuilding that flow manually makes failures difficult to
reproduce and easy to misdiagnose. Esure packages the full process into
versioned scenarios that can be executed repeatedly and inspected through one
consistent report format.

Esure is useful for:

- payment and remittance teams validating integration assumptions;
- wallet developers testing asset and trustline behavior;
- educators demonstrating common Stellar transaction flows;
- contributors reproducing protocol-level failures safely on Testnet; and
- CI workflows that need deterministic validation without storing secret keys.

## How Esure differs

Unlike Stellar Lab, which requires manual step-through and copy/paste workflow, Esure executes multi-step flows declaratively and generates structured reports. Unlike the Stellar Quickstart Docker image, Esure focuses on scenario-driven testing rather than node operation. Unlike hand-written SDK tests, Esure provides repeatable scenario definitions with expected-failure assertions and CI-friendly JSON output.

## Bundled scenarios

Esure includes 30 bundled scenarios for Testnet integration testing. Each
scenario ID links to its definition file under
[`esure-backend/scenarios`](esure-backend/scenarios):

| Scenario | Purpose | Expected result |
| --- | --- | --- |
| [`xlm-payment`](esure-backend/scenarios/xlm-payment.yaml) | Fund two accounts, transfer 5 XLM, verify balance change | Pass |
| [`account-missing`](esure-backend/scenarios/account-missing.yaml) | Verify a generated account that is never funded is absent after a zero-operation scenario | Pass; account absent |
| [`issued-asset-payment`](esure-backend/scenarios/issued-asset-payment.json) | Create TESTUSD trustline, issue 100 TESTUSD, verify balance | Pass |
| [`issued-asset-holder-transfer`](esure-backend/scenarios/issued-asset-holder-transfer.yaml) | Issue 100 TESTUSD to a sender, who transfers 40 to a second holder | Pass |
| [`issued-asset-partial-redemption-transfer`](esure-backend/scenarios/issued-asset-partial-redemption-transfer.yaml) | Redeem 30 of 100 TESTUSD, then transfer 20 of the remainder to another holder | Pass; holder balances are 50 and 20 |
| [`missing-trustline`](esure-backend/scenarios/missing-trustline.yaml) | Attempt issued-asset payment without recipient trustline | Controlled `op_no_trust` failure |
| [`sender-missing-trustline`](esure-backend/scenarios/sender-missing-trustline.yaml) | Attempt issued-asset payment from a funded, non-issuer sender without a trustline | Controlled `op_src_no_trust` failure |
| [`insufficient-xlm-balance`](esure-backend/scenarios/insufficient-xlm-balance.yaml) | Attempt to send more XLM than available in account | Controlled `op_underfunded` failure |
| [`unfunded-destination`](esure-backend/scenarios/unfunded-destination.yaml) | Pay a generated destination that has not been funded or created on the ledger | Controlled `tx_failed/op_no_destination` failure |
| [`payment-with-memo`](esure-backend/scenarios/payment-with-memo.yaml) | Send XLM with a text memo and verify it on the confirmed transaction | Pass |
| [`text-memo-28-byte-boundary`](esure-backend/scenarios/text-memo-28-byte-boundary.yaml) | Send XLM with a text memo at the maximum 28-byte UTF-8 boundary and verify it on the confirmed Testnet transaction | Pass on Testnet |
| [`multi-operation-transaction`](esure-backend/scenarios/multi-operation-transaction.yaml) | Execute trustline + payment atomically in single tx | Pass |
| [`trustline-limit-exceeded`](esure-backend/scenarios/trustline-limit-exceeded.yaml) | Attempt payment exceeding trustline limit | Controlled `op_line_full` failure |
| [`trustline-limit-exact`](esure-backend/scenarios/trustline-limit-exact.yaml) | Pay exactly the fractional trustline limit and verify the final balance | Pass |
| [`trustline-balance-reduction`](esure-backend/scenarios/trustline-balance-reduction.yaml) | Attempt to lower an issued-asset trustline below its current balance | Controlled `op_invalid_limit` failure; balance unchanged |
| [`trustline-already-exists`](esure-backend/scenarios/trustline-already-exists.yaml) | Multiple payments using existing trustline | Pass |
| [`trustline-removal`](esure-backend/scenarios/trustline-removal.yaml) | Create an empty trustline and remove it by setting limit to zero | Pass |
| [`trustlines-without-selling-balance`](esure-backend/scenarios/trustlines-without-selling-balance.yaml) | Offer with trustlines but no issued selling balance | Controlled `op_underfunded` failure |
| [`basic-payment-with-checks`](esure-backend/scenarios/basic-payment-with-checks.yaml) | Send XLM and verify both accounts exist after transaction | Pass |
| [`minimum-xlm-payment`](esure-backend/scenarios/minimum-xlm-payment.yaml) | Send minimum viable XLM amount (1 stroop = 0.0000001 XLM) | Pass |
| [`minimum-issued-asset-payment`](esure-backend/scenarios/minimum-issued-asset-payment.yaml) | Transfer the smallest issued-asset unit between holders | Pass; sender and recipient balances are exact |
| [`same-code-different-issuers`](esure-backend/scenarios/same-code-different-issuers.yaml) | Verify assets with the same code but different issuers are treated independently | Pass; issuers kept independent |
| [`path-payment-direct`](esure-backend/scenarios/path-payment-direct.yaml) | Direct XLM to USDC path payment with an empty path, verifying the recipient receives the destination amount | Pass on Testnet |
| [`path-payment-missing-trustline`](esure-backend/scenarios/path-payment-missing-trustline.yaml) | Create valid Testnet offers but omit the recipient destination-asset trustline so a path payment fails before crediting the destination asset | Controlled failure before destination credit |
| [`path-payment-no-liquidity`](esure-backend/scenarios/path-payment-no-liquidity.yaml) | Path payment between freshly generated issued assets with no offers | Controlled no-liquidity failure; recipient balance unchanged; scenario continues |
| [`path-payment-sendmax-exceeded`](esure-backend/scenarios/path-payment-sendmax-exceeded.yaml) | Strict-receive path payment where `sendMax` cannot cover the required source amount | Controlled `op_too_few_offers` failure |
| [`path-payment-trustline-limit-exceeded`](esure-backend/scenarios/path-payment-trustline-limit-exceeded.yaml) | Path conversion delivering more than the destination trustline limit | Controlled `op_line_full` failure; destination balance unchanged |
| [`path-payment-strict-send`](esure-backend/scenarios/path-payment.yaml) | Create two Testnet orderbook offers and route a fixed XLM send amount through EUR to deliver test-issued USDC via strict send | Pass on Testnet |
| [`path-payment-strict-send-below-dest-min`](esure-backend/scenarios/strict-send-below-dest-min.yaml) | Strict-send XLM through isolated EUR liquidity with a `destMin` the offers cannot meet | Controlled `op_under_dest_min` failure; issued balances unchanged |
| [`recovery-after-expected-failure`](esure-backend/scenarios/recovery-after-expected-failure.json) | Attempt an asset payment without a trustline (fails), create the trustline, then retry the payment (succeeds) | Pass; execution continues after the matched expected failure |
Esure includes 35 bundled scenarios for Testnet integration testing. Each
scenario ID links to its definition file under the
`esure-backend/scenarios` directory:

| Scenario | Purpose | Expected result |
| --- | --- | --- |
| `xlm-payment` | Fund two accounts, transfer 5 XLM, verify balance change | Pass |
| `issued-asset-payment` | Create TESTUSD trustline, issue 100 TESTUSD, verify balance | Pass |
| `issued-asset-holder-transfer` | Issue 100 TESTUSD to a sender, transfer 40 to a holder | Pass |
| `issued-asset-partial-redemption-transfer` | Redeem 30 TESTUSD then transfer 20; holders end at 50 and 20 | Pass |
| `missing-trustline` | Attempt issued-asset payment without recipient trustline | Controlled `op_no_trust` failure |
| `sender-missing-trustline` | Issuer-free sender without a trustline sends issued asset | Controlled `op_src_no_trust` failure |
| `insufficient-xlm-balance` | Attempt to send more XLM than available in account | Controlled `op_underfunded` failure |
| `unfunded-destination` | Pay a generated destination that has not been funded | Controlled `tx_failed/op_no_destination` failure |
| `payment-with-memo` | Send XLM with a text memo and verify it on the confirmed transaction | Pass |
| `text-memo-28-byte-boundary` | Send XLM with a memo at the exact 28-byte UTF-8 limit and verify it | Pass |
| `multi-operation-transaction` | Execute trustline + payment atomically in single tx | Pass |
| `trustline-limit-exceeded` | Attempt payment exceeding trustline limit | Controlled `op_line_full` failure |
| `trustline-limit-exact` | Pay exactly the fractional trustline limit and verify the final balance | Pass |
| `trustline-balance-reduction` | Lower a trustline limit below its balance | Controlled `op_invalid_limit` failure |
| `trustline-already-exists` | Multiple payments using existing trustline | Pass |
| `trustline-removal` | Remove a zero-balance trustline | Pass; trustline absent afterwards |
| `trustlines-without-selling-balance` | Place offers without prior issued-asset balance | Pass |
| `basic-payment-with-checks` | Send XLM and verify both accounts exist | Pass |
| `minimum-xlm-payment` | Send minimum viable XLM (1 stroop) | Pass |
| `minimum-issued-asset-payment` | Transfer the smallest issued-asset unit | Pass; exact stroop balance |
| `account-missing` | Expect an unfunded account absent from the ledger | Pass |
| `same-code-different-issuers` | Show asset identity is issuer-specific | Pass; balances stay separate |
| `recovery-after-expected-failure` | Continue past an expected `op_no_trust` failure | Pass |
| `path-payment` | XLM→EUR→USDC strict-receive with isolated liquidity | Pass |
| `path-payment-direct` | XLM→USDC direct single-offer strict-receive | Pass; recipient gets exactly 5 USDC, sender spends exactly 5 XLM plus the fee |
| `path-payment-no-liquidity` | Path payment with no offers or funded issuer | Controlled `op_no_issuer` failure; recipient unchanged |
| `path-payment-sendmax-exceeded` | Strict-receive with sendMax below required source amount | Controlled `op_too_few_offers` failure; balances unchanged |
| `path-payment-strict-send-below-dest-min` | Strict-send whose route output is below destMin | Controlled `op_under_dest_min` failure; balances unchanged |
| `path-payment-strict-send-stroop-boundary` | Strict-send where destMin equals, then exceeds, the one-stroop delivery | Exact-min send passes; higher destMin fails `op_under_dest_min` |
| `path-payment-trustline-limit-exceeded` | Path payment exceeding destination trustline capacity | Controlled `op_line_full` failure; destination unchanged |
| `path-payment-missing-trustline` | Path payment to a destination lacking the asset trustline | Controlled `op_no_trust` failure |
| `path-payment-multi-hop` | Strict-send XLM through EUR and GBP to deliver USDC over chained offers | Pass; recipient USDC delta is exactly 3 |
| `offer-self-crossing` | Cross another account's offer; then attempt to cross own offer | Own-offer cross fails `op_too_few_offers`; external cross succeeds |
| `offer-replacement` | Place a resting offer, then update it via the same account and offer ID | Pass; exactly one resting offer reports the replacement amount and price |
| `authorized-trustline-clawback` | Issuer authorization, clawback, and trustline revocation | Controlled `op_not_authorized` / `op_src_not_authorized`; holder ends at 6 CLAW |

Each run generates fresh Testnet accounts, so repeated executions remain
isolated from previous runs. See [SCENARIOS.md](esure-docs/SCENARIOS.md) for
complete scenario documentation.

## How a run works

1. The dashboard requests the published scenario catalogue from the backend.
2. The user selects a scenario and starts a run through the same-origin proxy.
3. The backend validates the bounded scenario definition before generating any
   accounts or making network requests.
4. The runner creates isolated accounts, obtains Testnet funds, and executes
   each declared operation in order.
5. Assertions compare the observed transaction result or balance with the
   scenario expectation.
6. The frontend polls the run endpoint and renders progress, transaction links,
   assertions, and sanitized failures.
7. The final structured report is available from the report endpoint.

## Architecture

```text
Browser
   |
   v
Next.js dashboard and same-origin proxy
   |
   v
Fastify API and scenario runner
   |----------------------|
   v                      v
Stellar Testnet      PostgreSQL (optional)
```

| Directory | Responsibility |
| --- | --- |
| [`esure-frontend`](esure-frontend) | Next.js dashboard and browser-facing API proxy |
| [`esure-backend`](esure-backend) | Fastify API, validation, reporting, and Testnet execution |
| [`esure-cli`](esure-cli) | Command-line interface for terminal and CI usage |
| [`esure-docs`](esure-docs) | Product, API, architecture, scenario, CI, and persistence documentation |
| [`esure-contracts`](esure-contracts) | Design space for post-MVP Soroban fixtures |
| [`.github`](.github) | CI, issue templates, contribution guidance, and security policy |

For deeper technical context, read the
[architecture documentation](esure-docs/ARCHITECTURE.md).

## Quick start

### Prerequisites

- Git
- Node.js 20 or newer
- npm
- Network access to Stellar Testnet for live runs

### 1. Clone and install

```bash
git clone https://github.com/Esureorg/Esure.git
cd Esure

cd esure-backend
npm ci
cd ../esure-frontend
npm ci
cd ..
```

### 2. Configure the applications

macOS and Linux:

```bash
cp esure-backend/.env.example esure-backend/.env
cp esure-frontend/.env.example esure-frontend/.env.local
```

Windows PowerShell:

```powershell
Copy-Item esure-backend/.env.example esure-backend/.env
Copy-Item esure-frontend/.env.example esure-frontend/.env.local
```

The frontend defaults to a backend at `http://127.0.0.1:3001`. To use another
backend, set `ESURE_BACKEND_URL` in `esure-frontend/.env.local`.

### 3. Start the backend

In the first terminal:

```bash
cd esure-backend
npm run dev
```

Verify the API:

```bash
curl http://127.0.0.1:3001/health
curl http://127.0.0.1:3001/api/v1/scenarios
```

### 4. Start the frontend

In a second terminal:

```bash
cd esure-frontend
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Run a scenario from the API

```bash
curl -X POST http://127.0.0.1:3001/api/v1/runs \
  -H "content-type: application/json" \
  -d '{"scenarioId":"issued-asset-payment","inputs":{}}'
```

The response contains a run ID. Use it to retrieve progress and the final
report:

```bash
curl http://127.0.0.1:3001/api/v1/runs/RUN_ID
curl http://127.0.0.1:3001/api/v1/runs/RUN_ID/report
```

## CLI usage

> [!NOTE]
> The CLI is not yet published to npm. Run it from source as shown below.

Esure includes a command-line interface for terminal and CI pipeline usage:

```bash
# Clone and build the CLI (one time)
git clone https://github.com/Esureorg/Esure.git
cd Esure/esure-cli
npm ci
npm run build

# List bundled scenarios
node dist/cli.js list

# Filter and sort scenarios
node dist/cli.js list --search payment --sort id

# Show a bundled scenario definition
node dist/cli.js show xlm-payment

# Validate a scenario file
node dist/cli.js validate ./my-scenario.yaml

# Validate a scenario from standard input
cat ./my-scenario.json | node dist/cli.js validate --stdin --format json

# Validate a directory of scenario files
node dist/cli.js validate-directory ./scenarios

# Run a bundled scenario
node dist/cli.js run xlm-payment

# Run a custom scenario with JSON output
node dist/cli.js run ./my-scenario.yaml --output json
```

### CI integration

Add Esure to your CI pipeline:

```yaml
# .github/workflows/stellar-tests.yml
- name: Install Esure CLI
  run: |
    cd esure-cli
    npm ci
    npm run build
    
- name: Run Stellar tests
  run: |
    cd esure-cli
    node dist/cli.js run ./tests/payment-flow.yaml --output json
```

See [CI_INTEGRATION.md](esure-docs/CI_INTEGRATION.md) for complete CI/CD integration
guide with GitHub Actions, GitLab CI, and CircleCI examples.

## API overview

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Confirm the API process is available |
| `GET` | `/ready` | Confirm dependencies are ready |
| `GET` | `/api/v1/scenarios` | List available scenarios |
| `POST` | `/api/v1/scenarios/validate` | Validate a scenario definition |
| `POST` | `/api/v1/runs` | Start a bundled scenario |
| `GET` | `/api/v1/runs/:runId` | Read current run state |
| `GET` | `/api/v1/runs/:runId/report` | Download a structured report |

The complete contract is available from the deployed
[OpenAPI document](https://esure.onrender.com/openapi.json) and the
[API documentation](esure-docs/API.md).

## Configuration reference

### Frontend

| Variable | Default | Description |
| --- | --- | --- |
| `ESURE_BACKEND_URL` | `http://127.0.0.1:3001` | Server-only backend origin used by the Next.js proxy |

Restart the local frontend or redeploy it after changing `ESURE_BACKEND_URL`.

### Backend

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address; use `0.0.0.0` on Render |
| `PORT` | `3001` | HTTP port; Render supplies this automatically |
| `LOG_LEVEL` | `info` | Fastify application log level |
| `RUN_TIMEOUT_MS` | `120000` | Maximum duration of a complete run |
| `STEP_TIMEOUT_MS` | `30000` | Maximum duration of one scenario step |
| `MAX_CONCURRENT_RUNS` | `2` | Maximum simultaneous executions |
| `MAX_CONCURRENT_FRIENDBOT_REQUESTS` | `5` | Maximum concurrent Friendbot funding requests per run (1-50); across concurrent runs, the global peak can reach `MAX_CONCURRENT_RUNS` * this value |
| `MAX_STORED_RUNS` | `500` | Hard limit for retained in-memory runs |
| `RUN_RETENTION_MS` | `3600000` | Retention time for terminal in-memory runs |
| `RATE_LIMIT_MAX` | `120` | General request limit per rate-limit window |
| `RUN_RATE_LIMIT_MAX` | `10` | Stricter run-creation limit per window |
| `PERSISTENCE_MODE` | `disabled` | Use `published` only after configuring PostgreSQL |
| `DATABASE_URL` | unset | Runtime application connection for published persistence |

Review [`esure-backend/.env.example`](esure-backend/.env.example) for the
template file, and the complete
[environment variable reference](esure-docs/CONFIGURATION.md) for every
supported setting with its default, allowed range, and secret-handling rules.

## Development and testing

Run the same deterministic checks used by CI:

```bash
cd esure-backend
npm run check
npm run build

cd ../esure-frontend
npm run check
```

Normal automated tests do not submit real transactions. The opt-in Testnet
smoke test is documented in the [backend README](esure-backend/README.md).

### Repository doctor

From the repository root, run `npm run doctor` to check Node.js, the package
lockfile (including npm workspace synchronization), workspace manifests,
installed dependencies, and the CLI build artifact:

```bash
npm run doctor
npm run doctor -- --output json
```

Each check prints its status and, when it fails, a safe repair command. The
doctor never reads or prints secret environment values, and it exits non-zero
when any check fails so it can be used as a fast local or CI gate.

## Persistence

The default `PERSISTENCE_MODE=disabled` configuration keeps runtime state in
memory. Published scenario catalogue persistence can be enabled with PostgreSQL
after applying the checked migrations and configuring the required database
roles. See the [persistence guide](esure-docs/PERSISTENCE.md) before enabling it.

## Deployment

| Component | Platform | Root directory |
| --- | --- | --- |
| Frontend | Vercel | `esure-frontend` |
| Backend | Render | `esure-backend` |
| Database | PostgreSQL provider | Not applicable |

Set `ESURE_BACKEND_URL` in Vercel to the public Render backend origin. Keep
secrets and migration credentials in the hosting provider environment settings;
never commit them to the repository.

### Keeping the backend awake

The Render free tier sleeps after 15 minutes of inactivity. To keep the backend responsive, use a free uptime monitoring service (UptimeRobot, Cron-job.org, or similar) to ping `/health` every 10-14 minutes. This prevents cold starts for dashboard users. See the troubleshooting section for cold-start delay behavior.

## Current MVP status

| Area | Status |
| --- | --- |
| Declarative scenario validation | Implemented |
| XLM and issued-asset Testnet execution | Implemented |
| Expected-failure reporting | Implemented |
| Dashboard and report rendering | Implemented |
| Unit and API test suite | Implemented |
| Monorepo CI | Implemented |
| Published scenario PostgreSQL catalogue | Optional foundation implemented |
| Persistent run execution and evidence | Planned |
| Automated primary browser journey | Implemented in frontend checks (`npm run test:e2e` with Playwright) |

Active work is tracked in [GitHub Issues](https://github.com/Esureorg/Esure/issues).
Maintained backlog/status pages with retained historical snapshots are
[CONTRIBUTOR_BACKLOG.md](CONTRIBUTOR_BACKLOG.md) and
[esure-docs/BACKLOG.md](esure-docs/BACKLOG.md).

## Troubleshooting

### The deployed dashboard takes a long time to load

The free Render backend can sleep after inactivity. Wait for the first request
to wake the service, then retry. Check the
[health endpoint](https://esure.onrender.com/health) if the delay continues.

### The frontend cannot reach the backend

Confirm that `ESURE_BACKEND_URL` contains the backend origin without a trailing
API path, for example `https://esure.onrender.com`, and redeploy the frontend
after changing a Vercel environment variable.

### The backend fails readiness in published mode

Published mode fails closed when `DATABASE_URL` is missing or migrations are
stale. Apply the role bootstrap, migrations, and fixture reconciliation from the
[persistence guide](esure-docs/PERSISTENCE.md), or return to
`PERSISTENCE_MODE=disabled` while developing without PostgreSQL.

### A live Testnet run fails during funding

Friendbot and Horizon are external Testnet services and can be temporarily
unavailable or rate limited. Inspect the sanitized run error, wait briefly, and
retry with a new isolated run.

## Security

Esure rejects secret seeds, raw XDR, scripts, arbitrary URLs, unresolved
references, unknown scenario properties, and Mainnet configuration. Generated
Testnet secrets remain only in process memory during execution and are excluded
from API responses, logs, and reports.

Please report vulnerabilities according to the
[security policy](.github/SECURITY.md). Do not disclose sensitive findings in a
public issue.

## Contributing

Contributions are welcome. Before opening a pull request:

1. Read the [contribution guide](.github/CONTRIBUTING.md).
2. Choose or open a focused GitHub issue.
3. Keep changes within the documented Testnet-only safety boundary.
4. Run the relevant checks locally.
5. Link the pull request to its issue.

## License

Esure is released under the [MIT License](LICENSE).

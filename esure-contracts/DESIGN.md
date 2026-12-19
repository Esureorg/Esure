# Soroban Fixture Design Gate

The contracts repository is intentionally code-free during Esure's classic
payment MVP.

## Admission rule

A contract may be added only when a written proposal demonstrates a repeatable
Stellar application testing need that cannot be represented by classic account,
trustline, asset, and payment operations.

Every proposal must define:

- The developer testing problem
- Why a contract is necessary
- The minimal public interface
- Events and their diagnostic value
- Authorization requirements
- Storage lifetime and resource bounds
- Failure cases Esure must explain
- Local and Testnet deployment behavior
- Deterministic unit and integration tests
- Versioning and artifact publication

## Candidate first fixture

A minimal conditional-payment contract may eventually test authorization,
contract events, expiration, and successful or rejected release. This is a
candidate, not an approved implementation.

The [first fixture decision](./FIRST_FIXTURE_DECISION.md) compares this
candidate with the token examples in [PROPOSAL.md](./PROPOSAL.md) and selects
conditional payment as the first prototype candidate, still proposal-only.

## Supporting designs

- [Fixture identity and reset behavior](./FIXTURE_IDENTITY.md)
- [Simulation resource evidence](./SIMULATION_RESOURCES.md)
- [Deterministic local test strategy](./TEST_STRATEGY.md)
- [Reproducible WASM builds](./PROPOSAL.md#reproducible-wasm-builds) — pinned toolchain, deterministic inputs, checksum manifest, and review evidence.
- [Testnet identity and Mainnet guard](./PROPOSAL.md#testnet-identity-and-mainnet-guard) — network passphrase binding, contract ID provenance, explicit allowlist, and negative Mainnet criteria.
- [Event reporting: size caps and sensitive-value treatment](./PROPOSAL.md#event-reporting-size-caps-and-sensitive-value-treatment) — event count/byte caps, stable ordering, redacted fields, and report contribution limits.

## Non-goals

- Production escrow
- Custody of real value
- Mainnet deployment
- General-purpose token implementation
- Upgradeable or administratively complex contracts
- Duplicating features already covered by classic Stellar operations


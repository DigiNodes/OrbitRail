# OrbitRail Payments — Architecture and feasibility plan

**Status:** feasibility spike; not yet a supported integration  
**Network:** Stellar Testnet only  
**Scope:** one-time Stellar MPP `charge` intent using a Stellar smart-account contract address as payer

## 1. Objective

Extend the current Stellar MPP charge flow so the payer can be a Soroban smart account (C-address) whose `__check_auth` implementation evaluates authorization policies such as a spending limit.

The MVP is not a new wallet, payment protocol, or generic agent framework. It is a narrowly scoped smart-account authorization adapter around the existing MPP charge flow.

## 2. Verified upstream constraints

The upstream `stellar/stellar-mpp-sdk` currently documents the charge client as taking a `Keypair` or secret key. Its client implementation prepares a SEP-41 transfer and signs the resulting authorization entries with the classic account path.

The upstream server's `verifyAuthEntrySignature` explicitly accepts address credentials for Stellar accounts and rejects contract-account authorizers because custom `__check_auth` authorization cannot be verified by the current Ed25519-only verifier.

The server also contains important settlement checks that OrbitRail must not bypass: transaction/operation validation, expected transfer binding, auth-expiry validation, replay/deduplication handling, simulation in enforce mode, and transfer-event validation.

Source references:
- https://github.com/stellar/stellar-mpp-sdk/blob/main/sdk/src/charge/client/Charge.ts
- https://github.com/stellar/stellar-mpp-sdk/blob/main/sdk/src/charge/server/Charge.ts
- https://github.com/stellar/stellar-mpp-sdk/blob/main/sdk/src/shared/verify-auth.ts
- https://github.com/stellar/smart-account-kit

## 3. Proposed high-level flow

1. MPP server issues its normal Stellar charge challenge: token contract, recipient, amount, network, and expiry.
2. OrbitRail client parses and validates the challenge.
3. Client builds the exact SEP-41 transfer invocation expected by MPP.
4. Smart Account Kit prepares/signs the smart-account authorization entry. The smart account's on-chain `__check_auth` evaluates its configured signer and policy contracts.
5. Client submits the credential through the MPP pull flow.
6. MPP server validates transaction structure and exact transfer parameters, validates expiry/replay rules, simulates under enforce mode, and settles.
7. The smart-account policy must reject a transfer that exceeds the configured spending limit; the server must not treat a client-side check as sufficient.

This is a target flow, not yet a proven end-to-end capability.

## 4. Critical feasibility questions

### F1 — Auth-entry construction and signing

Can Smart Account Kit produce a Soroban authorization entry for the SEP-41 transfer with the smart account as the authorizer, using an external signer or passkey flow, without requiring the SDK's normal `execute()` wrapper to change the transaction semantics?

### F2 — Spending policy semantics

Can the configured spending-limit policy evaluate the actual token transfer invocation and reject a payment over the configured budget? Determine whether the policy counts per transaction, rolling period, or another contract-defined window. Do not describe a policy as a daily limit unless the contract implementation proves that behavior.

### F3 — MPP server verification

The current MPP server's off-chain signature verifier rejects contract-account authorizers. Determine the safest minimal change:
- retain strict signature verification for classic Stellar-account authorizers;
- for contract-account authorizers, do not pretend to verify a custom signature off-chain;
- require authoritative Soroban simulation in enforce mode and preserve all structural, expiry, transfer-binding, replay, and settlement checks;
- reject unsupported credential/authorizer combinations.

A contract-account branch must not become a blanket bypass of authorization validation.

### F4 — Sponsorship and source account

Determine whether the current MPP sponsored pull path can preserve the smart account as the SEP-41 `from` address while a separate classic account supplies the transaction source/fees. Do not conflate transaction source, fee payer, transfer payer, and Soroban authorization authorizer.

### F5 — SDK compatibility

Check the actual versions, peer dependencies, and public APIs from the pinned upstream package versions before implementation. Do not rely on undocumented internals or assume a type-compatible signer abstraction exists.

## 5. Security invariants

- Exactly one intended SEP-41 transfer is authorized for the requested token, payer, recipient, and amount.
- No unexpected sub-invocations or extra operations are accepted.
- Auth-entry expiration is checked and must remain valid at settlement.
- Challenge identity and payment credential are bound; replay/deduplication remains enabled.
- Contract-account authorization is evaluated by Soroban simulation/on-chain `__check_auth`, not by a fabricated Ed25519 check.
- Simulation must be in the mode that actually enforces auth/policy. A diagnostic or permissive simulation is not proof of authorization.
- Transfer event(s) and final transaction result are validated before releasing the protected resource.
- Policy failure, simulation error, stale auth, malformed XDR, or ambiguous settlement fails closed.
- No secret seed is stored in the OrbitRail server or committed to the repository.

## 6. Implementation sequence

### Phase 0 — Feasibility spike (first)

- Pin upstream MPP SDK and Smart Account Kit versions/commits.
- Build a minimal Testnet transfer using a C-address smart account.
- Demonstrate valid within-budget payment.
- Demonstrate over-budget rejection at the authorization/policy layer.
- Determine whether MPP pull mode and server settlement can process the same auth entry.
- Record exact XDR/auth-entry shape, simulation mode, and limitations.

**Exit criterion:** a reproducible Testnet proof of both successful payment and on-chain policy rejection. If either fails, stop and revise the design before building a generalized adapter.

### Phase 1 — Adapter

- Implement a typed payer/signing interface in an OrbitRail-owned package.
- Keep challenge parsing, transfer construction, and transaction validation aligned with upstream MPP.
- Keep classic-account and contract-account verification branches explicit.
- Add negative tests for every unsupported combination.

### Phase 2 — End-to-end hardening

- Test replay, expiry, duplicate credentials, changed amount/recipient/token, unexpected invocation, extra operation, simulation error, failed settlement, and ambiguous network response.
- Verify exact token transfer event and final transaction status.
- Document trust boundaries and Testnet deployment configuration.

### Phase 3 — Demo

- Minimal agent/client requests a paid resource.
- Smart-account policy allows an in-budget transfer.
- A second request over budget is rejected.
- Show transaction and policy outcome with reproducible steps.

## 7. Out of scope for the first release

- Mainnet deployment or production custody.
- General-purpose wallet product.
- Arbitrary protocol/plugin marketplace.
- Cross-chain routing.
- Claims of universal agent identity.
- Policy semantics not demonstrated by deployed contract code.
- Multiple MPP intents or channel payments before charge is proven.

## 8. Go/no-go

**GO** only when F1–F4 are proven on Testnet with automated regression tests. Otherwise, keep the work as a research prototype and choose a narrower integration that the upstream interfaces actually support.


## 9. Initial source audit update (2026-12-23)

The first upstream source audit found a promising public Smart Account Kit API: `SmartAccountKit.signAuthEntry(entry, options)` accepts a Soroban authorization-entry XDR object or base64 string and returns the signed entry. The kit also exposes a direct token-transfer helper whose source comments state that token-scoped context rules and policies such as spending limits apply to transfers.

This makes an MPP adapter plausible, but does not prove that an MPP-simulated auth entry will carry the exact smart-account authorizer and context-rule metadata required by the connected kit. The kit's own transfer helper submits through its own transaction lifecycle, while MPP must retain its own credential and settlement lifecycle.

The current MPP client is coupled to a classic `Keypair` for both payer address derivation and auth-entry signing. The sponsored server path separately performs strict expiry, structure, and exact-transfer checks, then verifies classic Ed25519 signatures before an enforce-mode Soroban simulation. Contract-account support must introduce an explicit branch for Soroban-enforced `__check_auth`; it must not skip the rest of validation.

Source revisions inspected:
- `stellar/stellar-mpp-sdk`: `59a6c8d9d0e46db58bc2e3cdbbd2332fbf3756b1`
- `stellar/smart-account-kit`: `378d53d309494d26ae47520f7768430f6a7bf499`

Detailed notes are maintained in the private lab: [upstream compatibility research](https://github.com/DigiNodes/OrbitRail-Lab/blob/main/research/upstream-compatibility-2026-12-23.md).

**Updated assessment:** proceed to a Testnet auth-entry compatibility harness. Do not yet create a generalized signer abstraction or patch upstream.


## 10. Upstream contract-payer evidence (2026-12-24)

The upstream [MPP issue #90](https://github.com/stellar/stellar-mpp-sdk/issues/90) documents the same contract-account payer gap and includes Testnet experiments. A follow-up comment reports that, after allowing C-address payer identifiers and handling contract-account authorizers separately from classic Ed25519 authorizers, enforce-mode Soroban simulation accepted valid contract-account pull payments and rejected tampered or wrong-key authorizations before broadcast.

This is useful feasibility evidence, but it is not an upstream release or a merged compatibility guarantee. The issue remains open. The MPP client still couples payer identity to a classic `Keypair`; the tested contract-account credential was assembled manually. Push mode remains out of scope.

Accordingly, OrbitRail's immediate sequence is:

1. Prove Smart Account Kit's own token-scoped spending policy with the new Testnet browser harness.
2. Build an MPP-compatible C-address payer client path that constructs the same SEP-41 transfer and signs its exact simulated auth entry through `kit.signAuthEntry`.
3. Evaluate a narrowly scoped, opt-in pull-mode server change, preserving all transaction structure, expiry, replay, exact-transfer, enforce-mode simulation, and settlement checks.
4. Decide whether to contribute the server/client support upstream or maintain an adapter only after reviewing issue #90's implementation direction.

The browser harness does not itself prove MPP interoperability. It exercises the direct Smart Account Kit transfer path and marks an over-limit test as successful only when the failure identifies `SpendingLimitExceeded`.

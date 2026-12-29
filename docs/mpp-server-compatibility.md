# MPP contract-payer server compatibility guards

**Status:** validation primitives only; not a complete MPP server implementation.  
**Network:** Testnet only.  
**Supported mode:** pull-mode `transaction` credentials only, when contract payers are explicitly enabled.

This module is the OrbitRail-owned security boundary for a future MPP server adapter. It does not replace `@stellar/mpp`'s charge server and must not be described as end-to-end settlement support.

## Guard sequence

1. Resolve `credential.source` with `parseStellarPayerDid(source, "testnet", { allowContractPayers })`. The network must match exactly. Contract addresses are rejected unless the operator explicitly opts in.
2. Call `assertPayerCredentialType(payer.kind, payload.type)`. Contract payers are accepted only for `transaction` credentials; `signedHash` and legacy `hash` push credentials are rejected.
3. For each Soroban authorization entry, call `assertAuthEntryExpiry` using the current ledger and the challenge-derived maximum ledger.
4. Call `authEntryVerificationMode(entry, payer.address)`. For classic account credentials, continue using the upstream Ed25519 signature verifier unchanged. For contract credentials, do not attempt to parse a custom `__check_auth` signature as Ed25519.
5. Bind the contract auth entry with `assertExactSep41TransferAuthorization` to the challenge's token, payer, recipient, and base-unit amount. It rejects sub-invocations and any non-direct/non-transfer authorization.
6. **Mandatory for contract authorizers:** rebuild/prepare the exact transaction and run Soroban simulation with `authMode: "enforce"`. Do not broadcast unless the simulation succeeds and its transfer events match the same exact challenge. A permissive/default simulation, diagnostic-only simulation, or client-side policy check is insufficient.
7. Preserve the upstream charge server's complete operation validation, server-address exclusion, challenge expiry, atomic replay/deduplication store, fee cap, transaction rebuild, settlement polling, final transaction status, and transfer-event validation. Fail closed on any error or ambiguous settlement.

## Trust boundary

The helper returns a verification mode; it does not itself verify an account signature or execute Soroban simulation. The eventual server integration must implement those operations and must not treat `"soroban-enforce"` as permission to skip simulation.

For classic G-address payers, the existing upstream Ed25519 verification path remains mandatory and unchanged. For C-address payers, the authoritative verifier is the contract account's on-chain `__check_auth`, exercised by enforce-mode Soroban simulation and checked again by the network at execution.

The current upstream `@stellar/mpp@0.7.1` has a peer dependency on `mppx@^0.13.4`; OrbitRail's browser adapter currently uses `mppx@0.17.0`. Keep the server runtime isolated from the browser dependency tree until the compatibility strategy and package-manager resolution are tested. Do not silently downgrade the client adapter to solve the server dependency constraint.

## Not yet proven

- These primitives are not wired into `@stellar/mpp`'s `charge()` server method.
- No OrbitRail MPP resource server has yet accepted and settled a credential using these guards.
- No end-to-end valid/over-limit MPP payment test has been run.
- No Mainnet or production support is claimed.

The upstream contract-payer proposal and Testnet evidence are tracked in [stellar/stellar-mpp-sdk#90](https://github.com/stellar/stellar-mpp-sdk/issues/90). OrbitRail's implementation must remain opt-in and narrower than a general contract-authorizer bypass.

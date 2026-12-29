# OrbitRail

**The rails for the agentic economy.**

OrbitRail is an extensible transaction infrastructure platform. The first implementation target is **OrbitRail Payments**: a Stellar smart-account payer integration for the Machine Payments Protocol (MPP).

## Testnet policy harness

This repository contains a focused browser harness for the first prerequisite: creating a disposable Stellar smart account, attaching a token-scoped spending-limit policy, and proving that Soroban authorization allows an in-budget transfer while rejecting an over-limit transfer.

### Requirements

- Node.js 22.12 or later.
- A modern browser with WebAuthn/passkey support.
- A Testnet G-address to receive the test transfers.
- Internet access to Stellar Testnet RPC, Friendbot, and the Testnet relayer bridge configured through `VITE_RELAYER_URL` (the upstream relayer remains the settlement service).

### Run locally

```bash
npm install
npm run dev
```

Open the local Vite URL. Use **Create Testnet wallet with passkey**, then fund it with Friendbot. Enter a Testnet G-address and configure the spending policy. Run the within-limit transfer first, followed by the over-limit test.

### Testnet configuration

The application currently pins `smart-account-kit` `0.11.1`. The following are upstream-published Smart Account Kit Testnet deployment addresses used by the harness:

- Account WASM: `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`
- WebAuthn verifier: `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`
- XLM SAC: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- Spending-limit policy: `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`

The Worker bridge configuration and security limitations are documented in [relayer-proxy/README.md](relayer-proxy/README.md). These are upstream-published Testnet deployments, not OrbitRail-owned contracts. The harness uses the Smart Account Kit shared sign-only deployer and a browser-facing OrbitRail Testnet bridge to the public upstream Testnet relayer; it does not contain a deployer secret or user private key. Set `VITE_RELAYER_URL` in the Vercel project to the deployed Cloudflare Worker URL. If unset, the harness retains the upstream demo URL as a development fallback.


### Verified Testnet transaction evidence

- Smart-account C-address: `CBOUBTNFNRX3DUXHIRO74LFXGY42KXPD5E7F7MABMGDFGE5RDR5NBWVJ`
- Policy contract: `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`
- Successful within-limit transfer: **0.5 XLM**; transaction hash: `36d9427bbb417ecea223a446ec03b25e1ec80e26bc0cb91c7eff90fbcebc7c14`.
- The direct over-limit test is marked PASS only when the transfer rejection message identifies `SpendingLimitExceeded`; other authorization failures are FAIL and do not prove policy enforcement.
- The separate **Inspect over-limit diagnostics** action signs the simulated authorization entry and logs whether the signed simulation emits `SpendingLimitExceeded` (#3221). This diagnostic is independent of the direct transfer test result and does not change its PASS/FAIL status.

### What the harness proves

- A passkey-backed smart account can be created/connected using the supported Smart Account Kit API.
- A `CallContract(XLM SAC)` context rule can be created with the existing Default-rule signers and the published spending-limit policy.
- A direct XLM SAC transfer can be attempted under that token-scoped rule.
- An over-limit failure is counted as a passing policy test only if the returned transfer error identifies `SpendingLimitExceeded`.

### What it does not prove

This is **not yet an MPP integration**. The direct transfer uses `kit.transfer()`, which exercises Smart Account Kit's own transfer/sign/submit flow. It does not yet prove that the MPP client can construct and submit the same contract-account authorization entry, or that the MPP server safely accepts and settles it.

The next milestone is to exercise the experimental MPP client adapter against a server that supports contract-account payers, then prove valid settlement and policy rejection end to end. Push mode is out of scope for contract-account payers at this stage.

## Experimental MPP smart-account client adapter

An initial client-side adapter is available in
`src/mpp/smart-account-charge-client.ts`. It is intentionally restricted to
sponsored MPP pull-mode challenges on Stellar Testnet using the native XLM SAC
covered by the verified policy harness.

The adapter:
- requires the smart-account C-address as the payer and an explicit token-scoped context-rule ID;
- accepts only a sponsored `stellar:charge` challenge advertising transaction credentials;
- builds the SEP-41 transfer with the challenge's exact token, recipient, amount, and expiry;
- refuses extra operations, unsupported credential types, extra auth entries, non-matching authorizers, and auth trees with sub-invocations;
- signs only the exact Soroban authorization entry through `kit.signAuthEntry()`;
- serializes a pull-mode transaction credential with a C-address `did:pkh` source.

**This adapter is not yet an end-to-end MPP integration.** The published
`@stellar/mpp` 0.7.1 server rejects C-address payer DIDs and its sponsored
path's offline Ed25519 verifier cannot verify arbitrary contract-account
`__check_auth` implementations. The server must explicitly support C-address
payers and rely on authoritative enforce-mode Soroban simulation for those
contract authorizers while preserving every existing transaction, expiry,
transfer-binding, replay, and settlement check. Until that server path is
implemented and tested, do not use this adapter to make payments.

## Experimental MPP contract-payer server guards

OrbitRail includes opt-in validation primitives in `src/mpp/server-contract-payer.ts`. They parse Stellar G-address and C-address payer DIDs, reject contract payers by default, restrict opted-in contract payers to pull-mode transaction credentials, bind authorization entries to the exact SEP-41 transfer, and distinguish classic Ed25519 verification from the enforce-mode Soroban simulation required for contract authorizers.

These helpers are **not a complete MPP charge server** and do not themselves verify signatures, execute simulation, or settle payments. See [docs/mpp-server-compatibility.md](docs/mpp-server-compatibility.md) for the required server-side sequence and security boundary. No end-to-end MPP settlement is claimed by this change.

## Experimental MPP contract-payer server runtime

An isolated Node.js server package is provided in `server/` to keep the published `@stellar/mpp@0.7.1` dependency tree separate from the browser adapter. Contract-account payer support is disabled by default and can only be enabled explicitly for pull-mode transaction credentials. The compatibility patch is pinned to the exact upstream package version and fails closed if expected source fragments change.

This is an experimental Testnet runtime, not a production-ready hosted service. Use a shared atomic replay store in any multi-instance deployment and keep MPP and sponsor secrets in a secret manager. The challenge smoke test proves 402 challenge issuance only; it does not prove payment settlement. See [server/README.md](server/README.md) for setup and limitations.

## Architecture

See [docs/architecture.md](docs/architecture.md) for the protocol boundaries, threat model, and feasibility gates.

## Platform direction

- **Payments** — payment and settlement integrations.
- **Guard** — authorization policies, limits, and approvals.
- **Identity** — agent identity, signer association, and delegation.
- **Connect** — protocol, wallet, and service adapters.
- **Ledger** — receipts, usage records, and transaction history.
- **Developer** — SDKs, APIs, and tooling.

These are roadmap areas, not claims that every module exists today.

## Security

Smart Account Kit explicitly identifies its SDK, demo, relayer proxy, and indexer integration as unaudited integration software. Use disposable Testnet wallets and assets only. Do not use mainnet funds or store assets you cannot afford to lose. Never commit passkey exports, seed phrases, secret keys, or privileged tokens.

## License

License selection is pending. Until a license is added, all rights are reserved by default.

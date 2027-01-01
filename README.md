# OrbitRail

**Smart-account payments for the Machine Payment Protocol (MPP).**

OrbitRail is an experimental Stellar Testnet prototype exploring programmable authorization for payments made by applications and autonomous agents. It combines passkey-controlled Stellar smart accounts, Soroban spending-limit policies, and an MPP pull-mode payment flow.

> **Status:** The smart-account policy harness has verified Testnet transaction evidence, and the hosted MPP resource issues payment challenges. End-to-end sponsored MPP settlement and receipt verification remain under validation. OrbitRail does not claim a successful MPP payment settlement yet.

## Live demo

- **Frontend:** https://orbitrail-nine.vercel.app/
- **MPP resource:** https://orbitrail-production.up.railway.app/api/charge
- **Server health:** https://orbitrail-production.up.railway.app/api/health
- **Network:** Stellar Testnet

The unauthenticated MPP resource is expected to return HTTP `402 Payment Required` with an MPP challenge. This confirms challenge issuance and resource availability; it is not evidence of a completed payment. A successful payment must return a valid receipt and be independently verified on Stellar Testnet.

## What OrbitRail explores

Applications and AI agents increasingly need to pay for APIs and digital services. A payment integration should do more than transfer funds: it should constrain who can authorize spending, enforce limits, bind authorization to the exact requested payment, and prevent replay.

OrbitRail explores an additional authorization boundary using a passkey-controlled smart account and an on-chain token-scoped spending policy.

## How it works

1. A user creates or reconnects a Stellar smart account using a browser passkey.
2. The user configures a token-scoped spending policy for the native XLM Stellar Asset Contract (SAC).
3. An MPP-protected resource issues a pull-mode payment challenge.
4. The browser client prepares the challenge-bound SEP-41 transfer and requests authorization for the smart account.
5. The experimental server runtime supports an opt-in contract-account payer path, a separate sponsored-fee account, and durable replay-state storage.
6. The intended settlement path validates the contract authorization through enforce-mode Soroban simulation before accepting and settling the payment.

The MPP flow is experimental and Testnet-only. Although the challenge endpoint is live, the final sponsored settlement and receipt path has not yet passed end-to-end verification.

## Verified Stellar Testnet evidence

The policy harness has demonstrated:

- A passkey-backed smart account and token-scoped spending policy.
- A **0.5 XLM within-limit transfer**.
- An over-limit transfer rejection identified as `SpendingLimitExceeded`.

| Item | Testnet value |
| --- | --- |
| Smart-account C-address | `CBOUBTNFNRX3DUXHIRO74LFXGY42KXPD5E7F7MABMGDFGE5RDR5NBWVJ` |
| Spending-limit policy | `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Within-limit transfer | 0.5 XLM |
| Transaction hash | `36d9427bbb417ecea223a446ec03b25e1ec80e26bc0cb91c7eff90fbcebc7c14` |

The transaction above demonstrates the smart-account policy harness, not MPP settlement. The direct over-limit test is considered a policy pass only when the rejection identifies `SpendingLimitExceeded`; unrelated authorization failures do not count as proof.

## MPP integration status and limitations

The repository contains:

- A browser-side smart-account charge adapter for sponsored Stellar MPP pull-mode transaction challenges.
- Contract-payer validation helpers that restrict the experimental path to explicitly enabled C-address payers and pull-mode transaction credentials.
- An isolated Node.js MPP server runtime with a pinned upstream dependency and a fail-closed compatibility patch.
- A hosted Testnet resource endpoint that issues MPP payment challenges.
- An Upstash Redis-backed replay store intended for durable, atomic replay protection.

**Not yet verified:** successful end-to-end sponsored MPP payment settlement, a receipt-bearing resource response, and the corresponding final Stellar transaction. The current `402 Payment Required` challenge response is expected before payment and must not be confused with a successful charge. A previous `verification-failed` response indicates that the signed payment attempt was not accepted.

Contract-account payer support is experimental and deliberately narrow. It must not be treated as a general signature-verification bypass: contract authorization requires enforce-mode Soroban simulation and the upstream transaction, expiry, transfer-binding, replay, fee, settlement, and event checks. Push-mode contract-account payments are out of scope.

See:
- [MPP server compatibility and security sequence](docs/mpp-server-compatibility.md)
- [MPP server runtime setup](server/README.md)
- [Architecture and threat model](docs/architecture.md)

## Technology

- Stellar and Soroban
- Stellar Smart Account Kit
- Machine Payment Protocol (MPP)
- TypeScript, React and Vite
- Node.js
- Upstash Redis
- Cloudflare Workers
- Railway

## Run the frontend locally

### Requirements

- Node.js 22.12 or later.
- A modern browser with WebAuthn/passkey support.
- Internet access to Stellar Testnet RPC, Friendbot, and the configured Testnet relayer bridge.
- A Testnet G-address to receive test transfers.

### Setup

```bash
npm install
npm run dev
```

Open the local Vite URL. Create a disposable Testnet wallet with a passkey, fund it through Friendbot, enter a Testnet G-address, and configure the spending policy. Run the within-limit test before the over-limit test.

Set `VITE_RELAYER_URL` to the deployed Cloudflare Worker URL for the OrbitRail Testnet bridge. The frontend also supports configuring the MPP resource URL in the app; the deployed resource is:

```text
https://orbitrail-production.up.railway.app/api/charge
```

### Testnet contract configuration

The harness currently uses Smart Account Kit `0.11.1` and these upstream-published Testnet deployments:

- Account WASM: `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`
- WebAuthn verifier: `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`
- Native XLM SAC: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- Spending-limit policy: `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`

These are upstream-published Testnet deployments, not OrbitRail-owned contracts. The harness uses the Smart Account Kit shared sign-only deployer and a browser-facing OrbitRail Testnet bridge to the public upstream Testnet relayer. It does not contain a deployer secret or user private key. See [relayer-proxy/README.md](relayer-proxy/README.md) for bridge configuration and limitations.

## Run and configure the MPP server

The isolated server package is in `server/`. Its setup, supported runtime, verification commands, and deployment notes are documented in [server/README.md](server/README.md).

The deployed Railway service is configured for Stellar Testnet. Its health endpoint reports configuration status and missing variable names only. Server-side configuration uses these environment-variable names (values must remain private):

- `MPP_SECRET_KEY`
- `STELLAR_FEE_PAYER_SECRET`
- `STELLAR_RECIPIENT`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `ALLOWED_ORIGIN`
- `MPP_CHARGE_AMOUNT`

Never put secret values in source control, frontend variables, screenshots, build logs, or chat. Do not prefix server secrets with `VITE_`. Keep replay records durable and use a shared atomic store across all instances. See [server/README.md](server/README.md) for detailed instructions and local checks.

## Security and intended use

OrbitRail is an experimental Testnet prototype, not a production payment service. Smart Account Kit identifies its SDK, demo, relayer proxy, and indexer integration as unaudited integration software. Use disposable Testnet accounts and assets only. Do not use mainnet funds or store assets you cannot afford to lose.

Never commit passkey exports, seed phrases, secret keys, or privileged tokens. Contract-payer support must remain opt-in and restricted to the documented pull-mode Testnet flow until its security and settlement behavior are fully verified.

## Roadmap

OrbitRail's broader direction includes payment and settlement integrations, authorization policies, agent identity and delegation, protocol adapters, transaction records, and developer tooling. These are roadmap areas, not claims that every module is implemented.

## License

License selection is pending. Until a license is added, all rights are reserved by default.

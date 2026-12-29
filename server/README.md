# OrbitRail MPP server runtime (Testnet)

This is an isolated Node.js server package. It pins @stellar/mpp 0.7.1 with its published mppx 0.6.29 and Stellar SDK 15.1.0 peer dependencies, leaving the browser adapter's root mppx 0.17.0 untouched.

## Contract-payer behavior

- Contract payers are disabled by default.
- Enable them only with allowContractPayers: true when creating the server.
- The opt-in applies only to pull-mode transaction credentials. Push credentials still use the classic-account DID path and reject C-address payers.
- Sponsored contract auth entries skip only the SDK's Ed25519-only offline signature check. Existing exact-transfer/auth-tree checks remain, and the sponsored path's Soroban simulation runs in enforce mode.
- Unsponsored contract-payer pull transactions are also simulated in enforce mode.
- The configured MPP network is Testnet, and opted-in DIDs must declare testnet.

The patcher modifies the pinned npm distribution during installation. It verifies the exact package version and requires every expected upstream code fragment to occur exactly once; if the upstream package changes, installation fails instead of applying a fuzzy patch.

## Setup

    cd server
    npm install
    npm run verify:patch
    npm run typecheck

Create the server with an atomic MPP store and secrets supplied through the server's secret manager:

    import { createOrbitRailMppServer } from "./src/index.js";

    const mppx = createOrbitRailMppServer({
      secretKey: process.env.MPP_SECRET_KEY!,
      recipient: process.env.STELLAR_RECIPIENT!,
      store: atomicStore,
      feePayerSecret: process.env.STELLAR_FEE_PAYER_SECRET,
      allowContractPayers: false,
    });

For a protected resource, use createOrbitRailChargeHandler(options). It returns a standard Web Request handler: a 402 response contains the MPP challenge, and a successful payment returns the resource with its receipt. You can mount that handler in a Node HTTP server, Express adapter, or Vercel route.

## Important limitations

- Testnet-only compatibility runtime, not a production-ready hosted service.
- Store.memory() is suitable only for a single-process local demo; production must supply a shared store with genuine atomic compare-and-set semantics.
- This package patch is an OrbitRail compatibility layer, not an upstream release or guarantee.
- No payment is considered integrated until a live Testnet MPP resource server accepts and settles a valid C-address pull credential, rejects a tampered/wrong-key authorization before broadcast, and rejects an over-limit policy transfer.
- Never place MPP secrets, sponsor secret keys, or passkey material in source control or chat.

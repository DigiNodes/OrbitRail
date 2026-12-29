# OrbitRail MPP server runtime (Testnet)

This is an isolated Node.js server package. It pins @stellar/mpp 0.7.1 with its published mppx 0.6.29 and Stellar SDK 15.1.0 peer dependencies, leaving the browser adapter's root mppx 0.17.0 untouched.

## Contract-payer behavior

- Contract payers are disabled by default in the reusable server factory.
- The deployed Testnet validation route explicitly enables them with `allowContractPayers: true`.
- The opt-in applies only to pull-mode transaction credentials. Push credentials still use the classic-account DID path and reject C-address payers.
- Sponsored contract auth entries skip only the SDK's Ed25519-only offline signature check. Existing exact-transfer/auth-tree checks remain, and the sponsored path's Soroban simulation runs in enforce mode.
- Unsponsored contract-payer pull transactions are also simulated in enforce mode.
- The configured MPP network is Testnet, and opted-in DIDs must declare testnet.

The patcher modifies the pinned npm distribution during installation. It verifies the exact package version and requires every expected upstream code fragment to occur exactly once; if the upstream package changes, installation fails instead of applying a fuzzy patch.

## Deploy as a separate Vercel project

Do not change the existing Vite frontend project or the Cloudflare relayer Worker. Create a second Vercel project from this same GitHub repository and set its **Root Directory** to `server`. Vercel will expose the MPP resource at `/api/charge`.

Recommended project settings:

- Framework preset: Other
- Root directory: `server`
- Install command: `npm install`
- Build command: `npm run typecheck`
- Node.js runtime: 22 or newer

Provision a shared Upstash Redis database and add its REST credentials to the new Vercel project. Upstash is accessed over HTTPS and is suitable for serverless functions. The server adapts it to mppx's store interface with a Redis Lua compare-and-set operation; it does not use a non-atomic get-then-set replay check.

Set these server-side environment variables for Preview and Production as appropriate:

| Variable | Value |
| --- | --- |
| `MPP_SECRET_KEY` | A fresh 32-byte cryptographically random secret; generate locally with `openssl rand -base64 32`. |
| `STELLAR_FEE_PAYER_SECRET` | The existing funded Testnet G-address secret key. Enter it directly in Vercel; never put it in GitHub or chat. |
| `STELLAR_RECIPIENT` | `GD2NBCZJGYYDKVBHXHM3DR5KPGKTVVZYKOLIMV7R6IMP6QUT6RMEXMLV` |
| `UPSTASH_REDIS_REST_URL` | Upstash database REST URL. |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash database REST token. |
| `ALLOWED_ORIGIN` | `https://orbitrail-nine.vercel.app` |
| `MPP_CHARGE_AMOUNT` | `0.5` (XLM; optional, defaults to 0.5). |

Use a distinct `MPP_SECRET_KEY` per environment. Keep Redis replay records durable: do not apply a blanket TTL or eviction policy that can remove unexpired replay markers. The Redis database must be shared by every deployment instance serving this endpoint.

The sponsor secret and MPP secret are server-only. Never prefix them with `VITE_`, commit them, print them in build logs, or send them in chat. The sponsor account is also the configured recipient for this Testnet smoke test; that is acceptable for development, but use separate operational accounts before any public deployment.


After the MPP server is deployed, add `VITE_MPP_RESOURCE_URL=https://<your-mpp-server-domain>/api/charge` to the **existing frontend Vercel project** and redeploy it. The harness also has an endpoint input, so the URL can be entered manually without changing frontend environment settings. Do not point this variable at the Cloudflare relayer Worker.

## Verify deployment

1. Open `/api/health`. It should report `status: "configured"` and `network: "stellar:testnet"`. It reports missing variable names only, never values.
2. Send a GET request to `/api/charge`. Before payment it should return HTTP 402 with a `WWW-Authenticate` MPP challenge for 0.5 XLM.
3. Use the OrbitRail browser client with the existing C-address account and context rule 1.
4. Verify a valid 0.5 XLM charge, tampered/wrong-key rejection, 5.5 XLM policy rejection, and replay rejection before calling the integration complete.

The existing browser passkey and 5 XLM token-scoped spending policy must remain intact. This route is a Testnet validation endpoint, not a production payment service.

## Local checks

    npm install
    npm run verify:patch
    npm run typecheck
    npm run test:challenge
    npm run test:store

The MPP handler returns the HTTP 402 challenge until a valid credential is supplied. A successful payment returns a receipt-bearing JSON resource response.

# OrbitRail Testnet Relayer Bridge

A narrowly scoped Cloudflare Worker bridge for the OrbitRail browser harness.

## Why this exists

The Smart Account Kit Testnet relayer currently allows the demo origin
`https://smart-account-kit.pages.dev`, but the OrbitRail frontend is deployed at
`https://orbitrail-nine.vercel.app`. Browser requests from OrbitRail therefore
fail the upstream CORS origin check.

This bridge:
- accepts browser requests only from the exact OrbitRail Vercel origin;
- handles browser preflight requests locally;
- forwards only GET and JSON POST requests to the upstream Testnet relayer;
- forwards only the SDK's content-type and client-version headers;
- sets the upstream allowlisted Origin on the server-to-server request;
- returns the upstream status/body with OrbitRail CORS headers;
- rejects non-root paths, oversized bodies, unsupported methods and content types.

It does not hold user keys, passkey material, relayer API credentials, or signing secrets.
It does not change upstream transaction validation or authorization rules.

## Important security boundary

This is a **Testnet-only CORS bridge**, not a new relayer implementation and not
an authentication system. The browser Origin check is a browser access control,
not proof of caller identity; non-browser clients can forge Origin headers.
The upstream service remains responsible for its own transaction validation,
fee limits and rate limiting. The upstream may see requests as originating from
the bridge's Cloudflare egress rather than the end user's IP.

Do not use this bridge for Mainnet or production funds. Do not treat it as an
independently audited security boundary. Revisit the design before production:
prefer an OrbitRail-operated relayer with independent allowlists, abuse controls,
monitoring and explicit operational ownership.

## Deploy with Cloudflare

1. In Cloudflare, open **Workers & Pages** and create a Worker named
   `orbitrail-testnet-relayer-bridge`.
2. Connect the `DigiNodes/OrbitRail` GitHub repository and set the root directory
   to `relayer-proxy`, or deploy this directory using Wrangler.
3. Ensure the Worker uses the settings in `wrangler.toml`.
4. Deploy and copy its `workers.dev` URL.
5. Set the Vercel project's `VITE_RELAYER_URL` environment variable to that URL
   for the Production deployment, then redeploy the frontend.

No Cloudflare API token or account secret belongs in this repository. If deploying
with Wrangler, authenticate interactively with `npx wrangler login`; do not commit
credentials.

## Smoke checks

- GET the Worker root: upstream health response should be returned.
- OPTIONS with Origin `https://orbitrail-nine.vercel.app`: expect HTTP 204 and
  matching `Access-Control-Allow-Origin`.
- OPTIONS with any other Origin: expect HTTP 403.
- POST from the OrbitRail frontend: inspect the activity log for the actual
  relayer response. A successful HTTP response alone does not prove deployment;
  the SDK must report a successful transaction and the wallet must appear as
  connected with a deployed C-address.

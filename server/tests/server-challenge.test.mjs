import assert from "node:assert/strict";
import test from "node:test";
import { Store } from "mppx/server";
import { createOrbitRailChargeHandler } from "../src/index.ts";

test("isolated MPP server issues a 402 challenge before payment", async () => {
  const handler = createOrbitRailChargeHandler({
    secretKey: "orbitrail-testnet-challenge-smoke-secret-000000000000",
    recipient: "GD2NBCZJGYYDKVBHXHM3DR5KPGKTVVZYKOLIMV7R6IMP6QUT6RMEXMLV",
    store: Store.memory(),
    amount: "0.5",
    description: "OrbitRail MPP server challenge smoke test",
    allowContractPayers: false,
  });

  const response = await handler(new Request("https://orbitrail.test/paid-resource"));
  assert.equal(response.status, 402);
});

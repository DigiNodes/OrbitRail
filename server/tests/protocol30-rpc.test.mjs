import assert from "node:assert/strict";
import test from "node:test";
import { rpc } from "@stellar/stellar-sdk";

test(
  "SDK decodes the current Stellar Testnet Protocol 30 ledger",
  { timeout: 45_000 },
  async () => {
    const endpoint =
      process.env.STELLAR_TESTNET_RPC_URL ??
      "https://soroban-testnet.stellar.org";
    const server = new rpc.Server(endpoint);
    const latestLedger = await server.getLatestLedger();

    assert.ok(
      Number.isSafeInteger(latestLedger.sequence) && latestLedger.sequence > 0,
      "Soroban RPC should return a parsed latest-ledger sequence",
    );
    assert.ok(
      latestLedger.id,
      "Soroban RPC response should include the latest ledger hash",
    );
  },
);

import assert from "node:assert/strict";
import test from "node:test";
import {
  assertPayerCredentialType,
  parseStellarPayerDid,
} from "../src/mpp/server-contract-payer.ts";

const ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const CONTRACT = "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5";

test("classic Stellar account payer remains accepted without opt-in", () => {
  assert.deepEqual(
    parseStellarPayerDid(`did:pkh:stellar:testnet:${ACCOUNT}`, "testnet"),
    { address: ACCOUNT, kind: "account", network: "testnet" },
  );
});

test("contract payer is rejected by default", () => {
  assert.throws(
    () => parseStellarPayerDid(`did:pkh:stellar:testnet:${CONTRACT}`, "testnet"),
    /disabled by server configuration/,
  );
});

test("contract payer is accepted only with explicit opt-in", () => {
  assert.deepEqual(
    parseStellarPayerDid(
      `did:pkh:stellar:testnet:${CONTRACT}`,
      "testnet",
      { allowContractPayers: true },
    ),
    { address: CONTRACT, kind: "contract", network: "testnet" },
  );
});

test("payer DID must use the configured network", () => {
  assert.throws(
    () => parseStellarPayerDid(`did:pkh:stellar:mainnet:${ACCOUNT}`, "testnet"),
    /configured network/,
  );
});

test("malformed DID is rejected", () => {
  assert.throws(
    () => parseStellarPayerDid(`did:pkh:stellar:testnet:not-an-address`, "testnet"),
    /classic G-address or contract C-address/,
  );
});

test("contract payers cannot use push credentials", () => {
  assert.throws(
    () => assertPayerCredentialType("contract", "signedHash"),
    /only for pull-mode transaction credentials/,
  );
  assert.throws(
    () => assertPayerCredentialType("contract", "hash"),
    /only for pull-mode transaction credentials/,
  );
  assert.doesNotThrow(() => assertPayerCredentialType("contract", "transaction"));
});

test("classic account push credential behavior is unchanged", () => {
  assert.doesNotThrow(() => assertPayerCredentialType("account", "signedHash"));
});

test("muxed and other Stellar address forms are not accepted as payer DIDs", () => {
  assert.throws(
    () => parseStellarPayerDid("did:pkh:stellar:testnet:M-not-a-payer", "testnet"),
    /classic G-address or contract C-address/,
  );
});

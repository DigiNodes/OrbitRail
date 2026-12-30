import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Address } from "@stellar/stellar-sdk";

const require = createRequire(import.meta.url);
const pkg = require("../node_modules/@stellar/mpp/package.json");
if (pkg.version !== "0.7.1") throw new Error("Unexpected @stellar/mpp version: " + pkg.version);

// Address.fromString validates the StrKey and checksum. Use the canonical
// encoded prefix for the account/contract distinction across SDK versions.
assert.equal(
  Address.fromString("GD2NBCZJGYYDKVBHXHM3DR5KPGKTVVZYKOLIMV7R6IMP6QUT6RMEXMLV").toString()[0],
  "G",
  "Stellar G-addresses must be identified as account addresses",
);
assert.equal(
  Address.fromString("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC").toString()[0],
  "C",
  "Stellar C-addresses must be identified as contract addresses",
);

const source = await readFile(
  new URL("../node_modules/@stellar/mpp/dist/charge/server/Charge.js", import.meta.url),
  "utf8",
);

const required = [
  "allowContractPayers = false",
  "publicKeyFromDID(credential.source, allowContractPayers, network)",
  'Address.fromString(expectedFrom).toString().startsWith("C")',
  '? "enforce"',
  'addressType === "contract"',
  'addressType === "account"',
  'pubKey[0] !== "G"',
  '!entryAddress.toString().startsWith("C")',
];
for (const marker of required) {
  if (!source.includes(marker)) throw new Error("Patched MPP server is missing marker: " + marker);
}
console.log("Verified @stellar/mpp 0.7.1 contract-payer patch and Stellar address discriminators.");

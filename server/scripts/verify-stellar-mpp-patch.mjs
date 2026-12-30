import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Address } from "@stellar/stellar-sdk";

const require = createRequire(import.meta.url);
const pkg = require("../node_modules/@stellar/mpp/package.json");
if (pkg.version !== "0.7.1") throw new Error("Unexpected @stellar/mpp version: " + pkg.version);

// Guard the SDK discriminator contract used by the runtime patch. Address.type
// is the normalized "account" | "contract" value; do not inspect the XDR union.
assert.equal(
  Address.fromString("GD2NBCZJGYYDKVBHXHM3DR5KPGKTVVZYKOLIMV7R6IMP6QUT6RMEXMLV").type,
  "account",
  "Stellar G-addresses must be identified as account addresses",
);
assert.equal(
  Address.fromString("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC").type,
  "contract",
  "Stellar C-addresses must be identified as contract addresses",
);

const source = await readFile(
  new URL("../node_modules/@stellar/mpp/dist/charge/server/Charge.js", import.meta.url),
  "utf8",
);

const required = [
  "allowContractPayers = false",
  "publicKeyFromDID(credential.source, allowContractPayers, network)",
  'Address.fromString(expectedFrom).type === "contract"',
  '? "enforce"',
  'addressType === "contract"',
  'addressType === "account"',
  'pubKey[0] !== "G"',
  'entryAddress.type !== "contract"',
];
for (const marker of required) {
  if (!source.includes(marker)) throw new Error("Patched MPP server is missing marker: " + marker);
}
console.log("Verified @stellar/mpp 0.7.1 contract-payer patch and Stellar address discriminators.");

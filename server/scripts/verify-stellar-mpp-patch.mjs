import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkg = require("../node_modules/@stellar/mpp/package.json");
if (pkg.version !== "0.7.1") throw new Error("Unexpected @stellar/mpp version: " + pkg.version);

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
console.log("Verified @stellar/mpp 0.7.1 contract-payer patch.");

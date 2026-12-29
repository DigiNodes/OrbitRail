import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const packageJson = require("../node_modules/@stellar/mpp/package.json");
if (packageJson.version !== "0.7.1") {
  throw new Error(`OrbitRail patch is pinned to @stellar/mpp 0.7.1; found ${packageJson.version}`);
}

const target = new URL("../node_modules/@stellar/mpp/dist/charge/server/Charge.js", import.meta.url);
let source = await readFile(target, "utf8");

function replaceExactlyOnce(input, search, replacement, label) {
  const count = input.split(search).length - 1;
  if (count !== 1) {
    throw new Error(`Expected exactly one match for ${label}; found ${count}. Refusing to patch an unknown SDK build.`);
  }
  return input.replace(search, replacement);
}

source = replaceExactlyOnce(
  source,
  "    allowUnsignedPush = false,",
  "    allowUnsignedPush = false,\n    allowContractPayers = false,",
  "charge option default",
);

source = replaceExactlyOnce(
  source,
  "const expectedFrom = publicKeyFromDID(credential.source);",
  "const expectedFrom = publicKeyFromDID(credential.source, allowContractPayers, network);",
  "pull-mode payer DID resolution",
);

source = replaceExactlyOnce(
  source,
  "const simResponse = await simulateTransfer(tx);",
  `const simResponse = await simulateTransfer(tx, {
              authMode:
                allowContractPayers &&
                Address.fromString(expectedFrom).toScAddress().type === "scAddressTypeContract"
                  ? "enforce"
                  : undefined,
            });`,
  "unsponsored contract-payer enforce-mode simulation",
);

source = replaceExactlyOnce(
  source,
  "verifyAuthEntrySignature(entry, networkPassphrase);",
  `if (
            !allowContractPayers ||
            entryAddress.toScAddress().type !== "scAddressTypeContract"
          ) {
            verifyAuthEntrySignature(entry, networkPassphrase);
          }`,
  "opt-in contract-authorizer verification branch",
);

source = replaceExactlyOnce(
  source,
  "function publicKeyFromDID(source) {",
  "function publicKeyFromDID(source, allowContractPayers = false, network) {",
  "DID parser signature",
);

source = replaceExactlyOnce(
  source,
  "      Keypair.fromPublicKey(pubKey);",
  `      const parsedAddress = Address.fromString(pubKey);
      const addressType = parsedAddress.toScAddress().type;
      const expectedDidNetwork =
        network === "stellar:testnet" ? "testnet" :
        network === "stellar:pubnet" ? "pubnet" : undefined;
      if (
        allowContractPayers &&
        expectedDidNetwork !== undefined &&
        parts[3] !== expectedDidNetwork
      ) {
        throw new Error("Credential DID network does not match the configured Stellar network.");
      }
      if (
        addressType !== "scAddressTypeAccount" &&
        !(allowContractPayers && addressType === "scAddressTypeContract")
      ) {
        throw new Error("Credential source must be a Stellar account or opted-in contract address.");
      }`,
  "Stellar address DID validation",
);

await writeFile(target, source, "utf8");
console.log("Applied OrbitRail's opt-in contract-payer patch to @stellar/mpp@0.7.1.");

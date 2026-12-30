import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const packageJson = require("../node_modules/@stellar/mpp/package.json");
if (packageJson.version !== "0.7.1") {
  throw new Error("OrbitRail patch is pinned to @stellar/mpp 0.7.1; found " + packageJson.version);
}
const target = new URL("../node_modules/@stellar/mpp/dist/charge/server/Charge.js", import.meta.url);
let source = await readFile(target, "utf8");

function replaceExactlyOnce(input, search, replacement, label) {
  const count = input.split(search).length - 1;
  if (count !== 1) {
    throw new Error("Expected exactly one match for " + label + "; found " + count + ". Refusing to patch an unknown SDK build.");
  }
  return input.replace(search, replacement);
}

source = replaceExactlyOnce(source,
  "allowUnsignedPush = false,",
  "    allowUnsignedPush = false,\n    allowContractPayers = false,",
  "charge option default");

source = replaceExactlyOnce(source,
  "const expectedFrom = publicKeyFromDID(credential.source)",
  "const expectedFrom = publicKeyFromDID(credential.source, allowContractPayers, network);",
  "pull-mode payer DID resolution");

source = replaceExactlyOnce(source,
  "const simResponse = await simulateTransfer(tx);",
  "const simResponse = await simulateTransfer(tx, {\n" +
  "              authMode:\n" +
  "                allowContractPayers &&\n" +
  "                Address.fromString(expectedFrom).toString().startsWith(\"C\")\n" +
  "                  ? \"enforce\"\n" +
  "                  : undefined,\n" +
  "            });",
  "unsponsored contract-payer enforce-mode simulation");

source = replaceExactlyOnce(source,
  "verifyAuthEntrySignature(entry, networkPassphrase);",
  "if (\n" +
  "            !allowContractPayers ||\n" +
  "            !entryAddress.toString().startsWith(\"C\")\n" +
  "          ) {\n" +
  "            verifyAuthEntrySignature(entry, networkPassphrase);\n" +
  "          }",
  "opt-in contract-authorizer verification branch");

source = replaceExactlyOnce(source,
  "function publicKeyFromDID(source) {",
  "function publicKeyFromDID(source, allowContractPayers = false, network) {",
  "DID parser signature");

source = replaceExactlyOnce(source,
  "      Keypair.fromPublicKey(pubKey);",
  "      const parsedAddress = Address.fromString(pubKey);\n" +
  "      const normalizedAddress = parsedAddress.toString();\n" +
  "      const addressType = normalizedAddress.startsWith(\"G\")\n" +
  "        ? \"account\"\n" +
  "        : normalizedAddress.startsWith(\"C\")\n" +
  "          ? \"contract\"\n" +
  "          : \"unsupported\";\n" +
          : "unsupported";\n" +
  "      const expectedDidNetwork =\n" +
  "        network === \"stellar:testnet\" ? \"testnet\" :\n" +
  "        network === \"stellar:pubnet\" ? \"pubnet\" : undefined;\n" +
  "      if (\n" +
  "        allowContractPayers &&\n" +
  "        expectedDidNetwork !== undefined &&\n" +
  "        parts[3] !== expectedDidNetwork\n" +
  "      ) {\n" +
  "        throw new Error(\"Credential DID network does not match the configured Stellar network.\");\n" +
  "      }\n" +
  "      if (\n" +
  "        (addressType === \"account\" && pubKey[0] !== \"G\") ||\n" +
  "        (addressType === \"contract\" && pubKey[0] !== \"C\")\n" +
  "      ) {\n" +
  "        throw new Error(\"Credential address prefix does not match its Stellar address type.\");\n" +
  "      }\n" +
  "      if (\n" +
  "        addressType !== \"account\" &&\n" +
  "        !(allowContractPayers && addressType === \"contract\")\n" +
  "      ) {\n" +
  "        throw new Error(\"Credential source must be a Stellar account or opted-in contract address.\");\n" +
  "      }",
  "Stellar address DID validation");

await writeFile(target, source, "utf8");
console.log("Applied OrbitRail's opt-in contract-payer patch to @stellar/mpp@0.7.1.");

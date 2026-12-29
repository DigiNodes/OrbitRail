import { Address, xdr } from "@stellar/stellar-sdk";

export type StellarPayerKind = "account" | "contract";

export type ParsedStellarPayer = {
  address: string;
  kind: StellarPayerKind;
  network: string;
};

export type ExpectedSep41Transfer = {
  currency: string;
  from: string;
  to: string;
  amount: bigint;
};

export type AuthEntryVerificationMode =
  | "verify-classic-signature"
  | "soroban-enforce";

const I128_MASK = (1n << 64n) - 1n;

/**
 * Resolve an MPP did:pkh source without assuming every Stellar payer is a
 * classic G-address. Contract payers are rejected unless the server operator
 * explicitly opts in.
 */
export function parseStellarPayerDid(
  source: unknown,
  expectedNetwork: string,
  options: { allowContractPayers?: boolean } = {},
): ParsedStellarPayer {
  if (typeof source !== "string" || source.length === 0) {
    throw new Error("Credential source is required.");
  }

  const parts = source.split(":");
  if (
    parts.length !== 5 ||
    parts[0] !== "did" ||
    parts[1] !== "pkh" ||
    parts[2] !== "stellar" ||
    parts[3] !== expectedNetwork ||
    !parts[4]
  ) {
    throw new Error("Credential source must be a did:pkh:stellar DID for the configured network.");
  }

  if (!parts[4].startsWith("G") && !parts[4].startsWith("C")) {
    throw new Error("Credential source must be a classic G-address or contract C-address.");
  }

  let address: Address;
  try {
    address = Address.fromString(parts[4]);
  } catch {
    throw new Error("Credential source contains an invalid Stellar address.");
  }

  const addressType = address.toScAddress().type;
  if (addressType === "scAddressTypeAccount") {
    return { address: address.toString(), kind: "account", network: expectedNetwork };
  }

  if (addressType === "scAddressTypeContract") {
    if (options.allowContractPayers !== true) {
      throw new Error("Contract-account payers are disabled by server configuration.");
    }
    return { address: address.toString(), kind: "contract", network: expectedNetwork };
  }

  throw new Error("Credential source must identify a Stellar account or contract address.");
}

/** Contract-account credentials are supported only in pull-mode transaction credentials. */
export function assertPayerCredentialType(
  payerKind: StellarPayerKind,
  credentialType: string,
): void {
  if (payerKind === "contract" && credentialType !== "transaction") {
    throw new Error("Contract-account payers are supported only for pull-mode transaction credentials.");
  }
}

/**
 * Determine the required server-side verification path for an address auth
 * entry. This does not verify the entry: callers MUST run classic Ed25519
 * verification for account credentials, and MUST require enforce-mode Soroban
 * simulation for contract credentials before any broadcast.
 */
export function authEntryVerificationMode(
  entry: xdr.SorobanAuthorizationEntry,
  expectedPayer: string,
): AuthEntryVerificationMode {
  const credentials = entry.credentials;
  const addressCredentials =
    credentials.type === "sorobanCredentialsAddress"
      ? credentials.address
      : credentials.type === "sorobanCredentialsAddressV2"
        ? credentials.addressV2
        : undefined;

  if (!addressCredentials) {
    throw new Error("Only address-type Soroban authorization entries are permitted.");
  }

  const authorizer = Address.fromScAddress(addressCredentials.address);
  if (authorizer.toString() !== expectedPayer) {
    throw new Error("Soroban authorization entry does not belong to the credential payer.");
  }

  const authorizerType = authorizer.toScAddress().type;
  if (authorizerType === "scAddressTypeAccount") {
    return "verify-classic-signature";
  }
  if (authorizerType === "scAddressTypeContract") {
    return "soroban-enforce";
  }

  throw new Error("Unsupported Soroban authorization authorizer type.");
}

/** Validate the auth-entry expiry window before signature checks or simulation. */
export function assertAuthEntryExpiry(
  entry: xdr.SorobanAuthorizationEntry,
  latestLedger: number,
  maximumLedger?: number,
): void {
  const credentials = entry.credentials;
  const addressCredentials =
    credentials.type === "sorobanCredentialsAddress"
      ? credentials.address
      : credentials.type === "sorobanCredentialsAddressV2"
        ? credentials.addressV2
        : undefined;

  if (!addressCredentials) {
    throw new Error("Only address-type Soroban authorization entries are permitted.");
  }

  const expiration = addressCredentials.signatureExpirationLedger;
  if (expiration <= latestLedger) {
    throw new Error("Soroban authorization entry is expired.");
  }
  if (maximumLedger !== undefined && expiration > maximumLedger) {
    throw new Error("Soroban authorization entry expires after the challenge window.");
  }
}

/**
 * Bind the contract-account auth tree to exactly one SEP-41 transfer. The
 * caller must also validate the transaction's complete operation list and
 * invoke Soroban simulation with authMode: "enforce".
 */
export function assertExactSep41TransferAuthorization(
  entry: xdr.SorobanAuthorizationEntry,
  expected: ExpectedSep41Transfer,
): void {
  if (entry.rootInvocation.subInvocations.length !== 0) {
    throw new Error("Contract-account authorization must not contain sub-invocations.");
  }

  const authorized = entry.rootInvocation.function;
  if (authorized.type !== "sorobanAuthorizedFunctionTypeContractFn") {
    throw new Error("Authorization must target a direct SEP-41 contract function.");
  }

  const invocation = authorized.contractFn;
  if (
    Address.fromScAddress(invocation.contractAddress).toString() !== expected.currency ||
    invocation.functionName.toString() !== "transfer" ||
    invocation.args.length !== 3 ||
    Address.fromScVal(invocation.args[0]).toString() !== expected.from ||
    Address.fromScVal(invocation.args[1]).toString() !== expected.to ||
    scValToI128(invocation.args[2]) !== expected.amount
  ) {
    throw new Error("Soroban authorization does not match the exact requested SEP-41 transfer.");
  }
}

function scValToI128(value: xdr.ScVal): bigint {
  if (value.type !== "scvI128") {
    throw new Error("SEP-41 transfer amount must be an i128.");
  }
  return (value.i128.hi << 64n) | (value.i128.lo & I128_MASK);
}

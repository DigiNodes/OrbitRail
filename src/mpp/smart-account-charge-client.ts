import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  nativeToScVal,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { Credential, Method } from "mppx";
import { Mppx } from "mppx/client";
import { z } from "zod/mini";
import type { SmartAccountKit } from "smart-account-kit";

const TESTNET = {
  network: "stellar:testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  nativeXlmSac:
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  spendingLimitPolicy:
    "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5",
} as const;

const ZERO_SOURCE =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Parse an MPP Stellar charge amount, already denominated in token base units (stroops). */
export function parseStroopAmount(value: string): bigint {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new Error("MPP XLM amount must be a positive integer number of stroops.");
  }
  const amount = BigInt(value);
  if (amount > (1n << 127n) - 1n) {
    throw new Error("MPP XLM amount is outside the supported positive i128 range.");
  }
  return amount;
}

/** Format a stroop-denominated XLM amount for human-readable progress messages. */
export function formatStroopsAsXlm(amount: bigint): string {
  if (amount <= 0n) {
    throw new Error("XLM amount must be positive.");
  }
  const whole = amount / 10_000_000n;
  const fraction = (amount % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

const chargeMethod = Method.from({
  name: "stellar",
  intent: "charge",
  schema: {
    credential: {
      payload: z.object({
        transaction: z.string(),
        type: z.literal("transaction"),
      }),
    },
    request: z.object({
      amount: z.string(),
      currency: z.string(),
      recipient: z.string(),
      description: z.optional(z.string()),
      externalId: z.optional(z.string()),
      methodDetails: z.optional(
        z.object({
          network: z.string(),
          feePayer: z.optional(z.boolean()),
          credentialTypes: z.optional(z.array(z.string())),
          reference: z.optional(z.string()),
          issuedAt: z.optional(z.string()),
        }),
      ),
    }),
  },
});

export type SmartAccountChargeClientOptions = {
  kit: SmartAccountKit;
  payerAddress: string;
  contextRuleId: number;
  /** Only this token is currently covered by the verified OrbitRail policy. */
  currency?: string;
  onProgress?: (event: { type: "challenge" | "signing" | "signed"; detail?: string }) => void;
};

/**
 * Creates the client half of OrbitRail's sponsored MPP pull-mode charge flow.
 *
 * It deliberately accepts only the verified Stellar Testnet XLM policy path:
 * the smart-account C-address is the transfer payer, while MPP's sponsored
 * server supplies the transaction source and fee payer. The client signs only
 * the exact Soroban authorization entry with Smart Account Kit; it never signs
 * an envelope with a classic account key.
 *
 * This is a client adapter, not proof of end-to-end MPP support. The server
 * must separately support C-address DIDs and enforce-mode __check_auth
 * simulation before broadcasting.
 */
export function createSmartAccountChargeClient({
  kit,
  payerAddress,
  contextRuleId,
  currency = TESTNET.nativeXlmSac,
  onProgress,
}: SmartAccountChargeClientOptions) {
  const payer = Address.fromString(payerAddress);
  if (payer.toScAddress().type !== "scAddressTypeContract" || payer.toString() !== payerAddress) {
    throw new Error("OrbitRail MPP payer must be a smart-account C-address.");
  }
  if (!Number.isSafeInteger(contextRuleId) || contextRuleId < 0) {
    throw new Error("A valid token-scoped context rule ID is required.");
  }
  if (currency !== TESTNET.nativeXlmSac) {
    throw new Error("This adapter currently supports only the verified Testnet XLM SAC policy.");
  }

  return Method.toClient(chargeMethod, {
    async createCredential({ challenge }) {
      if (challenge.method !== "stellar" || challenge.intent !== "charge") {
        throw new Error("Unsupported MPP challenge: expected stellar charge.");
      }

      const request = challenge.request;
      const details = request.methodDetails;
      if (details?.network !== TESTNET.network) {
        throw new Error("OrbitRail smart-account payments are restricted to Stellar Testnet.");
      }
      if (details.feePayer !== true) {
        throw new Error("OrbitRail currently requires an MPP server-sponsored pull-mode challenge.");
      }
      if (details.credentialTypes && !details.credentialTypes.includes("transaction")) {
        throw new Error("MPP server does not advertise transaction credentials for pull mode.");
      }
      if (request.currency !== currency) {
        throw new Error("The MPP challenge currency is not covered by the configured XLM policy.");
      }

      const rules = await kit.rules.list();
      const policyRule = rules.find(
        (rule) =>
          rule.id === contextRuleId &&
          rule.context_type.tag === "CallContract" &&
          String(rule.context_type.values?.[0]) === currency &&
          rule.policies.includes(TESTNET.spendingLimitPolicy),
      );
      if (!policyRule) {
        throw new Error("The supplied context rule is not the verified token-scoped spending-limit rule.");
      }

      const amount = parseStroopAmount(request.amount);

      const recipient = Address.fromString(request.recipient);
      const expiresAt = challenge.expires ? Date.parse(challenge.expires) : NaN;
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        throw new Error("MPP challenge must have a valid, unexpired challenge expiry.");
      }
      const expiresTimestamp = Math.floor(expiresAt / 1000);

      onProgress?.({ type: "challenge", detail: `${formatStroopsAsXlm(amount)} XLM to ${request.recipient}` });

      const source = new Account(ZERO_SOURCE, "0");
      const transfer = new Contract(currency).call(
        "transfer",
        payer.toScVal(),
        recipient.toScVal(),
        nativeToScVal(amount, { type: "i128" }),
      );
      const unsigned = new TransactionBuilder(source, {
        fee: BASE_FEE,
        networkPassphrase: TESTNET.networkPassphrase,
      })
        .addOperation(transfer)
        .setTimebounds(0, expiresTimestamp)
        .build();

      const server = new rpc.Server(TESTNET.rpcUrl);
      onProgress?.({ type: "signing" });

      // Match the upstream MPP sponsored client path: prepare the transaction
      // and preserve its Soroban resource data before replacing only auth entries.
      const prepared = await server.prepareTransaction(unsigned, false);
      const envelope = prepared.toEnvelope();
      const tx = xdr.expectUnionVariant(envelope, "envelopeTypeTx").v1.tx;

      if (tx.operations.length !== 1) {
        throw new Error("Refusing to sign an MPP transaction with unexpected operations.");
      }

      const operation = tx.operations[0];
      const body = operation.body;
      if (body.type !== "invokeHostFunction") {
        throw new Error("Refusing to sign: expected exactly one invoke-host-function operation.");
      }
      const invoke = body.invokeHostFunctionOp;
      const hostFunction = invoke.hostFunction;
      if (hostFunction.type !== "hostFunctionTypeInvokeContract") {
        throw new Error("Refusing to sign: expected a direct contract invocation.");
      }

      const entries = invoke.auth;
      if (entries.length !== 1) {
        throw new Error("Refusing to sign: expected exactly one smart-account authorization entry.");
      }

      const entry = entries[0];
      const credentials = entry.credentials;
      let addressCredentials:
        | xdr.SorobanAddressCredentials
        | undefined;
      if (credentials.type === "sorobanCredentialsAddress") {
        addressCredentials = credentials.address;
      } else if (credentials.type === "sorobanCredentialsAddressV2") {
        addressCredentials = credentials.addressV2;
      }
      if (!addressCredentials) {
        throw new Error("Refusing to sign: unsupported Soroban credential type.");
      }
      if (Address.fromScAddress(addressCredentials.address).toString() !== payerAddress) {
        throw new Error("Refusing to sign: authorization entry is not for the connected smart account.");
      }

      const root = entry.rootInvocation;
      if (root.subInvocations.length !== 0) {
        throw new Error("Refusing to sign: authorization tree contains unexpected sub-invocations.");
      }
      const authorizedFunction = root.function;
      if (authorizedFunction.type !== "sorobanAuthorizedFunctionTypeContractFn") {
        throw new Error("Refusing to sign: authorization is not a contract function.");
      }
      const contractFn = authorizedFunction.contractFn;
      const authorizedCurrency = Address.fromScAddress(contractFn.contractAddress).toString();
      const args = contractFn.args;
      if (
        authorizedCurrency !== currency ||
        contractFn.functionName.toString() !== "transfer" ||
        args.length !== 3 ||
        Address.fromScVal(args[0]).toString() !== payerAddress ||
        Address.fromScVal(args[1]).toString() !== request.recipient
      ) {
        throw new Error("Refusing to sign: auth entry does not match the exact MPP transfer challenge.");
      }

      const authorizedAmount = scValToBigInt(args[2]);
      if (authorizedAmount !== amount) {
        throw new Error("Refusing to sign: transfer amount differs from the MPP challenge.");
      }

      const signedEntry = await kit.signAuthEntry(entry, {
        contextRuleIds: [contextRuleId],
      });
      invoke.auth[0] = signedEntry;

      const signedXdr = envelope.toXdr("base64");
      onProgress?.({ type: "signed", detail: `${signedXdr.length} bytes of signed transaction XDR` });

      return Credential.serialize({
        challenge,
        payload: { type: "transaction" as const, transaction: signedXdr },
        source: `did:pkh:${TESTNET.network}:${payerAddress}`,
      });
    },
  });
}

function scValToBigInt(value: xdr.ScVal): bigint {
  if (value.type !== "scvI128") {
    throw new Error("Refusing to sign: transfer amount is not an i128 value.");
  }
  const hi = value.i128.hi;
  const lo = value.i128.lo & 0xffffffffffffffffn;
  return (hi << 64n) | lo;
}

/** Creates an MPP fetch client without replacing the page's global fetch. */
export function createSmartAccountMppxClient(options: SmartAccountChargeClientOptions) {
  return Mppx.create({
    methods: [createSmartAccountChargeClient(options)],
    polyfill: false,
  });
}

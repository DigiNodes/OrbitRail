import { XLM_SAC_TESTNET } from "@stellar/mpp";
import { stellar } from "@stellar/mpp/charge/server";
import { Mppx } from "mppx/server";

type UpstreamChargeParameters = Parameters<typeof stellar.charge>[0];

export type OrbitRailMppServerOptions = {
  secretKey: string;
  recipient: string;
  store: NonNullable<UpstreamChargeParameters["store"]>;
  feePayerSecret?: string;
  allowContractPayers?: boolean;
};

/**
 * Creates the isolated Testnet MPP server runtime.
 * The npm dependency tree is independent from the browser adapter.
 */
export function createOrbitRailMppServer(options: OrbitRailMppServerOptions) {
  const {
    secretKey,
    recipient,
    store,
    feePayerSecret,
    allowContractPayers = false,
  } = options;

  const chargeParameters = {
    recipient,
    currency: XLM_SAC_TESTNET,
    network: "stellar:testnet",
    store,
    ...(feePayerSecret ? { feePayer: { envelopeSigner: feePayerSecret } } : {}),
    allowContractPayers,
  } as UpstreamChargeParameters;

  return Mppx.create({
    secretKey,
    methods: [stellar.charge(chargeParameters)],
  });
}

export type OrbitRailChargeHandlerOptions = OrbitRailMppServerOptions & {
  amount: string;
  description?: string;
};

/**
 * Creates a Web Request handler for a protected Testnet resource.
 * A 402 response returns the MPP challenge; successful payment returns a
 * receipt-bearing resource response.
 */
export function createOrbitRailChargeHandler(options: OrbitRailChargeHandlerOptions) {
  const mppx = createOrbitRailMppServer(options);
  const { amount, description = "OrbitRail smart-account Testnet payment" } = options;

  return async function handleCharge(request: Request): Promise<Response> {
    const result = await mppx.charge({ amount, description })(request);
    if (result.status === 402) return result.challenge;
    return result.withReceipt(
      Response.json({
        ok: true,
        service: "OrbitRail",
        network: "stellar:testnet",
      }),
    );
  };
}

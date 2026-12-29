import { Redis } from "@upstash/redis";
import { Keypair } from "@stellar/stellar-sdk";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createOrbitRailChargeHandler } from "../src/index.js";
import { createOrbitRailAtomicStore } from "../src/store.js";

export const config = {
  api: {
    bodyParser: false,
  },
};

let chargeHandler:
  | ReturnType<typeof createOrbitRailChargeHandler>
  | undefined;

function getChargeHandler() {
  if (chargeHandler) return chargeHandler;

  const secretKey = process.env.MPP_SECRET_KEY;
  const feePayerSecret = process.env.STELLAR_FEE_PAYER_SECRET;
  const recipient = process.env.STELLAR_RECIPIENT;
  const amount = process.env.MPP_CHARGE_AMOUNT ?? "0.5";

  if (!secretKey || secretKey.length < 32) {
    throw new Error("MPP_SECRET_KEY is missing or too short.");
  }
  if (!feePayerSecret) {
    throw new Error("STELLAR_FEE_PAYER_SECRET is not configured.");
  }
  if (!recipient) {
    throw new Error("STELLAR_RECIPIENT is not configured.");
  }
  if (Keypair.fromSecret(feePayerSecret).publicKey() !== recipient) {
    throw new Error("The fee-payer secret does not match STELLAR_RECIPIENT.");
  }
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    throw new Error("Upstash Redis credentials are not configured.");
  }

  const redis = Redis.fromEnv();
  const store = createOrbitRailAtomicStore(redis);

  chargeHandler = createOrbitRailChargeHandler({
    secretKey,
    recipient,
    store,
    feePayerSecret,
    amount,
    description: "OrbitRail smart-account Testnet payment",
    allowContractPayers: true,
  });

  return chargeHandler;
}

function setCorsHeaders(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigin: string,
) {
  const origin = req.headers.origin;
  if (origin && origin !== allowedOrigin) return false;

  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Accept-Payment, Authorization, Content-Type, Payment-Signature",
  );
  res.setHeader(
    "Access-Control-Expose-Headers",
    "WWW-Authenticate, Payment-Receipt",
  );
  return true;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const allowedOrigin = process.env.ALLOWED_ORIGIN;
  if (!allowedOrigin) {
    res.statusCode = 500;
    res.end("MPP resource server is not configured.");
    return;
  }

  if (!setCorsHeaders(req, res, allowedOrigin)) {
    res.statusCode = 403;
    res.end("Origin not allowed.");
    return;
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    res.statusCode = 405;
    res.end("Method not allowed.");
    return;
  }

  try {
    const host = req.headers.host ?? "orbitrail-mpp.invalid";
    const forwardedProto = req.headers["x-forwarded-proto"];
    const protocol = Array.isArray(forwardedProto)
      ? forwardedProto[0]
      : forwardedProto ?? "https";

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    }

    const body =
      req.method === "GET"
        ? undefined
        : (Readable.toWeb(req) as ReadableStream<Uint8Array>);

    const request = new Request(
      new URL(req.url ?? "/api/charge", `${protocol}://${host}`),
      {
        method: req.method,
        headers,
        ...(body ? { body, duplex: "half" } : {}),
      } as RequestInit,
    );

    const response = await getChargeHandler()(request);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => {
      if (name.toLowerCase() !== "transfer-encoding") {
        res.setHeader(name, value);
      }
    });
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        error: "MPP resource server failed. Check server configuration and logs.",
      }),
    );
  }
}

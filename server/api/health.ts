export default function handler(
  _request: { method?: string },
  response: {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(body?: string): void;
  },
) {
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");

  const required = [
    "MPP_SECRET_KEY",
    "STELLAR_FEE_PAYER_SECRET",
    "STELLAR_RECIPIENT",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "ALLOWED_ORIGIN",
  ];
  const missing = required.filter((key) => !process.env[key]);

  response.statusCode = missing.length === 0 ? 200 : 503;
  response.end(
    JSON.stringify({
      status: missing.length === 0 ? "configured" : "missing_configuration",
      service: "orbitrail-mpp-resource",
      network: "stellar:testnet",
      missing,
    }),
  );
}

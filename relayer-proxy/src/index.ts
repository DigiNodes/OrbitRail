export interface Env {
  ALLOWED_ORIGIN: string;
  UPSTREAM_URL: string;
  UPSTREAM_ALLOWED_ORIGIN: string;
}

const MAX_BODY_BYTES = 64 * 1024;
const ALLOWED_REQUEST_HEADERS = [
  "content-type",
  "x-client-name",
  "x-client-version",
];

function corsHeaders(origin: string): Headers {
  return new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": ALLOWED_REQUEST_HEADERS.join(", "),
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  });
}

function jsonError(status: number, error: string, origin?: string): Response {
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  if (origin) {
    for (const [key, value] of corsHeaders(origin)) headers.set(key, value);
  }
  return new Response(JSON.stringify({ success: false, error }), { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin") ?? undefined;

    if (origin && origin !== env.ALLOWED_ORIGIN) {
      return jsonError(403, "Origin is not allowed", undefined);
    }

    if (request.method === "OPTIONS") {
      if (!origin) return new Response(null, { status: 204 });
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/") return jsonError(404, "Not found", origin);
    if (request.method !== "GET" && request.method !== "POST") {
      return jsonError(405, "Method not allowed", origin);
    }

    if (request.method === "POST") {
      const contentType = request.headers.get("Content-Type") ?? "";
      if (!contentType.toLowerCase().startsWith("application/json")) {
        return jsonError(415, "Content-Type must be application/json", origin);
      }
      const declaredLength = Number(request.headers.get("Content-Length") ?? "0");
      if (declaredLength > MAX_BODY_BYTES) {
        return jsonError(413, "Request body is too large", origin);
      }
    }

    try {
      const headers = new Headers({
        "Origin": env.UPSTREAM_ALLOWED_ORIGIN,
        "Accept": "application/json",
      });
      for (const name of ALLOWED_REQUEST_HEADERS) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
      }

      const body = request.method === "POST"
        ? await request.arrayBuffer()
        : undefined;
      if (body && body.byteLength > MAX_BODY_BYTES) {
        return jsonError(413, "Request body is too large", origin);
      }

      const upstream = await fetch(env.UPSTREAM_URL, {
        method: request.method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
      });

      const responseHeaders = new Headers();
      const contentType = upstream.headers.get("Content-Type");
      if (contentType) responseHeaders.set("Content-Type", contentType);
      responseHeaders.set("Cache-Control", "no-store");
      if (origin) {
        for (const [key, value] of corsHeaders(origin)) responseHeaders.set(key, value);
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      });
    } catch {
      return jsonError(502, "Upstream Testnet relayer request failed", origin);
    }
  },
};

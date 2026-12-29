import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import chargeHandler from "../api/charge.js";
import healthHandler from "../api/health.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

function route(req: IncomingMessage, res: ServerResponse): void {
  const pathname = new URL(req.url ?? "/", "http://localhost").pathname;

  if (pathname === "/api/health") {
    healthHandler(req, res);
    return;
  }

  if (pathname === "/api/charge") {
    void chargeHandler(req, res);
    return;
  }

  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: "Not found." }));
}

const server = createServer((req, res) => {
  try {
    route(req, res);
  } catch (error) {
    console.error("OrbitRail request dispatch failed:", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    if (!res.writableEnded) {
      res.end(JSON.stringify({ error: "Internal server error." }));
    }
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`OrbitRail MPP server listening on 0.0.0.0:${port}`);
});

function shutdown(signal: string): void {
  console.log(`Received ${signal}; shutting down OrbitRail MPP server.`);
  server.close((error) => {
    if (error) {
      console.error("HTTP server shutdown failed:", error);
      process.exitCode = 1;
    }
  });
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

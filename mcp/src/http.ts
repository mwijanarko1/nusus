import { createMcpHandler } from "@modelcontextprotocol/server";
import type { TurathClientOptions } from "nusus/turath";
import { createServerFactory } from "./server.js";

/**
 * Web-standard streamable HTTP handler for hosted deployments (Cloudflare Workers, Bun, Deno).
 * Stateless: every request gets a fresh server, so it scales horizontally with no session store.
 */
export const createHttpHandler = (options: TurathClientOptions & { onerror?: (error: Error) => void } = {}) => {
  const { onerror, ...turath } = options;
  return createMcpHandler(createServerFactory(turath), { onerror });
};

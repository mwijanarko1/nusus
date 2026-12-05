#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServerFactory } from "./server.js";

declare const process: {
  env: Record<string, string | undefined>;
  stderr: { write(value: string): void };
  exitCode?: number;
};

const baseUrl = process.env.NUSUS_TURATH_BASE_URL;

try {
  serveStdio(createServerFactory(baseUrl ? { baseUrl } : {}), {
    onerror: (error) => {
      process.stderr.write(`nusus-mcp failed: ${error.message}\n`);
      process.exitCode = 1;
    },
  });
} catch (error) {
  process.stderr.write(`nusus-mcp failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}

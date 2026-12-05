import { bindings, defineConfig } from "@cloudflare/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "mcp",
    compatibilityDate: "2026-09-28",
    entrypoint,
    env: {
      // Domain-verification token from the OpenAI plugin dashboard; empty until issued.
      OPENAI_APPS_CHALLENGE: bindings.text(""),
      // Per-IP cap on /mcp. ChatGPT traffic arrives from a few shared OpenAI egress IPs,
      // so this is sized to stop a single abusive client, not to meter individual users.
      MCP_RATE_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 300, period: 60 } }),
    },
  },
});

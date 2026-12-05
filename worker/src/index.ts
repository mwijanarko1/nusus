import { env } from "cloudflare:workers";
import { createHttpHandler } from "../../mcp/src/http.ts";
import { home, privacy, terms } from "./pages.ts";

const mcp = createHttpHandler({
  onerror: (error) => console.error("nusus-mcp:", error.message),
});

const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    switch (pathname) {
      case "/mcp": {
        const key = request.headers.get("cf-connecting-ip") ?? "unknown";
        const { success } = await env.MCP_RATE_LIMIT.limit({ key });
        if (!success) {
          return new Response("Too many requests", { status: 429, headers: { "retry-after": "60" } });
        }
        return mcp.fetch(request);
      }
      case "/.well-known/openai-apps-challenge":
        return env.OPENAI_APPS_CHALLENGE
          ? new Response(env.OPENAI_APPS_CHALLENGE, { headers: { "content-type": "text/plain" } })
          : new Response("Not found", { status: 404 });
      case "/":
        return html(home);
      case "/privacy":
        return html(privacy);
      case "/terms":
        return html(terms);
      default:
        return new Response("Not found", { status: 404 });
    }
  },
} satisfies ExportedHandler;

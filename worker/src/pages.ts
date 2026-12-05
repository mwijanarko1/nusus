const repo = "https://github.com/mwijanarko1/nusus";

const page = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; --fg: #1a1a1a; --bg: #fdfcf9; --accent: #1f6f5c; }
  @media (prefers-color-scheme: dark) { :root { --fg: #e8e6e1; --bg: #141414; --accent: #6fc2a9; } }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 system-ui, sans-serif; }
  main { max-width: 42rem; margin: 0 auto; padding: 3rem 1rem; }
  a { color: var(--accent); }
  code { font-size: 0.9em; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;

export const home = page("Nusus", `
<h1>Nusus</h1>
<p>Search and cite classical Islamic and Arabic texts from the <a href="https://app.turath.io/">Turath</a> library, with exact passages, page locators, and links back to the source.</p>
<p>This server exposes the Nusus tools over the Model Context Protocol at <code>/mcp</code>. Install the Nusus plugin in ChatGPT or Codex to use it, or see the <a href="${repo}#readme">README</a> for the CLI, SDK, and local MCP server.</p>
<p><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="${repo}/issues">Support</a></p>
`);

export const privacy = page("Nusus privacy policy", `
<h1>Privacy policy</h1>
<p>Last updated: 6 October 2026</p>
<p>Nusus is an open-source research tool maintained by Mikhail Wijanarko. This policy covers the hosted Nusus MCP server.</p>
<h2>What we receive</h2>
<p>When you use Nusus through ChatGPT, Codex, or another MCP client, the server receives the tool requests your assistant sends: search queries, book, author, category, and page IDs. It does not receive your name, account details, or the rest of your conversation.</p>
<h2>How it is used</h2>
<p>Each request is forwarded to the public Turath API (<code>api.turath.io</code>) to fetch the texts you asked for, and the results are returned to your assistant. Nusus has no accounts, does not store your queries in a database, and does not sell or share data, use it for advertising, or train models on it.</p>
<h2>Logs</h2>
<p>The server runs on Cloudflare Workers. Cloudflare may keep short-lived operational logs (such as request time, path, and errors) to run and secure the service. Turath receives the queries Nusus forwards to it, under its own terms.</p>
<h2>Contact</h2>
<p>Questions or requests: open an issue at <a href="${repo}/issues">${repo}/issues</a>.</p>
`);

export const terms = page("Nusus terms of service", `
<h1>Terms of service</h1>
<p>Last updated: 6 October 2026</p>
<p>The hosted Nusus MCP server is provided free of charge, as is, without warranty of any kind, under the same terms as the <a href="${repo}/blob/main/LICENSE">MIT-licensed</a> source code.</p>
<h2>What Nusus does</h2>
<p>Nusus retrieves and cites passages from the Turath library. It does not grade hadith, issue religious rulings (fatwas), or verify the scholarly accuracy of any text. Check important conclusions against the cited source and qualified scholars.</p>
<h2>Acceptable use</h2>
<p>Don't use the service to overload or disrupt it or the upstream Turath API, or to bulk-download the library. Requests may be rate-limited or blocked to keep the service available.</p>
<h2>Third-party content</h2>
<p>Texts come from Turath and remain subject to their original rights and Turath's own terms. Nusus is not affiliated with Turath or Shamela.</p>
<h2>Changes</h2>
<p>These terms may change; the date above shows the latest version. The service may be changed or discontinued at any time.</p>
`);

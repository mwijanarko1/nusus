# Nusus

Nusus searches and cites classical Islamic and Arabic texts from [Turath](https://app.turath.io/). The `nusus` package provides the CLI and TypeScript SDK. [`nusus-mcp`](https://www.npmjs.com/package/nusus-mcp) lets compatible agents call the research tools directly.

**Links:** [npm](https://www.npmjs.com/package/nusus) · [GitHub](https://github.com/mwijanarko1/nusus) · [Changelog](https://github.com/mwijanarko1/nusus/blob/main/CHANGELOG.md)

The request-policy options below require `nusus 0.8.0` or newer. The twelve-tool MCP interface requires `nusus-mcp 0.3.0` or newer. Check the installed version or the connected tool list. See the [coordinated release guide](https://github.com/mwijanarko1/nusus/blob/main/docs/releases.md) for preparation and publication gates.

## Which interface do I need?

**Using an AI agent?** Choose [local MCP](#local-mcp-server) if your client supports it, even if the agent also has shell access. Use the [CLI](#agent-cli) for direct terminal use, shell scripts, or agents that cannot use local MCP. Use the [SDK](#sdk) in application code.

MCP, CLI, and SDK use the same retrieval core and return Turath citations.

| Interface | Where it helps | Trade-offs |
| --- | --- | --- |
| [Local MCP](#local-mcp-server) (`nusus-mcp`) | A compatible agent discovers the tools and their arguments. It can reuse the server across calls without launching a CLI command each time. | Needs Node.js 20+ and client configuration. Tool calls do not accept retry or concurrency settings. |
| [CLI](#agent-cli) (`nusus`) | Direct terminal lookups and repeatable shell scripts. JSONL or readable text, exit codes, and request-policy flags. No MCP setup. | Needs Node.js 20+ and shell access. Separate invocations start new processes and do not share local queue or cooldown state. |
| [SDK](#sdk) (`nusus`) | TypeScript or JavaScript applications that need typed results and direct control over requests, retries, and cancellation. | Requires integration code. Does not register agent tools or provide a shell interface by itself. |

## Set up an AI agent

Connect over [local stdio](#local-mcp-server) using the [MCP setup guide](https://github.com/mwijanarko1/nusus/tree/main/mcp#connect-nusus). Nusus does not provide a hosted MCP endpoint. If your agent cannot use local MCP but can run shell commands, use the [CLI](#agent-cli).

Once connected, ask your research question in plain language. For example:

> Can a buyer or seller back out after agreeing to a sale? Quote the Arabic, cite your sources, and tell me what you could not support.

You do not need to supply Arabic. The agent chooses an Arabic query from likely source wording or legal terms. For this question, it might call `retrieve` with:

```json
{"query":"البيعان بالخيار ما لم يتفرقا","maxPassages":3,"maxCharsPerPassage":2000}
```

A few short passages are a starting point, not a requirement. The agent checks the returned text, then expands only for missing evidence or clipped context. It can use `find_books` or `find_authors` when a particular book or author needs resolving. Each material claim or scholarly view needs direct support from the cited text. The agent should flag gaps.

A separate skill file is optional. For reusable research instructions covering both MCP and CLI, copy [`docs/turath-research-SKILL.md`](https://github.com/mwijanarko1/nusus/blob/main/docs/turath-research-SKILL.md) to a `turath-research/SKILL.md` directory supported by your agent. The file also ships at `node_modules/nusus/docs/turath-research-SKILL.md` in a local npm installation.

## Check for updates

At setup or if a documented command, flag, or tool is missing, agents should check the relevant package on npm and compare it with the installed or running version. If a newer version is available, they should report both versions and ask before updating. You can also check manually:

```bash
npm view nusus version      # CLI and SDK
npm view nusus-mcp version  # Local MCP
```

These commands show the published npm versions without installing anything. Compare with `nusus --version` for the CLI, `npm ls nusus` in the SDK project, or the server version shown by your MCP client if available. After updating MCP, restart or reconnect the client and check its tool list. If you copied the skill into your agent's skill directory, refresh that copy separately.

## CLI quick start

The CLI needs **Node.js 20+** (ships with `npm`):

```bash
npm install -g nusus   # or: npx nusus …
# or, in a project: npm install nusus / bun add nusus
nusus --help
```

### No Node yet?

Install Node first, then run the commands above.

| OS | Easiest path |
| --- | --- |
| **Windows** | Install **[Node.js](https://nodejs.org/en/download/current)** (the `.msi` installer). Or in PowerShell (Windows 10+): `winget install OpenJS.NodeJS.LTS` |
| **macOS** | Install **[Node.js](https://nodejs.org/en/download/current)** (the `.pkg` installer). Homebrew is optional: `brew install node` |
| **Linux** | Install **[Node.js](https://nodejs.org/en/download/current)** from the Node site, or your distro (`apt`/`dnf`/etc.). |

You do **not** need Homebrew, Bun, Claude Desktop, or a local Shamela library. After Node is installed, open a **new** terminal and check:

```bash
node -v   # v20 or newer
npm -v
```

## SDK

```ts
import { createTurathClient } from "nusus/turath";

const turath = createTurathClient({ timeout: 10_000 });
const books = turath.findBooks("الأربعون النووية");
const authors = turath.findAuthors("النووي");
const categories = turath.listCategories();
const catalog = turath.getCatalogMetadata();
const results = await turath.search("إنما الأعمال بالنيات", {
  bookIds: [147927],
});
const context = await turath.getContext(results.items[0]);

console.log(context.text);
console.log(context.citation);
console.log(context.locator);
console.log(context.url); // primary Turath URL
console.log(context.alternateUrls?.shamela); // same book/page on Shamela
```

Agent-ready retrieval is one call. By default each hit is a single page with a match-centered excerpt; adjacent pages are opt-in:

```ts
const context = await turath.retrieve("النية", {
  maxPassages: 5,
  maxCharsPerPassage: 2_000,
  // pagesBefore: 1,
  // pagesAfter: 1,
});

for (const passage of context.passages) {
  console.log(passage.citation); // includes تراث bookId + صفحة تراث
  console.log(passage.locator); // { bookId, internalPage, url, ... }
  console.log(passage.provenance); // rank, truncation, scope, ...
}
```

### Rate limits, retries, and request scheduling

Each client owns one request scheduler. It covers every live call, including simultaneous `getPages`, `getContext`, `retrieve`, and direct calls. All limits are client-local and in memory. They are not shared across clients, processes, or IP addresses, and nothing guesses Turath's quota.

| Option | Default | Meaning |
| --- | --- | --- |
| `timeout` | `10000` | Per-attempt timeout in ms (`0` disables). Each retry gets a fresh timeout. Queue and retry waits do not count. |
| `concurrency` | `6` | Maximum simultaneous requests per client (positive integer). |
| `minRequestInterval` | `0` | Minimum ms between request starts per client. |
| `maxRetries` | `0` | Retries after the first attempt. Only `RATE_LIMITED` retries. Default is no retry. |
| `retryDelay` | `1000` | Base wait in ms, capped by `maxRetryDelay`. Without `Retry-After`, retries use capped exponential backoff. |
| `maxRetryDelay` | `30000` | Longest wait in ms the client accepts. A longer penalty fails with the original `RATE_LIMITED` error instead of retrying early. |

```ts
const turath = createTurathClient({ maxRetries: 2, concurrency: 3, minRequestInterval: 250 });
```

`NususError.retryAfter` is a number of seconds, parsed from a `Retry-After` delta or computed from its HTTP date. After a rate limit, the client pauses every queued request for that penalty. Queued requests fail with `RATE_LIMITED` when the pause exceeds `maxRetryDelay`. After the pause, one request runs first and normal concurrency resumes when it succeeds. Aborting a signal cancels queued work, pacing waits, and retry waits. Use an operation-level signal such as `AbortSignal.timeout(20000)` to bound total time, including queues and waits. A successful HTTP response whose body has a non-empty `error` field is an error. `rate_limit_exceeded` becomes `RATE_LIMITED` and any other value becomes `INVALID_RESPONSE`. It is never an empty result.

All requests support `AbortSignal`; failures use the exported `NususError` codes. Public passage text is plain Arabic with Turath presentation/highlight tags removed; low-level page/search/book calls retain the exact upstream payload in optional `raw`, while agent-ready `retrieve()` omits it. Passage `url` remains the primary Turath link; when an internal page ID is available, `alternateUrls.shamela` links to the same book/page on Shamela. If an exact live query has zero matches, search tries normalized Arabic variants and reports the first successful one as `effectiveQuery`. Multi-page context includes `segments` with per-page text offsets, citations, locators, primary URLs, and Shamela alternate URLs. Search filters currently accept one Turath ID each because that is all the upstream API has verified. The core SDK is retrieval-only: no madhhab ranking, fatwa logic, or hadith grading.

## Agent CLI

The package installs a `nusus` binary (`scripts/search.mjs`) that wraps the SDK as research commands for terminals, scripts, and agents with shell access.

```bash
npm install -g nusus   # or: npx nusus …
nusus --help
nusus --version

# Discover (offline bundled catalog)
nusus find-books "الأربعون النووية" --limit 5
nusus find-books --author-id 44 --limit 10
nusus find-authors "النووي" --limit 5
nusus list-categories
nusus catalog

# Search / retrieve (live Turath)
nusus search "إنما الأعمال بالنيات" --book-id 147927
nusus retrieve "النية" --max-passages 3 --max-chars 2000

# Page / metadata (live)
nusus get-page --book-id 147927 --page-id 5
nusus get-pages --book-id 147927 --from 5 --to 7
nusus get-context --book-id 147927 --page-id 5 --pages-before 1 --pages-after 1
nusus get-book 147927
nusus find-toc "الحديث الأول" --book-id 147927 --limit 10
nusus get-author 44
```

Default stdout is **JSONL** (one object per line, camelCase, every line has `type`). Use `--format text` for compact human lines. For agent-facing search, `--format compact-jsonl` keeps full passage text, citations, and page references with less repeated metadata. `search --limit N` emits the first N hits on the requested upstream page and includes `returned` in the meta record.

`search`, `get-pages`, and `get-context` return full text unless you pass `--max-chars N` (1-20000). The cap applies to each search hit, each page, or the combined context (which keeps the requested page). A cut passage has `truncation: { offset, originalLength }` (UTF-16 units; `--format text` shows `…`) and no `snippet`; URLs and citations are unchanged. It limits output only, not upstream requests.

`get-pages` and `retrieve` normally print after every page has arrived, and one failed page fails the command. Pass `--stream` to print `meta` first (with `requested`), then each passage as it is ready, in completion order (use `location.internalPage` or `provenance.rank` to reorder). Successful passages are kept when others fail; stderr then carries one JSON error with a `failures` list, and the exit code is nonzero. A rate limit cancels the remaining pages.

Offline `find-books`/`find-authors` also match a single `و` typed for `ؤو` (الأرنوط for الأرنؤوط) when nothing matches more closely.

Diagnostics are JSON on **stderr** only. Unknown or command-inapplicable flags are rejected.

| Record `type` | Commands |
| --- | --- |
| `meta` | First line of `find-books`, `find-authors`, `search`, `retrieve`, `get-pages`, `find-toc` |
| `book` / `author` / `category` / `catalog` | Discovery + `get-book` / `get-author` |
| `passage` | `search`, `retrieve`, `get-page`, `get-pages`, `get-context` |
| `toc-entry` | `find-toc` |

| Exit | Meaning |
| --- | --- |
| 0 | Success (including zero hits; find/search/retrieve emit a `meta` line; offline finders report `returned`, live search/retrieve report `totalMatches`) |
| 1 | Usage / invalid argument |
| 2 | Not found |
| 3 | Rate limit / HTTP / invalid response / timeout (`ABORTED`) / internal |

`page-id` is Turath’s internal page (`location.internalPage`), not the printed page. `search`/`retrieve` accept at most one `--book-id`, one `--author-id`, and one `--category-id` (filters may be combined). Offline `find-books` accepts repeated `--author-id`/`--category-id` and may omit the title query when those filters are set. `--timeout 0` disables the per-attempt request timeout (max `600000`). There is no madhhab ranking or multi-book fanout in the CLI.

Global request-policy flags map to the SDK options above and apply to this process only:

| Flag | Default | Range | SDK option |
| --- | --- | --- | --- |
| `--retry <n>` | `0` (no retry) | `0`-`10` | `maxRetries` |
| `--retry-delay <ms>` | `1000` | `0`-`600000` | `retryDelay` |
| `--max-retry-delay <ms>` | `30000` | `0`-`2147483647` | `maxRetryDelay` |
| `--concurrency <n>` | `6` | `1`-`32` | `concurrency` |
| `--min-request-interval <ms>` | `0` | `0`-`600000` | `minRequestInterval` |

Rate-limit errors keep the stderr JSON shape in every format. `error.retryAfter` is in seconds and the message ends with a hint such as `Retry after 1136 seconds`. With `--retry`, the CLI waits for `Retry-After` and fails with exit code 3 when the wait exceeds `--max-retry-delay`.

Repo layout and module boundaries: [codebase map](https://github.com/mwijanarko1/nusus/blob/main/docs/CODEBASE_MAP.md). Agent instructions: [research skill](https://github.com/mwijanarko1/nusus/blob/main/docs/turath-research-SKILL.md).

## Local MCP server

[`nusus-mcp`](https://www.npmjs.com/package/nusus-mcp) provides twelve read-only research tools over local stdio in version 0.3.0 (see the [MCP README](https://github.com/mwijanarko1/nusus/blob/main/mcp/README.md)). It requires Node.js 20+; `npx` fetches the package on first launch.

MCP tool errors contain `{ code, message }` with `isError: true`. On `RATE_LIMITED`, honor any stated cooldown; otherwise report the limit and stop live calls instead of immediately retrying or switching interfaces. The tool error object does not include SDK `retryAfter`, and CLI request-policy flags are not MCP arguments.

**Claude Desktop:** add this to `claude_desktop_config.json` (Settings → Developer → Edit Config) and restart the app:

```json
{
  "mcpServers": {
    "nusus": {
      "command": "npx",
      "args": ["-y", "nusus-mcp"]
    }
  }
}
```

**Other local MCP clients** (Cursor, VS Code, etc.): register the server in the client's MCP settings. Use command `npx` and arguments `["-y", "nusus-mcp"]`.

### Paste this to an AI agent to install it for you

If you want help configuring a specific MCP client, give the agent the client's name and use this prompt:

```
Connect Nusus MCP for classical Islamic text research via Turath in [MY MCP CLIENT] only.

Package: https://www.npmjs.com/package/nusus-mcp (local stdio server, no API key)

1. Verify Node.js 20+ with `node -v`. If needed, install Node.js from https://nodejs.org/en/download/current and open a new shell.
2. Use command `npx` with arguments ["-y", "nusus-mcp"]. If the app cannot find npx, use the absolute path from `which npx` or `where.exe npx`.
3. Configure only the client I named. Merge into existing settings; do not overwrite other servers:
   - Claude Desktop: add to "mcpServers" in claude_desktop_config.json (macOS: ~/Library/Application Support/Claude/; Windows: %APPDATA%\Claude\; Linux: ~/.config/Claude/).
   - Claude Code: run `claude mcp add nusus -- npx -y nusus-mcp`.
   - Cursor: add to "mcpServers" in ~/.cursor/mcp.json (or .cursor/mcp.json in a project).
   - VS Code: add to "servers" in the user mcp.json via the "MCP: Open User Configuration" command, type "stdio".
   - Codex CLI: add a [mcp_servers.nusus] table to ~/.codex/config.toml. Put command = "npx" and args = ["-y", "nusus-mcp"] on separate lines below the table header.
4. If the tools are visible, call `find_books` with `{"query":"الأربعون النووية","limit":5}`. Otherwise tell me how to reconnect or restart the client and verify the tool call there.
5. Run `npm view nusus-mcp version` and compare it with the running server version if the client shows it. If a newer version is available, tell me both versions and ask if I want to update. If you cannot verify the running version, say so. Do not upgrade packages or change version pins without my approval.

Do not add API keys or env vars; none are needed. Optional: NUSUS_TURATH_BASE_URL overrides the Turath API base URL for testing.
```

If the app cannot find `npx` because it starts with a limited `PATH`, use the absolute path from `which npx` (macOS/Linux) or `where.exe npx` (Windows). See the [MCP README](https://github.com/mwijanarko1/nusus/blob/main/mcp/README.md) for tool arguments and development instructions.

## Known limitations

Book and category discovery uses a bundled snapshot of 8,593 books (Turath snapshot from March 2026, extended on 2026-12-19 with 469 books from the metadata in Shamela's official public database download dated 2026-07-30) because Turath does not expose verified catalog endpoints. Books added after that date may be absent until the snapshot is refreshed. Existing rows keep their Turath values.

Offline author discovery uses an ID→name map verified via official `GET /author` only (no fabricated names), plus live `getAuthor()` for full metadata. `getCatalogMetadata()` reports known book/author ID counts, resolved offline names, and unresolved author IDs. Re-hydrate or resume with `bun scripts/refresh-catalog.mjs authors` (resumable, rate-limit aware). `bun scripts/refresh-catalog.mjs books` adds new books from Shamela's official public database download, found through its download page, or from a zip URL you pass with `--source`.

Browser support is not claimed because the checked API responses do not advertise CORS support.

Shamela alternate URLs are reader links, not an automatic API fallback. An official keyless Shamela MCP service was checked successfully, but a separate provider adapter is not implemented. Its pagination, metadata and provenance differ. See the [Shamela investigation](https://github.com/mwijanarko1/nusus/blob/main/docs/shamela.md).

## Development

```bash
bun install
bun run build   # CLI bin loads dist/; also auto-built by CLI tests if missing
bun test
bun run typecheck

# optional live contract (also scheduled via GitHub Actions)
bun run test:live

# catalog maintenance
bun scripts/refresh-catalog.mjs authors --limit 10
bun scripts/refresh-catalog.mjs books    # adds new books from Shamela's official database download (Range reads, about 2 MB in testing)
# then hydrate names for new author IDs: bun scripts/refresh-catalog.mjs authors
```

Release checks use actual npm tarballs and an isolated Node consumer, not just the source checkout. See [docs/releases.md](https://github.com/mwijanarko1/nusus/blob/main/docs/releases.md). Publishing, hosted deployment and plugin submission are separate approval steps.

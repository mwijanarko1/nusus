# nusus-mcp

[Model Context Protocol](https://modelcontextprotocol.io/) server for searching and citing classical Islamic and Arabic texts from Turath. A compatible client discovers the tools and their arguments when it connects. No separate skill file or CLI invocation is needed to call them.

See the [changelog](https://github.com/mwijanarko1/nusus/blob/main/CHANGELOG.md) for Nusus SDK, CLI, and MCP release notes.

## Compare interfaces

- **Local MCP:** Recommended for agents whose clients support local MCP, even if they have shell access. Reuse a server across calls and get native tool schemas. Requires Node.js 20+ and client configuration.
- **CLI:** Use for direct terminal work, shell scripts, or agents without local MCP support. It provides JSONL or text, exit codes, and request-policy flags. Each invocation starts a new process, and local cooldown state is not shared between processes.
- **SDK:** Get typed results and control retries, concurrency, and cancellation directly from TypeScript or JavaScript. Requires application code.

MCP does not expose retry or concurrency settings as tool arguments.

See the [full comparison and CLI/SDK setup](https://github.com/mwijanarko1/nusus#which-interface-do-i-need).

## Connect Nusus

Use local stdio with a client that can launch a server. It requires Node.js 20+. Nusus does not provide a hosted MCP endpoint.

For local stdio, register a server named `nusus` with command `npx` and arguments `["-y", "nusus-mcp"]` in your client's MCP settings. In Claude Code, run:

```bash
claude mcp add nusus -- npx -y nusus-mcp
```

For Codex, add this to your MCP configuration:

```toml
[mcp_servers.nusus]
command = "npx"
args = ["-y", "nusus-mcp"]
```

### Claude Desktop

Add the `nusus` entry to `claude_desktop_config.json`, keep any existing entries, and restart Claude Desktop:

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

`npx` downloads the npm package automatically; users do not need to clone this repository. Claude Desktop may start with a limited `PATH`. If it cannot find `npx`, replace `"npx"` with the absolute path printed by `which npx` (macOS/Linux) or `where.exe npx` (Windows).

### Try a lookup

To check the connection, ask your agent to call `find_books` with `{"query":"الأربعون النووية","limit":5}`. It should return catalog entries without a live Turath request.

Then ask a research question in plain language:

> Can a buyer or seller back out after agreeing to a sale? Quote the Arabic, cite your sources, and tell me what you could not support.

You do not need to supply Arabic. The agent chooses an Arabic query from likely source wording or legal terms. For this question, it might call `retrieve` with:

```json
{"query":"البيعان بالخيار ما لم يتفرقا","maxPassages":3,"maxCharsPerPassage":2000}
```

A few short passages are a starting point, not a requirement. The agent checks the returned text, then expands only for missing evidence or clipped context. It can use `find_books` or `find_authors` when a particular book or author needs resolving. Each material claim or scholarly view needs direct support from the cited text. The agent should flag gaps.

The npm command runs over stdio and writes protocol messages to stdout. It supports legacy MCP clients and clients pinned to protocol revision `2026-07-28`. Live tools call Turath's public API; `find_books`, `find_authors`, `list_categories`, and `catalog_info` use the offline catalog.

Version `0.3.0` exposes the twelve tools below and requires `nusus ^0.8.0`. Older npm versions expose fewer tools. Check the actual tool list in your client.

## Check for updates

On first setup or if a documented tool is missing, run `npm view nusus-mcp version` and compare the result with the running server version if the client shows it. If a newer version is available, tell the user both versions and ask if they want to update. If you cannot verify the running version, say so rather than assuming it is out of date. Leave installed versions and pins unchanged unless the user approves. After updating, restart or reconnect the MCP client and check the tool list again. For CLI and SDK updates, see the [Nusus update guide](https://github.com/mwijanarko1/nusus#check-for-updates).

## Tools

| Tool | Purpose and arguments |
| --- | --- |
| `find_books` | Find books offline. Required `query` (may be empty with a filter); optional `authorId`, `categoryId`, `limit`. |
| `find_authors` | Find authors offline. Required `query`; optional `limit`. |
| `list_categories` | List subject categories offline. No arguments. |
| `catalog_info` | Offline catalog snapshot date and counts. No arguments. |
| `search` | One page of live search hits. Required `query`; optional `bookId`, `authorId`, `categoryId`, `page`, `sort` (`relevance` or `page`), `limit` for the first N hits on that page, and `maxCharsPerPassage`. |
| `retrieve` | Retrieve bounded, citable passages. Required `query`; optional `bookId`, `authorId`, `categoryId`, `maxPassages`, `maxCharsPerPassage`, `pagesBefore`, `pagesAfter`. |
| `get_page` | Get one internal Turath page. Required `bookId`, `pageId`. |
| `get_pages` | Get a contiguous internal page range (max 20). Required `bookId`, `from`, `to`; optional `maxCharsPerPassage` (per page). |
| `get_context` | Get an internal Turath page with adjacent context. Required `bookId`, `pageId`; optional `pagesBefore`, `pagesAfter`, `maxCharsPerPassage` (combined text, keeps the requested page). |
| `get_book` | Get book metadata and table of contents. Required `bookId`. |
| `find_toc` | Find table-of-contents headings by title substring. Required `query`, `bookId`; optional `limit`. |
| `get_author` | Get author metadata. Required `authorId`. |

`maxCharsPerPassage` (1-20000) is off unless passed for `search`, `get_pages`, and `get_context`. A cut passage reports `truncation: { offset, originalLength }` (UTF-16 units) and omits `snippet`; URLs and citations are unchanged. It limits the result size, not upstream requests.

All tools are read-only. Numeric limits match the CLI (for example `limit` ≤ 100, `maxPassages` ≤ 20).

Each live search filter accepts at most one ID. `bookId`, `authorId`, `categoryId`, and `pageId` accept positive safe integers and their decimal strings. `pageId` refers to Turath's internal page. Page and context tools return full text unless you pass `maxCharsPerPassage`.

## Errors and rate limits

Tool errors set `isError: true`; text content contains `{ code, message }`. Branch on `code`, not message text. An HTTP 200 upstream rate-limit envelope is a `RATE_LIMITED` tool error, never a successful empty search.

Automatic retries are disabled by default. The SDK scheduler shares a concurrency cap of six and known cooldowns across one client instance. It does not guarantee an upstream quota or coordinate separate processes. The current tool error payload does not include SDK `retryAfter`. On `RATE_LIMITED`, honor any stated cooldown; otherwise report the limit and stop live calls instead of immediately retrying, guessing a delay, or switching interfaces. Do not automatically retry a cancelled operation.

SDK options such as `maxRetries`, `concurrency`, and `minRequestInterval` configure the server programmatically; they are not tool arguments or supported stdio environment variables. `NUSUS_TURATH_BASE_URL` is the existing test override. `alternateUrls.shamela` is a reader link, not an automatic fallback.

## Development

`nusus-mcp` is installed independently from the root package. During a coordinated release, verify it against the packed local SDK before publishing anything. An unpublished SDK cannot resolve from npm; even after publication, the global seven-day release-age gate can reject the new version. Do not disable that gate for dependency verification. From the repository root:

```bash
# Actual pack/install/Node CLI + MCP smoke checks for both release artifacts
bun test tests/package.e2e.test.ts

# Installs the root SDK tarball without changing the registry dependency range
cd mcp
bun test tests/server.test.ts
bun run typecheck
```

The MCP E2E setup packs the root SDK, installs it locally without saving a file dependency, builds the server, and checks stdio and HTTP tools. For ordinary development after the SDK is available and old enough, run `bun install`, then the package's `build`, `test`, and `typecheck` scripts. See the [release guide](https://github.com/mwijanarko1/nusus/blob/main/docs/releases.md) for the registry publication order and lockfile checks. Do not publish a package manifest containing a development tarball path.

`NUSUS_TURATH_BASE_URL` overrides the Turath API base URL, primarily for fixture-backed tests.

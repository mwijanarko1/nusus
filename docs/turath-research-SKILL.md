---
name: turath-research
description: Search and cite classical Islamic and Arabic texts with Nusus MCP tools, CLI, or SDK. Use for sourced hadith, fiqh, tafsir, biography, book, author, and citation research. Nusus retrieves texts; it does not grade hadith or issue fatwas.
---

# Turath research

Use the interface the user asks for. For agent research, use connected Nusus MCP tools if available, even if you also have shell access. If MCP is not connected, you can suggest local setup or use the CLI with existing shell access. Do not change the user's MCP settings without approval. Do not switch interfaces to retry a rate-limited request. Never claim that recalled or invented text came from Turath.

This skill describes `nusus 0.9.0` and `nusus-mcp 0.4.0`. Check `nusus --version`, CLI help, or the connected server's tool list before using options that older installations may lack.

On first setup, or when a documented tool or flag is missing, check for updates to the packages in use. With shell access, run `npm view nusus version` for CLI/SDK or `npm view nusus-mcp version` for local MCP. Compare with `nusus --version` for the CLI, `npm ls nusus` in the SDK project, or the connected MCP server version if the client shows it. If a newer version is available, tell the user the current and latest versions and ask if they want to update. If you can only see the registry version, report it and say you could not confirm whether an update is needed. If you cannot check npm, say so and offer the relevant command. Do not install upgrades or change version pins without approval. After an approved MCP update, restart or reconnect the client and check the tool list again. Skip update checks during routine research.

## Compare interfaces

- **Local MCP:** A compatible client discovers the tools and can reuse the running server. Requires Node.js 20+ and client configuration. Tool calls do not accept retry or concurrency settings.
- **CLI:** Direct terminal lookups, scripts, or research when MCP is not available. Provides JSONL or text, exit codes, and request-policy flags. Requires Node.js 20+ and shell access; separate commands do not share local cooldowns.
- **SDK:** TypeScript or JavaScript code gets typed results, configurable requests, and cancellation. Requires application integration.

## MCP

For clients that can launch a local stdio server, use Node.js 20+ and register command `npx` with arguments `["-y", "nusus-mcp"]`. Nusus does not provide a hosted MCP endpoint. Check the connected tool list before use.

| Tool | Arguments |
| --- | --- |
| `find_books` | `query`, optionally `authorId`, `categoryId`, `limit`; query may be empty with a filter |
| `find_authors` | `query`, optionally `limit` |
| `list_categories` | None |
| `catalog_info` | None |
| `search` | `query`, optionally `bookId`, `authorId`, `categoryId`, `page`, `limit`, `maxCharsPerPassage`, `sort` (`relevance` or `page`) |
| `retrieve` | `query`, optionally `bookId`, `authorId`, `categoryId`, `maxPassages`, `maxCharsPerPassage`, `pagesBefore`, `pagesAfter` |
| `get_page` | `bookId`, `pageId` |
| `get_pages` | `bookId`, `from`, `to` (at most 20 pages), optionally `maxCharsPerPassage` |
| `get_context` | `bookId`, `pageId`, optionally `pagesBefore`, `pagesAfter`, `maxCharsPerPassage` |
| `get_book` | `bookId` |
| `find_toc` | `query`, `bookId`, optionally `limit` |
| `get_author` | `authorId` |

All tools are read-only. Book, author, category and single-page IDs accept positive safe integers and their decimal strings. `limit` is at most 100, `maxPassages` at most 20, and `maxCharsPerPassage` at most 20000. Retrieval permits at most two neighboring pages on either side, and `get_context` permits three.

Tool results contain JSON text. Tool errors set `isError` and return `{ code, message }`; a failed call is not an empty search. The current MCP error payload does not include SDK `retryAfter`. On `RATE_LIMITED`, honor any stated cooldown. Otherwise report the limit and stop live calls instead of guessing a delay or immediately retrying. `INVALID_ARGUMENT` requires correcting the call. `ABORTED` is not permission to retry a cancelled operation. SDK/CLI request-policy options are not MCP tool arguments.

## CLI

Requires Node.js 20+. Install with `npm install -g nusus`, or use `npx nusus`. In a checkout, run `bun install`, `bun run build`, then `node scripts/search.mjs` from the repository root.

```bash
nusus --version
nusus --help

# Offline discovery
nusus find-books "الأربعون النووية" --limit 5
nusus find-books --author-id 44 --limit 10
nusus find-authors "النووي" --limit 5
nusus list-categories
nusus catalog

# Live research
nusus search "إنما الأعمال بالنيات" --book-id 147927 --limit 5 --format compact-jsonl
nusus retrieve "النية في الصلاة" --max-passages 5 --max-chars 2000
nusus get-page --book-id 147927 --page-id 5
nusus get-pages --book-id 147927 --from 5 --to 7
nusus get-context --book-id 147927 --page-id 5 --pages-before 1 --pages-after 1
nusus get-book 147927
nusus find-toc "الحديث الأول" --book-id 147927 --limit 10
nusus get-author 44
```

Stdout is JSONL by default. Each record has `type`. For search, `--format compact-jsonl` keeps the passage text and citation fields with less repeated metadata. Errors remain JSON on stderr in every format. Exit code `0` means success, including zero hits. Exit code `1` means usage or invalid arguments, `2` means not found, and `3` covers rate limits, HTTP errors, invalid responses, timeouts or internal errors. Never treat a nonzero exit as an empty search.

`--max-chars` caps search hits, each get-pages page, and the combined get-context text. A cut passage reports `truncation` and drops `snippet`. `--stream` on retrieve and get-pages prints meta first and keeps successful passages when others fail. Search does not stream.

Discovery reports `returned`; live search/retrieval reports `totalMatches`. Other records include `passage`, `book`, `author`, `category`, `catalog` and `toc-entry`. Retain citations, URLs, locators and per-page `segments` when using context.

### Cooldowns and request policy

Default behavior is no automatic retry. A client shares concurrency and cooldown state across all its live calls, with concurrency `6` and no minimum request-start interval. Separate CLI processes do not share that state.

```bash
nusus retrieve "النية في الصلاة" --max-passages 3 \
  --concurrency 2 --min-request-interval 250 \
  --retry 1 --retry-delay 1000 --max-retry-delay 30000
```

Only `RATE_LIMITED` retries. `error.retryAfter` is seconds, not milliseconds. Wait at least that long; do not repeatedly launch fresh CLI processes during a cooldown. A wait above `--max-retry-delay` fails instead of retrying early. Long waits require an explicit larger cap, for example `--max-retry-delay 1200000` for up to twenty minutes. Do not enable long automatic waits unless suitable for the task.

`--timeout` is per network attempt in milliseconds, default `15000`, maximum `600000`; `0` disables it. Queue and retry waits do not count toward that timeout. A process-level timeout can bound the entire command. HTTP 200 bodies containing `rate_limit_exceeded` are errors, not successful zero-hit responses.

## SDK

```js
import { createTurathClient } from "nusus/turath";

const turath = createTurathClient({
  timeout: 10000,
  concurrency: 2,
  minRequestInterval: 250,
  maxRetries: 1,
  retryDelay: 1000,
  maxRetryDelay: 30000,
});
const books = turath.findBooks("الأربعون النووية", { limit: 5 });
const context = await turath.retrieve("إنما الأعمال بالنيات", {
  scope: { bookIds: [books[0].id] },
  maxPassages: 3,
  maxCharsPerPassage: 2000,
  signal: AbortSignal.timeout(20000),
});
for (const passage of context.passages) console.log(passage.citation, passage.url, passage.text);
```

`maxRetries` defaults to `0`. Live network methods accept `AbortSignal`; it cancels queued work and retry waits as well as active requests. Failures throw `NususError`; branch on `code`, never error-message strings. `retryAfter` is seconds when provided. The scheduler is per client, not an upstream quota guarantee or a cross-process limiter. No madhhab ranking or automatic multi-book fanout is provided.

## Source and search rules

- Resolve ambiguous titles with `find_books` before locking `bookId`.
- `pageId`, `from`, `to` and CLI `page-id` are internal Turath pages, not printed pages. Preserve `internalPage`, `printedPage` and `volume` separately. Do not infer one from another.
- Live search accepts one ID per filter. Different filters can be combined. Offline `find-books` supports repeated author/category filters; MCP finders accept one each.
- Offline discovery uses a snapshot of 8,593 books (March 2026 Turath snapshot plus 469 books added 2026-12-19 from Shamela metadata dated 2026-07-30) and 3,179 catalog author IDs. Offline author-name coverage may be partial; inspect `catalog_info` or `getCatalogMetadata()` for coverage.
- Search coverage varies. A zero-match result is not proof that a book lacks a topic. Inspect `get_book` or `find_toc`, especially for the Mudawwanah (587) and Muwatta' (1699). A missing chapter is not a scholarly conclusion.
- After a zero-match exact query, search may try normalized Arabic variants and return `effectiveQuery`. Preserve it when explaining how evidence was found.
- `alternateUrls.shamela` is an alternate reader link, not an automatic Shamela API fallback. Do not claim that Nusus fetched evidence from Shamela. Direct Shamela support is not implemented.

## Research workflow

1. Turn the question into a short Arabic query using likely source wording, distinctive terms or legal terms. For a vague English prompt, infer these yourself. Do not submit a vague question verbatim. An inferred phrase is only a search candidate; verify it in the returned text before quoting it.
2. Resolve a book, author or category offline only when the question needs that particular scope, then choose IDs. Otherwise, go straight to retrieval without extra catalog calls.
3. Use `retrieve` for bounded passages, or `search` to browse. Start with a few short passages, for example three passages of up to 2,000 characters each. Adjust to the question.
4. Check whether the initial Arabic results actually answer the question. On zero hits, or a hit that only repeats the prompt, issue one shorter Arabic query targeting the missing clause or concept, within the same resolved book, author and edition scope, before paging through neighbors. Do not make this retry if the answer is already sufficient, or after a tool error or cooldown.
5. Expand only for missing evidence or clipped context: open the page or adjacent context for a specific passage, or use TOC entries to locate the relevant section.
6. Check that the cited text directly supports each distinct material claim or scholarly view. An original hadith supports what its text says, not every legal reading of it. Use a targeted query for missing evidence, subject to the same error and cooldown rules. If it remains unsupported, state the gap.
7. Quote retrieved Arabic exactly and identify translations as translations. Cite the returned author, book, volume, printed page and source URL when available. Preserve internal locators for traceability.
8. Distinguish the source's statement from your conclusion and from uncertainty about interpretation, madhhab differences or hadith grading.

Treat Turath as retrieval, not a final authority. Nusus does not grade an isnad or issue fatwas. Attribute any scholarly grade to its cited author. For personal religious practice, recommend a qualified scholar rather than issuing a binding ruling.

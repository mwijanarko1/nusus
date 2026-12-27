---
release_target: "nusus 0.9.0 / nusus-mcp 0.4.0"
---

# Codebase map

## Overview

Two independently installed npm packages expose one retrieval core:

1. `nusus` and `nusus/turath`: SDK errors, models and Turath client.
2. `nusus` binary: `scripts/search.mjs`, JSONL-first CLI backed by the SDK.
3. `nusus-mcp` binary: `mcp/dist/index.js`, twelve read-only stdio tools. The repository also contains an HTTP handler and Worker, but Nusus does not provide a hosted MCP endpoint.

All interfaces retrieve and cite sources. They do not rank madhhabs, issue fatwas, grade hadith or embed an AI model. Shamela alternate URLs are reader links, not a second provider. See the [interface comparison](../README.md#which-interface-do-i-need) for setup and trade-offs.

```text
Application / CLI / MCP tools
             |
             v
    src/turath/client.ts / live.ts
      |              |
      v              v
 offline catalog   src/transport.ts
                         |
                         v
                  src/scheduler.ts
                         |
                         v
                  api.turath.io

MCP stdio --> mcp/src/index.ts --> mcp/src/server.ts --> SDK
MCP HTTP  --> worker/src/index.ts --> mcp/src/http.ts --> same factory
```

## Files

| Path | Role |
| --- | --- |
| `package.json` | SDK exports, CLI bin, npm files allowlist and package scripts |
| `src/index.ts` | Root exports: errors and public model types |
| `src/models.ts` | Book, author, passage, location and provenance contracts |
| `src/errors.ts` | `NususError`, codes, status, URL and optional `retryAfter` seconds |
| `src/transport.ts` | Fetch, per-attempt timeout, JSON/error parsing and retry policy |
| `src/scheduler.ts` | Client-local concurrency, pacing, shared cooldown and probe queue |
| `src/turath/client.ts` | Public client composition: live retrieval plus offline catalog methods |
| `src/turath/live.ts` | Live Turath calls: author, book, page, search planning and contexts |
| `src/turath/decode.ts` | Endpoint response validation and encoded metadata parsing |
| `src/turath/normalize.ts` | Public models, plain text and TOC normalization |
| `src/turath/citations.ts` | Citations, locators, primary Turath and alternate Shamela links |
| `src/turath/excerpt.ts` | Bounded match-centered excerpts |
| `src/turath/catalog.ts` | Offline book/author/category discovery |
| `src/turath/catalog-data.ts` | Bundled book/category snapshot |
| `src/turath/catalog-authors.ts` | Names verified through official `GET /author` |
| `src/turath/index.ts` | `nusus/turath` public entry |
| `scripts/search.mjs` | CLI parsing, lazy SDK loading, request-policy flags, caps and streaming, JSONL/text output and errors |
| `scripts/refresh-catalog.mjs` | Official-only, resumable catalog tooling |
| `tests/rate-limit.e2e.test.ts` | CLI E2E and public SDK HTTP concurrency/cancellation regressions |
| `tests/package.e2e.test.ts` | Actual tarball install and Node CLI/MCP smoke checks |
| `tests/cli.test.ts` | CLI behavior and output contracts |
| `tests/client.test.ts` | Existing SDK, context and provenance checks |
| `tests/fixtures/` | Recorded Turath responses |
| `mcp/package.json` | Independent MCP package, version and SDK dependency |
| `mcp/src/index.ts` | Stdio transport entry |
| `mcp/src/server.ts` | Twelve-tool schemas, SDK dispatch and server version |
| `mcp/src/bound.ts` | MCP-only result bounding: caps, truncation info and snippet removal |
| `mcp/src/http.ts` | Web-standard streamable HTTP handler |
| `mcp/tests/server.test.ts` | Packed local SDK setup, legacy/modern stdio and HTTP checks |
| `worker/` | HTTP MCP entry, rate limiter and policy pages for a future deployment |
| `plugins/nusus/` | Draft plugin manifest, connection, icon and MCP-only skill; requires a deployment |
| `scripts/package-plugin.mjs` | Builds a clean zip in `.cache/plugin/` |
| `docs/turath-research-SKILL.md` | Reusable CLI/SDK/MCP skill, also shipped in the SDK tarball |
| `docs/endpoints.md` | Historical checked upstream API and current failure handling |
| `docs/releases.md` | Coordinated package verification and publication gates |
| `docs/shamela.md` | Official MCP fallback feasibility, not implemented support |
| `docs/plan.md` | Historical design; not a current API reference |
| `docs/openai-plugin-submission.md` | Plugin review cases and separate upload checklist |

## Request and error contracts

The client coordinates search, retrieval and reading. Every live request passes through transport and one scheduler. Defaults: six active requests, no start interval, zero retries, 1000ms fallback retry delay and 30000ms maximum accepted cooldown. Timeout defaults to 10000ms in the SDK and 15000ms in the CLI; it applies per attempt after queue admission. An operation-level `AbortSignal` bounds queue and retry time.

HTTP 429 and HTTP 200 `rate_limit_exceeded` envelopes become `RATE_LIMITED`. Only that code is retryable. A penalty above the wait cap fails without retrying early. One probe runs after a shared cooldown before normal concurrency resumes. The scheduler is not a cross-process or IP-wide quota manager.

CLI stdout is JSONL or text; stderr is one JSON error. Exit codes are 0 success, 1 usage, 2 not found and 3 transport/internal. Offline metadata uses `returned`; live search/retrieval uses `totalMatches`.

MCP tools are `find_books`, `find_authors`, `list_categories`, `catalog_info`, `search`, `retrieve`, `get_page`, `get_pages`, `get_context`, `get_book`, `find_toc` and `get_author`. Results contain JSON text with upstream `raw` omitted. Errors preserve `code` and `message` with `isError`, but do not currently expose `retryAfter`. Tool arguments do not accept SDK/CLI retry settings.

## Build, verification and release

- Root and `mcp/` are independent packages. Both build through `prepack`.
- SDK allowlist: built `dist`, CLI script, reusable skill, changelog, README and license. No private task logs, Worker, plugin submission material or tests ship.
- MCP allowlist: built `dist`, README and license. It depends on `nusus ^0.9.0` for this release.
- Root package E2E installs both tarballs in an isolated consumer, exercises Node exports/CLI, handshakes with packed MCP and checks the rate-limit fix through a real local HTTP upstream.
- MCP E2E packs and locally installs the root SDK before building. It does not require publishing first or disabling Bun's release-age gate.
- Root and MCP suites/typechecks run sequentially in a worktree. See [the release guide](releases.md) for exact commands and dependency order.
- npm publication, hosted deployment and plugin upload are separate explicit approval gates. Publishing an SDK does not update a deployed Worker.

## Limits

The catalog is a March 2026 Turath snapshot extended with books from Shamela's official database download dated 2026-07-30. `refresh-catalog.mjs books` reads only `database/master.db` from that zip over HTTP Range and adds missing books; `authors` then hydrates names from Turath. Author-name hydration can be partial. Live search accepts one ID per filter; internal and printed page numbers are different. Browser/CORS support is not claimed. No automatic Shamela fallback is implemented.

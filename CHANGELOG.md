# Changelog

Notable changes to this repository are recorded here. The `nusus` SDK/CLI and
`nusus-mcp` server are independently versioned; each entry names the affected
package.

Entries summarize Git commits and release artifacts. Dated npm releases use the
[nusus](https://registry.npmjs.org/nusus) and
[nusus-mcp](https://registry.npmjs.org/nusus-mcp) registry publication dates (UTC).
Entries without a verified npm release are marked as repository history.

## Unreleased

### Nusus plugin 0.2.0

- Prepare `mcp.json` and the `turath-research` skill for a future MCP
  deployment. The plugin draft is not available to connect.
- Add privacy, terms, and website URLs and a PNG icon for directory submission.
- Add `bun run plugin:package` to build the upload zip with files at its root.

## nusus 0.9.0 - 2026-12-27

- Match offline find-books and find-authors for a ta marbuta typed as ha
  and a single waw typed for the waw after hamza on waw, only when stricter
  matches are absent. Filters and limits still apply.
- Add `search --limit N` and `--format compact-jsonl`, which keeps passage
  text and citations with less repeated metadata.
- Add `--max-chars N` to search, get-pages, and get-context. Cut passages
  carry `truncation` details and drop `snippet`. The cap limits output, not
  upstream requests.
- Add opt-in `--stream` to retrieve and get-pages. Meta prints first,
  passages follow in completion order, and successful passages are kept
  when others fail.
- Load the SDK lazily so help, version, and live-only commands do not load
  the offline catalog. get-book and find-toc still load it for names. Boot
  failures use the JSON error contract with exit 3.
- Fill get-book author and category names from the bundled catalog.

## nusus-mcp 0.4.0 - 2026-12-27

- Require nusus ^0.9.0.
- Add `limit` to search and `maxCharsPerPassage` to search, get_pages, and
  get_context, with truncation reporting matching the CLI.
- Accept positive safe integers and their decimal strings as IDs. Reject
  unknown tool arguments with INVALID_ARGUMENT before calling Turath.

## nusus 0.8.2 - 2026-12-19

- Extend the bundled discovery snapshot from 8,124 to 8,593 books with 469
  books from the metadata in Shamela's official public database download
  dated 2026-07-30. Existing Turath rows keep their values, and
  `bun scripts/refresh-catalog.mjs books` now performs this import with
  HTTP Range reads of `database/master.db` only.
- Hydrate author names for the new catalog author IDs from official
  `GET /author` (3,176 of 3,179 named).

## nusus-mcp 0.3.2 - 2026-12-19

- Ship alongside nusus 0.8.2 so fresh installs resolve the updated bundled
  catalog. No tool or API changes.

## nusus 0.8.1 - 2026-12-05

- Document the trade-offs between local MCP, CLI, and SDK use, and include the
  research skill and changelog in the package.
- Tell agents to check npm during setup or troubleshooting, show both versions
  when an update is available, and ask before updating.
- Tell agents to start with short Arabic passages, expand when more evidence
  is needed, and check citations for each material claim or scholarly view.

## nusus-mcp 0.3.1 - 2026-12-05

- Document local stdio setup and update checks. Nusus does not provide a
  hosted MCP endpoint.
- Require the MCP server SDK at `^2.3.1` and keep the client SDK test-only.

## nusus 0.8.0 - 2026-11-01

- Add client-local concurrency limits, request-start pacing, shared cooldowns,
  and opt-in bounded retries for `RATE_LIMITED`. Default behavior remains no retry.
- Respect `Retry-After` seconds and HTTP dates without retrying early. Cancel
  queued requests and waits when the caller aborts.
- Add CLI flags `--retry`, `--retry-delay`, `--max-retry-delay`, `--concurrency`,
  and `--min-request-interval`, plus readable cooldown hints in JSON diagnostics.
- Reject successful HTTP responses containing upstream errors instead of
  returning false zero-match results. Fix failed-batch cancellation and classify
  timeouts during JSON-body reading as `ABORTED`.
- Include the reusable research skill and changelog in the npm package. Update
  SDK, CLI, MCP and plugin documentation for the release.

## nusus-mcp 0.3.0 - 2026-11-01

- Add `search`, `get_page`, `get_pages`, `list_categories`, `catalog_info`,
  `find_toc`, and `get_author` tools so the MCP server matches the CLI.
- Bound tool arguments to the CLI's limits and mark every tool read-only.
- Include a streamable HTTP handler. The npm command runs over local stdio;
  npm publication does not deploy the Worker.
- Require `nusus ^0.8.0` so MCP tools use the corrected rate-limit handling and
  shared request scheduler. Both registry artifacts match the tested tarballs.

## Repository history: October 2026

- Update the MCP TypeScript SDK dependencies to address audit findings in Git
  (`69a0130`). This dependency bump is not in the published `nusus-mcp 0.3.0`
  manifest.
- Add a local, CLI-backed Nusus plugin draft with a manifest, icon, research
  skill, and local marketplace entry (`7f8a6e9`, plugin `0.1.0`).

## nusus 0.7.2 - 2026-09-05

### Added

- Add package and authentication checks for release preparation (`c8641fb`).

### Fixed

- Deduplicate page-fetch promises within each retrieval so overlapping contexts
  fetch each unique book page once while preserving passage content, segments,
  and citations (`20cddbc`).

## nusus-mcp 0.2.2 - 2026-09-05

### Changed

- Depend on `nusus ^0.7.2` so MCP retrievals inherit page-fetch deduplication
  (`c8641fb`).

## nusus 0.7.1 - 2026-08-29

### Changed

- Add strict Oxlint checks for unsafe TypeScript patterns.

### Fixed

- Harden decoding and normalization of Turath responses against malformed JSON,
  invalid optional fields, and prototype-based input attacks.

## nusus-mcp 0.2.1 - 2026-08-29

### Changed

- Depend on `nusus ^0.7.1` and tighten MCP argument and response typing.

## nusus 0.7.0 - 2026-08-08

### Added

- Add `alternateUrls.shamela` to passages and multi-page segments when a Turath
  internal page ID is available, while retaining the Turath URL as primary.
- Export `getShamelaUrl` and include alternate links in CLI JSONL and text
  output.

## nusus-mcp 0.2.0 - 2026-08-08

### Added

- Support both legacy MCP clients and clients pinned to protocol revision
  `2026-07-28` (`ab78fcf`).
- Pass Shamela alternate links through passage-producing tool results.

### Changed

- Move to the MCP 2.0 server package and depend on `nusus ^0.7.0`.
- Keep the advertised server version in sync with the package manifest.

### Fixed

- Preserve a failing process exit status when the stdio server reports an error
  (`1c3f68e`).

## nusus 0.6.2 - 2026-08-08

### Fixed

- Ship the CLI entry script with executable permissions (`986be00`).

## Repository history: nusus-mcp 0.1.2

### Changed

- Update the runtime dependency to `nusus ^0.6.2` (`bd867d3`, 2026-08-08).
  This version appears in Git but is not listed in the npm registry.

## nusus 0.6.1 - 2026-08-02

### Added

- Add normalized Arabic search fallbacks and report the effective query used.
- Add per-page segments, offsets, citations, locators, and URLs to multi-page
  context.

### Fixed

- Keep `retrieve()` output bounded around the matching text, omit upstream
  `raw` payloads from agent-facing output, and preserve search-hit provenance
  and metadata.
- Reuse fallback queries during pagination, avoid changing ta marbuta during
  fallback normalization, and strip presentation tags without deleting
  literal Arabic angle-bracket text (`feed718`, `dff446b`).

## nusus-mcp 0.1.1 - 2026-08-02

### Fixed

- Omit upstream `raw` payloads from MCP responses and depend on `nusus ^0.6.1`
  (`feed718`, `dff446b`).

## nusus 0.6.0 - 2026-07-31

### Changed

- Document and package the SDK, CLI, and MCP server as separate interfaces.
- Add OS-specific Node installation guidance and paste-ready agent setup
  instructions (`ba8e25f`, `df10ebf`).
- Separate the MCP package from the root workspace so root CI does not try to
  resolve an unpublished SDK dependency; document independent MCP installation
  and testing (`5378b9f`, `c6c6e93`).

## nusus-mcp 0.1.0 - 2026-07-31

### Added

- Introduce the local stdio MCP server with `find_books`, `find_authors`,
  `retrieve`, `get_context`, and `get_book` tools, backed by `nusus ^0.6.0`
  (`5378b9f`).

## nusus 0.5.0 - 2026-07-27

The npm registry records `4ab48cc` as the source commit for this version.

### Added

- Add bounded `get-pages` and substring `find-toc` CLI commands for
  table-of-contents navigation (`e371662`).

### Changed

- Fetch multi-page context in parallel and avoid a redundant center
  page request (`4ab48cc`).

## nusus 0.4.1 - 2026-07-21

### Added

- Add agent-oriented CLI documentation, endpoint and codebase references, and a
  reusable Turath research skill (`4072556`, `8ebc080`).

## nusus 0.4.0 - 2026-07-21

### Added

- Replace the original search script with a composable subcommand CLI covering
  offline catalog discovery, live search/retrieval, page/context retrieval,
  and book/author metadata (`294e71e`).
- Add JSONL and text output, structured stderr errors, documented exit codes,
  strict argument validation, and normalized book TOC/volume data.

## nusus 0.3.0 - 2026-07-21

### Added

- Expand the bundled catalog with author discovery and catalog metadata.
- Add citation locators, retrieval provenance, optional adjacent-page context,
  and match-centered bounded excerpts (`8c1b9bc`).
- Add offline CI and a scheduled live Turath contract check.

## nusus 0.2.1 - 2026-07-15

### Changed

- Improve npm description and keywords for Turath, Shamela, Arabic books, and
  the TypeScript SDK (`ebd64b5`).

## nusus 0.2.0 - 2026-07-15

### Added

- Add offline book and category discovery from a bundled Turath catalog
  snapshot (`bd65b19`).

This is the only version tagged in git (`v0.2.0`, at `35c1a5d`).

## nusus 0.1.0 - 2026-07-15

### Added

- Initial TypeScript SDK for Turath author, book, page, search, context,
  citation, transport, and error handling APIs (`e4387c4`).
- Initial CLI script, npm package exports and executable metadata, fixture-based
  tests, and optional live tests (`7ae6fc8`, `d83f5bd`).

---
name: turath-research
description: Search and cite classical Islamic and Arabic texts through a connected Nusus MCP deployment. Use for sourced hadith, fiqh, tafsir, biography, book, author, and citation research. The tools retrieve texts but do not grade hadith or issue fatwas.
---

# Turath research

This plugin draft requires a deployed MCP endpoint. Nusus does not currently provide one. Local MCP, the CLI, and the SDK are separate options described in the [interface comparison](https://github.com/mwijanarko1/nusus#which-interface-do-i-need); the plugin does not expose them. If the connection or a tool is missing, state that plainly. Never present memory as a retrieved source, and never invent passages, page numbers or links.

This skill describes the twelve-tool interface in `nusus-mcp 0.4.0`. Inspect the connected tool list before passing newer options. SDK/CLI retry options are not MCP tool arguments.

## Tools

Offline catalog, with no live request:

- `find_books`: resolve an Arabic title to a book ID, optionally filtered by `authorId` or `categoryId`. Use empty `query` with a filter to list matching books.
- `find_authors`: resolve an Arabic name to an author ID.
- `list_categories`: subjects, IDs and book counts.
- `catalog_info`: snapshot date and coverage.

Live Turath:

- `retrieve`: bounded passages with citations. Use `query` and optional `bookId`, `authorId`, `categoryId`, `maxPassages`, `maxCharsPerPassage`, `pagesBefore`, `pagesAfter`.
- `search`: browse a result page with `query`, optional single-ID filters, `page`, `limit`, `maxCharsPerPassage`, and `sort` (`relevance` or `page`).
- `get_page`: `bookId`, `pageId`.
- `get_pages`: `bookId`, `from`, `to`, at most 20 pages, optional `maxCharsPerPassage`.
- `get_context`: `bookId`, `pageId`, optional `pagesBefore`, `pagesAfter`, `maxCharsPerPassage`.
- `get_book`: metadata and TOC for `bookId`.
- `find_toc`: heading substring `query` within `bookId`, optionally `limit`.
- `get_author`: metadata for `authorId`.

All tools are read-only. Book, author, category and single-page IDs accept positive safe integers and their decimal strings. `limit` is at most 100, `maxPassages` at most 20, and `maxCharsPerPassage` at most 20000. Retrieval permits at most two context pages on either side, and `get_context` permits three.

## Errors and cooldowns

Tool errors set `isError` and return JSON text with `{ code, message }`. An HTTP deployment can reject a request with HTTP `429` before a tool runs. A failed call is not an empty search.

- `INVALID_ARGUMENT`: correct the call before trying again.
- `NOT_FOUND`: the requested resource was not found. Do not invent it.
- `RATE_LIMITED` or HTTP `429`: honor any stated cooldown, including a `Retry-After` header if shown. The current MCP error payload does not expose SDK `retryAfter`. If no delay is stated, report the limit and stop live calls instead of guessing a delay or immediately retrying. Offline catalog tools do not call Turath, but a deployment can still rate-limit them.
- `HTTP_ERROR` or `INVALID_RESPONSE`: report the upstream failure, not absence of a source.
- `ABORTED`: do not automatically restart a cancelled operation.

The SDK defaults to no automatic retry. Scheduling is per client, not a global quota guarantee; creating fresh calls does not bypass an upstream penalty. HTTP 200 error envelopes are errors, not evidence of zero hits.

## Source rules

- Resolve ambiguous titles before choosing `bookId`.
- `pageId`, `from` and `to` are internal Turath pages, not printed pages. Preserve both locations and volume; never derive one from the other.
- Live search accepts one ID per filter; different filter types may be combined. Avoid parallel fanout during a cooldown.
- The offline catalog is a snapshot of 8,593 books (March 2026 Turath snapshot plus 469 books added 2026-12-19 from Shamela metadata dated 2026-07-30) and 3,179 author IDs. Author-name coverage can be partial; use `catalog_info` rather than implying completeness.
- Search indexing varies. Before saying a topic is absent, inspect headings with `get_book` or `find_toc`, especially for the Mudawwanah (587) and Muwatta' (1699).
- `alternateUrls.shamela` is a reader link, not evidence fetched from Shamela. Nusus has no automatic Shamela API fallback.

## Research workflow

1. Turn the question into a short Arabic query using likely source wording, distinctive terms or legal terms. For a vague English prompt, infer these yourself. Do not submit a vague question verbatim. An inferred phrase is only a search candidate; verify it in the returned text before quoting it.
2. Resolve a book, author or category offline only when the question needs that particular scope, then choose IDs. Otherwise, go straight to retrieval without extra catalog calls.
3. Use `retrieve` for bounded passages, or `search` to browse. Start with a few short passages, for example three passages of up to 2,000 characters each. Adjust to the question.
4. Check whether the initial Arabic results actually answer the question. On zero hits, or a hit that only repeats the prompt, issue one shorter Arabic query targeting the missing clause or concept, within the same resolved book, author and edition scope, before paging through neighbors. Do not make this retry if the answer is already sufficient, or after a tool error or cooldown.
5. Expand only for missing evidence or clipped context: open the page or adjacent context for a specific passage, or use TOC entries to locate the relevant section.
6. Check that the cited text directly supports each distinct material claim or scholarly view. An original hadith supports what its text says, not every legal reading of it. Use a targeted query for missing evidence, subject to the same error and cooldown rules. If it remains unsupported, state the gap.
7. Quote retrieved Arabic exactly and identify translations as translations. Cite the returned author, book, volume, printed page and source URL when available. Preserve internal locators for traceability.
8. Distinguish the source's statement from your conclusion and from uncertainty about interpretation, madhhab differences or hadith grading.

Nusus retrieves texts; it is not a final scholarly authority. An isnad is text to inspect, not a grade. Attribute any scholarly grade to the cited author. Do not issue fatwas; recommend a qualified scholar for personal practice, especially on disputed or high-stakes questions.

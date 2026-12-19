# Checked Turath endpoints

Checked 2026-07-15 against `api.turath.io`, using API version `3`.

These endpoints back the SDK, live CLI commands, and MCP tools `search`, `retrieve`, `get_page`, `get_pages`, `get_context`, `get_book`, `find_toc`, and `get_author`. Offline CLI discovery (`find-books`, `find-authors`, `list-categories`, `catalog`) and MCP discovery (`find_books`, `find_authors`, `list_categories`, `catalog_info`) use the bundled snapshot, not a live catalog API. The endpoint check date above is historical; release regression checks do not imply a new live API audit.

| Endpoint | Purpose | Parameters | Pagination | Fixture | Failure behavior |
| --- | --- | --- | --- | --- | --- |
| `GET /author` | Author metadata | `id`, `ver=3` | None | `author-44.json` | Unknown ID: `200 {}` |
| `GET /book` | Book metadata/indexes | `id`, `include=indexes`, `ver=3` | None | `book-147927.json` | Unknown ID: HTTP 404 |
| `GET /page` | One internal page | `book_id`, `pg`, `ver=3` | None | `page-147927-5.json` | Unknown book/page: `200 {}` |
| `GET /search` | Full-text search | `q`, `page`, `author`, `book`, `cat_id`, `sort=page_id`, `ver=3` | `page`, 1-based; fixed server page size | `search-book-147927.json` | Empty matches: `200` with empty `data` |
| `GET files.turath.io/books/{id}.json` | Historical full-book dump | Path ID | None | None | HTTP 404 for all checked known IDs |

Representative live URLs:

- <https://api.turath.io/author?id=44&ver=3>
- <https://api.turath.io/book?id=147927&include=indexes&ver=3>
- <https://api.turath.io/page?book_id=147927&pg=5&ver=3>
- <https://api.turath.io/search?q=%D8%A7%D9%84%D8%A5%D8%B3%D9%84%D8%A7%D9%85&book=147927&ver=3>

## Confirmed response details

- `/author` returns a structured object (`id`, `name`, `biography`, `death`), not the `{ info }` shape used by older clients.
- `/page` and each `/search` item encode `meta` as a JSON string.
- Search exposes a total `count`; observed pages contain about 20 items.
- Direct reader URLs use `https://app.turath.io/book/{bookId}?page={internalPage}`.
- No authentication was required for checked endpoints.

## Unsupported or unknown

- `/category`, `/categories`, `/books`, and `/authors` returned 404. Book/category discovery uses a bundled official snapshot; offline author names are a partial map hydrated via `GET /author` only. Turath has no listing endpoint, so `scripts/refresh-catalog.mjs books` adds new books from Shamela's official database download instead (see [shamela.md](shamela.md)).
- Multiple IDs per search filter are not supported by the checked upstream contract. Nusus rejects them rather than silently issuing or merging extra requests.
- Search `precision` semantics, rate limits, terms for bulk access, and maximum page are undocumented.
- The checked responses did not include `Access-Control-Allow-Origin`; direct browser support is therefore not claimed.
- The official full-book file host returned 404 for IDs `1`, `158`, `17616`, and `147927`; Nusus does not use an unofficial mirror.

## Rate-limit handling in nusus 0.8.0

HTTP 429 becomes `RATE_LIMITED`. The `Retry-After` header can be a delay in seconds or an HTTP date; `NususError.retryAfter` is numeric seconds in either case. Successful HTTP bodies with a nonempty `error` field are not valid search results: `rate_limit_exceeded` becomes `RATE_LIMITED`; other upstream errors become `INVALID_RESPONSE`.

One in-memory scheduler per client limits active requests (default six), optionally spaces starts, and shares known cooldowns across all request paths. Retries are opt-in, bounded, and only for `RATE_LIMITED`. It never truncates a server cooldown to retry early. A penalty above `maxRetryDelay` fails instead of waiting. Timeout is per attempt; `AbortSignal` can bound the entire operation, including waits.

These error cases were verified with local HTTP integration and packaged CLI regressions. The HTTP 200 rate-limit envelope is a defensive behavior demonstrated locally, not a newly verified Turath production response. No live ban was deliberately triggered, and no numeric upstream quota or remaining-budget endpoint is claimed. CLI and SDK options are documented in the [README](../README.md).

Shamela's official keyless MCP is a separate service, not a Turath endpoint. See [the investigation](shamela.md); Nusus does not implement an automatic fallback.

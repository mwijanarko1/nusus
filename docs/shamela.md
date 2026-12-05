# Shamela access and fallback status

Nusus 0.8.0 does not implement a Shamela provider or automatic fallback. `alternateUrls.shamela` is an alternate reader link, not proof that Nusus fetched the passage from Shamela.

## Verified access

Shamela's [official connection guide](https://shamela.ws/mcp-guide/) advertises the read-only MCP endpoint `https://mcp.shamela.ws`, free without an API key. A read-only check successfully initialized the server, listed its tools, searched an Arabic phrase, and opened book 147927, internal page 5.

The listed tools were `shamela_find`, `shamela_find_scoped`, `shamela_open` and `shamela_open_many`. The sample page matched the expected book, location and core hadith in Nusus's recorded Turath fixture. Exact text equality was not established: honorific representation and body/footnote fields differ. One sample does not prove universal book/page identity.

The [official terms](https://shamela.ws/page/terms) permit lawful reading, research and citation but prohibit bypassing limits or reconstructing the full search index to evade them. They do not guarantee availability. No numeric quota was established by this check; request pacing and cooldown handling remain necessary.

The separate [third-party v4 SDK](https://github.com/ragaeeb/shamela) documents API-key-based metadata and book database downloads. That is not the same interface as the official keyless MCP search service.

## What a fallback needs

- An explicit Shamela provider, actual source URLs and citation provenance. Do not label its results as `provider: "turath"`.
- Cursor and ranking-layer handling rather than assuming numbered pages and an equivalent numeric `totalMatches`.
- Verified book, edition, author and category mappings. Existing alternate links and one matching page are not a complete mapping contract.
- Body, footnote, partial-result and continuation handling, plus independent timeout/cooldown policy.
- Separate support decisions for metadata/catalog/TOC operations not represented by the four discovered tools.

Recommendation: an explicit, opt-in retrieval/page adapter after a terminal Turath availability or rate-limit failure. Do not retry cancellation automatically or evade either service's limits. Implementation and any public API change require a separate decision.

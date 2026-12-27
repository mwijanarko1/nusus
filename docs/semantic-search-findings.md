# What Qaf and Nusus show about semantic search

Qaf finds useful passages from loose Arabic wording more often than Nusus. That advantage did not carry over to the three vague English questions that agents answered with both MCPs. In those runs, Grok recognized the likely source or legal term and wrote a precise Arabic query for Nusus on its own.

The agent trials show what native MCP tools can do, not which interface every user should choose. See the [interface comparison](../README.md#which-interface-do-i-need) for setup and trade-offs. Keep exact search unchanged. Before building a vector index, test questions whose source or wording the agent is unlikely to know.

## A vague question is not a vague query

The retrieval tests measure what each tool returns for fixed input. The agent tests measure whether a user gets a supported answer and how long it takes. Don't combine those scores. An English lookup sent directly to an Arabic keyword index is not a test of an agent that can translate and reformulate.

[Qaf MCP `search`](https://docs.qaf.ai/mcp/tools#search) combines keyword and semantic retrieval, then reranks the passages. Its docs say English queries use semantic matching only. Nusus [calls Turath search](../src/turath/client.ts) and uses `retrieve` to fetch and trim source pages. Both can return original Arabic and an edition-specific citation. A difference can come from ranking, passage boundaries, corpus coverage, or the agent's query. These tests do not isolate the effect of embeddings.

## Fixed queries show where Qaf helps

The first benchmark sent 12 query strings to each tool. It counted a hit only when a passage in the first five answered the question or contained the requested quotation.

| Query group | Qaf hits | Nusus hits |
| --- | ---: | ---: |
| Exact Arabic quotations | 3 of 3 | 3 of 3 |
| Arabic paraphrases | 3 of 3 | 3 of 3 |
| English questions sent as written | 3 of 3 | 0 of 3 |
| Arabic keyword versions of those English questions | 3 of 3 | 3 of 3 |

Raw English accounted for all three Nusus misses. If you compare the nine user questions and give Nusus Arabic keywords for the English ones, both tools found direct evidence for all nine. Qaf still ranked some evidence higher. On `فضل طلب العلم في كتب الحديث`, Qaf returned [a hadith on seeking knowledge](https://qaf.ai/passages/3d1345e8-2df8-577f-b1e4-020799ffd859) first. Nusus found [a relevant hadith](https://app.turath.io/book/1581?page=19) fifth. Both systems sometimes repeated the same text across pages or editions. A secondary quotation can support an answer without being the original source.

The matched-edition replay held the Arabic query and Turath edition constant. Qaf's MCP filters by work, so the comparison discarded Qaf hits from other editions and counted ranks within the matched edition. Qaf returned up to 20 before that filter. Nusus `retrieve` returned up to five from the specified edition.

| Fixed query | Edition ID | First direct Qaf hit | First direct Nusus hit |
| --- | ---: | ---: | ---: |
| Opening of Qur'an 49:13 through `لتعارفوا` | `7798` | 2 | No hits |
| `شعوبا وقبائل لتعارفوا إن أكرمكم عند الله أتقاكم` | `7798` | 1 | 2 |
| `المؤمن القوي خير وأحب إلى الله من المؤمن الضعيف` | `1727` | 1 | 1 |
| `لا يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه`, looking for Ibn Hajar's explanation | `1673` | 5 | 1 |

With the opening-only query, Qaf found al-Tabari's explanation in both editions. Nusus found no hits in edition `7798` and returned only the verse opening in edition `43`. Adding the second clause brought the commentary to rank two in either Nusus edition. Qaf and Nusus cited the same explanation in [Qaf's passage](https://qaf.ai/ar/passages/954e2af3-8143-57b0-93e3-38b9a9b43dc1) and [the Turath page](https://app.turath.io/book/7798?page=14445).

A separate direct-tool pilot sent six loose Arabic queries to Qaf `search` and Nusus `retrieve`. The topics were backbiting, helping a friend who does wrong, sleeping through prayer, telling someone about a bad dream, treating parents well despite a conflict over belief, and why an imam should shorten prayers. Qaf found direct evidence in the top five for six of six. Nusus found it for one of six. With targeted, source-like Arabic rewrites, both found evidence for all six. The rewrites supplied clues an agent might not know. For example, Qaf found [the report about helping a wrongdoer by stopping the wrong](https://qaf.ai/ar/passages/915110d1-c736-5c49-9eaf-57b20df9b742) from loose wording. Nusus returned no matches until the query included `انصر أخاك ظالما أو مظلوما`, then [found the teaching](https://app.turath.io/book/37052?page=9766).

## Tool choice changes the work an agent has to do

An initial agent trial gave fresh Cursor Grok 4.5 sessions five research questions each. It checked consistent deeds in al-Bukhari, Ibn Qudamah on delaying tayammum, al-Tabari on Qur'an 3:7, a critic's assessment of the China wording, and a primary hadith plus commentary about judging while angry. The [Qaf run](t3-thread://v2/28f0831f-afe1-487e-ac0f-c4b4ae5cac7c/thread:delegated-task:command%3Amcp%3A7619ae67-caa2-47e1-b6ef-1271bde1014a%3Adelegate-task%3Anusus-agent-e2e-qaf-r1) and the [Nusus CLI run](t3-thread://v2/28f0831f-afe1-487e-ac0f-c4b4ae5cac7c/thread:delegated-task:command%3Amcp%3A7619ae67-caa2-47e1-b6ef-1271bde1014a%3Adelegate-task%3Anusus-agent-e2e-nusus-r1) answered all five. We checked the answers against retrieved passages. Qaf made 22 source operations, seven of them catalog lookups. Nusus made 33, including 19 offline catalog lookups, across 17 shell calls. The Nusus agent exceeded the trial's eight-operation budget on one question. That was a benchmark rule, not a Turath rate limit.

Timed trials used one fresh Grok 4.5 run per tool and question. Time runs from dispatch to the completed answer, including startup, tool calls, and any retries. The MCP-only runs used tool descriptions without a skill file or shell call. The earlier CLI runs could read the skill and command help.

| Scenario | Original Nusus CLI | Fixed Nusus CLI | Nusus MCP | Qaf MCP in the MCP-only trial |
| --- | ---: | ---: | ---: | ---: |
| Strong believer hadith | 28.2 s | 23.7 s | 20.6 s | 16.5 s |
| Al-Tabari on Qur'an 49:13 | 25.9 s | 38.5 s | 21.7 s | 21.7 s |
| Hadith plus Ibn Hajar's explanation | 32.6 s | 27.1 s | 24.5 s | 19.3 s |

In the original CLI comparison, Qaf's median was 24.1 seconds and Nusus's was 28.2. On the post-fix CLI comparison, Qaf's median was 20.6 seconds and Nusus's was 27.1. In the MCP-only trial, both tools gave verified citations for every question. Nusus MCP was faster than the earlier CLI runs on all three. It tied Qaf on al-Tabari and was slower on the other two. On the direct hadith lookup, almost the entire gap was present before the first catalog result. The trials used different sessions and query choices, so the totals do not establish that MCP or Qaf's search engine caused the speed difference.

### Two small changes removed unnecessary calls

[`scripts/search.mjs`](../scripts/search.mjs) used a 160-character preview for both search hits and fetched passages in `--format text`. Agents repeated requests in JSONL when the preview cut off the evidence. The fix keeps `search` previews at 160 characters. `retrieve` honors `--max-chars`, and page and context commands return the full passage in text format. All 24 CLI tests passed. The same live `get-page` command returned the previously missing hadith instead of an ellipsis.

The [reusable research skill](turath-research-SKILL.md) and [plugin skill](../plugins/nusus/skills/turath-research/SKILL.md) now tell agents to try one shorter Arabic query for the missing clause before paging through neighbors. Both skills passed validation. The [al-Tabari replay](t3-thread://v2/28f0831f-afe1-487e-ac0f-c4b4ae5cac7c/thread:delegated-task:command%3Amcp%3A7559cdb9-7f03-4088-9b98-ca24c9980905%3Adelegate-task%3Anusus-targeted-arabic-retry-speed-r1) answered with two live searches and no page browsing. The previous slow run needed five live calls. The replay took 62.0 seconds instead of 38.5. It was already 24 seconds behind when its first search result arrived. Both runs took about 19 seconds after that first result. The replay verifies the change in behavior, not a speed gain. The hosted plugin workflow was not tested.

## Agents compensated for vague user questions in this sample

The last trial gave both agents the same vague English questions with no prepared queries, named works, or suggested Arabic terms. Each agent could translate, choose a tool, and refine its query. Both MCPs supported the core answer on all three questions. Each returned one supported answer within 30 seconds.

| User question | Nusus MCP | Qaf MCP | What the agent did |
| --- | ---: | ---: | --- |
| Is a true remark about someone still backbiting? | 39.3 s | 39.6 s | Both recognized the hadith. Qaf cited [al-Tirmidhi](https://qaf.ai/passages/3f2ff6c3-44c3-5147-abf1-a0ab5696f9d2) after one search. Nusus took three calls and cited [Sahih Muslim](https://app.turath.io/book/1727?page=6528). |
| When can you walk away from a deal after both sides agree? | 30.3 s | 25.9 s | Both inferred `خيار المجلس`. Qaf cited both legal readings. Nusus linked [the original hadith](https://app.turath.io/book/1681?page=3363), but did not cite its account of the schools' disagreement. |
| What counts as giving up while waiting for a prayer to be answered? | 24.7 s | 38.2 s | Nusus searched for the fuller wording and [cited it as quoted](https://app.turath.io/book/17729?page=892). Qaf searched for the short report, then [opened the fuller passage in Sahih Muslim](https://qaf.ai/passages/58ebc959-7131-5dc3-a4b6-59f9a26d8347). |

The agent independently supplied recognizable hadith wording or a technical term in every case. These runs show that Nusus can work from vague questions when the model knows what to search for. They do not show that the model can compensate when nobody has named the likely source.

## Nusus sent less text to the agent in the vague-question trials

Across the same six agent runs, Nusus used about 39% fewer visible tokens for the three cited core answers. It made nine tool calls to Qaf's seven, but the Nusus responses contained less text. Call count alone did not predict token use.

| Question | Nusus tool responses | Nusus visible total | Qaf tool responses | Qaf visible total |
| --- | ---: | ---: | ---: | ---: |
| True remark | 5,382 | 5,692 | 9,325 | 9,660 |
| Walking away from a deal | 15,847 | 16,323 | 26,930 | 27,997 |
| Waiting for an answer to prayer | 6,639 | 7,300 | 9,699 | 10,134 |
| Total | 27,868 | 29,315 | 45,954 | 47,791 |

We used `tiktoken` with `o200k_base`. The visible total counts tool arguments, response text, and the final answer once each. It does not count tool definitions, hidden reasoning, intermediate messages, or context the provider may send again on later turns. The traces did not expose billed Grok tokens. [The Opus recount](t3-thread://v2/28f0831f-afe1-487e-ac0f-c4b4ae5cac7c/thread:delegated-task:command%3Amcp%3A9855c722-02cf-4925-9cbe-fab4ae4a149b%3Adelegate-task%3Anusus-token-measurements-opus-r1) matched every count. A second tokenizer, `cl100k_base`, found about 34% fewer visible tokens for Nusus.

The agents requested different numbers of passages. Qaf searches returned 50 passages and Nusus returned 32, seven of them truncated. Answer depth differed too. On the deal question, Qaf cited both legal readings, while Nusus cited the core hadith but not the disagreement. The three-question result does not establish a token saving for equally detailed answers or for other models.

The separate pilot held the query and result count constant at five passages per targeted Arabic query. Passage text alone totaled 16,183 tokens for Nusus and 17,946 for Qaf. One question drove the difference. Without the long-prayer question, Nusus returned about 15% more passage text in `o200k_base`. The median per-query counts were close: 3,183 for Nusus and 3,044 for Qaf. Empty results in the vague-query round are retrieval misses, not token savings.

The recount also found avoidable text. Nusus's `snippet` repeated the opening of `text` in 31 of 32 passages in the agent traces. Qaf's two `fetch` calls returned the same passage text as the preceding search, but added footnotes. Neither finding measures what an agent can omit without losing evidence.

## Quotas and corpus access affect the choice

- [Qaf's introductory quota](https://docs.qaf.ai/mcp#limits) allows 2,500 successful searches per week per account, shared with its API. The quota stops search until reset. `fetch` and `lookup_catalog` still work. Two Qaf calls in the first agent trial failed at the OAuth bridge and recovered after a pause. The trial did not hit a confirmed quota or measure how quota exhaustion affects answer time. Local SDK OAuth needed Qaf's documented bridge. The local Nusus MCP did not use Qaf credentials.
- Nusus depends on [Turath's undocumented upstream limits](endpoints.md#unsupported-or-unknown). Its local MCP was used for the MCP comparisons. The documented hosted URL did not resolve during preflight. The tests do not compare hosted Nusus with hosted Qaf or measure either provider under load.
- [Qdrant](https://github.com/qdrant/qdrant) was the best hosted option in the open-source review. It supports metadata filters and combines vector and keyword ranks. [LanceDB](https://github.com/lancedb/lancedb) was the on-disk local option. [Orama](https://github.com/oramasearch/orama) was the simplest TypeScript option for a small trial. At the time of review, they had about 35,900, 12,000, and 10,600 GitHub stars, respectively. [Dalil](https://github.com/abdallah-alkanani/dalil) was the closest domain example, though below the 1,000-star cutoff. It matches short chunks and returns larger citable passages. None of these engines was benchmarked against Nusus.
- [Maktabati's Shamela vectors](https://huggingface.co/datasets/Maktabati/shamela-vectors) cover about 11.5 million chunks. The [published Parquet schema](https://datasets-server.huggingface.co/info?dataset=Maktabati%2Fshamela-vectors) lacked the `book_id` and `page_id` fields listed in the dataset card at the time of review. Its [companion keyword index](https://huggingface.co/datasets/Maktabati/shamela-bm25) may recover the Shamela book ID. The join, edition mapping, page mapping, and rights to the underlying texts still need verification. Turath's checked full-book URLs returned 404. A Nusus index needs authorized bulk text with reliable links back to Turath editions and pages.

## The unanswered question is source discovery

Score correct, cited answers within 30 seconds as the main measure. Count partial or unsupported answers separately. Use first-search evidence and tool traces to explain the outcome, not as substitutes for it. A retrieval hit may still need context, and a faster answer may omit a citation for a material claim.

The next comparison needs obscure but verifiable sources and plausible false leads, plus familiar controls. Give both agents the same user prompts without hints. Use fresh sessions, alternate tool order, repeat each pair, and check the quoted Arabic against the actual passage. Separate time before the first tool call from retrieval and writing time. If Qaf repeatedly finds evidence that the Nusus agent cannot find by translating and refining, test a small index of authorized editions before committing to a full corpus.

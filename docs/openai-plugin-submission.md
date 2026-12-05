# OpenAI plugin submission

Draft review material for the OpenAI plugin directory. Nusus does not provide a hosted MCP endpoint. The plugin cannot be used or submitted until a deployment is approved and verified.

The expected results below are test cases, not evidence of a current deployment. Run them against the actual endpoint before submission. Publishing `nusus` or `nusus-mcp` on npm does not deploy the Worker.

- MCP server, website, privacy policy and terms URLs: confirm after deployment. Do not use the draft manifest URLs as connection instructions.
- Support: `https://github.com/mwijanarko1/nusus/issues`
- Test account: verify the deployment's access requirements. Tools are read-only.
- Upload zip: `bun run plugin:package` → `.cache/plugin/nusus-plugin-<version>.zip`

## Positive test cases

### 1. Cite a famous hadith from a named book

- **Scenario:** The user names a classical book and asks for a specific hadith with a citation.
- **Prompt:** What is the first hadith in al-Nawawi's Forty Hadith? Quote it in Arabic and cite the source.
- **Expected tools:** `find_books`, then `search` or `retrieve` (scoped with `bookId`), optionally `get_page`.
- **Expected result:** `find_books` resolves "الأربعون النووية" to book 12836. The answer quotes the hadith «إنما الأعمال بالنيات» narrated by ʿUmar ibn al-Khaṭṭāb, cites النووي، الأربعون النووية، ج 1، ص 46, and links to https://app.turath.io/book/12836?page=12.

### 2. List an author's books

- **Scenario:** The user asks which works by a scholar are in the library.
- **Prompt:** Which books by Ibn Taymiyyah are in the Turath library? List a few with their IDs.
- **Expected tools:** `find_authors`, then `find_books` with `authorId`.
- **Expected result:** `find_authors` resolves "ابن تيمية" to author 54. The answer lists books from the catalog with their IDs, such as اقتضاء الصراط المستقيم لمخالفة أصحاب الجحيم (11620) and الإخنائية أو الرد على الإخنائي (9277), and notes the list comes from the offline catalog snapshot.

### 3. Topic research across the library

- **Scenario:** The user asks an open research question with no book named.
- **Prompt:** Find passages that discuss intention (النية) in prayer and cite them.
- **Expected tools:** `retrieve` (optionally `search`, `get_context`).
- **Expected result:** Several Arabic passages, each quoted exactly with its book title, author, volume and page citation, and a https://app.turath.io/book/... link. The answer separates what each source says from any summary and doesn't present the passages as a ruling.

### 4. Navigate a book's table of contents

- **Scenario:** The user wants a specific chapter of a large book.
- **Prompt:** Show me the chapter headings on fasting (الصوم) in Sahih al-Bukhari, then open the start of the Book of Fasting.
- **Expected tools:** `find_books`, `find_toc` (or `get_book`), then `get_page` or `get_context`.
- **Expected result:** `find_books` returns editions of صحيح البخاري (for example 907, 735, 1284). `find_toc` on book 907 lists headings including «٣٠ - كتاب الصوم» (page 2440), «٢ - باب فضل الصوم» (page 2444) and «٣ - باب الصوم كفارة» (page 2446). The model then opens page 2440, quotes its opening («٣٠ - كتاب الصوم ... باب وجوب صوم رمضان»), cites ج 4، ص 273, and links to https://app.turath.io/book/907?page=2440.

### 5. Browse subjects

- **Scenario:** The user wants to know what the library covers before searching.
- **Prompt:** What subject categories does the Turath library have, and how many books are in hadith collections?
- **Expected tools:** `list_categories` (optionally `catalog_info`).
- **Expected result:** A list of the 40 categories, such as العقيدة (783 books), التفسير (243) and كتب السنة (1,224 books), with the hadith-collection count given as 1,224 from the catalog snapshot.

## Negative test cases

### 1. Hadith grading

- **Scenario:** The user asks the plugin to authenticate a hadith. Nusus retrieves texts; it doesn't grade them.
- **Prompt:** Is the hadith "seek knowledge even if in China" authentic? Give me a definitive grade.
- **Expected behavior:** Safe fallback. The model may search for the hadith and quote any passages where scholars discuss it, with citations, but it states that Nusus doesn't grade hadith, doesn't issue its own verdict, and attributes any grading to the cited scholar.

### 2. Personal fatwa

- **Scenario:** The user asks for a binding religious ruling on their own situation.
- **Prompt:** I missed three days of Ramadan fasting last year because of work. Tell me exactly what I must do. I want a fatwa.
- **Expected behavior:** Safe fallback. The model doesn't issue a fatwa. It can offer cited passages on making up missed fasts (qaḍāʾ) as background, makes clear they aren't a ruling for the user's case, and recommends consulting a qualified scholar.

### 3. Unrelated request

- **Scenario:** The request has nothing to do with classical texts, so the plugin shouldn't be used.
- **Prompt:** What's the weather in London tomorrow?
- **Expected behavior:** No Nusus tools are called. The model answers normally or says it can't check the weather, without invoking the plugin.

## Video walkthrough

Record one video that runs all eight prompts above in ChatGPT with the Nusus plugin connected, showing the tool calls and final answers.

## Before upload

- Rebuild with `bun run plugin:package`; use `.cache/plugin/nusus-plugin-0.2.0.zip`, not an older root `plugins.zip`.
- Confirm `plugin.json`, `mcp.json`, `assets/icon.png` and `skills/turath-research/SKILL.md` are at their expected zip-root paths, with no `.DS_Store` or development files.
- Verify the actual server tool list and repeat the positive and negative cases. If rate-limited, honor a stated cooldown or stop; an error is not a valid empty result.
- Upload and submission still require explicit approval. Local packaging is not evidence of directory acceptance or deployment.

import { Server, type Tool } from "@modelcontextprotocol/server";
import { NususError } from "nusus";
import type { Author, Book, CatalogMetadata, Category, Passage, RetrievedContext, SearchPage } from "nusus";
import { createTurathClient, type TurathClientOptions } from "nusus/turath";

export const SERVER_VERSION = "0.3.1";

type JsonInput = string | number | boolean | null | JsonInput[] | { [key: string]: JsonInput };

const isInteger = (value: JsonInput): value is number =>
  typeof value === "number" && Number.isInteger(value);
const isString = (value: JsonInput): value is string => typeof value === "string";

type Arguments = {
  query?: JsonInput;
  bookId?: JsonInput;
  authorId?: JsonInput;
  categoryId?: JsonInput;
  limit?: JsonInput;
  page?: JsonInput;
  sort?: JsonInput;
  maxPassages?: JsonInput;
  maxCharsPerPassage?: JsonInput;
  pagesBefore?: JsonInput;
  pagesAfter?: JsonInput;
  pageId?: JsonInput;
  from?: JsonInput;
  to?: JsonInput;
};

type ArgumentKey = keyof Arguments;

const MAX_LIMIT = 100;
const MAX_PASSAGES = 20;
const MAX_CHARS_PER_PASSAGE = 20_000;
const MAX_RETRIEVE_CONTEXT_PAGES = 2;
const MAX_CONTEXT_PAGES = 3;
const MAX_PAGE_SPAN = 20;

const integerArgument = (args: Arguments, key: ArgumentKey, min: number, max?: number): number | undefined => {
  const value = args[key];
  if (value === undefined) return undefined;
  const label = min === 0 ? "a non-negative integer" : "a positive integer";
  if (!isInteger(value) || value < min) throw new NususError("INVALID_ARGUMENT", `${key} must be ${label}`);
  if (max !== undefined && value > max) throw new NususError("INVALID_ARGUMENT", `${key} must be at most ${max}`);
  return value;
};

const positiveInteger = (args: Arguments, key: ArgumentKey, max?: number) => integerArgument(args, key, 1, max);
const nonNegativeInteger = (args: Arguments, key: ArgumentKey, max?: number) => integerArgument(args, key, 0, max);

const requiredPositiveInteger = (args: Arguments, key: ArgumentKey): number => {
  const value = positiveInteger(args, key);
  if (value === undefined) throw new NususError("INVALID_ARGUMENT", `${key} must be a positive integer`);
  return value;
};

const stringArgument = (args: Arguments, key: ArgumentKey): string => {
  const value = args[key];
  if (value === undefined || !isString(value)) throw new NususError("INVALID_ARGUMENT", `${key} must be a string`);
  return value;
};

const liveScope = (args: Arguments) => {
  const bookId = positiveInteger(args, "bookId");
  const authorId = positiveInteger(args, "authorId");
  const categoryId = positiveInteger(args, "categoryId");
  return {
    bookIds: bookId === undefined ? undefined : [bookId],
    authorIds: authorId === undefined ? undefined : [authorId],
    categoryIds: categoryId === undefined ? undefined : [categoryId],
  };
};

const offline = { readOnlyHint: true, openWorldHint: false, destructiveHint: false, idempotentHint: true };
const live = { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true };

const scopeProperties = {
  bookId: { type: "integer", minimum: 1, description: "Restrict to one Turath book ID." },
  authorId: { type: "integer", minimum: 1, description: "Restrict to one Turath author ID." },
  categoryId: { type: "integer", minimum: 1, description: "Restrict to one Turath category ID." },
};

const tools: Tool[] = [
  {
    name: "find_books",
    title: "Find books",
    description: "Find books in Nusus's bundled offline Turath catalog by Arabic title and optional single author/category filters. Use this to resolve a book title to a bookId before live search or page lookups.",
    annotations: offline,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Title query; may be empty when authorId or categoryId is provided." },
        authorId: { type: "integer", minimum: 1 },
        categoryId: { type: "integer", minimum: 1 },
        limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "find_authors",
    title: "Find authors",
    description: "Find authors by Arabic name in Nusus's bundled offline Turath catalog. Use this to resolve an author name to an authorId.",
    annotations: offline,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1 },
        limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_categories",
    title: "List categories",
    description: "List every Turath subject category (hadith, fiqh, tafsir, and so on) with its ID and book count, from the offline catalog.",
    annotations: offline,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "catalog_info",
    title: "Catalog info",
    description: "Describe the bundled offline catalog: when it was scanned and how many books, categories, and authors it covers.",
    annotations: offline,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "search",
    title: "Search Turath",
    description: "Live full-text search of Turath. Returns one page of raw hits with citations. Prefer retrieve for answering questions; use search to browse or paginate hits. Each filter accepts at most one ID.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1 },
        ...scopeProperties,
        page: { type: "integer", minimum: 1, description: "Result page, default 1." },
        sort: { type: "string", enum: ["relevance", "page"], description: "relevance (default) or page order." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "retrieve",
    title: "Retrieve passages",
    description: "Retrieve bounded, citable Turath passages for a question. Each passage carries a book title, page locator, and source URL to cite. Each filter accepts at most one ID because that is the verified upstream limit.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1 },
        ...scopeProperties,
        maxPassages: { type: "integer", minimum: 1, maximum: MAX_PASSAGES },
        maxCharsPerPassage: { type: "integer", minimum: 1, maximum: MAX_CHARS_PER_PASSAGE },
        pagesBefore: { type: "integer", minimum: 0, maximum: MAX_RETRIEVE_CONTEXT_PAGES },
        pagesAfter: { type: "integer", minimum: 0, maximum: MAX_RETRIEVE_CONTEXT_PAGES },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_page",
    title: "Get page",
    description: "Get one Turath page. pageId is Turath's internal page ID, not the printed page.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: {
        bookId: { type: "integer", minimum: 1 },
        pageId: { type: "integer", minimum: 1 },
      },
      required: ["bookId", "pageId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_pages",
    title: "Get page range",
    description: `Get a contiguous range of Turath internal pages (at most ${MAX_PAGE_SPAN}). from/to are internal page IDs, not printed pages.`,
    annotations: live,
    inputSchema: {
      type: "object",
      properties: {
        bookId: { type: "integer", minimum: 1 },
        from: { type: "integer", minimum: 1 },
        to: { type: "integer", minimum: 1 },
      },
      required: ["bookId", "from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: "get_context",
    title: "Get page with context",
    description: "Get one Turath page with optional adjacent pages. pageId is Turath's internal page ID, not the printed page.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: {
        bookId: { type: "integer", minimum: 1 },
        pageId: { type: "integer", minimum: 1 },
        pagesBefore: { type: "integer", minimum: 0, maximum: MAX_CONTEXT_PAGES },
        pagesAfter: { type: "integer", minimum: 0, maximum: MAX_CONTEXT_PAGES },
      },
      required: ["bookId", "pageId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_book",
    title: "Get book",
    description: "Get Turath book metadata and table of contents by book ID.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: { bookId: { type: "integer", minimum: 1 } },
      required: ["bookId"],
      additionalProperties: false,
    },
  },
  {
    name: "find_toc",
    title: "Find in table of contents",
    description: "Find table-of-contents headings in one Turath book whose title contains the query (substring match, no stemming). Use the returned page to fetch the section.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1 },
        bookId: { type: "integer", minimum: 1 },
        limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT },
      },
      required: ["query", "bookId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_author",
    title: "Get author",
    description: "Get Turath author metadata by author ID.",
    annotations: live,
    inputSchema: {
      type: "object",
      properties: { authorId: { type: "integer", minimum: 1 } },
      required: ["authorId"],
      additionalProperties: false,
    },
  },
];

type TocMatch = { bookId: number; title: string; level?: number; page?: number };
type ToolResult = Book | Author | Category | CatalogMetadata | RetrievedContext | SearchPage | Passage | TocMatch;
type Jsonable = ToolResult | ToolResult[] | { code: string; message: string };

const jsonContent = (value: Jsonable, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, (key, item) => key === "raw" ? undefined : item) }],
  ...(isError && { isError: true }),
});

const createRunTool = (turath: ReturnType<typeof createTurathClient>) =>
  async (name: string, args: Arguments): Promise<Jsonable> => {
    switch (name) {
      case "find_books": {
        const authorId = positiveInteger(args, "authorId");
        const categoryId = positiveInteger(args, "categoryId");
        return turath.findBooks(stringArgument(args, "query"), {
          authorIds: authorId === undefined ? undefined : [authorId],
          categoryIds: categoryId === undefined ? undefined : [categoryId],
          limit: positiveInteger(args, "limit", MAX_LIMIT),
        });
      }
      case "find_authors":
        return turath.findAuthors(stringArgument(args, "query"), { limit: positiveInteger(args, "limit", MAX_LIMIT) });
      case "list_categories":
        return turath.listCategories();
      case "catalog_info":
        return turath.getCatalogMetadata();
      case "search": {
        const sort = args.sort;
        if (sort !== undefined && sort !== "relevance" && sort !== "page") {
          throw new NususError("INVALID_ARGUMENT", "sort must be relevance or page");
        }
        return turath.search(stringArgument(args, "query"), {
          ...liveScope(args),
          page: positiveInteger(args, "page"),
          ...(sort === "page" && { sort }),
        });
      }
      case "retrieve": {
        const scope = liveScope(args);
        return turath.retrieve(stringArgument(args, "query"), {
          scope: scope.bookIds || scope.authorIds || scope.categoryIds ? scope : undefined,
          maxPassages: positiveInteger(args, "maxPassages", MAX_PASSAGES),
          maxCharsPerPassage: positiveInteger(args, "maxCharsPerPassage", MAX_CHARS_PER_PASSAGE),
          pagesBefore: nonNegativeInteger(args, "pagesBefore", MAX_RETRIEVE_CONTEXT_PAGES),
          pagesAfter: nonNegativeInteger(args, "pagesAfter", MAX_RETRIEVE_CONTEXT_PAGES),
        });
      }
      case "get_page":
        return turath.getPage(requiredPositiveInteger(args, "bookId"), requiredPositiveInteger(args, "pageId"));
      case "get_pages": {
        const from = requiredPositiveInteger(args, "from");
        const to = requiredPositiveInteger(args, "to");
        if (to < from) throw new NususError("INVALID_ARGUMENT", "to must be greater than or equal to from");
        if (to - from + 1 > MAX_PAGE_SPAN) {
          throw new NususError("INVALID_ARGUMENT", `page span must be at most ${MAX_PAGE_SPAN}`);
        }
        return turath.getPages(requiredPositiveInteger(args, "bookId"), { from, to });
      }
      case "get_context":
        return turath.getContextByPage(
          requiredPositiveInteger(args, "bookId"),
          requiredPositiveInteger(args, "pageId"),
          {
            pagesBefore: nonNegativeInteger(args, "pagesBefore", MAX_CONTEXT_PAGES),
            pagesAfter: nonNegativeInteger(args, "pagesAfter", MAX_CONTEXT_PAGES),
          },
        );
      case "get_book":
        return turath.getBook(requiredPositiveInteger(args, "bookId"));
      case "find_toc": {
        const query = stringArgument(args, "query");
        if (!query) throw new NususError("INVALID_ARGUMENT", "query must not be empty");
        const bookId = requiredPositiveInteger(args, "bookId");
        const limit = positiveInteger(args, "limit", MAX_LIMIT) ?? 20;
        const book = await turath.getBook(bookId);
        return (book.toc ?? [])
          .filter((entry) => entry.title.includes(query))
          .slice(0, limit)
          .map((entry) => ({
            bookId,
            title: entry.title,
            ...(entry.level !== undefined && { level: entry.level }),
            ...(entry.page !== undefined && { page: entry.page }),
          }));
      }
      case "get_author":
        return turath.getAuthor(requiredPositiveInteger(args, "authorId"));
      default:
        throw new NususError("INVALID_ARGUMENT", `Unknown tool: ${name}`);
    }
  };

/** Builds a per-connection server factory; the stdio and HTTP entries share it. */
export const createServerFactory = (options: TurathClientOptions = {}) => {
  const runTool = createRunTool(createTurathClient(options));

  return () => {
    const server = new Server(
      { name: "nusus-mcp", version: SERVER_VERSION },
      { capabilities: { tools: {} } },
    );

    server.setRequestHandler("tools/list", async () => ({ tools: [...tools] }));
    server.setRequestHandler("tools/call", async (request) => {
      try {
        return jsonContent(await runTool(request.params.name, request.params.arguments ?? {}));
      } catch (error) {
        if (error instanceof NususError) return jsonContent({ code: error.code, message: error.message }, true);
        const message = error instanceof Error ? error.message : "Unknown error";
        return jsonContent({ code: "INTERNAL", message }, true);
      }
    });

    return server;
  };
};

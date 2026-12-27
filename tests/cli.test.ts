import { afterAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dir, "..");
const cli = path.join(root, "scripts/search.mjs");
const distDir = path.join(root, "dist");
const packageVersion = createRequire(import.meta.url)(path.join(root, "package.json")).version;
const fixture = (name: string) => Bun.file(path.join(root, "tests/fixtures", `${name}.json`)).json();

/** Packaged bin imports ../dist; fresh clones have no committed dist. */
const ensureDist = () => {
  const built = spawnSync("bun", ["run", "build"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (built.status !== 0) {
    throw new Error(`bun run build failed:\n${built.stdout}\n${built.stderr}`);
  }
  if (!existsSync(path.join(distDir, "turath/index.js"))) {
    throw new Error("build succeeded but dist/turath/index.js is missing");
  }
};

// CLI integration tests must work on a clean checkout (CI runs bun test before a separate build step).
ensureDist();

const [author, book, page, search] = await Promise.all([
  fixture("author-44"),
  fixture("book-147927"),
  fixture("page-147927-5"),
  fixture("search-book-147927"),
]);

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.endsWith("/author")) {
      const id = url.searchParams.get("id");
      if (id === "44") return Response.json(author);
      return Response.json({});
    }
    if (url.pathname.endsWith("/book")) {
      const id = url.searchParams.get("id");
      if (id === "147927") return Response.json(book);
      return new Response("missing", { status: 404 });
    }
    if (url.pathname.endsWith("/page")) {
      const bookId = url.searchParams.get("book_id");
      const pg = url.searchParams.get("pg");
      if (bookId === "147927" && pg && /^[1-9]\d*$/.test(pg)) {
        const body = structuredClone(page);
        const meta = objectLine(JSON.parse(body.meta));
        meta.page_id = Number(pg);
        meta.page = Number(pg);
        body.meta = JSON.stringify(meta);
        return Response.json(body);
      }
      return Response.json({});
    }
    if (url.pathname.endsWith("/search")) {
      return Response.json(search);
    }
    return new Response("not found", { status: 404 });
  },
});

const baseUrl = `http://127.0.0.1:${server.port}`;

afterAll(() => {
  server.stop(true);
});

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type RunResult = { code: number; stdout: string; stderr: string; lines: { [key: string]: JsonValue }[] };

const run = (
  args: string[],
  env: Record<string, string> = {},
  { jsonl = true }: { jsonl?: boolean } = {},
): Promise<RunResult> =>
  new Promise((resolve, reject) => {
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NUSUS_TURATH_BASE_URL: baseUrl,
      ...env,
    };

    const child = spawn(process.execPath, [cli, ...args], {
      cwd: root,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const lines = jsonl
        ? stdout
            .split("\n")
            .filter(Boolean)
            .map((line) => objectLine(JSON.parse(line)))
        : [];
      resolve({ code: code ?? 1, stdout, stderr, lines });
    });
  });

const isJsonValue = (value: JsonValue): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value === "object") {
    for (const v of Object.values(value)) {
      if (!isJsonValue(v)) return false;
    }
    return true;
  }
  return false;
};

const isObjectLine = (value: JsonValue): value is { [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const objectLine = (value: JsonValue): { [key: string]: JsonValue } => {
  if (!isJsonValue(value) || !isObjectLine(value)) throw new Error("CLI JSON line must be an object");
  return value;
};

const isStringValue = (value: JsonValue): value is string => typeof value === "string";
const isNumberValue = (value: JsonValue): value is number => typeof value === "number";

const asArray = (value: JsonValue): JsonValue[] => {
  if (!Array.isArray(value)) throw new Error("expected a JSON array");
  return value;
};

const stderrError = (stderr: string) => {
  const line = stderr.trim().split("\n").at(-1) ?? "";
  const parsed = objectLine(JSON.parse(line));
  const error = parsed.error;
  if (!isObjectLine(error)) throw new Error("CLI error line must carry an error object");
  return {
    ok: false,
    error: {
      code: isStringValue(error.code) ? error.code : "",
      message: isStringValue(error.message) ? error.message : "",
      retryAfter: isNumberValue(error.retryAfter) ? error.retryAfter : undefined,
    },
  };
};

describe("nusus CLI", () => {
  test("help exits 0 and lists commands", async () => {
    const result = await run(["--help"], {}, { jsonl: false });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    for (const command of [
      "find-books",
      "find-authors",
      "list-categories",
      "catalog",
      "search",
      "retrieve",
      "get-page",
      "get-pages",
      "get-context",
      "get-book",
      "find-toc",
      "get-author",
    ]) {
      expect(result.stdout).toContain(command);
    }
    expect(result.stdout).not.toContain("madhhab");
  });

  test("--version reads package.json", async () => {
    const result = await run(["--version"], {}, { jsonl: false });
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toBe(packageVersion);
    expect(result.stderr).toBe("");

    const short = await run(["-v"], {}, { jsonl: false });
    expect(short.code).toBe(0);
    expect(short.stdout.trim()).toBe(packageVersion);
  });

  test("retrieve emits meta + passage with citation/url and effective options", async () => {
    const result = await run([
      "retrieve",
      "الإسلام",
      "--book-id",
      "147927",
      "--max-passages",
      "1",
      "--max-chars",
      "500",
    ]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.lines[0]).toMatchObject({
      type: "meta",
      command: "retrieve",
      query: "الإسلام",
      totalMatches: search.count,
      maxPassages: 1,
      maxChars: 500,
      pagesBefore: 0,
      pagesAfter: 0,
      bookIds: ["147927"],
    });
    const passage = objectLine(result.lines[1]);
    expect(passage.type).toBe("passage");
    expect(passage.provider).toBe("turath");
    expect(objectLine(passage.book).id).toBe("147927");
    expect(String(passage.citation)).toContain("تراث");
    expect(String(passage.url)).toContain("https://app.turath.io/book/147927");
    expect(passage.alternateUrls).toEqual({ shamela: "https://shamela.ws/book/147927/25" });
    expect(Array.isArray(passage.headings)).toBe(true);
    expect(String(passage.text).length).toBeGreaterThan(0);
  });

  test("search accepts single filter and combined filters", async () => {
    const single = await run(["search", "الإسلام", "--book-id", "147927"]);
    expect(single.code).toBe(0);
    expect(single.lines[0]).toMatchObject({
      type: "meta",
      command: "search",
      page: 1,
      sort: "relevance",
      bookIds: ["147927"],
    });
    expect(single.lines.some((line) => line.type === "passage")).toBe(true);
    expect(single.lines[1]?.alternateUrls).toEqual({ shamela: "https://shamela.ws/book/147927/25" });

    const combined = await run([
      "search",
      "الإسلام",
      "--book-id",
      "147927",
      "--author-id",
      "44",
      "--category-id",
      "6",
    ]);
    expect(combined.code).toBe(0);
    expect(combined.lines[0]).toMatchObject({
      type: "meta",
      command: "search",
      bookIds: ["147927"],
      authorIds: ["44"],
      categoryIds: ["6"],
    });
  });

  test("rejects duplicate filter values and inapplicable flags with exit 1", async () => {
    const dup = await run(["search", "q", "--book-id", "1", "--book-id", "2"]);
    expect(dup.code).toBe(1);
    expect(dup.stdout).toBe("");
    expect(stderrError(dup.stderr).error.code).toBe("USAGE");

    const bad = await run(["get-book", "147927", "--page-id", "9"]);
    expect(bad.code).toBe(1);
    expect(bad.stdout).toBe("");
    expect(stderrError(bad.stderr).error.message).toMatch(/unknown option --page-id/);

    const retrievePage = await run(["retrieve", "q", "--page", "3"]);
    expect(retrievePage.code).toBe(1);
    expect(stderrError(retrievePage.stderr).error.message).toMatch(/unknown option --page/);

    const short = await run(["search", "q", "-x"], {}, { jsonl: false });
    expect(short.code).toBe(1);
    expect(stderrError(short.stderr).error.message).toMatch(/unknown option -x/);
  });

  test("get-page missing flag exits 1 USAGE", async () => {
    const result = await run(["get-page", "--book-id", "147927"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(stderrError(result.stderr).error.code).toBe("USAGE");
  });

  test("mock 404 maps to exit 2 NOT_FOUND", async () => {
    const result = await run(["get-book", "999999"]);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(stderrError(result.stderr).error.code).toBe("NOT_FOUND");
  });

  test("HTTP 500 and rate limit map to exit 3", async () => {
    const errServer = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname.endsWith("/book") && url.searchParams.get("id") === "1") {
          return new Response("nope", { status: 500 });
        }
        if (url.pathname.endsWith("/book") && url.searchParams.get("id") === "2") {
          return new Response("slow down", { status: 429, headers: { "retry-after": "7" } });
        }
        return new Response("no", { status: 404 });
      },
    });
    try {
      const http = await run(["get-book", "1"], {
        NUSUS_TURATH_BASE_URL: `http://127.0.0.1:${errServer.port}`,
      });
      expect(http.code).toBe(3);
      expect(stderrError(http.stderr).error.code).toBe("HTTP_ERROR");

      const rate = await run(["get-book", "2"], {
        NUSUS_TURATH_BASE_URL: `http://127.0.0.1:${errServer.port}`,
      });
      expect(rate.code).toBe(3);
      const err = stderrError(rate.stderr);
      expect(err.error.code).toBe("RATE_LIMITED");
      expect(err.error.retryAfter).toBe(7);
    } finally {
      errServer.stop(true);
    }
  });

  test("timeout abort maps to exit 3 ABORTED", async () => {
    const slow = Bun.serve({
      port: 0,
      fetch: () => new Promise(() => {}),
    });
    try {
      const result = await run(["get-book", "147927", "--timeout", "20"], {
        NUSUS_TURATH_BASE_URL: `http://127.0.0.1:${slow.port}`,
      });
      expect(result.code).toBe(3);
      expect(stderrError(result.stderr).error.code).toBe("ABORTED");
    } finally {
      slow.stop(true);
    }
  });

  test("timeout bounds: 0 accepted, overflow rejected", async () => {
    const zero = await run(["catalog", "--timeout", "0"]);
    expect(zero.code).toBe(0);
    expect(zero.lines[0]).toMatchObject({ type: "catalog" });

    const max = await run(["catalog", "--timeout", "600000"]);
    expect(max.code).toBe(0);

    const overflow = await run(["catalog", "--timeout", "600001"]);
    expect(overflow.code).toBe(1);
    expect(stderrError(overflow.stderr).error.message).toMatch(/timeout must be <= 600000/);
  });

  test("find-books is offline and supports author filters with meta", async () => {
    const result = await run(["find-books", "المدونة", "--limit", "3"], {
      NUSUS_TURATH_BASE_URL: "http://127.0.0.1:1",
    });
    expect(result.code).toBe(0);
    expect(result.lines[0]).toMatchObject({
      type: "meta",
      command: "find-books",
      query: "المدونة",
      limit: 3,
      returned: expect.any(Number),
    });
    expect(result.lines[1]).toMatchObject({ type: "book", id: "587", title: "المدونة" });

    const byAuthor = await run(["find-books", "--author-id", "44", "--limit", "5"], {
      NUSUS_TURATH_BASE_URL: "http://127.0.0.1:1",
    });
    expect(byAuthor.code).toBe(0);
    expect(byAuthor.lines[0]).toMatchObject({
      type: "meta",
      command: "find-books",
      query: "",
      authorIds: ["44"],
      returned: expect.any(Number),
    });
    expect(
      byAuthor.lines.slice(1).every((value) => {
        const line = objectLine(value);
        return isObjectLine(line.author) && line.author.id === "44";
      }),
    ).toBe(true);

    const empty = await run(["find-books", "xyzzy-no-such-book"], {
      NUSUS_TURATH_BASE_URL: "http://127.0.0.1:1",
    });
    expect(empty.code).toBe(0);
    expect(empty.lines).toEqual([
      {
        type: "meta",
        command: "find-books",
        query: "xyzzy-no-such-book",
        limit: 20,
        returned: 0,
      },
    ]);

    const missing = await run(["find-books"], { NUSUS_TURATH_BASE_URL: "http://127.0.0.1:1" });
    expect(missing.code).toBe(1);
    expect(stderrError(missing.stderr).error.code).toBe("USAGE");
  });

  test("find-authors emits meta including zero returned", async () => {
    const hit = await run(["find-authors", "النووي", "--limit", "3"]);
    expect(hit.code).toBe(0);
    expect(hit.lines[0]).toMatchObject({ type: "meta", command: "find-authors", query: "النووي", returned: expect.any(Number) });
    expect(hit.lines.some((line) => line.type === "author" && line.id === "44")).toBe(true);

    const miss = await run(["find-authors", "zzz-no-author"]);
    expect(miss.code).toBe(0);
    expect(miss.lines).toEqual([
      { type: "meta", command: "find-authors", query: "zzz-no-author", limit: 20, returned: 0 },
    ]);
  });

  test("rebuilds dist when missing (clean checkout)", async () => {
    const backup = path.join(root, `.dist-cli-test-backup-${process.pid}`);
    rmSync(backup, { recursive: true, force: true });
    if (existsSync(distDir)) renameSync(distDir, backup);
    try {
      expect(existsSync(path.join(distDir, "turath/index.js"))).toBe(false);
      const result = await run(["--version"], {}, { jsonl: false });
      expect(result.code).toBe(0);
      expect(result.stdout.trim()).toBe(packageVersion);
      expect(result.stderr).toBe("");
      const help = await run(["--help"], {}, { jsonl: false });
      expect(help.code).toBe(0);
      expect(help.stdout).toContain("find-books");
      const unavailable = await run(["catalog"]);
      expect(unavailable.code).toBe(3);
      expect(stderrError(unavailable.stderr).error.code).toBe("INTERNAL_ERROR");
      ensureDist();
    } finally {
      if (!existsSync(distDir) && existsSync(backup)) renameSync(backup, distDir);
      else rmSync(backup, { recursive: true, force: true });
    }
  }, 120_000);

  test("limits compact JSONL search while retaining the exact text and citation", async () => {
    const regular = await run(["search", "الإسلام"]);
    const compact = await run(["search", "الإسلام", "--format", "compact-jsonl", "--limit", "1"]);
    expect(compact.code).toBe(0);
    expect(compact.lines).toHaveLength(2);
    expect(compact.lines[0]).toMatchObject({ returned: 1, totalMatches: regular.lines[0]?.totalMatches });
    const first = objectLine(regular.lines[1]);
    expect(compact.lines[1]).toMatchObject({ text: first.text, citation: first.citation, url: first.url, location: first.location });
    expect(compact.lines[1]?.locator).toBeUndefined();
  });

  test("get-book includes toc from SDK-normalized indexes", async () => {
    const result = await run(["get-book", "147927"]);
    expect(result.code).toBe(0);
    const record = objectLine(result.lines[0]);
    expect(record.type).toBe("book");
    expect(record.id).toBe("147927");
    const toc = asArray(record.toc);
    expect(toc.length).toBeGreaterThan(0);
    expect(objectLine(toc[0])).toMatchObject({ title: "تقديم مصطفى العدوي", level: 1, page: 2 });
    expect(record.volumes).toEqual(["1"]);
  });

  test("get-page, get-context, get-pages, find-toc, and get-author succeed", async () => {
    const pageResult = await run(["get-page", "--book-id", "147927", "--page-id", "5"]);
    expect(pageResult.code).toBe(0);
    expect(pageResult.lines[0]).toMatchObject({
      type: "passage",
      book: { id: "147927" },
    });

    const contextResult = await run([
      "get-context",
      "--book-id",
      "147927",
      "--page-id",
      "5",
      "--pages-before",
      "1",
      "--pages-after",
      "1",
    ]);
    expect(contextResult.code).toBe(0);
    expect(contextResult.lines[0]).toMatchObject({
      type: "passage",
      provider: "turath",
      book: { id: "147927" },
      alternateUrls: { shamela: "https://shamela.ws/book/147927/5" },
    });
    const contextSegments = asArray(objectLine(contextResult.lines[0]).segments);
    expect(contextSegments).toHaveLength(3);
    expect(contextSegments.map((segment) => objectLine(segment).alternateUrls)).toEqual([
      { shamela: "https://shamela.ws/book/147927/4" },
      { shamela: "https://shamela.ws/book/147927/5" },
      { shamela: "https://shamela.ws/book/147927/6" },
    ]);
    expect(String(objectLine(contextResult.lines[0]).text).length).toBeGreaterThan(
      String(objectLine(pageResult.lines[0]).text).length,
    );

    const authorResult = await run(["get-author", "44"]);
    expect(authorResult.code).toBe(0);
    expect(authorResult.lines[0]).toMatchObject({ type: "author", id: "44", name: "النووي" });

    const pagesResult = await run([
      "get-pages",
      "--book-id",
      "147927",
      "--from",
      "5",
      "--to",
      "7",
    ]);
    expect(pagesResult.code).toBe(0);
    expect(pagesResult.lines[0]).toMatchObject({
      type: "meta",
      command: "get-pages",
      bookId: "147927",
      from: 5,
      to: 7,
      returned: 3,
    });
    expect(pagesResult.lines.slice(1).every((line) => line.type === "passage")).toBe(true);
    expect(pagesResult.lines.length).toBe(4);

    const tocResult = await run(["find-toc", "الحديث الأول", "--book-id", "147927", "--limit", "5"]);
    expect(tocResult.code).toBe(0);
    expect(tocResult.lines[0]).toMatchObject({
      type: "meta",
      command: "find-toc",
      query: "الحديث الأول",
      bookId: "147927",
      limit: 5,
      returned: expect.any(Number),
    });
    expect(tocResult.lines.some((line) => line.type === "toc-entry")).toBe(true);
    const firstEntry = tocResult.lines.find((line) => line.type === "toc-entry");
    const entry = firstEntry === undefined ? undefined : objectLine(firstEntry);
    expect(entry).toBeDefined();
    expect(String(entry?.title)).toContain("الحديث الأول");
    expect(entry?.bookId).toBe("147927");
    expect(entry && isNumberValue(entry.page) ? entry.page : -1).toBeGreaterThan(0);
  });

  test("get-pages rejects span over 20 with exit 1", async () => {
    const result = await run(["get-pages", "--book-id", "147927", "--from", "1", "--to", "22"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(stderrError(result.stderr).error.message).toMatch(/page span must be at most 20/);
  });

  test("find-toc requires --book-id and reports zero matches", async () => {
    const missing = await run(["find-toc", "الحديث"]);
    expect(missing.code).toBe(1);
    expect(stderrError(missing.stderr).error.code).toBe("USAGE");

    const miss = await run(["find-toc", "zzz-no-toc-match", "--book-id", "147927"]);
    expect(miss.code).toBe(0);
    expect(miss.lines).toEqual([
      {
        type: "meta",
        command: "find-toc",
        query: "zzz-no-toc-match",
        bookId: "147927",
        limit: 20,
        returned: 0,
      },
    ]);
  });

  test("empty search still exits 0 with meta totalMatches", async () => {
    const emptyServer = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname.endsWith("/search")) return Response.json({ count: 0, data: [] });
        return new Response("no", { status: 404 });
      },
    });
    try {
      const result = await run(["search", "لانتائج"], {
        NUSUS_TURATH_BASE_URL: `http://127.0.0.1:${emptyServer.port}`,
      });
      expect(result.code).toBe(0);
      expect(result.lines).toEqual([
        {
          type: "meta",
          command: "search",
          query: "لانتائج",
          totalMatches: 0,
          page: 1,
          sort: "relevance",
        },
      ]);
    } finally {
      emptyServer.stop(true);
    }
  });

  test("get-page --format text preserves the complete normalized passage and tab-delimited URLs", async () => {
    const jsonl = await run(["get-page", "--book-id", "147927", "--page-id", "5"]);
    expect(jsonl.code).toBe(0);
    expect(jsonl.stderr).toBe("");
    expect(jsonl.lines).toHaveLength(1);
    const passage = objectLine(jsonl.lines[0]);
    const body = String(passage.text).replace(/\s+/g, " ").trim();
    expect(body.length).toBeGreaterThan(160);
    expect(body).toEndWith("(٢) البخاري (١)، ومسلم (١٩٠٧).");
    expect(passage.text).not.toMatch(/<[^>]+>/);

    const result = await run(
      ["get-page", "--book-id", "147927", "--page-id", "5", "--format", "text"],
      {},
      { jsonl: false },
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(
      [
        "passage",
        "147927",
        passage.citation,
        "https://app.turath.io/book/147927?page=5",
        "https://shamela.ws/book/147927/5",
        body,
      ].join("\t") + "\n",
    );
  });

  test.each([240, 500])("retrieve --format text preserves the returned --max-chars %i excerpt", async (maxChars) => {
    const args = ["retrieve", "الإسلام", "--book-id", "147927", "--max-passages", "1", "--max-chars", String(maxChars)];
    const jsonl = await run(args);
    expect(jsonl.code).toBe(0);
    expect(jsonl.stderr).toBe("");
    expect(jsonl.lines).toHaveLength(2);
    expect(jsonl.lines[0]).toMatchObject({ type: "meta", command: "retrieve", maxChars });
    const passage = objectLine(jsonl.lines[1]);
    expect(String(passage.text).length).toBeLessThanOrEqual(maxChars);
    expect(passage.provenance).toMatchObject({ truncated: true });
    const body = String(passage.text).replace(/\s+/g, " ").trim();
    expect(body.length).toBeGreaterThan(160);

    const result = await run([...args, "--format", "text"], {}, { jsonl: false });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(
      `meta\tretrieve\tq=الإسلام\ttotalMatches=${search.count}\n` +
        ["passage", "147927", passage.citation, passage.url, objectLine(passage.alternateUrls).shamela, body].join("\t") +
        "\n",
    );
  });

  test("search --format text keeps the compact 160-character preview without truncating JSONL", async () => {
    const args = ["search", "الإسلام", "--book-id", "147927"];
    const jsonl = await run(args);
    expect(jsonl.code).toBe(0);
    expect(jsonl.stderr).toBe("");
    const passages = jsonl.lines.slice(1);
    expect(passages.length).toBeGreaterThan(0);
    expect(String(passages[0].text).length).toBeGreaterThan(160);

    const result = await run([...args, "--format", "text"], {}, { jsonl: false });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.split("\n").filter(Boolean).slice(1)).toEqual(
      passages.map((passage) => {
        const body = String(passage.text).replace(/\s+/g, " ").trim();
        const compact = body.length <= 160 ? body : `${body.slice(0, 160)}…`;
        return ["passage", "147927", passage.citation, passage.url, objectLine(passage.alternateUrls).shamela, compact].join("\t");
      }),
    );
  });

  test("--format text writes human lines; errors still JSON on stderr", async () => {
    const ok = await run(["catalog", "--format", "text"], {}, { jsonl: false });
    expect(ok.code).toBe(0);
    expect(ok.stdout.startsWith("catalog\t")).toBe(true);

    const bad = await run(["get-page", "--format", "text"], {}, { jsonl: false });
    expect(bad.code).toBe(1);
    expect(bad.stdout).toBe("");
    expect(stderrError(bad.stderr).error.code).toBe("USAGE");
  });

  test("EPIPE from closed stdout exits 0 without stack", async () => {
    const result = await new Promise<RunResult>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["-e", `const {spawn}=require('child_process'); const c=spawn(process.execPath,[${JSON.stringify(cli)},'list-categories'],{env:{...process.env,NUSUS_TURATH_BASE_URL:${JSON.stringify(baseUrl)}}}); c.stdout.on('data',()=>c.stdout.destroy()); let err=''; c.stderr.on('data',d=>err+=d); c.on('close',code=>process.stdout.write(JSON.stringify({code,err})));`],
        { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("error", reject);
      child.on("close", (code) => {
        resolve({ code: code ?? 1, stdout, stderr, lines: [] });
      });
    });
    expect(result.code).toBe(0);
    const payload = objectLine(JSON.parse(result.stdout));
    expect(payload.code).toBe(0);
    expect(String(payload.err)).not.toMatch(/EPIPE|Unhandled|stack/i);
  });
});

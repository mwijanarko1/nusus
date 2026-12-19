import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fixtureZip, type ZipEntry, type ZipOptions } from "./fixtures/catalog-books-zip";

const root = join(import.meta.dir, "..");
const archiveName = "shamela-database-fixture.zip";
const masterName = "database/master.db";
const lastModified = "Thu, 30 Jul 2026 15:42:00 GMT";
const newTitle = 'كتاب "الجديد" \\ ملحق\nالجزء الثاني';
const cap = 64 * 1024 * 1024;
const staleTempBytes = Buffer.from("stale temporary file\n");

const snapshotWithFirstCategory = (id: number) => `// Generated from the Turath metadata snapshot scanned 2026-03-23.
export const CATALOG_SCANNED_AT = "2026-03-23";

export const CATALOG_BOOKS: readonly [number, string, number, number][] = [[20,"عنوان من تراث",100,${id}],[5,"كتاب غير موجود في المصدر",300,2]];

export const CATALOG_CATEGORIES: readonly [number, string][] = [[${id},"تصنيف تراث"],[2,"تصنيف محفوظ"]];
`;
const snapshot = snapshotWithFirstCategory(1);

function masterDb(
  mutate?: (db: Database) => void,
  { bookIdPrimaryKey = true, bookCategoryType = "INTEGER" }: { bookIdPrimaryKey?: boolean; bookCategoryType?: "INTEGER" | "" } = {},
) {
  const db = new Database(":memory:");
  try {
    db.exec(`
      CREATE TABLE book (
        book_id INTEGER ${bookIdPrimaryKey ? "PRIMARY KEY" : ""}, book_name TEXT, book_category ${bookCategoryType},
        main_author INTEGER, hidden INTEGER
      );
      CREATE TABLE author (
        author_id INTEGER PRIMARY KEY, author_name TEXT, death_number INTEGER,
        death_text TEXT, alpha TEXT
      );
      CREATE TABLE category (
        category_id INTEGER PRIMARY KEY, category_name TEXT, category_order INTEGER
      );
      INSERT INTO author VALUES (100, 'المؤلف الأول', 100, '١٠٠', 'م'),
        (400, 'المؤلف الثاني', 400, '٤٠٠', 'م');
      INSERT INTO category VALUES (1, 'اسم المصدر المختلف', 1), (8, 'تصنيف جديد', 2);
      INSERT INTO book VALUES
        (20, 'عنوان مختلف', 8, 400, 1),
        (10, 'كتاب مضاف', 1, 100, 0),
        (7, 'كتاب مخفي', 8, 400, 1),
        (6, 'كتاب مخفي آخر', 8, 400, -1);
    `);
    db.run("INSERT INTO book VALUES (2, ?, 8, 400, 0)", [newTitle]);
    mutate?.(db);
    return Buffer.from(db.serialize());
  } finally {
    db.close();
  }
}

function bookArchive(
  data: Buffer | undefined,
  { zip64, comment, ...entry }: ZipOptions & Omit<ZipEntry, "name" | "data"> = {},
) {
  // Keep the master entry outside a normal end-record probe and away from both ends.
  const decoy = Buffer.alloc(256 * 1024, 0x2a);
  return fixtureZip([
    { name: "database/book/000/1.db", data: decoy, level: 0 },
    ...(data ? [{ name: masterName, data, ...entry }] : []),
    { name: "database/book/000/2.db", data: decoy, level: 0 },
  ], { zip64, comment });
}

type ArchiveRequest = { range: string | null; status: number; bytes: number };
type RangeFault = "ignore" | "oversize" | "wrong bounds" | "wrong total" | "missing header" | "different ETag";
type BooksRunOptions = {
  rangeFault?: RangeFault;
  sourceArg?: (url: string) => string;
  initialCatalog?: string;
  staleTemp?: "unrelated" | "colliding";
};

async function runBooks(archive: Blob, { rangeFault, sourceArg, initialCatalog = snapshot, staleTemp }: BooksRunOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), "nusus-books-refresh-"));
  const outName = "catalog-data.ts";
  const out = join(dir, outName);
  const staleTempName = `${outName}.stale.tmp`;
  const requests: ArchiveRequest[] = [];
  try {
    await writeFile(out, initialCatalog);
    if (staleTemp === "unrelated") await writeFile(join(dir, staleTempName), staleTempBytes);
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        const headers = new Headers({ "last-modified": lastModified, "accept-ranges": "bytes" });
        if (new URL(req.url).pathname !== `/${archiveName}`) return new Response(null, { status: 404 });
        if (req.method === "HEAD") {
          headers.set("content-length", String(archive.size));
          return new Response(null, { headers });
        }
        const range = req.headers.get("range");
        const respond = (status: number, body?: Blob) => {
          requests.push({ range, status, bytes: body?.size ?? 0 });
          return new Response(body, { status, headers });
        };
        const match = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
        if (!match || (!match[1] && !match[2])) return respond(416);
        if (rangeFault === "ignore") return respond(200, archive);
        const start = match[1] ? Number(match[1]) : Math.max(0, archive.size - Number(match[2]));
        const end = match[1] && match[2] ? Math.min(Number(match[2]), archive.size - 1) : archive.size - 1;
        if (start > end) return respond(416);
        const probe = requests.length === 0;
        if (rangeFault === "different ETag") headers.set("etag", probe ? '"a"' : '"b"');
        if (probe || rangeFault !== "missing header") {
          const shift = !probe && rangeFault === "wrong bounds" ? -1 : 0;
          const total = archive.size + (!probe && rangeFault === "wrong total" ? 1 : 0);
          headers.set("content-range", `bytes ${start + shift}-${end + shift}/${total}`);
        }
        const body = !probe && rangeFault === "oversize" ? archive : archive.slice(start, end + 1);
        return respond(206, body);
      },
    });
    try {
      const source = new URL(archiveName, server.url).href;
      const child = Bun.spawn([process.execPath, "scripts/refresh-catalog.mjs", "books", "--source", sourceArg?.(source) ?? source, "--out", out], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
        signal: AbortSignal.timeout(10_000),
      });
      const preexistingTemp = staleTemp === "colliding" ? `${outName}.${child.pid}.tmp` : staleTempName;
      // Use the actual child PID and write before the server can answer its first request.
      if (staleTemp === "colliding") writeFileSync(join(dir, preexistingTemp), staleTempBytes);
      const [code, stdout, stderr] = await Promise.all([
        child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
      ]);
      const after = await readFile(out);
      const tempFiles = (await readdir(dir)).filter((name) => name.endsWith(".tmp"));
      const staleAfter = staleTemp && tempFiles.includes(preexistingTemp) ? await readFile(join(dir, preexistingTemp)) : undefined;
      const outUrl = pathToFileURL(out).href;
      let catalog;
      if (code === 0) {
        try {
          catalog = await import(outUrl);
        } catch (error) {
          catalog = error;
        }
      }
      return { code, stdout, stderr, source, requests, after, catalog, tempFiles, preexistingTemp, staleAfter };
    } finally {
      await server.stop(true);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const emptyEndRecord = Buffer.alloc(22);
emptyEndRecord.writeUInt32LE(0x06054b50, 0);

const outOfBoundsEndRecord = Buffer.from(emptyEndRecord);
outOfBoundsEndRecord.writeUInt16LE(1, 8);
outOfBoundsEndRecord.writeUInt16LE(1, 10);
outOfBoundsEndRecord.writeUInt32LE(46, 12);
outOfBoundsEndRecord.writeUInt32LE(0xffffff00, 16);

const importCases: { label: string; zip?: ZipOptions; sourceArg?: BooksRunOptions["sourceArg"] }[] = [
  { label: "a plain ZIP" },
  { label: "a ZIP64 archive", zip: { zip64: true } },
  { label: "a plain ZIP with EOCD signature bytes in its comment", zip: { comment: Buffer.from("comment ending in PK\x05\x06") } },
  { label: "a plain ZIP from a source URL with a trailing newline", sourceArg: (url) => `${url}\n` },
  { label: "a plain ZIP with an empty EOCD lookalike in its comment", zip: { comment: emptyEndRecord } },
  { label: "a ZIP64 archive with an empty EOCD lookalike in its comment", zip: { zip64: true, comment: emptyEndRecord } },
  { label: "a plain ZIP with an out-of-bounds EOCD lookalike in its comment", zip: { comment: outOfBoundsEndRecord } },
];

test.each(importCases)("books imports and merges $label over HTTP Range", async ({ zip, sourceArg }) => {
  const archive = bookArchive(masterDb(), zip);
  const result = await runBooks(archive, { sourceArg });
  if (result.code !== 0) throw new Error(`books exited ${result.code}:\n${result.stderr}`);

  expect(result.tempFiles).toEqual([]);
  expect(result.requests.length).toBeGreaterThan(0);
  expect(result.requests.every(({ range, status }) => range && status === 206)).toBe(true);
  const bytesFetched = result.requests.reduce((total, { bytes }) => total + bytes, 0);
  expect(bytesFetched).toBeGreaterThan(0);
  expect(bytesFetched).toBeLessThan(archive.size);
  const { sourceModified, ...summary } = JSON.parse(result.stdout);
  expect(sourceModified).toBe("2026-07-30T15:42:00.000Z");
  expect(summary).toEqual({
    source: result.source,
    booksBefore: 2,
    booksAfter: 4,
    booksAdded: 2,
    categoriesAdded: 1,
    retainedMissingFromSource: 1,
    bytesFetched,
  });

  expect(result.after.toString().split(/\bexport\b/, 1)[0]).toContain(archiveName);
  expect(result.after.toString().split("\n", 1)[0]).toContain(result.source);
  if (result.catalog instanceof Error) throw result.catalog;
  expect(result.catalog).toEqual({
    CATALOG_SCANNED_AT: "2026-07-30",
    CATALOG_BOOKS: [
      [2, newTitle, 400, 8],
      [5, "كتاب غير موجود في المصدر", 300, 2],
      [10, "كتاب مضاف", 100, 1],
      [20, "عنوان من تراث", 100, 1],
    ],
    CATALOG_CATEGORIES: [
      [1, "تصنيف تراث"],
      [2, "تصنيف محفوظ"],
      [8, "تصنيف جديد"],
    ],
  });
}, 15_000);

test("books ignores an EOCD lookalike whose directory overlaps the record", async () => {
  const data = masterDb();
  const archiveWithoutComment = bookArchive(data);
  const comment = Buffer.from(outOfBoundsEndRecord);
  // Point inside the archive but include the entire lookalike in the claimed directory.
  comment.writeUInt32LE(archiveWithoutComment.size + comment.length - comment.readUInt32LE(12), 16);
  const result = await runBooks(bookArchive(data, { comment }));
  if (result.code !== 0) throw new Error(`books exited ${result.code}:\n${result.stderr}`);
  expect(JSON.parse(result.stdout).booksAdded).toBe(2);
}, 15_000);

type Rejection = {
  name: string;
  archive: () => Blob;
  rangeFault?: RangeFault;
  stderrPattern?: RegExp;
};

const rejections: Rejection[] = [
  {
    name: "the archive has no master.db",
    archive: () => bookArchive(undefined),
  },
  {
    name: "master.db is missing the category table",
    archive: () => bookArchive(masterDb((db) => db.exec("DROP TABLE category"))),
  },
  {
    name: "master.db is missing the hidden column",
    archive: () => bookArchive(masterDb((db) => db.exec("ALTER TABLE book DROP COLUMN hidden"))),
  },
  {
    name: "the server ignores Range and replies with 200",
    archive: () => bookArchive(masterDb()),
    rangeFault: "ignore",
  },
  {
    name: "a later 206 Range reply contains the whole archive",
    archive: () => bookArchive(masterDb()),
    rangeFault: "oversize",
  },
  {
    name: "a later 206 reply reports different range bounds",
    archive: () => bookArchive(masterDb()),
    rangeFault: "wrong bounds",
  },
  {
    name: "a later 206 reply reports a different archive size",
    archive: () => bookArchive(masterDb()),
    rangeFault: "wrong total",
  },
  {
    name: "a later 206 reply has no Content-Range",
    archive: () => bookArchive(masterDb()),
    rangeFault: "missing header",
  },
  {
    name: "a later 206 reply has a different ETag",
    archive: () => bookArchive(masterDb()),
    rangeFault: "different ETag",
  },
  {
    name: "a new book refers to an unknown category",
    archive: () => bookArchive(masterDb((db) => db.exec("UPDATE book SET book_category = 404 WHERE book_id = 10"))),
  },
  {
    name: "two visible new books share one book_id",
    archive: () => bookArchive(masterDb((db) => {
      db.exec("INSERT INTO book VALUES (2, 'كتاب آخر', 8, 400, 0)");
    }, { bookIdPrimaryKey: false })),
  },
  {
    name: "a visible new book has book_category stored as TEXT",
    archive: () => bookArchive(masterDb((db) => {
      db.exec("UPDATE book SET book_category = '8' WHERE book_id = 2");
    }, { bookCategoryType: "" })),
  },
  {
    name: "a visible new book has a non-integer main_author",
    archive: () => bookArchive(masterDb((db) => {
      db.exec("UPDATE book SET main_author = 400.5 WHERE book_id = 2");
    })),
  },
  {
    name: "the master entry's central ZIP64 extra field lacks required values",
    archive: () => bookArchive(masterDb(), { zip64: true, zip64ExtraFault: "short" }),
  },
  ...(["name", "extra", "comment"] as const).map((field) => ({
    name: `the master entry's central ${field} length overruns the directory`,
    // Keep the master record last, so claiming one more byte crosses the directory boundary.
    archive: () => fixtureZip([{ name: masterName, data: masterDb(), centralLengthOverrun: field }]),
  })),
  {
    name: "the master entry has ZIP64 sentinels but no central ZIP64 extra field",
    archive: () => bookArchive(masterDb(), { zip64: true, zip64ExtraFault: "missing" }),
    // Reject the missing ZIP64 values rather than treating the sentinel as a literal size.
    stderrPattern: /zip64/i,
  },
  {
    name: "the master entry's local and central names differ",
    archive: () => bookArchive(masterDb(), { localName: "database/lookup.db" }),
  },
  {
    name: "fetching master.db would exceed the 64 MiB byte cap",
    // With DEFLATE level 0 the valid SQLite file remains larger than the cap on the wire.
    archive: () => bookArchive(masterDb((db) => {
      db.exec("CREATE TABLE padding (data BLOB)");
      db.run("INSERT INTO padding VALUES (zeroblob(?))", [cap]);
    }), { level: 0 }),
  },
];

test.each(rejections)("books leaves the snapshot byte-identical when $name", async ({ archive, rangeFault, stderrPattern }) => {
  const result = await runBooks(archive(), { rangeFault });
  expect(result.code).toBe(1);
  expect(result.after).toEqual(Buffer.from(snapshot));
  expect(result.tempFiles).toEqual([]);
  if (!result.requests.length) throw new Error(`books exited ${result.code} without requesting the source:\n${result.stderr}`);
  if (rangeFault && rangeFault !== "ignore") expect(result.requests.length).toBeGreaterThan(1);
  expect(result.requests.every(({ range, status }) => range && status === (rangeFault === "ignore" ? 200 : 206))).toBe(true);
  expect(result.stderr.trim()).not.toBe("");
  if (stderrPattern) expect(result.stderr).toMatch(stderrPattern);
}, 15_000);

test("books rejects a non-HTTP(S) source without touching the snapshot", async () => {
  const result = await runBooks(bookArchive(masterDb()), { sourceArg: () => "data:application/zip;base64,AA==" });
  expect(result.code).toBe(1);
  expect(result.after).toEqual(Buffer.from(snapshot));
  expect(result.requests).toEqual([]);
  expect(result.stderr.trim()).not.toBe("");
}, 15_000);

test("books appends categories without reordering them and sorts books by id", async () => {
  const archive = bookArchive(masterDb((db) => {
    db.exec("UPDATE category SET category_id = 10 WHERE category_id = 1");
    db.exec("UPDATE book SET book_category = 10 WHERE book_category = 1");
  }));
  const result = await runBooks(archive, { initialCatalog: snapshotWithFirstCategory(10) });
  if (result.code !== 0) throw new Error(`books exited ${result.code}:\n${result.stderr}`);
  if (result.catalog instanceof Error) throw result.catalog;
  expect(result.catalog?.CATALOG_BOOKS.map(([id]: [number, ...unknown[]]) => id)).toEqual([2, 5, 10, 20]);
  expect(result.catalog?.CATALOG_CATEGORIES).toEqual([
    [10, "تصنيف تراث"],
    [2, "تصنيف محفوظ"],
    [8, "تصنيف جديد"],
  ]);
}, 15_000);

test("books ignores an unused category without counting it as added", async () => {
  const archive = bookArchive(masterDb((db) => db.run("INSERT INTO category VALUES (42, '#', 3)")));
  const result = await runBooks(archive);
  if (result.code !== 0) throw new Error(`books exited ${result.code}:\n${result.stderr}`);
  if (result.catalog instanceof Error) throw result.catalog;
  expect(result.catalog?.CATALOG_CATEGORIES).toEqual([
    [1, "تصنيف تراث"],
    [2, "تصنيف محفوظ"],
    [8, "تصنيف جديد"],
  ]);
  expect(JSON.parse(result.stdout).categoriesAdded).toBe(1);
}, 15_000);

test.each(["unrelated", "colliding"] as const)("books preserves a stale temp file on success (%s)", async (staleTemp) => {
  const result = await runBooks(bookArchive(masterDb()), { staleTemp });
  if (result.code !== 0) throw new Error(`books exited ${result.code}:\n${result.stderr}`);
  expect(result.after).not.toEqual(Buffer.from(snapshot));
  expect(result.tempFiles).toEqual([result.preexistingTemp]);
  expect(result.staleAfter).toEqual(staleTempBytes);
}, 15_000);

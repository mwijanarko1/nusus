/**
 * Book catalog import from Shamela's official public database download.
 *
 * The download is a multi-gigabyte zip. Only its index and the small
 * `database/master.db` entry are read, always with HTTP Range requests.
 */
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, inflateRawSync } from "node:zlib";

export const DOWNLOAD_PAGE = "https://shamela.ws/page/download";
const SOURCE_PATTERN = /https:\/\/dev\.shamela\.ws\/downloads\/shamela-database-[\w.-]+\.zip/;
const MASTER_ENTRY = "database/master.db";
const BYTE_CAP = 64 * 1024 * 1024;
const MASTER_SIZE_CAP = 256 * 1024 * 1024;
const TAIL_BYTES = 65_536 + 22 + 20 + 56;
const REQUEST_TIMEOUT_MS = 60_000;
const USER_AGENT = "nusus-catalog-refresh";

export class ImportError extends Error {}

const fail = (message) => {
  throw new ImportError(message);
};

export const discoverSource = async () => {
  const response = await fetch(DOWNLOAD_PAGE, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) fail(`Download page ${DOWNLOAD_PAGE} returned HTTP ${response.status}`);
  const match = SOURCE_PATTERN.exec(await response.text());
  if (!match) fail(`No shamela-database zip link found on ${DOWNLOAD_PAGE}; pass --source <zip-url>`);
  return match[0];
};

const readBounded = async (response, length) => {
  const declared = response.headers.get("content-length");
  if (declared !== null && Number(declared) !== length) {
    await response.body?.cancel();
    fail(`Range reply declares ${declared} bytes, expected ${length}`);
  }
  const chunks = [];
  let received = 0;
  const body = response.body?.getReader();
  if (!body) fail("Range reply has no body");
  for (;;) {
    const { done, value } = await body.read();
    if (done) break;
    received += value.length;
    if (received > length) {
      await body.cancel();
      fail(`Range reply is longer than the ${length} bytes requested`);
    }
    chunks.push(value);
  }
  if (received !== length) fail(`Range reply has ${received} bytes, expected ${length}`);
  return Buffer.concat(chunks);
};

const rangeReader = async (source) => {
  const state = { bytesFetched: 0 };
  let size;
  let revision;
  const request = async (start, length) => {
    const end = start + length - 1;
    const response = await fetch(source, {
      headers: { "user-agent": USER_AGENT, range: `bytes=${start}-${end}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status !== 206) {
      await response.body?.cancel();
      fail(`Source ignored the Range request (HTTP ${response.status}); refusing to download the whole archive`);
    }
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
    const total = range ? Number(range[3]) : 0;
    if (!range || Number(range[1]) !== start || Number(range[2]) !== end || !Number.isSafeInteger(total) || total < 1) {
      await response.body?.cancel();
      fail(`Range reply has an unexpected Content-Range: ${response.headers.get("content-range")}`);
    }
    if (size !== undefined && total !== size) {
      await response.body?.cancel();
      fail("Archive size changed while it was being read");
    }
    const current = `${response.headers.get("etag")}|${response.headers.get("last-modified")}`;
    if (revision !== undefined && current !== revision) {
      await response.body?.cancel();
      fail("Archive changed while it was being read");
    }
    const buffer = await readBounded(response, length);
    state.bytesFetched += length;
    return { buffer, headers: response.headers, total, revision: current };
  };

  // A HEAD request would be cheaper, but on the live host a Range GET sent right after a HEAD
  // is answered with the full file (HTTP 200). A one-byte Range probe gives the size and date.
  const probe = await request(0, 1);
  size = probe.total;
  revision = probe.revision;
  const modified = new Date(probe.headers.get("last-modified") ?? "");
  if (Number.isNaN(modified.getTime())) fail("Source did not report a usable last-modified date");

  const read = async (start, length) => {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 1 || start + length > size) {
      fail("Archive points outside its own bounds");
    }
    if (state.bytesFetched + length > BYTE_CAP) {
      fail(`Fetching ${length} more bytes would exceed the ${BYTE_CAP} byte cap`);
    }
    return (await request(start, length)).buffer;
  };
  return { size, modified, read, state };
};

const readU64 = (buffer, offset) => {
  const value = buffer.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail("Archive value is too large");
  return Number(value);
};

// Reads one end-of-central-directory candidate. Returns undefined when it is not a real end record,
// for example when the bytes sit inside the archive comment.
const readEndRecord = (tail, tailStart, end) => {
  if (end + 22 > tail.length || end + 22 + tail.readUInt16LE(end + 20) !== tail.length) return undefined;
  let count = tail.readUInt16LE(end + 10);
  let size = tail.readUInt32LE(end + 12);
  let offset = tail.readUInt32LE(end + 16);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    const locator = end - 20;
    if (locator < 0 || tail.readUInt32LE(locator) !== 0x07064b50) return undefined;
    const recordStart = readU64(tail, locator + 8) - tailStart;
    if (recordStart < 0 || recordStart + 56 > locator || tail.readUInt32LE(recordStart) !== 0x06064b50) return undefined;
    count = readU64(tail, recordStart + 32);
    size = readU64(tail, recordStart + 40);
    offset = readU64(tail, recordStart + 48);
  }
  if (count < 1 || size < 46 || offset + size > tailStart + end) return undefined;
  return { count, size, offset };
};

const locateDirectory = async (reader) => {
  const tailLength = Math.min(reader.size, TAIL_BYTES);
  const tailStart = reader.size - tailLength;
  const tail = await reader.read(tailStart, tailLength);
  const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  for (let end = tail.lastIndexOf(signature); end >= 0; end = end === 0 ? -1 : tail.lastIndexOf(signature, end - 1)) {
    const record = readEndRecord(tail, tailStart, end);
    if (record) return record;
  }
  fail("Source is not a zip archive (no valid end-of-central-directory record)");
};

const findMasterEntry = (directory, count) => {
  let position = 0;
  for (let index = 0; index < count; index += 1) {
    if (position + 46 > directory.length || directory.readUInt32LE(position) !== 0x02014b50) {
      fail("Central directory is malformed");
    }
    const method = directory.readUInt16LE(position + 10);
    const expectedCrc = directory.readUInt32LE(position + 16);
    let compressedSize = directory.readUInt32LE(position + 20);
    let size = directory.readUInt32LE(position + 24);
    const nameLength = directory.readUInt16LE(position + 28);
    const extraLength = directory.readUInt16LE(position + 30);
    const commentLength = directory.readUInt16LE(position + 32);
    let offset = directory.readUInt32LE(position + 42);
    if (position + 46 + nameLength + extraLength + commentLength > directory.length) {
      fail("Central directory record overruns the directory");
    }
    const name = directory.toString("utf8", position + 46, position + 46 + nameLength);
    if (name === MASTER_ENTRY) {
      const extraStart = position + 46 + nameLength;
      const extraEnd = extraStart + extraLength;
      for (let extra = extraStart; extra + 4 <= extraEnd; ) {
        const id = directory.readUInt16LE(extra);
        const length = directory.readUInt16LE(extra + 2);
        const blockEnd = extra + 4 + length;
        if (blockEnd > extraEnd) fail("Central directory extra field is malformed");
        if (id === 1) {
          let cursor = extra + 4;
          const next = () => {
            if (cursor + 8 > blockEnd) fail("Zip64 extra field is shorter than the sizes it must hold");
            const value = readU64(directory, cursor);
            cursor += 8;
            return value;
          };
          if (size === 0xffffffff) size = next();
          if (compressedSize === 0xffffffff) compressedSize = next();
          if (offset === 0xffffffff) offset = next();
        }
        extra = blockEnd;
      }
      if (size === 0xffffffff || compressedSize === 0xffffffff || offset === 0xffffffff) {
        fail("Zip64 sizes are missing from the central directory entry");
      }
      return { method, expectedCrc, compressedSize, size, offset };
    }
    position += 46 + nameLength + extraLength + commentLength;
  }
  return undefined;
};

const fetchMasterDb = async (reader) => {
  const { count, size, offset } = await locateDirectory(reader);
  if (count < 1 || size < 46) fail("Archive has an empty central directory");
  const directory = await reader.read(offset, size);
  const entry = findMasterEntry(directory, count);
  if (!entry) fail(`Archive has no ${MASTER_ENTRY} entry`);
  if (entry.method !== 0 && entry.method !== 8) fail(`Unsupported compression method ${entry.method} for ${MASTER_ENTRY}`);
  if (entry.size > MASTER_SIZE_CAP) fail(`${MASTER_ENTRY} would expand to ${entry.size} bytes`);

  if (entry.size < 1) fail(`${MASTER_ENTRY} is empty`);
  const headerLength = 30 + MASTER_ENTRY.length;
  const local = await reader.read(entry.offset, headerLength);
  if (local.readUInt32LE(0) !== 0x04034b50) fail("Local file header is malformed");
  if (local.readUInt16LE(26) !== MASTER_ENTRY.length || local.toString("utf8", 30) !== MASTER_ENTRY) {
    fail("Local file header does not match the central directory entry");
  }
  const dataStart = entry.offset + headerLength + local.readUInt16LE(28);
  const packed = await reader.read(dataStart, entry.compressedSize);
  let data = packed;
  if (entry.method === 8) {
    try {
      data = inflateRawSync(packed, { maxOutputLength: entry.size });
    } catch (error) {
      fail(`${MASTER_ENTRY} is not a valid deflate stream: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (data.length !== entry.size) fail(`${MASTER_ENTRY} size does not match the archive index`);
  if (crc32(data) !== entry.expectedCrc) fail(`${MASTER_ENTRY} failed its checksum`);
  return data;
};

const REQUIRED_COLUMNS = {
  book: ["book_id", "book_name", "book_category", "main_author", "hidden"],
  category: ["category_id", "category_name"],
};

const readMaster = (data) => {
  let db;
  try {
    db = Database.deserialize(new Uint8Array(data), { readonly: true });
    for (const [table, columns] of Object.entries(REQUIRED_COLUMNS)) {
      const present = new Set(db.query(`PRAGMA table_info(${table})`).all().map((column) => column.name));
      for (const column of columns) {
        if (!present.has(column)) fail(`${MASTER_ENTRY} is missing ${table}.${column}`);
      }
    }
    return {
      books: db.query("SELECT book_id, book_name, book_category, main_author, hidden FROM book").all(),
      categories: db.query("SELECT category_id, category_name FROM category").all(),
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    fail(`${MASTER_ENTRY} is not a readable SQLite database: ${error instanceof Error ? error.message : error}`);
  } finally {
    db?.close();
  }
};

const isId = (value) => Number.isSafeInteger(value) && value > 0;
const isText = (value) => Object.prototype.toString.call(value) === "[object String]" && value.trim() !== "";

const loadSnapshot = async (path) => {
  let module;
  try {
    module = await import(`${pathToFileURL(path).href}?t=${Date.now()}`);
  } catch (error) {
    fail(`Cannot load existing catalog ${path}: ${error instanceof Error ? error.message : error}`);
  }
  const { CATALOG_BOOKS: books, CATALOG_CATEGORIES: categories } = module;
  if (!Array.isArray(books) || !Array.isArray(categories)) fail(`${path} does not export CATALOG_BOOKS and CATALOG_CATEGORIES`);
  return { books, categories };
};

export const buildCatalogModule = ({ books, categories, source, scannedAt }) => `// Rows from the original Turath snapshot are kept unchanged. Later additions come from the Shamela database download ${source}, dated ${scannedAt}.
export const CATALOG_SCANNED_AT = ${JSON.stringify(scannedAt)};
// Tuple: [book id, Arabic title, author id, category id].
// Keep this compact: source descriptions and PDF metadata are intentionally omitted.

export const CATALOG_BOOKS: readonly [number, string, number, number][] = ${JSON.stringify(books)};

export const CATALOG_CATEGORIES: readonly [number, string][] = ${JSON.stringify(categories)};
`;

export const mergeCatalog = (existing, master) => {
  const bookIds = new Set(existing.books.map(([id]) => id));
  const categoryNames = new Map(existing.categories.map(([id, name]) => [id, name]));
  const sourceBookIds = new Set(master.books.map((book) => book.book_id));
  const sourceCategories = new Map(
    master.categories.filter((row) => isId(row.category_id) && isText(row.category_name)).map((row) => [row.category_id, row.category_name]),
  );

  const addedBooks = [];
  const seen = new Set();
  for (const book of master.books) {
    if (book.hidden !== 0 || bookIds.has(book.book_id)) continue;
    if (!isId(book.book_id) || !isText(book.book_name) || !isId(book.main_author) || !isId(book.book_category)) {
      fail(`New book ${book.book_id} has unusable metadata`);
    }
    if (seen.has(book.book_id)) fail(`Source lists new book ${book.book_id} more than once`);
    seen.add(book.book_id);
    if (!categoryNames.has(book.book_category) && !sourceCategories.has(book.book_category)) {
      fail(`New book ${book.book_id} refers to unknown category ${book.book_category}`);
    }
    addedBooks.push([book.book_id, book.book_name, book.main_author, book.book_category]);
  }
  const addedCategories = [];
  for (const [, , , categoryId] of addedBooks) {
    if (categoryNames.has(categoryId)) continue;
    const name = sourceCategories.get(categoryId);
    categoryNames.set(categoryId, name);
    addedCategories.push([categoryId, name]);
  }
  addedCategories.sort((a, b) => a[0] - b[0]);
  return {
    books: [...existing.books, ...addedBooks].sort((a, b) => a[0] - b[0]),
    categories: [...existing.categories, ...addedCategories],
    booksAdded: addedBooks.length,
    categoriesAdded: addedCategories.length,
    retainedMissingFromSource: existing.books.filter(([id]) => !sourceBookIds.has(id)).length,
  };
};

const canonicalSource = (value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`--source is not a valid URL: ${JSON.stringify(value)}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") fail(`--source must be an http(s) URL, got ${url.protocol}`);
  return url.href;
};

export const importBooks = async ({ source: requested, out }) => {
  const source = canonicalSource(requested);
  const existing = await loadSnapshot(out);
  const reader = await rangeReader(source);
  const master = readMaster(await fetchMasterDb(reader));
  const merged = mergeCatalog(existing, master);
  const scannedAt = reader.modified.toISOString().slice(0, 10);

  const temporary = `${out}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(out), { recursive: true });
    await writeFile(
      temporary,
      buildCatalogModule({ books: merged.books, categories: merged.categories, source, scannedAt }),
      { flag: "wx" },
    );
    await rename(temporary, out);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
  return {
    source,
    sourceModified: reader.modified.toISOString(),
    booksBefore: existing.books.length,
    booksAfter: merged.books.length,
    booksAdded: merged.booksAdded,
    categoriesAdded: merged.categoriesAdded,
    retainedMissingFromSource: merged.retainedMissingFromSource,
    bytesFetched: reader.state.bytesFetched,
  };
};

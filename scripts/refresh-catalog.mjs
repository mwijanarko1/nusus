#!/usr/bin/env bun
/**
 * Official-API-only catalog maintenance.
 *
 *   bun scripts/refresh-catalog.mjs books [--source <zip-url>] [--out <catalog-data.ts>]
 *     Add new books and categories from Shamela's official public database download
 *     (HTTP Range reads of database/master.db only). Existing rows are kept unchanged.
 *
 *   bun scripts/refresh-catalog.mjs authors [--limit N] [--delay-ms 150] [--resume path]
 *     Hydrate author names via GET /author?id=&ver=3 with resume + rate-limit backoff.
 *     Writes progress JSON and regenerates src/turath/catalog-authors.ts from verified rows.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { discoverSource, ImportError, importBooks } from "./shamela-catalog.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const authorsOut = resolve(root, "src/turath/catalog-authors.ts");
const catalogDataPath = resolve(root, "src/turath/catalog-data.ts");
const defaultResume = resolve(root, ".cache/catalog-authors-progress.json");
const baseUrl = "https://api.turath.io/";

const isString = (value) => Object.prototype.toString.call(value) === "[object String]";
const isENOENT = (error) => error instanceof Error && error.code === "ENOENT";
const hasOwn = (record, key) => Object.prototype.hasOwnProperty.call(record, key);

const isPlainRecord = (value) => {
  if (value === null || Array.isArray(value)) return false;
  if (Object.prototype.toString.call(value) !== "[object Object]") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const copyOwnProperties = (target, source) => {
  for (const key of Object.keys(source)) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (descriptor === undefined) continue;
    Object.defineProperty(target, key, {
      value: descriptor.value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  return target;
};

export const usage = () => {
  console.error(`Usage:
  bun scripts/refresh-catalog.mjs books [--source <zip-url>] [--out <catalog-data.ts>]
  bun scripts/refresh-catalog.mjs authors [--limit N] [--delay-ms 150] [--resume path]`);
  process.exit(2);
};

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

export const parseArgs = (argv) => {
  const out = { limit: Infinity, delayMs: 150, resume: defaultResume };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--limit") {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) usage();
      out.limit = Number(value);
    } else if (arg === "--delay-ms") {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) usage();
      out.delayMs = Number(value);
    } else if (arg === "--resume") {
      const value = argv[++i];
      if (value === undefined || value.startsWith("--")) usage();
      out.resume = resolve(value);
    } else usage();
  }
  if (!Number.isFinite(out.delayMs) || out.delayMs < 0) {
    throw new Error("--delay-ms must be a non-negative number");
  }
  if (out.limit !== Infinity && (!Number.isInteger(out.limit) || out.limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }
  return out;
};

export const loadCatalogAuthorIds = async () => {
  const { CATALOG_BOOKS } = await import(pathToFileURL(catalogDataPath).href);
  return [...new Set(CATALOG_BOOKS.map(([, , authorId]) => Number(authorId)))].sort((a, b) => a - b);
};

export const loadExistingAuthors = async () => {
  try {
    const { CATALOG_AUTHORS } = await import(`${pathToFileURL(authorsOut).href}?t=${Date.now()}`);
    const names = {};
    for (const [id, name] of CATALOG_AUTHORS) {
      if (Number.isInteger(id) && id > 0 && isString(name) && name.trim()) {
        names[String(id)] = name;
      }
    }
    return names;
  } catch (error) {
    if (isENOENT(error)) return {};
    // Missing module during first hydrate is fine; other import failures should surface.
    try {
      await readFile(authorsOut);
    } catch (readError) {
      if (isENOENT(readError)) return {};
    }
    throw error;
  }
};

export const loadProgress = async (path) => {
  const existing = await loadExistingAuthors();
  try {
    const raw = JSON.parse(await readFile(path, "utf8"));
    if (!isPlainRecord(raw)) throw new Error("invalid progress file");
    const names = { ...existing };
    if (hasOwn(raw, "names") && isPlainRecord(raw.names)) copyOwnProperties(names, raw.names);
    const completed = new Set([
      ...Object.keys(names).map(Number),
      ...(hasOwn(raw, "completed") && Array.isArray(raw.completed) ? raw.completed.map(Number) : []),
    ]);
    return {
      completed: [...completed],
      names,
      missing: hasOwn(raw, "missing") && Array.isArray(raw.missing) ? raw.missing.map(Number) : [],
      errors: hasOwn(raw, "errors") && isPlainRecord(raw.errors) ? copyOwnProperties({}, raw.errors) : {},
    };
  } catch (error) {
    if (isENOENT(error)) {
      return {
        completed: Object.keys(existing).map(Number),
        names: existing,
        missing: [],
        errors: {},
      };
    }
    throw error;
  }
};

const saveProgress = async (path, progress) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(progress, null, 2)}\n`);
};

/** Keep only catalog-intersected verified names; coverage uses resolved ∩ catalog IDs. */
export const buildAuthorsModule = (names, catalogIds, { missing = 0 } = {}) => {
  const catalogSet = new Set(catalogIds.map(Number));
  const rows = Object.entries(names)
    .map(([id, name]) => [Number(id), String(name)])
    .filter(([id, name]) => catalogSet.has(id) && Number.isInteger(id) && id > 0 && name.trim())
    .sort((a, b) => a[0] - b[0]);
  const resolved = rows.length;
  const requested = catalogIds.length;
  const body = rows.map(([id, name]) => `  [${id}, ${JSON.stringify(name)}],`).join("\n");
  const coverage =
    requested > 0 && resolved + missing >= requested
      ? `// Coverage: ${resolved} verified names for ${requested} known catalog author IDs` +
        (missing ? ` (${missing} official empty/NOT_FOUND, not fabricated).` : ".")
      : `// Partial map - resume with: bun scripts/refresh-catalog.mjs authors`;
  const source = `// Verified author names from official GET /author only.
${coverage}
// Tuple: [author id, Arabic name].

export const CATALOG_AUTHORS: readonly [number, string][] = [
${body}
];
`;
  return { source, resolved, rows };
};

export const clearResolvedError = (errors, authorId, resultId) => {
  const next = { ...errors };
  delete next[String(authorId)];
  if (resultId !== undefined) delete next[String(resultId)];
  return next;
};

const writeAuthorsModule = async (names, catalogIds, options = {}) => {
  const { source, resolved } = buildAuthorsModule(names, catalogIds, options);
  await writeFile(authorsOut, source);
  return resolved;
};

const fetchAuthor = async (authorId, attempt = 0) => {
  const url = new URL("author", baseUrl);
  url.searchParams.set("id", String(authorId));
  url.searchParams.set("ver", "3");
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (response.status === 429 && attempt < 6) {
    const retryAfter = Number(response.headers.get("retry-after"));
    const waitMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 1000 * 2 ** attempt;
    await sleep(waitMs);
    return fetchAuthor(authorId, attempt + 1);
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const body = await response.json();
  if (!isPlainRecord(body) || Object.keys(body).length === 0) {
    return { missing: true };
  }
  if (!hasOwn(body, "id") || !Number.isFinite(body.id) || !hasOwn(body, "name") || !isString(body.name) || !body.name.trim()) {
    throw new Error("invalid author payload");
  }
  return { id: body.id, name: body.name };
};

export const parseBooksArgs = (argv) => {
  const out = { source: undefined, out: catalogDataPath };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if ((arg !== "--source" && arg !== "--out") || value === undefined || value.startsWith("--")) usage();
    if (arg === "--source") out.source = value;
    else out.out = resolve(value);
    i += 1;
  }
  return out;
};

const refreshBooks = async (argv) => {
  const opts = parseBooksArgs(argv);
  try {
    const source = opts.source ?? (await discoverSource());
    console.log(JSON.stringify(await importBooks({ source, out: opts.out })));
  } catch (error) {
    console.error(`Catalog book refresh failed: ${error instanceof Error ? error.message : error}`);
    if (!(error instanceof ImportError)) console.error(String(error instanceof Error ? error.stack : ""));
    process.exit(1);
  }
};

const refreshAuthors = async (argv) => {
  const opts = parseArgs(argv);
  const allIds = await loadCatalogAuthorIds();
  const progress = await loadProgress(opts.resume);
  const done = new Set([...progress.completed, ...progress.missing, ...Object.keys(progress.names).map(Number)]);
  const pending = allIds.filter((id) => !done.has(id)).slice(0, opts.limit === Infinity ? undefined : opts.limit);

  console.error(`Author IDs in catalog: ${allIds.length}`);
  console.error(`Already recorded: ${done.size}; fetching now: ${pending.length}`);

  for (const authorId of pending) {
    try {
      const result = await fetchAuthor(authorId);
      if (result.missing) {
        progress.missing.push(authorId);
        progress.errors = clearResolvedError(progress.errors, authorId);
        console.error(`missing ${authorId}`);
      } else {
        progress.names[String(result.id)] = result.name;
        progress.completed.push(result.id);
        progress.errors = clearResolvedError(progress.errors, authorId, result.id);
        console.error(`ok ${result.id} ${result.name}`);
      }
    } catch (error) {
      progress.errors[String(authorId)] = error instanceof Error ? error.message : String(error);
      console.error(`error ${authorId}: ${progress.errors[String(authorId)]}`);
    }
    await saveProgress(opts.resume, progress);
    if (opts.delayMs) await sleep(opts.delayMs);
  }

  const namedIds = new Set(Object.keys(progress.names).map(Number));
  const resolved = allIds.filter((id) => namedIds.has(id)).length;
  const unresolvedIds = allIds.filter((id) => !namedIds.has(id));
  const missing = [...new Set(progress.missing)].filter((id) => !namedIds.has(id)).sort((a, b) => a - b);
  // Only count errors still unresolved against the catalog.
  const errorIds = Object.keys(progress.errors)
    .map(Number)
    .filter((id) => allIds.includes(id) && !namedIds.has(id) && !missing.includes(id))
    .sort((a, b) => a - b);
  const count = await writeAuthorsModule(progress.names, allIds, {
    missing: missing.length,
  });
  const report = {
    requestedAuthorIds: allIds.length,
    resolvedAuthorNames: resolved,
    unresolvedAuthorIds: unresolvedIds.length,
    officialMissingOrEmpty: missing.length,
    fetchErrors: errorIds.length,
    missingIds: missing,
    errorIds,
    authorsModuleRows: count,
    progressFile: opts.resume,
  };
  console.error(`Wrote ${count} verified authors to ${authorsOut}`);
  console.error(`Progress file: ${opts.resume}`);
  console.error(`Coverage report: ${JSON.stringify(report, null, 2)}`);
  if (unresolvedIds.length) {
    console.error(
      `Residual gap: ${unresolvedIds.length} catalog author IDs lack verified names (official empty/missing or still pending/errors).`,
    );
  }
};

if (import.meta.main) {
  const command = process.argv[2];
  if (command === "books") await refreshBooks(process.argv.slice(3));
  else if (command === "authors") await refreshAuthors(process.argv.slice(3));
  else usage();
}

import { NususError } from "../errors.js";
import type { Author, AuthorSummary, Book, CatalogMetadata, Category, CategorySummary, TurathId } from "../models.js";
import { CATALOG_AUTHORS } from "./catalog-authors.js";
import { CATALOG_BOOKS, CATALOG_CATEGORIES, CATALOG_SCANNED_AT } from "./catalog-data.js";

export type FindBooksOptions = {
  authorIds?: TurathId[];
  categoryIds?: TurathId[];
  limit?: number;
};

export type FindAuthorsOptions = {
  limit?: number;
};

const normalize = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .trim()
    .toLowerCase();

const positiveId = (value: TurathId, name: string): string => {
  const result = String(value);
  if (!/^[1-9]\d*$/.test(result)) throw new NususError("INVALID_ARGUMENT", `${name} must be a positive integer`);
  return result;
};

const positiveLimit = (value: number | undefined, fallback: number): number => {
  const limit = value ?? fallback;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new NususError("INVALID_ARGUMENT", "limit must be a positive integer");
  }
  return limit;
};

const authorNames = new Map(CATALOG_AUTHORS);
const categoryTitles = new Map(CATALOG_CATEGORIES);

export const catalogAuthorSummary = (authorId: number): AuthorSummary => {
  const name = authorNames.get(authorId);
  return { id: String(authorId), ...(name && { name }) };
};

export const catalogCategorySummary = (categoryId: number): CategorySummary => {
  const title = categoryTitles.get(categoryId);
  return { id: String(categoryId), ...(title && { title }) };
};

const uniqueAuthorIds = (() => {
  const ids = new Set<number>();
  for (const [, , authorId] of CATALOG_BOOKS) ids.add(authorId);
  return ids;
})();

const scoreMatch = (candidate: string, needle: string, words: string[]): number => {
  if (candidate === needle) return 0;
  if (candidate.startsWith(needle)) return 1;
  if (candidate.includes(needle)) return 2;
  if (words.length > 1 && words.every((word) => candidate.includes(word))) return 3;
  return -1;
};

type CatalogRow = [id: number, label: string, ...metadata: number[]];

const normalizedLabels = new Map<string, string>();
let arabicCollator: Intl.Collator | undefined;
let normalizeForLookup = normalize;

const normalizedLabel = (label: string): string => {
  let key = normalizedLabels.get(label);
  if (key === undefined) {
    key = normalize(label);
    normalizedLabels.set(label, key);
  }
  return key;
};

const foldSpelling = (value: string): string => value.replace(/ة/g, "ه");

/**
 * "ؤو" is commonly typed with a single waw (مسؤول/مسؤل, الأرنؤوط/الأرنوط). Fold only that pair,
 * before hamza marks are stripped, so other doubled letters stay distinct.
 */
const foldHamzaWaw = (label: string): string =>
  label.normalize("NFC").replace(/\u0624[\u064B-\u065F\u0640]*\u0648/g, "\u0624");

const rankCatalog = <Row extends CatalogRow>(
  rows: readonly Row[],
  needle: string,
  limit: number,
  accepts?: (row: Row) => boolean,
): Row[] => {
  const matches: { row: Row; score: number }[] = [];
  const collect = (query: string, labelKey: (label: string) => string) => {
    const words = query.split(/\s+/);
    for (const row of rows) {
      if (accepts && !accepts(row)) continue;
      const score = query ? scoreMatch(labelKey(row[1]), query, words) : 0;
      if (score >= 0) matches.push({ row, score });
    }
  };

  const labelKey = normalizeForLookup;
  if (needle) normalizeForLookup = normalizedLabel;
  collect(needle, labelKey);
  if (needle && !matches.length && /[هة]/.test(needle)) {
    collect(foldSpelling(needle), (label) => foldSpelling(labelKey(label)));
  }
  if (needle && !matches.length && needle.includes("و")) {
    collect(foldSpelling(needle), (label) =>
      foldSpelling(label.includes("ؤ") ? normalize(foldHamzaWaw(label)) : labelKey(label)));
  }

  if (matches.length > 1) {
    const compare = (arabicCollator ??= new Intl.Collator("ar")).compare;
    matches.sort((a, b) => a.score - b.score || compare(a.row[1], b.row[1]) || a.row[0] - b.row[0]);
  }
  return matches.slice(0, limit).map(({ row }) => row);
};

export const getCatalogMetadata = (): CatalogMetadata => {
  let authorNameCount = 0;
  for (const authorId of uniqueAuthorIds) {
    if (authorNames.has(authorId)) authorNameCount += 1;
  }
  return {
    scannedAt: CATALOG_SCANNED_AT,
    bookCount: CATALOG_BOOKS.length,
    categoryCount: CATALOG_CATEGORIES.length,
    authorIdCount: uniqueAuthorIds.size,
    authorNameCount,
    unresolvedAuthorIdCount: uniqueAuthorIds.size - authorNameCount,
  };
};

export const findCatalogBooks = (query = "", options: FindBooksOptions = {}): Book[] => {
  const needle = normalize(query);
  const authors = options.authorIds?.map((value) => positiveId(value, "author id"));
  const categories = options.categoryIds?.map((value) => positiveId(value, "category id"));
  const authorSet = authors?.length ? new Set(authors) : undefined;
  const categorySet = categories?.length ? new Set(categories) : undefined;
  if (!needle && !authorSet && !categorySet) {
    throw new NususError("INVALID_ARGUMENT", "query must not be empty unless authorIds or categoryIds are set");
  }
  const limit = positiveLimit(options.limit, 20);
  const accepts = authorSet || categorySet
    ? ([, , authorId, categoryId]: typeof CATALOG_BOOKS[number]) =>
      (!authorSet || authorSet.has(String(authorId))) && (!categorySet || categorySet.has(String(categoryId)))
    : undefined;

  return rankCatalog(CATALOG_BOOKS, needle, limit, accepts).map(([bookId, title, authorId, categoryId]) => ({
    provider: "turath",
    id: String(bookId),
    title,
    author: catalogAuthorSummary(authorId),
    category: { id: String(categoryId) },
  }));
};

export const findCatalogAuthors = (query: string, options: FindAuthorsOptions = {}): Author[] => {
  const needle = normalize(query);
  if (!needle) throw new NususError("INVALID_ARGUMENT", "query must not be empty");
  const limit = positiveLimit(options.limit, 20);
  return rankCatalog(CATALOG_AUTHORS, needle, limit).map(([authorId, name]) => ({
    provider: "turath",
    id: String(authorId),
    name,
  }));
};

export const listCatalogCategories = (): Category[] => {
  const counts = new Map<number, number>();
  for (const [, , , categoryId] of CATALOG_BOOKS) counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
  return CATALOG_CATEGORIES.map(([categoryId, title]) => ({
    provider: "turath",
    id: String(categoryId),
    title,
    bookCount: counts.get(categoryId) ?? 0,
  }));
};

export const listCatalogAuthorIds = (): string[] =>
  [...uniqueAuthorIds].sort((a, b) => a - b).map(String);

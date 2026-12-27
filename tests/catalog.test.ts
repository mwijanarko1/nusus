import { describe, expect, test } from "bun:test";
import {
  findCatalogAuthors,
  findCatalogBooks,
  getCatalogMetadata,
  listCatalogCategories,
} from "../src/turath/catalog.js";

describe("catalog metadata and authors", () => {
  test("exposes snapshot metadata from the bundled catalog", () => {
    const meta = getCatalogMetadata();
    // Intentional snapshot canaries: update these constants when refreshing catalog-data.ts / catalog-authors.ts.
    expect(meta.scannedAt).toBe("2026-07-30");
    expect(meta.bookCount).toBe(8593);
    expect(meta.categoryCount).toBe(40);
    expect(meta.authorIdCount).toBe(3179);
    expect(meta.authorNameCount).toBeGreaterThanOrEqual(1);
    expect(meta.unresolvedAuthorIdCount).toBe(meta.authorIdCount - meta.authorNameCount);
    expect(meta.unresolvedAuthorIdCount).toBeGreaterThanOrEqual(0);
    expect(listCatalogCategories()).toHaveLength(meta.categoryCount);
  });

  test("reports verified author coverage and keeps unresolved authors unnamed", () => {
    const meta = getCatalogMetadata();
    expect(meta.authorNameCount + meta.unresolvedAuthorIdCount).toBe(meta.authorIdCount);
    expect(meta.authorNameCount).toBeLessThanOrEqual(meta.authorIdCount);
    expect(meta.authorIdCount).toBe(3179);
    expect(meta.authorNameCount).toBe(3176);
    expect(meta.unresolvedAuthorIdCount).toBe(3);
    // Official GET /author returned no name for these three IDs.
    for (const id of [3188, 3189, 3190]) {
      const [book] = findCatalogBooks("", { authorIds: [id], limit: 1 });
      expect(book?.author).toStrictEqual({ id: String(id) });
    }
  });

  test("findAuthors matches verified offline author names", () => {
    const authors = findCatalogAuthors("النووي");
    expect(authors[0]).toMatchObject({ id: "44", name: "النووي", provider: "turath" });
  });

  test("findBooks hydrates author names from the offline map when available", () => {
    const books = findCatalogBooks("الأربعون النووية");
    const withAuthor = books.find((book) => book.author?.id === "44");
    expect(withAuthor?.author?.name).toBe("النووي");
  });

  test("offline discovery falls back to ta marbuta spelling only when stricter matches are absent", () => {
    expect(findCatalogBooks("الاربعون النوويه")).toEqual(findCatalogBooks("الأربعون النووية"));
    expect(findCatalogAuthors("ابن تيميه")).toEqual(findCatalogAuthors("ابن تيمية"));
    expect(findCatalogAuthors("ابن تيمية").map(({ id }) => id)).toEqual(["54"]);
    expect(findCatalogBooks("الاربعون النوويه", { authorIds: [1] })).toEqual([]);
  });

  test("findBooks supports author/category filters without a title query", () => {
    const byAuthor = findCatalogBooks("", { authorIds: [44], limit: 5 });
    expect(byAuthor.length).toBeGreaterThan(0);
    expect(byAuthor.every((book) => book.author?.id === "44")).toBe(true);

    const byCategory = findCatalogBooks("", { categoryIds: [15], limit: 3 });
    expect(byCategory).toHaveLength(3);
    expect(byCategory.every((book) => book.category?.id === "15")).toBe(true);

    const combined = findCatalogBooks("", { authorIds: [214], categoryIds: [15], limit: 5 });
    expect(combined.length).toBeGreaterThan(0);
    expect(combined.every((book) => book.author?.id === "214" && book.category?.id === "15")).toBe(true);
  });

  test("findBooks rejects empty query without filters", () => {
    expect(() => findCatalogBooks("")).toThrow(/query must not be empty/);
    expect(() => findCatalogBooks("   ")).toThrow(/query must not be empty/);
  });
});

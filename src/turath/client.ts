import {
  findCatalogAuthors,
  findCatalogBooks,
  getCatalogMetadata,
  listCatalogCategories,
} from "./catalog.js";
import { createLiveClient, type TurathClientOptions } from "./live.js";

export type {
  ContextOptions,
  RequestOptions,
  RetrieveOptions,
  TurathClientOptions,
  TurathSearchOptions,
} from "./live.js";

/** Live client plus the synchronous offline catalog. */
export const createTurathClient = (options: TurathClientOptions = {}) => {
  const { planRetrieve: _planRetrieve, ...live } = createLiveClient(options);
  return {
    findBooks: findCatalogBooks,
    findAuthors: findCatalogAuthors,
    listCategories: listCatalogCategories,
    getCatalogMetadata,
    ...live,
  };
};

export type TurathClient = ReturnType<typeof createTurathClient>;

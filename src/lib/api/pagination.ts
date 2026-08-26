export type OffsetPage<T> = {
  items: T[];
  count: number;
  limit: number;
  offset: number;
};

export class PaginationInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaginationInvariantError";
  }
}

export async function collectAllOffsetPages<T>({
  pageSize,
  maxPages,
  fetchPage,
  itemKey,
}: {
  pageSize: number;
  maxPages: number;
  fetchPage: (pagination: { limit: number; offset: number }) => Promise<OffsetPage<T>>;
  itemKey: (item: T) => string | number;
}): Promise<T[]> {
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) {
    throw new PaginationInvariantError("Pagination page size must be a positive integer.");
  }
  if (!Number.isSafeInteger(maxPages) || maxPages <= 0) {
    throw new PaginationInvariantError("Pagination page limit must be a positive integer.");
  }

  const items: T[] = [];
  const seenKeys = new Set<string | number>();
  let offset = 0;
  let expectedCount = 0;

  for (let pageNumber = 0; pageNumber < maxPages; pageNumber += 1) {
    const page = await fetchPage({ limit: pageSize, offset });

    if (
      !Array.isArray(page.items) ||
      !Number.isSafeInteger(page.count) ||
      page.count < 0 ||
      !Number.isSafeInteger(page.limit) ||
      page.limit <= 0 ||
      !Number.isSafeInteger(page.offset) ||
      page.offset !== offset
    ) {
      throw new PaginationInvariantError("The opportunity catalog returned invalid pagination metadata.");
    }

    if (page.items.length > page.limit || page.offset + page.items.length > page.count) {
      throw new PaginationInvariantError("The opportunity catalog returned an inconsistent page.");
    }

    expectedCount = Math.max(expectedCount, page.count);

    if (page.items.length === 0) {
      if (offset >= expectedCount) return items;
      throw new PaginationInvariantError("The opportunity catalog stopped before all records were loaded.");
    }

    for (const item of page.items) {
      const key = itemKey(item);
      if (seenKeys.has(key)) {
        throw new PaginationInvariantError("The opportunity catalog repeated a record while paginating.");
      }
      seenKeys.add(key);
      items.push(item);
    }

    offset += page.items.length;
    if (offset >= expectedCount) return items;
  }

  throw new PaginationInvariantError("The opportunity catalog exceeded the pagination safety limit.");
}

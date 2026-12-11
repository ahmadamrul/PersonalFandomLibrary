export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// Parse ?page= & ?limit= from a Fastify query object. Invalid, missing or
// out-of-range values fall back to the defaults; limit is capped at 100.
export function parsePagination(query: unknown): PaginationParams {
  const q = (query ?? {}) as Record<string, unknown>;
  const rawPage = Number(q.page);
  const rawLimit = Number(q.limit);
  const page =
    Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : DEFAULT_PAGE;
  let limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : DEFAULT_LIMIT;
  if (limit > MAX_LIMIT) limit = MAX_LIMIT;
  return { page, limit };
}

export function paginatedResponse<T>(
  items: T[],
  total: number,
  page: number,
  limit: number,
): PaginatedResponse<T> {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return { items, total, page, limit, totalPages };
}

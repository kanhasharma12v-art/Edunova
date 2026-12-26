export interface PaginationParams {
  page: number;
  limit: number;
  offset: number;
  requested: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export function parsePagination(query: Record<string, unknown>, defaultLimit = 20, maxLimit = 100): PaginationParams {
  const hasPage = query.page !== undefined && query.page !== '';
  const hasLimit = query.limit !== undefined && query.limit !== '';
  const rawPage = Number(query.page);
  const rawLimit = Number(query.limit);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(maxLimit, Math.floor(rawLimit)) : defaultLimit;
  return {
    page,
    limit,
    offset: (page - 1) * limit,
    requested: hasPage || hasLimit,
  };
}

export function paginateArray<T>(source: T[], params: PaginationParams): PaginatedResult<T> {
  const total = source.length;
  const totalPages = Math.max(1, Math.ceil(total / params.limit));
  const safePage = Math.min(params.page, totalPages);
  const start = (safePage - 1) * params.limit;
  const items = source.slice(start, start + params.limit);
  return {
    items,
    pagination: {
      page: safePage,
      limit: params.limit,
      total,
      totalPages,
      hasMore: safePage < totalPages,
    },
  };
}

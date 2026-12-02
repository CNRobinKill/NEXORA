import { z } from 'zod';

/** Pagination envelope (design §2): `{ list, total, page, pageSize }`. */
export interface Paginated<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function paginated<T>(list: T[], total: number, page: number, pageSize: number): Paginated<T> {
  return { list, total, page, pageSize };
}

/** Standard list-query parameters shared by master-data endpoints. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  keyword: z.string().trim().optional(),
  status: z.string().trim().optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

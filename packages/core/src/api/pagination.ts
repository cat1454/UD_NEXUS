import { z } from "zod";

// Quy ước phân trang (Tab 2 mục 2.1): page bắt đầu từ 1, size mặc định 20, tối đa 100;
// vượt giới hạn trả 400 VALIDATION_ERROR. Luồng tin nhắn dùng con trỏ (before, size).

export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;
/** Chặn trên số trang để skip = (page - 1) * size không vượt số nguyên an toàn hay làm Prisma lỗi 500. */
export const PAGE_MAX = 10_000;

// Query string luôn là chuỗi; chỉ nhận số nguyên dương viết bằng chữ số để "" hay "1e2" không lọt qua.
const positiveIntFromQuery = z
  .union([z.number(), z.string().regex(/^\d+$/, "Phải là số nguyên dương.")])
  .pipe(z.coerce.number<string | number>().int().min(1));

const pageSize = positiveIntFromQuery
  .pipe(z.number().max(PAGE_SIZE_MAX))
  .default(PAGE_SIZE_DEFAULT)
  .meta({ description: `Số mục mỗi trang (1–${PAGE_SIZE_MAX}).`, example: PAGE_SIZE_DEFAULT });

export const pageQuerySchema = z.object({
  page: positiveIntFromQuery
    .pipe(z.number().max(PAGE_MAX))
    .default(1)
    .meta({ description: `Số trang, bắt đầu từ 1 (tối đa ${PAGE_MAX}).`, example: 1 }),
  size: pageSize,
});

export type PageQuery = z.output<typeof pageQuerySchema>;

export const pageMetaSchema = z
  .object({
    page: z.number().int().min(1),
    size: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  })
  .meta({ id: "PageMeta", description: "Thông tin phân trang của endpoint danh sách." });

export type PageMeta = z.output<typeof pageMetaSchema>;

export function pageMeta(query: PageQuery, total: number): PageMeta {
  return { page: query.page, size: query.size, total, totalPages: Math.ceil(total / query.size) };
}

/** Đổi page/size sang skip/take của Prisma. */
export function toSkipTake(query: PageQuery): { skip: number; take: number } {
  return { skip: (query.page - 1) * query.size, take: query.size };
}

/** Lược đồ response danh sách `{ data: [...], meta }`. */
export function paginatedSchema<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), meta: pageMetaSchema });
}

export const cursorQuerySchema = z.object({
  before: z
    .string()
    .min(1)
    .optional()
    .meta({ description: "Con trỏ lấy từ nextCursor của trang trước; bỏ trống để lấy mới nhất." }),
  size: pageSize,
});

export type CursorQuery = z.output<typeof cursorQuerySchema>;

/** Lược đồ response phân trang con trỏ `{ data: [...], nextCursor }`; nextCursor null ở trang cuối. */
export function cursorPageSchema<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}

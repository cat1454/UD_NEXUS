import { z } from "zod";

// Quy ước phân trang (Tab 2 mục 2.1): page bắt đầu từ 1, size mặc định 20, tối đa 100;
// vượt giới hạn trả 400 VALIDATION_ERROR. Luồng tin nhắn dùng con trỏ (before, size).

export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;
/** Chặn trên số trang để skip = (page - 1) * size không vượt số nguyên an toàn hay làm Prisma lỗi 500. */
export const PAGE_MAX = 10_000;

const CURSOR_MAX_LENGTH = 256;

type JsonSchema = Record<string, unknown>;

/**
 * Ghi đè tài liệu OpenAPI (cơ chế `override` của zod-openapi). Lược đồ nhận cả số lẫn chuỗi chữ số
 * vì query string luôn là chuỗi, nên phía input sinh ra `anyOf [number, string]`; tài liệu cần ghi
 * đúng hợp đồng là số nguyên có biên.
 */
function integerDoc(minimum: number, maximum: number) {
  return ({ jsonSchema }: { jsonSchema: JsonSchema }) => {
    delete jsonSchema.anyOf;
    Object.assign(jsonSchema, { type: "integer", minimum, maximum });
  };
}

// Query string luôn là chuỗi; chỉ nhận số nguyên dương viết bằng chữ số để "" hay "1e2" không lọt qua.
const positiveIntFromQuery = z
  .union([z.number(), z.string().regex(/^\d+$/, "Phải là số nguyên dương.")])
  .pipe(z.coerce.number<string | number>().int().min(1));

const pageSize = positiveIntFromQuery
  .pipe(z.number().max(PAGE_SIZE_MAX))
  .default(PAGE_SIZE_DEFAULT)
  .meta({
    description: `Số mục mỗi trang (1–${PAGE_SIZE_MAX}).`,
    example: PAGE_SIZE_DEFAULT,
    override: integerDoc(1, PAGE_SIZE_MAX),
  });

export const pageQuerySchema = z.object({
  page: positiveIntFromQuery
    .pipe(z.number().max(PAGE_MAX))
    .default(1)
    .meta({
      description: `Số trang, bắt đầu từ 1 (tối đa ${PAGE_MAX}).`,
      example: 1,
      override: integerDoc(1, PAGE_MAX),
    }),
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
    .trim()
    .min(1)
    .max(CURSOR_MAX_LENGTH)
    .optional()
    .meta({ description: "Con trỏ lấy từ nextCursor của trang trước; bỏ trống để lấy mới nhất." }),
  size: pageSize,
});

export type CursorQuery = z.output<typeof cursorQuerySchema>;

/** Lược đồ response phân trang con trỏ `{ data: [...], nextCursor }`; nextCursor null ở trang cuối. */
export function cursorPageSchema<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}

/**
 * Tham số query nhận nhiều giá trị (`?tag=a&tag=b`). `apiRoute` giữ tham số xuất hiện một lần ở dạng
 * chuỗi, nên lược đồ phải nhận cả một giá trị lẫn mảng rồi chuẩn hóa thành mảng; dùng helper này thay
 * cho `z.array(...)` để `?tag=a` không bị 400.
 */
export function queryArray<T extends z.ZodType>(item: T) {
  return z
    .union([z.array(item), item])
    .transform((value): z.output<T>[] =>
      Array.isArray(value) ? (value as z.output<T>[]) : [value as z.output<T>],
    )
    .meta({
      override: ({ jsonSchema }: { jsonSchema: JsonSchema }) => {
        const [arraySchema] = (jsonSchema.anyOf ?? []) as JsonSchema[];
        delete jsonSchema.anyOf;
        Object.assign(jsonSchema, { type: "array", items: arraySchema?.items ?? {} });
      },
    });
}

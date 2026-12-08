import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  PAGE_MAX,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  cursorPageSchema,
  cursorQuerySchema,
  queryArray,
  pageMeta,
  pageQuerySchema,
  paginatedSchema,
  toSkipTake,
} from "./pagination";

describe("pageQuerySchema", () => {
  it("mặc định page 1, size 20", () => {
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, size: PAGE_SIZE_DEFAULT });
  });

  it("đổi chuỗi query sang số", () => {
    expect(pageQuerySchema.parse({ page: "3", size: "50" })).toEqual({ page: 3, size: 50 });
  });

  it.each([
    ["page 0", { page: "0" }],
    ["page âm", { page: "-1" }],
    ["page thập phân", { page: "1.5" }],
    ["page không phải số", { page: "abc" }],
    ["page rỗng", { page: "" }],
    ["page vượt tối đa", { page: String(PAGE_MAX + 1) }],
    ["page vượt số nguyên an toàn", { page: "9007199254740993" }],
    ["size 0", { size: "0" }],
    ["size vượt tối đa", { size: String(PAGE_SIZE_MAX + 1) }],
  ])("từ chối %s", (_name, input) => {
    expect(pageQuerySchema.safeParse(input).success).toBe(false);
  });

  it("chấp nhận page tối đa và skip vẫn là số nguyên an toàn", () => {
    const query = pageQuerySchema.parse({ page: String(PAGE_MAX), size: String(PAGE_SIZE_MAX) });
    expect(Number.isSafeInteger(toSkipTake(query).skip)).toBe(true);
  });

  it("chấp nhận size tối đa", () => {
    expect(pageQuerySchema.parse({ size: String(PAGE_SIZE_MAX) }).size).toBe(PAGE_SIZE_MAX);
  });
});

describe("pageMeta", () => {
  it("tính tổng số trang làm tròn lên", () => {
    expect(pageMeta({ page: 2, size: 20 }, 41)).toEqual({
      page: 2,
      size: 20,
      total: 41,
      totalPages: 3,
    });
  });

  it("trả 0 trang khi không có dữ liệu", () => {
    expect(pageMeta({ page: 1, size: 20 }, 0).totalPages).toBe(0);
  });
});

describe("toSkipTake", () => {
  it("đổi page/size sang skip/take cho Prisma", () => {
    expect(toSkipTake({ page: 1, size: 20 })).toEqual({ skip: 0, take: 20 });
    expect(toSkipTake({ page: 3, size: 10 })).toEqual({ skip: 20, take: 10 });
  });
});

describe("paginatedSchema", () => {
  it("bọc danh sách theo dạng { data, meta }", () => {
    const schema = paginatedSchema(z.object({ id: z.string() }));
    const value = { data: [{ id: "a" }], meta: pageMeta({ page: 1, size: 20 }, 1) };

    expect(schema.parse(value)).toEqual(value);
    expect(schema.safeParse({ data: [{ id: "a" }] }).success).toBe(false);
  });
});

describe("phân trang con trỏ cho luồng tin nhắn", () => {
  it("before tùy chọn, size mặc định 20", () => {
    expect(cursorQuerySchema.parse({})).toEqual({ size: PAGE_SIZE_DEFAULT });
    expect(cursorQuerySchema.parse({ before: "abc", size: "5" })).toEqual({
      before: "abc",
      size: 5,
    });
  });

  it("từ chối before rỗng, chỉ có khoảng trắng, quá dài và size vượt tối đa", () => {
    expect(cursorQuerySchema.safeParse({ before: "" }).success).toBe(false);
    expect(cursorQuerySchema.safeParse({ before: "   " }).success).toBe(false);
    expect(cursorQuerySchema.safeParse({ before: "a".repeat(257) }).success).toBe(false);
    expect(cursorQuerySchema.safeParse({ size: "101" }).success).toBe(false);
  });

  it("trả { data, nextCursor } với nextCursor null ở trang cuối", () => {
    const schema = cursorPageSchema(z.string());
    expect(schema.parse({ data: ["x"], nextCursor: null })).toEqual({
      data: ["x"],
      nextCursor: null,
    });
  });
});

describe("queryArray", () => {
  const schema = queryArray(z.string().min(1));

  it("chuẩn hóa một giá trị thành mảng", () => {
    expect(schema.parse("a")).toEqual(["a"]);
    expect(schema.parse(["a", "b"])).toEqual(["a", "b"]);
  });

  it("vẫn kiểm từng phần tử", () => {
    expect(schema.safeParse("").success).toBe(false);
    expect(schema.safeParse(["a", ""]).success).toBe(false);
  });
});

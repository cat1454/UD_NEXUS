import { describe, expect, it } from "vitest";

import {
  choiceParam,
  pageParam,
  parseChoiceParam,
  parseIdParam,
  parsePageParam,
} from "./url-params";

const STATUSES = ["PENDING", "APPROVED", ""] as const;

describe("tham số bộ lọc trên đường dẫn", () => {
  it.each(["", "0", "-2", "abc", "1.5", "99999", "2 "])("số trang %j về trang 1", (value) => {
    expect(parsePageParam(value)).toBe(1);
  });

  it("giữ số trang hợp lệ và không ghi trang 1", () => {
    expect(parsePageParam("12")).toBe(12);
    expect(pageParam(12)).toBe("12");
    expect(pageParam(1)).toBe("");
  });

  it("đọc lại đúng mọi giá trị đã ghi, kể cả tất cả", () => {
    for (const status of STATUSES) {
      expect(parseChoiceParam(choiceParam(status, "PENDING"), STATUSES, "PENDING")).toBe(status);
    }
  });

  it("bỏ tham số khi đang ở giá trị mặc định", () => {
    expect(choiceParam("PENDING", "PENDING")).toBe("");
    expect(choiceParam("", "")).toBe("");
  });

  it("giá trị lạ thì dùng mặc định", () => {
    expect(parseChoiceParam("<script>", STATUSES, "PENDING")).toBe("PENDING");
  });

  it("chỉ nhận mã định danh đúng định dạng", () => {
    const id = "0195b8a0-0000-7000-8000-000000000001";
    expect(parseIdParam(id)).toBe(id);
    expect(parseIdParam("1 or 1=1")).toBe("");
  });
});

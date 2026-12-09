import { describe, expect, it } from "vitest";

import { DEFAULT_RETURN_TO, sanitizeReturnTo } from "./return-to";

describe("sanitizeReturnTo (chống Open Redirect)", () => {
  it("giữ đường dẫn tương đối nội bộ kèm query và fragment", () => {
    expect(sanitizeReturnTo("/competitions/abc?tab=rules#vong-1")).toBe(
      "/competitions/abc?tab=rules#vong-1",
    );
  });

  it("chuẩn hóa dot-segment vô hại", () => {
    expect(sanitizeReturnTo("/teams/../competitions")).toBe("/competitions");
  });

  it("về trang chủ khi bỏ trống", () => {
    expect(sanitizeReturnTo(undefined)).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("")).toBe(DEFAULT_RETURN_TO);
  });

  it.each([
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "competitions",
    "/%0d%0aSet-Cookie:x=1",
    "/a\nb",
    `/${"a".repeat(2049)}`,
    // Sau khi chuẩn hóa dot-segment thành //evil.example (trình duyệt hiểu là host khác).
    "/.//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/%2E%2E//evil.example",
  ])("từ chối %s", (raw) => {
    expect(sanitizeReturnTo(raw)).toBe(DEFAULT_RETURN_TO);
  });

  it("không cho quay lại luồng đăng nhập OIDC để tránh vòng lặp", () => {
    expect(sanitizeReturnTo("/api/v1/auth/oidc/google/start")).toBe(DEFAULT_RETURN_TO);
  });
});

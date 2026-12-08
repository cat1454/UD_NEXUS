import { describe, expect, it } from "vitest";

import { CORRELATION_ID_HEADER, resolveCorrelationId } from "./correlation";

const generate = () => "generated-id";

describe("resolveCorrelationId", () => {
  it("dùng tên header X-Correlation-Id viết thường", () => {
    expect(CORRELATION_ID_HEADER).toBe("x-correlation-id");
  });

  it("giữ mã hợp lệ do client hoặc Reverse Proxy gửi", () => {
    const id = "0b7c1f7e-3c55-4d0e-9f53-6a4c0e2f9d11";
    expect(resolveCorrelationId(id, generate)).toBe(id);
  });

  it("cắt khoảng trắng hai đầu", () => {
    expect(resolveCorrelationId("  req_12345678  ", generate)).toBe("req_12345678");
  });

  it.each([
    ["thiếu header", null],
    ["chuỗi rỗng", ""],
    ["quá ngắn", "abc"],
    ["quá dài", "a".repeat(129)],
    ["có ký tự xuống dòng (chèn log)", "abcdefgh\nlevel=error"],
    ["có dấu cách", "abcd efgh"],
    ["có ký tự HTML", "<script>alert(1)</script>"],
  ])("sinh mã mới khi %s", (_name, input) => {
    expect(resolveCorrelationId(input, generate)).toBe("generated-id");
  });

  it("mặc định sinh UUID", () => {
    expect(resolveCorrelationId(null)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });
});

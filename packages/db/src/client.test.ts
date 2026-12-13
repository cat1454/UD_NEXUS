import { describe, expect, it } from "vitest";

import { resolvePgConnection } from "./client";

describe("resolvePgConnection", () => {
  it("bỏ ?schema= khỏi URL và đặt search_path cùng schema cho raw SQL", () => {
    const config = resolvePgConnection(
      "postgresql://u:p@localhost:5432/db?schema=it_ab12&sslmode=disable",
    );

    expect(config).toEqual({
      connectionString: "postgresql://u:p@localhost:5432/db?sslmode=disable",
      options: '-c search_path="it_ab12"',
      schema: "it_ab12",
    });
  });

  it("không đặt search_path khi URL không có schema", () => {
    const config = resolvePgConnection("postgresql://u:p@localhost:5432/db");

    expect(config).toEqual({ connectionString: "postgresql://u:p@localhost:5432/db" });
  });

  it.each(['it"x', "it x", "it;drop", "1abc", "", "a".repeat(64)])(
    "từ chối tên schema không an toàn %j",
    (schema) => {
      const url = `postgresql://u:p@localhost:5432/db?schema=${encodeURIComponent(schema)}`;

      expect(() => resolvePgConnection(url)).toThrow(/schema trong DATABASE_URL không hợp lệ/);
    },
  );

  it("không đưa mật khẩu vào lỗi khi URL sai", () => {
    expect(() => resolvePgConnection("not a url secret-pass")).toThrow(
      /^DATABASE_URL không phải URL hợp lệ/,
    );
    expect(() => resolvePgConnection("not a url secret-pass")).not.toThrow(/secret-pass/);
  });
});

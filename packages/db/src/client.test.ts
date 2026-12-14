import { describe, expect, it } from "vitest";

import { resolvePgConnection } from "./client";

describe("resolvePgConnection", () => {
  it("bỏ ?schema= khỏi URL và đặt search_path cùng schema cho raw SQL", () => {
    const config = resolvePgConnection(
      "postgresql://u:p@localhost:5432/db?schema=it_ab12&sslmode=disable",
      {},
    );

    expect(config).toEqual({
      connectionString: "postgresql://u:p@localhost:5432/db?sslmode=disable",
      options: '-c search_path="it_ab12"',
      schema: "it_ab12",
    });
  });

  it("gộp options của URL với search_path và gỡ options khỏi URL", () => {
    const options = encodeURIComponent("-c statement_timeout=2500");

    const config = resolvePgConnection(
      `postgresql://u:p@localhost:5432/db?schema=it_ab12&options=${options}`,
      { PGOPTIONS: "-c lock_timeout=900" },
    );

    expect(config).toEqual({
      connectionString: "postgresql://u:p@localhost:5432/db",
      options: '-c statement_timeout=2500 -c search_path="it_ab12"',
      schema: "it_ab12",
    });
  });

  it("gộp PGOPTIONS với search_path khi URL không có options", () => {
    const config = resolvePgConnection("postgresql://u:p@localhost:5432/db?schema=it_ab12", {
      PGOPTIONS: " -c statement_timeout=2500 ",
    });

    expect(config.options).toBe('-c statement_timeout=2500 -c search_path="it_ab12"');
  });

  it("giữ nguyên options trong URL khi không có schema", () => {
    const url = "postgresql://u:p@localhost:5432/db?options=-c%20statement_timeout%3D2500";

    expect(resolvePgConnection(url, { PGOPTIONS: "-c lock_timeout=900" })).toEqual({
      connectionString: url,
    });
  });

  it("không đặt search_path khi URL không có schema", () => {
    const config = resolvePgConnection("postgresql://u:p@localhost:5432/db", {});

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

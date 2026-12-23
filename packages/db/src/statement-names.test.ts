import { describe, expect, it } from "vitest";

import { createStatementNamer } from "./statement-names";

describe("createStatementNamer", () => {
  it("cùng câu lệnh luôn cùng tên, câu khác nhau khác tên", () => {
    const nameOf = createStatementNamer();

    const first = nameOf({ sql: "SELECT 1" });
    const second = nameOf({ sql: "SELECT 2" });

    expect(first).not.toBe("");
    expect(second).not.toBe(first);
    expect(nameOf({ sql: "SELECT 1" })).toBe(first);
  });

  it("quá giới hạn thì câu mới không được chuẩn bị, câu đã có tên vẫn giữ", () => {
    const nameOf = createStatementNamer(1);
    const first = nameOf({ sql: "SELECT 1" });

    expect(nameOf({ sql: "SELECT 2" })).toBe("");
    expect(nameOf({ sql: "SELECT 1" })).toBe(first);
  });
});

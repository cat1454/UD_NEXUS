import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { readDatabaseUrl } from "./config";

// Test của readRedisUrl nằm ở packages/core/src/env.test.ts.
describe("readDatabaseUrl", () => {
  it("trả URL đã bỏ khoảng trắng", () => {
    expect(readDatabaseUrl({ DATABASE_URL: " postgresql://u:p@db:5432/x " })).toBe(
      "postgresql://u:p@db:5432/x",
    );
  });

  it.each([
    ["thiếu biến", {}],
    ["chuỗi rỗng", { DATABASE_URL: "   " }],
  ])("%s thì báo ConfigError kèm cách khắc phục", (_name, env) => {
    expect(() => readDatabaseUrl(env)).toThrow(ConfigError);
  });
});

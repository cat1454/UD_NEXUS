import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Endpoint } from "./endpoint";
import { apiEndpoints } from "./endpoints";

const FEATURE_LIST_IMPORT = /^@\/lib\/[a-z0-9-]+\/api-endpoints$/;
const ALLOWED_IMPORTS = new Set(["zod", "./endpoint"]);

function isEndpoint(value: unknown): value is Endpoint {
  return (
    typeof value === "object" &&
    value !== null &&
    "method" in value &&
    "path" in value &&
    "response" in value
  );
}

describe("danh mục endpoint", () => {
  it("chứa mọi endpoint đã khai báo trong lib", () => {
    const modules = import.meta.glob<Record<string, unknown>>(
      ["../**/*endpoint.ts", "../**/*endpoints.ts", "../**/*contract.ts"],
      { eager: true },
    );
    const registered = new Set<unknown>(apiEndpoints);

    const declared = Object.entries(modules).flatMap(([file, exports]) =>
      Object.entries(exports)
        .filter(([, value]) => isEndpoint(value))
        .map(([name, value]) => ({ name: `${file} · ${name}`, value })),
    );
    const missing = declared.filter(({ value }) => !registered.has(value)).map(({ name }) => name);

    expect(declared.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it("chỉ gộp danh sách của từng tính năng, không import endpoint lẻ", () => {
    const source = readFileSync(new URL("./endpoints.ts", import.meta.url), "utf8");
    const imports = [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1] ?? "");

    const stray = imports.filter(
      (path) => !ALLOWED_IMPORTS.has(path) && !FEATURE_LIST_IMPORT.test(path),
    );

    expect(stray).toEqual([]);
  });
});

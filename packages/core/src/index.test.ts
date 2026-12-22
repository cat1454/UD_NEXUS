import { existsSync, readFileSync, readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";

const SRC = new URL("./", import.meta.url);
const SHARED_FILES = ["./env", "./health"];

const groups = readdirSync(SRC, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

describe("cửa vào của @ud-nexus/core", () => {
  it("chỉ gộp cửa vào của từng nhóm, không liệt kê từng tệp", () => {
    const source = readFileSync(new URL("index.ts", SRC), "utf8");
    const targets = [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1]).sort();

    expect(targets).toEqual([...SHARED_FILES, ...groups.map((group) => `./${group}`)].sort());
  });

  it("mỗi nhóm có index.ts và đường dẫn con trong package.json", () => {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", SRC), "utf8")) as {
      exports: Record<string, string>;
    };

    const missing = groups.filter(
      (group) =>
        !existsSync(new URL(`${group}/index.ts`, SRC)) ||
        manifest.exports[`./${group}`] !== `./src/${group}/index.ts`,
    );

    expect(missing).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

const PAGE_TITLE = /\btitle:\s*(["'`])(.*?)\1/g;

/** Tên khai báo trong `metadata` của từng trang; khung gốc tự thêm " · UD_NEXUS" vào sau. */
function readPageTitles(sources: Readonly<Record<string, string>>) {
  return Object.entries(sources).flatMap(([file, code]) =>
    [...code.matchAll(PAGE_TITLE)].map(([, , title = ""]) => ({ file, title })),
  );
}

describe("tên trang trên thẻ trình duyệt", () => {
  const titles = readPageTitles(
    import.meta.glob<string>("./**/page.tsx", { query: "?raw", import: "default", eager: true }),
  );

  it("đọc được tên của các trang", () => {
    expect(titles.length).toBeGreaterThan(20);
  });

  it("không tự ghi UD_NEXUS, vì khung gốc đã thêm sẵn", () => {
    expect(titles.filter(({ title }) => title.includes("UD_NEXUS"))).toEqual([]);
  });
});

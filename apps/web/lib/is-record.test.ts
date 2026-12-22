import { describe, expect, it } from "vitest";

import { isRecord } from "./is-record";

describe("isRecord", () => {
  it.each([{}, { a: 1 }])("nhận object: %j", (value) => {
    expect(isRecord(value)).toBe(true);
  });

  it.each([
    { label: "null", value: null },
    { label: "undefined", value: undefined },
    { label: "mảng rỗng", value: [] },
    { label: "mảng object", value: [{}] },
    { label: "chuỗi", value: "x" },
    { label: "số", value: 1 },
    { label: "boolean", value: true },
  ])("từ chối: $label", ({ value }) => {
    expect(isRecord(value)).toBe(false);
  });
});

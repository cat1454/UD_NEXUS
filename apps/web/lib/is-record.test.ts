import { describe, expect, it } from "vitest";

import { isRecord } from "./is-record";

describe("isRecord", () => {
  it.each([{}, { a: 1 }])("nhận object: %j", (value) => {
    expect(isRecord(value)).toBe(true);
  });

  it.each([null, undefined, [], [{}], "x", 1, true])("từ chối: %j", (value) => {
    expect(isRecord(value)).toBe(false);
  });
});

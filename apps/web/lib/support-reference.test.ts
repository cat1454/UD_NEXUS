import { describe, expect, it } from "vitest";

import { supportReference } from "./support-reference";

const ID = "0b7c1f7e-3c55-4d0e-9f53-6a4c0e2f9d11";

describe("supportReference (T-507)", () => {
  it.each([400, 401, 403, 404, 409, 413, 429])("ẩn mã với lỗi %i", (statusCode) => {
    expect(supportReference({ statusCode, correlationId: ID })).toBeUndefined();
    expect(supportReference({ correlationId: ID }, statusCode, ID)).toBeUndefined();
  });

  it.each([500, 502, 503])("trả mã với lỗi hệ thống %i", (statusCode) => {
    expect(supportReference({ statusCode, correlationId: ID })).toBe(ID);
  });

  it("thân không có mã thì lấy từ header", () => {
    expect(supportReference(null, 502, ID)).toBe(ID);
    expect(supportReference({ correlationId: " " }, 500, ID)).toBe(ID);
    expect(supportReference(null, 500, null)).toBeUndefined();
  });

  it("không rõ mã HTTP thì không hiện mã", () => {
    expect(supportReference({ correlationId: ID })).toBeUndefined();
  });
});

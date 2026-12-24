import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ApiError, ERROR_CATALOG, errorBodySchema, isErrorCode, toErrorBody } from "./errors";

interface DesignErrorCode {
  status: number;
  code: string;
  message: string;
}

// Nguồn chuẩn: Tab 2 mục "Mã lỗi nghiệp vụ" (docs/design/data/api.json).
const designFile = path.join(import.meta.dirname, "../../../../docs/design/data/api.json");
const designCodes = (
  JSON.parse(readFileSync(designFile, "utf8")) as { errorCodes: DesignErrorCode[] }
).errorCodes;

const HINT_SEPARATOR = " Gợi ý: ";

describe("ERROR_CATALOG", () => {
  it("có đúng các mã lỗi trong tài liệu thiết kế", () => {
    expect(Object.keys(ERROR_CATALOG).sort()).toEqual(designCodes.map((e) => e.code).sort());
  });

  it.each(designCodes)("$code khớp mã HTTP, thông điệp và gợi ý của thiết kế", (design) => {
    const entry = ERROR_CATALOG[design.code as keyof typeof ERROR_CATALOG];
    expect(entry.status).toBe(design.status);

    const [message, hint] = design.message.split(HINT_SEPARATOR);
    expect(entry.message).toBe(message);
    // Thiết kế viết gợi ý chữ thường vì đứng sau "Gợi ý:"; danh mục viết hoa chữ đầu để hiển thị riêng.
    if (hint !== undefined) expect(entry.hint).toBe(hint.charAt(0).toUpperCase() + hint.slice(1));
    expect(entry.hint.charAt(0)).toBe(entry.hint.charAt(0).toUpperCase());
    // Mã chưa có gợi ý trong thiết kế vẫn phải có hướng dẫn khắc phục (Tab 2 mục 2.1).
    expect(entry.hint.trim()).not.toBe("");
  });

  it("không để lộ mã nội bộ trong câu người dùng đọc (design-system §11)", () => {
    const internalCode = /\b(QT|API-|SC-|WS-)\d+|\bdetails\b|\bRedis\b|\bCSDL\b|\bCOI\b|\/api\/v1/;
    const leaked = Object.entries(ERROR_CATALOG)
      .filter(([, entry]) => internalCode.test(`${entry.message} ${entry.hint}`))
      .map(([code]) => code);

    expect(leaked).toEqual([]);
  });
});

describe("isErrorCode", () => {
  it("nhận mã có trong danh mục và từ chối chuỗi lạ", () => {
    expect(isErrorCode("NOT_FOUND")).toBe(true);
    expect(isErrorCode("toString")).toBe(false);
    expect(isErrorCode("SOMETHING_ELSE")).toBe(false);
  });
});

describe("ApiError", () => {
  it("lấy mã HTTP, thông điệp và gợi ý từ danh mục", () => {
    const error = new ApiError("TEAM_FULL");

    expect(error.statusCode).toBe(409);
    expect(error.errorCode).toBe("TEAM_FULL");
    expect(error.message).toBe(ERROR_CATALOG.TEAM_FULL.message);
    expect(error.hint).toBe(ERROR_CATALOG.TEAM_FULL.hint);
    expect(error.details).toBeUndefined();
  });

  it("điền giá trị số trong details vào gợi ý mặc định", () => {
    const error = new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: 42 } });
    expect(error.hint).toBe("Thử lại sau 42 giây.");
  });

  it("giữ cause để log phía máy chủ truy được lỗi gốc", () => {
    const cause = new Error("redis down");
    expect(new ApiError("SERVICE_NOT_READY", { cause }).cause).toBe(cause);
  });

  it("cho phép ghi đè thông điệp, gợi ý và kèm details", () => {
    const error = new ApiError("RATE_LIMITED", {
      message: "Gửi OTP quá nhanh.",
      hint: "Thử lại sau 42 giây.",
      details: { retryAfterSeconds: 42 },
    });

    expect(error.message).toBe("Gửi OTP quá nhanh.");
    expect(error.hint).toBe("Thử lại sau 42 giây.");
    expect(error.details).toEqual({ retryAfterSeconds: 42 });
  });
});

describe("toErrorBody", () => {
  const context = {
    path: "/api/v1/teams",
    correlationId: "0b7c1f7e-3c55-4d0e-9f53-6a4c0e2f9d11",
    now: new Date("2027-01-09T13:00:00Z"),
  };

  it("trả đúng cấu trúc lỗi của Tab 2 mục 2.1", () => {
    const body = toErrorBody(
      new ApiError("VALIDATION_ERROR", { details: { fields: [] } }),
      context,
    );

    expect(body).toEqual({
      statusCode: 400,
      errorCode: "VALIDATION_ERROR",
      message: ERROR_CATALOG.VALIDATION_ERROR.message,
      hint: ERROR_CATALOG.VALIDATION_ERROR.hint,
      details: { fields: [] },
      timestamp: "2027-01-09T13:00:00.000Z",
      path: "/api/v1/teams",
      correlationId: context.correlationId,
    });
  });

  it("khớp lược đồ errorBodySchema dùng cho OpenAPI", () => {
    const body = toErrorBody(
      new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: 5 } }),
      context,
    );
    expect(errorBodySchema.safeParse(body).success).toBe(true);
    expect(errorBodySchema.safeParse({ ...body, errorCode: "UNKNOWN" }).success).toBe(false);
  });

  it("bỏ trường details khi lỗi không có", () => {
    const body = toErrorBody(new ApiError("NOT_FOUND"), context);
    expect(body).not.toHaveProperty("details");
  });

  it("đổi lỗi bất ngờ thành INTERNAL_ERROR, không lộ thông điệp hay stack", () => {
    const body = toErrorBody(new Error("connect ECONNREFUSED 10.0.0.5:5432"), context);

    expect(body.statusCode).toBe(500);
    expect(body.errorCode).toBe("INTERNAL_ERROR");
    expect(body.message).toBe(ERROR_CATALOG.INTERNAL_ERROR.message);
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
    expect(body).not.toHaveProperty("details");
  });
});

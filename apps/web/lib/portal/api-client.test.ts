import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CSRF_NETWORK_PROBLEM,
  REQUEST_NETWORK_PROBLEM,
  parseProblemBody,
  requestPortalJson,
} from "./api-client";

describe("api-client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("đọc cả code lẫn errorCode từ Problem JSON", () => {
    expect(
      parseProblemBody({
        errorCode: "CONFLICT",
        message: "Hồ sơ đã được xử lý.",
        hint: "Tải lại trang.",
        correlationId: "corr-123",
      }),
    ).toEqual({
      code: "CONFLICT",
      message: "Hồ sơ đã được xử lý.",
      hint: "Tải lại trang.",
    });
  });

  it("chỉ giữ mã tham chiếu ở lỗi hệ thống", () => {
    const body = { errorCode: "X", message: "m", hint: "h", correlationId: "corr-123" };
    expect(parseProblemBody(body, 409).correlationId).toBeUndefined();
    expect(parseProblemBody(body, 503).correlationId).toBe("corr-123");
  });

  it("trả lỗi NETWORK_ERROR thay vì ném ngoại lệ khi mất mạng lúc lấy CSRF", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    const result = await requestPortalJson("/api/v1/organizer/units/u1/child-units/u2/review", {
      method: "PATCH",
      body: { decision: "REJECT", reason: "Thiếu minh chứng" },
    });

    expect(result).toEqual({
      ok: false,
      status: 0,
      problem: CSRF_NETWORK_PROBLEM,
    });
  });

  it("trả lỗi NETWORK_ERROR thay vì ném ngoại lệ khi mất mạng lúc gửi quyết định", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: "csrf-123" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockRejectedValueOnce(new TypeError("NetworkError when attempting to fetch resource."));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestPortalJson("/api/v1/organizer/units/u1/child-units/u2/review", {
      method: "PATCH",
      body: { decision: "REJECT", reason: "Thiếu minh chứng" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      ok: false,
      status: 0,
      problem: REQUEST_NETWORK_PROBLEM,
    });
  });
});

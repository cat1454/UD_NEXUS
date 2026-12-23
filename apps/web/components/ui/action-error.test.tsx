import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ActionError, networkActionError, transientWaitSeconds } from "./action-error";

const error = (errorCode: string, hint?: string) => ({ errorCode, message: "Lỗi thử.", hint });

describe("transientWaitSeconds", () => {
  it("mất mạng và thao tác quá nhanh là lỗi thoáng qua", () => {
    expect(transientWaitSeconds(error("NETWORK_ERROR"))).toBe(0);
    expect(transientWaitSeconds(error("RATE_LIMITED", "Thử lại sau 42 giây."))).toBe(42);
    expect(transientWaitSeconds({ code: "NETWORK_ERROR", message: "Lỗi thử." })).toBe(0);
  });

  it("phải chờ quá một phút hoặc không rõ chờ bao lâu thì giữ tại chỗ", () => {
    expect(transientWaitSeconds(error("RATE_LIMITED", "Thử lại sau 3600 giây."))).toBeNull();
    expect(transientWaitSeconds(error("RATE_LIMITED"))).toBeNull();
  });

  it("lỗi nghiệp vụ và lỗi nhập liệu không phải thoáng qua", () => {
    expect(transientWaitSeconds(error("VALIDATION_ERROR"))).toBeNull();
    expect(transientWaitSeconds({ message: "Lỗi thử." })).toBeNull();
  });
});

describe("networkActionError", () => {
  it("chỉ nhận lỗi fetch không tới được máy chủ", () => {
    expect(networkActionError(new TypeError("Failed to fetch"))?.errorCode).toBe("NETWORK_ERROR");
    expect(networkActionError(new Error("Lỗi khác"))).toBeNull();
  });
});

describe("ActionError", () => {
  it("lỗi nghiệp vụ hiện tại chỗ; không có lỗi thì không hiện gì", () => {
    const html = renderToStaticMarkup(
      <ActionError error={error("CONFLICT", "Tải lại.")} title="Chưa lưu" />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Tải lại.");
    expect(renderToStaticMarkup(<ActionError error={null} />)).toBe("");
  });
});

import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";

import {
  CHAT_HISTORY_CONSENT_LABEL,
  CONSENTS_API_PATH,
  grantChatHistoryConsent,
  isChatHistoryConsentError,
} from "./chat-history-consent";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isChatHistoryConsentError", () => {
  it("chỉ khớp đúng mã CONSENT_REQUIRED", () => {
    expect(isChatHistoryConsentError("CONSENT_REQUIRED")).toBe(true);
    expect(isChatHistoryConsentError("FORBIDDEN")).toBe(false);
    expect(isChatHistoryConsentError("")).toBe(false);
    expect(isChatHistoryConsentError(null)).toBe(false);
    expect(isChatHistoryConsentError(undefined)).toBe(false);
  });
});

describe("grantChatHistoryConsent", () => {
  it("lấy CSRF từ session rồi POST đúng CHAT_HISTORY và phiên bản điều khoản hiện hành", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: "csrf-test-token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            consents: [
              {
                purpose: "CHAT_HISTORY",
                termsVersion: CONSENT_POLICY_VERSION,
                grantedAt: "2026-12-21T14:00:00.000Z",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await grantChatHistoryConsent();
    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/auth/session");
    expect(fetchMock.mock.calls[1]?.[0]).toBe(CONSENTS_API_PATH);

    const postInit = fetchMock.mock.calls[1]?.[1];
    expect(postInit?.method).toBe("POST");
    expect((postInit?.headers as Record<string, string>)["x-csrf-token"]).toBe("csrf-test-token");
    expect(typeof postInit?.body).toBe("string");
    expect(JSON.parse(postInit?.body as string)).toEqual({
      purposes: ["CHAT_HISTORY"],
      termsVersion: CONSENT_POLICY_VERSION,
    });
  });

  it("trả lỗi cấu trúc khi API từ chối chấp thuận", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: "csrf-test-token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "CSRF_INVALID",
            message: "Mã bảo mật hết hạn.",
            hint: "Tải lại trang rồi thử lại.",
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await grantChatHistoryConsent();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem.code).toBe("CSRF_INVALID");
      expect(result.problem.message).toBe("Mã bảo mật hết hạn.");
    }
  });
});

describe("ErrorAlert với prop action", () => {
  it("hiển thị nút hành động chính cạnh nút Đồng bộ lại", () => {
    const markup = renderToStaticMarkup(
      <ErrorAlert
        message="Cần đồng ý lưu lịch sử thảo luận (CHAT_HISTORY) trước khi gửi tin."
        blocking={false}
        action={
          <Button variant="primary" size="sm">
            {CHAT_HISTORY_CONSENT_LABEL}
          </Button>
        }
        onRetry={() => {}}
        retryLabel="Đồng bộ lại"
      />,
    );
    expect(markup).toContain(CHAT_HISTORY_CONSENT_LABEL);
    expect(markup).toContain("Đồng bộ lại");
    expect(markup).toContain('role="status"');
  });
});

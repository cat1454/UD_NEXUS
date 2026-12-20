import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createReport,
  formatModerationDate,
  moderationErrorMessage,
  type ReportReason,
} from "./moderation-api-client";
afterEach(() => vi.unstubAllGlobals());
describe("moderation API client", () => {
  it("formats dates in GMT+7", () =>
    expect(formatModerationDate("2025-01-01T00:00:00.000Z")).toBe("01/01/2025 07:00 (GMT+7)"));
  it("sends all six reasons and omits a blank note", async () => {
    const fetchMock = vi.fn((input: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(
        (typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url
        ).includes("auth/session")
          ? new Response(JSON.stringify({ csrfToken: "csrf" }), { status: 200 })
          : new Response(JSON.stringify({ id: "r", status: "OPEN" }), { status: 201 }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const reasons: ReportReason[] = [
      "SPAM",
      "HARASSMENT",
      "PERSONAL_INFO",
      "IDEA_THEFT",
      "INAPPROPRIATE",
      "OTHER",
    ];
    for (const reason of reasons)
      await createReport({ targetType: "FEED_POST", targetId: "id", reason, note: "  " });
    const postCalls = fetchMock.mock.calls.filter(([input]) =>
      (typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      ).includes("/reports"),
    );
    expect(postCalls).toHaveLength(6);
    for (const [, init] of postCalls)
      expect(JSON.parse(typeof init?.body === "string" ? init.body : "")).not.toHaveProperty(
        "note",
      );
  });
  it("maps required API errors", () => {
    for (const code of [
      "REPORT_DUPLICATE",
      "RATE_LIMITED",
      "APPEAL_ALREADY_SUBMITTED",
      "CONFLICT",
      "ANON_RESTRICTED",
      "ACCOUNT_SUSPENDED",
    ])
      expect(moderationErrorMessage(code)).not.toBe(moderationErrorMessage("UNKNOWN"));
  });
});

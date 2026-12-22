import { describe, expect, it } from "vitest";

import { SubmissionApiClientError } from "@/lib/submissions/api-client";

import { describeBlockedRestore, resolveRestoreFailure } from "./restore-feedback";

function apiError(statusCode: number, errorCode: string, details?: Record<string, unknown>) {
  return new SubmissionApiClientError({
    statusCode,
    errorCode,
    message: "Thông báo máy chủ",
    hint: "Gợi ý máy chủ",
    details,
  });
}

describe("describeBlockedRestore", () => {
  it("nêu đúng lý do cho xung đột, hết chỗ lưu phiên bản và lỗi lưu khác", () => {
    expect(describeBlockedRestore("conflict").hint).toContain("trước khi phát sinh xung đột");
    expect(describeBlockedRestore("version_limit_reached").hint).toContain("giới hạn phiên bản");
    expect(describeBlockedRestore("error").message).toBe(
      "Chưa thể lưu thay đổi hiện tại trước khi khôi phục.",
    );
  });

  it("luôn cho biết nội dung đang soạn vẫn còn", () => {
    for (const phase of ["conflict", "version_limit_reached", "offline"] as const) {
      expect(describeBlockedRestore(phase).hint).toContain("vẫn được giữ nguyên trên trình duyệt");
    }
  });
});

describe("resolveRestoreFailure", () => {
  it("phiên bản không còn: nêu số phiên bản và yêu cầu tải lại danh sách", () => {
    const failure = resolveRestoreFailure(apiError(404, "NOT_FOUND"), 3);

    expect(failure.kind).toBe("version_missing");
    expect(failure.feedback).toMatchObject({
      tone: "warning",
      message: expect.stringContaining("#3") as string,
    });
  });

  it("hết phiên và quá hạn nộp: giữ thông báo máy chủ, báo việc cần làm riêng", () => {
    const feedback = { tone: "danger", message: "Thông báo máy chủ", hint: "Gợi ý máy chủ" };

    expect(resolveRestoreFailure(apiError(401, "UNAUTHENTICATED"), 3)).toEqual({
      kind: "session_expired",
      feedback,
    });
    expect(resolveRestoreFailure(apiError(409, "DEADLINE_PASSED"), 3)).toEqual({
      kind: "deadline_passed",
      feedback,
    });
  });

  it("hết chỗ lưu và thao tác quá nhanh chỉ là cảnh báo", () => {
    expect(resolveRestoreFailure(apiError(409, "VERSION_LIMIT_REACHED"), 3).feedback).toMatchObject(
      { tone: "warning", hint: expect.stringContaining("200 bản lưu thủ công") as string },
    );
    expect(resolveRestoreFailure(apiError(429, "RATE_LIMITED"), 3).feedback.message).toContain(
      "15 giây",
    );
  });

  it("trường đang bị khóa: trả khóa để cập nhật màn hình", () => {
    const lock = {
      fieldKey: "solution",
      lockedBy: "Minh",
      lockedByUserId: "user-2",
      expiresAt: "2026-12-23T00:00:00.000Z",
    };

    expect(resolveRestoreFailure(apiError(409, "FIELD_LOCKED", lock), 3)).toMatchObject({
      kind: "field_locked",
      lock,
      feedback: { tone: "warning" },
    });
  });

  it("lỗi không rõ nguồn gốc có thông báo chung", () => {
    expect(resolveRestoreFailure(new Error("hỏng"), 3)).toEqual({
      kind: "message",
      feedback: {
        tone: "danger",
        message: "Không thể khôi phục phiên bản lúc này.",
        hint: "Thử lại sau ít giây.",
      },
    });
  });
});

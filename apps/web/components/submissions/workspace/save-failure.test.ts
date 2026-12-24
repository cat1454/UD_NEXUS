import { describe, expect, it } from "vitest";

import { SubmissionApiClientError } from "@/lib/submissions/api-client";

import { resolveSaveFailure } from "./save-failure";

const ONLINE = { serverVersion: 7, isOffline: false };

function apiError(
  statusCode: number,
  errorCode: string,
  details?: Record<string, unknown>,
  isNetworkError = false,
) {
  return new SubmissionApiClientError(
    { statusCode, errorCode, message: "Thông báo máy chủ", hint: "Gợi ý máy chủ", details },
    { isNetworkError },
  );
}

const SERVER_MESSAGE = {
  phase: "error",
  message: "Thông báo máy chủ",
  hint: "Gợi ý máy chủ",
} as const;

describe("resolveSaveFailure", () => {
  it("lỗi không rõ nguồn gốc: báo bản nháp vẫn được giữ trên trình duyệt", () => {
    const failure = resolveSaveFailure(new Error("hỏng"), ONLINE);

    expect(failure.kind).toBe("message");
    expect(failure.uiState).toMatchObject({
      phase: "error",
      hint: expect.stringContaining("vẫn còn trên trình duyệt này") as string,
    });
  });

  it("hết phiên đăng nhập: giữ thông báo máy chủ, hướng dẫn đăng nhập lại", () => {
    const failure = resolveSaveFailure(apiError(401, "UNAUTHENTICATED"), ONLINE);

    expect(failure.kind).toBe("session_expired");
    expect(failure.uiState).toMatchObject({
      message: "Thông báo máy chủ",
      hint: expect.stringContaining("Đăng nhập lại") as string,
    });
  });

  it("quá nhanh: lấy số giây chờ của máy chủ, thiếu thì chờ 10 giây", () => {
    const withDelay = resolveSaveFailure(
      apiError(429, "RATE_LIMITED", { retryAfterSeconds: 4 }),
      ONLINE,
    );
    const withoutDelay = resolveSaveFailure(apiError(429, "UNKNOWN"), ONLINE);

    expect(withDelay).toMatchObject({ kind: "rate_limited", retryAfterSeconds: 4 });
    expect(withoutDelay.uiState).toEqual({ phase: "rate_limited", retryAfterSeconds: 10 });
  });

  it("nội dung quá lớn và hồ sơ hết chỗ lưu phiên bản có trạng thái riêng", () => {
    expect(resolveSaveFailure(apiError(413, "UNKNOWN"), ONLINE).uiState.phase).toBe(
      "payload_too_large",
    );
    expect(resolveSaveFailure(apiError(409, "VERSION_LIMIT_REACHED"), ONLINE)).toMatchObject({
      kind: "version_limit_reached",
      uiState: { phase: "version_limit_reached", hint: "Gợi ý máy chủ" },
    });
  });

  it("xung đột phiên bản: dùng số máy chủ trả về và biết nội dung đã được bảo toàn", () => {
    const failure = resolveSaveFailure(
      apiError(409, "VERSION_CONFLICT", { currentVersion: 9, recoveryVersion: 12 }),
      ONLINE,
    );

    expect(failure).toEqual({
      kind: "conflict",
      snapshotPreserved: true,
      uiState: { phase: "conflict", currentVersion: 9, recoveryVersion: 12 },
    });
  });

  it("xung đột phiên bản thiếu chi tiết: không coi là đã bảo toàn", () => {
    const failure = resolveSaveFailure(apiError(409, "VERSION_CONFLICT"), ONLINE);

    expect(failure).toEqual({
      kind: "conflict",
      snapshotPreserved: false,
      uiState: { phase: "conflict", currentVersion: 7, recoveryVersion: 8 },
    });
  });

  it("trường đang bị khóa: nêu tên người giữ khóa, thiếu chi tiết thì chỉ báo lỗi", () => {
    const lock = {
      fieldKey: "solution",
      lockedBy: "Minh",
      lockedByUserId: "user-2",
      expiresAt: "2026-12-23T00:00:00.000Z",
    };

    expect(resolveSaveFailure(apiError(409, "FIELD_LOCKED", lock), ONLINE)).toMatchObject({
      kind: "field_locked",
      lock,
      notice: expect.stringContaining("Minh") as string,
    });
    expect(resolveSaveFailure(apiError(409, "FIELD_LOCKED"), ONLINE)).toEqual({
      kind: "field_locked",
      lock: null,
      notice: null,
      uiState: SERVER_MESSAGE,
    });
  });

  it("quá hạn nộp: báo để khóa trang soạn bài", () => {
    expect(resolveSaveFailure(apiError(409, "DEADLINE_PASSED"), ONLINE)).toEqual({
      kind: "deadline_passed",
      uiState: SERVER_MESSAGE,
    });
  });

  it("mất mạng chuyển sang ngoại tuyến, lỗi khác giữ thông báo máy chủ", () => {
    const serverError = apiError(500, "INTERNAL_ERROR");

    expect(resolveSaveFailure(apiError(0, "NETWORK", undefined, true), ONLINE).uiState).toEqual({
      phase: "offline",
    });
    expect(resolveSaveFailure(serverError, { ...ONLINE, isOffline: true }).uiState).toEqual({
      phase: "offline",
    });
    expect(resolveSaveFailure(serverError, ONLINE).uiState).toEqual(SERVER_MESSAGE);
  });
});

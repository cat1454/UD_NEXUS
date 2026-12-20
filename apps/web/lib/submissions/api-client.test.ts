import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SubmissionApiClientError,
  acquireSubmissionFieldLock,
  clearSubmissionClientCsrfCache,
  createIdempotencyKey,
  deleteSubmissionFile,
  downloadSubmissionFile,
  extractFieldLockErrorDetails,
  extractPreflightFailureChecks,
  extractPreflightFailureLinks,
  extractRetryAfterSeconds,
  extractVersionConflictDetails,
  releaseSubmissionFieldLock,
  runSubmissionPreflight,
  saveSubmissionDraft,
  submitSubmissionOfficial,
  uploadSubmissionFile,
} from "./api-client";

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...extraHeaders,
    },
  });
}

describe("submissions api-client", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearSubmissionClientCsrfCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("tự động lấy X-CSRF-Token và thử lại đúng 1 lần khi nhận 403 CSRF_INVALID", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-old" }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 403,
            errorCode: "CSRF_INVALID",
            message: "Thiếu hoặc sai mã CSRF.",
            hint: "Tải lại trang.",
          },
          403,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-fresh" }, 200))
      .mockResolvedValueOnce(jsonResponse({ version: 7 }, 200));

    globalThis.fetch = fetchMock;

    const result = await saveSubmissionDraft("sub-1", {
      baseVersion: 6,
      fields: { solutionTitle: "Bản mới" },
      source: "AUTOSAVE",
    });

    expect(result).toEqual({ version: 7 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const secondPatchHeaders = fetchMock.mock.calls[3]?.[1]?.headers as Record<string, string>;
    expect(secondPatchHeaders["X-CSRF-Token"]).toBe("csrf-fresh");
  });

  it("đọc chính xác chi tiết 409 VERSION_CONFLICT và 423 FIELD_LOCKED", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-1" }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 409,
            errorCode: "VERSION_CONFLICT",
            message: "Dữ liệu đã được người khác cập nhật.",
            hint: "Tải phiên bản mới nhất.",
            details: { currentVersion: 9, recoveryVersion: 10 },
          },
          409,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 423,
            errorCode: "FIELD_LOCKED",
            message: "Trường đang bị khóa.",
            hint: "Chờ tối đa 60 giây.",
            details: {
              fieldKey: "problemStatement",
              lockedBy: "Trần Thị B",
              lockedByUserId: "user-b",
              expiresAt: "2026-12-16T12:00:00.000Z",
            },
          },
          423,
        ),
      );
    globalThis.fetch = fetchMock;

    let conflictErr: unknown;
    try {
      await saveSubmissionDraft("sub-1", { baseVersion: 5, fields: {} });
    } catch (error) {
      conflictErr = error;
    }
    expect(conflictErr).toBeInstanceOf(SubmissionApiClientError);
    expect(extractVersionConflictDetails(conflictErr as SubmissionApiClientError)).toEqual({
      currentVersion: 9,
      recoveryVersion: 10,
    });

    let lockErr: unknown;
    try {
      await acquireSubmissionFieldLock("sub-1", "problemStatement");
    } catch (error) {
      lockErr = error;
    }
    expect(lockErr).toBeInstanceOf(SubmissionApiClientError);
    expect(extractFieldLockErrorDetails(lockErr as SubmissionApiClientError)?.lockedBy).toBe(
      "Trần Thị B",
    );
  });

  it("đọc Retry-After và details.retryAfterSeconds cho 429 RATE_LIMITED, và xử lý 413 PAYLOAD_TOO_LARGE", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-1" }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 429,
            errorCode: "RATE_LIMITED",
            message: "Thao tác quá nhanh.",
            hint: "Thử lại sau 14 giây.",
            details: { retryAfterSeconds: 14 },
          },
          429,
          { "retry-after": "14" },
        ),
      )
      .mockResolvedValueOnce(new Response("Payload Too Large", { status: 413 }));
    globalThis.fetch = fetchMock;

    let rateErr: unknown;
    try {
      await saveSubmissionDraft("sub-1", { baseVersion: 1, fields: {} });
    } catch (error) {
      rateErr = error;
    }
    expect(extractRetryAfterSeconds(rateErr as SubmissionApiClientError)).toBe(14);

    let largeErr: unknown;
    try {
      await saveSubmissionDraft("sub-1", { baseVersion: 1, fields: {} });
    } catch (error) {
      largeErr = error;
    }
    expect((largeErr as SubmissionApiClientError).statusCode).toBe(413);
    expect((largeErr as SubmissionApiClientError).errorCode).toBe("PAYLOAD_TOO_LARGE");
  });

  it("xử lý lỗi 404 nghiệp vụ ở API-34 và gắn Idempotency-Key + X-Submission-Version khi gọi API-35", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-1" }, 200))
      .mockResolvedValueOnce(new Response("<html>404 Not Found</html>", { status: 404 }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 409,
            errorCode: "PREFLIGHT_FAILED",
            message: "Bài nộp chưa qua kiểm tra tiền nộp.",
            hint: "Xem chi tiết mục lỗi.",
            details: {
              checks: [
                {
                  key: "LINK_PUBLIC",
                  ok: false,
                  severity: "BLOCKING",
                  message: "Đường dẫn chưa công khai.",
                },
              ],
            },
          },
          409,
        ),
      );
    globalThis.fetch = fetchMock;

    let notFoundErr: unknown;
    try {
      await runSubmissionPreflight("sub-1");
    } catch (error) {
      notFoundErr = error;
    }
    expect((notFoundErr as SubmissionApiClientError).statusCode).toBe(404);
    expect((notFoundErr as SubmissionApiClientError).errorCode).toBe("NOT_FOUND");

    let preflightFailedErr: unknown;
    try {
      await submitSubmissionOfficial("sub-1", {
        idempotencyKey: "01950000-0000-7000-8000-000000000999",
        submissionVersion: 3,
      });
    } catch (error) {
      preflightFailedErr = error;
    }
    const submitHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Record<string, string>;
    expect(submitHeaders["Idempotency-Key"]).toBe("01950000-0000-7000-8000-000000000999");
    expect(submitHeaders["X-Submission-Version"]).toBe("3");
    expect(
      extractPreflightFailureChecks(preflightFailedErr as SubmissionApiClientError)?.[0]?.key,
    ).toBe("LINK_PUBLIC");
  });

  it("sinh UUID hợp lệ cho Idempotency-Key kể cả nhánh dự phòng và đọc details.links từ INTER_SCHOOL_REQUIRED", () => {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const originalCrypto = globalThis.crypto;
    try {
      Object.defineProperty(globalThis, "crypto", {
        configurable: true,
        value: {
          getRandomValues: (arr: Uint8Array) => {
            for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 17 + 3) & 0xff;
            return arr;
          },
        },
      });
      expect(createIdempotencyKey()).toMatch(uuidPattern);
    } finally {
      Object.defineProperty(globalThis, "crypto", {
        configurable: true,
        value: originalCrypto,
      });
    }

    const interSchoolErr = new SubmissionApiClientError({
      statusCode: 409,
      errorCode: "INTER_SCHOOL_REQUIRED",
      message: "Đội chưa đạt liên trường.",
      hint: "Mời thêm thành viên từ trường khác.",
      details: {
        checks: [
          {
            key: "INTER_SCHOOL",
            ok: false,
            severity: "BLOCKING",
            message: "Số trường khác nhau trong đội.",
            hint: "Bổ sung thành viên từ trường khác.",
          },
        ],
        links: [
          {
            id: "01950000-0000-7000-8000-000000000301",
            checkStatus: "PUBLIC_OK",
          },
        ],
      },
    });
    expect(extractPreflightFailureChecks(interSchoolErr)?.[0]?.key).toBe("INTER_SCHOOL");
    expect(extractPreflightFailureLinks(interSchoolErr)?.[0]).toEqual({
      id: "01950000-0000-7000-8000-000000000301",
      checkStatus: "PUBLIC_OK",
      failureReason: null,
      hint: null,
    });
  });

  it("gửi cùng một editorId UUID ở API-30 (POST) và API-31 (DELETE) để cô lập khóa theo tab (T-056)", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-1" }, 200))
      .mockResolvedValueOnce(
        jsonResponse({ fieldKey: "solutionTitle", expiresAt: "2027-02-15T12:00:00.000Z" }, 200),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock;

    const tabId = "01950000-0000-7000-8000-000000000777";
    await acquireSubmissionFieldLock("sub-1", "solutionTitle", { editorId: tabId });
    await releaseSubmissionFieldLock("sub-1", "solutionTitle", { editorId: tabId });

    const postBodyRaw = fetchMock.mock.calls[1]?.[1]?.body;
    expect(typeof postBodyRaw).toBe("string");
    const postBody = JSON.parse(postBodyRaw as string) as {
      fieldKey?: string;
      editorId?: string;
    };
    expect(postBody).toEqual({ fieldKey: "solutionTitle", editorId: tabId });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      `/api/v1/submissions/sub-1/field-locks/solutionTitle?editorId=${tabId}`,
    );
  });

  it("uploadSubmissionFile gửi FormData với đúng trường file, X-CSRF-Token và thử lại 1 lần khi CSRF_INVALID (T-089)", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-old" }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 403,
            errorCode: "CSRF_INVALID",
            message: "Thiếu mã CSRF.",
            hint: "Tải lại trang.",
          },
          403,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-new" }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          { fileId: "01950000-0000-7000-8000-000000000901", scanStatus: "PENDING" },
          201,
        ),
      );
    globalThis.fetch = fetchMock;

    const file = new File(["%PDF-1.4\n"], "de-tai.pdf", { type: "application/pdf" });
    const res = await uploadSubmissionFile("sub-1", file);
    expect(res).toEqual({
      fileId: "01950000-0000-7000-8000-000000000901",
      scanStatus: "PENDING",
    });

    const uploadCall = fetchMock.mock.calls[3];
    expect(uploadCall?.[0]).toBe("/api/v1/submissions/sub-1/files");
    const init = uploadCall?.[1];
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-CSRF-Token"]).toBe("csrf-new");
    expect(headers["Content-Type"]).toBeUndefined();
    expect(init?.body).toBeInstanceOf(FormData);
    expect([...(init?.body as FormData).keys()]).toEqual(["file"]);
  });

  it("downloadSubmissionFile ném lỗi chuẩn khi API-38 trả 404 và deleteSubmissionFile giữ nguyên 409 RESOURCE_IN_USE (T-089)", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 404,
            errorCode: "NOT_FOUND",
            message: "Không tìm thấy tệp hoặc tệp chưa quét sạch.",
            hint: "Chờ hệ thống quét an toàn hoàn tất.",
          },
          404,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-1" }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            statusCode: 409,
            errorCode: "RESOURCE_IN_USE",
            message: "Tệp đang thuộc phiên bản nộp chính thức.",
            hint: "Không thể xóa tệp đã nằm trong manifest chính thức.",
          },
          409,
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock;

    await expect(downloadSubmissionFile("sub-1", "file-1", "de-tai.pdf")).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "NOT_FOUND",
    });

    await expect(deleteSubmissionFile("sub-1", "file-1")).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "RESOURCE_IN_USE",
    });

    await expect(deleteSubmissionFile("sub-1", "file-2")).resolves.toBeUndefined();
  });
});

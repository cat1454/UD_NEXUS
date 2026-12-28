// Kiểm thử đơn vị cho browser API client (CSRF, tự làm mới khi CSRF_INVALID, phân tích ErrorBody,
// Retry-After / retryAfterSeconds cho 429 RATE_LIMITED và lỗi mạng).
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ClientApiError,
  createTeam,
  getTeamSpace,
  joinTeamByCode,
  listOpenCompetitions,
  resetClientCsrfCache,
  type CompetitionItem,
  type FetchLike,
} from "./api-client";

function jsonResponse(
  body: unknown,
  init: { readonly status?: number; readonly headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...init.headers },
  });
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

afterEach(() => {
  resetClientCsrfCache();
  vi.restoreAllMocks();
});

describe("teams api-client", () => {
  it("tự lấy csrfToken từ GET /api/v1/auth/session trước khi gọi POST /api/v1/teams", async () => {
    const calls: Array<{ url: string; method?: string; csrf?: string | null }> = [];
    const fetchMock: FetchLike = (input, init) => {
      const url = urlOf(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method, csrf: headers.get("x-csrf-token") });

      if (url === "/api/v1/auth/session") {
        return Promise.resolve(jsonResponse({ csrfToken: "csrf-token-1" }));
      }
      return Promise.resolve(
        jsonResponse(
          {
            teamId: "0194b4d2-8a4f-7b20-9a10-123456789abc",
            status: "RECRUITING",
            inviteCode: "K7X-P3M",
            inviteLink: "http://localhost:3000/teams/join?token=abc",
            inviteExpiresAt: "2027-01-20T00:00:00.000Z",
          },
          { status: 201 },
        ),
      );
    };

    const result = await createTeam(
      { competitionId: "0194b4d2-8a4f-7b20-9a10-000000000001", name: "Đội Xanh Lá" },
      { fetchImpl: fetchMock },
    );

    expect(result.inviteCode).toBe("K7X-P3M");
    expect(calls).toEqual([
      { url: "/api/v1/auth/session", method: "GET", csrf: null },
      { url: "/api/v1/teams", method: "POST", csrf: "csrf-token-1" },
    ]);
  });

  it("tự làm mới CSRF đúng 1 lần khi nhận 403 CSRF_INVALID rồi gửi lại thành công", async () => {
    let sessionReads = 0;
    let joinCalls = 0;
    const fetchMock: FetchLike = (input, init) => {
      const url = urlOf(input);
      const csrf = new Headers(init?.headers).get("x-csrf-token");

      if (url === "/api/v1/auth/session") {
        sessionReads += 1;
        return Promise.resolve(jsonResponse({ csrfToken: `csrf-${sessionReads}` }));
      }

      joinCalls += 1;
      if (joinCalls === 1 && csrf === "csrf-1") {
        return Promise.resolve(
          jsonResponse(
            {
              statusCode: 403,
              errorCode: "CSRF_INVALID",
              message: "Thiếu hoặc sai mã chống giả mạo yêu cầu.",
              hint: "Tải lại trang rồi thử lại.",
              correlationId: "corr-csrf",
            },
            { status: 403 },
          ),
        );
      }

      return Promise.resolve(
        jsonResponse({ teamId: "0194b4d2-8a4f-7b20-9a10-123456789abc", status: "ELIGIBLE" }),
      );
    };

    const joined = await joinTeamByCode("k7x p3m", { fetchImpl: fetchMock });
    expect(joined.status).toBe("ELIGIBLE");
    expect(sessionReads).toBe(2);
    expect(joinCalls).toBe(2);
  });

  it("giữ nguyên lỗi nghiệp vụ 403 STUDENT_IDENTITY_REQUIRED mà không gọi lại session", async () => {
    let sessionReads = 0;
    const fetchMock: FetchLike = (input) => {
      const url = urlOf(input);
      if (url === "/api/v1/auth/session") {
        sessionReads += 1;
        return Promise.resolve(jsonResponse({ csrfToken: "csrf-ok" }));
      }
      return Promise.resolve(
        jsonResponse(
          {
            statusCode: 403,
            errorCode: "STUDENT_IDENTITY_REQUIRED",
            message: "Tài khoản email cá nhân phải khai báo Trường thành viên và MSSV trước.",
            hint: "Cập nhật trong Hồ sơ.",
            correlationId: "corr-id",
          },
          { status: 403 },
        ),
      );
    };

    await expect(joinTeamByCode("K7X-P3M", { fetchImpl: fetchMock })).rejects.toMatchObject({
      statusCode: 403,
      errorCode: "STUDENT_IDENTITY_REQUIRED",
      correlationId: null,
    });
    expect(sessionReads).toBe(1);
  });

  it("đọc đúng retryAfterSeconds và Retry-After cho lỗi 429 RATE_LIMITED", async () => {
    const fetchMock: FetchLike = (input) => {
      const url = urlOf(input);
      if (url === "/api/v1/auth/session") {
        return Promise.resolve(jsonResponse({ csrfToken: "csrf-ok" }));
      }
      return Promise.resolve(
        jsonResponse(
          {
            statusCode: 429,
            errorCode: "RATE_LIMITED",
            message: "Thao tác quá nhanh.",
            hint: "Thử lại sau 1800 giây.",
            details: { retryAfterSeconds: 1800 },
            correlationId: "corr-rate",
          },
          { status: 429, headers: { "retry-after": "1800" } },
        ),
      );
    };

    await expect(joinTeamByCode("K7X-P3M", { fetchImpl: fetchMock })).rejects.toMatchObject({
      statusCode: 429,
      errorCode: "RATE_LIMITED",
      retryAfterSeconds: 1800,
      correlationId: null,
    });
  });

  it("khi nhận 401 UNAUTHENTICATED: xóa CSRF cache và tự dọn sạch đường dẫn mời lưu tạm", async () => {
    const store = new Map<string, string>([
      [
        "ud_nexus:team_invite_link:v1:team-1",
        JSON.stringify({
          userId: "u1",
          inviteCode: "K7X-P3M",
          link: "http://localhost:3000/teams/join?token=abc",
          expiresAt: "2027-01-20T00:00:00.000Z",
        }),
      ],
    ]);
    const fakeStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (k) => store.get(k) ?? null,
      key: (i) => [...store.keys()][i] ?? null,
      removeItem: (k) => {
        store.delete(k);
      },
      setItem: (k, v) => {
        store.set(k, v);
      },
    };
    vi.stubGlobal("window", { sessionStorage: fakeStorage });
    try {
      const fetchMock: FetchLike = () =>
        Promise.resolve(
          jsonResponse(
            {
              statusCode: 401,
              errorCode: "UNAUTHENTICATED",
              message: "Bạn chưa đăng nhập hoặc phiên đã hết hạn.",
              hint: "Đăng nhập lại.",
              correlationId: "corr-401",
            },
            { status: 401 },
          ),
        );

      await expect(
        getTeamSpace("0194b4d2-8a4f-7b20-9a10-123456789abc", { fetchImpl: fetchMock }),
      ).rejects.toMatchObject({ statusCode: 401, errorCode: "UNAUTHENTICATED" });
      expect(store.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("chuyển lỗi kết nối mạng thành ClientApiError NETWORK_ERROR có hướng dẫn thử lại", async () => {
    const fetchMock: FetchLike = () => Promise.reject(new TypeError("Failed to fetch"));

    try {
      await getTeamSpace("0194b4d2-8a4f-7b20-9a10-123456789abc", { fetchImpl: fetchMock });
      expect.unreachable("Phải ném lỗi NETWORK_ERROR");
    } catch (error) {
      expect(error).toBeInstanceOf(ClientApiError);
      expect((error as ClientApiError).errorCode).toBe("NETWORK_ERROR");
      expect((error as ClientApiError).hint).toContain("thử lại");
    }
  });

  it("listOpenCompetitions tải đủ nhiều trang (kể cả trang 2) và loại cuộc thi đã hết hạn đăng ký theo giờ máy chủ", async () => {
    const makeCompetition = (
      id: string,
      title: string,
      registrationDeadline: string,
    ): CompetitionItem => ({
      id,
      slug: id,
      title,
      template: "HACKATHON_48H",
      status: "PUBLISHED",
      field: "AI",
      registrationDeadline,
      interSchoolRequirement: { minTeamSize: 2, maxTeamSize: 5, minUniversities: 2 },
      nextDropSessionAt: null,
      bannerUrl: null,
      appearance: {
        themeColor: null,
        logoUrl: null,
        prizeEmblem: "NONE",
        prizeImageUrl: null,
        resultsBackgroundUrl: null,
      },
      archive: null,
      organizerUnit: {
        id: "0194b4d2-8a4f-7b20-9a10-000000000501",
        name: "Đoàn ĐHĐN",
        unitType: "YOUTH_UNION",
        university: {
          id: "0194b4d2-8a4f-7b20-9a10-000000000201",
          code: "DUT",
          name: "ĐH Bách khoa",
        },
        logoUrl: null,
      },
    });

    const requestedUrls: string[] = [];
    const serverDateHeader = "Wed, 16 Dec 2026 12:00:00 GMT";
    const fetchMock: FetchLike = (input) => {
      const url = urlOf(input);
      requestedUrls.push(url);
      if (url.includes("page=1")) {
        return Promise.resolve(
          jsonResponse(
            {
              data: [
                makeCompetition("comp-expired", "Cuộc thi đã hết hạn", "2026-12-16T11:59:59.000Z"),
                makeCompetition("comp-open-p1", "Cuộc thi mở trang 1", "2026-12-20T12:00:00.000Z"),
              ],
              meta: { page: 1, size: 50, total: 51, totalPages: 2 },
            },
            { headers: { date: serverDateHeader } },
          ),
        );
      }
      return Promise.resolve(
        jsonResponse(
          {
            data: [
              makeCompetition("comp-open-p2", "Cuộc thi mở trang 2", "2027-01-10T12:00:00.000Z"),
            ],
            meta: { page: 2, size: 50, total: 51, totalPages: 2 },
          },
          { headers: { date: serverDateHeader } },
        ),
      );
    };

    const result = await listOpenCompetitions({ fetchImpl: fetchMock });

    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls[0]).toContain("page=1");
    expect(requestedUrls[1]).toContain("page=2");
    expect(result.data.map((item) => item.id)).toEqual(["comp-open-p1", "comp-open-p2"]);
  });

  it("getTeamSpace truyền lại mốc giờ máy chủ từ HTTP header Date để đồng bộ hết hạn mã mời", async () => {
    const seenDates: string[] = [];
    const fetchMock: FetchLike = () =>
      Promise.resolve(
        jsonResponse(
          {
            teamId: "0194b4d2-8a4f-7b20-9a10-123456789abc",
            name: "Đội Xanh",
            status: "RECRUITING",
            source: "DIRECT",
            neededAxis: null,
            projectSummary: null,
            myRole: "LEADER",
            competition: {
              id: "0194b4d2-8a4f-7b20-9a10-000000000401",
              slug: "comp-1",
              title: "Cuộc thi 1",
              status: "PUBLISHED",
              registrationDeadline: "2027-01-20T12:00:00.000Z",
              minTeamSize: 2,
              maxTeamSize: 5,
              minUniversities: 2,
            },
            eligibility: {
              eligible: false,
              status: "RECRUITING",
              memberCount: 1,
              universityCount: 1,
              teamSizeOk: false,
              interSchoolOk: false,
              hasOpenSlot: true,
              reasons: ["TEAM_TOO_SMALL"],
            },
            currentRound: null,
            members: [],
            invite: {
              code: "K7X-P3M",
              expiresAt: "2026-12-16T12:05:00.000Z",
              isExpired: false,
              hasInviteLink: true,
            },
          },
          { headers: { date: "Wed, 16 Dec 2026 12:00:00 GMT" } },
        ),
      );

    await getTeamSpace("0194b4d2-8a4f-7b20-9a10-123456789abc", {
      fetchImpl: fetchMock,
      onServerDate: (iso) => seenDates.push(iso),
    });

    expect(seenDates).toEqual(["2026-12-16T12:00:00.000Z"]);
  });
});

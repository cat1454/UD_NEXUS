import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetClientCsrfCache } from "@/lib/teams/api-client";

import {
  ClientApiError,
  acceptInvitation,
  createJudgeAssignments,
  inviteJudges,
  listMatrix,
  listRoundJudgeAssignments,
  previewInvitation,
  replaceJudgeAssignment,
  revokeJudgeInvitation,
  unlockJudgeScore,
} from "./api-client";

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("judging api-client", () => {
  beforeEach(() => {
    resetClientCsrfCache();
  });

  it("gắn X-CSRF-Token khi gọi mutation và thử lại đúng 1 lần khi CSRF_INVALID", async () => {
    let sessionCalls = 0;
    let inviteCalls = 0;
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = urlOf(input);
      if (url === "/api/v1/auth/session") {
        sessionCalls += 1;
        return Promise.resolve(jsonResponse({ csrfToken: `csrf-${sessionCalls}` }));
      }
      if (url === "/api/v1/organizer/competitions/comp-1/judge-invitations") {
        inviteCalls += 1;
        const headers = new Headers(init?.headers);
        if (inviteCalls === 1) {
          expect(headers.get("x-csrf-token")).toBe("csrf-1");
          return Promise.resolve(
            jsonResponse(
              {
                statusCode: 403,
                errorCode: "CSRF_INVALID",
                message: "CSRF sai",
                hint: "Làm mới phiên",
                timestamp: "2026-12-19T00:00:00.000Z",
                path: url,
                correlationId: "corr-1",
              },
              403,
            ),
          );
        }
        expect(headers.get("x-csrf-token")).toBe("csrf-2");
        return Promise.resolve(
          jsonResponse(
            {
              invitations: [
                {
                  invitationId: "inv-1",
                  kind: "JUDGE",
                  competitionId: "comp-1",
                  status: "PENDING",
                  deliveryStatus: "PENDING",
                  expiresAt: "2026-12-26T00:00:00.000Z",
                },
              ],
            },
            201,
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    const result = await inviteJudges("comp-1", ["a@dut.udn.vn"], { fetchImpl: fetchMock });
    expect(result.invitations).toHaveLength(1);
    expect(sessionCalls).toBe(2);
    expect(inviteCalls).toBe(2);
  });

  it("gửi đúng tham số phân trang, lọc trạng thái và đọc server Date header cho API-165", async () => {
    let observedDate = "";
    const fetchMock = vi.fn<typeof fetch>((input) => {
      expect(urlOf(input)).toBe(
        "/api/v1/organizer/rounds/round-1/judge-assignments?page=2&size=50&status=LOCKED",
      );
      return Promise.resolve(
        jsonResponse({ data: [], meta: { page: 2, size: 50, total: 50, totalPages: 2 } }, 200, {
          date: "Sat, 19 Dec 2026 05:00:00 GMT",
        }),
      );
    });

    const res = await listRoundJudgeAssignments(
      "round-1",
      { page: 2, size: 50, status: "LOCKED" },
      { fetchImpl: fetchMock, onServerDate: (iso) => (observedDate = iso) },
    );
    expect(res.meta.totalPages).toBe(2);
    expect(observedDate).toBe("2026-12-19T05:00:00.000Z");
  });

  it.each([
    [404, null],
    [502, "corr-header"],
  ])("phản hồi %i không đọc được thân: mã tham chiếu là %s", async (status, correlationId) => {
    const fetchMock = vi.fn<typeof fetch>((input) =>
      Promise.resolve(
        urlOf(input) === "/api/v1/auth/session"
          ? jsonResponse({ csrfToken: "csrf-token" })
          : new Response("<html></html>", {
              status,
              headers: { "x-correlation-id": "corr-header" },
            }),
      ),
    );

    await expect(
      createJudgeAssignments(
        "round-1",
        { mode: "MANUAL", assignments: [{ submissionId: "s1", judgeIds: ["j1"] }] },
        { fetchImpl: fetchMock },
      ),
    ).rejects.toMatchObject({ statusCode: status, correlationId });
  });

  it("giữ nguyên errorCode và details.reason FACULTY_REVIEW_PENDING khi gọi API-98", async () => {
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/auth/session") {
        return Promise.resolve(jsonResponse({ csrfToken: "csrf-token" }));
      }
      return Promise.resolve(
        jsonResponse(
          {
            statusCode: 409,
            errorCode: "CONFLICT",
            message: "Giám khảo đang chờ Ban tổ chức rà soát xung đột lợi ích theo khoa.",
            hint: "Rà soát đầy đủ thành viên đội rồi thử lại.",
            details: { reason: "FACULTY_REVIEW_PENDING", submissionId: "s1", judgeId: "j1" },
            timestamp: "2026-12-19T00:00:00.000Z",
            path: url,
            correlationId: "corr-pending",
          },
          409,
        ),
      );
    });

    await expect(
      createJudgeAssignments(
        "round-1",
        { mode: "MANUAL", assignments: [{ submissionId: "s1", judgeIds: ["j1"] }] },
        { fetchImpl: fetchMock },
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ClientApiError &&
        err.errorCode === "CONFLICT" &&
        err.details?.reason === "FACULTY_REVIEW_PENDING" &&
        err.correlationId === null,
    );
  });

  it("gọi đúng URL cho API-168, API-99, API-100, API-166 và API-81", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = urlOf(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url === "/api/v1/auth/session") {
        return Promise.resolve(jsonResponse({ csrfToken: "csrf-ok" }));
      }
      if (url.endsWith("/revoke")) {
        return Promise.resolve(jsonResponse({ invitationId: "i1", status: "REVOKED" }));
      }
      if (url.endsWith("/replace")) {
        return Promise.resolve(
          jsonResponse({
            assignmentId: "a1",
            status: "REPLACED",
            replacedById: "a2",
            replacement: { assignmentId: "a2", judgeId: "j2", status: "ASSIGNED" },
          }),
        );
      }
      if (url.endsWith("/unlock")) {
        return Promise.resolve(
          jsonResponse({
            scoreId: "sc1",
            status: "UNLOCKED",
            assignmentId: "a1",
            assignmentStatus: "IN_PROGRESS",
          }),
        );
      }
      if (url.endsWith("/accept")) return Promise.resolve(jsonResponse({ accepted: true }));
      return Promise.resolve(
        jsonResponse({
          kind: "JUDGE",
          targetName: "Hackathon 2026",
          expiresAt: "2026-12-26T00:00:00.000Z",
        }),
      );
    });

    await revokeJudgeInvitation("c1", "i1", "Lý do rút", { fetchImpl: fetchMock });
    await replaceJudgeAssignment(
      "a1",
      { newJudgeId: "j2", reason: "Quá hạn" },
      { fetchImpl: fetchMock },
    );
    await unlockJudgeScore("sc1", "Cập nhật nhận xét", { fetchImpl: fetchMock });
    await previewInvitation("tok123", { fetchImpl: fetchMock });
    await acceptInvitation("tok123", { fetchImpl: fetchMock });

    expect(calls).toEqual([
      "GET /api/v1/auth/session",
      "POST /api/v1/organizer/competitions/c1/invitations/i1/revoke",
      "POST /api/v1/organizer/judge-assignments/a1/replace",
      "POST /api/v1/organizer/scores/sc1/unlock",
      "GET /api/v1/invitations/tok123",
      "POST /api/v1/invitations/tok123/accept",
    ]);
  });
});

it("SC-28 gộp các lượt chấm khác trang theo mã bài và giữ bài chưa phân công trùng tên", async () => {
  const fetchImpl: typeof fetch = (input) => {
    const url = new URL(urlOf(input), "http://localhost");
    const page = Number(url.searchParams.get("page"));
    const data = url.pathname.endsWith("/teams")
      ? [
          {
            teamId: "t" + page,
            submissionId: "s" + page,
            submissionStatus: "SUBMITTED",
            name: "Đội A",
          },
        ]
      : [
          {
            teamId: "t1",
            submissionId: "s1",
            judgeId: "j" + page,
            status: page === 1 ? "ASSIGNED" : "LOCKED",
          },
        ];
    return Promise.resolve(
      jsonResponse({ data, meta: { page, totalPages: 2, size: 1, total: 2 } }),
    );
  };
  const options = { fetchImpl };
  const first = await listMatrix("c", "r", { page: 1, size: 1, status: "" }, options);
  expect(first.data).toHaveLength(2);
  expect(first.meta.total).toBe(2);
  const second = await listMatrix("c", "r", { page: 2, size: 1, status: "" }, options);
  expect(second.data).toHaveLength(0);
  expect(second.teams.map((t) => t.teamId)).toEqual(["t2"]);
  const filtered = await listMatrix("c", "r", { page: 1, size: 1, status: "LOCKED" }, options);
  expect(filtered.meta.total).toBe(1);
  expect(filtered.data).toHaveLength(2);
});

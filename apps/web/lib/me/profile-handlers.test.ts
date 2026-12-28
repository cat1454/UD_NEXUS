// Kiểm tra API-06, API-07, API-09, API-10, API-12 (T-050): OpenAPI, validation, phân quyền, IDOR, 4 trục tư duy.
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { GET as openApiGet } from "@/app/api/v1/openapi.json/route";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";
import { TEST_NOW, TEST_ORIGIN } from "@/lib/auth/testing/deps";

import {
  createPblProjectEndpoint,
  deletePblProjectEndpoint,
  getMyProfileEndpoint,
  type myProfileSchema,
  type pblProjectSchema,
  type takeawayCardItemSchema,
  updateMyProfileEndpoint,
  updatePblProjectEndpoint,
  updateTakeawayCardVisibilityEndpoint,
} from "./profile-endpoints";
import {
  computeThinkingAxes,
  createCreatePblProjectHandler,
  createDeletePblProjectHandler,
  createGetMyProfileHandler,
  createUpdateMyProfileHandler,
  createUpdatePblProjectHandler,
  createUpdateTakeawayCardVisibilityHandler,
  isMemberAtPublication,
  type MeProfileDeps,
} from "./profile-handlers";

const noParams = { params: Promise.resolve({}) };
const SESSION_TOKEN = "unit-session-token";
const CSRF_TOKEN = deriveCsrfToken(SESSION_TOKEN);
const USER_ID = "0194f000-0000-7000-8000-000000000010";
const OTHER_USER_ID = "0194f000-0000-7000-8000-000000000099";
const UNI_ID = "0194f000-0000-7000-8000-000000000001";
const PROJECT_ID = "0194f000-0000-7000-8000-000000000101";
const CARD_ID = "0194f000-0000-7000-8000-000000000201";

function createFakePrisma(userOverrides: Record<string, unknown> = {}) {
  const userRow = {
    id: USER_ID,
    email: "sv@sv1.dut.udn.vn",
    schoolEmail: "sv@sv1.dut.udn.vn",
    fullName: "Nguyễn Văn A",
    bio: "Sinh viên CNTT",
    authProvider: "GOOGLE",
    providerSubject: "sub-1",
    systemRole: "STUDENT",
    universityId: UNI_ID,
    studentCode: "102210001",
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedById: null,
    verifiedAt: null,
    accountStatus: "ACTIVE",
    anonRestrictedUntil: null,
    isReadyForTeam: true,
    thinkingAxesPublic: false,
    anonymizedAt: null,
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    university: { id: UNI_ID, code: "DUT", name: "Trường Đại học Bách khoa" },
    ...userOverrides,
  };

  const session = {
    id: "sess-1",
    userId: USER_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(CSRF_TOKEN),
    idleTimeoutMinutes: null,
    lastSeenAt: TEST_NOW,
    expiresAt: new Date(TEST_NOW.getTime() + 86_400_000),
    absoluteExpiresAt: new Date(TEST_NOW.getTime() + 86_400_000),
    revokedAt: null,
    revokedReason: null,
    ipAddress: null,
    userAgent: null,
    createdAt: TEST_NOW,
    user: userRow,
  };

  const pblRow = {
    id: PROJECT_ID,
    userId: USER_ID,
    title: "Hệ thống IoT",
    courseName: "PBL3",
    semester: "HK1 2025-2026",
    year: 2025,
    summary: "Giám sát chất lượng không khí",
    linkUrl: "https://github.com/example/pbl3",
    source: "MANUAL",
    competitionId: null,
    isPublic: false,
    createdAt: TEST_NOW,
  };

  const cardRow = {
    id: CARD_ID,
    userId: USER_ID,
    roomId: "0194f000-0000-7000-8000-000000000301",
    prompt: "Đề bài ghép đội",
    ownStatement: "Tôi mạnh backend",
    pinnedPoints: [{ alias: "Cú Xám", body: "Ý tưởng tốt" }],
    isPublic: false,
    createdAt: TEST_NOW,
  };

  const userUpdate = vi.fn().mockResolvedValue(userRow);
  const compFindMany = vi.fn().mockResolvedValue([]);
  const pblFindFirst = vi.fn().mockResolvedValue({ id: PROJECT_ID });
  const pblDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const cardFindFirst = vi.fn().mockResolvedValue({ id: CARD_ID });
  const dropRegFindMany = vi.fn().mockResolvedValue([]);
  const feedConnFindMany = vi.fn().mockResolvedValue([]);

  const prisma = {
    authSession: {
      findUnique: vi.fn().mockResolvedValue(session),
      update: vi.fn().mockResolvedValue(session),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue(userRow),
      update: userUpdate,
    },
    competitionResult: {
      findMany: compFindMany,
    },
    pblProject: {
      findMany: vi.fn().mockResolvedValue([pblRow]),
      findFirst: pblFindFirst,
      findUniqueOrThrow: vi.fn().mockResolvedValue(pblRow),
      create: vi.fn().mockResolvedValue(pblRow),
      update: vi.fn().mockResolvedValue(pblRow),
      deleteMany: pblDeleteMany,
    },
    takeawayCard: {
      findMany: vi.fn().mockResolvedValue([cardRow]),
      findFirst: cardFindFirst,
      update: vi.fn().mockResolvedValue({ ...cardRow, isPublic: true }),
    },
    dropRegistration: {
      findMany: dropRegFindMany,
    },
    feedConnection: {
      findMany: feedConnFindMany,
    },
  };

  return {
    prisma: prisma as unknown as PrismaClient,
    mocks: {
      userUpdate,
      compFindMany,
      pblFindFirst,
      pblDeleteMany,
      cardFindFirst,
      dropRegFindMany,
      feedConnFindMany,
    },
  };
}

function makeDeps(prisma: PrismaClient): MeProfileDeps {
  return { prisma: () => prisma, now: () => TEST_NOW };
}

function authedHeaders(csrf = true): Record<string, string> {
  return {
    cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}`,
    ...(csrf ? { [CSRF_HEADER]: CSRF_TOKEN } : {}),
  };
}

describe("computeThinkingAxes", () => {
  it("trả 0 trên cả 4 trục khi chưa có phiên nào", () => {
    const result = computeThinkingAxes([]);
    expect(result).toEqual({
      totalSessions: 0,
      axes: [
        { axis: "TECH_DATA", score: 0, count: 0, normalized: 0 },
        { axis: "BUSINESS_MODEL", score: 0, count: 0, normalized: 0 },
        { axis: "PEOPLE_EXPERIENCE", score: 0, count: 0, normalized: 0 },
        { axis: "OPERATIONS_POLICY", score: 0, count: 0, normalized: 0 },
      ],
    });
  });

  it("tính primaryAxis = 2 điểm, secondaryAxis = 1 điểm và chuẩn hóa 0-100", () => {
    const result = computeThinkingAxes([
      { primaryAxis: "TECH_DATA", secondaryAxis: "BUSINESS_MODEL" },
      { primaryAxis: "TECH_DATA", secondaryAxis: null },
      { primaryAxis: "PEOPLE_EXPERIENCE", secondaryAxis: "TECH_DATA" },
    ]);
    expect(result).toEqual({
      totalSessions: 3,
      axes: [
        { axis: "TECH_DATA", score: 5, count: 3, normalized: 100 },
        { axis: "BUSINESS_MODEL", score: 1, count: 1, normalized: 20 },
        { axis: "PEOPLE_EXPERIENCE", score: 2, count: 1, normalized: 40 },
        { axis: "OPERATIONS_POLICY", score: 0, count: 0, normalized: 0 },
      ],
    });
  });
});

describe("OpenAPI T-050", () => {
  it("đăng ký đầy đủ API-06, API-07, API-09, API-10, API-10-delete, API-12", async () => {
    const res = await openApiGet(new Request(`${TEST_ORIGIN}/api/v1/openapi.json`));
    expect(res.status).toBe(200);
    const doc = (await res.json()) as {
      paths: Record<string, Record<string, { operationId?: string }>>;
    };
    expect(doc.paths["/api/v1/me"]?.get?.operationId).toBe("API-06");
    expect(doc.paths["/api/v1/me/profile"]?.patch?.operationId).toBe("API-07");
    expect(doc.paths["/api/v1/me/pbl-projects"]?.post?.operationId).toBe("API-09");
    expect(doc.paths["/api/v1/me/pbl-projects/{projectId}"]?.patch?.operationId).toBe("API-10");
    expect(doc.paths["/api/v1/me/pbl-projects/{projectId}"]?.delete?.operationId).toBe(
      "API-10-delete",
    );
    expect(doc.paths["/api/v1/me/takeaway-cards/{cardId}"]?.patch?.operationId).toBe("API-12");
  });
});

describe("API-06 GET /api/v1/me", () => {
  it("trả 401 UNAUTHENTICATED khi thiếu cookie phiên", async () => {
    const { prisma } = createFakePrisma();
    const route = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(makeDeps(prisma)));
    const res = await route(new Request(`${TEST_ORIGIN}/api/v1/me`), noParams);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ErrorBody;
    expect(body.errorCode).toBe("UNAUTHENTICATED");
  });

  it("trả 403 ACCOUNT_SUSPENDED khi tài khoản bị khóa", async () => {
    const { prisma } = createFakePrisma({ accountStatus: "SUSPENDED" });
    const route = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me`, { headers: authedHeaders(false) }),
      noParams,
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });

  it("giải phụ thành một thành tích riêng; đội dừng bước chỉ ghi giải phụ", async () => {
    const { prisma, mocks } = createFakePrisma();
    const row = (seq: number, outcome: string, awardTitle: string | null) => ({
      id: `0194f000-0000-7000-8000-00000000042${seq}`,
      competitionId: "0194f000-0000-7000-8000-000000000402",
      roundId: "0194f000-0000-7000-8000-000000000403",
      teamId: "0194f000-0000-7000-8000-000000000404",
      outcome,
      awardTitle,
      publicSummary: null,
      certificateKey: null,
      publishedAt: TEST_NOW,
      extraAwards: [
        {
          id: `0194f000-0000-7000-8000-00000000043${seq}`,
          title: `Giải phụ ${seq}`,
          createdAt: TEST_NOW,
        },
      ],
      competition: { slug: "hack-2026", title: "Hackathon 2026" },
      round: { name: "Chung kết" },
      team: { name: "Đội Alpha", members: [{ joinedAt: TEST_NOW, leftAt: null }] },
    });
    mocks.compFindMany.mockResolvedValue([
      row(1, "AWARDED", "Giải Nhất"),
      row(2, "ELIMINATED", null),
    ]);

    const route = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me`, { headers: authedHeaders(false) }),
      noParams,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as z.output<typeof myProfileSchema>;
    expect(data.achievements.map((item) => [item.outcome, item.awardTitle])).toEqual([
      ["AWARDED", "Giải Nhất"],
      ["AWARDED", "Giải phụ 1"],
      ["AWARDED", "Giải phụ 2"],
    ]);
  });

  it("tổng hợp hồ sơ: lọc PUBLISHED/AWARDED|ADVANCED, ACCEPTED/INDIVIDUAL, REVEALED", async () => {
    const { prisma, mocks } = createFakePrisma();
    mocks.compFindMany.mockResolvedValue([
      {
        id: "0194f000-0000-7000-8000-000000000401",
        competitionId: "0194f000-0000-7000-8000-000000000402",
        roundId: "0194f000-0000-7000-8000-000000000403",
        teamId: "0194f000-0000-7000-8000-000000000404",
        outcome: "AWARDED",
        awardTitle: "Giải Nhất",
        publicSummary: "Xuất sắc",
        certificateKey: "certs/a.png",
        extraAwards: [],
        publishedAt: TEST_NOW,
        competition: { slug: "hack-2026", title: "Hackathon 2026" },
        round: { name: "Chung kết" },
        team: {
          name: "Đội Alpha",
          members: [{ joinedAt: TEST_NOW, leftAt: null }],
        },
      },
    ]);
    mocks.dropRegFindMany.mockResolvedValue([
      { primaryAxis: "TECH_DATA", secondaryAxis: "OPERATIONS_POLICY" },
    ]);
    mocks.feedConnFindMany.mockResolvedValue([
      {
        id: "0194f000-0000-7000-8000-000000000501",
        postId: "0194f000-0000-7000-8000-000000000502",
        posterId: USER_ID,
        revealedAt: TEST_NOW,
        poster: {
          id: USER_ID,
          fullName: "Nguyễn Văn A",
          email: "a@udn.vn",
          schoolEmail: null,
          university: null,
        },
        commenter: {
          id: OTHER_USER_ID,
          fullName: "Trần Thị B",
          email: "b@gmail.com",
          schoolEmail: "b@sv.due.udn.vn",
          university: { id: UNI_ID, code: "DUE", name: "Trường ĐH Kinh tế" },
        },
      },
    ]);

    const route = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me`, { headers: authedHeaders(false) }),
      noParams,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as z.output<typeof myProfileSchema>;

    expect(data.userId).toBe(USER_ID);
    expect(data.displayName).toBe("Nguyễn Văn A");
    expect(data.axisChartPublic).toBe(false);
    expect(data.achievements).toHaveLength(1);
    expect(data.achievements[0]?.awardTitle).toBe("Giải Nhất");
    expect(data.achievements[0]).not.toHaveProperty("internalRank");
    expect(data.pblProjects).toHaveLength(1);
    expect(data.takeawayCards).toHaveLength(1);
    expect(data.thinkingAxes.totalSessions).toBe(1);
    expect(data.contacts).toEqual([
      {
        connectionId: "0194f000-0000-7000-8000-000000000501",
        postId: "0194f000-0000-7000-8000-000000000502",
        userId: OTHER_USER_ID,
        displayName: "Trần Thị B",
        email: "b@sv.due.udn.vn",
        university: { id: UNI_ID, code: "DUE", name: "Trường ĐH Kinh tế" },
        revealedAt: TEST_NOW.toISOString(),
      },
    ]);

    // Kiểm tra filter CSDL bắt buộc
    const compCall = mocks.compFindMany.mock.calls[0]?.[0] as
      { where?: { status?: string; OR?: unknown[] } } | undefined;
    expect(compCall?.where?.status).toBe("PUBLISHED");
    expect(compCall?.where?.OR).toEqual([
      { outcome: { in: ["AWARDED", "ADVANCED"] } },
      { extraAwards: { some: {} } },
    ]);

    expect(mocks.dropRegFindMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, filterStatus: "ACCEPTED", kind: "INDIVIDUAL" },
      select: { primaryAxis: true, secondaryAxis: true },
    });

    const connCall = mocks.feedConnFindMany.mock.calls[0]?.[0] as
      | { where?: { status?: string; revealByPoster?: boolean; revealByCommenter?: boolean } }
      | undefined;
    expect(connCall?.where?.status).toBe("REVEALED");
    expect(connCall?.where?.revealByPoster).toBe(true);
    expect(connCall?.where?.revealByCommenter).toBe(true);
  });

  it("lọc thành tích theo tư cách thành viên tại thời điểm công bố (publishedAt)", async () => {
    const publishedAt = new Date("2026-06-15T12:00:00.000Z");
    const beforePublish = new Date("2026-06-01T00:00:00.000Z");
    const afterPublish = new Date("2026-06-20T00:00:00.000Z");

    expect(
      isMemberAtPublication({ joinedAt: beforePublish, leftAt: afterPublish }, publishedAt),
    ).toBe(true);
    expect(isMemberAtPublication({ joinedAt: publishedAt, leftAt: null }, publishedAt)).toBe(true);
    expect(isMemberAtPublication({ joinedAt: afterPublish, leftAt: null }, publishedAt)).toBe(
      false,
    );
    expect(
      isMemberAtPublication({ joinedAt: beforePublish, leftAt: beforePublish }, publishedAt),
    ).toBe(false);
    expect(
      isMemberAtPublication({ joinedAt: beforePublish, leftAt: publishedAt }, publishedAt),
    ).toBe(false);
    expect(isMemberAtPublication({ joinedAt: beforePublish, leftAt: null }, null)).toBe(false);

    const { prisma, mocks } = createFakePrisma();
    const baseRow = {
      competitionId: "0194f000-0000-7000-8000-000000000402",
      roundId: "0194f000-0000-7000-8000-000000000403",
      teamId: "0194f000-0000-7000-8000-000000000404",
      outcome: "AWARDED",
      publicSummary: null,
      certificateKey: null,
      extraAwards: [],
      publishedAt,
      competition: { slug: "hack-2026", title: "Hackathon 2026" },
      round: { name: "Chung kết" },
    };

    mocks.compFindMany.mockResolvedValue([
      {
        ...baseRow,
        id: "0194f000-0000-7000-8000-000000000411",
        awardTitle: "Vào trước & rời sau công bố",
        team: {
          name: "Đội Hợp Lệ",
          members: [{ joinedAt: beforePublish, leftAt: afterPublish }],
        },
      },
      {
        ...baseRow,
        id: "0194f000-0000-7000-8000-000000000412",
        awardTitle: "Vào sau công bố",
        team: {
          name: "Đội Vào Muộn",
          members: [{ joinedAt: afterPublish, leftAt: null }],
        },
      },
      {
        ...baseRow,
        id: "0194f000-0000-7000-8000-000000000413",
        awardTitle: "Rời đúng lúc công bố",
        team: {
          name: "Đội Rời Sớm",
          members: [{ joinedAt: beforePublish, leftAt: publishedAt }],
        },
      },
    ]);

    const route = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me`, { headers: authedHeaders(false) }),
      noParams,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as z.output<typeof myProfileSchema>;

    expect(data.achievements.map((item) => item.awardTitle)).toEqual([
      "Vào trước & rời sau công bố",
    ]);

    const compCall = mocks.compFindMany.mock.calls[0]?.[0] as
      | {
          where?: {
            publishedAt?: { not: null };
            team?: { members?: { some?: { userId?: string; leftAt?: null } } };
          };
        }
      | undefined;
    expect(compCall?.where?.publishedAt).toEqual({ not: null });
    expect(compCall?.where?.team?.members?.some).toEqual({ userId: USER_ID });
  });
});

describe("API-07 PATCH /api/v1/me/profile", () => {
  it("cập nhật thành công và chuyển bio rỗng thành null", async () => {
    const { prisma, mocks } = createFakePrisma();
    const route = apiRoute(updateMyProfileEndpoint, createUpdateMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/profile`, {
        method: "PATCH",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({
          displayName: "  Nguyễn Văn B  ",
          readyForTeaming: false,
          axisChartPublic: true,
          bio: "   ",
        }),
      }),
      noParams,
    );
    expect(res.status).toBe(200);
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: {
        fullName: "Nguyễn Văn B",
        isReadyForTeam: false,
        thinkingAxesPublic: true,
        bio: null,
      },
    });
  });

  it.each([
    ["bio > 300 ký tự", { bio: "a".repeat(301) }],
    ["displayName rỗng", { displayName: "   " }],
    ["chứa NUL \\u0000 ở bio", { bio: "abc\u0000def" }],
    ["chứa NUL \\u0000 ở displayName", { displayName: "A\u0000B" }],
  ])("trả 400 VALIDATION_ERROR khi %s", async (_label, payload) => {
    const { prisma } = createFakePrisma();
    const route = apiRoute(updateMyProfileEndpoint, createUpdateMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/profile`, {
        method: "PATCH",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      noParams,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");
  });

  it("trả 403 CSRF_INVALID khi thiếu X-CSRF-Token", async () => {
    const { prisma } = createFakePrisma();
    const route = apiRoute(updateMyProfileEndpoint, createUpdateMyProfileHandler(makeDeps(prisma)));
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/profile`, {
        method: "PATCH",
        headers: { ...authedHeaders(false), "content-type": "application/json" },
        body: JSON.stringify({ readyForTeaming: true }),
      }),
      noParams,
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("CSRF_INVALID");
  });
});

describe("API-09 POST /api/v1/me/pbl-projects", () => {
  it("tạo đồ án PBL thành công (201)", async () => {
    const { prisma } = createFakePrisma();
    const route = apiRoute(
      createPblProjectEndpoint,
      createCreatePblProjectHandler(makeDeps(prisma)),
    );
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects`, {
        method: "POST",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({
          title: "Hệ thống IoT",
          course: "PBL3",
          semester: "HK1 2025-2026",
          year: 2025,
          summary: "Giám sát chất lượng không khí",
          linkUrl: "https://github.com/example/pbl3",
        }),
      }),
      noParams,
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as z.output<typeof pblProjectSchema>;
    expect(body.projectId).toBe(PROJECT_ID);
    expect(body.source).toBe("MANUAL");
  });

  it("chặn STAFF/ADMIN với 403 FORBIDDEN", async () => {
    const { prisma } = createFakePrisma({ systemRole: "STAFF" });
    const route = apiRoute(
      createPblProjectEndpoint,
      createCreatePblProjectHandler(makeDeps(prisma)),
    );
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects`, {
        method: "POST",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ title: "PBL" }),
      }),
      noParams,
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");
  });

  it.each([
    ["title rỗng", { title: "  " }],
    ["title chứa NUL", { title: "PBL\u0000" }],
    ["year < 2000", { title: "PBL", year: 1999 }],
    ["year > 2100", { title: "PBL", year: 2101 }],
    ["linkUrl javascript:", { title: "PBL", linkUrl: "javascript:alert(1)" }],
    ["linkUrl data:", { title: "PBL", linkUrl: "data:text/html,hi" }],
    ["linkUrl ftp:", { title: "PBL", linkUrl: "ftp://example.com" }],
  ])("trả 400 VALIDATION_ERROR khi %s", async (_label, payload) => {
    const { prisma } = createFakePrisma();
    const route = apiRoute(
      createPblProjectEndpoint,
      createCreatePblProjectHandler(makeDeps(prisma)),
    );
    const res = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects`, {
        method: "POST",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      noParams,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");
  });
});

describe("API-10 PATCH | DELETE /api/v1/me/pbl-projects/[projectId]", () => {
  const ctx = { params: Promise.resolve({ projectId: PROJECT_ID }) };

  it("PATCH cập nhật thành công (200) và chống IDOR trả 404", async () => {
    const { prisma, mocks } = createFakePrisma();
    const route = apiRoute(
      updatePblProjectEndpoint,
      createUpdatePblProjectHandler(makeDeps(prisma)),
    );

    const okRes = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects/${PROJECT_ID}`, {
        method: "PATCH",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ title: "PBL Mới", isPublic: true }),
      }),
      ctx,
    );
    expect(okRes.status).toBe(200);

    mocks.pblFindFirst.mockResolvedValue(null);
    const idorRes = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects/${PROJECT_ID}`, {
        method: "PATCH",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ title: "Hack" }),
      }),
      ctx,
    );
    expect(idorRes.status).toBe(404);
    expect(((await idorRes.json()) as ErrorBody).errorCode).toBe("NOT_FOUND");
  });

  it("DELETE xóa thành công (204) và chống IDOR trả 404", async () => {
    const { prisma, mocks } = createFakePrisma();
    const route = apiRoute(
      deletePblProjectEndpoint,
      createDeletePblProjectHandler(makeDeps(prisma)),
    );

    const okRes = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects/${PROJECT_ID}`, {
        method: "DELETE",
        headers: authedHeaders(),
      }),
      ctx,
    );
    expect(okRes.status).toBe(204);

    mocks.pblDeleteMany.mockResolvedValue({ count: 0 });
    const idorRes = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/pbl-projects/${PROJECT_ID}`, {
        method: "DELETE",
        headers: authedHeaders(),
      }),
      ctx,
    );
    expect(idorRes.status).toBe(404);
    expect(((await idorRes.json()) as ErrorBody).errorCode).toBe("NOT_FOUND");
  });
});

describe("API-12 PATCH /api/v1/me/takeaway-cards/[cardId]", () => {
  const ctx = { params: Promise.resolve({ cardId: CARD_ID }) };

  it("bật/tắt isPublic thành công (200) và chống IDOR trả 404", async () => {
    const { prisma, mocks } = createFakePrisma();
    const route = apiRoute(
      updateTakeawayCardVisibilityEndpoint,
      createUpdateTakeawayCardVisibilityHandler(makeDeps(prisma)),
    );

    const okRes = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/takeaway-cards/${CARD_ID}`, {
        method: "PATCH",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ isPublic: true }),
      }),
      ctx,
    );
    expect(okRes.status).toBe(200);
    expect(((await okRes.json()) as z.output<typeof takeawayCardItemSchema>).isPublic).toBe(true);

    mocks.cardFindFirst.mockResolvedValue(null);
    const idorRes = await route(
      new Request(`${TEST_ORIGIN}/api/v1/me/takeaway-cards/${CARD_ID}`, {
        method: "PATCH",
        headers: { ...authedHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ isPublic: true }),
      }),
      ctx,
    );
    expect(idorRes.status).toBe(404);
    expect(((await idorRes.json()) as ErrorBody).errorCode).toBe("NOT_FOUND");
  });
});

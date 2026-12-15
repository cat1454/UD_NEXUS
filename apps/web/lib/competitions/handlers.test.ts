import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, hashToken } from "@/lib/auth/session";

import type { CompetitionPortalDeps } from "./deps";
import {
  PUBLIC_COMPETITION_STATUSES,
  listCompetitionsEndpoint,
  parseCompetitionSort,
} from "./endpoints";
import { createListCompetitionsHandler } from "./handlers";

const NOW = new Date("2026-12-10T01:00:00.000Z");
const ORIGIN = "http://localhost:3000";
const UNIT_ID_1 = "0193b000-0000-7000-8000-000000000101";
const UNIT_ID_2 = "0193b000-0000-7000-8000-000000000102";
const COMP_ID_1 = "0193b000-0000-7000-8000-000000000201";
const COMP_ID_2 = "0193b000-0000-7000-8000-000000000202";
const UNI_ID_1 = "0193b000-0000-7000-8000-000000000301";
const USER_ID = "0193b000-0000-7000-8000-000000000010";
const SESSION_TOKEN = "test-student-session-token-0123456789abcdef";

function makeFakeSession(accountStatus: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
  return {
    id: "0193b000-0000-7000-8000-000000000901",
    userId: USER_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken("csrf"),
    idleTimeoutMinutes: 30,
    lastSeenAt: NOW,
    expiresAt: new Date(NOW.getTime() + 30 * 60_000),
    absoluteExpiresAt: new Date(NOW.getTime() + 12 * 60 * 60_000),
    revokedAt: null,
    revokedReason: null,
    ipAddress: null,
    userAgent: null,
    createdAt: NOW,
    user: {
      id: USER_ID,
      email: "sv@dut.udn.vn",
      schoolEmail: "sv@dut.udn.vn",
      fullName: "Sinh viên thử nghiệm",
      authProvider: "GOOGLE",
      providerSubject: "sub-sv",
      systemRole: "STUDENT",
      universityId: null,
      studentCode: null,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus,
      anonRestrictedUntil: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: null,
      bio: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  };
}

function makeCompetitionRow(
  overrides: Partial<{
    id: string;
    slug: string;
    title: string;
    template: string;
    status: string;
    field: string | null;
    registrationDeadline: Date;
    minTeamSize: number;
    maxTeamSize: number;
    minUniversities: number;
    organizerUnitId: string;
  }> = {},
) {
  return {
    id: overrides.id ?? COMP_ID_1,
    slug: overrides.slug ?? "ud-hackathon-2026",
    title: overrides.title ?? "UD Hackathon 2026",
    template: overrides.template ?? "HACKATHON_48H",
    status: overrides.status ?? "PUBLISHED",
    field: overrides.field === undefined ? "AI & Data" : overrides.field,
    registrationDeadline: overrides.registrationDeadline ?? new Date("2026-12-20T16:59:59.000Z"),
    minTeamSize: overrides.minTeamSize ?? 2,
    maxTeamSize: overrides.maxTeamSize ?? 5,
    minUniversities: overrides.minUniversities ?? 2,
    organizerUnit: {
      id: overrides.organizerUnitId ?? UNIT_ID_1,
      name: "CLB IT DUT",
      unitType: "CLUB",
      university: {
        id: UNI_ID_1,
        code: "DUT",
        name: "Trường Đại học Bách khoa - ĐHĐN",
      },
    },
  };
}

function makeFakeDeps(options?: {
  session?: ReturnType<typeof makeFakeSession> | null;
  rows?: ReturnType<typeof makeCompetitionRow>[];
  total?: number;
  groupedDropSessions?: { competitionId: string; _min: { startsAt: Date | null } }[];
}) {
  const rows = options?.rows ?? [];
  const total = options?.total ?? rows.length;
  const groupedDropSessions = options?.groupedDropSessions ?? [];
  const activeSession = options?.session ?? null;

  const authFindUnique = vi.fn().mockResolvedValue(activeSession);
  const authUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const findMany = vi.fn().mockResolvedValue(rows);
  const count = vi.fn().mockResolvedValue(total);
  const groupBy = vi.fn().mockResolvedValue(groupedDropSessions);
  const transaction = vi.fn((queries: Promise<unknown>[]) => Promise.all(queries));

  const prisma = {
    authSession: { findUnique: authFindUnique, updateMany: authUpdateMany },
    competition: { findMany, count },
    dropSession: { groupBy },
    $transaction: transaction,
  } as unknown as PrismaClient;

  const deps: CompetitionPortalDeps = {
    prisma: () => prisma,
    now: () => NOW,
  };

  return { deps, findMany, count, groupBy };
}

describe("parseCompetitionSort", () => {
  it("chấp nhận một hoặc nhiều trường hợp lệ cách nhau bởi dấu chấm phẩy", () => {
    expect(parseCompetitionSort("registrationDeadline,asc")).toEqual([
      { field: "registrationDeadline", direction: "asc" },
    ]);
    expect(parseCompetitionSort("status,desc; title,asc")).toEqual([
      { field: "status", direction: "desc" },
      { field: "title", direction: "asc" },
    ]);
  });

  it("từ chối cú pháp sai, trường lạ, hướng lạ hoặc trùng trường", () => {
    expect(parseCompetitionSort("")).toBeNull();
    expect(parseCompetitionSort("registrationDeadline")).toBeNull();
    expect(parseCompetitionSort("registrationDeadline,up")).toBeNull();
    expect(parseCompetitionSort("secretField,asc")).toBeNull();
    expect(parseCompetitionSort("title,asc;")).toBeNull();
    expect(parseCompetitionSort("title,asc;title,desc")).toBeNull();
  });
});

describe("API-16 GET /api/v1/competitions", () => {
  it("đăng ký endpoint trong OpenAPI 3.1", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    const paths = doc.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths["/api/v1/competitions"]?.get?.operationId).toBe("API-16");
  });

  it("trả 400 VALIDATION_ERROR khi status=DRAFT hoặc tham số query không hợp lệ", async () => {
    const { deps, findMany } = makeFakeDeps();
    const handler = apiRoute(listCompetitionsEndpoint, createListCompetitionsHandler(deps));

    const badStatus = await handler(new Request(`${ORIGIN}/api/v1/competitions?status=DRAFT`));
    expect(badStatus.status).toBe(400);
    const badStatusBody = (await badStatus.json()) as ErrorBody;
    expect(badStatusBody.errorCode).toBe("VALIDATION_ERROR");

    const badUuid = await handler(
      new Request(`${ORIGIN}/api/v1/competitions?organizerUnitId=not-a-uuid`),
    );
    expect(badUuid.status).toBe(400);

    const badSize = await handler(new Request(`${ORIGIN}/api/v1/competitions?size=101`));
    expect(badSize.status).toBe(400);

    const badSort = await handler(new Request(`${ORIGIN}/api/v1/competitions?sort=invalid,asc`));
    expect(badSort.status).toBe(400);

    expect(findMany).not.toHaveBeenCalled();
  });

  it("lọc chỉ các trạng thái PUBLISHED trở lên, ánh xạ bộ lọc/sort/phân trang và gom nextDropSessionAt không N+1", async () => {
    const nextAt = new Date("2026-12-12T13:00:00.000Z");
    const rows = [
      makeCompetitionRow({ id: COMP_ID_1, slug: "comp-1", title: "Cuộc thi 1" }),
      makeCompetitionRow({
        id: COMP_ID_2,
        slug: "comp-2",
        title: "Cuộc thi 2",
        status: "JUDGING",
        organizerUnitId: UNIT_ID_2,
      }),
    ];
    const { deps, findMany, count, groupBy } = makeFakeDeps({
      rows,
      total: 5,
      groupedDropSessions: [{ competitionId: COMP_ID_1, _min: { startsAt: nextAt } }],
    });

    const handler = apiRoute(listCompetitionsEndpoint, createListCompetitionsHandler(deps));
    const response = await handler(
      new Request(
        `${ORIGIN}/api/v1/competitions?organizerUnitId=${UNIT_ID_1}&field=AI%20%26%20Data&keyword=Cu%E1%BB%99c&page=2&size=2&sort=title,desc;createdAt,asc`,
      ),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: {
        id: string;
        slug: string;
        nextDropSessionAt: string | null;
        interSchoolRequirement: {
          minTeamSize: number;
          maxTeamSize: number;
          minUniversities: number;
        };
      }[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };

    expect(body.meta).toEqual({ page: 2, size: 2, total: 5, totalPages: 3 });
    expect(body.data).toHaveLength(2);
    expect(body.data[0]?.nextDropSessionAt).toBe(nextAt.toISOString());
    expect(body.data[1]?.nextDropSessionAt).toBeNull();
    expect(body.data[0]?.interSchoolRequirement).toEqual({
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
    });

    const findManyArg = findMany.mock.calls[0]?.[0] as {
      where: { status: { in: string[] }; organizerUnitId: string };
      orderBy: Record<string, string>[];
      skip: number;
      take: number;
    };
    expect(findManyArg.where.status).toEqual({ in: [...PUBLIC_COMPETITION_STATUSES] });
    expect(findManyArg.where.organizerUnitId).toBe(UNIT_ID_1);
    expect(findManyArg.orderBy).toEqual([{ title: "desc" }, { createdAt: "asc" }, { id: "asc" }]);
    expect(findManyArg.skip).toBe(2);
    expect(findManyArg.take).toBe(2);
    expect(count).toHaveBeenCalledTimes(1);
    expect(groupBy).toHaveBeenCalledTimes(1);
  });

  it("không gọi dropSession.groupBy khi trang kết quả rỗng", async () => {
    const { deps, groupBy } = makeFakeDeps({ rows: [], total: 0 });
    const handler = apiRoute(listCompetitionsEndpoint, createListCompetitionsHandler(deps));

    const response = await handler(new Request(`${ORIGIN}/api/v1/competitions`));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: unknown[]; meta: { total: number } };
    expect(body.data).toEqual([]);
    expect(body.meta.total).toBe(0);
    expect(groupBy).not.toHaveBeenCalled();
  });

  it("trả 403 ACCOUNT_SUSPENDED cho tài khoản bị khóa và vẫn trả 200 cho Guest/cookie không hợp lệ", async () => {
    const suspended = makeFakeDeps({ session: makeFakeSession("SUSPENDED") });
    const suspendedHandler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler(suspended.deps),
    );
    const suspendedRes = await suspendedHandler(
      new Request(`${ORIGIN}/api/v1/competitions`, {
        headers: { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` },
      }),
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
    expect(suspended.findMany).not.toHaveBeenCalled();

    const invalidCookie = makeFakeDeps({ session: null, rows: [makeCompetitionRow()] });
    const guestHandler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler(invalidCookie.deps),
    );
    const guestRes = await guestHandler(
      new Request(`${ORIGIN}/api/v1/competitions`, {
        headers: { cookie: `${SESSION_COOKIE}=invalid` },
      }),
    );
    expect(guestRes.status).toBe(200);
  });

  it("chặn ký tự NUL (\\u0000) ở field và keyword bằng 400 VALIDATION_ERROR kèm đúng tên trường", async () => {
    const { deps, findMany } = makeFakeDeps();
    const handler = apiRoute(listCompetitionsEndpoint, createListCompetitionsHandler(deps));

    const badField = await handler(new Request(`${ORIGIN}/api/v1/competitions?field=AI%00Data`));
    expect(badField.status).toBe(400);
    const badFieldBody = (await badField.json()) as ErrorBody & {
      details?: { fields?: { field: string }[] };
    };
    expect(badFieldBody.errorCode).toBe("VALIDATION_ERROR");
    expect(badFieldBody.details?.fields?.some((item) => item.field === "field")).toBe(true);

    const badKeyword = await handler(new Request(`${ORIGIN}/api/v1/competitions?keyword=Hack%00`));
    expect(badKeyword.status).toBe(400);
    const badKeywordBody = (await badKeyword.json()) as ErrorBody & {
      details?: { fields?: { field: string }[] };
    };
    expect(badKeywordBody.errorCode).toBe("VALIDATION_ERROR");
    expect(badKeywordBody.details?.fields?.some((item) => item.field === "keyword")).toBe(true);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("thoát ký tự đại diện LIKE (%, _, \\) trong field và keyword", async () => {
    const { deps, findMany } = makeFakeDeps({ rows: [], total: 0 });
    const handler = apiRoute(listCompetitionsEndpoint, createListCompetitionsHandler(deps));

    const res = await handler(
      new Request(`${ORIGIN}/api/v1/competitions?field=AI%25_x%5Cy&keyword=50%25_test%5C`),
    );
    expect(res.status).toBe(200);
    const whereArg = (
      findMany.mock.calls[0]?.[0] as {
        where: {
          field: { equals: string; mode: string };
          OR: Record<string, unknown>[];
        };
      }
    ).where;
    expect(whereArg.field).toEqual({ equals: "AI\\%\\_x\\\\y", mode: "insensitive" });
    expect(whereArg.OR).toEqual([
      { title: { contains: "50\\%\\_test\\\\", mode: "insensitive" } },
      { slug: { contains: "50\\%\\_test\\\\", mode: "insensitive" } },
      { organizerUnit: { name: { contains: "50\\%\\_test\\\\", mode: "insensitive" } } },
    ]);
  });
});

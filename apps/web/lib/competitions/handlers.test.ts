import { createHash, createHmac } from "node:crypto";

import { DROP_COLLECTING_MS, type ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, hashToken } from "@/lib/auth/session";

import type { CompetitionDetailDeps, CompetitionPortalDeps } from "./deps";
import {
  PUBLIC_COMPETITION_STATUSES,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  listCompetitionsEndpoint,
  parseCompetitionSort,
} from "./endpoints";
import {
  createGetCompetitionDetailHandler,
  createGetCompetitionRulesFileHandler,
  createListCompetitionsHandler,
  sanitizePdfFilename,
} from "./handlers";
import { encodeRfc3986Segment, getS3ObjectBytes } from "./storage";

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
      logoFileKey: null,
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

function makeDetailRow(
  overrides: Partial<{
    id: string;
    slug: string;
    status: string;
    organizerUnitId: string;
    rulesFileKey: string | null;
  }> = {},
) {
  return {
    id: overrides.id ?? COMP_ID_1,
    slug: overrides.slug ?? "ud-hackathon-2026",
    title: "UD Hackathon 2026",
    template: "HACKATHON_48H",
    status: overrides.status ?? "PUBLISHED",
    field: "AI & Data",
    registrationDeadline: new Date("2026-12-20T16:59:59.000Z"),
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
    organizerUnitId: overrides.organizerUnitId ?? UNIT_ID_1,
    eligibilitySummary: "Sinh viên các trường thuộc ĐHĐN",
    prizeStructure: "Giải Nhất 20 triệu đồng",
    rulesFileKey:
      overrides.rulesFileKey === undefined
        ? "competitions/ud-hackathon/rules.pdf"
        : overrides.rulesFileKey,
    organizerUnit: {
      id: overrides.organizerUnitId ?? UNIT_ID_1,
      name: "CLB IT DUT",
      unitType: "CLUB",
      logoFileKey: null,
      university: {
        id: UNI_ID_1,
        code: "DUT",
        name: "Trường Đại học Bách khoa - ĐHĐN",
      },
    },
    rounds: [
      {
        id: "0193b000-0000-7000-8000-000000000401",
        seq: 1,
        name: "Vòng Ý tưởng",
        status: "OPEN",
        opensAt: new Date("2026-12-01T00:00:00.000Z"),
        submissionDeadline: new Date("2026-12-21T16:59:59.000Z"),
        extensionCount: 0,
        judgingDeadline: new Date("2026-12-25T16:59:59.000Z"),
        mentoringEnabled: true,
        mentorSessionsPerTeam: 2,
        resultsPublishAt: null,
        resultsPublishedAt: null,
      },
    ],
    rubricCriteria: [
      {
        id: "0193b000-0000-7000-8000-000000000501",
        name: "Tính sáng tạo",
        description: "Ý tưởng mới mẻ",
        tieBreakPriority: 1,
        displayOrder: 1,
      },
    ],
    dropSessions: [
      {
        id: "0193b000-0000-7000-8000-000000000601",
        startsAt: new Date(NOW.getTime() - 60_000),
        batch: 0,
        status: "COLLECTING",
      },
    ],
  };
}

function makeDetailFakeDeps(options?: {
  session?: ReturnType<typeof makeFakeSession> | null;
  competition?: ReturnType<typeof makeDetailRow> | null;
  organizerUnits?: { organizerUnitId: string; role: string }[];
  assignedRole?: string;
  pdfBytes?: Uint8Array | null;
}) {
  const activeSession = options?.session ?? null;
  const authFindUnique = vi.fn().mockResolvedValue(activeSession);
  const authUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const compFindUnique = vi.fn().mockResolvedValue(options?.competition ?? null);
  const orgFindMany = vi.fn().mockResolvedValue(options?.organizerUnits ?? []);
  const readRulesFile = vi
    .fn()
    .mockResolvedValue(
      options?.pdfBytes === undefined ? new Uint8Array([37, 80, 68, 70]) : options.pdfBytes,
    );

  const prisma = {
    authSession: { findUnique: authFindUnique, updateMany: authUpdateMany },
    competition: { findUnique: compFindUnique },
    competitionOrganizer: {
      findFirst: () => Promise.resolve(null),
      findMany: () =>
        Promise.resolve(
          options?.assignedRole === undefined || !options.competition
            ? []
            : [{ competitionId: options.competition.id, role: options.assignedRole }],
        ),
    },
    organizerMember: { findMany: orgFindMany },
    invitation: { findMany: vi.fn().mockResolvedValue([]) },
  } as unknown as PrismaClient;

  const deps: CompetitionDetailDeps = {
    prisma: () => prisma,
    now: () => NOW,
    readRulesFile,
  };

  return { deps, compFindUnique, orgFindMany, readRulesFile };
}

describe("API-17 GET /api/v1/competitions/{slug}", () => {
  it("đăng ký endpoint trong OpenAPI 3.1", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    const paths = doc.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths["/api/v1/competitions/{slug}"]?.get?.operationId).toBe("API-17");
  });

  it("chặn slug chứa \\u0000 hoặc ký tự không hợp lệ bằng 400 VALIDATION_ERROR kèm tên trường", async () => {
    const { deps, compFindUnique } = makeDetailFakeDeps();
    const handler = apiRoute(getCompetitionDetailEndpoint, createGetCompetitionDetailHandler(deps));

    const nulRes = await handler(new Request(`${ORIGIN}/api/v1/competitions/bad%00slug`), {
      params: Promise.resolve({ slug: "bad\u0000slug" }),
    });
    expect(nulRes.status).toBe(400);
    const nulBody = (await nulRes.json()) as ErrorBody & {
      details?: { fields?: { field: string }[] };
    };
    expect(nulBody.errorCode).toBe("VALIDATION_ERROR");
    expect(nulBody.details?.fields?.some((item) => item.field === "slug")).toBe(true);

    const spaceRes = await handler(new Request(`${ORIGIN}/api/v1/competitions/bad%20slug`), {
      params: Promise.resolve({ slug: "bad slug" }),
    });
    expect(spaceRes.status).toBe(400);
    expect(compFindUnique).not.toHaveBeenCalled();
  });

  it("trả 403 ACCOUNT_SUSPENDED cho tài khoản bị khóa", async () => {
    const { deps, compFindUnique } = makeDetailFakeDeps({
      session: makeFakeSession("SUSPENDED"),
      competition: makeDetailRow(),
    });
    const handler = apiRoute(getCompetitionDetailEndpoint, createGetCompetitionDetailHandler(deps));

    const res = await handler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`, {
        headers: { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` },
      }),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
    expect(compFindUnique).not.toHaveBeenCalled();
  });

  it("trả 200 cho Guest với cuộc thi PUBLISHED và dùng mốc now - 2 phút cho Phiên ghép đội", async () => {
    const { deps, compFindUnique, orgFindMany } = makeDetailFakeDeps({
      competition: makeDetailRow(),
    });
    const handler = apiRoute(getCompetitionDetailEndpoint, createGetCompetitionDetailHandler(deps));

    const res = await handler(new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`), {
      params: Promise.resolve({ slug: "ud-hackathon-2026" }),
    });
    expect(res.status).toBe(200);
    expect(orgFindMany).not.toHaveBeenCalled();

    const body = (await res.json()) as {
      slug: string;
      eligibilitySummary: string | null;
      prizeStructure: string | null;
      rulesFileUrl: string | null;
      rounds: { seq: number }[];
      rubricCriteria: { name: string }[];
      dropSessions: { status: string }[];
    };
    expect(body.slug).toBe("ud-hackathon-2026");
    expect(body.eligibilitySummary).toBe("Sinh viên các trường thuộc ĐHĐN");
    expect(body.prizeStructure).toBe("Giải Nhất 20 triệu đồng");
    expect(body.rulesFileUrl).toBe("/api/v1/competitions/ud-hackathon-2026/rules-file");
    expect(body.rounds).toHaveLength(1);
    expect(body.rubricCriteria).toHaveLength(1);
    expect(body.dropSessions[0]?.status).toBe("COLLECTING");

    const queryArg = compFindUnique.mock.calls[0]?.[0] as {
      select: {
        dropSessions: {
          where: { isTrial: boolean; startsAt: { gte: Date }; status: { notIn: string[] } };
        };
      };
    };
    expect(queryArg.select.dropSessions.where.isTrial).toBe(false);
    expect(queryArg.select.dropSessions.where.startsAt.gte.getTime()).toBe(
      NOW.getTime() - DROP_COLLECTING_MS,
    );
    expect(queryArg.select.dropSessions.where.status.notIn).toEqual(["CLOSED", "POSTPONED"]);
  });

  it("trả 404 NOT_FOUND với DRAFT cho Guest/ngoài đơn vị, và 200 cho BTC đúng đơn vị", async () => {
    const guestDeps = makeDetailFakeDeps({
      competition: makeDetailRow({ status: "DRAFT", rulesFileKey: null }),
    });
    const guestHandler = apiRoute(
      getCompetitionDetailEndpoint,
      createGetCompetitionDetailHandler(guestDeps.deps),
    );
    const guestRes = await guestHandler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(guestRes.status).toBe(404);

    const otherUnitDeps = makeDetailFakeDeps({
      session: makeFakeSession("ACTIVE"),
      competition: makeDetailRow({ status: "DRAFT", organizerUnitId: UNIT_ID_1 }),
      organizerUnits: [{ organizerUnitId: UNIT_ID_2, role: "LEAD" }],
    });
    const otherHandler = apiRoute(
      getCompetitionDetailEndpoint,
      createGetCompetitionDetailHandler(otherUnitDeps.deps),
    );
    const otherRes = await otherHandler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`, {
        headers: { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` },
      }),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(otherRes.status).toBe(404);

    const btcDeps = makeDetailFakeDeps({
      session: makeFakeSession("ACTIVE"),
      competition: makeDetailRow({
        status: "DRAFT",
        organizerUnitId: UNIT_ID_1,
        rulesFileKey: null,
      }),
      organizerUnits: [{ organizerUnitId: UNIT_ID_1, role: "COLLABORATOR" }],
      assignedRole: "COLLABORATOR",
    });
    const btcHandler = apiRoute(
      getCompetitionDetailEndpoint,
      createGetCompetitionDetailHandler(btcDeps.deps),
    );
    const btcRes = await btcHandler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`, {
        headers: { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` },
      }),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(btcRes.status).toBe(200);
    const btcBody = (await btcRes.json()) as { status: string; rulesFileUrl: string | null };
    expect(btcBody.status).toBe("DRAFT");
    expect(btcBody.rulesFileUrl).toBeNull();
  });
});

describe("API-18 GET /api/v1/competitions/{slug}/rules-file", () => {
  it("đăng ký endpoint trong OpenAPI 3.1 kèm media type application/pdf nhị phân", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    const paths = doc.paths as Record<
      string,
      Record<
        string,
        {
          operationId?: string;
          responses?: Record<
            string,
            {
              description?: string;
              headers?: Record<string, unknown>;
              content?: Record<string, { schema?: unknown }>;
            }
          >;
        }
      >
    >;
    const operation = paths["/api/v1/competitions/{slug}/rules-file"]?.get;
    expect(operation?.operationId).toBe("API-18");
    const okResponse = operation?.responses?.["200"];
    expect(okResponse?.description).toContain("application/pdf");
    expect(okResponse?.headers).toHaveProperty("X-Correlation-Id");
    expect(okResponse?.content?.["application/pdf"]?.schema).toEqual({
      type: "string",
      format: "binary",
    });
  });

  it("làm sạch tên tệp PDF chứa ký tự đặc biệt và UTF-8 mà không làm hỏng Content-Disposition", () => {
    expect(sanitizePdfFilename('bad"\r\n/\\;name')).toBe("badname.pdf");
    expect(sanitizePdfFilename("ud-hackathon-2026-rules.pdf")).toBe("ud-hackathon-2026-rules.pdf");
    expect(sanitizePdfFilename("...")).toBe("rules.pdf");

    for (const rawName of [
      "rules(1).pdf",
      "rules!.pdf",
      "rules 1.pdf",
      "thể lệ cuộc thi (bản 1)!.pdf",
    ]) {
      const safeName = sanitizePdfFilename(rawName);
      expect(safeName).toMatch(/^[A-Za-z0-9._-]+\.pdf$/);
      const res = new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
      expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${safeName}"`);
      expect(res.headers.get("content-disposition")).toContain("attachment;");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("trả 200 application/pdf với đầy đủ header bảo mật và X-Correlation-Id", async () => {
    const pdfPayload = new TextEncoder().encode("%PDF-1.7\n");
    const { deps, readRulesFile } = makeDetailFakeDeps({
      competition: makeDetailRow(),
      pdfBytes: pdfPayload,
    });
    const handler = apiRoute(
      getCompetitionRulesFileEndpoint,
      createGetCompetitionRulesFileHandler(deps),
    );

    const res = await handler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026/rules-file`, {
        headers: { "x-correlation-id": "corr-t019-unit-1234" },
      }),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="ud-hackathon-2026-rules.pdf"',
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-correlation-id")).toBe("corr-t019-unit-1234");
    expect(readRulesFile).toHaveBeenCalledWith("competitions/ud-hackathon/rules.pdf");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(pdfPayload);
  });

  it("trả 404 khi thiếu rulesFileKey, tệp không có trên storage, hoặc DRAFT ngoài BTC", async () => {
    const noKey = makeDetailFakeDeps({ competition: makeDetailRow({ rulesFileKey: null }) });
    const noKeyHandler = apiRoute(
      getCompetitionRulesFileEndpoint,
      createGetCompetitionRulesFileHandler(noKey.deps),
    );
    expect(
      (
        await noKeyHandler(
          new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026/rules-file`),
          { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
        )
      ).status,
    ).toBe(404);
    expect(noKey.readRulesFile).not.toHaveBeenCalled();

    const missingObject = makeDetailFakeDeps({
      competition: makeDetailRow(),
      pdfBytes: null,
    });
    const missingHandler = apiRoute(
      getCompetitionRulesFileEndpoint,
      createGetCompetitionRulesFileHandler(missingObject.deps),
    );
    expect(
      (
        await missingHandler(
          new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026/rules-file`),
          { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
        )
      ).status,
    ).toBe(404);

    const draftGuest = makeDetailFakeDeps({
      competition: makeDetailRow({ status: "DRAFT" }),
    });
    const draftHandler = apiRoute(
      getCompetitionRulesFileEndpoint,
      createGetCompetitionRulesFileHandler(draftGuest.deps),
    );
    expect(
      (
        await draftHandler(
          new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026/rules-file`),
          { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
        )
      ).status,
    ).toBe(404);
    expect(draftGuest.readRulesFile).not.toHaveBeenCalled();
  });

  it("ký AWS SigV4 khi đọc đối tượng từ S3/MinIO và trả null khi 404", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));

    const config = {
      endpoint: "http://localhost:9000",
      region: "us-east-1",
      accessKeyId: "udnexus",
      secretAccessKey: "secret",
      bucket: "ud-nexus-local",
      forcePathStyle: true,
    };

    const okBytes = await getS3ObjectBytes("rules/comp.pdf", config, NOW, fetchMock);
    expect(okBytes).toEqual(new Uint8Array([1, 2, 3]));
    const [firstUrl, firstInit] = fetchMock.mock.calls[0] as [
      string,
      { method: string; headers: Record<string, string> },
    ];
    expect(firstUrl).toBe("http://localhost:9000/ud-nexus-local/rules/comp.pdf");
    expect(firstInit.method).toBe("GET");
    expect(firstInit.headers.Authorization).toContain(
      "AWS4-HMAC-SHA256 Credential=udnexus/20261210/",
    );

    const notFound = await getS3ObjectBytes("rules/missing.pdf", config, NOW, fetchMock);
    expect(notFound).toBeNull();
  });

  it("chuẩn hóa mã hóa RFC 3986 và khớp chính xác chữ ký AWS SigV4 cho các tên tệp đặc biệt", async () => {
    const config = {
      endpoint: "http://localhost:9000",
      region: "us-east-1",
      accessKeyId: "udnexus",
      secretAccessKey: "secret-key-test",
      bucket: "ud-nexus-local",
      forcePathStyle: true,
    };

    const emptyPayloadHash = createHash("sha256").update("").digest("hex");
    const amzDate = "20261210T010000Z";
    const dateStamp = "20261210";

    function computeExpectedSignature(canonicalUri: string): string {
      const canonicalHeaders = [
        "host:localhost:9000",
        `x-amz-content-sha256:${emptyPayloadHash}`,
        `x-amz-date:${amzDate}`,
      ].join("\n");
      const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
      const canonicalRequest = [
        "GET",
        canonicalUri,
        "",
        `${canonicalHeaders}\n`,
        signedHeaders,
        emptyPayloadHash,
      ].join("\n");
      const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
      const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        credentialScope,
        createHash("sha256").update(canonicalRequest, "utf8").digest("hex"),
      ].join("\n");
      const kDate = createHmac("sha256", `AWS4${config.secretAccessKey}`)
        .update(dateStamp, "utf8")
        .digest();
      const kRegion = createHmac("sha256", kDate).update(config.region, "utf8").digest();
      const kService = createHmac("sha256", kRegion).update("s3", "utf8").digest();
      const kSigning = createHmac("sha256", kService).update("aws4_request", "utf8").digest();
      return createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
    }

    const cases: readonly { key: string; expectedEncodedKey: string }[] = [
      { key: "rules.pdf", expectedEncodedKey: "rules.pdf" },
      { key: "rules(1).pdf", expectedEncodedKey: "rules%281%29.pdf" },
      {
        key: "competitions/ud-2026/rules(1).pdf",
        expectedEncodedKey: "competitions/ud-2026/rules%281%29.pdf",
      },
      { key: "rules!.pdf", expectedEncodedKey: "rules%21.pdf" },
      {
        key: "competitions/ud-2026/rules!.pdf",
        expectedEncodedKey: "competitions/ud-2026/rules%21.pdf",
      },
      {
        key: "/competitions/ud-2026/thể lệ '26* bản 1.pdf",
        expectedEncodedKey:
          "competitions/ud-2026/th%E1%BB%83%20l%E1%BB%87%20%2726%2A%20b%E1%BA%A3n%201.pdf",
      },
    ];

    expect(encodeRfc3986Segment("a!'()* b")).toBe("a%21%27%28%29%2A%20b");

    for (const testCase of cases) {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 }));

      const bytes = await getS3ObjectBytes(testCase.key, config, NOW, fetchMock);
      expect(bytes).toEqual(new Uint8Array([37, 80, 68, 70]));

      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
        string,
        { method: string; headers: Record<string, string> },
      ];

      const expectedCanonicalUri = `/ud-nexus-local/${testCase.expectedEncodedKey}`;
      expect(calledUrl).toBe(`http://localhost:9000${expectedCanonicalUri}`);
      expect(new URL(calledUrl).pathname).not.toContain("//");
      expect(calledUrl).not.toContain("%25");

      const expectedSig = computeExpectedSignature(expectedCanonicalUri);
      expect(calledInit.headers.Authorization).toBe(
        `AWS4-HMAC-SHA256 Credential=udnexus/20261210/us-east-1/s3/aws4_request, ` +
          `SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${expectedSig}`,
      );
    }
  });
});

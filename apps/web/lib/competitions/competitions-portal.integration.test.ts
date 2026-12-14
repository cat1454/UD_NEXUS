// Test tích hợp T-018 trên PostgreSQL thật: API-16 & API-45 (G01, N01, QT4).
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth/session";
import { listDropSessionsEndpoint } from "@/lib/drop-sessions/endpoints";
import { createListDropSessionsHandler } from "@/lib/drop-sessions/handlers";

import { listCompetitionsEndpoint } from "./endpoints";
import { createListCompetitionsHandler } from "./handlers";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-10T02:00:00.000Z");

let db: TestDatabase;
let prisma: PrismaClient;
let unitVkuId: string;
let publishedCompId: string;
let judgingCompId: string;
let draftCompId: string;
let studentCookie: string;
let suspendedCookie: string;
let studentId: string;
let otherStudentId: string;

function withQueryCounter(client: PrismaClient): {
  countedPrisma: PrismaClient;
  getCount: () => number;
  reset: () => void;
} {
  let count = 0;
  const extended = client.$extends({
    query: {
      $allModels: {
        $allOperations({ args, query }) {
          count += 1;
          return query(args);
        },
      },
    },
  });
  return {
    countedPrisma: extended as unknown as PrismaClient,
    getCount: () => count,
    reset: () => {
      count = 0;
    },
  };
}

beforeAll(async () => {
  db = await createTestDatabase("it_t018");
  prisma = db.prisma;
  const f = createTestFactories(prisma, { namespace: "t018" });

  const dut = await f.university({ code: "DUT", name: "Trường ĐH Bách khoa - ĐHĐN" });
  const vku = await f.university({ code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" });

  const btcLead = await f.user({ systemRole: "STAFF", verificationStatus: "MANUALLY_VERIFIED" });
  const student = await f.user({
    systemRole: "STUDENT",
    universityId: dut.id,
    verificationStatus: "DOMAIN_VERIFIED",
  });
  const otherStudent = await f.user({
    systemRole: "STUDENT",
    universityId: vku.id,
    verificationStatus: "DOMAIN_VERIFIED",
  });
  studentId = student.id;
  otherStudentId = otherStudent.id;

  const session = await createSession(prisma, {
    userId: student.id,
    systemRole: student.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  studentCookie = `${SESSION_COOKIE}=${session.token}`;

  const suspendedUser = await f.user({
    systemRole: "STUDENT",
    universityId: dut.id,
    verificationStatus: "DOMAIN_VERIFIED",
    accountStatus: "SUSPENDED",
  });
  const suspendedSession = await createSession(prisma, {
    userId: suspendedUser.id,
    systemRole: suspendedUser.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  suspendedCookie = `${SESSION_COOKIE}=${suspendedSession.token}`;

  const unitDut = await f.organizerUnit({
    universityId: dut.id,
    contactUserId: btcLead.id,
    name: "CLB IT Bách khoa",
    unitType: "CLUB",
    status: "APPROVED",
  });
  const unitVku = await f.organizerUnit({
    universityId: vku.id,
    contactUserId: btcLead.id,
    name: "Đoàn trường VKU",
    unitType: "YOUTH_UNION",
    status: "APPROVED",
  });
  unitVkuId = unitVku.id;

  const compDraft = await f.competition({
    organizerUnitId: unitDut.id,
    createdById: btcLead.id,
    slug: "cuoc-thi-nhap-bi-mat",
    title: "Cuộc thi nháp bí mật",
    status: "DRAFT",
    field: "AI & Data",
    registrationDeadline: new Date("2026-12-15T10:00:00.000Z"),
  });
  draftCompId = compDraft.id;

  const compPublished = await f.competition({
    organizerUnitId: unitDut.id,
    createdById: btcLead.id,
    slug: "ud-hackathon-2026",
    title: "UD Hackathon 2026",
    status: "PUBLISHED",
    field: "AI & Data",
    registrationDeadline: new Date("2026-12-18T10:00:00.000Z"),
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
  });
  publishedCompId = compPublished.id;

  const compJudging = await f.competition({
    organizerUnitId: unitVku.id,
    createdById: btcLead.id,
    slug: "vku-startup-challenge",
    title: "VKU Startup Challenge",
    status: "JUDGING",
    field: "Khởi nghiệp",
    registrationDeadline: new Date("2026-12-12T10:00:00.000Z"),
  });
  judgingCompId = compJudging.id;

  await f.competition({
    organizerUnitId: unitDut.id,
    createdById: btcLead.id,
    slug: "archived-challenge",
    title: "Archived Challenge",
    status: "ARCHIVED",
    field: "AI & Data",
    registrationDeadline: new Date("2026-12-25T10:00:00.000Z"),
  });

  // Phiên ghép đội: quá khứ, thử nghiệm, đã đóng và sắp tới cho compPublished
  await f.dropSession({
    competitionId: publishedCompId,
    startsAt: new Date("2026-12-09T13:00:00.000Z"),
    status: "CLOSED",
    isTrial: false,
    promptSnapshot: "Phiên quá khứ",
  });
  await f.dropSession({
    competitionId: publishedCompId,
    startsAt: new Date("2026-12-11T13:00:00.000Z"),
    status: "SCHEDULED",
    isTrial: true,
    promptSnapshot: "Phiên thử nghiệm",
  });
  await f.dropSession({
    competitionId: publishedCompId,
    startsAt: new Date("2026-12-11T14:00:00.000Z"),
    status: "POSTPONED",
    isTrial: false,
    promptSnapshot: "Phiên bị hoãn",
  });
  const upcomingSession1 = await f.dropSession({
    competitionId: publishedCompId,
    startsAt: new Date("2026-12-12T13:00:00.000Z"),
    status: "COLLECTING",
    isTrial: false,
    promptSnapshot: "Đề bài phiên chính thức 1",
  });
  await f.dropSession({
    competitionId: publishedCompId,
    startsAt: new Date("2026-12-14T13:00:00.000Z"),
    status: "SCHEDULED",
    isTrial: false,
    promptSnapshot: "Đề bài phiên chính thức 2",
  });
  // Phiên của cuộc thi DRAFT — tuyệt đối không được lộ
  await f.dropSession({
    competitionId: draftCompId,
    startsAt: new Date("2026-12-12T15:00:00.000Z"),
    status: "SCHEDULED",
    isTrial: false,
    promptSnapshot: "Đề bài nháp bí mật",
  });

  // Đăng ký của sinh viên hiện tại và sinh viên khác
  await f.dropRegistration({
    sessionId: upcomingSession1.id,
    userId: studentId,
    universityId: dut.id,
    kind: "INDIVIDUAL",
    primaryAxis: "TECH_DATA",
    secondaryAxis: "PEOPLE_EXPERIENCE",
    filterStatus: "ACCEPTED",
  });
  await f.dropRegistration({
    sessionId: upcomingSession1.id,
    userId: otherStudentId,
    universityId: vku.id,
    kind: "INDIVIDUAL",
    primaryAxis: "BUSINESS_MODEL",
    filterStatus: "PENDING",
  });
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

describe("API-16 GET /api/v1/competitions (integration)", () => {
  it("loại bỏ cuộc thi DRAFT, tính đúng nextDropSessionAt và chặn status=DRAFT", async () => {
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

    const draftRes = await handler(new Request(`${ORIGIN}/api/v1/competitions?status=DRAFT`));
    expect(draftRes.status).toBe(400);
    expect(((await draftRes.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");

    const res = await handler(new Request(`${ORIGIN}/api/v1/competitions`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        id: string;
        slug: string;
        status: string;
        nextDropSessionAt: string | null;
        interSchoolRequirement: {
          minTeamSize: number;
          maxTeamSize: number;
          minUniversities: number;
        };
        organizerUnit: { id: string; university: { code: string } };
      }[];
      meta: { total: number; totalPages: number };
    };

    expect(body.meta.total).toBe(3);
    expect(body.data.some((c) => c.slug === "cuoc-thi-nhap-bi-mat")).toBe(false);

    const published = body.data.find((c) => c.id === publishedCompId);
    expect(published?.nextDropSessionAt).toBe("2026-12-12T13:00:00.000Z");
    expect(published?.interSchoolRequirement).toEqual({
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    });
    expect(published?.organizerUnit.university.code).toBe("DUT");

    const judging = body.data.find((c) => c.id === judgingCompId);
    expect(judging?.nextDropSessionAt).toBeNull();
  });

  it("hỗ trợ lọc organizerUnitId, status, field, keyword, phân trang và sort đa trường", async () => {
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

    const byUnit = await handler(
      new Request(`${ORIGIN}/api/v1/competitions?organizerUnitId=${unitVkuId}&status=JUDGING`),
    );
    const byUnitBody = (await byUnit.json()) as { data: { id: string }[]; meta: { total: number } };
    expect(byUnitBody.meta.total).toBe(1);
    expect(byUnitBody.data[0]?.id).toBe(judgingCompId);

    const byFieldAndSort = await handler(
      new Request(
        `${ORIGIN}/api/v1/competitions?field=ai%20%26%20data&sort=registrationDeadline,desc;title,asc&page=1&size=1`,
      ),
    );
    const page1 = (await byFieldAndSort.json()) as {
      data: { slug: string }[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(page1.meta).toEqual({ page: 1, size: 1, total: 2, totalPages: 2 });
    expect(page1.data[0]?.slug).toBe("archived-challenge");

    const byKeyword = await handler(new Request(`${ORIGIN}/api/v1/competitions?keyword=Hackathon`));
    const keywordBody = (await byKeyword.json()) as { data: { id: string }[] };
    expect(keywordBody.data.map((c) => c.id)).toEqual([publishedCompId]);
  });

  it("không phát sinh truy vấn N+1 khi số lượng cuộc thi tăng", async () => {
    const { countedPrisma, getCount, reset } = withQueryCounter(prisma);
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => countedPrisma, now: () => NOW }),
    );

    reset();
    await handler(new Request(`${ORIGIN}/api/v1/competitions?size=1`));
    const queriesForOne = getCount();

    reset();
    await handler(new Request(`${ORIGIN}/api/v1/competitions?size=20`));
    const queriesForMany = getCount();

    expect(queriesForOne).toBe(3);
    expect(queriesForMany).toBe(3);
  });

  it("chặn wildcard LIKE (%, _, \\) trên PostgreSQL 17 nhưng vẫn giữ không phân biệt hoa thường", async () => {
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

    for (const badField of ["AI%", "%", "AI_Data"]) {
      const res = await handler(
        new Request(`${ORIGIN}/api/v1/competitions?field=${encodeURIComponent(badField)}`),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { meta: { total: number } };
      expect(body.meta.total).toBe(0);
    }

    const exactInsensitive = await handler(
      new Request(`${ORIGIN}/api/v1/competitions?field=${encodeURIComponent("ai & data")}`),
    );
    expect(exactInsensitive.status).toBe(200);
    expect(((await exactInsensitive.json()) as { meta: { total: number } }).meta.total).toBe(2);

    for (const badKeyword of ["%", "_", "\\"]) {
      const res = await handler(
        new Request(`${ORIGIN}/api/v1/competitions?keyword=${encodeURIComponent(badKeyword)}`),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { meta: { total: number } };
      expect(body.meta.total).toBe(0);
    }

    const keywordInsensitive = await handler(
      new Request(`${ORIGIN}/api/v1/competitions?keyword=hackathon`),
    );
    expect(keywordInsensitive.status).toBe(200);
    const keywordBody = (await keywordInsensitive.json()) as { data: { id: string }[] };
    expect(keywordBody.data.map((c) => c.id)).toEqual([publishedCompId]);
  });

  it("trả 400 VALIDATION_ERROR khi field hoặc keyword chứa ký tự NUL (\\u0000) và 403 ACCOUNT_SUSPENDED cho tài khoản bị khóa", async () => {
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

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

    const suspendedRes = await handler(
      new Request(`${ORIGIN}/api/v1/competitions`, {
        headers: { cookie: suspendedCookie },
      }),
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});

describe("API-45 GET /api/v1/drop-sessions (integration)", () => {
  it("chỉ trả phiên chính thức của cuộc thi PUBLISHED trở đi và lọc theo competitionId/from/to", async () => {
    const handler = apiRoute(
      listDropSessionsEndpoint,
      createListDropSessionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

    const guestRes = await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?from=2026-12-10T00:00:00.000Z&to=2026-12-15T00:00:00.000Z`,
      ),
    );
    expect(guestRes.status).toBe(200);
    const guestItems = (await guestRes.json()) as Record<string, unknown>[];

    // Không có phiên của compDraft và không có phiên isTrial=true (chỉ còn 3 phiên: POSTPONED, COLLECTING, SCHEDULED)
    expect(guestItems).toHaveLength(3);
    expect(guestItems.every((item) => item.competitionId === publishedCompId)).toBe(true);
    for (const item of guestItems) {
      expect("prompt" in item).toBe(false);
      expect("myRegistration" in item).toBe(false);
    }

    const byDraftComp = await handler(
      new Request(`${ORIGIN}/api/v1/drop-sessions?competitionId=${draftCompId}`),
    );
    expect(await byDraftComp.json()).toEqual([]);
  });

  it("trả prompt và myRegistration của chính người dùng khi đã đăng nhập", async () => {
    const handler = apiRoute(
      listDropSessionsEndpoint,
      createListDropSessionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

    const authRes = await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?competitionId=${publishedCompId}&from=2026-12-12T00:00:00.000Z`,
        { headers: { cookie: studentCookie } },
      ),
    );
    expect(authRes.status).toBe(200);
    const items = (await authRes.json()) as {
      prompt: string;
      myRegistration: { primaryAxis: string; filterStatus: string } | null;
    }[];

    expect(items).toHaveLength(2);
    expect(items[0]?.prompt).toBe("Đề bài phiên chính thức 1");
    expect(items[0]?.myRegistration?.primaryAxis).toBe("TECH_DATA");
    expect(items[0]?.myRegistration?.filterStatus).toBe("ACCEPTED");
    expect(items[1]?.prompt).toBe("Đề bài phiên chính thức 2");
    expect(items[1]?.myRegistration).toBeNull();
  });

  it("không phát sinh truy vấn N+1 cho cả Guest lẫn người dùng đã đăng nhập", async () => {
    const { countedPrisma, getCount, reset } = withQueryCounter(prisma);
    const handler = apiRoute(
      listDropSessionsEndpoint,
      createListDropSessionsHandler({ prisma: () => countedPrisma, now: () => NOW }),
    );

    reset();
    await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?from=2026-12-12T00:00:00.000Z&to=2026-12-12T23:59:59.000Z`,
      ),
    );
    const guestOne = getCount();

    reset();
    await handler(new Request(`${ORIGIN}/api/v1/drop-sessions`));
    const guestMany = getCount();

    expect(guestOne).toBe(1);
    expect(guestMany).toBe(1);

    reset();
    await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?from=2026-12-12T00:00:00.000Z&to=2026-12-12T23:59:59.000Z`,
        { headers: { cookie: studentCookie } },
      ),
    );
    const authOne = getCount();

    reset();
    await handler(
      new Request(`${ORIGIN}/api/v1/drop-sessions`, { headers: { cookie: studentCookie } }),
    );
    const authMany = getCount();

    expect(authOne).toBe(authMany);
  });

  it("mặc định chỉ trả phiên sắp tới khi không truyền from/to và trả 403 ACCOUNT_SUSPENDED cho tài khoản bị khóa", async () => {
    const handler = apiRoute(
      listDropSessionsEndpoint,
      createListDropSessionsHandler({ prisma: () => prisma, now: () => NOW }),
    );

    const defaultRes = await handler(new Request(`${ORIGIN}/api/v1/drop-sessions`));
    expect(defaultRes.status).toBe(200);
    const defaultItems = (await defaultRes.json()) as { startsAt: string }[];
    // Loại phiên quá khứ 2026-12-09T13:00:00.000Z, chỉ giữ 3 phiên sắp tới (>= NOW).
    expect(defaultItems).toHaveLength(3);
    expect(defaultItems.every((item) => new Date(item.startsAt).getTime() >= NOW.getTime())).toBe(
      true,
    );

    const explicitPastRes = await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?from=2026-12-09T00:00:00.000Z&to=2026-12-10T00:00:00.000Z`,
      ),
    );
    expect(explicitPastRes.status).toBe(200);
    const explicitPastItems = (await explicitPastRes.json()) as { startsAt: string }[];
    expect(explicitPastItems).toHaveLength(1);
    expect(explicitPastItems[0]?.startsAt).toBe("2026-12-09T13:00:00.000Z");

    const suspendedRes = await handler(
      new Request(`${ORIGIN}/api/v1/drop-sessions`, {
        headers: { cookie: suspendedCookie },
      }),
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});

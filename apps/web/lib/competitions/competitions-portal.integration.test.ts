// Test tích hợp T-018 trên PostgreSQL thật: API-16 (G01).
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth/session";

import {
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  listCompetitionsEndpoint,
} from "./endpoints";
import {
  createGetCompetitionDetailHandler,
  createGetCompetitionRulesFileHandler,
  createListCompetitionsHandler,
} from "./handlers";
import { loadCompetitionFacets } from "./portal-facets";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-10T02:00:00.000Z");

let db: TestDatabase;
let prisma: PrismaClient;
let unitVkuId: string;
let publishedCompId: string;
let judgingCompId: string;
let suspendedCookie: string;
let studentCookie: string;
let btcDutCookie: string;
let btcVkuCookie: string;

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
  const btcVkuUser = await f.user({ systemRole: "STAFF", verificationStatus: "MANUALLY_VERIFIED" });
  const studentUser = await f.user({
    systemRole: "STUDENT",
    universityId: dut.id,
    verificationStatus: "DOMAIN_VERIFIED",
  });
  const suspendedUser = await f.user({
    systemRole: "STUDENT",
    universityId: dut.id,
    verificationStatus: "DOMAIN_VERIFIED",
    accountStatus: "SUSPENDED",
  });
  const [suspendedSession, studentSession, btcDutSession, btcVkuSession] = await Promise.all([
    createSession(prisma, {
      userId: suspendedUser.id,
      systemRole: suspendedUser.systemRole,
      userAgent: "vitest",
      now: NOW,
    }),
    createSession(prisma, {
      userId: studentUser.id,
      systemRole: studentUser.systemRole,
      userAgent: "vitest",
      now: NOW,
    }),
    createSession(prisma, {
      userId: btcLead.id,
      systemRole: btcLead.systemRole,
      userAgent: "vitest",
      now: NOW,
    }),
    createSession(prisma, {
      userId: btcVkuUser.id,
      systemRole: btcVkuUser.systemRole,
      userAgent: "vitest",
      now: NOW,
    }),
  ]);
  suspendedCookie = `${SESSION_COOKIE}=${suspendedSession.token}`;
  studentCookie = `${SESSION_COOKIE}=${studentSession.token}`;
  btcDutCookie = `${SESSION_COOKIE}=${btcDutSession.token}`;
  btcVkuCookie = `${SESSION_COOKIE}=${btcVkuSession.token}`;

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
  await prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unitDut.id, userId: btcLead.id, role: "LEAD" },
      { organizerUnitId: unitVku.id, userId: btcVkuUser.id, role: "LEAD" },
    ],
  });

  const compDraft = await f.competition({
    organizerUnitId: unitDut.id,
    createdById: btcLead.id,
    slug: "cuoc-thi-nhap-bi-mat",
    title: "Cuộc thi nháp bí mật",
    status: "DRAFT",
    field: "AI & Data",
    registrationDeadline: new Date("2026-12-15T10:00:00.000Z"),
    rulesFileKey: "competitions/draft/rules.pdf",
  });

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
    rulesFileKey: "competitions/ud-hackathon-2026/rules.pdf",
    eligibilitySummary: "Sinh viên đại học chính quy thuộc ĐHĐN",
    prizeStructure: "Giải Nhất 20.000.000 VNĐ",
  });
  publishedCompId = compPublished.id;

  // Tạo vòng 2 trước vòng 1 để xác minh API-17 luôn sắp theo seq tăng dần.
  await prisma.round.createMany({
    data: [
      {
        competitionId: publishedCompId,
        seq: 2,
        name: "Vòng Chung kết",
        status: "UPCOMING",
        opensAt: new Date("2026-12-22T00:00:00.000Z"),
        submissionDeadline: new Date("2026-12-28T16:59:59.000Z"),
      },
      {
        competitionId: publishedCompId,
        seq: 1,
        name: "Vòng Ý tưởng",
        status: "OPEN",
        opensAt: new Date("2026-12-01T00:00:00.000Z"),
        submissionDeadline: new Date("2026-12-20T16:59:59.000Z"),
      },
    ],
  });
  await prisma.rubricCriterion.createMany({
    data: [
      {
        competitionId: publishedCompId,
        name: "Tính khả thi",
        description: "Khả năng triển khai thực tế",
        tieBreakPriority: 2,
        displayOrder: 2,
      },
      {
        competitionId: publishedCompId,
        name: "Tính sáng tạo",
        description: "Độ mới của giải pháp",
        tieBreakPriority: 1,
        displayOrder: 1,
      },
    ],
  });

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
  await f.dropSession({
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
    competitionId: compDraft.id,
    startsAt: new Date("2026-12-12T15:00:00.000Z"),
    status: "SCHEDULED",
    isTrial: false,
    promptSnapshot: "Đề bài nháp bí mật",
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

  it("chỉ gắn councilRequired cho cuộc thi áp dụng xét duyệt Hội đồng (T-339)", async () => {
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
    );
    const setCouncil = (councilRequired: boolean) =>
      prisma.competition.update({ where: { id: publishedCompId }, data: { councilRequired } });

    await setCouncil(true);
    try {
      const res = await handler(new Request(`${ORIGIN}/api/v1/competitions`));
      const { data } = (await res.json()) as { data: { id: string; councilRequired?: boolean }[] };
      expect(data.filter((item) => "councilRequired" in item)).toEqual([
        expect.objectContaining({ id: publishedCompId, councilRequired: true }),
      ]);
    } finally {
      await setCouncil(false);
    }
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

  it("chọn nhanh thu hẹp đúng cuộc thi và số đếm của cột lọc khớp với danh sách", async () => {
    const handler = apiRoute(
      listCompetitionsEndpoint,
      createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
    );
    const facets = await loadCompetitionFacets(prisma, { phase: "ONGOING" }, NOW);
    const cards = {
      closingSoon: (card: Card) => {
        const left = Date.parse(card.registrationDeadline) - NOW.getTime();
        return left >= 0 && left <= 7 * 24 * 60 * 60 * 1000;
      },
      singleSchool: (card: Card) => card.interSchoolRequirement.minUniversities <= 1,
      hasDropSession: (card: Card) => card.nextDropSessionAt !== null,
    };
    interface Card {
      readonly id: string;
      readonly registrationDeadline: string;
      readonly nextDropSessionAt: string | null;
      readonly interSchoolRequirement: { readonly minUniversities: number };
    }
    const list = async (query: string) => {
      const response = await handler(
        new Request(`${ORIGIN}/api/v1/competitions?phase=ONGOING&size=100${query}`),
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as { data: Card[] }).data;
    };
    const all = await list("");
    for (const flag of ["closingSoon", "singleSchool", "hasDropSession"] as const) {
      const expected = all.filter(cards[flag]).map((card) => card.id);
      expect((await list(`&${flag}=true`)).map((card) => card.id)).toEqual(expected);
      expect(facets[flag]).toBe(expected.length);
    }
    expect(facets.units.reduce((sum, unit) => sum + unit.count, 0)).toBe(all.length);

    const invalid = await handler(new Request(`${ORIGIN}/api/v1/competitions?closingSoon=1`));
    expect(invalid.status).toBe(400);

    // Đang lọc sẵn: số của mỗi lựa chọn bằng số cuộc thi thấy được sau khi bấm lựa chọn đó.
    for (const active of [
      { query: "&closingSoon=true", filters: { closingSoon: "true" } },
      { query: "&status=JUDGING", filters: { status: "JUDGING" } },
      { query: `&organizerUnitId=${unitVkuId}`, filters: { organizerUnitId: unitVkuId } },
    ] as const) {
      const narrowed = await loadCompetitionFacets(
        prisma,
        { phase: "ONGOING", ...active.filters },
        NOW,
      );
      for (const flag of ["closingSoon", "singleSchool", "hasDropSession"] as const) {
        const query = active.query.replace(`&${flag}=true`, "");
        expect(narrowed[flag]).toBe((await list(`${query}&${flag}=true`)).length);
      }
      const otherQuery = "organizerUnitId" in active.filters ? "" : active.query;
      for (const unit of narrowed.units) {
        expect(unit.count).toBe((await list(`${otherQuery}&organizerUnitId=${unit.id}`)).length);
      }
      for (const { value, count } of narrowed.fields) {
        const field = encodeURIComponent(value);
        expect(count).toBe((await list(`${active.query}&field=${field}`)).length);
      }
    }
  });

  it("đơn vị và lĩnh vực đang chọn vẫn có trong cột lọc khi điều kiện khác làm còn 0 cuộc thi", async () => {
    const facets = await loadCompetitionFacets(
      prisma,
      {
        phase: "ONGOING",
        organizerUnitId: unitVkuId,
        field: "Lĩnh vực không có",
        keyword: "không cuộc thi nào khớp",
      },
      NOW,
    );
    expect(facets.units).toEqual([expect.objectContaining({ id: unitVkuId, count: 0 })]);
    expect(facets.units[0]?.name).not.toBe("");
    expect(facets.fields).toEqual([{ value: "Lĩnh vực không có", count: 0 }]);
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
    // Trang có cuộc thi đã tổ chức thêm đúng một truy vấn giải, dù có bao nhiêu cuộc thi (T-421).
    expect(queriesForMany).toBe(4);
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

describe("API-17 & API-18 tích hợp trên PostgreSQL thật", () => {
  it("API-17 trả 200 cho Guest với đủ 4 hạng mục, vòng thi theo seq, tiêu chí, lịch Phiên ghép đội và link PDF không N+1", async () => {
    const collectingInWindow = await prisma.dropSession.create({
      data: {
        competitionId: publishedCompId,
        startsAt: new Date(NOW.getTime() - 60_000),
        batch: 1,
        status: "COLLECTING",
        isTrial: false,
        promptSnapshot: "Phiên đang COLLECTING trong cửa sổ 2 phút",
      },
    });

    try {
      const { countedPrisma, getCount, reset } = withQueryCounter(prisma);
      const handler = apiRoute(
        getCompetitionDetailEndpoint,
        createGetCompetitionDetailHandler({ prisma: () => countedPrisma, now: () => NOW }),
      );

      reset();
      const res = await handler(new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`), {
        params: Promise.resolve({ slug: "ud-hackathon-2026" }),
      });
      expect(res.status).toBe(200);
      expect(getCount()).toBe(1);

      const body = (await res.json()) as {
        slug: string;
        eligibilitySummary: string | null;
        prizeStructure: string | null;
        rulesFileUrl: string | null;
        rounds: { seq: number; name: string }[];
        rubricCriteria: { name: string; displayOrder: number }[];
        dropSessions: { id: string; status: string }[];
      };
      expect(body.slug).toBe("ud-hackathon-2026");
      expect(body.eligibilitySummary).toBe("Sinh viên đại học chính quy thuộc ĐHĐN");
      expect(body.prizeStructure).toBe("Giải Nhất 20.000.000 VNĐ");
      expect(body.rulesFileUrl).toBe("/api/v1/competitions/ud-hackathon-2026/rules-file");
      expect(body.rounds.map((r) => r.seq)).toEqual([1, 2]);
      expect(body.rubricCriteria.map((c) => c.displayOrder)).toEqual([1, 2]);
      expect(body.dropSessions.some((s) => s.id === collectingInWindow.id)).toBe(true);
    } finally {
      await prisma.dropSession.delete({ where: { id: collectingInWindow.id } });
    }
  });

  it("API-17 trả email liên hệ cho Khách, null khi BTC bỏ trống (T-440)", async () => {
    const handler = apiRoute(
      getCompetitionDetailEndpoint,
      createGetCompetitionDetailHandler({ prisma: () => prisma, now: () => NOW }),
    );
    const readContactEmail = async () => {
      const res = await handler(new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`), {
        params: Promise.resolve({ slug: "ud-hackathon-2026" }),
      });
      return ((await res.json()) as { contactEmail: string | null }).contactEmail;
    };
    const where = { id: publishedCompId };

    expect(await readContactEmail()).toBeNull();
    await prisma.competition.update({ where, data: { contactEmail: "btc@udn.vn" } });
    expect(await readContactEmail()).toBe("btc@udn.vn");
    await prisma.competition.update({ where, data: { contactEmail: null } });
  });

  it("API-17 trả 404 cho DRAFT với Guest, Sinh viên và BTC đơn vị khác, trả 200 cho BTC đúng đơn vị và 403 khi SUSPENDED", async () => {
    const handler = apiRoute(
      getCompetitionDetailEndpoint,
      createGetCompetitionDetailHandler({ prisma: () => prisma, now: () => NOW }),
    );

    expect(
      (
        await handler(new Request(`${ORIGIN}/api/v1/competitions/khong-ton-tai`), {
          params: Promise.resolve({ slug: "khong-ton-tai" }),
        })
      ).status,
    ).toBe(404);

    for (const headers of [undefined, { cookie: studentCookie }, { cookie: btcVkuCookie }]) {
      const res = await handler(
        new Request(`${ORIGIN}/api/v1/competitions/cuoc-thi-nhap-bi-mat`, { headers }),
        { params: Promise.resolve({ slug: "cuoc-thi-nhap-bi-mat" }) },
      );
      expect(res.status).toBe(404);
    }

    const btcRes = await handler(
      new Request(`${ORIGIN}/api/v1/competitions/cuoc-thi-nhap-bi-mat`, {
        headers: { cookie: btcDutCookie },
      }),
      { params: Promise.resolve({ slug: "cuoc-thi-nhap-bi-mat" }) },
    );
    expect(btcRes.status).toBe(200);
    expect(((await btcRes.json()) as { status: string }).status).toBe("DRAFT");

    const suspendedRes = await handler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026`, {
        headers: { cookie: suspendedCookie },
      }),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });

  it("API-18 trả 200 application/pdf với header bảo mật và trả 404/403 đúng quy tắc phân quyền", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.7\n%UD_NEXUS");
    const files = new Map<string, Uint8Array>([
      ["competitions/ud-hackathon-2026/rules.pdf", pdfBytes],
      ["competitions/draft/rules.pdf", pdfBytes],
    ]);
    const handler = apiRoute(
      getCompetitionRulesFileEndpoint,
      createGetCompetitionRulesFileHandler({
        prisma: () => prisma,
        now: () => NOW,
        readRulesFile: (key) => Promise.resolve(files.get(key) ?? null),
      }),
    );

    const okRes = await handler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026/rules-file`),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("application/pdf");
    expect(okRes.headers.get("content-disposition")).toBe(
      'attachment; filename="ud-hackathon-2026-rules.pdf"',
    );
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await okRes.arrayBuffer())).toEqual(pdfBytes);

    // Không có rulesFileKey
    expect(
      (
        await handler(
          new Request(`${ORIGIN}/api/v1/competitions/vku-startup-challenge/rules-file`),
          { params: Promise.resolve({ slug: "vku-startup-challenge" }) },
        )
      ).status,
    ).toBe(404);

    // DRAFT: ngoài BTC -> 404, BTC đúng đơn vị -> 200
    expect(
      (
        await handler(
          new Request(`${ORIGIN}/api/v1/competitions/cuoc-thi-nhap-bi-mat/rules-file`, {
            headers: { cookie: btcVkuCookie },
          }),
          { params: Promise.resolve({ slug: "cuoc-thi-nhap-bi-mat" }) },
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await handler(
          new Request(`${ORIGIN}/api/v1/competitions/cuoc-thi-nhap-bi-mat/rules-file`, {
            headers: { cookie: btcDutCookie },
          }),
          { params: Promise.resolve({ slug: "cuoc-thi-nhap-bi-mat" }) },
        )
      ).status,
    ).toBe(200);

    // Tài khoản bị khóa -> 403
    const suspendedRes = await handler(
      new Request(`${ORIGIN}/api/v1/competitions/ud-hackathon-2026/rules-file`, {
        headers: { cookie: suspendedCookie },
      }),
      { params: Promise.resolve({ slug: "ud-hackathon-2026" }) },
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});

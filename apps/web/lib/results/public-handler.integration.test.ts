// API-19 (T-073) trên PostgreSQL thật: chỉ Lớp 1 đã PUBLISHED, không rò điểm hay dữ liệu riêng.
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";
import { publishDueRound, requestResultsPublish } from "@ud-nexus/results-publisher";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { PUBLIC_RESULTS_TEAM_KEYS, getPublicResultsEndpoint } from "./endpoints";
import { createPublicResultsHandler, noStoreOnError } from "./public-handler";

const NOW = new Date("2027-01-10T10:00:00.000Z");
const SECRET_COMMENT = "NHAN-XET-RIENG-CUA-HOI-DONG";
const SECRET_TIE = "GHI-CHU-PHA-HOA-NOI-BO";
const SECRET_EMAIL = "thanh-vien-rieng-tu";
let userSeq = 0;

let db: TestDatabase;
let seq = 0;
let unitId = "";
let ownerId = "";
const universities: Record<string, string> = {};

const route = () =>
  noStoreOnError(
    apiRoute(getPublicResultsEndpoint, createPublicResultsHandler({ prisma: () => db.prisma })),
  );

beforeAll(async () => {
  db = await createTestDatabase("it_t073");
  const p = db.prisma;
  for (const code of ["DUT", "DUE"]) {
    universities[code] = (await p.university.create({ data: { code, name: "Trường " + code } })).id;
  }
  ownerId = (
    await p.user.create({
      data: {
        email: "owner@example.org",
        fullName: "Chủ",
        systemRole: "STAFF",
        authProvider: "GOOGLE",
        providerSubject: "owner",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: universities.DUT,
      },
    })
  ).id;
  unitId = (
    await p.organizerUnit.create({
      data: {
        universityId: universities.DUT as string,
        name: "BTC",
        unitType: "CLUB",
        contactUserId: ownerId,
        contactName: "Đầu mối",
        contactEmail: "dm@example.org",
      },
    })
  ).id;
  await p.organizerMember.create({
    data: { organizerUnitId: unitId, userId: ownerId, role: "LEAD" },
  });
}, 120_000);
afterAll(async () => {
  await db?.drop();
});

async function competition(status = "RESULTS_STAGED") {
  const n = ++seq;
  const created = await db.prisma.competition.create({
    data: {
      organizerUnitId: unitId,
      slug: "public-" + n,
      title: "Cuộc thi công khai " + n,
      template: "STARTUP_3_ROUNDS",
      status,
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: ownerId,
    },
  });
  return { id: created.id, slug: created.slug };
}

async function round(competitionId: string, roundSeq = 1) {
  return (
    await db.prisma.round.create({
      data: {
        competitionId,
        seq: roundSeq,
        name: `Vòng ${roundSeq}`,
        opensAt: new Date("2027-01-02"),
        submissionDeadline: new Date("2027-01-09"),
      },
    })
  ).id;
}

/** Đội có thành viên ở DUT và DUE, một người đã rời, một liên kết công khai và một liên kết riêng tư. */
async function team(
  competitionId: string,
  roundId: string,
  outcome: "AWARDED" | "ADVANCED" | "ELIMINATED",
  name: string,
  rank: number,
) {
  const p = db.prisma;
  const created = await p.team.create({ data: { competitionId, name, source: "DIRECT" } });
  const makeMember = async (code: string, role: "LEADER" | "MEMBER", left: boolean, n: number) => {
    const user = await p.user.create({
      data: {
        email: `${left ? SECRET_EMAIL : "tv"}-${++userSeq}@example.org`,
        fullName: "Thành viên " + n,
        systemRole: "STUDENT",
        authProvider: "GOOGLE",
        providerSubject: `sub-${userSeq}`,
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: universities[code],
      },
    });
    await p.teamMember.create({
      data: {
        teamId: created.id,
        competitionId,
        userId: user.id,
        universityId: universities[code] as string,
        role,
        ...(left ? { leftAt: new Date("2027-01-05") } : {}),
      },
    });
  };
  await makeMember("DUT", "LEADER", false, 1);
  await makeMember("DUE", "MEMBER", false, 2);
  await makeMember("DUE", "MEMBER", true, 3);
  // API-104 chỉ công bố khi mỗi bài đã nộp hợp lệ có đúng một dự thảo (#65).
  const submission = await p.submission.create({
    data: { teamId: created.id, roundId, status: "SUBMITTED" },
  });
  await p.submissionLink.createMany({
    data: [
      {
        submissionId: submission.id,
        fieldKey: "demo",
        url: `https://demo.example.org/${rank}`,
        host: "demo.example.org",
        checkStatus: "PUBLIC_OK",
      },
      {
        submissionId: submission.id,
        fieldKey: "noibo",
        url: "https://rieng.example.org/x",
        host: "rieng.example.org",
        checkStatus: "PRIVATE",
      },
    ],
  });
  await p.competitionResult.create({
    data: {
      competitionId,
      roundId,
      teamId: created.id,
      outcome,
      awardTitle: outcome === "AWARDED" ? "Giải Nhất" : null,
      averageScore: "9.10",
      internalRank: rank,
      tieBreakNote: SECRET_TIE,
      councilComment: SECRET_COMMENT,
      publicSummary: outcome === "ELIMINATED" ? "Tóm tắt không công khai" : "Tóm tắt " + name,
      certificateKey: "certs/secret.png",
    },
  });
  return created.id;
}

const get = (slug: string, roundId?: string) =>
  route()(
    new Request(
      `http://localhost/api/v1/competitions/${slug}/results${roundId ? `?roundId=${roundId}` : ""}`,
    ),
    { params: Promise.resolve({ slug }) },
  );

async function publishNow(roundId: string) {
  await finalizeRoundScoring(db.prisma, roundId, NOW);
  return requestResultsPublish(db.prisma, {
    roundId,
    actorId: ownerId,
    actorRole: "LEAD",
    publishAt: null,
    now: NOW,
  });
}

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => collectKeys(item, keys));
  else if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

describe("API-19 chưa công bố", () => {
  it("STAGED trả 404 RESULTS_NOT_PUBLISHED, không cache, không lộ đội", async () => {
    const c = await competition();
    const r = await round(c.id);
    await team(c.id, r, "AWARDED", "Đội A", 1);

    const response = await get(c.slug, r);
    const text = await response.text();

    expect(response.status).toBe(404);
    expect(JSON.parse(text)).toMatchObject({ errorCode: "RESULTS_NOT_PUBLISHED" });
    expect((JSON.parse(text) as { details?: unknown }).details).toBeUndefined();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(text).not.toContain("Đội A");
    expect((await get(c.slug)).status).toBe(404);
  });

  it("đã hẹn giờ: 404 kèm details.publishAt, chưa tới giờ vẫn không lộ; công bố xong thấy ngay", async () => {
    const c = await competition();
    const r = await round(c.id);
    await team(c.id, r, "AWARDED", "Đội A", 1);
    await finalizeRoundScoring(db.prisma, r, NOW);
    const publishAt = new Date("2027-01-10T12:00:00.000Z");
    await requestResultsPublish(db.prisma, {
      roundId: r,
      actorId: ownerId,
      actorRole: "LEAD",
      publishAt,
      now: NOW,
    });

    for (const target of [get(c.slug, r), get(c.slug)]) {
      const response = await target;
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        errorCode: "RESULTS_NOT_PUBLISHED",
        details: { publishAt: publishAt.toISOString() },
      });
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
    // Quá giờ nhưng Worker chưa chạy: đọc không được tự công bố.
    expect((await get(c.slug, r)).status).toBe(404);

    expect(await publishDueRound(db.prisma, { roundId: r, now: publishAt })).toMatchObject({
      status: "PUBLISHED",
    });
    const after = await get(c.slug, r);
    expect(after.status).toBe(200);
    expect(after.headers.get("Cache-Control")).toBe("public, max-age=60");
  });
});

describe("API-19 đã công bố", () => {
  it("chỉ AWARDED/ADVANCED, không đội ELIMINATED, không điểm hay thứ hạng", async () => {
    const c = await competition();
    const r = await round(c.id);
    await team(c.id, r, "ADVANCED", "Đội Á", 1);
    await team(c.id, r, "AWARDED", "Đội Bê", 3);
    await team(c.id, r, "ELIMINATED", "Đội Xê", 2);
    await publishNow(r);

    const response = await get(c.slug, r);
    const text = await response.text();
    const body = JSON.parse(text) as { teams: { teamName: string; outcome: string }[] };

    expect(response.status).toBe(200);
    expect(body.teams.map((t) => t.teamName)).toEqual(["Đội Bê", "Đội Á"]);
    expect(text).not.toContain("Đội Xê");
    expect(text).not.toContain("Tóm tắt không công khai");
  });

  it("phản hồi không có khóa ngoài danh sách cho phép và không chứa dữ liệu riêng", async () => {
    const c = await competition();
    const r = await round(c.id);
    await team(c.id, r, "AWARDED", "Đội A", 1);
    await team(c.id, r, "ADVANCED", "Đội B", 2);
    await publishNow(r);

    const response = await get(c.slug, r);
    const text = await response.text();
    const body: unknown = JSON.parse(text);

    const allowed = new Set<string>([
      "competition",
      "slug",
      "title",
      "bannerUrl",
      "appearance",
      "themeColor",
      "logoUrl",
      "prizeEmblem",
      "prizeImageUrl",
      "resultsBackgroundUrl",
      "round",
      "id",
      "seq",
      "name",
      "publishedAt",
      "teams",
      "code",
      "url",
      "host",
      ...PUBLIC_RESULTS_TEAM_KEYS,
      "extraAwards",
      "title",
    ]);
    expect([...collectKeys(body)].filter((key) => !allowed.has(key))).toEqual([]);
    for (const secret of [
      SECRET_COMMENT,
      SECRET_TIE,
      SECRET_EMAIL,
      "9.10",
      "averageScore",
      "internalRank",
      "councilComment",
      "tieBreakNote",
      "certificateKey",
      "certs/secret",
      "postChoice",
      "email",
      "fullName",
      "userId",
      "rieng.example.org",
      "organizerUnit",
    ]) {
      expect(text, secret).not.toContain(secret);
    }
    const first = (body as { teams: Record<string, unknown>[] }).teams[0];
    expect(Object.keys(first ?? {}).sort()).toEqual([...PUBLIC_RESULTS_TEAM_KEYS].sort());
  });

  it("huy hiệu trường chỉ của thành viên đang ở trong đội; ẩn cả PUBLIC_OK khi chưa có trường sản phẩm được phép công khai; có tóm tắt và giải", async () => {
    const c = await competition();
    const r = await round(c.id);
    await team(c.id, r, "AWARDED", "Đội A", 1);
    await publishNow(r);

    const body = (await (await get(c.slug, r)).json()) as {
      teams: Record<string, unknown>[];
      round: { seq: number };
    };

    expect(body.teams[0]).toEqual({
      teamName: "Đội A",
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      medal: null,
      publicSummary: "Tóm tắt Đội A",
      photoUrl: null,
      schools: [
        { code: "DUE", name: "Trường DUE" },
        { code: "DUT", name: "Trường DUT" },
      ],
      productLinks: [],
    });
    expect(body.round.seq).toBe(1);
  });

  it("không có roundId thì lấy vòng đã công bố mới nhất, bỏ qua vòng đang hẹn", async () => {
    const c = await competition();
    const r1 = await round(c.id, 1);
    const r2 = await round(c.id, 2);
    const r3 = await round(c.id, 3);
    await team(c.id, r1, "ADVANCED", "Đội vòng 1", 1);
    await team(c.id, r2, "ADVANCED", "Đội vòng 2", 1);
    await team(c.id, r3, "ADVANCED", "Đội vòng 3", 1);
    await publishNow(r1);
    await publishNow(r2);
    await finalizeRoundScoring(db.prisma, r3, NOW);
    await requestResultsPublish(db.prisma, {
      roundId: r3,
      actorId: ownerId,
      actorRole: "LEAD",
      publishAt: new Date("2027-02-01T00:00:00.000Z"),
      now: NOW,
    });

    const body = (await (await get(c.slug)).json()) as { teams: { teamName: string }[] };

    expect(body.teams.map((t) => t.teamName)).toEqual(["Đội vòng 2"]);
    expect((await get(c.slug, r3)).status).toBe(404);
  });

  it("dòng STAGED thêm sau khi vòng đã công bố không lộ", async () => {
    const c = await competition();
    const r = await round(c.id);
    await team(c.id, r, "ADVANCED", "Đội A", 1);
    await publishNow(r);
    const late = await db.prisma.team.create({
      data: { competitionId: c.id, name: "Đội thêm muộn", source: "DIRECT" },
    });
    await db.prisma.competitionResult.create({
      data: {
        competitionId: c.id,
        roundId: r,
        teamId: late.id,
        outcome: "AWARDED",
        awardTitle: "X",
      },
    });

    const text = await (await get(c.slug, r)).text();

    expect(text).not.toContain("Đội thêm muộn");
  });
});

describe("API-19 phạm vi", () => {
  it("cuộc thi không tồn tại hoặc chưa công khai (DRAFT) trả 404 NOT_FOUND dù đã có dữ liệu", async () => {
    const draft = await competition("DRAFT");
    const r = await round(draft.id);
    await team(draft.id, r, "AWARDED", "Đội A", 1);
    await publishNow(r);

    for (const slug of ["khong-ton-tai", draft.slug]) {
      const response = await get(slug, r);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ errorCode: "NOT_FOUND" });
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("roundId của cuộc thi khác hoặc không tồn tại: 404 NOT_FOUND, không lộ; sai định dạng: 400", async () => {
    const a = await competition();
    const b = await competition();
    const ra = await round(a.id);
    const rb = await round(b.id);
    await team(b.id, rb, "AWARDED", "Đội của B", 1);
    await publishNow(rb);
    await team(a.id, ra, "AWARDED", "Đội của A", 1);
    await publishNow(ra);

    const cross = await get(a.slug, rb);
    const text = await cross.text();
    expect(cross.status).toBe(404);
    expect(JSON.parse(text)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(text).not.toContain("Đội của B");
    expect((await get(a.slug, "01940000-0000-7000-8000-00000000ffff")).status).toBe(404);
    expect((await get(a.slug, "khong-phai-uuid")).status).toBe(400);
  });

  it("cuộc thi chưa có vòng nào công bố: 404 RESULTS_NOT_PUBLISHED", async () => {
    const c = await competition("PUBLISHED");
    await round(c.id);
    const response = await get(c.slug);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ errorCode: "RESULTS_NOT_PUBLISHED" });
  });
});

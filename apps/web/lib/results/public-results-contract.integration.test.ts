import { finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";
// Hợp đồng API-19 giữa handler thật (#73) và client của SC-03 (#78): phản hồi thật trên PostgreSQL đi qua
// `classifyPublic`. Nếu handler đổi tên khóa hoặc cấu trúc, test này đỏ thay vì UI âm thầm rơi vào lỗi.
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { publishDueRound, requestResultsPublish } from "@ud-nexus/results-publisher";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { classifyPublic } from "@/components/results/outcome-logic";

import { getPublicResultsEndpoint } from "./endpoints";
import { createPublicResultsHandler, noStoreOnError } from "./public-handler";

const NOW = new Date("2027-01-10T10:00:00.000Z");
let db: TestDatabase;
let seq = 0;
let userSeq = 0;
let unitId = "";
let ownerId = "";
const universities: Record<string, string> = {};

const route = () =>
  noStoreOnError(
    apiRoute(getPublicResultsEndpoint, createPublicResultsHandler({ prisma: () => db.prisma })),
  );

beforeAll(async () => {
  db = await createTestDatabase("it_t078");
  const p = db.prisma;
  for (const code of ["DUT", "DUE"]) {
    universities[code] = (await p.university.create({ data: { code, name: "Trường " + code } })).id;
  }
  ownerId = (
    await p.user.create({
      data: {
        email: "owner78@example.org",
        fullName: "Chủ",
        systemRole: "STAFF",
        authProvider: "GOOGLE",
        providerSubject: "owner78",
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
        contactEmail: "dm78@example.org",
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

async function fixture() {
  const p = db.prisma;
  const n = ++seq;
  const competition = await p.competition.create({
    data: {
      organizerUnitId: unitId,
      slug: "contract-" + n,
      title: "Cuộc thi hợp đồng " + n,
      template: "STARTUP_3_ROUNDS",
      status: "RESULTS_STAGED",
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: ownerId,
    },
  });
  const round = await p.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      opensAt: new Date("2027-01-02"),
      submissionDeadline: new Date("2027-01-09"),
    },
  });
  const outcomes = ["AWARDED", "ADVANCED", "ELIMINATED"] as const;
  for (const [index, outcome] of outcomes.entries()) {
    const team = await p.team.create({
      data: { competitionId: competition.id, name: `Đội ${index + 1}`, source: "DIRECT" },
    });
    for (const code of ["DUT", "DUE"]) {
      const user = await p.user.create({
        data: {
          email: `tv78-${++userSeq}@example.org`,
          fullName: "Thành viên " + userSeq,
          systemRole: "STUDENT",
          authProvider: "GOOGLE",
          providerSubject: `sub78-${userSeq}`,
          verificationStatus: "DOMAIN_VERIFIED",
          universityId: universities[code],
        },
      });
      await p.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId: user.id,
          universityId: universities[code] as string,
          role: code === "DUT" ? "LEADER" : "MEMBER",
        },
      });
    }
    // API-104 chỉ công bố khi mỗi bài đã nộp hợp lệ có đúng một dự thảo (#65).
    const submission = await p.submission.create({
      data: { teamId: team.id, roundId: round.id, status: "SUBMITTED" },
    });
    await p.submissionLink.create({
      data: {
        submissionId: submission.id,
        fieldKey: "demo",
        url: `https://demo.example.org/${index}`,
        host: "demo.example.org",
        checkStatus: "PUBLIC_OK",
      },
    });
    await p.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        teamId: team.id,
        outcome,
        awardTitle: outcome === "AWARDED" ? "Giải Nhất" : null,
        averageScore: "9.10",
        internalRank: index + 1,
        councilComment: "NHAN-XET-RIENG",
        publicSummary: "Tóm tắt " + (index + 1),
      },
    });
  }
  await finalizeRoundScoring(p, round.id, NOW);
  return { slug: competition.slug, roundId: round.id };
}

const get = (slug: string, roundId: string) =>
  route()(new Request(`http://localhost/api/v1/competitions/${slug}/results?roundId=${roundId}`), {
    params: Promise.resolve({ slug }),
  });

async function classify(slug: string, roundId: string) {
  const response = await get(slug, roundId);
  return classifyPublic(response.status, await response.json());
}

describe("API-19 thật đi qua classifyPublic", () => {
  it("đã công bố: đọc được đội đạt giải và đi tiếp, trường code/name, chưa xuất liên kết sản phẩm", async () => {
    const { slug, roundId } = await fixture();
    await requestResultsPublish(db.prisma, {
      roundId,
      actorId: ownerId,
      actorRole: "LEAD",
      publishAt: null,
      now: NOW,
    });

    const state = await classify(slug, roundId);

    expect(state.kind).toBe("published");
    if (state.kind !== "published") return;
    expect(state.data.roundName).toBe("Vòng 1");
    expect(state.data.competitionName).toContain("Cuộc thi hợp đồng");
    expect(state.data.awarded.map((item) => item.teamName)).toEqual(["Đội 1"]);
    expect(state.data.advanced.map((item) => item.teamName)).toEqual(["Đội 2"]);
    expect(state.data.awarded[0]).toMatchObject({
      awardTitle: "Giải Nhất",
      summary: "Tóm tắt 1",
      // API-19 chưa xuất link cho tới khi TV2 chốt trường sản phẩm công khai (#73).
      productLinks: [],
    });
    expect(state.data.awarded[0]?.schools.map((school) => school.code).sort()).toEqual([
      "DUE",
      "DUT",
    ]);
    expect(state.data.awarded[0]?.schools[0]?.name).toMatch(/^Trường /);
    expect(JSON.stringify(state)).not.toMatch(/NHAN-XET-RIENG|9\.10|Đội 3/);
  });

  it("STAGED: chưa công bố, không có giờ hẹn", async () => {
    const { slug, roundId } = await fixture();
    expect(await classify(slug, roundId)).toEqual({ kind: "not-published", publishAt: null });
  });

  it("đã hẹn giờ: chưa công bố kèm đúng giờ hẹn", async () => {
    const { slug, roundId } = await fixture();
    const publishAt = new Date("2027-01-10T12:00:00.000Z");
    await requestResultsPublish(db.prisma, {
      roundId,
      actorId: ownerId,
      actorRole: "LEAD",
      publishAt,
      now: NOW,
    });
    expect(await classify(slug, roundId)).toEqual({
      kind: "not-published",
      publishAt: publishAt.toISOString(),
    });
    const before = new Date(publishAt.getTime() - 1);
    expect(await publishDueRound(db.prisma, { roundId, now: before })).toMatchObject({
      status: "NOT_DUE",
    });
    expect((await get(slug, roundId)).status).toBe(404);
    expect(await publishDueRound(db.prisma, { roundId, now: publishAt })).toMatchObject({
      status: "PUBLISHED",
    });
    expect((await classify(slug, roundId)).kind).toBe("published");
  });

  it("lỗi ghi audit hoàn tác công bố và giữ kín dữ liệu trên API-19", async () => {
    const { slug, roundId } = await fixture();
    await expect(
      requestResultsPublish(
        db.prisma,
        { roundId, actorId: ownerId, actorRole: "LEAD", publishAt: null, now: NOW },
        { audit: () => Promise.reject(new Error("audit unavailable")) },
      ),
    ).rejects.toThrow("audit unavailable");
    expect(await db.prisma.competitionResult.count({ where: { roundId, status: "STAGED" } })).toBe(
      3,
    );
    const response = await get(slug, roundId);
    expect(response.status).toBe(404);
    const body: unknown = await response.json();
    expect(classifyPublic(response.status, body)).toEqual({
      kind: "not-published",
      publishAt: null,
    });
    expect(JSON.stringify(body)).not.toMatch(/NHAN-XET-RIENG|Đội [123]|Giải Nhất|demo\.example/);
  });

  it("cuộc thi không tồn tại: không tìm thấy", async () => {
    const { roundId } = await fixture();
    expect(await classify("khong-ton-tai", roundId)).toEqual({ kind: "not-found" });
  });
});

// API-177 và API-178 (#359) trên PostgreSQL thật: phạm vi công bố như API-19, không lộ điểm hay thông
// tin cá nhân, đếm theo quy tắc đề xuất trên issue.
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import type { RateLimitResult } from "@/lib/security/rate-limit";

import { publicStatsEndpoint, recentPublicResultsEndpoint } from "./endpoints";
import {
  createPublicStatsHandler,
  createRecentPublicResultsHandler,
  type PublicLandingDeps,
} from "./handlers";

const NOW = new Date("2027-02-01T10:00:00.000Z");
const SECRET_EMAIL_PART = "email-rieng-tu";
let db: TestDatabase;
let seq = 0;
let unitId = "";
let ownerId = "";
let limited = false;
const universities: Record<string, string> = {};

const deps: PublicLandingDeps = {
  prisma: () => db.prisma,
  now: () => NOW,
  rateLimit: {
    limiter: () => ({
      hit: (): Promise<RateLimitResult> =>
        Promise.resolve(limited ? { allowed: false, retryAfterSeconds: 7 } : { allowed: true }),
    }),
    clientIpSource: () => ({ kind: "direct" }),
  },
};
const recent = apiRoute(recentPublicResultsEndpoint, createRecentPublicResultsHandler(deps));
const stats = apiRoute(publicStatsEndpoint, createPublicStatsHandler(deps));
const get = (route: typeof recent, path: string) =>
  route(new Request("http://localhost/api/v1/public/" + path));

beforeAll(async () => {
  db = await createTestDatabase("it_359");
  for (const code of ["DUT", "DUE", "VKU"]) {
    universities[code] = (
      await db.prisma.university.create({ data: { code, name: "Trường " + code } })
    ).id;
  }
  ownerId = (await user("owner", "DUT", "STAFF")).id;
  unitId = (
    await db.prisma.organizerUnit.create({
      data: {
        universityId: universities.DUT!,
        name: "BTC",
        unitType: "CLUB",
        contactUserId: ownerId,
        contactName: "Đầu mối",
        contactEmail: "dm@example.org",
      },
    })
  ).id;
}, 120_000);
afterAll(async () => {
  await db?.drop();
});
beforeEach(async () => {
  limited = false;
  await db.prisma.competitionResult.deleteMany();
  await db.prisma.teamMember.deleteMany();
  await db.prisma.team.deleteMany();
  await db.prisma.round.deleteMany();
  await db.prisma.competition.deleteMany();
});

let userSeq = 0;
function user(key: string, code: string, systemRole = "STUDENT", accountStatus = "ACTIVE") {
  const n = ++userSeq;
  return db.prisma.user.create({
    data: {
      email: `u${n}-${SECRET_EMAIL_PART}@example.org`,
      fullName: "Người " + key,
      systemRole,
      accountStatus,
      authProvider: "GOOGLE",
      providerSubject: `sub-${n}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId: universities[code]!,
    },
  });
}

async function competition(status = "RESULTS_PUBLISHED", deadline = new Date("2027-01-01")) {
  const n = ++seq;
  return db.prisma.competition.create({
    data: {
      organizerUnitId: unitId,
      slug: "landing-" + n,
      title: "Cuộc thi " + n,
      template: "STARTUP_3_ROUNDS",
      status,
      registrationDeadline: deadline,
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: ownerId,
    },
    select: { id: true, slug: true, title: true },
  });
}

async function round(competitionId: string, publishedAt: Date | null, roundSeq = 1) {
  return (
    await db.prisma.round.create({
      data: {
        competitionId,
        seq: roundSeq,
        name: `Vòng ${roundSeq}`,
        opensAt: new Date("2027-01-02"),
        submissionDeadline: new Date("2027-01-09"),
        resultsPublishAt: publishedAt,
        resultsPublishedAt: publishedAt,
      },
    })
  ).id;
}

/** Đội có thành viên theo danh sách mã trường; `left` là các mã đã rời đội. */
async function team(
  competitionId: string,
  name: string,
  codes: readonly string[],
  options: { left?: readonly string[]; status?: string; members?: readonly string[] } = {},
) {
  const created = await db.prisma.team.create({
    data: {
      competitionId,
      name,
      source: "DIRECT",
      ...(options.status ? { status: options.status } : {}),
    },
  });
  const add = async (userId: string, code: string, isLeft: boolean, isLeader: boolean) =>
    db.prisma.teamMember.create({
      data: {
        teamId: created.id,
        competitionId,
        userId,
        universityId: universities[code]!,
        role: isLeader ? "LEADER" : "MEMBER",
        ...(isLeft ? { leftAt: new Date("2027-01-05") } : {}),
      },
    });
  for (const [i, code] of codes.entries())
    await add((await user(name, code)).id, code, false, i === 0);
  for (const code of options.left ?? []) await add((await user(name, code)).id, code, true, false);
  for (const userId of options.members ?? []) await add(userId, "DUT", false, false);
  return created.id;
}

async function result(
  roundId: string,
  competitionId: string,
  teamId: string,
  fields: { outcome?: string; awardTitle?: string | null; medal?: string | null; status?: string },
) {
  const status = fields.status ?? "PUBLISHED";
  return db.prisma.competitionResult.create({
    data: {
      competitionId,
      roundId,
      teamId,
      status,
      outcome: fields.outcome ?? "AWARDED",
      awardTitle: fields.awardTitle === undefined ? "Giải" : fields.awardTitle,
      medal: fields.medal ?? null,
      averageScore: 9.87,
      internalRank: 1,
      tieBreakNote: "GHI-CHU-NOI-BO",
      councilComment: "NHAN-XET-RIENG",
      ...(status === "PUBLISHED" ? { publishedAt: NOW } : {}),
    },
  });
}

type Recent = {
  data: {
    competition: { slug: string; title: string };
    publishedAt: string;
    winners: Record<string, unknown>[];
  }[];
};

describe("API-177 kết quả vừa công bố", () => {
  it("trả mức giải, gộp trường, xếp Vàng → Bạc → Đồng → không xếp hạng và không lộ trường riêng", async () => {
    const c = await competition();
    const r = await round(c.id, new Date("2027-01-20T13:00:00Z"));
    const gold = await team(c.id, "Đội Vàng", ["DUT", "DUE", "DUT"], { left: ["VKU"] });
    const plain = await team(c.id, "Đội Khuyến khích", ["VKU"]);
    const bronze = await team(c.id, "Đội Đồng", ["DUE"]);
    const silver = await team(c.id, "Đội Bạc", ["DUT"]);
    const advanced = await team(c.id, "Đội Đi tiếp", ["DUT"]);
    await result(r, c.id, gold, { awardTitle: "Quán quân", medal: "GOLD" });
    await result(r, c.id, silver, { awardTitle: "Á quân", medal: "SILVER" });
    await result(r, c.id, bronze, { awardTitle: "Giải ba", medal: "BRONZE" });
    await result(r, c.id, plain, { awardTitle: "Khuyến khích", medal: null });
    await result(r, c.id, advanced, { outcome: "ADVANCED", awardTitle: null });

    const res = await get(recent, "results/recent");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const raw = await res.clone().text();
    for (const secret of [
      "9.87",
      "averageScore",
      "internalRank",
      "GHI-CHU",
      "NHAN-XET",
      SECRET_EMAIL_PART,
    ])
      expect(raw).not.toContain(secret);
    const body = (await res.json()) as Recent;
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      competition: { slug: c.slug, title: c.title },
      publishedAt: "2027-01-20T13:00:00.000Z",
    });
    expect(body.data[0]!.winners).toEqual([
      {
        awardTitle: "Quán quân",
        medal: "GOLD",
        teamName: "Đội Vàng",
        logoUrl: null,
        universities: ["DUE", "DUT"],
      },
      {
        awardTitle: "Á quân",
        medal: "SILVER",
        teamName: "Đội Bạc",
        logoUrl: null,
        universities: ["DUT"],
      },
      {
        awardTitle: "Giải ba",
        medal: "BRONZE",
        teamName: "Đội Đồng",
        logoUrl: null,
        universities: ["DUE"],
      },
      {
        awardTitle: "Khuyến khích",
        medal: null,
        teamName: "Đội Khuyến khích",
        logoUrl: null,
        universities: ["VKU"],
      },
    ]);
  });

  it("bỏ vòng hẹn giờ, chưa công bố, cuộc thi nháp và cuộc thi không có đội đạt giải trước khi áp limit", async () => {
    const newest = await competition();
    await team(newest.id, "Chỉ đi tiếp", ["DUT"]).then(async (t) =>
      result(await round(newest.id, new Date("2027-01-30T00:00:00Z")), newest.id, t, {
        outcome: "ADVANCED",
        awardTitle: null,
      }),
    );
    const scheduled = await competition();
    const scheduledRound = await db.prisma.round.create({
      data: {
        competitionId: scheduled.id,
        seq: 1,
        name: "Hẹn giờ",
        opensAt: new Date("2027-01-02"),
        submissionDeadline: new Date("2027-01-09"),
        resultsPublishAt: new Date("2027-03-01T00:00:00Z"),
      },
    });
    await result(scheduledRound.id, scheduled.id, await team(scheduled.id, "Hẹn", ["DUT"]), {
      status: "STAGED",
    });
    const future = await competition();
    const futureRound = await round(future.id, new Date("2027-03-01T00:00:00Z"));
    await result(futureRound, future.id, await team(future.id, "Tương lai", ["DUT"]), {});
    const draft = await competition("DRAFT");
    const draftRound = await round(draft.id, new Date("2027-01-29T00:00:00Z"));
    await result(draftRound, draft.id, await team(draft.id, "Nháp", ["DUT"]), {});
    const older = await competition();
    const olderRound = await round(older.id, new Date("2027-01-10T00:00:00Z"));
    await result(olderRound, older.id, await team(older.id, "Cũ", ["DUT"]), {});
    const old = await competition();
    // Hai vòng có giải: chỉ lấy vòng mới nhất của cuộc thi.
    const oldR1 = await round(old.id, new Date("2027-01-05T00:00:00Z"), 1);
    const oldR2 = await round(old.id, new Date("2027-01-15T00:00:00Z"), 2);
    const oldTeam = await team(old.id, "Hai vòng", ["DUT"]);
    await result(oldR1, old.id, oldTeam, { awardTitle: "Vòng 1" });
    await result(oldR2, old.id, oldTeam, { awardTitle: "Vòng 2" });

    const all = (await (await get(recent, "results/recent?limit=12")).json()) as Recent;
    expect(all.data.map((item) => item.competition.slug)).toEqual([old.slug, older.slug]);
    expect(all.data[0]!.winners[0]).toMatchObject({ awardTitle: "Vòng 2" });
    const one = (await (await get(recent, "results/recent?limit=1")).json()) as Recent;
    expect(one.data.map((item) => item.competition.slug)).toEqual([old.slug]);
  });

  it("trả mảng rỗng khi chưa có kết quả, kiểm limit và giới hạn tần suất", async () => {
    expect(await (await get(recent, "results/recent")).json()).toEqual({ data: [] });
    for (const bad of ["0", "13", "1.5", "abc"])
      expect((await get(recent, "results/recent?limit=" + bad)).status).toBe(400);
    limited = true;
    const blocked = await get(recent, "results/recent");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("7");
  });
});

describe("API-178 số liệu hôm nay", () => {
  it("đếm cuộc thi còn hạn, đội chưa rút, sinh viên ACTIVE duy nhất và trường thực tế", async () => {
    const open = await competition("PUBLISHED", new Date("2027-03-01"));
    await competition("PUBLISHED", new Date("2027-01-15")); // hết hạn đăng ký
    await competition("DRAFT", new Date("2027-03-01")); // chưa công khai
    const other = await competition("JUDGING");
    const shared = await user("chung", "DUT");
    await team(open.id, "A", ["DUT", "DUE"], { left: ["VKU"], members: [shared.id] });
    await team(other.id, "B", ["DUE"], { members: [shared.id] });
    await team(other.id, "Rút", ["VKU"], { status: "WITHDRAWN" });
    const suspended = await user("khoa", "VKU", "STUDENT", "SUSPENDED");
    await team(other.id, "C", [], { members: [suspended.id] });

    const res = await get(stats, "stats");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      // A (2 + người chung), B (1 + người chung), C (chỉ người bị đình chỉ, không tính); VKU chỉ có
      // người đã rời hoặc bị đình chỉ nên không tính trường.
      data: { openCompetitions: 1, teams: 3, students: 4, universities: 2 },
    });
  });

  it("trả 0 khi chưa có dữ liệu", async () => {
    expect(await (await get(stats, "stats")).json()).toEqual({
      data: { openCompetitions: 0, teams: 0, students: 0, universities: 0 },
    });
  });
});

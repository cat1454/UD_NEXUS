// T-421 trên PostgreSQL thật: API-16 theo giai đoạn, năm, nhóm và số liệu cuộc thi đã tổ chức (G01).
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories, type TestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { NO_GROUP_KEY, listCompetitionsEndpoint, type CompetitionPage } from "./endpoints";
import { createListCompetitionsHandler } from "./handlers";

const NOW = new Date("2027-01-05T02:00:00.000Z");
const YEAR_END = new Date("2026-12-31T16:59:59.000Z");
const YEAR_START = new Date("2026-12-31T17:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

let db: TestDatabase;
let f: TestFactories;
let unitA: { id: string };
let unitB: { id: string };

beforeAll(async () => {
  db = await createTestDatabase("it_t421");
  f = createTestFactories(db.prisma, { namespace: "t421" });
  unitA = await f.organizerUnit({ name: "Đoàn trường A" });
  unitB = await f.organizerUnit({ name: "CLB B" });
  const create = async (
    slug: string,
    status: string,
    unit: { id: string },
    field: string | null,
    opensAt: Date | null,
  ) => {
    const competition = await f.competition({
      slug,
      title: slug,
      status,
      field,
      organizerUnitId: unit.id,
    });
    if (opensAt !== null) await addRound(competition.id, 1, opensAt);
    return competition;
  };
  await create("cuoi-nam-2026", "RESULTS_PUBLISHED", unitA, "AI", YEAR_END);
  await create("dau-nam-2027", "PUBLISHED", unitA, "ai", YEAR_START);
  await create("dang-cham", "JUDGING", unitB, "Khởi nghiệp", YEAR_START);
  await create("luu-tru", "ARCHIVED", unitB, null, new Date("2025-05-01T00:00:00.000Z"));
  await create("chua-co-vong", "PUBLISHED", unitB, null, null);
  await create("ban-nhap", "DRAFT", unitA, "AI", YEAR_START);
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

function addRound(competitionId: string, seq: number, opensAt: Date, publishedAt?: Date) {
  return db.prisma.round.create({
    data: {
      competitionId,
      seq,
      name: `Vòng ${seq}`,
      status: "DONE",
      opensAt,
      submissionDeadline: new Date(opensAt.getTime() + DAY_MS),
      ...(publishedAt === undefined ? {} : { resultsPublishedAt: publishedAt }),
    },
  });
}

async function request(query: string, prisma: PrismaClient = db.prisma) {
  const handler = apiRoute(
    listCompetitionsEndpoint,
    createListCompetitionsHandler({ prisma: () => prisma, now: () => NOW }),
  );
  return handler(new Request(`http://localhost:3000/api/v1/competitions?${query}`));
}

async function list(query: string, prisma?: PrismaClient) {
  const response = await request(query, prisma);
  expect(response.status).toBe(200);
  return (await response.json()) as CompetitionPage;
}

const slugs = (body: CompetitionPage) => body.data.map((row) => row.slug).sort();

describe("API-16 · giai đoạn và năm", () => {
  it("tách đang diễn ra và đã tổ chức, không trả DRAFT", async () => {
    expect(slugs(await list("phase=ONGOING"))).toEqual([
      "chua-co-vong",
      "dang-cham",
      "dau-nam-2027",
    ]);
    expect(slugs(await list("phase=PAST"))).toEqual(["cuoi-nam-2026", "luu-tru"]);
    expect(slugs(await list("phase=PAST&status=PUBLISHED"))).toEqual([]);
  });

  it("năm đổi lúc 0 giờ GMT+7 theo ngày mở vòng 1, không theo vòng sau", async () => {
    expect(slugs(await list("year=2026"))).toEqual(["cuoi-nam-2026"]);
    expect(slugs(await list("year=2027"))).toEqual(["dang-cham", "dau-nam-2027"]);
    const past = await db.prisma.competition.findUniqueOrThrow({
      where: { slug: "cuoi-nam-2026" },
    });
    const second = await addRound(past.id, 2, YEAR_START);
    expect(slugs(await list("year=2027"))).toEqual(["dang-cham", "dau-nam-2027"]);
    await db.prisma.round.delete({ where: { id: second.id } });
  });
});

describe("API-16 · nhóm", () => {
  it("đếm trên toàn bộ kết quả lọc, không phụ thuộc trang", async () => {
    const body = await list("groupBy=YEAR&size=1&page=2");
    expect(body.data).toHaveLength(1);
    expect(body.groups).toEqual([
      { key: "2027", label: "Năm 2027", count: 2 },
      { key: "2026", label: "Năm 2026", count: 1 },
      { key: "2025", label: "Năm 2025", count: 1 },
      { key: NO_GROUP_KEY, label: "Chưa có lịch vòng 1", count: 1 },
    ]);
    expect((await list("size=1")).groups).toBeNull();
  });

  it("nhóm theo đơn vị và theo lĩnh vực không phân biệt hoa thường", async () => {
    expect((await list("groupBy=UNIT&phase=ONGOING")).groups).toEqual([
      { key: unitB.id, label: "CLB B", count: 2 },
      { key: unitA.id, label: "Đoàn trường A", count: 1 },
    ]);
    const fields = (await list("groupBy=FIELD")).groups;
    expect(fields?.map(({ label, count }) => [label.toLowerCase(), count])).toEqual([
      ["ai", 2],
      ["khởi nghiệp", 1],
      ["chưa phân lĩnh vực", 2],
    ]);
  });

  it("chọn một nhóm chỉ thu hẹp danh sách; số cuộc thi khớp count của nhóm", async () => {
    for (const groupBy of ["UNIT", "FIELD", "YEAR"]) {
      const all = await list(`groupBy=${groupBy}`);
      for (const group of all.groups ?? []) {
        const one = await list(`groupBy=${groupBy}&group=${encodeURIComponent(group.key)}`);
        expect(one.meta.total, `${groupBy} ${group.label}`).toBe(group.count);
        expect(one.groups).toEqual(all.groups);
      }
    }
  });

  it("không có kết quả thì danh sách nhóm rỗng", async () => {
    expect(await list("groupBy=FIELD&keyword=khong-ton-tai")).toMatchObject({
      data: [],
      groups: [],
    });
  });

  it.each(["group=2026", "groupBy=YEAR&group=abc", "groupBy=UNIT&group=1", "groupBy=X", "year=1"])(
    "từ chối %s",
    async (query) => {
      expect((await request(query)).status).toBe(400);
    },
  );
});

describe("API-16 · cuộc thi đã tổ chức", () => {
  it("trả số đội, sinh viên, trường và giải đã công bố, không lộ điểm hay người", async () => {
    const competition = await f.competition({
      slug: "co-ket-qua",
      status: "RESULTS_PUBLISHED",
      organizerUnitId: unitA.id,
      field: "Kết quả",
    });
    const first = await addRound(competition.id, 1, YEAR_END, new Date("2027-01-02T00:00:00Z"));
    const final = await addRound(competition.id, 2, YEAR_START, new Date("2027-01-03T00:00:00Z"));
    const [dut, vku] = [await f.university(), await f.university()];
    const addTeam = async (name: string, status: string, members: { id: string }[]) => {
      const team = await db.prisma.team.create({
        data: { competitionId: competition.id, name, status, source: "DIRECT" },
      });
      for (const [index, user] of members.entries()) {
        await db.prisma.teamMember.create({
          data: {
            teamId: team.id,
            competitionId: competition.id,
            userId: user.id,
            universityId: index === 0 ? dut.id : vku.id,
            role: index === 0 ? "LEADER" : "MEMBER",
          },
        });
      }
      return team;
    };
    const gold = await addTeam("Đội Vàng", "ELIGIBLE", [await f.user({}), await f.user({})]);
    const silver = await addTeam("Đội Bạc", "ELIGIBLE", [
      await f.user({}),
      await f.user({ accountStatus: "SUSPENDED" }),
    ]);
    await addTeam("Đội Rút", "WITHDRAWN", [await f.user({})]);
    const result = (
      round: { id: string },
      team: { id: string },
      data: { status?: string; awardTitle: string; medal: string | null },
    ) =>
      db.prisma.competitionResult.create({
        data: {
          competitionId: competition.id,
          roundId: round.id,
          teamId: team.id,
          status: "PUBLISHED",
          outcome: "AWARDED",
          averageScore: 9.75,
          internalRank: 7,
          publishedAt: NOW,
          ...data,
        },
      });
    await result(first, silver, { awardTitle: "Giải vòng 1", medal: null });
    await result(final, silver, { awardTitle: "Giải Nhì", medal: "SILVER" });
    await result(final, gold, { awardTitle: "Giải Nhất", medal: "GOLD" });

    const body = await list("field=Kết quả");
    expect(body.data[0]?.archive).toEqual({
      teams: 2,
      students: 3,
      universities: 2,
      awards: [
        { awardTitle: "Giải Nhất", medal: "GOLD", teamName: "Đội Vàng" },
        { awardTitle: "Giải Nhì", medal: "SILVER", teamName: "Đội Bạc" },
      ],
    });
    expect(JSON.stringify(body)).not.toMatch(/averageScore|internalRank|9\.75|userId|@/);

    await db.prisma.competitionResult.updateMany({
      where: { competitionId: competition.id },
      data: { status: "STAGED", publishedAt: null },
    });
    expect((await list("field=Kết quả")).data[0]?.archive?.awards).toEqual([]);
  });

  it("cuộc thi đang diễn ra không có số liệu lưu trữ", async () => {
    expect((await list("phase=ONGOING")).data.every((row) => row.archive === null)).toBe(true);
  });

  it("số truy vấn không tăng theo số cuộc thi", async () => {
    let count = 0;
    const counted = db.prisma.$extends({
      query: {
        $allOperations({ args, query }) {
          count += 1;
          return query(args);
        },
      },
    }) as unknown as PrismaClient;
    const measure = async (query: string) => {
      count = 0;
      await list(query, counted);
      return count;
    };
    for (const groupBy of ["UNIT", "FIELD", "YEAR"]) {
      const one = await measure(`phase=PAST&groupBy=${groupBy}&size=1`);
      const before = (await list("phase=PAST")).meta.total;
      await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          f.competition({
            slug: `them-${groupBy.toLowerCase()}-${index}`,
            status: "ARCHIVED",
            field: `Lĩnh vực ${index}`,
          }),
        ),
      );
      expect((await list("phase=PAST")).meta.total).toBe(before + 5);
      expect(await measure(`phase=PAST&groupBy=${groupBy}&size=50`)).toBe(one);
    }
  });
});

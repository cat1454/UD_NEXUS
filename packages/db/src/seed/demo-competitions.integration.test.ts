// T-121 — seed cuộc thi mẫu trên PostgreSQL thật: qua đủ CHECK, FK, UNIQUE và chạy lại không nhân bản.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createIsolatedTestDatabase, type IsolatedTestDatabase } from "../testing/database";

import { DEMO_ACCOUNTS } from "./demo-accounts";
import { DEMO_COMPETITION_ACCOUNTS, DEMO_COMPETITIONS } from "./demo-competitions";
import { readStudentDemoOptions, seedStudentDemoScenario } from "./demo-student-flow";
import { seedDatabase } from "./seed";

const NOW = new Date("2026-12-20T17:40:00Z");
let db: IsolatedTestDatabase;

async function counts() {
  const { prisma } = db;
  return {
    users: await prisma.user.count(),
    units: await prisma.organizerUnit.count(),
    competitions: await prisma.competition.count(),
    rounds: await prisma.round.count(),
    rubric: await prisma.rubricCriterion.count(),
    teams: await prisma.team.count(),
    members: await prisma.teamMember.count(),
    invitations: await prisma.invitation.count(),
    submissions: await prisma.submission.count(),
    versions: await prisma.submissionVersion.count(),
    assignments: await prisma.judgeAssignment.count(),
    scores: await prisma.score.count(),
    scoreItems: await prisma.scoreItem.count(),
    results: await prisma.competitionResult.count(),
  };
}

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t121");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

describe("seed cuộc thi mẫu", () => {
  it("từ chối cuộc thi mẫu khi không bật tài khoản mẫu", async () => {
    await expect(
      seedDatabase(db.prisma, {
        includeDemoAccounts: false,
        includeDemoCompetitions: true,
        now: NOW,
      }),
    ).rejects.toThrow(/tài khoản mẫu/);
  });

  it("ghi đủ dữ liệu và chạy lại không nhân bản", async () => {
    const options = { includeDemoAccounts: true, includeDemoCompetitions: true, now: NOW };
    const summary = await seedDatabase(db.prisma, options);
    const first = await counts();
    await seedDatabase(db.prisma, options);

    expect(summary.demoCompetitions).toBe(DEMO_COMPETITIONS.length);
    expect(await counts()).toEqual(first);
    expect(first.users).toBe(DEMO_ACCOUNTS.length + DEMO_COMPETITION_ACCOUNTS.length);
    expect(first.competitions).toBe(DEMO_COMPETITIONS.length);
    expect(first.teams).toBe(DEMO_COMPETITIONS.reduce((n, c) => n + c.teams.length, 0));
    expect(first.scores).toBeGreaterThan(0);
    expect(first.results).toBeGreaterThan(0);
  }, 120_000);

  it("chạy chung với kịch bản sinh viên của db:seed:demo, lặp lại không nhân bản", async () => {
    const seedAll = async () => {
      await seedDatabase(db.prisma, {
        includeDemoAccounts: true,
        includeDemoCompetitions: true,
        now: NOW,
      });
      await seedStudentDemoScenario(
        db.prisma,
        readStudentDemoOptions({ ALLOW_DEMO_SEED: "true" }, []),
      );
      return { ...(await counts()), posts: await db.prisma.feedPost.count() };
    };
    const first = await seedAll();
    expect(await seedAll()).toEqual(first);
    expect(first.posts).toBeGreaterThan(0);
    expect(first.competitions).toBeGreaterThan(DEMO_COMPETITIONS.length);

    const statuses = await db.prisma.competition.findMany({ distinct: ["status"] });
    expect(new Set(statuses.map((row) => row.status))).toEqual(
      new Set(["DRAFT", "PUBLISHED", "JUDGING", "RESULTS_STAGED", "RESULTS_PUBLISHED"]),
    );
  }, 180_000);

  it("kết quả công khai: vòng đã công bố có đội đạt giải kèm trường của thành viên", async () => {
    const rows = await db.prisma.competitionResult.findMany({
      where: {
        status: "PUBLISHED",
        outcome: "AWARDED",
        competition: { slug: "hackathon-ai-thuong-mai-dien-tu-2026" },
        round: { resultsPublishedAt: { not: null } },
      },
      select: {
        awardTitle: true,
        team: {
          select: { name: true, members: { select: { university: { select: { code: true } } } } },
        },
      },
    });

    expect(rows.map((r) => r.awardTitle).sort()).toEqual(
      ["Giải Ba", "Giải Nhì", "Giải Quán quân", "Giải Triển vọng"].sort(),
    );
    for (const row of rows) expect(row.team.members.length).toBeGreaterThan(0);
  });

  it("vòng đang chấm có phiếu ở đủ ba trạng thái và phiếu khóa có điểm mọi tiêu chí", async () => {
    const assignments = await db.prisma.judgeAssignment.findMany({
      where: { competition: { slug: "nckh-sinh-vien-2026-2027" } },
      select: {
        status: true,
        score: { select: { status: true, average: true, scoreItems: true } },
      },
    });

    expect(new Set(assignments.map((a) => a.status))).toEqual(
      new Set(["ASSIGNED", "IN_PROGRESS", "LOCKED"]),
    );
    for (const a of assignments) {
      if (a.status === "ASSIGNED") expect(a.score).toBeNull();
      if (a.status === "LOCKED") {
        expect(a.score?.status).toBe("LOCKED");
        expect(a.score?.average).not.toBeNull();
        expect(a.score?.scoreItems).toHaveLength(5);
      }
      if (a.status === "IN_PROGRESS") expect(a.score?.status).toBe("DRAFT");
    }
  });

  it("giám khảo và cố vấn mẫu có quyền theo cuộc thi qua lời mời đã nhận", async () => {
    const judge = await db.prisma.user.findFirstOrThrow({
      where: { providerSubject: "seed:giam-khao" },
    });
    const invitations = await db.prisma.invitation.findMany({
      where: { acceptedById: judge.id, kind: "JUDGE", status: "ACCEPTED" },
      select: { coiDeclaredAt: true },
    });

    expect(invitations.length).toBe(
      DEMO_COMPETITIONS.filter((c) => c.judges.includes("giam-khao")).length,
    );
    for (const invitation of invitations) expect(invitation.coiDeclaredAt).not.toBeNull();
  });
});

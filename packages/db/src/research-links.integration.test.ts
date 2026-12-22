// T-160: kiểm ràng buộc nguồn–đích Lab-to-Market (QT16, QT17) trên PostgreSQL thật, không kiểm logic service.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Prisma } from "./generated/prisma/client";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createCompetition, createUser } from "./testing/factories";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type Direction = "TO_COMPETITION" | "TO_RESEARCH";

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("it_t160");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function createProject() {
  const lead = await createUser(db.prisma);
  return db.prisma.researchProject.create({
    data: { leadId: lead.id, title: "Đề tài", summary: "Tóm tắt" },
  });
}

/** Tên đội duy nhất trong cuộc thi (ux_teams_competition_name), nên mỗi đội cần một tên riêng. */
function uniqueTeamName() {
  return `Đội ${randomUUID()}`;
}

function createTeam(competitionId: string) {
  return db.prisma.team.create({
    data: { competitionId, name: uniqueTeamName(), source: "DIRECT" },
  });
}

async function createPair() {
  const project = await createProject();
  const competition = await createCompetition(db.prisma);
  const team = await createTeam(competition.id);
  return { project, competition, team };
}

function createLink(
  projectId: string,
  team: { id: string; competitionId: string },
  direction: Direction,
) {
  return db.prisma.researchCompetitionLink.create({
    data: { projectId, teamId: team.id, competitionId: team.competitionId, direction },
  });
}

/** Chèn bằng SQL để lỗi trả về giữ nguyên tên ràng buộc của PostgreSQL. */
function insertLinkRaw(
  projectId: string,
  teamId: string,
  competitionId: string,
  direction: string,
) {
  const table = Prisma.raw(`"${db.schemaName}"."research_competition_links"`);
  return db.prisma.$executeRaw`
    INSERT INTO ${table} (id, project_id, team_id, competition_id, direction)
    VALUES (${randomUUID()}::uuid, ${projectId}::uuid, ${teamId}::uuid, ${competitionId}::uuid, ${direction})`;
}

function deleteRaw(tableName: string, id: string) {
  const table = Prisma.raw(`"${db.schemaName}"."${tableName}"`);
  return db.prisma.$executeRaw`DELETE FROM ${table} WHERE id = ${id}::uuid`;
}

/** Lỗi phải đến từ đúng khóa của liên kết, không phải khóa khác như tên đội. */
function expectUniqueViolation(error: unknown, constraint: string) {
  expect(error).toMatchObject({ code: "P2002" });
  expect(JSON.stringify(error) + String(error)).toContain(constraint);
}

describe("research_competition_links (T-160)", () => {
  it("có đủ index đúng tên, cột và điều kiện theo chiều", async () => {
    const rows = await db.prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = ${db.schemaName} AND tablename = 'research_competition_links'`;
    const definitions = new Map(rows.map((row) => [row.indexname, row.indexdef]));

    for (const [name, columns] of [
      ["idx_research_links_project", "(project_id)"],
      ["idx_research_links_team", "(team_id)"],
      ["idx_research_links_competition", "(competition_id)"],
    ] as const) {
      expect(definitions.get(name)).toContain(columns);
      expect(definitions.get(name)).not.toContain(" WHERE ");
    }
    for (const [name, columns, direction] of [
      ["ux_research_links_to_competition", "(project_id, competition_id)", "TO_COMPETITION"],
      ["ux_research_links_to_research", "(team_id)", "TO_RESEARCH"],
    ] as const) {
      expect(definitions.get(name)).toContain("CREATE UNIQUE INDEX");
      expect(definitions.get(name)).toContain(columns);
      expect(definitions.get(name)).toMatch(new RegExp(` WHERE .*'${direction}'`));
    }
  });

  it("tạo liên kết hợp lệ với UUIDv7 và đọc được từ cả hai phía", async () => {
    const { project, competition, team } = await createPair();

    const link = await createLink(project.id, team, "TO_COMPETITION");

    expect(link.id).toMatch(UUID_V7);
    expect(link.createdAt).toBeInstanceOf(Date);
    const source = await db.prisma.researchProject.findUniqueOrThrow({
      where: { id: project.id },
      select: { competitionLinks: { select: { teamId: true } } },
    });
    const target = await db.prisma.team.findUniqueOrThrow({
      where: { id: team.id },
      select: { researchLinks: { select: { projectId: true, competitionId: true } } },
    });
    expect(source.competitionLinks).toEqual([{ teamId: team.id }]);
    expect(target.researchLinks).toEqual([
      { projectId: project.id, competitionId: competition.id },
    ]);
  });

  it("TO_COMPETITION: chặn đội thứ hai cho cùng đề tài và cuộc thi, cho phép cuộc thi khác", async () => {
    const { project, competition, team } = await createPair();
    const secondTeam = await createTeam(competition.id);
    const other = await createPair();
    await createLink(project.id, team, "TO_COMPETITION");

    await expect(
      insertLinkRaw(project.id, secondTeam.id, competition.id, "TO_COMPETITION"),
    ).rejects.toThrow("ux_research_links_to_competition");
    await expect(createLink(project.id, other.team, "TO_COMPETITION")).resolves.toMatchObject({
      competitionId: other.competition.id,
    });
  });

  it("TO_RESEARCH: chặn đề tài thứ hai cho cùng đội, cho phép đội khác", async () => {
    const { project, competition, team } = await createPair();
    const secondProject = await createProject();
    const secondTeam = await createTeam(competition.id);
    await createLink(project.id, team, "TO_RESEARCH");

    await expect(
      insertLinkRaw(secondProject.id, team.id, competition.id, "TO_RESEARCH"),
    ).rejects.toThrow("ux_research_links_to_research");
    await expect(createLink(secondProject.id, secondTeam, "TO_RESEARCH")).resolves.toMatchObject({
      teamId: secondTeam.id,
    });
  });

  it("hai chiều có khóa độc lập: đội sinh từ đề tài vẫn tạo được đề tài mới", async () => {
    const { project, team } = await createPair();
    const nextProject = await createProject();
    await createLink(project.id, team, "TO_COMPETITION");

    await expect(createLink(nextProject.id, team, "TO_RESEARCH")).resolves.toMatchObject({
      projectId: nextProject.id,
    });
    expect(await db.prisma.researchCompetitionLink.count({ where: { teamId: team.id } })).toBe(2);
  });

  it("hai giao dịch TO_COMPETITION song song: chỉ một đội và một liên kết được giữ", async () => {
    const project = await createProject();
    const competition = await createCompetition(db.prisma);
    const createDraftTeam = () =>
      db.prisma.$transaction(async (tx) => {
        const team = await tx.team.create({
          data: { competitionId: competition.id, name: uniqueTeamName(), source: "RESEARCH" },
        });
        return tx.researchCompetitionLink.create({
          data: {
            projectId: project.id,
            teamId: team.id,
            competitionId: competition.id,
            direction: "TO_COMPETITION",
          },
        });
      });

    const results = await Promise.allSettled([createDraftTeam(), createDraftTeam()]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expectUniqueViolation(rejected?.reason, "ux_research_links_to_competition");
    expect(await db.prisma.team.count({ where: { competitionId: competition.id } })).toBe(1);
    expect(
      await db.prisma.researchCompetitionLink.count({ where: { projectId: project.id } }),
    ).toBe(1);
  });

  it("hai giao dịch TO_RESEARCH song song: chỉ một đề tài và một liên kết được giữ", async () => {
    const { competition, team } = await createPair();
    const lead = await createUser(db.prisma);
    const createDraftProject = () =>
      db.prisma.$transaction(async (tx) => {
        const project = await tx.researchProject.create({
          data: { leadId: lead.id, title: "Đề tài từ đội", summary: "Tóm tắt" },
        });
        return tx.researchCompetitionLink.create({
          data: {
            projectId: project.id,
            teamId: team.id,
            competitionId: competition.id,
            direction: "TO_RESEARCH",
          },
        });
      });

    const results = await Promise.allSettled([createDraftProject(), createDraftProject()]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expectUniqueViolation(rejected?.reason, "ux_research_links_to_research");
    expect(await db.prisma.researchProject.count({ where: { leadId: lead.id } })).toBe(1);
    expect(await db.prisma.researchCompetitionLink.count({ where: { teamId: team.id } })).toBe(1);
  });

  it("chặn gắn đội với cuộc thi khác cuộc thi của đội", async () => {
    const { project, team } = await createPair();
    const otherCompetition = await createCompetition(db.prisma);

    for (const direction of ["TO_COMPETITION", "TO_RESEARCH"]) {
      await expect(
        insertLinkRaw(project.id, team.id, otherCompetition.id, direction),
      ).rejects.toThrow("research_competition_links_team_id_competition_id_fkey");
    }
  });

  it("chặn chiều không hợp lệ và đề tài không tồn tại", async () => {
    const { project, competition, team } = await createPair();

    await expect(insertLinkRaw(project.id, team.id, competition.id, "INVALID")).rejects.toThrow(
      "research_competition_links_direction_check",
    );
    await expect(
      insertLinkRaw(randomUUID(), team.id, competition.id, "TO_RESEARCH"),
    ).rejects.toThrow("research_competition_links_project_id_fkey");
  });

  it("không xóa được đề tài hoặc đội khi còn liên kết", async () => {
    const { project, team } = await createPair();
    const link = await createLink(project.id, team, "TO_RESEARCH");

    await expect(deleteRaw("research_projects", project.id)).rejects.toThrow(
      "research_competition_links_project_id_fkey",
    );
    await expect(deleteRaw("teams", team.id)).rejects.toThrow(
      "research_competition_links_team_id_competition_id_fkey",
    );

    // Bỏ liên kết rồi xóa được: chứng minh lỗi đến từ chính hai khóa ngoại này.
    await db.prisma.researchCompetitionLink.delete({ where: { id: link.id } });
    await expect(deleteRaw("research_projects", project.id)).resolves.toBe(1);
    await expect(deleteRaw("teams", team.id)).resolves.toBe(1);
  });
});

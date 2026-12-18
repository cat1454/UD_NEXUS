// T-152: kiểm ràng buộc dữ liệu NCKH trên PostgreSQL thật, không kiểm logic service.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Prisma } from "./generated/prisma/client";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createUniversity, createUser } from "./testing/factories";

const run = promisify(execFile);
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PROJECT_STATUSES = [
  "DRAFT",
  "AWAITING_ADVISOR",
  "AWAITING_UNIT",
  "ACTIVE",
  "AWAITING_ACCEPTANCE",
  "CLOSED",
];
const MEMBER_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED"];
let db: TestDatabase;
let testUrl: string;

function sqlTable(name: string) {
  return Prisma.raw(`"${db.schemaName}"."${name}"`);
}

beforeAll(async () => {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) throw new Error("Thiếu DATABASE_URL cho test tích hợp.");
  db = await createTestDatabase("it_t152");
  const url = new URL(baseUrl);
  url.searchParams.set("schema", db.schemaName);
  testUrl = url.toString();
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function draft() {
  const lead = await createUser(db.prisma);
  return db.prisma.researchProject.create({
    data: { leadId: lead.id, title: "Đề tài", summary: "Tóm tắt" },
  });
}

async function completeProject(status = "ACTIVE") {
  // Các user riêng biệt để RESTRICT không vô tình bị FK của đơn vị/thành viên chặn trước.
  const lead = await createUser(db.prisma);
  const advisor = await createUser(db.prisma);
  const contact = await createUser(db.prisma);
  const university = await createUniversity(db.prisma);
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: "Đơn vị NCKH",
      unitType: "FACULTY",
      contactUserId: contact.id,
      contactName: "Liên hệ",
      contactEmail: contact.email,
    },
  });
  return db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Đề tài đầy đủ",
      summary: "Tóm tắt",
      question: "Câu hỏi",
      objective: "Mục tiêu",
      method: "Phương pháp",
      status,
    },
  });
}

async function invitation(status = "PENDING") {
  const project = await draft();
  const user = await createUser(db.prisma);
  return db.prisma.researchMember.create({
    data: { projectId: project.id, userId: user.id, status },
  });
}

describe("migration NCKH (T-152)", () => {
  it("khớp schema với migration đã áp vào schema test", async () => {
    const result = await run(
      "pnpm",
      [
        "exec",
        "prisma",
        "migrate",
        "diff",
        "--from-config-datasource",
        "--to-schema",
        "prisma/schema",
        "--exit-code",
      ],
      {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        env: { ...process.env, DATABASE_URL: testUrl },
        shell: process.platform === "win32",
      },
    );
    expect(result.stdout).toContain("No difference detected.");
  });

  it("có đủ index đúng tên/cột và unique không lọc trạng thái", async () => {
    const rows = await db.prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = ${db.schemaName}
      AND tablename IN ('research_projects', 'research_members', 'research_decisions')`;
    const expected = [
      ["idx_research_projects_lead_status", "(lead_id, status)"],
      ["idx_research_projects_advisor_status", "(advisor_id, status)"],
      ["idx_research_projects_unit_status", "(unit_id, status)"],
      ["idx_research_members_user_status", "(user_id, status)"],
      ["ux_research_members_pair", "(project_id, user_id)"],
      ["idx_research_decisions_project_time", "(project_id, created_at)"],
    ];
    for (const [name, columns] of expected) {
      const row = rows.find((item) => item.indexname === name);
      expect(row).toBeDefined();
      expect(row?.indexdef).toContain(columns);
      expect(row?.indexdef).not.toContain(" WHERE ");
      if (name === "ux_research_members_pair")
        expect(row?.indexdef).toContain("CREATE UNIQUE INDEX");
    }
  });

  it("tạo DRAFT tối thiểu độc lập với đội/thi, UUIDv7 và default", async () => {
    const project = await draft();
    expect(project.id).toMatch(UUID_V7);
    expect(project).toMatchObject({
      status: "DRAFT",
      advisorId: null,
      unitId: null,
      question: null,
      objective: null,
      method: null,
    });
    expect(project.createdAt).toBeInstanceOf(Date);
    expect(project.updatedAt).toBeInstanceOf(Date);
    expect(await db.prisma.team.count()).toBe(0);
    expect(await db.prisma.competition.count()).toBe(0);
    const user = await createUser(db.prisma);
    const member = await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: user.id },
    });
    expect(member.id).toMatch(UUID_V7);
    expect(member.status).toBe("PENDING");
    expect(member.createdAt).toBeInstanceOf(Date);
    expect(member.updatedAt).toBeInstanceOf(Date);
    const other = await draft();
    await expect(
      db.prisma.researchMember.create({ data: { projectId: other.id, userId: user.id } }),
    ).resolves.toMatchObject({ userId: user.id });
  });

  it.each(PROJECT_STATUSES)("chấp nhận hồ sơ đầy đủ ở %s", async (status) => {
    expect((await completeProject(status)).status).toBe(status);
  });

  it.each(MEMBER_STATUSES)(
    "chấp nhận lời mời %s và chặn trùng cặp dù trạng thái khác",
    async (status) => {
      const member = await invitation(status);
      const otherStatus = status === "PENDING" ? "ACCEPTED" : "PENDING";
      await expect(db.prisma.$executeRaw`
      INSERT INTO ${sqlTable("research_members")} (id, project_id, user_id, status)
      VALUES (${randomUUID()}::uuid, ${member.projectId}::uuid, ${member.userId}::uuid, ${otherStatus})
    `).rejects.toThrow("ux_research_members_pair");
      expect(
        await db.prisma.researchMember.count({
          where: { projectId: member.projectId, userId: member.userId },
        }),
      ).toBe(1);
    },
  );

  it.each(["DECLINED", "EXPIRED"])(
    "mời lại bằng cập nhật dòng %s, cập nhật updatedAt",
    async (status) => {
      const member = await invitation(status);
      const oldTime = new Date("2020-01-01T00:00:00Z");
      await db.prisma.researchMember.update({
        where: { id: member.id },
        data: { updatedAt: oldTime },
      });
      const updated = await db.prisma.researchMember.update({
        where: { id: member.id },
        data: { status: "PENDING" },
      });
      expect(updated).toMatchObject({
        id: member.id,
        status: "PENDING",
        createdAt: member.createdAt,
      });
      expect(updated.updatedAt.getTime()).toBeGreaterThan(oldTime.getTime());
      expect(
        await db.prisma.researchMember.count({
          where: { projectId: member.projectId, userId: member.userId },
        }),
      ).toBe(1);
    },
  );

  it("chặn trạng thái không hợp lệ ở cả hai bảng bằng CHECK đúng tên", async () => {
    const project = await completeProject();
    const member = await invitation();
    await expect(
      db.prisma
        .$executeRaw`UPDATE ${sqlTable("research_projects")} SET status = 'INVALID' WHERE id = ${project.id}::uuid`,
    ).rejects.toThrow("research_projects_status_check");
    await expect(
      db.prisma
        .$executeRaw`UPDATE ${sqlTable("research_members")} SET status = 'INVALID' WHERE id = ${member.id}::uuid`,
    ).rejects.toThrow("research_members_status_check");
  });

  for (const status of PROJECT_STATUSES.filter((value) => value !== "DRAFT")) {
    it.each(["advisor_id", "unit_id", "question", "objective", "method"])(
      `${status}: chặn NULL ở %s`,
      async (column) => {
        const project = await completeProject(status);
        // Identifier chỉ lấy từ danh sách hằng phía trên, giá trị luôn parameterized.
        await expect(
          db.prisma.$executeRaw(
            Prisma.sql`UPDATE ${sqlTable("research_projects")} SET ${Prisma.raw(column)} = NULL WHERE id = ${project.id}::uuid`,
          ),
        ).rejects.toThrow("research_projects_submitted_fields_check");
        await db.prisma.researchProject.update({
          where: { id: project.id },
          data: { status: "DRAFT" },
        });
        await expect(
          db.prisma.$executeRaw(
            Prisma.sql`UPDATE ${sqlTable("research_projects")} SET ${Prisma.raw(column)} = NULL WHERE id = ${project.id}::uuid`,
          ),
        ).resolves.toBe(1);
      },
    );
  }

  it.each([
    ["research_projects", "lead_id", "users"],
    ["research_projects", "advisor_id", "users"],
    ["research_projects", "unit_id", "organizer_units"],
    ["research_members", "project_id", "research_projects"],
    ["research_members", "user_id", "users"],
  ])("%s.%s: kiểm FK thiếu đích và DELETE RESTRICT", async (table, column, targetTable) => {
    const project = await completeProject();
    const user = await createUser(db.prisma);
    const member = await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: user.id },
    });
    const rowId = table === "research_projects" ? project.id : member.id;
    const targetIds: Record<string, string | null> = {
      lead_id: project.leadId,
      advisor_id: project.advisorId,
      unit_id: project.unitId,
      project_id: project.id,
      user_id: user.id,
    };
    const constraint = `${table}_${column}_fkey`;
    await expect(
      db.prisma.$executeRaw(
        Prisma.sql`UPDATE ${sqlTable(table)} SET ${Prisma.raw(column)} = ${randomUUID()}::uuid WHERE id = ${rowId}::uuid`,
      ),
    ).rejects.toThrow(constraint);
    await expect(
      db.prisma.$executeRaw(
        Prisma.sql`DELETE FROM ${sqlTable(targetTable)} WHERE id = ${targetIds[column]}::uuid`,
      ),
    ).rejects.toThrow(constraint);
    // Bỏ chính tham chiếu đích rồi xóa được: chứng minh lỗi đến từ FK này.
    if (table === "research_members") {
      await db.prisma.researchMember.delete({ where: { id: member.id } });
    } else {
      await db.prisma.researchMember.delete({ where: { id: member.id } });
      await db.prisma.researchProject.delete({ where: { id: project.id } });
    }
    await expect(
      db.prisma.$executeRaw(
        Prisma.sql`DELETE FROM ${sqlTable(targetTable)} WHERE id = ${targetIds[column]}::uuid`,
      ),
    ).resolves.toBe(1);
  });

  it("research_decisions (T-155): kiểm UUIDv7, CHECK stage/reason và FK RESTRICT", async () => {
    const project = await completeProject("AWAITING_ADVISOR");
    const actor = await createUser(db.prisma);

    const approvedDecision = await db.prisma.researchDecision.create({
      data: {
        projectId: project.id,
        actorId: actor.id,
        stage: "ADVISOR",
        approved: true,
        reason: null,
      },
    });
    expect(approvedDecision.id).toMatch(UUID_V7);
    expect(approvedDecision.createdAt).toBeInstanceOf(Date);

    const rejectedDecision = await db.prisma.researchDecision.create({
      data: {
        projectId: project.id,
        actorId: actor.id,
        stage: "UNIT",
        approved: false,
        reason: "Cần bổ sung mục tiêu",
      },
    });
    expect(rejectedDecision.id).toMatch(UUID_V7);

    // CHECK stage IN ('ADVISOR', 'UNIT')
    await expect(db.prisma.$executeRaw`
      INSERT INTO ${sqlTable("research_decisions")} (id, project_id, actor_id, stage, approved, reason)
      VALUES (${randomUUID()}::uuid, ${project.id}::uuid, ${actor.id}::uuid, 'INVALID', true, NULL)
    `).rejects.toThrow("research_decisions_stage_check");

    // CHECK approved OR NULLIF(trim(reason), '') IS NOT NULL
    for (const badReason of [null, "", "   \t\n "]) {
      await expect(db.prisma.$executeRaw`
        INSERT INTO ${sqlTable("research_decisions")} (id, project_id, actor_id, stage, approved, reason)
        VALUES (${randomUUID()}::uuid, ${project.id}::uuid, ${actor.id}::uuid, 'ADVISOR', false, ${badReason})
      `).rejects.toThrow("research_decisions_reason_check");
    }

    // FK RESTRICT trên project_id và actor_id
    await expect(
      db.prisma
        .$executeRaw`DELETE FROM ${sqlTable("research_projects")} WHERE id = ${project.id}::uuid`,
    ).rejects.toThrow("research_decisions_project_id_fkey");
    await expect(
      db.prisma.$executeRaw`DELETE FROM ${sqlTable("users")} WHERE id = ${actor.id}::uuid`,
    ).rejects.toThrow("research_decisions_actor_id_fkey");
  });
});

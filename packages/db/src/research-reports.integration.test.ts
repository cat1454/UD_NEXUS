// T-157: kiểm ràng buộc báo cáo và kết luận nghiệm thu (QT15) trên PostgreSQL thật, không kiểm logic service.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Prisma } from "./generated/prisma/client";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createUser } from "./testing/factories";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NOTE_MAX_LENGTH = 500;

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("it_t157");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

function sqlTable(name: string) {
  return Prisma.raw(`"${db.schemaName}"."${name}"`);
}

function uniqueObjectKey() {
  return `research/${randomUUID()}/report.pdf`;
}

async function createProject() {
  const lead = await createUser(db.prisma);
  return db.prisma.researchProject.create({
    data: { leadId: lead.id, title: "Đề tài", summary: "Tóm tắt" },
  });
}

/** Người nộp tách khỏi chủ nhiệm để lỗi xóa người dùng chỉ đến từ khóa ngoại của báo cáo. */
async function createReport() {
  const project = await createProject();
  const submitter = await createUser(db.prisma);
  return db.prisma.researchReport.create({
    data: { projectId: project.id, objectKey: uniqueObjectKey(), submittedBy: submitter.id },
  });
}

async function createAcceptance(outcome = "PASS") {
  const report = await createReport();
  const actor = await createUser(db.prisma);
  return db.prisma.researchAcceptance.create({
    data: { reportId: report.id, actorId: actor.id, outcome, comment: "Đạt yêu cầu" },
  });
}

/** Chèn bằng SQL để lỗi trả về giữ nguyên tên ràng buộc của PostgreSQL. */
function insertReportRaw(projectId: string, objectKey: string, submittedBy: string) {
  return db.prisma.$executeRaw`
    INSERT INTO ${sqlTable("research_reports")} (id, project_id, object_key, submitted_by)
    VALUES (${randomUUID()}::uuid, ${projectId}::uuid, ${objectKey}, ${submittedBy}::uuid)`;
}

function insertAcceptanceRaw(
  reportId: string,
  actorId: string,
  outcome: string | null,
  comment: string | null,
) {
  return db.prisma.$executeRaw`
    INSERT INTO ${sqlTable("research_acceptances")} (id, report_id, actor_id, outcome, comment)
    VALUES (${randomUUID()}::uuid, ${reportId}::uuid, ${actorId}::uuid, ${outcome}, ${comment})`;
}

function deleteRaw(tableName: string, id: string) {
  return db.prisma.$executeRaw`DELETE FROM ${sqlTable(tableName)} WHERE id = ${id}::uuid`;
}

function countFulfilled(results: PromiseSettledResult<unknown>[]) {
  return results.filter((result) => result.status === "fulfilled").length;
}

function rejectionText(results: PromiseSettledResult<unknown>[]) {
  return results
    .filter((result) => result.status === "rejected")
    .map((result) => String(result.reason))
    .join("\n");
}

describe("research_reports (T-157)", () => {
  it("lưu báo cáo với UUIDv7, thời điểm nộp và đọc được từ đề tài", async () => {
    const report = await createReport();

    expect(report.id).toMatch(UUID_V7);
    expect(report.submittedAt).toBeInstanceOf(Date);
    expect(report.note).toBeNull();
    const project = await db.prisma.researchProject.findUniqueOrThrow({
      where: { id: report.projectId },
      include: { report: { include: { acceptance: true } } },
    });
    expect(project.report).toMatchObject({ id: report.id, acceptance: null });
  });

  it("chặn báo cáo thứ hai của cùng đề tài", async () => {
    const report = await createReport();

    await expect(
      insertReportRaw(report.projectId, uniqueObjectKey(), report.submittedBy),
    ).rejects.toThrow("ux_research_reports_project");
    expect(await db.prisma.researchReport.count({ where: { projectId: report.projectId } })).toBe(
      1,
    );
  });

  it("hai lần nộp song song chỉ lưu một báo cáo", async () => {
    const project = await createProject();

    const results = await Promise.allSettled([
      insertReportRaw(project.id, uniqueObjectKey(), project.leadId),
      insertReportRaw(project.id, uniqueObjectKey(), project.leadId),
    ]);

    expect(countFulfilled(results)).toBe(1);
    expect(rejectionText(results)).toContain("ux_research_reports_project");
    expect(await db.prisma.researchReport.count({ where: { projectId: project.id } })).toBe(1);
  });

  it("chặn hai đề tài dùng chung một tệp", async () => {
    const report = await createReport();
    const other = await createProject();

    await expect(insertReportRaw(other.id, report.objectKey, other.leadId)).rejects.toThrow(
      "ux_research_reports_object",
    );
  });

  it("nhận ghi chú 500 ký tự và chặn 501 ký tự", async () => {
    const report = await createReport();
    const setNote = (note: string) =>
      db.prisma.$executeRaw`
        UPDATE ${sqlTable("research_reports")} SET note = ${note} WHERE id = ${report.id}::uuid`;

    await expect(setNote("á".repeat(NOTE_MAX_LENGTH))).resolves.toBe(1);
    await expect(setNote("á".repeat(NOTE_MAX_LENGTH + 1))).rejects.toThrow(
      "value too long for type character varying(500)",
    );
  });

  it("chặn đề tài hoặc người nộp không tồn tại", async () => {
    const project = await createProject();

    await expect(insertReportRaw(randomUUID(), uniqueObjectKey(), project.leadId)).rejects.toThrow(
      "research_reports_project_id_fkey",
    );
    await expect(insertReportRaw(project.id, uniqueObjectKey(), randomUUID())).rejects.toThrow(
      "research_reports_submitted_by_fkey",
    );
  });

  it("không xóa được đề tài hoặc người nộp khi còn báo cáo", async () => {
    const report = await createReport();

    await expect(deleteRaw("research_projects", report.projectId)).rejects.toThrow(
      "research_reports_project_id_fkey",
    );
    await expect(deleteRaw("users", report.submittedBy)).rejects.toThrow(
      "research_reports_submitted_by_fkey",
    );

    await db.prisma.researchReport.delete({ where: { id: report.id } });
    await expect(deleteRaw("research_projects", report.projectId)).resolves.toBe(1);
    await expect(deleteRaw("users", report.submittedBy)).resolves.toBe(1);
  });
});

describe("research_acceptances (T-157)", () => {
  it.each(["PASS", "FAIL"])("lưu kết luận %s và đọc được từ báo cáo", async (outcome) => {
    const acceptance = await createAcceptance(outcome);

    expect(acceptance.id).toMatch(UUID_V7);
    expect(acceptance.decidedAt).toBeInstanceOf(Date);
    const report = await db.prisma.researchReport.findUniqueOrThrow({
      where: { id: acceptance.reportId },
      include: { acceptance: true },
    });
    expect(report.acceptance).toMatchObject({ id: acceptance.id, outcome });
  });

  it("chặn kết luận thứ hai dù kết quả khác", async () => {
    const acceptance = await createAcceptance("PASS");

    await expect(
      insertAcceptanceRaw(acceptance.reportId, acceptance.actorId, "FAIL", "Đổi ý"),
    ).rejects.toThrow("ux_research_acceptances_report");
    expect(
      await db.prisma.researchAcceptance.findUnique({ where: { reportId: acceptance.reportId } }),
    ).toMatchObject({ outcome: "PASS" });
  });

  it("hai kết luận song song chỉ lưu một", async () => {
    const report = await createReport();
    const actor = await createUser(db.prisma);

    const results = await Promise.allSettled([
      insertAcceptanceRaw(report.id, actor.id, "PASS", "Đạt"),
      insertAcceptanceRaw(report.id, actor.id, "FAIL", "Chưa đạt"),
    ]);

    expect(countFulfilled(results)).toBe(1);
    expect(rejectionText(results)).toContain("ux_research_acceptances_report");
    expect(await db.prisma.researchAcceptance.count({ where: { reportId: report.id } })).toBe(1);
  });

  it("chặn kết quả ngoài PASS/FAIL và nhận xét trống", async () => {
    const report = await createReport();
    const actor = await createUser(db.prisma);

    await expect(insertAcceptanceRaw(report.id, actor.id, "pass", "Đạt")).rejects.toThrow(
      "research_acceptances_outcome_check",
    );
    for (const blank of ["", "   \t\r\n "]) {
      await expect(insertAcceptanceRaw(report.id, actor.id, "PASS", blank)).rejects.toThrow(
        "research_acceptances_comment_check",
      );
    }
    await expect(insertAcceptanceRaw(report.id, actor.id, null, "Đạt")).rejects.toThrow(
      /null value in column .*outcome/,
    );
    await expect(insertAcceptanceRaw(report.id, actor.id, "PASS", null)).rejects.toThrow(
      /null value in column .*comment/,
    );
    expect(await db.prisma.researchAcceptance.count({ where: { reportId: report.id } })).toBe(0);
  });

  it("chặn báo cáo hoặc người kết luận không tồn tại", async () => {
    const report = await createReport();

    await expect(
      insertAcceptanceRaw(randomUUID(), report.submittedBy, "PASS", "Đạt"),
    ).rejects.toThrow("research_acceptances_report_id_fkey");
    await expect(insertAcceptanceRaw(report.id, randomUUID(), "PASS", "Đạt")).rejects.toThrow(
      "research_acceptances_actor_id_fkey",
    );
  });

  it("không xóa được báo cáo hoặc người kết luận khi còn kết luận", async () => {
    const acceptance = await createAcceptance();

    await expect(deleteRaw("research_reports", acceptance.reportId)).rejects.toThrow(
      "research_acceptances_report_id_fkey",
    );
    await expect(deleteRaw("users", acceptance.actorId)).rejects.toThrow(
      "research_acceptances_actor_id_fkey",
    );

    await db.prisma.researchAcceptance.delete({ where: { id: acceptance.id } });
    await expect(deleteRaw("research_reports", acceptance.reportId)).resolves.toBe(1);
    await expect(deleteRaw("users", acceptance.actorId)).resolves.toBe(1);
  });
});

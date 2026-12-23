// Dọn tệp báo cáo tổng kết mồ côi trên PostgreSQL thật (R06, T-158).
import { randomUUID } from "node:crypto";

import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { createResearchReportCleanup } from "./research-report";

let db: TestDatabase;
const remove = vi.fn<ObjectStorage["delete"]>(() => Promise.resolve());
const storage = (): ObjectStorage => ({
  put: () => Promise.resolve(),
  get: () => Promise.reject(new Error("Không dùng trong bộ kiểm thử này.")),
  delete: remove,
});

beforeAll(async () => {
  db = await createTestDatabase("it_t158");
});
beforeEach(() => remove.mockClear());
afterAll(() => db?.drop());

async function createProject() {
  const lead = await createTestFactories(db.prisma).user({});
  return db.prisma.researchProject.create({
    data: { leadId: lead.id, title: "Đề tài", summary: "Tóm tắt" },
  });
}

function cleanup(projectId: string, payload: Record<string, string>) {
  return createResearchReportCleanup(
    db.prisma,
    storage,
  )({
    id: randomUUID(),
    aggregateType: "RESEARCH_PROJECT",
    aggregateId: projectId,
    eventType: "RESEARCH_REPORT_CLEANUP",
    payload,
    correlationId: null,
  } as unknown as Parameters<ReturnType<typeof createResearchReportCleanup>>[0]);
}

it("xóa tệp không gắn với báo cáo nào", async () => {
  const project = await createProject();
  const objectKey = `research/${project.id}/${randomUUID()}.pdf`;
  await cleanup(project.id, { objectKey });
  expect(remove).toHaveBeenCalledExactlyOnceWith(objectKey);
});

it("giữ tệp của báo cáo đã nộp", async () => {
  const project = await createProject();
  const objectKey = `research/${project.id}/${randomUUID()}.pdf`;
  await db.prisma.researchReport.create({
    data: { projectId: project.id, objectKey, submittedBy: project.leadId },
  });
  await cleanup(project.id, { objectKey });
  expect(remove).not.toHaveBeenCalled();
});

it("từ chối khóa nằm ngoài vùng lưu trữ của đề tài", async () => {
  const project = await createProject();
  await expect(cleanup(project.id, { objectKey: "submissions/khac" })).rejects.toThrow();
  expect(remove).not.toHaveBeenCalled();
});

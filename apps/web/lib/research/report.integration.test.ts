// API-142 và API-143 trên PostgreSQL thật (R06, R07, QT15, T-158).
import { RESEARCH_REPORT_CLEANUP } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultResearchDeps } from "./deps";
import { recordAcceptanceRoute, submitReportRoute } from "./report";

let db: IsolatedTestDatabase;
let factory: TestFactories;
let putError: Error | undefined;
const objects = new Map<string, string>();
const storage: ObjectStorage = {
  put(key, _bytes, contentType) {
    if (putError) return Promise.reject(putError);
    objects.set(key, contentType);
    return Promise.resolve();
  },
  get: () => Promise.reject(new Error("Không dùng trong bộ kiểm thử này.")),
  delete: () => Promise.reject(new Error("Không dùng trong bộ kiểm thử này.")),
};
const deps = { ...defaultResearchDeps, prisma: () => db.prisma };
const reportRoute = submitReportRoute({ ...deps, storage: () => storage });
const acceptanceRoute = recordAcceptanceRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t158");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
  objects.clear();
  putError = undefined;
});
afterAll(() => db?.drop());

type Headers = Record<string, string>;

async function login(user: { id: string; systemRole: string }): Promise<Headers> {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t158",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

const PDF = new File(["%PDF-1.7\n%%EOF"], "Báo cáo.PDF", { type: "application/pdf" });

function submitReport(headers: Headers, id: string, fields: [string, string | File][] = []) {
  const form = new FormData();
  for (const [name, value] of fields.length ? fields : ([["file", PDF]] as const)) {
    form.append(name, value);
  }
  return reportRoute(
    new Request(`http://localhost/api/v1/research-projects/${id}/report`, {
      method: "POST",
      headers,
      body: form,
    }),
    { params: Promise.resolve({ id }) },
  );
}

const PASS = { outcome: "PASS", comment: "Đạt yêu cầu" };

function accept(headers: Headers, id: string, body: unknown = PASS) {
  return acceptanceRoute(
    new Request(`http://localhost/api/v1/research-projects/${id}/acceptance`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function expectError(response: Response, status: number, errorCode: string) {
  const body: unknown = await response.json();
  expect({ status: response.status, body }).toMatchObject({
    status,
    body: { errorCode },
  });
}

const staff = () => factory.user({ systemRole: "STAFF" });

async function officerOf(organizerUnitId: string, role = "LEAD", revokedAt: Date | null = null) {
  const user = await staff();
  await db.prisma.organizerMember.create({
    data: { organizerUnitId, userId: user.id, role, revokedAt },
  });
  return user;
}

async function fixture(options: { status?: string } = {}) {
  const { status = "ACTIVE" } = options;
  const university = await factory.university();
  const lead = await factory.user({ universityId: university.id, studentCode: "102220158" });
  const advisor = await staff();
  const unit = await factory.organizerUnit({ universityId: university.id, status: "APPROVED" });
  const officer = await officerOf(unit.id);
  const project = await db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Quan trắc chất lượng nước",
      summary: "Đo pH theo thời gian thực",
      question: "Sai số bao nhiêu?",
      objective: "Dưới 5%",
      method: "So sánh đối chứng",
      status,
    },
  });
  await db.prisma.researchDecision.create({
    data: { projectId: project.id, actorId: advisor.id, stage: "ADVISOR", approved: true },
  });
  if (["AWAITING_ACCEPTANCE", "CLOSED"].includes(status)) {
    await db.prisma.researchReport.create({
      data: {
        projectId: project.id,
        objectKey: `research/${project.id}/da-nop.pdf`,
        submittedBy: lead.id,
      },
    });
  }
  return {
    lead,
    advisor,
    unit,
    officer,
    project,
    leadHeaders: await login(lead),
    officerHeaders: await login(officer),
  };
}

const statusOf = async (id: string) =>
  (await db.prisma.researchProject.findUniqueOrThrow({ where: { id } })).status;
const reportsOf = (projectId: string) =>
  db.prisma.researchReport.findMany({ where: { projectId } });
const acceptances = () => db.prisma.researchAcceptance.findMany();
const noticesOf = async (projectId: string) =>
  (
    await db.prisma.outboxEvent.findMany({ where: { aggregateId: projectId, eventType: "NOTIFY" } })
  ).map((event) => {
    const { type, recipientIds } = event.payload as { type: string; recipientIds: string[] };
    return { type, recipientIds };
  });
const cleanups = () =>
  db.prisma.outboxEvent.findMany({ where: { eventType: RESEARCH_REPORT_CLEANUP } });

describe("API-142 · nộp báo cáo tổng kết (R06, QT15)", () => {
  it("ACTIVE → AWAITING_ACCEPTANCE, lưu tệp vào vùng riêng của đề tài và hủy lịch dọn", async () => {
    const { project, lead, leadHeaders, officer } = await fixture();
    const response = await submitReport(leadHeaders, project.id, [
      ["file", PDF],
      ["note", "  Bản cuối  "],
    ]);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      id: project.id,
      status: "AWAITING_ACCEPTANCE",
      report: { note: "Bản cuối" },
    });
    const [report] = await reportsOf(project.id);
    expect(report).toMatchObject({ submittedBy: lead.id, note: "Bản cuối" });
    expect(report!.objectKey).toMatch(new RegExp(`^research/${project.id}/[0-9a-f-]{36}\\.pdf$`));
    expect([...objects]).toEqual([[report!.objectKey, "application/pdf"]]);
    expect(await statusOf(project.id)).toBe("AWAITING_ACCEPTANCE");
    expect(await cleanups()).toMatchObject([{ status: "DONE" }]);
    expect(await noticesOf(project.id)).toEqual([
      { type: "RESEARCH_TO_ACCEPTANCE", recipientIds: [officer.id] },
    ]);
  });

  it.each(["DRAFT", "AWAITING_ADVISOR", "AWAITING_UNIT", "AWAITING_ACCEPTANCE", "CLOSED"])(
    "NCKH-TC-11: đề tài %s nhận 409, không lưu tệp",
    async (status) => {
      const { project, leadHeaders } = await fixture({ status });
      const before = await reportsOf(project.id);
      await expectError(await submitReport(leadHeaders, project.id), 409, "CONFLICT");
      expect(await reportsOf(project.id)).toEqual(before);
      expect(objects.size).toBe(0);
      expect(await cleanups()).toHaveLength(0);
    },
  );

  it("từ chối tệp giả đuôi, thiếu tệp, trường lạ và ghi chú quá dài", async () => {
    const { project, leadHeaders } = await fixture();
    const fake = new File(["MZ không phải PDF"], "bao-cao.pdf", { type: "application/pdf" });
    const cases: [[string, string | File][], string][] = [
      [[["file", fake]], "INVALID_FILE_TYPE"],
      [[["note", "Không có tệp"]], "VALIDATION_ERROR"],
      [
        [
          ["file", PDF],
          ["status", "CLOSED"],
        ],
        "VALIDATION_ERROR",
      ],
      [
        [
          ["file", PDF],
          ["file", PDF],
        ],
        "VALIDATION_ERROR",
      ],
      [
        [
          ["file", PDF],
          ["note", "a".repeat(501)],
        ],
        "VALIDATION_ERROR",
      ],
    ];
    for (const [fields, code] of cases) {
      await expectError(await submitReport(leadHeaders, project.id, fields), 400, code);
    }
    expect(await statusOf(project.id)).toBe("ACTIVE");
    expect(objects.size).toBe(0);
  });

  it("từ chối tệp quá 20 MiB", async () => {
    const { project, leadHeaders } = await fixture();
    const big = new File([PDF, new Uint8Array(20 * 1024 * 1024)], "lon.pdf", {
      type: "application/pdf",
    });
    await expectError(
      await submitReport(leadHeaders, project.id, [["file", big]]),
      400,
      "FILE_TOO_LARGE",
    );
  });

  it("cộng sự, GVHD, cán bộ và người lạ nhận 404 kể cả khi thân sai", async () => {
    const { project, advisor, officer } = await fixture();
    const member = await factory.user({});
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });
    for (const user of [member, advisor, officer, await factory.user({})]) {
      await expectError(
        await submitReport(await login(user), project.id, [["x", "y"]]),
        404,
        "NOT_FOUND",
      );
    }
  });

  it("chưa đăng nhập 401, thiếu CSRF 403", async () => {
    const { project, leadHeaders } = await fixture();
    await expectError(await submitReport({}, project.id), 401, "UNAUTHENTICATED");
    await expectError(
      await submitReport({ cookie: leadHeaders.cookie! }, project.id),
      403,
      "CSRF_INVALID",
    );
  });

  it("hai lượt nộp song song chỉ lưu một báo cáo", async () => {
    const { project, leadHeaders } = await fixture();
    const responses = await Promise.all([
      submitReport(leadHeaders, project.id),
      submitReport(leadHeaders, project.id),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const reports = await reportsOf(project.id);
    expect(reports).toHaveLength(1);
    expect([...objects.keys()]).toEqual([reports[0]!.objectKey]);
  });

  it("kho tệp lỗi: đề tài giữ ACTIVE, lịch dọn còn nguyên và nộp lại được", async () => {
    const { project, leadHeaders } = await fixture();
    putError = new Error("Kho tạm ngừng");
    expect((await submitReport(leadHeaders, project.id)).status).toBe(500);
    expect(await statusOf(project.id)).toBe("ACTIVE");
    expect(await reportsOf(project.id)).toHaveLength(0);
    expect(await cleanups()).toMatchObject([{ status: "PENDING", attempts: 0 }]);

    putError = undefined;
    expect((await submitReport(leadHeaders, project.id)).status).toBe(201);
  });
});

describe("API-143 · ghi kết quả nghiệm thu (R07, QT15)", () => {
  it.each(["PASS", "FAIL"])(
    "NCKH-TC-12: ghi %s thì đóng đề tài, lần 2 nhận 409",
    async (outcome) => {
      const { project, officer, officerHeaders, lead, advisor } = await fixture({
        status: "AWAITING_ACCEPTANCE",
      });
      const response = await accept(officerHeaders, project.id, {
        outcome,
        comment: "  Nhận xét  ",
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        id: project.id,
        status: "CLOSED",
        acceptance: { outcome, comment: "Nhận xét" },
      });
      await expectError(await accept(officerHeaders, project.id), 409, "CONFLICT");
      expect(await acceptances()).toMatchObject([
        { outcome, comment: "Nhận xét", actorId: officer.id },
      ]);
      expect(await noticesOf(project.id)).toEqual([
        { type: "RESEARCH_ACCEPTANCE_RECORDED", recipientIds: [lead.id, advisor.id].sort() },
      ]);
      expect(await statusOf(project.id)).toBe("CLOSED");
    },
  );

  it("thiếu hoặc sai outcome, comment nhận 400", async () => {
    const { project, officerHeaders } = await fixture({ status: "AWAITING_ACCEPTANCE" });
    for (const body of [
      {},
      { outcome: "PASS" },
      { outcome: "PASS", comment: "   " },
      { outcome: "OK", comment: "Đạt" },
    ]) {
      await expectError(await accept(officerHeaders, project.id, body), 400, "VALIDATION_ERROR");
    }
    expect(await acceptances()).toHaveLength(0);
  });

  it.each(["DRAFT", "AWAITING_UNIT", "ACTIVE"])("đề tài %s nhận 409", async (status) => {
    const { project, officerHeaders } = await fixture({ status });
    await expectError(await accept(officerHeaders, project.id), 409, "CONFLICT");
    expect(await statusOf(project.id)).toBe(status);
  });

  it("NCKH-TC-12: cán bộ đơn vị khác, đã thu hồi, GVHD, chủ nhiệm và cộng sự nhận 404", async () => {
    const { project, unit, advisor, lead } = await fixture({ status: "AWAITING_ACCEPTANCE" });
    const otherUnit = await factory.organizerUnit({ status: "APPROVED" });
    const member = await factory.user({});
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });
    // Chủ nhiệm, cộng sự và GVHD kiêm cán bộ đơn vị vẫn không tự nghiệm thu được.
    for (const user of [lead, member, advisor]) {
      await db.prisma.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: user.id, role: "COLLABORATOR" },
      });
    }
    const outsiders = [
      await officerOf(otherUnit.id),
      await officerOf(unit.id, "LEAD", new Date()),
      advisor,
      lead,
      member,
    ];
    for (const user of outsiders) {
      await expectError(await accept(await login(user), project.id, {}), 404, "NOT_FOUND");
    }
    expect(await statusOf(project.id)).toBe("AWAITING_ACCEPTANCE");
  });

  it("hai kết luận song song chỉ ghi một", async () => {
    const { project, unit, officerHeaders } = await fixture({ status: "AWAITING_ACCEPTANCE" });
    const otherHeaders = await login(await officerOf(unit.id));
    const responses = await Promise.all([
      accept(officerHeaders, project.id),
      accept(otherHeaders, project.id, { outcome: "FAIL", comment: "Chưa đạt" }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await acceptances()).toHaveLength(1);
  });
});

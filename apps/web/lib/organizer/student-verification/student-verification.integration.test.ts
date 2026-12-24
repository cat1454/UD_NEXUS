// Test tích hợp API-105, API-106 trên PostgreSQL 17 thật (B12, QT1, QT2, QT12, T-079).
// Dùng schema tạm cô lập không phụ thuộc seed; nối trực tiếp bộ ghi chuỗi băm `audit_logs` của T-028,
// kiểm tra phạm vi cuộc thi/đơn vị (chống IDOR), JUDGE/MENTOR nhận 403, chặn tự duyệt (ADR-24),
// trạng thái cuộc thi/tài khoản/trường, điều kiện đồng thời (API-106 vs API-08, VERIFY vs REJECT, VERIFY vs VERIFY)
// và rollback giao dịch nguyên tử.
import {
  CONSENT_POLICY_VERSION,
  CORRELATION_ID_HEADER,
  NOTIFY_EVENT_TYPE,
  notifyPayloadSchema,
  type ErrorBody,
} from "@ud-nexus/core";
import { verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { updateStudentIdentityEndpoint } from "@/lib/me/endpoints";
import { createUpdateStudentIdentityHandler } from "@/lib/me/handlers";
import { notifyStudentVerification } from "@/lib/notifications/student-verification";

import { recordStudentVerificationAudit, type OrganizerStudentVerificationDeps } from "./deps";
import {
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
} from "./endpoints";
import {
  createListOrganizerUnverifiedStudentsHandler,
  createVerifyOrganizerStudentHandler,
} from "./handlers";

const NOW = new Date("2026-12-16T09:00:00.000Z");
const ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t079");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
});

afterAll(async () => {
  await db?.drop();
});

function buildRoutes(overrides: Partial<OrganizerStudentVerificationDeps> = {}) {
  const deps: OrganizerStudentVerificationDeps = {
    prisma: () => db.prisma,
    now: () => NOW,
    recordAudit: recordStudentVerificationAudit,
    notifyStudent: notifyStudentVerification,
    ...overrides,
  };
  return {
    listUnverified: apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(deps),
    ),
    verifyStudent: apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    ),
    updateStudentIdentity: apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler({
        prisma: () => db.prisma,
        now: () => NOW,
      }),
    ),
  };
}

async function loginAs(user: { id: string; systemRole: string }, now: Date = NOW) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t079",
    now,
  });
  const csrf = deriveCsrfToken(session.token);
  return {
    cookieHeader: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
    },
    writeHeaders: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: csrf,
      "content-type": "application/json",
    },
  };
}

async function notificationsFor(userId: string) {
  const events = await db.prisma.outboxEvent.findMany({
    where: { aggregateType: "USER", aggregateId: userId, eventType: NOTIFY_EVENT_TYPE },
    orderBy: { id: "asc" },
  });
  return events.map((event) => notifyPayloadSchema.parse(event.payload));
}

let fixtureSeq = 0;

async function seedUnitAndCompetition(options?: {
  unitStatus?: "APPROVED" | "PENDING";
  competitionStatus?: "DRAFT" | "PUBLISHED" | "JUDGING" | "ARCHIVED";
}) {
  fixtureSeq += 1;
  const hostUni = await factories.university();
  const lead = await factories.user({
    systemRole: "STAFF",
    universityId: hostUni.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const collaborator = await factories.user({
    systemRole: "STAFF",
    universityId: hostUni.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const revokedMember = await factories.user({
    systemRole: "STAFF",
    universityId: hostUni.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });

  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: hostUni.id,
      name: `Đơn vị BTC T079 ${fixtureSeq}`,
      unitType: "CLUB",
      contactUserId: lead.id,
      status: options?.unitStatus ?? "APPROVED",
      contactName: "Trưởng BTC",
      contactEmail: `btc.t079.${fixtureSeq}@udn.test`,
    },
  });

  await db.prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: collaborator.id, role: "COLLABORATOR" },
      {
        organizerUnitId: unit.id,
        userId: revokedMember.id,
        role: "COLLABORATOR",
        revokedAt: NOW,
      },
    ],
  });

  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `t079-comp-${fixtureSeq}`,
      title: `Cuộc thi T079 ${fixtureSeq}`,
      template: "HACKATHON_48H",
      status: options?.competitionStatus ?? "PUBLISHED",
      registrationDeadline: new Date("2026-12-28T23:59:59.000Z"),
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
      createdById: lead.id,
      organizers: {
        create: [
          { userId: collaborator.id, role: "COLLABORATOR" },
          { userId: revokedMember.id, role: "COLLABORATOR", revokedAt: NOW },
        ],
      },
    },
  });

  return { hostUni, lead, collaborator, revokedMember, unit, competition };
}

describe("Tích hợp PostgreSQL — API-105 & API-106 BTC xác minh sinh viên email cá nhân", () => {
  it("API-105 chỉ liệt kê sinh viên UNVERIFIED đang hoạt động thuộc các đội của đúng cuộc thi và hỗ trợ phân trang", async () => {
    const routes = buildRoutes();
    const scopeA = await seedUnitAndCompetition();
    const scopeB = await seedUnitAndCompetition();
    const secondUni = await factories.university();

    const teamA = await db.prisma.team.create({
      data: {
        competitionId: scopeA.competition.id,
        name: "Đà Nẵng Xanh",
        status: "ELIGIBLE",
        source: "DIRECT",
      },
    });
    const withdrawnTeamA = await db.prisma.team.create({
      data: {
        competitionId: scopeA.competition.id,
        name: "Đội Đã Rút",
        status: "WITHDRAWN",
        source: "DIRECT",
      },
    });
    const teamB = await db.prisma.team.create({
      data: {
        competitionId: scopeB.competition.id,
        name: "Đội Cuộc Thi B",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });

    const verifiedLeader = await factories.user({
      systemRole: "STUDENT",
      universityId: scopeA.hostUni.id,
      schoolEmail: "leader.a@sv.udn.test",
      studentCode: "102240001",
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const unverified1 = await factories.user({
      email: "sv.canhan.1@gmail.test",
      fullName: "Nguyễn Văn Minh",
      systemRole: "STUDENT",
      universityId: scopeA.hostUni.id,
      studentCode: "102240101",
      verificationStatus: "UNVERIFIED",
    });
    const unverified2 = await factories.user({
      email: "sv.canhan.2@gmail.test",
      fullName: "Trần Thị Lan",
      systemRole: "STUDENT",
      universityId: secondUni.id,
      studentCode: "24IT202",
      verificationStatus: "UNVERIFIED",
    });
    const manuallyVerified = await factories.user({
      systemRole: "STUDENT",
      universityId: secondUni.id,
      studentCode: "24IT203",
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: scopeA.lead.id,
      verifiedAt: NOW,
    });
    const leftStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: secondUni.id,
      studentCode: "24IT204",
      verificationStatus: "UNVERIFIED",
    });
    const anonymizedStudent = await factories.user({
      systemRole: "STUDENT",
      verificationStatus: "UNVERIFIED",
      anonymizedAt: NOW,
    });
    const withdrawnStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: scopeA.hostUni.id,
      studentCode: "102240105",
      verificationStatus: "UNVERIFIED",
    });
    const compBStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: scopeB.hostUni.id,
      studentCode: "102240999",
      verificationStatus: "UNVERIFIED",
    });

    await db.prisma.teamMember.createMany({
      data: [
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: verifiedLeader.id,
          universityId: scopeA.hostUni.id,
          role: "LEADER",
          joinedAt: new Date("2026-12-15T08:00:00.000Z"),
        },
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: unverified1.id,
          universityId: scopeA.hostUni.id,
          role: "MEMBER",
          joinedAt: new Date("2026-12-15T09:00:00.000Z"),
        },
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: unverified2.id,
          universityId: secondUni.id,
          role: "MEMBER",
          joinedAt: new Date("2026-12-15T10:00:00.000Z"),
        },
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: manuallyVerified.id,
          universityId: secondUni.id,
          role: "MEMBER",
          joinedAt: new Date("2026-12-15T10:30:00.000Z"),
        },
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: leftStudent.id,
          universityId: secondUni.id,
          role: "MEMBER",
          joinedAt: new Date("2026-12-15T08:30:00.000Z"),
          leftAt: NOW,
        },
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: anonymizedStudent.id,
          universityId: scopeA.hostUni.id,
          role: "MEMBER",
          joinedAt: new Date("2026-12-15T11:00:00.000Z"),
        },
        {
          teamId: withdrawnTeamA.id,
          competitionId: scopeA.competition.id,
          userId: withdrawnStudent.id,
          universityId: scopeA.hostUni.id,
          role: "LEADER",
          joinedAt: new Date("2026-12-15T08:00:00.000Z"),
        },
        {
          teamId: teamB.id,
          competitionId: scopeB.competition.id,
          userId: compBStudent.id,
          universityId: scopeB.hostUni.id,
          role: "LEADER",
          joinedAt: new Date("2026-12-15T08:00:00.000Z"),
        },
      ],
    });

    const leadAuth = await loginAs(scopeA.lead);
    const page1Res = await routes.listUnverified(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/unverified-students?page=1&size=1`,
        { headers: leadAuth.cookieHeader },
      ),
      { params: Promise.resolve({ competitionId: scopeA.competition.id }) },
    );
    expect(page1Res.status).toBe(200);
    const page1Json = (await page1Res.json()) as {
      data: Array<{
        userId: string;
        studentCode: string | null;
        university: { id: string; code: string } | null;
        team: { id: string; status: string };
      }>;
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(page1Json.meta).toEqual({ page: 1, size: 1, total: 2, totalPages: 2 });
    expect(page1Json.data[0]).toMatchObject({
      userId: unverified1.id,
      studentCode: "102240101",
      university: { id: scopeA.hostUni.id, code: scopeA.hostUni.code },
      team: { id: teamA.id, status: "ELIGIBLE" },
    });

    const collabAuth = await loginAs(scopeA.collaborator);
    const page2Res = await routes.listUnverified(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/unverified-students?page=2&size=1`,
        { headers: collabAuth.cookieHeader },
      ),
      { params: Promise.resolve({ competitionId: scopeA.competition.id }) },
    );
    expect(page2Res.status).toBe(200);
    const page2Json = (await page2Res.json()) as {
      data: Array<{ userId: string; studentCode: string | null }>;
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(page2Json.meta).toEqual({ page: 2, size: 1, total: 2, totalPages: 2 });
    expect(page2Json.data.map((d) => d.userId)).toEqual([unverified2.id]);
  });

  it("chống IDOR chéo đơn vị/cuộc thi (404), trả 403 FORBIDDEN cho JUDGE/MENTOR của cuộc thi và chặn BTC sinh viên tự duyệt (403)", async () => {
    const routes = buildRoutes();
    const scopeA = await seedUnitAndCompetition();
    const scopeB = await seedUnitAndCompetition();
    const scopePending = await seedUnitAndCompetition({ unitStatus: "PENDING" });
    const admin = await factories.user({
      systemRole: "ADMIN",
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedAt: NOW,
    });
    const judgeA = await factories.user({
      email: "judge.a@udn.test",
      systemRole: "STAFF",
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const mentorA = await factories.user({
      email: "mentor.a@udn.test",
      systemRole: "STAFF",
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const judgeB = await factories.user({
      email: "judge.b@udn.test",
      systemRole: "STAFF",
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });

    await db.prisma.invitation.createMany({
      data: [
        {
          kind: "JUDGE",
          competitionId: scopeA.competition.id,
          email: "judge.a@udn.test",
          tokenHash: "a".repeat(64),
          status: "ACCEPTED",
          expiresAt: new Date("2026-12-30T00:00:00.000Z"),
          invitedById: scopeA.lead.id,
          acceptedById: judgeA.id,
          acceptedAt: NOW,
        },
        {
          kind: "MENTOR",
          competitionId: scopeA.competition.id,
          email: "mentor.a@udn.test",
          tokenHash: "b".repeat(64),
          status: "ACCEPTED",
          expiresAt: new Date("2026-12-30T00:00:00.000Z"),
          invitedById: scopeA.lead.id,
          acceptedById: mentorA.id,
          acceptedAt: NOW,
        },
        {
          kind: "JUDGE",
          competitionId: scopeB.competition.id,
          email: "judge.b@udn.test",
          tokenHash: "c".repeat(64),
          status: "ACCEPTED",
          expiresAt: new Date("2026-12-30T00:00:00.000Z"),
          invitedById: scopeB.lead.id,
          acceptedById: judgeB.id,
          acceptedAt: NOW,
        },
      ],
    });

    const teamA = await db.prisma.team.create({
      data: {
        competitionId: scopeA.competition.id,
        name: "Đội A1",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });
    const teamB = await db.prisma.team.create({
      data: {
        competitionId: scopeB.competition.id,
        name: "Đội B1",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });

    const studentA = await factories.user({
      systemRole: "STUDENT",
      universityId: scopeA.hostUni.id,
      studentCode: "102240301",
      verificationStatus: "UNVERIFIED",
    });
    // Chủ nhiệm CLB là sinh viên dùng Gmail cá nhân (ADR-24): vừa là LEAD của đơn vị A, vừa trong đội thi.
    const studentClubLead = await factories.user({
      email: "chunhiem.clb@gmail.test",
      systemRole: "STUDENT",
      universityId: scopeA.hostUni.id,
      studentCode: "102240309",
      verificationStatus: "UNVERIFIED",
    });
    await db.prisma.organizerMember.create({
      data: {
        organizerUnitId: scopeA.unit.id,
        userId: studentClubLead.id,
        role: "LEAD",
      },
    });

    const studentB = await factories.user({
      systemRole: "STUDENT",
      universityId: scopeB.hostUni.id,
      studentCode: "102240302",
      verificationStatus: "UNVERIFIED",
    });

    await db.prisma.teamMember.createMany({
      data: [
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: studentA.id,
          universityId: scopeA.hostUni.id,
          role: "LEADER",
        },
        {
          teamId: teamA.id,
          competitionId: scopeA.competition.id,
          userId: studentClubLead.id,
          universityId: scopeA.hostUni.id,
          role: "MEMBER",
        },
        {
          teamId: teamB.id,
          competitionId: scopeB.competition.id,
          userId: studentB.id,
          universityId: scopeB.hostUni.id,
          role: "LEADER",
        },
      ],
    });

    // BTC đơn vị B, thành viên BTC đã thu hồi, JUDGE cuộc thi B, sinh viên thường và ADMIN -> 404 NOT_FOUND.
    for (const caller of [scopeB.lead, scopeA.revokedMember, judgeB, studentA, admin]) {
      const auth = await loginAs(caller);
      const listRes = await routes.listUnverified(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/unverified-students`,
          { headers: auth.cookieHeader },
        ),
        { params: Promise.resolve({ competitionId: scopeA.competition.id }) },
      );
      expect(listRes.status).toBe(404);

      const patchRes = await routes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/students/${studentA.id}/verification`,
          {
            method: "PATCH",
            headers: auth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        { params: Promise.resolve({ competitionId: scopeA.competition.id, userId: studentA.id }) },
      );
      expect(patchRes.status).toBe(404);
    }

    // JUDGE và MENTOR của đúng cuộc thi A -> 403 FORBIDDEN trên cả API-105 và API-106.
    for (const scopedNonBtc of [judgeA, mentorA]) {
      const auth = await loginAs(scopedNonBtc);
      const listRes = await routes.listUnverified(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/unverified-students`,
          { headers: auth.cookieHeader },
        ),
        { params: Promise.resolve({ competitionId: scopeA.competition.id }) },
      );
      expect(listRes.status).toBe(403);
      expect(((await listRes.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");

      const patchRes = await routes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/students/${studentA.id}/verification`,
          {
            method: "PATCH",
            headers: auth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        { params: Promise.resolve({ competitionId: scopeA.competition.id, userId: studentA.id }) },
      );
      expect(patchRes.status).toBe(403);
      expect(((await patchRes.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");
    }

    // Sinh viên làm Chủ nhiệm CLB cố tự duyệt xác minh cho chính mình -> 403 FORBIDDEN.
    const selfAuth = await loginAs(studentClubLead);
    const selfVerifyRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/students/${studentClubLead.id}/verification`,
        {
          method: "PATCH",
          headers: selfAuth.writeHeaders,
          body: JSON.stringify({ decision: "VERIFY" }),
        },
      ),
      {
        params: Promise.resolve({
          competitionId: scopeA.competition.id,
          userId: studentClubLead.id,
        }),
      },
    );
    expect(selfVerifyRes.status).toBe(403);
    expect(((await selfVerifyRes.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");

    // BTC đơn vị A cố truyền studentB (thuộc cuộc thi B) dưới đường dẫn cuộc thi A -> 404 NOT_FOUND.
    const leadAAuth = await loginAs(scopeA.lead);
    const crossCompRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scopeA.competition.id}/students/${studentB.id}/verification`,
        {
          method: "PATCH",
          headers: leadAAuth.writeHeaders,
          body: JSON.stringify({ decision: "VERIFY" }),
        },
      ),
      { params: Promise.resolve({ competitionId: scopeA.competition.id, userId: studentB.id }) },
    );
    expect(crossCompRes.status).toBe(404);

    // Đơn vị PENDING: BTC của chính đơn vị nhận 403 UNIT_NOT_APPROVED, người ngoài nhận 404 NOT_FOUND.
    const pendingLeadAuth = await loginAs(scopePending.lead);
    const pendingOwnRes = await routes.listUnverified(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scopePending.competition.id}/unverified-students`,
        { headers: pendingLeadAuth.cookieHeader },
      ),
      { params: Promise.resolve({ competitionId: scopePending.competition.id }) },
    );
    expect(pendingOwnRes.status).toBe(403);
    expect(((await pendingOwnRes.json()) as ErrorBody).errorCode).toBe("UNIT_NOT_APPROVED");

    const dbStudentA = await db.prisma.user.findUniqueOrThrow({ where: { id: studentA.id } });
    const dbSelfLead = await db.prisma.user.findUniqueOrThrow({
      where: { id: studentClubLead.id },
    });
    expect(dbStudentA.verificationStatus).toBe("UNVERIFIED");
    expect(dbSelfLead.verificationStatus).toBe("UNVERIFIED");
    expect(await db.prisma.auditLog.count()).toBe(0);
  });

  it("ghi chuỗi băm audit_logs thật (T-028) khi REJECT và VERIFY, giữ nguyên updated_at khi REJECT và xử lý an toàn correlationId phi UUID", async () => {
    const routes = buildRoutes();
    const scope = await seedUnitAndCompetition();
    const team = await db.prisma.team.create({
      data: {
        competitionId: scope.competition.id,
        name: "Đội Đối Chiếu",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });
    const student = await factories.user({
      email: "minh.canhan@gmail.test",
      fullName: "Nguyễn Văn Minh",
      systemRole: "STUDENT",
      universityId: scope.hostUni.id,
      studentCode: "102240555",
      verificationStatus: "UNVERIFIED",
    });
    await db.prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: scope.competition.id,
        userId: student.id,
        universityId: scope.hostUni.id,
        role: "LEADER",
      },
    });

    const collabAuth = await loginAs(scope.collaborator);

    // 1. REJECT thiếu reason hoặc chứa ký tự NUL -> 400 VALIDATION_ERROR.
    const nulRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${student.id}/verification`,
        {
          method: "PATCH",
          headers: collabAuth.writeHeaders,
          body: JSON.stringify({ decision: "REJECT", reason: "Sai MSSV\u0000" }),
        },
      ),
      { params: Promise.resolve({ competitionId: scope.competition.id, userId: student.id }) },
    );
    expect(nulRes.status).toBe(400);
    expect(await notificationsFor(student.id)).toEqual([]);

    // 2. REJECT hợp lệ với X-Correlation-Id không phải UUID -> 200, không đụng updated_at của users, ghi audit_logs với correlationId = null.
    const beforeRejectUser = await db.prisma.user.findUniqueOrThrow({ where: { id: student.id } });
    const rejectRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${student.id}/verification`,
        {
          method: "PATCH",
          headers: {
            ...collabAuth.writeHeaders,
            [CORRELATION_ID_HEADER]: "req-non-uuid-token-01",
          },
          body: JSON.stringify({
            decision: "REJECT",
            reason: "MSSV chưa khớp danh sách lớp sinh hoạt",
          }),
        },
      ),
      { params: Promise.resolve({ competitionId: scope.competition.id, userId: student.id }) },
    );
    expect(rejectRes.status).toBe(200);

    const afterReject = await db.prisma.user.findUniqueOrThrow({ where: { id: student.id } });
    expect(afterReject.verificationStatus).toBe("UNVERIFIED");
    expect(afterReject.updatedAt.toISOString()).toBe(beforeRejectUser.updatedAt.toISOString());

    // 3. VERIFY với X-Correlation-Id dạng UUID -> 200 MANUALLY_VERIFIED, ghi audit_logs nối chuỗi băm.
    const uuidCorrelation = "0193f111-2222-7000-8000-000000000abc";
    const verifyRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${student.id}/verification`,
        {
          method: "PATCH",
          headers: {
            ...collabAuth.writeHeaders,
            [CORRELATION_ID_HEADER]: uuidCorrelation,
          },
          body: JSON.stringify({
            decision: "VERIFY",
            reason: "Đã kiểm tra thẻ sinh viên bản gốc",
          }),
        },
      ),
      { params: Promise.resolve({ competitionId: scope.competition.id, userId: student.id }) },
    );
    expect(verifyRes.status).toBe(200);

    const auditRows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(auditRows).toHaveLength(2);
    expect(auditRows[0]).toMatchObject({
      actorId: scope.collaborator.id,
      actorRole: "COLLABORATOR",
      action: "STUDENT_VERIFICATION_REJECTED",
      targetType: "USER",
      targetId: student.id,
      reason: "MSSV chưa khớp danh sách lớp sinh hoạt",
      correlationId: null,
      beforeData: {
        competitionId: scope.competition.id,
        universityId: scope.hostUni.id,
        verificationStatus: "UNVERIFIED",
        verifiedById: null,
      },
      afterData: {
        competitionId: scope.competition.id,
        universityId: scope.hostUni.id,
        verificationStatus: "UNVERIFIED",
        verifiedById: null,
      },
    });
    expect(auditRows[1]).toMatchObject({
      actorId: scope.collaborator.id,
      actorRole: "COLLABORATOR",
      action: "STUDENT_VERIFIED",
      targetType: "USER",
      targetId: student.id,
      reason: "Đã kiểm tra thẻ sinh viên bản gốc",
      correlationId: uuidCorrelation,
      afterData: {
        competitionId: scope.competition.id,
        universityId: scope.hostUni.id,
        verificationStatus: "MANUALLY_VERIFIED",
        verifiedById: scope.collaborator.id,
      },
    });

    const integrity = await verifyAuditLogIntegrity(db.prisma);
    expect(integrity).toEqual({ valid: true, checkedCount: 2, firstBrokenId: null });

    // Mỗi quyết định báo đúng một lần; ghi chú khi xác minh là nội bộ nên không gửi (T-527).
    const notifications = await notificationsFor(student.id);
    expect(notifications.map(({ type }) => type)).toEqual([
      "STUDENT_VERIFICATION_REJECTED",
      "STUDENT_VERIFIED",
    ]);
    expect(notifications.every(({ recipientIds }) => recipientIds.join() === student.id)).toBe(
      true,
    );
    expect(notifications[0]?.body).toContain(`cuộc thi “${scope.competition.title}”`);
    expect(notifications[0]?.body).toContain("Lý do: MSSV chưa khớp danh sách lớp sinh hoạt");
    expect(notifications[1]?.body).toContain(`cuộc thi “${scope.competition.title}”`);
    expect(JSON.stringify(notifications)).not.toMatch(/thẻ sinh viên bản gốc|102240555|@gmail/);
  });

  it("chặn gọi API-106 khi cuộc thi đang DRAFT/ARCHIVED, sinh viên đang SUSPENDED hoặc trường khai báo đã tắt (409 CONFLICT)", async () => {
    const routes = buildRoutes();
    const draftScope = await seedUnitAndCompetition({ competitionStatus: "DRAFT" });
    const archivedScope = await seedUnitAndCompetition({ competitionStatus: "ARCHIVED" });
    const activeScope = await seedUnitAndCompetition({ competitionStatus: "PUBLISHED" });
    const inactiveUni = await db.prisma.university.create({
      data: { code: "INACT", name: "Trường Đã Ngừng Hoạt Động", isActive: false },
    });

    for (const blockedScope of [draftScope, archivedScope]) {
      const team = await db.prisma.team.create({
        data: {
          competitionId: blockedScope.competition.id,
          name: "Đội Trạng Thái Chặn",
          status: "RECRUITING",
          source: "DIRECT",
        },
      });
      const st = await factories.user({
        systemRole: "STUDENT",
        universityId: blockedScope.hostUni.id,
        studentCode: "102240601",
        verificationStatus: "UNVERIFIED",
      });
      await db.prisma.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: blockedScope.competition.id,
          userId: st.id,
          universityId: blockedScope.hostUni.id,
          role: "LEADER",
        },
      });
      const auth = await loginAs(blockedScope.lead);
      const res = await routes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${blockedScope.competition.id}/students/${st.id}/verification`,
          {
            method: "PATCH",
            headers: auth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        { params: Promise.resolve({ competitionId: blockedScope.competition.id, userId: st.id }) },
      );
      expect(res.status).toBe(409);
    }

    const activeTeam = await db.prisma.team.create({
      data: {
        competitionId: activeScope.competition.id,
        name: "Đội Kiểm Tra Tài Khoản",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });
    const suspendedStudent = await factories.user({
      systemRole: "STUDENT",
      accountStatus: "SUSPENDED",
      universityId: activeScope.hostUni.id,
      studentCode: "102240602",
      verificationStatus: "UNVERIFIED",
    });
    const inactiveUniStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: inactiveUni.id,
      studentCode: "102240603",
      verificationStatus: "UNVERIFIED",
    });
    await db.prisma.teamMember.createMany({
      data: [
        {
          teamId: activeTeam.id,
          competitionId: activeScope.competition.id,
          userId: suspendedStudent.id,
          universityId: activeScope.hostUni.id,
          role: "LEADER",
        },
        {
          teamId: activeTeam.id,
          competitionId: activeScope.competition.id,
          userId: inactiveUniStudent.id,
          universityId: inactiveUni.id,
          role: "MEMBER",
        },
      ],
    });

    const activeLeadAuth = await loginAs(activeScope.lead);
    for (const blockedStudent of [suspendedStudent, inactiveUniStudent]) {
      const res = await routes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${activeScope.competition.id}/students/${blockedStudent.id}/verification`,
          {
            method: "PATCH",
            headers: activeLeadAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: activeScope.competition.id,
            userId: blockedStudent.id,
          }),
        },
      );
      expect(res.status).toBe(409);
    }
    expect(await db.prisma.auditLog.count()).toBe(0);
  });

  it("tuần tự hóa đồng thời: (1) API-106 vs API-08 chống Bait-and-Switch & Silent Downgrade, (2) VERIFY vs REJECT, (3) VERIFY vs VERIFY và rollback khi audit lỗi", async () => {
    const scope = await seedUnitAndCompetition();
    const otherUni = await factories.university();
    const team = await db.prisma.team.create({
      data: {
        competitionId: scope.competition.id,
        name: "Đội Đồng Thời",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });
    const studentVsApi08 = await factories.user({
      systemRole: "STUDENT",
      universityId: scope.hostUni.id,
      studentCode: "102240701",
      verificationStatus: "UNVERIFIED",
    });
    await db.prisma.consentRecord.create({
      data: {
        userId: studentVsApi08.id,
        purpose: "STUDENT_CODE",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: NOW,
      },
    });
    const studentVerifyVsReject = await factories.user({
      systemRole: "STUDENT",
      universityId: scope.hostUni.id,
      studentCode: "102240702",
      verificationStatus: "UNVERIFIED",
    });
    const studentVerifyVsVerify = await factories.user({
      systemRole: "STUDENT",
      universityId: scope.hostUni.id,
      studentCode: "102240777",
      verificationStatus: "UNVERIFIED",
    });
    const studentRollback = await factories.user({
      systemRole: "STUDENT",
      universityId: scope.hostUni.id,
      studentCode: "102240888",
      verificationStatus: "UNVERIFIED",
    });

    await db.prisma.teamMember.createMany({
      data: [
        {
          teamId: team.id,
          competitionId: scope.competition.id,
          userId: studentVsApi08.id,
          universityId: scope.hostUni.id,
          role: "LEADER",
        },
        {
          teamId: team.id,
          competitionId: scope.competition.id,
          userId: studentVerifyVsReject.id,
          universityId: scope.hostUni.id,
          role: "MEMBER",
        },
        {
          teamId: team.id,
          competitionId: scope.competition.id,
          userId: studentVerifyVsVerify.id,
          universityId: scope.hostUni.id,
          role: "MEMBER",
        },
        {
          teamId: team.id,
          competitionId: scope.competition.id,
          userId: studentRollback.id,
          universityId: scope.hostUni.id,
          role: "MEMBER",
        },
      ],
    });

    const leadAuth = await loginAs(scope.lead);
    const collabAuth = await loginAs(scope.collaborator);
    const studentAuth = await loginAs(studentVsApi08);
    const raceRoutes = buildRoutes();

    // 1. Race song song giữa API-106 (BTC VERIFY) và API-08 (Sinh viên đổi sang otherUni / FAKE999):
    // Nhờ lockUserIdentityForUpdate, kết quả luôn nhất quán 100%: không bao giờ bị hạ ngược về UNVERIFIED
    // sau khi API-106 trả 200 (Silent Downgrade) và audit_logs luôn khớp chính xác trường đang lưu trong CSDL (không Bait-and-Switch).
    const [api106Res, api08Res] = await Promise.all([
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentVsApi08.id}/verification`,
          {
            method: "PATCH",
            headers: leadAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentVsApi08.id,
          }),
        },
      ),
      raceRoutes.updateStudentIdentity(
        new Request(`${ORIGIN}/api/v1/me/student-identity`, {
          method: "PUT",
          headers: studentAuth.writeHeaders,
          body: JSON.stringify({
            universityId: otherUni.id,
            studentCode: "FAKE999",
          }),
        }),
        { params: Promise.resolve({}) },
      ),
    ]);

    expect(api106Res.status).toBe(200);
    const api106Body = (await api106Res.json()) as {
      universityId: string | null;
      studentCode: string | null;
      verificationStatus: string;
    };
    const dbAfterApi08Race = await db.prisma.user.findUniqueOrThrow({
      where: { id: studentVsApi08.id },
    });
    // Không bao giờ bị Silent Downgrade về UNVERIFIED sau khi API-106 đã trả 200.
    expect(dbAfterApi08Race.verificationStatus).toBe("MANUALLY_VERIFIED");
    // Không bao giờ bị Bait-and-Switch: trường/MSSV trong CSDL khớp tuyệt đối với phản hồi API-106 và bản ghi audit_logs.
    expect(dbAfterApi08Race.universityId).toBe(api106Body.universityId);
    expect(dbAfterApi08Race.studentCode).toBe(api106Body.studentCode);
    if (api08Res.status === 409) {
      expect(dbAfterApi08Race.universityId).toBe(scope.hostUni.id);
      expect(dbAfterApi08Race.studentCode).toBe("102240701");
    } else {
      expect(api08Res.status).toBe(200);
      expect(dbAfterApi08Race.universityId).toBe(otherUni.id);
      expect(dbAfterApi08Race.studentCode).toBe("FAKE999");
    }
    const api08RaceAudit = await db.prisma.auditLog.findFirstOrThrow({
      where: { targetId: studentVsApi08.id },
    });
    expect(api08RaceAudit.afterData).toMatchObject({
      universityId: dbAfterApi08Race.universityId,
      verificationStatus: "MANUALLY_VERIFIED",
    });

    // 2. Race song song giữa VERIFY và REJECT trên cùng một sinh viên:
    const [verifyParallelRes, rejectParallelRes] = await Promise.all([
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentVerifyVsReject.id}/verification`,
          {
            method: "PATCH",
            headers: leadAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentVerifyVsReject.id,
          }),
        },
      ),
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentVerifyVsReject.id}/verification`,
          {
            method: "PATCH",
            headers: collabAuth.writeHeaders,
            body: JSON.stringify({ decision: "REJECT", reason: "Cần kiểm tra lại thẻ SV" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentVerifyVsReject.id,
          }),
        },
      ),
    ]);

    expect(verifyParallelRes.status).toBe(200);
    expect([200, 409]).toContain(rejectParallelRes.status);
    const dbAfterVerifyReject = await db.prisma.user.findUniqueOrThrow({
      where: { id: studentVerifyVsReject.id },
    });
    expect(dbAfterVerifyReject.verificationStatus).toBe("MANUALLY_VERIFIED");
    const verifyRejectAudits = await db.prisma.auditLog.findMany({
      where: { targetId: studentVerifyVsReject.id },
      orderBy: { id: "asc" },
    });
    if (rejectParallelRes.status === 409) {
      expect(verifyRejectAudits.map((a) => a.action)).toEqual(["STUDENT_VERIFIED"]);
    } else {
      expect(verifyRejectAudits.map((a) => a.action)).toEqual([
        "STUDENT_VERIFICATION_REJECTED",
        "STUDENT_VERIFIED",
      ]);
    }

    // 3. Race song song giữa 2 yêu cầu VERIFY: đúng 1 yêu cầu 200 và 1 yêu cầu 409 CONFLICT.
    const [res1, res2] = await Promise.all([
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentVerifyVsVerify.id}/verification`,
          {
            method: "PATCH",
            headers: leadAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentVerifyVsVerify.id,
          }),
        },
      ),
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentVerifyVsVerify.id}/verification`,
          {
            method: "PATCH",
            headers: collabAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentVerifyVsVerify.id,
          }),
        },
      ),
    ]);
    expect([res1.status, res2.status].sort()).toEqual([200, 409]);

    const chainCheck = await verifyAuditLogIntegrity(db.prisma);
    expect(chainCheck.valid).toBe(true);

    // 4. Kiểm tra rollback nguyên tử khi recordAudit thất bại.
    const failingRoutes = buildRoutes({
      recordAudit: () => {
        throw new Error("Simulated audit failure");
      },
    });
    const failedRes = await failingRoutes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentRollback.id}/verification`,
        {
          method: "PATCH",
          headers: leadAuth.writeHeaders,
          body: JSON.stringify({ decision: "VERIFY" }),
        },
      ),
      {
        params: Promise.resolve({
          competitionId: scope.competition.id,
          userId: studentRollback.id,
        }),
      },
    );
    expect(failedRes.status).toBe(500);

    const rolledBackUser = await db.prisma.user.findUniqueOrThrow({
      where: { id: studentRollback.id },
    });
    expect(rolledBackUser.verificationStatus).toBe("UNVERIFIED");
    expect(rolledBackUser.verifiedById).toBeNull();
    expect(rolledBackUser.verifiedAt).toBeNull();
    expect(await notificationsFor(studentRollback.id)).toEqual([]);

    // 5. Không ghi được thông báo thì quyết định và nhật ký cũng rollback (T-527).
    const auditsBefore = await db.prisma.auditLog.count();
    const silentRoutes = buildRoutes({
      notifyStudent: () => Promise.reject(new Error("Simulated outbox failure")),
    });
    for (const body of [{ decision: "VERIFY" }, { decision: "REJECT", reason: "Sai MSSV" }]) {
      const silentRes = await silentRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentRollback.id}/verification`,
          { method: "PATCH", headers: leadAuth.writeHeaders, body: JSON.stringify(body) },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentRollback.id,
          }),
        },
      );
      expect(silentRes.status).toBe(500);
    }
    expect(await db.prisma.auditLog.count()).toBe(auditsBefore);
    expect(
      await db.prisma.user.findUniqueOrThrow({ where: { id: studentRollback.id } }),
    ).toMatchObject({ verificationStatus: "UNVERIFIED", verifiedById: null });
  });
});

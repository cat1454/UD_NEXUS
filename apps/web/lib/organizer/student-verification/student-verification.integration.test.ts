// Test tích hợp API-105, API-106 trên PostgreSQL 17 thật (B12, QT1, QT2, QT12, T-079).
// Dùng schema tạm cô lập không phụ thuộc seed; kiểm tra phạm vi cuộc thi/đơn vị (chống IDOR),
// phân trang, luồng REJECT -> VERIFY, điều kiện đồng thời (concurrency) và rollback giao dịch.
import type { ErrorBody } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import type { OrganizerStudentVerificationDeps, StudentVerificationAuditEntry } from "./deps";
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
  const audits: StudentVerificationAuditEntry[] = [];
  const deps: OrganizerStudentVerificationDeps = {
    prisma: () => db.prisma,
    now: () => NOW,
    recordAudit: (_tx, entry) => {
      audits.push(entry);
    },
    ...overrides,
  };
  return {
    audits,
    listUnverified: apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(deps),
    ),
    verifyStudent: apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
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

let fixtureSeq = 0;

async function seedUnitAndCompetition(options?: { unitStatus?: "APPROVED" | "PENDING" }) {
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
      status: "PUBLISHED",
      registrationDeadline: new Date("2026-12-28T23:59:59.000Z"),
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
      createdById: lead.id,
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

  it("chống IDOR chéo đơn vị và chéo cuộc thi (QT2): trả 404 NOT_FOUND và không sửa CSDL", async () => {
    const routes = buildRoutes();
    const scopeA = await seedUnitAndCompetition();
    const scopeB = await seedUnitAndCompetition();
    const scopePending = await seedUnitAndCompetition({ unitStatus: "PENDING" });
    const admin = await factories.user({
      systemRole: "ADMIN",
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedAt: NOW,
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
          teamId: teamB.id,
          competitionId: scopeB.competition.id,
          userId: studentB.id,
          universityId: scopeB.hostUni.id,
          role: "LEADER",
        },
      ],
    });

    // BTC đơn vị B, thành viên BTC đơn vị A đã thu hồi, sinh viên và ADMIN gọi vào cuộc thi A đều nhận 404.
    for (const caller of [scopeB.lead, scopeA.revokedMember, studentA, admin]) {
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

    // BTC đơn vị A cố tình truyền studentB (thuộc cuộc thi B) dưới đường dẫn cuộc thi A -> 404 NOT_FOUND.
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

    const pendingOutsiderRes = await routes.listUnverified(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scopePending.competition.id}/unverified-students`,
        { headers: leadAAuth.cookieHeader },
      ),
      { params: Promise.resolve({ competitionId: scopePending.competition.id }) },
    );
    expect(pendingOutsiderRes.status).toBe(404);

    const dbStudentA = await db.prisma.user.findUniqueOrThrow({ where: { id: studentA.id } });
    const dbStudentB = await db.prisma.user.findUniqueOrThrow({ where: { id: studentB.id } });
    expect(dbStudentA.verificationStatus).toBe("UNVERIFIED");
    expect(dbStudentB.verificationStatus).toBe("UNVERIFIED");
    expect(routes.audits).toHaveLength(0);
  });

  it("API-106 thực hiện trọn vẹn vòng đời REJECT (giữ UNVERIFIED + thông tin khai báo) rồi VERIFY (lên MANUALLY_VERIFIED)", async () => {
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

    // 1. REJECT không có lý do -> 400 VALIDATION_ERROR.
    const badRejectRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${student.id}/verification`,
        {
          method: "PATCH",
          headers: collabAuth.writeHeaders,
          body: JSON.stringify({ decision: "REJECT" }),
        },
      ),
      { params: Promise.resolve({ competitionId: scope.competition.id, userId: student.id }) },
    );
    expect(badRejectRes.status).toBe(400);

    // 2. REJECT có lý do -> 200, giữ nguyên UNVERIFIED + universityId + studentCode, vẫn còn trong API-105.
    const rejectRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${student.id}/verification`,
        {
          method: "PATCH",
          headers: collabAuth.writeHeaders,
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
    expect(afterReject.universityId).toBe(scope.hostUni.id);
    expect(afterReject.studentCode).toBe("102240555");
    expect(afterReject.verifiedById).toBeNull();
    expect(afterReject.verifiedAt).toBeNull();

    // 3. VERIFY sau khi đối chiếu lại -> 200 MANUALLY_VERIFIED, biến mất khỏi API-105.
    const verifyRes = await routes.verifyStudent(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${student.id}/verification`,
        {
          method: "PATCH",
          headers: collabAuth.writeHeaders,
          body: JSON.stringify({
            decision: "VERIFY",
            reason: "Đã kiểm tra thẻ sinh viên bản gốc",
          }),
        },
      ),
      { params: Promise.resolve({ competitionId: scope.competition.id, userId: student.id }) },
    );
    expect(verifyRes.status).toBe(200);

    const afterVerify = await db.prisma.user.findUniqueOrThrow({ where: { id: student.id } });
    expect(afterVerify.systemRole).toBe("STUDENT");
    expect(afterVerify.verificationStatus).toBe("MANUALLY_VERIFIED");
    expect(afterVerify.verifiedById).toBe(scope.collaborator.id);
    expect(afterVerify.verifiedAt?.toISOString()).toBe(NOW.toISOString());

    const listAfterVerifyRes = await routes.listUnverified(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/unverified-students`,
        { headers: collabAuth.cookieHeader },
      ),
      { params: Promise.resolve({ competitionId: scope.competition.id }) },
    );
    const listAfterJson = (await listAfterVerifyRes.json()) as { data: unknown[] };
    expect(listAfterJson.data).toHaveLength(0);

    expect(routes.audits).toHaveLength(2);
    expect(routes.audits.map((a) => a.action)).toEqual([
      "STUDENT_VERIFICATION_REJECTED",
      "STUDENT_VERIFIED",
    ]);
  });

  it("tuần tự hóa hai yêu cầu VERIFY đồng thời (1 thành công 200 + 1 nhận 409 CONFLICT) và rollback khi recordAudit ném lỗi", async () => {
    const scope = await seedUnitAndCompetition();
    const team = await db.prisma.team.create({
      data: {
        competitionId: scope.competition.id,
        name: "Đội Đồng Thời",
        status: "RECRUITING",
        source: "DIRECT",
      },
    });
    const studentRace = await factories.user({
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
          userId: studentRace.id,
          universityId: scope.hostUni.id,
          role: "LEADER",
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

    const raceRoutes = buildRoutes();
    const [res1, res2] = await Promise.all([
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentRace.id}/verification`,
          {
            method: "PATCH",
            headers: leadAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentRace.id,
          }),
        },
      ),
      raceRoutes.verifyStudent(
        new Request(
          `${ORIGIN}/api/v1/organizer/competitions/${scope.competition.id}/students/${studentRace.id}/verification`,
          {
            method: "PATCH",
            headers: collabAuth.writeHeaders,
            body: JSON.stringify({ decision: "VERIFY" }),
          },
        ),
        {
          params: Promise.resolve({
            competitionId: scope.competition.id,
            userId: studentRace.id,
          }),
        },
      ),
    ]);

    expect([res1.status, res2.status].sort()).toEqual([200, 409]);
    expect(raceRoutes.audits).toHaveLength(1);

    // Kiểm tra rollback nguyên tử khi recordAudit thất bại.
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
  });
});

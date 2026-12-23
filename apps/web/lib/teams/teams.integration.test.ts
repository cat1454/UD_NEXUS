// Test tích hợp API-21, API-22, API-23 trên PostgreSQL 17 thật (U05, QT1, QT3, T-021).
// Dùng schema tạm cô lập không phụ thuộc seed; kiểm tra giao dịch, collision, concurrency,
// chống IDOR, quyền Trưởng nhóm/Thành viên/Người ngoài, TEAM_FULL và rollback khi lỗi.
import {
  TEAM_INVITE_CODE_PATTERN,
  TEAM_INVITE_TOKEN_BYTES,
  readTeamInviteTtlDays,
} from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  regenerateTeamInviteCodeEndpoint,
} from "./endpoints";
import {
  createCreateTeamHandler,
  createGetTeamSpaceHandler,
  createRegenerateTeamInviteCodeHandler,
  type TeamsDeps,
} from "./handlers";
import {
  generateTeamInviteCredentials,
  hashInviteLinkToken,
  type GeneratedTeamInvite,
} from "./invite-crypto";
import { lockTeamForUpdate } from "@/lib/locks/team";

const NOW = new Date("2026-12-15T10:00:00.000Z");
const WEB_ORIGIN = "http://localhost:3000";
const SHA256_HEX = /^[0-9a-f]{64}$/;

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t021");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
});

afterAll(async () => {
  await db?.drop();
});

function buildRoutes(overrides: Partial<TeamsDeps> = {}) {
  const deps: TeamsDeps = {
    prisma: () => db.prisma,
    generateInvite: generateTeamInviteCredentials,
    webOrigin: () => WEB_ORIGIN,
    inviteTtlDays: () => 7,
    now: () => NOW,
    ...overrides,
  };
  return {
    postTeam: apiRoute(createTeamEndpoint, createCreateTeamHandler(deps)),
    getTeam: apiRoute(getTeamSpaceEndpoint, createGetTeamSpaceHandler(deps)),
    rotateCode: apiRoute(
      regenerateTeamInviteCodeEndpoint,
      createRegenerateTeamInviteCodeHandler(deps),
    ),
  };
}

async function loginAs(user: { id: string; systemRole: string }, now: Date = NOW) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t021",
    now,
  });
  const csrf = deriveCsrfToken(session.token);
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    csrf,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: csrf,
      "content-type": "application/json",
    },
  };
}

let compSeq = 0;

async function createCompetitionWithRound(
  overrides: {
    status?: string;
    registrationDeadline?: Date;
    minTeamSize?: number;
    maxTeamSize?: number;
    minUniversities?: number;
    roundStatus?: string;
    roundDeadline?: Date;
    skipRound?: boolean;
  } = {},
) {
  compSeq += 1;
  const hostUni = await factories.university();
  const organizer = await factories.user({
    systemRole: "STAFF",
    universityId: hostUni.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: hostUni.id,
      name: `BTC T021 ${compSeq}`,
      unitType: "CLUB",
      contactUserId: organizer.id,
      status: "APPROVED",
      contactName: "BTC",
      contactEmail: `btc${compSeq}@udn.vn`,
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `t021-comp-${compSeq}`,
      title: `Cuộc thi T021 ${compSeq}`,
      template: "HACKATHON_48H",
      status: overrides.status ?? "PUBLISHED",
      registrationDeadline: overrides.registrationDeadline ?? new Date("2026-12-25T23:59:59Z"),
      minTeamSize: overrides.minTeamSize ?? 2,
      maxTeamSize: overrides.maxTeamSize ?? 4,
      minUniversities: overrides.minUniversities ?? 2,
      createdById: organizer.id,
    },
  });

  const round = overrides.skipRound
    ? null
    : await db.prisma.round.create({
        data: {
          competitionId: competition.id,
          seq: 1,
          name: "Vòng 1",
          status: overrides.roundStatus ?? "OPEN",
          opensAt: new Date("2026-12-10T00:00:00Z"),
          submissionDeadline: overrides.roundDeadline ?? new Date("2026-12-30T23:59:59Z"),
        },
      });

  return { hostUni, organizer, unit, competition, round };
}

async function createVerifiedStudent(universityId: string) {
  return factories.user({
    systemRole: "STUDENT",
    universityId,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
}

describe("API-21 POST /api/v1/teams (T-021)", () => {
  it("tạo đội thành công, gắn LEADER, sinh mã XXX-XXX và token 128 bit chỉ lưu SHA-256 hash", async () => {
    const uniDut = await factories.university();
    const student = await createVerifiedStudent(uniDut.id);
    const { competition } = await createCompetitionWithRound();
    const auth = await loginAs(student);
    const { postTeam } = buildRoutes({ inviteTtlDays: () => 10 });

    const res = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "  Đội Đổi Mới ĐHĐN  " }),
      }),
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      teamId: string;
      status: string;
      inviteCode: string;
      inviteLink: string;
      inviteExpiresAt: string;
    };

    expect(body.status).toBe("RECRUITING");
    expect(body.inviteCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{3}-[0-9A-HJKMNP-TV-Z]{3}$/);
    expect(body.inviteExpiresAt).toBe("2026-12-25T10:00:00.000Z"); // NOW + 10 ngày

    const inviteUrl = new URL(body.inviteLink);
    expect(inviteUrl.origin).toBe(WEB_ORIGIN);
    expect(inviteUrl.pathname).toBe("/teams/join");
    const rawToken = inviteUrl.searchParams.get("token") ?? "";
    expect(Buffer.from(rawToken, "base64url").byteLength).toBe(TEAM_INVITE_TOKEN_BYTES);

    // Kiểm tra dữ liệu lưu thật trong PostgreSQL: rawCode 6 ký tự, chỉ lưu SHA-256 hash, không lưu rawToken.
    const storedTeam = await db.prisma.team.findUniqueOrThrow({
      where: { id: body.teamId },
      include: { members: true },
    });
    expect(storedTeam.name).toBe("Đội Đổi Mới ĐHĐN");
    expect(storedTeam.source).toBe("DIRECT");
    expect(storedTeam.status).toBe("RECRUITING");
    expect(storedTeam.inviteCode).toBe(body.inviteCode.replace("-", ""));
    expect(storedTeam.inviteCode).toMatch(TEAM_INVITE_CODE_PATTERN);
    expect(storedTeam.inviteLinkTokenHash).toMatch(SHA256_HEX);
    expect(storedTeam.inviteLinkTokenHash).toBe(hashInviteLinkToken(rawToken));
    expect(storedTeam.inviteLinkTokenHash).not.toBe(rawToken);
    expect(storedTeam.members).toHaveLength(1);
    expect(storedTeam.members[0]).toMatchObject({
      userId: student.id,
      competitionId: competition.id,
      universityId: uniDut.id,
      role: "LEADER",
      leftAt: null,
    });
  });

  it("chấp nhận sinh viên UNVERIFIED đã khai báo Trường + MSSV và gán ELIGIBLE khi minTeamSize=1, minUniversities=1", async () => {
    const uni = await factories.university();
    const fallbackStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: uni.id,
      studentCode: "102210099",
      verificationStatus: "UNVERIFIED",
    });
    const { competition } = await createCompetitionWithRound({
      minTeamSize: 1,
      maxTeamSize: 3,
      minUniversities: 1,
    });
    const auth = await loginAs(fallbackStudent);
    const { postTeam } = buildRoutes();

    const res = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội 1 người" }),
      }),
    );

    expect(res.status).toBe(201);
    expect(((await res.json()) as { status: string }).status).toBe("ELIGIBLE");
  });

  it("kiểm tra QT1, vai trò, phiên và CSRF: 401, 403 CSRF/SUSPENDED/FORBIDDEN/STUDENT_IDENTITY_REQUIRED", async () => {
    const uni = await factories.university();
    const { competition } = await createCompetitionWithRound();
    const { postTeam } = buildRoutes();

    // 401 khi chưa đăng nhập.
    const unauthRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ competitionId: competition.id, name: "Đội A" }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    // 403 STUDENT_IDENTITY_REQUIRED cho email cá nhân chưa xác minh và chưa khai báo MSSV.
    const noIdentityStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: null,
      studentCode: null,
      verificationStatus: "UNVERIFIED",
    });
    const noIdentityAuth = await loginAs(noIdentityStudent);

    // Thiếu CSRF bị chặn 403 CSRF_INVALID trước.
    const noCsrfRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: { cookie: noIdentityAuth.cookie, "content-type": "application/json" },
        body: JSON.stringify({ competitionId: competition.id, name: "Đội A" }),
      }),
    );
    expect(noCsrfRes.status).toBe(403);
    expect(((await noCsrfRes.json()) as { errorCode: string }).errorCode).toBe("CSRF_INVALID");

    const missingIdRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: noIdentityAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội A" }),
      }),
    );
    expect(missingIdRes.status).toBe(403);
    expect(((await missingIdRes.json()) as { errorCode: string }).errorCode).toBe(
      "STUDENT_IDENTITY_REQUIRED",
    );

    // UNVERIFIED chỉ có trường nhưng thiếu MSSV vẫn bị chặn 403 STUDENT_IDENTITY_REQUIRED.
    const partialStudent = await factories.user({
      systemRole: "STUDENT",
      universityId: uni.id,
      studentCode: null,
      verificationStatus: "UNVERIFIED",
    });
    const partialAuth = await loginAs(partialStudent);
    const partialRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: partialAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội B" }),
      }),
    );
    expect(partialRes.status).toBe(403);
    expect(((await partialRes.json()) as { errorCode: string }).errorCode).toBe(
      "STUDENT_IDENTITY_REQUIRED",
    );

    // Có đủ trường và MSSV nhưng bị Quản trị viên từ chối xác minh: chặn cho tới khi được xác minh lại,
    // kể cả khi đã sửa MSSV (identityVersion tăng).
    const rejected = await factories.user({
      systemRole: "STUDENT",
      universityId: uni.id,
      studentCode: "102220999",
      verificationStatus: "UNVERIFIED",
      adminRejectedVersion: 1,
    });
    const rejectedAuth = await loginAs(rejected);
    const createAsRejected = () =>
      postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: rejectedAuth.headers,
          body: JSON.stringify({ competitionId: competition.id, name: "Đội bị từ chối" }),
        }),
      );
    const rejectedRes = await createAsRejected();
    expect(rejectedRes.status).toBe(403);
    expect(await rejectedRes.json()).toMatchObject({
      errorCode: "STUDENT_IDENTITY_REQUIRED",
      details: { reason: "VERIFICATION_REJECTED" },
    });
    await db.prisma.user.update({
      where: { id: rejected.id },
      data: { studentCode: "102220998" },
    });
    expect((await createAsRejected()).status).toBe(403);
    await db.prisma.user.update({
      where: { id: rejected.id },
      data: { verificationStatus: "MANUALLY_VERIFIED", verifiedAt: NOW },
    });
    expect((await createAsRejected()).status).toBe(201);

    // STAFF không được tạo đội -> 403 FORBIDDEN.
    const staff = await factories.user({
      systemRole: "STAFF",
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const staffAuth = await loginAs(staff);
    const staffRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: staffAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội C" }),
      }),
    );
    expect(staffRes.status).toBe(403);
    expect(((await staffRes.json()) as { errorCode: string }).errorCode).toBe("FORBIDDEN");

    // SUSPENDED -> 403 ACCOUNT_SUSPENDED.
    const suspended = await factories.user({
      systemRole: "STUDENT",
      accountStatus: "SUSPENDED",
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const suspendedAuth = await loginAs(suspended);
    const suspendedRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: suspendedAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội D" }),
      }),
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as { errorCode: string }).errorCode).toBe(
      "ACCOUNT_SUSPENDED",
    );
  });

  it("cho phép lập đội khi vòng 1 UPCOMING (còn hạn hoặc đúng hạn) và từ chối khi DRAFT/JUDGING/quá hạn/không có vòng hợp lệ", async () => {
    const uni = await factories.university();
    const studentEarly = await createVerifiedStudent(uni.id);
    const studentExact = await createVerifiedStudent(uni.id);
    const studentReject = await createVerifiedStudent(uni.id);
    const earlyAuth = await loginAs(studentEarly);
    const exactAuth = await loginAs(studentExact);
    const rejectAuth = await loginAs(studentReject);
    const { postTeam } = buildRoutes();

    // 1. PUBLISHED + vòng 1 UPCOMING + còn hạn đăng ký -> 201 hợp lệ.
    const upcomingEarly = await createCompetitionWithRound({
      roundStatus: "UPCOMING",
      registrationDeadline: new Date("2026-12-20T00:00:00.000Z"),
    });
    const earlyRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: earlyAuth.headers,
        body: JSON.stringify({ competitionId: upcomingEarly.competition.id, name: "Đội Lập Sớm" }),
      }),
    );
    expect(earlyRes.status).toBe(201);

    // 2. PUBLISHED + vòng 1 UPCOMING + đúng thời điểm hạn đăng ký (now === registrationDeadline) -> 201 hợp lệ.
    const upcomingExact = await createCompetitionWithRound({
      roundStatus: "UPCOMING",
      registrationDeadline: new Date(NOW.getTime()),
    });
    const exactRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: exactAuth.headers,
        body: JSON.stringify({
          competitionId: upcomingExact.competition.id,
          name: "Đội Đúng Hạn",
        }),
      }),
    );
    expect(exactRes.status).toBe(201);

    // 3. Quá hạn đăng ký (kể cả khi vòng 1 UPCOMING hay OPEN), DRAFT -> 404, JUDGING/vòng 1 CLOSED + vòng 2 UPCOMING/hết hạn nộp -> 409 ROUND_NOT_OPEN.
    const draft = await createCompetitionWithRound({ status: "DRAFT" });
    const judging = await createCompetitionWithRound({ status: "JUDGING" });
    const pastRegOpen = await createCompetitionWithRound({
      roundStatus: "OPEN",
      registrationDeadline: new Date(NOW.getTime() - 1000),
    });
    const pastRegUpcoming = await createCompetitionWithRound({
      roundStatus: "UPCOMING",
      registrationDeadline: new Date(NOW.getTime() - 1000),
    });
    const closedRound = await createCompetitionWithRound({ roundStatus: "CLOSED" });
    // Thêm vòng 2 UPCOMING sau vòng 1 đã CLOSED: không được phép lập đội sớm ở vòng 2.
    await db.prisma.round.create({
      data: {
        competitionId: closedRound.competition.id,
        seq: 2,
        name: "Vòng 2",
        status: "UPCOMING",
        opensAt: new Date("2026-12-21T00:00:00.000Z"),
        submissionDeadline: new Date("2026-12-28T00:00:00.000Z"),
      },
    });
    const expiredRound = await createCompetitionWithRound({
      roundStatus: "OPEN",
      roundDeadline: new Date("2026-12-15T09:00:00Z"),
    });

    const draftRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: rejectAuth.headers,
        body: JSON.stringify({ competitionId: draft.competition.id, name: "Đội Draft" }),
      }),
    );
    expect(draftRes.status).toBe(404);

    for (const ctx of [judging, pastRegOpen, pastRegUpcoming, closedRound, expiredRound]) {
      const res = await postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: rejectAuth.headers,
          body: JSON.stringify({ competitionId: ctx.competition.id, name: "Đội Không Hợp Lệ" }),
        }),
      );
      expect(res.status).toBe(409);
      expect(((await res.json()) as { errorCode: string }).errorCode).toBe("ROUND_NOT_OPEN");
    }
  });

  it("chặn người dùng đã thuộc đội khác trong cùng cuộc thi (409 ALREADY_IN_TEAM) và trùng tên đội không phân biệt hoa thường (409 CONFLICT)", async () => {
    const uni = await factories.university();
    const studentA = await createVerifiedStudent(uni.id);
    const studentB = await createVerifiedStudent(uni.id);
    const { competition } = await createCompetitionWithRound();
    const authA = await loginAs(studentA);
    const authB = await loginAs(studentB);
    const { postTeam } = buildRoutes();

    const first = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: authA.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Alpha" }),
      }),
    );
    expect(first.status).toBe(201);

    // Cùng sinh viên tạo đội thứ 2 trong cùng cuộc thi -> 409 ALREADY_IN_TEAM.
    const secondSameUser = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: authA.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Beta" }),
      }),
    );
    expect(secondSameUser.status).toBe(409);
    expect(((await secondSameUser.json()) as { errorCode: string }).errorCode).toBe(
      "ALREADY_IN_TEAM",
    );

    // Sinh viên khác dùng trùng tên khác chữ hoa/thường -> 409 CONFLICT (dùng phần ASCII để ổn định cả trên locale C lẫn ICU).
    const dupName = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: authB.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội alpha" }),
      }),
    );
    expect(dupName.status).toBe(409);
    expect(((await dupName.json()) as { errorCode: string }).errorCode).toBe("CONFLICT");
  });

  it("tự thử lại an toàn khi trùng invite_code hoặc invite_link_token_hash và xử lý đồng thời không sinh đội mồ côi", async () => {
    const uni = await factories.university();
    const s1 = await createVerifiedStudent(uni.id);
    const s2 = await createVerifiedStudent(uni.id);
    const s3 = await createVerifiedStudent(uni.id);
    const { competition } = await createCompetitionWithRound();
    const auth1 = await loginAs(s1);
    const auth2 = await loginAs(s2);
    const auth3 = await loginAs(s3);

    // 1. Tạo đội 1 với mã/token biết trước.
    const existingInvite: GeneratedTeamInvite = {
      rawCode: "7K9M2P",
      rawToken: "token-collision-base-16b",
      tokenHash: hashInviteLinkToken("token-collision-base-16b"),
    };
    const r1 = buildRoutes({ generateInvite: () => existingInvite });
    const res1 = await r1.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: auth1.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Gốc" }),
      }),
    );
    expect(res1.status).toBe(201);

    // 2. Đội 2 gặp trùng code ở lần 1, trùng tokenHash ở lần 2, thành công ở lần 3.
    const freshInvite = generateTeamInviteCredentials();
    const scripted: GeneratedTeamInvite[] = [
      {
        rawCode: existingInvite.rawCode,
        rawToken: "other-raw-token-1",
        tokenHash: hashInviteLinkToken("other-raw-token-1"),
      },
      {
        rawCode: "8P2Q4R",
        rawToken: existingInvite.rawToken,
        tokenHash: existingInvite.tokenHash,
      },
      freshInvite,
    ];
    let idx = 0;
    const r2 = buildRoutes({
      generateInvite: () => {
        const next = scripted[idx] ?? generateTeamInviteCredentials();
        idx += 1;
        return next;
      },
    });
    const res2 = await r2.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: auth2.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Retry Collision" }),
      }),
    );
    expect(res2.status).toBe(201);
    expect(idx).toBe(3);

    // 3. Hai request đồng thời từ cùng một sinh viên (s3): đúng 1 thành công 201, 1 nhận 409 ALREADY_IN_TEAM, không tạo đội thừa.
    const rConcurrent = buildRoutes();
    const [c1, c2] = await Promise.all([
      rConcurrent.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: auth3.headers,
          body: JSON.stringify({ competitionId: competition.id, name: "Đội Race 1" }),
        }),
      ),
      rConcurrent.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: auth3.headers,
          body: JSON.stringify({ competitionId: competition.id, name: "Đội Race 2" }),
        }),
      ),
    ]);
    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const loser = c1.status === 409 ? c1 : c2;
    expect(((await loser.json()) as { errorCode: string }).errorCode).toBe("ALREADY_IN_TEAM");

    // Tổng số đội trong cuộc thi phải đúng 3 (không có đội mồ côi từ request thua race).
    const teamsCount = await db.prisma.team.count({ where: { competitionId: competition.id } });
    const s3Memberships = await db.prisma.teamMember.count({
      where: { competitionId: competition.id, userId: s3.id, leftAt: null },
    });
    expect(teamsCount).toBe(3);
    expect(s3Memberships).toBe(1);
  });

  it("rollback hoàn toàn transaction nếu bước tạo TeamMember thất bại, không để lại Team mồ côi", async () => {
    const uni = await factories.university();
    const student = await createVerifiedStudent(uni.id);
    const { competition } = await createCompetitionWithRound();
    const auth = await loginAs(student);

    // Dùng Prisma $extends (không biến đổi db.prisma gốc) để giả lập lỗi ngay ở bước tạo TeamMember sau khi đã INSERT Team.
    const failingPrisma = db.prisma.$extends({
      query: {
        teamMember: {
          create() {
            return Promise.reject(new Error("Simulated TeamMember failure"));
          },
        },
      },
    }) as unknown as typeof db.prisma;

    const { postTeam } = buildRoutes({ prisma: () => failingPrisma });
    const res = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Rollback" }),
      }),
    );

    expect(res.status).toBe(500);
    expect(await db.prisma.team.count({ where: { competitionId: competition.id } })).toBe(0);
    expect(await db.prisma.teamMember.count({ where: { competitionId: competition.id } })).toBe(0);
  });
});

describe("API-22 GET /api/v1/teams/{teamId} và API-23 POST /api/v1/teams/{teamId}/invite-code (T-021)", () => {
  it("phân quyền xem Không gian đội (Leader thấy mã mời, Member không thấy, người ngoài/đã rời nhận 404) và tính QT3", async () => {
    const uniDut = await factories.university();
    const uniDue = await factories.university();
    const leader = await createVerifiedStudent(uniDut.id);
    const member = await createVerifiedStudent(uniDue.id);
    const outsider = await createVerifiedStudent(uniDut.id);
    const former = await createVerifiedStudent(uniDue.id);

    const { competition, round } = await createCompetitionWithRound({
      minTeamSize: 2,
      maxTeamSize: 3,
      minUniversities: 2,
    });
    const leaderAuth = await loginAs(leader);
    const memberAuth = await loginAs(member);
    const outsiderAuth = await loginAs(outsider);
    const formerAuth = await loginAs(former);
    const { postTeam, getTeam } = buildRoutes();

    const createRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Liên Trường" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { teamId: string; inviteCode: string };

    // Thêm 1 thành viên đang hoạt động từ trường khác + 1 thành viên đã rời đội.
    await db.prisma.teamMember.create({
      data: {
        teamId: created.teamId,
        competitionId: competition.id,
        userId: member.id,
        universityId: uniDue.id,
        role: "MEMBER",
      },
    });
    await db.prisma.teamMember.create({
      data: {
        teamId: created.teamId,
        competitionId: competition.id,
        userId: former.id,
        universityId: uniDue.id,
        role: "MEMBER",
        leftAt: new Date("2026-12-14T00:00:00Z"),
      },
    });

    // Leader thấy đầy đủ thành viên đang hoạt động, QT3 ELIGIBLE, vòng hiện tại và mã mời (không lộ hash/rawToken).
    const leaderRes = await getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}`, {
        method: "GET",
        headers: { cookie: leaderAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(leaderRes.status).toBe(200);
    const leaderBody = (await leaderRes.json()) as {
      myRole: string;
      source: string;
      eligibility: {
        eligible: boolean;
        status: string;
        memberCount: number;
        universityCount: number;
        teamSizeOk: boolean;
        interSchoolOk: boolean;
        hasOpenSlot: boolean;
        reasons: string[];
      };
      currentRound: { id: string; status: string; hasOfficialSubmission: boolean } | null;
      members: { userId: string }[];
      invite: { code: string; isExpired: boolean; hasInviteLink: boolean } | null;
    };
    expect(leaderBody.myRole).toBe("LEADER");
    expect(leaderBody.source).toBe("DIRECT");
    expect(leaderBody.members).toHaveLength(2);
    expect(leaderBody.eligibility).toEqual({
      eligible: true,
      status: "ELIGIBLE",
      memberCount: 2,
      universityCount: 2,
      teamSizeOk: true,
      interSchoolOk: true,
      hasOpenSlot: true,
      reasons: [],
    });
    expect(leaderBody.currentRound).toMatchObject({
      id: round?.id,
      hasOfficialSubmission: false,
    });
    expect(leaderBody.invite).toMatchObject({
      code: created.inviteCode,
      isExpired: false,
      hasInviteLink: true,
    });
    expect(JSON.stringify(leaderBody)).not.toContain("inviteLinkTokenHash");

    await db.prisma.submission.create({
      data: {
        teamId: created.teamId,
        roundId: round!.id,
        status: "SUBMITTED",
        currentVersionNo: 1,
        submittedVersionNo: 1,
        submittedById: leader.id,
        submittedAt: NOW,
      },
    });
    // Thành viên thường thấy đội nhưng invite = null.
    const memberRes = await getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}`, {
        method: "GET",
        headers: { cookie: memberAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(memberRes.status).toBe(200);
    const memberBody = (await memberRes.json()) as {
      myRole: string;
      invite: unknown;
      currentRound: unknown;
    };
    expect(memberBody.currentRound).toMatchObject({ hasOfficialSubmission: true });
    expect(memberBody.myRole).toBe("MEMBER");
    expect(memberBody.invite).toBeNull();

    // Người ngoài đội và thành viên đã rời nhận 404 NOT_FOUND (chống IDOR).
    for (const auth of [outsiderAuth, formerAuth]) {
      const res = await getTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}`, {
          method: "GET",
          headers: { cookie: auth.cookie },
        }),
        { params: Promise.resolve({ teamId: created.teamId }) },
      );
      expect(res.status).toBe(404);
      expect(((await res.json()) as { errorCode: string }).errorCode).toBe("NOT_FOUND");
    }
  });

  it("tạo lại mã mời thay đồng thời code + token hash (mã cũ hết hiệu lực ngay), kiểm tra NOT_TEAM_LEADER, 404 IDOR và TEAM_FULL", async () => {
    const uni1 = await factories.university();
    const uni2 = await factories.university();
    const leader = await createVerifiedStudent(uni1.id);
    const member = await createVerifiedStudent(uni2.id);
    const outsider = await createVerifiedStudent(uni1.id);
    const { competition } = await createCompetitionWithRound({
      minTeamSize: 2,
      maxTeamSize: 2,
      minUniversities: 2,
    });

    const leaderAuth = await loginAs(leader);
    const memberAuth = await loginAs(member);
    const outsiderAuth = await loginAs(outsider);
    const { postTeam, rotateCode } = buildRoutes();

    const createRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Đổi Mã" }),
      }),
    );
    const created = (await createRes.json()) as {
      teamId: string;
      inviteCode: string;
      inviteLink: string;
    };
    const beforeRotate = await db.prisma.team.findUniqueOrThrow({ where: { id: created.teamId } });

    // Người ngoài đội tạo lại mã -> 404 NOT_FOUND (chống IDOR).
    const outsiderRes = await rotateCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}/invite-code`, {
        method: "POST",
        headers: outsiderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(outsiderRes.status).toBe(404);

    // Trưởng nhóm tạo lại mã khi đội chưa đầy (1/2 thành viên) -> 201, thay cả code và tokenHash.
    const rotateRes = await rotateCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}/invite-code`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(rotateRes.status).toBe(201);
    const rotated = (await rotateRes.json()) as {
      teamId: string;
      inviteCode: string;
      inviteLink: string;
      inviteExpiresAt: string;
    };
    expect(rotated.teamId).toBe(created.teamId);
    expect(rotated.inviteCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{3}-[0-9A-HJKMNP-TV-Z]{3}$/);
    expect(rotated.inviteCode).not.toBe(created.inviteCode);
    expect(rotated.inviteLink).not.toBe(created.inviteLink);

    const newRawToken = new URL(rotated.inviteLink).searchParams.get("token") ?? "";
    expect(Buffer.from(newRawToken, "base64url").byteLength).toBe(TEAM_INVITE_TOKEN_BYTES);

    const afterRotate = await db.prisma.team.findUniqueOrThrow({ where: { id: created.teamId } });
    expect(afterRotate.inviteCode).toBe(rotated.inviteCode.replace("-", ""));
    expect(afterRotate.inviteCode).not.toBe(beforeRotate.inviteCode);
    expect(afterRotate.inviteLinkTokenHash).toBe(hashInviteLinkToken(newRawToken));
    expect(afterRotate.inviteLinkTokenHash).not.toBe(beforeRotate.inviteLinkTokenHash);

    // Mã cũ và tokenHash cũ không còn tồn tại trong CSDL (hết hiệu lực ngay).
    expect(
      await db.prisma.team.findFirst({ where: { inviteCode: beforeRotate.inviteCode } }),
    ).toBeNull();
    expect(
      await db.prisma.team.findFirst({
        where: { inviteLinkTokenHash: beforeRotate.inviteLinkTokenHash },
      }),
    ).toBeNull();

    // Khi tạo lại mã gặp collision với một đội khác đang hoạt động -> tự thử lại và thành công 201.
    const otherLeader = await createVerifiedStudent(uni1.id);
    const otherAuth = await loginAs(otherLeader);
    const otherRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: otherAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Khác Trùng Mã" }),
      }),
    );
    expect(otherRes.status).toBe(201);
    const otherTeam = await db.prisma.team.findUniqueOrThrow({
      where: { id: ((await otherRes.json()) as { teamId: string }).teamId },
    });

    let rotateAttempt = 0;
    const collidingRotate = buildRoutes({
      generateInvite: () => {
        rotateAttempt += 1;
        if (rotateAttempt === 1) {
          return {
            rawCode: otherTeam.inviteCode ?? "234567",
            rawToken: "colliding-rotate-token",
            tokenHash: hashInviteLinkToken("colliding-rotate-token"),
          };
        }
        return generateTeamInviteCredentials();
      },
    });
    const retryRotateRes = await collidingRotate.rotateCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}/invite-code`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(retryRotateRes.status).toBe(201);
    expect(rotateAttempt).toBe(2);
    const afterRetryRotate = await db.prisma.team.findUniqueOrThrow({
      where: { id: created.teamId },
    });

    // Thêm thành viên thứ 2 làm đội đạt maxTeamSize = 2.
    await db.prisma.teamMember.create({
      data: {
        teamId: created.teamId,
        competitionId: competition.id,
        userId: member.id,
        universityId: uni2.id,
        role: "MEMBER",
      },
    });

    // Thành viên thường không được tạo lại mã -> 403 NOT_TEAM_LEADER.
    const memberRes = await rotateCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}/invite-code`, {
        method: "POST",
        headers: memberAuth.headers,
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(memberRes.status).toBe(403);
    expect(((await memberRes.json()) as { errorCode: string }).errorCode).toBe("NOT_TEAM_LEADER");

    // Trưởng nhóm tạo lại mã khi đội đã đủ maxTeamSize -> 409 TEAM_FULL, không đổi mã hiện có.
    const fullRes = await rotateCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}/invite-code`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(fullRes.status).toBe(409);
    expect(((await fullRes.json()) as { errorCode: string }).errorCode).toBe("TEAM_FULL");

    const unchanged = await db.prisma.team.findUniqueOrThrow({ where: { id: created.teamId } });
    expect(unchanged.inviteCode).toBe(afterRetryRotate.inviteCode);
    expect(unchanged.inviteLinkTokenHash).toBe(afterRetryRotate.inviteLinkTokenHash);
    expect(unchanged.updatedAt.getTime()).toBe(afterRetryRotate.updatedAt.getTime());
  });

  it("API-23 từ chối tự trùng chính mã mời hoặc băm token hiện tại của đội và xử lý an toàn hai request xoay vòng đồng thời", async () => {
    const uni = await factories.university();
    const leader = await createVerifiedStudent(uni.id);
    const { competition } = await createCompetitionWithRound({
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
    });
    const leaderAuth = await loginAs(leader);
    const { postTeam } = buildRoutes();

    const createRes = await postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Tự Trùng & Song Song" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { teamId } = (await createRes.json()) as { teamId: string };
    const initial = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });

    // 1. Deterministic self-collision: lần 1 trả đúng inviteCode cũ, lần 2 trả đúng tokenHash cũ, lần 3 trả cặp mới hoàn toàn.
    const freshCreds = generateTeamInviteCredentials();
    const scripted = [
      {
        rawCode: initial.inviteCode ?? "234567",
        rawToken: "self-collision-token-1",
        tokenHash: hashInviteLinkToken("self-collision-token-1"),
      },
      {
        rawCode: "9W8X7Y",
        rawToken: "reused-hash-placeholder",
        tokenHash: initial.inviteLinkTokenHash ?? hashInviteLinkToken("fallback"),
      },
      freshCreds,
    ];
    let attempt = 0;
    const selfCollisionRoute = buildRoutes({
      generateInvite: () => {
        const next = scripted[attempt] ?? generateTeamInviteCredentials();
        attempt += 1;
        return next;
      },
    });

    const selfCollisionRes = await selfCollisionRoute.rotateCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${teamId}/invite-code`, {
        method: "POST",
        headers: leaderAuth.headers,
      }),
      { params: Promise.resolve({ teamId }) },
    );
    expect(selfCollisionRes.status).toBe(201);
    expect(attempt).toBe(3);

    const afterSelfRetry = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });
    expect(afterSelfRetry.inviteCode).toBe(freshCreds.rawCode);
    expect(afterSelfRetry.inviteLinkTokenHash).toBe(freshCreds.tokenHash);
    expect(afterSelfRetry.inviteCode).not.toBe(initial.inviteCode);
    expect(afterSelfRetry.inviteLinkTokenHash).not.toBe(initial.inviteLinkTokenHash);

    // 2. Hai request API-23 đồng thời trên cùng đội được tuần tự hóa bằng lockTeamForUpdate (pg_advisory_xact_lock):
    // cả hai thành công 201 với mã khác nhau, và bản ghi CSDL khớp nguyên vẹn 1 cặp (không ghi đè chéo code/hash).
    const concurrentRoutes = buildRoutes();
    const [r1, r2] = await Promise.all([
      concurrentRoutes.rotateCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${teamId}/invite-code`, {
          method: "POST",
          headers: leaderAuth.headers,
        }),
        { params: Promise.resolve({ teamId }) },
      ),
      concurrentRoutes.rotateCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${teamId}/invite-code`, {
          method: "POST",
          headers: leaderAuth.headers,
        }),
        { params: Promise.resolve({ teamId }) },
      ),
    ]);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);

    const p1 = (await r1.json()) as { inviteCode: string; inviteLink: string };
    const p2 = (await r2.json()) as { inviteCode: string; inviteLink: string };
    const pair1 = {
      rawCode: p1.inviteCode.replace("-", ""),
      tokenHash: hashInviteLinkToken(new URL(p1.inviteLink).searchParams.get("token") ?? ""),
    };
    const pair2 = {
      rawCode: p2.inviteCode.replace("-", ""),
      tokenHash: hashInviteLinkToken(new URL(p2.inviteLink).searchParams.get("token") ?? ""),
    };
    expect(pair1.rawCode).not.toBe(pair2.rawCode);
    expect(pair1.tokenHash).not.toBe(pair2.tokenHash);
    expect(pair1.rawCode).not.toBe(afterSelfRetry.inviteCode);
    expect(pair2.rawCode).not.toBe(afterSelfRetry.inviteCode);

    const finalTeam = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });
    const matchesPair1 =
      finalTeam.inviteCode === pair1.rawCode && finalTeam.inviteLinkTokenHash === pair1.tokenHash;
    const matchesPair2 =
      finalTeam.inviteCode === pair2.rawCode && finalTeam.inviteLinkTokenHash === pair2.tokenHash;
    expect(matchesPair1 || matchesPair2).toBe(true);

    // 3. lockTeamForUpdate không có side effect làm đổi teams.updated_at ngay cả khi transaction commit mà không ghi.
    await db.prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, teamId);
    });
    const afterLockOnly = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });
    expect(afterLockOnly.updatedAt.getTime()).toBe(finalTeam.updatedAt.getTime());

    // 4. Hai giao dịch dùng UUID chữ thường và chữ HOA của cùng một đội phải chờ trên cùng một advisory lock.
    const events: string[] = [];
    let markTx1Locked!: () => void;
    const tx1Locked = new Promise<void>((resolve) => {
      markTx1Locked = resolve;
    });
    let releaseTx1!: () => void;
    const tx1CanRelease = new Promise<void>((resolve) => {
      releaseTx1 = resolve;
    });

    const tx1Promise = db.prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, teamId.toLowerCase());
      events.push("tx1_locked");
      markTx1Locked();
      await tx1CanRelease;
      events.push("tx1_releasing");
    });

    await tx1Locked;

    const tx2Promise = db.prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, teamId.toUpperCase());
      events.push("tx2_acquired");
    });

    // Chờ ngắn trong khi tx1 vẫn giữ khóa: tx2 chưa được phép vượt qua khóa.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(events).toEqual(["tx1_locked"]);

    releaseTx1();
    await Promise.all([tx1Promise, tx2Promise]);
    expect(events).toEqual(["tx1_locked", "tx1_releasing", "tx2_acquired"]);
  });

  it("API-22 trả isExpired=true và hasInviteLink=false tại thời điểm hết hạn ngay cả khi Worker chưa xóa token hash, và áp dụng đúng TEAM_INVITE_TTL_DAYS cấu hình", async () => {
    const uni = await factories.university();
    const leader = await createVerifiedStudent(uni.id);
    const { competition } = await createCompetitionWithRound();
    const leaderAuth = await loginAs(leader);

    // Dùng cấu hình TEAM_INVITE_TTL_DAYS = 14 (khác mặc định 7 ngày).
    const ttl14 = readTeamInviteTtlDays({ TEAM_INVITE_TTL_DAYS: "14" });
    expect(ttl14).toBe(14);
    const createRoutes = buildRoutes({ inviteTtlDays: () => ttl14 });

    const createRes = await createRoutes.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội TTL 14 Ngày" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { teamId: string; inviteExpiresAt: string };
    const expectedExpiry = new Date(NOW.getTime() + 14 * 24 * 60 * 60 * 1000);
    expect(created.inviteExpiresAt).toBe(expectedExpiry.toISOString());

    // Xác nhận bản ghi trong CSDL vẫn còn invite_link_token_hash (giả lập Worker chưa quét dọn).
    const stored = await db.prisma.team.findUniqueOrThrow({ where: { id: created.teamId } });
    expect(stored.inviteLinkTokenHash).not.toBeNull();

    // Đăng nhập lại ở mốc hết hạn để kiểm tra API-22 (tránh phiên 7 ngày cũ bị hết hạn trước).
    const leaderAuthAtExpiry = await loginAs(leader, expectedExpiry);

    // Đúng thời điểm hết hạn (now === inviteExpiresAt): isExpired=true và hasInviteLink=false.
    const atExpiryRoutes = buildRoutes({ now: () => expectedExpiry });
    const atExpiryRes = await atExpiryRoutes.getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}`, {
        method: "GET",
        headers: { cookie: leaderAuthAtExpiry.cookie },
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(atExpiryRes.status).toBe(200);
    const atExpiryBody = (await atExpiryRes.json()) as {
      invite: { isExpired: boolean; hasInviteLink: boolean } | null;
    };
    expect(atExpiryBody.invite).toMatchObject({
      isExpired: true,
      hasInviteLink: false,
    });

    // Quá thời điểm hết hạn (+1 giờ) khi token hash vẫn còn trong CSDL: vẫn isExpired=true và hasInviteLink=false.
    const afterExpiryRoutes = buildRoutes({
      now: () => new Date(expectedExpiry.getTime() + 60 * 60 * 1000),
    });
    const afterExpiryRes = await afterExpiryRoutes.getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}`, {
        method: "GET",
        headers: { cookie: leaderAuthAtExpiry.cookie },
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(afterExpiryRes.status).toBe(200);
    const afterExpiryBody = (await afterExpiryRes.json()) as {
      invite: { isExpired: boolean; hasInviteLink: boolean } | null;
    };
    expect(afterExpiryBody.invite).toMatchObject({
      isExpired: true,
      hasInviteLink: false,
    });
  });
});

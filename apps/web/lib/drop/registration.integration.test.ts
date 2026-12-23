// Test tích hợp T-067 trên PostgreSQL thật: API-45 → API-49 (N01, QT1, QT3, QT4, QT12).
import { CONSENT_POLICY_VERSION, DROP_COLLECTING_MS, type ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { lockTeamForUpdate } from "@/lib/locks/team";

import { lockVisibleSession } from "./access";
import {
  createRegistrationEndpoint,
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  listDropSessionsEndpoint,
  updateRegistrationEndpoint,
} from "./endpoints";
import {
  createCreateRegistrationHandler,
  createDeleteRegistrationHandler,
  createGetMyRegistrationHandler,
  createListDropSessionsHandler,
  createUpdateRegistrationHandler,
  type DropDeps,
} from "./handlers";

const ORIGIN = "http://localhost:3000";
/** Giờ bắt đầu của phiên mẫu; đồng hồ test đặt quanh mốc này. */
const STARTS_AT = new Date("2026-12-20T13:00:00.000Z");
const BEFORE_START = new Date(STARTS_AT.getTime() - 60 * 60_000);
const DURING_COLLECTING = new Date(STARTS_AT.getTime() + 30_000);
const AFTER_COLLECTING = new Date(STARTS_AT.getTime() + DROP_COLLECTING_MS);
const PROMPT = "Thiết kế giải pháp giảm rác thải nhựa trong ký túc xá sinh viên Đà Nẵng.";
const GOOD_STATEMENT =
  "Mình muốn thử mô hình đổi chai nhựa lấy điểm rèn luyện, cần bạn giỏi phân tích dữ liệu cùng làm.";

let db: TestDatabase;
let prisma: PrismaClient;
let dutId: string;
let vkuId: string;
let competitionId: string;
let otherCompetitionId: string;
let draftCompetitionId: string;
let creatorId: string;
let userCounter = 0;
let sessionCounter = 0;

interface Student {
  readonly id: string;
  readonly headers: Record<string, string>;
}

beforeAll(async () => {
  db = await createTestDatabase("it_t067");
  prisma = db.prisma;

  dutId = (await prisma.university.create({ data: { code: "DUT", name: "DUT", isActive: true } }))
    .id;
  vkuId = (await prisma.university.create({ data: { code: "VKU", name: "VKU", isActive: true } }))
    .id;
  creatorId = (
    await prisma.user.create({
      data: {
        email: "btc@udn.vn",
        fullName: "BTC",
        authProvider: "GOOGLE",
        providerSubject: "sub-btc",
        systemRole: "STAFF",
        verificationStatus: "MANUALLY_VERIFIED",
      },
    })
  ).id;
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: dutId,
      name: "CLB Khởi nghiệp",
      unitType: "CLUB",
      contactUserId: creatorId,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  const competition = (slug: string, status: string) =>
    prisma.competition.create({
      data: {
        organizerUnitId: unit.id,
        slug,
        title: slug,
        template: "HACKATHON_48H",
        status,
        registrationDeadline: new Date("2027-01-01T12:00:00Z"),
        minTeamSize: 2,
        maxTeamSize: 3,
        createdById: creatorId,
      },
    });
  competitionId = (await competition("khoi-nghiep-xanh", "PUBLISHED")).id;
  otherCompetitionId = (await competition("cuoc-thi-khac", "PUBLISHED")).id;
  draftCompetitionId = (await competition("ban-nhap", "DRAFT")).id;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function createStudent(
  options: {
    universityId?: string | null;
    consent?: boolean;
    accountStatus?: string;
    anonRestrictedUntil?: Date | null;
    isRejected?: boolean;
  } = {},
): Promise<Student> {
  userCounter += 1;
  const user = await prisma.user.create({
    data: {
      email: `sv${userCounter}@gmail.com`,
      fullName: `Sinh viên ${userCounter}`,
      authProvider: "GOOGLE",
      providerSubject: `sub-sv-${userCounter}`,
      verificationStatus: options.isRejected ? "UNVERIFIED" : "DOMAIN_VERIFIED",
      adminRejectedVersion: options.isRejected ? 1 : null,
      universityId: options.universityId === undefined ? dutId : options.universityId,
      accountStatus: options.accountStatus ?? "ACTIVE",
      anonRestrictedUntil: options.anonRestrictedUntil ?? null,
    },
  });
  if (options.consent !== false) {
    await prisma.consentRecord.create({
      data: {
        userId: user.id,
        purpose: "CHAT_HISTORY",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: BEFORE_START,
      },
    });
  }
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: BEFORE_START,
  });
  return {
    id: user.id,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}

async function createDropSession(
  options: { competition?: string; status?: string; isTrial?: boolean; startsAt?: Date } = {},
): Promise<string> {
  sessionCounter += 1;
  const session = await prisma.dropSession.create({
    data: {
      competitionId: options.competition ?? competitionId,
      // Lệch sớm vài mili giây để không đụng UNIQUE (competition_id, starts_at, batch); lệch sớm nên mốc
      // AFTER_COLLECTING vẫn đã hết cửa sổ, BEFORE_START và DURING_COLLECTING vẫn đúng vị trí.
      startsAt: options.startsAt ?? new Date(STARTS_AT.getTime() - sessionCounter * 10),
      status: options.status ?? "SCHEDULED",
      isTrial: options.isTrial ?? false,
      promptSnapshot: PROMPT,
    },
  });
  return session.id;
}

async function createTeam(
  leader: Student,
  members: Student[],
  options: { competition?: string; status?: string } = {},
): Promise<string> {
  const competition = options.competition ?? competitionId;
  const team = await prisma.team.create({
    data: {
      competitionId: competition,
      name: `Đội ${leader.id.slice(-4)}`,
      source: "DIRECT",
      status: options.status ?? "RECRUITING",
    },
  });
  await prisma.teamMember.createMany({
    data: [
      {
        teamId: team.id,
        competitionId: competition,
        userId: leader.id,
        universityId: dutId,
        role: "LEADER",
      },
      ...members.map((member) => ({
        teamId: team.id,
        competitionId: competition,
        userId: member.id,
        universityId: vkuId,
        role: "MEMBER",
      })),
    ],
  });
  return team.id;
}

/** Mốc cố định, hoặc hàm đồng hồ khi test cần đổi giờ giữa chừng request. */
type Clock = Date | (() => Date);

function deps(now: Clock): DropDeps {
  return { prisma: () => prisma, now: typeof now === "function" ? now : () => now };
}

const sessionContext = (sessionId: string) => ({ params: Promise.resolve({ sessionId }) });
const registrationsUrl = (sessionId: string) =>
  `${ORIGIN}/api/v1/drop-sessions/${sessionId}/registrations`;

function register(sessionId: string, student: Student, body: unknown, now: Clock = BEFORE_START) {
  const POST = apiRoute(createRegistrationEndpoint, createCreateRegistrationHandler(deps(now)));
  return POST(
    new Request(registrationsUrl(sessionId), {
      method: "POST",
      headers: student.headers,
      body: JSON.stringify(body),
    }),
    sessionContext(sessionId),
  );
}

function update(sessionId: string, student: Student, body: unknown, now: Clock = BEFORE_START) {
  const PATCH = apiRoute(updateRegistrationEndpoint, createUpdateRegistrationHandler(deps(now)));
  return PATCH(
    new Request(`${registrationsUrl(sessionId)}/me`, {
      method: "PATCH",
      headers: student.headers,
      body: JSON.stringify(body),
    }),
    sessionContext(sessionId),
  );
}

function cancel(sessionId: string, student: Student, now: Clock = BEFORE_START) {
  const DELETE = apiRoute(deleteRegistrationEndpoint, createDeleteRegistrationHandler(deps(now)));
  return DELETE(
    new Request(`${registrationsUrl(sessionId)}/me`, {
      method: "DELETE",
      headers: student.headers,
    }),
    sessionContext(sessionId),
  );
}

function getMine(sessionId: string, student: Student, now = BEFORE_START) {
  const GET = apiRoute(getMyRegistrationEndpoint, createGetMyRegistrationHandler(deps(now)));
  return GET(
    new Request(`${registrationsUrl(sessionId)}/me`, { headers: student.headers }),
    sessionContext(sessionId),
  );
}

const individual = (overrides: Record<string, unknown> = {}) => ({
  kind: "INDIVIDUAL",
  statement: GOOD_STATEMENT,
  strengthAxis: "TECH_DATA",
  secondaryAxis: "BUSINESS_MODEL",
  ...overrides,
});

const errorCode = async (response: Response) => ((await response.json()) as ErrorBody).errorCode;

describe("API-46 đăng ký cá nhân", () => {
  it("lưu bản nháp REJECTED kèm lý do, không xác nhận (TC-01 bước 1)", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent();

    const response = await register(sessionId, student, individual({ statement: "Quá ngắn." }));

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      filterStatus: string;
      filterReasons: string[];
      confirmedAt: null;
    };
    expect(body).toMatchObject({
      filterStatus: "REJECTED",
      filterReasons: ["TOO_SHORT"],
      confirmedAt: null,
    });
    const saved = await prisma.dropRegistration.findUniqueOrThrow({
      where: { sessionId_userId: { sessionId, userId: student.id } },
    });
    expect(saved).toMatchObject({
      filterStatus: "REJECTED",
      rejectReason: ["TOO_SHORT"],
      universityId: dutId,
    });
  });

  it("xác nhận trong 2 phút đầu với nhận định hợp lệ thì ghi confirmedAt", async () => {
    const sessionId = await createDropSession({ status: "COLLECTING" });
    const student = await createStudent();

    const response = await register(
      sessionId,
      student,
      individual({ confirm: true }),
      DURING_COLLECTING,
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as { filterStatus: string; confirmedAt: string };
    expect(body.filterStatus).toBe("ACCEPTED");
    expect(body.confirmedAt).toBe(DURING_COLLECTING.toISOString());
  });

  it("xác nhận trước giờ bắt đầu chỉ lưu bản nháp", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent();

    const response = await register(sessionId, student, individual({ confirm: true }));

    expect(response.status).toBe(201);
    expect(((await response.json()) as { confirmedAt: null }).confirmedAt).toBeNull();
  });

  it("xác nhận khi nhận định REJECTED trả 422 nhưng vẫn lưu bản đăng ký", async () => {
    const sessionId = await createDropSession({ status: "COLLECTING" });
    const student = await createStudent();

    const response = await register(
      sessionId,
      student,
      individual({ statement: `${GOOD_STATEMENT} Gọi mình 0905123456.`, confirm: true }),
      DURING_COLLECTING,
    );

    expect(response.status).toBe(422);
    const body = (await response.json()) as ErrorBody;
    expect(body.errorCode).toBe("STATEMENT_REJECTED");
    expect(body.details).toMatchObject({ filterReasons: ["PERSONAL_INFO"] });
    const saved = await prisma.dropRegistration.findUniqueOrThrow({
      where: { sessionId_userId: { sessionId, userId: student.id } },
    });
    expect(saved.confirmedAt).toBeNull();
  });

  it("bắt nhận định trùng với người khác trong phiên", async () => {
    const sessionId = await createDropSession();
    await register(sessionId, await createStudent(), individual());

    const response = await register(sessionId, await createStudent(), individual());

    expect(((await response.json()) as { filterReasons: string[] }).filterReasons).toEqual([
      "DUPLICATE",
    ]);
  });

  it("hai người gửi cùng nhận định đồng thời: đúng một bản ACCEPTED, bản kia DUPLICATE", async () => {
    const sessionId = await createDropSession();
    const students = await Promise.all([createStudent(), createStudent(), createStudent()]);

    const responses = await Promise.all(
      students.map((student) => register(sessionId, student, individual())),
    );

    const reasons = await Promise.all(
      responses.map(async (response) => {
        expect(response.status).toBe(201);
        return ((await response.json()) as { filterReasons: string[] }).filterReasons;
      }),
    );
    expect(reasons.filter((r) => r.length === 0)).toHaveLength(1);
    expect(reasons.filter((r) => r.includes("DUPLICATE"))).toHaveLength(2);
  });

  it("lockVisibleSession khóa đúng dòng phiên trong schema mà Prisma dùng", async () => {
    const sessionId = await createDropSession();
    let markLocked!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => (markLocked = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    const holder = prisma.$transaction(async (tx) => {
      await lockVisibleSession(tx, sessionId);
      markLocked();
      await released;
    });
    await locked;

    try {
      // Khóa nằm sai schema thì câu dưới khóa 0 dòng và không lỗi; đúng schema thì gặp 55P03.
      await expect(
        prisma.$transaction(
          (tx) =>
            tx.$queryRaw`SELECT id FROM drop_sessions WHERE id = ${sessionId}::uuid FOR NO KEY UPDATE NOWAIT`,
        ),
      ).rejects.toThrow();
    } finally {
      release();
      await holder;
    }
  });

  it("đăng ký lần hai trong cùng phiên trả 409 CONFLICT", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent();
    await register(sessionId, student, individual());

    const response = await register(sessionId, student, individual());

    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("CONFLICT");
  });

  it("hết 2 phút đầu trả 409 DROP_REGISTRATION_CLOSED", async () => {
    const sessionId = await createDropSession({ status: "COLLECTING" });

    const response = await register(
      sessionId,
      await createStudent(),
      individual(),
      AFTER_COLLECTING,
    );

    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("DROP_REGISTRATION_CLOSED");
  });

  it("phiên của cuộc thi DRAFT trả 404", async () => {
    const sessionId = await createDropSession({ competition: draftCompetitionId });

    const response = await register(sessionId, await createStudent(), individual());

    expect(response.status).toBe(404);
  });

  it.each([
    ["chưa chấp thuận CHAT_HISTORY", { consent: false }, 403, "CONSENT_REQUIRED"],
    ["đang bị hạn chế ẩn danh", { accountStatus: "ANON_RESTRICTED" }, 403, "ANON_RESTRICTED"],
    [
      "còn hạn hạn chế ẩn danh",
      { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: STARTS_AT },
      403,
      "ANON_RESTRICTED",
    ],
    ["chưa có trường", { universityId: null }, 403, "STUDENT_IDENTITY_REQUIRED"],
    ["bị từ chối xác minh", { isRejected: true }, 403, "STUDENT_IDENTITY_REQUIRED"],
  ] as const)("%s bị từ chối", async (_label, options, status, code) => {
    const sessionId = await createDropSession();

    const response = await register(sessionId, await createStudent(options), individual());

    expect(response.status).toBe(status);
    expect(await errorCode(response)).toBe(code);
  });

  it("hạn chế ẩn danh đã qua hạn: đăng ký và xác nhận được, như Worker ghép phòng (QT11)", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent({
      accountStatus: "ANON_RESTRICTED",
      anonRestrictedUntil: BEFORE_START,
    });

    const response = await register(
      sessionId,
      student,
      individual({ confirm: true }),
      DURING_COLLECTING,
    );

    expect(response.status).toBe(201);
    expect(((await response.json()) as { confirmedAt: string }).confirmedAt).toBe(
      DURING_COLLECTING.toISOString(),
    );
  });

  describe("chấp thuận CHAT_HISTORY theo phiên bản chính sách (QT12)", () => {
    async function grantChatHistory(
      student: Student,
      policyVersion: string,
      withdrawnAt: Date | null = null,
    ): Promise<void> {
      await prisma.consentRecord.create({
        data: {
          userId: student.id,
          purpose: "CHAT_HISTORY",
          policyVersion,
          grantedAt: BEFORE_START,
          withdrawnAt,
        },
      });
    }

    it("chỉ có chấp thuận bản cũ còn hiệu lực: 403 CONSENT_REQUIRED, không ghi gì", async () => {
      const sessionId = await createDropSession();
      const student = await createStudent({ consent: false });
      await grantChatHistory(student, "2025.12");

      const response = await register(sessionId, student, individual());

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("CONSENT_REQUIRED");
      expect(await prisma.dropRegistration.count({ where: { sessionId } })).toBe(0);
    });

    it("bản cũ còn hiệu lực nhưng bản hiện hành đã rút: 403 CONSENT_REQUIRED", async () => {
      const sessionId = await createDropSession();
      const student = await createStudent({ consent: false });
      await grantChatHistory(student, "2025.12");
      await grantChatHistory(student, CONSENT_POLICY_VERSION, BEFORE_START);

      const response = await register(sessionId, student, individual());

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("CONSENT_REQUIRED");
    });
  });

  it("mảng dự phòng trùng mảng chính trả 400", async () => {
    const sessionId = await createDropSession();

    const response = await register(
      sessionId,
      await createStudent(),
      individual({ secondaryAxis: "TECH_DATA" }),
    );

    expect(response.status).toBe(400);
  });
});

describe("API-46 đăng ký đội", () => {
  const teamBody = (teamId: string) => ({
    kind: "TEAM",
    teamId,
    statement: GOOD_STATEMENT,
    neededAxis: "TECH_DATA",
  });

  it("Trưởng nhóm đăng ký đội đang tìm người", async () => {
    const sessionId = await createDropSession();
    const leader = await createStudent();
    const teamId = await createTeam(leader, [await createStudent()]);

    const response = await register(sessionId, leader, teamBody(teamId));

    expect(response.status).toBe(201);
    const saved = await prisma.dropRegistration.findUniqueOrThrow({
      where: { sessionId_userId: { sessionId, userId: leader.id } },
    });
    expect(saved).toMatchObject({ kind: "TEAM", teamId, primaryAxis: "TECH_DATA" });
  });

  it("thành viên thường đăng ký đội trả 403 NOT_TEAM_LEADER", async () => {
    const sessionId = await createDropSession();
    const member = await createStudent();
    const teamId = await createTeam(await createStudent(), [member]);

    const response = await register(sessionId, member, teamBody(teamId));

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("NOT_TEAM_LEADER");
  });

  it("đội thuộc cuộc thi khác của phiên bị từ chối trong transaction, không ghi gì", async () => {
    const sessionId = await createDropSession();
    const leader = await createStudent();
    const teamId = await createTeam(leader, [], { competition: otherCompetitionId });

    const response = await register(sessionId, leader, teamBody(teamId));

    expect(response.status).toBe(404);
    expect(await prisma.dropRegistration.count({ where: { sessionId } })).toBe(0);
  });

  it("đội không còn RECRUITING trả 409 TEAM_NOT_RECRUITING", async () => {
    const sessionId = await createDropSession();
    const leader = await createStudent();
    const teamId = await createTeam(leader, [await createStudent()], { status: "ELIGIBLE" });

    const response = await register(sessionId, leader, teamBody(teamId));

    expect(await errorCode(response)).toBe("TEAM_NOT_RECRUITING");
  });

  it("đội đã đủ max_team_size trả 409 TEAM_FULL", async () => {
    const sessionId = await createDropSession();
    const leader = await createStudent();
    const teamId = await createTeam(leader, [await createStudent(), await createStudent()]);

    const response = await register(sessionId, leader, teamBody(teamId));

    expect(await errorCode(response)).toBe("TEAM_FULL");
  });

  it("thành viên đội vẫn tự đăng ký cá nhân được (TC-10b)", async () => {
    const sessionId = await createDropSession();
    const leader = await createStudent();
    const member = await createStudent();
    const teamId = await createTeam(leader, [member]);
    await register(sessionId, leader, teamBody(teamId));

    const response = await register(
      sessionId,
      member,
      individual({ statement: `${GOOD_STATEMENT} Mình làm được cả thiết kế.` }),
    );

    expect(response.status).toBe(201);
  });
});

describe("API-47 sửa nhận định", () => {
  it("sửa thành REJECTED thì bỏ xác nhận; xác nhận khi vẫn REJECTED trả 422 (TC-01 bước 2)", async () => {
    const sessionId = await createDropSession({ status: "COLLECTING" });
    const student = await createStudent();
    await register(sessionId, student, individual({ confirm: true }), DURING_COLLECTING);

    const edited = await update(
      sessionId,
      student,
      { statement: "Ngắn quá.", strengthAxis: "TECH_DATA" },
      DURING_COLLECTING,
    );
    expect(((await edited.json()) as { confirmedAt: null }).confirmedAt).toBeNull();

    const confirmed = await update(
      sessionId,
      student,
      { statement: "Ngắn quá.", strengthAxis: "TECH_DATA", confirm: true },
      DURING_COLLECTING,
    );
    expect(confirmed.status).toBe(422);
  });

  it("đăng ký cá nhân gửi neededAxis trả 400", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent();
    await register(sessionId, student, individual());

    const response = await update(sessionId, student, {
      statement: GOOD_STATEMENT,
      neededAxis: "TECH_DATA",
    });

    expect(response.status).toBe(400);
  });

  it("đổi mảng chính trùng mảng dự phòng đang lưu trả 400", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent();
    await register(sessionId, student, individual());

    const response = await update(sessionId, student, {
      statement: GOOD_STATEMENT,
      strengthAxis: "BUSINESS_MODEL",
    });

    expect(response.status).toBe(400);
  });

  it("chưa đăng ký thì 404", async () => {
    const sessionId = await createDropSession();

    const response = await update(sessionId, await createStudent(), {
      statement: GOOD_STATEMENT,
      strengthAxis: "TECH_DATA",
    });

    expect(response.status).toBe(404);
  });

  it("bản trùng đã bị loại không làm bản gốc mất quyền xác nhận", async () => {
    const sessionId = await createDropSession({ status: "COLLECTING" });
    const original = await createStudent();
    const copier = await createStudent();
    await register(sessionId, original, individual());
    const copied = await register(sessionId, copier, individual());
    expect(((await copied.json()) as { filterReasons: string[] }).filterReasons).toEqual([
      "DUPLICATE",
    ]);

    const response = await update(
      sessionId,
      original,
      { statement: GOOD_STATEMENT, strengthAxis: "TECH_DATA", confirm: true },
      DURING_COLLECTING,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      filterStatus: "ACCEPTED",
      filterReasons: [],
      confirmedAt: DURING_COLLECTING.toISOString(),
    });
  });

  describe("người đăng ký mất quyền tham gia sau khi lưu nháp (QT1, QT12)", () => {
    const EDITED_STATEMENT =
      "Mình đổi hướng sang ứng dụng đặt lịch thu gom chai nhựa, cần bạn làm thiết kế giao diện.";

    it.each([
      [
        "tài khoản chuyển sang ANON_RESTRICTED",
        (student: Student) =>
          prisma.user.update({
            where: { id: student.id },
            data: { accountStatus: "ANON_RESTRICTED" },
          }),
        "ANON_RESTRICTED",
      ],
      [
        "đã rút CHAT_HISTORY",
        (student: Student) =>
          prisma.consentRecord.updateMany({
            where: { userId: student.id, purpose: "CHAT_HISTORY" },
            data: { withdrawnAt: DURING_COLLECTING },
          }),
        "CONSENT_REQUIRED",
      ],
    ] as const)("%s: xác nhận trả 403, bản nháp giữ nguyên", async (_label, revoke, code) => {
      const sessionId = await createDropSession({ status: "COLLECTING" });
      const student = await createStudent();
      expect((await register(sessionId, student, individual())).status).toBe(201);
      const where = { sessionId_userId: { sessionId, userId: student.id } };
      const draft = await prisma.dropRegistration.findUniqueOrThrow({ where });
      await revoke(student);

      const response = await update(
        sessionId,
        student,
        { statement: EDITED_STATEMENT, strengthAxis: "TECH_DATA", confirm: true },
        DURING_COLLECTING,
      );

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe(code);
      expect(await prisma.dropRegistration.findUniqueOrThrow({ where })).toEqual(draft);
    });
  });

  describe("đăng ký đội đổi điều kiện sau khi lưu nháp", () => {
    const teamDraft = { statement: GOOD_STATEMENT, neededAxis: "TECH_DATA" };

    async function draftTeam(): Promise<{ sessionId: string; leader: Student; teamId: string }> {
      const sessionId = await createDropSession({ status: "COLLECTING" });
      const leader = await createStudent();
      const teamId = await createTeam(leader, [await createStudent()]);
      const response = await register(sessionId, leader, { kind: "TEAM", teamId, ...teamDraft });
      expect(response.status).toBe(201);
      return { sessionId, leader, teamId };
    }

    async function expectNotConfirmed(sessionId: string, leader: Student): Promise<void> {
      const saved = await prisma.dropRegistration.findUniqueOrThrow({
        where: { sessionId_userId: { sessionId, userId: leader.id } },
      });
      expect(saved.confirmedAt).toBeNull();
    }

    it("đội đã chuyển ELIGIBLE: xác nhận trả 409 TEAM_NOT_RECRUITING, không ghi confirmedAt", async () => {
      const { sessionId, leader, teamId } = await draftTeam();
      await prisma.team.update({ where: { id: teamId }, data: { status: "ELIGIBLE" } });

      const response = await update(
        sessionId,
        leader,
        { ...teamDraft, confirm: true },
        DURING_COLLECTING,
      );

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("TEAM_NOT_RECRUITING");
      await expectNotConfirmed(sessionId, leader);
    });

    it("đội đã đủ người: xác nhận trả 409 TEAM_FULL", async () => {
      const { sessionId, leader, teamId } = await draftTeam();
      const newcomer = await createStudent();
      await prisma.teamMember.create({
        data: { teamId, competitionId, userId: newcomer.id, universityId: vkuId, role: "MEMBER" },
      });

      const response = await update(
        sessionId,
        leader,
        { ...teamDraft, confirm: true },
        DURING_COLLECTING,
      );

      expect(await errorCode(response)).toBe("TEAM_FULL");
      await expectNotConfirmed(sessionId, leader);
    });

    it("người lưu nháp không còn là Trưởng nhóm: trả 403 NOT_TEAM_LEADER", async () => {
      const { sessionId, leader, teamId } = await draftTeam();
      await prisma.teamMember.updateMany({
        where: { teamId, userId: leader.id },
        data: { role: "MEMBER" },
      });

      const response = await update(
        sessionId,
        leader,
        { ...teamDraft, confirm: true },
        DURING_COLLECTING,
      );

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("NOT_TEAM_LEADER");
      await expectNotConfirmed(sessionId, leader);
    });
  });
});

describe("API-48, API-49", () => {
  it("ẩn phòng thử trong lúc ghép và trả đúng phòng khi bắt đầu thảo luận", async () => {
    const sessionId = await createDropSession({ isTrial: true });
    const student = await createStudent();
    expect((await register(sessionId, student, individual())).status).toBe(201);
    const registration = await prisma.dropRegistration.findUniqueOrThrow({
      where: { sessionId_userId: { sessionId, userId: student.id } },
    });
    await prisma.dropSession.update({ where: { id: sessionId }, data: { status: "MATCHING" } });
    const room = await prisma.dropRoom.create({
      data: {
        sessionId,
        kind: "ONE_ON_ONE",
        discussionEndsAt: new Date(STARTS_AT.getTime() + 630_000),
        choiceEndsAt: new Date(STARTS_AT.getTime() + 720_000),
      },
    });
    await prisma.dropParticipant.create({
      data: {
        sessionId,
        roomId: room.id,
        userId: student.id,
        registrationId: registration.id,
        side: "SOLO",
        alias: "Cú Công nghệ",
        isDecider: true,
      },
    });
    expect(await (await getMine(sessionId, student)).json()).toMatchObject({
      sessionStatus: "MATCHING",
      roomId: null,
    });
    await prisma.dropSession.update({ where: { id: sessionId }, data: { status: "DISCUSSING" } });
    expect(await (await getMine(sessionId, student)).json()).toMatchObject({
      sessionStatus: "DISCUSSING",
      roomId: room.id,
    });
  });

  it("xem trạng thái, hủy rồi không còn bản đăng ký", async () => {
    const sessionId = await createDropSession();
    const student = await createStudent();
    await register(sessionId, student, individual());

    const mine = await getMine(sessionId, student);
    expect(mine.status).toBe(200);
    expect(await mine.json()).toMatchObject({
      kind: "INDIVIDUAL",
      strengthAxis: "TECH_DATA",
      neededAxis: null,
      secondaryAxis: "BUSINESS_MODEL",
      filterStatus: "ACCEPTED",
      filterReasons: [],
      sessionStatus: "SCHEDULED",
      roomId: null,
      priorityNextSession: false,
    });

    expect((await cancel(sessionId, student)).status).toBe(204);
    expect((await getMine(sessionId, student)).status).toBe(404);
  });

  it("hủy sau khi hết 2 phút đầu trả 409 DROP_REGISTRATION_CLOSED", async () => {
    const sessionId = await createDropSession({ status: "COLLECTING" });
    const student = await createStudent();
    await register(sessionId, student, individual(), DURING_COLLECTING);

    const response = await cancel(sessionId, student, AFTER_COLLECTING);

    expect(await errorCode(response)).toBe("DROP_REGISTRATION_CLOSED");
  });
});

describe("cửa sổ đăng ký tính theo giờ sau khi có đủ khóa", () => {
  const LOCK_POLL_MS = 50;
  const LOCK_POLL_ATTEMPTS = 100;

  /** Chỉ đổi giờ khi request thực sự bị transaction giữ khóa của ca này chặn. */
  async function waitForLockWaiter(holderPid: number): Promise<void> {
    for (let attempt = 0; attempt < LOCK_POLL_ATTEMPTS; attempt += 1) {
      const [row] = await prisma.$queryRaw<{ waiting: bigint }[]>`
        SELECT count(*) AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock' AND ${holderPid}::int = ANY(pg_blocking_pids(pid))`;
      if (row !== undefined && row.waiting > 0n) return;
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
    }
    throw new Error("Request không chờ khóa như kỳ vọng.");
  }

  it.each([
    ["POST", "INDIVIDUAL"],
    ["PATCH", "INDIVIDUAL"],
    ["DELETE", "INDIVIDUAL"],
    ["POST", "TEAM"],
    ["PATCH", "TEAM"],
  ] as const)(
    "%s %s chờ khóa qua hạn: 409 DROP_REGISTRATION_CLOSED, không ghi gì",
    async (method, kind) => {
      const sessionId = await createDropSession({ status: "COLLECTING" });
      const student = await createStudent();
      const teamId = kind === "TEAM" ? await createTeam(student, [await createStudent()]) : null;
      const axes = teamId ? { neededAxis: "TECH_DATA" } : { strengthAxis: "TECH_DATA" };
      const body = { statement: GOOD_STATEMENT, ...axes };
      const draft = teamId ? { kind, teamId, ...body } : individual();
      if (method !== "POST") {
        expect((await register(sessionId, student, draft, DURING_COLLECTING)).status).toBe(201);
      }
      const where = { sessionId_userId: { sessionId, userId: student.id } };
      const before = await prisma.dropRegistration.findUnique({ where });
      const { startsAt } = await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } });
      const closesAt = startsAt.getTime() + DROP_COLLECTING_MS;
      let current = new Date(closesAt - 1);

      let markLocked!: (pid: number) => void;
      let release!: () => void;
      const locked = new Promise<number>((resolve) => (markLocked = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const holder = prisma.$transaction(
        async (tx) => {
          if (teamId) {
            await lockTeamForUpdate(tx, teamId);
          } else {
            await tx.$queryRaw`SELECT id FROM drop_sessions WHERE id = ${sessionId}::uuid FOR NO KEY UPDATE`;
          }
          const [connection] = await tx.$queryRaw<
            { pid: number }[]
          >`SELECT pg_backend_pid() AS pid`;
          markLocked(connection!.pid);
          await released;
        },
        { timeout: 20_000 },
      );
      const holderPid = await locked;
      const clock = () => current;
      const pending =
        method === "DELETE"
          ? cancel(sessionId, student, clock)
          : method === "PATCH"
            ? update(sessionId, student, { ...body, confirm: true }, clock)
            : register(sessionId, student, { ...draft, confirm: true }, clock);
      try {
        await waitForLockWaiter(holderPid);
        current = new Date(closesAt);
      } finally {
        release();
        await holder;
      }
      const response = await pending;

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("DROP_REGISTRATION_CLOSED");
      expect(await prisma.dropRegistration.findUnique({ where })).toEqual(before);
    },
  );
});

describe("API-45 danh sách phiên", () => {
  const list = (query: string, headers: Record<string, string> = {}) => {
    const GET = apiRoute(
      listDropSessionsEndpoint,
      createListDropSessionsHandler(deps(BEFORE_START)),
    );
    return GET(new Request(`${ORIGIN}/api/v1/drop-sessions?${query}`, { headers }));
  };

  it("khách không thấy đề bài; ẩn phiên thử và phiên của cuộc thi DRAFT", async () => {
    const visible = await createDropSession({ startsAt: new Date("2026-12-21T13:00:00Z") });
    await createDropSession({ startsAt: new Date("2026-12-21T13:05:00Z"), isTrial: true });
    await createDropSession({
      competition: draftCompetitionId,
      startsAt: new Date("2026-12-21T13:00:00Z"),
    });

    const response = await list("from=2026-12-21T00:00:00Z&to=2026-12-22T00:00:00Z");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      expect.objectContaining({ sessionId: visible, prompt: null, myRegistration: null }),
    ]);
  });

  it("người đã đăng nhập thấy đề bài và bản đăng ký của mình", async () => {
    const startsAt = new Date("2026-12-22T13:00:00Z");
    const sessionId = await createDropSession({ startsAt });
    const student = await createStudent();
    await register(sessionId, student, individual(), BEFORE_START);

    const response = await list(
      `competitionId=${competitionId}&from=2026-12-22T00:00:00Z&to=2026-12-23T00:00:00Z`,
      student.headers,
    );

    const [item, ...rest] = (await response.json()) as Array<{
      sessionId: string;
      prompt: string | null;
      myRegistration: { kind: string; filterStatus: string } | null;
    }>;
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ sessionId, prompt: PROMPT });
    expect(item?.myRegistration).toMatchObject({ kind: "INDIVIDUAL", filterStatus: "ACCEPTED" });
  });

  it("cookie hết hạn được coi là khách", async () => {
    const response = await list("from=2026-12-21T00:00:00Z", {
      cookie: `${SESSION_COOKIE}=khong-con-hieu-luc`,
    });

    expect(response.status).toBe(200);
  });
});

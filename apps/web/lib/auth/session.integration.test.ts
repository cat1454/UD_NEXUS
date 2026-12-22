// Test tích hợp T-015 trên PostgreSQL thật: API-04 (xem phiên, mã CSRF), API-05 (đăng xuất), gia hạn trượt
// theo vai trò (D01) và khóa tài khoản thu hồi mọi phiên (QT1). Cần DATABASE_URL.
import { CONSENT_POLICY_VERSION, type ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createCompetition } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { lockAccount } from "./account-lock";
import { createConsentsEndpoint, getSessionEndpoint, logoutEndpoint } from "./endpoints";
import { requireSession } from "./guard";
import { createConsentsHandler, createGetSessionHandler, createLogoutHandler } from "./handlers";
import {
  createSession,
  deriveCsrfToken,
  findActiveSession,
  hashToken,
  revokeSession,
  touchSession,
} from "./session";
import { TEST_NOW, TEST_ORIGIN, testDeps } from "./testing/deps";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let db: TestDatabase;
let prisma: PrismaClient;
let universityId: string;
let clock: Date;

const deps = () => testDeps({ prisma: () => prisma, now: () => clock });
const getSession = () => apiRoute(getSessionEndpoint, createGetSessionHandler(deps()));
const logout = () => apiRoute(logoutEndpoint, createLogoutHandler(deps()));
const consents = () => apiRoute(createConsentsEndpoint, createConsentsHandler(deps()));

const after = (ms: number) => new Date(TEST_NOW.getTime() + ms);

beforeAll(async () => {
  db = await createTestDatabase("it_t015");
  prisma = db.prisma;
  const vku = await prisma.university.create({
    data: { code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
  });
  universityId = vku.id;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

beforeEach(() => {
  clock = TEST_NOW;
});

let userCounter = 0;
async function createUser(
  systemRole: "STUDENT" | "STAFF" | "ADMIN",
  overrides: { accountStatus?: string; withConsent?: boolean } = {},
) {
  userCounter += 1;
  const user = await prisma.user.create({
    data: {
      email: `user${userCounter}@vku.udn.vn`,
      fullName: `Người dùng ${userCounter}`,
      authProvider: "GOOGLE",
      providerSubject: `sub-${userCounter}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId,
      systemRole,
      accountStatus: overrides.accountStatus ?? "ACTIVE",
    },
  });
  if (overrides.withConsent !== false) {
    await prisma.consentRecord.create({
      data: {
        userId: user.id,
        purpose: "CORE_PROCESSING",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: TEST_NOW,
      },
    });
  }
  return user;
}

async function addToOrganizerUnit(userId: string, revokedAt: Date | null = null) {
  const contact = await createUser("STAFF");
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId,
      name: `CLB ${userCounter}`,
      unitType: "CLUB",
      contactUserId: contact.id,
      contactName: contact.fullName,
      contactEmail: contact.email,
    },
  });
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId, role: "LEAD", revokedAt },
  });
}

async function login(userId: string, systemRole: string, now: Date = clock) {
  const { token } = await createSession(prisma, { userId, systemRole, userAgent: "vitest", now });
  return token;
}

function get(token?: string): Request {
  const headers = new Headers();
  if (token !== undefined) headers.set("cookie", `ud_session=${token}`);
  return new Request(`${TEST_ORIGIN}/api/v1/auth/session`, { headers });
}

function post(path: string, token: string | undefined, csrf?: string, body?: unknown): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (token !== undefined) headers.set("cookie", `ud_session=${token}`);
  if (csrf !== undefined) headers.set("x-csrf-token", csrf);
  return new Request(`${TEST_ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function sessionRow(token: string) {
  return prisma.authSession.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
}

async function statusAt(token: string, at: Date): Promise<number> {
  clock = at;
  return (await getSession()(get(token))).status;
}

describe("GET /api/v1/auth/session (API-04)", () => {
  it("trả người dùng, vai trò, phạm vi FULL và mã CSRF dùng được cho request ghi", async () => {
    const user = await createUser("STUDENT", { withConsent: false });
    const token = await login(user.id, "STUDENT");

    const response = await getSession()(get(token));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      user: { id: user.id, email: user.email, fullName: user.fullName, universityId },
      roles: { system: "STUDENT", organizerUnits: [] },
      verificationStatus: "DOMAIN_VERIFIED",
      accountStatus: "ACTIVE",
      sessionScope: "FULL",
      csrfToken: deriveCsrfToken(token),
      expiresAt: after(7 * DAY).toISOString(),
      idleTimeoutMinutes: null,
      consentRequired: true,
    });

    const granted = await consents()(
      post("/api/v1/auth/consents", token, body.csrfToken as string, {
        purposes: ["CORE_PROCESSING"],
        termsVersion: CONSENT_POLICY_VERSION,
      }),
    );
    expect(granted.status).toBe(201);
    const again = (await (await getSession()(get(token))).json()) as Record<string, unknown>;
    expect(again.consentRequired).toBe(false);
  });

  it("liệt kê vai trò BTC theo đơn vị chưa thu hồi", async () => {
    const staff = await createUser("STAFF");
    const unit = await prisma.organizerUnit.create({
      data: {
        universityId,
        name: "CLB Khởi nghiệp",
        unitType: "CLUB",
        contactUserId: staff.id,
        contactName: staff.fullName,
        contactEmail: staff.email,
      },
    });
    const oldUnit = await prisma.organizerUnit.create({
      data: {
        universityId,
        name: "Đoàn khoa cũ",
        unitType: "YOUTH_UNION",
        contactUserId: staff.id,
        contactName: staff.fullName,
        contactEmail: staff.email,
      },
    });
    await prisma.organizerMember.createMany({
      data: [
        { organizerUnitId: unit.id, userId: staff.id, role: "LEAD" },
        {
          organizerUnitId: oldUnit.id,
          userId: staff.id,
          role: "COLLABORATOR",
          revokedAt: TEST_NOW,
        },
      ],
    });
    const token = await login(staff.id, "STAFF");

    const body = (await (await getSession()(get(token))).json()) as Record<string, unknown>;
    expect(body.roles).toEqual({
      system: "STAFF",
      organizerUnits: [{ organizerUnitId: unit.id, role: "LEAD" }],
    });
    expect(body.idleTimeoutMinutes).toBe(30);
  });

  it("không có cookie hoặc cookie lạ trả 401 UNAUTHENTICATED", async () => {
    for (const request of [get(), get("khong-ton-tai")]) {
      const response = await getSession()(request);
      expect(response.status).toBe(401);
      expect(((await response.json()) as ErrorBody).errorCode).toBe("UNAUTHENTICATED");
    }
  });
});

describe("gia hạn trượt theo vai trò (D01)", () => {
  it.each(["ADMIN", "STAFF"] as const)(
    "%s không hoạt động đủ 30 phút thì tự đăng xuất (401)",
    async (role) => {
      const user = await createUser(role);
      const token = await login(user.id, role);

      expect(await statusAt(token, after(29 * MINUTE + 59_000))).toBe(200);
      // Lần gọi trên dời hạn tới 29:59 + 30 phút; im lặng đủ 30 phút từ đó thì hết phiên.
      expect(await statusAt(token, after(59 * MINUTE + 59_000))).toBe(401);
    },
  );

  it("Admin không hoạt động ngay từ đầu: đúng phút 30 là 401", async () => {
    const user = await createUser("ADMIN");
    const token = await login(user.id, "ADMIN");
    expect(await statusAt(token, after(30 * MINUTE))).toBe(401);
  });

  it("Admin hoạt động đều mỗi 25 phút vẫn giữ phiên, nhưng không quá 12 giờ", async () => {
    const user = await createUser("ADMIN");
    const token = await login(user.id, "ADMIN");
    for (let minute = 25; minute < 12 * 60; minute += 25) {
      expect(await statusAt(token, after(minute * MINUTE))).toBe(200);
    }
    expect(await statusAt(token, after(12 * HOUR))).toBe(401);
  });

  it("sinh viên: gia hạn trượt 7 ngày, im lặng đủ 7 ngày thì 401", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    expect(await statusAt(token, after(6 * DAY))).toBe(200);
    expect((await sessionRow(token)).expiresAt).toEqual(after(13 * DAY));
    expect(await statusAt(token, after(12 * DAY))).toBe(200);
    expect(await statusAt(token, after(19 * DAY))).toBe(401);
  });

  it("sinh viên hoạt động liên tục vẫn phải đăng nhập lại sau 30 ngày", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    for (let day = 6; day < 30; day += 6) {
      expect(await statusAt(token, after(day * DAY))).toBe(200);
    }
    expect(await statusAt(token, after(30 * DAY))).toBe(401);
  });

  it("sinh viên là BTC (organizer_members chưa thu hồi) nhận mức 30 phút, tối đa 12 giờ", async () => {
    const student = await createUser("STUDENT");
    await addToOrganizerUnit(student.id);
    const token = await login(student.id, "STUDENT");

    const row = await sessionRow(token);
    expect(row.idleTimeoutMinutes).toBe(30);
    expect(row.absoluteExpiresAt).toEqual(after(12 * HOUR));
    expect(await statusAt(token, after(30 * MINUTE))).toBe(401);
  });

  it("người chỉ thuộc BTC của một cuộc thi cũng nhận mức 30 phút, tối đa 12 giờ (T-435)", async () => {
    const [member, former] = [await createUser("STUDENT"), await createUser("STUDENT")];
    const competition = await createCompetition(prisma);
    await prisma.competitionOrganizer.createMany({
      data: [
        { competitionId: competition.id, userId: member.id, role: "COLLABORATOR" },
        { competitionId: competition.id, userId: former.id, role: "LEAD", revokedAt: TEST_NOW },
      ],
    });
    const token = await login(member.id, "STUDENT");
    const row = await sessionRow(token);
    expect(row.idleTimeoutMinutes).toBe(30);
    expect(row.absoluteExpiresAt).toEqual(after(12 * HOUR));
    const formerToken = await login(former.id, "STUDENT");
    expect((await sessionRow(formerToken)).idleTimeoutMinutes).toBeNull();
  });

  it("quyền BTC đã thu hồi không làm phiên chặt hơn", async () => {
    const student = await createUser("STUDENT");
    await addToOrganizerUnit(student.id, TEST_NOW);
    const token = await login(student.id, "STUDENT");
    expect((await sessionRow(token)).idleTimeoutMinutes).toBeNull();
  });

  it("phiên sinh viên đang mở bị siết về 30 phút / 12 giờ khi người dùng vừa thành BTC", async () => {
    const student = await createUser("STUDENT");
    const token = await login(student.id, "STUDENT");
    await addToOrganizerUnit(student.id);

    // Request kế tiếp (đã quá 60 giây từ lần ghi trước) siết phiên thay vì gia hạn 7 ngày.
    expect(await statusAt(token, after(2 * DAY))).toBe(200);
    const row = await sessionRow(token);
    expect(row.idleTimeoutMinutes).toBe(30);
    expect(row.expiresAt).toEqual(after(2 * DAY + 30 * MINUTE));
    expect(row.absoluteExpiresAt).toEqual(after(2 * DAY + 12 * HOUR));

    const body = (await (await getSession()(get(token))).json()) as Record<string, unknown>;
    expect(body.idleTimeoutMinutes).toBe(30);
    expect(await statusAt(token, after(2 * DAY + 61 * MINUTE))).toBe(401);
  });

  it("phiên sinh viên đang mở bị siết khi người dùng được nâng lên STAFF", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    await prisma.user.update({ where: { id: user.id }, data: { systemRole: "STAFF" } });

    expect(await statusAt(token, after(HOUR))).toBe(200);
    expect((await sessionRow(token)).idleTimeoutMinutes).toBe(30);
    expect(await statusAt(token, after(HOUR + 30 * MINUTE))).toBe(401);
  });

  it("hai request cách nhau dưới 60 giây chỉ ghi gia hạn một lần", async () => {
    const user = await createUser("ADMIN");
    const token = await login(user.id, "ADMIN");
    await statusAt(token, after(5 * MINUTE));
    const first = await sessionRow(token);
    await statusAt(token, after(5 * MINUTE + 30_000));
    const second = await sessionRow(token);
    expect(first.lastSeenAt).toEqual(after(5 * MINUTE));
    expect(second.lastSeenAt).toEqual(first.lastSeenAt);
    expect(second.expiresAt).toEqual(after(35 * MINUTE));
  });

  it("phiên bị thu hồi giữa lúc đọc và lúc gia hạn thì không được gia hạn (trả null)", async () => {
    const user = await createUser("ADMIN");
    const token = await login(user.id, "ADMIN");
    clock = after(5 * MINUTE);
    const found = await findActiveSession(prisma, token, clock);
    expect(found).not.toBeNull();
    await revokeSession(prisma, found!.id, "LOGOUT", clock);

    expect(await touchSession(prisma, found!, clock)).toBeNull();
    expect((await sessionRow(token)).expiresAt).toEqual(after(30 * MINUTE));
  });
});

describe("gia hạn song song (review Codex PR #206)", () => {
  it("request đọc trước nhưng ghi sau không rút ngắn hạn mà request mới hơn đã gia hạn", async () => {
    const user = await createUser("ADMIN");
    const token = await login(user.id, "ADMIN");
    // Hai request cùng đọc phiên trước khi bên nào ghi.
    const early = await findActiveSession(prisma, token, after(5 * MINUTE));
    const late = await findActiveSession(prisma, token, after(20 * MINUTE));
    expect(early).not.toBeNull();
    expect(late).not.toBeNull();

    // Request muộn hơn ghi trước, rồi request sớm hơn mới ghi.
    expect(await touchSession(prisma, late!, after(20 * MINUTE))).not.toBeNull();
    const stale = await touchSession(prisma, early!, after(5 * MINUTE));

    expect(stale).not.toBeNull();
    expect(stale!.expiresAt).toEqual(after(50 * MINUTE));
    const row = await sessionRow(token);
    expect(row.lastSeenAt).toEqual(after(20 * MINUTE));
    expect(row.expiresAt).toEqual(after(50 * MINUTE));
    // Hạn không bị kéo về phút 35: phút 40 vẫn còn phiên.
    expect(await statusAt(token, after(40 * MINUTE))).toBe(200);
  });
});

describe("POST /api/v1/auth/logout (API-05)", () => {
  it("thu hồi phiên hiện tại, xóa cookie và trả 204; phiên ở thiết bị khác vẫn dùng được", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    const otherDevice = await login(user.id, "STUDENT");

    const response = await logout()(post("/api/v1/auth/logout", token, deriveCsrfToken(token)));
    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toEqual([
      "ud_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    ]);
    const row = await sessionRow(token);
    expect(row.revokedAt).toEqual(TEST_NOW);
    expect(row.revokedReason).toBe("LOGOUT");

    expect((await getSession()(get(token))).status).toBe(401);
    expect((await getSession()(get(otherDevice))).status).toBe(200);
  });

  it("thiếu hoặc sai X-CSRF-Token trả 403 CSRF_INVALID và không thu hồi phiên", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    for (const csrf of [undefined, "sai", deriveCsrfToken("token-khac")]) {
      const response = await logout()(post("/api/v1/auth/logout", token, csrf));
      expect(response.status).toBe(403);
      expect(((await response.json()) as ErrorBody).errorCode).toBe("CSRF_INVALID");
    }
    expect((await sessionRow(token)).revokedAt).toBeNull();
  });

  it("chưa đăng nhập hoặc phiên đã đăng xuất trả 401", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    const csrf = deriveCsrfToken(token);
    expect((await logout()(post("/api/v1/auth/logout", token, csrf))).status).toBe(204);
    expect((await logout()(post("/api/v1/auth/logout", token, csrf))).status).toBe(401);
    expect((await logout()(post("/api/v1/auth/logout", undefined, csrf))).status).toBe(401);
  });

  it("phiên đã hết hạn hoặc đã thu hồi: 401 nhưng vẫn xóa cookie ud_session", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    clock = after(8 * DAY);

    const response = await logout()(post("/api/v1/auth/logout", token));
    expect(response.status).toBe(401);
    expect(((await response.json()) as ErrorBody).errorCode).toBe("UNAUTHENTICATED");
    expect(response.headers.getSetCookie()).toEqual([
      "ud_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    ]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-correlation-id")).not.toBeNull();
  });
});

describe("requireSession · thứ tự kiểm tài khoản và CSRF", () => {
  it.each([
    [{}, "CSRF_INVALID"],
    [{ requireActive: true }, "ACCOUNT_SUSPENDED"],
  ] as const)("SUSPENDED thiếu CSRF với tùy chọn %j trả %s", async (options, errorCode) => {
    const user = await createUser("STUDENT", { accountStatus: "SUSPENDED" });
    const request = post("/api/v1/research-projects", await login(user.id, user.systemRole));
    await expect(requireSession(prisma, request, clock, options)).rejects.toMatchObject({
      statusCode: 403,
      errorCode,
    });
  });

  it("allowSuspended cho phép phiên hạn chế có CSRF hợp lệ", async () => {
    const user = await createUser("STUDENT", { accountStatus: "SUSPENDED" });
    const token = await login(user.id, user.systemRole);
    const request = post("/api/v1/auth/logout", token, deriveCsrfToken(token));
    const session = await requireSession(prisma, request, clock, { allowSuspended: true });
    expect(session.user.id).toBe(user.id);
  });
});

describe("khóa tài khoản thu hồi mọi phiên (QT1)", () => {
  it("đặt SUSPENDED và thu hồi ngay mọi phiên đang mở; phiên đã đăng xuất giữ lý do cũ", async () => {
    const user = await createUser("STAFF");
    const laptop = await login(user.id, "STAFF");
    const phone = await login(user.id, "STAFF");
    const loggedOut = await login(user.id, "STAFF");
    await logout()(post("/api/v1/auth/logout", loggedOut, deriveCsrfToken(loggedOut)));
    expect(await statusAt(laptop, after(MINUTE))).toBe(200);

    clock = after(2 * MINUTE);
    const result = await lockAccount(prisma, user.id, clock);

    expect(result).toEqual({ userId: user.id, revokedSessions: 2 });
    const status = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(status.accountStatus).toBe("SUSPENDED");
    for (const token of [laptop, phone]) {
      const row = await sessionRow(token);
      expect(row.revokedReason).toBe("ACCOUNT_LOCKED");
      expect(row.revokedAt).toEqual(clock);
      expect((await getSession()(get(token))).status).toBe(401);
    }
    expect((await sessionRow(loggedOut)).revokedReason).toBe("LOGOUT");
  });

  it("đăng nhập lại sau khi bị khóa chỉ nhận phiên SUSPENDED_APPEAL_ONLY", async () => {
    const user = await createUser("STUDENT");
    await lockAccount(prisma, user.id, clock);
    const token = await login(user.id, "STUDENT");

    const body = (await (await getSession()(get(token))).json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      accountStatus: "SUSPENDED",
      sessionScope: "SUSPENDED_APPEAL_ONLY",
      consentRequired: false,
    });

    const csrf = deriveCsrfToken(token);
    const blocked = await consents()(
      post("/api/v1/auth/consents", token, csrf, {
        purposes: ["CORE_PROCESSING"],
        termsVersion: CONSENT_POLICY_VERSION,
      }),
    );
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");

    expect((await logout()(post("/api/v1/auth/logout", token, csrf))).status).toBe(204);
  });

  it("tài khoản không tồn tại hoặc đã ẩn danh hóa: 404 và không thu hồi gì", async () => {
    const user = await createUser("STUDENT");
    const token = await login(user.id, "STUDENT");
    await prisma.user.update({ where: { id: user.id }, data: { anonymizedAt: TEST_NOW } });

    await expect(lockAccount(prisma, user.id, clock)).rejects.toMatchObject({
      errorCode: "NOT_FOUND",
    });
    await expect(
      lockAccount(prisma, "00000000-0000-7000-8000-000000000000", clock),
    ).rejects.toMatchObject({ errorCode: "NOT_FOUND" });
    expect((await sessionRow(token)).revokedAt).toBeNull();
  });
});

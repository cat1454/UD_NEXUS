// Test tích hợp T-029 trên PostgreSQL thật: hàm bảo vệ phân quyền của Route Handler tra đúng vai trò
// hệ thống và thành viên BTC còn hiệu lực rồi trả 401/403/404 theo N14. Cần DATABASE_URL.
import { ApiError, assertAccess, type AccessRule } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { requireAccess, requireAdminSession, requirePrincipal } from "./guard";
import { createSession } from "./session";
import { TEST_NOW, TEST_ORIGIN } from "./testing/deps";

let db: TestDatabase;
let prisma: PrismaClient;
let universityId: string;
let unitA: string;
let unitB: string;

beforeAll(async () => {
  db = await createTestDatabase("it_t029");
  prisma = db.prisma;
  const vku = await prisma.university.create({
    data: { code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
  });
  universityId = vku.id;
  const contact = await createUser("STAFF");
  unitA = await createUnit(contact.id, "CLB A");
  unitB = await createUnit(contact.id, "CLB B");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

let userCounter = 0;
async function createUser(systemRole: "STUDENT" | "STAFF" | "ADMIN") {
  userCounter += 1;
  return prisma.user.create({
    data: {
      email: `guard${userCounter}@vku.udn.vn`,
      fullName: `Người dùng ${userCounter}`,
      authProvider: "GOOGLE",
      providerSubject: `guard-${userCounter}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId,
      systemRole,
    },
  });
}

async function createUnit(contactUserId: string, name: string) {
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId,
      name,
      unitType: "CLUB",
      contactUserId,
      contactName: "Liên hệ",
      contactEmail: "lienhe@vku.udn.vn",
    },
  });
  return unit.id;
}

/** Người dùng đã đăng nhập; trả request GET mang cookie phiên. */
async function signedIn(
  systemRole: "STUDENT" | "STAFF" | "ADMIN",
  membership?: { unitId: string; role: "LEAD" | "COLLABORATOR"; revokedAt?: Date },
) {
  const user = await createUser(systemRole);
  if (membership !== undefined) {
    await prisma.organizerMember.create({
      data: {
        organizerUnitId: membership.unitId,
        userId: user.id,
        role: membership.role,
        revokedAt: membership.revokedAt ?? null,
      },
    });
  }
  const { token } = await createSession(prisma, {
    userId: user.id,
    systemRole,
    userAgent: "vitest",
    now: TEST_NOW,
  });
  return new Request(`${TEST_ORIGIN}/api/v1/organizer-units/x`, {
    headers: { cookie: `ud_session=${token}` },
  });
}

async function errorCodeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error.errorCode;
    throw error;
  }
  return "ALLOW";
}

const leadOf = (unitId: string): AccessRule => ({
  scope: "organizerUnit",
  organizerUnitId: unitId,
  roles: ["LEAD"],
});
const membersOf = (unitId: string): AccessRule => ({
  scope: "organizerUnit",
  organizerUnitId: unitId,
  roles: ["LEAD", "COLLABORATOR"],
});

describe("requireAccess: vai trò BTC theo đơn vị (N14, QT2)", () => {
  it("Chủ trì vào được, kèm phiên và vai trò hiện tại", async () => {
    const request = await signedIn("STUDENT", { unitId: unitA, role: "LEAD" });
    const { session, principal } = await requireAccess(prisma, request, TEST_NOW, leadOf(unitA));
    expect(principal.userId).toBe(session.user.id);
    expect(principal.grants.organizerUnits).toEqual([{ organizerUnitId: unitA, role: "LEAD" }]);
  });

  it("Cộng tác viên nhận 403 với thao tác chỉ dành cho Chủ trì", async () => {
    const request = await signedIn("STAFF", { unitId: unitA, role: "COLLABORATOR" });
    expect(await errorCodeOf(requireAccess(prisma, request, TEST_NOW, leadOf(unitA)))).toBe(
      "FORBIDDEN",
    );
    expect(await errorCodeOf(requireAccess(prisma, request, TEST_NOW, membersOf(unitA)))).toBe(
      "ALLOW",
    );
  });

  it("thành viên đơn vị khác nhận 404", async () => {
    const request = await signedIn("STUDENT", { unitId: unitB, role: "LEAD" });
    expect(await errorCodeOf(requireAccess(prisma, request, TEST_NOW, membersOf(unitA)))).toBe(
      "NOT_FOUND",
    );
  });

  it("quyền BTC đã thu hồi không còn tác dụng", async () => {
    const revokedAt = new Date(TEST_NOW.getTime() - 60_000);
    const request = await signedIn("STUDENT", { unitId: unitA, role: "LEAD", revokedAt });
    expect(await errorCodeOf(requireAccess(prisma, request, TEST_NOW, leadOf(unitA)))).toBe(
      "NOT_FOUND",
    );
  });

  it.each(["STUDENT", "STAFF", "ADMIN"] as const)(
    "%s không thuộc đơn vị nhận 404",
    async (systemRole) => {
      const request = await signedIn(systemRole);
      expect(await errorCodeOf(requireAccess(prisma, request, TEST_NOW, membersOf(unitA)))).toBe(
        "NOT_FOUND",
      );
    },
  );

  it("chưa đăng nhập nhận 401 trước khi xét quyền", async () => {
    const request = new Request(`${TEST_ORIGIN}/api/v1/organizer-units/x`);
    expect(await errorCodeOf(requireAccess(prisma, request, TEST_NOW, leadOf(unitA)))).toBe(
      "UNAUTHENTICATED",
    );
  });
});

describe("requirePrincipal + assertAccess: phạm vi cuộc thi", () => {
  it("BTC của đơn vị chủ quản được phép, BTC đơn vị khác nhận 404", async () => {
    const competition = { id: "0193f000-0000-7000-8000-0000000000c1", organizerUnitId: unitA };
    const rule: AccessRule = { scope: "competition", competition, roles: ["LEAD", "COLLABORATOR"] };

    const insider = await requirePrincipal(
      prisma,
      await signedIn("STUDENT", { unitId: unitA, role: "COLLABORATOR" }),
      TEST_NOW,
    );
    expect(() => assertAccess(insider.principal, rule)).not.toThrow();

    const outsider = await requirePrincipal(
      prisma,
      await signedIn("STUDENT", { unitId: unitB, role: "LEAD" }),
      TEST_NOW,
    );
    expect(() => assertAccess(outsider.principal, rule)).toThrow(
      expect.objectContaining({ errorCode: "NOT_FOUND" }),
    );
  });
});

describe("requireAdminSession", () => {
  it.each([
    ["STUDENT", "FORBIDDEN"],
    ["STAFF", "FORBIDDEN"],
    ["ADMIN", "ALLOW"],
  ] as const)("%s → %s", async (systemRole, expected) => {
    const request = await signedIn(systemRole);
    expect(await errorCodeOf(requireAdminSession(prisma, request, TEST_NOW))).toBe(expected);
  });

  it("vai trò BTC không thay cho ADMIN", async () => {
    const request = await signedIn("STUDENT", { unitId: unitA, role: "LEAD" });
    expect(await errorCodeOf(requireAdminSession(prisma, request, TEST_NOW))).toBe("FORBIDDEN");
  });
});

it("T-112: revocation takes effect on the same signed-in session", async () => {
  const req = await signedIn("STAFF", { unitId: unitA, role: "LEAD" });
  const { principal } = await requireAccess(prisma, req, TEST_NOW, leadOf(unitA));
  await prisma.organizerMember.updateMany({
    where: { userId: principal.userId, organizerUnitId: unitA },
    data: { revokedAt: TEST_NOW },
  });
  expect(await errorCodeOf(requireAccess(prisma, req, TEST_NOW, leadOf(unitA)))).toBe("NOT_FOUND");
});

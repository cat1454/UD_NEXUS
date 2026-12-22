// BTC theo từng cuộc thi (T-435): hàm bảo vệ dùng chung và thành viên đơn vị bị hạ, bị thu hồi.
// Cần DATABASE_URL.
import { CONSENT_POLICY_VERSION, type OrganizerMemberRole } from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { assertCompetitionOrganizer } from "./competition-organizer";
import {
  revokeOrganizerMemberEndpoint,
  updateOrganizerMemberEndpoint,
} from "@/lib/organizer/members/endpoints";
import {
  createRevokeOrganizerMemberHandler,
  createUpdateOrganizerMemberHandler,
} from "@/lib/organizer/members/handlers";

let db: TestDatabase;
let prisma: PrismaClient;
let factories: ReturnType<typeof createTestFactories>;

beforeAll(async () => {
  db = await createTestDatabase("it_competition_access");
  prisma = db.prisma;
  factories = createTestFactories(prisma);
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function setup() {
  const unit = await factories.organizerUnit({ status: "APPROVED" });
  const mine = await factories.competition({ organizerUnitId: unit.id });
  const sibling = await factories.competition({ organizerUnitId: unit.id });
  const [lead, member] = [await factories.user({}), await factories.user({})];
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
  });
  return { unit, mine, sibling, lead, member };
}

/** Quyền đọc trước giao dịch có thể đã cũ; hàm bảo vệ phải đọc lại. */
async function check(
  userId: string,
  competition: { id: string; organizerUnitId: string },
  roles: readonly OrganizerMemberRole[] = ["LEAD", "COLLABORATOR"],
) {
  const grants = await findAccessGrants(prisma, userId);
  const principal = { userId, systemRole: "STUDENT", grants };
  return {
    run: () =>
      prisma.$transaction((tx) =>
        assertCompetitionOrganizer(tx, { principal, competition, roles }),
      ),
  };
}

const assign = (competitionId: string, userId: string, role: OrganizerMemberRole) =>
  prisma.competitionOrganizer.create({ data: { competitionId, userId, role } });

describe("assertCompetitionOrganizer", () => {
  it("Chủ trì đơn vị qua ở mọi cuộc thi của đơn vị dù chưa được giao riêng", async () => {
    const { lead, mine, sibling } = await setup();
    await expect((await check(lead.id, mine, ["LEAD"])).run()).resolves.toBe("LEAD");
    await expect((await check(lead.id, sibling, ["LEAD"])).run()).resolves.toBe("LEAD");
  });

  it("Cộng tác viên đơn vị chỉ vào được cuộc thi được giao, không làm được việc của Chủ trì", async () => {
    const { unit, member, mine, sibling } = await setup();
    await prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: member.id, role: "COLLABORATOR" },
    });
    await assign(mine.id, member.id, "COLLABORATOR");

    await expect((await check(member.id, mine)).run()).resolves.toBe("COLLABORATOR");
    await expect((await check(member.id, mine, ["LEAD"])).run()).rejects.toMatchObject({
      errorCode: "FORBIDDEN",
    });
    await expect((await check(member.id, sibling)).run()).rejects.toMatchObject({
      errorCode: "NOT_FOUND",
    });
  });

  it("quyền bị thu hồi sau khi đọc phiên thì không còn dùng được", async () => {
    const { member, mine } = await setup();
    await assign(mine.id, member.id, "LEAD");
    const stale = await check(member.id, mine);
    await prisma.competitionOrganizer.updateMany({
      where: { userId: member.id },
      data: { revokedAt: new Date() },
    });
    await expect(stale.run()).rejects.toMatchObject({ errorCode: "NOT_FOUND" });
  });
});

describe("thay đổi thành viên đơn vị", () => {
  it("hạ vai trò rồi thu hồi ở đơn vị thì quyền ở từng cuộc thi đổi theo", async () => {
    const { unit, lead, member, mine } = await setup();
    const outside = await factories.competition({});
    await prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: member.id, role: "LEAD" },
    });
    await assign(mine.id, member.id, "LEAD");
    await assign(outside.id, member.id, "LEAD");
    const now = new Date();
    const { token } = await createSession(prisma, {
      userId: lead.id,
      systemRole: "STUDENT",
      userAgent: null,
      now,
    });
    await prisma.consentRecord.create({
      data: {
        userId: lead.id,
        purpose: "CORE_PROCESSING",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: now,
      },
    });
    const deps = { prisma: () => prisma, now: () => now, session: requireSession };
    const send = (method: string, body?: unknown) =>
      new Request("http://localhost/api/v1/organizer/units/members", {
        method,
        headers: {
          cookie: `${SESSION_COOKIE}=${token}`,
          [CSRF_HEADER]: deriveCsrfToken(token),
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const context = { params: Promise.resolve({ unitId: unit.id, userId: member.id }) };
    const roles = async () =>
      new Map(
        (await findAccessGrants(prisma, member.id)).competitionOrganizers.map((grant) => [
          grant.competitionId,
          grant.role,
        ]),
      );

    const demoted = await apiRoute(
      updateOrganizerMemberEndpoint,
      createUpdateOrganizerMemberHandler(deps),
    )(send("PATCH", { role: "COLLABORATOR" }), context);
    expect(demoted.status).toBe(200);
    await expect(roles()).resolves.toEqual(
      new Map([
        [mine.id, "COLLABORATOR"],
        [outside.id, "LEAD"],
      ]),
    );

    const revoked = await apiRoute(
      revokeOrganizerMemberEndpoint,
      createRevokeOrganizerMemberHandler(deps),
    )(send("DELETE"), context);
    expect(revoked.status).toBe(204);
    await expect(roles()).resolves.toEqual(new Map([[outside.id, "LEAD"]]));
  });
});

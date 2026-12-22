// Truy vấn quyền theo phạm vi (T-029) trên PostgreSQL thật: chỉ tính thành viên BTC chưa thu hồi, mọi
// trạng thái duyệt của đơn vị. Cần DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findAccessGrants } from "./access-grants";
import type { PrismaClient } from "./client";
import { createTestDatabase, type TestDatabase } from "./testing";
import { createCompetition } from "./testing/factories";

let db: TestDatabase;
let prisma: PrismaClient;
let universityId: string;
let contactUserId: string;
let userCounter = 0;
let invitationCounter = 0;

async function createUser() {
  userCounter += 1;
  const user = await prisma.user.create({
    data: {
      email: `grant${userCounter}@vku.udn.vn`,
      fullName: `Người dùng ${userCounter}`,
      authProvider: "GOOGLE",
      providerSubject: `grant-${userCounter}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId,
    },
  });
  return user.id;
}

let unitCounter = 0;
async function createUnit(status: string) {
  unitCounter += 1;
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId,
      name: `Đơn vị ${unitCounter}`,
      unitType: "CLUB",
      status,
      // CHECK: NEEDS_INFO, REJECTED bắt buộc có lý do.
      reviewNote: status === "APPROVED" ? null : "Bổ sung minh chứng",
      contactUserId,
      contactName: "Liên hệ",
      contactEmail: "lienhe@vku.udn.vn",
    },
  });
  return unit.id;
}

async function createInvitation(input: {
  readonly kind?: "JUDGE" | "MENTOR";
  readonly invitedById: string;
  readonly competitionId: string;
  readonly acceptedById: string | null;
  readonly status: "PENDING" | "ACCEPTED" | "REVOKED";
}) {
  invitationCounter += 1;
  const kind = input.kind ?? "JUDGE";
  const accepted = input.status !== "PENDING";
  const revoked = input.status === "REVOKED";
  return prisma.invitation.create({
    data: {
      kind,
      competitionId: input.competitionId,
      email: `${kind.toLowerCase()}-invite-${invitationCounter}@example.test`,
      tokenHash: `t092-invitation-${invitationCounter}`.padEnd(64, "0"),
      status: input.status,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      invitedById: input.invitedById,
      acceptedById: accepted ? input.acceptedById : null,
      acceptedAt: accepted ? new Date() : null,
      revokedAt: revoked ? new Date() : null,
      revokedById: revoked ? input.invitedById : null,
    },
  });
}

beforeAll(async () => {
  db = await createTestDatabase("it_access_grants");
  prisma = db.prisma;
  const vku = await prisma.university.create({
    data: { code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
  });
  universityId = vku.id;
  contactUserId = await createUser();
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

describe("findAccessGrants", () => {
  it("người không thuộc đơn vị nào không có quyền theo phạm vi", async () => {
    const userId = await createUser();
    await expect(findAccessGrants(prisma, userId)).resolves.toEqual({
      organizerUnits: [],
      competitionOrganizers: [],
      judgeCompetitionIds: [],
      mentorCompetitionIds: [],
    });
  });

  it("bỏ quyền BTC đã thu hồi, giữ quyền ở đơn vị chưa duyệt", async () => {
    const userId = await createUser();
    const approved = await createUnit("APPROVED");
    const needsInfo = await createUnit("NEEDS_INFO");
    const revoked = await createUnit("APPROVED");
    await prisma.organizerMember.createMany({
      data: [
        { organizerUnitId: approved, userId, role: "LEAD" },
        { organizerUnitId: needsInfo, userId, role: "COLLABORATOR" },
        { organizerUnitId: revoked, userId, role: "LEAD", revokedAt: new Date() },
      ],
    });

    const grants = await findAccessGrants(prisma, userId);
    expect(grants.organizerUnits).toHaveLength(2);
    expect(grants.organizerUnits).toEqual(
      expect.arrayContaining([
        { organizerUnitId: approved, role: "LEAD" },
        { organizerUnitId: needsInfo, role: "COLLABORATOR" },
      ]),
    );
  });

  it("chỉ cấp grant JUDGE từ invitation ACCEPTED của đúng người và competition", async () => {
    const userId = await createUser();
    const otherJudgeId = await createUser();
    const competitionA = await createCompetition(prisma);
    const competitionB = await createCompetition(prisma);

    await createInvitation({
      invitedById: contactUserId,
      competitionId: competitionA.id,
      acceptedById: userId,
      status: "ACCEPTED",
    });
    await createInvitation({
      invitedById: contactUserId,
      competitionId: competitionB.id,
      acceptedById: userId,
      status: "PENDING",
    });
    await createInvitation({
      invitedById: contactUserId,
      competitionId: competitionB.id,
      acceptedById: userId,
      status: "REVOKED",
    });
    await createInvitation({
      invitedById: contactUserId,
      competitionId: competitionB.id,
      acceptedById: otherJudgeId,
      status: "ACCEPTED",
    });

    await expect(findAccessGrants(prisma, userId)).resolves.toEqual({
      organizerUnits: [],
      competitionOrganizers: [],
      judgeCompetitionIds: [competitionA.id],
      mentorCompetitionIds: [],
    });
  });

  it("chỉ cấp grant MENTOR từ invitation ACCEPTED của đúng người và competition (D21)", async () => {
    const userId = await createUser();
    const otherMentorId = await createUser();
    const competitionA = await createCompetition(prisma);
    const competitionB = await createCompetition(prisma);

    await createInvitation({
      kind: "MENTOR",
      invitedById: contactUserId,
      competitionId: competitionA.id,
      acceptedById: userId,
      status: "ACCEPTED",
    });
    await createInvitation({
      kind: "MENTOR",
      invitedById: contactUserId,
      competitionId: competitionB.id,
      acceptedById: userId,
      status: "PENDING",
    });
    await createInvitation({
      kind: "MENTOR",
      invitedById: contactUserId,
      competitionId: competitionB.id,
      acceptedById: userId,
      status: "REVOKED",
    });
    await createInvitation({
      kind: "MENTOR",
      invitedById: contactUserId,
      competitionId: competitionB.id,
      acceptedById: otherMentorId,
      status: "ACCEPTED",
    });

    await expect(findAccessGrants(prisma, userId)).resolves.toEqual({
      organizerUnits: [],
      competitionOrganizers: [],
      judgeCompetitionIds: [],
      mentorCompetitionIds: [competitionA.id],
    });
  });
});

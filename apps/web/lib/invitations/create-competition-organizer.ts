// API-194: mời người vào Ban Tổ Chức của cuộc thi (B10, N14, T-438).
import { createHash, randomBytes } from "node:crypto";

import { ApiError } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import { lockCompetitionForOrganizer } from "@/lib/access/competition-organizer";
import type { ApiHandler } from "@/lib/api/route";
import { requireConsent } from "@/lib/auth/consents";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import type { createCompetitionOrganizerInvitationEndpoint } from "@/lib/organizer/competition-organizers/endpoints";
import { isUniqueViolation } from "@/lib/prisma-errors";

import { createUuidV7 } from "./credentials";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const KIND = "COMPETITION_STAFF";

export interface CreateCompetitionOrganizerInvitationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

async function assertNotOrganizer(
  tx: Prisma.TransactionClient,
  competitionId: string,
  email: string,
): Promise<void> {
  const existing = await tx.competitionOrganizer.findFirst({
    where: {
      competitionId,
      revokedAt: null,
      user: {
        OR: [
          { email: { equals: email, mode: "insensitive" } },
          { schoolEmail: { equals: email, mode: "insensitive" } },
        ],
      },
    },
    select: { userId: true },
  });
  if (existing !== null)
    throw new ApiError("CONFLICT", { hint: "Người này đã ở Ban Tổ Chức của cuộc thi." });
}

/** Lời mời cũ còn chờ bị thay bằng lời mời mới, trừ khi vừa gửi trong 60 giây. */
async function supersedePending(
  tx: Prisma.TransactionClient,
  scope: { competitionId: string; email: string; actorId: string },
  now: Date,
): Promise<void> {
  const pending = await tx.invitation.findFirst({
    where: {
      kind: KIND,
      competitionId: scope.competitionId,
      email: scope.email,
      status: "PENDING",
    },
    select: { id: true, expiresAt: true, createdAt: true },
  });
  if (pending === null) return;
  const isExpired = pending.expiresAt <= now;
  if (!isExpired && now.getTime() - pending.createdAt.getTime() < RESEND_COOLDOWN_MS)
    throw new ApiError("CONFLICT", { hint: "Đã có lời mời gần đây cho địa chỉ email này." });
  await tx.invitation.updateMany({
    where: { id: pending.id, status: "PENDING" },
    data: isExpired
      ? { status: "EXPIRED" }
      : { status: "REVOKED", revokedAt: now, revokedById: scope.actorId },
  });
}

export function createCompetitionOrganizerInvitationHandler(
  deps: CreateCompetitionOrganizerInvitationDeps = { prisma: getPrisma, now: () => new Date() },
): ApiHandler<typeof createCompetitionOrganizerInvitationEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    await requireConsent(prisma, principal.userId);
    const { competitionId } = params;
    try {
      const created = await prisma.$transaction(async (tx) => {
        const competition = await lockCompetitionForOrganizer(tx, principal, competitionId, [
          "LEAD",
        ]);
        if (competition.unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
        const now = deps.now();
        await assertNotOrganizer(tx, competitionId, body.email);
        await supersedePending(
          tx,
          { competitionId, email: body.email, actorId: principal.userId },
          now,
        );

        const invitationId = createUuidV7(now);
        const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
        await tx.invitation.create({
          data: {
            id: invitationId,
            kind: KIND,
            competitionId,
            organizerUnitId: null,
            email: body.email,
            memberRole: body.role,
            // Giá trị giữ chỗ: Worker tạo token thật khi gửi thư nên token không nằm trong Outbox.
            tokenHash: createHash("sha256").update(randomBytes(32)).digest("hex"),
            status: "PENDING",
            expiresAt,
            invitedById: principal.userId,
            createdAt: now,
          },
        });
        await tx.outboxEvent.create({
          data: {
            aggregateType: "INVITATION",
            aggregateId: invitationId,
            eventType: "SEND_COMPETITION_STAFF_INVITATION",
            payload: { invitationId },
            idempotencyKey: `send-competition-staff-invitation:${invitationId}`,
          },
        });
        // Nhật ký chỉ giữ mã lời mời, không chép email.
        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: competition.role,
          action: "COMPETITION_ORGANIZER_INVITED",
          targetType: "INVITATION",
          targetId: invitationId,
          correlationId: toAuditCorrelationId(correlationId),
          afterData: { competitionId, role: body.role },
          createdAt: now,
        });
        return {
          invitationId,
          kind: KIND,
          competitionId,
          role: body.role,
          status: "PENDING",
          deliveryStatus: "PENDING",
          expiresAt: expiresAt.toISOString(),
        };
      });
      return Response.json(created, { status: 201 });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ApiError("CONFLICT");
      throw error;
    }
  };
}

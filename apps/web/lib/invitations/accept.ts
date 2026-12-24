import { createHash } from "node:crypto";
import { ApiError } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";
import { getPrisma } from "@/lib/db";
import {
  assertInviteeIsNotOrganizer,
  assertNotAssignedJudge,
  assertUnitLeadIsNotJudge,
} from "@/lib/access/organizer-judge-separation";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { requireConsent } from "@/lib/auth/consents";
import { isUniqueViolation } from "@/lib/prisma-errors";
import type {
  acceptOrganizerInvitationEndpoint,
  acceptReceivedInvitationEndpoint,
} from "./endpoints";

export interface AcceptInvitationDeps {
  prisma: () => PrismaClient;
  now: () => Date;
  session: (prisma: PrismaClient, request: Request, now: Date) => ReturnType<typeof requireSession>;
}

export const acceptInvitationDeps: AcceptInvitationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

function invitationInvalid(): never {
  throw new ApiError("INVITATION_INVALID");
}

/** Dòng cuộc thi đã khóa trước; thứ tự tiếp theo là đơn vị rồi BTC cuộc thi. */
async function assertCanJoinCompetition(
  tx: Prisma.TransactionClient,
  competitionId: string,
  userId: string,
): Promise<void> {
  const units = await tx.$queryRaw<{ status: string }[]>`
    SELECT u.status FROM organizer_units u
    JOIN competitions c ON c.organizer_unit_id = u.id
    WHERE c.id = ${competitionId}::uuid FOR SHARE OF u`;
  if (units[0]?.status !== "APPROVED") invitationInvalid();
  const active = await tx.competitionOrganizer.findFirst({
    where: { competitionId, userId, revokedAt: null },
    select: { userId: true },
  });
  if (active !== null) invitationInvalid();
  await assertNotAssignedJudge(tx, competitionId, userId);
}

interface JoinCompetitionInput {
  readonly competitionId: string;
  readonly userId: string;
  readonly role: string;
  readonly invitedById: string;
  readonly correlationId: string;
  readonly now: Date;
}

/** Người từng bị thu hồi được mời lại thì dùng lại dòng cũ vì khóa chính là (cuộc thi, người). */
async function joinCompetitionOrganizers(
  tx: Prisma.TransactionClient,
  input: JoinCompetitionInput,
): Promise<void> {
  const { competitionId, userId, role } = input;
  const data = { role, addedById: input.invitedById, revokedAt: null };
  await tx.competitionOrganizer.upsert({
    where: { competitionId_userId: { competitionId, userId } },
    create: { competitionId, userId, ...data },
    update: data,
  });
  await appendAuditLog(tx, {
    actorId: userId,
    actorRole: role,
    action: "COMPETITION_ORGANIZER_JOINED",
    targetType: "COMPETITION_ORGANIZER",
    targetId: userId,
    correlationId: toAuditCorrelationId(input.correlationId),
    afterData: { competitionId, role },
    createdAt: input.now,
  });
}

function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Token trong thư (API-81), hoặc mã lời mời từ trang Lời mời của tôi (API-204). */
type InvitationLookup = { readonly tokenHash: string } | { readonly id: string };

/** Cả hai cách tra đều phải khớp email tài khoản hoặc email trường của người gọi. */
function acceptInvitationBy<P>(
  deps: AcceptInvitationDeps,
  lookupOf: (params: P) => InvitationLookup,
) {
  return async ({
    request,
    params,
    correlationId,
  }: {
    readonly request: Request;
    readonly params: P;
    readonly correlationId: string;
  }): Promise<Response> => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await deps.session(prisma, request, now);
    await requireConsent(prisma, session.user.id);
    const lookup = lookupOf(params);
    const invitationRef = await prisma.invitation.findUnique({
      where: lookup,
      select: { id: true, organizerUnitId: true, competitionId: true, kind: true },
    });
    const organizerUnitId = invitationRef?.organizerUnitId;
    const competitionId = invitationRef?.competitionId;
    if (
      invitationRef === null ||
      (invitationRef.kind === "ORGANIZER_MEMBER" &&
        (organizerUnitId === null || organizerUnitId === undefined)) ||
      (invitationRef.kind !== "ORGANIZER_MEMBER" &&
        (competitionId === null || competitionId === undefined)) ||
      (invitationRef.kind !== "ORGANIZER_MEMBER" &&
        invitationRef.kind !== "COMPETITION_STAFF" &&
        invitationRef.kind !== "JUDGE" &&
        invitationRef.kind !== "MENTOR")
    ) {
      invitationInvalid();
    }

    try {
      await prisma.$transaction(async (tx) => {
        if (invitationRef.kind === "ORGANIZER_MEMBER") {
          const unitRows = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM organizer_units WHERE id = ${organizerUnitId}::uuid FOR UPDATE
          `;
          if (unitRows.length !== 1) invitationInvalid();
        } else {
          const competitionRows = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM competitions WHERE id = ${competitionId}::uuid FOR UPDATE
          `;
          if (competitionRows.length !== 1) invitationInvalid();
        }

        await tx.$queryRaw`
          SELECT id FROM invitations WHERE id = ${invitationRef.id}::uuid FOR UPDATE
        `;
        const invitation = await tx.invitation.findUnique({ where: { id: invitationRef.id } });
        const caller = await tx.user.findUnique({
          where: { id: session.user.id },
          select: { email: true, schoolEmail: true },
        });
        const claimTime = deps.now();
        if (
          invitation === null ||
          ("tokenHash" in lookup && invitation.tokenHash !== lookup.tokenHash) ||
          invitation.kind !== invitationRef.kind ||
          (invitation.kind === "ORGANIZER_MEMBER" &&
            (invitation.organizerUnitId !== organizerUnitId ||
              invitation.competitionId !== null)) ||
          (invitation.kind !== "ORGANIZER_MEMBER" &&
            (invitation.competitionId !== competitionId || invitation.organizerUnitId !== null)) ||
          invitation.status !== "PENDING" ||
          invitation.revokedAt !== null ||
          invitation.expiresAt <= claimTime ||
          (invitation.email !== caller?.email.toLowerCase() &&
            invitation.email !== caller?.schoolEmail?.toLowerCase()) ||
          ((invitation.kind === "ORGANIZER_MEMBER" || invitation.kind === "COMPETITION_STAFF") &&
            invitation.memberRole !== "LEAD" &&
            invitation.memberRole !== "COLLABORATOR")
        ) {
          invitationInvalid();
        }
        const invitedUnitId = invitation.organizerUnitId;
        const memberRole = invitation.memberRole;
        if (invitation.kind === "ORGANIZER_MEMBER") {
          if (invitedUnitId === null || (memberRole !== "LEAD" && memberRole !== "COLLABORATOR")) {
            invitationInvalid();
          }
          const unit = await tx.organizerUnit.findUnique({
            where: { id: invitedUnitId },
            select: { status: true },
          });
          if (unit?.status !== "APPROVED") invitationInvalid();

          await tx.$queryRaw`
            SELECT user_id FROM organizer_members
            WHERE organizer_unit_id = ${invitedUnitId}::uuid
              AND user_id = ${session.user.id}::uuid
            FOR UPDATE
          `;
          const existingMember = await tx.organizerMember.findUnique({
            where: {
              organizerUnitId_userId: {
                organizerUnitId: invitedUnitId,
                userId: session.user.id,
              },
            },
          });
          if (existingMember !== null) invitationInvalid();
          if (memberRole === "LEAD") {
            await assertUnitLeadIsNotJudge(tx, invitedUnitId, session.user.id);
          }
        }

        if (invitation.kind === "COMPETITION_STAFF")
          await assertCanJoinCompetition(tx, invitation.competitionId!, session.user.id);
        if (invitation.kind === "JUDGE")
          await assertInviteeIsNotOrganizer(tx, invitation.competitionId!, session.user.id);

        const claimed = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            tokenHash: invitation.tokenHash,
            status: "PENDING",
            expiresAt: { gt: claimTime },
            revokedAt: null,
          },
          data: { status: "ACCEPTED", acceptedById: session.user.id, acceptedAt: claimTime },
        });
        if (claimed.count !== 1) invitationInvalid();

        if (invitation.kind === "ORGANIZER_MEMBER") {
          if (invitedUnitId === null || (memberRole !== "LEAD" && memberRole !== "COLLABORATOR")) {
            invitationInvalid();
          }
          await tx.organizerMember.create({
            data: {
              organizerUnitId: invitedUnitId,
              userId: session.user.id,
              addedById: invitation.invitedById,
              role: memberRole,
            },
          });
          // Đơn vị do Quản trị ĐHĐN cấp chưa có người đại diện: Chủ trì đầu tiên nhận vai này (ADR-55).
          if (memberRole === "LEAD") {
            await tx.organizerUnit.updateMany({
              where: { id: invitedUnitId, contactUserId: null },
              data: { contactUserId: session.user.id },
            });
          }
        }
        if (invitation.kind === "COMPETITION_STAFF") {
          await joinCompetitionOrganizers(tx, {
            competitionId: invitation.competitionId!,
            userId: session.user.id,
            role: invitation.memberRole!,
            invitedById: invitation.invitedById,
            correlationId,
            now: claimTime,
          });
        }
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (isUniqueViolation(error)) invitationInvalid();
      // Prisma errors can include query values; do not expose them as response details or log causes.
      throw new ApiError("INTERNAL_ERROR");
    }
    return Response.json({ accepted: true });
  };
}

export function createAcceptOrganizerInvitationHandler(
  deps: AcceptInvitationDeps,
): ApiHandler<typeof acceptOrganizerInvitationEndpoint> {
  return acceptInvitationBy(deps, ({ token }: { token: string }) => ({
    tokenHash: hashInvitationToken(token),
  }));
}

export function createAcceptReceivedInvitationHandler(
  deps: AcceptInvitationDeps,
): ApiHandler<typeof acceptReceivedInvitationEndpoint> {
  return acceptInvitationBy(deps, ({ invitationId }: { invitationId: string }) => ({
    id: invitationId,
  }));
}

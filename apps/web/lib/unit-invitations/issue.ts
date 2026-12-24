// Ghi lời mời vào đơn vị tổ chức kèm sự kiện gửi thư trong giao dịch của nơi gọi (API-79, API-205, API-206).
// Đứng riêng khỏi lib/invitations để lib/admin dùng được mà không tạo vòng phụ thuộc.
import { createHash, randomBytes } from "node:crypto";

import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Gửi lại cùng một email sớm hơn mốc này bị chặn, tránh bấm lặp gửi nhiều thư. */
const RESEND_COOLDOWN_MS = 60_000;

export interface OrganizerInvitationInput {
  readonly unitId: string;
  readonly email: string;
  readonly role: "LEAD" | "COLLABORATOR";
  readonly invitedById: string;
  readonly now: Date;
}

export interface PendingInvitation {
  readonly id: string;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

export function assertResendAllowed(pending: PendingInvitation, now: Date): void {
  const isRecent = now.getTime() - pending.createdAt.getTime() < RESEND_COOLDOWN_MS;
  if (pending.expiresAt > now && isRecent)
    throw new ApiError("CONFLICT", {
      message: "Vừa gửi lời mời tới email này.",
      hint: "Đợi một phút rồi gửi lại.",
    });
}

/** Lời mời cũ đã quá hạn thì ghi hết hạn, còn hạn thì thu hồi để chỉ một liên kết dùng được. */
export async function closePendingInvitation(
  tx: Prisma.TransactionClient,
  pending: PendingInvitation,
  closedById: string,
  now: Date,
): Promise<void> {
  await tx.invitation.updateMany({
    where: { id: pending.id, status: "PENDING" },
    data:
      pending.expiresAt <= now
        ? { status: "EXPIRED" }
        : { status: "REVOKED", revokedAt: now, revokedById: closedById },
  });
}

/** Token thật do Worker sinh lúc gửi thư; ở đây chỉ ghi giá trị giữ chỗ. */
export async function issueOrganizerInvitation(
  tx: Prisma.TransactionClient,
  input: OrganizerInvitationInput,
): Promise<{ readonly id: string; readonly expiresAt: Date }> {
  const expiresAt = new Date(input.now.getTime() + INVITATION_TTL_MS);
  const { id } = await tx.invitation.create({
    data: {
      kind: "ORGANIZER_MEMBER",
      organizerUnitId: input.unitId,
      competitionId: null,
      email: input.email,
      memberRole: input.role,
      tokenHash: createHash("sha256").update(randomBytes(32)).digest("hex"),
      status: "PENDING",
      expiresAt,
      invitedById: input.invitedById,
      createdAt: input.now,
    },
    select: { id: true },
  });
  await tx.outboxEvent.create({
    data: {
      aggregateType: "INVITATION",
      aggregateId: id,
      eventType: "SEND_ORGANIZER_INVITATION",
      payload: { invitationId: id },
      idempotencyKey: `send-organizer-invitation:${id}`,
    },
  });
  return { id, expiresAt };
}

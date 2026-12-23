// Lời mời đang chờ của người đang đăng nhập, cho trang Lời mời của tôi (SC-41).
import type { PrismaClient } from "@ud-nexus/db";

const MAX_RECEIVED_INVITATIONS = 50;

export interface ReceivedInvitation {
  readonly id: string;
  readonly kind: "ORGANIZER_MEMBER" | "COMPETITION_STAFF" | "JUDGE" | "MENTOR";
  readonly targetName: string;
  readonly expiresAt: string;
}

export async function listReceivedInvitations(
  prisma: PrismaClient,
  userId: string,
  now: Date,
): Promise<readonly ReceivedInvitation[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, schoolEmail: true },
  });
  if (user === null) return [];
  const emails = [user.email, user.schoolEmail]
    .filter((email) => email !== null)
    .map((email) => email.toLowerCase());
  const rows = await prisma.invitation.findMany({
    where: {
      email: { in: emails },
      status: "PENDING",
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_RECEIVED_INVITATIONS,
    select: {
      id: true,
      kind: true,
      expiresAt: true,
      organizerUnit: { select: { name: true } },
      competition: { select: { title: true } },
    },
  });
  return rows.flatMap(({ id, kind, expiresAt, organizerUnit, competition }) => {
    const targetName = organizerUnit?.name ?? competition?.title;
    if (targetName === undefined) return [];
    return [
      {
        id,
        kind: kind as ReceivedInvitation["kind"],
        targetName,
        expiresAt: expiresAt.toISOString(),
      },
    ];
  });
}

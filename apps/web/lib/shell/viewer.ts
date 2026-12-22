import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

import { findActiveSession, touchSession } from "@/lib/auth/session";

/** Quyền hiển thị do máy chủ xác định; client chỉ dùng để dựng điều hướng. */
export interface Viewer {
  system: string;
  suspended: boolean;
  organizer: boolean;
  judge: boolean;
  mentor: boolean;
  advisor: boolean;
  researchUnit: boolean;
  displayName?: string;
}

// Chỉ chuyển cờ hiển thị sang client, không chuyển token hay danh sách ID theo phạm vi.
export async function loadShellContext(
  prisma: PrismaClient,
  token: string,
  now: Date,
): Promise<{ viewer: Viewer; userId: string } | null> {
  const found = await findActiveSession(prisma, token, now);
  if (!found || found.user.anonymizedAt !== null) return null;
  const session = await touchSession(prisma, found, now);
  if (!session) return null;
  const suspended = session.user.accountStatus === "SUSPENDED";
  const grants = suspended ? null : await findAccessGrants(prisma, session.userId);
  const displayName = session.user.fullName.trim();
  return {
    userId: session.userId,
    viewer: {
      system: session.user.systemRole,
      suspended,
      organizer: !!grants?.organizerUnits.length,
      judge: !!grants?.judgeCompetitionIds.length,
      mentor: !!grants?.mentorCompetitionIds.length,
      // Chờ nguồn quyền theo đề tài (T-152, hợp đồng NCKH §2). Không suy ra từ STAFF hoặc BTC.
      advisor: false,
      researchUnit: false,
      ...(displayName ? { displayName } : {}),
    },
  };
}

// Hồ sơ đơn vị trả cho Quản trị ĐHĐN (API-118 và các API ghi trong nhóm này).
import { pendingUnitAutoApproveAt, unitUniversity } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { UNIT_FILES_SELECT, withUnitFiles } from "@/lib/organizer-units/files";

export const ADMIN_UNIT_SELECT = {
  id: true,
  universityId: true,
  name: true,
  unitType: true,
  contactName: true,
  contactEmail: true,
  evidenceUrl: true,
  ...UNIT_FILES_SELECT,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  createdAt: true,
  submittedAt: true,
  suspendedAt: true,
  suspendedReason: true,
  university: { select: { id: true, code: true, name: true } },
  parent: { select: { id: true, name: true, suspendedAt: true } },
  members: { where: { role: "LEAD", revokedAt: null }, select: { userId: true }, take: 1 },
  invitations: {
    where: { kind: "ORGANIZER_MEMBER", memberRole: "LEAD" },
    select: { email: true, status: true, expiresAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
  },
} as const satisfies Prisma.OrganizerUnitSelect;
type AdminUnitRow = Prisma.OrganizerUnitGetPayload<{ select: typeof ADMIN_UNIT_SELECT }>;

/** Lời mời Chủ trì đang chờ xử lý. Đơn vị đã có Chủ trì thì không còn gì để theo dõi. */
function leadInvitationOf({ members, invitations }: AdminUnitRow, now: Date) {
  const [invitation] = invitations;
  if (members.length > 0 || invitation === undefined) return null;
  const isExpired = invitation.status === "PENDING" && invitation.expiresAt <= now;
  return {
    email: invitation.email,
    status: isExpired ? "EXPIRED" : invitation.status,
    expiresAt: invitation.expiresAt.toISOString(),
  };
}

export function serializeAdminUnit(row: AdminUnitRow, now: Date) {
  const { parent, university, members, invitations: _invitations, ...unit } = row;
  return {
    ...withUnitFiles(unit),
    university: unitUniversity(university),
    parentUnit: parent === null ? null : { id: parent.id, name: parent.name },
    autoApproveAt: pendingUnitAutoApproveAt(row)?.toISOString() ?? null,
    hasLead: members.length > 0,
    leadInvitation: leadInvitationOf(row, now),
    createdAt: unit.createdAt.toISOString(),
    submittedAt: unit.submittedAt.toISOString(),
    reviewedAt: unit.reviewedAt?.toISOString() ?? null,
    suspendedAt: unit.suspendedAt?.toISOString() ?? null,
  };
}

export async function readAdminUnit(tx: Prisma.TransactionClient, unitId: string, now: Date) {
  const row = await tx.organizerUnit.findUniqueOrThrow({
    where: { id: unitId },
    select: ADMIN_UNIT_SELECT,
  });
  return serializeAdminUnit(row, now);
}

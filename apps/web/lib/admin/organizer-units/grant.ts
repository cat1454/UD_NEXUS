// Quản trị ĐHĐN cấp đơn vị và mời Chủ trì đầu tiên (A01, B10, ADR-55, API-205, API-206).
import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import {
  assertResendAllowed,
  closePendingInvitation,
  issueOrganizerInvitation,
} from "@/lib/unit-invitations/issue";
import { isUniqueViolation } from "@/lib/prisma-errors";

import { recordUnitAudit } from "./audit";
import type { AdminOrganizerUnitDeps } from "./deps";
import type { grantOrganizerUnitEndpoint, inviteUnitLeadEndpoint } from "./endpoints";
import { readAdminUnit } from "./view";

type GrantDeps = Pick<AdminOrganizerUnitDeps, "prisma" | "now">;

/** Chỉ mục nào chặn thì báo đúng lý do; không đưa lỗi Prisma chứa dữ liệu hồ sơ ra ngoài. */
function grantError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (!isUniqueViolation(error)) throw new ApiError("INTERNAL_ERROR");
  const isRootTaken = JSON.stringify((error as { meta?: unknown }).meta ?? "").includes(
    "ux_organizer_units_udn_root",
  );
  throw new ApiError(
    "CONFLICT",
    isRootTaken
      ? {
          message: "Đại học Đà Nẵng đã có đơn vị loại này.",
          hint: "Mỗi loại Đoàn Thanh niên, Hội Sinh viên chỉ có một đơn vị cấp ĐHĐN.",
        }
      : {
          message: "Tên đơn vị đã được sử dụng.",
          hint: "Chọn tên khác hoặc kiểm tra danh sách đơn vị.",
        },
  );
}

async function assertUniversityExists(tx: Prisma.TransactionClient, id: string): Promise<void> {
  if ((await tx.university.count({ where: { id } })) === 0)
    throw new ApiError("NOT_FOUND", {
      message: "Không tìm thấy trường thành viên.",
      hint: "Chọn trường trong danh sách.",
    });
}

export function createGrantOrganizerUnitHandler(
  deps: GrantDeps,
): ApiHandler<typeof grantOrganizerUnitEndpoint> {
  return async ({ request, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { user } = await requireAdminSession(prisma, request, now);
    const { name, unitType, leadName, leadEmail, universityId = null } = body;
    try {
      const unit = await prisma.$transaction(async (tx) => {
        if (universityId !== null) await assertUniversityExists(tx, universityId);
        const { id } = await tx.organizerUnit.create({
          data: {
            name,
            unitType,
            universityId,
            status: "APPROVED",
            contactName: leadName,
            contactEmail: leadEmail,
            submittedAt: now,
            reviewedAt: now,
            reviewedById: user.id,
          },
          select: { id: true },
        });
        const invitation = await issueOrganizerInvitation(tx, {
          unitId: id,
          email: leadEmail,
          role: "LEAD",
          invitedById: user.id,
          now,
        });
        await recordUnitAudit(
          tx,
          { actor: user, correlationId, now },
          {
            action: "ORGANIZER_UNIT_GRANTED",
            unitId: id,
            afterData: { name, unitType, universityId, invitationId: invitation.id },
          },
        );
        return readAdminUnit(tx, id, now);
      });
      return Response.json(unit, { status: 201 });
    } catch (error) {
      return grantError(error);
    }
  };
}

/** Khóa đơn vị để hai lượt gửi lại, hoặc gửi lại và nhận lời mời, không chạy xen nhau. */
async function assertUnitWithoutLead(tx: Prisma.TransactionClient, unitId: string): Promise<void> {
  const [unit] = await tx.$queryRaw<{ status: string }[]>`
    SELECT status FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  if (unit === undefined) throw new ApiError("NOT_FOUND");
  if (unit.status !== "APPROVED")
    throw new ApiError("CONFLICT", {
      message: "Chỉ mời Chủ trì cho đơn vị đã duyệt.",
      hint: "Tải lại danh sách để xem trạng thái mới nhất.",
    });
  const leads = await tx.organizerMember.count({
    where: { organizerUnitId: unitId, role: "LEAD", revokedAt: null },
  });
  if (leads > 0)
    throw new ApiError("CONFLICT", {
      message: "Đơn vị đã có Chủ trì.",
      hint: "Chủ trì tự mời thêm thành viên ở trang Thành viên đơn vị.",
    });
}

async function assertNeverMember(
  tx: Prisma.TransactionClient,
  unitId: string,
  email: string,
): Promise<void> {
  const isSameEmail = { equals: email, mode: "insensitive" } as const;
  const count = await tx.organizerMember.count({
    where: {
      organizerUnitId: unitId,
      user: { OR: [{ email: isSameEmail }, { schoolEmail: isSameEmail }] },
    },
  });
  if (count > 0)
    throw new ApiError("CONFLICT", {
      message: "Người này đã từng là thành viên của đơn vị.",
      hint: "Mời một email khác làm Chủ trì.",
    });
}

export function createInviteUnitLeadHandler(
  deps: GrantDeps,
): ApiHandler<typeof inviteUnitLeadEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { user } = await requireAdminSession(prisma, request, now);
    const { unitId } = params;
    const unit = await prisma.$transaction(async (tx) => {
      await assertUnitWithoutLead(tx, unitId);
      await assertNeverMember(tx, unitId, body.leadEmail);
      const pending = await tx.invitation.findMany({
        where: { organizerUnitId: unitId, kind: "ORGANIZER_MEMBER", status: "PENDING" },
        select: { id: true, email: true, expiresAt: true, createdAt: true },
      });
      for (const invitation of pending) {
        if (invitation.email === body.leadEmail) assertResendAllowed(invitation, now);
        await closePendingInvitation(tx, invitation, user.id, now);
      }
      const invitation = await issueOrganizerInvitation(tx, {
        unitId,
        email: body.leadEmail,
        role: "LEAD",
        invitedById: user.id,
        now,
      });
      await tx.organizerUnit.update({
        where: { id: unitId },
        data: { contactName: body.leadName, contactEmail: body.leadEmail },
      });
      await recordUnitAudit(
        tx,
        { actor: user, correlationId, now },
        {
          action: "ORGANIZER_UNIT_LEAD_INVITED",
          unitId,
          afterData: { invitationId: invitation.id },
        },
      );
      return readAdminUnit(tx, unitId, now);
    });
    return Response.json(unit, { status: 201 });
  };
}

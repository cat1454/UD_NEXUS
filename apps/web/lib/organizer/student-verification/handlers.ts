// Bộ xử lý API-105, API-106: BTC tra cứu và xác minh sinh viên dùng email cá nhân
// thuộc các đội của cuộc thi do đơn vị mình tổ chức (B12, QT1, QT2, QT12).
import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  STUDENT_SYSTEM_ROLE,
  assertAccess,
  evaluateOrganizerStudentVerification,
  pageMeta,
  toSkipTake,
  type OrganizerMemberRole,
  type TeamMemberRole,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";

import type { OrganizerStudentVerificationDeps } from "./deps";
import type {
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
} from "./endpoints";

const COMPETITION_SCOPE_SELECT = {
  id: true,
  organizerUnitId: true,
  organizerUnit: {
    select: {
      status: true,
    },
  },
} as const satisfies Prisma.CompetitionSelect;

const UNVERIFIED_MEMBERSHIP_SELECT = {
  id: true,
  teamId: true,
  userId: true,
  role: true,
  joinedAt: true,
  team: {
    select: {
      id: true,
      name: true,
      status: true,
    },
  },
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      systemRole: true,
      studentCode: true,
      verificationStatus: true,
      universityId: true,
      university: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  },
} as const satisfies Prisma.TeamMemberSelect;

type SelectedMembership = Prisma.TeamMemberGetPayload<{
  select: typeof UNVERIFIED_MEMBERSHIP_SELECT;
}>;

export function createListOrganizerUnverifiedStudentsHandler(
  deps: Pick<OrganizerStudentVerificationDeps, "prisma" | "now">,
): ApiHandler<typeof listOrganizerUnverifiedStudentsEndpoint> {
  return async ({ params, query, request }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    const competition = await prisma.competition.findUnique({
      where: { id: params.competitionId },
      select: COMPETITION_SCOPE_SELECT,
    });
    if (competition === null) {
      throw new ApiError("NOT_FOUND");
    }

    assertAccess(principal, {
      scope: "competition",
      competition,
      roles: ORGANIZER_MEMBER_ROLES,
    });
    if (competition.organizerUnit.status !== "APPROVED") {
      throw new ApiError("UNIT_NOT_APPROVED");
    }

    const where: Prisma.TeamMemberWhereInput = {
      competitionId: competition.id,
      leftAt: null,
      team: { status: { not: "WITHDRAWN" } },
      user: {
        systemRole: STUDENT_SYSTEM_ROLE,
        verificationStatus: "UNVERIFIED",
        anonymizedAt: null,
      },
    };
    const { skip, take } = toSkipTake(query);

    const [rows, total] = await prisma.$transaction([
      prisma.teamMember.findMany({
        where,
        select: UNVERIFIED_MEMBERSHIP_SELECT,
        orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
      prisma.teamMember.count({ where }),
    ]);

    return Response.json({
      data: rows.map(serializeUnverifiedCompetitionStudent),
      meta: pageMeta(query, total),
    });
  };
}

export function createVerifyOrganizerStudentHandler(
  deps: OrganizerStudentVerificationDeps,
): ApiHandler<typeof verifyOrganizerStudentEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { principal } = await requirePrincipal(prisma, request, now);

    const result = await prisma.$transaction(async (tx) => {
      const competition = await tx.competition.findUnique({
        where: { id: params.competitionId },
        select: COMPETITION_SCOPE_SELECT,
      });
      if (competition === null) {
        throw new ApiError("NOT_FOUND");
      }

      assertAccess(principal, {
        scope: "competition",
        competition,
        roles: ORGANIZER_MEMBER_ROLES,
      });

      // Xác nhận lại tư cách thành viên BTC còn hiệu lực ngay trong giao dịch ghi (chống TOCTOU khi vừa bị thu hồi).
      const activeOrgMember = await tx.organizerMember.findFirst({
        where: {
          organizerUnitId: competition.organizerUnitId,
          userId: principal.userId,
          revokedAt: null,
        },
        select: { role: true },
      });
      if (activeOrgMember === null || !isOrganizerMemberRole(activeOrgMember.role)) {
        throw new ApiError("NOT_FOUND");
      }
      if (competition.organizerUnit.status !== "APPROVED") {
        throw new ApiError("UNIT_NOT_APPROVED");
      }

      const membership = await tx.teamMember.findFirst({
        where: {
          competitionId: competition.id,
          userId: params.userId,
          leftAt: null,
          team: { status: { not: "WITHDRAWN" } },
          user: { anonymizedAt: null },
        },
        select: UNVERIFIED_MEMBERSHIP_SELECT,
      });
      if (membership === null) {
        throw new ApiError("NOT_FOUND", {
          message: "Không tìm thấy sinh viên thuộc đội đang hoạt động của cuộc thi này.",
          hint: "Tải lại danh sách sinh viên chưa xác minh của cuộc thi.",
        });
      }

      const evaluation = evaluateOrganizerStudentVerification({
        student: {
          userId: membership.user.id,
          systemRole: membership.user.systemRole,
          verificationStatus: membership.user.verificationStatus,
          universityId: membership.user.universityId,
          studentCode: membership.user.studentCode,
        },
        decision: body.decision,
        reason: body.reason,
        verifierId: principal.userId,
        competitionId: competition.id,
        now,
      });

      if (!evaluation.ok) {
        if (evaluation.code === "ALREADY_VERIFIED") {
          throw new ApiError("CONFLICT", {
            message: "Tài khoản sinh viên này đã được xác minh trước đó.",
            hint: "Tải lại danh sách sinh viên chưa xác minh của cuộc thi.",
          });
        }
        if (evaluation.code === "MISSING_DECLARED_STUDENT_IDENTITY") {
          throw new ApiError("CONFLICT", {
            message:
              "Sinh viên chưa khai báo đầy đủ Trường thành viên và Mã số sinh viên nên chưa thể xác minh (QT1).",
            hint: "Yêu cầu sinh viên cập nhật Trường thành viên và MSSV trong Hồ sơ trước.",
          });
        }
        if (evaluation.code === "REASON_REQUIRED_FOR_REJECT") {
          throw new ApiError("VALIDATION_ERROR", {
            details: {
              fields: [
                {
                  location: "body",
                  field: "reason",
                  message: "Bắt buộc nhập lý do khi từ chối xác minh sinh viên.",
                },
              ],
            },
          });
        }
        throw new ApiError("CONFLICT", {
          message: "Chỉ có thể xác minh định danh sinh viên cho tài khoản có vai trò STUDENT.",
        });
      }

      // Cập nhật nguyên tử có điều kiện `verification_status = 'UNVERIFIED'` để tuần tự hóa hai yêu cầu đồng thời.
      const updated = await tx.user.updateMany({
        where: {
          id: membership.user.id,
          verificationStatus: "UNVERIFIED",
          anonymizedAt: null,
        },
        data: {
          verificationStatus: evaluation.nextVerificationStatus,
          verifiedById: evaluation.nextVerifiedById,
          verifiedAt: evaluation.nextVerifiedAt,
        },
      });
      if (updated.count !== 1) {
        throw new ApiError("CONFLICT", {
          message: "Trạng thái xác minh của sinh viên vừa thay đổi bởi thao tác khác.",
          hint: "Tải lại danh sách sinh viên chưa xác minh của cuộc thi.",
        });
      }

      await deps.recordAudit(tx, {
        actorId: principal.userId,
        actorRole: activeOrgMember.role,
        action: evaluation.auditAction,
        targetType: "USER",
        targetId: membership.user.id,
        reason: evaluation.normalizedReason,
        correlationId,
        beforeData: evaluation.beforeData,
        afterData: evaluation.afterData,
      });

      return {
        userId: membership.user.id,
        competitionId: competition.id,
        teamId: membership.teamId,
        decision: body.decision,
        verificationStatus: evaluation.nextVerificationStatus,
        reason: evaluation.normalizedReason,
        universityId: membership.user.universityId,
        university: membership.user.university,
        studentCode: membership.user.studentCode,
        verifiedById: evaluation.nextVerifiedById,
        verifiedAt:
          evaluation.nextVerifiedAt === null ? null : evaluation.nextVerifiedAt.toISOString(),
      };
    });

    return Response.json(result);
  };
}

function isOrganizerMemberRole(role: string): role is OrganizerMemberRole {
  return (ORGANIZER_MEMBER_ROLES as readonly string[]).includes(role);
}

function serializeUnverifiedCompetitionStudent(row: SelectedMembership) {
  return {
    userId: row.user.id,
    fullName: row.user.fullName,
    email: row.user.email,
    studentCode: row.user.studentCode,
    verificationStatus: "UNVERIFIED" as const,
    universityId: row.user.universityId,
    university: row.user.university,
    team: {
      id: row.team.id,
      name: row.team.name,
      status: row.team.status as "RECRUITING" | "ELIGIBLE",
      memberRole: row.role as TeamMemberRole,
      joinedAt: row.joinedAt.toISOString(),
    },
  };
}

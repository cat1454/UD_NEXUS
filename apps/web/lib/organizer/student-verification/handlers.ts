// Bộ xử lý API-105, API-106: BTC tra cứu và xác minh sinh viên dùng email cá nhân
// thuộc các đội của cuộc thi do đơn vị mình tổ chức (B12, QT1, QT2, QT12).
import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  STUDENT_SYSTEM_ROLE,
  assertAccess,
  canCompetitionVerifyStudents,
  decideAccess,
  evaluateOrganizerStudentVerification,
  pageMeta,
  toSkipTake,
  type AccessRule,
  type CompetitionRef,
  type OrganizerMemberRole,
  type Principal,
  type TeamMemberRole,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockUserIdentityForUpdate } from "@/lib/teams/lock";

import type { OrganizerStudentVerificationDeps } from "./deps";
import type {
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
} from "./endpoints";

const COMPETITION_SCOPE_SELECT = {
  id: true,
  status: true,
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
      accountStatus: true,
      studentCode: true,
      verificationStatus: true,
      universityId: true,
      university: {
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
        },
      },
    },
  },
} as const satisfies Prisma.TeamMemberSelect;

type SelectedMembership = Prisma.TeamMemberGetPayload<{
  select: typeof UNVERIFIED_MEMBERSHIP_SELECT;
}>;

interface InvitationLookupClient {
  readonly invitation?: {
    readonly findFirst: (args: {
      where: {
        competitionId: string;
        acceptedById: string;
        status: "ACCEPTED";
        kind: { in: string[] };
      };
      select: { kind: true };
    }) => PromiseLike<{ readonly kind: string } | null>;
  };
}

/**
 * Kiểm tra quyền BTC trên cuộc thi theo N14/QT2.
 * Nếu `findAccessGrants` chưa nạp vai trò Giám khảo/Cố vấn từ bảng `invitations` (chờ T-061/T-092),
 * tra cứu lời mời `JUDGE`/`MENTOR` đã `ACCEPTED` của đúng cuộc thi để trả `403 FORBIDDEN` thay vì `404 NOT_FOUND`.
 */
async function assertOrganizerCompetitionAccess(
  db: InvitationLookupClient,
  principal: Principal,
  competition: CompetitionRef,
): Promise<void> {
  const rule: AccessRule = {
    scope: "competition",
    competition,
    roles: ORGANIZER_MEMBER_ROLES,
  };
  const initialDecision = decideAccess(principal, rule);
  if (initialDecision === "ALLOW") return;
  if (initialDecision === "FORBIDDEN") {
    throw new ApiError("FORBIDDEN");
  }

  const scopedInvitation = await db.invitation?.findFirst({
    where: {
      competitionId: competition.id,
      acceptedById: principal.userId,
      status: "ACCEPTED",
      kind: { in: ["JUDGE", "MENTOR"] },
    },
    select: { kind: true },
  });
  if (scopedInvitation?.kind === "JUDGE" || scopedInvitation?.kind === "MENTOR") {
    const enrichedPrincipal: Principal = {
      ...principal,
      grants: {
        ...principal.grants,
        judgeCompetitionIds:
          scopedInvitation.kind === "JUDGE"
            ? [...principal.grants.judgeCompetitionIds, competition.id]
            : principal.grants.judgeCompetitionIds,
        mentorCompetitionIds:
          scopedInvitation.kind === "MENTOR"
            ? [...principal.grants.mentorCompetitionIds, competition.id]
            : principal.grants.mentorCompetitionIds,
      },
    };
    assertAccess(enrichedPrincipal, rule);
  }

  throw new ApiError("NOT_FOUND");
}

async function lockCompetitionScopeForShare(
  tx: Prisma.TransactionClient,
  competitionId: string,
): Promise<void> {
  await tx.$executeRaw`
    SELECT 1
    FROM competitions c
    JOIN organizer_units u ON u.id = c.organizer_unit_id
    WHERE c.id = ${competitionId}::uuid
    FOR SHARE OF c, u
  `;
}

async function lockOrganizerMemberForShare(
  tx: Prisma.TransactionClient,
  organizerUnitId: string,
  userId: string,
): Promise<void> {
  await tx.$executeRaw`
    SELECT 1
    FROM organizer_members
    WHERE organizer_unit_id = ${organizerUnitId}::uuid
      AND user_id = ${userId}::uuid
      AND revoked_at IS NULL
    FOR SHARE
  `;
}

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

    await assertOrganizerCompetitionAccess(prisma, principal, competition);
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
      // Tuần tự hóa đồng thời với API-08, API-134, completeOidcLogin, lockAccount và các yêu cầu API-106 song song.
      await lockUserIdentityForUpdate(tx, params.userId);

      // Giữ khóa đọc FOR SHARE trên cuộc thi + đơn vị tổ chức để chống TOCTOU khi trạng thái đổi giữa giao dịch.
      await lockCompetitionScopeForShare(tx, params.competitionId);
      const competition = await tx.competition.findUnique({
        where: { id: params.competitionId },
        select: COMPETITION_SCOPE_SELECT,
      });
      if (competition === null) {
        throw new ApiError("NOT_FOUND");
      }

      await assertOrganizerCompetitionAccess(tx, principal, competition);

      // Khóa FOR SHARE và kiểm tra lại tư cách thành viên BTC còn hiệu lực ngay trong giao dịch ghi (chống TOCTOU khi vừa bị thu hồi).
      await lockOrganizerMemberForShare(tx, competition.organizerUnitId, principal.userId);
      const activeOrgMember = await tx.organizerMember.findFirst({
        where: {
          organizerUnitId: competition.organizerUnitId,
          userId: principal.userId,
          revokedAt: null,
        },
        select: { role: true },
      });
      if (activeOrgMember === null || !isOrganizerMemberRole(activeOrgMember.role)) {
        const principalWithoutUnit: Principal = {
          ...principal,
          grants: {
            ...principal.grants,
            organizerUnits: principal.grants.organizerUnits.filter(
              (grant) => grant.organizerUnitId !== competition.organizerUnitId,
            ),
          },
        };
        await assertOrganizerCompetitionAccess(tx, principalWithoutUnit, competition);
        throw new ApiError("NOT_FOUND");
      }

      if (competition.organizerUnit.status !== "APPROVED") {
        throw new ApiError("UNIT_NOT_APPROVED");
      }

      if (!canCompetitionVerifyStudents(competition.status)) {
        throw new ApiError("CONFLICT", {
          message:
            competition.status === "DRAFT"
              ? "Cuộc thi đang ở trạng thái bản nháp (DRAFT) nên chưa thể xác minh định danh sinh viên."
              : "Cuộc thi đã lưu trữ (ARCHIVED) nên không thể tiếp tục xác minh định danh sinh viên.",
          hint:
            competition.status === "DRAFT"
              ? "Phát hành cuộc thi trước khi xác minh sinh viên hoặc nhờ Quản trị viên Đại học Đà Nẵng xác minh."
              : "Liên hệ Quản trị viên Đại học Đà Nẵng để xác minh tài khoản ở cấp hệ thống.",
        });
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
          accountStatus: membership.user.accountStatus,
          verificationStatus: membership.user.verificationStatus,
          universityId: membership.user.universityId,
          universityIsActive: membership.user.university?.isActive ?? null,
          studentCode: membership.user.studentCode,
        },
        decision: body.decision,
        reason: body.reason,
        verifierId: principal.userId,
        competitionId: competition.id,
        now,
      });

      if (!evaluation.ok) {
        if (evaluation.code === "SELF_VERIFICATION_FORBIDDEN") {
          throw new ApiError("FORBIDDEN", {
            message:
              "Thành viên Ban Tổ Chức không được tự đối chiếu xác minh tài khoản của chính mình.",
            hint: "Nhờ thành viên Ban Tổ Chức khác của đơn vị hoặc Quản trị viên Đại học Đà Nẵng thực hiện xác minh.",
          });
        }
        if (evaluation.code === "ALREADY_VERIFIED") {
          throw new ApiError("CONFLICT", {
            message: "Tài khoản sinh viên này đã được xác minh trước đó.",
            hint: "Tải lại danh sách sinh viên chưa xác minh của cuộc thi.",
          });
        }
        if (evaluation.code === "STUDENT_ACCOUNT_SUSPENDED") {
          throw new ApiError("CONFLICT", {
            message: "Tài khoản sinh viên đang bị đình chỉ (SUSPENDED) nên không thể xác minh.",
            hint: "Chờ kết quả xử lý khiếu nại hoặc liên hệ Quản trị viên Đại học Đà Nẵng.",
          });
        }
        if (evaluation.code === "MISSING_DECLARED_STUDENT_IDENTITY") {
          throw new ApiError("CONFLICT", {
            message:
              "Sinh viên chưa khai báo đầy đủ Trường thành viên và Mã số sinh viên nên chưa thể xác minh (QT1).",
            hint: "Yêu cầu sinh viên cập nhật Trường thành viên và MSSV trong Hồ sơ trước.",
          });
        }
        if (evaluation.code === "UNIVERSITY_INACTIVE") {
          throw new ApiError("CONFLICT", {
            message:
              "Trường thành viên mà sinh viên khai báo hiện đã ngừng hoạt động nên không thể xác minh.",
            hint: "Yêu cầu sinh viên cập nhật lại Trường thành viên đang hoạt động trong Hồ sơ.",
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

      // Khi VERIFY: cập nhật nguyên tử kèm ràng buộc phòng thủ lớp 2 trên hồ sơ đã đọc dưới lockUserIdentityForUpdate.
      // Khi REJECT: giữ nguyên dòng `users` ở UNVERIFIED, tránh chạy UPDATE thừa làm tăng updated_at và tạo dead tuple.
      if (body.decision === "VERIFY") {
        const updated = await tx.user.updateMany({
          where: {
            id: membership.user.id,
            systemRole: STUDENT_SYSTEM_ROLE,
            verificationStatus: "UNVERIFIED",
            accountStatus: { not: "SUSPENDED" },
            universityId: membership.user.universityId,
            studentCode: membership.user.studentCode,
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
        createdAt: now,
      });

      return {
        userId: membership.user.id,
        competitionId: competition.id,
        teamId: membership.teamId,
        decision: body.decision,
        verificationStatus: evaluation.nextVerificationStatus,
        reason: evaluation.normalizedReason,
        universityId: membership.user.universityId,
        university: serializeUniversitySummary(membership.user.university),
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

function serializeUniversitySummary(
  university: { readonly id: string; readonly code: string; readonly name: string } | null,
) {
  if (university === null) return null;
  return {
    id: university.id,
    code: university.code,
    name: university.name,
  };
}

function serializeUnverifiedCompetitionStudent(row: SelectedMembership) {
  return {
    userId: row.user.id,
    fullName: row.user.fullName,
    email: row.user.email,
    studentCode: row.user.studentCode,
    verificationStatus: "UNVERIFIED" as const,
    universityId: row.user.universityId,
    university: serializeUniversitySummary(row.user.university),
    team: {
      id: row.team.id,
      name: row.team.name,
      status: row.team.status as "RECRUITING" | "ELIGIBLE",
      memberRole: row.role as TeamMemberRole,
      joinedAt: row.joinedAt.toISOString(),
    },
  };
}

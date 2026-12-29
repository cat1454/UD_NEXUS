// Tải dữ liệu chỉ đọc phía máy chủ cho các trang /teams/* (Server Components).
// Chỉ trả thông tin hiển thị và trạng thái quyền của chính người dùng đã xác thực qua getShellContext()
// (đã kiểm phiên ud_session, anonymizedAt === null, accountStatus !== SUSPENDED và systemRole === STUDENT).
//
// Lưu ý kiến trúc (API-158):
// - Hợp đồng REST cho danh sách đội của tôi là API-158 (GET /api/v1/me/teams), vốn gắn với T-021
//   trong 04-break-tasks.md nhưng chưa có Route Handler trên origin/develop (T-021 đóng ở API-21..23,
//   T-053 chỉ làm API-26/27).
// - Không tự mở rộng phạm vi backend trong T-052; hàm loadMyActiveTeams là cầu nối RSC chỉ đọc tạm thời
//   tái sử dụng hàm thuần từ @ud-nexus/core để tránh trùng lặp quy tắc nghiệp vụ, và sẽ chuyển sang gọi
//   API-158 ngay khi task backend bổ sung endpoint này được merge.
import {
  activeConsentFilter,
  checkTeamEligibility,
  isStudentVerificationRejected,
  type TeamMemberRole,
  type TeamSource,
  type TeamStatus,
} from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";
import {
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
  type CompetitionAppearance,
} from "@/lib/competitions/appearance";
import { competitionBannerUrl } from "@/lib/competitions/banner-url";

import { hasTeamIdentity } from "./team-identity";

export interface StudentIdentityState {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly schoolEmail: string | null;
  readonly verificationStatus: "DOMAIN_VERIFIED" | "UNVERIFIED" | "MANUALLY_VERIFIED";
  readonly hasValidIdentity: boolean;
  /** Quản trị viên đã từ chối xác minh, chưa được xác minh lại: chưa tạo hoặc vào đội được. */
  readonly verificationRejected: boolean;
  readonly hasStudentCodeConsent: boolean;
  readonly university: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  } | null;
}

export interface MyTeamSummaryItem {
  readonly teamId: string;
  readonly name: string;
  readonly status: TeamStatus;
  readonly source: TeamSource;
  readonly myRole: TeamMemberRole;
  readonly competition: {
    readonly id: string;
    readonly slug: string;
    readonly title: string;
    readonly registrationDeadline: string;
    readonly minTeamSize: number;
    readonly maxTeamSize: number;
    readonly minUniversities: number;
    readonly bannerUrl?: string | null;
    readonly appearance?: CompetitionAppearance;
  };
  readonly memberCount: number;
  readonly universityCount: number;
  readonly eligible: boolean;
  readonly universityCodes: readonly string[];
}

export async function loadStudentIdentityState(
  userId: string,
): Promise<StudentIdentityState | null> {
  const prisma = getPrisma();
  const [user, studentCodeConsent] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        schoolEmail: true,
        studentCode: true,
        universityId: true,
        verificationStatus: true,
        adminRejectedVersion: true,
        university: {
          select: { id: true, code: true, name: true },
        },
      },
    }),
    prisma.consentRecord.findFirst({
      where: { userId, ...activeConsentFilter("STUDENT_CODE") },
      select: { id: true },
    }),
  ]);

  if (user === null) return null;

  return {
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    schoolEmail: user.schoolEmail,
    verificationStatus: user.verificationStatus as StudentIdentityState["verificationStatus"],
    hasValidIdentity: hasTeamIdentity(user),
    verificationRejected: isStudentVerificationRejected(user),
    hasStudentCodeConsent: studentCodeConsent !== null,
    university: user.university,
  };
}

export async function loadMyActiveTeams(userId: string): Promise<MyTeamSummaryItem[]> {
  const prisma = getPrisma();
  const memberships = await prisma.teamMember.findMany({
    where: {
      userId,
      leftAt: null,
      team: { status: { not: "WITHDRAWN" } },
    },
    orderBy: [{ joinedAt: "desc" }],
    take: 50,
    select: {
      role: true,
      team: {
        select: {
          id: true,
          name: true,
          status: true,
          source: true,
          competition: {
            select: {
              id: true,
              slug: true,
              title: true,
              registrationDeadline: true,
              minTeamSize: true,
              maxTeamSize: true,
              minUniversities: true,
              bannerFileKey: true,
              ...COMPETITION_APPEARANCE_SELECT,
            },
          },
          members: {
            where: { leftAt: null },
            select: {
              universityId: true,
              university: { select: { code: true } },
            },
          },
        },
      },
    },
  });

  return memberships.map((membership) => {
    const { team } = membership;
    const eligibility = checkTeamEligibility(team.members, team.competition);
    const universityCodes = [...new Set(team.members.map((m) => m.university.code))];
    return {
      teamId: team.id,
      name: team.name,
      status: team.status as TeamStatus,
      source: team.source as TeamSource,
      myRole: membership.role as TeamMemberRole,
      competition: {
        id: team.competition.id,
        slug: team.competition.slug,
        title: team.competition.title,
        registrationDeadline: team.competition.registrationDeadline.toISOString(),
        minTeamSize: team.competition.minTeamSize,
        maxTeamSize: team.competition.maxTeamSize,
        minUniversities: team.competition.minUniversities,
        bannerUrl: competitionBannerUrl(team.competition.slug, team.competition.bannerFileKey),
        appearance: competitionAppearance(team.competition),
      },
      memberCount: eligibility.memberCount,
      universityCount: eligibility.universityCount,
      eligible: eligibility.eligible,
      universityCodes,
    };
  });
}

/** Đếm số tin tuyển thành viên đang mở của cuộc thi (chỉ trả số lượng, giữ riêng tư tên đội cho Khách — T-423). */
export async function countOpenRecruitmentsForCompetition(
  competitionId: string,
  now: Date = new Date(),
): Promise<number> {
  return getPrisma().teamRecruitment.count({
    where: {
      status: "OPEN",
      applyDeadline: { gt: now },
      team: { competitionId, status: { not: "WITHDRAWN" } },
    },
  });
}

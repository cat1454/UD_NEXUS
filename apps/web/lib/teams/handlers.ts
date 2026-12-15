// Bộ xử lý API-21, API-22, API-23: Tạo đội thi, Xem Không gian đội và Tạo lại mã mời (U05, QT1, QT3, T-021).
import {
  ApiError,
  buildTeamInviteLink,
  checkCompetitionAllowsTeamCreation,
  checkTeamEligibility,
  computeInviteExpiresAt,
  formatInviteCode,
  hasValidStudentIdentity,
  pickCurrentRound,
  type SystemRole,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  regenerateTeamInviteCodeEndpoint,
} from "./endpoints";
import type { GeneratedTeamInvite } from "./invite-crypto";
import { lockTeamForUpdate } from "./lock";

const UNIQUE_VIOLATION = "P2002";
const MAX_INVITE_COLLISION_RETRIES = 5;
const STUDENT_ROLE: SystemRole = "STUDENT";

class InviteSelfCollisionError extends Error {
  constructor() {
    super("Mã mời hoặc băm đường dẫn mời trùng với giá trị hiện tại của đội.");
  }
}

export interface TeamsDeps {
  readonly prisma: () => PrismaClient;
  readonly generateInvite: () => GeneratedTeamInvite;
  readonly webOrigin: () => string;
  readonly inviteTtlDays: () => number;
  readonly now: () => Date;
}

const COMPETITION_FOR_CREATE_SELECT = {
  id: true,
  status: true,
  registrationDeadline: true,
  minTeamSize: true,
  maxTeamSize: true,
  minUniversities: true,
  rounds: {
    select: {
      id: true,
      seq: true,
      name: true,
      status: true,
      opensAt: true,
      submissionDeadline: true,
    },
    orderBy: { seq: "asc" as const },
  },
} as const satisfies Prisma.CompetitionSelect;

const TEAM_SPACE_SELECT = {
  id: true,
  name: true,
  status: true,
  source: true,
  neededAxis: true,
  projectSummary: true,
  inviteCode: true,
  inviteLinkTokenHash: true,
  inviteExpiresAt: true,
  competition: {
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      registrationDeadline: true,
      minTeamSize: true,
      maxTeamSize: true,
      minUniversities: true,
      rounds: {
        select: {
          id: true,
          seq: true,
          name: true,
          status: true,
          opensAt: true,
          submissionDeadline: true,
        },
        orderBy: { seq: "asc" as const },
      },
    },
  },
  members: {
    where: { leftAt: null },
    orderBy: [{ joinedAt: "asc" as const }, { id: "asc" as const }],
    select: {
      userId: true,
      role: true,
      universityId: true,
      joinedAt: true,
      user: {
        select: {
          fullName: true,
          verificationStatus: true,
        },
      },
      university: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  },
} as const satisfies Prisma.TeamSelect;

export function createCreateTeamHandler(deps: TeamsDeps): ApiHandler<typeof createTeamEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    if (session.user.systemRole !== STUDENT_ROLE) {
      throw new ApiError("FORBIDDEN", {
        message: "Chỉ tài khoản sinh viên được tạo đội thi.",
        hint: "Đăng nhập bằng tài khoản sinh viên để tạo đội.",
      });
    }

    if (!hasValidStudentIdentity(session.user) || session.user.universityId === null) {
      throw new ApiError("STUDENT_IDENTITY_REQUIRED");
    }
    const creatorUniversityId = session.user.universityId;

    const competition = await prisma.competition.findUnique({
      where: { id: body.competitionId },
      select: COMPETITION_FOR_CREATE_SELECT,
    });
    if (competition === null || competition.status === "DRAFT") {
      throw new ApiError("NOT_FOUND", {
        message: "Không tìm thấy cuộc thi.",
        hint: "Kiểm tra lại mã cuộc thi hoặc chọn từ danh sách cuộc thi đang mở.",
      });
    }

    const windowCheck = checkCompetitionAllowsTeamCreation(competition, competition.rounds, now);
    if (!windowCheck.allowed) {
      const message =
        windowCheck.reason === "REGISTRATION_DEADLINE_PASSED"
          ? "Đã quá hạn đăng ký lập đội của cuộc thi."
          : "Cuộc thi hoặc vòng thi hiện không mở cho phép tạo đội.";
      throw new ApiError("ROUND_NOT_OPEN", { message });
    }

    const eligibility = checkTeamEligibility([{ universityId: creatorUniversityId }], competition);
    const inviteExpiresAt = computeInviteExpiresAt(now, deps.inviteTtlDays());
    const webOrigin = deps.webOrigin();

    for (let attempt = 0; attempt < MAX_INVITE_COLLISION_RETRIES; attempt += 1) {
      const credentials = deps.generateInvite();
      const txState: { step: "team" | "member" } = { step: "team" };

      try {
        const created = await prisma.$transaction(async (tx) => {
          const existingMembership = await tx.teamMember.findFirst({
            where: { competitionId: competition.id, userId: session.userId, leftAt: null },
            select: { id: true },
          });
          if (existingMembership !== null) {
            throw new ApiError("ALREADY_IN_TEAM");
          }

          txState.step = "team";
          const team = await tx.team.create({
            data: {
              competitionId: competition.id,
              name: body.name,
              status: eligibility.status,
              source: "DIRECT",
              inviteCode: credentials.rawCode,
              inviteLinkTokenHash: credentials.tokenHash,
              inviteExpiresAt,
            },
            select: { id: true, status: true, inviteCode: true, inviteExpiresAt: true },
          });

          txState.step = "member";
          await tx.teamMember.create({
            data: {
              teamId: team.id,
              competitionId: competition.id,
              userId: session.userId,
              universityId: creatorUniversityId,
              role: "LEADER",
            },
            select: { id: true },
          });

          return team;
        });

        return Response.json(
          {
            teamId: created.id,
            status: created.status,
            inviteCode: formatInviteCode(created.inviteCode ?? credentials.rawCode),
            inviteLink: buildTeamInviteLink(webOrigin, credentials.rawToken),
            inviteExpiresAt: (created.inviteExpiresAt ?? inviteExpiresAt).toISOString(),
          },
          { status: 201 },
        );
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;

        const kind = classifyTeamUniqueViolation(error);
        if (txState.step === "member" || kind === "MEMBER") {
          throw new ApiError("ALREADY_IN_TEAM", { cause: error });
        }

        if (kind === "INVITE") {
          if (attempt + 1 < MAX_INVITE_COLLISION_RETRIES) continue;
          throw new ApiError("INTERNAL_ERROR", {
            message: "Không thể sinh mã mời duy nhất sau nhiều lần thử.",
            hint: "Thử lại thao tác tạo đội sau giây lát.",
            cause: error,
          });
        }

        if (kind === "NAME") {
          throw new ApiError("CONFLICT", {
            message: "Tên đội đã được sử dụng trong cuộc thi này.",
            hint: "Chọn tên đội khác (không phân biệt chữ hoa, chữ thường).",
            cause: error,
          });
        }

        // Fallback khi adapter CSDL không gắn tên chỉ mục rõ ràng: kiểm tra thành viên trước,
        // rồi tới mã mời/đường dẫn, cuối cùng mới tới trùng tên đội để không phân loại nhầm.
        if (await hasActiveMembership(prisma, competition.id, session.userId)) {
          throw new ApiError("ALREADY_IN_TEAM", { cause: error });
        }

        if (await hasActiveInviteCollision(prisma, credentials.rawCode, credentials.tokenHash)) {
          if (attempt + 1 < MAX_INVITE_COLLISION_RETRIES) continue;
          throw new ApiError("INTERNAL_ERROR", {
            message: "Không thể sinh mã mời duy nhất sau nhiều lần thử.",
            hint: "Thử lại thao tác tạo đội sau giây lát.",
            cause: error,
          });
        }

        if (await hasDuplicateTeamName(prisma, competition.id, body.name)) {
          throw new ApiError("CONFLICT", {
            message: "Tên đội đã được sử dụng trong cuộc thi này.",
            hint: "Chọn tên đội khác (không phân biệt chữ hoa, chữ thường).",
            cause: error,
          });
        }

        throw error;
      }
    }

    throw new ApiError("INTERNAL_ERROR");
  };
}

export function createGetTeamSpaceHandler(
  deps: Pick<TeamsDeps, "prisma" | "now">,
): ApiHandler<typeof getTeamSpaceEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const team = await prisma.team.findUnique({
      where: { id: params.teamId },
      select: TEAM_SPACE_SELECT,
    });

    const myMembership = team?.members.find((member) => member.userId === session.userId);
    if (team === null || myMembership === undefined) {
      throw new ApiError("NOT_FOUND");
    }

    const eligibility = checkTeamEligibility(team.members, team.competition);
    const currentRound = pickCurrentRound(team.competition.rounds);

    // Chỉ Trưởng nhóm thấy mã mời; không bao giờ lộ hash hoặc cố khôi phục raw token.
    // hasInviteLink chỉ true khi còn token hash và lời mời chưa hết hạn (tránh lệch khi Worker chưa dọn hash).
    const invite =
      myMembership.role === "LEADER" && team.inviteCode !== null && team.inviteExpiresAt !== null
        ? (() => {
            const isExpired = team.inviteExpiresAt.getTime() <= now.getTime();
            return {
              code: formatInviteCode(team.inviteCode),
              expiresAt: team.inviteExpiresAt.toISOString(),
              isExpired,
              hasInviteLink: !isExpired && team.inviteLinkTokenHash !== null,
            };
          })()
        : null;

    return Response.json({
      teamId: team.id,
      name: team.name,
      status: team.status,
      source: team.source,
      neededAxis: team.neededAxis,
      projectSummary: team.projectSummary,
      myRole: myMembership.role,
      competition: {
        id: team.competition.id,
        slug: team.competition.slug,
        title: team.competition.title,
        status: team.competition.status,
        registrationDeadline: team.competition.registrationDeadline.toISOString(),
        minTeamSize: team.competition.minTeamSize,
        maxTeamSize: team.competition.maxTeamSize,
        minUniversities: team.competition.minUniversities,
      },
      eligibility,
      currentRound:
        currentRound === null
          ? null
          : {
              id: currentRound.id,
              seq: currentRound.seq,
              name: currentRound.name,
              status: currentRound.status,
              opensAt: currentRound.opensAt.toISOString(),
              submissionDeadline: currentRound.submissionDeadline.toISOString(),
            },
      members: team.members.map((member) => ({
        userId: member.userId,
        fullName: member.user.fullName,
        role: member.role,
        verificationStatus: member.user.verificationStatus,
        university: member.university,
        joinedAt: member.joinedAt.toISOString(),
      })),
      invite,
    });
  };
}

export function createRegenerateTeamInviteCodeHandler(
  deps: TeamsDeps,
): ApiHandler<typeof regenerateTeamInviteCodeEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);

    const inviteExpiresAt = computeInviteExpiresAt(now, deps.inviteTtlDays());
    const webOrigin = deps.webOrigin();

    for (let attempt = 0; attempt < MAX_INVITE_COLLISION_RETRIES; attempt += 1) {
      const credentials = deps.generateInvite();

      try {
        const updated = await prisma.$transaction(async (tx) => {
          // Khóa đội thi ở mức giao dịch bằng helper dùng chung với T-022 để tuần tự hóa xoay vòng mã mời và gia nhập đội.
          await lockTeamForUpdate(tx, params.teamId);

          const team = await tx.team.findUnique({
            where: { id: params.teamId },
            select: {
              id: true,
              status: true,
              inviteCode: true,
              inviteLinkTokenHash: true,
              competition: {
                select: { minTeamSize: true, maxTeamSize: true, minUniversities: true },
              },
              members: {
                where: { leftAt: null },
                select: { userId: true, role: true, universityId: true },
              },
            },
          });

          const myMembership = team?.members.find((member) => member.userId === session.userId);
          if (team === null || myMembership === undefined) {
            throw new ApiError("NOT_FOUND");
          }
          if (myMembership.role !== "LEADER") {
            throw new ApiError("NOT_TEAM_LEADER");
          }
          if (team.status === "WITHDRAWN") {
            throw new ApiError("CONFLICT", {
              message: "Đội đã rút khỏi cuộc thi nên không thể tạo lại mã mời.",
              hint: "Tạo đội mới nếu cuộc thi vẫn còn mở đăng ký.",
            });
          }
          if (!checkTeamEligibility(team.members, team.competition).hasOpenSlot) {
            throw new ApiError("TEAM_FULL");
          }

          // Unique index không chặn UPDATE cùng giá trị trên chính dòng hiện tại,
          // nên phải kiểm tra tường minh để mã mới và băm token mới chắc chắn khác giá trị cũ.
          const sameCode = team.inviteCode !== null && credentials.rawCode === team.inviteCode;
          const sameHash =
            team.inviteLinkTokenHash !== null && credentials.tokenHash === team.inviteLinkTokenHash;
          if (sameCode || sameHash) {
            throw new InviteSelfCollisionError();
          }

          return tx.team.update({
            where: { id: team.id },
            data: {
              inviteCode: credentials.rawCode,
              inviteLinkTokenHash: credentials.tokenHash,
              inviteExpiresAt,
            },
            select: { id: true, inviteCode: true, inviteExpiresAt: true },
          });
        });

        return Response.json(
          {
            teamId: updated.id,
            inviteCode: formatInviteCode(updated.inviteCode ?? credentials.rawCode),
            inviteLink: buildTeamInviteLink(webOrigin, credentials.rawToken),
            inviteExpiresAt: (updated.inviteExpiresAt ?? inviteExpiresAt).toISOString(),
          },
          { status: 201 },
        );
      } catch (error) {
        const isSelfCollision = error instanceof InviteSelfCollisionError;
        const violationKind = isUniqueViolation(error) ? classifyTeamUniqueViolation(error) : null;
        const isInviteUniqueCollision = violationKind === "INVITE" || violationKind === "UNKNOWN";
        if (!isSelfCollision && !isInviteUniqueCollision) throw error;

        if (attempt + 1 < MAX_INVITE_COLLISION_RETRIES) continue;
        throw new ApiError("INTERNAL_ERROR", {
          message: "Không thể sinh mã mời mới duy nhất sau nhiều lần thử.",
          hint: "Thử lại thao tác tạo lại mã mời sau giây lát.",
          cause: error,
        });
      }
    }

    throw new ApiError("INTERNAL_ERROR");
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === UNIQUE_VIOLATION
  );
}

/**
 * Phân loại lỗi trùng khóa duy nhất (`P2002`) theo đúng tên chỉ mục trong migration T-016:
 * - Thành viên: `ux_one_team_per_competition`, `ux_team_members_active`, `ux_team_one_leader`
 * - Mã mời / đường dẫn: `ux_teams_invite_code_active`, `ux_teams_invite_link`
 * - Tên đội: `ux_teams_competition_name`
 */
export function classifyTeamUniqueViolation(
  error: unknown,
): "MEMBER" | "INVITE" | "NAME" | "UNKNOWN" {
  const details = extractErrorSignature(error);
  if (
    details.includes("ux_one_team_per_competition") ||
    details.includes("ux_team_members_active") ||
    details.includes("ux_team_one_leader")
  ) {
    return "MEMBER";
  }
  if (
    details.includes("ux_teams_invite_code_active") ||
    details.includes("ux_teams_invite_link") ||
    details.includes("invite_code") ||
    details.includes("invite_link_token_hash")
  ) {
    return "INVITE";
  }
  if (details.includes("ux_teams_competition_name")) {
    return "NAME";
  }
  return "UNKNOWN";
}

function extractErrorSignature(error: unknown): string {
  const parts: string[] = [];
  if (error instanceof Error) parts.push(error.message);
  if (typeof error === "object" && error !== null && "meta" in error) {
    try {
      parts.push(JSON.stringify((error as { meta?: unknown }).meta));
    } catch {
      // Bỏ qua meta không serialize được.
    }
  }
  return parts.join(" ").toLowerCase();
}

async function hasActiveMembership(
  prisma: PrismaClient,
  competitionId: string,
  userId: string,
): Promise<boolean> {
  const existing = await prisma.teamMember.findFirst({
    where: { competitionId, userId, leftAt: null },
    select: { id: true },
  });
  return existing !== null;
}

async function hasActiveInviteCollision(
  prisma: PrismaClient,
  rawCode: string,
  tokenHash: string,
): Promise<boolean> {
  const existing = await prisma.team.findFirst({
    where: { OR: [{ inviteCode: rawCode }, { inviteLinkTokenHash: tokenHash }] },
    select: { id: true },
  });
  return existing !== null;
}

async function hasDuplicateTeamName(
  prisma: PrismaClient,
  competitionId: string,
  name: string,
): Promise<boolean> {
  const existing = await prisma.team.findFirst({
    where: { competitionId, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  return existing !== null;
}

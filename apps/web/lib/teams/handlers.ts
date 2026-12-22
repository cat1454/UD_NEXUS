// Bộ xử lý API-21..25: Tạo đội, Không gian đội, Tạo lại mã mời (T-021) và Gia nhập đội (T-022).
// API-68 lập đội từ liên hệ Bảng tin ở from-contacts.ts, dùng chung createTeamWithInvite.
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  buildTeamMemberJoinedEvent,
  buildTeamInviteLink,
  checkCompetitionAllowsTeamCreation,
  checkTeamEligibility,
  computeInviteExpiresAt,
  formatInviteCode,
  hasValidStudentIdentity,
  normalizeInviteCode,
  pickCurrentRound,
  type TeamEligibilityStatus,
} from "@ud-nexus/core";
import { enqueueEvent, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { resolveClientIp, type ClientIpSource } from "@/lib/security/client-ip";

import type {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  regenerateTeamInviteCodeEndpoint,
} from "./endpoints";
import { hashInviteLinkToken, type GeneratedTeamInvite } from "./invite-crypto";
import {
  UNKNOWN_CLIENT_IP,
  type TeamInviteRateLimitDecision,
  type TeamInviteRateLimiter,
} from "./invite-rate-limit";
import { lockTeamForUpdate, lockUserIdentityForUpdate } from "./lock";
import { logDiagnostic } from "@/lib/api/telemetry";
import { lockJudgingCompetition } from "@/lib/judging/competition-lock";

const UNIQUE_VIOLATION = "P2002";
const MAX_INVITE_COLLISION_RETRIES = 5;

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

export interface TeamJoinDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly inviteRateLimiter: () => TeamInviteRateLimiter;
  readonly clientIpSource: () => ClientIpSource;
}

export const COMPETITION_FOR_CREATE_SELECT = {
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
  createdFromFeedConnection: { select: { id: true, posterId: true, commenterId: true } },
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

    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE) {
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
    const created = await createTeamWithInvite(
      deps,
      { competitionId: competition.id, name: body.name, userId: session.userId },
      async (tx, invite, progress) => {
        const existingMembership = await tx.teamMember.findFirst({
          where: { competitionId: competition.id, userId: session.userId, leftAt: null },
          select: { id: true },
        });
        if (existingMembership !== null) {
          throw new ApiError("ALREADY_IN_TEAM");
        }

        const team = await tx.team.create({
          data: {
            competitionId: competition.id,
            name: body.name,
            status: eligibility.status,
            source: "DIRECT",
            ...invite,
          },
          select: { id: true, status: true },
        });

        progress.step = "member";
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
      },
    );
    return toCreatedTeamResponse(created);
  };
}

/** Cột mã mời ghi cùng lúc với đội mới. */
export interface NewTeamInviteColumns {
  readonly inviteCode: string;
  readonly inviteLinkTokenHash: string;
  readonly inviteExpiresAt: Date;
}

/** Bước đang ghi, để biết lỗi trùng khóa thuộc đội hay thành viên khi adapter không trả tên chỉ mục. */
export interface CreateTeamProgress {
  step: "team" | "member" | "done";
}

interface CreatedTeam {
  readonly teamId: string;
  readonly status: string;
  readonly inviteCode: string;
  readonly inviteLink: string;
  readonly inviteExpiresAt: Date;
}

/**
 * Chạy giao dịch lập đội kèm mã mời mới; trùng mã thì sinh lại và chạy lại cả giao dịch. Dùng chung cho
 * API-21 và API-68 nên hai đường báo lỗi trùng tên, trùng thành viên như nhau.
 */
export async function createTeamWithInvite(
  deps: TeamsDeps,
  target: { readonly competitionId: string; readonly name: string; readonly userId: string },
  insert: (
    tx: Prisma.TransactionClient,
    invite: NewTeamInviteColumns,
    progress: CreateTeamProgress,
  ) => Promise<{ readonly id: string; readonly status: string }>,
): Promise<CreatedTeam> {
  const prisma = deps.prisma();
  const inviteExpiresAt = computeInviteExpiresAt(deps.now(), deps.inviteTtlDays());
  const webOrigin = deps.webOrigin();

  for (let attempt = 0; attempt < MAX_INVITE_COLLISION_RETRIES; attempt += 1) {
    const credentials = deps.generateInvite();
    const progress: CreateTeamProgress = { step: "team" };

    try {
      const team = await prisma.$transaction((tx) =>
        insert(
          tx,
          {
            inviteCode: credentials.rawCode,
            inviteLinkTokenHash: credentials.tokenHash,
            inviteExpiresAt,
          },
          progress,
        ),
      );
      return {
        teamId: team.id,
        status: team.status,
        inviteCode: formatInviteCode(credentials.rawCode),
        inviteLink: buildTeamInviteLink(webOrigin, credentials.rawToken),
        inviteExpiresAt,
      };
    } catch (error) {
      if (!isUniqueViolation(error) || progress.step === "done") throw error;

      const kind = classifyTeamUniqueViolation(error);
      if (progress.step === "member" || kind === "MEMBER") {
        throw new ApiError("ALREADY_IN_TEAM", { cause: error });
      }

      // Fallback khi adapter CSDL không gắn tên chỉ mục rõ ràng: kiểm tra thành viên trước,
      // rồi tới mã mời/đường dẫn, cuối cùng mới tới trùng tên đội để không phân loại nhầm.
      if (
        kind === "UNKNOWN" &&
        (await hasActiveMembership(prisma, target.competitionId, target.userId))
      ) {
        throw new ApiError("ALREADY_IN_TEAM", { cause: error });
      }
      const isInviteCollision =
        kind === "INVITE" ||
        (kind === "UNKNOWN" &&
          (await hasActiveInviteCollision(prisma, credentials.rawCode, credentials.tokenHash)));
      if (isInviteCollision) {
        if (attempt + 1 < MAX_INVITE_COLLISION_RETRIES) continue;
        throw new ApiError("INTERNAL_ERROR", {
          message: "Không thể sinh mã mời duy nhất sau nhiều lần thử.",
          hint: "Thử lại thao tác tạo đội sau giây lát.",
          cause: error,
        });
      }

      if (
        kind === "NAME" ||
        (await hasDuplicateTeamName(prisma, target.competitionId, target.name))
      ) {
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
}

export function toCreatedTeamResponse(team: CreatedTeam): Response {
  return Response.json(
    { ...team, inviteExpiresAt: team.inviteExpiresAt.toISOString() },
    { status: 201 },
  );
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
      sourceConnectionId: await readableSourceConnectionId(
        prisma,
        team.createdFromFeedConnection ?? null,
        session.userId,
      ),
    });
  };
}

/**
 * Kênh Bảng tin đã sinh ra đội, để Không gian đội mở lại lịch sử trao đổi (N07, T-123). Chỉ hai người
 * trong kênh nhận mã kênh: thành viên vào sau không đọc được cuộc trò chuyện riêng của họ. Cặp đã chặn
 * nhau thì trang kênh trả 404 (API-162) nên không đưa đường dẫn nữa.
 */
async function readableSourceConnectionId(
  prisma: PrismaClient,
  connection: {
    readonly id: string;
    readonly posterId: string;
    readonly commenterId: string;
  } | null,
  userId: string,
): Promise<string | null> {
  if (connection === null) return null;
  const { posterId, commenterId } = connection;
  if (userId !== posterId && userId !== commenterId) return null;
  const block = await prisma.aliasBlock.findFirst({
    where: {
      OR: [
        { blockerId: posterId, blockedUserId: commenterId },
        { blockerId: commenterId, blockedUserId: posterId },
      ],
    },
    select: { id: true },
  });
  return block === null ? connection.id : null;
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

type JoinCredential =
  | { readonly kind: "code"; readonly normalizedCode: string }
  | { readonly kind: "link"; readonly tokenHash: string };

const TEAM_FOR_JOIN_SELECT = {
  id: true,
  competitionId: true,
  status: true,
  inviteCode: true,
  inviteLinkTokenHash: true,
  inviteExpiresAt: true,
  competition: {
    select: {
      status: true,
      registrationDeadline: true,
      minTeamSize: true,
      maxTeamSize: true,
      minUniversities: true,
      rounds: {
        select: {
          seq: true,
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
    select: {
      userId: true,
      role: true,
      universityId: true,
    },
  },
} as const satisfies Prisma.TeamSelect;

export function createJoinTeamByCodeHandler(
  deps: TeamJoinDeps,
): ApiHandler<typeof joinTeamByCodeEndpoint> {
  return async ({ body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireEligibleStudent(prisma, request, now);

    const clientIp = resolveClientIp(request.headers, deps.clientIpSource()) ?? UNKNOWN_CLIENT_IP;
    const limiter = deps.inviteRateLimiter();
    const decision = await reserveInviteAttemptOrAllow(limiter, userId, clientIp, correlationId);
    if (!decision.allowed) {
      throw new ApiError("RATE_LIMITED", {
        details: { retryAfterSeconds: decision.retryAfterSeconds },
      });
    }

    const releaseIfReserved = async () => {
      if (decision.reservationId === null) return;
      await releaseInviteAttemptSafe(
        limiter,
        userId,
        clientIp,
        decision.reservationId,
        correlationId,
      );
    };

    const normalizedCode = normalizeInviteCode(body.inviteCode);
    if (normalizedCode === null) {
      // Giữ lại lượt sai đã đặt chỗ trên Redis.
      throw new ApiError("INVITE_CODE_INVALID");
    }

    let joined: JoinedTeamOutcome;
    try {
      const candidate = await prisma.team.findFirst({
        where: { inviteCode: normalizedCode },
        select: { id: true },
      });
      if (candidate === null) {
        // Mã không tồn tại: giữ lượt sai trên Redis.
        throw new ApiError("INVITE_CODE_INVALID");
      }

      joined = await joinLockedTeam(prisma, {
        teamId: candidate.id,
        userId,
        now: deps.now,
        credential: { kind: "code", normalizedCode },
        correlationId,
      });
    } catch (error) {
      // Chỉ giữ lượt đếm nhập sai đối với INVITE_CODE_INVALID và INVITE_CODE_EXPIRED;
      // các lỗi nghiệp vụ khác trên mã hợp lệ (TEAM_FULL, ALREADY_IN_TEAM, DEADLINE_PASSED) hoặc lỗi CSDL thì hoàn trả chỗ.
      if (!isFailedInviteAttemptError(error)) {
        await releaseIfReserved();
      }
      throw error;
    }

    await releaseIfReserved();

    return Response.json({ teamId: joined.teamId, status: joined.status }, { status: 200 });
  };
}

export function createJoinTeamByLinkHandler(
  deps: Pick<TeamJoinDeps, "prisma" | "now">,
): ApiHandler<typeof joinTeamByLinkEndpoint> {
  return async ({ body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireEligibleStudent(prisma, request, now);

    // Chỉ băm SHA-256 để tra cứu; tuyệt đối không lưu hoặc ghi log raw token.
    const tokenHash = hashInviteLinkToken(body.token);
    const candidate = await prisma.team.findFirst({
      where: { inviteLinkTokenHash: tokenHash },
      select: { id: true },
    });
    if (candidate === null) {
      throw new ApiError("INVITE_CODE_EXPIRED");
    }

    const joined = await joinLockedTeam(prisma, {
      teamId: candidate.id,
      userId,
      now: deps.now,
      credential: { kind: "link", tokenHash },
      correlationId,
    });

    return Response.json({ teamId: joined.teamId, status: joined.status }, { status: 200 });
  };
}

interface JoinedTeamOutcome {
  readonly teamId: string;
  readonly status: TeamEligibilityStatus;
}

async function requireEligibleStudent(
  prisma: PrismaClient,
  request: Request,
  now: Date,
): Promise<{ readonly userId: string }> {
  const session = await requireSession(prisma, request, now);
  if (session.user.systemRole !== STUDENT_SYSTEM_ROLE) {
    throw new ApiError("FORBIDDEN", {
      message: "Chỉ tài khoản sinh viên được tham gia đội thi.",
      hint: "Đăng nhập bằng tài khoản sinh viên để gia nhập đội.",
    });
  }
  if (!hasValidStudentIdentity(session.user) || session.user.universityId === null) {
    throw new ApiError("STUDENT_IDENTITY_REQUIRED");
  }
  return { userId: session.userId };
}

async function joinLockedTeam(
  prisma: PrismaClient,
  input: {
    readonly teamId: string;
    readonly userId: string;
    readonly now: () => Date;
    readonly credential: JoinCredential;
    readonly correlationId: string;
  },
): Promise<JoinedTeamOutcome> {
  try {
    return await prisma.$transaction(async (tx) => {
      const teamScope = await tx.team.findUnique({
        where: { id: input.teamId },
        select: { competitionId: true },
      });
      if (teamScope === null) throw new ApiError("INVITE_CODE_EXPIRED");
      await lockJudgingCompetition(tx, teamScope.competitionId);
      // Khóa tuần tự theo thứ tự cố định competition -> team -> user trước khi đọc đồng hồ và dữ liệu,
      // tránh deadlock đồng thời bảo đảm kiểm tra lại hạn mã mời, hạn đăng ký, credential,
      // định danh QT1 và joinedAt đều dùng đúng thời điểm sau khi nhận đủ cả hai khóa.
      await lockTeamForUpdate(tx, input.teamId);
      await lockUserIdentityForUpdate(tx, input.userId);

      const lockedNow = input.now();

      const team = await tx.team.findUnique({
        where: { id: input.teamId },
        select: TEAM_FOR_JOIN_SELECT,
      });

      if (team === null || team.status === "WITHDRAWN") {
        throw new ApiError("INVITE_CODE_EXPIRED");
      }

      const credentialStillMatches =
        input.credential.kind === "code"
          ? team.inviteCode === input.credential.normalizedCode
          : team.inviteLinkTokenHash === input.credential.tokenHash;
      if (!credentialStillMatches) {
        throw new ApiError("INVITE_CODE_EXPIRED");
      }

      if (team.inviteExpiresAt === null || team.inviteExpiresAt.getTime() <= lockedNow.getTime()) {
        throw new ApiError("INVITE_CODE_EXPIRED");
      }

      const windowCheck = checkCompetitionAllowsTeamCreation(
        team.competition,
        team.competition.rounds,
        lockedNow,
      );
      if (!windowCheck.allowed) {
        throw new ApiError("DEADLINE_PASSED", {
          message:
            windowCheck.reason === "REGISTRATION_DEADLINE_PASSED"
              ? "Đã quá hạn đăng ký thành viên của cuộc thi."
              : "Cuộc thi hoặc vòng thi hiện không mở nhận thành viên mới.",
        });
      }

      const currentUser = await tx.user.findUnique({
        where: { id: input.userId },
        select: {
          systemRole: true,
          accountStatus: true,
          verificationStatus: true,
          universityId: true,
          studentCode: true,
          anonymizedAt: true,
        },
      });
      if (currentUser === null || currentUser.anonymizedAt !== null) {
        throw new ApiError("UNAUTHENTICATED");
      }
      if (currentUser.accountStatus === "SUSPENDED") {
        throw new ApiError("ACCOUNT_SUSPENDED");
      }
      if (currentUser.systemRole !== STUDENT_SYSTEM_ROLE) {
        throw new ApiError("FORBIDDEN", {
          message: "Chỉ tài khoản sinh viên được tham gia đội thi.",
          hint: "Đăng nhập bằng tài khoản sinh viên để gia nhập đội.",
        });
      }
      if (!hasValidStudentIdentity(currentUser) || currentUser.universityId === null) {
        throw new ApiError("STUDENT_IDENTITY_REQUIRED");
      }
      const currentUniversityId = currentUser.universityId;

      const existingMembership = await tx.teamMember.findFirst({
        where: { competitionId: team.competitionId, userId: input.userId, leftAt: null },
        select: { id: true },
      });
      if (existingMembership !== null) {
        throw new ApiError("ALREADY_IN_TEAM");
      }

      const currentEligibility = checkTeamEligibility(team.members, team.competition);
      if (!currentEligibility.hasOpenSlot) {
        throw new ApiError("TEAM_FULL");
      }

      const createdMember = await tx.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: team.competitionId,
          userId: input.userId,
          universityId: currentUniversityId,
          role: "MEMBER",
          joinedAt: lockedNow,
        },
        select: { id: true },
      });

      const updatedEligibility = checkTeamEligibility(
        [...team.members, { universityId: currentUniversityId }],
        team.competition,
      );

      if (team.status !== updatedEligibility.status) {
        await tx.team.update({
          where: { id: team.id },
          data: { status: updatedEligibility.status },
          select: { id: true },
        });
      }

      // Báo Trưởng nhóm qua Worker thông báo (T-044); đội không có Trưởng nhóm thì không có người nhận.
      const leader = team.members.find((member) => member.role === "LEADER");
      if (leader !== undefined) {
        await enqueueEvent(tx, {
          ...buildTeamMemberJoinedEvent({
            teamId: team.id,
            membershipId: createdMember.id,
            leaderUserId: leader.userId,
          }),
          correlationId: input.correlationId,
        });
      }

      return {
        teamId: team.id,
        status: updatedEligibility.status,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const kind = classifyTeamUniqueViolation(error);
      if (kind === "MEMBER" || kind === "UNKNOWN") {
        throw new ApiError("ALREADY_IN_TEAM", { cause: error });
      }
    }
    throw error;
  }
}

function isFailedInviteAttemptError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.errorCode === "INVITE_CODE_INVALID" || error.errorCode === "INVITE_CODE_EXPIRED")
  );
}

async function reserveInviteAttemptOrAllow(
  limiter: TeamInviteRateLimiter,
  userId: string,
  clientIp: string,
  correlationId: string,
): Promise<TeamInviteRateLimitDecision> {
  try {
    return await limiter.reserveAttempt(userId, clientIp);
  } catch (error) {
    // Fail-open theo ADR-28: lỗi Redis không khóa cứng tính năng gia nhập đội; không ghi log IP hay mã mời.
    logDiagnostic(
      "Không kiểm tra được giới hạn tần suất nhập mã mời trên Redis, cho request đi qua",
      { correlationId, error },
    );
    return { allowed: true, reservationId: null };
  }
}

async function releaseInviteAttemptSafe(
  limiter: TeamInviteRateLimiter,
  userId: string,
  clientIp: string,
  reservationId: string,
  correlationId: string,
): Promise<void> {
  try {
    await limiter.releaseAttempt(userId, clientIp, reservationId);
  } catch (error) {
    logDiagnostic("Không hoàn trả được lượt đặt chỗ giới hạn tần suất mã mời trên Redis", {
      correlationId,
      error,
    });
  }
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

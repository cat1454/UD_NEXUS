// Phát triển đề tài thành dự án thi (R09, QT16, QT17, T-161):
// API-146 POST /api/v1/research-projects/{id}/competition-drafts
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  buildDraftTeamName,
  checkCompetitionAllowsTeamCreation,
  hasValidStudentIdentity,
} from "@ud-nexus/core";
import { cancelPendingApplications, type Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";
import { isUniqueViolation } from "@/lib/prisma-errors";
import { requireTeamIdentity, type TeamIdentity } from "@/lib/teams/team-identity";

import type { ResearchDeps } from "./deps";
import { createCompetitionDraftEndpoint } from "./endpoints";
import {
  assertLeadWriteAccess,
  assertSession,
  runResearchTransaction,
  type ResearchLockedUser,
} from "./tx";

const DRAFT_TX_MESSAGES = {
  timeoutMessage: "Giao dịch tạo đội từ đề tài quá hạn.",
  timeoutHint: "Gửi lại yêu cầu. Nếu đội đã được tạo, hệ thống trả về đúng đội đó.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử tạo đội lại.",
} as const;

/** Mỗi vòng tranh chấp có ít nhất một bên thắng, nên vài lần thử là đủ. */
const MAX_UNIQUE_RETRIES = 5;
const NAME_BATCH_SIZE = 50;
const MAX_NAME_ORDINAL = 1_000;

interface LockedClosedProject {
  id: string;
  title: string;
  summary: string;
  status: string;
}

type DraftResult =
  | { readonly created: true; readonly teamId: string }
  | { readonly created: false; readonly teamId: string };

export function createCompetitionDraftRoute(deps: ResearchDeps) {
  return authorizedApiRoute(createCompetitionDraftEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
      throw new ApiError("NOT_FOUND");
    }
    const existing = await prisma.researchProject.findUnique({
      where: { id, leadId: session.userId },
      select: { id: true },
    });
    if (!existing) throw new ApiError("NOT_FOUND");

    return async ({ body }) => {
      const result = await createDraftWithRetry(deps, session, id, body.competitionId);
      return result.created
        ? Response.json(
            { teamId: result.teamId, status: "RECRUITING", source: "RESEARCH" },
            { status: 201 },
          )
        : Response.json({ teamId: result.teamId });
    };
  });
}

/**
 * Đụng khóa duy nhất (tên đội, tư cách thành viên hoặc liên kết) thì PostgreSQL đã hoàn tác cả
 * giao dịch. Chạy lại từ đầu: lần sau đọc được dữ liệu của bên thắng và trả đúng kết quả.
 */
async function createDraftWithRetry(
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  competitionId: string,
): Promise<DraftResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_UNIQUE_RETRIES; attempt += 1) {
    try {
      return await runResearchTransaction(
        deps.prisma(),
        deps,
        session,
        DRAFT_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeCreateDraft(tx, deps, session, projectId, competitionId, markWriteStarted),
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
    }
  }
  throw new ApiError("SERVICE_NOT_READY", {
    message: "Có nhiều đội cùng tên đang được tạo trong cuộc thi này.",
    hint: DRAFT_TX_MESSAGES.busyHint,
    cause: lastError,
  });
}

async function executeCreateDraft(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  competitionId: string,
  markWriteStarted: () => void,
): Promise<DraftResult> {
  // Thứ tự khóa đồng bộ với T-153: danh tính chủ nhiệm → đề tài → users.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<LockedClosedProject[]>`
    SELECT id, title, summary, status
    FROM research_projects
    WHERE id = ${projectId}::uuid AND lead_id = ${session.userId}::uuid
    FOR UPDATE`;
  const [lead] = await tx.$queryRaw<(ResearchLockedUser & TeamIdentity)[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode", admin_rejected_version AS "adminRejectedVersion"
    FROM users
    WHERE id = ${session.userId}::uuid
    FOR SHARE`;

  const checkedAt = await assertSession(tx, session, deps.now);
  assertLeadWriteAccess(lead, true, checkedAt);
  if (!project || !lead?.universityId) throw new ApiError("NOT_FOUND");

  // QT17: trả đội đã có trước khi kiểm điều kiện tạo mới, kể cả khi cuộc thi đã đóng đăng ký.
  const link = await tx.researchCompetitionLink.findFirst({
    where: { projectId: project.id, competitionId, direction: "TO_COMPETITION" },
    select: { teamId: true },
  });
  if (link) return { created: false, teamId: link.teamId };

  requireTeamIdentity(lead);
  await assertProjectAccepted(tx, project);
  await assertCompetitionOpen(tx, competitionId, checkedAt);
  const membership = await tx.teamMember.findFirst({
    where: { competitionId, userId: session.userId, leftAt: null },
    select: { id: true },
  });
  if (membership) throw new ApiError("ALREADY_IN_TEAM");
  const name = await findAvailableTeamName(tx, competitionId, project.title);

  markWriteStarted();
  // QT16: chỉ chép tên và tóm tắt. Trưởng nhóm tạo mã mời ở Không gian đội (API-23).
  const team = await tx.team.create({
    data: {
      competitionId,
      name,
      projectSummary: project.summary,
      status: "RECRUITING",
      source: "RESEARCH",
    },
    select: { id: true },
  });
  await tx.teamMember.create({
    data: {
      teamId: team.id,
      competitionId,
      userId: session.userId,
      universityId: lead.universityId,
      role: "LEADER",
    },
    select: { id: true },
  });
  await cancelPendingApplications(tx, competitionId, [session.userId], checkedAt);
  await tx.researchCompetitionLink.create({
    data: { projectId: project.id, teamId: team.id, competitionId, direction: "TO_COMPETITION" },
    select: { id: true },
  });
  return { created: true, teamId: team.id };
}

async function assertProjectAccepted(
  tx: Prisma.TransactionClient,
  project: LockedClosedProject,
): Promise<void> {
  const accepted =
    project.status === "CLOSED" &&
    (await tx.researchAcceptance.findFirst({
      where: { report: { projectId: project.id }, outcome: "PASS" },
      select: { id: true },
    })) !== null;
  if (!accepted) {
    throw new ApiError("CONFLICT", {
      message: "Đề tài chưa được nghiệm thu đạt nên chưa thể phát triển thành dự án thi.",
      hint: "Chờ đơn vị chủ trì ghi kết quả nghiệm thu đạt rồi thử lại.",
    });
  }
}

async function assertCompetitionOpen(
  tx: Prisma.TransactionClient,
  competitionId: string,
  now: Date,
): Promise<void> {
  const competition = await tx.competition.findUnique({
    where: { id: competitionId },
    select: {
      status: true,
      registrationDeadline: true,
      rounds: { select: { seq: true, status: true, opensAt: true, submissionDeadline: true } },
    },
  });
  if (!competition || competition.status === "DRAFT") {
    throw new ApiError("NOT_FOUND", {
      message: "Không tìm thấy cuộc thi.",
      hint: "Chọn một cuộc thi trong danh sách đang nhận đăng ký.",
    });
  }
  if (!checkCompetitionAllowsTeamCreation(competition, competition.rounds, now).allowed) {
    throw new ApiError("CONFLICT", {
      message: "Cuộc thi không còn nhận đăng ký.",
      hint: "Chọn một cuộc thi khác đang nhận đăng ký.",
    });
  }
}

/** Tìm tên còn trống, so như khóa ux_teams_competition_name (không phân biệt hoa thường). */
async function findAvailableTeamName(
  tx: Prisma.TransactionClient,
  competitionId: string,
  title: string,
): Promise<string> {
  for (let first = 1; first <= MAX_NAME_ORDINAL; first += NAME_BATCH_SIZE) {
    const candidates = Array.from({ length: NAME_BATCH_SIZE }, (_, index) =>
      buildDraftTeamName(title, first + index),
    );
    const [available] = await tx.$queryRaw<{ name: string }[]>`
      SELECT candidate.name
      FROM unnest(${candidates}::text[]) WITH ORDINALITY AS candidate(name, position)
      WHERE NOT EXISTS (
        SELECT 1 FROM teams
        WHERE teams.competition_id = ${competitionId}::uuid
          AND LOWER(teams.name) = LOWER(candidate.name)
      )
      ORDER BY candidate.position
      LIMIT 1`;
    if (available) return available.name;
  }
  throw new ApiError("CONFLICT", {
    message: "Có quá nhiều đội trùng tên đề tài trong cuộc thi này.",
    hint: "Liên hệ Ban tổ chức cuộc thi để được hỗ trợ.",
  });
}

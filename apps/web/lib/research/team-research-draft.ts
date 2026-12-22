// Phát triển dự án thi thành đề tài (R10, QT16, QT17, T-162):
// API-147 POST /api/v1/teams/{teamId}/research-draft
import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockTeamForUpdate, lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { ResearchDeps } from "./deps";
import { createTeamResearchDraftEndpoint } from "./endpoints";
import {
  assertLeadWriteAccess,
  assertSession,
  runResearchTransaction,
  type ResearchLockedUser,
} from "./tx";

const DRAFT_TX_MESSAGES = {
  timeoutMessage: "Giao dịch tạo đề tài từ đội quá hạn.",
  timeoutHint: "Gửi lại yêu cầu. Nếu đề tài đã được tạo, hệ thống trả về đúng đề tài đó.",
  busyMessage: "Đội đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử tạo đề tài lại.",
} as const;

const TO_RESEARCH = "TO_RESEARCH";
const SOURCE_STATUSES: readonly string[] = ["RECRUITING", "ELIGIBLE"];

interface LockedTeam {
  readonly id: string;
  readonly competitionId: string;
  readonly name: string;
  readonly status: string;
  readonly projectSummary: string | null;
}

interface DraftResult {
  readonly created: boolean;
  readonly projectId: string;
}

export function createTeamResearchDraftRoute(deps: ResearchDeps) {
  return authorizedApiRoute(createTeamResearchDraftEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { teamId } = await readParams();
    await assertTeamLeader(prisma, teamId, session.userId);

    return async ({ body }) => {
      const { created, projectId } = await runResearchTransaction(
        prisma,
        deps,
        session,
        DRAFT_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeCreateDraft(tx, deps, session, teamId, body?.projectSummary, markWriteStarted),
      );
      return Response.json({ projectId }, { status: created ? 201 : 200 });
    };
  });
}

/** Người ngoài đội không được biết đội có tồn tại; thành viên thường nhận 403. */
async function assertTeamLeader(
  client: Pick<Prisma.TransactionClient, "teamMember">,
  teamId: string,
  userId: string,
): Promise<void> {
  const membership = await client.teamMember.findFirst({
    where: { teamId, userId, leftAt: null },
    select: { role: true },
  });
  if (!membership) throw new ApiError("NOT_FOUND");
  if (membership.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");
}

/**
 * Khóa đội tuần tự hóa mọi yêu cầu tạo đề tài của cùng một đội, nên yêu cầu đến sau luôn đọc được
 * liên kết của bên thắng. Khóa duy nhất ux_research_links_to_research là chốt chặn cuối ở CSDL.
 */
async function executeCreateDraft(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  teamId: string,
  submittedSummary: string | undefined,
  markWriteStarted: () => void,
): Promise<DraftResult> {
  // Thứ tự khóa chung của dự án: đội → danh tính người dùng → hàng teams → users.
  await lockTeamForUpdate(tx, teamId);
  await lockUserIdentityForUpdate(tx, session.userId);
  const [team] = await tx.$queryRaw<LockedTeam[]>`
    SELECT id, competition_id AS "competitionId", name, status, project_summary AS "projectSummary"
    FROM teams
    WHERE id = ${teamId}::uuid
    FOR NO KEY UPDATE`;
  const [leader] = await tx.$queryRaw<ResearchLockedUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode"
    FROM users
    WHERE id = ${session.userId}::uuid
    FOR SHARE`;

  const checkedAt = await assertSession(tx, session, deps.now);
  if (!team) throw new ApiError("NOT_FOUND");
  await assertTeamLeader(tx, team.id, session.userId);
  assertLeadWriteAccess(leader, false, checkedAt);

  // QT17: trả đề tài đã có trước khi kiểm trạng thái đội và đầu vào tạo mới.
  const link = await tx.researchCompetitionLink.findFirst({
    where: { teamId: team.id, direction: TO_RESEARCH },
    select: { projectId: true },
  });
  if (link) return { created: false, projectId: link.projectId };

  if (!SOURCE_STATUSES.includes(team.status)) {
    throw new ApiError("CONFLICT", {
      message: "Đội đã rút khỏi cuộc thi nên không thể phát triển thành đề tài.",
      hint: "Tạo thuyết minh mới trong mục Nghiên cứu khoa học.",
    });
  }
  const savedSummary = team.projectSummary?.trim() ? team.projectSummary : null;
  const summary = savedSummary ?? requireSummary(submittedSummary);

  markWriteStarted();
  if (savedSummary === null) {
    await tx.team.update({
      where: { id: team.id },
      data: { projectSummary: summary },
      select: { id: true },
    });
  }
  // QT16: chỉ chép tên và tóm tắt tại thời điểm tạo. Thành viên phải được mời lại (API-137).
  const project = await tx.researchProject.create({
    data: { leadId: session.userId, title: team.name, summary },
    select: { id: true },
  });
  await tx.researchCompetitionLink.create({
    data: {
      projectId: project.id,
      teamId: team.id,
      competitionId: team.competitionId,
      direction: TO_RESEARCH,
    },
    select: { id: true },
  });
  return { created: true, projectId: project.id };
}

function requireSummary(submitted: string | undefined): string {
  const summary = submitted?.trim();
  if (summary) return summary;
  throw new ApiError("VALIDATION_ERROR", {
    details: {
      fields: [
        {
          location: "body",
          field: "projectSummary",
          message: "Đội chưa có tóm tắt dự án. Nhập tóm tắt để tạo đề tài.",
        },
      ],
    },
  });
}

// Phát thông báo tiến độ hồ sơ NCKH trong cùng giao dịch chuyển bước (R03–R07, QT14).
import { buildResearchProgressEvents, type ResearchProgressKind } from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

const AUDIENCE = {
  TO_ADVISOR: "ADVISOR",
  ADVISOR_ACCEPTED: "TEAM",
  ADVISOR_RETURNED: "TEAM",
  TO_UNIT: "UNIT",
  UNIT_APPROVED: "TEAM_AND_ADVISOR",
  UNIT_RETURNED: "TEAM_AND_ADVISOR",
  TO_ACCEPTANCE: "UNIT",
  ACCEPTANCE_RECORDED: "TEAM_AND_ADVISOR",
} as const satisfies Record<ResearchProgressKind, string>;

/**
 * Báo đúng nhóm người của từng bước. Nhóm (chủ nhiệm và cộng sự đã nhận lời) và GVHD không nhận với
 * tư cách cán bộ đơn vị, cùng quy tắc với `unitOfficerWhere`.
 */
export async function notifyResearchProgress(
  tx: Prisma.TransactionClient,
  input: {
    readonly kind: ResearchProgressKind;
    readonly projectId: string;
    readonly transitionKey: string;
    readonly correlationId: string;
  },
): Promise<void> {
  const project = await tx.researchProject.findUniqueOrThrow({
    where: { id: input.projectId },
    select: {
      title: true,
      leadId: true,
      advisorId: true,
      members: { where: { status: "ACCEPTED" }, select: { userId: true } },
      unit: {
        select: {
          status: true,
          members: { where: { revokedAt: null }, select: { userId: true } },
        },
      },
    },
  });
  const team = [project.leadId, ...project.members.map((member) => member.userId)];
  const advisor = project.advisorId === null ? [] : [project.advisorId];
  // Đơn vị không còn được duyệt thì cán bộ không mở được hồ sơ nên không báo.
  const officers = (project.unit?.status === "APPROVED" ? project.unit.members : [])
    .map((member) => member.userId)
    .filter((userId) => !team.includes(userId) && !advisor.includes(userId));
  const recipients = {
    ADVISOR: advisor,
    TEAM: team,
    UNIT: officers,
    TEAM_AND_ADVISOR: [...team, ...advisor],
  }[AUDIENCE[input.kind]];

  const events = buildResearchProgressEvents({
    kind: input.kind,
    projectId: input.projectId,
    projectTitle: project.title,
    transitionKey: input.transitionKey,
    recipientIds: recipients,
  });
  for (const event of events) {
    await enqueueEvent(tx, { ...event, correlationId: input.correlationId });
  }
}

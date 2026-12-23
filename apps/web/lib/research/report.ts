// Nộp báo cáo tổng kết và ghi nghiệm thu (R06, R07, QT15, T-158):
// API-142 POST /api/v1/research-projects/{id}/report
// API-143 POST /api/v1/research-projects/{id}/acceptance
import { randomUUID } from "node:crypto";
import { extname } from "node:path";

import {
  ApiError,
  RESEARCH_REPORT_CLEANUP,
  STUDENT_SYSTEM_ROLE,
  hasValidStudentIdentity,
  transitionResearchProject,
  type ResearchAcceptanceOutcome,
  type ResearchProjectStatus,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";
import { readSubmissionFile } from "@/lib/submissions/file-input";

import type { ResearchDeps, ResearchReportDeps } from "./deps";
import { recordResearchAcceptanceEndpoint, submitResearchReportEndpoint } from "./endpoints";
import { notifyResearchProgress } from "./notify";
import {
  assertLeadWriteAccess,
  assertSession,
  runResearchTransaction,
  type ResearchLockedUser,
} from "./tx";
import { assertUnitOfficerScope, lockUnitOfficerProject } from "./unit-officer";

const REPORT_CLEANUP_DELAY_MS = 120_000;

const REPORT_TX_MESSAGES = {
  timeoutMessage: "Giao dịch nộp báo cáo tổng kết quá hạn.",
  timeoutHint: "Tải lại đề tài để kiểm tra trạng thái trước khi nộp lại.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử nộp lại báo cáo.",
} as const;

const ACCEPTANCE_TX_MESSAGES = {
  timeoutMessage: "Giao dịch ghi kết quả nghiệm thu quá hạn.",
  timeoutHint: "Tải lại danh sách đề tài để kiểm tra trạng thái mới nhất.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử ghi nghiệm thu lại.",
} as const;

interface PreparedReport {
  readonly objectKey: string;
  readonly bytes: Buffer<ArrayBuffer>;
  readonly mimeType: string;
  readonly note: string | null;
  readonly cleanup: { readonly id: string; readonly availableAt: Date };
}

export function submitReportRoute(deps: ResearchReportDeps) {
  return authorizedApiRoute(submitResearchReportEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
      throw new ApiError("NOT_FOUND");
    }
    const project = await prisma.researchProject.findUnique({
      where: { id, leadId: session.userId },
      select: { id: true, status: true },
    });
    if (!project) throw new ApiError("NOT_FOUND");

    return async ({ body, correlationId }) => {
      const { bytes, mimeType, originalName } = await readSubmissionFile(body.file);
      // Kiểm sớm để đề tài sai trạng thái không tạo lịch dọn tệp; kiểm lại dưới khóa bên dưới.
      transitionResearchProject({
        currentStatus: project.status as ResearchProjectStatus,
        action: "submitReport",
      });
      const uploadId = randomUUID();
      const objectKey = `research/${project.id}/${uploadId}${extname(originalName).toLowerCase()}`;
      // Ghi lịch dọn trước khi kho nhận tệp: tiến trình dừng giữa chừng không để lại tệp mồ côi.
      const cleanup = await prisma.outboxEvent.create({
        data: {
          aggregateType: "RESEARCH_PROJECT",
          aggregateId: project.id,
          eventType: RESEARCH_REPORT_CLEANUP,
          payload: { objectKey },
          idempotencyKey: `research-report:upload:${uploadId}`,
          correlationId,
          availableAt: new Date(deps.now().getTime() + REPORT_CLEANUP_DELAY_MS),
        },
        select: { id: true, availableAt: true },
      });
      const report = { objectKey, bytes, mimeType, note: body.note || null, cleanup };
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        REPORT_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeSubmitReport(
            tx,
            deps,
            session,
            project.id,
            report,
            correlationId,
            markWriteStarted,
          ),
      );
      return Response.json(result, { status: 201 });
    };
  });
}

async function executeSubmitReport(
  tx: Prisma.TransactionClient,
  deps: ResearchReportDeps,
  session: ActiveSession,
  projectId: string,
  input: PreparedReport,
  correlationId: string,
  markWriteStarted: () => void,
) {
  // Thứ tự khóa đồng bộ với API-139: danh tính chủ nhiệm → đề tài → users.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT id, status FROM research_projects
    WHERE id = ${projectId}::uuid AND lead_id = ${session.userId}::uuid
    FOR UPDATE`;
  const [lead] = await tx.$queryRaw<ResearchLockedUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode"
    FROM users WHERE id = ${session.userId}::uuid FOR SHARE`;
  const checkedAt = await assertSession(tx, session, deps.now);
  assertLeadWriteAccess(lead, true, checkedAt);
  if (!project) throw new ApiError("NOT_FOUND");
  const nextStatus = transitionResearchProject({
    currentStatus: project.status as ResearchProjectStatus,
    action: "submitReport",
  });

  markWriteStarted();
  // Lượt chờ khóa quá lâu không được ghi vào khóa tệp mà Worker có thể đã dọn.
  const claimed = await tx.outboxEvent.updateMany({
    where: { id: input.cleanup.id, status: "PENDING", attempts: 0 },
    data: { status: "DONE", processedAt: checkedAt },
  });
  if (claimed.count === 0 || deps.now() >= input.cleanup.availableAt) {
    throw new ApiError("CONFLICT", {
      message: "Lượt nộp báo cáo đã quá thời gian chờ.",
      hint: "Tải lại đề tài rồi nộp lại báo cáo.",
    });
  }
  await deps.storage().put(input.objectKey, input.bytes, input.mimeType);

  const submittedAt = deps.now();
  await tx.researchProject.update({
    where: { id: project.id, status: "ACTIVE" },
    data: { status: nextStatus, updatedAt: submittedAt },
    select: { id: true },
  });
  const report = await tx.researchReport.create({
    data: {
      projectId: project.id,
      objectKey: input.objectKey,
      submittedBy: session.userId,
      submittedAt,
      note: input.note,
    },
    select: { id: true, note: true, submittedAt: true },
  });
  await notifyResearchProgress(tx, {
    kind: "TO_ACCEPTANCE",
    projectId: project.id,
    transitionKey: report.id,
    correlationId,
  });
  return {
    id: project.id,
    status: "AWAITING_ACCEPTANCE" as const,
    report: { ...report, submittedAt: report.submittedAt.toISOString() },
  };
}

export function recordAcceptanceRoute(deps: ResearchDeps) {
  return authorizedApiRoute(recordResearchAcceptanceEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    await assertUnitOfficerScope(prisma, id, session.userId);

    return async ({ body, correlationId }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        ACCEPTANCE_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeRecordAcceptance(tx, deps, session, id, body, correlationId, markWriteStarted),
      );
      return Response.json(result, { status: 201 });
    };
  });
}

async function executeRecordAcceptance(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  body: { outcome: ResearchAcceptanceOutcome; comment: string },
  correlationId: string,
  markWriteStarted: () => void,
) {
  const project = await lockUnitOfficerProject(tx, deps, session, projectId);
  const nextStatus = transitionResearchProject({
    currentStatus: project.status as ResearchProjectStatus,
    action: "recordAcceptance",
  });

  markWriteStarted();
  const decidedAt = deps.now();
  const updated = await tx.researchProject.update({
    where: { id: project.id, status: "AWAITING_ACCEPTANCE" },
    data: { status: nextStatus, updatedAt: decidedAt },
    select: { id: true, report: { select: { id: true } } },
  });
  if (!updated.report) throw new Error("Đề tài chờ nghiệm thu nhưng thiếu báo cáo tổng kết.");
  const acceptance = await tx.researchAcceptance.create({
    data: { ...body, reportId: updated.report.id, actorId: session.userId, decidedAt },
    select: { id: true, outcome: true, comment: true, decidedAt: true },
  });
  await notifyResearchProgress(tx, {
    kind: "ACCEPTANCE_RECORDED",
    projectId: project.id,
    transitionKey: acceptance.id,
    correlationId,
  });
  return {
    id: updated.id,
    status: "CLOSED" as const,
    acceptance: {
      id: acceptance.id,
      outcome: body.outcome,
      comment: acceptance.comment,
      decidedAt: acceptance.decidedAt.toISOString(),
    },
  };
}

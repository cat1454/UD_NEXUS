// Nhắc hạn và tự duyệt hồ sơ đơn vị tổ chức (A01, N14, ADR-55, T-543). Quét từ CSDL mỗi giờ nên gửi lại
// hồ sơ, đổi cấp trên hay tạm dừng đơn vị không để lại job cũ. Mỗi hồ sơ một giao dịch có khóa, chạy lặp
// hoặc chạy song song chỉ ghi một quyết định.
import {
  buildUnitAutoApprovedEvent,
  buildUnitReviewedEvent,
  buildUnitReviewReminderEvent,
  isUnitReviewOverdue,
  isUnitReviewReminderDue,
  UNIT_AUTO_APPROVE_DAYS,
  UNIT_AUTO_APPROVE_REASON,
  UNIT_REVIEW_REMINDER_DAYS,
} from "@ud-nexus/core";
import {
  enqueueEvent,
  findUnitLeadIds,
  findUnitRecipientIds,
  lockPendingChildUnit,
  recordUnitReview,
  type PrismaClient,
} from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const UNIT_REVIEW_SWEEP_JOB = "organizer-unit-review-sweep";
export const UNIT_REVIEW_SWEEP_EVERY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;

export interface UnitReviewJobsDeps {
  readonly prisma: () => PrismaClient;
  readonly logger: Logger;
  readonly now?: () => Date;
}

interface PendingRef {
  readonly unitId: string;
  readonly parentId: string;
}

export function createUnitReviewJobs(deps: UnitReviewJobsDeps) {
  const now = deps.now ?? (() => new Date());

  async function remind({ unitId, parentId }: PendingRef, at: Date): Promise<boolean> {
    return deps.prisma().$transaction(async (tx) => {
      const unit = await lockPendingChildUnit(tx, unitId, parentId);
      if (unit === null || !isUnitReviewReminderDue(unit.submittedAt, at)) return false;
      const recipientIds = await findUnitLeadIds(tx, parentId);
      if (recipientIds.length === 0) return false;
      const event = buildUnitReviewReminderEvent({
        unitId,
        unitName: unit.name,
        parentUnitId: parentId,
        submittedAt: unit.submittedAt,
        recipientIds,
      });
      const sent = await tx.outboxEvent.count({ where: { idempotencyKey: event.idempotencyKey } });
      if (sent > 0) return false;
      await enqueueEvent(tx, event);
      return true;
    });
  }

  async function approve({ unitId, parentId }: PendingRef, at: Date): Promise<boolean> {
    return deps.prisma().$transaction(async (tx) => {
      const unit = await lockPendingChildUnit(tx, unitId, parentId);
      if (unit === null || !isUnitReviewOverdue(unit.submittedAt, at)) return false;
      const auditId = await recordUnitReview(tx, {
        unitId,
        decision: "APPROVE",
        reason: UNIT_AUTO_APPROVE_REASON,
        actor: null,
        correlationId: null,
        now: at,
      });
      if (auditId === null) return false;
      const applicantIds = await findUnitRecipientIds(tx, unitId);
      if (applicantIds.length > 0)
        await enqueueEvent(
          tx,
          buildUnitReviewedEvent({
            unitId,
            auditId,
            decision: "APPROVE",
            recipientIds: applicantIds,
          }),
        );
      const leadIds = await findUnitLeadIds(tx, parentId);
      if (leadIds.length > 0)
        await enqueueEvent(
          tx,
          buildUnitAutoApprovedEvent({
            unitId,
            unitName: unit.name,
            parentUnitId: parentId,
            auditId,
            recipientIds: leadIds,
          }),
        );
      return true;
    });
  }

  /** Một hồ sơ lỗi không chặn các hồ sơ còn lại; lượt quét sau thử lại. */
  async function sweep(): Promise<{ readonly approved: number; readonly reminded: number }> {
    const at = now();
    const remindFromDays = UNIT_AUTO_APPROVE_DAYS - UNIT_REVIEW_REMINDER_DAYS;
    const pending = await deps.prisma().organizerUnit.findMany({
      where: {
        status: "PENDING",
        parent: { status: "APPROVED", suspendedAt: null },
        submittedAt: { lte: new Date(at.getTime() - remindFromDays * DAY_MS) },
      },
      select: { id: true, parentId: true, submittedAt: true },
      orderBy: { submittedAt: "asc" },
    });
    const result = { approved: 0, reminded: 0 };
    for (const { id: unitId, parentId, submittedAt } of pending) {
      if (parentId === null) continue;
      const ref = { unitId, parentId };
      try {
        if (isUnitReviewOverdue(submittedAt, at)) result.approved += Number(await approve(ref, at));
        else result.reminded += Number(await remind(ref, at));
      } catch (error) {
        deps.logger.error(`[worker] Không xử lý được hạn duyệt của đơn vị ${unitId}`, error);
      }
    }
    return result;
  }

  const sweepJob = defineJob({
    name: UNIT_REVIEW_SWEEP_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const { approved, reminded } = await sweep();
      if (approved + reminded > 0)
        deps.logger.info(`[worker] Tự duyệt ${approved} đơn vị, nhắc hạn ${reminded} hồ sơ`);
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [sweepJob];
  return { jobs, sweep };
}

import type { DataRequestKind } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

/**
 * Đóng yêu cầu mà Outbox đã thôi thử lại. Không đóng thì chủ yêu cầu nhận 409 DATA_REQUEST_PENDING mãi.
 */
export function closeFailedRequests(
  db: PrismaClient,
  kind: DataRequestKind,
  eventType: string,
  reason: string,
  now: Date,
): Promise<number> {
  return db.$executeRaw`
    UPDATE data_requests AS request
    SET status = 'REJECTED', reject_reason = ${reason}, processed_at = ${now}
    WHERE request.kind = ${kind} AND request.status IN ('PENDING', 'PROCESSING')
      AND EXISTS (
        SELECT 1 FROM outbox_events AS event
        WHERE event.aggregate_id = request.id
          AND event.event_type = ${eventType} AND event.status = 'FAILED'
      )
  `;
}

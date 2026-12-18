import { SUBMISSION_LINK_RECHECK_EVENT, submissionLinkRecheckEventSchema } from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

/** T-060 calls this for each current official version in its pre-judging transaction. */
export function enqueueSubmissionLinkRecheck(
  tx: Prisma.TransactionClient,
  submissionId: string,
  submittedVersion: number,
  correlationId?: string,
) {
  const payload = submissionLinkRecheckEventSchema.parse({
    submissionId: submissionId.toLowerCase(),
    submittedVersion,
  });
  return enqueueEvent(tx, {
    aggregateType: "SUBMISSION",
    aggregateId: payload.submissionId,
    eventType: SUBMISSION_LINK_RECHECK_EVENT,
    idempotencyKey: `submission-link-recheck:${payload.submissionId}:${submittedVersion}`,
    correlationId,
    payload,
  });
}
